-- Participants can edit only their own gift details through this guarded RPC.
drop function if exists public.update_my_santa_gift_details(uuid, text, jsonb, text);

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

  -- Serialize with matching generation/finalization and participation changes.
  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));
  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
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
