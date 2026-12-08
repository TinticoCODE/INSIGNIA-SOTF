import React, { useMemo, useState } from 'react';
import {
  Wallet,
  ArrowLeftRight,
  Plus,
  BookOpen,
  Cpu,
  Lock,
  Unlock,
  Landmark,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatDateShort, formatMoney } from '../../utils/format';
import { DecimalInputControl } from '../common/DecimalInputControl';
import type { Expense } from '../../types/erp';
import type { ReconciliationIssue } from '../../utils/financeEngine';

export const FinanzasView: React.FC = () => {
  const {
    accounts,
    expenses,
    assets,
    ledger,
    financialMetrics,
    settings,
    updateSettings,
    addExpense,
    toggleClosedPeriod,
    addAsset,
    injectCapital,
    transferBetweenAccounts,
    reverseLedgerEntry,
    resolveReconciliationIssue,
  } = useStore();

  const [tab, setTab] = useState<'cuentas' | 'gastos' | 'activos' | 'libro'>('cuentas');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerCatFilter, setLedgerCatFilter] = useState('ALL');
  const [ledgerPage, setLedgerPage] = useState(1);
  const LEDGER_PAGE_SIZE = 25;
  const [reverseTargetId, setReverseTargetId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('Corrección contable');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [resolveIssue, setResolveIssue] = useState<ReconciliationIssue | null>(null);
  const [resolveReason, setResolveReason] = useState('Conciliación aprobada por administración');
  const [resolveMode, setResolveMode] = useState<
    'REFUND' | 'KEEP_PENALTY' | 'SYNC_COLORS_TO_PHYSICAL' | 'SYNC_PHYSICAL_TO_COLORS'
  >('REFUND');

  // Expense form
  const [expDesc, setExpDesc] = useState('');
  const [expCat, setExpCat] = useState<Expense['category']>('OTROS');
  const [expAmount, setExpAmount] = useState(50000);
  const [expAccId, setExpAccId] = useState(accounts[0]?.id || 'acc-caja');
  const [expRecurring, setExpRecurring] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);
  const [periodInput, setPeriodInput] = useState(() => new Date().toISOString().slice(0, 7));
  const [periodFeedback, setPeriodFeedback] = useState<string | null>(null);

  // Transfer form
  const [fromId, setFromId] = useState(accounts[0]?.id || 'acc-caja');
  const [toId, setToId] = useState(accounts[1]?.id || 'acc-banco');
  const [trAmount, setTrAmount] = useState(100000);

  // Capital injection form
  const [capAccId, setCapAccId] = useState(accounts[1]?.id || accounts[0]?.id || 'acc-banco');
  const [capAmount, setCapAmount] = useState(500000);
  const [capNotes, setCapNotes] = useState('Aporte desde cuenta personal');
  const [capFeedback, setCapFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [trFeedback, setTrFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Asset form
  const [assetName, setAssetName] = useState('');
  const [assetValue, setAssetValue] = useState(7200000);
  const [assetMonths, setAssetMonths] = useState(60);

  const summary = useMemo(() => {
    const totalAssets = assets.reduce((s, a) => s + a.purchase_value, 0);
    const recoveryPct =
      settings.initialCapitalCop > 0
        ? Math.min(100, (financialMetrics.recognizedRevenue / settings.initialCapitalCop) * 100)
        : 0;

    return {
      totalCash: financialMetrics.totalCash,
      totalExpenses: financialMetrics.totalExpenses,
      accountsReceivable: financialMetrics.receivables,
      totalRecognizedRevenue: financialMetrics.recognizedRevenue,
      recognizedCost: financialMetrics.cogs,
      wasteLoss: financialMetrics.wasteLoss,
      grossProfit: financialMetrics.grossProfit,
      realNetProfit: financialMetrics.realNetProfit,
      realNetMarginPct: financialMetrics.realNetMarginPct,
      monthlyDep: financialMetrics.monthlyDepreciation,
      totalAssets,
      recoveryPct,
    };
  }, [financialMetrics, assets, settings.initialCapitalCop]);

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDesc || expAmount <= 0) return;
    setExpError(null);
    const res = addExpense({
      description: expDesc,
      category: expCat,
      amount: expAmount,
      account_id: expAccId,
      recurring: expRecurring,
    });
    if (!res.ok) {
      setExpError(res.error || 'No se pudo registrar el gasto.');
      return;
    }
    setExpDesc('');
  };

  const handleTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    setTrFeedback(null);
    const res = transferBetweenAccounts(fromId, toId, trAmount, 'Transferencia interna entre cuentas');
    if (!res.ok) {
      setTrFeedback({ ok: false, msg: res.error || 'No se pudo ejecutar la transferencia.' });
    } else {
      setTrFeedback({ ok: true, msg: 'Transferencia ejecutada y registrada en Libro Diario.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Módulo Financiero y Doble Partida
          </h2>
          <p className="text-xs text-zinc-500">
            Flujo de caja, cuentas, gastos operativos, activos y trazabilidad contable
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'cuentas', label: 'Cuentas y Caja' },
              { id: 'gastos', label: 'Gastos Operativos' },
              { id: 'activos', label: 'Activos y Depreciación' },
              { id: 'libro', label: 'Libro Diario (Doble Partida)' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                tab === t.id
                  ? 'bg-[#3B1D22] text-[#F87171]'
                  : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top Financial Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Dinero Disponible (Liquidez)</p>
          <p className="mt-1 text-xl font-bold text-[#22C55E]">
            {formatMoney(summary.totalCash, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Capital aportado:{' '}
            {formatMoney(
              settings.initialCapitalCop,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Cuentas por Cobrar</p>
          <p className="mt-1 text-xl font-bold text-amber-400">
            {formatMoney(
              summary.accountsReceivable,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Saldos pendientes de clientes</p>
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Gastos Operativos</p>
          <p className="mt-1 text-xl font-bold text-red-400">
            {formatMoney(summary.totalExpenses, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Depreciación/mes:{' '}
            {formatMoney(summary.monthlyDep, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Utilidad Real Neta</p>
          <p
            className={`mt-1 text-xl font-bold ${
              summary.realNetProfit >= 0 ? 'text-[#22C55E]' : 'text-red-400'
            }`}
          >
            {formatMoney(summary.realNetProfit, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Margen neto: {summary.realNetMarginPct.toFixed(1)}% (tras costos, gastos y deprec.)
          </p>
        </div>
      </div>

      {/* Estado de Resultados / Utilidad Real */}
      <div
        className="grid grid-cols-2 gap-3 rounded-xl border p-4 text-xs sm:grid-cols-6"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <p className="text-zinc-500">Ingresos confirmados</p>
          <p className="font-semibold text-zinc-100">
            {formatMoney(summary.totalRecognizedRevenue, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div>
          <p className="text-zinc-500">− Costo mercancía</p>
          <p className="font-semibold text-zinc-300">
            {formatMoney(summary.recognizedCost, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div>
          <p className="text-zinc-500">− Mermas</p>
          <p className="font-semibold text-red-400">
            {formatMoney(summary.wasteLoss, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div>
          <p className="text-zinc-500">− Gastos operativos</p>
          <p className="font-semibold text-red-400">
            {formatMoney(summary.totalExpenses, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div>
          <p className="text-zinc-500">− Depreciación/mes</p>
          <p className="font-semibold text-amber-400">
            {formatMoney(summary.monthlyDep, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
        <div>
          <p className="text-zinc-500">= Utilidad Real</p>
          <p className={`font-bold ${summary.realNetProfit >= 0 ? 'text-[#22C55E]' : 'text-red-400'}`}>
            {formatMoney(summary.realNetProfit, settings.currency, settings.exchangeRateCopPerUsd)}
          </p>
        </div>
      </div>

      {/* Automatic Accounting Reconciliation Status */}
      {financialMetrics.issues.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#22C55E]" />
          <span>
            <strong>Conciliación Automática OK:</strong> Caja, inventario, pedidos y fondos cuadran sin inconsistencias.
          </span>
        </div>
      ) : (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <p className="flex items-center gap-1.5 font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Alertas de Conciliación ({financialMetrics.issues.length})
          </p>
          {financialMetrics.issues.map((iss) => (
            <div
              key={iss.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D0E12]/60 px-3 py-2 text-[11px]"
            >
              <span>• {iss.message}</span>
              <button
                onClick={() => {
                  setResolveIssue(iss);
                  setResolveMode(
                    iss.kind === 'COLOR_MISMATCH' ? 'SYNC_COLORS_TO_PHYSICAL' : 'REFUND'
                  );
                }}
                className="rounded-md bg-amber-500/20 px-2.5 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/30"
              >
                Resolver inconsistencia
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'cuentas' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="rounded-xl border p-4"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>{acc.type}</span>
                    <Wallet className="h-3.5 w-3.5 text-violet-400" />
                  </div>
                  <p className="mt-1 text-xs font-semibold text-zinc-100">{acc.name}</p>
                  <p className="mt-2 text-lg font-bold text-[#22C55E]">
                    {formatMoney(acc.balance, settings.currency, settings.exchangeRateCopPerUsd)}
                  </p>
                </div>
              ))}
            </div>

            {/* Cash Register Open/Close */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <p className="text-xs font-semibold text-zinc-100">
                  Control de Caja Taller ({settings.cashRegisterOpen ? 'ABIERTA' : 'CERRADA'})
                </p>
                <p className="text-[11px] text-zinc-400">
                  Base de apertura:{' '}
                  {formatMoney(
                    settings.cashRegisterOpeningAmount,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </p>
              </div>
              <button
                onClick={() => updateSettings({ cashRegisterOpen: !settings.cashRegisterOpen })}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  settings.cashRegisterOpen
                    ? 'bg-amber-500/15 text-amber-400 border border-amber-500/40'
                    : 'bg-[#22C55E] text-zinc-950'
                }`}
              >
                {settings.cashRegisterOpen ? (
                  <>
                    <Lock className="h-3.5 w-3.5" /> Cerrar Caja
                  </>
                ) : (
                  <>
                    <Unlock className="h-3.5 w-3.5" /> Abrir Caja
                  </>
                )}
              </button>
            </div>

            {/* Monthly Accounting Period Closure */}
            <div
              className="space-y-3 rounded-xl border p-4"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-zinc-100">
                    Cierre Contable Mensual (Bloqueo de Período)
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Impide reversiones, gastos o cancelaciones sobre meses cerrados
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={periodInput}
                    onChange={(e) => setPeriodInput(e.target.value)}
                    className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const res = toggleClosedPeriod(periodInput);
                      setPeriodFeedback(
                        res.ok
                          ? (settings.closedPeriods || []).includes(periodInput)
                            ? `Período ${periodInput} reabierto.`
                            : `Período ${periodInput} cerrado contablemente.`
                          : res.error || 'No se pudo actualizar el período.'
                      );
                      setTimeout(() => setPeriodFeedback(null), 4000);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      (settings.closedPeriods || []).includes(periodInput)
                        ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {(settings.closedPeriods || []).includes(periodInput) ? (
                      <>
                        <Unlock className="h-3.5 w-3.5" /> Reabrir Período
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5" /> Cerrar Período
                      </>
                    )}
                  </button>
                </div>
              </div>
              {periodFeedback && (
                <p className="text-[11px] text-amber-300">{periodFeedback}</p>
              )}
              {(settings.closedPeriods || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(settings.closedPeriods || []).map((p) => (
                    <span
                      key={p}
                      className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300"
                    >
                      <Lock className="h-2.5 w-2.5" /> {p} cerrado
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right column: Capital Injection + Transfer */}
          <div className="space-y-4 lg:col-span-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setCapFeedback(null);
                const res = injectCapital(capAccId, capAmount, capNotes);
                if (!res.ok) {
                  setCapFeedback({ ok: false, msg: res.error || 'No se pudo registrar el aporte.' });
                } else {
                  setCapFeedback({ ok: true, msg: 'Capital inyectado y registrado en Libro Diario.' });
                }
              }}
              className="space-y-3 rounded-xl border border-emerald-500/30 p-4"
              style={{ backgroundColor: 'var(--bg-card)' }}
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Landmark className="h-4 w-4 text-[#22C55E]" /> Inyectar Capital (Cuenta Personal)
              </h3>
              <p className="text-[11px] text-zinc-400">
                Suma liquidez a la cuenta destino, actualiza el capital invertido y crea asiento contable.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  value={capAccId}
                  onChange={(e) => setCapAccId(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-xs text-zinc-100"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Destino: {a.name}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Nota / concepto"
                  value={capNotes}
                  onChange={(e) => setCapNotes(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-xs text-zinc-100"
                />
              </div>
              <DecimalInputControl
                label="Monto a inyectar"
                value={capAmount}
                onChange={setCapAmount}
                min={0}
                step={50000}
                sliderMax={10000000}
                prefix="$"
                suffix="COP"
              />
              {capFeedback && (
                <p
                  className={`rounded-lg border px-3 py-2 text-[11px] font-medium ${
                    capFeedback.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-[#22C55E]'
                      : 'border-red-500/40 bg-red-500/10 text-red-300'
                  }`}
                >
                  {capFeedback.msg}
                </p>
              )}
              <button
                type="submit"
                className="w-full rounded-lg bg-[#22C55E] py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Inyectar Capital al Negocio
              </button>
            </form>

            {/* Transfer Form */}
            <form
              onSubmit={handleTransfer}
              className="space-y-3 rounded-xl border p-4"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <ArrowLeftRight className="h-4 w-4 text-blue-400" /> Transferir entre Cuentas
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={fromId}
                  onChange={(e) => setFromId(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-xs text-zinc-100"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      De: {a.name}
                    </option>
                  ))}
                </select>
                <select
                  value={toId}
                  onChange={(e) => setToId(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-xs text-zinc-100"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      A: {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <DecimalInputControl
                label="Monto a transferir"
                value={trAmount}
                onChange={setTrAmount}
                min={0}
                step={10000}
                sliderMax={2000000}
                prefix="$"
                suffix="COP"
              />
              {trFeedback && (
                <p
                  className={`rounded-lg border px-3 py-2 text-[11px] font-medium ${
                    trFeedback.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-[#22C55E]'
                      : 'border-red-500/40 bg-red-500/10 text-red-300'
                  }`}
                >
                  {trFeedback.msg}
                </p>
              )}
              <button
                type="submit"
                className="w-full rounded-lg bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Ejecutar Transferencia
              </button>
            </form>
          </div>
        </div>
      )}

      {tab === 'gastos' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddExpense}
            className="space-y-3 rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                placeholder="Descripción del gasto"
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
              <select
                value={expCat}
                onChange={(e) => setExpCat(e.target.value as Expense['category'])}
                className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              >
                <option value="ARRIENDO">Arriendo</option>
                <option value="ENERGIA">Energía Eléctrica</option>
                <option value="PUBLICIDAD">Publicidad</option>
                <option value="MANTENIMIENTO">Mantenimiento</option>
                <option value="NOMINA">Nómina</option>
                <option value="OTROS">Otros</option>
              </select>
              <select
                value={expAccId}
                onChange={(e) => setExpAccId(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <DecimalInputControl
              label="Monto del gasto"
              value={expAmount}
              onChange={setExpAmount}
              min={0}
              step={5000}
              sliderMax={2000000}
              prefix="$"
              suffix="COP"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-400">
                <input
                  type="checkbox"
                  checked={expRecurring}
                  onChange={(e) => setExpRecurring(e.target.checked)}
                />
                Gasto recurrente mensual
              </label>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950"
              >
                <Plus className="h-3.5 w-3.5" /> Registrar Gasto
              </button>
            </div>
            {expError && (
              <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {expError}
              </p>
            )}
          </form>

          <div
            className="overflow-x-auto rounded-xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3 text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {expenses.map((ex) => {
                  const isReversed =
                    Boolean(ex.reversed) ||
                    ledger.some(
                      (l) =>
                        l.reversed &&
                        l.category === 'GASTO' &&
                        l.reference.toUpperCase() === ex.id.toUpperCase()
                    );
                  return (
                    <tr key={ex.id} className={isReversed ? 'opacity-50' : ''}>
                      <td className="px-4 py-3 text-zinc-400">{formatDateShort(ex.created_at)}</td>
                      <td className="px-4 py-3 font-medium text-zinc-100">
                        <span className={isReversed ? 'line-through' : ''}>{ex.description}</span>
                        {isReversed && (
                          <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            Revertido
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-zinc-300">{ex.category}</td>
                      <td className="px-4 py-3 text-zinc-400">
                        {ex.recurring ? 'Recurrente' : 'Único'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold ${
                          isReversed ? 'text-zinc-500 line-through' : 'text-red-400'
                        }`}
                      >
                        -{formatMoney(ex.amount, settings.currency, settings.exchangeRateCopPerUsd)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'activos' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!assetName.trim() || assetValue <= 0) return;
              addAsset({
                name: assetName.trim(),
                purchase_value: assetValue,
                useful_life_months: Math.max(1, assetMonths),
              });
              setAssetName('');
            }}
            className="grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <input
              required
              placeholder="Ej. Grabadora Láser Fibra 30W"
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100 sm:col-span-2"
            />
            <div className="sm:col-span-2">
              <DecimalInputControl
                label="Valor compra"
                value={assetValue}
                onChange={setAssetValue}
                min={0}
                step={50000}
                sliderMax={15000000}
                prefix="$"
                suffix="COP"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                placeholder="Meses vida útil"
                value={assetMonths}
                onChange={(e) => setAssetMonths(Number(e.target.value))}
                className="w-1/2 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
              <button
                type="submit"
                className="w-1/2 rounded-lg bg-[#22C55E] px-3 py-2 text-xs font-semibold text-zinc-950"
              >
                + Registrar
              </button>
            </div>
          </form>

          {assets.length === 0 ? (
            <p className="rounded-xl border border-zinc-800 bg-[#16181D] p-6 text-center text-xs text-zinc-500">
              No hay maquinaria o activos registrados aún. Registra tu grabadora láser arriba para calcular su depreciación mensual.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {assets.map((ast) => (
                <div
                  key={ast.id}
                  className="rounded-xl border p-4 space-y-2"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-violet-400" />
                    <h4 className="text-sm font-semibold text-zinc-100">{ast.name}</h4>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 text-xs">
                    <div>
                      <p className="text-zinc-500">Valor compra</p>
                      <p className="font-semibold text-zinc-200">
                        {formatMoney(
                          ast.purchase_value,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-500">Vida útil</p>
                      <p className="font-semibold text-zinc-200">{ast.useful_life_months} meses</p>
                    </div>
                    <div>
                      <p className="text-zinc-500">Depreciación / mes</p>
                      <p className="font-semibold text-amber-400">
                        {formatMoney(
                          ast.monthly_depreciation,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'libro' && (() => {
        const filteredLedger = ledger.filter((l) => {
          if (ledgerCatFilter !== 'ALL' && l.category !== ledgerCatFilter) return false;
          const q = ledgerSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            l.reference.toLowerCase().includes(q) ||
            l.description.toLowerCase().includes(q) ||
            l.debit_account.toLowerCase().includes(q) ||
            l.credit_account.toLowerCase().includes(q)
          );
        });
        const totalLedgerPages = Math.max(1, Math.ceil(filteredLedger.length / LEDGER_PAGE_SIZE));
        const safeLedgerPage = Math.min(ledgerPage, totalLedgerPages);
        const paginatedLedger = filteredLedger.slice(
          (safeLedgerPage - 1) * LEDGER_PAGE_SIZE,
          safeLedgerPage * LEDGER_PAGE_SIZE
        );
        return (
          <div
            className="overflow-x-auto rounded-xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-violet-400" />
                <h3 className="text-xs font-semibold text-zinc-100">
                  Asientos Contables (Doble Partida · {filteredLedger.length})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={ledgerSearch}
                  onChange={(e) => {
                    setLedgerSearch(e.target.value);
                    setLedgerPage(1);
                  }}
                  placeholder="Filtrar referencia, cuenta o concepto..."
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-100"
                />
                <select
                  value={ledgerCatFilter}
                  onChange={(e) => {
                    setLedgerCatFilter(e.target.value);
                    setLedgerPage(1);
                  }}
                  className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-1 text-xs text-zinc-200"
                >
                  <option value="ALL">Todas las categorías</option>
                  <option value="VENTA">Venta</option>
                  <option value="ANTICIPO">Anticipo</option>
                  <option value="GASTO">Gasto</option>
                  <option value="COMPRA">Compra</option>
                  <option value="CAPITAL">Capital</option>
                  <option value="UTILIDAD">Utilidad</option>
                  <option value="REVERSION">Reversión</option>
                </select>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Referencia</th>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-4 py-3">Débito</th>
                  <th className="px-4 py-3">Crédito</th>
                  <th className="px-4 py-3 text-right">Monto</th>
                  <th className="px-4 py-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {paginatedLedger.map((l) => (
                  <tr key={l.id} className={l.reversed ? 'opacity-50' : ''}>
                    <td className="px-4 py-3 text-zinc-400">{formatDateShort(l.date)}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-300">{l.reference}</td>
                    <td className="px-4 py-3 text-zinc-100">{l.description}</td>
                    <td className="px-4 py-3 text-[#22C55E]">{l.debit_account}</td>
                    <td className="px-4 py-3 text-blue-400">{l.credit_account}</td>
                    <td className="px-4 py-3 text-right font-semibold text-zinc-100">
                      {formatMoney(l.amount, settings.currency, settings.exchangeRateCopPerUsd)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {l.reversed ? (
                        <span className="text-[10px] text-zinc-500">Revertido</span>
                      ) : l.category === 'REVERSION' ? (
                        <span className="text-[10px] text-amber-400">Reversión</span>
                      ) : (
                        <button
                          onClick={() => setReverseTargetId(l.id)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                        >
                          <RotateCcw className="h-3 w-3" /> Revertir
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredLedger.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 py-2.5 text-[11px] text-zinc-400">
                <span>
                  Mostrando {(safeLedgerPage - 1) * LEDGER_PAGE_SIZE + 1}–
                  {Math.min(safeLedgerPage * LEDGER_PAGE_SIZE, filteredLedger.length)} de{' '}
                  <strong className="text-zinc-200">{filteredLedger.length}</strong> asiento(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeLedgerPage <= 1}
                    onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <span className="text-zinc-300">
                    Página {safeLedgerPage} / {totalLedgerPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeLedgerPage >= totalLedgerPages}
                    onClick={() => setLedgerPage((p) => Math.min(totalLedgerPages, p + 1))}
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

      {/* Resolve Reconciliation Issue Modal */}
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
            <h3 className="text-sm font-semibold text-amber-300">Resolver Inconsistencia</h3>
            <p className="rounded-lg bg-[#0D0E12] p-2.5 text-[11px] text-zinc-300">
              {resolveIssue.message}
            </p>
            {resolveIssue.kind === 'CANCELLED_PAID' && (
              <div>
                <label className="mb-1 block text-zinc-400">Acción financiera</label>
                <select
                  value={resolveMode}
                  onChange={(e) => setResolveMode(e.target.value as 'REFUND' | 'KEEP_PENALTY')}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                >
                  <option value="REFUND">Reembolsar dinero al cliente (descuenta de cuenta)</option>
                  <option value="KEEP_PENALTY">Aprobar retención/penalidad y cerrar saldo</option>
                </select>
              </div>
            )}
            {resolveIssue.kind === 'COLOR_MISMATCH' && (
              <div>
                <label className="mb-1 block text-zinc-400">Cómo conciliar inventario</label>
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

      {/* Reversal Modal */}
      {reverseTargetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setReverseError(null);
              const res = reverseLedgerEntry(reverseTargetId, reverseReason);
              if (!res.ok) {
                setReverseError(res.error || 'No se pudo revertir el asiento.');
                return;
              }
              setReverseTargetId(null);
            }}
            className="w-full max-w-sm space-y-3 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100"
          >
            <h3 className="text-sm font-semibold text-amber-300">Revertir Asiento Contable</h3>
            <p className="text-[11px] text-zinc-400">
              Se generará un contra-asiento de reversión y se actualizarán cuentas, gastos, utilidad neta y fondos sin borrar el movimiento original.
            </p>
            <div>
              <label className="mb-1 block text-zinc-400">Motivo de reversión</label>
              <input
                required
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
              />
            </div>
            {reverseError && (
              <p className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-300">
                {reverseError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setReverseTargetId(null);
                  setReverseError(null);
                }}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950"
              >
                Confirmar Reversión
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
