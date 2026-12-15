/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * White-Box Unit, Boundary, Regression, Security & Scalability Stress Tests
 * for ColumnFolio's browser-local engine, OOXML codec, WASM kernel, exporters,
 * and workspace persistence modules.
 */

import assert from 'node:assert/strict';
import vm from 'node:vm';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  clearBrowserWorkspaceCache,
  createDefaultWorkspaceState,
  getWorkspaceSnapshot,
  importWorkspaceBackupJsonString,
  restoreCustomDatasetFromSnapshot,
  sanitizeWorkspacePayload,
  saveCustomDatasetToWorkspace,
  WORKSPACE_STORAGE_KEY,
  writeWorkspaceState,
} from '../lib/browserWorkspace';
import {
  buildSafeCsv,
  escapeXml,
  sanitizeTextForSpreadsheet,
} from '../lib/spreadsheetSecurity';
import { parseTabularToDataset } from '../lib/tabularParser';
import {
  analyzeOnlyAsync,
  parseAndProfileFileAsync,
} from '../lib/workerClient';
import {
  buildDatasetWorkbookBytes,
  readXlsxWorkbook,
  writeMacroFreeXlsx,
} from '../lib/xlsxCodec';
import { BUNDLED_DATASETS } from '../data/sampleDatasets';
import { buildDeterministicAnalysis } from './analysisBuilder';
import { generateAuditEvidenceSqlPack } from './auditPackExporter';
import {
  parseDatasetBytes,
  parseDatasetText,
  parseFinancialNumber,
} from './csvParser';
import {
  DEFAULT_COCKPIT_CONFIG,
  formatMetricValue,
} from './formatters';
import { generateStandaloneDashboardHtml } from './htmlExporter';
import { profileDataset } from './schemaProfiler';
import {
  getColumnarWasmEngine,
  runMultiThreadedMillionRowBenchmark,
} from './wasmKernel';

// ---------------------------------------------------------------------------
// 1. Structural & CSV Boundary Matrix
// ---------------------------------------------------------------------------

test('CSV parser handles empty, whitespace-only, header-only, 1-row, 1-column, and 120-column wide inputs', async (t) => {
  await t.test('empty & whitespace-only inputs produce empty dataset safely', () => {
    const emptyDs = parseDatasetText('', 'Empty');
    assert.equal(emptyDs.headers.length, 0);
    assert.equal(emptyDs.rows.length, 0);
    const emptyProf = profileDataset(emptyDs);
    const emptyAnalysis = buildDeterministicAnalysis(emptyDs, emptyProf);
    assert.equal(emptyProf.rowCount, 0);
    assert.equal(emptyAnalysis.spatial3D.points.length, 0);

    const wsDs = parseDatasetText('   \r\n  \n\t  ', 'Whitespace');
    assert.equal(wsDs.headers.length, 0);
    assert.equal(wsDs.rows.length, 0);
  });

  await t.test('header-only (0 data rows), 1-row, and 1-column inputs profile cleanly', () => {
    const hdrOnly = parseDatasetText('invoice_id,amount_inr\n', 'HeaderOnly');
    assert.deepEqual(hdrOnly.headers, ['invoice_id', 'amount_inr']);
    assert.equal(hdrOnly.rows.length, 0);
    const hdrAnalysis = buildDeterministicAnalysis(hdrOnly, profileDataset(hdrOnly));
    assert.equal(hdrAnalysis.kpis.length, 4);

    const oneRow = parseDatasetText('sku,qty,amount_inr\nSKU-1,5,1250', 'OneRow');
    assert.equal(oneRow.rows.length, 1);
    const oneRowProf = profileDataset(oneRow);
    assert.equal(oneRowProf.columns[2].stdDev, 0);

    const oneCol = parseDatasetText('amount_inr\n100\n200\n300', 'OneCol');
    assert.equal(oneCol.headers.length, 1);
    assert.equal(oneCol.rows.length, 3);
    const oneColAnalysis = buildDeterministicAnalysis(oneCol, profileDataset(oneCol));
    assert.equal(oneColAnalysis.kpis.length, 4);
  });

  await t.test('120-column wide dataset parses & profiles cleanly', () => {
    const wideHeaders = Array.from({ length: 120 }, (_, i) =>
      i === 0 ? 'record_id' : `metric_${i + 1}`,
    );
    const wideRow1 = wideHeaders.map((_, i) => (i === 0 ? 'REC-01' : String((i + 1) * 10)));
    const wideRow2 = wideHeaders.map((_, i) => (i === 0 ? 'REC-02' : String((i + 1) * 20)));
    const wideCsv = `${wideHeaders.join(',')}\n${wideRow1.join(',')}\n${wideRow2.join(',')}`;
    const wideDs = parseDatasetText(wideCsv, 'Wide120');
    assert.equal(wideDs.headers.length, 120);
    assert.equal(wideDs.rows[0].length, 120);
    const wideProf = profileDataset(wideDs);
    assert.equal(wideProf.columnCount, 120);
  });
});

test('CSV parser handles corrupt quotes, leading-space quotes, ragged rows, CR/LF/CRLF, BOM, unicode/emoji, duplicate/blank headers, and NUL bytes', async (t) => {
  await t.test('UTF-8 BOM, mixed CRLF/LF/CR, unicode/emoji, ragged rows, and unclosed trailing quote', () => {
    const messyCsv =
      '\uFEFFid,party_📊,amount_inr\r\n' +
      '001,"Kala & Co, 🚀",1000\r' +
      '002,OnlyTwoCells\n' +
      '003,Beta,2500,ExtraIgnoredCell\r\n' +
      '004,"UnclosedQuoteValue,3000';

    const ds = parseDatasetText(messyCsv, 'CorruptMessy');
    assert.deepEqual(ds.headers, ['id', 'party_📊', 'amount_inr']);
    assert.equal(ds.rows[0][1], 'Kala & Co, 🚀');
    assert.equal(ds.rows[1].length, 3);
    assert.equal(ds.rows[1][2], '');
    assert.equal(ds.rows[2].length, 3);
    assert.equal(ds.rows[2][2], '2500');
    assert.ok(ds.rows[3][1].includes('UnclosedQuoteValue'));
  });

  await t.test('standalone CR-only line endings detect delimiter accurately', () => {
    const crOnly = 'id;branch;amount_inr\r1;West;500\r2;East;900\r3;North;1200';
    const crDs = parseDatasetText(crOnly, 'CROnly');
    assert.equal(crDs.sourceFormat, 'SEMICOLON');
    assert.deepEqual(crDs.headers, ['id', 'branch', 'amount_inr']);
    assert.equal(crDs.rows.length, 3);
  });

  await t.test('leading whitespace before quoted field preserves quoted commas', () => {
    const spacedQuote = 'id,vendor,amount\n1, "Acme, Corp", 1500';
    const sqDs = parseDatasetText(spacedQuote, 'SpacedQuote');
    assert.equal(sqDs.rows[0].length, 3);
    assert.equal(sqDs.rows[0][1], 'Acme, Corp');
    assert.equal(sqDs.rows[0][2], '1500');
  });

  await t.test('duplicate and colliding blank CSV headers are deduplicated', () => {
    const dupCsv = 'amount,amount,,column_3\n100,200,x,y';
    const dupDs = parseDatasetText(dupCsv, 'DupHeaders');
    assert.equal(
      new Set(dupDs.headers).size,
      dupDs.headers.length,
      `Duplicate headers found: ${dupDs.headers.join(', ')}`,
    );
  });

  await t.test('NUL bytes in CSV cells are stripped when exporting OOXML .xlsx', () => {
    const nulCsv = 'name,note\nAlpha,"bad\u0000byte"';
    const nulDs = parseDatasetText(nulCsv, 'NulTest');
    const nulProf = profileDataset(nulDs);
    const nulAnalysis = buildDeterministicAnalysis(nulDs, nulProf);
    const xlsxBytes = buildDatasetWorkbookBytes(nulDs, nulProf, nulAnalysis);
    const unzipped = unzipSync(xlsxBytes);
    const sheet1Xml = strFromU8(unzipped['xl/worksheets/sheet1.xml']);
    assert.equal(
      sheet1Xml.includes('\u0000'),
      false,
      'Exported OOXML worksheet must strip XML 1.0 illegal NUL bytes',
    );
  });
});

