// Resolves a saved plot (`PlotSpec`) over a population of wafers into the data its mark draws.
//
// This is the part of the plot builder that has to be right whatever draws it, so it is pure and DOM-free and
// takes the same shape every population arrives in: a list of wafers, each with its dies (a drilldown source's
// items, or the Insights tab's scope). The Plot tab and the drilldown menu both call it, so there is one path
// for "plot this population" rather than one for the tab and one for a selection.
//
// What it guarantees, from the project's display rules:
//   - A test is looked up by number and CHECKED by name. A plot saved against another test program is reported
//     ("test 3001 was Vth when the plot was saved; in these dies it is Leak"), never drawn against the wrong measurement.
//   - Nothing is dropped silently: marks left out for a missing value are counted, by the field that was missing.
//   - A yield is never averaged as if it were a measurement: `yield` pools passing over judged dies across the
//     wafers in a cell; `mean` of the yield field is the average of wafer yields, and is labelled so.
//   - A wafer-level field (yield, metadata) cannot be split by a die-level one; that is an issue, not a chart.

import { GUIDE_SECTIONS, type GuideSection } from './guideSections.js';
import type { Die } from '../core/dies.js';
import { diePassStatus, hasPosition, isYieldEligibleDie, dieWeight } from '../core/dies.js';
import { DIE_REGIONS, DIE_REGION_KEYS, dieRadialPosition } from './dieRegions.js';
import type { Wafer } from '../core/wafer.js';
import type { WaferMetadata } from '../core/metadata.js';
import { excludedBy, excludedValue, testValue, testsPresent } from '../core/dieTable.js';
import { limitSetName } from '../renderer/valueFilter.js';
import { NEGLIGIBLE_SPREAD, compareNatural, listInWords, minOf, maxOf } from '../core/utils.js';
import { isParametricTest, getTestPassStatus, type TestDef } from '../renderer/buildWaferMap.js';
import { attributeLabel, facetValueOf, buildFacetTable, mixedFieldLabels, mixedFieldsWarning, orderValues, PLAIN_NUMBER, FACET_NONE_VALUE } from './facets.js';
export { orderFieldValues } from './facets.js';
import type { FacetCuration } from './facets.js';
import { yieldCounts } from './yield.js';
import { sameTestName, sweepRuns, type SweepRun } from './sweep.js';
import { nearest, sameField, plotIssue, plotConditions, isField, isTestSet, isBinned, isStatReference, isPassRateSet, xFieldsOf, PLOT_X_LEVELS, PLOT_FACET_LIMIT, PLOT_BINS_DEFAULT } from './plotSpec.js';
import type { PlotSpec, PlotCondition, PlotField, PlotAxis, PlotValueReference, PlotAggregate, PlotBuiltin, PlotTestSet, PlotNormalize, PlotColor, PlotBinnedField, PlotJudge } from './plotSpec.js';
import { fmtExact, fmt } from '../renderer/fmt.js';
import { parseDay } from '../renderer/timeAxis.js';
import { WAFER_WORDS, cap, counted, isWaferWords, outcomeLabel, outcomeOfLabel, type PlotWords } from './plotWords.js';
import { parseTestReference } from '../renderer/derivedTests/parser.js';
import { capabilityLimits } from './capability.js';
import { mean as meanOf, median as medianOf } from '../core/utils.js';
import { sampleVariance, quantile, tQuantileTwoSided, robustFence } from './math.js';
import { pickExamples } from './examplePicks.js';
import { compareGroups, formatP, type GroupComparison } from './groupCompare.js';
import { dieTestVerdict, type TestPassKind } from './testPassRate.js';
import { pearsonOfPairs } from './correlation.js';
import { individualsLimits, westernElectric, CONTROL_RULE_TEXT, type ControlLimits, type ControlViolation } from './control.js';
import { buildCapabilityFigures } from './capability.js';
import { patTests, waferPatLimits, waferPatVerdicts, PAT_VERDICT_LABEL, PAT_VERDICT_ORDER, PAT_K } from './pat.js';

/** One wafer of the population. The same shape a drilldown source's items have. */
export interface PlotItem {
  label: string;
  dies: readonly Die[];
  waferIndex?: number;
  metadata?: WaferMetadata;
  /** This wafer's own pass bins, from its built result: every yield the plot states judges by them. */
  passBins: readonly number[];
  /** This wafer's own ring count, from its built result: a ring or quadrant of its dies is the map's ring. */
  ringCount: number;
  /** Needed for ring and quadrant. */
  wafer?: Wafer;
  /** @internal The wafer's whole die list when `dies` is part of it (a panel's ring): PAT limits are the wafer's. */
  allDies?: readonly Die[];
}

export interface PlotContext {
  /** @internal Say it in plain words, for a reader building charts from a table of wafers: a yield is the dies that passed out of all those tested. */
  plain?: boolean;
  /** The words the plot says its data in (`stats/plotWords.ts`): what a row is, what it counts, what an outcome is called. Default: wafers, dies, bins and yield. */
  words?: PlotWords;
  /** The population's reconciled test list (`mergeTestDefs`). */
  testDefs?: readonly TestDef[];
  /** The Insights tab's Group by key, which "follow Group by" resolves to. Absent outside the tab. */
  groupBy?: string;
  curation?: Record<string, FacetCuration>;
  /**
   * What the plot's items are, when they are not wafers: a selection and the rest of its wafer, say. The footnote then says
   * "24 dies · selection vs the rest of W07" rather than counting the two groups as wafers.
   */
  populationLabel?: string;
  /** @internal The dies a rescaling is measured over: a panel's values are scaled as the whole plot's are. */
  scaleDies?: readonly Die[];
  /** @internal The panels divide a set of tests by test, so neither X nor the colour has to. */
  facetByTest?: boolean;
  /**
   * The values of a wafer field over the whole loaded lot, in the order every surface lists them (`orderFieldValues`). A
   * group is coloured by its place in this list, not in the chart's own, so a split keeps its colour in a chart that lacks
   * one of the others. Absent, a group takes its place among the values the chart shows.
   */
  lotValues?: (key: string) => readonly string[] | undefined;
  /** The colour a host gave a value of a wafer field (its definition's `color`), which wins over the palette, as on the map. */
  valueColor?: (key: string, value: string) => string | undefined;
  /** @internal Partial and edge-excluded dies are already left out (`resolveEligible`). */
  eligibleOnly?: boolean;
  /** @internal The plot's `where` is already applied: these are the dies it keeps. */
  whereApplied?: boolean;
  /** @internal A heatmap resolved as the bar of its two category levels, before it is laid out as a grid. */
  asHeatmap?: boolean;
  /** @internal Resolving one panel (or the whole) of a faceted plot: its facet is already applied. */
  inFacet?: boolean;
  /** @internal The wafers of the whole plot, when this is a panel of it: a followed colour is per wafer when the whole
   *  has several, though a panel may hold one. */
  wholeWafers?: number;
  /** @internal The whole population, when this is a panel of it: a binned field's ranges are cut over all of it. */
  wholeItems?: readonly PlotItem[];
  /** @internal The ranges a binned field was cut into, by field, so every panel shares them. */
  binEdges?: Map<string, number[]>;
}

export type FieldKind = 'numeric' | 'categorical';

/**
 * A test's limits: the tester's (`limitLow`/`limitHigh`), the specification's (`specLow`/`specHigh`), on a plot of one
 * wafer that wafer's PAT limits (`patLow`/`patHigh`), and proposed what-if limits (`whatIfLow`/`whatIfHigh`). Any may be absent.
 */
export interface TestLimits { limitLow?: number; limitHigh?: number; specLow?: number; specHigh?: number; patLow?: number; patHigh?: number; whatIfLow?: number; whatIfHigh?: number }

/** The limits a test definition states, or `undefined` when it states none. */
function limitsOf(def: TestDef | undefined): TestLimits | undefined {
  if (!def) return undefined;
  const out: TestLimits = {};
  for (const k of ['limitLow', 'limitHigh', 'specLow', 'specHigh'] as const) if (Number.isFinite(def[k])) out[k] = def[k];
  return Object.keys(out).length ? out : undefined;
}

/** A field resolved over the population, one value per die (`level: 'die'`) or per wafer (`'wafer'`). */
export interface FieldColumn {
  field: PlotField;
  /** The reader's name for it ("Vth", "Split", "Yield"). */
  label: string;
  unit?: string;
  level: 'die' | 'wafer';
  kind: FieldKind;
  /** Numeric values; NaN is missing. Present for a numeric field, and for a metadata field whose every value is a number. */
  num?: Float64Array;
  /** Category text; undefined is missing. Present for a categorical field and for metadata (numbers as text). */
  cat?: (string | undefined)[];
  /** Judged dies behind each value (a wafer's yield), or 1 per judged die (a die's pass), so a yield can be pooled. */
  weights?: Float64Array;
  /** The limits of a measured test, as the population's reconciled test list states them. */
  limits?: TestLimits;
  /** Set on a yield taken per die (100 for a passing die, 0 for a failing one): its mean over any set of dies is their yield. */
  perDie?: true;
  /** A count of dies (passing, failing): wafers combine by adding it, unless the chart says otherwise. */
  sums?: true;
  /** A count of dies taken per die: a die with no value is one the count leaves out, not a missing reading. */
  counted?: true;
  /** For a pass rate judged by test limits: per die, −1 failed below the low limit, 1 above the high, 0 otherwise. */
  failSide?: Int8Array;
  /** Why this field cannot be used on this population. */
  issue?: string;
  /** For a field put in ranges: the middle of each row's range, in the measured field's own unit, so a line can run along them. */
  mid?: Float64Array;
  midUnit?: string;
  /** `num` is a date, as days since 1970-01-01 (UTC): a wafer field whose every value is an ISO date or date-time. `cat` keeps the text. */
  time?: true;
  /** For a set of tests: the test each row's value belongs to, by name, so a missing value is reported against its test. */
  labelOf?: (row: number) => string;
}

/** One test of a goal plot: `x` (mean − centre of the window) / window, `y` standard deviation / window, Ppk = (½ − |x|) / 3y. */
export interface GoalPoint { x: number; y: number; group: number; testNumber: number; label: string; ppk: number; n: number; basis: 'spec' | 'test' }

/** A line fitted to one colour's points: y = intercept + slope · x. `r2` is the squared Pearson correlation of the points. */
export interface PlotFit { group: number; slope: number; intercept: number; r2: number; n: number }

/**
 * The line through points `xs`, `ys`: least squares of y on x (`linear`), or the line closest to the points at right
 * angles (`orthogonal`, Deming regression with equal error variances), which does not tilt towards horizontal when x
 * is as noisy as y. Undefined with fewer than three points or no spread in x.
 */
export function fitLine(xs: readonly number[], ys: readonly number[], how: 'linear' | 'orthogonal'): Omit<PlotFit, 'group'> | undefined {
  const n = xs.length;
  if (n < 3) return undefined;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  if (!(sxx > 0)) return undefined;
  const r2 = syy > 0 ? (sxy * sxy) / (sxx * syy) : 1;
  const slope = how === 'linear' || sxy === 0 ? sxy / sxx
    : (syy - sxx + Math.sqrt((syy - sxx) ** 2 + 4 * sxy * sxy)) / (2 * sxy);
  return { slope, intercept: my - slope * mx, r2, n };
}

export interface PlotPoint { x: number; y: number; group: number; item: number; die?: Die; /** The colour field's value, when it is continuous. */ value?: number; /** For a mark of a whole wafer: the dies of that wafer its value is made from (see `PlotUnit.dies`). */ dies?: readonly Die[] }

/** What one mark stands for: the wafer it is on, and the die when it is one die (not a wafer's aggregate). */
export interface PlotUnit {
  item: number; die?: Die;
  /**
   * For a unit of a whole wafer: the dies of that wafer its value is made from, after the plot's filter. A yield counts
   * the tested dies, a test's mean the dies with a reading, Passing dies the passing ones; a die count, a wafer field or a
   * count of wafers all of them. A drilldown from the mark opens on exactly these, so it shows the numbers the mark did.
   */
  dies?: readonly Die[];
}

/**
 * A bar of die pass rates or a yield per die: its cells' values are 100 (pass) and 0 (fail), and, judged by test limits,
 * `failSide[u]` is −1 for a unit that failed below the low limit, 1 above the high, 0 otherwise.
 */
export interface PassFailCells { failSide?: Int8Array }

export type PlotMarks =
  /** `fits`: a fitted line per colour, when the plot asks for one (`PlotSpec.fit`); `identity`: draw y = x. */
  | { type: 'scatter'; points: PlotPoint[]; fits?: PlotFit[]; identity?: true }
  /** `units[g][k]` is the unit behind `values[g][k]`, so a bar can say which dies (or wafers) it counts. */
  | { type: 'histogram'; values: number[][]; units: number[][]; unit: (u: number) => PlotUnit }
  /** Each group's values ascending, `units[g][k]` the unit behind `values[g][k]`; the k-th of n sits at `probabilityPosition(k, n)`. */
  | { type: 'probability'; values: number[][]; units: number[][]; unit: (u: number) => PlotUnit }
  /** `nest`, set when X has several levels: each category's value at each level, outer first, with the levels' names. */
  /**
   * `stack`: a bar's colours drawn one on another (`values` then the colours' counts or sums, or their shares in percent);
   * `cumulative`: each category's running share of the whole, in percent, for a pareto line.
   */
  | { type: 'box' | 'bar'; categories: string[]; cells: number[][][]; cellUnits: number[][][]; /** The dies each cell stands for, when its units stand for more than one each (a wafer table's rows); absent otherwise. */ cellCount?: number[][]; /** For a yield, the dies each bar's figure counts, whatever its units are. */ yieldDies?: number[][]; values: number[][]; categoryItems?: number[]; nest?: { levels: string[]; parts: string[][] }; stack?: 'stack' | 'percent'; cumulative?: number[]; unit: (u: number) => PlotUnit; passFail?: PassFailCells }
  /** An individuals chart: one value per wafer (`items[k]` is the wafer of `values[k]`) in X order, its limits and the points breaking a rule. */
  | { type: 'control'; xs: number[]; values: number[]; items: number[]; limits: ControlLimits; violations: ControlViolation[]; /** The colour group of each point, when the chart is coloured by a wafer field. */ group?: number[] }
  /**
   * A heatmap: `values[r][c]` the combined value of the cell at row r and column c (NaN where it holds nothing),
   * `cellUnits[r][c]` the units behind it.
   */
  | { type: 'heatmap'; rows: string[]; cols: string[]; values: number[][]; cellUnits: number[][][]; unit: (u: number) => PlotUnit }
  /** A goal plot: one point per test (and colour), its mean offset and spread as shares of its limit window. */
  | { type: 'goal'; points: GoalPoint[] }
  /** `band`: the spread round each value, per group and X, when the plot asks for one (`PlotSpec.spread`). */
  | { type: 'line'; xs: number[]; values: number[][]; counts: number[][]; cellUnits: number[][][]; band?: { lo: number[][]; hi: number[][] }; unit: (u: number) => PlotUnit };

/** `label` is the axis title WITHOUT its unit: the chart appends the unit, scaled to the ticks ("µA" for 0.000861 A). */
export interface ResolvedAxis {
  label: string; unit?: string; scale: 'linear' | 'log'; min?: number; max?: number; reverse?: boolean;
  /** The values are dates, as days since 1970-01-01 (UTC, the time of day a fraction): the axis ticks on days, weeks, months or years and labels them as dates. */
  time?: true;
  /** The values are a count or a sum of something that has no unit (orders, revenue, dies): written with thousands separators, never as an exponent. */
  plainNumbers?: true;
  /** The values are counts of things, so no tick falls between two whole numbers. */
  whole?: true;
  /** The limits of the test this axis measures, when it measures one: the chart draws them as lines. */
  limits?: TestLimits;
  /** A panel of a faceted plot: the data range of every panel, so each panel's axis spans the same range. */
  extent?: [number, number];
  /** The axis's reference lines and bands as values: a median or mean worked out over what the whole plot draws. */
  references?: PlotValueReference[];
  /** The range a clipped axis (`PlotAxis.clip`) draws, over the whole plot's values, and how many lie outside it. */
  clip?: { lo: number; hi: number; outside: number };
  /** An axis of wafer order: the wafer at each position, `names[k]` at value k + 1, so the ticks read wafer IDs. */
  names?: string[];
}

export interface ResolvedPlot {
  spec: PlotSpec;
  /** Reasons the plot cannot be drawn on this population. Empty when `marks` is set. */
  issues: string[];
  /** Non-blocking things the reader should be told (a log axis that fell back to linear). */
  notes: string[];
  marks?: PlotMarks;
  level: 'die' | 'wafer';
  /** The title the plot has until the user types one. */
  autoTitle: string;
  x?: ResolvedAxis;
  y?: ResolvedAxis;
  /** Colour groups in legend order; `['']` when there is no colour (or the colour is continuous, see `colorScale`). */
  groups: string[];
  /**
   * The yield of every bar together, when the bars are coloured by their shortfall from it (`colorBars: 'shortfall'`): a
   * bar 1, 2, or 4 or more points below takes the attention colour's three strengths. Where the chart draws a median or
   * mean line along its values, that line's value instead, so the colours and the line say the same thing.
   */
  shortfallFrom?: number;
  /** The line `shortfallFrom` was taken from; absent = the yield of every bar together. */
  shortfallLine?: 'median' | 'mean';
  /** Set when a scatter is coloured by a continuous field, or bars by their value (`colorBars`): the range its colourbar covers. */
  colorScale?: {
    label: string; unit?: string; lo: number; hi: number;
    /** Every value is a whole number (a count): shown without decimals. */
    integer?: true;
    /** The values are rescaled around zero (a z-score): `lo` and `hi` are equally far from it, and the key runs below average to above. */
    diverging?: true;
    /** The values are a rating (a yield, a pass rate): the key runs from bad to good, not from low to high. */
    rating?: true;
    /** The values are counts of dies: the key runs from none (the quiet colour) up, in the warm counts gradient. */
    counts?: true;
    /** The values are positions in the limits (0 the low limit, 1 the high): the key is labelled Low limit, Centre and High limit. */
    limits?: true;
  };
  colorLabel?: string;
  /** Set when the colour is a hard or soft bin: each group takes that bin's colour on the maps (`BinColors`). */
  colorBins?: 'hard' | 'soft';
  /** Set when the colour is one of the X fields (bins aside): the axis already names every value. */
  colorRepeatsX?: true;
  /** Set when the colour is one of the X fields, bins included: a table of the plot needs no column for it. */
  colorIsX?: true;
  /**
   * Which colour of the Group by palette each group takes, when that is not its place in `groups`: its place in the whole
   * lot's values (a split, a lot) or the wafer's place in the set loaded. Absent: its place in `groups`.
   */
  groupColorIndex?: number[];
  /** A group's own colour, where a host defined one for its value (`PlotContext.valueColor`): it wins over the palette. */
  groupColorOwn?: Array<string | undefined>;
  /** How values were combined, in words ("mean of Vth per wafer"), when they were. */
  aggregation?: string;
  /** How the values were rescaled, in words, when they were (`PlotSpec.normalize`). */
  normalization?: string;
  /**
   * For a box or bar of one measured test divided by a wafer field (split, lot): the groups compared with each wafer
   * as one value (the mean of its dies), so n is wafers. `by` names the field.
   */
  comparison?: { by: string; result: GroupComparison };
  /**
   * A faceted plot: one plot per value of the facet field, in order, each on the whole plot's colours (`groups`) and
   * axis ranges, with its units naming wafers of the population handed in. The fields above describe the whole.
   */
  facets?: Array<{ label: string; plot: ResolvedPlot }>;
  /** The facet field's name, when there are panels. */
  facetLabel?: string;
  /** The plot shows PAT verdicts or PAT limits: its statement says how they are set. */
  usesPat?: true;
  /** A scatter's Pearson r over every point drawn (null when it is undefined: too few points, no spread) and n. */
  correlation?: { r: number | null; n: number };
  /** What `where` kept, in words ("only dies with Hard bin Bin 1"). */
  filterNote?: string;
  /** Dies left out because a yield does not judge them: partial dies and dies inside the edge exclusion. */
  leftOut?: { partial: number; edge: number };
  /** Each fitted line as an equation with its R² and n, one per colour. */
  fitNotes?: string[];
  /** The plotted test's pass rate under its own limits and under the proposed ones (`PlotSpec.whatIf`), over the dies it judges. */
  whatIf?: { lo?: number; hi?: number; judged: number; passNow: number; passThen: number; sentence: string };
  /** @internal The tests a set resolved to, and their labels, in order. */
  setTests?: { tests: number[]; labels: string[] };
  /** The scope: every wafer and die handed in. */
  population: { wafers: number; dies: number };
  /** The words this plot was resolved in, which its footnote, tooltips and menus say it in. Absent: the wafer words. */
  words?: PlotWords;
  /** From `PlotContext.populationLabel`: replaces the wafer count in the footnote. */
  populationLabel?: string;
  /** Marks drawn. */
  plotted: number;
  /** Marks left out because a value was missing, by the field it was missing from. */
  omitted: Array<{ field: string; count: number }>;
  /**
   * Values the value filter took out of the tests this plot reads: the limit set they were outside of, and how many
   * dies lost a value per test. Absent when none did. These dies are in `omitted` too (they have no value).
   */
  excluded?: { limitSet: string; fields: Array<{ field: string; count: number }> };
}

// ── field resolution ──────────────────────────────────────────────────────────────────────────────────────

/** `weight[k]` is how many dies `dies[k]` stands for (`dieWeight`); present only when some entry stands for more than one. */
interface Rows { dies: Die[]; item: Uint32Array; weight?: Float64Array }

/** The dies a list of entries stands for: its length, unless an entry stands for several (a row of a wafer table). */
const dieTotal = (dies: readonly Die[]): number => {
  let n = 0;
  for (const d of dies) n += dieWeight(d);
  return n;
};

/** The dies the rows stand for: their number, unless an entry stands for several (a row of a wafer table). */
const rowsDieTotal = (rows: Rows): number => (rows.weight ? rows.weight.reduce((a, b) => a + b, 0) : rows.dies.length);

function flatten(items: readonly PlotItem[]): Rows {
  let n = 0;
  for (const it of items) n += it.dies.length;
  const dies: Die[] = new Array(n);
  const item = new Uint32Array(n);
  let k = 0;
  // Present only for a table's entries, found in the pass that fills `dies`, so a real population pays nothing more for it.
  let weighted = false;
  items.forEach((it, i) => { for (const d of it.dies) { dies[k] = d; item[k++] = i; if (!weighted && dieWeight(d) !== 1) weighted = true; } });
  return weighted ? { dies, item, weight: Float64Array.from(dies, dieWeight) } : { dies, item };
}

/** The two values of the Pass / fail field, and their order: Pass first. */
export const PASS_FAIL_LABEL = { pass: 'Pass', fail: 'Fail' } as const;
const PASS_FAIL_ORDER: readonly string[] = [PASS_FAIL_LABEL.pass, PASS_FAIL_LABEL.fail];

/**
 * A die's Pass / fail value by its wafer's pass bins, the rule the yield uses (`diePassStatus`): the share of Pass is the
 * yield. A die the yield leaves out (no bin, edge-excluded) has none. The chart field and the Dies table both read it.
 */
export function passFailOf(die: Die, passBins: ReadonlySet<number>): string | undefined {
  if (!isYieldEligibleDie(die)) return undefined;
  const passed = diePassStatus(die, passBins);
  return passed === undefined ? undefined : passed ? PASS_FAIL_LABEL.pass : PASS_FAIL_LABEL.fail;
}

const BUILTIN_LABEL: Record<PlotBuiltin, string> = {
  wafer: 'Wafer', x: 'Die X', y: 'Die Y', ring: DIE_REGIONS.ring.label, quadrant: DIE_REGIONS.quadrant.label,
  reticleCell: DIE_REGIONS.reticleCell.label, reticleShot: DIE_REGIONS.reticleShot.label, hbin: 'Hard bin', sbin: 'Soft bin', passFail: 'Pass / fail',
  site: 'Site', yield: 'Yield', dieCount: 'Dies', passDies: 'Passing dies', failDies: 'Failing dies', waferOrder: 'Wafer order', test: 'Test', pat: 'PAT', radius: 'Radial position', reprobed: 'Re-probed',
};

/** The words a plot is said in: the host's, or the wafer words. */
export const wordsOf = (ctx: { words?: PlotWords } | undefined): PlotWords => ctx?.words ?? WAFER_WORDS;

/** A built-in field's name in the host's words ("Wafer" is "Order region", "Yield" is "On-time rate"). */
function builtinLabel(b: PlotBuiltin, w: PlotWords): string {
  switch (b) {
    case 'wafer': return cap(w.row.one);
    case 'waferOrder': return `${cap(w.row.one)} order`;
    case 'hbin': return w.outcome.field;
    case 'yield': return w.rate;
    case 'dieCount': return cap(w.item?.many ?? WAFER_WORDS.item!.many);
    case 'passDies': return `Passing ${w.item?.many ?? WAFER_WORDS.item!.many}`;
    case 'failDies': return `Failing ${w.item?.many ?? WAFER_WORDS.item!.many}`;
    default: return BUILTIN_LABEL[b];
  }
}

