import React, { useMemo, useState } from 'react';
import { Megaphone, Plus, TrendingUp } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import { DecimalInputControl } from '../common/DecimalInputControl';
import type { MarketingCampaign } from '../../types/erp';

export const MarketingView: React.FC = () => {
  const { campaigns, orders, settings, addCampaign } = useStore();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<MarketingCampaign['channel']>('TIKTOK');
  const [budget, setBudget] = useState(250000);
  const [spent, setSpent] = useState(0);

  const confirmedOrders = useMemo(
    () => orders.filter((o) => o.status !== 'CANCELADO' && o.status !== 'COTIZACION'),
    [orders]
  );

  const channelSummary = useMemo(() => {
    const map: Record<string, { count: number; total: number }> = {};
    confirmedOrders.forEach((o) => {
      const ch = o.channel || 'MOSTRADOR';
      if (!map[ch]) map[ch] = { count: 0, total: 0 };
      map[ch].count += 1;
      map[ch].total += o.total_amount;
    });
    return Object.entries(map).sort((a, b) => b[1].total - a[1].total);
  }, [confirmedOrders]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) return;
    addCampaign({
      name,
      channel,
      budget,
      spent,
      leads: 0,
      sales_count: 0,
      revenue_generated: 0,
      active: true,
    });
    setName('');
    setShowForm(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Marketing y Canales de Adquisición
          </h2>
          <p className="text-xs text-zinc-500">
            Campañas en TikTok, Instagram, Facebook y WhatsApp · CAC y retorno ROAS
          </p>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
        >
          <Plus className="h-3.5 w-3.5" /> Nueva Campaña
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Nombre de campaña"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as MarketingCampaign['channel'])}
              className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="TIKTOK">TikTok</option>
              <option value="INSTAGRAM">Instagram</option>
              <option value="FACEBOOK">Facebook</option>
              <option value="WHATSAPP">WhatsApp</option>
            </select>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DecimalInputControl
              label="Presupuesto"
              value={budget}
              onChange={setBudget}
              min={0}
              step={10000}
              sliderMax={2000000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Invertido"
              value={spent}
              onChange={setSpent}
              min={0}
              step={10000}
              sliderMax={2000000}
              prefix="$"
              suffix="COP"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950"
            >
              Crear Campaña
            </button>
          </div>
        </form>
      )}

      {/* Campaigns Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {campaigns.map((c) => {
          const campOrders = confirmedOrders.filter((o) => o.campaign_id === c.id);
          const realSalesCount = campOrders.length;
          const realRevenue = campOrders.reduce((s, o) => s + o.total_amount, 0);
          const cac = realSalesCount > 0 ? c.spent / realSalesCount : 0;
          const roas = c.spent > 0 ? realRevenue / c.spent : 0;
          return (
            <div
              key={c.id}
              className="rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="rounded bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
                    {c.channel}
                  </span>
                  <h3 className="mt-1.5 text-sm font-semibold text-zinc-100">{c.name}</h3>
                </div>
                <Megaphone className="h-4 w-4 text-zinc-400" />
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-zinc-800 pt-3 text-xs">
                <div>
                  <p className="text-zinc-500">Invertido / Presup.</p>
                  <p className="font-semibold text-zinc-200">
                    {formatMoney(c.spent, settings.currency, settings.exchangeRateCopPerUsd)} /{' '}
                    {formatMoney(c.budget, settings.currency, settings.exchangeRateCopPerUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Ventas confirmadas ({realSalesCount})</p>
                  <p className="font-semibold text-[#22C55E]">
                    {formatMoney(
                      realRevenue,
                      settings.currency,
                      settings.exchangeRateCopPerUsd
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">CAC promedio</p>
                  <p className="font-semibold text-zinc-200">
                    {formatMoney(cac, settings.currency, settings.exchangeRateCopPerUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">ROAS</p>
                  <p className="font-semibold text-blue-400">{roas.toFixed(1)}x</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Sales by Channel */}
      <div
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <TrendingUp className="h-4 w-4 text-[#22C55E]" /> Ventas por Canal Comercial
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {channelSummary.map(([ch, data]) => (
            <div key={ch} className="rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 text-xs">
              <p className="text-[10px] font-semibold text-zinc-400">{ch}</p>
              <p className="mt-1 text-sm font-bold text-zinc-100">
                {formatMoney(data.total, settings.currency, settings.exchangeRateCopPerUsd)}
              </p>
              <p className="text-[10px] text-zinc-500">{data.count} pedidos</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
