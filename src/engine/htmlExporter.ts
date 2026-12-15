/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Standalone Self-Contained Offline Interactive HTML Dashboard Exporter for ColumnFolio.
 *
 * Produces a zero-dependency, 100% offline `.html` dashboard matching ColumnFolio's
 * Archival Noir Dark & Library Parchment Light design tokens, featuring:
 * - Zero external CDN, font, or network links (pure system/monospace stacks & inline SVG/Canvas)
 * - Strict HTML escaping & script-safe JSON serialization + CWE-1236 CSV export defense
 * - Interactive slicers, hover-enabled Variance/Horizon/Pareto SVGs, drag-orbit 3D canvas,
 *   searchable ledger table, Schema Atlas, and neutral ColumnFolio diagnostic footer.
 */

import {
  COLUMNFOLIO_EXPORT_FOOTER,
  escapeHtml,
} from "../lib/spreadsheetSecurity";
import { THEME_PRESETS, TYPOGRAPHY_PRESETS, currencySymbol } from "./formatters";
import {
  CockpitConfig,
  DatasetProfile,
  DeterministicAnalysis,
  ParsedDataset,
} from "./types";

const ARCHETYPE_LABELS: Record<string, string> = {
  "bridge-led-executive": "Bridge-Led Margin & Variance Layout",
  "horizon-stress-workbench": "Horizon & Buffer Trajectory Layout",
  "concentration-audit-grid": "Concentration & Diagnostic Grid",
  "spatial-topology-first": "3D Spatial Topology Lead",
};

