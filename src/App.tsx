import {
  AlertTriangle,
  Code2,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Lock,
  Mail,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  MagneticButton,
  NoirAmbientField,
  NoirTiltCard,
} from './components/ArchivalMotion';
import { CockpitView } from './components/CockpitView';
import { ColumnFolioHeader } from './components/ColumnFolioHeader';
import { ExecutiveDashboardView } from './components/ExecutiveDashboardView';
import { LiveLedgerEngineView } from './components/LiveLedgerEngineView';
import { SchemaAtlasView } from './components/SchemaAtlasView';
import {
  COLUMNFOLIO_CONTACT_EMAIL,
  COLUMNFOLIO_GITHUB_URL,
  COLUMNFOLIO_ISSUES_URL,
  COLUMNFOLIO_ON_DEVICE_BADGE,
  COLUMNFOLIO_ZERO_LIABILITY_FOOTER,
  TermsModal,
} from './components/TermsModal';
import { BUNDLED_DATASETS } from './data/sampleDatasets';
import { buildDeterministicAnalysis } from './engine/analysisBuilder';
import { generateAuditEvidenceSqlPack } from './engine/auditPackExporter';
import { parseDatasetText, parseFinancialNumber, serializeDatasetToCsv } from './engine/csvParser';
import {
  DEFAULT_COCKPIT_CONFIG,
  THEME_PRESETS,
  TYPOGRAPHY_PRESETS,
} from './engine/formatters';
import { generateStandaloneDashboardHtml } from './engine/htmlExporter';
import { profileDataset } from './engine/schemaProfiler';
import {
  DatasetProfile,
  DeterministicAnalysis,
  ParsedDataset,
} from './engine/types';
import {
  restoreCustomDatasetFromSnapshot,
  useBrowserWorkspace,
} from './lib/browserWorkspace';
import { triggerBlobDownload } from './lib/spreadsheetSecurity';
import {
  analyzeOnlyAsync,
  ingestBrowserFileAsync,
  parseAndProfileFileAsync,
  profileAndAnalyzeAsync,
  warmDatasetWorker,
  WORKER_ROW_THRESHOLD,
} from './lib/workerClient';
import { buildDatasetWorkbookBytes } from './lib/xlsxCodec';

interface WorkerProfileState {
  dataset: ParsedDataset;
  profile: DatasetProfile;
}

interface WorkerAnalysisState {
  dataset: ParsedDataset;
  key: string;
  analysis: DeterministicAnalysis;
}

function buildAnalysisKey(
  dataset: ParsedDataset,
  slicerFilters: Record<string, string>,
  numberSystem: string,
  currencyOverride: string,
): string {
  const filterPart = Object.entries(slicerFilters)
    .filter(([, v]) => v && v !== 'ALL')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return `${dataset.id}|${dataset.rows.length}|${dataset.parseTimeMs}|${numberSystem}|${currencyOverride}|${filterPart}`;
}