/** The reader's name for a field, whether or not the population has it. */
export function fieldLabel(field: PlotField, testDefs?: readonly TestDef[], curation?: Record<string, FacetCuration>, words?: PlotWords): string {
  if (isBinned(field)) return fieldLabel(field.binned, testDefs, curation, words);
  if (isTestSet(field)) return testSetLabel(field, testDefs);
  if ('passRate' in field) {
    const def = testDefs?.find(d => d.testNumber === field.passRate);
    return `${def?.name || field.name || `Test ${field.passRate}`} pass rate${field.judge === 'flag' ? ' (tester flag)' : ''}`;
  }
  if ('test' in field) {
    const def = testDefs?.find(d => d.testNumber === field.test);
    const name = def?.name || field.name || `Test ${field.test}`;
    // A functional test has no value to plot, only an outcome: the field is its verdict, and says so.
    return def !== undefined && !isParametricTest(def) ? `${name} (pass/fail)` : name;
  }
  if ('builtin' in field) return (words ? builtinLabel(field.builtin, words) : BUILTIN_LABEL[field.builtin]) ?? String(field.builtin);
  // A wafer attribute by the one rule for its name (the host's label, the defaults, the key spelled out).
  if ('meta' in field && typeof field.meta === 'string') return attributeLabel(field.meta, curation);
  // A kind of field this version does not know (hand-written, or from a newer version): named in the plot's message, not here.
  return 'Unknown field';
}

/**
 * The order a category field's values are listed in, wherever they are listed (colours, categories, panels): a wafer
 * keeps the population's order and a test the set's, PAT verdicts go from within to outside, numbers sort as numbers,
 * and anything else sorts naturally. One rule, so a field's values never come in two orders on one screen.
 */
function categoryOrder(field: PlotField, seen: readonly string[], numeric: boolean, words?: PlotWords): string[] {
  // A fixed order, then what it does not name: the group of dies with no value, which is never one of the named ones.
  const inOrder = (order: readonly string[]): string[] => [...order.filter(v => seen.includes(v)), ...seen.filter(v => !order.includes(v))];
  // Outcomes keep their numbers' order whatever the host calls them: on time before late before cancelled, not A to Z.
  if (words?.outcomeNames && 'builtin' in field && field.builtin === 'hbin') {
    return [...seen].sort((a, b) => (outcomeOfLabel(words, a) ?? Infinity) - (outcomeOfLabel(words, b) ?? Infinity) || compareNatural(a, b));
  }
  // A binned field's ranges, lowest first: the order noted when it was resolved.
  if (isBinned(field)) { const o = BIN_ORDER.get(field); return o ? inOrder(o) : [...seen].sort((a, b) => parseFloat(a) - parseFloat(b)); }
  if ('builtin' in field && (field.builtin === 'wafer' || field.builtin === 'test')) return [...seen];
  if ('builtin' in field && field.builtin === 'pat') return inOrder(PAT_VERDICT_ORDER);
  if ('builtin' in field && field.builtin === 'passFail') return inOrder(PASS_FAIL_ORDER);
  return orderValues(seen, numeric);
}

/** The place of each group's colour in the Group by palette (`ResolvedPlot.groupColorIndex`), when the lot decides it. */
function groupColorIndexOf(field: PlotField, groups: readonly string[], items: readonly PlotItem[], ctx: PlotContext): { groupColorIndex?: number[]; groupColorOwn?: Array<string | undefined> } | undefined {
  if ('builtin' in field && field.builtin === 'wafer') {
    // The first wafer of each name, found once for all the groups.
    const byLabel = new Map<string, PlotItem>();
    for (const it of items) if (!byLabel.has(it.label)) byLabel.set(it.label, it);
    return { groupColorIndex: groups.map((g, i) => byLabel.get(g)?.waferIndex ?? i) };
  }
  if ('meta' in field) {
    const lot = ctx.lotValues?.(field.meta);
    const own = ctx.valueColor ? groups.map(g => ctx.valueColor!(field.meta, g)) : undefined;
    return {
      ...(lot ? { groupColorIndex: groups.map((g, i) => { const k = lot.indexOf(g); return k < 0 ? lot.length + i : k; }) } : {}),
      ...(own?.some(c => c) ? { groupColorOwn: own } : {}),
    };
  }
  return undefined;
}

/** Whether a category column's values are numbers (a lot field of numbers, a die coordinate): they sort as numbers. */
const numericCategories = (c: FieldColumn): boolean => !!c.num && !c.time && (c.kind === 'numeric' || 'meta' in c.field);

/** "a", "a and b", "a, b and c". */
/** A bin as a plot names it, as a category or a colour. */
const binLabel = (bin: number, w: PlotWords = WAFER_WORDS): string => outcomeLabel(w, bin);
/** The bin a category or colour named by `binLabel` stands for (by name, or "Bin 3"); `undefined` for any other label. */
export function binOfLabel(label: string, words: PlotWords = WAFER_WORDS): number | undefined {
  return outcomeOfLabel(words, label);
}

const list = listInWords;

/** The `pat` builtin: each die's PAT verdict. */
const isPatBuiltin = (f: PlotField | PlotColor | undefined): boolean => !!f && 'builtin' in f && f.builtin === 'pat';

/** The `test` builtin: the field that divides a set of tests into its tests. */
const isTestBuiltin = (f: PlotField | PlotColor | undefined): boolean => !!f && 'builtin' in f && f.builtin === 'test';

/** A set of tests by its members' names: up to three, then a count ("Vth, Idsat and Ioff", "12 tests"). */
function testSetLabel(set: PlotTestSet, testDefs?: readonly TestDef[]): string {
  const { tests } = expandTestSet(set, testDefs ?? []);
  const nameOf = (tn: number) => testDefs?.find(d => d.testNumber === tn)?.name || set.names?.[String(tn)] || `Test ${tn}`;
  if (set.passRate) return set.judge === 'flag' ? 'Pass rate (tester flag)' : 'Pass rate';
  if (tests.length === 0) return set.tests.length === 1 ? `Tests ${set.tests[0]}` : `${set.tests.length} test entries`;
  return tests.length > 3 ? `${tests.length} tests` : list(tests.map(nameOf));
}

/**
 * How a pass rate judges a die of `def`: a functional test by its recorded verdict, a parametric one by its test limits
 * or (`judge: 'flag'`) by the tester's recorded flag. The Overview pass-rate card's three modes, as one rule.
 */
export function passKindOf(def: TestDef, judge: PlotJudge | undefined): TestPassKind {
  if (!isParametricTest(def)) return 'functional';
  return judge === 'flag' ? 'testFlag' : 'spec';
}

/**
 * The test numbers a set names, in the order written, ranges expanded to the declared tests inside them by the parser a
 * sweep and a derived test use, so the same text names the same tests everywhere. A test named twice is kept once.
 */
export function expandTestSet(set: PlotTestSet, testDefs: readonly TestDef[]): { tests: number[]; problems: string[] } {
  const defs = new Map(testDefs.map(d => [d.testNumber, d]));
  const out: number[] = [];
  const problems: string[] = [];
  for (const entry of set.tests) {
    if (typeof entry === 'number') { if (!out.includes(entry)) out.push(entry); continue; }
    const ref = parseTestReference(String(entry), defs);
    if (!ref.ok) { problems.push(`"${entry}": ${ref.message}`); continue; }
    for (const tn of ref.tests) if (!out.includes(tn)) out.push(tn);
  }
  return { tests: out, problems };
}

/**
 * `set` with `names` holding the name each of its tests has in `testDefs`, for the check that the plot is read against
 * the same tests in another lot. A test the definitions do not hold is left out of `names`.
 */
export function withTestSetNames(set: PlotTestSet, testDefs: readonly TestDef[]): PlotTestSet {
  const names: Record<string, string> = {};
  for (const tn of expandTestSet(set, testDefs).tests) {
    const name = testDefs.find(d => d.testNumber === tn)?.name;
    if (name) names[String(tn)] = name;
  }
  const { names: _old, ...rest } = set;
  return Object.keys(names).length ? { ...rest, names } : rest;
}

/**
 * The most values a set of tests reads at once (dies × tests). Every value is held by the box or bar that draws it, so a
 * set over a large lot is refused with the numbers rather than stalling the tab.
 */
export const TEST_SET_VALUE_LIMIT = 4_000_000;

interface Resolver {
  items: readonly PlotItem[];
  rows: Rows;
  ctx: PlotContext;
  present?: Set<number>;
  /**
   * Set when Y is a set of tests. The population is then read once per test: `items` holds each wafer once for every
   * test, test by test, and these say which wafer and which test each entry is, so a wafer field is still the wafer's
   * and the `test` field can name each value's test.
   */
  melt?: { realOf: Int32Array; testOf: Int32Array; tests: number[]; labels: string[] };
}


/**
 * The edges between a binned field's ranges, ascending, interior only (`bins - 1` of them at most; fewer where values
 * repeat so that two ranges would hold the same cut). `count`: each range holds about the same number of values;
 * `width`: each spans the same width between the smallest and largest.
 */
export function binEdges(values: ArrayLike<number>, bins: number, by: 'count' | 'width'): number[] {
  const v = Array.from(values).filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length === 0) return [];
  const lo = v[0], hi = v[v.length - 1];
  const raw: number[] = [];
  for (let k = 1; k < bins; k++) raw.push(by === 'width' ? lo + ((hi - lo) * k) / bins : quantile(v, k / bins));
  // An edge at either end, or equal to the one before it, makes an empty range.
  return raw.filter((e, i) => e > lo && e <= hi && (i === 0 || e > raw[i - 1]));
}

/** The range of `edges` a value falls in (0 is below the first edge). A value on an edge belongs to the range above it. */
const binIndex = (v: number, edges: readonly number[]): number => {
  let lo = 0, hi = edges.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (v >= edges[mid]) lo = mid + 1; else hi = mid; }
  return lo;
};

/**
 * The ranges' names in order, "7.16 pA to 19.4 pA": the low edge first, in the field's unit with its SI prefix (a
 * percentage as "15.7%"), to three significant figures, or more only where two neighbouring edges would read alike. A
 * computed edge is not a stored value (0.5238499999999999), so it is rounded to what tells the ranges apart.
 */
function binLabels(edges: readonly number[], lo: number, hi: number, unit: string | undefined): string[] {
  const bounds = [lo, ...edges, hi];
  const distinct = (t: readonly string[]) => t.every((x, i) => i === 0 || x !== t[i - 1]);
  let text = unit ? bounds.map(b => fmt(b, unit)) : [];
  if (!distinct(text) || text.length === 0) {
    const tail = unit === '%' ? '%' : unit ? ` ${unit}` : '';
    for (let p = 3; p <= 15; p++) {
      text = bounds.map(b => `${Number(b.toPrecision(p))}${tail}`);
      if (distinct(text)) break;
    }
  }
  return bounds.slice(0, -1).map((_, i) => `${text[i]} to ${text[i + 1]}`);
}

/** The order of each binned field's range names, lowest range first, noted as the field is resolved (names sort as text, not as ranges). */
const BIN_ORDER = new WeakMap<object, string[]>();

/** A measured value or a number, cut into ranges that are categories: edges set over the whole population plotted. */
function resolveBinned(field: PlotBinnedField, r: Resolver, base: { field: PlotField; label: string }): FieldColumn {
  const { ctx } = r;
  const inner = resolveField(field.binned, r);
  const label = inner.label;   // the unit is in the range names
  if (inner.issue) return { ...inner, ...base, label, kind: 'categorical', num: undefined, issue: inner.issue };
  if (!inner.num) return { ...inner, ...base, label, kind: 'categorical', issue: `${inner.label} is already a category: only a measured value or a number can be put into ranges` };
  const bins = field.bins ?? PLOT_BINS_DEFAULT, by = field.by ?? 'count';
  // Edges over the whole population, so panels and colours share them; a panel resolves its own part only to place its values.
  const key = `${JSON.stringify(field)}`;
  let edges = ctx.binEdges?.get(key);
  let whole = inner.num;
  if (!edges) {
    if (ctx.wholeItems && ctx.wholeItems !== r.items) {
      const w = resolveField(field.binned, { items: ctx.wholeItems, rows: flatten(ctx.wholeItems), ctx: { ...ctx, wholeItems: undefined } });
      if (w.num) whole = w.num;
    }
    edges = binEdges(whole, bins, by);
    ctx.binEdges?.set(key, edges);
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < whole.length; i++) { const v = whole[i]; if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (lo === Infinity) return { ...inner, ...base, label, kind: 'categorical', num: undefined, issue: `${inner.label} has no values to put into ranges` };
  const names = binLabels(edges, lo, hi, inner.unit);
  BIN_ORDER.set(field, names);
  const cat = Array.from(inner.num, v => (Number.isFinite(v) ? names[binIndex(v, edges!)] : undefined));
  // The middle of each range, for a line that runs along them (the first and last ranges end at the lowest and highest value).
  const mids = names.map((_, k) => ((k === 0 ? lo : edges![k - 1]) + (k === names.length - 1 ? hi : edges![k])) / 2);
  const mid = Float64Array.from(inner.num, v => (Number.isFinite(v) ? mids[binIndex(v, edges!)] : NaN));
  return { ...base, label, unit: undefined, level: inner.level, kind: 'categorical', cat, mid, midUnit: inner.unit };
}

/**
 * A pass rate's columns from each die's verdict: 100 for a pass and 0 for a fail (so a mean over any dies is their pass
 * rate), a weight of 1 per judged die, and the side a die failed its limits on.
 */
function judgeDies(n: number, verdictOf: (i: number) => ReturnType<typeof dieTestVerdict>): { num: Float64Array; weights: Float64Array; failSide: Int8Array } {
  const num = new Float64Array(n), weights = new Float64Array(n), failSide = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const v = verdictOf(i);
    num[i] = v === undefined ? NaN : v === 'pass' ? 100 : 0;
    weights[i] = v === undefined ? 0 : 1;
    failSide[i] = v === 'failLow' ? -1 : v === 'failHigh' ? 1 : 0;
  }
  return { num, weights, failSide };
}

function resolveField(field: PlotField, r: Resolver): FieldColumn {
  const { items, rows, ctx } = r;
  const label = fieldLabel(field, ctx.testDefs, ctx.curation, wordsOf(ctx));
  const base = { field, label };
  const nDie = rows.dies.length, nWafer = items.length;

  if (isBinned(field)) return resolveBinned(field, r, base);

  if (isTestSet(field)) {
    const m = r.melt;
    if (!m) return { ...base, level: 'die', kind: 'numeric', issue: 'A set of tests can only be the values of a box, bar, line or histogram' };
    if (field.passRate) {
      // Each die 100 or 0 for the test its row is read for, as a single test's pass rate is: pooled per category.
      const defs = m.tests.map(tn => ctx.testDefs?.find(d => d.testNumber === tn)!);
      const { num, weights, failSide } = judgeDies(nDie, i => { const def = defs[m.testOf[rows.item[i]]]; return dieTestVerdict(rows.dies[i], def, passKindOf(def, field.judge)); });
      return { ...base, level: 'die', kind: 'numeric', unit: '%', num, weights, failSide, perDie: true, labelOf: item => m.labels[m.testOf[item]] };
    }
    const num = new Float64Array(nDie);
    for (let i = 0; i < nDie; i++) num[i] = testValue(rows.dies[i], m.tests[m.testOf[rows.item[i]]]) ?? NaN;
    const units = new Set(m.tests.map(tn => ctx.testDefs?.find(d => d.testNumber === tn)?.unit).filter((u): u is string => !!u));
    return { ...base, level: 'die', kind: 'numeric', unit: units.size === 1 ? [...units][0] : undefined, num, labelOf: item => m.labels[m.testOf[item]] };
  }

  if ('passRate' in field) {
    // 100 for a die that passes the test, 0 for one that fails, missing where it cannot be judged: the mean over any set
    // of dies is their pass rate, by the rule the Overview's test pass-rate card uses.
    const tn = field.passRate;
    const def = ctx.testDefs?.find(d => d.testNumber === tn);
    if (!def) return { ...base, level: 'die', kind: 'numeric', issue: `Needs test ${tn}${field.name ? ` (${field.name})` : ''}, which is not in these dies` };
    if (field.name && def.name && !sameTestName(field.name, def.name)) return { ...base, level: 'die', kind: 'numeric', issue: testNameChanged(tn, field.name, def.name) };
    const kind = passKindOf(def, field.judge);
    if (kind === 'spec' && def.limitLow === undefined && def.limitHigh === undefined) return { ...base, level: 'die', kind: 'numeric', issue: `${def.name || `Test ${tn}`} has no test limits to judge a pass by` };
    const { num, weights, failSide } = judgeDies(nDie, i => dieTestVerdict(rows.dies[i], def, kind));
    return { ...base, level: 'die', kind: 'numeric', unit: '%', num, weights, failSide, perDie: true };
  }

  if ('test' in field) {
    const def = ctx.testDefs?.find(d => d.testNumber === field.test);
    if (def === undefined) {
      r.present ??= new Set(rows.dies.length ? testsPresent(rows.dies, 'values') : []);
      if (!r.present.has(field.test)) {
        const col: FieldColumn = { ...base, level: 'die', kind: 'numeric', issue: `Needs test ${field.test}${field.name ? ` (${field.name})` : ''}, which is not in these dies` };
        return col;
      }
    } else if (field.name && def.name && !sameTestName(field.name, def.name)) {
      return { ...base, level: 'die', kind: 'numeric', unit: def.unit, issue: testNameChanged(field.test, field.name, def.name) };
    }
    if (def !== undefined && !isParametricTest(def)) {
      // A functional (or derived pass/fail) test: the die's recorded verdict, as a category to colour, compare or split yield by.
      const cat = rows.dies.map(d => { const v = getTestPassStatus(d, field.test, def); return v === undefined ? undefined : v ? 'Pass' : 'Fail'; });
      return { ...base, level: 'die', kind: 'categorical', cat };
    }
    const num = new Float64Array(nDie);
    for (let i = 0; i < nDie; i++) num[i] = testValue(rows.dies[i], field.test) ?? NaN;
    // A plot of one wafer also has that wafer's PAT limits for the test, set from all its dies.
    let limits = limitsOf(def);
    if (items.length === 1 && !r.melt && def) {
      const it = items[0];
      const pat = waferPatLimits(it.allDies ?? it.dies, ctx.testDefs ?? [], it.passBins).limits.get(field.test);
      if (pat) limits = { ...limits, patLow: pat.lo, patHigh: pat.hi };
    }
    return { ...base, level: 'die', kind: 'numeric', unit: def?.unit, num, limits };
  }

  if ('meta' in field) {
    const cat: (string | undefined)[] = items.map(it => facetValueOf(it.metadata, field.meta, ctx.curation));
    if (cat.every(c => c === undefined)) {
      // Say what the lot does have: a key typed in another case, or from another lot, is the usual cause.
      const keys = [...new Set(items.flatMap(it => Object.keys(it.metadata ?? {})))].sort();
      const near = nearest(field.meta, keys);
      const w = wordsOf(ctx);
      const some = `${keys.slice(0, 12).join(', ')}${keys.length > 12 ? `, and ${keys.length - 12} more` : ''}`;
      const have = w.item === null
        ? (keys.length ? ` Columns in this table: ${some}.` : ' This table has no columns.')
        : (keys.length ? ` ${cap(w.row.one)} fields in these ${w.item.many}: ${some}.` : ` These ${w.item.many} have no ${w.row.one} fields.`);
      return { ...base, level: 'wafer', kind: 'categorical', cat, issue: `No ${w.row.one} has a "${label}" value.${near ? ` Did you mean "${near}"?` : ''}${have}` };
    }
    const nums = cat.map(c => (c === undefined || !PLAIN_NUMBER.test(c.trim()) ? NaN : Number(c)));
    const numeric = cat.every((c, i) => c === undefined || Number.isFinite(nums[i]));
    if (numeric) return { ...base, level: 'wafer', kind: 'numeric', cat, num: Float64Array.from(nums) };
    // A field whose every value is an ISO date is a date: a number of days for an axis, the text for a category.
    const days = cat.map(c => (c === undefined ? NaN : parseDay(c) ?? NaN));
    const dated = cat.some(c => c !== undefined) && cat.every((c, i) => c === undefined || Number.isFinite(days[i]));
    return dated
      ? { ...base, level: 'wafer', kind: 'numeric', cat, num: Float64Array.from(days), time: true }
      : { ...base, level: 'wafer', kind: 'categorical', cat, num: undefined };
  }

  switch (field.builtin) {
    case 'wafer':
      return { ...base, level: 'wafer', kind: 'categorical', cat: items.map(it => it.label) };
    case 'waferOrder':
      return { ...base, level: 'wafer', kind: 'numeric', num: Float64Array.from(items, (_, i) => (r.melt ? r.melt.realOf[i] : i) + 1) };
    case 'test':
      if (!r.melt) return { ...base, level: 'wafer', kind: 'categorical', issue: 'Test divides a set of tests: choose several tests as the values' };
      return { ...base, level: 'wafer', kind: 'categorical', cat: items.map((_, i) => r.melt!.labels[r.melt!.testOf[i]]) };
    case 'dieCount':
      return { ...base, level: 'wafer', kind: 'numeric', num: Float64Array.from(items, it => dieTotal(it.dies)) };
    case 'passDies':
    case 'failDies': {
      // Each wafer's passing or failing dies by its own pass bins, counted as its yield is (`yieldCounts`): passing over
      // tested is the yield. A count, so wafers combine by adding it.
      const num = Float64Array.from(items, it => { const { pass, total } = yieldCounts(it.dies as Die[], it.passBins); return field.builtin === 'passDies' ? pass : total - pass; });
      return { ...base, level: 'wafer', kind: 'numeric', num, sums: true };
    }
    case 'yield': {
      const num = new Float64Array(nWafer), weights = new Float64Array(nWafer);
      items.forEach((it, i) => {
        const { pass, total } = yieldCounts(it.dies as Die[], it.passBins);
        num[i] = total > 0 ? (pass / total) * 100 : NaN;
        weights[i] = total;
      });
      return { ...base, level: 'wafer', kind: 'numeric', unit: '%', num, weights };
    }
    case 'x':
    case 'y': {
      const num = new Float64Array(nDie);
      for (let i = 0; i < nDie; i++) { const d = rows.dies[i]; num[i] = hasPosition(d) ? (field.builtin === 'x' ? d.x : d.y) : NaN; }
      return { ...base, level: 'die', kind: 'numeric', num };
    }
    case 'hbin':
    case 'sbin': {
      const cat = rows.dies.map(d => { const b = field.builtin === 'hbin' ? d.hbin : d.sbin; return b === undefined ? undefined : binLabel(b, wordsOf(r.ctx)); });
      return { ...base, level: 'die', kind: 'categorical', cat };
    }
    case 'passFail': {
      // Pass or Fail by the die's own wafer's pass bins, the rule the yield uses (`diePassStatus`), so the share of Pass is
      // the yield. A die the yield leaves out (no bin, edge-excluded) is blank, not a fail.
      const passSets = new Map<PlotItem, ReadonlySet<number>>();
      const cat = rows.dies.map((d, i) => {
        const it = items[rows.item[i]];
        let set = passSets.get(it);
        if (!set) { set = new Set(it.passBins); passSets.set(it, set); }
        return passFailOf(d, set);
      });
      return { ...base, level: 'die', kind: 'categorical', cat };
    }
    case 'site':
      return { ...base, level: 'die', kind: 'categorical', cat: rows.dies.map(d => (d.siteNum === undefined ? undefined : `Site ${d.siteNum}`)) };
    case 'reprobed':
      // 100 on a die that was probed more than once, 0 on the rest: its mean over a group of dies is their re-probe rate in percent.
      return { ...base, level: 'die', kind: 'numeric', unit: '%', num: Float64Array.from(rows.dies, d => (d.retestCount !== undefined ? 100 : 0)) };
    case 'radius': {
      // Distance from the centre as a percentage of the radius, the measure the rings are bands of.
      const num = new Float64Array(nDie);
      for (let i = 0; i < nDie; i++) { const p = dieRadialPosition(rows.dies[i], { wafer: items[rows.item[i]].wafer }); num[i] = p === undefined ? NaN : p * 100; }
      return { ...base, level: 'die', kind: 'numeric', unit: '%', num };
    }
    case 'pat': {
      // Each die's verdict on its own wafer, the limits set from the whole wafer even when the plot holds part of it.
      const defs = ctx.testDefs ?? [];
      if (patTests(defs).length === 0) return { ...base, level: 'die', kind: 'categorical', issue: 'PAT needs tests with both a low and a high limit' };
      const verdictsOf = new Map<PlotItem, Map<Die, string | undefined>>();
      const cat = rows.dies.map((d, i) => {
        const it = items[rows.item[i]];
        let m = verdictsOf.get(it);
        if (!m) {
          const all = it.allDies ?? it.dies;
          const vs = waferPatVerdicts(all, defs, it.passBins);
          m = new Map(all.map((x, k) => [x, vs[k].verdict ? PAT_VERDICT_LABEL[vs[k].verdict!] : undefined]));
          verdictsOf.set(it, m);
        }
        return m.get(d);
      });
      return { ...base, level: 'die', kind: 'categorical', cat };
    }
    case 'ring':
    case 'quadrant':
    case 'reticleCell':
    case 'reticleShot': {
      // One definition of every die region (dieRegions.ts): the plot, the Dies table and the rest read the same one.
      const region = DIE_REGIONS[field.builtin];
      const cat = rows.dies.map((d, i) => {
        const it = items[rows.item[i]];
        return region.valueOf(d, { wafer: it.wafer, ringCount: it.ringCount });
      });
      return { ...base, level: 'die', kind: 'categorical', cat };
    }
    default:
      return { ...base, level: 'die', kind: 'categorical', issue: 'Needs a newer version of this tool' };
  }
}

/**
 * Whether a column is a plain quantity: a number from the host's own data (a wafer field such as revenue, or the number of
 * dies), not a measured test, which has its own unit and scale. Such a quantity is written with thousands separators.
 */
const isPlainQuantity = (c: FieldColumn | undefined): boolean => !!c && c.unit === undefined && !c.time && (('meta' in c.field) || ('builtin' in c.field && (c.field.builtin === 'dieCount' || c.field.builtin === 'passDies' || c.field.builtin === 'failDies')));

/**
 * The yield as one value per die, in the dies' own order: 100 where the die passes, 0 where it fails, NaN where it is not
 * judged (partial, edge-excluded, no verdict) — the same rule `yieldCounts` applies, so a mean over a set of dies is
 * exactly the wafer-level figure over those dies. Each judged die weighs 1, so a pooled yield sums passes over dies.
 */
