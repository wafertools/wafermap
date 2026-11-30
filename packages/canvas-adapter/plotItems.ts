// The two small pure steps between a population and a plot, kept apart from the chart and the editor so the
// drilldown menu can use them without downloading either.

import { isYieldEligibleDie, type Die } from '../core/dies.js';
import type { Wafer } from '../core/wafer.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import type { PlotItem, PlotPoint } from '../stats/plotData.js';
import { LOT_STACK_REASON, type DrilldownSource } from './chartPopulation.js';

/** What a population hands over for each wafer: a drilldown source's items, or the Insights tab's. */
export interface WaferShare {
  label: string;
  dies: readonly Die[];
  waferIndex?: number;
  wafer?: Wafer;
  passBins: readonly number[];
  ringCount: number;
}

export function toPlotItems(items: readonly WaferShare[]): PlotItem[] {
  return items.map(it => ({
    label: it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: it.ringCount,
    metadata: it.wafer?.metadata,
  }));
}

/**
 * The dies a drag on a plot picked out, per wafer, as a drilldown population: charts and tables of just these.
 * `null` when the drag caught no die (a wafer-level plot has none to pick).
 */
export function sourceFromPoints(
  points: readonly PlotPoint[], items: readonly PlotItem[], testDefs: readonly TestDef[] | undefined,
  /** The clicked mark: what it is in words, and whether it counts only the passing or the failing dies of its wafers. */
  mark?: { what?: string; counts?: 'pass' | 'fail' },
): DrilldownSource | null {
  // A mark that is one die picks that die; a mark of a whole wafer picks the dies its value is made from (`PlotPoint.dies`:
  // the tested dies of a yield, the passing dies of Passing dies), or, with none given, all of them. Either way the
  // population is the dies the mark counted, per wafer, so the same charts and tables open on what the reader saw.
  const byWafer = new Map<number, Set<Die> | 'all'>();
  for (const p of points) {
    const have = byWafer.get(p.item);
    if (have === 'all') continue;
    const add = p.die ? [p.die] : p.dies;
    if (!add) { byWafer.set(p.item, 'all'); continue; }
    const set = have ?? new Set<Die>();
    for (const d of add) set.add(d);
    byWafer.set(p.item, set);
  }
  // In the wafer's own order, whichever order the marks gave them.
  const picked = [...byWafer]
    .map(([i, dies]) => ({ label: items[i].label, dies: dies === 'all' ? [...items[i].dies] : items[i].dies.filter(d => dies.has(d)), waferIndex: items[i].waferIndex, wafer: items[i].wafer, passBins: items[i].passBins, ringCount: items[i].ringCount }))
    .filter(p => p.dies.length > 0);
  if (picked.length === 0) return null;
  // Named for what was clicked ("that pass in Split TT, across 10 wafers"), or, for a drag, as picked in the chart.
  const verb = mark?.counts === 'pass' ? 'that pass ' : mark?.counts === 'fail' ? 'that fail ' : '';
  const where = mark?.what ? `${verb}in ${mark.what}` : `${verb}selected`;
  const population = picked.length === 1
    ? (mark?.what ? (mark.what.includes(picked[0].label) ? where : `${where} on ${picked[0].label}`) : `${where} on ${picked[0].label} in the chart`)
    : `${where}${mark?.what ? '' : ' in the chart'}, across ${picked.length} wafers`;
  return { items: picked, population, testDefs: testDefs ? [...testDefs] : undefined };
}

/**
 * The dies of each wafer that satisfy `keep`, as a drilldown population worded "`what` on W03" or "`what`, across N
 * wafers". `null` when none does. Per wafer, so the tables name each die's wafer and a chart opened on it is of
 * exactly those dies.
 */
export function sourceFromDies(
  shares: readonly WaferShare[], what: string, keep: (d: Die) => boolean,
  testDefs: readonly TestDef[] | undefined, activeTest?: number,
): DrilldownSource | null {
  const picked = shares
    .map(it => ({ it, dies: it.dies.filter(keep) }))
    .filter(x => x.dies.length > 0)
    .map(({ it, dies }) => ({ label: it.label, dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: it.ringCount }));
  if (picked.length === 0) return null;
  const population = picked.length === 1 ? `${what} on ${picked[0].label}` : `${what}, across ${picked.length} wafers`;
  return { items: picked, population, testDefs: testDefs ? [...testDefs] : undefined, activeTest };
}

/**
 * The dies in `bins` (hard or soft), per wafer, for a legend entry's right-click: the dies its count states, and the
 * same population a bin pareto bar opens. `null` when no die is in them. A stack of a lot holds aggregates, not dies, so it is named as not measured.
 */
export function sourceFromBins(
  shares: readonly WaferShare[], kind: 'hard' | 'soft', bins: readonly number[],
  testDefs: readonly TestDef[] | undefined, activeTest?: number, stacked = false,
): DrilldownSource | null {
  const wanted = new Set(bins);
  const what = `in ${kind} bin${bins.length === 1 ? '' : 's'} ${bins.join(', ')}`;
  // The dies the legend counts beside the bin: yield-eligible ones (no partial, edge-excluded or filtered-out die).
  const source = sourceFromDies(shares, what, d => { const b = kind === 'hard' ? d.hbin : d.sbin; return b !== undefined && wanted.has(b) && isYieldEligibleDie(d); }, testDefs, activeTest);
  if (source && stacked) source.notMeasuredReason = LOT_STACK_REASON;
  return source;
}
