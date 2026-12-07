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

async function fixture(run, owner = false) {
  await db.exec('begin');
  try {
    await db.query(`insert into sec.app_user(auth_subject, display_name, email_normalized, status, security_changed_at, is_owner)
      values ($1, 'Prueba', 'auth@example.invalid', 'active', now() - interval '2 hours', $2)`, [subject, owner]);
    await db.query(`insert into auth.sessions(id, user_id, created_at)
      values ($1, $2, now() - interval '30 minutes')`, [provider, subject]);
    await run();
  } finally {
    await db.exec('rollback');
  }
}

async function authRequest(overrides = {}, statement = 'select * from public.start_erp_session()', parameters = []) {
  const claims = {
    sub: subject, session_id: provider, role: 'authenticated', aal: 'aal2', is_anonymous: false,
    ...overrides,
  };
  await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  await db.exec('set local role authenticated');
  try {
    return (await db.query(statement, parameters)).rows;
  } finally {
    await db.exec('reset role').catch((error) => {
      if (error.code !== '25P02') throw error;
    });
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

async function grantCatalogRole(code, register = true) {
  await db.query(`
    insert into sec.user_role (user_id, role_id, assigned_by)
    select account.id, role.id, account.id from sec.app_user as account
    cross join sec.role as role where account.auth_subject = $1 and role.code = $2
  `, [subject, code]);
  // The fixture models a fresh provider sign-in after role assignment.
  await db.exec('update auth.sessions set created_at = clock_timestamp()');
  if (register) assert.equal((await start()).length, 1);
}

const catalog = async (search = '', offset = 0) => (
  await authRequest({}, 'select public.inventory_catalog($1, $2) as catalog', [search, offset])
)[0].catalog;
const createCategory = async (operation, name, kind = 'merchandise') => (
  await authRequest({}, 'select public.create_inventory_category($1, $2, $3) as category', [operation, name, kind])
)[0].category;
const createProduct = async (operation, name, categoryId) => (
  await authRequest({}, 'select public.create_inventory_product($1, $2, $3) as product', [operation, name, categoryId])
)[0].product;
const categoryOperation = '00000000-0000-4000-8000-000000000041';
const productOperation = '00000000-0000-4000-8000-000000000042';

test('catálogo autorizado registra categoría y producto una sola vez y conserva auditoría', () => fixture(async () => {
  await grantCatalogRole('inventory');
  assert.equal((await catalog()).can_create_product, true);
  const category = await createCategory(categoryOperation, 'Termos');
  assert.deepEqual(await createCategory(categoryOperation, 'Termos'), category);
  const product = await createProduct(productOperation, 'Vaso térmico', category.id);
  assert.deepEqual(await createProduct(productOperation, 'Vaso térmico', category.id), product);
  const result = await catalog('termos');
  assert.deepEqual(result.products.map(({ id }) => id), [product.id]);
  const { rows: [{ total }] } = await db.query("select count(*)::integer as total from sec.audit_event where entity_kind like 'inv.%'");
  assert.equal(total, 2);
  assert.deepEqual(await catalog('platos').then(({ products }) => products), []);
}));

test('rol de ventas puede leer el catálogo y no puede crear categorías', () => fixture(async () => {
  await grantCatalogRole('sales');
  assert.equal((await catalog()).can_create_category, false);
  await db.exec('savepoint before_denied');
  await assert.rejects(createCategory(categoryOperation, 'Sin permiso'), { code: '42501' });
  await db.exec('rollback to savepoint before_denied');
  const { rows: [{ total }] } = await db.query('select count(*)::integer as total from inv.category');
  assert.equal(total, 0);
}));

test('revocación bloquea el endpoint de catálogo', () => fixture(async () => {
  await grantCatalogRole('inventory');
  await db.exec('update sec.session set revoked_at = now()');
  // A transaction error also cancels the local role reset; isolate the read.
  await db.exec('savepoint before_denied');
  await assert.rejects(catalog(), { code: '42501' });
  await db.exec('rollback to savepoint before_denied');
}));

test('registra dos variantes, normaliza SKU, conserva idempotencia y rechaza duplicados', () => fixture(async () => {
  await grantCatalogRole('inventory');
  const category = await createCategory(categoryOperation, 'Termos');
  const product = await createProduct(productOperation, 'Vaso térmico', category.id);
  const addVariant = async (key, code, color) => (await authRequest({},
    "select public.create_inventory_sku($1, $2, $3, 'unidad', $4, 'Acero') as sku",
    [key, product.id, code, color],
  ))[0].sku;
  const blackKey = '00000000-0000-4000-8000-000000000043';
  const redKey = '00000000-0000-4000-8000-000000000044';
  const black = await addVariant(blackKey, ' term-negro ', 'Negro');
  assert.deepEqual(await addVariant(blackKey, 'TERM-NEGRO', 'Negro'), black);
  await addVariant(redKey, 'term-rojo', 'Rojo');
  const result = await catalog('term-rojo');
  assert.deepEqual(result.products[0].variants.map(({ code, color }) => [code, color]),
    [['TERM-NEGRO', 'Negro'], ['TERM-ROJO', 'Rojo']]);
  await db.exec('savepoint before_duplicate');
  await assert.rejects(addVariant('00000000-0000-4000-8000-000000000045', 'term-negro', 'Gris'), { code: '23505' });
  await db.exec('rollback to savepoint before_duplicate');
  assert.equal((await catalog()).products[0].variants.length, 2);
}));

test('asocia proveedores activos a variantes con versión, auditoría e idempotencia', () => fixture(async () => {
  await grantCatalogRole('inventory');
  const category = await createCategory(categoryOperation, 'Textiles');
  const product = await createProduct(productOperation, 'Bolso', category.id);
  const sku = (await authRequest({},
    "select public.create_inventory_sku('00000000-0000-4000-8000-0000000000f1', $1, 'BOLSO-AZUL', 'unidad', 'Azul', 'Lona') as sku",
    [product.id],
  ))[0].sku;
  const { rows: [{ supplier_id: supplierId }] } = await db.query(`
    with party as (insert into crm.party (party_type, display_name, country_code)
      values ('company', 'Proveedor de lona', 'CO') returning id)
    insert into buy.supplier (party_id, origin, currency_id)
    select party.id, 'CO', currency.id from party cross join core.currency as currency where currency.code = 'COP'
    returning id as supplier_id
  `);
  const visible = await catalog();
  const { rows: [actors] } = await db.query(`select
    crm.directory_actor('purchasing', 'read_directory', 'directory') is not null as can_read_supplier,
    inv.catalog_actor('manage_sku_suppliers') is not null as can_manage_links`);
  assert.equal(visible.can_manage_suppliers, true, JSON.stringify(actors));
  assert.deepEqual(visible.supplier_options.map(({ id, name }) => [id, name]), [[supplierId, 'Proveedor de lona']]);
  const key = '00000000-0000-4000-8000-0000000000f2';
  const save = async (expectedVersion) => (await authRequest({},
    'select public.set_inventory_sku_suppliers($1, $2, $3, $4) as result',
    [key, sku.id, [supplierId], expectedVersion],
  ))[0].result;
  const result = await save(0);
  assert.deepEqual(result, { sku_id: sku.id, supplier_ids: [supplierId], version: 1 });
  assert.deepEqual(await save(0), result);
  const linked = (await catalog()).products.flatMap(({ variants }) => variants).find(({ id }) => id === sku.id);
  assert.deepEqual(linked.supplier_ids, [supplierId]);
  assert.equal(linked.supplier_version, 1);
  const { rows: [{ total }] } = await db.query("select count(*)::integer as total from sec.audit_event where action = 'set_inventory_sku_suppliers'");
  assert.equal(total, 1);
  await db.exec('savepoint stale_supplier_link');
  await assert.rejects(authRequest({},
    'select public.set_inventory_sku_suppliers($1, $2, $3, $4)',
    ['00000000-0000-4000-8000-0000000000f3', sku.id, [], 0],
  ), { code: '40001' });
  await db.exec('rollback to savepoint stale_supplier_link');
}, true));

test('rol de ventas no ve ni puede modificar vínculos con proveedores', () => fixture(async () => {
  await grantCatalogRole('inventory');
  const category = await createCategory(categoryOperation, 'Accesorios');
  const product = await createProduct(productOperation, 'Mochila', category.id);
  const sku = (await authRequest({},
    "select public.create_inventory_sku('00000000-0000-4000-8000-0000000000f4', $1, 'MOCHILA', 'unidad') as sku",
    [product.id],
  ))[0].sku;
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('sales');
  const listing = await catalog();
  assert.equal(listing.can_manage_suppliers, false);
  assert.deepEqual(listing.supplier_options, []);
  await db.exec('savepoint supplier_link_denied');
  await assert.rejects(authRequest({},
    'select public.set_inventory_sku_suppliers($1, $2, $3, $4)',
    ['00000000-0000-4000-8000-0000000000f5', sku.id, [], 0],
  ), { code: '42501' });
  await db.exec('rollback to savepoint supplier_link_denied');
}));

async function stockFixture(role) {
  await grantCatalogRole(role);
  const category = await createCategory(categoryOperation, 'Empaques');
  const product = await createProduct(productOperation, 'Caja', category.id);
  const { sku } = (await authRequest({},
    "select public.create_inventory_sku($1, $2, 'CAJA', 'unidad') as sku",
    ['00000000-0000-4000-8000-000000000051', product.id],
  ))[0];
  return sku.id;
}

const openingKey = '00000000-0000-4000-8000-000000000052';
const issueKey = '00000000-0000-4000-8000-000000000053';
const stock = async (sku) => (await authRequest({}, 'select public.inventory_stock($1) as stock', [sku]))[0].stock;
const move = async (key, kind, sku, quantity, lot = null, code = null, cost = null) => (
  await authRequest({}, 'select public.record_inventory_stock($1, $2, $3, $4, $5, $6, $7) as move', [key, kind, sku, quantity, lot, code, cost])
)[0].move;
const minimums = async () => (await authRequest({}, 'select public.inventory_minimums() as result'))[0].result;
const setMinimum = async (key, sku, minimum, version) => (await authRequest({},
  'select public.set_inventory_minimum($1, $2, $3, $4) as result', [key, sku, minimum, version]))[0].result;

test('consume insumos por lote con permiso, idempotencia y sin tocar mercancía', () => fixture(async () => {
  await grantCatalogRole('inventory');
  const category = await createCategory('00000000-0000-4000-8000-0000000000f6', 'Empaques sintéticos', 'supply');
  const product = await createProduct('00000000-0000-4000-8000-0000000000f7', 'Caja para envío', category.id);
  const sku = (await authRequest({},
    "select public.create_inventory_sku('00000000-0000-4000-8000-0000000000f8', $1, 'CAJA-ENVIO', 'unidad') as sku",
    [product.id],
  ))[0].sku;
  const { rows: [{ lot_id: lotId }] } = await db.query(`
    insert into inv.lot (sku_id, code, source_kind, initial_qty, unit_cost)
    values ($1, 'LOTE-CAJA-SINTETICO', 'opening', 10, 2000) returning id as lot_id
  `, [sku.id]);
  await db.query("insert into inv.lot_balance (lot_id, state, quantity) values ($1, 'available', 10)", [lotId]);
  const consume = async (key, targetSku, targetLot, qty) => (await authRequest({},
    'select public.consume_inventory_supply($1, $2, $3, $4) as result', [key, targetSku, targetLot, qty]))[0].result;
  const key = '00000000-0000-4000-8000-0000000000f9';
  const result = await consume(key, sku.id, lotId, '2');
  assert.equal(result.lot_id, lotId);
  assert.equal(result.quantity, '2');
  assert.equal(result.remaining, 8);
  assert.match(result.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(await consume(key, sku.id, lotId, '2'), result);
  const ledger = await stock(sku.id);
  assert.equal(ledger.can_consume, true);
  assert.deepEqual(ledger.balances.map(({ quantity }) => quantity), ['8']);
  assert.deepEqual(ledger.moves.map(({ event_key }) => event_key), ['consume']);
  assert.equal(Object.hasOwn(ledger.moves[0], 'unit_cost'), false);
  await db.exec('savepoint consume_exceeds_balance');
  await assert.rejects(consume('00000000-0000-4000-8000-0000000000ef', sku.id, lotId, '9'), { code: '23514' });
  await db.exec('rollback to savepoint consume_exceeds_balance');
  assert.deepEqual((await stock(sku.id)).balances.map(({ quantity }) => quantity), ['8']);
  await db.exec('savepoint issue_supply');
  await assert.rejects(move('00000000-0000-4000-8000-0000000000fe', 'issue', sku.id, '1', lotId), { code: '23514' });
  await db.exec('rollback to savepoint issue_supply');
  assert.deepEqual((await stock(sku.id)).balances.map(({ quantity }) => quantity), ['8']);

  const goodsCategory = await createCategory('00000000-0000-4000-8000-0000000000fa', 'Mercancía sintética');
  const goods = await createProduct('00000000-0000-4000-8000-0000000000fb', 'Termo sintético', goodsCategory.id);
  const merchandise = (await authRequest({},
    "select public.create_inventory_sku('00000000-0000-4000-8000-0000000000fc', $1, 'TERMO-SINTETICO', 'unidad') as sku",
    [goods.id],
  ))[0].sku;
  const { rows: [{ lot_id: merchandiseLotId }] } = await db.query(`
    insert into inv.lot (sku_id, code, source_kind, initial_qty, unit_cost)
    values ($1, 'LOTE-TERMO-SINTETICO', 'opening', 7, 30000) returning id as lot_id
  `, [merchandise.id]);
  await db.query("insert into inv.lot_balance (lot_id, state, quantity) values ($1, 'available', 7)", [merchandiseLotId]);
  await db.exec('savepoint consume_merchandise');
  await assert.rejects(consume('00000000-0000-4000-8000-0000000000fd', merchandise.id, merchandiseLotId, '1'), { code: '22023' });
  await db.exec('rollback to savepoint consume_merchandise');
  assert.deepEqual((await stock(merchandise.id)).balances.map(({ quantity }) => quantity), ['7']);

  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('sales');
  assert.equal((await stock(sku.id)).can_consume, false);
  await db.exec('savepoint consume_denied');
  await assert.rejects(consume('00000000-0000-4000-8000-0000000000ff', sku.id, lotId, '1'), { code: '42501' });
  await db.exec('rollback to savepoint consume_denied');
  assert.deepEqual((await stock(sku.id)).balances.map(({ quantity }) => quantity), ['8']);
}, true));

test('apertura, salida idempotente y kardex concilian sin proyectar costos', () => fixture(async () => {
  const sku = await stockFixture('owner');
  const opened = await move(openingKey, 'opening', sku, '20', null, 'LOT-A', '30000');
  assert.deepEqual(await move(openingKey, 'opening', sku, '20', null, 'LOT-A', '30000'), opened);
  await move('00000000-0000-4000-8000-000000000054', 'opening', sku, '5', null, 'LOT-B', '31000');
  const issued = await move(issueKey, 'issue', sku, '3', opened.lot_id);
  assert.deepEqual(await move(issueKey, 'issue', sku, '3', opened.lot_id), issued);
  const result = await stock(sku);
  assert.equal(result.balances.reduce((sum, lot) => sum + Number(lot.quantity), 0), 22);
  assert.equal(result.moves.length, 3);
  assert.ok(result.moves.every((entry) => !Object.hasOwn(entry, 'unit_cost')));
  await db.exec('savepoint stock_exceeded');
  await assert.rejects(move('00000000-0000-4000-8000-000000000055', 'issue', sku, '40', opened.lot_id), { code: '23514' });
  await db.exec('rollback to savepoint stock_exceeded');
  assert.deepEqual(await stock(sku), result);
}, true));

test('inventario puede emitir salidas autorizadas pero carece de apertura de costo', () => fixture(async () => {
  const sku = await stockFixture('inventory');
  const result = await stock(sku);
  assert.equal(result.can_open, false);
  assert.equal(result.can_issue, true);
  await db.exec('savepoint stock_denied');
  await assert.rejects(move(openingKey, 'opening', sku, '20', null, 'LOT-A', '30000'), { code: '42501' });
  await db.exec('rollback to savepoint stock_denied');
  assert.deepEqual((await stock(sku)).moves, []);
}));

const dirCustomerKey = '00000000-0000-4000-8000-000000000061';
const dirSupplierKey = '00000000-0000-4000-8000-000000000062';
async function directory(kind, search = '') {
  return (await authRequest({}, 'select public.party_directory($1, $2) as directory', [kind, search]))[0].directory;
}
async function createParty(key, kind, name, phone = null, currency = null) {
  return (await authRequest({},
    "select public.create_directory_party($1, $2, 'person', $3, 'CO', $4, null, $5) as party",
    [key, kind, name, phone, currency],
  ))[0].party;
}
async function createSupplierWithNit(key, name, nit, reviewed = false, currency = 'COP') {
  return (await authRequest({}, `select public.create_supplier_with_nit(
      $1, 'company', $2, 'CO', null, null, $3, $4, $5
    ) as supplier`, [key, name, currency, nit, reviewed]))[0].supplier;
}
const categoryList = async () => (await authRequest({}, 'select public.supplier_category_list() as result'))[0].result;
const createSupplierCategory = async (key, name) => (await authRequest({},
  'select public.create_supplier_category($1, $2) as result', [key, name]))[0].result;
const setSupplierCategories = async (key, supplier, ids, version) => (await authRequest({},
  'select public.set_supplier_categories($1, $2, $3, $4) as result', [key, supplier, ids, version]))[0].result;

test('registra clientes y proveedores sin inventar contacto ni documento', () => fixture(async () => {
  await grantCatalogRole('administrator');
  const client = await createParty(dirCustomerKey, 'customer', 'Cliente sintético', '+57 300 555 0101');
  assert.deepEqual(await createParty(dirCustomerKey, 'customer', 'Cliente sintético', '+57 (300) 555-0101'), client);
  const supplier = await createParty(dirSupplierKey, 'supplier', 'Proveedor sintético', null, 'COP');
  assert.deepEqual((await directory('customer', 'sintético')).entries.map(({ id, contact }) => [id, contact]), [
    [client.id, { phone: '+57 300 555 0101' }],
  ]);
  assert.deepEqual((await directory('supplier')).entries.map(({ id, contact, currency }) => [id, contact, currency]), [
    [supplier.id, null, 'COP'],
  ]);
  const { rows } = await db.query("select result from core.operation where kind in ('create_customer', 'create_supplier')");
  assert.ok(rows.every(({ result }) => Object.keys(result).join() === 'id'));
  await db.exec('savepoint before_duplicate_party');
  await assert.rejects(createParty('00000000-0000-4000-8000-000000000063', 'customer', 'Cliente sintético', '+573005550101'), { code: '23505' });
  await db.exec('rollback to savepoint before_duplicate_party');
  assert.equal((await directory('customer')).entries.length, 1);
}));

test('el mismo NIT advierte, exige revisión explícita y nunca fusiona fichas', () => fixture(async () => {
  await grantCatalogRole('administrator');
  const first = await createSupplierWithNit('00000000-0000-4000-8000-0000000000e9', 'Proveedor NIT A', '900.123.456-7');
  await db.exec('savepoint nit_duplicate_warning');
  await assert.rejects(createSupplierWithNit('00000000-0000-4000-8000-0000000000ea', 'Proveedor NIT B', '9001234567'), { code: 'P1001' });
  await db.exec('rollback to savepoint nit_duplicate_warning');

  const secondKey = '00000000-0000-4000-8000-0000000000eb';
  const second = await createSupplierWithNit(secondKey, 'Proveedor NIT B', '9001234567', true);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(await createSupplierWithNit(secondKey, 'Proveedor NIT B', '9001234567', true), second);

  const { rows: [{ total }] } = await db.query("select count(*)::integer as total from crm.party_identifier where country_code = 'CO' and kind = 'NIT' and normalized_value = '9001234567'");
  assert.equal(total, 2);
  assert.equal(Object.hasOwn((await directory('supplier')).entries[0], 'nit'), false);
  const { rows } = await db.query("select result from core.operation where kind = 'create_supplier_with_nit'");
  assert.equal(rows.length, 2);
  assert.ok(rows.every(({ result }) => JSON.stringify(result).includes('id') && !JSON.stringify(result).includes('9001234567')));
}));

test('el NIT no es visible directamente ni puede registrarlo un rol sin permiso de compras', () => fixture(async () => {
  const { rows: [rights] } = await db.query(`
    select has_table_privilege('authenticated', 'crm.party_identifier', 'select') as can_read,
      has_table_privilege('authenticated', 'crm.party_identifier', 'insert') as can_insert
  `);
  assert.deepEqual(rights, { can_read: false, can_insert: false });
  await db.exec('savepoint supplier_nit_denied');
  await assert.rejects(createSupplierWithNit('00000000-0000-4000-8000-0000000000ec', 'Proveedor no autorizado', '9001234567'), { code: '42501' });
  await db.exec('rollback to savepoint supplier_nit_denied');
  assert.equal((await db.query('select count(*)::integer as total from buy.supplier')).rows[0].total, 0);
}));

test('proveedores acepta monedas adicionales aprobadas y expone solo códigos activos', () => fixture(async () => {
  await grantCatalogRole('owner');
  await createFxCurrency('00000000-0000-4000-8000-0000000000e7', 'EUR', 'Euro', 'DEC-CURRENCY-7');
  const supplier = await createParty('00000000-0000-4000-8000-0000000000e8', 'supplier', 'Proveedor euro', null, 'EUR');
  const currencies = (await authRequest({}, 'select public.supplier_currency_list() as result'))[0].result.currencies;
  assert.equal(currencies.some(({ code }) => code === 'EUR'), true);
  assert.equal((await directory('supplier')).entries.find(({ id }) => id === supplier.id).currency, 'EUR');
}, true));

test('asigna varias categorías configurables a un proveedor y conserva auditoría e idempotencia', () => fixture(async () => {
  await grantCatalogRole('administrator');
  const supplier = await createParty(dirSupplierKey, 'supplier', 'Proveedor categorías', null, 'COP');
  const terms = await createSupplierCategory('00000000-0000-4000-8000-0000000000e1', 'Termos');
  const packaging = await createSupplierCategory('00000000-0000-4000-8000-0000000000e2', 'Empaques');
  assert.equal((await categoryList()).categories.length, 2);
  const key = '00000000-0000-4000-8000-0000000000e3';
  const assigned = await setSupplierCategories(key, supplier.id, [terms.id, packaging.id], 0);
  assert.equal(assigned.category_version, 1);
  assert.deepEqual(await setSupplierCategories(key, supplier.id, [terms.id, packaging.id], 0), assigned);
  const listing = (await directory('supplier')).entries[0];
  assert.deepEqual(listing.categories.map(({ name }) => name), ['Empaques', 'Termos']);
  assert.equal(listing.category_version, 1);
  const { rows: [{ total }] } = await db.query("select count(*)::integer as total from sec.audit_event where action = 'set_supplier_categories' and entity_id = $1", [supplier.id]);
  assert.equal(total, 1);
  await db.exec('savepoint duplicate_supplier_categories');
  await assert.rejects(setSupplierCategories('00000000-0000-4000-8000-0000000000e4', supplier.id, [terms.id, terms.id], 1), { code: '22023' });
  await db.exec('rollback to savepoint duplicate_supplier_categories');
}, true));

test('Ventas consulta el directorio, pero no puede crear ni asignar categorías de proveedor', () => fixture(async () => {
  await grantCatalogRole('administrator');
  const supplier = await createParty(dirSupplierKey, 'supplier', 'Proveedor protegido', null, 'COP');
  const category = await createSupplierCategory('00000000-0000-4000-8000-0000000000e5', 'Insumos');
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('accounting');
  assert.equal((await directory('supplier')).can_assign_categories, false);
  assert.equal((await categoryList()).can_manage, false);
  await db.exec('savepoint supplier_category_denied');
  await assert.rejects(setSupplierCategories('00000000-0000-4000-8000-0000000000e6', supplier.id, [category.id], 0), { code: '42501' });
  await db.exec('rollback to savepoint supplier_category_denied');
  assert.deepEqual((await directory('supplier')).entries[0].categories, []);
}, true));

test('inventario solo recibe la proyección de proveedor y carece de contactos y acceso CRM', () => fixture(async () => {
  await grantCatalogRole('inventory');
  const { rows: [{ id }] } = await db.query(`
    insert into crm.party (party_type, display_name, country_code) values ('company', 'Proveedor de prueba', 'CO') returning id
  `);
  await db.query("insert into crm.contact (party_id, kind, value, normalized_value) values ($1, 'phone', '3005550101', '3005550101')", [id]);
  await db.query("insert into buy.supplier (party_id, origin, currency_id) select $1, 'CO', id from core.currency where code = 'COP'", [id]);
  const result = await directory('supplier');
  assert.equal(result.can_create, false);
  assert.equal(result.entries[0].contact, null);
  await db.exec('savepoint denied_customer_directory');
  await assert.rejects(directory('customer'), { code: '42501' });
  await db.exec('rollback to savepoint denied_customer_directory');
}));

test('ventas no puede crear proveedores y un nombre vacío no deja una ficha parcial', () => fixture(async () => {
  await grantCatalogRole('sales');
  await db.exec('savepoint denied_supplier');
  await assert.rejects(createParty(dirSupplierKey, 'supplier', 'Proveedor', null, 'COP'), { code: '42501' });
  await db.exec('rollback to savepoint denied_supplier');
  await db.exec('savepoint invalid_customer');
  await assert.rejects(createParty(dirCustomerKey, 'customer', '  '), { code: '22023' });
  await db.exec('rollback to savepoint invalid_customer');
  assert.deepEqual((await directory('customer')).entries, []);
}));

test('resumen cuenta datos existentes y omite indicadores sin permiso', () => fixture(async () => {
  await grantCatalogRole('inventory');
  const category = await createCategory(categoryOperation, 'Termos');
  await createProduct(productOperation, 'Vaso térmico', category.id);
  const { overview } = (await authRequest({}, 'select public.operational_overview() as overview'))[0];
  assert.deepEqual(overview.metrics, { products: '1', variants: '0', suppliers: '0' });
  assert.ok(Number.isFinite(Date.parse(overview.as_of)));
}));

async function optInLocalPassword() {
  await db.exec(`
    update sec.app_user set email_normalized = 'insignia-prueba-sintetica@example.com';
    insert into sec.local_password_account (user_id) select id from sec.app_user;
  `);
}

test('una cuenta sintética local de inventario puede iniciar y consultar catálogo con AAL1', () => fixture(async () => {
  await optInLocalPassword();
  await grantCatalogRole('inventory', false);
  const claims = { aal: 'aal1' };
  assert.equal((await start(claims)).length, 1);
  assert.equal((await status(claims)).length, 1);
  assert.equal((await authRequest(claims, 'select public.inventory_catalog() as catalog'))[0].catalog.can_create_product, true);
  await db.exec('delete from sec.local_password_account');
  assert.deepEqual(await status(claims), []);
  assert.deepEqual(await start(claims), []);
}));

test('un administrador sintético sigue necesitando AAL2 aunque figure en la lista local', () => fixture(async () => {
  await optInLocalPassword();
  await grantCatalogRole('administrator', false);
  assert.deepEqual(await start({ aal: 'aal1' }), []);
  assert.equal((await start()).length, 1);
}));

test('un colaborador sin alta en la lista local sigue sujeto a AAL2', () => fixture(async () => {
  await grantCatalogRole('inventory', false);
  assert.deepEqual(await start({ aal: 'aal1' }), []);
  assert.equal((await start()).length, 1);
}));

const offerKey = '00000000-0000-4000-8000-000000000071';
const secondOfferKey = '00000000-0000-4000-8000-000000000072';
const readOffers = async (units) => (await authRequest({},
  "select public.purchase_offer_catalog('', $1) as catalog", [units],
))[0].catalog;

async function offerFixture(currency = 'COP') {
  const sku = await stockFixture('owner');
  const supplier = await createParty(dirSupplierKey, 'supplier', 'Proveedor sintético', null, currency);
  return { sku, supplier: supplier.id };
}

const saveOffer = async (key, fixtureIds, tiers, expiry = '2099-01-01') => (await authRequest({},
  "select public.create_purchase_offer($1, $2, $3, '10', $4, $5, '60', 3) as offer",
  [key, fixtureIds.supplier, fixtureIds.sku, JSON.stringify(tiers), expiry],
))[0].offer;

test('ofertas conservan versiones y seleccionan precio exacto según escala, MOQ y disponibilidad', () => fixture(async () => {
  const fixtureIds = await offerFixture('USD');
  const tiers = [{ minimum: '10', price: '2.35' }, { minimum: '50', price: '1.85' }];
  const first = await saveOffer(offerKey, fixtureIds, tiers);
  assert.deepEqual(await saveOffer(offerKey, fixtureIds, [...tiers].reverse()), first);
  await saveOffer(secondOfferKey, fixtureIds, [{ minimum: '10', price: '2.10' }], null);
  const atTen = (await readOffers('10')).offers;
  assert.equal(atTen.find(({ id }) => id === first.id).unit_price, '2.35');
  assert.equal(atTen.find(({ id }) => id !== first.id).status, 'unverified');
  assert.equal(atTen.find(({ id }) => id !== first.id).unit_price, null);
  assert.equal((await readOffers('50')).offers.find(({ id }) => id === first.id).unit_price, '1.85');
  assert.equal((await readOffers('5')).offers.find(({ id }) => id === first.id).status, 'below_moq');
  assert.equal((await readOffers('61')).offers.find(({ id }) => id === first.id).status, 'insufficient');
}, true));

test('mínimo inclusivo alerta al llegar a 5, mantiene alerta bajo el umbral y se resuelve al recuperar 6', () => fixture(async () => {
  const sku = await stockFixture('owner');
  const { rows: [variant] } = await db.query('select code from inv.sku where id = $1', [sku]);
  assert.equal((await minimums()).items.find(({ id }) => id === sku).minimum_available, 5);
  const first = await move('00000000-0000-4000-8000-0000000000d1', 'opening', sku, '6', null, 'MIN-A', '0');
  let item = (await minimums()).items.find(({ id }) => id === sku);
  assert.deepEqual([item.code, item.available, item.alert], [variant.code, '6', false]);
  await move('00000000-0000-4000-8000-0000000000d2', 'issue', sku, '1', first.lot_id);
  item = (await minimums()).items.find(({ id }) => id === sku);
  assert.deepEqual([item.available, item.alert], ['5', true]);
  await move('00000000-0000-4000-8000-0000000000d3', 'issue', sku, '1', first.lot_id);
  item = (await minimums()).items.find(({ id }) => id === sku);
  assert.deepEqual([item.available, item.alert], ['4', true]);
  await move('00000000-0000-4000-8000-0000000000d4', 'opening', sku, '2', null, 'MIN-B', '0');
  item = (await minimums()).items.find(({ id }) => id === sku);
  assert.deepEqual([item.available, item.alert], ['6', false]);
}, true));

test('configurar mínimo exige permiso y versión; el cambio queda idempotente y auditado', () => fixture(async () => {
  const sku = await stockFixture('owner');
  const key = '00000000-0000-4000-8000-0000000000d5';
  const updated = await setMinimum(key, sku, 8, 0);
  assert.deepEqual(updated, { sku_id: sku, minimum_available: 8, version: 1 });
  assert.deepEqual(await setMinimum(key, sku, 8, 0), updated);
  assert.equal((await minimums()).items.find(({ id }) => id === sku).minimum_available, 8);
  const { rows: [audit] } = await db.query("select action, before_redacted->>'minimum_available' as before_value, after_redacted->>'minimum_available' as after_value from sec.audit_event where action = 'set_inventory_minimum'");
  assert.deepEqual(audit, { action: 'set_inventory_minimum', before_value: '5', after_value: '8' });
  await db.exec('savepoint stale_minimum');
  await assert.rejects(setMinimum('00000000-0000-4000-8000-0000000000d6', sku, 7, 0), { code: '40001' });
  await db.exec('rollback to savepoint stale_minimum');
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('sales');
  assert.equal((await minimums()).can_configure, false);
  await db.exec('savepoint minimum_denied');
  await assert.rejects(setMinimum('00000000-0000-4000-8000-0000000000d7', sku, 2, 1), { code: '42501' });
  await db.exec('rollback to savepoint minimum_denied');
  assert.equal((await minimums()).items.find(({ id }) => id === sku).minimum_available, 8);
}, true));

test('precio fraccionario en COP se rechaza; inventario no recibe costos ni formulario de alta', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  await db.exec('savepoint fractional_cop');
  await assert.rejects(saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '2.5' }]), { code: '22023' });
  await db.exec('rollback to savepoint fractional_cop');
  await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '2500' }]);
  await db.exec(`
    delete from sec.user_role;
    insert into sec.user_role (user_id, role_id, assigned_by) select account.id, role.id, account.id
    from sec.app_user as account cross join sec.role as role where role.code = 'inventory';
    delete from sec.session;
    update auth.sessions set created_at = clock_timestamp();
  `);
  assert.equal((await start()).length, 1);
  const result = await readOffers('10');
  assert.equal(result.show_cost, false);
  assert.equal(result.can_create, false);
  assert.equal(result.offers[0].unit_price, null);
}, true));

