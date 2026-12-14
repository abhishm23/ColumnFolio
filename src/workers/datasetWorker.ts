/// <reference lib="webworker" />
/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Background Web Worker offloading CSV/TSV/JSON/XLSX parsing, columnar Welford
 * profiling, and deterministic bridge/Pareto/3D analysis so large datasets
 * (>5,000 rows) keep the main UI 60fps smooth.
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
        });
        const profile = profileDataset(parsed.dataset);
        const analysis = buildDeterministicAnalysis(parsed.dataset, profile, {
          slicerFilters: msg.payload.slicerFilters,
          numberSystem: msg.payload.numberSystem,
          currencyOverride: msg.payload.currencyOverride,
        });
        const result: DatasetWorkerIngestResult = {
          dataset: parsed.dataset,
          profile,
          analysis,
          warnings: parsed.warnings,
          sheetName: parsed.sheetName,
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
        const profile = profileDataset(ds);
        const analysis = buildDeterministicAnalysis(ds, profile, {
          slicerFilters: msg.payload.slicerFilters,
          numberSystem: msg.payload.numberSystem,
          currencyOverride: msg.payload.currencyOverride,
        });
        const result: DatasetWorkerProfileResult = { profile, analysis };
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
