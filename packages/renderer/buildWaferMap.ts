import type { Die, PositionedDie } from '../core/dies.js';
import type { DieMetadata, WaferMetadata } from '../core/metadata.js';
import type { Wafer } from '../core/wafer.js';
import type { Reticle } from '../core/reticle.js';
import { createWafer } from '../core/wafer.js';
import { isYieldEligibleDie, getDieKey, hasPosition, positionKey } from '../core/dies.js';
import { applyOrientation, transformDies, clipDiesToWafer } from '../core/transforms.js';
import { generateDies } from '../core/dies.js';
import { dieHasAnyTestData, dieLink, finaliseDie, linkDie, recordedVerdict, recordedVerdictsReader, tableFromRows, testValue, testsPresent, VERDICT_FAIL, VERDICT_NONE, VERDICT_PASS } from '../core/dieTable.js';
import { isDieColumns, linkColumns, linkRows, relink } from './columnarInput.js';
import type { ColumnFindings, DieColumns } from './columnarInput.js';
import { affineRotation, affineMirror, affineCompose, affinePoint } from '../core/transforms.js';
import { inferWaferFromXY } from '../core/inference/wafer.js';
import { resolveGridPitch } from '../core/inference/pitch.js';
import { assignGridIndices } from '../core/inference/grid.js';
import { generateReticleGrid } from '../core/reticle.js';
import { applyDerivedTests, type DerivedTestDef } from './derivedTests/apply.js';
// Hosts construct `WaferMapInput.derivedTests`, so the type is part of the public
// input surface and is re-exported through this module's `export *` in index.ts.
export type { DerivedTestDef } from './derivedTests/apply.js';
import type { PlotMode } from './buildView.js';
import { isStdfBin, isStdfCoord, isStdfTestNumber, isStdfSite, STDF_BIN_MAX, STDF_COORD_MAX, STDF_TEST_NUM_MAX, STDF_SITE_MAX } from '../core/stdf.js';
import { hasAnyKey, maxOf, minOf, modeOf } from '../core/utils.js';
import { aggregateValues, aggregateBinCounts, stackHoldsMeasurements, stackBinsAreData, type AggregationMethod as CoreAggregationMethod } from '../core/aggregates.js';
import { normalizePassBins } from '../core/passBins.js';
import { defaultRingCount } from '../core/ringCount.js';
import {
  applyValueFilter, mergeValueFilterTests, valueFilterWarning,
  type ValueFilterMode, type ValueFilterSummary,
} from './valueFilter.js';

// ── Public input types ────────────────────────────────────────────────────────

/**
 * Test result for a single die position, as output by the prober.
 * `x` and `y` are **die grid positions** (prober step coordinates) — integers
 * such as −7, 0, 5.  They are NOT millimetre values.
 */
export interface DieResult {
  /**
   * Die grid X position (prober step coordinate). Omit (together with `y`)
   * when this die has no reported spatial position at all — it still counts
   * toward every non-spatial stat (yield, bin counts, per-test
   * histograms/correlation/scatter) but is never placed on a wafer
   * map/gallery canvas and never enters ring/quadrant/sector/reticle/
   * cluster/pattern analysis. A die must be either fully positioned (both
   * `x` and `y`) or fully unpositioned (neither) — `buildWaferMap` rejects
   * the half-state.
   */
  x?: number;
  /** Die grid Y position (prober step coordinate). See `x`. */
  y?: number;
  /**
   * Test values keyed by test number — a stable per-test identity such as
   * STDF TEST_NUM or an equivalent application-defined integer. Keying by test
   * number is unaffected by test ordering changes in the test program.
   * Example: `{ 1050: 1.42e-3, 1060: 0.487, 1070: 8.3e-12 }`
   */
  testValues?: Record<number, number>;
  /**
   * Recorded per-test pass/fail verdicts keyed by test number (true = pass),
   * parallel to `testValues`. Parametric tests carry a value in `testValues`
   * and may optionally carry the tester's recorded verdict here (e.g. STDF
   * PTR TEST_FLG); functional tests (`testType: 'F'` in `testDefs`) carry a
   * verdict here ONLY — they have no measured value.
   * Example: `{ 2001: true, 2002: false }`
   */
  testPass?: Record<number, boolean>;
  /** Hard bin assignment (physical sort result). */
  hbin?: number;
  /** Soft bin assignment (test-program failure category). */
  sbin?: number;
  /**
   * Number of times this die position appeared in the input results array.
   * Populated automatically by `buildWaferMap` — do not set manually.
   * Only present when the die was tested more than once.
   */
  retestCount?: number;
  /**
   * STDF `site_num` — which parallel test site tested this die.
   * Only meaningful when more than one distinct value appears across the wafer
   * (i.e. the wafer was tested with a multi-site probe card).
   */
  siteNum?: number;
  /**
   * STDF PRR `PART_ID` — the tester's part identification, text in STDF (a
   * number is accepted too). Data about the part, not an identifier: a die's
   * identity is its position. Its meaning is fab-specific; at many fabs it
   * encodes the probe sequence.
   */
  partId?: number | string;
  /**
   * The tester marked this record as replacing an earlier one (STDF PRR
   * `PART_FLG` bit 0/1): `'partId'` — the earlier record with the same part ID;
   * `'position'` — the earlier record at the same position. Such a record always
   * wins, whatever `retestPolicy` says.
   */
  supersedes?: 'partId' | 'position';
  /**
   * The record's place in its wafer's input, counting from 1 — the number to quote to find the record in the file it came
   * from. `buildWaferMap` stamps it on every record (rows and columns alike) before retests are merged, so it does not
   * change with `retestPolicy`; a host that already holds its own number (unique within the wafer) can supply it and it is
   * kept. Absent on dies that are not records: layout slots with no result, pre-built `dies`, lot-stack dies.
   */
  dieNumber?: number;
  /** Per-die metadata — all fields appear automatically in hover tooltips. See `DieMetadata → §12.4`. */
  metadata?: DieMetadata;
}


/** Wafer geometry parameters — all optional; any omitted fields are inferred. */
export interface WaferConfig {
  /** Wafer diameter in mm.  Inferred from grid extent × pitch when omitted. */
  diameter?: number;
  /**
   * The prober coordinate `(x, y)` that lies at the physical centre of the
   * wafer.  Supply this for **partial or sparse** data (a half wafer, a single
   * quadrant, an edge ring, a small cluster) or whenever the prober origin is
   * not the wafer centre.
   *
   * When omitted, the centre is inferred as the midpoint of the observed die
   * positions — correct only when the data spans a full, roughly symmetric
   * wafer.  For partial data that assumption is wrong: the data midpoint is not
   * the wafer centre, so dies would be mis-positioned relative to the true
   * boundary and notch.  Setting this anchors placement to the real centre.
   *
   * Note: this does not change the public `die.x` / `die.y` labels — those are
   * always the original prober coordinates.  It only fixes physical placement.
   */
  center?: { x: number; y: number };
  /**
   * Orientation mark direction.  Standard dimensions are derived automatically
   * from the wafer diameter:
   * - ≤ 50.8 mm → 15.88 mm orientation flat (SEMI M1)
   * - ≤ 76.2 mm → 22.22 mm orientation flat (SEMI M1)
   * - ≤ 100 mm → 32.5 mm orientation flat (SEMI M1)
   * - ≤ 125 mm → 42.5 mm orientation flat (SEMI M1)
   * - ≤ 150 mm → 57.5 mm orientation flat (SEMI M1)
   * - > 150 mm → V-notch (~3.5 mm wide, 1.25 mm deep — SEMI M1)
   */
  notch?: { type: 'top' | 'bottom' | 'left' | 'right' };
  /**
   * Wafer orientation in degrees.  Positive values rotate the map
   * clockwise.  The notch/flat position is set by `notch.type` and is not
   * affected by this value — `orientation` rotates the *die grid* on the display.
   *
   * One of 0 (default), 90, 180 or 270 — the angles STDF can record. An
   * equivalent angle such as −90 is read as 270; any other is treated as
   * missing (built at 0) and reported as `input-values-outside-stdf`.
   */
  orientation?: 0 | 90 | 180 | 270;
  metadata?: WaferMetadata;
  /**
   * Physical edge exclusion zone in mm measured from the wafer edge inward.
   * Dies whose centres fall inside this band are rendered dimmed and marked
   * `edgeExcluded: true` on the returned Die objects.
   */
  edgeExclusion?: number;
}


/**
 * Die geometry and coordinate-system parameters — all optional.
 * When omitted, dimensions are estimated from the grid layout.
 */
export interface DieConfig {
  /** Die width in mm (= X pitch). */
  width?: number;
  /** Die height in mm (= Y pitch). */
  height?: number;
  /**
   * Where the prober places coordinate (0,0) on the wafer grid.
   *
   * - `'center'`  (default) — grid already near (0,0); centroid offset applied.
   * - `'LL'`      — (0,0) at lower-left; positive x right, positive y up.
   * - `'UL'`      — (0,0) at upper-left; positive x right, positive y **down**.
   * - `'LR'`      — (0,0) at lower-right; positive x **left**, positive y up.
   * - `'UR'`      — (0,0) at upper-right; positive x left, positive y down.
   * - `'custom'`  — apply explicit `offset` (in grid steps) to centre the grid.
   *
   */
  coordinateOrigin?: {
    type: 'center' | 'LL' | 'UL' | 'LR' | 'UR' | 'custom';
    /** Grid-step offset to the true centre.  Used only when type is `'custom'`. */
    offset?: { x: number; y: number };
  };
  /**
   * Direction in which the prober Y axis increases.
   * `'up'` (default) is standard Cartesian; `'down'` is row/matrix convention
   * (row 1 at top).  The library flips the display Y axis so the map renders
   * with +Y pointing up regardless of the prober convention.
   */
  yAxisDirection?: 'up' | 'down';
  /**
   * Direction in which the prober X axis increases.
   * `'right'` (default) is standard; `'left'` is used for backside probing or
   * mirrored coordinate systems.
   */
  xAxisDirection?: 'right' | 'left';
}


/**
 * Reticle (stepper field) overlay configuration.
 * Dimensions are in die counts; `anchorDie` pins a specific die index to the
 * reticle's min-x/min-y corner (bottom-left, since +Y is up).
 */
export interface ReticleConfig {
  /** Field width in number of dies. */
  width: number;
  /** Field height in number of dies. */
  height: number;
  /**
   * Die grid index (x, y) — in original die coordinates (`die.x`/`die.y`) — that
   * sits at the reticle field's min-x/min-y corner (bottom-left, since +Y is up).
   * That die becomes the leftmost, bottom-most die of the field it belongs to;
   * every field boundary is placed relative to it. Controls the phase
   * (alignment) of the reticle grid. Defaults to `{x: 0, y: 0}`.
   */
  anchorDie?: { x: number; y: number };
}

/**
 * Lot-level stacking — collapse results from several wafers into a single map.
 * The aggregated result is used as the `results` for this map; any top-level
 * `results` field is ignored when `lotStack` is present.
 */
export interface LotStackConfig {
  /** One `DieResult[]` per wafer in the lot. */
  results: DieResult[][];
  /** Aggregation method applied per die position across all wafers. */
  method: 'mean' | 'median' | 'stddev' | 'min' | 'max' | 'count' | 'countBin' | 'mode' | 'percent';
  /** Required when `method` is `'countBin'` or `'percent'`. */
  targetBin?: number;
}

/**
 * Metadata for one test measurement.
 * Provides a human-readable name and optional unit for display in tooltips,
 * the colorbar, and the mode selector.
 */
export interface TestDef {
  /**
   * Stable per-test identity — an application-defined integer that uniquely
   * identifies this test within a test program (for example, STDF TEST_NUM).
   * Must match the key used in `DieResult.testValues` / `DieResult.testPass`.
   */
  testNumber: number;
  /** Human-readable test name, e.g. `"Idsat"` or `"Vth"`. */
  name: string;
  /** Physical unit string, e.g. `"A"`, `"V"`, `"Ω"`. Shown in tooltip and colorbar. */
  unit?: string;
  /**
   * When true, value normalization and the colorbar use log₁₀ scale for this test.
   * Silently falls back to linear when any die value is ≤ 0. Default: false.
   */
  logScale?: boolean;
  /**
   * Lower **test limit** (STDF `LO_LIMIT`) — the pass/fail limit, in the test
   * value's units. A value below it is outside the test limits. Both limits are
   * optional independently — some tests have one-sided limits.
   */
  limitLow?: number;
  /** Upper test limit (STDF `HI_LIMIT`). A value above it is outside the test limits. */
  limitHigh?: number;
  /**
   * Whether a value exactly equal to `limitLow` passes. Default `true`. STDF
   * states it per test in `PARM_FLG` bit 6, ATDF in the Limit Compare field.
   */
  limitLowInclusive?: boolean;
  /** Whether a value exactly equal to `limitHigh` passes. Default `true`; STDF `PARM_FLG` bit 7. */
  limitHighInclusive?: boolean;
  /**
   * Lower **specification limit** (STDF `LO_SPEC`) — separate from the test limits,
   * and what process capability (Cp/Cpk/Pp/Ppk) is judged against when both spec
   * limits are given. Without them, capability uses the test limits and says so.
   */
  specLow?: number;
  /** Upper specification limit (STDF `HI_SPEC`). See `specLow`. */
  specHigh?: number;
  /**
   * Lower **validity limit**: the lowest value that is a real measurement. A value
   * below it is a tester clamp (a range overflow, an open-circuit rail), not a
   * reading, and `WaferMapInput.valueFilter` treats it as no value for this test
   * on that die. Separate from the test and spec limits, which judge good against
   * bad; a clamped value is neither.
   */
  validLow?: number;
  /** Upper validity limit. See `validLow`. */
  validHigh?: number;
  /**
   * Test kind: `'P'` (parametric — a continuous measured value) or `'F'`
   * (functional — a pass/fail outcome, conventionally recorded as 1 = pass,
   * 0 = fail, e.g. an STDF FTR). Functional tests render on the wafer map
   * like any other test value, but are excluded from parametric statistics —
   * per-test descriptive stats, capability, correlation, distribution charts,
   * and regional value findings — where a mean or Cpk of a binary outcome
   * would be meaningless. Default: `'P'`.
   */
  testType?: 'P' | 'F';
  /**
   * Set by `buildWaferMap` on a test computed from `derivedTests`, never by the
   * caller. It lives on `TestDef` rather than only on `DerivedTestDef` because
   * `result.testDefs` is one homogeneous `TestDef[]`: every display surface
   * reads its test names from there, and a derived value must be
   * distinguishable from a measured one without a cast — an engineer reading a
   * Cpk table cannot be left to assume a number came off the tester.
   */
  readonly derived?: true;
  /**
   * The expression a `derived` test was computed from, carried through verbatim
   * so a display surface can answer "where did this number come from" without
   * the caller having to hold the definition alongside the result. Absent on a
   * measured test.
   */
  readonly expression?: string;
  /** Named constants the `expression` resolved, for the same reason. */
  readonly constants?: Record<string, number>;
}

/**
 * True when `def` describes a parametric (continuous-value) test — i.e. its
 * values are valid input for parametric statistics (mean, quartiles, Cpk,
 * correlation). Functional tests (`testType: 'F'`) record pass/fail outcomes,
 * not measurements. An undefined def or undefined `testType` defaults to
 * parametric, so untyped callers keep today's behaviour.
 */
export function isParametricTest(def: TestDef | undefined): boolean {
  return def?.testType !== 'F';
}

/**
 * Metadata for one bin number (hard bin or soft bin).
 * Hard bins and soft bins have independent number spaces (both 0–32767 per STDF V4)
 * so separate `hbinDefs` and `sbinDefs` arrays are used — never mixed.
 */
export interface BinDef {
  /** Numeric bin value this definition describes. */
  bin: number;
  /** Human-readable bin name, e.g. `"Pass"` or `"Contact Open"`. */
  name: string;
  /**
   * Optional CSS colour for this bin — e.g. a site's standard bin colour sheet.
   * Wins over the bin colour scheme for this bin (unless the viewer turns
   * "Use colours from bin definitions" off); every bin without one still takes
   * a palette colour. See `resolveBinColors`.
   */
  color?: string;
}

