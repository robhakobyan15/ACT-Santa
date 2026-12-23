-- Harden gift-detail persistence on top of migration 009.
-- Keep the existing RPC signature but require a published event and ownership/active membership.
create or replace function public.update_my_santa_gift_details(
  p_event_id uuid,
  p_wishlist text,
  p_gift_preferences jsonb,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Unauthorized'; end if;
  if p_event_id is null then raise exception 'Event is required'; end if;
  if not exists (
    select 1
    from public.events
    where id = p_event_id
      and status = 'published'
  ) then
    raise exception 'Event is not open for gift details';
  end if;
  if length(coalesce(p_wishlist, '')) > 500 then raise exception 'Wishlist is too long'; end if;
  if p_gift_preferences is null or jsonb_typeof(p_gift_preferences) <> 'object' then
    raise exception 'Gift preferences must be a JSON object';
  end if;
  if octet_length(p_gift_preferences::text) > 4096 then
    raise exception 'Gift preferences are too large';
  end if;
  if length(coalesce(p_notes, '')) > 1000 then
    raise exception 'Gift notes are too long';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));
  if exists (
    select 1
    from public.santa_assignments
    where event_id = p_event_id
      and finalized
  ) then
    raise exception 'Gift details cannot change after matching finalization';
  end if;

  update public.santa_participants
  set wishlist = coalesce(p_wishlist, ''),
      gift_preferences = p_gift_preferences,
      notes = coalesce(p_notes, '')
  where event_id = p_event_id
    and user_id = v_user_id
    and active;
  if not found then raise exception 'Join the event before editing gift details'; end if;
end;
$$;

revoke all on function public.update_my_santa_gift_details(uuid, text, jsonb, text) from public;
grant execute on function public.update_my_santa_gift_details(uuid, text, jsonb, text) to authenticated;

-- The legacy wishlist RPC remains valid for older clients, but cannot bypass event
-- publication or Secret Santa finalization.
create or replace function public.update_santa_wishlist(
  p_event_id uuid,
  p_wishlist text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Unauthorized'; end if;
  if p_event_id is null then raise exception 'Event is required'; end if;
  if not exists (
    select 1
    from public.events
    where id = p_event_id
      and status = 'published'
  ) then raise exception 'Event is not open'; end if;
  if length(coalesce(p_wishlist, '')) > 500 then raise exception 'Wishlist is too long'; end if;

  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));
  if exists (
    select 1
    from public.santa_assignments
    where event_id = p_event_id
      and finalized
  ) then raise exception 'Gift details cannot change after matching finalization'; end if;

  update public.santa_participants
  set wishlist = coalesce(p_wishlist, '')
  where event_id = p_event_id
    and user_id = v_user_id
    and active;
  if not found then raise exception 'Join the event before editing your wishlist'; end if;
end;
$$;
revoke all on function public.update_santa_wishlist(uuid, text) from public;
grant execute on function public.update_santa_wishlist(uuid, text) to authenticated;

-- Treat the server-controlled limit as 10 requests per minute. A caller cannot raise
-- its own quota by supplying p_limit.
create or replace function public.consume_act_ai_quota(p_limit integer default 10)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_window timestamptz;
  v_count integer;
  v_server_limit integer := 10;
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  v_window := date_trunc('minute', now());

  insert into public.ai_rate_limits(user_id, window_start, request_count)
  values (v_user, v_window, 1)
  on conflict (user_id) do update
    set request_count = case
      when public.ai_rate_limits.window_start = excluded.window_start
        then least(public.ai_rate_limits.request_count + 1, v_server_limit + 1)
      else 1
    end,
    window_start = excluded.window_start
  returning request_count into v_count;

  return v_count <= v_server_limit;
end;
$$;
revoke all on function public.consume_act_ai_quota(integer) from public;
grant execute on function public.consume_act_ai_quota(integer) to authenticated;

-- Usage recording is service-role-only. Netlify and browser clients must not call
-- this function directly or forge provider/model/status/token fields.
revoke all on function public.record_act_ai_usage(text, text, text, integer, integer) from public, anon, authenticated;

create or replace function public.record_act_ai_usage_server(
  p_user_id uuid,
  p_provider text,
  p_model text,
  p_status text,
  p_prompt_tokens integer default null,
  p_completion_tokens integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Backend service role required';
  end if;
  if p_user_id is null then raise exception 'User is required'; end if;
  if p_status not in ('success', 'provider_error', 'timeout') then
    raise exception 'Invalid usage status';
  end if;
  if p_provider not in ('openai', 'gemini') then
    raise exception 'Invalid AI provider';
  end if;
  insert into public.ai_usage(
    user_id, provider, model, status, prompt_tokens, completion_tokens
  ) values (
    p_user_id,
    p_provider,
    left(p_model, 128),
    p_status,
    case when p_prompt_tokens is null then null else greatest(p_prompt_tokens, 0) end,
    case when p_completion_tokens is null then null else greatest(p_completion_tokens, 0) end
  );
end;
$$;
revoke all on function public.record_act_ai_usage_server(uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.record_act_ai_usage_server(uuid, text, text, text, integer, integer) to service_role;

-- Enforce private submission storage constraints in the database configuration.
update storage.buckets
set public = false,
    allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[],
    file_size_limit = 10485760
where id = 'dress-submissions';
