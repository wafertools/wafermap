// Column filters, the export's choice of rows and Plot columns on the Data tab's tables (canvas-adapter/virtualTable.ts,
// tableFilter.ts, columnFilterPopup.ts, dataTab.ts, stats/columnPlot.ts). DOM chrome and exported text, never pixels.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'DOMRect']) {
  globalThis[k] = k === 'window' ? dom.window : dom.window[k];
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.ResizeObserver = dom.window.ResizeObserver;
const noop = () => {};
dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return () => ({ width: 10 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 300 };
  return noop;
} });

const { buildWaferMap } = await import('../dist/index.js');
const { analyzeWaferLot } = await import('../dist/packages/stats/index.js');
const { renderDataSection } = await import('../dist/packages/canvas-adapter/dataTab.js');
const { plotForColumns, conditionForFilter } = await import('../dist/packages/stats/columnPlot.js');
const { applyConditions, resolvePlot } = await import('../dist/packages/stats/plotData.js');
const { toPlotItems } = await import('../dist/packages/canvas-adapter/plotItems.js');
const { rangeTest, valuesTest, describeFilter, describeFilters, distinctValues, numberExtent, filterNumber } = await import('../dist/packages/canvas-adapter/tableFilter.js');
const { createVirtualTable } = await import('../dist/packages/canvas-adapter/virtualTable.js');


const DEFS = [
  { testNumber: 1050, name: 'vth', unit: 'V', limitLow: 0.4, limitHigh: 0.6 },
  { testNumber: 1060, name: 'idsat', unit: 'A' },
];

