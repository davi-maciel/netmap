// End-to-end tests for the API. Start `npm run dev:mock` first, then run `npm run test:api`.
// Creates and deletes data, so it refuses to run against anything but this machine.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'

const API = process.env.API_URL || 'http://localhost:3948/api'
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54399'
const ANON_KEY = process.env.SUPABASE_ANON_KEY || 'mock'
for (const url of [API, SUPABASE_URL]) {
  assert.match(new URL(url).hostname, /^(localhost|127\.0\.0\.1)$/, 'Tests only run locally')
}

const PARIS = { label: 'Paris', latitude: 48.8566, longitude: 2.3522, connection: 'Work' }
const MISSING_ID = '99999999-9999-4999-8999-999999999999'
const created = []
let owner, other, key, otherKey

const newClient = () => createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } })

async function signIn(email) {
  const client = newClient()
  const credentials = { email, password: 'netmap-local-test' }
  const { error } = await client.auth.signInWithPassword(credentials)
  if (error) assert.ifError((await client.auth.signUp(credentials)).error)
  return client
}

async function createKey(client, label) {
  const { data, error } = await client.rpc('create_api_key', { p_label: label })
  assert.ifError(error)
  return data
}

async function call(method, path, body, { as = key, headers = {} } = {}) {
  const isFile = body instanceof Uint8Array
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { ...(as && { authorization: `Bearer ${as}` }), ...headers },
    body: body === undefined || isFile || typeof body === 'string' ? body : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json(), headers: response.headers }
}

async function addPerson(first_name, extra = {}) {
  const { status, body } = await call('POST', '/people', { first_name, last_name: 'Apitest', locations: [PARIS], ...extra })
  assert.equal(status, 201, JSON.stringify(body))
  created.push(body.id)
  return body
}

const makeImage = (format, options = {}) =>
  sharp({ create: { width: 900, height: 600, channels: 3, background: 'red' } }).toFormat(format, options).toBuffer()

before(async () => {
  owner = await signIn('test@example.test')
  other = await signIn('other@example.test')
  key = (await createKey(owner, 'tests')).key
  otherKey = (await createKey(other, 'tests')).key
})

after(async () => {
  for (const id of created) await call('DELETE', `/people/${id}`)
  for (const client of [owner, other]) {
    for (const { id } of (await client.rpc('list_api_keys')).data) await client.rpc('revoke_api_key', { p_id: id })
  }
})

test('the guide is public and names the right address', async () => {
  const response = await fetch(API)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /text\/markdown/)
  assert.ok((await response.text()).includes(`${API}/people`))
})

test('rejects missing, malformed and unknown keys on every endpoint', async () => {
  const endpoints = [
    ['GET', '/me'], ['GET', '/people'], ['POST', '/people'], ['GET', '/places?q=paris'],
    ['GET', `/people/${MISSING_ID}`], ['PATCH', `/people/${MISSING_ID}`], ['DELETE', `/people/${MISSING_ID}`],
    ['POST', `/people/${MISSING_ID}/locations`], ['PATCH', `/people/${MISSING_ID}/locations/${MISSING_ID}`],
    ['DELETE', `/people/${MISSING_ID}/locations/${MISSING_ID}`], ['PUT', `/people/${MISSING_ID}/photo`], ['DELETE', `/people/${MISSING_ID}/photo`],
  ]
  for (const [method, path] of endpoints) {
    const body = method === 'POST' && path.endsWith('locations') ? PARIS
      : method === 'POST' ? { first_name: 'X', locations: [PARIS] }
      : method === 'PATCH' && path.includes('locations') ? { connection: 'Home' }
      : method === 'PATCH' ? { bio: 'x' }
      : undefined
    for (const as of [null, 'nope', `nm_${'0'.repeat(64)}`]) {
      const { status, body: result } = await call(method, path, body, { as })
      assert.equal(status, 401, `${method} ${path} with ${as}: ${JSON.stringify(result)}`)
      assert.equal(result.code, 'UNAUTHORIZED')
    }
  }
})

test('adds, reads, edits and deletes a person', async () => {
  const person = await addPerson('Lifecycle', { bio: '**Hi** & <3 > 2\n\n- list', locations: [PARIS, { ...PARIS, label: 'Tokyo', latitude: 35.6, longitude: 139.6 }] })
  assert.equal(person.bio, '**Hi** & <3 > 2\n\n- list')
  assert.deepEqual(person.locations.map(({ label }) => label), ['Paris', 'Tokyo'])
  assert.equal('user_id' in person, false)
  assert.deepEqual((await call('GET', `/people/${person.id}`)).body, person)

  const renamed = await call('PATCH', `/people/${person.id}`, { first_name: 'Renamed' })
  assert.deepEqual(renamed.body, { ...person, first_name: 'Renamed' })

  const moved = await call('PATCH', `/people/${person.id}`, { bio: '', locations: [{ ...PARIS, connection: 'Home' }] })
  assert.equal(moved.body.bio, '')
  assert.deepEqual(moved.body.locations.map(({ connection }) => connection), ['Home'])

  const deleted = await call('DELETE', `/people/${person.id}`)
  assert.equal(deleted.body.deleted.first_name, 'Renamed')
  assert.equal((await call('GET', `/people/${person.id}`)).status, 404)
})

