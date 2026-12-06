import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';

type Conversion = {
  id: string;
  currency: string;
  cop_per_unit: string;
  effective_at: string;
  source: string;
  foreign_amount: string;
  cop_amount: string;
};
type CurrencyOption = { code: string; name: string };
type History = { conversions: Conversion[]; has_more: boolean; can_record: boolean; currencies: CurrencyOption[]; can_configure: boolean };
type Recorded = Omit<Conversion, 'created_at'>;

const date = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota',
});
function bogotaDateTime() {
  return new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

export function FxConversions({ token }: { token: string }) {
  const [history, setHistory] = useState<History | null>(null);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(0);
  const [currency, setCurrency] = useState('USD');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const attempt = useRef<{ key: string; fingerprint: string } | null>(null);
  const currencyAttempt = useRef<{ key: string; fingerprint: string } | null>(null);

  useEffect(() => {
    let disposed = false;
    Promise.all([
      request<History>('/rest/v1/rpc/fx_conversion_history', { currency_code: null, page_offset: page * 25 }, token),
      request<{ currencies: CurrencyOption[]; can_configure: boolean }>('/rest/v1/rpc/fx_currency_list', {}, token),
    ])
      .then(([result, currencyList]) => {
        if (!disposed) setHistory({ ...result, currencies: currencyList.currencies, can_configure: currencyList.can_configure });
      })
      .catch(() => { if (!disposed) { setHistory(null); setError('No se pudo consultar el historial de conversiones.'); } });
    return () => { disposed = true; };
  }, [token, page, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !history?.can_record) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const code = currency;
    const rate = code === 'COP' ? '1' : String(form.get('cop_per_unit')).trim();
    const input = {
      currency_code: code,
      foreign_amount_text: String(form.get('foreign_amount')).trim(),
      cop_per_unit_text: rate,
      effective_at: String(form.get('effective_at')) + ':00-05:00',
      source: code === 'COP' ? 'Moneda base COP' : String(form.get('source')).trim(),
    };
    const fingerprint = JSON.stringify(input);
    const operation = attempt.current?.fingerprint === fingerprint
      ? attempt.current : { key: crypto.randomUUID(), fingerprint };
    attempt.current = operation;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await request<Recorded>('/rest/v1/rpc/record_fx_conversion', {
        operation_key: operation.key, ...input,
      }, token);
      attempt.current = null;
      setPage(0);
      setRevision((value) => value + 1);
      setNotice(`${result.foreign_amount} ${result.currency} × ${result.cop_per_unit} = ${result.cop_amount} COP. Conversión histórica registrada.`);
      formElement.reset();
      setCurrency(history?.currencies.some(({ code }) => code === 'USD') ? 'USD' : history?.currencies[0]?.code ?? 'COP');
    } catch (cause) {
      setError(cause instanceof AuthError && cause.status === 400
        ? 'Revisa que importe y tasa sean positivos, que la fecha no sea futura y que incluyas la fuente.'
        : 'No se pudo confirmar el registro. Reintenta con los mismos datos.');
    } finally {
      setSaving(false);
    }
  }

  async function addCurrency(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !history?.can_configure) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const input = {
      currency_code: String(form.get('currency_code')).trim().toUpperCase(),
      currency_name: String(form.get('currency_name')).trim(),
      approval_reference: String(form.get('approval_reference')).trim(),
    };
    const fingerprint = JSON.stringify(input);
    const operation = currencyAttempt.current?.fingerprint === fingerprint
      ? currencyAttempt.current : { key: crypto.randomUUID(), fingerprint };
    currencyAttempt.current = operation;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await request('/rest/v1/rpc/create_fx_currency', { operation_key: operation.key, ...input }, token);
      currencyAttempt.current = null;
      setPage(0);
      setRevision((value) => value + 1);
      setNotice(`Moneda ${input.currency_code} registrada con referencia de aprobación.`);
      formElement.reset();
    } catch (cause) {
      setError(cause instanceof AuthError && cause.status === 400
        ? 'Usa un código de tres letras, un nombre y una referencia de aprobación. Los códigos COP, USD y CNY ya están registrados.'
        : 'No se pudo registrar la moneda. Revisa si el código ya existe y reintenta con los mismos datos.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="catalog" aria-labelledby="fx-heading">
    <h2 id="fx-heading">Conversiones históricas a COP</h2>
    <p className="notice">La tasa y la fuente las ingresas tú; Insignia no consulta ni verifica servicios externos. Cada conversión queda en el historial y no modifica compras, saldos ni contabilidad.</p>
    {notice && <p className="healthy" role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {history?.can_record && <form className="catalog-form" onSubmit={save}>
      <h3>Registrar conversión</h3>
      <label>Moneda<select value={currency} onChange={(event) => setCurrency(event.target.value)}>
        {history.currencies.map((item) => <option key={item.code} value={item.code}>{item.code} · {item.name}</option>)}
      </select></label>
      <label>Importe en la moneda original<input name="foreign_amount" inputMode="decimal"
        pattern="(0|[1-9][0-9]{0,15})([.][0-9]{1,8})?" maxLength={25} required /></label>
      {currency === 'COP' ? <p className="notice">COP es la moneda base; la tasa fija es 1.</p> :
        <label>Tasa COP por unidad de moneda<input name="cop_per_unit" inputMode="decimal"
          pattern="(0|[1-9][0-9]{0,13})([.][0-9]{1,10})?" maxLength={25} required /></label>}
      <label>Fecha efectiva (hora Colombia)<input name="effective_at" type="datetime-local"
        defaultValue={bogotaDateTime()} required /></label>
      {currency !== 'COP' && <label>Fuente de la tasa<input name="source" minLength={3} maxLength={240}
        placeholder="Ej.: TRM consultada y referencia de soporte" required /></label>}
      <button className="primary" disabled={saving}>{saving ? 'Registrando…' : 'Registrar conversión'}</button>
    </form>}
    {history?.can_configure && <form className="catalog-form" onSubmit={(event) => void addCurrency(event)}>
      <h3>Agregar moneda aprobada</h3>
      <p className="notice">El Propietario registra códigos y monedas aprobados por la empresa. Se conserva la referencia; Insignia no valida códigos ISO ni consulta cotizaciones externas.</p>
      <label>Código de tres letras<input name="currency_code" pattern="[A-Za-z]{3}" maxLength={3} required /></label>
      <label>Nombre de la moneda<input name="currency_name" minLength={2} maxLength={80} required /></label>
      <label>Referencia de aprobación<input name="approval_reference" minLength={3} maxLength={240}
        placeholder="Documento o decisión aprobada" required /></label>
      <button className="secondary" disabled={saving}>{saving ? 'Guardando…' : 'Agregar moneda'}</button>
    </form>}
    {history ? <>
      {history.conversions.length ? <ul className="product-list">{history.conversions.map((item) => <li key={item.id}>
        <div><h3>{item.foreign_amount} {item.currency} → {item.cop_amount} COP</h3>
          <p>{item.cop_per_unit} COP por {item.currency} · {date.format(new Date(item.effective_at))}</p>
          <span>{item.source}</span>
        </div>
      </li>)}</ul> : <p className="notice">Todavía no hay conversiones registradas.</p>}
      {(page > 0 || history.has_more) && <div className="catalog-actions">
        <button className="secondary" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button className="secondary" disabled={!history.has_more} onClick={() => setPage((value) => value + 1)}>Siguiente</button>
      </div>}
    </> : <p role="status">Cargando historial…</p>}
  </section>;
}
