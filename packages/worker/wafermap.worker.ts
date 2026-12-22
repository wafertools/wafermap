import { buildWaferMap } from '../renderer/buildWaferMap.js';
import type { WaferMapInput, WaferMapResult } from '../renderer/buildWaferMap.js';
import { analyzeWaferMap, analyzeWaferLot, analyzeWaferLotAsync } from '../stats/index.js';
import type { AnalyzeWaferMapOptions, StatsSummary, LotStatsSummary } from '../stats/index.js';
import { detachTables } from '../core/dieTable.js';
import type { DetachedTables } from '../core/dieTable.js';
import { packDieKeys } from './dieKeyPack.js';
import type { PackedDieKeys } from './dieKeyPack.js';

export type WorkerRequest =
  | { type: 'run'; id: number; input: WaferMapInput }
  | { type: 'analyze'; id: number; results: WaferMapResult[]; options: AnalyzeWaferMapOptions; hasMultiWafer: boolean }
  | { type: 'runWithAnalysis'; id: number; inputs: WaferMapInput[]; options: AnalyzeWaferMapOptions; hasMultiWafer: boolean; progress?: boolean }
  | { type: 'analyzeInputs'; id: number; inputs: WaferMapInput[]; options: AnalyzeWaferMapOptions; hasMultiWafer: boolean; progress?: boolean }
  | { type: 'ping' };

/** How far a `runWithAnalysis` call has got: wafers built, then wafers analysed. */
export interface WorkerProgress { phase: 'building' | 'analysing'; done: number; total: number }

export type WorkerResponse =
  | { type: 'result'; id: number; result: WaferMapResult; tables: DetachedTables }
  | { type: 'analyzed'; id: number; dieKeys: PackedDieKeys; waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null }
  | { type: 'resultWithAnalysis'; id: number; dieKeys: PackedDieKeys; results: WaferMapResult[]; waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null; tables: DetachedTables }
  | { type: 'progress'; id: number; progress: WorkerProgress }
  | { type: 'error'; id: number; message: string }
  | { type: 'pong' };

/** Builds and analyses `msg`'s wafers, reporting each when asked. */
async function buildAndAnalyze(msg: Extract<WorkerRequest, { type: 'runWithAnalysis' | 'analyzeInputs' }>): Promise<{
  results: WaferMapResult[]; waferSummaries: StatsSummary[]; lotSummary: LotStatsSummary | null;
}> {
  const total = msg.inputs.length;
  const report = (phase: WorkerProgress['phase'], done: number): void => {
    if (msg.progress) (self as unknown as Worker).postMessage({ type: 'progress', id: msg.id, progress: { phase, done, total } } satisfies WorkerResponse);
  };
  const results = msg.inputs.map((input, i) => {
    const built = buildWaferMap(input);
    report('building', i + 1);
    return built;
  });
  // The lot is analysed as `analyzeWaferLotAsync` does it on the page: one test-value decision for every wafer.
  const lotSummary = msg.hasMultiWafer
    ? await analyzeWaferLotAsync(results, { ...msg.options, onProgress: done => report('analysing', done) })
    : null;
  const waferSummaries = lotSummary ? lotSummary.perWafer.map(w => w.summary) : results.map(r => analyzeWaferMap(r, msg.options));
  return { results, waferSummaries, lotSummary };
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;

  if (msg.type === 'ping') {
    (self as unknown as Worker).postMessage({ type: 'pong' } satisfies WorkerResponse);
    return;
  }

  if (msg.type === 'run') {
    try {
      const result = buildWaferMap(msg.input);
      // The columns move to the page without a copy, and no die's values are
      // built to be cloned: the wrapper links the dies to them again.
      const { transfer, ...tables } = detachTables([result.dies]);
      (self as unknown as Worker).postMessage(
        { type: 'result', id: msg.id, result, tables } satisfies WorkerResponse, transfer,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      (self as unknown as Worker).postMessage(
        { type: 'error', id: msg.id, message } satisfies WorkerResponse,
      );
    }
  }

  if (msg.type === 'analyze') {
    try {
      const waferSummaries = msg.results.map(r => analyzeWaferMap(r, msg.options));
      const lotSummary = msg.hasMultiWafer
        ? analyzeWaferLot(msg.results, { ...msg.options, perWaferSummaries: waferSummaries })
        : null;
      const { packed: dieKeys, transfer } = packDieKeys([waferSummaries, lotSummary]);
      (self as unknown as Worker).postMessage(
        { type: 'analyzed', id: msg.id, waferSummaries, lotSummary, dieKeys } satisfies WorkerResponse, transfer,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      (self as unknown as Worker).postMessage(
        { type: 'error', id: msg.id, message } satisfies WorkerResponse,
      );
    }
  }

  if (msg.type === 'analyzeInputs') {
    try {
      const { waferSummaries, lotSummary } = await buildAndAnalyze(msg);
      const { packed: dieKeys, transfer } = packDieKeys([waferSummaries, lotSummary]);
      (self as unknown as Worker).postMessage(
        { type: 'analyzed', id: msg.id, waferSummaries, lotSummary, dieKeys } satisfies WorkerResponse, transfer,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      (self as unknown as Worker).postMessage(
        { type: 'error', id: msg.id, message } satisfies WorkerResponse,
      );
    }
  }

  if (msg.type === 'runWithAnalysis') {
    try {
      const { results, waferSummaries, lotSummary } = await buildAndAnalyze(msg);
      const { transfer, ...tables } = detachTables(results.map(r => r.dies));
      const { packed: dieKeys, transfer: keyTransfer } = packDieKeys([waferSummaries, lotSummary]);
      (self as unknown as Worker).postMessage(
        { type: 'resultWithAnalysis', id: msg.id, results, waferSummaries, lotSummary, tables, dieKeys } satisfies WorkerResponse, [...transfer, ...keyTransfer],
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      (self as unknown as Worker).postMessage(
        { type: 'error', id: msg.id, message } satisfies WorkerResponse,
      );
    }
  }
};
