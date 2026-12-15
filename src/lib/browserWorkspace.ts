/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Browser-Local "No-Login Workspace" Persistence for ColumnFolio.
 * - Auto-saves theme, Cockpit preferences, active dataset ID, active tab,
 *   slicers, and uploaded dataset snapshots/metadata strictly in localStorage.
 * - Supports 1-click JSON Backup Export, validated JSON Backup Import, and
 *   1-click Clear Browser Cache.
 * - Zero remote storage, zero accounts, zero analytics.
 */

import { useCallback, useSyncExternalStore } from "react";
import { BUNDLED_DATASETS } from "../data/sampleDatasets";
import {
  DEFAULT_COCKPIT_CONFIG,
  THEME_PRESETS,
  TYPOGRAPHY_PRESETS,
} from "../engine/formatters";
import type {
  CockpitConfig,
  CurrencyDetected,
  DensityMode,
  LayoutArchetype,
  NumberFormatSystem,
  ParsedDataset,
  ThemePresetId,
  TypographyPairingId,
} from "../engine/types";
import { triggerBlobDownload } from "./spreadsheetSecurity";

export const WORKSPACE_STORAGE_KEY = "columnfolio_workspace_v1";

export type WorkspaceTab = "dashboard" | "schema" | "ledger" | "cockpit";

export interface SavedCustomDatasetMeta {
  id: string;
  name: string;
  sourceFormat: ParsedDataset["sourceFormat"];
  rowCount: number;
  columnCount: number;
  byteSize: number;
  savedAtIso: string;
  isTruncatedPreview?: boolean;
}

export interface SavedCustomDatasetSnapshot {
  id: string;
  name: string;
  sourceFormat: ParsedDataset["sourceFormat"];
  headers: string[];
  rows: string[][];
  byteSize: number;
  savedAtIso: string;
  truncated?: boolean;
  originalRowCount?: number;
  isTruncatedPreview?: boolean;
}

export interface ColumnFolioWorkspaceState {
  version: 1;
  updatedAtIso: string;
  activeTab: WorkspaceTab;
  selectedDatasetId: string;
  cockpit: CockpitConfig;
  slicerFilters: Record<string, string>;
  customDatasetsMeta: SavedCustomDatasetMeta[];
  customDatasetSnapshots: SavedCustomDatasetSnapshot[];
}

const VALID_TABS = new Set<WorkspaceTab>(["dashboard", "schema", "ledger", "cockpit"]);
const VALID_CURRENCIES = new Set<string>(["AUTO", "INR", "USD", "EUR", "GBP", "NONE"]);
const VALID_DENSITIES = new Set<DensityMode>(["compact", "balanced", "spacious"]);
const VALID_NUM_SYSTEMS = new Set<NumberFormatSystem>([
  "indian-lakh-crore",
  "international-kmb",
  "exact-accounting",
]);
const VALID_LAYOUTS = new Set<string>([
  "auto-fingerprint",
  "bridge-led-executive",
  "horizon-stress-workbench",
  "concentration-audit-grid",
  "spatial-topology-first",
]);
const VALID_CAMERAS = new Set<string>(["isometric", "elevation", "top-down"]);
const VALID_FORMATS = new Set<ParsedDataset["sourceFormat"]>([
  "CSV",
  "TSV",
  "SEMICOLON",
  "PIPE",
  "JSON",
  "XLSX",
  "SYNTHETIC",
]);

const MAX_SNAPSHOT_ROWS = 2500;
const MAX_SNAPSHOT_COLS = 1024;
const MAX_SNAPSHOT_CELLS = 40000;
const MAX_CUSTOM_DATASETS = 8;

export function createDefaultWorkspaceState(): ColumnFolioWorkspaceState {
  return {
    version: 1,
    updatedAtIso: "2026-12-14T00:00:00.000Z",
    activeTab: "dashboard",
    selectedDatasetId: BUNDLED_DATASETS[0].id,
    cockpit: { ...DEFAULT_COCKPIT_CONFIG },
    slicerFilters: {},
    customDatasetsMeta: [],
    customDatasetSnapshots: [],
  };
}

function clampStr(raw: unknown, fallback: string, maxLen = 240): string {
  if (typeof raw !== "string") return fallback;
  return raw.slice(0, maxLen);
}

