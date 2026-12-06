type Kind = 'merchandise' | 'supply';
type Directory = 'customer' | 'supplier';
type Category = { id: string; name: string; kind: Kind };
type Variant = { id: string; code: string; unit: string; color: string | null; material: string | null };
type Product = { id: string; name: string; description: string | null; categoryId: string; variants: Variant[] };
type Person = { id: string; name: string; party_type: string; country_code: string; contact: { phone: string | null; email: string | null }; currency: string | null };
type Lot = { id: string; sku: string; code: string; balance: bigint };
type Move = { id: string; sku: string; lot: string; quantity: string; from_state: 'available' | null; to_state: 'available' | null; occurred_at: string };

export class DemoError extends Error {
  constructor(readonly status: number) {
    super('Solicitud de demostración inválida.');
  }
}

const categories: Category[] = [
  { id: 'demo-merchandise', name: 'Artículos personalizados', kind: 'merchandise' },
  { id: 'demo-supply', name: 'Empaques', kind: 'supply' },
];
const products: Product[] = [{
  id: 'demo-product', name: 'Vaso térmico de muestra', description: 'Ficha sintética para explorar el catálogo.',
  categoryId: 'demo-merchandise',
  variants: [{ id: 'demo-sku', code: 'DEMO-VASO', color: 'Negro', material: 'Acero', unit: 'unidad' }],
}];
const directories: Record<Directory, Person[]> = { customer: [], supplier: [] };
const lots: Lot[] = [];
const moves: Move[] = [];
const operations = new Map<string, { fingerprint: string; result: object }>();

function record(command: string, input: Record<string, unknown>, apply: () => object) {
  const key = command + ':' + required(input.operation_key);
  const fingerprint = JSON.stringify(input);
  const prior = operations.get(key);
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw new DemoError(409);
    return prior.result;
  }
  const result = apply();
  operations.set(key, { fingerprint, result });
  return result;
}

function required(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw new DemoError(400);
  return value.trim();
}

function optional(value: unknown) {
  return typeof value === 'string' ? value.trim() || null : null;
}

function findCategory(id: unknown) {
  const category = categories.find((item) => item.id === id);
  if (!category) throw new DemoError(400);
  return category;
}

function page<T>(items: T[], input: Record<string, unknown>) {
  const offset = typeof input.page_offset === 'number' && input.page_offset > 0 ? input.page_offset : 0;
  return { selected: items.slice(offset, offset + 25), has_more: items.length > offset + 25 };
}

const matches = (value: string, query: string) => value.toLocaleLowerCase('es-CO').includes(query);

function directoryKind(value: unknown): Directory {
  if (value === 'customer' || value === 'supplier') return value;
  throw new DemoError(400);
}

