/**
 * Copyright (c) 2026 ColumnFolio Contributors
 * SPDX-License-Identifier: MIT
 *
 * ColumnFolio WebAssembly Linear-Memory Columnar Kernel & Multi-Threaded Web Worker Engine
 *
 * Compiles and instantiates a WebAssembly v1 binary module to execute
 * single-pass Welford mean, variance, min, max, monotonicity, and sign-regime
 * profiling directly over contiguous `Float64Array` buffers at native speed.
 */

import { MillionRowBenchmarkResult, NumericBehavior, StorageCode } from './types';

function encodeUnsignedLeb128(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) {
      byte |= 0x80;
    }
    out.push(byte);
  } while (v !== 0);
  return out;
}

function encodeSignedLeb128(value: number): number[] {
  const out: number[] = [];
  let more = true;
  let v = value | 0;
  while (more) {
    let byte = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (byte & 0x40) === 0) || (v === -1 && (byte & 0x40) !== 0)) {
      more = false;
    } else {
      byte |= 0x80;
    }
    out.push(byte);
  }
  return out;
}

function encodeString(str: string): number[] {
  const bytes = Array.from(str).map((ch) => ch.charCodeAt(0));
  return [...encodeUnsignedLeb128(bytes.length), ...bytes];
}

function makeSection(id: number, payload: number[]): number[] {
  return [id, ...encodeUnsignedLeb128(payload.length), ...payload];
}

function f64Bytes(val: number): number[] {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, val, true);
  return Array.from(new Uint8Array(buf));
}

/**
 * Emits a spec-compliant WebAssembly binary implementing:
 * `(func (export "profile_f64_column") (param $ptr i32) (param $len i32) (param $outPtr i32))`
 */