function safeBool(raw: unknown, fallback: boolean): boolean {
  return typeof raw === "boolean" ? raw : fallback;
}

function sanitizeCockpit(raw: unknown): CockpitConfig {
  const def = DEFAULT_COCKPIT_CONFIG;
  if (!raw || typeof raw !== "object") return { ...def };
  const obj = raw as Record<string, unknown>;

  const themeCandidate = String(obj.themePreset ?? def.themePreset) as ThemePresetId;
  const themePreset: ThemePresetId =
    themeCandidate in THEME_PRESETS ? themeCandidate : def.themePreset;

  const typoCandidate = String(obj.typography ?? def.typography) as TypographyPairingId;
  const typography: TypographyPairingId =
    typoCandidate in TYPOGRAPHY_PRESETS ? typoCandidate : def.typography;

  const radiusNum = Number(obj.cardRadiusPx);
  const cardRadiusPx: CockpitConfig["cardRadiusPx"] =
    radiusNum === 0 || radiusNum === 6 || radiusNum === 10 || radiusNum === 14
      ? radiusNum
      : def.cardRadiusPx;

  const accentRaw = clampStr(obj.accentHex, def.accentHex, 24);
  const accentHex = /^#[0-9a-fA-F]{3,8}$/.test(accentRaw) ? accentRaw : def.accentHex;

  return {
    customTitle: clampStr(obj.customTitle, def.customTitle, 140),
    customSubtitle: clampStr(obj.customSubtitle, def.customSubtitle, 240),
    themePreset,
    darkMode: safeBool(obj.darkMode, def.darkMode),
    typography,
    density: VALID_DENSITIES.has(obj.density as DensityMode)
      ? (obj.density as DensityMode)
      : def.density,
    layoutOverride: VALID_LAYOUTS.has(String(obj.layoutOverride ?? ""))
      ? (obj.layoutOverride as "auto-fingerprint" | LayoutArchetype)
      : def.layoutOverride,
    numberSystem: VALID_NUM_SYSTEMS.has(obj.numberSystem as NumberFormatSystem)
      ? (obj.numberSystem as NumberFormatSystem)
      : def.numberSystem,
    currencyOverride: VALID_CURRENCIES.has(String(obj.currencyOverride ?? ""))
      ? (obj.currencyOverride as "AUTO" | CurrencyDetected)
      : def.currencyOverride,
    accentHex,
    cardRadiusPx,
    showKpiStrip: safeBool(obj.showKpiStrip, def.showKpiStrip),
    showVarianceBridge: safeBool(obj.showVarianceBridge, def.showVarianceBridge),
    showHorizonChart: safeBool(obj.showHorizonChart, def.showHorizonChart),
    showParetoChart: safeBool(obj.showParetoChart, def.showParetoChart),
    show3DSpatial: safeBool(obj.show3DSpatial, def.show3DSpatial),
    showRootCauseTable: safeBool(obj.showRootCauseTable, def.showRootCauseTable),
    showSqlRepro: safeBool(obj.showSqlRepro, def.showSqlRepro),
    showSchemaDrawer: safeBool(obj.showSchemaDrawer, def.showSchemaDrawer),
    cameraPreset3D: VALID_CAMERAS.has(String(obj.cameraPreset3D ?? ""))
      ? (obj.cameraPreset3D as CockpitConfig["cameraPreset3D"])
      : def.cameraPreset3D,
  };
}

