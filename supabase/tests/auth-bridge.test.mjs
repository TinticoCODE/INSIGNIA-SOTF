import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const subject = '00000000-0000-4000-8000-000000000031';
const provider = '00000000-0000-4000-8000-000000000032';
const other = '00000000-0000-4000-8000-000000000033';
let db;

before(async () => {
  db = await PGlite.create();
  // This substitutes only the managed schema interface. It does not verify JWT signatures.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.sessions (id uuid primary key, user_id uuid not null, created_at timestamptz, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable
    as $$ select (auth.jwt()->>'sub')::uuid $$;
  `);
  const directory = new URL('../migrations/', import.meta.url);
  for (const file of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file, directory), 'utf8'));
  }
});
after(async () => { await db?.close(); });

async function fixture(run) {
  await db.exec('begin');
  try {
    await db.query(`insert into sec.app_user(auth_subject, display_name, email_normalized, status, security_changed_at)
      values ($1, 'Prueba', 'auth@example.invalid', 'active', now() - interval '2 hours')`, [subject]);
    await db.query(`insert into auth.sessions(id, user_id, created_at)
      values ($1, $2, now() - interval '30 minutes')`, [provider, subject]);
    await run();
  } finally {
    await db.exec('rollback');
  }
}

async function authRequest(overrides = {}, statement = 'select * from public.start_erp_session()') {
  const claims = {
    sub: subject, session_id: provider, role: 'authenticated', aal: 'aal2', is_anonymous: false,
    ...overrides,
  };
  await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  await db.exec('set local role authenticated');
  try {
    return (await db.query(statement)).rows;
  } finally {
    await db.exec('reset role');
  }
}

const start = (overrides) => authRequest(overrides);
const status = (overrides) => authRequest(overrides, 'select * from public.erp_session_status()');

test('obtiene el inicio original de Auth y devuelve solo los plazos empresariales', () => fixture(async () => {
  const [result] = await start({ iat: 2_000_000_000 });
  assert.deepEqual(Object.keys(result), ['expires_at', 'warn_at']);
  const { rows: [stored] } = await db.query(`
    select s.started_at = provider.created_at as same_start
    from sec.session as s join auth.sessions as provider on provider.id = s.provider_session
  `);
  assert.equal(stored.same_start, true);
  assert.deepEqual(await start({ iat: 2_000_000_100 }), [result]);
}));

test('rechaza AAL1, sesiones anónimas y claims de sesión inválidos', () => fixture(async () => {
  for (const claims of [
    { aal: 'aal1' }, { is_anonymous: true }, { is_anonymous: undefined },
    { session_id: 'invalid' }, { session_id: undefined }, { role: 'anon' },
  ]) {
    assert.deepEqual(await start(claims), []);
  }
  assert.deepEqual((await db.query('select id from sec.session')).rows, []);
}));

test('rechaza sesión de otra cuenta, sesión vencida por Auth y sesión eliminada', () => fixture(async () => {
  await db.query('update auth.sessions set user_id = $1', [other]);
  assert.deepEqual(await start(), []);
  await db.query('update auth.sessions set user_id = $1, not_after = now() - interval \'1 second\'', [subject]);
  assert.deepEqual(await start(), []);
  await db.exec('delete from auth.sessions');
  assert.deepEqual(await start(), []);
}));

test('no reactiva una sesión revocada en el ERP ni tras eliminarla en Auth', () => fixture(async () => {
  assert.equal((await start()).length, 1);
  await db.exec('update sec.session set revoked_at = now()');
  assert.deepEqual(await start(), []);
  await db.exec('delete from auth.sessions');
  assert.deepEqual(await start(), []);
}));

test('solo authenticated puede ejecutar el RPC y carece de acceso directo a la sesión de Auth', () => fixture(async () => {
  const { rows: [rights] } = await db.query(`
    select has_function_privilege('anon', 'public.start_erp_session()', 'execute') as anon,
      has_function_privilege('service_role', 'public.start_erp_session()', 'execute') as service,
      has_function_privilege('authenticated', 'public.start_erp_session()', 'execute') as authenticated,
      has_table_privilege('authenticated', 'auth.sessions', 'select') as session_table
  `);
  assert.deepEqual(rights, { anon: false, service: false, authenticated: true, session_table: false });
}));

test('consultar el estado no crea una sesión ni renueva la actividad', () => fixture(async () => {
  assert.deepEqual(await status(), []);
  const original = await start();
  await db.exec("update sec.session set last_activity_at = last_activity_at - interval '1 minute'");
  const before = (await db.query('select last_activity_at from sec.session')).rows;
  const result = await status();
  assert.equal(result.length, 1);
  assert.ok(result[0].expires_at < original[0].expires_at);
  assert.deepEqual((await db.query('select last_activity_at from sec.session')).rows, before);
}));

test('el endpoint de estado deniega un JWT cuando Auth retira su sesión', () => fixture(async () => {
  assert.equal((await start()).length, 1);
  assert.equal((await status()).length, 1);
  await db.exec('delete from auth.sessions');
  assert.deepEqual(await status(), []);
}));

test('el endpoint de estado también aplica revocación empresarial y AAL2', () => fixture(async () => {
  await start();
  assert.deepEqual(await status({ aal: 'aal1' }), []);
  await db.exec('update sec.session set revoked_at = now()');
  assert.deepEqual(await status(), []);
}));
