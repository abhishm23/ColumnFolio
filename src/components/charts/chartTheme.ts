import { useEffect, useRef, useState } from 'react';

export interface ResolvedChartTheme {
  isDark: boolean;
  canvas: string;
  surface1: string;
  surface2: string;
  inset: string;
  hairline: string;
  hairlineStrong: string;
  gridLine: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  brass: string;
  positive: string;
  negative: string;
  warning: string;
}

export const ARCHIVAL_DARK_THEME: ResolvedChartTheme = {
  isDark: true,
  canvas: '#121110',
  surface1: '#1A1816',
  surface2: '#22201D',
  inset: '#161412',
  hairline: 'rgba(244, 239, 230, 0.09)',
  hairlineStrong: 'rgba(244, 239, 230, 0.17)',
  gridLine: 'rgba(244, 239, 230, 0.08)',
  ink: '#F4EFE6',
  inkSecondary: '#B7AFA2',
  inkMuted: '#878075',
  brass: '#C8A464',
  positive: '#10B981',
  negative: '#F43F5E',
  warning: '#F59E0B',
};

export const ARCHIVAL_LIGHT_THEME: ResolvedChartTheme = {
  isDark: false,
  canvas: '#F5F1E8',
  surface1: '#FFFFFF',
  surface2: '#EDE8DC',
  inset: '#F5F1E8',
  hairline: 'rgba(24, 21, 18, 0.095)',
  hairlineStrong: 'rgba(24, 21, 18, 0.18)',
  gridLine: 'rgba(24, 21, 18, 0.08)',
  ink: '#181512',
  inkSecondary: '#4A453E',
  inkMuted: '#6F685E',
  brass: '#8F6A2A',
  positive: '#059669',
  negative: '#E11D48',
  warning: '#D97706',
};

export const CHART_MONO_FONT =
  "var(--font-mono, 'Geist Mono Variable', 'Geist Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace)";
export const CHART_SANS_FONT =
  "var(--font-sans, 'Geist Variable', 'Geist', Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif)";

/**
 * Normalizes any `#hex`, `rgb(...)`, or `rgba(...)` CSS color into a clean 6-digit `#rrggbb` string
 * safe for Three.js `THREE.Color` (which warns on alpha inside `rgba()` strings).
 */
