// Test shifts in each fail bin: how far each bin's failing dies read from the passing dies of the same wafer, test by
// test. It needs no limits, so it is what Insights' Overview shows under Tests when no test can be judged.
//
// A die is compared with its own wafer's passing dies, so a wafer-to-wafer or process-split offset does not count as a
// difference. The shift is the median of the bin's deviations from that median, in standard deviations of the passing
// dies (their interquartile range ÷ 1.35), so a few wild readings move neither figure.

import { diePassStatus, isYieldEligibleDie, type Die } from '../core/dies.js';
import { testValue } from '../core/dieTable.js';
import { drain, type Chunked } from '../core/utils.js';
import { binFieldOf, isParametricTest, type TestDef } from '../renderer/buildWaferMap.js';
import { binomialUpperTail, fiveNumberSummary, IQR_SIGMA, sampleVariance } from './math.js';
import { inFailBin, type TableDieRule, type WaferDies } from './overview.js';

// The thresholds were set on random lots (five value distributions, 3 and 100 tests, one wafer and several): a cell
// that is only chance is called clear in about 1% of lots, and a 1.5σ shift on 25 dies is called clear in most.
/** Fail dies with a value that a cell needs before it is shown. */
export const SHIFT_MIN_DIES = 10;
/** Passing dies with a value that a wafer needs before its fail dies are compared with them. */
export const SHIFT_MIN_PASSING = 10;
/** A clear shift is at least this many standard deviations: smaller ones follow from where on the wafer a bin falls. */
export const SHIFT_MIN_SIGMA = 1;
/** And its sign test, multiplied by the number of cells compared, is under this. */
export const SHIFT_ALPHA = 0.05;

export interface BinShiftCell {
  /** The bin's dies with a value for the test, on wafers with enough passing dies. */
  n: number;
  /** Median deviation from the passing dies' median, in their standard deviations: positive reads higher. */
  shift: number;
  /** Large enough, and on enough dies, to be more than chance. */
  clear: boolean;
}

export interface TestShiftsByBin {
  /** The bins compared: hard, or soft when the dies carry no hard bin. */
  field: 'hbin' | 'sbin';
  /** The largest fail bins with enough dies to compare, largest first, and each one's dies. */
  bins: Array<{ bin: number; dies: number }>;
  /** The tests that differ most, those with a clear shift first: a cell per bin, `null` where too few dies have a value. */
  rows: Array<{ def: TestDef; cells: Array<BinShiftCell | null> }>;
  /** Further tests compared, not listed. */
  more: number;
  /** The largest clear shift, when there is one. */
  lead?: { def: TestDef; bin: number; cell: BinShiftCell };
  /** Some wafer's fail dies are left out of a test: it has too few passing dies with a value. */
  leftOut: boolean;
}

/** One wafer's passing dies and its dies of each compared bin. */
interface Split { passing: Die[]; failing: Die[][] }

function splitWafers(wafers: readonly WaferDies[], field: 'hbin' | 'sbin', bins: readonly number[]): Split[] {
  const column = new Map(bins.map((b, k) => [b, k]));
  return wafers.map((w) => {
    const pass = new Set(w.passBins);
    const split: Split = { passing: [], failing: bins.map(() => []) };
    for (const d of w.dies) {
      if (inFailBin(d, pass, field)) { const k = column.get(d[field]!); if (k !== undefined) split.failing[k].push(d); }
      else if (isYieldEligibleDie(d) && diePassStatus(d, pass) === true) split.passing.push(d);
    }
    return split;
  });
}

/** The values of `testNumber` on `dies`, written into `out` from `at`; returns how many there were. */
function readValues(dies: readonly Die[], testNumber: number, out: Float64Array, at: number): number {
  let n = 0;
  for (const d of dies) {
    const v = testValue(d, testNumber);
    if (v !== undefined && Number.isFinite(v)) out[at + n++] = v;
  }
  return n;
}

/** The largest fail bins that have `SHIFT_MIN_DIES` dies or more, largest first. */
function largestFailBins(wafers: readonly WaferDies[], field: 'hbin' | 'sbin', limit: number): Array<{ bin: number; dies: number }> {
  const tally = new Map<number, number>();
  for (const w of wafers) {
    const pass = new Set(w.passBins);
    for (const d of w.dies) if (inFailBin(d, pass, field)) tally.set(d[field]!, (tally.get(d[field]!) ?? 0) + 1);
  }
  return [...tally].filter(([, dies]) => dies >= SHIFT_MIN_DIES).sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit).map(([bin, dies]) => ({ bin, dies }));
}

/**
 * The shifts of every parametric test in the largest fail bins, a step to set up and one a test. `null` when no fail bin has enough
 * dies, or no test has enough values to compare.
 */