/**
 * Named definition for one `die.metadata` key, opting it into the `'metadata'`
 * plot mode's toolbar entry, color fill, and legend. Presence in
 * `metadataFields` is what makes a key selectable — wmap never guesses which
 * metadata keys are "categorical enough" to plot.
 */
export interface MetadataFieldDef {
  /** The `die.metadata` key this definition applies to. */
  key: string;
  /** Display name for the toolbar entry and map title. Defaults to a Title-Cased version of `key`. */
  label?: string;
  /**
   * Optional per-value name/color overrides. Distinct values not listed here
   * are still shown — auto-labeled with the raw (stringified) value and
   * auto-colored from an ordered palette.
   */
  values?: Array<{ value: string; label?: string; color?: string }>;
}

/** Input accepted by {@link buildWaferMap}.  All fields are optional. */
/** Fields common to both single-wafer and lot-stack inputs. */
export interface WaferMapInputBase {
  /** Wafer geometry — diameter, notch direction, orientation, edge exclusion. */
  waferConfig?: WaferConfig;
  /** Die size and coordinate-system conventions. */
  dieConfig?: DieConfig;
  /** Pre-built die array. When supplied, geometry generation is skipped. */
  dies?: Die[];
  /**
   * Reticle (stepper field) overlay.
   * When provided, `showReticle` defaults to `true` in the scene options.
   */
  reticleConfig?: ReticleConfig;
  /**
   * Bin values that count as pass for yield calculation.
   * Defaults to `[1]` (industry convention: bin 1 = pass).
   * Set to an empty array to suppress yield calculation.
   */
  passBins?: number[];
  /**
   * Equal-radius rings the wafer is divided into for ring overlays, ring yield and
   * ring findings. Default 4. Set it here, once: the result carries it
   * (`WaferMapResult.ringCount`) and the renderers, analysis, panels and reports all
   * read it, so "Ring 2" names the same dies everywhere. A whole number of at least
   * 1; anything else is corrected and reported as an `analysis-option-corrected`
   * warning. No upper bound, deliberately: a fine banding is still gated by the
   * analysis's minimum region size — at 40 rings on a 561-die wafer the ring
   * findings still carry 16–148 dies each, and a die-count-derived cap rejected
   * 3 rings on 28-die wafers that produce correct findings.
   */
  ringCount?: number;
  /**
   * Which limit set a test value must lie inside to be used. A value outside it is
   * treated as missing for that test on that die, and counted
   * (`WaferMapResult.valueFilter`) so every population label can say so.
   *
   * - `'validity'` (default) — the validity limits (`TestDef.validLow`/`validHigh`);
   *   only tests that define them are affected.
   * - `'spec'` / `'test'` — keep only values inside the specification / test limits.
   * - `'none'` — filter nothing.
   *
   * Only values change: bins and each die's recorded verdict (`testPass`) are the
   * tester's own and stay as recorded.
   */
  valueFilter?: ValueFilterMode;
  /**
   * Wafer diameters (mm) treated as standard when sanity-checking an *inferred*
   * diameter. Default `[100, 125, 150, 200, 300]`.
   *
   * **Replaces** the default rather than adding to it, so list the defaults to
   * extend it: `standardDiameters: [100, 125, 150, 200, 300, 76.2]` for a line
   * that also runs 3-inch. Pass `[]` to disable the check entirely, for genuinely
   * non-standard substrates (panels, reclaim, odd R&D shapes) — that is the
   * intended opt-out, rather than suppressing every geometry advisory.
   *
   * Only consulted when the diameter was inferred; a diameter you supply is
   * never second-guessed.
   */
  standardDiameters?: number[];
  /**
   * How to handle multiple `DieResult` entries for the same die position (retests).
   *
   * - `'last'`  (default) — keep the most recent result. Matches pre-existing behaviour
   *              and is appropriate when records are in probe order and the final touch
   *              is the authoritative result.
   * - `'first'` — keep the earliest result. Useful when the first touch is canonical
   *              or when the array is already sorted best-first.
   * - `'best'`  — keep the result with the best hard bin outcome. Pass beats fail
   *              (determined by `passBins`); within the same category, the lower hbin
   *              number wins. Requires `hbin` on each result — if either record in a
   *              comparison has no `hbin`, the existing record is kept. `sbin` and
   *              `testValues` are not used as ordering criteria.
   * - `'worst'` — inverse of `'best'`: fail beats pass; higher hbin number wins within
   *              each category. Same `hbin` requirement applies.
   *
   * Regardless of policy, `die.retestCount` is set on any die that was tested more than
   * once, so retest hotspots are always visible.
   */
  retestPolicy?: 'last' | 'first' | 'best' | 'worst';
  /**
   * Named test definitions — one per test number in `die.testValues`.
   * When provided, tooltips show `"Idsat: 1.23 A"` instead of `"Values: 1.23"`,
   * and the mode selector offers a per-test dropdown entry.
   */
  testDefs?: TestDef[];
  /**
   * Named hard bin definitions — one per distinct `hbin` value.
   * Hard bins and soft bins have independent number spaces (STDF V4: both 0–32767),
   * so they are defined separately.
   * When provided, the bin legend and tooltips show names like `"Pass"` instead of `"Bin 1"`.
   * A `color` on a `BinDef` overrides the active colour scheme for that bin.
   */
  hbinDefs?: BinDef[];
  /**
   * Named soft bin definitions — one per distinct `sbin` value.
   * Soft bins are the logical/test-program classification; hard bins are the physical sort result.
   * Both spaces range 0–32767 and may overlap — define them separately.
   */
  sbinDefs?: BinDef[];
  /**
   * Tests computed from other tests on the same die, rather than measured.
   *
   * Each entry is a `TestDef` plus an `expression`. They are evaluated per probe
   * record at build time — before lot stacking and before retest resolution, so
   * every value is derived from one real touchdown — and then behave as ordinary
   * tests: they appear in `testDefs`, in the value plot modes, the colorbar,
   * tooltips, `analyzeWaferMap`, Insights and the report.
   *
   * ```ts
   * derivedTests: [
   *   { testNumber: 900001, name: 'Leakage Shift', unit: 'uA',
   *     expression: 'abs(t[1020] - t[1010])', limitHigh: 5 },
   *   { testNumber: 900002, name: 'Sweep All Pass', testType: 'F',
   *     expression: 'all(testPass[1010..1025])' },
   * ]
   * ```
   *
   * Expressions are parsed to a typed tree and walked — there is no `eval`, no
   * `Function`, and no way to reach a host object — so a spec can be shared as
   * plain JSON between teams. An entry that cannot be compiled is DROPPED with a
   * `derived-test-invalid` warning naming the position; it is never partially
   * applied.
   *
   * A boolean expression is a verdict: declare `testType: 'F'` and the result
   * lands in `die.testPass`, never as a 1/0 in `testValues`.
   */
  derivedTests?: DerivedTestDef[];
  /**
   * Named definitions for `die.metadata` keys that should be selectable as the
   * `'metadata'` plot mode — a generic categorical view driven by whatever
   * per-die classification a host already has in `metadata` (project, vendor,
   * test site, wafer zone, …), distinct from test/bin results. A key only
   * appears in the toolbar when it's listed here (opt-in, never auto-detected)
   * and at least one die actually has that key set.
   */
  metadataFields?: MetadataFieldDef[];
  /**
   * Controls how edge-excluded dies (dies within the edge exclusion zone) are counted in yield.
   *
   * - `'exclude'` (default) — edge dies are excluded from both numerator and denominator.
   *   `yieldPercent` = `passDies / (passDies + failDies)` counting only non-edge dies.
   * - `'denominator-only'` — edge dies are counted in `totalDies` denominator but never
   *   as pass.  This gives gross die yield: pass count vs. total populated area.
   *   `yieldPercentGross` is also set on `YieldSummary` for unambiguous reference.
   */
  edgeDieYieldMode?: 'exclude' | 'denominator-only';
}

/** Single-wafer input — pass one wafer's die results directly. */
export interface WaferMapInputSingle extends WaferMapInputBase {
  /**
   * Per-die test results from the prober: one object per record, or the same
   * records as columns (`DieColumns`), for a host that already holds columns.
   */
  results?: DieResult[] | DieColumns;
  lotStack?: never;
  layout?: never;
}

/** Lot-stack input — collapse results from multiple wafers into a single aggregated map. */
export interface WaferMapInputLotStack extends WaferMapInputBase {
  /** Lot-level stacking — collapse results from several wafers into a single map. */
  lotStack: LotStackConfig;
  results?: never;
  layout?: never;
}

/**
 * Layout input — a wafer's die sites with no test data: gross die per wafer,
 * reticle and step planning, the expected die map before data exists.
 *
 * Requires `waferConfig.diameter` and `dieConfig.width`/`height`. The map holds
 * every die site lying **fully** on the wafer (notch and flat included), which is
 * the gross die count and the set of sites a prober can step to — so, like a map
 * built from results, it never contains edge-straddling dies. Die `(0, 0)` is the
 * site centred on the wafer, and `x`/`y` count sites in the directions
 * `dieConfig.xAxisDirection`/`yAxisDirection` give. `waferConfig.center` is
 * ignored: the layout defines the centre. `edgeExclusion`, `reticleConfig` and
 * orientation apply as for any map.
 */
export interface WaferMapInputLayout extends WaferMapInputBase {
  layout: true;
  results?: never;
  lotStack?: never;
}

/**
 * Input accepted by {@link buildWaferMap}: one wafer's results
 * ({@link WaferMapInputSingle}), an aggregated lot stack
 * ({@link WaferMapInputLotStack}), or a die layout with no data
 * ({@link WaferMapInputLayout}). Combining them is a type error.
 */
export type WaferMapInput = WaferMapInputSingle | WaferMapInputLotStack | WaferMapInputLayout;

// ── Output types ──────────────────────────────────────────────────────────────

export interface YieldSummary {
  /** Dies with a bin in `passBins`. */
  passDies: number;
  /** Full dies inside wafer boundary with a bin not in `passBins`. */
  failDies: number;
  /** Full dies whose centres fall within the edge exclusion zone. */
  edgeExcludedDies: number;
  /** Dies that straddle the wafer boundary. */
  partialDies: number;
  /** Total full dies inside wafer boundary used for yield (excludes edge and partial). */
  totalDies: number;
  /** `(passDies / totalDies) × 100` in [0, 100], or `null` when no bin data is present. */
  yieldPercent: number | null;
  /**
   * Gross die yield: `passDies / (passDies + failDies + edgeExcludedDies) × 100` in [0, 100].
   * Set when `edgeDieYieldMode: 'denominator-only'` was passed; `null` otherwise.
   */
  yieldPercentGross?: number | null;
}


/**
 * A non-fatal advisory raised while `buildWaferMap` inferred geometry from data.
 * Surface these to the user (a panel, a log, a status line) instead of letting
 * silent inference mask questionable input — an engineer reading a wafer map
 * built on guessed geometry must be told the geometry was guessed.
 */
export interface WaferWarning {
  /**
   * Stable machine-readable key for the advisory. Branch on this, not on
   * `message` (which is prose and may be reworded). Known codes:
   * - `'partial-coverage'` — data does not span a full symmetric wafer; the
   *   inferred diameter and centre may be wrong and dies may be mis-positioned.
   * - `'geometry-conflict'` — `waferConfig.diameter` and `dieConfig.width`/`height`
   *   were BOTH supplied, and the wafer is too small to contain the probed dies.
   *   Since a die with test results is a real prober position and is always fully
   *   on the wafer, the two supplied values contradict each other and the die
   *   positions are the trustworthy side. wmap does not silently resize a diameter
   *   you asserted — it reports this so you can correct one of them. Only raised
   *   when the pitch was supplied: pitch is a free scaling parameter, so with an
   *   inferred pitch "the dies don't fit" is not a statement about your data.
   * - `'non-standard-diameter'` — the wafer diameter was INFERRED from the die
   *   extent (a pitch was supplied, a diameter was not) and came out off the
   *   standard wafer-size ladder (SEMI M1: 100/150/200/300 mm and the smaller
   *   legacy sizes). Silicon only comes in those sizes, so a result like 210 mm
   *   is evidence the inference went wrong — almost always because the outer
   *   dies were never probed, so the die extent understates the wafer. Every die
   *   is then placed against a wafer that is too small, which moves dies between
   *   rings and changes ring and edge findings. Supply `waferConfig.diameter`.
   *
   *   There is deliberately no matching advisory for an inferred *pitch*: that
   *   is derived to fit the supplied diameter, so it is always self-consistent
   *   and there is nothing to check it against.
   * - `'diameter-exceeds-die-extent'` — a SUPPLIED `waferConfig.diameter` that the
   *   probed dies fill less than 75% of. The mirror of `geometry-conflict`, which
   *   asks whether the dies *fit*; this asks whether they *fill*. An over-large
   *   wafer is not harmless: ring bands are equal-radius, so it crushes dies into
   *   the inner rings and empties the outer ones — at a 10× diameter every die
   *   lands in ring 1 — and ring/quadrant/edge findings then describe the assumed
   *   wafer, not the probed area. A genuinely partial map looks identical and is
   *   equally worth reporting, so the message names both causes.
   * - `'implausible-center'` — a supplied `waferConfig.center`, with no diameter, lies
   *   more than the dies' own span outside their bounding box on either axis. It
   *   was ignored and the centre inferred from the dies, since sizing the wafer to
   *   reach the dies from it would draw a wafer many times the die extent. Typical
   *   source: a placeholder centre in a tester's WCR record. Supply
   *   `waferConfig.diameter` too if the centre is real.
   * - `'test-count-capped'` — no longer raised. A skipped test-value analysis is
   *   recorded in `StatsSummary.stats.testValueAnalysis` and offered in the
   *   renderers' Findings section instead.
   * - `'analysis-option-corrected'` — raised by `analyzeWaferMap` (or `buildWaferMap`, for `ringCount`): a numeric option
   *   was outside the range that can produce a meaningful analysis and was clamped.
   *   The message names each correction. Only reachable from untyped callers now
   *   that the statistical thresholds are internal, but a wrong `sectorCount`, or a
   *   wrong `ringCount` on `buildWaferMap`, still gets here from TypeScript.
   * - `'edge-exclusion-exceeds-radius'` — `waferConfig.edgeExclusion` is larger than
   *   the resolved wafer radius (most likely when the diameter was itself inferred
   *   from sparse/partial data). The excluded band is clamped to the whole wafer
   *   rather than silently producing a smaller, wrong ring.
   * - `'bin-colors-shared'` — raised by the renderers for the bin map on screen:
   *   some bins are drawn in the same colour as another bin (more bins than the
   *   bin colour scheme has distinct colours, or a `BinDef.color` repeats one).
   *   Every die is drawn correctly; colour alone just cannot separate those bins.
   * - `'pass-bins-mixed'` — raised by `renderWaferGallery`: the wafers shown were
   *   built with different pass bins, and some hard bins pass on one wafer and fail
   *   on another. Each wafer's verdicts and yield are its own and correct; a bin
   *   has one colour and one legend row, so those bins show as failing there.
   * - `'ring-count-mixed'` — raised by `renderWaferGallery`: its wafers were built with
   *   different `ringCount`s. Each card and each wafer's findings use their own; the
   *   lot-level ring figures (Summary panel, report, Insights) use the count named in
   *   the message.
   *
   * - `'input-values-not-numbers'` — raised by `buildWaferMap`: bins or test values
   *   were given as text (or verdicts as something other than true/false), as a
   *   CSV parser produces. They are not converted, so those dies are judged and
   *   plotted wrongly — a bin of "1" is not pass bin 1. The message counts them.
   * - `'input-values-outside-stdf'` — raised by `buildWaferMap`: bins, coordinates,
   *   test numbers, site numbers or `waferConfig.orientation` outside the STDF V4
   *   ranges, or test values that are not finite. Each is treated as missing: the
   *   bin or site is absent, the die has no position, the test is left out, the
   *   value is dropped, the map is built at orientation 0. A `NaN` bin is no bin,
   *   and is counted here too.
   * - `'retests-by-part-id'` — raised by `buildWaferMap` (severity `'info'`): dies
   *   with no position that share a part ID were treated as retests of one die.
   *   Blank part IDs never match, and part IDs are not used on a wafer where one
   *   value covers more than 20% of the unpositioned records (a default, not an ID).
   * - `'derived-test-invalid'` — raised by `buildWaferMap`: a `derivedTests` entry
   *   could not be compiled — a parse or type error in its `expression`, a
   *   `testNumber` that collides with a measured test, a `testType` that
   *   disagrees with what the expression produces, or an accessor that is
   *   statically impossible (`t[n]` on a functional test, `specPass[n]` on a test
   *   with no limits). The message names the test and the position in the
   *   expression. That derived test is DROPPED — never partially applied, since a
   *   half-working expression plots wrong numbers rather than no numbers. Also
   *   used for the non-fatal unit-mismatch advisory, where the value IS computed.
   * - `'input-field-removed'` — raised by `buildWaferMap`: the input used a name
   *   removed in an earlier release (`data`, `die`, `stack`, `values`,
   *   `TestDef.index`, `dieConfig.origin`, `waferConfig.flat`,
   *   `reticleConfig.anchor`, `lotStack.aggr`). It was not honoured, so what it
   *   described — for `data` and `values`, the data itself — is missing from the
   *   map. The message names each one and its replacement.
   *
   * The union is intentionally open to string so future advisory codes can be
   * added without a breaking change; switch with a `default` branch.
   */
  code: 'partial-coverage' | 'geometry-conflict' | 'non-standard-diameter'
      | 'diameter-exceeds-die-extent' | 'test-count-capped'
      | 'edge-exclusion-exceeds-radius' | 'analysis-option-corrected'
      | 'bin-colors-shared' | 'pass-bins-mixed' | 'ring-count-mixed' | 'input-field-removed'
      | 'input-values-not-numbers' | 'input-values-outside-stdf' | 'retests-by-part-id'
      | 'derived-test-invalid' | 'values-excluded' | 'implausible-center' | (string & {});
  /** Human-readable explanation, suitable for direct display. */
  message: string;
  /**
   * How much this affects trust in what is on screen. Drives the built-in
   * warning indicator's colour and ordering; default `'warning'` when absent.
   *
   * - `'error'` — the map may be *positionally wrong* (dies drawn in the wrong
   *   place). Nothing downstream of the geometry can be trusted.
   * - `'warning'` — something the viewer expected is absent or degraded, but what
   *   is drawn is correct.
   * - `'info'` — worth knowing, no impact on correctness.
   */
  severity?: 'error' | 'warning' | 'info';
  /** Inference confidence in [0, 1] for the related quantity, when one exists. */
  confidence?: number;
}

