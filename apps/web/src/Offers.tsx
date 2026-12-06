import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';
import { PurchaseDrafts } from './PurchaseDrafts';
import type { DraftLine } from './PurchaseDrafts';
import { FxConversions } from './FxConversions';

const labels = {
  eligible: 'Vigente', unverified: 'Vigencia sin confirmar', expired: 'Vencida',
  inactive: 'Inactiva', below_moq: 'Cantidad menor al mínimo', insufficient: 'Disponibilidad insuficiente',
};
type Offer = { id: string; supplier: string; sku: string; currency: string; quoted_at: string; valid_until: string | null;
  moq: string; available_qty: string | null; lead_days: number | null; unit_price: string | null; status: keyof typeof labels };
type Catalog = { offers: Offer[]; has_more: boolean; show_cost: boolean; can_create: boolean;
  suppliers: { id: string; name: string; currency: string }[]; skus: { id: string; name: string; code: string }[] };
const date = new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeZone: 'America/Bogota' });

export function Offers({ token }: { token: string }) {
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [filter, setFilter] = useState({ search: '', quantity: '10', page: 0 });
  const [search, setSearch] = useState('');
  const [quantity, setQuantity] = useState('10');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [extraTiers, setExtraTiers] = useState<number[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const nextTier = useRef(1);
  const attempt = useRef<{ key: string; fingerprint: string } | null>(null);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    request<Catalog>('/rest/v1/rpc/purchase_offer_catalog', {
      search_text: filter.search, quantity_text: filter.quantity, page_offset: filter.page * 25,
    }, token).then((result) => {
      if (!cancelled) setCatalog(result);
    }).catch((cause) => {
      if (cancelled) return;
      setCatalog(null);
      setError(cause instanceof AuthError && [401, 403].includes(cause.status)
        ? 'Tu sesión no tiene acceso a las ofertas.' : 'No se pudieron consultar las ofertas.');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filter, revision, token]);

  function closeForm() {
    setEditing(false);
    setExtraTiers([]);
    attempt.current = null;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const minimum = String(form.get('minimum'));
    const tiers = [{ minimum, price: String(form.get('price')) }, ...extraTiers.map((id) => ({
      minimum: String(form.get('minimum-' + id)), price: String(form.get('price-' + id)),
    }))];
    const lead = form.get('lead');
    const input = {
      supplier_id: form.get('supplier'), sku_id: form.get('sku'), moq_text: minimum, tiers,
      valid_through: form.get('validity') || null, available_text: form.get('availability') || null,
      lead_days: lead ? Number(lead) : null,
    };
    const fingerprint = JSON.stringify(input);
    const operation = attempt.current?.fingerprint === fingerprint ? attempt.current : { key: crypto.randomUUID(), fingerprint };
    attempt.current = operation;
    setPending(true);
    setError('');
    try {
      await request('/rest/v1/rpc/create_purchase_offer', { operation_key: operation.key, ...input }, token);
      closeForm();
      setNotice('Oferta guardada en el historial.');
      setFilter((current) => ({ ...current, page: 0 }));
    } catch (cause) {
      if (cause instanceof AuthError && cause.status === 400) {
        setError('Revisa la vigencia, las cantidades y los precios. Usa cantidades distintas en cada escala y pesos enteros para COP.');
      } else if (cause instanceof AuthError && [401, 403].includes(cause.status)) {
        setError('Tu sesión no puede registrar precios de compra.');
      } else {
        setError('No se pudo confirmar la oferta. Reintenta con los mismos datos.');
      }
    } finally {
      setPending(false);
    }
  }

  return <section className="catalog" aria-labelledby="offers-heading">
    <div className="catalog-heading">
      <h1 id="offers-heading" ref={heading} tabIndex={-1}>Ofertas de compra</h1>
      {catalog?.can_create && !editing && <button className="primary" disabled={!catalog.suppliers.length || !catalog.skus.length}
        onClick={() => { setNotice(''); setEditing(true); }}>Nueva oferta</button>}
    </div>
    {catalog?.show_cost && <FxConversions token={token} />}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="healthy" role="status">{notice}</p>}
    {catalog?.can_create && (!catalog.suppliers.length || !catalog.skus.length) &&
      <p className="notice">Registra un proveedor y una variante antes de crear una oferta.</p>}
    {editing && catalog && <form className="catalog-form" onSubmit={save}>
      <h2>Nueva oferta</h2>
      <label>Proveedor<select name="supplier" defaultValue="" required>
        <option value="" disabled>Selecciona un proveedor</option>
        {catalog.suppliers.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}
      </select></label>
      <label>Variante<select name="sku" defaultValue="" required>
        <option value="" disabled>Selecciona un SKU</option>
        {catalog.skus.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
      </select></label>
      <label>Cantidad mínima<input name="minimum" inputMode="numeric" pattern="[1-9][0-9]{0,11}" required /></label>
      <label>Precio unitario para la cantidad mínima<input name="price" inputMode="decimal" maxLength={25} required /></label>
      {extraTiers.map((id, index) => <fieldset key={id} className="offer-tier">
        <legend>Escala adicional {index + 1}</legend>
        <label>Desde cantidad<input name={'minimum-' + id} inputMode="numeric" pattern="[1-9][0-9]{0,11}" required /></label>
        <label>Precio unitario<input name={'price-' + id} inputMode="decimal" maxLength={25} required /></label>
        <button type="button" className="secondary" onClick={() => setExtraTiers((items) => items.filter((item) => item !== id))}>Quitar escala</button>
      </fieldset>)}
      <button type="button" className="secondary" disabled={extraTiers.length >= 19} onClick={() => {
        const id = nextTier.current++;
        setExtraTiers((items) => [...items, id]);
      }}>Agregar escala</button>
      <label>Vigente hasta (opcional)<input name="validity" type="date" /></label>
      <label>Cantidad disponible (opcional)<input name="availability" inputMode="numeric" pattern="[0-9]{1,12}" /></label>
      <label>Días de entrega (opcional)<input name="lead" type="number" min="0" max="3650" /></label>
      <div className="catalog-actions">
        <button className="primary" disabled={pending}>{pending ? 'Guardando…' : 'Guardar oferta'}</button>
        <button className="secondary" type="button" disabled={pending} onClick={closeForm}>Cancelar</button>
      </div>
    </form>}
    {catalog && <form className="catalog-search" onSubmit={(event) => {
      event.preventDefault();
      setFilter({ search: search.trim(), quantity, page: 0 });
    }}>
      <label>Proveedor o SKU<input type="search" value={search} maxLength={160} onChange={(event) => setSearch(event.target.value)} /></label>
      <label>Cantidad a consultar<input value={quantity} inputMode="numeric" pattern="[1-9][0-9]{0,11}" required onChange={(event) => setQuantity(event.target.value)} /></label>
      <button className="secondary">Consultar</button>
    </form>}
    {loading ? <p role="status">Cargando ofertas…</p> : catalog ? <>
      {catalog.offers.length ? <ul className="product-list">{catalog.offers.map((offer) => <li key={offer.id}>
        <div>
          <h2>{offer.supplier} · {offer.sku}</h2>
          <p>Mínimo {offer.moq} · Disponible {offer.available_qty ?? 'N/D'} · Entrega {offer.lead_days === null ? 'N/D' : offer.lead_days + ' días'}</p>
          <span>{labels[offer.status]}{offer.valid_until && ' hasta ' + date.format(new Date(Date.parse(offer.valid_until) - 1))}</span>
        </div>
        <div className="catalog-actions">
          {catalog.show_cost && <strong>{offer.unit_price === null ? 'Precio N/D' : offer.currency + ' ' + offer.unit_price}</strong>}
          {catalog.can_create && offer.status === 'eligible' && offer.unit_price !== null && <button className="secondary"
            disabled={draftLines.length >= 50 && !draftLines.some((line) => line.offer_id === offer.id)}
            onClick={() => setDraftLines((current) => [
              ...current.filter((line) => line.offer_id !== offer.id),
              { offer_id: offer.id, quantity: filter.quantity, sku: offer.sku, supplier: offer.supplier },
            ])}>Añadir {filter.quantity} al borrador</button>}
        </div>
      </li>)}</ul> : <p className="notice">No hay ofertas para esta consulta.</p>}
      {(filter.page > 0 || catalog.has_more) && <div className="catalog-actions">
        <button className="secondary" disabled={!filter.page} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Anterior</button>
        <span>Página {filter.page + 1}</span>
        <button className="secondary" disabled={!catalog.has_more} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Siguiente</button>
      </div>}
    </> : <button className="secondary" onClick={() => setRevision((value) => value + 1)}>Reintentar</button>}
    {catalog && <PurchaseDrafts token={token} lines={draftLines}
      remove={(id) => setDraftLines((current) => current.filter((line) => line.offer_id !== id))}
      clear={(saved) => setDraftLines((current) => current.filter((line) =>
        !saved.some((item) => item.offer_id === line.offer_id && item.quantity === line.quantity)))} />}
  </section>;
}