export function* testShiftsByBinSteps(
  wafers: readonly WaferDies[], defs: readonly TestDef[], limits = { bins: 6, tests: 10 },
): Chunked<TestShiftsByBin | null> {
  const field = binFieldOf(wafers.map((w) => w.dies));
  const bins = largestFailBins(wafers, field, limits.bins);
  if (!bins.length) return null;
  yield;
  const splits = splitWafers(wafers, field, bins.map((b) => b.bin));
  const passingTotal = splits.reduce((n, s) => n + s.passing.length, 0);
  const passing = new Float64Array(passingTotal);
  const failing = bins.map((_b, k) => new Float64Array(splits.reduce((n, s) => n + s.failing[k].length, 0)));

  const compared: Array<{ def: TestDef; cells: Array<(BinShiftCell & { p: number }) | null> }> = [];
  let leftOut = false;
  for (const def of defs) {
    if (!isParametricTest(def)) continue;
    yield;
    let passN = 0;
    const failN = bins.map(() => 0);
    for (const s of splits) {
      const n = readValues(s.passing, def.testNumber, passing, passN);
      if (n < SHIFT_MIN_PASSING) {
        // Only a wafer that loses fail dies by it is worth a note.
        leftOut ||= s.failing.some((dies) => dies.some((d) => testValue(d, def.testNumber) !== undefined));
        continue;
      }
      // This wafer's own deviations: from its passing dies' median. (Finding it reorders the values, which is of no matter.)
      const own = passing.subarray(passN, passN + n);
      const { median } = fiveNumberSummary(own);
      for (let i = 0; i < own.length; i++) own[i] -= median;
      passN += n;
      s.failing.forEach((dies, k) => {
        const m = readValues(dies, def.testNumber, failing[k], failN[k]);
        for (let i = failN[k]; i < failN[k] + m; i++) failing[k][i] -= median;
        failN[k] += m;
      });
    }
    if (failN.every((n) => n < SHIFT_MIN_DIES)) continue;
    const pooled = passing.subarray(0, passN);
    // The standard deviation where the interquartile range is nothing (a value read in coarse steps).
    const spread = Math.sqrt(sampleVariance(pooled));
    const { q1, q3 } = fiveNumberSummary(pooled);
    const sigma = (q3 - q1) / IQR_SIGMA || spread;
    if (!(sigma > 0)) continue;
    const cells = failN.map((n, k) => {
      if (n < SHIFT_MIN_DIES) return null;
      const own = failing[k].subarray(0, n);
      let above = 0, below = 0;
      for (const v of own) { if (v > 0) above++; else if (v < 0) below++; }
      const p = above + below ? Math.min(1, 2 * binomialUpperTail(Math.max(above, below), above + below, 0.5)) : 1;
      return { n, shift: fiveNumberSummary(own).median / sigma, clear: false, p };
    });
    compared.push({ def, cells });
  }
  if (!compared.length) return null;

  const family = compared.reduce((n, r) => n + r.cells.filter(Boolean).length, 0);
  const rows = compared.map((r) => {
    const cells = r.cells.map((c): BinShiftCell | null => c && { n: c.n, shift: c.shift, clear: Math.abs(c.shift) >= SHIFT_MIN_SIGMA && c.p * family < SHIFT_ALPHA });
    const largest = (only: (c: BinShiftCell) => boolean): number => cells.reduce((m, c) => (c && only(c) ? Math.max(m, Math.abs(c.shift)) : m), -1);
    return { def: r.def, cells, clearest: largest((c) => c.clear), largest: largest(() => true) };
  }).sort((a, b) => b.clearest - a.clearest || b.largest - a.largest || a.def.testNumber - b.def.testNumber);

  let lead: TestShiftsByBin['lead'];
  const first = rows[0];
  if (first.clearest >= 0) {
    const k = first.cells.findIndex((c) => c?.clear && Math.abs(c.shift) === first.clearest);
    lead = { def: first.def, bin: bins[k].bin, cell: first.cells[k]! };
  }
  return {
    field, bins, leftOut, ...(lead ? { lead } : {}),
    rows: rows.slice(0, limits.tests).map(({ def, cells }) => ({ def, cells })),
    more: Math.max(0, rows.length - limits.tests),
  };
}

/** {@link testShiftsByBinSteps} run to the end. */
export function testShiftsByBin(wafers: readonly WaferDies[], defs: readonly TestDef[], limits?: { bins: number; tests: number }): TestShiftsByBin | null {
  return drain(testShiftsByBinSteps(wafers, defs, limits));
}

/** The dies one cell counts: the bin's dies with a value for the test, on the wafers whose passing dies it was compared with. */
export function binShiftRule(wafers: readonly WaferDies[], field: 'hbin' | 'sbin', testNumber: number, bin: number): TableDieRule {
  const counted = new Set<Die>();
  for (const s of splitWafers(wafers, field, [bin])) {
    const has = (d: Die): boolean => Number.isFinite(testValue(d, testNumber));
    if (s.passing.filter(has).length < SHIFT_MIN_PASSING) continue;
    for (const d of s.failing[0]) if (has(d)) counted.add(d);
  }
  return (d) => counted.has(d);
}
