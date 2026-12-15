/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Client-side security & export sanitization helpers for ColumnFolio.
 * - CWE-1236 Formula-Injection Neutralization (preserving signed numeric literals)
 * - Strict XML & HTML escaping
 * - Client-only Blob download trigger (zero network calls)
 */

export const COLUMNFOLIO_EXPORT_FOOTER =
  "Generated Locally in ColumnFolio (Diagnostic Draft — Not a Statutory Audit). Verify figures independently before business or portal use.";

const NUMERIC_LITERAL_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?%?$/;
const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) on text cells by prefixing `'`
 * when leading characters start with =, +, -, @, \t, or \r, while preserving plain
 * signed numeric or percentage literals like "-123.45", "+62.8%", or "42".
 */
export function sanitizeTextForSpreadsheet(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const s = String(raw);
  if (s.length === 0) return "";
  const trimmed = s.trim();
  if (NUMERIC_LITERAL_RE.test(trimmed)) {
    return s;
  }
  const trimmedStart = s.trimStart();
  if (FORMULA_TRIGGER_RE.test(s) || FORMULA_TRIGGER_RE.test(trimmedStart)) {
    return `'${s}`;
  }
  return s;
}

/**
 * Formats a single CSV cell with CWE-1236 neutralization and RFC-4180 quoting.
 */
export function formatCsvCell(
  val: string | number | boolean | null | undefined,
): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "number") {
    return Number.isFinite(val) ? String(val) : "";
  }
  if (typeof val === "boolean") {
    return val ? "TRUE" : "FALSE";
  }
  const safe = sanitizeTextForSpreadsheet(val);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Builds a UTF-8 BOM CWE-1236-safe CSV string so spreadsheet apps render ₹ cleanly.
 */
export function buildSafeCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  includeFooter = true,
): string {
  const lines: string[] = [];
  lines.push(headers.map((h) => formatCsvCell(h)).join(","));
  for (const row of rows) {
    lines.push(row.map((cell) => formatCsvCell(cell)).join(","));
  }
  if (includeFooter) {
    lines.push("");
    lines.push(formatCsvCell(COLUMNFOLIO_EXPORT_FOOTER));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

/**
 * Strictly escapes XML special characters (&, <, >, ", ').
 */
export function escapeXml(raw: unknown): string {
  const s = (raw === null || raw === undefined ? "" : String(raw)).replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,
    "",
  );
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Strictly escapes HTML special characters (&, <, >, ", ', `).
 */
export function escapeHtml(raw: unknown): string {
  const s = raw === null || raw === undefined ? "" : String(raw);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

/**
 * Triggers a 100% client-side browser download using a local Blob URL (zero network calls).
 */
export function triggerBlobDownload(
  bytesOrText: Uint8Array | string,
  filename: string,
  mimeType: string,
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const part: BlobPart =
    typeof bytesOrText === "string"
      ? bytesOrText
      : new Uint8Array(bytesOrText);
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
