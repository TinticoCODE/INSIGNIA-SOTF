import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Flame,
  Landmark,
  Package,
  PieChart,
  Sparkles,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { DecimalInputControl } from '../common/DecimalInputControl';
import { formatMoney } from '../../utils/format';

interface OnboardingWizardProps {
  onClose: () => void;
}

const STEPS = [
  { id: 1, title: 'Tu Negocio', icon: Building2 },
  { id: 2, title: 'Capital Inicial', icon: Landmark },
  { id: 3, title: 'Tarifas Láser', icon: Flame },
  { id: 4, title: 'Utilidades', icon: PieChart },
  { id: 5, title: 'Primer Catálogo', icon: Package },
] as const;

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({ onClose }) => {
  const {
    settings,
    accounts,
    engravingServices,
    funds,
    categories,
    updateSettings,
    updateEngravingService,
    updateFundPercentages,
    injectCapital,
    addSupplier,
    addProduct,
  } = useStore();

  const [step, setStep] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Business Profile
  const [businessName, setBusinessName] = useState(settings.businessName || 'Insignia Studio');
  const [userName, setUserName] = useState(settings.userName || 'Propietario');
  const [businessNit, setBusinessNit] = useState(settings.businessNit || '');
  const [businessPhone, setBusinessPhone] = useState(settings.businessPhone || '');
  const [businessEmail, setBusinessEmail] = useState(settings.businessEmail || '');
  const [businessAddress, setBusinessAddress] = useState(settings.businessAddress || 'Colombia');
  const [monthlyGoal, setMonthlyGoal] = useState(settings.monthlySalesGoalCop || 5000000);

  // Step 2: Starting capital per account (only applied if > 0)
  const [capitalByAcc, setCapitalByAcc] = useState<Record<string, number>>(() =>
    Object.fromEntries(accounts.map((a) => [a.id, 0]))
  );

  // Step 3: Engraving rates & margins
  const [engravingDraft, setEngravingDraft] = useState<Record<string, number>>(() =>
    Object.fromEntries(engravingServices.map((s) => [s.id, s.extra_price]))
  );
  const [defaultMargin, setDefaultMargin] = useState(settings.defaultMarginPercent || 45);
  const [defaultDeposit, setDefaultDeposit] = useState(settings.defaultDepositPercent || 50);

  // Step 4: Profit fund percentages
  const [fundPct, setFundPct] = useState<Record<string, number>>(() =>
    Object.fromEntries(funds.map((f) => [f.id, f.percentage]))
  );

  // Step 5: Optional first supplier & product
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodCost, setProdCost] = useState(28000);
  const [prodPrice, setProdPrice] = useState(68000);
  const [prodColor, setProdColor] = useState('Negro Mate');
  const [prodStock, setProdStock] = useState(10);

  const totalStartingCapital = Object.values(capitalByAcc).reduce(
    (sum, v) => sum + Math.max(0, Number(v || 0)),
    0
  );
  const totalFundPct = Object.values(fundPct).reduce((sum, v) => sum + Number(v || 0), 0);

  const handleNext = () => {
    setError(null);
    if (step === 1 && !businessName.trim()) {
      setError('Ingresa el nombre comercial de tu negocio.');
      return;
    }
    if (step === 4 && Math.round(totalFundPct) !== 100) {
      setError(`Los 5 fondos deben sumar exactamente 100% (actualmente suman ${totalFundPct}%).`);
      return;
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const handleSkipAll = () => {
    updateSettings({ onboardingCompleted: true });
    onClose();
  };

  const handleFinish = () => {
    setError(null);
    if (Math.round(totalFundPct) !== 100) {
      setError('Los porcentajes de distribución de utilidades deben sumar 100%.');
      setStep(4);
      return;
    }

    // 1. Save business profile, margins & onboardingCompleted
    updateSettings({
      businessName: businessName.trim() || 'Insignia Studio',
      userName: userName.trim() || settings.userName,
      businessNit: businessNit.trim(),
      businessPhone: businessPhone.trim(),
      businessEmail: businessEmail.trim(),
      businessAddress: businessAddress.trim() || 'Colombia',
      monthlySalesGoalCop: Math.max(0, monthlyGoal),
      defaultMarginPercent: Math.max(5, Math.min(90, defaultMargin)),
      defaultDepositPercent: Math.max(0, Math.min(100, defaultDeposit)),
      onboardingCompleted: true,
    });

    // 2. Save engraving prices
    engravingServices.forEach((srv) => {
      const nextPrice = Math.max(0, Number(engravingDraft[srv.id] ?? srv.extra_price));
      if (nextPrice !== srv.extra_price) {
        updateEngravingService(srv.id, { extra_price: nextPrice });
      }
    });

    // 3. Save profit fund percentages
    updateFundPercentages(
      funds.map((f) => ({ id: f.id, percentage: Number(fundPct[f.id] ?? f.percentage) }))
    );

    // 4. Inject initial capital per account (only if user entered > 0)
    accounts.forEach((acc) => {
      const amt = Math.max(0, Number(capitalByAcc[acc.id] || 0));
      if (amt > 0) {
        injectCapital(acc.id, amt, `Capital inicial (${acc.name}) — Configuración guiada`);
      }
    });

    // 5. Optional first supplier
    if (supName.trim()) {
      addSupplier({
        name: supName.trim(),
        origin: 'NACIONAL',
        contact_name: 'Contacto principal',
        phone: supPhone.trim(),
        email: '',
        lead_time_days: 3,
        rating: 5,
      });
    }

    // 6. Optional first product
    if (prodSku.trim() && prodName.trim()) {
      const cleanColor = prodColor.trim();
      const qty = Math.max(0, Number(prodStock || 0));
      addProduct({
        sku: prodSku.trim().toUpperCase(),
        name: prodName.trim(),
        category_id: categories[0]?.id || 'cat-termos-20',
        cost_price: Math.max(0, prodCost),
        base_sale_price: Math.max(0, prodPrice),
        stock_current: qty,
        stock_reserved: 0,
        stock_min: Math.min(5, Math.max(1, Math.floor(qty / 2))),
        color: cleanColor || undefined,
        colorVariants: cleanColor ? [{ color: cleanColor, quantity: qty }] : undefined,
        lot: 'Inicial',
        attributes: { material: 'Acero 304' },
      });
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6 backdrop-blur-sm">
      <div className="my-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-[#2A2D38] bg-[#16181D] shadow-2xl">
        {/* Header with official logo & progress */}
        <div className="border-b border-zinc-800 bg-[#0D0E12]/90 px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/logo-insignia.jpg"
                alt="Insignia Studio"
                className="h-11 w-11 rounded-xl object-cover shadow ring-1 ring-white/15"
              />
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-400">
                  <Sparkles className="h-3 w-3" /> Guía de Configuración Inicial
                </p>
                <h2 className="text-base font-bold text-white">
                  Configura {businessName || 'Insignia Studio'} en 2 minutos
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSkipAll}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              title="Saltar guía inicial"
            >
              <X className="h-3.5 w-3.5" /> Saltar
            </button>
          </div>

          {/* Stepper Bar */}
          <div className="mt-4 grid grid-cols-5 gap-1.5">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isCurrent = step === s.id;
              const isDone = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (s.id < step) setStep(s.id);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-lg border px-1.5 py-2 text-center transition ${
                    isCurrent
                      ? 'border-violet-500/60 bg-violet-600/15 text-violet-300'
                      : isDone
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-zinc-800 bg-[#16181D] text-zinc-500'
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" />
                  ) : (
                    <Icon className="h-3.5 w-3.5" />
                  )}
                  <span className="truncate text-[10px] font-semibold">
                    {s.id}. {s.title}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step Body */}
        <div className="max-h-[62vh] space-y-4 overflow-y-auto p-5 text-xs text-zinc-200">
          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3.5 text-[11px] text-zinc-300">
                <strong className="text-violet-300">Paso 1 de 5 — Identidad de tu negocio:</strong>{' '}
                Estos datos aparecerán automáticamente en tus <strong>facturas PDF</strong>,{' '}
                <strong>cotizaciones</strong> y <strong>mensajes de WhatsApp</strong> para clientes y proveedores.
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-zinc-400">Nombre comercial del negocio *</label>
                  <input
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Insignia Studio"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Tu nombre (Propietario)</label>
                  <input
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    placeholder="Ej. Pedro"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">NIT o Cédula fiscal (opcional)</label>
                  <input
                    value={businessNit}
                    onChange={(e) => setBusinessNit(e.target.value)}
                    placeholder="Ej. NIT 900.123.456-7"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">WhatsApp / Teléfono comercial</label>
                  <input
                    value={businessPhone}
                    onChange={(e) => setBusinessPhone(e.target.value)}
                    placeholder="Ej. +57 300 123 4567"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Correo comercial (Facturas)</label>
                  <input
                    type="email"
                    value={businessEmail}
                    onChange={(e) => setBusinessEmail(e.target.value)}
                    placeholder="Ej. ventas@insigniastudio.co"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Ciudad / Dirección del taller</label>
                  <input
                    value={businessAddress}
                    onChange={(e) => setBusinessAddress(e.target.value)}
                    placeholder="Ej. Medellín, Colombia"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
              </div>

              <DecimalInputControl
                label="Meta mensual de ventas (para el indicador de tu Dashboard)"
                value={monthlyGoal}
                onChange={setMonthlyGoal}
                min={0}
                step={250000}
                sliderMax={30000000}
                prefix="$"
                suffix="COP"
              />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-[11px] text-zinc-300">
                <strong className="text-[#22C55E]">Paso 2 de 5 — Dinero y Capital Inicial:</strong>{' '}
                Indica cuánto dinero tienes disponible hoy en cada cuenta para arrancar tu negocio.
                Cada monto mayor a $0 se registrará automáticamente como{' '}
                <strong>Aporte de Capital</strong> con su asiento en el Libro Diario. Si prefieres empezar en $0, déjalos en cero.
              </div>

              <div className="space-y-3">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="rounded-xl border border-zinc-800 bg-[#0D0E12]/70 p-3.5"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-semibold text-zinc-100">{acc.name}</span>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                        Saldo actual:{' '}
                        {formatMoney(acc.balance, settings.currency, settings.exchangeRateCopPerUsd)}
                      </span>
                    </div>
                    <DecimalInputControl
                      label={`Aporte inicial a ${acc.name}`}
                      value={capitalByAcc[acc.id] ?? 0}
                      onChange={(v) =>
                        setCapitalByAcc((prev) => ({ ...prev, [acc.id]: Math.max(0, v) }))
                      }
                      min={0}
                      step={50000}
                      sliderMax={10000000}
                      prefix="$"
                      suffix="COP"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs">
                <span className="text-emerald-200">Total capital inicial a registrar:</span>
                <strong className="text-sm text-[#22C55E]">
                  {formatMoney(
                    totalStartingCapital,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </strong>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3.5 text-[11px] text-zinc-300">
                <strong className="text-violet-300">Paso 3 de 5 — Tarifas de Grabado Láser y Márgenes:</strong>{' '}
                Revisa los recargos por tipo de grabado. El grabado básico viene en{' '}
                <strong>$0 (incluido)</strong>, y puedes ajustarlo a cualquier valor ahora o después en Configuración.
              </div>

              <div className="space-y-2.5">
                {engravingServices.map((srv) => {
                  const val = engravingDraft[srv.id] ?? srv.extra_price;
                  return (
                    <div
                      key={srv.id}
                      className="rounded-xl border border-zinc-800 bg-[#0D0E12]/70 p-3"
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="font-semibold text-zinc-100">{srv.name}</span>
                        {val === 0 && (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                            Incluido $0
                          </span>
                        )}
                      </div>
                      <DecimalInputControl
                        label="Recargo adicional (COP)"
                        value={val}
                        onChange={(v) =>
                          setEngravingDraft((prev) => ({ ...prev, [srv.id]: Math.max(0, v) }))
                        }
                        min={0}
                        step={1000}
                        sliderMax={120000}
                        prefix="$"
                        suffix="COP"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-zinc-800 bg-[#0D0E12]/70 p-3">
                  <label className="mb-1 block text-zinc-400">Margen objetivo sugerido (%)</label>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={defaultMargin}
                    onChange={(e) => setDefaultMargin(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div className="rounded-xl border border-zinc-800 bg-[#0D0E12]/70 p-3">
                  <label className="mb-1 block text-zinc-400">Anticipo sugerido en pedidos (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={defaultDeposit}
                    onChange={(e) => setDefaultDeposit(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3.5 text-[11px] text-zinc-300">
                <strong className="text-violet-300">Paso 4 de 5 — Regla de Distribución de Utilidades:</strong>{' '}
                Cuando tengas ganancias netas cobradas, el sistema las repartirá en estos 5 fondos
                protegiendo primero el capital de reposición. Ajusta los porcentajes para que sumen{' '}
                <strong>100%</strong>.
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Suma total configurada:</span>
                <span
                  className={`rounded-md px-2.5 py-0.5 font-bold ${
                    Math.round(totalFundPct) === 100
                      ? 'bg-emerald-500/15 text-[#22C55E]'
                      : 'bg-red-500/15 text-red-400'
                  }`}
                >
                  {totalFundPct}% {Math.round(totalFundPct) === 100 ? '✓ Correcto' : '(Debe ser 100%)'}
                </span>
              </div>

              {/* Visual proportion bar */}
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                {funds.map((f) => (
                  <div
                    key={f.id}
                    style={{
                      width: `${Math.max(0, Number(fundPct[f.id] ?? f.percentage))}%`,
                      backgroundColor: f.color,
                    }}
                  />
                ))}
              </div>

              <div className="space-y-2">
                {funds.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#0D0E12]/70 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: f.color }}
                      />
                      <span className="font-medium text-zinc-100">{f.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={fundPct[f.id] ?? f.percentage}
                        onChange={(e) =>
                          setFundPct((prev) => ({
                            ...prev,
                            [f.id]: Math.max(0, Number(e.target.value)),
                          }))
                        }
                        className="w-16 rounded border border-zinc-700 bg-[#16181D] px-2 py-1 text-right text-zinc-100"
                      />
                      <span className="text-zinc-400">%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-[11px] text-zinc-300">
                <strong className="text-[#22C55E]">Paso 5 de 5 — Primer Proveedor y Producto (Opcional):</strong>{' '}
                Si quieres arrancar de una vez con tu primer termo/producto listo para vender, llénalo aquí.
                Si prefieres dejar el catálogo en cero o importarlo luego desde Excel/CSV, déjalo vacío y pulsa{' '}
                <strong>Finalizar y Empezar</strong>.
              </div>

              <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-[#0D0E12]/60 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Primer Proveedor (Opcional)
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="Nombre proveedor (ej. Importadora Termos CO)"
                    className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                  <input
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="WhatsApp proveedor (opcional)"
                    className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-[#0D0E12]/60 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Primer Producto en Inventario (Opcional)
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    value={prodSku}
                    onChange={(e) => setProdSku(e.target.value)}
                    placeholder="SKU (ej. TRM-20-NEG)"
                    className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                  <input
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="Nombre (ej. Termo 20 oz Acero)"
                    className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                  <input
                    value={prodColor}
                    onChange={(e) => setProdColor(e.target.value)}
                    placeholder="Color inicial (ej. Negro Mate)"
                    className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                  <input
                    type="number"
                    min={0}
                    value={prodStock}
                    onChange={(e) => setProdStock(Math.max(0, Number(e.target.value)))}
                    placeholder="Stock inicial"
                    className="rounded-lg border border-zinc-800 bg-[#16181D] px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <DecimalInputControl
                    label="Costo unitario"
                    value={prodCost}
                    onChange={setProdCost}
                    min={0}
                    step={500}
                    sliderMax={150000}
                    prefix="$"
                    suffix="COP"
                  />
                  <DecimalInputControl
                    label="Precio de venta"
                    value={prodPrice}
                    onChange={setProdPrice}
                    min={0}
                    step={1000}
                    sliderMax={250000}
                    prefix="$"
                    suffix="COP"
                  />
                </div>
              </div>

              {/* Quick Guide Map */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-[#0D0E12]/40 p-3 text-[11px] sm:grid-cols-4">
                <div>
                  <p className="font-semibold text-violet-300">1. Inventario</p>
                  <p className="text-zinc-500">Colores, lotes e importación CSV</p>
                </div>
                <div>
                  <p className="font-semibold text-emerald-300">2. Ventas POS</p>
                  <p className="text-zinc-500">Cotizaciones, facturas y WhatsApp</p>
                </div>
                <div>
                  <p className="font-semibold text-blue-300">3. Producción</p>
                  <p className="text-zinc-500">Kanban del taller con tiempos</p>
                </div>
                <div>
                  <p className="font-semibold text-amber-300">4. Finanzas</p>
                  <p className="text-zinc-500">Doble partida, cierre y utilidades</p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between border-t border-zinc-800 bg-[#0D0E12]/90 px-5 py-3.5">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => {
              setError(null);
              setStep((s) => Math.max(1, s - 1));
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Anterior
          </button>

          <span className="text-[11px] text-zinc-500">Paso {step} de 5</span>

          {step < 5 ? (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              Siguiente <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Finalizar y Empezar
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
