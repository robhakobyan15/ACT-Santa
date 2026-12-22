begin;
create extension if not exists pgtap;
select plan(37);

-- Isolated fixture: one organizer, three active participants, one inactive participant.
insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'organizer-santa-test@example.invalid', '', now(), '{}', '{}'),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'santa-a-test@example.invalid', '', now(), '{}', '{}'),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'santa-b-test@example.invalid', '', now(), '{}', '{}'),
  ('10000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'santa-c-test@example.invalid', '', now(), '{}', '{}'),
  ('10000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'santa-inactive-test@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;

update public.user_roles
set role = 'organizer'
where user_id = '10000000-0000-4000-8000-000000000001';

insert into public.events(id, name, status)
values ('20000000-0000-4000-8000-000000000001', 'Secret Santa regression fixture', 'published')
on conflict (id) do nothing;

insert into public.santa_participants(event_id, user_id, active)
values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', true),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', true),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', true),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', false)
on conflict (event_id, user_id) do update set active = excluded.active;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$select public.set_secret_santa_exclusion('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', true)$$,
  'P0001',
  'Forbidden',
  'participants cannot change organizer-defined exclusions'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.set_secret_santa_exclusion('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', true)$$,
  'organizer can set an exclusion before generation'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select is(
  public.get_my_santa_recipient('20000000-0000-4000-8000-000000000001') is null,
  true,
  'recipient is not revealed before matching finalization'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.set_secret_santa_exclusion('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004', true)$$,
  'organizer can exclude a second recipient before generation'
);
select throws_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', false, false)$$,
  'P0001',
  'No valid matching exists for the current exclusions',
  'matching rejects an infeasible exclusion set'
);
select lives_ok(
  $$select public.set_secret_santa_exclusion('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004', false)$$,
  'organizer can remove an exclusion before generation'
);
select is(
  (select count(*)::integer from public.santa_exclusions where event_id = '20000000-0000-4000-8000-000000000001'),
  1,
  'exclusion is persisted'
);
select lives_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', false, false)$$,
  'initial generation creates a pending matching'
);
select is(
  (select count(*)::integer from public.santa_assignments where event_id = '20000000-0000-4000-8000-000000000001'),
  3,
  'one assignment exists for each active participant'
);
select is(
  (select count(*)::integer from public.santa_assignments a
   where a.event_id = '20000000-0000-4000-8000-000000000001'
     and (a.giver_id = a.recipient_id or exists (
       select 1 from public.santa_exclusions e
       where e.event_id = a.event_id and e.giver_id = a.giver_id and e.recipient_id = a.recipient_id
     ))),
  0,
  'matching contains no self assignment or excluded pair'
);
select is(
  (select count(*)::integer from public.santa_assignments a
   where a.event_id = '20000000-0000-4000-8000-000000000001'
     and not exists (select 1 from public.santa_participants p where p.event_id = a.event_id and p.user_id = a.giver_id and p.active)
     or a.event_id = '20000000-0000-4000-8000-000000000001'
     and not exists (select 1 from public.santa_participants p where p.event_id = a.event_id and p.user_id = a.recipient_id and p.active)),
  0,
  'inactive users are absent as givers and recipients'
);

