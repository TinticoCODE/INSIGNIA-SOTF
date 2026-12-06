import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';

type Minimum = {
  id: string; code: string; product: string; unit: string;
  minimum_available: number; available: string; reserved: string; quarantine: string;
  version: number; alert: boolean;
};
type Response = { items: Minimum[]; can_configure: boolean };

export function Minimums({ token }: { token: string }) {
  const [data, setData] = useState<Response | null>(null);
  const [revision, setRevision] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const attempts = useRef(new Map<string, { key: string; fingerprint: string }>());

  useEffect(() => {
    let disposed = false;
    request<Response>('/rest/v1/rpc/inventory_minimums', {}, token)
      .then((result) => { if (!disposed) setData(result); })
      .catch((cause) => {
        if (disposed) return;
        setData(null);
        setError(cause instanceof AuthError && [401, 403].includes(cause.status)
          ? 'Tu sesión no tiene permiso para consultar mínimos de inventario.'
          : 'No se pudieron consultar los mínimos de inventario.');
      });
    return () => { disposed = true; };
  }, [token, revision]);

  async function save(event: FormEvent<HTMLFormElement>, item: Minimum) {
    event.preventDefault();
    if (saving || !data?.can_configure) return;
    const input = { sku_id: item.id, minimum_available: Number(values[item.id] ?? item.minimum_available), expected_version: item.version };
    if (!Number.isSafeInteger(input.minimum_available) || input.minimum_available < 0) {
      setError('El mínimo debe ser un número entero igual o mayor que cero.');
      return;
    }
    const fingerprint = JSON.stringify(input);
    const previous = attempts.current.get(item.id);
    const attempt = previous?.fingerprint === fingerprint ? previous : { key: crypto.randomUUID(), fingerprint };
    attempts.current.set(item.id, attempt);
    setSaving(item.id);
    setError('');
    setNotice('');
    try {
      await request('/rest/v1/rpc/set_inventory_minimum', { operation_key: attempt.key, ...input }, token);
      attempts.current.delete(item.id);
      setValues((current) => { const next = { ...current }; delete next[item.id]; return next; });
      setNotice(`Mínimo de ${item.code} actualizado.`);
      setRevision((number) => number + 1);
    } catch (cause) {
      setError(cause instanceof AuthError && cause.status === 409
        ? 'El mínimo cambió en otra sesión. Actualiza la lista antes de volver a guardar.'
        : 'No se pudo guardar el mínimo. Reintenta sin cambiar los datos.');
    } finally {
      setSaving(null);
    }
  }

  return <section className="catalog" aria-labelledby="minimums-title">
    <h1 id="minimums-title" tabIndex={-1}>Disponibilidad y mínimos</h1>
    <p className="notice">Disponible excluye unidades reservadas y en cuarentena. La alerta se activa cuando disponible es igual o inferior al mínimo; no crea compras ni compromete presupuesto.</p>
    {notice && <p className="healthy" role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {data ? data.items.length ? <ul className="product-list">{data.items.map((item) => <li key={item.id}>
      <div>
        <h2>{item.code} · {item.product}</h2>
        <p>Disponible {item.available} {item.unit} · Reservado {item.reserved} · En cuarentena {item.quarantine}</p>
        <p className={item.alert ? 'warning' : 'healthy'} role="status">
          {item.alert ? `Alerta de mínimo: ${item.available} disponibles; mínimo ${item.minimum_available}.` : `Sin alerta: ${item.available} disponibles; mínimo ${item.minimum_available}.`}
        </p>
      </div>
      {data.can_configure && <form className="catalog-actions" onSubmit={(event) => void save(event, item)}>
        <label>Mínimo disponible<input aria-label={`Mínimo para ${item.code}`} type="number" min="0" max="1000000000"
          value={values[item.id] ?? item.minimum_available}
          onChange={(event) => setValues((current) => ({ ...current, [item.id]: event.target.value }))} /></label>
        <button className="secondary" disabled={saving !== null || Number(values[item.id] ?? item.minimum_available) === item.minimum_available}>
          {saving === item.id ? 'Guardando…' : 'Guardar mínimo'}
        </button>
      </form>}
    </li>)}</ul> : <p className="notice">No hay variantes activas en el catálogo.</p> : <p role="status">Cargando mínimos…</p>}
  </section>;
}
