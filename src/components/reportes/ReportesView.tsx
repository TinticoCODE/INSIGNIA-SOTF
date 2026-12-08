import React, { useMemo, useState } from 'react';
import { Download, Printer, FileSpreadsheet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStore } from '../../context/StoreContext';
import { downloadCsv, formatMoney } from '../../utils/format';

export const ReportesView: React.FC = () => {
  const { orders, products, customers, accounts, financialMetrics, settings } = useStore();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const activeOrders = useMemo(
    () =>
      orders.filter((o) => {
        if (o.status === 'CANCELADO' || o.status === 'COTIZACION') return false;
        const d = o.created_at.slice(0, 10);
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
        return true;
      }),
    [orders, dateFrom, dateTo]
  );

  const financials = useMemo(() => {
    let revenue = 0;
    let cost = 0;
    let receivables = 0;
    const byMethod: Record<string, number> = { EFECTIVO: 0, TRANSFERENCIA: 0, TARJETA: 0 };

    activeOrders.forEach((o) => {
      revenue += o.total_amount;
      receivables += Math.max(0, o.total_amount - o.paid_amount);
      byMethod[o.payment_method] = (byMethod[o.payment_method] || 0) + o.total_amount;
      o.items.forEach((it) => {
        cost += it.unit_cost * it.quantity;
      });
    });

    const grossProfit = revenue - cost;
    const liquidity = accounts.reduce((s, a) => s + a.balance, 0);
    const inventoryCostValue = products.reduce((s, p) => s + p.stock_current * p.cost_price, 0);
    const inventorySaleValue = products.reduce(
      (s, p) => s + p.stock_current * p.base_sale_price,
      0
    );

    const methodChart = Object.entries(byMethod).map(([name, total]) => ({ name, total }));
    return {
      revenue,
      cost,
      grossProfit,
      receivables,
      liquidity,
      inventoryCostValue,
      inventorySaleValue,
      methodChart,
    };
  }, [activeOrders, products, accounts]);

  const handleExportCsv = () => {
    const headers = ['Folio', 'Cliente', 'Fecha', 'Estado', 'Metodo Pago', 'Total COP', 'Pagado COP'];
    const rows = activeOrders.map((o) => [
      o.folio,
      customers.find((c) => c.id === o.customer_id)?.name || 'Mostrador',
      o.created_at.slice(0, 10),
      o.status,
      o.payment_method,
      o.total_amount,
      o.paid_amount,
    ]);
    downloadCsv('reporte_ventas_insignia_sotf.csv', headers, rows);
  };

  const handleExportExcel = () => {
    const rowsHtml = activeOrders
      .map((o) => {
        const cust = customers.find((c) => c.id === o.customer_id)?.name || 'Mostrador';
        return `<tr><td>${o.folio}</td><td>${cust}</td><td>${o.created_at.slice(0, 10)}</td><td>${o.status}</td><td>${o.payment_method}</td><td>${o.total_amount}</td><td>${o.paid_amount}</td></tr>`;
      })
      .join('');
    const html = `<html><head><meta charset="utf-8"/></head><body><table><thead><tr><th>Folio</th><th>Cliente</th><th>Fecha</th><th>Estado</th><th>Metodo</th><th>Total COP</th><th>Pagado COP</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reporte_insignia_erp.xls';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Reportes Financieros y de Inventario
          </h2>
          <p className="text-xs text-zinc-500">
            Utilidad bruta, ventas por método de pago y exportación
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1.5 text-xs text-zinc-200"
            title="Desde"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1.5 text-xs text-zinc-200"
            title="Hasta"
          />
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-[#22C55E] hover:bg-emerald-500/20"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xls)
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Printer className="h-3.5 w-3.5" /> Imprimir / PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Ingresos Totales</p>
          <p className="mt-1 text-xl font-bold text-zinc-100">
            {formatMoney(financials.revenue, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Costo de Materia Prima</p>
          <p className="mt-1 text-xl font-bold text-zinc-300">
            {formatMoney(financials.cost, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Utilidad Bruta / Neta Real</p>
          <p className="mt-1 text-xl font-bold text-[#22C55E]">
            {formatMoney(financials.grossProfit, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Neta real:{' '}
            <strong
              className={
                financialMetrics.realNetProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
              }
            >
              {formatMoney(
                financialMetrics.realNetProfit,
                settings.currency,
                settings.exchangeRateCopPerUsd
              )}
            </strong>{' '}
            · Gastos:{' '}
            {formatMoney(
              financialMetrics.totalExpenses,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Liquidez / Cartera por Cobrar</p>
          <p className="mt-1 text-base font-bold text-blue-400">
            {formatMoney(financials.liquidity, settings.currency, settings.exchangeRateCopPerUsd)}
            <span className="text-zinc-500"> / </span>
            <span className="text-amber-400">
              {formatMoney(
                financials.receivables,
                settings.currency,
                settings.exchangeRateCopPerUsd
              )}
            </span>
          </p>
          <p className="mt-1 text-[10px] text-zinc-500">
            Stock (costo):{' '}
            {formatMoney(
              financials.inventoryCostValue,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>
      </div>

      <div
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="mb-4 text-sm font-semibold text-zinc-100">Ventas por Método de Pago</h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={financials.methodChart}>
              <CartesianGrid stroke="#23262F" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" stroke="#71717A" fontSize={11} />
              <YAxis
                stroke="#71717A"
                fontSize={11}
                tickFormatter={(v) =>
                  formatMoney(v, settings.currency, settings.exchangeRateCopPerUsd, true)
                }
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#16181D',
                  borderColor: '#23262F',
                  borderRadius: '10px',
                  fontSize: '12px',
                }}
                formatter={(v) =>
                  formatMoney(Number(v ?? 0), settings.currency, settings.exchangeRateCopPerUsd)
                }
              />
              <Bar dataKey="total" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
