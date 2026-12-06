import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const project = 'insignia-supabase-preflight';
const cwd = join(homedir(), 'Proyectos', project);
const endpoint = 'http://127.0.0.1:54321';
const database = 'supabase_db_' + project;

function capture(command, args, input) {
  return execFileSync(command, args, { cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

function verifyBinding() {
  const ports = capture('docker', ['ps', '--filter', 'label=com.supabase.cli.project=' + project, '--format', '{{.Ports}}']);
  const bindings = ports.split(/[,\n]/).map((value) => value.trim()).filter((value) => value.includes('->'));
  assert.ok(bindings.length > 0 && bindings.every((binding) => binding.startsWith('127.0.0.1:')));
  assert.ok(bindings.some((binding) => binding.startsWith('127.0.0.1:54321->')));
  assert.equal(capture('docker', ['port', database, '5432/tcp']).trim(), '127.0.0.1:54322');
}

function sql(statement) {
  return capture('docker', ['exec', '-i', database, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], statement);
}

function currentTotp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const octets = [];
  let buffer = 0;
  let width = 0;
  for (const letter of secret.toUpperCase().replace(/=+$/, '')) {
    const value = alphabet.indexOf(letter);
    assert.ok(value >= 0, 'Formato del secreto TOTP inesperado');
    buffer = (buffer << 5) | value;
    width += 5;
    if (width >= 8) {
      width -= 8;
      octets.push((buffer >>> width) & 0xff);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', Buffer.from(octets)).update(counter).digest();
  const offset = digest.at(-1) & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

let stage = 'comprobar destino local';
let user;
let removeUser;
let runFailed = false;
const prepareWeb = process.argv[2] === '--prepare-web';
const fixtureRole = process.argv[3] ?? 'inventory';
try {
  if (prepareWeb) assert.ok(['administrator', 'sales', 'inventory', 'accounting'].includes(fixtureRole));
  verifyBinding();
  stage = 'leer configuración local sin mostrar claves';
  const status = JSON.parse(capture('./node_modules/.bin/supabase', ['status', '-o', 'json']));
  const publishable = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
  const secret = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
  assert.ok(publishable && secret);

  async function request(path, { method = 'POST', body, token, admin = false, expected = [200] } = {}) {
    const key = admin ? secret : publishable;
    const headers = { apikey: key, 'Content-Type': 'application/json' };
    const bearer = token ?? (admin && key.startsWith('eyJ') ? key : undefined);
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    const response = await fetch(endpoint + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (!expected.includes(response.status)) {
      const payload = await response.json().catch(() => ({}));
      const code = payload.error_code ?? payload.code;
      const safeCode = typeof code === 'string' && /^[a-z0-9_]+$/i.test(code) ? ' ' + code : '';
      throw new Error('HTTP ' + response.status + safeCode);
    }
    return response.status === 204 ? null : response.json();
  }

  removeUser = (id) => request('/auth/v1/admin/users/' + id, { method: 'DELETE', admin: true, expected: [200, 204] });
  stage = 'crear cuenta sintética privada';
  const [email, password] = prepareWeb ? readFileSync(0, 'utf8').split('\n') :
    ['insignia-' + randomUUID() + '@example.com', 'InsigniaAa1!' + randomUUID()];
  assert.ok(/^insignia-[a-z0-9-]+@example\.com$/.test(email) && password.length >= 12,
    'Usa un correo sintético admitido y una contraseña de al menos 12 caracteres');
  const created = await request('/auth/v1/admin/users', {
    admin: true, expected: [200, 201], body: { email, password, email_confirm: true },
  });
  assert.ok(typeof created.id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(created.id));
  user = created.id;
  sql(`insert into sec.app_user (auth_subject, display_name, email_normalized, status)
       values ('${user}', 'Prueba local Auth', '${email}', 'active');`);

  if (prepareWeb) {
    sql(`insert into sec.user_role (user_id, role_id, assigned_by)
         select account.id, role.id, account.id from sec.app_user as account
         cross join sec.role as role where account.auth_subject = '${user}' and role.code = '${fixtureRole}';
         insert into sec.local_password_account (user_id)
         select id from sec.app_user where auth_subject = '${user}'
         and '${fixtureRole}' in ('sales', 'inventory', 'accounting');`);
    user = undefined; // Keep only the explicitly requested synthetic browser account.
    console.log('OK cuenta sintética disponible para probar el acceso web');
  } else {
    stage = 'confirmar que el registro público está cerrado';
    await request('/auth/v1/signup', { expected: [422, 403], body: { email: 'closed-' + randomUUID() + '@example.com', password } });
    console.log('OK registro público cerrado');

    stage = 'iniciar sesión y comprobar denegación con AAL1';
    const login = await request('/auth/v1/token?grant_type=password', { body: { email, password } });
    assert.ok(typeof login.access_token === 'string');
    const rpc = (token) => request('/rest/v1/rpc/start_erp_session', { body: {}, token });
    const sessionStatus = (token) => request('/rest/v1/rpc/erp_session_status', { body: {}, token });
    assert.deepEqual(await rpc(login.access_token), []);
    assert.deepEqual(await sessionStatus(login.access_token), []);
    console.log('OK inicio por contraseña sin sesión ERP antes del segundo factor');

    stage = 'inscribir y verificar factor TOTP';
    const factor = await request('/auth/v1/factors', {
      token: login.access_token, expected: [200, 201], body: { factor_type: 'totp', friendly_name: 'Preflight local' },
    });
    assert.ok(typeof factor.id === 'string' && typeof factor.totp?.secret === 'string');
    const challenge = await request('/auth/v1/factors/' + factor.id + '/challenge', {
      token: login.access_token, expected: [200, 201], body: {},
    });
    const verified = await request('/auth/v1/factors/' + factor.id + '/verify', {
      token: login.access_token, body: { challenge_id: challenge.id, code: currentTotp(factor.totp.secret) },
    });
    assert.ok(typeof verified.access_token === 'string');
    const businessSession = await rpc(verified.access_token);
    assert.ok(Array.isArray(businessSession) && businessSession.length === 1);
    assert.deepEqual(await rpc(verified.access_token), businessSession);
    assert.deepEqual(await sessionStatus(verified.access_token), businessSession);
    console.log('OK TOTP real, AAL2 y registro de sesión ERP idempotente');

    stage = 'revocar sesión ERP y repetir la solicitud con el mismo JWT';
    sql(`update sec.session set revoked_at = statement_timestamp()
         where user_id = (select id from sec.app_user where auth_subject = '${user}');`);
    assert.deepEqual(await rpc(verified.access_token), []);
    assert.deepEqual(await sessionStatus(verified.access_token), []);
    console.log('OK sesión ERP revocada con JWT aún disponible, incluido el endpoint de estado');
  }
} catch (error) {
  runFailed = true;
  const detail = /^HTTP \d{3}(?: [a-z0-9_]+)?$/i.test(error.message) ? ' (' + error.message + ')' : '';
  console.error('FALLÓ: ' + stage + detail + '.');
} finally {
  if (user) {
    try {
      sql(`begin;
        delete from sec.session where user_id = (select id from sec.app_user where auth_subject = '${user}');
        delete from sec.user_role where user_id = (select id from sec.app_user where auth_subject = '${user}');
        delete from sec.app_user where auth_subject = '${user}';
        commit;`);
      await removeUser(user);
    } catch {
      runFailed = true;
      console.error('FALLÓ: retirar el fixture sintético del preflight.');
    }
  }
}
process.exitCode = runFailed ? 1 : 0;