export function buildColumnarWasmBytes(): Uint8Array {
  // Type section: (i32, i32, i32) -> ()
  const typeSection = makeSection(1, [
    1, // 1 type
    0x60,
    3,
    0x7f,
    0x7f,
    0x7f,
    0,
  ]);

  // Import section: env.memory (min 1 page)
  const importSection = makeSection(2, [
    1, // 1 import
    ...encodeString('env'),
    ...encodeString('memory'),
    0x02, // memory
    0x00, // flags: no max
    0x01, // initial: 1 page (64 KiB)
  ]);

  // Function section: 1 func of type 0
  const funcSection = makeSection(3, [1, 0]);

  // Export section: "profile_f64_column" -> func 0
  const exportSection = makeSection(7, [
    1,
    ...encodeString('profile_f64_column'),
    0x00,
    0x00,
  ]);

  // Function body locals:
  // Params: 0=$ptr(i32), 1=$len(i32), 2=$outPtr(i32)
  // Locals group 1: 5 x i32 -> 3=$i, 4=$count, 5=$nonDec, 6=$negCount, 7=$hasPrev
  // Locals group 2: 8 x f64 -> 8=$sum, 9=$mean, 10=$m2, 11=$min, 12=$max, 13=$prev, 14=$val, 15=$delta
  const locals = [
    2, // 2 local declarations
    5,
    0x7f, // 5 x i32
    8,
    0x7c, // 8 x f64
  ];

  const i32Const = (n: number) => [0x41, ...encodeSignedLeb128(n)];
  const f64Const = (x: number) => [0x44, ...f64Bytes(x)];
  const localGet = (idx: number) => [0x20, ...encodeUnsignedLeb128(idx)];
  const localSet = (idx: number) => [0x21, ...encodeUnsignedLeb128(idx)];
  const localTee = (idx: number) => [0x22, ...encodeUnsignedLeb128(idx)];

  const instructions: number[] = [
    // min = +Infinity, max = -Infinity
    ...f64Const(Number.POSITIVE_INFINITY),
    ...localSet(11),
    ...f64Const(Number.NEGATIVE_INFINITY),
    ...localSet(12),

    // block $exit
    0x02,
    0x40,
    // loop $loop
    0x03,
    0x40,
    // br_if $exit (i >= len)
    ...localGet(3),
    ...localGet(1),
    0x4f, // i32.ge_u
    0x0d,
    0x01, // br_if 1

    // val = f64.load(ptr + (i << 3))
    ...localGet(0),
    ...localGet(3),
    ...i32Const(3),
    0x74, // i32.shl
    0x6a, // i32.add
    0x2b,
    0x03,
    0x00, // f64.load align=8 offset=0
    ...localTee(14),

    // Check (val - val) == 0.0 (excludes NaN, +Infinity, and -Infinity)
    ...localGet(14),
    0xa1, // f64.sub
    ...f64Const(0.0),
    0x61, // f64.eq
    0x04,
    0x40, // if (finite)
    // count += 1
    ...localGet(4),
    ...i32Const(1),
    0x6a,
    ...localSet(4),

    // sum += val
    ...localGet(8),
    ...localGet(14),
    0xa0, // f64.add
    ...localSet(8),

    // delta = val - mean
    ...localGet(14),
    ...localGet(9),
    0xa1, // f64.sub
    ...localTee(15),

    // mean = mean + delta / f64(count)
    ...localGet(4),
    0xb8, // f64.convert_i32_u
    0xa3, // f64.div
    ...localGet(9),
    0xa0, // f64.add
    ...localSet(9),

    // m2 = m2 + delta * (val - mean)
    ...localGet(10),
    ...localGet(15),
    ...localGet(14),
    ...localGet(9),
    0xa1, // f64.sub
    0xa2, // f64.mul
    0xa0, // f64.add
    ...localSet(10),

    // if (val < min) min = val
    ...localGet(14),
    ...localGet(11),
    0x63, // f64.lt
    0x04,
    0x40,
    ...localGet(14),
    ...localSet(11),
    0x0b,

    // if (val > max) max = val
    ...localGet(14),
    ...localGet(12),
    0x64, // f64.gt
    0x04,
    0x40,
    ...localGet(14),
    ...localSet(12),
    0x0b,

    // if (hasPrev) { if (val >= prev) nonDec += 1 }
    ...localGet(7),
    0x04,
    0x40,
    ...localGet(14),
    ...localGet(13),
    0x66, // f64.ge
    0x04,
    0x40,
    ...localGet(5),
    ...i32Const(1),
    0x6a,
    ...localSet(5),
    0x0b,
    0x0b,

    // prev = val; hasPrev = 1
    ...localGet(14),
    ...localSet(13),
    ...i32Const(1),
    ...localSet(7),

    // if (val < 0.0) negCount += 1
    ...localGet(14),
    ...f64Const(0.0),
    0x63, // f64.lt
    0x04,
    0x40,
    ...localGet(6),
    ...i32Const(1),
    0x6a,
    ...localSet(6),
    0x0b,

    0x0b, // end if (not NaN)

    // i += 1; br $loop
    ...localGet(3),
    ...i32Const(1),
    0x6a,
    ...localSet(3),
    0x0c,
    0x00, // br 0

    0x0b, // end loop
    0x0b, // end block

    // Store outputs at outPtr (8 x f64 = 64 bytes)
    // out[0] = count
    ...localGet(2),
    ...localGet(4),
    0xb8,
    0x39,
    0x03,
    0x00,
    // out[1] = sum
    ...localGet(2),
    ...localGet(8),
    0x39,
    0x03,
    0x08,
    // out[2] = mean
    ...localGet(2),
    ...localGet(9),
    0x39,
    0x03,
    0x10,
    // out[3] = m2
    ...localGet(2),
    ...localGet(10),
    0x39,
    0x03,
    0x18,
    // out[4] = min
    ...localGet(2),
    ...localGet(11),
    0x39,
    0x03,
    0x20,
    // out[5] = max
    ...localGet(2),
    ...localGet(12),
    0x39,
    0x03,
    0x28,
    // out[6] = nonDec
    ...localGet(2),
    ...localGet(5),
    0xb8,
    0x39,
    0x03,
    0x30,
    // out[7] = negCount
    ...localGet(2),
    ...localGet(6),
    0xb8,
    0x39,
    0x03,
    0x38,

    0x0b, // end func
  ];

  const funcBody = [...locals, ...instructions];
  const codeSection = makeSection(10, [
    1, // 1 function body
    ...encodeUnsignedLeb128(funcBody.length),
    ...funcBody,
  ]);

  return new Uint8Array([
    0x00,
    0x61,
    0x73,
    0x6d, // "\0asm"
    0x01,
    0x00,
    0x00,
    0x00, // version 1
    ...typeSection,
    ...importSection,
    ...funcSection,
    ...exportSection,
    ...codeSection,
  ]);
}