function dieYieldColumn(r: Resolver, like: FieldColumn): FieldColumn {
  const n = r.rows.dies.length;
  const num = new Float64Array(n), weights = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const it = r.items[r.rows.item[i]];
    const { pass, total } = yieldCounts([r.rows.dies[i]], it.passBins);
    num[i] = total > 0 ? (pass / total) * 100 : NaN;
    weights[i] = total;
  }
  return { ...like, level: 'die', num, weights, perDie: true };
}

/**
 * A wafer's count of dies (Passing dies, Failing dies, Dies) as one per counted die, for a plot split by a die field: the
 * dies it does not count have no value, so a cell holds, and adds up, exactly the dies of its ring or bin that it counts.
 */
function dieCountColumn(r: Resolver, like: FieldColumn, which: 'passDies' | 'failDies' | 'dieCount'): FieldColumn {
  const n = r.rows.dies.length;
  const num = new Float64Array(n);
  const passSets = new Map<number, ReadonlySet<number>>();
  for (let i = 0; i < n; i++) {
    if (which === 'dieCount') { num[i] = 1; continue; }
    const k = r.rows.item[i];
    let pass = passSets.get(k);
    if (!pass) { pass = new Set(r.items[k].passBins); passSets.set(k, pass); }
    num[i] = passFailOf(r.rows.dies[i], pass) === (which === 'passDies' ? PASS_FAIL_LABEL.pass : PASS_FAIL_LABEL.fail) ? 1 : NaN;
  }
  return { ...like, level: 'die', num, sums: true, counted: true };
}

/**
 * The cumulative share a probability plot puts the k-th smallest of n values at (k from 0): (k + ½) / n, Hazen's
 * plotting position. It never reaches 0 or 1, so the smallest and largest values have a place on a normal-probability
 * axis, and it puts the median of an odd count at exactly 50%.
 */
export const probabilityPosition = (k: number, n: number): number => (k + 0.5) / n;

// ── combining ─────────────────────────────────────────────────────────────────────────────────────────────

