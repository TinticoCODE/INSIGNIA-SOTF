import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Package, TrendingUp, AlertTriangle, Wallet, Target, Plus, Kanban } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import {
  canAccessSection,
  canViewFinancialMetrics,
  canViewSalesMetrics,
  canViewWorkshopMetrics,
} from '../../utils/permissions';
import { MiniGauge } from './MiniGauge';
import type { NavSection } from '../../types/erp';

type TimeRange = '1S' | '1M' | '6M' | 'YTD' | '1A' | 'Todo';
type RankingTab = 'sold' | 'profit' | 'low_stock';

interface DashboardViewProps {
  onNavigate?: (section: NavSection) => void;
  onStartQuote?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate, onStartQuote }) => {
  const { orders, products, categories, financialMetrics, settings } = useStore();
  const [range, setRange] = useState<TimeRange>('6M');
  const [comparePrev, setComparePrev] = useState(false);
  const [rankingTab, setRankingTab] = useState<RankingTab>('sold');

  const role = settings.userRole;
  const showFinance = canViewFinancialMetrics(role);
  const showSales = canViewSalesMetrics(role);
  const showWorkshop = canViewWorkshopMetrics(role);
  const canGoVentas = canAccessSection(role, 'ventas');
  const canGoProduccion = canAccessSection(role, 'produccion');
  const canGoInventario = canAccessSection(role, 'inventario');

  const effectiveRankingTab: RankingTab =
    rankingTab === 'profit' && !showFinance ? 'sold' : rankingTab;

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'CANCELADO' && o.status !== 'COTIZACION'),
    [orders]
  );

  // KPIs
  const kpis = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const monthSales = activeOrders
      .filter((o) => new Date(o.created_at) >= monthStart)
      .reduce((sum, o) => sum + o.total_amount, 0);

    const prevMonthSales = activeOrders
      .filter((o) => {
        const d = new Date(o.created_at);
        return d >= prevMonthStart && d < monthStart;
      })
      .reduce((sum, o) => sum + o.total_amount, 0);

    const salesDeltaPct =
      prevMonthSales > 0 ? ((monthSales - prevMonthSales) / prevMonthSales) * 100 : null;

    const totalCost =
      financialMetrics.cogs +
      financialMetrics.wasteLoss +
      financialMetrics.totalExpenses +
      financialMetrics.monthlyDepreciation;

    const inWorkshopOrders = activeOrders.filter((o) =>
      ['PENDIENTE_DISENO', 'DISENO_APROBADO', 'EN_GRABADO', 'CONTROL_CALIDAD', 'LISTO_ENTREGA'].includes(o.status)
    );
    const workshopValue = inWorkshopOrders.reduce((sum, o) => sum + o.total_amount, 0);

    const healthyCount = products.filter((p) => p.stock_current > p.stock_min).length;
    const stockHealthPct = products.length > 0 ? (healthyCount / products.length) * 100 : 100;
    const workshopLoadPct = Math.min(100, inWorkshopOrders.length * 18);
    const totalStockUnits = products.reduce((sum, p) => sum + p.stock_current, 0);
    const lowStockCount = products.filter((p) => p.stock_current <= p.stock_min).length;
    const quotesCount = orders.filter((o) => o.status === 'COTIZACION').length;

    return {
      monthSales,
      salesDeltaPct,
      netProfit: financialMetrics.realNetProfit,
      totalCost,
      marginPct: financialMetrics.realNetMarginPct,
      workshopValue,
      workshopCount: inWorkshopOrders.length,
      stockHealthPct,
      workshopLoadPct,
      totalStockUnits,
      lowStockCount,
      quotesCount,
      availableCash: financialMetrics.totalCash,
      totalExpenses: financialMetrics.totalExpenses,
      receivables: financialMetrics.receivables,
      goalPct:
        settings.monthlySalesGoalCop > 0
          ? Math.min(100, (monthSales / settings.monthlySalesGoalCop) * 100)
          : 0,
    };
  }, [activeOrders, orders, products, financialMetrics, settings.monthlySalesGoalCop]);

  // Main Area Chart Data
  const revenueSeries = useMemo(() => {
    const daysMap: Record<TimeRange, number> = {
      '1S': 7,
      '1M': 30,
      '6M': 180,
      YTD: 340,
      '1A': 365,
      Todo: 540,
    };
    const totalDays = daysMap[range];
    const buckets = range === '1S' ? 7 : range === '1M' ? 10 : 12;
    const step = Math.max(1, Math.floor(totalDays / buckets));
    const now = Date.now();

    const data = [];
    let cumulative = 0;
    for (let i = buckets - 1; i >= 0; i--) {
      const end = now - i * step * 86400000;
      const start = end - step * 86400000;
      const bucketOrders = activeOrders.filter((o) => {
        const t = new Date(o.created_at).getTime();
        return t >= start && t <= end;
      });
      const val = bucketOrders.reduce((s, o) => s + o.total_amount, 0);
      cumulative += val;
      const d = new Date(end);
      const label =
        range === '1S' || range === '1M'
          ? d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })
          : d.toLocaleDateString('es-MX', { month: 'short', year: '2-digit' });

      const displayVal = range === '1S' ? val : cumulative;
      data.push({
        label,
        ingresos: Math.round(displayVal),
        anterior: Math.round(displayVal * 0.84),
      });
    }
    return data;
  }, [activeOrders, range]);

  // Category Breakdown
  const categoryStats = useMemo(() => {
    const totalStockValue = products.reduce(
      (s, p) => s + p.stock_current * p.base_sale_price,
      0
    );
    const totalStockUnits = products.reduce((s, p) => s + p.stock_current, 0);
    return categories.map((cat) => {
      const catProducts = products.filter((p) => p.category_id === cat.id);
      const value = catProducts.reduce((s, p) => s + p.stock_current * p.base_sale_price, 0);
      const units = catProducts.reduce((s, p) => s + p.stock_current, 0);
      const pct = showFinance
        ? totalStockValue > 0
          ? Math.round((value / totalStockValue) * 100)
          : 0
        : totalStockUnits > 0
        ? Math.round((units / totalStockUnits) * 100)
        : 0;
      return { ...cat, value, units, pct };
    });
  }, [categories, products, showFinance]);

  // Ranking Data
  const rankingItems = useMemo(() => {
    const stats = products.map((p) => {
      let soldQty = 0;
      let profit = 0;
      activeOrders.forEach((o) => {
        o.items.forEach((it) => {
          if (it.product_id === p.id) {
            soldQty += it.quantity;
            profit += (it.unit_price - it.unit_cost) * it.quantity;
          }
        });
      });
      return { product: p, soldQty, profit };
    });

    if (effectiveRankingTab === 'sold') {
      return [...stats].sort((a, b) => b.soldQty - a.soldQty).slice(0, 6);
    }
    if (effectiveRankingTab === 'profit') {
      return [...stats].sort((a, b) => b.profit - a.profit).slice(0, 6);
    }
    return [...stats]
      .sort((a, b) => a.product.stock_current - b.product.stock_current)
      .slice(0, 6);
  }, [products, activeOrders, effectiveRankingTab]);

  const maxRankValue = useMemo(() => {
    if (rankingItems.length === 0) return 1;
    if (effectiveRankingTab === 'sold') return Math.max(1, ...rankingItems.map((i) => i.soldQty));
    if (effectiveRankingTab === 'profit') return Math.max(1, ...rankingItems.map((i) => i.profit));
    return Math.max(1, ...rankingItems.map((i) => i.product.stock_min * 2));
  }, [rankingItems, effectiveRankingTab]);

  return (
    <div className="space-y-5">
      {/* Row 1: 4 KPIs (adaptados al rol) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Ventas del mes (solo roles con ventas/finanzas) o Stock en unidades */}
        {showSales ? (
          <div
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              <span>Ventas del mes</span>
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {formatMoney(kpis.monthSales, settings.currency, settings.exchangeRateCopPerUsd)}
            </p>
            <p className="mt-1 flex items-center gap-1 text-xs font-medium">
              {kpis.salesDeltaPct === null ? (
                <span className="text-zinc-500">Sin datos para comparar</span>
              ) : (
                <span className={kpis.salesDeltaPct >= 0 ? 'text-[#22C55E]' : 'text-red-400'}>
                  <TrendingUp className="mr-1 inline h-3.5 w-3.5" />
                  {kpis.salesDeltaPct >= 0 ? '+' : ''}
                  {kpis.salesDeltaPct.toFixed(1)}% vs mes anterior
                </span>
              )}
            </p>
          </div>
        ) : (
          <div
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              <span>Unidades en stock</span>
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {kpis.totalStockUnits} uds
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {products.length} referencias activas
            </p>
          </div>
        )}

        {/* KPI 2: Utilidad real neta (solo roles financieros) o indicador operativo */}
        {showFinance ? (
          <div
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
              <span>Utilidad real neta</span>
            </div>
            <p
              className={`mt-2 text-2xl font-bold tracking-tight ${
                kpis.netProfit >= 0 ? 'text-[#22C55E]' : 'text-red-400'
              }`}
            >
              {kpis.netProfit >= 0 ? '+' : ''}
              {formatMoney(kpis.netProfit, settings.currency, settings.exchangeRateCopPerUsd)}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {kpis.marginPct.toFixed(1)}% margen neto (egresos:{' '}
              {formatMoney(kpis.totalCost, settings.currency, settings.exchangeRateCopPerUsd)})
            </p>
          </div>
        ) : showSales ? (
          <div
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-violet-400" />
              <span>Cotizaciones activas</span>
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {kpis.quotesCount}
            </p>
            <p className="mt-1 text-xs text-zinc-400">Pendientes de confirmar por cliente</p>
          </div>
        ) : (
          <div
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              <span>Alertas de stock bajo</span>
            </div>
            <p
              className={`mt-2 text-2xl font-bold tracking-tight ${
                kpis.lowStockCount > 0 ? 'text-amber-400' : 'text-[#22C55E]'
              }`}
            >
              {kpis.lowStockCount}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {kpis.lowStockCount > 0 ? 'Requieren reposición' : 'Todo el stock sobre mínimo'}
            </p>
          </div>
        )}

        {/* KPI 3: Pedidos en taller (monto solo si showSales; conteo para Producción) */}
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="h-2 w-2 rounded-full bg-[#8B5CF6]" />
            <span>{showWorkshop ? 'Pedidos en taller' : 'Órdenes activas'}</span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {showSales
              ? formatMoney(kpis.workshopValue, settings.currency, settings.exchangeRateCopPerUsd)
              : `${kpis.workshopCount} órdenes`}
          </p>
          <p className="mt-1 text-xs font-medium text-[#22C55E]">
            ▲ {kpis.workshopCount} órdenes activas hoy
          </p>
        </div>

        {/* KPI 4: Gauges */}
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="mb-2 text-xs text-zinc-400">Estado operativo</p>
          <div className="grid grid-cols-2 gap-2">
            <MiniGauge
              label="STOCK"
              value={kpis.stockHealthPct}
              statusText={kpis.stockHealthPct >= 70 ? 'Saludable' : 'Atención'}
              color={kpis.stockHealthPct >= 70 ? '#22C55E' : '#F59E0B'}
            />
            <MiniGauge
              label="TALLER"
              value={kpis.workshopLoadPct}
              statusText={kpis.workshopLoadPct > 75 ? 'Alta' : 'Óptima'}
              color={kpis.workshopLoadPct > 75 ? '#F59E0B' : '#22C55E'}
            />
          </div>
        </div>
      </div>

      {/* Row 1.5: Financial & Goal Strip + Quick Actions */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {showFinance && (
          <div
            className="flex items-center justify-between rounded-xl border px-4 py-3"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <p className="text-[11px] text-zinc-400">Dinero disponible</p>
              <p className="text-base font-bold text-[#22C55E]">
                {formatMoney(kpis.availableCash, settings.currency, settings.exchangeRateCopPerUsd)}
              </p>
            </div>
            <Wallet className="h-4 w-4 text-[#22C55E]" />
          </div>
        )}

        {showFinance && (
          <div
            className="flex items-center justify-between rounded-xl border px-4 py-3"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <p className="text-[11px] text-zinc-400">Por cobrar / Gastos</p>
              <p className="text-xs font-semibold text-amber-400">
                {formatMoney(kpis.receivables, settings.currency, settings.exchangeRateCopPerUsd)}{' '}
                <span className="text-zinc-500">/</span>{' '}
                <span className="text-red-400">
                  {formatMoney(kpis.totalExpenses, settings.currency, settings.exchangeRateCopPerUsd)}
                </span>
              </p>
            </div>
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          </div>
        )}

        {showSales && (
          <div
            className="rounded-xl border px-4 py-3"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 text-zinc-400">
                <Target className="h-3.5 w-3.5 text-violet-400" /> Meta mensual
              </span>
              <span className="font-semibold text-violet-300">{kpis.goalPct.toFixed(0)}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-violet-500"
                style={{ width: `${kpis.goalPct}%` }}
              />
            </div>
          </div>
        )}

        {(canGoVentas || canGoProduccion || canGoInventario) && (
          <div
            className="flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2.5"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            {canGoVentas && (
              <button
                onClick={() => onNavigate?.('ventas')}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500"
              >
                <Plus className="h-3 w-3" /> Venta
              </button>
            )}
            {canGoProduccion && (
              <button
                onClick={() => onNavigate?.('produccion')}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-zinc-700 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
              >
                <Kanban className="h-3 w-3" /> Kanban
              </button>
            )}
            {canGoVentas && (
              <button
                onClick={() => (onStartQuote ? onStartQuote() : onNavigate?.('ventas'))}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-zinc-700 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
              >
                <Plus className="h-3 w-3" /> Cotizar
              </button>
            )}
            {!canGoVentas && canGoInventario && (
              <button
                onClick={() => onNavigate?.('inventario')}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-zinc-700 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
              >
                <Package className="h-3 w-3" /> Inventario
              </button>
            )}
          </div>
        )}
      </div>

      {/* Row 2: Main Area Chart (solo si showSales) */}
      {showSales && (
      <div
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Evolución de Ingresos
            </h2>
            <p className="text-xs text-zinc-500">
              Ventas acumuladas y comparativa de periodo
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setComparePrev((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                comparePrev
                  ? 'border-violet-500/50 bg-violet-500/15 text-violet-300'
                  : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              vs periodo anterior
            </button>
            <div className="flex items-center rounded-lg border border-zinc-800 bg-[#0D0E12]/60 p-0.5">
              {(['1S', '1M', '6M', 'YTD', '1A', 'Todo'] as TimeRange[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    range === r
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={revenueSeries} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="violetGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#23262F" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="#71717A"
                fontSize={11}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke="#71717A"
                fontSize={11}
                tickLine={false}
                axisLine={false}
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
                  color: '#F4F4F5',
                }}
                formatter={(value) =>
                  formatMoney(Number(value ?? 0), settings.currency, settings.exchangeRateCopPerUsd)
                }
              />
              {comparePrev && (
                <Area
                  type="monotone"
                  dataKey="anterior"
                  name="Periodo anterior"
                  stroke="#52525B"
                  strokeDasharray="4 4"
                  fill="none"
                  strokeWidth={1.5}
                />
              )}
              <Area
                type="monotone"
                dataKey="ingresos"
                name="Ingresos"
                stroke="#8B5CF6"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#violetGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
      )}

      {/* Row 3: Bottom 2 columns (60% / 40%) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left 60% (7 cols) */}
        <div
          className="rounded-xl border p-5 lg:col-span-7"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-4">
            <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Inventario por Categoría
            </h3>
            <p className="text-xs text-zinc-500">
              {showFinance
                ? 'Valoración de blancos y tendencia de rotación'
                : 'Distribución de unidades en inventario por categoría'}
            </p>
          </div>

          <div className={`grid grid-cols-1 gap-6 ${showFinance ? 'md:grid-cols-2' : ''}`}>
            <div className="space-y-3">
              {categoryStats.map((cat) => (
                <div key={cat.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {cat.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {showFinance
                          ? formatMoney(cat.value, settings.currency, settings.exchangeRateCopPerUsd)
                          : `${cat.units} uds`}
                      </span>
                      <span className="w-8 text-right text-zinc-500">{cat.pct}%</span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${cat.pct}%`, backgroundColor: cat.color }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {showFinance && (
              <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={revenueSeries.slice(-6)}>
                  <CartesianGrid stroke="#23262F" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#71717A"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="#71717A"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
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
                    formatter={(value) =>
                      formatMoney(Number(value ?? 0), settings.currency, settings.exchangeRateCopPerUsd)
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="ingresos"
                    stroke="#3B82F6"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            )}
          </div>
        </div>

        {/* Right 40% (5 cols) */}
        <div
          className="rounded-xl border p-5 lg:col-span-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              Ranking de Productos
            </h3>
            <div className="flex rounded-lg border border-zinc-800 bg-[#0D0E12]/60 p-0.5 text-[11px]">
              {(
                [
                  { id: 'sold', label: 'Más vendidos', visible: true },
                  { id: 'profit', label: 'Mayor ganancia', visible: showFinance },
                  { id: 'low_stock', label: 'Stock bajo', visible: true },
                ] as const
              )
                .filter((t) => t.visible)
                .map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setRankingTab(t.id)}
                    className={`rounded-md px-2 py-1 font-medium transition-colors ${
                      effectiveRankingTab === t.id
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
            </div>
          </div>

          <div className="space-y-3">
            {rankingItems.map(({ product, soldQty, profit }) => {
              const isLow = product.stock_current <= product.stock_min;
              const ratio =
                effectiveRankingTab === 'sold'
                  ? (soldQty / maxRankValue) * 100
                  : effectiveRankingTab === 'profit'
                  ? (profit / maxRankValue) * 100
                  : Math.min(100, (product.stock_current / maxRankValue) * 100);

              return (
                <div key={product.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          isLow
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-blue-500/15 text-blue-400'
                        }`}
                      >
                        {isLow ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : (
                          <Package className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                          {product.name}
                        </p>
                        <p className="text-[10px] text-zinc-500">{product.sku}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {effectiveRankingTab === 'sold' && `${soldQty} uds`}
                        {effectiveRankingTab === 'profit' &&
                          showFinance &&
                          formatMoney(profit, settings.currency, settings.exchangeRateCopPerUsd)}
                        {effectiveRankingTab === 'low_stock' && (
                          <span className={isLow ? 'text-amber-400' : 'text-zinc-300'}>
                            {product.stock_current} / {product.stock_min} mín
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, ratio)}%`,
                        backgroundColor:
                          effectiveRankingTab === 'low_stock' && isLow ? '#F59E0B' : '#3B82F6',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
