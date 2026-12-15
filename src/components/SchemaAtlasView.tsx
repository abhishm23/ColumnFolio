import { useState } from 'react';
import { formatMetricValue } from '../engine/formatters';
import {
  ColumnProfile,
  CurrencyDetected,
  DatasetProfile,
  NumberFormatSystem,
  StorageCode,
} from '../engine/types';
import { NoirTiltCard } from './ArchivalMotion';

interface SchemaAtlasViewProps {
  profile: DatasetProfile;
  darkMode?: boolean;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: 'AUTO' | CurrencyDetected;
}

const AGGREGATION_RULE_LABELS: Record<ColumnProfile['aggregationRule'], string> = {
  SUM: 'Sum',
  LAST_SNAPSHOT: 'Latest Snapshot',
  WEIGHTED_MEAN: 'Weighted Mean',
  COUNT_DISTINCT: 'Count Distinct',
  GROUP_BY: 'Group By',
};

const STORAGE_CODE_LEGEND: { code: StorageCode; label: string; rule: string }[] = [
  { code: 'K', label: 'Entity / Foreign Key', rule: 'Preserve leading zeros; count distinct only' },
  { code: 'S', label: 'Nominal / Period Category', rule: 'Group or slice; check hierarchy rollups' },
  { code: 'D', label: 'Calendar Date', rule: 'Separate event, issue, due, and value dates' },
  { code: 'T', label: 'Minute Timestamp', rule: 'Separate physical event_at vs book posted_at' },
  { code: 'N', label: 'Discrete Integer Count', rule: 'Additive count, age, DPD, or duration minutes' },
  { code: 'M', label: 'Monetary Value', rule: 'Distinguish additive cash flows vs stock balances' },
  { code: 'Q', label: 'Measured Quantity', rule: 'Physical units, kWh, hours, or inventory lots' },
  { code: 'R', label: 'Rate / Percentage / Ratio', rule: 'Never average unweighted; weight by exposure' },
  { code: 'B', label: 'Binary Control Flag', rule: '0/1 compliance, verification, or match state' },
];

