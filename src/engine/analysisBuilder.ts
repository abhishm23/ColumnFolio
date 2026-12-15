/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Deterministic Root-Cause & Variance Bridge Analysis Builder
 *
 * Computes exact mathematical bridges, KPI cards, time/threshold horizon series,
 * Pareto entity concentration curves, 3D spatial topologies, hypothesis verdicts,
 * and reproducible SQL verification queries directly from the profiled dataset.
 *
 * Guarantee:
 * - 100% deterministic, zero external calls, zero randomness.
 * - Identical dataset -> identical fingerprintHash, figures, and layoutArchetype.
 * - Tweaked dataset -> deterministically distinct fingerprintHash, variance ranking,
 *   layoutArchetype selection, and visual composition.
 */

import { matchBusinessProblems } from './atlasMatcher';
import { parseFinancialNumber } from './csvParser';
import { formatMetricValue } from './formatters';
import { fnv1aHex } from './schemaProfiler';
import {
  BridgeStep,
  ColumnProfile,
  CurrencyDetected,
  DatasetProfile,
  DeterministicAnalysis,
  HypothesisVerdict,
  KpiCardSpec,
  LayoutArchetype,
  NumberFormatSystem,
  ParetoItem,
  ParsedDataset,
  SeriesPoint,
  Spatial3DPPoint,
  Spatial3DSpec,
} from './types';

const MAX_PARETO_ITEMS = 20;
const MAX_HORIZON_POINTS = 36;
const MAX_MAP_BUCKETS = 200_000;

const AGGREGATION_RULE_LABELS: Record<ColumnProfile['aggregationRule'], string> = {
  SUM: 'Total Sum',
  LAST_SNAPSHOT: 'Closing Snapshot',
  WEIGHTED_MEAN: 'Weighted Mean',
  COUNT_DISTINCT: 'Distinct Count',
  GROUP_BY: 'Grouped',
};

function sqlId(col: ColumnProfile | undefined, fallback: string): string {
  const raw = col?.name?.trim();
  if (!raw) return fallback;
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(raw)) return raw;
  const cleaned = raw.replace(/[\r\n\u0000"]/g, '');
  return cleaned ? `"${cleaned}"` : fallback;
}

function sqlLit(val: string): string {
  return `'${val.replace(/[\r\n\u0000]+/g, ' ').replace(/'/g, "''")}'`;
}

function capHorizonSeries(
  points: SeriesPoint[],
  downsampleStride = true,
  maxPoints = MAX_HORIZON_POINTS,
): SeriesPoint[] {
  if (points.length <= maxPoints) return points;
  if (!downsampleStride) return points.slice(0, maxPoints);
  const out: SeriesPoint[] = new Array(maxPoints);
  const span = points.length - 1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round((i * span) / (maxPoints - 1));
    out[i] = points[idx];
  }
  return out;
}

function capParetoItems(items: ParetoItem[], maxItems = MAX_PARETO_ITEMS): ParetoItem[] {
  if (items.length <= maxItems) return items;
  const head = items.slice(0, maxItems - 1);
  let remPrimary = 0;
  let remSecondary = 0;
  let remShare = 0;
  for (let i = maxItems - 1; i < items.length; i++) {
    remPrimary += items[i].primaryValue;
    remSecondary += items[i].secondaryValue;
    remShare += items[i].sharePct;
  }
  const prevCum = head.length > 0 ? head[head.length - 1].cumulativeSharePct : 0;
  head.push({
    entity: `Other (${(items.length - (maxItems - 1)).toLocaleString()} remaining)`,
    primaryValue: remPrimary,
    secondaryValue: remSecondary,
    sharePct: remShare,
    cumulativeSharePct: Math.min(100, prevCum + remShare),
    flagLabel: 'Long tail',
  });
  return head;
}

function resolveBucketKey<T>(map: Map<string, T>, rawKey: string): string {
  if (map.has(rawKey) || map.size < MAX_MAP_BUCKETS) return rawKey;
  return 'Other (Long Tail)';
}

function findCol(profile: DatasetProfile, patterns: RegExp[], codes?: ColumnProfile['storageCode'][]): ColumnProfile | undefined {
  return profile.columns.find(
    (c) =>
      c.validCount > 0 &&
      (!codes || codes.includes(c.storageCode)) &&
      patterns.some((rx) => rx.test(c.normalizedName)),
  );
}

function readNum(
  rows: string[][],
  rowIdx: number,
  col: ColumnProfile | undefined,
  cache?: Map<number, Float64Array>,
  origIndices?: number[] | null,
): number {
  if (!col) return 0;
  const cached = cache?.get(col.index);
  if (cached) {
    const origIdx = origIndices ? origIndices[rowIdx] : rowIdx;
    const v = cached[origIdx];
    return Number.isFinite(v) ? v : 0;
  }
  const raw = rows[rowIdx]?.[col.index] ?? '';
  const parsed = parseFinancialNumber(raw);
  if (!parsed) return 0;
  return parsed.isPercentage ? parsed.value / 100 : parsed.value;
}

function getStr(rows: string[][], rowIdx: number, col?: ColumnProfile): string {
  if (!col) return 'All';
  const v = (rows[rowIdx]?.[col.index] ?? '').trim();
  return v.length > 0 ? v : 'Unspecified';
}

function collectSortedUnique(rows: string[][], col?: ColumnProfile): string[] {
  const seen = new Set<string>();
  for (let r = 0; r < rows.length; r++) {
    seen.add(getStr(rows, r, col));
  }
  return Array.from(seen).sort();
}

