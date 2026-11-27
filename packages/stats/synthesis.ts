// The results synthesis: a few sentences naming what is worth looking at, each built
// from the findings the panels already show. Pure — it reads a computed summary and
// recomputes nothing, so a figure in a sentence is the figure in the finding it names.
//
// Ranking is by the share of the lot an item affects, not by p-value or severity: severity
// saturates on a large lot and p-values track sample size, while "how much of the lot is
// this" does neither. A loss affects the dies it cost; a signal that costs no dies (a test
// shifted in a region, a drift across the wafers, a spread too wide for its limits) affects
// its dies weighted by how far it moved them, so a characterisation lot with no limits and no
// fails still has items, ranked on the same axis as yield loss. The p/effect gates still
// decide whether a finding is real; the share decides where it appears. Findings that stand
// on the same dies are one item, so a quadrant, a sector and an edge arc over the same corner
// read as one thing, not three.

import { listInWords, maxOf, minOf } from '../core/utils.js';
import { isPassBin, passBinsLabel } from '../core/passBins.js';
import { DRIFT_MIN_WAFERS } from './lotDrift.js';
import { isOneBinCluster } from './filterFindings.js';
import { plainBinTerms } from '../renderer/fmt.js';
import { isProportionFinding } from './findingText.js';
import { PATTERN_LABELS } from './patternClassification.js';
import { benjaminiHochberg, normalUpperTail } from './math.js';
import { formatP } from './groupCompare.js';
import { adjustedFits, comparableGrouping, mergePartitions, overlapping, type Partition } from './groupEffects.js';
import { ringPlotValue } from './dieRegions.js';
import { parseRegionKey } from './regions.js';
import { attributeLabel, buildFacetTable, facetValueOf, type FacetCuration } from './facets.js';
import type { StatsComparisonFamily, LotStatsSummary, StatsFinding, StatsSeverity, StatsSummary } from './types.js';
import type { PlotBuiltin, PlotField, PlotSpec } from './plotSpec.js';

/**
 * What an item shows when it is chosen: a finding (its dies, as the findings list shows them), or a test
 * (its values, with the dies it fails). Every item and every Watch line has one, so a surface can make
 * every row act the same way rather than linking only the items that happen to rest on a finding.
 */
export type SynthesisTarget =
  | { kind: 'finding'; id: string }
  | { kind: 'test'; testNumber: number }
  /** The wafers' groups on a field (Group by's key): an item about yield, which has no finding or test to show on the map. */
  | { kind: 'group'; field: string; /** Every field that gives the same groups, `field` first. */ fields: string[];
      /** The wafers of the group the item is about (lot `waferIndex`), which the map outlines. */ waferIndices?: number[] }
  /** A finding on one wafer of a lot, which the lot has no finding for: shown by opening that wafer. */
  | { kind: 'wafer'; waferIndex: number; findingId: string };

/** One part of an item that can be shown on its own: a fail bin in its region, the pattern, a test on the same dies. */
export interface SynthesisChip {
  label: string;
  target: SynthesisTarget;
  /** Set for a bin, so a surface can draw the bin's legend colour beside it. */
  bin?: { kind: 'hardBin' | 'softBin'; bin: number };
  /** Set for a test whose values shift on the item's dies: the chip shows that region on the test's map. */
  shift?: true;
  /**
   * Set for a test that differs between groups of wafers: the wafers of the group it differs on (lot `waferIndex`), which
   * the map outlines while it shows the test.
   */
  waferIndices?: number[];
}

/** How much of the lot an item costs, in three steps. Drawn as a meter, never as colour alone. */
export type ImpactTier = 'high' | 'medium' | 'low';

/**
 * How clear and how large a finding is, in three steps: its severity as the reader sees it (unusual is high, notable
 * medium, info low). An item's is the strongest of its evidence.
 */
export type StrengthLevel = 'high' | 'medium' | 'low';

/** A finding's severity as a strength level. */
export const strengthOf = (s: StatsSeverity): StrengthLevel => (s === 'unusual' ? 'high' : s === 'notable' ? 'medium' : 'low');
const STRENGTH_RANK: Record<StrengthLevel, number> = { high: 0, medium: 1, low: 2 };

/**
 * Where an item sits in the Summary panel, Insights and the report: what it is about, as a reader asks it. Set by
 * {@link synthesisCategoryOf}, the one table that sorts items; the order and titles are `SYNTHESIS_CATEGORIES`.
 */
export type SynthesisCategory = 'groups' | 'tests' | 'patterns' | 'sites' | 'wafers';

export interface SynthesisItem {
  /** What the item is about: a group of wafers, a test against its limits, a place on the wafer, a test site, a wafer. */
  category: SynthesisCategory;
  /**
   * `loss`: the item costs dies (a region's shortfall, a fail bin, an outlier wafer, a failing test). `signal`: it costs
   * none of its own but moves the values (a test shifted in a region, a drift across the wafers, a spread too wide for
   * its limits, dies out of limits yet binned as passing). Both are ranked by `affected`.
   */
  kind: 'loss' | 'signal';
  /**
   * From the share of the lot the item affects, the same quantity the items are ranked by: for an item that costs dies, 1.5%
   * of the dies is medium and 4% high (or 15% and 40% of the dies that fail); for one that moves values (a shift, a test's
   * trend, a test that differs between groups of wafers), 10% and 25% of the dies it moves, weighted by the shift's size.
   */
  impact: ImpactTier;
  /** `affected` as a fraction (0–1) of the analysed dies; set once the items are ranked. */
  shareOfDies: number;
  /** Estimated dies lost to this item (pass-rate shortfall × dies in the region). 0 for a signal. */
  diesLost: number;
  /**
   * The dies the item affects, the quantity it is ranked by: a loss, the dies it cost; a shift, the dies it moved
   * weighted by how far (in full from two standard deviations); a spread too wide for its limits, the dies it is
   * expected to put outside them.
   */
  affected: number;
  /** The item's size as its compact row shows it: `2.4%` of the dies for a loss, `1.3σ` for a shift, `Ppk 0.62`. */
  measure: string;
  severity: StatsSeverity;
  /** The item as a sentence. Plain text: what the item shows is `target`, and its parts are `chips`. */
  text: string;
  /**
   * The item in one short sentence, for a card that has a chart to say the rest: its own figure (a region's shortfall
   * and the dies it cost, a test's failures, a shift's size), without the bins, regions and tests `text` goes on to
   * name. Plain text.
   */
  reason: string;
  /** The item in a few words, for the compact list: `Ring 2: hard bin 4 (Short), 62 dies`. */
  brief: string;
  /** What `target` is, as a reader names it: `Ring 4 (edge)`, `W06`, `IP3_DBM`. */
  subject: string;
  /** What choosing the item shows: the finding whose dies it counts, or the test it is about. */
  target: SynthesisTarget;
  /** Its parts that can be shown alone, in the order the sentence names them. Empty for a single-part item. */
  chips: SynthesisChip[];
  /** Tests folded into the item beyond its chips, counted rather than listed. Absent when every test is a chip. */
  moreTests?: number;
  /** The leading finding, then the others that stand on the same dies. */
  findingIds: string[];
  /**
   * Every finding about the same failure, strongest first: the ones in `findingIds`, the findings whose dies are mostly
   * the item's, findings of the same bin or test in a region that overlaps it, and the findings those explain. A surface
   * lists them under the item, so no finding of strength high or medium stands apart from what it describes.
   */
  evidenceIds: string[];
  /**
   * The strongest of the item's evidence (or its own severity, when it has none): how clear and how large it is. Absent
   * for an item that states a count against limits rather than a test of a difference (a test's failing dies, a Ppk,
   * failing dies binned as passing) and holds no finding: "Strength: Low" would say it is weak, which it is not.
   */
  strength?: StrengthLevel;
  /** Tests the item names: its own test, or tests whose failing dies lie mostly on its dies. */
  testNumbers: number[];
  /**
   * The chart that shows the item, as a plot of the lot (Insights' Worth a look card): a region's loss as yield by that
   * kind of region, a fail bin as the bins' shares by it, a shift as the test by it, a failing or too-wide test as its
   * histogram, a trend as a control chart, an outlier wafer as yield by wafer. Its title is the plot's own.
   */
  chart: Omit<PlotSpec, 'id'>;
  /**
   * A routine fact rather than a comparison: a test's dies outside its limits, a Ppk. The Summary panel shows these in
   * Failing tests and Insights in its Tests section; Worth a look holds the rest (groups, regions, sites, wafers, shifts).
   */
  routine?: true;
  /** A wafer shape (a scratch, a cluster, an edge ring), other than near-full: listed for what it is, see {@link isShapeItem}. */
  shape?: true;
}

export interface Synthesis {
  headline: string;
  items: SynthesisItem[];
  /**
   * Items that clear the floor but not the cap, so nothing material goes unmentioned: the ones named
   * (each shown in a few words, from its `brief`) and how many more were left out. Absent when the cap
   * shows them all.
   */
  also?: { items: SynthesisItem[]; more: number };
  /**
   * Groups of wafers that differ on two or more measures with no overlap, which the sample is too small to confirm. Kept apart
   * from `items` and not counted as what stands out. Absent when there are none.
   */
  possible?: SynthesisItem[];
  /**
   * Findings of strength high or medium that no item above holds: each costs under 1% of the dies, but is unlikely to be
   * chance. Grouped by shared dies, strongest first, then by size. On a lot this includes a strength-high finding on one
   * wafer that the lot has no finding for (`target.kind === 'wafer'`). Absent when there are none.
   */
  small?: SynthesisItem[];
  /** Findings of strength low that no item holds: counted, and listed in full in the report. */
  lowStrengthIds: string[];
  /** Said instead of the items when none is material, so a good lot reads as one rather than as an empty list. */
  nothing?: string;
  /** What was compared and not repeated above. Required: a short synthesis must not read as "not analysed". */
  checked: string;
}

export interface SynthesisContext {
  /**
   * The pass bins every wafer was judged by: names them in the headline, and says which bins are
   * failures. Left out when the wafers were judged differently — the synthesis then stays with
   * yield and does not call any bin a failure, rather than assume `[1]`.
   */
  passBins?: readonly number[];
  /**
   * The host's wafer attributes (`attributes` on the render options), over the defaults: which wafer fields' groups are
   * compared (those Group by offers) and what each is called. Omitted ⇒ the defaults.
   */
  attributes?: Record<string, FacetCuration>;
}

/** A test whose Ppk against its limits is below this is a signal: 1.0 is the line between a spread that fits its limits and one that does not. */
const SIGNAL_PPK = 1.0;
/**
 * A shift of this many standard deviations counts its dies in full; a smaller one by the square of its share of it, so
 * a 1σ shift counts a quarter of its dies and a 0.6σ shift under a tenth. A shift moves values, it does not lose dies:
 * a small one over half a wafer must not outrank a quadrant losing a third of its yield.
 */
const FULL_SHIFT_SD = 2;
/** A shift smaller than this (a medium effect) is real but not worth a look on its own. */
const MIN_SHIFT_SD = 0.5;
/** At most this many items are written out in full; the rest that clear the floor go on one "also" line. */
const MAX_LOSS_ITEMS = 3;
/**
 * An item is listed only when it costs at least this share of the analysed dies (one yield
 * point). A finding below it is real, and stays in the findings list, but is not worth a
 * sentence: a good lot must read as a good lot, not as twenty small differences. The figure
 * is a judgement, not a derived value; revisit it against labelled real wafers.
 */
const MIN_SHARE_OF_DIES = 0.01;
/**
 * Impact tiers, by the higher of two measures. Of the lot's dies: 1.5% is medium, 4% high. Of the lot's loss
 * (the dies that fail): 15% is medium, 40% high. The second is what makes a small area with a severe fault
 * read as it should: on a 97.6% lot, 114 failing dies is 1.4% of the dies and still more than half of
 * everything that fails. Judgements, like the floor.
 */
const MEDIUM_SHARE = 0.015;
const HIGH_SHARE = 0.04;
const MEDIUM_SHARE_OF_LOSS = 0.15;
const HIGH_SHARE_OF_LOSS = 0.4;
/**
 * The tiers of an item that moves values rather than costing dies (a shift in a region, a test's trend across the wafers,
 * a test that differs between groups of wafers), whose `affected` is the dies moved, weighted by the shift's size. A group
 * of wafers is commonly a fifth to a half of a lot, so on the die-loss tiers every such item read high: 10% is medium and
 * 25% high, so a full 2σ shift on a quarter of the lot is high, 1σ on half the lot (12.5% weighted) medium, and 0.5σ on
 * half the lot (3%) low. Judgements, like the others.
 */
const MEDIUM_SHARE_MOVED = 0.10;
const HIGH_SHARE_MOVED = 0.25;
/** Items whose `affected` counts dies moved, not dies: tiered by {@link HIGH_SHARE_MOVED}. Ranking still uses one scale. */
const MOVES_VALUES = new WeakSet<SynthesisItem>();
/** Items that state a count against limits, not a test of a difference: they have a strength only through their evidence. */
const COUNTS = new WeakSet<SynthesisItem>();
/** Findings share dies when this fraction of the smaller one's dies are in both. */
const SHARED_DIES = 0.5;
/** A bin is named in an item when it carries at least this share of the shortfall. */
const MIN_BIN_SHARE = 0.1;
const MAX_BINS_NAMED = 2;

const REGION_FAMILIES = new Set(['ring', 'quadrant', 'sector', 'reticle-position', 'test-site', 'cluster', 'edge-arc']);

