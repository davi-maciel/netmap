// Runs the app against a fake Supabase on this machine, with ready-made test accounts.
// Usage: npm run dev:mock, then open http://localhost:54399 to land in the app already signed in
// (or sign in at http://localhost:3948 with a TEST_ACCOUNTS login below).
// Never touches the real project. Runs the real SQL migrations; data resets on restart.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const TEST_ACCOUNTS = [
  { id: '00000000-0000-4000-8000-00000000000a', email: 'test@example.test', password: 'netmap-local-test' },
  { id: '00000000-0000-4000-8000-00000000000b', email: 'other@example.test', password: 'netmap-local-test' },
]
const APP_PORT = 3948
const MOCK_PORT = 54399
const MAX_BODY_BYTES = 6 * 1024 * 1024

// Paris is shared by three people to exercise clustering and overlap handling
const SAMPLE_PEOPLE = [
  ['Ana', [['Paris', 48.8566, 2.3522, 'Work'], ['New York', 40.7128, -74.006, 'Hometown']]],
  ['Ben', [['Paris', 48.8566, 2.3522, 'College']]],
  ['Cleo', [['Paris', 48.8566, 2.3522, 'Hometown']]],
  ['Dan', [['Tokyo', 35.6762, 139.6503, 'Work']]],
  ['Eve', [['São Paulo', -23.5505, -46.6333, 'Hometown']]],
]

const root = new URL('..', import.meta.url)
const db = new PGlite()
const photos = new Map()

async function setUpDatabase() {
  const migrations = (await readdir(new URL('supabase/migrations/', root))).filter((name) => name.endsWith('.sql')).sort()
  const files = ['scripts/mock/stubs.sql', 'scripts/mock/baseline.sql', ...migrations.map((name) => `supabase/migrations/${name}`)]
  for (const file of files) await db.exec(await readFile(new URL(file, root), 'utf8'))

  for (const { id, email } of TEST_ACCOUNTS) await db.query('insert into auth.users values ($1, $2)', [id, email])
  for (const [name, locations] of SAMPLE_PEOPLE) {
    const { rows } = await db.query(
      'insert into people (user_id, first_name, last_name, bio) values ($1, $2, $3, $4) returning id',
      [TEST_ACCOUNTS[0].id, name, 'Test', `**Test** contact ${name}`]
    )
    for (const location of locations) {
      await db.query('insert into locations (person_id, label, latitude, longitude, connection) values ($1, $2, $3, $4, $5)', [rows[0].id, ...location])
    }
  }
}

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