select set_config(
  'act.test.assignment_snapshot',
  (select string_agg(giver_id::text || ':' || recipient_id::text, ',' order by giver_id)
   from public.santa_assignments where event_id = '20000000-0000-4000-8000-000000000001'),
  true
);
select throws_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', false, false)$$,
  'P0001',
  'Matching already exists; set restart=true to replace it',
  'restart=false refuses to replace an existing pending matching'
);
select is(
  (select string_agg(giver_id::text || ':' || recipient_id::text, ',' order by giver_id)
   from public.santa_assignments where event_id = '20000000-0000-4000-8000-000000000001'),
  current_setting('act.test.assignment_snapshot'),
  'a refused generation leaves every assignment unchanged'
);
select throws_ok(
  $$select public.set_santa_participation('20000000-0000-4000-8000-000000000001', false)$$,
  'P0001',
  'Matching exists; an organizer must reset it before participation can change',
  'membership cannot change while pending assignments exist'
);
select throws_ok(
  $$select public.set_secret_santa_exclusion('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', false)$$,
  'P0001',
  'Matching exists; an organizer must reset it before exclusions can change',
  'exclusions cannot change while assignments are pending'
);
select lives_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', true, false)$$,
  'restart=true regenerates an unfinalized matching'
);
select is(
  (select count(*)::integer from public.audit_logs where entity_id = '20000000-0000-4000-8000-000000000001' and action = 'secret_santa_restart'),
  1,
  'successful restart is audited'
);
select lives_ok(
  $$select public.reset_secret_santa('20000000-0000-4000-8000-000000000001')$$,
  'organizer can explicitly reset an unfinalized matching'
);
select is(
  (select count(*)::integer from public.santa_assignments where event_id = '20000000-0000-4000-8000-000000000001'),
  0,
  'explicit reset removes pending assignments'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
select lives_ok(
  $$select public.set_santa_participation('20000000-0000-4000-8000-000000000001', false)$$,
  'membership changes after the organizer reset'
);
select is(
  (select count(*)::integer from public.santa_participants where event_id = '20000000-0000-4000-8000-000000000001' and active),
  2,
  'departure is persisted'
);
select lives_ok(
  $$select public.set_santa_participation('20000000-0000-4000-8000-000000000001', true)$$,
  'participant can rejoin before another matching exists'
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
reset role;
delete from public.santa_exclusions
where event_id = '20000000-0000-4000-8000-000000000001';
set local role authenticated;

select lives_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', false, false)$$,
  'generation succeeds after membership is stable'
);

-- Simulate stale/corrupt pending state left by an older implementation.
reset role;
with removed as (
  delete from public.santa_assignments
  where event_id = '20000000-0000-4000-8000-000000000001'
    and giver_id = '10000000-0000-4000-8000-000000000002'
  returning recipient_id
)
insert into public.santa_assignments(event_id, giver_id, recipient_id, finalized)
select '20000000-0000-4000-8000-000000000001',
       '10000000-0000-4000-8000-000000000005', recipient_id, false
from removed;
set local role authenticated;
select throws_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', false, true)$$,
  'P0001',
  'An active participant is missing a giver assignment',
  'finalization rejects stale inactive assignments and missing active givers'
);
select lives_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', true, false)$$,
  'organizer can repair corrupt unfinalized state by explicit restart'
);
select lives_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', false, true)$$,
  'complete valid matching can be finalized'
);
select is(
  (select count(*)::integer from public.santa_assignments where event_id = '20000000-0000-4000-8000-000000000001' and finalized),
  3,
  'finalization locks every assignment atomically'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select is(
  public.get_my_santa_recipient('20000000-0000-4000-8000-000000000001') is not null,
  true,
  'active giver can reveal their recipient after finalization'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select throws_ok(
  $$select public.reset_secret_santa('20000000-0000-4000-8000-000000000001')$$,
  'P0001',
  'Finalized matching cannot be reset',
  'finalized matching cannot be reset'
);
select throws_ok(
  $$select public.generate_secret_santa('20000000-0000-4000-8000-000000000001', true, false)$$,
  'P0001',
  'Matching is finalized and cannot be changed',
  'finalized matching cannot be restarted'
);
select throws_ok(
  $$select public.set_santa_participation('20000000-0000-4000-8000-000000000001', false)$$,
  'P0001',
  'Finalized matching cannot be reset',
  'membership cannot change after finalization'
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select is(
  (select count(*)::integer from public.santa_assignments
   where event_id = '20000000-0000-4000-8000-000000000001'
     and giver_id <> '10000000-0000-4000-8000-000000000002'),
  0,
  'participant cannot read another giver assignment'
);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
select is(
  public.get_my_santa_recipient('20000000-0000-4000-8000-000000000001') is null,
  true,
  'inactive user cannot retrieve a recipient'
);
select is(
  (select count(*)::integer from public.audit_logs where entity_id = '20000000-0000-4000-8000-000000000001' and action = 'secret_santa_generate'),
  2,
  'initial and post-reset generation are audited'
);
select is(
  (select count(*)::integer from public.audit_logs where entity_id = '20000000-0000-4000-8000-000000000001' and action = 'secret_santa_restart'),
  2,
  'each successful restart is audited'
);
select is(
  (select count(*)::integer from public.audit_logs where entity_id = '20000000-0000-4000-8000-000000000001' and action = 'secret_santa_reset'),
  1,
  'explicit reset is audited'
);
select is(
  (select count(*)::integer from public.audit_logs where entity_id = '20000000-0000-4000-8000-000000000001' and action = 'secret_santa_finalize'),
  1,
  'finalization is audited'
);

select * from finish();
rollback;
