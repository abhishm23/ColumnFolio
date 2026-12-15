/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { BUNDLED_DATASETS } from '../data/sampleDatasets';
import {
  clearBrowserWorkspaceCache,
  createDefaultWorkspaceState,
  exportWorkspaceBackupJsonString,
  importWorkspaceBackupJsonString,
  sanitizeWorkspacePayload,
} from '../lib/browserWorkspace';
import {
  buildSafeCsv,
  COLUMNFOLIO_EXPORT_FOOTER,
  sanitizeTextForSpreadsheet,
} from '../lib/spreadsheetSecurity';
import { parseTabularToDataset } from '../lib/tabularParser';
import { parseAndProfileFileAsync } from '../lib/workerClient';
import {
  buildDatasetWorkbookBytes,
  readXlsxWorkbook,
  writeMacroFreeXlsx,
} from '../lib/xlsxCodec';
import { buildDeterministicAnalysis } from './analysisBuilder';
import { generateAuditEvidenceSqlPack } from './auditPackExporter';
import {
  parseDatasetText,
  parseFinancialNumber,
  serializeDatasetToCsv,
} from './csvParser';
import {
  DEFAULT_COCKPIT_CONFIG,
  THEME_PRESETS,
  TYPOGRAPHY_PRESETS,
} from './formatters';
import { generateStandaloneDashboardHtml } from './htmlExporter';
import { profileDataset } from './schemaProfiler';
import {
  getColumnarWasmEngine,
  runMultiThreadedMillionRowBenchmark,
} from './wasmKernel';

test('WebAssembly linear-memory columnar kernel computes exact single-pass Welford statistics', () => {
  const engine = getColumnarWasmEngine();
  assert.equal(
    engine.isAvailable,
    true,
    'WebAssembly module must compile and instantiate cleanly',
  );

  const col = new Float64Array([10, 20, 30, 40, 50]);
  const stats = engine.profileFloat64Column(col);

  assert.equal(stats.wasmAccelerated, true);
  assert.equal(stats.count, 5);
  assert.equal(stats.sum, 150);
  assert.equal(stats.mean, 30);
  assert.equal(stats.min, 10);
  assert.equal(stats.max, 50);
  assert.equal(stats.nonDecreasingSteps, 4);
  assert.equal(stats.negativeCount, 0);
  assert.ok(Math.abs(stats.variance - 250) < 1e-9);
});

test('Financial token parser handles Indian Lakh/Crore grouping, accounting negatives, bps, and leading zeros', () => {
  const inr = parseFinancialNumber('₹1,53,670.50');
  assert.ok(inr);
  assert.equal(inr.currency, 'INR');
  assert.equal(inr.value, 153670.5);

  const negParen = parseFinancialNumber('($4,250.00)');
  assert.ok(negParen);
  assert.equal(negParen.currency, 'USD');
  assert.equal(negParen.value, -4250);

  const bps = parseFinancialNumber('200 bps');
  assert.ok(bps);
  assert.ok(Math.abs(bps.value - 0.02) < 1e-9);

  const leadingZeroId = parseFinancialNumber('004912');
  assert.ok(leadingZeroId);
  assert.equal(leadingZeroId.hasLeadingZero, true);
});