export function SchemaAtlasView({
  profile,
  darkMode = true,
  numberSystem = 'indian-lakh-crore',
  currencyOverride = 'AUTO',
}: SchemaAtlasViewProps) {
  const [selectedColIdx, setSelectedColIdx] = useState<number>(0);
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  const filteredColumns =
    roleFilter === 'ALL'
      ? profile.columns
      : profile.columns.filter((c) => c.storageCode === roleFilter);

  const selectedCol: ColumnProfile = profile.columns[selectedColIdx] ?? profile.columns[0];
  const effectiveCurrency =
    currencyOverride !== 'AUTO' ? currencyOverride : profile.detectedCurrency;

  const fmtCol = (col: ColumnProfile, v: number) =>
    formatMetricValue(v, {
      currency: col.storageCode === 'M' ? effectiveCurrency : 'NONE',
      system: numberSystem,
      isRatio: col.storageCode === 'R' && col.numericBehavior === 'Percentage / Basis Points / Ratio',
      compact: true,
    });

  const cardCls = darkMode
    ? 'border-[#c8a464]/20 bg-[#1a1816]/94 text-[#f4efe6]'
    : 'border-[#8f6a2a]/20 bg-[#ffffff]/96 text-[#181512]';
  const insetCls = darkMode
    ? 'border-[#c8a464]/18 bg-[#121110] text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8] text-[#181512]';
  const mutedCls = darkMode ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = darkMode ? 'text-[#c8a464]' : 'text-[#8f6a2a]';

  return (
    <div className="space-y-5 min-w-0">
      {/* Header */}
      <div className="border-b border-current/12 pb-3.5">
        <div className={`flex flex-wrap items-center gap-2 font-mono text-xs mb-1 ${mutedCls}`}>
          <span className={brassCls}>{profile.grainDescription}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">Completeness {profile.completenessPct.toFixed(1)}%</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Profiled in {profile.profileTimeMs} ms ({profile.throughputRowsPerSec.toLocaleString()} rows/s)
          </span>
          <span aria-hidden="true">·</span>
          <span>{profile.wasmAccelerated ? 'WASM Linear-Memory Active' : 'TypedArray Engine'}</span>
        </div>
        <h1 className="font-serif text-2xl sm:text-3xl tracking-[-0.015em]">
          Deterministic Schema &amp; Value Distribution Atlas
        </h1>
        <p className={`mt-1 text-xs sm:text-sm ${mutedCls}`}>
          100% rule-based column taxonomy classifying storage types, cumulative stock balances vs
          signed additive flows, ratios, and grain hazards.
        </p>
      </div>

      {/* Grain & Anti-Double-Counting Guardrails */}
      <section className={`rounded-lg border p-4 sm:p-5 ${cardCls}`}>
        <h2 className={`font-mono text-[11px] uppercase tracking-wider mb-2 ${brassCls}`}>
          Active Grain &amp; Aggregation Guardrails ({profile.guardrails.length})
        </h2>
        <ul className={`space-y-1.5 text-xs list-disc pl-4 ${mutedCls}`}>
          {profile.guardrails.map((g, i) => (
            <li key={i}>{g}</li>
          ))}
        </ul>
      </section>

      {/* Interactive Storage Code Filter Tabs */}
      <div className={`flex flex-wrap items-center gap-1 rounded-lg border p-1 max-w-full w-fit ${insetCls}`}>
        <button
          type="button"
          onClick={() => setRoleFilter('ALL')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            roleFilter === 'ALL'
              ? darkMode
                ? 'bg-[#c8a464] text-[#121110] font-semibold'
                : 'bg-[#181512] text-[#faf7f2] font-semibold'
              : mutedCls
          }`}
        >
          All Columns ({profile.columnCount})
        </button>
        {STORAGE_CODE_LEGEND.map((item) => {
          const count = profile.columns.filter((c) => c.storageCode === item.code).length;
          if (count === 0) return null;
          const active = roleFilter === item.code;
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => setRoleFilter(item.code)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? darkMode
                    ? 'bg-[#c8a464] text-[#121110] font-semibold'
                    : 'bg-[#181512] text-[#faf7f2] font-semibold'
                  : mutedCls
              }`}
            >
              {item.code} · {item.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Master Column Table + Deep Distribution Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start min-w-0">
        <section className={`xl:col-span-8 min-w-0 rounded-lg border overflow-hidden ${cardCls}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className={`border-b border-current/12 text-[10px] font-mono uppercase tracking-wider ${insetCls} ${mutedCls}`}>
                  <th className="py-2.5 px-2 font-medium">#</th>
                  <th className="py-2.5 px-2.5 font-medium">Column Name</th>
                  <th className="py-2.5 px-2 font-medium whitespace-nowrap">Code / SQL</th>
                  <th className="py-2.5 px-2 font-medium">Functional Role</th>
                  <th className="py-2.5 px-2 font-medium">Value Behavior</th>
                  <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">Distinct</th>
                  <th className="py-2.5 px-2.5 font-medium text-right whitespace-nowrap">Rollup Rule</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-current/8">
                {filteredColumns.map((col) => {
                  const isSelected = selectedCol?.index === col.index;
                  return (
                    <tr
                      key={col.index}
                      onClick={() => setSelectedColIdx(col.index)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? darkMode
                            ? 'bg-[#c8a464]/14'
                            : 'bg-[#8f6a2a]/12'
                          : 'hover:bg-current/[0.03]'
                      }`}
                    >
                      <td className={`py-2 px-2 font-mono tabular-nums ${mutedCls}`}>
                        {col.index + 1}
                      </td>
                      <td className="py-2 px-2.5 font-semibold max-w-[125px] truncate" title={col.name}>
                        {col.name}
                      </td>
                      <td className="py-2 px-2 font-mono whitespace-nowrap">
                        <strong className={brassCls}>{col.storageCode}</strong> · {col.sqlType}
                      </td>
                      <td className={`py-2 px-2 max-w-[115px] truncate ${mutedCls}`} title={col.functionalRole}>
                        {col.functionalRole}
                      </td>
                      <td className={`py-2 px-2 max-w-[120px] truncate ${mutedCls}`} title={col.numericBehavior}>
                        {col.numericBehavior}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {col.distinctCount.toLocaleString()}{' '}
                        <span className={mutedCls}>({Math.round(col.uniquenessRatio * 100)}%)</span>
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                        {AGGREGATION_RULE_LABELS[col.aggregationRule] ?? col.aggregationRule}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Deep Column Distribution Inspector */}
        {selectedCol && (
          <NoirTiltCard
            dark={darkMode}
            maxTilt={1.1}
            className={`xl:col-span-4 min-w-0 rounded-lg border p-5 space-y-4 ${cardCls}`}
          >
            <div className="border-b border-current/12 pb-3">
              <div className={`font-mono text-[11px] ${mutedCls}`}>
                Column {selectedCol.index + 1} of {profile.columnCount} · Code{' '}
                <span className={brassCls}>{selectedCol.storageCode}</span> ({selectedCol.sqlType})
              </div>
              <h2 className="font-serif text-xl mt-0.5 truncate" title={selectedCol.name}>
                {selectedCol.name}
              </h2>
              <div className={`text-xs mt-1 ${mutedCls}`}>
                {selectedCol.functionalRole} · {selectedCol.numericBehavior}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className={mutedCls}>Valid / Null Rows</div>
                <div className="font-mono tabular-nums font-semibold mt-0.5">
                  {selectedCol.validCount.toLocaleString()} / {selectedCol.nullCount}
                </div>
              </div>
              <div>
                <div className={mutedCls}>Distinct Cardinality</div>
                <div className="font-mono tabular-nums font-semibold mt-0.5">
                  {selectedCol.distinctCount.toLocaleString()} ({(selectedCol.uniquenessRatio * 100).toFixed(1)}%)
                </div>
              </div>
            </div>

            {selectedCol.isNumeric ? (
              <>
                <div className="border-t border-current/12 pt-3 grid grid-cols-2 gap-y-2.5 gap-x-3 text-xs">
                  <div>
                    <span className={mutedCls}>Mean / StdDev</span>
                    <div className="font-mono tabular-nums font-medium">
                      {fmtCol(selectedCol, selectedCol.mean)} ± {fmtCol(selectedCol, selectedCol.stdDev)}
                    </div>
                  </div>
                  <div>
                    <span className={mutedCls}>Additive Sum</span>
                    <div className="font-mono tabular-nums font-medium">
                      {selectedCol.isCumulativeOrStock
                        ? 'Blocked (Stock)'
                        : fmtCol(selectedCol, selectedCol.sum)}
                    </div>
                  </div>
                  <div>
                    <span className={mutedCls}>Min / Median / Max</span>
                    <div className="font-mono tabular-nums font-medium">
                      {fmtCol(selectedCol, selectedCol.min)} / {fmtCol(selectedCol, selectedCol.median)} /{' '}
                      {fmtCol(selectedCol, selectedCol.max)}
                    </div>
                  </div>
                  <div>
                    <span className={mutedCls}>IQR (P25–P75)</span>
                    <div className="font-mono tabular-nums font-medium">
                      {fmtCol(selectedCol, selectedCol.p25)} – {fmtCol(selectedCol, selectedCol.p75)}
                    </div>
                  </div>
                  <div>
                    <span className={mutedCls}>Skewness / Outliers</span>
                    <div className="font-mono tabular-nums font-medium">
                      {selectedCol.skewness.toFixed(2)} / {selectedCol.outlierCount} rows
                    </div>
                  </div>
                  <div>
                    <span className={mutedCls}>Monotonicity / Negatives</span>
                    <div className="font-mono tabular-nums font-medium">
                      {(selectedCol.monotonicRatio * 100).toFixed(0)}% / {selectedCol.negativeCount} neg
                    </div>
                  </div>
                </div>

                {/* Distribution Histogram */}
                {selectedCol.histogram.length > 0 && (
                  <div className="border-t border-current/12 pt-3">
                    <div className="text-xs font-semibold mb-2">Value Distribution Histogram</div>
                    <div className="flex items-end gap-1 h-24 pt-2">
                      {(() => {
                        let maxBin = 1;
                        for (let i = 0; i < selectedCol.histogram.length; i++) {
                          if (selectedCol.histogram[i].count > maxBin) {
                            maxBin = selectedCol.histogram[i].count;
                          }
                        }
                        return selectedCol.histogram.map((bin, idx) => {
                          const hPct = Math.max(6, (bin.count / maxBin) * 100);
                          return (
                            <div
                              key={idx}
                              title={`${bin.label}: ${bin.count} rows`}
                              className="flex-1 flex flex-col items-center justify-end h-full group"
                            >
                              <div
                                className={`w-full rounded-t-xs transition-opacity opacity-85 group-hover:opacity-100 ${
                                  darkMode ? 'bg-[#c8a464]' : 'bg-[#8f6a2a]'
                                }`}
                                style={{ height: `${hPct}%` }}
                              />
                            </div>
                          );
                        });
                      })()}
                    </div>
                    <div className={`flex justify-between font-mono text-[10px] tabular-nums mt-1 ${mutedCls}`}>
                      <span>{fmtCol(selectedCol, selectedCol.min)}</span>
                      <span>{fmtCol(selectedCol, selectedCol.max)}</span>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="border-t border-current/12 pt-3 space-y-2">
                <div className="text-xs font-semibold">Top Frequent Values</div>
                {selectedCol.topCategories.map((cat, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex justify-between gap-2 text-xs">
                      <span className="font-medium truncate max-w-[180px]" title={cat.value}>
                        {cat.value}
                      </span>
                      <span className={`font-mono tabular-nums shrink-0 ${mutedCls}`}>
                        {cat.count} ({(cat.share * 100).toFixed(1)}%)
                      </span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${insetCls}`}>
                      <div
                        className={darkMode ? 'h-full bg-[#c8a464]' : 'h-full bg-[#8f6a2a]'}
                        style={{ width: `${Math.max(3, cat.share * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className={`border-t border-current/12 pt-3 text-xs ${mutedCls}`}>
              <strong className={darkMode ? 'text-[#f4efe6]' : 'text-[#181512]'}>
                Deterministic Guardrail:{' '}
              </strong>
              {selectedCol.guardrailNote}
            </div>
          </NoirTiltCard>
        )}
      </div>

      {/* Reference Taxonomy Legend */}
      <section className={`rounded-lg border p-4 sm:p-5 ${cardCls}`}>
        <h2 className={`font-mono text-[11px] uppercase tracking-wider mb-3 ${brassCls}`}>
          ColumnFolio 9-Code Storage Taxonomy
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-2.5 text-xs">
          {STORAGE_CODE_LEGEND.map((item) => (
            <div key={item.code} className="flex items-baseline gap-2">
              <span className={`font-mono font-bold w-4 shrink-0 ${brassCls}`}>{item.code}</span>
              <span className={mutedCls}>
                <strong className={darkMode ? 'text-[#f4efe6]' : 'text-[#181512]'}>
                  {item.label}
                </strong>{' '}
                — {item.rule}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