test('adds, edits and removes single locations', async () => {
  const person = await addPerson('Locations')
  const path = `/people/${person.id}/locations`
  assert.equal((await call('POST', path, { ...PARIS, label: 'Lyon' })).body.locations.length, 2)
  const { body } = await call('POST', path, { locations: [{ ...PARIS, label: 'A' }, { ...PARIS, label: 'B' }] })
  assert.deepEqual(body.locations.map(({ label }) => label), ['Paris', 'Lyon', 'A', 'B'])

  const target = body.locations[1]
  const edited = await call('PATCH', `${path}/${target.id}`, { connection: 'Travel' })
  assert.deepEqual(edited.body.locations[1], { ...target, connection: 'Travel' })
  assert.equal((await call('DELETE', `${path}/${target.id}`)).body.locations.length, 3)
  assert.equal((await call('DELETE', `${path}/${target.id}`)).status, 404)
})

test('searches names, bios, places and connections, ignoring accents and case', async () => {
  const person = await addPerson('Zoë', { last_name: 'Quixote', bio: 'Marine biologist, 100% fun', locations: [{ ...PARIS, label: 'São Tomé', connection: 'Grad School' }] })
  for (const q of ['zoe', 'QUIX', 'zoë quixote', 'biologist zoe', 'sao tome', 'quixote grad', '100%']) {
    const { body } = await call('GET', `/people?q=${encodeURIComponent(q)}`)
    assert.deepEqual(body.people.map(({ id }) => id), [person.id], q)
  }
  assert.equal((await call('GET', '/people?q=zoe%20tokyo')).body.total, 0)
  assert.equal((await call('GET', `/people?q=${encodeURIComponent("' or 1=1 --")}`)).body.total, 0)

  const all = (await call('GET', '/people')).body
  const page = (await call('GET', '/people?limit=1&offset=1')).body
  assert.equal(page.total, all.total)
  assert.deepEqual(page.people, all.people.slice(1, 2))
  assert.equal((await call('GET', '/people?limit=0')).status, 400)
})

test('refuses duplicates unless told otherwise', async () => {
  const person = await addPerson('José')
  const again = await call('POST', '/people', { first_name: ' jose', last_name: 'APITEST ', locations: [PARIS] })
  assert.equal(again.status, 409)
  assert.deepEqual(again.body.existing.map(({ id }) => id), [person.id])
  assert.notEqual((await addPerson('José', { allow_duplicates: true })).id, person.id)
})

test('adding the same person many times at once creates them once', async () => {
  const body = { first_name: 'Race', last_name: 'Apitest', locations: [PARIS] }
  const results = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/people', body)))
  created.push(...results.filter(({ status }) => status === 201).map((result) => result.body.id))
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, ...Array(7).fill(409)])
})

test('batches are all or nothing', async () => {
  const before = (await call('GET', '/me')).body.people_count
  const person = (first_name) => ({ first_name, last_name: 'Batchtest', locations: [PARIS] })
  assert.equal((await call('POST', '/people', { people: [person('One'), person('one')] })).status, 409)
  assert.equal((await call('POST', '/people', { people: [person('One'), { first_name: 'Two' }] })).status, 400)
  assert.equal((await call('GET', '/me')).body.people_count, before)

  const { status, body } = await call('POST', '/people', { people: [person('One'), person('Two')] })
  assert.equal(status, 201)
  created.push(...body.people.map(({ id }) => id))
  assert.deepEqual(body.people.map(({ first_name }) => first_name), ['One', 'Two'])
})

