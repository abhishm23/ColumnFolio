/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Unified Worker-safe tabular parser turning uploaded CSV/TSV/JSON/XLSX/XLSM
 * bytes or text into a ColumnFolio `ParsedDataset`.
 */

import { deduplicateHeaders, parseDatasetBytes, parseDatasetText } from "../engine/csvParser";
import type { ParsedDataset } from "../engine/types";
import { COLUMNFOLIO_EXPORT_FOOTER } from "./spreadsheetSecurity";
import { readXlsxWorkbook } from "./xlsxCodec";

export interface TabularParseInput {
  bytes?: Uint8Array;
  text?: string;
  filename?: string;
  datasetId?: string;
  sheetName?: string;
}

export interface TabularParseResult {
  dataset: ParsedDataset;
  warnings: string[];
  sheetName?: string;
  sheetNames?: string[];
}

function isColumnFolioFooterRow(row: string[]): boolean {
  const first = (row[0] ?? "").trim();
  if (!first) return false;
  return (
    first === COLUMNFOLIO_EXPORT_FOOTER ||
    first.startsWith("Generated Locally in ColumnFolio")
  );
}

/**
 * Finds the best header row inside an Excel worksheet (skipping optional banner/title rows).
 */
function findSheetHeaderRowIndex(matrix: string[][]): number {
  const maxScan = Math.min(matrix.length, 20);
  let maxNonEmptyInScan = 0;
  for (let r = 0; r < maxScan; r += 1) {
    const cnt = (matrix[r] ?? []).filter((c) => (c ?? "").trim() !== "").length;
    if (cnt > maxNonEmptyInScan) maxNonEmptyInScan = cnt;
  }
  const minRequired = maxNonEmptyInScan >= 2 ? 2 : 1;

  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r += 1) {
    const row = matrix[r] ?? [];
    const nonEmpty = row.map((c) => (c ?? "").trim()).filter(Boolean);
    if (nonEmpty.length < minRequired) continue;

    let textCount = 0;
    for (const cell of nonEmpty) {
      if (!/^[₹$€£+\-(),.\s\d%]+$/.test(cell)) {
        textCount += 1;
      }
    }

    let nextDensityBonus = 0;
    for (let nr = r + 1; nr < Math.min(matrix.length, r + 4); nr += 1) {
      const nextNonEmpty = (matrix[nr] ?? []).filter((c) => (c ?? "").trim() !== "").length;
      if (nextNonEmpty >= Math.max(minRequired, Math.floor(nonEmpty.length * 0.6))) {
        nextDensityBonus = 3;
        break;
      }
    }

    const score = nonEmpty.length * 3 + textCount * 2 + nextDensityBonus;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  return bestIdx;
}

function matrixToDataset(
  matrix: string[][],
  name: string,
  id: string,
  parseTimeMs: number,
  byteSize: number,
): ParsedDataset {
  const nonEmptyRows = matrix.filter((r) => r.some((c) => (c ?? "").trim() !== ""));
  if (nonEmptyRows.length === 0) {
    throw new Error(`No readable rows were found inside '${name}'.`);
  }

  const headerIdx = findSheetHeaderRowIndex(matrix);
  const rawHeaderRow = matrix[headerIdx] ?? [];

  let maxCol = rawHeaderRow.length;
  for (let r = headerIdx + 1; r < Math.min(matrix.length, headerIdx + 30); r += 1) {
    maxCol = Math.max(maxCol, (matrix[r] ?? []).length);
  }
  while (
    maxCol > 1 &&
    !(rawHeaderRow[maxCol - 1] ?? "").trim() &&
    matrix
      .slice(headerIdx + 1, headerIdx + 25)
      .every((r) => !(r[maxCol - 1] ?? "").trim())
  ) {
    maxCol -= 1;
  }

  const rawHeaders = Array.from({ length: maxCol }, (_, idx) => (rawHeaderRow[idx] ?? "").trim());
  const headers = deduplicateHeaders(rawHeaders);

  const rows: string[][] = [];
  for (let r = headerIdx + 1; r < matrix.length; r += 1) {
    const raw = matrix[r] ?? [];
    const normalized = Array.from({ length: headers.length }, (_, ci) =>
      (raw[ci] ?? "").trim(),
    );
    if (normalized.every((c) => c === "")) continue;
    if (isColumnFolioFooterRow(normalized)) continue;
    rows.push(normalized);
  }

  if (rows.length === 0) {
    throw new Error(`Worksheet '${name}' contained headers but zero data rows.`);
  }

  return {
    id,
    name,
    sourceFormat: "XLSX",
    headers,
    rows,
    numericColumnsCache: new Map(),
    parseTimeMs: Math.round(parseTimeMs * 100) / 100,
    byteSize,
  };
}

