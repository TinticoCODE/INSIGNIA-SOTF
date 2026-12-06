import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';

export type DraftLine = { offer_id: string; quantity: string; supplier: string; sku: string };
type Draft = { id: string; number: string; version: number; commercial_state: 'draft' | 'cancelled'; supplier: string; currency: string; estimate: string | null;
  fx_rate_id: string | null; cop_per_unit: string | null; cop_estimate: string | null;
  incoterm: string | null; incoterm_version: string | null; named_place: string | null; expected_at: string | null;
  lines: { sku: string; quantity: string }[] };
type FxRateOption = { id: string; currency: string; cop_per_unit: string; effective_at: string; source: string };
type DraftList = { drafts: Draft[]; has_more: boolean; can_create: boolean; can_cancel: boolean;
  can_set_rate?: boolean; can_edit_terms?: boolean; fx_rates?: FxRateOption[] };
const date = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short', timeZone: 'America/Bogota',
});

export function PurchaseDrafts({ token, lines, remove, clear }: {
  token: string;
  lines: DraftLine[];
  remove: (id: string) => void;
  clear: (saved: DraftLine[]) => void;
}) {
  const [data, setData] = useState<DraftList | null>(null);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [editingTerms, setEditingTerms] = useState<string | null>(null);
  const [savingTerms, setSavingTerms] = useState<string | null>(null);
  const [rateSelections, setRateSelections] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const operation = useRef<{ key: string; fingerprint: string } | null>(null);
  const cancellation = useRef<{ draftId: string; version: number; key: string } | null>(null);
  const rateAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const termsAttempt = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    let disposed = false;
    request<DraftList>('/rest/v1/rpc/purchase_draft_list', { page_offset: page * 25 }, token)
      .then((result) => { if (!disposed) setData(result); })
      .catch(() => { if (!disposed) { setData(null); setError('No se pudieron consultar los borradores.'); } });
    return () => { disposed = true; };
  }, [token, page, revision]);

  async function save() {
    if (saving || !lines.length || !data?.can_create) return;
    const requested = lines.map(({ offer_id, quantity }) => ({ offer_id, quantity }));
    const fingerprint = JSON.stringify(requested);
    const attempt = operation.current?.fingerprint === fingerprint
      ? operation.current : { key: crypto.randomUUID(), fingerprint };
    operation.current = attempt;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const draft = await request<{ number: string }>('/rest/v1/rpc/create_purchase_draft', {
        operation_key: attempt.key, requested_lines: requested,
      }, token);
      operation.current = null;
      clear(lines);
      setPage(0);
      setRevision((value) => value + 1);
      setNotice('Guardaste el borrador ' + draft.number + '.');
    } catch (cause) {
      if (cause instanceof AuthError && [400, 409].includes(cause.status)) {
        setError('Revisa vigencia, cantidad y disponibilidad. Las ofertas deben ser del mismo proveedor y moneda, con un SKU distinto por partida.');
      } else {
        setError('No se pudo confirmar el guardado del borrador. Reintenta con las mismas partidas.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function cancel(draft: Draft) {
    if (!data?.can_cancel || draft.commercial_state !== 'draft' || cancelling) return;
    if (!window.confirm('¿Cancelar el borrador ' + draft.number + '? Se conservará en el historial.')) return;
    const previous = cancellation.current;
    const attempt = previous?.draftId === draft.id && previous.version === draft.version
      ? previous : { draftId: draft.id, version: draft.version, key: crypto.randomUUID() };
    cancellation.current = attempt;
    setCancelling(draft.id);
    setError('');
    setNotice('');
    try {
      await request('/rest/v1/rpc/cancel_purchase_draft', {
        operation_key: attempt.key, purchase_id: draft.id, expected_version: draft.version,
      }, token);
      cancellation.current = null;
      setRevision((value) => value + 1);
      setNotice('Cancelaste el borrador ' + draft.number + '. Su historial se conserva.');
    } catch (cause) {
      setError(cause instanceof AuthError && [400, 409].includes(cause.status)
        ? 'El borrador cambió. Actualiza la lista antes de volver a intentarlo.'
        : 'No se pudo confirmar la cancelación. Actualiza la lista y revisa el estado.');
      setRevision((value) => value + 1);
    } finally {
      setCancelling(null);
    }
  }

  async function setRate(draft: Draft) {
    const selected = rateSelections[draft.id] ?? draft.fx_rate_id ?? '';
    if (!data?.can_set_rate || !selected || draft.commercial_state !== 'draft' || linking) return;
    const payload = { purchase_id: draft.id, expected_version: draft.version, selected_fx_rate_id: selected };
    const fingerprint = JSON.stringify(payload);
    const operation = rateAttempt.current?.fingerprint === fingerprint
      ? rateAttempt.current : { fingerprint, key: crypto.randomUUID() };
    rateAttempt.current = operation;
    setLinking(draft.id);
    setError('');
    setNotice('');
    try {
      await request('/rest/v1/rpc/set_purchase_draft_fx', {
        operation_key: operation.key, ...payload,
      }, token);
      rateAttempt.current = null;
      setRateSelections((current) => { const next = { ...current }; delete next[draft.id]; return next; });
      setRevision((value) => value + 1);
      setNotice(`Tasa asociada a ${draft.number}; el valor en COP es un estimado y no registra un costo.`);
    } catch (cause) {
      setError(cause instanceof AuthError && [400, 409].includes(cause.status)
        ? 'Revisa que la tasa corresponda a la moneda del borrador y actualiza la lista.'
        : 'No se pudo asociar la tasa. Actualiza la lista y revisa el estado.');
      setRevision((value) => value + 1);
    } finally {
      setLinking(null);
    }
  }

  async function saveTerms(event: FormEvent<HTMLFormElement>, draft: Draft) {
    event.preventDefault();
    if (!data?.can_edit_terms || savingTerms || draft.commercial_state !== 'draft') return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const incoterm = String(form.get('incoterm') ?? '').trim() || null;
    const expected = String(form.get('expected_at') ?? '').trim();
    const payload = {
      purchase_id: draft.id,
      expected_version: draft.version,
      incoterm_code: incoterm,
      incoterm_version: incoterm ? String(form.get('incoterm_version') ?? '').trim() || null : null,
      named_place: incoterm ? String(form.get('named_place') ?? '').trim() || null : null,
      expected_at: expected ? expected + 'T12:00:00-05:00' : null,
    };
    const fingerprint = JSON.stringify(payload);
    const operation = termsAttempt.current?.fingerprint === fingerprint
      ? termsAttempt.current : { fingerprint, key: crypto.randomUUID() };
    termsAttempt.current = operation;
    setSavingTerms(draft.id);
    setError('');
    setNotice('');
    try {
      const result = await request<{ incomplete: boolean }>('/rest/v1/rpc/update_purchase_draft_terms', {
        operation_key: operation.key, ...payload,
      }, token);
      termsAttempt.current = null;
      setEditingTerms(null);
      setRevision((value) => value + 1);
      setNotice(result.incomplete
        ? `Guardaste los datos de ${draft.number}. Falta el lugar nombrado para DAP.`
        : `Guardaste los datos de entrega de ${draft.number}.`);
    } catch (cause) {
      setError(cause instanceof AuthError && [400, 409].includes(cause.status)
        ? 'Revisa el Incoterm y su versión; actualiza el borrador si cambió.'
        : 'No se pudieron guardar los datos de entrega. Actualiza la lista y revisa el estado.');
      setRevision((value) => value + 1);
    } finally {
      setSavingTerms(null);
    }
  }

  return <section className="catalog" aria-labelledby="drafts-heading">
    <h2 id="drafts-heading">Borradores de compra</h2>
    {notice && <p role="status" className="healthy">{notice}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {lines.length > 0 && data?.can_create && <div className="catalog-form">
      <h3>Partidas seleccionadas</h3>
      <ul className="draft-lines">{lines.map((line) => <li key={line.offer_id}>
        <span>{line.sku} · {line.supplier} · {line.quantity} unidades</span>
        <button className="secondary" disabled={saving} onClick={() => remove(line.offer_id)} aria-label={'Quitar ' + line.sku}>Quitar</button>
      </li>)}</ul>
      <button className="primary" disabled={saving} onClick={save}>{saving ? 'Guardando…' : 'Guardar borrador'}</button>
    </div>}
    {data ? <>
      {data.drafts.length ? <ul className="product-list">{data.drafts.map((draft) => <li key={draft.id}>
        <div><h3>{draft.number} · {draft.supplier}</h3>
          <p>{draft.commercial_state === 'cancelled' ? 'Cancelado' : 'Borrador'} · Sin compromiso financiero · No recibido</p>
          {draft.incoterm && <p>Incoterm {draft.incoterm} · versión {draft.incoterm_version} · lugar {draft.named_place ?? 'N/D'}</p>}
          {draft.incoterm === 'DAP' && !draft.named_place && <p className="warning">Dato incompleto: DAP sin lugar nombrado.</p>}
          {draft.expected_at && <p>Entrega prevista {date.format(new Date(draft.expected_at))}</p>}
          <ul>{draft.lines.map((line) => <li key={line.sku}>{line.sku} · {line.quantity} unidades</li>)}</ul>
          {draft.estimate !== null && draft.currency !== 'COP' && draft.cop_estimate === null &&
            <p>Estimado en COP: N/D · No hay una tasa histórica asociada.</p>}
        </div>
        <div className="catalog-actions">
          {draft.estimate !== null && <span>Subtotal estimado {draft.currency} {draft.estimate}</span>}
          {typeof draft.cop_estimate === 'string' && <span>Estimado en COP {draft.cop_estimate} · tasa {draft.cop_per_unit}</span>}
          {data.can_set_rate && draft.commercial_state === 'draft' && draft.currency !== 'COP' &&
            <label>Tasa histórica COP/{draft.currency}<select
              value={rateSelections[draft.id] ?? draft.fx_rate_id ?? ''}
              onChange={(event) => setRateSelections((current) => ({ ...current, [draft.id]: event.target.value }))}>
              <option value="" disabled>Selecciona la tasa</option>
              {(data.fx_rates ?? []).filter((rate) => rate.currency === draft.currency).map((rate) =>
                <option key={rate.id} value={rate.id}>{rate.cop_per_unit} · {date.format(new Date(rate.effective_at))} · {rate.source}</option>)}
              {draft.fx_rate_id && !(data.fx_rates ?? []).some((rate) => rate.id === draft.fx_rate_id) &&
                <option value={draft.fx_rate_id}>{draft.cop_per_unit} · tasa asociada</option>}
            </select></label>}
          {data.can_set_rate && draft.commercial_state === 'draft' && draft.currency !== 'COP' &&
            <button className="secondary" disabled={linking !== null
              || !(rateSelections[draft.id] ?? draft.fx_rate_id)
              || (rateSelections[draft.id] ?? draft.fx_rate_id) === draft.fx_rate_id}
              onClick={() => void setRate(draft)}>{linking === draft.id ? 'Asociando…' : 'Asociar tasa'}</button>}
          {data.can_edit_terms && draft.commercial_state === 'draft' && <button className="secondary"
            disabled={savingTerms !== null} onClick={() => setEditingTerms(editingTerms === draft.id ? null : draft.id)}>
            {editingTerms === draft.id ? 'Cerrar datos de entrega' : 'Editar datos de entrega'}
          </button>}
          {data.can_cancel && draft.commercial_state === 'draft' && <button className="secondary"
            disabled={cancelling !== null} onClick={() => void cancel(draft)}>
            {cancelling === draft.id ? 'Cancelando…' : 'Cancelar borrador'}
          </button>}
        </div>
        {editingTerms === draft.id && data.can_edit_terms && <form className="catalog-form" onSubmit={(event) => void saveTerms(event, draft)}>
          <h3>Datos declarados de entrega</h3>
          <p className="notice">Estos datos no determinan obligaciones ni confirman la compra.</p>
          <label>Incoterm<select name="incoterm" defaultValue={draft.incoterm ?? ''}>
            <option value="">Sin Incoterm</option><option value="EXW">EXW</option><option value="FOB">FOB</option>
            <option value="DAP">DAP</option><option value="DDP">DDP</option>
          </select></label>
          <label>Versión declarada<input name="incoterm_version" maxLength={20} defaultValue={draft.incoterm_version ?? ''} /></label>
          <label>Lugar nombrado (opcional)<input name="named_place" maxLength={160} defaultValue={draft.named_place ?? ''} /></label>
          <label>Entrega prevista (opcional)<input name="expected_at" type="date"
            defaultValue={draft.expected_at?.slice(0, 10) ?? ''} /></label>
          <div className="catalog-actions">
            <button className="primary" disabled={savingTerms !== null}>{savingTerms === draft.id ? 'Guardando…' : 'Guardar datos'}</button>
            <button className="secondary" type="button" disabled={savingTerms !== null} onClick={() => setEditingTerms(null)}>Cancelar edición</button>
          </div>
        </form>}
      </li>)}</ul> : <p className="notice">Aún no hay borradores de compra.</p>}
      {(page > 0 || data.has_more) && <div className="catalog-actions">
        <button className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button className="secondary" disabled={!data.has_more} onClick={() => setPage(page + 1)}>Siguiente</button>
      </div>}
    </> : error
      ? <button className="secondary" onClick={() => { setError(''); setRevision((value) => value + 1); }}>Reintentar</button>
      : <p role="status">Cargando borradores…</p>}
  </section>;
}
