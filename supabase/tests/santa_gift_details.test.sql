begin;
select plan(12);

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('51000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'gift-details-a@example.invalid', '', now(), '{}', '{}'),
  ('51000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'gift-details-b@example.invalid', '', now(), '{}', '{}')
on conflict (id) do nothing;
insert into public.events(id, name, status)
values ('52000000-0000-4000-8000-000000000001', 'Gift details regression event', 'published')
on conflict (id) do nothing;
insert into public.santa_participants(event_id, user_id, active)
values
  ('52000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', true),
  ('52000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', false)
on conflict (event_id, user_id) do update set active = excluded.active;

select ok(has_function_privilege('authenticated', 'public.update_my_santa_gift_details(uuid,text,jsonb,text)', 'EXECUTE'), 'authenticated can call gift details RPC');
select ok(not has_table_privilege('authenticated', 'public.santa_participants', 'UPDATE'), 'authenticated cannot update participant rows directly');
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '51000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', 'books', '{"favorite_color":"blue"}', 'Please avoid scented items.')$$,
  'active participant can update own wishlist and gift details'
);
reset role;
select is((select gift_preferences from public.santa_participants where event_id = '52000000-0000-4000-8000-000000000001' and user_id = '51000000-0000-4000-8000-000000000001'), '{"favorite_color": "blue"}'::jsonb, 'gift preferences are saved');
select is((select wishlist from public.santa_participants where event_id = '52000000-0000-4000-8000-000000000001' and user_id = '51000000-0000-4000-8000-000000000001'), 'books', 'wishlist is saved atomically');
select is((select notes from public.santa_participants where event_id = '52000000-0000-4000-8000-000000000001' and user_id = '51000000-0000-4000-8000-000000000001'), 'Please avoid scented items.', 'gift notes are saved');
set local role authenticated;
select set_config('request.jwt.claim.sub', '51000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', '', '[]', '')$$, 'P0001', 'Gift preferences must be a JSON object', 'array preferences are rejected');
select throws_ok($$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', '', jsonb_build_object('x', repeat('x', 5000)), '')$$, 'P0001', 'Gift preferences are too large', 'preferences above 4096 bytes are rejected');
select throws_ok($$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', repeat('x', 501), '{}', '')$$, 'P0001', 'Wishlist is too long', 'wishlist above 500 characters is rejected');
select throws_ok($$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', '', '{}', repeat('x', 1001))$$, 'P0001', 'Gift notes are too long', 'notes above 1000 characters are rejected');
select set_config('request.jwt.claim.sub', '51000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', '', '{}', '')$$, 'P0001', 'Join the event before editing gift details', 'inactive participant cannot edit');
reset role;
insert into public.santa_assignments(event_id, giver_id, recipient_id, finalized)
values ('52000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '51000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.update_my_santa_gift_details('52000000-0000-4000-8000-000000000001', '', '{}', '')$$, 'P0001', 'Gift details cannot change after matching finalization', 'finalized assignment locks gift details');

select * from finish();
rollback;