const draftKey = '00000000-0000-4000-8000-000000000081';
const secondDraftKey = '00000000-0000-4000-8000-000000000082';
const makeDraft = async (key, lines) => (await authRequest({},
  'select public.create_purchase_draft($1, $2) as draft', [key, JSON.stringify(lines)],
))[0].draft;
const drafts = async () => (await authRequest({}, 'select public.purchase_draft_list() as draft_list'))[0].draft_list;
const linkDraftFx = async (key, draft, version, rateId) => (await authRequest({},
  'select public.set_purchase_draft_fx($1, $2, $3, $4) as result', [key, draft.id, version, rateId],
))[0].result;
const updateDraftTerms = async (key, draft, version, incoterm, incotermVersion, place = null, expectedAt = null) =>
  (await authRequest({}, 'select public.update_purchase_draft_terms($1, $2, $3, $4, $5, $6, $7) as result',
    [key, draft.id, version, incoterm, incotermVersion, place, expectedAt]))[0].result;
const cancelDraft = async (key, draft, version = 1) => (await authRequest({},
  'select public.cancel_purchase_draft($1, $2, $3) as result', [key, draft.id, version],
))[0].result;

test('borrador congela escala, concilia el subtotal exacto y no altera inventario', () => fixture(async () => {
  const fixtureIds = await offerFixture('USD');
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '2.35' }, { minimum: '50', price: '1.85' }]);
  const line = [{ offer_id: offer.id, quantity: '50' }];
  const draft = await makeDraft(draftKey, line);
  assert.deepEqual(await makeDraft(draftKey, line), draft);
  assert.equal((await drafts()).drafts[0].estimate, '92.5');
  assert.deepEqual((await drafts()).drafts[0].lines, [{ sku: 'CAJA', quantity: '50' }]);
  assert.deepEqual((await stock(fixtureIds.sku)).balances, []);
  await db.exec('savepoint before_invalid_quantity');
  await assert.rejects(makeDraft(secondDraftKey, [{ offer_id: offer.id, quantity: '5' }]), { code: '22023' });
  await db.exec('rollback to savepoint before_invalid_quantity');
  assert.equal((await drafts()).drafts.length, 1);
}, true));

