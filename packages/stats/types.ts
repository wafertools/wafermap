import type { PatternClassification } from './patternClassification.js';
import type { WaferMapInput, WaferMapResult, WaferWarning } from '../renderer/buildWaferMap.js';

export type { WaferWarning };

export type StatsSeverity = 'info' | 'notable' | 'unusual';
export type StatsLevel = 'wafer' | 'lot' | 'inter-wafer';
export type StatsVariableKind = 'yield' | 'hardBin' | 'softBin' | 'test' | 'functionalTest' | 'spatialPattern';
export type StatsComparisonFamily =
  | 'ring'
  | 'quadrant'
  | 'reticle-position'
  | 'test-site'
  | 'wafer'
  | 'sector'
  | 'cluster'
  | 'edge-arc'
  | 'spatial-pattern';

export interface HighlightRegionTarget {
  kind: 'region';
  regionFamily: 'ring' | 'quadrant' | 'reticle-position' | 'test-site' | 'sector';
  /**
   * Provenance only — the region keys this finding covers, e.g. `["ring:1", "ring:2"]`
   * (a merged band lists several). Not used for rendering: the built-in highlight draws
   * per-die rectangles from {@link dieKeys}. Exposed so callers can group or filter findings
   * by region without re-parsing the label, and read by the adjacent-finding merge pass.
   * Same field name and meaning as {@link HighlightBinTarget.regionKeys}.
   */
  regionKeys: string[];
  /** The dies to highlight — what the renderer actually draws. */
  dieKeys?: string[];
}

export interface HighlightBinTarget {
  kind: 'bin';
  bin: number;
  /** Provenance only — see {@link HighlightRegionTarget.regionKeys}. The renderer draws from {@link dieKeys}. */
  regionKeys?: string[];
  /** The dies to highlight — what the renderer actually draws. */
  dieKeys?: string[];
}

export interface HighlightWaferTarget {
  kind: 'wafer';
  waferIndices: number[];
  /**
   * For a lot finding about a region, that region's dies on each counted wafer,
   * keyed by wafer index — what to highlight on each wafer's map.
   */
  dieKeysByWafer?: Record<number, string[]>;
}

export interface HighlightDieTarget {
  kind: 'dies';
  dieKeys: string[];
}

export type HighlightTarget =
  | HighlightRegionTarget
  | HighlightBinTarget
  | HighlightWaferTarget
  | HighlightDieTarget;

/**
 * One statistically significant, practically meaningful difference the analysis
 * found — the unit a host renders in its own findings UI.
 *
 * A finding is only emitted when it clears BOTH a significance gate and an
 * effect-size gate; see docs/api/stats.md §7.3.2 for the exact thresholds and why a
 * given pattern did or did not produce one. Everything here is already resolved
 * for display: `summary` is a written sentence, `variable.label` and
 * `comparison.left`/`right` are prose, and the numbers under `effect`/`stats`
 * are the evidence behind them.
 */
