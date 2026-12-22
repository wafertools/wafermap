// Process capability (Cp/Cpk/Pp/Ppk) — generalized from tsmap's own
// charts/aggregate.ts, since this is standard statistics, not anything
// host-specific.
//
// Deliberate exception to the "prefer StatsSummary.stats.perTestStats over
// raw Die[]" dedup pattern used elsewhere in this package (boxplot.ts,
// binPareto.ts, summaryPanel.ts, etc.): this module needs the five-number
// summary (min/q1/median/q3/max) of every wafer's values *pooled together*
// into one combined population — quantiles of a pooled
// population cannot be reconstructed from each wafer's own quartiles
// (`perTestStats`/`perWaferTestStats`) without either raw values or an
// accuracy-losing approximation, and this library's correctness rules out
// silently approximating a displayed capability box. `mean`/`stdOverall`/
// `stdWithin`/`n` *could* in principle be derived exactly from per-wafer
// (count, mean, stddev) triples without touching raw dies again, but since
// this module already has to walk every die once for the quantiles, doing
// so here — using the same `isYieldEligibleDie` eligibility every other
// per-test computation in this package uses — costs nothing extra and keeps
// the whole five-number-summary-plus-indices computation in one consistent
// pass rather than splitting it across two disagreeing code paths.
//
// Cp/Cpk ("potential"/short-term capability) use the pooled *within-wafer*
// stddev (ANOVA-style pooling: Σ(n_i-1)s_i² / Σ(n_i-1)), treating each wafer
// as the natural short-term subgroup. Pp/Ppk ("performance"/long-term
// capability) use the plain overall stddev across every die. Cp/Cpk are null
// when fewer than one wafer contributes ≥2 values (no within-subgroup
// variance is computable); Pp/Ppk are null when the pooled data has zero
// variance (division by zero).
//
// A test with one limit gets Cpk and Ppk to that limit (`oneSided`), and no Cp or Pp: there is no window to
// set its spread against. A test with none gets no indices. Neither is dropped from the result — a
// dataset where most tests lack full limits would otherwise render an
// all-but-empty chart. Those rows (`hasSpec: false`) instead normalize their
// box onto their own observed [min, max] range. Tests with a Ppk come first, worst first; the rest follow in test
// number order: without limits there is no scale on which tests in different units compare.

import type { Die } from '../core/dies.js';
import { isYieldEligibleDie } from '../core/dies.js';
import { excludedCounts, testValuesReader } from '../core/dieTable.js';
import { type Chunked, drain } from '../core/utils.js';
import { isParametricTest, type TestDef } from '../renderer/buildWaferMap.js';
import { countOutOfSpecSides, hasSpecLimits } from '../renderer/spec.js';
import { testLabel, derivedFields } from '../renderer/testLabel.js';
import { type DescriptiveStats, describeValues } from './math.js';
import type { TestCapability } from './types.js';

export interface CapabilityDatum {
  testNumber: number;
  label: string;
  unit?: string;
  /** Computed from other tests rather than measured — see `TestCapability.derived`. */
  derived?: true;
  /** The expression a `derived` test was computed from, for display. */
  expression?: string;
  /**
   * Whether this test has both limits of a pair. When false, the five-number summary
   * below is normalized onto the test's own observed [min, max] instead of [lsl, usl], and the
   * indices are null, except `cpk`/`ppk` of a test with one limit (`oneSided`).
   */
  hasSpec: boolean;
  /** See `TestCapability.oneSided`. */
  oneSided?: 'low' | 'high';
  lsl?: number;
  usl?: number;
  /** Which limits `lsl`/`usl` are — see `TestCapability.limitBasis`. */
  limitBasis?: 'spec' | 'test';
  mean: number;
  /** Sample stddev, ddof=1, pooled across every die across all items. */
  stdOverall: number;
  /** Pooled within-wafer sample stddev. NaN if no item contributed ≥2 values. */
  stdWithin: number;
  n: number;
  /** Dies whose value for this test the value filter excluded (not in `n`), and the limit set they were outside of. */
  excluded?: { count: number; limitSet: 'validity' | 'spec' | 'test' };
  /** Cp/Cpk use `stdWithin`; null when stdWithin is NaN or 0, or with no limits (`cp`/`pp`: without both). */
  cp: number | null;
  cpk: number | null;
  /** Pp/Ppk use `stdOverall`; null when stdOverall is 0, or with no limits (`cp`/`pp`: without both). */
  pp: number | null;
  ppk: number | null;
  /**
   * Five-number summary of all values, normalized: `(v - lsl) / (usl - lsl)`
   * when `hasSpec`, otherwise `(v - dataMin) / (dataMax - dataMin)` (0.5 for
   * every value when the test has zero variance).
   */
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  /** With limits: the dies below `lsl` and above `usl`, the limits the box is placed between. */
  below?: number;
  above?: number;
}

