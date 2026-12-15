import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileSpreadsheet,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { formatMetricValue } from '../engine/formatters';
import {
  CurrencyDetected,
  DatasetProfile,
  DeterministicAnalysis,
  MillionRowBenchmarkResult,
  NumberFormatSystem,
  ParsedDataset,
} from '../engine/types';
import { runMultiThreadedMillionRowBenchmark } from '../engine/wasmKernel';
import { MagneticButton } from './ArchivalMotion';

interface LiveLedgerEngineViewProps {
  dataset: ParsedDataset;
  profile: DatasetProfile;
  analysis: DeterministicAnalysis;
  darkMode?: boolean;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: 'AUTO' | CurrencyDetected;
  isModifiedFromBundled: boolean;
  workerBusy?: boolean;
  onUploadFile: (file: File) => void;
  onIngestRawText: (rawText: string, fileName: string) => void;
  onUpdateCell: (rowIndex: number, colIndex: number, newValue: string) => void;
  onApplyScenarioTweak: () => void;
  onResetBundledDataset: () => void;
}

interface LedgerCellEditorProps {
  rowIndex: number;
  colIndex: number;
  colName: string;
  isNumeric: boolean;
  value: string;
  onCommit: (rowIndex: number, colIndex: number, nextValue: string) => void;
}

function LedgerCellEditor({
  rowIndex,
  colIndex,
  colName,
  isNumeric,
  value,
  onCommit,
}: LedgerCellEditorProps) {
  const [draft, setDraft] = useState(value);
  const dirtyRef = useRef(false);
  const draftRef = useRef(value);
  const lastPropRef = useRef(value);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    lastPropRef.current = value;
    if (!dirtyRef.current) {
      setDraft(value);
      draftRef.current = value;
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      if (draftRef.current !== lastPropRef.current) {
        onCommit(rowIndex, colIndex, draftRef.current);
      }
    }
  };

  const handleChange = (next: string) => {
    setDraft(next);
    draftRef.current = next;
    dirtyRef.current = true;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      flush();
    }, 180);
  };

  const isMultiline = draft.includes('\n') || draft.includes('\r');
  const baseCls = `w-full min-w-[96px] max-w-[240px] rounded bg-transparent px-1.5 py-1 hover:bg-current/[0.05] focus:bg-[var(--bg-inset)] focus:outline-none ${
    isNumeric ? 'text-right font-mono tabular-nums' : 'text-left'
  }`;

  if (isMultiline) {
    const lineCount = Math.min(4, Math.max(2, draft.split(/\r?\n/).length));
    return (
      <textarea
        rows={lineCount}
        value={draft}
        title={draft}
        aria-label={`Row ${rowIndex + 1} ${colName}`}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={flush}
        className={`${baseCls} whitespace-pre-wrap resize-y leading-snug`}
      />
    );
  }

  return (
    <input
      type="text"
      value={draft}
      title={draft}
      aria-label={`Row ${rowIndex + 1} ${colName}`}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={flush}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          flush();
        }
      }}
      className={`${baseCls} truncate`}
    />
  );
}

const PAGE_SIZE = 100;