test('explains invalid input', async () => {
  const person = { first_name: 'Bad', locations: [PARIS] }
  const cases = [
    ['{oops', /not valid JSON/], [[], /JSON object/], [null, /JSON object/], [{ ...person, first_name: 5 }, /first_name must be a string/],
    [{ ...person, first_name: '<b></b>' }, /cannot be empty/], [{ ...person, firstname: 'x' }, /Unknown field 'firstname'/],
    [{ ...person, user_id: MISSING_ID }, /Unknown field/], [{ ...person, bio: 'x'.repeat(5001) }, /5001 characters/],
    [{ ...person, locations: [] }, /at least one location/], [{ ...person, locations: [{ ...PARIS, latitude: 91 }] }, /locations\[0\]\.latitude/],
    [{ ...person, locations: [{ ...PARIS, latitude: '48' }] }, /must be a number/], [{ ...person, locations: [{ connection: 'Home' }] }, /either 'place'/],
    [{ ...person, locations: [{ ...PARIS, place: 'Paris' }] }, /not both/], [{ people: [] }, /1 to 50/],
    [{ people: Array(51).fill(person) }, /1 to 50/], [{ ...person, locations: Array(21).fill(PARIS) }, /at most 20/],
  ]
  for (const [body, message] of cases) {
    const result = await call('POST', '/people', body)
    assert.equal(result.status, 400, JSON.stringify(result.body))
    assert.match(result.body.error, message)
  }
  assert.equal((await call('GET', '/people/not-an-id')).status, 400)
  assert.equal((await call('PATCH', `/people/${MISSING_ID}`, {})).status, 400)
  assert.equal((await call('POST', '/people', 'x'.repeat(1024 * 1024 + 1))).status, 413)
})

test('stores hostile text harmlessly', async () => {
  const person = await addPerson('<<b>script>alert(1)</script>Tom\u0000 & "Jerry"', { last_name: "O'Brien'); drop table people;--" })
  assert.equal(person.first_name, 'alert(1)Tom  & "Jerry"')
  assert.equal(person.last_name, "O'Brien'); drop table people;--")
  assert.equal((await addPerson('Lone \ud800 surrogate')).first_name, 'Lone \ufffd surrogate')
})

test('sets, replaces and removes a photo', async () => {
  const person = await addPerson('Photo')
  const path = `/people/${person.id}/photo`
  const file = (url) => fetch(url, { cache: 'no-store' })

  for (const format of ['jpeg', 'png', 'webp']) {
    const { status, body } = await call('PUT', path, await makeImage(format))
    assert.equal(status, 200, JSON.stringify(body))
    const stored = await sharp(Buffer.from(await (await file(body.profile_picture_url)).arrayBuffer())).metadata()
    assert.deepEqual([stored.format, stored.width, stored.height], ['webp', 400, 267])
  }

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>'
  for (const bad of [svg, 'not an image', new Uint8Array(), await makeImage('gif')]) {
    assert.equal((await call('PUT', path, bad)).status, 400)
  }
  assert.equal((await call('PUT', path, new Uint8Array(4 * 1024 * 1024 + 1))).status, 413)

  const { profile_picture_url: url } = (await call('GET', `/people/${person.id}`)).body
  assert.equal((await call('DELETE', path)).body.profile_picture_url, null)
  assert.notEqual((await file(url)).status, 200)

  const { body } = await call('PUT', path, await makeImage('jpeg'))
  await call('DELETE', `/people/${person.id}`)
  assert.notEqual((await file(body.profile_picture_url)).status, 200, 'deleting a person deletes their photo')
})

test("a key cannot see or touch another user's data", async () => {
  const person = await addPerson('Private')
  await call('PUT', `/people/${person.id}/photo`, await makeImage('jpeg'))
  const as = { as: otherKey }
  const location = `/people/${person.id}/locations/${person.locations[0].id}`
  for (const [method, path, body] of [
    ['GET', `/people/${person.id}`], ['PATCH', `/people/${person.id}`, { bio: 'hacked' }], ['DELETE', `/people/${person.id}`],
    ['POST', `/people/${person.id}/locations`, PARIS], ['PATCH', location, { connection: 'hacked' }], ['DELETE', location],
    ['PUT', `/people/${person.id}/photo`, await makeImage('png')], ['DELETE', `/people/${person.id}/photo`],
  ]) {
    assert.equal((await call(method, path, body, as)).status, 404, `${method} ${path}`)
  }
  assert.equal((await call('GET', '/people?q=private', undefined, as)).body.total, 0)

  // Reaching a location through a person the caller does own must not work either
  const theirs = await call('POST', '/people', { first_name: 'Mine', locations: [PARIS] }, as)
  assert.equal((await call('DELETE', `/people/${theirs.body.id}/locations/${person.locations[0].id}`, undefined, as)).status, 404)
  await call('DELETE', `/people/${theirs.body.id}`, undefined, as)

  assert.equal((await call('GET', `/people/${person.id}`)).body.locations.length, 1)
})

test('the public key alone gives access to nothing', async () => {
  const person = await addPerson('Exposed')
  const { body } = await call('PUT', `/people/${person.id}/photo`, await makeImage('jpeg'))
  const path = new URL(body.profile_picture_url).pathname.split('/profile-pictures/')[1]
  const anonymous = newClient()

  assert.deepEqual((await anonymous.from('people').select('*')).data, [])
  for (const [name, args] of [['create_api_key', { p_label: 'x' }], ['list_api_keys', {}], ['revoke_api_key', { p_id: MISSING_ID }]]) {
    assert.ok((await anonymous.rpc(name, args)).error, name)
  }

  const image = new Blob([await makeImage('webp')], { type: 'image/webp' })
  for (const client of [anonymous, other]) {
    const storage = client.storage.from('profile-pictures')
    assert.ok((await storage.upload(path, image, { upsert: true })).error, 'overwriting is refused')
    await storage.remove([path])
    assert.equal((await fetch(body.profile_picture_url)).status, 200, 'the photo survives')
  }

  // The website itself, signed in as the owner, still can
  const mine = owner.storage.from('profile-pictures')
  assert.ifError((await mine.upload(path, image, { upsert: true, contentType: 'image/webp' })).error)
})

