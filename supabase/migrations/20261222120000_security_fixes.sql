-- Phase C security hardening. Fully idempotent; no existing migration is edited and no
-- production data is modified.

-- C4 — Every SECURITY DEFINER function must pin search_path to public plus a session-private
-- temp schema. Without pg_temp, a caller able to create objects in pg_temp can shadow the
-- unqualified relations these functions resolve. Each function keeps its existing EXECUTE
-- grants; only the search_path setting changes.

-- Public helper and auth trigger.
alter function public.is_admin() set search_path = public, pg_temp;
alter function public.handle_new_auth_user() set search_path = public, pg_temp;

-- ACT ID profile maintenance.
alter function public.update_act_profile(text, text, text, text) set search_path = public, pg_temp;

-- Registration lifecycle. Approval stays organizer/admin-only inside the function body.
alter function public.register_for_event(uuid, text, text, text, text, text, text)
  set search_path = public, pg_temp;
alter function public.review_event_registration(uuid, text) set search_path = public, pg_temp;

-- Secret Santa participation, matching and private reveal.
alter function public.set_santa_participation(uuid, boolean) set search_path = public, pg_temp;
alter function public.update_santa_wishlist(uuid, text) set search_path = public, pg_temp;
alter function public.update_my_santa_gift_details(uuid, text, jsonb, text)
  set search_path = public, pg_temp;
alter function public.get_my_santa_recipient(uuid) set search_path = public, pg_temp;
alter function public._try_secret_santa_augment(uuid, uuid[], integer, uuid[], uuid[])
  set search_path = public, pg_temp;
alter function public.reset_secret_santa(uuid) set search_path = public, pg_temp;
alter function public.set_secret_santa_exclusion(uuid, uuid, uuid, boolean)
  set search_path = public, pg_temp;
alter function public.generate_secret_santa(uuid, boolean, boolean) set search_path = public, pg_temp;

-- Dress Code moderation and ranked preferences.
alter function public.review_dress_submission(uuid, submission_status, text)
  set search_path = public, pg_temp;
alter function public.save_dress_priorities(uuid, jsonb) set search_path = public, pg_temp;

-- Integration audit and AI accounting. Both are granted only to service_role by earlier
-- migrations; the search_path fix applies without widening access.
alter function public.record_act_integration_check(text, text, integer, integer, uuid)
  set search_path = public, pg_temp;
alter function public.consume_act_ai_quota() set search_path = public, pg_temp;
alter function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer)
  set search_path = public, pg_temp;

-- C1 — The legacy caller-supplied usage recorder must not survive as an alternative write
-- path. Migration 20261221000010 revoked its EXECUTE grants; drop it so no definition remains
-- for anon or authenticated to call.
drop function if exists public.record_act_ai_usage(text, text, text, integer, integer);

-- C2 — The caller-supplied quota limit overload must not survive either. Migration
-- 20261221000011 dropped it; drop it again defensively so the argument-controlled entry point
-- cannot exist after a partial apply.
drop function if exists public.consume_act_ai_quota(integer);

-- C1 — ACT AI records usage only through the service-role server function. An authenticated
-- client cannot submit its own provider, model, status or token counts.
revoke all on function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer)
  to service_role;

-- C2 — The quota limit is a server-side constant inside the function, never a caller argument,
-- and both check-and-increment statements are single atomic upserts. Revoke EXECUTE from anon
-- and PUBLIC so an anonymous visitor cannot consume paid provider credits.
revoke all on function public.consume_act_ai_quota() from public, anon;
grant execute on function public.consume_act_ai_quota() to authenticated;