export function sanitizeWorkspacePayload(raw: unknown): ColumnFolioWorkspaceState {
  const def = createDefaultWorkspaceState();
  if (!raw || typeof raw !== "object") return def;
  const obj = raw as Record<string, unknown>;

  const activeTab = VALID_TABS.has(obj.activeTab as WorkspaceTab)
    ? (obj.activeTab as WorkspaceTab)
    : def.activeTab;

  const slicerFilters: Record<string, string> = {};
  if (obj.slicerFilters && typeof obj.slicerFilters === "object") {
    for (const [k, v] of Object.entries(obj.slicerFilters as Record<string, unknown>).slice(0, 12)) {
      if (typeof v === "string" && k.length <= 120 && v.length <= 200) {
        slicerFilters[k] = v;
      }
    }
  }

  const customDatasetsMeta: SavedCustomDatasetMeta[] = Array.isArray(obj.customDatasetsMeta)
    ? obj.customDatasetsMeta.slice(0, MAX_CUSTOM_DATASETS).map((m, idx) => {
        const rec = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
        const fmt = VALID_FORMATS.has(rec.sourceFormat as ParsedDataset["sourceFormat"])
          ? (rec.sourceFormat as ParsedDataset["sourceFormat"])
          : "CSV";
        return {
          id: clampStr(rec.id, `custom-${idx + 1}`, 80),
          name: clampStr(rec.name, `Saved Dataset ${idx + 1}`, 140),
          sourceFormat: fmt,
          rowCount: Math.max(0, Number(rec.rowCount) || 0),
          columnCount: Math.max(0, Number(rec.columnCount) || 0),
          byteSize: Math.max(0, Number(rec.byteSize) || 0),
          savedAtIso: clampStr(rec.savedAtIso, def.updatedAtIso, 40),
          isTruncatedPreview: safeBool(rec.isTruncatedPreview, false),
        };
      })
    : [];

  const customDatasetSnapshots: SavedCustomDatasetSnapshot[] = Array.isArray(
    obj.customDatasetSnapshots,
  )
    ? obj.customDatasetSnapshots
        .slice(0, 4)
        .filter((s) => s && typeof s === "object")
        .map((s, idx) => {
          const rec = s as Record<string, unknown>;
          const headers = Array.isArray(rec.headers)
            ? rec.headers.slice(0, MAX_SNAPSHOT_COLS).map((h) => clampStr(h, "column", 120))
            : [];
          const colLimit = headers.length || MAX_SNAPSHOT_COLS;
          const rowCap = Math.min(
            MAX_SNAPSHOT_ROWS,
            Math.max(1, Math.floor(MAX_SNAPSHOT_CELLS / Math.max(1, colLimit))),
          );
          const rawRows = Array.isArray(rec.rows) ? rec.rows.slice(0, rowCap) : [];
          const rows = rawRows.map((row) =>
            Array.isArray(row)
              ? row.slice(0, colLimit).map((c) => clampStr(c, "", 2048))
              : [],
          );
          const wasTruncated =
            safeBool(rec.truncated, false) ||
            (Array.isArray(rec.rows) && rec.rows.length > rowCap);
          const fmt = VALID_FORMATS.has(rec.sourceFormat as ParsedDataset["sourceFormat"])
            ? (rec.sourceFormat as ParsedDataset["sourceFormat"])
            : "CSV";
          const originalRowCount = Math.max(
            rows.length,
            Number(rec.originalRowCount) || rows.length,
          );
          const isTruncatedPreview =
            safeBool(rec.isTruncatedPreview, false) || wasTruncated || originalRowCount > rows.length;
          return {
            id: clampStr(rec.id, `custom-${idx + 1}`, 80),
            name: clampStr(rec.name, `Saved Dataset ${idx + 1}`, 140),
            sourceFormat: fmt,
            headers,
            rows,
            byteSize: Math.max(0, Number(rec.byteSize) || 0),
            savedAtIso: clampStr(rec.savedAtIso, def.updatedAtIso, 40),
            truncated: wasTruncated,
            originalRowCount,
            isTruncatedPreview,
          };
        })
        .filter((s) => s.headers.length > 0 && s.rows.length > 0)
    : [];

  const selectedRaw = clampStr(obj.selectedDatasetId, def.selectedDatasetId, 100);
  const bundledExists = BUNDLED_DATASETS.some((d) => d.id === selectedRaw);
  const snapshotExists = customDatasetSnapshots.some((s) => s.id === selectedRaw);

  return {
    version: 1,
    updatedAtIso: clampStr(obj.updatedAtIso, def.updatedAtIso, 40),
    activeTab,
    selectedDatasetId: bundledExists || snapshotExists ? selectedRaw : def.selectedDatasetId,
    cockpit: sanitizeCockpit(obj.cockpit),
    slicerFilters,
    customDatasetsMeta,
    customDatasetSnapshots,
  };
}