export interface StatsFinding {
  /**
   * Stable identity for this finding within its summary, e.g. `"ring:4:hbin:2"`
   * or `"cluster:-6,11"`. Use it as a list key and to correlate a click back to
   * the finding; do not parse it — the composition is not part of the contract.
   * `relatedIds`/`absorbedIds` reference other findings by this value.
   */
  id: string;
  /** Whether this describes one wafer or a whole lot. */
  level: StatsLevel;
  /**
   * How much this should draw the eye: `'unusual'` (strongest), `'notable'`, or
   * `'info'`. Derived from p-value AND effect size together, so it ranks
   * findings against each other — it is not a second threshold, and an `'info'`
   * finding has already passed both gates.
   */
  severity: StatsSeverity;
  /** What was measured. */
  variable: {
    /** Which quantity: yield, a hard/soft bin rate, a test value, a functional pass rate. */
    kind: StatsVariableKind;
    /** For `kind: 'test'`, the test number — matches `TestDef.testNumber` and the `testValues` key. */
    index?: number;
    /** For bin kinds, the bin number this finding is about. */
    bin?: number;
    /**
     * For `kind: 'test'`, which statistic of the test was compared: `'mean'`
     * (its values, in the test's unit) or `'limitFailRate'` (the share of dies
     * outside its limits, a proportion like a bin rate). The two read alike
     * otherwise — same `index`, same `label` — so a host showing `effect` reads
     * this to know whether `absoluteDelta` is in `unit` or is a fraction.
     */
    measure?: 'mean' | 'limitFailRate';
    /**
     * Display name, already resolved through any supplied bin/test definitions.
     * For a derived test (`derived`) it starts with `"† "`, as does the test's name
     * inside `summary` — marked at the source, so no reader of a finding can
     * present a derived value as a measured one. A surface showing either
     * string should show the key ("† Derived, not measured") with it.
     */
    label: string;
    /** Unit of `effect.absoluteDelta`, when the variable has one (never for a `'limitFailRate'`, which is a fraction). */
    unit?: string;
    /**
     * True when the finding is about a test computed from other tests rather
     * than measured (`TestDef.derived`). The structured form of the `†` in
     * `label`, for a host that wants to mark it its own way.
     */
    derived?: true;
    /** The expression a `derived` test was computed from, for display. */
    expression?: string;
  };
  /** Which two populations were compared. */
  comparison: {
    /** The region scheme this finding came from — ring, quadrant, sector, cluster, and so on. */
    family: StatsComparisonFamily;
    /** The subject population, as prose: `"Ring 4 (edge)"`, `"Rings 3–4"`. */
    left: string;
    /** What it was measured against, as prose: `"the rest of the map"`. */
    right: string;
  };
  /** How big the difference is. Which fields are populated depends on `variable.kind`. */
  effect: {
    /** Which way `left` differs from `right`. */
    direction: 'higher' | 'lower' | 'different';
    /**
     * Difference in the measured quantity. For proportions (yield, bin rates,
     * functional pass rates, a test's `'limitFailRate'`) this is a FRACTION, not
     * a percentage: 0.20 is 20 percentage points. For a test's `'mean'` it is in
     * the test's `unit`.
     */
    absoluteDelta?: number;
    /**
     * `absoluteDelta` as a multiple of the background — a RATIO, not a
     * percentage. **1.0 means a doubling**, not "1%" and not "100% of
     * background left unchanged". For a proportion, relative to the background
     * rate (undefined when that rate is 0); for a test's `'mean'`, relative to
     * the background mean's magnitude. This is the field most often misread;
     * the gate it feeds is documented in §7.3.2.
     */
    relativeDelta?: number;
    /**
     * Standardised effect size. For test-value findings this is Cohen's d
     * (pooled SD); for proportion findings it mirrors `absoluteDelta`.
     */
    effectSize?: number;
  };
  /** The test behind the finding, for callers who want to show or audit it. */
  stats: {
    /** Which test was applied, e.g. `"welch"`, `"two-proportion-z"`. */
    method: string;
    /** Raw p-value, before multiple-comparison correction. */
    pValue?: number;
    /**
     * p-value after per-family Benjamini–Hochberg correction. **This is the one
     * the significance gate uses**, and the one to show — the raw `pValue` will
     * look more significant than the finding actually is.
     */
    adjustedPValue?: number;
    /** Dies in the subject population (`comparison.left`). */
    sampleSizeLeft: number;
    /** Dies it was compared against (`comparison.right`). */
    sampleSizeRight: number;
  };
  /**
   * The finding as a written sentence, ready to display — e.g. "Mean test_000 is
   * 4.5% higher than the rest of the map". Prefer this over composing your own
   * from the fields above: it already handles units, direction, merged regions
   * and the singular/plural cases.
   */
  summary: string;
  /**
   * On a wafer's spatial-pattern finding, how big and what shape the pattern is, as prose
   * ("a line 26 dies long and about 1 wide", "40% of edge dies failing"); absent on every other finding.
   * Read it instead of picking the description out of `summary`.
   */
  detail?: string;
  /**
   * What to highlight on the map when the reader selects this finding. Always
   * carries `dieKeys` in `getDieKey` format (`"x,y"`) — match on those rather
   * than re-deriving positions from the region label.
   */
  highlight: HighlightTarget;
  /**
   * IDs of other findings that describe the same signal, which reading surfaces
   * show under this one: on a spatial pattern, the ring, quadrant, sector, arc
   * and cluster findings it explains; on a cluster of one hard bin, the rises in
   * that bin in a ring, quadrant or sector that the cluster makes up. Note these
   * do NOT all resolve to entries in `findings`: when a run of per-region
   * findings is merged into one (e.g. `Rings 3–4`), this is the audit trail of
   * the constituents it REPLACED, and those no longer exist.
   */
  relatedIds?: string[];
  /**
   * IDs of findings that state exactly the same fact as this one and are
   * therefore hidden from reading surfaces (the Summary panel, the findings
   * report) in favour of it.
   *
   * Distinct from `relatedIds` deliberately: everything named here IS still
   * present in `findings` and can be read programmatically — nothing is
   * discarded, it is only de-duplicated for display. Two cases are collapsed:
   * a soft-bin finding whose hard-bin twin covers provably the same dies, and
   * the single pass bin's row against the yield row that restates it.
   */
  absorbedIds?: string[];
}

