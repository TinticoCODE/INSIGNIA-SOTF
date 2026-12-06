import { useEffect, useRef, useState } from 'react';
import { AuthError, request } from './auth';

export type DraftLine = { offer_id: string; quantity: string; supplier: string; sku: string };
type Draft = { id: string; number: string; version: number; commercial_state: 'draft' | 'cancelled'; supplier: string; currency: string; estimate: string | null;
  lines: { sku: string; quantity: string }[] };
type DraftList = { drafts: Draft[]; has_more: boolean; can_create: boolean; can_cancel: boolean };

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
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const operation = useRef<{ key: string; fingerprint: string } | null>(null);
  const cancellation = useRef<{ draftId: string; version: number; key: string } | null>(null);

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
          <ul>{draft.lines.map((line) => <li key={line.sku}>{line.sku} · {line.quantity} unidades</li>)}</ul>
        </div>
        <div className="catalog-actions">
          {draft.estimate !== null && <span>Subtotal estimado {draft.currency} {draft.estimate}</span>}
          {data.can_cancel && draft.commercial_state === 'draft' && <button className="secondary"
            disabled={cancelling !== null} onClick={() => void cancel(draft)}>
            {cancelling === draft.id ? 'Cancelando…' : 'Cancelar borrador'}
          </button>}
        </div>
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