export function toSafeHex(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const s = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{8}$/.test(s)) return s.slice(0, 7).toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  }
  const rgbMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, Number(rgbMatch[1]))).toString(16).padStart(2, '0');
    const g = Math.min(255, Math.max(0, Number(rgbMatch[2]))).toString(16).padStart(2, '0');
    const b = Math.min(255, Math.max(0, Number(rgbMatch[3]))).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`.toUpperCase();
  }
  return fallback;
}

/**
 * Adapts RuleFolio light/dark semantic pairs cleanly when toggled across themes,
 * while preserving explicit custom Cockpit swatches if chosen.
 */
export function resolveSemanticHex(
  propHex: string | undefined,
  darkHex: string,
  lightHex: string,
  isDark: boolean,
): string {
  if (!propHex || !propHex.trim()) {
    return isDark ? darkHex : lightHex;
  }
  const normalized = toSafeHex(propHex, '');
  if (!normalized) return isDark ? darkHex : lightHex;
  if (
    normalized === darkHex.toUpperCase() ||
    normalized === lightHex.toUpperCase()
  ) {
    return isDark ? darkHex : lightHex;
  }
  return normalized;
}

function readDomDarkFlag(fallback: boolean): boolean {
  if (typeof document === 'undefined') return fallback;
  const root = document.documentElement;
  const dt = root.getAttribute('data-theme');
  if (dt === 'dark') return true;
  if (dt === 'light') return false;
  if (root.classList.contains('dark')) return true;
  return fallback;
}

function readComputedVar(cs: CSSStyleDeclaration, names: string[]): string | undefined {
  for (const name of names) {
    const val = cs.getPropertyValue(name).trim();
    if (val) return val;
  }
  return undefined;
}

export function readChartTheme(darkModeProp?: boolean, preferProp = false): ResolvedChartTheme {
  const domDark = readDomDarkFlag(darkModeProp ?? true);
  const isDark = preferProp && darkModeProp !== undefined ? darkModeProp : domDark;
  const base = isDark ? ARCHIVAL_DARK_THEME : ARCHIVAL_LIGHT_THEME;

  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return base;
  }

  // Only read live DOM CSS custom properties when document attributes already match target polarity;
  // prevents 1-frame color flicker when parent useEffect updates [data-theme] right after child render.
  if (domDark !== isDark) {
    return base;
  }

  const cs = getComputedStyle(document.documentElement);
  const canvas = toSafeHex(readComputedVar(cs, ['--bg-canvas', '--surface-canvas']), base.canvas);
  const surface1 = toSafeHex(readComputedVar(cs, ['--bg-surface-1', '--surface-panel']), base.surface1);
  const surface2 = toSafeHex(readComputedVar(cs, ['--bg-surface-2', '--surface-subtle']), base.surface2);
  const inset = toSafeHex(readComputedVar(cs, ['--bg-inset']), base.inset);
  const hairline = readComputedVar(cs, ['--border-hairline']) || base.hairline;
  const hairlineStrong = readComputedVar(cs, ['--border-strong']) || base.hairlineStrong;
  const ink = toSafeHex(readComputedVar(cs, ['--ink-primary', '--text-primary']), base.ink);
  const inkSecondary = toSafeHex(
    readComputedVar(cs, ['--ink-secondary', '--text-secondary']),
    base.inkSecondary,
  );
  const inkMuted = toSafeHex(readComputedVar(cs, ['--ink-muted', '--text-muted']), base.inkMuted);
  const brass = toSafeHex(readComputedVar(cs, ['--accent-brass']), base.brass);
  const positive = toSafeHex(readComputedVar(cs, ['--positive']), base.positive);
  const negative = toSafeHex(readComputedVar(cs, ['--anomaly']), base.negative);
  const warning = toSafeHex(readComputedVar(cs, ['--warning']), base.warning);

  return {
    isDark,
    canvas,
    surface1,
    surface2,
    inset,
    hairline,
    hairlineStrong,
    gridLine: base.gridLine,
    ink,
    inkSecondary,
    inkMuted,
    brass,
    positive,
    negative,
    warning,
  };
}

function themesEqual(a: ResolvedChartTheme, b: ResolvedChartTheme): boolean {
  return (
    a.isDark === b.isDark &&
    a.canvas === b.canvas &&
    a.surface1 === b.surface1 &&
    a.hairline === b.hairline &&
    a.ink === b.ink &&
    a.brass === b.brass &&
    a.positive === b.positive &&
    a.negative === b.negative &&
    a.warning === b.warning
  );
}

/**
 * Keeps charts synchronized with both optional `darkMode` prop AND live `[data-theme]` / `.dark`
 * / CSS variable changes on `document.documentElement`.
 */
export function useResolvedChartTheme(darkModeProp?: boolean): ResolvedChartTheme {
  const prevPropRef = useRef<boolean | undefined>(darkModeProp);
  const [theme, setTheme] = useState<ResolvedChartTheme>(() =>
    readChartTheme(darkModeProp, darkModeProp !== undefined),
  );

  useEffect(() => {
    const propChanged = prevPropRef.current !== darkModeProp;
    prevPropRef.current = darkModeProp;
    if (propChanged && darkModeProp !== undefined) {
      const next = readChartTheme(darkModeProp, true);
      setTheme((prev) => (themesEqual(prev, next) ? prev : next));
    }
  }, [darkModeProp]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const syncFromDom = () => {
      const next = readChartTheme(darkModeProp, false);
      setTheme((prev) => (themesEqual(prev, next) ? prev : next));
    };
    syncFromDom();

    const observer = new MutationObserver(syncFromDom);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class', 'style'],
    });
    return () => observer.disconnect();
  }, [darkModeProp]);

  return theme;
}

export function truncateChartLabel(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxChars - 1))}…`;
}
