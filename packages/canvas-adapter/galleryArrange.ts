// The order and grouping of a gallery's cards (Arrange ▾): which card comes where, and the heading each group has.
// Pure, so the rules can be tested without a gallery; `renderWaferGallery` moves the cards.

import { compareNatural } from '../core/utils.js';
import { buildFacetTable, facetValueOf, orderFieldValues, FACET_NONE_VALUE, type FacetCuration } from '../stats/facets.js';
import type { WaferMetadata } from '../core/metadata.js';

/** The order of the cards: as loaded, by yield, or by the wafer's name. */
export type GallerySort = 'load' | 'yieldLow' | 'yieldHigh' | 'name';

export const GALLERY_SORTS: ReadonlyArray<{ key: GallerySort; label: string }> = [
  { key: 'load', label: 'Load order' },
  { key: 'yieldLow', label: 'Yield, lowest first' },
  { key: 'yieldHigh', label: 'Yield, highest first' },
  { key: 'name', label: 'Name' },
];

/** How the reader has arranged a gallery's cards. */
export interface GalleryArrangement {
  /** The order of the cards, inside each group when they are grouped. Default `'load'`. */
  sort?: GallerySort;
  /** The wafer field (a metadata key) the cards are grouped by: the same choice as Insights' Group by. */
  groupBy?: string;
  /** Small maps without card controls, so a whole lot fits on one screen. Default false. */
  small?: boolean;
}

export interface ArrangeItem {
  metadata?: WaferMetadata;
  name: string;
  /** The judged and passing dies behind the wafer's yield; absent when it has none. */
  yield?: { passDies: number; totalDies: number };
}

export interface ArrangedGroup {
  /** The group's value, `undefined` when the cards are not grouped. */
  value?: string;
  /** The wafers of the group, by their place in the lot, in the order they are shown. */
  indices: number[];
  /** The yield of the group's wafers together, in percent; `null` when none has one. */
  yieldPercent: number | null;
}

/** The fields the cards can be grouped by: the ones Insights offers. */
export function arrangeFields(items: ReadonlyArray<ArrangeItem | null>, curation?: Record<string, FacetCuration>): Array<{ key: string; label: string; count: number }> {
  return buildFacetTable(items.filter((it): it is ArrangeItem => it !== null), { facetableOnly: true, curation })
    .filter(f => f.splittable).map(f => ({ key: f.key, label: f.label, count: f.values.length }));
}

const rate = (it: ArrangeItem | null): number | null =>
  (it?.yield && it.yield.totalDies > 0 ? it.yield.passDies / it.yield.totalDies : null);

/** The groups and the order of `items` under `arrangement`. A `null` item (not there yet, or filtered out) is left out. */
export function arrangeCards(items: ReadonlyArray<ArrangeItem | null>, arrangement: GalleryArrangement, curation?: Record<string, FacetCuration>): ArrangedGroup[] {
  const order = items.flatMap((it, i) => (it ? [i] : []));
  const sort = arrangement.sort ?? 'load';
  if (sort === 'name') order.sort((a, b) => compareNatural(items[a]!.name, items[b]!.name) || a - b);
  else if (sort !== 'load') {
    const way = sort === 'yieldLow' ? 1 : -1;
    order.sort((a, b) => {
      const ya = rate(items[a]), yb = rate(items[b]);
      // A wafer with no yield goes last, whichever way the rest run.
      if (ya === null || yb === null) return Number(ya === null) - Number(yb === null) || a - b;
      return way * (ya - yb) || a - b;
    });
  }
  const groupOf = (indices: number[], value?: string): ArrangedGroup => {
    let pass = 0, total = 0;
    for (const i of indices) { const y = items[i]!.yield; if (y) { pass += y.passDies; total += y.totalDies; } }
    return { ...(value !== undefined ? { value } : {}), indices, yieldPercent: total > 0 ? (100 * pass) / total : null };
  };
  const key = arrangement.groupBy;
  if (key === undefined) return [groupOf(order)];
  const byValue = new Map<string, number[]>();
  for (const i of order) {
    const value = facetValueOf(items[i]!.metadata, key, curation) ?? FACET_NONE_VALUE;
    const list = byValue.get(value);
    if (list) list.push(i); else byValue.set(value, [i]);
  }
  return orderFieldValues([...byValue.keys()]).map(v => groupOf(byValue.get(v)!, v));
}
