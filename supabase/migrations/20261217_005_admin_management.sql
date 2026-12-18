-- Add organizer read access needed by the ACT Santa administration tools.
drop policy if exists "profiles organizer read" on public.profiles;
create policy "profiles organizer read"
on public.profiles for select
using (public.is_admin());

drop policy if exists "santa participant organizer read" on public.santa_participants;
create policy "santa participant organizer read"
on public.santa_participants for select
using (public.is_admin());

drop policy if exists "santa assignments organizer read" on public.santa_assignments;
create policy "santa assignments organizer read"
on public.santa_assignments for select
using (public.is_admin());
