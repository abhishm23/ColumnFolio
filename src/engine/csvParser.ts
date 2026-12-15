/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * High-speed deterministic CSV / TSV / Delimited / JSON dataset parser
 * with automatic delimiter detection, RFC-4180 quote escaping, leading-zero
 * identifier protection, Indian & international currency/number normalization,
 * accounting negative parentheses `(1,250.00)`, scientific notation, and
 * chunked streaming UTF-8 ingestion for multi-million-row files.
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
 * Deduplicates blank and colliding column headers deterministically (case-insensitive).
 */
export function deduplicateHeaders(rawHeaders: string[]): string[] {
  const used = new Set<string>();
  return rawHeaders.map((raw, idx) => {
    const base = raw.trim() || `column_${idx + 1}`;
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

function assertNotBinaryText(sample: string, filename = 'Uploaded file'): void {
  if (sample.startsWith('%PDF-')) {
    throw new Error(
      `Binary PDF document detected ('${filename}'). Export tabular data as .csv, .tsv, .json, or .xlsx first.`,
    );
  }
  const limit = Math.min(sample.length, 4096);
  if (limit === 0) return;
  let badChars = 0;
  for (let i = 0; i < limit; i++) {
    const code = sample.charCodeAt(i);
    if (
      code === 0xfffd ||
      (code < 32 && code !== 9 && code !== 10 && code !== 13)
    ) {
      badChars++;
    }
  }
  if (badChars >= 4 && badChars / limit > 0.03) {
    throw new Error(
      `Binary or unsupported non-text characters detected in '${filename}'. Upload a valid UTF-8 CSV, TSV, JSON, or .xlsx file.`,
    );
  }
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

  // Detect leading-zero pure-digit codes (e.g., "00142" with length >= 2 and no decimal)
  const hasLeadingZero = /^0\d+$/.test(trimmed) && trimmed.length >= 2;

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
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) {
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
    .split(/\r\n|\r|\n/)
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

function isPlainJsonObject(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function extractJsonRecords(parsedJson: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(parsedJson)) {
    const objs = parsedJson.filter(isPlainJsonObject);
    return objs.length > 0 ? objs : [];
  }
  if (!isPlainJsonObject(parsedJson)) {
    return null;
  }

  const wrapperKeys = ['data', 'rows', 'items', 'records', 'results'];
  for (const key of wrapperKeys) {
    if (Object.hasOwn(parsedJson, key) && Array.isArray(parsedJson[key])) {
      const arr = parsedJson[key] as unknown[];
      const objs = arr.filter(isPlainJsonObject);
      return objs;
    }
  }

  for (const key of Object.keys(parsedJson)) {
    if (Array.isArray(parsedJson[key])) {
      const arr = parsedJson[key] as unknown[];
      return arr.filter(isPlainJsonObject);
    }
  }

  // Reject single nested metadata objects instead of coercing them to "[object Object]"
  const keys = Object.keys(parsedJson);
  if (keys.length === 0) return [];
  for (const k of keys) {
    const v = parsedJson[k];
    if (v !== null && typeof v === 'object') {
      return null;
    }
  }
  return [parsedJson];
}

function flattenJsonRecord(rec: Record<string, unknown>): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const key of Object.keys(rec)) {
    const val = rec[key];
    if (val === null || val === undefined) {
      flat[key] = '';
    } else if (Array.isArray(val)) {
      flat[key] = JSON.stringify(val);
    } else if (isPlainJsonObject(val)) {
      const subKeys = Object.keys(val);
      if (subKeys.length === 0) {
        flat[key] = '';
      } else {
        for (const sk of subKeys) {
          const sv = val[sk];
          flat[`${key}.${sk}`] =
            sv === null || sv === undefined
              ? ''
              : typeof sv === 'object'
                ? JSON.stringify(sv)
                : String(sv);
        }
      }
    } else {
      flat[key] = String(val);
    }
  }
  return flat;
}

function parseJsonPayload(
  parsedJson: unknown,
  name: string,
  id: string,
  byteSize: number,
  t0: number,
): ParsedDataset {
  const records = extractJsonRecords(parsedJson);
  if (!records || records.length === 0) {
    return {
      id,
      name,
      sourceFormat: 'JSON',
      headers: [],
      rows: [],
      numericColumnsCache: new Map(),
      parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
      byteSize,
    };
  }

  const keyOrder: string[] = [];
  const keySet = new Set<string>();
  const flatRows: Record<string, string>[] = new Array(records.length);

  for (let r = 0; r < records.length; r++) {
    const flat = flattenJsonRecord(records[r]);
    flatRows[r] = flat;
    for (const k of Object.keys(flat)) {
      if (!keySet.has(k)) {
        keySet.add(k);
        keyOrder.push(k);
      }
    }
  }

  if (keyOrder.length === 0) {
    return {
      id,
      name,
      sourceFormat: 'JSON',
      headers: [],
      rows: [],
      numericColumnsCache: new Map(),
      parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
      byteSize,
    };
  }

  const headers = deduplicateHeaders(keyOrder);
  const rows: string[][] = new Array(flatRows.length);
  for (let r = 0; r < flatRows.length; r++) {
    const rec = flatRows[r];
    const row = new Array<string>(headers.length);
    for (let c = 0; c < keyOrder.length; c++) {
      const k = keyOrder[c];
      row[c] = Object.hasOwn(rec, k) ? rec[k] : '';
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
    byteSize,
  };
}

class DelimitedScanner {
  private headers: string[] | null = null;
  private colCount = 0;
  private rows: string[][] = [];
  private currentRow: string[] = [];
  private inQuotes = false;
  private fieldHasQuote = false;
  private quoteClosed = false;
  private seenNonSpace = false;
  private hasEscapedQuotes = false;
  private pendingQuoteInQuotes = false;
  private prevWasCR = false;
  private fieldBuf = '';
  private internPools: Map<string, string>[] = [];

  constructor(private readonly delimiter: string) {}

  private internValue(colIdx: number, val: string): string {
    if (val.length === 0 || val.length > 64) return val;
    let pool = this.internPools[colIdx];
    if (!pool) {
      pool = new Map<string, string>();
      this.internPools[colIdx] = pool;
    }
    const existing = pool.get(val);
    if (existing !== undefined) return existing;
    if (pool.size < 4096) {
      pool.set(val, val);
    }
    return val;
  }

  private commitField(): void {
    let val = this.fieldBuf;
    this.fieldBuf = '';
    if (this.hasEscapedQuotes) {
      val = val.replace(/""/g, '"');
    }
    val = val.trim();
    const colIdx = this.currentRow.length;
    if (this.headers !== null) {
      val = this.internValue(colIdx, val);
    }
    this.currentRow.push(val);
    this.inQuotes = false;
    this.fieldHasQuote = false;
    this.quoteClosed = false;
    this.seenNonSpace = false;
    this.hasEscapedQuotes = false;
    this.pendingQuoteInQuotes = false;
  }

  private commitRow(): void {
    const row = this.currentRow;
    this.currentRow = [];
    if (row.length === 0 || (row.length === 1 && row[0] === '')) {
      return;
    }
    if (this.headers === null) {
      this.headers = deduplicateHeaders(row);
      this.colCount = this.headers.length;
      return;
    }
    if (row.length === this.colCount) {
      this.rows.push(row);
    } else if (row.length < this.colCount) {
      while (row.length < this.colCount) row.push('');
      this.rows.push(row);
    } else {
      row.length = this.colCount;
      this.rows.push(row);
    }
  }

  public feedChunk(chunk: string, isFinal: boolean): void {
    const len = chunk.length;
    let i = 0;
    let segStart = 0;

    if (this.prevWasCR) {
      this.prevWasCR = false;
      if (len > 0 && chunk[0] === '\n') {
        i = 1;
        segStart = 1;
      }
    }

    if (this.pendingQuoteInQuotes) {
      this.pendingQuoteInQuotes = false;
      if (len > 0 && chunk[0] === '"') {
        this.fieldBuf += '"';
        this.hasEscapedQuotes = true;
        i = 1;
        segStart = 1;
      } else {
        this.inQuotes = false;
        this.quoteClosed = true;
      }
    }

    while (i < len) {
      const ch = chunk[i];
      if (this.inQuotes) {
        if (ch === '"') {
          if (i > segStart) {
            this.fieldBuf += chunk.slice(segStart, i);
          }
          if (i + 1 < len) {
            if (chunk[i + 1] === '"') {
              this.fieldBuf += '"';
              i += 2;
              segStart = i;
              continue;
            }
            this.inQuotes = false;
            this.quoteClosed = true;
            i++;
            segStart = i;
            continue;
          } else {
            this.pendingQuoteInQuotes = true;
            i++;
            segStart = i;
            break;
          }
        }
        i++;
        continue;
      }

      if (!this.seenNonSpace) {
        if (ch === ' ' || (ch === '\t' && this.delimiter !== '\t')) {
          i++;
          segStart = i;
          continue;
        }
        if (ch === '"') {
          this.inQuotes = true;
          this.fieldHasQuote = true;
          this.seenNonSpace = true;
          i++;
          segStart = i;
          continue;
        }
      }

      if (ch === this.delimiter) {
        if (!this.quoteClosed && i > segStart) {
          this.fieldBuf += chunk.slice(segStart, i);
        }
        this.commitField();
        i++;
        segStart = i;
        continue;
      }

      if (ch === '\r' || ch === '\n') {
        if (!this.quoteClosed && i > segStart) {
          this.fieldBuf += chunk.slice(segStart, i);
        }
        this.commitField();
        this.commitRow();
        if (ch === '\r') {
          if (i + 1 < len) {
            if (chunk[i + 1] === '\n') i += 2;
            else i++;
          } else {
            this.prevWasCR = true;
            i++;
          }
        } else {
          i++;
        }
        segStart = i;
        continue;
      }

      if (!this.quoteClosed) {
        this.seenNonSpace = true;
      }
      i++;
    }

    if (!this.quoteClosed && segStart < len) {
      this.fieldBuf += chunk.slice(segStart, len);
    }

    if (isFinal) {
      if (this.pendingQuoteInQuotes) {
        this.pendingQuoteInQuotes = false;
        this.inQuotes = false;
        this.quoteClosed = true;
      }
      if (
        this.fieldBuf.length > 0 ||
        this.fieldHasQuote ||
        this.currentRow.length > 0
      ) {
        this.commitField();
        this.commitRow();
      }
    }
  }

  public finish(): { headers: string[]; rows: string[][] } {
    return {
      headers: this.headers ?? [],
      rows: this.rows,
    };
  }
}

/**
 * Single-pass RFC-4180 character scanner for delimited text or JSON array records.
 */
export function parseDatasetText(
  rawText: string,
  name = 'Uploaded Ledger',
  id = 'custom-dataset',
): ParsedDataset {
  const t0 = performance.now();
  const bomOffset = rawText.charCodeAt(0) === 0xfeff ? 1 : 0;
  let firstNonWs = bomOffset;
  while (firstNonWs < rawText.length && rawText.charCodeAt(firstNonWs) <= 32) {
    firstNonWs++;
  }

  assertNotBinaryText(rawText.slice(firstNonWs, firstNonWs + 4096), name);

  const firstCh = rawText[firstNonWs];
  if (firstCh === '[' || firstCh === '{') {
    let parsedJson: unknown;
    let jsonValid = false;
    try {
      parsedJson = JSON.parse(bomOffset === 0 ? rawText : rawText.slice(bomOffset));
      jsonValid = true;
    } catch {
      // Fall through to delimited scanner for malformed JSON fragments
    }
    if (jsonValid) {
      return parseJsonPayload(parsedJson, name, id, rawText.length, t0);
    }
  }

  const { delimiter, format } = detectDelimiter(
    rawText.slice(firstNonWs, firstNonWs + 8192),
  );
  const scanner = new DelimitedScanner(delimiter);

  // Feed in bounded slices so V8 never pins a single giant parent string across millions of rows
  const CHUNK_CHARS = 262_144;
  const totalLen = rawText.length;
  if (totalLen - bomOffset <= CHUNK_CHARS) {
    scanner.feedChunk(bomOffset === 0 ? rawText : rawText.slice(bomOffset), true);
  } else {
    for (let pos = bomOffset; pos < totalLen; pos += CHUNK_CHARS) {
      const end = Math.min(totalLen, pos + CHUNK_CHARS);
      scanner.feedChunk(rawText.slice(pos, end), end === totalLen);
    }
  }

  const { headers, rows } = scanner.finish();
  return {
    id,
    name,
    sourceFormat: format,
    headers,
    rows,
    numericColumnsCache: new Map(),
    parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    byteSize: rawText.length,
  };
}

/**
 * Chunked UTF-8 byte-stream parser for large CSV/TSV/JSON files (avoids creating a giant full-file JS string).
 */
export function parseDatasetBytes(
  bytes: Uint8Array,
  name = 'Uploaded Ledger',
  id = 'custom-dataset',
): ParsedDataset {
  const t0 = performance.now();
  if (bytes.length === 0) {
    return {
      id,
      name,
      sourceFormat: 'CSV',
      headers: [],
      rows: [],
      numericColumnsCache: new Map(),
      parseTimeMs: 0,
      byteSize: 0,
    };
  }

  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  }

  const decoder = new TextDecoder('utf-8');
  const headText = decoder.decode(bytes.subarray(offset, Math.min(bytes.length, offset + 16384)));
  let firstNonWs = 0;
  while (firstNonWs < headText.length && headText.charCodeAt(firstNonWs) <= 32) {
    firstNonWs++;
  }
  assertNotBinaryText(headText.slice(firstNonWs, firstNonWs + 4096), name);

  const firstCh = headText[firstNonWs];
  if (firstCh === '[' || firstCh === '{') {
    const fullText = new TextDecoder('utf-8').decode(bytes.subarray(offset));
    return parseDatasetText(fullText, name, id);
  }

  const { delimiter, format } = detectDelimiter(headText.slice(firstNonWs, firstNonWs + 8192));
  const scanner = new DelimitedScanner(delimiter);

  const BYTE_CHUNK = 512 * 1024;
  const streamDecoder = new TextDecoder('utf-8');
  for (let pos = offset; pos < bytes.length; pos += BYTE_CHUNK) {
    const end = Math.min(bytes.length, pos + BYTE_CHUNK);
    const isFinal = end === bytes.length;
    const decoded = streamDecoder.decode(bytes.subarray(pos, end), { stream: !isFinal });
    if (decoded.length > 0 || isFinal) {
      scanner.feedChunk(decoded, isFinal);
    }
  }

  const { headers, rows } = scanner.finish();
  return {
    id,
    name,
    sourceFormat: format,
    headers,
    rows,
    numericColumnsCache: new Map(),
    parseTimeMs: Math.round((performance.now() - t0) * 100) / 100,
    byteSize: bytes.byteLength,
  };
}

export function serializeDatasetToCsv(
  headers: string[],
  rows: string[][],
  includeFooter = false,
): string {
  return buildSafeCsv(headers, rows, includeFooter);
}