export interface CapabilityItem {
  /** One item's dies — typically one wafer, the natural short-term subgroup for Cp/Cpk. */
  dies?: Die[];
}

/**
 * Roughly how many die-test values one step of the chunked die pass reads
 * before offering to yield. 250,000 measured at ~75 ms on a 2021 laptop in
 * Chrome, comfortably inside the ~500 ms a main thread may block without the
 * browser calling the page unresponsive, with room for a slower machine.
 */
const VALUES_PER_STEP = 250_000;

/**
 * Running moments for one test: overall, plus the pooled within-subgroup variance. The sums are of each value less
 * `origin`, a value near them, so that the squares of a small spread are not lost in the squares of a large level.
 */
interface CapabilityMoments {
  origin: number;
  n: number; sum: number; sumSq: number;
  withinNumerator: number; withinDenominator: number;
}

interface CapabilityDefs {
  defByTestNumber: Map<number, TestDef>;
  specByTest: Map<number, CapabilityLimits>;
  /** Tests with one limit only. */
  oneSidedByTest: Map<number, OneSidedLimit>;
}

/** The limits capability is judged against, and which kind they are. */
interface CapabilityLimits { lsl: number; usl: number; basis: 'spec' | 'test' }

/** The one limit of a test that has no pair of them: the spec limit when there is one, else the test limit. */
interface OneSidedLimit { side: 'low' | 'high'; limit: number; basis: 'spec' | 'test' }

function oneSidedLimit(def: TestDef): OneSidedLimit | undefined {
  for (const [lo, hi, basis] of [[def.specLow, def.specHigh, 'spec'], [def.limitLow, def.limitHigh, 'test']] as const) {
    // Two limits that are not a pair (low above high) are a mistake in the definition, not one limit.
    if (lo !== undefined && hi !== undefined) return undefined;
    if (lo !== undefined) return { side: 'low', limit: lo, basis };
    if (hi !== undefined) return { side: 'high', limit: hi, basis };
  }
  return undefined;
}

/** Spec limits when both are given, else the test limits when both are, else none. The plot builder's
 *  normalisation to limits uses the same rule, so a plot and the capability chart place a test alike. */
export function capabilityLimits(def: TestDef): CapabilityLimits | undefined {
  if (def.specLow !== undefined && def.specHigh !== undefined && def.specHigh > def.specLow) {
    return { lsl: def.specLow, usl: def.specHigh, basis: 'spec' };
  }
  if (def.limitLow !== undefined && def.limitHigh !== undefined && def.limitHigh > def.limitLow) {
    return { lsl: def.limitLow, usl: def.limitHigh, basis: 'test' };
  }
  return undefined;
}

/** Parametric defs by test number, and the full spec (both limits, usl > lsl) where one exists. */
function capabilityDefs(testDefs: TestDef[]): CapabilityDefs {
  const specByTest = new Map<number, CapabilityLimits>();
  const oneSidedByTest = new Map<number, OneSidedLimit>();
  const defByTestNumber = new Map<number, TestDef>();
  for (const def of testDefs) {
    const testNumber = def.testNumber;
    if (testNumber === undefined || !isParametricTest(def)) continue;
    defByTestNumber.set(testNumber, def);
    const limits = capabilityLimits(def);
    if (limits) { specByTest.set(testNumber, limits); continue; }
    const one = oneSidedLimit(def);
    if (one) oneSidedByTest.set(testNumber, one);
  }
  return { defByTestNumber, specByTest, oneSidedByTest };
}

/**
 * One pass over every die (not one pass over every die per test) — walking
 * each die's own recorded `testValues` keys is cheaper than test-outer/die-inner
 * nesting once a lot has many spec-limited tests. `values` collects every value
 * per test only when a caller needs quantiles (the chart); the analysis output
 * does not, and skipping the collection and sort is most of its cost.
 *
 * {@link Chunked} so a lot-sized pass can be driven a slice at a time — see
 * `accumulateMoments` below for the plain synchronous entry.
 */
