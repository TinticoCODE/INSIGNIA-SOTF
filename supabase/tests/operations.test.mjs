import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const correlation = '00000000-0000-4000-8000-000000000004';
let db;

before(async () => {
  db = await PGlite.create();
  // Apply the original session schema first, then upgrade it in place.
  for (const name of ['20261206035000_sec_session', '20261206040000_core_operation_audit']) {
    await db.exec(await readFile(new URL('../migrations/' + name + '.sql', import.meta.url), 'utf8'));
  }
});
after(async () => { await db?.close(); });

async function claim(key, payload = 'fixture', actor = null, connection = db) {
  const { rows: [operation] } = await connection.query(
    "select * from core.claim_operation($1, 'fixture', $2, sha256(convert_to($3, 'UTF8')), $4)",
    [actor, key, payload, correlation],
  );
  return operation;
}
async function confirm(id, entity = 'fixture', connection = db) {
  await connection.query('select core.confirm_operation($1, $2::jsonb, $3, null)', [id, '{"version": 1}', entity]);
}

test('un reintento del actor sistema devuelve el resultado original y mantiene una sola auditoría', async () => {
  const fresh = await claim('retry');
  assert.equal(fresh.disposition, 'new');
  assert.deepEqual(await claim('retry'), { ...fresh, disposition: 'pending' });
  await confirm(fresh.operation_id);
  assert.deepEqual(await claim('retry'), {
    operation_id: fresh.operation_id, disposition: 'confirmed', operation_result: { version: 1 },
  });
  await assert.rejects(confirm(fresh.operation_id), { code: 'P0002' });
  const result = await db.query('select correlation_id, outcome from sec.audit_event where operation_id = $1', [fresh.operation_id]);
  assert.deepEqual(result.rows, [{ correlation_id: correlation, outcome: 'confirmed' }]);
});

test('la misma clave con otro contenido devuelve conflicto sin divulgar el resultado', async () => {
  const original = await claim('conflict');
  await confirm(original.operation_id);
  assert.deepEqual(await claim('conflict', 'changed'), {
    operation_id: null, disposition: 'conflict', operation_result: null,
  });
});

test('el actor sistema y un actor humano tienen espacios de claves independientes', async () => {
  const { rows: [{ id }] } = await db.query(
    "insert into sec.app_user(auth_subject, display_name, email_normalized, status) values (gen_random_uuid(), 'Prueba', 'actor@example.invalid', 'active') returning id",
  );
  const system = await claim('scope');
  const human = await claim('scope', 'fixture', id);
  assert.equal(human.disposition, 'new');
  assert.notEqual(human.operation_id, system.operation_id);
});

test('una auditoría inválida revierte la operación y permite reintentar', async () => {
  await assert.rejects(db.transaction(async (transaction) => {
    const operation = await claim('rollback', 'fixture', null, transaction);
    await confirm(operation.operation_id, '', transaction);
  }), { code: '23514' });
  assert.equal((await claim('rollback')).disposition, 'new');
});

test('el historial rechaza cambios de auditoría y de resultados confirmados', async () => {
  const operation = await claim('immutability');
  await confirm(operation.operation_id);
  for (const statement of [
    "update core.operation set result = '{}' where status = 'confirmed'",
    "delete from core.operation where status = 'pending'",
    'update sec.audit_event set reason = null',
    'delete from sec.audit_event',
    'truncate sec.audit_event',
  ]) {
    await assert.rejects(db.exec(statement), { code: '55000' });
  }
});

test('un rol ordinario carece de acceso a las tablas y a los comandos internos', async () => {
  await db.exec('create role test_web nologin');
  const { rows: [access] } = await db.query(`
    select has_schema_privilege('test_web', 'core', 'usage'),
           has_table_privilege('test_web', 'core.operation', 'select') as read_operation,
           has_table_privilege('test_web', 'sec.audit_event', 'insert') as insert_audit,
           has_function_privilege('test_web', 'core.claim_operation(uuid,text,text,bytea,uuid)', 'execute') as claim,
           has_function_privilege('test_web', 'core.confirm_operation(uuid,jsonb,text,uuid)', 'execute') as confirm
  `);
  assert.deepEqual(Object.values(access), [false, false, false, false, false]);
});
