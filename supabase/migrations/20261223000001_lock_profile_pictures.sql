-- The original "allow_all" policies let anyone holding the public anon key list,
-- overwrite and delete every user's photos. Restrict access to the owner's folder.
-- Photos keep loading on the map: the bucket is public, so reading by URL needs no policy.
drop policy if exists "allow_all 1skn4k9_0" on storage.objects;
drop policy if exists "allow_all 1skn4k9_1" on storage.objects;
drop policy if exists "allow_all 1skn4k9_2" on storage.objects;
drop policy if exists "allow_all 1skn4k9_3" on storage.objects;

create policy "Users can manage own profile pictures"
  on storage.objects for all to authenticated
  using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png']
where id = 'profile-pictures';