function* accumulateMomentsSteps(
  items: CapabilityItem[],
  defByTestNumber: Map<number, TestDef>,
  values: Map<number, Float64Array> | null,
): Chunked<Map<number, CapabilityMoments>> {
  // Flat arrays indexed by test slot, not a Map entry per test: this pass runs
  // once per die per test, and per-entry lookups and allocations dominated it.
  const testNumbers = [...defByTestNumber.keys()];
  const T = testNumbers.length;
  const n = new Float64Array(T), sum = new Float64Array(T), sumSq = new Float64Array(T);
  const origin = new Float64Array(T);
  const withinNum = new Float64Array(T), withinDen = new Float64Array(T);
  const wn = new Float64Array(T), wsum = new Float64Array(T), wsumSq = new Float64Array(T);
  // One typed array per test, sized for every die: values land in place, with
  // no growing array per test and no copy afterwards. The same memory a list
  // of every value held; trimmed to each test's count at the end.
  let capacity = 0;
  if (values) for (const item of items) capacity += item.dies?.length ?? 0;
  const lists: Float64Array[] = values ? Array.from({ length: T }, () => new Float64Array(capacity)) : [];
  // Every test of a die in one read: for a die built by buildWaferMap that is
  // one indexed read per test from its table's columns.
  const read = testValuesReader(testNumbers);
  const row = new Float64Array(T);
  // Yield on a VALUE budget, not a die budget: this pass costs dies x tests, so
  // "every 20,000 dies" is a short step at 5 tests and a multi-second one at
  // 100. The floor keeps a very wide program making real progress per step.
  const diesPerStep = Math.max(500, Math.floor(VALUES_PER_STEP / Math.max(1, T)));
  let sinceYield = 0;

  for (const item of items) {
    wn.fill(0); wsum.fill(0); wsumSq.fill(0);
    for (const die of item.dies ?? []) {
      // Safe to pause here: every accumulator is already written, and the
      // within-wafer roll-up below only reads `wn`/`wsum`/`wsumSq`.
      if (++sinceYield >= diesPerStep) { sinceYield = 0; yield; }
      if (!isYieldEligibleDie(die)) continue;
      read(die, row);
      for (let slot = 0; slot < T; slot++) {
        const v = row[slot];
        if (!Number.isFinite(v)) continue;
        if (n[slot] === 0) origin[slot] = v;
        const u = v - origin[slot];
        n[slot]++; sum[slot] += u; sumSq[slot] += u * u;
        wn[slot]++; wsum[slot] += u; wsumSq[slot] += u * u;
        if (values) lists[slot][n[slot] - 1] = v;
      }
    }
    for (let slot = 0; slot < T; slot++) {
      const c = wn[slot];
      if (c < 2) continue;
      withinNum[slot] += Math.max(0, wsumSq[slot] - (wsum[slot] * wsum[slot]) / c);
      withinDen[slot] += c - 1;
    }
  }

  const accs = new Map<number, CapabilityMoments>();
  for (let slot = 0; slot < T; slot++) {
    if (n[slot] === 0) continue;
    const tn = testNumbers[slot];
    accs.set(tn, { origin: origin[slot], n: n[slot], sum: sum[slot], sumSq: sumSq[slot], withinNumerator: withinNum[slot], withinDenominator: withinDen[slot] });
    if (values) values.set(tn, lists[slot].subarray(0, n[slot]));
  }
  return accs;
}

/** {@link accumulateMomentsSteps}, run straight through. */
function accumulateMoments(
  items: CapabilityItem[],
  defByTestNumber: Map<number, TestDef>,
  values: Map<number, Float64Array> | null,
): Map<number, CapabilityMoments> {
  return drain(accumulateMomentsSteps(items, defByTestNumber, values));
}

