import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Scale, RefreshCw, Target, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import { DecimalInputControl } from '../common/DecimalInputControl';

export const PuntoEquilibrioView: React.FC = () => {
  const { expenses, assets, products, orders, settings } = useStore();

  const realStats = useMemo(() => {
    const recurringExpenses = expenses
      .filter((e) => e.recurring)
      .reduce((s, e) => s + e.amount, 0);
    const allExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const monthlyDep = assets.reduce((s, a) => s + a.monthly_depreciation, 0);
    const fixedFromErp = (recurringExpenses || allExpenses) + monthlyDep;

    const avgPrice =
      products.length > 0
        ? Math.round(
            products.reduce((s, p) => s + p.base_sale_price, 0) / products.length
          )
        : 68000;
    const avgVarCost =
      products.length > 0
        ? Math.round(products.reduce((s, p) => s + p.cost_price, 0) / products.length)
        : 32000;

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonthOrders = orders.filter(
      (o) => o.status !== 'CANCELADO' && new Date(o.created_at) >= monthStart
    );
    const currentMonthSales = currentMonthOrders.reduce((s, o) => s + o.total_amount, 0);
    const currentMonthUnits = currentMonthOrders.reduce(
      (s, o) => s + o.items.reduce((a, it) => a + it.quantity, 0),
      0
    );

    return {
      fixedFromErp,
      avgPrice,
      avgVarCost,
      currentMonthSales,
      currentMonthUnits,
    };
  }, [expenses, assets, products, orders]);

  const [fixedCosts, setFixedCosts] = useState<number>(
    realStats.fixedFromErp > 0 ? realStats.fixedFromErp : 1200000
  );
  const [unitPrice, setUnitPrice] = useState<number>(realStats.avgPrice);
  const [unitVariableCost, setUnitVariableCost] = useState<number>(realStats.avgVarCost);

  const contributionMargin = unitPrice - unitVariableCost;
  const contributionRatio = unitPrice > 0 ? (contributionMargin / unitPrice) * 100 : 0;

  const exactBreakEvenUnits = contributionMargin > 0 ? fixedCosts / contributionMargin : 0;
  const breakEvenUnits = contributionMargin > 0 ? Math.ceil(exactBreakEvenUnits) : 0;
  const breakEvenRevenue =
    contributionMargin > 0 ? (fixedCosts / contributionMargin) * unitPrice : 0;

  const progressPct =
    breakEvenRevenue > 0
      ? Math.min(100, (realStats.currentMonthSales / breakEvenRevenue) * 100)
      : 0;

  const chartData = useMemo(() => {
    if (breakEvenUnits <= 0) return [];
    const maxUnits = Math.max(10, Math.ceil(breakEvenUnits * 2));
    const steps = 10;
    const stepSize = Math.max(1, Math.ceil(maxUnits / steps));
    const rows = [];
    for (let u = 0; u <= maxUnits; u += stepSize) {
      rows.push({
        unidades: u,
        ingresos: u * unitPrice,
        costosTotales: fixedCosts + u * unitVariableCost,
      });
    }
    return rows;
  }, [breakEvenUnits, unitPrice, unitVariableCost, fixedCosts]);

  const loadFromErp = () => {
    if (realStats.fixedFromErp > 0) setFixedCosts(realStats.fixedFromErp);
    setUnitPrice(realStats.avgPrice);
    setUnitVariableCost(realStats.avgVarCost);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Calculador de Punto de Equilibrio
          </h2>
          <p className="text-xs text-zinc-500">
            Calcula cuántas unidades y cuánto dinero necesitas vender al mes para cubrir costos sin pérdidas
          </p>
        </div>
        <button
          onClick={loadFromErp}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5 text-violet-400" />
          Cargar desde datos del ERP
        </button>
      </div>

      {/* Inputs + Main Results */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div
          className="space-y-4 rounded-xl border p-5 lg:col-span-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Scale className="h-4 w-4 text-violet-400" />
            Variables del Negocio
          </h3>

          <div className="space-y-4">
            <DecimalInputControl
              label="Costos Fijos Mensuales (Arriendo, servicios, depreciación)"
              value={fixedCosts}
              onChange={setFixedCosts}
              min={0}
              step={50000}
              sliderMax={5000000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Precio de Venta Promedio por Unidad"
              value={unitPrice}
              onChange={setUnitPrice}
              min={0}
              step={1000}
              sliderMax={300000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Costo Variable Unitario (Blanco + empaque + láser)"
              value={unitVariableCost}
              onChange={setUnitVariableCost}
              min={0}
              step={1000}
              sliderMax={200000}
              prefix="$"
              suffix="COP"
            />
          </div>

          <div className="space-y-1.5 border-t border-zinc-800 pt-3 text-xs">
            <div className="flex justify-between text-zinc-400">
              <span>Margen de contribución unitario:</span>
              <span
                className={`font-semibold ${
                  contributionMargin > 0 ? 'text-[#22C55E]' : 'text-red-400'
                }`}
              >
                {formatMoney(
                  contributionMargin,
                  settings.currency,
                  settings.exchangeRateCopPerUsd
                )}{' '}
                ({contributionRatio.toFixed(1)}%)
              </span>
            </div>
          </div>
        </div>

        {/* KPIs + Progress */}
        <div className="space-y-4 lg:col-span-7">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div
              className="rounded-xl border p-5"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <p className="text-xs text-zinc-400">Punto de Equilibrio (Unidades / mes)</p>
              <p className="mt-2 text-3xl font-bold text-violet-400">
                {contributionMargin > 0 ? `${breakEvenUnits} uds` : 'N/A'}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                {contributionMargin > 0
                  ? `Exacto: ${exactBreakEvenUnits.toFixed(2)} uds · ~${(breakEvenUnits / 30).toFixed(1)} uds/día`
                  : 'El precio debe ser mayor al costo variable'}
              </p>
            </div>

            <div
              className="rounded-xl border p-5"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <p className="text-xs text-zinc-400">Punto de Equilibrio (Ventas / mes)</p>
              <p className="mt-2 text-3xl font-bold text-[#22C55E]">
                {contributionMargin > 0
                  ? formatMoney(
                      breakEvenRevenue,
                      settings.currency,
                      settings.exchangeRateCopPerUsd
                    )
                  : 'Inalcanzable'}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Ingresos mínimos mensuales para utilidad $0
              </p>
            </div>
          </div>

          {/* Monthly Progress against Break-even */}
          <div
            className="rounded-xl border p-5 space-y-3"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
                <Target className="h-4 w-4 text-blue-400" />
                Avance este mes vs. Punto de Equilibrio
              </span>
              <span className="font-semibold text-zinc-200">
                {progressPct.toFixed(1)}%
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: progressPct >= 100 ? '#22C55E' : '#8B5CF6',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                Vendido este mes:{' '}
                <strong className="text-zinc-100">
                  {formatMoney(
                    realStats.currentMonthSales,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </strong>{' '}
                ({realStats.currentMonthUnits} uds)
              </span>
              {progressPct >= 100 ? (
                <span className="inline-flex items-center gap-1 font-medium text-[#22C55E]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> ¡Equilibrio superado! Ya estás en zona de ganancia
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" /> Faltan{' '}
                  {formatMoney(
                    Math.max(0, breakEvenRevenue - realStats.currentMonthSales),
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Break-even Chart */}
      <div
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="mb-1 text-sm font-semibold text-zinc-100">
          Gráfica de Cruce: Ingresos vs. Costos Totales
        </h3>
        <p className="mb-4 text-xs text-zinc-500">
          Donde la línea verde (Ingresos) cruza la línea roja (Costos Totales) alcanzas el punto de equilibrio
        </p>

        <div className="h-72 w-full">
          {chartData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">
              Ajusta un precio de venta mayor al costo variable para visualizar la gráfica.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#23262F" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="unidades"
                  stroke="#71717A"
                  fontSize={11}
                  tickFormatter={(u) => `${u} u`}
                />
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
                  labelFormatter={(u) => `${u} unidades`}
                  formatter={(v) =>
                    formatMoney(Number(v ?? 0), settings.currency, settings.exchangeRateCopPerUsd)
                  }
                />
                <Legend />
                <ReferenceLine
                  x={breakEvenUnits}
                  stroke="#8B5CF6"
                  strokeDasharray="4 4"
                  label={{
                    value: `Equilibrio (${breakEvenUnits}u)`,
                    fill: '#A78BFA',
                    fontSize: 11,
                    position: 'top',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="ingresos"
                  name="Ingresos Totales"
                  stroke="#22C55E"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="costosTotales"
                  name="Costos Totales"
                  stroke="#EF4444"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};
