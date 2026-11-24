// The menu a click on a mark opens over a table of wafers: what to do with the wafers that mark stands for.
//
// Over dies a click opens the drilldown menu (maps, tables and charts of the dies picked). A table has no dies, so the
// menu is smaller and says only what a table can do: draw a chart of just those wafers, draw one of the saved plots
// over them, or send them somewhere the host chose (its own page for a lot, another tool, a web address).

import type { PlotContext, PlotItem } from '../stats/plotData.js';
import { counted, type PlotWords } from '../stats/plotWords.js';
import { resolvePlot } from '../stats/plotData.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import type { TableSelection, TableTarget } from './plotTab.js';
import { openCommandMenu, type CheckMenuRow } from './toolbar.js';

export interface TableMenuOptions {
  at: { x: number; y: number };
  anchor: HTMLElement;
  selection: TableSelection;
  /** The host's own places a selection can go. */
  targets: readonly TableTarget[];
  /** Every row of the table, as plot items; the selection is some of them by `wafers`. */
  items: readonly PlotItem[];
  ctx: PlotContext;
  /** The words the table says its data in. */
  words: PlotWords;
  /** The chart rows ("Charts for these wafers", the saved charts): absent where the page draws fixed charts and offers none. */
  charts?: {
    /** The saved plots, which can each be drawn over the selection. */
    plots: readonly PlotSpec[];
    /** A new plot to start from. */
    newPlot: () => PlotSpec;
    /** A new plot to start from over a few rows picked on a chart. */
    newPlotOf: () => PlotSpec;
    /** Open the editor window on `plot` over `subset`. A draft is kept only when the reader adds it. */
    openChart: (plot: PlotSpec, subset: PlotItem[], population: string, draft: boolean) => void;
  };
}

const rowIndexOf = (p: { item: number }, over: readonly PlotItem[]): number => over[p.item]?.waferIndex ?? p.item;

/**
 * What a click on a mark picked out, as a host's selection: the rows behind it (once each, in table order), their names
 * and their columns. `over` is the list the chart was drawn from (the whole table, or the rows of a chart of a selection);
 * a row's position in the table is its `waferIndex`, so a selection made inside a drilled chart still names table rows.
 */
export function tableSelection(
  points: ReadonlyArray<{ item: number }>, info: { category?: string; group?: string } | undefined,
  over: readonly PlotItem[], items: readonly PlotItem[], at: { x: number; y: number },
): TableSelection | undefined {
  // Only rows the table has: a position outside it (a table replaced while a chart was open) names nothing.
  const wafers = [...new Set(points.map(p => rowIndexOf(p, over)))].filter(i => items[i] !== undefined).sort((a, b) => a - b);
  if (wafers.length === 0) return undefined;
  const picked = wafers.map(i => items[i]);
  return {
    ...(info?.category !== undefined ? { category: info.category } : {}), ...(info?.group !== undefined ? { group: info.group } : {}),
    wafers, labels: picked.map(it => it.label), rows: picked.map(it => ({ ...(it.metadata as Record<string, string | number>) })), at,
  };
}

/** What the selection is, in words: "Lot 3: 4 wafers", or "12 wafers". */
export function selectionPhrase(s: TableSelection, words: PlotWords): string {
  const what = counted(s.wafers.length, words.row);
  return s.category !== undefined ? `${s.category}: ${what}` : what;
}

export function openTableMenu(o: TableMenuOptions): () => void {
  const { selection } = o;
  const subset = selection.wafers.map(i => o.items[i]).filter((it): it is PlotItem => it !== undefined);
  const population = selectionPhrase(selection, o.words);
  const rows: CheckMenuRow[] = [];
  const row = (label: string, run: () => void, unavailable?: string | null): void => {
    rows.push({ label, active: false, action: true, enabled: !unavailable, disabledHint: unavailable ?? undefined, onClick: () => { close(); run(); } });
  };

  const charts = o.charts;
  if (charts) {
    rows.push({ section: `Charts for these ${o.words.row.many}` });
    row(`New chart of ${counted(subset.length, o.words.row)}…`, () => charts.openChart(charts.newPlotOf(), subset, population, true));
    for (const plot of charts.plots) {
      const drawn = resolvePlot(plot, subset, o.ctx);
      const name = plot.title ?? drawn.autoTitle;
      row(name, () => charts.openChart(plot, subset, population, false), drawn.issues.length ? drawn.issues[0] : null);
    }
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
