// The menu a click on a mark opens over a table of wafers: what to do with the wafers that mark stands for.
//
// Over dies a click opens the drilldown menu (maps, tables and charts of the dies picked). A table has no dies, so the
// menu is smaller and says only what a table can do: draw a chart of just those wafers, draw one of the saved plots
// over them, or send them somewhere the host chose (its own page for a lot, another tool, a web address).

import type { PlotContext, PlotItem } from '../stats/plotData.js';
import { resolvePlot } from '../stats/plotData.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import type { TableSelection, TableTarget } from './plotTab.js';
import { openCommandMenu, type CheckMenuRow } from './toolbar.js';

export interface TableMenuOptions {
  at: { x: number; y: number };
  anchor: HTMLElement;
  selection: TableSelection;
  /** The saved plots, which can each be drawn over the selection. */
  plots: readonly PlotSpec[];
  targets: readonly TableTarget[];
  /** Every wafer of the table, as plot items; the selection is some of them by `wafers`. */
  items: readonly PlotItem[];
  ctx: PlotContext;
  /** A new plot to start from. */
  newPlot: () => PlotSpec;
  /** Open the editor window on `plot` over `subset`. A draft is kept only when the reader adds it. */
  openChart: (plot: PlotSpec, subset: PlotItem[], population: string, draft: boolean) => void;
}

const wafersPhrase = (n: number): string => `${n.toLocaleString('en-GB')} wafer${n === 1 ? '' : 's'}`;

/** What the selection is, in words: "Lot 3: 4 wafers", or "12 wafers". */
export function selectionPhrase(s: TableSelection): string {
  const what = wafersPhrase(s.wafers.length);
  return s.category !== undefined ? `${s.category}: ${what}` : what;
}

export function openTableMenu(o: TableMenuOptions): () => void {
  const { selection } = o;
  const subset = selection.wafers.map(i => o.items[i]).filter((it): it is PlotItem => it !== undefined);
  const population = selectionPhrase(selection);
  const rows: CheckMenuRow[] = [];
  const row = (label: string, run: () => void, unavailable?: string | null): void => {
    rows.push({ label, active: false, action: true, enabled: !unavailable, disabledHint: unavailable ?? undefined, onClick: () => { close(); run(); } });
  };

  rows.push({ section: 'Chart these wafers' });
  // Over a few wafers the natural chart is each wafer's own yield, with its value printed.
  const ofThese = (): PlotSpec => ({ ...o.newPlot(), chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } }, valueLabels: true });
  row(`New chart of ${wafersPhrase(subset.length)}…`, () => o.openChart(ofThese(), subset, population, true));
  for (const plot of o.plots) {
    const drawn = resolvePlot(plot, subset, o.ctx);
    const name = plot.title ?? drawn.autoTitle;
    row(name, () => o.openChart(plot, subset, population, false), drawn.issues.length ? drawn.issues[0] : null);
  }

  let section: string | undefined;
  for (const t of o.targets) {
    const heading = t.section ?? 'Open elsewhere';
    if (heading !== section) { rows.push({ section: heading }); section = heading; }
    row(t.label, () => t.run(selection), t.unavailable?.(selection) ?? null);
  }

  const close = openCommandMenu(new DOMRect(o.at.x, o.at.y - 4, 0, 0), o.anchor, rows, `What to do with ${population}`, { hook: 'wmapTableMenu' });
  return close;
}