test('JSON dataset parser discovers late keys beyond row 100 and avoids Object.prototype leaks', async (t) => {
  const records: Record<string, unknown>[] = Array.from({ length: 105 }, (_, i) => ({
    id: i + 1,
    amount: (i + 1) * 10,
  }));
  records[102] = { id: 103, amount: 1030, late_remark: 'Found at 103' };
  records[0] = { id: 1, amount: 10, toString: 'CustomLabel' };

  const jsonDs = parseDatasetText(JSON.stringify(records), 'LateKeysJSON');

  await t.test('discovers keys introduced after row 100', () => {
    assert.ok(
      jsonDs.headers.includes('late_remark'),
      'JSON parser must include keys introduced after row 100',
    );
  });

  await t.test('does not leak Object.prototype methods for missing object keys', () => {
    const toStrCol = jsonDs.headers.indexOf('toString');
    assert.ok(toStrCol >= 0);
    assert.equal(
      jsonDs.rows[1][toStrCol],
      '',
      'Missing property on row 2 must not leak Object.prototype.toString',
    );
  });
});

// ---------------------------------------------------------------------------
// 2. Numeric & Financial Extremes + Profiler Taxonomy Edge Cases
// ---------------------------------------------------------------------------

test('Financial number parser handles 0, -0, NaN, Infinity, scientific notation, currencies, bps, %, Lakh/Crore, and leading zeros', async (t) => {
  await t.test('zero, -0, NaN, Infinity, currencies, bps, %, and leading zeros', () => {
    const zero = parseFinancialNumber('0');
    assert.ok(zero && zero.value === 0 && !zero.hasLeadingZero);

    const negZero = parseFinancialNumber('-0');
    assert.ok(negZero && Object.is(negZero.value, 0));

    assert.equal(parseFinancialNumber('NaN'), null);
    assert.equal(parseFinancialNumber('Infinity'), null);
    assert.equal(parseFinancialNumber('-Infinity'), null);

    const parenInr = parseFinancialNumber('(1,23,450.75)');
    assert.ok(parenInr);
    assert.equal(parenInr.value, -123450.75);

    const usd = parseFinancialNumber('$1,250.50');
    assert.ok(usd && usd.currency === 'USD' && usd.value === 1250.5);

    const eur = parseFinancialNumber('€999.25');
    assert.ok(eur && eur.currency === 'EUR' && eur.value === 999.25);

    const gbp = parseFinancialNumber('£450.00');
    assert.ok(gbp && gbp.currency === 'GBP' && gbp.value === 450);

    const bps = parseFinancialNumber('250 bps');
    assert.ok(bps && bps.isBasisPoints && Math.abs(bps.value - 0.025) < 1e-12);

    const pct = parseFinancialNumber('12.5%');
    assert.ok(pct && pct.isPercentage && pct.value === 12.5);

    const lz = parseFinancialNumber('00042');
    assert.ok(lz && lz.hasLeadingZero && lz.value === 42);

    const plain42 = parseFinancialNumber('42');
    assert.ok(plain42 && !plain42.hasLeadingZero && plain42.value === 42);
  });

  await t.test('scientific notation 1e15 and -1e15 parse accurately', () => {
    const sciPos = parseFinancialNumber('1e15');
    assert.ok(sciPos, 'Scientific notation 1e15 must parse');
    assert.equal(sciPos.value, 1e15);

    const sciNeg = parseFinancialNumber('-1e15');
    assert.ok(sciNeg, 'Scientific notation -1e15 must parse');
    assert.equal(sciNeg.value, -1e15);
  });

  await t.test('ratio formatter scales ratios > 2.5 cleanly (e.g. 300% inflow cover = 3.0)', () => {
    assert.equal(formatMetricValue(3.0, { isRatio: true }), '300.0%');
  });
});

test('Schema profiler handles all-null column, constant stdDev=0 column, leading-zero keys vs numbers, and mixed date+timestamp formats', async (t) => {
  const csv = [
    'code_id,numeric_qty,all_null,const_fee_inr,event_dt',
    '00042,42,,500,2026-09-01',
    '00043,43,na,500,2026-09-02 10:15',
    '00044,44,null,500,2026-09-03',
    '00045,45,-,500,2026-09-04 18:45',
    '00046,46,N/A,500,2026-09-05',
    '00047,47,,500,2026-09-06 08:00',
  ].join('\n');

  const ds = parseDatasetText(csv, 'EdgeColumns');
  const prof = profileDataset(ds);
  const byName = Object.fromEntries(prof.columns.map((c) => [c.name, c]));

  await t.test('all-null and constant stdDev=0 columns classify properly', () => {
    assert.equal(byName.code_id.storageCode, 'K');
    assert.equal(byName.numeric_qty.isNumeric, true);
    assert.equal(byName.all_null.isNumeric, false);
    assert.equal(byName.all_null.validCount, 0);
    assert.equal(byName.all_null.nullCount, 6);

    assert.equal(byName.const_fee_inr.isNumeric, true);
    assert.equal(byName.const_fee_inr.stdDev, 0);
    assert.equal(byName.const_fee_inr.isCumulativeOrStock, false);
  });

  await t.test('mixed ISO date and ISO timestamp formats in one column classify as temporal (D or T)', () => {
    assert.ok(
      byName.event_dt.storageCode === 'T' || byName.event_dt.storageCode === 'D',
      `Expected temporal code D or T for mixed dates+timestamps, got ${byName.event_dt.storageCode}`,
    );
  });
});

// ---------------------------------------------------------------------------
// 3. OOXML (.xlsx/.xlsm), Excel 1900 Date Boundary, ZIP-Bomb & CWE-1236
// ---------------------------------------------------------------------------

