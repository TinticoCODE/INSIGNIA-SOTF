import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import { DecimalInputControl } from '../common/DecimalInputControl';

export const CalculadoraView: React.FC = () => {
  const { settings } = useStore();
  const [blankCost, setBlankCost] = useState(28000);
  const [transportCost, setTransportCost] = useState(1500);
  const [packagingCost, setPackagingCost] = useState(3800);
  const [laserMinutes, setLaserMinutes] = useState(12);
  const [hourlyRate, setHourlyRate] = useState(settings.laserHourlyRateCop);
  const [electricityPerHour, setElectricityPerHour] = useState(settings.electricityCostPerHourCop);
  const [depreciationPerPiece, setDepreciationPerPiece] = useState(1200);
  const [commissionPct, setCommissionPct] = useState(3);
  const [marginPct, setMarginPct] = useState(settings.defaultMarginPercent);
  const [promoDiscountPct, setPromoDiscountPct] = useState(0);
  const [quantity, setQuantity] = useState(1);

  const laserWorkCost = (laserMinutes / 60) * hourlyRate;
  const electricityCost = (laserMinutes / 60) * electricityPerHour;
  const baseUnitCost =
    blankCost +
    transportCost +
    packagingCost +
    laserWorkCost +
    electricityCost +
    depreciationPerPiece;

  // Fórmula exacta: Precio = Costo / (1 - Margen - Comisión)
  const marginFrac = Math.min(0.85, Math.max(0.05, marginPct / 100));
  const commFrac = Math.min(0.5, Math.max(0, commissionPct / 100));
  const denominator = Math.max(0.05, 1 - marginFrac - commFrac);
  const suggestedUnitPrice = baseUnitCost / denominator;
  const discountedUnitPrice = suggestedUnitPrice * (1 - promoDiscountPct / 100);
  const commissionAmount = discountedUnitPrice * commFrac;
  const totalCostWithCommission = baseUnitCost + commissionAmount;
  const unitProfit = discountedUnitPrice - totalCostWithCommission;
  const effectiveMarginPct =
    discountedUnitPrice > 0 ? (unitProfit / discountedUnitPrice) * 100 : 0;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
          Calculadora de Costos y Rentabilidad
        </h2>
        <p className="text-xs text-zinc-500">
          Fórmula: Precio = Costo total / (1 − Margen objetivo) · Incluye transporte, energía, depreciación y simulador de descuentos
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div
          className="space-y-4 rounded-xl border p-5 lg:col-span-7"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DecimalInputControl
              label="Adquisición blanco"
              value={blankCost}
              onChange={setBlankCost}
              min={0}
              step={500}
              sliderMax={200000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Transporte / flete"
              value={transportCost}
              onChange={setTransportCost}
              min={0}
              step={250}
              sliderMax={50000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Material / empaque"
              value={packagingCost}
              onChange={setPackagingCost}
              min={0}
              step={250}
              sliderMax={50000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Tiempo de láser"
              value={laserMinutes}
              onChange={setLaserMinutes}
              min={0}
              step={0.5}
              sliderMax={120}
              suffix="min"
            />
            <DecimalInputControl
              label="Hora trabajo láser"
              value={hourlyRate}
              onChange={setHourlyRate}
              min={0}
              step={1000}
              sliderMax={200000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Electricidad / hora"
              value={electricityPerHour}
              onChange={setElectricityPerHour}
              min={0}
              step={100}
              sliderMax={20000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Depreciación / pieza"
              value={depreciationPerPiece}
              onChange={setDepreciationPerPiece}
              min={0}
              step={100}
              sliderMax={20000}
              prefix="$"
              suffix="COP"
            />
            <DecimalInputControl
              label="Comisión pasarela"
              value={commissionPct}
              onChange={setCommissionPct}
              min={0}
              max={50}
              step={0.5}
              sliderMax={25}
              suffix="%"
            />
            <DecimalInputControl
              label="Margen objetivo"
              value={marginPct}
              onChange={setMarginPct}
              min={5}
              max={90}
              step={0.5}
              sliderMax={85}
              suffix="%"
            />
            <DecimalInputControl
              label="Simulador descuento"
              value={promoDiscountPct}
              onChange={setPromoDiscountPct}
              min={0}
              max={60}
              step={0.5}
              sliderMax={50}
              suffix="%"
            />
            <DecimalInputControl
              label="Cantidad del lote"
              value={quantity}
              onChange={(v) => setQuantity(Math.max(1, Math.round(v)))}
              min={1}
              step={1}
              sliderMax={200}
              suffix="uds"
            />
          </div>
        </div>

        <div
          className="flex flex-col justify-between rounded-xl border p-5 lg:col-span-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Calculator className="h-4 w-4 text-violet-400" />
              Análisis de Rentabilidad
            </div>
            <div className="space-y-2 border-t border-zinc-800 pt-3 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>Tiempo + Energía láser:</span>
                <span>
                  {formatMoney(
                    laserWorkCost + electricityCost,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Costo base producción:</span>
                <span className="font-semibold text-zinc-200">
                  {formatMoney(baseUnitCost, settings.currency, settings.exchangeRateCopPerUsd)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Comisión pasarela ({commissionPct}%):</span>
                <span className="text-amber-400">
                  {formatMoney(commissionAmount, settings.currency, settings.exchangeRateCopPerUsd)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Costo total + comisión:</span>
                <span className="font-semibold text-zinc-200">
                  {formatMoney(
                    totalCostWithCommission,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Precio final c/u {promoDiscountPct > 0 ? `(desc. ${promoDiscountPct}%)` : ''}:</span>
                <span className="font-semibold text-violet-300">
                  {formatMoney(
                    discountedUnitPrice,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Utilidad neta / Margen efectivo:</span>
                <span className="font-semibold text-[#22C55E]">
                  +{formatMoney(unitProfit, settings.currency, settings.exchangeRateCopPerUsd)} (
                  {effectiveMarginPct.toFixed(1)}%)
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-zinc-800 bg-[#0D0E12] p-4">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">
              Precio Sugerido ({quantity} {quantity === 1 ? 'pieza' : 'piezas'})
            </p>
            <p className="mt-1 text-2xl font-bold text-violet-400">
              {formatMoney(
                discountedUnitPrice * quantity,
                settings.currency,
                settings.exchangeRateCopPerUsd
              )}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {formatMoney(discountedUnitPrice, settings.currency, settings.exchangeRateCopPerUsd)}{' '}
              c/u
              {effectiveMarginPct < settings.minMarginPercent && (
                <span className="ml-2 text-red-400">
                  (Debajo del margen mínimo {settings.minMarginPercent}%)
                </span>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
