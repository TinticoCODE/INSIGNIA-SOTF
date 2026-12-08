import React, { useMemo, useState } from 'react';
import { Download, Printer, FileSpreadsheet, TrendingUp, Layers, Wallet } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useStore } from '../../context/StoreContext';
import { downloadCsv, formatMoney, getLocalDateIso } from '../../utils/format';
import type { SalesChannel } from '../../types/erp';

type DatePreset = 'ALL' | 'TODAY' | '7D' | 'MONTH';

export const ReportesView: React.FC = () => {
  const {
    orders,
    products,
    categories,
    customers,
    accounts,
    expenses,
    movements,
    assets,
    ledger,
    settings,
  } = useStore();

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [preset, setPreset] = useState<DatePreset>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | SalesChannel>('ALL');
  const [reportTab, setReportTab] = useState<'pnl' | 'productos' | 'canales' | 'flujo'>('pnl');

  const applyPreset = (p: DatePreset) => {
    setPreset(p);
    const today = getLocalDateIso();
    if (p === 'ALL') {
      setDateFrom('');
      setDateTo('');
    } else if (p === 'TODAY') {
      setDateFrom(today);
      setDateTo(today);
    } else if (p === '7D') {
      setDateFrom(getLocalDateIso(-6));
      setDateTo(today);
    } else if (p === 'MONTH') {
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
    }
  };

  const inRange = (iso: string) => {
    const d = iso.slice(0, 10);
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    return true;
  };

  const activeOrders = useMemo(
    () =>
      orders.filter((o) => {
        if (o.status === 'CANCELADO' || o.status === 'COTIZACION') return false;
        if (channelFilter !== 'ALL' && o.channel !== channelFilter) return false;
        return inRange(o.created_at);
      }),
    [orders, dateFrom, dateTo, channelFilter]
  );

  const reportData = useMemo(() => {
    let revenue = 0;
    let collected = 0;
    let cost = 0;
    let receivables = 0;
    const byMethod: Record<string, number> = { EFECTIVO: 0, TRANSFERENCIA: 0, TARJETA: 0 };
    const byChannel: Record<string, { channel: string; orders: number; revenue: number; cost: number }> = {};
    const byProduct: Record<
      string,
      {
        productId: string;
        sku: string;
        name: string;
        category: string;
        units: number;
        revenue: number;
        cost: number;
      }
    > = {};

    activeOrders.forEach((o) => {
      revenue += o.total_amount;
      collected += o.paid_amount;
      receivables += Math.max(0, o.total_amount - o.paid_amount);
      byMethod[o.payment_method] = (byMethod[o.payment_method] || 0) + o.total_amount;

      if (!byChannel[o.channel]) {
        byChannel[o.channel] = { channel: o.channel, orders: 0, revenue: 0, cost: 0 };
      }
      byChannel[o.channel].orders += 1;
      byChannel[o.channel].revenue += o.total_amount;

      const orderCost = o.items.reduce((acc, it) => acc + it.unit_cost * it.quantity, 0);
      cost += orderCost;
      byChannel[o.channel].cost += orderCost;

      o.items.forEach((it) => {
        const prod = products.find((p) => p.id === it.product_id);
        const cat = categories.find((c) => c.id === prod?.category_id);
        if (!byProduct[it.product_id]) {
          byProduct[it.product_id] = {
            productId: it.product_id,
            sku: prod?.sku || 'N/A',
            name: prod?.name || it.product_id,
            category: cat?.name || 'General',
            units: 0,
            revenue: 0,
            cost: 0,
          };
        }
        byProduct[it.product_id].units += it.quantity;
        byProduct[it.product_id].revenue += it.unit_price * it.quantity;
        byProduct[it.product_id].cost += it.unit_cost * it.quantity;
      });
    });

    // Period expenses excluding reversed expenses (both flag and reversed ledger)
    const reversedExpenseRefs = new Set(
      ledger
        .filter((l) => l.reversed && l.category === 'GASTO')
        .map((l) => l.reference.toUpperCase())
    );
    const periodExpenses = expenses
      .filter(
        (e) =>
          !e.reversed &&
          !reversedExpenseRefs.has(e.id.toUpperCase()) &&
          inRange(e.created_at)
      )
      .reduce((s, e) => s + e.amount, 0);

    const periodWaste = movements
      .filter((m) => m.type === 'OUT_WASTE_MERMA' && !m.reversed && inRange(m.created_at))
      .reduce((s, m) => {
        const prod = products.find((p) => p.id === m.product_id);
        return s + Math.abs(m.quantity) * (prod?.cost_price ?? 0);
      }, 0);

    const monthlyDepreciation = assets.reduce((s, a) => s + a.monthly_depreciation, 0);
    const grossProfit = revenue - cost;
    const grossMarginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;
    const netProfit = revenue - cost - periodWaste - periodExpenses - monthlyDepreciation;
    const netMarginPct = revenue > 0 ? (netProfit / revenue) * 100 : 0;

    // IVA estimado (19% incluido en ventas)
    const ivaBase = Math.round(revenue / 1.19);
    const ivaAmount = revenue - ivaBase;

    const liquidity = accounts.reduce((s, a) => s + a.balance, 0);
    const inventoryCostValue = products.reduce((s, p) => s + p.stock_current * p.cost_price, 0);
    const inventorySaleValue = products.reduce(
      (s, p) => s + p.stock_current * p.base_sale_price,
      0
    );

    // Flujo de caja por cuenta a partir del libro diario (incluye devoluciones y contraasientos reales)
    const accountFlows = accounts.map((acc) => {
      let inflow = 0;
      let outflow = 0;
      ledger
        .filter((l) => inRange(l.date))
        .forEach((l) => {
          if (l.reversed && !ledger.some((rev) => rev.reference === `REV-${l.reference}`)) return;
          if (l.debit_account === acc.name) inflow += Math.max(0, l.amount);
          if (l.credit_account === acc.name) outflow += Math.max(0, l.amount);
        });
      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        inflow,
        outflow,
        netFlow: inflow - outflow,
        balance: acc.balance,
      };
    });

    const productRows = Object.values(byProduct)
      .map((r) => {
        const profit = r.revenue - r.cost;
        const marginPct = r.revenue > 0 ? (profit / r.revenue) * 100 : 0;
        return { ...r, profit, marginPct };
      })
      .sort((a, b) => b.profit - a.profit);

    const channelRows = Object.values(byChannel)
      .map((c) => ({
        ...c,
        profit: c.revenue - c.cost,
        avgTicket: c.orders > 0 ? c.revenue / c.orders : 0,
        sharePct: revenue > 0 ? (c.revenue / revenue) * 100 : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const methodChart = Object.entries(byMethod).map(([name, total]) => ({ name, total }));

    return {
      revenue,
      collected,
      cost,
      grossProfit,
      grossMarginPct,
      periodWaste,
      periodExpenses,
      monthlyDepreciation,
      netProfit,
      netMarginPct,
      ivaBase,
      ivaAmount,
      receivables,
      liquidity,
      inventoryCostValue,
      inventorySaleValue,
      methodChart,
      productRows,
      channelRows,
      accountFlows,
    };
  }, [activeOrders, products, categories, accounts, expenses, movements, assets, ledger, dateFrom, dateTo]);

  const handleExportCsv = () => {
    const headers = [
      'Folio',
      'Cliente',
      'Fecha',
      'Canal',
      'Estado',
      'Metodo Pago',
      'Total COP',
      'Pagado COP',
      'Saldo COP',
    ];
    const rows = activeOrders.map((o) => [
      o.folio,
      customers.find((c) => c.id === o.customer_id)?.name || 'Mostrador',
      o.created_at.slice(0, 10),
      o.channel,
      o.status,
      o.payment_method,
      o.total_amount,
      o.paid_amount,
      Math.max(0, o.total_amount - o.paid_amount),
    ]);
    downloadCsv('reporte_ventas_insignia_studio.csv', headers, rows);
  };

  const handleExportExcel = () => {
    const pnlHtml = `
      <h3>Estado de Resultados (P&L) — ${settings.businessName}</h3>
      <table border="1">
        <tr><th>Concepto</th><th>Monto COP</th></tr>
        <tr><td>Ingresos Confirmados</td><td>${reportData.revenue}</td></tr>
        <tr><td>Costo de Mercancía (COGS)</td><td>-${reportData.cost}</td></tr>
        <tr><td>Utilidad Bruta (${reportData.grossMarginPct.toFixed(1)}%)</td><td>${reportData.grossProfit}</td></tr>
        <tr><td>Mermas y Garantías</td><td>-${reportData.periodWaste}</td></tr>
        <tr><td>Gastos Operativos</td><td>-${reportData.periodExpenses}</td></tr>
        <tr><td>Depreciación Mensual</td><td>-${reportData.monthlyDepreciation}</td></tr>
        <tr><td><b>Utilidad Neta Real (${reportData.netMarginPct.toFixed(1)}%)</b></td><td><b>${reportData.netProfit}</b></td></tr>
        <tr><td>Base Gravable Estimada</td><td>${reportData.ivaBase}</td></tr>
        <tr><td>IVA 19% Estimado</td><td>${reportData.ivaAmount}</td></tr>
      </table><br/>`;

    const prodHtml = `
      <h3>Rentabilidad por Producto</h3>
      <table border="1">
        <thead><tr><th>SKU</th><th>Producto</th><th>Categoría</th><th>Unidades</th><th>Ingresos</th><th>Costo</th><th>Ganancia</th><th>Margen %</th></tr></thead>
        <tbody>${reportData.productRows
          .map(
            (r) =>
              `<tr><td>${r.sku}</td><td>${r.name}</td><td>${r.category}</td><td>${r.units}</td><td>${r.revenue}</td><td>${r.cost}</td><td>${r.profit}</td><td>${r.marginPct.toFixed(1)}%</td></tr>`
          )
          .join('')}</tbody>
      </table><br/>`;

    const ordersHtml = `
      <h3>Detalle de Ventas Confirmadas</h3>
      <table border="1">
        <thead><tr><th>Folio</th><th>Cliente</th><th>Fecha</th><th>Canal</th><th>Estado</th><th>Método</th><th>Total COP</th><th>Pagado COP</th></tr></thead>
        <tbody>${activeOrders
          .map((o) => {
            const cust = customers.find((c) => c.id === o.customer_id)?.name || 'Mostrador';
            return `<tr><td>${o.folio}</td><td>${cust}</td><td>${o.created_at.slice(0, 10)}</td><td>${o.channel}</td><td>${o.status}</td><td>${o.payment_method}</td><td>${o.total_amount}</td><td>${o.paid_amount}</td></tr>`;
          })
          .join('')}</tbody>
      </table>`;

    const html = `<html><head><meta charset="utf-8"/></head><body>${pnlHtml}${prodHtml}${ordersHtml}</body></html>`;
    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte_ejecutivo_insignia_${getLocalDateIso()}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header & Filters */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Reportes Ejecutivos y Rentabilidad
          </h2>
          <p className="text-xs text-zinc-500">
            Estado de Resultados (P&amp;L), rentabilidad por producto/canal, flujo de caja y exportación
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel Ejecutivo (.xls)
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Printer className="h-3.5 w-3.5" /> Imprimir / PDF
          </button>
        </div>
      </div>

      {/* Period Presets + Custom Dates + Channel Filter */}
      <div
        className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: 'Todo' },
              { id: 'TODAY', label: 'Hoy' },
              { id: '7D', label: 'Últimos 7 días' },
              { id: 'MONTH', label: 'Este mes' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                preset === p.id
                  ? 'bg-violet-600 text-white'
                  : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPreset('ALL');
            }}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-200"
            title="Desde"
          />
          <span className="text-zinc-500">→</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPreset('ALL');
            }}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-200"
            title="Hasta"
          />
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value as 'ALL' | SalesChannel)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-200"
          >
            <option value="ALL">Todos los canales</option>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="INSTAGRAM">Instagram</option>
            <option value="TIKTOK">TikTok</option>
            <option value="WEB">Web</option>
            <option value="TIENDA">Tienda física</option>
          </select>
        </div>
      </div>

      {/* Top Executive KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Ingresos Totales ({activeOrders.length} ped.)</p>
          <p className="mt-1 text-xl font-bold text-zinc-100">
            {formatMoney(reportData.revenue, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[10px] text-zinc-500">
            Cobrado:{' '}
            {formatMoney(reportData.collected, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Costo de Materia Prima (COGS)</p>
          <p className="mt-1 text-xl font-bold text-zinc-300">
            {formatMoney(reportData.cost, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[10px] text-zinc-500">
            Margen bruto: {reportData.grossMarginPct.toFixed(1)}%
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Utilidad Neta Real</p>
          <p
            className={`mt-1 text-xl font-bold ${
              reportData.netProfit >= 0 ? 'text-[#22C55E]' : 'text-red-400'
            }`}
          >
            {formatMoney(reportData.netProfit, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Margen neto: {reportData.netMarginPct.toFixed(1)}% · Gastos:{' '}
            {formatMoney(
              reportData.periodExpenses,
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
            {formatMoney(reportData.liquidity, settings.currency, settings.exchangeRateCopPerUsd)}
            <span className="text-zinc-500"> / </span>
            <span className="text-amber-400">
              {formatMoney(
                reportData.receivables,
                settings.currency,
                settings.exchangeRateCopPerUsd
              )}
            </span>
          </p>
          <p className="mt-1 text-[10px] text-zinc-500">
            Stock (costo):{' '}
            {formatMoney(
              reportData.inventoryCostValue,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}{' '}
            · Venta est.:{' '}
            {formatMoney(
              reportData.inventorySaleValue,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>
      </div>

      {/* Report Sub-tabs */}
      <div className="no-print flex flex-wrap gap-1.5">
        {(
          [
            { id: 'pnl', label: 'Estado de Resultados (P&L)' },
            { id: 'productos', label: `Rentabilidad por Producto (${reportData.productRows.length})` },
            { id: 'canales', label: 'Canales y Métodos de Pago' },
            { id: 'flujo', label: 'Flujo de Caja por Cuenta' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setReportTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              reportTab === t.id
                ? 'bg-[#3B1D22] text-[#F87171]'
                : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: P&L + IVA */}
      {reportTab === 'pnl' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div
            className="rounded-xl border p-5 lg:col-span-7"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <TrendingUp className="h-4 w-4 text-[#22C55E]" />
              Estado de Resultados (P&amp;L)
            </h3>
            <div className="divide-y divide-zinc-800/70 text-xs">
              <div className="flex justify-between py-2">
                <span className="text-zinc-300">Ingresos confirmados por ventas</span>
                <strong className="text-zinc-100">
                  {formatMoney(reportData.revenue, settings.currency, settings.exchangeRateCopPerUsd)}
                </strong>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-zinc-400">(-) Costo de mercancía vendida (COGS)</span>
                <span className="text-zinc-300">
                  -{formatMoney(reportData.cost, settings.currency, settings.exchangeRateCopPerUsd)}
                </span>
              </div>
              <div className="flex justify-between py-2 font-semibold">
                <span className="text-emerald-300">
                  (=) Utilidad Bruta ({reportData.grossMarginPct.toFixed(1)}%)
                </span>
                <span className="text-emerald-300">
                  {formatMoney(
                    reportData.grossProfit,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-zinc-400">(-) Mermas y reposiciones por garantía</span>
                <span className="text-red-400">
                  -{formatMoney(
                    reportData.periodWaste,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-zinc-400">(-) Gastos operativos efectivos</span>
                <span className="text-red-400">
                  -{formatMoney(
                    reportData.periodExpenses,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-zinc-400">(-) Depreciación mensual de maquinaria</span>
                <span className="text-amber-400">
                  -{formatMoney(
                    reportData.monthlyDepreciation,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between py-3 text-sm font-bold">
                <span className="text-zinc-100">
                  (=) Utilidad Neta Real ({reportData.netMarginPct.toFixed(1)}%)
                </span>
                <span className={reportData.netProfit >= 0 ? 'text-[#22C55E]' : 'text-red-400'}>
                  {formatMoney(
                    reportData.netProfit,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
            </div>
          </div>

          <div
            className="space-y-4 rounded-xl border p-5 lg:col-span-5"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="text-sm font-semibold text-zinc-100">
              Estimación Fiscal (IVA 19% Referencial)
            </h3>
            <p className="text-[11px] text-zinc-500">
              Desglose orientativo sobre los ingresos confirmados del período seleccionado.
            </p>
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#0D0E12] p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Base gravable estimada:</span>
                <strong className="text-zinc-100">
                  {formatMoney(reportData.ivaBase, settings.currency, settings.exchangeRateCopPerUsd)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">IVA 19% estimado:</span>
                <strong className="text-amber-400">
                  {formatMoney(
                    reportData.ivaAmount,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </strong>
              </div>
              <div className="flex justify-between border-t border-zinc-800 pt-2">
                <span className="text-zinc-300">Total facturado en período:</span>
                <strong className="text-[#22C55E]">
                  {formatMoney(reportData.revenue, settings.currency, settings.exchangeRateCopPerUsd)}
                </strong>
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-[#0D0E12] p-3.5 text-xs space-y-1.5">
              <p className="text-[11px] font-semibold text-zinc-300">Valoración de Inventario</p>
              <div className="flex justify-between">
                <span className="text-zinc-400">Valor a costo prom. pond.:</span>
                <span className="text-zinc-100">
                  {formatMoney(
                    reportData.inventoryCostValue,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Potencial de venta en stock:</span>
                <span className="text-emerald-400">
                  {formatMoney(
                    reportData.inventorySaleValue,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Profitability by Product */}
      {reportTab === 'productos' && (
        <div
          className="overflow-x-auto rounded-xl border"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="border-b border-zinc-800 px-4 py-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <Layers className="h-3.5 w-3.5 text-violet-400" />
              Rentabilidad por Producto (Ordenado por ganancia)
            </h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">SKU / Producto</th>
                <th className="px-4 py-2.5">Categoría</th>
                <th className="px-4 py-2.5 text-right">Uds</th>
                <th className="px-4 py-2.5 text-right">Ingresos</th>
                <th className="px-4 py-2.5 text-right">Costo</th>
                <th className="px-4 py-2.5 text-right">Ganancia</th>
                <th className="px-4 py-2.5 text-right">Margen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {reportData.productRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-zinc-500">
                    No hay ventas confirmadas en el período seleccionado.
                  </td>
                </tr>
              ) : (
                reportData.productRows.map((r) => (
                  <tr key={r.productId}>
                    <td className="px-4 py-2.5 font-medium text-zinc-100">
                      {r.name} <span className="text-zinc-500">({r.sku})</span>
                    </td>
                    <td className="px-4 py-2.5 text-zinc-400">{r.category}</td>
                    <td className="px-4 py-2.5 text-right text-zinc-200">{r.units}</td>
                    <td className="px-4 py-2.5 text-right text-zinc-100">
                      {formatMoney(r.revenue, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-zinc-400">
                      {formatMoney(r.cost, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#22C55E]">
                      {formatMoney(r.profit, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-violet-300">
                      {r.marginPct.toFixed(1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Channels & Payment Methods */}
      {reportTab === 'canales' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div
            className="rounded-xl border p-5 lg:col-span-6"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="mb-4 text-sm font-semibold text-zinc-100">Ventas por Método de Pago</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportData.methodChart}>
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

          <div
            className="overflow-x-auto rounded-xl border p-5 lg:col-span-6"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="mb-3 text-sm font-semibold text-zinc-100">
              Rentabilidad por Canal de Venta
            </h3>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="py-2">Canal</th>
                  <th className="py-2 text-right">Ped.</th>
                  <th className="py-2 text-right">Ingresos</th>
                  <th className="py-2 text-right">Ticket Prom.</th>
                  <th className="py-2 text-right">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {reportData.channelRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-zinc-500">
                      Sin ventas en el período.
                    </td>
                  </tr>
                ) : (
                  reportData.channelRows.map((c) => (
                    <tr key={c.channel}>
                      <td className="py-2 font-medium text-zinc-100">{c.channel}</td>
                      <td className="py-2 text-right text-zinc-300">{c.orders}</td>
                      <td className="py-2 text-right font-semibold text-[#22C55E]">
                        {formatMoney(c.revenue, settings.currency, settings.exchangeRateCopPerUsd)}
                      </td>
                      <td className="py-2 text-right text-zinc-300">
                        {formatMoney(
                          Math.round(c.avgTicket),
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </td>
                      <td className="py-2 text-right text-violet-300">
                        {c.sharePct.toFixed(1)}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Cash Flow by Account */}
      {reportTab === 'flujo' && (
        <div
          className="overflow-x-auto rounded-xl border"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="border-b border-zinc-800 px-4 py-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <Wallet className="h-3.5 w-3.5 text-[#22C55E]" />
              Flujo de Caja por Cuenta (Movimientos vigentes del período)
            </h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Cuenta</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5 text-right">Entradas</th>
                <th className="px-4 py-2.5 text-right">Salidas</th>
                <th className="px-4 py-2.5 text-right">Flujo Neto</th>
                <th className="px-4 py-2.5 text-right">Saldo Actual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {reportData.accountFlows.map((af) => (
                <tr key={af.id}>
                  <td className="px-4 py-2.5 font-medium text-zinc-100">{af.name}</td>
                  <td className="px-4 py-2.5 text-zinc-400">{af.type}</td>
                  <td className="px-4 py-2.5 text-right text-[#22C55E]">
                    +{formatMoney(af.inflow, settings.currency, settings.exchangeRateCopPerUsd)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-red-400">
                    -{formatMoney(af.outflow, settings.currency, settings.exchangeRateCopPerUsd)}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-semibold ${
                      af.netFlow >= 0 ? 'text-emerald-300' : 'text-red-400'
                    }`}
                  >
                    {af.netFlow >= 0 ? '+' : ''}
                    {formatMoney(af.netFlow, settings.currency, settings.exchangeRateCopPerUsd)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold text-zinc-100">
                    {formatMoney(af.balance, settings.currency, settings.exchangeRateCopPerUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