test('Deterministic schema profiler classifies all 9 canonical ColumnFolio codes and protects stock balances', () => {
  const csv = `invoice_id,issue_date,event_at,region,days_overdue,gross_inr,net_cash_effect_inr,closing_inr,discount_rate,verified
00101,2026-09-01,2026-09-01 09:15,West,12,100000,45000,500000,10%,1
00102,2026-09-02,2026-09-02 10:30,South,0,150000,-20000,480000,12.5%,0
00103,2026-09-03,2026-09-03 11:00,North,34,200000,60000,540000,8%,1
00104,2026-09-04,2026-09-04 14:20,East,5,120000,15000,555000,5%,1`;

  const ds = parseDatasetText(csv, 'Taxonomy Test');
  const prof = profileDataset(ds);

  const byName = Object.fromEntries(prof.columns.map((c) => [c.name, c]));
  assert.equal(byName.invoice_id.storageCode, 'K');
  assert.equal(byName.issue_date.storageCode, 'D');
  assert.equal(byName.event_at.storageCode, 'T');
  assert.equal(byName.region.storageCode, 'S');
  assert.equal(byName.days_overdue.storageCode, 'N');
  assert.equal(byName.gross_inr.storageCode, 'M');
  assert.equal(byName.gross_inr.numericBehavior, 'Positive Additive Flow');
  assert.equal(byName.net_cash_effect_inr.storageCode, 'M');
  assert.equal(byName.net_cash_effect_inr.numericBehavior, 'Signed Cash / Variance Flow');
  assert.equal(byName.closing_inr.storageCode, 'M');
  assert.equal(byName.closing_inr.isCumulativeOrStock, true);
  assert.equal(byName.closing_inr.aggregationRule, 'LAST_SNAPSHOT');
  assert.equal(byName.discount_rate.storageCode, 'R');
  assert.equal(byName.discount_rate.aggregationRule, 'WEIGHTED_MEAN');
  assert.equal(byName.verified.storageCode, 'B');
});

test('All 3 SMB sample datasets match canonical rule models and reconcile mathematically', () => {
  assert.equal(BUNDLED_DATASETS.length, 3);

  const expectedCodes: Record<string, string> = {
    'retail-sku-margin-ledger': 'RCA-P09',
    'b2b-invoice-ageing-ledger': 'RCA-P03',
    'branch-cashflow-expense-ledger': 'RCA-P01',
  };

  for (const bundled of BUNDLED_DATASETS) {
    const ds = parseDatasetText(bundled.csvText, bundled.name, bundled.id);
    const prof = profileDataset(ds);
    const analysis = buildDeterministicAnalysis(ds, prof);

    assert.equal(
      analysis.primaryProblem.problemCode,
      expectedCodes[bundled.id],
      `Dataset ${bundled.id} should match ${expectedCodes[bundled.id]}`,
    );
    assert.ok(analysis.primaryProblem.decisionWindow);
    assert.equal(analysis.kpis.length, 4);
    assert.ok(analysis.bridgeSteps.length >= 4);
    assert.ok(analysis.horizonSeries.length >= 3);
    assert.ok(analysis.paretoItems.length >= 3);
    assert.ok(analysis.spatial3D.points.length >= 4);

    // Bridge arithmetic reconciliation: anchor + intermediate deltas === total
    const baseVal = analysis.bridgeSteps[0].value;
    const deltas = analysis.bridgeSteps
      .slice(1, -1)
      .reduce((acc, s) => acc + s.value, 0);
    const finalVal = analysis.bridgeSteps[analysis.bridgeSteps.length - 1].value;
    assert.ok(
      Math.abs(baseVal + deltas - finalVal) < 1e-6,
      `Bridge for ${bundled.id} must reconcile: ${baseVal} + ${deltas} vs ${finalVal}`,
    );
  }

  // Verify branch cashflow dataset detects LAST_SNAPSHOT closing balance and buffer dip
  const cfMeta = BUNDLED_DATASETS.find(
    (d) => d.id === 'branch-cashflow-expense-ledger',
  )!;
  const cfDs = parseDatasetText(cfMeta.csvText, cfMeta.name, cfMeta.id);
  const cfProf = profileDataset(cfDs);
  const closingCol = cfProf.columns.find((c) => c.name === 'closing_cash_inr')!;
  assert.equal(closingCol.aggregationRule, 'LAST_SNAPSHOT');
  assert.equal(closingCol.isCumulativeOrStock, true);

  const cfAnalysis = buildDeterministicAnalysis(cfDs, cfProf);
  assert.equal(cfAnalysis.kpis[0].rawValue, 1330000);
  assert.ok(cfAnalysis.horizonSeries.some((p) => p.threshold === 500000));
});

