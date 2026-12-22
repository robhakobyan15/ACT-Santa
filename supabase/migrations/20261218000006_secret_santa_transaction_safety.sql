-- Serialize every operation that can change matching membership or assignments.
-- A reset is the explicit organizer-controlled step that unlocks membership changes.

-- Randomized augmenting-path matching is complete for bipartite assignments and
-- avoids the probabilistic false-negative behavior of bounded permutation retries.
create or replace function public._try_secret_santa_augment(
  p_event_id uuid,
  p_participants uuid[],
  p_giver_index integer,
  p_recipient_by_giver uuid[],
  p_seen_recipients uuid[]
)
returns uuid[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_candidate uuid;
  v_owner_index integer;
  v_result uuid[];
begin
  if p_giver_index > coalesce(array_length(p_participants, 1), 0) then
    return p_recipient_by_giver;
  end if;

  for v_candidate in
    select participant.user_id
    from unnest(p_participants) as participant(user_id)
    where not (participant.user_id = any(p_seen_recipients))
      and participant.user_id <> p_participants[p_giver_index]
      and not exists (
        select 1 from public.santa_exclusions exclusion
        where exclusion.event_id = p_event_id
          and exclusion.giver_id = p_participants[p_giver_index]
          and exclusion.recipient_id = participant.user_id
      )
    order by random()
  loop
    v_owner_index := array_position(p_recipient_by_giver, v_candidate);
    if v_owner_index is null then
      v_result := p_recipient_by_giver;
      v_result[p_giver_index] := v_candidate;
      return v_result;
    end if;

    v_result := public._try_secret_santa_augment(
      p_event_id,
      p_participants,
      v_owner_index,
      p_recipient_by_giver,
      p_seen_recipients || v_candidate
    );
    if v_result is not null then
      v_result[p_giver_index] := v_candidate;
      return v_result;
    end if;
  end loop;

  return null;
end;
$$;

revoke all on function public._try_secret_santa_augment(uuid, uuid[], integer, uuid[], uuid[]) from public;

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
  if p_event_id is null or p_active is null then raise exception 'Invalid participation request'; end if;

  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));

  if not exists (
    select 1 from public.events
    where id = p_event_id and status = 'published'
  ) then raise exception 'Event is not open'; end if;

  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
  ) then raise exception 'Finalized matching cannot be reset'; end if;
  if exists (select 1 from public.santa_assignments where event_id = p_event_id) then
    raise exception 'Matching exists; an organizer must reset it before participation can change';
  end if;

  insert into public.santa_participants(event_id, user_id, active)
  values (p_event_id, v_user_id, p_active)
  on conflict (event_id, user_id) do update set active = excluded.active;
end;
$$;

revoke all on function public.set_santa_participation(uuid, boolean) from public;
grant execute on function public.set_santa_participation(uuid, boolean) to authenticated;

create or replace function public.reset_secret_santa(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role act_role;
  v_deleted integer;
begin
  if v_actor is null then raise exception 'Unauthorized'; end if;
  if p_event_id is null then raise exception 'Invalid event'; end if;

  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));

  select role into v_role from public.user_roles where user_id = v_actor;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'Forbidden';
  end if;
  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
  ) then
    raise exception 'Finalized matching cannot be reset';
  end if;

  delete from public.santa_assignments where event_id = p_event_id;
  get diagnostics v_deleted = row_count;

  insert into public.audit_logs(actor_id, action, entity, entity_id, metadata)
  values (
    v_actor,
    'secret_santa_reset',
    'event',
    p_event_id::text,
    jsonb_build_object('assignmentsDeleted', v_deleted)
  );
  return jsonb_build_object('assignmentsDeleted', v_deleted, 'reset', true);
end;
$$;

revoke all on function public.reset_secret_santa(uuid) from public;
grant execute on function public.reset_secret_santa(uuid) to authenticated;