/**
 * What became of the test-value analysis (`enableTestValueAnalysis`) and how big
 * it is: the dies × parametric tests it covers. A surface that shows findings
 * reads this to say when the test-value findings are missing and what running
 * them would cost.
 */
export interface TestValueAnalysisStatus {
  /**
   * `'done'`: it ran. `'skipped'`: `'auto'` and over the budget — limit-failure
   * findings still ran. `'off'`: the host passed `false`.
   */
  state: 'done' | 'skipped' | 'off';
  /** Parametric tests it covers (the most on any wafer, for a lot). */
  tests: number;
  /** Dies with test values (summed over the wafers, for a lot). */
  dies: number;
  /** Test values it reads: dies × tests, summed over the wafers for a lot. */
  values: number;
  /** Expected time in the slower browser engine (WebKit), in ms. An estimate, for the offer's "about 2 s". */
  estimateMs: number;
}

export interface StatsSummary {
  /** Discriminant — always `'wafer'`. Narrow on this to tell a wafer summary from a {@link LotStatsSummary}. */
  level: 'wafer';
  /**
   * True when at least one finding is `'unusual'` or `'notable'` — i.e. something
   * worth a reader's attention, as opposed to `'info'` findings which passed the
   * gates but rank low. Use it to decide whether to draw attention to the panel;
   * an empty `findings` array is not the same as nothing to report.
   */
  hasNotableFindings: boolean;
  /**
   * Every finding, most significant first. May include entries hidden from
   * reading surfaces via another finding's `absorbedIds` — filter with
   * `filterFindings` if you want what the built-in panel shows.
   */
  findings: StatsFinding[];
  /** Free-form identity fields from waferConfig.metadata (lot, wafer ID, test date, etc.). */
  wafer?: Record<string, unknown>;
  /**
   * The options this summary was analysed with, as passed (`perWaferSummaries`
   * aside). The renderers re-run the analysis with them when the reader asks for
   * the skipped test-value analysis, so the re-run matches the host's choices.
   */
  analysisOptions?: AnalyzeWaferMapOptions;
  /** Engine-computed analysis stats for this wafer. */
  stats: {
    totalDies: number;
    analyzedDies: number;
    excludedDies: number;
    /** `(passDies / totalDies) × 100` in [0, 100], or `null` when no bin data is present. */
    yieldPercent: number | null;
    /** The passing dies behind `yieldPercent` (`WaferMapResult.yield.passDies`), so a lot's yield sums dies. */
    yieldPassDies: number;
    /** The tested dies behind `yieldPercent`: yield-eligible dies with a bin (`WaferMapResult.yield.totalDies`). */
    yieldTestedDies: number;
    testsConsidered: number[];
    hardBinsConsidered: number[];
    softBinsConsidered: number[];
    /**
     * Die counts per hard/soft bin, keyed by bin code, over the same
     * yield-eligible population `YieldSummary` and the Insights bin pareto use
     * (`isYieldEligibleDie` — excludes `partial`/`edgeExcluded` dies).
     * Unlike `hardBinsConsidered`/`softBinsConsidered` (which list every bin
     * code that appears anywhere, eligible or not), these are the actual
     * counts a bin-breakdown display should show. Consumed by
     * the Insights bin pareto and the summary panel's bin
     * section when supplied, instead of each independently re-walking dies.
     * Absent on a value stack (any `lotStack` method but `'mode'`), whose dies
     * carry one wafer's bins rather than the stack's.
     */
    hardBinCounts?: Record<number, number>;
    softBinCounts?: Record<number, number>;
    /**
     * Whether the test-value analysis ran, and its size — see
     * {@link TestValueAnalysisStatus}. Absent when the wafer has no parametric
     * test values.
     */
    testValueAnalysis?: TestValueAnalysisStatus;
    /**
     * Structured advisories raised during analysis — the same `WaferWarning`
     * shape used by `WaferMapResult.warnings`, so a host has one warning
     * vocabulary to handle rather than two. Branch on `warning.code`.
     *
     * Raised today: `'analysis-option-corrected'`. A skipped test-value analysis
     * is not a warning: it is recorded in `testValueAnalysis`, and the renderers
     * offer to run it (`'test-count-capped'` is no longer raised).
     *
     * `renderWaferMap`/`renderWaferGallery` surface these automatically in the
     * toolbar's warning indicator; a host does not have to render them itself.
     */
    warnings?: WaferWarning[];
    /** True when this summary was produced from lot-aggregated data (lotStack). */
    isLotStack?: boolean;
    /** Aggregation method used to produce the lot-stack (e.g. 'mean', 'countBin'). Present only when isLotStack is true. */
    aggregationMethod?: string;
    /** Number of wafers in the lot stack. Present only when isLotStack is true. */
    lotSize?: number;
    /**
     * Per-test yield against the test limits, for each test that has at least one limit defined.
     * Only populated when testDefs with limitLow/limitHigh are provided.
     */
    testSpecYield?: Array<{
      testNumber:   number;
      label:        string;
      passDies:     number;
      failLowDies:  number;
      failHighDies: number;
      totalDies:    number;
      /** `(passDies / totalDies) × 100` in [0, 100], or `null` when no dies had this test. */
      yieldPercent: number | null;
    }>;
    /**
     * The dies each test fails, by test number: outside its limits for a parametric test (the dies
     * `testSpecYield` counts in `failLowDies + failHighDies`), failing for a functional test
     * (`functionalYield`'s `failDies`). `dieKeys` are `getDieKey` strings; `lostDies` is how many of
     * them also fail the wafer's yield (not in a pass bin, or with no bin to judge by), so a test's
     * failures on dies binned as passing are told apart from the yield it costs. On a value stack,
     * which has no yield, every failing die counts. Only tests with a failing die are present.
     */
    testFailures?: Record<number, { dieKeys: string[]; lostDies: number }>;
    /**
     * Per-test pass rate for each functional (`testType: 'F'`) test — "functional
     * yield" in fab terms. Verdicts are read via `getTestPassStatus` (recorded
     * `testPass` first, then the legacy 0/1 `testValues` fallback). The
     * denominator is dies with a recorded verdict for the test — partial and
     * edge-excluded dies are excluded, dies never tested are not counted as fails.
     * Only populated when functional testDefs are provided.
     */
    functionalYield?: Array<{
      testNumber:      number;
      label:           string;
      /** Computed from other tests rather than measured; `label` then starts with `"† "`. See `TestDef.derived`. */
      derived?:        true;
      /** The expression a `derived` test was computed from, for display. */
      expression?:     string;
      passDies:        number;
      failDies:        number;
      /** Dies with a recorded pass/fail verdict for this test. */
      totalDies:       number;
      /** `(passDies / totalDies) × 100` in [0, 100], or `null` when no dies had a verdict. */
      passRatePercent: number | null;
    }>;
    /**
     * Descriptive statistics for each test's values across all eligible dies.
     * Only populated when `computePerTestStats` or `enableTestValueAnalysis` is
     * true and the test count is within the cap.
     */
    perTestStats?: Array<{
      testNumber: number;
      label:      string;
      count:      number;
      min:        number;
      max:        number;
      mean:       number;
      stddev:     number;
      median:     number;
      q1:         number;
      q3:         number;
    }>;
    /**
     * Cp/Cpk/Pp/Ppk for each parametric test with values, worst first: tests with
     * limits by Ppk, then tests without in test number order. Populated under the
     * same conditions as `perTestStats` and over the same tests.
     */
    capability?: TestCapability[];
    /**
     * Per-test pass rate by the tester's recorded verdict, for parametric tests
     * with recorded verdicts — the counterpart of `testSpecYield` (test limits)
     * and `functionalYield` (functional tests). Worst first.
     */
    testFlagYield?: TestVerdictYield[];
    /**
     * Dies whose spec-limit judgement and recorded tester verdict disagree, across
     * every parametric test that has both. Absent when no test has both sources;
     * `0` means both are present and agree everywhere. Not an error — guard bands
     * make disagreement expected — but worth a look.
     */
    specVerdictDisagreementDies?: number;
    /** Yield by ring and by quadrant (positioned dies only). */
    regionYield?: RegionYieldFigures;
    /**
     * The spatial pattern classifier's result for this wafer — its label, confidence
     * and the geometry features it measured (failure density overall and at the edge,
     * the failing cluster's radial position, eccentricity, linearity, …). Present for
     * every wafer the classifier could measure, including `'random'` and `'none'`,
     * which raise no finding — so the features can train or feed a model of your own,
     * negatives included. Absent when the map has no bin data, or too few failing dies
     * to have a shape (fewer than 5, or 0.3% of the wafer).
     */
    spatialPattern?: PatternClassification;
  };
}