export function demoRequest(path: string, input: Record<string, unknown>) {
  const command = path.replace('/rest/v1/rpc/', '');
  const query = optional(input.search_text)?.toLocaleLowerCase('es-CO') ?? '';

  switch (command) {
    case 'operational_overview':
      return {
        as_of: new Date().toISOString(),
        metrics: {
          products: String(products.length),
          variants: String(products.reduce((sum, item) => sum + item.variants.length, 0)),
          customers: String(directories.customer.length),
          suppliers: String(directories.supplier.length),
        },
      };
    case 'inventory_catalog': {
      const matching = products.map(({ categoryId, ...product }) => {
        const { name, kind } = findCategory(categoryId);
        return { ...product, category: name, kind };
      }).filter((product) => matches(product.name + ' ' + product.category, query)
        || product.variants.some(({ code }) => matches(code, query)));
      const result = page(matching.sort((a, b) => a.name.localeCompare(b.name, 'es-CO')), input);
      return { categories, products: result.selected, has_more: result.has_more,
        can_create_category: true, can_create_product: true, can_create_sku: true };
    }
    case 'create_inventory_category':
      return record(command, input, () => {
        const name = required(input.category_name);
        const kind = input.category_kind;
        if (kind !== 'merchandise' && kind !== 'supply') throw new DemoError(400);
        if (categories.some((category) => category.kind === kind && category.name.toLowerCase() === name.toLowerCase())) {
          throw new DemoError(409);
        }
        const category: Category = { id: crypto.randomUUID(), name, kind };
        categories.push(category);
        return category;
      });
    case 'create_inventory_product':
      return record(command, input, () => {
        const product = { id: crypto.randomUUID(), name: required(input.product_name),
          description: optional(input.product_description), categoryId: findCategory(input.category_id).id, variants: [] };
        products.push(product);
        return { id: product.id, name: product.name };
      });
    case 'create_inventory_sku':
      return record(command, input, () => {
        const product = products.find((item) => item.id === input.product_id);
        const code = required(input.sku_code).toUpperCase();
        if (!product) throw new DemoError(400);
        if (products.some((item) => item.variants.some((variant) => variant.code === code))) throw new DemoError(409);
        const variant = { id: crypto.randomUUID(), code, unit: required(input.sku_unit),
          color: optional(input.sku_color), material: optional(input.sku_material) };
        product.variants.push(variant);
        return { id: variant.id, code };
      });
    case 'inventory_stock': {
      const balances = lots.filter((lot) => lot.sku === input.sku_id && lot.balance > 0n)
        .map((lot) => ({ id: lot.id, code: lot.code, quantity: lot.balance.toString(), state: 'available' }));
      const result = page(moves.filter((move) => move.sku === input.sku_id), input);
      return { balances, moves: result.selected, has_more: result.has_more, can_open: true, can_issue: true };
    }
    case 'record_inventory_stock':
      return record(command, input, () => {
        const sku = required(input.sku_id);
        const quantity = required(input.quantity_text);
        const opening = input.movement_kind === 'opening';
        if (!products.some((product) => product.variants.some(({ id }) => id === sku))
            || !/^[1-9][0-9]{0,11}$/.test(quantity)
            || (!opening && input.movement_kind !== 'issue')) throw new DemoError(400);
        const amount = BigInt(quantity);
        let lot: Lot;
        if (opening) {
          const code = required(input.lot_code).toUpperCase();
          if (!/^(0|[1-9][0-9]{0,15})$/.test(required(input.unit_cost_cop))) throw new DemoError(400);
          if (lots.some((item) => item.code === code)) throw new DemoError(409);
          lot = { id: crypto.randomUUID(), sku, code, balance: amount };
          lots.push(lot);
        } else {
          const existing = lots.find((item) => item.id === input.lot_id && item.sku === sku);
          if (!existing || existing.balance < amount) throw new DemoError(400);
          existing.balance -= amount;
          lot = existing;
        }
        const move: Move = { id: crypto.randomUUID(), sku, lot: lot.code, quantity,
          from_state: opening ? null : 'available', to_state: opening ? 'available' : null,
          occurred_at: new Date().toISOString() };
        moves.unshift(move);
        return { id: move.id, lot_id: lot.id, quantity };
      });
    case 'party_directory': {
      const kind = directoryKind(input.directory_kind);
      const result = page(directories[kind].filter((entry) => matches(entry.name, query))
        .sort((a, b) => a.name.localeCompare(b.name, 'es-CO')), input);
      return { entries: result.selected, has_more: result.has_more, can_create: true };
    }
    case 'create_directory_party':
      return record(command, input, () => {
        const kind = directoryKind(input.directory_kind);
        const name = required(input.party_name);
        const country = required(input.country_code).toUpperCase();
        const partyType = required(input.party_type);
        if (!/^[A-Z]{2}$/.test(country) || !['person', 'company'].includes(partyType)) throw new DemoError(400);
        const phone = optional(input.phone);
        const email = optional(input.email)?.toLowerCase() ?? null;
        const currency = kind === 'supplier' ? required(input.currency_code) : null;
        const normalizedPhone = phone?.replace(/\D/g, '');
        if (directories[kind].some((entry) => entry.name.toLowerCase() === name.toLowerCase()
          && entry.country_code === country && (
            (normalizedPhone && entry.contact.phone?.replace(/\D/g, '') === normalizedPhone)
            || (email && entry.contact.email === email)
          ))) throw new DemoError(409);
        const id = crypto.randomUUID();
        directories[kind].push({ id, name, party_type: partyType, country_code: country,
          contact: { phone, email }, currency });
        return { id };
      });
    default:
      throw new DemoError(404);
  }
}
