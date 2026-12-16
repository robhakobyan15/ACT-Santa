create extension if not exists pgcrypto;

create type public.act_role as enum ('student', 'teacher', 'organizer', 'admin');
create type public.submission_status as enum ('pending', 'approved', 'rejected', 'changes_requested');
create type public.integration_type as enum ('external', 'embedded', 'api_integrated', 'native');

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  account_id uuid not null default gen_random_uuid() unique,
  full_name text,
  email text,
  avatar_url text,
  designation act_role not null default 'student',
  department text,
  study_group text,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role act_role not null default 'student',
  assigned_by uuid references auth.users(id),
  assigned_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role in ('organizer', 'admin')
  );
$$;

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text,
  description text,
  url text not null unique,
  category text,
  integration_type integration_type not null default 'external',
  required_permissions text[] not null default '{}',
  enabled boolean not null default true,
  display_order integer not null default 100,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending',
  unique(event_id, user_id)
);

create table if not exists public.santa_participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  wishlist text not null default '',
  gift_preferences jsonb not null default '{}'::jsonb,
  notes text,
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  unique(event_id, user_id)
);

create table if not exists public.santa_exclusions (
  event_id uuid not null references public.events(id) on delete cascade,
  giver_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  primary key(event_id, giver_id, recipient_id)
);

create table if not exists public.santa_assignments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  giver_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  finalized boolean not null default false,
  created_at timestamptz not null default now(),
  unique(event_id, giver_id),
  unique(event_id, recipient_id),
  check (giver_id <> recipient_id)
);

create table if not exists public.dress_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  collection text,
  category text,
  image_url text,
  details jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  display_order integer not null default 100
);

create table if not exists public.dress_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  collection text,
  image_path text,
  status submission_status not null default 'pending',
  organizer_notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.dress_priorities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  priority smallint not null check (priority between 1 and 3),
  catalog_item_id uuid references public.dress_catalog(id),
  submission_id uuid references public.dress_submissions(id),
  unique(user_id, event_id, priority),
  check ((catalog_item_id is null) <> (submission_id is null))
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  action text not null,
  entity text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.applications enable row level security;
alter table public.events enable row level security;
alter table public.event_registrations enable row level security;
alter table public.santa_participants enable row level security;
alter table public.santa_exclusions enable row level security;
alter table public.santa_assignments enable row level security;
alter table public.dress_catalog enable row level security;
alter table public.dress_submissions enable row level security;
alter table public.dress_priorities enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles are readable by owner" on public.profiles for select using (id = auth.uid());
create policy "profiles editable by owner" on public.profiles for update using (id = auth.uid());
create policy "roles visible only to admins" on public.user_roles for select using (public.is_admin());
create policy "applications public" on public.applications for select using (enabled);
create policy "applications admin" on public.applications for all using (public.is_admin()) with check (public.is_admin());
create policy "events public" on public.events for select using (status = 'published');
create policy "events admin" on public.events for all using (public.is_admin()) with check (public.is_admin());
create policy "registrations owner" on public.event_registrations for select using (user_id = auth.uid());
create policy "registrations owner write" on public.event_registrations for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "santa participant owner" on public.santa_participants for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "santa exclusions admin" on public.santa_exclusions for all using (public.is_admin()) with check (public.is_admin());
create policy "santa assignment giver only" on public.santa_assignments for select using (giver_id = auth.uid() and finalized);
create policy "santa assignments admin" on public.santa_assignments for all using (public.is_admin()) with check (public.is_admin());
create policy "dress catalog public" on public.dress_catalog for select using (enabled);
create policy "dress catalog admin" on public.dress_catalog for all using (public.is_admin()) with check (public.is_admin());
create policy "dress submission owner" on public.dress_submissions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dress submission admin" on public.dress_submissions for all using (public.is_admin()) with check (public.is_admin());
create policy "dress priorities owner" on public.dress_priorities for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications owner" on public.notifications for select using (user_id = auth.uid());
create policy "audit admin" on public.audit_logs for select using (public.is_admin());

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name, email, avatar_url)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.email, new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do update set full_name=excluded.full_name, email=excluded.email, avatar_url=excluded.avatar_url;
  insert into public.user_roles(user_id, role) values (new.id, 'student')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_auth_user();

insert into public.applications(name, icon, description, url, category, integration_type, enabled, display_order)
values
  ('ACT Portal','🎓','Student and teacher portal.','https://portal.actcollege.am/','Portal','external',true,10),
  ('ACT College','🏫','Official ACT College website.','https://actcollege.am/','Official website','external',true,20),
  ('ACT Esports','🎮','ACT Esports application.','#','Platform','external',false,30),
  ('ACT Christmas Party','🎄','Costume party and Secret Santa.','#dress','Event','native',true,40)
on conflict do nothing;

insert into storage.buckets(id, name, public)
values ('dress-submissions','dress-submissions',false)
on conflict (id) do update set public=false;

create policy "dress uploads owner insert"
on storage.objects for insert
with check (
  bucket_id = 'dress-submissions'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "dress uploads owner read"
on storage.objects for select
using (
  bucket_id = 'dress-submissions'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_admin()
  )
);

create policy "dress uploads owner delete"
on storage.objects for delete
using (
  bucket_id = 'dress-submissions'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_admin()
  )
);
