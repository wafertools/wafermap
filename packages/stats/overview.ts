// Insights' Overview as figures and words: its five groups (Yield, Bins, Tests, Where, Why), the sentence each opens with,
// and the tables it shows (tests behind each bin, tests outside limits, test fail rate by site). Worked out here, once,
// for the Overview and for a presentation, so the two say and count the same.

import { diePassStatus, isYieldEligibleDie, type Die } from '../core/dies.js';
import { maxOf } from '../core/utils.js';
import { binFieldOf, isParametricTest, type TestDef } from '../renderer/buildWaferMap.js';
import { plainBinTerms } from '../renderer/fmt.js';
import { testLabel } from '../renderer/testLabel.js';
import type { TestShiftsByBin } from './binShifts.js';
import { buildCapabilityFigures } from './capability.js';
import { dieTestVerdict, type TestPassKind } from './testPassRate.js';
import type { SynthesisCategory, SynthesisItem } from './synthesis.js';

/** The Overview's groups, in its order. */
export type OverviewGroup = 'yield' | 'bins' | 'tests' | 'where' | 'why';
export const OVERVIEW_GROUPS: readonly OverviewGroup[] = ['yield', 'bins', 'tests', 'where', 'why'];
export const OVERVIEW_GROUP_LABELS: Readonly<Record<OverviewGroup, string>> = { yield: 'Yield', bins: 'Bins', tests: 'Tests', where: 'Where', why: 'Why' };

/** The group a Worth a look item belongs to: a wafer's to Yield, a pattern's and a site's to Where, a test's to Tests, a group's to Why. */
export const ITEM_GROUP: Readonly<Record<SynthesisCategory, OverviewGroup>> = { wafers: 'yield', groups: 'why', patterns: 'where', sites: 'where', tests: 'tests' };

/** One wafer's dies and pass bins, as the tables count them. */
export interface WaferDies { dies: readonly Die[]; passBins: readonly number[] }

/** A sentence a group opens with, and the level of the item it is, when it is one. */
export interface OverviewSentence { text: string; level?: 'high' | 'medium' | 'low' }

const pct = (v: number): string => `${v.toFixed(1)}%`;
const count = (n: number): string => Math.round(n).toLocaleString('en-GB');

/** The group's leading item, in Worth a look's order, as its sentence. */
function itemSentence(items: readonly SynthesisItem[], group: OverviewGroup): OverviewSentence | null {
  const top = items.find((it) => ITEM_GROUP[it.category] === group);
  return top ? { text: plainBinTerms(top.reason), level: top.impact } : null;
}

/** "Yield runs from 66.4% (W04) to 93.1% (W14).": the group's leading item when it has one, else the wafers' range. */
export function yieldSentence(items: readonly SynthesisItem[], wafers: ReadonlyArray<{ label: string; yieldPercent: number }>): OverviewSentence | null {
  const fromItem = itemSentence(items, 'yield');
  if (fromItem) return fromItem;
  const named = wafers.filter((w) => Number.isFinite(w.yieldPercent)).sort((a, b) => a.yieldPercent - b.yieldPercent);
  return named.length > 1 ? { text: `Yield runs from ${pct(named[0].yieldPercent)} (${named[0].label}) to ${pct(named[named.length - 1].yieldPercent)} (${named[named.length - 1].label}).` } : null;
}

/** "Hard bin 4 holds 56.0% of the 1,824 failing dies.": the largest fail bin's share, each die judged by its wafer's pass bins. */
export function binsSentence(wafers: readonly WaferDies[]): OverviewSentence | null {
  const field = binFieldOf(wafers.map((w) => w.dies));
  const tally = new Map<number, number>();
  let failing = 0;
  for (const w of wafers) {
    const pass = new Set(w.passBins);
    for (const d of w.dies) {
      const b = d[field];
      if (isYieldEligibleDie(d) && b !== undefined && diePassStatus(d, pass) === false) { tally.set(b, (tally.get(b) ?? 0) + 1); failing++; }
    }
  }
  const top = [...tally].sort((a, b) => b[1] - a[1])[0];
  return top && failing ? { text: `${field === 'sbin' ? 'Soft' : 'Hard'} bin ${top[0]} holds ${pct(100 * top[1] / failing)} of the ${count(failing)} failing dies.` } : null;
}

