type Kind = 'merchandise' | 'supply';
type Directory = 'customer' | 'supplier';
type Category = { id: string; name: string; kind: Kind };
type Variant = { id: string; code: string; unit: string; color: string | null; material: string | null };
type Product = { id: string; name: string; description: string | null; categoryId: string; variants: Variant[] };
type Person = { id: string; name: string; party_type: string; country_code: string; contact: { phone: string | null; email: string | null }; currency: string | null };
type DemoOffer = { id: string; supplierId: string; skuId: string; quotedAt: string; expiry: string | null;
  minimum: string; available: string | null; leadDays: number | null; tiers: { minimum: string; price: string }[] };
type Draft = { id: string; number: string; version: number; commercial_state: 'draft' | 'cancelled'; supplier: string; currency: string; estimate: string;
  fx_rate_id: string | null; incoterm: string | null; incoterm_version: string | null; named_place: string | null;
  expected_at: string | null; lines: { sku: string; quantity: string }[] };
type DemoConversion = { id: string; currency: string; cop_per_unit: string; effective_at: string; source: string;
  foreign_amount: string; cop_amount: string };
type Lot = { id: string; sku: string; code: string; balance: bigint };
type Move = { id: string; sku: string; lot: string; event_key: 'opening' | 'issue' | 'consume'; quantity: string;
  from_state: 'available' | null; to_state: 'available' | null; occurred_at: string };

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
const directories: Record<Directory, Person[]> = {
  customer: [],
  supplier: [{ id: 'demo-supplier', name: 'Proveedor de muestra', party_type: 'company',
    country_code: 'CO', contact: { email: null, phone: null }, currency: 'COP' }],
};
const offers: DemoOffer[] = [];
const drafts: Draft[] = [];
const conversions: DemoConversion[] = [];
const currencies = [
  { code: 'COP', name: 'Peso colombiano' },
  { code: 'CNY', name: 'Yuan chino' },
  { code: 'USD', name: 'Dólar estadounidense' },
];
const supplierCategories: { id: string; name: string }[] = [];
const supplierCategoryAssignments = new Map<string, { ids: string[]; version: number }>();
const skuSupplierLinks = new Map<string, { ids: string[]; version: number }>();
const skuMinimums = new Map<string, { minimum: number; version: number }>();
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

function scaledDecimal(text: string, places: number) {
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole + fraction.padEnd(places, '0'));
}

