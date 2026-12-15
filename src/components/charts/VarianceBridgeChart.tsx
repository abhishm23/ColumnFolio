import { useState } from 'react';
import { formatMetricValue } from '../../engine/formatters';
import { BridgeStep, CurrencyDetected, NumberFormatSystem } from '../../engine/types';
import { ChartEmptyState, ChartReadoutBar } from './ChartChrome';
import {
  CHART_MONO_FONT,
  resolveSemanticHex,
  truncateChartLabel,
  useResolvedChartTheme,
} from './chartTheme';

interface VarianceBridgeChartProps {
  steps: BridgeStep[];
  currency: CurrencyDetected;
  numberSystem: NumberFormatSystem;
  accentHex: string;
  positiveHex: string;
  negativeHex: string;
  darkMode?: boolean;
}

export function VarianceBridgeChart({
  steps,
  currency,
  numberSystem,
  accentHex,
  positiveHex,
  negativeHex,
  darkMode,
}: VarianceBridgeChartProps) {
  const theme = useResolvedChartTheme(darkMode);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  if (steps.length === 0) {
    return (
      <ChartEmptyState
        message="No variance bridge steps available for selection"
        theme={theme}
      />
    );
  }

  const anchorColor = resolveSemanticHex(accentHex, theme.brass, theme.brass, theme.isDark);
  const posColor = resolveSemanticHex(positiveHex, theme.positive, theme.positive, theme.isDark);
  const negColor = resolveSemanticHex(negativeHex, theme.negative, theme.negative, theme.isDark);

  const W = 600;
  const H = 268;
  const padL = 72;
  const padR = 20;
  const padT = 30;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const computed: { step: BridgeStep; startVal: number; endVal: number }[] = [];
  let current = 0;
  let minVal = 0;
  let maxVal = 0;

  for (const s of steps) {
    if (s.stepType === 'anchor' || s.stepType === 'total' || s.stepType === 'subtotal') {
      const startVal = 0;
      const endVal = s.value;
      current = s.value;
      minVal = Math.min(minVal, startVal, endVal);
      maxVal = Math.max(maxVal, startVal, endVal);
      computed.push({ step: s, startVal, endVal });
    } else {
      const startVal = current;
      const endVal = current + s.value;
      current = endVal;
      minVal = Math.min(minVal, startVal, endVal);
      maxVal = Math.max(maxVal, startVal, endVal);
      computed.push({ step: s, startVal, endVal });
    }
  }

  const paddingSpan = Math.max(1e-6, (maxVal - minVal) * 0.14);
  const domainMin = minVal < 0 ? minVal - paddingSpan * 0.5 : 0;
  const domainMax = maxVal > 0 ? maxVal + paddingSpan : minVal < 0 ? 0 : 1;
  const span = Math.max(1e-6, domainMax - domainMin);

  const yOf = (val: number) => padT + (1 - (val - domainMin) / span) * plotH;
  const stepWidth = plotW / computed.length;
  const barWidth = Math.min(48, Math.max(16, stepWidth * 0.58));

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const raw = domainMin + t * span;
    return Math.abs(raw) < 1e-6 ? 0 : raw;
  });
  const fmt = (v: number, signed = false) =>
    formatMetricValue(Math.abs(v) < 1e-6 ? 0 : v, {
      currency,
      system: numberSystem,
      compact: true,
      signed,
    });

  const activeIdx =
    hoverIdx !== null ? hoverIdx : pinnedIdx !== null && pinnedIdx < computed.length ? pinnedIdx : null;
  const activeItem = activeIdx !== null ? computed[activeIdx] : null;
  const denseSteps = computed.length > 7;
  const labelStride = Math.max(1, Math.ceil(computed.length / 6));
  const labelSlotW = stepWidth * (denseSteps ? labelStride : 1);
  const maxChars = Math.max(5, Math.min(12, Math.floor((labelSlotW - 10) / 6.2)));

  return (
    <div className="relative min-w-0">
      <div
        className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[11px] mb-1.5"
        style={{ color: theme.inkSecondary, fontFamily: CHART_MONO_FONT }}
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-[2px]"
            style={{ backgroundColor: anchorColor }}
          />
          <span>Anchor / Total</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-[2px]"
            style={{ backgroundColor: posColor }}
          />
          <span>Positive</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-[2px]"
            style={{ backgroundColor: negColor }}
          />
          <span>Negative</span>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-auto block select-none overflow-hidden"
        role="img"
        aria-label="Deterministic financial variance waterfall bridge"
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
                strokeDasharray={isZero ? undefined : '2 3'}
                strokeWidth={1}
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

        {computed.map((item, i) => {
          const xCenter = padL + i * stepWidth + stepWidth / 2;
          const xLeft = xCenter - barWidth / 2;
          const yStart = yOf(item.startVal);
          const yEnd = yOf(item.endVal);
          const yTop = Math.min(yStart, yEnd);
          const rectH = Math.max(2.5, Math.abs(yEnd - yStart));
          const yBot = yTop + rectH;

          const isAnchorLike =
            item.step.stepType === 'anchor' ||
            item.step.stepType === 'total' ||
            item.step.stepType === 'subtotal';

          const fill = isAnchorLike
            ? anchorColor
            : item.step.value >= 0
              ? posColor
              : negColor;

          const isActive = activeIdx === i;
          const nextItem = computed[i + 1];
          const connectorY = yEnd;
          const shortLabel = truncateChartLabel(item.step.label, maxChars);
          const showTopNum = !denseSteps || isActive || isAnchorLike;
          const isDownwardDelta = !isAnchorLike && item.step.value < 0;
          const placeBelow = isDownwardDelta && yBot + 15 <= H - padB;
          const valY = placeBelow ? yBot + 12 : Math.max(12, yTop - 6);
          const showXLabel = !denseSteps || i % labelStride === 0;

          return (
            <g
              key={i}
              role="button"
              tabIndex={0}
              aria-label={`${item.step.label}: ${fmt(item.step.value, !isAnchorLike)}, cumulative ${fmt(item.endVal)}`}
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
                x={padL + i * stepWidth + 1}
                y={padT}
                width={Math.max(4, stepWidth - 2)}
                height={plotH}
                fill={theme.ink}
                fillOpacity={isActive ? 0.045 : 0}
              />

              {nextItem && (
                <line
                  x1={xLeft + barWidth}
                  y1={connectorY}
                  x2={padL + (i + 1) * stepWidth + stepWidth / 2 - barWidth / 2}
                  y2={connectorY}
                  stroke={theme.inkMuted}
                  strokeOpacity={0.55}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
              )}

              <rect
                x={xLeft}
                y={yTop}
                width={barWidth}
                height={rectH}
                rx={1.5}
                fill={fill}
                fillOpacity={activeIdx === null ? 0.86 : isActive ? 1 : 0.36}
                stroke={fill}
                strokeWidth={1}
                strokeOpacity={isActive ? 1 : 0.6}
                className="transition-opacity duration-150"
              />

              {showTopNum && (
                <text
                  x={xCenter}
                  y={valY}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={isActive ? 600 : 500}
                  fill={isActive ? theme.ink : theme.inkSecondary}
                  style={{ fontFamily: CHART_MONO_FONT, fontVariantNumeric: 'tabular-nums' }}
                >
                  {fmt(item.step.value, !isAnchorLike)}
                </text>
              )}

              {showXLabel && (
                <text
                  x={xCenter}
                  y={H - 16}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={isActive ? 600 : 400}
                  fill={isActive ? theme.ink : theme.inkMuted}
                  style={{ fontFamily: CHART_MONO_FONT }}
                >
                  {shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <ChartReadoutBar
        theme={theme}
        isActive={activeItem !== null}
        idleMessage="Hover or tap any waterfall step to inspect delta & running balance"
        activeLeft={
          activeItem ? (
            <span>
              <strong>{activeItem.step.label}</strong>
              {activeItem.step.detail ? (
                <span style={{ color: theme.inkSecondary }}> · {activeItem.step.detail}</span>
              ) : null}
            </span>
          ) : null
        }
        activeRight={
          activeItem ? (
            <span>
              Delta <strong>{fmt(activeItem.step.value, true)}</strong> · Cumulative{' '}
              <strong>{fmt(activeItem.endVal)}</strong>
            </span>
          ) : null
        }
      />
    </div>
  );
}