/** One value for a set of numbers. `count` ignores missing values; the rest of an empty set is NaN. */
export function combine(values: readonly number[], how: PlotAggregate): number {
  const v = values.filter(Number.isFinite);
  if (how === 'count') return v.length;
  if (v.length === 0) return NaN;
  switch (how) {
    case 'sum': return v.reduce((a, b) => a + b, 0);
    case 'min': return minOf(v);
    case 'max': return maxOf(v);
    case 'median': {
      const s = [...v].sort((a, b) => a - b);
      const m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    default: return v.reduce((a, b) => a + b, 0) / v.length;
  }
}

/** A way of combining values as a sentence names it: "a maximum", "a yield". */
const AGG_NOUN: Record<PlotAggregate, string> = { mean: 'a mean', median: 'a median', min: 'a minimum', max: 'a maximum', sum: 'a sum', count: 'a count', yield: 'a yield' };

/**
 * Whether a bar chart's bars add up (a count or a sum), so stacking, shares of a total and a cumulative line mean
 * something. With no combine chosen, a bar with no Y field counts, one of a count of dies (passing, failing) sums, and
 * any other takes its mean or its yield, which do not add up. The one rule the chart and the editor both use.
 */
export const barsAddUp = (aggregate: PlotAggregate | undefined, y: PlotField | undefined, splitByDie = false): boolean =>
  aggregate ? aggregate === 'count' || aggregate === 'sum'
    : !y || SUMMED_BUILTINS.has(('builtin' in y && y.builtin) || '') || (splitByDie && !!dieCountOf(y));

/** The fields that are counts of dies, which wafers combine by adding (`FieldColumn.sums`). */
const SUMMED_BUILTINS: ReadonlySet<string> = new Set(['passDies', 'failDies']);

const AGG_WORD: Record<PlotAggregate, string> = { mean: 'Mean', median: 'Median', min: 'Min', max: 'Max', sum: 'Sum', count: 'Count', yield: 'Yield' };

/** The word for a way of combining values: in plain words (for a table of wafers) a mean is an average and a pooled yield is a yield. */
const aggWord = (how: PlotAggregate, plain?: boolean, w?: PlotWords): string => (how === 'yield' && w ? w.rate : plain ? (how === 'mean' ? 'Average' : how === 'yield' ? 'Yield' : AGG_WORD[how]) : AGG_WORD[how]);

// ── the plot ─────────────────────────────────────────────────────────────────────────────────────────────

function axisFor(role: 'x' | 'y', label: string, unit: string | undefined, spec: PlotSpec, values: Iterable<number>, notes: string[], time?: boolean, plain?: boolean, whole?: boolean): ResolvedAxis {
  const a: PlotAxis = spec.axes?.[role] ?? {};
  let scale = a.scale ?? 'linear';
  if (scale === 'log') {
    for (const v of values) if (Number.isFinite(v) && v <= 0) { scale = 'linear'; notes.push(`The ${role.toUpperCase()} axis stays linear: a log axis needs every value above zero`); break; }
  }
  // A date axis is linear: a log scale of days means nothing.
  if (time) scale = 'linear';
  // Values too small to read as plain numbers (a wafer field of 1e-9) keep the exponent notation they always had.
  let big = 0;
  if (plain) for (const v of values) if (Number.isFinite(v) && Math.abs(v) > big) big = Math.abs(v);
  const readable = big >= 0.1;
  return { label: a.label ?? label, unit, scale, min: a.min, max: a.max, reverse: a.reverse, ...(time ? { time: true as const } : {}), ...(plain && readable && !time ? { plainNumbers: true as const } : {}), ...(whole && !time ? { whole: true as const } : {}) };
}

/**
 * The title a plot has until the reader types one, from its field names alone: a plot that cannot be drawn still
 * needs a name in its heading, or the card reads as an empty box with nothing to say what it was for.
 */
/** A label inside a sentence: a plain heading ("Wafer order") in lower case, a name with its own capitals (vth_n_mV, IDS) as it is. */
const inSentence = (label: string): string => (/^[A-Z][a-z]*(?: [a-z]+)*$/.test(label) ? label.toLowerCase() : label);

/** A line's title: over its X, or by range of it when the X is put in ranges (a point is then a range, not one value). */
const lineTitle = (y: string, x: string, inRanges: boolean): string => (inRanges ? `${y} by range of ${x}` : `${y} over ${x}`);

function titleFromSpec(spec: PlotSpec, ctx: PlotContext): string {
  const { chart: mark } = spec;
  const enc = spec.fields ?? {};
  const levels = xFieldsOf(enc.x);
  // A set of tests along X is named by its tests alone, as the drawn plot is: the Test level names nothing more.
  const named = levels.filter(f => !isTestBuiltin(f));
  const x = levels.length ? (named.length ? list(named.map(f => fieldLabel(f, ctx.testDefs, ctx.curation, wordsOf(ctx)))) : undefined) : (mark === 'box' || mark === 'bar') && !isTestSet(enc.y) ? cap(wordsOf(ctx).row.one) : undefined;
  const y = enc.y ? fieldLabel(enc.y, ctx.testDefs, ctx.curation, wordsOf(ctx)) : undefined;
  if ((mark === 'box' || mark === 'bar') && y && !x) return y;
  switch (mark) {
    case 'scatter': return x && y ? `${y} vs ${x}` : 'Scatter';
    case 'histogram': { const v = y ?? (levels[0] ? fieldLabel(levels[0], ctx.testDefs, ctx.curation, wordsOf(ctx)) : undefined); return v ?? 'Histogram'; }
    case 'probability': return y ? `${y}, cumulative` : 'Probability plot';
    case 'control': return y ? `${y} control chart` : 'Control chart';
    case 'goal': return 'Capability goal plot';
    case 'line': return x && y ? lineTitle(y, x, levels.length === 1 && isBinned(levels[0])) : 'Line';
    case 'box': return y && x ? `${y} by ${x}` : 'Box';
    case 'bar': return x ? (y ? `${y} by ${x}` : `${cap((wordsOf(ctx).item ?? wordsOf(ctx).row).many)} by ${x}`) : 'Bar';
    default: return '';
  }
}

function emptyResult(spec: PlotSpec, items: readonly PlotItem[], issues: string[], ctx: PlotContext = {}): ResolvedPlot {
  return {
    spec, issues, notes: [], level: 'die', autoTitle: titleFromSpec(spec, ctx), groups: [''],
    population: { wafers: items.length, dies: items.reduce((n, it) => n + dieTotal(it.dies), 0) },
    ...(ctx.words ? { words: ctx.words } : {}),
    plotted: 0, omitted: [],
  };
}

/** What the cross-field rules need to know of a field: its level, whether it is a number, and whether it is a yield. */
export interface FieldFacts { label: string; level: 'die' | 'wafer'; kind: FieldKind; yield: boolean; dieCount?: boolean }

/** The wafer figures that are counts of dies, which split by a die field are counted die by die. */
const DIE_COUNTS = ['passDies', 'failDies', 'dieCount'] as const;
/** Which count of dies a field is, if it is one. */
export const dieCountOf = (field: PlotField | undefined): typeof DIE_COUNTS[number] | undefined =>
  (field && 'builtin' in field ? DIE_COUNTS.find(b => b === field.builtin) : undefined);

/**
 * Whether the chosen fields can be drawn together, as the reason in two lengths: `long` for the chart card, `short` for the
 * editor's field list, where a choice that would break the plot is greyed with it. ONE function, so the list and the chart
 * can never disagree about what is allowed. Only rules that name two fields are here; a missing field is never a conflict.
 *
 * A yield is passing dies over judged dies, so it can be taken over any set of dies, but it is held per wafer: splitting it
 * by a die-level field (ring, quadrant, bin, die position) needs the verdict per die, which a bar of pooled yield and a line
 * have. Every other chart of it would be one wafer figure pretending to be per die.
 */
export function combinationIssue(
  mark: PlotSpec['chart'],
  f: { x?: FieldFacts; y?: FieldFacts; color?: FieldFacts },
  o: { aggregate?: PlotAggregate; level?: 'die' | 'wafer'; continuousColor?: boolean; words?: PlotWords } = {},
): { long: string; short: string } | undefined {
  const w = o.words ?? WAFER_WORDS;
  const item = w.item ?? WAFER_WORDS.item!;
  const rate = w.rate.toLowerCase();
  const dieOnly = [f.x, o.continuousColor ? undefined : f.color].filter((c): c is FieldFacts => !!c && c.level === 'die');
  const yieldY = !!f.y && f.y.yield && f.y.level === 'wafer';
  const yieldSplits = (mark === 'bar' || mark === 'line') && (o.aggregate === undefined || o.aggregate === 'yield' || o.aggregate === 'mean');
  if (yieldY && dieOnly.length && !yieldSplits) {
    return {
      long: `${f.y!.label} is one figure per ${w.row.one}, and ${dieOnly[0].label} belongs to ${item.many}, so a ${mark} of it cannot be split by ${dieOnly[0].label}. `
        + `A bar chart of ${rate} can (${rate} per ${dieOnly[0].label.toLowerCase()}), or plot a measured value instead`,
      short: `${f.y!.label} is per ${w.row.one}: use a bar or line chart`,
    };
  }
  // A count of dies split by a die field is the dies of each part, so its marks only add up.
  const countY = !!f.y?.dieCount;
  if (countY && dieOnly.length) {
    const split = `${f.y!.label} split by ${dieOnly[0].label}`;
    if (mark !== 'bar' && mark !== 'line' && mark !== 'heatmap') {
      return { long: `${split} is a count of ${item.many}: draw it as a bar, a line or a heatmap`, short: `${f.y!.label} is a count: use a bar, line or heatmap` };
    }
    if (o.aggregate && o.aggregate !== 'sum' && o.aggregate !== 'count') {
      return { long: `${split} is a count of ${item.many}, which adds up: set Combine values by to Automatic or Sum`, short: `${f.y!.label} adds up: combine by sum` };
    }
  }
  const used = [f.x, f.y].filter((c): c is FieldFacts => !!c);
  let level: 'die' | 'wafer' = o.level ?? (used.some(c => c.level === 'die') ? 'die' : 'wafer');
  if (mark === 'bar' && !f.y && dieOnly.length) level = 'die';   // counting dies per wafer and ring is a count of dies
  // A bar, a box or a heatmap cell is one X category, and a wafer's one value belongs to no single ring or bin.
  if (f.x?.level === 'die' && f.x.kind === 'categorical' && level === 'wafer' && (mark === 'bar' || mark === 'box' || mark === 'heatmap') && !yieldY && !countY) {
    return {
      long: `${f.x.label} is per ${item.one}, so it cannot divide a chart with one mark per ${w.row.one}. `
        + `Set One mark per to Automatic, or choose a field with one value for each ${w.row.one}`,
      short: `${f.x.label} is per ${item.one}: this chart has one mark per ${w.row.one}`,
    };
  }
  if (f.color?.level === 'die' && level === 'wafer' && !o.continuousColor && !((yieldY || countY) && (mark === 'bar' || mark === 'line'))) {
    return {
      long: `${f.color.label} is per ${item.one}, so it cannot colour a chart with one mark per ${w.row.one}. `
        + `Plot a measured value (one mark per ${item.one}), or make a bar chart of ${rate}, which can be split by ${f.color.label.toLowerCase()}`,
      short: `${f.color.label} is per ${item.one}: this chart has one mark per ${w.row.one}`,
    };
  }
  return undefined;
}

/**
 * A test is looked up by number and checked by the name the plot was saved with, so a plot made against another test
 * program (or a number edited by hand, its old name left beside it) is never drawn against the wrong measurement. The
 * words say which side each name is from and what to do.
 */
function testNameChanged(tn: number, saved: string, now: string): string {
  return `Test ${tn} was "${saved}" when this chart was saved; in these dies it is "${now}". Choose the test again to plot "${now}"`;
}

/**
 * Why a saved chart cannot be drawn here when none of the tests it names is in this lot — a chart saved with another
 * test program, kept in the reader's charts after a different lot was opened — or `null` when at least one of them is.
 * A test is in this lot when the lot's program declares that number, or its dies hold values for it, and, where the
 * chart recorded the test's name, the name still matches. Every kind of chart, a sweep included, and every place one is
 * listed (My charts, the charts menu) reads this one rule, so the reason is the same wherever the chart is offered.
 * A chart that names no test (yield by split, bins by site) is never caught by it.
 */
export function testsNotInLot(spec: PlotSpec, testDefs: readonly TestDef[], present?: () => ReadonlySet<number>): string | null {
  const named: Array<{ test: number; saved?: string; label?: string }> = [];
  const fromSet = (tests: ReadonlyArray<number | string>, names?: Record<string, string>): void => {
    for (const entry of tests) {
      const expanded = typeof entry === 'number' ? [entry] : expandTestSet({ tests: [entry] }, testDefs).tests;
      // A range that matches nothing in this program names no test here: it stands as written.
      if (!expanded.length) named.push({ test: NaN, label: `tests ${String(entry)}` });
      for (const tn of expanded) named.push({ test: tn, saved: names?.[String(tn)] });
    }
  };
  const visit = (f: unknown): void => {
    if (Array.isArray(f)) { for (const x of f) visit(x); return; }
    if (isBinned(f)) { visit(f.binned); return; }
    if (isTestSet(f)) { fromSet(f.tests, f.names); return; }
    if (!isField(f)) return;
    if ('test' in f) named.push({ test: f.test, saved: f.name });
    else if ('passRate' in f && typeof f.passRate === 'number') named.push({ test: f.passRate, saved: (f as { name?: string }).name });
  };
  const enc = spec.fields ?? {};
  for (const f of [enc.x, enc.y, enc.color, enc.rows, enc.facet]) visit(f);
  for (const c of plotConditions(spec)) visit(c.field);
  for (const s of spec.sweep?.series ?? []) fromSet(s.tests, s.testNames);
  if (!named.length) return null;

  let inLot: ReadonlySet<number> | undefined;
  const here = (t: { test: number; saved?: string }): boolean => {
    if (!Number.isFinite(t.test)) return false;
    const def = testDefs.find(d => d.testNumber === t.test);
    if (def) return !(t.saved && def.name && !sameTestName(t.saved, def.name));
    inLot ??= present?.() ?? new Set<number>();
    return inLot.has(t.test);
  };
  if (named.some(here)) return null;

  // A number this lot uses for another test says which one, so the reader sees it is another program, not a gap.
  const labelOf = (t: { test: number; saved?: string; label?: string }): string => {
    if (t.label) return t.label;
    const now = testDefs.find(d => d.testNumber === t.test)?.name;
    if (t.saved && now) return `${t.saved} (test ${t.test}, which is "${now}" here)`;
    return t.saved ? `${t.saved} (test ${t.test})` : `test ${t.test}`;
  };
  const labels = [...new Set(named.map(labelOf))];
  const shown = labels.length > 3 ? `${labels.slice(0, 3).join(', ')} and ${labels.length - 3} more` : listInWords(labels);
  return labels.length === 1
    ? `This chart’s test is not in this lot: ${shown}. The chart was saved with another test program`
    : `This chart’s tests are not in this lot: ${shown}. The chart was saved with another test program`;
}

// ── rescaling a test ──────────────────────────────────────────────────────────────────────────────────────

/** `(v − offset) / scale` takes a test's value to the rescaled one. */
interface TestScale { offset: number; scale: number }

const NORMALIZE_WORD: Record<PlotNormalize, string> = { limits: 'position in limits', zscore: 'z-score', robust: 'robust z-score' };

/** What a rescaling means, in the words a footnote uses. */
function normalizeNote(how: PlotNormalize, bases: ReadonlySet<'spec' | 'test'>): string {
  if (how === 'limits') {
    const which = bases.size === 1 ? (bases.has('spec') ? 'spec limits' : 'test limits') : 'spec limits, or test limits where a test has no spec';
    return `rescaled to ${which}: 0 is the low limit, 1 the high`;
  }
  return how === 'zscore'
    ? 'rescaled per test: standard deviations from the mean of the values in view'
    : 'rescaled per test: robust standard deviations (1.4826 × median absolute deviation) from the median of the values in view';
}

/**
 * The rescaling of each of `tests` over `dies`, or the reason a test cannot be rescaled (no limits to place it by, no
 * spread to measure in). Read from the population in view, every die of it, before any value is combined.
 */
function testScales(tests: readonly number[], dies: readonly Die[], defs: readonly TestDef[], how: PlotNormalize, nameOf: (tn: number) => string):
  { scales: Map<number, TestScale>; dropped: string[]; bases: Set<'spec' | 'test'> } {
  const scales = new Map<number, TestScale>();
  const dropped: string[] = [];
  const bases = new Set<'spec' | 'test'>();
  for (const tn of tests) {
    if (how === 'limits') {
      const def = defs.find(d => d.testNumber === tn);
      const lim = def && capabilityLimits(def);
      if (!lim) { dropped.push(`${nameOf(tn)} has no low and high limit to place it by`); continue; }
      bases.add(lim.basis);
      scales.set(tn, { offset: lim.lsl, scale: lim.usl - lim.lsl });
      continue;
    }
    const vs: number[] = [];
    for (const d of dies) { const v = testValue(d, tn); if (v !== undefined && Number.isFinite(v)) vs.push(v); }
    if (vs.length < 2) { dropped.push(`${nameOf(tn)} has fewer than two values to measure a spread in`); continue; }
    let offset: number, scale: number;
    if (how === 'zscore') {
      offset = meanOf(vs);
      scale = Math.sqrt(sampleVariance(vs, offset));
    } else {
      offset = medianOf(vs);
      scale = 1.4826 * medianOf(vs.map(v => Math.abs(v - offset)));
    }
    if (!(scale > 0) || !Number.isFinite(scale)) { dropped.push(`${nameOf(tn)} has no spread: its values ${how === 'robust' ? 'are mostly' : 'are all'} the same`); continue; }
    scales.set(tn, { offset, scale });
  }
  return { scales, dropped, bases };
}

/**
 * A test's limits after rescaling, kept only where every test of the set lands the same limit at the same place: rescaled
 * to limits, the low limit of every test is 0, so one line serves them all; a z-score puts each test's limits somewhere
 * different, and a line for one would misstate the others.
 */
function scaledLimits(tests: readonly number[], limitsOfTest: (tn: number) => TestLimits | undefined, scales: ReadonlyMap<number, TestScale>): TestLimits | undefined {
  const out: TestLimits = {};
  for (const k of ['limitLow', 'limitHigh', 'specLow', 'specHigh', 'patLow', 'patHigh'] as const) {
    let at: number | undefined;
    let shared = true;
    for (const tn of tests) {
      const raw = limitsOfTest(tn)?.[k];
      const sc = scales.get(tn);
      if (raw === undefined || !Number.isFinite(raw) || !sc) { shared = false; break; }
      const v = (raw - sc.offset) / sc.scale;
      if (at === undefined) at = v;
      else if (Math.abs(v - at) > 1e-9 * Math.max(1, Math.abs(at))) { shared = false; break; }
    }
    if (shared && at !== undefined) out[k] = at;
  }
  return Object.keys(out).length ? out : undefined;
}

// ── panels ────────────────────────────────────────────────────────────────────────────────────────────────

/** The finite range of the values a mark draws on one axis, or undefined when it has none. */
function markExtent(m: PlotMarks, role: 'x' | 'y'): [number, number] | undefined {
  let vs: number[];
  switch (m.type) {
    case 'scatter': vs = m.points.map(p => (role === 'x' ? p.x : p.y)); break;
    case 'histogram': case 'probability': vs = role === 'x' ? m.values.flat() : []; break;
    case 'box': vs = role === 'y' ? m.cells.flat(2) : []; break;
    case 'bar': vs = role === 'y' ? m.values.flat() : []; break;
    case 'line': vs = role === 'x' ? m.xs : [...m.values.flat(), ...(m.band ? [...m.band.lo.flat(), ...m.band.hi.flat()] : [])]; break;
    case 'control': vs = role === 'x' ? m.xs : [...m.values, m.limits.ucl, m.limits.lcl]; break;
    case 'goal': vs = m.points.map(p => (role === 'x' ? p.x : p.y)); break;
    case 'heatmap': vs = []; break;
  }
  const finite = vs.filter(Number.isFinite);
  return finite.length ? [minOf(finite), maxOf(finite)] : undefined;
}

/**
 * A panel's plot set on the whole plot's colours and axes, and on the population's wafer indices: `items[k]` of the
 * panel is wafer `index[k]` of the population. Group arrays are widened to every colour of the whole, empty where the
 * panel has none of it, so colour g is the same group in every panel.
 */
function alignPanel(r: ResolvedPlot, index: readonly number[], whole: ResolvedPlot): ResolvedPlot {
  if (r.issues.length || !r.marks) return r;
  const gmap = r.groups.map(label => whole.groups.indexOf(label));
  if (gmap.some(g => g < 0)) return r;
  const marks = mapMarks(r.marks, index, gmap, whole.groups.length);
  const wx = whole.marks && markExtent(whole.marks, 'x'), wy = whole.marks && markExtent(whole.marks, 'y');
  return {
    ...r, marks, groups: whole.groups, colorScale: whole.colorScale ?? r.colorScale,
    x: r.x && wx ? { ...r.x, extent: wx } : r.x,
    y: r.y && wy ? { ...r.y, extent: wy } : r.y,
  };
}

/**
 * A plot resolved over part of the population (`items[k]` of the part is wafer `index[k]` of the whole), its units set
 * back on the whole's wafer indices: the one remapping a panel and a filtered plot both need.
 */
function remapUnits(r: ResolvedPlot, index: readonly number[]): ResolvedPlot {
  if (r.issues.length || !r.marks) return r;
  return { ...r, marks: mapMarks(r.marks, index, r.groups.map((_, g) => g), r.groups.length) };
}

/** `m` with each unit's wafer through `index`, and group arrays laid out on `G` colours through `gmap` (empty where none). */
function mapMarks(m: PlotMarks, index: readonly number[], gmap: readonly number[], G: number): PlotMarks {
  const widen = <T>(arr: readonly T[], empty: () => T): T[] => { const out = Array.from({ length: G }, empty); arr.forEach((v, l) => { out[gmap[l]] = v; }); return out; };
  const item = (k: number) => index[k];
  const unitOf = (unit: (u: number) => PlotUnit) => (u: number): PlotUnit => { const x = unit(u); return { ...x, item: item(x.item) }; };
  let marks: PlotMarks;
  switch (m.type) {
    case 'scatter': marks = { type: 'scatter', points: m.points.map(p => ({ ...p, item: item(p.item), group: gmap[p.group] })) }; break;
    case 'histogram': marks = { type: 'histogram', values: widen(m.values, () => []), units: widen(m.units, () => []), unit: unitOf(m.unit) }; break;
    case 'probability': marks = { type: 'probability', values: widen(m.values, () => []), units: widen(m.units, () => []), unit: unitOf(m.unit) }; break;
    case 'box': case 'bar': marks = {
      ...m, cells: widen(m.cells, () => m.categories.map(() => [])), cellUnits: widen(m.cellUnits, () => m.categories.map(() => [])),
      values: widen(m.values, () => m.categories.map(() => NaN)), ...(m.cellCount ? { cellCount: widen(m.cellCount, () => m.categories.map(() => 0)) } : {}), ...(m.yieldDies ? { yieldDies: widen(m.yieldDies, () => m.categories.map(() => 0)) } : {}), categoryItems: m.categoryItems?.map(k => (k >= 0 ? item(k) : k)), unit: unitOf(m.unit),
    }; break;
    case 'line': marks = {
      ...m, values: widen(m.values, () => m.xs.map(() => NaN)), counts: widen(m.counts, () => m.xs.map(() => 0)),
      cellUnits: widen(m.cellUnits, () => m.xs.map(() => [])), unit: unitOf(m.unit),
      ...(m.band ? { band: { lo: widen(m.band.lo, () => m.xs.map(() => NaN)), hi: widen(m.band.hi, () => m.xs.map(() => NaN)) } } : {}),
    }; break;
    case 'control': marks = { ...m, items: m.items.map(item) }; break;
    case 'goal': marks = { type: 'goal', points: m.points.map(p => ({ ...p, group: gmap[p.group] })) }; break;
    case 'heatmap': marks = { ...m, unit: unitOf(m.unit) }; break;
  }
  return marks;
}

/**
 * A plot with `where`: only the dies (or, for a wafer field, the wafers) whose value of the field is one of `values`,
 * resolved as any plot is, its units on the population's wafer indices and its statement saying what was kept. PAT
 * limits stay the whole wafer's.
 */
/**
 * A plot reads only the dies a yield judges: a partial die, or one inside the edge exclusion, is left out
 * (`isYieldEligibleDie`), as every Insights card leaves it out, and the footnote counts them. Each wafer keeps its place
 * with the dies it has left, and its whole die list for PAT, whose limits are the wafer's own.
 */
function resolveEligible(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext): ResolvedPlot {
  let partial = 0, edge = 0;
  const sub = items.map(it => {
    let kept: Die[] | undefined;
    for (let k = 0; k < it.dies.length; k++) {
      const d = it.dies[k];
      if (isYieldEligibleDie(d)) { kept?.push(d); continue; }
      kept ??= it.dies.slice(0, k);
      if (d.partial) partial++; else edge++;
    }
    return kept ? { ...it, dies: kept, allDies: it.allDies ?? it.dies } : it;
  });
  const r = withReferences(resolvePlot(spec, sub, { ...ctx, eligibleOnly: true }));
  return partial + edge > 0 ? { ...r, leftOut: { partial, edge } } : r;
}

/** The values a resolved plot draws along one axis (`markValues`): what a host compares its limits against. */
export const axisValues = (r: ResolvedPlot, role: 'x' | 'y'): number[] => (r.marks ? markValues(r.marks, role).filter(Number.isFinite) : []);

/** The values a plot draws along one axis: bar heights, points, the values in boxes, a histogram's values. */
function markValues(m: PlotMarks, role: 'x' | 'y'): number[] {
  switch (m.type) {
    case 'bar': return role === 'y' ? m.values.flat() : [];
    case 'box': return role === 'y' ? m.cells.flat(2) : [];
    case 'scatter': return m.points.map(p => (role === 'x' ? p.x : p.y));
    case 'line': return role === 'y' ? m.values.flat() : m.xs;
    case 'control': return role === 'y' ? m.values : m.xs;
    case 'histogram': case 'probability': return role === 'x' ? m.values.flat() : [];
    default: return [];
  }
}

/**
 * Each axis's reference lines as values: a typed value as it is, a median or mean worked out over what the whole plot
 * draws on that axis, so every panel shows the same line. One that has nothing to be worked out over is named.
 */
function withReferences(r: ResolvedPlot): ResolvedPlot {
  const notes: string[] = [];
  const resolveAxis = (role: 'x' | 'y'): PlotValueReference[] | undefined => {
    const refs = r.spec.axes?.[role]?.references;
    if (!refs?.length || !r[role]) return undefined;
    let values: number[] | undefined;
    return refs.flatMap((ref): PlotValueReference[] => {
      if (!isStatReference(ref)) return [ref];
      values ??= r.marks ? markValues(r.marks, role).filter(Number.isFinite) : [];
      if (values.length === 0) { notes.push(`No ${ref.stat} line: nothing is drawn along that axis`); return []; }
      return [{ at: ref.stat === 'median' ? medianOf(values) : meanOf(values), label: ref.label ?? ref.stat }];
    });
  };
  // A clipped axis: the robust fence over every value drawn along it, never wider than the values themselves.
  const clipAxis = (role: 'x' | 'y'): ResolvedAxis['clip'] => {
    if (!r.spec.axes?.[role]?.clip || !r[role] || !r.marks) return undefined;
    const values = markValues(r.marks, role).filter(Number.isFinite);
    const fence = robustFence(values);
    if (!fence || values.length === 0) return undefined;
    const lo = Math.max(minOf(values), fence.lo), hi = Math.min(maxOf(values), fence.hi);
    if (!(hi > lo)) return undefined;
    const outside = values.reduce((n, v) => n + (v < lo || v > hi ? 1 : 0), 0);
    return { lo, hi, outside };
  };
  const x = resolveAxis('x'), y = resolveAxis('y');
  const cx = clipAxis('x'), cy = clipAxis('y');
  if (!x && !y && !cx && !cy) return r;
  // Bars coloured by how far they fall short are read against the line the chart draws, when it draws one.
  const refs = r.spec.axes?.y?.references ?? [];
  const i = r.shortfallFrom !== undefined && y?.length === refs.length ? refs.findIndex(isStatReference) : -1;
  const line = refs[i];
  const short = line && isStatReference(line) ? { shortfallFrom: y![i].at, shortfallLine: line.stat } : {};
  const one = (a: ResolvedAxis | undefined, refs: PlotValueReference[] | undefined, clip: ResolvedAxis['clip']) =>
    a && (refs || clip) ? { ...a, ...(refs ? { references: refs } : {}), ...(clip ? { clip } : {}) } : a;
  const axes = <T extends ResolvedPlot>(p: T): T => ({ ...p, x: one(p.x, x, cx), y: one(p.y, y, cy), ...short });
  const out = axes(r);
  if (out.facets) out.facets = out.facets.map(f => ({ ...f, plot: axes(f.plot) }));
  for (const c of [cx, cy]) if (c?.outside) notes.push(`Axis clipped to the robust range: ${c.outside.toLocaleString('en-GB')} value${c.outside === 1 ? '' : 's'} outside it, still counted in every statistic`);
  return notes.length ? { ...out, notes: [...out.notes, ...notes] } : out;
}

/** The unit a condition's numbers are in, for stating its range: a test's own, or a percentage. */
export function conditionUnit(field: PlotField, testDefs?: readonly TestDef[]): string | undefined {
  if (isField(field) && 'test' in field) return testDefs?.find(d => d.testNumber === field.test)?.unit;
  if (isField(field) && 'builtin' in field && (field.builtin === 'yield' || field.builtin === 'radius')) return '%';
  return undefined;
}

/** A number the reader typed into a condition, as typed: in the unit with its prefix (0.4 V as 400 mV), a share as 90%. */
const conditionNumber = (v: number, unit: string | undefined): string => {
  const typed = String(Number(v.toPrecision(6)));
  return unit === '%' ? `${typed}%` : unit ? fmt(v, unit) : typed;
};

/**
 * One condition in words, as the card footnote, the filter band and the editor's summary state it: "Ring is Edge or
 * Middle", "Hard bin is not Bin 1", "Vth from 0.4 V to 0.6 V", "Yield below 90%".
 */
export function conditionText(c: PlotCondition, testDefs?: readonly TestDef[], curation?: Record<string, FacetCuration>, words?: PlotWords): string {
  const label = fieldLabel(c.field, testDefs, curation, words);
  if (c.values) {
    const or = c.values.length < 2 ? c.values.join('') : `${c.values.slice(0, -1).join(', ')} or ${c.values[c.values.length - 1]}`;
    return `${label} is ${c.not ? 'not ' : ''}${or}`;
  }
  const unit = conditionUnit(c.field, testDefs);
  const lo = c.min !== undefined ? conditionNumber(c.min, unit) : undefined;
  const hi = c.max !== undefined ? conditionNumber(c.max, unit) : undefined;
  if (lo !== undefined && hi !== undefined) return `${label} ${c.not ? 'outside' : 'from'} ${lo} to ${hi}`;
  if (lo !== undefined) return `${label} ${c.not ? 'below' : 'at least'} ${lo}`;
  return `${label} ${c.not ? 'above' : 'at most'} ${hi}`;
}

/** What `applyConditions` kept: the items (each with only its kept dies), their places in the input, and counts. */
export interface ConditionsApplied {
  items: PlotItem[];
  /** For each kept item, its index in the items given. */
  index: number[];
  /** The kept dies over all dies, and the kept wafers over all wafers. */
  dies: { kept: number; total: number };
  wafers: { kept: number; total: number };
  /** The filter in words: "only wafers where Split is A; only dies where Ring is Edge". Empty with no conditions. */
  said: string;
  /** Why the conditions cannot be applied (a field the lot lacks, a range on a category); nothing is filtered then. */
  issue?: string;
}

/**
 * Keep the wafers and dies that meet every condition: the one filter rule, for a plot's own filter and the Insights
 * population filter alike. Every condition is judged on the population as given, so a wafer condition (yield below
 * 90%) reads the whole wafer, and die conditions then keep dies inside the wafers kept. A unit with no value for a
 * condition's field meets no condition, negated or not. A kept wafer keeps `allDies` (its whole wafer), so a PAT
 * verdict or a whole-wafer figure is still judged on all of it.
 */
export function applyConditions(conditions: readonly PlotCondition[], items: readonly PlotItem[], ctx: PlotContext = {}): ConditionsApplied {
  const rows = flatten(items);
  const totalDies = rowsDieTotal(rows);
  const none: ConditionsApplied = {
    items: [...items], index: items.map((_, i) => i), said: '',
    dies: { kept: totalDies, total: totalDies }, wafers: { kept: items.length, total: items.length },
  };
  if (conditions.length === 0) return none;
  const waferOk = new Uint8Array(items.length).fill(1), dieOk = new Uint8Array(rows.dies.length).fill(1);
  const waferSaid: string[] = [], dieSaid: string[] = [];
  for (const c of conditions) {
    const col = resolveField(c.field, { items, rows, ctx });
    if (col.issue) return { ...none, issue: col.issue };
    let meets: (i: number) => boolean;
    if (c.values) {
      if (!col.cat) return { ...none, issue: `${col.label} is a number: keep a range of it, not values` };
      // A saved filter on a bin that says "Bin 1" still means that bin when the host has since named its outcomes.
      const names = wordsOf(ctx).outcomeNames;
      const asNamed = (v: string): string => { const n = names ? outcomeOfLabel(WAFER_WORDS, v) : undefined; return n !== undefined && names![n] !== undefined ? names![n] : v; };
      const keep = new Set('builtin' in c.field && c.field.builtin === 'hbin' ? c.values.map(asNamed) : c.values), cat = col.cat;
      meets = i => cat[i] !== undefined && keep.has(cat[i]!) !== !!c.not;
    } else {
      if (!col.num) return { ...none, issue: `${col.label} is a category: keep some of its values, not a range` };
      const num = col.num, lo = c.min ?? -Infinity, hi = c.max ?? Infinity;
      meets = i => Number.isFinite(num[i]) && (num[i] >= lo && num[i] <= hi) !== !!c.not;
    }
    const target = col.level === 'wafer' ? waferOk : dieOk;
    for (let i = 0; i < target.length; i++) if (target[i] && !meets(i)) target[i] = 0;
    (col.level === 'wafer' ? waferSaid : dieSaid).push(conditionText(c, ctx.testDefs, ctx.curation, wordsOf(ctx)));
  }
  const kept = items.map(() => [] as Die[]);
  let keptDies = 0;
  for (let i = 0; i < rows.dies.length; i++) if (dieOk[i] && waferOk[rows.item[i]]) { kept[rows.item[i]].push(rows.dies[i]); keptDies += rows.weight ? rows.weight[i] : 1; }
  const out: PlotItem[] = [], index: number[] = [];
  items.forEach((it, i) => {
    if (!waferOk[i]) return;
    // A wafer kept by wafer conditions alone is kept whole; die conditions keep the wafers that still have dies.
    if (dieSaid.length === 0) { out.push(it); index.push(i); return; }
    if (kept[i].length) { out.push({ ...it, dies: kept[i], allDies: it.allDies ?? it.dies }); index.push(i); }
  });
  const said = [waferSaid.length ? `only ${wordsOf(ctx).row.many} where ${list(waferSaid)}` : '', dieSaid.length ? `only ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many} where ${list(dieSaid)}` : '']
    .filter(Boolean).join('; ');
  return { items: out, index, said, dies: { kept: keptDies, total: totalDies }, wafers: { kept: out.length, total: items.length } };
}

function resolveFiltered(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext): ResolvedPlot {
  const fail = (...issues: string[]) => emptyResult(spec, items, issues, ctx);
  const f = applyConditions(plotConditions(spec), items, ctx);
  if (f.issue) return fail(f.issue);
  if (f.items.length === 0) return fail(`Nothing is left: no ${f.said.replace(/^only /, '').replace(/; only /, ' and ')}`);
  const r = remapUnits(resolvePlot(spec, f.items, { ...ctx, whereApplied: true }), f.index);
  return { ...r, filterNote: f.said };
}

/**
 * A plot with `fields.facet`: the whole plot resolved once over the population, which fixes the colours, the axis ranges
 * and what the footnote states, then one plot per value of the facet field over that part of the population. A wafer
 * field takes whole wafers, a die field each wafer's dies with that value, Test one test of the set. Values are in the
 * order a colour would list them; a unit with no value is left out of every panel and counted.
 */
function resolveFacets(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext): ResolvedPlot {
  const facetField = spec.fields!.facet!;
  const { facet: _facet, ...rest } = spec.fields!;
  const base: PlotSpec = { ...spec, fields: rest };
  const fail = (...issues: string[]) => emptyResult(spec, items, issues, ctx);
  const label = fieldLabel(facetField, ctx.testDefs, ctx.curation, wordsOf(ctx));
  const allDies = items.flatMap(it => it.dies);
  const inner: PlotContext = { ...ctx, inFacet: true, scaleDies: ctx.scaleDies ?? allDies, wholeWafers: ctx.wholeWafers ?? items.length, wholeItems: ctx.wholeItems ?? items, binEdges: ctx.binEdges ?? new Map() };
  const byTest = isTestBuiltin(facetField);
  if (byTest && !isTestSet(spec.fields?.y)) return fail('Test panels need several tests as the values');
  if (byTest && (xFieldsOf(spec.fields?.x).some(isTestBuiltin) || isTestBuiltin(spec.fields?.color))) {
    return fail('Test already divides the panels, so it cannot also be on the X axis or the colour');
  }
  if (xFieldsOf(spec.fields?.x).some(f => sameField(f, facetField)) || (spec.fields?.color && isField(spec.fields.color) && sameField(spec.fields.color, facetField))) {
    return fail(`${label} divides the panels, so on the X axis or the colour as well it would have one value per panel`);
  }
  const whole = resolvePlot(base, items, byTest ? { ...inner, facetByTest: true } : inner);
  const titled = (r: ResolvedPlot): ResolvedPlot => ({ ...r, autoTitle: `${r.autoTitle} · panels by ${label}` });
  if (whole.issues.length || !whole.marks) return titled(whole);

  type Panel = { label: string; items: PlotItem[]; index: number[]; spec: PlotSpec };
  let panels: Panel[] = [];
  const notes: string[] = [];
  if (byTest) {
    const set = whole.setTests;
    if (!set) return fail('Test panels need several tests as the values');
    const identity = items.map((_, i) => i);
    panels = set.tests.map((tn, k) => ({
      label: set.labels[k], items: [...items], index: identity,
      spec: { ...base, fields: { ...rest, y: { test: tn, ...(ctx.testDefs?.find(d => d.testNumber === tn)?.name ? { name: ctx.testDefs!.find(d => d.testNumber === tn)!.name } : {}) } } },
    }));
  } else {
    const rows = flatten(items);
    const col = resolveField(facetField, { items, rows, ctx });
    if (col.issue) return fail(col.issue);
    if (!col.cat) return fail(`${label} is continuous: panels need a category, such as split, ring or site`);
    if (col.level === 'die' && whole.level === 'wafer') return fail(`${label} is per ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).one}, so it cannot divide a chart with one mark per ${wordsOf(ctx).row.one} into panels`);
    const seen: string[] = [];
    for (const v of col.cat) if (v !== undefined && !seen.includes(v)) seen.push(v);
    const order = categoryOrder(facetField, seen, numericCategories(col), wordsOf(ctx));
    if (order.length > PLOT_FACET_LIMIT) return fail(`${label} has ${order.length} values, and a chart draws at most ${PLOT_FACET_LIMIT} panels: choose a field with fewer, or narrow Show`);
    const missing = col.cat.filter(v => v === undefined).length;
    if (missing) notes.push(`${counted(missing, col.level === 'die' ? wordsOf(ctx).item ?? WAFER_WORDS.item! : wordsOf(ctx).row)} with no ${label} value ${missing === 1 ? 'is' : 'are'} in no panel`);
    panels = order.map(value => {
      const sub: PlotItem[] = [], index: number[] = [];
      if (col.level === 'wafer') {
        items.forEach((it, i) => { if (col.cat![i] === value) { sub.push(it); index.push(i); } });
      } else {
        const keep = items.map(() => [] as Die[]);
        for (let i = 0; i < rows.dies.length; i++) if (col.cat![i] === value) keep[rows.item[i]].push(rows.dies[i]);
        items.forEach((it, i) => { if (keep[i].length) { sub.push({ ...it, dies: keep[i], allDies: it.allDies ?? it.dies }); index.push(i); } });
      }
      return { label: value, items: sub, index, spec: base };
    });
  }
  const facets = panels.map(p => ({ label: p.label, plot: alignPanel(resolvePlot(p.spec, p.items, inner), p.index, whole) }));
  const usesPat = whole.usesPat || isPatBuiltin(facetField) || facets.some(f => f.plot.usesPat);
  return { ...titled(whole), notes: [...whole.notes, ...notes], facets, facetLabel: label, ...(usesPat ? { usesPat: true as const } : {}) };
}

/**
 * The colour key of a heatmap. A count or a measured value runs from its lowest cell to its highest; a value rescaled
 * around zero (a z-score, robust or not) runs equally far either side of zero, so zero is always the middle of the key
 * and a cell above average reads differently from one below it.
 */
function heatmapColorScale(label: string, unit: string | undefined, finite: readonly number[], spec: PlotSpec): NonNullable<ResolvedPlot['colorScale']> {
  if (spec.normalize === 'zscore' || spec.normalize === 'robust') {
    const far = Math.max(Math.abs(minOf(finite)), Math.abs(maxOf(finite)));
    if (far > 0) return { label, unit, lo: -far, hi: far, diverging: true };
  }
  // A rating is on a fixed scale, 50% (bad) to 100% (good), as the yield fills elsewhere are: the same yield is always the
  // same colour, so a wafer at 93% does not look alarming because the lot's lowest is 93%.
  if (isRating(spec)) return { label, unit, lo: RATING_FLOOR, hi: 100, rating: true };
  // A position in the limits is on a fixed scale, 0 (the low limit) to 1 (the high), on the signed scale so the centre of
  // the limits is the quiet middle. A value outside the limits widens the key evenly about the centre; it is never clipped.
  if (spec.normalize === 'limits') {
    const out = Math.max(0, -minOf(finite), maxOf(finite) - 1);
    return { label, unit, lo: -out, hi: 1 + out, diverging: true, limits: true };
  }
  let lo = minOf(finite), hi = maxOf(finite);
  // Cells within a hundredth of their mean of each other are noise: the key is at least that wide, so they are not drawn as
  // far apart as the lowest and highest of any other set.
  const mid = (lo + hi) / 2, least = Math.abs(mid) * NEGLIGIBLE_SPREAD;
  if (mid !== 0 && hi - lo < least) { lo = mid - least / 2; hi = mid + least / 2; }
  // A count (no Y: a count of dies; or the count aggregate): none is the quiet colour and more is warmer, from zero.
  if (isCount(spec)) return { label, unit, lo: 0, hi: Math.max(hi, 1), integer: true, counts: true };
  return { label, unit, lo, hi, ...(finite.every(Number.isInteger) ? { integer: true as const } : {}) };
}

/** Whether the value of a plot's cells is a count of dies (a heatmap with no Y, or `aggregate: 'count'`). */
function isCount(spec: PlotSpec): boolean {
  return spec.aggregate === 'count' || (!spec.fields?.y && !spec.aggregate);
}

/** The yield or pass rate (in percent) a rating's key starts at: 0, so every yield has its own place on the key. */
const RATING_FLOOR = 0;

/** Whether the value of a plot's cells is a rating: a yield or a pass rate, where high is good. */
function isRating(spec: PlotSpec): boolean {
  if (spec.aggregate === 'yield') return true;
  return isRatingField(spec.fields?.y);
}

/** Whether a field's values are a rating: a yield or a pass rate, in percent, where high is good. */
function isRatingField(field: unknown): boolean {
  if (!field || typeof field !== 'object') return false;
  return ('builtin' in field && (field as { builtin?: unknown }).builtin === 'yield') || 'passRate' in field;
}

// ── heatmap ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A heatmap: one cell per row and column, coloured by the value combined there. It is the bar chart of its two
 * category fields nested (rows outside, columns inside) laid out as a grid, so every rule a bar has holds here: a set
 * of tests with Test as the rows, rescaling, pass rates, pooled yield, a count of dies when there is no Y, the die
 * filter. The colour key spans the cells' values.
 */
function resolveHeatmap(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext): ResolvedPlot {
  const enc = spec.fields ?? {};
  const fail = (...issues: string[]) => emptyResult(spec, items, issues, ctx);
  const cols = xFieldsOf(enc.x)[0] ?? { builtin: 'wafer' };
  const rows: PlotField | undefined = enc.rows ?? (isTestSet(enc.y) ? { builtin: 'test' } : undefined);
  if (!rows) return fail('Choose a field for the rows: a heatmap has one row per value of it');
  if (sameField(rows, cols)) return fail('The rows and the columns need two different fields');
  const { rows: _rows, ...rest } = enc;
  const bar: PlotSpec = { ...spec, chart: 'bar', fields: { ...rest, x: [rows, cols], color: { none: true } } };
  delete bar.stack; delete bar.sort; delete bar.top; delete bar.cumulative;
  const r = resolvePlot(bar, items, { ...ctx, asHeatmap: true, inFacet: true, whereApplied: ctx.whereApplied });
  if (r.issues.length || !r.marks || r.marks.type !== 'bar') return { ...r, spec };
  const m = r.marks;
  const parts = m.nest?.parts ?? [];
  // Rows come in their field's order already (the outer level); the columns are put in theirs by the one ordering rule,
  // since no single row need hold every column.
  const rowKeys = [...new Set(parts.map(p => p[0]))];
  const colKeys = [...new Set(parts.map(p => p[1]))];
  let colsSorted = categoryOrder(cols, colKeys, colKeys.every(k => PLAIN_NUMBER.test(k)), wordsOf(ctx));
  // Wafers under Group by sit with their group, so a pattern that belongs to a group shows as a block of columns, not as
  // stripes through the lot's order.
  if ('builtin' in cols && cols.builtin === 'wafer' && ctx.groupBy) {
    const groupOf = new Map(items.map(it => [it.label, facetValueOf(it.metadata, ctx.groupBy!, ctx.curation) ?? '']));
    const groupOrder = categoryOrder({ meta: ctx.groupBy }, [...new Set(colsSorted.map(c => groupOf.get(c) ?? ''))], false);
    colsSorted = [...colsSorted].sort((a, b) => groupOrder.indexOf(groupOf.get(a) ?? '') - groupOrder.indexOf(groupOf.get(b) ?? ''));
  }
  const values = rowKeys.map(() => colsSorted.map(() => NaN));
  const cellUnits = rowKeys.map(() => colsSorted.map(() => [] as number[]));
  parts.forEach((p, c) => {
    const ri = rowKeys.indexOf(p[0]), ci = colsSorted.indexOf(p[1]);
    values[ri][ci] = m.values[0][c];
    cellUnits[ri][ci] = m.cellUnits[0][c];
  });
  const finite = values.flat().filter(Number.isFinite);
  const rowLabel = fieldLabel(rows, ctx.testDefs, ctx.curation, wordsOf(ctx)), colLabel = fieldLabel(cols, ctx.testDefs, ctx.curation, wordsOf(ctx));
  return {
    ...r, spec,
    marks: { type: 'heatmap', rows: rowKeys, cols: colsSorted, values, cellUnits, unit: m.unit },
    autoTitle: `${r.y?.label ?? 'Dies'} by ${rowLabel} and ${colLabel}`,
    x: { label: spec.axes?.x?.label ?? colLabel, scale: 'linear' },
    y: { label: spec.axes?.y?.label ?? rowLabel, scale: 'linear' },
    colorScale: finite.length ? heatmapColorScale(r.y?.label ?? 'Count', r.y?.unit, finite, spec) : undefined,
    groups: [''],
  };
}

// ── control chart and goal plot ──────────────────────────────────────────────────────────────────────────

/**
 * An individuals chart: each wafer's value of Y (a test's wafer mean, or another way of combining by `aggregate`; a
 * yield or pass rate as the wafer's own), in order of a wafer field (wafer order unless X says otherwise), with the
 * centre and ±3σ limits of `stats/control.ts` and the Western Electric rules. One series: a wafer field as the colour
 * (or Group by, followed) colours the points by it and leaves the line joined in order.
 */
/** An axis of wafer order names its wafers, so a reader sees W07, not 7. */
function withWaferNames(axis: ResolvedAxis, field: PlotField, items: readonly PlotItem[], w: PlotWords = WAFER_WORDS): ResolvedAxis {
  return 'builtin' in field && field.builtin === 'waferOrder'
    ? { ...axis, label: axis.label === builtinLabel('waferOrder', w) ? cap(w.row.one) : axis.label, names: items.map(it => it.label) }
    : axis;
}

function resolveControl(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext): ResolvedPlot {
  const fail = (...issues: string[]) => emptyResult(spec, items, issues, ctx);
  const enc = spec.fields ?? {};
  if (!enc.y) return fail('Choose a field for the values');
  if (isTestSet(enc.y)) return fail('A control chart follows one value: choose one test');
  const xField: PlotField = (xFieldsOf(enc.x)[0]) ?? { builtin: 'waferOrder' };
  const rows = flatten(items);
  const r: Resolver = { items, rows, ctx };
  const xCol = resolveField(xField, r), yCol = resolveField(enc.y, r);
  const issue = xCol.issue ?? yCol.issue;
  if (issue) return fail(issue);
  if (xCol.level !== 'wafer' || !xCol.num) return fail(`A control chart runs along a ${wordsOf(ctx).row.one} field with a number per ${wordsOf(ctx).row.one}, such as ${wordsOf(ctx).row.one} order or slot, not ${xCol.label}`);
  if (!yCol.num) return fail(`${yCol.label} is a category, not a number, so it cannot be charted`);
  // One value per wafer: a wafer field as it is, a die field combined over the wafer's dies.
  const how: PlotAggregate = spec.aggregate && spec.aggregate !== 'yield' && spec.aggregate !== 'count' ? spec.aggregate : 'mean';
  const per: number[][] = items.map(() => []);
  // A share per die counts as many times as the dies it stands for (a row of a wafer table), so it pools as a yield does.
  const pooled = yCol.level === 'die' && !!yCol.perDie && !!yCol.weights;
  const sumW = new Float64Array(items.length), sumV = new Float64Array(items.length);
  if (yCol.level === 'die') {
    for (let i = 0; i < rows.dies.length; i++) {
      per[rows.item[i]].push(yCol.num[i]);
      const w = yCol.weights?.[i] ?? 0;
      if (pooled && w > 0 && Number.isFinite(yCol.num[i])) { sumW[rows.item[i]] += w; sumV[rows.item[i]] += yCol.num[i] * w; }
    }
  }
  const valueOf = (i: number) => (yCol.level === 'wafer' ? yCol.num![i] : pooled ? (sumW[i] > 0 ? sumV[i] / sumW[i] : NaN) : combine(per[i], yCol.perDie ? 'mean' : how));
  const order = items.map((_, i) => i).filter(i => Number.isFinite(xCol.num![i]) && Number.isFinite(valueOf(i)))
    .sort((a, b) => xCol.num![a] - xCol.num![b] || a - b);
  const omitted = items.length - order.length;
  if (order.length < 3) return fail(`A control chart needs at least three ${wordsOf(ctx).row.many} with a value`);
  const values = order.map(valueOf), xs = order.map(i => xCol.num![i]);
  const limits = individualsLimits(values, spec.baseline)!;
  const violations = westernElectric(values, limits);
  const label = yCol.perDie || yCol.level === 'wafer' ? yCol.label : `${AGG_WORD[how]} ${yCol.label}`;
  const notes: string[] = [];
  // The points coloured by a wafer field: the line stays one series in order, so a pattern that belongs to a group shows as a colour.
  let groups = [''], group: number[] | undefined, colorLabel: string | undefined;
  const c = enc.color;
  const colorField: PlotField | undefined = c === undefined || 'none' in c ? undefined : 'follow' in c ? (ctx.groupBy ? { meta: ctx.groupBy } : undefined) : c;
  if (colorField) {
    const col = resolveField(colorField, r);
    if (col.issue) notes.push(col.issue);
    else if (col.level !== 'wafer' || !col.cat) notes.push(`The points are coloured by a ${wordsOf(ctx).row.one} field: ${col.label} is not one, so they are not coloured`);
    else {
      const seen: string[] = [];
      for (const i of order) { const v = col.cat[i]; if (v !== undefined && !seen.includes(v)) seen.push(v); }
      groups = categoryOrder(colorField, seen, numericCategories(col), wordsOf(ctx));
      group = order.map(i => (col.cat![i] === undefined ? -1 : groups.indexOf(col.cat![i]!)));
      colorLabel = col.label;
    }
  }
  const ruled = violations.length
    ? `${violations.length} point${violations.length === 1 ? '' : 's'} break${violations.length === 1 ? 's' : ''} a Western Electric rule (${[...new Set(violations.flatMap(v => v.rules))].sort().map(n => `${n}: ${CONTROL_RULE_TEXT[n]}`).join('; ')})`
    : 'no point breaks a Western Electric rule';
  return {
    spec, issues: [], notes, level: 'wafer',
    marks: { type: 'control', xs, values, items: order, limits, violations, ...(group ? { group } : {}) },
    autoTitle: `${label} control chart`,
    x: withWaferNames(axisFor('x', xCol.label, xCol.unit, spec, xs, notes, xCol.time, isPlainQuantity(xCol)), xField, items, wordsOf(ctx)),
    y: { ...axisFor('y', label, yCol.unit, spec, values, notes, yCol.time, isPlainQuantity(yCol)), limits: !yCol.perDie && yCol.level === 'die' && (how === 'mean' || how === 'median') ? yCol.limits : undefined },
    groups, colorLabel,
    aggregation: `individuals chart: centre the mean of ${limits.baseline === values.length ? 'all' : `the first ${limits.baseline}`} ${wordsOf(ctx).row.many}, limits ±3σ with σ the average moving range / 1.128; ${ruled}`,
    population: { wafers: items.length, dies: rowsDieTotal(rows) },
    ...(ctx.words ? { words: ctx.words } : {}),
    plotted: values.length,
    omitted: omitted ? [{ field: yCol.label, count: omitted }] : [],
  };
}

/**
 * A capability goal plot: each test with both limits (the set on Y, or every one), and each colour group, as its mean's
 * offset from the centre of its limit window and its overall standard deviation, both as shares of the window. A test
 * on the left or right is off-centre; one high up is too wide. Ppk = (½ − |x|) / (3y), so a line of equal Ppk is a
 * triangle, drawn by the chart for Ppk 1 and 1.33.
 */
function resolveGoal(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext): ResolvedPlot {
  const fail = (...issues: string[]) => emptyResult(spec, items, issues, ctx);
  const defs = ctx.testDefs ?? [];
  const enc = spec.fields ?? {};
  let tests: TestDef[];
  if (!enc.y) tests = defs.filter(isParametricTest);
  else if (isTestSet(enc.y)) { const want = new Set(expandTestSet(enc.y, defs).tests); tests = defs.filter(d => want.has(d.testNumber)); }
  else if ('test' in enc.y) tests = defs.filter(d => d.testNumber === (enc.y as { test: number }).test);
  else return fail('A goal plot shows tests: choose tests, or leave the values empty for every test with both limits');
  tests = tests.filter(d => isParametricTest(d) && capabilityLimits(d) !== undefined);
  if (tests.length === 0) return fail('No test here has both a low and a high limit to set a goal by');
  // The colour divides the dies into groups, each a capability of its own; a followed colour is the Group by, never a wafer each.
  const rows = flatten(items);
  const r: Resolver = { items, rows, ctx };
  const c = enc.color;
  const colorField: PlotField | undefined = c === undefined || 'follow' in c ? (ctx.groupBy ? { meta: ctx.groupBy } : undefined) : 'none' in c ? undefined : c;
  let groups = [''];
  let groupOf: (i: number) => number = () => 0;
  if (colorField) {
    const col = resolveField(colorField, r);
    if (col.issue) return fail(col.issue);
    if (!col.cat) return fail(`${col.label} is continuous: colour a goal plot by a category such as split`);
    const at = (i: number) => (col.level === 'die' ? col.cat![i] : col.cat![rows.item[i]]);
    const seen: string[] = [];
    for (let i = 0; i < rows.dies.length; i++) { const v = at(i); if (v !== undefined && !seen.includes(v)) seen.push(v); }
    groups = categoryOrder(colorField, seen, numericCategories(col), wordsOf(ctx));
    groupOf = i => { const v = at(i); return v === undefined ? -1 : groups.indexOf(v); };
  }
  const byGroup: Die[][] = groups.map(() => []);
  for (let i = 0; i < rows.dies.length; i++) { const g = groupOf(i); if (g >= 0) byGroup[g].push(rows.dies[i]); }
  const points: GoalPoint[] = [];
  byGroup.forEach((dies, g) => {
    for (const f of buildCapabilityFigures([{ dies }], tests)) {
      if (!f.hasSpec || f.lsl === undefined || f.usl === undefined || !(f.stdOverall > 0) || f.ppk === null) continue;
      const w = f.usl - f.lsl;
      points.push({ x: (f.mean - (f.lsl + f.usl) / 2) / w, y: f.stdOverall / w, group: g, testNumber: f.testNumber, label: f.label, ppk: f.ppk, n: f.n, basis: f.limitBasis ?? 'test' });
    }
  });
  if (points.length === 0) return fail('No test has values with a spread to place');
  const notes: string[] = [];
  return {
    spec, issues: [], notes, level: 'die',
    marks: { type: 'goal', points },
    autoTitle: colorField ? `Capability goal plot · by ${fieldLabel(colorField, defs, ctx.curation)}` : 'Capability goal plot',
    x: axisFor('x', 'Mean offset from the centre of the limits', undefined, spec, points.map(p => p.x), notes),
    y: axisFor('y', 'Standard deviation', undefined, spec, points.map(p => p.y), notes),
    groups, colorLabel: colorField ? fieldLabel(colorField, defs, ctx.curation) : undefined,
    aggregation: `each test's mean offset and standard deviation over its dies, as shares of its limit window (spec limits where it has both, else test limits); triangles: Ppk 1 and 1.33`,
    population: { wafers: items.length, dies: rowsDieTotal(rows) },
    ...(ctx.words ? { words: ctx.words } : {}),
    plotted: points.length,
    omitted: [],
  };
}

/**
 * A title in sentence case: after its first word, a plain word with a capital ("Yield by Split", "Mean Pass rate") is
 * written small ("Yield by split", "Mean pass rate"). A name in `keep` (a test's: Fmax, IDS) and a word with capitals of
 * its own (PartType, PAT) keep theirs.
 */
export function sentenceTitle(title: string, keep: readonly string[]): string {
  const names = [...new Set(keep.filter((k) => k && title.includes(k)))].sort((a, b) => b.length - a.length);
  const held: string[] = [];
  let t = title;
  for (const k of names) t = t.split(k).join(`\u0000${held.push(k) - 1}\u0001`);
  t = t.split(' ').map((w, i) => (i > 0 && /^[A-Z][a-z]+[,:]?$/.test(w) ? w.toLowerCase() : w)).join(' ');
  return t.replace(/\u0000(\d+)\u0001/g, (_m, n: string) => held[Number(n)]);
}

/** Resolves `spec` over `items`. Never throws for a plot that cannot be drawn: it returns the reasons. */
export function resolvePlot(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext = {}): ResolvedPlot {
  const core = resolvePlotCore(spec, items, ctx);
  // The automatic title in sentence case, the tests' names as written.
  const r = { ...core, autoTitle: sentenceTitle(core.autoTitle, (ctx.testDefs ?? []).map((d) => d.name)) };
  return ctx.populationLabel && !ctx.inFacet ? { ...r, populationLabel: ctx.populationLabel } : r;
}

function resolvePlotCore(spec: PlotSpec, items: readonly PlotItem[], ctx: PlotContext = {}): ResolvedPlot {
  const versionIssue = plotIssue(spec);
  if (versionIssue) return emptyResult(spec, items, [versionIssue], ctx);
  const fail = (...issues: string[]) => emptyResult(spec, items, issues, ctx);
  // Checked once, on the whole population, before the plot is split by its filter or its panels.
  if (!ctx.eligibleOnly) {
    const elsewhere = testsNotInLot(spec, ctx.testDefs ?? [], () => {
      const dies = items.flatMap(it => it.dies);
      return new Set(dies.length ? testsPresent(dies, 'values') : []);
    });
    if (elsewhere) return fail(elsewhere);
  }
  // A sweep reads runs of tests, not fields: the sweep panel draws it, and the callers branch on the mark first.
  if (spec.chart === 'sweep') return fail('A sweep is drawn by the sweep panel');
  if (!ctx.eligibleOnly) return resolveEligible(spec, items, ctx);
  if (!ctx.whereApplied && plotConditions(spec).length) return resolveFiltered(spec, items, ctx);
  if (spec.fields?.facet && !ctx.inFacet) return resolveFacets(spec, items, ctx);
  if (spec.chart === 'control') return resolveControl(spec, items, ctx);
  if (spec.chart === 'goal') return resolveGoal(spec, items, ctx);
  if (spec.chart === 'heatmap' && !ctx.asHeatmap) return resolveHeatmap(spec, items, ctx);

  const mark = spec.chart;
  const enc = spec.fields ?? {};
  const defs = ctx.testDefs ?? [];
  const origDies = items.flatMap(it => it.dies);
  const notes: string[] = [];

  // A set of tests on Y: the population is read once per test (see `Resolver.melt`), after the set is checked against
  // this population and, when the values are rescaled, after each test's scale is read from it.
  const setField = isTestSet(enc.y) ? enc.y : undefined;
  if (isTestSet(enc.x) || isTestSet(enc.color)) return fail('A set of tests can only be the values (Y) of a chart');
  if (spec.normalize && mark === 'scatter') return fail('Rescaling applies to the values of a box, bar, line or histogram, not to a scatter');
  if (setField && mark === 'scatter') return fail('A scatter chart draws one value against another: choose one test for each axis, or a box, bar, line or histogram to show several tests');
  const nameOfTest = (tn: number) => defs.find(d => d.testNumber === tn)?.name || setField?.names?.[String(tn)] || `Test ${tn}`;
  let melt: Resolver['melt'];
  let scales: Map<number, TestScale> | undefined;
  let bases = new Set<'spec' | 'test'>();
  let source: readonly PlotItem[] = items;
  if (setField) {
    const { tests: named, problems } = expandTestSet(setField, defs);
    if (problems.length) return fail(...problems);
    const present = new Set(origDies.length ? testsPresent(origDies, 'values') : []);
    const absent: string[] = [];
    let tests: number[] = [];
    for (const tn of named) {
      const def = defs.find(d => d.testNumber === tn);
      const saved = setField.names?.[String(tn)];
      if (def && saved && def.name && !sameTestName(saved, def.name)) return fail(testNameChanged(tn, saved, def.name));
      if (setField.passRate) {
        // A pass rate needs the test's definition, and test limits when it is judged by them.
        if (!def) { absent.push(saved ? `${saved} (test ${tn})` : `test ${tn}`); continue; }
        if (passKindOf(def, setField.judge) === 'spec' && def.limitLow === undefined && def.limitHigh === undefined) { absent.push(`${nameOfTest(tn)} (no test limits)`); continue; }
        tests.push(tn);
        continue;
      }
      if (def && !isParametricTest(def)) { absent.push(`${nameOfTest(tn)} (pass/fail, no value)`); continue; }
      if (!present.has(tn)) { absent.push(saved ? `${saved} (test ${tn})` : `test ${tn}`); continue; }
      tests.push(tn);
    }
    if (tests.length === 0) return fail(`None of these tests has ${setField.passRate ? 'a verdict to judge' : 'values'} in these dies${absent.length ? `: ${absent.join(', ')}` : ''}`);
    if (setField.passRate && spec.normalize) return fail('A pass rate is a share of dies, not a measured value: it cannot be rescaled');
    if (tests.length * origDies.length > TEST_SET_VALUE_LIMIT) {
      const most = Math.max(1, Math.floor(TEST_SET_VALUE_LIMIT / Math.max(1, origDies.length)));
      return fail(`${tests.length} tests over ${origDies.length.toLocaleString('en-GB')} dies is ${(tests.length * origDies.length).toLocaleString('en-GB')} values, more than one chart draws (${TEST_SET_VALUE_LIMIT.toLocaleString('en-GB')}): choose at most ${most} tests, or show fewer wafers`);
    }
    if (absent.length) notes.push(`Left out, with no values here: ${absent.join(', ')}`);
    if (spec.normalize) {
      const got = testScales(tests, ctx.scaleDies ?? origDies, defs, spec.normalize, nameOfTest);
      if (got.scales.size === 0) return fail(...got.dropped);
      if (got.dropped.length) notes.push(`Left out: ${got.dropped.join('; ')}`);
      tests = tests.filter(tn => got.scales.has(tn));
      scales = got.scales;
      bases = got.bases;
    } else if (!setField.passRate) {
      const units = [...new Set(tests.map(tn => defs.find(d => d.testNumber === tn)?.unit).filter((u): u is string => !!u))];
      if (units.length > 1) return fail(`These tests are measured in different units (${units.join(', ')}): rescale them to compare them on one axis`);
    }
    const names = tests.map(nameOfTest);
    const labels = names.map((n, k) => (names.indexOf(n) !== names.lastIndexOf(n) ? `${n} · ${tests[k]}` : n));
    const pseudo: PlotItem[] = [];
    const realOf: number[] = [], testOf: number[] = [];
    tests.forEach((_, t) => items.forEach((it, i) => { pseudo.push(it); realOf.push(i); testOf.push(t); }));
    melt = { realOf: Int32Array.from(realOf), testOf: Int32Array.from(testOf), tests, labels };
    source = pseudo;
  }
  const realItem = (i: number) => (melt ? melt.realOf[i] : i);

  const rows = flatten(source);
  const r: Resolver = { items: source, rows, ctx, melt };

  const givenX = xFieldsOf(enc.x);
  if (givenX.length > 1 && mark !== 'box' && mark !== 'bar') return fail('Nested categories need a box or bar chart: choose one field for X');
  if (givenX.length > PLOT_X_LEVELS) return fail(`At most ${PLOT_X_LEVELS} fields can be nested on X`);
  if (givenX.some((f, i) => givenX.findIndex(g => sameField(f, g)) !== i)) return fail('A field can be only one level of the categories');
  const xFields: PlotField[] = givenX.length ? givenX : (mark === 'box' || mark === 'bar') ? [{ builtin: setField ? 'test' : 'wafer' }] : [];
  /** The one X of a chart that takes one; the outer level of nested categories. */
  const xField: PlotField | undefined = xFields[0];
  const xHasTest = xFields.some(isTestBuiltin);
  const yField: PlotField | undefined = enc.y;
  /** A histogram and a probability plot read one field of values, and take no X. */
  const valuesOnly = mark === 'histogram' || mark === 'probability';
  const valueField = valuesOnly ? (yField ?? xField) : yField;

  // Required roles.
  if (mark === 'scatter' || mark === 'line') {
    if (!xField) return fail('Choose a field for X');
    if (!yField) return fail('Choose a field for Y');
  }
  if (mark === 'box' && !yField) return fail('Choose a field for Y');
  if (mark === 'histogram' && !valueField) return fail('Choose a field to count');
  if (mark === 'probability' && !valueField) return fail('Choose the values to plot');

  // A line runs along ranges by their middles, so a field put in ranges can be its X.
  const xCols = valuesOnly ? [] : xFields.map(f => resolveField(f, r)).map(c => (mark === 'line' && c.mid && !c.issue ? { ...c, kind: 'numeric' as const, num: c.mid, unit: c.midUnit, cat: undefined } : c));
  const xCol: FieldColumn | undefined = xCols[0];
  let yCol = valueField ? resolveField(valueField, r) : undefined;

  // Rescaling: each test on its own, read over every die in view, before anything is combined.
  if (spec.normalize && yCol && !yCol.issue) {
    if (!melt) {
      if (!('test' in yCol.field) || !yCol.num) return fail('Rescaling applies to a measured test: choose a test for the values');
      const tn = yCol.field.test;
      const got = testScales([tn], ctx.scaleDies ?? rows.dies, defs, spec.normalize, () => yCol!.label);
      if (got.scales.size === 0) return fail(...got.dropped);
      scales = got.scales;
      bases = got.bases;
    }
    const testAt = (row: number) => (melt ? melt.tests[melt.testOf[rows.item[row]]] : (yCol!.field as { test: number }).test);
    const num = new Float64Array(yCol.num!.length);
    for (let i = 0; i < num.length; i++) { const sc = scales!.get(testAt(i))!; num[i] = (yCol.num![i] - sc.offset) / sc.scale; }
    const tests = melt ? melt.tests : [testAt(0)];
    const base = melt ? (tests.length > 3 ? `${tests.length} tests` : list(melt.labels)) : yCol.label;
    // One test's limits are its column's (PAT included, on one wafer); a set's are each test's definition.
    const own = yCol.limits;
    const limitsOfTest = melt ? (tn: number) => limitsOf(defs.find(d => d.testNumber === tn)) : () => own;
    yCol = { ...yCol, num, unit: undefined, limits: scaledLimits(tests, limitsOfTest, scales!), label: `${base} (${NORMALIZE_WORD[spec.normalize]})` };
  } else if (melt && yCol && !yCol.issue && !isPassRateSet(yCol.field)) {
    yCol = { ...yCol, label: melt.tests.length > 3 ? `${melt.tests.length} tests` : list(melt.labels) };
  }

  // A role that needs a number cannot take a category: say so, and where the category does belong.
  const needsNumber: Array<[string, FieldColumn | undefined]> = mark === 'scatter' || mark === 'line' ? [['X', xCol], ['Y', yCol]]
    : mark === 'histogram' ? [['to count', yCol]] : mark === 'probability' ? [['values', yCol]] : mark === 'box' || mark === 'bar' ? [['Y', yCol]] : [];
  for (const [role, col] of needsNumber) {
    if (col && !col.issue && col.kind === 'categorical' && !col.num) {
      return fail(`${col.label} is a category, not a number, so it cannot be ${role === 'to count' ? 'the field a histogram counts' : role === 'values' ? 'the values of a probability plot' : `the ${role} of a ${mark}`}. `
        + `Use it as the X of a bar or box chart (one bar per ${col.label.toLowerCase()}), or as the colour`);
    }
  }

  // Colour. A set of tests is divided by test: on X, or else on the colour, which a followed colour gives way to.
  const colorSpec: PlotColor | undefined =
    setField && !xHasTest && !ctx.facetByTest && (enc.color === undefined || 'follow' in enc.color) ? { builtin: 'test' } : enc.color;
  if (setField && !xHasTest && !ctx.facetByTest && !isTestBuiltin(colorSpec)) return fail('Put Test on the X axis or the colour, so each test is drawn on its own');
  let colorCol: FieldColumn | undefined;
  let followWafer = false;
  let followMeta: string | undefined;
  if (colorSpec === undefined || ('follow' in colorSpec)) {
    if (ctx.groupBy) followMeta = ctx.groupBy;
    else if ((ctx.wholeWafers ?? items.length) > 1) followWafer = true;
  } else if (!('none' in colorSpec)) {
    colorCol = resolveField(colorSpec, r);
  }
  if (followMeta) colorCol = resolveField({ meta: followMeta }, r);
  if (followWafer) colorCol = resolveField({ builtin: 'wafer' }, r);
  // A colour that follows the tab is quietly absent where nothing has that field.
  if (colorCol?.issue && (colorSpec === undefined || 'follow' in colorSpec)) colorCol = undefined;

  const issues = [...xCols.map(c => c.issue), yCol?.issue, colorCol?.issue].filter((s): s is string => !!s);
  // A measured value or a wafer figure colours a scatter on a gradient; a lot field with numbers in it (temperature,
  // slot) is a handful of values and colours as a category. Everywhere else a colour is a category.
  const continuous = !!colorCol && colorCol.kind === 'numeric' && !('meta' in colorCol.field);
  if (continuous && mark !== 'scatter') {
    issues.push(`${colorCol!.label} is continuous, so it can colour a scatter but not a ${mark}: colour by a category such as ${wordsOf(ctx).row.one}, split or ${wordsOf(ctx).outcome.value.toLowerCase()}`);
  }
  if (issues.length) return fail(...issues);

  // Level.
  const used = [...xCols, yCol].filter((c): c is FieldColumn => !!c);
  let level: 'die' | 'wafer' = spec.level ?? (used.some(c => c.level === 'die') ? 'die' : 'wafer');
  const dieOnly = [...xCols, continuous ? undefined : colorCol].filter((c): c is FieldColumn => !!c && c.level === 'die');
  const facts = (c: FieldColumn | undefined): FieldFacts | undefined =>
    c && { label: c.label, level: c.level, kind: c.kind, yield: !!c.weights, dieCount: c.level === 'wafer' && !!dieCountOf(c.field) };
  // Of nested categories, the finest level is the one the rules are about: a per-die level makes the plot per die.
  const conflict = combinationIssue(mark, { x: facts(xCols.find(c => c.level === 'die') ?? xCol), y: facts(yCol), color: facts(colorCol) }, { words: wordsOf(ctx), aggregate: spec.aggregate, level: spec.level, continuousColor: continuous });
  if (conflict) return fail(conflict.long);
  // Counting dies per wafer and ring is a count of dies, not of wafers.
  if (mark === 'bar' && !yCol && dieOnly.length) level = 'die';
  if (yCol && yCol.level === 'wafer' && yCol.weights && dieOnly.length) {
    // The verdict per die, so the yield can be pooled over any set of dies.
    yCol = dieYieldColumn(r, yCol);
    level = 'die';
  }
  const countOf = yCol?.level === 'wafer' ? dieCountOf(yCol.field) : undefined;
  if (yCol && countOf && dieOnly.length) {
    // A wafer's count split by a die field (a ring, a bin) is the dies of that ring or bin: each counted die one, added up.
    yCol = dieCountColumn(r, yCol, countOf);
    level = 'die';
  }
  if (level === 'die' && yCol?.weights && !yCol.perDie && !dieOnly.length) level = 'wafer';
  // A pass rate is a share of dies: a die's own 0 or 100 drawn as a point, a box or a histogram says nothing.
  if (yCol && 'passRate' in yCol.field && level === 'die' && mark !== 'bar' && mark !== 'line') {
    return fail(`${yCol.label} is a share of ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many}: draw it as a bar or a line, or with one mark per ${wordsOf(ctx).row.one} (each ${wordsOf(ctx).row.one}'s pass rate)`);
  }

  // With a set of tests the population is read once per test, so a wafer-level unit is one wafer for one test.
  const nUnits = level === 'die' ? rows.dies.length : source.length;
  const itemOf = (u: number) => (level === 'die' ? rows.item[u] : u);
  // The dies a whole-wafer unit's value is made from (`PlotUnit.dies`), worked out for a wafer when a mark of it is opened.
  const measured = new Map<number, readonly Die[]>();
  let diesWithY: Die[][] | undefined;
  const measuredDies = (i: number): readonly Die[] => {
    const hit = measured.get(i);
    if (hit) return hit;
    const it = source[i];
    let out: readonly Die[] = it.dies;
    const yb = yCol && 'builtin' in yCol.field ? yCol.field.builtin : undefined;
    if (yb === 'passDies' || yb === 'failDies') {
      const pass = new Set(it.passBins), want = yb === 'passDies' ? PASS_FAIL_LABEL.pass : PASS_FAIL_LABEL.fail;
      out = it.dies.filter(d => passFailOf(d, pass) === want);
    } else if (yCol && yCol.level === 'wafer' && yCol.weights) {
      // A yield: passing dies over tested dies, so the tested dies.
      out = it.dies.filter(d => yieldCounts([d], it.passBins).total > 0);
    } else if (yCol && yCol.level === 'die' && yCol.num) {
      // A die value combined per wafer (a test's mean, a pass rate): the dies that have one.
      if (!diesWithY) {
        diesWithY = source.map(() => []);
        for (let k = 0; k < yCol.num.length; k++) if (Number.isFinite(yCol.num[k])) diesWithY[rows.item[k]].push(rows.dies[k]);
      }
      out = diesWithY[i];
    }
    measured.set(i, out);
    return out;
  };
  const unitInfo = (u: number): PlotUnit => (level === 'die'
    ? { item: realItem(itemOf(u)), die: rows.dies[u] }
    : { item: realItem(itemOf(u)), dies: measuredDies(itemOf(u)) });

  // A column as one value per unit. A die-level numeric column at wafer level is aggregated per wafer.
  const aggHow: PlotAggregate = spec.aggregate && spec.aggregate !== 'yield' ? spec.aggregate : 'mean';
  const numAt = (c: FieldColumn): Float64Array => {
    if (!c.num) throw new Error('numeric field expected');
    if (c.level === level) return c.num;
    if (c.level === 'wafer') { const out = new Float64Array(nUnits); for (let u = 0; u < nUnits; u++) out[u] = c.num[itemOf(u)]; return out; }
    const per: number[][] = source.map(() => []);
    for (let i = 0; i < c.num.length; i++) per[rows.item[i]].push(c.num[i]);
    return Float64Array.from(per, v => combine(v, aggHow));
  };
  /**
   * A category column as one number per unit, with the label each number stands for, in the order the labels first appear.
   * A unit with no value is −1, or takes the label `missing` when one is given. Grouping by these numbers rather than by the
   * labels matters on a large lot, where a text key per die is most of a chart's time. A wafer's label is read once.
   */
  const codesAt = (c: FieldColumn, missing?: string): { code: Int32Array; labels: string[] } => {
    if (c.cat && c.level === 'die' && level === 'wafer') throw new Error('a per-die category cannot be used at wafer level');
    // A wafer's value on each of its dies: read by the die's wafer. Everything else has one value per unit already.
    const perWafer = c.level === 'wafer' && level === 'die';
    const nums = c.cat ? undefined : perWafer ? c.num! : numAt(c);
    const labelOf = (i: number): string | undefined =>
      (nums ? (Number.isFinite(nums[i]) ? fmtExact(nums[i]) : undefined) : c.cat![i]) ?? missing;
    const labels: string[] = [];
    const known = new Map<string, number>();
    const read = (i: number): number => {
      const t = labelOf(i);
      if (t === undefined) return -1;
      let k = known.get(t);
      if (k === undefined) { k = labels.length; labels.push(t); known.set(t, k); }
      return k;
    };
    const code = new Int32Array(nUnits);
    if (perWafer) {
      const UNREAD = -2;
      const ofWafer = new Int32Array(source.length).fill(UNREAD);
      for (let u = 0; u < nUnits; u++) {
        const w = rows.item[u];
        if (ofWafer[w] === UNREAD) ofWafer[w] = read(w);
        code[u] = ofWafer[w];
      }
    } else for (let u = 0; u < nUnits; u++) code[u] = read(u);
    return { code, labels };
  };
  const weightAt = (c: FieldColumn): Float64Array | undefined => (c.weights && c.level === level ? c.weights : undefined);

  // Colour groups.
  let groups = [''];
  let groupOf = new Int32Array(nUnits);
  let colorLabel: string | undefined;
  let colorValues: Float64Array | undefined;
  if (colorCol && continuous) {
    colorLabel = colorCol.label;
    colorValues = numAt(colorCol);
  } else if (colorCol) {
    colorLabel = colorCol.label;
    const { code, labels } = codesAt(colorCol, FACET_NONE_VALUE);
    groups = categoryOrder(colorCol.field, labels, numericCategories(colorCol), wordsOf(ctx));
    const rank = labels.map(t => groups.indexOf(t));
    for (let u = 0; u < nUnits; u++) groupOf[u] = rank[code[u]];
  }

  const omittedBy = new Map<string, number>();
  const omit = (label: string, dies = 1) => omittedBy.set(label, (omittedBy.get(label) ?? 0) + dies);
  /** A unit with no Y value: reported as missing, unless Y is a count that simply does not count that die. */
  const omitY = (u: number, dies = 1) => { if (!yCol!.counted) omit(labelAt(yCol!, u), dies); };
  /** The field a unit's missing value is reported against: for a set of tests, the unit's own test. */
  const labelAt = (c: FieldColumn, u: number) => (c.labelOf ? c.labelOf(level === 'die' ? rows.item[u] : u) : c.label);
  const unitNoun = level === 'die' ? (wordsOf(ctx).item ?? WAFER_WORDS.item!).many : wordsOf(ctx).row.many;

  let marks: PlotMarks;
  let xAxis: ResolvedAxis | undefined, yAxis: ResolvedAxis | undefined;
  let aggregation: string | undefined;
  let correlation: ResolvedPlot['correlation'];
  let colorScale: ResolvedPlot['colorScale'];
  let shortfallFrom: number | undefined;
  let fitNotes: string[] | undefined;
  let plotted = 0;
  const groupCount = groups.length;

  const perWaferNote = (c: FieldColumn) => (c.level === 'die' && level === 'wafer' ? `${AGG_WORD[aggHow].toLowerCase()} of ${c.label} per ${wordsOf(ctx).row.one}` : undefined);

  if (mark === 'scatter') {
    const xs = numAt(xCol!), ys = numAt(yCol!);
    const points: PlotPoint[] = [];
    for (let u = 0; u < nUnits; u++) {
      if (!Number.isFinite(xs[u])) { omit(xCol!.label); continue; }
      if (!Number.isFinite(ys[u])) { omitY(u); continue; }
      if (colorValues && !Number.isFinite(colorValues[u])) { omit(colorCol!.label); continue; }
      points.push({ x: xs[u], y: ys[u], group: groupOf[u], item: itemOf(u), die: level === 'die' ? rows.dies[u] : undefined, ...(colorValues ? { value: colorValues[u] } : {}) });
    }
    plotted = points.length;
    if (colorValues && points.length) {
      const vs = points.map(p => p.value!);
      // A yield or pass rate takes the rating scale on its fixed key, as a heatmap of it does: the same yield is the same
      // colour in every chart.
      colorScale = isRatingField(spec.fields?.color)
        ? { label: colorCol!.label, unit: colorCol!.unit, lo: RATING_FLOOR, hi: 100, rating: true }
        : { label: colorCol!.label, unit: colorCol!.unit, lo: minOf(vs), hi: maxOf(vs) };
    }
    // A fitted line per colour (one for the population with a single colour or a gradient), and y = x where the axes
    // measure one quantity.
    let fits: PlotFit[] | undefined;
    if (spec.fit) {
      const byGroup = colorValues ? [points] : Array.from({ length: groupCount }, (_, g) => points.filter(p => p.group === g));
      fits = byGroup.flatMap((ps, g) => { const f = fitLine(ps.map(p => p.x), ps.map(p => p.y), spec.fit!); return f ? [{ group: g, ...f }] : []; });
      const same = (xCol!.unit ?? '') === (yCol!.unit ?? '');
      fitNotes = fits.map(f => {
        const who = groupCount > 1 && !colorValues ? `${groups[f.group] || '(none)'}: ` : '';
        // A minus sign, not a hyphen, as the intercept has.
        const s4 = +f.slope.toPrecision(4);
        const mag = `${s4 < 0 ? '−' : ''}${fmtExact(Math.abs(s4))}`;
        const slope = same ? mag : `${mag} ${yCol!.unit ?? ''}/${xCol!.unit ?? ''}`.trim();
        const sign = f.intercept < 0 ? '−' : '+';
        return `${who}y = ${slope} x ${sign} ${fmt(Math.abs(f.intercept), yCol!.unit)}, R² ${f.r2.toFixed(3)}, n ${f.n.toLocaleString('en-GB')}`;
      });
    }
    let identity = false;
    if (spec.identity) {
      if ((xCol!.unit ?? '') !== (yCol!.unit ?? '')) notes.push(`y = x is left off: ${xCol!.label} and ${yCol!.label} are in different units`);
      else identity = true;
    }
    marks = { type: 'scatter', points, ...(fits?.length ? { fits } : {}), ...(identity ? { identity: true as const } : {}) };
    // How strongly the two go together, stated rather than left to the eye: Pearson's r over every point drawn, the rule
    // the correlation matrix uses, so the two cannot disagree about a pair.
    correlation = pearsonOfPairs(points);
    xAxis = axisFor('x', xCol!.label, xCol!.unit, spec, points.map(p => p.x), notes, xCol!.time, isPlainQuantity(xCol));
    yAxis = axisFor('y', yCol!.label, yCol!.unit, spec, points.map(p => p.y), notes, yCol!.time, isPlainQuantity(yCol));
    // Points of several splits or lots pooled into one cloud: a trend across them may be the groups' offset, not the
    // relationship (Simpson's paradox). Not when the colour or the panels already divide by the field.
    if (!ctx.inFacet) {
      const dividing = [colorCol?.field, spec.fields?.facet].flatMap(f => (f && 'meta' in f ? [f.meta] : []));
      const mixed = mixedFieldLabels(items.map(it => ({ metadata: it.metadata, dieCount: dieTotal(it.dies) })), { curation: ctx.curation, exclude: dividing });
      if (mixed.length) notes.push(`${mixedFieldsWarning(mixed, 'trend', wordsOf(ctx).row.many)} Colour or panel by it, or keep one value with Only ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many} where`);
    }
    aggregation = [perWaferNote(xCol!), perWaferNote(yCol!),
      fits?.length ? `${spec.fit === 'orthogonal' ? 'orthogonal (Deming) fit' : 'least-squares fit of Y on X'} per ${groupCount > 1 && !colorValues ? 'colour' : 'plot'}` : undefined]
      .filter(Boolean).join('; ') || undefined;
  } else if (mark === 'histogram') {
    const vs = numAt(yCol!);
    const values: number[][] = Array.from({ length: groupCount }, () => []);
    const units: number[][] = Array.from({ length: groupCount }, () => []);
    for (let u = 0; u < nUnits; u++) {
      if (!Number.isFinite(vs[u])) { omitY(u); continue; }
      values[groupOf[u]].push(vs[u]); units[groupOf[u]].push(u); plotted++;
    }
    marks = { type: 'histogram', values, units, unit: unitInfo };
    xAxis = axisFor('x', yCol!.label, yCol!.unit, spec, values.flat(), notes, yCol!.time, isPlainQuantity(yCol));
    const percent = spec.histNorm === 'percent';
    yAxis = { label: percent ? (groupCount > 1 ? `Share of each colour's ${unitNoun}` : `Share of ${unitNoun}`) : 'Count', scale: 'linear', ...(percent ? { unit: '%' } : {}), ...(percent ? {} : { whole: true as const }), ...(spec.axes?.y?.label ? { label: spec.axes.y.label } : {}) };
    if (spec.normalCurve && xAxis.scale === 'log') notes.push('The normal curve is left off a log axis, where a normal distribution is not the shape its bars would follow');
    aggregation = [perWaferNote(yCol!), spec.normalCurve && xAxis.scale !== 'log' ? `curve: the normal distribution with ${groupCount > 1 ? "each colour's" : 'the'} mean and standard deviation` : undefined].filter(Boolean).join('; ') || undefined;
  } else if (mark === 'probability') {
    // Each group's values in order, the unit behind each kept beside it so a point can name its die.
    // Each group's units sorted by value: a plain index sort, no pair per value, since a lot can hold millions of them.
    const vs = numAt(yCol!);
    const units: number[][] = Array.from({ length: groupCount }, () => []);
    for (let u = 0; u < nUnits; u++) {
      if (!Number.isFinite(vs[u])) { omitY(u); continue; }
      units[groupOf[u]].push(u); plotted++;
    }
    for (const g of units) g.sort((a, b) => vs[a] - vs[b]);
    const values = units.map(g => g.map(u => vs[u]));
    marks = { type: 'probability', values, units, unit: unitInfo };
    xAxis = axisFor('x', yCol!.label, yCol!.unit, spec, values.flat(), notes, yCol!.time, isPlainQuantity(yCol));
    const linear = spec.probabilityAxis === 'linear';
    yAxis = { label: spec.axes?.y?.label ?? 'Cumulative share', scale: 'linear' };
    aggregation = [perWaferNote(yCol!), `each ${level === 'die' ? 'die' : 'wafer'} at (rank − ½) / n of its ${groupCount > 1 ? 'group' : 'population'}${linear ? '' : ', on a normal-probability scale'}`].filter(Boolean).join('; ');
  } else if (mark === 'line') {
    const xs = numAt(xCol!), ys = numAt(yCol!);
    const xsSeen = new Set<number>();
    const cells = new Map<string, number[]>();
    const cellUnitsMap = new Map<string, number[]>();
    for (let u = 0; u < nUnits; u++) {
      if (!Number.isFinite(xs[u])) { omit(xCol!.label); continue; }
      if (!Number.isFinite(ys[u])) { omitY(u); continue; }
      xsSeen.add(xs[u]);
      const k = `${groupOf[u]}|${xs[u]}`;
      (cells.get(k) ?? cells.set(k, []).get(k)!).push(ys[u]); plotted++;
      (cellUnitsMap.get(k) ?? cellUnitsMap.set(k, []).get(k)!).push(u);
    }
    const xsSorted = [...xsSeen].sort((a, b) => a - b);
    // A count split by a die field adds its dies up, as a bar of it does.
    const dieSum = level === 'die' && !!yCol!.sums;
    const how = spec.aggregate ?? (dieSum ? 'sum' : 'mean');
    const values = Array.from({ length: groupCount }, (_, g) => xsSorted.map(x => {
      const cell = cells.get(`${g}|${x}`);
      return cell ? combine(cell, how === 'yield' ? 'mean' : how) : NaN;
    }));
    const counts = Array.from({ length: groupCount }, (_, g) => xsSorted.map(x => cells.get(`${g}|${x}`)?.length ?? 0));
    const lineUnits = Array.from({ length: groupCount }, (_, g) => xsSorted.map(x => cellUnitsMap.get(`${g}|${x}`) ?? []));
    // The spread of the values combined at each X: a band round a mean or a median, never round a pass rate, whose
    // values are 0 and 100 and whose spread says nothing about the rate.
    let band: { lo: number[][]; hi: number[][] } | undefined;
    const spread = spec.spread;
    if (spread) {
      if (yCol!.perDie) return fail(`A band shows how values spread, and ${yCol!.label} is a share of passing dies, not a value: leave the band off`);
      if (how !== 'mean' && how !== 'median') return fail(`A band goes round a mean or a median, not ${AGG_NOUN[how]}`);
      const tByDf = new Map<number, number>();   // Student's t for the 95% interval, once per degrees of freedom
      const at = (g: number, x: number, k: number): [number, number] => {
        const cell = (cells.get(`${g}|${x}`) ?? []).filter(Number.isFinite);
        if (cell.length === 0) return [NaN, NaN];
        if (spread === 'minmax') return [minOf(cell), maxOf(cell)];
        if (spread === 'iqr') { const sorted = cell.sort((a, b) => a - b); return [quantile(sorted, 0.25), quantile(sorted, 0.75)]; }
        if (cell.length < 2) return [NaN, NaN];
        const m = cell.reduce((a, b) => a + b, 0) / cell.length;
        const sd = Math.sqrt(sampleVariance(cell, m));
        let t = 1;
        if (spread === 'ci95') { t = tByDf.get(cell.length - 1) ?? tQuantileTwoSided(0.05, cell.length - 1); tByDf.set(cell.length - 1, t); }
        const half = spread === 'sd' ? sd : t * sd / Math.sqrt(cell.length);
        return [values[g][k] - half, values[g][k] + half];
      };
      const lo = values.map(() => [] as number[]), hi = values.map(() => [] as number[]);
      values.forEach((_, g) => xsSorted.forEach((x, k) => { const [l, h] = at(g, x, k); lo[g].push(l); hi[g].push(h); }));
      band = { lo, hi };
    }
    marks = { type: 'line', xs: xsSorted, values, counts, cellUnits: lineUnits, unit: unitInfo, ...(band ? { band } : {}) };
    xAxis = axisFor('x', xCol!.label, xCol!.unit, spec, xsSorted, notes, xCol!.time, isPlainQuantity(xCol));
    const yAgg = how === 'yield' ? 'mean' : how;
    yAxis = axisFor('y', yCol!.perDie || (dieSum && how === 'sum') ? yCol!.label : `${aggWord(yAgg, ctx.plain, wordsOf(ctx))} ${ctx.plain ? yCol!.label.toLowerCase() : yCol!.label}`, yCol!.unit, spec, values.flat(), notes, yCol!.time, isPlainQuantity(yCol));
    const of = unitNoun;
    const bandWords = { sd: `± 1 standard deviation of the ${of}`, ci95: `the mean's 95% confidence interval (Student's t, n = ${of})`, iqr: `the quartiles of the ${of}`, minmax: `the range of the ${of}` } as const;
    // An X put in ranges is said to be: a point is a range, at its middle, not one value of the measurement.
    const binnedX = isBinned(xCol!.field) ? xCol!.field : undefined;
    const perX = binnedX
      ? `in each of ${xsSorted.length} ranges of ${xCol!.label} (${(binnedX.by ?? 'count') === 'width' ? 'equal widths' : `about the same number of ${of} in each`}), drawn at the middle of the range`
      : `per ${yCol!.perDie ? inSentence(xCol!.label) : xCol!.label}`;
    aggregation = (yCol!.perDie ? `${ctx.plain ? `passing ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many} ÷ tested ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many}` : 'passing dies over judged dies'}, ${perX}` : `${aggWord(yAgg, ctx.plain, wordsOf(ctx)).toLowerCase()} of ${yCol!.label} ${perX}`)
      + (spread ? `; band: ${bandWords[spread]} ${binnedX ? 'in each range' : `at each ${inSentence(xCol!.label)}`}` : '');
  } else {
    // box and bar: one category per value of X, or per combination of the values of nested X levels, outer first.
    const levels: Array<{ code: Int32Array; labels: string[]; rank: number[] }> = [];
    for (const xc of xCols) {
      const isCoordinate = 'builtin' in xc.field && (xc.field.builtin === 'x' || xc.field.builtin === 'y');
      if (xc.kind === 'numeric' && xc.level === 'die' && !isCoordinate) return fail(`${xc.label} is continuous, so a ${mark} cannot have one ${mark === 'bar' ? 'bar' : 'box'} per value; use a scatter or line, or choose a categorical X such as wafer, ring or bin`);
      const { code, labels } = codesAt(xc);
      const sorted = new Map(categoryOrder(xc.field, labels, numericCategories(xc), wordsOf(ctx)).map((t, i) => [t, i]));
      levels.push({ code, labels, rank: labels.map(t => sorted.get(t)!) });
    }
    // Each unit's category: its place in `found`, or −1 − k when it has no value at level k (the outermost such level).
    const catOf = new Int32Array(nUnits);
    const found: Array<{ codes: number[]; firstUnit: number }> = [];
    const known = new Map<number, number>();
    for (let u = 0; u < nUnits; u++) {
      let key = 0, missing = -1;
      for (let k = 0; k < levels.length; k++) {
        const c = levels[k].code[u];
        if (c < 0) { missing = k; break; }
        key = key * levels[k].labels.length + c;
      }
      if (missing >= 0) { catOf[u] = -1 - missing; continue; }
      let ci = known.get(key);
      if (ci === undefined) { ci = found.length; known.set(key, ci); found.push({ codes: levels.map(l => l.code[u]), firstUnit: u }); }
      catOf[u] = ci;
    }
    const inOrder = found.map((_, i) => i).sort((a, b) => {
      for (let k = 0; k < levels.length; k++) { const d = levels[k].rank[found[a].codes[k]] - levels[k].rank[found[b].codes[k]]; if (d) return d; }
      return 0;
    });
    const placeOf = new Int32Array(found.length);
    inOrder.forEach((f, i) => { placeOf[f] = i; });
    const tuples = inOrder.map(f => found[f].codes.map((c, k) => levels[k].labels[c]));
    const categories = tuples.map(t => t.join(' · '));
    /** The first unit of each category, by its label: the wafer behind a wafer's own bar. */
    const firstUnitOf = new Map(inOrder.map((f, i) => [categories[i], found[f].firstUnit]));

    const wantsCount = mark === 'bar' && !yCol;
    // A unit that stands for several dies (a row of a wafer table) counts, adds and weighs that many times.
    const uw = level === 'die' ? rows.weight : undefined;
    let how: PlotAggregate = spec.aggregate ?? (wantsCount ? 'count' : yCol?.weights ? 'yield' : yCol?.sums ? 'sum' : 'mean');
    if (how === 'yield' && !yCol?.weights) return fail(`${wordsOf(ctx).rate} as a combination needs ${wordsOf(ctx).rate} as the Y field`);
    if (mark === 'box' && how === 'count') return fail('A box plot needs a measured field for Y');
    // The mean of a share of passing dies over dies that stand for several is the pooled yield.
    if (uw && how === 'mean' && yCol?.perDie && yCol.weights) how = 'yield';

    const ys = yCol ? numAt(yCol) : undefined;
    const ws = yCol ? weightAt(yCol) : undefined;
    const cells: number[][][] = Array.from({ length: groupCount }, () => categories.map(() => []));
    const cellUnits: number[][][] = Array.from({ length: groupCount }, () => categories.map(() => []));
    const cellCount = uw ? Array.from({ length: groupCount }, () => categories.map(() => 0)) : undefined;
    for (let u = 0; u < nUnits; u++) {
      const w = uw ? uw[u] : 1;
      if (catOf[u] < 0) { omit(xCols[-1 - catOf[u]].label, w); continue; }
      const ci = placeOf[catOf[u]];
      if (ys && !Number.isFinite(ys[u]) ) { omitY(u, w); continue; }
      if (cellCount) cellCount[groupOf[u]][ci] += w;
      // A count adds the dies a unit stands for; a sum adds its value that many times.
      cells[groupOf[u]][ci].push(ys && how !== 'count' ? (how === 'sum' ? ys[u] * w : ys[u]) : w);
      cellUnits[groupOf[u]][ci].push(u);
      plotted += w;
    }
    /** The judged dies behind a set of units: what a yield divides by. None when each unit is a rate of its own. */
    const weightOf = (units: readonly number[]): number => (ws ? units.reduce((a, u) => a + ws[u], 0) : 0);
    const values = cells.map((row, g) => row.map((cell, c) => {
      if (cell.length === 0) return NaN;
      if (how === 'yield') {
        const units = cellUnits[g][c], total = weightOf(units);
        return total > 0 ? cell.reduce((a, v, i) => a + v * ws![units[i]], 0) / total : NaN;
      }
      return combine(cell, uw && how === 'count' ? 'sum' : how);
    }));

    // A wafer table's rows are one unit each, so the dies behind a yield come from its weights, not from the units.
    const yieldDies = how === 'yield' ? cellUnits.map(row => row.map(weightOf)) : undefined;

    // Rearrangements: categories by value, the first few kept, the colours stacked or as shares, a cumulative line.
    const adds = mark === 'bar' && (how === 'count' || how === 'sum');
    // Stacking puts colours one on another: with one colour there is nothing to stack, and each bar is its own value, so
    // its values, its axis and its label stay those of an unstacked bar. The one rule every use below reads.
    const stacked = groupCount > 1 ? spec.stack : undefined;
    if (spec.stack && !stacked) notes.push(`${spec.stack === 'percent' ? 'Stacked to 100%' : 'Stacked'} needs a colour: with one colour each bar shows its own value`);
    if (spec.stack && mark !== 'bar') return fail('Only a bar chart stacks its colours');
    if (spec.stack && !adds) return fail(`Stacking adds the colours' values, which means something for a count or a sum, not ${AGG_NOUN[how]}: combine by count or sum, or draw the colours side by side`);
    // Each condition said on its own, so the message names the one that is not met.
    if (spec.cumulative && !adds) return fail(`A cumulative line adds the bars up, which means something for a count or a sum, not ${AGG_NOUN[how]}: combine by count or sum`);
    if (spec.cumulative && spec.sort !== 'value') return fail('A cumulative line needs Order: Largest first');
    if (spec.barNorm === 'percent' && !adds) return fail(`A share of each colour's total means something for a count or a sum, not ${AGG_NOUN[how]}: combine by count or sum`);
    if (spec.barNorm === 'percent' && spec.stack) return fail('Bars are either stacked or each colour\'s share of its own total, not both');
    // Each colour as shares of its own total, over every category (before any are left out), so groups of different
    // sizes compare; categories are then sorted by their summed shares, so a large group does not set the order alone.
    if (spec.barNorm === 'percent' && adds) {
      for (let g = 0; g < groupCount; g++) {
        const total = values[g].reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);
        values[g] = values[g].map(v => (Number.isFinite(v) && total > 0 ? (v / total) * 100 : NaN));
      }
    }
    if ((spec.sort || spec.top) && xCols.length > 1) return fail('Sorting by value and keeping the top categories need one category field on X');
    // A category's value over all its colours: added up for counts and sums (and shares), else combined over every unit
    // in it as one cell would be (a pass rate pooled over every group's judged dies), so the order is the whole's.
    const totalOf = (c: number): number => {
      if (mark === 'box') { const all = cells.flatMap(row => row[c]); return all.length ? combine(all, 'median') : NaN; }
      if (adds || spec.barNorm === 'percent') {
        let t = 0, any = false;
        for (const row of values) if (Number.isFinite(row[c])) { t += row[c]; any = true; }
        return any ? t : NaN;
      }
      const all = cells.flatMap(row => row[c]);
      if (all.length === 0) return NaN;
      if (how === 'yield') {
        const units = cellUnits.flatMap(row => row[c]), total = weightOf(units);
        return total > 0 ? all.reduce((a, v, i) => a + v * ws![units[i]], 0) / total : NaN;
      }
      return combine(all, how);
    };
    // Read by an order by value, a stack and a cumulative line (which needs that order); a large lot's dies are not added up again for the rest.
    const totals = spec.sort || stacked ? categories.map((_, c) => totalOf(c)) : categories.map(() => NaN);
    let order = categories.map((_, c) => c);
    // Missing values last, whichever way.
    if (spec.sort === 'value') order.sort((a, b) => (Number.isFinite(totals[b]) ? totals[b] : -Infinity) - (Number.isFinite(totals[a]) ? totals[a] : -Infinity));
    if (spec.sort === 'ascending') order.sort((a, b) => (Number.isFinite(totals[a]) ? totals[a] : Infinity) - (Number.isFinite(totals[b]) ? totals[b] : Infinity));
    const grand = totals.reduce((a, t) => a + (Number.isFinite(t) ? t : 0), 0);
    if (spec.top && spec.top < order.length) {
      notes.push(`Showing the first ${spec.top} of ${order.length} ${xCols[0].label.toLowerCase()} values${spec.sort === 'value' ? ', largest first' : spec.sort === 'ascending' ? ', smallest first' : ''}`);
      order = order.slice(0, spec.top);
    }
    const pick = <T>(arr: readonly T[]) => order.map(c => arr[c]);
    categories.splice(0, categories.length, ...pick(categories));
    for (let g = 0; g < groupCount; g++) { cells[g] = pick(cells[g]); cellUnits[g] = pick(cellUnits[g]); values[g] = pick(values[g]); if (cellCount) cellCount[g] = pick(cellCount[g]); if (yieldDies) yieldDies[g] = pick(yieldDies[g]); }
    const shownTotals = pick(totals);
    if (tuples.length) tuples.splice(0, tuples.length, ...pick(tuples));
    if (stacked === 'percent') {
      for (let g = 0; g < groupCount; g++) values[g] = values[g].map((v, c) => (Number.isFinite(v) && shownTotals[c] > 0 ? (v / shownTotals[c]) * 100 : NaN));
    }
    let running = 0;
    const cumulative = spec.cumulative && grand > 0 ? shownTotals.map(t => { running += Number.isFinite(t) ? t : 0; return (running / grand) * 100; }) : undefined;

    // A wafer is its own category, so a click on it can open that wafer: the item behind each label. Only when the wafer
    // is the whole category; a nested one (a ring within a wafer) is part of a wafer, and a click selects its dies.
    const isWafer = xCols.length === 1 && 'builtin' in xCols[0].field && xCols[0].field.builtin === 'wafer';
    const categoryItems = isWafer ? categories.map(c => firstUnitOf.get(c)!) : undefined;
    const nest = xCols.length > 1 ? { levels: xCols.map(c => c.label), parts: tuples } : undefined;
    marks = {
      type: mark === 'box' ? 'box' : 'bar', categories, cells, cellUnits, unit: unitInfo, values, ...(cellCount ? { cellCount } : {}), ...(yieldDies ? { yieldDies } : {}),
      categoryItems: categoryItems?.map(u => realItem(level === 'die' ? rows.item[u] : u)),
      ...(nest ? { nest } : {}), ...(stacked ? { stack: stacked } : {}), ...(cumulative ? { cumulative } : {}),
      ...(mark === 'bar' && level === 'die' && yCol?.perDie ? { passFail: yCol.failSide?.some(v => v !== 0) ? { failSide: yCol.failSide } : {} } : {}),
    };
    // Bars coloured by their own value (`colorBars`): a key on the scale the value calls for, as a heatmap's cells take;
    // or a yield's bars against the yield of every bar together (passing over judged dies, the one pooled rule).
    if (mark === 'bar' && spec.colorBars && !stacked) {
      const finite = values.flat().filter(Number.isFinite);
      if (spec.colorBars === 'value' && finite.length) colorScale = heatmapColorScale(yCol?.label ?? 'Count', yCol?.unit, finite, spec);
      else if (spec.colorBars === 'shortfall' && how === 'yield' && yCol?.weights && yCol.num) {
        let sw = 0, sv = 0;
        for (let i = 0; i < yCol.num.length; i++) {
          const w = yCol.weights[i], v = yCol.num[i];
          if (w > 0 && Number.isFinite(v)) { sw += w; sv += v * w; }
        }
        if (sw > 0) shortfallFrom = sv / sw;
      }
    }
    const perWhat = list(xCols.map(c => c.label.toLowerCase()));
    xAxis = { label: spec.axes?.x?.label ?? xCols.map(c => c.label).join(' › '), scale: 'linear' };
    if (mark === 'bar') {
      const word = how === 'count' ? 'Count' : aggWord(how, ctx.plain, wordsOf(ctx));
      // The mean of the Yield field is an average of the wafers' yields, each wafer once, and is named so.
      const waferMean = how === 'mean' && 'builtin' in yCol!.field && yCol!.field.builtin === 'yield';
      const rateWord = wordsOf(ctx).rate.toLowerCase();
      const base = wantsCount ? `Count of ${unitNoun}` : how === 'yield' ? ('passRate' in yCol!.field ? yCol!.label : wordsOf(ctx).rate)
        : waferMean ? `Average of ${wordsOf(ctx).row.one} ${rateWord}s`
        // A count of dies added up across wafers is still that count: "Failing dies", not "Sum Failing dies".
        : how === 'sum' && yCol!.sums ? yCol!.label : `${word} ${yCol!.label}`;
      const percent = stacked === 'percent';
      const shares = spec.barNorm === 'percent';
      const what = wantsCount ? unitNoun : base.toLowerCase();
      const ylabel = percent ? `Share of each ${xCols[0].label.toLowerCase()}'s ${what}`
        : shares ? (groupCount > 1 ? `Share of each ${colorLabel ? colorLabel.toLowerCase() : 'colour'}'s ${what}` : `Share of ${what}`) : base;
      // A stack's axis spans each category's total, not its colours one by one.
      const spanValues = percent ? [0, 100] : stacked ? shownTotals.filter(Number.isFinite) : values.flat();
      yAxis = axisFor('y', ylabel, percent || shares || how === 'yield' ? '%' : (how === 'count' ? undefined : yCol?.unit), spec, spanValues, notes, undefined,
        !(percent || shares || how === 'yield') && (how === 'count' || isPlainQuantity(yCol)), how === 'count' && !(percent || shares));
      // Each colour scaled by its own total reads as "where this colour's values are", not "what this bar is made of": say so.
      const sharesNote = shares && groupCount > 1 ? `each ${colorLabel ? colorLabel.toLowerCase() : 'colour'} adds up to 100% across the bars` : undefined;
      const howNote = wantsCount ? undefined
        : how === 'yield' ? `passing ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many} ÷ tested ${(wordsOf(ctx).item ?? WAFER_WORDS.item!).many}, per ${perWhat}`
        : waferMean ? `average of ${wordsOf(ctx).row.one} ${rateWord}s, each ${wordsOf(ctx).row.one} once, per ${perWhat}`
        : `${word.toLowerCase()} of ${yCol!.label}${yCol!.level === 'die' && level === 'wafer' ? ` per ${wordsOf(ctx).row.one}` : ''} per ${perWhat}`;
      aggregation = [howNote, sharesNote].filter(Boolean).join('; ') || undefined;
    } else {
      yAxis = axisFor('y', yCol!.label, yCol!.unit, spec, cells.flat(2), notes, yCol!.time, isPlainQuantity(yCol));
      aggregation = perWaferNote(yCol!);
    }
  }

  // The limits of a measured test, on the axis that measures it. A value combined by sum or count, a yield or a
  // wafer figure has no limits to compare with, so nothing is drawn against it.
  const measuresTest = (c: FieldColumn | undefined, how?: PlotAggregate): TestLimits | undefined =>
    c && !c.perDie && (how === undefined || how === 'mean' || how === 'median' || how === 'min' || how === 'max') ? c.limits : undefined;
  const aggUsed = spec.aggregate ?? 'mean';
  if (xAxis && (mark === 'scatter' || mark === 'line')) xAxis.limits = measuresTest(xCol);
  if (yAxis && mark !== 'histogram') yAxis.limits = measuresTest(yCol, mark === 'scatter' || mark === 'box' ? undefined : aggUsed);
  if (valuesOnly && xAxis) xAxis.limits = measuresTest(yCol);

  const title = (): string => {
    const y = yCol?.label;
    // Nested categories are named together; a Test level names nothing the values do not already.
    const named = xCols.filter(c => !isTestBuiltin(c.field));
    const x = mark === 'box' || mark === 'bar' ? (named.length ? list(named.map(c => c.label)) : undefined) : xCol?.label;
    const core = mark === 'scatter' ? `${y} vs ${x}`
      : mark === 'histogram' ? `${y}`
      : mark === 'probability' ? `${y}, cumulative`
      : mark === 'line' ? lineTitle(y!, x!, !!xCol && isBinned(xCol.field))
      : !x ? `${y}`
      : mark === 'box' ? `${y} by ${x}`
      : y ? `${y} by ${x}` : `${cap((wordsOf(ctx).item ?? wordsOf(ctx).row).many)} by ${x}`;
    return colorLabel && colorCol && !xFields.some(f => sameField(colorCol!.field, f)) && !isTestBuiltin(colorCol.field) ? `${core} · by ${colorLabel}` : core;
  };

  // Values the value filter excluded from the tests this plot reads: said in the footnote, never silent.
  const excludedFields: Array<{ field: string; count: number }> = [];
  let excludedSet: string | undefined;
  const read: Array<{ field: string; test: number }> = melt ? melt.tests.map((tn, k) => ({ field: melt!.labels[k], test: tn })) : [];
  for (const col of new Set([...xCols, melt ? undefined : yCol, colorCol])) if (col && 'test' in col.field) read.push({ field: col.label, test: col.field.test });
  for (const { field, test: tn } of read) {
    let count = 0;
    for (const d of origDies) if (excludedValue(d, tn) !== undefined) { count++; excludedSet ??= limitSetName(excludedBy(d)!); }
    if (count > 0) excludedFields.push({ field, count });
  }

  // A wafer-level comparison, where the plot divides wafers by a wafer field: the plotted test's wafer means per group.
  let comparison: ResolvedPlot['comparison'];
  if ((mark === 'box' || mark === 'bar') && !melt && yCol && 'test' in yCol.field && yCol.level === 'die' && yCol.num && !yCol.perDie) {
    const byWafer = (c: FieldColumn | undefined) => !!c && c.level === 'wafer' && c.kind === 'categorical' && !!c.cat && !('builtin' in c.field && (c.field.builtin === 'wafer' || c.field.builtin === 'test'));
    const by = xCols.length === 1 && byWafer(xCols[0]) ? xCols[0] : !continuous && byWafer(colorCol) ? colorCol : undefined;
    if (by) {
      const sum = new Float64Array(items.length), count = new Uint32Array(items.length);
      for (let i = 0; i < rows.dies.length; i++) { const v = yCol.num[i]; if (Number.isFinite(v)) { sum[rows.item[i]] += v; count[rows.item[i]]++; } }
      const perGroup = new Map<string, number[]>();
      items.forEach((_, i) => {
        const key = by.cat![i];
        if (key === undefined || count[i] === 0) return;
        (perGroup.get(key) ?? perGroup.set(key, []).get(key)!).push(sum[i] / count[i]);
      });
      const keys = [...perGroup.keys()].sort(compareNatural);
      if (keys.length >= 2) comparison = { by: by.label, result: compareGroups(keys.map(key => ({ key, values: perGroup.get(key)! }))) };
    }
  }

  // What-if limits: the plotted test's pass rate under its own test limits and under the proposed ones, over the dies
  // judged by both (a value, yield-eligible), with the proposed limits drawn on the values axis.
  let whatIf: ResolvedPlot['whatIf'];
  if (spec.whatIf) {
    if (!(mark === 'histogram' || mark === 'probability')) return fail('What-if limits go on a histogram or a probability plot of one test');
    if (melt || !yCol || !('test' in yCol.field)) return fail('What-if limits need one measured test as the values');
    if (spec.normalize) return fail("What-if limits are in the test's own unit: turn rescaling off to set them");
    const tn = (yCol.field as { test: number }).test;
    const def = defs.find(d => d.testNumber === tn);
    const nowLo = def?.limitLow ?? -Infinity, nowHi = def?.limitHigh ?? Infinity;
    const lo = spec.whatIf.lo ?? def?.limitLow ?? -Infinity, hi = spec.whatIf.hi ?? def?.limitHigh ?? Infinity;
    let judged = 0, passNow = 0, passThen = 0;
    for (let i = 0; i < rows.dies.length; i++) {
      const v = testValue(rows.dies[i], tn);
      if (v === undefined || !Number.isFinite(v) || !isYieldEligibleDie(rows.dies[i])) continue;
      judged++;
      if (v >= nowLo && v <= nowHi) passNow++;
      if (v >= lo && v <= hi) passThen++;
    }
    const rate = (k: number) => (judged ? `${((k / judged) * 100).toFixed(1)}%` : '—');
    const range = `${Number.isFinite(lo) ? fmt(lo, yCol.unit) : '−∞'} to ${Number.isFinite(hi) ? fmt(hi, yCol.unit) : '∞'}`;
    const diff = passThen - passNow;
    const sentence = `what-if: ${yCol.label} passes ${rate(passNow)} of ${judged.toLocaleString('en-GB')} dies by its test limits, ${rate(passThen)} from ${range}`
      + ` (${diff === 0 ? 'no die changes' : `${diff > 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('en-GB')} dies`})`;
    whatIf = { ...(Number.isFinite(lo) ? { lo } : {}), ...(Number.isFinite(hi) ? { hi } : {}), judged, passNow, passThen, sentence };
    if (xAxis) xAxis.limits = { ...xAxis.limits, ...(spec.whatIf.lo !== undefined ? { whatIfLow: spec.whatIf.lo } : {}), ...(spec.whatIf.hi !== undefined ? { whatIfHigh: spec.whatIf.hi } : {}) };
  }

  const usesPat = [...xCols, yCol, colorCol].some(c => !!c && 'builtin' in c.field && c.field.builtin === 'pat')
    || [xAxis, yAxis].some(a => a?.limits?.patLow !== undefined || a?.limits?.patHigh !== undefined);

  return {
    spec, issues: [], notes, marks, level,
    ...(comparison ? { comparison } : {}),
    ...(usesPat ? { usesPat: true as const } : {}),
    ...(fitNotes?.length ? { fitNotes } : {}),
    ...(whatIf ? { whatIf } : {}),
    ...(shortfallFrom !== undefined ? { shortfallFrom } : {}),
    ...(excludedSet ? { excluded: { limitSet: excludedSet, fields: excludedFields } } : {}),
    autoTitle: title(), x: xAxis && xCol ? withWaferNames(xAxis, xCol.field, items, wordsOf(ctx)) : xAxis, y: yAxis, groups, colorScale, colorLabel, aggregation, ...(correlation ? { correlation } : {}),
    ...(colorCol && !continuous && 'builtin' in colorCol.field && (colorCol.field.builtin === 'hbin' || colorCol.field.builtin === 'sbin')
      ? { colorBins: colorCol.field.builtin === 'hbin' ? 'hard' as const : 'soft' as const } : {}),
    // A colour that repeats X needs no legend, except bins: a bin chart always keys its bins' map colours.
    ...(colorCol && xFields.some(f => sameField(colorCol!.field, f)) ? { colorIsX: true as const } : {}),
    ...(colorCol && xFields.some(f => sameField(colorCol!.field, f)) && !('builtin' in colorCol.field && (colorCol.field.builtin === 'hbin' || colorCol.field.builtin === 'sbin')) ? { colorRepeatsX: true as const } : {}),
    ...(colorCol ? groupColorIndexOf(colorCol.field, groups, items, ctx) : {}),
    ...(spec.normalize && scales ? { normalization: normalizeNote(spec.normalize, bases) } : {}),
    population: { wafers: items.length, dies: dieTotal(origDies) },
    ...(ctx.words ? { words: ctx.words } : {}),
    ...(melt ? { setTests: { tests: melt.tests, labels: melt.labels } } : {}),
    plotted,
    omitted: [...omittedBy].map(([field, count]) => ({ field, count })),
  };
}