test('OOXML reader handles Excel 1900 leap-year boundary, empty shared-string cells, self-closing tags, 1-col sheets, corrupt ZIP & ZIP-bomb cap', async (t) => {
  await t.test('rejects corrupt ZIP, legacy BIFF8 .xls, plain non-xlsx ZIP, and oversized ZIP bomb', () => {
    assert.throws(
      () => readXlsxWorkbook(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xff, 0x00, 0x01])),
      /Could not unpack \.xlsx archive/,
    );

    assert.throws(
      () => readXlsxWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
      /Legacy Excel 97-2003/,
    );

    const plainZip = zipSync({ 'hello.txt': strToU8('not an xlsx') });
    assert.throws(
      () => readXlsxWorkbook(plainZip),
      /not a valid \.xlsx workbook/,
    );

    const largeBuf = new Uint8Array(2 * 1024 * 1024);
    const compressedBomb = zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/worksheets/sheet1.xml': largeBuf,
    });
    assert.throws(
      () => readXlsxWorkbook(compressedBomb, 1024 * 1024),
      /browser limit/,
    );
  });

  const ooxmlEdge = zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dates" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/styles.xml': strToU8(
      '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    ),
    'xl/sharedStrings.xml': strToU8(
      '<sst><si><t>ShouldNotAppearInEmptyCell</t></si><si><t/><t>JoinedRichText</t></si></sst>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" s="1"><v>59</v></c><c r="C1" s="1"><v>60</v></c><c r="D1" s="1"><v>61</v></c></row>' +
        '<row r="2"/>' +
        '<row r="3"><c r="A3" t="inlineStr"><is><t>Row3Ok</t></is></c><c r="B3" t="s"/></row>' +
      '</sheetData></worksheet>',
    ),
  });

  const wb = readXlsxWorkbook(ooxmlEdge);
  const rows = wb.sheets[0].rows;

  await t.test('Excel 1900 leap-year boundary serial 59/60/61 decodes cleanly', () => {
    assert.equal(rows[0][1], '1900-02-28');
    assert.equal(rows[0][2], '1900-02-28');
    assert.equal(rows[0][3], '1900-03-01');
  });

  await t.test('self-closing <t/> in sharedStrings does not swallow following <t> tag', () => {
    assert.equal(rows[0][0], 'JoinedRichText');
  });

  await t.test('self-closing <row r="2"/> does not swallow row 3', () => {
    assert.equal(rows[1].length, 0);
    assert.equal(rows[2]?.[0], 'Row3Ok');
  });

  await t.test('empty shared-string cell <c t="s"/> without <v> returns empty string, not sharedStrings[0]', () => {
    assert.equal(rows[2]?.[1], '');
  });

  await t.test('1-column XLSX sheet with empty cover sheet & blank leading row parses cleanly', () => {
    const oneColXlsx = zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'xl/workbook.xml': strToU8(
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="EmptyCover" sheetId="1" r:id="rId1"/><sheet name="OneCol" sheetId="2" r:id="rId2"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      ),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData/></worksheet>'),
      'xl/worksheets/sheet2.xml': strToU8(
        '<worksheet><sheetData><row r="1"/><row r="2"><c r="A2" t="inlineStr"><is><t>amount_inr</t></is></c></row><row r="3"><c r="A3"><v>500</v></c></row></sheetData></worksheet>',
      ),
    });
    const parsedOneCol = parseTabularToDataset({ bytes: oneColXlsx, filename: 'one-col.xlsx' });
    assert.equal(parsedOneCol.sheetName, 'OneCol');
    assert.deepEqual(parsedOneCol.dataset.headers, ['amount_inr']);
    assert.deepEqual(parsedOneCol.dataset.rows, [['500']]);
  });
});

test('CWE-1236 neutralization protects all formula trigger vectors while preserving valid signed numbers and valid OOXML', async (t) => {
  const vectors: [string, string][] = [
    ['=cmd|" /C calc"!A0', '\'=cmd|" /C calc"!A0'],
    ['+1+1', "'+1+1"],
    ['-1+1', "'-1+1"],
    ['@SUM(1,2)', "'@SUM(1,2)"],
    ['\t=1', "'\t=1"],
    ['\r=1', "'\r=1"],
    ['\n=1', "'\n=1"],
  ];

  await t.test('sanitizes formula triggers and preserves signed numeric literals', () => {
    for (const [input, expected] of vectors) {
      assert.equal(sanitizeTextForSpreadsheet(input), expected);
    }
    assert.equal(sanitizeTextForSpreadsheet('-123.45'), '-123.45');
    assert.equal(sanitizeTextForSpreadsheet('+62.8%'), '+62.8%');
    assert.equal(sanitizeTextForSpreadsheet('0'), '0');
  });

  await t.test('buildSafeCsv roundtrip preserves neutralized CWE-1236 payloads', () => {
    const safeCsv = buildSafeCsv(['Vector'], vectors.map(([v]) => [v]), false);
    const reparsed = parseDatasetText(safeCsv, 'RoundtripCWE');
    assert.equal(reparsed.rows.length, vectors.length);
    for (let i = 0; i < vectors.length; i++) {
      assert.ok(reparsed.rows[i][0].startsWith("'"), `Row ${i} lost leading quote neutralization`);
    }
  });

  await t.test('empty headers in writeMacroFreeXlsx avoid emitting invalid <cols></cols>', () => {
    const emptySpecXlsx = writeMacroFreeXlsx([
      { name: 'Empty', headers: [], rows: [], includeFooter: false },
    ]);
    const emptySheetXml = strFromU8(unzipSync(emptySpecXlsx)['xl/worksheets/sheet1.xml']);
    assert.equal(emptySheetXml.includes('<cols></cols>'), false);
  });

  await t.test('escapeXml strips XML 1.0 illegal control characters', () => {
    assert.equal(escapeXml('a\u0000b\u0007c<d>'), 'abc&lt;d&gt;');
  });
});

// ---------------------------------------------------------------------------
// 4. WebAssembly Kernel Numerical Equivalence & 1,000,000-Element Benchmark
// ---------------------------------------------------------------------------

