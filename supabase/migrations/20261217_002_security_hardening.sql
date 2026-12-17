-- Protect user-editable fields and submission approval state.
drop policy if exists "profiles editable by owner" on public.profiles;
create policy "profiles editable by owner"
on public.profiles for update
using (id = auth.uid())
with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url, designation, department, study_group, preferences)
on public.profiles to authenticated;

alter table public.applications
  add column if not exists health_status text not null default 'unknown',
  add column if not exists health_checked_at timestamptz;

drop policy if exists "dress submission owner" on public.dress_submissions;
drop policy if exists "dress submission admin" on public.dress_submissions;

create policy "dress submissions owner read"
on public.dress_submissions for select
using (user_id = auth.uid());

create policy "dress submissions owner insert"
on public.dress_submissions for insert
with check (user_id = auth.uid() and status = 'pending');

create policy "dress submissions owner edit pending"
on public.dress_submissions for update
using (user_id = auth.uid() and status = 'pending')
with check (user_id = auth.uid() and status = 'pending');

create policy "dress submissions owner delete pending"
on public.dress_submissions for delete
using (user_id = auth.uid() and status = 'pending');

create policy "dress submissions organizer read"
on public.dress_submissions for select
using (public.is_admin());

create policy "dress submissions organizer update"
on public.dress_submissions for update
using (public.is_admin())
with check (public.is_admin());

revoke update on public.dress_submissions from authenticated;
grant update (title, description, collection, image_path)
on public.dress_submissions to authenticated;
grant update (title, description, collection, image_path, status, organizer_notes)
on public.dress_submissions to authenticated;
grant select, insert, update, delete on public.dress_submissions to authenticated;

alter table public.dress_priorities
  add column if not exists catalog_slug text;
alter table public.dress_priorities
  drop constraint if exists dress_priorities_check1;
alter table public.dress_priorities
  add constraint dress_priority_choice_check
  check (
    ((catalog_item_id is not null or catalog_slug is not null) and submission_id is null)
    or (catalog_item_id is null and catalog_slug is null and submission_id is not null)
  );

-- Participants may edit their own participation and personal wishlist, but not other users.
drop policy if exists "santa participant owner" on public.santa_participants;
create policy "santa participant owner read"
on public.santa_participants for select
using (user_id = auth.uid());
create policy "santa participant owner insert"
on public.santa_participants for insert
with check (user_id = auth.uid());
create policy "santa participant owner update"
on public.santa_participants for update
using (user_id = auth.uid())
with check (user_id = auth.uid());
create policy "santa participant owner delete"
on public.santa_participants for delete
using (user_id = auth.uid());

-- Assignments remain private until finalized and are readable only by their giver.
drop policy if exists "santa assignment giver only" on public.santa_assignments;
create policy "santa assignment giver only"
on public.santa_assignments for select
using (
  giver_id = auth.uid()
  and finalized
  and exists (
    select 1
    from public.santa_participants p
    where p.event_id = santa_assignments.event_id
      and p.user_id = auth.uid()
      and p.active
  )
);

-- Prevent browser writes to role records.
revoke insert, update, delete on public.user_roles from authenticated;

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_designation act_role := 'student';
begin
  if coalesce(new.raw_user_meta_data->>'designation', 'student') = 'teacher' then
    v_designation := 'teacher';
  end if;
  insert into public.profiles(id, full_name, email, avatar_url, designation)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    new.email,
    new.raw_user_meta_data->>'avatar_url',
    v_designation
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    avatar_url = excluded.avatar_url,
    designation = excluded.designation;
  insert into public.user_roles(user_id, role)
  values (new.id, 'student')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

-- Transaction-safe matching. This function is callable only by the security-definer role check.
create or replace function public.generate_secret_santa(
  p_event_id uuid,
  p_restart boolean default false,
  p_finalize boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role act_role;
  v_count integer;
  v_giver uuid;
  v_recipient uuid;
  v_index integer;
  v_ids uuid[];
  v_recipients uuid[];
  v_attempt integer;
  v_valid boolean;
begin
  if v_actor is null then raise exception 'Unauthorized'; end if;
  select role into v_role from public.user_roles where user_id = v_actor;
  if v_role not in ('organizer', 'admin') then raise exception 'Forbidden'; end if;

  perform pg_advisory_xact_lock(hashtext(p_event_id::text));

  if p_finalize then
    if exists (
      select 1 from public.santa_assignments
      where event_id = p_event_id and finalized
    ) then
      raise exception 'Matching is already finalized';
    end if;
    select count(*) into v_count
      from public.santa_assignments
      where event_id = p_event_id;
    if v_count = 0 then raise exception 'Generate assignments before finalizing'; end if;
    update public.santa_assignments set finalized = true
      where event_id = p_event_id;
    insert into public.audit_logs(actor_id, action, entity, entity_id)
      values (v_actor, 'secret_santa_finalize', 'event', p_event_id::text);
    return jsonb_build_object('finalized', true);
  end;

  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
  ) then
    raise exception 'Matching is finalized and cannot be restarted';
  end if;

  select array_agg(user_id order by user_id)
    into v_ids
    from public.santa_participants
    where event_id = p_event_id and active;
  v_count := coalesce(array_length(v_ids, 1), 0);
  if v_count < 2 then raise exception 'At least two participants are required'; end if;

  v_valid := false;
  for v_attempt in 1..500 loop
    v_recipients := v_ids;
    v_recipients := (
      select array_agg(item order by random())
      from unnest(v_recipients) item
    );
    v_valid := true;
    for v_index in 1..v_count loop
      v_giver := v_ids[v_index];
      v_recipient := v_recipients[v_index];
      if v_giver = v_recipient then v_valid := false; exit; end if;
      if exists (
        select 1 from public.santa_exclusions
        where event_id = p_event_id
          and giver_id = v_giver
          and recipient_id = v_recipient
      ) then v_valid := false; exit; end if;
    end loop;
    exit when v_valid;
  end loop;

  if not v_valid then raise exception 'No valid matching exists for the current exclusions'; end if;

  delete from public.santa_assignments where event_id = p_event_id;

  for v_index in 1..v_count loop
    insert into public.santa_assignments(event_id, giver_id, recipient_id, finalized)
    values (p_event_id, v_ids[v_index], v_recipients[v_index], false);
  end loop;

  insert into public.audit_logs(actor_id, action, entity, entity_id)
    values (
      v_actor,
      case when p_restart then 'secret_santa_restart' else 'secret_santa_generate' end,
      'event',
      p_event_id::text
    );
  return jsonb_build_object('assignmentsCreated', v_count);
end;
$$;

revoke all on function public.generate_secret_santa(uuid, boolean, boolean) from public;
grant execute on function public.generate_secret_santa(uuid, boolean, boolean) to authenticated;
