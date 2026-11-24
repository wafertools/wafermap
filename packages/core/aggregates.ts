import { copyDie, testValue } from './dieTable.js';
import { minOf, maxOf } from './utils.js';
import { diePassStatus, isYieldEligibleDie, positionKey, type Die } from './dies.js';

export type AggregationMethod = 'mean' | 'median' | 'stddev' | 'min' | 'max' | 'count';

/**
 * Whether a stack by this method holds measurements of the test, in its units.
 * A mean, median, minimum or maximum does; a standard deviation is a spread and a
 * count is a tally, so the test's limits say nothing about them.
 */
export function stackHoldsMeasurements(method: string): boolean {
  return method !== 'stddev' && method !== 'count';
}

/**
 * Whether the bins on a stack's dies are data. On a wafer and on a 'mode' stack
 * (each position's most frequent bin) they are. A bin-occurrence stack
 * ('countBin', 'percent') stamps the counted bin on every die so the map can name
 * it; its data is the count in test 0, so it has no yield and no bin findings.
 * A value stack ('mean' and the rest) keeps its template dies' bins, which
 * describe one wafer, not the stack. The one rule for the build's yield and the
 * analysis.
 */
export function stackBinsAreData(isLotStack: boolean | undefined, method: string | undefined): boolean {
  return !isLotStack || method === 'mode';
}

/** Minimal die shape required by aggregation functions — satisfied by both Die and DieResult. */
export interface DieLike {
  x: number;
  y: number;
  testValues?: Record<number, number>;
  /** Recorded per-test pass/fail verdicts (true = pass). Never aggregated — always stripped from outputs. */
  testPass?: Record<number, boolean>;
  hbin?: number;
  sbin?: number;
}


/**
 * Aggregate a per-test-parameter numeric value across a lot of wafers.
 *
 * @param diesByWafer  One `Die[]` per wafer — all wafers must share the same grid layout.
 * @param method       Aggregation function applied per (x,y) position across all wafers.
 * @param paramIndex   Which `die.testValues` key to aggregate — a test number such as
 *                     `1050`, not a positional index (default 0).
 * @returns One Die per unique (x,y) position with the aggregate stored at
 *          `testValues[0]` regardless of the input key. Dies that had no value on any
 *          wafer are included with `testValues: undefined` as a "no data" signal —
 *          they are not filtered out.
 *
 * @example Compute mean test value across a lot:
 * ```ts
 * const lotMean = aggregateValues(diesByWafer, 'mean');
 * const scene = buildView(wafer, lotMean, { plotMode: 'value' });
 * ```
 */
export function aggregateValues(
  diesByWafer: DieLike[][],
  method: AggregationMethod,
  paramIndex = 0,
): DieLike[] {
  if (!diesByWafer.length) return [];

  const valuesMap = new Map<number | string, number[]>();
  const dieTemplate = new Map<number | string, DieLike>();

  for (const waferDies of diesByWafer) {
    for (const die of waferDies) {
      const key = positionKey(die);
      const v = testValue(die, paramIndex);
      if (v !== undefined) {
        if (!valuesMap.has(key)) {
          valuesMap.set(key, []);
          dieTemplate.set(key, die);
        }
        valuesMap.get(key)!.push(v);
      } else if (!dieTemplate.has(key)) {
        dieTemplate.set(key, die);
      }
    }
  }

  const result: DieLike[] = [];
  for (const [key, template] of dieTemplate) {
    const vals = valuesMap.get(key);
    // testPass is always stripped: it is one wafer's verdicts, meaningless on
    // a lot-aggregated die.
    if (!vals?.length) {
      result.push(copyDie(template, { testValues: undefined, testPass: undefined }));
      continue;
    }

    let agg: number;
    if (method === 'mean') {
      agg = vals.reduce((a, b) => a + b, 0) / vals.length;
    } else if (method === 'median') {
      const sorted = [...vals].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      agg = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    } else if (method === 'stddev') {
      if (vals.length < 2) { result.push(copyDie(template, { testValues: { 0: 0 }, testPass: undefined })); continue; }
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      agg = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length - 1));
    } else if (method === 'min') {
      agg = minOf(vals);
    } else if (method === 'max') {
      agg = maxOf(vals);
    } else {
      agg = vals.length; // 'count'
    }

    result.push(copyDie(template, { testValues: { 0: agg }, testPass: undefined }));
  }

  return result;
}

