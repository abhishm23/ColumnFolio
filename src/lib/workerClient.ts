/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * Offline-safe Singleton Browser Web Worker dispatcher for ColumnFolio.
 * - `warmDatasetWorker()` boots the worker while online post-paint so that
 *   switching to Airplane Mode / Offline after initial load executes multi-million-row
 *   parsing & profiling with 0 network calls.
 * - Transfers raw file ArrayBuffers cleanly on upload and caches the active
 *   ParsedDataset/Profile inside the Worker so slicer or format tweaks avoid
 *   re-cloning millions of rows or re-profiling columns.
 * - Falls back seamlessly to direct main-thread execution if Worker is unavailable
 *   (Node tests, SSR, or restricted WebViews).
 */

import { buildDeterministicAnalysis } from "../engine/analysisBuilder";
import { profileDataset } from "../engine/schemaProfiler";
import type {
  CurrencyDetected,
  DatasetProfile,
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
let nextCacheSeq = 1;

// Tracks unmodified `dataset.rows` references already cached inside the Worker
const rowsCacheKeys = new WeakMap<string[][], string>();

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

type WorkerRequestPayload =
  | Omit<Extract<DatasetWorkerRequest, { type: "ingest_and_analyze" }>, "id">
  | Omit<Extract<DatasetWorkerRequest, { type: "profile_and_analyze" }>, "id">
  | Omit<Extract<DatasetWorkerRequest, { type: "analyze_cached" }>, "id">;

async function dispatchWorkerOrFallback<T>(
  msgWithoutId: WorkerRequestPayload,
  fallbackFn: () => T,
  transferables?: Transferable[],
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
          if (transferables && transferables.length > 0) {
            w.postMessage({ ...msgWithoutId, id } as DatasetWorkerRequest, transferables);
          } else {
            w.postMessage({ ...msgWithoutId, id } as DatasetWorkerRequest);
          }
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
  sheetName?: string;
  slicerFilters?: Record<string, string>;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: "AUTO" | CurrencyDetected;
  /** Internal hint allowing zero-copy ArrayBuffer transfer when caller relinquishes ownership. */
  transferBytes?: boolean;
}

export async function parseAndProfileFileAsync(
  payload: IngestFilePayload,
): Promise<DatasetWorkerIngestResult> {
  const cacheKey = `ds_${nextCacheSeq++}`;
  // Only transfer buffer when worker is already warm so an init failure cannot lose bytes for fallback
  const canTransfer =
    Boolean(payload.transferBytes) &&
    workerReady &&
    Boolean(payload.bytes) &&
    payload.bytes!.byteOffset === 0 &&
    payload.bytes!.byteLength === payload.bytes!.buffer.byteLength;
  const transferables: Transferable[] | undefined = canTransfer
    ? [payload.bytes!.buffer]
    : undefined;

  const res = await dispatchWorkerOrFallback(
    {
      type: "ingest_and_analyze",
      payload: {
        bytes: payload.bytes,
        text: payload.text,
        filename: payload.filename,
        datasetId: payload.datasetId,
        sheetName: payload.sheetName,
        cacheKey,
        slicerFilters: payload.slicerFilters,
        numberSystem: payload.numberSystem,
        currencyOverride: payload.currencyOverride,
      },
    },
    () => {
      const parsed = parseTabularToDataset({
        bytes: payload.bytes,
        text: payload.text,
        filename: payload.filename,
        datasetId: payload.datasetId,
        sheetName: payload.sheetName,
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
        sheetNames: parsed.sheetNames,
      };
    },
    transferables,
  );

  rowsCacheKeys.set(res.dataset.rows, cacheKey);
  return res;
}

export async function ingestBrowserFileAsync(
  file: File,
  opts?: {
    datasetId?: string;
    sheetName?: string;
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
    sheetName: opts?.sheetName,
    slicerFilters: opts?.slicerFilters,
    numberSystem: opts?.numberSystem,
    currencyOverride: opts?.currencyOverride,
    transferBytes: true,
  });
}

export async function profileAndAnalyzeAsync(payload: {
  dataset: ParsedDataset;
  profile?: DatasetProfile;
  slicerFilters?: Record<string, string>;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: "AUTO" | CurrencyDetected;
}): Promise<DatasetWorkerProfileResult> {
  const existingKey = rowsCacheKeys.get(payload.dataset.rows);
  if (existingKey && workerReady && !workerBroken) {
    try {
      return await dispatchWorkerOrFallback(
        {
          type: "analyze_cached",
          payload: {
            cacheKey: existingKey,
            slicerFilters: payload.slicerFilters,
            numberSystem: payload.numberSystem,
            currencyOverride: payload.currencyOverride,
          },
        },
        () => {
          const profile = payload.profile ?? profileDataset(payload.dataset);
          const analysis = buildDeterministicAnalysis(payload.dataset, profile, {
            slicerFilters: payload.slicerFilters,
            numberSystem: payload.numberSystem,
            currencyOverride: payload.currencyOverride,
          });
          return { profile, analysis };
        },
      );
    } catch (err: unknown) {
      if (!(err instanceof Error) || err.message !== "CACHE_MISS") {
        throw err;
      }
      // Fall through to full profile_and_analyze to rehydrate worker cache
    }
  }

  const newKey = `ds_${nextCacheSeq++}`;
  const res = await dispatchWorkerOrFallback(
    {
      type: "profile_and_analyze",
      payload: {
        dataset: payload.dataset,
        profile: payload.profile,
        cacheKey: newKey,
        slicerFilters: payload.slicerFilters,
        numberSystem: payload.numberSystem,
        currencyOverride: payload.currencyOverride,
      },
    },
    () => {
      const profile = payload.profile ?? profileDataset(payload.dataset);
      const analysis = buildDeterministicAnalysis(payload.dataset, profile, {
        slicerFilters: payload.slicerFilters,
        numberSystem: payload.numberSystem,
        currencyOverride: payload.currencyOverride,
      });
      return { profile, analysis };
    },
  );
  rowsCacheKeys.set(payload.dataset.rows, newKey);
  return res;
}

/**
 * Re-runs ONLY deterministic analysis (`buildDeterministicAnalysis`) for slicer,
 * currency, or number-system changes — reusing the Worker-cached dataset & profile
 * when available so zero rows are cloned and schema profiling is skipped completely.
 */
export async function analyzeOnlyAsync(payload: {
  dataset: ParsedDataset;
  profile: DatasetProfile;
  slicerFilters?: Record<string, string>;
  numberSystem?: NumberFormatSystem;
  currencyOverride?: "AUTO" | CurrencyDetected;
}): Promise<DatasetWorkerProfileResult> {
  return profileAndAnalyzeAsync(payload);
}