test('borrador rechaza mezclar proveedores y el rol Inventario no recibe el subtotal', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '1200' }]);
  const second = await createParty('00000000-0000-4000-8000-000000000083', 'supplier', 'Segundo proveedor', null, 'COP');
  const secondOffer = await saveOffer(secondOfferKey, { ...fixtureIds, supplier: second.id }, [{ minimum: '10', price: '1250' }]);
  await db.exec('savepoint mixed_suppliers');
  await assert.rejects(makeDraft(draftKey, [
    { offer_id: offer.id, quantity: '10' }, { offer_id: secondOffer.id, quantity: '10' },
  ]), { code: '22023' });
  await db.exec('rollback to savepoint mixed_suppliers');
  assert.deepEqual((await drafts()).drafts, []);
  await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '10' }]);
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('inventory');
  assert.equal((await drafts()).can_create, false);
  assert.equal((await drafts()).can_set_rate, false);
  assert.deepEqual((await drafts()).fx_rates, []);
  assert.equal((await drafts()).drafts[0].estimate, null);
}, true));

test('un borrador integra dos SKU y es idempotente aunque cambie el orden de las partidas', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  const { rows: [{ product_id }] } = await db.query('select product_id from inv.sku where id = $1', [fixtureIds.sku]);
  const { sku } = (await authRequest({},
    "select public.create_inventory_sku($1, $2, 'OTRO-SKU', 'unidad') as sku",
    ['00000000-0000-4000-8000-000000000084', product_id],
  ))[0];
  const one = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '2000' }]);
  const two = await saveOffer(secondOfferKey, { ...fixtureIds, sku: sku.id }, [{ minimum: '10', price: '3000' }]);
  const lines = [{ offer_id: one.id, quantity: '10' }, { offer_id: two.id, quantity: '20' }];
  const first = await makeDraft(draftKey, lines);
  assert.deepEqual(await makeDraft(draftKey, [...lines].reverse()), first);
  assert.equal((await drafts()).drafts[0].estimate, '80000');
  assert.equal((await drafts()).drafts[0].lines.length, 2);
}, true));