export function restoreCustomDatasetFromSnapshot(
  snapshot: SavedCustomDatasetSnapshot,
): ParsedDataset {
  const originalRowCount = snapshot.originalRowCount ?? snapshot.rows.length;
  const isTruncatedPreview = Boolean(
    snapshot.isTruncatedPreview || snapshot.truncated || originalRowCount > snapshot.rows.length,
  );
  return {
    id: snapshot.id,
    name: snapshot.name,
    sourceFormat: snapshot.sourceFormat,
    headers: snapshot.headers.slice(),
    rows: snapshot.rows.map((r) => r.slice()),
    numericColumnsCache: new Map(),
    parseTimeMs: 0.5,
    byteSize: snapshot.byteSize,
    originalRowCount,
    isTruncatedPreview,
  };
}

const FALLBACK_SNAPSHOT: ColumnFolioWorkspaceState = createDefaultWorkspaceState();
let cachedClientSnapshot: ColumnFolioWorkspaceState = FALLBACK_SNAPSHOT;
let cachedRawString: string | null = null;
const workspaceListeners = new Set<() => void>();

export function getWorkspaceSnapshot(): ColumnFolioWorkspaceState {
  if (typeof window === "undefined") return FALLBACK_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw === cachedRawString) return cachedClientSnapshot;
    cachedRawString = raw;
    if (!raw) {
      cachedClientSnapshot = FALLBACK_SNAPSHOT;
      return cachedClientSnapshot;
    }
    const parsed: unknown = JSON.parse(raw);
    cachedClientSnapshot = sanitizeWorkspacePayload(parsed);
    return cachedClientSnapshot;
  } catch {
    cachedClientSnapshot = FALLBACK_SNAPSHOT;
    return cachedClientSnapshot;
  }
}

function getFallbackWorkspaceSnapshot(): ColumnFolioWorkspaceState {
  return FALLBACK_SNAPSHOT;
}

function notifyWorkspaceListeners() {
  workspaceListeners.forEach((l) => l());
}

function subscribeWorkspace(listener: () => void) {
  workspaceListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      workspaceListeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === WORKSPACE_STORAGE_KEY) {
      cachedRawString = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    workspaceListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function writeWorkspaceState(next: ColumnFolioWorkspaceState): void {
  const stamped: ColumnFolioWorkspaceState = {
    ...next,
    version: 1,
    updatedAtIso: new Date().toISOString(),
  };
  const serialized = JSON.stringify(stamped);
  cachedRawString = serialized;
  cachedClientSnapshot = stamped;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, serialized);
    } catch {
      // Fall back to metadata + cockpit preferences (dropping heavy row snapshots) if storage quota is exceeded
      const withoutSnapshots: ColumnFolioWorkspaceState = {
        ...stamped,
        customDatasetSnapshots: [],
      };
      try {
        const noSnapJson = JSON.stringify(withoutSnapshots);
        window.localStorage.setItem(WORKSPACE_STORAGE_KEY, noSnapJson);
        cachedRawString = noSnapJson;
      } catch {
        // Last resort: drop customDatasetsMeta too so cockpit & theme preferences still survive
        try {
          const minimal: ColumnFolioWorkspaceState = {
            ...withoutSnapshots,
            customDatasetsMeta: [],
          };
          const minimalJson = JSON.stringify(minimal);
          window.localStorage.setItem(WORKSPACE_STORAGE_KEY, minimalJson);
          cachedRawString = minimalJson;
        } catch {
          // Ignore browser storage quota/private-mode errors cleanly
        }
      }
    }
  }
  notifyWorkspaceListeners();
}

export function patchWorkspaceState(
  updater: (prev: ColumnFolioWorkspaceState) => ColumnFolioWorkspaceState,
): void {
  const current = getWorkspaceSnapshot();
  writeWorkspaceState(updater(current));
}