/**
 * Dies a finding stands on: a lot finding by its per-wafer keys, a wafer finding by its own.
 * `undefined` when the finding does not say — a lot finding that tallies how many wafers showed
 * a per-wafer finding (an edge arc) has wafers, not dies, and must not be costed as if it had.
 */
function diesIn(f: StatsFinding): number | undefined {
  // A repeated finding carries the dies of each wafer that shows it, for the map and for evidence; it is still a count
  // of wafers, not a region's loss, and is not costed.
  if (f.stats.method === 'wafer-finding-frequency') return undefined;
  const h = f.highlight;
  if ('dieKeysByWafer' in h && h.dieKeysByWafer) {
    return Object.values(h.dieKeysByWafer).reduce((n, keys) => n + keys.length, 0);
  }
  if ('dieKeys' in h && h.dieKeys && h.dieKeys.length > 0) return h.dieKeys.length;
  return f.level === 'lot' ? undefined : f.stats.sampleSizeLeft;
}

/** The finding's dies as comparable keys; a lot finding's are qualified by wafer. */
function dieKeySet(f: StatsFinding): Set<string> {
  const h = f.highlight ?? { kind: 'none' };
  const keys = new Set<string>();
  if ('dieKeysByWafer' in h && h.dieKeysByWafer) {
    for (const [wafer, list] of Object.entries(h.dieKeysByWafer)) for (const k of list) keys.add(`${wafer}:${k}`);
  } else if ('dieKeys' in h && h.dieKeys) {
    for (const k of h.dieKeys) keys.add(k);
  }
  return keys;
}

const shortfall = (f: StatsFinding): number => Math.abs(f.effect.absoluteDelta ?? 0);
const diesLostBy = (f: StatsFinding): number => shortfall(f) * (diesIn(f) ?? 0);

const points = (fraction: number): string => (fraction * 100).toFixed(1);
/** A finding's variable as a reader says it: `hard bin 2 (Leakage)`, not the internal `HBin 2`. A merged hard/soft twin is named by its hard bin. */
const nameOf = (f: StatsFinding): string => {
  const label = f.variable.label
    .replace(/ \(same dies\)$/, '')
    // A merged hard/soft twin: "HBin and SBin 2 (X)" is hard bin 2; "HBin 3 (A) and SBin 32 (B)" is hard bin 3 (A).
    .replace(/^HBin and SBin (\d+)/, 'HBin $1')
    .replace(/^(HBin \d+(?: \([^)]*\))?) and SBin .*$/, '$1');
  return plainBinTerms(label);
};
const count = (n: number): string => Math.round(n).toLocaleString('en-GB');
const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

/** "NE" is a quadrant; the other families already say what they are ("Ring 4", "Sector NE"). */
function subjectOf(f: StatsFinding): string {
  const left = f.comparison.left;
  return f.comparison.family === 'quadrant' && !/quadrant/i.test(left) ? `${left} quadrant` : left;
}

/** One bin's cluster: a few dies of one bin, inside a ring and a quadrant at once. */
const isBinCluster = isOneBinCluster;

/**
 * Union-find over candidate indices: findings sharing dies are one item. One bin's cluster lies inside a ring and
 * a quadrant at once, so it never joins two items into one: it goes with the finding it shares most dies with, when
 * it is at least half of that finding's loss and of its bin or the pass rate, and otherwise stands as its own item.
 */
function groupBySharedDies(candidates: StatsFinding[]): number[][] {
  const parent = candidates.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const sets = candidates.map(dieKeySet);
  const sharedDies = (a: number, b: number): number => {
    const small = sets[a].size <= sets[b].size ? sets[a] : sets[b];
    const large = small === sets[a] ? sets[b] : sets[a];
    let shared = 0;
    for (const k of small) if (large.has(k)) shared++;
    return shared;
  };
  const binClusters = candidates.map((_, i) => i).filter(i => isBinCluster(candidates[i]));
  const rest = candidates.map((_, i) => i).filter(i => !isBinCluster(candidates[i]));
  for (let a = 0; a < rest.length; a++) {
    for (let b = a + 1; b < rest.length; b++) {
      const small = Math.min(sets[rest[a]].size, sets[rest[b]].size);
      if (small > 0 && sharedDies(rest[a], rest[b]) >= SHARED_DIES * small) parent[find(rest[a])] = find(rest[b]);
    }
  }
  for (const c of binClusters) {
    let best = -1, bestShared = 0;
    for (const r of rest) {
      // Its own bin's findings, or the pass rate's; another bin's rise is another cause.
      if (isBin(candidates[r]) && candidates[r].variable.bin !== candidates[c].variable.bin) continue;
      const shared = sharedDies(c, r);
      if (shared > bestShared && shared >= SHARED_DIES * sets[c].size && shared >= SHARED_DIES * diesLostBy(candidates[r])) {
        best = r; bestShared = shared;
      }
    }
    if (best >= 0) parent[c] = find(best);
  }
  const groups = new Map<number, number[]>();
  candidates.forEach((_, i) => {
    const root = find(i);
    (groups.get(root) ?? groups.set(root, []).get(root)!).push(i);
  });
  return [...groups.values()];
}

const isBin = (f: StatsFinding): boolean => f.variable.kind === 'hardBin' || f.variable.kind === 'softBin';
const sameRegion = (a: StatsFinding, b: StatsFinding): boolean =>
  a.level === b.level && a.comparison.family === b.comparison.family && a.comparison.left === b.comparison.left;

/** The fail bins in the lead's own region, largest first. Hard bins when the data has them, soft otherwise. */
function failBinsIn(lead: StatsFinding, findings: readonly StatsFinding[], isFailBin: (f: StatsFinding) => boolean): StatsFinding[] {
  const inRegion = (kind: 'hardBin' | 'softBin') => findings.filter(f =>
    f.variable.kind === kind && sameRegion(f, lead) && f.effect.direction === 'higher' && isFailBin(f));
  const bins = inRegion('hardBin').length > 0 ? inRegion('hardBin') : inRegion('softBin');
  return bins.filter(f => f !== lead).sort((a, b) => shortfall(b) - shortfall(a));
}

/** How a summary's bin findings are judged: which say a region's pass rate, which a failure. */
interface BinJudgement {
  /** A yield finding, or a pass bin's: the region's whole pass rate. */
  isPassRate: (f: StatsFinding) => boolean;
  isFailBin: (f: StatsFinding) => boolean;
}

/** "seen on" names: the families with a long tail (edge arcs, clusters) counted, the rest named. */
const FAMILY_PLURAL: Record<string, string> = {
  ring: 'rings', quadrant: 'quadrants', sector: 'sectors', 'edge-arc': 'edge arcs', cluster: 'clusters',
  'reticle-position': 'reticle positions', 'test-site': 'test sites',
};
/** At most this many of one family are named; beyond it the family is counted ("6 edge arcs"). */
const MAX_NAMED_PER_FAMILY = 2;
function seenAs(others: readonly StatsFinding[]): string {
  const byFamily = new Map<string, Set<string>>();
  for (const f of others) {
    const fam = f.comparison.family;
    (byFamily.get(fam) ?? byFamily.set(fam, new Set()).get(fam)!).add(subjectOf(f));
  }
  const said: string[] = [];
  for (const [fam, names] of byFamily) {
    if (names.size <= MAX_NAMED_PER_FAMILY) said.push(...names);
    else said.push(`${names.size} ${FAMILY_PLURAL[fam] ?? fam}`);
  }
  return said.join(', ');
}

const capitalise = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const findingTarget = (f: StatsFinding): SynthesisTarget => ({ kind: 'finding', id: f.id });
const binChip = (f: StatsFinding): SynthesisChip => ({
  label: capitalise(nameOf(f)),
  target: findingTarget(f),
  ...(f.variable.bin !== undefined && (f.variable.kind === 'hardBin' || f.variable.kind === 'softBin')
    ? { bin: { kind: f.variable.kind, bin: f.variable.bin } } : {}),
});

/** The plot field a finding's kind of region is drawn by: a sector by its quadrant, an arc or a cluster by the rings. */
function regionField(f: StatsFinding): PlotField {
  const fam = f.comparison.family;
  const builtin: PlotBuiltin = fam === 'quadrant' || fam === 'sector' ? 'quadrant'
    : fam === 'reticle-position' ? 'reticleCell' : fam === 'test-site' ? 'site' : 'ring';
  return { builtin };
}
/**
 * A rate by category (a yield, a pass rate) as a bar each, with its value at the end and the median of the bars as a
 * line, as the Overview's yield card shows it: where each bar stands, and against what.
 */
const rateBars = (x: PlotField, y: PlotField): Omit<PlotSpec, 'id'> =>
  ({ chart: 'bar', fields: { x, y, color: { none: true } }, valueLabels: true, axes: { y: { references: [{ stat: 'median' }] } } });
/** The test a finding or an item is about, as a plot field. */
const testField = (testNumber: number): PlotField => ({ test: testNumber });
const histogramOf = (testNumber: number, normalCurve = false): Omit<PlotSpec, 'id'> =>
  ({ chart: 'histogram', fields: { y: testField(testNumber), color: { none: true } }, ...(normalCurve ? { normalCurve: true } : {}) });

function lossItem(
  group: StatsFinding[],
  findings: readonly StatsFinding[],
  waferCount: number | undefined,
  judge: BinJudgement,
): SynthesisItem {
  // The finding that costs the most dies leads, and the rest stand on the same dies. A pass-rate finding
  // (yield, or a pass bin that fell) in that finding's own region leads instead: it is the whole shortfall
  // there, and the fail bins are its parts. A pass rate elsewhere in the group never outranks a larger
  // loss: an edge arc is a pass-rate finding on a few dies, and leading with it costed a ring by the arc.
  const costliest = [...group].sort((a, b) => diesLostBy(b) - diesLostBy(a))[0];
  const lead = group.find(f => judge.isPassRate(f) && sameRegion(f, costliest)) ?? costliest;
  const others = group.filter(f => f !== lead);

  const wafers = lead.level === 'lot' && 'waferIndices' in lead.highlight ? lead.highlight.waferIndices?.length : undefined;
  const where = wafers !== undefined && waferCount ? ` on ${wafers}/${waferCount} wafers` : '';
  const leadIsBin = !judge.isPassRate(lead);
  // What the region was compared with: the rest of the wafer, except for sectors, which leave out the dies
  // near the centre (a direction means little there) and are compared with the other sectors.
  const versus = lead.comparison.family === 'sector' ? 'the other sectors' : 'the rest of the wafer';
  let text = leadIsBin
    ? `${subjectOf(lead)}: ${nameOf(lead)} ${points(shortfall(lead))} points higher than ${versus}${where}`
    : `${subjectOf(lead)}: pass rate ${points(shortfall(lead))} points below ${versus}${where}`;

  const reason = `${text}. About ${count(diesLostBy(lead))} dies lost`;

  // Every die carries one hard bin, so a region's pass-rate shortfall is exactly the sum of its
  // fail-bin excesses: the bins are read, not guessed. "mostly" only when one bin is over half.
  const bins = failBinsIn(lead, findings, judge.isFailBin)
    .map(f => ({ f, share: shortfall(f) / (shortfall(lead) || 1) }))
    .filter(b => leadIsBin || b.share >= MIN_BIN_SHARE)
    .slice(0, MAX_BINS_NAMED);
  if (leadIsBin) {
    for (const { f } of bins) text += `, ${nameOf(f)} ${points(shortfall(f))} points higher`;
  } else if (bins.length > 0) {
    // The shortfall is the net of every bin, so the named bins can exceed it when another fail bin fell in
    // the region. They are then simply said to be higher, never "accounts for" more than the whole.
    const own = bins.reduce((n, b) => n + b.share, 0) <= 1 + 1e-9;
    const mostly = own && bins[0].share > 0.5 ? 'mostly ' : '';
    bins.forEach(({ f }, i) => {
      text += i === 0 ? `; ${own ? mostly : ''}` : ', ';
      text += nameOf(f) + (i === 0
        ? (own ? ` accounts for ${points(shortfall(f))} of those points` : ` is ${points(shortfall(f))} points higher`)
        : (own ? ` for ${points(shortfall(f))}` : ` ${points(shortfall(f))} points higher`));
    });
  }

  text += `. About ${count(diesLostBy(lead))} dies lost`;
  const elsewhere = others.filter(f => !sameRegion(f, lead));
  if (elsewhere.length > 0) text += ` (also seen as ${seenAs(elsewhere)})`;
  const what = leadIsBin ? nameOf(lead) : 'pass rate';
  return {
    kind: 'loss',
    impact: 'low',
    shareOfDies: 0,
    diesLost: diesLostBy(lead),
    affected: diesLostBy(lead),
    measure: '',
    severity: lead.severity,
    text,
    reason,
    brief: `${subjectOf(lead)}: ${what}, ${count(diesLostBy(lead))} dies`,
    subject: subjectOf(lead),
    target: findingTarget(lead),
    // The bins the item names, each shown alone. A bin that leads is the row itself and is listed
    // too, so the chips are always the item's whole bin list, each with its legend colour.
    chips: [...(leadIsBin ? [lead] : []), ...bins.map(({ f }) => f)].map(binChip),
    findingIds: [lead.id, ...others.map(f => f.id)],
    category: UNSORTED, evidenceIds: [], strength: strengthOf(lead.severity),
    testNumbers: [],
    // A fail bin's rise as each bin's share of the dies by that kind of region; a pass rate's fall as yield by it.
    chart: leadIsBin
      ? { chart: 'bar', fields: { x: regionField(lead), color: { builtin: lead.variable.kind === 'softBin' ? 'sbin' : 'hbin' } }, stack: 'percent' }
      // Across a lot the region's yield wafer by wafer: whether the loss is on every wafer or on one.
      : lead.level === 'lot'
        ? { chart: 'heatmap', fields: { x: { builtin: 'wafer' }, rows: regionField(lead), y: { builtin: 'yield' } } }
        : rateBars(regionField(lead), { builtin: 'yield' }),
  };
}