/** The capability indices for one test from its moments — the one copy of the Cp/Cpk/Pp/Ppk formulas. */
function capabilityFromMoments(
  testNumber: number,
  def: TestDef,
  spec: CapabilityLimits | undefined,
  one: OneSidedLimit | undefined,
  m: CapabilityMoments,
): TestCapability {
  const { n, sum, sumSq, withinNumerator, withinDenominator } = m;
  const mean = m.origin + sum / n;
  const varOverall = n >= 2 ? Math.max(0, (sumSq - (sum * sum) / n) / (n - 1)) : 0;
  const stdOverall = Math.sqrt(varOverall);
  const stdWithin = withinDenominator > 0 ? Math.sqrt(withinNumerator / withinDenominator) : NaN;
  let cp: number | null = null, cpk: number | null = null, pp: number | null = null, ppk: number | null = null;
  if (spec) {
    const { lsl, usl } = spec;
    const span = usl - lsl;
    pp  = stdOverall > 0 ? span / (6 * stdOverall) : null;
    ppk = stdOverall > 0 ? Math.min((usl - mean) / (3 * stdOverall), (mean - lsl) / (3 * stdOverall)) : null;
    cp  = Number.isFinite(stdWithin) && stdWithin > 0 ? span / (6 * stdWithin) : null;
    cpk = Number.isFinite(stdWithin) && stdWithin > 0 ? Math.min((usl - mean) / (3 * stdWithin), (mean - lsl) / (3 * stdWithin)) : null;
  } else if (one) {
    const room = one.side === 'low' ? mean - one.limit : one.limit - mean;
    ppk = stdOverall > 0 ? room / (3 * stdOverall) : null;
    cpk = Number.isFinite(stdWithin) && stdWithin > 0 ? room / (3 * stdWithin) : null;
  }
  return {
    testNumber, label: testLabel(def, testNumber), unit: def.unit,
    ...derivedFields(def),
    hasSpec: spec !== undefined, lsl: spec?.lsl, usl: spec?.usl,
    ...(spec ? { limitBasis: spec.basis } : {}),
    ...(one ? { oneSided: one.side, limitBasis: one.basis, ...(one.side === 'low' ? { lsl: one.limit } : { usl: one.limit }) } : {}),
    mean, stdOverall, stdWithin, n, cp, cpk, pp, ppk,
  };
}

/**
 * Two-tier sort: spec'd tests (hasSpec) always rank ahead of unspec'd ones —
 * Ppk is a stronger, spec-relative signal than raw spread. Within the spec'd
 * tier, worst (lowest) Ppk first; null Ppk (zero variance — every value
 * identical) means "as good as it gets," so those sort last within the tier.
 * The unspec'd tier is in test number order: a spread in a test's own units does
 * not rank it against another's.
 */
function sortCapability<T extends { testNumber: number; hasSpec: boolean; oneSided?: 'low' | 'high'; ppk: number | null }>(rows: T[]): T[] {
  const limited = (r: T): boolean => r.hasSpec || r.oneSided !== undefined;
  return rows.sort((a, b) => {
    if (limited(a) !== limited(b)) return limited(a) ? -1 : 1;
    if (!limited(a)) return a.testNumber - b.testNumber;
    if (a.ppk === null && b.ppk === null) return 0;
    if (a.ppk === null) return 1;
    if (b.ppk === null) return -1;
    return a.ppk - b.ppk;
  });
}

/**
 * Process-capability data for every test in `testDefs` that has at least one
 * recorded value. Tests with both `limitLow` and `limitHigh` defined get the
 * full Cp/Cpk/Pp/Ppk treatment, normalized onto [0,1] via their spec (see
 * `CapabilityDatum.hasSpec`); tests with only one limit or none still appear
 * (`hasSpec: false`), normalized onto their own observed range instead, so a
 * lot where most tests lack full limits doesn't render as an empty chart.
 * Sorted spec'd-first (worst-Ppk-first within that tier), then unspec'd
 * (in test number order).
 */
export function buildCapabilityData(items: CapabilityItem[], testDefs: TestDef[]): CapabilityDatum[] {
  return drain(buildCapabilityDataSteps(items, testDefs));
}

/**
 * @internal {@link buildCapabilityData} as a {@link Chunked} computation, for a
 * caller rendering on the main thread — a lot-sized call walks every die of
 * every wafer once per test and then finds the quartiles of every test's values,
 * which is seconds of uninterruptible work at lot scale. Steps are one slice of
 * the die pass, or one test's quartiles. Same result, same order; the synchronous entry
 * above is this function drained.
 */
export function* buildCapabilityDataSteps(items: CapabilityItem[], testDefs: TestDef[]): Chunked<CapabilityDatum[]> {
  // Sliced, not handed out directly: the pooled result is memoised and shared
  // with the summary panel, so a caller that sorted or spliced the array it got
  // back would be editing the next caller's data.
  return (yield* pooledTestStatsSteps(items, testDefs)).capability.slice();
}