/** The plot's title: the one the user typed, else the automatic one. */
export function plotTitle(resolved: ResolvedPlot): string {
  return resolved.spec.title?.trim() ? resolved.spec.title : resolved.autoTitle;
}

/** A wafer-level comparison in one clause: what was compared, with how many wafers, and the two p-values. */
function comparisonSentence(by: string, c: GroupComparison): string {
  const sizes = c.groups.map(g => `${g.key} ${g.n}`).join(', ');
  const head = `by ${by.toLowerCase()}, wafer means (wafers: ${sizes})`;
  if (!c.welch && !c.kruskal) return `${head}: ${c.issue?.toLowerCase() ?? 'not comparable'}`;
  const welch = c.welch ? `${c.welch.method === 'welch-t' ? 'Welch t' : c.welch.method === 'brown-forsythe' ? 'Brown–Forsythe' : 'Welch ANOVA'} p ${formatP(c.welch.p)}` : undefined;
  const rank = c.kruskal ? `rank p ${formatP(c.kruskal.p)}${c.kruskal.approximate ? ' (approximate)' : ''}` : undefined;
  return `${head}: ${[welch, rank].filter(Boolean).join(', ')}`;
}

/** The statement every plot carries about what it shows ("6 wafers · 3,966 dies · 12 dies without Ioff not plotted"). */
export function plotFootnote(resolved: ResolvedPlot): string {
  const { wafers, dies } = resolved.population;
  const w = resolved.words ?? WAFER_WORDS;
  // The wafer words keep their wording exactly; a host's say "orders", and nothing of items where rows hold none.
  const itemsText = isWaferWords(w) ? `${dies.toLocaleString('en-GB')} dies` : w.item ? counted(dies, w.item) : '';
  const parts = [resolved.populationLabel
    ? [itemsText, resolved.populationLabel].filter(Boolean).join(' · ')
    : [counted(wafers, w.row), itemsText].filter(Boolean).join(' · ')];
  if (resolved.leftOut) {
    const { partial, edge } = resolved.leftOut;
    const n = (k: number, what: string) => `${k.toLocaleString('en-GB')} ${what} di${k === 1 ? 'e' : 'es'}`;
    parts.push(`${list([...(edge ? [n(edge, 'edge-excluded')] : []), ...(partial ? [n(partial, 'partial')] : [])])} left out, as a yield leaves them out`);
  }
  if (resolved.filterNote) parts.push(resolved.filterNote);
  if (resolved.whatIf) parts.push(resolved.whatIf.sentence);
  if (resolved.aggregation) parts.push(resolved.aggregation);
  if (resolved.correlation) parts.push(`${resolved.correlation.r === null ? '' : `r = ${resolved.correlation.r.toFixed(3)} · `}n = ${resolved.correlation.n.toLocaleString('en-GB')}`);
  if (resolved.normalization) parts.push(resolved.normalization);
  if (resolved.comparison) parts.push(comparisonSentence(resolved.comparison.by, resolved.comparison.result));
  if (resolved.usesPat) parts.push(`PAT per wafer: median ± ${PAT_K} × (Q3 − Q1) / 1.35 of its passing dies, within the test's limits`);
  if (resolved.facets) parts.push(`${resolved.facets.length} panels by ${resolved.facetLabel!.toLowerCase()}, on shared axes`);
  for (const o of resolved.omitted) parts.push(`${counted(o.count, resolved.level === 'die' ? w.item ?? WAFER_WORDS.item! : w.row)} without ${o.field} not plotted`);
  if (resolved.excluded) {
    for (const f of resolved.excluded.fields) parts.push(`${f.count.toLocaleString('en-GB')} ${f.field} value${f.count === 1 ? '' : 's'} outside ${resolved.excluded.limitSet} excluded`);
  }
  return parts.join(' · ');
}

