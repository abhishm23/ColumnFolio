/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * MIT-licensed (fflate) macro-free OOXML (.xlsx / .xlsm) reader & styled writer.
 * - Zero DOMParser dependency: runs identically in Main Thread, Web Workers, and Node tests.
 * - Strips/ignores VBA macro blobs (vbaProject.bin) and <f> formula tags on read;
 *   exports strictly macro-free .xlsx with inlineStr text cells and zero <f> formula tags.
 * - Neutralizes formula injection (CWE-1236) on every exported string cell.
 */

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  COLUMNFOLIO_EXPORT_FOOTER,
  escapeXml,
  sanitizeTextForSpreadsheet,
} from "./spreadsheetSecurity";
import type {
  DatasetProfile,
  DeterministicAnalysis,
  ParsedDataset,
} from "../engine/types";

export interface ParsedSheet {
  name: string;
  rows: string[][];
}

export interface ParsedWorkbook {
  sheets: ParsedSheet[];
  ignoredMacros: boolean;
  warnings: string[];
}

export interface XlsxSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  statusCol?: number;
  includeFooter?: boolean;
}

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MiB ZIP-bomb guard
const MAX_XLSX_EXPORT_ROWS = 100_000;
const INVALID_SHEET_CHARS_RE = /[\[\]:*?/\\]/g;

const BUILTIN_DATE_NUMFMT_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

function decodeXmlEntities(str: string): string {
  if (!str || !str.includes("&")) return str;
  return str.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (match, ent: string) => {
      switch (ent) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default: {
          if (ent.startsWith("#x") || ent.startsWith("#X")) {
            const code = Number.parseInt(ent.slice(2), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
          }
          if (ent.startsWith("#")) {
            const code = Number.parseInt(ent.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
          }
          return match;
        }
      }
    },
  );
}

function getAttr(tag: string, name: string): string | null {
  const rx = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = rx.exec(tag);
  if (!m) return null;
  return decodeXmlEntities(m[1] ?? m[2] ?? "");
}

function colRefToIndex(ref: string): number {
  let idx = 0;
  for (let i = 0; i < ref.length; i += 1) {
    const code = ref.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    } else if (code >= 97 && code <= 122) {
      idx = idx * 26 + (code - 96);
    } else {
      break;
    }
  }
  return Math.max(0, idx - 1);
}

function indexToColRef(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function isCustomDateFormat(formatCode: string): boolean {
  const stripped = formatCode
    .replace(/\[[^\]]*\]/g, "")
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .toLowerCase();
  if (/[#0]/.test(stripped)) return false;
  return /[ymd]/.test(stripped);
}

function parseDateStyleIndices(stylesXml: string): Set<number> {
  const dateStyleIds = new Set<number>();
  if (!stylesXml) return dateStyleIds;

  const customDateFmtIds = new Set<number>();
  const numFmtRe = /<numFmt\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = numFmtRe.exec(stylesXml)) !== null) {
    const idStr = getAttr(m[1], "numFmtId");
    const code = getAttr(m[1], "formatCode");
    if (idStr && code) {
      const idNum = Number(idStr);
      if (Number.isFinite(idNum) && isCustomDateFormat(code)) {
        customDateFmtIds.add(idNum);
      }
    }
  }

  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i.exec(stylesXml);
  if (!cellXfsMatch) return dateStyleIds;

  const xfRe = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/gi;
  let xfIdx = 0;
  while ((m = xfRe.exec(cellXfsMatch[1])) !== null) {
    const numFmtIdStr = getAttr(m[1], "numFmtId");
    if (numFmtIdStr) {
      const numFmtId = Number(numFmtIdStr);
      if (
        BUILTIN_DATE_NUMFMT_IDS.has(numFmtId) ||
        customDateFmtIds.has(numFmtId)
      ) {
        dateStyleIds.add(xfIdx);
      }
    }
    xfIdx += 1;
  }
  return dateStyleIds;
}

