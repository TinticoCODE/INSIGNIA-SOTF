import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthError, request } from './auth';
import { Stock } from './Stock';

type CategoryKind = 'merchandise' | 'supply';
type Category = { id: string; name: string; kind: CategoryKind };
type Variant = { id: string; code: string; color: string | null; material: string | null; unit: string };
type Product = { id: string; name: string; description: string | null; category: string; kind: CategoryKind; variants: Variant[] };
type Catalog = {
  categories: Category[];
  products: Product[];
  has_more: boolean;
  can_create_category: boolean;
  can_create_product: boolean;
  can_create_sku: boolean;
};
type WriteForm = 'category' | 'product' | 'sku';
const formTitles = { category: 'Nueva categoría', product: 'Nuevo producto', sku: 'Nueva variante' };
const labels = { merchandise: 'Mercancía', supply: 'Insumo' } as const;

function rpc<T>(name: string, token: string, input: object) {
  return request<T>('/rest/v1/rpc/' + name, input, token);
}

export function Inventory({ token }: { token: string }) {
  const [selectedSku, setSelectedSku] = useState<Variant | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [variantProduct, setVariantProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<WriteForm | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const lastSubmission = useRef<{ key: string; payload: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    let ignored = false;
    setLoading(true);
    setError('');
    rpc<Catalog>('inventory_catalog', token, { search_text: search, page_offset: page * 25 })
      .then((data) => {
        if (!ignored) setCatalog(data);
      })
      .catch((cause) => {
        if (ignored) return;
        setCatalog(null);
        setError(cause instanceof AuthError && [401, 403].includes(cause.status)
          ? 'Tu sesión no tiene acceso al catálogo.'
          : 'No se pudo consultar el catálogo. Inténtalo de nuevo.');
      })
      .finally(() => { if (!ignored) setLoading(false); });
    return () => { ignored = true; };
  }, [token, search, page, revision]);

  function openForm(next: WriteForm | null, product: Product | null = null) {
    setVariantProduct(product);
    setForm(next);
    setNotice('');
    setError('');
    lastSubmission.current = null;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !form) return;
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get('name') ?? '').trim();
    if (!name && form !== 'sku') {
      setError('Escribe un nombre.');
      return;
    }

    const data = form === 'category'
      ? { category_name: name, category_kind: formData.get('kind') }
      : form === 'product'
        ? { product_name: name, category_id: formData.get('category'), product_description: formData.get('description') }
        : { product_id: variantProduct?.id, sku_code: formData.get('code'), sku_unit: formData.get('unit'),
            sku_color: formData.get('color'), sku_material: formData.get('material') };
    const fingerprint = JSON.stringify([form, data]);
    const submission = lastSubmission.current?.payload === fingerprint
      ? lastSubmission.current
      : { key: crypto.randomUUID(), payload: fingerprint };
    lastSubmission.current = submission;
    const commands = { category: 'create_inventory_category', product: 'create_inventory_product', sku: 'create_inventory_sku' };
    setBusy(true);
    setError('');
    try {
      await rpc(commands[form], token, {
        ...data,
        operation_key: submission.key,
      });
      const saved = form;
      openForm(null);
      setNotice(saved === 'category' ? 'Categoría guardada.' : saved === 'product' ? 'Producto guardado.' : 'Variante guardada.');
      setPage(0);
      setDraftSearch('');
      setSearch('');
      setRevision((number) => number + 1);
    } catch (cause) {
      if (cause instanceof AuthError && cause.status === 409) {
        setError(form === 'category' ? 'Ya existe una categoría con ese nombre y tipo, o la operación está en conflicto.' : form === 'sku' ? 'Ese SKU ya existe o la operación está en conflicto.' : 'La operación está en conflicto.');
      } else if (cause instanceof AuthError && [401, 403].includes(cause.status)) {
        setError('Tu sesión no tiene permiso para guardar este registro.');
      } else {
        setError('No se pudo confirmar el guardado. Reintenta con los mismos datos.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (selectedSku) return <Stock token={token} sku={selectedSku} back={() => setSelectedSku(null)} />;

  return (
    <section className="catalog" aria-labelledby="catalog-title">
      <div className="catalog-heading">
        <div><h1 id="catalog-title" ref={heading} tabIndex={-1}>Productos y categorías</h1></div>
        {catalog && !form && <div className="catalog-actions">
          {catalog.can_create_category && <button className="secondary" onClick={() => openForm('category')}>Nueva categoría</button>}
          {catalog.can_create_product && <button className="primary" disabled={!catalog.categories.length} onClick={() => openForm('product')}>Nuevo producto</button>}
        </div>}
      </div>
      {notice && <p className="healthy" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {form && <form className="catalog-form" key={form} onSubmit={save}>
        <h2>{formTitles[form]}</h2>
        {form !== 'sku' && <label>Nombre<input name="name" required maxLength={120} autoFocus /></label>}
        {form === 'category' ? (
          <label>Tipo<select name="kind"><option value="merchandise">Mercancía</option><option value="supply">Insumo</option></select></label>
        ) : form === 'product' ? (<>
          <label>Categoría<select name="category" defaultValue="" required>
            <option value="" disabled>Selecciona una categoría</option>
            {catalog?.categories.map((category) => <option key={category.id} value={category.id}>{category.name} · {labels[category.kind]}</option>)}
          </select></label>
          <label>Descripción <textarea name="description" maxLength={1000} rows={3} /></label>
        </>) : (<>
          <p>{variantProduct?.name}</p>
          <label>SKU<input name="code" required maxLength={80} autoFocus /></label>
          <label>Unidad<input name="unit" required maxLength={24} placeholder="Ej. unidad" /></label>
          <label>Color<input name="color" maxLength={80} /></label>
          <label>Material<input name="material" maxLength={80} /></label>
        </>)}
        <div className="catalog-actions">
          <button className="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => openForm(null)}>Cancelar</button>
        </div>
      </form>}
      {catalog && <form className="catalog-search" onSubmit={(event) => {
        event.preventDefault();
        setPage(0);
        setSearch(draftSearch.trim());
      }}>
        <label>Buscar<input type="search" maxLength={120} value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} placeholder="Producto o categoría" /></label>
        <button className="secondary">Buscar</button>
      </form>}
      {loading ? <p role="status">Cargando catálogo…</p> : catalog ? (
        catalog.products.length ? <>
          <ul className="product-list">
            {catalog.products.map((product) => <li key={product.id}>
              <div><h2>{product.name}</h2>{product.description && <p>{product.description}</p>}
                <span>{product.category} · {labels[product.kind]}</span>
                {product.variants.length > 0 && <ul className="variant-list">
                  {product.variants.map((variant) => <li key={variant.id}>
                    <button type="button" className="secondary" onClick={() => setSelectedSku(variant)} aria-label={`Ver lotes de ${variant.code}`}>{variant.code}</button>
                    <span>{[variant.color, variant.material, variant.unit].filter(Boolean).join(' · ')}</span>
                  </li>)}
                </ul>}
              </div>
              {catalog.can_create_sku && <button className="secondary" disabled={Boolean(form)} onClick={() => openForm('sku', product)}>Agregar variante</button>}
            </li>)}
          </ul>
          {(page > 0 || catalog.has_more) && <div className="catalog-actions">
            <button className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
            <span>Página {page + 1}</span>
            <button className="secondary" disabled={!catalog.has_more} onClick={() => setPage(page + 1)}>Siguiente</button>
          </div>}
        </> : <p className="notice">{search ? 'No se encontraron productos.' : 'Aún no hay productos en el catálogo.'}</p>
      ) : <button className="secondary" onClick={() => setRevision(revision + 1)}>Reintentar</button>}
    </section>
  );
}
