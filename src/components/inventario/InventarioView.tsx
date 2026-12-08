import React, { useMemo, useState } from 'react';
import {
  Plus,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Layers,
  Pencil,
  Trash2,
  Palette,
  X,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  Upload,
  Download,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatDateShort, formatMoney } from '../../utils/format';
import { DecimalInputControl } from '../common/DecimalInputControl';
import type { ColorVariant, InventoryMovementType, Product } from '../../types/erp';
import type { ReconciliationIssue } from '../../utils/financeEngine';

export const InventarioView: React.FC = () => {
  const {
    products,
    categories,
    suppliers,
    movements,
    financialMetrics,
    settings,
    addCategory,
    addProduct,
    importProductsBulk,
    updateProduct,
    recordMovement,
    updateProductLotCost,
    recalculateLegacyInventoryCosts,
    resolveReconciliationIssue,
  } = useStore();

  const [tab, setTab] = useState<'productos' | 'movimientos' | 'categorias'>('productos');
  const [invSearch, setInvSearch] = useState('');
  const [invCatFilter, setInvCatFilter] = useState('ALL');
  const [invStockFilter, setInvStockFilter] = useState<'ALL' | 'LOW' | 'OUT' | 'IN_STOCK'>('ALL');
  const [invSupFilter, setInvSupFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const [movSearch, setMovSearch] = useState('');
  const [movTypeFilter, setMovTypeFilter] = useState('ALL');
  const [movPage, setMovPage] = useState(1);
  const MOV_PAGE_SIZE = 25;
  const [expandedLotsId, setExpandedLotsId] = useState<string | null>(null);
  const [editingLotKey, setEditingLotKey] = useState<string | null>(null);
  const [editingLotCost, setEditingLotCost] = useState<number>(0);
  const [recalcNotice, setRecalcNotice] = useState<string | null>(null);
  const [resolveIssue, setResolveIssue] = useState<ReconciliationIssue | null>(null);
  const [resolveReason, setResolveReason] = useState('Conciliación física de inventario');
  const [resolveMode, setResolveMode] = useState<
    'SYNC_COLORS_TO_PHYSICAL' | 'SYNC_PHYSICAL_TO_COLORS'
  >('SYNC_COLORS_TO_PHYSICAL');
  const [showNewProd, setShowNewProd] = useState(false);
  const [showNewCat, setShowNewCat] = useState(false);
  const [mermaProdId, setMermaProdId] = useState<string | null>(null);
  const [mermaQty, setMermaQty] = useState(1);
  const [mermaColor, setMermaColor] = useState('');
  const [mermaError, setMermaError] = useState<string | null>(null);
  const [mermaNotes, setMermaNotes] = useState('Error de grabado láser');

  // Edit product modal state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editColors, setEditColors] = useState<ColorVariant[]>([]);

  // New Product form
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState('');
  const [lot, setLot] = useState('');
  const [catId, setCatId] = useState(categories[0]?.id || '');
  const [supplierId, setSupplierId] = useState('');
  const [cost, setCost] = useState(28000);
  const [price, setPrice] = useState(68000);
  const [stock, setStock] = useState(10);
  const [stockMin, setStockMin] = useState(5);
  const [attrKey, setAttrKey] = useState('material');
  const [attrVal, setAttrVal] = useState('Acero 304');
  const [newColors, setNewColors] = useState<ColorVariant[]>([]);

  // New Category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catColor, setCatColor] = useState('#8B5CF6');

  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku || !name) return;
    const cleanColors = newColors.filter((c) => c.color.trim() !== '');
    const totalFromColors = cleanColors.reduce((s, c) => s + Math.max(0, Number(c.quantity || 0)), 0);

    addProduct({
      sku: sku.toUpperCase(),
      name,
      color: color || cleanColors[0]?.color || undefined,
      colorVariants: cleanColors.length > 0 ? cleanColors : undefined,
      lot: lot || undefined,
      category_id: catId,
      supplier_id: supplierId || undefined,
      cost_price: cost,
      base_sale_price: price,
      stock_current: cleanColors.length > 0 ? totalFromColors : stock,
      stock_reserved: 0,
      stock_min: stockMin,
      attributes: attrKey ? { [attrKey]: attrVal } : {},
    });
    setSku('');
    setName('');
    setColor('');
    setLot('');
    setNewColors([]);
    setShowNewProd(false);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct({ ...p });
    setEditColors(p.colorVariants ? p.colorVariants.map((c) => ({ ...c })) : []);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const cleanColors = editColors.filter((c) => c.color.trim() !== '');
    const totalFromColors = cleanColors.reduce(
      (s, c) => s + Math.max(0, Number(c.quantity || 0)),
      0
    );

    updateProduct(editingProduct.id, {
      sku: editingProduct.sku.toUpperCase(),
      name: editingProduct.name,
      category_id: editingProduct.category_id,
      supplier_id: editingProduct.supplier_id || undefined,
      lot: editingProduct.lot,
      color: editingProduct.color || cleanColors[0]?.color,
      colorVariants: cleanColors.length > 0 ? cleanColors : undefined,
      cost_price: editingProduct.cost_price,
      base_sale_price: editingProduct.base_sale_price,
      stock_current: cleanColors.length > 0 ? totalFromColors : Math.max(0, editingProduct.stock_current),
      stock_min: Math.max(0, editingProduct.stock_min),
    });
    setEditingProduct(null);
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName) return;
    addCategory({ name: catName, description: catDesc, color: catColor });
    setCatName('');
    setCatDesc('');
    setShowNewCat(false);
  };

  const handleRecordMerma = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mermaProdId || mermaQty <= 0) return;
    setMermaError(null);
    const mermaProd = products.find((p) => p.id === mermaProdId);
    const autoColor =
      mermaColor ||
      (mermaProd?.colorVariants?.length === 1 ? mermaProd.colorVariants[0].color : '');
    const res = recordMovement(
      mermaProdId,
      'OUT_WASTE_MERMA',
      mermaQty,
      mermaNotes,
      autoColor || undefined
    );
    if (!res.ok) {
      setMermaError(res.error || 'No se pudo registrar la merma.');
      return;
    }
    setMermaProdId(null);
    setMermaQty(1);
    setMermaColor('');
  };

  const inventoryIssues = financialMetrics.issues.filter(
    (iss) => iss.kind === 'COLOR_MISMATCH' || iss.kind === 'NEGATIVE_STOCK'
  );

  const filteredProducts = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (invCatFilter !== 'ALL' && p.category_id !== invCatFilter) return false;
      if (invSupFilter !== 'ALL' && (p.supplier_id || '') !== invSupFilter) return false;
      if (invStockFilter === 'LOW' && !(p.stock_current > 0 && p.stock_current <= p.stock_min)) {
        return false;
      }
      if (invStockFilter === 'OUT' && p.stock_current > 0) return false;
      if (invStockFilter === 'IN_STOCK' && p.stock_current <= 0) return false;
      if (!q) return true;
      const inSku = p.sku.toLowerCase().includes(q);
      const inName = p.name.toLowerCase().includes(q);
      const inLot = (p.lot || '').toLowerCase().includes(q);
      const inColors = (p.colorVariants || []).some((cv) => cv.color.toLowerCase().includes(q));
      return inSku || inName || inLot || inColors;
    });
  }, [products, invSearch, invCatFilter, invSupFilter, invStockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = useMemo(
    () => filteredProducts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredProducts, safePage]
  );

  const handleDownloadCsvTemplate = () => {
    const csv =
      'SKU,Nombre,Categoria,Costo,PrecioVenta,Stock,StockMinimo,Color,Lote\n' +
      'TRM-20-NEG,Termo 20 oz Clásico,Termos 20 oz,28000,68000,15,5,Negro Mate,Inicial\n' +
      'TRM-30-AZU,Termo 30 oz Deportivo,Termos 30 oz,34000,82000,10,4,Azul Rey,Inicial\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_inventario_insignia.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '').replace(/^\uFEFF/, '');
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length < 2) {
          setRecalcNotice('El archivo CSV debe tener encabezado y al menos una fila de producto.');
          return;
        }
        const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
        const rows = lines.slice(1);
        const toImport: Omit<Product, 'id'>[] = [];
        rows.forEach((line) => {
          const cols = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
          const [skuVal, nameVal, catVal, costVal, saleVal, stockVal, minVal, colorVal, lotVal] = cols;
          if (!skuVal || !nameVal) return;
          const matchedCat =
            categories.find((c) => c.name.toLowerCase() === (catVal || '').toLowerCase()) ||
            categories[0];
          const qtyNum = Math.max(0, Number(stockVal || 0) || 0);
          const cleanColor = colorVal?.trim();
          toImport.push({
            sku: skuVal.toUpperCase(),
            name: nameVal,
            category_id: matchedCat?.id || 'cat-termos-20',
            cost_price: Math.max(0, Number(costVal || 0) || 0),
            base_sale_price: Math.max(0, Number(saleVal || 0) || 0),
            stock_current: qtyNum,
            stock_reserved: 0,
            stock_min: Math.max(0, Number(minVal || 5) || 5),
            color: cleanColor || undefined,
            colorVariants: cleanColor ? [{ color: cleanColor, quantity: qtyNum }] : undefined,
            lot: lotVal?.trim() || 'Inicial',
            attributes: {},
          });
        });
        const res = importProductsBulk(toImport);
        setRecalcNotice(
          res.ok
            ? `Carga masiva completada: ${res.added} producto(s) importados desde "${file.name}".`
            : res.error || 'No se pudieron importar los productos.'
        );
        setPage(1);
        setTimeout(() => setRecalcNotice(null), 6000);
      } catch {
        setRecalcNotice('Error al leer el archivo CSV/Excel. Verifica el formato e inténtalo de nuevo.');
      }
    };
    reader.readAsText(file);
  };

  const movLabel: Record<InventoryMovementType, { text: string; cls: string }> = {
    IN_PURCHASE: { text: 'Entrada compra', cls: 'text-emerald-400' },
    OUT_SALE: { text: 'Salida venta', cls: 'text-blue-400' },
    OUT_WASTE_MERMA: { text: 'Merma grabado', cls: 'text-red-400' },
    ADJUSTMENT: { text: 'Ajuste', cls: 'text-amber-400' },
    RESERVATION: { text: 'Reserva pedido', cls: 'text-violet-400' },
  };

  const newColorsTotal = newColors.reduce((s, c) => s + Math.max(0, Number(c.quantity || 0)), 0);
  const editColorsTotal = editColors.reduce((s, c) => s + Math.max(0, Number(c.quantity || 0)), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Inventario y Catálogo Extensible
          </h2>
          <p className="text-xs text-zinc-500">
            Control por referencia, lote, desglose de colores por cantidad y edición rápida
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['productos', 'movimientos', 'categorias'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${
                tab === t
                  ? 'bg-[#3B1D22] text-[#F87171]'
                  : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t}
            </button>
          ))}
          <button
            type="button"
            onClick={handleDownloadCsvTemplate}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            title="Descargar plantilla CSV compatible con Excel"
          >
            <Download className="h-3.5 w-3.5" /> Plantilla CSV
          </button>
          <label
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-[#22C55E] hover:bg-emerald-500/20"
            title="Importar productos masivamente desde CSV / Excel"
          >
            <Upload className="h-3.5 w-3.5" /> Importar CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleBulkCsvUpload}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const { updatedCount } = recalculateLegacyInventoryCosts();
              setRecalcNotice(
                updatedCount > 0
                  ? `Costos promedio ponderados recalculados en ${updatedCount} producto(s).`
                  : 'Todos los productos ya tienen su costo promedio ponderado actualizado.'
              );
              setTimeout(() => setRecalcNotice(null), 5000);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            title="Reconstruir lotes faltantes y recalcular costo promedio ponderado en productos antiguos"
          >
            <RefreshCw className="h-3.5 w-3.5 text-emerald-400" /> Recalcular costos
          </button>
          <button
            onClick={() => setShowNewProd((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-3.5 w-3.5" /> Nuevo Producto
          </button>
        </div>
      </div>

      {recalcNotice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
          {recalcNotice}
        </div>
      )}

      {inventoryIssues.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <p className="flex items-center gap-1.5 font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Alertas de Conciliación de Inventario ({inventoryIssues.length})
          </p>
          {inventoryIssues.map((iss) => (
            <div
              key={iss.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D0E12]/70 px-3 py-2 text-[11px]"
            >
              <span>• {iss.message}</span>
              <button
                type="button"
                onClick={() => {
                  setResolveIssue(iss);
                  setResolveMode('SYNC_COLORS_TO_PHYSICAL');
                }}
                className="rounded-md bg-amber-500/20 px-2.5 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/30"
              >
                Resolver inconsistencia
              </button>
            </div>
          ))}
        </div>
      )}

      {showNewProd && (
        <form
          onSubmit={handleAddProduct}
          className="space-y-4 rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              required
              placeholder="SKU (ej. TRM-20-STD)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
            <input
              required
              placeholder="Nombre (ej. Termo 20 oz)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
            <select
              value={catId}
              onChange={(e) => setCatId(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Lote (ej. Inicial)"
              value={lot}
              onChange={(e) => setLot(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="">Proveedor principal (auto al comprar)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:col-span-2">
              <DecimalInputControl
                label="Costo"
                value={cost}
                onChange={setCost}
                min={0}
                step={500}
                sliderMax={200000}
                prefix="$"
                suffix="COP"
              />
              <DecimalInputControl
                label="Precio Venta"
                value={price}
                onChange={setPrice}
                min={0}
                step={1000}
                sliderMax={300000}
                prefix="$"
                suffix="COP"
              />
            </div>
            <input
              type="number"
              disabled={newColors.length > 0}
              placeholder="Stock inicial"
              value={newColors.length > 0 ? newColorsTotal : stock}
              onChange={(e) => setStock(Number(e.target.value))}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100 disabled:opacity-60"
            />
            <input
              type="number"
              placeholder="Stock mínimo"
              value={stockMin}
              onChange={(e) => setStockMin(Number(e.target.value))}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
            <div className="flex gap-2">
              <input
                placeholder="Atributo"
                value={attrKey}
                onChange={(e) => setAttrKey(e.target.value)}
                className="w-1/2 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
              <input
                placeholder="Valor"
                value={attrVal}
                onChange={(e) => setAttrVal(e.target.value)}
                className="w-1/2 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>

          {/* Color Variants Builder */}
          <div className="rounded-lg border border-zinc-800 bg-[#0D0E12]/60 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                <Palette className="h-3.5 w-3.5 text-violet-400" />
                Colores internos y cantidades ({newColors.length > 0 ? `${newColorsTotal} uds totales` : 'opcional'})
              </span>
              <button
                type="button"
                onClick={() => setNewColors((prev) => [...prev, { color: '', quantity: 0 }])}
                className="rounded-md bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
              >
                + Agregar color
              </button>
            </div>
            {newColors.map((cv, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  placeholder="Nombre del color (ej. Negro Mate)"
                  value={cv.color}
                  onChange={(e) =>
                    setNewColors((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, color: e.target.value } : item))
                    )
                  }
                  className="flex-1 rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-xs text-zinc-100"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Cant."
                  value={cv.quantity}
                  onChange={(e) =>
                    setNewColors((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, quantity: Math.max(0, Number(e.target.value)) } : item
                      )
                    )
                  }
                  className="w-24 rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-xs text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => setNewColors((prev) => prev.filter((_, i) => i !== idx))}
                  className="rounded p-1.5 text-zinc-500 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Guardar Producto
            </button>
          </div>
        </form>
      )}

      {tab === 'productos' && (
        <div className="space-y-3">
          {/* Search & Specific Filters Bar */}
          <div
            className="grid grid-cols-1 gap-2.5 rounded-xl border p-3 sm:grid-cols-2 lg:grid-cols-5"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                value={invSearch}
                onChange={(e) => {
                  setInvSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Filtrar por SKU, nombre, color o lote..."
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] py-1.5 pl-8 pr-3 text-xs text-zinc-100"
              />
            </div>
            <select
              value={invCatFilter}
              onChange={(e) => {
                setInvCatFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="ALL">Todas las categorías</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={invStockFilter}
              onChange={(e) => {
                setInvStockFilter(e.target.value as 'ALL' | 'LOW' | 'OUT' | 'IN_STOCK');
                setPage(1);
              }}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="ALL">Todo el stock ({products.length})</option>
              <option value="IN_STOCK">Con existencias</option>
              <option value="LOW">Stock bajo (≤ mínimo)</option>
              <option value="OUT">Agotados (0 uds)</option>
            </select>
            <select
              value={invSupFilter}
              onChange={(e) => {
                setInvSupFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="ALL">Todos los proveedores</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div
            className="overflow-x-auto rounded-xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Colores / Lote</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3">Costo / Venta</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {paginatedProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-zinc-500">
                      {products.length === 0
                        ? 'No hay productos registrados. Haz clic en "+ Nuevo Producto" o "Importar CSV" para empezar.'
                        : 'Ningún producto coincide con los filtros seleccionados.'}
                    </td>
                  </tr>
                ) : (
                  paginatedProducts.map((p) => {
                  const cat = categories.find((c) => c.id === p.category_id);
                  const isLow = p.stock_current <= p.stock_min;
                  const lots = p.lots || [];
                  const isExpanded = expandedLotsId === p.id;
                  return (
                    <React.Fragment key={p.id}>
                      <tr className="hover:bg-zinc-800/30">
                        <td className="px-4 py-3 font-mono text-[11px] text-zinc-400">{p.sku}</td>
                        <td className="px-4 py-3 font-medium text-zinc-100">{p.name}</td>
                        <td className="px-4 py-3 text-[11px] text-zinc-300">
                          {p.colorVariants && p.colorVariants.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {p.colorVariants.map((cv, i) => (
                                <span
                                  key={i}
                                  className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-200"
                                >
                                  {cv.color}: <strong>{cv.quantity}</strong>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span>{p.color || String(p.attributes?.color || '—')}</span>
                          )}
                          {lots.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedLotsId(isExpanded ? null : p.id)}
                              className="mt-1 inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-700"
                            >
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                              Lotes ({lots.length})
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 text-zinc-300">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: cat?.color || '#8B5CF6' }}
                            />
                            {cat?.name}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">
                          <div>
                            {formatMoney(
                              p.cost_price,
                              settings.currency,
                              settings.exchangeRateCopPerUsd
                            )}{' '}
                            /{' '}
                            <strong className="text-zinc-100">
                              {formatMoney(
                                p.base_sale_price,
                                settings.currency,
                                settings.exchangeRateCopPerUsd
                              )}
                            </strong>
                          </div>
                          <p className="text-[10px] text-zinc-500">
                            Prom. pond. · Valor:{' '}
                            {formatMoney(
                              p.stock_current * p.cost_price,
                              settings.currency,
                              settings.exchangeRateCopPerUsd
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isLow ? 'text-amber-400' : 'text-[#22C55E]'
                              }`}
                            >
                              {isLow && <AlertTriangle className="h-3 w-3" />}
                              {Math.max(0, p.stock_current - (p.stock_reserved || 0))} disp.
                            </span>
                            <p className="text-[10px] text-zinc-500">
                              Físico: {p.stock_current} · Res: {p.stock_reserved || 0}
                            </p>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => openEditModal(p)}
                              className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                            >
                              <Pencil className="inline h-3 w-3" /> Editar
                            </button>
                            <button
                              onClick={() => setMermaProdId(p.id)}
                              className="rounded-md bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-400 hover:bg-red-500/20"
                            >
                              Merma
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && lots.length > 0 && (
                        <tr className="bg-[#0D0E12]/80">
                          <td colSpan={7} className="px-6 py-3">
                            <p className="mb-2 text-[11px] font-semibold text-zinc-300">
                              Trazabilidad de Lotes y Costos · {p.name} ({p.sku})
                            </p>
                            <table className="w-full text-left text-[11px]">
                              <thead className="border-b border-zinc-800 text-zinc-500">
                                <tr>
                                  <th className="py-1.5">Lote</th>
                                  <th className="py-1.5">Color</th>
                                  <th className="py-1.5">Cantidad</th>
                                  <th className="py-1.5">Costo unitario</th>
                                  <th className="py-1.5 text-right">Valor lote</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-800/60">
                                {lots.map((l) => {
                                  const lotKey = `${p.id}::${l.id}`;
                                  const isEditingLot = editingLotKey === lotKey;
                                  return (
                                    <tr key={l.id}>
                                      <td className="py-1.5 font-mono text-zinc-200">{l.lot}</td>
                                      <td className="py-1.5 text-violet-300">{l.color}</td>
                                      <td className="py-1.5 text-zinc-200">{l.quantity}</td>
                                      <td className="py-1.5 text-zinc-300">
                                        {isEditingLot ? (
                                          <div className="inline-flex items-center gap-1.5">
                                            <input
                                              type="number"
                                              min={0}
                                              step={100}
                                              value={editingLotCost}
                                              onChange={(e) =>
                                                setEditingLotCost(Number(e.target.value))
                                              }
                                              className="w-24 rounded border border-zinc-700 bg-[#16181D] px-2 py-0.5 text-[11px] text-zinc-100"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => {
                                                updateProductLotCost(p.id, l.id, editingLotCost);
                                                setEditingLotKey(null);
                                              }}
                                              className="rounded bg-[#22C55E] px-2 py-0.5 text-[10px] font-semibold text-zinc-950"
                                            >
                                              OK
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingLotKey(null)}
                                              className="text-zinc-500 hover:text-zinc-200"
                                            >
                                              ×
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="inline-flex items-center gap-1.5">
                                            <span>
                                              {formatMoney(
                                                l.unit_cost,
                                                settings.currency,
                                                settings.exchangeRateCopPerUsd
                                              )}
                                            </span>
                                            {p.lots && p.lots.length > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setEditingLotKey(lotKey);
                                                  setEditingLotCost(l.unit_cost);
                                                }}
                                                className="text-zinc-500 hover:text-violet-300"
                                                title="Editar costo de este lote y recalcular promedio ponderado"
                                              >
                                                <Pencil className="h-3 w-3" />
                                              </button>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-1.5 text-right font-semibold text-zinc-100">
                                        {formatMoney(
                                          l.quantity * l.unit_cost,
                                          settings.currency,
                                          settings.exchangeRateCopPerUsd
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
                )}
              </tbody>
            </table>

            {/* Pagination Footer */}
            {filteredProducts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 py-2.5 text-[11px] text-zinc-400">
                <span>
                  Mostrando {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filteredProducts.length)} de{' '}
                  <strong className="text-zinc-200">{filteredProducts.length}</strong> producto(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <span className="text-zinc-300">
                    Página {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'movimientos' && (() => {
        const filteredMovs = movements.filter((m) => {
          if (movTypeFilter !== 'ALL' && m.type !== movTypeFilter) return false;
          const q = movSearch.trim().toLowerCase();
          if (!q) return true;
          const p = products.find((x) => x.id === m.product_id);
          return (
            (p?.name || '').toLowerCase().includes(q) ||
            (p?.sku || '').toLowerCase().includes(q) ||
            m.notes.toLowerCase().includes(q)
          );
        });
        const totalMovPages = Math.max(1, Math.ceil(filteredMovs.length / MOV_PAGE_SIZE));
        const safeMovPage = Math.min(movPage, totalMovPages);
        const paginatedMovs = filteredMovs.slice(
          (safeMovPage - 1) * MOV_PAGE_SIZE,
          safeMovPage * MOV_PAGE_SIZE
        );
        return (
          <div
            className="overflow-x-auto rounded-xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
              <span className="text-xs font-semibold text-zinc-100">
                Kardex / Movimientos ({filteredMovs.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={movSearch}
                  onChange={(e) => {
                    setMovSearch(e.target.value);
                    setMovPage(1);
                  }}
                  placeholder="Buscar producto, lote, color..."
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-100"
                />
                <select
                  value={movTypeFilter}
                  onChange={(e) => {
                    setMovTypeFilter(e.target.value);
                    setMovPage(1);
                  }}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-200"
                >
                  <option value="ALL">Todos los tipos</option>
                  <option value="IN_PURCHASE">Entrada compra</option>
                  <option value="OUT_SALE">Salida venta</option>
                  <option value="OUT_WASTE_MERMA">Merma / Garantía</option>
                  <option value="ADJUSTMENT">Ajuste</option>
                  <option value="RESERVATION">Reserva pedido</option>
                </select>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Cantidad</th>
                  <th className="px-4 py-3">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {paginatedMovs.map((m) => {
                  const p = products.find((x) => x.id === m.product_id);
                  const info = movLabel[m.type];
                  return (
                    <tr key={m.id} className={`hover:bg-zinc-800/30 ${m.reversed ? 'opacity-50' : ''}`}>
                      <td className="px-4 py-3 text-zinc-400">{formatDateShort(m.created_at)}</td>
                      <td className="px-4 py-3 font-medium text-zinc-100">{p?.name}</td>
                      <td className={`px-4 py-3 font-medium ${info.cls}`}>
                        {m.type === 'IN_PURCHASE' ? (
                          <ArrowUpRight className="mr-1 inline h-3.5 w-3.5" />
                        ) : (
                          <ArrowDownRight className="mr-1 inline h-3.5 w-3.5" />
                        )}
                        {info.text}
                      </td>
                      <td className="px-4 py-3 font-semibold text-zinc-100">{m.quantity}</td>
                      <td className="px-4 py-3 text-zinc-400">{m.notes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredMovs.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 py-2.5 text-[11px] text-zinc-400">
                <span>
                  Mostrando {(safeMovPage - 1) * MOV_PAGE_SIZE + 1}–
                  {Math.min(safeMovPage * MOV_PAGE_SIZE, filteredMovs.length)} de{' '}
                  <strong className="text-zinc-200">{filteredMovs.length}</strong> movimiento(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeMovPage <= 1}
                    onClick={() => setMovPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <span className="text-zinc-300">
                    Página {safeMovPage} / {totalMovPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeMovPage >= totalMovPages}
                    onClick={() => setMovPage((p) => Math.min(totalMovPages, p + 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {tab === 'categorias' && (
        <div className="space-y-4">
          <button
            onClick={() => setShowNewCat((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Layers className="h-3.5 w-3.5" /> + Nueva Categoría
          </button>

          {showNewCat && (
            <form
              onSubmit={handleAddCategory}
              className="flex flex-wrap gap-3 rounded-xl border p-4"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <input
                required
                placeholder="Nombre (ej. Madera y Bambú)"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
              <input
                placeholder="Descripción"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                className="flex-1 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
              <input
                type="color"
                value={catColor}
                onChange={(e) => setCatColor(e.target.value)}
                className="h-9 w-12 rounded border border-zinc-800 bg-[#0D0E12]"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950"
              >
                Crear
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border p-4"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />
                  <h4 className="text-sm font-semibold text-zinc-100">{c.name}</h4>
                </div>
                <p className="mt-1 text-xs text-zinc-400">{c.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-xl space-y-4 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-semibold">
                Editar Producto · {editingProduct.sku}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-zinc-400">SKU / Referencia</label>
                <input
                  required
                  value={editingProduct.sku}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, sku: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">Nombre</label>
                <input
                  required
                  value={editingProduct.name}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, name: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">Categoría</label>
                <select
                  value={editingProduct.category_id}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, category_id: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">Lote actual</label>
                <input
                  value={editingProduct.lot || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, lot: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-zinc-400">Proveedor Principal</label>
                <select
                  value={editingProduct.supplier_id || ''}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      supplier_id: e.target.value || undefined,
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                >
                  <option value="">Sin asignar</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <DecimalInputControl
                  label="Costo"
                  value={editingProduct.cost_price}
                  onChange={(v) =>
                    setEditingProduct({
                      ...editingProduct,
                      cost_price: v,
                    })
                  }
                  min={0}
                  step={500}
                  sliderMax={200000}
                  prefix="$"
                  suffix="COP"
                />
              </div>
              <div>
                <DecimalInputControl
                  label="Precio Venta"
                  value={editingProduct.base_sale_price}
                  onChange={(v) =>
                    setEditingProduct({
                      ...editingProduct,
                      base_sale_price: v,
                    })
                  }
                  min={0}
                  step={1000}
                  sliderMax={300000}
                  prefix="$"
                  suffix="COP"
                />
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">
                  Stock Actual {editColors.length > 0 && '(Calculado por colores)'}
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={editColors.length > 0}
                  value={editColors.length > 0 ? editColorsTotal : editingProduct.stock_current}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      stock_current: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">Stock Mínimo</label>
                <input
                  type="number"
                  min={0}
                  value={editingProduct.stock_min}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      stock_min: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>
            </div>

            {/* Edit Color Variants */}
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#0D0E12] p-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                  <Palette className="h-3.5 w-3.5 text-violet-400" />
                  Colores dentro de este producto ({editColorsTotal} uds)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setEditColors((prev) => [...prev, { color: '', quantity: 0 }])
                  }
                  className="rounded-md bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  + Agregar color
                </button>
              </div>
              {editColors.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  Sin variantes de color. Usa "+ Agregar color" para llevar inventario por color (ej. Negro: 12, Blanco: 8).
                </p>
              ) : (
                editColors.map((cv, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      placeholder="Color (ej. Negro Mate)"
                      value={cv.color}
                      onChange={(e) =>
                        setEditColors((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, color: e.target.value } : item
                          )
                        )
                      }
                      className="flex-1 rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-zinc-100"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Cant."
                      value={cv.quantity}
                      onChange={(e) =>
                        setEditColors((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, quantity: Math.max(0, Number(e.target.value)) }
                              : item
                          )
                        )
                      }
                      className="w-24 rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditColors((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1.5 text-zinc-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#22C55E] px-4 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Guardar Cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Resolve Inventory Reconciliation Modal */}
      {resolveIssue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              resolveReconciliationIssue(resolveIssue, resolveReason, resolveMode);
              setResolveIssue(null);
            }}
            className="w-full max-w-md space-y-3 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100"
          >
            <h3 className="text-sm font-semibold text-amber-300">
              Resolver Inconsistencia de Inventario
            </h3>
            <p className="rounded-lg bg-[#0D0E12] p-2.5 text-[11px] text-zinc-300">
              {resolveIssue.message}
            </p>
            {resolveIssue.kind === 'COLOR_MISMATCH' && (
              <div>
                <label className="mb-1 block text-zinc-400">Cómo conciliar las existencias</label>
                <select
                  value={resolveMode}
                  onChange={(e) =>
                    setResolveMode(
                      e.target.value as 'SYNC_COLORS_TO_PHYSICAL' | 'SYNC_PHYSICAL_TO_COLORS'
                    )
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                >
                  <option value="SYNC_COLORS_TO_PHYSICAL">
                    Ajustar colores para igualar el stock físico (Recomendado)
                  </option>
                  <option value="SYNC_PHYSICAL_TO_COLORS">
                    Ajustar stock físico a la suma actual de colores
                  </option>
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-zinc-400">Justificación (queda en auditoría)</label>
              <input
                required
                value={resolveReason}
                onChange={(e) => setResolveReason(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolveIssue(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#22C55E] px-4 py-1.5 font-semibold text-zinc-950"
              >
                Aplicar Resolución
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Merma Modal */}
      {mermaProdId && (() => {
        const mermaProd = products.find((p) => p.id === mermaProdId);
        const hasVariants = Boolean(mermaProd?.colorVariants && mermaProd.colorVariants.length > 0);
        const autoSingle =
          mermaProd?.colorVariants?.length === 1 ? mermaProd.colorVariants[0].color : '';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <form
              onSubmit={handleRecordMerma}
              className="w-full max-w-sm space-y-3 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs"
            >
              <h3 className="text-sm font-semibold text-zinc-100">
                Registrar Merma · {mermaProd?.name}
              </h3>
              <div>
                <label className="mb-1 block text-zinc-400">Cantidad dañada</label>
                <input
                  type="number"
                  min={1}
                  value={mermaQty}
                  onChange={(e) => setMermaQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>
              {hasVariants && (
                <div>
                  <label className="mb-1 block text-zinc-400">Color afectado</label>
                  <select
                    required
                    value={mermaColor || autoSingle}
                    onChange={(e) => setMermaColor(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                  >
                    {!autoSingle && <option value="">Selecciona el color...</option>}
                    {mermaProd!.colorVariants!.map((cv) => (
                      <option key={cv.color} value={cv.color} disabled={cv.quantity <= 0}>
                        {cv.color} ({cv.quantity} disp.)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block text-zinc-400">Motivo</label>
                <input
                  type="text"
                  value={mermaNotes}
                  onChange={(e) => setMermaNotes(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>
              {mermaError && (
                <p className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-300">
                  {mermaError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMermaProdId(null);
                    setMermaColor('');
                    setMermaError(null);
                  }}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white"
                >
                  Descontar Stock
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
};