test('cancelar conserva el borrador y su auditoría, bloquea cambios repetidos y no afecta inventario', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '1200' }]);
  const draft = await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '10' }]);
  const cancelled = await cancelDraft('00000000-0000-4000-8000-000000000085', draft);
  assert.deepEqual(cancelled, { id: draft.id, number: draft.number, commercial_state: 'cancelled', version: 2 });
  assert.deepEqual(await cancelDraft('00000000-0000-4000-8000-000000000085', draft), cancelled);
  const result = (await drafts()).drafts[0];
  assert.equal(result.commercial_state, 'cancelled');
  assert.equal(result.estimate, null);
  assert.deepEqual(result.lines, [{ sku: 'CAJA', quantity: '10' }]);
  assert.deepEqual((await stock(fixtureIds.sku)).balances, []);
  const { rows: [event] } = await db.query(`select action, before_redacted->>'commercial_state' as before_state,
    after_redacted->>'commercial_state' as after_state from sec.audit_event where action = 'cancel_purchase_draft'`);
  assert.deepEqual(event, { action: 'cancel_purchase_draft', before_state: 'draft', after_state: 'cancelled' });
  await db.exec('savepoint stale_draft');
  await assert.rejects(cancelDraft('00000000-0000-4000-8000-000000000086', draft), { code: '40001' });
  await db.exec('rollback to savepoint stale_draft');
}, true));

