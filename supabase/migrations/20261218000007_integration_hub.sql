-- Integration metadata is descriptive only; credentials stay in backend environment variables.
-- Seed rows must not claim a provider is connected before a live request succeeds.
drop policy if exists "integration registry public" on public.integration_registry;
drop policy if exists "integration registry organizer manage" on public.integration_registry;
create policy "integration registry organizer read"
on public.integration_registry for select
using (public.is_admin());
revoke all on public.integration_registry from anon, authenticated;
grant select on public.integration_registry to authenticated;

update public.integration_registry
set connection_status = 'not_configured',
    configuration_status = 'not_configured',
    health_status = 'unknown',
    last_checked_at = null,
    required_permissions = case provider_id
      when 'github' then array['repository:read']
      when 'supabase' then array['authenticated:user.read','authenticated:rpc']
      when 'netlify' then array['site:read']
      when 'openai' then array['models:read','responses:create']
      when 'gemini' then array['models:list','generateContent']
      else required_permissions
    end,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'credentialNames', case provider_id
        when 'github' then jsonb_build_array('GITHUB_TOKEN','GITHUB_REPOSITORY')
        when 'supabase' then jsonb_build_array('SUPABASE_URL','SUPABASE_ANON_KEY')
        when 'netlify' then jsonb_build_array('NETLIFY_AUTH_TOKEN','NETLIFY_SITE_ID')
        when 'openai' then jsonb_build_array('OPENAI_API_KEY')
        when 'gemini' then jsonb_build_array('GEMINI_API_KEY')
        else '[]'::jsonb
      end
    );

insert into public.integration_registry(
  provider_id, display_name, api_endpoint, authentication_type,
  required_permissions, connection_status, configuration_status, enabled,
  health_status, metadata
) values
  ('act-santa','ACT Santa','/.netlify/functions/health','same_site_https','{"service:health"}','not_configured','not_configured',true,'unknown','{"healthCheck":"Runtime health endpoint; does not verify database dependencies."}'::jsonb),
  ('act-portal','ACT Portal','https://portal.actcollege.am/','external','{}','disabled','not_available',false,'unknown','{"api":"No authorized API documented; external link only."}'::jsonb),
  ('act-college','ACT College','https://actcollege.am/','external','{}','disabled','not_available',false,'unknown','{"api":"No authorized API documented; external link only."}'::jsonb),
  ('act-esports','ACT Esports',null,'external','{}','disabled','not_available',false,'unknown','{"api":"Owner-confirmed identity and authorized API documentation required."}'::jsonb)
on conflict (provider_id) do update set
  display_name = excluded.display_name,
  api_endpoint = excluded.api_endpoint,
  authentication_type = excluded.authentication_type,
  required_permissions = excluded.required_permissions,
  enabled = excluded.enabled,
  connection_status = excluded.connection_status,
  configuration_status = excluded.configuration_status,
  health_status = excluded.health_status,
  metadata = public.integration_registry.metadata || excluded.metadata;

create table if not exists public.integration_checks (
  id bigint generated always as identity primary key,
  provider_id text not null,
  health_status text not null check (health_status in (
    'not_configured','awaiting_authorization','connected','healthy','degraded',
    'rate_limited','permission_denied','authentication_expired','error','disabled'
  )),
  duration_ms integer not null check (duration_ms between 0 and 60000),
  http_status integer check (http_status between 100 and 599),
  checked_by uuid references auth.users(id) on delete set null,
  checked_at timestamptz not null default now()
);

alter table public.integration_checks enable row level security;
create policy "integration checks organizer read"
on public.integration_checks for select
using (public.is_admin());
revoke all on public.integration_checks from anon, authenticated;
grant select on public.integration_checks to authenticated;
create index if not exists integration_checks_provider_checked_idx
on public.integration_checks(provider_id, checked_at desc);

drop function if exists public.record_act_integration_check(text,text,integer,integer);
create or replace function public.record_act_integration_check(
  p_provider_id text,
  p_health_status text,
  p_duration_ms integer,
  p_http_status integer,
  p_checked_by uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Backend service role required';
  end if;
  if p_checked_by is null or not exists (
    select 1 from public.user_roles
    where user_id = p_checked_by and role in ('organizer','admin')
  ) then
    raise exception 'Verified administrator identity required';
  end if;
  if p_provider_id not in ('supabase','openai','gemini','github','netlify','act-santa','act-portal','act-college','act-esports') then
    raise exception 'Unsupported integration provider';
  end if;
  if p_health_status not in (
    'not_configured','awaiting_authorization','connected','healthy','degraded',
    'rate_limited','permission_denied','authentication_expired','error','disabled'
  ) then raise exception 'Invalid integration status'; end if;
  if p_duration_ms is null or p_duration_ms < 0 or p_duration_ms > 60000 then
    raise exception 'Invalid check duration';
  end if;
  if p_http_status is not null and (p_http_status < 100 or p_http_status > 599) then
    raise exception 'Invalid HTTP status';
  end if;

  insert into public.integration_checks(provider_id, health_status, duration_ms, http_status, checked_by)
  values (p_provider_id, p_health_status, p_duration_ms, p_http_status, p_checked_by);

  update public.integration_registry
  set connection_status = p_health_status,
      configuration_status = case when p_health_status = 'not_configured' then 'not_configured' else 'configured' end,
      health_status = p_health_status,
      last_checked_at = now()
  where provider_id = p_provider_id;
end;
$$;

revoke all on function public.record_act_integration_check(text,text,integer,integer,uuid) from public, anon, authenticated;
grant execute on function public.record_act_integration_check(text,text,integer,integer,uuid) to service_role;
