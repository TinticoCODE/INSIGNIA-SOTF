import { useEffect, useState } from 'react';
import { AuthError, request } from './auth';

const indicators = [
  ['products', 'Productos activos', 'Catálogo'],
  ['variants', 'Variantes activas', 'Catálogo'],
  ['customers', 'Clientes activos', 'Directorio de clientes'],
  ['suppliers', 'Proveedores activos', 'Directorio de proveedores'],
] as const;
type Metric = typeof indicators[number][0];
type Snapshot = { as_of: string; metrics: Partial<Record<Metric, string>> };

const number = new Intl.NumberFormat('es-CO');
const date = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota',
});

export function Overview({ token }: { token: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let disposed = false;
    setError('');
    setLoading(true);
    request<Snapshot>('/rest/v1/rpc/operational_overview', {}, token)
      .then((result) => { if (!disposed) setSnapshot(result); })
      .catch((cause) => {
        if (disposed) return;
        setSnapshot(null);
        setError(cause instanceof AuthError && cause.status === 403
          ? 'Tu sesión no tiene acceso al resumen operativo.'
          : 'No se pudo consultar el resumen operativo.');
      })
      .finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; };
  }, [revision, token]);

  if (loading) return <p role="status">Cargando indicadores…</p>;
  if (error) return <div className="overview">
    <p role="alert" className="error">{error}</p>
    <button type="button" className="secondary" onClick={() => setRevision(revision + 1)}>Reintentar</button>
  </div>;
  if (!snapshot) return null;
  const visible = indicators.filter(([key]) => snapshot.metrics[key] !== undefined);
  if (!visible.length) return null;

  return <section className="overview" aria-labelledby="overview-heading">
    <h2 id="overview-heading">Resumen operativo</h2>
    <p className="subtitle">Corte <time dateTime={snapshot.as_of}>{date.format(new Date(snapshot.as_of))}</time>, hora de Colombia.</p>
    <dl className="overview-grid">{visible.map(([key, label, source]) => <div className="session-card" key={key}>
      <dt>{label}</dt>
      <dd>{number.format(BigInt(snapshot.metrics[key]!))}</dd>
      <small>{source}</small>
    </div>)}</dl>
  </section>;
}
