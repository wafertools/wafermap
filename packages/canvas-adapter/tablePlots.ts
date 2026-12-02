// A plots tab over a table of wafers: the host hands in rows (a product, a lot, a wafer, a date, how many dies fell in
// each bin) and the saved plots, and its readers build, edit and keep their own charts from the table's columns.
//
// Everything a reader sees is the library's own plots tab and editor: the same cards, the same filter, the same
// Edit, Duplicate and Delete, over plot items made from the table (`stats/dataTable.ts`). What differs is what a
// table cannot have: no tests, so no examples drawn from them and only the chart types a table can fill; no dies, so
// a click on a bar hands the host the wafers behind it (`onSelect`) instead of opening a drilldown.
//
// The library never stores anything: `plots` in, `onPlotsChange` out, as for Insights.

import { resolveBinColors, type BinColors } from '../renderer/binColors.js';
import { renderPlotChart, type PlotChartOptions } from './charts/plotChart.js';
import { makeChartGridWrap } from './charts/chartShell.js';
import { resolvePlot, type PlotContext, type PlotItem } from '../stats/plotData.js';
import type { PlotWords } from '../stats/plotWords.js';
import { openTableMenu, tableSelection } from './tableDrilldown.js';
import type { FacetCuration } from '../stats/facets.js';
import type { FieldOption } from '../stats/plotData.js';
import { defaultPlot } from '../stats/plotData.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import { dataTableItems, type DataTable } from '../stats/dataTable.js';
import { columnCount, createCardColumns, trackReader, type CardColumns } from './charts/cardColumns.js';
import { createPlotSection, type TableSelection, type TableTarget } from './plotTab.js';
import { createPlotStore, type PlotStore } from './plotStore.js';
import { CLR, FONT, SPACE, readDataColors } from './toolbar.js';
import { markRoot } from './hostReset.js';

export type { TableSelection, TableTarget, DataTable };
export type { PlotWordsInput } from '../stats/plotWords.js';

/** The chart types a table of wafers can draw: the others need tests. */
const TABLE_CHARTS = ['bar', 'line', 'box', 'scatter', 'histogram', 'control', 'heatmap'] as const;

/** @experimental May change or be removed without notice. */
export interface ChartsTabOptions {
  /** Where the tab is drawn. */
  container: HTMLElement;
  table: DataTable;
  /** The saved plots, as `onPlotsChange` last gave them: the host's defaults and each reader's own. */
  plots?: PlotSpec[];
  /** Told of every change to the list, a moment after the reader stops typing. */
  onPlotsChange?: (plots: PlotSpec[]) => void;
  /** Told of a click on a bar, box or point: what it stands for and the rows of the table behind it. */
  onSelect?: (selection: TableSelection) => void;
  /**
   * Where else a selection can go, each a row in the menu a click opens (your own page for a lot, another tool, a web
   * address). The menu also offers a chart of just those wafers and every saved plot drawn over them.
   */
  targets?: readonly TableTarget[];
  /** `false`: a click only tells `onSelect`, and opens no menu. Default true. */
  drilldown?: boolean;
  /** What the table's columns are called, and which are offered as fields. By column name. */
  attributes?: Record<string, FacetCuration>;
  /**
   * The columns of charts to start with, 1 to 5; absent = as many as the width holds. The tab has a Columns control, and the
   * keys 1 to 5 (0 is Auto) set it while the pointer or focus is in the tab. `false`: neither, for a page with its own.
   */
  columns?: number | false;
  /** Told when a reader changes the columns: the count, or `undefined` for Auto. */
  onColumnsChange?: (columns: number | undefined) => void;
}

/** @experimental May change or be removed without notice. */
export interface ChartsTabHandle {
  /** Why the table could not be read, when it could not: the container then says so. Empty when the tab is drawn. */
  issues: string[];
  /** Show a changed table (other pass bins, another selection), keeping the plots. Returns its issues, as `issues`. */
  setTable(table: DataTable): string[];
  /** Set the columns of charts, 1 to 5, or `undefined` for Auto. Does nothing with `columns: false`. */
  setColumns(columns: number | undefined): void;
  destroy(): void;
}