test('WASM kernel matches JS Welford equivalence across NaNs, Infinity/-Infinity, -0, monotonic series, and 1,000,000-element stress test', async (t) => {
  const engine = getColumnarWasmEngine();
  assert.equal(engine.isAvailable, true);

  await t.test('Infinity and -Infinity values do not poison Welford mean/variance into NaN', () => {
    const withInfinities = new Float64Array([
      10,
      Number.POSITIVE_INFINITY,
      20,
      Number.NEGATIVE_INFINITY,
      30,
      Number.NaN,
      -0,
    ]);
    const infStats = engine.profileFloat64Column(withInfinities);
    assert.equal(infStats.count, 4);
    assert.ok(Number.isFinite(infStats.mean), `Expected finite mean, got ${infStats.mean}`);
    assert.ok(Number.isFinite(infStats.variance), `Expected finite variance, got ${infStats.variance}`);
    assert.equal(infStats.mean, 15);
    assert.equal(infStats.negativeCount, 0);
  });

  await t.test('1,000,000-element Float64Array WASM vs JS scalar Welford equivalence', () => {
    const mono = new Float64Array([100, Number.NaN, 100, 150, 200]);
    const monoStats = engine.profileFloat64Column(mono);
    assert.equal(monoStats.count, 4);
    assert.equal(monoStats.nonDecreasingSteps, 3);

    const N = 1_000_000;
    const arr = new Float64Array(N);
    let jsCount = 0;
    let jsSum = 0;
    let jsMean = 0;
    let jsM2 = 0;
    let jsMin = Infinity;
    let jsMax = -Infinity;
    let jsNeg = 0;
    for (let i = 0; i < N; i++) {
      const v = i % 1000 === 0 ? Number.NaN : ((i % 251) - 120) * 1.375;
      arr[i] = v;
      if (!Number.isNaN(v)) {
        jsCount++;
        jsSum += v;
        const d = v - jsMean;
        jsMean += d / jsCount;
        jsM2 += d * (v - jsMean);
        if (v < jsMin) jsMin = v;
        if (v > jsMax) jsMax = v;
        if (v < 0) jsNeg++;
      }
    }
    const wasmStats = engine.profileFloat64Column(arr);
    const jsVar = jsM2 / (jsCount - 1);
    assert.equal(wasmStats.count, jsCount);
    assert.equal(wasmStats.negativeCount, jsNeg);
    assert.equal(wasmStats.min, jsMin);
    assert.equal(wasmStats.max, jsMax);
    assert.ok(Math.abs(wasmStats.sum - jsSum) < 1e-6);
    assert.ok(Math.abs(wasmStats.mean - jsMean) < 1e-9);
    assert.ok(Math.abs(wasmStats.variance - jsVar) < 1e-6);
  });

  await t.test('zero-row benchmark call returns finite zeroed metrics without crashing', async () => {
    const zeroBench = await runMultiThreadedMillionRowBenchmark(0);
    assert.equal(zeroBench.totalRows, 0);
    for (const sc of zeroBench.sampleColumns) {
      assert.ok(Number.isFinite(sc.min));
      assert.ok(Number.isFinite(sc.max));
    }
  });
});

// ---------------------------------------------------------------------------
// 5. Security (HTML XSS/CSS Injection, SQL Pack Injection) & Browser Workspace
// ---------------------------------------------------------------------------

test('HTML exporter blocks </script>, <svg onload>, CSS accentHex injection, and preserves offline invariants', () => {
  const ds = parseDatasetText(
    'id,branch,amount_inr\n1,"<svg onload=alert(1)>",1000\n2,"</script><script>alert(2)</script>",2000',
    'XSSTest </script><svg onload=alert(3)>',
  );
  const prof = profileDataset(ds);
  const analysis = buildDeterministicAnalysis(ds, prof);

  const html = generateStandaloneDashboardHtml(ds, prof, analysis, {
    ...DEFAULT_COCKPIT_CONFIG,
    accentHex: 'red; } body { background: url(https://evil.test); } :root {',
  });

  assert.equal(html.includes('</script><script>alert'), false);
  assert.equal(html.includes('<svg onload='), false);
  assert.equal(html.includes('https://'), false);
  assert.equal(html.includes('http://'), false);
  assert.equal(
    html.includes('evil.test'),
    false,
    'Invalid CSS accentHex must not inject raw CSS rules into <style>',
  );
  assert.ok(html.includes('rulefolio@proton.me'));
});

test('SQL Audit Pack neutralizes comment-newline & SQL injection vectors, deduplicates column names, and parses Rs./Cr/scientific numbers accurately', async (t) => {
  const csv = [
    'period,item_sku,qty,unit_price_inr,unit_cost_inr',
    `"2026-Q1'; DROP TABLE ledger_table; --",Item A,10,"Rs. 1,500",800`,
    '2026-Q2,Item B,20,12.5 Cr,1e4',
  ].join('\n');

  const ds = parseDatasetText(csv, 'Evil Ledger\nDROP TABLE users; --');
  const prof = profileDataset(ds);
  const analysis = buildDeterministicAnalysis(ds, prof);
  const sql = generateAuditEvidenceSqlPack(ds, prof, analysis, {
    period: '2026-Q1\nDELETE FROM evil;',
  });

  await t.test('neutralizes newline comment-breakout in dataset name and slicer filters', () => {
    const nonCommentLines = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    assert.equal(
      nonCommentLines.includes('DROP TABLE users'),
      false,
      'Newline in dataset name broke out of SQL comment',
    );
    assert.equal(
      nonCommentLines.includes('DELETE FROM evil'),
      false,
      'Newline in slicer filter broke out of SQL comment',
    );
  });

  await t.test('escapes SQL string literals in verificationSql', () => {
    assert.equal(
      sql.includes("period = '2026-Q1'; DROP TABLE"),
      false,
      'Unescaped period value caused SQL injection in verificationSql',
    );
  });

  await t.test('serializes Rs. 1,500 and 12.5 Cr accurately in SQL INSERT statements', () => {
    assert.ok(sql.includes(', 1500,'), 'Rs. 1,500 must emit 1500 in SQL INSERT (not 0.15)');
    assert.ok(sql.includes(', 125000000,'), '12.5 Cr must emit 125000000 in SQL INSERT');
  });

  await t.test('deduplicates colliding sanitized DDL column names', () => {
    const dupSqlDs = parseDatasetText('amount,amount,📊,🔥\n10,20,30,40', 'DupSql');
    const dupSqlProf = profileDataset(dupSqlDs);
    const dupSql = generateAuditEvidenceSqlPack(
      dupSqlDs,
      dupSqlProf,
      buildDeterministicAnalysis(dupSqlDs, dupSqlProf),
    );
    const ddlMatch = /CREATE TABLE [^\(]+\(([\s\S]*?)\);/.exec(dupSql);
    assert.ok(ddlMatch);
    const colNames = ddlMatch[1]
      .split('\n')
      .map((l) => l.trim().split(/\s+/)[0])
      .filter(Boolean);
    assert.equal(
      new Set(colNames).size,
      colNames.length,
      `Duplicate DDL column names emitted: ${colNames.join(', ')}`,
    );
  });
});

test('Browser Workspace preserves 120-column snapshots, rejects corrupt JSON backups, and survives QuotaExceededError without losing cockpit state', async (t) => {
  clearBrowserWorkspaceCache();

  await t.test('rejects corrupt or invalid backup JSON strings', () => {
    assert.throws(() => importWorkspaceBackupJsonString('{bad'), /Invalid JSON syntax/);
    assert.throws(
      () => importWorkspaceBackupJsonString('{"hello":"world"}'),
      /not a valid ColumnFolio/,
    );
  });

  await t.test('preserves 120-column snapshots across sanitizeWorkspacePayload', () => {
    const headers120 = Array.from({ length: 120 }, (_, i) => `col_${i + 1}`);
    const rows120 = [headers120.map((_, i) => String(i + 1))];
    const wideDs = {
      id: 'wide-120',
      name: 'Wide 120',
      sourceFormat: 'CSV' as const,
      headers: headers120,
      rows: rows120,
      numericColumnsCache: new Map<number, Float64Array>(),
      parseTimeMs: 1,
      byteSize: 1024,
    };
    saveCustomDatasetToWorkspace(wideDs);
    const restoredWide = sanitizeWorkspacePayload({
      ...createDefaultWorkspaceState(),
      selectedDatasetId: 'wide-120',
      customDatasetSnapshots: [
        {
          id: 'wide-120',
          name: 'Wide 120',
          sourceFormat: 'CSV',
          headers: headers120,
          rows: rows120,
          byteSize: 1024,
          savedAtIso: '2026-12-15T00:00:00.000Z',
        },
      ],
    });
    assert.equal(
      restoredWide.customDatasetSnapshots[0].headers.length,
      120,
      '120-column snapshot must not be silently truncated to 80 columns',
    );
    assert.equal(
      restoreCustomDatasetFromSnapshot(restoredWide.customDatasetSnapshots[0]).rows[0].length,
      120,
    );
  });

  await t.test('persists cockpit settings even when row snapshots exceed localStorage QuotaExceededError', () => {
    const store = new Map<string, string>();
    const origWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        get length() {
          return store.size;
        },
        key(idx: number) {
          return Array.from(store.keys())[idx] ?? null;
        },
        getItem(k: string) {
          return store.get(k) ?? null;
        },
        setItem(k: string, v: string) {
          if (v.length > 1200) {
            throw new DOMException('QuotaExceededError', 'QuotaExceededError');
          }
          store.set(k, v);
        },
        removeItem(k: string) {
          store.delete(k);
        },
      },
      addEventListener() {},
      removeEventListener() {},
    };

    try {
      const bigState = createDefaultWorkspaceState();
      bigState.cockpit.darkMode = false;
      bigState.customDatasetSnapshots = [
        {
          id: 'big-snap',
          name: 'Big',
          sourceFormat: 'CSV',
          headers: ['a', 'b'],
          rows: Array.from({ length: 300 }, (_, i) => [String(i), 'x'.repeat(20)]),
          byteSize: 9999,
          savedAtIso: '2026-12-15T00:00:00.000Z',
        },
      ];
      writeWorkspaceState(bigState);

      const savedRaw = store.get(WORKSPACE_STORAGE_KEY);
      assert.ok(
        savedRaw,
        'When snapshots exceed localStorage quota, metadata & cockpit preferences must still persist',
      );
      const savedParsed = JSON.parse(savedRaw);
      assert.equal(savedParsed.cockpit.darkMode, false);
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = origWindow;
      }
      clearBrowserWorkspaceCache();
    }
  });
});