export function saveCustomDatasetToWorkspace(dataset: ParsedDataset): {
  persistedRows: boolean;
  truncated: boolean;
} {
  const nowIso = new Date().toISOString();
  const originalRowCount = dataset.originalRowCount ?? dataset.rows.length;
  const colCount = Math.max(1, dataset.headers.length);
  const maxRowsForCells = Math.max(1, Math.floor(MAX_SNAPSHOT_CELLS / colCount));
  const rowCap = Math.min(MAX_SNAPSHOT_ROWS, maxRowsForCells);
  const truncated = Boolean(dataset.isTruncatedPreview) || originalRowCount > rowCap;

  const meta: SavedCustomDatasetMeta = {
    id: dataset.id,
    name: dataset.name,
    sourceFormat: dataset.sourceFormat,
    rowCount: originalRowCount,
    columnCount: dataset.headers.length,
    byteSize: dataset.byteSize,
    savedAtIso: nowIso,
    isTruncatedPreview: truncated,
  };

  const snapshot: SavedCustomDatasetSnapshot = {
    id: dataset.id,
    name: dataset.name,
    sourceFormat: dataset.sourceFormat,
    headers: dataset.headers.slice(),
    rows: dataset.rows.slice(0, rowCap).map((r) => r.slice()),
    byteSize: dataset.byteSize,
    savedAtIso: nowIso,
    truncated,
    originalRowCount,
    isTruncatedPreview: truncated,
  };

  patchWorkspaceState((prev) => ({
    ...prev,
    selectedDatasetId: dataset.id,
    customDatasetsMeta: [
      meta,
      ...prev.customDatasetsMeta.filter((m) => m.id !== dataset.id),
    ].slice(0, MAX_CUSTOM_DATASETS),
    customDatasetSnapshots: [
      snapshot,
      ...prev.customDatasetSnapshots.filter((s) => s.id !== dataset.id),
    ].slice(0, 3),
  }));

  return { persistedRows: snapshot.rows.length > 0, truncated };
}

export function exportWorkspaceBackupJsonString(): string {
  const current = getWorkspaceSnapshot();
  return JSON.stringify(current, null, 2);
}

export function downloadWorkspaceBackupJson(): string {
  const json = exportWorkspaceBackupJsonString();
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `columnfolio-workspace-backup-${stamp}.json`;
  triggerBlobDownload(json, filename, "application/json;charset=utf-8");
  return filename;
}

export function importWorkspaceBackupJsonString(
  jsonText: string,
): ColumnFolioWorkspaceState {
  if (!jsonText || jsonText.length > 4 * 1024 * 1024) {
    throw new Error("Backup JSON file is empty or exceeds the 4 MB browser limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON syntax in backup file.");
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    (!("cockpit" in parsed) && !("selectedDatasetId" in parsed))
  ) {
    throw new Error("File is not a valid ColumnFolio workspace backup.");
  }
  const clean = sanitizeWorkspacePayload(parsed);
  writeWorkspaceState(clean);
  return clean;
}

export function clearBrowserWorkspaceCache(): void {
  if (typeof window !== "undefined") {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("columnfolio_")) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }
  cachedRawString = null;
  cachedClientSnapshot = createDefaultWorkspaceState();
  notifyWorkspaceListeners();
}

export function useBrowserWorkspace() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceSnapshot,
    getFallbackWorkspaceSnapshot,
  );

  const setActiveTab = useCallback((activeTab: WorkspaceTab) => {
    patchWorkspaceState((prev) =>
      prev.activeTab === activeTab ? prev : { ...prev, activeTab },
    );
  }, []);

  const setSelectedDatasetId = useCallback((selectedDatasetId: string) => {
    patchWorkspaceState((prev) =>
      prev.selectedDatasetId === selectedDatasetId
        ? prev
        : { ...prev, selectedDatasetId, slicerFilters: {} },
    );
  }, []);

  const updateCockpit = useCallback((patch: Partial<CockpitConfig>) => {
    patchWorkspaceState((prev) => ({
      ...prev,
      cockpit: sanitizeCockpit({ ...prev.cockpit, ...patch }),
    }));
  }, []);

  const resetCockpit = useCallback(() => {
    patchWorkspaceState((prev) => ({
      ...prev,
      cockpit: { ...DEFAULT_COCKPIT_CONFIG },
    }));
  }, []);

  const setSlicerFilters = useCallback((slicerFilters: Record<string, string>) => {
    patchWorkspaceState((prev) => ({ ...prev, slicerFilters }));
  }, []);

  const saveCustomDataset = useCallback((dataset: ParsedDataset) => {
    return saveCustomDatasetToWorkspace(dataset);
  }, []);

  return {
    workspace,
    setActiveTab,
    setSelectedDatasetId,
    updateCockpit,
    resetCockpit,
    setSlicerFilters,
    saveCustomDataset,
    exportBackupJson: exportWorkspaceBackupJsonString,
    downloadBackupJson: downloadWorkspaceBackupJson,
    importBackupJson: importWorkspaceBackupJsonString,
    clearCache: clearBrowserWorkspaceCache,
  };
}
