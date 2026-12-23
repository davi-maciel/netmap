-- REST API for agents.
--
-- Every api_* function takes the caller's API key, resolves it to a user, and only touches
-- that user's rows. The web server therefore needs no service role key or JWT secret: it
-- calls these functions with the public anon key, and a key only ever unlocks its owner's data.
--
-- Errors use SQLSTATE 'PTxxx', which PostgREST returns as HTTP status xxx.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 100),
  key_hash text not null unique,
  key_prefix text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  window_started_at timestamptz not null default now(),
  window_count integer not null default 0
);

create index api_keys_user_id_idx on private.api_keys (user_id);
alter table private.api_keys enable row level security;

create index if not exists people_user_id_idx on public.people (user_id);
create index if not exists locations_person_id_idx on public.locations (person_id);

---------------------------------------------------------------------------------------------
-- Internal helpers (not callable through the API)
---------------------------------------------------------------------------------------------

create function private.hash_key(p_key text) returns text
language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(p_key, 'UTF8')), 'hex') $$;

-- Resolves an API key to its owner and enforces 120 requests per minute per key.
-- The row lock also serializes a key's concurrent writes, so duplicate checks cannot race.
create function private.api_user(p_key text) returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_user uuid;
  v_count integer;
begin
  update private.api_keys
  set window_count = case when window_started_at > now() - interval '1 minute' then window_count + 1 else 1 end,
      window_started_at = case when window_started_at > now() - interval '1 minute' then window_started_at else now() end,
      last_used_at = now()
  where key_hash = private.hash_key(p_key)
  returning user_id, window_count into v_user, v_count;

  if v_user is null then
    raise sqlstate 'PT401' using message = 'Invalid or revoked API key';
  end if;
  if v_count > 120 then
    raise sqlstate 'PT429' using message = 'Rate limit exceeded: 120 requests per minute. Wait a minute and retry';
  end if;
  return v_user;
end;
$$;

-- Owner of the key sent in the x-netmap-key header. Used by the storage policy below.
create function private.storage_key_user() returns text
language sql stable security definer set search_path = ''
as $$
  select user_id::text
  from private.api_keys
  where key_hash = private.hash_key(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-netmap-key'
  )
$$;

-- Lowercase, accent-free text, so "Sao Paulo" finds "São Paulo"
create function private.fold(p_text text) returns text
language sql immutable set search_path = ''
as $$ select regexp_replace(normalize(lower(coalesce(p_text, '')), NFD), '[\u0300-\u036f]', '', 'g') $$;

create function private.name_key(p_first text, p_last text) returns text
language sql immutable set search_path = ''
as $$ select btrim(regexp_replace(private.fold(concat_ws(' ', p_first, p_last)), '\s+', ' ', 'g')) $$;

create function private.photo_path(p_user uuid, p_person uuid) returns text
language sql immutable set search_path = ''
as $$ select p_user::text || '/' || p_person::text || '_profile.webp' $$;

create function private.person_json(p public.people) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'first_name', p.first_name,
    'last_name', p.last_name,
    'bio', coalesce(p.bio, ''),
    'profile_picture_url', p.profile_picture_url,
    'created_at', p.created_at,
    'locations', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'label', l.label,
          'latitude', l.latitude,
          'longitude', l.longitude,
          'connection', l.connection
        ) order by l.created_at, l.id
      )
      from public.locations l
      where l.person_id = p.id
    ), '[]'::jsonb)
  )
$$;

-- The caller's person, or a 404. Someone else's person is indistinguishable from a missing one.
create function private.own_person(p_user uuid, p_id uuid) returns public.people
language plpgsql stable set search_path = ''
as $$
declare
  v_person public.people;
begin
  select * into v_person from public.people where id = p_id and user_id = p_user;
  if not found then
    raise sqlstate 'PT404' using message = 'Person not found';
  end if;
  return v_person;
end;
$$;

create function private.insert_locations(p_person_id uuid, p_locations jsonb) returns void
language sql set search_path = ''
as $$
  insert into public.locations (person_id, label, latitude, longitude, connection, created_at)
  select p_person_id, item ->> 'label', (item ->> 'latitude')::numeric, (item ->> 'longitude')::numeric,
         item ->> 'connection', now() + ord * interval '1 microsecond'
  from jsonb_array_elements(p_locations) with ordinality as t(item, ord)
