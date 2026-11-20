// A plots tab over a table of wafers: the host hands in rows (a product, a lot, a wafer, a date, how many dies fell in
// each bin) and the saved plots, and its readers build, edit and keep their own charts from the table's columns.
//
// Everything a reader sees is the library's own plots tab and editor: the same cards, the same filter, the same
// Edit, Duplicate and Delete, over plot items made from the table (`stats/waferTable.ts`). What differs is what a
// table cannot have: no tests, so no examples drawn from them and only the chart types a table can fill; no dies, so
// a click on a bar hands the host the wafers behind it (`onSelect`) instead of opening a drilldown.
//
// The library never stores anything: `plots` in, `onPlotsChange` out, as for Insights.

import { resolveBinColors } from '../renderer/binColors.js';
import type { FacetCuration } from '../stats/facets.js';
import type { FieldOption } from '../stats/plotData.js';
import { defaultPlot } from '../stats/plotData.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import { waferTableItems, type WaferTable } from '../stats/waferTable.js';
import { createPlotSection, type TableSelection, type TableTarget } from './plotTab.js';
import { createPlotStore, type PlotStore } from './plotStore.js';
import { CLR, FONT, SPACE } from './toolbar.js';

export type { TableSelection, TableTarget, WaferTable };

/** The chart types a table of wafers can draw: the others need tests. */
const TABLE_CHARTS = ['bar', 'line', 'box', 'scatter', 'histogram', 'control', 'heatmap'] as const;

export interface TablePlotsOptions {
  /** Where the tab is drawn. */
  container: HTMLElement;
  table: WaferTable;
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
}

export interface TablePlotsHandle {
  /** Why the table could not be read, when it could not: the container then says so. Empty when the tab is drawn. */
  issues: string[];
  /** Show a changed table (other pass bins, another selection), keeping the plots. Returns its issues, as `issues`. */
  setTable(table: WaferTable): string[];
  destroy(): void;
}

/** What New plot starts from: yield by the first column that divides the wafers into groups, else the usual suggestion. */
function starterFor(catalogue: readonly FieldOption[], id: string): PlotSpec {
  const by = catalogue.find(f => f.group === 'Wafer' && f.categorical && 'meta' in f.field && (f.distinct ?? 0) > 1 && (f.distinct ?? 0) <= 60);
  return by
    ? { id, chart: 'bar', fields: { x: by.field, y: { builtin: 'yield' }, color: { none: true } } }
    : defaultPlot(catalogue, id);
}

export function renderTablePlots(o: TablePlotsOptions): TablePlotsHandle {
  const doc = o.container.ownerDocument;
  const store: PlotStore = createPlotStore(o.plots, o.onPlotsChange);
  let section: { card: HTMLElement; destroy: () => void } | undefined;
  const handle: TablePlotsHandle = { issues: [], setTable, destroy };

  function clear(): void {
    section?.destroy();
    section = undefined;
    o.container.replaceChildren();
  }

  function setTable(table: WaferTable): string[] {
    clear();
    const read = waferTableItems(table);
    handle.issues = read.issues;
    if (read.issues.length) {
      const box = doc.createElement('div');
      box.setAttribute('role', 'alert');
      box.dataset.wmapTableIssues = '1';
      Object.assign(box.style, { color: CLR.warnText, background: CLR.warnBg, border: `1px solid ${CLR.warnBorder}`, padding: SPACE.md, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
      box.textContent = `The table cannot be shown: ${read.issues.join('. ')}`;
      o.container.appendChild(box);
      return read.issues;
    }
    const binColors = resolveBinColors(read.items.flatMap(it => it.dies), { passBins: table.passBins });
    section = createPlotSection({
      doc, store, items: [], testDefs: [], prepared: read.items, attributes: o.attributes,
      charts: TABLE_CHARTS, starter: starterFor, getBinColors: () => binColors,
      onSelect: o.onSelect, targets: o.targets, drilldown: o.drilldown,
    });
    o.container.appendChild(section.card);
    return [];
  }

  function destroy(): void {
    clear();
    store.flush();
  }

  setTable(o.table);
  return handle;
}
