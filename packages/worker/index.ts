import type { WaferMapInput, WaferMapResult } from '../renderer/buildWaferMap.js';
import type { AnalyzeWaferMapOptions, LotStatsSummary, StatsSummary } from '../stats/index.js';
import type { WorkerRequest, WorkerResponse, WorkerProgress } from './wafermap.worker.js';
import { attachTables } from '../core/dieTable.js';
import { unpackDieKeys } from './dieKeyPack.js';

export type { WorkerProgress } from './wafermap.worker.js';

export interface WafermapWorker {
  /** Run buildWaferMap in the worker thread. Returns a promise that resolves with the result. */
  run(input: WaferMapInput): Promise<WaferMapResult>;
  /** Run analyzeWaferMap (and optionally analyzeWaferLot) in the worker thread. */
  runAnalysis(
    results: WaferMapResult[],
    options: AnalyzeWaferMapOptions,
    hasMultiWafer: boolean,
  ): Promise<{ waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }>;
  /**
   * Build and analyse in a single round-trip. The built `WaferMapResult`s stay
   * in the worker for analysis instead of being sent out and cloned back in, so
   * the large result objects cross the worker boundary only once (out), not three
   * times. Prefer this over `run` + `runAnalysis` when you need both.
   *
   * `onProgress` is called after each wafer is built and after each is analysed.
   */
  runWithAnalysis(
    inputs: WaferMapInput[],
    options: AnalyzeWaferMapOptions,
    hasMultiWafer: boolean,
    onProgress?: (progress: WorkerProgress) => void,
  ): Promise<{ results: WaferMapResult[]; waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }>;
  /**
   * `runWithAnalysis` without the maps: only the analysis is sent back. For a
   * large lot, call this and build the same inputs on the page meanwhile. Every
   * die sent back is an object the page must make again, in one block, which
   * takes longer than building the maps there.
   */
  analyzeInputs(
    inputs: WaferMapInput[],
    options: AnalyzeWaferMapOptions,
    hasMultiWafer: boolean,
    onProgress?: (progress: WorkerProgress) => void,
  ): Promise<{ waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }>;
  /** Terminate the underlying Worker. Call when the worker is no longer needed. */
  terminate(): void;
}

/**
 * Creates a wrapper around a `wafermap.worker.js` Web Worker.
 *
 * Pass the worker URL (or a pre-constructed Worker instance) — the worker
 * script must be the compiled `wafermap.worker.js` served from your build
 * output.
 *
 * @example
 * // With a bundler (Vite, webpack…)
 * import workerUrl from '@wafertools/wafermap/worker-script?url';
 * const worker = createWafermapWorker(new Worker(workerUrl, { type: 'module' }));
 *
 * @example
 * // Plain script tag / CDN
 * const worker = createWafermapWorker(
 *   new Worker('/dist/wafermap.worker.js', { type: 'module' })
 * );
 */
export function createWafermapWorker(worker: Worker): WafermapWorker {
  let nextId = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pending = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void; onProgress?: (progress: WorkerProgress) => void }>();

  worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
    const msg = ev.data;
    if (msg.type === 'pong') return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    if (msg.type === 'progress') { entry.onProgress?.(msg.progress); return; }
    pending.delete(msg.id);
    if (msg.type === 'error') {
      entry.reject(new Error(msg.message));
    } else if (msg.type === 'result') {
      attachTables([msg.result.dies], msg.tables);
      entry.resolve(msg.result);
    } else if (msg.type === 'analyzed') {
      unpackDieKeys(msg.dieKeys);
      entry.resolve({ waferSummaries: msg.waferSummaries, lotSummary: msg.lotSummary });
    } else if (msg.type === 'resultWithAnalysis') {
      attachTables(msg.results.map(r => r.dies), msg.tables);
      unpackDieKeys(msg.dieKeys);
      entry.resolve({ results: msg.results, waferSummaries: msg.waferSummaries, lotSummary: msg.lotSummary });
    }
  };

  worker.onerror = (ev) => {
    const err = new Error(ev.message ?? 'Worker error');
    for (const entry of pending.values()) entry.reject(err);
    pending.clear();
  };

  return {
    run(input: WaferMapInput): Promise<WaferMapResult> {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: 'run', id, input } satisfies WorkerRequest);
      });
    },
    runAnalysis(
      results: WaferMapResult[],
      options: AnalyzeWaferMapOptions,
      hasMultiWafer: boolean,
    ): Promise<{ waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }> {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: 'analyze', id, results, options, hasMultiWafer } satisfies WorkerRequest);
      });
    },
    runWithAnalysis(
      inputs: WaferMapInput[],
      options: AnalyzeWaferMapOptions,
      hasMultiWafer: boolean,
      onProgress?: (progress: WorkerProgress) => void,
    ): Promise<{ results: WaferMapResult[]; waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }> {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject, onProgress });
        worker.postMessage({ type: 'runWithAnalysis', id, inputs, options, hasMultiWafer, ...(onProgress ? { progress: true } : {}) } satisfies WorkerRequest);
      });
    },
    analyzeInputs(
      inputs: WaferMapInput[],
      options: AnalyzeWaferMapOptions,
      hasMultiWafer: boolean,
      onProgress?: (progress: WorkerProgress) => void,
    ): Promise<{ waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }> {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject, onProgress });
        worker.postMessage({ type: 'analyzeInputs', id, inputs, options, hasMultiWafer, ...(onProgress ? { progress: true } : {}) } satisfies WorkerRequest);
      });
    },
    terminate() {
      worker.terminate();
      const err = new Error('Worker terminated');
      for (const entry of pending.values()) entry.reject(err);
      pending.clear();
    },
  };
}