$$;

---------------------------------------------------------------------------------------------
-- API: called by the web server with an API key
---------------------------------------------------------------------------------------------

create function public.api_whoami(p_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.api_user(p_key);
begin
  return jsonb_build_object(
    'key_label', (select label from private.api_keys where key_hash = private.hash_key(p_key)),
    'people_count', (select count(*) from public.people where user_id = v_user)
  );
end;
$$;

create function public.api_list_people(p_key text, p_query text, p_limit integer, p_offset integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.api_user(p_key);
  v_terms text[] := array_remove(regexp_split_to_array(private.fold(p_query), '\s+'), '');
  v_ids uuid[];
begin
  -- Every search word must appear somewhere in the name, bio, or a location
  select array_agg(p.id order by lower(p.first_name), lower(p.last_name), p.id) into v_ids
  from public.people p
  cross join lateral (
    select case when cardinality(v_terms) > 0 then private.fold(concat_ws(' ', p.first_name, p.last_name, p.bio, (
      select string_agg(l.label || ' ' || l.connection, ' ') from public.locations l where l.person_id = p.id
    ))) end as haystack
  ) h
  where p.user_id = v_user
    and not exists (select 1 from unnest(v_terms) term where position(term in h.haystack) = 0);

  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(private.person_json(p) order by page.ord)
      from unnest(v_ids[p_offset + 1 : p_offset + p_limit]) with ordinality as page(id, ord)
      join public.people p on p.id = page.id
    ), '[]'::jsonb),
    'total', coalesce(cardinality(v_ids), 0),
    'limit', p_limit,
    'offset', p_offset
  );
end;
$$;

