/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Canonical types for ColumnFolio's 100% deterministic columnar profiler,
 * operational rule matcher, variance bridge engine, and offline HTML exporter.
 */

export type StorageCode =
  | 'K' // Stable Key / Entity Identifier (preserve leading zeros; never sum)
  | 'S' // Nominal / Ordinal Category, Status Code, Period YYYY-MM, Scope
  | 'D' // Calendar Date YYYY-MM-DD
  | 'T' // Timestamp YYYY-MM-DD HH:MM
  | 'N' // Discrete Integer Count / Sequence / Age / Duration (minutes/days)
  | 'M' // Monetary Amount (INR / USD / EUR, minor or major units)
  | 'Q' // Physical or Measured Quantity (units, kg, kWh, hours)
  | 'R' // Rate, Factor, Ratio, FX Rate, or Percentage / Basis Points
  | 'B'; // Binary Flag (0/1, true/false)

export type FunctionalRole =
  | 'Primary / Entity Key'
  | 'Foreign / Hierarchy Key'
  | 'Time Anchor'
  | 'Categorical Dimension'
  | 'Additive Flow Measure'
  | 'Non-Additive Stock Balance'
  | 'Unit Price / Rate'
  | 'Ratio / Percentage'
  | 'Binary Control Flag';

export type NumericBehavior =
  | 'Not Numeric'
  | 'Cumulative / Snapshot Balance'
  | 'Signed Cash / Variance Flow'
  | 'Positive Additive Flow'
  | 'Discrete Integer Count'
  | 'Continuous Measured Quantity'
  | 'Percentage / Basis Points / Ratio'
  | 'Unit Price / Cost Rate'
  | 'Index Level (Base ~ 100)'
  | 'Binary Indicator (0/1)';

export type CurrencyDetected = 'INR' | 'USD' | 'EUR' | 'GBP' | 'NONE';

export interface HistogramBin {
  start: number;
  end: number;
  count: number;
  label: string;
}

export interface CategoryFrequency {
  value: string;
  count: number;
  share: number;
}

export interface ColumnProfile {
  index: number;
  name: string;
  normalizedName: string;
  storageCode: StorageCode;
  sqlType: string;
  functionalRole: FunctionalRole;
  numericBehavior: NumericBehavior;
  currency: CurrencyDetected;
  rowCount: number;
  nullCount: number;
  validCount: number;
  distinctCount: number;
  uniquenessRatio: number;
  sampleValues: string[];
  // Numeric distribution metrics (populated when valid numeric count > 0)
  isNumeric: boolean;
  sum: number;
  mean: number;
  stdDev: number;
  min: number;
  p10: number;
  p25: number;
  median: number;
  p75: number;
  p90: number;
  max: number;
  iqr: number;
  skewness: number;
  outlierCount: number;
  negativeCount: number;
  zeroCount: number;
  monotonicRatio: number;
  isCumulativeOrStock: boolean;
  requiresWeightedAggregation: boolean;
  aggregationRule: 'SUM' | 'LAST_SNAPSHOT' | 'WEIGHTED_MEAN' | 'COUNT_DISTINCT' | 'GROUP_BY';
  guardrailNote: string;
  histogram: HistogramBin[];
  topCategories: CategoryFrequency[];
}

export interface ParsedDataset {
  id: string;
  name: string;
  sourceFormat: 'CSV' | 'TSV' | 'SEMICOLON' | 'PIPE' | 'JSON' | 'XLSX' | 'SYNTHETIC';
  headers: string[];
  rows: string[][];
  numericColumnsCache: Map<number, Float64Array>;
  parseTimeMs: number;
  byteSize: number;
  sheetNames?: string[];
  activeSheetName?: string;
  originalRowCount?: number;
  isTruncatedPreview?: boolean;
}

export interface DatasetProfile {
  datasetId: string;
  datasetName: string;
  rowCount: number;
  columnCount: number;
  grainDescription: string;
  primaryKeyColumns: string[];
  timeColumns: string[];
  dimensionColumns: string[];
  measureColumns: string[];
  stockColumns: string[];
  ratioColumns: string[];
  detectedCurrency: CurrencyDetected;
  completenessPct: number;
  duplicateKeyCount: number;
  columns: ColumnProfile[];
  guardrails: string[];
  structuralHash: string;
  profileTimeMs: number;
  throughputRowsPerSec: number;
  wasmAccelerated: boolean;
}

export type AtlasDomainChapter =
  | 'Cashflow, Liquidity & Payables'
  | 'Margin, Pricing & SKU Unit Economics'
  | 'Inventory, Fulfilment & Operations'
  | 'Subscription & Repeat Customer Cohorts'
  | 'Channel Yield & Marketplace Payouts'
  | 'Payments, Ageing & Credit Cohorts'
  | 'General Operations & Business Ledger';

export interface MatchedBusinessProblem {
  problemCode: string; // e.g., 'RCA-P09', 'RCA-P03', 'RCA-P01', 'RCA-P05'
  atlasCode: string;   // e.g., 'SKU 4-Way Margin Bridge', 'Ageing & Collection Triage'
  chapter: AtlasDomainChapter;
  decisionWindow?: 'Before Paying' | 'This Week' | 'Before Repricing' | 'Before Investing' | 'Monthly Review';
  canonicalSchemas: string[];
  executiveQuestion: string;
  businessScenario: string;
  confidenceScore: number; // Deterministic schema coverage ratio (0-100)
  matchedColumns: Record<string, string>;
  methodologySummary: string;
  antiSlopGrainRule: string;
}