export interface WaferMapResult {
  /** Resolved wafer geometry — diameter, radius, centre, notch, orientation. */
  wafer: Wafer;
  /**
   * Every die, carrying its original grid coordinates (`x`/`y`), physical
   * position, bin/test data and eligibility flags. Dies with no reported
   * position are included here — guard with `hasPosition` before using
   * coordinates.
   */
  dies: Die[];
  /**
   * The initial plot mode selected by `buildWaferMap` — `'value'` when test values are
   * present, `'hardBin'` otherwise. Used to initialise the toolbar to the most useful mode.
   */
  plotMode: PlotMode;
  /** Wafer metadata copied from `waferConfig.metadata`, or `null` if none was provided. */
  metadata: import('../core/metadata.js').WaferMetadata | null;
  /** `true` when the result was built from a `lotStack` aggregation. */
  isLotStack: boolean;
  /**
   * @internal The data's own axis flip (`dieConfig.xAxisDirection` / `yAxisDirection` /
   * `coordinateOrigin`), which the renderers feed back into every view they build.
   * Its presence also marks a map as built by `buildWaferMap` (`isBuiltMap`).
   */
  dataAxisFlip: { x: boolean; y: boolean };
  /** Reticle configuration used to generate the overlay and reticle-local groupings. */
  reticleConfig?: ReticleConfig;
  /**
   * Coordinate space of `die.physX` / `die.physY` and wafer dimensions:
   * - **'mm'**         — at least one physical dimension was provided or could
   *                      be inferred; all spatial values are in real millimetres.
   * - **'normalized'** — only grid positions were supplied; coordinates are
   *                      proportionally correct but not in physical mm.
   */
  units: 'mm' | 'normalized';
  /**
   * How much of the geometry had to be guessed, and how confident each guess is.
   * `confidence` runs 0–1, where 1 means the value was supplied rather than
   * inferred. Worth surfacing when a map looks wrong: a low `wafer` or `diePitch`
   * confidence usually means sparse or partial data, and is the first thing to
   * check before suspecting the data itself. See `warnings` for the advisories
   * these confidences drive.
   */
  inference: {
    /** Wafer diameter/centre. `method` names how it was derived, e.g. `'inferred-from-xy'`. */
    wafer:    { confidence: number; method: string };
    /** Die pitch. `units` is `'mm'` when a real physical scale was established, `'normalized'` when not. */
    diePitch: { confidence: number; units: 'mm' | 'normalized' };
    /** The die grid's origin and step. */
    grid:     { confidence: number };
  };
  /**
   * Structured non-fatal advisories raised while inferring geometry from data.
   * Always present; empty when geometry was supplied or confidently inferred.
   * Branch on `warning.code` and display `warning.message`. The most important
   * case is `'partial-coverage'`: data that does not span a full symmetric
   * wafer, where the inferred diameter and centre may be wrong. Read this
   * programmatically rather than relying on console output.
   */
  warnings: WaferWarning[];
  /** Die population statistics. */
  dataCoverage: {
    /** Positioned dies inside the wafer boundary that have at least one value or bin. */
    filledDies: number;
    /** Total positioned dies inside the wafer boundary (including partial). Excludes unpositioned dies — see `unpositionedDies`. */
    totalDies: number;
    /** Positioned dies falling within the edge exclusion zone. */
    edgeExcludedDies: number;
    /**
     * Dies with no reported x/y position at all (see `Die.x`/`hasPosition`).
     * Always present, `0` when every die is positioned. These dies are
     * counted in `dies` and in every non-spatial stat (yield, bin counts,
     * per-test analysis) but never in `totalDies`/`filledDies`/`ratio`
     * above, and never drawn on the map/gallery canvas.
     */
    unpositionedDies: number;
    /** `filledDies / totalDies` in [0, 1] — `0` when there are no positioned dies, even if `unpositionedDies` is large. */
    ratio: number;
  };
  /**
   * The bins that pass, as given to `buildWaferMap` (default `[1]`) — the ones
   * `yield` was computed with. Carried so everything downstream judges pass/fail
   * the same way: `renderWaferMap`, `renderWaferGallery` (per wafer) and
   * `analyzeWaferMap` all read it, and none of them has a `passBins` option: this
   * is the one place pass bins are set. A map not built by `buildWaferMap`
   * states them in this same field.
   */
  passBins: number[];
  /**
   * What the value filter took out (`WaferMapInput.valueFilter`): the limit set it
   * used and, per test, how many values were excluded. Absent when nothing was
   * excluded. Counts are across every wafer of a lot build.
   */
  valueFilter?: ValueFilterSummary;
  /**
   * Rings the wafer is divided into (`WaferMapInput.ringCount`, default 4). The
   * renderers, `analyzeWaferMap`, panels and reports read it and none has a ring
   * count option of its own, so ring boundaries and ring findings always agree.
   */
  ringCount: number;
  /** Yield statistics computed against `passBins`. */
  yield: YieldSummary;
  /** Generated reticle geometry — pass as `viewOptions.reticles` to `renderWaferMap` to show the reticle overlay. */
  reticles: Reticle[];
  /** Named hard bin definitions passed to `buildWaferMap`. Consumed automatically by the renderer — no need to pass again to `renderWaferMap`. */
  hbinDefs?: BinDef[];
  /** Named soft bin definitions passed to `buildWaferMap`. Consumed automatically by the renderer — no need to pass again to `renderWaferMap`. */
  sbinDefs?: BinDef[];
  /** Named test definitions passed to `buildWaferMap`. Consumed automatically by the renderer — no need to pass again to `renderWaferMap`. */
  testDefs?: TestDef[];
  /** Named metadata-field definitions passed to `buildWaferMap`. Consumed automatically by the renderer — no need to pass again to `renderWaferMap`. */
  metadataFields?: MetadataFieldDef[];
  /**
   * Lot-stack aggregation method used when `lotStack` was passed to `buildWaferMap`.
   * `undefined` for single-wafer results.
   */
  aggrMethod?: string;
  /**
   * Number of wafers aggregated when `lotStack` was passed to `buildWaferMap`.
   * `undefined` for single-wafer results.
   */
  lotSize?: number;
}

/**
 * @internal Whether `map` was built by `buildWaferMap`, rather than being an input
 * or a map a host assembled from its own pieces. Survives a spread and a worker's
 * structured clone, which is why it tests a field and not object identity.
 */
export function isBuiltMap(map: object): map is WaferMapResult {
  return 'wafer' in map && 'dies' in map && 'dataAxisFlip' in map;
}

// ── Internal normalized model ─────────────────────────────────────────────────

interface Normalized {
  results:      DieResult[];
  waferOpts:    WaferConfig    | undefined;
  dieOpts:      DieConfig      | undefined;
  explicitDies: Die[]          | undefined;
  reticleOpts:  ReticleConfig  | undefined;
  lotStackOpts: LotStackConfig | undefined;
  passBins:     number[];
  ringCount:    number;
  valueFilter:  ValueFilterMode;
  /** Correction to `ringCount`, joined into the result's warnings. */
  ringCountWarning: WaferWarning | undefined;
  removedFieldWarning: WaferWarning | undefined;
  /** Wrong-type and outside-STDF-range input values, joined into the result's warnings. */
  inputValueWarnings: WaferWarning[];
  standardDiameters: number[] | undefined;
  testDefs:     TestDef[] | undefined;
  hbinDefs:     BinDef[]  | undefined;
  sbinDefs:     BinDef[]  | undefined;
  metadataFields: MetadataFieldDef[] | undefined;
  derivedTests: DerivedTestDef[] | undefined;
  retestPolicy:      'last' | 'first' | 'best' | 'worst';
  edgeDieYieldMode:  'exclude' | 'denominator-only';
}


/** `WaferMapInput.ringCount`, validated — see its doc for why there is no upper bound. */
function resolveRingCount(raw: unknown): { ringCount: number; ringCountWarning: WaferWarning | undefined } {
  const corrected = (ringCount: number, why: string) => ({
    ringCount,
    ringCountWarning: {
      code: 'analysis-option-corrected',
      severity: 'warning' as const,
      message: `ringCount=${String(raw)} ${why} (using ${ringCount}).` },
  });
  if (raw === undefined) return { ringCount: defaultRingCount(), ringCountWarning: undefined };
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return corrected(defaultRingCount(), 'is not a finite number');
  const whole = Math.max(1, Math.round(raw));
  return whole === raw ? { ringCount: raw, ringCountWarning: undefined } : corrected(whole, 'is not a whole number of at least 1');
}

/** The input with its STDF-illegal values removed, and what was found. */
interface CheckedInput {
  warnings: WaferWarning[];
  /** Replacements for the input's results, lot-stack wafers and pre-built dies; absent when nothing changed. */
  results?: DieResult[];
  stackResults?: DieResult[][];
  dies?: Die[];
  /** The orientation to build with, normalised to 0/90/180/270. */
  orientation?: 0 | 90 | 180 | 270;
  /** `testDefs` without definitions whose test number STDF cannot store; absent when none were dropped. */
  testDefs?: TestDef[];
}

/**
 * Input values that are the wrong type or outside STDF V4's ranges — one pass over
 * the input for both.
 *
 * Wrong type: bins, sites, test values and verdicts. CSV parsers hand every
 * field over as text, and string x/y are caught (buildWaferMap throws). A bin of
 * "1" is not pass bin 1 and a test value of "0.5" is not a measurement, so each
 * is treated as missing and reported — never converted, the same rule as removed
 * input names: the caller fixes the data.
 *
 * Outside STDF V4's ranges (`core/stdf.ts`): treated as missing, and reported.
 * Every value wmap holds must be storable in STDF, and a value that is not cannot
 * be a real measurement — a bin of 40000, a coordinate of 1.5, a test number of
 * −5, a site of 300, an infinite reading. A bin or site becomes absent; a die with
 * an illegal coordinate loses its position (both x and y, never one); an illegal
 * test number drops that test from every die and from `testDefs`; a non-finite
 * test value is dropped. The caller's objects are never modified: a row that
 * needs a change is copied.
 *
 * The same rules apply to `results`, every lot-stack wafer and pre-built `dies`.
 * A pre-built die that loses its position is carried as an unpositioned die.
 *
 * Bins, positions and sites are checked on every die. Test values and verdicts are
 * checked on every die too, for the test numbers found on a sample of dies (the
 * first 50 and every 100th): walking every die's own keys cost more than the rest
 * of the build, and a parser writes the same test columns for the whole wafer, so
 * the sample always sees them.
 */
