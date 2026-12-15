import {
  Check,
  ChevronDown,
  Code2,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Globe,
  Lock,
  Mail,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { WorkspaceTab } from '../lib/browserWorkspace';
import {
  COLUMNFOLIO_CONTACT_EMAIL,
  COLUMNFOLIO_GITHUB_URL,
  COLUMNFOLIO_ON_DEVICE_BADGE,
} from './TermsModal';

interface ColumnFolioHeaderProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  activeDatasetName: string;
  customDatasetCount: number;
  lastSavedIso: string;
  onExportBackupJson: () => string;
  onImportBackupJson: (jsonText: string) => void;
  onClearBrowserCache: () => void;
  onExportHtml: () => void;
  onExportXlsx: () => void;
  onExportSql: () => void;
  onExportCsv: () => void;
  onOpenTerms: () => void;
  onToggleMobileDatasets: () => void;
  mobileDatasetsOpen: boolean;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string; shortLabel: string }[] = [
  { id: 'dashboard', label: 'Overview', shortLabel: 'Overview' },
  { id: 'schema', label: 'Schema Atlas', shortLabel: 'Schema' },
  { id: 'ledger', label: 'Ledger & Rules', shortLabel: 'Ledger' },
  { id: 'cockpit', label: 'Cockpit', shortLabel: 'Cockpit' },
];

