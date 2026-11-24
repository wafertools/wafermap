// Per-wafer / per-group yield bars — generalized from tsmap's own
// charts/aggregate.ts. Pure math, no DOM.
//
// Yield is preferentially read from a precomputed `yieldPercent` on each
// item — e.g. `analyzeWaferLot`'s `lotYieldSeries`, which a host (tsmap)
// commonly already has, computed through the exact same `buildWaferMap`
// pipeline this package's own yield summary uses. Reusing it, rather than
// recomputing from `dies`, guarantees this panel is byte-identical to
// whatever else in the app already reports yield for the same wafer — not
// just "close" from an independently-written second implementation (a real
// mismatch of up to ~1.3 percentage points was found this way: the earlier
// version of this file recomputed yield from `dies` without excluding
// partial/edge-excluded dies, disagreeing with `buildWaferMap`'s own
// convention). Falls back to computing from `dies` (via the same
// `isYieldEligibleDie` rule `buildWaferMap`/`analyzeWaferMap` use) only
// when no precomputed value is supplied.

import { requirePassBins } from '../core/passBins.js';
import type { Die } from '../core/dies.js';
import type { LotYield } from './types.js';
import { isYieldEligibleDie, diePassStatus, dieWeight } from '../core/dies.js';
import { compareNatural } from '../core/utils.js';

/** Shared row shape for every bar-chart panel (yield, bin pareto, ...). */
export interface ChartDatum {
  label: string;
  value: number;
  percent: number;
  /** Number of items (wafers) pooled into this row — >1 marks a drillable group row. */
  itemCount: number;
  /** Bin code this datum represents — only set for bin-pareto data. */
  binCode?: number;
  /**
   * Stable identity for a leaf row (`itemCount === 1`), independent of
   * `label` — a caller with an `onOpen` callback should resolve back to its
   * own item by `key`, not by re-searching for `label`. Labels are only
   * guaranteed unique when the caller supplies one per item; an item with no
   * `label` is named by its wafer ID (`waferDisplayLabel`, core/waferLabel.ts),
   * and two wafers from different lots can share an ID — so two rows can carry
   * an identical, ambiguous label, and matching on it would silently resolve
   * to the wrong item. Absent on group rows
   * (`itemCount > 1`), which are drilled into rather than opened directly.
   */
  key?: string | number;
}

export interface YieldItem {
  label?: string;
  dies?: Die[];
  /**
   * This item's own pass bins (`WaferMapResult.passBins`) — required, because a
   * lot can mix wafers built with different pass bins and there is no default
   * to judge a wafer by instead.
   */
  passBins: readonly number[];
  /**
   * Precomputed yield percent for this item (e.g. from `analyzeWaferLot`'s
   * `lotYieldSeries[waferIndex].yieldPercent`) — used directly when present.
   * Omit to have it computed from `dies` instead.
   */
  yieldPercent?: number | null;
  /** Carried through to the resulting `ChartDatum.key` unchanged — see its doc comment. */
  key?: string | number;
}

export type YieldSortBy = 'yield' | 'label';

/**
 * Passing and judged dies of one wafer: the eligible dies (not partial, not edge-excluded) that
 * carry a bin. THE count behind every yield figure computed from dies, so a pooled yield over
 * several wafers (the plot builder's) sums these rather than averaging percentages.
 */
export function yieldCounts(dies: readonly Die[], passBins: readonly number[]): { pass: number; total: number } {
  let pass = 0, total = 0;
  const passSet = new Set(passBins);
  for (const d of dies) {
    if (!isYieldEligibleDie(d)) continue;
    const verdict = diePassStatus(d, passSet);
    if (verdict === undefined) continue;
    const w = dieWeight(d);
    total += w;
    if (verdict) pass += w;
  }
  return { pass, total };
}

/** Fallback only — used when an item doesn't carry a precomputed `yieldPercent`. */
function yieldPercentFromDies(dies: Die[], passBins: readonly number[]): number {
  const { pass, total } = yieldCounts(dies, passBins);
  return total > 0 ? (pass / total) * 100 : 0;
}

function resolveYieldPercent(item: YieldItem): number {
  if (item.yieldPercent !== undefined) return item.yieldPercent ?? 0;
  return yieldPercentFromDies(item.dies ?? [], requirePassBins(item, 'yield'));
}

/** The dies a yield percentage was computed over: the judged dies (`yieldCounts`'s total), so weighting each wafer's
 *  yield by it pools exactly — Σ(yield × judged) / Σ judged = Σ pass / Σ judged, the plot builder's pooled yield. */
function yieldJudgedCount(dies: Die[], passBins: readonly number[]): number {
  return yieldCounts(dies, passBins).total;
}

function sortYieldData(data: ChartDatum[], sortBy: YieldSortBy): void {
  if (sortBy === 'yield') data.sort((a, b) => b.value - a.value);
  else data.sort((a, b) => compareNatural(a.label, b.label));
}

/** One bar per item. */
export function buildYieldData(items: YieldItem[], sortBy: YieldSortBy = 'label'): ChartDatum[] {
  const data = items.map((it, i) => {
    const pct = resolveYieldPercent(it);
    return { label: it.label ?? `#${i}`, value: pct, percent: pct, itemCount: 1, key: it.key };
  });
  sortYieldData(data, sortBy);
  return data;
}

/**
 * Combined yield: one row per group, pooling the group's items: each item's yield weighted by its judged dies
 * (`yieldJudgedCount`), which is exactly Σ pass / Σ judged over the group, the rule the plot builder pools by. A die
 * with no bin, or a partial or edge-excluded one, weighs nothing, as it counts toward no yield.
 */
export function buildYieldDataCombined(groups: { key: string; items: YieldItem[] }[], sortBy: YieldSortBy = 'label'): ChartDatum[] {
  const data = groups.map(g => {
    let weighted = 0, dieCount = 0;
    for (const it of g.items) {
      const dies = yieldJudgedCount(it.dies ?? [], requirePassBins(it, 'yield'));
      weighted += resolveYieldPercent(it) * dies;
      dieCount += dies;
    }
    const pct = dieCount > 0 ? weighted / dieCount : 0;
    return { label: g.key, value: pct, percent: pct, itemCount: g.items.length };
  });
  sortYieldData(data, sortBy);
  return data;
}

/**
 * The yield of several wafers from their summaries: passing dies over tested dies, summed. THE lot yield: the
 * Summary panel, Insights, the reports and `analyzeWaferLot` all read it from here. `undefined` when no wafer has a
 * yield.
 */
export function lotYieldFromSummaries(
  summaries: ReadonlyArray<{ stats: { yieldPercent: number | null; yieldPassDies?: number; yieldTestedDies?: number } }>,
): LotYield | undefined {
  let passDies = 0, testedDies = 0;
  for (const s of summaries) {
    // A summary without its die counts (kept from an earlier version) says a yield but not how many dies it rests on.
    if (s.stats.yieldPercent === null || s.stats.yieldPassDies === undefined || s.stats.yieldTestedDies === undefined) continue;
    passDies += s.stats.yieldPassDies;
    testedDies += s.stats.yieldTestedDies;
  }
  return testedDies > 0 ? { passDies, testedDies, yieldPercent: (passDies / testedDies) * 100 } : undefined;
}