function checkInputValues(input: DieResult[] | WaferMapInput, columns?: ColumnFindings): CheckedInput {
  const top = (Array.isArray(input) ? {} : input) as {
    results?: unknown; lotStack?: { results?: unknown }; dies?: unknown; waferConfig?: { orientation?: unknown }; testDefs?: unknown;
  };
  const counts = { hbin: 0, sbin: 0, siteNum: 0, testValues: 0, testPass: 0 };
  let example: string | undefined;
  const note = (field: keyof typeof counts, value: unknown) => {
    counts[field]++;
    example ??= `${field} ${JSON.stringify(value)}`;
  };
  const outside = { bins: 0, positions: 0, values: 0, sites: 0, orientation: 0 };
  const badTestNumbers = new Set<string>();
  let binsNaN = 0;
  // Test data in columns was checked as it was read (`linkColumns`).
  if (columns) {
    counts.testValues += columns.wrongValues;
    counts.testPass += columns.wrongVerdicts;
    if (columns.example !== undefined) example ??= columns.example;
    outside.values += columns.nonFinite;
    for (const k of columns.badTestNumbers) badTestNumbers.add(k);
  }

  type Row = DieResult & Record<string, unknown>;
  /** Whether to keep a bin. A wrong-type bin is dropped (and reported by the caller). */
  const binOk = (v: unknown): boolean => {
    if (v == null) return true;
    if (typeof v !== 'number') return false;
    if (Number.isNaN(v)) { binsNaN++; return false; }
    if (!isStdfBin(v)) { outside.bins++; return false; }
    return true;
  };

  function cleanWafer<T extends DieResult | Die>(wafer: readonly unknown[]): T[] | undefined {
    const valueKeys = new Set<string>();
    const verdictKeys = new Set<string>();
    for (let i = 0; i < wafer.length; i += i < 50 ? 1 : 100) {
      const r = wafer[i] as Row | null;
      if (r === null || typeof r !== 'object') continue;
      if (r.testValues && typeof r.testValues === 'object') for (const k of Object.keys(r.testValues)) valueKeys.add(k);
      if (r.testPass && typeof r.testPass === 'object') for (const k of Object.keys(r.testPass)) verdictKeys.add(k);
    }
    const vKeys = [...valueKeys];
    const pKeys = [...verdictKeys];
    const legalKey = (k: string) => isStdfTestNumber(Number(k));
    for (const k of new Set([...vKeys, ...pKeys])) if (!legalKey(k)) badTestNumbers.add(k);
    // Per key, once per wafer — not per die: the loops below visit every die for
    // every key, and a string key costs a conversion on each read (13.6M on a
    // 266k-die, 51-test lot, most of this function's time in WebKit).
    const vLegal = vKeys.map(legalKey), pLegal = pKeys.map(legalKey);
    const vIdx = vKeys.map(Number), pIdx = pKeys.map(Number);

    let out: T[] | undefined;
    for (let i = 0; i < wafer.length; i++) {
      const d = wafer[i];
      if (d === null || typeof d !== 'object') continue;
      const r = d as Row;
      let row: Row | undefined;   // this die's copy, made on the first change
      const edit = (): Row => (row ??= { ...r });

      if (r.hbin != null && typeof r.hbin !== 'number') note('hbin', r.hbin);
      if (r.sbin != null && typeof r.sbin !== 'number') note('sbin', r.sbin);
      if (!binOk(r.hbin)) edit().hbin = undefined;
      if (!binOk(r.sbin)) edit().sbin = undefined;
      const xBad = typeof r.x === 'number' && !isStdfCoord(r.x);
      const yBad = typeof r.y === 'number' && !isStdfCoord(r.y);
      if (xBad || yBad) {
        outside.positions += (xBad ? 1 : 0) + (yBad ? 1 : 0);
        const e = edit(); e.x = undefined; e.y = undefined;
      }
      if (r.siteNum != null && typeof r.siteNum !== 'number') { note('siteNum', r.siteNum); edit().siteNum = undefined; }
      else if (typeof r.siteNum === 'number' && !isStdfSite(r.siteNum)) { outside.sites++; edit().siteNum = undefined; }

      const tv = r.testValues as Record<string, unknown> | undefined;
      if (tv && typeof tv === 'object') {
        let values: Record<string, unknown> | undefined;
        for (let j = 0; j < vKeys.length; j++) {
          const k = vKeys[j];
          const v = tv[vIdx[j]];
          if (v == null) continue;
          if (!vLegal[j]) { (values ??= { ...tv }); delete values[k]; continue; }
          if (typeof v !== 'number') { note('testValues', v); (values ??= { ...tv }); delete values[k]; }
          else if (!Number.isFinite(v)) { outside.values++; (values ??= { ...tv }); delete values[k]; }
        }
        if (values) edit().testValues = values as DieResult['testValues'];
      }
      const tp = r.testPass as Record<string, unknown> | undefined;
      if (tp && typeof tp === 'object') {
        let verdicts: Record<string, unknown> | undefined;
        for (let j = 0; j < pKeys.length; j++) {
          const k = pKeys[j];
          const v = tp[pIdx[j]];
          if (v == null) continue;
          if (!pLegal[j]) { (verdicts ??= { ...tp }); delete verdicts[k]; continue; }
          if (typeof v !== 'boolean') { note('testPass', v); (verdicts ??= { ...tp }); delete verdicts[k]; }
        }
        if (verdicts) edit().testPass = verdicts as DieResult['testPass'];
      }
      if (row) (out ??= wafer.slice() as T[])[i] = row as unknown as T;
    }
    return out;
  }

  const checked: CheckedInput = { warnings: [] };
  if (Array.isArray(input)) {
    checked.results = cleanWafer(input);
  } else {
    if (Array.isArray(top.results)) checked.results = cleanWafer(top.results);
    if (Array.isArray(top.dies)) checked.dies = cleanWafer(top.dies);
    const stacked = top.lotStack?.results;
    if (Array.isArray(stacked)) {
      const cleaned = stacked.map(w => (Array.isArray(w) ? cleanWafer(w) : undefined));
      if (cleaned.some(Boolean)) checked.stackResults = cleaned.map((c, i) => c ?? stacked[i]);
    }
  }

  // Test definitions for a number STDF cannot store describe a test no die can carry.
  if (Array.isArray(top.testDefs)) {
    const defs = top.testDefs as TestDef[];
    const kept = defs.filter(d => d == null || typeof d.testNumber !== 'number' || isStdfTestNumber(d.testNumber));
    for (const d of defs) if (!kept.includes(d)) badTestNumbers.add(String(d.testNumber));
    if (kept.length !== defs.length) checked.testDefs = kept;
  }

  const orientation = top.waferConfig?.orientation;
  if (typeof orientation === 'number') {
    const turned = Number.isFinite(orientation) ? ((orientation % 360) + 360) % 360 : NaN;
    if (turned === 0 || turned === 90 || turned === 180 || turned === 270) checked.orientation = turned;
    else { outside.orientation++; checked.orientation = 0; }
  }

  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  const parts: string[] = [];
  if (counts.hbin)       parts.push(plural(counts.hbin, 'hard bin'));
  if (counts.sbin)       parts.push(plural(counts.sbin, 'soft bin'));
  if (counts.siteNum)    parts.push(plural(counts.siteNum, 'site number'));
  if (counts.testValues) parts.push(plural(counts.testValues, 'test value'));
  if (counts.testPass)   parts.push(plural(counts.testPass, 'pass/fail verdict'));
  if (parts.length) {
    const message = `buildWaferMap received ${parts.join(', ')} of the wrong type (for example ${example}), `
      + 'treated as missing. Bins, sites and test values must be numbers and verdicts true/false — a bin of "1" is '
      + 'not pass bin 1 — so those dies have no bin, no site, no value or no verdict, and yield and every chart '
      + 'leave them out. Convert them with Number() (and verdicts to booleans) and rebuild.';
    console.warn(`[wafermap] ${message}`);
    checked.warnings.push({ code: 'input-values-not-numbers', message, severity: 'error' });
  }

  const range: string[] = [];
  if (outside.bins)        range.push(`${plural(outside.bins, 'bin')} (legal: whole numbers 0–${STDF_BIN_MAX}) — those dies have no bin`);
  if (outside.positions)   range.push(`${plural(outside.positions, 'coordinate')} (legal: whole numbers −${STDF_COORD_MAX} to ${STDF_COORD_MAX}) — those dies have no position`);
  if (badTestNumbers.size) range.push(`${plural(badTestNumbers.size, 'test number')} (legal: whole numbers 0–${STDF_TEST_NUM_MAX}) — those tests are left out`);
  if (outside.values)      range.push(`${plural(outside.values, 'test value')} that ${outside.values === 1 ? 'is' : 'are'} not finite — left out`);
  if (outside.sites)       range.push(`${plural(outside.sites, 'site number')} (legal: 0–${STDF_SITE_MAX}) — those dies have no site`);
  if (outside.orientation) range.push('a waferConfig.orientation other than 0, 90, 180 or 270 — the map is built at 0');
  if (range.length || binsNaN) {
    const sentences: string[] = [];
    if (range.length) sentences.push(`buildWaferMap received values outside the STDF V4 ranges, treated as missing: ${range.join('; ')}.`);
    if (binsNaN) sentences.push(`${plural(binsNaN, 'bin was', 'bins were')} NaN and ${binsNaN === 1 ? 'is' : 'are'} treated as no bin.`);
    const message = sentences.join(' ');
    console.warn(`[wafermap] ${message}`);
    checked.warnings.push({ code: 'input-values-outside-stdf', message, severity: 'warning' });
  }
  return checked;
}

/**
 * Input names removed in earlier releases. A typed caller cannot pass them; an
 * untyped one still can, and each used to vanish without a trace — `data` in place
 * of `results` built an empty map, `values` in place of `testValues` a map with no
 * test data. Neither looks broken, so every one found is reported. None is
 * honoured: this reports, it never translates.
 */
function removedInputWarning(input: DieResult[] | WaferMapInput): WaferWarning | undefined {
  const set = (o: unknown, key: string): boolean =>
    o !== null && typeof o === 'object' && (o as Record<string, unknown>)[key] !== undefined;
  const top = (Array.isArray(input) ? {} : input) as Record<string, unknown>;
  const found: string[] = [];
  const check = (present: boolean, name: string, now: string): void => {
    if (present) found.push(`\`${name}\` (now \`${now}\`)`);
  };
  check(set(top, 'data'),  'data',  'results');
  check(set(top, 'die'),   'die',   'dieConfig');
  check(set(top, 'stack'), 'stack', 'lotStack');
  check(set(top.dieConfig, 'origin'),     'dieConfig.origin',     'dieConfig.coordinateOrigin');
  check(set(top.waferConfig, 'flat'),     'waferConfig.flat',     'waferConfig.notch');
  check(set(top.reticleConfig, 'anchor'), 'reticleConfig.anchor', 'reticleConfig.anchorDie');
  check(set(top.lotStack, 'aggr'),        'lotStack.aggr',        'lotStack.method');
  check(Array.isArray(top.testDefs) && top.testDefs.some(d => set(d, 'index') && !set(d, 'testNumber')),
    'TestDef.index', 'TestDef.testNumber');
  // A sample per wafer is enough: data written against the old field carries it on every die.
  const lotWafers = set(top.lotStack, 'results') ? (top.lotStack as { results: unknown }).results : [];
  const wafers = (Array.isArray(input) ? [input] : [top.results, ...(Array.isArray(lotWafers) ? lotWafers : [])])
    .filter((w): w is unknown[] => Array.isArray(w));
  check(wafers.some(w => w.slice(0, 100).some(d => set(d, 'values'))), 'values', 'testValues');
  if (!found.length) return undefined;
  const many = found.length > 1;
  const message = `buildWaferMap ignored ${found.join(', ')}: ${many ? 'these names were' : 'that name was'} `
    + `removed in an earlier release, so what ${many ? 'they' : 'it'} described is not on this map. Rename and rebuild.`;
  console.warn(`[wafermap] ${message}`);
  return { code: 'input-field-removed', message, severity: 'error' };
}

/**
 * Turn a layout request into ordinary results: one data-less result per die site
 * lying fully on the wafer, anchored so site (0, 0) is the wafer centre. Every
 * later step — orientation, axis flips, edge exclusion, reticles — is
 * then the same code a map built from test data runs, and the invariant that a
 * result die is always fully on the wafer holds by construction.
 */
function expandLayout(input: WaferMapInput): WaferMapInput {
  if ((input as { results?: unknown }).results !== undefined || (input as { lotStack?: unknown }).lotStack !== undefined) {
    throw new Error('buildWaferMap: pass `layout`, `results` or `lotStack` — only one.');
  }
  const diameter = input.waferConfig?.diameter;
  const width = input.dieConfig?.width;
  const height = input.dieConfig?.height;
  if (!(diameter! > 0 && width! > 0 && height! > 0)) {
    throw new Error('buildWaferMap: `layout` needs waferConfig.diameter and dieConfig.width and height, all positive.');
  }
  // Clipped in the wafer's own frame, before orientation — the frame the notch is
  // defined in. Orientation and axis flips are applied to these positions later,
  // exactly as for prober data, so a site is expressed in the caller's axis
  // directions here: a site physically above centre is y = -1 when y counts down.
  const wafer = createWafer({ diameter: diameter!, notch: input.waferConfig?.notch, orientation: 0 });
  const sites = clipDiesToWafer(generateDies(wafer, { width: width!, height: height! }), wafer, { width: width!, height: height! })
    .filter(die => !die.partial);
  const { flipX, flipY } = resolveAxisFlips(input.dieConfig, { type: 'center' });
  const { layout: _layout, ...rest } = input as WaferMapInputLayout;
  return {
    ...rest,
    results: sites.map(site => ({ x: flipX ? -site.x! : site.x!, y: flipY ? -site.y! : site.y! })),
    waferConfig: { ...input.waferConfig, center: { x: 0, y: 0 } },
    // The layout's own coordinates are centre-origin; axis directions carry over.
    dieConfig: { ...input.dieConfig, coordinateOrigin: { type: 'center' } },
  };
}

function normalizeInput(rawInput: DieResult[] | WaferMapInput): Normalized {
  if (!Array.isArray(rawInput) && 'results' in rawInput && rawInput.results !== undefined && 'lotStack' in rawInput && rawInput.lotStack !== undefined) {
    throw new Error('buildWaferMap: pass either `results` or `lotStack`, not both.');
  }
  // Columns become linked record shells first, so the input checks below see
  // their positions, bins and sites like any row's. Rows are linked after the
  // checks, from the cleaned rows.
  const findings: ColumnFindings = { wrongVerdicts: 0, wrongValues: 0, nonFinite: 0, badTestNumbers: [] };
  const input: DieResult[] | WaferMapInput = !Array.isArray(rawInput) && isDieColumns(rawInput.results)
    ? { ...rawInput, results: linkColumns(rawInput.results, findings).records } as WaferMapInputSingle
    : rawInput;
  const checked = checkInputValues(input, findings);
  if (Array.isArray(input)) {
    return {
      results:          linked(checked.results ?? input as DieResult[]),
      waferOpts:        undefined,
      dieOpts:          undefined,
      explicitDies:     undefined,
      reticleOpts:      undefined,
      lotStackOpts:     undefined,
      passBins:         normalizePassBins(undefined),
      ringCount:        defaultRingCount(),
      valueFilter:      'validity',
      ringCountWarning: undefined,
      removedFieldWarning: removedInputWarning(input),
      inputValueWarnings: checked.warnings,
      standardDiameters: undefined,
      testDefs:         undefined,
      hbinDefs:         undefined,
      sbinDefs:         undefined,
      metadataFields:   undefined,
      derivedTests:     undefined,
      retestPolicy:     'last',
      edgeDieYieldMode: 'exclude' };
  }
  return {
    results:          linked(checked.results ?? (input.results as DieResult[] | undefined) ?? []),
    waferOpts:        checked.orientation === undefined || input.waferConfig === undefined
      ? input.waferConfig : { ...input.waferConfig, orientation: checked.orientation },
    dieOpts:          input.dieConfig,
    explicitDies:     checked.dies ?? input.dies,
    reticleOpts:      input.reticleConfig,
    lotStackOpts:     input.lotStack
      ? { ...input.lotStack, results: (checked.stackResults ?? input.lotStack.results).map(linked) } : undefined,
    passBins:         normalizePassBins(input.passBins),
    valueFilter:      input.valueFilter ?? 'validity',
    ...resolveRingCount(input.ringCount),
    removedFieldWarning: removedInputWarning(input),
    inputValueWarnings: checked.warnings,
    standardDiameters: input.standardDiameters,
    // An empty array from a HOST means "I described no tests", which is the same
    // statement as not passing the field — so it is normalised to `undefined`
    // here, at the one boundary a host's input crosses.
    //
    // Downstream, `[]` is a DIFFERENT and load-bearing statement:
    // `renderWaferGallery`'s `lotTestDefs()` returns it to mean "reconciled the
    // population and kept nothing", which `buildDataModeEntries` and
    // `resolveTestColumns` must not override by discovering bare test numbers
    // back from the dies. That path never comes through here. Without this
    // normalisation the two meanings collided on the one input a host actually
    // writes: `buildWaferMap({ results, testDefs: [] })` silently lost every
    // value plot mode and every die-list test column.
    testDefs:         (checked.testDefs ?? input.testDefs)?.length ? checked.testDefs ?? input.testDefs : undefined,
    hbinDefs:         input.hbinDefs,
    sbinDefs:         input.sbinDefs,
    metadataFields:   input.metadataFields,
    derivedTests:     input.derivedTests?.length ? input.derivedTests : undefined,
    retestPolicy:     input.retestPolicy ?? 'last',
    edgeDieYieldMode: input.edgeDieYieldMode ?? 'exclude' };
}

/** A wafer's records as linked shells: rows are linked here; shells from columns already are. */
function linked(records: DieResult[]): DieResult[] {
  return records.length > 0 && dieLink(records[0]) !== undefined ? records : linkRows(records).records;
}

// ── Grid origin & axis helpers ────────────────────────────────────────────────

function detectOrigin(
  _results: DieResult[],
  dieOpts: DieConfig | undefined,
): NonNullable<DieConfig['coordinateOrigin']> {
  if (dieOpts?.coordinateOrigin) return dieOpts.coordinateOrigin;
  return { type: 'center' };
}