function excelSerialToIso(serial: number): string {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) {
    return String(serial);
  }
  const adjustedDays = serial >= 60 ? serial - 25569 : serial - 25568;
  const wholeDays = Math.floor(adjustedDays);
  const fracDay = adjustedDays - wholeDays;
  const ms = Math.round(wholeDays * 86400000 + fracDay * 86400000);
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  if (fracDay > 0.0001) {
    const hh = String(dt.getUTCHours()).padStart(2, "0");
    const mm = String(dt.getUTCMinutes()).padStart(2, "0");
    const ss = String(dt.getUTCSeconds()).padStart(2, "0");
    return `${y}-${mo}-${d}T${hh}:${mm}:${ss}`;
  }
  return `${y}-${mo}-${d}`;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  if (!xml) return strings;
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  const tRe = /<t\b([^>]*?)(?:\/>|>([\s\S]*?)<\/t>)/gi;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRe.exec(xml)) !== null) {
    const inner = siMatch[1];
    let combined = "";
    tRe.lastIndex = 0;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(inner)) !== null) {
      if (tMatch[2] !== undefined) {
        combined += decodeXmlEntities(tMatch[2]);
      }
    }
    strings.push(combined);
  }
  return strings;
}

function parseWorksheetRows(
  sheetXml: string,
  sharedStrings: string[],
  dateStyleIds: Set<number>,
): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/gi;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const rowAttrs = rowMatch[1];
    const rowBody = rowMatch[2] ?? "";
    const rowNumAttr = getAttr(rowAttrs, "r");
    const targetRowIdx = rowNumAttr ? Math.max(0, Number(rowNumAttr) - 1) : rows.length;
    while (rows.length < targetRowIdx) {
      rows.push([]);
    }

    const rowCells: string[] = [];
    let fallbackCol = 0;
    cellRe.lastIndex = 0;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const ref = getAttr(attrs, "r");
      const colIdx = ref ? colRefToIndex(ref) : fallbackCol;
      fallbackCol = colIdx + 1;

      const cellType = (getAttr(attrs, "t") ?? "").toLowerCase();
      const styleStr = getAttr(attrs, "s");
      const styleIdx = styleStr !== null ? Number(styleStr) : -1;

      let value = "";
      if (cellType === "inlinestr") {
        const tRe = /<t\b([^>]*?)(?:\/>|>([\s\S]*?)<\/t>)/gi;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(body)) !== null) {
          if (tm[2] !== undefined) {
            value += decodeXmlEntities(tm[2]);
          }
        }
      } else {
        // Read cached <v> value only; completely ignore any <f> formula node!
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(body);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : "";
        if (cellType === "s") {
          if (rawVal === "") {
            value = "";
          } else {
            const sIdx = Number(rawVal);
            value =
              Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length
                ? sharedStrings[sIdx]
                : "";
          }
        } else if (cellType === "b") {
          value = rawVal === "1" ? "TRUE" : "FALSE";
        } else if (cellType === "str" || cellType === "e") {
          value = rawVal;
        } else if (rawVal !== "" && dateStyleIds.has(styleIdx)) {
          const num = Number(rawVal);
          value = Number.isFinite(num) ? excelSerialToIso(num) : rawVal;
        } else {
          value = rawVal;
        }
      }

      while (rowCells.length < colIdx) {
        rowCells.push("");
      }
      rowCells[colIdx] = value;
    }

    rows[targetRowIdx] = rowCells;
  }

  return rows;
}

