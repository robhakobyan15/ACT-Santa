-- Keep event-history queries indexable and make their ordering column explicit.
alter table public.event_registrations
  add column if not exists created_at timestamptz not null default now();
create index if not exists event_registrations_user_created_idx
  on public.event_registrations(user_id, created_at desc);
create index if not exists event_registrations_event_created_idx
  on public.event_registrations(event_id, created_at desc);

-- Ranked preferences must be written through the validating, atomic RPC.
revoke all on public.dress_priorities from public, anon, authenticated;
grant select on public.dress_priorities to authenticated;

-- A fixed per-user minute cap plus a database-wide cap prevents a large number
-- of accounts from bypassing controls against the paid provider.
create table if not exists public.ai_global_rate_limits (
  singleton boolean primary key default true check (singleton),
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0)
);
alter table public.ai_global_rate_limits enable row level security;
revoke all on public.ai_global_rate_limits from public, anon, authenticated;
insert into public.ai_global_rate_limits(singleton, window_start, request_count)
values (true, date_trunc('minute', now()), 0)
on conflict (singleton) do nothing;

drop function if exists public.consume_act_ai_quota(integer);
create or replace function public.consume_act_ai_quota()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_window timestamptz := date_trunc('minute', now());
  v_user_count integer;
  v_global_count integer;
begin
  if v_user is null then raise exception 'Unauthorized'; end if;

  insert into public.ai_rate_limits(user_id, window_start, request_count)
  values (v_user, v_window, 1)
  on conflict (user_id) do update
    set request_count = case
      when public.ai_rate_limits.window_start = excluded.window_start
        then least(public.ai_rate_limits.request_count + 1, 11)
      else 1
    end,
    window_start = excluded.window_start
  returning request_count into v_user_count;

  insert into public.ai_global_rate_limits(singleton, window_start, request_count)
  values (true, v_window, 1)
  on conflict (singleton) do update
    set request_count = case
      when public.ai_global_rate_limits.window_start = excluded.window_start
        then least(public.ai_global_rate_limits.request_count + 1, 301)
      else 1
    end,
    window_start = excluded.window_start
  returning request_count into v_global_count;

  return v_user_count <= 10 and v_global_count <= 300;
end;
$$;
revoke all on function public.consume_act_ai_quota() from public, anon;
grant execute on function public.consume_act_ai_quota() to authenticated;

-- Each Netlify-signed recording has a UUID idempotency key so replaying the
-- signed request cannot inflate usage data.
alter table public.ai_usage add column if not exists request_id uuid;
create unique index if not exists ai_usage_request_id_unique
  on public.ai_usage(request_id)
  where request_id is not null;

create or replace function public.record_act_ai_usage_server(
  p_request_id uuid,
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
  if p_request_id is null or p_user_id is null then raise exception 'Usage identity is required'; end if;
  if p_provider not in ('openai', 'gemini') then raise exception 'Invalid AI provider'; end if;
  if p_status not in ('success', 'provider_error', 'timeout') then raise exception 'Invalid usage status'; end if;
  if p_prompt_tokens is not null and p_prompt_tokens not between 0 and 10000 then raise exception 'Invalid prompt token count'; end if;
  if p_completion_tokens is not null and p_completion_tokens not between 0 and 600 then raise exception 'Invalid completion token count'; end if;

  insert into public.ai_usage(
    request_id, user_id, provider, model, status, prompt_tokens, completion_tokens
  ) values (
    p_request_id,
    p_user_id,
    p_provider,
    left(p_model, 128),
    p_status,
    p_prompt_tokens,
    p_completion_tokens
  )
  on conflict (request_id) where request_id is not null do nothing;
end;
$$;
revoke all on function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer) to service_role;

-- The bucket enforces declared MIME and byte-size limits; the object policy
-- also requires a supported file extension and an owner-prefixed path.
drop policy if exists "dress uploads owner insert" on storage.objects;
create policy "dress uploads owner insert"
on storage.objects for insert
with check (
  bucket_id = 'dress-submissions'
  and (storage.foldername(name))[1] = auth.uid()::text
  and lower(storage.filename(name)) ~ '\.(jpg|jpeg|png|webp)$'
);
