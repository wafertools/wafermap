// A table that renders only the rows in view.
//
// The Data tab's Dies and Wafers views can hold hundreds of thousands of rows
// (a lot's dies), and one `<tr>` per row is the several-hundred-MB, multi-second
// cost the die-list modal avoided only by capping what it shows. Here the
// scroll container's height is the full height of all the rows (two spacer rows
// above and below the ones drawn), and the rows drawn are the window the
// scrollbar is over plus a little overscan, redrawn as it moves.
//
// Rows are a fixed height, so the window is arithmetic, not measurement.
// Columns are a fixed width (`table-layout: fixed`), chosen once from the
// headers and a sample of rows, so they do not jump as different rows scroll in.
//
// Sorting and filtering order an index list, never the rows, so the rows can be a
// typed-array-backed view or a plain array alike, and an export can walk the
// same rows in the same order the screen shows (`orderedRows`), or every row
// (`orderedRows('all')`) when the file is to hold the whole table.
//
// Each column with a filter has a button in its heading: a range for a number
// column, a checklist for any other (columnFilterPopup.ts). Filters on different
// columns must all hold; a filter narrows the table only, never the data behind it.

import { ensureStylesInjected } from './dieList.js';
import { CLR, RADIUS } from './toolbar.js';
import type { PlotField } from '../stats/plotSpec.js';
import { openFilterPopup } from './columnFilterPopup.js';
import {
  describeFilters, distinctValues, filterNumber, isOpenFilter, numberExtent, rangeTest, valuesTest, type ColumnFilter,
} from './tableFilter.js';

export type { ColumnFilter } from './tableFilter.js';

export interface VirtualColumn<R> {
  header: string;
  /** The cell as shown. */
  get: (row: R) => string;
  /** What to sort by, when that is not the shown text (a number column). Omit to sort by `get`. */
  sortKey?: (row: R) => number | string | undefined;
  /** Right-align (numbers). */
  numeric?: boolean;
  /** A colour behind the cell (see cellShade.ts), or undefined for none. */
  shade?: (row: R) => string | undefined;
  /** `false`: no filter button. Otherwise a number column (`numeric`) filters by range and any other by value. */
  filter?: false;
  /** The plot field this column stands for. A column without one cannot be ticked for a plot. */
  plotField?: PlotField;
}

export interface VirtualTableOptions<R> {
  columns: VirtualColumn<R>[];
  rows: ArrayLike<R>;
  ariaLabel: string;
  ownerDocument?: Document;
  /** Pixel height of every row. Default 24. */
  rowHeight?: number;
  /** Rows drawn beyond the visible window, each side. Default 10. */
  overscan?: number;
  /** Viewport height assumed when the element has not been laid out (tests, hidden parents). Default 480. */
  fallbackViewportHeight?: number;
  /** A row clicked; `columnIndex` is the column of the cell clicked, in `columns` order. */
  onRowClick?: (row: R, rowIndex: number, columnIndex: number) => void;
  /** Filters to start with, by column heading. One whose column is not in the table is dropped. */
  filters?: Record<string, ColumnFilter>;
  /** Let a reader tick the columns that have a `plotField` (once `setSelecting(true)`): the tick row sits under the headings. */
  selectable?: boolean;
}