/** @internal Everything {@link pooledTestStatsSteps} derives from its one pass. */
export interface PooledTestStats {
  /**
   * Raw (NOT normalised) descriptive statistics per test number, over the
   * pooled eligible dies — the population every other figure here describes.
   * Only tests that are parametric, carry a `TestDef`, and have at least one
   * finite value appear.
   */
  stats: Map<number, DescriptiveStats>;
  /**
   * Per test, how many pooled values fell outside the test's own spec limits —
   * the spec-yield tally, counted off the values this pass already held.
   * Only tests carrying at least one limit appear. `fail` is
   * `countOutOfSpec` — the per-die `classifySpec` rule, counted.
   *
   * This is here rather than the sorted arrays themselves because the result is
   * memoised: a tally is a handful of numbers per test, whereas the values are
   * every die-test reading in the lot (~160 MB on a 200k x 100 lot, §5's
   * browser ceiling territory) and must not outlive the pass that built them.
   */
  specTally: Map<number, { n: number; fail: number; low: number; high: number }>;
  /** Capability indices plus the chart's normalised five-number summary,
   *  worst-Ppk first. */
  capability: CapabilityDatum[];
}

/**
 * The pooled population, in the only terms the cache can honestly key on: which
 * `Die[]` arrays and which `TestDef`s. Sound because a `Die` is frozen once
 * `buildWaferMap` returns it — every mutation (`attachData`, probe sequencing,
 * retest resolution, edge exclusion, which re-stamps rather than assigns) runs
 * at build time, and `edgeExclusion` is a `waferConfig` field with no runtime
 * toggle. So an array's identity determines its contents for its whole life.
 *
 * `testDefs` is matched by VALUE, not identity: the lot panel, the Insights
 * Overview and the capability chart each build their own array over the same
 * definitions, so identity would miss on every cross-surface hit — which is the
 * only hit worth having.
 */
const pooledCache = new Map<string, PooledTestStats>();
const POOLED_CACHE_ENTRIES = 4;

/** Stable ids for die arrays. A `WeakMap`, so a retained key string never
 *  retains a lot's dies — the cache can go stale but can never leak. */
const dieArrayIds = new WeakMap<readonly Die[], number>();
let nextDieArrayId = 1;

function pooledCacheKey(items: CapabilityItem[], testDefs: TestDef[]): string {
  const ids: number[] = [];
  for (const item of items) {
    const dies = item.dies;
    if (!dies) { ids.push(0); continue; }
    let id = dieArrayIds.get(dies);
    if (id === undefined) { id = nextDieArrayId++; dieArrayIds.set(dies, id); }
    ids.push(id);
  }
  // Every field the pass reads off a def, so a changed limit cannot hit a
  // cached tally computed against the old one — and only the defs it reads
  // (`capabilityDefs`' filter): the lot panel's list carries the functional
  // tests and the Insights Overview's does not, and keying on those would give
  // one population two entries, computed twice.
  const defs = testDefs.filter(d => d.testNumber !== undefined && isParametricTest(d)).map(d =>
    `${d.testNumber}${d.testType ?? 'P'}${d.limitLow ?? ''}${d.limitHigh ?? ''}${d.specLow ?? ''}${d.specHigh ?? ''}${d.name ?? ''}${d.unit ?? ''}`);
  return `${ids.join(',')}${defs.join('')}`;
}

/** @internal Test seam — `tests/pooledTestStatsCache.test.mjs`. */
export function clearPooledTestStatsCache(): void {
  pooledCache.clear();
  for (const run of pooledInFlight.values()) run.work.return(undefined as never);
  pooledInFlight.clear();
}

/**
 * @internal Per-test descriptive statistics AND capability indices for a pooled
 * population, from **one** walk of the dies.
 *
 * The summary panel used to scan the pooled dies three times over: once per
 * test for min/σ/quartiles, once per test again to count spec failures, and a
 * third time inside `buildCapabilityData` for the Ppk column beside them — all
 * reading the same values off the same dies and all of them O(dies × tests).
 * On a 50-wafer lot of 4,000 dies × 100 tests that was 40 s of a 41 s panel
 * render. One pass collects the values, one quartile selection per test serves
 * both the table and the chart, and the spec tally counts the same values.
 *
 * {@link Chunked}: one step per slice of the die pass, one per test thereafter.
 */