function serializeSafeInlineJson(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function generateStandaloneDashboardHtml(
  dataset: ParsedDataset,
  profile: DatasetProfile,
  analysis: DeterministicAnalysis,
  cockpit: CockpitConfig,
): string {
  const palette = THEME_PRESETS[cockpit.themePreset] ?? THEME_PRESETS["archival-noir"];
  const typo = TYPOGRAPHY_PRESETS[cockpit.typography] ?? TYPOGRAPHY_PRESETS["geist-editorial"];
  const rawAccent = (cockpit.accentHex || "").trim();
  const accent = /^#[0-9a-fA-F]{3,8}$/.test(rawAccent) ? rawAccent : palette.accentHex;
  const title = cockpit.customTitle.trim() || `${dataset.name} — ColumnFolio Ledger`;
  const subtitle =
    cockpit.customSubtitle.trim() ||
    `${analysis.primaryProblem.atlasCode} · ${analysis.primaryProblem.executiveQuestion}`;
  const effectiveCurrency =
    cockpit.currencyOverride !== "AUTO" ? cockpit.currencyOverride : profile.detectedCurrency;
  const bridgeCurrency = analysis.bridgeCurrency ?? effectiveCurrency;
  const horizonCurrency = analysis.horizonCurrency ?? effectiveCurrency;
  const paretoCurrency = analysis.paretoCurrency ?? effectiveCurrency;

  const rawArchetype =
    cockpit.layoutOverride === "auto-fingerprint"
      ? analysis.layoutArchetype
      : cockpit.layoutOverride;
  const archetypeLabel = ARCHETYPE_LABELS[rawArchetype] ?? "Analytical Workbench";

  const embeddedPayload = {
    title,
    subtitle,
    fingerprintHash: analysis.fingerprintHash,
    layoutArchetype: archetypeLabel,
    currencySym: currencySymbol(effectiveCurrency),
    bridgeCurrencySym: currencySymbol(bridgeCurrency),
    horizonCurrencySym: currencySymbol(horizonCurrency),
    paretoCurrencySym: currencySymbol(paretoCurrency),
    numberSystem: cockpit.numberSystem,
    headers: dataset.headers,
    rows: dataset.rows.slice(0, 600),
    totalRowCount: dataset.rows.length,
    kpis: analysis.kpis,
    bridgeTitle: analysis.bridgeTitle,
    bridgeSubtitle: analysis.bridgeSubtitle,
    bridgeSteps: analysis.bridgeSteps,
    horizonTitle: analysis.horizonTitle,
    horizonSubtitle: analysis.horizonSubtitle,
    horizonPrimaryLabel: analysis.horizonPrimaryLabel,
    horizonSecondaryLabel: analysis.horizonSecondaryLabel,
    horizonSeries: analysis.horizonSeries,
    paretoTitle: analysis.paretoTitle,
    paretoSubtitle: analysis.paretoSubtitle,
    paretoItems: analysis.paretoItems,
    spatial3D: analysis.spatial3D,
    hypotheses: analysis.hypotheses,
    recommendedActions: analysis.recommendedActions,
    verificationSql: analysis.verificationSql,
    slicers: analysis.availableSlicers,
    footerNote: COLUMNFOLIO_EXPORT_FOOTER,
    columns: profile.columns.map((c) => ({
      name: c.name,
      code: c.storageCode,
      sqlType: c.sqlType,
      role: c.functionalRole,
      behavior: c.numericBehavior,
      rule: c.aggregationRule,
      distinct: c.distinctCount,
      mean: c.mean,
      min: c.min,
      max: c.max,
    })),
    guardrails: profile.guardrails,
    flags: {
      showKpiStrip: cockpit.showKpiStrip,
      showVarianceBridge: cockpit.showVarianceBridge,
      showHorizonChart: cockpit.showHorizonChart,
      showParetoChart: cockpit.showParetoChart,
      show3DSpatial: cockpit.show3DSpatial,
      showRootCauseTable: cockpit.showRootCauseTable,
      showSqlRepro: cockpit.showSqlRepro,
      showSchemaDrawer: cockpit.showSchemaDrawer,
    },
    colors: {
      accent,
      positive: palette.positiveHex,
      negative: palette.negativeHex,
      warning: palette.warningHex,
    },
  };

  const jsonSafe = serializeSafeInlineJson(embeddedPayload);
  const padMap = { compact: "14px", balanced: "20px", spacious: "26px" };
  const cardPad = padMap[cockpit.density];
  const initialTheme = cockpit.darkMode ? "dark" : "light";

  // Pure offline system/monospace/serif font stacks (zero external font CDN requests)
  const offlineDisplayFont =
    typo.displayFamily.includes("Serif")
      ? "Georgia, 'Times New Roman', serif"
      : "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const offlineBodyFont =
    cockpit.typography === "geist-mono"
      ? "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
      : "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const offlineMonoFont =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  return `<!doctype html>
<html lang="en" data-theme="${initialTheme}" class="${cockpit.darkMode ? "dark" : ""}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="generator" content="ColumnFolio Browser-Local Workbench" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root, [data-theme="light"] {
      --bg: ${palette.lightCanvas};
      --panel: ${palette.lightPanel};
      --inset: #EDE8DC;
      --border: ${palette.lightBorder};
      --border-strong: rgba(24, 21, 18, 0.22);
      --text: ${palette.lightInk};
      --muted: ${palette.lightMuted};
      --subtle: #6F685E;
      --grid: rgba(24, 21, 18, 0.045);
      --accent: #8F6A2A;
      --accent-custom: ${accent};
      --pos: #059669;
      --neg: #E11D48;
      --warn: #D97706;
      --radius: ${cockpit.cardRadiusPx}px;
      --pad: ${cardPad};
      --font-display: ${offlineDisplayFont};
      --font-body: ${offlineBodyFont};
      --font-mono: ${offlineMonoFont};
    }
    html.dark, [data-theme="dark"] {
      --bg: ${palette.darkCanvas};
      --panel: ${palette.darkPanel};
      --inset: #22201D;
      --border: ${palette.darkBorder};
      --border-strong: rgba(244, 239, 230, 0.2);
      --text: ${palette.darkInk};
      --muted: ${palette.darkMuted};
      --subtle: #878075;
      --grid: rgba(244, 239, 230, 0.03);
      --accent: #C8A464;
      --pos: #10B981;
      --neg: #F43F5E;
      --warn: #F59E0B;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      background-image:
        linear-gradient(to right, var(--grid) 1px, transparent 1px),
        linear-gradient(to bottom, var(--grid) 1px, transparent 1px);
      background-size: 28px 28px;
      color: var(--text);
      font-family: var(--font-body);
      line-height: 1.5;
      padding-bottom: 48px;
      overflow-x: hidden;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 28px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 30;
      flex-wrap: wrap;
    }
    .brand-group { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand { font-family: var(--font-display); font-weight: 600; font-size: 18px; letter-spacing: -0.02em; white-space: nowrap; }
    .pill {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--muted);
      border: 1px solid var(--border);
      background: var(--bg);
      padding: 2px 8px;
      border-radius: 9999px;
      white-space: nowrap;
    }
    .navlinks { display: flex; gap: 18px; font-size: 13px; color: var(--muted); flex-wrap: wrap; }
    .navlinks a { color: inherit; text-decoration: none; white-space: nowrap; }
    .navlinks a:hover { color: var(--text); text-decoration: underline; }
    .theme-seg {
      display: inline-flex;
      padding: 3px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      gap: 2px;
    }
    .theme-seg button {
      border: none;
      background: transparent;
      color: var(--muted);
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .theme-seg button.active {
      background: var(--panel);
      color: var(--text);
      border: 1px solid var(--border);
    }
    .btn {
      background: var(--accent);
      color: #121110;
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn-ghost {
      background: transparent;
      color: var(--text);
      border: 1px solid var(--border);
    }
    .btn-ghost:hover { border-color: var(--accent); }
    .container { max-width: 1360px; margin: 0 auto; padding: 24px 28px; display: flex; flex-direction: column; gap: 20px; }
    .hero-meta { font-size: 11px; color: var(--subtle); font-family: var(--font-mono); margin-bottom: 6px; letter-spacing: 0.03em; }
    h1 { font-family: var(--font-display); font-size: 28px; font-weight: 600; letter-spacing: -0.025em; margin-bottom: 6px; }
    .subtitle { color: var(--muted); font-size: 14px; max-width: 92ch; }
    .finding-bar {
      background: var(--panel);
      border: 1px solid var(--border);
      border-left: 3px solid var(--accent);
      border-radius: var(--radius);
      padding: var(--pad);
    }
    .finding-headline { font-size: 15px; font-weight: 600; margin-bottom: 4px; color: var(--text); }
    .slicer-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    .slicer-group { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
    select, input[type="search"] {
      background: var(--panel);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 12px;
      font-family: inherit;
    }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; }
    .card {
      position: relative;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: var(--pad);
      transition: border-color 160ms ease;
    }
    .card:hover { border-color: var(--accent); }
    .kpi-label { font-size: 12px; color: var(--muted); margin-bottom: 6px; }
    .kpi-val { font-family: var(--font-mono); font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; margin-bottom: 4px; }
    .kpi-sub { font-size: 11px; color: var(--subtle); font-family: var(--font-mono); }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 480px), 1fr)); gap: 18px; }
    .card-title { font-size: 15px; font-weight: 600; margin-bottom: 3px; letter-spacing: -0.01em; }
    .card-sub { font-size: 12px; color: var(--subtle); margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; }
    th { color: var(--subtle); font-weight: 600; background: var(--bg); position: sticky; top: 0; font-family: var(--font-mono); font-size: 11px; }
    .num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    pre {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 14px;
      font-family: var(--font-mono);
      font-size: 12px;
      overflow-x: auto;
      color: var(--text);
    }
    #tooltip {
      position: fixed;
      pointer-events: none;
      background: #121110;
      color: #F4EFE6;
      border: 1px solid rgba(200, 164, 100, 0.35);
      padding: 8px 11px;
      border-radius: 6px;
      font-size: 12px;
      font-family: var(--font-mono);
      opacity: 0;
      transition: opacity 100ms ease;
      z-index: 100;
    }
    canvas#spatialCanvas { width: 100%; height: 320px; display: block; cursor: grab; border-radius: 6px; background: var(--bg); border: 1px solid var(--border); }
    canvas#spatialCanvas:active { cursor: grabbing; }
    .footer-note {
      margin-top: 8px;
      padding: 14px 18px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--subtle);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .footer-note a { color: var(--accent); text-decoration: none; }
    .footer-note a:hover { text-decoration: underline; }
    @media (max-width: 640px) {
      .topbar { padding: 12px 16px; }
      .container { padding: 16px; }
      .navlinks { display: none; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand-group">
      <div class="brand">ColumnFolio</div>
      <span class="pill">100% On-Device · Offline Export</span>
    </div>
    <nav class="navlinks">
      <a href="#executive-summary">Summary</a>
      <a href="#visual-analytics">Bridge &amp; Horizon</a>
      <a href="#spatial-topology">3D &amp; Pareto</a>
      <a href="#schema-atlas">Schema &amp; Ledger</a>
    </nav>
    <div class="theme-seg" role="group" aria-label="Theme Switcher">
      <button id="lightThemeBtn" type="button" class="${!cockpit.darkMode ? "active" : ""}">Parchment Light</button>
      <button id="darkThemeBtn" type="button" class="${cockpit.darkMode ? "active" : ""}">Archival Noir</button>
    </div>
  </header>

  <main class="container">
    <section id="executive-summary">
      <div class="hero-meta">Fingerprint ${escapeHtml(analysis.fingerprintHash)} · ${escapeHtml(ARCHETYPE_LABELS[embeddedPayload.layoutArchetype] ?? "Analytical Workbench")} · ${dataset.rows.length.toLocaleString()} Rows · 100% Browser-Local</div>
      <h1>${escapeHtml(title)}</h1>
      <p class="subtitle">${escapeHtml(subtitle)}</p>
    </section>

    <section class="finding-bar">
      <div class="finding-headline">${escapeHtml(analysis.headlineFinding)}</div>
      <p class="subtitle">${escapeHtml(analysis.executiveSummary)}</p>
    </section>

    <section class="slicer-row" id="slicerBar"></section>

    <section class="kpi-grid" id="kpiSection"></section>

    <section class="grid-2" id="visual-analytics">
      <div class="card" id="bridgeCard">
        <div class="card-title">${escapeHtml(analysis.bridgeTitle)}</div>
        <div class="card-sub">${escapeHtml(analysis.bridgeSubtitle)}</div>
        <div id="bridgeSvgMount"></div>
      </div>
      <div class="card" id="horizonCard">
        <div class="card-title">${escapeHtml(analysis.horizonTitle)}</div>
        <div class="card-sub">${escapeHtml(analysis.horizonSubtitle)}</div>
        <div id="horizonSvgMount"></div>
      </div>
    </section>

    <section class="grid-2" id="spatial-topology">
      <div class="card" id="spatialCard">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
          <div>
            <div class="card-title">${escapeHtml(analysis.spatial3D.title)}</div>
            <div class="card-sub" style="margin-bottom:0;">Drag to orbit 3D surface · Hover columns to inspect</div>
          </div>
          <button class="btn btn-ghost" id="reset3DBtn" type="button">Reset Orbit</button>
        </div>
        <canvas id="spatialCanvas" width="640" height="320"></canvas>
      </div>
      <div class="card" id="paretoCard">
        <div class="card-title">${escapeHtml(analysis.paretoTitle)}</div>
        <div class="card-sub">${escapeHtml(analysis.paretoSubtitle)}</div>
        <div id="paretoSvgMount"></div>
      </div>
    </section>

    <section class="grid-2" id="rootCauseSection">
      <div class="card" id="hypCard">
        <div class="card-title">Driver Verification &amp; Recommended Actions</div>
        <div class="card-sub">${escapeHtml(analysis.primaryProblem.methodologySummary)}</div>
        <table id="hypTable"></table>
        <div style="margin-top:14px;font-size:12px;color:var(--muted);" id="actionList"></div>
      </div>
      <div class="card" id="sqlCard">
        <div class="card-title">Reproducible SQL &amp; Grain Guardrails</div>
        <div class="card-sub">${escapeHtml(analysis.primaryProblem.antiSlopGrainRule)}</div>
        <pre>${escapeHtml(analysis.verificationSql)}</pre>
      </div>
    </section>

    <section class="card" id="schema-atlas">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:12px;flex-wrap:wrap;">
        <div>
          <div class="card-title">Column Schema Atlas &amp; Interactive Ledger (${dataset.rows.length.toLocaleString()} rows)</div>
          <div class="card-sub" style="margin-bottom:0;">Storage Taxonomy (K · S · D · T · N · M · Q · R · B) &amp; filtered ledger rows</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="search" id="ledgerSearch" placeholder="Search ledger rows..." aria-label="Search ledger rows" />
          <button class="btn btn-ghost" id="downloadSafeCsvBtn" type="button">Download Safe CSV</button>
        </div>
      </div>
      <div style="overflow-x:auto;margin-bottom:18px;" id="schemaMount"></div>
      <div style="max-height:340px;overflow:auto;" id="ledgerMount"></div>
    </section>

    <footer class="footer-note">
      <span>${escapeHtml(COLUMNFOLIO_EXPORT_FOOTER)}</span>
      <span>Zero External Network Calls · MIT Open Source · <a href="mailto:rulefolio@proton.me">rulefolio@proton.me</a> · github.com/abhishm23/ColumnFolio</span>
    </footer>
  </main>

  <div id="tooltip"></div>

  <script>
    const DATA = ${jsonSafe};
    const tip = document.getElementById('tooltip');

    function esc(raw) {
      if (raw === null || raw === undefined) return '';
      return String(raw)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function sanitizeCsvCell(raw) {
      if (raw === null || raw === undefined) return '';
      const s = String(raw);
      if (!s) return '';
      const trimmed = s.trim();
      let safe = s;
      if (!/^[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?%?$/.test(trimmed)) {
        const trimmedStart = s.trimStart();
        if (/^[=+\\-@\\t\\r]/.test(s) || /^[=+\\-@\\t\\r]/.test(trimmedStart)) {
          safe = "'" + s;
        }
      }
      if (/[",\\n\\r]/.test(safe)) {
        return '"' + safe.replace(/"/g, '""') + '"';
      }
      return safe;
    }

    function showTip(ev, html) {
      tip.innerHTML = html;
      tip.style.opacity = '1';
      tip.style.left = Math.min(window.innerWidth - 260, ev.clientX + 14) + 'px';
      tip.style.top = Math.max(12, ev.clientY - 28) + 'px';
    }
    function hideTip() { tip.style.opacity = '0'; }

    function fmtNum(v, symOverride) {
      const sym = symOverride !== undefined ? symOverride : (DATA.currencySym || '');
      const abs = Math.abs(v);
      const sign = v < 0 ? '-' : '';
      if (DATA.numberSystem === 'indian-lakh-crore') {
        if (abs >= 1e7) return sign + sym + (abs / 1e7).toFixed(2) + ' Cr';
        if (abs >= 1e5) return sign + sym + (abs / 1e5).toFixed(2) + ' L';
      } else {
        if (abs >= 1e9) return sign + sym + (abs / 1e9).toFixed(2) + 'B';
        if (abs >= 1e6) return sign + sym + (abs / 1e6).toFixed(2) + 'M';
        if (abs >= 1e4) return sign + sym + (abs / 1e3).toFixed(1) + 'K';
      }
      return sign + sym + abs.toLocaleString('en-US', { maximumFractionDigits: 1 });
    }

    function themeColors() {
      const dark = document.documentElement.classList.contains('dark');
      return dark
        ? { accent: '#C8A464', pos: '#10B981', neg: '#F43F5E', warn: '#F59E0B', stroke: 'rgba(244,239,230,0.22)' }
        : { accent: '#8F6A2A', pos: '#059669', neg: '#E11D48', warn: '#D97706', stroke: 'rgba(24,21,18,0.18)' };
    }

    const lightBtn = document.getElementById('lightThemeBtn');
    const darkBtn = document.getElementById('darkThemeBtn');
    function applyTheme(dark) {
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      darkBtn.classList.toggle('active', dark);
      lightBtn.classList.toggle('active', !dark);
      renderBridge();
      renderHorizon();
      renderPareto();
      draw3D();
    }
    lightBtn.addEventListener('click', () => applyTheme(false));
    darkBtn.addEventListener('click', () => applyTheme(true));

    if (!DATA.flags.showKpiStrip) document.getElementById('kpiSection').style.display = 'none';
    if (!DATA.flags.showVarianceBridge) document.getElementById('bridgeCard').style.display = 'none';
    if (!DATA.flags.showHorizonChart) document.getElementById('horizonCard').style.display = 'none';
    if (!DATA.flags.showParetoChart) document.getElementById('paretoCard').style.display = 'none';
    if (!DATA.flags.show3DSpatial) document.getElementById('spatialCard').style.display = 'none';
    if (!DATA.flags.showRootCauseTable) document.getElementById('hypCard').style.display = 'none';
    if (!DATA.flags.showSqlRepro) document.getElementById('sqlCard').style.display = 'none';
    if (!DATA.flags.showSchemaDrawer) document.getElementById('schemaMount').style.display = 'none';

    document.getElementById('kpiSection').innerHTML = DATA.kpis.map(k =>
      '<div class="card">' +
        '<div class="kpi-label">' + esc(k.label) + '</div>' +
        '<div class="kpi-val">' + esc(k.formattedValue) + '</div>' +
        '<div class="kpi-sub">' + esc(k.deltaLabel) + ' · ' + esc(k.unitHint) + '</div>' +
      '</div>'
    ).join('');

    function renderBridge() {
      const steps = DATA.bridgeSteps;
      if (!steps.length) return;
      const tc = themeColors();
      const W = 560, H = 260, padL = 58, padR = 18, padT = 22, padB = 54;
      let minV = 0, maxV = 0, cur = 0;
      steps.forEach((s) => {
        if (s.stepType === 'anchor' || s.stepType === 'total') {
          minV = Math.min(minV, s.value, 0);
          maxV = Math.max(maxV, s.value);
          cur = s.value;
        } else {
          const prev = cur;
          cur += s.value;
          minV = Math.min(minV, prev, cur);
          maxV = Math.max(maxV, prev, cur);
        }
      });
      const span = Math.max(1, maxV - minV);
      const yOf = v => padT + (1 - (v - minV) / span) * (H - padT - padB);
      const bw = Math.max(22, ((W - padL - padR) / steps.length) * 0.62);
      const stepW = (W - padL - padR) / steps.length;
      let run = 0;
      let rects = '';
      steps.forEach((s, i) => {
        const x = padL + i * stepW + (stepW - bw) / 2;
        let y0, y1, fill;
        if (s.stepType === 'anchor' || s.stepType === 'total') {
          y0 = yOf(0);
          y1 = yOf(s.value);
          run = s.value;
          fill = tc.accent;
        } else {
          y0 = yOf(run);
          run += s.value;
          y1 = yOf(run);
          fill = s.value >= 0 ? tc.pos : tc.neg;
        }
        const top = Math.min(y0, y1);
        const h = Math.max(3, Math.abs(y1 - y0));
        const lbl = s.label.length > 13 ? s.label.slice(0, 12) + '…' : s.label;
        rects += '<g class="bstep" data-label="' + esc(s.label) + '" data-val="' + esc(fmtNum(s.value, DATA.bridgeCurrencySym)) + '" data-det="' + esc(s.detail) + '">' +
          '<rect x="' + x.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + fill + '" />' +
          '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 28) + '" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.78">' + esc(lbl) + '</text>' +
        '</g>';
      });
      const zeroY = yOf(0);
      document.getElementById('bridgeSvgMount').innerHTML =
        '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="260">' +
          '<line x1="' + padL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + zeroY.toFixed(1) + '" stroke="currentColor" stroke-opacity="0.2" stroke-dasharray="3 3" />' +
          rects +
        '</svg>';
      document.querySelectorAll('.bstep').forEach(el => {
        el.addEventListener('mousemove', ev => showTip(ev, '<strong>' + esc(el.dataset.label) + '</strong><br/>' + esc(el.dataset.val) + '<br/>' + esc(el.dataset.det)));
        el.addEventListener('mouseleave', hideTip);
      });
    }

    function renderHorizon() {
      const ser = DATA.horizonSeries;
      if (!ser.length) return;
      const tc = themeColors();
      const W = 560, H = 260, padL = 56, padR = 18, padT = 20, padB = 48;
      let maxV = 1;
      ser.forEach(p => { maxV = Math.max(maxV, Math.abs(p.primary), Math.abs(p.secondary || 0)); });
      const yOf = v => padT + (1 - Math.max(0, v) / maxV) * (H - padT - padB);
      const stepW = (W - padL - padR) / ser.length;
      const bw = Math.max(10, stepW * 0.42);
      let bars = '', pts = [];
      ser.forEach((p, i) => {
        const cx = padL + i * stepW + stepW / 2;
        const yP = yOf(p.primary);
        const hP = Math.max(2, H - padB - yP);
        if (p.secondary !== undefined) {
          pts.push(cx.toFixed(1) + ',' + yOf(p.secondary).toFixed(1));
        }
        const lbl = p.xLabel.length > 10 ? p.xLabel.slice(0, 9) + '…' : p.xLabel;
        bars += '<g class="hpt" data-x="' + esc(p.xLabel) + '" data-p="' + esc(fmtNum(p.primary, DATA.horizonCurrencySym)) + '" data-s="' + esc(fmtNum(p.secondary || 0, DATA.horizonCurrencySym)) + '">' +
          '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + yP.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hP.toFixed(1) + '" rx="2" fill="' + tc.accent + '" fill-opacity="0.85" />' +
          (i % Math.ceil(ser.length / 7) === 0 ? '<text x="' + cx.toFixed(1) + '" y="' + (H - 22) + '" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">' + esc(lbl) + '</text>' : '') +
        '</g>';
      });
      const line = pts.length > 1 ? '<polyline fill="none" stroke="' + tc.pos + '" stroke-width="2.2" points="' + pts.join(' ') + '" />' : '';
      document.getElementById('horizonSvgMount').innerHTML =
        '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="260">' + bars + line + '</svg>';
      document.querySelectorAll('.hpt').forEach(el => {
        el.addEventListener('mousemove', ev => showTip(ev, '<strong>' + esc(el.dataset.x) + '</strong><br/>' + esc(DATA.horizonPrimaryLabel) + ': ' + esc(el.dataset.p) + '<br/>' + esc(DATA.horizonSecondaryLabel) + ': ' + esc(el.dataset.s)));
        el.addEventListener('mouseleave', hideTip);
      });
    }

    function renderPareto() {
      const items = DATA.paretoItems;
      if (!items.length) return;
      const tc = themeColors();
      const W = 560, H = 280, padL = 52, padR = 36, padT = 22, padB = 54;
      let maxV = 1;
      for (let i = 0; i < items.length; i++) {
        const av = Math.abs(items[i].primaryValue);
        if (av > maxV) maxV = av;
      }
      const stepW = (W - padL - padR) / items.length;
      const bw = Math.max(14, stepW * 0.56);
      let bars = '', linePts = [];
      items.forEach((d, i) => {
        const cx = padL + i * stepW + stepW / 2;
        const h = Math.max(3, (Math.abs(d.primaryValue) / maxV) * (H - padT - padB));
        const y = H - padB - h;
        const cy = padT + (1 - d.cumulativeSharePct / 100) * (H - padT - padB);
        linePts.push(cx.toFixed(1) + ',' + cy.toFixed(1));
        const lbl = d.entity.length > 10 ? d.entity.slice(0, 9) + '…' : d.entity;
        bars += '<g class="ppt" data-e="' + esc(d.entity) + '" data-v="' + esc(fmtNum(d.primaryValue, DATA.paretoCurrencySym)) + '" data-c="' + esc(d.cumulativeSharePct.toFixed(1)) + '%">' +
          '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + tc.accent + '" />' +
          '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" fill="' + tc.warn + '" />' +
          '<text x="' + cx.toFixed(1) + '" y="' + (H - 24) + '" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">' + esc(lbl) + '</text>' +
        '</g>';
      });
      document.getElementById('paretoSvgMount').innerHTML =
        '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="280">' +
          '<polyline fill="none" stroke="' + tc.warn + '" stroke-width="2" points="' + linePts.join(' ') + '" />' +
          bars +
        '</svg>';
      document.querySelectorAll('.ppt').forEach(el => {
        el.addEventListener('mousemove', ev => showTip(ev, '<strong>' + esc(el.dataset.e) + '</strong><br/>Value: ' + esc(el.dataset.v) + '<br/>Cumulative Share: ' + esc(el.dataset.c)));
        el.addEventListener('mouseleave', hideTip);
      });
    }

    const canvas = document.getElementById('spatialCanvas');
    const ctx = canvas ? canvas.getContext('2d') : null;
    let yaw = 0.68, pitch = 0.52, dragging = false, lx = 0, ly = 0;
    let projectedBars = [];

    function project3D(x, y, z) {
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      const rx = x * cosY - z * sinY;
      const rz = x * sinY + z * cosY;
      const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
      const ry = y * cosP - rz * sinP;
      const depth = y * sinP + rz * cosP;
      const scale = 280 / (5.5 + depth * 0.25);
      return { sx: canvas.width / 2 + rx * scale * 0.65, sy: canvas.height * 0.68 - ry * scale * 0.65, depth };
    }

    function draw3D() {
      if (!ctx || !canvas) return;
      const tc = themeColors();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const pts = DATA.spatial3D.points || [];
      if (!pts.length) return;
      const nx = Math.max(1, DATA.spatial3D.xCategories.length);
      const nz = Math.max(1, DATA.spatial3D.zCategories.length);
      let maxY = 1;
      for (let i = 0; i < pts.length; i++) {
        const ay = Math.abs(pts[i].yValue);
        if (ay > maxY) maxY = ay;
      }

      const sorted = pts.map(p => {
        const wx = (p.xIndex - (nx - 1) / 2) * 0.85;
        const wz = (p.zIndex - (nz - 1) / 2) * 0.85;
        const h = Math.max(0.12, (Math.abs(p.yValue) / maxY) * 2.4);
        const base = project3D(wx, 0, wz);
        const top = project3D(wx, h, wz);
        return { p, base, top, depth: base.depth };
      }).sort((a, b) => b.depth - a.depth);

      projectedBars = [];
      sorted.forEach(item => {
        const w = 18;
        const x = item.base.sx - w / 2;
        const yTop = Math.min(item.base.sy, item.top.sy);
        const hPx = Math.max(6, Math.abs(item.base.sy - item.top.sy));
        const col = item.p.colorTone === 'negative' ? tc.neg : item.p.colorTone === 'positive' ? tc.pos : tc.accent;
        ctx.fillStyle = col;
        ctx.fillRect(x, yTop, w, hPx);
        ctx.strokeStyle = tc.stroke;
        ctx.strokeRect(x, yTop, w, hPx);
        projectedBars.push({ x, y: yTop, w, h: hPx, title: item.p.tooltipTitle, metric: item.p.tooltipMetric });
      });
    }

    if (canvas) {
      canvas.addEventListener('mousedown', e => { dragging = true; lx = e.clientX; ly = e.clientY; });
      window.addEventListener('mouseup', () => { dragging = false; });
      window.addEventListener('mousemove', e => {
        if (dragging) {
          yaw += (e.clientX - lx) * 0.01;
          pitch = Math.max(0.18, Math.min(1.15, pitch + (e.clientY - ly) * 0.008));
          lx = e.clientX; ly = e.clientY;
          draw3D();
        }
      });
      canvas.addEventListener('mousemove', e => {
        if (dragging) return;
        const r = canvas.getBoundingClientRect();
        const mx = (e.clientX - r.left) * (canvas.width / r.width);
        const my = (e.clientY - r.top) * (canvas.height / r.height);
        const hit = projectedBars.slice().reverse().find(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
        if (hit) showTip(e, '<strong>' + esc(hit.title) + '</strong><br/>' + esc(hit.metric));
        else hideTip();
      });
      canvas.addEventListener('mouseleave', hideTip);
    }
    document.getElementById('reset3DBtn').addEventListener('click', () => { yaw = 0.68; pitch = 0.52; draw3D(); });

    document.getElementById('hypTable').innerHTML =
      '<thead><tr><th>Driver Hypothesis</th><th class="num">Evidence</th><th>Verdict</th></tr></thead><tbody>' +
      DATA.hypotheses.map(h => '<tr><td>' + esc(h.hypothesis) + '</td><td class="num">' + esc(h.evidenceMetric) + '</td><td>' + esc(h.verdict) + '</td></tr>').join('') +
      '</tbody>';
    document.getElementById('actionList').innerHTML =
      '<strong>Recommended Actions:</strong><ul style="margin-top:6px;padding-left:18px;">' +
      DATA.recommendedActions.map(a => '<li style="margin-bottom:4px;">' + esc(a) + '</li>').join('') +
      '</ul>';

    document.getElementById('schemaMount').innerHTML =
      '<table><thead><tr><th>Column</th><th class="num">Code</th><th class="num">SQL Type</th><th>Functional Role</th><th>Distribution</th><th class="num">Rule</th><th class="num">Distinct</th></tr></thead><tbody>' +
      DATA.columns.map(c => '<tr><td><strong>' + esc(c.name) + '</strong></td><td class="num">' + esc(c.code) + '</td><td class="num">' + esc(c.sqlType) + '</td><td>' + esc(c.role) + '</td><td>' + esc(c.behavior) + '</td><td class="num">' + esc(c.rule) + '</td><td class="num">' + esc(c.distinct) + '</td></tr>').join('') +
      '</tbody></table>';

    const activeFilters = {};
    const slicerBar = document.getElementById('slicerBar');
    slicerBar.innerHTML = DATA.slicers.map(sl =>
      '<label class="slicer-group"><span>' + esc(sl.columnName) + '</span>' +
      '<select data-col="' + esc(sl.columnName) + '"><option value="ALL">All (' + esc(sl.values.length) + ')</option>' +
      sl.values.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('') +
      '</select></label>'
    ).join('');

    function getFilteredRows() {
      const q = (document.getElementById('ledgerSearch').value || '').toLowerCase();
      return DATA.rows.filter(row => {
        for (const [colName, val] of Object.entries(activeFilters)) {
          if (val && val !== 'ALL') {
            const idx = DATA.headers.indexOf(colName);
            if (idx >= 0 && row[idx] !== val) return false;
          }
        }
        if (q && !row.some(cell => String(cell).toLowerCase().includes(q))) return false;
        return true;
      });
    }

    function renderLedgerTable() {
      const filtered = getFilteredRows();
      document.getElementById('ledgerMount').innerHTML =
        '<table><thead><tr>' + DATA.headers.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
        filtered.slice(0, 150).map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table>';
    }

    document.getElementById('downloadSafeCsvBtn').addEventListener('click', () => {
      const filtered = getFilteredRows();
      const lines = [
        DATA.headers.map(sanitizeCsvCell).join(','),
        ...filtered.map(r => r.map(sanitizeCsvCell).join(',')),
        '',
        sanitizeCsvCell(DATA.footerNote),
      ];
      const blob = new Blob(['\\uFEFF' + lines.join('\\r\\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'columnfolio-filtered-export.csv';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    slicerBar.querySelectorAll('select').forEach(sel => {
      sel.addEventListener('change', () => {
        activeFilters[sel.dataset.col] = sel.value;
        renderLedgerTable();
      });
    });
    document.getElementById('ledgerSearch').addEventListener('input', renderLedgerTable);

    renderBridge();
    renderHorizon();
    renderPareto();
    draw3D();
    renderLedgerTable();
  </script>
</body>
</html>`;
}
