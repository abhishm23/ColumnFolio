import {
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react';
import {
  DEFAULT_COCKPIT_CONFIG,
  THEME_PRESETS,
  TYPOGRAPHY_PRESETS,
} from '../engine/formatters';
import {
  CockpitConfig,
  CurrencyDetected,
  DensityMode,
  DeterministicAnalysis,
  LayoutArchetype,
  NumberFormatSystem,
  ThemePresetId,
  TypographyPairingId,
} from '../engine/types';
import { MagneticButton, NoirTiltCard } from './ArchivalMotion';

interface CockpitViewProps {
  cockpit: CockpitConfig;
  analysis: DeterministicAnalysis;
  effectiveAccentHex: string;
  onUpdateCockpit: (patch: Partial<CockpitConfig>) => void;
  onResetCockpit: () => void;
  onExportHtml: () => void;
  onExportXlsx: () => void;
  onExportAuditSql: () => void;
  onExportCsv: () => void;
}

const ARCHETYPE_OPTIONS: Record<LayoutArchetype, string> = {
  'bridge-led-executive': 'Bridge-Led Margin Waterfall',
  'horizon-stress-workbench': 'Horizon & Buffer Trajectory',
  'concentration-audit-grid': 'Concentration & Diagnostic Grid',
  'spatial-topology-first': '3D Spatial Topology Lead',
};

const ACCENT_SWATCHES = [
  { label: 'Archival Brass', hex: '#C8A464' },
  { label: 'Library Bronze', hex: '#8F6A2A' },
  { label: 'Sovereign Emerald', hex: '#059669' },
  { label: 'Alabaster Espresso', hex: '#181512' },
  { label: 'Deep Petrol', hex: '#0F5C6E' },
  { label: 'Crimson Rose', hex: '#E11D48' },
  { label: 'Amber Ochre', hex: '#D97706' },
  { label: 'Ivory Ink', hex: '#EDEDED' },
];

export function CockpitView({
  cockpit,
  analysis,
  effectiveAccentHex,
  onUpdateCockpit,
  onResetCockpit,
  onExportHtml,
  onExportXlsx,
  onExportAuditSql,
  onExportCsv,
}: CockpitViewProps) {
  const isDark = cockpit.darkMode;
  const themeKeys = Object.keys(THEME_PRESETS) as ThemePresetId[];
  const totalPermutations =
    themeKeys.length * 2 * 4 * ACCENT_SWATCHES.length * 3 * 4 * 5 * 3 * 256;

  const cardCls = isDark
    ? 'border-[#c8a464]/20 bg-[#1a1816]/94 text-[#f4efe6]'
    : 'border-[#8f6a2a]/20 bg-[#ffffff]/96 text-[#181512]';
  const insetCls = isDark
    ? 'border-[#c8a464]/18 bg-[#121110] text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8] text-[#181512]';
  const mutedCls = isDark ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = isDark ? 'text-[#c8a464]' : 'text-[#8f6a2a]';
  const posCls = isDark ? 'text-[#10b981]' : 'text-[#059669]';
  const primaryCtaCls = isDark
    ? 'bg-[#c8a464] text-[#121110] hover:bg-[#d8b476]'
    : 'bg-[#181512] text-[#faf7f2] hover:bg-[#302a23]';

  return (
    <div className="space-y-5 min-w-0">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 border-b border-current/12 pb-3.5">
        <div className="min-w-0">
          <div className={`font-mono text-[11px] mb-1 tabular-nums ${brassCls}`}>
            {totalPermutations.toLocaleString()} Deterministic Theme, Typography &amp; Layout
            Configurations · Auto-Saved in Browser
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl tracking-[-0.015em]">
            Workbench Cockpit &amp; Multi-Format Local Exporter
          </h1>
          <p className={`mt-1 text-xs sm:text-sm ${mutedCls}`}>
            Tune Archival Noir Dark or Library Parchment Light palettes, Indian Lakh/Crore scaling,
            and module visibility before exporting offline HTML, macro-free .xlsx, SQL, or CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetCockpit}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap ${insetCls}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={onExportXlsx}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap ${insetCls}`}
          >
            <FileSpreadsheet className={`w-3.5 h-3.5 ${posCls}`} />
            <span>Export .xlsx</span>
          </button>
          <MagneticButton
            onClick={onExportHtml}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold whitespace-nowrap ${primaryCtaCls}`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Interactive HTML</span>
          </MagneticButton>
        </div>
      </div>

      {/* Deliverable Comparison Cards */}
      <section className={`rounded-lg border p-4 sm:p-5 space-y-3 ${cardCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-lg">
            01. Local Browser Export Deliverables (Zero Uploads)
          </h2>
          <button
            type="button"
            onClick={onExportCsv}
            className={`inline-flex items-center gap-1.5 text-xs font-medium hover:underline whitespace-nowrap ${brassCls}`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Download Clean Normalized CSV (.csv)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
          <NoirTiltCard
            dark={isDark}
            maxTilt={1.1}
            className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${insetCls}`}
          >
            <div className="space-y-1.5">
              <div className={`font-mono text-[10px] uppercase tracking-wider ${brassCls}`}>
                Export 1 · Visual Deliverable (.html)
              </div>
              <div className="text-sm font-semibold">Interactive HTML Dashboard</div>
              <p className={`leading-relaxed ${mutedCls}`}>
                Zero-dependency offline file with Archival Noir/Parchment toggle, live 3D drag-orbit
                topology, interactive SVG charts, slicers, and searchable table.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={onExportHtml}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold ${primaryCtaCls}`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .html</span>
              </button>
            </div>
          </NoirTiltCard>

          <NoirTiltCard
            dark={isDark}
            maxTilt={1.1}
            className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${insetCls}`}
          >
            <div className="space-y-1.5">
              <div className={`font-mono text-[10px] uppercase tracking-wider ${posCls}`}>
                Export 2 · Macro-Free Workbook (.xlsx)
              </div>
              <div className="text-sm font-semibold">3-Sheet Styled Excel Pack</div>
              <p className={`leading-relaxed ${mutedCls}`}>
                Generated via MIT-licensed fflate with zero VBA macros, zero formula tags, and
                CWE-1236 injection neutralization across Data, Summary, and Schema Atlas.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={onExportXlsx}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold ${cardCls}`}
              >
                <FileSpreadsheet className={`w-3.5 h-3.5 ${posCls}`} />
                <span>Download .xlsx</span>
              </button>
            </div>
          </NoirTiltCard>

          <NoirTiltCard
            dark={isDark}
            maxTilt={1.1}
            className={`rounded-lg border p-4 flex flex-col justify-between gap-3 ${insetCls}`}
          >
            <div className="space-y-1.5">
              <div className={`font-mono text-[10px] uppercase tracking-wider ${brassCls}`}>
                Export 3 · SQL Reproducibility (.sql)
              </div>
              <div className="text-sm font-semibold">Verification SQL Evidence Pack</div>
              <p className={`leading-relaxed ${mutedCls}`}>
                Executable DuckDB/PostgreSQL/SQLite script with 9-code DDL preserving leading-zero
                keys, Welford stats, variance bridge summary, and verification query.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={onExportAuditSql}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold ${cardCls}`}
              >
                <FileCode2 className={`w-3.5 h-3.5 ${brassCls}`} />
                <span>Download .sql</span>
              </button>
            </div>
          </NoirTiltCard>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 min-w-0">
        {/* Left 7 Cols: Title, Theme Presets & Accent */}
        <div className="xl:col-span-7 space-y-5 min-w-0">
          <section className={`rounded-lg border p-4 sm:p-5 space-y-3.5 ${cardCls}`}>
            <h2 className="font-serif text-lg">02. Report Title &amp; Narrative Framing</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <label className="block text-xs">
                <span className={mutedCls}>Custom Dashboard Title (blank uses dataset name)</span>
                <input
                  type="text"
                  value={cockpit.customTitle}
                  onChange={(e) => onUpdateCockpit({ customTitle: e.target.value })}
                  placeholder="e.g., Q3 SMB SKU Margin & Cost Review"
                  className={`mt-1 h-8 w-full rounded-md border px-3 text-xs ${insetCls}`}
                />
              </label>
              <label className="block text-xs">
                <span className={mutedCls}>Custom Subtitle</span>
                <input
                  type="text"
                  value={cockpit.customSubtitle}
                  onChange={(e) => onUpdateCockpit({ customSubtitle: e.target.value })}
                  placeholder={analysis.primaryProblem.executiveQuestion}
                  className={`mt-1 h-8 w-full rounded-md border px-3 text-xs ${insetCls}`}
                />
              </label>
            </div>
          </section>

          <section className={`rounded-lg border p-4 sm:p-5 space-y-4 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-lg">
                03. Archival Color System &amp; Noir / Parchment Mode
              </h2>
              <div className={`inline-flex items-center gap-1 rounded-lg border p-1 ${insetCls}`}>
                <button
                  type="button"
                  aria-pressed={!isDark}
                  onClick={() => onUpdateCockpit({ darkMode: false })}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    !isDark
                      ? 'bg-[#ffffff] text-[#181512] border border-[#8f6a2a]/25'
                      : mutedCls
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 text-[#8f6a2a]" />
                  <span>Library Parchment</span>
                </button>
                <button
                  type="button"
                  aria-pressed={isDark}
                  onClick={() => onUpdateCockpit({ darkMode: true })}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    isDark
                      ? 'bg-[#22201d] text-[#f4efe6] border border-[#c8a464]/30'
                      : mutedCls
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 text-[#c8a464]" />
                  <span>Archival Noir</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {themeKeys.map((presetKey) => {
                const p = THEME_PRESETS[presetKey];
                const active = cockpit.themePreset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() =>
                      onUpdateCockpit({
                        themePreset: presetKey,
                        darkMode: p.defaultDark,
                        accentHex: p.accentHex,
                      })
                    }
                    className={`rounded-lg border p-3.5 text-left transition-colors ${
                      active
                        ? isDark
                          ? 'border-[#c8a464] bg-[#c8a464]/12'
                          : 'border-[#8f6a2a] bg-[#8f6a2a]/10'
                        : insetCls
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold">{p.name}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        <span
                          className="w-3 h-3 rounded-xs border border-current/20"
                          style={{ backgroundColor: p.lightCanvas }}
                          title="Light Canvas"
                        />
                        <span
                          className="w-3 h-3 rounded-xs border border-current/20"
                          style={{ backgroundColor: p.darkCanvas }}
                          title="Dark Canvas"
                        />
                        <span
                          className="w-3 h-3 rounded-xs border border-current/20"
                          style={{ backgroundColor: p.accentHex }}
                          title="Primary Accent"
                        />
                      </span>
                    </div>
                    <p className={`text-[11px] leading-snug ${mutedCls}`}>{p.description}</p>
                  </button>
                );
              })}
            </div>

            {/* Accent Swatches */}
            <div className="border-t border-current/12 pt-3">
              <div className={`text-xs font-medium mb-2 ${mutedCls}`}>
                Primary Action &amp; Chart Accent Ink
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((sw) => {
                  const selected = effectiveAccentHex.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => onUpdateCockpit({ accentHex: sw.hex })}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                        selected
                          ? isDark
                            ? 'border-[#c8a464] bg-[#c8a464]/14 font-semibold'
                            : 'border-[#8f6a2a] bg-[#8f6a2a]/12 font-semibold'
                          : `${insetCls} ${mutedCls}`
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-xs border border-current/20"
                        style={{ backgroundColor: sw.hex }}
                      />
                      <span>{sw.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Right 5 Cols: Formatting, Layout Archetype, Typography & Visibility Toggles */}
        <div className="xl:col-span-5 space-y-5 min-w-0">
          <section className={`rounded-lg border p-4 sm:p-5 space-y-3.5 ${cardCls}`}>
            <h2 className="font-serif text-lg">04. Number Formatting, Layout &amp; Typography</h2>

            <div className="space-y-3 text-xs">
              <label className="block">
                <span className={mutedCls}>Financial Number Scaling System</span>
                <select
                  value={cockpit.numberSystem}
                  onChange={(e) =>
                    onUpdateCockpit({ numberSystem: e.target.value as NumberFormatSystem })
                  }
                  className={`mt-1 h-8 w-full rounded-md border px-2.5 ${insetCls}`}
                >
                  <option value="indian-lakh-crore">
                    Indian Lakh / Crore (1,53,670 · ₹4.20 Cr)
                  </option>
                  <option value="international-kmb">
                    International K / M / B (153.7K · $4.20M)
                  </option>
                  <option value="exact-accounting">Exact Full Accounting Digits</option>
                </select>
              </label>

              <label className="block">
                <span className={mutedCls}>Currency Symbol Override</span>
                <select
                  value={cockpit.currencyOverride}
                  onChange={(e) =>
                    onUpdateCockpit({
                      currencyOverride: e.target.value as 'AUTO' | CurrencyDetected,
                    })
                  }
                  className={`mt-1 h-8 w-full rounded-md border px-2.5 ${insetCls}`}
                >
                  <option value="AUTO">Auto-Detect from Dataset Schema</option>
                  <option value="INR">INR (₹ Indian Rupee)</option>
                  <option value="USD">USD ($ US Dollar)</option>
                  <option value="EUR">EUR (€ Euro)</option>
                  <option value="GBP">GBP (£ British Pound)</option>
                  <option value="NONE">Unitless / Plain Numbers</option>
                </select>
              </label>

              <label className="block">
                <span className={mutedCls}>Dashboard Structural Archetype</span>
                <select
                  value={cockpit.layoutOverride}
                  onChange={(e) =>
                    onUpdateCockpit({
                      layoutOverride: e.target.value as 'auto-fingerprint' | LayoutArchetype,
                    })
                  }
                  className={`mt-1 h-8 w-full rounded-md border px-2.5 ${insetCls}`}
                >
                  <option value="auto-fingerprint">
                    Auto (Dataset Fingerprint: {ARCHETYPE_OPTIONS[analysis.layoutArchetype] ?? analysis.layoutArchetype})
                  </option>
                  <option value="bridge-led-executive">Bridge-Led Margin Waterfall</option>
                  <option value="horizon-stress-workbench">Horizon &amp; Buffer Trajectory</option>
                  <option value="concentration-audit-grid">Concentration &amp; Diagnostic Grid</option>
                  <option value="spatial-topology-first">3D Spatial Topology Lead</option>
                </select>
              </label>

              <label className="block">
                <span className={mutedCls}>Typography Pairing (Tabular Numerals Enforced)</span>
                <select
                  value={cockpit.typography}
                  onChange={(e) =>
                    onUpdateCockpit({ typography: e.target.value as TypographyPairingId })
                  }
                  className={`mt-1 h-8 w-full rounded-md border px-2.5 ${insetCls}`}
                >
                  {(Object.keys(TYPOGRAPHY_PRESETS) as TypographyPairingId[]).map((k) => (
                    <option key={k} value={k}>
                      {TYPOGRAPHY_PRESETS[k].name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="block">
                  <span className={mutedCls}>Information Density</span>
                  <select
                    value={cockpit.density}
                    onChange={(e) =>
                      onUpdateCockpit({ density: e.target.value as DensityMode })
                    }
                    className={`mt-1 h-8 w-full rounded-md border px-2 ${insetCls}`}
                  >
                    <option value="compact">Compact</option>
                    <option value="balanced">Balanced</option>
                    <option value="spacious">Spacious Editorial</option>
                  </select>
                </label>

                <label className="block">
                  <span className={mutedCls}>Surface Radius</span>
                  <select
                    value={cockpit.cardRadiusPx}
                    onChange={(e) =>
                      onUpdateCockpit({
                        cardRadiusPx: Number(e.target.value) as 0 | 6 | 10 | 14,
                      })
                    }
                    className={`mt-1 h-8 w-full rounded-md border px-2 ${insetCls}`}
                  >
                    <option value={0}>0px Broadsheet</option>
                    <option value={6}>6px Precision Bevel</option>
                    <option value={10}>10px Archival</option>
                    <option value={14}>14px Soft Frame</option>
                  </select>
                </label>
              </div>
            </div>
          </section>

          <section className={`rounded-lg border p-4 sm:p-5 space-y-3 ${cardCls}`}>
            <h2 className="font-serif text-lg">
              05. Modules Included in View &amp; HTML Export
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['showKpiStrip', '4-Card Tabular KPI Strip'],
                  ['showVarianceBridge', 'Waterfall Variance Bridge'],
                  ['showHorizonChart', 'Horizon Trajectory Plot'],
                  ['showParetoChart', 'Pareto Concentration Curve'],
                  ['show3DSpatial', '3D Spatial Topology Plot'],
                  ['showRootCauseTable', 'Driver & Verdict Table'],
                  ['showSqlRepro', 'Verification SQL Block'],
                  ['showSchemaDrawer', 'Column Schema Atlas'],
                ] as [keyof CockpitConfig, string][]
              ).map(([field, label]) => (
                <label
                  key={field}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-2 cursor-pointer transition-colors hover:opacity-90 ${insetCls}`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(cockpit[field])}
                    onChange={(e) => onUpdateCockpit({ [field]: e.target.checked })}
                    className="accent-[#c8a464] rounded"
                  />
                  <span className="font-medium truncate">{label}</span>
                </label>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export { DEFAULT_COCKPIT_CONFIG };
