/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Archival Noir & Library Parchment Theme Presets, Typography Pairings,
 * and Deterministic Indian/International Number Formatters for ColumnFolio.
 */

import {
  CockpitConfig,
  CurrencyDetected,
  NumberFormatSystem,
  ThemePresetId,
  TypographyPairingId,
} from './types';

export interface ThemePalette {
  id: ThemePresetId;
  name: string;
  description: string;
  defaultDark: boolean;
  accentHex: string;
  positiveHex: string;
  negativeHex: string;
  warningHex: string;
  secondaryHex: string;
  lightCanvas: string;
  lightPanel: string;
  lightBorder: string;
  lightInk: string;
  lightMuted: string;
  darkCanvas: string;
  darkPanel: string;
  darkBorder: string;
  darkInk: string;
  darkMuted: string;
}

export const THEME_PRESETS: Record<ThemePresetId, ThemePalette> = {
  'archival-noir': {
    id: 'archival-noir',
    name: 'Archival Noir & Brass',
    description:
      'Default ColumnFolio dark studio (#121110 canvas, #1A1816 surface, #C8A464 brass, #F4EFE6 ivory) paired with Library Parchment light.',
    defaultDark: true,
    accentHex: '#C8A464',
    positiveHex: '#10B981',
    negativeHex: '#F43F5E',
    warningHex: '#F59E0B',
    secondaryHex: '#B7AFA2',
    lightCanvas: '#F5F1E8',
    lightPanel: '#FFFFFF',
    lightBorder: '#E3DDD0',
    lightInk: '#181512',
    lightMuted: '#4A453E',
    darkCanvas: '#121110',
    darkPanel: '#1A1816',
    darkBorder: '#2C2823',
    darkInk: '#F4EFE6',
    darkMuted: '#B7AFA2',
  },
  'library-parchment': {
    id: 'library-parchment',
    name: 'Library Parchment & Bronze',
    description:
      'Warm archival paper (#F5F1E8 canvas, #FFFFFF surface, #8F6A2A bronze, #181512 espresso ink) with crisp 1px hairlines.',
    defaultDark: false,
    accentHex: '#8F6A2A',
    positiveHex: '#059669',
    negativeHex: '#E11D48',
    warningHex: '#D97706',
    secondaryHex: '#4A453E',
    lightCanvas: '#F5F1E8',
    lightPanel: '#FFFFFF',
    lightBorder: '#E3DDD0',
    lightInk: '#181512',
    lightMuted: '#4A453E',
    darkCanvas: '#121110',
    darkPanel: '#1A1816',
    darkBorder: '#2C2823',
    darkInk: '#F4EFE6',
    darkMuted: '#B7AFA2',
  },
  'warm-alabaster': {
    id: 'warm-alabaster',
    name: 'Warm Alabaster Ledger',
    description:
      'High-clarity daylight workspace (#F7F6F2 alabaster canvas, #FFFFFF cards, #181512 obsidian accents).',
    defaultDark: false,
    accentHex: '#8F6A2A',
    positiveHex: '#047857',
    negativeHex: '#BE123C',
    warningHex: '#B45309',
    secondaryHex: '#4A4A52',
    lightCanvas: '#F7F6F2',
    lightPanel: '#FFFFFF',
    lightBorder: '#E6E4DD',
    lightInk: '#141416',
    lightMuted: '#4A4A52',
    darkCanvas: '#09090B',
    darkPanel: '#111113',
    darkBorder: '#27272A',
    darkInk: '#FAFAFA',
    darkMuted: '#A1A1AA',
  },
  'obsidian-brass': {
    id: 'obsidian-brass',
    name: 'Obsidian Terminal & Brass',
    description:
      'Deep obsidian (#09090B canvas, #111113 cards, #C8A464 brass) tuned for dense multi-thousand-row ledger sessions.',
    defaultDark: true,
    accentHex: '#C8A464',
    positiveHex: '#10B981',
    negativeHex: '#F43F5E',
    warningHex: '#F59E0B',
    secondaryHex: '#A1A1AA',
    lightCanvas: '#F7F6F2',
    lightPanel: '#FFFFFF',
    lightBorder: '#E6E4DD',
    lightInk: '#141416',
    lightMuted: '#4A4A52',
    darkCanvas: '#09090B',
    darkPanel: '#111113',
    darkBorder: '#27272A',
    darkInk: '#F4EFE6',
    darkMuted: '#A1A1AA',
  },
  'databank-cream': {
    id: 'databank-cream',
    name: 'Parchment Cream & Petrol',
    description:
      'Warm cream paper paired with deep petrol-teal ink; switches cleanly to Archival Noir.',
    defaultDark: false,
    accentHex: '#0F5C6E',
    positiveHex: '#059669',
    negativeHex: '#E11D48',
    warningHex: '#D97706',
    secondaryHex: '#4A453E',
    lightCanvas: '#F5F1E8',
    lightPanel: '#FCFBF7',
    lightBorder: '#DFD9CA',
    lightInk: '#181512',
    lightMuted: '#4A453E',
    darkCanvas: '#121110',
    darkPanel: '#1A1816',
    darkBorder: '#2C2823',
    darkInk: '#F4EFE6',
    darkMuted: '#B7AFA2',
  },
  'swiss-ledger': {
    id: 'swiss-ledger',
    name: 'Alabaster & Emerald Ledger',
    description:
      'Crisp light paper, forest emerald accents, and tabular numerals.',
    defaultDark: false,
    accentHex: '#047857',
    positiveHex: '#059669',
    negativeHex: '#E11D48',
    warningHex: '#D97706',
    secondaryHex: '#4A4A52',
    lightCanvas: '#F7F6F2',
    lightPanel: '#FFFFFF',
    lightBorder: '#E2E0D8',
    lightInk: '#141416',
    lightMuted: '#4A4A52',
    darkCanvas: '#121110',
    darkPanel: '#1A1816',
    darkBorder: '#2C2823',
    darkInk: '#F4EFE6',
    darkMuted: '#B7AFA2',
  },
};

