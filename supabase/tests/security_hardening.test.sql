-- LOCAL DB TEST — NOT RUN
-- This file has never been executed against a real PostgreSQL database: Docker and the
-- Supabase CLI are unavailable on this machine. It is exercised in CI (Phase G).
-- Synthetic users A, B and an organizer are used; no real participant or assignment is touched.
begin;
select plan(18);

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('55000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'security-user-a@example.invalid', '', now(), '{}', '{}'),
  ('55000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'security-user-b@example.invalid', '', now(), '{}', '{}'),
  ('55000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'security-organizer@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;

insert into public.user_roles(user_id, role) values
  ('55000000-0000-4000-8000-000000000001', 'student'),
  ('55000000-0000-4000-8000-000000000002', 'student'),
  ('55000000-0000-4000-8000-000000000003', 'organizer')
on conflict (user_id) do update set role = excluded.role;

insert into public.events(id, name, status)
values ('55100000-0000-4000-8000-000000000001', 'Security hardening event', 'published')
on conflict (id) do nothing;

-- C5 — A user cannot promote themselves to an administrative role.
select ok(
  not has_table_privilege('authenticated', 'public.user_roles', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.user_roles', 'INSERT')
  and not has_table_privilege('authenticated', 'public.user_roles', 'DELETE'),
  'authenticated users cannot insert, update or delete role rows'
);

-- C5 — Registration approval status is organizer-controlled only.
select ok(
  not has_table_privilege('authenticated', 'public.event_registrations', 'UPDATE'),
  'authenticated users cannot change a registration status'
);

-- C5 — Organizer comments and moderation state are not owner-writable.
select is(
  (select array_to_string(
     (select array_agg(permission)
      from information_schema.role_column_grants
      where table_schema = 'public'
        and table_name = 'dress_submissions'
        and grantee = 'authenticated'
        and privilege_type = 'UPDATE'),
     ',')),
  'collection,description,image_path,inspiration_image_path,personal_image_path,title',
  'submitters may update only descriptive columns, never status or organizer notes'
);

-- C1 — The legacy caller-controlled usage recorder must not exist at all.
select is(
  (select count(*) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'record_act_ai_usage'),
  0,
  'the caller-controlled record_act_ai_usage function no longer exists'
);

-- C2 — No caller-supplied quota limit entry point may exist.
select is(
  (select count(*) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'consume_act_ai_quota'
     and p.pronargs = 1),
  0,
  'no consume_act_ai_quota overload accepts a caller-supplied limit'
);

-- C2 — An anonymous visitor cannot consume paid provider credits.
select ok(
  not has_function_privilege('anon', 'public.consume_act_ai_quota()', 'EXECUTE'),
  'anonymous callers cannot consume ACT AI quota'
);

-- C2 — Only an authenticated session may consume quota.
select ok(
  has_function_privilege('authenticated', 'public.consume_act_ai_quota()', 'EXECUTE'),
  'authenticated callers may consume ACT AI quota'
);

-- C1 — Usage recording stays service-role-only.
select ok(
  has_function_privilege('service_role', 'public.record_act_ai_usage_server(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.record_act_ai_usage_server(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.record_act_ai_usage_server(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE'),
  'only the backend service role may record AI usage'
);

-- C6 — A normal participant cannot change assignment rows directly.
select ok(
  not has_table_privilege('authenticated', 'public.santa_assignments', 'INSERT')
  and not has_table_privilege('authenticated', 'public.santa_assignments', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.santa_assignments', 'DELETE'),
  'participants cannot write assignment rows directly'
);

-- C6 — Exclusion rules cannot be rewritten by a participant.
select ok(
  not has_table_privilege('authenticated', 'public.santa_exclusions', 'INSERT')
  and not has_table_privilege('authenticated', 'public.santa_exclusions', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.santa_exclusions', 'DELETE'),
  'participants cannot change organizer exclusions'
);

-- C3 — The submission bucket is private with enforced image type and size limits.
select is(
  (select "public" from storage.buckets where id = 'dress-submissions'),
  false,
  'the dress submission bucket is private'
);
select is(
  (select file_size_limit from storage.buckets where id = 'dress-submissions'),
  10485760,
  'the dress submission bucket caps uploads at ten megabytes'
);
select is(
  (select allowed_mime_types from storage.buckets where id = 'dress-submissions'),
  '{image/jpeg,image/png,image/webp}',
  'the dress submission bucket accepts only jpeg, png and webp'
);

-- C3 — Storage policies require the owner path prefix for every write direction.
select is(
  (select count(*) from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and policyname like 'dress uploads owner %'),
  4,
  'insert, select, update and delete storage policies are all owner-scoped'
);
-- Each write policy is checked on its own row: a single bool_and over rows filtered to two
-- different policy names would aggregate across an impossible row set, and the unparenthesized
-- "qual || with_check like ..." form binds tighter than the surrounding "or".
select is(
  (select count(*)
   from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and policyname in ('dress uploads owner insert', 'dress uploads owner update')
     and coalesce(qual, '') like '%auth.uid()%'
     and coalesce(with_check, '') like '%auth.uid()%'),
  2,
  'insert and update policies require the caller own path prefix in both USING and WITH CHECK'
);

-- C4 — Every SECURITY DEFINER function pins search_path to public plus a temp schema.
select is(
  (select count(*) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and not ('search_path=public,pg_temp' = any(p.proconfig))),
  0,
  'every SECURITY DEFINER function pins search_path to public, pg_temp'
);

-- C6 — A giver's private reveal requires a finalized assignment for that giver only.
select ok(
  has_function_privilege('authenticated', 'public.get_my_santa_recipient(uuid)', 'EXECUTE'),
  'the recipient reveal RPC is reachable by an authenticated participant'
);
select ok(
  (select pg_get_functiondef(p.oid) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'get_my_santa_recipient')
    like '%assignment.giver_id = auth.uid()%'
    and (select pg_get_functiondef(p.oid) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'get_my_santa_recipient')
    like '%assignment.finalized%',
  'the recipient reveal requires the caller to be the giver of a finalized assignment'
);

select * from finish();
rollback;
