// The Insights "Data" sub-tab: the population Insights is scoped to, as tables.
//
// Three views of the same scope, one at a time:
//   Statistics — one row per test (the test-values and functional tables).
//   Dies       — one row per die, wide (a column per test) or long (a row per die per test).
//   Wafers     — one row per wafer: yield, die counts, metadata (lot, split, …), per-test means.
//
// Why a tab rather than more buttons: Insights already owns the scope (the wafers
// in view), Group by, and the selection → chart drilldown, and reads the same
// in-memory data as the map. A table is another view of that scope.
//
// Every export goes through `exportCsv` (tableExport.ts): full-precision plain
// numbers, a Blob for a large table. What is exported is what is shown, in the
// order shown, except that the Dies view can also write long format.

import { listInWords, maxOf, medianOfSorted } from '../core/utils.js';
import type { Die } from '../core/dies.js';
import { isYieldEligibleDie } from '../core/dies.js';
import { testValue } from '../core/dieTable.js';
import { metadataDisplayValue } from '../core/metadata.js';
import { attributeLabel, buildFacetTable, facetValueOf, type FacetCuration } from '../stats/facets.js';
import { makeLabeledSelect } from './charts/chartShell.js';
import { tableToTsv, type CsvCell, type CsvColumn } from '../core/tableCsv.js';
import { commonMetadata } from '../stats/facets.js';
import { buildYieldData } from '../stats/yield.js';
import { binFieldOf, isParametricTest, type MetadataFieldDef, type TestDef } from '../renderer/buildWaferMap.js';
import { fmt as fmtValue, fmtRow } from '../renderer/fmt.js';
import { testLabel } from '../renderer/testLabel.js';
import { resolveDieColumns, type DieListDisplayOptions } from './dieList.js';
import { createVirtualTable, type ColumnFilter, type VirtualColumn, type VirtualTable } from './virtualTable.js';
import { exportCsv } from './tableExport.js';
import { CLR, FONT, LEADING, RADIUS, SPACE, controlStyle, openCommandMenu, wireControlHover, wireTooltip, type SaveTextHandler } from './toolbar.js';
import { buildTestSection, buildFunctionalTestSection, openFieldListCard, TABLE_CSV } from './summaryPanel.js';
import { pooledTestStatsSteps, type PooledTestStats } from '../stats/capability.js';
import { runChunked, type ChunkedRun } from './chunked.js';
import { capabilityShade, outOfLimitsShade, shadesAmong, shortfallShade } from './cellShade.js';
import type { InsightsItem } from './insightsTab.js';
import type { Wafer } from '../core/wafer.js';
import { patTests, waferPatVerdicts, PAT_VERDICT_LABEL, type DiePat } from '../stats/pat.js';
import { DIE_REGIONS, DIE_REGION_KEYS } from '../stats/dieRegions.js';
import { newPlotId, type PlotField, type PlotSpec } from '../stats/plotSpec.js';
import { conditionForFilter, plotForColumns } from '../stats/columnPlot.js';
import { applyConditions, passFailOf } from '../stats/plotData.js';
import { maxGroups } from '../stats/groupEffects.js';
import type { PlotCondition } from '../stats/plotSpec.js';
import { toPlotItems } from './plotItems.js';

export type DataView = 'statistics' | 'dies' | 'wafers';

/** What a table needs of a wafer. An `InsightsItem` fits; so does one wafer's share
 *  of a drilldown population, which has no `Wafer` object or stats of its own. */
export interface DataItem {
  label: string;
  dies: Die[];
  waferIndex: number;
  wafer?: Wafer;
  /** Every die of the wafer, when `dies` is a part of it: PAT limits are set from the whole wafer. Absent = `dies` is the wafer. */
  allDies?: Die[];
  /** The wafer's own pass bins: the Wafers view's yield judges by them. */
  passBins: readonly number[];
  statsSummary?: InsightsItem['statsSummary'];
}

export const DATA_VIEWS: ReadonlyArray<{ key: DataView; label: string; hint: string }> = [
  { key: 'statistics', label: 'Statistics', hint: 'One row per test: count, spread, limits and limit yield' },
  { key: 'wafers', label: 'Wafers', hint: 'One row per wafer: its attributes, die counts, yield and test means' },
  { key: 'dies', label: 'Dies', hint: 'One row per die, with its position, bins and every test' },
];

/** Rows Excel can open. A file with more is still valid; the reader is told. */
export const EXCEL_ROW_LIMIT = 1_048_576;
/** Cells above which Copy is not offered: a paste that size freezes the target. */
export const COPY_CELL_LIMIT = 200_000;
/** Parametric tests given a mean column in the Wafers view. */
export const WAFER_TEST_COLUMNS = 50;

export interface DataSectionDeps {
  doc: Document;
  items: DataItem[];
  /** Parametric tests of the scope. */
  testDefs: TestDef[];
  /** Every test of the scope, functional ones included. */
  allTestDefs: TestDef[];
  /** Active grouping, when any: Statistics then shows one block per group. */
  groups?: { key: string; items: DataItem[] }[];
  groupLabelText?: string;
  ringCount: number;
  /** Lot yield per wafer index (the figure every other yield display uses). */
  yieldByWaferIndex: ReadonlyMap<number, number | null>;
  onSaveText?: SaveTextHandler;
  /** The Statistics view's tables, built by the Insights tab (they are the
   *  test-values and functional cards that used to sit in Overview). */
  buildStatistics: (items: DataItem[]) => { cards: HTMLElement[]; destroy: () => void };
  /** Which views to offer. Default all three. */
  views?: readonly DataView[];
  /** Host display choices for the Dies table (`RenderOptions.dieList`): which metadata columns to show. */
  dieListOptions?: DieListDisplayOptions;
  /** Label/order hints for die metadata columns, e.g. `WaferMapResult.metadataFields`. */
  metadataFields?: MetadataFieldDef[];
  /** The host's own wafer attributes (`attributes` on the render options): the Wafers table names its columns by them. */
  attributes?: Record<string, FacetCuration>;
  /**
   * A die row was clicked: show that die on its wafer's map, on the test whose column was clicked (none for another
   * column). When set, Dies rows are clickable and say so.
   */
  onLocateDie?: (die: Die, waferIndex: number | undefined, testNumber?: number) => void;
  /**
   * A wafer row was clicked: open that wafer, on the test whose mean column was clicked, or on its bins for its yield.
   * When set, Wafers rows are clickable and say so.
   */
  onOpenWafer?: (waferIndex: number, label: string, testNumber?: number, view?: 'bins') => void;
  /** Set when the tables describe part of a population (a drilldown selection): what to say after the
   *  counts ("selected on W03"), and a wafer column and file-name tag so a file says so too. */
  population?: { phrase: string; fileTag: string };
  view: DataView;
  onViewChange: (view: DataView) => void;
  /** The wafer fields that divide the wafers, as Group by lists them: the Statistics view's By offers each. */
  byFields?: ReadonlyArray<{ key: string; label: string }>;
  /** What the Statistics view compares across: 'lot', 'wafer', 'site', 'group' (Group by's field) or 'field:<key>'. */
  statsBy?: string;
  onStatsByChange?: (by: string) => void;
  /** The Dies view's Wide | Long choice. */
  diesLayout: 'wide' | 'long';
  onDiesLayoutChange: (layout: 'wide' | 'long') => void;
  /** Column filters to start each table with, by view, and the way to hear of a change, so a view keeps its filters while the reader looks at another. */
  tableFilters?: Partial<Record<DataView, Record<string, ColumnFilter>>>;
  onTableFiltersChange?: (view: DataView, filters: Record<string, ColumnFilter>) => void;
  /**
   * Plot the columns ticked in the Wafers or Dies table, over the rows that pass the column filters. When set, those
   * tables offer a tick under each column that stands for a plot field, and a Plot columns button.
   */
  onPlotColumns?: (request: PlotColumnsRequest, anchor: HTMLElement) => void;
}

/** What Plot columns asks the host to draw: a starting plot and the rows it is drawn over. */
export interface PlotColumnsRequest {
  /** A draft the reader can change in the plot builder; kept only if they add it. */
  plot: PlotSpec;
  /** The population: the rows that pass the column filters, one entry per wafer (a part of a wafer's dies when filtered). */
  items: DataItem[];
  /** Who the rows are, read after a count: "in the table", "filtered by Site: 2". */
  population: string;
}

type RowScope = 'filtered' | 'all';

interface ViewResult {
  el: HTMLElement;
  destroy: () => void;
  /**
   * Views of several tables (Statistics): the tables on the view now, each with its title, for one Copy / Export CSV row
   * that asks which table when there is more than one. Read when a button is pressed: some tables arrive after the view.
   */
  tables?: () => Array<{ title: string; exportCsv: () => void | Promise<void>; copyText: () => string; copyAllowed: boolean }>;
  /** The wafer fields the same on every wafer, as label and value: named once, behind a link, not repeated as columns. */
  shared?: ReadonlyArray<readonly [string, string]>;
  /** The table, when the view is one: its filters and ticked columns drive the bar. */
  table?: VirtualTable<any>;
  /** Plot the ticked columns; absent when the view has no columns that stand for a plot field. */
  plot?: {
    /** Why the ticked columns cannot be plotted, or null when they can. Cheap: no rows are read. */
    check: (selected: number[]) => string | null;
    request: (selected: number[]) => PlotColumnsRequest;
  };
  /** Export / copy for views that have rows of their own (not Statistics). `scope`: the rows that pass the column filters, or all. */
  actions?: {
    exportCsv: (scope: RowScope) => void | Promise<void>;
    /** Whether the table is small enough to copy. */
    copyAllowed: (scope: RowScope) => boolean;
    copyText: (scope: RowScope) => string;
    /**
     * `line`: who is in the table and what a file holds, read every time. `howTo`: what a reader needs once (what a cell
     * is, what a click opens, the export's order and size), behind How to read this.
     */
    note: (scope: RowScope) => { line: string; howTo: string[] };
    /** The Dies view's Wide | Long choice, applied in place so the table keeps its sort and scroll. */
    setLayout?: (layout: 'wide' | 'long') => void;
  };
}