create or replace function public.set_secret_santa_exclusion(
  p_event_id uuid,
  p_giver_id uuid,
  p_recipient_id uuid,
  p_excluded boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role act_role;
begin
  if v_actor is null then raise exception 'Unauthorized'; end if;
  if p_event_id is null or p_giver_id is null or p_recipient_id is null or p_excluded is null then
    raise exception 'Invalid exclusion request';
  end if;
  if p_giver_id = p_recipient_id then raise exception 'A participant cannot exclude themselves'; end if;

  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));

  select role into v_role from public.user_roles where user_id = v_actor;
  if v_role is null or v_role not in ('organizer', 'admin') then raise exception 'Forbidden'; end if;
  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
  ) then raise exception 'Finalized matching cannot be reset'; end if;
  if exists (select 1 from public.santa_assignments where event_id = p_event_id) then
    raise exception 'Matching exists; an organizer must reset it before exclusions can change';
  end if;
  if not exists (
    select 1 from public.santa_participants
    where event_id = p_event_id and user_id = p_giver_id and active
  ) or not exists (
    select 1 from public.santa_participants
    where event_id = p_event_id and user_id = p_recipient_id and active
  ) then raise exception 'Both exclusion participants must be active'; end if;

  if p_excluded then
    insert into public.santa_exclusions(event_id, giver_id, recipient_id)
    values (p_event_id, p_giver_id, p_recipient_id)
    on conflict do nothing;
  else
    delete from public.santa_exclusions
    where event_id = p_event_id and giver_id = p_giver_id and recipient_id = p_recipient_id;
  end if;

  insert into public.audit_logs(actor_id, action, entity, entity_id, metadata)
  values (
    v_actor,
    case when p_excluded then 'secret_santa_exclusion_add' else 'secret_santa_exclusion_remove' end,
    'event',
    p_event_id::text,
    jsonb_build_object('giverId', p_giver_id, 'recipientId', p_recipient_id)
  );
end;
$$;

revoke all on function public.set_secret_santa_exclusion(uuid, uuid, uuid, boolean) from public;
grant execute on function public.set_secret_santa_exclusion(uuid, uuid, uuid, boolean) to authenticated;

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
  v_existing integer;
  v_index integer;
  v_ids uuid[];
  v_recipients uuid[];