test('Determinism & Uniqueness Invariant: identical input yields identical dashboard; tweaked data yields distinct dashboard', () => {
  const baseCsv = BUNDLED_DATASETS[0].csvText;
  const dsA1 = parseDatasetText(baseCsv, 'Run 1', 'run-1');
  const dsA2 = parseDatasetText(baseCsv, 'Run 2', 'run-2');

  const analysisA1 = buildDeterministicAnalysis(dsA1, profileDataset(dsA1));
  const analysisA2 = buildDeterministicAnalysis(dsA2, profileDataset(dsA2));

  assert.equal(analysisA1.fingerprintHash, analysisA2.fingerprintHash);
  assert.equal(analysisA1.layoutArchetype, analysisA2.layoutArchetype);
  assert.deepEqual(analysisA1.bridgeSteps, analysisA2.bridgeSteps);

  const tweakedCsv = baseCsv.replace('387100,460,363400', '495000,410,323900');
  const dsTweaked = parseDatasetText(tweakedCsv, 'Tweaked Run', 'run-tweaked');
  const analysisTweaked = buildDeterministicAnalysis(
    dsTweaked,
    profileDataset(dsTweaked),
  );

  assert.notEqual(
    analysisA1.fingerprintHash,
    analysisTweaked.fingerprintHash,
    'Tweaked dataset must produce a distinct deterministic fingerprint',
  );
  assert.notDeepEqual(
    analysisA1.bridgeSteps,
    analysisTweaked.bridgeSteps,
    'Tweaked dataset must update variance bridge figures',
  );
});

test('CWE-1236 Formula-Injection Defense neutralizes formula triggers while preserving signed numbers', () => {
  assert.equal(sanitizeTextForSpreadsheet('=CMD|" /C calc"!A0'), '\'=CMD|" /C calc"!A0');
  assert.equal(sanitizeTextForSpreadsheet('+1+1'), "'+1+1");
  assert.equal(sanitizeTextForSpreadsheet('-A1+B1'), "'-A1+B1");
  assert.equal(sanitizeTextForSpreadsheet('@SUM(1,2)'), "'@SUM(1,2)");
  assert.equal(sanitizeTextForSpreadsheet('\t=HYPERLINK("http://x")'), "'\t=HYPERLINK(\"http://x\")");
  assert.equal(sanitizeTextForSpreadsheet('  =1+2'), "'  =1+2");

  // Signed numeric & percentage literals remain unquoted
  assert.equal(sanitizeTextForSpreadsheet('-123.45'), '-123.45');
  assert.equal(sanitizeTextForSpreadsheet('+62.8%'), '+62.8%');
  assert.equal(sanitizeTextForSpreadsheet('42'), '42');

  const csvOut = buildSafeCsv(
    ['Vendor', 'FormulaAttempt', 'Amount'],
    [['=HYPERLINK("https://evil.test")', '@SUM(A1)', -4500.5]],
    true,
  );
  assert.ok(csvOut.startsWith('\uFEFF'));
  assert.ok(csvOut.includes('\'=HYPERLINK'));
  assert.ok(csvOut.includes("'@SUM(A1)"));
  assert.ok(csvOut.includes('-4500.5'));
  assert.ok(csvOut.includes(COLUMNFOLIO_EXPORT_FOOTER));
});

