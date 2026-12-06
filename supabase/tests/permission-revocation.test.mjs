import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

let db;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../migrations/', import.meta.url);
  const migrations = (await readdir(dir)).filter((name) => name.endsWith('.sql') && name.slice(0, 14) <= '20261206043000').sort();
  for (const name of migrations) await db.exec(await readFile(new URL(name, dir), 'utf8'));
});
after(async () => { await db?.close(); });

async function first(sql, parameters = []) {
  return (await db.query(sql, parameters)).rows[0];
}
async function fixture(run) {
  await db.exec('begin');
  try {
    const user = await first(`
      insert into sec.app_user(auth_subject, display_name, email_normalized, status)
      values (gen_random_uuid(), 'Prueba', 'prueba@example.invalid', 'active') returning id, auth_subject
    `);
    await db.query(`insert into sec.user_role (user_id, role_id, assigned_by)
      select $1, id, $1 from sec.role where code = 'sales'`, [user.id]);
    const permission = await first(`insert into sec.permission (module, action, field_scope)
      values ('sales', 'read', 'order_number') returning id`);
    await db.query(`insert into sec.role_permission (role_id, permission_id, effect)
      select id, $1, 'allow' from sec.role where code = 'sales'`, [permission.id]);
    await run(user, permission);
  } finally {
    await db.exec('rollback');
  }
}

function start(user) {
  return first(`insert into sec.session
    (user_id, provider_session, started_at, last_activity_at, absolute_expires_at, permission_version, aal)
    select id, gen_random_uuid(), now(), now(), now() + interval '12 hours', permission_version, 'aal2'
    from sec.app_user where id = $1 and status = 'active' returning provider_session, permission_version`, [user.id]);
}
async function allows(user, session) {
  return (await first(`select sec.allows_permission($1, $2, 'aal2', 'sales', 'read', 'order_number', null) as allowed`,
    [user.auth_subject, session.provider_session])).allowed;
}
async function revoked(session) {
  return (await first('select revoked_at is not null as revoked from sec.session where provider_session = $1', [session.provider_session])).revoked;
}

test('desactivar revoca ambos dispositivos y reactivar no resucita sesiones', () => fixture(async (user) => {
  const one = await start(user);
  const two = await start(user);
  assert.equal(await allows(user, one), true);
  await db.query("update sec.app_user set status = 'inactive' where id = $1", [user.id]);
  assert.equal(await revoked(one), true);
  assert.equal(await revoked(two), true);
  await db.query("update sec.app_user set status = 'active' where id = $1", [user.id]);
  assert.equal(await allows(user, one), false);
  assert.equal(await allows(user, await start(user)), true);
}));

test('modificar una concesión exige nueva sesión y aplica la nueva denegación', () => fixture(async (user) => {
  const previous = await start(user);
  await db.exec("update sec.role_permission set effect = 'deny'");
  assert.equal(await revoked(previous), true);
  const current = await start(user);
  assert.ok(BigInt(current.permission_version) > BigInt(previous.permission_version));
  assert.equal(await allows(user, current), false);
}));

test('retirar un rol y añadir una excepción invalidan sesiones anteriores', () => fixture(async (user, permission) => {
  const previous = await start(user);
  await db.query('delete from sec.user_role where user_id = $1', [user.id]);
  assert.equal(await revoked(previous), true);
  const next = await start(user);
  assert.equal(await allows(user, next), false);
  await db.query("insert into sec.user_permission (user_id, permission_id, effect, scope) values ($1, $2, 'allow', '{}')", [user.id, permission.id]);
  assert.equal(await revoked(next), true);
  assert.equal(await allows(user, await start(user)), true);
}));

test('desactivar el rol invalida a sus miembros, sin revocar por un cambio de nombre', () => fixture(async (user) => {
  const previous = await start(user);
  await db.exec("update sec.role set name = 'Ventas internas' where code = 'sales'");
  assert.equal(await allows(user, previous), true);
  await db.exec("update sec.role set active = false where code = 'sales'");
  assert.equal(await revoked(previous), true);
}));

test('rechaza la asignación de propietario a un colaborador', () => fixture(async (user) => {
  await assert.rejects(db.query(`insert into sec.user_role (user_id, role_id, assigned_by)
    select $1, id, $1 from sec.role where code = 'owner'`, [user.id]), { code: '55000' });
}));

test('impide desactivar al propietario por la ruta ordinaria de datos', () => fixture(async () => {
  await db.exec(`insert into sec.app_user(auth_subject, display_name, email_normalized, status, is_owner)
    values (gen_random_uuid(), 'Propietario de prueba', 'owner@example.invalid', 'active', true)`);
  await assert.rejects(db.exec("update sec.app_user set status = 'inactive' where is_owner"), { code: '55000' });
}));

test('el rol propietario no se puede desactivar', () => fixture(async () => {
  await assert.rejects(db.exec("update sec.role set active = false where code = 'owner'"), { code: '55000' });
}));
