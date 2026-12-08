import React from 'react';

interface MiniGaugeProps {
  label: string;
  value: number; // 0-100
  statusText: string;
  color: string;
}

export const MiniGauge: React.FC<MiniGaugeProps> = ({ label, value, statusText, color }) => {
  const clamped = Math.max(0, Math.min(100, value));
  const angle = -90 + (clamped / 100) * 180;

  return (
    <div className="flex flex-col items-center">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
        {label}
      </span>
      <div className="relative mt-1 h-12 w-24">
        <svg viewBox="0 0 100 55" className="h-full w-full overflow-visible">
          {/* Background arc */}
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke="#27272A"
            strokeWidth="7"
            strokeLinecap="round"
          />
          {/* Colored segments */}
          <path
            d="M 10 50 A 40 40 0 0 1 35 13"
            fill="none"
            stroke="#EF4444"
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.85"
          />
          <path
            d="M 38 12 A 40 40 0 0 1 62 12"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.85"
          />
          <path
            d="M 65 13 A 40 40 0 0 1 90 50"
            fill="none"
            stroke="#22C55E"
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.85"
          />
          {/* Needle */}
          <g transform={`translate(50, 50) rotate(${angle})`}>
            <line x1="0" y1="0" x2="0" y2="-32" stroke="#F4F4F5" strokeWidth="2" strokeLinecap="round" />
            <circle cx="0" cy="0" r="3.5" fill="#F4F4F5" />
          </g>
        </svg>
      </div>
      <span className="text-lg font-bold leading-none" style={{ color }}>
        {Math.round(clamped)}
      </span>
      <span className="mt-0.5 text-[11px] font-medium" style={{ color }}>
        {statusText}
      </span>
    </div>
  );
};