export function* pooledTestStatsSteps(
  items: CapabilityItem[],
  testDefs: TestDef[],
): Chunked<PooledTestStats> {
  const key = pooledCacheKey(items, testDefs);
  const hit = pooledCache.get(key);
  // Re-inserted so the eviction below is least-recently-USED, not oldest: the
  // lot panel and Insights read the same entry repeatedly across a session.
  if (hit) { pooledCache.delete(key); pooledCache.set(key, hit); return hit; }

  // Not finished yet: join the pass already under way for this population, if
  // any, rather than starting a second one. Every caller advances the SAME
  // pass, one step per yield of its own, so two callers running at once (the
  // lot panel and Insights, opened while the panel is still working) finish it
  // together instead of computing it twice side by side. A caller cancelled
  // part-way leaves it to the others; the last one to leave abandons it, so a
  // half-finished pass — every value in the lot — never outlives its callers.
  let run = pooledInFlight.get(key);
  if (!run) {
    run = { work: computePooledTestStats(items, testDefs, key), callers: 0 };
    pooledInFlight.set(key, run);
  }
  const shared = run;
  shared.callers++;
  try {
    for (;;) {
      if (shared.result) return shared.result;
      const step = shared.work.next();
      if (step.done) {
        shared.result = step.value;
        pooledInFlight.delete(key);
        return step.value;
      }
      yield;
    }
  } finally {
    shared.callers--;
    if (!shared.result && shared.callers === 0) {
      shared.work.return(undefined as never);
      if (pooledInFlight.get(key) === shared) pooledInFlight.delete(key);
    }
  }
}

/** A pooled pass under way, shared by every caller asking for its population. */
interface PooledRun {
  work: Chunked<PooledTestStats>;
  callers: number;
  result?: PooledTestStats;
}
const pooledInFlight = new Map<string, PooledRun>();

/** The pooled pass itself — {@link pooledTestStatsSteps} is how callers reach it. */
function* computePooledTestStats(
  items: CapabilityItem[],
  testDefs: TestDef[],
  key: string,
): Chunked<PooledTestStats> {
  const empty: PooledTestStats = { stats: new Map(), specTally: new Map(), capability: [] };
  const { defByTestNumber, specByTest, oneSidedByTest } = capabilityDefs(testDefs);
  if (defByTestNumber.size === 0) return empty;
  const values = new Map<number, Float64Array>();
  const accs = yield* accumulateMomentsSteps(items, defByTestNumber, values);

  const stats = new Map<number, DescriptiveStats>();
  const specTally = new Map<number, { n: number; fail: number; low: number; high: number }>();
  const out: CapabilityDatum[] = [];
  // Values the value filter excluded, over the same dies the pass above counted.
  const excluded = new Map<number, number>();
  let excludedSet: 'validity' | 'spec' | 'test' | undefined;
  for (const item of items) {
    const found = excludedCounts((item.dies ?? []).filter(d => isYieldEligibleDie(d)));
    if (!found) continue;
    excludedSet ??= found.by;
    for (const [tn, c] of found.counts) excluded.set(tn, (excluded.get(tn) ?? 0) + c);
  }
  for (const def of testDefs) {
    yield;
    const testNumber = def.testNumber;
    if (testNumber === undefined) continue;
    const acc = accs.get(testNumber);
    if (!acc || acc.n === 0 || !defByTestNumber.has(testNumber)) continue;
    // The pass collected each test's values into a `Float64Array`, which
    // `describeValues` reorders in place while finding the quartiles by
    // selection — this is the whole per-test step, and the longest task the
    // panel runs. Dropped from `values` as it is used, so each test's array
    // is freed as the steps go.
    const allValues = values.get(testNumber)!;
    values.delete(testNumber);
    // Every value here passed `Number.isFinite`, so there are no NaNs to order.
    // The spec tally reads the values before `describeValues` reorders them —
    // though order does not matter to a count.
    const tally = hasSpecLimits(def) ? countOutOfSpecSides(allValues, def) : undefined;
    if (tally) specTally.set(testNumber, { n: allValues.length, fail: tally.low + tally.high, low: tally.low, high: tally.high });
    const described = describeValues(allValues);
    stats.set(testNumber, described);

    const spec = specByTest.get(testNumber);
    const figures = capabilityFromMoments(testNumber, def, spec, oneSidedByTest.get(testNumber), acc);

    let norm: (v: number) => number;
    if (spec) {
      const span = spec.usl - spec.lsl;
      norm = (v: number) => (v - spec.lsl) / span;
    } else {
      const dataMin = described.min;
      const dataSpan = described.max - dataMin;
      norm = dataSpan > 0 ? (v: number) => (v - dataMin) / dataSpan : () => 0.5;
    }
    const lost = excluded.get(testNumber);
    // Out of the limits the plot draws, by the one rule every verdict follows (`classifySpec`): the test's own tally when
    // those are the test limits, else the same rule over the spec limits (which carry no inclusive flags).
    const one = oneSidedByTest.get(testNumber);
    const sides = !spec && !one ? undefined
      : (spec ?? one)!.basis === 'test' && tally ? tally
      : countOutOfSpecSides(allValues, spec ? { limitLow: spec.lsl, limitHigh: spec.usl } : { limitLow: figures.lsl, limitHigh: figures.usl });
    out.push({
      ...figures,
      ...(sides ? { below: sides.low, above: sides.high } : {}),
      ...(lost && excludedSet ? { excluded: { count: lost, limitSet: excludedSet } } : {}),
      min: norm(described.min),
      q1: norm(described.q1),
      median: norm(described.median),
      q3: norm(described.q3),
      max: norm(described.max),
    });
  }
  const result: PooledTestStats = { stats, specTally, capability: sortCapability(out) };
  // `values` — every reading in the lot — goes out of scope here. Only the
  // per-test derivations above are cached.
  pooledCache.set(key, result);
  if (pooledCache.size > POOLED_CACHE_ENTRIES) {
    pooledCache.delete(pooledCache.keys().next().value as string);
  }
  return result;
}