/**
 * Process capability for one parametric test.
 *
 * Cp/Cpk use `stdWithin` — the pooled within-wafer sample stddev, each wafer
 * being the short-term subgroup — and Pp/Ppk use `stdOverall`. For a single
 * wafer there is one subgroup, so `stdWithin` equals `stdOverall` and Cp equals
 * Pp. Partial and edge-excluded dies are excluded, as for yield.
 */
export interface TestCapability {
  testNumber: number;
  label:      string;
  unit?:      string;
  /**
   * True when this test was computed from other tests rather than measured
   * (`TestDef.derived`). Carried onto the row so the panel can mark it: a Cpk
   * printed against a derived quantity is a valid figure, but a reader who
   * takes it for a measured one draws the wrong conclusion about the process.
   */
  derived?:   true;
  /** The expression a `derived` test was computed from, for display. */
  expression?: string;
  /**
   * Limits to judge capability against exist: both spec limits (`specLow`/
   * `specHigh`), or failing that both test limits (`limitLow`/`limitHigh`). When
   * false, every index is null and `lsl`/`usl` are absent, except on a test with one limit (`oneSided`).
   */
  hasSpec:    boolean;
  /**
   * Set on a test with no pair of limits but one limit of its own, to say which: `cpk` and `ppk` are then the distance
   * from the mean to that limit (in `lsl` or `usl`) over 3σ, and `cp` and `pp` are null. `hasSpec` is false.
   */
  oneSided?:  'low' | 'high';
  lsl?:       number;
  usl?:       number;
  /** `'spec'` when `lsl`/`usl` are the spec limits, `'test'` when they are the test limits. */
  limitBasis?: 'spec' | 'test';
  mean:       number;
  /** Sample stddev (ddof = 1) over every value. */
  stdOverall: number;
  /** Pooled within-wafer sample stddev. NaN when no wafer contributed two or more values. */
  stdWithin:  number;
  /** Values counted. */
  n:          number;
  /** Null with no limits (`cp`: without both) or when `stdWithin` is NaN or 0. */
  cp:  number | null;
  cpk: number | null;
  /** Null with no limits (`pp`: without both) or when `stdOverall` is 0. */
  pp:  number | null;
  ppk: number | null;
}

