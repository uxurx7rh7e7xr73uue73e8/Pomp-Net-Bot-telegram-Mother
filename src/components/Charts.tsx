import { useState } from 'react';

interface SeriesPoint {
  label: string;
  primary: number;
  secondary?: number;
}

export function AnalyticsAreaChart({
  data,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#8b5cf6',
  secondaryColor = '#38bdf8',
  valueUnit = '',
}: {
  data: SeriesPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  valueUnit?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-slate-400">
        داده‌ای برای نمایش نمودار ثبت نشده است.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padX = 28;
  const padY = 20;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.primary, d.secondary || 0))
  );

  const getX = (idx: number) =>
    data.length === 1 ? padX + plotW / 2 : padX + (idx / (data.length - 1)) * plotW;
  const getY = (val: number) => padY + plotH - (val / maxVal) * plotH;

  const primaryPoints = data.map((d, i) => `${getX(i)},${getY(d.primary)}`).join(' ');
  const primaryArea = `${getX(0)},${padY + plotH} ${primaryPoints} ${getX(data.length - 1)},${padY + plotH}`;

  const secondaryPoints = secondaryLabel
    ? data.map((d, i) => `${getX(i)},${getY(d.secondary || 0)}`).join(' ')
    : '';

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="relative w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-3 text-xs text-slate-400">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-2 text-slate-200">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: primaryColor }} />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="flex items-center gap-2 text-slate-300">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: secondaryColor }} />
              {secondaryLabel}
            </span>
          )}
        </div>
        {hovered ? (
          <div className="font-mono tabular-nums text-slate-200">
            {hovered.label} · {hovered.primary.toLocaleString('fa-IR')} {valueUnit}
            {secondaryLabel ? ` / ${(hovered.secondary || 0).toLocaleString('fa-IR')}` : ''}
          </div>
        ) : (
          <div className="font-mono tabular-nums text-slate-500">۷ روز اخیر</div>
        )}
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 overflow-visible" role="img" aria-label={primaryLabel}>
        <defs>
          <linearGradient id="faoximaChartGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primaryColor} stopOpacity="0.32" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padY + plotH * (1 - t);
          return (
            <line
              key={t}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="rgba(148,163,184,0.1)"
              strokeDasharray="3 3"
            />
          );
        })}

        <polygon points={primaryArea} fill="url(#faoximaChartGrad)" />
        <polyline
          fill="none"
          stroke={primaryColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={primaryPoints}
        />

        {secondaryLabel && (
          <polyline
            fill="none"
            stroke={secondaryColor}
            strokeWidth="2"
            strokeDasharray="5 4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={secondaryPoints}
          />
        )}

        {data.map((d, idx) => {
          const cx = getX(idx);
          const cy = getY(d.primary);
          return (
            <g
              key={d.label}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect x={cx - 24} y={0} width={48} height={height} fill="transparent" />
              <circle
                cx={cx}
                cy={cy}
                r={hoveredIdx === idx ? 5 : 3.2}
                fill={primaryColor}
                stroke="#07070b"
                strokeWidth="1.5"
              />
              <text
                x={cx}
                y={height - 2}
                textAnchor="middle"
                fill="#64748b"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {d.label.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
