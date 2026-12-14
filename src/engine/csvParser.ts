/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * High-speed deterministic CSV / TSV / Delimited / JSON dataset parser
 * with automatic delimiter detection, RFC-4180 quote escaping, leading-zero
 * identifier protection, Indian & international currency/number normalization,
 * accounting negative parentheses `(1,250.00)`, and bps/percentage parsing.
 */

import { buildSafeCsv } from '../lib/spreadsheetSecurity';
import { CurrencyDetected, ParsedDataset } from './types';

export interface ParsedNumericToken {
  value: number;
  currency: CurrencyDetected;
  isPercentage: boolean;
  isBasisPoints: boolean;
  hasLeadingZero: boolean;
  rawClean: string;
}

const NULL_TOKENS = new Set([
  '',
  'null',
  'nil',
  'na',
  'n/a',
  'nan',
  'none',
  '-',
  '--',
  '—',
  '#n/a',
  'undefined',
]);

export function isNullLike(raw: string): boolean {
  return NULL_TOKENS.has(raw.trim().toLowerCase());
}

/**
 * Deterministically parses financial & quantitative strings while protecting
 * leading-zero identifiers (like `004912` or `01-2026`) from silent coercion.
 */
export function parseFinancialNumber(raw: string): ParsedNumericToken | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || isNullLike(trimmed)) {
    return null;
  }

  // Detect leading-zero alphanumeric or pure-digit codes (e.g., "00142" with length > 1 and no decimal)
  const hasLeadingZero =
    /^0\d+$/.test(trimmed) && trimmed.length >= 2;

  let s = trimmed;
  let isNegative = false;

  // Accounting parentheses: (1,24,500.00) or ($4,200)
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  }

  let currency: CurrencyDetected = 'NONE';
  if (s.includes('₹') || /^inr\b/i.test(s) || /\binr$/i.test(s) || /^rs\.?\s*/i.test(s)) {
    currency = 'INR';
    s = s.replace(/₹|inr|rs\.?/gi, '').trim();
  } else if (s.includes('$') || /^usd\b/i.test(s) || /\busd$/i.test(s)) {
    currency = 'USD';
    s = s.replace(/\$|usd/gi, '').trim();
  } else if (s.includes('€') || /^eur\b/i.test(s) || /\beur$/i.test(s)) {
    currency = 'EUR';
    s = s.replace(/€|eur/gi, '').trim();
  } else if (s.includes('£') || /^gbp\b/i.test(s) || /\bgbp$/i.test(s)) {
    currency = 'GBP';
    s = s.replace(/£|gbp/gi, '').trim();
  }

  if (s.startsWith('-')) {
    isNegative = !isNegative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  let isPercentage = false;
  let isBasisPoints = false;
  if (s.endsWith('%')) {
    isPercentage = true;
    s = s.slice(0, -1).trim();
  } else if (/\bbps$/i.test(s)) {
    isBasisPoints = true;
    s = s.replace(/\bbps$/i, '').trim();
  }

  // Handle Indian Lakh/Crore or K/M/B suffixes when attached to numbers (e.g. "12.4 Cr", "4.5M")
  let multiplier = 1;
  if (/\bcr(ore)?s?$/i.test(s)) {
    multiplier = 1e7;
    if (currency === 'NONE') currency = 'INR';
    s = s.replace(/\bcr(ore)?s?$/i, '').trim();
  } else if (/\bl(akh|ac)?s?$/i.test(s)) {
    multiplier = 1e5;
    if (currency === 'NONE') currency = 'INR';
    s = s.replace(/\bl(akh|ac)?s?$/i, '').trim();
  } else if (/^[0-9,.]+\s*[kKmMbB]$/.test(s)) {
    const suffix = s.slice(-1).toLowerCase();
    multiplier = suffix === 'k' ? 1e3 : suffix === 'm' ? 1e6 : 1e9;
    s = s.slice(0, -1).trim();
  }

  // Strip Indian (1,53,670.50) or International (153,670.50) thousand commas & thin spaces
  const cleaned = s.replace(/[,_\s\u00A0]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned) && !/^\.\d+$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  let finalVal = parsed * multiplier;
  if (isBasisPoints) {
    finalVal = finalVal / 10000;
  }
  if (isNegative && finalVal !== 0) {
    finalVal = -finalVal;
  }

  return {
    value: finalVal,
    currency,
    isPercentage,
    isBasisPoints,
    hasLeadingZero,
    rawClean: cleaned,
  };
}

export function isIsoDateOnly(raw: string): boolean {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const m = Number(s.slice(5, 7));
    const d = Number(s.slice(8, 10));
    return m >= 1 && m <= 12 && d >= 1 && d <= 31;
  }
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    return true;
  }
  return false;
}

export function isPeriodMonth(raw: string): boolean {
  const s = raw.trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) || /^\d{4}-Q[1-4]$/i.test(s);
}

export function isIsoTimestamp(raw: string): boolean {
  const s = raw.trim();
  return /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(s);
}