test('revoked keys stop working, and keys are never listed in full', async () => {
  const extra = await createKey(owner, 'temporary')
  assert.equal((await call('GET', '/me', undefined, { as: extra.key })).body.key_label, 'temporary')
  await other.rpc('revoke_api_key', { p_id: extra.id })
  assert.equal((await call('GET', '/me', undefined, { as: extra.key })).status, 200, 'others cannot revoke it')
  assert.equal(JSON.stringify((await owner.rpc('list_api_keys')).data).includes(extra.key), false)
  await owner.rpc('revoke_api_key', { p_id: extra.id })
  assert.equal((await call('GET', '/me', undefined, { as: extra.key })).status, 401)
})

test('limits each key to 120 requests per minute', async () => {
  const { key: busy } = await createKey(owner, 'busy')
  const statuses = []
  for (let i = 0; i < 13; i++) {
    statuses.push(...(await Promise.all(Array.from({ length: 10 }, () => call('GET', '/me', undefined, { as: busy })))).map(({ status }) => status))
  }
  assert.equal(statuses.filter((status) => status === 200).length, 120)
  assert.equal(statuses.filter((status) => status === 429).length, 10)
  assert.equal((await call('GET', '/me')).status, 200, 'other keys are unaffected')
})

test('looks up places by name', { skip: process.env.SKIP_PLACES && 'SKIP_PLACES is set' }, async () => {
  const { body } = await call('GET', '/places?q=S%C3%A3o%20Paulo%2C%20Brazil')
  assert.match(body.places[0].label, /São Paulo/)

  const person = await addPerson('Placed', { locations: [{ place: 'São Paulo, Brazil', connection: 'Home' }, { place: 'Paris, France', label: 'City of Light', connection: 'Travel' }] })
  const [home, travel] = person.locations
  assert.ok(Math.abs(home.latitude + 23.55) < 0.5 && Math.abs(home.longitude + 46.63) < 0.5)
  assert.equal(travel.label, 'City of Light')

  const missing = await call('POST', '/people', { first_name: 'Nowhere', locations: [{ place: 'zzqqxxyy nowhere 123', connection: 'Home' }] })
  assert.equal(missing.status, 422)
  assert.equal((await call('GET', '/people?q=nowhere')).body.total, 0)
})

test('current location is optional, exclusive, and retained on unrelated edits', async () => {
  const person = await addPerson('Current', { locations: [PARIS, { ...PARIS, label: 'Lyon', is_current: true }] })
  const path = `/people/${person.id}/locations`
  const [first, second] = person.locations
  assert.deepEqual(person.locations.map(l => l.is_current), [false, true])
  const moved = await call('PATCH', `${path}/${first.id}`, { is_current: true })
  assert.deepEqual(moved.body.locations, [{ ...first, is_current: true }, { ...second, is_current: false }])
  const edited = await call('PATCH', `${path}/${first.id}`, { connection: 'College' })
  assert.equal(edited.body.locations[0].is_current, true)
  const another = await call('POST', path, { ...PARIS, label: 'Nice', is_current: true })
  assert.deepEqual(another.body.locations.map(l => l.is_current), [false, false, true])
  assert.equal((await call('POST', path, { ...PARIS, is_current: 'true' })).status, 400)
  const current = { ...PARIS, is_current: true }
  assert.equal((await call('POST', path, { locations: [current, current] })).status, 400)
})

test('editor preserves saved locations, rolls back conflicts and enforces ownership', async () => {
  const person = await addPerson('Editor')
  const [original] = person.locations
  const save = (client, locations) => client.rpc('save_person_locations', {
    p_person_id: person.id, p_locations: locations,
  })
  assert.ok((await save(other, [])).error)
  const added = { ...PARIS, label: 'Boston', is_current: true }
  const marked = { ...original, is_current: true }
  assert.ok((await save(owner, [marked, added])).error)
  const result = await save(owner, [original, added])
  assert.ifError(result.error)
  assert.equal(result.data.length, 2)
  assert.equal(result.data[0].id, original.id)
  assert.equal(result.data[1].is_current, true)
  const cleared = await save(owner, [original])
  assert.ifError(cleared.error)
  assert.deepEqual(cleared.data.map(l => l.is_current), [false])
})