/** "3 parametric tests put dies outside limits; most, iddq_uA on 460 dies (3.1%).", from the analysis's limit yields. */
export function testsSentence(specYield: ReadonlyArray<{ label: string; failLowDies: number; failHighDies: number; totalDies: number }> | undefined): OverviewSentence | null {
  const tests = specYield ?? [];
  const worst = [...tests].sort((a, b) => (b.failLowDies + b.failHighDies) - (a.failLowDies + a.failHighDies))[0];
  const n = tests.filter((t) => t.failLowDies + t.failHighDies > 0).length;
  return worst && worst.failLowDies + worst.failHighDies > 0
    ? { text: `${n} parametric test${n === 1 ? '' : 's'} put dies outside limits; most, ${plainBinTerms(worst.label)} on ${count(worst.failLowDies + worst.failHighDies)} dies (${pct(100 * (worst.failLowDies + worst.failHighDies) / worst.totalDies)}).` }
    : null;
}

/** A shift in standard deviations: one decimal, whole numbers from ten. */
const sigmas = (v: number): string => (Math.abs(v) >= 9.95 ? count(Math.abs(v)) : Math.abs(v).toFixed(1));

/** A cell of Test shifts in each fail bin: "+2.8σ", "−2.7σ", "0.0σ". */
export function shiftText(shift: number): string {
  const text = sigmas(shift);
  return `${text === '0.0' ? '' : shift > 0 ? '+' : '−'}${text}σ`;
}

/** Tests' sentence when no test can be judged: "Hard bin 3 dies read iddq 2.8σ above passing dies." */
export function binShiftSentence(shifts: Pick<TestShiftsByBin, 'field' | 'lead'>): OverviewSentence {
  const l = shifts.lead;
  return { text: l
    ? `${shifts.field === 'sbin' ? 'Soft' : 'Hard'} bin ${l.bin} dies read ${plainBinTerms(testLabel(l.def, l.def.testNumber))} ${sigmas(l.cell.shift)}σ ${l.cell.shift > 0 ? 'above' : 'below'} passing dies.`
    : 'No fail bin differs clearly from the passing dies on any test.' };
}

/**
 * Where's sentence: its leading item, else that nothing stands out (when it has anything to show). `items` is undefined
 * when there is no analysis of these dies: then it says so, since nothing has been looked for.
 */
export function whereSentence(items: readonly SynthesisItem[] | undefined, hasCharts: boolean): OverviewSentence | null {
  return itemSentence(items ?? [], 'where')
    ?? (hasCharts ? { text: items ? 'No region, pattern or test site stands out.' : 'Regions, patterns and test sites have not been analysed.' } : null);
}

/** Why's sentence: its leading item, else that no wafer field divides yield clearly. None without an analysis (`items` undefined). */
export function whySentence(items: readonly SynthesisItem[] | undefined): OverviewSentence | null {
  return items ? itemSentence(items, 'why') ?? { text: 'No wafer field divides yield clearly.' } : null;
}

// ── Tables ─────────────────────────────────────────────────────────────────────

/** A test the tables judge, and how: by its limits (a parametric test with a limit), or by its recorded verdict (functional). */
export interface JudgedTest { def: TestDef; kind: TestPassKind }

/** The tests the Overview's tables judge: parametric tests with a limit, and functional tests. */
export function judgedTests(defs: readonly TestDef[]): JudgedTest[] {
  return defs.flatMap((def) => (isParametricTest(def)
    ? (def.limitLow !== undefined || def.limitHigh !== undefined ? [{ def, kind: 'spec' as TestPassKind }] : [])
    : [{ def, kind: 'functional' as TestPassKind }]));
}

const fails = (d: Die, t: JudgedTest): boolean => { const v = dieTestVerdict(d, t.def, t.kind); return v !== undefined && v !== 'pass'; };

/**
 * The dies each table counts, as one rule per cell, so a click on a count opens exactly the dies it counts. `pass` is the
 * die's own wafer's pass bins. Every table counts yield-eligible dies only (no partial, edge-excluded or filtered-out die);
 * `dieTestVerdict` already leaves the others out.
 */