function detectDelimiter(sampleText: string): {
  delimiter: string;
  format: ParsedDataset['sourceFormat'];
} {
  const candidates: { char: string; format: ParsedDataset['sourceFormat'] }[] = [
    { char: ',', format: 'CSV' },
    { char: '\t', format: 'TSV' },
    { char: ';', format: 'SEMICOLON' },
    { char: '|', format: 'PIPE' },
  ];

  const lines = sampleText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 12);

  if (lines.length === 0) {
    return { delimiter: ',', format: 'CSV' };
  }

  let best = candidates[0];
  let bestScore = -1;

  for (const cand of candidates) {
    const counts: number[] = [];
    for (const line of lines) {
      let inQuotes = false;
      let count = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (!inQuotes && ch === cand.char) {
          count++;
        }
      }
      counts.push(count);
    }

    const first = counts[0];
    if (first === 0) continue;
    const consistent = counts.filter((c) => c === first).length;
    const score = consistent * 100 + first;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return { delimiter: best.char, format: best.format };
}

/**
 * Single-pass RFC-4180 byte/character scanner for delimited text or JSON array records.
 */
export function parseDatasetText(
  rawText: string,
  name = 'Uploaded Ledger',
  id = 'custom-dataset',
): ParsedDataset {
  const t0 = performance.now();
  const trimmedStart = rawText.replace(/^\uFEFF/, '').trim();

  if (trimmedStart.startsWith('[') || trimmedStart.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(trimmedStart);
      const records: Record<string, unknown>[] = Array.isArray(parsedJson)
        ? parsedJson
        : Array.isArray(parsedJson.data)
          ? parsedJson.data
          : Array.isArray(parsedJson.rows)
            ? parsedJson.rows
            : [parsedJson];

      const headerSet = new Set<string>();
      for (let i = 0; i < Math.min(records.length, 100); i++) {
        const rec = records[i];
        if (rec && typeof rec === 'object') {
          Object.keys(rec).forEach((k) => headerSet.add(k));
        }
      }
      const headers = Array.from(headerSet);
      const rows: string[][] = new Array(records.length);
      for (let r = 0; r < records.length; r++) {
        const rec = (records[r] ?? {}) as Record<string, unknown>;
        const row = new Array<string>(headers.length);
        for (let c = 0; c < headers.length; c++) {
          const v = rec[headers[c]];
          row[c] = v === null || v === undefined ? '' : String(v);
        }
        rows[r] = row;
      }

      return {
        id,
        name,
        sourceFormat: 'JSON',
        headers,
        rows,
        numericColumnsCache: new Map(),
        parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
        byteSize: rawText.length,
      };
    } catch {
      // Fall through to delimited scanner
    }
  }

  const { delimiter, format } = detectDelimiter(trimmedStart.slice(0, 8192));
  const allRows: string[][] = [];
  let currentRow: string[] = [];
  let fieldStart = 0;
  let inQuotes = false;
  let hasEscapedQuotes = false;
  const text = rawText.replace(/^\uFEFF/, '');
  const len = text.length;

  let i = 0;
  const pushField = (endIdx: number) => {
    let rawField = text.slice(fieldStart, endIdx);
    if (rawField.startsWith('"') && rawField.endsWith('"') && rawField.length >= 2) {
      rawField = rawField.slice(1, -1);
      if (hasEscapedQuotes) {
        rawField = rawField.replace(/""/g, '"');
      }
    }
    currentRow.push(rawField.trim());
    hasEscapedQuotes = false;
  };

  while (i < len) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          hasEscapedQuotes = true;
          i += 2;
          continue;
        } else {
          inQuotes = false;
        }
      }
      i++;
      continue;
    }

    if (ch === '"' && i === fieldStart) {
      inQuotes = true;
      i++;
      continue;
    }

    if (ch === delimiter) {
      pushField(i);
      i++;
      fieldStart = i;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      pushField(i);
      if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
        allRows.push(currentRow);
      }
      currentRow = [];
      if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') {
        i += 2;
      } else {
        i++;
      }
      fieldStart = i;
      continue;
    }

    i++;
  }

  if (fieldStart <= len) {
    pushField(len);
    if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
      allRows.push(currentRow);
    }
  }

  if (allRows.length === 0) {
    return {
      id,
      name,
      sourceFormat: format,
      headers: [],
      rows: [],
      numericColumnsCache: new Map(),
      parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
      byteSize: rawText.length,
    };
  }

  const rawHeaders = allRows[0];
  const headers = rawHeaders.map((h, idx) => (h.length > 0 ? h : `column_${idx + 1}`));
  const colCount = headers.length;
  const dataRows: string[][] = [];

  for (let r = 1; r < allRows.length; r++) {
    const row = allRows[r];
    if (row.length === colCount) {
      dataRows.push(row);
    } else if (row.length < colCount) {
      const padded = row.slice();
      while (padded.length < colCount) padded.push('');
      dataRows.push(padded);
    } else {
      dataRows.push(row.slice(0, colCount));
    }
  }

  return {
    id,
    name,
    sourceFormat: format,
    headers,
    rows: dataRows,
    numericColumnsCache: new Map(),
    parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    byteSize: rawText.length,
  };
}

export function serializeDatasetToCsv(
  headers: string[],
  rows: string[][],
  includeFooter = false,
): string {
  return buildSafeCsv(headers, rows, includeFooter);
}