/**
 * The user-guide sections that explain what a plot shows, a card linking each after its footnote: its chart type's
 * statistics, and each of these only while the plot uses it: groups compared wafer by wafer, a fit line or the y = x
 * line, a band, rescaled values, ranges of a number, panels, what-if limits. None for a plain chart (its About line
 * says all there is).
 */
export function plotGuideSections(resolved: ResolvedPlot): GuideSection[] {
  const { spec } = resolved;
  const f = spec.fields ?? {};
  const fields = [...xFieldsOf(f.x), f.y, f.color, f.rows, f.facet];
  const out = [
    GUIDE_SECTION[spec.chart],
    resolved.comparison && GUIDE_SECTIONS.groups,
    (resolved.fitNotes?.length || (spec.identity && resolved.marks?.type === 'scatter')) && GUIDE_SECTIONS.fit,
    (resolved.marks?.type === 'line' && resolved.marks.band) && GUIDE_SECTIONS.bands,
    resolved.normalization && GUIDE_SECTIONS.rescaling,
    (fields.some(isBinned) || resolved.facets || resolved.whatIf) && GUIDE_SECTIONS.ranges,
  ];
  return [...new Set(out.filter((s): s is GuideSection => !!s))];
}

const GUIDE_SECTION: Partial<Record<PlotSpec['chart'], GuideSection>> = {
  probability: GUIDE_SECTIONS.probability, control: GUIDE_SECTIONS.control, goal: GUIDE_SECTIONS.goal, heatmap: GUIDE_SECTIONS.heatmap,
};


