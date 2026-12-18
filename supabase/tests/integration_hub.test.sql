begin;
create extension if not exists pgtap;
select plan(14);

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('30000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hub-admin@example.invalid', '', now(), '{}', '{}'),
  ('30000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'hub-user@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;
update public.user_roles set role = 'admin' where user_id = '30000000-0000-4000-8000-000000000001';
update public.user_roles set role = 'student' where user_id = '30000000-0000-4000-8000-000000000002';

select has_table('public', 'integration_checks', 'integration check audit table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.integration_checks'::regclass), 'integration check table has RLS enabled');
select ok((select prosecdef from pg_proc where oid = 'public.record_act_integration_check(text,text,integer,integer,uuid)'::regprocedure), 'status recording function is SECURITY DEFINER');
select ok((select proconfig @> array['search_path=public'] from pg_proc where oid = 'public.record_act_integration_check(text,text,integer,integer,uuid)'::regprocedure), 'status recording function fixes search_path');
select ok(
  not has_table_privilege('authenticated', 'public.integration_checks', 'INSERT')
  and not has_table_privilege('authenticated', 'public.integration_checks', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.integration_checks', 'DELETE'),
  'authenticated users have no direct audit writes'
);
select ok(
  not has_table_privilege('authenticated', 'public.integration_registry', 'INSERT')
  and not has_table_privilege('authenticated', 'public.integration_registry', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.integration_registry', 'DELETE'),
  'authenticated users have no direct integration metadata writes'
);

select ok(
  not has_function_privilege('authenticated', 'public.record_act_integration_check(text,text,integer,integer,uuid)', 'EXECUTE'),
  'authenticated users cannot forge integration check results'
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.integration_checks), 0, 'ordinary authenticated users cannot read integration audit history');
select is((select count(*)::integer from public.integration_registry), 0, 'ordinary authenticated users cannot read integration administration metadata');
reset role;
select ok(
  has_function_privilege('service_role', 'public.record_act_integration_check(text,text,integer,integer,uuid)', 'EXECUTE'),
  'backend service role can record verified integration checks'
);
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;
select throws_ok(
  $$select public.record_act_integration_check('github','healthy',1,200,'30000000-0000-4000-8000-000000000002')$$,
  'P0001', 'Verified administrator identity required',
  'service role cannot attribute a check to a non-admin account'
);
select lives_ok(
  $$select public.record_act_integration_check('github','healthy',2,200,'30000000-0000-4000-8000-000000000001')$$,
  'backend can record a check attributed to a verified administrator'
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

reset role;
select * from finish();
rollback;
