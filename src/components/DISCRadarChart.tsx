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
  barClass: string;
}[] = [
  { key: 'D', label: 'Dominance (D)', subtitle: 'Ketegasan & Pengambilan Keputusan', barClass: 'bg-[#d35400] dark:bg-[#ea6c1f]' },
  { key: 'I', label: 'Influence (I)', subtitle: 'Komunikasi Persuasif & Relasi', barClass: 'bg-[#111113] dark:bg-[#F3F1EC]' },
  { key: 'S', label: 'Steadiness (S)', subtitle: 'Kesabaran & Stabilitas Layanan', barClass: 'bg-[#404048] dark:bg-[#94A3B8]' },
  { key: 'C', label: 'Conscientiousness (C)', subtitle: 'Ketelitian & Kepatuhan SOP', barClass: 'bg-[#71717a] dark:bg-[#64748B]' },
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
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC]">
                  {dim.label}
                </span>
                {!compact && (
                  <span className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 ml-2">· {dim.subtitle}</span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                {adapted !== undefined && natural !== undefined && !compact && (
                  <span className="text-[#111113]/55 dark:text-[#F3F1EC]/55">
                    Adaptif {adapted} / Alami {natural}
                  </span>
                )}
                <span className="font-bold text-[#111113] dark:text-[#F3F1EC] w-9 text-right">{val}%</span>
              </div>
            </div>
            <div className="h-3 w-full bg-[#F8F7F4] dark:bg-[#0D1117] border border-[#111113] dark:border-[#3B4659] overflow-hidden relative">
              <div
                className={`h-full transition-all duration-300 ${dim.barClass}`}
                style={{ width: `${val}%` }}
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
                className={tick === 50 ? 'stroke-[#111113] dark:stroke-[#F3F1EC]/70' : 'stroke-zinc-300 dark:stroke-[#30363D]'}
                strokeDasharray={tick === 50 ? '3 3' : undefined}
                strokeWidth="1"
              />
              <text
                x={padX - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-[#111113]/60 dark:fill-[#F3F1EC]/60 text-[9px] font-mono"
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
              <line
                x1={x}
                y1={padY}
                x2={x}
                y2={padY + plotH}
                className="stroke-zinc-200 dark:stroke-[#30363D]"
                strokeWidth="1"
              />
              <text
                x={x}
                y={height - 4}
                textAnchor="middle"
                className="fill-[#111113] dark:fill-[#F3F1EC] text-[11px] font-bold font-mono"
              >
                {d}
              </text>
            </g>
          );
        })}

        <polyline
          fill="none"
          className="stroke-[#d35400] dark:stroke-[#fb923c]"
          strokeWidth="1.75"
          strokeDasharray="4 3"
          points={toPolyline(naturalPts)}
        />
        <polyline
          fill="none"
          className="stroke-[#111113] dark:stroke-[#F3F1EC]"
          strokeWidth="2.5"
          points={toPolyline(adaptedPts)}
        />

        {naturalPts.map((p) => (
          <rect
            key={`n-${p.dim}`}
            x={p.x - 3}
            y={p.y - 3}
            width="6"
            height="6"
            className="fill-white dark:fill-[#161B22] stroke-[#d35400] dark:stroke-[#fb923c]"
            strokeWidth="1.75"
          />
        ))}
        {adaptedPts.map((p) => (
          <rect
            key={`a-${p.dim}`}
            x={p.x - 4}
            y={p.y - 4}
            width="8"
            height="8"
            className="fill-[#111113] dark:fill-[#F3F1EC] stroke-white dark:stroke-[#161B22]"
            strokeWidth="1.5"
          />
        ))}
      </svg>

      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 mt-2 font-mono text-[11px] uppercase tracking-wider text-[#111113]/75 dark:text-[#F3F1EC]/75">
        <span className="inline-flex items-center gap-2">
          <span className="w-4 h-0.5 bg-[#111113] dark:bg-[#F3F1EC] inline-block" />
          Perilaku Adaptif (Kerja)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-4 h-0.5 border-t-2 border-dashed border-[#d35400] dark:border-[#fb923c] inline-block" />
          Kepribadian Alami
        </span>
      </div>
    </div>
  );
};