/**
 * Pass rate for one test, judged by the tester's own recorded verdict
 * (`die.testPass`, STDF PTR `TEST_FLG`) — which exists whether or not spec
 * limits do, and can legitimately disagree with a spec-limit judgement (guard
 * bands, dynamic or per-site limits). Read through `getTestPassStatus`; dies
 * with no recorded verdict are not counted as fails.
 */
export interface TestVerdictYield {
  testNumber:      number;
  label:           string;
  passDies:        number;
  failDies:        number;
  /** Dies with a recorded verdict for this test. */
  totalDies:       number;
  /** `(passDies / totalDies) × 100`, or `null` when no die had a verdict. */
  passRatePercent: number | null;
}

/** Yield of one wafer region, each die judged by its own wafer's pass bins. */
export interface RegionYield {
  /** Stable identity, e.g. `"ring:2"` or `"quadrant:NE"`. Use it as a key; do not parse it. */
  key:          string;
  /** Display name, e.g. `"Ring 4 (edge)"` or `"NE"`. */
  label:        string;
  /** `(pass / n) × 100`, in [0, 100]. */
  yieldPercent: number;
  /** Yield-eligible dies with a bin in this region. */
  n:            number;
  /** Of those, the dies that pass — so regions can be pooled exactly. */
  passDies:     number;
}

/**
 * Yield by ring and by quadrant — the Summary panel's region yield. Regions with
 * no eligible dies are omitted. `ring` is absent from a lot summary whose wafers
 * were built with different ring counts, which have no common rings to pool.
 */
