import { useState } from 'react';
import { formatMetricValue } from '../../engine/formatters';
import { CurrencyDetected, NumberFormatSystem, SeriesPoint } from '../../engine/types';
import { ChartEmptyState, ChartReadoutBar } from './ChartChrome';
import {
  CHART_MONO_FONT,
  resolveSemanticHex,
  truncateChartLabel,
  useResolvedChartTheme,
} from './chartTheme';

interface HorizonSeriesChartProps {
  series: SeriesPoint[];
  primaryLabel: string;
  secondaryLabel: string;
  thresholdLabel?: string;
  currency: CurrencyDetected;
  numberSystem: NumberFormatSystem;
  accentHex: string;
  secondaryHex: string;
  darkMode?: boolean;
  onSelectPoint?: (xLabel: string) => void;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatHorizonXLabels(series: SeriesPoint[], maxChars: number): string[] {
  const isoYears = new Set<string>();
  const dateCounts = new Map<string, number>();

  for (const pt of series) {
    const t = pt.xLabel.trim();
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}:\d{2}))?/.exec(t);
    if (isoMatch) {
      isoYears.add(isoMatch[1]);
      const dayKey = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
      dateCounts.set(dayKey, (dateCounts.get(dayKey) ?? 0) + 1);
      continue;
    }
    const ymMatch = /^(\d{4})-(\d{2})$/.exec(t);
    if (ymMatch) {
      isoYears.add(ymMatch[1]);
      continue;
    }
    const slashMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    if (slashMatch) {
      isoYears.add(slashMatch[3]);
    }
  }

  const multiYear = isoYears.size > 1;

  const formatted = series.map((pt) => {
    const t = pt.xLabel.trim();
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}:\d{2}))?/.exec(t);
    if (isoMatch) {
      const [, yyyy, mm, dd, hhmm] = isoMatch;
      const monthName = SHORT_MONTHS[Number(mm) - 1];
      const dayKey = `${yyyy}-${mm}-${dd}`;
      if (hhmm && (dateCounts.get(dayKey) ?? 0) > 1) {
        return `${mm}-${dd} ${hhmm}`;
      }
      if (!multiYear && monthName) {
        return `${monthName} ${dd}`;
      }
      return `${yyyy.slice(2)}-${mm}-${dd}`;
    }

    const ymMatch = /^(\d{4})-(\d{2})$/.exec(t);
    if (ymMatch) {
      const monthName = SHORT_MONTHS[Number(ymMatch[2]) - 1];
      return monthName
        ? `${monthName} ${ymMatch[1].slice(2)}`
        : `${ymMatch[1].slice(2)}-${ymMatch[2]}`;
    }

    const slashMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    if (slashMatch) {
      return multiYear
        ? `${slashMatch[1]}/${slashMatch[2]}/${slashMatch[3].slice(2)}`
        : `${slashMatch[1]}/${slashMatch[2]}`;
    }

    return truncateChartLabel(t, maxChars);
  });

  const rawDistinct = new Set(series.map((s) => s.xLabel.trim())).size;
  const fmtDistinct = new Set(formatted).size;
  if (fmtDistinct < rawDistinct && maxChars >= 6) {
    return series.map((pt, idx) => {
      const raw = pt.xLabel.trim();
      if (raw.length <= maxChars || formatted[idx] === raw) return formatted[idx];
      const head = Math.ceil((maxChars - 1) / 2);
      const tail = Math.floor((maxChars - 1) / 2);
      return `${raw.slice(0, head)}…${raw.slice(raw.length - tail)}`;
    });
  }

  return formatted;
}

