import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const subject = '00000000-0000-4000-8000-000000000021';
const other = '00000000-0000-4000-8000-000000000022';
const current = '00000000-0000-4000-8000-000000000023';
const remote = '00000000-0000-4000-8000-000000000024';
const foreign = '00000000-0000-4000-8000-000000000025';
let db;

before(async () => {
  db = await PGlite.create();
  for (const name of ['20261206035000_sec_session', '20261206040000_core_operation_audit', '20261206041000_sec_permissions', '20261206042000_sec_session_lifecycle']) {
    await db.exec(await readFile(new URL('../migrations/' + name + '.sql', import.meta.url), 'utf8'));
  }
});
after(async () => { await db?.close(); });

async function fixture(run) {
  await db.exec('begin');
  try {
    for (const [identity, device] of [[subject, current], [other, foreign]]) {
      const { rows: [{ id }] } = await db.query(
        "insert into sec.app_user(auth_subject, display_name, email_normalized, status) values ($1, 'Prueba', $2, 'active') returning id",
        [identity, identity + '@example.invalid'],
      );
      await session(id, device);
      if (identity === subject) await session(id, remote);
    }
    await run();
  } finally {
    await db.exec('rollback');
  }
}

function session(user, device) {
  return db.query(`
    insert into sec.session (user_id, provider_session, started_at, last_activity_at, absolute_expires_at, permission_version, aal)
    values ($1, $2, now() - interval '90 minutes', now() - interval '59 minutes', now() + interval '10 hours 30 minutes', 1, 'aal2')
  `, [user, device]);
}

const activity = async () => (await db.query(
  "select sec.record_session_activity($1, $2, 'aal2') as renewed", [subject, current],
)).rows[0].renewed;
const list = async () => (await db.query(
  "select * from sec.own_active_sessions($1, $2, 'aal2')", [subject, current],
)).rows;
const revoke = async (targets, correlation = subject) => Number((await db.query(
  "select sec.revoke_own_sessions($1, $2, 'aal2', $3, $4) as total", [subject, current, targets, correlation],
)).rows[0].total);

test('la interacción válida renueva inactividad y conserva el límite absoluto', () => fixture(async () => {
  const sql = 'select last_activity_at, absolute_expires_at from sec.session where provider_session = $1';
  const before = (await db.query(sql, [current])).rows[0];
  assert.equal(await activity(), true);
  const after = (await db.query(sql, [current])).rows[0];
  assert.ok(after.last_activity_at > before.last_activity_at);
  assert.deepEqual(after.absolute_expires_at, before.absolute_expires_at);
}));

test('una sesión vencida o revocada no se reactiva', () => fixture(async () => {
  await db.query("update sec.session set last_activity_at = now() - interval '60 minutes' where provider_session = $1", [current]);
  assert.equal(await activity(), false);
  assert.deepEqual(await list(), []);
  await db.query('update sec.session set last_activity_at = now(), revoked_at = now() where provider_session = $1', [current]);
  assert.equal(await activity(), false);
}));

test('el listado solo incluye sesiones propias vigentes y expone metadatos mínimos', () => fixture(async () => {
  const rows = await list();
  assert.equal(rows.length, 2);
  assert.equal(rows.filter(({ is_current }) => is_current).length, 1);
  assert.deepEqual(Object.keys(rows[0]), ['id', 'started_at', 'last_activity_at', 'is_current']);
  await db.query('update sec.session set permission_version = 2 where provider_session = $1', [remote]);
  assert.equal((await list()).length, 1);
}));

test('revoca la sesión seleccionada y registra un único evento', () => fixture(async () => {
  const remoteId = (await list()).find(({ is_current }) => !is_current).id;
  const foreignId = (await db.query('select id from sec.session where provider_session = $1', [foreign])).rows[0].id;
  assert.equal(await revoke([remoteId, foreignId]), 1);
  assert.equal(await revoke([remoteId]), 0);
  assert.equal((await list()).length, 1);
  assert.equal((await db.query('select revoked_at from sec.session where id = $1', [foreignId])).rows[0].revoked_at, null);
  const { rows } = await db.query("select entity_id from sec.audit_event where action = 'revoke_own_session'");
  assert.deepEqual(rows, [{ entity_id: remoteId }]);
}));

test('revoca todas las sesiones seleccionadas incluida la actual', () => fixture(async () => {
  assert.equal(await revoke((await list()).map(({ id }) => id)), 2);
  assert.deepEqual(await list(), []);
  assert.equal(await activity(), false);
}));

test('una auditoría inválida revierte la revocación', () => fixture(async () => {
  const remoteId = (await list()).find(({ is_current }) => !is_current).id;
  await db.exec('savepoint before_revoke');
  await assert.rejects(revoke([remoteId], null), { code: '23502' });
  await db.exec('rollback to savepoint before_revoke');
  assert.equal((await list()).length, 2);
}));