function formatScaled(value: bigint, places: number) {
  const base = 10n ** BigInt(places);
  const whole = (value / base).toString();
  const fraction = (value % base).toString().padStart(places, '0').replace(/0+$/, '');
  return fraction ? whole + '.' + fraction : whole;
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
        return { ...product, category: name, kind, variants: product.variants.map((variant) => ({
          ...variant,
          supplier_ids: skuSupplierLinks.get(variant.id)?.ids ?? [],
          supplier_version: skuSupplierLinks.get(variant.id)?.version ?? 0,
        })) };
      }).filter((product) => matches(product.name + ' ' + product.category, query)
        || product.variants.some(({ code }) => matches(code, query)));
      const result = page(matching.sort((a, b) => a.name.localeCompare(b.name, 'es-CO')), input);
      return { categories, products: result.selected, has_more: result.has_more,
        can_create_category: true, can_create_product: true, can_create_sku: true,
        can_manage_suppliers: true,
        supplier_options: directories.supplier.filter((supplier) => supplier.currency).map(({ id, name }) => ({ id, name })) };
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
    case 'set_inventory_sku_suppliers':
      return record(command, input, () => {
        const skuId = required(input.sku_id);
        const requested = input.supplier_ids;
        const current = skuSupplierLinks.get(skuId) ?? { ids: [], version: 0 };
        if (!Array.isArray(requested) || requested.length > 100
          || requested.some((id) => typeof id !== 'string' || !directories.supplier.some((supplier) => supplier.id === id && supplier.currency))
          || new Set(requested).size !== requested.length) throw new DemoError(400);
        if (input.expected_version !== current.version) throw new DemoError(409);
        const variant = products.flatMap((product) => product.variants).find((item) => item.id === skuId);
        if (!variant) throw new DemoError(400);
        const result = { sku_id: skuId, supplier_ids: [...requested].sort(), version: current.version + 1 };
        skuSupplierLinks.set(skuId, { ids: result.supplier_ids, version: result.version });
        return result;
      });
    case 'inventory_stock': {
      const balances = lots.filter((lot) => lot.sku === input.sku_id && lot.balance > 0n)
        .map((lot) => ({ id: lot.id, code: lot.code, quantity: lot.balance.toString(), state: 'available' }));
      const result = page(moves.filter((move) => move.sku === input.sku_id), input);
      return { balances, moves: result.selected, has_more: result.has_more, can_open: true, can_issue: true, can_consume: true };
    }
    case 'inventory_minimums': {
      const items = products.flatMap((product) => product.variants.map((sku) => {
        const policy = skuMinimums.get(sku.id) ?? { minimum: 5, version: 0 };
        const available = lots.filter((lot) => lot.sku === sku.id).reduce((sum, lot) => sum + lot.balance, 0n);
        return { id: sku.id, code: sku.code, product: product.name, unit: sku.unit,
          minimum_available: policy.minimum, available: available.toString(), reserved: '0', quarantine: '0',
          version: policy.version, alert: available <= BigInt(policy.minimum) };
      })).sort((a, b) => a.code.localeCompare(b.code, 'es-CO'));
      return { items, can_configure: true };
    }
    case 'set_inventory_minimum':
      return record(command, input, () => {
        const sku = required(input.sku_id);
        const minimum = input.minimum_available;
        const current = skuMinimums.get(sku) ?? { minimum: 5, version: 0 };
        if (!products.some((product) => product.variants.some((variant) => variant.id === sku))
          || typeof minimum !== 'number' || !Number.isSafeInteger(minimum) || minimum < 0 || minimum > 1_000_000_000
          || input.expected_version !== current.version) throw new DemoError(409);
        const updated = { minimum, version: current.version + 1 };
        skuMinimums.set(sku, updated);
        return { sku_id: sku, minimum_available: minimum, version: updated.version };
      });
    case 'record_inventory_stock':
      return record(command, input, () => {
        const sku = required(input.sku_id);
        const quantity = required(input.quantity_text);
        const opening = input.movement_kind === 'opening';
        const skuProduct = products.find((product) => product.variants.some(({ id }) => id === sku));
        const isSupply = skuProduct ? findCategory(skuProduct.categoryId).kind === 'supply' : false;
        if (!skuProduct
            || !/^[1-9][0-9]{0,11}$/.test(quantity)
            || (!opening && input.movement_kind !== 'issue')
            || (input.movement_kind === 'issue' && isSupply)) throw new DemoError(400);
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
        const move: Move = { id: crypto.randomUUID(), sku, lot: lot.code, event_key: opening ? 'opening' : 'issue', quantity,
          from_state: opening ? null : 'available', to_state: opening ? 'available' : null,
          occurred_at: new Date().toISOString() };
        moves.unshift(move);
        return { id: move.id, lot_id: lot.id, quantity };
      });
    case 'consume_inventory_supply':
      return record(command, input, () => {
        const sku = required(input.sku_id);
        const quantity = required(input.quantity_text);
        const product = products.find((item) => item.variants.some((variant) => variant.id === sku));
        if (!product || findCategory(product.categoryId).kind !== 'supply' || !/^[1-9][0-9]{0,11}$/.test(quantity)) {
          throw new DemoError(400);
        }
        const lot = lots.find((item) => item.id === input.lot_id && item.sku === sku);
        const amount = BigInt(quantity);
        if (!lot || lot.balance < amount) throw new DemoError(400);
        lot.balance -= amount;
        const move: Move = { id: crypto.randomUUID(), sku, lot: lot.code, event_key: 'consume', quantity,
          from_state: 'available', to_state: null, occurred_at: new Date().toISOString() };
        moves.unshift(move);
        return { id: move.id, lot_id: lot.id, quantity, remaining: lot.balance.toString() };
      });
    case 'purchase_offer_catalog': {
      const amount = BigInt(required(input.quantity_text));
      const skus = products.flatMap((product) => product.variants.map((variant) => ({ id: variant.id, code: variant.code, name: product.name })));
      const suppliers = directories.supplier.map(({ id, name, currency }) => ({ id, name, currency }));
      const filtered = offers.flatMap((offer) => {
        const supplier = suppliers.find(({ id }) => id === offer.supplierId);
        const sku = skus.find(({ id }) => id === offer.skuId);
        if (!supplier || !sku || !matches(supplier.name + ' ' + sku.code, query)) return [];
        const status = !offer.expiry ? 'unverified' :
          Date.parse(offer.expiry) <= Date.now() ? 'expired' :
          amount < BigInt(offer.minimum) ? 'below_moq' :
          offer.available !== null && amount > BigInt(offer.available) ? 'insufficient' : 'eligible';
        const tier = [...offer.tiers].reverse().find(({ minimum }) => BigInt(minimum) <= amount);
        return [{ id: offer.id, supplier: supplier.name, sku: sku.code, currency: supplier.currency,
          quoted_at: offer.quotedAt, valid_until: offer.expiry, moq: offer.minimum, available_qty: offer.available,
          lead_days: offer.leadDays, unit_price: status === 'eligible' ? tier?.price ?? null : null, status }];
      });
      const result = page(filtered, input);
      return { offers: result.selected, has_more: result.has_more, suppliers, skus, can_create: true, show_cost: true };
    }
    case 'purchase_draft_list': {
      const result = page(drafts, input);
      return {
        drafts: result.selected.map((draft) => {
          const rate = draft.fx_rate_id ? conversions.find(({ id }) => id === draft.fx_rate_id) : undefined;
          const copPerUnit = rate?.cop_per_unit ?? (draft.currency === 'COP' ? '1' : null);
          return { ...draft, cop_per_unit: copPerUnit,
            cop_estimate: copPerUnit ? formatScaled(scaledDecimal(draft.estimate, 8) * scaledDecimal(copPerUnit, 10), 18) : null };
        }),
        has_more: result.has_more, can_create: true, can_cancel: true, can_set_rate: true, can_edit_terms: true,
        fx_rates: conversions.map(({ id, currency, cop_per_unit, effective_at, source }) =>
          ({ id, currency, cop_per_unit, effective_at, source })),
      };
    }
    case 'fx_conversion_history': {
      const result = page(conversions, input);
      return { conversions: result.selected, has_more: result.has_more, can_record: true };
    }
    case 'fx_currency_list':
      return { currencies: [...currencies], can_configure: true };
    case 'create_fx_currency':
      return record(command, input, () => {
        const code = required(input.currency_code).toUpperCase();
        const name = required(input.currency_name);
        const reference = required(input.approval_reference);
        if (!/^[A-Z]{3}$/.test(code) || ['COP', 'USD', 'CNY'].includes(code)
          || name.length < 2 || name.length > 80 || reference.length < 3 || reference.length > 240
          || currencies.some((item) => item.code === code)) throw new DemoError(400);
        const result = { code, name, active: true };
        currencies.push({ code, name });
        return result;
      });
    case 'record_fx_conversion':
      return record(command, input, () => {
        const currency = required(input.currency_code);
        const amount = required(input.foreign_amount_text);
        const rawRate = required(input.cop_per_unit_text);
        const rate = rawRate;
        const effectiveAt = required(input.effective_at);
        const source = required(input.source);
        if (!currencies.some((item) => item.code === currency)
          || !/^(0|[1-9][0-9]{0,15})([.][0-9]{1,8})?$/.test(amount)
          || !/^(0|[1-9][0-9]{0,13})([.][0-9]{1,10})?$/.test(rate)
          || !Number.isFinite(Date.parse(effectiveAt)) || Date.parse(effectiveAt) > Date.now()
          || BigInt(rate.replace('.', '')) <= 0n || BigInt(amount.replace('.', '')) <= 0n
          || (currency === 'COP' && rate !== '1') || source.length < 3 || source.length > 240) throw new DemoError(400);
        const id = crypto.randomUUID();
        const fxRate = scaledDecimal(rate, 10);
        const foreignAmount = scaledDecimal(amount, 8);
        const result = { id, currency, cop_per_unit: formatScaled(fxRate, 10), effective_at: effectiveAt,
          source, foreign_amount: formatScaled(foreignAmount, 8), cop_amount: formatScaled(fxRate * foreignAmount, 18) };
        conversions.unshift(result);
        return result;
      });
    case 'set_purchase_draft_fx':
      return record(command, input, () => {
        const draft = drafts.find(({ id }) => id === input.purchase_id);
        const rate = conversions.find(({ id }) => id === input.selected_fx_rate_id);
        if (!draft || draft.commercial_state !== 'draft' || draft.version !== input.expected_version
          || !rate || rate.currency !== draft.currency) throw new DemoError(400);
        draft.fx_rate_id = rate.id;
        draft.version++;
        return { id: draft.id, number: draft.number, fx_rate_id: rate.id, version: draft.version };
      });
    case 'update_purchase_draft_terms':
      return record(command, input, () => {
        const draft = drafts.find(({ id }) => id === input.purchase_id);
        const code = optional(input.incoterm_code)?.toUpperCase() ?? null;
        const version = optional(input.incoterm_version);
        const place = optional(input.named_place);
        const expectedAt = optional(input.expected_at);
        if (!draft || draft.commercial_state !== 'draft' || draft.version !== input.expected_version
          || (code !== null && !['EXW', 'FOB', 'DAP', 'DDP'].includes(code))
          || (code === null && (version !== null || place !== null))
          || (code !== null && version === null)
          || (expectedAt !== null && !Number.isFinite(Date.parse(expectedAt)))) throw new DemoError(400);
        draft.incoterm = code;
        draft.incoterm_version = version;
        draft.named_place = place;
        draft.expected_at = expectedAt;
        draft.version++;
        return { id: draft.id, number: draft.number, version: draft.version,
          incoterm: code, incoterm_version: version, named_place: place, expected_at: expectedAt,
          incomplete: code === 'DAP' && place === null };
      });
    case 'create_purchase_draft':
      return record(command, input, () => {
        const requested = input.requested_lines;
        if (!Array.isArray(requested) || !requested.length || requested.length > 50) throw new DemoError(400);
        const skus = products.flatMap((product) => product.variants);
        let draftSupplier: Person | undefined;
        let total = 0n;
        const lines = requested.map((line: { offer_id: unknown; quantity: unknown }) => {
          const quantity = required(line.quantity);
          const offer = offers.find((item) => item.id === line.offer_id);
          if (!offer?.expiry || Date.parse(offer.expiry) <= Date.now() || !/^[1-9][0-9]{0,11}$/.test(quantity)) throw new DemoError(400);
          const units = BigInt(quantity);
          const sku = skus.find((item) => item.id === offer.skuId);
          const supplier = directories.supplier.find((item) => item.id === offer.supplierId);
          if (!sku || !supplier?.currency || (draftSupplier && draftSupplier.id !== supplier.id)
              || units < BigInt(offer.minimum) || (offer.available !== null && units > BigInt(offer.available))) throw new DemoError(400);
          const tier = [...offer.tiers].reverse().find(({ minimum }) => BigInt(minimum) <= units);
          if (!tier) throw new DemoError(400);
          draftSupplier = supplier;
          const [whole, fraction = ''] = tier.price.split('.');
          total += units * BigInt(whole + fraction.padEnd(8, '0'));
          return { sku: sku.code, quantity };
        });
        if (!draftSupplier?.currency || new Set(lines.map(({ sku }) => sku)).size !== lines.length) throw new DemoError(400);
        const estimate = (total / 100_000_000n).toString();
        const decimals = (total % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '');
        const id = crypto.randomUUID();
        const number = 'BC-DEMO-' + (drafts.length + 1);
        drafts.unshift({ id, number, version: 1, commercial_state: 'draft', supplier: draftSupplier.name, currency: draftSupplier.currency,
          fx_rate_id: null, incoterm: null, incoterm_version: null, named_place: null, expected_at: null,
          estimate: decimals ? estimate + '.' + decimals : estimate, lines });
        return { id, number };
      });
    case 'cancel_purchase_draft':
      return record(command, input, () => {
        const draft = drafts.find(({ id }) => id === input.purchase_id);
        if (!draft || draft.commercial_state !== 'draft' || draft.version !== input.expected_version) throw new DemoError(409);
        draft.commercial_state = 'cancelled';
        draft.version++;
        return { id: draft.id, number: draft.number, commercial_state: draft.commercial_state, version: draft.version };
      });
    case 'create_purchase_offer':
      return record(command, input, () => {
        const supplier = directories.supplier.find(({ id }) => id === input.supplier_id);
        const sku = products.flatMap((product) => product.variants).find(({ id }) => id === input.sku_id);
        const minimum = required(input.moq_text);
        const available = optional(input.available_text);
        const date = optional(input.valid_through);
        const leadDays = typeof input.lead_days === 'number' ? input.lead_days : null;
        const rawTiers = input.tiers;
        if (!supplier || !sku || !Array.isArray(rawTiers) || rawTiers.length < 1 || rawTiers.length > 20
          || !/^[1-9][0-9]{0,11}$/.test(minimum) || (available !== null && !/^(0|[1-9][0-9]{0,11})$/.test(available))
          || (leadDays !== null && (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 3650))) throw new DemoError(400);
        const tiers = rawTiers.map((item: { minimum: unknown; price: unknown }) => {
          const quantity = required(item.minimum);
          const price = required(item.price);
          if (!/^[1-9][0-9]{0,11}$/.test(quantity) || !/^(0|[1-9][0-9]{0,15})([.][0-9]{1,8})?$/.test(price)
            || (supplier.currency === 'COP' && /[.][0-9]*[1-9]/.test(price))) throw new DemoError(400);
          return { minimum: quantity, price };
        }).sort((a, b) => Number(a.minimum) - Number(b.minimum));
        if (tiers[0].minimum !== minimum || new Set(tiers.map((tier) => tier.minimum)).size !== tiers.length) throw new DemoError(400);
        const deadline = date ? Date.parse(date + 'T00:00:00-05:00') + 86_400_000 : null;
        if (deadline !== null && (!Number.isFinite(deadline) || deadline <= Date.now())) throw new DemoError(400);
        const id = crypto.randomUUID();
        offers.unshift({ id, supplierId: supplier.id, skuId: sku.id, quotedAt: new Date().toISOString(),
          expiry: deadline === null ? null : new Date(deadline).toISOString(), minimum, available, leadDays, tiers });
        return { id };
      });
    case 'party_directory': {
      const kind = directoryKind(input.directory_kind);
      const result = page(directories[kind].filter((entry) => matches(entry.name, query))
        .sort((a, b) => a.name.localeCompare(b.name, 'es-CO')), input);
      return { entries: result.selected.map((entry) => {
        const assignment = supplierCategoryAssignments.get(entry.id) ?? { ids: [], version: 0 };
        return { ...entry, category_version: assignment.version,
          categories: kind === 'supplier' ? supplierCategories.filter(({ id }) => assignment.ids.includes(id)) : [] };
      }), has_more: result.has_more, can_create: true,
        can_manage_categories: kind === 'supplier', can_assign_categories: kind === 'supplier' };
    }
    case 'supplier_category_list':
      return { categories: [...supplierCategories], can_manage: true };
    case 'supplier_currency_list':
      return { currencies: [...currencies] };
    case 'create_supplier_category':
      return record(command, input, () => {
        const name = required(input.category_name);
        if (name.length > 80 || supplierCategories.some((item) => item.name.toLocaleLowerCase('es-CO') === name.toLocaleLowerCase('es-CO'))) {
          throw new DemoError(409);
        }
        const category = { id: crypto.randomUUID(), name };
        supplierCategories.push(category);
        return category;
      });
    case 'set_supplier_categories':
      return record(command, input, () => {
        const supplier = directories.supplier.find(({ id }) => id === input.supplier_id);
        const ids = input.category_ids;
        if (!supplier) throw new DemoError(400);
        const current = supplierCategoryAssignments.get(supplier.id) ?? { ids: [], version: 0 };
        if (!Array.isArray(ids) || ids.length > 20 || new Set(ids).size !== ids.length
          || ids.some((id) => !supplierCategories.some((category) => category.id === id))
          || input.expected_version !== current.version) throw new DemoError(409);
        const updated = { ids: [...ids] as string[], version: current.version + 1 };
        supplierCategoryAssignments.set(supplier.id, updated);
        return { supplier_id: supplier.id, category_version: updated.version,
          categories: supplierCategories.filter(({ id }) => updated.ids.includes(id)) };
      });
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
        if (kind === 'supplier') supplierCategoryAssignments.set(id, { ids: [], version: 0 });
        return { id };
      });
    default:
      throw new DemoError(404);
  }
}
