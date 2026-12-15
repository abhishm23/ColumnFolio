/// <reference lib="webworker" />
/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Background Web Worker offloading CSV/TSV/JSON/XLSX parsing, columnar Welford
 * profiling, and deterministic bridge/Pareto/3D analysis so large datasets
 * (>5,000 rows) keep the main UI 60fps smooth.
 *
 * Maintains a worker-local cache of the latest ParsedDataset & DatasetProfile
 * (including numericColumnsCache) so slicer/display changes execute in-worker
 * without re-cloning millions of rows or re-running schema profiling.
 */

import { buildDeterministicAnalysis } from "../engine/analysisBuilder";
import { profileDataset } from "../engine/schemaProfiler";
import type {
  CurrencyDetected,
  DatasetProfile,
  DeterministicAnalysis,
  NumberFormatSystem,
  ParsedDataset,
} from "../engine/types";
import { parseTabularToDataset } from "../lib/tabularParser";

export type DatasetWorkerRequest =
  | {
      id: number;
      type: "ping";
    }
  | {
      id: number;
      type: "ingest_and_analyze";
      payload: {
        bytes?: Uint8Array;
        text?: string;
        filename: string;
        datasetId?: string;
        sheetName?: string;
        cacheKey?: string;
        slicerFilters?: Record<string, string>;
        numberSystem?: NumberFormatSystem;
        currencyOverride?: "AUTO" | CurrencyDetected;
      };
    }
  | {
      id: number;
      type: "profile_and_analyze";
      payload: {
        dataset: ParsedDataset;
        profile?: DatasetProfile;
        cacheKey?: string;
        slicerFilters?: Record<string, string>;
        numberSystem?: NumberFormatSystem;
        currencyOverride?: "AUTO" | CurrencyDetected;
      };
    }
  | {
      id: number;
      type: "analyze_cached";
      payload: {
        cacheKey: string;
        slicerFilters?: Record<string, string>;
        numberSystem?: NumberFormatSystem;
        currencyOverride?: "AUTO" | CurrencyDetected;
      };
    };

export interface DatasetWorkerIngestResult {
  dataset: ParsedDataset;
  profile: DatasetProfile;
  analysis: DeterministicAnalysis;
  warnings: string[];
  sheetName?: string;
  sheetNames?: string[];
}

export interface DatasetWorkerProfileResult {
  profile: DatasetProfile;
  analysis: DeterministicAnalysis;
}

export interface DatasetWorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

let cachedKey: string | null = null;
let cachedDataset: ParsedDataset | null = null;
let cachedProfile: DatasetProfile | null = null;

self.onmessage = (event: MessageEvent<DatasetWorkerRequest>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case "ping": {
        self.postMessage({
          id: msg.id,
          ok: true,
          result: "pong",
        } satisfies DatasetWorkerResponse);
        return;
      }
      case "ingest_and_analyze": {
        const parsed = parseTabularToDataset({
          bytes: msg.payload.bytes,
          text: msg.payload.text,
          filename: msg.payload.filename,
          datasetId: msg.payload.datasetId,
          sheetName: msg.payload.sheetName,
        });
        const profile = profileDataset(parsed.dataset);
        const analysis = buildDeterministicAnalysis(parsed.dataset, profile, {
          slicerFilters: msg.payload.slicerFilters,
          numberSystem: msg.payload.numberSystem,
          currencyOverride: msg.payload.currencyOverride,
        });

        if (msg.payload.cacheKey) {
          cachedKey = msg.payload.cacheKey;
          cachedDataset = parsed.dataset;
          cachedProfile = profile;
        }

        // Avoid structured-cloning giant Float64Array buffers back to Main Thread when Worker retains them
        const clientDataset: ParsedDataset =
          parsed.dataset.rows.length >= 5000
            ? { ...parsed.dataset, numericColumnsCache: new Map() }
            : parsed.dataset;

        const result: DatasetWorkerIngestResult = {
          dataset: clientDataset,
          profile,
          analysis,
          warnings: parsed.warnings,
          sheetName: parsed.sheetName,
          sheetNames: parsed.sheetNames,
        };
        self.postMessage({
          id: msg.id,
          ok: true,
          result,
        } satisfies DatasetWorkerResponse);
        return;
      }
      case "profile_and_analyze": {
        const ds: ParsedDataset = {
          ...msg.payload.dataset,
          numericColumnsCache:
            msg.payload.dataset.numericColumnsCache instanceof Map
              ? msg.payload.dataset.numericColumnsCache
              : new Map(),
        };
        const profile = msg.payload.profile ?? profileDataset(ds);
        const analysis = buildDeterministicAnalysis(ds, profile, {
          slicerFilters: msg.payload.slicerFilters,
          numberSystem: msg.payload.numberSystem,
          currencyOverride: msg.payload.currencyOverride,
        });

        if (msg.payload.cacheKey) {
          cachedKey = msg.payload.cacheKey;
          cachedDataset = ds;
          cachedProfile = profile;
        }

        const result: DatasetWorkerProfileResult = { profile, analysis };
        self.postMessage({
          id: msg.id,
          ok: true,
          result,
        } satisfies DatasetWorkerResponse);
        return;
      }
      case "analyze_cached": {
        if (!cachedDataset || !cachedProfile || cachedKey !== msg.payload.cacheKey) {
          self.postMessage({
            id: msg.id,
            ok: false,
            error: "CACHE_MISS",
          } satisfies DatasetWorkerResponse);
          return;
        }
        const analysis = buildDeterministicAnalysis(cachedDataset, cachedProfile, {
          slicerFilters: msg.payload.slicerFilters,
          numberSystem: msg.payload.numberSystem,
          currencyOverride: msg.payload.currencyOverride,
        });
        const result: DatasetWorkerProfileResult = {
          profile: cachedProfile,
          analysis,
        };
        self.postMessage({
          id: msg.id,
          ok: true,
          result,
        } satisfies DatasetWorkerResponse);
        return;
      }
    }
  } catch (err: unknown) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Spreadsheet parsing or profiling failed.",
    } satisfies DatasetWorkerResponse);
  }
};
