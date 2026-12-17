-- Event and profile enhancements
alter table public.profiles
  add column if not exists department text,
  add column if not exists study_group text,
  add column if not exists preferences jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.events(id) on delete cascade,
  title text not null,
  body text not null,
  published boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.announcements enable row level security;
create policy "published announcements public"
on public.announcements for select
using (published);
create policy "announcements organizer manage"
on public.announcements for all
using (public.is_admin())
with check (public.is_admin());

create table if not exists public.dress_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  catalog_item_id uuid references public.dress_catalog(id) on delete cascade,
  catalog_slug text,
  created_at timestamptz not null default now(),
  unique(user_id, catalog_item_id),
  unique(user_id, catalog_slug),
  check ((catalog_item_id is null) <> (catalog_slug is null))
);

alter table public.dress_favorites enable row level security;
create policy "dress favorites owner"
on public.dress_favorites for all
using (user_id = auth.uid())
with check (user_id = auth.uid());

create table if not exists public.integration_registry (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null unique,
  display_name text not null,
  api_endpoint text,
  authentication_type text not null default 'none',
  required_permissions text[] not null default '{}',
  connection_status text not null default 'missing_credentials',
  configuration_status text not null default 'missing',
  enabled boolean not null default true,
  health_status text not null default 'unknown',
  last_checked_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
);

alter table public.integration_registry enable row level security;
create policy "integration registry public"
on public.integration_registry for select
using (enabled);
create policy "integration registry organizer manage"
on public.integration_registry for all
using (public.is_admin())
with check (public.is_admin());

insert into public.integration_registry(
  provider_id, display_name, api_endpoint, authentication_type,
  required_permissions, connection_status, configuration_status, enabled
) values
  ('github','GitHub','https://api.github.com','oauth','{"repo:read","repo:write"}','authentication_required','missing',true),
  ('supabase','Supabase','https://egzjctpfrwxoaapggglc.supabase.co','service_or_anon','{"database","auth","storage","functions"}','configured','verified',true),
  ('netlify','Netlify','https://api.netlify.com','oauth','{"site:read","deploy:write"}','authentication_required','missing',true),
  ('openai','OpenAI','https://api.openai.com','api_key','{"chat_completions"}','missing_credentials','missing',true),
  ('gemini','Google Gemini','https://generativelanguage.googleapis.com','api_key','{"generate_content"}','missing_credentials','missing',true)
on conflict (provider_id) do nothing;

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  provider text not null,
  model text,
  status text not null,
  prompt_tokens integer,
  completion_tokens integer,
  created_at timestamptz not null default now()
);

alter table public.ai_usage enable row level security;
create policy "ai usage owner read"
on public.ai_usage for select
using (user_id = auth.uid());
create policy "ai usage organizer read"
on public.ai_usage for select
using (public.is_admin());

-- Givers may read only the recipient participant record for their finalized assignment.
create policy "secret santa recipient wishlists"
on public.santa_participants for select
using (
  exists (
    select 1
    from public.santa_assignments assignment
    where assignment.event_id = santa_participants.event_id
      and assignment.giver_id = auth.uid()
      and assignment.recipient_id = santa_participants.user_id
      and assignment.finalized
  )
);

-- Givers may read only the recipient profile needed for gift preparation.
create policy "secret santa recipient profile"
on public.profiles for select
using (
  exists (
    select 1
    from public.santa_assignments assignment
    where assignment.giver_id = auth.uid()
      and assignment.recipient_id = profiles.id
      and assignment.finalized
  )
);

create or replace function public.update_act_profile(
  p_full_name text,
  p_department text,
  p_study_group text,
  p_designation text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_designation act_role;
begin
  if auth.uid() is null then raise exception 'Unauthorized'; end if;
  if p_designation not in ('student', 'teacher') then
    raise exception 'Invalid designation';
  end if;
  v_designation := p_designation::act_role;
  update public.profiles
  set full_name = nullif(trim(p_full_name), ''),
      department = nullif(trim(p_department), ''),
      study_group = nullif(trim(p_study_group), ''),
      designation = v_designation,
      updated_at = now()
  where id = auth.uid();
end;
$$;

revoke all on function public.update_act_profile(text, text, text, text) from public;
grant execute on function public.update_act_profile(text, text, text, text) to authenticated;
