begin;
select plan(24);

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values ('71000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hardening-quota-test@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;

select ok(has_column('public', 'event_registrations', 'created_at'), 'event registrations have a persisted event-history timestamp');
select ok(has_index('public', 'event_registrations', 'event_registrations_user_created_idx'), 'user event history has a pagination index');
select ok(has_table_privilege('authenticated', 'public.dress_priorities', 'SELECT'), 'participants can read their RLS-scoped priorities');
select ok(not has_table_privilege('authenticated', 'public.dress_priorities', 'INSERT'), 'ranked priorities cannot bypass the validating RPC');
select ok(not has_table_privilege('authenticated', 'public.dress_priorities', 'UPDATE'), 'ranked priorities cannot be changed outside the atomic RPC');
select ok(not has_table_privilege('authenticated', 'public.dress_priorities', 'DELETE'), 'ranked priorities cannot be deleted outside the atomic RPC');

select ok(has_function('public', 'consume_act_ai_quota', array[]::name[]), 'AI quota has no caller-supplied limit argument');
select ok(not has_function('public', 'consume_act_ai_quota', array['integer']::name[]), 'caller-controlled quota overload has been removed');
select ok(has_function_privilege('authenticated', 'public.consume_act_ai_quota()', 'EXECUTE'), 'authenticated users can consume their fixed quota');
select ok(not has_table_privilege('authenticated', 'public.ai_global_rate_limits', 'SELECT'), 'global quota state is private');
select ok(not has_table_privilege('authenticated', 'public.ai_global_rate_limits', 'UPDATE'), 'global quota state cannot be edited by clients');

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000001', true);
set local role authenticated;
select is(
  (select count(*)::integer from generate_series(1, 10) as calls where public.consume_act_ai_quota()),
  10,
  'the first ten per-user requests in a minute are allowed'
);
select is(public.consume_act_ai_quota(), false, 'the eleventh per-user request is denied');
reset role;

select ok(has_column('public', 'ai_usage', 'request_id'), 'usage rows have an idempotency key');
select ok(has_index('public', 'ai_usage', 'ai_usage_request_id_unique'), 'usage request IDs are unique');
select ok(has_function_privilege('service_role', 'public.record_act_ai_usage_server(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE'), 'only the service role is granted authoritative usage recording');
select ok(not has_function_privilege('authenticated', 'public.record_act_ai_usage_server(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE'), 'authenticated users cannot call authoritative usage recording');

select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;
select lives_ok(
  $$select public.record_act_ai_usage_server('72000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001', 'openai', 'test-model', 'success', 12, 4)$$,
  'service role can record verified usage'
);
select lives_ok(
  $$select public.record_act_ai_usage_server('72000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001', 'openai', 'test-model', 'success', 12, 4)$$,
  'replaying the same signed request is idempotent'
);
reset role;
select is(
  (select count(*)::integer from public.ai_usage where request_id = '72000000-0000-4000-8000-000000000001'),
  1,
  'a replay creates only one authoritative usage row'
);

select ok(has_policy('storage', 'objects', 'dress uploads owner insert'), 'private upload policy is installed');
select is((select public from storage.buckets where id = 'dress-submissions'), false, 'dress submission bucket remains private');
select is((select file_size_limit from storage.buckets where id = 'dress-submissions'), 10485760::bigint, 'storage enforces a 10 MiB maximum');
select ok(
  (select allowed_mime_types @> array['image/jpeg','image/png','image/webp']::text[] from storage.buckets where id = 'dress-submissions'),
  'storage accepts only the three supported image MIME types'
);

select * from finish();
rollback;
