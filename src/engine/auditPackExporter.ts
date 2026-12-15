/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Deterministic Diagnostic Dossier & Reproducible SQL Evidence Pack Exporter
 *
 * Produces a self-contained `.sql` diagnostic & data-engineering script containing:
 *   1. Dataset provenance, deterministic structural hash, and matched rule metadata
 *   2. Exact 9-code (`K/S/D/T/N/M/Q/R/B`) SQL DDL schema preserving leading-zero keys & decimal precision
 *   3. Column-by-column Welford statistical profile and anti-double-counting aggregation rules
 *   4. Root-cause variance bridge summary and hypothesis verdicts as structured SQL comments
 *   5. Normalized `INSERT INTO` sample/full batch records + executable SQL verification query
 */

import { isNullLike, parseFinancialNumber } from './csvParser';
import {
  DatasetProfile,
  DeterministicAnalysis,
  ParsedDataset,
} from './types';

function sanitizeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `col_${cleaned}` : cleaned;
}

function escapeSqlLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function cleanSqlComment(val: string): string {
  return val.replace(/[\r\n\u0000]+/g, ' ');
}

export function generateAuditEvidenceSqlPack(
  dataset: ParsedDataset,
  profile: DatasetProfile,
  analysis: DeterministicAnalysis,
  slicerFilters: Record<string, string> = {},
): string {
  const tableName = sanitizeIdentifier(dataset.name, 'ledger_audit_table');
  const activeFilters = Object.entries(slicerFilters)
    .filter(([, v]) => v && v !== 'ALL')
    .map(([k, v]) => `${cleanSqlComment(k)} = ${cleanSqlComment(v)}`);

  const usedColIds = new Set<string>();
  const ddlColNames = profile.columns.map((col, idx) => {
    const base = sanitizeIdentifier(col.name, `col_${idx + 1}`);
    let candidate = base;
    let suffix = 2;
    while (usedColIds.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    usedColIds.add(candidate);
    return candidate;
  });

  const lines: string[] = [];
  lines.push('-- ============================================================================');
  lines.push('-- COLUMNFOLIO — DETERMINISTIC RECONCILIATION & SQL EVIDENCE PACK');
  lines.push('-- Diagnostic Draft — Not a Statutory Audit. Verify figures independently.');
  lines.push('-- ============================================================================');
  lines.push(`-- Dataset Name         : ${cleanSqlComment(dataset.name)}`);
  lines.push(`-- Structural & Data ID : ${cleanSqlComment(analysis.fingerprintHash)}`);
  lines.push(`-- Matched Canon        : ${cleanSqlComment(analysis.primaryProblem.atlasCode)}`);
  lines.push(`-- Domain Chapter       : ${cleanSqlComment(analysis.primaryProblem.chapter)}`);
  if (analysis.primaryProblem.decisionWindow) {
    lines.push(`-- Decision Window      : ${cleanSqlComment(analysis.primaryProblem.decisionWindow)}`);
  }
  lines.push(`-- Canonical Schemas    : ${cleanSqlComment(analysis.primaryProblem.canonicalSchemas.join(', '))}`);
  lines.push(`-- Grain Specification  : ${cleanSqlComment(profile.grainDescription)}`);
  lines.push(`-- Rows / Columns       : ${profile.rowCount} rows × ${profile.columnCount} columns (${profile.completenessPct.toFixed(2)}% complete)`);
  lines.push(
    `-- Active Slicers       : ${activeFilters.length > 0 ? activeFilters.join(' AND ') : 'None (Full Ledger Scope)'}`,
  );
  lines.push('-- Verification Mode    : 100% Deterministic Welford / Rule-Based (Browser-Local)');
  lines.push('-- Open-Source MIT      : https://github.com/abhishm23/ColumnFolio');
  lines.push('-- Suggestions/Contact  : rulefolio@proton.me');
  lines.push('-- ============================================================================');
  lines.push('');

  lines.push('-- 1. EXECUTIVE ROOT-CAUSE FINDING & VARIANCE BRIDGE');
  lines.push(`-- Headline: ${cleanSqlComment(analysis.headlineFinding)}`);
  lines.push(`-- Summary : ${cleanSqlComment(analysis.executiveSummary)}`);
  lines.push('--');
  lines.push(`-- Variance Bridge (${cleanSqlComment(analysis.bridgeTitle)}):`);
  for (const step of analysis.bridgeSteps) {
    const sign = step.value >= 0 ? '+' : '';
    lines.push(
      `--   [${step.stepType.toUpperCase().padEnd(8, ' ')}] ${cleanSqlComment(step.label).padEnd(28, ' ')} : ${sign}${step.value.toFixed(2)} (Running: ${step.runningTotal.toFixed(2)}) -- ${cleanSqlComment(step.detail)}`,
    );
  }
  lines.push('');

  lines.push('-- 2. ROOT-CAUSE HYPOTHESIS VERDICTS');
  for (const h of analysis.hypotheses) {
    lines.push(`--   * [${h.verdict}] ${cleanSqlComment(h.hypothesis)} -> Evidence: ${cleanSqlComment(h.evidenceMetric)}`);
  }
  lines.push('');

  lines.push('-- 3. GRAIN & ANTI-DOUBLE-COUNTING GUARDRAILS');
  lines.push(`--   * Primary Rule: ${cleanSqlComment(analysis.primaryProblem.antiSlopGrainRule)}`);
  for (const g of profile.guardrails) {
    lines.push(`--   * ${cleanSqlComment(g)}`);
  }
  lines.push('');

  lines.push('-- 4. CANONICAL 9-CODE SCHEMA DDL (K · S · D · T · N · M · Q · R · B)');
  lines.push(`DROP TABLE IF EXISTS ${tableName};`);
  lines.push(`CREATE TABLE ${tableName} (`);
  const colDefs = profile.columns.map((col, idx) => {
    const colId = ddlColNames[idx];
    const statsNote = col.isNumeric
      ? `mean=${col.mean.toFixed(2)}, sd=${col.stdDev.toFixed(2)}, min=${col.min.toFixed(2)}, max=${col.max.toFixed(2)}, rule=${col.aggregationRule}`
      : `distinct=${col.distinctCount}, nulls=${col.nullCount}, rule=${col.aggregationRule}`;
    const comma = idx < profile.columns.length - 1 ? ',' : '';
    return `  ${colId.padEnd(26, ' ')} ${col.sqlType.padEnd(16, ' ')}${comma} -- [${col.storageCode}] ${cleanSqlComment(col.functionalRole)} (${cleanSqlComment(statsNote)})`;
  });
  lines.push(...colDefs);
  lines.push(');');
  lines.push('');

  // Normalized seed batch (capped at 250 rows so multi-million-row files remain lightweight audit packs)
  const exportRows = dataset.rows.slice(0, 250);
  if (exportRows.length > 0) {
    lines.push(
      `-- 5. NORMALIZED LEDGER SEED RECORDS (${exportRows.length} of ${dataset.rows.length} rows embedded)`,
    );
    const colNames = ddlColNames.join(', ');

    for (const row of exportRows) {
      const formattedCells = profile.columns.map((col) => {
        const raw = (row[col.index] ?? '').trim();
        if (raw === '' || isNullLike(raw)) {
          return 'NULL';
        }
        // Preserve leading zeros strictly as string literals for 'K' keys!
        if (col.storageCode === 'K' || !col.isNumeric) {
          return escapeSqlLiteral(raw);
        }
        const parsed = parseFinancialNumber(raw);
        if (!parsed || !Number.isFinite(parsed.value)) {
          return 'NULL';
        }
        const finalNum = parsed.isPercentage ? parsed.value / 100 : parsed.value;
        return String(finalNum);
      });
      lines.push(`INSERT INTO ${tableName} (${colNames}) VALUES (${formattedCells.join(', ')});`);
    }
    lines.push('');
  }

  lines.push('-- 6. REPRODUCIBLE VERIFICATION QUERY');
  lines.push(
    analysis.verificationSql.replace(
      /\b(ledger_table|ar_ledger|subscription_ledger|ap_three_way_ledger|plant_slot_ledger|cash_bridge_ledger|cashflow_ledger|uploaded_dataset)\b/g,
      tableName,
    ),
  );
  lines.push('');
  lines.push('-- Generated Locally in ColumnFolio (Diagnostic Draft — Not a Statutory Audit).');
  lines.push('-- Source (MIT): https://github.com/abhishm23/ColumnFolio | Contact: rulefolio@proton.me');
  lines.push('');

  return lines.join('\n');
}
