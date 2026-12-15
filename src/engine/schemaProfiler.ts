/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Deterministic Columnar Schema & Distribution Profiler
 *
 * Classifies every column of any ingested dataset into the 9 canonical
 * ColumnFolio storage codes (`K`, `S`, `D`, `T`, `N`, `M`, `Q`, `R`, `B`),
 * functional roles, and exact statistical distribution behaviors using the
 * WebAssembly columnar Welford kernel — 100% rule-based and browser-local.
 */

import {
  isIsoDateOnly,
  isIsoTimestamp,
  isNullLike,
  isPeriodMonth,
  parseFinancialNumber,
} from './csvParser';
import {
  CategoryFrequency,
  ColumnProfile,
  CurrencyDetected,
  DatasetProfile,
  FunctionalRole,
  HistogramBin,
  NumericBehavior,
  ParsedDataset,
  StorageCode,
} from './types';
import { getColumnarWasmEngine } from './wasmKernel';

function normalizeHeader(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const MAX_EXACT_CARDINALITY = 200_000;
const HLL_REGISTERS = 2048;

function hllAdd(regs: Uint8Array, val: string): void {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < val.length; i++) {
    const ch = val.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const idx = (h1 >>> 0) >>> 21; // 11 bits -> 0..2047
  const w = ((h1 << 11) | ((h2 >>> 0) >>> 21)) >>> 0;
  const rho = w === 0 ? 32 : Math.clz32(w) + 1;
  if (rho > regs[idx]) {
    regs[idx] = rho;
  }
}

function hllEstimate(regs: Uint8Array): number {
  const m = HLL_REGISTERS;
  const alphaM2 = (0.7213 / (1 + 1.079 / m)) * m * m;
  let sum = 0;
  let zeros = 0;
  for (let i = 0; i < m; i++) {
    const r = regs[i];
    if (r === 0) zeros++;
    sum += 2 ** -r;
  }
  let est = alphaM2 / sum;
  if (est <= 2.5 * m && zeros > 0) {
    est = m * Math.log(m / zeros);
  }
  return Math.round(est);
}

function extractTopCategories(
  freqMap: Map<string, number>,
  validCount: number,
  limit = 6,
): CategoryFrequency[] {
  const top: [string, number][] = [];
  for (const [val, count] of freqMap.entries()) {
    if (
      top.length < limit ||
      count > top[top.length - 1][1] ||
      (count === top[top.length - 1][1] && val.localeCompare(top[top.length - 1][0]) < 0)
    ) {
      top.push([val, count]);
      top.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (top.length > limit) top.pop();
    }
  }
  return top.map(([value, count]) => ({
    value,
    count,
    share: validCount > 0 ? count / validCount : 0,
  }));
}

/**
 * Deterministic FNV-1a 32-bit hex hash used to compute structural fingerprints
 * so identical datasets yield identical dashboard specs and tweaked datasets
 * deterministically produce unique layout & visual compositions.
 */
export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function quantileSorted(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (base + 1 < n) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function buildHistogram(values: Float64Array, min: number, max: number, binCount = 10): HistogramBin[] {
  if (values.length === 0) return [];
  if (Math.abs(max - min) < 1e-12) {
    return [
      {
        start: min,
        end: max,
        count: values.length,
        label: `${Number(min.toFixed(2))}`,
      },
    ];
  }

  const actualBins = Math.min(binCount, Math.max(4, Math.ceil(Math.sqrt(values.length))));
  const step = (max - min) / actualBins;
  const counts = new Array<number>(actualBins).fill(0);

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v)) continue;
    let idx = Math.floor((v - min) / step);
    if (idx >= actualBins) idx = actualBins - 1;
    if (idx < 0) idx = 0;
    counts[idx]++;
  }

  return counts.map((count, i) => {
    const start = min + i * step;
    const end = i === actualBins - 1 ? max : min + (i + 1) * step;
    return {
      start,
      end,
      count,
      label: `${Number(start.toFixed(1))}–${Number(end.toFixed(1))}`,
    };
  });
}

function sqlTypeForCode(code: StorageCode): string {
  switch (code) {
    case 'K':
      return 'VARCHAR(128)';
    case 'S':
      return 'VARCHAR(512)';
    case 'D':
      return 'DATE';
    case 'T':
      return 'TIMESTAMP';
    case 'N':
      return 'INTEGER';
    case 'M':
      return 'DECIMAL(20,2)';
    case 'Q':
      return 'DECIMAL(20,6)';
    case 'R':
      return 'DECIMAL(22,10)';
    case 'B':
      return 'INTEGER (0/1)';
  }
}

