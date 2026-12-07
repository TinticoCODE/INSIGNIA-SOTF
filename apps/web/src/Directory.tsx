import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';

export type DirectoryKind = 'customer' | 'supplier';
type Contact = { phone?: string; email?: string };
type Category = { id: string; name: string };
type Currency = { code: string; name: string };
type Entry = { id: string; name: string; party_type: 'person' | 'company'; country_code: string; currency: string | null;
  contact: Contact | null; categories: Category[]; category_version: number };
type Result = { entries: Entry[]; has_more: boolean; can_create: boolean; can_manage_categories: boolean;
  can_assign_categories: boolean; categories: Category[]; currencies: Currency[] };

function whatsappHref(phone: string | undefined, countryCode: string) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  const international = phone.trim().startsWith('+') && /^[1-9][0-9]{7,14}$/.test(digits)
    ? digits
    : countryCode === 'CO' && /^3[0-9]{9}$/.test(digits)
      ? '57' + digits
      : countryCode === 'CO' && /^57[0-9]{10}$/.test(digits)
        ? digits
        : null;
  return international ? `https://wa.me/${international}` : null;
}

export function Directory({ token, kind }: { token: string; kind: DirectoryKind }) {
  const supplier = kind === 'supplier';
  const [data, setData] = useState<Result | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [supplierCountry, setSupplierCountry] = useState('CO');
  const [nitDuplicateWarning, setNitDuplicateWarning] = useState(false);
  const [nitDuplicateReviewed, setNitDuplicateReviewed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<Record<string, string[]>>({});
  const [categorySaving, setCategorySaving] = useState<string | null>(null);
  const categoryAttempts = useRef(new Map<string, { key: string; fingerprint: string }>());
  const attempt = useRef<{ key: string; fingerprint: string } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setError('');
    const directory = request<Result>('/rest/v1/rpc/party_directory',
      { directory_kind: kind, search_text: search, page_offset: page * 25 }, token);
    const categoryCatalog = supplier
      ? request<{ categories: Category[]; can_manage: boolean }>('/rest/v1/rpc/supplier_category_list', {}, token)
      : Promise.resolve({ categories: [], can_manage: false });
    const currencyCatalog = supplier
      ? request<{ currencies: Currency[] }>('/rest/v1/rpc/supplier_currency_list', {}, token)
      : Promise.resolve({ currencies: [] });
    Promise.all([directory, categoryCatalog, currencyCatalog])
      .then(([result, categories, currencies]) => {
        if (!disposed) setData({ ...result, categories: categories.categories, currencies: currencies.currencies,
          can_manage_categories: result.can_manage_categories && categories.can_manage });
      })
      .catch((cause) => {
        if (disposed) return;
        setData(null);
        setError(cause instanceof AuthError && [401, 403].includes(cause.status)
          ? 'Tu sesión no tiene acceso a este directorio.'
          : 'No se pudo cargar el directorio.');
      })
      .finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; };
  }, [kind, page, revision, search, token]);

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !data?.can_manage_categories) return;
    const name = categoryName.trim();
    const fingerprint = JSON.stringify({ name });
    const operation = attempt.current?.fingerprint === fingerprint ? attempt.current : { fingerprint, key: crypto.randomUUID() };
    attempt.current = operation;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await request('/rest/v1/rpc/create_supplier_category', { operation_key: operation.key, category_name: name }, token);
      attempt.current = null;
      setCategoryName('');
      setRevision((value) => value + 1);
      setNotice('Categoría de proveedor creada.');
    } catch (cause) {
      setError(cause instanceof AuthError && cause.status === 409
        ? 'Ya existe una categoría con ese nombre.' : 'No se pudo guardar la categoría. Revisa el nombre y vuelve a intentar.');
    } finally { setSaving(false); }
  }

  async function saveCategories(event: FormEvent<HTMLFormElement>, entry: Entry) {
    event.preventDefault();
    if (categorySaving || !data?.can_assign_categories) return;
    const ids = [...(selectedCategories[entry.id] ?? entry.categories.map(({ id }) => id))].sort();
    const input = { supplier_id: entry.id, category_ids: ids, expected_version: entry.category_version };
    const fingerprint = JSON.stringify(input);
    const previous = categoryAttempts.current.get(entry.id);
    const operation = previous?.fingerprint === fingerprint ? previous : { fingerprint, key: crypto.randomUUID() };
    categoryAttempts.current.set(entry.id, operation);
    setCategorySaving(entry.id);
    setError('');
    setNotice('');
    try {
      await request('/rest/v1/rpc/set_supplier_categories', { operation_key: operation.key, ...input }, token);
      categoryAttempts.current.delete(entry.id);
      setSelectedCategories((current) => { const next = { ...current }; delete next[entry.id]; return next; });
      setRevision((value) => value + 1);
      setNotice(`Categorías de ${entry.name} actualizadas.`);
    } catch (cause) {
      setError(cause instanceof AuthError && cause.status === 409
        ? 'Las categorías cambiaron en otra sesión. Actualiza el directorio antes de volver a guardar.'
        : 'No se pudieron asignar las categorías. Revisa tus permisos y reintenta.');
    } finally { setCategorySaving(null); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const input = {
      directory_kind: kind,
      party_type: fields.get('type'),
      party_name: String(fields.get('name') ?? '').trim(),
      country_code: String(fields.get('country') ?? '').trim().toUpperCase(),
      phone: String(fields.get('phone') ?? '').trim() || null,
      email: String(fields.get('email') ?? '').trim() || null,
      currency_code: supplier ? fields.get('currency') : null,
      nit_text: supplier ? String(fields.get('nit') ?? '').trim() || null : null,
    };
    const fingerprint = JSON.stringify(input);
    const operation = attempt.current?.fingerprint === fingerprint ? attempt.current : { fingerprint, key: crypto.randomUUID() };
    attempt.current = operation;
    setSaving(true);
    setError('');
    try {
      if (supplier) {
        await request('/rest/v1/rpc/create_supplier_with_nit', {
          operation_key: operation.key,
          party_type: input.party_type,
          party_name: input.party_name,
          country_code: input.country_code,
          phone: input.phone,
          email: input.email,
          currency_code: input.currency_code,
          nit_text: input.nit_text,
          duplicate_reviewed: nitDuplicateReviewed,
        }, token);
      } else {
        await request('/rest/v1/rpc/create_directory_party', {
          operation_key: operation.key,
          directory_kind: input.directory_kind,
          party_type: input.party_type,
          party_name: input.party_name,
          country_code: input.country_code,
          phone: input.phone,
          email: input.email,
          currency_code: input.currency_code,
        }, token);
      }
      attempt.current = null;
      setEditing(false);
      setNitDuplicateWarning(false);
      setNitDuplicateReviewed(false);
      setSearch('');
      setSearchInput('');
      setPage(0);
      setRevision((value) => value + 1);
      setNotice(supplier ? 'Proveedor guardado.' : 'Cliente guardado.');
    } catch (cause) {
      if (supplier && cause instanceof AuthError && cause.code === 'P1001') {
        setNitDuplicateWarning(true);
        setNitDuplicateReviewed(false);
        setError('Hay un proveedor registrado con ese NIT. Revísalo antes de continuar; no se fusionará ningún registro.');
      } else if (cause instanceof AuthError && cause.status === 409) {
        setError('Ya podría existir una ficha con ese nombre y contacto. Revisa el directorio antes de crear otra.');
      } else if (cause instanceof AuthError && cause.status === 400) {
        setError('Revisa el nombre, el país y los datos de contacto.');
      } else if (cause instanceof AuthError && [401, 403].includes(cause.status)) {
        setError('Tu sesión no tiene permiso para guardar esta ficha.');
      } else {
        setError('No se pudo confirmar el registro. Reintenta con los mismos datos.');
      }
    } finally {
      setSaving(false);
    }
  }

  return <section className="catalog" aria-labelledby="directory-title">
    <div className="catalog-heading">
      <h1 id="directory-title" ref={title} tabIndex={-1}>{supplier ? 'Proveedores' : 'Clientes'}</h1>
      {data?.can_create && !editing && <button className="primary" onClick={() => {
        setEditing(true);
        setSupplierCountry('CO');
        setNitDuplicateWarning(false);
        setNitDuplicateReviewed(false);
        setNotice('');
      }}>{supplier ? 'Nuevo proveedor' : 'Nuevo cliente'}</button>}
    </div>
    {notice && <p className="healthy" role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {supplier && data?.can_manage_categories && <form className="catalog-form" onSubmit={(event) => void createCategory(event)}>
      <h2>Categorías de proveedores</h2>
      <label>Nueva categoría<input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} maxLength={80} required /></label>
      <button className="secondary" disabled={saving}>{saving ? 'Guardando…' : 'Crear categoría'}</button>
    </form>}
    {editing && <form className="catalog-form" onSubmit={save}>
      <h2>{supplier ? 'Nuevo proveedor' : 'Nuevo cliente'}</h2>
      <label>Nombre<input name="name" maxLength={160} required autoFocus /></label>
      <label>Tipo<select name="type" defaultValue={supplier ? 'company' : 'person'}><option value="person">Persona</option><option value="company">Empresa</option></select></label>
      <label>Código de país<input name="country" value={supplierCountry} onChange={(event) => {
        const next = event.target.value.toUpperCase();
        setSupplierCountry(next);
        setNitDuplicateWarning(false);
        setNitDuplicateReviewed(false);
        attempt.current = null;
      }} pattern="[A-Za-z]{2}" maxLength={2} required /></label>
      <label>Teléfono (opcional)<input name="phone" type="tel" maxLength={32} /></label>
      <label>Correo electrónico (opcional)<input name="email" type="email" maxLength={254} /></label>
      {supplier && supplierCountry === 'CO' && <label>NIT (opcional)<input name="nit" inputMode="numeric"
        pattern="[0-9 .-]{5,24}" maxLength={24} aria-describedby="supplier-nit-help"
        onChange={() => { setNitDuplicateWarning(false); setNitDuplicateReviewed(false); attempt.current = null; }} />
        <span id="supplier-nit-help" className="field-help">Se normaliza para detectar coincidencias. No se verifica ante la DIAN.</span>
      </label>}
      {supplier && <label>Moneda<select name="currency">
        {data?.currencies.map((currency) => <option key={currency.code} value={currency.code}>{currency.code} · {currency.name}</option>)}
      </select></label>}
      {nitDuplicateWarning && <label className="notice"><input type="checkbox" checked={nitDuplicateReviewed}
        onChange={(event) => setNitDuplicateReviewed(event.target.checked)} /> Revisé el posible duplicado y quiero registrar el proveedor sin fusionar fichas.</label>}
      <div className="catalog-actions">
        <button className="primary" disabled={saving || (nitDuplicateWarning && !nitDuplicateReviewed)}>{saving ? 'Guardando…' : nitDuplicateReviewed ? 'Confirmar proveedor' : 'Guardar'}</button>
        <button className="secondary" type="button" disabled={saving} onClick={() => {
          setEditing(false);
          setError('');
          setNitDuplicateWarning(false);
          setNitDuplicateReviewed(false);
          attempt.current = null;
        }}>Cancelar</button>
      </div>
    </form>}
    {data && <form className="catalog-search" onSubmit={(event) => {
      event.preventDefault();
      setPage(0);
      setSearch(searchInput.trim());
    }}>
      <label>Buscar por nombre<input type="search" maxLength={160} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} /></label>
      <button className="secondary">Buscar</button>
    </form>}
    {loading ? <p role="status">Cargando directorio…</p> : data ? <>
      {data.entries.length ? <ul className="product-list">{data.entries.map((entry) => <li key={entry.id}>
        <div><h2>{entry.name}</h2>
          <span>{entry.party_type === 'person' ? 'Persona' : 'Empresa'} · {entry.country_code}{entry.currency && ' · ' + entry.currency}</span>
          {supplier && <p>Categorías: {entry.categories.length ? entry.categories.map(({ name }) => name).join(', ') : 'Sin asignar'}</p>}
        </div>
        {entry.contact && <div className="directory-contact">
          {entry.contact.phone && <span>{entry.contact.phone}</span>}
          {supplier && (() => {
            const url = whatsappHref(entry.contact?.phone, entry.country_code);
            return url ? <a className="secondary" href={url} target="_blank" rel="noopener noreferrer">
              Abrir WhatsApp
            </a> : <span>No hay teléfono comercial válido para WhatsApp.</span>;
          })()}
          {entry.contact.email && <span>{entry.contact.email}</span>}
        </div>}
        {supplier && data.can_assign_categories && <form className="catalog-form" onSubmit={(event) => void saveCategories(event, entry)}>
          <fieldset><legend>Categorías de {entry.name}</legend>
            {data.categories.length ? data.categories.map((category) => {
              const selected = selectedCategories[entry.id] ?? entry.categories.map(({ id }) => id);
              return <label key={category.id}><input type="checkbox" checked={selected.includes(category.id)}
                onChange={(event) => setSelectedCategories((current) => ({ ...current,
                  [entry.id]: event.target.checked ? [...selected, category.id] : selected.filter((id) => id !== category.id) }))} /> {category.name}</label>;
            }) : <p className="notice">Crea categorías para clasificarlos.</p>}
          </fieldset>
          <button className="secondary" disabled={categorySaving !== null || !data.categories.length}>{categorySaving === entry.id ? 'Guardando…' : 'Guardar categorías'}</button>
        </form>}
      </li>)}</ul> : <p className="notice">{search ? 'No se encontraron coincidencias.' : 'Aún no hay registros en este directorio.'}</p>}
      {(page > 0 || data.has_more) && <div className="catalog-actions">
        <button className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button className="secondary" disabled={!data.has_more} onClick={() => setPage(page + 1)}>Siguiente</button>
      </div>}
    </> : <button className="secondary" onClick={() => setRevision(revision + 1)}>Reintentar</button>}
  </section>;
}
