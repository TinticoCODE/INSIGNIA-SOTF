import React from 'react';
import { Clock, CheckCircle2, AlertCircle, ArrowRight, Flame } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { getLocalDateIso } from '../../utils/format';
import type { OrderStatus } from '../../types/erp';

const KANBAN_COLUMNS: {
  id: OrderStatus;
  title: string;
  accent: string;
  next?: OrderStatus;
}[] = [
  { id: 'PENDIENTE_DISENO', title: 'Diseño / Aprobación', accent: '#F59E0B', next: 'DISENO_APROBADO' },
  { id: 'DISENO_APROBADO', title: 'Diseño Aprobado', accent: '#3B82F6', next: 'EN_GRABADO' },
  { id: 'EN_GRABADO', title: 'En Producción Láser', accent: '#8B5CF6', next: 'CONTROL_CALIDAD' },
  { id: 'CONTROL_CALIDAD', title: 'Control de Calidad', accent: '#EC4899', next: 'LISTO_ENTREGA' },
  { id: 'LISTO_ENTREGA', title: 'Listo para Entrega', accent: '#22C55E', next: 'ENTREGADO' },
];

export const ProduccionView: React.FC = () => {
  const { orders, customers, products, updateOrderProduction } = useStore();

  const activeInProduction = orders.filter((o) =>
    KANBAN_COLUMNS.some((c) => c.id === o.status)
  );
  const deliveredCount = orders.filter((o) => o.status === 'ENTREGADO').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Tablero de Producción Láser (Kanban)
          </h2>
          <p className="text-xs text-zinc-500">
            Seguimiento de diseños, aprobaciones, tiempos de máquina y control de calidad
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-zinc-300">
            En taller: <strong className="text-violet-400">{activeInProduction.length}</strong>
          </span>
          <span className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-zinc-300">
            Entregados: <strong className="text-[#22C55E]">{deliveredCount}</strong>
          </span>
        </div>
      </div>

      {/* Kanban Board */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        {KANBAN_COLUMNS.map((col) => {
          const colOrders = orders.filter((o) => o.status === col.id);
          return (
            <div
              key={col.id}
              className="flex flex-col rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="mb-3 flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: col.accent }}
                  />
                  <h3 className="text-xs font-semibold text-zinc-100">{col.title}</h3>
                </div>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                  {colOrders.length}
                </span>
              </div>

              <div className="space-y-3">
                {colOrders.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-zinc-600">Sin pedidos</p>
                ) : (
                  colOrders.map((ord) => {
                    const cust = customers.find((c) => c.id === ord.customer_id);
                    const firstItem = ord.items[0];
                    const prod = products.find((p) => p.id === firstItem?.product_id);
                    const totalQty = ord.items.reduce((s, it) => s + it.quantity, 0);

                    return (
                      <div
                        key={ord.id}
                        className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-zinc-100">{ord.folio}</span>
                          {ord.delivery_date ? (() => {
                            const todayStr = getLocalDateIso(0);
                            const isLate = ord.delivery_date < todayStr;
                            const isToday = ord.delivery_date === todayStr;
                            return (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  isLate
                                    ? 'bg-red-500/15 text-red-400'
                                    : isToday
                                    ? 'bg-amber-500/15 text-amber-400'
                                    : 'text-zinc-400'
                                }`}
                              >
                                {isLate ? `Atrasado (${ord.delivery_date})` : `Entrega: ${ord.delivery_date}`}
                              </span>
                            );
                          })() : (
                            <input
                              type="date"
                              value=""
                              onChange={(e) =>
                                updateOrderProduction(ord.id, { delivery_date: e.target.value })
                              }
                              className="rounded border border-zinc-800 bg-[#16181D] px-1.5 py-0.5 text-[10px] text-zinc-400"
                              title="Asignar fecha de entrega"
                            />
                          )}
                        </div>

                        <div>
                          <p className="font-medium text-zinc-200">{cust?.name}</p>
                          <p className="text-[11px] text-zinc-400">
                            {totalQty} uds · {prod?.name}
                          </p>
                          {firstItem?.design_file_ref && (
                            <p className="mt-0.5 text-[10px] text-violet-400">
                              {firstItem.design_file_ref} ({firstItem.design_version})
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-[11px]">
                          <button
                            onClick={() =>
                              updateOrderProduction(ord.id, {
                                client_approved: !ord.client_approved,
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                              ord.client_approved
                                ? 'bg-emerald-500/15 text-[#22C55E]'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {ord.client_approved ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" /> Diseño aprobado
                              </>
                            ) : (
                              <>
                                <AlertCircle className="h-3 w-3" /> Aprobar diseño
                              </>
                            )}
                          </button>
                        </div>

                        {/* Time tracking */}
                        <div className="flex items-center justify-between border-t border-zinc-800/80 pt-2 text-[10px] text-zinc-400">
                          <button
                            onClick={() =>
                              updateOrderProduction(ord.id, {
                                design_minutes: ord.design_minutes + 5,
                              })
                            }
                            className="inline-flex items-center gap-1 hover:text-zinc-200"
                            title="Sumar 5 min de diseño"
                          >
                            <Clock className="h-3 w-3 text-blue-400" />
                            Dis: {ord.design_minutes}m (+5)
                          </button>
                          <button
                            onClick={() =>
                              updateOrderProduction(ord.id, {
                                production_minutes: ord.production_minutes + 5,
                              })
                            }
                            className="inline-flex items-center gap-1 hover:text-zinc-200"
                            title="Sumar 5 min de láser"
                          >
                            <Flame className="h-3 w-3 text-violet-400" />
                            Láser: {ord.production_minutes}m (+5)
                          </button>
                        </div>

                        {col.next && (
                          <button
                            onClick={() =>
                              updateOrderProduction(ord.id, { status: col.next })
                            }
                            className="flex w-full items-center justify-center gap-1 rounded-md bg-zinc-800/90 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-violet-600 hover:text-white"
                          >
                            Avanzar etapa <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
