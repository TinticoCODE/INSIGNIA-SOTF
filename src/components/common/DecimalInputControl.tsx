import React, { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

interface DecimalInputControlProps {
  label: string;
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  sliderMax?: number;
  prefix?: string;
  suffix?: string;
}

export const DecimalInputControl: React.FC<DecimalInputControlProps> = ({
  label,
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  sliderMax = 1000000,
  prefix,
  suffix,
}) => {
  const [text, setText] = useState<string>(String(value));

  const parseFlexibleNumber = (raw: string): number => {
    const cleaned = raw.replace(/[\s$]/g, '');
    if (!cleaned) return NaN;
    // Formato colombiano con separador de miles por punto: 68.000, 1.250.000, 28.875,50
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
      return Number(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    // Si tiene ambos separadores, el último indica decimales
    if (cleaned.includes('.') && cleaned.includes(',')) {
      if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
        return Number(cleaned.replace(/\./g, '').replace(',', '.'));
      }
      return Number(cleaned.replace(/,/g, ''));
    }
    return Number(cleaned.replace(',', '.'));
  };

  useEffect(() => {
    const parsed = parseFlexibleNumber(text);
    if (parsed !== value && !(text === '' && value === 0)) {
      setText(String(value));
    }
  }, [value]);

  const commitValue = (raw: string) => {
    setText(raw);
    const cleaned = raw.replace(/[\s$]/g, '');
    if (
      cleaned === '' ||
      cleaned === '.' ||
      cleaned === ',' ||
      cleaned.endsWith('.') ||
      cleaned.endsWith(',')
    ) {
      if (cleaned === '') onChange(min);
      return;
    }
    const num = parseFlexibleNumber(cleaned);
    if (!Number.isNaN(num) && Number.isFinite(num)) {
      const clamped =
        max !== undefined ? Math.min(max, Math.max(min, num)) : Math.max(min, num);
      onChange(Math.round(clamped * 100) / 100);
    }
  };

  const adjust = (delta: number) => {
    const next = Math.round((value + delta) * 100) / 100;
    const clamped =
      max !== undefined ? Math.min(max, Math.max(min, next)) : Math.max(min, next);
    setText(String(clamped));
    onChange(clamped);
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs text-zinc-400">{label}</label>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => adjust(-step)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-[#0D0E12] text-zinc-300 hover:bg-zinc-800"
          aria-label={`Disminuir ${label}`}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <div className="relative flex flex-1 items-center rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 focus-within:border-violet-500">
          {prefix && <span className="mr-1.5 text-xs text-zinc-500">{prefix}</span>}
          <input
            type="text"
            inputMode="decimal"
            value={text}
            onChange={(e) => commitValue(e.target.value)}
            onBlur={() => setText(String(value))}
            className="w-full bg-transparent text-xs font-medium text-zinc-100 focus:outline-none"
          />
          {suffix && <span className="ml-1.5 text-xs text-zinc-500">{suffix}</span>}
        </div>

        <button
          type="button"
          onClick={() => adjust(step)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-[#0D0E12] text-zinc-300 hover:bg-zinc-800"
          aria-label={`Aumentar ${label}`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <input
        type="range"
        min={min}
        max={Math.max(sliderMax, value)}
        step={step < 1 ? step : Math.max(0.5, step / 10)}
        value={value}
        onChange={(e) => {
          const num = Number(e.target.value);
          setText(String(num));
          onChange(num);
        }}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-violet-500"
      />
    </div>
  );
};