export interface VirtualTable<R> {
  /** The scroll container; mount it in a flex column or give it a height. */
  el: HTMLElement;
  /** Row count currently shown (after filtering). */
  readonly length: number;
  /** Row count with no filter applied. */
  readonly totalLength: number;
  /**
   * The rows in the order shown NOW (after filtering and sorting), or with `'all'` every row in the sort order shown.
   * Lazily walks a snapshot of that order and of the rows: a sort, filter or `setRows` made while the walk is under way
   * (a large export yields to the page between slices) does not change it, so the file holds every row once, in the
   * order it was started in.
   */
  orderedRows(scope?: 'filtered' | 'all'): Iterable<R>;
  /** Replace the rows, keeping the current sort and filters. */
  setRows(rows: ArrayLike<R>): void;
  /** The filters in force, by column heading. */
  filters(): Record<string, ColumnFilter>;
  /** The filters in words ("Hard bin: 1 and 2; Site: 3"), or '' when there are none. `only`: just those columns' filters. */
  filterSummary(only?: readonly string[]): string;
  /** The rows (natural order) that pass only the filters on the columns in `headers`; every row for none. */
  rowsPassing(headers: readonly string[]): Iterable<R>;
  /** Remove every filter. */
  clearFilters(): void;
  /** Show the row of ticks (`on`) or hide it and forget what was ticked. Only for a table made `selectable`. */
  setSelecting(on: boolean): void;
  readonly selecting: boolean;
  /** The columns ticked for a plot, as positions in `columns`. */
  selectedColumns(): number[];
  /** Tell `listener` when a filter or the ticked columns change. */
  subscribe(listener: () => void): void;
  /** The index range currently drawn, for tests. */
  drawnRange(): { first: number; last: number };
  destroy(): void;
}

const MIN_COL = 64;
const MAX_COL = 260;
const CH = 7.4;     // px per character at the table's 12px font, tabular figures