export function buildDeterministicAnalysis(
  dataset: ParsedDataset,
  profile: DatasetProfile,
  options: {
    slicerFilters?: Record<string, string>;
    numberSystem?: NumberFormatSystem;
    currencyOverride?: 'AUTO' | CurrencyDetected;
  } = {},
): DeterministicAnalysis {
  const { slicerFilters = {}, numberSystem = 'indian-lakh-crore', currencyOverride = 'AUTO' } = options;
  const currency: CurrencyDetected =
    currencyOverride !== 'AUTO' ? currencyOverride : profile.detectedCurrency;

  const fmt = (val: number, isRatio = false, signed = false) =>
    formatMetricValue(val, { currency: isRatio ? 'NONE' : currency, system: numberSystem, isRatio, signed });

  // Available categorical/time slicers (dimensions with 2..24 distinct values)
  const availableSlicers = profile.columns
    .filter(
      (c) =>
        c.validCount > 0 &&
        (c.functionalRole === 'Categorical Dimension' ||
          c.functionalRole === 'Time Anchor' ||
          c.functionalRole === 'Foreign / Hierarchy Key') &&
        c.distinctCount >= 2 &&
        c.distinctCount <= 24,
    )
    .slice(0, 4)
    .map((c) => {
      const seen = new Set<string>();
      for (let r = 0; r < dataset.rows.length; r++) {
        const v = (dataset.rows[r]?.[c.index] ?? '').trim();
        if (v.length > 0) {
          seen.add(v);
        }
      }
      return { columnName: c.name, values: Array.from(seen).sort() };
    });

  // Apply active slicers deterministically while tracking original row indices for O(1) cache lookup
  const activeFilterEntries = Object.entries(slicerFilters).filter(
    ([, val]) => val && val !== 'ALL',
  );
  let filteredRows: string[][] = dataset.rows;
  let filteredRowIndices: number[] | null = null;
  if (activeFilterEntries.length > 0) {
    const resolvedFilters = activeFilterEntries.map(([colName, targetVal]) => ({
      colIdx: profile.columns.find((c) => c.name === colName)?.index ?? -1,
      targetVal,
    }));
    const matchedRows: string[][] = [];
    const matchedIdx: number[] = [];
    for (let r = 0; r < dataset.rows.length; r++) {
      const row = dataset.rows[r];
      let ok = true;
      for (let f = 0; f < resolvedFilters.length; f++) {
        const { colIdx, targetVal } = resolvedFilters[f];
        if (colIdx >= 0 && (row[colIdx] ?? '').trim() !== targetVal) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matchedRows.push(row);
        matchedIdx.push(r);
      }
    }
    if (matchedRows.length > 0) {
      filteredRows = matchedRows;
      filteredRowIndices = matchedIdx;
    }
  }

  const rows = filteredRows;
  const getNum = (_rows: string[][], rowIdx: number, col?: ColumnProfile) =>
    readNum(rows, rowIdx, col, dataset.numericColumnsCache, filteredRowIndices);
  const { primary: primaryProblem, secondary: secondaryProblems } = matchBusinessProblems(profile);

  let headlineFinding = '';
  let executiveSummary = '';
  let kpis: KpiCardSpec[] = [];
  let bridgeTitle = '';
  let bridgeSubtitle = '';
  let bridgeCurrency: CurrencyDetected = currency;
  let bridgeSteps: BridgeStep[] = [];
  let horizonTitle = '';
  let horizonSubtitle = '';
  let horizonPrimaryLabel = '';
  let horizonSecondaryLabel = '';
  let horizonThresholdLabel: string | undefined;
  let horizonCurrency: CurrencyDetected = currency;
  let horizonSeries: SeriesPoint[] = [];
  let paretoTitle = '';
  let paretoSubtitle = '';
  let paretoPrimaryLabel = '';
  let paretoSecondaryLabel = '';
  let paretoCurrency: CurrencyDetected = currency;
  let paretoItems: ParetoItem[] = [];
  let hypotheses: HypothesisVerdict[] = [];
  let recommendedActions: string[] = [];
  let verificationSql = '';

  // Dispatch specialized deterministic mathematical solver per matched problem family
  if (primaryProblem.problemCode === 'RCA-P09') {
    // 4-Way Price-Volume-Mix-Cost Margin Bridge
    const periodCol = findCol(profile, [/period|month|quarter|sale_date|date/]);
    const itemCol = findCol(profile, [/item|sku|product|category|segment/]);
    const qtyCol =
      profile.columns.find(
        (c) =>
          c.validCount > 0 &&
          !c.isCumulativeOrStock &&
          (c.storageCode === 'Q' || c.storageCode === 'N') &&
          /qty|quantity|units|volume/.test(c.normalizedName),
      ) ?? findCol(profile, [/qty|quantity|units|volume/], ['Q', 'N']);
    const priceCol = findCol(profile, [/unit_price|selling_price|price/], ['M', 'R']);
    const revCol = findCol(profile, [/net_sales|revenue|gross_sales|sales/], ['M']);
    const unitCostCol = findCol(profile, [/unit_cost|std_cost|input_cost/], ['M', 'R']);
    const totalCostCol = findCol(profile, [/(^|_)(cogs|total_cost|cost_amt)($|_)/], ['M']);

    const periods = collectSortedUnique(rows, periodCol);
    const p0 = periods[0] ?? 'Base';
    const p1 = periods[periods.length - 1] ?? 'Current';

    interface SkuAgg {
      q0: number;
      rev0: number;
      cost0: number;
      q1: number;
      rev1: number;
      cost1: number;
    }
    const skuMap = new Map<string, SkuAgg>();

    for (let r = 0; r < rows.length; r++) {
      const per = getStr(rows, r, periodCol);
      const sku = resolveBucketKey(skuMap, getStr(rows, r, itemCol));
      const q = Math.max(0, getNum(rows, r, qtyCol));
      const rev = revCol
        ? getNum(rows, r, revCol)
        : q * getNum(rows, r, priceCol);
      const cost =
        totalCostCol && totalCostCol.index !== unitCostCol?.index
          ? getNum(rows, r, totalCostCol)
          : q * getNum(rows, r, unitCostCol);

      if (!skuMap.has(sku)) {
        skuMap.set(sku, { q0: 0, rev0: 0, cost0: 0, q1: 0, rev1: 0, cost1: 0 });
      }
      const agg = skuMap.get(sku)!;
      if (periods.length <= 1 || per === p0) {
        agg.q0 += q;
        agg.rev0 += rev;
        agg.cost0 += cost;
      }
      if (periods.length > 1 && per === p1) {
        agg.q1 += q;
        agg.rev1 += rev;
        agg.cost1 += cost;
      }
    }

    // Exact 4-way variance bridge
    let Q0 = 0, Q1 = 0, rev0Total = 0, rev1Total = 0, cost0Total = 0, cost1Total = 0;
    skuMap.forEach((a) => {
      Q0 += a.q0;
      Q1 += a.q1;
      rev0Total += a.rev0;
      rev1Total += a.rev1;
      cost0Total += a.cost0;
      cost1Total += a.cost1;
    });

    const gp0 = rev0Total - cost0Total;
    const gp1 = periods.length > 1 ? rev1Total - cost1Total : gp0;
    const avgBaseMarginPerUnit = Q0 > 0 ? gp0 / Q0 : 0;

    const volumeEffect = periods.length > 1 ? (Q1 - Q0) * avgBaseMarginPerUnit : 0;
    let mixEffect = 0;
    let priceEffect = 0;
    let costEffect = 0;

    if (periods.length > 1 && Q0 > 0 && Q1 > 0) {
      skuMap.forEach((a) => {
        const p_i0 = a.q0 > 0 ? a.rev0 / a.q0 : a.q1 > 0 ? a.rev1 / a.q1 : 0;
        const c_i0 = a.q0 > 0 ? a.cost0 / a.q0 : a.q1 > 0 ? a.cost1 / a.q1 : 0;
        const m_i0 = p_i0 - c_i0;
        const p_i1 = a.q1 > 0 ? a.rev1 / a.q1 : p_i0;
        const c_i1 = a.q1 > 0 ? a.cost1 / a.q1 : c_i0;
        const s_i0 = a.q0 / Q0;
        const s_i1 = a.q1 / Q1;

        mixEffect += Q1 * (s_i1 - s_i0) * (m_i0 - avgBaseMarginPerUnit);
        priceEffect += a.q1 * (p_i1 - p_i0);
        costEffect += -a.q1 * (c_i1 - c_i0);
      });
    }

    const gpDelta = gp1 - gp0;
    const rev1Actual = periods.length > 1 ? rev1Total : rev0Total;
    const hasValidGm0 = rev0Total > 0;
    const hasValidGm1 = rev1Actual > 0;
    const gm0Pct = hasValidGm0 ? gp0 / rev0Total : 0;
    const gm1Pct = hasValidGm1 ? gp1 / rev1Actual : 0;
    const gm0Label = hasValidGm0 ? fmt(gm0Pct, true) : 'N/A';
    const gm1Label = hasValidGm1 ? fmt(gm1Pct, true) : 'N/A';

    const drivers = [
      { name: 'Unit Cost Inflation', val: costEffect },
      { name: 'Product Mix Shift', val: mixEffect },
      { name: 'Selling Price Realization', val: priceEffect },
      { name: 'Volume Scale', val: volumeEffect },
    ].sort((a, b) => a.val - b.val);

    const worstDrag = drivers[0];
    headlineFinding =
      gpDelta < 0
        ? `Gross profit declined by ${fmt(Math.abs(gpDelta))} (${gm0Label} → ${gm1Label}), primarily driven by ${worstDrag.name} (${fmt(worstDrag.val, false, true)}).`
        : `Gross profit expanded by ${fmt(gpDelta)} to ${fmt(gp1)} (${gm1Label} margin), anchored by ${drivers[drivers.length - 1].name}.`;

    executiveSummary = `Comparing ${p0} against ${p1} across ${skuMap.size} product lines: total revenue moved from ${fmt(rev0Total)} to ${fmt(rev1Actual)}, while exact 4-way decomposition isolates Volume (${fmt(volumeEffect, false, true)}), Mix (${fmt(mixEffect, false, true)}), Price (${fmt(priceEffect, false, true)}), and Unit Cost (${fmt(costEffect, false, true)}).`;

    kpis = [
      {
        id: 'rev1',
        label: `${p1} Net Revenue`,
        formattedValue: fmt(rev1Actual),
        rawValue: rev1Actual,
        unitHint: `${periods.length} periods · ${rows.length} rows`,
        deltaLabel: rev0Total > 0 && periods.length > 1 ? `${fmt((rev1Actual - rev0Total) / rev0Total, true, true)} vs ${p0}` : 'Baseline Period',
        sentiment: rev1Actual >= rev0Total ? 'positive' : 'negative',
        formulaNote: 'SUM(qty × realized_unit_price) at SKU-period grain',
      },
      {
        id: 'gp1',
        label: `${p1} Gross Profit`,
        formattedValue: fmt(gp1),
        rawValue: gp1,
        unitHint: hasValidGm1 ? `Margin ${gm1Label}` : 'Margin N/A (Net Sales <= 0)',
        deltaLabel: `${fmt(gpDelta, false, true)} bridge delta`,
        sentiment: gpDelta >= 0 ? 'positive' : 'negative',
        formulaNote: 'Net Revenue − Direct COGS',
      },
      {
        id: 'mix_drag',
        label: 'Mix + Price Effect',
        formattedValue: fmt(mixEffect + priceEffect, false, true),
        rawValue: mixEffect + priceEffect,
        unitHint: `Mix ${fmt(mixEffect, false, true)} · Price ${fmt(priceEffect, false, true)}`,
        deltaLabel: mixEffect < 0 ? 'Dilutive SKU shift' : 'Accretive SKU mix',
        sentiment: mixEffect + priceEffect >= 0 ? 'positive' : 'warning',
        formulaNote: 'Q1 × Σ(s_i1 − s_i0)(m_i0 − m̄0) + Σ q_i1(p_i1 − p_i0)',
      },
      {
        id: 'cost_drag',
        label: 'Unit Cost Impact',
        formattedValue: fmt(costEffect, false, true),
        rawValue: costEffect,
        unitHint: `Volume Effect ${fmt(volumeEffect, false, true)}`,
        deltaLabel: costEffect < 0 ? 'Input cost headwind' : 'Unit cost productivity',
        sentiment: costEffect >= 0 ? 'positive' : 'negative',
        formulaNote: '−Σ q_i1 × (unit_cost_i1 − unit_cost_i0)',
      },
    ];

    let run = gp0;
    bridgeTitle = `4-Way Gross Profit Variance Bridge (${p0} → ${p1})`;
    bridgeSubtitle = 'Exact additive decomposition of Volume, Product Mix, Realized Selling Price, and Unit Cost';
    bridgeSteps = [
      { label: `${p0} Gross Profit`, value: gp0, runningTotal: gp0, stepType: 'anchor', detail: `Base units: ${Q0.toLocaleString()}` },
      { label: 'Volume Scale', value: volumeEffect, runningTotal: (run += volumeEffect), stepType: volumeEffect >= 0 ? 'positive' : 'negative', detail: `(Q1 − Q0) × base GP/unit` },
      { label: 'Product Mix Shift', value: mixEffect, runningTotal: (run += mixEffect), stepType: mixEffect >= 0 ? 'positive' : 'negative', detail: 'Share shift across high vs low margin SKUs' },
      { label: 'Selling Price', value: priceEffect, runningTotal: (run += priceEffect), stepType: priceEffect >= 0 ? 'positive' : 'negative', detail: 'Realized unit price delta on Q1 units' },
      { label: 'Unit Cost', value: costEffect, runningTotal: (run += costEffect), stepType: costEffect >= 0 ? 'positive' : 'negative', detail: 'Input unit cost delta on Q1 units' },
      { label: `${p1} Gross Profit`, value: gp1, runningTotal: gp1, stepType: 'total', detail: hasValidGm1 ? `Closing margin: ${gm1Label}` : 'Closing margin: N/A (Net Sales <= 0)' },
    ];

    // Horizon series across all periods
    const byPeriod = new Map<string, { rev: number; gp: number }>();
    for (let r = 0; r < rows.length; r++) {
      const per = getStr(rows, r, periodCol);
      const q = Math.max(0, getNum(rows, r, qtyCol));
      const rev = revCol ? getNum(rows, r, revCol) : q * getNum(rows, r, priceCol);
      const cost = totalCostCol && totalCostCol.index !== unitCostCol?.index ? getNum(rows, r, totalCostCol) : q * getNum(rows, r, unitCostCol);
      const cur = byPeriod.get(per) ?? { rev: 0, gp: 0 };
      cur.rev += rev;
      cur.gp += rev - cost;
      byPeriod.set(per, cur);
    }
    horizonTitle = 'Period Revenue vs Realized Gross Profit Trajectory';
    horizonSubtitle = 'Tracks top-line sales growth against actual gross profit retention across periods';
    horizonPrimaryLabel = 'Net Revenue';
    horizonSecondaryLabel = 'Gross Profit';
    horizonSeries = capHorizonSeries(
      Array.from(byPeriod.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([xLabel, v]) => ({ xLabel, primary: v.rev, secondary: v.gp })),
    );

    // Pareto by SKU
    const skuList = Array.from(skuMap.entries())
      .map(([entity, a]) => ({
        entity,
        rev: a.rev1 + (periods.length <= 1 ? a.rev0 : 0),
        gp: (periods.length > 1 ? a.rev1 - a.cost1 : a.rev0 - a.cost0),
      }))
      .sort((a, b) => b.rev - a.rev);
    const totRevPareto = skuList.reduce((s, x) => s + Math.max(0, x.rev), 0) || 1;
    let cum = 0;
    paretoTitle = 'SKU Revenue Concentration vs Pocket Gross Profit';
    paretoSubtitle = 'Identifies high-volume products with compressed or negative gross margin';
    paretoPrimaryLabel = `${p1} Revenue`;
    paretoSecondaryLabel = `${p1} Gross Profit`;
    paretoItems = skuList.slice(0, 10).map((x) => {
      const sh = (Math.max(0, x.rev) / totRevPareto) * 100;
      cum += sh;
      const gm = x.rev > 0 ? (x.gp / x.rev) * 100 : 0;
      return {
        entity: x.entity,
        primaryValue: x.rev,
        secondaryValue: x.gp,
        sharePct: sh,
        cumulativeSharePct: cum,
        flagLabel: gm < 18 ? `Low GM (${gm.toFixed(1)}%)` : `GM ${gm.toFixed(1)}%`,
      };
    });

    hypotheses = [
      {
        hypothesis: 'Unrecovered unit input cost inflation eroded gross margin',
        evidenceMetric: fmt(costEffect, false, true),
        verdict: costEffect < -Math.abs(gp0) * 0.04 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Measures Q1 units multiplied by unit cost increase relative to base period.',
      },
      {
        hypothesis: 'Volume shifted toward lower-margin product lines (Mix Dilution)',
        evidenceMetric: fmt(mixEffect, false, true),
        verdict: mixEffect < -Math.abs(gp0) * 0.03 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Isolates portfolio share shift holding individual SKU margins at base-period rates.',
      },
      {
        hypothesis: 'Aggressive unit price discounting drove margin compression',
        evidenceMetric: fmt(priceEffect, false, true),
        verdict: priceEffect < 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: priceEffect >= 0 ? 'Realized selling prices held firm or increased across Q1 volume.' : 'Lower realized unit prices directly reduced gross profit.',
      },
    ];

    recommendedActions = [
      `Re-price or index-link SKUs with high unit-cost drag (${fmt(costEffect, false, true)} cumulative cost pressure).`,
      `Shift sales incentives from gross revenue quota to gross-profit contribution to counter ${fmt(mixEffect, false, true)} mix dilution.`,
      `Audit bottom-quartile margin SKUs in the Pareto table before approving promotional volume discounts.`,
    ];

    const revExprSql = revCol
      ? sqlId(revCol, 'net_sales_inr')
      : qtyCol && priceCol
        ? `${sqlId(qtyCol, 'qty')} * ${sqlId(priceCol, 'unit_price')}`
        : '0';
    const costExprSql =
      totalCostCol && totalCostCol.index !== unitCostCol?.index
        ? sqlId(totalCostCol, 'cogs_inr')
        : qtyCol && unitCostCol
          ? `${sqlId(qtyCol, 'qty')} * ${sqlId(unitCostCol, 'unit_cost')}`
          : '0';
    const qtyExprSql = qtyCol ? `SUM(${sqlId(qtyCol, 'qty')})` : 'COUNT(*)';
    const p0Lit = sqlLit(p0);
    const p1Lit = sqlLit(p1);
    const gpVarExprSql =
      periods.length > 1
        ? `SUM(CASE WHEN period = ${p1Lit} THEN rev - cogs WHEN period = ${p0Lit} THEN -(rev - cogs) ELSE 0 END)`
        : '0';

    verificationSql = `-- Reproducible 4-Way Price-Volume-Mix-Cost Margin Bridge
WITH sku_period AS (
  SELECT
    ${periodCol ? sqlId(periodCol, 'period') : "'All'"} AS period,
    ${itemCol ? sqlId(itemCol, 'item_id') : "'All'"} AS item_id,
    ${qtyExprSql} AS qty,
    SUM(${revExprSql}) AS rev,
    SUM(${costExprSql}) AS cogs
  FROM ledger_table
  GROUP BY 1, 2
)
SELECT
  item_id,
  SUM(CASE WHEN period = ${p0Lit} THEN rev - cogs ELSE 0 END) AS base_gp,
  SUM(CASE WHEN period = ${p1Lit} THEN rev - cogs ELSE 0 END) AS current_gp,
  ${gpVarExprSql} AS gp_variance
FROM sku_period
GROUP BY 1
ORDER BY gp_variance ASC;`;
  } else if (primaryProblem.problemCode === 'RCA-P03') {
    // Accounts Receivable & Dispute Triage (RCA P03)
    const invCol = findCol(profile, [/invoice_id|inv_no|doc_id|bill_id/]);
    const custCol = findCol(profile, [/customer|party|buyer|client|account/]);
    const grossCol = findCol(profile, [/gross|billed|invoice_amt|amount_inr/], ['M']);
    const appliedCol = findCol(profile, [/applied|paid|collected|receipt/], ['M']);
    const unappliedCol = findCol(profile, [/unapplied/], ['M']);
    const disputedCol = findCol(profile, [/disputed|dispute_amt|hold_amt/], ['M']);
    const dpdCol = findCol(profile, [/dpd|overdue|days_past_due|age_days/], ['N', 'Q']);
    const bucketCol = findCol(profile, [/age_bucket|status|region|segment/]);

    let totalGross = 0;
    let totalApplied = 0;
    let totalUnapplied = 0;
    let totalDisputed = 0;
    let overdueClear = 0;

    const custAgg = new Map<string, { gross: number; clearDue: number; disputed: number; maxDpd: number }>();
    const bucketAgg = new Map<string, { clearDue: number; disputed: number }>();

    for (let r = 0; r < rows.length; r++) {
      const cust = resolveBucketKey(custAgg, getStr(rows, r, custCol));
      const gross = getNum(rows, r, grossCol);
      const app = getNum(rows, r, appliedCol);
      const unapp = getNum(rows, r, unappliedCol);
      const disp = getNum(rows, r, disputedCol);
      const dpd = getNum(rows, r, dpdCol);
      const clear = Math.max(0, gross - app - unapp - disp);

      totalGross += gross;
      totalApplied += app;
      totalUnapplied += unapp;
      totalDisputed += disp;
      if (dpd > 0) overdueClear += clear;

      const cRec = custAgg.get(cust) ?? { gross: 0, clearDue: 0, disputed: 0, maxDpd: 0 };
      cRec.gross += gross;
      cRec.clearDue += clear;
      cRec.disputed += disp;
      cRec.maxDpd = Math.max(cRec.maxDpd, dpd);
      custAgg.set(cust, cRec);

      const bKey = bucketCol
        ? getStr(rows, r, bucketCol)
        : dpd <= 0
          ? '00 Current'
          : dpd <= 30
            ? '01–30 DPD'
            : dpd <= 60
              ? '31–60 DPD'
              : dpd <= 90
                ? '61–90 DPD'
                : '90+ DPD';
      const bRec = bucketAgg.get(bKey) ?? { clearDue: 0, disputed: 0 };
      bRec.clearDue += clear;
      bRec.disputed += disp;
      bucketAgg.set(bKey, bRec);
    }

    const totalClearDue = Math.max(0, totalGross - totalApplied - totalUnapplied - totalDisputed);
    const stillOpen = Math.max(0, totalGross - totalApplied);

    headlineFinding = `Of ${fmt(stillOpen)} open receivables, ${fmt(totalClearDue)} is immediately collectible cash while ${fmt(totalDisputed)} is blocked in commercial disputes and ${fmt(totalUnapplied)} awaits receipt application.`;
    executiveSummary = `Deterministic invoice-grain triage across ${rows.length} ledger items prevents dunning calls on ${fmt(totalUnapplied + totalDisputed)} of unapplied/disputed balances and focuses collectors on ${fmt(overdueClear)} of clean overdue debt.`;

    kpis = [
      {
        id: 'gross_ar',
        label: 'Gross Billed Receivables',
        formattedValue: fmt(totalGross),
        rawValue: totalGross,
        unitHint: `${rows.length} invoices profiled`,
        deltaLabel: `${fmt(totalApplied)} applied cash`,
        sentiment: 'neutral',
        formulaNote: 'SUM(gross_billed_amount) at distinct invoice_id grain',
      },
      {
        id: 'still_open',
        label: 'Book Open Balance',
        formattedValue: fmt(stillOpen),
        rawValue: stillOpen,
        unitHint: `${fmt(totalGross > 0 ? stillOpen / totalGross : 0, true)} of gross billed`,
        deltaLabel: `Includes ${fmt(totalUnapplied)} unapplied`,
        sentiment: 'warning',
        formulaNote: 'Gross Billed − Applied Receipts',
      },
      {
        id: 'disputed_ar',
        label: 'Disputed Hold Exposure',
        formattedValue: fmt(totalDisputed),
        rawValue: totalDisputed,
        unitHint: 'Requires commercial/POD resolution',
        deltaLabel: `${fmt(stillOpen > 0 ? totalDisputed / stillOpen : 0, true)} of open AR`,
        sentiment: totalDisputed > 0 ? 'negative' : 'positive',
        formulaNote: 'SUM(disputed_amount) routed to fulfillment/pricing owner',
      },
      {
        id: 'clear_due',
        label: 'Clear Collectible Due',
        formattedValue: fmt(totalClearDue),
        rawValue: totalClearDue,
        unitHint: `${fmt(overdueClear)} currently past due`,
        deltaLabel: 'Actionable collections queue',
        sentiment: 'positive',
        formulaNote: 'Gross − Applied − Unapplied Cash − Disputed Amount',
      },
    ];

    let run = totalGross;
    bridgeTitle = 'Receivables Collectibility Triage Bridge';
    bridgeSubtitle = 'Separates book open AR into applied payments, unapplied cash on account, commercial disputes, and clear collectible cash';
    bridgeSteps = [
      { label: 'Gross Billed AR', value: totalGross, runningTotal: totalGross, stepType: 'anchor', detail: 'Total invoiced principal' },
      { label: 'Applied Receipts', value: -totalApplied, runningTotal: (run -= totalApplied), stepType: 'negative', detail: 'Matched against invoice_id' },
      { label: 'Unapplied Cash', value: -totalUnapplied, runningTotal: (run -= totalUnapplied), stepType: 'negative', detail: 'Cash received awaiting remittance match' },
      { label: 'Disputed Balances', value: -totalDisputed, runningTotal: (run -= totalDisputed), stepType: 'negative', detail: 'Short-delivery or pricing claims' },
      { label: 'Clear Collectible AR', value: totalClearDue, runningTotal: totalClearDue, stepType: 'total', detail: 'Ready for immediate collection call' },
    ];

    horizonTitle = 'Ageing Exposure: Clear Collectible vs Disputed Holds';
    horizonSubtitle = 'Compares actionable cash collection against blocked commercial disputes across ageing cohorts';
    horizonPrimaryLabel = 'Clear Collectible';
    horizonSecondaryLabel = 'Disputed Hold';
    horizonSeries = capHorizonSeries(
      Array.from(bucketAgg.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([xLabel, v]) => ({ xLabel, primary: v.clearDue, secondary: v.disputed })),
      false,
    );

    const sortedCust = Array.from(custAgg.entries()).sort((a, b) => b[1].clearDue - a[1].clearDue);
    const totClear = sortedCust.reduce((s, [, v]) => s + v.clearDue, 0) || 1;
    let cum = 0;
    paretoTitle = 'Priority Collection Queue by Customer Account';
    paretoSubtitle = 'Ranked strictly by clear undisputed collectible balance rather than raw book ledger balance';
    paretoPrimaryLabel = 'Clear Collectible';
    paretoSecondaryLabel = 'Disputed Amount';
    paretoItems = sortedCust.slice(0, 10).map(([entity, v]) => {
      const sh = (v.clearDue / totClear) * 100;
      cum += sh;
      return {
        entity,
        primaryValue: v.clearDue,
        secondaryValue: v.disputed,
        sharePct: sh,
        cumulativeSharePct: cum,
        flagLabel: `${Math.round(v.maxDpd)} DPD max`,
      };
    });

    hypotheses = [
      {
        hypothesis: 'Open book AR is overstated by unapplied customer receipts',
        evidenceMetric: fmt(totalUnapplied),
        verdict: totalUnapplied > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Receipts sitting in suspense accounts must be posted before dunning customers.',
      },
      {
        hypothesis: 'Delivery or pricing disputes block overdue cash collection',
        evidenceMetric: fmt(totalDisputed),
        verdict: totalDisputed > stillOpen * 0.12 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Disputed balances require credit-note or POD resolution rather than collection reminders.',
      },
      {
        hypothesis: 'Undisputed overdue balances concentrate in top accounts',
        evidenceMetric: fmt(overdueClear),
        verdict: overdueClear > 0 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Direct collection outreach to top clear-due accounts unlocks immediate cash.',
      },
    ];

    recommendedActions = [
      `Post ${fmt(totalUnapplied)} of unapplied bank receipts before dispatching overdue reminders.`,
      `Target top clear-collectible accounts (${fmt(overdueClear)} past due) in today's collections call queue.`,
      `Route ${fmt(totalDisputed)} in disputed invoices to commercial & logistics owners with 5-day SLA.`,
    ];

    const custExprSql = custCol ? sqlId(custCol, 'customer') : "'All'";
    const invExprSql = invCol ? `COUNT(DISTINCT ${sqlId(invCol, 'invoice_id')})` : 'COUNT(*)';
    const grossExprSql = grossCol ? sqlId(grossCol, 'gross_inr') : '0';
    const appExprSql = appliedCol ? sqlId(appliedCol, 'applied_inr') : '0';
    const dispExprSql = disputedCol ? sqlId(disputedCol, 'disputed_inr') : '0';
    const dpdExprSql = dpdCol ? `MAX(${sqlId(dpdCol, 'days_overdue')})` : '0';
    verificationSql = `-- Reproducible Receivables Triage & Clear-Due Query
SELECT
  ${custExprSql} AS customer,
  ${invExprSql} AS invoice_count,
  SUM(${grossExprSql}) AS gross_billed,
  SUM(${appExprSql}) AS applied_cash,
  SUM(${dispExprSql}) AS disputed_hold,
  SUM(${grossExprSql} - ${appExprSql} - ${dispExprSql}) AS clear_collectible_due,
  ${dpdExprSql} AS max_dpd
FROM ar_ledger
GROUP BY 1
ORDER BY clear_collectible_due DESC;`;
  } else if (primaryProblem.problemCode === 'PLAYBOOK-X3') {
    // Recurring Revenue Retention Bridge (Playbook X3)
    const periodCol = findCol(profile, [/month|period|quarter/]);
    const segCol = findCol(profile, [/segment|tier|plan|region|cohort/]);
    const openCol = findCol(profile, [/opening_mrr|start_mrr|mrr_open/], ['M']);
    const newCol = findCol(profile, [/new_mrr|new_booking/], ['M']);
    const expCol = findCol(profile, [/expansion|upsell/], ['M']);
    const contrCol = findCol(profile, [/contraction|downgrade/], ['M']);
    const churnCol = findCol(profile, [/churn|lost_mrr/], ['M']);

    const periods = collectSortedUnique(rows, periodCol);
    const firstPeriod = periods[0] ?? 'Start';
    const lastPeriod = periods[periods.length - 1] ?? 'End';

    // Anti-double-counting rule: Opening MRR is read ONLY from the first period in window!
    let openingMrr = 0;
    let totalNew = 0;
    let totalExp = 0;
    let totalContr = 0;
    let totalChurn = 0;

    const byPeriod = new Map<string, { open: number; close: number; nrr: number; grr: number }>();
    const bySeg = new Map<string, { closeMrr: number; netExpansion: number; churn: number }>();

    for (let r = 0; r < rows.length; r++) {
      const per = getStr(rows, r, periodCol);
      const seg = resolveBucketKey(bySeg, getStr(rows, r, segCol));
      const op = getNum(rows, r, openCol);
      const nw = Math.abs(getNum(rows, r, newCol));
      const ex = Math.abs(getNum(rows, r, expCol));
      const ct = Math.abs(getNum(rows, r, contrCol));
      const ch = Math.abs(getNum(rows, r, churnCol));

      if (per === firstPeriod) {
        openingMrr += op;
      }
      totalNew += nw;
      totalExp += ex;
      totalContr += ct;
      totalChurn += ch;

      const pRec = byPeriod.get(per) ?? { open: 0, close: 0, nrr: 0, grr: 0 };
      pRec.open += op;
      pRec.close += op - ch - ct + ex + nw;
      pRec.grr = pRec.open > 0 ? (pRec.open - ch - ct) / pRec.open : 1;
      pRec.nrr = pRec.open > 0 ? (pRec.open - ch - ct + ex) / pRec.open : 1;
      byPeriod.set(per, pRec);

      const sRec = bySeg.get(seg) ?? { closeMrr: 0, netExpansion: 0, churn: 0 };
      if (per === lastPeriod) sRec.closeMrr += op - ch - ct + ex + nw;
      sRec.netExpansion += ex - ct - ch;
      sRec.churn += ch;
      bySeg.set(seg, sRec);
    }

    const closingMrr = openingMrr - totalChurn - totalContr + totalExp + totalNew;
    // Period-weighted GRR & NRR across all monthly cohorts
    let sumCohortOpen = 0;
    let sumRetainedGross = 0;
    let sumRetainedNet = 0;
    byPeriod.forEach((p) => {
      sumCohortOpen += p.open;
      sumRetainedGross += p.open * p.grr;
      sumRetainedNet += p.open * p.nrr;
    });
    const weightedGrr = sumCohortOpen > 0 ? sumRetainedGross / sumCohortOpen : 0;
    const weightedNrr = sumCohortOpen > 0 ? sumRetainedNet / sumCohortOpen : 0;

    headlineFinding = `Recurring MRR moved from ${fmt(openingMrr)} to ${fmt(closingMrr)} (${fmt(closingMrr * 12)} ARR run-rate), with cohort GRR at ${fmt(weightedGrr, true)} and NRR at ${fmt(weightedNrr, true)}.`;
    executiveSummary = `Snapshot-safe cohort bridge (${firstPeriod} → ${lastPeriod}) separates ${fmt(totalNew)} in new logo additions from existing-base retention (${fmt(totalExp)} expansion vs ${fmt(-(totalChurn + totalContr), false, true)} churn & downgrades).`;

    kpis = [
      {
        id: 'close_mrr',
        label: `${lastPeriod} Closing MRR`,
        formattedValue: fmt(closingMrr),
        rawValue: closingMrr,
        unitHint: `ARR Run-Rate ${fmt(closingMrr * 12)}`,
        deltaLabel: openingMrr > 0 ? `${fmt((closingMrr - openingMrr) / openingMrr, true, true)} vs ${firstPeriod}` : 'Closing Snapshot',
        sentiment: closingMrr >= openingMrr ? 'positive' : 'negative',
        formulaNote: 'Opening MRR − Churn − Contraction + Expansion + New (never sum snapshots)',
      },
      {
        id: 'grr',
        label: 'Gross Revenue Retention (GRR)',
        formattedValue: fmt(weightedGrr, true),
        rawValue: weightedGrr,
        unitHint: 'Capped at 100% pre-expansion',
        deltaLabel: weightedGrr >= 0.9 ? 'Strong cohort retention' : 'Elevated down-sell/churn leak',
        sentiment: weightedGrr >= 0.88 ? 'positive' : 'warning',
        formulaNote: '(Opening − Churn − Contraction) / Opening MRR',
      },
      {
        id: 'nrr',
        label: 'Net Revenue Retention (NRR)',
        formattedValue: fmt(weightedNrr, true),
        rawValue: weightedNrr,
        unitHint: `Expansion ${fmt(totalExp, false, true)}`,
        deltaLabel: weightedNrr >= 1.0 ? 'Net negative cohort churn' : 'Net cohort contraction',
        sentiment: weightedNrr >= 1.0 ? 'positive' : 'negative',
        formulaNote: '(Opening − Churn − Contraction + Expansion) / Opening MRR',
      },
      {
        id: 'leakage',
        label: 'Churn + Contraction Drag',
        formattedValue: fmt(-(totalChurn + totalContr), false, true),
        rawValue: -(totalChurn + totalContr),
        unitHint: `Offset by ${fmt(totalNew)} New MRR`,
        deltaLabel: `Burn ratio ${fmt(totalNew > 0 ? (totalChurn + totalContr) / totalNew : 0, true)} of new sales`,
        sentiment: totalChurn + totalContr <= totalExp ? 'positive' : 'negative',
        formulaNote: '−SUM(churn_mrr + contraction_mrr) over horizon',
      },
    ];

    let run = openingMrr;
    bridgeTitle = `Recurring Revenue MRR Cohort Bridge (${firstPeriod} → ${lastPeriod})`;
    bridgeSubtitle = 'Snapshot-safe stock-flow identity separating existing cohort retention from new customer acquisition';
    bridgeSteps = [
      { label: `${firstPeriod} Opening MRR`, value: openingMrr, runningTotal: openingMrr, stepType: 'anchor', detail: 'Point-in-time opening base' },
      { label: 'Logo Churn', value: -totalChurn, runningTotal: (run -= totalChurn), stepType: 'negative', detail: 'Cancelled subscriptions' },
      { label: 'Contraction', value: -totalContr, runningTotal: (run -= totalContr), stepType: 'negative', detail: 'Seat/tier downgrades' },
      { label: 'Expansion', value: totalExp, runningTotal: (run += totalExp), stepType: 'positive', detail: 'Existing cohort upsells' },
      { label: 'New Logos', value: totalNew, runningTotal: (run += totalNew), stepType: 'positive', detail: 'New customer acquisition' },
      { label: `${lastPeriod} Closing MRR`, value: closingMrr, runningTotal: closingMrr, stepType: 'total', detail: `NRR ${fmt(weightedNrr, true)}` },
    ];

    horizonTitle = 'Monthly Closing MRR Snapshot vs Existing-Cohort Retention';
    horizonSubtitle = 'Compares closing recurring revenue stock against retained opening cohort base';
    horizonPrimaryLabel = 'Closing MRR';
    horizonSecondaryLabel = 'Opening Cohort Base';
    horizonSeries = capHorizonSeries(
      Array.from(byPeriod.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([xLabel, v]) => ({ xLabel, primary: v.close, secondary: v.open })),
    );

    const segList = Array.from(bySeg.entries()).sort((a, b) => b[1].closeMrr - a[1].closeMrr);
    const totCloseSeg = segList.reduce((s, [, v]) => s + Math.max(0, v.closeMrr), 0) || 1;
    let cum = 0;
    paretoTitle = 'Segment Closing MRR Concentration vs Net Cohort Expansion';
    paretoSubtitle = 'Exposes customer tiers where new logos mask negative net cohort movement';
    paretoPrimaryLabel = 'Closing MRR';
    paretoSecondaryLabel = 'Net Cohort Flow';
    paretoItems = capParetoItems(
      segList.map(([entity, v]) => {
        const sh = (Math.max(0, v.closeMrr) / totCloseSeg) * 100;
        cum += sh;
        return {
          entity,
          primaryValue: v.closeMrr,
          secondaryValue: v.netExpansion,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: v.netExpansion >= 0 ? 'Net Expanding' : `Churn ${fmt(v.churn)}`,
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: 'New logo bookings are masking existing cohort contraction (Leaky Bucket)',
        evidenceMetric: `NRR ${fmt(weightedNrr, true)}`,
        verdict: weightedNrr < 1.0 && totalNew > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'When NRR < 100%, existing cohorts shrink without continuous new acquisition spend.',
      },
      {
        hypothesis: 'Expansion upsells fully offset logo churn and downgrades',
        evidenceMetric: fmt(totalExp - totalChurn - totalContr, false, true),
        verdict: totalExp >= totalChurn + totalContr ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Compares expansion MRR directly against gross churn plus downgrade leakage.',
      },
      {
        hypothesis: 'Gross retention erosion exceeds 10% institutional threshold',
        evidenceMetric: `GRR ${fmt(weightedGrr, true)}`,
        verdict: weightedGrr < 0.9 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'GRR isolates customer stickiness prior to large expansion outliers.',
      },
    ];

    recommendedActions = [
      `Target renewal playbooks on segments with negative net cohort flow (${fmt(-(totalChurn + totalContr), false, true)} gross leakage).`,
      `Track GRR (${fmt(weightedGrr, true)}) separately from NRR (${fmt(weightedNrr, true)}) in periodic reporting so top-tier upsells do not hide SMB churn.`,
      `Audit downgrade reasons where contraction accounts for ${fmt(totalChurn + totalContr > 0 ? totalContr / (totalChurn + totalContr) : 0, true)} of total MRR loss.`,
    ];

    const perSql = periodCol ? sqlId(periodCol, 'period') : "'All'";
    const openSql = openCol ? sqlId(openCol, 'opening_mrr') : '0';
    const churnSql = churnCol ? sqlId(churnCol, 'churn_mrr') : '0';
    const contrSql = contrCol ? sqlId(contrCol, 'contraction_mrr') : '0';
    const expSql = expCol ? sqlId(expCol, 'expansion_mrr') : '0';
    const newSql = newCol ? sqlId(newCol, 'new_mrr') : '0';
    verificationSql = `-- Reproducible Recurring Retention Bridge
SELECT
  ${perSql} AS period,
  SUM(${openSql}) AS opening_mrr,
  -SUM(${churnSql}) AS churn_mrr,
  -SUM(${contrSql}) AS contraction_mrr,
  SUM(${expSql}) AS expansion_mrr,
  SUM(${newSql}) AS new_mrr,
  ROUND(SUM(${openSql} - ${churnSql} - ${contrSql}) * 100.0 / NULLIF(SUM(${openSql}), 0), 2) AS grr_pct,
  ROUND(SUM(${openSql} - ${churnSql} - ${contrSql} + ${expSql}) * 100.0 / NULLIF(SUM(${openSql}), 0), 2) AS nrr_pct
FROM subscription_ledger
GROUP BY 1
ORDER BY 1;`;
  } else if (primaryProblem.problemCode === 'RCA-P05') {
    // 3-Way Payables Match & Supplier Bank Verification (RCA P05)
    const poCol = findCol(profile, [/po_line|po_id|purchase_id/]);
    const supCol = findCol(profile, [/supplier|vendor|party/]);
    const poRateCol = findCol(profile, [/po_rate|contract_rate|std_rate/], ['M', 'R']);
    const invRateCol = findCol(profile, [/inv_rate|billed_rate|actual_rate/], ['M', 'R']);
    const accQtyCol = findCol(profile, [/accepted_qty|received_qty|grn_qty/], ['Q', 'N']);
    const billQtyCol = findCol(profile, [/billed_qty|inv_qty/], ['Q', 'N']);
    const verCol = findCol(profile, [/verified|bank_verified|payee_verified/], ['B']);

    let totalPoApproved = 0;
    let totalBilled = 0;
    let totalPriceOverbill = 0;
    let totalQtyOverbill = 0;
    let unverifiedBankExposure = 0;
    let cleanReleaseAmt = 0;

    const supMap = new Map<string, { billed: number; overbill: number; blockedBank: number }>();

    for (let r = 0; r < rows.length; r++) {
      const sup = resolveBucketKey(supMap, getStr(rows, r, supCol));
      const poRate = getNum(rows, r, poRateCol);
      const invRate = getNum(rows, r, invRateCol);
      const accQty = getNum(rows, r, accQtyCol);
      const billQty = getNum(rows, r, billQtyCol);
      const bankOk = verCol ? getNum(rows, r, verCol) >= 1 : true;

      const approvedBase = accQty * poRate;
      const billedAmt = billQty * invRate;
      const priceVar = billQty * (invRate - poRate);
      const qtyVar = (billQty - accQty) * poRate;
      const overbill = Math.max(0, priceVar + qtyVar);

      totalPoApproved += approvedBase;
      totalBilled += billedAmt;
      totalPriceOverbill += priceVar;
      totalQtyOverbill += qtyVar;

      if (!bankOk) {
        unverifiedBankExposure += approvedBase;
      } else {
        cleanReleaseAmt += Math.min(billedAmt, approvedBase);
      }

      const sRec = supMap.get(sup) ?? { billed: 0, overbill: 0, blockedBank: 0 };
      sRec.billed += billedAmt;
      sRec.overbill += overbill;
      if (!bankOk) sRec.blockedBank += approvedBase;
      supMap.set(sup, sRec);
    }

    headlineFinding = `Out of ${fmt(totalBilled)} supplier billings, ${fmt(cleanReleaseAmt)} is cleared for payment while ${fmt(totalPriceOverbill + totalQtyOverbill, false, true)} is 3-way match variance and ${fmt(unverifiedBankExposure)} is held for unverified payee bank changes.`;
    executiveSummary = `Exact 3-way decomposition isolates Price Overbilling (${fmt(totalPriceOverbill, false, true)}) from Short-Receipt/Quantity Overbilling (${fmt(totalQtyOverbill, false, true)}) and enforces independent callback verification on bank account changes.`;

    kpis = [
      {
        id: 'billed_ap',
        label: 'Total Vendor Billed',
        formattedValue: fmt(totalBilled),
        rawValue: totalBilled,
        unitHint: `${rows.length} PO lines checked`,
        deltaLabel: `Contract Receipt Value ${fmt(totalPoApproved)}`,
        sentiment: 'neutral',
        formulaNote: 'SUM(billed_qty × inv_rate)',
      },
      {
        id: 'price_qty_var',
        label: '3-Way Overbill Variance',
        formattedValue: fmt(totalPriceOverbill + totalQtyOverbill, false, true),
        rawValue: totalPriceOverbill + totalQtyOverbill,
        unitHint: `Price ${fmt(totalPriceOverbill, false, true)} · Qty ${fmt(totalQtyOverbill, false, true)}`,
        deltaLabel: 'Hold for debit note',
        sentiment: totalPriceOverbill + totalQtyOverbill > 0 ? 'negative' : 'positive',
        formulaNote: 'billed_qty(inv_rate − po_rate) + (billed_qty − accepted_qty)po_rate',
      },
      {
        id: 'bank_hold',
        label: 'Unverified Payee Hold',
        formattedValue: fmt(unverifiedBankExposure),
        rawValue: unverifiedBankExposure,
        unitHint: 'Out-of-band callback pending',
        deltaLabel: unverifiedBankExposure > 0 ? 'Fraud control block active' : 'All payees verified',
        sentiment: unverifiedBankExposure > 0 ? 'warning' : 'positive',
        formulaNote: 'Approved 3-way amount where payee_verified = 0',
      },
      {
        id: 'clean_release',
        label: 'Safe Payment Release',
        formattedValue: fmt(cleanReleaseAmt),
        rawValue: cleanReleaseAmt,
        unitHint: `${fmt(totalBilled > 0 ? cleanReleaseAmt / totalBilled : 0, true)} of billed AP`,
        deltaLabel: '3-way matched & bank verified',
        sentiment: 'positive',
        formulaNote: 'Accepted receipt value with verified beneficiary details',
      },
    ];

    let run = totalBilled;
    bridgeTitle = '3-Way Accounts Payable Payment Release Bridge';
    bridgeSubtitle = 'Reconciles vendor invoice total down to verified payment release after price, quantity, and payee-change controls';
    bridgeSteps = [
      { label: 'Vendor Invoice Billed', value: totalBilled, runningTotal: totalBilled, stepType: 'anchor', detail: 'Gross submitted AP' },
      { label: 'Unit Price Overbill', value: -totalPriceOverbill, runningTotal: (run -= totalPriceOverbill), stepType: 'negative', detail: 'billed_qty × (inv_rate − po_rate)' },
      { label: 'Short-Receipt Qty Diff', value: -totalQtyOverbill, runningTotal: (run -= totalQtyOverbill), stepType: 'negative', detail: '(billed_qty − accepted_qty) × po_rate' },
      { label: 'Unverified Bank Hold', value: -unverifiedBankExposure, runningTotal: (run -= unverifiedBankExposure), stepType: 'negative', detail: 'Held pending out-of-band callback' },
      { label: 'Authorized Release', value: cleanReleaseAmt, runningTotal: cleanReleaseAmt, stepType: 'total', detail: 'Cleared for Friday payment run' },
    ];

    horizonTitle = 'Line-Item Audit: Accepted Contract Value vs Vendor Billed';
    horizonSubtitle = 'Highlights specific PO lines where billed invoice amount diverges from accepted goods receipt value';
    horizonPrimaryLabel = 'Vendor Billed';
    horizonSecondaryLabel = 'Accepted PO Value';
    horizonSeries = rows.slice(0, 14).map((_, r) => {
      const label = getStr(rows, r, poCol);
      const poVal = getNum(rows, r, accQtyCol) * getNum(rows, r, poRateCol);
      const invVal = getNum(rows, r, billQtyCol) * getNum(rows, r, invRateCol);
      return { xLabel: label, primary: invVal, secondary: poVal };
    });

    const supList = Array.from(supMap.entries()).sort((a, b) => b[1].billed - a[1].billed);
    const totSup = supList.reduce((s, [, v]) => s + v.billed, 0) || 1;
    let cum = 0;
    paretoTitle = 'Supplier Billing Exposure vs Audit Hold Amount';
    paretoSubtitle = 'Ranks vendors by total invoiced spend and highlights overbilling or bank-change blocks';
    paretoPrimaryLabel = 'Total Billed';
    paretoSecondaryLabel = 'Held / Disputed';
    paretoItems = supList.slice(0, 10).map(([entity, v]) => {
      const sh = (v.billed / totSup) * 100;
      cum += sh;
      const held = v.overbill + v.blockedBank;
      return {
        entity,
        primaryValue: v.billed,
        secondaryValue: held,
        sharePct: sh,
        cumulativeSharePct: cum,
        flagLabel: v.blockedBank > 0 ? 'Unverified Bank' : v.overbill > 0 ? '3-Way Mismatch' : 'Matched',
      };
    });

    hypotheses = [
      {
        hypothesis: 'Suppliers billed above contracted PO unit rates',
        evidenceMetric: fmt(totalPriceOverbill, false, true),
        verdict: totalPriceOverbill > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Isolates rate discrepancy multiplied by billed quantity.',
      },
      {
        hypothesis: 'Invoices include rejected or undelivered goods quantities',
        evidenceMetric: fmt(totalQtyOverbill, false, true),
        verdict: totalQtyOverbill > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Compares billed units against warehouse-accepted goods receipt quantities.',
      },
      {
        hypothesis: 'Recent beneficiary bank account changes lack independent callback verification',
        evidenceMetric: fmt(unverifiedBankExposure),
        verdict: unverifiedBankExposure > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Even 3-way matched invoices must be held until bank change requests are verified out-of-band.',
      },
    ];

    recommendedActions = [
      `Release ${fmt(cleanReleaseAmt)} in verified, 3-way matched supplier lines immediately.`,
      `Issue debit-note requests for ${fmt(totalPriceOverbill + totalQtyOverbill)} covering unit rate and rejected-lot discrepancies.`,
      `Complete phone callback to known supplier contacts before releasing ${fmt(unverifiedBankExposure)} tied to bank detail changes.`,
    ];

    const poSql = poCol ? sqlId(poCol, 'po_line') : "'All'";
    const supSql = supCol ? sqlId(supCol, 'supplier') : "'All'";
    const bqSql = billQtyCol ? sqlId(billQtyCol, 'billed_qty') : '0';
    const aqSql = accQtyCol ? sqlId(accQtyCol, 'accepted_qty') : '0';
    const prSql = poRateCol ? sqlId(poRateCol, 'po_rate') : '0';
    const irSql = invRateCol ? sqlId(invRateCol, 'inv_rate') : '0';
    const verSql = verCol ? sqlId(verCol, 'bank_verified') : '1';
    verificationSql = `-- Reproducible 3-Way Payables Match & Bank Control
SELECT
  ${poSql} AS po_line,
  ${supSql} AS supplier,
  (${bqSql} * (${irSql} - ${prSql})) AS price_variance,
  ((${bqSql} - ${aqSql}) * ${prSql}) AS qty_variance,
  (${aqSql} * ${prSql}) AS approved_three_way_amt,
  ${verSql} AS bank_verified
FROM ap_three_way_ledger
ORDER BY (price_variance + qty_variance) DESC;`;
  } else if (primaryProblem.problemCode === 'RCA-P21') {
    // Plant Capacity Bottleneck & Unplanned Downtime (RCA P21 & P25)
    const stCol = findCol(profile, [/station|work_center|line|machine|slot_id/]);
    const shiftCol = findCol(profile, [/shift|date|day|week|period/]);
    const grossMinCol = findCol(profile, [/gross_min|available_min|staff_cap|capacity_min/], ['N', 'Q']);
    const reqMinCol = findCol(profile, [/required_min|run_min|load_min/], ['N', 'Q']);
    const waitMinCol = findCol(profile, [/wait_min|response_min/], ['N', 'Q']);
    const repMinCol = findCol(profile, [/repair_min|active_repair/], ['N', 'Q']);
    const rateCol = findCol(profile, [/contrib_per_min|cost_per_min|margin_per_min|hourly_value/], ['M', 'R']);

    const stationAgg = new Map<
      string,
      { capMin: number; reqMin: number; waitMin: number; repMin: number; lostValue: number }
    >();

    let totCap = 0, totReq = 0, totWait = 0, totRep = 0, totLostVal = 0;

    for (let r = 0; r < rows.length; r++) {
      const st = resolveBucketKey(stationAgg, getStr(rows, r, stCol));
      const cap = Math.max(1, getNum(rows, r, grossMinCol));
      const req = getNum(rows, r, reqMinCol);
      const wait = getNum(rows, r, waitMinCol);
      const rep = getNum(rows, r, repMinCol);
      const valRate = rateCol ? getNum(rows, r, rateCol) : 450;
      const lostVal = (wait + rep) * valRate;

      totCap += cap;
      totReq += req;
      totWait += wait;
      totRep += rep;
      totLostVal += lostVal;

      const rec = stationAgg.get(st) ?? { capMin: 0, reqMin: 0, waitMin: 0, repMin: 0, lostValue: 0 };
      rec.capMin += cap;
      rec.reqMin += req;
      rec.waitMin += wait;
      rec.repMin += rep;
      rec.lostValue += lostVal;
      stationAgg.set(st, rec);
    }

    const stRanked = Array.from(stationAgg.entries())
      .map(([st, v]) => ({
        station: st,
        ...v,
        util: v.capMin > 0 ? v.reqMin / Math.max(1, v.capMin - v.waitMin - v.repMin) : 0,
      }))
      .sort((a, b) => b.util - a.util);

    const avgPlantUtil = totCap > 0 ? totReq / totCap : 0;
    const bottleneck = stRanked[0];

    headlineFinding = `Plant-wide nominal utilization averages ${fmt(avgPlantUtil, true)}, masking a ${fmt(bottleneck?.util ?? 0, true)} overload at bottleneck [${bottleneck?.station ?? 'Constraint'}] where ${Math.round(totWait)} wait minutes exceed ${Math.round(totRep)} active repair minutes.`;
    executiveSummary = `Averaging capacity across unconstrained stations hides queue starvation and overload at [${bottleneck?.station ?? 'Bottleneck'}]; unplanned stops cost ${fmt(totLostVal)} in lost throughput contribution (${fmt(totWait + totRep > 0 ? totWait / (totWait + totRep) : 0, true)} spent waiting for response/spares).`;

    kpis = [
      {
        id: 'avg_util',
        label: 'Nominal Plant Utilization',
        formattedValue: fmt(avgPlantUtil, true),
        rawValue: avgPlantUtil,
        unitHint: `${Math.round(totReq).toLocaleString()} / ${Math.round(totCap).toLocaleString()} min`,
        deltaLabel: 'Misleading plant-wide average',
        sentiment: 'neutral',
        formulaNote: 'SUM(required_min) / SUM(gross_available_min)',
      },
      {
        id: 'bn_util',
        label: `Bottleneck Load (${bottleneck?.station ?? 'Peak'})`,
        formattedValue: fmt(bottleneck?.util ?? 0, true),
        rawValue: bottleneck?.util ?? 0,
        unitHint: 'Net of unplanned stop losses',
        deltaLabel: (bottleneck?.util ?? 0) > 1 ? 'Overloaded (>100% capacity)' : 'Within net capacity',
        sentiment: (bottleneck?.util ?? 0) > 1 ? 'negative' : 'positive',
        formulaNote: 'required_min / (available_min − wait_min − repair_min)',
      },
      {
        id: 'wait_share',
        label: 'Unplanned Wait vs Repair',
        formattedValue: `${Math.round(totWait).toLocaleString()} min`,
        rawValue: totWait,
        unitHint: `Active Repair ${Math.round(totRep).toLocaleString()} min`,
        deltaLabel: `${fmt(totWait + totRep > 0 ? totWait / (totWait + totRep) : 0, true)} of downtime is waiting`,
        sentiment: totWait > totRep ? 'warning' : 'neutral',
        formulaNote: 'Response & spare-parts queue minutes vs wrench time',
      },
      {
        id: 'lost_contrib',
        label: 'Downtime Throughput Cost',
        formattedValue: fmt(totLostVal),
        rawValue: totLostVal,
        unitHint: `${shiftCol ? shiftCol.distinctCount : rows.length} slots analyzed`,
        deltaLabel: 'Valued at station margin/min',
        sentiment: 'negative',
        formulaNote: 'Σ (wait_min + repair_min) × contribution_per_min',
      },
    ];

    let run = totCap;
    const netAvail = totCap - totWait - totRep;
    const spareOrDeficit = netAvail - totReq;
    bridgeTitle = 'Effective Plant Capacity & Downtime Loss Bridge (Minutes)';
    bridgeSubtitle = 'Tracks gross scheduled minutes after waiting delays, active repairs, and required production load';
    bridgeCurrency = 'NONE';
    bridgeSteps = [
      { label: 'Gross Scheduled Min', value: totCap, runningTotal: totCap, stepType: 'anchor', detail: 'Nominal shift roster' },
      { label: 'Response & Spares Wait', value: -totWait, runningTotal: (run -= totWait), stepType: 'negative', detail: 'Pre-repair waiting loss' },
      { label: 'Active Wrench Repair', value: -totRep, runningTotal: (run -= totRep), stepType: 'negative', detail: 'Hands-on maintenance' },
      { label: 'Scheduled Order Load', value: -totReq, runningTotal: (run -= totReq), stepType: 'negative', detail: 'Run + setup minutes' },
      { label: 'Net Slack / (Deficit)', value: spareOrDeficit, runningTotal: spareOricitVal(spareOrDeficit), stepType: 'total', detail: 'Plant-wide net minutes' },
    ];

    horizonTitle = 'Work-Center Required Load vs Net Effective Capacity';
    horizonSubtitle = 'Exposes exact bottleneck work centers exceeding 100% net effective minutes';
    horizonPrimaryLabel = 'Required Load (min)';
    horizonSecondaryLabel = 'Net Effective Cap (min)';
    horizonCurrency = 'NONE';
    horizonSeries = capHorizonSeries(
      stRanked.map((s) => ({
        xLabel: s.station,
        primary: s.reqMin,
        secondary: Math.max(0, s.capMin - s.waitMin - s.repMin),
      })),
      false,
    );

    const totLostPareto = stRanked.reduce((s, x) => s + x.lostValue, 0) || 1;
    let cum = 0;
    paretoTitle = 'Work-Center Downtime Cost & Bottleneck Utilization Ranking';
    paretoSubtitle = 'Prioritizes rapid-response maintenance staging at constrained stations';
    paretoPrimaryLabel = 'Downtime Cost';
    paretoSecondaryLabel = 'Wait Minutes';
    paretoItems = capParetoItems(
      stRanked.map((s) => {
        const sh = (s.lostValue / totLostPareto) * 100;
        cum += sh;
        return {
          entity: s.station,
          primaryValue: s.lostValue,
          secondaryValue: s.waitMin,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: `${(s.util * 100).toFixed(1)}% Load`,
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: 'Single-station bottleneck overload (>100%) drives late orders despite 70% average plant load',
        evidenceMetric: `${bottleneck?.station ?? 'Bottleneck'} at ${fmt(bottleneck?.util ?? 0, true)}`,
        verdict: (bottleneck?.util ?? 0) > 1 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Idle capacity on upstream/downstream lines cannot compensate for minutes lost at the constraint.',
      },
      {
        hypothesis: 'Technician dispatch & spare-parts waiting time exceeds actual mechanical repair time',
        evidenceMetric: `${Math.round(totWait)} wait vs ${Math.round(totRep)} repair min`,
        verdict: totWait > totRep ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Staging kitted spares and fast callout protocols recovers bottleneck hours without new CapEx.',
      },
    ];

    recommendedActions = [
      `Pre-stage critical spare kits and dedicated maintenance response at [${bottleneck?.station ?? 'Bottleneck'}] to cut ${Math.round(totWait)} wait minutes.`,
      `Stagger lunch/shift changeovers at [${bottleneck?.station ?? 'Bottleneck'}] before approving new machine CapEx.`,
      `Batch similar job families to trim setup changeovers on >95%-loaded stations.`,
    ];

    const stSql = stCol ? sqlId(stCol, 'station') : "'All'";
    const reqSql = reqMinCol ? sqlId(reqMinCol, 'required_min') : '0';
    const grossSql = grossMinCol ? sqlId(grossMinCol, 'gross_min') : '0';
    const waitSql = waitMinCol ? sqlId(waitMinCol, 'wait_min') : '0';
    const repSql = repMinCol ? sqlId(repMinCol, 'repair_min') : '0';
    verificationSql = `-- Reproducible Bottleneck Load & Wait-vs-Repair Decomposition
SELECT
  ${stSql} AS station,
  SUM(${reqSql}) AS required_min,
  SUM(${grossSql} - ${waitSql} - ${repSql}) AS net_effective_min,
  ROUND(SUM(${reqSql}) * 100.0 / NULLIF(SUM(${grossSql} - ${waitSql} - ${repSql}), 0), 1) AS effective_load_pct,
  SUM(${waitSql}) AS wait_min,
  SUM(${repSql}) AS repair_min
FROM plant_slot_ledger
GROUP BY 1
ORDER BY effective_load_pct DESC;`;
  } else if (primaryProblem.problemCode === 'RCA-P02') {
    // Profit-to-Cash Working Capital Bridge (RCA P02)
    const fyCol = findCol(profile, [/fiscal_year|period|fy|quarter|year/]);
    const divCol = findCol(profile, [/division|business_unit|segment|entity/]);
    const opProfCol = findCol(profile, [/operating_profit|op_profit|ebitda|profit_before_wc/], ['M']);
    const invCol = findCol(profile, [/inventory_cash|inv_effect|inventory_delta|wc_inventory/], ['M']);
    const arCol = findCol(profile, [/receivable_cash|ar_effect|receivables_delta|wc_receivables/], ['M']);
    const apCol = findCol(profile, [/payable_cash|ap_effect|payables_delta|wc_payables/], ['M']);
    const otherWcCol = findCol(profile, [/other_wc|other_cash/], ['M']);
    const taxCol = findCol(profile, [/taxes_paid|tax_paid/], ['M']);
    const cfoCol = findCol(profile, [/net_operating_cash|cfo_inr/], ['M']);

    const periods = collectSortedUnique(rows, fyCol);
    const latestFy = periods[periods.length - 1] ?? 'Current';
    const priorFy = periods.length > 1 ? periods[0] : latestFy;

    let op1 = 0, inv1 = 0, ar1 = 0, ap1 = 0, oth1 = 0, tax1 = 0, cfo1 = 0;
    let cfo0 = 0, inv0 = 0;
    const byFy = new Map<string, { op: number; cfo: number }>();
    const byDiv = new Map<string, { cfo: number; wcSwing: number }>();

    for (let r = 0; r < rows.length; r++) {
      const fy = getStr(rows, r, fyCol);
      const div = resolveBucketKey(byDiv, getStr(rows, r, divCol));
      const op = getNum(rows, r, opProfCol);
      const inv = getNum(rows, r, invCol);
      const ar = getNum(rows, r, arCol);
      const ap = getNum(rows, r, apCol);
      const oth = getNum(rows, r, otherWcCol);
      const tax = Math.abs(getNum(rows, r, taxCol));
      const cfo = cfoCol ? getNum(rows, r, cfoCol) : op + inv + ar + ap + oth - tax;

      if (fy === latestFy) {
        op1 += op;
        inv1 += inv;
        ar1 += ar;
        ap1 += ap;
        oth1 += oth;
        tax1 += tax;
        cfo1 += cfo;
      }
      if (periods.length > 1 && fy === priorFy) {
        cfo0 += cfo;
        inv0 += inv;
      }

      const fRec = byFy.get(fy) ?? { op: 0, cfo: 0 };
      fRec.op += op;
      fRec.cfo += cfo;
      byFy.set(fy, fRec);

      const dRec = byDiv.get(div) ?? { cfo: 0, wcSwing: 0 };
      if (fy === latestFy) {
        dRec.cfo += cfo;
        dRec.wcSwing += inv + ar + ap + oth;
      }
      byDiv.set(div, dRec);
    }

    const netWc1 = inv1 + ar1 + ap1 + oth1;
    const cashConversion = op1 > 0 ? cfo1 / op1 : 0;
    const cfoDelta = periods.length > 1 ? cfo1 - cfo0 : netWc1;
    const invSwing = periods.length > 1 ? inv1 - inv0 : inv1;

    headlineFinding = `Net operating cash reached ${fmt(cfo1)} (${fmt(cashConversion, true)} cash conversion on ${fmt(op1)} operating profit), powered by ${fmt(netWc1, false, true)} net working-capital cash movement.`;
    executiveSummary =
      periods.length > 1
        ? `From ${priorFy} to ${latestFy}, operating cash changed by ${fmt(cfoDelta, false, true)}, led by an inventory cash-flow swing of ${fmt(invSwing, false, true)} (${fmt(cfoDelta !== 0 ? Math.abs(invSwing / cfoDelta) : 0, true)} of the improvement).`
        : `Working-capital bridge decomposes cash conversion across Inventory (${fmt(inv1, false, true)}), Receivables (${fmt(ar1, false, true)}), Payables (${fmt(ap1, false, true)}), and Direct Taxes Paid (${fmt(-tax1, false, true)}).`;

    kpis = [
      {
        id: 'op_profit_wc',
        label: `${latestFy} Operating Profit`,
        formattedValue: fmt(op1),
        rawValue: op1,
        unitHint: 'Pre-working-capital earnings',
        deltaLabel: `${rows.length} division-period lines`,
        sentiment: 'neutral',
        formulaNote: 'SUM(operating_profit_before_wc)',
      },
      {
        id: 'net_wc_effect',
        label: `${latestFy} Working Capital Cash`,
        formattedValue: fmt(netWc1, false, true),
        rawValue: netWc1,
        unitHint: `Inventory ${fmt(inv1, false, true)}`,
        deltaLabel: netWc1 >= 0 ? 'Net working-capital cash release' : 'Working-capital cash absorption',
        sentiment: netWc1 >= 0 ? 'positive' : 'warning',
        formulaNote: 'Inventory + Receivables + Payables + Other WC cash effects',
      },
      {
        id: 'cfo_realized',
        label: `${latestFy} Net Operating Cash`,
        formattedValue: fmt(cfo1),
        rawValue: cfo1,
        unitHint: `Taxes paid ${fmt(-tax1, false, true)}`,
        deltaLabel: periods.length > 1 ? `${fmt(cfoDelta, false, true)} vs ${priorFy}` : 'Realized Operating Cash',
        sentiment: cfo1 >= op1 * 0.75 ? 'positive' : 'negative',
        formulaNote: 'Operating Profit + Net WC Effect − Direct Taxes Paid',
      },
      {
        id: 'cash_conv_ratio',
        label: 'Operating Cash / Profit',
        formattedValue: fmt(cashConversion, true),
        rawValue: cashConversion,
        unitHint: `Inventory swing ${fmt(invSwing, false, true)}`,
        deltaLabel: cashConversion >= 0.85 ? 'Strong cash realization' : 'Earnings trapped in WC',
        sentiment: cashConversion >= 0.85 ? 'positive' : 'warning',
        formulaNote: 'Net Operating Cash / Operating Profit Before WC',
      },
    ];

    let run = op1;
    bridgeTitle = `${latestFy} Profit-to-Cash Operating Working Capital Bridge`;
    bridgeSubtitle = 'Reconciles accounting operating profit to realized net operating cash flow';
    bridgeSteps = [
      { label: 'Operating Profit', value: op1, runningTotal: op1, stepType: 'anchor', detail: 'Pre-WC operating cash earnings' },
      { label: 'Inventory Cash Effect', value: inv1, runningTotal: (run += inv1), stepType: inv1 >= 0 ? 'positive' : 'negative', detail: inv1 >= 0 ? 'Stock drawdown released cash' : 'Stock build absorbed cash' },
      { label: 'Receivables Effect', value: ar1, runningTotal: (run += ar1), stepType: ar1 >= 0 ? 'positive' : 'negative', detail: 'Trade debtor movement' },
      { label: 'Payables & Other WC', value: ap1 + oth1, runningTotal: (run += ap1 + oth1), stepType: ap1 + oth1 >= 0 ? 'positive' : 'negative', detail: 'Supplier credit & provisions' },
      { label: 'Direct Taxes Paid', value: -tax1, runningTotal: (run -= tax1), stepType: 'negative', detail: 'Cash income tax outflow' },
      { label: 'Net Operating Cash', value: cfo1, runningTotal: cfo1, stepType: 'total', detail: `Conversion ${fmt(cashConversion, true)}` },
    ];

    horizonTitle = 'Operating Profit vs Realized Net Operating Cash by Period';
    horizonSubtitle = 'Exposes periods where accounting profit diverges from cash generation due to inventory or debtor builds';
    horizonPrimaryLabel = 'Operating Profit';
    horizonSecondaryLabel = 'Net Operating Cash';
    horizonSeries = capHorizonSeries(
      Array.from(byFy.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([xLabel, v]) => ({
          xLabel,
          primary: v.op,
          secondary: v.cfo,
        })),
    );

    const divList = Array.from(byDiv.entries()).sort((a, b) => b[1].cfo - a[1].cfo);
    const totCfo = divList.reduce((s, [, v]) => s + Math.max(0, v.cfo), 0) || 1;
    let cum = 0;
    paretoTitle = `${latestFy} Operating Cash Contribution by Division`;
    paretoSubtitle = 'Compares division operating cash against working-capital release or lock-up';
    paretoPrimaryLabel = 'Net Operating Cash';
    paretoSecondaryLabel = 'WC Cash Effect';
    paretoItems = capParetoItems(
      divList.map(([entity, v]) => {
        const sh = (Math.max(0, v.cfo) / totCfo) * 100;
        cum += sh;
        return {
          entity,
          primaryValue: v.cfo,
          secondaryValue: v.wcSwing,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: v.wcSwing >= 0 ? `WC +${fmt(v.wcSwing)}` : `WC ${fmt(v.wcSwing)}`,
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: 'Inventory cash release/absorption was the primary working-capital swing driver',
        evidenceMetric: fmt(invSwing, false, true),
        verdict: Math.abs(invSwing) >= Math.abs(ar1) ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Tracks period-over-period cash impact from raw material and finished goods stock velocity.',
      },
      {
        hypothesis: 'Trade receivables growth absorbed operating cash flow',
        evidenceMetric: fmt(ar1, false, true),
        verdict: ar1 < 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Negative receivable cash effect indicates credit sales grew faster than customer collections.',
      },
    ];

    recommendedActions = [
      `Review operating cash conversion (${fmt(cashConversion, true)}) alongside accrual profit margins.`,
      `Audit slow-moving SKU safety buffers to sustain positive inventory cash velocity (${fmt(inv1, false, true)}).`,
      `Align supplier payment cycles (${fmt(ap1, false, true)}) with customer receivable DSO (${fmt(ar1, false, true)}).`,
    ];

    const fySql = fyCol ? sqlId(fyCol, 'fiscal_year') : "'All'";
    const opSql = opProfCol ? sqlId(opProfCol, 'operating_profit_inr') : '0';
    const invSql = invCol ? sqlId(invCol, 'inventory_cash_inr') : '0';
    const arSql = arCol ? sqlId(arCol, 'receivable_cash_inr') : '0';
    const apSql = apCol ? sqlId(apCol, 'payable_cash_inr') : '0';
    const taxSql = taxCol ? sqlId(taxCol, 'taxes_paid_inr') : '0';
    const cfoSql = cfoCol ? sqlId(cfoCol, 'net_operating_cash_inr') : `${opSql} + ${invSql} + ${arSql} + ${apSql} - ${taxSql}`;
    verificationSql = `-- Reproducible Profit-to-Cash Working Capital Bridge
SELECT
  ${fySql} AS fiscal_year,
  SUM(${opSql}) AS operating_profit,
  SUM(${invSql}) AS inventory_cash_effect,
  SUM(${arSql}) AS receivable_cash_effect,
  SUM(${apSql}) AS payable_cash_effect,
  -SUM(${taxSql}) AS taxes_paid,
  SUM(${cfoSql}) AS net_operating_cash
FROM cash_bridge_ledger
GROUP BY 1
ORDER BY 1;`;
  } else if (primaryProblem.problemCode === 'RCA-P06') {
    // GSTR-2B vs Purchase Register Input Tax Credit Audit (RCA P06)
    const gstinCol = findCol(profile, [/gstin|tax_id|vat_id/]);
    const supCol = findCol(profile, [/supplier_name|supplier|vendor|party/]);
    const statusCol = findCol(profile, [/filing_status|match_status|status/]);
    const booksCol = findCol(profile, [/books_itc|book_tax|purchase_tax|claimed_itc/], ['M']);
    const portalCol = findCol(profile, [/portal_itc|gstr2b_itc|portal_tax|matched_itc/], ['M']);
    const blockedCol = findCol(profile, [/blocked_itc|ineligible_itc/], ['M']);

    let totBooks = 0, totPortal = 0, totBlocked = 0, unfiledGap = 0, rateMismatchGap = 0;
    const supMap = new Map<string, { books: number; atRisk: number; gstin: string }>();
    const statusMap = new Map<string, { books: number; eligible: number }>();

    for (let r = 0; r < rows.length; r++) {
      const sup = resolveBucketKey(supMap, getStr(rows, r, supCol));
      const gstin = getStr(rows, r, gstinCol);
      const st = getStr(rows, r, statusCol);
      const bk = getNum(rows, r, booksCol);
      const pt = getNum(rows, r, portalCol);
      const blk = getNum(rows, r, blockedCol);
      const gap = Math.max(0, bk - pt);

      totBooks += bk;
      totPortal += pt;
      totBlocked += blk;
      if (/not filed|unfiled|missing/i.test(st)) unfiledGap += gap;
      else rateMismatchGap += gap;

      const eligible = Math.max(0, Math.min(bk, pt) - blk);
      const atRisk = Math.max(0, bk - eligible);

      const sRec = supMap.get(sup) ?? { books: 0, atRisk: 0, gstin };
      sRec.books += bk;
      sRec.atRisk += atRisk;
      supMap.set(sup, sRec);

      const stRec = statusMap.get(st) ?? { books: 0, eligible: 0 };
      stRec.books += bk;
      stRec.eligible += eligible;
      statusMap.set(st, stRec);
    }

    const netEligibleItc = Math.max(0, totBooks - unfiledGap - rateMismatchGap - totBlocked);

    headlineFinding = `Of ${fmt(totBooks)} Input Tax Credit booked in purchases, ${fmt(netEligibleItc)} is verified claimable in GSTR-2B while ${fmt(unfiledGap + rateMismatchGap)} is exposed to supplier non-filing/mismatches and ${fmt(totBlocked)} is statutorily blocked.`;
    executiveSummary = `Pre-payment GSTIN reconciliation isolates ${fmt(unfiledGap)} from vendors who have not filed GSTR-1 and ${fmt(rateMismatchGap)} in invoice tax-rate discrepancies, protecting cash flow prior to vendor settlement.`;

    kpis = [
      {
        id: 'books_itc',
        label: 'Purchase Register ITC',
        formattedValue: fmt(totBooks),
        rawValue: totBooks,
        unitHint: `${rows.length} tax invoices matched`,
        deltaLabel: `Portal reflected ${fmt(totPortal)}`,
        sentiment: 'neutral',
        formulaNote: 'SUM(books_itc_inr) across purchase register',
      },
      {
        id: 'unfiled_itc',
        label: 'Unfiled GSTR-1 Hold',
        formattedValue: fmt(unfiledGap),
        rawValue: unfiledGap,
        unitHint: 'Hold GST portion on vendor AP',
        deltaLabel: `${fmt(totBooks > 0 ? unfiledGap / totBooks : 0, true)} of claimed ITC`,
        sentiment: unfiledGap > 0 ? 'negative' : 'positive',
        formulaNote: 'Purchase tax missing from GSTR-2B auto-draft',
      },
      {
        id: 'mismatch_blocked',
        label: 'Rate Mismatch & Sec 17(5)',
        formattedValue: fmt(rateMismatchGap + totBlocked),
        rawValue: rateMismatchGap + totBlocked,
        unitHint: `Mismatch ${fmt(rateMismatchGap)} · Blocked ${fmt(totBlocked)}`,
        deltaLabel: 'Requires debit note / expense write-off',
        sentiment: rateMismatchGap + totBlocked > 0 ? 'warning' : 'positive',
        formulaNote: 'Rate gap + ineligible blocked credits',
      },
      {
        id: 'eligible_itc',
        label: 'Clean Claimable GSTR-2B ITC',
        formattedValue: fmt(netEligibleItc),
        rawValue: netEligibleItc,
        unitHint: `${fmt(totBooks > 0 ? netEligibleItc / totBooks : 0, true)} realization rate`,
        deltaLabel: 'Ready for GSTR-3B offset',
        sentiment: 'positive',
        formulaNote: 'Matched GSTR-2B credit minus Sec 17(5) ineligible lines',
      },
    ];

    let run = totBooks;
    bridgeTitle = 'GSTR-2B Input Tax Credit Reconciliation Bridge';
    bridgeSubtitle = 'Bridges Purchase Register tax claims down to audit-safe GSTR-3B claimable credit';
    bridgeSteps = [
      { label: 'Purchase Register ITC', value: totBooks, runningTotal: totBooks, stepType: 'anchor', detail: 'Booked input tax' },
      { label: 'GSTR-1 Not Filed', value: -unfiledGap, runningTotal: (run -= unfiledGap), stepType: 'negative', detail: 'Missing on GSTR-2B portal' },
      { label: 'Tax Rate Mismatch', value: -rateMismatchGap, runningTotal: (run -= rateMismatchGap), stepType: 'negative', detail: 'Portal tax < Purchase book tax' },
      { label: 'Sec 17(5) Blocked', value: -totBlocked, runningTotal: (run -= totBlocked), stepType: 'negative', detail: 'Statutorily ineligible ITC' },
      { label: 'Net Claimable ITC', value: netEligibleItc, runningTotal: netEligibleItc, stepType: 'total', detail: 'Safe for GSTR-3B offset' },
    ];

    horizonTitle = 'ITC Claimed vs Verified Eligible Credit by Match Category';
    horizonSubtitle = 'Separates clean matched filings from unfiled returns, typos, and blocked credits';
    horizonPrimaryLabel = 'Books Claimed ITC';
    horizonSecondaryLabel = 'Verified Eligible ITC';
    horizonSeries = capHorizonSeries(
      Array.from(statusMap.entries()).map(([xLabel, v]) => ({
        xLabel,
        primary: v.books,
        secondary: v.eligible,
      })),
      false,
    );

    const supRanked = Array.from(supMap.entries()).sort((a, b) => b[1].atRisk - a[1].atRisk || b[1].books - a[1].books);
    const totRisk = supRanked.reduce((s, [, v]) => s + v.books, 0) || 1;
    let cum = 0;
    paretoTitle = 'Supplier GST Compliance & At-Risk ITC Ranking';
    paretoSubtitle = 'Prioritizes vendor payment holds on suppliers blocking GSTR-2B credit availability';
    paretoPrimaryLabel = 'Books ITC';
    paretoSecondaryLabel = 'At-Risk / Blocked ITC';
    paretoItems = supRanked.slice(0, 10).map(([entity, v]) => {
      const sh = (v.books / totRisk) * 100;
      cum += sh;
      return {
        entity,
        primaryValue: v.books,
        secondaryValue: v.atRisk,
        sharePct: sh,
        cumulativeSharePct: cum,
        flagLabel: v.atRisk > 0 ? `Hold ${fmt(v.atRisk)}` : '100% Matched',
      };
    });

    hypotheses = [
      {
        hypothesis: 'Delayed supplier GSTR-1 filings block immediate ITC utilization',
        evidenceMetric: fmt(unfiledGap),
        verdict: unfiledGap > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Retaining the GST component of vendor AP until GSTR-2B reflection eliminates cash tax leakage.',
      },
      {
        hypothesis: 'HSN tax-rate discrepancies or blocked Sec 17(5) items inflate book ITC',
        evidenceMetric: fmt(rateMismatchGap + totBlocked),
        verdict: rateMismatchGap + totBlocked > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Blocked Sec 17(5) credits must be expensed directly rather than carried in ITC receivable.',
      },
    ];

    recommendedActions = [
      `Escrow ${fmt(unfiledGap)} of GST component on pending vendor payments until GSTR-1 appears in GSTR-2B.`,
      `Reclassify ${fmt(totBlocked)} of Sec 17(5) blocked credits to operating expense prior to GSTR-3B filing.`,
      `Auto-normalize invoice punctuation (slashes/hyphens) so doc-number typos do not trigger false holds.`,
    ];

    const gstinSql = gstinCol ? sqlId(gstinCol, 'supplier_gstin') : "'Unspecified'";
    const supSql = supCol ? sqlId(supCol, 'supplier_name') : "'All'";
    const bkSql = booksCol ? sqlId(booksCol, 'books_itc_inr') : '0';
    const ptSql = portalCol ? sqlId(portalCol, 'portal_itc_inr') : '0';
    const blkSql = blockedCol ? sqlId(blockedCol, 'blocked_itc_inr') : '0';
    verificationSql = `-- Reproducible GSTR-2B vs Purchase Register Verification
SELECT
  ${gstinSql} AS supplier_gstin,
  ${supSql} AS supplier_name,
  SUM(${bkSql}) AS books_itc,
  SUM(${ptSql}) AS gstr2b_portal_itc,
  SUM(${blkSql}) AS blocked_sec17_5,
  SUM(${bkSql} - ${ptSql} + ${blkSql}) AS at_risk_itc
FROM ledger_table
GROUP BY 1, 2
ORDER BY at_risk_itc DESC;`;
  } else if (primaryProblem.problemCode === 'RCA-P16') {
    // FX Import Margin Bridge: Market Move vs Execution Spread (RCA P16)
    const corCol = findCol(profile, [/supplier_corridor|supplier|vendor|corridor|currency/]);
    const monCol = findCol(profile, [/settlement_month|month|period|date/]);
    const fcyCol = findCol(profile, [/foreign_amt|usd_amt|fcy_amt|notional/], ['M', 'Q']);
    const budCol = findCol(profile, [/budget_fx|plan_fx|std_fx/], ['R', 'M']);
    const mktCol = findCol(profile, [/market_fx|benchmark_fx|rbi_fx|mid_fx/], ['R', 'M']);
    const bkdCol = findCol(profile, [/booked_fx|exec_fx|settled_fx|paid_fx/], ['R', 'M']);

    let budgetLocal = 0, marketDrift = 0, execSpread = 0, actualLocal = 0;
    const corMap = new Map<string, { overrun: number; spread: number }>();
    const monMap = new Map<string, { mktCost: number; actCost: number }>();

    for (let r = 0; r < rows.length; r++) {
      const cor = resolveBucketKey(corMap, getStr(rows, r, corCol));
      const mon = getStr(rows, r, monCol);
      const fcy = getNum(rows, r, fcyCol);
      const bFx = getNum(rows, r, budCol);
      const mFx = getNum(rows, r, mktCol);
      const kFx = getNum(rows, r, bkdCol);

      const budAmt = fcy * bFx;
      const drift = fcy * (mFx - bFx);
      const spread = fcy * (kFx - mFx);
      const actAmt = fcy * kFx;

      budgetLocal += budAmt;
      marketDrift += drift;
      execSpread += spread;
      actualLocal += actAmt;

      const cRec = corMap.get(cor) ?? { overrun: 0, spread: 0 };
      cRec.overrun += drift + spread;
      cRec.spread += spread;
      corMap.set(cor, cRec);

      const mRec = monMap.get(mon) ?? { mktCost: 0, actCost: 0 };
      mRec.mktCost += fcy * mFx;
      mRec.actCost += actAmt;
      monMap.set(mon, mRec);
    }

    const totalOverrun = marketDrift + execSpread;
    const spreadShare = totalOverrun !== 0 ? Math.abs(execSpread / totalOverrun) : 0;

    headlineFinding = `Landed import settlements exceeded budget by ${fmt(totalOverrun, false, true)} (${fmt(budgetLocal)} → ${fmt(actualLocal)}), split between ${fmt(marketDrift, false, true)} macro FX drift and ${fmt(execSpread, false, true)} bank execution spread.`;
    executiveSummary = `Notional-weighted FX audit separates uncontrollable currency depreciation (${fmt(1 - spreadShare, true)}) from ${fmt(execSpread)} in avoidable dealer markup above benchmark reference rates.`;

    kpis = [
      {
        id: 'fx_budget',
        label: 'Budgeted Import Outlay',
        formattedValue: fmt(budgetLocal),
        rawValue: budgetLocal,
        unitHint: `${rows.length} cross-border bills`,
        deltaLabel: `Actual settled ${fmt(actualLocal)}`,
        sentiment: 'neutral',
        formulaNote: 'Σ foreign_amt × budget_fx',
      },
      {
        id: 'fx_mkt_drift',
        label: 'Macro Market FX Drift',
        formattedValue: fmt(marketDrift, false, true),
        rawValue: marketDrift,
        unitHint: 'Benchmark mid-rate vs budget',
        deltaLabel: 'Requires FX pass-through / hedging',
        sentiment: marketDrift > 0 ? 'warning' : 'positive',
        formulaNote: 'Σ foreign_amt × (market_fx − budget_fx)',
      },
      {
        id: 'fx_exec_spread',
        label: 'Bank Execution Spread',
        formattedValue: fmt(execSpread, false, true),
        rawValue: execSpread,
        unitHint: `${fmt(spreadShare, true)} of total FX overrun`,
        deltaLabel: 'Avoidable via competitive FX quotes',
        sentiment: execSpread > 0 ? 'negative' : 'positive',
        formulaNote: 'Σ foreign_amt × (booked_fx − market_fx)',
      },
      {
        id: 'fx_actual',
        label: 'Total Settled Outlay',
        formattedValue: fmt(actualLocal),
        rawValue: actualLocal,
        unitHint: `Total FX variance ${fmt(totalOverrun, false, true)}`,
        deltaLabel: `${fmt(budgetLocal > 0 ? totalOverrun / budgetLocal : 0, true, true)} vs budget`,
        sentiment: totalOverrun <= 0 ? 'positive' : 'negative',
        formulaNote: 'Σ foreign_amt × booked_fx',
      },
    ];

    let run = budgetLocal;
    bridgeTitle = 'Import Landed Cost FX Variance Bridge (Budget → Market → Settled)';
    bridgeSubtitle = 'Isolates macro exchange-rate movement from bank dealer execution markup';
    bridgeSteps = [
      { label: 'Budgeted Cost', value: budgetLocal, runningTotal: budgetLocal, stepType: 'anchor', detail: 'At standard budget FX' },
      { label: 'Macro Market FX Drift', value: marketDrift, runningTotal: (run += marketDrift), stepType: marketDrift <= 0 ? 'positive' : 'negative', detail: 'FCY × (Market − Budget FX)' },
      { label: 'Bank Execution Spread', value: execSpread, runningTotal: (run += execSpread), stepType: execSpread <= 0 ? 'positive' : 'negative', detail: 'FCY × (Booked − Market FX)' },
      { label: 'Actual Settled Cost', value: actualLocal, runningTotal: actualLocal, stepType: 'total', detail: 'Total local currency paid' },
    ];

    horizonTitle = 'Monthly Settled Outlay vs Benchmark Market Reference Cost';
    horizonSubtitle = 'Gap between bars and benchmark line represents bank execution spread leakage';
    horizonPrimaryLabel = 'Actual Settled Cost';
    horizonSecondaryLabel = 'Benchmark Mid-Market Cost';
    horizonSeries = capHorizonSeries(
      Array.from(monMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([xLabel, v]) => ({ xLabel, primary: v.actCost, secondary: v.mktCost })),
    );

    const corList = Array.from(corMap.entries()).sort((a, b) => b[1].overrun - a[1].overrun);
    const totOv = corList.reduce((s, [, v]) => s + Math.max(0, v.overrun), 0) || 1;
    let cum = 0;
    paretoTitle = 'Import Corridor FX Overrun & Dealer Spread Concentration';
    paretoSubtitle = 'Ranks supplier corridors by total FX cost variance and unhedged dealer markup';
    paretoPrimaryLabel = 'Total FX Overrun';
    paretoSecondaryLabel = 'Execution Spread';
    paretoItems = capParetoItems(
      corList.map(([entity, v]) => {
        const sh = (Math.max(0, v.overrun) / totOv) * 100;
        cum += sh;
        return {
          entity,
          primaryValue: v.overrun,
          secondaryValue: v.spread,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: `Spread ${fmt(v.spread)}`,
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: 'Macro spot depreciation beyond budget rate drove base landed-cost inflation',
        evidenceMetric: fmt(marketDrift, false, true),
        verdict: Math.abs(marketDrift) > Math.abs(execSpread) ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Unhedged spot bills absorbed currency depreciation between PO budget and settlement date.',
      },
      {
        hypothesis: 'Single-bank retail card FX execution added avoidable dealer markup',
        evidenceMetric: fmt(execSpread, false, true),
        verdict: execSpread > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'Benchmarking booked rates against interbank reference rates exposes treasury spread slippage.',
      },
    ];

    recommendedActions = [
      `Mandate 2-bank competitive FX quotes on bills >$100k to recover ${fmt(execSpread)} in dealer execution spread.`,
      `Trigger commercial FX surcharge pass-through clauses to offset ${fmt(marketDrift)} macro currency drift.`,
      `Layer rolling 60% forward hedges on high-volume USD/EUR semiconductor and tooling corridors.`,
    ];

    const corSql = corCol ? sqlId(corCol, 'supplier_corridor') : "'All'";
    const fcySql = fcyCol ? sqlId(fcyCol, 'foreign_amt') : '0';
    const mktSql = mktCol ? sqlId(mktCol, 'market_fx') : '0';
    const budSql = budCol ? sqlId(budCol, 'budget_fx') : '0';
    const bkdSql = bkdCol ? sqlId(bkdCol, 'booked_fx') : '0';
    verificationSql = `-- Reproducible FX Market-vs-Execution Margin Bridge
SELECT
  ${corSql} AS corridor,
  SUM(${fcySql} * (${mktSql} - ${budSql})) AS market_fx_drift_inr,
  SUM(${fcySql} * (${bkdSql} - ${mktSql})) AS execution_spread_inr,
  SUM(${fcySql} * (${bkdSql} - ${budSql})) AS total_fx_variance_inr
FROM ledger_table
GROUP BY 1
ORDER BY total_fx_variance_inr DESC;`;
  } else if (primaryProblem.problemCode === 'RCA-P24') {
    // Industrial Electricity Peak kW Demand vs kWh Energy Tariff (RCA P24 / Playbook Case 17)
    const zoneCol = findCol(profile, [/feeder_zone|feeder|meter|plant_zone|load_group/]);
    const monCol = findCol(profile, [/billing_month|month|period/]);
    const kwhCol = findCol(profile, [/energy_kwh|kwh/], ['Q', 'N']);
    const contKwCol = findCol(profile, [/contract_kw|sanctioned_kw/], ['Q', 'N']);
    const peakKwCol = findCol(profile, [/peak_kw|max_kw|demand_kw/], ['Q', 'N']);
    const enChgCol = findCol(profile, [/energy_charge/], ['M']);
    const demChgCol = findCol(profile, [/demand_charge/], ['M']);
    const penCol = findCol(profile, [/excess_kw_penalty|penalty_inr/], ['M']);

    let totKwh = 0, totEnChg = 0, totDemChg = 0, totPen = 0, maxPeakBreachKw = 0;
    const zoneMap = new Map<string, { totalBill: number; penalty: number; maxExcessKw: number }>();
    const monMap = new Map<string, { energyCost: number; demandAndPen: number }>();

    for (let r = 0; r < rows.length; r++) {
      const zn = resolveBucketKey(zoneMap, getStr(rows, r, zoneCol));
      const mn = getStr(rows, r, monCol);
      const kwh = getNum(rows, r, kwhCol);
      const cKw = getNum(rows, r, contKwCol);
      const pKw = getNum(rows, r, peakKwCol);
      const eChg = getNum(rows, r, enChgCol);
      const dChg = getNum(rows, r, demChgCol);
      const pen = getNum(rows, r, penCol);
      const excessKw = Math.max(0, pKw - cKw);

      totKwh += kwh;
      totEnChg += eChg;
      totDemChg += dChg;
      totPen += pen;
      maxPeakBreachKw = Math.max(maxPeakBreachKw, excessKw);

      const zRec = zoneMap.get(zn) ?? { totalBill: 0, penalty: 0, maxExcessKw: 0 };
      zRec.totalBill += eChg + dChg + pen;
      zRec.penalty += pen;
      zRec.maxExcessKw = Math.max(zRec.maxExcessKw, excessKw);
      zoneMap.set(zn, zRec);

      const mRec = monMap.get(mn) ?? { energyCost: 0, demandAndPen: 0 };
      mRec.energyCost += eChg;
      mRec.demandAndPen += dChg + pen;
      monMap.set(mn, mRec);
    }

    const totalUtilityBill = totEnChg + totDemChg + totPen;
    const blendedPerKwh = totKwh > 0 ? totalUtilityBill / totKwh : 0;

    headlineFinding = `Total plant electricity cost reached ${fmt(totalUtilityBill)} (${fmt(blendedPerKwh)}/kWh blended), including ${fmt(totPen)} in avoidable coincident peak-kW demand penalties (+${Math.round(maxPeakBreachKw)} kW max breach).`;
    executiveSummary = `Separating additive kWh consumption (${totKwh.toLocaleString()} kWh → ${fmt(totEnChg)}) from 15-minute maximum demand charges (${fmt(totDemChg)} base + ${fmt(totPen)} ratchet penalty) proves simultaneous heavy-load startups inflated the utility bill.`;

    kpis = [
      {
        id: 'tot_elec_bill',
        label: 'Total Utility Outlay',
        formattedValue: fmt(totalUtilityBill),
        rawValue: totalUtilityBill,
        unitHint: `${totKwh.toLocaleString()} kWh consumed`,
        deltaLabel: `Blended rate ${fmt(blendedPerKwh)} / kWh`,
        sentiment: 'neutral',
        formulaNote: 'Active Energy Charge + Base Demand Charge + Excess kW Penalty',
      },
      {
        id: 'energy_chg',
        label: 'Active Energy Charge (kWh)',
        formattedValue: fmt(totEnChg),
        rawValue: totEnChg,
        unitHint: `${fmt(totalUtilityBill > 0 ? totEnChg / totalUtilityBill : 0, true)} of total bill`,
        deltaLabel: 'Additive across intervals',
        sentiment: 'neutral',
        formulaNote: 'SUM(energy_charge_inr)',
      },
      {
        id: 'demand_base',
        label: 'Contracted Demand Charge',
        formattedValue: fmt(totDemChg),
        rawValue: totDemChg,
        unitHint: 'Fixed kW capacity reservation',
        deltaLabel: 'Billed on sanctioned kVA/kW',
        sentiment: 'neutral',
        formulaNote: 'SUM(demand_charge_inr)',
      },
      {
        id: 'kw_penalty',
        label: 'Excess Peak kW Penalty',
        formattedValue: fmt(totPen),
        rawValue: totPen,
        unitHint: `Max breach +${Math.round(maxPeakBreachKw)} kW`,
        deltaLabel: 'Eliminate by staggering startups',
        sentiment: totPen > 0 ? 'negative' : 'positive',
        formulaNote: 'MAX(peak_kw − contract_kw, 0) × excess_demand_rate',
      },
    ];

    let run = 0;
    bridgeTitle = 'Industrial Electricity Cost Build-Up (Energy vs Peak kW Demand)';
    bridgeSubtitle = 'Isolates volume-driven kWh energy cost from fixed kW demand charges and coincident peak penalties';
    bridgeSteps = [
      { label: 'Active Energy (kWh)', value: totEnChg, runningTotal: (run = totEnChg), stepType: 'anchor', detail: `${totKwh.toLocaleString()} kWh` },
      { label: 'Base kW Demand', value: totDemChg, runningTotal: (run += totDemChg), stepType: 'positive', detail: 'Contracted kW tariff' },
      { label: 'Peak Breach Penalty', value: totPen, runningTotal: (run += totPen), stepType: totPen > 0 ? 'negative' : 'positive', detail: `+${Math.round(maxPeakBreachKw)} kW peak spike` },
      { label: 'Total Utility Bill', value: totalUtilityBill, runningTotal: totalUtilityBill, stepType: 'total', detail: `${fmt(blendedPerKwh)}/kWh all-in` },
    ];

    horizonTitle = 'Monthly Active Energy Cost vs Fixed Demand & Peak Penalties';
    horizonSubtitle = 'Tracks kWh usage cost against non-additive kW demand charges across billing cycles';
    horizonPrimaryLabel = 'Active Energy Charge';
    horizonSecondaryLabel = 'Demand + Peak Penalty';
    horizonSeries = capHorizonSeries(
      Array.from(monMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([xLabel, v]) => ({ xLabel, primary: v.energyCost, secondary: v.demandAndPen })),
    );

    const znList = Array.from(zoneMap.entries()).sort((a, b) => b[1].totalBill - a[1].totalBill);
    const totBillZ = znList.reduce((s, [, v]) => s + v.totalBill, 0) || 1;
    let cum = 0;
    paretoTitle = 'Feeder Zone Utility Spend & Peak kW Breach Concentration';
    paretoSubtitle = 'Identifies heavy feeders triggering 15-minute coincident kW ratchet surcharges';
    paretoPrimaryLabel = 'Total Feeder Cost';
    paretoSecondaryLabel = 'Excess kW Penalty';
    paretoItems = capParetoItems(
      znList.map(([entity, v]) => {
        const sh = (v.totalBill / totBillZ) * 100;
        cum += sh;
        return {
          entity,
          primaryValue: v.totalBill,
          secondaryValue: v.penalty,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: v.maxExcessKw > 0 ? `+${Math.round(v.maxExcessKw)} kW breach` : 'Within Contract kW',
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: 'Simultaneous morning shift startup of furnaces and chillers spiked 15-minute peak kW',
        evidenceMetric: `${fmt(totPen)} penalty (+${Math.round(maxPeakBreachKw)} kW)`,
        verdict: totPen > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: 'A single 15-minute kW spike sets the billing ratchet for the entire month even when average kWh is flat.',
      },
      {
        hypothesis: 'Peak Time-of-Day tariff windows amplified energy unit cost',
        evidenceMetric: `${fmt(blendedPerKwh)} / kWh blended`,
        verdict: 'Secondary Factor',
        explanation: 'Shifting pre-heat cycles 45 minutes into off-peak hours lowers both kW ratchet and ToD rate.',
      },
    ];

    recommendedActions = [
      `Interlock furnace and chiller startups with a 30-minute stagger to eliminate ${fmt(totPen)} in excess kW penalties immediately (zero CapEx).`,
      `Shift thermal pre-heating cycles out of Peak ToD tariff windows before evaluating solar/battery CapEx.`,
      `Install automated kW load-shedding alert at 92% of sanctioned contract kW.`,
    ];

    const znSql = zoneCol ? sqlId(zoneCol, 'feeder_zone') : "'All'";
    const kwhSql = kwhCol ? sqlId(kwhCol, 'energy_kwh') : '0';
    const pkSql = peakKwCol ? sqlId(peakKwCol, 'peak_kw') : '0';
    const ctSql = contKwCol ? sqlId(contKwCol, 'contract_kw') : '0';
    const enSql = enChgCol ? sqlId(enChgCol, 'energy_charge_inr') : '0';
    const penSql = penCol ? sqlId(penCol, 'excess_kw_penalty_inr') : '0';
    verificationSql = `-- Reproducible Peak kW Demand vs kWh Energy Verification
SELECT
  ${znSql} AS feeder_zone,
  SUM(${kwhSql}) AS total_kwh,
  MAX(${pkSql}) AS max_recorded_kw,
  MAX(${pkSql} - ${ctSql}) AS max_breach_kw,
  SUM(${enSql}) AS energy_charge_inr,
  SUM(${penSql}) AS excess_kw_penalty_inr
FROM ledger_table
GROUP BY 1
ORDER BY excess_kw_penalty_inr DESC;`;
  } else if (primaryProblem.problemCode === 'RCA-P01') {
    // Branch Cashflow, Outflows & Minimum Buffer Monitor (RCA P01)
    const dayCol = findCol(profile, [/cash_day|cash_date|value_date|plan_date|txn_date|date/]);
    const branchCol = findCol(profile, [/branch|division|store|unit|counterparty_tier/]);
    const catCol = findCol(profile, [/flow_category|category|purpose|account/]);
    const inflowCol = findCol(profile, [/inflow|scheduled_inflow|receipt|credit/], ['M']);
    const outflowCol = findCol(profile, [/outflow|committed_outflow|expense|payout|debit/], ['M']);
    const netCol = findCol(profile, [/net_cash|cash_effect/], ['M']);
    const closingCol = findCol(profile, [/closing_cash|closing_inr|cash_balance|usable_cash/], ['M']);
    const reservedCol = findCol(profile, [/reserved_inr|blocked_inr|lien|restricted/], ['M']);
    const bufferCol = findCol(profile, [/min_buffer|floor_inr|reserve_floor|buffer/], ['M']);

    let totalInflow = 0;
    let totalOutflow = 0;
    let restockOutflow = 0;
    let opsPayrollTaxOutflow = 0;
    let minUsableCash = Number.POSITIVE_INFINITY;
    let minUsableDay = '';
    let breachCount = 0;

    const byDate = new Map<string, { closing: number; reserved: number; buffer: number }>();
    const byCategory = new Map<string, { outflow: number; inflow: number; net: number }>();
    const byBranch = new Map<string, { inflow: number; outflow: number; net: number }>();

    const firstClosing = closingCol ? getNum(rows, 0, closingCol) : 0;
    const firstNet = netCol
      ? getNum(rows, 0, netCol)
      : getNum(rows, 0, inflowCol) - getNum(rows, 0, outflowCol);
    const lastClosingRaw = closingCol ? getNum(rows, rows.length - 1, closingCol) : 0;

    for (let r = 0; r < rows.length; r++) {
      const day = getStr(rows, r, dayCol);
      const branch = resolveBucketKey(byBranch, getStr(rows, r, branchCol));
      const cat = resolveBucketKey(byCategory, getStr(rows, r, catCol));
      const inf = Math.max(0, getNum(rows, r, inflowCol));
      const out = Math.max(0, getNum(rows, r, outflowCol));
      const net = netCol ? getNum(rows, r, netCol) : inf - out;
      const cls = closingCol ? getNum(rows, r, closingCol) : 0;
      const res = Math.max(0, getNum(rows, r, reservedCol));
      const buf = Math.max(0, getNum(rows, r, bufferCol));

      totalInflow += inf;
      totalOutflow += out;
      if (/restock|inventory|supplier|vendor|purchase/i.test(cat)) {
        restockOutflow += out;
      } else {
        opsPayrollTaxOutflow += out;
      }

      if (closingCol) {
        byDate.set(day, { closing: cls, reserved: res, buffer: buf });
      }

      const cRec = byCategory.get(cat) ?? { outflow: 0, inflow: 0, net: 0 };
      cRec.outflow += out;
      cRec.inflow += inf;
      cRec.net += net;
      byCategory.set(cat, cRec);

      const bRec = byBranch.get(branch) ?? { inflow: 0, outflow: 0, net: 0 };
      bRec.inflow += inf;
      bRec.outflow += out;
      bRec.net += net;
      byBranch.set(branch, bRec);
    }

    const latestSnapshot = closingCol ? byDate.get(getStr(rows, rows.length - 1, dayCol)) : undefined;
    const latestReserved = latestSnapshot?.reserved ?? 0;
    const targetBuffer = latestSnapshot?.buffer ?? 0;

    const isContiguousBalance =
      Boolean(closingCol) &&
      Math.abs((firstClosing - firstNet) + totalInflow - totalOutflow - lastClosingRaw) < 1;

    const openingCash = isContiguousBalance ? firstClosing - firstNet : 0;
    const closingCash = isContiguousBalance ? lastClosingRaw : totalInflow - totalOutflow;
    const usableClosing = closingCash - latestReserved;

    const dateEntries = Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    for (const [d, snap] of dateEntries) {
      const usable = snap.closing - snap.reserved;
      if (usable < minUsableCash) {
        minUsableCash = usable;
        minUsableDay = d;
      }
      if (snap.buffer > 0 && usable < snap.buffer) {
        breachCount += 1;
      }
    }
    if (!Number.isFinite(minUsableCash)) {
      minUsableCash = usableClosing;
    }

    const topOutCat = Array.from(byCategory.entries()).sort((a, b) => b[1].outflow - a[1].outflow)[0];
    const netPeriodFlow = totalInflow - totalOutflow;

    headlineFinding = isContiguousBalance
      ? `Closing cash ended at ${fmt(closingCash)} (${fmt(usableClosing)} usable after ${fmt(latestReserved)} earmarked reserve), while ${breachCount > 0 ? `${breachCount} day(s) dipped below the ${fmt(targetBuffer)} buffer (low ${fmt(minUsableCash)} on ${minUsableDay})` : `usable cash stayed above the ${fmt(targetBuffer)} minimum buffer`}.`
      : `Filtered selection generated ${fmt(totalInflow)} in inflows vs ${fmt(totalOutflow)} in outflows for a net cash contribution of ${fmt(netPeriodFlow, false, true)}.`;

    executiveSummary = `Snapshot-safe cashflow tracking across ${rows.length} ledger entries separates ${fmt(totalInflow)} in inflows from ${fmt(totalOutflow)} in supplier restocks, payroll, rent, and tax payouts without double-counting daily closing balances.`;

    kpis = [
      {
        id: 'closing_cash',
        label: isContiguousBalance ? 'Closing Cash (Snapshot)' : 'Net Filtered Cashflow',
        formattedValue: fmt(closingCash),
        rawValue: closingCash,
        unitHint: isContiguousBalance ? `Opening ${fmt(openingCash)} · Net ${fmt(netPeriodFlow, false, true)}` : `${rows.length} entries`,
        deltaLabel: isContiguousBalance ? `Usable ${fmt(usableClosing)}` : 'Branch slice net movement',
        sentiment: closingCash >= targetBuffer ? 'positive' : 'negative',
        formulaNote: isContiguousBalance
          ? 'Closing snapshot balance (closing_cash_inr) — never summed across dates'
          : 'SUM(inflow_inr) − SUM(outflow_inr)',
      },
      {
        id: 'total_inflow',
        label: 'Total Collections & Sales',
        formattedValue: fmt(totalInflow),
        rawValue: totalInflow,
        unitHint: `${byBranch.size} branch(es) active`,
        deltaLabel: `${fmt(totalOutflow > 0 ? totalInflow / totalOutflow : 1, true)} inflow-to-outflow cover`,
        sentiment: totalInflow >= totalOutflow ? 'positive' : 'warning',
        formulaNote: 'SUM(inflow_inr) across ledger rows',
      },
      {
        id: 'total_outflow',
        label: 'Total Branch Outflows',
        formattedValue: fmt(totalOutflow),
        rawValue: totalOutflow,
        unitHint: topOutCat ? `Top: ${topOutCat[0]} (${fmt(topOutCat[1].outflow)})` : 'Operating expenses',
        deltaLabel: `Restock ${fmt(restockOutflow)} · Ops/Tax ${fmt(opsPayrollTaxOutflow)}`,
        sentiment: 'neutral',
        formulaNote: 'SUM(outflow_inr) across supplier, payroll, rent & tax lines',
      },
      {
        id: 'buffer_headroom',
        label: 'Buffer Headroom (Usable − Min)',
        formattedValue: fmt(usableClosing - targetBuffer, false, true),
        rawValue: usableClosing - targetBuffer,
        unitHint: `Min buffer ${fmt(targetBuffer)} · Reserve ${fmt(latestReserved)}`,
        deltaLabel: breachCount > 0 ? `Lowest ${fmt(minUsableCash)} on ${minUsableDay}` : 'Zero buffer dips',
        sentiment: breachCount > 0 ? 'warning' : 'positive',
        formulaNote: '(Closing Cash − Earmarked Reserve) − Minimum Operating Buffer',
      },
    ];

    let run = openingCash;
    bridgeTitle = isContiguousBalance
      ? 'Opening-to-Closing Cashflow Bridge'
      : 'Branch Cashflow Inflow & Expense Bridge';
    bridgeSubtitle =
      'Reconciles opening cash balance through total inflows, supplier restocks, and payroll/rent/tax payouts to exact closing cash';
    bridgeSteps = [
      { label: isContiguousBalance ? 'Opening Cash' : 'Opening Slice Base', value: openingCash, runningTotal: openingCash, stepType: 'anchor', detail: 'Pre-window cash balance' },
      { label: 'Collections & Sales', value: totalInflow, runningTotal: (run += totalInflow), stepType: 'positive', detail: 'Counter, UPI, B2B & marketplace inflows' },
      { label: 'Supplier Restocks', value: -restockOutflow, runningTotal: (run -= restockOutflow), stepType: 'negative', detail: 'Inventory & vendor restock payouts' },
      { label: 'Payroll, Rent & Tax', value: -opsPayrollTaxOutflow, runningTotal: (run -= opsPayrollTaxOutflow), stepType: 'negative', detail: 'Fixed staff, rent, freight & GST payouts' },
      { label: isContiguousBalance ? 'Closing Cash' : 'Net Cash Flow', value: closingCash, runningTotal: closingCash, stepType: 'total', detail: `Usable ${fmt(usableClosing)}` },
    ];

    horizonTitle = 'End-of-Day Closing vs Usable Cash Against Buffer';
    horizonSubtitle = 'Daily closing snapshot cash trajectory showing where payroll & GST payouts squeeze usable cash';
    horizonPrimaryLabel = 'Closing Cash (EOD)';
    horizonSecondaryLabel = 'Usable Cash (Less Reserve)';
    horizonThresholdLabel = targetBuffer > 0 ? `Min Buffer (${fmt(targetBuffer)})` : undefined;
    horizonSeries = capHorizonSeries(
      dateEntries.length > 0
        ? dateEntries.map(([xLabel, snap]) => ({
            xLabel,
            primary: snap.closing,
            secondary: snap.closing - snap.reserved,
            threshold: snap.buffer > 0 ? snap.buffer : undefined,
          }))
        : Array.from(byBranch.entries()).map(([xLabel, v]) => ({
            xLabel,
            primary: v.inflow,
            secondary: v.outflow,
          })),
    );

    const catRanked = Array.from(byCategory.entries())
      .filter(([, v]) => v.outflow > 0)
      .sort((a, b) => b[1].outflow - a[1].outflow);
    const totOutPareto = catRanked.reduce((s, [, v]) => s + v.outflow, 0) || 1;
    let cum = 0;
    paretoTitle = 'Expense Category Outflow Concentration';
    paretoSubtitle = 'Ranks cash expense categories by total payout share to highlight peak cash drains';
    paretoPrimaryLabel = 'Cash Outflow';
    paretoSecondaryLabel = 'Net Category Flow';
    paretoItems = capParetoItems(
      catRanked.map(([entity, v]) => {
        const sh = (v.outflow / totOutPareto) * 100;
        cum += sh;
        return {
          entity,
          primaryValue: v.outflow,
          secondaryValue: v.net,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: `${sh.toFixed(1)}% of spend`,
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: 'Clustered payroll, rent, or tax payouts pushed usable cash below minimum buffer',
        evidenceMetric: breachCount > 0 ? `${breachCount} day(s), low ${fmt(minUsableCash)}` : `Min ${fmt(minUsableCash)}`,
        verdict: breachCount > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: `On ${minUsableDay || 'peak payout days'}, usable cash (${fmt(minUsableCash)}) tested the ${fmt(targetBuffer)} operating floor.`,
      },
      {
        hypothesis: 'Supplier restock payouts represent the largest single cash outflow category',
        evidenceMetric: topOutCat ? `${topOutCat[0]} (${fmt(topOutCat[1].outflow)})` : fmt(restockOutflow),
        verdict: restockOutflow > opsPayrollTaxOutflow ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: 'Scheduling restock orders after marketplace/counter settlement days reduces intra-week cash dips.',
      },
    ];

    recommendedActions = [
      breachCount > 0
        ? `Stagger supplier restock payments away from ${minUsableDay} to prevent usable cash dipping below ${fmt(targetBuffer)}.`
        : `Maintain ${fmt(latestReserved)} earmarked reserve separate from daily operating spend.`,
      `Review ${topOutCat?.[0] ?? 'top outflow'} (${fmt(topOutCat?.[1].outflow ?? totalOutflow)}) cadence against weekly counter and marketplace settlement dates.`,
      `Keep closing cash read as a point-in-time snapshot (${fmt(closingCash)}) rather than summing daily balances.`,
    ];

    const daySql = dayCol ? sqlId(dayCol, 'cash_date') : "'All'";
    const infSql = inflowCol ? sqlId(inflowCol, 'inflow_inr') : '0';
    const outSql = outflowCol ? sqlId(outflowCol, 'outflow_inr') : '0';
    const netSql = netCol ? sqlId(netCol, 'net_cash_flow_inr') : `${infSql} - ${outSql}`;
    const closingSelectSql = closingCol
      ? `,\n  MIN(${sqlId(closingCol, 'closing_cash_inr')}${reservedCol ? ` - ${sqlId(reservedCol, 'reserved_inr')}` : ''}) AS min_eod_usable_cash`
      : '';
    verificationSql = `-- Reproducible Multi-Branch Cashflow & Daily Closing Snapshot
SELECT
  ${daySql} AS cash_date,
  SUM(${infSql}) AS total_inflow,
  SUM(${outSql}) AS total_outflow,
  SUM(${netSql}) AS net_cash_flow${closingSelectSql}
FROM cashflow_ledger
GROUP BY 1
ORDER BY 1;`;
  } else {
    // Universal Deterministic Business & Operational Solver (handles inventory, cashflow, channel yield, and arbitrary user files)
    const validCols = profile.columns.filter((c) => c.validCount > 0);
    const flowMeasures = validCols.filter(
      (c) => c.functionalRole === 'Additive Flow Measure' && c.storageCode !== 'B',
    );
    const stockMeasures = validCols.filter(
      (c) => c.functionalRole === 'Non-Additive Stock Balance',
    );
    const rateMeasures = validCols.filter(
      (c) => c.functionalRole === 'Ratio / Percentage' || c.functionalRole === 'Unit Price / Rate',
    );

    const primaryMeasure =
      flowMeasures.find((c) => c.storageCode === 'M') ??
      flowMeasures[0] ??
      stockMeasures[0] ??
      rateMeasures[0] ??
      validCols.find((c) => c.isNumeric);

    const secondaryMeasure =
      flowMeasures.find((c) => c.index !== primaryMeasure?.index && c.storageCode === 'M') ??
      flowMeasures.find((c) => c.index !== primaryMeasure?.index) ??
      stockMeasures.find((c) => c.index !== primaryMeasure?.index) ??
      rateMeasures.find((c) => c.index !== primaryMeasure?.index);

    const timeCol = validCols.find((c) => c.functionalRole === 'Time Anchor');
    const dimCol =
      validCols.find((c) => c.functionalRole === 'Categorical Dimension') ??
      validCols.find((c) => c.functionalRole === 'Foreign / Hierarchy Key') ??
      timeCol ??
      validCols.find((c) => !c.isNumeric) ??
      validCols[0];

    const isPrimaryStock = Boolean(primaryMeasure?.isCumulativeOrStock);
    const isPrimaryRatio = Boolean(primaryMeasure?.requiresWeightedAggregation && !isPrimaryStock);
    const primaryMeasureCurrency: CurrencyDetected =
      primaryMeasure?.storageCode === 'M'
        ? primaryMeasure.currency !== 'NONE' && currencyOverride === 'AUTO'
          ? primaryMeasure.currency
          : currency
        : 'NONE';
    bridgeCurrency = primaryMeasureCurrency;
    horizonCurrency = primaryMeasureCurrency;
    paretoCurrency = primaryMeasureCurrency;
    const fmtMeasure = (val: number, col?: ColumnProfile, signed = false) => {
      const ratio = Boolean(col?.requiresWeightedAggregation && col?.storageCode === 'R');
      const colCurrency: CurrencyDetected =
        ratio || col?.storageCode !== 'M' ? 'NONE' : currency;
      return formatMetricValue(val, {
        currency: colCurrency,
        system: numberSystem,
        isRatio: ratio,
        signed,
      });
    };

    const sumCol = (col?: ColumnProfile): number => {
      if (!col || rows.length === 0) return 0;
      let total = 0;
      for (let r = 0; r < rows.length; r++) {
        total += getNum(rows, r, col);
      }
      return total;
    };

    // Compute exact measure aggregates respecting storage rules
    let primaryAgg = 0;
    let secondaryAgg = 0;

    if (primaryMeasure && rows.length > 0) {
      if (isPrimaryStock) {
        primaryAgg = getNum(rows, rows.length - 1, primaryMeasure);
      } else if (isPrimaryRatio) {
        primaryAgg = sumCol(primaryMeasure) / rows.length;
      } else {
        primaryAgg = sumCol(primaryMeasure);
      }
    }

    if (secondaryMeasure && rows.length > 0) {
      if (secondaryMeasure.isCumulativeOrStock) {
        secondaryAgg = getNum(rows, rows.length - 1, secondaryMeasure);
      } else if (secondaryMeasure.requiresWeightedAggregation) {
        secondaryAgg = sumCol(secondaryMeasure) / rows.length;
      } else {
        secondaryAgg = sumCol(secondaryMeasure);
      }
    }

    // Group by dimension for Pareto & variance bridge
    const dimTotals = new Map<string, { p: number; s: number; count: number }>();
    for (let r = 0; r < rows.length; r++) {
      const key = resolveBucketKey(dimTotals, getStr(rows, r, dimCol));
      const pv = getNum(rows, r, primaryMeasure);
      const sv = getNum(rows, r, secondaryMeasure);
      const rec = dimTotals.get(key) ?? { p: 0, s: 0, count: 0 };
      rec.p = isPrimaryStock ? pv : rec.p + pv;
      rec.s = secondaryMeasure?.isCumulativeOrStock ? sv : rec.s + sv;
      rec.count += 1;
      dimTotals.set(key, rec);
    }

    const sortedDims = Array.from(dimTotals.entries())
      .map(([entity, v]) => ({
        entity,
        pVal: isPrimaryRatio ? v.p / Math.max(1, v.count) : v.p,
        sVal: secondaryMeasure?.requiresWeightedAggregation ? v.s / Math.max(1, v.count) : v.s,
        count: v.count,
      }))
      .sort((a, b) => Math.abs(b.pVal) - Math.abs(a.pVal));

    const topDriver = sortedDims[0];
    const absSum = sortedDims.reduce((s, d) => s + Math.abs(d.pVal), 0) || 1;
    const topTwoShare =
      sortedDims.slice(0, 2).reduce((s, d) => s + Math.abs(d.pVal), 0) / absSum;

    headlineFinding = `${primaryProblem.atlasCode}: ${primaryMeasure?.name ?? 'Primary metric'} stands at ${fmtMeasure(primaryAgg, primaryMeasure)}, with top driver [${topDriver?.entity ?? 'Primary'}] accounting for ${fmt(topDriver ? Math.abs(topDriver.pVal) / absSum : 0, true)} of ledger magnitude.`;
    executiveSummary = `${primaryProblem.businessScenario} Deterministic profiling across ${rows.length.toLocaleString()} rows and ${profile.columnCount} columns enforced ${profile.guardrails.length} grain & aggregation guardrails (top-2 concentration: ${fmt(topTwoShare, true)}).`;

    const primaryRuleLabel = primaryMeasure
      ? AGGREGATION_RULE_LABELS[primaryMeasure.aggregationRule]
      : 'Row Count';

    kpis = [
      {
        id: 'primary_kpi',
        label: primaryMeasure ? `${primaryMeasure.name} (${primaryRuleLabel})` : 'Ledger Row Volume',
        formattedValue: primaryMeasure ? fmtMeasure(primaryAgg, primaryMeasure) : rows.length.toLocaleString(),
        rawValue: primaryAgg,
        unitHint: `${primaryMeasure?.storageCode ?? 'N'} · ${primaryMeasure?.numericBehavior ?? 'Count'}`,
        deltaLabel: isPrimaryStock ? 'Closing snapshot preserved' : `Across ${rows.length.toLocaleString()} records`,
        sentiment: primaryAgg >= 0 ? 'positive' : 'negative',
        formulaNote: primaryMeasure?.guardrailNote ?? 'Deterministic grain rollup',
      },
      {
        id: 'secondary_kpi',
        label: secondaryMeasure ? `${secondaryMeasure.name}` : 'Distinct Entities',
        formattedValue: secondaryMeasure
          ? fmtMeasure(secondaryAgg, secondaryMeasure)
          : (dimCol?.distinctCount ?? rows.length).toLocaleString(),
        rawValue: secondaryAgg,
        unitHint: secondaryMeasure ? `${secondaryMeasure.storageCode} · ${secondaryMeasure.sqlType}` : 'Dimension cardinality',
        deltaLabel: secondaryMeasure ? `Mean ${fmtMeasure(secondaryMeasure.mean, secondaryMeasure)}` : 'Grouped cleanly',
        sentiment: 'neutral',
        formulaNote: secondaryMeasure?.guardrailNote ?? 'Distinct entity count',
      },
      {
        id: 'top_concentration',
        label: 'Top-2 Concentration Share',
        formattedValue: fmt(topTwoShare, true),
        rawValue: topTwoShare,
        unitHint: `Lead: ${topDriver?.entity ?? 'N/A'}`,
        deltaLabel: topTwoShare > 0.6 ? 'High concentration exposure' : 'Diversified distribution',
        sentiment: topTwoShare > 0.65 ? 'warning' : 'positive',
        formulaNote: 'Top 2 dimension contributors / Total absolute volume',
      },
      {
        id: 'outliers_kpi',
        label: 'Distribution Skew & Outliers',
        formattedValue: `${primaryMeasure?.outlierCount ?? 0} outliers`,
        rawValue: primaryMeasure?.outlierCount ?? 0,
        unitHint: `Skewness ${(primaryMeasure?.skewness ?? 0).toFixed(2)}`,
        deltaLabel: `IQR ${fmtMeasure(primaryMeasure?.iqr ?? 0, primaryMeasure)}`,
        sentiment: (primaryMeasure?.outlierCount ?? 0) > 0 ? 'warning' : 'positive',
        formulaNote: '1.5 × IQR Tukey fence anomaly detection',
      },
    ];

    // Build deterministic contribution or multi-measure waterfall bridge
    // Keep same-unit additive flows only (never mix Q/N units into a monetary bridge) and exclude derived net/total columns
    const unitScopedFlows = primaryMeasure
      ? flowMeasures.filter((c) => c.storageCode === primaryMeasure.storageCode)
      : flowMeasures;
    const DEDUCTION_FLOW_RE =
      /(cost|cogs|fee|commission|discount|rebate|tax|churn|loss|dispute|blocked|outflow|refund|cancel|held|reserved|expense|payout|debit)/;
    const DERIVED_NET_RE =
      /(^|_)(net_cash|net_flow|net_cash_flow|net_profit|net_income|net_margin|gross_profit|gross_margin|ebitda|ebit|operating_profit|total_cost|total_expense|total_revenue|total_sales|net_amount|net_total|net_balance|grand_total|subtotal|variance|delta|diff)($|_)/;

    const candidateFlowSums = unitScopedFlows
      .filter((c) => !DERIVED_NET_RE.test(c.normalizedName))
      .map((col) => ({ col, sum: sumCol(col) }));

    // Also drop any column whose total algebraically equals A + B or A - B of earlier columns (prevents double-counting residuals)
    const componentFlows: { col: ColumnProfile; sum: number }[] = [];
    for (const item of candidateFlowSums) {
      let isDerivedCombination = false;
      for (let a = 0; a < componentFlows.length && !isDerivedCombination; a++) {
        for (let b = a + 1; b < componentFlows.length; b++) {
          const sa = componentFlows[a].sum;
          const sb = componentFlows[b].sum;
          const tol = Math.max(1e-3, Math.max(Math.abs(sa), Math.abs(sb)) * 1e-4);
          if (
            Math.abs(item.sum - (sa + sb)) <= tol ||
            Math.abs(item.sum - (sa - sb)) <= tol ||
            Math.abs(item.sum - (sb - sa)) <= tol
          ) {
            isDerivedCombination = true;
            break;
          }
        }
      }
      if (!isDerivedCombination) {
        componentFlows.push(item);
      }
    }

    const hasPairedInOut =
      componentFlows.length === 2 &&
      DEDUCTION_FLOW_RE.test(componentFlows[1].col.normalizedName) &&
      !DEDUCTION_FLOW_RE.test(componentFlows[0].col.normalizedName);

    if ((componentFlows.length >= 3 || hasPairedInOut) && !isPrimaryStock) {
      // Multi-column financial P&L / Cash / Yield bridge across non-derived same-unit flow columns
      const mCols = componentFlows.slice(0, 5);
      let running = 0;
      bridgeTitle = `${dataset.name} — Multi-Component Ledger Bridge`;
      bridgeSubtitle = `Additive flow decomposition across [${mCols.map((m) => m.col.name).join(' → ')}]`;
      bridgeSteps = mCols.map(({ col: mc, sum: colSum }, idx) => {
        // Heuristic sign: cost/fee/discount/churn/loss/outflow/blocked columns subtract when positive
        const isDeduction =
          idx > 0 && colSum > 0 && DEDUCTION_FLOW_RE.test(mc.normalizedName);
        const signedVal = isDeduction ? -colSum : colSum;
        running = idx === 0 ? colSum : running + signedVal;
        return {
          label: mc.name,
          value: idx === 0 ? colSum : signedVal,
          runningTotal: running,
          stepType: idx === 0 ? 'anchor' : signedVal >= 0 ? 'positive' : 'negative',
          detail: `${mc.storageCode} · ${AGGREGATION_RULE_LABELS[mc.aggregationRule]}`,
        };
      });
      bridgeSteps.push({
        label: 'Net Realized Balance',
        value: running,
        runningTotal: running,
        stepType: 'total',
        detail: 'Deterministic net flow residual',
      });
    } else {
      // Top-contributor segment bridge
      const topSteps = sortedDims.slice(0, 5);
      const otherSum = sortedDims.slice(5).reduce((s, x) => s + x.pVal, 0);
      let run = 0;
      bridgeTitle = `${primaryMeasure?.name ?? 'Value'} Contribution Bridge by ${dimCol?.name ?? 'Segment'}`;
      bridgeSubtitle = 'Cumulative build-up from dominant contributors to full ledger total';
      bridgeSteps = topSteps.map((st, idx) => {
        run += st.pVal;
        return {
          label: st.entity,
          value: st.pVal,
          runningTotal: run,
          stepType: idx === 0 ? 'anchor' : st.pVal >= 0 ? 'positive' : 'negative',
          detail: `${st.count} records`,
        };
      });
      if (sortedDims.length > 5) {
        run += otherSum;
        bridgeSteps.push({
          label: `Other (${sortedDims.length - 5})`,
          value: otherSum,
          runningTotal: run,
          stepType: otherSum >= 0 ? 'positive' : 'negative',
          detail: 'Long-tail entities',
        });
      }
      bridgeSteps.push({
        label: 'Total Ledger',
        value: run,
        runningTotal: run,
        stepType: 'total',
        detail: `${rows.length} rows`,
      });
    }

    // Horizon chart across time anchor (or ordered entities)
    const horizonAnchor = timeCol ?? dimCol;
    const hMap = new Map<string, { p: number; s: number; n: number }>();
    for (let r = 0; r < rows.length; r++) {
      const k = resolveBucketKey(hMap, getStr(rows, r, horizonAnchor));
      const pv = getNum(rows, r, primaryMeasure);
      const sv = getNum(rows, r, secondaryMeasure);
      const cur = hMap.get(k) ?? { p: 0, s: 0, n: 0 };
      cur.p = isPrimaryStock ? pv : cur.p + pv;
      cur.s = secondaryMeasure?.isCumulativeOrStock ? sv : cur.s + sv;
      cur.n += 1;
      hMap.set(k, cur);
    }
    const hEntries = Array.from(hMap.entries());
    if (timeCol) hEntries.sort((a, b) => a[0].localeCompare(b[0]));
    horizonTitle = `${primaryMeasure?.name ?? 'Primary'} vs ${secondaryMeasure?.name ?? 'Record Count'} Horizon`;
    horizonSubtitle = `Grouped along ${horizonAnchor?.name ?? 'sequence'} respecting ${primaryRuleLabel} rule`;
    horizonPrimaryLabel = primaryMeasure?.name ?? 'Primary';
    horizonSecondaryLabel = secondaryMeasure?.name ?? 'Row Count';
    horizonSeries = capHorizonSeries(
      hEntries.map(([xLabel, v]) => ({
        xLabel,
        primary: isPrimaryRatio ? v.p / Math.max(1, v.n) : v.p,
        secondary: secondaryMeasure
          ? secondaryMeasure.requiresWeightedAggregation
            ? v.s / Math.max(1, v.n)
            : v.s
          : v.n,
      })),
      Boolean(timeCol),
    );

    // Pareto items
    let cum = 0;
    paretoTitle = `Pareto Concentration across ${dimCol?.name ?? 'Entities'}`;
    paretoSubtitle = `Cumulative share curve & secondary comparison (${secondaryMeasure?.name ?? 'Record Count'})`;
    paretoPrimaryLabel = primaryMeasure?.name ?? 'Primary Value';
    paretoSecondaryLabel = secondaryMeasure?.name ?? 'Count';
    paretoItems = capParetoItems(
      sortedDims.map((d) => {
        const sh = (Math.abs(d.pVal) / absSum) * 100;
        cum += sh;
        return {
          entity: d.entity,
          primaryValue: d.pVal,
          secondaryValue: secondaryMeasure ? d.sVal : d.count,
          sharePct: sh,
          cumulativeSharePct: cum,
          flagLabel: `${d.count} rows`,
        };
      }),
    );

    hypotheses = [
      {
        hypothesis: `Top-2 ${dimCol?.name ?? 'segments'} dominate total ${primaryMeasure?.name ?? 'ledger'} exposure`,
        evidenceMetric: fmt(topTwoShare, true),
        verdict: topTwoShare >= 0.55 ? 'Confirmed Driver' : 'Secondary Factor',
        explanation: `Top contributor [${topDriver?.entity ?? 'Lead'}] alone drives ${fmt(topDriver ? Math.abs(topDriver.pVal) / absSum : 0, true)} of total volume.`,
      },
      {
        hypothesis: `Tail outliers skew unweighted averages relative to the median`,
        evidenceMetric: `${primaryMeasure?.outlierCount ?? 0} Tukey outliers (skew ${(primaryMeasure?.skewness ?? 0).toFixed(2)})`,
        verdict: Math.abs(primaryMeasure?.skewness ?? 0) > 0.85 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: `Mean is ${fmtMeasure(primaryMeasure?.mean ?? 0, primaryMeasure)} vs Median ${fmtMeasure(primaryMeasure?.median ?? 0, primaryMeasure)}.`,
      },
      {
        hypothesis: `Non-additive stock or rate columns require snapshot/weighted protection`,
        evidenceMetric: `${profile.stockColumns.length} stock · ${profile.ratioColumns.length} rate cols`,
        verdict: profile.stockColumns.length + profile.ratioColumns.length > 0 ? 'Confirmed Driver' : 'Ruled Out',
        explanation: primaryProblem.antiSlopGrainRule,
      },
    ];

    recommendedActions = [
      `Focus operational review on [${topDriver?.entity ?? 'Top Segment'}] and #2 [${sortedDims[1]?.entity ?? 'Runner-up'}] representing ${fmt(topTwoShare, true)} of impact.`,
      `Inspect the ${primaryMeasure?.outlierCount ?? 0} flagged IQR outlier rows in the Live Ledger tab before finalizing budgets.`,
      `Enforce ${primaryProblem.atlasCode} grain rules (${primaryRuleLabel}) across downstream BI pipelines.`,
    ];

    const dimSql = dimCol ? sqlId(dimCol, 'segment') : "'All'";
    const primaryAggSql = primaryMeasure
      ? isPrimaryStock
        ? `MAX(${sqlId(primaryMeasure, 'balance')})`
        : isPrimaryRatio
          ? `AVG(${sqlId(primaryMeasure, 'rate')})`
          : `SUM(${sqlId(primaryMeasure, 'amount')})`
      : 'COUNT(*)';
    const secondaryAggSql = secondaryMeasure
      ? `,\n  ${secondaryMeasure.isCumulativeOrStock ? `MAX(${sqlId(secondaryMeasure, 'secondary')})` : secondaryMeasure.requiresWeightedAggregation ? `AVG(${sqlId(secondaryMeasure, 'secondary')})` : `SUM(${sqlId(secondaryMeasure, 'secondary')})`} AS secondary_metric`
      : '';
    verificationSql = `-- Reproducible Deterministic Ledger Rollup (${primaryProblem.atlasCode})
SELECT
  ${dimSql} AS dimension_key,
  COUNT(*) AS row_count,
  ${primaryAggSql} AS primary_metric${secondaryAggSql}
FROM uploaded_dataset
GROUP BY 1
ORDER BY ABS(primary_metric) DESC;`;
  }

  // Construct 3D Spatial Topology deterministically from the 2 best orthogonal axes + primary metric!
  const spatial3D = build3DSpatialSpec(
    rows,
    profile,
    currency,
    numberSystem,
    dataset.numericColumnsCache,
    filteredRowIndices,
  );

  // Compute deterministic layoutArchetype from structural + statistical topology hash
  // so tweaking dataset values or columns genuinely shifts visual architecture!
  const analysisFingerprint = `${profile.structuralHash}-${fnv1aHex(
    `${primaryProblem.problemCode}:${headlineFinding}:${bridgeSteps.map((b) => b.value.toFixed(1)).join(',')}`,
  )}`;

  const archetypes: LayoutArchetype[] = [
    'bridge-led-executive',
    'horizon-stress-workbench',
    'concentration-audit-grid',
    'spatial-topology-first',
  ];
  const dispersedHash = parseInt(fnv1aHex(analysisFingerprint).slice(0, 6), 16);
  const layoutArchetype: LayoutArchetype = archetypes[dispersedHash % 4];

  return {
    fingerprintHash: analysisFingerprint,
    layoutArchetype,
    primaryProblem,
    secondaryProblems,
    headlineFinding,
    executiveSummary,
    kpis,
    bridgeTitle,
    bridgeSubtitle,
    bridgeCurrency,
    bridgeSteps,
    horizonTitle,
    horizonSubtitle,
    horizonPrimaryLabel,
    horizonSecondaryLabel,
    horizonThresholdLabel,
    horizonCurrency,
    horizonSeries,
    paretoTitle,
    paretoSubtitle,
    paretoPrimaryLabel,
    paretoSecondaryLabel,
    paretoCurrency,
    paretoItems,
    spatial3D,
    hypotheses,
    recommendedActions,
    verificationSql,
    availableSlicers,
  };
}

function spareOricitVal(v: number): number {
  return v;
}

function build3DSpatialSpec(
  rows: string[][],
  profile: DatasetProfile,
  currency: CurrencyDetected,
  system: NumberFormatSystem,
  numericCache?: Map<number, Float64Array>,
  origIndices?: number[] | null,
): Spatial3DSpec {
  const validCols = profile.columns.filter((c) => c.validCount > 0);
  if (validCols.length === 0 || rows.length === 0) {
    return {
      mode: 'terrain-bars',
      title: '3D Multivariate Ledger Topology',
      subtitle: 'Interactive Three.js spatial matrix — upload non-empty tabular records to plot',
      xAxisLabel: 'Dimension X',
      yAxisLabel: 'Magnitude',
      zAxisLabel: 'Dimension Z',
      xCategories: [],
      zCategories: [],
      points: [],
    };
  }

  const getNum = (_r: string[][], rowIdx: number, col?: ColumnProfile) =>
    readNum(rows, rowIdx, col, numericCache, origIndices);

  const primaryDimCandidates = validCols.filter(
    (c) =>
      (c.functionalRole === 'Categorical Dimension' ||
        c.functionalRole === 'Time Anchor' ||
        c.functionalRole === 'Foreign / Hierarchy Key') &&
      c.distinctCount >= 2,
  );
  const secondaryDimCandidates = validCols.filter(
    (c) =>
      c.functionalRole === 'Primary / Entity Key' && c.distinctCount >= 2,
  );
  const dimCandidates = [...primaryDimCandidates, ...secondaryDimCandidates];

  const xCol =
    dimCandidates[0] ??
    validCols.find((c) => !c.isNumeric) ??
    validCols[0];

  const numCols = validCols.filter((c) => c.isNumeric && c.storageCode !== 'B');
  const yCol =
    numCols.find((c) => c.functionalRole === 'Additive Flow Measure' && c.storageCode === 'M' && c.index !== xCol?.index) ??
    numCols.find((c) => c.storageCode === 'M' && !c.isCumulativeOrStock && c.index !== xCol?.index) ??
    numCols.find((c) => c.index !== xCol?.index) ??
    numCols[0] ??
    validCols.find((c) => c.isNumeric);

  const zCol =
    dimCandidates.find((c) => c.index !== xCol?.index && c.index !== yCol?.index && c.distinctCount <= 12) ??
    dimCandidates.find((c) => c.index !== xCol?.index && c.index !== yCol?.index) ??
    dimCandidates.find((c) => c.index !== xCol?.index && c.distinctCount <= 12) ??
    dimCandidates.find((c) => c.index !== xCol?.index) ??
    validCols.find((c) => c.index !== xCol?.index && c.index !== yCol?.index && c.distinctCount >= 2) ??
    xCol;

  const secCol =
    numCols.find((c) => c.index !== yCol?.index && c.index !== xCol?.index) ??
    numCols.find((c) => c.index !== yCol?.index) ??
    yCol;

  const hasDistinctZ = Boolean(zCol && zCol.index !== xCol?.index);
  const xSet = new Set<string>();
  const zSet = new Set<string>();
  for (let r = 0; r < rows.length; r++) {
    if (xSet.size < 7) xSet.add(getStr(rows, r, xCol));
    if (hasDistinctZ && zSet.size < 6) zSet.add(getStr(rows, r, zCol));
    if (xSet.size >= 7 && (!hasDistinctZ || zSet.size >= 6)) break;
  }
  const xValues = Array.from(xSet);
  const zValues = hasDistinctZ
    ? Array.from(zSet)
    : ['Primary Measure', secCol?.name ?? 'Secondary'];

  const xAllow = new Set(xValues);
  const zAllow = new Set(zValues);
  const yCurrency: CurrencyDetected = yCol?.storageCode === 'M' ? currency : 'NONE';
  const secCurrency: CurrencyDetected = secCol?.storageCode === 'M' ? currency : 'NONE';

  const points: Spatial3DPPoint[] = [];

  if (hasDistinctZ) {
    const cellMap = new Map<string, { y: number; s: number; n: number }>();
    for (let r = 0; r < rows.length; r++) {
      const xv = getStr(rows, r, xCol);
      if (!xAllow.has(xv)) continue;
      const zv = getStr(rows, r, zCol);
      if (!zAllow.has(zv)) continue;
      const key = `${xv}\u001F${zv}`;
      const yv = getNum(rows, r, yCol);
      const sv = getNum(rows, r, secCol);
      const cur = cellMap.get(key) ?? { y: 0, s: 0, n: 0 };
      cur.y = yCol?.isCumulativeOrStock ? yv : cur.y + yv;
      cur.s = secCol?.isCumulativeOrStock ? sv : cur.s + sv;
      cur.n += 1;
      cellMap.set(key, cur);
    }

    const allY = Array.from(cellMap.values()).map((v) =>
      yCol?.requiresWeightedAggregation ? v.y / Math.max(1, v.n) : v.y,
    );
    const medianY =
      allY.length > 0
        ? allY.slice().sort((a, b) => a - b)[Math.floor(allY.length / 2)]
        : 0;

    xValues.forEach((xLabel, xi) => {
      zValues.forEach((zLabel, zi) => {
        const cell = cellMap.get(`${xLabel}\u001F${zLabel}`);
        const rawY = cell
          ? yCol?.requiresWeightedAggregation
            ? cell.y / Math.max(1, cell.n)
            : cell.y
          : 0;
        const rawS = cell
          ? secCol?.requiresWeightedAggregation
            ? cell.s / Math.max(1, cell.n)
            : cell.s
          : 0;

        const tone: Spatial3DPPoint['colorTone'] =
          rawY < 0
            ? 'negative'
            : rawY === 0
              ? 'neutral'
              : rawY >= medianY * 1.25
                ? 'positive'
                : rawY <= medianY * 0.65
                  ? 'warning'
                  : 'accent';

        points.push({
          id: `${xi}-${zi}`,
          xLabel,
          zLabel,
          xIndex: xi,
          zIndex: zi,
          yValue: rawY,
          secondaryValue: rawS,
          colorTone: tone,
          tooltipTitle: `${xLabel} × ${zLabel}`,
          tooltipMetric: `${yCol?.name ?? 'Value'}: ${formatMetricValue(rawY, {
            currency: yCurrency,
            system,
            isRatio: Boolean(yCol?.requiresWeightedAggregation && yCol.storageCode === 'R'),
          })} (${cell?.n ?? 0} rows)`,
        });
      });
    });
  } else {
    // Single-dimension dual-tower comparison
    xValues.forEach((xLabel, xi) => {
      let ySum = 0;
      let sSum = 0;
      let n = 0;
      for (let r = 0; r < rows.length; r++) {
        if (getStr(rows, r, xCol) !== xLabel) continue;
        ySum += getNum(rows, r, yCol);
        sSum += getNum(rows, r, secCol);
        n++;
      }
      points.push({
        id: `${xi}-0`,
        xLabel,
        zLabel: yCol?.name ?? 'Primary',
        xIndex: xi,
        zIndex: 0,
        yValue: ySum,
        secondaryValue: n,
        colorTone: ySum >= 0 ? 'accent' : 'negative',
        tooltipTitle: `${xLabel} · ${yCol?.name ?? 'Primary'}`,
        tooltipMetric: formatMetricValue(ySum, { currency: yCurrency, system }),
      });
      points.push({
        id: `${xi}-1`,
        xLabel,
        zLabel: secCol?.name ?? 'Secondary',
        xIndex: xi,
        zIndex: 1,
        yValue: sSum,
        secondaryValue: n,
        colorTone: sSum >= 0 ? 'positive' : 'warning',
        tooltipTitle: `${xLabel} · ${secCol?.name ?? 'Secondary'}`,
        tooltipMetric: formatMetricValue(sSum, { currency: secCurrency, system }),
      });
    });
  }

  return {
    mode: profile.timeColumns.length > 0 ? 'cohort-towers' : 'terrain-bars',
    title: hasDistinctZ
      ? `3D Multivariate Ledger Topology (${xCol?.name ?? 'X'} × ${zCol?.name ?? 'Z'} → ${yCol?.name ?? 'Elevation'})`
      : `3D Multivariate Ledger Topology (${xCol?.name ?? 'X'} × Metric Comparison → ${yCol?.name ?? 'Elevation'})`,
    subtitle: 'Interactive Three.js spatial matrix — drag to orbit, scroll to zoom, hover columns to inspect exact grain metrics',
    xAxisLabel: xCol?.name ?? 'Dimension X',
    yAxisLabel: yCol?.name ?? 'Magnitude',
    zAxisLabel: hasDistinctZ ? (zCol?.name ?? 'Dimension Z') : 'Metric Comparison',
    xCategories: xValues,
    zCategories: zValues,
    points,
  };
}