function normalizeZipPath(target: string): string {
  const cleaned = target.replace(/\\/g, "/").replace(/^\/+/, "");
  if (cleaned.startsWith("xl/")) return cleaned;
  if (cleaned.startsWith("../")) return cleaned.replace(/^\.\.\//, "");
  return `xl/${cleaned}`;
}

/**
 * Reads an .xlsx or .xlsm workbook safely in pure TypeScript + fflate.
 * - Strips/ignores VBA macros (vbaProject.bin) and <f> formulas.
 * - Enforces ZIP-bomb uncompressed size cap and rejects non-Excel ZIP / legacy .xls files.
 */
export function readXlsxWorkbook(
  bytes: Uint8Array,
  maxUncompressedBytes = DEFAULT_MAX_UNCOMPRESSED_BYTES,
): ParsedWorkbook {
  if (!bytes || bytes.length < 4) {
    throw new Error("Spreadsheet file is empty or corrupted.");
  }

  // Detect legacy Excel 97-2003 BIFF8 (.xls) magic D0 CF 11 E0
  if (
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      "Legacy Excel 97-2003 (.xls) binary detected. Please re-save as .xlsx or .csv so macros remain safely stripped in your browser.",
    );
  }

  // Verify ZIP local file header PK\x03\x04
  if (
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    throw new Error(
      "Invalid .xlsx archive header. Upload a standard .xlsx, .xlsm, .csv, or .tsv file.",
    );
  }

  let totalUncompressed = 0;
  let ignoredMacros = false;
  const warnings: string[] = [];

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter(file) {
        const lower = file.name.toLowerCase();
        if (
          lower.includes("vbaproject") ||
          lower.endsWith(".bin") ||
          lower.startsWith("xl/media/") ||
          lower.startsWith("xl/embeddings/") ||
          lower.startsWith("xl/drawings/")
        ) {
          if (lower.includes("vbaproject")) {
            ignoredMacros = true;
          }
          return false;
        }
        totalUncompressed += file.originalSize || 0;
        if (totalUncompressed > maxUncompressedBytes) {
          throw new Error(
            `Workbook uncompressed size exceeds the safe ${(maxUncompressedBytes / (1024 * 1024)).toFixed(0)} MiB browser limit.`,
          );
        }
        return true;
      },
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("browser limit")) {
      throw err;
    }
    throw new Error(
      "Could not unpack .xlsx archive. Ensure the file is not password-protected or corrupted.",
    );
  }

  const entryMap = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(entries)) {
    entryMap.set(k.toLowerCase(), v);
  }

  if (!entryMap.has("[content_types].xml") || !entryMap.has("xl/workbook.xml")) {
    throw new Error(
      "Archive is a ZIP file but not a valid .xlsx workbook (missing [Content_Types].xml or xl/workbook.xml).",
    );
  }

  if (ignoredMacros) {
    warnings.push(
      "Workbook contained VBA macros (.xlsm); macros were ignored and only raw cell values were read.",
    );
  }

  const workbookXml = strFromU8(entryMap.get("xl/workbook.xml")!);
  const relsBytes = entryMap.get("xl/_rels/workbook.xml.rels");
  const relsXml = relsBytes ? strFromU8(relsBytes) : "";
  const ssBytes = entryMap.get("xl/sharedstrings.xml");
  const sharedStrings = ssBytes ? parseSharedStrings(strFromU8(ssBytes)) : [];
  const stylesBytes = entryMap.get("xl/styles.xml");
  const dateStyleIds = stylesBytes
    ? parseDateStyleIndices(strFromU8(stylesBytes))
    : new Set<number>();

  const relMap = new Map<string, string>();
  const relRe = /<Relationship\b([^>]*)\/?>/gi;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRe.exec(relsXml)) !== null) {
    const id = getAttr(relMatch[1], "Id");
    const target = getAttr(relMatch[1], "Target");
    if (id && target) {
      relMap.set(id, normalizeZipPath(target));
    }
  }

  const sheets: ParsedSheet[] = [];
  const sheetRe = /<sheet\b([^>]*)\/?>/gi;
  let sheetMatch: RegExpExecArray | null;
  let sheetOrder = 1;
  while ((sheetMatch = sheetRe.exec(workbookXml)) !== null) {
    const name = getAttr(sheetMatch[1], "name") || `Sheet${sheetOrder}`;
    const rId =
      getAttr(sheetMatch[1], "r:id") ||
      getAttr(sheetMatch[1], "id") ||
      `rId${sheetOrder}`;
    const targetPath = relMap.get(rId) || `xl/worksheets/sheet${sheetOrder}.xml`;
    const sheetBytes = entryMap.get(targetPath.toLowerCase());
    if (sheetBytes) {
      const sheetXml = strFromU8(sheetBytes);
      const rows = parseWorksheetRows(sheetXml, sharedStrings, dateStyleIds);
      sheets.push({ name, rows });
    }
    sheetOrder += 1;
  }

  if (sheets.length === 0) {
    throw new Error("No readable worksheets were found inside this .xlsx workbook.");
  }

  return { sheets, ignoredMacros, warnings };
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const base =
    (raw || "Sheet").replace(INVALID_SHEET_CHARS_RE, " ").trim().slice(0, 31) ||
    "Sheet";
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${n}`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function pickStatusStyleIndex(val: string): number {
  const upper = val.toUpperCase();
  if (/(ACCEPT|MATCHED|OK|VALID|PASS|HEALTHY|BALANCED|POSTED|CONFIRMED)/.test(upper)) {
    return 4; // emerald
  }
  if (/(REJECT|HOLD|MISSING|HIGH|EXPIRED|NEGATIVE|FAIL|ERROR|IMBALANCE|DISCONTINUITY|RULED OUT)/.test(upper)) {
    return 5; // rose
  }
  if (/(PENDING|NEAR|WARN|MEDIUM|REVIEW|VARIANCE|OUTLIER|SECONDARY)/.test(upper)) {
    return 6; // amber
  }
  return 2; // standard body
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    total += chunks[i].byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return out;
}

function buildWorksheetBytes(spec: XlsxSheetSpec): Uint8Array {
  const colWidths = spec.headers.map((h) => Math.max(12, Math.min(44, h.length + 4)));
  const headerChunks: string[] = [];

  let currentRow = 1;
  const headerStartRow = spec.title ? 4 : 1;

  if (spec.title) {
    const titleSafe = escapeXml(sanitizeTextForSpreadsheet(spec.title));
    headerChunks.push(
      `<row r="1" ht="22" customHeight="1"><c r="A1" s="7" t="inlineStr"><is><t xml:space="preserve">${titleSafe}</t></is></c></row>`,
    );
    const subSafe = escapeXml(
      sanitizeTextForSpreadsheet(spec.subtitle || COLUMNFOLIO_EXPORT_FOOTER),
    );
    headerChunks.push(
      `<row r="2"><c r="A2" s="8" t="inlineStr"><is><t xml:space="preserve">${subSafe}</t></is></c></row>`,
    );
    currentRow = 4;
  }

  // Header row (style 1 = archival noir obsidian header)
  const hdrCells = spec.headers
    .map((h, ci) => {
      const ref = `${indexToColRef(ci)}${currentRow}`;
      const safe = escapeXml(sanitizeTextForSpreadsheet(h));
      return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${safe}</t></is></c>`;
    })
    .join("");
  headerChunks.push(`<row r="${currentRow}" ht="22" customHeight="1">${hdrCells}</row>`);
  currentRow += 1;

  // Stream body rows in 2,000-row UTF-8 byte chunks so large sheets never hit V8 max string length
  const byteChunks: Uint8Array[] = [];
  const ROW_BATCH = 2000;
  let batchRows: string[] = [];

  for (let rIdx = 0; rIdx < spec.rows.length; rIdx += 1) {
    const row = spec.rows[rIdx];
    const cellXml: string[] = [];
    for (let ci = 0; ci < spec.headers.length; ci += 1) {
      const val = row[ci];
      const ref = `${indexToColRef(ci)}${currentRow}`;
      if (val === null || val === undefined || val === "") {
        cellXml.push(`<c r="${ref}" s="2" t="inlineStr"><is><t></t></is></c>`);
        continue;
      }
      if (typeof val === "number" && Number.isFinite(val)) {
        const numText = String(val);
        colWidths[ci] = Math.min(44, Math.max(colWidths[ci], numText.length + 5));
        cellXml.push(`<c r="${ref}" s="3"><v>${numText}</v></c>`);
      } else {
        const rawStr = typeof val === "boolean" ? (val ? "TRUE" : "FALSE") : String(val);
        colWidths[ci] = Math.min(48, Math.max(colWidths[ci], rawStr.length + 3));
        const styleIdx =
          spec.statusCol !== undefined && ci === spec.statusCol
            ? pickStatusStyleIndex(rawStr)
            : 2;
        const safe = escapeXml(sanitizeTextForSpreadsheet(rawStr));
        cellXml.push(
          `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${safe}</t></is></c>`,
        );
      }
    }
    batchRows.push(`<row r="${currentRow}">${cellXml.join("")}</row>`);
    currentRow += 1;

    if (batchRows.length >= ROW_BATCH) {
      byteChunks.push(strToU8(batchRows.join("")));
      batchRows = [];
    }
  }

  if (spec.includeFooter !== false) {
    const footerRow = currentRow + 1;
    const footerSafe = escapeXml(COLUMNFOLIO_EXPORT_FOOTER);
    batchRows.push(
      `<row r="${footerRow}"><c r="A${footerRow}" s="8" t="inlineStr"><is><t xml:space="preserve">${footerSafe}</t></is></c></row>`,
    );
  }
  if (batchRows.length > 0) {
    byteChunks.push(strToU8(batchRows.join("")));
  }

  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
    )
    .join("");

  const freezeTopCell = `A${headerStartRow + 1}`;
  const colsSection = colsXml ? `<cols>${colsXml}</cols>` : "";
  const prefixBytes = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      `<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${headerStartRow}" topLeftCell="${freezeTopCell}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`,
      colsSection,
      `<sheetData>${headerChunks.join("")}`,
    ].join(""),
  );
  const suffixBytes = strToU8("</sheetData></worksheet>");

  return concatUint8Arrays([prefixBytes, ...byteChunks, suffixBytes]);
}