export function HorizonSeriesChart({
  series,
  primaryLabel,
  secondaryLabel,
  thresholdLabel,
  currency,
  numberSystem,
  accentHex,
  secondaryHex,
  darkMode,
  onSelectPoint,
}: HorizonSeriesChartProps) {
  const theme = useResolvedChartTheme(darkMode);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return <ChartEmptyState message="No horizon series records available" theme={theme} />;
  }

  const primaryColor = resolveSemanticHex(accentHex, theme.brass, theme.brass, theme.isDark);
  const lineColor = resolveSemanticHex(secondaryHex, theme.positive, theme.positive, theme.isDark);
  const negativeColor = theme.negative;

  const W = 600;
  const H = 256;
  const padL = 72;
  const padR = 20;
  const padT = 18;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  let maxVal = 0;
  let minVal = 0;
  for (const pt of series) {
    maxVal = Math.max(maxVal, pt.primary, pt.secondary ?? 0, pt.threshold ?? 0);
    minVal = Math.min(minVal, pt.primary, pt.secondary ?? 0, pt.threshold ?? 0);
  }
  const topDomain = maxVal > 0 ? maxVal * 1.12 : minVal < 0 ? 0 : 1;
  const botDomain = minVal < 0 ? minVal * 1.12 : 0;
  const span = Math.max(1e-6, topDomain - botDomain);

  const yOf = (v: number) => padT + (1 - (v - botDomain) / span) * plotH;
  const zeroY = yOf(0);
  const stepW = plotW / series.length;
  const barW = Math.min(36, Math.max(7, stepW * 0.5));

  const fmt = (v: number) =>
    formatMetricValue(Math.abs(v) < 1e-6 ? 0 : v, { currency, system: numberSystem, compact: true });

  const hasSecondary = series.some((s) => s.secondary !== undefined);
  const thresholdPoints = series.filter((s) => s.threshold !== undefined);
  const thresholdPoint = thresholdPoints[0];
  const thresholdVaries =
    thresholdPoints.length > 1 &&
    thresholdPoints.some((s) => s.threshold !== thresholdPoint?.threshold);
  const thresholdY = thresholdPoint?.threshold !== undefined ? yOf(thresholdPoint.threshold) : null;
  const thresholdPolyline = thresholdVaries
    ? series
        .map((s, idx) =>
          s.threshold !== undefined
            ? `${(padL + idx * stepW + stepW / 2).toFixed(1)},${yOf(s.threshold).toFixed(1)}`
            : null,
        )
        .filter(Boolean)
        .join(' ')
    : '';

  const linePoints = hasSecondary
    ? series
        .map((s, idx) => {
          const cx = padL + idx * stepW + stepW / 2;
          const cy = yOf(s.secondary ?? 0);
          return `${cx.toFixed(1)},${cy.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const rawTicks =
    botDomain < 0 && topDomain > 0
      ? [botDomain, botDomain * 0.5, 0, topDomain * 0.5, topDomain]
      : [0, 0.33, 0.66, 1].map((t) => botDomain + t * span);
  const ticks = rawTicks.map((tv) => (Math.abs(tv) < 1e-6 ? 0 : tv));
  const activeIdx = hoverIdx !== null ? hoverIdx : pinnedIdx !== null && pinnedIdx < series.length ? pinnedIdx : null;
  const active = activeIdx !== null ? series[activeIdx] : null;
  const maxLabelChars = series.length > 7 ? 10 : 12;
  const xAxisLabels = formatHorizonXLabels(series, maxLabelChars);
  let maxFormattedLen = 0;
  for (let i = 0; i < xAxisLabels.length; i++) {
    if (xAxisLabels[i].length > maxFormattedLen) maxFormattedLen = xAxisLabels[i].length;
  }
  const maxVisibleLabels = maxFormattedLen <= 7 ? 10 : 7;
  const labelStride =
    series.length <= maxVisibleLabels ? 1 : Math.ceil(series.length / maxVisibleLabels);
  const resolvedThresholdText =
    thresholdY !== null && thresholdPoint?.threshold !== undefined
      ? thresholdLabel ||
        (thresholdVaries ? 'Dynamic Threshold' : `Threshold ${fmt(thresholdPoint.threshold)}`)
      : null;

  return (
    <div className="relative min-w-0">
      <div
        className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1.5 text-[11px] mb-2"
        style={{ color: theme.inkSecondary, fontFamily: CHART_MONO_FONT }}
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-[2px] border"
            style={{ backgroundColor: primaryColor, borderColor: primaryColor }}
          />
          <span>{primaryLabel}</span>
        </span>
        {hasSecondary && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center w-3.5 h-2.5 relative">
              <span className="block w-full h-[1.5px]" style={{ backgroundColor: lineColor }} />
              <span
                className="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: lineColor }}
              />
            </span>
            <span>{secondaryLabel}</span>
          </span>
        )}
        {resolvedThresholdText && (
          <span
            className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 border text-[10.5px]"
            style={{
              borderColor: theme.warning,
              color: theme.warning,
              backgroundColor: theme.inset,
            }}
          >
            <span
              className="inline-block w-3 border-t-[1.5px] border-dashed"
              style={{ borderColor: theme.warning }}
            />
            <span>{resolvedThresholdText}</span>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-auto block select-none overflow-hidden"
        role="img"
        aria-label="Comparative horizon time and segment trajectory"
      >
        {ticks.map((tv, idx) => {
          const y = yOf(tv);
          const isZero = Math.abs(tv) < 1e-9;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={isZero ? theme.hairlineStrong : theme.gridLine}
                strokeWidth={1}
                strokeDasharray={isZero ? undefined : '2 3'}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize={10}
                fill={theme.inkMuted}
                style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
              >
                {fmt(tv)}
              </text>
            </g>
          );
        })}

        {botDomain < 0 && (
          <line
            x1={padL}
            y1={zeroY}
            x2={W - padR}
            y2={zeroY}
            stroke={theme.hairlineStrong}
            strokeWidth={1}
          />
        )}

        {thresholdY !== null && thresholdPoint?.threshold !== undefined && (
          <g>
            {thresholdVaries ? (
              <polyline
                fill="none"
                stroke={theme.warning}
                strokeWidth={1.25}
                strokeOpacity={0.78}
                strokeDasharray="4 3"
                points={thresholdPolyline}
              />
            ) : (
              <line
                x1={padL}
                y1={thresholdY}
                x2={W - padR}
                y2={thresholdY}
                stroke={theme.warning}
                strokeWidth={1.25}
                strokeOpacity={0.78}
                strokeDasharray="4 3"
              />
            )}
          </g>
        )}

        {series.map((pt, i) => {
          const cx = padL + i * stepW + stepW / 2;
          const yVal = yOf(pt.primary);
          const yTop = Math.min(zeroY, yVal);
          const h = Math.max(2, Math.abs(zeroY - yVal));
          const isActive = activeIdx === i;
          const barColor = pt.primary < 0 ? negativeColor : primaryColor;
          const shortX = xAxisLabels[i] ?? truncateChartLabel(pt.xLabel, maxLabelChars);
          const showLabel = series.length <= maxVisibleLabels || i % labelStride === 0;

          return (
            <g
              key={i}
              role="button"
              tabIndex={0}
              aria-label={`${pt.xLabel}: ${primaryLabel} ${fmt(pt.primary)}${
                pt.secondary !== undefined ? `, ${secondaryLabel} ${fmt(pt.secondary)}` : ''
              }`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)}
              onBlur={() => setHoverIdx(null)}
              onClick={() => {
                setPinnedIdx((prev) => (prev === i ? null : i));
                onSelectPoint?.(pt.xLabel);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setPinnedIdx((prev) => (prev === i ? null : i));
                  onSelectPoint?.(pt.xLabel);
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
              {isActive && (
                <line
                  x1={cx}
                  y1={padT}
                  x2={cx}
                  y2={padT + plotH}
                  stroke={barColor}
                  strokeOpacity={0.45}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
              )}
              <rect
                x={cx - barW / 2}
                y={yTop}
                width={barW}
                height={h}
                rx={1.5}
                fill={barColor}
                fillOpacity={activeIdx === null ? 0.8 : isActive ? 0.98 : 0.34}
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
                  {shortX}
                </text>
              )}
            </g>
          );
        })}

        {hasSecondary && series.length > 1 && (
          <>
            <polyline
              fill="none"
              stroke={theme.surface1}
              strokeOpacity={0.75}
              strokeWidth={3.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={linePoints}
              className="pointer-events-none"
            />
            <polyline
              fill="none"
              stroke={lineColor}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={linePoints}
              className="pointer-events-none"
            />
          </>
        )}

        {hasSecondary &&
          series.map((pt, i) => {
            const cx = padL + i * stepW + stepW / 2;
            const cy = yOf(pt.secondary ?? 0);
            const isHov = activeIdx === i;
            return (
              <g key={i} className="pointer-events-none">
                {isHov && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8}
                    fill="none"
                    stroke={lineColor}
                    strokeWidth={1}
                    strokeOpacity={0.55}
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHov ? 4.5 : 2.8}
                  fill={lineColor}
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
        idleMessage={`Hover or tap bars to compare ${primaryLabel} vs ${secondaryLabel}`}
        activeLeft={active ? active.xLabel : null}
        activeRight={
          active ? (
            <span>
              <span style={{ color: active.primary < 0 ? negativeColor : primaryColor }}>
                {primaryLabel}: <strong>{fmt(active.primary)}</strong>
              </span>
              {active.secondary !== undefined && (
                <>
                  <span style={{ color: theme.inkMuted }}> · </span>
                  <span style={{ color: lineColor }}>
                    {secondaryLabel}: <strong>{fmt(active.secondary)}</strong>
                  </span>
                </>
              )}
              {active.threshold !== undefined && (
                <>
                  <span style={{ color: theme.inkMuted }}> · </span>
                  <span style={{ color: theme.warning }}>
                    Threshold: <strong>{fmt(active.threshold)}</strong>
                  </span>
                </>
              )}
            </span>
          ) : null
        }
      />
    </div>
  );
}