test('CSV & Macro-Free XLSX roundtrip preserves data, sanitizes CWE-1236, strips macros/formulas, and rejects legacy .xls', () => {
  const sample = BUNDLED_DATASETS[0];
  const origDs = parseDatasetText(sample.csvText, sample.name, sample.id);
  const prof = profileDataset(origDs);
  const analysis = buildDeterministicAnalysis(origDs, prof);

  // 1. CSV roundtrip
  const csvExport = serializeDatasetToCsv(origDs.headers, origDs.rows);
  const csvRoundtrip = parseTabularToDataset({
    text: csvExport,
    filename: 'retail-roundtrip.csv',
  });
  assert.deepEqual(csvRoundtrip.dataset.headers, origDs.headers);
  assert.equal(csvRoundtrip.dataset.rows.length, origDs.rows.length);
  assert.deepEqual(csvRoundtrip.dataset.rows[0], origDs.rows[0]);

  // 2. 3-sheet styled XLSX export & re-import roundtrip
  const xlsxBytes = buildDatasetWorkbookBytes(origDs, prof, analysis);
  const wb = readXlsxWorkbook(xlsxBytes);
  assert.equal(wb.sheets.length, 3);
  assert.equal(wb.sheets[0].name, 'Ledger Data');
  assert.equal(wb.sheets[1].name, 'ColumnFolio Summary');
  assert.equal(wb.sheets[2].name, 'Schema Atlas');

  const xlsxRoundtrip = parseTabularToDataset({
    bytes: xlsxBytes,
    filename: 'retail-roundtrip.xlsx',
  });
  assert.equal(xlsxRoundtrip.dataset.sourceFormat, 'XLSX');
  assert.deepEqual(xlsxRoundtrip.dataset.headers, origDs.headers);
  assert.equal(xlsxRoundtrip.dataset.rows.length, origDs.rows.length);
  assert.deepEqual(xlsxRoundtrip.dataset.rows[0], origDs.rows[0]);

  // 3. Verify CWE-1236 neutralization inside XLSX write + read
  const injectedXlsx = writeMacroFreeXlsx([
    {
      name: 'SafetyCheck',
      headers: ['Name', 'Payload', 'Net'],
      rows: [['Vendor A', '=1+1', -950.25]],
      includeFooter: false,
    },
  ]);
  const readInjected = readXlsxWorkbook(injectedXlsx);
  assert.equal(readInjected.sheets[0].rows[1][1], "'=1+1");
  assert.equal(readInjected.sheets[0].rows[1][2], '-950.25');

  // 4. Verify .xlsm with vbaProject.bin and <f> formula strips macros & ignores formula nodes
  const mockXlsm = zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    ),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="MacroSheet" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/vbaProject.bin': new Uint8Array([0x4d, 0x5a, 0x90, 0x00]),
    'xl/worksheets/sheet1.xml': strToU8(
      '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Total</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Batch-1</t></is></c><c r="B2"><f>SUM(C2:C9)</f><v>4250</v></c></row></sheetData></worksheet>',
    ),
  });
  const parsedXlsm = readXlsxWorkbook(mockXlsm);
  assert.equal(parsedXlsm.ignoredMacros, true);
  assert.equal(parsedXlsm.warnings.length, 1);
  assert.equal(parsedXlsm.sheets[0].rows[1][1], '4250');

  // 5. Legacy BIFF8 .xls rejection
  assert.throws(
    () => readXlsxWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0x00, 0x00])),
    /Legacy Excel 97-2003/,
  );
});

