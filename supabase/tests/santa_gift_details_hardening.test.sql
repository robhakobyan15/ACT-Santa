begin;
select plan(8);

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('53000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'gift-hardening-a@example.invalid', '', now(), '{}', '{}'),
  ('53000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'gift-hardening-b@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;

insert into public.events(id, name, status)
values
  ('54000000-0000-4000-8000-000000000001', 'Gift published event', 'published'),
  ('54000000-0000-4000-8000-000000000002', 'Gift draft event', 'draft')
on conflict (id) do nothing;

insert into public.santa_participants(event_id, user_id, active)
values
  ('54000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001', true),
  ('54000000-0000-4000-8000-000000000002', '53000000-0000-4000-8000-000000000001', true)
on conflict (event_id, user_id) do update set active = excluded.active;

select ok(
  not has_function_privilege('authenticated', 'public.record_act_ai_usage(text,text,text,integer,integer)', 'EXECUTE'),
  'authenticated users cannot directly record AI usage'
);
select ok(
  has_function_privilege('service_role', 'public.record_act_ai_usage_server(uuid,text,text,text,integer,integer)', 'EXECUTE'),
  'service role can record authoritative AI usage'
);
select ok(
  has_function_privilege('authenticated', 'public.consume_act_ai_quota(integer)', 'EXECUTE'),
  'authenticated users can consume their fixed server quota'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '53000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.update_my_santa_gift_details('54000000-0000-4000-8000-000000000001','books','{"color":"blue"}','avoid perfume')$$,
  'published active participant can save gift details'
);
select throws_ok(
  $$select public.update_my_santa_gift_details('54000000-0000-4000-8000-000000000002','books','{}','')$$,
  'P0001',
  'Event is not open for gift details',
  'draft event rejects gift detail changes'
);
reset role;

insert into public.santa_assignments(event_id, giver_id, recipient_id, finalized)
values ('54000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '53000000-0000-4000-8000-000000000001', true);
select throws_ok(
  $$select public.update_santa_wishlist('54000000-0000-4000-8000-000000000001','books')$$,
  'P0001',
  'Gift details cannot change after matching finalization',
  'legacy wishlist RPC rejects finalized gift changes'
);
select throws_ok(
  $$select public.update_my_santa_gift_details('54000000-0000-4000-8000-000000000001','books','{}','')$$,
  'P0001',
  'Gift details cannot change after matching finalization',
  'gift details RPC rejects finalized changes'
);

reset role;
select * from finish();
rollback;