const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * The wafer fields of the items, in order of first appearance (text values only), split into those the same on every wafer
 * and those that differ. The one rule both the Wafers and the Dies tables use, so they name the same fields the same way.
 */
function waferFieldsOf(items: readonly DataItem[]): { metaOf: (item: DataItem, k: string) => string; constantKeys: string[]; varyingKeys: string[] } {
  const metaOf = (item: DataItem, k: string): string => metadataDisplayValue((item.wafer?.metadata as Record<string, unknown> | undefined)?.[k]) ?? '';
  const keys: string[] = [];
  for (const item of items) {
    for (const k of Object.keys(item.wafer?.metadata ?? {})) {
      if (!keys.includes(k) && metadataDisplayValue((item.wafer?.metadata as Record<string, unknown>)[k]) !== undefined) keys.push(k);
    }
  }
  const same = (k: string): boolean => items.length > 1 && items.every(it => metaOf(it, k) === metaOf(items[0], k));
  return { metaOf, constantKeys: keys.filter(same), varyingKeys: keys.filter(k => !same(k)) };
}

export function renderDataSection(deps: DataSectionDeps): { card: HTMLElement; destroy: () => void } {
  const { doc } = deps;
  const outer = doc.createElement('div');
  outer.dataset.wmapDataTab = '1';
  Object.assign(outer.style, { display: 'flex', flexDirection: 'column', gap: SPACE.md, minWidth: '0' } as Partial<CSSStyleDeclaration>);

  const bar = doc.createElement('div');
  Object.assign(bar.style, { display: 'flex', alignItems: 'center', gap: SPACE.md, flexWrap: 'wrap' } as Partial<CSSStyleDeclaration>);
  outer.appendChild(bar);

  const body = doc.createElement('div');
  Object.assign(body.style, { display: 'flex', flexDirection: 'column', gap: SPACE.md, minWidth: '0' } as Partial<CSSStyleDeclaration>);
  outer.appendChild(body);

  const offered = DATA_VIEWS.filter(v => !deps.views || deps.views.includes(v.key));
  const switcher = segmented(doc, 'Table', offered, deps.view, 'wmapDataView', v => deps.onViewChange(v as DataView));
  bar.appendChild(switcher.el);

  let result: ViewResult;
  switch (deps.view) {
    case 'dies':   result = buildDiesView(deps); break;
    case 'wafers': result = buildWafersView(deps); break;
    default:       result = buildStatisticsView(deps);
  }

  let syncBar: () => void = () => {};
  if (deps.view === 'dies') {
    const layout = segmented(doc, 'Export format', [
      { key: 'wide', label: 'Wide', hint: 'A column for each test' }, { key: 'long', label: 'Long', hint: 'A row for each die and test, the shape statistics tools prefer' },
    ], deps.diesLayout, 'wmapDataLayout', l => {
      layout.set(l);
      deps.onDiesLayoutChange(l as 'wide' | 'long');
      result.actions?.setLayout?.(l as 'wide' | 'long');
      syncBar();
    });
    wireTooltip(layout.el, 'Wide: a column per test. Long: a row per die per test, for tools that want tidy data. The table on screen is always wide.');
    // Named, so it is clear this changes the file and Copy, not the table on screen.
    const group = doc.createElement('span');
    Object.assign(group.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
    const caption = doc.createElement('span');
    caption.textContent = 'Export format:';
    Object.assign(caption.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
    group.append(caption, layout.el);
    bar.appendChild(group);
  }

  if (result.actions) {
    const actions = result.actions;
    const table = result.table;
    const plot = result.plot && deps.onPlotColumns ? result.plot : undefined;
    let scope: RowScope = 'filtered';

    // The count and what a file holds, read every time; then the fields the same on every wafer, behind a link; then what a
    // reader needs once, folded.
    const noteBox = doc.createElement('div');
    Object.assign(noteBox.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xs, color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
    const note = doc.createElement('div');
    note.dataset.wmapDataNote = '1';
    noteBox.appendChild(note);
    if (result.shared?.length) noteBox.appendChild(sharedFieldsLine(doc, result.shared));
    const how = doc.createElement('details');
    how.dataset.wmapDataHow = '1';
    const howSummary = doc.createElement('summary');
    howSummary.textContent = 'How to read this';
    Object.assign(howSummary.style, { cursor: 'pointer', width: 'fit-content' } as Partial<CSSStyleDeclaration>);
    wireControlHover(howSummary, 'bare');
    const howText = doc.createElement('div');
    Object.assign(howText.style, { marginTop: SPACE.xs, lineHeight: LEADING.base } as Partial<CSSStyleDeclaration>);
    how.append(howSummary, howText);
    noteBox.appendChild(how);
    outer.insertBefore(noteBox, body);

    const spacer = doc.createElement('div');
    spacer.style.flex = '1';
    bar.appendChild(spacer);

    // Which rows a file or a copy holds: shown only while a filter is on, since otherwise there is one answer.
    const rowsSeg = segmented(doc, 'Rows to export', [
      { key: 'filtered', label: 'Filtered', hint: 'Only the rows that pass the column filters, in the order shown' },
      { key: 'all', label: 'All', hint: 'Every row of the table, in the order shown, whatever the filters' },
    ], scope, 'wmapDataScope', k => { scope = k as RowScope; rowsSeg.set(k); syncBar(); });
    const rowsGroup = doc.createElement('span');
    rowsGroup.dataset.wmapDataScopeGroup = '1';
    Object.assign(rowsGroup.style, { display: 'none', alignItems: 'center', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
    const rowsCaption = doc.createElement('span');
    rowsCaption.textContent = 'Rows:';
    Object.assign(rowsCaption.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
    rowsGroup.append(rowsCaption, rowsSeg.el);
    wireTooltip(rowsSeg.el, 'Export CSV and Copy: only the rows that pass the column filters, or every row. This does not change the table on screen.');

    const clearBtn = actionButton(doc, 'Clear filters');
    clearBtn.dataset.wmapDataClearFilters = '1';
    clearBtn.style.display = 'none';
    wireTooltip(clearBtn, 'Remove every column filter');
    clearBtn.addEventListener('click', () => table?.clearFilters());

    // Plot columns is a mode: the button starts it (ticks appear under the headings), then draws the ticked columns.
    const plotBtn = plot ? actionButton(doc, 'Plot columns') : null;
    const plotCancel = plot ? actionButton(doc, 'Cancel') : null;
    if (plotBtn && plotCancel) {
      plotBtn.dataset.wmapDataPlot = '1';
      plotCancel.dataset.wmapDataPlotCancel = '1';
      plotCancel.style.display = 'none';
      wireTooltip(plotCancel, 'Stop choosing columns to plot');
      plotCancel.addEventListener('click', () => table!.setSelecting(false));
      plotBtn.addEventListener('click', () => {
        if (!table!.selecting) { table!.setSelecting(true); return; }
        if (plotBtn.getAttribute('aria-disabled') === 'true') return;
        deps.onPlotColumns!(plot!.request(table!.selectedColumns()), plotBtn);
      });
    }

    const exportBtn = actionButton(doc, 'Export CSV');
    exportBtn.dataset.wmapDataExport = '1';
    exportBtn.addEventListener('click', () => {
      if (exportBtn.disabled) return;
      const idle = exportBtn.textContent;
      const pending = actions.exportCsv(scope);
      if (!pending) return;
      exportBtn.disabled = true;
      exportBtn.setAttribute('aria-busy', 'true');
      void pending.catch(() => { /* the host reports a failed save */ }).finally(() => {
        exportBtn.disabled = false;
        exportBtn.removeAttribute('aria-busy');
        exportBtn.textContent = idle;
      });
    });
    const copyBtn = actionButton(doc, 'Copy');
    copyBtn.dataset.wmapDataCopy = '1';
    wireTooltip(copyBtn, () => (actions.copyAllowed(scope)
      ? 'Copy the table as tab-separated text, to paste into a spreadsheet'
      : `Too large to copy (over ${COPY_CELL_LIMIT.toLocaleString()} cells). Use Export CSV.`));
    copyBtn.addEventListener('click', () => {
      if (!actions.copyAllowed(scope)) return;
      const text = actions.copyText(scope);
      const clip = doc.defaultView?.navigator?.clipboard;
      if (!clip) return;
      const idle = copyBtn.textContent;
      void clip.writeText(text).then(() => {
        copyBtn.textContent = 'Copied';
        doc.defaultView?.setTimeout(() => { copyBtn.textContent = idle; }, 1500);
      }).catch(() => { /* clipboard refused; nothing to report */ });
    });
    bar.append(rowsGroup, clearBtn);
    if (plotBtn && plotCancel) bar.append(plotCancel, plotBtn);
    bar.append(copyBtn, exportBtn);

    let plotReason = '';
    if (plotBtn) {
      wireTooltip(plotBtn, () => (!table!.selecting
        ? 'Choose columns to plot: a tick appears under each heading that can be plotted'
        : plotReason || 'Open the plot builder on the ticked columns, over the rows shown'));
    }

    syncBar = () => {
      const filtered = !!table && table.filterSummary() !== '';
      if (!filtered && scope !== 'filtered') { scope = 'filtered'; rowsSeg.set('filtered'); }
      rowsGroup.style.display = filtered ? 'inline-flex' : 'none';
      clearBtn.style.display = filtered ? '' : 'none';
      const copyOk = actions.copyAllowed(scope);
      copyBtn.disabled = !copyOk;
      const pickedNow = table?.selecting ? table.selectedColumns() : [];
      const whyNot = plot && table?.selecting && pickedNow.length ? plot.check(pickedNow) : null;
      // While choosing, say what to do, or why the ticked columns cannot be drawn together: a greyed button alone does not.
      const said = actions.note(scope);
      note.textContent = said.line + (plot && table?.selecting ? ` ${whyNot ?? 'Tick the columns to plot, then press Plot.'}` : '');
      howText.textContent = said.howTo.join(' ');
      how.style.display = said.howTo.length ? '' : 'none';
      if (plotBtn && plotCancel && table) {
        const picked = table.selectedColumns();
        const why = table.selecting ? plot!.check(picked) : null;
        plotReason = why ?? '';
        plotBtn.setAttribute('aria-disabled', why ? 'true' : 'false');
        plotBtn.style.opacity = why ? '0.6' : '';
        plotBtn.textContent = !table.selecting ? 'Plot columns' : picked.length ? `Plot (${picked.length})` : 'Plot';
        plotCancel.style.display = table.selecting ? '' : 'none';
      }
    };
    table?.subscribe(() => { deps.onTableFiltersChange?.(deps.view, table.filters()); syncBar(); });
    syncBar();
  }

  // A view of several tables (Statistics) has one Copy / Export CSV row too; with more than one table, each button asks which.
  if (result.tables) {
    const tables = result.tables;
    const spacer = doc.createElement('div');
    spacer.style.flex = '1';
    const pick = (btn: HTMLElement, label: string, act: (t: ReturnType<typeof tables>[number]) => void): void => {
      const list = tables();
      if (list.length === 1) { act(list[0]); return; }
      if (!list.length) return;
      openCommandMenu(btn.getBoundingClientRect(), btn, list.map(t => ({ label: t.title, active: false, action: true, closeMenu: true, onClick: () => act(t) })), label, { trigger: btn });
    };
    const copyBtn = actionButton(doc, 'Copy');
    copyBtn.dataset.wmapDataCopy = '1';
    wireTooltip(copyBtn, () => (tables().length > 1 ? 'Copy one of the tables as tab-separated text, to paste into a spreadsheet' : 'Copy the table as tab-separated text, to paste into a spreadsheet'));
    copyBtn.addEventListener('click', () => pick(copyBtn, 'Copy which table', t => {
      if (!t.copyAllowed) return;
      const clip = doc.defaultView?.navigator?.clipboard;
      if (!clip) return;
      const idle = copyBtn.textContent;
      void clip.writeText(t.copyText()).then(() => {
        copyBtn.textContent = 'Copied';
        doc.defaultView?.setTimeout(() => { copyBtn.textContent = idle; }, 1500);
      }).catch(() => { /* clipboard refused; nothing to report */ });
    }));
    const exportBtn = actionButton(doc, 'Export CSV');
    exportBtn.dataset.wmapDataExport = '1';
    wireTooltip(exportBtn, () => (tables().length > 1 ? 'Save one of the tables as a CSV file' : 'Save the table as a CSV file'));
    exportBtn.addEventListener('click', () => pick(exportBtn, 'Export which table', t => { void t.exportCsv(); }));
    bar.append(spacer, copyBtn, exportBtn);
  }

  body.appendChild(result.el);
  return { card: outer, destroy: () => result.destroy() };
}

// ── Statistics ───────────────────────────────────────────────────────────────

function buildStatisticsView(deps: DataSectionDeps): ViewResult {
  const { doc } = deps;
  const wrap = doc.createElement('div');
  Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg, minWidth: '0' } as Partial<CSSStyleDeclaration>);
  const destroyFns: Array<() => void> = [];

  // By: what the statistics are compared across. The lot (or Group by's groups), each wafer, each test site, or a wafer
  // field: one table, a row per test and group, so statistics by site or by split are a table rather than a chart hunt.
  const byOptions = statsByOptions(deps);
  const by = byOptions.some(o => o.value === deps.statsBy) ? deps.statsBy! : byOptions[0].value;
  if (byOptions.length > 1 && deps.onStatsByChange) {
    const row = doc.createElement('div');
    row.appendChild(makeLabeledSelect('By', byOptions, by, v => deps.onStatsByChange!(v), { hook: 'stats-by', ownerDocument: doc, hint: 'Compare each test’s statistics across the wafers, the test sites or a wafer field' }));
    wrap.appendChild(row);
  }
  if (by !== 'lot' && by !== 'group') {
    const across = statsByGroups(deps, by);
    const label = byOptions.find(o => o.value === by)!.label;
    const compared = across.length > 1 ? buildGroupStatsTable({ ...deps, groupLabelText: label }, across) : null;
    if (compared) { wrap.appendChild(compared.el); destroyFns.push(compared.destroy); }
    else {
      const none = doc.createElement('div');
      none.textContent = `No test statistics to compare by ${label.toLowerCase()}.`;
      Object.assign(none.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
      wrap.appendChild(none);
    }
    return { el: wrap, destroy: () => { for (const d of destroyFns) d(); }, tables: statsTables(deps, wrap) };
  }
  const groups = deps.groups && deps.groups.length > 0 ? deps.groups : undefined;
  const blocks = groups ?? [{ key: '', items: deps.items }];
  // With groups, every test's statistics for every group in one table, a test's groups side by side, above each group's own.
  if (groups && groups.length > 1) {
    const compared = buildGroupStatsTable(deps, groups);
    if (compared) { wrap.appendChild(compared.el); destroyFns.push(compared.destroy); }
  }
  for (const g of blocks) {
    // A group's tables sit in a block of their own, so the export can name the group.
    const block = groups ? doc.createElement('div') : wrap;
    if (groups) {
      block.dataset.wmapStatsGroup = `${deps.groupLabelText ?? 'Group'}: ${g.key}`;
      Object.assign(block.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg, minWidth: '0' } as Partial<CSSStyleDeclaration>);
      const h = doc.createElement('div');
      h.textContent = `${deps.groupLabelText ?? 'Group'}: ${g.key}`;
      Object.assign(h.style, { fontWeight: '700', color: CLR.text, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
      block.appendChild(h);
      wrap.appendChild(block);
    }
    const built = deps.buildStatistics(g.items);
    destroyFns.push(built.destroy);
    for (const c of built.cards) block.appendChild(c);
  }
  if (!wrap.querySelector('table') && !wrap.textContent) {
    wrap.textContent = 'No test statistics to show for these wafers.';
    Object.assign(wrap.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
  }
  return { el: wrap, destroy: () => { for (const d of destroyFns) d(); }, tables: statsTables(deps, wrap) };
}

/** One test's statistics for one group, as a row of the comparison table. */
interface GroupStatsRow {
  def: TestDef;
  group: string;
  count: number; min: number; q1: number; median: number; mean: number; q3: number; max: number; stddev: number;
  ppk: number | null;
  /** The mean's shade among the same test's other groups. */
  meanShade?: string;
  /** Formats every value of this test, in every group, in one unit (`fmtRow`). */
  fmtValue?: (v: number) => string;
  /** The share inside limits, tinted when it falls short of the best group's. */
  yieldShade?: string;
  /** The share of dies inside the test's spec limits, in percent, when it has limits. */
  limitYield: number | undefined;
  /** Dies below the low limit and above the high limit, when the test has that limit. */
  below?: number;
  above?: number;
}

/**
 * Every parametric test's statistics for every group in one table: a row per test and group, a test's groups next to
 * each other so they can be read across, with the Ppk and the share inside limits. Built in slices, as each group's own
 * statistics card is, so a large lot does not hold the page while it works.
 */
/** The Statistics view's By choices: the lot (or Group by's field), each wafer, each test site, each wafer field. */
function statsByOptions(deps: DataSectionDeps): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  if (deps.groups && deps.groups.length > 1) out.push({ value: 'group', label: deps.groupLabelText ?? 'Group' });
  out.push({ value: 'lot', label: deps.items.length > 1 ? 'Lot' : 'Wafer' });
  if (deps.items.length > 1) out.push({ value: 'wafer', label: 'Wafer' });
  const sites = new Set<number>();
  for (const it of deps.items) for (const d of it.dies) if (d.siteNum !== undefined) { sites.add(d.siteNum); if (sites.size > 1) break; }
  if (sites.size > 1) out.push({ value: 'site', label: 'Site' });
  // A field is offered when it puts the wafers in at least two groups of two or more on average: one group per wafer (a
  // date, a wafer ID) is By Wafer again.
  for (const f of deps.byFields ?? []) {
    const values = new Set(deps.items.map(it => facetValueOf(it.wafer?.metadata, f.key, deps.attributes)).filter(v => v !== undefined));
    if (values.size >= 2 && values.size <= deps.items.length / 2) out.push({ value: `field:${f.key}`, label: f.label });
  }
  return out;
}

/** The groups a By choice compares: each wafer, the dies of each site, or the wafers of each value of a field. */
function statsByGroups(deps: DataSectionDeps, by: string): Array<{ key: string; items: DataItem[] }> {
  if (by === 'wafer') return deps.items.map(it => ({ key: it.label, items: [it] }));
  if (by === 'site') {
    const bySite = new Map<number, DataItem[]>();
    for (const it of deps.items) {
      const parts = new Map<number, Die[]>();
      for (const d of it.dies) if (d.siteNum !== undefined) (parts.get(d.siteNum) ?? parts.set(d.siteNum, []).get(d.siteNum)!).push(d);
      for (const [site, dies] of parts) (bySite.get(site) ?? bySite.set(site, []).get(site)!).push({ ...it, dies, allDies: it.allDies ?? it.dies });
    }
    return [...bySite].sort((a, b) => a[0] - b[0]).map(([site, items]) => ({ key: `Site ${site}`, items }));
  }
  if (by.startsWith('field:')) {
    const key = by.slice('field:'.length);
    const byValue = new Map<string, DataItem[]>();
    for (const it of deps.items) {
      const v = facetValueOf(it.wafer?.metadata, key, deps.attributes);
      if (v === undefined) continue;
      (byValue.get(v) ?? byValue.set(v, []).get(v)!).push(it);
    }
    return [...byValue].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([k, items]) => ({ key: k, items }));
  }
  return [];
}

function buildGroupStatsTable(deps: DataSectionDeps, groups: ReadonlyArray<{ key: string; items: DataItem[] }>): { el: HTMLElement; destroy: () => void } | null {
  const { doc } = deps;
  const defs = deps.testDefs.filter((d): d is TestDef & { testNumber: number } => d.testNumber !== undefined && isParametricTest(d));
  if (defs.length === 0) return null;
  const groupLabel = deps.groupLabelText ?? 'Group';

  const wrap = doc.createElement('div');
  wrap.dataset.wmapGroupStats = '1';
  Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.sm, minWidth: '0' } as Partial<CSSStyleDeclaration>);
  const head = doc.createElement('div');
  Object.assign(head.style, { display: 'flex', alignItems: 'center', gap: SPACE.md, flexWrap: 'wrap' } as Partial<CSSStyleDeclaration>);
  const title = doc.createElement('div');
  title.textContent = `Compared across ${groupLabel}`;
  Object.assign(title.style, { fontWeight: '700', color: CLR.text, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
  head.appendChild(title);
  const body = doc.createElement('div');
  body.textContent = 'Computing test statistics…';
  Object.assign(body.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
  wrap.append(head, body);

  const pooled = new Map<string, PooledTestStats>();
  let pending = groups.length;
  let table: { destroy: () => void } | undefined;
  let destroyed = false;
  const finish = (): void => {
    if (destroyed) return;
    const rows: GroupStatsRow[] = [];
    for (const def of defs) {
      for (const g of groups) {
        const p = pooled.get(g.key);
        const stat = p?.stats.get(def.testNumber);
        if (!p || !stat) continue;
        const tally = p.specTally.get(def.testNumber);
        rows.push({
          def, group: g.key, count: stat.count, min: stat.min, q1: stat.q1, median: stat.median, mean: stat.mean, q3: stat.q3, max: stat.max, stddev: stat.stddev,
          ppk: p.capability.find(c => c.testNumber === def.testNumber)?.ppk ?? null,
          limitYield: tally && tally.n > 0 ? 100 * (1 - tally.fail / tally.n) : undefined,
          below: tally && def.limitLow !== undefined ? tally.low : undefined,
          above: tally && def.limitHigh !== undefined ? tally.high : undefined,
        });
      }
    }
    if (rows.length === 0) { wrap.remove(); return; }
    // Each test's group means among each other: where one group sits away from the rest.
    const byTest = new Map<number, GroupStatsRow[]>();
    for (const r of rows) { const l = byTest.get(r.def.testNumber!); if (l) l.push(r); else byTest.set(r.def.testNumber!, [r]); }
    for (const list of byTest.values()) {
      // One unit for the test across its groups, chosen from the middle group's median.
      const medians = list.map(r => r.median).sort((a, b) => a - b);
      const f = fmtRow(medians[Math.floor(medians.length / 2)], list[0].def.unit, list[0].def.name);
      for (const r of list) r.fmtValue = f;
      const among = shadesAmong(list.map(r => r.mean), f);
      // The share inside limits is short when it falls below the best group's, by the report's rule.
      const best = maxOf(list.map(r => r.limitYield ?? -Infinity));
      list.forEach((r, i) => { r.meanShade = among[i]; r.yieldShade = r.limitYield === undefined || !Number.isFinite(best) ? undefined : shortfallShade(r.limitYield - best, { reference: best, dies: r.count }); });
    }
    const value = (pick: (r: GroupStatsRow) => number): Pick<VirtualColumn<GroupStatsRow>, 'get' | 'numeric' | 'sortKey'> => ({
      get: r => (r.fmtValue ?? (v => fmtValue(v, r.def.unit)))(pick(r)), numeric: true, sortKey: pick,
    });
    const plain = (pick: (r: GroupStatsRow) => number | undefined, text: (v: number) => string): Pick<VirtualColumn<GroupStatsRow>, 'get' | 'numeric' | 'sortKey'> => ({
      get: r => { const v = pick(r); return v === undefined || !Number.isFinite(v) ? '' : text(v); }, numeric: true, sortKey: r => { const v = pick(r); return v === undefined || !Number.isFinite(v) ? undefined : v; },
    });
    const cols: VirtualColumn<GroupStatsRow>[] = [
      { header: 'Test', get: r => `${testLabel(r.def, r.def.testNumber)}${r.def.unit ? ` (${r.def.unit})` : ''}` },
      { header: groupLabel, get: r => r.group },
      { header: 'N', ...plain(r => r.count, v => String(v)) },
      { header: 'Min', ...value(r => r.min) },
      { header: 'Q1', ...value(r => r.q1) },
      { header: 'Median', ...value(r => r.median) },
      { header: 'Mean', ...value(r => r.mean), shade: r => r.meanShade },
      { header: 'Q3', ...value(r => r.q3) },
      { header: 'Max', ...value(r => r.max) },
      { header: 'Std dev', ...value(r => r.stddev) },
      { header: 'Below lo', ...plain(r => r.below, v => v.toLocaleString('en-GB')) },
      { header: 'Above hi', ...plain(r => r.above, v => v.toLocaleString('en-GB')) },
      { header: 'Ppk', ...plain(r => r.ppk ?? undefined, v => v.toFixed(2)), shade: r => capabilityShade(r.ppk) },
      { header: 'Limit yield %', ...plain(r => r.limitYield, v => v.toFixed(1)), shade: r => r.yieldShade },
    ];
    const vt = createVirtualTable<GroupStatsRow>({ columns: cols, rows, ariaLabel: `Statistics by ${groupLabel} (${rows.length})`, ownerDocument: doc });
    vt.el.style.maxHeight = '50vh';
    vt.el.style.minHeight = '120px';
    table = vt;
    const csvCols = (): CsvColumn<GroupStatsRow>[] => [
      { header: 'Test number', get: r => r.def.testNumber ?? null },
      { header: 'Test', get: r => testLabel(r.def, r.def.testNumber) },
      { header: 'Unit', get: r => r.def.unit ?? '' },
      { header: groupLabel, get: r => r.group },
      { header: 'N', get: r => r.count }, { header: 'Min', get: r => r.min }, { header: 'Q1', get: r => r.q1 }, { header: 'Median', get: r => r.median },
      { header: 'Mean', get: r => r.mean }, { header: 'Q3', get: r => r.q3 }, { header: 'Max', get: r => r.max }, { header: 'Std dev', get: r => r.stddev },
      { header: 'Below lo', get: r => r.below ?? null }, { header: 'Above hi', get: r => r.above ?? null },
      { header: 'Ppk', get: r => r.ppk }, { header: 'Limit yield %', get: r => r.limitYield ?? null },
    ];
    // Exported from the view's one Copy / Export CSV row, as the other statistics tables are.
    wrap.dataset.wmapTableCsv = 'group-stats';
    TABLE_CSV.set(wrap, {
      title: `Compared across ${groupLabel}`,
      fileName: `statistics-by-${groupLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`,
      build: () => ({ columns: csvCols() as CsvColumn<any>[], rows: [...vt.orderedRows()] }),
      save: () => exportCsv(csvCols(), vt.orderedRows(), `statistics-by-${groupLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`, deps.onSaveText, { rowCount: rows.length }),
    });
    body.replaceWith(vt.el);
  };

  const runs: ChunkedRun[] = [];
  for (const g of groups) {
    runs.push(runChunked(pooledTestStatsSteps(g.items.map(it => ({ dies: it.dies })), defs), {
      onDone: p => { pooled.set(g.key, p); if (--pending === 0) finish(); },
    }));
  }
  return { el: wrap, destroy: () => { destroyed = true; for (const r of runs) r.cancel(); table?.destroy(); } };
}

// ── Dies ─────────────────────────────────────────────────────────────────────

/**
 * The PAT columns of a Dies table: each die's verdict on its own wafer, and the tests that put an outlier outside. Only
 * wafers whose dies are all there (a part of a wafer is not the population its limits describe, so a selection without
 * the whole wafer behind it gets none), and only when the lot has tests PAT can judge.
 */
function diePatColumns(items: readonly DataItem[], defs: TestDef[], isPart: boolean): NonNullable<Parameters<typeof resolveDieColumns>[2]>['patColumns'] {
  if (patTests(defs).length === 0) return undefined;
  const byDie = new Map<Die, DiePat>();
  for (const it of items) {
    const whole = it.allDies ?? (isPart ? undefined : it.dies);
    if (!whole) continue;
    const verdicts = waferPatVerdicts(whole, defs, it.passBins);
    whole.forEach((d, i) => byDie.set(d, verdicts[i]));
  }
  if (byDie.size === 0) return undefined;
  const name = (tn: number) => { const d = defs.find(x => x.testNumber === tn); return d ? testLabel(d, tn) : `Test ${tn}`; };
  let anyOutlier = false;
  for (const v of byDie.values()) if (v.verdict === 'outlier') { anyOutlier = true; break; }
  return {
    verdict: d => { const v = byDie.get(d)?.verdict; return v ? PAT_VERDICT_LABEL[v] : undefined; },
    tests: d => { const v = byDie.get(d); return v?.verdict === 'outlier' ? v.tests.map(name).join('; ') : ''; },
    anyOutlier,
  };
}

/** What a filtered table holds and what a file of it will hold, in words. */
/** The statistics tables on `wrap`, from what each registered (`TABLE_CSV`), in the order shown. */
function statsTables(deps: DataSectionDeps, wrap: HTMLElement): NonNullable<ViewResult['tables']> {
  return () => [...wrap.querySelectorAll<HTMLElement>('[data-wmap-table-csv]')].flatMap(el => {
    const t = TABLE_CSV.get(el);
    if (!t) return [];
    const group = el.closest<HTMLElement>('[data-wmap-stats-group]')?.dataset.wmapStatsGroup;
    const title = group ? `${t.title}, ${group}` : t.title;
    return [{
      title,
      exportCsv: () => t.save(),
      copyText: () => { const b = t.build(); return tableToTsv(b.columns, b.rows); },
      copyAllowed: (() => { const b = t.build(); return b.rows.length * b.columns.length <= COPY_CELL_LIMIT; })(),
    }];
  });
}

/** What the column filters keep and what a file holds, for the note's first line; empty with no filter on. */
function scopeNote(table: VirtualTable<unknown>, scope: RowScope, noun: (n: number) => string): string {
  const summary = table.filterSummary();
  if (!summary) return '';
  return scope === 'filtered'
    ? ` Filtered by ${summary}. A file holds the ${noun(table.length)} shown, of ${table.totalLength.toLocaleString()}.`
    : ` Filtered by ${summary}. A file holds all ${noun(table.totalLength)}: the filters are not applied.`;
}

/**
 * "22 fields are the same on every wafer ▸": a link that opens the fields in the card the lot details strip's
 * "N more fields" opens, so they read as one list instead of a run-on line, and are not repeated down a column.
 */
function sharedFieldsLine(doc: Document, pairs: ReadonlyArray<readonly [string, string]>): HTMLElement {
  const b = doc.createElement('button');
  b.type = 'button';
  b.dataset.wmapDataShared = String(pairs.length);
  b.textContent = `${pairs.length === 1 ? '1 field is' : `${pairs.length} fields are`} the same on every wafer ▸`;
  b.setAttribute('aria-expanded', 'false');
  b.setAttribute('aria-haspopup', 'dialog');
  Object.assign(b.style, { ...controlStyle('bare'), color: CLR.iconActive, alignSelf: 'flex-start', fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
  wireControlHover(b, 'bare');
  wireTooltip(b, 'Fields every wafer here shares. They are not columns of the table; every export holds them.');
  let close: (() => void) | null = null;
  b.addEventListener('click', () => {
    if (close) { close(); return; }
    close = openFieldListCard({ anchor: b, trigger: b, pairs, label: 'Fields the same on every wafer', onClose: () => { close = null; } });
  });
  return b;
}

/** The file-name tag for a filtered file, so it is never mistaken for the whole table. */
const filteredTag = (table: VirtualTable<unknown>, scope: RowScope): string => (scope === 'filtered' && table.filterSummary() ? '-filtered' : '');

/** The plot fields of a die table's columns, by the heading the table gives them. */
const DIE_BUILTIN_BY_LABEL: Record<string, PlotField> = {
  X: { builtin: 'x' }, Y: { builtin: 'y' }, Site: { builtin: 'site' }, 'Hard bin': { builtin: 'hbin' }, 'Soft bin': { builtin: 'sbin' }, 'Pass / fail': { builtin: 'passFail' }, Wafer: { builtin: 'wafer' },
  ...Object.fromEntries(DIE_REGION_KEYS.map(k => [DIE_REGIONS[k].label, { builtin: k } as PlotField])),
};

/**
 * Check and build the plot of ticked columns: `fields[i]` is column i's plot field.
 *
 * The column filters go with the chart where a chart filter can say the same: a range on a number, a list of categories.
 * Those become the plot's own filter (`where`), so a chart saved from here keeps them and the plot builder shows them. The
 * rest (blank cells kept, a list on a number, a column with no plot field) cannot be saved: the chart is drawn over the
 * rows they leave, and its population says so. A translation is trusted only when it keeps exactly the rows the table
 * does; otherwise none is carried.
 */
function columnPlot<R>(
  deps: DataSectionDeps, table: VirtualTable<R>, fields: ReadonlyArray<PlotField | undefined>, headers: readonly string[], level: 'die' | 'wafer',
  itemsOf: (rows: Iterable<R>) => DataItem[],
): NonNullable<ViewResult['plot']> {
  const plotOf = (selected: number[]) => plotForColumns(
    selected.map(i => ({ field: fields[i]!, label: headers[i] })), level, newPlotId());

  /** The filters split into those the chart carries and those it cannot. */
  const split = (): { conditions: PlotCondition[]; notSaved: string[] } => {
    const filters = table.filters();
    const conditions: PlotCondition[] = [];
    const carried: string[] = [];
    const notSaved: string[] = [];
    headers.forEach((h, i) => {
      const f = filters[h];
      if (!f) return;
      const field = fields[i];
      const c = field ? conditionForFilter(field, f) : undefined;
      if (c && !('reason' in c)) { conditions.push(c); carried.push(h); } else notSaved.push(h);
    });
    if (conditions.length === 0) return { conditions, notSaved };
    // Trust the translation only if the chart keeps exactly what the table does.
    const over = toPlotItems(itemsOf(table.rowsPassing(notSaved)).map(it => ({ ...it, ringCount: deps.ringCount })));
    const kept = applyConditions(conditions, over, { testDefs: deps.allTestDefs, curation: deps.attributes });
    const same = !kept.issue && (level === 'wafer' ? kept.wafers.kept : kept.dies.kept) === table.length;
    return same ? { conditions, notSaved } : { conditions: [], notSaved: Object.keys(filters) };
  };

  return {
    check: selected => { const r = plotOf(selected); return 'problem' in r ? r.problem : null; },
    request: selected => {
      const r = plotOf(selected);
      if ('problem' in r) throw new Error(r.problem);
      const { conditions, notSaved } = split();
      const plot = conditions.length ? { ...r.plot, where: { conditions } } : r.plot;
      return {
        plot,
        items: itemsOf(table.rowsPassing(notSaved)),
        population: notSaved.length ? `filtered by ${table.filterSummary(notSaved)} (not saved with the chart)` : 'in the table',
      };
    },
  };
}

function buildDiesView(deps: DataSectionDeps): ViewResult {
  const { doc, items } = deps;
  const waferLabelByDie = new WeakMap<Die, string>();
  const waferByDie = new WeakMap<Die, Wafer>();
  const waferIndexByDie = new WeakMap<Die, number>();
  const itemByDie = new WeakMap<Die, DataItem>();
  const dies: Die[] = [];
  let anyWafer = false;
  for (const item of items) {
    if (item.wafer) anyWafer = true;
    for (const d of item.dies) {
      itemByDie.set(d, item);
      waferLabelByDie.set(d, item.label);
      waferIndexByDie.set(d, item.waferIndex);
      if (item.wafer) waferByDie.set(d, item.wafer);
      dies.push(d);
    }
  }
  if (dies.length === 0) return emptyView(doc, 'No dies to show.');

  const patColumns = diePatColumns(items, deps.allTestDefs, !!deps.population);
  const { columns, visibleColumns } = resolveDieColumns(dies, deps.allTestDefs, {
    ...deps.dieListOptions,
    ...(patColumns ? { patColumns } : {}),
    metadataFields: deps.metadataFields,
    extraColumn: items.length > 1 || deps.population ? { label: 'Wafer', get: d => waferLabelByDie.get(d) } : undefined,
    getWafer: anyWafer ? (d => waferByDie.get(d)) : undefined,
    ringCount: deps.ringCount,
    waferMetadata: items.some(it => it.wafer) ? commonMetadata(items.map(it => ({ metadata: it.wafer?.metadata }))) : undefined,
    attributes: deps.attributes,
    ownerDocument: doc,
  });

  // The wafer fields that group the wafers in view (the fields Group by offers: one with a value of its own on every wafer,
  // a timestamp or a serial, is left to the Wafers table), as columns after Wafer, so the dies can be filtered, sorted and
  // plotted by them. The field Group by is set to comes first. The fields the same on every wafer are named behind a link.
  const fields = waferFieldsOf(items);
  // A field with nearly as many values as wafers (`maxGroups`, the limit every surface that groups wafers uses) names the
  // wafers rather than grouping them; dates count by their day, as the field list groups them.
  const groupsOf = (k: string): number => new Set(items.map(it => facetValueOf(it.wafer?.metadata, k, deps.attributes) ?? '')).size;
  const grouping = items.length > 1
    ? buildFacetTable(items.map(it => ({ metadata: it.wafer?.metadata })), { facetableOnly: true, curation: deps.attributes })
      .filter(f => f.splittable && fields.varyingKeys.includes(f.key) && groupsOf(f.key) <= maxGroups(items.length)).map(f => f.key)
    : [];
  const groupKey = deps.groupLabelText ? grouping.find(k => attributeLabel(k, deps.attributes) === deps.groupLabelText) : undefined;
  const waferKeys = groupKey ? [groupKey, ...grouping.filter(k => k !== groupKey)] : grouping;
  const taken = new Set(columns.map(c => c.label));
  const waferFieldColumns = waferKeys
    .map(k => ({ key: k, column: { label: attributeLabel(k, deps.attributes), get: (d: Die) => { const it = itemByDie.get(d); return it ? fields.metaOf(it, k) : ''; } } }))
    .filter(w => !taken.has(w.column.label));
  const metaFieldOf = new Map<unknown, PlotField>(waferFieldColumns.map(w => [w.column, { meta: w.key } as PlotField]));
  // Whether each die passes, by its wafer's pass bins, after the bins: the share of Pass is the yield, and a filter on Fail
  // keeps the failing dies whatever bins each wafer passes.
  if (!taken.has('Pass / fail') && dies.some(d => d.hbin !== undefined || d.sbin !== undefined)) {
    const passSets = new Map<DataItem, ReadonlySet<number>>();
    const passColumn = { label: 'Pass / fail', get: (d: Die) => {
      const it = itemByDie.get(d);
      if (!it) return '';
      let set = passSets.get(it);
      if (!set) { set = new Set(it.passBins); passSets.set(it, set); }
      return passFailOf(d, set) ?? '';
    } } as (typeof columns)[number];
    const afterBins = (list: typeof columns): typeof columns => {
      const at = Math.max(list.findIndex(c => c.label === 'Soft bin'), list.findIndex(c => c.label === 'Hard bin'));
      const out = [...list];
      out.splice(at >= 0 ? at + 1 : out.length, 0, passColumn);
      return out;
    };
    columns.splice(0, columns.length, ...afterBins(columns));
    visibleColumns.splice(0, visibleColumns.length, ...afterBins(visibleColumns));
  }
  if (waferFieldColumns.length) {
    const after = (list: typeof columns): typeof columns => {
      // Wafer, Part ID and Die # name the die, so they stay together ahead of the wafer's fields.
      const at = ['Wafer', 'Part ID', 'Die #'].reduce((last, label) => Math.max(last, list.findIndex(c => c.label === label)), -1);
      const out = [...list];
      out.splice(at + 1, 0, ...waferFieldColumns.map(w => w.column as (typeof columns)[number]));
      return out;
    };
    columns.splice(0, columns.length, ...after(columns));
    visibleColumns.splice(0, visibleColumns.length, ...after(visibleColumns));
  }

  const dieField = (c: (typeof visibleColumns)[number]): PlotField | undefined => metaFieldOf.get(c) ?? (c.test !== undefined
    ? (isParametricTest(c.test) ? { test: c.test.testNumber, ...(c.test.name ? { name: c.test.name } : {}) } : undefined)
    : DIE_BUILTIN_BY_LABEL[c.label]);
  const vcols: VirtualColumn<Die>[] = visibleColumns.map(c => ({
    header: c.label,
    get: c.get,
    numeric: c.test !== undefined && isParametricTest(c.test),
    ...(dieField(c) ? { plotField: dieField(c) } : {}),
    ...(c.test !== undefined && isParametricTest(c.test)
      ? {
        sortKey: (d: Die) => testValue(d, c.test!.testNumber),
        // A reading outside the test's limits is tinted: the dies that fail it stand out down the column.
        shade: (d: Die) => {
          const t = c.test!, v = testValue(d, t.testNumber);
          return v !== undefined && Number.isFinite(v) && ((t.limitLow !== undefined && v < t.limitLow) || (t.limitHigh !== undefined && v > t.limitHigh)) ? outOfLimitsShade() : undefined;
        },
      }
      : {}),
  }));
  const table = createVirtualTable<Die>({
    columns: vcols, rows: dies, ariaLabel: `Dies (${dies.length})`, ownerDocument: doc,
    filters: deps.tableFilters?.dies, selectable: !!deps.onPlotColumns,
    onRowClick: deps.onLocateDie ? (die, _row, col) => deps.onLocateDie!(die, waferIndexByDie.get(die), visibleColumns[col]?.test?.testNumber) : undefined,
  });
  table.el.style.maxHeight = '70vh';
  table.el.style.minHeight = '240px';

  const tag = deps.population ? `-${deps.population.fileTag}` : '';
  const testCols = columns.filter(c => c.test !== undefined);
  const plainCols = columns.filter(c => c.test === undefined);
  const countOf = (scope: RowScope) => (scope === 'all' ? dies.length : table.length);
  const longRowsMax = (scope: RowScope) => countOf(scope) * testCols.length;

  const wideColumns = (): CsvColumn<Die>[] => columns.map(c => ({ header: c.csvLabel ?? c.label, get: c.csvGet ?? c.get }));
  type Pair = { die: Die; test: TestDef; value: CsvCell };
  const longColumns = (): CsvColumn<Pair>[] => [
    ...plainCols.map(c => ({ header: c.csvLabel ?? c.label, get: (p: Pair) => (c.csvGet ?? c.get)(p.die) })),
    { header: 'Test', get: p => testLabel(p.test, p.test.testNumber) },
    { header: 'Test number', get: p => p.test.testNumber },
    { header: 'Unit', get: p => p.test.unit ?? '' },
    { header: 'Value', get: p => p.value },
  ];
  function* longRows(scope: RowScope): Generator<Pair> {
    for (const die of table.orderedRows(scope)) {
      for (const c of testCols) {
        const value = (c.csvGet ?? c.get)(die);
        if (value === '' || value === undefined || value === null) continue;   // the die did not run this test
        yield { die, test: c.test!, value };
      }
    }
  }

  let long = deps.diesLayout === 'long' && testCols.length > 0;
  const layoutNote = (scope: RowScope) => long
    ? `Long format: up to ${plural(longRowsMax(scope), 'row')} (a die with no result for a test has no row)`
      + (longRowsMax(scope) > EXCEL_ROW_LIMIT ? ` — more than Excel opens (${EXCEL_ROW_LIMIT.toLocaleString()}).` : '.')
    : `Wide format: ${plural(countOf(scope), 'row')} × ${plural(columns.length, 'column')}`
      + (countOf(scope) > EXCEL_ROW_LIMIT ? ` — more than Excel opens (${EXCEL_ROW_LIMIT.toLocaleString()} rows).` : '.');
  const dieWord = (n: number) => plural(n, 'die');
  const plotFields = visibleColumns.map(dieField);
  /** The wafers' dies among `rows`, whole wafers where all of a wafer's dies are there; the rest as the part that is. */
  const plotItems = (rows: Iterable<Die>): DataItem[] => {
    const kept = new Set<Die>(rows);
    return items.flatMap(it => {
      const part = kept.size === dies.length ? it.dies : it.dies.filter(d => kept.has(d));
      if (part.length === 0) return [];
      return [part.length === it.dies.length ? it : { ...it, dies: part, allDies: it.allDies ?? it.dies }];
    });
  };

  return {
    el: table.el,
    table,
    destroy: () => table.destroy(),
    shared: fields.constantKeys.map(k => [attributeLabel(k, deps.attributes), fields.metaOf(items[0], k)] as const),
    ...(plotFields.some(f => f) ? { plot: columnPlot(deps, table, plotFields, visibleColumns.map(c => c.label), 'die', plotItems) } : {}),
    actions: {
      note: scope => ({
        line: `${table.filterSummary() ? `${table.length.toLocaleString()} of ${dieWord(dies.length)} shown` : dieWord(dies.length)} ${deps.population?.phrase ?? `on ${plural(items.length, 'wafer')}`}.${scopeNote(table, scope, dieWord)}`,
        howTo: [
          ...(waferFieldColumns.length ? [`${listInWords(waferFieldColumns.map(w => w.column.label))} ${waferFieldColumns.length === 1 ? 'is a field' : 'are fields'} of each die’s wafer.`] : []),
          layoutNote(scope),
          'The export follows the order shown and holds every field, the shared ones too.',
          ...(deps.onLocateDie ? ['Click a row to see that die ringed on the map of its wafer, on the test whose column you click.'] : []),
        ],
      }),
      setLayout: (l) => { long = l === 'long' && testCols.length > 0; },
      exportCsv: scope => long
        ? exportCsv(longColumns(), longRows(scope), `die-list-long${tag}${filteredTag(table, scope)}.csv`, deps.onSaveText, { rowCount: longRowsMax(scope) })
        : exportCsv(wideColumns(), table.orderedRows(scope), `die-list${tag}${filteredTag(table, scope)}.csv`, deps.onSaveText, { rowCount: countOf(scope) }),
      copyAllowed: scope => countOf(scope) * columns.length <= COPY_CELL_LIMIT,
      copyText: scope => tableToTsv(wideColumns(), table.orderedRows(scope)),
    },
  };
}

// ── Wafers ───────────────────────────────────────────────────────────────────

interface WaferRow { item: DataItem; yieldPercent: number | null }
interface WaferColumn {
  header: string; cell: (r: WaferRow) => CsvCell; show?: (r: WaferRow) => string; numeric?: boolean; shade?: (r: WaferRow) => string | undefined;
  /** What a click in this column opens the wafer on: its test, or its bins (a yield). */
  opens?: { testNumber: number } | 'bins';
  /** The plot field the column stands for; a bin column has none. */
  field?: PlotField;
}

function buildWafersView(deps: DataSectionDeps): ViewResult {
  const { doc, items } = deps;
  if (items.length === 0) return emptyView(doc, 'No wafers to show.');

  const rows: WaferRow[] = items.map(item => {
    const pre = deps.yieldByWaferIndex.get(item.waferIndex);
    const percent = buildYieldData([{
      label: item.label, dies: item.dies, passBins: item.passBins, yieldPercent: pre, key: item.waferIndex,
    }])[0]?.percent;
    return { item, yieldPercent: item.dies.length ? (percent ?? null) : null };
  });

  // The wafer fields, those the same on every wafer apart (named once, behind a link) from those that differ.
  const fields = waferFieldsOf(items);

  const tests = deps.testDefs.slice(0, WAFER_TEST_COLUMNS);
  const meanOf = (row: WaferRow, td: TestDef): number | undefined => {
    const stat = row.item.statsSummary?.stats.perTestStats?.find(s => s.testNumber === td.testNumber);
    if (stat) return stat.mean;
    let n = 0, sum = 0;
    for (const d of row.item.dies) {
      if (!isYieldEligibleDie(d)) continue;
      const v = testValue(d, td.testNumber);
      if (v !== undefined && Number.isFinite(v)) { n++; sum += v; }
    }
    return n ? sum / n : undefined;
  };

  // The numbers a reader came for come first: the wafer, the field Group by divides it by, then dies, yield and the test
  // means; the other attributes follow, those that differ between wafers before those that are the same on every wafer.
  // Attributes the same on every wafer (lot, part type, tester…) are named in a line above the table instead of repeating
  // down a column; they stay in the export.
  const metaOf = (r: WaferRow, k: string): string => fields.metaOf(r.item, k);
  const metaCol = (k: string): WaferColumn => ({ header: attributeLabel(k, deps.attributes), cell: r => metaOf(r, k), field: { meta: k } });
  const { constantKeys, varyingKeys } = fields;
  const groupKey = deps.groupLabelText ? varyingKeys.find(k => attributeLabel(k, deps.attributes) === deps.groupLabelText) : undefined;
  const waferYields = rows.map(r => r.yieldPercent).filter((v): v is number => v !== null && Number.isFinite(v));
  // The reference a wafer is read against: the median of the wafers' yields, as the panel, the report and the findings use.
  const lotMedian = waferYields.length ? medianOfSorted([...waferYields].sort((a, b) => a - b)) : undefined;
  // Each wafer's dies in each hard bin, with the bin's share of its judged dies: the classic bin summary. Pass bins first,
  // then the fail bins by their dies over the lot, as every bin list orders them.
  // Hard bins, or soft bins when the dies carry no hard bin.
  const binField = binFieldOf(items.map(it => it.dies));
  const binWord = binField === 'sbin' ? 'Soft bin' : 'Bin';
  const binCounts = rows.map(r => {
    const m = new Map<number, number>();
    for (const d of r.item.dies) { const b = d[binField]; if (isYieldEligibleDie(d) && b !== undefined) m.set(b, (m.get(b) ?? 0) + 1); }
    return m;
  });
  const judgedOf = binCounts.map(m => [...m.values()].reduce((a, b) => a + b, 0));
  const lotBins = new Map<number, number>();
  for (const m of binCounts) for (const [b, n] of m) lotBins.set(b, (lotBins.get(b) ?? 0) + n);
  const passSet = new Set(items.flatMap(it => it.passBins));
  const binOrder = [...lotBins.keys()].sort((a, b) => Number(passSet.has(b)) - Number(passSet.has(a)) || lotBins.get(b)! - lotBins.get(a)! || a - b);
  const BIN_COLUMNS = 8;
  const at = new Map(rows.map((r, i) => [r, i]));
  const binCol = (b: number): WaferColumn => {
    const n = (r: WaferRow) => binCounts[at.get(r)!].get(b) ?? 0;
    const share = (r: WaferRow) => { const j = judgedOf[at.get(r)!]; return j ? 100 * n(r) / j : 0; };
    return { header: `${binWord} ${b}${passSet.has(b) ? ' (pass)' : ''}`, cell: n, numeric: true, show: r => `${n(r).toLocaleString('en-GB')} · ${share(r).toFixed(1)}%`, opens: 'bins' };
  };
  // Yield-eligible dies only when some wafer has dies that are not (edge-excluded, no bin): otherwise it repeats Dies.
  const eligibleOf = (r: WaferRow) => r.item.dies.filter(d => isYieldEligibleDie(d)).length;
  const eligibleDiffers = rows.some(r => eligibleOf(r) !== r.item.dies.length);
  const numberCols: WaferColumn[] = [
    { header: 'Dies', cell: r => r.item.dies.length, numeric: true, field: { builtin: 'dieCount' } },
    ...(eligibleDiffers ? [{ header: 'Yield-eligible dies', cell: eligibleOf, numeric: true } as WaferColumn] : []),
    { header: 'Yield %', cell: r => r.yieldPercent === null ? '' : r.yieldPercent,
      show: r => r.yieldPercent === null ? '' : r.yieldPercent.toFixed(1), numeric: true,
      // A wafer short of the lot median is tinted, as in the panel and the report.
      shade: r => (r.yieldPercent === null || lotMedian === undefined ? undefined : shortfallShade(r.yieldPercent - lotMedian, { reference: lotMedian, dies: judgedOf[at.get(r)!] || eligibleOf(r) })),
      opens: 'bins', field: { builtin: 'yield' } },
    // A wafer's mean among the wafers' means: blue below the lot's average, warm above.
    ...tests.map((td): WaferColumn => {
      const shades = new Map<WaferRow, string | undefined>();
      const among = shadesAmong(rows.map(r => meanOf(r, td) ?? NaN), v => fmtValue(v, td.unit));
      rows.forEach((r, i) => shades.set(r, among[i]));
      return {
        header: `${testLabel(td, td.testNumber)}${td.unit ? ` (${td.unit})` : ''} mean`,
        cell: r => meanOf(r, td),
        show: r => { const m = meanOf(r, td); return m === undefined ? '' : fmtValue(m, td.unit); },
        numeric: true,
        shade: r => shades.get(r),
        opens: { testNumber: td.testNumber },
        field: { test: td.testNumber, ...(td.name ? { name: td.name } : {}) },
      };
    }),
  ];
  // A field that only repeats the wafer's label (a wafer ID the label is made from) is left out of the table.
  const repeatsLabel = (k: string) => rows.every(r => metaOf(r, k) === r.item.label);
  // The columns before the bins and the attribute columns after them, kept apart so a bin column is never told from an
  // attribute by its heading (an attribute may be labelled "Bin map").
  const leadCols: WaferColumn[] = [
    { header: 'Wafer', cell: r => r.item.label, field: { builtin: 'wafer' } },
    ...(groupKey ? [metaCol(groupKey)] : []),
    ...numberCols,
  ];
  const varyingCols = varyingKeys.filter(k => k !== groupKey && !repeatsLabel(k)).map(metaCol);
  const shown: WaferColumn[] = [...leadCols, ...binOrder.slice(0, BIN_COLUMNS).map(binCol), ...varyingCols];
  // The share of a wafer's judged dies in a bin, for the export.
  const rowAt = new Map(rows.map((r, i) => [r, i]));
  const binShareCol = (b: number, count: WaferColumn): WaferColumn => ({
    header: `${count.header} %`,
    cell: (r: WaferRow) => { const i = rowAt.get(r)!; return judgedOf[i] ? 100 * (binCounts[i].get(b) ?? 0) / judgedOf[i] : 0; },
    numeric: true,
  });
  // The export keeps every attribute and every bin, the constant attributes last.
  const cols: WaferColumn[] = [
    ...leadCols,
    ...varyingCols,
    ...(eligibleDiffers ? [] : [{ header: 'Yield-eligible dies', cell: eligibleOf, numeric: true } as WaferColumn]),
    ...binOrder.flatMap(b => { const c = binCol(b); return [c, binShareCol(b, c)]; }),
    ...varyingKeys.filter(k => repeatsLabel(k) && k !== groupKey).map(metaCol),
    ...constantKeys.map(metaCol),
  ];

  const vcols: VirtualColumn<WaferRow>[] = shown.map(c => ({
    header: c.header,
    get: r => c.show ? c.show(r) : String(c.cell(r) ?? ''),
    numeric: c.numeric,
    ...(c.field ? { plotField: c.field } : {}),
    ...(c.shade ? { shade: c.shade } : {}),
    ...(c.numeric ? { sortKey: (r: WaferRow) => { const v = c.cell(r); return typeof v === 'number' ? v : undefined; } } : {}),
  }));
  const table = createVirtualTable<WaferRow>({
    columns: vcols, rows, ariaLabel: `Wafers (${rows.length})`, ownerDocument: doc,
    filters: deps.tableFilters?.wafers, selectable: !!deps.onPlotColumns,
    onRowClick: deps.onOpenWafer ? (row, _i, col) => {
      const opens = shown[col]?.opens;
      deps.onOpenWafer!(row.item.waferIndex, row.item.label, typeof opens === 'object' ? opens.testNumber : undefined, opens === 'bins' ? 'bins' : undefined);
    } : undefined,
  });
  table.el.style.maxHeight = '70vh';
  table.el.style.minHeight = '120px';

  const csvCols = (): CsvColumn<WaferRow>[] => cols.map(c => ({ header: c.header, get: c.cell }));
  const cutNote = [
    ...(deps.testDefs.length > tests.length ? [`Mean columns cover the first ${tests.length} of ${deps.testDefs.length} tests.`] : []),
    ...(binOrder.length > BIN_COLUMNS ? [`Bin columns show ${BIN_COLUMNS} of ${binOrder.length} hard bins; the export has every one.`] : []),
    ...(binOrder.length ? ['A bin cell is its dies and their share of the wafer’s judged dies.'] : []),
  ];
  const el: HTMLElement = table.el;
  const waferWord = (n: number) => plural(n, 'wafer');
  const countOf = (scope: RowScope) => (scope === 'all' ? rows.length : table.length);
  /** The wafers that pass the filters, in the table's natural order. */
  const plotItems = (passed: Iterable<WaferRow>): DataItem[] => {
    const kept = new Set<WaferRow>(passed);
    return rows.filter(r => kept.has(r)).map(r => r.item);
  };
  return {
    el,
    table,
    destroy: () => table.destroy(),
    shared: constantKeys.map(k => [attributeLabel(k, deps.attributes), metaOf(rows[0], k)] as const),
    ...(shown.some(c => c.field) ? { plot: columnPlot(deps, table, shown.map(c => c.field), shown.map(c => c.header), 'wafer', plotItems) } : {}),
    actions: {
      note: scope => ({
        line: `${table.filterSummary() ? `${table.length.toLocaleString()} of ${waferWord(rows.length)} shown` : waferWord(rows.length)}.${scopeNote(table, scope, waferWord)}`,
        howTo: [
          ...cutNote,
          ...(deps.onOpenWafer ? ['Click a row to open that wafer, on the test whose mean you click, or on its bins for its yield.'] : []),
          'The export follows the order shown and holds every field, the shared ones too.',
        ],
      }),
      exportCsv: scope => exportCsv(csvCols(), table.orderedRows(scope), `wafers${filteredTag(table, scope)}.csv`, deps.onSaveText, { rowCount: countOf(scope) }),
      copyAllowed: scope => countOf(scope) * cols.length <= COPY_CELL_LIMIT,
      copyText: scope => tableToTsv(csvCols(), table.orderedRows(scope)),
    },
  };
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function emptyView(doc: Document, text: string): ViewResult {
  const el = doc.createElement('div');
  el.textContent = text;
  Object.assign(el.style, { color: CLR.label, fontSize: FONT.body, padding: SPACE.md } as Partial<CSSStyleDeclaration>);
  return { el, destroy: () => {} };
}

function actionButton(doc: Document, text: string): HTMLButtonElement {
  const b = doc.createElement('button');
  b.type = 'button';
  b.textContent = text;
  Object.assign(b.style, {
    fontSize: FONT.body, padding: '3px 10px', borderRadius: RADIUS.control,
    ...controlStyle('outlined'), background: CLR.menuBg,
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(b);
  return b;
}

/** A labelled radio-style group: one choice at a time, arrow keys move and choose. */
function segmented(
  doc: Document,
  label: string,
  options: ReadonlyArray<{ key: string; label: string; hint?: string }>,
  current: string,
  dataAttr: string,
  onChange: (key: string) => void,
): { el: HTMLElement; set: (key: string) => void } {
  const el = doc.createElement('div');
  el.setAttribute('role', 'radiogroup');
  el.setAttribute('aria-label', label);
  Object.assign(el.style, {
    display: 'inline-flex', background: CLR.menuBg, border: `1px solid ${CLR.menuBorder}`,
    borderRadius: RADIUS.control, overflow: 'hidden',
  } as Partial<CSSStyleDeclaration>);
  const buttons: HTMLButtonElement[] = [];
  let selected = current;
  const paint = (): void => {
    for (const b of buttons) {
      const on = b.dataset[dataAttr] === selected;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
      Object.assign(b.style, {
        background: on ? CLR.bgActive : 'transparent', color: on ? CLR.iconActive : CLR.label, fontWeight: on ? '600' : '400',
      } as Partial<CSSStyleDeclaration>);
    }
  };
  for (const o of options) {
    const b = doc.createElement('button');
    if (o.hint) wireTooltip(b, o.hint);
    b.type = 'button';
    b.textContent = o.label;
    b.dataset[dataAttr] = o.key;
    b.setAttribute('role', 'radio');
    Object.assign(b.style, {
      border: 'none', cursor: 'pointer', fontSize: FONT.body, padding: `${SPACE.xs} ${SPACE.md}`, whiteSpace: 'nowrap',
    } as Partial<CSSStyleDeclaration>);
    wireControlHover(b, 'bare');
    b.addEventListener('click', () => { if (selected !== o.key) onChange(o.key); });
    buttons.push(b);
    el.appendChild(b);
  }
  paint();
  el.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = buttons.indexOf(doc.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const next = buttons[(i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
    next.click();
    next.focus();
  });
  return { el, set: key => { selected = key; paint(); } };
}

// ── The tables in a modal ────────────────────────────────────────────────────

export interface DataTablesInput {
  doc: Document;
  /** One entry per wafer. `wafer` gives ring/quadrant and the lot/product columns; `passBins` and
   *  `statsSummary` give the Wafers view its yield and means. */
  items: ReadonlyArray<{ label: string; dies: Die[]; allDies?: Die[]; waferIndex?: number; wafer?: Wafer; passBins: readonly number[]; statsSummary?: DataItem['statsSummary'] }>;
  testDefs: TestDef[] | undefined;
  /** Set when the tables describe part of a population — a drilldown selection: who the dies are, in
   *  words ("selected on W03"). A saved file then says so in its name and a Wafer column. Omit for a whole wafer or lot. */
  population?: string;
  view: DataView;
  /** Which views to offer. Default Dies and Statistics, plus Wafers when there is more than one wafer. */
  views?: readonly DataView[];
  /** The wafers' ring count (`WaferMapResult.ringCount`): ring and quadrant columns use it. Required, never defaulted. */
  ringCount: number;
  metadataFields?: MetadataFieldDef[];
  /** The host's own wafer attributes, for the Wafers table's column names. */
  attributes?: Record<string, FacetCuration>;
  /** A die row clicked: show that die on its map, on the test whose column was clicked. The caller closes the table around it. */
  onLocateDie?: (die: Die, waferIndex: number | undefined, testNumber?: number) => void;
  dieListOptions?: DieListDisplayOptions;
  onSaveText?: SaveTextHandler;
}

/**
 * The Data tab's tables for a population, in the same controls, for a modal —
 * a drilldown selection, or a wafer or lot opened from the Summary panel. It does
 * not need Insights to be enabled: it is built from the dies it is given.
 * Statistics is the Test Values and Functional Tests tables over just those dies,
 * stamped with their identity so a saved file says what it covers.
 */
export function renderDataTables(input: DataTablesInput): { el: HTMLElement; destroy: () => void } {
  const { doc } = input;
  const host = doc.createElement('div');
  Object.assign(host.style, { display: 'flex', flexDirection: 'column', minWidth: '0', minHeight: '0', flex: '1', padding: SPACE.md } as Partial<CSSStyleDeclaration>);
  const items: DataItem[] = input.items.map((it, i) => ({ ...it, waferIndex: it.waferIndex ?? i }));
  const allDies = items.flatMap(it => it.dies);
  const allDefs = input.testDefs ?? [];
  const parametric = allDefs.filter(isParametricTest);
  const views = input.views ?? (items.length > 1 ? ['statistics', 'wafers', 'dies'] as const : ['statistics', 'dies'] as const);

  // Identity for the Test Values CSV: the population in words for a selection, else the wafer
  // (or the wafers pooled), exactly as the panels' own tables stamp theirs.
  const csvContext = input.population
    ? { populationLabel: `${plural(allDies.length, 'die')} ${input.population}` }
    : items.length > 1
      ? { perWaferMetadata: items.map(it => it.wafer?.metadata ?? {}), populationLabel: `all dies of ${plural(items.length, 'wafer')}` }
      : { waferMetadata: items[0]?.wafer?.metadata };

  let view: DataView = views.includes(input.view) ? input.view : views[0];
  let layout: 'wide' | 'long' = 'wide';
  // Each table keeps its column filters while the reader looks at another view of this window.
  const filtersByView: Partial<Record<DataView, Record<string, ColumnFilter>>> = {};
  let current: { card: HTMLElement; destroy: () => void } | null = null;
  const draw = (): void => {
    current?.destroy();
    current = renderDataSection({
      doc, items, testDefs: parametric, allTestDefs: allDefs, ringCount: input.ringCount,
      yieldByWaferIndex: new Map(), onSaveText: input.onSaveText,
      views, view, dieListOptions: input.dieListOptions, metadataFields: input.metadataFields, attributes: input.attributes, onLocateDie: input.onLocateDie,
      population: input.population ? { phrase: input.population, fileTag: 'selection' } : undefined,
      buildStatistics: its => {
        const dies = its.flatMap(it => it.dies);
        const cards: HTMLElement[] = [];
        const values = buildTestSection(dies, parametric, undefined, undefined, input.onSaveText, csvContext, its.map(it => ({ dies: it.dies })), undefined, 'full');
        if (values) cards.push(values);
        const functional = buildFunctionalTestSection(dies, allDefs, undefined, input.onSaveText, csvContext);
        if (functional) cards.push(functional);
        return { cards, destroy: () => {} };
      },
      onViewChange: v => { view = v; draw(); },
      diesLayout: layout, onDiesLayoutChange: l => { layout = l; },
      tableFilters: filtersByView,
      onTableFiltersChange: (v, filters) => { filtersByView[v] = filters; },
    });
    host.replaceChildren(current.card);
  };
  draw();
  return { el: host, destroy: () => current?.destroy() };
}

/** A drilldown population as tables: Dies and Statistics, named for who the dies are. */
export function renderSelectionTables(input: {
  doc: Document;
  /** The wafers' ring count (from their built results): ring and quadrant columns use it. */
  ringCount: number;
  items: DataTablesInput['items'];
  testDefs: TestDef[] | undefined;
  population: string;
  view: DataView;
  onSaveText?: SaveTextHandler;
  onLocateDie?: DataTablesInput['onLocateDie'];
}): { el: HTMLElement; destroy: () => void } {
  // One row per wafer only means something when the population spans more than one.
  return renderDataTables({ ...input, views: input.items.length > 1 ? ['statistics', 'wafers', 'dies'] : ['statistics', 'dies'] });
}