export function createVirtualTable<R>(opts: VirtualTableOptions<R>): VirtualTable<R> {
  const doc = opts.ownerDocument ?? document;
  ensureStylesInjected(doc);
  const rowH = opts.rowHeight ?? 24;
  const overscan = opts.overscan ?? 10;
  const cols = opts.columns;
  let rows: ArrayLike<R> = opts.rows;
  let order: Uint32Array | null = null;           // null = every row, natural order
  let visible: Uint32Array | null = null;         // rows that pass the filters; null = no filter
  const colFilters = new Map<number, ColumnFilter>();
  const listeners: Array<() => void> = [];
  const notify = () => { for (const l of listeners) l(); };
  let sortCol = -1;
  let sortDir: 1 | -1 = 1;
  let first = 0, last = -1;                       // drawn range (inclusive)

  const scroller = doc.createElement('div');
  Object.assign(scroller.style, {
    overflow: 'auto', flex: '1', minHeight: '0', minWidth: '0',
    border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control,
  } as Partial<CSSStyleDeclaration>);
  scroller.tabIndex = 0;      // keyboard scrolling
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', opts.ariaLabel);

  const table = doc.createElement('table');
  table.className = 'wmap-dielist-table';
  table.setAttribute('aria-label', opts.ariaLabel);
  table.style.tableLayout = 'fixed';

  const filterKind = (c: VirtualColumn<R>): 'range' | 'values' | null => (c.filter === false ? null : c.numeric ? 'range' : 'values');
  const numOf = (c: VirtualColumn<R>) => (r: R): number => filterNumber((c.sortKey ?? c.get)(r) as number | string | undefined);
  for (const [header, f] of Object.entries(opts.filters ?? {})) {
    const ci = cols.findIndex(c => c.header === header);
    if (ci >= 0 && filterKind(cols[ci]) === f.kind && !isOpenFilter(f)) colFilters.set(ci, f);
  }

  // Widths from the header and a sample of rows, once.
  const colgroup = doc.createElement('colgroup');
  const sampleN = Math.min(rows.length, 50);
  let totalW = 0;
  cols.forEach((c) => {
    let chars = c.header.length + 2 + (filterKind(c) ? 3 : 0);   // room for the sort arrow and the filter button
    for (let i = 0; i < sampleN; i++) chars = Math.max(chars, c.get(rows[i]).length);
    const w = Math.max(MIN_COL, Math.min(MAX_COL, Math.round(chars * CH + 20)));
    totalW += w;
    const col = doc.createElement('col');
    col.style.width = `${w}px`;
    colgroup.appendChild(col);
  });
  table.style.width = `${totalW}px`;
  table.style.minWidth = '100%';
  table.appendChild(colgroup);

  const thead = doc.createElement('thead');
  const headRow = doc.createElement('tr');
  const ths: HTMLTableCellElement[] = [];
  const labels: HTMLElement[] = [];
  const filterBtns: Array<HTMLButtonElement | null> = [];
  // Three lines, each shorter than the last: the filter glyph readers know from spreadsheets. Heavier when a filter is on.
  const filterIcon = (on: boolean): SVGElement => {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M1.5 3h9M3.5 6h5M5 9h2');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', on ? '1.8' : '1.3');
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);
    return svg;
  };
  cols.forEach((c, ci) => {
    const th = doc.createElement('th');
    th.className = 'wmap-dielist-th';
    th.scope = 'col';
    th.style.cursor = 'pointer';
    th.style.overflow = 'hidden';
    if (c.numeric) th.style.textAlign = 'right';
    th.setAttribute('aria-sort', 'none');
    th.tabIndex = 0;
    const inner = doc.createElement('div');
    Object.assign(inner.style, { display: 'flex', alignItems: 'center', gap: '4px', justifyContent: c.numeric ? 'flex-end' : 'flex-start' } as Partial<CSSStyleDeclaration>);
    const label = doc.createElement('span');
    label.textContent = c.header;
    Object.assign(label.style, { overflow: 'hidden', textOverflow: 'ellipsis' } as Partial<CSSStyleDeclaration>);
    inner.appendChild(label);
    labels.push(label);
    let btn: HTMLButtonElement | null = null;
    const kind = filterKind(c);
    if (kind) {
      btn = doc.createElement('button');
      btn.type = 'button';
      btn.dataset.wmapColumnFilterButton = c.header;
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      Object.assign(btn.style, {
        flex: 'none', display: 'inline-flex', alignItems: 'center', padding: '2px', border: 'none', background: 'transparent',
        cursor: 'pointer', color: CLR.icon, borderRadius: RADIUS.control, font: 'inherit',
      } as Partial<CSSStyleDeclaration>);
      // Hover is drawn from the filter's state each time, so a button that has just turned on or off is not put back as it was.
      btn.addEventListener('mouseenter', () => paintFilterButton(ci, true));
      btn.addEventListener('mouseleave', () => paintFilterButton(ci, false));
      btn.addEventListener('click', e => { e.stopPropagation(); openFilter(ci, btn!); });
      btn.addEventListener('keydown', e => e.stopPropagation());
      inner.appendChild(btn);
    }
    filterBtns.push(btn);
    th.appendChild(inner);
    const activate = () => sortBy(ci);
    th.addEventListener('click', activate);
    th.addEventListener('keydown', (e) => { if (e.target === th && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); activate(); } });
    ths.push(th);
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);

  // The row of plot ticks, under the headings (sticky below them), shown only while a reader is choosing columns. Each tick
  // is aligned as its heading is, so it sits under the title it belongs to.
  const selected = new Set<number>();
  let selecting = false;
  const pickRow = doc.createElement('tr');
  pickRow.style.display = 'none';
  const pickCells: HTMLTableCellElement[] = [];
  const pickBoxes: Array<HTMLInputElement | null> = [];
  if (opts.selectable) {
    cols.forEach((c, ci) => {
      const th = doc.createElement('th');
      th.className = 'wmap-dielist-th';
      th.style.fontWeight = '400';
      th.style.padding = '2px 8px';
      th.style.textAlign = c.numeric ? 'right' : 'left';
      let cb: HTMLInputElement | null = null;
      if (c.plotField) {
        cb = doc.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.wmapPlotColumn = c.header;
        cb.setAttribute('aria-label', `Plot ${c.header}`);
        cb.style.margin = '0';
        cb.addEventListener('change', () => { if (cb!.checked) selected.add(ci); else selected.delete(ci); paintSelection(); draw(true); notify(); });
        th.appendChild(cb);
      }
      pickBoxes.push(cb);
      pickCells.push(th);
      pickRow.appendChild(th);
    });
    thead.appendChild(pickRow);
  }
  table.appendChild(thead);

  const tbody = doc.createElement('tbody');
  table.appendChild(tbody);
  scroller.appendChild(table);

  const spacer = (): HTMLTableRowElement => {
    const tr = doc.createElement('tr');
    tr.setAttribute('aria-hidden', 'true');
    const td = doc.createElement('td');
    td.colSpan = cols.length;
    td.style.padding = '0';
    td.style.border = 'none';
    tr.appendChild(td);
    return tr;
  };
  const topSpacer = spacer();
  const bottomSpacer = spacer();

  const rowAt = (displayIndex: number): R => rows[order ? order[displayIndex] : displayIndex];

  function viewportHeight(): number {
    return scroller.clientHeight > 0 ? scroller.clientHeight : (opts.fallbackViewportHeight ?? 480);
  }

  const count = () => (order ? order.length : rows.length);

  function draw(force = false): void {
    const n = count();
    // The tick row sticks just under the headings, wherever they came to be.
    if (opts.selectable) for (const th of pickCells) th.style.top = `${headRow.offsetHeight}px`;
    const headH = thead.offsetHeight || rowH;
    const top = Math.max(0, scroller.scrollTop - headH);
    const f = Math.max(0, Math.floor(top / rowH) - overscan);
    const l = Math.min(n - 1, Math.ceil((top + viewportHeight()) / rowH) + overscan);
    if (!force && f === first && l === last) return;
    first = f; last = l;
    const frag = doc.createDocumentFragment();
    (topSpacer.firstElementChild as HTMLElement).style.height = `${f * rowH}px`;
    (bottomSpacer.firstElementChild as HTMLElement).style.height = `${Math.max(0, n - 1 - l) * rowH}px`;
    frag.appendChild(topSpacer);
    for (let i = f; i <= l; i++) {
      const row = rowAt(i);
      const tr = doc.createElement('tr');
      tr.style.height = `${rowH}px`;
      tr.setAttribute('aria-rowindex', String(i + (selecting ? 3 : 2)));      // the header is row 1 (and the tick row, row 2, while columns are being chosen)
      for (let ci = 0; ci < cols.length; ci++) {
        const c = cols[ci];
        const td = doc.createElement('td');
        td.className = 'wmap-dielist-td';
        td.textContent = c.get(row);
        td.style.overflow = 'hidden';
        td.style.textOverflow = 'ellipsis';
        if (c.numeric) td.style.textAlign = 'right';
        // A column ticked for a plot is tinted all the way down, so which column it is stays clear once its heading has scrolled off.
        const shade = c.shade?.(row) ?? (selected.has(ci) ? CLR.bgHover : undefined);
        if (shade) td.style.background = shade;
        tr.appendChild(td);
      }
      if (opts.onRowClick) {
        tr.style.cursor = 'pointer';
        const idx = order ? order[i] : i;
        tr.addEventListener('click', e => {
          const td = (e.target as Element | null)?.closest?.('td');
          opts.onRowClick!(row, idx, td ? Array.prototype.indexOf.call(tr.children, td) : -1);
        });
      }
      frag.appendChild(tr);
    }
    frag.appendChild(bottomSpacer);
    tbody.replaceChildren(frag);
  }

  function sortBy(ci: number): void {
    if (sortCol === ci) sortDir = sortDir === 1 ? -1 : 1;
    else { sortCol = ci; sortDir = 1; }
    ths.forEach((th, i) => th.setAttribute('aria-sort', i !== sortCol ? 'none' : sortDir === 1 ? 'ascending' : 'descending'));
    labels.forEach((l, i) => { l.textContent = cols[i].header + (i === sortCol ? (sortDir === 1 ? ' ▲' : ' ▼') : ''); });
    applySort();
    scroller.scrollTop = 0;
    draw(true);
  }

  /** The rows (all, or those at `base`) in the sort order; `base` itself when no column is sorted. */
  function sortedIndices(base: Uint32Array | null): Uint32Array | null {
    const n = rows.length;
    if (sortCol < 0 || n === 0) return base;
    const c = cols[sortCol];
    const key = c.sortKey ?? c.get;
    const keys: Array<number | string | undefined> = new Array(n);
    let idx: Uint32Array;
    if (base) { idx = base.slice(); for (let i = 0; i < idx.length; i++) keys[idx[i]] = key(rows[idx[i]]); }
    else { idx = new Uint32Array(n); for (let i = 0; i < n; i++) { idx[i] = i; keys[i] = key(rows[i]); } }
    // Missing values last in either direction; numbers by value, text by locale.
    idx.sort((a, b) => {
      const ka = keys[a], kb = keys[b];
      const ma = ka === undefined || ka === '' || (typeof ka === 'number' && Number.isNaN(ka));
      const mb = kb === undefined || kb === '' || (typeof kb === 'number' && Number.isNaN(kb));
      if (ma || mb) return ma === mb ? a - b : ma ? 1 : -1;
      const cmp = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : String(ka).localeCompare(String(kb), undefined, { numeric: true });
      return cmp !== 0 ? cmp * sortDir : a - b;
    });
    return idx;
  }

  function applySort(): void { order = sortedIndices(visible); }

  /** The positions in `rows` of the rows that pass the filters in `active`; null when there are none. */
  function passing(active: ReadonlyArray<[number, ColumnFilter]>): Uint32Array | null {
    if (active.length === 0) return null;
    const tests = active.map(([ci, f]) => {
      const c = cols[ci];
      return f.kind === 'range' ? rangeTest<R>(f, numOf(c)) : valuesTest<R>(f, c.get);
    });
    const out = new Uint32Array(rows.length);
    let m = 0;
    outer: for (let i = 0; i < rows.length; i++) {
      for (const t of tests) if (!t(rows[i])) continue outer;
      out[m++] = i;
    }
    return out.slice(0, m);
  }

  function applyFilters(): void { visible = passing([...colFilters]); }

  /** A filtered column's heading is tinted; a column ticked for a plot has an accent line under it. */
  function paintHeading(ci: number): void {
    const th = ths[ci];
    th.style.background = colFilters.has(ci) ? CLR.bgActive : '';
    th.style.boxShadow = selected.has(ci) ? `inset 0 -2px 0 ${CLR.iconActive}` : '';
  }
  function paintSelection(): void { ths.forEach((_, ci) => paintHeading(ci)); }

  function paintFilterButton(ci: number, hover = false): void {
    const b = filterBtns[ci];
    if (!b) return;
    paintHeading(ci);
    const f = colFilters.get(ci);
    b.replaceChildren(filterIcon(!!f));
    b.setAttribute('aria-label', f ? `Filter ${cols[ci].header}: on` : `Filter ${cols[ci].header}`);
    // Quiet at rest (still clear of the 3:1 non-text contrast), stronger on hover, accent when a filter is on.
    b.style.color = f || hover ? CLR.iconActive : CLR.label;
    b.style.background = hover && !f ? CLR.bgHover : 'transparent';
  }

  function paintFilterButtons(): void { filterBtns.forEach((_, ci) => paintFilterButton(ci)); }

  function refresh(): void {
    applyFilters();
    applySort();
    table.setAttribute('aria-rowcount', String(count() + (selecting ? 2 : 1)));
    paintFilterButtons();
    scroller.scrollTop = 0;
    draw(true);
  }

  function setFilter(ci: number, f: ColumnFilter | null): void {
    if (f && !isOpenFilter(f)) colFilters.set(ci, f); else colFilters.delete(ci);
    refresh();
    notify();
  }

  /** Each text column's distinct values, counted on first use and kept until the rows change (a 400,000-row table is one pass, not one per click). */
  const distinctCache = new Map<number, ReturnType<typeof distinctValues>>();
  const distinctOf = (ci: number) => {
    let d = distinctCache.get(ci);
    if (!d) { d = distinctValues(rows, cols[ci].get); distinctCache.set(ci, d); }
    return d;
  };
  /** The popup now open, so a second press on its button closes it and a press on another column's replaces it. */
  let openPopup: { ci: number; close: () => void } | null = null;
  function openFilter(ci: number, btn: HTMLElement): void {
    const prev = openPopup;
    openPopup = null;
    if (prev) {
      const wasOpen = filterBtns[prev.ci]?.getAttribute('aria-expanded') === 'true';
      prev.close();
      if (wasOpen && prev.ci === ci) return;
    }
    const c = cols[ci];
    const kind = filterKind(c)!;
    const close = openFilterPopup({
      anchor: btn, header: c.header, kind, current: colFilters.get(ci),
      ...(kind === 'range' ? { extent: numberExtent(rows, numOf(c)) } : { values: distinctOf(ci) }),
      onApply: f => setFilter(ci, f),
    });
    openPopup = { ci, close };
  }

  let raf = 0;
  const win = doc.defaultView;
  const onScroll = () => {
    if (raf) return;
    if (win && typeof win.requestAnimationFrame === 'function') raf = win.requestAnimationFrame(() => { raf = 0; draw(); });
    else { draw(); }
  };
  scroller.addEventListener('scroll', onScroll);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null;
  ro?.observe(scroller);

  applyFilters();
  applySort();
  table.setAttribute('aria-rowcount', String(count() + (selecting ? 2 : 1)));
  paintFilterButtons();
  draw(true);

  return {
    el: scroller,
    get length() { return count(); },
    get totalLength() { return rows.length; },
    orderedRows(scope = 'filtered') {
      const snapshotRows = rows;
      const snapshotOrder = scope === 'all' ? sortedIndices(null) : order;
      const n = snapshotOrder ? snapshotOrder.length : snapshotRows.length;
      return (function* () {
        for (let i = 0; i < n; i++) yield snapshotRows[snapshotOrder ? snapshotOrder[i] : i];
      })();
    },
    setRows(next) {
      rows = next;
      distinctCache.clear();
      refresh();
      notify();
    },
    filters: () => Object.fromEntries([...colFilters].map(([ci, f]) => [cols[ci].header, f])),
    filterSummary: (only) => describeFilters([...colFilters]
      .filter(([ci]) => !only || only.includes(cols[ci].header))
      .map(([ci, filter]) => ({ header: cols[ci].header, filter }))),
    rowsPassing(headers) {
      const snapshotRows = rows;
      const idx = passing([...colFilters].filter(([ci]) => headers.includes(cols[ci].header)));
      const n = idx ? idx.length : snapshotRows.length;
      return (function* () { for (let i = 0; i < n; i++) yield snapshotRows[idx ? idx[i] : i]; })();
    },
    clearFilters() {
      if (colFilters.size === 0) return;
      colFilters.clear();
      refresh();
      notify();
    },
    get selecting() { return selecting; },
    setSelecting(on) {
      if (!opts.selectable || on === selecting) return;
      selecting = on;
      pickRow.style.display = on ? '' : 'none';
      table.setAttribute('aria-rowcount', String(count() + (selecting ? 2 : 1)));
      if (!on) { selected.clear(); for (const cb of pickBoxes) if (cb) cb.checked = false; paintSelection(); }
      draw(true);
      notify();
    },
    selectedColumns: () => [...selected].sort((a, b) => a - b),
    subscribe(listener) { listeners.push(listener); },
    drawnRange: () => ({ first, last }),
    destroy() {
      scroller.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      if (raf && win) win.cancelAnimationFrame(raf);
      scroller.remove();
    },
  };
}