// ---------------------------------------------------------------------------
// 6. High-Cardinality & Stack-Overflow Regression (>125,000 Unique Entities)
// ---------------------------------------------------------------------------

test('High-cardinality 130,000-entity ledger caps Pareto/Horizon safely without Math.max(...arr) RangeError', () => {
  const N = 130_000;
  const headers = ['station', 'gross_min', 'required_min', 'wait_min', 'repair_min'];
  const rows: string[][] = new Array(N);
  for (let i = 0; i < N; i++) {
    rows[i] = [`ST-${i}`, '480', String(400 + (i % 120)), String(i % 45), String(i % 20)];
  }
  const ds = {
    id: 'scale-130k',
    name: 'Scale 130K Stations',
    sourceFormat: 'SYNTHETIC' as const,
    headers,
    rows,
    numericColumnsCache: new Map<number, Float64Array>(),
    parseTimeMs: 1,
    byteSize: N * 24,
  };

  const prof = profileDataset(ds);
  const analysis = buildDeterministicAnalysis(ds, prof);
  assert.equal(analysis.primaryProblem.problemCode, 'RCA-P21');
  assert.ok(
    analysis.paretoItems.length <= 25,
    `Expected paretoItems to be capped cleanly, got ${analysis.paretoItems.length}`,
  );
  assert.ok(
    analysis.horizonSeries.length <= 40,
    `Expected horizonSeries to be capped cleanly, got ${analysis.horizonSeries.length}`,
  );

  const html = generateStandaloneDashboardHtml(ds, prof, analysis, DEFAULT_COCKPIT_CONFIG);
  const dataMatch = /const DATA = (\{[\s\S]*?\});/.exec(html);
  assert.ok(dataMatch);
  const parsedEmbedded = vm.runInNewContext(`(${dataMatch[1]})`) as {
    paretoItems: { primaryValue: number }[];
    spatial3D: { points: { yValue: number }[] };
  };
  assert.doesNotThrow(() => {
    Math.max(1, ...parsedEmbedded.paretoItems.map((d) => Math.abs(d.primaryValue)));
    Math.max(1, ...parsedEmbedded.spatial3D.points.map((p) => Math.abs(p.yValue)));
  });
});

// ---------------------------------------------------------------------------
// 7. Round 2 Fix Verification Matrix (Multi-Period SQL, Negative Sales,
//    Binary/PDF/JSON Rejection, Flow Classification, 100k XLSX, Multi-Sheet,
//    Truncated Preview Persistence, Worker Cache & 100-Col Null/3D Guard)
// ---------------------------------------------------------------------------

