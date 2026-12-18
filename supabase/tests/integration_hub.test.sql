begin;
create extension if not exists pgtap;
select plan(9);

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('30000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hub-admin@example.invalid', '', now(), '{}', '{}'),
  ('30000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'hub-user@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;
update public.user_roles set role = 'admin' where user_id = '30000000-0000-4000-8000-000000000001';
update public.user_roles set role = 'student' where user_id = '30000000-0000-4000-8000-000000000002';

select has_table('public', 'integration_checks', 'integration check audit table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.integration_checks'::regclass), 'integration check table has RLS enabled');
select ok((select prosecdef from pg_proc where oid = 'public.record_act_integration_check(text,text,integer,integer)'::regprocedure), 'status recording function is SECURITY DEFINER');
select ok((select proconfig @> array['search_path=public'] from pg_proc where oid = 'public.record_act_integration_check(text,text,integer,integer)'::regprocedure), 'status recording function fixes search_path');
select ok(
  not has_table_privilege('authenticated', 'public.integration_checks', 'INSERT')
  and not has_table_privilege('authenticated', 'public.integration_checks', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.integration_checks', 'DELETE'),
  'authenticated users have no direct audit writes'
);

select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$select public.record_act_integration_check('github','healthy',1,200)$$,
  'P0001', 'Organizer or administrator access required',
  'regular user cannot record provider health'
);

select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.record_act_integration_check('github','healthy',2,200)$$,
  'administrator can record a provider check'
);
select is(
  (select count(*)::integer from public.integration_checks where provider_id = 'github' and checked_by = '30000000-0000-4000-8000-000000000001'),
  1,
  'check audit stores actor and non-sensitive result'
);
select is(
  (select health_status from public.integration_registry where provider_id = 'github'),
  'healthy',
  'latest check updates registry health'
);

select * from finish();
rollback;