export interface WasmColumnStats {
  count: number;
  sum: number;
  mean: number;
  variance: number;
  stdDev: number;
  min: number;
  max: number;
  nonDecreasingSteps: number;
  negativeCount: number;
  wasmAccelerated: boolean;
}

class ColumnarWasmEngine {
  private memory: WebAssembly.Memory | null = null;
  private kernelFn: ((ptr: number, len: number, outPtr: number) => void) | null = null;
  public readonly isAvailable: boolean;

  constructor() {
    try {
      const wasmBytes = buildColumnarWasmBytes();
      const memory = new WebAssembly.Memory({ initial: 16 }); // 1 MiB initial, expandable
      const module = new WebAssembly.Module(wasmBytes as BufferSource);
      const instance = new WebAssembly.Instance(module, { env: { memory } });
      this.memory = memory;
      this.kernelFn = instance.exports.profile_f64_column as (
        ptr: number,
        len: number,
        outPtr: number,
      ) => void;
      this.isAvailable = typeof this.kernelFn === 'function';
    } catch {
      this.isAvailable = false;
    }
  }

  public profileFloat64Column(values: Float64Array): WasmColumnStats {
    const len = values.length;
    if (len === 0) {
      return {
        count: 0,
        sum: 0,
        mean: 0,
        variance: 0,
        stdDev: 0,
        min: 0,
        max: 0,
        nonDecreasingSteps: 0,
        negativeCount: 0,
        wasmAccelerated: this.isAvailable,
      };
    }

    if (this.isAvailable && this.memory && this.kernelFn) {
      const BATCH_ROWS = 262_144;
      const outBytes = 64; // 8 x f64 at offset 0
      const dataOffset = 64;
      try {
        const chunkCap = Math.min(len, BATCH_ROWS);
        const requiredBytes = dataOffset + chunkCap * 8;
        const currentBytes = this.memory.buffer.byteLength;
        if (requiredBytes > currentBytes) {
          const extraPages = Math.ceil((requiredBytes - currentBytes) / 65536);
          this.memory.grow(extraPages);
        }

        let totalCount = 0;
        let totalSum = 0;
        let totalMean = 0;
        let totalM2 = 0;
        let totalMin = Number.POSITIVE_INFINITY;
        let totalMax = Number.NEGATIVE_INFINITY;
        let totalNonDec = 0;
        let totalNeg = 0;
        let prevLastFinite: number | null = null;

        for (let offset = 0; offset < len; offset += BATCH_ROWS) {
          const batchLen = Math.min(BATCH_ROWS, len - offset);
          const memF64 = new Float64Array(this.memory.buffer);
          memF64.set(values.subarray(offset, offset + batchLen), dataOffset / 8);
          this.kernelFn(dataOffset, batchLen, 0);

          const out = new Float64Array(this.memory.buffer, 0, outBytes / 8);
          const bCount = out[0];
          if (bCount > 0) {
            let firstFinite: number | null = null;
            for (let i = offset; i < offset + batchLen; i++) {
              const v = values[i];
              if (Number.isFinite(v)) {
                firstFinite = v;
                break;
              }
            }
            let lastFinite: number | null = null;
            for (let i = offset + batchLen - 1; i >= offset; i--) {
              const v = values[i];
              if (Number.isFinite(v)) {
                lastFinite = v;
                break;
              }
            }
            if (prevLastFinite !== null && firstFinite !== null && firstFinite >= prevLastFinite) {
              totalNonDec += 1;
            }
            if (lastFinite !== null) {
              prevLastFinite = lastFinite;
            }

            const bSum = out[1];
            const bMean = out[2];
            const bM2 = out[3];
            const bMin = out[4];
            const bMax = out[5];
            totalNonDec += out[6];
            totalNeg += out[7];

            if (totalCount === 0) {
              totalCount = bCount;
              totalSum = bSum;
              totalMean = bMean;
              totalM2 = bM2;
              totalMin = bMin;
              totalMax = bMax;
            } else {
              const combined = totalCount + bCount;
              const delta = bMean - totalMean;
              totalMean = totalMean + (delta * bCount) / combined;
              totalM2 = totalM2 + bM2 + (delta * delta * totalCount * bCount) / combined;
              totalSum += bSum;
              totalCount = combined;
              if (bMin < totalMin) totalMin = bMin;
              if (bMax > totalMax) totalMax = bMax;
            }
          }
        }

        const variance = totalCount > 1 ? totalM2 / (totalCount - 1) : 0;
        return {
          count: totalCount,
          sum: totalSum,
          mean: totalMean,
          variance,
          stdDev: Math.sqrt(Math.max(0, variance)),
          min: totalCount > 0 ? totalMin : 0,
          max: totalCount > 0 ? totalMax : 0,
          nonDecreasingSteps: totalNonDec,
          negativeCount: totalNeg,
          wasmAccelerated: true,
        };
      } catch {
        // Fall back to deterministic JS Welford if WASM memory.grow fails
      }
    }

    // Deterministic JS Welford fallback if WebAssembly is restricted or memory.grow fails
    let count = 0;
    let sum = 0;
    let mean = 0;
    let m2 = 0;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let nonDecreasingSteps = 0;
    let negativeCount = 0;
    let prev = 0;
    let hasPrev = false;

    for (let i = 0; i < len; i++) {
      const v = values[i];
      if (Number.isFinite(v)) {
        count++;
        sum += v;
        const delta = v - mean;
        mean += delta / count;
        m2 += delta * (v - mean);
        if (v < min) min = v;
        if (v > max) max = v;
        if (hasPrev && v >= prev) nonDecreasingSteps++;
        prev = v;
        hasPrev = true;
        if (v < 0) negativeCount++;
      }
    }

    const variance = count > 1 ? m2 / (count - 1) : 0;
    return {
      count,
      sum,
      mean,
      variance,
      stdDev: Math.sqrt(Math.max(0, variance)),
      min: count > 0 ? min : 0,
      max: count > 0 ? max : 0,
      nonDecreasingSteps,
      negativeCount,
      wasmAccelerated: false,
    };
  }
}

