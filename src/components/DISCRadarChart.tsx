import React from 'react';
import { DISCDimension, DISCScores } from '../types/hr';

interface DISCRadarChartProps {
  scores: DISCScores;
  adaptedScores?: DISCScores;
  naturalScores?: DISCScores;
  compact?: boolean;
}

const DIM_META: {
  key: DISCDimension;
  label: string;
  subtitle: string;
  barColor: string;
}[] = [
  { key: 'D', label: 'Dominance (D)', subtitle: 'Ketegasan & Pengambilan Keputusan', barColor: '#DC2626' },
  { key: 'I', label: 'Influence (I)', subtitle: 'Komunikasi Persuasif & Relasi', barColor: '#D97706' },
  { key: 'S', label: 'Steadiness (S)', subtitle: 'Kesabaran & Stabilitas Layanan', barColor: '#16A34A' },
  { key: 'C', label: 'Conscientiousness (C)', subtitle: 'Ketelitian & Kepatuhan SOP', barColor: '#0284C7' },
];

export const DISCProfileBars: React.FC<DISCRadarChartProps> = ({
  scores,
  adaptedScores,
  naturalScores,
  compact = false,
}) => {
  return (
    <div className="space-y-3.5">
      {DIM_META.map((dim) => {
        const val = scores[dim.key];
        const adapted = adaptedScores?.[dim.key];
        const natural = naturalScores?.[dim.key];

        return (
          <div key={dim.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-slate-900">{dim.label}</span>
                {!compact && (
                  <span className="text-xs text-slate-500 ml-2">· {dim.subtitle}</span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                {adapted !== undefined && natural !== undefined && !compact && (
                  <span className="text-slate-400">
                    Adaptif {adapted} / Alami {natural}
                  </span>
                )}
                <span className="font-semibold text-slate-900 w-9 text-right">{val}%</span>
              </div>
            </div>
            <div className="h-2.5 w-full bg-slate-100 border border-slate-200 overflow-hidden relative">
              <div
                className="h-full transition-all duration-300"
                style={{ width: `${val}%`, backgroundColor: dim.barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const DISCSvgLineGraph: React.FC<{
  adapted: DISCScores;
  natural: DISCScores;
}> = ({ adapted, natural }) => {
  const dims: DISCDimension[] = ['D', 'I', 'S', 'C'];
  const width = 340;
  const height = 180;
  const padX = 44;
  const padY = 24;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const getCoords = (source: DISCScores) =>
    dims.map((d, idx) => {
      const x = padX + (idx / 3) * plotW;
      const y = padY + plotH - (source[d] / 100) * plotH;
      return { x, y, val: source[d], dim: d };
    });

  const adaptedPts = getCoords(adapted);
  const naturalPts = getCoords(natural);

  const toPolyline = (pts: { x: number; y: number }[]) =>
    pts.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = padY + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke={tick === 50 ? '#94A3B8' : '#E2E8F0'}
                strokeDasharray={tick === 50 ? '3 3' : undefined}
                strokeWidth="1"
              />
              <text
                x={padX - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[9px] font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {dims.map((d, idx) => {
          const x = padX + (idx / 3) * plotW;
          return (
            <g key={d}>
              <line x1={x} y1={padY} x2={x} y2={padY + plotH} stroke="#F1F5F9" strokeWidth="1" />
              <text
                x={x}
                y={height - 4}
                textAnchor="middle"
                className="fill-slate-700 text-[11px] font-semibold font-mono"
              >
                {d}
              </text>
            </g>
          );
        })}

        <polyline
          fill="none"
          stroke="#64748B"
          strokeWidth="1.75"
          strokeDasharray="4 3"
          points={toPolyline(naturalPts)}
        />
        <polyline
          fill="none"
          stroke="#0F172A"
          strokeWidth="2.25"
          points={toPolyline(adaptedPts)}
        />

        {naturalPts.map((p) => (
          <circle key={`n-${p.dim}`} cx={p.x} cy={p.y} r="3.5" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.75" />
        ))}
        {adaptedPts.map((p) => (
          <circle key={`a-${p.dim}`} cx={p.x} cy={p.y} r="4" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.5" />
        ))}
      </svg>

      <div className="flex items-center justify-center gap-6 mt-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-2">
          <span className="w-4 h-0.5 bg-slate-900 inline-block" />
          Perilaku Adaptif (Kerja)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-4 h-0.5 border-t-2 border-dashed border-slate-500 inline-block" />
          Kepribadian Alami
        </span>
      </div>
    </div>
  );
};