function assertNotBinaryBytes(bytes: Uint8Array, filename: string): void {
  if (bytes.length === 0) return;
  const b0 = bytes[0];
  const b1 = bytes[1] ?? 0;
  const b2 = bytes[2] ?? 0;
  const b3 = bytes[3] ?? 0;
  if (
    (b0 === 0x25 && b1 === 0x50 && b2 === 0x44 && b3 === 0x46) || // %PDF
    (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) || // PNG
    (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) || // JPEG
    (b0 === 0x47 && b1 === 0x49 && b2 === 0x46 && b3 === 0x38) || // GIF8
    (b0 === 0x1f && b1 === 0x8b) || // GZIP
    (b0 === 0x7f && b1 === 0x45 && b2 === 0x4c && b3 === 0x46) || // ELF
    (b0 === 0x4d && b1 === 0x5a) // MZ/PE
  ) {
    throw new Error(
      `Unsupported binary file detected ('${filename}'). Upload a valid UTF-8 CSV, TSV, JSON, or .xlsx workbook.`,
    );
  }
  const sampleLen = Math.min(bytes.length, 8192);
  let ctrlCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0x00) {
      throw new Error(
        `Binary NUL byte payload detected in '${filename}'. Upload a plain-text CSV, TSV, JSON, or .xlsx workbook.`,
      );
    }
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) {
      ctrlCount += 1;
    }
  }
  if (ctrlCount / sampleLen > 0.02) {
    throw new Error(
      `Binary or control-byte payload detected in '${filename}'. Upload a valid UTF-8 CSV, TSV, JSON, or .xlsx workbook.`,
    );
  }
}

/**
 * Parses CSV, TSV, semicolon/pipe text, JSON records, or .xlsx/.xlsm workbooks into `ParsedDataset`.
 */
export function parseTabularToDataset(input: TabularParseInput): TabularParseResult {
  const t0 = performance.now();
  const rawFilename = (input.filename || "Uploaded Ledger").trim();
  const displayName = rawFilename.replace(/\.(csv|tsv|json|txt|xlsx|xlsm|xls)$/i, "") || rawFilename;
  const ext = rawFilename.includes(".")
    ? rawFilename.toLowerCase().split(".").pop() || ""
    : "";
  const id = input.datasetId || `custom-${Date.now()}`;

  const looksLikeZip =
    input.bytes &&
    input.bytes.length >= 4 &&
    input.bytes[0] === 0x50 &&
    input.bytes[1] === 0x4b;
  const looksLikeLegacyXls =
    input.bytes &&
    input.bytes.length >= 4 &&
    input.bytes[0] === 0xd0 &&
    input.bytes[1] === 0xcf;

  if (
    ext === "xlsx" ||
    ext === "xlsm" ||
    ext === "xls" ||
    looksLikeZip ||
    looksLikeLegacyXls
  ) {
    if (!input.bytes) {
      throw new Error("Binary bytes are required to read an Excel workbook.");
    }
    const wb = readXlsxWorkbook(input.bytes);
    const nonEmptySheets = wb.sheets.filter((s) =>
      s.rows.some((r) => r.some((c) => (c ?? "").trim() !== "")),
    );
    const sheetNames = (nonEmptySheets.length > 0 ? nonEmptySheets : wb.sheets).map(
      (s) => s.name,
    );
    const requestedSheet = input.sheetName
      ? wb.sheets.find((s) => s.name === input.sheetName)
      : undefined;
    const chosen =
      requestedSheet ||
      wb.sheets.find((s) =>
        s.rows.some((r) => r.filter((c) => (c ?? "").trim() !== "").length >= 2),
      ) ||
      nonEmptySheets[0] ||
      wb.sheets[0];

    const dataset = matrixToDataset(
      chosen.rows,
      displayName,
      id,
      performance.now() - t0,
      input.bytes.byteLength,
    );
    dataset.sheetNames = sheetNames;
    dataset.activeSheetName = chosen.name;
    return {
      dataset,
      warnings: wb.warnings,
      sheetName: chosen.name,
      sheetNames,
    };
  }

  let parsed: ParsedDataset;
  if (input.text !== undefined) {
    parsed = parseDatasetText(input.text, displayName, id);
  } else if (input.bytes) {
    assertNotBinaryBytes(input.bytes, rawFilename);
    parsed = parseDatasetBytes(input.bytes, displayName, id);
  } else {
    parsed = parseDatasetText("", displayName, id);
  }

  if (parsed.headers.length === 0 || parsed.rows.length === 0) {
    throw new Error(
      `Could not parse any columns or data rows from '${rawFilename}'. Ensure the file contains a header row and at least one record.`,
    );
  }

  return {
    dataset: parsed,
    warnings: [],
  };
}