create function public.api_get_person(p_key text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return private.person_json(private.own_person(private.api_user(p_key), p_id));
end;
$$;

-- Creates every person or none of them
create function public.api_create_people(p_key text, p_people jsonb, p_allow_duplicates boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.api_user(p_key);
  v_names text[];
  v_existing jsonb;
  v_item jsonb;
  v_person public.people;
  v_created jsonb := '[]'::jsonb;
begin
  if not p_allow_duplicates then
    select array_agg(private.name_key(item ->> 'first_name', item ->> 'last_name')) into v_names
    from jsonb_array_elements(p_people) item;

    select jsonb_agg(private.person_json(p)) into v_existing
    from public.people p
    where p.user_id = v_user and private.name_key(p.first_name, p.last_name) = any (v_names);

    if v_existing is not null then
      raise sqlstate 'PT409' using message = 'Someone with this name already exists. Nothing was created', detail = v_existing::text;
    end if;
    if (select count(distinct name) from unnest(v_names) name) < cardinality(v_names) then
      raise sqlstate 'PT409' using message = 'The request contains the same name more than once. Nothing was created', detail = '[]';
    end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_people) loop
    insert into public.people (user_id, first_name, last_name, bio)
    values (v_user, v_item ->> 'first_name', v_item ->> 'last_name', v_item ->> 'bio')
    returning * into v_person;

    perform private.insert_locations(v_person.id, v_item -> 'locations');
    v_created := v_created || private.person_json(v_person);
  end loop;

  return v_created;
end;
$$;

-- Changes only the fields present in p_patch. "locations", when present, replaces the whole list
create function public.api_update_person(p_key text, p_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_id);
begin
  update public.people
  set first_name = coalesce(p_patch ->> 'first_name', first_name),
      last_name = coalesce(p_patch ->> 'last_name', last_name),
      bio = coalesce(p_patch ->> 'bio', bio)
  where id = v_person.id
  returning * into v_person;

  if p_patch ? 'locations' then
    delete from public.locations where person_id = v_person.id;
    perform private.insert_locations(v_person.id, p_patch -> 'locations');
  end if;

  return private.person_json(v_person);
end;
$$;

create function public.api_delete_person(p_key text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_id);
  v_deleted jsonb := private.person_json(v_person);
begin
  delete from public.locations where person_id = v_person.id;
  delete from public.people where id = v_person.id;
  return jsonb_build_object('person', v_deleted, 'photo_path', private.photo_path(v_person.user_id, v_person.id));
end;
$$;

create function public.api_add_locations(p_key text, p_person_id uuid, p_locations jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_person_id);
begin
  perform private.insert_locations(v_person.id, p_locations);
  return private.person_json(v_person);
end;
$$;

create function public.api_update_location(p_key text, p_person_id uuid, p_location_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_person_id);
begin
  update public.locations
  set label = coalesce(p_patch ->> 'label', label),
      latitude = coalesce((p_patch ->> 'latitude')::numeric, latitude),
      longitude = coalesce((p_patch ->> 'longitude')::numeric, longitude),
      connection = coalesce(p_patch ->> 'connection', connection)
  where id = p_location_id and person_id = v_person.id;

  if not found then
    raise sqlstate 'PT404' using message = 'Location not found';
  end if;
  return private.person_json(v_person);
end;
$$;

create function public.api_delete_location(p_key text, p_person_id uuid, p_location_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_person_id);
begin
  delete from public.locations where id = p_location_id and person_id = v_person.id;
  if not found then
    raise sqlstate 'PT404' using message = 'Location not found';
  end if;
  return private.person_json(v_person);
end;
$$;

create function public.api_photo_path(p_key text, p_person_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_person_id);
begin
  return private.photo_path(v_person.user_id, v_person.id);
end;
$$;

-- p_url is null to remove the photo; otherwise it must point at this person's own file
create function public.api_set_photo(p_key text, p_person_id uuid, p_url text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_person_id);
begin
  if p_url is not null and p_url !~ ('^https?://[^/"\s]+/storage/v1/object/public/profile-pictures/'
      || private.photo_path(v_person.user_id, v_person.id) || '\?t=\d+$') then
    raise sqlstate 'PT400' using message = 'Invalid photo URL';
  end if;

  update public.people set profile_picture_url = p_url where id = v_person.id returning * into v_person;
  return private.person_json(v_person);
end;
$$;

---------------------------------------------------------------------------------------------
-- Key management: called from the website by a signed-in user
---------------------------------------------------------------------------------------------

create function public.create_api_key(p_label text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_key text := 'nm_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_row private.api_keys;
begin
  if v_user is null then
    raise sqlstate 'PT401' using message = 'Sign in to create an API key';
  end if;
  if (select count(*) from private.api_keys where user_id = v_user) >= 10 then
    raise sqlstate 'PT409' using message = 'You can have up to 10 API keys. Revoke one first';
  end if;

  insert into private.api_keys (user_id, label, key_hash, key_prefix)
  values (v_user, coalesce(nullif(btrim(left(p_label, 100)), ''), 'Agent'), private.hash_key(v_key), left(v_key, 9))
  returning * into v_row;

  -- The only time the full key is ever available
  return jsonb_build_object('id', v_row.id, 'label', v_row.label, 'key', v_key);
end;
$$;

create function public.list_api_keys() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'label', label, 'key_prefix', key_prefix, 'created_at', created_at, 'last_used_at', last_used_at
  ) order by created_at desc), '[]'::jsonb)
  from private.api_keys
  where user_id = auth.uid()
$$;

create function public.revoke_api_key(p_id uuid) returns void
language sql security definer set search_path = ''
as $$ delete from private.api_keys where id = p_id and user_id = auth.uid() $$;

---------------------------------------------------------------------------------------------
-- Permissions
---------------------------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'api\_%' or p.proname in ('create_api_key', 'list_api_keys', 'revoke_api_key'))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %s', f,
      case when f::text ~ '(^|\.)api_' then 'anon' else 'authenticated' end);
  end loop;
end;
$$;

-- Lets the web server store photos on behalf of a key, in its owner's folder only
grant usage on schema private to anon;
grant execute on function private.storage_key_user() to anon;

create policy "API keys can manage own profile pictures"
  on storage.objects for all to anon
  using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select private.storage_key_user()))
  with check (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select private.storage_key_user()));

notify pgrst, 'reload schema';