/**
 * @internal Capability indices without the chart's normalised quantiles — what
 * `stats.capability` carries. Same moments, formulas and order as
 * `buildCapabilityData`, without collecting and sorting every value.
 */
export function buildCapabilityFigures(items: CapabilityItem[], testDefs: TestDef[]): TestCapability[] {
  const { defByTestNumber, specByTest, oneSidedByTest } = capabilityDefs(testDefs);
  if (defByTestNumber.size === 0) return [];
  const accs = accumulateMoments(items, defByTestNumber, null);
  const out: TestCapability[] = [];
  for (const [testNumber, acc] of accs) {
    if (acc.n === 0) continue;
    out.push(capabilityFromMoments(testNumber, defByTestNumber.get(testNumber)!, specByTest.get(testNumber), oneSidedByTest.get(testNumber), acc));
  }
  return sortCapability(out);
}

/**
 * @internal Lot capability pooled exactly from each wafer's own capability
 * figures, without revisiting a die: a wafer's (n, mean, stdOverall) give its
 * sum and sum of squares, and — one wafer being one subgroup — its within-wafer
 * variance. So a lot analysis given `perWaferSummaries` stays cheap. Specs come
 * from the lot's merged `testDefs`, as they would for a direct computation.
 */
export function poolCapabilityFigures(perWafer: readonly TestCapability[][], testDefs: TestDef[]): TestCapability[] {
  const { defByTestNumber, specByTest, oneSidedByTest } = capabilityDefs(testDefs);
  const accs = new Map<number, CapabilityMoments>();
  for (const rows of perWafer) for (const r of rows) {
    if (!defByTestNumber.has(r.testNumber) || r.n === 0) continue;
    let acc = accs.get(r.testNumber);
    if (!acc) { acc = { origin: r.mean, n: 0, sum: 0, sumSq: 0, withinNumerator: 0, withinDenominator: 0 }; accs.set(r.testNumber, acc); }
    const variance = r.stdOverall * r.stdOverall;
    acc.n += r.n;
    const mean = r.mean - acc.origin;
    acc.sum += r.n * mean;
    acc.sumSq += (r.n - 1) * variance + r.n * mean * mean;
    if (r.n >= 2) {
      acc.withinNumerator += (r.n - 1) * variance;
      acc.withinDenominator += r.n - 1;
    }
  }
  const out: TestCapability[] = [];
  for (const [testNumber, acc] of accs) {
    out.push(capabilityFromMoments(testNumber, defByTestNumber.get(testNumber)!, specByTest.get(testNumber), oneSidedByTest.get(testNumber), acc));
  }
  return sortCapability(out);
}