begin
  if v_actor is null then raise exception 'Unauthorized'; end if;
  if p_event_id is null or p_restart is null or p_finalize is null then
    raise exception 'Invalid matching request';
  end if;
  if p_restart and p_finalize then raise exception 'Restart and finalize cannot be combined'; end if;

  select role into v_role from public.user_roles where user_id = v_actor;
  if v_role is null or v_role not in ('organizer', 'admin') then
    raise exception 'Forbidden';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('act_santa:' || p_event_id::text, 0));

  select count(*) into v_existing
  from public.santa_assignments
  where event_id = p_event_id;

  if p_finalize then
    if v_existing = 0 then raise exception 'Generate assignments before finalizing'; end if;
    if exists (
      select 1 from public.santa_assignments
      where event_id = p_event_id and finalized
    ) then raise exception 'Matching is already finalized'; end if;

    select count(*) into v_count
    from public.santa_participants
    where event_id = p_event_id and active;

    if v_count < 2 or v_existing <> v_count then
      raise exception 'Matching does not cover the active participant set';
    end if;
    if exists (
      select 1
      from public.santa_participants participant
      where participant.event_id = p_event_id
        and participant.active
        and not exists (
          select 1 from public.santa_assignments assignment
          where assignment.event_id = p_event_id
            and assignment.giver_id = participant.user_id
        )
    ) then raise exception 'An active participant is missing a giver assignment'; end if;
    if exists (
      select 1
      from public.santa_participants participant
      where participant.event_id = p_event_id
        and participant.active
        and not exists (
          select 1 from public.santa_assignments assignment
          where assignment.event_id = p_event_id
            and assignment.recipient_id = participant.user_id
        )
    ) then raise exception 'An active participant is missing a recipient assignment'; end if;
    if (
      select count(distinct assignment.giver_id)
      from public.santa_assignments assignment
      where assignment.event_id = p_event_id
    ) <> v_count or (
      select count(distinct assignment.recipient_id)
      from public.santa_assignments assignment
      where assignment.event_id = p_event_id
    ) <> v_count then
      raise exception 'Matching does not contain unique giver and recipient assignments';
    end if;
    if exists (
      select 1
      from public.santa_assignments assignment
      where assignment.event_id = p_event_id
        and not exists (
          select 1 from public.santa_participants participant
          where participant.event_id = p_event_id
            and participant.active
            and participant.user_id = assignment.giver_id
        )
    ) then raise exception 'Matching contains an inactive giver'; end if;
    if exists (
      select 1
      from public.santa_assignments assignment
      where assignment.event_id = p_event_id
        and not exists (
          select 1 from public.santa_participants participant
          where participant.event_id = p_event_id
            and participant.active
            and participant.user_id = assignment.recipient_id
        )
    ) then raise exception 'Matching contains an inactive recipient'; end if;
    if exists (
      select 1 from public.santa_assignments assignment
      where assignment.event_id = p_event_id
        and assignment.giver_id = assignment.recipient_id
    ) then raise exception 'Matching contains a self-assignment'; end if;
    if exists (
      select 1
      from public.santa_assignments assignment
      join public.santa_exclusions exclusion
        on exclusion.event_id = assignment.event_id
       and exclusion.giver_id = assignment.giver_id
       and exclusion.recipient_id = assignment.recipient_id
      where assignment.event_id = p_event_id
    ) then raise exception 'Matching violates an exclusion'; end if;

    update public.santa_assignments
    set finalized = true
    where event_id = p_event_id;
    insert into public.audit_logs(actor_id, action, entity, entity_id)
    values (v_actor, 'secret_santa_finalize', 'event', p_event_id::text);
    return jsonb_build_object('finalized', true, 'assignments', v_count);
  end if;

  if exists (
    select 1 from public.santa_assignments
    where event_id = p_event_id and finalized
  ) then raise exception 'Matching is finalized and cannot be changed'; end if;
  if v_existing > 0 and not p_restart then
    raise exception 'Matching already exists; set restart=true to replace it';
  end if;

  select array_agg(participant.user_id order by exclusion_count desc, participant.user_id)
  into v_ids
  from (
    select santa.user_id, count(exclusion.recipient_id) as exclusion_count
    from public.santa_participants santa
    left join public.santa_exclusions exclusion
      on exclusion.event_id = santa.event_id
     and exclusion.giver_id = santa.user_id
    where santa.event_id = p_event_id and santa.active
    group by santa.user_id
  ) participant;
  v_count := coalesce(array_length(v_ids, 1), 0);
  if v_count < 2 then raise exception 'At least two participants are required'; end if;

  v_recipients := array_fill(null::uuid, array[v_count]);
  for v_index in 1..v_count loop
    v_recipients := public._try_secret_santa_augment(
      p_event_id,
      v_ids,
      v_index,
      v_recipients,
      '{}'::uuid[]
    );
    if v_recipients is null then
      raise exception 'No valid matching exists for the current exclusions';
    end if;
  end loop;

  -- A prior matching is removed only after restart=true and a valid replacement is ready.
  delete from public.santa_assignments where event_id = p_event_id;
  for v_index in 1..v_count loop
    insert into public.santa_assignments(event_id, giver_id, recipient_id, finalized)
    values (p_event_id, v_ids[v_index], v_recipients[v_index], false);
  end loop;

  insert into public.audit_logs(actor_id, action, entity, entity_id)
  values (
    v_actor,
    case when v_existing > 0 then 'secret_santa_restart' else 'secret_santa_generate' end,
    'event',
    p_event_id::text
  );
  return jsonb_build_object('assignmentsCreated', v_count, 'restarted', v_existing > 0);
end;
$$;

revoke all on function public.generate_secret_santa(uuid, boolean, boolean) from public;
grant execute on function public.generate_secret_santa(uuid, boolean, boolean) to authenticated;

-- Assignment writes must go through the locked, audited SECURITY DEFINER functions.
revoke insert, update, delete on public.santa_assignments from anon, authenticated;
grant select on public.santa_assignments to authenticated;
revoke insert, update, delete on public.santa_exclusions from anon, authenticated;
grant select on public.santa_exclusions to authenticated;