/**
 * The tier from the share of the dies an item costs and the share of all the dies that fail; for an item that moves values,
 * from the share of the dies it moves, on its own steps ({@link HIGH_SHARE_MOVED}).
 */
function impactTier(shareOfDies: number, shareOfLoss: number, movesValues = false): ImpactTier {
  if (movesValues) return shareOfDies >= HIGH_SHARE_MOVED ? 'high' : shareOfDies >= MEDIUM_SHARE_MOVED ? 'medium' : 'low';
  if (shareOfDies >= HIGH_SHARE || shareOfLoss >= HIGH_SHARE_OF_LOSS) return 'high';
  if (shareOfDies >= MEDIUM_SHARE || shareOfLoss >= MEDIUM_SHARE_OF_LOSS) return 'medium';
  return 'low';
}

/** The dies that fail, from each wafer's yield over its analysed dies: the denominator of "share of the loss". */
function failingDies(summary: StatsSummary | LotStatsSummary): number {
  const one = (s: StatsSummary): number => (s.stats.yieldPercent == null ? 0 : s.stats.analyzedDies * (1 - s.stats.yieldPercent / 100));
  return summary.level === 'wafer' ? one(summary) : summary.perWafer.reduce((n, w) => n + one(w.summary), 0);
}

/** Dies the yield is judged over: the denominator of "share of the lot". */
function analysedDies(summary: StatsSummary | LotStatsSummary): number {
  return summary.level === 'wafer'
    ? summary.stats.analyzedDies
    : summary.perWafer.reduce((n, w) => n + w.summary.stats.analyzedDies, 0);
}

/** An outlier-wafer finding (one wafer against the lot), as opposed to a trend across them. */
const isOutlierWafer = (f: StatsFinding): boolean => f.level === 'inter-wafer' && f.comparison.family === 'wafer'
  && f.variable.kind === 'yield' && !isDrift(f);

/** A trend of the wafers' values in input order, as opposed to one wafer standing apart (`lotDrift.ts`). */
const isDrift = (f: StatsFinding): boolean => f.level === 'inter-wafer' && f.stats.method === 'mann-kendall';

