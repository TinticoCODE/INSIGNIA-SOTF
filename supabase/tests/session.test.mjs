import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const subject = '00000000-0000-4000-8000-000000000001';
const providerSession = '00000000-0000-4000-8000-000000000002';
const otherSubject = '00000000-0000-4000-8000-000000000003';
let db;

before(async () => {
  const migration = new URL('../migrations/20261206035000_sec_session.sql', import.meta.url);
  db = await PGlite.create();
  await db.exec(await readFile(migration, 'utf8'));
});

after(async () => {
  await db?.close();
});

async function fixture(run) {
  await db.exec('begin');
  try {
    const { rows: [{ id }] } = await db.query(
      "insert into sec.app_user(auth_subject, display_name, email_normalized, status) values ($1, 'Prueba', 'prueba@example.invalid', 'active') returning id",
      [subject],
    );
    await db.query(
      "insert into sec.session(user_id, provider_session, started_at, last_activity_at, absolute_expires_at, permission_version, aal) values ($1, $2, now() - interval '1 hour', now() - interval '1 minute', now() + interval '11 hours', 1, 'aal2')",
      [id, providerSession],
    );
    await run(id);
  } finally {
    await db.exec('rollback');
  }
}

async function activeSession(aal = 'aal2', authSubject = subject) {
  return (await db.query('select * from sec.active_session($1, $2, $3)', [authSubject, providerSession, aal])).rows;
}

test('autoriza la sesión vinculada y calcula el aviso dos minutos antes', () => fixture(async (id) => {
  const [session] = await activeSession();
  assert.equal(session.user_id, id);
  assert.equal(session.expires_at - session.warn_at, 120_000);
}));

test('deniega identidad distinta, AAL1 y AAL ausente', () => fixture(async () => {
  assert.deepEqual(await activeSession('aal2', otherSubject), []);
  assert.deepEqual(await activeSession('aal1'), []);
  assert.deepEqual(await activeSession(null), []);
  await db.exec("update sec.session set aal = 'aal1'");
  assert.deepEqual(await activeSession(), []);
}));

test('invalida la siguiente evaluación al revocar', () => fixture(async () => {
  await db.exec('update sec.session set revoked_at = now()');
  assert.deepEqual(await activeSession(), []);
}));

test('invalida la sesión cuando cambia la versión de permisos', () => fixture(async () => {
  await db.exec('update sec.app_user set permission_version = 2');
  assert.deepEqual(await activeSession(), []);
}));

test('deniega la cuenta inactiva', () => fixture(async () => {
  await db.exec("update sec.app_user set status = 'inactive'");
  assert.deepEqual(await activeSession(), []);
}));

test('deniega la sesión al llegar a 60 minutos de inactividad', () => fixture(async () => {
  await db.exec("update sec.session set last_activity_at = now() - interval '60 minutes'");
  assert.deepEqual(await activeSession(), []);
}));

test('deniega la sesión al llegar al límite absoluto con actividad reciente', () => fixture(async () => {
  await db.exec("update sec.session set started_at = now() - interval '12 hours', absolute_expires_at = now()");
  assert.deepEqual(await activeSession(), []);
}));

test('la evaluación no renueva la actividad', () => fixture(async () => {
  const before = (await db.query('select last_activity_at from sec.session')).rows;
  await activeSession();
  assert.deepEqual((await db.query('select last_activity_at from sec.session')).rows, before);
}));

test('un rol ordinario no recibe permisos sobre tablas ni función', () => fixture(async () => {
  await db.exec('create role test_web nologin');
  const { rows: [access] } = await db.query(`
    select has_schema_privilege('test_web', 'sec', 'usage') as schema_access,
           has_table_privilege('test_web', 'sec.app_user', 'select') as user_access,
           has_table_privilege('test_web', 'sec.session', 'select') as session_access,
           has_function_privilege('test_web', 'sec.active_session(uuid,uuid,text)', 'execute') as function_access
  `);
  assert.deepEqual(Object.values(access), [false, false, false, false]);
}));