-- C1 — OpenRouter is an authorized ACT AI provider. The server usage function must accept it
-- without allowing an arbitrary provider string.
create or replace function public.record_act_ai_usage_server(
  p_request_id uuid,
  p_user_id uuid,
  p_provider text,
  p_model text,
  p_status text,
  p_prompt_tokens integer default null,
  p_completion_tokens integer default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Backend service role required';
  end if;
  if p_request_id is null or p_user_id is null then raise exception 'Usage identity is required'; end if;
  if p_provider not in ('openai', 'gemini', 'openrouter') then raise exception 'Invalid AI provider'; end if;
  if p_status not in ('success', 'provider_error', 'timeout') then raise exception 'Invalid usage status'; end if;
  if p_prompt_tokens is not null and p_prompt_tokens not between 0 and 10000 then raise exception 'Invalid prompt token count'; end if;
  if p_completion_tokens is not null and p_completion_tokens not between 0 and 600 then raise exception 'Invalid completion token count'; end if;

  insert into public.ai_usage(
    request_id, user_id, provider, model, status, prompt_tokens, completion_tokens
  ) values (
    p_request_id,
    p_user_id,
    p_provider,
    left(p_model, 128),
    p_status,
    p_prompt_tokens,
    p_completion_tokens
  )
  -- A replayed signed request cannot create a second usage record for the same request id.
  on conflict (request_id) where request_id is not null do nothing;
end;
$$;
revoke all on function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_act_ai_usage_server(uuid, uuid, text, text, text, integer, integer)
  to service_role;

-- C3 — The dress submission bucket stays private, and the database enforces the MIME and
-- byte-size limits. Five megabytes is the configured ceiling for a submission image.
update storage.buckets
set public = false,
    allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[],
    file_size_limit = 5242880
where id = 'dress-submissions';

-- C3 — Object access requires the owner's own path prefix, a supported image extension, and a
-- supported content type. Update cannot move an object into another user's folder.
drop policy if exists "dress uploads owner insert" on storage.objects;
drop policy if exists "dress uploads owner read" on storage.objects;
drop policy if exists "dress uploads owner delete" on storage.objects;
drop policy if exists "dress uploads owner update" on storage.objects;

create policy "dress uploads owner insert"
on storage.objects for insert
with check (
  bucket_id = 'dress-submissions'
  and (storage.foldername(name))[1] = auth.uid()::text
  and lower(storage.filename(name)) ~ '\.(jpg|jpeg|png|webp)$'
  and content_type in ('image/jpeg', 'image/png', 'image/webp')
);

create policy "dress uploads owner update"
on storage.objects for update
using (
  bucket_id = 'dress-submissions'
  and (storage.foldername(name))[1] = auth.uid()::text
  and lower(storage.filename(name)) ~ '\.(jpg|jpeg|png|webp)$'
  and content_type in ('image/jpeg', 'image/png', 'image/webp')
)
with check (
  bucket_id = 'dress-submissions'
  and (storage.foldername(name))[1] = auth.uid()::text
  and lower(storage.filename(name)) ~ '\.(jpg|jpeg|png|webp)$'
  and content_type in ('image/jpeg', 'image/png', 'image/webp')
);

create policy "dress uploads owner read"
on storage.objects for select
using (
  bucket_id = 'dress-submissions'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    -- Organizer read goes through the SECURITY DEFINER role helper, never a client role claim.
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

-- C5 — Column-level protection. A submitter keeps only the descriptive columns; moderation
-- status, organizer notes and the owning identity are not writable by the owner.
revoke update on public.dress_submissions from authenticated;
revoke update (status, organizer_notes, user_id) on public.dress_submissions from authenticated;
grant update (title, description, collection, image_path, personal_image_path, inspiration_image_path)
  on public.dress_submissions to authenticated;

-- A privileged account status is never client-writable.
revoke update on public.event_registrations from authenticated;
grant select on public.event_registrations to authenticated;

-- Organizer comments and audit records are never client-writable.
revoke update on public.dress_submissions from anon;
revoke insert, update, delete on public.audit_logs from anon, authenticated;

-- C6 — Assignment rows are reachable only through the protected functions. No policy or
-- direct grant may expose another participant's assignment.
revoke insert, update, delete on public.santa_assignments from anon, authenticated;
grant select on public.santa_assignments to authenticated;
drop policy if exists "santa assignment giver only" on public.santa_assignments;
create policy "santa assignment giver only"
on public.santa_assignments for select
using (giver_id = auth.uid() and finalized);
drop policy if exists "santa assignments admin" on public.santa_assignments;
create policy "santa assignments admin"
on public.santa_assignments for select
using (public.is_admin());

-- A private wishlist or registration row is readable only by its owner or an administrator.
drop policy if exists "registrations owner read" on public.event_registrations;
create policy "registrations owner read"
on public.event_registrations for select
using (user_id = auth.uid());
drop policy if exists "registrations organizer read" on public.event_registrations;
create policy "registrations organizer read"
on public.event_registrations for select
using (public.is_admin());

-- A user cannot promote themselves: the role table is administrator-read-only for clients.
revoke insert, update, delete on public.user_roles from anon, authenticated;
grant select on public.user_roles to authenticated;

-- Profile designation and role columns are never client-writable: only the listed
-- descriptive columns stay updatable, so `designation` is set only through the validating
-- profile RPC. Reasserting the existing column grant keeps this idempotent.
revoke update on public.profiles from authenticated, anon;
grant update (full_name, avatar_url, department, study_group, preferences)
  on public.profiles to authenticated;
grant select on public.profiles to authenticated;