export default function App() {
  const {
    workspace,
    setActiveTab,
    setSelectedDatasetId,
    updateCockpit,
    resetCockpit,
    setSlicerFilters,
    saveCustomDataset,
    downloadBackupJson,
    importBackupJson,
    clearCache,
  } = useBrowserWorkspace();

  const { activeTab, selectedDatasetId, cockpit, slicerFilters } = workspace;
  const isDark = cockpit.darkMode;

  const [customDatasets, setCustomDatasets] = useState<ParsedDataset[]>(() =>
    workspace.customDatasetSnapshots.map(restoreCustomDatasetFromSnapshot),
  );

  const [activeDataset, setActiveDataset] = useState<ParsedDataset>(() => {
    const bundled = BUNDLED_DATASETS.find((d) => d.id === selectedDatasetId);
    if (bundled) {
      return parseDatasetText(bundled.csvText, bundled.name, bundled.id);
    }
    const snap = workspace.customDatasetSnapshots.find((s) => s.id === selectedDatasetId);
    if (snap) {
      return restoreCustomDatasetFromSnapshot(snap);
    }
    const fallback = BUNDLED_DATASETS[0];
    return parseDatasetText(fallback.csvText, fallback.name, fallback.id);
  });

  const [isModifiedFromBundled, setIsModifiedFromBundled] = useState(false);
  const [zeroStateOpen, setZeroStateOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [exportBanner, setExportBanner] = useState<string | null>(null);
  const [ingestWarnings, setIngestWarnings] = useState<string[]>([]);
  const [diagnosticError, setDiagnosticError] = useState<{
    title: string;
    detail: string;
    filename?: string;
  } | null>(null);
  const [workerBusy, setWorkerBusy] = useState<{
    active: boolean;
    label: string;
    filename?: string;
  }>({ active: false, label: '' });
  const [workerProfile, setWorkerProfile] = useState<WorkerProfileState | null>(null);
  const [workerAnalysis, setWorkerAnalysis] = useState<WorkerAnalysisState | null>(null);

  const quickUploadRef = useRef<HTMLInputElement | null>(null);
  const zeroStateUploadRef = useRef<HTMLInputElement | null>(null);
  const workerGenRef = useRef(0);
  const uploadedFilesRef = useRef<Map<string, File>>(new Map());
  const lastLargeResultRef = useRef<{ profile: DatasetProfile; analysis: DeterministicAnalysis } | null>(
    null,
  );

  // Adapt default brass/bronze ink cleanly between Archival Noir Dark and Library Parchment Light
  const effectiveAccentHex = useMemo(() => {
    const raw = cockpit.accentHex || DEFAULT_COCKPIT_CONFIG.accentHex;
    if (raw.toUpperCase() === '#C8A464' && !isDark) return '#8F6A2A';
    if (raw.toUpperCase() === '#8F6A2A' && isDark) return '#C8A464';
    return raw;
  }, [cockpit.accentHex, isDark]);

  // Synchronize [data-theme="dark"|"light"] + .dark class + fonts + custom theme preset variables
  useEffect(() => {
    const root = document.documentElement;
    const mode = isDark ? 'dark' : 'light';
    root.dataset.theme = mode;
    root.classList.toggle('dark', isDark);

    try {
      window.localStorage.setItem('columnfolio_theme', mode);
    } catch {
      // ignore storage quota errors
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#121110' : '#F5F1E8');
    }

    const typo =
      TYPOGRAPHY_PRESETS[cockpit.typography] ?? TYPOGRAPHY_PRESETS['geist-editorial'];
    root.style.setProperty('--cf-font-display', typo.displayFamily);
    root.style.setProperty('--cf-font-body', typo.bodyFamily);
    root.style.setProperty('--cf-font-mono', typo.monoFamily);
    root.style.setProperty('--accent-brass', effectiveAccentHex);

    const palette = THEME_PRESETS[cockpit.themePreset];
    if (
      palette &&
      cockpit.themePreset !== 'archival-noir' &&
      cockpit.themePreset !== 'library-parchment'
    ) {
      root.style.setProperty('--bg-canvas', isDark ? palette.darkCanvas : palette.lightCanvas);
      root.style.setProperty('--bg-surface-1', isDark ? palette.darkPanel : palette.lightPanel);
      root.style.setProperty(
        '--border-hairline',
        isDark ? palette.darkBorder : palette.lightBorder,
      );
    } else {
      root.style.removeProperty('--bg-canvas');
      root.style.removeProperty('--bg-surface-1');
      root.style.removeProperty('--border-hairline');
    }
  }, [isDark, cockpit.typography, cockpit.themePreset, effectiveAccentHex]);

  // Post-paint idle Web Worker warmup so Airplane Mode works with zero network fetches
  useEffect(() => {
    if (typeof window === 'undefined' || navigator.onLine === false) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void warmDatasetWorker()
        .then(() => {
          if (!cancelled) setOfflineReady(true);
        })
        .catch(() => {
          // ignore if browser went offline during warmup
        });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const currentAnalysisKey = useMemo(
    () =>
      buildAnalysisKey(
        activeDataset,
        slicerFilters,
        cockpit.numberSystem,
        cockpit.currencyOverride,
      ),
    [activeDataset, slicerFilters, cockpit.numberSystem, cockpit.currencyOverride],
  );

  const isLargeDataset = activeDataset.rows.length >= WORKER_ROW_THRESHOLD;
  const hasCachedWorkerProfile =
    workerProfile !== null && workerProfile.dataset === activeDataset;
  const hasCachedWorkerAnalysis =
    workerAnalysis !== null &&
    workerAnalysis.dataset === activeDataset &&
    workerAnalysis.key === currentAnalysisKey;

  // Profile small (< 5,000 rows) datasets purely from activeDataset (decoupled from slicers & cockpit display state)
  const localProfile = useMemo(() => {
    if (isLargeDataset) return null;
    return profileDataset(activeDataset);
  }, [activeDataset, isLargeDataset]);

  // Offload large (>= 5,000 rows) profiling ONCE per activeDataset; re-slice via Worker cache with zero row cloning
  useEffect(() => {
    if (!isLargeDataset) return;

    if (!hasCachedWorkerProfile) {
      const myGen = ++workerGenRef.current;
      let cancelled = false;
      setWorkerBusy({
        active: true,
        label: `Profiling ${activeDataset.rows.length.toLocaleString()} rows inside local Web Worker...`,
        filename: activeDataset.name,
      });

      void profileAndAnalyzeAsync({
        dataset: activeDataset,
        slicerFilters,
        numberSystem: cockpit.numberSystem,
        currencyOverride: cockpit.currencyOverride,
      })
        .then((res) => {
          if (cancelled || workerGenRef.current !== myGen) return;
          setWorkerProfile({ dataset: activeDataset, profile: res.profile });
          setWorkerAnalysis({
            dataset: activeDataset,
            key: currentAnalysisKey,
            analysis: res.analysis,
          });
        })
        .catch((err: unknown) => {
          if (cancelled || workerGenRef.current !== myGen) return;
          setDiagnosticError({
            title: 'Could not profile large dataset in browser worker',
            detail: err instanceof Error ? err.message : 'Unexpected profiling error.',
            filename: activeDataset.name,
          });
        })
        .finally(() => {
          if (!cancelled && workerGenRef.current === myGen) {
            setWorkerBusy({ active: false, label: '' });
          }
        });

      return () => {
        cancelled = true;
      };
    }

    if (!hasCachedWorkerAnalysis && workerProfile) {
      const myGen = ++workerGenRef.current;
      let cancelled = false;

      void analyzeOnlyAsync({
        dataset: activeDataset,
        profile: workerProfile.profile,
        slicerFilters,
        numberSystem: cockpit.numberSystem,
        currencyOverride: cockpit.currencyOverride,
      })
        .then((res) => {
          if (cancelled || workerGenRef.current !== myGen) return;
          setWorkerAnalysis({
            dataset: activeDataset,
            key: currentAnalysisKey,
            analysis: res.analysis,
          });
        })
        .catch((err: unknown) => {
          if (cancelled || workerGenRef.current !== myGen) return;
          setDiagnosticError({
            title: 'Could not update filtered analysis in browser worker',
            detail: err instanceof Error ? err.message : 'Unexpected analysis error.',
            filename: activeDataset.name,
          });
        });

      return () => {
        cancelled = true;
      };
    }
  }, [
    isLargeDataset,
    hasCachedWorkerProfile,
    hasCachedWorkerAnalysis,
    workerProfile,
    activeDataset,
    currentAnalysisKey,
    slicerFilters,
    cockpit.numberSystem,
    cockpit.currencyOverride,
  ]);

  // Use cached profile/analysis; slicer/numberSystem/currency changes never re-run profileDataset
  const { profile, analysis } = useMemo(() => {
    if (!isLargeDataset && localProfile) {
      const anal = buildDeterministicAnalysis(activeDataset, localProfile, {
        slicerFilters,
        numberSystem: cockpit.numberSystem,
        currencyOverride: cockpit.currencyOverride,
      });
      return { profile: localProfile, analysis: anal };
    }
    if (isLargeDataset && hasCachedWorkerProfile) {
      if (hasCachedWorkerAnalysis && workerAnalysis) {
        return {
          profile: workerProfile.profile,
          analysis: workerAnalysis.analysis,
        };
      }
      if (workerAnalysis && workerAnalysis.dataset === activeDataset) {
        return {
          profile: workerProfile.profile,
          analysis: workerAnalysis.analysis,
        };
      }
      if (lastLargeResultRef.current) {
        return {
          profile: workerProfile.profile,
          analysis: lastLargeResultRef.current.analysis,
        };
      }
      const anal = buildDeterministicAnalysis(activeDataset, workerProfile.profile, {
        slicerFilters,
        numberSystem: cockpit.numberSystem,
        currencyOverride: cockpit.currencyOverride,
      });
      return { profile: workerProfile.profile, analysis: anal };
    }
    if (isLargeDataset && lastLargeResultRef.current) {
      return lastLargeResultRef.current;
    }
    const prof = profileDataset(activeDataset);
    const anal = buildDeterministicAnalysis(activeDataset, prof, {
      slicerFilters,
      numberSystem: cockpit.numberSystem,
      currencyOverride: cockpit.currencyOverride,
    });
    return { profile: prof, analysis: anal };
  }, [
    isLargeDataset,
    localProfile,
    hasCachedWorkerProfile,
    hasCachedWorkerAnalysis,
    workerProfile,
    workerAnalysis,
    activeDataset,
    slicerFilters,
    cockpit.numberSystem,
    cockpit.currencyOverride,
  ]);

  useEffect(() => {
    lastLargeResultRef.current = { profile, analysis };
  }, [profile, analysis]);

  const showBanner = useCallback((msg: string, ms = 4000) => {
    setExportBanner(msg);
    window.setTimeout(() => {
      setExportBanner((prev) => (prev === msg ? null : prev));
    }, ms);
  }, []);

  const handleSelectBundled = useCallback(
    (id: string) => {
      const found = BUNDLED_DATASETS.find((d) => d.id === id);
      if (!found) return;
      workerGenRef.current += 1;
      const parsed = parseDatasetText(found.csvText, found.name, found.id);
      setWorkerBusy({ active: false, label: '' });
      setWorkerProfile(null);
      setWorkerAnalysis(null);
      setSelectedDatasetId(id);
      setSlicerFilters({});
      setActiveDataset(parsed);
      setIsModifiedFromBundled(false);
      setZeroStateOpen(false);
      setDiagnosticError(null);
      setIngestWarnings([]);
      setMobileSidebarOpen(false);
    },
    [setSelectedDatasetId, setSlicerFilters],
  );

  const handleSelectCustom = useCallback(
    (ds: ParsedDataset) => {
      workerGenRef.current += 1;
      setWorkerBusy({ active: false, label: '' });
      setWorkerProfile(null);
      setWorkerAnalysis(null);
      setSelectedDatasetId(ds.id);
      setSlicerFilters({});
      setActiveDataset(ds);
      setIsModifiedFromBundled(false);
      setZeroStateOpen(false);
      setDiagnosticError(null);
      setIngestWarnings([]);
      setMobileSidebarOpen(false);
    },
    [setSelectedDatasetId, setSlicerFilters],
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      const myGen = ++workerGenRef.current;
      setDiagnosticError(null);
      setIngestWarnings([]);
      setWorkerBusy({
        active: true,
        label: `Parsing & profiling "${file.name}" inside local browser Web Worker...`,
        filename: file.name,
      });

      try {
        const id = `custom-${Date.now()}`;
        const res = await ingestBrowserFileAsync(file, {
          datasetId: id,
          slicerFilters: {},
          numberSystem: cockpit.numberSystem,
          currencyOverride: cockpit.currencyOverride,
        });
        if (workerGenRef.current !== myGen) return;

        const key = buildAnalysisKey(
          res.dataset,
          {},
          cockpit.numberSystem,
          cockpit.currencyOverride,
        );
        setWorkerProfile({
          dataset: res.dataset,
          profile: res.profile,
        });
        setWorkerAnalysis({
          dataset: res.dataset,
          key,
          analysis: res.analysis,
        });
        uploadedFilesRef.current.set(res.dataset.id, file);
        if (uploadedFilesRef.current.size > 8) {
          const oldestKey = uploadedFilesRef.current.keys().next().value;
          if (oldestKey) uploadedFilesRef.current.delete(oldestKey);
        }
        setCustomDatasets((prev) => [res.dataset, ...prev.filter((d) => d.id !== res.dataset.id)].slice(0, 8));
        setActiveDataset(res.dataset);
        saveCustomDataset(res.dataset);
        setSlicerFilters({});
        setIsModifiedFromBundled(false);
        setZeroStateOpen(false);
        setMobileSidebarOpen(false);
        setIngestWarnings(res.warnings);
        setActiveTab('dashboard');

        const sheetNote = res.sheetName ? ` (Sheet: ${res.sheetName})` : '';
        showBanner(
          `Loaded "${res.dataset.name}"${sheetNote} · ${res.dataset.rows.length.toLocaleString()} rows × ${res.dataset.headers.length} columns parsed 100% locally.`,
        );
      } catch (err: unknown) {
        if (workerGenRef.current !== myGen) return;
        setDiagnosticError({
          title: 'Could not read uploaded file locally',
          detail:
            err instanceof Error
              ? err.message
              : 'Ensure the file is a valid UTF-8 CSV, TSV, JSON array, or macro-free .xlsx workbook.',
          filename: file.name,
        });
      } finally {
        if (workerGenRef.current === myGen) {
          setWorkerBusy({ active: false, label: '' });
        }
      }
    },
    [
      cockpit.numberSystem,
      cockpit.currencyOverride,
      saveCustomDataset,
      setSlicerFilters,
      setActiveTab,
      showBanner,
    ],
  );

  const handleSwitchWorkbookSheet = useCallback(
    async (sheetName: string) => {
      const file = uploadedFilesRef.current.get(activeDataset.id);
      if (!file || sheetName === activeDataset.activeSheetName) return;

      const myGen = ++workerGenRef.current;
      setDiagnosticError(null);
      setIngestWarnings([]);
      setWorkerBusy({
        active: true,
        label: `Loading sheet "${sheetName}" from "${file.name}" inside local Web Worker...`,
        filename: file.name,
      });

      try {
        const res = await ingestBrowserFileAsync(file, {
          datasetId: activeDataset.id,
          sheetName,
          slicerFilters: {},
          numberSystem: cockpit.numberSystem,
          currencyOverride: cockpit.currencyOverride,
        });
        if (workerGenRef.current !== myGen) return;

        const key = buildAnalysisKey(
          res.dataset,
          {},
          cockpit.numberSystem,
          cockpit.currencyOverride,
        );
        setWorkerProfile({ dataset: res.dataset, profile: res.profile });
        setWorkerAnalysis({ dataset: res.dataset, key, analysis: res.analysis });
        setCustomDatasets((prev) =>
          [res.dataset, ...prev.filter((d) => d.id !== res.dataset.id)].slice(0, 8),
        );
        setActiveDataset(res.dataset);
        saveCustomDataset(res.dataset);
        setSlicerFilters({});
        setIsModifiedFromBundled(false);
        setIngestWarnings(res.warnings);
        showBanner(
          `Switched "${res.dataset.name}" to sheet "${sheetName}" · ${res.dataset.rows.length.toLocaleString()} rows × ${res.dataset.headers.length} columns.`,
        );
      } catch (err: unknown) {
        if (workerGenRef.current !== myGen) return;
        setDiagnosticError({
          title: `Could not load sheet "${sheetName}"`,
          detail: err instanceof Error ? err.message : 'Unexpected workbook sheet read error.',
          filename: file.name,
        });
      } finally {
        if (workerGenRef.current === myGen) {
          setWorkerBusy({ active: false, label: '' });
        }
      }
    },
    [
      activeDataset.id,
      activeDataset.activeSheetName,
      cockpit.numberSystem,
      cockpit.currencyOverride,
      saveCustomDataset,
      setSlicerFilters,
      showBanner,
    ],
  );

  const handleIngestRawText = useCallback(
    async (rawText: string, fileName: string) => {
      const myGen = ++workerGenRef.current;
      setDiagnosticError(null);
      setIngestWarnings([]);
      setWorkerBusy({
        active: true,
        label: `Profiling pasted dataset "${fileName}" locally...`,
        filename: fileName,
      });
      try {
        const id = `custom-${Date.now()}`;
        const res = await parseAndProfileFileAsync({
          text: rawText,
          filename: fileName.endsWith('.csv') || fileName.endsWith('.json') ? fileName : `${fileName}.csv`,
          datasetId: id,
          slicerFilters: {},
          numberSystem: cockpit.numberSystem,
          currencyOverride: cockpit.currencyOverride,
        });
        if (workerGenRef.current !== myGen) return;

        const key = buildAnalysisKey(
          res.dataset,
          {},
          cockpit.numberSystem,
          cockpit.currencyOverride,
        );
        setWorkerProfile({
          dataset: res.dataset,
          profile: res.profile,
        });
        setWorkerAnalysis({
          dataset: res.dataset,
          key,
          analysis: res.analysis,
        });
        setCustomDatasets((prev) => [res.dataset, ...prev.slice(0, 7)]);
        setActiveDataset(res.dataset);
        saveCustomDataset(res.dataset);
        setSlicerFilters({});
        setIsModifiedFromBundled(false);
        setZeroStateOpen(false);
        setActiveTab('dashboard');
      } catch (err: unknown) {
        if (workerGenRef.current !== myGen) return;
        setDiagnosticError({
          title: 'Could not parse pasted dataset',
          detail:
            err instanceof Error
              ? err.message
              : 'Provide valid CSV, TSV, semicolon-delimited, or JSON records with a header row.',
          filename: fileName,
        });
      } finally {
        if (workerGenRef.current === myGen) {
          setWorkerBusy({ active: false, label: '' });
        }
      }
    },
    [
      cockpit.numberSystem,
      cockpit.currencyOverride,
      saveCustomDataset,
      setSlicerFilters,
      setActiveTab,
    ],
  );

  const handleUpdateCell = useCallback((rowIndex: number, colIndex: number, newValue: string) => {
    setActiveDataset((prev) => {
      if ((prev.rows[rowIndex]?.[colIndex] ?? '') === newValue) {
        return prev;
      }
      const nextRows = prev.rows.slice();
      const targetRow = (nextRows[rowIndex] ?? []).slice();
      targetRow[colIndex] = newValue;
      nextRows[rowIndex] = targetRow;
      return {
        ...prev,
        rows: nextRows,
        numericColumnsCache: new Map(),
      };
    });
    setIsModifiedFromBundled(true);
  }, []);

  const handleApplyScenarioTweak = () => {
    const numCol =
      profile.columns.find(
        (c) => c.functionalRole === 'Additive Flow Measure' && c.storageCode === 'M',
      ) ??
      profile.columns.find((c) => c.storageCode === 'M' && !c.isCumulativeOrStock) ??
      profile.columns.find((c) => c.isNumeric && c.storageCode !== 'B');
    if (!numCol) return;

    setWorkerProfile(null);
    setWorkerAnalysis(null);
    setActiveDataset((prev) => {
      const nextRows = prev.rows.map((row, rIdx) => {
        const copy = row.slice();
        const raw = copy[numCol.index] ?? '';
        const parsed = parseFinancialNumber(raw);
        if (parsed && Number.isFinite(parsed.value)) {
          const factor = rIdx % 2 === 0 ? 1.24 : 0.81;
          const tweaked = Math.round(parsed.value * factor * 100) / 100;
          copy[numCol.index] = parsed.isPercentage ? `${tweaked}%` : String(tweaked);
        }
        return copy;
      });
      return {
        ...prev,
        rows: nextRows,
        numericColumnsCache: new Map(),
      };
    });
    setIsModifiedFromBundled(true);
  };

  const handleResetBundled = () => {
    const found = BUNDLED_DATASETS.find((d) => d.id === selectedDatasetId);
    if (found) {
      workerGenRef.current += 1;
      setWorkerBusy({ active: false, label: '' });
      setWorkerProfile(null);
      setWorkerAnalysis(null);
      setSlicerFilters({});
      setActiveDataset(parseDatasetText(found.csvText, found.name, found.id));
      setIsModifiedFromBundled(false);
    }
  };

  // Exports (100% browser-local Blob downloads)
  const buildSlug = () =>
    activeDataset.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'ledger';

  const handleExportHtml = () => {
    const html = generateStandaloneDashboardHtml(activeDataset, profile, analysis, cockpit);
    const fileName = `${buildSlug()}-interactive-${analysis.fingerprintHash.slice(0, 8)}.html`;
    triggerBlobDownload(html, fileName, 'text/html;charset=utf-8');
    showBanner(`Exported Offline Interactive HTML "${fileName}".`);
  };

  const handleExportXlsx = () => {
    const bytes = buildDatasetWorkbookBytes(activeDataset, profile, analysis);
    const fileName = `${buildSlug()}-workbook-${analysis.fingerprintHash.slice(0, 8)}.xlsx`;
    triggerBlobDownload(
      bytes,
      fileName,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    showBanner(`Exported Macro-Free 3-Sheet Excel Workbook "${fileName}".`);
  };

  const handleExportSql = () => {
    const sqlPack = generateAuditEvidenceSqlPack(
      activeDataset,
      profile,
      analysis,
      slicerFilters,
    );
    const fileName = `${buildSlug()}-verification-pack-${analysis.fingerprintHash.slice(0, 8)}.sql`;
    triggerBlobDownload(sqlPack, fileName, 'application/sql;charset=utf-8');
    showBanner(`Exported Verification SQL Pack "${fileName}".`);
  };

  const handleExportCsv = () => {
    const csv = serializeDatasetToCsv(activeDataset.headers, activeDataset.rows);
    const fileName = `${buildSlug()}-normalized.csv`;
    triggerBlobDownload(csv, fileName, 'text/csv;charset=utf-8');
    showBanner(`Exported CWE-1236 Safe CSV "${fileName}".`);
  };

  const handleImportBackup = (jsonText: string) => {
    const restored = importBackupJson(jsonText);
    const restoredCustom = restored.customDatasetSnapshots.map(
      restoreCustomDatasetFromSnapshot,
    );
    setCustomDatasets(restoredCustom);
    const bundled = BUNDLED_DATASETS.find((d) => d.id === restored.selectedDatasetId);
    if (bundled) {
      setActiveDataset(parseDatasetText(bundled.csvText, bundled.name, bundled.id));
    } else {
      const snap = restoredCustom.find((c) => c.id === restored.selectedDatasetId);
      setActiveDataset(
        snap ??
          parseDatasetText(
            BUNDLED_DATASETS[0].csvText,
            BUNDLED_DATASETS[0].name,
            BUNDLED_DATASETS[0].id,
          ),
      );
    }
    workerGenRef.current += 1;
    uploadedFilesRef.current.clear();
    setWorkerBusy({ active: false, label: '' });
    setWorkerProfile(null);
    setWorkerAnalysis(null);
    setZeroStateOpen(false);
    setDiagnosticError(null);
    showBanner('Restored ColumnFolio browser workspace from JSON backup.');
  };

  const handleClearCache = () => {
    workerGenRef.current += 1;
    uploadedFilesRef.current.clear();
    clearCache();
    setCustomDatasets([]);
    const fallback = BUNDLED_DATASETS[0];
    setActiveDataset(parseDatasetText(fallback.csvText, fallback.name, fallback.id));
    setIsModifiedFromBundled(false);
    setWorkerBusy({ active: false, label: '' });
    setWorkerProfile(null);
    setWorkerAnalysis(null);
    setDiagnosticError(null);
    setIngestWarnings([]);
    setZeroStateOpen(false);
    showBanner('Cleared local browser workspace cache and restored default Archival Noir state.');
  };

  const handleDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleUploadFile(file);
    }
  };

  const cardCls = isDark
    ? 'border-[#c8a464]/20 bg-[#1a1816]/94 text-[#f4efe6]'
    : 'border-[#8f6a2a]/20 bg-[#ffffff]/96 text-[#181512]';
  const insetCls = isDark
    ? 'border-[#c8a464]/18 bg-[#121110]/92 text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8]/92 text-[#181512]';
  const sidebarCls = isDark
    ? 'border-[#c8a464]/16 bg-[#161412]/96 text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f9f6ee]/96 text-[#181512]';
  const mutedCls = isDark ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = isDark ? 'text-[#c8a464]' : 'text-[#8f6a2a]';
  const posCls = isDark ? 'text-[#10b981]' : 'text-[#059669]';
  const negCls = isDark ? 'text-[#f43f5e]' : 'text-[#e11d48]';
  const warnCls = isDark ? 'text-[#f59e0b]' : 'text-[#d97706]';
  const primaryCtaCls = isDark
    ? 'bg-[#c8a464] text-[#121110] hover:bg-[#d8b476]'
    : 'bg-[#181512] text-[#faf7f2] hover:bg-[#302a23]';

  const isZeroState = zeroStateOpen || activeDataset.rows.length === 0;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDraggingFile(false);
        }
      }}
      onDrop={handleDropFile}
      className={`relative min-h-screen flex flex-col overflow-x-clip transition-colors duration-200 ${
        isDark ? 'noir-bg-dark text-[#f4efe6]' : 'noir-bg-light text-[#181512]'
      }`}
    >
      <NoirAmbientField dark={isDark} />
      <div
        aria-hidden="true"
        className="paper-grain-overlay no-print pointer-events-none fixed inset-0 z-0"
      />

      <ColumnFolioHeader
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setZeroStateOpen(false);
          setActiveTab(tab);
        }}
        darkMode={isDark}
        onToggleTheme={() => updateCockpit({ darkMode: !isDark })}
        activeDatasetName={activeDataset.name}
        customDatasetCount={customDatasets.length}
        lastSavedIso={workspace.updatedAtIso}
        onExportBackupJson={downloadBackupJson}
        onImportBackupJson={handleImportBackup}
        onClearBrowserCache={handleClearCache}
        onExportHtml={handleExportHtml}
        onExportXlsx={handleExportXlsx}
        onExportSql={handleExportSql}
        onExportCsv={handleExportCsv}
        onOpenTerms={() => setTermsOpen(true)}
        onToggleMobileDatasets={() => setMobileSidebarOpen((v) => !v)}
        mobileDatasetsOpen={mobileSidebarOpen}
      />

      <div className="relative flex-1 flex min-w-0">
        {/* Mobile Sidebar Scrim */}
        {mobileSidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileSidebarOpen(false)}
            className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px] lg:hidden"
          />
        )}

        {/* Left Dataset Library & Local File Ingestion Sidebar */}
        <aside
          aria-label="Dataset Switcher and Local File Ingestion"
          className={`${
            mobileSidebarOpen
              ? 'fixed inset-y-0 left-0 z-50 w-[285px] flex lg:static lg:z-10'
              : 'hidden lg:flex lg:relative lg:z-10 lg:w-[272px] xl:w-[288px]'
          } flex-col shrink-0 border-r backdrop-blur-md transition-colors ${sidebarCls}`}
        >
          <div className="p-3.5 border-b border-current/12 space-y-2.5">
            <div className="flex items-center justify-between lg:hidden pb-1">
              <span className={`font-mono text-[10px] uppercase tracking-wider ${brassCls}`}>
                Local Dataset Switcher
              </span>
              <button
                type="button"
                aria-label="Close dataset drawer"
                onClick={() => setMobileSidebarOpen(false)}
                className={`rounded p-1 ${mutedCls}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              ref={quickUploadRef}
              type="file"
              accept=".csv,.tsv,.txt,.json,.xlsx,.xlsm"
              aria-label="Pick local CSV, TSV, JSON, or Excel file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => quickUploadRef.current?.click()}
              className={`w-full rounded-lg border border-dashed p-3 text-left transition-colors ${
                isDraggingFile
                  ? isDark
                    ? 'border-[#c8a464] bg-[#c8a464]/14'
                    : 'border-[#8f6a2a] bg-[#8f6a2a]/12'
                  : `${insetCls} hover:border-current/35`
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Upload className={`w-3.5 h-3.5 shrink-0 ${brassCls}`} />
                <span>Drop or Pick Local File</span>
              </div>
              <p className={`mt-1 text-[11px] leading-snug ${mutedCls}`}>
                .csv, .tsv, .json, .txt, or macro-free .xlsx — parsed strictly inside your browser.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setZeroStateOpen((v) => !v);
                setMobileSidebarOpen(false);
              }}
              className={`w-full inline-flex h-8 items-center justify-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
                isZeroState
                  ? isDark
                    ? 'border-[#c8a464] bg-[#c8a464]/16 text-[#c8a464]'
                    : 'border-[#8f6a2a] bg-[#8f6a2a]/12 text-[#8f6a2a]'
                  : `${insetCls} ${mutedCls}`
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{isZeroState ? 'Back to Active Dashboard' : 'Zero-State Dropzone'}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-4">
            {customDatasets.length > 0 && (
              <div>
                <div className={`px-2 mb-1.5 font-mono text-[10px] uppercase tracking-wider ${mutedCls}`}>
                  Uploaded in Browser ({customDatasets.length})
                </div>
                <div className="space-y-1">
                  {customDatasets.map((ds) => {
                    const active = !isZeroState && activeDataset.id === ds.id;
                    return (
                      <button
                        key={ds.id}
                        type="button"
                        onClick={() => handleSelectCustom(ds)}
                        className={`w-full rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? isDark
                              ? 'border-[#c8a464]/50 bg-[#c8a464]/14 font-semibold'
                              : 'border-[#8f6a2a]/45 bg-[#8f6a2a]/12 font-semibold'
                            : 'border-transparent hover:bg-current/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <FolderOpen className={`w-3.5 h-3.5 shrink-0 ${brassCls}`} />
                          <span className="truncate">{ds.name}</span>
                        </div>
                        <div className={`mt-0.5 font-mono text-[10px] tabular-nums ${mutedCls}`}>
                          {ds.isTruncatedPreview && ds.originalRowCount
                            ? `${ds.rows.length.toLocaleString()} / ${ds.originalRowCount.toLocaleString()} rows (Preview)`
                            : `${ds.rows.length.toLocaleString()} rows`}{' '}
                          · {ds.headers.length} cols · {ds.sourceFormat}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className={`px-2 mb-1.5 font-mono text-[10px] uppercase tracking-wider ${mutedCls}`}>
                Curated SMB Samples ({BUNDLED_DATASETS.length})
              </div>
              <div className="space-y-1.5">
                {BUNDLED_DATASETS.map((ds) => {
                  const active = !isZeroState && activeDataset.id === ds.id;
                  return (
                    <button
                      key={ds.id}
                      type="button"
                      data-active={active ? 'true' : 'false'}
                      onClick={() => handleSelectBundled(ds.id)}
                      className={`w-full rounded-md border px-2.5 py-2.5 text-left transition-colors ${
                        active
                          ? isDark
                            ? 'border-[#c8a464]/55 bg-[#c8a464]/14'
                            : 'border-[#8f6a2a]/50 bg-[#8f6a2a]/12'
                          : 'border-current/10 hover:border-current/25 hover:bg-current/[0.03]'
                      }`}
                    >
                      <div className="text-xs font-semibold leading-snug">{ds.name}</div>
                      <div className={`mt-0.5 font-mono text-[10px] ${brassCls}`}>
                        {ds.domainTag}
                      </div>
                      <div className={`mt-0.5 text-[10px] leading-snug line-clamp-2 ${mutedCls}`}>
                        {ds.atlasReference}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>

        {/* Main Workspace Container */}
        <main
          id="main-content"
          data-offline-ready={offlineReady ? 'true' : 'warming'}
          className="relative z-10 flex-1 min-w-0 mx-auto w-full max-w-[1360px] px-3 sm:px-5 lg:px-6 py-4 flex flex-col justify-between"
        >
          <div className="space-y-4 min-w-0">
            {/* Compact Open-Source Workbench Overview Strip */}
            <section
              aria-label="ColumnFolio open-source workbench overview"
              className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b border-current/12 pb-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div
                  className={`inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] ${brassCls}`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Open-Source Educational &amp; Research Project (MIT) · Browser-Local Workbench</span>
                </div>
                <p className={`text-xs leading-relaxed ${mutedCls}`}>
                  Deterministic columnar profiling, WebAssembly math, 3D topology &amp; offline
                  exports — zero uploads, zero login, and zero monetization.
                </p>
              </div>

              <div className={`flex flex-wrap items-center gap-2 text-[11px] shrink-0 ${mutedCls}`}>
                <span className="hidden xl:inline">Actively maintained · Suggestions:</span>
                <a
                  href={`mailto:${COLUMNFOLIO_CONTACT_EMAIL}?subject=${encodeURIComponent('ColumnFolio Suggestion / Improvement')}`}
                  className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors hover:opacity-90 whitespace-nowrap ${insetCls} ${brassCls}`}
                >
                  <Mail className="h-3 w-3 shrink-0" />
                  <span>{COLUMNFOLIO_CONTACT_EMAIL}</span>
                </a>
                <a
                  href={COLUMNFOLIO_GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors hover:opacity-90 whitespace-nowrap ${insetCls} ${mutedCls}`}
                >
                  <Code2 className="h-3 w-3 shrink-0" />
                  <span>Source &amp; Fork (MIT)</span>
                </a>
              </div>
            </section>

            {/* Compact Dataset Quick Switcher Strip (always accessible on desktop & 390px mobile) */}
            <div
              className={`no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${cardCls}`}
            >
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className={`font-mono text-[10px] uppercase tracking-wider mr-1 ${mutedCls}`}>
                  Samples:
                </span>
                {BUNDLED_DATASETS.map((ds, idx) => {
                  const active = !isZeroState && activeDataset.id === ds.id;
                  const shortTitle =
                    idx === 0
                      ? 'Retail SKU Margin'
                      : idx === 1
                        ? 'B2B Ageing'
                        : 'Branch Cashflow';
                  return (
                    <button
                      key={ds.id}
                      type="button"
                      onClick={() => handleSelectBundled(ds.id)}
                      className={`h-7 rounded border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? isDark
                            ? 'border-[#c8a464] bg-[#c8a464]/16 text-[#c8a464] font-semibold'
                            : 'border-[#8f6a2a] bg-[#8f6a2a]/12 text-[#8f6a2a] font-semibold'
                          : `${insetCls} ${mutedCls} hover:opacity-90`
                      }`}
                    >
                      {shortTitle}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setZeroStateOpen((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${insetCls} ${brassCls}`}
                >
                  <Upload className="h-3 w-3 shrink-0" />
                  <span>{isZeroState ? 'Resume View' : 'Drop File / Zero-State'}</span>
                </button>
              </div>
            </div>

            {/* Calm Inline Diagnostic Error Banner (State 4: Malformed Uploads) */}
            {diagnosticError && (
              <div
                role="alert"
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
                  isDark
                    ? 'border-[#f43f5e]/45 bg-[#241417]/95 text-[#ffe4e8]'
                    : 'border-[#e11d48]/40 bg-[#fff1f2] text-[#881337]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${negCls}`} />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold">
                      {diagnosticError.title}
                      {diagnosticError.filename ? ` — ${diagnosticError.filename}` : ''}
                    </div>
                    <p className="opacity-90 leading-relaxed break-words">
                      {diagnosticError.detail}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSelectBundled(BUNDLED_DATASETS[0].id)}
                    className="rounded border border-current/25 px-2.5 py-1 text-[11px] font-medium hover:opacity-85 whitespace-nowrap"
                  >
                    Load Sample Ledger
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss error banner"
                    onClick={() => setDiagnosticError(null)}
                    className="rounded p-1 opacity-75 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Non-fatal File Security Warnings (e.g., stripped VBA macros from .xlsm) */}
            {ingestWarnings.length > 0 && (
              <div
                role="status"
                className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                  isDark
                    ? 'border-[#f59e0b]/40 bg-[#221c12]/90 text-[#fde68a]'
                    : 'border-[#d97706]/40 bg-[#fffbeb] text-[#92400e]'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <ShieldCheck className={`mt-0.5 h-4 w-4 shrink-0 ${warnCls}`} />
                  <div className="space-y-0.5">
                    {ingestWarnings.map((w, i) => (
                      <div key={i}>{w}</div>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss warning"
                  onClick={() => setIngestWarnings([])}
                  className="rounded p-1 opacity-75 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Truncated LocalStorage Preview Disclosure Banner */}
            {!workerBusy.active && !isZeroState && activeDataset.isTruncatedPreview && (
              <div
                role="status"
                className={`no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border px-4 py-2.5 text-xs ${
                  isDark
                    ? 'border-[#f59e0b]/40 bg-[#221c12]/90 text-[#fde68a]'
                    : 'border-[#d97706]/40 bg-[#fffbeb] text-[#92400e]'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${warnCls}`} />
                  <div className="min-w-0">
                    <span className="font-semibold">
                      Cached Preview ({activeDataset.rows.length.toLocaleString()} of{' '}
                      {(activeDataset.originalRowCount ?? activeDataset.rows.length).toLocaleString()} rows)
                    </span>
                    <span className="opacity-90">
                      {' '}
                      — restored from browser storage cache. Drop the original file again for
                      full-scale totals &amp; exports.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => quickUploadRef.current?.click()}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded border border-current/30 px-2.5 text-[11px] font-medium hover:opacity-85 whitespace-nowrap"
                >
                  <Upload className="h-3 w-3" />
                  <span>Re-upload Original File</span>
                </button>
              </div>
            )}

            {/* Multi-Sheet Excel Workbook Switcher */}
            {!workerBusy.active &&
              !isZeroState &&
              activeDataset.sheetNames &&
              activeDataset.sheetNames.length > 1 && (
                <div
                  role="region"
                  aria-label="Workbook sheet switcher"
                  className={`no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${cardCls}`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <FileSpreadsheet className={`h-3.5 w-3.5 shrink-0 ${posCls}`} />
                    <span className={`font-mono text-[10px] uppercase tracking-wider mr-1 ${mutedCls}`}>
                      Workbook Sheets ({activeDataset.sheetNames.length}):
                    </span>
                    {activeDataset.sheetNames.map((sName) => {
                      const isCurrent = sName === activeDataset.activeSheetName;
                      const canSwitch = uploadedFilesRef.current.has(activeDataset.id);
                      return (
                        <button
                          key={sName}
                          type="button"
                          disabled={!canSwitch && !isCurrent}
                          title={
                            canSwitch || isCurrent
                              ? `View worksheet "${sName}"`
                              : 'Re-upload original .xlsx file to switch sheets'
                          }
                          onClick={() => void handleSwitchWorkbookSheet(sName)}
                          className={`h-7 rounded border px-2.5 font-mono text-[11px] transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                            isCurrent
                              ? isDark
                                ? 'border-[#c8a464] bg-[#c8a464]/16 text-[#c8a464] font-semibold'
                                : 'border-[#8f6a2a] bg-[#8f6a2a]/12 text-[#8f6a2a] font-semibold'
                              : `${insetCls} ${mutedCls} hover:opacity-90`
                          }`}
                        >
                          {sName}
                        </button>
                      );
                    })}
                  </div>
                  {!uploadedFilesRef.current.has(activeDataset.id) && (
                    <span className={`text-[10.5px] ${mutedCls}`}>
                      Re-upload .xlsx to switch sheets
                    </span>
                  )}
                </div>
              )}

            {/* Export / Local Action Status Banner */}
            {exportBanner && (
              <div
                role="status"
                className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                  isDark
                    ? 'border-[#10b981]/40 bg-[#11211b]/92 text-[#d1fae5]'
                    : 'border-[#059669]/35 bg-[#ecfdf5] text-[#065f46]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Database className={`h-3.5 w-3.5 shrink-0 ${posCls}`} />
                  <span className="truncate" title={exportBanner}>
                    {exportBanner}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setExportBanner(null)}
                  className="underline text-[11px] shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* State 2: Web Worker Shimmer Loading Overlay */}
            {workerBusy.active ? (
              <section
                aria-live="polite"
                aria-label="Parsing spreadsheet in local Web Worker"
                className="space-y-4 py-2"
              >
                <div className={`rounded-lg border px-4 py-3 text-xs flex items-center justify-between gap-3 ${cardCls}`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="inline-block h-2.5 w-2.5 rounded-full bg-[#c8a464] animate-pulse shrink-0"
                    />
                    <span className="font-mono truncate">{workerBusy.label}</span>
                  </div>
                  <span className={`font-mono text-[10px] uppercase tracking-wider shrink-0 ${brassCls}`}>
                    Web Worker Active
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="skeleton-shimmer h-28 rounded-lg border border-current/10"
                    />
                  ))}
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="skeleton-shimmer h-72 rounded-lg border border-current/10" />
                  <div className="skeleton-shimmer h-72 rounded-lg border border-current/10" />
                </div>
              </section>
            ) : isZeroState ? (
              /* State 1: Dedicated Zero-State Dropzone + 3 Curated SMB Sample Cards */
              <section
                aria-label="Zero-state dataset dropzone and curated samples"
                className="space-y-5 py-2"
              >
                <div
                  className={`rounded-xl border-2 border-dashed p-6 sm:p-10 text-center space-y-4 transition-colors ${
                    isDraggingFile
                      ? isDark
                        ? 'border-[#c8a464] bg-[#c8a464]/12'
                        : 'border-[#8f6a2a] bg-[#8f6a2a]/10'
                      : cardCls
                  }`}
                >
                  <input
                    ref={zeroStateUploadRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.json,.xlsx,.xlsm"
                    aria-label="Select local spreadsheet file in zero-state"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadFile(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  <div className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider ${insetCls} ${brassCls}`}>
                    <Lock className="h-3 w-3 shrink-0" />
                    <span>{COLUMNFOLIO_ON_DEVICE_BADGE}</span>
                  </div>

                  <div className="max-w-[600px] mx-auto space-y-2">
                    <h1 className="font-serif text-3xl sm:text-4xl tracking-[-0.02em]">
                      Drop Any Local Spreadsheet Into ColumnFolio
                    </h1>
                    <p className={`text-xs sm:text-sm leading-relaxed ${mutedCls}`}>
                      Accepts <span className="font-mono">.csv</span>,{' '}
                      <span className="font-mono">.tsv</span>,{' '}
                      <span className="font-mono">.json</span>,{' '}
                      <span className="font-mono">.txt</span>, and macro-free{' '}
                      <span className="font-mono">.xlsx</span> /{' '}
                      <span className="font-mono">.xlsm</span> (raw values only). Large 10,000+ row
                      files parse inside a local Web Worker with zero network uploads.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <MagneticButton
                      onClick={() => zeroStateUploadRef.current?.click()}
                      className={`inline-flex h-9 items-center gap-2 rounded-md px-5 text-xs font-semibold ${primaryCtaCls}`}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Pick Local File (.csv / .xlsx / .json)</span>
                    </MagneticButton>
                    {activeDataset.rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setZeroStateOpen(false)}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-4 text-xs font-medium ${insetCls}`}
                      >
                        <span>Return to {activeDataset.name}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className={`mb-2.5 font-mono text-[11px] uppercase tracking-wider ${brassCls}`}>
                    Or Launch 1-Click Curated SMB &amp; Operations Ledgers (3)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {BUNDLED_DATASETS.map((ds) => (
                      <NoirTiltCard
                        key={ds.id}
                        dark={isDark}
                        maxTilt={1.5}
                        onClick={() => handleSelectBundled(ds.id)}
                        className={`cursor-pointer rounded-lg border p-5 flex flex-col justify-between gap-4 ${cardCls}`}
                      >
                        <div className="space-y-1.5">
                          <div className={`font-mono text-[10px] uppercase tracking-wider ${brassCls}`}>
                            {ds.domainTag} · {ds.atlasReference}
                          </div>
                          <h2 className="font-serif text-xl leading-snug">{ds.name}</h2>
                          <p className={`text-xs leading-relaxed ${mutedCls}`}>{ds.description}</p>
                        </div>
                        <div className="flex items-center justify-between border-t border-current/10 pt-3 text-xs font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <FileSpreadsheet className={`h-3.5 w-3.5 ${posCls}`} />
                            <span>Load Sample Ledger</span>
                          </span>
                          <span className={`font-mono text-[11px] ${brassCls}`}>1-Click →</span>
                        </div>
                      </NoirTiltCard>
                    ))}
                  </div>
                </div>
              </section>
            ) : (
              /* Active Analytical Workspace Views */
              <>
                {activeTab === 'dashboard' && (
                  <ExecutiveDashboardView
                    profile={profile}
                    analysis={analysis}
                    cockpit={cockpit}
                    effectiveAccentHex={effectiveAccentHex}
                    slicerFilters={slicerFilters}
                    onChangeSlicer={(col, val) =>
                      setSlicerFilters({ ...slicerFilters, [col]: val })
                    }
                    onResetSlicers={() => setSlicerFilters({})}
                    onOpenCockpit={() => setActiveTab('cockpit')}
                    onExportCsv={handleExportCsv}
                    onExportXlsx={handleExportXlsx}
                  />
                )}

                {activeTab === 'schema' && (
                  <SchemaAtlasView
                    profile={profile}
                    darkMode={isDark}
                    numberSystem={cockpit.numberSystem}
                    currencyOverride={cockpit.currencyOverride}
                  />
                )}

                {activeTab === 'ledger' && (
                  <LiveLedgerEngineView
                    dataset={activeDataset}
                    profile={profile}
                    analysis={analysis}
                    darkMode={isDark}
                    numberSystem={cockpit.numberSystem}
                    currencyOverride={cockpit.currencyOverride}
                    isModifiedFromBundled={isModifiedFromBundled}
                    workerBusy={workerBusy.active}
                    onUploadFile={(f) => void handleUploadFile(f)}
                    onIngestRawText={(txt, name) => void handleIngestRawText(txt, name)}
                    onUpdateCell={handleUpdateCell}
                    onApplyScenarioTweak={handleApplyScenarioTweak}
                    onResetBundledDataset={handleResetBundled}
                  />
                )}

                {activeTab === 'cockpit' && (
                  <CockpitView
                    cockpit={cockpit}
                    analysis={analysis}
                    effectiveAccentHex={effectiveAccentHex}
                    onUpdateCockpit={(patch) => updateCockpit(patch)}
                    onResetCockpit={() => resetCockpit()}
                    onExportHtml={handleExportHtml}
                    onExportXlsx={handleExportXlsx}
                    onExportAuditSql={handleExportSql}
                    onExportCsv={handleExportCsv}
                  />
                )}
              </>
            )}
          </div>

          {/* Open-Source Community Banner & Zero-Liability Footer */}
          <footer className="no-print mt-10 space-y-4 border-t border-current/12 pt-5 text-xs">
            <div
              className={`flex flex-wrap items-center justify-between gap-4 rounded-lg border px-4 py-3 ${insetCls}`}
            >
              <div className="max-w-[74ch] space-y-1">
                <div className={`font-mono text-[10px] uppercase tracking-wider ${brassCls}`}>
                  Open Source · Actively Maintained · Direct Suggestions Welcome
                </div>
                <p className={`text-[11px] leading-relaxed ${mutedCls}`}>
                  ColumnFolio is an educational and research project released publicly under the MIT
                  License so anyone can inspect, copy, or self-host it. Need a new diagnostic rule,
                  formula fix, or workflow improvement? Email directly or open an issue — useful
                  community requests are actively built and added.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <a
                  href={`mailto:${COLUMNFOLIO_CONTACT_EMAIL}?subject=${encodeURIComponent('ColumnFolio Feature Request / Feedback')}`}
                  className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2.5 py-1 font-mono font-medium transition-colors hover:opacity-90 ${cardCls} ${brassCls}`}
                >
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span>{COLUMNFOLIO_CONTACT_EMAIL}</span>
                </a>
                <a
                  href={COLUMNFOLIO_ISSUES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition-colors hover:opacity-90 ${cardCls} ${mutedCls}`}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
                  <span>Suggest Improvement</span>
                </a>
                <a
                  href={COLUMNFOLIO_GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition-colors hover:opacity-90 ${cardCls} ${mutedCls}`}
                >
                  <Code2 className="h-3.5 w-3.5 shrink-0" />
                  <span>GitHub (MIT)</span>
                </a>
              </div>
            </div>

            <div className={`flex flex-wrap items-start justify-between gap-4 leading-relaxed ${mutedCls}`}>
              <p className="max-w-[82ch] text-[11px]">
                <strong className={isDark ? 'text-[#f4efe6]' : 'text-[#181512]'}>
                  {COLUMNFOLIO_ON_DEVICE_BADGE}.
                </strong>{' '}
                {COLUMNFOLIO_ZERO_LIABILITY_FOOTER}
              </p>
              <div className="flex shrink-0 items-center gap-4 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className={`inline-flex min-h-[28px] items-center font-medium underline ${brassCls}`}
                >
                  Terms, MIT License &amp; Privacy
                </button>
              </div>
            </div>
          </footer>
        </main>
      </div>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} dark={isDark} />
    </div>
  );
}
