import { useState } from 'react';
import { formatMetricValue } from '../../engine/formatters';
import { CurrencyDetected, NumberFormatSystem, ParetoItem } from '../../engine/types';
import { ChartEmptyState, ChartReadoutBar } from './ChartChrome';
import {
  CHART_MONO_FONT,
  resolveSemanticHex,
  truncateChartLabel,
  useResolvedChartTheme,
} from './chartTheme';

interface ParetoConcentrationChartProps {
  items: ParetoItem[];
  primaryLabel: string;
  secondaryLabel: string;
  currency: CurrencyDetected;
  numberSystem: NumberFormatSystem;
  accentHex: string;
  warningHex: string;
  darkMode?: boolean;
}

export function ParetoConcentrationChart({
  items,
  primaryLabel,
  secondaryLabel,
  currency,
  numberSystem,
  accentHex,
  warningHex,
  darkMode,
}: ParetoConcentrationChartProps) {
  const theme = useResolvedChartTheme(darkMode);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  if (items.length === 0) {
    return <ChartEmptyState message="No entity concentration rows available" theme={theme} />;
  }

  const barColor = resolveSemanticHex(accentHex, theme.brass, theme.brass, theme.isDark);
  const curveColor = resolveSemanticHex(warningHex, theme.warning, theme.warning, theme.isDark);

  const W = 600;
  const H = 264;
  const padL = 72;
  const padR = 46;
  const padT = 20;
  const padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  let maxAbs = 1e-6;
  for (let i = 0; i < items.length; i++) {
    const v = Math.abs(items[i].primaryValue);
    if (Number.isFinite(v) && v > maxAbs) maxAbs = v;
  }
  const stepW = plotW / items.length;
  const barW = Math.min(40, Math.max(8, stepW * 0.56));

  const yPct = (pct: number) => padT + (1 - Math.min(100, Math.max(0, pct)) / 100) * plotH;
  const fmt = (v: number) =>
    formatMetricValue(Math.abs(v) < 1e-6 ? 0 : v, {
      currency,
      system: numberSystem,
      compact: true,
    });

  const curvePts = items
    .map((d, i) => {
      const cx = padL + i * stepW + stepW / 2;
      return `${cx.toFixed(1)},${yPct(d.cumulativeSharePct).toFixed(1)}`;
    })
    .join(' ');

  const y80 = yPct(80);
  const y50 = yPct(50);
  const activeIdx = hoverIdx !== null ? hoverIdx : pinnedIdx !== null && pinnedIdx < items.length ? pinnedIdx : null;
  const active = activeIdx !== null ? items[activeIdx] : null;
  const labelStride = Math.max(1, Math.ceil(items.length / 6));
  const maxChars = items.length > 6 ? 8 : 11;

  return (
    <div className="relative min-w-0">
      <div
        className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[11px] mb-1.5"
        style={{ color: theme.inkSecondary, fontFamily: CHART_MONO_FONT }}
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-[2px] border"
            style={{ backgroundColor: barColor, borderColor: barColor }}
          />
          <span>{primaryLabel}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center w-3.5 h-2.5 relative">
            <span className="block w-full h-[1.5px]" style={{ backgroundColor: curveColor }} />
            <span
              className="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: curveColor }}
            />
          </span>
          <span>Cumulative %</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-3.5 border-t border-dashed"
            style={{ borderColor: curveColor }}
          />
          <span>80% Cutoff</span>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-auto block select-none overflow-hidden"
        role="img"
        aria-label="Pareto entity concentration and 80 percent cumulative threshold curve"
      >
        {/* Horizontal gridlines */}
        <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke={theme.gridLine} strokeWidth={1} strokeDasharray="2 3" />
        <line x1={padL} y1={y50} x2={W - padR} y2={y50} stroke={theme.gridLine} strokeWidth={1} strokeDasharray="2 3" />
        <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke={theme.hairlineStrong} strokeWidth={1} />

        {/* 80% Pareto threshold */}
        <line
          x1={padL}
          y1={y80}
          x2={W - padR}
          y2={y80}
          stroke={curveColor}
          strokeOpacity={0.62}
          strokeWidth={1}
          strokeDasharray="4 3"
        />

        {/* Left Y-axis (absolute magnitude) */}
        <text
          x={padL - 8}
          y={padT + 3.5}
          textAnchor="end"
          fontSize={10}
          fill={theme.inkMuted}
          style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
        >
          {fmt(maxAbs)}
        </text>
        <text
          x={padL - 8}
          y={y50 + 3.5}
          textAnchor="end"
          fontSize={10}
          fill={theme.inkMuted}
          style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
        >
          {fmt(maxAbs * 0.5)}
        </text>
        <text
          x={padL - 8}
          y={H - padB + 3}
          textAnchor="end"
          fontSize={10}
          fill={theme.inkMuted}
          style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
        >
          0
        </text>

        {/* Right Y-axis (cumulative percentage) */}
        <text
          x={W - padR + 7}
          y={padT + 3.5}
          fontSize={10}
          fill={theme.inkMuted}
          style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
        >
          100%
        </text>
        <text
          x={W - padR + 7}
          y={y80 + 3.5}
          fontSize={10}
          fontWeight={600}
          fill={curveColor}
          style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
        >
          80%
        </text>
        <text
          x={W - padR + 7}
          y={H - padB + 3}
          fontSize={10}
          fill={theme.inkMuted}
          style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
        >
          0%
        </text>

        {/* Entity bars */}
        {items.map((item, i) => {
          const cx = padL + i * stepW + stepW / 2;
          const barH = Math.max(2, (Math.abs(item.primaryValue) / maxAbs) * plotH);
          const yTop = H - padB - barH;
          const isActive = activeIdx === i;
          const shortName = truncateChartLabel(item.entity, maxChars);
          const showLabel = items.length <= 6 || i % labelStride === 0;

          return (
            <g
              key={i}
              role="button"
              tabIndex={0}
              aria-label={`${item.entity}: ${primaryLabel} ${fmt(item.primaryValue)}, cumulative ${item.cumulativeSharePct.toFixed(1)}%`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)}
              onBlur={() => setHoverIdx(null)}
              onClick={() => setPinnedIdx((prev) => (prev === i ? null : i))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setPinnedIdx((prev) => (prev === i ? null : i));
                }
              }}
              className="cursor-pointer focus:outline-none"
            >
              <rect
                x={padL + i * stepW + 1}
                y={padT}
                width={Math.max(4, stepW - 2)}
                height={plotH}
                fill={theme.ink}
                fillOpacity={isActive ? 0.045 : 0}
              />
              <rect
                x={cx - barW / 2}
                y={yTop}
                width={barW}
                height={barH}
                rx={1.5}
                fill={barColor}
                fillOpacity={activeIdx === null ? 0.78 : isActive ? 0.98 : 0.3}
                stroke={barColor}
                strokeWidth={1}
                strokeOpacity={isActive ? 1 : 0.55}
                className="transition-opacity duration-150"
              />
              {showLabel && (
                <text
                  x={cx}
                  y={H - 16}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={isActive ? 600 : 400}
                  fill={isActive ? theme.ink : theme.inkMuted}
                  style={{ fontFamily: CHART_MONO_FONT }}
                >
                  {shortName}
                </text>
              )}
            </g>
          );
        })}

        {/* Cumulative Concentration Curve with crisp surface halo */}
        {items.length > 1 && (
          <>
            <polyline
              fill="none"
              stroke={theme.surface1}
              strokeOpacity={0.75}
              strokeWidth={3.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={curvePts}
              className="pointer-events-none"
            />
            <polyline
              fill="none"
              stroke={curveColor}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={curvePts}
              className="pointer-events-none"
            />
          </>
        )}
        {items.map((item, i) => {
          const cx = padL + i * stepW + stepW / 2;
          const cy = yPct(item.cumulativeSharePct);
          const isHov = activeIdx === i;
          return (
            <g key={i} className="pointer-events-none">
              {isHov && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={8}
                  fill="none"
                  stroke={curveColor}
                  strokeWidth={1}
                  strokeOpacity={0.55}
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isHov ? 4.6 : 3}
                fill={curveColor}
                stroke={theme.surface1}
                strokeWidth={1.5}
              />
            </g>
          );
        })}
      </svg>

      <ChartReadoutBar
        theme={theme}
        isActive={active !== null}
        idleMessage="Hover or tap entities to inspect share & 80% Pareto cutoff"
        activeLeft={
          active ? (
            <span>
              {active.entity}
              {active.flagLabel ? (
                <span style={{ color: curveColor }}> · {active.flagLabel}</span>
              ) : null}
            </span>
          ) : null
        }
        activeRight={
          active ? (
            <span>
              {primaryLabel} <strong>{fmt(active.primaryValue)}</strong> · {secondaryLabel}{' '}
              <strong>{fmt(active.secondaryValue)}</strong> ·{' '}
              <span style={{ color: curveColor }}>
                Cum <strong>{active.cumulativeSharePct.toFixed(1)}%</strong>
              </span>
            </span>
          ) : null
        }
      />
    </div>
  );
}