test('Round 2 fixes: multi-period RCA-P09 SQL, negative sales margin, binary/PDF/nested JSON rejection, and flow classification', async (t) => {
  await t.test('multi-period RCA-P09 gp_variance SQL compares final vs base period and excludes intermediate Q2', () => {
    const retailDs = parseDatasetText(BUNDLED_DATASETS[0].csvText, BUNDLED_DATASETS[0].name);
    const retailProf = profileDataset(retailDs);
    const analysis = buildDeterministicAnalysis(retailDs, retailProf);

    assert.equal(analysis.primaryProblem.problemCode, 'RCA-P09');
    assert.ok(
      /WHEN period = '2026-Q3' THEN rev - cogs WHEN period = '2026-Q1' THEN -\(rev - cogs\) ELSE 0 END\) AS gp_variance/.test(
        analysis.verificationSql,
      ),
      `Expected gp_variance SQL to isolate 2026-Q3 minus 2026-Q1, got:\n${analysis.verificationSql}`,
    );
    assert.ok(!analysis.verificationSql.includes("WHEN period = '2026-Q2'"));
  });

  await t.test('negative Q3 net sales reports Closing margin: N/A instead of copying Q1 margin', () => {
    const negQ3Csv = [
      'sale_id,period,item_sku,qty,unit_price_inr,net_sales_inr,unit_cost_inr,cogs_inr',
      'S1,2026-Q1,SKU-A,100,100,10000,60,6000',
      'S2,2026-Q3,SKU-A,50,100,"(4,500.25)",60,3000',
    ].join('\n');
    const ds = parseDatasetText(negQ3Csv, 'Negative Q3 Sales');
    const prof = profileDataset(ds);
    const analysis = buildDeterministicAnalysis(ds, prof);

    assert.equal(analysis.primaryProblem.problemCode, 'RCA-P09');
    const gpKpi = analysis.kpis.find((k) => k.id === 'gp1');
    assert.ok(gpKpi);
    assert.equal(gpKpi.unitHint, 'Margin N/A (Net Sales <= 0)');
    const finalBridge = analysis.bridgeSteps[analysis.bridgeSteps.length - 1];
    assert.equal(finalBridge.detail, 'Closing margin: N/A (Net Sales <= 0)');
    assert.ok(!analysis.headlineFinding.includes('40.0% → 40.0%'));
  });

  await t.test('rejects raw binary bytes and %PDF-1.7 disguised as .csv, plus nested empty JSON', () => {
    const rawBin = new Uint8Array(256 * 8);
    for (let i = 0; i < rawBin.length; i += 1) {
      rawBin[i] = i % 256;
    }
    assert.throws(() => parseTabularToDataset({ bytes: rawBin, filename: 'corrupt.csv' }));
    assert.throws(() => parseDatasetBytes(rawBin, 'corrupt.csv'));

    const pdfStr = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n';
    const pdfBytes = strToU8(pdfStr);
    assert.throws(() => parseTabularToDataset({ bytes: pdfBytes, filename: 'statement.csv' }));
    assert.throws(() => parseDatasetText(pdfStr, 'statement.csv'));

    const nestedEmptyJson = '{"meta":{"version":1},"items":[]}';
    assert.throws(() => parseTabularToDataset({ text: nestedEmptyJson, filename: 'nested_empty.json' }));
    const emptyJsonDs = parseDatasetText(nestedEmptyJson, 'nested_empty.json');
    assert.equal(emptyJsonDs.headers.length, 0);
    assert.equal(emptyJsonDs.rows.length, 0);

    const nestedObjJson = '{"meta":{"version":1},"config":{"a":2}}';
    assert.throws(() => parseTabularToDataset({ text: nestedObjJson, filename: 'nested_obj.json' }));
    const emptyObjDs = parseDatasetText(nestedObjJson, 'nested_obj.json');
    assert.equal(emptyObjDs.headers.length, 0);
    assert.equal(emptyObjDs.rows.length, 0);
  });

  await t.test('classifies received_qty/issued_qty/metric_a/metric_b as SUM flow with NONE currency and avoids bogus unit_price SQL', () => {
    const csv = [
      'record_date,warehouse,received_qty,issued_qty,metric_a,metric_b,inventory_cashflow',
      '2026-04-01,North,120,80,15,22,1200',
      '2026-04-02,South,145,90,18,27,-450',
      '2026-04-03,North,110,95,21,31,800',
      '2026-04-04,East,160,120,19,29,650',
    ].join('\n');
    const ds = parseDatasetText(csv, 'Warehouse Movements');
    const prof = profileDataset(ds);
    assert.equal(prof.detectedCurrency, 'NONE');

    for (const colName of ['received_qty', 'issued_qty', 'metric_a', 'metric_b']) {
      const col = prof.columns.find((c) => c.name === colName);
      assert.ok(col, `Missing column ${colName}`);
      assert.equal(col.isCumulativeOrStock, false, `${colName} must not be stock snapshot`);
      assert.equal(col.aggregationRule, 'SUM', `${colName} should aggregate via SUM`);
    }

    const analysis = buildDeterministicAnalysis(ds, prof);
    assert.notEqual(analysis.primaryProblem.problemCode, 'RCA-P09');
    assert.ok(!analysis.verificationSql.includes('unit_price'));
  });

  await t.test('preserves -1e15 scientific literal unquoted across spreadsheet CSV sanitization', () => {
    assert.equal(sanitizeTextForSpreadsheet('-1e15'), '-1e15');
    const csv = buildSafeCsv(['val'], [['-1e15'], ['=CMD()']]);
    assert.ok(csv.includes('-1e15\n') || csv.includes('-1e15\r\n') || csv.includes('-1e15'));
    assert.ok(!csv.includes("'-1e15"));
    assert.ok(csv.includes("'=CMD()"));
  });
});