export type TableDieRule = (d: Die, pass: ReadonlySet<number>) => boolean;

/** @internal A die of a fail bin, as the bin tables count it: eligible, binned, and failing under its wafer's pass bins. */
export const inFailBin = (d: Die, pass: ReadonlySet<number>, field: 'hbin' | 'sbin'): boolean =>
  isYieldEligibleDie(d) && d[field] !== undefined && diePassStatus(d, pass) === false;

/** Tests behind each bin: the dies of one cell (`bin`), or of the row's Dies total (no `bin`: every fail bin). */
export function behindBinsRule(field: 'hbin' | 'sbin', test: JudgedTest, bin?: number): TableDieRule {
  return (d, pass) => inFailBin(d, pass, field) && (bin === undefined || d[field] === bin) && fails(d, test);
}

/** Parametric tests outside limits: the dies of a row, below or above the test's limits. */
export function outsideLimitsRule(def: TestDef): TableDieRule {
  return (d) => { const v = dieTestVerdict(d, def, 'spec'); return v === 'failLow' || v === 'failHigh'; };
}

/** A die a test site's yield counts, in Test fail rate by site and the Summary panel: eligible, with a pass/fail verdict. */
export const siteJudged = (d: Die, pass: ReadonlySet<number>): boolean =>
  d.siteNum !== undefined && isYieldEligibleDie(d) && diePassStatus(d, pass) !== undefined;

/** Test fail rate by site: the dies of a site's yield (no `test`), or those failing `test` there. */
export function siteRule(site: number, test?: JudgedTest): TableDieRule {
  return (d, pass) => d.siteNum === site && siteJudged(d, pass) && (!test || fails(d, test));
}

/** Tests behind each bin: for the largest fail bins, how many of each bin's dies fail each test (a die under each it fails). */
export interface TestsBehindBins {
  /** The bins counted: hard, or soft when the dies carry no hard bin. */
  field: 'hbin' | 'sbin';
  /** The largest fail bins, largest first. */
  bins: number[];
  /** The tests that fail dies in them, the most first: each bin's count, in `bins` order, and the total. */
  rows: Array<{ test: JudgedTest; counts: number[]; total: number }>;
  /** Further tests that fail dies, not listed. */
  more: number;
}

export function testsBehindBins(wafers: readonly WaferDies[], defs: readonly TestDef[], limits = { bins: 6, tests: 10 }): TestsBehindBins | null {
  const tests = judgedTests(defs);
  if (!tests.length) return null;
  const field = binFieldOf(wafers.map((w) => w.dies));
  const binCount = new Map<number, number>();
  const counts = new Map<number, Map<number, number>>();
  for (const w of wafers) {
    const pass = new Set(w.passBins);
    for (const d of w.dies) {
      if (!inFailBin(d, pass, field)) continue;
      const b = d[field]!;
      binCount.set(b, (binCount.get(b) ?? 0) + 1);
      for (const t of tests) {
        if (!fails(d, t)) continue;
        const row = counts.get(t.def.testNumber) ?? counts.set(t.def.testNumber, new Map()).get(t.def.testNumber)!;
        row.set(b, (row.get(b) ?? 0) + 1);
      }
    }
  }
  const bins = [...binCount].sort((a, b) => b[1] - a[1]).slice(0, limits.bins).map(([b]) => b);
  const ranked = tests.map((test) => ({ test, total: [...(counts.get(test.def.testNumber)?.values() ?? [])].reduce((a, b) => a + b, 0) }))
    .filter((t) => t.total > 0).sort((a, b) => b.total - a.total);
  if (!bins.length || !ranked.length) return null;
  const rows = ranked.slice(0, limits.tests).map((t) => ({ ...t, counts: bins.map((b) => counts.get(t.test.def.testNumber)?.get(b) ?? 0) }));
  return { field, bins, rows, more: ranked.length - rows.length };
}