function createSession(account) {
  const now = Math.floor(Date.now() / 1000)
  const claims = { sub: account.id, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 86400 }
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.${encode('fake')}`,
    token_type: 'bearer',
    expires_in: 86400,
    expires_at: now + 86400,
    refresh_token: account.id,
    user: publicUser(account),
  }
}

const publicUser = ({ id, email }) => ({
  id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
})

function signedInAccount(req) {
  try {
    const claims = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'))
    return TEST_ACCOUNTS.find(({ id }) => id === claims.sub)
  } catch {
    return undefined
  }
}

// Runs a query with the caller's role, so row level security applies as in production
function queryAs(req, sql, values) {
  const account = signedInAccount(req)
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.headers', $2, true)", [account?.id ?? '', JSON.stringify(req.headers)])
    await tx.exec(`set local role ${account ? 'authenticated' : 'anon'}`)
    return (await tx.query(sql, values)).rows
  })
}

const quote = (name) => {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`Unexpected name: ${name}`)
  return `"${name}"`
}

// Table access: only the filters the website uses
async function handleTable(req, table, searchParams, body) {
  const values = []
  const bind = (value) => `$${values.push(value)}`
  const filters = ['id', 'person_id'].flatMap((column) => {
    const filter = searchParams.get(column)
    if (!filter) return []
    if (filter.startsWith('eq.')) return [`${column} = ${bind(filter.slice(3))}`]
    return [`${column} = any (${bind(filter.slice(4, -1).split(','))}::uuid[])`]
  })
  const where = () => (filters.length ? `where ${filters.join(' and ')}` : '')

  if (req.method === 'POST') {
    const rows = [body].flat()
    const columns = Object.keys(rows[0])
    const tuples = rows.map((row) => `(${columns.map((column) => bind(row[column])).join(', ')})`)
    return queryAs(req, `insert into ${table} (${columns.map(quote).join(', ')}) values ${tuples.join(', ')} returning *`, values)
  }
  if (req.method === 'PATCH') {
    const changes = Object.entries(body).map(([column, value]) => `${quote(column)} = ${bind(value)}`)
    return queryAs(req, `update ${table} set ${changes.join(', ')} ${where()} returning *`, values)
  }
  if (req.method === 'DELETE') return queryAs(req, `delete from ${table} ${where()} returning *`, values)

  const person = searchParams.get('select')?.includes('person:people')
    ? ', (select to_jsonb(people) from people where people.id = person_id) as person'
    : ''
  const order = searchParams.get('order') === 'first_name.asc' ? 'order by first_name' : ''
  const rows = await queryAs(req, `select *${person} from ${table} ${where()} ${order}`, values)
  return rows.map((row) => (table === 'locations' ? { ...row, latitude: Number(row.latitude), longitude: Number(row.longitude) } : row))
}

async function handleFunction(req, name, args) {
  const names = Object.keys(args ?? {})
  const parameters = names.map((parameter, index) => `${quote(parameter)} => $${index + 1}`)
  const [row] = await queryAs(req, `select public.${quote(name)}(${parameters.join(', ')}) as result`, Object.values(args ?? {}))
  return row.result
}

async function handleStorage(req, res, pathname, raw, send) {
  const [, visibility, path] = pathname.match(/^\/storage\/v1\/object\/(public\/)?profile-pictures\/?(.*)$/) ?? []
  if (visibility) {
    if (!photos.has(path)) return send(404, { message: 'Object not found' })
    res.writeHead(200, { 'content-type': 'image/webp' })
    return res.end(photos.get(path))
  }
  if (req.method === 'DELETE') {
    for (const name of JSON.parse(raw).prefixes) {
      const rows = await queryAs(req, 'delete from storage.objects where name = $1 returning name', [name])
      if (rows.length) photos.delete(name)
    }
    return send(200, [])
  }
  await queryAs(req, "insert into storage.objects values ('profile-pictures', $1) on conflict (bucket_id, name) do update set name = excluded.name", [path])
  let file = raw
  if (req.headers['content-type']?.startsWith('multipart/')) {
    const form = await new Response(raw, { headers: { 'content-type': req.headers['content-type'] } }).formData()
    file = Buffer.from(await [...form.values()].find((value) => typeof value !== 'string').arrayBuffer())
  }
  photos.set(path, file)
  return send(200, { Key: `profile-pictures/${path}` })
}

async function handle(req, res) {
  const headers = {
    'access-control-allow-origin': `http://localhost:${APP_PORT}`,
    'access-control-allow-headers': req.headers['access-control-request-headers'] || '*',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'content-type': 'application/json',
  }
  const send = (status, body) => {
    res.writeHead(status, headers)
    res.end(body === undefined ? undefined : JSON.stringify(body))
  }
  if (req.method === 'OPTIONS') return send(200, {})

  const chunks = []
  let size = 0
  for await (const chunk of req) {
    if ((size += chunk.length) > MAX_BODY_BYTES) return send(413, { message: 'Too large' })
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  const { pathname, searchParams } = new URL(req.url, 'http://localhost')

  try {
    if (pathname.startsWith('/storage/')) return await handleStorage(req, res, pathname, raw, send)
    const body = raw.length ? JSON.parse(raw) : null

    // One-click sign-in: supabase-js picks up a session passed in the URL hash
    if (pathname === '/') {
      const { user: _user, ...tokens } = createSession(TEST_ACCOUNTS[0])
      res.writeHead(302, { location: `http://localhost:${APP_PORT}/#${new URLSearchParams({ ...tokens, type: 'magiclink' })}` })
      return res.end()
    }
    if (pathname === '/auth/v1/token') {
      const account = TEST_ACCOUNTS.find((candidate) => searchParams.get('grant_type') === 'refresh_token'
        ? candidate.id === body.refresh_token
        : candidate.email === body.email && candidate.password === body.password)
      return account ? send(200, createSession(account)) : send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
    }
    if (pathname === '/auth/v1/user') {
      const account = signedInAccount(req)
      return account ? send(200, publicUser(account)) : send(401, { msg: 'Not signed in' })
    }
    if (pathname === '/auth/v1/logout') return send(204)

    const [, name] = pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/) ?? []
    if (name) return send(200, await handleFunction(req, name, body))

    const table = pathname.replace('/rest/v1/', '')
    if (!['people', 'locations'].includes(table)) return send(404, { message: 'Not supported by the mock' })
    const rows = await handleTable(req, table, searchParams, body)
    if (!req.headers.accept?.includes('pgrst.object')) return send(200, rows)
    return rows.length ? send(200, rows[0]) : send(406, { code: 'PGRST116', message: 'No rows' })
  } catch (error) {
    // Like PostgREST, turn SQLSTATE PTxxx into HTTP status xxx
    const status = /^PT\d{3}$/.test(error.code) ? Number(error.code.slice(2)) : 400
    if (status === 400) console.error('Mock Supabase:', error.message)
    return send(status, { code: error.code, message: error.message, details: error.detail ?? null })
  }
}

await setUpDatabase()

http.createServer(handle).listen(MOCK_PORT, '127.0.0.1', () => {
  console.log(`\nOpen http://localhost:${MOCK_PORT} to start signed in as the test account\n`)
  const app = spawn('npx', ['next', 'dev', '--turbopack', '-H', 'localhost', '-p', String(APP_PORT)], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${MOCK_PORT}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'mock',
    },
  })
  const stop = () => app.kill('SIGTERM')
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  app.on('exit', (code) => process.exit(code ?? 0))
})