// ── what can be chosen ────────────────────────────────────────────────────────────────────────────────────

export type FieldGroup = 'Tests' | 'Verdicts' | 'Pass rates' | 'Die' | 'Wafer';

/** One entry of the editor's field list. */
export interface FieldOption {
  field: PlotField;
  /** The list text: the name, plus the test number so a filter box finds either. */
  label: string;
  /** The name alone ("Vth"), as a title would write it. */
  name: string;
  /** For a lot field: how many different values the wafers in view carry. */
  distinct?: number;
  group: FieldGroup;
  /** The heading the field's group shows under, in the host's words, when it is not the group's own name. */
  groupLabel?: string;
  kind: FieldKind;
  level: 'die' | 'wafer';
  /** Can divide the data into series or categories (a colour, a bar's X). */
  categorical: boolean;
}

/** A stable string for a field, for list values and comparisons. */
export function fieldKey(f: PlotField): string {
  if (isBinned(f)) return `binned:${fieldKey(f.binned)}`;
  if (isTestSet(f)) return `${f.passRate ? `passRates:${f.judge ?? 'limits'}` : 'tests'}:${f.tests.join(',')}`;
  if ('passRate' in f) return `passRate:${f.passRate}${f.judge === 'flag' ? ':flag' : ''}`;
  return 'test' in f ? `test:${f.test}` : 'builtin' in f ? `builtin:${f.builtin}` : `meta:${f.meta}`;
}

/**
 * Everything a plot could put on an axis or a colour over this population: its parametric tests, the die fields it
 * has data for, and the wafer and lot fields. Offered only when the population has something to show for it (no
 * soft-bin entry for a lot with no soft bins), so the list is the lot's, not the library's.
 */
