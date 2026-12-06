import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';

type LotBalance = { id: string; code: string; state: keyof typeof states; quantity: string };
type Movement = { id: string; lot: string; event_key: 'opening' | 'issue' | 'consume'; to_state: string | null; from_state: string | null; quantity: string; occurred_at: string };
type Ledger = { balances: LotBalance[]; moves: Movement[]; has_more: boolean; can_open: boolean; can_issue: boolean; can_consume: boolean };
type MovementKind = 'opening' | 'issue' | 'consume';
const states = { available: 'Disponible', reserved: 'Reservado', quarantine: 'Cuarentena' };
const movementLabels = { opening: 'Entrada inicial', issue: 'Salida física', consume: 'Consumo de insumo' };
const colombiaDate = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota',
});

export function Stock({ token, sku, back }: { token: string; sku: { id: string; code: string; kind: 'merchandise' | 'supply' }; back: () => void }) {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState<MovementKind | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const available = ledger?.balances.filter((lot) => lot.state === 'available') ?? [];

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    let ignored = false;
    request<Ledger>('/rest/v1/rpc/inventory_stock', { sku_id: sku.id, page_offset: page * 25 }, token)
      .then((result) => { if (!ignored) setLedger(result); })
      .catch((cause) => {
        if (ignored) return;
        setLedger(null);
        setError(cause instanceof AuthError && [401, 403].includes(cause.status)
          ? 'Tu sesión no tiene acceso a existencias.'
          : 'No se pudo consultar el kardex.');
      });
    return () => { ignored = true; };
  }, [sku.id, page, revision, token]);

  function selectForm(kind: MovementKind | null) {
    pending.current = null;
    setForm(kind);
    setError('');
    setNotice('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || busy) return;
    const fields = new FormData(event.currentTarget);
    const input = {
      movement_kind: form,
      sku_id: sku.id,
      quantity_text: String(fields.get('quantity') ?? '').trim(),
      lot_id: form === 'issue' || form === 'consume' ? fields.get('lot') : null,
      lot_code: form === 'opening' ? fields.get('code') : null,
      unit_cost_cop: form === 'opening' ? fields.get('cost') : null,
    };
    const fingerprint = JSON.stringify(input);
    const operation = pending.current?.fingerprint === fingerprint
      ? pending.current
      : { fingerprint, key: crypto.randomUUID() };
    pending.current = operation;
    setBusy(true);
    setError('');
    try {
      if (form === 'consume') {
        await request('/rest/v1/rpc/consume_inventory_supply', {
          operation_key: operation.key, sku_id: input.sku_id, lot_id: input.lot_id, quantity_text: input.quantity_text,
        }, token);
      } else {
        await request('/rest/v1/rpc/record_inventory_stock', { operation_key: operation.key, ...input }, token);
      }
      selectForm(null);
      setNotice('Movimiento confirmado.');
      setPage(0);
      setRevision((value) => value + 1);
    } catch (cause) {
      if (cause instanceof AuthError && [401, 403].includes(cause.status)) {
        setError('Tu sesión no puede confirmar este movimiento.');
      } else if (cause instanceof AuthError && cause.status === 400) {
        setError('Revisa el lote, la cantidad y el saldo disponible.');
      } else if (cause instanceof AuthError && cause.status === 409) {
        setError('El lote ya existe o hay un conflicto con la operación.');
      } else {
        setError('El movimiento quedó sin confirmar. Reintenta con los mismos datos.');
      }
    } finally {
      setBusy(false);
    }
  }

  return <section className="catalog" aria-labelledby="stock-heading">
    <div className="catalog-heading">
      <div>
        <h1 id="stock-heading" tabIndex={-1} ref={heading}>Lotes y kardex</h1>
        <p className="subtitle">SKU {sku.code}</p>
      </div>
      <button className="secondary" disabled={busy} onClick={back}>Volver al catálogo</button>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="healthy">{notice}</p>}
    {ledger ? <>
      <div className="catalog-actions">
        {ledger.can_open && <button className="primary" disabled={busy} onClick={() => selectForm('opening')}>Registrar entrada inicial</button>}
        {sku.kind === 'merchandise' && ledger.can_issue && <button className="secondary" disabled={!available.length || busy} onClick={() => selectForm('issue')}>Registrar salida</button>}
        {sku.kind === 'supply' && ledger.can_consume && <button className="secondary" disabled={!available.length || busy} onClick={() => selectForm('consume')}>Registrar consumo</button>}
      </div>
      {form && <form className="catalog-form" onSubmit={save} key={form}>
        <h2>{form === 'opening' ? 'Entrada inicial' : form === 'consume' ? 'Consumo de insumo' : 'Salida física'}</h2>
        {form === 'opening' ? <>
          <label>Código del lote<input name="code" maxLength={80} required /></label>
          <label>Costo por unidad (COP)<input name="cost" inputMode="numeric" pattern="0|[1-9][0-9]{0,15}" required /></label>
        </> : <label>{form === 'consume' ? 'Lote de insumo' : 'Lote disponible'}<select name="lot" defaultValue="" required>
          <option value="" disabled>Selecciona un lote</option>
          {available.map((lot) => <option key={lot.id} value={lot.id}>{lot.code} · {lot.quantity} disponibles</option>)}
        </select></label>}
        <label>Cantidad<input name="quantity" inputMode="numeric" pattern="[1-9][0-9]{0,11}" required /></label>
        <div className="catalog-actions">
          <button className="primary" disabled={busy}>{busy ? 'Confirmando…' : 'Confirmar movimiento'}</button>
          <button className="secondary" type="button" disabled={busy} onClick={() => selectForm(null)}>Cancelar</button>
        </div>
      </form>}
      <h2>Saldo por lote</h2>
      {ledger.balances.length ? <ul className="product-list">
        {ledger.balances.map((lot) => <li key={lot.id + lot.state}><strong>{lot.code}</strong><span>{states[lot.state]} · {lot.quantity}</span></li>)}
      </ul> : <p className="notice">Sin existencias registradas.</p>}
      <h2>Movimientos</h2>
      {ledger.moves.length ? <ul className="product-list">
        {ledger.moves.map((movement) => <li key={movement.id}>
          <div><strong>{movementLabels[movement.event_key]}</strong><p>Lote {movement.lot} · {movement.quantity}</p></div>
          <time dateTime={movement.occurred_at}>{colombiaDate.format(new Date(movement.occurred_at))}</time>
        </li>)}
      </ul> : <p className="notice">Sin movimientos registrados.</p>}
      {(page > 0 || ledger.has_more) && <div className="catalog-actions">
        <button className="secondary" disabled={page === 0 || busy} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button className="secondary" disabled={!ledger.has_more || busy} onClick={() => setPage(page + 1)}>Siguiente</button>
      </div>}
    </> : error ? <button className="secondary" onClick={() => { setError(''); setRevision(revision + 1); }}>Reintentar</button>
      : <p role="status">Cargando kardex…</p>}
  </section>;
}