function resolveGridOriginOffset(
  gridPoints: Array<{ x: number; y: number }>,
  origin: NonNullable<DieConfig['coordinateOrigin']>,
  ga: { offsetX: number; offsetY: number },
): { offsetX: number; offsetY: number } {
  if (origin.type === 'custom' && origin.offset) {
    return { offsetX: origin.offset.x, offsetY: origin.offset.y };
  }
  if (origin.type !== 'center') {
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const p of gridPoints) {
      if (p.x < xMin) xMin = p.x;
      if (p.x > xMax) xMax = p.x;
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }
    return {
      offsetX: Math.round((xMax + xMin) / 2),
      offsetY: Math.round((yMax + yMin) / 2) };
  }
  return { offsetX: ga.offsetX, offsetY: ga.offsetY };
}

/**
 * Determine the physical offset (`colMidX`, `colMidY`) that places the wafer
 * centre at physical (0,0).  Die physical positions are computed as
 * `physX = col * pitchX - colMidX`, where `col = round(proberX) - offsetX`.
 *
 * - When `waferCenter` (a prober coordinate) is supplied, that die is anchored
 *   to physical (0,0): `colMidX = (round(center.x) - offsetX) * pitchX`.
 *   `anchored = true`.
 * - Otherwise the offset is the midpoint of the observed column/row extent, so
 *   the data is centred on the canvas.  This is correct only for full, roughly
 *   symmetric coverage; for partial data the data midpoint is not the wafer
 *   centre.  `anchored = false`.
 *
 * Extents are measured in the die-col frame (using `offsetX`/`offsetY`), so the
 * result is consistent with how die positions are computed downstream.
 */
/**
 * Whether a supplied wafer centre is too far from the probed dies to be one.
 *
 * With no diameter, the wafer is sized to reach the furthest die from the
 * centre, so a centre far outside the data draws a wafer many times the die
 * extent with the dies in one corner. A tester's WCR record can carry exactly
 * that: a placeholder centre, with its size fields left at zero.
 *
 * Judged per axis against the dies' own span: a centre more than one span
 * beyond the bounding box is implausible. Partial data keeps its centre: a
 * probed half or quadrant has the true centre at the box's edge or corner,
 * well inside that margin. Below MIN_DIES_FOR_FILL_CHECK dies an extent is not
 * a measurement (a small retest cluster can sit far from the true centre), so
 * the centre is trusted.
 */
function implausibleCenter(gridPoints: Array<{ x: number; y: number }>, center: { x: number; y: number }): boolean {
  if (gridPoints.length < MIN_DIES_FOR_FILL_CHECK) return false;
  const b = gridBounds(gridPoints);
  const outside = (c: number, lo: number, hi: number) => {
    const span = hi - lo + 1;
    return c < lo - span || c > hi + span;
  };
  return outside(Math.round(center.x), b.xMin, b.xMax) || outside(Math.round(center.y), b.yMin, b.yMax);
}

function gridBounds(gridPoints: Array<{ x: number; y: number }>) {
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const p of gridPoints) {
    const x = Math.round(p.x), y = Math.round(p.y);
    if (x < xMin) xMin = x; if (x > xMax) xMax = x;
    if (y < yMin) yMin = y; if (y > yMax) yMax = y;
  }
  return { xMin, xMax, yMin, yMax };
}

/** Opening phrase of the implausible-center advisory. */
const IMPLAUSIBLE_CENTER_MARKER = 'The supplied wafer centre';

function implausibleCenterMessage(gridPoints: Array<{ x: number; y: number }>, center: { x: number; y: number }): string {
  const b = gridBounds(gridPoints);
  return `${IMPLAUSIBLE_CENTER_MARKER} (${center.x}, ${center.y}) is far outside the tested dies ` +
    `(X ${b.xMin}…${b.xMax}, Y ${b.yMin}…${b.yMax}), so it was ignored and the centre was worked out from the dies. ` +
    `Used as given, it would draw a wafer many times the size of the dies, with all of them in one corner.`;
}

/** Developer-facing advice for the same advisory; the on-screen message keeps API terms out. */
const IMPLAUSIBLE_CENTER_HINT = 'If the supplied centre is correct, also supply waferConfig.diameter.';

function resolveCenterAnchor(
  gridPoints: Array<{ x: number; y: number }>,
  offsetX: number,
  offsetY: number,
  pitchX: number,
  pitchY: number,
  waferCenter: { x: number; y: number } | undefined,
): { colMidX: number; colMidY: number; anchored: boolean } {
  if (waferCenter) {
    return {
      colMidX: (Math.round(waferCenter.x) - offsetX) * pitchX,
      colMidY: (Math.round(waferCenter.y) - offsetY) * pitchY,
      anchored: true };
  }
  if (gridPoints.length === 0) {
    return { colMidX: 0, colMidY: 0, anchored: false };
  }
  let cMin = Infinity, cMax = -Infinity, rMin = Infinity, rMax = -Infinity;
  for (const p of gridPoints) {
    const col = Math.round(p.x) - offsetX;
    const row = Math.round(p.y) - offsetY;
    if (col < cMin) cMin = col; if (col > cMax) cMax = col;
    if (row < rMin) rMin = row; if (row > rMax) rMax = row;
  }
  return {
    colMidX: ((cMin + cMax) / 2) * pitchX,
    colMidY: ((rMin + rMax) / 2) * pitchY,
    anchored: false };
}

/**
 * Heuristic: does the data look like one-sided (partial) coverage rather than a
 * full wafer?
 *
 * For a full wafer — or a wafer sampled sparsely but across its whole face
 * (systematic skip-sampling or random sampling) — the data centroid coincides
 * with the centre of the bounding box: the mass is balanced. A contiguous
 * partial region (a half, a quadrant, a 60%-slice) pulls the centroid toward the
 * populated side, away from the bounding-box centre. We measure that pull on each
 * axis as |centroid − bbox-mid| / half-span and flag when it exceeds 0.11.
 *
 * Threshold rationale: contiguous half/quadrant/60% cases land at ≈0.12–0.14;
 * random sparse sampling stays ≲0.10 (centroid ≈ bbox centre by averaging). 0.11
 * separates them with a low (~2–3%) false-positive rate on random samples.
 *
 * Two cases this deliberately does NOT flag, because both still infer a correct
 * diameter/centre:
 *   - sparse-but-full-extent data (the point of the threshold), and
 *   - an edge ring / annulus, which is centroid-symmetric and reaches the true edge.
 * A small symmetric cluster far from the true centre is geometrically
 * indistinguishable from a tiny full wafer and is likewise not guessed at — the
 * documented remedy for all ambiguous cases is to supply waferConfig.center.
 */
function isLikelyPartialCoverage(
  gridPoints: Array<{ x: number; y: number }>,
  offsetX: number,
  offsetY: number,
): boolean {
  let cMin = Infinity, cMax = -Infinity, rMin = Infinity, rMax = -Infinity;
  let cSum = 0, rSum = 0;
  for (const p of gridPoints) {
    const col = Math.round(p.x) - offsetX;
    const row = Math.round(p.y) - offsetY;
    cSum += col; rSum += row;
    if (col < cMin) cMin = col; if (col > cMax) cMax = col;
    if (row < rMin) rMin = row; if (row > rMax) rMax = row;
  }
  const n = gridPoints.length;
  const centroidOffset = (sum: number, min: number, max: number): number => {
    const half = (max - min) / 2;
    if (half <= 0) return 0; // single column/row — no axis information
    return Math.abs(sum / n - (min + max) / 2) / half;
  };
  return centroidOffset(cSum, cMin, cMax) > 0.11 || centroidOffset(rSum, rMin, rMax) > 0.11;
}

function resolveAxisFlips(
  dieOpts: DieConfig | undefined,
  origin: NonNullable<DieConfig['coordinateOrigin']>,
): { flipX: boolean; flipY: boolean } {
  let flipX = dieOpts?.xAxisDirection === 'left';
  let flipY = dieOpts?.yAxisDirection === 'down';

  if (origin.type === 'UL' || origin.type === 'UR') flipY = true;
  if (origin.type === 'LR' || origin.type === 'UR') flipX = true;

  return { flipX, flipY };
}

// ── Lot-stack aggregation ─────────────────────────────────────────────────────

/** A test definition without its test and specification limits. */
function withoutLimits(def: TestDef): TestDef {
  const out = { ...def };
  delete out.limitLow; delete out.limitHigh; delete out.limitLowInclusive; delete out.limitHighInclusive;
  delete out.specLow; delete out.specHigh;
  return out;
}

function collapseLotStack(lotStack: NonNullable<WaferMapInput['lotStack']>, testDefs?: TestDef[]): DieResult[] {
  const { method, targetBin } = lotStack;
  // Lot-stack aggregation combines multiple wafers' values at "the same
  // physical die" — a concept that only makes sense by position. An
  // unpositioned die has no cross-wafer position identity to aggregate by,
  // so it's excluded from the stack entirely rather than aggregated
  // meaninglessly.
  const waferResults = lotStack.results.map(wafer => wafer.filter(hasPosition));

  // 1. Scalar numeric aggregations: mean, median, stddev, min, max, count.
  // Collect all unique testValues keys across all wafers, then run aggregateValues
  // once per key and merge results back so multi-test data isn't silently dropped.
  // Functional tests (testType 'F') are skipped — a mean/median/σ of a pass/fail
  // outcome is meaningless; this also keeps legacy 0/1-encoded functional values
  // out of value stacks. Keys with no matching def default to parametric.
  if (method === 'mean' || method === 'median' || method === 'stddev' || method === 'min' || method === 'max' || method === 'count') {
    const functionalKeys = new Set(
      (testDefs ?? []).filter(td => !isParametricTest(td)).map(td => td.testNumber),
    );
    const testKeys = new Set<number>();
    for (const wafer of waferResults) {
      for (const key of testsPresent(wafer, 'values')) if (!functionalKeys.has(key)) testKeys.add(key);
    }

    // No test values on any wafer — stack the positions alone; every die comes back with no value.
    if (testKeys.size === 0) {
      return aggregateValues(waferResults, method as CoreAggregationMethod) as DieResult[];
    }

    // Aggregate each test key independently and merge into a single testValues map per die.
    const keyList = [...testKeys];
    const perKey = keyList.map(k => aggregateValues(waferResults, method as CoreAggregationMethod, k));

    // Build a position → merged testValues map from the per-key results.
    const mergedMap = new Map<string, { template: ReturnType<typeof aggregateValues>[number]; testValues: Record<number, number> }>();
    for (let ki = 0; ki < keyList.length; ki++) {
      const testKey = keyList[ki]!;
      for (const die of perKey[ki]!) {
        const pos = getDieKey(die);
        if (!mergedMap.has(pos)) mergedMap.set(pos, { template: die, testValues: {} });
        const entry = mergedMap.get(pos)!;
        const v = die.testValues?.[0];  // aggregateValues stores result at key 0
        if (v !== undefined) entry.testValues[testKey] = v;
      }
    }

    return [...mergedMap.values()].map(({ template, testValues }) => ({
      ...template,
      testValues: hasAnyKey(testValues) ? testValues : undefined })) as DieResult[];
  }

  // 2. Bin occurrence aggregations: countBin, percent.
  // Reuses template-based logic (assumes consistent wafer layout).
  if (method === 'countBin' || method === 'percent') {
    if (targetBin === undefined) return [];
    const aggregated = aggregateBinCounts(waferResults, targetBin, 'hard') as DieResult[];

    if (method === 'countBin') return aggregated;

    const totalWafers = waferResults.length;
    return aggregated.map(dr => ({
      ...dr,
      testValues: { 0: totalWafers > 0 ? ((dr.testValues?.[0] ?? 0) / totalWafers) * 100 : 0 }
    }));
  }

  // 3. Mode aggregation: Categorical (most frequent hbin).
  // Remains local as core/aggregates focuses on testValue scalars.
  if (method === 'mode') {
    const grouped = new Map<string, DieResult[]>();
    for (const waferPoints of waferResults) {
      for (const pt of waferPoints) {
        const key = getDieKey(pt);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(pt);
      }
    }

    const result: DieResult[] = [];
    for (const [key, points] of grouped) {
      const parts = key.split(',');
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const bins = points.map(p => p.hbin).filter((b): b is number => b !== undefined);
      const m = modeOf(bins);
      if (m !== null) result.push({ x, y, hbin: m });
    }
    return result;
  }

  return [];
}

// ── Coverage & yield ──────────────────────────────────────────────────────────

export function computeCoverage(dies: Die[]): WaferMapResult['dataCoverage'] {
  const positioned = dies.filter(hasPosition);
  const totalDies = positioned.length;
  const edgeExcludedDies = positioned.filter(d => d.edgeExcluded).length;
  const filledDies = positioned.filter(
    // Bins first: the same answer, and most dies have one, so the key walk is skipped.
    d => d.hbin !== undefined || d.sbin !== undefined || dieHasTestData(d),
  ).length;
  return {
    filledDies,
    totalDies,
    edgeExcludedDies,
    unpositionedDies: dies.length - positioned.length,
    ratio: totalDies > 0 ? filledDies / totalDies : 0 };
}

export function computeYield(dies: Die[], passBins: number[], edgeDieYieldMode: 'exclude' | 'denominator-only' = 'exclude', binsAreData = true): YieldSummary {
  const passBinSet = new Set(passBins);
  const fullDies = dies.filter(d => !d.partial);
  const edgeCount = fullDies.filter(d => d.edgeExcluded && !d.filteredOut).length;
  const partialDies = dies.filter(d => d.partial).length;
  // A stack whose bins are not data (stackBinsAreData) has no yield, rather than
  // one read off the bin it stamps on every die.
  if (!binsAreData) {
    return { passDies: 0, failDies: 0, edgeExcludedDies: edgeCount, partialDies, totalDies: 0, yieldPercent: null, yieldPercentGross: null };
  }

  let passDies = 0;
  let failDies = 0;
  let hasBinData = false;

  for (const die of dies) {
    if (!isYieldEligibleDie(die)) continue;
    const bin = die.hbin ?? die.sbin;
    if (bin !== undefined) {
      hasBinData = true;
      if (passBinSet.has(bin)) passDies++;
      else failDies++;
    }
  }

  const totalDies = passDies + failDies;
  const yieldPercent = hasBinData && totalDies > 0 ? (passDies / totalDies) * 100 : null;

  let yieldPercentGross: number | null = null;
  if (edgeDieYieldMode === 'denominator-only') {
    const grossDenom = totalDies + edgeCount;
    yieldPercentGross = hasBinData && grossDenom > 0 ? (passDies / grossDenom) * 100 : null;
  }

  return {
    passDies,
    failDies,
    edgeExcludedDies: edgeCount,
    partialDies,
    totalDies,
    yieldPercent,
    yieldPercentGross };
}

// ── Reticle builder ───────────────────────────────────────────────────────────