/** Parametric tests outside their limits: the dies below the low limit and above the high, and Ppk, the most first. */
export function testsOutsideLimits(wafers: readonly WaferDies[], defs: readonly TestDef[]): Array<{ def: TestDef; low: number; high: number; ppk?: number }> {
  const limited = defs.filter((d) => isParametricTest(d) && (d.limitLow !== undefined || d.limitHigh !== undefined));
  if (!limited.length) return [];
  const ppk = new Map(buildCapabilityFigures(wafers.map((w) => ({ dies: [...w.dies] })), limited).map((c) => [c.testNumber, c.ppk ?? undefined]));
  return limited.map((def) => {
    let low = 0, high = 0;
    // The analysis's own judgement of a value against its limits (inclusive ends, validity limits), as yield counts it.
    for (const w of wafers) for (const d of w.dies) {
      const v = dieTestVerdict(d, def, 'spec');
      if (v === 'failLow') low++;
      else if (v === 'failHigh') high++;
    }
    const p = ppk.get(def.testNumber);
    return { def, low, high, ...(p !== undefined && Number.isFinite(p) ? { ppk: p } : {}) };
  }).filter((r) => r.low + r.high > 0).sort((a, b) => (b.low + b.high) - (a.low + a.high));
}

/** A site failing a test at more than this many times the other sites' median rate, and at least `SITE_FLAG_POINTS` above it. */
export const SITE_FLAG_RATIO = 2.5;
export const SITE_FLAG_POINTS = 2;

/** Test fail rate by site: each site's yield, and each test's fail rate there, a site flagged where it fails a test far more. */
export interface SiteFailRates {
  sites: number[];
  /** Each site's yield, in per cent, in `sites` order. */
  yields: number[];
  /** The tests that fail dies, flagged ones first, then the most failing: each site's rate in per cent, and which are flagged. */
  rows: Array<{ test: JudgedTest; rates: number[]; flagged: boolean[]; total: number }>;
}

export function siteFailRates(wafers: readonly WaferDies[], defs: readonly TestDef[], limit = 10): SiteFailRates | null {
  const sites = [...new Set(wafers.flatMap((w) => w.dies.map((d) => d.siteNum)).filter((s): s is number => s !== undefined))].sort((a, b) => a - b);
  if (sites.length < 2) return null;
  const tests = judgedTests(defs);
  const judged = new Map<number, number>(), passed = new Map<number, number>();
  const failCounts = new Map<number, Map<number, number>>();
  for (const w of wafers) {
    const pass = new Set(w.passBins);
    for (const d of w.dies) {
      if (!siteJudged(d, pass)) continue;
      const verdict = diePassStatus(d, pass);
      judged.set(d.siteNum!, (judged.get(d.siteNum!) ?? 0) + 1);
      if (verdict) passed.set(d.siteNum!, (passed.get(d.siteNum!) ?? 0) + 1);
      for (const t of tests) {
        if (!fails(d, t)) continue;
        const row = failCounts.get(t.def.testNumber) ?? failCounts.set(t.def.testNumber, new Map()).get(t.def.testNumber)!;
        row.set(d.siteNum!, (row.get(d.siteNum!) ?? 0) + 1);
      }
    }
  }
  const rate = (t: number, s: number): number => 100 * (failCounts.get(t)?.get(s) ?? 0) / (judged.get(s) || 1);
  const flaggedAt = (t: number, s: number): boolean => {
    const others = sites.filter((x) => x !== s).map((x) => rate(t, x)).sort((a, b) => a - b);
    const med = others[Math.floor(others.length / 2)] ?? 0;
    const v = rate(t, s);
    return v > SITE_FLAG_RATIO * med && v - med >= SITE_FLAG_POINTS;
  };
  const rows = tests.filter((t) => failCounts.has(t.def.testNumber)).map((test) => {
    const n = test.def.testNumber;
    return { test, rates: sites.map((s) => rate(n, s)), flagged: sites.map((s) => flaggedAt(n, s)), total: [...failCounts.get(n)!.values()].reduce((a, b) => a + b, 0) };
  }).sort((a, b) => Number(b.flagged.some(Boolean)) - Number(a.flagged.some(Boolean)) || b.total - a.total).slice(0, limit);
  return { sites, yields: sites.map((s) => 100 * (passed.get(s) ?? 0) / (judged.get(s) || 1)), rows };
}

/** The largest count in a table of counts, for shading its cells against. */
export const largestCount = (rows: ReadonlyArray<{ counts: readonly number[] }>): number => maxOf(rows.flatMap((r) => r.counts));
