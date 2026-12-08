import React, { useEffect, useState } from 'react';
import { PieChart, ShieldCheck, AlertTriangle, History } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatDateShort, formatMoney } from '../../utils/format';
import { DecimalInputControl } from '../common/DecimalInputControl';

export const UtilidadesView: React.FC = () => {
  const {
    funds,
    ledger,
    financialMetrics,
    settings,
    updateFundPercentages,
    distributeProfit,
  } = useStore();

  const [draftPct, setDraftPct] = useState<Record<string, number>>(() =>
    Object.fromEntries(funds.map((f) => [f.id, f.percentage]))
  );
  const [distAmount, setDistAmount] = useState<number>(financialMetrics.eligibleToDistribute);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    setDistAmount((prev) =>
      prev > financialMetrics.eligibleToDistribute
        ? financialMetrics.eligibleToDistribute
        : prev === 0
        ? financialMetrics.eligibleToDistribute
        : prev
    );
  }, [financialMetrics.eligibleToDistribute]);

  const totalPct = Object.values(draftPct).reduce((s, v) => s + Number(v || 0), 0);
  const canDistribute =
    financialMetrics.eligibleToDistribute > 0 &&
    distAmount > 0 &&
    distAmount <= financialMetrics.eligibleToDistribute &&
    Math.round(totalPct) === 100;

  const handleSavePercentages = () => {
    const ok = updateFundPercentages(
      funds.map((f) => ({ id: f.id, percentage: Number(draftPct[f.id] || 0) }))
    );
    setFeedback(
      ok
        ? { ok: true, msg: 'Porcentajes actualizados (100%).' }
        : { ok: false, msg: 'Los porcentajes deben sumar exactamente 100%.' }
    );
  };

  const handleDistribute = (e: React.FormEvent) => {
    e.preventDefault();
    const res = distributeProfit(distAmount);
    if (res.ok) {
      const remaining = Math.max(0, financialMetrics.eligibleToDistribute - distAmount);
      setDistAmount(remaining);
      setFeedback({ ok: true, msg: 'Utilidades distribuidas correctamente en los 5 fondos.' });
    } else {
      setFeedback({ ok: false, msg: res.error || 'Error al distribuir.' });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
          Distribución de Utilidades (Fondos 100%)
        </h2>
        <p className="text-xs text-zinc-500">
          Protege primero el capital de reposición de mercancía y distribuye solo dinero cobrado
        </p>
      </div>

      {/* Eligibility Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Ya Distribuido Acumulado</p>
          <p className="mt-1 text-xl font-bold text-blue-400">
            {formatMoney(
              financialMetrics.distributedTotal,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Liquidez Disponible en Cuentas</p>
          <p className="mt-1 text-xl font-bold text-zinc-100">
            {formatMoney(
              financialMetrics.totalCash,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs text-zinc-400">Utilidad Real Elegible para Repartir</p>
          <p className="mt-1 text-xl font-bold text-[#22C55E]">
            {formatMoney(
              financialMetrics.eligibleToDistribute,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs ${
            feedback.ok
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-300'
          }`}
        >
          {feedback.ok ? (
            <ShieldCheck className="h-4 w-4" />
          ) : (
            <AlertTriangle className="h-4 w-4" />
          )}
          {feedback.msg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Funds list */}
        <div
          className="space-y-4 rounded-xl border p-5 lg:col-span-7"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <PieChart className="h-4 w-4 text-violet-400" /> Fondos Configurables
            </h3>
            <span
              className={`text-xs font-bold ${
                Math.round(totalPct) === 100 ? 'text-[#22C55E]' : 'text-red-400'
              }`}
            >
              Total: {totalPct}%
            </span>
          </div>

          <div className="space-y-3">
            {funds.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: f.color }}
                  />
                  <div>
                    <p className="font-semibold text-zinc-100">{f.name}</p>
                    <p className="text-[11px] text-zinc-400">
                      Acumulado:{' '}
                      {formatMoney(f.balance, settings.currency, settings.exchangeRateCopPerUsd)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={draftPct[f.id] ?? f.percentage}
                    onChange={(e) =>
                      setDraftPct((prev) => ({ ...prev, [f.id]: Number(e.target.value) }))
                    }
                    className="w-16 rounded border border-zinc-700 bg-[#16181D] px-2 py-1 text-right text-zinc-100"
                  />
                  <span className="text-zinc-400">%</span>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleSavePercentages}
            disabled={Math.round(totalPct) !== 100}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
          >
            Guardar Regla de Distribución (100%)
          </button>
        </div>

        {/* Execute distribution */}
        <form
          onSubmit={handleDistribute}
          className="space-y-4 rounded-xl border p-5 lg:col-span-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-sm font-semibold text-zinc-100">Ejecutar Reparto de Utilidad</h3>
          <DecimalInputControl
            label={`Monto a distribuir (Máx: ${formatMoney(
              financialMetrics.eligibleToDistribute,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )})`}
            value={distAmount}
            onChange={(v) =>
              setDistAmount(Math.min(financialMetrics.eligibleToDistribute, Math.max(0, v)))
            }
            min={0}
            max={
              financialMetrics.eligibleToDistribute > 0
                ? financialMetrics.eligibleToDistribute
                : undefined
            }
            step={10000}
            sliderMax={Math.max(500000, financialMetrics.eligibleToDistribute)}
            prefix="$"
            suffix="COP"
          />

          {financialMetrics.eligibleToDistribute <= 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-300">
              Reparto bloqueado: aún no hay utilidad cobrada elegible ni liquidez disponible tras proteger el capital de reposición.
            </div>
          )}

          <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 text-xs">
            <p className="text-[11px] font-semibold text-zinc-400">Vista previa del reparto:</p>
            {funds.map((f) => (
              <div key={f.id} className="flex justify-between">
                <span className="text-zinc-300">
                  {f.name} ({f.percentage}%)
                </span>
                <span className="font-semibold text-zinc-100">
                  {formatMoney(
                    Math.round((distAmount * f.percentage) / 100),
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={!canDistribute}
            className="w-full rounded-lg bg-[#22C55E] py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Distribuir Utilidades Ahora
          </button>
        </form>
      </div>

      {/* Historial Individual de Distribuciones de Utilidades */}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <History className="h-3.5 w-3.5 text-violet-400" />
            Historial Individual de Distribuciones de Utilidades
          </h3>
          <span className="text-[11px] text-zinc-500">
            {ledger.filter((l) => l.category === 'UTILIDAD').length} registro(s)
          </span>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Fecha</th>
              <th className="px-4 py-2.5">Ref.</th>
              <th className="px-4 py-2.5">Monto Total</th>
              <th className="px-4 py-2.5">Desglose por Fondo</th>
              <th className="px-4 py-2.5">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {ledger.filter((l) => l.category === 'UTILIDAD').length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-5 text-center text-zinc-500">
                  Aún no se han ejecutado repartos de utilidades.
                </td>
              </tr>
            ) : (
              ledger
                .filter((l) => l.category === 'UTILIDAD')
                .map((entry) => {
                  const breakdown =
                    entry.breakdown && entry.breakdown.length > 0
                      ? entry.breakdown
                      : funds.map((f) => ({
                          fund_id: f.id,
                          fund_name: f.name,
                          percentage: f.percentage,
                          amount: Math.round((Math.abs(entry.amount) * f.percentage) / 100),
                        }));
                  const isAdjustment = entry.amount < 0;
                  return (
                    <tr key={entry.id} className={entry.reversed ? 'opacity-50' : ''}>
                      <td className="px-4 py-2.5 text-zinc-400">
                        {formatDateShort(entry.date)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-zinc-200">{entry.reference}</td>
                      <td
                        className={`px-4 py-2.5 font-semibold ${
                          isAdjustment ? 'text-amber-400' : 'text-[#22C55E]'
                        }`}
                      >
                        {formatMoney(
                          entry.amount,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {isAdjustment ? (
                          <span className="text-[11px] text-zinc-400">{entry.description}</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {breakdown.map((b) => (
                              <span
                                key={b.fund_id}
                                className="rounded bg-zinc-800/80 px-2 py-0.5 text-[10px] text-zinc-200"
                              >
                                {b.fund_name}:{' '}
                                <strong>
                                  {formatMoney(
                                    b.amount,
                                    settings.currency,
                                    settings.exchangeRateCopPerUsd
                                  )}
                                </strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {entry.reversed ? (
                          <span className="rounded bg-red-500/15 px-2 py-0.5 text-[10px] text-red-400">
                            Revertido
                          </span>
                        ) : isAdjustment ? (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300">
                            Ajuste
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                            Aplicado
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