const STYLES_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>',
  '<fonts count="7">',
  '<font><sz val="10"/><color rgb="FF181512"/><name val="Calibri"/></font>',
  '<font><b/><sz val="10"/><color rgb="FFF4EFE6"/><name val="Calibri"/></font>',
  '<font><b/><sz val="10"/><color rgb="FF047857"/><name val="Calibri"/></font>',
  '<font><b/><sz val="10"/><color rgb="FFBE123C"/><name val="Calibri"/></font>',
  '<font><b/><sz val="10"/><color rgb="FF92400E"/><name val="Calibri"/></font>',
  '<font><b/><sz val="13"/><color rgb="FF181512"/><name val="Calibri"/></font>',
  '<font><sz val="9"/><color rgb="FF6F685E"/><name val="Calibri"/></font>',
  "</fonts>",
  '<fills count="6">',
  '<fill><patternFill patternType="none"/></fill>',
  '<fill><patternFill patternType="gray125"/></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FF121110"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFD1FAE5"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>',
  "</fills>",
  '<borders count="2">',
  "<border><left/><right/><top/><bottom/><diagonal/></border>",
  '<border><left style="thin"><color rgb="FFE3DDD0"/></left><right style="thin"><color rgb="FFE3DDD0"/></right><top style="thin"><color rgb="FFE3DDD0"/></top><bottom style="thin"><color rgb="FFE3DDD0"/></bottom><diagonal/></border>',
  "</borders>",
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
  '<cellXfs count="9">',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>',
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>',
  '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>',
  '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>',
  '<xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>',
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  '<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  "</cellXfs>",
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
  '<dxfs count="0"/>',
  '<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>',
  "</styleSheet>",
].join("");