export const TYPOGRAPHY_PRESETS: Record<
  TypographyPairingId,
  { name: string; displayFamily: string; bodyFamily: string; monoFamily: string }
> = {
  'geist-editorial': {
    name: 'Instrument Serif + Geist + Geist Mono',
    displayFamily: "'Instrument Serif', Georgia, 'Times New Roman', serif",
    bodyFamily: "'Geist Variable', 'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    monoFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, SFMono-Regular, monospace",
  },
  'geist-sans': {
    name: 'Geist Sans + Geist Mono',
    displayFamily: "'Geist Variable', 'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    bodyFamily: "'Geist Variable', 'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    monoFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, SFMono-Regular, monospace",
  },
  'geist-mono': {
    name: 'Geist Mono Precision',
    displayFamily: "'Geist Variable', 'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    bodyFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, SFMono-Regular, monospace",
    monoFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, SFMono-Regular, monospace",
  },
  'jakarta-dm': {
    name: 'Geist Standard (Compatible)',
    displayFamily: "'Geist Variable', 'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    bodyFamily: "'Geist Variable', 'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    monoFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, SFMono-Regular, monospace",
  },
};

export const DEFAULT_COCKPIT_CONFIG: CockpitConfig = {
  customTitle: '',
  customSubtitle: '',
  themePreset: 'archival-noir',
  darkMode: true,
  typography: 'geist-editorial',
  density: 'balanced',
  layoutOverride: 'auto-fingerprint',
  numberSystem: 'indian-lakh-crore',
  currencyOverride: 'AUTO',
  accentHex: '#C8A464',
  cardRadiusPx: 10,
  showKpiStrip: true,
  showVarianceBridge: true,
  showHorizonChart: true,
  showParetoChart: true,
  show3DSpatial: true,
  showRootCauseTable: true,
  showSqlRepro: true,
  showSchemaDrawer: true,
  cameraPreset3D: 'isometric',
};

export function currencySymbol(currency: CurrencyDetected): string {
  switch (currency) {
    case 'INR':
      return '₹';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    default:
      return '';
  }
}

export function formatIndianGrouping(num: number, decimals = 0): string {
  const abs = Math.abs(num);
  const fixed = abs.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  let formattedInt = intPart;
  if (intPart.length > 3) {
    const lastThree = intPart.slice(-3);
    const otherDigits = intPart.slice(0, -3);
    formattedInt =
      otherDigits.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + lastThree;
  }
  const sign = num < 0 ? '-' : '';
  return decPart !== undefined ? `${sign}${formattedInt}.${decPart}` : `${sign}${formattedInt}`;
}

export function formatMetricValue(
  value: number,
  options: {
    currency?: CurrencyDetected;
    system?: NumberFormatSystem;
    isRatio?: boolean;
    compact?: boolean;
    signed?: boolean;
  } = {},
): string {
  if (!Number.isFinite(value)) return '0';
  const {
    currency = 'NONE',
    system = 'international-kmb',
    isRatio = false,
    compact = true,
    signed = false,
  } = options;

  const prefixSign = signed && value > 0 ? '+' : value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (isRatio) {
    // Values <= 2.5 treated as proportions (0.184 -> 18.4%), otherwise already percentage/index
    const pctVal = abs <= 2.5 ? abs * 100 : abs;
    return `${prefixSign}${pctVal.toFixed(1)}%`;
  }

  const sym = currencySymbol(currency);

  if (system === 'exact-accounting') {
    const formatted =
      currency === 'INR'
        ? formatIndianGrouping(abs, abs % 1 === 0 ? 0 : 2)
        : abs.toLocaleString('en-US', {
            minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
            maximumFractionDigits: 2,
          });
    return `${prefixSign}${sym}${formatted}`;
  }

  if (system === 'indian-lakh-crore' || (currency === 'INR' && system !== 'international-kmb')) {
    if (compact && abs >= 1e7) {
      return `${prefixSign}${sym}${(abs / 1e7).toFixed(2)} Cr`;
    }
    if (compact && abs >= 1e5) {
      return `${prefixSign}${sym}${(abs / 1e5).toFixed(2)} L`;
    }
    return `${prefixSign}${sym}${formatIndianGrouping(abs, abs < 100 && abs % 1 !== 0 ? 2 : 0)}`;
  }

  // International K/M/B
  if (compact && abs >= 1e9) {
    return `${prefixSign}${sym}${(abs / 1e9).toFixed(2)}B`;
  }
  if (compact && abs >= 1e6) {
    return `${prefixSign}${sym}${(abs / 1e6).toFixed(2)}M`;
  }
  if (compact && abs >= 1e4) {
    return `${prefixSign}${sym}${(abs / 1e3).toFixed(1)}K`;
  }

  return `${prefixSign}${sym}${abs.toLocaleString('en-US', {
    minimumFractionDigits: abs < 100 && abs % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}
