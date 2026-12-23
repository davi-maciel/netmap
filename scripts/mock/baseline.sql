-- Copy of the production schema as it was before supabase/migrations, for local testing only.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  bio text,
  profile_picture_url text,
  created_at timestamptz default now()
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  label text not null,
  latitude numeric not null,
  longitude numeric not null,
  connection text not null,
  created_at timestamptz default now()
);

alter table public.people enable row level security;
alter table public.locations enable row level security;
grant all on public.people, public.locations to anon, authenticated;

create policy "Users can manage own people" on public.people
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users can manage own locations" on public.locations
  using (exists (select 1 from public.people where people.id = locations.person_id and people.user_id = auth.uid()))
  with check (exists (select 1 from public.people where people.id = locations.person_id and people.user_id = auth.uid()));

insert into storage.buckets (id, name, public) values ('profile-pictures', 'profile-pictures', true);
create policy "allow_all 1skn4k9_0" on storage.objects for select using (bucket_id = 'profile-pictures');
create policy "allow_all 1skn4k9_1" on storage.objects for insert with check (bucket_id = 'profile-pictures');
create policy "allow_all 1skn4k9_2" on storage.objects for update using (bucket_id = 'profile-pictures');
create policy "allow_all 1skn4k9_3" on storage.objects for delete using (bucket_id = 'profile-pictures');