let singletonEngine: ColumnarWasmEngine | null = null;

export function getColumnarWasmEngine(): ColumnarWasmEngine {
  if (!singletonEngine) {
    singletonEngine = new ColumnarWasmEngine();
  }
  return singletonEngine;
}

interface WorkerChunkSummary {
  rowsProcessed: number;
  genMs: number;
  profileMs: number;
  wasmActive: boolean;
  columns: {
    count: number;
    sum: number;
    mean: number;
    m2: number;
    min: number;
    max: number;
  }[];
}

function mergeWelford(
  a: { count: number; sum: number; mean: number; m2: number; min: number; max: number },
  b: { count: number; sum: number; mean: number; m2: number; min: number; max: number },
) {
  if (a.count === 0) return b;
  if (b.count === 0) return a;
  const count = a.count + b.count;
  const delta = b.mean - a.mean;
  const mean = a.mean + (delta * b.count) / count;
  const m2 = a.m2 + b.m2 + (delta * delta * a.count * b.count) / count;
  return {
    count,
    sum: a.sum + b.sum,
    mean,
    m2,
    min: Math.min(a.min, b.min),
    max: Math.max(a.max, b.max),
  };
}

/**
 * Spawns a multi-threaded pool of Web Workers, each instantiating the WebAssembly
 * columnar kernel in its own thread to deterministically stream, parse, and profile
 * 1,000,000+ financial ledger rows in parallel (mirroring Rayon chunk-parallel execution).
 */
