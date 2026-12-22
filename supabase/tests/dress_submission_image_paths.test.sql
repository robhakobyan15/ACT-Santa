begin;
select plan(3);

select has_column('public', 'dress_submissions', 'personal_image_path', 'personal image path is stored separately');
select has_column('public', 'dress_submissions', 'inspiration_image_path', 'inspiration image path is stored separately');
select ok(
  has_column_privilege('authenticated', 'public.dress_submissions', 'personal_image_path', 'UPDATE'),
  'authenticated users have column-level update privilege for personal image path'
);
select ok(
  has_column_privilege('authenticated', 'public.dress_submissions', 'inspiration_image_path', 'UPDATE'),
  'authenticated users have column-level update privilege for inspiration image path'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.dress_submissions'::regclass),
  'dress submission table continues to enforce RLS'
);

select * from finish();
rollback;