export interface RegionYieldFigures {
  ring?:    RegionYield[];
  quadrant: RegionYield[];
}

/** A yield over several wafers: their passing and tested dies summed. */
export interface LotYield {
  passDies: number;
  testedDies: number;
  /** `passDies / testedDies × 100`. */
  yieldPercent: number;
}

export interface LotStatsSummary {
  /** Discriminant — always `'lot'`. Narrow on this to tell a lot summary from a {@link StatsSummary}. */
  level: 'lot';
  /**
   * True when at least one finding is `'unusual'` or `'notable'` — i.e. something
   * worth a reader's attention, as opposed to `'info'` findings which passed the
   * gates but rank low. Use it to decide whether to draw attention to the panel;
   * an empty `findings` array is not the same as nothing to report.
   */
  hasNotableFindings: boolean;
  /**
   * Every finding, most significant first. May include entries hidden from
   * reading surfaces via another finding's `absorbedIds` — filter with
   * `filterFindings` if you want what the built-in panel shows.
   */
  findings: StatsFinding[];
  /**
   * Free-form lot-level identity fields (lot ID, product, etc. — wafer-specific
   * keys excluded). Only includes a key when every wafer that has identity data
   * agrees on its value — see `mixedIdentityFields` for keys that disagree.
   */
  lot?: Record<string, unknown>;
  /**
   * Identity keys (lot, product, testProgram, temperature, etc.) where the
   * pooled wafers do NOT all agree — e.g. `items` mixed more than one
   * lot/product/program into one `analyzeWaferLot` call. Omitted from `lot`
   * rather than silently reporting the first wafer's value. Present only when
   * at least one such key exists; check this before treating `lot` as
   * describing the whole batch.
   */
  mixedIdentityFields?: string[];
  /** The options this lot was analysed with, as passed (`perWaferSummaries` aside). See `StatsSummary.analysisOptions`. */
  analysisOptions?: AnalyzeWaferMapOptions;
  /** Engine-computed analysis stats for this lot. */
  stats: {
    waferCount: number;
    /**
     * The lot's yield: passing dies over tested dies, summed over the wafers, each wafer judged by its own pass bins.
     * THE lot yield every built-in surface shows. Absent when no wafer has a yield.
     */
    yield?: LotYield;
    /** The lot's test-value analysis: one decision for every wafer, sizes summed over them. */
    testValueAnalysis?: TestValueAnalysisStatus;
    /**
     * Cp/Cpk/Pp/Ppk over the whole lot, each wafer as a subgroup — so `stdWithin`
     * is the pooled within-wafer stddev and Cp and Pp genuinely differ. Present
     * when per-test statistics were computed (`computePerTestStats` or
     * `enableTestValueAnalysis`). Worst first.
     */
    capability?: TestCapability[];
    /** `testSpecYield` pooled over the lot: counts summed per test. Absent unless every wafer has it. */
    testSpecYield?: NonNullable<StatsSummary['stats']['testSpecYield']>;
    /** `functionalYield` pooled over the lot: counts summed per test. Absent unless every wafer has it. */
    functionalYield?: NonNullable<StatsSummary['stats']['functionalYield']>;
    /** `testFlagYield` pooled over the lot: counts summed per test. Absent unless every wafer has it. */
    testFlagYield?: TestVerdictYield[];
    /** `specVerdictDisagreementDies` summed over the lot. Absent unless every wafer has it. */
    specVerdictDisagreementDies?: number;
    /** Ring and quadrant yield pooled over the lot: counts summed per region, each wafer judged by its own pass bins. Absent unless every wafer has it; `ring` also absent when ring counts differ. */
    regionYield?: RegionYieldFigures;
  };
  /** Per-wafer yield as a flat series, ordered by waferIndex. `yieldPercent` is in [0, 100]; null when a wafer had no bin data. */
  lotYieldSeries: Array<{ waferIndex: number; yieldPercent: number | null }>;
  /**
   * Each wafer's own analysis, in input order. `waferIndex` is the position in
   * the array passed to `analyzeWaferLot`, so it indexes the caller's own list.
   * These are full summaries — a lot finding and its per-wafer counterparts can
   * both be present and describe the same signal at different levels.
   */
  perWafer: Array<{
    waferIndex: number;
    summary: StatsSummary;
  }>;
  /**
   * Per-wafer × per-test descriptive statistics, for box-plot rendering.
   * Only populated when `computePerTestStats` or `enableTestValueAnalysis` is
   * true and at least one wafer has test data. Prefer `computePerTestStats` for
   * box plots — it skips the expensive regional Welch pass.
   * Each entry's `tests` array has the same shape as `StatsSummary.stats.perTestStats`.
   */
  perWaferTestStats?: Array<{
    waferIndex: number;
    tests: Array<{
      testNumber: number;
      label:      string;
      count:      number;
      min:        number;
      max:        number;
      mean:       number;
      stddev:     number;
      median:     number;
      q1:         number;
      q3:         number;
    }>;
  }>;
}