/**
 * Aggregate multiple wafers by counting, per die position, how many wafers
 * had a specific bin value.
 *
 * Returns one Die per unique (x,y) position (using the first wafer's layout
 * as the spatial template) where:
 *   values[0]  = number of wafers that had targetBin at this position
 *   hbin/sbin  = targetBin (in the appropriate bin space)
 *
 * Use with plotMode: 'value' and valueRange: [0, diesByWafer.length] to get
 * a colour scale that runs from "never" to "always".
 *
 * @param diesByWafer  One Die[] per wafer, all sharing the same grid layout.
 * @param targetBin    The bin value to count.
 * @param binSpace     Which bin space to test — `'hard'` (default) or `'soft'`.
 */
export function aggregateBinCounts(
  diesByWafer: DieLike[][],
  targetBin: number,
  binSpace: 'hard' | 'soft' = 'hard',
): DieLike[] {
  if (!diesByWafer.length) return [];

  const countMap = new Map<number | string, number>();
  for (const waferDies of diesByWafer) {
    for (const die of waferDies) {
      const b = binSpace === 'soft' ? die.sbin : die.hbin;
      if (b === targetBin) {
        const key = positionKey(die);
        countMap.set(key, (countMap.get(key) ?? 0) + 1);
      }
    }
  }

  return (diesByWafer[0] ?? []).map((die) => copyDie(die, {
    testValues: { 0: countMap.get(positionKey(die)) ?? 0 },
    testPass: undefined,
    ...(binSpace === 'soft' ? { sbin: targetBin } : { hbin: targetBin }),
  }));
}

/**
 * Aggregate a lot by counting, per die position, the wafers on which the die fails: whatever its fail bin, judged by
 * that wafer's own pass bins (`diePassStatus`, the rule yield uses), so it is the stacked hard-bin counts of every fail
 * bin added together. A die with no verdict there (no bin, partial, edge-excluded or filtered out) is not counted, as it
 * is not counted in yield; a position with no verdict on any wafer has no value (no-data grey on the map).
 *
 * Returns one die per position (the first wafer that has it gives its layout) with the count at `testValues[0]`. Use
 * with `plotMode: 'stackedFails'` and `valueRange: [0, wafers.length]`.
 */
export function aggregateFailCounts(
  wafers: ReadonlyArray<{ dies: readonly Die[]; passBins: readonly number[] }>,
): Die[] {
  const fails = new Map<number | string, number>();
  const judged = new Set<number | string>();
  const template = new Map<number | string, Die>();
  for (const wafer of wafers) {
    const pass = new Set(wafer.passBins);
    for (const die of wafer.dies) {
      const key = positionKey(die);
      if (!template.has(key)) template.set(key, die);
      if (!isYieldEligibleDie(die)) continue;
      const verdict = diePassStatus(die, pass);
      if (verdict === undefined) continue;
      judged.add(key);
      if (!verdict) fails.set(key, (fails.get(key) ?? 0) + 1);
    }
  }
  // No bins: a die of the stack is every wafer's die, not the first wafer's, and has no bin of its own.
  // A position some wafer judged is a judged die of the stack: the exclusion flags of whichever wafer came first do not apply.
  return [...template].map(([key, die]) => ({
    ...copyDie(die, { testValues: judged.has(key) ? { 0: fails.get(key) ?? 0 } : undefined, testPass: undefined }),
    hbin: undefined, sbin: undefined,
    ...(judged.has(key) ? { partial: undefined, edgeExcluded: undefined, filteredOut: undefined } : {}),
  }) as Die);
}
