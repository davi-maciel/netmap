-- Existing locations remain unassigned until explicitly selected.
alter table public.locations add column is_current boolean not null default false;
create unique index locations_one_current_per_person on public.locations (person_id) where is_current;

create or replace function private.person_json(p public.people) returns jsonb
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
          'connection', l.connection,
          'is_current', l.is_current
        ) order by l.created_at, l.id
      )
      from public.locations l
      where l.person_id = p.id
    ), '[]'::jsonb)
  )
$$;

create or replace function private.insert_locations(p_person_id uuid, p_locations jsonb) returns void
language plpgsql set search_path = ''
as $$
begin
  if p_locations @> '[{"is_current":true}]' then
    update public.locations set is_current = false where person_id = p_person_id and is_current;
  end if;
  insert into public.locations (person_id, label, latitude, longitude, connection, is_current, created_at)
  select p_person_id, item ->> 'label', (item ->> 'latitude')::numeric, (item ->> 'longitude')::numeric,
         item ->> 'connection', coalesce((item ->> 'is_current')::boolean, false), now() + ord * interval '1 microsecond'
  from jsonb_array_elements(p_locations) with ordinality as t(item, ord);
end;
$$;

create or replace function public.api_update_location(p_key text, p_person_id uuid, p_location_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_person public.people := private.own_person(private.api_user(p_key), p_person_id);
begin
  if (p_patch ->> 'is_current')::boolean then
    update public.locations set is_current = false
    where person_id = v_person.id and is_current and id <> p_location_id;
  end if;
  update public.locations
  set is_current = coalesce((p_patch ->> 'is_current')::boolean, is_current),
      label = coalesce(p_patch ->> 'label', label),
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


-- Apply the editor's changes together under the signed-in user's row policies.
-- Keep existing location IDs and timestamps when moving the current flag.
create function public.save_person_locations(p_person_id uuid, p_locations jsonb) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.people where id = p_person_id and user_id = auth.uid() for update;
  if not found then raise exception 'Person not found'; end if;
  if jsonb_typeof(p_locations) is distinct from 'array' then raise exception 'Expected locations'; end if;

  if exists (
    select from jsonb_array_elements(p_locations) item
    where item ->> 'id' is not null and not exists (
      select from public.locations where person_id = p_person_id and id = (item ->> 'id')::uuid
    )
  ) then raise exception 'Location changed. Reload the contact.'; end if;

  delete from public.locations l where l.person_id = p_person_id and not exists (
    select from jsonb_array_elements(p_locations) item where (item ->> 'id')::uuid = l.id
  );
  update public.locations set is_current = false where person_id = p_person_id and is_current;
  update public.locations l set is_current = true
    from jsonb_array_elements(p_locations) item
    where l.person_id = p_person_id and l.id = (item ->> 'id')::uuid and (item ->> 'is_current')::boolean;
  insert into public.locations (person_id, label, latitude, longitude, connection, is_current)
    select p_person_id, item ->> 'label', (item ->> 'latitude')::numeric, (item ->> 'longitude')::numeric,
           item ->> 'connection', coalesce((item ->> 'is_current')::boolean, false)
    from jsonb_array_elements(p_locations) item where item ->> 'id' is null;

  return (select coalesce(jsonb_agg(l order by l.created_at, l.id), '[]'::jsonb)
          from public.locations l where l.person_id = p_person_id);
end;
$$;
revoke execute on function public.save_person_locations(uuid, jsonb) from public, anon;
grant execute on function public.save_person_locations(uuid, jsonb) to authenticated;
