import { Check, Copy, Download, FileSpreadsheet, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { THEME_PRESETS } from '../engine/formatters';
import {
  CockpitConfig,
  CurrencyDetected,
  DatasetProfile,
  DeterministicAnalysis,
  LayoutArchetype,
} from '../engine/types';
import { MagneticButton, NoirTiltCard } from './ArchivalMotion';
import { HorizonSeriesChart } from './charts/HorizonSeriesChart';
import { ParetoConcentrationChart } from './charts/ParetoConcentrationChart';
import { ThreeSpatialPlot } from './charts/ThreeSpatialPlot';
import { VarianceBridgeChart } from './charts/VarianceBridgeChart';

interface ExecutiveDashboardViewProps {
  profile: DatasetProfile;
  analysis: DeterministicAnalysis;
  cockpit: CockpitConfig;
  effectiveAccentHex: string;
  slicerFilters: Record<string, string>;
  onChangeSlicer: (colName: string, value: string) => void;
  onResetSlicers: () => void;
  onOpenCockpit: () => void;
  onExportCsv: () => void;
  onExportXlsx: () => void;
}

const ARCHETYPE_LABELS: Record<LayoutArchetype, string> = {
  'bridge-led-executive': 'Bridge-Led Margin & Variance Layout',
  'horizon-stress-workbench': 'Horizon & Buffer Trajectory Layout',
  'concentration-audit-grid': 'Concentration & Diagnostic Grid',
  'spatial-topology-first': '3D Spatial Topology Lead',
};

export function ExecutiveDashboardView({
  profile,
  analysis,
  cockpit,
  effectiveAccentHex,
  slicerFilters,
  onChangeSlicer,
  onResetSlicers,
  onOpenCockpit,
  onExportCsv,
  onExportXlsx,
}: ExecutiveDashboardViewProps) {
  const [copiedSql, setCopiedSql] = useState(false);

  const isDark = cockpit.darkMode;
  const palette = THEME_PRESETS[cockpit.themePreset] ?? THEME_PRESETS['archival-noir'];
  const accentHex = effectiveAccentHex || palette.accentHex;
  const positiveHex = isDark ? '#10B981' : '#059669';
  const negativeHex = isDark ? '#F43F5E' : '#E11D48';
  const warningHex = isDark ? '#F59E0B' : '#D97706';

  const effectiveCurrency: CurrencyDetected =
    cockpit.currencyOverride !== 'AUTO' ? cockpit.currencyOverride : profile.detectedCurrency;

  const activeArchetype: LayoutArchetype =
    cockpit.layoutOverride === 'auto-fingerprint'
      ? analysis.layoutArchetype
      : cockpit.layoutOverride;

  const padClass =
    cockpit.density === 'compact'
      ? 'p-3.5 sm:p-4'
      : cockpit.density === 'spacious'
        ? 'p-5 sm:p-7'
        : 'p-4 sm:p-5';

  const radiusStyle = { borderRadius: `${cockpit.cardRadiusPx}px` };

  const activeFilterCount = Object.values(slicerFilters).filter(
    (v) => v && v !== 'ALL',
  ).length;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(analysis.verificationSql);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      setCopiedSql(false);
    }
  };

  const displayTitle = cockpit.customTitle.trim() || profile.datasetName;
  const displaySubtitle =
    cockpit.customSubtitle.trim() || analysis.primaryProblem.executiveQuestion;

  const cardCls = isDark
    ? 'border-[#c8a464]/20 bg-[#1a1816]/94 text-[#f4efe6]'
    : 'border-[#8f6a2a]/20 bg-[#ffffff]/96 text-[#181512]';
  const insetCls = isDark
    ? 'border-[#c8a464]/18 bg-[#121110] text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8] text-[#181512]';
  const mutedCls = isDark ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = isDark ? 'text-[#c8a464]' : 'text-[#8f6a2a]';
  const posCls = isDark ? 'text-[#10b981]' : 'text-[#059669]';
  const negCls = isDark ? 'text-[#f43f5e]' : 'text-[#e11d48]';
  const warnCls = isDark ? 'text-[#f59e0b]' : 'text-[#d97706]';

  const bridgeBlock = cockpit.showVarianceBridge ? (
    <NoirTiltCard
      key="bridge"
      dark={isDark}
      maxTilt={1.1}
      style={radiusStyle}
      className={`min-w-0 border ${cardCls} ${padClass}`}
    >
      <div className="mb-3 min-w-0">
        <h2 className="font-serif text-lg leading-snug">{analysis.bridgeTitle}</h2>
        <p className={`mt-0.5 text-xs ${mutedCls}`}>{analysis.bridgeSubtitle}</p>
      </div>
      <VarianceBridgeChart
        steps={analysis.bridgeSteps}
        currency={effectiveCurrency}
        numberSystem={cockpit.numberSystem}
        accentHex={accentHex}
        positiveHex={positiveHex}
        negativeHex={negativeHex}
        darkMode={isDark}
      />
    </NoirTiltCard>
  ) : null;

  const horizonBlock = cockpit.showHorizonChart ? (
    <NoirTiltCard
      key="horizon"
      dark={isDark}
      maxTilt={1.1}
      style={radiusStyle}
      className={`min-w-0 border ${cardCls} ${padClass}`}
    >
      <div className="mb-3 min-w-0">
        <h2 className="font-serif text-lg leading-snug">{analysis.horizonTitle}</h2>
        <p className={`mt-0.5 text-xs ${mutedCls}`}>{analysis.horizonSubtitle}</p>
      </div>
      <HorizonSeriesChart
        series={analysis.horizonSeries}
        primaryLabel={analysis.horizonPrimaryLabel}
        secondaryLabel={analysis.horizonSecondaryLabel}
        currency={effectiveCurrency}
        numberSystem={cockpit.numberSystem}
        accentHex={accentHex}
        secondaryHex={positiveHex}
        darkMode={isDark}
      />
    </NoirTiltCard>
  ) : null;

  const paretoBlock = cockpit.showParetoChart ? (
    <NoirTiltCard
      key="pareto"
      dark={isDark}
      maxTilt={1.1}
      style={radiusStyle}
      className={`min-w-0 border ${cardCls} ${padClass}`}
    >
      <div className="mb-3 min-w-0">
        <h2 className="font-serif text-lg leading-snug">{analysis.paretoTitle}</h2>
        <p className={`mt-0.5 text-xs ${mutedCls}`}>{analysis.paretoSubtitle}</p>
      </div>
      <ParetoConcentrationChart
        items={analysis.paretoItems}
        primaryLabel={analysis.paretoPrimaryLabel}
        secondaryLabel={analysis.paretoSecondaryLabel}
        currency={effectiveCurrency}
        numberSystem={cockpit.numberSystem}
        accentHex={accentHex}
        warningHex={warningHex}
        darkMode={isDark}
      />
    </NoirTiltCard>
  ) : null;

  const spatialBlock = cockpit.show3DSpatial ? (
    <section
      key="spatial"
      style={radiusStyle}
      className={`min-w-0 border p-4 ${cardCls}`}
    >
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-lg leading-snug truncate min-w-0" title={analysis.spatial3D.title}>
          {analysis.spatial3D.title}
        </h2>
        <span className={`font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 ${mutedCls}`}>
          {analysis.spatial3D.points.length} nodes · 3D Topology
        </span>
      </div>
      <ThreeSpatialPlot
        spec={analysis.spatial3D}
        darkMode={isDark}
        accentHex={accentHex}
        positiveHex={positiveHex}
        negativeHex={negativeHex}
        warningHex={warningHex}
        initialCameraPreset={cockpit.cameraPreset3D}
        onSelectEntity={(xVal) => {
          const matchingSlicer = analysis.availableSlicers.find(
            (s) => s.columnName === analysis.spatial3D.xAxisLabel && s.values.includes(xVal),
          );
          if (matchingSlicer) {
            const current = slicerFilters[matchingSlicer.columnName];
            onChangeSlicer(matchingSlicer.columnName, current === xVal ? 'ALL' : xVal);
          }
        }}
      />
    </section>
  ) : null;

  return (
    <div className="space-y-4 min-w-0">
      {/* Masthead & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 border-b border-current/12 pb-3.5">
        <div className="min-w-0 space-y-1">
          <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] ${mutedCls}`}>
            <span className={brassCls}>{analysis.primaryProblem.atlasCode}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Hash {analysis.fingerprintHash}</span>
            <span aria-hidden="true">·</span>
            <span>{ARCHETYPE_LABELS[activeArchetype]}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {profile.rowCount.toLocaleString()} rows / {profile.columnCount} cols
            </span>
          </div>
          <h1
            className="font-serif text-2xl sm:text-3xl leading-[1.12] tracking-[-0.015em] truncate"
            title={displayTitle}
          >
            {displayTitle}
          </h1>
          <p className={`text-xs sm:text-sm leading-relaxed ${mutedCls}`}>{displaySubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCockpit}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-opacity hover:opacity-85 whitespace-nowrap ${insetCls}`}
          >
            <SlidersHorizontal className={`h-3.5 w-3.5 ${brassCls}`} />
            <span>Cockpit &amp; Themes</span>
          </button>
          <MagneticButton
            onClick={onExportXlsx}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-opacity hover:opacity-85 whitespace-nowrap ${insetCls}`}
          >
            <FileSpreadsheet className={`h-3.5 w-3.5 ${posCls}`} />
            <span>Export .xlsx</span>
          </MagneticButton>
          <button
            type="button"
            onClick={onExportCsv}
            title="Download cleaned normalized tabular dataset as formula-safe UTF-8 CSV"
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-opacity hover:opacity-85 whitespace-nowrap ${insetCls}`}
          >
            <Download className="h-3.5 w-3.5" />
            <span>.csv</span>
          </button>
        </div>
      </div>

      {/* Deterministic Synthesis + Inline Slicers */}
      <section
        style={radiusStyle}
        className={`flex flex-col xl:flex-row xl:items-center justify-between gap-3 border px-4 py-3 min-w-0 ${cardCls}`}
      >
        <div className="min-w-0">
          <div className={`font-mono text-[10px] uppercase tracking-[0.06em] ${brassCls}`}>
            Deterministic Driver Synthesis · {analysis.primaryProblem.chapter}
          </div>
          <p className="mt-0.5 text-sm sm:text-base font-semibold leading-snug">
            {analysis.headlineFinding}
          </p>
          <p className={`mt-0.5 text-xs leading-relaxed ${mutedCls}`}>
            {analysis.executiveSummary}
          </p>
        </div>

        {analysis.availableSlicers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 xl:border-l xl:border-current/12 xl:pl-3">
            <span className={`font-mono text-[10px] uppercase tracking-wider ${mutedCls}`}>
              Slice
            </span>
            {analysis.availableSlicers.map((slicer) => (
              <label
                key={slicer.columnName}
                className="flex items-center gap-1.5 text-xs min-w-0"
              >
                <span className={`text-[11px] truncate max-w-[100px] ${mutedCls}`}>
                  {slicer.columnName}
                </span>
                <select
                  value={slicerFilters[slicer.columnName] ?? 'ALL'}
                  onChange={(e) => onChangeSlicer(slicer.columnName, e.target.value)}
                  aria-label={`Filter by ${slicer.columnName}`}
                  className={`h-7 max-w-[160px] rounded border px-2 font-mono text-[11px] ${insetCls}`}
                >
                  <option value="ALL">All ({slicer.values.length})</option>
                  {slicer.values.map((val) => (
                    <option key={val} value={val}>
                      {val}
                    </option>
                  ))}
                </select>
              </label>
            ))}

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={onResetSlicers}
                className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium whitespace-nowrap ${insetCls} ${brassCls}`}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset ({activeFilterCount})</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* 4-Column Tabular KPI Strip */}
      {cockpit.showKpiStrip && (
        <section
          aria-label="Key Financial and Operational Indicators"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5"
        >
          {analysis.kpis.map((kpi) => {
            const sentimentColor =
              kpi.sentiment === 'positive'
                ? posCls
                : kpi.sentiment === 'negative'
                  ? negCls
                  : kpi.sentiment === 'warning'
                    ? warnCls
                    : mutedCls;

            return (
              <NoirTiltCard
                key={kpi.id}
                data-testid="kpi-card"
                dark={isDark}
                maxTilt={1.5}
                style={radiusStyle}
                title={kpi.formulaNote}
                className={`min-w-0 border px-4 py-3.5 flex flex-col justify-between ${cardCls}`}
              >
                <div className={`truncate text-xs ${mutedCls}`} title={kpi.label}>
                  {kpi.label}
                </div>
                <div className="my-1.5 font-mono text-2xl font-semibold tracking-[-0.03em] tabular-nums truncate">
                  {kpi.formattedValue}
                </div>
                <div className="space-y-0.5 border-t border-current/10 pt-2 text-xs">
                  <div className={`font-medium truncate ${sentimentColor}`} title={kpi.deltaLabel}>
                    {kpi.deltaLabel}
                  </div>
                  <div
                    className={`font-mono text-[11px] tabular-nums truncate ${mutedCls}`}
                    title={kpi.unitHint}
                  >
                    {kpi.unitHint}
                  </div>
                </div>
              </NoirTiltCard>
            );
          })}
        </section>
      )}

      {/* Fingerprint-Driven Layout Archetype */}
      {activeArchetype === 'bridge-led-executive' && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            <div className="xl:col-span-7 min-w-0">{spatialBlock}</div>
            <div className="xl:col-span-5 min-w-0">{bridgeBlock}</div>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {horizonBlock}
            {paretoBlock}
          </div>
        </>
      )}

      {activeArchetype === 'horizon-stress-workbench' && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            <div className="xl:col-span-6 min-w-0">{spatialBlock}</div>
            <div className="xl:col-span-6 min-w-0">{horizonBlock}</div>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {bridgeBlock}
            {paretoBlock}
          </div>
        </>
      )}

      {activeArchetype === 'concentration-audit-grid' && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            <div className="xl:col-span-7 min-w-0">{spatialBlock}</div>
            <div className="xl:col-span-5 min-w-0">{bridgeBlock}</div>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {paretoBlock}
            {horizonBlock}
          </div>
        </>
      )}

      {activeArchetype === 'spatial-topology-first' && (
        <>
          {spatialBlock}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {bridgeBlock}
            {paretoBlock}
          </div>
          {horizonBlock}
        </>
      )}

      {/* Diagnostic Evidence Table & Reproducible Verification SQL */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {cockpit.showRootCauseTable && (
          <section
            style={radiusStyle}
            className={`min-w-0 border xl:col-span-7 ${cardCls} ${padClass}`}
          >
            <h2 className="font-serif text-lg">
              01. Diagnostic Drivers &amp; Action Summary
            </h2>
            <p className={`mt-0.5 mb-3.5 text-xs ${mutedCls}`}>
              {analysis.primaryProblem.methodologySummary}
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={`border-b border-current/12 ${mutedCls}`}>
                    <th className="py-2 pr-3 font-mono text-[10px] uppercase tracking-wider font-medium">
                      Candidate Driver
                    </th>
                    <th className="py-2 px-3 font-mono text-[10px] uppercase tracking-wider font-medium text-right">
                      Measured Evidence
                    </th>
                    <th className="py-2 pl-3 font-mono text-[10px] uppercase tracking-wider font-medium">
                      Verdict
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-current/8">
                  {analysis.hypotheses.map((h, idx) => (
                    <tr key={idx} className="hover:bg-current/[0.03] transition-colors">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium">{h.hypothesis}</div>
                        <div className={`mt-0.5 text-[11px] ${mutedCls}`}>{h.explanation}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                        {h.evidenceMetric}
                      </td>
                      <td className="py-2.5 pl-3 whitespace-nowrap font-mono text-[11px] font-medium">
                        <span
                          className={
                            h.verdict === 'Confirmed Driver'
                              ? negCls
                              : h.verdict === 'Secondary Factor'
                                ? warnCls
                                : posCls
                          }
                        >
                          {h.verdict}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 border-t border-current/12 pt-3.5">
              <h3 className={`font-mono text-[10px] uppercase tracking-wider mb-2 ${brassCls}`}>
                Recommended Next Actions
              </h3>
              <ol className={`space-y-1.5 text-xs list-decimal pl-4 ${mutedCls}`}>
                {analysis.recommendedActions.map((act, idx) => (
                  <li key={idx}>{act}</li>
                ))}
              </ol>
            </div>
          </section>
        )}

        {cockpit.showSqlRepro && (
          <section
            style={radiusStyle}
            className={`min-w-0 border xl:col-span-5 flex flex-col justify-between ${cardCls} ${padClass}`}
          >
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="font-serif text-lg">02. Reproducible Verification SQL</h2>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-[11px] font-medium transition-opacity hover:opacity-85 whitespace-nowrap shrink-0 ${insetCls}`}
                >
                  {copiedSql ? (
                    <>
                      <Check className={`w-3.5 h-3.5 ${posCls}`} />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy SQL</span>
                    </>
                  )}
                </button>
              </div>
              <p className={`mb-3 text-xs ${mutedCls}`}>
                {analysis.primaryProblem.antiSlopGrainRule}
              </p>

              <pre
                className={`max-w-full overflow-x-auto rounded-md border p-3 font-mono text-[11px] leading-relaxed ${insetCls}`}
              >
                {analysis.verificationSql}
              </pre>
            </div>

            <div className={`mt-4 border-t border-current/12 pt-3 text-[11px] ${mutedCls}`}>
              Canonical Schemas Matched:{' '}
              <span className="font-mono">{analysis.primaryProblem.canonicalSchemas.join(' · ')}</span>{' '}
              <span className="font-mono tabular-nums">
                ({analysis.primaryProblem.confidenceScore}% schema coverage)
              </span>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