test('solo Propietario puede cancelar; Inventario consulta el historial sin ver el costo', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '1200' }]);
  const draft = await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '10' }]);
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('inventory');
  const list = await drafts();
  assert.equal(list.can_cancel, false);
  assert.equal(list.drafts[0].estimate, null);
  await db.exec('savepoint cancellation_denied');
  await assert.rejects(cancelDraft('00000000-0000-4000-8000-000000000087', draft), { code: '42501' });
  await db.exec('rollback to savepoint cancellation_denied');
  assert.equal((await drafts()).drafts[0].commercial_state, 'draft');
}, true));

const fxYesterday = new Date(Date.now() - 2 * 86_400_000).toISOString();
const fxPreviousDay = new Date(Date.now() - 86_400_000).toISOString();
const fxTomorrow = new Date(Date.now() + 86_400_000).toISOString();
const recordFx = async (key, code, amount, rate, effectiveAt = fxYesterday, source = 'Fuente de prueba') =>
  (await authRequest({}, 'select public.record_fx_conversion($1, $2, $3, $4, $5, $6) as conversion',
    [key, code, amount, rate, effectiveAt, source]))[0].conversion;
const fxHistory = async () => (await authRequest({},
  "select public.fx_conversion_history(null, 0) as history"))[0].history;