export interface BridgeStep {
  label: string;
  value: number;
  runningTotal: number;
  stepType: 'anchor' | 'positive' | 'negative' | 'subtotal' | 'total';
  detail: string;
}

export interface KpiCardSpec {
  id: string;
  label: string;
  formattedValue: string;
  rawValue: number;
  unitHint: string;
  deltaLabel: string;
  sentiment: 'positive' | 'negative' | 'warning' | 'neutral';
  formulaNote: string;
}

export interface SeriesPoint {
  xLabel: string;
  primary: number;
  secondary?: number;
  threshold?: number;
  category?: string;
}

export interface ParetoItem {
  entity: string;
  primaryValue: number;
  secondaryValue: number;
  sharePct: number;
  cumulativeSharePct: number;
  flagLabel?: string;
}

export interface Spatial3DPPoint {
  id: string;
  xLabel: string;
  zLabel: string;
  xIndex: number;
  zIndex: number;
  yValue: number;
  secondaryValue: number;
  colorTone: 'positive' | 'negative' | 'accent' | 'warning' | 'neutral';
  tooltipTitle: string;
  tooltipMetric: string;
}

export interface Spatial3DSpec {
  mode: 'terrain-bars' | 'cohort-towers' | 'multivariate-Trajectory';
  title: string;
  subtitle: string;
  xAxisLabel: string;
  yAxisLabel: string;
  zAxisLabel: string;
  xCategories: string[];
  zCategories: string[];
  points: Spatial3DPPoint[];
}

export interface HypothesisVerdict {
  hypothesis: string;
  evidenceMetric: string;
  verdict: 'Confirmed Driver' | 'Secondary Factor' | 'Ruled Out';
  explanation: string;
}

export type LayoutArchetype =
  | 'bridge-led-executive'
  | 'horizon-stress-workbench'
  | 'concentration-audit-grid'
  | 'spatial-topology-first';

export interface DeterministicAnalysis {
  fingerprintHash: string;
  layoutArchetype: LayoutArchetype;
  primaryProblem: MatchedBusinessProblem;
  secondaryProblems: MatchedBusinessProblem[];
  headlineFinding: string;
  executiveSummary: string;
  kpis: KpiCardSpec[];
  bridgeTitle: string;
  bridgeSubtitle: string;
  bridgeCurrency?: CurrencyDetected;
  bridgeSteps: BridgeStep[];
  horizonTitle: string;
  horizonSubtitle: string;
  horizonPrimaryLabel: string;
  horizonSecondaryLabel: string;
  horizonThresholdLabel?: string;
  horizonCurrency?: CurrencyDetected;
  horizonSeries: SeriesPoint[];
  paretoTitle: string;
  paretoSubtitle: string;
  paretoPrimaryLabel: string;
  paretoSecondaryLabel: string;
  paretoCurrency?: CurrencyDetected;
  paretoItems: ParetoItem[];
  spatial3D: Spatial3DSpec;
  hypotheses: HypothesisVerdict[];
  recommendedActions: string[];
  verificationSql: string;
  availableSlicers: {
    columnName: string;
    values: string[];
  }[];
}

export type ThemePresetId =
  | 'archival-noir'
  | 'library-parchment'
  | 'warm-alabaster'
  | 'obsidian-brass'
  | 'databank-cream'
  | 'swiss-ledger';

export type TypographyPairingId =
  | 'geist-editorial'
  | 'geist-sans'
  | 'geist-mono'
  | 'jakarta-dm';

export type NumberFormatSystem = 'indian-lakh-crore' | 'international-kmb' | 'exact-accounting';

export type DensityMode = 'compact' | 'balanced' | 'spacious';

export interface CockpitConfig {
  customTitle: string;
  customSubtitle: string;
  themePreset: ThemePresetId;
  darkMode: boolean;
  typography: TypographyPairingId;
  density: DensityMode;
  layoutOverride: 'auto-fingerprint' | LayoutArchetype;
  numberSystem: NumberFormatSystem;
  currencyOverride: 'AUTO' | CurrencyDetected;
  accentHex: string;
  cardRadiusPx: 0 | 6 | 10 | 14;
  showKpiStrip: boolean;
  showVarianceBridge: boolean;
  showHorizonChart: boolean;
  showParetoChart: boolean;
  show3DSpatial: boolean;
  showRootCauseTable: boolean;
  showSqlRepro: boolean;
  showSchemaDrawer: boolean;
  cameraPreset3D: 'isometric' | 'elevation' | 'top-down';
}

export interface MillionRowBenchmarkResult {
  totalRows: number;
  columnCount: number;
  workerThreads: number;
  wasmActive: boolean;
  generationAndParseMs: number;
  columnarProfileMs: number;
  totalElapsedMs: number;
  rowsPerSecond: number;
  megabytesProcessed: number;
  sampleColumns: {
    name: string;
    storageCode: StorageCode;
    numericBehavior: NumericBehavior;
    mean: number;
    stdDev: number;
    min: number;
    max: number;
  }[];
}
