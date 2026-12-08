import React, { useState } from 'react';
import { RotateCcw, RefreshCw, Flame, Plus, Trash2, Sparkles } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { DecimalInputControl } from '../common/DecimalInputControl';

interface ConfiguracionViewProps {
  onOpenOnboarding?: () => void;
}

export const ConfiguracionView: React.FC<ConfiguracionViewProps> = ({ onOpenOnboarding }) => {
  const {
    settings,
    engravingServices,
    updateSettings,
    updateEngravingService,
    addEngravingService,
    deleteEngravingService,
    refreshExchangeRate,
    isFetchingRate,
    resetDemoData,
  } = useStore();

  const [newSrvName, setNewSrvName] = useState('');
  const [newSrvPrice, setNewSrvPrice] = useState(0);
  const [newSrvMinutes, setNewSrvMinutes] = useState(10);

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
          Configuración del Sistema
        </h2>
        <p className="text-xs text-zinc-500">
          Preferencias de Insignia Studio, tipo de cambio y parámetros de taller
        </p>
      </div>

      <div
        className="space-y-4 rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Nombre del negocio</label>
            <input
              type="text"
              value={settings.businessName}
              onChange={(e) => updateSettings({ businessName: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Nombre de usuario</label>
            <input
              type="text"
              value={settings.userName}
              onChange={(e) => updateSettings({ userName: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              NIT / Identificación fiscal{' '}
              {!settings.businessNit && (
                <span className="text-amber-400">(Por completar antes de imprimir)</span>
              )}
            </label>
            <input
              type="text"
              placeholder="Ej. NIT 900.123.456-7"
              value={settings.businessNit || ''}
              onChange={(e) => updateSettings({ businessNit: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              Teléfono comercial{' '}
              {!settings.businessPhone && (
                <span className="text-amber-400">(Por completar antes de imprimir)</span>
              )}
            </label>
            <input
              type="text"
              placeholder="Ej. +57 300 123 4567"
              value={settings.businessPhone || ''}
              onChange={(e) => updateSettings({ businessPhone: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              Correo comercial (Facturas y Cotizaciones){' '}
              {!settings.businessEmail && (
                <span className="text-amber-400">(Por completar antes de imprimir)</span>
              )}
            </label>
            <input
              type="email"
              placeholder="Ej. ventas@insigniastudio.co"
              value={settings.businessEmail || ''}
              onChange={(e) => updateSettings({ businessEmail: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Dirección comercial</label>
            <input
              type="text"
              value={settings.businessAddress || ''}
              onChange={(e) => updateSettings({ businessAddress: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <DecimalInputControl
              label="Meta mensual de ventas"
              value={settings.monthlySalesGoalCop}
              onChange={(v) => updateSettings({ monthlySalesGoalCop: v })}
              min={0}
              step={100000}
              sliderMax={20000000}
              prefix="$"
              suffix="COP"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Anticipo por defecto (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              value={settings.defaultDepositPercent}
              onChange={(e) => updateSettings({ defaultDepositPercent: Number(e.target.value) || 50 })}
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Margen objetivo (%) / Mínimo (%)</label>
            <div className="flex gap-2">
              <input
                type="number"
                value={settings.defaultMarginPercent}
                onChange={(e) => updateSettings({ defaultMarginPercent: Number(e.target.value) || 45 })}
                className="w-1/2 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
              <input
                type="number"
                value={settings.minMarginPercent}
                onChange={(e) => updateSettings({ minMarginPercent: Number(e.target.value) || 25 })}
                className="w-1/2 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </div>
          <div>
            <DecimalInputControl
              label="Tipo de cambio (COP por 1 USD)"
              value={settings.exchangeRateCopPerUsd}
              onChange={(v) => updateSettings({ exchangeRateCopPerUsd: v || 4200 })}
              min={1000}
              step={10}
              sliderMax={6000}
              prefix="$"
              suffix="COP"
            />
          </div>
          <div>
            <DecimalInputControl
              label="Tarifa hora láser base"
              value={settings.laserHourlyRateCop}
              onChange={(v) => updateSettings({ laserHourlyRateCop: v || 55000 })}
              min={0}
              step={1000}
              sliderMax={200000}
              prefix="$"
              suffix="COP"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-4">
          <div>
            <p className="text-xs font-medium text-zinc-200">
              Tracking automático del dólar (TRM Colombia)
            </p>
            <p className="text-[11px] text-zinc-500">
              Fuente actual: {settings.lastRateSource || 'Manual'}
              {settings.lastRateUpdatedAt &&
                ` · Actualizado ${new Date(settings.lastRateUpdatedAt).toLocaleTimeString('es-CO')}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateSettings({ autoSyncUsdRate: !settings.autoSyncUsdRate })}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                settings.autoSyncUsdRate
                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
                  : 'border border-zinc-700 text-zinc-400'
              }`}
            >
              {settings.autoSyncUsdRate ? 'Auto-sync Activo' : 'Auto-sync Pausado'}
            </button>
            <button
              type="button"
              onClick={() => refreshExchangeRate()}
              disabled={isFetchingRate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetchingRate ? 'animate-spin' : ''}`} />
              Actualizar TRM
            </button>
          </div>
        </div>

        <div className="border-t border-zinc-800 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-200">Guía de configuración inicial</p>
            <p className="text-[11px] text-zinc-500">
              Abre de nuevo el asistente paso a paso para configurar tu negocio, capital, tarifas y fondos
            </p>
          </div>
          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-600/15 px-3 py-1.5 text-xs font-semibold text-violet-300 hover:bg-violet-600/25"
            >
              <Sparkles className="h-3.5 w-3.5" /> Repetir Guía Inicial
            </button>
          )}
        </div>

        <div className="border-t border-zinc-800 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-200">Reiniciar datos de la cuenta</p>
            <p className="text-[11px] text-zinc-500">
              Deja todo en cero (productos, ventas, clientes, borradores, puntos de restauración y saldos en $0) tanto local como en la nube
            </p>
          </div>
          <button
            onClick={resetDemoData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Dejar todo en cero
          </button>
        </div>
      </div>

      {/* Engraving Services Pricing */}
      <div
        className="space-y-4 rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Flame className="h-4 w-4 text-violet-400" /> Tarifas y Tipos de Grabado Láser
          </h3>
          <p className="text-[11px] text-zinc-400">
            Ajusta el precio de cualquier grabado (incluido el básico en $0 o con el costo que prefieras) y se reflejará en Ventas.
          </p>
        </div>

        <div className="space-y-3">
          {engravingServices.map((srv) => (
            <div
              key={srv.id}
              className="space-y-3 rounded-xl border border-zinc-800 bg-[#0D0E12] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={srv.name}
                  onChange={(e) => updateEngravingService(srv.id, { name: e.target.value })}
                  className="flex-1 rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-1.5 text-xs font-semibold text-zinc-100"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={srv.estimated_minutes}
                    onChange={(e) =>
                      updateEngravingService(srv.id, {
                        estimated_minutes: Math.max(1, Number(e.target.value)),
                      })
                    }
                    className="w-20 rounded-lg border border-zinc-800 bg-[#16181D] px-2 py-1.5 text-xs text-zinc-200"
                    title="Minutos estimados"
                  />
                  <span className="text-[11px] text-zinc-500">min</span>
                  {engravingServices.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteEngravingService(srv.id)}
                      className="rounded p-1.5 text-zinc-500 hover:text-red-400"
                      title="Eliminar tipo de grabado"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <DecimalInputControl
                label="Precio adicional del grabado (pon $0 si viene incluido)"
                value={srv.extra_price}
                onChange={(val) => updateEngravingService(srv.id, { extra_price: val })}
                min={0}
                step={1000}
                sliderMax={150000}
                prefix="$"
                suffix="COP"
              />
            </div>
          ))}
        </div>

        {/* Add New Engraving Service */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newSrvName.trim()) return;
            addEngravingService({
              name: newSrvName.trim(),
              extra_price: newSrvPrice,
              estimated_minutes: Math.max(1, newSrvMinutes),
            });
            setNewSrvName('');
            setNewSrvPrice(0);
          }}
          className="space-y-3 rounded-xl border border-dashed border-zinc-700 bg-[#0D0E12]/50 p-3.5"
        >
          <p className="text-xs font-semibold text-zinc-200">+ Agregar Nuevo Tipo de Grabado</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              required
              placeholder="Nombre (ej. Grabado Fotográfico)"
              value={newSrvName}
              onChange={(e) => setNewSrvName(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100 sm:col-span-2"
            />
            <input
              type="number"
              min={1}
              placeholder="Minutos"
              value={newSrvMinutes}
              onChange={(e) => setNewSrvMinutes(Number(e.target.value))}
              className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <DecimalInputControl
            label="Precio del nuevo grabado"
            value={newSrvPrice}
            onChange={setNewSrvPrice}
            min={0}
            step={1000}
            sliderMax={150000}
            prefix="$"
            suffix="COP"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-3.5 w-3.5" /> Agregar Grabado
          </button>
        </form>
      </div>
    </div>
  );
};