/** A wafer well below the lot, costed as the pass rate it is short of the lot's median over its own dies. */
function outlierItems(lot: LotStatsSummary): SynthesisItem[] {
  const items: SynthesisItem[] = [];
  for (const f of lot.findings) {
    if (!isOutlierWafer(f) || f.effect.direction !== 'lower') continue;
    const wafer = 'waferIndices' in f.highlight ? f.highlight.waferIndices?.[0] : undefined;
    const dies = wafer === undefined ? undefined : lot.perWafer.find(w => w.waferIndex === wafer)?.summary.stats.analyzedDies;
    if (dies === undefined) continue;
    items.push({
      kind: 'loss',
      impact: 'low',
      shareOfDies: 0,
      diesLost: shortfall(f) * dies,
      affected: shortfall(f) * dies,
      measure: '',
      severity: f.severity,
      text: `${f.summary.replace(/ percentage points lower than the (.*)$/, ' points below the $1')}. About ${count(shortfall(f) * dies)} dies lost`,
      reason: `${f.summary.replace(/ percentage points lower than the (.*)$/, ' points below the $1')}. About ${count(shortfall(f) * dies)} dies lost`,
      brief: `${f.comparison.left}: yield, ${count(shortfall(f) * dies)} dies`,
      subject: f.comparison.left,
      target: findingTarget(f),
      chips: [],
      findingIds: [f.id],
      category: UNSORTED, evidenceIds: [], strength: strengthOf(f.severity),
      testNumbers: [],
      // The wafer's yield in the lot's order against the lot's own control limits: how far outside its spread it stands.
      chart: { chart: 'control', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' } } },
    });
  }
  return items;
}

/**
 * A test's failures as the summary records them: the failing dies, keyed as {@link dieKeySet} keys them
 * (a lot's by wafer) so they can be laid over an item's dies, and how many also fail yield. `undefined`
 * when the summary does not carry them.
 */
function testFailures(summary: StatsSummary | LotStatsSummary, testNumber: number): { keys: Set<string>; lost: number } | undefined {
  if (summary.level === 'wafer') {
    const f = summary.stats.testFailures?.[testNumber];
    return f ? { keys: new Set(f.dieKeys), lost: f.lostDies } : undefined;
  }
  const keys = new Set<string>();
  let lost = 0;
  let any = false;
  for (const w of summary.perWafer) {
    const f = w.summary.stats.testFailures?.[testNumber];
    if (!f) continue;
    any = true;
    lost += f.lostDies;
    for (const k of f.dieKeys) keys.add(`${w.waferIndex}:${k}`);
  }
  return any ? { keys, lost } : undefined;
}

/** A test that costs dies, before it is either ranked on its own or folded into the item whose dies it fails on. */
interface TestLoss {
  item: SynthesisItem;
  testNumber: number;
  label: string;
  /** "is below its low limit", "fails": what the test does on its failing dies. */
  verb: string;
  /** `verb` without the low/high counts, for a sentence about only some of the failing dies. */
  plainVerb: string;
  failDies: number;
  /** Of `failDies`, the dies binned as passing: outside the test's limits, yet no yield lost. */
  passingDies: number;
  keys?: Set<string>;
}

/**
 * Tests that fail dies, from the tallies the summary already holds: a parametric test outside its limits
 * (`testSpecYield`) and a functional test that fails (`functionalYield`). They are not findings. A test
 * costs only the failing dies that also fail yield; a die outside a test's limits but binned as passing
 * costs nothing. A test whose failing dies lie mostly on one item's dies is folded into that item (see
 * {@link foldTests}); the rest stand on their own and are ranked with the items by the dies they cost.
 */
function testLosses(summary: StatsSummary | LotStatsSummary, named: Set<number>): TestLoss[] {
  const stats = summary.stats;
  const out: TestLoss[] = [];
  // A pass/fail test has no values to draw: its chart is its pass rate, by wafer for a lot and by ring for a wafer.
  const passRateChart = (testNumber: number): Omit<PlotSpec, 'id'> =>
    rateBars({ builtin: summary.level === 'lot' ? 'wafer' : 'ring' }, { passRate: testNumber });
  const make = (testNumber: number, label: string, failDies: number, totalDies: number, verb: string, brief: string, plainVerb = verb, functional = false): void => {
    if (failDies <= 0 || totalDies <= 0) return;
    named.add(testNumber);
    const failures = testFailures(summary, testNumber);
    // Without the per-die record (a summary from elsewhere), every failure is taken as lost.
    const lost = failures ? Math.min(failures.lost, failDies) : failDies;
    const passing = failDies - lost;
    const share = (failDies / totalDies) * 100;
    out.push({
      testNumber, label, verb, plainVerb, failDies, passingDies: passing, keys: failures?.keys,
      item: {
        kind: 'loss',
        impact: 'low',
        shareOfDies: 0,
        diesLost: lost,
        affected: lost,
        measure: '',
        severity: 'info',
        text: `${label} ${verb} on ${count(failDies)} of ${count(totalDies)} dies (${share.toFixed(1)}%)`
          + (passing > 0 ? `; ${count(passing)} of them are binned as passing, so about ${count(lost)} dies lost` : ''),
        reason: `${label} ${verb} on ${count(failDies)} of ${count(totalDies)} dies (${share.toFixed(1)}%)`,
        brief: passing > 0 ? `${label}: ${brief}, ${count(lost)} dies lost` : `${label}: ${count(failDies)} dies ${brief}`,
        subject: label,
        target: { kind: 'test', testNumber },
        chips: [],
        findingIds: [],
        category: UNSORTED, evidenceIds: [],
        testNumbers: [testNumber],
        // Across a lot, where the test fails (which wafers) is the question its limits histogram cannot answer.
        chart: functional || summary.level === 'lot' ? passRateChart(testNumber) : histogramOf(testNumber),
      },
    });
  };
  for (const t of stats.testSpecYield ?? []) {
    const verb = t.failHighDies === 0 ? 'is below its low limit'
      : t.failLowDies === 0 ? 'is above its high limit'
      : `is outside its limits (${count(t.failLowDies)} low, ${count(t.failHighDies)} high)`;
    make(t.testNumber, t.label, t.failLowDies + t.failHighDies, t.totalDies, verb, 'outside limits',
      t.failLowDies > 0 && t.failHighDies > 0 ? 'is outside its limits' : verb);
  }
  for (const t of stats.functionalYield ?? []) make(t.testNumber, t.label, t.failDies, t.totalDies, 'fails', 'fail', 'fails', true);
  return out;
}

/** A test joins an item when at least this share of its failing dies are on the item's dies… */
const FOLD_SHARE = 0.5;
/** …and that share is at least this many times the item's own share of the dies, so a test failing evenly
 *  across the wafer is not claimed by whichever large region it happens to overlap most. */
const FOLD_ENRICHMENT = 2;
/** An item's sentence names at most this many folded tests… */
const MAX_TESTS_SAID = 2;
/** …and its chips show at most this many; the rest are counted. A wafer whose every test fails on the edge
 *  folds dozens of tests into one item, and a chip per test buries the item it belongs to. */
const MAX_TEST_CHIPS = 5;

/**
 * Folds each test into the region item whose dies hold most of its failures. A region item counts only the
 * dies above the rest of the wafer, a test every die it fails, so the two ranked side by side put a test
 * ahead of the region it fails in — the same dies, counted twice and on different scales. Folded, the test
 * is said as part of the region's item and shown as one of its chips, the tests failing most dies first.
 * Returns the tests left standing alone, in the order they came.
 */
function foldTests(
  tests: TestLoss[], regionItems: SynthesisItem[], itemDies: Map<SynthesisItem, Set<string>>, total: number,
): TestLoss[] {
  const alone = new Set<TestLoss>();
  const said = new Map<SynthesisItem, number>();
  const shown = new Map<SynthesisItem, number>();
  const ranked = [...tests].sort((a, b) => b.failDies - a.failDies || a.testNumber - b.testNumber);
  for (const t of ranked) {
    const keys = t.keys;
    // A test too small to be listed on its own is too small to add to another item's sentence.
    if (total > 0 && t.failDies / total < MIN_SHARE_OF_DIES) { alone.add(t); continue; }
    let best: { item: SynthesisItem; inside: number } | undefined;
    if (keys && keys.size > 0 && total > 0) {
      for (const item of regionItems) {
        const dies = itemDies.get(item);
        if (!dies || dies.size === 0) continue;
        let inside = 0;
        for (const k of keys) if (dies.has(k)) inside++;
        const share = inside / keys.size;
        if (share >= FOLD_SHARE && share >= FOLD_ENRICHMENT * (dies.size / total) && (!best || inside > best.inside)) best = { item, inside };
      }
    }
    if (!best) { alone.add(t); continue; }
    const n = said.get(best.item) ?? 0;
    if (n < MAX_TESTS_SAID) {
      const where = best.inside === t.failDies ? 'all' : count(best.inside);
      best.item.text += `. ${t.label} ${t.verb} on ${plural(t.failDies, 'die')}, ${where} of them in ${best.item.subject}`;
      said.set(best.item, n + 1);
    }
    const chips = shown.get(best.item) ?? 0;
    if (chips < MAX_TEST_CHIPS) {
      best.item.chips.push({ label: t.label, target: t.item.target });
      shown.set(best.item, chips + 1);
    } else {
      best.item.moreTests = (best.item.moreTests ?? 0) + 1;
    }
    best.item.testNumbers.push(t.testNumber);
  }
  return tests.filter(t => alone.has(t));
}

/** A signal item: one that costs no dies of its own, ranked by the dies it affects. */
function signalItem(o: {
  affected: number; measure: string; severity: StatsSeverity; text: string; brief: string; subject: string;
  target: SynthesisTarget; chart: Omit<PlotSpec, 'id'>; findingIds?: string[]; testNumbers?: number[];
  /** Short of `text`, when `text` goes on past the item's own figure. Default `text`. */
  reason?: string;
  /** `affected` counts the dies the item moves, weighted by its size, not dies: tiered on its own steps. */
  movesValues?: true;
}): SynthesisItem {
  const item: SynthesisItem = {
    kind: 'signal', impact: 'low', shareOfDies: 0, diesLost: 0, affected: o.affected, measure: o.measure,
    severity: o.severity, text: o.text, reason: o.reason ?? o.text, brief: o.brief, subject: o.subject, target: o.target, chips: [],
    findingIds: o.findingIds ?? [], category: UNSORTED, evidenceIds: [], strength: strengthOf(o.severity), testNumbers: o.testNumbers ?? [], chart: o.chart,
  };
  if (o.movesValues) MOVES_VALUES.add(item);
  return item;
}

/** How much of a shift of `d` standard deviations counts: none below {@link MIN_SHIFT_SD}, in full from {@link FULL_SHIFT_SD}. */
const shiftWeight = (d: number): number => (Math.abs(d) < MIN_SHIFT_SD ? 0 : Math.min(1, (Math.abs(d) / FULL_SHIFT_SD) ** 2));
const sigma = (d: number): string => `${Math.abs(d).toFixed(1)}σ`;
/** A test-value finding about a region: the test's mean differs there. */
const isShift = (f: StatsFinding): boolean => f.variable.kind === 'test' && f.variable.measure !== 'limitFailRate'
  && REGION_FAMILIES.has(f.comparison.family) && Number.isFinite(f.effect.effectSize ?? NaN);

/**
 * A test whose values differ in a region (the test-value findings), one item per test led by its strongest region:
 * the region's dies weighted by the size of the shift. A shift standing mostly on a loss item's dies is said as part
 * of that item (the same dies, one item), and returns nothing here.
 */
function shiftItems(findings: readonly StatsFinding[], lossItems: SynthesisItem[], itemDies: Map<SynthesisItem, Set<string>>): SynthesisItem[] {
  const byTest = new Map<number, StatsFinding[]>();
  for (const f of findings) {
    if (!isShift(f) || f.variable.index === undefined) continue;
    (byTest.get(f.variable.index) ?? byTest.set(f.variable.index, []).get(f.variable.index)!).push(f);
  }
  const weight = (f: StatsFinding) => (diesIn(f) ?? f.stats.sampleSizeLeft) * shiftWeight(f.effect.effectSize ?? 0);
  const out: SynthesisItem[] = [];
  for (const [testNumber, list] of [...byTest].sort((a, b) => a[0] - b[0])) {
    const ranked = [...list].sort((a, b) => weight(b) - weight(a));
    const lead = ranked[0];
    const d = lead.effect.effectSize ?? 0;
    // Real but small: not worth a look on its own, nor worth a sentence in another item.
    if (weight(lead) === 0) continue;
    const dies = dieKeySet(lead);
    // An item that already holds one of these findings (a pattern lists the findings it explains) is its home; else the
    // loss item it shares most dies with, when at least half of the smaller of the two is shared.
    // An item that already names the test (its own loss item, or a region it fails in) says the shift too: one item
    // per test. The shifted region can be the other side of the same signal (higher elsewhere, failing low there).
    let home: SynthesisItem | undefined = lossItems.find(it => it.target.kind === 'test' && it.target.testNumber === testNumber)
      ?? lossItems.find(it => it.testNumbers.includes(testNumber))
      ?? lossItems.find(it => ranked.some(f => it.findingIds.includes(f.id))), best = 0;
    for (const item of home ? [] : lossItems) {
      const own = itemDies.get(item);
      if (!own || own.size === 0 || dies.size === 0) continue;
      let shared = 0;
      for (const k of dies) if (own.has(k)) shared++;
      if (shared >= SHARED_DIES * Math.min(own.size, dies.size) && shared > best) { best = shared; home = item; }
    }
    if (home) {
      // Said as part of the item: its sentence, and the test as one of the item's tests, its chip showing the shifted
      // region on the test's own map; unless the item already names the test as one that fails there.
      home.text += `. ${lead.summary}`;
      if (!home.testNumbers.includes(testNumber)) {
        const testChips = home.chips.filter(c => c.target.kind === 'test' || c.shift).length;
        if (testChips < MAX_TEST_CHIPS) home.chips.push({ label: lead.variable.label, target: findingTarget(lead), shift: true });
        else home.moreTests = (home.moreTests ?? 0) + 1;
        home.testNumbers.push(testNumber);
      }
      for (const f of ranked) if (!home.findingIds.includes(f.id)) home.findingIds.push(f.id);
      continue;
    }
    const n = diesIn(lead) ?? lead.stats.sampleSizeLeft;
    out.push(signalItem({
      affected: weight(lead), movesValues: true, measure: sigma(d), severity: lead.severity,
      text: `${lead.summary}: a shift of ${sigma(d)} over ${plural(n, 'die')}`
        + (ranked.length > 1 ? ` (also seen as ${seenAs(ranked.slice(1))})` : ''),
      reason: `${lead.summary}: a shift of ${sigma(d)} over ${plural(n, 'die')}`,
      brief: `${subjectOf(lead)}: ${lead.variable.label} ${lead.effect.direction}`,
      subject: subjectOf(lead), target: findingTarget(lead), findingIds: ranked.map(f => f.id), testNumbers: [testNumber],
      // Each region's values against the median of every die plotted: the shift the item reports.
      chart: { chart: 'box', fields: { x: regionField(lead), y: testField(testNumber), color: { none: true } }, axes: { y: { references: [{ stat: 'median' }] } } },
    }));
  }
  return out;
}

/** A trend across the wafers (the lot's drift findings): a test's, weighted by its size; yield's, by the points it moved. */
function driftItems(findings: readonly StatsFinding[], total: number): SynthesisItem[] {
  return findings.filter(isDrift).map(f => {
    const yieldTrend = f.variable.kind === 'yield';
    const size = f.effect.effectSize ?? 0;
    return signalItem({
      affected: total * (yieldTrend ? Math.abs(size) : shiftWeight(size)),
      ...(yieldTrend ? {} : { movesValues: true as const }),
      measure: yieldTrend ? `${points(Math.abs(size))} points` : sigma(size),
      severity: f.severity, text: f.summary, brief: `${f.variable.label}: drifts across the wafers`, subject: f.variable.label,
      target: findingTarget(f), findingIds: [f.id], ...(f.variable.index !== undefined ? { testNumbers: [f.variable.index] } : {}),
      // Wafer by wafer, in the order the trend was read, against the wafers' own variation.
      chart: { chart: 'control', fields: { x: { builtin: 'waferOrder' }, y: yieldTrend || f.variable.index === undefined ? { builtin: 'yield' } : testField(f.variable.index) } },
    });
  });
}

/**
 * A test whose spread is too wide for its limits (Ppk under 1.0) and that does not already cost dies: the dies its
 * spread is expected to put outside them, from the normal tail beyond 3 × Ppk standard deviations (Ppk 0.5 is about
 * 7%). A prediction, said as one.
 */
function capabilityItems(summary: StatsSummary | LotStatsSummary, failing: ReadonlySet<number>, total: number): SynthesisItem[] {
  return (summary.stats.capability ?? [])
    .filter(c => c.hasSpec && c.ppk !== null && c.ppk !== undefined && c.ppk < SIGNAL_PPK && !failing.has(c.testNumber))
    .map(c => {
      const ppk = c.ppk as number;
      const share = normalUpperTail(3 * ppk);
      return signalItem({
        affected: total * share, measure: `Ppk ${ppk.toFixed(2)}`, severity: 'notable',
        text: `${c.label} has Ppk ${ppk.toFixed(2)} against its limits: a spread that would put about ${points(share)}% of the dies outside them`,
        brief: `${c.label}: Ppk ${ppk.toFixed(2)}`, subject: c.label,
        target: { kind: 'test', testNumber: c.testNumber }, testNumbers: [c.testNumber], chart: histogramOf(c.testNumber, true),
      });
    });
}

/** A group's shift is listed when its BH-adjusted p, over every field, test and yield compared, is under this. */
const GROUP_Q = 0.05;

/** Whether a test's groups differ by this adjusted p and standardised shift: the one rule Worth a look and the group comparison slide share. */
export const groupsDiffer = (pAdjusted: number, shiftSd: number): boolean => pAdjusted < GROUP_Q && shiftWeight(shiftSd) > 0;
/** The most tests a group-shift chart draws together. */
const MAX_SET_TESTS = 8;
/** A group's yield is listed when it sits at least this far (a fraction of the dies) from the other wafers'. */
const MIN_GROUP_YIELD_GAP = 0.01;
/** A possible (unconfirmed) group is listed when its raw p is under this, the groups do not overlap, and its gap is this large. */
const POSSIBLE_RAW_P = 0.05;
/** A group's extra loss is worth naming when it is this share of one material loss. */
const MIN_ATTRIBUTION = 0.25;
const POSSIBLE_MIN_SD = 1;
const MAX_POSSIBLE = 3;

/** `Tester`, `Tester and Handler`, `Tester, Handler and Operator`. */
const joinNames = listInWords;

/**
 * A wafer field whose groups differ in tests (Vth higher on process split SS, on lot L2, on one test program) or in yield
 * (a weak probe card, a heavier edge ring on one recipe): each wafer one value, its mean, so a lot's dies do not make
 * every wafer offset look certain. For every field whose groups can be compared (groupEffects' comparableGrouping, the rule
 * What divides yield uses too) and every test with wafer means, and for wafer yield, the groups are compared (Welch, or Kruskal–Wallis where
 * Welch cannot be computed), adjusted together (Benjamini–Hochberg), and the group furthest from the other wafers is the
 * shift. A test shift is its size in the test's within-wafer standard deviations, the scale a region shift is measured on;
 * a yield shift is its size in yield points; both are weighted by the group's dies. One test item and one yield item per
 * set of groups, led by the largest shift. Fields that group the wafers identically (a tester and the handler docked to
 * it) are one set, named together, so the reader can choose which to follow and neither is hidden.
 */
function groupShiftItems(
  lot: LotStatsSummary, attributes: Record<string, FacetCuration> | undefined, passBins?: readonly number[],
  /** The dies the lot's material losses cost: a group that accounts for much of one is worth naming even if small beside the lot. */
  lossDies: readonly number[] = [],
): { items: SynthesisItem[]; compared: string[]; possible: SynthesisItem[] } {
  const none = { items: [], compared: [], possible: [] };
  const wafers = lot.perWafer;
  if (wafers.length < 4) return none;
  const fields = buildFacetTable(wafers.map(w => ({ metadata: w.summary.wafer as Record<string, string> | undefined, dieCount: w.summary.stats.totalDies })), { facetableOnly: true, curation: attributes })
    .filter(f => f.splittable)
    .map(f => ({ key: f.key, groupOf: wafers.map(w => facetValueOf(w.summary.wafer as Record<string, string> | undefined, f.key, attributes)) }))
    .filter(f => comparableGrouping(f.groupOf));
  if (fields.length === 0) return none;
  // Fields that put the wafers in the same groups are one partition.
  const partitions: Partition[] = mergePartitions(fields);
  // Each wafer's mean and spread per test: the lot's per-wafer table, or each wafer's own statistics.
  const statsOf = (w: (typeof wafers)[number]) => lot.perWaferTestStats?.find(x => x.waferIndex === w.waferIndex)?.tests ?? w.summary.stats.perTestStats ?? [];
  const perWafer = wafers.map(w => new Map(statsOf(w).filter(t => t.count >= 2 && Number.isFinite(t.mean)).map(t => [t.testNumber, t])));
  const tests = new Map<number, string>();
  for (const m of perWafer) for (const [n, t] of m) if (!tests.has(n)) tests.set(n, t.label);
  const dies = wafers.map(w => w.summary.stats.analyzedDies);
  const yields = wafers.map(w => w.summary.stats.yieldPercent === null ? undefined : w.summary.stats.yieldPercent / 100);
  // Each wafer's share of its dies in each hard bin, for naming what a yield gap is made of.
  const binShares = wafers.map(w => {
    const counts = w.summary.stats.hardBinCounts;
    const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
    return counts && total > 0 ? new Map(Object.entries(counts).map(([bin, n]) => [Number(bin), n / total])) : undefined;
  });

  type Candidate = { part: string; keys: string[]; testNumber: number; label: string; group: string; members: number[]; groupWafers: number; groupDies: number; d: number; higher: boolean; p: number;
    /** With two groups, the other one: the sentence names both. */
    other?: { group: string; wafers: number };
    /** Yield only: the fail bin that most of the group's extra loss is in. */
    bin?: number;
    /** Read after allowing for these fields, the strongest explanation of the same measure. */
    allowedFor?: string[];
    /** A pass rate in this ring, not the wafer's yield: the ring as a finding names it ("Ring 4 (edge)"). */
    region?: string;
    /** That ring as a plot's Ring field names it ("Ring 4"), which a plot condition must use. */
    regionValue?: string;
    /** Every wafer of the group lies beyond every other wafer, on the values the comparison used. */
    separated?: boolean;
    /** Pass rates only: the dies the worse side lost against the better, in the dies the measure covers. */
    lost?: number };
  /** The group furthest from the rest of the wafers on `valueOf`, with the size of its gap (`scale` turns it into the candidate's d). */
  const furthest = (byGroup: Map<string, number[]>, valueOf: (i: number) => number, scale: number, make: (group: string, idx: number[], d: number, higher: boolean) => Candidate): Candidate | undefined => {
    let best: Candidate | undefined;
    for (const [group, idx] of byGroup) {
      const inside = idx.map(valueOf);
      const rest = [...byGroup].filter(([k]) => k !== group).flatMap(([, ix]) => ix.map(valueOf));
      if (inside.length < 2 || rest.length < 2) continue;
      const delta = inside.reduce((a, b) => a + b, 0) / inside.length - rest.reduce((a, b) => a + b, 0) / rest.length;
      const d = delta / scale;
      // Furthest first; two groups are equally far, so the one with fewer wafers is the shifted one, then the higher.
      const better = !best || Math.abs(d) > Math.abs(best.d) + 1e-9
        || (Math.abs(Math.abs(d) - Math.abs(best.d)) <= 1e-9 && (idx.length < best.groupWafers || (idx.length === best.groupWafers && delta > 0)));
      if (better) best = make(group, idx, d, delta > 0);
    }
    if (best && byGroup.size === 2) {
      const [otherKey, otherIdx] = [...byGroup].find(([k]) => k !== best!.group)!;
      best.other = { group: otherKey, wafers: otherIdx.length };
    }
    return best;
  };

  const candidates: Candidate[] = [];
  const yieldCandidates: Candidate[] = [];
  type Measure = { testNumber: number; label: string; values: Array<number | undefined>; scale: number; region?: string; regionValue?: string; scope?: number[] };
  const measures: Measure[] = [];
  for (const [testNumber, label] of [...tests].sort((a, b) => a[0] - b[0])) {
    const within = perWafer.flatMap(m => { const t = m.get(testNumber); return t && Number.isFinite(t.stddev) ? [t.stddev ** 2] : []; });
    const sd = within.length ? Math.sqrt(within.reduce((a, b) => a + b, 0) / within.length) : NaN;
    if (sd > 0) measures.push({ testNumber, label, values: perWafer.map(m => m.get(testNumber)?.mean), scale: sd });
  }
  measures.push({ testNumber: NaN, label: 'Yield', values: yields, scale: 1, scope: dies });
  // The lot's weakest ring, wafer by wafer: a pattern that belongs to a group (clusters on one tester's wafers) is a
  // sharper contrast in the ring it lies in than in the wafer's whole yield, which the rest of the wafer dilutes.
  const weakest = [...(lot.stats.regionYield?.ring ?? [])].sort((a, b) => a.yieldPercent - b.yieldPercent)[0];
  if (weakest && wafers.length > 0) {
    const values = wafers.map(w => { const r = w.summary.stats.regionYield?.ring?.find(x => x.key === weakest.key); return r ? r.yieldPercent / 100 : undefined; });
    if (values.every(v => v !== undefined)) {
      const scope = wafers.map(w => w.summary.stats.regionYield?.ring?.find(x => x.key === weakest.key)?.n ?? 0);
      measures.push({ testNumber: NaN, label: `${weakest.label} pass rate`, values, scale: 1, region: weakest.label, regionValue: ringPlotValue(parseRegionKey(weakest.key).ring!), scope });
    }
  }
  for (const m of measures) {
    for (const { partition, used, fitted, allowedFor: allowed } of adjustedFits(m.values, partitions)) {
      const part = partition.id, keys = partition.keys;
      if (!fitted) continue;
      const best = furthest(fitted.byGroup, i => used[i]!, m.scale,
        (group, idx, d, higher) => ({ part, keys, testNumber: m.testNumber, label: m.label, group, members: idx, groupWafers: idx.length,
          groupDies: idx.reduce((n, i) => n + dies[i], 0), d, higher, p: fitted!.p, ...(m.region ? { region: m.region, regionValue: m.regionValue } : {}), ...(allowed ? { allowedFor: allowed } : {}) }));
      if (!best) continue;
      const inside = best.members.map(i => used[i]!);
      const rest = [...fitted.byGroup].filter(([g]) => g !== best.group).flatMap(([, ix]) => ix.map(i => used[i]!));
      if (m.scope) {
        const covered = (ix: number[]) => ix.reduce((n, i) => n + m.scope![i], 0);
        const others = [...fitted.byGroup].filter(([g]) => g !== best.group).flatMap(([, ix]) => ix);
        best.lost = (best.higher ? covered(others) : covered(best.members)) * Math.abs(best.d);
      }
      best.separated = minOf(inside) > maxOf(rest) || maxOf(inside) < minOf(rest);
      if (Number.isNaN(m.testNumber)) {
        // What a yield gap is made of (a ring's gap is named by its ring): the fail bin whose share differs most the same way.
        if (passBins && !m.region) {
          let top = 0;
          const bins = new Set(binShares.flatMap(x => x ? [...x.keys()] : []));
          const rest = wafers.map((_, i) => i).filter(i => !best.members.includes(i) && yields[i] !== undefined);
          for (const bin of bins) {
            if (passBins.includes(bin)) continue;
            const share = (ix: number[]) => ix.reduce((a, i) => a + (binShares[i]?.get(bin) ?? 0), 0) / Math.max(1, ix.length);
            const gap = (share(best.members) - share(rest)) * (best.higher ? -1 : 1);
            if (gap > top) { top = gap; best.bin = bin; }
          }
        }
        yieldCandidates.push(best);
      } else candidates.push(best);
    }
  }
  const q = benjaminiHochberg([...candidates, ...yieldCandidates].map(c => c.p));
  const qOf = (i: number) => q[i];
  // Per set of groups, the tests whose groups differ.
  const byPart = new Map<string, Array<{ c: Candidate; q: number; weight: number }>>();
  candidates.forEach((c, i) => {
    const weight = c.groupDies * shiftWeight(c.d);
    if (qOf(i) >= GROUP_Q || weight === 0) return;
    (byPart.get(c.part) ?? byPart.set(c.part, []).get(c.part)!).push({ c, q: qOf(i), weight });
  });
  const compared = [...new Set([...candidates, ...yieldCandidates].flatMap(c => c.keys))].map(k => attributeLabel(k, attributes));
  const labelsOf = (keys: readonly string[]) => joinNames(keys.map(k => attributeLabel(k, attributes)));
  /** The group as the reader names it: the first field's value, and the tied fields' values for the same wafers. */
  const groupName = (c: Candidate): string => {
    const first = `${attributeLabel(c.keys[0], attributes)} ${c.group}`;
    if (c.keys.length === 1) return first;
    const w = wafers[c.members[0]].summary.wafer as Record<string, string> | undefined;
    const others = c.keys.slice(1).map(k => `${attributeLabel(k, attributes)} ${facetValueOf(w, k, attributes) ?? ''}`.trim());
    return `${first} (${joinNames(others)} group${others.length === 1 ? 's' : ''} the same wafers)`;
  };
  const allowance = (c: Candidate): string => c.allowedFor ? `, allowing for ${labelsOf(c.allowedFor)}` : '';
  /** Said after an item about a set of groups: the other sets that nearly match it, so a reader does not take one for the other. */
  const overlapNote = (part: string): string => {
    const here = partitions.find(p => p.id === part);
    const near = here ? overlapping(here, partitions) : [];
    return near.length === 0 ? '' : `. ${near.map(n => `${labelsOf(n.partition.keys.slice(0, 1))} puts ${n.agree} of ${n.of} wafers in the same groups`).join('; ')}, so the wafers cannot fully tell ${near.length === 1 ? 'the two' : 'them'} apart`;
  };
  const otherName = (c: Candidate): string => `${attributeLabel(c.keys[0], attributes)} ${c.other!.group}`;
  const saidOf = (c: Candidate): string => c.other
    ? `${c.label} is ${c.higher ? 'higher' : 'lower'} on ${groupName(c)} than on ${otherName(c)} (${c.groupWafers} and ${c.other.wafers} wafers)`
    : `${c.label} is ${c.higher ? 'higher' : 'lower'} on ${groupName(c)} (${c.groupWafers} of ${wafers.length} wafers) than on the other wafers`;
  const items = [...byPart].map(([part, list]) => {
    // Largest shift first, so the one said as the largest is; the weight caps at 2σ, so it cannot order the shifts above it.
    list.sort((a, b) => Math.abs(b.c.d) - Math.abs(a.c.d) || b.weight - a.weight || a.c.testNumber - b.c.testNumber);
    const weight = list.reduce((m, x) => Math.max(m, x.weight), 0);
    const keys = list[0].c.keys, key = keys[0];
    const field = labelsOf(keys);
    const [lead, ...rest] = list;
    const c = lead.c;
    const said = `${saidOf(c)}: a shift of ${sigma(c.d)}${allowance(c)}`;
    // A field that moves many tests (corners, by design) is one item: its strongest test leads, the next two are named,
    // the rest counted, so one field never fills the list.
    const named = rest.slice(0, 2).map(({ c: o }) => `${o.label} ${o.higher ? 'higher' : 'lower'} on ${o.keys.length > 1 ? attributeLabel(o.keys[0], attributes) + ' ' : ''}${o.group} (${sigma(o.d)})`);
    const more = rest.length - named.length;
    const n = list.length;
    const text = (n === 1
      ? `${said}, more than wafer-to-wafer variation explains (q ${formatP(lead.q)})`
      : `${n} tests differ by ${field}. Largest: ${said}, more than wafer-to-wafer variation explains (q ${formatP(lead.q)}); next: ${named.join(', ')}${more > 0 ? `, and ${more} more` : ''}`) + overlapNote(part);
    const item = signalItem({
      affected: weight, movesValues: true, measure: sigma(c.d), severity: lead.q < 0.001 ? 'unusual' : 'notable',
      text, reason: n === 1 ? said : `${n} tests differ by ${field}. Largest: ${said}`,
      brief: n === 1 ? `${field} ${c.group}: ${c.label} ${c.higher ? 'higher' : 'lower'}` : `${field}: ${n} tests differ; largest ${c.label}, ${c.higher ? 'higher' : 'lower'} on ${c.group}`,
      subject: field, target: { kind: 'test', testNumber: c.testNumber }, testNumbers: list.map(x => x.c.testNumber),
      // Each wafer one value, as the comparison counts them (the dies of a wafer are not independent). Several tests: a grid
      // of the field's values by the field's tests, each test rescaled so they share one colour key, below average to above.
      chart: n > 1
        ? { chart: 'heatmap', level: 'wafer', aggregate: 'mean', normalize: 'zscore', fields: { x: { meta: key }, y: { tests: list.slice(0, MAX_SET_TESTS).map(x => x.c.testNumber) } } }
        : { chart: 'box', level: 'wafer', aggregate: 'mean', fields: { x: { meta: key }, y: testField(c.testNumber), color: { meta: key } } },
    });
    // Every one of its tests, largest shift first, each with the group it differs on: shown on the map as the test's values
    // with that group's wafers outlined. The first is the item's own.
    item.chips = list.map(({ c: o }) => ({
      label: `${o.label} ${o.higher ? 'higher' : 'lower'} on ${o.keys.length > 1 ? attributeLabel(o.keys[0], attributes) + ' ' : ''}${o.group}, ${sigma(o.d)}`,
      target: { kind: 'test', testNumber: o.testNumber } as SynthesisTarget,
      waferIndices: o.members.map(i => wafers[i].waferIndex),
    }));
    return item;
  });
  // Per set of groups, the yield when its groups differ.
  yieldCandidates.forEach((c, j) => {
    const qy = qOf(candidates.length + j), weight = c.lost ?? c.groupDies * Math.abs(c.d);
    if (qy >= GROUP_Q || Math.abs(c.d) < MIN_GROUP_YIELD_GAP) return;
    const field = labelsOf(c.keys);
    const gap = `${(Math.abs(c.d) * 100).toFixed(1)} points`;
    const made = `${c.bin !== undefined ? `, mostly in hard bin ${c.bin}` : ''}${allowance(c)}`;
    const said = c.other
      ? `${c.label} is ${gap} ${c.higher ? 'higher' : 'lower'} on ${groupName(c)} than on ${otherName(c)} (${c.groupWafers} and ${c.other.wafers} wafers)`
      : `${c.label} is ${gap} ${c.higher ? 'higher' : 'lower'} on ${groupName(c)} (${c.groupWafers} of ${wafers.length} wafers) than on the other wafers`;
    items.push(signalItem({
      affected: weight, measure: gap, severity: qy < 0.001 ? 'unusual' : 'notable',
      text: `${said}${made}, more than wafer-to-wafer variation explains (q ${formatP(qy)})${overlapNote(c.part)}`, reason: `${said}${made}`,
      brief: `${field} ${c.group}: ${c.region ? 'ring pass rate' : 'yield'} ${c.higher ? 'higher' : 'lower'}`, subject: field,
      target: { kind: 'group', field: c.keys[0], fields: c.keys, waferIndices: c.members.map(i => wafers[i].waferIndex) }, testNumbers: [],
      chart: { chart: 'bar', fields: { x: { meta: c.keys[0] }, y: { builtin: 'yield' }, color: { meta: c.keys[0] } }, valueLabels: true,
        ...(c.region ? { where: { conditions: [{ field: { builtin: 'ring' }, values: [c.regionValue ?? c.region] }] } } : {}) },
    }));
  });

  // Possible, not confirmed: groups that no wafer of overlaps on two or more measures, with a gap that matters, which the
  // correction for the number of comparisons cannot confirm at this many wafers (four against four cannot have an exact p
  // below 0.014, so no correction over a few dozen comparisons can pass it). Raw p, separation, size and agreement are all
  // required, and a set of groups that already has a confirmed item is not listed again.
  const totalDies = dies.reduce((a, b) => a + b, 0);
  const confirmedParts = new Set<string>([
    ...candidates.filter((c, i) => qOf(i) < GROUP_Q && c.groupDies * shiftWeight(c.d) > 0).map(c => c.part),
    ...yieldCandidates.filter((c, j) => qOf(candidates.length + j) < GROUP_Q && Math.abs(c.d) >= MIN_GROUP_YIELD_GAP).map(c => c.part),
  ]);
  const pool: Candidate[] = [
    ...candidates.filter(c => Math.abs(c.d) >= POSSIBLE_MIN_SD),
    ...yieldCandidates.filter(c => (c.lost ?? 0) >= Math.min(MIN_SHARE_OF_DIES * totalDies, ...lossDies.map(l => MIN_ATTRIBUTION * l))),
  ].filter(c => c.separated && c.p < POSSIBLE_RAW_P && !confirmedParts.has(c.part));
  const byGroup = new Map<string, Candidate[]>();
  for (const c of pool) (byGroup.get(`${c.part}|${c.group}`) ?? byGroup.set(`${c.part}|${c.group}`, []).get(`${c.part}|${c.group}`)!).push(c);
  const possible: SynthesisItem[] = [];
  const comparisons = candidates.length + yieldCandidates.length;
  for (const list of byGroup.values()) {
    // Yield and a ring's pass rate are one quantity: they must agree on which way, and a test counts on its own.
    const lead = list.find(c => Number.isNaN(c.testNumber));
    const agreeing = list.filter(c => !Number.isNaN(c.testNumber) || !lead || c.higher === lead.higher);
    if (agreeing.length < 2) continue;
    const c = agreeing[0];
    const phrase = (x: Candidate): string => Number.isNaN(x.testNumber)
      ? `${x.label} ${x.higher ? 'higher' : 'lower'} by ${(Math.abs(x.d) * 100).toFixed(1)} points`
      : `${x.label} ${x.higher ? 'higher' : 'lower'} (${sigma(x.d)})`;
    const against = c.other ? `than on ${otherName(c)} (${c.groupWafers} and ${c.other.wafers} wafers)` : `than on the other wafers (${c.groupWafers} of ${wafers.length})`;
    const said = `${groupName(c)}: ${agreeing.map(phrase).join('; ')} ${against}`;
    const field = labelsOf(c.keys);
    const lostDies = agreeing.reduce((m, x) => Math.max(m, x.lost ?? 0), 0);
    const item = signalItem({
      affected: lostDies, measure: `${agreeing.length} measures`, severity: 'info',
      text: `Possibly ${said}. No wafer of the group overlaps the others on ${agreeing.length === 2 ? 'either' : `any of ${agreeing.length}`}, but the sample is too small to confirm it once ${comparisons} comparisons are allowed for`,
      reason: `Possibly ${said}`, brief: `${field} ${c.group}: possible, not confirmed`, subject: field,
      target: { kind: 'group', field: c.keys[0], fields: c.keys, waferIndices: c.members.map(i => wafers[i].waferIndex) }, testNumbers: agreeing.filter(x => !Number.isNaN(x.testNumber)).map(x => x.testNumber),
      chart: { chart: 'bar', fields: { x: { meta: c.keys[0] }, y: { builtin: 'yield' }, color: { meta: c.keys[0] } }, valueLabels: true },
    });
    possible.push(item);
  }
  possible.sort((a, b) => b.affected - a.affected);
  return { items, compared, possible: possible.slice(0, MAX_POSSIBLE) };
}

/**
 * A bar of wafers drawn with Group by on takes the group's colours, and the wafers sit under their group on a second level
 * of the X axis: a pattern that belongs to a group (both low wafers are SS) shows as a colour, and the legend switches
 * groups on and off. With no grouping, or any other chart, it is returned as specified.
 */
export function groupColouredChart(chart: Omit<PlotSpec, 'id'>, grouped: boolean): Omit<PlotSpec, 'id'> {
  const x = chart.fields?.x, color = chart.fields?.color;
  if (!grouped || chart.chart !== 'bar' || !x || Array.isArray(x) || !('builtin' in x) || x.builtin !== 'wafer' || !color || !('none' in color)) return chart;
  return { ...chart, fields: { ...chart.fields, x: [{ slot: 'groupBy' }, { builtin: 'wafer' }] as unknown as PlotField[], color: { follow: 'groupBy' } } };
}

/** Dies outside a test's limits but binned as passing: the limits and the test program disagree about them. */
function passingFailItems(passingFails: readonly TestLoss[]): SynthesisItem[] {
  return passingFails.map(t => countItem(signalItem({
    affected: t.passingDies, measure: '', severity: 'notable',
    text: `${t.label} ${t.plainVerb} on ${plural(t.passingDies, 'die')} binned as passing`,
    brief: `${t.label}: ${count(t.passingDies)} dies out of limits, binned passing`, subject: t.label,
    target: t.item.target, testNumbers: [t.testNumber], chart: histogramOf(t.testNumber),
  })));
}

/** Marks an item as a count against limits ({@link COUNTS}). */
function countItem(it: SynthesisItem): SynthesisItem {
  COUNTS.add(it);
  return it;
}

function headlineOf(summary: StatsSummary | LotStatsSummary, ctx: SynthesisContext): string {
  const pass = ctx.passBins && ctx.passBins.length > 0 ? `; pass ${passBinsLabel([ctx.passBins])}` : '';
  if (summary.level === 'wafer') {
    const y = summary.stats.yieldPercent;
    if (y === null || y === undefined) return `${count(summary.stats.totalDies)} dies, no bin data to judge yield by.`;
    return `Yield ${y.toFixed(1)}% (${count(summary.stats.totalDies)} dies${pass}).`;
  }
  const ys = summary.lotYieldSeries.map(p => p.yieldPercent).filter((v): v is number => typeof v === 'number');
  const lotYield = summary.stats.yield;
  if (ys.length === 0 || !lotYield) return `${plural(summary.stats.waferCount, 'wafer')}, no bin data to judge yield by.`;
  const dies = summary.perWafer.reduce((n, w) => n + w.summary.stats.totalDies, 0);
  // The lot's yield is its passing dies over its tested dies (`stats.yield`); the range is the wafers' own yields.
  const [lo, hi] = [minOf(ys).toFixed(1), maxOf(ys).toFixed(1)];
  const range = lo !== hi ? `, wafers ${lo}–${hi}%` : '';
  return `Yield ${lotYield.yieldPercent.toFixed(1)}% (${plural(ys.length, 'wafer')}, ${count(dies)} dies${pass})${range}.`;
}

/** What was compared. Read from the summary, so it never claims more than the analysis shows it did. */
function checkedLine(summary: StatsSummary | LotStatsSummary, shown: Set<string>, groupFields: readonly string[] = []): string {
  const parts: string[] = [];
  const tests = summary.level === 'wafer'
    ? summary.stats.testsConsidered.length
    : new Set(summary.perWafer.flatMap(w => w.summary.stats.testsConsidered)).size;
  const hbins = summary.level === 'wafer'
    ? summary.stats.hardBinsConsidered.length
    : new Set(summary.perWafer.flatMap(w => w.summary.stats.hardBinsConsidered)).size;
  // When the test-value analysis was skipped only the limit checks ran over the
  // tests, and when it was off not even those, so the count must not read as
  // "every test's values were compared".
  const state = summary.stats.testValueAnalysis?.state;
  if (tests > 0 && state !== 'off') parts.push(plural(tests, 'test') + (state === 'skipped' ? ' (against their limits only)' : ''));
  if (hbins > 0) parts.push(plural(hbins, 'hard bin'));
  parts.push('the ring, quadrant and sector regions');
  if (summary.level === 'lot' && summary.stats.waferCount >= 3) {
    const outliers = summary.findings.filter(isOutlierWafer);
    parts.push(outliers.length === 0 ? 'wafer-to-wafer yield (no outlier wafers)' : `wafer-to-wafer yield (${plural(outliers.length, 'outlier wafer')})`);
    if (summary.stats.waferCount >= DRIFT_MIN_WAFERS) parts.push('the yield trend across the wafers (input order)');
    if (groupFields.length) parts.push(`the tests between the groups of ${groupFields.join(', ')} (each wafer one value)`);
  }
  // What the list leaves out is only findings of low strength (every other one is an item, an item's evidence or a small
  // item), and the full report lists them.
  const rest = visibleFindings(summary.findings).filter(f => !shown.has(f.id)).length;
  const tail = rest > 0 ? ` ${plural(rest, 'finding')} of low strength ${rest === 1 ? 'is' : 'are'} not listed here.` : ' Nothing else was found.';
  return `Compared: ${parts.join(', ')}.${tail}`;
}

/**
 * The summary a synthesis is written from. A lot of one wafer is that wafer: the lot's own findings need
 * a signal to recur on two wafers, so on one they are always empty and the lot would read as clean while
 * its only wafer is not. Surfaces resolve an item's finding ids against this summary's findings.
 */
export function synthesisSource(summary: StatsSummary | LotStatsSummary): StatsSummary | LotStatsSummary {
  return summary.level === 'lot' && summary.perWafer.length === 1 ? summary.perWafer[0].summary : summary;
}

/**
 * Built syntheses by summary, then by the options that shape one. The summary panel, Insights and the report each ask for
 * the same synthesis of the same summary, and building it costs about a second on a lot of 266,000 dies, so a later
 * request for one already built is answered from here. Keyed on the summary object, so it goes with it, and on the
 * options by their content (the pass bins and the attributes), so a change to either builds again.
 */
const synthesisCache = new WeakMap<StatsSummary | LotStatsSummary, Map<string, { findings: readonly StatsFinding[]; synthesis: Synthesis }>>();

/**
 * The synthesis for a wafer or a lot: a headline, up to three loss items ranked by dies
 * lost, and a line saying what was compared. The result is shared between callers, so it is frozen.
 */
export function buildSynthesis(input: StatsSummary | LotStatsSummary, ctx: SynthesisContext = {}): Synthesis {
  const key = `${ctx.passBins?.join(',') ?? '-'}|${ctx.attributes ? JSON.stringify(ctx.attributes) : '-'}`;
  let byOptions = synthesisCache.get(input);
  if (!byOptions) synthesisCache.set(input, byOptions = new Map());
  const cached = byOptions.get(key);
  // The findings are what a synthesis is built from, so an entry holds only while they are the same ones: a summary whose
  // findings were added to, removed or replaced after the first build is built again.
  const findings = input.findings;
  if (cached && cached.findings.length === findings.length && cached.findings.every((f, i) => f === findings[i])) return cached.synthesis;
  const built = computeSynthesis(input, ctx);
  Object.freeze(built.items);
  built.items.forEach(Object.freeze);
  if (built.possible) { built.possible.forEach(Object.freeze); Object.freeze(built.possible); }
  if (built.small) { built.small.forEach(Object.freeze); Object.freeze(built.small); }
  Object.freeze(built.lowStrengthIds);
  if (built.also) { Object.freeze(built.also.items); built.also.items.forEach(Object.freeze); Object.freeze(built.also); }
  byOptions.set(key, { findings: [...findings], synthesis: Object.freeze(built) });
  return built;
}

// ── Evidence and the small band ─────────────────────────────────────────────────

/** The findings a list is made from: every finding but those another has absorbed (a merged hard and soft bin twin). */
function visibleFindings(findings: readonly StatsFinding[] = []): StatsFinding[] {
  const absorbed = new Set(findings.flatMap(f => f.absorbedIds ?? []));
  return findings.filter(f => !absorbed.has(f.id));
}

const SEVERITY_RANK: Record<StatsSeverity, number> = { unusual: 0, notable: 1, info: 2 };
/** Strongest first, then the larger; ties in the order the analysis gave them. */
const byStrength = (a: StatsFinding, b: StatsFinding): number =>
  SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || shortfall(b) * (diesIn(b) ?? 0) - shortfall(a) * (diesIn(a) ?? 0);

/** How specific an explanation a finding is, lower first: a shape, then a spot, then a region seen as a ring or quadrant. */
const SPECIFIC_RANK = (f: StatsFinding): number =>
  f.comparison.family === 'spatial-pattern' ? 0 : f.comparison.family === 'cluster' || f.comparison.family === 'edge-arc' ? 1 : 2;

/** What a finding is about, whatever its region: the same bin or test in two regions is the same failure seen twice. */
const variableKey = (f: StatsFinding): string => `${f.level}|${f.variable.kind}|${f.variable.bin ?? ''}|${f.variable.index ?? ''}`;

/**
 * Gives each item its evidence ({@link SynthesisItem.evidenceIds}) and strength, and returns the findings no item holds.
 * A finding belongs to the item holding most of its dies when that is at least half of them (`SHARED_DIES`), or when it is
 * about the same bin or test as one of the item's findings and shares any dies with it (a bin's rise seen by a ring and by
 * a quadrant), or is about the same bin or test in the opposite direction (where a bin rises in one ring it reads lower in
 * the others, which are compared with a rest of the wafer that holds the rise). A finding a member explains
 * (`relatedIds`) goes with it.
 */
function attachEvidence(items: SynthesisItem[], findings: readonly StatsFinding[]): StatsFinding[] {
  const byId = new Map(findings.map(f => [f.id, f]));
  const sets = new Map(findings.map(f => [f.id, dieKeySet(f)]));
  const owner = new Map<string, number>();
  items.forEach((it, i) => { for (const id of it.findingIds) if (byId.has(id) && !owner.has(id)) owner.set(id, i); });
  const itemDies = items.map(it => {
    const dies = new Set<string>();
    for (const id of it.findingIds) for (const k of sets.get(id) ?? []) dies.add(k);
    return dies;
  });
  const itemVariables = items.map(it => new Set(it.findingIds.map(id => byId.get(id)).filter((f): f is StatsFinding => !!f).map(variableKey)));
  const itemDirections = items.map(it => new Set(it.findingIds.map(id => byId.get(id)).filter((f): f is StatsFinding => !!f)
    .map(f => `${variableKey(f)}|${f.effect.direction}`)));
  const opposite = (d: string): string => (d === 'higher' ? 'lower' : d === 'lower' ? 'higher' : d);
  for (const f of findings) {
    if (owner.has(f.id)) continue;
    const dies = sets.get(f.id)!;
    let best = -1, bestShared = 0;
    if (dies.size > 0) itemDies.forEach((held, i) => {
      let shared = 0;
      for (const k of dies) if (held.has(k)) shared++;
      const belongs = shared >= SHARED_DIES * dies.size || (shared > 0 && itemVariables[i].has(variableKey(f)));
      if (belongs && shared > bestShared) { best = i; bestShared = shared; }
    });
    // The mirror of an item: the same bin or test the other way, in regions that hold none of its dies.
    if (best < 0) best = itemDirections.findIndex(d => d.has(`${variableKey(f)}|${opposite(f.effect.direction)}`));
    if (best >= 0) owner.set(f.id, best);
  }
  // What a held finding explains is held with it; repeated, so a pattern's cluster brings the rows the cluster explains.
  for (let changed = true; changed;) {
    changed = false;
    for (const f of findings) {
      const i = owner.get(f.id);
      if (i === undefined) continue;
      for (const r of f.relatedIds ?? []) if (byId.has(r) && !owner.has(r)) { owner.set(r, i); changed = true; }
    }
  }
  items.forEach((it, i) => {
    const evidence = findings.filter(f => owner.get(f.id) === i).sort(byStrength);
    it.evidenceIds = evidence.map(f => f.id);
    if (COUNTS.has(it) && evidence.length === 0) { delete it.strength; return; }
    const strongest = evidence.reduce((m, f) => (SEVERITY_RANK[f.severity] < SEVERITY_RANK[m] ? f.severity : m),
      COUNTS.has(it) ? 'info' as StatsSeverity : it.severity);
    it.strength = strengthOf(strongest);
  });
  return findings.filter(f => !owner.has(f.id));
}

/** The plot field a finding's own variable is drawn as, for a small item's chart. */
function variableField(f: StatsFinding): PlotField {
  if (f.variable.kind === 'test' && f.variable.index !== undefined) return testField(f.variable.index);
  return { builtin: 'yield' };
}

/**
 * One item of the small band: a group of findings on the same dies, led by the strongest. Its sentence is the lead's,
 * and says how many more findings stand on the same dies; its chart draws the lead's variable by the lead's kind of region.
 */
function smallItem(group: StatsFinding[], total: number, target?: SynthesisTarget, prefix = '',
  waferDies?: (waferIndex: number) => number | undefined): SynthesisItem {
  if (group.length > 1 && group.every(f => f.comparison.family === 'test-site' && siteIsWorse(f))) return siteItem(group, total, target, prefix);
  const sorted = [...group].sort(byStrength);
  // The most specific explanation leads, whatever its strength: a pattern names the shape, a cluster or an arc the spot,
  // and the region findings on the same dies are what they look like from a ring or a quadrant.
  const lead = [...sorted].sort((a, b) => SPECIFIC_RANK(a) - SPECIFIC_RANK(b))[0];
  const rest = sorted.filter(f => f !== lead);
  const more = rest.length;
  // Only a rate (a pass rate, a bin's share, a test's fail rate) costs dies: its difference is a fraction of the region's
  // dies. A shift in a test's values is in the test's units, and costs none.
  const repeated = lead.stats.method === 'wafer-finding-frequency';
  // A near-full wafer has lost most of its dies, which is a cost: its failing dies (on a lot, those of each such wafer). A shape
  // seen on several wafers (an edge ring, a cluster) stays a count of wafers: its dies hold the wafer's ordinary fails
  // too, so they are not all its cost.
  const nearFull = lead.comparison.family === 'spatial-pattern' && lead.comparison.left === PATTERN_LABELS['near-full'];
  // A low wafer of a lot costs its shortfall against the lot on its own dies: "21 points lower" on 593 dies is ~125 dies.
  const lowWafer = lead.level !== 'wafer' && lead.comparison.family === 'wafer' && lead.variable.kind === 'yield'
    && lead.effect.direction === 'lower' && 'waferIndices' in lead.highlight && lead.highlight.waferIndices?.length === 1
    ? waferDies?.(lead.highlight.waferIndices[0]) : undefined;
  // A shape other than near-full (a scratch, a cluster) is not costed: its highlight holds every failing die of the wafer,
  // so a cost from it would count the wafer's ordinary fails as the shape's. Its size is its own description ("a line 26
  // dies long"), and Worth a look lists it for what it is, not for what it costs (`isShapeItem`).
  const lost = nearFull ? dieKeySet(lead).size : lowWafer !== undefined ? shortfall(lead) * lowWafer
    : repeated ? 0 : isProportionFinding(lead) ? diesLostBy(lead) : 0;
  // A shape is known by the finding's family; a wafer's own description of it is the finding's `detail`.
  const isShape = lead.comparison.family === 'spatial-pattern' && !nearFull;
  const described = isShape ? lead.detail : undefined;
  const delta = lead.effect.absoluteDelta;
  const measure = repeated
    ? `${lead.stats.sampleSizeLeft}/${lead.stats.sampleSizeLeft + (lead.stats.sampleSizeRight ?? 0)} wafers`
    : lead.comparison.family === 'cluster' || lead.comparison.family === 'spatial-pattern' || lead.comparison.family === 'edge-arc'
      ? plural(diesIn(lead) ?? lead.stats.sampleSizeLeft, 'die')
      : delta !== undefined && Math.abs(delta) <= 1 ? `${points(Math.abs(delta))} points` : '';
  const measureSaid = described ?? measure;
  const text = `${prefix}${plainBinTerms(lead.summary)}${more > 0 ? `. ${plural(more, 'more finding')} on the same dies` : ''}`;
  const name = nameOf(lead);
  const brief = lead.comparison.family === 'spatial-pattern' ? `${prefix}${lead.variable.label} pattern`
    : lead.comparison.family === 'cluster' ? `${prefix}${subjectOf(lead)}`
    : `${prefix}${subjectOf(lead)}: ${/^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name} ${lead.effect.direction}`;
  const isTest = lead.variable.kind === 'test' && lead.variable.index !== undefined;
  return {
    kind: lost > 0 ? 'loss' : 'signal',
    impact: impactTier(total > 0 ? lost / total : 0, 0),
    shareOfDies: total > 0 ? lost / total : 0,
    diesLost: lost,
    affected: lost,
    measure: measureSaid,
    ...(isShape ? { shape: true as const } : {}),
    severity: lead.severity,
    text, reason: text, brief,
    subject: `${prefix}${subjectOf(lead)}`,
    target: target ?? findingTarget(lead),
    chips: [],
    findingIds: [lead, ...rest].map(f => f.id),
    category: UNSORTED, evidenceIds: [lead, ...rest].map(f => f.id),
    strength: strengthOf(sorted[0].severity),
    testNumbers: isTest ? [lead.variable.index!] : [],
    chart: isTest
      ? { chart: 'box', fields: { x: regionField(lead), y: testField(lead.variable.index!), color: { none: true } }, axes: { y: { references: [{ stat: 'median' }] } } }
      : rateBars(regionField(lead), variableField(lead)),
  };
}

/**
 * One test site's findings as one item: every test the site fails more often than the others, costed by all of them
 * (each test's excess fails on the site's dies), so a weak contact that shows on two tests reads as one problem of
 * its full size. Its chart is the tests' pass rates by site.
 */
/** A site finding that says the site does worse: a lower pass rate or yield, or a higher fail rate or fail bin share. */
function siteIsWorse(f: StatsFinding): boolean {
  const lowerIsWorse = f.variable.kind === 'functionalTest' || f.variable.kind === 'yield' || /pass rate/i.test(f.variable.label);
  return f.effect.direction === (lowerIsWorse ? 'lower' : 'higher');
}

function siteItem(group: StatsFinding[], total: number, target: SynthesisTarget | undefined, prefix: string): SynthesisItem {
  // What the site fails, said once: its tests; a bin only when no test explains it, and a hard bin over its soft bins.
  const tests = group.filter(f => f.variable.kind === 'functionalTest' || f.variable.kind === 'test');
  const bins = group.filter(f => f.variable.kind === 'hardBin');
  const said = tests.length ? tests : bins.length ? bins : group;
  const sorted = [...said].sort((a, b) => diesLostBy(b) - diesLostBy(a));
  const lead = sorted[0];
  const site = String(lead.comparison.left ?? subjectOf(lead));
  // The tests by name: "io_loopback", not its measure ("io_loopback pass rate"), which the sentence says once.
  const names = sorted.map(f => nameOf(f).replace(/ (pass rate|limit fail rate|fail rate)$/i, ''));
  const lost = sorted.reduce((n, f) => n + (isProportionFinding(f) ? diesLostBy(f) : 0), 0);
  const text = `${prefix}${site} fails ${joinNames(names)} more often than the other sites: ${sorted.map(f => plainBinTerms(f.summary)).join('; ')}`;
  const testNumbers = sorted.flatMap(f => (f.variable.index !== undefined ? [f.variable.index] : []));
  return {
    kind: lost > 0 ? 'loss' : 'signal',
    impact: impactTier(total > 0 ? lost / total : 0, 0),
    shareOfDies: total > 0 ? lost / total : 0,
    diesLost: lost, affected: lost,
    measure: plural(lost, 'die'),
    severity: [...group].sort(byStrength)[0].severity,
    text, reason: `${prefix}${site} fails ${joinNames(names)} more often than the other sites.`,
    brief: `${prefix}${site} fails ${joinNames(names)} more often`,
    subject: `${prefix}${site}`,
    target: target ?? findingTarget(lead),
    chips: sorted.map((f, i) => ({ label: names[i], target: findingTarget(f) })),
    findingIds: sorted.map(f => f.id), evidenceIds: [...sorted, ...group.filter(f => !sorted.includes(f))].map(f => f.id),
    category: UNSORTED,
    strength: strengthOf([...group].sort(byStrength)[0].severity),
    testNumbers,
    chart: testNumbers.length >= 2
      ? { chart: 'heatmap', fields: { x: { builtin: 'site' }, y: { tests: testNumbers, passRate: true } }, aggregate: 'mean' }
      : rateBars(regionField(lead), variableField(lead)),
  };
}

/** Groups findings by shared dies (half of the smaller), joined through what they explain. */
function groupByDies(findings: StatsFinding[]): StatsFinding[][] {
  const parent = findings.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const sets = findings.map(dieKeySet);
  const index = new Map(findings.map((f, i) => [f.id, i]));
  for (let a = 0; a < findings.length; a++) {
    for (const r of findings[a].relatedIds ?? []) { const b = index.get(r); if (b !== undefined) parent[find(a)] = find(b); }
    for (let b = a + 1; b < findings.length; b++) {
      const small = sets[a].size <= sets[b].size ? sets[a] : sets[b];
      const large = small === sets[a] ? sets[b] : sets[a];
      if (small.size === 0) continue;
      let shared = 0;
      for (const k of small) if (large.has(k)) shared++;
      if (shared >= SHARED_DIES * small.size) parent[find(a)] = find(b);
    }
  }
  const groups = new Map<number, StatsFinding[]>();
  findings.forEach((f, i) => { const root = find(i); (groups.get(root) ?? groups.set(root, []).get(root)!).push(f); });
  return [...groups.values()];
}

/**
 * The small band: findings of strength high or medium no item holds, grouped by shared dies; on a lot, also each wafer's
 * strength-high findings that no lot finding stands on (a defect on one wafer, which needs two wafers to become a lot
 * finding). Strongest first, then the larger.
 */
function smallBand(left: StatsFinding[], summary: StatsSummary | LotStatsSummary, total: number): SynthesisItem[] {
  const strong = left.filter(f => f.severity !== 'info');
  // A site's findings are one item, whatever dies they fail on: the site is the cause they share.
  const bySite = new Map<string, StatsFinding[]>();
  for (const f of strong) if (f.comparison.family === 'test-site') {
    const key = `${f.level}|${f.comparison.left}|${siteIsWorse(f) ? 'worse' : 'better'}`;
    (bySite.get(key) ?? bySite.set(key, []).get(key)!).push(f);
  }
  const waferDies = (i: number): number | undefined => summary.level === 'lot'
    ? summary.perWafer.find(w => w.waferIndex === i)?.summary.stats.analyzedDies : undefined;
  const items = [
    ...groupByDies(strong.filter(f => f.comparison.family !== 'test-site')).map(g => smallItem(g, total, undefined, '', waferDies)),
    ...[...bySite.values()].map(g => smallItem(g, total)),
  ];
  if (summary.level === 'lot') {
    const lotDies = new Set<string>();
    for (const f of summary.findings ?? []) for (const k of dieKeySet(f)) lotDies.add(k);
    for (const w of summary.perWafer ?? []) {
      // A wafer's strong findings, and its shapes of medium strength too: a scratch or a cluster on one wafer (handling
      // damage, a particle) is what a lot review must not miss, and the lot cannot report it, which needs two wafers.
      const own = visibleFindings(w.summary?.findings ?? []).filter(f => f.level === 'wafer' &&
        (f.severity === 'unusual' || (f.severity === 'notable' && f.comparison.family === 'spatial-pattern')));
      // A wafer finding the lot already stands on: the lot has a finding of the same kind on the same region or pattern that
      // names this wafer, or most of its dies, on this wafer, are in a lot finding.
      const onThisWafer = (summary.findings ?? []).filter(l => 'waferIndices' in l.highlight && l.highlight.waferIndices?.includes(w.waferIndex));
      const apart = own.filter(f => {
        // Edge-ring and edge-local are one shape at lot level ("edge (edge-local on 2, edge-ring on 1)").
        const shape = (left: string) => (/^edge/i.test(left) ? 'edge' : left);
        if (onThisWafer.some(l => l.variable.kind === f.variable.kind && l.comparison.family === f.comparison.family && shape(l.comparison.left) === shape(f.comparison.left))) return false;
        // A shape stands apart unless the lot reports that shape on this wafer (above): a lot region finding marks its whole
        // region on every wafer, so a scratch crossing the edge would otherwise read as already said by the edge ring.
        if (f.comparison.family === 'spatial-pattern') return true;
        const dies = dieKeySet(f);
        if (dies.size === 0) return false;
        let shared = 0;
        for (const k of dies) if (lotDies.has(`${w.waferIndex}:${k}`)) shared++;
        return shared < SHARED_DIES * dies.size;
      });
      if (apart.length === 0) continue;
      const meta = w.summary.wafer as Record<string, unknown> | undefined;
      const name = String(meta?.waferId ?? meta?.wafer ?? `Wafer ${w.waferIndex + 1}`);
      for (const g of groupByDies(apart)) {
        const lead = [...g].sort(byStrength)[0];
        items.push(smallItem(g, total, { kind: 'wafer', waferIndex: w.waferIndex, findingId: lead.id }, `${name}: `));
      }
    }
  }
  return items.sort((a, b) => STRENGTH_RANK[a.strength ?? 'low'] - STRENGTH_RANK[b.strength ?? 'low'] || b.affected - a.affected);
}

/**
 * A wafer shape (a scratch, a cluster, an edge ring, on one wafer or repeated) of medium or high strength: a defect
 * signature the reader acts on whatever it costs, so Worth a look lists it beside the items it ranks by cost.
 */
export function isShapeItem(it: Pick<SynthesisItem, 'shape' | 'strength'>): boolean {
  return !!it.shape && (it.strength === 'high' || it.strength === 'medium');
}

/** Every item is sorted by {@link synthesisCategoryOf} once it is built; this is what it holds until then. */
const UNSORTED: SynthesisCategory = 'patterns';

/**
 * The one table that sorts items into categories, from what the item is about:
 * - a group of wafers, or a test that differs between groups (its chart drawn by a lot field): Groups of wafers;
 * - a test against its limits (failing dies, a Ppk, failing dies binned as passing): Tests outside limits;
 * - a finding: by its family. A test site: Test sites. A wafer (an outlier wafer, a trend across the wafers): Wafers.
 *   Every other family is a place on the wafer (ring, quadrant, sector, reticle position, cluster, arc, pattern);
 * - a defect on one wafer of a lot: Wafers.
 */
export function synthesisCategoryOf(
  it: Pick<SynthesisItem, 'target' | 'chart'>, familyOf: (findingId: string) => StatsComparisonFamily | undefined,
): SynthesisCategory {
  switch (it.target.kind) {
    case 'group': return 'groups';
    case 'wafer': return 'wafers';
    case 'test': return groupedByField(it) !== undefined ? 'groups' : 'tests';
    case 'finding': {
      const family = familyOf(it.target.id);
      return family === 'test-site' ? 'sites' : family === 'wafer' ? 'wafers' : 'patterns';
    }
  }
}

function computeSynthesis(input: StatsSummary | LotStatsSummary, ctx: SynthesisContext): Synthesis {
  const summary = synthesisSource(input);
  const findings = summary.findings;
  const waferCount = summary.level === 'lot' ? summary.stats.waferCount : undefined;

  const passBins = ctx.passBins;
  // Candidates: a region finding where the pass rate fell, or a fail bin rose. Both need dies to
  // be costed. A pattern finding does not stand on dies of its own; it names the region findings
  // it explains, and those are the candidates.
  const byId = new Map(findings.map(f => [f.id, f]));
  // A bin is a failure only against known pass bins. Without them (wafers judged differently) the bins
  // are left out and the items rest on yield alone. Pass bins are hard-bin numbers; they judge a soft
  // bin only when the dies carry no hard bin, when a die's verdict is its soft bin's (`diePassStatus`).
  // Otherwise a soft bin's verdict is unknown here and a rise in one is taken as a failure.
  const softJudged = (summary.level === 'wafer' ? [summary] : summary.perWafer.map(w => w.summary))
    .every(w => (w.stats.hardBinsConsidered ?? []).length === 0);
  const judgedPass = (f: StatsFinding): boolean => passBins !== undefined && isBin(f) &&
    isPassBin(f.variable.kind as 'hardBin' | 'softBin', f.variable.bin ?? NaN, passBins, !softJudged);
  const judge: BinJudgement = {
    // The only pass bin, fallen in a region, is that region's pass rate, as a yield finding is: data with
    // soft bins only has no separate yield finding, and costing its region by one fail bin undercounts it.
    // With several pass bins one of them is only a part of the pass rate.
    isPassRate: f => f.variable.kind === 'yield' || (passBins?.length === 1 && judgedPass(f)),
    isFailBin: f => passBins !== undefined && isBin(f) && !judgedPass(f),
  };
  const candidates = findings.filter(f =>
    REGION_FAMILIES.has(f.comparison.family) && diesLostBy(f) > 0 &&
    ((judge.isPassRate(f) && f.effect.direction === 'lower') ||
     (judge.isFailBin(f) && f.effect.direction === 'higher')));
  // Soft bins duplicate hard bins' dies when both exist; the hard bin speaks for them.
  const hasHard = candidates.some(f => f.variable.kind === 'hardBin');
  const costed = hasHard ? candidates.filter(f => f.variable.kind !== 'softBin') : candidates;

  const items: SynthesisItem[] = [];
  const itemDies = new Map<SynthesisItem, Set<string>>();
  const shown = new Set<string>();
  for (const group of groupBySharedDies(costed)) {
    const members = group.map(i => costed[i]);
    const item = lossItem(members, findings, waferCount, judge);
    items.push(item);
    // The dies of the region the item names: a test folded in is said to fail "in" that region, so it is
    // counted against those dies, not the arcs and clusters the item also covers.
    const lead = item.target.kind === 'finding' ? item.target.id : undefined;
    itemDies.set(item, dieKeySet(members.find(f => f.id === lead) ?? members[0]));
  }

  // A spatial pattern names the loss it explains: lead its item with the pattern, so "Edge-ring on
  // all 6 wafers" is said once, with the region figures after it. The pattern is a chip, ahead of the bins.
  for (const pattern of findings.filter(f => f.variable.kind === 'spatialPattern')) {
    const members = new Set((pattern.relatedIds ?? []).filter(id => byId.has(id)));
    const item = items.find(it => it.findingIds.some(id => members.has(id)));
    if (!item) continue;
    const seen = pattern.level === 'lot' && 'waferIndices' in pattern.highlight ? pattern.highlight.waferIndices?.length : undefined;
    const on = seen !== undefined && waferCount ? ` on ${seen}/${waferCount} wafers` : '';
    item.text = `${pattern.variable.label} pattern${on}. ${item.text}`;
    item.reason = `${pattern.variable.label} pattern${on}. ${item.reason}`;
    item.chips.unshift({ label: `${pattern.variable.label} pattern`, target: findingTarget(pattern) });
    // A finding the pattern explains that another item already holds stays with that item.
    item.findingIds.unshift(pattern.id, ...[...members].filter(id => !items.some(it => it.findingIds.includes(id))));
  }

  const total = analysedDies(summary);
  const lossTests = new Set<number>();
  const losses = testLosses(summary, lossTests);
  for (const t of losses) { countItem(t.item); t.item.routine = true; }
  const regionItems = [...items];
  const standalone = foldTests(losses, regionItems, itemDies, total);
  if (summary.level === 'lot') items.push(...outlierItems(summary));
  items.push(...standalone.map(t => t.item));

  // Signals, on the same axis: shifts (or said within the loss item on their dies), drifts, spreads too wide for
  // their limits, and dies out of limits yet binned as passing. A test that stands as its own loss item already says
  // how many of its failing dies are binned as passing.
  // (Only when that item is listed: one that costs under a yield point says nothing.)
  const alone = new Set(standalone.filter(t => total > 0 && t.item.diesLost / total >= MIN_SHARE_OF_DIES).map(t => t.testNumber));
  items.push(
    ...shiftItems(findings, [...regionItems, ...standalone.map(t => t.item)], itemDies),
    ...driftItems(findings, total),
    ...capabilityItems(summary, lossTests, total).map(it => { it.routine = true; return countItem(it); }),
    ...passingFailItems(losses.filter(t => t.passingDies > 0 && !alone.has(t.testNumber))),
  );

  // A field whose groups differ in tests is one item. One that moves a single test an item already names is said in
  // that item instead: one item per test.
  let groupFields: string[] = [];
  let possible: SynthesisItem[] = [];
  if (summary.level === 'lot') {
    const groups = groupShiftItems(summary, ctx.attributes, ctx.passBins, items.filter(it => it.kind === 'loss').map(it => it.diesLost));
    groupFields = groups.compared;
    possible = groups.possible;
    for (const g of groups.items) {
      const n = g.testNumbers[0];
      const home = g.testNumbers.length === 1
        ? items.find(it => it.target.kind === 'test' && it.target.testNumber === n) ?? items.find(it => it.testNumbers.includes(n))
        : undefined;
      if (home) home.text += `. ${g.text}`;
      else items.push(g);
    }
  }

  const failing = failingDies(summary);
  const material = items.filter(it => total > 0 && it.affected / total >= MIN_SHARE_OF_DIES);
  for (const it of material) {
    it.shareOfDies = it.affected / total;
    it.impact = impactTier(it.shareOfDies, it.kind === 'loss' && failing > 0 ? it.diesLost / failing : 0, MOVES_VALUES.has(it));
    if (!it.measure) it.measure = `${(it.shareOfDies * 100).toFixed(1)}%`;
  }
  // Largest first; ties by the first test or finding named, so the same data always lists the same order.
  const tie = (it: SynthesisItem) => `${String(it.testNumbers[0] ?? '').padStart(10, '0')}${it.findingIds[0] ?? ''}`;
  material.sort((a, b) => b.affected - a.affected || (tie(a) < tie(b) ? -1 : tie(a) > tie(b) ? 1 : 0));
  const top = material.slice(0, MAX_LOSS_ITEMS);
  const rest = material.slice(MAX_LOSS_ITEMS);
  for (const item of [...top, ...rest]) for (const id of item.findingIds) shown.add(id);

  // Every large item is listed (the panel puts the ones past the first eight behind "Show N more"): an item left out would
  // hide its findings with it.
  const also = rest.length > 0 ? { items: rest, more: 0 } : undefined;

  // Every finding is held by an item, listed in the small band, or counted as of low strength: none stands apart.
  const listed = [...top, ...rest, ...possible];
  const left = attachEvidence(listed, visibleFindings(findings));
  const small = smallBand(left, summary, total);
  for (const it of [...listed, ...small]) for (const id of it.evidenceIds) shown.add(id);
  const lowStrengthIds = left.filter(f => f.severity === 'info').map(f => f.id);

  const familyOf = (id: string) => byId.get(id)?.comparison.family;
  for (const it of [...listed, ...small]) it.category = synthesisCategoryOf(it, familyOf);

  const what = summary.level === 'lot' ? 'region, fail bin or wafer' : 'region or fail bin';
  // "Nothing stands out" would contradict the small items listed below, so then the sentence says only what is true:
  // none of them costs a yield point.
  const nothing = top.length === 0
    ? small.length > 0
      ? `No ${what} costs as much as ${points(MIN_SHARE_OF_DIES)} yield points. ${plural(small.length, 'smaller item')} ${small.length === 1 ? 'is' : 'are'} listed below.`
      : `Nothing stands out: no ${what} costs as much as ${points(MIN_SHARE_OF_DIES)} yield points.`
    : undefined;
  return {
    headline: headlineOf(summary, ctx), items: top, ...(also ? { also } : {}), ...(possible.length ? { possible } : {}),
    ...(small.length ? { small } : {}), lowStrengthIds, ...(nothing ? { nothing } : {}), checked: checkedLine(summary, shown, groupFields),
  };
}

/**
 * A stable key for an item: what it shows, the same in the panel and in Insights, so a row's Chart link finds the item's
 * card and a card's Show on map finds its row.
 */
export const synthesisKey = (it: Pick<SynthesisItem, 'target' | 'chart'>): string => {
  if (it.target.kind === 'finding') return `finding:${it.target.id}`;
  if (it.target.kind === 'group') return `group:${it.target.field}${isGroupYieldItem(it) ? '' : ':ring'}`;
  if (it.target.kind === 'wafer') return `wafer:${it.target.waferIndex}:${it.target.findingId}`;
  // A test's own item and an item about groups of wafers that leads with the same test are two items.
  const field = groupedByField(it);
  return `test:${it.target.testNumber}${field !== undefined ? `:by:${field}` : ''}`;
};

/** The lot field an item's chart is drawn by (a test by split), or undefined when it is not about groups of wafers. */
export const groupedByField = (it: Pick<SynthesisItem, 'chart'>): string | undefined => {
  const x = it.chart.fields?.x;
  return x && !Array.isArray(x) && 'meta' in x ? x.meta : undefined;
};

/**
 * Whether an item is about the wafers' yield in each group of a field, not a ring's pass rate in each (whose chart keeps to
 * that ring). Such an item is a row of What divides yield, which reads the same fields the same way, so Insights draws it there.
 */
export const isGroupYieldItem = (it: Pick<SynthesisItem, 'target' | 'chart'>): boolean =>
  it.target.kind === 'group' && !it.chart.where;

/** A compact-list row: the item in a few words, then its size (`2.4%` of the dies, `1.3σ`, `Ppk 0.62`). Plain text. */
export const synthesisRowShare = (it: SynthesisItem): string => it.measure;

/**
 * A synthesis as plain text, one line per item, for tests and for any surface that is not HTML: every item that costs or
 * moves 1% of the dies or more in rank order, then the groups too small to confirm, then the smaller items.
 */
export function synthesisText(s: Synthesis): string {
  return [
    s.headline,
    ...(s.nothing ? [s.nothing] : []),
    ...[...s.items, ...(s.also?.items ?? [])].map((it, i) => `${i + 1}. ${it.text}`),
    ...(s.possible ? ['Too few wafers to be sure (confidence: Low):', ...s.possible.map(it => `- ${it.text}`)] : []),
    ...(s.small ? ['Smaller, under 1% of the dies:', ...s.small.map(it => `- ${it.brief} (${synthesisRowShare(it)})`)] : []),
    s.checked,
  ].join('\n');
}