function buildReticles(
  reticleOpts: ReticleConfig | undefined,
  wafer: Wafer,
  dies: PositionedDie[],
  diePitchX: number,
  diePitchY: number,
  // Grid-centering shift applied when building `dies` (see resolveGridOriginOffset):
  // die.x/die.y = col/row + offsetX/offsetY. anchorDie is specified in public
  // die.x/die.y coordinates, but generateReticleGrid places fields in the
  // internal col/row (physX/physY) space, so it must be converted here.
  offsetX = 0,
  offsetY = 0,
  // Physical placement of col/row (0,0) — i.e. physX/physY = col*pitchX - colMidX
  // (see resolveCenterAnchor). The die grid is not necessarily centred on the
  // wafer by a whole die pitch (partial/off-centre data), so this fractional
  // remainder must be passed through or field boundaries drift off die edges.
  colMidX = 0,
  colMidY = 0,
  // wafer.orientation (notch rotation) and the resolved data-pipeline axis flip
  // (xAxisDirection/yAxisDirection/coordinateOrigin) — both already baked into
  // `dies[].physX/physY` by applyOrientation/transformDies before this is called.
  // generateReticleGrid returns rectangles in the PRE-bake physical frame, so the
  // same bake must be replayed on each candidate here or the "does this field
  // contain a die" test below compares mismatched frames and silently drops or
  // keeps the wrong fields (see rotateAndFlip's doc comment).
  orientation = 0,
  flipX = false,
  flipY = false,
): Reticle[] {
  if (!reticleOpts) return [];
  const anchorDie = reticleOpts.anchorDie ?? { x: 0, y: 0 };
  const all = generateReticleGrid(wafer, {
    width:      reticleOpts.width,
    height:     reticleOpts.height,
    diePitchX,
    diePitchY,
    anchorDie:  { x: anchorDie.x - offsetX, y: anchorDie.y - offsetY },
    gridOrigin: { x: -colMidX, y: -colMidY } });
  // Only keep reticles that contain at least one die — fields that merely
  // overlap the wafer circle boundary but hold no dies should not be drawn.
  // `dies` here are already baked (applyOrientation → transformDies), while
  // generateReticleGrid emits pre-bake geometry, so replay the identical bake on
  // each candidate before testing containment — same composition, same order.
  const gridToBaked = affineCompose(
    affineMirror<'physical', 'baked'>(flipX, flipY, wafer.center.x, wafer.center.y),
    affineRotation<'grid', 'physical'>(orientation, wafer.center.x, wafer.center.y),
  );
  return all.filter(r => {
    const hw = r.width / 2, hh = r.height / 2;
    const corners = ([
      [r.x - hw, r.y - hh], [r.x + hw, r.y - hh],
      [r.x + hw, r.y + hh], [r.x - hw, r.y + hh],
    ] as const).map(([x, y]) => affinePoint(gridToBaked, x, y));
    const x0 = minOf(corners.map(c => c.x));
    const x1 = maxOf(corners.map(c => c.x));
    const y0 = minOf(corners.map(c => c.y));
    const y1 = maxOf(corners.map(c => c.y));
    return dies.some(d => d.physX >= x0 && d.physX < x1 && d.physY >= y0 && d.physY < y1);
  });
}

// ── Edge exclusion ────────────────────────────────────────────────────────────

function applyEdgeExclusion(dies: PositionedDie[], wafer: Wafer, exclusionMm: number): PositionedDie[] {
  // An exclusion exceeding the resolved radius (e.g. an under-inferred diameter)
  // must degrade to "every die is excluded" — without the clamp, squaring the
  // negative radius silently produces a smaller, wrong excluded band instead.
  const innerRadius = Math.max(0, wafer.radius - exclusionMm);
  const innerRadiusSq = innerRadius ** 2;
  return dies.map(die => {
    const dx = die.physX - wafer.center.x;
    const dy = die.physY - wafer.center.y;
    return dx * dx + dy * dy > innerRadiusSq ? { ...die, edgeExcluded: true } : die;
  });
}

/**
 * The ids of a wafer's unpositioned dies. An id is `unpositioned_<dieNumber>`, so it names the record and does not change with
 * the retest policy or with how many records were merged. When any record has no number, or two share one (a host's own
 * numbers can), every die falls back to its place in the list, which is unique.
 */
function unpositionedDieIds(results: readonly DieResult[]): string[] {
  const numbers = new Set<number>();
  for (const r of results) {
    if (r.dieNumber === undefined || numbers.has(r.dieNumber)) return results.map((_, i) => `unpositioned_${i}`);
    numbers.add(r.dieNumber);
  }
  return results.map(r => `unpositioned_${r.dieNumber}`);
}

// ── Retest deduplication ──────────────────────────────────────────────────────

/** Share of a wafer's unpositioned records one part ID may cover before part IDs
 *  stop being treated as identifiers there (a constant or default value). */
const PART_ID_DEFAULT_SHARE = 0.2;

/**
 * One result per die. Retests are recognised from the evidence the file gives:
 *
 * - the same position within the wafer, as always;
 * - for a die with no position, the same part ID — but only when part IDs look
 *   like identifiers: blank ones never match, and when one part ID covers more than
 *   `PART_ID_DEFAULT_SHARE` of the wafer's unpositioned records it is a default,
 *   and part IDs are not used on that wafer at all.
 *
 * Which record counts is `retestPolicy`'s choice, except that a record the tester
 * marked as superseding an earlier one (`DieResult.supersedes`) always wins; with
 * `'partId'`, an earlier record with the same part ID at another position is
 * removed too. Merging by part ID is an inference, so it is reported.
 */
/**
 * True when `applyRetestPolicy` would return its input unchanged: every die has a
 * position, no two share one (by `positionKey`, so the same identity the slots
 * use) and none supersedes another. One pass over number keys, so a file without
 * retests (most of them) skips the string-keyed slot maps — 0.14 s on a
 * 119k-die wafer. Any other case takes the full path.
 */