const fxCurrencies = async () => (await authRequest({},
  'select public.fx_currency_list() as result'))[0].result;
const createFxCurrency = async (key, code, name, reference) => (await authRequest({},
  'select public.create_fx_currency($1, $2, $3, $4) as result', [key, code, name, reference]))[0].result;

test('Propietario agrega moneda aprobada una sola vez y habilita su conversión con auditoría', () => fixture(async () => {
  await grantCatalogRole('owner');
  const key = '00000000-0000-4000-8000-0000000000c1';
  const created = await createFxCurrency(key, 'EUR', 'Euro', 'DEC-EMP-42');
  assert.deepEqual(created, { code: 'EUR', name: 'Euro', active: true });
  assert.deepEqual(await createFxCurrency(key, 'EUR', 'Euro', 'DEC-EMP-42'), created);
  assert.equal((await fxCurrencies()).currencies.some(({ code }) => code === 'EUR'), true);
  const conversion = await recordFx('00000000-0000-4000-8000-0000000000c2', 'EUR', '10', '4500');
  assert.equal(conversion.cop_amount, '45000');
  const { rows: [audit] } = await db.query("select action, after_redacted->>'approval_reference' as reference from sec.audit_event where action = 'create_fx_currency'");
  assert.deepEqual(audit, { action: 'create_fx_currency', reference: 'DEC-EMP-42' });
}, true));

