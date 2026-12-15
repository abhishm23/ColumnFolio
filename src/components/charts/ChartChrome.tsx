import type { ReactNode } from 'react';
import { CHART_MONO_FONT, ResolvedChartTheme } from './chartTheme';

interface ChartEmptyStateProps {
  message: string;
  theme: ResolvedChartTheme;
}

export function ChartEmptyState({ message, theme }: ChartEmptyStateProps) {
  return (
    <div
      className="min-h-[220px] rounded-md border border-dashed flex items-center justify-center px-4 text-center text-xs uppercase tracking-wider"
      style={{
        borderColor: theme.hairlineStrong,
        backgroundColor: theme.inset,
        color: theme.inkMuted,
        fontFamily: CHART_MONO_FONT,
      }}
    >
      {message}
    </div>
  );
}

interface ChartReadoutBarProps {
  theme: ResolvedChartTheme;
  activeLeft?: ReactNode;
  activeRight?: ReactNode;
  idleMessage: string;
  isActive: boolean;
}

export function ChartReadoutBar({
  theme,
  activeLeft,
  activeRight,
  idleMessage,
  isActive,
}: ChartReadoutBarProps) {
  return (
    <div
      className="mt-2 min-h-[34px] px-3 py-1.5 rounded-md border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs min-w-0 transition-colors duration-150"
      style={{
        backgroundColor: theme.inset,
        borderColor: isActive ? theme.hairlineStrong : theme.hairline,
      }}
    >
      {isActive ? (
        <>
          <div className="min-w-0 font-medium leading-snug break-words" style={{ color: theme.ink }}>
            {activeLeft}
          </div>
          <div
            className="min-w-0 font-mono tabular-nums text-[11px] sm:text-xs sm:text-right leading-snug break-words"
            style={{ color: theme.ink, fontFamily: CHART_MONO_FONT }}
          >
            {activeRight}
          </div>
        </>
      ) : (
        <span
          className="text-[11px] leading-snug break-words"
          style={{ color: theme.inkMuted, fontFamily: CHART_MONO_FONT }}
        >
          {idleMessage}
        </span>
      )}
    </div>
  );
}