export function LiveLedgerEngineView({
  dataset,
  profile,
  analysis,
  darkMode = true,
  numberSystem = 'indian-lakh-crore',
  currencyOverride = 'AUTO',
  isModifiedFromBundled,
  workerBusy = false,
  onUploadFile,
  onIngestRawText,
  onUpdateCell,
  onApplyScenarioTweak,
  onResetBundledDataset,
}: LiveLedgerEngineViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const benchLockRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hasHScroll, setHasHScroll] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [page, setPage] = useState(0);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [pastedName, setPastedName] = useState('Custom SMB Ledger');
  const [pasteError, setPasteError] = useState('');

  // Multi-threaded WebAssembly Million-Row Stress Benchmark state
  const [benchTargetRows, setBenchTargetRows] = useState<number>(1_000_000);
  const [benchRunning, setBenchRunning] = useState(false);
  const [benchProgress, setBenchProgress] = useState(0);
  const [benchResult, setBenchResult] = useState<MillionRowBenchmarkResult | null>(null);

  useEffect(() => {
    setPage(0);
  }, [dataset.id, searchQuery]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    e.target.value = '';
  };

  const handlePasteSubmit = () => {
    const trimmed = pastedText.trim();
    if (
      trimmed.length < 5 ||
      (!trimmed.includes(',') &&
        !trimmed.includes('\t') &&
        !trimmed.includes(';') &&
        !trimmed.startsWith('['))
    ) {
      setPasteError(
        'Paste valid CSV, TSV, semicolon-delimited, or JSON array records including a header row.',
      );
      return;
    }
    setPasteError('');
    onIngestRawText(trimmed, pastedName.trim() || 'Custom SMB Ledger');
    setPasteModalOpen(false);
    setPastedText('');
  };

  const handleRunMillionBenchmark = async () => {
    if (benchLockRef.current || benchRunning) return;
    benchLockRef.current = true;
    setBenchRunning(true);
    setBenchProgress(5);
    try {
      const res = await runMultiThreadedMillionRowBenchmark(benchTargetRows, (pct) =>
        setBenchProgress(pct),
      );
      setBenchResult(res);
    } finally {
      benchLockRef.current = false;
      setBenchRunning(false);
      setBenchProgress(100);
    }
  };

  const benchCurrency: CurrencyDetected =
    currencyOverride !== 'AUTO' ? currencyOverride : 'INR';
  const fmtBenchStat = (
    sc: MillionRowBenchmarkResult['sampleColumns'][number],
    val: number,
  ) =>
    formatMetricValue(val, {
      currency: sc.storageCode === 'M' ? benchCurrency : 'NONE',
      system: numberSystem,
      isRatio: sc.storageCode === 'R',
      compact: true,
    });

  const matchingIndices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const indices: number[] = [];
    for (let r = 0; r < dataset.rows.length; r++) {
      const row = dataset.rows[r];
      if (!q || row.some((c) => c.toLowerCase().includes(q))) {
        indices.push(r);
      }
    }
    return indices;
  }, [dataset.rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(matchingIndices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const startIdx = safePage * PAGE_SIZE;
  const pageIndices = matchingIndices.slice(startIdx, startIdx + PAGE_SIZE);

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const syncScroll = () => {
      const overflow = el.scrollWidth > el.clientWidth + 2;
      setHasHScroll(overflow);
      setCanScrollRight(overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    syncScroll();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncScroll) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncScroll);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncScroll);
    };
  }, [dataset.id, profile.columns.length, safePage]);

  const cardCls = darkMode
    ? 'border-[#c8a464]/20 bg-[#1a1816]/94 text-[#f4efe6]'
    : 'border-[#8f6a2a]/20 bg-[#ffffff]/96 text-[#181512]';
  const insetCls = darkMode
    ? 'border-[#c8a464]/18 bg-[#121110] text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8] text-[#181512]';
  const mutedCls = darkMode ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = darkMode ? 'text-[#c8a464]' : 'text-[#8f6a2a]';
  const posCls = darkMode ? 'text-[#10b981]' : 'text-[#059669]';
  const negCls = darkMode ? 'text-[#f43f5e]' : 'text-[#e11d48]';
  const primaryCtaCls = darkMode
    ? 'bg-[#c8a464] text-[#121110] hover:bg-[#d8b476]'
    : 'bg-[#181512] text-[#faf7f2] hover:bg-[#302a23]';

  return (
    <div className="space-y-5 min-w-0">
      {/* Header & Ingestion Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 border-b border-current/12 pb-3.5">
        <div className="min-w-0">
          <div className={`flex flex-wrap items-center gap-2 font-mono text-[11px] mb-1 ${mutedCls}`}>
            <span className={brassCls}>Format {dataset.sourceFormat}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Parse {dataset.parseTimeMs} ms</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Hash {analysis.fingerprintHash}</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl tracking-[-0.015em]">
            Live Ledger Editor &amp; Multi-Threaded WASM Engine
          </h1>
          <p className={`mt-1 text-xs sm:text-sm ${mutedCls}`}>
            Upload any CSV, TSV, JSON, or macro-free .xlsx sheet, edit cells live, or benchmark
            parallel columnar profiling inside your browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,.json,.xlsx,.xlsm"
            aria-label="Upload local ledger file"
            onChange={handleFileChange}
            className="hidden"
          />
          <MagneticButton
            disabled={workerBusy}
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold whitespace-nowrap ${primaryCtaCls}`}
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>{workerBusy ? 'Parsing in Worker...' : 'Upload CSV / XLSX / JSON'}</span>
          </MagneticButton>
          <button
            type="button"
            onClick={() => setPasteModalOpen((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap ${insetCls}`}
          >
            <FileSpreadsheet className={`w-3.5 h-3.5 shrink-0 ${brassCls}`} />
            <span>Paste Raw Dataset</span>
          </button>
          <button
            type="button"
            onClick={onApplyScenarioTweak}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap ${insetCls}`}
            title="Deterministically perturb measure figures to verify fingerprint and layout adaptation"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${brassCls}`} />
            <span>Simulate What-If Tweak</span>
          </button>
          {isModifiedFromBundled && (
            <button
              type="button"
              onClick={onResetBundledDataset}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap ${insetCls} ${brassCls}`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Restore Baseline</span>
            </button>
          )}
        </div>
      </div>

      {/* Paste Raw CSV / JSON Drawer */}
      {pasteModalOpen && (
        <section className={`rounded-lg border p-4 sm:p-5 space-y-3 ${cardCls}`}>
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg">Paste CSV, TSV, Semicolon, or JSON Dataset</h2>
            <button
              type="button"
              onClick={() => setPasteModalOpen(false)}
              className={`text-xs hover:underline ${mutedCls}`}
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block text-xs">
              <span className={mutedCls}>Dataset Name</span>
              <input
                type="text"
                value={pastedName}
                onChange={(e) => setPastedName(e.target.value)}
                className={`mt-1 h-8 w-full rounded-md border px-2.5 text-xs ${insetCls}`}
              />
            </label>
          </div>
          <label className="block text-xs">
            <span className={mutedCls}>Raw Records (include header row)</span>
            <textarea
              rows={6}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={
                'invoice_id,customer,issue_date,gross_inr,applied_inr,disputed_inr\nINV-101,Kala Craft Goods,2026-10-01,145000,45000,12000'
              }
              className={`mt-1 w-full rounded-md border p-3 font-mono text-xs ${insetCls}`}
            />
          </label>
          {pasteError && (
            <div
              role="alert"
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${insetCls} ${negCls}`}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{pasteError}</span>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handlePasteSubmit}
              className={`inline-flex h-8 items-center rounded-md px-4 text-xs font-semibold ${primaryCtaCls}`}
            >
              Profile &amp; Build Deterministic View
            </button>
          </div>
        </section>
      )}

      {/* Multi-Threaded WebAssembly Million-Row Columnar Benchmark */}
      <section className={`rounded-lg border p-4 sm:p-5 space-y-4 ${cardCls}`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className={`flex items-center gap-2 font-mono text-[11px] ${brassCls}`}>
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Streaming 262K RecordBatches · WebAssembly Welford f64 Kernel
              </span>
            </div>
            <h2 className="font-serif text-lg mt-0.5">
              High-Throughput Multi-Million-Row Columnar Profiler
            </h2>
            <p className={`text-xs mt-0.5 ${mutedCls}`}>
              Streams up to 20,000,000 rows × 10 columns in constant L3-cache RecordBatches across
              concurrent WebAssembly workers inside your browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="flex items-center gap-1.5 text-xs">
              <span className={mutedCls}>Row Scale</span>
              <select
                value={benchTargetRows}
                disabled={benchRunning}
                onChange={(e) => setBenchTargetRows(Number(e.target.value))}
                aria-label="Benchmark row count"
                className={`h-8 rounded-md border px-2 font-mono text-xs tabular-nums disabled:opacity-50 ${insetCls}`}
              >
                <option value={1_000_000}>1,000,000 rows</option>
                <option value={5_000_000}>5,000,000 rows</option>
                <option value={20_000_000}>20,000,000 rows</option>
              </select>
            </label>

            <MagneticButton
              disabled={benchRunning}
              aria-disabled={benchRunning}
              aria-busy={benchRunning}
              onClick={handleRunMillionBenchmark}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none ${primaryCtaCls}`}
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>{benchRunning ? `Profiling (${benchProgress}%)...` : 'Run Parallel Benchmark'}</span>
            </MagneticButton>
          </div>
        </div>

        {benchResult && (
          <div className="border-t border-current/12 pt-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div>
                <span className={mutedCls}>Rows Profiled</span>
                <div className="font-mono text-base font-semibold tabular-nums">
                  {formatMetricValue(benchResult.totalRows, {
                    currency: 'NONE',
                    system: numberSystem,
                    compact: false,
                  })}
                </div>
              </div>
              <div>
                <span className={mutedCls}>Throughput</span>
                <div className={`font-mono text-base font-semibold tabular-nums ${posCls}`}>
                  {formatMetricValue(benchResult.rowsPerSecond, {
                    currency: 'NONE',
                    system: numberSystem,
                    compact: true,
                  })}{' '}
                  rows/s
                </div>
              </div>
              <div>
                <span className={mutedCls}>Total Wall Time</span>
                <div className="font-mono text-base font-semibold tabular-nums">
                  {benchResult.totalElapsedMs} ms
                </div>
              </div>
              <div>
                <span className={mutedCls}>WASM Kernel Time</span>
                <div className="font-mono text-base font-semibold tabular-nums">
                  {benchResult.columnarProfileMs} ms
                </div>
              </div>
              <div>
                <span className={mutedCls}>Parallel Workers</span>
                <div className="font-mono text-base font-semibold tabular-nums">
                  {benchResult.workerThreads} threads · {benchResult.megabytesProcessed} MB
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={`border-b border-current/12 font-mono text-[10px] uppercase tracking-wider ${mutedCls}`}>
                    <th className="py-2 pr-3 font-medium">Column</th>
                    <th className="py-2 px-3 font-medium">Code</th>
                    <th className="py-2 px-3 font-medium">Classified Behavior</th>
                    <th className="py-2 px-3 font-medium text-right">Welford Mean</th>
                    <th className="py-2 px-3 font-medium text-right">StdDev</th>
                    <th className="py-2 pl-3 font-medium text-right">Min / Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-current/8 font-mono tabular-nums">
                  {benchResult.sampleColumns.map((sc) => (
                    <tr key={sc.name}>
                      <td className="py-1.5 pr-3 font-semibold">{sc.name}</td>
                      <td className={`py-1.5 px-3 ${brassCls}`}>{sc.storageCode}</td>
                      <td className={`py-1.5 px-3 font-sans ${mutedCls}`}>{sc.numericBehavior}</td>
                      <td className="py-1.5 px-3 text-right">
                        {fmtBenchStat(sc, sc.mean)}
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        {fmtBenchStat(sc, sc.stdDev)}
                      </td>
                      <td className={`py-1.5 pl-3 text-right ${mutedCls}`}>
                        {fmtBenchStat(sc, sc.min)} → {fmtBenchStat(sc, sc.max)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Interactive Editable Ledger Grid with 10,000+ Row Truncation & Pagination */}
      <section className={`rounded-lg border overflow-hidden min-w-0 ${cardCls}`}>
        <div className="p-4 border-b border-current/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-serif text-lg">
              Interactive Editable Ledger ({dataset.rows.length.toLocaleString()} rows)
            </h2>
            <p className={`text-xs font-mono tabular-nums ${mutedCls}`}>
              Showing {matchingIndices.length === 0 ? 0 : startIdx + 1}–
              {Math.min(startIdx + PAGE_SIZE, matchingIndices.length)} of{' '}
              {matchingIndices.length.toLocaleString()} matching rows · Hash{' '}
              {analysis.fingerprintHash}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="relative flex items-center w-full sm:w-56">
              <Search className={`pointer-events-none absolute left-2.5 h-3.5 w-3.5 ${mutedCls}`} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search rows..."
                aria-label="Search ledger rows"
                className={`h-8 w-full rounded-md border pl-8 pr-2.5 text-xs ${insetCls}`}
              />
            </label>

            {totalPages > 1 && (
              <div className="flex items-center gap-1 font-mono text-[11px]">
                <button
                  type="button"
                  disabled={safePage === 0}
                  aria-label="Previous ledger page"
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded border disabled:opacity-40 ${insetCls}`}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className={`px-1.5 tabular-nums ${mutedCls}`}>
                  {safePage + 1}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages - 1}
                  aria-label="Next ledger page"
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded border disabled:opacity-40 ${insetCls}`}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {hasHScroll && (
          <div
            className={`px-4 py-1.5 border-b border-current/10 flex items-center justify-between gap-2 text-[11px] font-mono ${insetCls} ${mutedCls}`}
          >
            <span>
              {canScrollRight
                ? `Scroll horizontally for remaining columns (${profile.columns.length} cols) →`
                : `Showing rightmost columns (${profile.columns.length} total) · Scroll left ←`}
            </span>
            {canScrollRight && (
              <button
                type="button"
                onClick={() => {
                  const el = tableScrollRef.current;
                  if (el) el.scrollBy({ left: 260, behavior: 'smooth' });
                }}
                className={`underline shrink-0 ${brassCls}`}
              >
                Scroll →
              </button>
            )}
          </div>
        )}

        <div
          ref={tableScrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const overflow = el.scrollWidth > el.clientWidth + 2;
            setHasHScroll(overflow);
            setCanScrollRight(overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
          }}
          className="overflow-x-auto max-h-[440px]"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className={`sticky top-0 z-10 border-b border-current/15 ${insetCls}`}>
              <tr>
                <th className={`py-2.5 px-3 font-mono text-[10px] uppercase font-medium w-12 ${mutedCls}`}>
                  Row
                </th>
                {profile.columns.map((col) => (
                  <th
                    key={col.index}
                    title={col.name}
                    className={`py-2.5 px-3 font-semibold whitespace-nowrap max-w-[200px] truncate ${
                      col.isNumeric ? 'text-right' : 'text-left'
                    }`}
                  >
                    <span>{col.name}</span>
                    <span className={`ml-1.5 font-mono font-normal ${brassCls}`}>
                      /{col.storageCode}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-current/8">
              {pageIndices.length === 0 ? (
                <tr>
                  <td
                    colSpan={profile.columns.length + 1}
                    className={`px-4 py-8 text-center text-xs ${mutedCls}`}
                  >
                    No rows match &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                pageIndices.map((originalIdx) => {
                  const cells = dataset.rows[originalIdx] ?? [];
                  return (
                    <tr key={originalIdx} className="hover:bg-current/[0.03] transition-colors">
                      <td className={`py-1.5 px-3 font-mono tabular-nums ${mutedCls}`}>
                        {originalIdx + 1}
                      </td>
                      {profile.columns.map((col) => {
                        const cellVal = cells[col.index] ?? '';
                        return (
                          <td key={col.index} className="py-1 px-2 max-w-[240px] align-top">
                            <LedgerCellEditor
                              key={`${dataset.id}-${originalIdx}-${col.index}`}
                              rowIndex={originalIdx}
                              colIndex={col.index}
                              colName={col.name}
                              isNumeric={col.isNumeric}
                              value={cellVal}
                              onCommit={onUpdateCell}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
