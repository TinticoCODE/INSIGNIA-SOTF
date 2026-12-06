import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const subject = '00000000-0000-4000-8000-000000000011';
const providerSession = '00000000-0000-4000-8000-000000000012';
const order = '00000000-0000-4000-8000-000000000013';
let db;

before(async () => {
  db = await PGlite.create();
  for (const name of ['20261206035000_sec_session', '20261206040000_core_operation_audit', '20261206041000_sec_permissions']) {
    await db.exec(await readFile(new URL('../migrations/' + name + '.sql', import.meta.url), 'utf8'));
  }
});

after(async () => { await db?.close(); });

async function fixture(run) {
  await db.exec('begin');
  try {
    const { rows: [{ id: user }] } = await db.query(
      "insert into sec.app_user(auth_subject, display_name, email_normalized, status) values ($1, 'Prueba', 'prueba@example.invalid', 'active') returning id",
      [subject],
    );
    await db.query(
      "insert into sec.session(user_id, provider_session, started_at, last_activity_at, absolute_expires_at, permission_version, aal) values ($1, $2, now(), now(), now() + interval '12 hours', 1, 'aal2')",
      [user, providerSession],
    );
    const { rows: [{ id: permission }] } = await db.query(
      "insert into sec.permission(module, action, field_scope) values ('sales', 'read', 'order_number') returning id",
    );
    await run(user, permission);
  } finally {
    await db.exec('rollback');
  }
}

async function roleEffect(user, permission, role, effect) {
  await db.query('insert into sec.user_role(user_id, role_id, assigned_by) select $1, id, $1 from sec.role where code = $2', [user, role]);
  await db.query('insert into sec.role_permission(role_id, permission_id, effect) select id, $1, $3 from sec.role where code = $2', [permission, role, effect]);
}

async function allows(action = 'read', field = 'order_number', object = null) {
  const { rows: [{ allowed }] } = await db.query(
    "select sec.allows_permission($1, $2, 'aal2', 'sales', $3, $4, $5) as allowed",
    [subject, providerSession, action, field, object],
  );
  return allowed;
}

test('siembra los seis roles y comienza sin concesiones implícitas', async () => {
  const { rows } = await db.query('select code from sec.role where is_builtin order by code');
  assert.deepEqual(rows.map(({ code }) => code), ['accounting', 'administrator', 'inventory', 'owner', 'production', 'sales']);
  await fixture(async () => assert.equal(await allows(), false));
});

test('exige coincidencia exacta de acción y campo', () => fixture(async (user, permission) => {
  await roleEffect(user, permission, 'sales', 'allow');
  assert.equal(await allows(), true);
  assert.equal(await allows('export'), false);
  assert.equal(await allows('read', 'internal_cost'), false);
}));

test('denegación de otro rol prevalece sobre una concesión', () => fixture(async (user, permission) => {
  await roleEffect(user, permission, 'sales', 'allow');
  await roleEffect(user, permission, 'inventory', 'deny');
  assert.equal(await allows(), false);
}));

test('aplica una excepción individual solo al objeto exacto', () => fixture(async (user, permission) => {
  await db.query("insert into sec.user_permission(user_id, permission_id, effect, scope) values ($1, $2, 'allow', $3)", [
    user, permission, { object_id: order },
  ]);
  assert.equal(await allows('read', 'order_number', order), true);
  assert.equal(await allows(), false);
  assert.equal(await allows('read', 'order_number', subject), false);
  await roleEffect(user, permission, 'inventory', 'deny');
  assert.equal(await allows('read', 'order_number', order), false);
}));

test('una excepción individual denegada prevalece para su objeto sin afectar otros', () => fixture(async (user, permission) => {
  await roleEffect(user, permission, 'sales', 'allow');
  await db.query("insert into sec.user_permission(user_id, permission_id, effect, scope) values ($1, $2, 'deny', $3)", [
    user, permission, { object_id: order },
  ]);
  assert.equal(await allows('read', 'order_number', order), false);
  assert.equal(await allows('read', 'order_number', subject), true);
}));

test('descarta roles inactivos y sesiones revocadas', () => fixture(async (user, permission) => {
  await roleEffect(user, permission, 'sales', 'allow');
  await db.exec("update sec.role set active = false where code = 'sales'");
  assert.equal(await allows(), false);
  await db.exec("update sec.role set active = true where code = 'sales'; update sec.session set revoked_at = now()");
  assert.equal(await allows(), false);
}));

test('una asignación de propietario no concede sus permisos a otra identidad', () => fixture(async (user, permission) => {
  await roleEffect(user, permission, 'owner', 'allow');
  assert.equal(await allows(), false);
}));

test('un rol ordinario carece de acceso al evaluador y a las asignaciones', () => fixture(async () => {
  await db.exec('create role test_web nologin');
  const { rows: [privileges] } = await db.query(`
    select has_table_privilege('test_web', 'sec.user_role', 'insert') as assign_role,
           has_table_privilege('test_web', 'sec.user_permission', 'insert') as assign_permission,
           has_function_privilege('test_web', 'sec.allows_permission(uuid,uuid,text,text,text,text,uuid)', 'execute') as evaluate
  `);
  assert.deepEqual(Object.values(privileges), [false, false, false]);
}));

test('rechaza una excepción con un ámbito de objeto inválido', () => fixture(async (user, permission) => {
  await assert.rejects(db.query(
    "insert into sec.user_permission(user_id, permission_id, effect, scope) values ($1, $2, 'allow', $3)",
    [user, permission, { object_id: '*' }],
  ), { code: '23514' });
}));
