import React, { useEffect, useMemo, useState } from 'react';
import { Menu, CheckCircle2, WifiOff, Coins, RefreshCw, Search, Bell, Download } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatDateTimeHeader } from '../../utils/format';
import { canAccessSection } from '../../utils/permissions';
import type { NavSection } from '../../types/erp';

interface TopbarProps {
  onOpenMobile: () => void;
  onNavigate: (section: NavSection) => void;
}

export const Topbar: React.FC<TopbarProps> = ({ onOpenMobile, onNavigate }) => {
  const {
    settings,
    isOnline,
    cloudSyncStatus,
    cloudSyncError,
    retryCloudSync,
    products,
    orders,
    customers,
    financialMetrics,
    updateSettings,
    refreshExchangeRate,
    isFetchingRate,
  } = useStore();
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [showNotifs, setShowNotifs] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null
  >(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(
        e as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
      );
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const hour = now.getHours();
  const greeting =
    hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';

  const notifications = useMemo(() => {
    const list: { id: string; text: string; target: NavSection; type: 'warn' | 'info' }[] = [];
    products
      .filter((p) => p.stock_current <= p.stock_min)
      .forEach((p) =>
        list.push({
          id: `low-${p.id}`,
          text: `Stock bajo: ${p.name} (${p.stock_current}/${p.stock_min} mín)`,
          target: 'inventario',
          type: 'warn',
        })
      );
    orders
      .filter((o) => !o.client_approved && o.status === 'PENDIENTE_DISENO')
      .forEach((o) =>
        list.push({
          id: `app-${o.id}`,
          text: `Diseño sin aprobar: ${o.folio}`,
          target: 'produccion',
          type: 'info',
        })
      );
    financialMetrics.issues.forEach((iss) =>
      list.push({
        id: `fin-${iss.id}`,
        text: `Conciliación: ${iss.message}`,
        target: 'finanzas',
        type: 'warn',
      })
    );
    return list.filter((item) => canAccessSection(settings.userRole, item.target));
  }, [products, orders, financialMetrics.issues, settings.userRole]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: { label: string; sub: string; target: NavSection }[] = [];
    orders
      .filter((o) => o.folio.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((o) =>
        results.push({ label: o.folio, sub: `Pedido · ${o.status}`, target: 'ventas' })
      );
    products
      .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((p) =>
        results.push({ label: p.name, sub: `SKU: ${p.sku}`, target: 'inventario' })
      );
    customers
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((c) =>
        results.push({ label: c.name, sub: `Cliente · ${c.phone}`, target: 'clientes' })
      );
    return results;
  }, [query, orders, products, customers]);

  return (
    <header
      className="no-print flex flex-wrap items-center justify-between gap-3 border-b px-3 py-3 sm:gap-4 sm:px-6 sm:py-3.5"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobile}
          className="rounded-lg border p-2 text-zinc-400 hover:text-zinc-200 lg:hidden"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-card)' }}
          aria-label="Abrir menú"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div>
          <h1
            className="text-lg font-bold tracking-tight sm:text-xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {greeting}, {settings.userName}
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span>{formatDateTimeHeader(now)}</span>
            {!isOnline ? (
              <span className="inline-flex items-center gap-1 font-medium text-red-400">
                <WifiOff className="h-3.5 w-3.5" />
                Sin conexión (Operaciones bloqueadas)
              </span>
            ) : cloudSyncStatus === 'error' ? (
              <span
                className="inline-flex items-center gap-1.5 font-medium text-red-400"
                title={cloudSyncError || 'Error guardando en Firestore'}
              >
                <WifiOff className="h-3.5 w-3.5" />
                <span>
                  Error al guardar en la nube
                  {cloudSyncError ? ` (${cloudSyncError.slice(0, 60)})` : ''}
                </span>
                <button
                  type="button"
                  onClick={retryCloudSync}
                  className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-200 hover:bg-red-500/30"
                >
                  Reintentar
                </button>
              </span>
            ) : cloudSyncStatus === 'saving' ? (
              <span className="inline-flex items-center gap-1 font-medium text-amber-400">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Guardando en la nube...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-[#22C55E]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Sincronizado (Nube)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right controls: Install PWA + Search + Notifications + Currency */}
      <div className="flex flex-wrap items-center gap-3">
        {installPrompt && (
          <button
            onClick={async () => {
              await installPrompt.prompt();
              setInstallPrompt(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Download className="h-3.5 w-3.5" /> Instalar App
          </button>
        )}
        {/* Global Search */}
        <div className="relative w-full sm:w-auto">
          <div
            className="flex items-center gap-2 rounded-xl border px-3 py-1.5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <input
              type="text"
              placeholder="Buscar folio, SKU o cliente..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none sm:w-44 md:w-52"
            />
          </div>
          {searchResults.length > 0 && (
            <div className="absolute left-0 right-0 z-50 mt-1 rounded-xl border border-zinc-800 bg-[#16181D] p-1.5 shadow-xl sm:left-auto sm:w-64">
              {searchResults.map((r, i) => (
                <button
                  key={i}
                  onClick={() => {
                    onNavigate(r.target);
                    setQuery('');
                  }}
                  className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-zinc-800"
                >
                  <span className="font-semibold text-zinc-100">{r.label}</span>
                  <span className="text-[10px] text-zinc-400">{r.sub}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => setShowNotifs((v) => !v)}
            className="relative rounded-xl border p-2 text-zinc-400 hover:text-zinc-200"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
            aria-label="Notificaciones"
          >
            <Bell className="h-4 w-4" />
            {notifications.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-zinc-950">
                {notifications.length}
              </span>
            )}
          </button>
          {showNotifs && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowNotifs(false)}
              />
              <div className="fixed inset-x-3 top-20 z-50 rounded-xl border border-zinc-800 bg-[#16181D] p-3 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold text-zinc-100">
                    Alertas del Taller ({notifications.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowNotifs(false)}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    Cerrar
                  </button>
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="text-[11px] text-zinc-500">Sin alertas pendientes.</p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          onNavigate(n.target);
                          setShowNotifs(false);
                        }}
                        className="block w-full rounded-lg bg-[#0D0E12] px-2.5 py-2 text-left text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        {n.text}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Currency Selector */}
        <div className="flex flex-col items-end">
          <div
            className="flex items-center gap-1 rounded-xl border p-1"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Coins className="ml-1.5 h-3.5 w-3.5 text-zinc-400" />
            {(['COP', 'USD'] as const).map((curr) => (
              <button
                key={curr}
                onClick={() => updateSettings({ currency: curr })}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  settings.currency === curr
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {curr}
              </button>
            ))}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-zinc-500">
            <span>
              1 USD = ${settings.exchangeRateCopPerUsd.toLocaleString('es-CO')} COP
            </span>
            <button
              onClick={() => refreshExchangeRate()}
              disabled={isFetchingRate}
              title={
                settings.lastRateSource
                  ? `Fuente: ${settings.lastRateSource}`
                  : 'Actualizar tasa USD/COP'
              }
              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
              aria-label="Actualizar precio del dólar"
            >
              <RefreshCw
                className={`h-3 w-3 ${isFetchingRate ? 'animate-spin text-emerald-400' : ''}`}
              />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