/** A table read for drawing: its rows as plot items, the words it is said in, and what a plot needs to resolve over it. */
interface PreparedTable { items: PlotItem[]; words: PlotWords; ctx: PlotContext; binColors: BinColors }

/**
 * Read a table for drawing, or say why it cannot be: the reasons are written into `container` as an alert and returned.
 * The one place a table becomes plot items, whichever way it is drawn (the plots tab, or charts on their own).
 */
function prepareTable(container: HTMLElement, table: DataTable, attributes: Record<string, FacetCuration> | undefined): { prepared?: PreparedTable; issues: string[] } {
  const read = dataTableItems(table);
  if (read.issues.length) {
    const doc = container.ownerDocument;
    const box = doc.createElement('div');
    box.setAttribute('role', 'alert');
    box.dataset.wmapTableIssues = '1';
    Object.assign(box.style, { color: CLR.warnText, background: CLR.warnBg, border: `1px solid ${CLR.warnBorder}`, padding: SPACE.md, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
    box.textContent = `The table cannot be shown: ${read.issues.join('. ')}`;
    markRoot(box);
    container.appendChild(box);
    return { issues: read.issues };
  }
  const items = read.items;
  const binColors = resolveBinColors(items.flatMap(it => it.dies), { passBins: items[0]?.passBins ?? [] });
  const ctx: PlotContext = { words: read.words, plain: true, ...(attributes ? { curation: attributes } : {}) };
  return { prepared: { items, words: read.words, ctx, binColors }, issues: [] };
}

/**
 * What New plot starts from. Rows with outcome counts: the pass rate by the first column that divides the rows into groups.
 * Rows with only columns: the sum of the first number column by that group, else a count of rows by it. Over a few rows
 * picked on a chart (`selection`), a bar per row.
 */
function starterFor(catalogue: readonly FieldOption[], id: string, selection = false): PlotSpec {
  const has = (b: string) => catalogue.some(f => 'builtin' in f.field && f.field.builtin === b);
  const by = catalogue.find(f => f.group === 'Wafer' && f.categorical && 'meta' in f.field && (f.distinct ?? 0) > 1 && (f.distinct ?? 0) <= 60);
  const number = catalogue.find(f => 'meta' in f.field && f.kind === 'numeric' && (!f.categorical || f.group === 'Wafer'));
  const x = selection ? { builtin: 'wafer' as const } : by?.field;
  if (!x) return defaultPlot(catalogue, id);
  const none = { none: true as const };
  if (has('yield')) return { id, chart: 'bar', fields: { x, y: { builtin: 'yield' }, color: none }, ...(selection ? { valueLabels: true } : {}) };
  if (number) return { id, chart: 'bar', fields: { x, y: number.field, color: none }, aggregate: 'sum', ...(selection ? { valueLabels: true } : {}) };
  return { id, chart: 'bar', fields: { x, color: none }, aggregate: 'count' };
}

/**
 * Draw the plots tab over a table of rows, for readers to build and keep their own charts from its columns.
 * @experimental May change or be removed without notice.
 */
export function renderChartsTab(o: ChartsTabOptions): ChartsTabHandle {
  const doc = o.container.ownerDocument;
  const store: PlotStore = createPlotStore(o.plots, o.onPlotsChange);
  let section: { card: HTMLElement; destroy: () => void } | undefined;
  const handle: ChartsTabHandle = { issues: [], setTable, setColumns, destroy };
  // The columns outlive a change of table.
  let columns = columnCount(o.columns);
  let cardColumns: CardColumns | undefined;
  const reader = o.columns === false ? undefined : trackReader(o.container);

  function setColumns(n: number | undefined): void {
    if (o.columns === false) return;
    columns = columnCount(n);
    cardColumns?.set(columns);
  }

  function clear(): void {
    cardColumns?.destroy();
    cardColumns = undefined;
    section?.destroy();
    section = undefined;
    o.container.replaceChildren();
  }

  function setTable(table: DataTable): string[] {
    clear();
    const { prepared, issues } = prepareTable(o.container, table, o.attributes);
    handle.issues = issues;
    if (!prepared) return issues;
    const root = doc.createElement('div');
    if (reader) {
      cardColumns = createCardColumns({
        doc, root, initial: columns, ownsKey: e => reader.at(e),
        onChange: n => { columns = n; o.onColumnsChange?.(n); },
      });
    }
    section = createPlotSection({
      barEnd: cardColumns?.control('charts-columns', 'The most charts that sit side by side; with the pointer over these charts, the keys 1 to 5 set it and 0 returns to Auto'),
      doc, store, items: [], testDefs: [], prepared: prepared.items, words: prepared.words, attributes: o.attributes,
      charts: TABLE_CHARTS, starter: starterFor, getBinColors: () => prepared.binColors,
      onSelect: o.onSelect, targets: o.targets, drilldown: o.drilldown,
    });
    markRoot(root);
    root.appendChild(section.card);
    o.container.appendChild(root);
    cardColumns?.apply();
    return [];
  }

  function destroy(): void {
    clear();
    reader?.destroy();
    store.flush();
  }

  setTable(o.table);
  return handle;
}

// ── a chart or charts on their own ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Which of a chart's own chrome to draw. Each part is on unless it is set to false (see `ChartsOptions.chrome`).
 * @experimental May change or be removed without notice.
 */
export type ChartsChrome = NonNullable<PlotChartOptions['chrome']>;

/**
 * What a page gets by default for a chart of its own: the title and the colour legend, on the page's own background. The
 * border, the ⋯ menu, the expand button and the statement under the title are left out.
 */
const BARE_CHROME: ChartsChrome = { title: true, legend: true, menu: false, expand: false, frame: false, footnote: false };

/** @experimental May change or be removed without notice. */
export interface ChartsOptions {
  /** Where the chart or charts are drawn. */
  container: HTMLElement;
  table: DataTable;
  /** The plots to draw, one chart each, in a grid when there are several. One plot is one chart on its own. */
  plots: PlotSpec[];
  /**
   * Which of each chart's chrome to draw, over the defaults for a chart of your own: the title and the colour legend on,
   * and the border (`frame`), the ⋯ menu (`menu`), the expand button (`expand`) and the statement under the title
   * (`footnote`) off. Set a part to `true` to have it, or the title and legend to `false` to hide them.
   */
  chrome?: Partial<ChartsChrome>;
  /** Told of a click on a bar, box or point: what it stands for and the rows of the table behind it. */
  onSelect?: (selection: TableSelection) => void;
  /** Where else a selection can go; with any, a click opens a menu of them. Without, a click only tells `onSelect`. */
  targets?: readonly TableTarget[];
  /** What the table's columns are called, and which are offered as fields. By column name. */
  attributes?: Record<string, FacetCuration>;
  /** The height of each chart, as CSS. Default "360px". */
  height?: string;
  /** The columns of a grid of several charts, 1 to 5; absent = as many as the width holds. */
  columns?: number;
  /** `true`: the keys 1 to 5 (0 is Auto) set the columns while the pointer or focus is in the charts. Default false. */
  columnKeys?: boolean;
  /** Told when a key changes the columns: the count, or `undefined` for Auto. */
  onColumnsChange?: (columns: number | undefined) => void;
}

/** @experimental May change or be removed without notice. */
export interface ChartsHandle {
  /** Why the table could not be read, when it could not: the container then says so. Empty when the charts are drawn. */
  issues: string[];
  /** Draw the charts over a changed table (other pass outcomes, a selection), keeping the plots. Returns its issues. */
  setTable(table: DataTable): string[];
  /** Draw other plots over the same table. */
  setPlots(plots: PlotSpec[]): void;
  /** Set the columns of a grid of charts, 1 to 5, or `undefined` for Auto (a page's own Columns control). */
  setColumns(columns: number | undefined): void;
  destroy(): void;
}

/**
 * Draw one chart, or several, over a table of rows with none of the plots tab around them: no editor, no list, no edit
 * buttons. The page chooses the plots; the library draws them, and a click on a mark tells the page which rows it stands for.
 * @experimental May change or be removed without notice.
 */
export function renderCharts(o: ChartsOptions): ChartsHandle {
  const doc = o.container.ownerDocument;
  let plots = o.plots;
  let table = o.table;
  let drawn: Array<{ destroy: () => void }> = [];
  // The table read for drawing, kept so that other plots over the same table do not read it again.
  let prepared: PreparedTable | undefined;
  const handle: ChartsHandle = { issues: [], setTable, setPlots, setColumns, destroy };
  // The columns outlive a redraw.
  let columns = columnCount(o.columns);
  let cardColumns: CardColumns | undefined;
  const reader = o.columnKeys ? trackReader(o.container) : undefined;

  function setColumns(n: number | undefined): void {
    columns = columnCount(n);
    cardColumns?.set(columns);
  }

  function clear(): void {
    cardColumns?.destroy();
    cardColumns = undefined;
    for (const c of drawn) c.destroy();
    drawn = [];
    o.container.replaceChildren();
  }

  function draw(reread: boolean): void {
    clear();
    // A table that could not be read is read again, so its alert is written again.
    if (reread || !prepared) {
      const read = prepareTable(o.container, table, o.attributes);
      prepared = read.prepared;
      handle.issues = read.issues;
    }
    if (!prepared) return;
    const { items, words, ctx, binColors } = prepared;
    const chrome: ChartsChrome = { ...BARE_CHROME, ...o.chrome };
    const clickable = !!o.onSelect || (o.targets?.length ?? 0) > 0;

    const select = (points: ReadonlyArray<{ item: number }>, at: { x: number; y: number }, anchor: HTMLElement, info: { category?: string; group?: string } | undefined): void => {
      const selection = tableSelection(points, info, items, items, at);
      if (!selection) return;
      o.onSelect?.(selection);
      if ((o.targets?.length ?? 0) > 0) openTableMenu({ at, anchor, selection, targets: o.targets!, items, ctx, words });
    };

    const wrap = plots.length > 1 ? makeChartGridWrap(doc) : doc.createElement('div');
    markRoot(wrap);
    o.container.appendChild(wrap);
    for (const plot of plots) {
      const chart = renderPlotChart({
        ownerDocument: doc, waferLabel: i => items[i]?.label ?? '', binColors, chrome, readerColors: { dataColors: readDataColors(o.container) },
        ...(clickable ? {
          onSelectPoints: (points, at, anchor, info) => select(points, at, anchor, info),
          selectActionLabel: o.targets?.length ? `choose what to do with those ${words.row.many}` : `see those ${words.row.many}`,
          selectRangeLabel: words.row.many,
        } : {}),
      });
      chart.card.style.height = o.height ?? '360px';
      chart.setPlot(resolvePlot(plot, items, ctx));
      wrap.appendChild(chart.card);
      drawn.push(chart);
    }
    if (plots.length > 1) {
      cardColumns = createCardColumns({
        doc, root: wrap, initial: columns, ...(reader ? { ownsKey: (e: KeyboardEvent) => reader.at(e) } : {}),
        onChange: n => { columns = n; o.onColumnsChange?.(n); },
      });
    }
  }

  function setTable(next: DataTable): string[] {
    table = next;
    draw(true);
    return handle.issues;
  }

  function setPlots(next: PlotSpec[]): void {
    plots = next;
    draw(false);
  }

  function destroy(): void {
    clear();
    reader?.destroy();
  }

  draw(true);
  return handle;
}
