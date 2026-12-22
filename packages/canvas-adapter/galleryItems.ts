/**
 * The gallery's wafers and how the page filter and the PAT mode leave them. Holds what the host gave, unchanged, and
 * answers with the copy each reader needs: the cards get dropped dies flagged (drawn dimmed), everything else gets them
 * removed. Each copy is made once per filter. Knows nothing of cards or the page.
 */
import { computeYield, computeCoverage } from '../renderer/buildWaferMap.js';
import { itemPassBins } from '../core/passBins.js';
import { waferDisplayLabel, waferIdentityLabel } from '../core/waferLabel.js';
import { withPatField, withPatVerdicts } from './patMode.js';
import type { StatsSummary } from '../stats/types.js';
import type { FilterSource, PageFilterController } from './pageFilter.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';

type Item = WaferMapDisplayItem;

export class GalleryItems {
  /** Changes with the filter, so each item's copy is made again. */
  private version = 0;
  private readonly hidden = new WeakSet<Item>();
  private readonly filteredMemo = new WeakMap<Item, { v: number; item: Item }>();
  private readonly dataMemo = new WeakMap<Item, { v: number; item: Item | null }>();
  private readonly patMemo = new WeakMap<Item, Item>();
  /** Each wafer's analysis over what the filter keeps, by source item: what its card and the Summary panel show. */
  private summaries = new Map<Item, StatsSummary>();
  private narrows?: { v: number; value: boolean };

  constructor(
    /** The wafers as the host gave them, never narrowed; `null` until a factory resolves. */
    public source: Array<Item | null>,
    private readonly filter: () => PageFilterController | null,
    private readonly patMode: () => boolean,
  ) {}

  filterIsOn(): boolean { const f = this.filter()?.get(); return !!f && !f.off; }

  /** The filter, or the wafers under it, changed. */
  filterChanged(): void { this.version++; }

  /** The analysis over what the filter keeps has run: one summary per wafer kept, by its place. */
  setSummaries(byIndex: ReadonlyMap<number, StatsSummary>): void {
    for (const [i, summary] of byIndex) { const it = this.source[i]; if (it) this.summaries.set(it, summary); }
    this.version++;
  }
  clearSummaries(): void { this.summaries.clear(); }

  /** One wafer as the filter reads it. */
  private filterSource(it: Item, index: number): FilterSource {
    return {
      dies: it.dies, wafer: it.wafer, label: waferDisplayLabel(it, index), identity: waferIdentityLabel(it), waferIndex: index,
      passBins: itemPassBins(it), testDefs: it.testDefs, statsSummary: it.statsSummary,
    };
  }
  filterSources(): FilterSource[] { return this.source.flatMap((it, i) => (it ? [this.filterSource(it, i)] : [])); }

  /**
   * One wafer as the filter leaves it, for drawing: itself when nothing of it is dropped, else its dies with the dropped
   * ones flagged, its yield and coverage over the dies kept, and its summary the analysis of those dies once that has run.
   */
  private filtered(it: Item, index: number): Item {
    const filter = this.filter();
    if (!filter || !this.filterIsOn()) return it;
    const memo = this.filteredMemo.get(it);
    if (memo && memo.v === this.version) return memo.item;
    const m = filter.mark([this.filterSource(it, index)]);
    let out = it;
    if (m.narrowing) {
      const dies = m.items[0].dies;
      const kept = dies.filter(d => !d.filteredOut);
      out = {
        ...it, dies, statsSummary: this.summaries.get(it),
        ...(it.yield ? { yield: computeYield(dies, [...itemPassBins(it)], it.yield.yieldPercentGross != null ? 'denominator-only' : 'exclude') } : {}),
        ...(it.dataCoverage ? { dataCoverage: computeCoverage(kept) } : {}),
      };
      if (m.hidden.size) this.hidden.add(out);
    }
    this.filteredMemo.set(it, { v: this.version, item: out });
    return out;
  }

  /** Whether the filter drops anything of the wafers here: the host's lot figures then describe dies that are not shown. */
  get narrowing(): boolean {
    if (!this.filterIsOn()) return false;
    if (this.narrows?.v !== this.version) this.narrows = { v: this.version, value: false };
    // Only `true` is kept: a wafer still to come can turn `false` into it.
    return this.narrows.value ||= this.source.some((it, i) => it !== null && this.filtered(it, i) !== it);
  }

  /**
   * One wafer as its card draws it: as the filter leaves it, and in the PAT verdict mode with each die carrying its
   * verdict, judged over the dies the filter keeps. A copy; the host's dies are never changed.
   */
  drawn(it: Item, index: number): Item {
    const f = this.filtered(it, index);
    if (!this.patMode()) return f;
    const memo = this.patMemo.get(f);
    if (memo) return memo;
    const out: Item = { ...f, dies: withPatVerdicts(f.dies, f.testDefs, itemPassBins(f)), metadataFields: withPatField(f.metadataFields) };
    if (this.hidden.has(f)) this.hidden.add(out);
    this.patMemo.set(f, out);
    return out;
  }

  /** Whether the filter drops this wafer whole. Asked of the item a card draws. */
  isHidden(drawn: Item): boolean { return this.hidden.has(drawn); }

  /**
   * The wafers as everything but a card and Insights reads them (the Summary panel, the report, the tables, a stack):
   * the dropped dies are gone, and a wafer dropped whole is `null`, as one whose factory has not resolved is, so every
   * position still means the same wafer.
   */
  active(): Array<Item | null> {
    if (!this.filterIsOn()) return this.source;
    return this.source.map((it, i) => {
      if (!it) return null;
      const memo = this.dataMemo.get(it);
      if (memo && memo.v === this.version) return memo.item;
      const f = this.filtered(it, i);
      const out = f === it ? it : this.hidden.has(f) ? null : { ...f, dies: f.dies.filter(d => !d.filteredOut) };
      this.dataMemo.set(it, { v: this.version, item: out });
      return out;
    });
  }

  /** `active()` without the gaps. */
  shown(): Item[] { return this.active().filter((it): it is Item => it !== null); }
}