function lot(count = 2, dieCount = 24) {
  const items = Array.from({ length: count }, (_, i) => {
    const r = buildWaferMap({
      results: Array.from({ length: dieCount }, (_, k) => ({
        x: k % 6, y: Math.floor(k / 6), hbin: k % 4 === 0 ? 2 : 1,
        testValues: { 1050: 0.4 + (i * dieCount + k) / 1000, 1060: 0.001 + k / 1e5 },
      })),
      waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}`, split: i % 2 ? 'FF' : 'TT' } },
      dieConfig: { width: 10, height: 10 }, passBins: [1], testDefs: DEFS,
    });
    return { label: `W${i + 1}`, dies: r.dies, waferIndex: i, wafer: r.wafer, passBins: [1] };
  });
  return items;
}

function mountSection(items, extra = {}) {
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  let view = extra.view ?? 'dies';
  const saved = [];
  const draw = () => {
    host.innerHTML = '';
    const s = renderDataSection({
      doc: dom.window.document, items, testDefs: DEFS, allTestDefs: DEFS, ringCount: 4, yieldByWaferIndex: new Map(),
      onSaveText: (c, n) => { saved.push({ c, n }); },
      buildStatistics: () => ({ cards: [], destroy() {} }),
      view, onViewChange: v => { view = v; draw(); }, diesLayout: 'wide', onDiesLayoutChange() {}, ...extra,
    });
    host.appendChild(s.card);
  };
  draw();
  return { host, saved, draw };
}

const click = (el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
const doc = dom.window.document;
const filterButton = (header) => doc.querySelector(`[data-wmap-column-filter-button="${header}"]`);
const popup = () => doc.querySelector('[data-wmap-column-filter]');
const byText = (root, text) => [...root.querySelectorAll('button')].find(b => b.textContent === text);
const note = () => doc.querySelector('[data-wmap-data-note]').textContent;
// The headings are one row, or two while the tick row is showing.
const rowCount = () => {
  const tickRow = doc.querySelector('table thead tr:nth-child(2)');
  return Number(doc.querySelector('table').getAttribute('aria-rowcount')) - (tickRow && tickRow.style.display !== 'none' ? 2 : 1);
};

function filterRange(header, from, to) {
  click(filterButton(header));
  const inputs = popup().querySelectorAll('input[type="text"]');
  inputs[0].value = from; inputs[1].value = to;
  click(byText(popup(), 'Apply'));
}

// ── The pure rules ───────────────────────────────────────────────────────────

test('a range keeps from and to inclusive, either end open, and blanks only when asked', () => {
  const num = (r) => filterNumber(r);
  const f = { kind: 'range', min: 1, max: 3, blank: false };
  const t = rangeTest(f, num);
  assert.deepEqual([0, 1, 2, 3, 4, '', undefined, NaN].map(t), [false, true, true, true, false, false, false, false]);
  assert.equal(rangeTest({ ...f, blank: true }, num)(''), true, 'blank kept when asked');
  assert.equal(rangeTest({ kind: 'range', min: 2, blank: false }, num)(99), true, 'no upper end');
  assert.equal(filterNumber('1,234.5'), 1234.5);
});

test('a values filter keeps the listed texts, and a blank cell is the value empty text', () => {
  const t = valuesTest({ kind: 'values', values: ['1', ''] }, (r) => r);
  assert.deepEqual(['1', '2', ''].map(t), [true, false, true]);
});

test('filters read in plain words', () => {
  assert.equal(describeFilter({ kind: 'range', min: 1, max: 3, blank: false }), 'from 1 to 3');
  assert.equal(describeFilter({ kind: 'range', max: 3, blank: true }), 'up to 3, and blank cells');
  assert.equal(describeFilter({ kind: 'values', values: ['1', '2'] }), '1 and 2');
  assert.equal(describeFilter({ kind: 'values', values: ['a', 'b', 'c', 'd', 'e', 'f'] }), 'a, b, c and 3 more');
  assert.equal(describeFilters([{ header: 'Site', filter: { kind: 'values', values: ['2'] } }, { header: 'vth', filter: { kind: 'range', min: 0.5, blank: false } }]), 'Site: 2; vth: from 0.5');
});

test('distinct values are counted, most frequent first, and the number extent counts blanks', () => {
  assert.deepEqual(distinctValues(['b', 'a', 'b', 'c', 'b', 'a'], (r) => r), [{ value: 'b', count: 3 }, { value: 'a', count: 2 }, { value: 'c', count: 1 }]);
  assert.deepEqual(numberExtent([3, 1, NaN, 2], (r) => r), { min: 1, max: 3, blanks: 1 });
  assert.equal(numberExtent([NaN], (r) => r), undefined);
});

// ── The table ────────────────────────────────────────────────────────────────

const mk = (extra = {}) => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ n: i, grp: i % 2 ? 'odd' : 'even' }));
  const vt = createVirtualTable({
    columns: [{ header: 'N', get: (r) => String(r.n), sortKey: (r) => r.n, numeric: true }, { header: 'Group', get: (r) => r.grp }],
    rows, ariaLabel: 't', ...extra,
  });
  return { vt, rows };
};

test('table: an initial range filter narrows the rows, and orderedRows can ask for all of them', () => {
  const { vt } = mk({ filters: { N: { kind: 'range', min: 3, max: 6, blank: false } } });
  assert.equal(vt.length, 4);
  assert.equal(vt.totalLength, 10);
  assert.deepEqual([...vt.orderedRows()].map(r => r.n), [3, 4, 5, 6]);
  assert.deepEqual([...vt.orderedRows('all')].map(r => r.n), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(vt.filterSummary(), 'N: from 3 to 6');
});

test('table: filters on two columns must both hold; sorting applies inside the filter, and "all" follows the sort too', () => {
  const { vt } = mk({ filters: { N: { kind: 'range', min: 2, blank: false }, Group: { kind: 'values', values: ['even'] } } });
  assert.deepEqual([...vt.orderedRows()].map(r => r.n), [2, 4, 6, 8]);
  const th = [...vt.el.querySelectorAll('th')].find(t => t.textContent.startsWith('N'));
  click(th); click(th);   // descending
  assert.deepEqual([...vt.orderedRows()].map(r => r.n), [8, 6, 4, 2]);
  assert.deepEqual([...vt.orderedRows('all')].map(r => r.n), [9, 8, 7, 6, 5, 4, 3, 2, 1, 0], 'every row, in the sort shown');
});

test('table: clearing the filters restores every row and tells the listener; a filter on an unknown column is dropped', () => {
  const { vt } = mk({ filters: { N: { kind: 'range', min: 5, blank: false }, Nope: { kind: 'values', values: ['x'] } } });
  assert.equal(vt.length, 5);
  assert.deepEqual(Object.keys(vt.filters()), ['N']);
  let heard = 0;
  vt.subscribe(() => { heard++; });
  vt.clearFilters();
  assert.equal(vt.length, 10);
  assert.equal(vt.filterSummary(), '');
  assert.equal(heard, 1);
});

test('table: a filter button on each column, filled when on, and it does not sort the column', () => {
  const { vt } = mk({ filters: { N: { kind: 'range', min: 5, blank: false } } });
  const buttons = [...vt.el.querySelectorAll('[data-wmap-column-filter-button]')];
  assert.equal(buttons.length, 2);
  assert.match(buttons[0].getAttribute('aria-label'), /N: on/);
  assert.doesNotMatch(buttons[1].getAttribute('aria-label'), /on$/);
  click(buttons[0]);
  assert.equal(vt.el.querySelector('th').getAttribute('aria-sort'), 'none', 'opening the filter is not a sort');
  doc.querySelector('[data-wmap-column-filter]')?.remove();
});

test('table: a column can opt out of filtering', () => {
  const vt = createVirtualTable({ columns: [{ header: 'A', get: (r) => r, filter: false }], rows: ['x'], ariaLabel: 't' });
  assert.equal(vt.el.querySelectorAll('[data-wmap-column-filter-button]').length, 0);
});

// ── The Data tab ─────────────────────────────────────────────────────────────

test('Dies: a range on a test narrows the table, the note says so, and the buttons for filters appear', () => {
  const items = lot(2, 24);
  mountSection(items);
  assert.equal(rowCount(), 48);
  assert.equal(doc.querySelector('[data-wmap-data-scope-group]').style.display, 'none', 'no choice of rows while nothing is filtered');
  assert.equal(byText(doc, 'Clear filters').style.display, 'none');
  filterRange('vth (V)', '0.41', '0.42');
  const kept = rowCount();
  assert.ok(kept > 0 && kept < 48, `kept ${kept}`);
  assert.match(note(), new RegExp(`${kept} of 48 dies shown`));
  assert.match(note(), /Filtered by vth \(V\): from 0.41 to 0.42/);
  assert.equal(doc.querySelector('[data-wmap-data-scope-group]').style.display, 'inline-flex');
  click(byText(doc, 'Clear filters'));
  assert.equal(rowCount(), 48);
  assert.equal(doc.querySelector('[data-wmap-data-scope-group]').style.display, 'none');
});

test('Dies: a file holds the filtered rows by default and every row on request, and the name says which', () => {
  const items = lot(2, 24);
  const { saved } = mountSection(items);
  filterRange('vth (V)', '0.41', '0.42');
  const kept = rowCount();
  click(doc.querySelector('[data-wmap-data-export]'));
  assert.equal(saved.at(-1).n, 'die-list-filtered.csv');
  assert.equal(saved.at(-1).c.split('\n').length - 1, kept);
  click(doc.querySelector('[data-wmap-data-scope="all"]'));
  assert.match(note(), /A file holds all 48 dies: the filters are not applied/);
  click(doc.querySelector('[data-wmap-data-export]'));
  assert.equal(saved.at(-1).n, 'die-list.csv');
  assert.equal(saved.at(-1).c.split('\n').length - 1, 48);
  assert.equal(rowCount(), kept, 'the table on screen is unchanged by the choice');
});

test('Dies: a value filter lists each value with its count, and a checklist choice filters', () => {
  mountSection(lot(2, 24));
  click(filterButton('Hard bin'));
  const rows = [...popup().querySelectorAll('label')].map(l => l.textContent);
  assert.ok(rows.some(t => /^1\s*36$/.test(t.replace(/\s+/g, ''))) || rows.some(t => /36/.test(t)), rows.join('|'));
  click(byText(popup(), 'Select none'));
  const boxes = [...popup().querySelectorAll('input[type="checkbox"]')];
  const bin2 = boxes.find((b) => /^2/.test(b.closest('label').textContent.trim()));
  bin2.checked = true; bin2.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  click(byText(popup(), 'Apply'));
  assert.equal(rowCount(), 12, 'bin 2 is a die in four');
  assert.match(note(), /Filtered by Hard bin: 2/);
});

test('Dies: Escape closes the popup without applying, and focus returns to the button', () => {
  mountSection(lot(1, 12));
  const btn = filterButton('vth (V)');
  click(btn);
  const input = popup().querySelector('input[type="text"]');
  input.value = '0.41';
  popup().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(popup(), null);
  assert.equal(rowCount(), 12);
  assert.equal(doc.activeElement, btn);
});

test('the same filters are kept when the host hands them back, and heard when they change', () => {
  const heard = [];
  mountSection(lot(2, 24), { onTableFiltersChange: (v, f) => heard.push([v, Object.keys(f)]) });
  filterRange('vth (V)', '0.41', '0.42');
  assert.deepEqual(heard.at(-1), ['dies', ['vth (V)']]);
  const filters = { dies: { 'vth (V)': { kind: 'range', min: 0.41, max: 0.42, blank: false } } };
  mountSection(lot(2, 24), { tableFilters: filters });
  assert.ok(rowCount() < 48);
});

test('Wafers: filter by a wafer attribute and the file says it is filtered', () => {
  const items = lot(4, 12);
  const { saved } = mountSection(items, { view: 'wafers' });
  assert.equal(rowCount(), 4);
  click(filterButton('Split'));
  click(byText(popup(), 'Select none'));
  const tt = [...popup().querySelectorAll('input[type="checkbox"]')].find(b => /^TT/.test(b.closest('label').textContent.trim()));
  tt.checked = true; tt.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  click(byText(popup(), 'Apply'));
  assert.equal(rowCount(), 2);
  click(doc.querySelector('[data-wmap-data-export]'));
  assert.equal(saved.at(-1).n, 'wafers-filtered.csv');
});

// ── Plot columns ─────────────────────────────────────────────────────────────

test('Plot columns: offered only when the host can plot, and the ticks appear only once the reader starts choosing', () => {
  mountSection(lot(2, 12));
  assert.equal(byText(doc, 'Plot columns'), undefined);
  assert.equal(doc.querySelectorAll('[data-wmap-plot-column]').length, 0);
  mountSection(lot(2, 12), { onPlotColumns() {} });
  assert.ok(byText(doc, 'Plot columns'));
  const row = () => doc.querySelector('[data-wmap-plot-column]')?.closest('tr');
  assert.equal(row().style.display, 'none', 'no tick row until asked for');
  assert.equal(byText(doc, 'Cancel').style.display, 'none');
  click(byText(doc, 'Plot columns'));
  assert.equal(row().style.display, '', 'the tick row is shown');
  const ticked = [...doc.querySelectorAll('[data-wmap-plot-column]')].map(c => c.dataset.wmapPlotColumn);
  assert.ok(ticked.includes('vth (V)') && ticked.includes('X') && ticked.includes('Hard bin'), ticked.join(','));
  assert.match(note(), /Tick the columns to plot, then press Plot\./);
  assert.equal(byText(doc, 'Cancel').style.display, '');
});

test('Plot columns: a tick sits as its heading does, a ticked column is tinted and marked, and Cancel clears them', () => {
  mountSection(lot(2, 12), { onPlotColumns() {} });
  click(byText(doc, 'Plot columns'));
  const cb = doc.querySelector('[data-wmap-plot-column="vth (V)"]');
  const heads = [...doc.querySelectorAll('thead tr:first-child th')];
  const at = heads.findIndex(t => t.textContent.startsWith('vth'));
  assert.equal(cb.closest('th').style.textAlign, heads[at].style.textAlign, 'aligned with its heading');
  assert.equal(heads[at].style.textAlign, 'right', 'a number column is right-aligned');
  cb.checked = true; cb.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.match(heads[at].style.boxShadow, /inset/, 'the heading has an accent line');
  const cell = doc.querySelector('tbody tr[aria-rowindex] td:nth-child(' + (at + 1) + ')');
  assert.ok(cell.style.background, 'the column is tinted down its length');
  const other = doc.querySelector('tbody tr[aria-rowindex] td:nth-child(1)');
  assert.ok(!other.style.background, 'other columns are not');
  click(byText(doc, 'Cancel'));
  assert.equal(doc.querySelector('thead tr:nth-child(2)').style.display, 'none');
  assert.equal(heads[at].style.boxShadow, '');
  assert.equal(byText(doc, 'Plot columns').getAttribute('aria-disabled'), 'false', 'back to the plain button');
});

test('a filtered column\'s heading is tinted, and the filter button is the three-line glyph', () => {
  mountSection(lot(2, 24));
  const heads = () => [...doc.querySelectorAll('thead tr:first-child th')];
  const at = () => heads().findIndex(t => t.textContent.startsWith('vth'));
  assert.equal(heads()[at()].style.background, '');
  filterRange('vth (V)', '0.41', '0.42');
  assert.ok(heads()[at()].style.background, 'tinted');
  assert.equal(heads()[0].style.background, '', 'the others are not');
  assert.match(filterButton('vth (V)').querySelector('path').getAttribute('d'), /^M1\.5 3h9M3\.5 6h5M5 9h2$/);
  click(byText(doc, 'Clear filters'));
  assert.equal(heads()[at()].style.background, '');
});

test('Plot columns: when the ticked columns cannot be drawn together the note says why, not only the greyed button', () => {
  mountSection(lot(2, 12), { onPlotColumns() {} });
  tick('Hard bin', 'Site', 'Y');
  tick('X');
  assert.equal(byText(doc, 'Plot (4)').getAttribute('aria-disabled'), 'true');
  assert.match(note(), /do not make one chart/);
});

test('Plot columns: with nothing ticked the button says why it cannot, and does nothing', () => {
  let asked = 0;
  mountSection(lot(2, 12), { onPlotColumns() { asked++; } });
  click(byText(doc, 'Plot columns'));
  const btn = byText(doc, 'Plot');
  assert.equal(btn.getAttribute('aria-disabled'), 'true');
  click(btn);
  assert.equal(asked, 0);
});

const tick = (...headers) => {
  if (!doc.querySelector('[data-wmap-plot-column]') || doc.querySelector('[data-wmap-plot-column]').closest('tr').style.display === 'none') click(byText(doc, 'Plot columns'));
  for (const h of headers) {
    const cb = doc.querySelector(`[data-wmap-plot-column="${h}"]`);
    cb.checked = true; cb.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  }
};
const dieCount = (req) => req.items.reduce((n, it) => n + it.dies.length, 0);
const kept = (req) => applyConditions(req.plot.where?.conditions ?? [], toPlotItems(req.items.map(it => ({ ...it, ringCount: 4 }))), { testDefs: DEFS });

test('Plot columns: two tests ticked ask for a scatter, and the range on a test goes with the chart as its own filter', () => {
  let got;
  mountSection(lot(2, 24), { onPlotColumns: (req) => { got = req; } });
  filterRange('vth (V)', '0.41', '0.42');
  const shown = rowCount();
  tick('vth (V)', 'idsat (A)');
  const btn = byText(doc, 'Plot (2)');
  assert.equal(btn.getAttribute('aria-disabled'), 'false');
  click(btn);
  assert.equal(got.plot.chart, 'scatter');
  assert.deepEqual(got.plot.fields.x, { test: 1050, name: 'vth' });
  assert.deepEqual(got.plot.fields.y, { test: 1060, name: 'idsat' });
  assert.deepEqual(got.plot.where, { conditions: [{ field: { test: 1050, name: 'vth' }, min: 0.41, max: 0.42 }] });
  assert.equal(dieCount(got), 48, 'every die is handed over: the chart applies the filter itself, so what is saved is what is drawn');
  assert.equal(kept(got).dies.kept, shown, 'and it keeps exactly the dies the table shows');
  assert.equal(got.population, 'in the table');
});

test('Plot columns: a hard-bin list and a site list go with the chart, in the plot\'s own words', () => {
  let got;
  mountSection(lot(2, 24), { onPlotColumns: (req) => { got = req; } });
  click(filterButton('Hard bin'));
  click(byText(popup(), 'Select none'));
  const two = [...popup().querySelectorAll('input[type="checkbox"]')].find(b => /^2/.test(b.closest('label').textContent.trim()));
  two.checked = true; two.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  click(byText(popup(), 'Apply'));
  const shown = rowCount();
  tick('vth (V)');
  click(byText(doc, 'Plot (1)'));
  assert.deepEqual(got.plot.where.conditions, [{ field: { builtin: 'hbin' }, values: ['Bin 2'] }]);
  assert.equal(kept(got).dies.kept, shown);
});

test('Plot columns: a filter a chart cannot hold stays out of the chart, and the chart says so', () => {
  let got;
  const items = lot(2, 24);
  // A die with no idsat result, so "Include blank cells" has something to keep.
  items[0].dies = items[0].dies.map((d, i) => (i === 0 ? { ...d, testValues: { 1050: 0.41 } } : d));
  mountSection(items, { onPlotColumns: (req) => { got = req; } });
  click(filterButton('idsat (A)'));
  const inputs = popup().querySelectorAll('input[type="text"]');
  inputs[0].value = '0.0011';
  const blank = popup().querySelector('input[type="checkbox"]');
  blank.checked = true;
  click(byText(popup(), 'Apply'));
  const shown = rowCount();
  tick('vth (V)');
  click(byText(doc, 'Plot (1)'));
  assert.equal(got.plot.where, undefined, 'nothing to carry');
  assert.equal(dieCount(got), shown, 'drawn over the rows the table shows');
  assert.match(got.population, /^filtered by idsat \(A\): from 0\.0011, and blank cells \(not saved with the chart\)$/);
});

test('Plot columns: filters that can be carried and one that cannot are split, and the chart is over the rows the second leaves', () => {
  let got;
  const items = lot(2, 24);
  items[0].dies = items[0].dies.map((d, i) => (i === 0 ? { ...d, testValues: { 1050: 0.41 } } : d));
  mountSection(items, { onPlotColumns: (req) => { got = req; } });
  filterRange('vth (V)', '0.41', '0.42');
  click(filterButton('idsat (A)'));
  popup().querySelector('input[type="checkbox"]').checked = true;   // keep blanks: not expressible
  popup().querySelectorAll('input[type="text"]')[0].value = '0.0011';
  click(byText(popup(), 'Apply'));
  tick('vth (V)');
  click(byText(doc, 'Plot (1)'));
  assert.deepEqual(got.plot.where.conditions.map(c => c.field.test), [1050]);
  assert.match(got.population, /^filtered by idsat \(A\)/);
  assert.equal(kept(got).dies.kept, rowCount(), 'together they keep the dies the table shows');
});

test('Plot columns on Wafers: a test mean and an attribute plot at wafer level', () => {
  let got;
  mountSection(lot(4, 12), { view: 'wafers', onPlotColumns: (req) => { got = req; } });
  tick('Split', 'vth (V) mean');
  click(byText(doc, 'Plot (2)'));
  assert.equal(got.plot.chart, 'bar');
  assert.equal(got.plot.level, 'wafer');
  assert.equal(got.items.length, 4);
  assert.equal(got.population, 'in the table');
});

test('Plot columns on Wafers: a split filter goes with the chart and keeps the same wafers', () => {
  let got;
  mountSection(lot(4, 12), { view: 'wafers', onPlotColumns: (req) => { got = req; } });
  click(filterButton('Split'));
  click(byText(popup(), 'Select none'));
  const tt = [...popup().querySelectorAll('input[type="checkbox"]')].find(b => /^TT/.test(b.closest('label').textContent.trim()));
  tt.checked = true; tt.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  click(byText(popup(), 'Apply'));
  tick('vth (V) mean');
  click(byText(doc, 'Plot (1)'));
  assert.deepEqual(got.plot.where.conditions, [{ field: { meta: 'split' }, values: ['TT'] }]);
  assert.equal(got.items.length, 4, 'all wafers are handed over; the chart keeps two');
  assert.equal(applyConditions(got.plot.where.conditions, toPlotItems(got.items.map(it => ({ ...it, ringCount: 4 }))), { testDefs: DEFS }).wafers.kept, 2);
});

test('a wafer\'s test-mean filter has no chart equal, and the reason is given', () => {
  assert.match(conditionForFilter({ builtin: 'hbin' }, { kind: 'range', min: 1, blank: false }).reason, /categories/);
  assert.match(conditionForFilter({ test: 1, name: 'a' }, { kind: 'values', values: ['1'] }).reason, /numbers/);
  assert.match(conditionForFilter({ test: 1 }, { kind: 'range', min: 1, blank: true }).reason, /no value/);
  assert.deepEqual(conditionForFilter({ builtin: 'site' }, { kind: 'values', values: ['2', '3'] }), { field: { builtin: 'site' }, values: ['Site 2', 'Site 3'] });
});

// ── Which chart the columns suggest ──────────────────────────────────────────

const T = (n) => ({ field: { test: n, name: `t${n}` }, label: `t${n}` });
const C = (b) => ({ field: { builtin: b }, label: b });

test('columns suggest a chart: one number, one category, both, two numbers, three tests', () => {
  assert.equal(plotForColumns([T(1)], 'die', 'a').plot.chart, 'histogram');
  assert.equal(plotForColumns([C('hbin')], 'die', 'a').plot.chart, 'bar');
  // One picture of what was ticked, not a colour (or a bin) per wafer: the reader can add a colour.
  assert.deepEqual(plotForColumns([T(1)], 'wafer', 'a').plot.fields, { y: { test: 1, name: 't1' }, color: { none: true } });
  const box = plotForColumns([T(1), C('site')], 'die', 'a').plot;
  assert.equal(box.chart, 'box');
  assert.deepEqual(box.fields, { x: { builtin: 'site' }, y: { test: 1, name: 't1' }, color: { none: true } });
  assert.equal(plotForColumns([T(1), T(2)], 'die', 'a').plot.chart, 'scatter');
  assert.deepEqual(plotForColumns([T(1), T(2), C('hbin')], 'die', 'a').plot.fields.color, { builtin: 'hbin' });
  const set = plotForColumns([T(1), T(2), T(3)], 'die', 'a').plot;
  assert.equal(set.chart, 'box');
  assert.deepEqual(set.fields.y.tests, [1, 2, 3]);
  assert.deepEqual(set.fields.x, { builtin: 'test' });
});

test('two categories make a bar of counts by the first, stacked by the second; with a number it is coloured', () => {
  const bar = plotForColumns([C('ring'), C('sbin')], 'die', 'a').plot;
  assert.equal(bar.chart, 'bar');
  assert.equal(bar.stack, 'stack');
  assert.deepEqual(bar.fields, { x: { builtin: 'ring' }, color: { builtin: 'sbin' } });
  const box = plotForColumns([T(1), C('site'), C('hbin')], 'die', 'a').plot;
  assert.equal(box.chart, 'box');
  assert.deepEqual(box.fields, { x: { builtin: 'site' }, y: { test: 1, name: 't1' }, color: { builtin: 'hbin' } });
  assert.equal(plotForColumns([T(1), C('split'), C('hbin')], 'wafer', 'a').plot.chart, 'bar');
});

test('columns that make no chart are refused with the reason', () => {
  assert.match(plotForColumns([], 'die', 'a').problem, /Tick one or more/);
  assert.match(plotForColumns([T(1), T(2), C('x')], 'die', 'a').problem, /Three or more number columns plot together only when each is a test/);
  assert.match(plotForColumns([T(1), T(2), T(3), C('hbin')], 'die', 'a').problem, /do not make one chart/);
  assert.match(plotForColumns([C('hbin'), C('site'), C('ring')], 'die', 'a').problem, /do not make one chart/);
  assert.match(plotForColumns([T(1), T(2), C('hbin'), C('site')], 'die', 'a').problem, /do not make one chart/);
});

// ── Reading a share of each colour ───────────────────────────────────────────

test('a bar of each colour\'s share of its own total says every colour adds up to 100% across the bars; a stack does not', () => {
  const items = toPlotItems(lot(2, 24).map(it => ({ ...it, ringCount: 4 })));
  const fields = { x: { builtin: 'ring' }, color: { builtin: 'hbin' } };
  const shares = resolvePlot({ id: 'a', chart: 'bar', fields, barNorm: 'percent' }, items, { testDefs: DEFS });
  assert.match(shares.aggregation, /^each hard bin adds up to 100% across the bars$/i);
  const stacked = resolvePlot({ id: 'b', chart: 'bar', fields, stack: 'stack' }, items, { testDefs: DEFS });
  assert.ok(!/100%/.test(stacked.aggregation ?? ''), 'a stack has no such note');
});

test('a filter button pressed twice closes its popup, and one on another column replaces it', () => {
  mountSection(lot(2, 24));
  click(filterButton('vth (V)'));
  assert.equal(doc.querySelectorAll('[data-wmap-column-filter]').length, 1);
  click(filterButton('vth (V)'));
  assert.equal(doc.querySelectorAll('[data-wmap-column-filter]').length, 0, 'the second press closes it');
  click(filterButton('vth (V)'));
  click(filterButton('idsat (A)'));
  assert.equal(doc.querySelectorAll('[data-wmap-column-filter]').length, 1, 'only the latest is open');
  assert.equal(popup().dataset.wmapColumnFilter, 'idsat (A)');
  popup().remove();
});

test('the Data tables window keeps each table\'s filters while another view is open', async () => {
  const { renderDataTables } = await import('../dist/packages/canvas-adapter/dataTab.js');
  const host = doc.getElementById('host');
  host.innerHTML = '';
  const t = renderDataTables({ doc, items: lot(2, 24), testDefs: DEFS, ringCount: 4, view: 'dies' });
  host.appendChild(t.el);
  filterRange('vth (V)', '0.41', '0.42');
  const filtered = rowCount();
  assert.ok(filtered > 0 && filtered < 48, 'the Dies table is narrowed');
  click([...doc.querySelectorAll('[role="radiogroup"] button')].find(b => b.textContent === 'Wafers'));
  click([...doc.querySelectorAll('[role="radiogroup"] button')].find(b => b.textContent === 'Dies'));
  assert.equal(rowCount(), filtered, 'back on Dies the filter is still on');
  assert.ok(doc.querySelector('[data-wmap-data-clear-filters]').style.display !== 'none', 'and Clear filters is offered');
  t.destroy();
});

test('Dies: a wafer field column filters the dies and is plotted as the wafer field', () => {
  let got;
  mountSection(lot(4, 12), { onPlotColumns: (req) => { got = req; } });
  const heads = [...doc.querySelectorAll('th')].map(t => t.textContent);
  assert.ok(heads.includes('Split'), heads.join(' | '));
  tick('Split', 'vth (V)');
  click(byText(doc, 'Plot (2)'));
  assert.ok(got, 'the plot request was made');
  assert.match(JSON.stringify(got.plot.fields), /"meta":"split"/, 'Split is the wafer field, not a text column');
});

test('Dies: a field with a value of its own on nearly every wafer (a serial) is not a column; it stays in the Wafers table', () => {
  const items = lot(6, 6).map((it, i) => ({ ...it, wafer: { ...it.wafer, metadata: { ...it.wafer.metadata, serial: `S${i}`, temperature: i % 2 ? '25' : '85' } } }));
  mountSection(items);
  const heads = [...doc.querySelectorAll('thead tr:first-child th')].map(t => t.textContent);
  assert.ok(heads.includes('Temperature') && heads.includes('Split'), heads.join(' | '));
  assert.ok(!heads.some(h => /serial/i.test(h)), `no serial column: ${heads.join(' | ')}`);
});
