/** Small facts about a synthesis and its items, for a surface that shows or finds them without building one. */
import type { LotStatsSummary, StatsSeverity, StatsSummary } from './types.js';
import type { SynthesisItem } from './synthesis.js';

/**
 * How clear and how large a finding is, in three steps: its severity as the reader sees it (unusual is high, notable
 * medium, info low). An item's is the strongest of its evidence.
 */
export type StrengthLevel = 'high' | 'medium' | 'low';

/** A finding's severity as a strength level. */
export const strengthOf = (s: StatsSeverity): StrengthLevel => (s === 'unusual' ? 'high' : s === 'notable' ? 'medium' : 'low');

/**
 * The summary a synthesis is written from. A lot of one wafer is that wafer: the lot's own findings need
 * a signal to recur on two wafers, so on one they are always empty and the lot would read as clean while
 * its only wafer is not. Surfaces resolve an item's finding ids against this summary's findings.
 */
export function synthesisSource(summary: StatsSummary | LotStatsSummary): StatsSummary | LotStatsSummary {
  return summary.level === 'lot' && summary.perWafer.length === 1 ? summary.perWafer[0].summary : summary;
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