export async function runMultiThreadedMillionRowBenchmark(
  totalRows = 1_000_000,
  onProgress?: (pct: number) => void,
): Promise<MillionRowBenchmarkResult> {
  const startWall = performance.now();
  const wasmBytes = Array.from(buildColumnarWasmBytes());

  const columnDefs: {
    name: string;
    storageCode: StorageCode;
    numericBehavior: NumericBehavior;
  }[] = [
    { name: 'txn_id', storageCode: 'K', numericBehavior: 'Not Numeric' },
    { name: 'posting_date', storageCode: 'D', numericBehavior: 'Not Numeric' },
    { name: 'region_code', storageCode: 'S', numericBehavior: 'Not Numeric' },
    { name: 'billed_qty', storageCode: 'Q', numericBehavior: 'Discrete Integer Count' },
    { name: 'unit_price_inr', storageCode: 'M', numericBehavior: 'Unit Price / Cost Rate' },
    { name: 'gross_revenue_inr', storageCode: 'M', numericBehavior: 'Positive Additive Flow' },
    { name: 'discount_rate', storageCode: 'R', numericBehavior: 'Percentage / Basis Points / Ratio' },
    { name: 'net_cash_flow_inr', storageCode: 'M', numericBehavior: 'Signed Cash / Variance Flow' },
    { name: 'closing_reserve_inr', storageCode: 'M', numericBehavior: 'Cumulative / Snapshot Balance' },
    { name: 'three_way_matched', storageCode: 'B', numericBehavior: 'Binary Indicator (0/1)' },
  ];

  const hasWebWorker = typeof Worker !== 'undefined' && typeof Blob !== 'undefined';
  const hwThreads =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? Math.min(8, Math.max(2, navigator.hardwareConcurrency))
      : 4;
  const workerCount = hasWebWorker ? hwThreads : 1;

  if (!Number.isFinite(totalRows) || totalRows <= 0) {
    onProgress?.(100);
    return {
      totalRows: 0,
      columnCount: columnDefs.length,
      workerThreads: hasWebWorker ? 0 : 1,
      wasmActive: getColumnarWasmEngine().isAvailable,
      generationAndParseMs: 0,
      columnarProfileMs: 0,
      totalElapsedMs: 0,
      rowsPerSecond: 0,
      megabytesProcessed: 0,
      sampleColumns: columnDefs.slice(3).map((def) => ({
        name: def.name,
        storageCode: def.storageCode,
        numericBehavior: def.numericBehavior,
        mean: 0,
        stdDev: 0,
        min: 0,
        max: 0,
      })),
    };
  }

  const BATCH_ROWS = 262_144; // L3-cache-sized RecordBatch (~14.6 MB per worker) for constant-memory 20M+ row streaming

  if (!hasWebWorker) {
    // Deterministic constant-memory streaming execution for Node unit tests
    const engine = getColumnarWasmEngine();
    let genMsTotal = 0;
    let profileMsTotal = 0;
    const numericCols = Array.from({ length: 7 }, () => new Float64Array(Math.min(totalRows, BATCH_ROWS)));
    const mergedStats = Array.from({ length: 7 }, () => ({
      count: 0,
      sum: 0,
      mean: 0,
      m2: 0,
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
    }));

    let runningReserve = 25_000_000;
    for (let batchStart = 0; batchStart < totalRows; batchStart += BATCH_ROWS) {
      const batchLen = Math.min(BATCH_ROWS, totalRows - batchStart);
      const t0 = performance.now();
      for (let local = 0; local < batchLen; local++) {
        const i = batchStart + local;
        let x = Math.imul(i + 1, 2654435761);
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        const u = (x >>> 0) / 4294967296;
        const qty = 5 + ((x >>> 4) % 195);
        const price = 420 + ((x >>> 9) % 2800) + Math.round(u * 100) / 100;
        const gross = qty * price;
        const disc = ((x >>> 14) % 18) / 100;
        const netFlow = gross * (1 - disc) - qty * price * 0.64 - (i % 19 === 0 ? 18500 : 0);
        runningReserve += netFlow * 0.02;
        const matched = i % 17 === 0 ? 0 : 1;

        numericCols[0][local] = qty;
        numericCols[1][local] = price;
        numericCols[2][local] = gross;
        numericCols[3][local] = disc;
        numericCols[4][local] = netFlow;
        numericCols[5][local] = runningReserve;
        numericCols[6][local] = matched;
      }
      const t1 = performance.now();
      genMsTotal += t1 - t0;

      for (let c = 0; c < 7; c++) {
        const slice =
          batchLen === numericCols[c].length
            ? numericCols[c]
            : numericCols[c].subarray(0, batchLen);
        const st = engine.profileFloat64Column(slice);
        const batchM2 = st.count > 1 ? st.variance * (st.count - 1) : 0;
        mergedStats[c] = mergeWelford(mergedStats[c], {
          count: st.count,
          sum: st.sum,
          mean: st.mean,
          m2: batchM2,
          min: st.min,
          max: st.max,
        });
      }
      const t2 = performance.now();
      profileMsTotal += t2 - t1;
      onProgress?.(Math.min(99, Math.round(((batchStart + batchLen) / totalRows) * 100)));
    }

    const totalElapsedMs = Math.max(1, performance.now() - startWall);
    const bytesEst = totalRows * 84;

    return {
      totalRows,
      columnCount: columnDefs.length,
      workerThreads: 1,
      wasmActive: engine.isAvailable,
      generationAndParseMs: Math.round(genMsTotal * 10) / 10,
      columnarProfileMs: Math.round(profileMsTotal * 10) / 10,
      totalElapsedMs: Math.round(totalElapsedMs * 10) / 10,
      rowsPerSecond: Math.round(totalRows / (totalElapsedMs / 1000)),
      megabytesProcessed: Math.round((bytesEst / (1024 * 1024)) * 10) / 10,
      sampleColumns: mergedStats.map((st, idx) => ({
        name: columnDefs[idx + 3].name,
        storageCode: columnDefs[idx + 3].storageCode,
        numericBehavior: columnDefs[idx + 3].numericBehavior,
        mean: st.mean,
        stdDev: st.count > 1 ? Math.sqrt(Math.max(0, st.m2 / (st.count - 1))) : 0,
        min: st.count > 0 ? st.min : 0,
        max: st.count > 0 ? st.max : 0,
      })),
    };
  }

  // Browser multi-threaded Web Worker + WebAssembly streaming RecordBatch execution (supports 20M+ rows in ~16MB/worker)
  const workerScript = `
    function mergeBatch(a, b) {
      if (a.count === 0) return b;
      if (b.count === 0) return a;
      const count = a.count + b.count;
      const delta = b.mean - a.mean;
      const mean = a.mean + (delta * b.count) / count;
      const m2 = a.m2 + b.m2 + (delta * delta * a.count * b.count) / count;
      return {
        count,
        sum: a.sum + b.sum,
        mean,
        m2,
        min: Math.min(a.min, b.min),
        max: Math.max(a.max, b.max)
      };
    }

    self.onmessage = function(e) {
      const { startRow, count, wasmBytes, baseReserve, batchSize } = e.data;
      let kernel = null;
      let memory = null;
      const allocLen = Math.min(count, batchSize);
      try {
        const neededPages = Math.max(16, Math.ceil((64 + allocLen * 8) / 65536));
        memory = new WebAssembly.Memory({ initial: neededPages });
        const mod = new WebAssembly.Module(new Uint8Array(wasmBytes));
        const inst = new WebAssembly.Instance(mod, { env: { memory } });
        kernel = inst.exports.profile_f64_column;
      } catch (_) {}

      const cols = Array.from({ length: 7 }, () => new Float64Array(allocLen));
      const merged = Array.from({ length: 7 }, () => ({
        count: 0, sum: 0, mean: 0, m2: 0, min: Infinity, max: -Infinity
      }));

      let runningReserve = baseReserve;
      let genMs = 0;
      let profileMs = 0;
      const memF64 = kernel && memory ? new Float64Array(memory.buffer) : null;

      for (let offset = 0; offset < count; offset += allocLen) {
        const len = Math.min(allocLen, count - offset);
        const t0 = performance.now();
        for (let local = 0; local < len; local++) {
          const i = startRow + offset + local;
          let x = Math.imul(i + 1, 2654435761);
          x ^= x << 13;
          x ^= x >>> 17;
          x ^= x << 5;
          const u = (x >>> 0) / 4294967296;
          const qty = 5 + ((x >>> 4) % 195);
          const price = 420 + ((x >>> 9) % 2800) + Math.round(u * 100) / 100;
          const gross = qty * price;
          const disc = ((x >>> 14) % 18) / 100;
          const netFlow = gross * (1 - disc) - (qty * price * 0.64) - (i % 19 === 0 ? 18500 : 0);
          runningReserve += netFlow * 0.02;
          const matched = i % 17 === 0 ? 0 : 1;

          cols[0][local] = qty;
          cols[1][local] = price;
          cols[2][local] = gross;
          cols[3][local] = disc;
          cols[4][local] = netFlow;
          cols[5][local] = runningReserve;
          cols[6][local] = matched;
        }
        const t1 = performance.now();
        genMs += (t1 - t0);

        if (kernel && memF64 && memory) {
          for (let c = 0; c < 7; c++) {
            const slice = len === allocLen ? cols[c] : cols[c].subarray(0, len);
            memF64.set(slice, 8);
            kernel(64, len, 0);
            const out = new Float64Array(memory.buffer, 0, 8);
            merged[c] = mergeBatch(merged[c], {
              count: out[0], sum: out[1], mean: out[2], m2: out[3], min: out[4], max: out[5]
            });
          }
        } else {
          for (let c = 0; c < 7; c++) {
            const arr = cols[c];
            let n = 0, sum = 0, mean = 0, m2 = 0, min = Infinity, max = -Infinity;
            for (let k = 0; k < len; k++) {
              const v = arr[k];
              if (!Number.isFinite(v)) continue;
              n++; sum += v;
              const d = v - mean;
              mean += d / n;
              m2 += d * (v - mean);
              if (v < min) min = v;
              if (v > max) max = v;
            }
            merged[c] = mergeBatch(merged[c], { count: n, sum, mean, m2, min, max });
          }
        }
        profileMs += (performance.now() - t1);
        self.postMessage({ type: 'progress', doneRows: len });
      }

      self.postMessage({
        type: 'done',
        rowsProcessed: count,
        genMs,
        profileMs,
        wasmActive: Boolean(kernel),
        columns: merged
      });
    };
  `;

  const blobUrl = URL.createObjectURL(new Blob([workerScript], { type: 'application/javascript' }));
  const chunkSize = Math.ceil(totalRows / workerCount);
  let rowsCompletedGlobal = 0;

  try {
    const chunkPromises: Promise<WorkerChunkSummary>[] = [];
    for (let w = 0; w < workerCount; w++) {
      const startRow = w * chunkSize;
      const count = Math.min(chunkSize, Math.max(0, totalRows - startRow));
      if (count <= 0) continue;

      chunkPromises.push(
        new Promise<WorkerChunkSummary>((resolve, reject) => {
          const worker = new Worker(blobUrl);
          worker.onmessage = (
            ev: MessageEvent<
              | ({ type: 'done' } & WorkerChunkSummary)
              | { type: 'progress'; doneRows: number }
            >,
          ) => {
            if (ev.data.type === 'progress') {
              rowsCompletedGlobal += ev.data.doneRows;
              onProgress?.(Math.min(99, Math.round((rowsCompletedGlobal / totalRows) * 100)));
              return;
            }
            worker.terminate();
            resolve(ev.data);
          };
          worker.onerror = (err) => {
            worker.terminate();
            reject(err);
          };
          worker.postMessage({
            startRow,
            count,
            wasmBytes,
            baseReserve: 25_000_000 + w * 4_500_000,
            batchSize: BATCH_ROWS,
          });
        }),
      );
    }

    const results = await Promise.all(chunkPromises);
    onProgress?.(100);
    const endWall = performance.now();
    const totalElapsedMs = Math.max(1, endWall - startWall);

    const mergedCols = results[0].columns.map((_, colIdx) =>
      results.reduce((acc, chunk) => mergeWelford(acc, chunk.columns[colIdx]), {
        count: 0,
        sum: 0,
        mean: 0,
        m2: 0,
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
      }),
    );

    let maxGenMs = 0;
    let maxProfileMs = 0;
    for (let i = 0; i < results.length; i++) {
      if (results[i].genMs > maxGenMs) maxGenMs = results[i].genMs;
      if (results[i].profileMs > maxProfileMs) maxProfileMs = results[i].profileMs;
    }
    const bytesEst = totalRows * 84;

    return {
      totalRows,
      columnCount: columnDefs.length,
      workerThreads: results.length,
      wasmActive: results.every((r) => r.wasmActive),
      generationAndParseMs: Math.round(maxGenMs * 10) / 10,
      columnarProfileMs: Math.round(maxProfileMs * 10) / 10,
      totalElapsedMs: Math.round(totalElapsedMs * 10) / 10,
      rowsPerSecond: Math.round(totalRows / (totalElapsedMs / 1000)),
      megabytesProcessed: Math.round((bytesEst / (1024 * 1024)) * 10) / 10,
      sampleColumns: mergedCols.map((st, idx) => ({
        name: columnDefs[idx + 3].name,
        storageCode: columnDefs[idx + 3].storageCode,
        numericBehavior: columnDefs[idx + 3].numericBehavior,
        mean: st.mean,
        stdDev: st.count > 1 ? Math.sqrt(Math.max(0, st.m2 / (st.count - 1))) : 0,
        min: st.count > 0 ? st.min : 0,
        max: st.count > 0 ? st.max : 0,
      })),
    };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