export function ColumnFolioHeader({
  activeTab,
  onSelectTab,
  darkMode,
  onToggleTheme,
  activeDatasetName,
  customDatasetCount,
  lastSavedIso,
  onExportBackupJson,
  onImportBackupJson,
  onClearBrowserCache,
  onExportHtml,
  onExportXlsx,
  onExportSql,
  onExportCsv,
  onOpenTerms,
  onToggleMobileDatasets,
  mobileDatasetsOpen,
}: ColumnFolioHeaderProps) {
  const [cacheOpen, setCacheOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const cachePopoverRef = useRef<HTMLDivElement | null>(null);
  const exportPopoverRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!cacheOpen && !exportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCacheOpen(false);
        setExportOpen(false);
      }
    };
    const onPointerDown = (e: globalThis.MouseEvent) => {
      const target = e.target as Node;
      if (cacheOpen && cachePopoverRef.current && !cachePopoverRef.current.contains(target)) {
        setCacheOpen(false);
      }
      if (exportOpen && exportPopoverRef.current && !exportPopoverRef.current.contains(target)) {
        setExportOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [cacheOpen, exportOpen]);

  const handleThemeRipple = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    if (
      typeof window === 'undefined' ||
      !doc.startViewTransition ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      onToggleTheme();
      return;
    }
    const x = e.clientX;
    const y = e.clientY;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const transition = doc.startViewTransition(() => {
      onToggleTheme();
    });
    void transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 380,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    });
  };

  const handleExportBackup = () => {
    try {
      const filename = onExportBackupJson();
      setNotice({ kind: 'ok', text: `Downloaded ${filename}` });
    } catch (err: unknown) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Backup export failed.',
      });
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      onImportBackupJson(text);
      setNotice({ kind: 'ok', text: 'Restored browser workspace backup.' });
    } catch (err: unknown) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not restore backup JSON.',
      });
    }
  };

  const handleClear = () => {
    onClearBrowserCache();
    setConfirmClear(false);
    setNotice({ kind: 'ok', text: 'Cleared browser cache and restored defaults.' });
  };

  const headerCls = darkMode
    ? 'border-[#c8a464]/18 bg-[#121110]/92 text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8]/92 text-[#181512]';
  const popoverCls = darkMode
    ? 'border-[#c8a464]/28 bg-[#1a1816] text-[#f4efe6]'
    : 'border-[#8f6a2a]/26 bg-[#ffffff] text-[#181512]';
  const insetCls = darkMode
    ? 'border-[#c8a464]/20 bg-[#121110] text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8] text-[#181512]';
  const mutedCls = darkMode ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = darkMode ? 'text-[#c8a464]' : 'text-[#8f6a2a]';
  const greenCls = darkMode ? 'text-[#10b981]' : 'text-[#059669]';
  const redCls = darkMode ? 'text-[#f43f5e]' : 'text-[#e11d48]';
  const primaryCtaCls = darkMode
    ? 'bg-[#c8a464] text-[#121110] hover:bg-[#d8b476]'
    : 'bg-[#181512] text-[#faf7f2] hover:bg-[#302a23]';

  return (
    <header
      className={`no-print sticky top-0 z-30 border-b backdrop-blur-md transition-colors ${headerCls}`}
    >
      {/* 52px 3-Zone Top Bar */}
      <div className="mx-auto flex h-[52px] max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-5 lg:px-6">
        {/* Zone 1: Wordmark + Monochrome On-Device Pill */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectTab('dashboard')}
            className="flex shrink-0 items-center gap-2 focus-visible:outline-none"
          >
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 items-center justify-center rounded border font-mono text-[11px] font-semibold ${
                darkMode
                  ? 'border-[#c8a464]/55 bg-[#1a1816] text-[#c8a464]'
                  : 'border-[#8f6a2a]/45 bg-[#ffffff] text-[#8f6a2a]'
              }`}
            >
              CF
            </span>
            <span className="font-sans text-[15px] font-semibold tracking-[-0.02em] whitespace-nowrap">
              ColumnFolio
            </span>
          </button>

          <span
            className={`hidden items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] sm:inline-flex whitespace-nowrap shrink-0 ${insetCls} ${mutedCls}`}
          >
            <Lock className={`h-3 w-3 shrink-0 ${brassCls}`} />
            <span className="hidden xl:inline">{COLUMNFOLIO_ON_DEVICE_BADGE}</span>
            <span className="xl:hidden">100% On-Device</span>
          </span>
        </div>

        {/* Zone 2: Crisp Single-Line Navigation Tabs (Desktop md+) */}
        <nav
          aria-label="Primary Workspace Views"
          className="hidden md:flex items-center gap-1 rounded-lg border border-current/10 p-0.5 text-xs"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`relative whitespace-nowrap rounded-md px-3 py-1 font-medium transition-colors ${
                  active
                    ? darkMode
                      ? 'text-[#121110]'
                      : 'text-[#faf7f2]'
                    : `${mutedCls} hover:opacity-90`
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="columnfolio-nav-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className={`absolute inset-0 rounded-md ${
                      darkMode ? 'bg-[#c8a464]' : 'bg-[#181512]'
                    }`}
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Saved in Browser Popover + Theme Ripple Toggle + Export Menu + Terms */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Saved in Browser Popover */}
          <div className="relative" ref={cachePopoverRef}>
            <button
              type="button"
              aria-expanded={cacheOpen}
              aria-label="Saved in Browser workspace cache"
              onClick={() => {
                setExportOpen(false);
                setCacheOpen((v) => !v);
                setConfirmClear(false);
                setNotice(null);
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2 sm:px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${insetCls}`}
            >
              <Database className={`h-3.5 w-3.5 shrink-0 ${greenCls}`} />
              <span className="hidden lg:inline">Saved in Browser</span>
              <span className="lg:hidden">Saved</span>
            </button>

            {cacheOpen && (
              <div
                role="dialog"
                aria-label="Browser-local workspace backup and cache"
                className={`absolute right-0 top-10 z-50 w-[300px] max-w-[calc(100vw-24px)] space-y-3 rounded-lg border p-4 text-xs ${popoverCls}`}
              >
                <div className="flex items-center justify-between border-b border-current/12 pb-2">
                  <div>
                    <div className="font-semibold">No-Login Browser Workspace</div>
                    <div className={`text-[10px] ${mutedCls}`}>
                      Stored strictly in localStorage · Zero servers
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close workspace cache menu"
                    onClick={() => setCacheOpen(false)}
                    className="rounded p-1 opacity-75 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className={`space-y-1.5 rounded-md border p-2.5 text-[11px] ${insetCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={mutedCls}>Active Dataset</span>
                    <span className="truncate font-medium max-w-[165px]" title={activeDatasetName}>
                      {activeDatasetName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={mutedCls}>Saved Snapshots</span>
                    <span className="font-mono tabular-nums">{customDatasetCount}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={mutedCls}>Theme Mode</span>
                    <span className="font-mono">{darkMode ? 'Archival Noir' : 'Parchment'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={mutedCls}>Updated</span>
                    <span className="font-mono text-[10px] tabular-nums">
                      {lastSavedIso.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 border-t border-current/12 pt-3">
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".json"
                    aria-label="Import ColumnFolio workspace backup JSON"
                    className="hidden"
                    onChange={(e) => {
                      void handleImportFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleExportBackup}
                      className={`inline-flex h-8 items-center justify-center gap-1 rounded-md px-2.5 text-[11px] font-medium ${primaryCtaCls}`}
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" />
                      <span>Backup (.json)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => importInputRef.current?.click()}
                      className={`inline-flex h-8 items-center justify-center gap-1 rounded-md border px-2.5 text-[11px] font-medium ${insetCls}`}
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0" />
                      <span>Restore (.json)</span>
                    </button>
                  </div>

                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNotice(null);
                        setConfirmClear(true);
                      }}
                      className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-current/18 px-3 text-[11px] font-medium ${redCls}`}
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Clear Browser Cache</span>
                    </button>
                  ) : (
                    <div
                      role="alertdialog"
                      aria-label="Confirm clearing local browser cache"
                      className={`space-y-2 rounded-md border border-current/25 p-2.5 text-[11px] ${insetCls}`}
                    >
                      <div className="font-medium leading-snug">
                        Erase saved preferences, slicers &amp; custom snapshots? Export JSON backup
                        first?
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleClear}
                          className={`inline-flex h-8 items-center justify-center rounded border border-current/20 px-2 font-semibold ${redCls}`}
                        >
                          Yes, Clear All
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className={`inline-flex h-8 items-center justify-center rounded border border-current/20 px-2 font-medium ${mutedCls}`}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {notice && (
                  <div
                    role="status"
                    className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px] ${insetCls} ${
                      notice.kind === 'ok' ? greenCls : redCls
                    }`}
                  >
                    {notice.kind === 'ok' && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span className="min-w-0 truncate" title={notice.text}>
                      {notice.text}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-current/12 pt-2.5 text-[10px]">
                  <a
                    href={`mailto:${COLUMNFOLIO_CONTACT_EMAIL}?subject=${encodeURIComponent('ColumnFolio Feedback / Issue')}`}
                    className={`inline-flex items-center gap-1 font-mono hover:underline ${brassCls}`}
                  >
                    <Mail className="h-3 w-3 shrink-0" />
                    <span>{COLUMNFOLIO_CONTACT_EMAIL}</span>
                  </a>
                  <a
                    href={COLUMNFOLIO_GITHUB_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 font-mono hover:underline ${mutedCls}`}
                  >
                    <Code2 className="h-3 w-3 shrink-0" />
                    <span>GitHub (MIT)</span>
                  </a>
                </div>
              </div>
            )}
          </div>

          <a
            href={COLUMNFOLIO_GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open ColumnFolio source code on GitHub"
            title="ColumnFolio GitHub Repository (MIT)"
            className={`hidden xl:inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors hover:opacity-85 ${insetCls} ${mutedCls}`}
          >
            <Code2 className="h-3.5 w-3.5" />
          </a>

          {/* Theme Ripple Toggle */}
          <button
            type="button"
            aria-label={
              darkMode ? 'Switch to Library Parchment light theme' : 'Switch to Archival Noir dark theme'
            }
            onClick={handleThemeRipple}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${insetCls}`}
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          {/* Export Dropdown Menu */}
          <div className="relative" ref={exportPopoverRef}>
            <button
              type="button"
              aria-expanded={exportOpen}
              aria-label="Export datasets and offline deliverables"
              onClick={() => {
                setCacheOpen(false);
                setExportOpen((v) => !v);
              }}
              className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${primaryCtaCls}`}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Export</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-80" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                aria-label="Export formats"
                className={`absolute right-0 top-10 z-50 w-[265px] max-w-[calc(100vw-24px)] space-y-1 rounded-lg border p-2 text-xs ${popoverCls}`}
              >
                <div className={`px-2 py-1 font-mono text-[10px] uppercase tracking-wider ${brassCls}`}>
                  100% Local File Exports
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onExportHtml();
                  }}
                  className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-current/6"
                >
                  <Globe className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${brassCls}`} />
                  <div className="min-w-0">
                    <div className="font-semibold">Interactive HTML (.html)</div>
                    <div className={`text-[10px] ${mutedCls}`}>
                      Self-contained offline dashboard &amp; 3D view
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onExportXlsx();
                  }}
                  className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-current/6"
                >
                  <FileSpreadsheet className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${greenCls}`} />
                  <div className="min-w-0">
                    <div className="font-semibold">Macro-Free Excel (.xlsx)</div>
                    <div className={`text-[10px] ${mutedCls}`}>
                      3-sheet OOXML workbook (CWE-1236 safe)
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onExportSql();
                  }}
                  className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-current/6"
                >
                  <FileCode2 className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${brassCls}`} />
                  <div className="min-w-0">
                    <div className="font-semibold">Verification SQL Pack (.sql)</div>
                    <div className={`text-[10px] ${mutedCls}`}>
                      9-code DDL, Welford stats &amp; verification query
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onExportCsv();
                  }}
                  className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-current/6"
                >
                  <FileText className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${mutedCls}`} />
                  <div className="min-w-0">
                    <div className="font-semibold">Clean Normalized CSV (.csv)</div>
                    <div className={`text-[10px] ${mutedCls}`}>
                      UTF-8 BOM with formula-injection protection
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Terms Modal Trigger */}
          <button
            type="button"
            aria-label="Open MIT Terms, On-Device Privacy, and Contact"
            onClick={onOpenTerms}
            className={`hidden sm:inline-flex h-8 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${insetCls}`}
          >
            <ShieldCheck className={`h-3.5 w-3.5 shrink-0 ${brassCls}`} />
            <span>Terms</span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation & Dataset Drawer Bar (<768px) */}
      <div className="md:hidden border-t border-current/10 px-3 py-1.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleMobileDatasets}
          aria-label="Toggle dataset switcher drawer"
          className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium whitespace-nowrap shrink-0 ${insetCls}`}
        >
          {mobileDatasetsOpen ? <X className="h-3 w-3" /> : <Menu className="h-3 w-3" />}
          <span>Data</span>
        </button>

        <div className="grid flex-1 grid-cols-4 gap-1 min-w-0">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`h-7 truncate rounded px-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? darkMode
                      ? 'bg-[#c8a464] text-[#121110] font-semibold'
                      : 'bg-[#181512] text-[#faf7f2] font-semibold'
                    : mutedCls
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label="Terms and Privacy"
          onClick={onOpenTerms}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border ${insetCls}`}
        >
          <ShieldCheck className={`h-3.5 w-3.5 ${brassCls}`} />
        </button>
      </div>
    </header>
  );
}