export function fieldCatalogue(items: readonly PlotItem[], ctx: PlotContext = {}): FieldOption[] {
  const words = wordsOf(ctx);
  const out: FieldOption[] = [];
  const dies = items.flatMap(it => it.dies);
  const present = new Set(dies.length ? testsPresent(dies, 'values') : []);
  const defs = ctx.testDefs ?? [];
  const tests = new Map<number, string | undefined>();
  for (const d of defs) {
    if (d.testType === 'F') continue;
    if (present.has(d.testNumber) || !dies.length) tests.set(d.testNumber, d.name);
  }
  for (const n of present) if (!tests.has(n) && !defs.some(d => d.testNumber === n && d.testType === 'F')) tests.set(n, undefined);
  for (const [n, name] of [...tests].sort((a, b) => a[0] - b[0])) {
    out.push({
      field: { test: n, ...(name ? { name } : {}) },
      label: name ? `${name} · ${n}` : `Test ${n}`, name: name || `Test ${n}`,
      group: 'Tests', kind: 'numeric', level: 'die', categorical: false,
    });
  }
  // The category that divides a set of tests into its tests, when the lot has tests enough to make a set of.
  if (tests.size >= 2) out.push({ field: { builtin: 'test' }, label: BUILTIN_LABEL.test, name: BUILTIN_LABEL.test, group: 'Tests', kind: 'categorical', level: 'wafer', categorical: true });
  // Pass/fail tests (functional, or derived to a verdict) have an outcome per die and no value: they are categories, offered
  // under Verdicts when this population has an outcome for them.
  const outcomes = new Set(dies.length ? testsPresent(dies, 'all') : []);
  for (const d of defs) {
    if (isParametricTest(d) || !(outcomes.has(d.testNumber) || !dies.length)) continue;
    const name = d.name || `Test ${d.testNumber}`;
    out.push({
      field: { test: d.testNumber, ...(d.name ? { name: d.name } : {}) },
      label: `${name} · ${d.testNumber} (pass/fail)`, name,
      group: 'Verdicts', kind: 'categorical', level: 'die', categorical: true,
    });
  }
  // Each judgeable test's pass rate: a parametric test with a limit, or a functional one with outcomes here.
  for (const d of defs) {
    const judgeable = isParametricTest(d) ? (d.limitLow !== undefined || d.limitHigh !== undefined) && (present.has(d.testNumber) || !dies.length)
      : outcomes.has(d.testNumber) || !dies.length;
    if (!judgeable) continue;
    const name = d.name || `Test ${d.testNumber}`;
    out.push({
      field: { passRate: d.testNumber, ...(d.name ? { name: d.name } : {}) },
      label: `${name} · ${d.testNumber} pass rate`, name: `${name} pass rate`,
      group: 'Pass rates', kind: 'numeric', level: 'die', categorical: false,
    });
  }
  const has = (f: (d: Die) => boolean) => dies.some(f);
  const die = (builtin: PlotBuiltin, kind: FieldKind, categorical: boolean) =>
    out.push({ field: { builtin }, label: builtinLabel(builtin, words), name: builtinLabel(builtin, words), group: 'Die', ...(isWaferWords(words) ? {} : { groupLabel: cap((words.item ?? words.row).one) }), kind, level: 'die', categorical });
  if (has(d => hasPosition(d))) { die('x', 'numeric', false); die('y', 'numeric', false); }
  if (items.some(it => it.wafer) && has(d => hasPosition(d) && d.physX !== undefined)) die('radius', 'numeric', false);
  // Die regions: each is offered only when this population can place a die in it (reticle ones need a stepper field).
  const placed = has(d => hasPosition(d));
  for (const key of DIE_REGION_KEYS) {
    if (items.some(it => DIE_REGIONS[key].available({ wafer: it.wafer, ringCount: it.ringCount }, placed))) die(key, 'categorical', true);
  }
  if (has(d => d.hbin !== undefined)) die('hbin', 'categorical', true);
  if (has(d => d.sbin !== undefined)) die('sbin', 'categorical', true);
  // Whether each die passes, by its wafer's pass bins: a count of passing or failing dies, a pareto of fails.
  if (has(d => d.hbin !== undefined || d.sbin !== undefined)) die('passFail', 'categorical', true);
  if (has(d => d.siteNum !== undefined)) die('site', 'categorical', true);
  if (has(d => d.retestCount !== undefined)) die('reprobed', 'numeric', false);
  if (dies.length && patTests(defs.filter(d => present.has(d.testNumber))).length) die('pat', 'categorical', true);

  const wafer = (builtin: PlotBuiltin, kind: FieldKind, categorical: boolean) =>
    out.push({ field: { builtin }, label: builtinLabel(builtin, words), name: builtinLabel(builtin, words), group: 'Wafer', ...(isWaferWords(words) ? {} : { groupLabel: cap(words.row.one) }), kind, level: 'wafer', categorical });
  wafer('wafer', 'categorical', true);
  if (items.length > 1) wafer('waferOrder', 'numeric', false);
  // A yield and a number of dies mean something only where rows hold items: a table with no counts has neither.
  if (items.some(it => it.dies.length > 0) || items.length === 0) {
    wafer('yield', 'numeric', false);
    wafer('dieCount', 'numeric', false);
    // The dies that pass and fail, by each wafer's pass bins: counts, so they add up across wafers.
    if (items.some(it => it.dies.some(d => d.hbin !== undefined || d.sbin !== undefined))) {
      wafer('passDies', 'numeric', false);
      wafer('failDies', 'numeric', false);
    }
  }
  const r: Resolver = { items, rows: { dies: [], item: new Uint32Array(0) }, ctx };
  for (const f of buildFacetTable(items.map(it => ({ metadata: it.metadata, dieCount: dieTotal(it.dies) })), { facetableOnly: true, curation: ctx.curation })) {
    if (f.values.length === 0) continue;
    const col = resolveField({ meta: f.key }, r);
    out.push({
      field: { meta: f.key }, label: f.label || attributeLabel(f.key, ctx.curation), name: f.label || attributeLabel(f.key, ctx.curation), group: 'Wafer', ...(isWaferWords(words) ? {} : { groupLabel: cap(words.row.one) }),
      kind: col.kind, level: 'wafer', categorical: true, distinct: f.values.length,
    });
  }
  return out;
}

/**
 * The values a category field takes on this population, in the order every list of them uses (`categoryOrder`): what
 * the editor offers for a plot's `where`. Empty for a field with no categories here.
 */
/** The smallest and largest value a numeric field takes on the population, or undefined when it has none (or is a category). */
export function fieldExtent(field: PlotField, items: readonly PlotItem[], ctx: PlotContext = {}): [number, number] | undefined {
  const col = resolveField(field, { items, rows: flatten(items), ctx });
  if (col.issue || !col.num) return undefined;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < col.num.length; i++) { const v = col.num[i]; if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  return lo === Infinity ? undefined : [lo, hi];
}

export function fieldValues(field: PlotField, items: readonly PlotItem[], ctx: PlotContext = {}): string[] {
  const col = resolveField(field, { items, rows: flatten(items), ctx });
  if (col.issue || !col.cat) return [];
  const seen: string[] = [];
  for (const v of col.cat) if (v !== undefined && !seen.includes(v)) seen.push(v);
  return categoryOrder(field, seen, numericCategories(col), wordsOf(ctx));
}

export type PlotRole = 'x' | 'y' | 'color';

/**
 * The fields that make sense for a role of a mark, so the editor never offers a choice that can only fail:
 * values must be numeric; a bar or box groups by a category (or a lot field with a handful of values); a colour is
 * always a category, since a continuous colour is not drawn yet.
 */
export function fieldsForRole(catalogue: readonly FieldOption[], mark: PlotSpec['chart'], role: PlotRole): FieldOption[] {
  // A control chart runs along a wafer field with a number per wafer: wafer order, slot, a date.
  if (mark === 'control' && role === 'x') return catalogue.filter(f => f.kind === 'numeric' && f.level === 'wafer');
  const valueRole = role === 'y' || (role === 'x' && (mark === 'scatter' || mark === 'line' || mark === 'histogram'));
  // A scatter can also be coloured on a gradient by a measured value or a wafer figure.
  if (role === 'color') return catalogue.filter(f => f.categorical || (mark === 'scatter' && f.kind === 'numeric'));
  // A pass rate is a share to read off the values axis, never a position to plot against.
  if (valueRole) return catalogue.filter(f => f.kind === 'numeric' && (role === 'y' || f.group !== 'Pass rates'));
  // A bar or box X: categories, or a numeric lot field, each value its own category.
  return catalogue.filter(f => f.categorical);
}

/** The most wafers a new scatter gives a colour each. */
const MAX_WAFER_COLOURS = 10;

/**
 * A first plot for this population: the scatter of the first two tests, a histogram when there is one, a bar of
 * yield by wafer when there are none. Never an empty editor.
 *
 * A scatter with no colour set takes one colour per wafer (or per Group by value). Over more than
 * `MAX_WAFER_COLOURS` wafers the colours repeat and the legend is longer than it is useful, so with no Group by in force
 * the first plot is coloured by bin, or by nothing where the dies have no bins.
 */
export function defaultPlot(catalogue: readonly FieldOption[], id: string, over: { wafers?: number; groupBy?: string } = {}): PlotSpec {
  const tests = catalogue.filter(f => f.group === 'Tests' && 'test' in f.field);
  if (tests.length >= 2) {
    const bin = (['hbin', 'sbin'] as const).find(b => catalogue.some(f => 'builtin' in f.field && f.field.builtin === b));
    const color = !over.groupBy && (over.wafers ?? 0) > MAX_WAFER_COLOURS ? { color: bin ? { builtin: bin } : { none: true as const } } : {};
    return { id, chart: 'scatter', fields: { x: tests[0].field, y: tests[1].field, ...color } };
  }
  if (tests.length === 1) return { id, chart: 'histogram', fields: { y: tests[0].field } };
  return { id, chart: 'scatter', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' } } };
}


// ── titles that no longer match their plot ─────────────────────────────────────────────────────────────────

/**
 * Words a title uses of everything, not of a field, and positions a title says in its own words ("from the centre to the
 * edge"): naming one of these, or not, says nothing about whether the title describes the plot.
 */
const GENERIC_NAMES = new Set(['wafer', 'dies', 'die x', 'die y', 'wafer order', 'radial position']);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Whether a title names a field, as a word. `minLength` keeps a short name (VT) from being found by chance where the
 * question is whether the title names a field it should not; a field the plot shows is found at any length.
 */
const mentions = (title: string, name: string, minLength = 1) =>
  name.length >= minLength && new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(name)}($|[^A-Za-z0-9_])`, 'i').test(title);

export interface TitleDrift {
  /** Fields the title names that the plot does not use: the title is describing something else. */
  names: string[];
  /** Fields the plot plots that the title leaves out, when the title does describe its fields. */
  omits: string[];
}

/**
 * Whether a title the reader TYPED still describes its plot. A title written for one pair of tests goes on naming them
 * after the fields change, and nothing else would tell the reader the chart is no longer what it says. Two checks:
 *
 * - the title names a test (or another measured field) the plot does not use;
 * - the title names one of the plot's X or Y fields but not the other, so it is half a description.
 *
 * A title that names none of the plot's fields is free text ("Process check") and is left alone. Lot fields are not
 * checked for the first, since their names are everyday words and a followed colour changes with Group by. An
 * automatic title is always accurate and is never checked.
 */
export function titleDrift(spec: PlotSpec, catalogue: readonly FieldOption[]): TitleDrift {
  const title = spec.title?.trim();
  const none: TitleDrift = { names: [], omits: [] };
  if (!title) return none;
  const colour = spec.fields?.color;
  // A field cut into ranges (IP3_DBM across ranges) is still that field to a title that names it.
  const named = (f: PlotField): PlotField => (isBinned(f) ? f.binned : f);
  const used = [...xFieldsOf(spec.fields?.x), spec.fields?.y, colour, spec.fields?.facet].filter((f): f is PlotField => isField(f)).map(named);
  const isUsed = (f: PlotField) => used.some(u => sameField(u, f));
  const names = catalogue
    .filter(o => !GENERIC_NAMES.has(o.name.toLowerCase()) && !('meta' in o.field) && !isUsed(o.field) && mentions(title, o.name, 3))
    .map(o => o.name);
  const roles = [...xFieldsOf(spec.fields?.x), spec.fields?.y].filter((f): f is PlotField => isField(f)).map(named);
  const nameOf = (f: PlotField) => catalogue.find(o => sameField(o.field, f))?.name ?? fieldLabel(f);
  const inTitle = roles.filter(f => !GENERIC_NAMES.has(nameOf(f).toLowerCase()) && mentions(title, nameOf(f)));
  const missing = roles.filter(f => !GENERIC_NAMES.has(nameOf(f).toLowerCase()) && !mentions(title, nameOf(f)));
  const omits = inTitle.length > 0 || names.length > 0 ? missing.map(nameOf) : [];
  return { names, omits };
}


/** `titleDrift` in a sentence for the reader, or null when the title is fine. */
export function describeTitleDrift(d: TitleDrift): string | null {
  const parts: string[] = [];
  if (d.names.length) parts.push(`The title names ${list(d.names)}, which this chart does not show.`);
  if (d.omits.length) parts.push(`It does not name ${list(d.omits)}, which this chart shows.`);
  return parts.length ? parts.join(' ') : null;
}

// ── example plots ──────────────────────────────────────────────────────────────────────────────────────────

/** Of `limited`, the test whose dies fail its limits most; the first when there is no data to judge by. */
function worstPassRate<T extends { f: PlotField; d: TestDef }>(limited: readonly T[], data?: { items: readonly PlotItem[]; ctx?: PlotContext }): T | undefined {
  if (!data || limited.length < 2) return limited[0];
  const rows = flatten(data.items);
  let worst = limited[0], low = Infinity;
  for (const t of limited) {
    const col = resolveField({ passRate: t.d.testNumber }, { items: data.items, rows, ctx: data.ctx ?? {} });
    if (!col.num || !col.weights) continue;
    let pass = 0, n = 0;
    for (let i = 0; i < col.num.length; i++) if (col.weights[i]) { n++; pass += col.num[i] / 100; }
    if (n && pass / n < low) { low = pass / n; worst = t; }
  }
  return worst;
}

/** One starter plot: the plot, and one line on what it is for. */
export interface ExamplePlot { spec: PlotSpec; purpose: string }

/** The Examples' groups, each a question a test engineer or analyst asks, in the order they ask them. */
export const EXAMPLE_GROUPS = ['Yield and bins', 'Limits and capability', 'On the wafer', 'Tester', 'Relationships', 'Sweep'] as const;
export type ExampleGroup = typeof EXAMPLE_GROUPS[number];

/**
 * The starter plots, grouped by the question each answers and built on this lot's own tests and fields: the tests that
 * have most to show (or fail their limits most) and the field that divides the wafers. About a dozen, none of them a
 * chart the Overview or Distributions already draws. Each has a plain title and one line on what it is for.
 */
export function exampleGroups(catalogue: readonly FieldOption[], waferCount: number, newId: () => string, data?: { items: readonly PlotItem[]; ctx?: PlotContext }): Array<{ group: ExampleGroup; examples: ExamplePlot[] }> {
  const inOrder = catalogue.filter(f => f.group === 'Tests' && 'test' in f.field);
  // With the data to hand the tests are put in the order they have most to show, the second being the one that follows the first.
  const metaKeys = catalogue.flatMap(f => ('meta' in f.field ? [f.field.meta] : []));
  const picks = data ? pickExamples(data.items, inOrder.map(f => (f.field as { test: number }).test), metaKeys, data.ctx?.curation) : undefined;
  const byNumber = new Map(inOrder.map(f => [(f.field as { test: number }).test, f]));
  const testFields = picks ? [
    ...picks.ranked.map(n => byNumber.get(n)!).filter(Boolean).filter(f => (f.field as { test: number }).test !== picks.partner),
  ] : inOrder;
  if (picks?.partner !== undefined && testFields.length) testFields.splice(1, 0, byNumber.get(picks.partner)!);
  const tests = testFields.map(f => f.field);
  const nameOf = (i: number) => testFields[i]?.name ?? 'the test';
  const manyWafers = waferCount > 1;
  const has = (b: PlotBuiltin) => catalogue.some(f => 'builtin' in f.field && f.field.builtin === b);
  // The split: with the data to hand, the field that explains the lead test, or none (a test date that happens to group
  // the wafers explains nothing); without it, the first field that divides the wafers into a few groups.
  const dividing = picks
    ? (picks.splitKey ? catalogue.find(f => 'meta' in f.field && f.field.meta === picks.splitKey) : undefined)
    : catalogue.find(f => 'meta' in f.field && f.distinct !== undefined && f.distinct >= 2 && f.distinct <= Math.max(2, Math.floor(waferCount / 2)));
  const split: PlotField | undefined = dividing?.field;
  const splitName = dividing?.name.toLowerCase() ?? 'group';
  const groups = new Map<ExampleGroup, ExamplePlot[]>();
  const add = (group: ExampleGroup, title: string, purpose: string, spec: Omit<PlotSpec, 'id' | 'title'>) => {
    const list = groups.get(group) ?? groups.set(group, []).get(group)!;
    list.push({ spec: { id: newId(), title, ...spec }, purpose });
  };

  const defs = data?.ctx?.testDefs ?? [];
  const limited = tests.flatMap(f => { const d = 'test' in f ? defs.find(x => x.testNumber === f.test) : undefined; return d && isParametricTest(d) ? [{ f, d }] : []; });
  const bounded = limited.filter(({ d }) => d.limitLow !== undefined && d.limitHigh !== undefined).slice(0, 8);
  const rated = worstPassRate(limited.filter(({ d }) => d.limitLow !== undefined || d.limitHigh !== undefined).slice(0, 8), data);
  // Hard bins, or soft bins when the dies carry no hard bin.
  const bin: PlotBuiltin | undefined = has('hbin') ? 'hbin' : has('sbin') ? 'sbin' : undefined;
  const binWord = bin === 'sbin' ? 'Soft bins' : 'Hard bins';
  const sites = has('site') && data ? new Set(data.items.flatMap(it => it.dies.map(d => (d as Die).siteNum)).filter(n => n !== undefined)).size : 0;

  // ── Yield and bins ──
  if (bin && split && manyWafers) add('Yield and bins', `Bin share by ${splitName}`, `Use it to see whether a ${splitName} moves dies into one fail bin.`,
    { chart: 'bar', fields: { x: split, color: { builtin: bin } }, stack: 'percent' });
  if (bin) add('Yield and bins', `${binWord}, largest first`, 'Use it to see which few bins hold most of the lost dies, and their running share.',
    { chart: 'bar', fields: { x: { builtin: bin }, color: { builtin: bin } }, sort: 'value', cumulative: true, valueLabels: true });

  // ── Limits and capability ──
  if (bounded.length >= 2) {
    const limitSet: PlotTestSet = {
      tests: bounded.map(({ f }) => (f as { test: number }).test),
      names: Object.fromEntries(bounded.filter(({ d }) => d.name).map(({ f, d }) => [String((f as { test: number }).test), d.name!])),
    };
    add('Limits and capability', split ? `Where each test sits in its limits, by ${splitName}` : 'Where each test sits in its limits',
      split ? `Use it to see whether a ${splitName} moves a test towards a limit.` : 'Use it to see which tests run close to a limit, and on which side.',
      split ? { chart: 'heatmap', fields: { x: split, y: limitSet }, aggregate: 'mean', normalize: 'limits' } : { chart: 'box', fields: { x: { builtin: 'test' }, y: limitSet }, normalize: 'limits' });
  }
  if (rated && rated.d.limitLow !== undefined && rated.d.limitHigh !== undefined) {
    const widen = (rated.d.limitHigh - rated.d.limitLow) * 0.1;
    add('Limits and capability', `What wider limits of ${rated.d.name ?? 'the test'} would pass`, 'Use it to see how many dies a change of limit would pass or fail before you propose one.',
      { chart: 'histogram', fields: { y: rated.f, color: { none: true } }, whatIf: { lo: rated.d.limitLow - widen, hi: rated.d.limitHigh + widen } });
  }
  if (bounded.length >= 1) add('Limits and capability', split ? `How close each test runs to its limits, by ${splitName}` : 'How close each test runs to its limits',
    'Use it to see which tests are off centre and which are too wide for their limits.',
    { chart: 'goal', fields: dividing ? { color: dividing.field } : {} });

  // ── On the wafer ──
  if (tests.length >= 1 && has('radius')) add('On the wafer', `${nameOf(0)} from the centre to the edge${split ? `, by ${splitName}` : ''}`,
    'Use it to see whether a test changes across the wafer, and whether every group changes the same way.',
    split
      ? { chart: 'line', fields: { x: { binned: { builtin: 'radius' }, bins: 6, by: 'width' }, y: tests[0], color: split }, aggregate: 'median', spread: 'sd' }
      : { chart: 'box', fields: { x: { binned: { builtin: 'radius' }, bins: 6, by: 'width' }, y: tests[0], color: { none: true } } });
  if (tests.length >= 1 && has('ring')) add('On the wafer', `${nameOf(0)} in each ring`, 'Use it to compare the distribution ring by ring on shared axes: an edge that runs wide or shifted stands out.',
    { chart: 'histogram', fields: { y: tests[0], color: split ?? { none: true }, facet: { builtin: 'ring' } } });

  // ── Tester ──
  if (sites >= 2 && bin) add('Tester', 'Bin share by site', 'Use it to see whether one test site loses dies to a bin the others do not.',
    { chart: 'bar', fields: { x: { builtin: 'site' }, color: { builtin: bin } }, stack: 'percent' });
  // The functional tests (a site's contact or a stuck channel shows there first), then the parametric tests with limits.
  const rateDefs = [
    ...defs.filter(d => d.testNumber !== undefined && !isParametricTest(d)),
    ...limited.filter(({ d }) => d.limitLow !== undefined || d.limitHigh !== undefined).map(({ d }) => d),
  ].slice(0, 10);
  if (sites >= 2 && rateDefs.length >= 2) add('Tester', 'Pass rate of each test, by site', 'Use it to see which tests one site fails more often than the others.',
    { chart: 'heatmap', fields: { x: { builtin: 'site' }, y: {
      tests: rateDefs.map(d => d.testNumber!), passRate: true,
      names: Object.fromEntries(rateDefs.filter(d => d.name).map(d => [String(d.testNumber), d.name!])),
    } }, aggregate: 'mean' });

  // ── Relationships ──
  if (tests.length >= 2) add('Relationships', `${nameOf(1)} against ${nameOf(0)}${split ? `, by ${splitName}` : ''}`,
    split ? `Use it to see whether two tests move together, and whether the relationship is the same in each ${splitName}.` : 'Use it to see whether two tests move together die by die.',
    { chart: 'scatter', fields: { x: tests[0], y: tests[1], ...(split ? { color: split } : {}) }, fit: 'linear' });
  if (tests.length >= 2) add('Relationships', `${nameOf(0)} across ranges of ${nameOf(1)}`, 'Use it to see whether one test depends on another, without assuming a straight line.',
    split
      ? { chart: 'line', fields: { x: { binned: tests[1], bins: 5 }, y: tests[0], color: split }, aggregate: 'median', spread: 'sd' }
      : { chart: 'box', fields: { x: { binned: tests[1], bins: 5 }, y: tests[0], color: { none: true } } });

  // ── Sweep: only where the program has one, a run of tests in one unit whose names differ only in the swept value ──
  for (const run of sweepRuns(defs).slice(0, 2)) {
    const spec = startingSweep(run, defs, newId());
    (groups.get('Sweep') ?? groups.set('Sweep', []).get('Sweep')!).push({ spec, purpose: 'Use it to see how a quantity follows the swept condition, and where groups part.' });
  }
  return EXAMPLE_GROUPS.filter(g => groups.has(g)).map(g => ({ group: g, examples: groups.get(g)! }));
}

/** Every starter plot, in group order (see {@link exampleGroups}). */
export function examplePlots(catalogue: readonly FieldOption[], waferCount: number, newId: () => string, data?: { items: readonly PlotItem[]; ctx?: PlotContext }): PlotSpec[] {
  return exampleGroups(catalogue, waferCount, newId, data).flatMap(g => g.examples.map(e => e.spec));
}


/** The fields a plot measures, in the order a wafer opened from it looks for what to show. */
function measureFields(spec: PlotSpec) {
  const { x, y, color } = spec.fields ?? {};
  return spec.chart === 'scatter' ? [x, y, color] : spec.chart === 'histogram' || spec.chart === 'probability' ? [y, x] : [y];
}

/**
 * Whether a wafer opened from a plot opens on its bins: a plot of yield or of bins that names no test, as a yield bar does
 * everywhere. A plot that names a test opens on it ({@link plotTestNumber}); any other leaves the map as it is.
 */
export function plotOpensBins(spec: PlotSpec): boolean {
  return plotTestNumber(spec) === undefined
    && measureFields(spec).some(f => isField(f) && 'builtin' in f && (f.builtin === 'yield' || f.builtin === 'hbin' || f.builtin === 'sbin'));
}

/**
 * The test a click on this plot should open a wafer on: the plot's own measurement, so the map shows the values the
 * plot is about rather than the bins. A scatter takes its X (as the Insights scatter does), then its Y, then its
 * colour; every other chart type its values. `undefined` when the plot has no test in it (yield against wafer order):
 * {@link plotOpensBins} then says whether the wafer opens on its bins.
 */
export function plotTestNumber(spec: PlotSpec): number | undefined {
  for (const f of measureFields(spec)) {
    if (isField(f) && 'test' in f) return f.test;
    // A set of tests opens a wafer on its first.
    if (isTestSet(f)) { const first = f.tests[0]; const n = typeof first === 'number' ? first : parseInt(String(first), 10); if (Number.isInteger(n)) return n; continue; }
    if (isField(f) && 'passRate' in f) return f.passRate;
  }
  return undefined;
}

/**
 * A new sweep to start from: the program's longest sweep run (its tests in swept order, the x axis read from their
 * names), else the first five parametric tests that share the first one's unit, in test order on the ordinal axis.
 * Never tests of different units, and never an empty editor; the reader edits the tests and adds the series they meant.
 */
export function defaultSweep(testDefs: readonly TestDef[], id: string): PlotSpec {
  const run = sweepRuns(testDefs)[0];
  if (run) return startingSweep(run, testDefs, id);
  const params = testDefs.filter(isParametricTest);
  const unit = params[0]?.unit?.trim();
  const same = params.filter(t => (t.unit?.trim() || undefined) === (unit || undefined)).sort((a, b) => a.testNumber - b.testNumber).slice(0, 5);
  return startingSweep({ pattern: '', tests: same.map(t => t.testNumber), ...(unit ? { unit } : {}) }, testDefs, id);
}

/** One series of a run's tests, with the names they have now (the check against another program's numbers); the x axis
 *  is read from the names when the run has a pattern. */
function startingSweep(run: SweepRun, defs: readonly TestDef[], id: string): PlotSpec {
  const names = Object.fromEntries(run.tests.flatMap(t => { const n = defs.find(d => d.testNumber === t)?.name; return n ? [[String(t), n]] : []; }));
  const named = run.pattern !== '';
  const title = named ? run.pattern.replace('{x}', '…').trim() : 'Sweep';
  return {
    id, chart: 'sweep', ...(named ? { title } : {}),
    sweep: {
      ...(run.xUnit ? { xUnit: run.xUnit } : {}),
      series: [{ label: named ? title : 'Series 1', tests: run.tests, ...(named ? { xFromName: run.pattern } : {}), ...(Object.keys(names).length ? { testNames: names } : {}) }],
    },
  };
}