export interface AnalyzeWaferMapOptions {
  /*
   * REMOVED in 0.27.0 — `significanceLevel`, `minimumEffectSize` and
   * `minimumRelativeEffect` are now internal constants, not options.
   *
   * They decide what counts as a finding, so a wrong value does not make the
   * output *look* different, it makes it wrong — and silently. A negative
   * `significanceLevel` returned zero findings across the board, which reads as
   * "nothing wrong with this wafer": the worst failure an analysis tool has.
   * `minimumSampleSize` was already internal for exactly this reason, and
   * `adaptOptions()` declines to adapt `significanceLevel` even internally
   * because it perturbs the multiple-comparison correction unpredictably. The
   * library was being more careful with itself than with its callers.
   *
   * The gates are documented in docs/api/stats.md §7.3.2, so a reader can still learn
   * *why* a pattern did or did not produce a finding — which is what callers
   * actually wanted. Values passed by untyped (plain-JS) callers are now
   * validated and clamped rather than honoured; see `resolveOptions`.
   *
   * REMOVED in 0.30.0 — the per-analysis switches (enableYieldAnalysis, enableHardBinAnalysis, enableSoftBinAnalysis, enableReticlePositionAnalysis, enableTestSiteAnalysis, enableClusterAnalysis, enableAngularAnalysis, enablePatternClassification).
   * Each was cheap and on by default; every analysis now runs, and a caller wanting
   * fewer findings filters them (`filterFindings`). The two switches that cost real
   * time stay: `enableTestValueAnalysis` and `computePerTestStats`.
   */
  /**
   * Full parametric **spatial significance** analysis: Welch comparisons of each
   * test's values between every region (ring/quadrant/reticle/site/sector) and
   * the rest of the wafer, with per-test statistics. It scales with dies × tests,
   * the expensive part of analysis.
   *
   * - `'auto'` (default): run it when the dies × parametric tests analysed is
   *   within the test-value budget (1,500,000 values, about a second in the
   *   slower browser engine) — summed over the wafers for `analyzeWaferLot`, so a
   *   lot decides once. Over the budget it is skipped and the renderers' Findings
   *   section offers to run it (see `stats.testValueAnalysis`).
   * - `true`: run it whatever the size.
   * - `false`: do not run it, nor the spec-limit and functional pass-rate region
   *   findings that go with it.
   *
   * Limit-failure and functional pass-rate findings run unless this is `false`.
   * For per-test statistics without the spatial comparisons, use
   * {@link computePerTestStats}.
   */
  enableTestValueAnalysis?: boolean | 'auto';
  /**
   * Compute per-test descriptive statistics (`count`, `min`, `max`, `mean`,
   * `stddev`, `median`, `q1`, `q3`) into `StatsSummary.stats.perTestStats` —
   * the cheap quartile scan only, **without** the expensive regional Welch
   * comparisons of {@link enableTestValueAnalysis}. Use this for box-plot /
   * histogram panels that need distribution shape but not spatial findings.
   * Off by default; produced whenever the test-value analysis runs. Not subject to
   * the test-value budget: asking for it is choosing its cost.
   */
  computePerTestStats?: boolean;
  /** Number of angular sectors for sector analysis. Must be 4, 8 or 16. Default 8. */
  sectorCount?: number;
  /**
   * Restrict test value analysis to a specific subset of test numbers.
   * When omitted, every parametric test with values. Naming fewer tests also
   * shrinks the analysis, which can bring an `'auto'` run under its budget.
   * Example: `testNumbers: [1050, 1060, 1070]`
   */
  testNumbers?: number[];
}

export type AnalyzeWaferMapInput = WaferMapInput | WaferMapResult;
export type AnalyzeWaferLotInput = Array<WaferMapInput | WaferMapResult>;
