-- Allow a dress submission to keep personal and inspiration references separately.
-- The existing image_path column remains intact for backward compatibility.
alter table public.dress_submissions
  add column if not exists personal_image_path text,
  add column if not exists inspiration_image_path text;

-- Preserve the existing owner/admin RLS policies and permit edits only to these
-- submission fields for authenticated users with an applicable row policy.
grant update (title, description, collection, image_path, personal_image_path, inspiration_image_path)
on public.dress_submissions to authenticated;
