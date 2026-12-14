/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Offline-safe Singleton Browser Web Worker dispatcher for ColumnFolio.
 * - `warmDatasetWorker()` boots the worker while online post-paint so that
 *   switching to Airplane Mode / Offline after initial load executes 10,000+ row
 *   parsing & profiling with 0 network calls.
 * - Falls back seamlessly to direct main-thread execution if Worker is unavailable
 *   (Node tests, SSR, or restricted WebViews).
 */

import { buildDeterministicAnalysis } from "../engine/analysisBuilder";
import { profileDataset } from "../engine/schemaProfiler";
import type {
  CurrencyDetected,
  NumberFormatSystem,
  ParsedDataset,
} from "../engine/types";
import type {
  DatasetWorkerIngestResult,
  DatasetWorkerProfileResult,
  DatasetWorkerRequest,
  DatasetWorkerResponse,
} from "../workers/datasetWorker";
import { parseTabularToDataset } from "./tabularParser";

export const WORKER_ROW_THRESHOLD = 5000;

let singletonWorker: Worker | null = null;
let workerReady = false;
let workerBroken = false;
let nextReqId = 1;

const pendingMap = new Map<
  number,
  { resolve: (v: unknown) => void; reject: (e: Error) => void }
>();

function initWorker(): Worker | null {
  if (workerBroken || typeof window === "undefined" || typeof Worker === "undefined") {
    return null;
  }
  if (singletonWorker) return singletonWorker;

  try {
    const w = new Worker(
      new URL("../workers/datasetWorker.ts", import.meta.url),
      { type: "module" },
    );
    w.onmessage = (ev: MessageEvent<DatasetWorkerResponse>) => {
      const data = ev.data;
      const entry = pendingMap.get(data.id);
      if (!entry) return;
      pendingMap.delete(data.id);
      if (data.ok) {
        workerReady = true;
        entry.resolve(data.result);
      } else {
        entry.reject(new Error(data.error || "Worker execution failed."));
      }
    };
    w.onerror = () => {
      workerBroken = true;
      singletonWorker = null;
      for (const [, pending] of pendingMap.entries()) {
        pending.reject(
          new Error("Web Worker failed to initialize; retrying on main thread."),
        );
      }
      pendingMap.clear();
    };
    singletonWorker = w;
    return w;
  } catch {
    workerBroken = true;
    return null;
  }
}

/**
 * Call once post-paint while online so the bundled Worker chunk is warm in
 * browser memory before the user ever toggles Airplane Mode / DevTools Offline.
 */
export function warmDatasetWorker(): Promise<void> {
  const w = initWorker();
  if (!w || workerReady) return Promise.resolve();
  const id = nextReqId++;
  return new Promise<void>((resolve) => {
    pendingMap.set(id, {
      resolve: () => {
        workerReady = true;
        resolve();
      },
      reject: () => {
        workerBroken = true;
        resolve();
      },
    });
    w.postMessage({ id, type: "ping" } satisfies DatasetWorkerRequest);
  });
}

async function dispatchWorkerOrFallback<T>(
  msgWithoutId:
    | Omit<Extract<DatasetWorkerRequest, { type: "ingest_and_analyze" }>, "id">
    | Omit<Extract<DatasetWorkerRequest, { type: "profile_and_analyze" }>, "id">,
  fallbackFn: () => T,
): Promise<T> {
  const canUseWorker =
    !workerBroken &&
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    (singletonWorker !== null || navigator.onLine !== false);

  if (canUseWorker) {
    const w = initWorker();
    if (w) {
      const id = nextReqId++;
      try {
        const result = await new Promise<T>((resolve, reject) => {
          pendingMap.set(id, {
            resolve: (v) => resolve(v as T),
            reject,
          });
          w.postMessage({ ...msgWithoutId, id } as DatasetWorkerRequest);
        });
        return result;
      } catch (err: unknown) {
        if (
          err instanceof Error &&
          err.message.includes("Web Worker failed to initialize")
        ) {
          return fallbackFn();
        }
        throw err;
      }
    }
  }
  return fallbackFn();
}

export interface IngestFilePayload {
  bytes?: Uint8Array;
  text?: string;
  filename: string;
  datasetId?: string;
  slicerFilters?: Record<string, string>;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: "AUTO" | CurrencyDetected;
}

export async function parseAndProfileFileAsync(
  payload: IngestFilePayload,
): Promise<DatasetWorkerIngestResult> {
  return dispatchWorkerOrFallback(
    { type: "ingest_and_analyze", payload },
    () => {
      const parsed = parseTabularToDataset({
        bytes: payload.bytes,
        text: payload.text,
        filename: payload.filename,
        datasetId: payload.datasetId,
      });
      const profile = profileDataset(parsed.dataset);
      const analysis = buildDeterministicAnalysis(parsed.dataset, profile, {
        slicerFilters: payload.slicerFilters,
        numberSystem: payload.numberSystem,
        currencyOverride: payload.currencyOverride,
      });
      return {
        dataset: parsed.dataset,
        profile,
        analysis,
        warnings: parsed.warnings,
        sheetName: parsed.sheetName,
      };
    },
  );
}

export async function ingestBrowserFileAsync(
  file: File,
  opts?: {
    datasetId?: string;
    slicerFilters?: Record<string, string>;
    numberSystem?: NumberFormatSystem;
    currencyOverride?: "AUTO" | CurrencyDetected;
  },
): Promise<DatasetWorkerIngestResult> {
  const buffer = await file.arrayBuffer();
  return parseAndProfileFileAsync({
    bytes: new Uint8Array(buffer),
    filename: file.name,
    datasetId: opts?.datasetId,
    slicerFilters: opts?.slicerFilters,
    numberSystem: opts?.numberSystem,
    currencyOverride: opts?.currencyOverride,
  });
}

export async function profileAndAnalyzeAsync(payload: {
  dataset: ParsedDataset;
  slicerFilters?: Record<string, string>;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: "AUTO" | CurrencyDetected;
}): Promise<DatasetWorkerProfileResult> {
  return dispatchWorkerOrFallback(
    { type: "profile_and_analyze", payload },
    () => {
      const profile = profileDataset(payload.dataset);
      const analysis = buildDeterministicAnalysis(payload.dataset, profile, {
        slicerFilters: payload.slicerFilters,
        numberSystem: payload.numberSystem,
        currencyOverride: payload.currencyOverride,
      });
      return { profile, analysis };
    },
  );
}