test('moneda inválida, duplicada o alta desde Contabilidad no modifica el catálogo', () => fixture(async () => {
  await grantCatalogRole('owner');
  for (const [code, name, reference] of [['EURO', 'Euro', 'DEC-42'], ['USD', 'Dólar', 'DEC-42'], ['EUR', '', 'DEC-42'], ['JPY', 'Yen', '']]) {
    await db.exec('savepoint invalid_currency');
    await assert.rejects(createFxCurrency(crypto.randomUUID(), code, name, reference), { code: '22023' });
    await db.exec('rollback to savepoint invalid_currency');
  }
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('accounting');
  assert.equal((await fxCurrencies()).can_configure, false);
  await db.exec('savepoint currency_denied');
  await assert.rejects(createFxCurrency('00000000-0000-4000-8000-0000000000c3', 'EUR', 'Euro', 'DEC-42'), { code: '42501' });
  await db.exec('rollback to savepoint currency_denied');
  assert.equal((await fxCurrencies()).currencies.some(({ code }) => code === 'EUR'), false);
}, true));

test('conversiones conservan moneda, fuente, tasa y resultado exactos al cambiar la tasa después', () => fixture(async () => {
  await grantCatalogRole('accounting');
  const firstKey = '00000000-0000-4000-8000-000000000091';
  const first = await recordFx(firstKey, 'USD', '100', '4000');
  assert.equal(first.cop_amount, '400000');
  assert.deepEqual(await recordFx(firstKey, 'USD', '100', '4000'), first);
  const second = await recordFx('00000000-0000-4000-8000-000000000092', 'USD', '100', '4200',
    fxPreviousDay, 'Fuente posterior');
  assert.equal(second.cop_amount, '420000');
  const history = await fxHistory();
  assert.equal(history.can_record, true);
  assert.equal(history.conversions.length, 2);
  assert.deepEqual(history.conversions.map(({ cop_per_unit, cop_amount }) => [cop_per_unit, cop_amount]),
    [['4200', '420000'], ['4000', '400000']]);
  const { rows: [rate] } = await db.query('select cop_per_unit::text, source from core.fx_rate where operation_id = (select id from core.operation where kind = \'record_fx_conversion\' and idempotency_key = $1)', [firstKey]);
  assert.deepEqual(rate, { cop_per_unit: '4000.0000000000', source: 'Fuente de prueba' });
  const { rows: [{ action, entity_kind }] } = await db.query("select action, entity_kind from sec.audit_event where action = 'record_fx_conversion'");
  assert.deepEqual([action, entity_kind], ['record_fx_conversion', 'core.fx_rate']);
}, true));

test('tasas inválidas y fuentes sin referencia no se guardan; COP solo usa tasa uno', () => fixture(async () => {
  await grantCatalogRole('accounting');
  const invalidInputs = [
    ['USD', '-1', '4000', fxYesterday, 'Fuente válida'],
    ['USD', '100', '0', fxYesterday, 'Fuente válida'],
    ['USD', '100', '4000', fxTomorrow, 'Fuente válida'],
    ['USD', '100', '4000', fxYesterday, ''],
    ['EUR', '100', '4000', fxYesterday, 'Fuente válida'],
    ['COP', '100', '2', fxYesterday, 'Fuente válida'],
  ];
  for (let index = 0; index < invalidInputs.length; index++) {
    await db.exec('savepoint fx_invalid');
    await assert.rejects(recordFx(
      '00000000-0000-4000-8000-00000000009' + (3 + index), ...invalidInputs[index],
    ), { code: '22023' });
    await db.exec('rollback to savepoint fx_invalid');
  }
  const cop = await recordFx('00000000-0000-4000-8000-000000000099', 'COP', '100', '1',
    fxYesterday, 'Moneda base COP');
  assert.equal(cop.cop_amount, '100');
  assert.equal((await fxHistory()).conversions.length, 1);
}, true));

