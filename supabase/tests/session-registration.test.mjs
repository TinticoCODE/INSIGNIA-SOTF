import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

let db;

before(async () => {
  db = await PGlite.create();
  const directory = new URL('../migrations/', import.meta.url);
  const migrations = (await readdir(directory)).filter((name) => name.endsWith('.sql') && name.slice(0, 14) <= '20261206044000').sort();
  for (const file of migrations) await db.exec(await readFile(new URL(file, directory), 'utf8'));
});

after(async () => { await db?.close(); });

async function fixture(run) {
  await db.exec('begin');
  try {
    const { rows: [account] } = await db.query(`
      insert into sec.app_user(auth_subject, display_name, email_normalized, status, security_changed_at)
      values (gen_random_uuid(), 'Prueba', 'registro@example.invalid', 'active', now() - interval '1 hour')
      returning id, auth_subject
    `);
    const { rows: [{ device }] } = await db.query('select gen_random_uuid() as device');
    await run(account, device);
  } finally {
    await db.exec('rollback');
  }
}

async function register(account, device, aal = 'aal2', age = '1 minute') {
  return (await db.query(
    'select * from sec.register_session($1, $2, $3, now() - $4::interval)',
    [account.auth_subject, device, aal, age],
  )).rows;
}

test('registra usando la hora de autenticación y el reintento conserva el plazo original', () => fixture(async (account, device) => {
  const original = await register(account, device);
  assert.equal(original[0].user_id, account.id);
  assert.deepEqual(await register(account, device, 'aal2', '20 seconds'), original);
  const { rows: [stored] } = await db.query(`
    select extract(epoch from absolute_expires_at - started_at)::integer as seconds,
           count(*) over ()::integer as sessions from sec.session where user_id = $1
  `, [account.id]);
  assert.deepEqual(stored, { seconds: 43_200, sessions: 1 });
}));

test('deniega AAL1, autenticación anterior al cambio de seguridad y fecha futura', () => fixture(async (account, device) => {
  assert.deepEqual(await register(account, device, 'aal1'), []);
  assert.deepEqual(await register(account, device, 'aal2', '2 hours'), []);
  assert.deepEqual(await register(account, device, 'aal2', '-1 minute'), []);
  assert.deepEqual((await db.query('select id from sec.session')).rows, []);
}));

test('un identificador de sesión revocado no se puede registrar otra vez', () => fixture(async (account, device) => {
  assert.equal((await register(account, device)).length, 1);
  await db.query('update sec.session set revoked_at = now() where provider_session = $1', [device]);
  assert.deepEqual(await register(account, device), []);
}));

test('un cambio de permisos rechaza autenticaciones previas incluso con identificador todavía no registrado', () => fixture(async (account, device) => {
  await db.query('update sec.app_user set permission_version = permission_version + 1 where id = $1', [account.id]);
  assert.deepEqual(await register(account, device), []);
  assert.deepEqual((await db.query('select id from sec.session')).rows, []);
}));