/**
 * Generates a 100% macro-free, formula-free, CWE-1236-safe OOXML .xlsx file as Uint8Array.
 */
export function writeMacroFreeXlsx(sheets: XlsxSheetSpec[]): Uint8Array {
  const safeSpecs =
    sheets.length > 0
      ? sheets
      : [{ name: "Sheet1", headers: ["Message"], rows: [["No data"]] }];

  const usedNames = new Set<string>();
  const normalizedSheets = safeSpecs.map((spec) => ({
    ...spec,
    name: sanitizeSheetName(spec.name, usedNames),
  }));

  const zipFiles: Record<string, Uint8Array> = {};

  const sheetOverrides = normalizedSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");

  zipFiles["[Content_Types].xml"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      sheetOverrides,
      "</Types>",
    ].join(""),
  );

  zipFiles["_rels/.rels"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
      "</Relationships>",
    ].join(""),
  );

  const sheetTags = normalizedSheets
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("");

  zipFiles["xl/workbook.xml"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      `<sheets>${sheetTags}</sheets>`,
      "</workbook>",
    ].join(""),
  );

  const relTags = normalizedSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join("");

  zipFiles["xl/_rels/workbook.xml.rels"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      relTags,
      `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
      "</Relationships>",
    ].join(""),
  );

  zipFiles["xl/styles.xml"] = strToU8(STYLES_XML);

  normalizedSheets.forEach((spec, idx) => {
    zipFiles[`xl/worksheets/sheet${idx + 1}.xml`] = buildWorksheetBytes(spec);
  });

  return zipSync(zipFiles, { level: 6 });
}

/**
 * Builds a styled 3-sheet ColumnFolio macro-free .xlsx workbook (Ledger Data,
 * Variance & KPI Summary, and Schema Atlas) ready for immediate client download.
 */
export function buildDatasetWorkbookBytes(
  dataset: ParsedDataset,
  profile: DatasetProfile,
  analysis: DeterministicAnalysis,
): Uint8Array {
  const exportRowLimit = Math.min(dataset.rows.length, MAX_XLSX_EXPORT_ROWS);
  const wasCapped = dataset.rows.length > MAX_XLSX_EXPORT_ROWS;
  const numericBodyRows: Array<Array<string | number>> = new Array(exportRowLimit);
  for (let r = 0; r < exportRowLimit; r += 1) {
    const row = dataset.rows[r];
    numericBodyRows[r] = row.map((cell, ci) => {
      const col = profile.columns[ci];
      if (!col || col.storageCode === "K" || !col.isNumeric) {
        return cell;
      }
      const trimmed = cell.trim();
      if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        return Number.isFinite(n) ? n : cell;
      }
      return cell;
    });
  }

  const summaryRows: Array<Array<string | number>> = [
    ...(wasCapped
      ? [
          [
            "Export Scope",
            "Ledger Data Row Window",
            `${exportRowLimit.toLocaleString()} of ${dataset.rows.length.toLocaleString()} rows`,
            "Capped for .xlsx Limits",
            "Exported top 100,000 rows to respect browser & Excel limits; use CSV export for full >100k row dumps.",
          ],
        ]
      : []),
    ...analysis.kpis.map((k) => [
      "KPI",
      k.label,
      k.formattedValue,
      k.deltaLabel,
      k.formulaNote,
    ]),
    ...analysis.bridgeSteps.map((s) => [
      "Bridge Step",
      s.label,
      s.value,
      s.runningTotal,
      s.detail,
    ]),
    ...analysis.hypotheses.map((h) => [
      "Driver Check",
      h.hypothesis,
      h.evidenceMetric,
      h.verdict,
      h.explanation,
    ]),
  ];

  const schemaRows: Array<Array<string | number>> = profile.columns.map((c) => [
    c.name,
    c.storageCode,
    c.sqlType,
    c.functionalRole,
    c.numericBehavior,
    c.aggregationRule,
    c.distinctCount,
    c.isNumeric ? Number(c.mean.toFixed(2)) : "",
    c.guardrailNote,
  ]);

  return writeMacroFreeXlsx([
    {
      name: "Ledger Data",
      headers: dataset.headers,
      rows: numericBodyRows,
      includeFooter: true,
    },
    {
      name: "ColumnFolio Summary",
      title: `${dataset.name} — Diagnostic Summary`,
      subtitle: `${analysis.primaryProblem.atlasCode} · Fingerprint ${analysis.fingerprintHash} · ${COLUMNFOLIO_EXPORT_FOOTER}`,
      headers: ["Section", "Metric / Driver", "Value", "Status / Running Total", "Detail"],
      rows: summaryRows,
      statusCol: 3,
      includeFooter: true,
    },
    {
      name: "Schema Atlas",
      title: "Columnar Storage Taxonomy (K · S · D · T · N · M · Q · R · B)",
      subtitle: `${profile.grainDescription} · ${profile.rowCount} rows × ${profile.columnCount} columns`,
      headers: [
        "Column",
        "Code",
        "SQL Type",
        "Functional Role",
        "Behavior",
        "Aggregation Rule",
        "Distinct",
        "Mean",
        "Guardrail Note",
      ],
      rows: schemaRows,
      includeFooter: true,
    },
  ]);
}