test('solo Propietario y Contabilidad consultan o registran conversiones', () => fixture(async () => {
  await grantCatalogRole('owner');
  assert.equal((await fxHistory()).can_record, true);
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('inventory');
  await db.exec('savepoint fx_read_denied');
  await assert.rejects(fxHistory(), { code: '42501' });
  await db.exec('rollback to savepoint fx_read_denied');
  await db.exec('savepoint fx_write_denied');
  await assert.rejects(recordFx('00000000-0000-4000-8000-00000000009a', 'USD', '100', '4000'), { code: '42501' });
  await db.exec('rollback to savepoint fx_write_denied');
  assert.equal((await db.query('select count(*)::integer as total from core.fx_rate')).rows[0].total, 0);
}, true));

test('la tasa histórica se fija al borrador y solo cambia su estimado COP', () => fixture(async () => {
  const fixtureIds = await offerFixture('USD');
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '2.35' }]);
  const draft = await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '50' }]);
  const rate = await recordFx('00000000-0000-4000-8000-0000000000a1', 'USD', '100', '4000');
  assert.equal((await drafts()).drafts[0].cop_estimate, null);
  const { rows: [beforeLink] } = await db.query('select commercial_state, version, financial_state, logistic_state from buy.purchase_order where id = $1', [draft.id]);
  assert.deepEqual(beforeLink, { commercial_state: 'draft', version: 1, financial_state: 'uncommitted', logistic_state: 'not_received' });
  const operationKey = '00000000-0000-4000-8000-0000000000a2';
  const linked = await linkDraftFx(operationKey, draft, 1, rate.id);
  assert.equal(linked.version, 2);
  assert.deepEqual(await linkDraftFx(operationKey, draft, 1, rate.id), linked);
  const listed = (await drafts()).drafts[0];
  assert.equal(listed.estimate, '117.5');
  assert.equal(listed.cop_estimate, '470000');
  assert.equal(listed.fx_rate_id, rate.id);
  assert.equal(listed.cop_per_unit, '4000');
  assert.deepEqual((await stock(fixtureIds.sku)).balances, []);
  const { rows: [event] } = await db.query(`select action, before_redacted->>'fx_rate_id' as before_rate,
    after_redacted->>'fx_rate_id' as after_rate from sec.audit_event where action = 'set_purchase_draft_fx'`);
  assert.deepEqual(event, { action: 'set_purchase_draft_fx', before_rate: null, after_rate: rate.id });
  await db.exec('savepoint stale_fx');
  await assert.rejects(linkDraftFx('00000000-0000-4000-8000-0000000000a3', draft, 1, rate.id), { code: '40001' });
  await db.exec('rollback to savepoint stale_fx');
}, true));

test('rechaza una tasa de otra moneda y Contabilidad no puede fijarla al borrador', () => fixture(async () => {
  const fixtureIds = await offerFixture('USD');
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '2.35' }]);
  const draft = await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '10' }]);
  const copRate = await recordFx('00000000-0000-4000-8000-0000000000a4', 'COP', '100', '1');
  await db.exec('savepoint mismatch_fx');
  await assert.rejects(linkDraftFx('00000000-0000-4000-8000-0000000000a5', draft, 1, copRate.id), { code: '22023' });
  await db.exec('rollback to savepoint mismatch_fx');
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('accounting');
  assert.equal((await fxHistory()).can_record, true);
  await db.exec('savepoint accounting_cannot_link');
  await assert.rejects(linkDraftFx('00000000-0000-4000-8000-0000000000a6', draft, 1, null), { code: '42501' });
  await db.exec('rollback to savepoint accounting_cannot_link');
  assert.equal((await drafts()).drafts[0].fx_rate_id, null);
}, true));

test('DAP sin lugar queda marcado incompleto y conserva sus cambios auditados', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '1200' }]);
  const draft = await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '10' }]);
  const firstKey = '00000000-0000-4000-8000-0000000000b1';
  const first = await updateDraftTerms(firstKey, draft, 1, 'DAP', '2020');
  assert.equal(first.incomplete, true);
  assert.equal(first.version, 2);
  assert.deepEqual(await updateDraftTerms(firstKey, draft, 1, 'DAP', '2020'), first);
  assert.equal((await drafts()).drafts[0].named_place, null);
  const second = await updateDraftTerms('00000000-0000-4000-8000-0000000000b2', draft, 2,
    'DAP', '2020', 'Bogotá, Colombia');
  assert.equal(second.incomplete, false);
  const listed = (await drafts()).drafts[0];
  assert.equal(listed.named_place, 'Bogotá, Colombia');
  assert.equal(listed.incoterm, 'DAP');
  assert.deepEqual((await stock(fixtureIds.sku)).balances, []);
  const { rows: [{ total }] } = await db.query("select count(*)::integer as total from sec.audit_event where action = 'update_purchase_draft_terms' and entity_id = $1", [draft.id]);
  assert.equal(total, 2);
  await db.exec('savepoint stale_terms');
  await assert.rejects(updateDraftTerms('00000000-0000-4000-8000-0000000000b3', draft, 1, 'DAP', '2020'), { code: '40001' });
  await db.exec('rollback to savepoint stale_terms');
}, true));

test('Incoterm sin versión, código no habilitado y rol sin permiso no modifican el borrador', () => fixture(async () => {
  const fixtureIds = await offerFixture();
  const offer = await saveOffer(offerKey, fixtureIds, [{ minimum: '10', price: '1200' }]);
  const draft = await makeDraft(draftKey, [{ offer_id: offer.id, quantity: '10' }]);
  for (const [code, version, place] of [['DAP', null, null], ['CIF', '2020', null]]) {
    await db.exec('savepoint invalid_terms');
    await assert.rejects(updateDraftTerms(crypto.randomUUID(), draft, 1, code, version, place), { code: '22023' });
    await db.exec('rollback to savepoint invalid_terms');
  }
  await db.exec('delete from sec.user_role; delete from sec.session;');
  await grantCatalogRole('accounting');
  assert.equal((await drafts()).can_edit_terms, false);
  await db.exec('savepoint terms_denied');
  await assert.rejects(updateDraftTerms('00000000-0000-4000-8000-0000000000b4', draft, 1, 'DAP', '2020'), { code: '42501' });
  await db.exec('rollback to savepoint terms_denied');
  assert.equal((await drafts()).drafts[0].incoterm, null);
}, true));