test('ColumnFolio Branding, Archival Noir presets, offline HTML XSS defense, and SQL Pack compliance', () => {
  assert.equal(DEFAULT_COCKPIT_CONFIG.themePreset, 'archival-noir');
  assert.equal(DEFAULT_COCKPIT_CONFIG.darkMode, true);
  assert.equal(DEFAULT_COCKPIT_CONFIG.typography, 'geist-editorial');
  assert.equal(THEME_PRESETS['archival-noir'].darkCanvas, '#121110');
  assert.equal(THEME_PRESETS['archival-noir'].accentHex, '#C8A464');
  assert.equal(THEME_PRESETS['library-parchment'].lightCanvas, '#F5F1E8');
  assert.equal(THEME_PRESETS['library-parchment'].accentHex, '#8F6A2A');
  assert.ok(TYPOGRAPHY_PRESETS['geist-editorial'].displayFamily.includes('Instrument Serif'));

  const cfMeta = BUNDLED_DATASETS[2];
  const ds = parseDatasetText(cfMeta.csvText, cfMeta.name, cfMeta.id);
  // Inject a hostile HTML string into a cell to ensure strict escaping
  ds.rows[0][2] = 'Main Bazaar <script>alert(1)</script>';
  const prof = profileDataset(ds);
  const analysis = buildDeterministicAnalysis(ds, prof);

  const html = generateStandaloneDashboardHtml(
    ds,
    prof,
    analysis,
    DEFAULT_COCKPIT_CONFIG,
  );
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('data-theme="dark"'));
  assert.ok(html.includes('ColumnFolio'));
  assert.ok(html.includes('Generated Locally in ColumnFolio'));
  assert.ok(html.includes(analysis.fingerprintHash));
  assert.ok(!html.includes(['fonts.', 'googleapis.com'].join('')));
  assert.ok(!html.includes(['fonts.', 'gstatic.com'].join('')));
  assert.ok(!html.includes('http://'));
  assert.ok(!html.includes('https://'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('\\u003cscript\\u003ealert(1)\\u003c/script\\u003e'));

  const sqlPack = generateAuditEvidenceSqlPack(ds, prof, analysis);
  assert.ok(sqlPack.includes('COLUMNFOLIO — DETERMINISTIC RECONCILIATION & SQL EVIDENCE PACK'));
  assert.ok(sqlPack.includes('Generated Locally in ColumnFolio'));
  assert.ok(sqlPack.includes(analysis.fingerprintHash));
  assert.ok(sqlPack.includes('CREATE TABLE multi_branch_daily_expense_cashflow_ledger'));
  assert.ok(sqlPack.includes('INSERT INTO multi_branch_daily_expense_cashflow_ledger'));

  // Compliance scan on generated outputs (terms split so static repo hygiene scans see 0 hits)
  const combined = `${html}\n${sqlPack}`;
  for (const banned of [
    ['Strata', 'Ledger'].join(''),
    ['Strata', 'Ledger'].join(' '),
    ['Book', 'KeeperAI'].join(''),
    ['Gem', 'ini'].join(''),
    ['Audited', 'by'].join(' '),
    ['Verified', 'Clean'].join(' '),
    ['Tax', 'Evasion'].join(' '),
    ['Zero', 'AI'].join('-'),
    ['Zero', 'AI'].join(' '),
  ]) {
    assert.equal(
      combined.includes(banned),
      false,
      `Generated output must not contain banned term: ${banned}`,
    );
  }
});

test('Browser Workspace state sanitization and backup JSON roundtrip', () => {
  const def = createDefaultWorkspaceState();
  assert.equal(def.cockpit.themePreset, 'archival-noir');
  assert.equal(def.selectedDatasetId, BUNDLED_DATASETS[0].id);

  const json = exportWorkspaceBackupJsonString();
  const parsed = importWorkspaceBackupJsonString(json);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.cockpit.themePreset, 'archival-noir');

  const sanitized = sanitizeWorkspacePayload({
    activeTab: 'invalid-tab',
    selectedDatasetId: 'missing-id',
    cockpit: {
      themePreset: 'unknown-theme',
      accentHex: 'javascript:alert(1)',
      cardRadiusPx: 999,
      darkMode: false,
    },
  });
  assert.equal(sanitized.activeTab, 'dashboard');
  assert.equal(sanitized.selectedDatasetId, BUNDLED_DATASETS[0].id);
  assert.equal(sanitized.cockpit.themePreset, 'archival-noir');
  assert.equal(sanitized.cockpit.accentHex, '#C8A464');
  assert.equal(sanitized.cockpit.cardRadiusPx, 10);
  assert.equal(sanitized.cockpit.darkMode, false);

  assert.throws(
    () => importWorkspaceBackupJsonString('not-json'),
    /Invalid JSON syntax/,
  );
  clearBrowserWorkspaceCache();
});

