import React, { useState } from 'react';
import { Plus, Truck, PackageCheck, MessageCircle, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Supplier } from '../../types/erp';
import { formatDateShort, formatMoney } from '../../utils/format';
import { WhatsAppModal } from '../common/WhatsAppModal';
import { DecimalInputControl } from '../common/DecimalInputControl';
import { getSupplierTemplates } from '../../utils/whatsapp';

interface DraftPoItem {
  id: string;
  product_id: string;
  quantity: number;
  base_unit_cost: number;
  color?: string;
  lot?: string;
}

export const ProveedoresView: React.FC = () => {
  const {
    suppliers,
    products,
    purchaseOrders,
    settings,
    addSupplier,
    createPurchaseOrder,
    updateProduct,
  } = useStore();

  const [showSupForm, setShowSupForm] = useState(false);
  const [waSupplier, setWaSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [leadDays, setLeadDays] = useState(3);

  // Purchase Order form (supports single-item quick submit OR multi-product cart)
  const [poSupId, setPoSupId] = useState(suppliers[0]?.id || '');
  const [poProdId, setPoProdId] = useState(products[0]?.id || '');
  const [poQty, setPoQty] = useState(20);
  const [poUnitCost, setPoUnitCost] = useState(28000);
  const [poFreight, setPoFreight] = useState(0);
  const [poColor, setPoColor] = useState('');
  const [poLot, setPoLot] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState<DraftPoItem[]>([]);
  const [poError, setPoError] = useState<string | null>(null);

  const effectivePoSupId =
    suppliers.some((s) => s.id === poSupId) ? poSupId : suppliers[0]?.id || '';
  const effectivePoProdId =
    products.some((p) => p.id === poProdId) ? poProdId : products[0]?.id || '';

  const handleAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName) return;
    addSupplier({
      name: supName,
      origin: 'NACIONAL',
      contact_name: contactName,
      phone,
      email,
      lead_time_days: leadDays,
      rating: 4.5,
    });
    setSupName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setShowSupForm(false);
  };

  const handleAddItemToCart = () => {
    if (!effectivePoProdId || poQty <= 0) return;
    setPoItems((prev) => [
      ...prev,
      {
        id: `poi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        product_id: effectivePoProdId,
        quantity: poQty,
        base_unit_cost: poUnitCost,
        color: poColor.trim() || undefined,
        lot: poLot.trim() || undefined,
      },
    ]);
    setPoColor('');
    setPoLot('');
  };

  // Compute freight distribution across either cart items or the single quick item
  const activeItems: DraftPoItem[] =
    poItems.length > 0
      ? poItems
      : effectivePoProdId && poQty > 0
      ? [
          {
            id: 'quick',
            product_id: effectivePoProdId,
            quantity: poQty,
            base_unit_cost: poUnitCost,
            color: poColor.trim() || undefined,
            lot: poLot.trim() || undefined,
          },
        ]
      : [];

  const totalUnits = activeItems.reduce((s, it) => s + it.quantity, 0);
  const freightPerUnit = totalUnits > 0 ? poFreight / totalUnits : 0;
  const totalMerchandise = activeItems.reduce(
    (s, it) => s + it.quantity * it.base_unit_cost,
    0
  );
  const totalPoCost = totalMerchandise + poFreight;
  const effectiveUnitCost =
    poQty > 0
      ? Math.round((poUnitCost + (poItems.length > 0 ? freightPerUnit : poFreight / poQty)) * 100) /
        100
      : poUnitCost;

  const handleCreatePO = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectivePoSupId || activeItems.length === 0) return;

    const finalItems = activeItems.map((it) => ({
      product_id: it.product_id,
      quantity: it.quantity,
      unit_cost: Math.round((it.base_unit_cost + freightPerUnit) * 100) / 100,
      color: it.color,
      lot: it.lot,
    }));

    const detailNotes = finalItems
      .map((it) => {
        const prod = products.find((p) => p.id === it.product_id);
        return `${prod?.sku || it.product_id} x${it.quantity}${
          it.color ? ` (${it.color})` : ''
        }${it.lot ? ` [${it.lot}]` : ''}`;
      })
      .join(', ');

    setPoError(null);
    const res = createPurchaseOrder({
      supplier_id: effectivePoSupId,
      total_cost: totalPoCost,
      notes: `${poNotes || 'Reabastecimiento'} · ${detailNotes}`,
      items: finalItems,
    });
    if (!res.ok) {
      setPoError(res.error || 'No se pudo registrar la orden de compra.');
      return;
    }
    setPoNotes('');
    setPoColor('');
    setPoLot('');
    setPoFreight(0);
    setPoItems([]);
  };

  // Infer most frequent supplier for a product from purchase orders
  const getMostFrequentSupplierId = (productId: string): string | undefined => {
    const counts: Record<string, number> = {};
    purchaseOrders.forEach((po) => {
      if (po.items.some((it) => it.product_id === productId)) {
        counts[po.supplier_id] = (counts[po.supplier_id] || 0) + 1;
      }
    });
    let bestId: string | undefined;
    let bestCount = 0;
    Object.entries(counts).forEach(([supId, count]) => {
      if (count > bestCount) {
        bestCount = count;
        bestId = supId;
      }
    });
    return bestId;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Proveedores y Órdenes de Compra
          </h2>
          <p className="text-xs text-zinc-500">
            Reabastecimiento automático de stock y actualización de costos
          </p>
        </div>
        <button
          onClick={() => setShowSupForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
        >
          <Plus className="h-3.5 w-3.5" /> Nuevo Proveedor
        </button>
      </div>

      {showSupForm && (
        <form
          onSubmit={handleAddSupplier}
          className="grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <input
            required
            placeholder="Empresa proveedora"
            value={supName}
            onChange={(e) => setSupName(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            placeholder="Contacto"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            placeholder="Teléfono"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="number"
            placeholder="Días entrega"
            value={leadDays}
            onChange={(e) => setLeadDays(Number(e.target.value))}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950"
          >
            Guardar
          </button>
        </form>
      )}

      {/* Multi-product / Quick Purchase Order */}
      <form
        onSubmit={handleCreatePO}
        className="rounded-xl border p-4 space-y-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <PackageCheck className="h-4 w-4 text-[#22C55E]" />
            Registrar Compra / Entrada de Stock
          </h3>
          <span className="text-[11px] text-zinc-500">
            Soporta uno o varios productos/colores con flete distribuido automáticamente
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
          <select
            value={effectivePoSupId}
            onChange={(e) => setPoSupId(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          >
            {suppliers.length === 0 && <option value="">Crea un proveedor primero...</option>}
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={effectivePoProdId}
            onChange={(e) => {
              setPoProdId(e.target.value);
              setPoColor('');
            }}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          >
            {products.length === 0 && <option value="">Crea un producto primero...</option>}
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            placeholder="Cantidad"
            value={poQty}
            onChange={(e) => setPoQty(Number(e.target.value))}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          {(() => {
            const selectedProd = products.find((p) => p.id === effectivePoProdId);
            if (selectedProd?.colorVariants && selectedProd.colorVariants.length > 0) {
              return (
                <select
                  value={poColor}
                  onChange={(e) => setPoColor(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="">Color a sumar...</option>
                  {selectedProd.colorVariants.map((cv) => (
                    <option key={cv.color} value={cv.color}>
                      {cv.color} ({cv.quantity} disp.)
                    </option>
                  ))}
                </select>
              );
            }
            return (
              <input
                placeholder="Color (opcional)"
                value={poColor}
                onChange={(e) => setPoColor(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
            );
          })()}
          <input
            placeholder="Lote (ej. L2026-12)"
            value={poLot}
            onChange={(e) => setPoLot(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <button
            type="button"
            onClick={handleAddItemToCart}
            disabled={!effectivePoProdId || poQty <= 0}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-violet-500/40 bg-violet-600/15 px-3 py-2 text-xs font-semibold text-violet-300 hover:bg-violet-600/25 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Agregar ítem
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DecimalInputControl
            label="Costo unitario (base)"
            value={poUnitCost}
            onChange={setPoUnitCost}
            min={0}
            step={500}
            sliderMax={200000}
            prefix="$"
            suffix="COP"
          />
          <DecimalInputControl
            label="Flete total (se distribuye entre las unidades)"
            value={poFreight}
            onChange={setPoFreight}
            min={0}
            step={1000}
            sliderMax={150000}
            prefix="$"
            suffix="COP"
          />
        </div>

        {/* Multi-product Purchase Order Cart */}
        {poItems.length > 0 && (
          <div className="rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-zinc-400">
              <span>Ítems en esta Orden de Compra ({poItems.length})</span>
              <span>
                Flete por unidad:{' '}
                {formatMoney(
                  Math.round(freightPerUnit * 100) / 100,
                  settings.currency,
                  settings.exchangeRateCopPerUsd
                )}
              </span>
            </div>
            <div className="divide-y divide-zinc-800/70 text-xs">
              {poItems.map((it) => {
                const prod = products.find((p) => p.id === it.product_id);
                const unitWithFreight =
                  Math.round((it.base_unit_cost + freightPerUnit) * 100) / 100;
                return (
                  <div
                    key={it.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                  >
                    <div className="text-zinc-200">
                      <span className="font-medium">{prod?.name || it.product_id}</span>
                      {it.color && (
                        <span className="ml-1.5 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                          {it.color}
                        </span>
                      )}
                      {it.lot && (
                        <span className="ml-1.5 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-300">
                          Lote: {it.lot}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-zinc-400">
                        {it.quantity} uds ×{' '}
                        <strong className="text-zinc-100">
                          {formatMoney(
                            unitWithFreight,
                            settings.currency,
                            settings.exchangeRateCopPerUsd
                          )}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setPoItems((prev) => prev.filter((x) => x.id !== it.id))}
                        className="text-zinc-500 hover:text-red-400"
                        title="Quitar ítem"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-zinc-400">
            {poItems.length === 0 ? (
              <span>
                Costo real c/u con flete incluido:{' '}
                <strong className="text-zinc-100">
                  {formatMoney(
                    effectiveUnitCost,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </strong>
              </span>
            ) : (
              <span>
                Total unidades: <strong className="text-zinc-100">{totalUnits}</strong>
              </span>
            )}
            <span>
              Total orden:{' '}
              <strong className="text-[#22C55E]">
                {formatMoney(totalPoCost, settings.currency, settings.exchangeRateCopPerUsd)}
              </strong>
            </span>
          </div>
          <button
            type="submit"
            disabled={!effectivePoSupId || activeItems.length === 0}
            className="rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            {poItems.length > 0
              ? `Recibir Orden (${poItems.length} ítems)`
              : 'Recibir en Inventario'}
          </button>
        </div>
        {poError && (
          <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {poError}
          </p>
        )}
      </form>

      {/* Suppliers Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {suppliers.map((s) => (
          <div
            key={s.id}
            className="flex items-start justify-between rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <h4 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Truck className="h-4 w-4 text-blue-400" /> {s.name}
              </h4>
              <p className="mt-1 text-xs text-zinc-400">
                Contacto: {s.contact_name} · {s.phone}
              </p>
              <p className="text-[11px] text-zinc-500">{s.email}</p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className="rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300">
                Entrega: {s.lead_time_days} días
              </span>
              <button
                onClick={() => setWaSupplier(s)}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-[#22C55E] hover:bg-emerald-500/20"
              >
                <MessageCircle className="h-3 w-3" /> WhatsApp
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Comparación de Precios de Compra */}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="border-b border-zinc-800 px-4 py-3">
          <h3 className="text-xs font-semibold text-zinc-100">
            Comparación de Precios de Compra (Costo Promedio Ponderado vs. Histórico)
          </h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Producto (SKU)</th>
              <th className="px-4 py-2.5">Proveedor Principal</th>
              <th className="px-4 py-2.5">Costo Prom. Pond.</th>
              <th className="px-4 py-2.5">Mínimo Histórico</th>
              <th className="px-4 py-2.5">Máximo Histórico</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {products.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-4 text-center text-zinc-500">
                  Registra productos y órdenes de compra para comparar precios.
                </td>
              </tr>
            ) : (
              products.map((p) => {
                const inferredSupId = p.supplier_id || getMostFrequentSupplierId(p.id) || '';
                const inferredSup = suppliers.find((s) => s.id === inferredSupId);
                const isAutoSuggested = !p.supplier_id && Boolean(inferredSup);
                const histCosts = purchaseOrders
                  .filter((po) => !po.reversed && po.status !== 'ANULADA')
                  .flatMap((po) =>
                    po.items.filter((it) => it.product_id === p.id).map((it) => it.unit_cost)
                  )
                  .concat((p.lots || []).map((l) => l.unit_cost))
                  .concat([p.cost_price]);
                const minCost = Math.min(...histCosts);
                const maxCost = Math.max(...histCosts);
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-medium text-zinc-100">
                      {p.name} <span className="text-zinc-500">({p.sku})</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Proveedor principal de ${p.name}`}
                          value={inferredSupId}
                          onChange={(e) =>
                            updateProduct(p.id, { supplier_id: e.target.value || undefined })
                          }
                          className="rounded border border-zinc-800 bg-[#0D0E12] px-2 py-1 text-[11px] text-zinc-200"
                        >
                          <option value="">Sin asignar</option>
                          {suppliers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        {isAutoSuggested && (
                          <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-300">
                            Auto
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-zinc-100">
                      {formatMoney(p.cost_price, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                    <td className="px-4 py-2.5 text-[#22C55E]">
                      {formatMoney(minCost, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                    <td className="px-4 py-2.5 text-amber-400">
                      {formatMoney(maxCost, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Purchase Orders History */}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Folio OC</th>
              <th className="px-4 py-3">Proveedor</th>
              <th className="px-4 py-3">Detalle (Color / Lote)</th>
              <th className="px-4 py-3">Fecha</th>
              <th className="px-4 py-3">Total</th>
              <th className="px-4 py-3">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {purchaseOrders.map((po) => {
              const sup = suppliers.find((s) => s.id === po.supplier_id);
              return (
                <tr key={po.id} className={po.reversed || po.status === 'ANULADA' ? 'opacity-50' : ''}>
                  <td className="px-4 py-3 font-semibold text-zinc-100">{po.folio}</td>
                  <td className="px-4 py-3 text-zinc-300">{sup?.name}</td>
                  <td className="px-4 py-3 text-zinc-400">
                    {po.items
                      .map((it) => {
                        const prod = products.find((p) => p.id === it.product_id);
                        return `${prod?.name || it.product_id} ×${it.quantity}${
                          it.color ? ` (${it.color})` : ''
                        }${it.lot ? ` [${it.lot}]` : ''}`;
                      })
                      .join(' · ')}
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{formatDateShort(po.created_at)}</td>
                  <td className="px-4 py-3 font-semibold text-zinc-100">
                    {formatMoney(po.total_cost, settings.currency, settings.exchangeRateCopPerUsd)}
                  </td>
                  <td
                    className={`px-4 py-3 font-medium ${
                      po.status === 'ANULADA' || po.reversed ? 'text-red-400' : 'text-[#22C55E]'
                    }`}
                  >
                    {po.reversed ? 'ANULADA' : po.status}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {waSupplier && (
        <WhatsAppModal
          recipientName={waSupplier.name}
          recipientPhone={waSupplier.phone}
          templates={getSupplierTemplates(waSupplier, settings.businessName)}
          onClose={() => setWaSupplier(null)}
        />
      )}
    </div>
  );
};
