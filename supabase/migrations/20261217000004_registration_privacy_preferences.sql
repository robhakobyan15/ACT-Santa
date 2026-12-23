alter table public.event_registrations
  add column if not exists full_name text,
  add column if not exists department text,
  add column if not exists study_group text,
  add column if not exists costume text,
  add column if not exists comment text,
  add column if not exists designation text not null default 'student';

drop policy if exists "registrations owner" on public.event_registrations;
drop policy if exists "registrations owner write" on public.event_registrations;
create policy "registrations owner read"
on public.event_registrations for select
using (user_id = auth.uid());
create policy "registrations organizer read"
on public.event_registrations for select
using (public.is_admin());
create policy "registrations organizer update"
on public.event_registrations for update
using (public.is_admin())
with check (public.is_admin());

revoke insert, update, delete on public.event_registrations from authenticated;
grant select on public.event_registrations to authenticated;

revoke update on public.dress_submissions from authenticated;
revoke update (status, organizer_notes) on public.dress_submissions from authenticated;
grant update (title, description, collection, image_path)
on public.dress_submissions to authenticated;

drop policy if exists "dress submissions organizer update" on public.dress_submissions;
create or replace function public.review_dress_submission(
  p_submission_id uuid,
  p_status submission_status,
  p_organizer_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Forbidden'; end if;
  update public.dress_submissions
  set status = p_status,
      organizer_notes = nullif(left(trim(coalesce(p_organizer_notes, '')), 500), '')
  where id = p_submission_id;
  if not found then raise exception 'Submission not found'; end if;
  insert into public.audit_logs(actor_id, action, entity, entity_id)
  values (auth.uid(), 'review_dress_submission', 'dress_submission', p_submission_id::text);
end;
$$;
revoke all on function public.review_dress_submission(uuid, submission_status, text) from public;
grant execute on function public.review_dress_submission(uuid, submission_status, text) to authenticated;

create or replace function public.register_for_event(
  p_event_id uuid,
  p_full_name text,
  p_designation text,
  p_department text,
  p_study_group text,
  p_costume text,
  p_comment text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_status text;
begin
  if v_user_id is null then raise exception 'Unauthorized'; end if;
  if nullif(trim(p_full_name), '') is null or length(p_full_name) > 80 then
    raise exception 'A valid full name is required';
  end if;
  if p_designation not in ('student', 'teacher') then
    raise exception 'Invalid designation';
  end if;
  if length(coalesce(p_department, '')) > 80
    or length(coalesce(p_study_group, '')) > 30
    or length(coalesce(p_costume, '')) > 60
    or length(coalesce(p_comment, '')) > 300 then
    raise exception 'Registration field exceeds its maximum length';
  end if;
  if not exists (
    select 1 from public.events
    where id = p_event_id and status = 'published'
  ) then
    raise exception 'Event is not open for registration';
  end if;

  insert into public.event_registrations as registration(
    event_id, user_id, full_name, designation, department, study_group,
    costume, comment, status
  ) values (
    p_event_id, v_user_id, trim(p_full_name), p_designation,
    nullif(trim(p_department), ''), nullif(trim(p_study_group), ''),
    nullif(trim(p_costume), ''), nullif(trim(p_comment), ''), 'pending'
  )
  on conflict (event_id, user_id) do update set
    full_name = excluded.full_name,
    designation = excluded.designation,
    department = excluded.department,
    study_group = excluded.study_group,
    costume = excluded.costume,
    comment = excluded.comment,
    status = case
      when registration.full_name is distinct from excluded.full_name
        or registration.designation is distinct from excluded.designation
        or registration.department is distinct from excluded.department
        or registration.study_group is distinct from excluded.study_group
        or registration.costume is distinct from excluded.costume
        or registration.comment is distinct from excluded.comment
        then 'pending'
      else registration.status
    end;

  select status into v_status
  from public.event_registrations
  where event_id = p_event_id and user_id = v_user_id;
  return v_status;
end;
$$;

revoke all on function public.register_for_event(uuid, text, text, text, text, text, text) from public;
grant execute on function public.register_for_event(uuid, text, text, text, text, text, text) to authenticated;

create or replace function public.review_event_registration(
  p_registration_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Forbidden'; end if;
  if p_status not in ('confirmed', 'rejected', 'pending') then
    raise exception 'Invalid registration status';
  end if;
  update public.event_registrations
  set status = p_status
  where id = p_registration_id;
  if not found then raise exception 'Registration not found'; end if;
  insert into public.audit_logs(actor_id, action, entity, entity_id)
  values (auth.uid(), 'review_event_registration', 'event_registration', p_registration_id::text);
end;
$$;

revoke all on function public.review_event_registration(uuid, text) from public;
grant execute on function public.review_event_registration(uuid, text) to authenticated;

drop policy if exists "secret santa recipient wishlists" on public.santa_participants;
drop policy if exists "secret santa recipient profile" on public.profiles;
drop policy if exists "santa assignment giver only" on public.santa_assignments;
drop policy if exists "santa participant owner" on public.santa_participants;
drop policy if exists "santa participant owner read" on public.santa_participants;
drop policy if exists "santa participant owner insert" on public.santa_participants;
drop policy if exists "santa participant owner update" on public.santa_participants;
drop policy if exists "santa participant owner delete" on public.santa_participants;

create policy "santa participant owner read"
on public.santa_participants for select
using (user_id = auth.uid());
revoke insert, update, delete on public.santa_participants from authenticated;
grant select on public.santa_participants to authenticated;

create or replace function public.set_santa_participation(
  p_event_id uuid,
  p_active boolean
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
  if not exists (
    select 1 from public.events
    where id = p_event_id and status = 'published'
  ) then raise exception 'Event is not open'; end if;
  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
  ) then raise exception 'Participation is locked after matching finalization'; end if;
  insert into public.santa_participants(event_id, user_id, active)
  values (p_event_id, v_user_id, p_active)
  on conflict (event_id, user_id) do update set active = excluded.active;
end;
$$;
revoke all on function public.set_santa_participation(uuid, boolean) from public;
grant execute on function public.set_santa_participation(uuid, boolean) to authenticated;

create or replace function public.update_santa_wishlist(
  p_event_id uuid,
  p_wishlist text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Unauthorized'; end if;
  if length(coalesce(p_wishlist, '')) > 500 then raise exception 'Wishlist is too long'; end if;
  update public.santa_participants
  set wishlist = coalesce(p_wishlist, '')
  where event_id = p_event_id
    and user_id = auth.uid()
    and active;
  if not found then raise exception 'Join the event before editing your wishlist'; end if;
end;
$$;
revoke all on function public.update_santa_wishlist(uuid, text) from public;
grant execute on function public.update_santa_wishlist(uuid, text) to authenticated;

alter table public.dress_priorities
  drop constraint if exists dress_priorities_check,
  drop constraint if exists dress_priorities_check1,
  drop constraint if exists dress_priorities_check2;

create or replace function public.get_my_santa_recipient(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Unauthorized'; end if;

  select jsonb_build_object(
    'full_name', coalesce(profile.full_name, 'ACT Santa participant'),
    'wishlist', coalesce(participant.wishlist, ''),
    'gift_preferences', coalesce(participant.gift_preferences, '{}'::jsonb),
    'notes', coalesce(participant.notes, '')
  )
  into v_result
  from public.santa_assignments assignment
  join public.santa_participants participant
    on participant.event_id = assignment.event_id
   and participant.user_id = assignment.recipient_id
  left join public.profiles profile
    on profile.id = assignment.recipient_id
  where assignment.event_id = p_event_id
    and assignment.giver_id = auth.uid()
    and assignment.finalized
    and exists (
      select 1
      from public.santa_participants giver
      where giver.event_id = assignment.event_id
        and giver.user_id = auth.uid()
        and giver.active
    );

  return v_result;
end;
$$;

revoke all on function public.get_my_santa_recipient(uuid) from public;
grant execute on function public.get_my_santa_recipient(uuid) to authenticated;

create or replace function public.save_dress_priorities(
  p_event_id uuid,
  p_priorities jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_priority integer;
  v_catalog_slug text;
  v_submission_id uuid;
begin
  if auth.uid() is null then raise exception 'Unauthorized'; end if;
  if not exists (
    select 1 from public.events
    where id = p_event_id and status = 'published'
  ) then
    raise exception 'Event is not open for outfit preferences';
  end if;
  if p_priorities is null
    or jsonb_typeof(p_priorities) <> 'array'
    or jsonb_array_length(p_priorities) > 3 then
    raise exception 'Choose no more than three preferences';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_priorities) as elements(item)
    where (item->>'priority')::integer not between 1 and 3
  ) or (
    select count(distinct (item->>'priority')::integer)
    from jsonb_array_elements(p_priorities) as elements(item)
  ) <> jsonb_array_length(p_priorities) then
    raise exception 'Preference ranks must be unique values from 1 to 3';
  end if;
  if (
    select count(distinct coalesce(
      nullif(item->>'catalog_slug', ''),
      nullif(item->>'submission_id', '')
    ))
    from jsonb_array_elements(p_priorities) as elements(item)
  ) <> jsonb_array_length(p_priorities) then
    raise exception 'Choose a different outfit for each preference';
  end if;

  perform pg_advisory_xact_lock(hashtext(auth.uid()::text || p_event_id::text));
  delete from public.dress_priorities
  where user_id = auth.uid() and event_id = p_event_id;

  for v_item in select value from jsonb_array_elements(p_priorities)
  loop
    v_priority := (v_item->>'priority')::integer;
    v_catalog_slug := nullif(v_item->>'catalog_slug', '');
    v_submission_id := nullif(v_item->>'submission_id', '')::uuid;

    if (v_catalog_slug is null) = (v_submission_id is null) then
      raise exception 'Each preference must reference one catalog item or submission';
    end if;
    if v_submission_id is not null and not exists (
      select 1 from public.dress_submissions
      where id = v_submission_id
        and user_id = auth.uid()
        and status <> 'rejected'
    ) then
      raise exception 'Submission is not available for your preferences';
    end if;

    insert into public.dress_priorities(
      user_id, event_id, priority, catalog_slug, submission_id
    ) values (
      auth.uid(), p_event_id, v_priority, v_catalog_slug, v_submission_id
    );
  end loop;
end;
$$;

revoke all on function public.save_dress_priorities(uuid, jsonb) from public;
grant execute on function public.save_dress_priorities(uuid, jsonb) to authenticated;

create table if not exists public.ai_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0
);
alter table public.ai_rate_limits enable row level security;
create policy "ai quota organizer read"
on public.ai_rate_limits for select
using (public.is_admin());
revoke all on public.ai_rate_limits from authenticated;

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
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  if p_limit < 1 or p_limit > 60 then raise exception 'Invalid quota limit'; end if;
  v_window := date_trunc('minute', now());

  insert into public.ai_rate_limits(user_id, window_start, request_count)
  values (v_user, v_window, 1)
  on conflict (user_id) do update
    set request_count = case
      when public.ai_rate_limits.window_start = excluded.window_start
        then least(public.ai_rate_limits.request_count + 1, p_limit + 1)
      else 1
    end,
    window_start = excluded.window_start
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

create or replace function public.record_act_ai_usage(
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
  if auth.uid() is null then raise exception 'Unauthorized'; end if;
  if p_status not in ('success', 'provider_error', 'timeout') then
    raise exception 'Invalid usage status';
  end if;
  insert into public.ai_usage(
    user_id, provider, model, status, prompt_tokens, completion_tokens
  ) values (
    auth.uid(), left(p_provider, 32), left(p_model, 128), p_status,
    case when p_prompt_tokens is null then null else greatest(p_prompt_tokens, 0) end,
    case when p_completion_tokens is null then null else greatest(p_completion_tokens, 0) end
  );
end;
$$;

revoke all on function public.consume_act_ai_quota(integer) from public;
grant execute on function public.consume_act_ai_quota(integer) to authenticated;
revoke all on function public.record_act_ai_usage(text, text, text, integer, integer) from public;
grant execute on function public.record_act_ai_usage(text, text, text, integer, integer) to authenticated;