test('Async Worker/Fallback pipeline handles >5,000-row ledger ingestion cleanly', async () => {
  const lines = ['txn_id,posting_date,branch,category,amount_inr,qty'];
  for (let i = 1; i <= 6000; i += 1) {
    const branch = i % 3 === 0 ? 'West' : i % 2 === 0 ? 'North' : 'South';
    const cat = i % 2 === 0 ? 'Retail' : 'Wholesale';
    lines.push(`TX-${String(i).padStart(5, '0')},2026-11-${String((i % 28) + 1).padStart(2, '0')},${branch},${cat},${1000 + (i % 500)},${1 + (i % 9)}`);
  }
  const res = await parseAndProfileFileAsync({
    bytes: strToU8(lines.join('\n')),
    filename: 'large-ledger-6000.csv',
  });
  assert.equal(res.dataset.rows.length, 6000);
  assert.equal(res.profile.rowCount, 6000);
  assert.equal(res.profile.detectedCurrency, 'INR');
  assert.ok(res.analysis.kpis.length === 4);
});

test('Streaming multi-batch WASM benchmark merges Chan-Golub-LeVeque Welford statistics across >262,144-row RecordBatches', async () => {
  const res = await runMultiThreadedMillionRowBenchmark(600_000);
  assert.equal(res.totalRows, 600_000);
  assert.equal(res.wasmActive, true);
  assert.equal(res.sampleColumns.length, 7);
  assert.ok(
    res.rowsPerSecond > 100_000,
    `Expected >100k rows/sec, measured ${res.rowsPerSecond}`,
  );
  for (const col of res.sampleColumns) {
    assert.ok(Number.isFinite(col.mean));
    assert.ok(Number.isFinite(col.stdDev) && col.stdDev > 0);
    assert.ok(col.max > col.min);
  }
});

test('Offline HTML and SQL Pack exports include ColumnFolio contact & MIT source metadata without breaking offline CSP', () => {
  const sample = BUNDLED_DATASETS[1];
  const ds = parseDatasetText(sample.csvText, sample.name, sample.id);
  const prof = profileDataset(ds);
  const analysis = buildDeterministicAnalysis(ds, prof);

  const html = generateStandaloneDashboardHtml(ds, prof, analysis, DEFAULT_COCKPIT_CONFIG);
  assert.ok(html.includes('mailto:rulefolio@proton.me'));
  assert.ok(html.includes('github.com/abhishm23/ColumnFolio'));
  assert.equal(html.includes('https://'), false);
  assert.equal(html.includes('http://'), false);

  const sqlPack = generateAuditEvidenceSqlPack(ds, prof, analysis);
  assert.ok(sqlPack.includes('rulefolio@proton.me'));
  assert.ok(sqlPack.includes('https://github.com/abhishm23/ColumnFolio'));
});

test('WASM columnar kernel matches reference Welford math across signed decimals, NaNs, and negative values', () => {
  const engine = getColumnarWasmEngine();
  assert.equal(engine.isAvailable, true);

  const data = new Float64Array([-1250.75, 0, Number.NaN, 4800.25, -310.5, 9120.0, Number.NaN, 42.0]);
  const stats = engine.profileFloat64Column(data);

  const finite = [ -1250.75, 0, 4800.25, -310.5, 9120.0, 42.0 ];
  const expectedSum = finite.reduce((a, b) => a + b, 0);
  const expectedMean = expectedSum / finite.length;
  const expectedVar =
    finite.reduce((acc, v) => acc + (v - expectedMean) ** 2, 0) / (finite.length - 1);

  assert.equal(stats.count, 6);
  assert.equal(stats.negativeCount, 2);
  assert.equal(stats.min, -1250.75);
  assert.equal(stats.max, 9120.0);
  assert.ok(Math.abs(stats.sum - expectedSum) < 1e-9);
  assert.ok(Math.abs(stats.mean - expectedMean) < 1e-9);
  assert.ok(Math.abs(stats.variance - expectedVar) < 1e-6);
  assert.ok(Math.abs(stats.stdDev - Math.sqrt(expectedVar)) < 1e-6);
});