test('Round 2 fixes: 105k streaming XLSX cap + styles.xml, multi-sheet switching, workspace truncation metadata, worker recalc & 100-col 3D/null guard', async (t) => {
  await t.test('buildDatasetWorkbookBytes caps Ledger Data at 100,000 rows, logs Export Scope, and emits cellStyles/dxfs in xl/styles.xml', () => {
    const N = 105_000;
    const rows: string[][] = new Array(N);
    for (let i = 0; i < N; i += 1) {
      rows[i] = [`2026-04-${String((i % 28) + 1).padStart(2, '0')}`, `B-${i % 10}`, String((i % 50) + 1), String((i % 900) + 100)];
    }
    const ds = {
      id: 'xlsx-105k',
      name: 'XLSX 105K',
      sourceFormat: 'SYNTHETIC' as const,
      headers: ['cash_date', 'branch_name', 'flow_count', 'inflow_inr'],
      rows,
      numericColumnsCache: new Map<number, Float64Array>(),
      parseTimeMs: 1,
      byteSize: N * 32,
    };
    const prof = profileDataset(ds);
    const analysis = buildDeterministicAnalysis(ds, prof);
    const xlsxBytes = buildDatasetWorkbookBytes(ds, prof, analysis);

    const unzipped = unzipSync(xlsxBytes);
    const stylesXml = strFromU8(unzipped['xl/styles.xml']);
    assert.ok(stylesXml.includes('<cellStyles'));
    assert.ok(stylesXml.includes('<dxfs'));

    const wb = readXlsxWorkbook(xlsxBytes, 150 * 1024 * 1024);
    assert.deepEqual(
      wb.sheets.map((s) => s.name),
      ['Ledger Data', 'ColumnFolio Summary', 'Schema Atlas'],
    );
    const ledgerSheet = wb.sheets[0];
    // 1 header row + 100,000 exported data rows + optional spacer/footer rows (< 100,010 total)
    assert.ok(
      ledgerSheet.rows.length >= 100_001 && ledgerSheet.rows.length <= 100_005,
      `Expected Ledger Data capped near 100,000 rows, got ${ledgerSheet.rows.length}`,
    );

    const summarySheet = wb.sheets[1];
    const scopeRow = summarySheet.rows.find((r) => r[0] === 'Export Scope');
    assert.ok(scopeRow, 'Expected Export Scope row in ColumnFolio Summary');
    const expectedScopePhrase = `${(100_000).toLocaleString()} of ${(105_000).toLocaleString()}`;
    assert.ok(
      scopeRow.some((cell) => cell.includes(expectedScopePhrase)),
      `Expected Export Scope row to contain "${expectedScopePhrase}", got ${JSON.stringify(scopeRow)}`,
    );
  });

  await t.test('discovers all sheets in multi-sheet .xlsx and switches cleanly via sheetName', () => {
    const multiBytes = writeMacroFreeXlsx([
      {
        name: 'SheetOne',
        headers: ['sku', 'amount'],
        rows: [
          ['SKU-1', 500],
          ['SKU-2', 750],
        ],
      },
      {
        name: 'SecondSheet',
        headers: ['branch', 'visits'],
        rows: [
          ['Pune', 42],
          ['Jaipur', 68],
        ],
      },
    ]);

    const firstRes = parseTabularToDataset({ bytes: multiBytes, filename: 'multi.xlsx' });
    assert.deepEqual(firstRes.sheetNames, ['SheetOne', 'SecondSheet']);
    assert.equal(firstRes.sheetName, 'SheetOne');
    assert.deepEqual(firstRes.dataset.sheetNames, ['SheetOne', 'SecondSheet']);
    assert.equal(firstRes.dataset.activeSheetName, 'SheetOne');
    assert.deepEqual(firstRes.dataset.headers, ['sku', 'amount']);

    const secondRes = parseTabularToDataset({
      bytes: multiBytes,
      filename: 'multi.xlsx',
      sheetName: 'SecondSheet',
    });
    assert.equal(secondRes.sheetName, 'SecondSheet');
    assert.equal(secondRes.dataset.activeSheetName, 'SecondSheet');
    assert.deepEqual(secondRes.dataset.headers, ['branch', 'visits']);
    assert.deepEqual(secondRes.dataset.rows[0], ['Pune', '42']);
  });

  await t.test('browserWorkspace tracks originalRowCount and isTruncatedPreview for >2,500-row datasets and workerClient recalculates cleanly', async () => {
    const store = new Map<string, string>();
    const origWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        get length() {
          return store.size;
        },
        key(idx: number) {
          return Array.from(store.keys())[idx] ?? null;
        },
        getItem(k: string) {
          return store.get(k) ?? null;
        },
        setItem(k: string, v: string) {
          store.set(k, v);
        },
        removeItem(k: string) {
          store.delete(k);
        },
      },
      addEventListener() {},
      removeEventListener() {},
    };

    try {
      clearBrowserWorkspaceCache();
      const rows3k = Array.from({ length: 3000 }, (_, i) => [
        i % 2 === 0 ? 'North' : 'South',
        String(1000 + i),
      ]);
      const ds3k = {
        id: 'custom-3k-trunc',
        name: 'Custom 3K',
        sourceFormat: 'CSV' as const,
        headers: ['region', 'sales_inr'],
        rows: rows3k,
        numericColumnsCache: new Map<number, Float64Array>(),
        parseTimeMs: 1,
        byteSize: 48_000,
      };
      const saved = saveCustomDatasetToWorkspace(ds3k);
      assert.equal(saved.persistedRows, true);
      assert.equal(saved.truncated, true);

      const snapState = getWorkspaceSnapshot();
      assert.equal(snapState.customDatasetsMeta[0].rowCount, 3000);
      assert.equal(snapState.customDatasetsMeta[0].isTruncatedPreview, true);
      assert.equal(snapState.customDatasetSnapshots[0].rows.length, 2500);
      assert.equal(snapState.customDatasetSnapshots[0].originalRowCount, 3000);
      assert.equal(snapState.customDatasetSnapshots[0].isTruncatedPreview, true);

      const restored = restoreCustomDatasetFromSnapshot(snapState.customDatasetSnapshots[0]);
      assert.equal(restored.rows.length, 2500);
      assert.equal(restored.originalRowCount, 3000);
      assert.equal(restored.isTruncatedPreview, true);
    } finally {
      clearBrowserWorkspaceCache();
      (globalThis as { window?: unknown }).window = origWindow;
    }

    const csvAsync = [
      'region,channel,sales_inr,qty',
      'North,Direct,120000,10',
      'South,Marketplace,340000,25',
      'North,Marketplace,80000,8',
    ].join('\n');
    const ingested = await parseAndProfileFileAsync({
      text: csvAsync,
      filename: 'async_test.csv',
    });
    assert.equal(ingested.dataset.rows.length, 3);
    const recalc = await analyzeOnlyAsync({
      dataset: ingested.dataset,
      profile: ingested.profile,
      slicerFilters: { region: 'North' },
      numberSystem: 'international-kmb',
      currencyOverride: 'USD',
    });
    assert.ok(recalc.analysis.kpis.length > 0);
    assert.ok(recalc.analysis.kpis.some((k) => k.formattedValue.includes('$')));
  });

  await t.test('100-column dataset with an all-null column skips all-null driver and produces distinct 3D axes', () => {
    const headers = ['region', 'channel', 'null_trap_inr'];
    for (let i = 3; i < 100; i += 1) {
      headers.push(`metric_${i}`);
    }
    const rows: string[][] = [];
    for (let r = 0; r < 24; r += 1) {
      const row = [
        ['North', 'South', 'West'][r % 3],
        ['Direct', 'Partner'][r % 2],
        r % 3 === 0 ? '' : r % 3 === 1 ? 'NULL' : 'N/A',
      ];
      for (let i = 3; i < 100; i += 1) {
        row.push(String((r + 1) * (i + 1)));
      }
      rows.push(row);
    }
    const ds = {
      id: 'wide-100-null',
      name: 'Wide 100 With Null',
      sourceFormat: 'CSV' as const,
      headers,
      rows,
      numericColumnsCache: new Map<number, Float64Array>(),
      parseTimeMs: 1,
      byteSize: 24_000,
    };

    const prof = profileDataset(ds);
    const nullCol = prof.columns.find((c) => c.name === 'null_trap_inr');
    assert.ok(nullCol);
    assert.equal(nullCol.validCount, 0);

    const analysis = buildDeterministicAnalysis(ds, prof);
    assert.notEqual(analysis.spatial3D.xAxisLabel, analysis.spatial3D.zAxisLabel);
    assert.notEqual(analysis.spatial3D.xAxisLabel, 'null_trap_inr');
    assert.notEqual(analysis.spatial3D.yAxisLabel, 'null_trap_inr');
    assert.notEqual(analysis.spatial3D.zAxisLabel, 'null_trap_inr');
    assert.ok(!analysis.headlineFinding.includes('null_trap_inr'));
    assert.ok(analysis.kpis.every((k) => !k.label.includes('null_trap_inr')));
  });
});

// ---------------------------------------------------------------------------
// 8. Round 3 Verification: Strict OOXML XML Tag-Balance & Bridge Scoping
// ---------------------------------------------------------------------------

function assertStrictWellFormedXml(xml: string, entryName: string): void {
  const stack: string[] = [];
  let pos = 0;
  let rootSeen = false;
  const len = xml.length;
  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) {
      assert.equal(xml.slice(pos).trim(), '', `${entryName}: trailing non-tag content after root`);
      break;
    }
    const textChunk = xml.slice(pos, lt);
    if (!rootSeen) {
      assert.equal(textChunk.trim(), '', `${entryName}: unexpected text before root element`);
    } else if (textChunk.includes('&')) {
      assert.ok(
        !/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/.test(textChunk),
        `${entryName}: unescaped '&' in text node near offset ${pos}`,
      );
    }
    if (xml.startsWith('<?', lt)) {
      const endPi = xml.indexOf('?>', lt + 2);
      assert.notEqual(endPi, -1, `${entryName}: unclosed XML PI at ${lt}`);
      pos = endPi + 2;
      continue;
    }
    if (xml.startsWith('<!--', lt)) {
      const endComment = xml.indexOf('-->', lt + 4);
      assert.notEqual(endComment, -1, `${entryName}: unclosed XML comment at ${lt}`);
      pos = endComment + 3;
      continue;
    }
    const gt = xml.indexOf('>', lt + 1);
    assert.notEqual(gt, -1, `${entryName}: unclosed '<' tag at ${lt}`);
    const inside = xml.slice(lt + 1, gt);
    assert.ok(!inside.includes('<'), `${entryName}: nested '<' inside tag at ${lt}`);
    if (inside.startsWith('/')) {
      const closeName = inside.slice(1).trim();
      const expected = stack.pop();
      assert.equal(
        expected,
        closeName,
        `${entryName}: mismatched closing tag </${closeName}> (expected </${expected ?? 'EOF'}>) near ${lt}`,
      );
    } else {
      const selfClosing = inside.endsWith('/');
      const spaceIdx = inside.search(/[\s/]/);
      const tagName = spaceIdx === -1 ? inside : inside.slice(0, spaceIdx);
      assert.ok(tagName.length > 0, `${entryName}: empty XML tag name at ${lt}`);
      rootSeen = true;
      if (!selfClosing) {
        stack.push(tagName);
      }
    }
    pos = gt + 1;
  }
  assert.ok(rootSeen, `${entryName}: missing XML root element`);
  assert.equal(stack.length, 0, `${entryName}: unclosed XML tags at EOF: ${stack.join(', ')}`);
}