export function profileDataset(dataset: ParsedDataset): DatasetProfile {
  const t0 = performance.now();
  const wasmEngine = getColumnarWasmEngine();
  const rowCount = dataset.rows.length;
  const colCount = dataset.headers.length;
  const columns: ColumnProfile[] = [];
  const currencyVotes: Record<CurrencyDetected, number> = {
    INR: 0,
    USD: 0,
    EUR: 0,
    GBP: 0,
    NONE: 0,
  };

  let totalValidCells = 0;

  for (let c = 0; c < colCount; c++) {
    const name = dataset.headers[c];
    const norm = normalizeHeader(name);

    let nullCount = 0;
    let validCount = 0;
    let numericValidCount = 0;
    let dateCount = 0;
    let periodCount = 0;
    let timestampCount = 0;
    let booleanWordCount = 0;
    let leadingZeroCount = 0;
    let percentTokenCount = 0;
    let bpsTokenCount = 0;
    let integerTokenCount = 0;
    let zeroCount = 0;

    const colCurrencyVotes: Record<CurrencyDetected, number> = {
      INR: 0,
      USD: 0,
      EUR: 0,
      GBP: 0,
      NONE: 0,
    };

    const freqMap = new Map<string, number>();
    let hllRegs: Uint8Array | null = null;
    const sampleValues: string[] = [];
    let numericBuffer: Float64Array | null = null;

    for (let r = 0; r < rowCount; r++) {
      const raw = dataset.rows[r][c] ?? '';
      if (isNullLike(raw)) {
        nullCount++;
        if (numericBuffer) numericBuffer[r] = Number.NaN;
        continue;
      }

      validCount++;
      totalValidCells++;
      const trimmed = raw.trim();
      if (sampleValues.length < 5 && !sampleValues.includes(trimmed)) {
        sampleValues.push(trimmed);
      }

      const existingFreq = freqMap.get(trimmed);
      if (existingFreq !== undefined) {
        freqMap.set(trimmed, existingFreq + 1);
      } else if (freqMap.size < MAX_EXACT_CARDINALITY) {
        freqMap.set(trimmed, 1);
      } else {
        if (!hllRegs) {
          hllRegs = new Uint8Array(HLL_REGISTERS);
          for (const existingKey of freqMap.keys()) {
            hllAdd(hllRegs, existingKey);
          }
        }
        hllAdd(hllRegs, trimmed);
      }

      if (isIsoTimestamp(trimmed)) {
        timestampCount++;
        if (numericBuffer) numericBuffer[r] = Number.NaN;
        continue;
      }
      if (isIsoDateOnly(trimmed)) {
        dateCount++;
        if (numericBuffer) numericBuffer[r] = Number.NaN;
        continue;
      }
      if (isPeriodMonth(trimmed)) {
        periodCount++;
        if (numericBuffer) numericBuffer[r] = Number.NaN;
        continue;
      }

      const lower = trimmed.toLowerCase();
      if (lower === 'true' || lower === 'false' || lower === 'yes' || lower === 'no') {
        booleanWordCount++;
        numericValidCount++;
        integerTokenCount++;
        const bv = lower === 'true' || lower === 'yes' ? 1 : 0;
        if (bv === 0) zeroCount++;
        if (!numericBuffer) {
          numericBuffer = new Float64Array(rowCount);
          if (r > 0) numericBuffer.fill(Number.NaN, 0, r);
        }
        numericBuffer[r] = bv;
        continue;
      }

      const parsedNum = parseFinancialNumber(trimmed);
      if (parsedNum !== null) {
        numericValidCount++;
        if (parsedNum.hasLeadingZero) leadingZeroCount++;
        if (parsedNum.isPercentage) percentTokenCount++;
        if (parsedNum.isBasisPoints) bpsTokenCount++;
        if (parsedNum.currency !== 'NONE') {
          colCurrencyVotes[parsedNum.currency]++;
          currencyVotes[parsedNum.currency]++;
        }
        const v = parsedNum.isPercentage ? parsedNum.value / 100 : parsedNum.value;
        if (Math.abs(v - Math.trunc(v)) < 1e-9) {
          integerTokenCount++;
        }
        if (Math.abs(v) < 1e-12) {
          zeroCount++;
        }
        if (!numericBuffer) {
          numericBuffer = new Float64Array(rowCount);
          if (r > 0) numericBuffer.fill(Number.NaN, 0, r);
        }
        numericBuffer[r] = v;
      } else if (numericBuffer) {
        numericBuffer[r] = Number.NaN;
      }
    }

    // Header currency hints (_inr, _usd, _eur)
    if (/(^|_)inr($|_)|rupee|paise|lakh|crore/.test(norm)) {
      colCurrencyVotes.INR += Math.max(1, validCount);
      currencyVotes.INR += Math.max(1, validCount);
    } else if (/(^|_)usd($|_)|dollar/.test(norm)) {
      colCurrencyVotes.USD += Math.max(1, validCount);
      currencyVotes.USD += Math.max(1, validCount);
    } else if (/(^|_)eur($|_)|euro/.test(norm)) {
      colCurrencyVotes.EUR += Math.max(1, validCount);
      currencyVotes.EUR += Math.max(1, validCount);
    }

    let colCurrency: CurrencyDetected = 'NONE';
    let bestCurrCount = 0;
    for (const curr of ['INR', 'USD', 'EUR', 'GBP'] as CurrencyDetected[]) {
      if (colCurrencyVotes[curr] > bestCurrCount) {
        bestCurrCount = colCurrencyVotes[curr];
        colCurrency = curr;
      }
    }

    const distinctCount = hllRegs
      ? Math.max(freqMap.size, hllEstimate(hllRegs))
      : freqMap.size;
    const uniquenessRatio = validCount > 0 ? Math.min(1, distinctCount / validCount) : 0;

    // Top categories (O(N) scan without sorting >200k entries)
    const topCategories = extractTopCategories(freqMap, validCount, 6);

    // Determine if column is genuinely numeric vs key/date/category
    const isMostlyTimestamp = validCount > 0 && timestampCount / validCount >= 0.85;
    const isMostlyDate = validCount > 0 && dateCount / validCount >= 0.85;
    const isMostlyTemporal = validCount > 0 && (timestampCount + dateCount) / validCount >= 0.85;
    const isMostlyPeriod = validCount > 0 && periodCount / validCount >= 0.85;
    const isMostlyNumeric = validCount > 0 && numericValidCount / validCount >= 0.85;

    const keyNameMatch =
      /(^|_)(id|key|ref|code|sku|po_line|invoice_no|doc_no|voucher|gstin|pan|account_no|batch_id|slot_id|deal_id|loan_id|order_id|party_id|item_id|project_id|lot_id)($|_)/.test(
        norm,
      ) || norm === 'id';

    const isLeadingZeroIdentifier = leadingZeroCount > 0 && leadingZeroCount / Math.max(1, numericValidCount) >= 0.15;

    let storageCode: StorageCode = 'S';
    let functionalRole: FunctionalRole = 'Categorical Dimension';
    let numericBehavior: NumericBehavior = 'Not Numeric';

    let sum = 0;
    let mean = 0;
    let stdDev = 0;
    let min = 0;
    let p10 = 0;
    let p25 = 0;
    let median = 0;
    let p75 = 0;
    let p90 = 0;
    let max = 0;
    let iqr = 0;
    let skewness = 0;
    let outlierCount = 0;
    let negativeCount = 0;
    let monotonicRatio = 0;
    let histogram: HistogramBin[] = [];
    let isNumeric = false;

    if (isMostlyTimestamp) {
      storageCode = 'T';
      functionalRole = 'Time Anchor';
    } else if (isMostlyDate) {
      storageCode = 'D';
      functionalRole = 'Time Anchor';
    } else if (isMostlyTemporal) {
      storageCode = timestampCount > 0 ? 'T' : 'D';
      functionalRole = 'Time Anchor';
    } else if (isMostlyPeriod) {
      storageCode = 'S';
      functionalRole = 'Time Anchor';
    } else if ((keyNameMatch && (!isMostlyNumeric || uniquenessRatio >= 0.5 || leadingZeroCount > 0)) || isLeadingZeroIdentifier) {
      storageCode = 'K';
      functionalRole = uniquenessRatio >= 0.98 ? 'Primary / Entity Key' : 'Foreign / Hierarchy Key';
    } else if (isMostlyNumeric && numericBuffer) {
      dataset.numericColumnsCache.set(c, numericBuffer);

      const wasmStats = wasmEngine.profileFloat64Column(numericBuffer);
      sum = wasmStats.sum;
      mean = wasmStats.mean;
      stdDev = wasmStats.stdDev;
      min = wasmStats.min;
      max = wasmStats.max;
      negativeCount = wasmStats.negativeCount;
      monotonicRatio =
        wasmStats.count > 1 ? wasmStats.nonDecreasingSteps / (wasmStats.count - 1) : 0;

      const sorted = new Float64Array(wasmStats.count);
      if (wasmStats.count === rowCount) {
        sorted.set(numericBuffer);
      } else {
        let ptr = 0;
        for (let r = 0; r < rowCount; r++) {
          const v = numericBuffer[r];
          if (Number.isFinite(v)) {
            sorted[ptr++] = v;
          }
        }
      }
      sorted.sort();
      p10 = quantileSorted(sorted, 0.1);
      p25 = quantileSorted(sorted, 0.25);
      median = quantileSorted(sorted, 0.5);
      p75 = quantileSorted(sorted, 0.75);
      p90 = quantileSorted(sorted, 0.9);
      iqr = p75 - p25;

      const lowFence = p25 - 1.5 * iqr;
      const highFence = p75 + 1.5 * iqr;
      let m3 = 0;
      for (let i = 0; i < sorted.length; i++) {
        const v = sorted[i];
        if (iqr > 0 && (v < lowFence || v > highFence)) {
          outlierCount++;
        }
        if (stdDev > 1e-12) {
          const z = (v - mean) / stdDev;
          m3 += z * z * z;
        }
      }
      skewness = sorted.length > 2 && stdDev > 1e-12 ? m3 / sorted.length : 0;

      const allIntegers = integerTokenCount === numericValidCount;
      const isBinary01 =
        booleanWordCount > 0 ||
        (allIntegers && min >= 0 && max <= 1 && distinctCount <= 2 &&
          (/(^|_)(flag|is|has|verified|matched|avoidable|observed|complete|covered|active|approved|disputed_flag|late|otif)($|_)/.test(norm) ||
            distinctCount === 2));

      if (isBinary01 && !/(qty|count|units|orders|days|age)/.test(norm)) {
        storageCode = 'B';
        functionalRole = 'Binary Control Flag';
        numericBehavior = 'Binary Indicator (0/1)';
        isNumeric = true;
      } else {
        isNumeric = true;
        histogram = buildHistogram(sorted, min, max, 10);

        const isRatioName =
          /(^|_)(rate|pct|percent|ratio|share|margin_pct|yield|allocation|factor|year_part|discount_pct|commission_pct|occupancy|churn_rate|conversion|dscr|otif_rate)($|_)/.test(
            norm,
          );
        const isIndexName = /(^|_)(index|cpi|wpi|benchmark_idx)($|_)/.test(norm);
        const isUnitRateName =
          /(^|_)(unit_price|unit_cost|po_rate|inv_rate|std_rate|actual_rate|price|adr|revpar|tariff|hourly_rate|fx_rate|paid_rate|ref_rate|budget_rate)($|_)/.test(
            norm,
          );
        const isStockSnapshotName =
          /(^|_)(closing|opening|balance|on_hand|stock_level|ending|book_stock|counted|held|reserved|buffer|floor|floor_inr|blocked_inr|principal_out|arr_ending|mrr_closing|mrr_opening|cumulative|running)($|_)/.test(
            norm,
          ) || /(opening|closing|ending)_(qty|stock|cash|balance|mrr|arr|inr)/.test(norm);
        const isExplicitFlowName =
          !isStockSnapshotName &&
          /(^|_)(received|issued|inflow|outflow|purchased|sold|sales|revenue|spend|expense|cost|cogs|debit|credit|delta|change|qty|quantity|units|amount|metric|value|score|count)($|_)/.test(
            norm,
          );
        const isMoneyName =
          colCurrency !== 'NONE' ||
          /(^|_)(inr|usd|eur|amount|revenue|sales|gross|net|cost|cogs|fee|price|tax|gst|cash|profit|margin|mrr|arr|spend|budget|disputed|applied|rebate|freight|support_cost|capex|npv|savings|outlay|ar|ap|receivable|payable|payout|refund|capture|reserve|bill|turnover|salary|overtime_pay)($|_)/.test(
            norm,
          );
        const isIntegerMeasureName =
          /(^|_)(count|days|dpd|max_dpd|delay_days|age|age_month|min|minutes|gross_min|wait_min|repair_min|lost_min|setup_min|orders|deals|leads|customers|accounts|rooms|nights|parcels|headcount|staff_cap)($|_)/.test(
            norm,
          );

        const isStrictlyMonotonic =
          sorted.length >= 8 &&
          monotonicRatio >= 0.985 &&
          max > min &&
          isMoneyName &&
          !isExplicitFlowName &&
          !isRatioName &&
          !isUnitRateName;

        if (isIndexName && min >= 15 && max <= 1000) {
          storageCode = 'R';
          functionalRole = 'Ratio / Percentage';
          numericBehavior = 'Index Level (Base ~ 100)';
        } else if (
          percentTokenCount > 0 ||
          bpsTokenCount > 0 ||
          (isRatioName && !isUnitRateName && min >= -5 && max <= 100)
        ) {
          storageCode = 'R';
          functionalRole = 'Ratio / Percentage';
          numericBehavior = 'Percentage / Basis Points / Ratio';
        } else if (isUnitRateName) {
          storageCode = isMoneyName || !norm.includes('fx') ? 'M' : 'R';
          functionalRole = 'Unit Price / Rate';
          numericBehavior = 'Unit Price / Cost Rate';
        } else if (isMoneyName) {
          storageCode = 'M';
          if (isStockSnapshotName || isStrictlyMonotonic) {
            functionalRole = 'Non-Additive Stock Balance';
            numericBehavior = 'Cumulative / Snapshot Balance';
          } else if (negativeCount > 0) {
            functionalRole = 'Additive Flow Measure';
            numericBehavior = 'Signed Cash / Variance Flow';
          } else {
            functionalRole = 'Additive Flow Measure';
            numericBehavior = 'Positive Additive Flow';
          }
        } else if (allIntegers && isIntegerMeasureName) {
          storageCode = 'N';
          if (isStockSnapshotName) {
            functionalRole = 'Non-Additive Stock Balance';
            numericBehavior = 'Cumulative / Snapshot Balance';
          } else {
            functionalRole = 'Additive Flow Measure';
            numericBehavior = 'Discrete Integer Count';
          }
        } else {
          storageCode = allIntegers && max - min < 5000 && !norm.includes('qty') && !norm.includes('kwh') && !norm.includes('hour') ? 'N' : 'Q';
          if (isStockSnapshotName) {
            functionalRole = 'Non-Additive Stock Balance';
            numericBehavior = 'Cumulative / Snapshot Balance';
          } else if (negativeCount > 0) {
            functionalRole = 'Additive Flow Measure';
            numericBehavior = 'Signed Cash / Variance Flow';
          } else if (allIntegers) {
            functionalRole = 'Additive Flow Measure';
            numericBehavior = 'Discrete Integer Count';
          } else {
            functionalRole = 'Additive Flow Measure';
            numericBehavior = 'Continuous Measured Quantity';
          }
        }
      }
    } else {
      // Pure string / nominal / ordinal category
      if (uniquenessRatio >= 0.95 && rowCount >= 8 && (keyNameMatch || /^[A-Z0-9_-]{4,24}$/i.test(sampleValues[0] ?? ''))) {
        storageCode = 'K';
        functionalRole = 'Primary / Entity Key';
      } else if (/(^|_)(period|month|quarter|fiscal_year|week|cohort_month|vintage)($|_)/.test(norm)) {
        storageCode = 'S';
        functionalRole = 'Time Anchor';
      } else if (keyNameMatch) {
        storageCode = 'K';
        functionalRole = 'Foreign / Hierarchy Key';
      } else {
        storageCode = 'S';
        functionalRole = 'Categorical Dimension';
      }
    }

    const isAgeOrDpd = /(^|_)(dpd|max_dpd|days_overdue|overdue_days|age|age_month|age_days)($|_)/.test(
      norm,
    );
    const isCumulativeOrStock =
      functionalRole === 'Non-Additive Stock Balance' ||
      numericBehavior === 'Cumulative / Snapshot Balance';
    const requiresWeightedAggregation =
      functionalRole === 'Ratio / Percentage' ||
      functionalRole === 'Unit Price / Rate' ||
      isAgeOrDpd;

    let aggregationRule: ColumnProfile['aggregationRule'] = 'GROUP_BY';
    let guardrailNote = 'Group or filter dimension cleanly without fan-out duplication.';

    if (storageCode === 'K') {
      aggregationRule = 'COUNT_DISTINCT';
      guardrailNote =
        'Entity identifier — preserve leading zeros; count distinct keys and aggregate child tables to this grain before joining.';
    } else if (functionalRole === 'Time Anchor') {
      aggregationRule = 'GROUP_BY';
      guardrailNote =
        'Temporal anchor — align event date vs posting/settlement cutoff date explicitly.';
    } else if (isCumulativeOrStock) {
      aggregationRule = 'LAST_SNAPSHOT';
      guardrailNote =
        'Non-additive stock/closing snapshot — NEVER sum across consecutive dates; read opening/closing delta or period-end state.';
    } else if (isAgeOrDpd) {
      aggregationRule = 'WEIGHTED_MEAN';
      guardrailNote =
        'Ageing / overdue duration — evaluate MAX(dpd) or exposure-weighted average DPD rather than summing days across invoices.';
    } else if (requiresWeightedAggregation) {
      aggregationRule = 'WEIGHTED_MEAN';
      guardrailNote =
        'Rate, price, or ratio — NEVER average unweighted rows across uneven volumes; weight by denominator quantity or exposure.';
    } else if (storageCode === 'B') {
      aggregationRule = 'SUM';
      guardrailNote = 'Binary control flag — sum for compliant count or mean for compliance share.';
    } else if (isNumeric) {
      aggregationRule = 'SUM';
      guardrailNote =
        negativeCount > 0
          ? 'Signed additive flow — preserve debit/credit signs during variance bridge rollups.'
          : 'Additive flow measure — safe to sum at native table grain.';
    }

    columns.push({
      index: c,
      name,
      normalizedName: norm,
      storageCode,
      sqlType: sqlTypeForCode(storageCode),
      functionalRole,
      numericBehavior,
      currency: colCurrency,
      rowCount,
      nullCount,
      validCount,
      distinctCount,
      uniquenessRatio,
      sampleValues,
      isNumeric,
      sum,
      mean,
      stdDev,
      min,
      p10,
      p25,
      median,
      p75,
      p90,
      max,
      iqr,
      skewness,
      outlierCount,
      negativeCount,
      zeroCount,
      monotonicRatio,
      isCumulativeOrStock,
      requiresWeightedAggregation,
      aggregationRule,
      guardrailNote,
      histogram,
      topCategories,
    });
  }

  // Overall currency detection
  let detectedCurrency: CurrencyDetected = 'NONE';
  let topVote = 0;
  for (const curr of ['INR', 'USD', 'EUR', 'GBP'] as CurrencyDetected[]) {
    if (currencyVotes[curr] > topVote) {
      topVote = currencyVotes[curr];
      detectedCurrency = curr;
    }
  }

  const primaryKeyColumns = columns
    .filter((c) => c.functionalRole === 'Primary / Entity Key')
    .map((c) => c.name);
  const foreignKeys = columns
    .filter((c) => c.functionalRole === 'Foreign / Hierarchy Key')
    .map((c) => c.name);
  const timeColumns = columns
    .filter((c) => c.functionalRole === 'Time Anchor')
    .map((c) => c.name);
  const dimensionColumns = columns
    .filter((c) => c.functionalRole === 'Categorical Dimension')
    .map((c) => c.name);
  const measureColumns = columns
    .filter((c) => c.functionalRole === 'Additive Flow Measure')
    .map((c) => c.name);
  const stockColumns = columns
    .filter((c) => c.functionalRole === 'Non-Additive Stock Balance')
    .map((c) => c.name);
  const ratioColumns = columns
    .filter(
      (c) =>
        c.functionalRole === 'Ratio / Percentage' || c.functionalRole === 'Unit Price / Rate',
    )
    .map((c) => c.name);

  // Detect grain and check duplicate keys
  let grainCols: ColumnProfile[] = [];
  if (primaryKeyColumns.length > 0) {
    grainCols = [columns.find((c) => c.name === primaryKeyColumns[0])!];
  } else {
    const candidateCols = columns.filter(
      (c) =>
        c.functionalRole === 'Foreign / Hierarchy Key' ||
        c.functionalRole === 'Time Anchor' ||
        (c.functionalRole === 'Categorical Dimension' && c.distinctCount > 1),
    );
    grainCols = candidateCols.slice(0, 3);
  }

  let duplicateKeyCount = 0;
  if (grainCols.length === 1 && rowCount > 0) {
    duplicateKeyCount = Math.max(0, grainCols[0].validCount - grainCols[0].distinctCount);
  } else if (grainCols.length > 1 && rowCount > 0) {
    const seen = new Set<string>();
    const MAX_KEY_TRACK = 250_000;
    for (let r = 0; r < rowCount; r++) {
      const composite = grainCols.map((gc) => dataset.rows[r][gc.index] ?? '').join('\u001F');
      if (seen.has(composite)) {
        duplicateKeyCount++;
      } else if (seen.size < MAX_KEY_TRACK) {
        seen.add(composite);
      }
    }
  }

  const grainDescription =
    primaryKeyColumns.length > 0
      ? `1 row per ${primaryKeyColumns[0]} (Entity / Transaction Grain)`
      : grainCols.length > 0
        ? `Composite grain across (${grainCols.map((g) => g.name).join(' × ')})`
        : `Ledger observation grain (${rowCount.toLocaleString()} rows)`;

  // Deterministic anti-double-counting & quality guardrails
  const guardrails: string[] = [];
  if (stockColumns.length > 0) {
    guardrails.push(
      `Snapshot Balance Protection: [${stockColumns.join(', ')}] classified as non-additive stock/cumulative balances — dashboard reads period-end snapshots and opening-to-closing deltas instead of summing rows.`,
    );
  }
  if (ratioColumns.length > 0) {
    guardrails.push(
      `Weighted Ratio Discipline: [${ratioColumns.join(', ')}] classified as rates/prices/ratios — rollups weight by volume or exposure denominator to avoid Simpson's paradox.`,
    );
  }
  if (foreignKeys.length > 0 && duplicateKeyCount > 0) {
    guardrails.push(
      `Many-Side Grain Guard: ${duplicateKeyCount.toLocaleString()} repeated composite key rows detected across [${grainCols.map((g) => g.name).join(', ')}] — pre-aggregating to grain key before variance decomposition.`,
    );
  }
  const signedCols = columns.filter((c) => c.numericBehavior === 'Signed Cash / Variance Flow');
  if (signedCols.length > 0) {
    guardrails.push(
      `Signed Cash & Variance Accounting: [${signedCols.map((c) => c.name).join(', ')}] contain bidirectional debit/credit flows (${signedCols.reduce((a, b) => a + b.negativeCount, 0)} negative entries preserved).`,
    );
  }
  if (guardrails.length === 0) {
    guardrails.push(
      `Clean Additive Ledger Grain: 0 snapshot-summing hazards detected across ${colCount} columns.`,
    );
  }

  // Deterministic structural + statistical fingerprint:
  // Captures exact schema roles AND exact rounded moments so tweaking values or columns
  // deterministically changes the fingerprint hash while identical inputs match 100%.
  const signaturePayload = columns
    .map(
      (c) =>
        `${c.normalizedName}:${c.storageCode}:${c.numericBehavior}:${c.distinctCount}:${c.sum.toFixed(2)}:${c.stdDev.toFixed(2)}:${c.negativeCount}`,
    )
    .join('|');
  const structuralHash = `${fnv1aHex(signaturePayload)}-${fnv1aHex(`${rowCount}:${colCount}:${signaturePayload.length}`)}`;

  const elapsedMs = Math.max(0.2, performance.now() - t0);
  const completenessPct =
    rowCount * colCount > 0 ? (totalValidCells / (rowCount * colCount)) * 100 : 100;

  return {
    datasetId: dataset.id,
    datasetName: dataset.name,
    rowCount,
    columnCount: colCount,
    grainDescription,
    primaryKeyColumns,
    timeColumns,
    dimensionColumns,
    measureColumns,
    stockColumns,
    ratioColumns,
    detectedCurrency,
    completenessPct,
    duplicateKeyCount,
    columns,
    guardrails,
    structuralHash,
    profileTimeMs: Math.round(elapsedMs * 100) / 100,
    throughputRowsPerSec: Math.round(rowCount / (elapsedMs / 1000)),
    wasmAccelerated: wasmEngine.isAvailable,
  };
}