function noRetests(dies: readonly DieResult[]): boolean {
  const seen = new Set<number | string>();
  for (const d of dies) {
    if (d.supersedes !== undefined || !hasPosition(d)) return false;
    const key = positionKey(d);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

function applyRetestPolicy(
  allResults: DieResult[],
  policy: 'last' | 'first' | 'best' | 'worst',
  passBins: number[],
): { results: DieResult[]; warning: WaferWarning | undefined } {
  if (noRetests(allResults)) return { results: allResults.slice(), warning: undefined };
  const passBinSet = new Set(passBins);
  // 'best': pass beats fail; within same category, lower hbin wins.
  // 'worst': fail beats pass; within same category, higher hbin wins.
  function policyPrefers(existing: DieResult, candidate: DieResult): boolean {
    if (policy === 'last') return true;
    if (policy === 'first') return false;
    const eHbin = inputBin(existing.hbin);
    const cHbin = inputBin(candidate.hbin);
    if (eHbin === undefined || cHbin === undefined) return false;
    const ePass = passBinSet.has(eHbin);
    const cPass = passBinSet.has(cHbin);
    if (policy === 'best') {
      if (cPass !== ePass) return cPass;
      return cHbin < eHbin;
    }
    if (cPass !== ePass) return ePass;
    return cHbin > eHbin;
  }
  const replaces = (existing: DieResult, candidate: DieResult) =>
    candidate.supersedes !== undefined || policyPrefers(existing, candidate);

  const partIdOf = (d: DieResult): string | undefined => {
    const t = d.partId === undefined ? '' : String(d.partId).trim();
    return t === '' ? undefined : t;
  };

  // Unpositioned: part IDs count only when no single one is a default.
  const unpositioned = allResults.filter(r => !hasPosition(r));
  const idCounts = new Map<string, number>();
  for (const d of unpositioned) {
    const id = partIdOf(d);
    if (id !== undefined) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }
  const maxShare = unpositioned.length === 0 ? 0
    : Math.max(0, ...idCounts.values()) / unpositioned.length;
  const useUnpositionedIds = maxShare <= PART_ID_DEFAULT_SHARE;

  type Slot = { winner: DieResult; count: number };
  const slots = new Map<string, Slot>();
  const order: string[] = [];
  const holderOfPartId = new Map<string, string>();
  let mergedByPartId = 0;
  let separate = 0;

  for (const d of allResults) {
    const id = partIdOf(d);
    let key: string;
    if (hasPosition(d)) {
      key = `p:${getDieKey(d)}`;
    } else if (useUnpositionedIds && id !== undefined) {
      key = `i:${id}`;
    } else {
      key = `u:${separate++}`;
    }
    // A 'partId' supersede replaces the earlier record with that part ID, wherever it is.
    if (d.supersedes === 'partId' && id !== undefined) {
      const earlier = holderOfPartId.get(id);
      if (earlier !== undefined && earlier !== key && slots.has(earlier)) slots.delete(earlier);
    }
    const slot = slots.get(key);
    if (slot === undefined) {
      slots.set(key, { winner: d, count: 1 });
      order.push(key);
    } else {
      slot.count++;
      if (key.startsWith('i:')) mergedByPartId++;
      if (replaces(slot.winner, d)) slot.winner = d;
    }
    if (id !== undefined) holderOfPartId.set(id, key);
  }

  const results: DieResult[] = [];
  const positionedFirst = [...order.filter(k => k.startsWith('p:')), ...order.filter(k => !k.startsWith('p:'))];
  for (const key of positionedFirst) {
    const slot = slots.get(key);
    if (slot === undefined) continue;
    results.push(slot.count > 1 ? { ...slot.winner, retestCount: slot.count } : slot.winner);
  }

  const warning: WaferWarning | undefined = mergedByPartId > 0 ? {
    code: 'retests-by-part-id',
    severity: 'info',
    message: `${mergedByPartId} record${mergedByPartId === 1 ? '' : 's'} with no position shared a part ID `
      + `with an earlier record and ${mergedByPartId === 1 ? 'was' : 'were'} treated as a retest of it.`,
  } : undefined;
  return { results, warning };
}

// ── Test value helpers ────────────────────────────────────────────────────────

/** Read a test value from a die by test number. */
export function getDieTestValue(die: Die, testNumber: number): number | undefined {
  return testValue(die, testNumber);
}

/**
 * Single read-path for "did this die pass test `testNumber`".
 *
 * Primary source: `die.testPass[testNumber]` (the tester's recorded verdict).
 * Migration fallback — the ONLY place this rule exists: a functional test
 * (`testType: 'F'`) with no `testPass` entry but a `testValues` entry of
 * exactly 0 or 1 is legacy encoding (1 = pass, 0 = fail) from callers that
 * predate `testPass`. The fallback is never applied to parametric tests,
 * whose values are measurements.
 *
 * Returns `undefined` when no verdict is recorded — callers must treat that
 * as no-data, never as a fail.
 */
export function getTestPassStatus(
  die: Pick<Die, 'testValues' | 'testPass'>,
  testNumber: number,
  testDef?: TestDef,
): boolean | undefined {
  const recorded = recordedVerdict(die, testNumber);
  if (recorded !== undefined) return recorded;
  return testDef !== undefined && !isParametricTest(testDef)
    ? legacyFunctionalVerdict(testValue(die, testNumber))
    : undefined;
}

/** The migration fallback of {@link getTestPassStatus}, in its one place: a
 *  functional test's value of exactly 1 is a pass, 0 a fail, anything else none. */
function legacyFunctionalVerdict(value: number | undefined): boolean | undefined {
  return value === 0 || value === 1 ? value === 1 : undefined;
}

/**
 * @internal {@link getTestPassStatus} for many dies × tests: `read(die, out)`
 * writes each of `testDefs`' verdicts for `die` to `out` — `1` pass, `0` fail,
 * `-1` none — and returns `out`. The same rule, the same fallback: the recorded
 * verdicts come through a bulk column reader (looked up once per table, not once
 * per die and test), which is what a lot-wide chart walking every die needs.
 * `tests/testPassStatusReader.test.mjs` holds the two to the same answers.
 */
export function testPassStatusReader(testDefs: readonly TestDef[]): (die: Die, out: Int8Array) => Int8Array {
  const numbers = testDefs.map(d => d.testNumber);
  const readRecorded = recordedVerdictsReader(numbers);
  const functional = testDefs.map(d => !isParametricTest(d));
  return function readTestPassStatus(die, out) {
    readRecorded(die, out);
    for (let k = 0; k < out.length; k++) {
      if (out[k] !== VERDICT_NONE || !functional[k]) continue;
      const legacy = legacyFunctionalVerdict(testValue(die, numbers[k]));
      if (legacy !== undefined) out[k] = legacy ? VERDICT_PASS : VERDICT_FAIL;
    }
    return out;
  };
}

/**
 * True when the die carries any per-test data — a measured test value or a
 * recorded pass/fail verdict. The single source for "does this die have test
 * data", used by coverage, plot-mode inference, and the toolbar's value-mode
 * availability checks.
 */
export function dieHasTestData(die: Pick<Die, 'testValues' | 'testPass'>): boolean {
  return dieHasAnyTestData(die);
}

// ── Data attachment ───────────────────────────────────────────────────────────

/** A bin from the input: `NaN` is no bin — never a bin number, never a fail. */
function inputBin(bin: number | undefined): number | undefined {
  return bin === undefined || Number.isNaN(bin) ? undefined : bin;
}

function attachData<D extends Die>(die: D, pt: DieResult): D {
  const base: Partial<Die> = {};
  const hbin = inputBin(pt.hbin);
  const sbin = inputBin(pt.sbin);
  if (hbin           !== undefined) base.hbin        = hbin;
  if (sbin           !== undefined) base.sbin        = sbin;
  if (pt.retestCount !== undefined) base.retestCount = pt.retestCount;
  if (pt.siteNum     !== undefined) base.siteNum     = pt.siteNum;
  if (pt.partId      !== undefined) base.partId      = pt.partId;
  if (pt.dieNumber   !== undefined) base.dieNumber   = pt.dieNumber;
  if (pt.metadata    !== undefined) base.metadata    = pt.metadata;
  // Test values and verdicts stay in the record's table row: the die is linked
  // to the same row, and `finaliseDie` gives it read-only getters over it.
  const link = dieLink(pt)!;
  return linkDie({ ...die, ...base }, link.table, link.row);
}

/**
 * The mode a map opens in: test values when there are any, else the bins the data carries. Hard bins
 * when any die has one; soft bins when only soft bins were recorded, since a hard-bin map of soft-bin
 * data draws every die as no data.
 */
function autoPlotMode(results: DieResult[]): PlotMode {
  return results.some(dieHasTestData) ? 'value' : defaultBinMode([results]);
}

/**
 * The bin mode a map opens in when it has no test values: hard bins when any die has one, else soft bins
 * when any die has one, else hard bins. The one rule for `buildWaferMap`'s own mode and for the renderers
 * (single map and gallery), over one or several die lists.
 */
export function defaultBinMode(dieLists: ReadonlyArray<ReadonlyArray<{ hbin?: number | null; sbin?: number | null }>>): 'hardBin' | 'softBin' {
  const any = (pick: (d: { hbin?: number | null; sbin?: number | null }) => unknown) =>
    dieLists.some(dies => dies.some(d => pick(d) != null));
  return any(d => d.hbin) ? 'hardBin' : any(d => d.sbin) ? 'softBin' : 'hardBin';
}

/**
 * The bin field a bin chart, table or count reads: hard bins when any die has one, else soft bins. The one rule, from
 * {@link defaultBinMode}, so a lot recorded with soft bins only is charted by them everywhere, never as no data.
 */
export function binFieldOf(dieLists: ReadonlyArray<ReadonlyArray<{ hbin?: number | null; sbin?: number | null }>>): 'hbin' | 'sbin' {
  return defaultBinMode(dieLists) === 'softBin' ? 'sbin' : 'hbin';
}

// ── Main entry point ──────────────────────────────────────────────────────────

/**
 * Build a complete wafer map from any level of input.
 *
 * `x` and `y` in each result are **die grid positions** (prober step
 * coordinates — integers like −7, 0, 5), not millimetre values.  Supply
 * whatever geometry you have; the library infers the rest.
 *
 * @example Minimal — grid positions + values only (all geometry inferred):
 * ```ts
 * const result = buildWaferMap([
 *   { x:  0, y:  0, values: [0.95] },
 *   { x:  1, y:  0, values: [0.87] },
 *   { x:  0, y: -1, values: [0.91] },
 * ]);
 * renderWaferMap(document.getElementById('map'), result);
 * ```
 *
 * @example Multiple tests and bins supplied directly:
 * ```ts
 * const result = buildWaferMap({
 *   results: rows.map(r => ({
 *     x: +r.x, y: +r.y,
 *     values: [+r.testA, +r.testB, +r.testC],
 *     hbin: +r.hbin,
 *     sbin: +r.sbin,
 *   })),
 *   dieConfig: { width: 10, height: 10 },
 * });
 * ```
 *
 * @example Reticle overlay phased to die (2,1):
 * ```ts
 * const result = buildWaferMap({
 *   results,
 *   dieConfig: { width: 10, height: 10 },
 *   reticleConfig: { width: 4, height: 2, anchorDie: { x: 2, y: 1 } },
 * });
 * ```
 *
 * @example Aggregate bin failures across six wafers:
 * ```ts
 * const result = buildWaferMap({
 *   waferConfig: { diameter: 300 },
 *   dieConfig:   { width: 10, height: 10 },
 *   lotStack:    { results: [wafer1, wafer2, wafer3, wafer4, wafer5, wafer6],
 *               method: 'countBin', targetBin: 2 },
 * });
 * ```
 */
/**
 * Derive the structured, public `WaferMapResult.warnings` array from the
 * geometry advisories recorded during inference. Single source of truth for both build paths.
 *
 * Only genuinely questionable inference is flagged. Normalized-unit geometry
 * (raw prober steps with no physical dimensions) is the library's primary
 * supported input and is inferred confidently — it is NOT a warning. The
 * advisories are `'partial-coverage'` (data not spanning a full symmetric wafer,
 * so the inferred diameter/centre may be wrong), `'geometry-conflict'`,
 * `'non-standard-diameter'`, `'diameter-exceeds-die-extent'` and `'implausible-center'`. Detection lives
 * at the inference site, which records each advisory with its code; here each
 * gains its severity and the inference confidence.
 */
type GeometryAdvisory = { code: WaferWarning['code']; message: string };

function buildWarnings(advisories: GeometryAdvisory[], inference: WaferMapResult['inference']): WaferWarning[] {
  return advisories.map(({ code, message }) => {
    return {
      code,
      message,
      // 'partial-coverage' and 'geometry-conflict' mean die positions may actually
      // be wrong — a wrong-looking map, not a missing feature — so they are errors.
      //
      // 'non-standard-diameter' and 'diameter-exceeds-die-extent' are deliberately
      // a rung lower. Both report something questionable about a size the caller
      // either supplied or left to be inferred, not a detected contradiction in
      // the data, and a host that legitimately runs a non-standard substrate has
      // no field to "fix" — so red would be permanent and unearnable. (The
      // removed 'inferred-pitch' sat here for the same reason, and is why this
      // tier exists: supplying a diameter without a pitch is a documented,
      // supported input, and flagging it in red left tsmap's own diameter setting
      // showing an error nobody could clear.)
      severity: (code === 'non-standard-diameter' || code === 'diameter-exceeds-die-extent'
        || code === 'implausible-center'
        ? 'warning' : 'error') as WaferWarning['severity'],
      confidence: inference.wafer.confidence };
  });
}

/** Opening phrase of the geometry-conflict advisory (tests match on it). */
const GEOMETRY_CONFLICT_MARKER = 'do not fit inside the supplied';
/** Opening phrase of the non-standard-diameter advisory. */
const NONSTANDARD_DIAMETER_MARKER = 'Inferred wafer diameter';
const UNDERFILLED_WAFER_MARKER = 'The probed dies reach only';

/**
 * Minimum share of the asserted wafer radius the probed dies must reach before
 * the geometry is taken at face value.
 *
 * `geometry-conflict` asks whether the dies FIT the wafer. Nothing asked whether
 * they FILL it — so a diameter that is too large sailed through silently, and an
 * over-large wafer is not harmless: ring bands are equal-radius, so it crushes
 * every die into the inner rings. Measured on a 300 mm / 10 mm fixture whose
 * dies reach 141 mm, with the pitch also supplied:
 *
 * | asserted Ø | dies reach | rings 1/2/3/4 |
 * |---|---|---|
 * | 300 (correct) | 94% | 45/132/224/220 |
 * | 400 | 71% | 69/236/316/0  ← first empty ring |
 * | 600 | 47% | 177/444/0/0 |
 * | 3000 (a plausible typo for 300) | 9% | 621/0/0/0  ← every die in ring 1 |
 *
 * At 3000 mm every die lands in ring 1 and three of four rings are empty, with
 * no advisory at all before this check.
 *
 * 0.75 is calibrated against real maps rather than guessed. Every dataset in
 * this repo's own docs sits at 96-100% fill (the lowest is a CRLF/quoting stress
 * file at 96%), a full wafer with edge exclusion reaches ~94%, and a
 * reticle-complete map ~83% — all comfortably clear. The first ring empties at
 * ~71%, so 0.75 catches that case rather than sitting just below it.
 */
const MIN_WAFER_FILL_RATIO = 0.75;

/**
 * Fewest dies for the fill ratio to mean anything.
 *
 * The check reasons from the die extent back to the wafer size, and an extent
 * measured from a handful of points is not a measurement — two dies near the
 * centre of a large wafer are equally consistent with a correct diameter and a
 * wrong one. Tied to what the advisory is protecting: ring analysis needs
 * `ringCount` (4 by default) × `minimumSampleSize` (5) = 20 dies before it can
 * report anything at all, so below that there is no ring finding to distort.
 */
const MIN_DIES_FOR_FILL_CHECK = 20;

/**
 * Nominal wafer diameters in mm, used to sanity-check an *inferred* diameter.
 * Override per build with {@link WaferMapInputBase.standardDiameters}.
 *
 * This is what makes an inferred diameter checkable at all. When a die pitch is
 * supplied but no diameter, the wafer is sized from the die extent — right only
 * if the probed grid reaches the wafer edge, and silently wrong whenever the
 * outer dies were never probed. Silicon comes in standard sizes, so landing off
 * the ladder is evidence the assumption failed. (The library already leans on
 * SEMI M1 for notch chord lengths — see `standardNotchLength` in core/wafer.ts.)
 *
 * **The size of this list is a real trade-off, measured, not guessed.** Every
 * entry is one more value a wrong inference can hide behind; every omission
 * wrongly accuses someone actually running that size. Across 63 fixtures
 * (76.2–300 mm, square and rectangular die, 50–94% coverage):
 *
 * | table | caught | missed | false alarms |
 * |---|---|---|---|
 * | 100/150/200/300 | 31 | 8 | 3 |
 * | **100/125/150/200/300 (this default)** | 31 | 8 | 3 |
 * | + 76.2 | 28 | 11 | 0 |
 * | + 25.4/50.8/450 | 26 | 13 | 0 |
 *
 * A miss is silent, which is what every one of these cases did before this check
 * existed — so it costs nothing against the status quo. A false alarm is a new
 * harm: it tells someone whose diameter is correct that it is suspect, with no
 * way to clear it. Hosts running 3-inch or other legacy sizes should add them
 * via `standardDiameters` rather than live with that.
 *
 * 25.4/50.8 (1"/2") and 450 mm are excluded: none are in current production
 * flows, and including 50.8 demonstrably created a miss — a 76.2 mm wafer
 * mis-inferring to 50 mm went undetected.
 */
export const STANDARD_WAFER_DIAMETERS_MM: readonly number[] = [100, 125, 150, 200, 300];

/** Within 2% of a nominal size — loose enough for rounding, tight enough to separate 150 from 170. */
const STANDARD_DIAMETER_TOLERANCE = 0.02;

function nearestStandardDiameter(mm: number, table: readonly number[]): number {
  return table.reduce((best, s) => Math.abs(s - mm) < Math.abs(best - mm) ? s : best);
}

function isStandardDiameter(mm: number, table: readonly number[]): boolean {
  // An empty table disables the check — the documented way for a host with
  // genuinely non-standard substrates to opt out without suppressing every
  // other geometry advisory too.
  if (!table.length) return true;
  const nearest = nearestStandardDiameter(mm, table);
  return Math.abs(nearest - mm) / nearest <= STANDARD_DIAMETER_TOLERANCE;
}

/** Resolve the caller's table, ignoring entries that cannot be a diameter. */
function resolveStandardDiameters(supplied: number[] | undefined): readonly number[] {
  if (supplied === undefined) return STANDARD_WAFER_DIAMETERS_MM;
  return supplied.filter(d => Number.isFinite(d) && d > 0);
}

export function buildWaferMap(input: DieResult[] | WaferMapInput): WaferMapResult {
  const norm = normalizeInput(!Array.isArray(input) && input.layout ? expandLayout(input) : input);

  // Derived tests are computed on the RAW probe records — before lot stacking and
  // before retest resolution — so every derived value comes from one real
  // touchdown. Deriving after a stack would subtract one aggregate from another
  // and plot a number with no physical meaning; deriving after retest collapse
  // could mix a value from one touchdown with a verdict from another.
  const derivedWarnings: WaferWarning[] = [];

  // The value filter runs first of all: a derived test must not be computed from a
  // clamped reading, and lot stacks and retest resolution then inherit the filtered
  // values. Counts are summed over the wafers of a lot.
  let valueFilter: ValueFilterSummary | undefined;
  if (norm.valueFilter !== 'none' && norm.testDefs) {
    const mode = norm.valueFilter;
    const parts = (norm.lotStackOpts ? norm.lotStackOpts.results : [norm.results]).map(records => {
      const link = records.length > 0 ? dieLink(records[0]) : undefined;
      if (!link) return [];
      const filtered = applyValueFilter(link.table, norm.testDefs, mode);
      if (filtered.tests.length > 0) relink(records, filtered.table);
      return filtered.tests;
    });
    const tests = mergeValueFilterTests(parts);
    if (tests.length > 0) {
      valueFilter = { mode, tests };
      const w = valueFilterWarning(mode, tests, norm.testDefs);
      if (w) derivedWarnings.push(w);
    }
  }

  if (norm.derivedTests) {
    const passBinSet = new Set(norm.passBins);
    // Each wafer's table gains a column per derived test; its records are
    // pointed at the extended table.
    const derive = (records: DieResult[]) => {
      const link = records.length > 0 ? dieLink(records[0]) : undefined;
      const applied = applyDerivedTests(records, link?.table ?? tableFromRows([]), norm.testDefs, norm.derivedTests, passBinSet);
      if (link) relink(records, applied.table);
      return applied;
    };
    const wafers = norm.lotStackOpts ? norm.lotStackOpts.results : [norm.results];
    const perWafer = wafers.map(derive);
    // Every wafer compiles the same specs against the same defs, so the defs and
    // warnings are identical per wafer: report them once.
    norm.testDefs = perWafer[0]?.testDefs ?? norm.testDefs;
    derivedWarnings.push(...(perWafer[0]?.warnings ?? []));
  }

  // A stack of spreads or tallies is not a measurement, so the tests' limits do not
  // apply to it: no limit fail, limit yield or capability, and no out-of-spec colouring.
  if (norm.lotStackOpts && !stackHoldsMeasurements(norm.lotStackOpts.method)) {
    norm.testDefs = norm.testDefs?.map(withoutLimits);
  }

  // A lot stack collapses to one wafer of new records, linked to their own table.
  const rawResults = norm.lotStackOpts ? linkRows(collapseLotStack(norm.lotStackOpts, norm.testDefs), false).records : norm.results;

  // Fail fast on string coordinates — common mistake when piping CSV without numeric casting
  for (let i = 0; i < Math.min(5, rawResults.length); i++) {
    const r = rawResults[i];
    if (typeof r.x === 'string' || typeof r.y === 'string') {
      throw new TypeError(
        `buildWaferMap: x and y must be numbers, received strings. ` +
        `Did you forget to cast CSV values? e.g. { x: +row.x, y: +row.y }`
      );
    }
  }

  // A die is either fully positioned (both x and y) or fully unpositioned
  // (neither) — see hasPosition(). A caller that supplies only one of the
  // two almost certainly has a bug (a null x with a real y, say), and
  // silently treating it as "unpositioned" would hide that; fail fast
  // instead. Checked over every result, not just a sample, since this is
  // cheap and a partial-half-state bug could easily hide past the first few
  // rows of a real file.
  for (const r of rawResults) {
    if ((r.x == null) !== (r.y == null)) {
      throw new TypeError(
        `buildWaferMap: die has only one of x/y set (x=${String(r.x)}, y=${String(r.y)}). ` +
        `A die must be either fully positioned (both x and y) or fully unpositioned ` +
        `(neither) — omit both to mark a die as having no reported position.`
      );
    }
  }

  const { results, warning: retestWarning } = applyRetestPolicy(rawResults, norm.retestPolicy, norm.passBins);

  const inference: WaferMapResult['inference'] = {
    wafer:    { confidence: 1.0, method: 'provided' },
    diePitch: { confidence: 1.0, units: 'mm' as 'mm' | 'normalized' },
    grid:     { confidence: 1.0 } };
  // Geometry advisories, each recorded with its code where it is detected.
  const advisories: GeometryAdvisory[] = [];

  // ── Explicit dies path ─────────────────────────────────────────────────────

  if (norm.explicitDies) {
    // A pre-built die whose coordinates STDF cannot store has lost its position
    // (checkInputValues) — it is carried with the unpositioned dies, never cast
    // as positioned.
    let dies = norm.explicitDies.filter(hasPosition);
    const unplacedDies = norm.explicitDies.filter(d => !hasPosition(d));

    // Pre-built dies always carry their own position (they're a caller-supplied
    // layout) — only `results` (the data to attach) can include unpositioned
    // entries. Those never match anything by getDieKey (an unpositioned die
    // keys by id, which no pre-built die shares), so they're carried through
    // separately below rather than silently dropped.
    const positionedResults = results.filter(hasPosition);
    const unpositionedResults = results.filter(r => !hasPosition(r));

    if (positionedResults.length > 0) {
      const lookup = new Map(positionedResults.map(d => [getDieKey(d), d]));
      dies = dies.map(die => {
        const pt = lookup.get(getDieKey(die));
        return pt ? attachData(die, pt) : die;
      });
    }

    const diameter = norm.waferOpts?.diameter ?? 300;
    const wafer    = createWafer({
      diameter,
      notch:       norm.waferOpts?.notch,
      orientation: norm.waferOpts?.orientation ?? 0,
      metadata:    norm.waferOpts?.metadata,
      reticle:     norm.reticleOpts });

    // Pre-built dies carry the caller's own physX/physY, but waferConfig.orientation
    // is still honored — applyOrientation rotates them to match, the same as the
    // main (results-based) path. Without this, the wafer notch and any overlay that
    // rotates with wafer.orientation (reticle fields, quadrant boundaries) would
    // rotate while the dies themselves stayed put.
    // explicitDies is a caller-supplied pre-built layout, always positioned
    // by convention (not part of the coordinate-less data path).
    if (wafer.orientation !== 0) dies = applyOrientation(dies as PositionedDie[], wafer);
    // The build copies no die after this: finalise them before the result holds them.
    dies = dies.map(finaliseDie);

    // Fields are drawn in the dies' own physical units, so the die pitch is the dies' width and height — not 1.
    const reticles    = buildReticles(norm.reticleOpts, wafer, dies as PositionedDie[], dies[0]?.width ?? 1, dies[0]?.height ?? 1, 0, 0, 0, 0, wafer.orientation);


    const unpositionedIds = unpositionedDieIds(unpositionedResults);
    const unpositionedDies: Die[] = unpositionedResults.map((pt, i) =>
      finaliseDie(attachData({ id: unpositionedIds[i]!, width: dies[0]?.width ?? 1, height: dies[0]?.height ?? 1 }, pt)),
    );
    const allDies = [...dies, ...unplacedDies, ...unpositionedDies];

    return {
      wafer, dies: allDies, dataAxisFlip: { x: false, y: false }, reticleConfig: norm.reticleOpts, units: 'mm', inference,
      warnings: [...(norm.removedFieldWarning ? [norm.removedFieldWarning] : []), ...norm.inputValueWarnings, ...(retestWarning ? [retestWarning] : []), ...buildWarnings(advisories, inference), ...derivedWarnings, ...(norm.ringCountWarning ? [norm.ringCountWarning] : [])],
      plotMode: autoPlotMode(results),
      metadata: wafer.metadata ?? null,
      isLotStack: false,
      dataCoverage: computeCoverage(allDies),
      passBins: norm.passBins,
      ...(valueFilter ? { valueFilter } : {}),
      ringCount: norm.ringCount,
      yield: computeYield(allDies, norm.passBins, norm.edgeDieYieldMode),
      reticles,
      hbinDefs: norm.hbinDefs,
      sbinDefs: norm.sbinDefs,
      testDefs: norm.testDefs,
      metadataFields: norm.metadataFields };
  }

  // ── Grid-position path ─────────────────────────────────────────────────────

  // Geometry inference (pitch, origin, grid, wafer diameter, orientation,
  // edge-exclusion, reticle assignment) runs only on positioned dies —
  // unpositioned ones have no coordinates to infer from and are folded back
  // in at the very end, after `dies`/`reticles` are built from
  // the positioned subset only.
  const positionedResults = results.filter(hasPosition);
  const unpositionedResults = results.filter(r => !hasPosition(r));

  const gridPoints = positionedResults.map(d => ({ x: d.x, y: d.y }));

  const pitchResult = resolveGridPitch(gridPoints, norm.dieOpts, norm.waferOpts?.diameter);
  inference.diePitch = { confidence: pitchResult.confidence, units: pitchResult.units as 'mm' | 'normalized' };
  const { pitchX, pitchY } = pitchResult;
  const units = pitchResult.units as 'mm' | 'normalized';

  const origin      = detectOrigin(positionedResults, norm.dieOpts);
  const ga          = assignGridIndices(gridPoints);
  inference.grid    = { confidence: ga.confidence };
  const { offsetX, offsetY } = resolveGridOriginOffset(gridPoints, origin, ga);

  const { flipX, flipY } = resolveAxisFlips(norm.dieOpts, origin);

  // A supplied centre far outside the probed dies, with no diameter to bound
  // the wafer, is ignored and reported (see implausibleCenter).
  const centerRejected = norm.waferOpts?.diameter === undefined
    && norm.waferOpts?.center !== undefined
    && implausibleCenter(gridPoints, norm.waferOpts.center);
  const center = centerRejected ? undefined : norm.waferOpts?.center;
  if (centerRejected) {
    const message = implausibleCenterMessage(gridPoints, norm.waferOpts!.center!);
    console.warn(`[wafermap] ${message} ${IMPLAUSIBLE_CENTER_HINT}`);
    advisories.push({ code: 'implausible-center', message });
  }

  // Physical offset placing the wafer centre at (0,0).  When waferConfig.center
  // is given that prober coordinate is anchored to (0,0); otherwise the observed
  // data extent is centred (correct only for full, symmetric coverage).
  const { colMidX, colMidY, anchored } = resolveCenterAnchor(
    gridPoints, offsetX, offsetY, pitchX, pitchY, center,
  );

  let waferDiameter = norm.waferOpts?.diameter;

  // Physical positions in the same frame as die placement (relative to the
  // resolved wafer centre), so an anchored centre yields a circle that encloses
  // the data about the true centre — not the data midpoint.
  const physPoints = gridPoints.map(p => ({
    x: (Math.round(p.x) - offsetX) * pitchX - colMidX,
    y: (Math.round(p.y) - offsetY) * pitchY - colMidY }));

  /**
   * Distance from the wafer centre to the furthest corner of the furthest die.
   *
   * Every die here came from `results`, i.e. a real tested prober position — and a
   * prober can only step to sites that sit entirely on the wafer, so a probed die
   * is never edge-straddling. The wafer must therefore be at least this big; the
   * die extent is ground truth and the inferred diameter is the guess.
   */
  const requiredRadius = maxOf(physPoints.map(({ x: px, y: py }) =>
    Math.hypot(Math.abs(px) + pitchX / 2, Math.abs(py) + pitchY / 2)));

  if (waferDiameter === undefined) {
    if (gridPoints.length > 0) {
      if (units === 'mm') {
        // pitchX/pitchY are real mm — physPoints are true physical positions.
        const wi = inferWaferFromXY(physPoints, { minRadius: requiredRadius });
        waferDiameter = wi.diameter;
        inference.wafer = { confidence: wi.confidence, method: wi.method };
        // Only checkable when the scale is real mm — see STANDARD_WAFER_DIAMETERS_MM.
        const stdTable = resolveStandardDiameters(norm.standardDiameters);
        if (!isStandardDiameter(waferDiameter, stdTable)) {
          const nearest = nearestStandardDiameter(waferDiameter, stdTable);
          advisories.push({ code: 'non-standard-diameter', message:
            `${NONSTANDARD_DIAMETER_MARKER} ${waferDiameter.toFixed(1)} mm is not a standard wafer size ` +
            `(nearest is ${nearest} mm). The diameter was derived from the die extent, which assumes the probed ` +
            `grid reaches the wafer edge — a non-standard result usually means it does not, because the outer ` +
            `dies were never probed. Every die is then placed against a wafer that is too small, which moves dies ` +
            `between rings and changes ring and edge findings. Supply waferConfig.diameter.`,
          });
        }
      } else {
        // pitchX/pitchY are normalized (no physical info). inferWaferFromXY would
        // receive coordinates in normalized units and produce a meaningless diameter.
        // Instead derive the diameter directly from the grid step extents: the
        // furthest corner distance for each data die is the radius the circle must
        // reach to fully enclose that die. Using corners (not centres) handles
        // asymmetric grids where one side extends further from (0,0) than the other.
        // Uses the true maximum, not a percentile: every die is a real probed site
        // and must fit inside the circle, so there are no outliers to trim here.
        waferDiameter = requiredRadius * 2;
        inference.wafer = { confidence: pitchResult.confidence * 0.8, method: 'extent' };
      }
    } else {
      waferDiameter = units === 'mm' ? 300 : 30;
      inference.wafer = { confidence: 0, method: 'default' };
    }
  }

  // Partial-data guard: when the wafer centre was not anchored (no
  // waferConfig.center) and the data does not look like full symmetric
  // coverage, the inferred centre/diameter may be wrong and dies may be
  // mis-positioned relative to the true boundary. Surface this so callers are
  // not silently misled (see WaferWarning's 'partial-coverage').
  if (!anchored && gridPoints.length > 0 && isLikelyPartialCoverage(gridPoints, offsetX, offsetY)) {
    inference.wafer.method = 'inferred-partial';
    advisories.push({ code: 'partial-coverage', message:
      'Wafer geometry was inferred from die positions alone. The data does not span a full symmetric wafer, so the inferred diameter and centre may be wrong and dies may be mis-positioned relative to the true wafer boundary. Supply waferConfig.diameter and waferConfig.center (the prober coordinate of the wafer centre) to position partial data correctly.',
    });
  }

  // Does the data FILL the asserted wafer? The mirror of the fit check below.
  //
  // Only meaningful when the diameter was supplied: an inferred one is sized TO
  // the die extent, so the ratio is ~1 by construction and this can never fire.
  // A supplied diameter with an inferred pitch cannot fire either — the pitch
  // scales to fit, which is why a wrong diameter is harmless in that case.
  //
  // A genuinely partial map is indistinguishable from an over-large diameter
  // here, and `isLikelyPartialCoverage` above will not separate them either: it
  // keys on an off-centre centroid, and a centred small disc is (per its own
  // note) geometrically identical to a tiny full wafer. That is fine — in BOTH
  // cases the ring bands are being drawn against mostly-empty wafer, and the
  // reader needs to know. The message names both possibilities rather than
  // guessing between them.
  //
  // Skipped when the caller anchored the centre (`waferConfig.center`). That is
  // the documented way to position deliberately partial data — it is the remedy
  // `partial-coverage` itself recommends — so a caller who supplied it has
  // already told us the map covers part of the wafer. Reporting low fill back to
  // them would be flagging the fix.
  if (norm.waferOpts?.diameter !== undefined
      && center === undefined
      && requiredRadius > 0
      && gridPoints.length >= MIN_DIES_FOR_FILL_CHECK) {
    const fill = requiredRadius / (waferDiameter / 2);
    if (fill < MIN_WAFER_FILL_RATIO) {
      advisories.push({ code: 'diameter-exceeds-die-extent', message:
        `${UNDERFILLED_WAFER_MARKER} ${(fill * 100).toFixed(0)}% of the ${waferDiameter} mm wafer's radius. ` +
        `Either the diameter is larger than the real one, or this is a partial map covering only part of the ` +
        `wafer. Ring bands are equal-radius, so the outer rings are mostly or entirely empty and ring, quadrant ` +
        `and edge findings describe the assumed wafer rather than the probed area. Check waferConfig.diameter, ` +
        `or drop it and let the diameter be inferred from the die extent.`,
      });
    }
  }

  // Geometry advisories for caller-supplied `waferConfig.diameter`.
  //
  // A "these dies don't fit" claim is only meaningful when the die pitch was ALSO
  // supplied. Pitch is a free scaling parameter: for any set of grid positions and
  // any diameter there is always a pitch small enough to fit them, so with an
  // inferred pitch "doesn't fit" says nothing about the data. `resolveGridPitch`
  // already clamps an inferred pitch so it's guaranteed to fit the given diameter
  // (see its containment clamp), so this check would never have anything to
  // report for that path anyway — it's restricted to the case below where the
  // caller supplied both diameter and pitch, which is the only case where "doesn't
  // fit" is a genuine, checkable contradiction rather than something the inference
  // itself would have prevented.
  if (norm.waferOpts?.diameter !== undefined) {
    const pitchWasSupplied = norm.dieOpts?.width !== undefined && norm.dieOpts?.height !== undefined;

    if (pitchWasSupplied && requiredRadius > waferDiameter / 2 + 1e-9) {
      // Both quantities were asserted by the caller, so this is a genuine
      // contradiction between two independent facts — and by the prober invariant
      // the die positions are the trustworthy one. We do NOT silently resize.
      const outside = physPoints.filter(({ x: px, y: py }) =>
        Math.hypot(Math.abs(px) + pitchX / 2, Math.abs(py) + pitchY / 2) > waferDiameter / 2 + 1e-9).length;
      advisories.push({ code: 'geometry-conflict', message:
        `${outside} of ${physPoints.length} probed die positions ${GEOMETRY_CONFLICT_MARKER} ${waferDiameter} mm wafer ` +
        `at the supplied die pitch of ${pitchX} × ${pitchY} mm. A die with test results is a real prober position and is ` +
        `always fully on the wafer, so one of the two supplied values must be wrong: containing these dies at this pitch ` +
        `would need a diameter of at least ${(requiredRadius * 2).toFixed(1)} mm. Check waferConfig.diameter and ` +
        `dieConfig.width/height against the real device.`,
      });
    } else if (!pitchWasSupplied) {
      // Containment is guaranteed (resolveGridPitch clamps to fit the diameter),
      // but the assumed aspect ratio may still not match the true die shape when
      // edge dies are absent from the data (a reticle-complete map, or partial
      // dies filtered out upstream) — only worth flagging that as an
      // unverifiable assumption made on the caller's behalf.
      // No advisory here, deliberately. An inferred die pitch is not evidence of
      // anything: the pitch is derived as diameter ÷ grid span, which places the
      // outermost die at ~95% of the radius by construction, so the result always
      // looks self-consistent and there is nothing to check it against. Warning
      // unconditionally meant firing on every correct inference too — at full
      // coverage the derived pitch is within ~1% — which is noise, and noise in
      // the one channel that also carries real geometry errors.
      //
      // The checkable half of the same risk is covered instead by the
      // non-standard-diameter advisory above: when the caller supplies a pitch
      // and the DIAMETER is inferred, the standard wafer-size ladder gives a real
      // signal. When the diameter is supplied and the pitch inferred, it does not,
      // and the honest answer is to say nothing rather than say it every time.
    }
  }

  const wafer = createWafer({
    diameter:    waferDiameter,
    units,
    notch:       norm.waferOpts?.notch,
    orientation: norm.waferOpts?.orientation ?? 0,
    metadata:    norm.waferOpts?.metadata,
    reticle:     norm.reticleOpts });

  // Build dies directly from data positions — never generate positions without data.
  //
  // `partial` is always false here. Each of these dies came from `results`, i.e. a
  // real tested prober position, and a prober only steps to sites that lie entirely
  // on the wafer — a prober map never contains edge-straddling dies. Deriving the
  // flag by testing die corners against the wafer circle inverted that: it treated
  // the (often inferred) geometry as truth and the measured data as suspect, so an
  // undersized circle invented partial dies that cannot physically exist, greyed
  // them out, and silently dropped them from yield. When the geometry genuinely
  // cannot contain the data we now say so via the geometry-conflict advisory above instead.
  //
  // `partial` remains meaningful for a synthesized die grid clipped to a wafer —
  // see `clipDiesToWafer`, which is where straddling dies legitimately arise.
  let dies: PositionedDie[] = positionedResults.map(pt => {
    const col = Math.round(pt.x) - offsetX;
    const row = Math.round(pt.y) - offsetY;
    const base: PositionedDie = {
      id: `${col}_${row}`,
      x: col, y: row,
      physX: col * pitchX - colMidX,
      physY: row * pitchY - colMidY,
      width: pitchX, height: pitchY,
      insideWafer: true,
      partial: false };
    return attachData(base, pt);
  });

  // Shift x/y from centred grid indices to original input coordinates.
  // die.physX/physY remain unchanged — only the public identity fields move.
  if (offsetX !== 0 || offsetY !== 0) {
    dies = dies.map(die => ({
      ...die,
      x:  die.x + offsetX,
      y:  die.y + offsetY,
      id: `${die.x + offsetX}_${die.y + offsetY}` }));
  }

  dies = applyOrientation(dies, wafer);

  if (flipX || flipY) {
    dies = transformDies(dies, { flipX, flipY }, wafer.center);
  }

  const extraWarnings: WaferWarning[] = [];
  if (norm.waferOpts?.edgeExclusion && norm.waferOpts.edgeExclusion > 0) {
    dies = applyEdgeExclusion(dies, wafer, norm.waferOpts.edgeExclusion);
    if (norm.waferOpts.edgeExclusion > wafer.radius) {
      extraWarnings.push({
        code: 'edge-exclusion-exceeds-radius',
        message: `edgeExclusion (${norm.waferOpts.edgeExclusion}mm) exceeds the resolved wafer radius (${wafer.radius}mm) — the entire wafer is excluded.`,
        severity: 'warning' });
    }
  }

  // The build copies no die after this: finalise them before the result holds them.
  dies = dies.map(finaliseDie);

  const reticles    = buildReticles(norm.reticleOpts, wafer, dies, pitchX, pitchY, offsetX, offsetY, colMidX, colMidY, wafer.orientation, flipX, flipY);

  // Unpositioned dies never went through grid/geometry inference above (no
  // coordinates to infer from) — folded in only now, so `reticles`
  // reflect positioned dies only, while the returned
  // `dies` and every stat computed below sees the full population.
  const unpositionedIds = unpositionedDieIds(unpositionedResults);
  const unpositionedDies: Die[] = unpositionedResults.map((pt, i) =>
    finaliseDie(attachData({ id: unpositionedIds[i]!, width: pitchX, height: pitchY }, pt)),
  );
  const allDies = [...dies, ...unpositionedDies];

  return {
    wafer, dies: allDies, dataAxisFlip: { x: flipX, y: flipY }, reticleConfig: norm.reticleOpts, units, inference,
    warnings: [...(norm.removedFieldWarning ? [norm.removedFieldWarning] : []), ...norm.inputValueWarnings, ...(retestWarning ? [retestWarning] : []), ...buildWarnings(advisories, inference), ...extraWarnings, ...derivedWarnings, ...(norm.ringCountWarning ? [norm.ringCountWarning] : [])],
    plotMode: autoPlotMode(results),
    metadata: wafer.metadata ?? null,
    isLotStack: norm.lotStackOpts !== undefined,
    dataCoverage: computeCoverage(allDies),
    passBins: norm.passBins,
    ...(valueFilter ? { valueFilter } : {}),
    ringCount: norm.ringCount,
    yield: computeYield(allDies, norm.passBins, norm.edgeDieYieldMode,
      stackBinsAreData(norm.lotStackOpts !== undefined, norm.lotStackOpts?.method)),
    reticles,
    hbinDefs: norm.hbinDefs,
    sbinDefs: norm.sbinDefs,
    testDefs: norm.testDefs,
    metadataFields: norm.metadataFields,
    aggrMethod: norm.lotStackOpts?.method,
    lotSize: norm.lotStackOpts?.results.length };
}