function assertValidXlsxArchiveXml(xlsxBytes: Uint8Array, label: string): void {
  const entries = unzipSync(xlsxBytes);
  const xmlNames = Object.keys(entries).filter((n) => n.endsWith('.xml') || n.endsWith('.rels'));
  assert.ok(xmlNames.includes('xl/worksheets/sheet1.xml'), `${label}: missing sheet1.xml`);
  assert.ok(xmlNames.includes('xl/worksheets/sheet2.xml'), `${label}: missing sheet2.xml`);
  assert.ok(xmlNames.includes('xl/worksheets/sheet3.xml'), `${label}: missing sheet3.xml`);
  for (const name of xmlNames) {
    assertStrictWellFormedXml(strFromU8(entries[name]), `${label}:${name}`);
  }
}

test('Round 3 fixes: strict XML tag balance across all exported .xlsx worksheets and Multi-Component Ledger Bridge non-double-counting & currency scoping', async (t) => {
  await t.test('all XML & .rels entries in exported .xlsx archives (standard 18-row and 105k-row capped) are strictly well-formed', () => {
    const sampleDs = parseDatasetText(BUNDLED_DATASETS[0].csvText, BUNDLED_DATASETS[0].name);
    const sampleProf = profileDataset(sampleDs);
    const sampleAnalysis = buildDeterministicAnalysis(sampleDs, sampleProf);
    assertValidXlsxArchiveXml(buildDatasetWorkbookBytes(sampleDs, sampleProf, sampleAnalysis), 'sample-18');

    const N = 105_000;
    const rows: string[][] = new Array(N);
    for (let i = 0; i < N; i += 1) {
      rows[i] = [`2026-04-${String((i % 28) + 1).padStart(2, '0')}`, `B-${i % 10}`, String((i % 50) + 1), String((i % 900) + 100)];
    }
    const ds105k = {
      id: 'xml-105k',
      name: 'XML 105K',
      sourceFormat: 'SYNTHETIC' as const,
      headers: ['cash_date', 'branch_name', 'flow_count', 'inflow_inr'],
      rows,
      numericColumnsCache: new Map<number, Float64Array>(),
      parseTimeMs: 1,
      byteSize: N * 32,
    };
    const prof105k = profileDataset(ds105k);
    const analysis105k = buildDeterministicAnalysis(ds105k, prof105k);
    assertValidXlsxArchiveXml(buildDatasetWorkbookBytes(ds105k, prof105k, analysis105k), 'capped-105k');
  });

  await t.test('Multi-Component Ledger Bridge excludes derived net_cash_flow_inr and Q columns when M flows are primary', () => {
    const invCashCsv = [
      'entry_date,warehouse,inflow_inr,outflow_inr,net_cash_flow_inr,received_qty,issued_qty',
      '2026-04-01,Pune,500000,200000,300000,120,80',
      '2026-04-02,Indore,400000,150000,250000,90,70',
      '2026-04-03,Pune,600000,300000,300000,140,100',
    ].join('\n');
    const ds = parseDatasetText(invCashCsv, 'Inventory & Cash');
    const prof = profileDataset(ds);
    const analysis = buildDeterministicAnalysis(ds, prof);

    assert.ok(analysis.bridgeTitle.includes('Multi-Component Ledger Bridge'));
    const labels = analysis.bridgeSteps.map((s) => s.label);
    assert.deepEqual(labels, ['inflow_inr', 'outflow_inr', 'Net Realized Balance']);
    assert.equal(analysis.bridgeSteps[0].value, 1_500_000);
    assert.equal(analysis.bridgeSteps[1].value, -650_000);
    assert.equal(analysis.bridgeSteps[2].value, 850_000);
  });

  await t.test('non-monetary metric_a/metric_b and received_qty/issued_qty bridges do not leak ₹ currency prefix when a rate_inr column triggers INR detection', () => {
    for (const [label, csv] of [
      [
        'N metrics (metric_a/metric_b)',
        [
          'record_date,warehouse,metric_a,metric_b,metric_c,unit_price_inr',
          '2026-04-01,Pune,120000,350000,50000,95',
          '2026-04-02,Indore,240000,410000,75000,105',
          '2026-04-03,Surat,180000,390000,60000,110',
        ].join('\n'),
      ],
      [
        'Q quantities (received_qty/issued_qty)',
        [
          'record_date,warehouse,received_qty,issued_qty,damaged_qty,unit_cost_inr',
          '2026-04-01,Pune,120000,85000,2500,95',
          '2026-04-02,Indore,240000,190000,4000,105',
          '2026-04-03,Surat,180000,145000,3200,110',
        ].join('\n'),
      ],
    ] as const) {
      const ds = parseDatasetText(csv, `Mixed ${label}`);
      const prof = profileDataset(ds);
      assert.equal(prof.detectedCurrency, 'INR');
      const analysis = buildDeterministicAnalysis(ds, prof);

      // KPI card & deterministic chart currency metadata must suppress INR on N/Q measures
      assert.ok(
        !analysis.kpis[0].formattedValue.includes('₹'),
        `${label}: expected KPI card to omit ₹ on N/Q measure, got ${analysis.kpis[0].formattedValue}`,
      );
      assert.equal(analysis.bridgeCurrency, 'NONE', `${label}: bridgeCurrency`);
      assert.equal(analysis.horizonCurrency, 'NONE', `${label}: horizonCurrency`);
      assert.equal(analysis.paretoCurrency, 'NONE', `${label}: paretoCurrency`);

      // Exported HTML & bridge/horizon/pareto symbols must also suppress ₹
      const html = generateStandaloneDashboardHtml(ds, prof, analysis, DEFAULT_COCKPIT_CONFIG);
      const dataMatch = /const DATA = (\{[\s\S]*?\});/.exec(html);
      assert.ok(dataMatch);
      const embedded = vm.runInNewContext(`(${dataMatch[1]})`) as {
        currencySym: string;
        bridgeCurrencySym?: string;
        horizonCurrencySym?: string;
        paretoCurrencySym?: string;
      };
      assert.equal(embedded.bridgeCurrencySym ?? embedded.currencySym, '', `${label}: HTML bridgeCurrencySym`);
      assert.equal(embedded.horizonCurrencySym ?? embedded.currencySym, '', `${label}: HTML horizonCurrencySym`);
      assert.equal(embedded.paretoCurrencySym ?? embedded.currencySym, '', `${label}: HTML paretoCurrencySym`);
    }
  });
});
