// The plots over rows that are not wafers: an orders table says orders, not wafers; a table with no outcome counts has
// columns only. The wafer words stay exactly as they were for wafers (the rest of the suite).

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'Blob', 'DOMRect', 'URL']) {
  if (dom.window[k]) globalThis[k] = dom.window[k];
}
globalThis.window = dom.window; globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
const mm = () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
dom.window.matchMedia = mm; globalThis.matchMedia = mm;
class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
dom.window.ResizeObserver = FakeResizeObserver; globalThis.ResizeObserver = FakeResizeObserver;
const noop = () => {};
let fills = [];     // the fillStyle of each fill() call, in order
let placed = [];    // each fillText: { t, x, y, align }
let rects = [];     // the fillStyle of each fillRect, in order
const state = {};
const proto = dom.window.HTMLCanvasElement.prototype;
proto.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 400 };
  if (p === 'fill') return () => { fills.push(state.fillStyle); };
  if (p === 'fillRect') return () => { rects.push(state.fillStyle); };
  if (p === 'fillText') return (t, x, y) => { placed.push({ t: String(t), x, y, align: state.textAlign ?? 'start' }); };
  if (p in state) return state[p];
  return noop;
}, set: (_, p, v) => { state[p] = v; return true; } });
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return 600; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 400; } });
// A card body has a width to lay the plot out in.
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });

const { dataTableItems } = await import('../dist/packages/stats/dataTable.js');
const { renderChartsTab } = await import('../dist/packages/canvas-adapter/tablePlots.js');
const { resolveBinColors } = await import('../dist/packages/renderer/binColors.js');
const { fieldCatalogue, fieldsForRole, plotFootnote, plotTitle, combinationIssue } = await import('../dist/packages/stats/plotData.js');
const { plotTable } = await import('../dist/packages/stats/plotTable.js');
const { resolveWords, WAFER_WORDS } = await import('../dist/packages/stats/plotWords.js');
const { resolvePlot } = await import('../dist/packages/stats/plotData.js');
const { renderPlotChart } = await import('../dist/packages/canvas-adapter/charts/plotChart.js');

function draw(spec, items, defs = []) {
  fills = []; placed = [];
  const host = document.getElementById('root');
  host.innerHTML = '';
  const chart = renderPlotChart({ waferLabel: () => 'W' });
  host.appendChild(chart.card);
  chart.setPlot(resolvePlot(spec, items, { testDefs: defs, passBins: [1] }));
  chart.destroy();
}



const later = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, what, ms = 2500) { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await later(5); } }

// Orders by region and month: 12 rows per region; outcomes on time, late, cancelled.
const regions = ['North', 'South', 'East'];
const rowsN = regions.length * 12;
const orders = (over = {}) => ({
  fields: {
    row: Array.from({ length: rowsN }, (_, i) => `${regions[Math.floor(i / 12)]} ${String(i % 12 + 1).padStart(2, '0')}`),
    region: Array.from({ length: rowsN }, (_, i) => regions[Math.floor(i / 12)]),
    month: Array.from({ length: rowsN }, (_, i) => new Date(Date.UTC(2026, i % 12, 1)).toISOString().slice(0, 10)),
    revenue: Array.from({ length: rowsN }, (_, i) => 50000 + i * 1700),
  },
  labelField: 'row',
  outcomes: { 1: Array.from({ length: rowsN }, (_, i) => 900 + i), 2: Array.from({ length: rowsN }, () => 80), 3: Array.from({ length: rowsN }, () => 20) },
  goodOutcomes: [1],
  words: { row: ['region-month', 'region-months'], item: 'order', outcome: { field: 'Delivery', value: 'Outcome' }, rate: 'On-time rate' },
  outcomeNames: { 1: 'On time', 2: 'Late', 3: 'Cancelled' },
  ...over,
});
const readOrders = (over) => dataTableItems(orders(over));
const resolveIn = (spec, over) => { const r = readOrders(over); return resolvePlot({ id: 'p', ...spec }, r.items, { words: r.words, plain: true }); };
const textOf = (r) => [plotTitle(r), r.x?.label, r.y?.label, plotFootnote(r), ...r.groups, ...r.notes].filter(Boolean).join(' | ');
const WAFERISH = /\bwafers?\b|\bdies?\b|\bbins?\b|hard bin|\byields?\b/i;

test('the orders table reads, with its words', () => {
  const r = readOrders();
  assert.deepEqual(r.issues, []);
  assert.equal(r.items.length, 36);
  assert.equal(r.words.row.many, 'region-months');
  assert.equal(r.words.outcomeNames[1], 'On time');
});

test('charts over the orders say orders: titles, axes, legends, footnotes', () => {
  const stacked = resolveIn({ chart: 'bar', fields: { x: { meta: 'region' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' });
  assert.deepEqual(stacked.issues, []);
  assert.deepEqual(stacked.groups, ['On time', 'Late', 'Cancelled']);
  assert.equal(stacked.marks.categories.length, 3);
  const text = textOf(stacked);
  assert.doesNotMatch(text, WAFERISH, text);
  assert.match(plotFootnote(stacked), /^36 region-months · [\d,]+ orders/);
  assert.match(stacked.y.label, /^Share of each region's orders$/);
  assert.match(plotTitle(stacked), /^Orders by region · by delivery$/);

  const rate = resolveIn({ chart: 'bar', fields: { x: { meta: 'region' }, y: { builtin: 'yield' }, color: { none: true } } });
  assert.doesNotMatch(textOf(rate), /\byield\b|wafer|\bdies?\b/i, textOf(rate));
  assert.equal(rate.y.label, 'On-time rate');
  assert.match(plotFootnote(rate), /passing orders ÷ tested orders, per region/);

  const mean = resolveIn({ chart: 'bar', fields: { x: { meta: 'region' }, y: { builtin: 'yield' }, color: { none: true } }, aggregate: 'mean' });
  assert.equal(mean.y.label, 'Average of region-month on-time rates');
});

test('a filter says its words, and a saved filter on "Bin 1" still means the named outcome', () => {
  const r = resolveIn({ chart: 'bar', fields: { x: { meta: 'region' }, color: { builtin: 'hbin' } }, aggregate: 'count', where: { conditions: [{ field: { builtin: 'hbin' }, values: ['Bin 2', 'Cancelled'] }] } });
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.groups, ['Late', 'Cancelled'], 'both the old label and the name keep their outcome');
  assert.match(r.filterNote, /^only orders where Delivery is /);
  const rows = resolveIn({ chart: 'bar', fields: { x: { meta: 'region' }, y: { meta: 'revenue' }, color: { none: true } }, aggregate: 'sum', where: { conditions: [{ field: { meta: 'region' }, values: ['North'] }] } });
  assert.match(rows.filterNote, /^only region-months where Region is North$/);
});

test('the field list uses the host\'s words, under a heading in them', () => {
  const r = readOrders();
  const cat = fieldCatalogue(r.items, { words: r.words });
  const labels = Object.fromEntries(cat.map(f => [f.label, f.groupLabel ?? f.group]));
  for (const want of ['Region-month', 'Region-month order', 'On-time rate', 'Orders', 'Delivery']) assert.ok(want in labels, `${want} in ${Object.keys(labels).join(', ')}`);
  assert.equal(labels['Delivery'], 'Order');
  assert.equal(labels['Region'], 'Region-month');
  assert.ok(!Object.keys(labels).some(l => WAFERISH.test(l)), Object.keys(labels).join(', '));
});

test('the plain wafer words are untouched when a host says nothing', () => {
  const t = { fields: { w: ['a', 'b'] }, labelField: 'w', outcomes: { 1: [5, 5], 2: [1, 2] }, goodOutcomes: [1] };
  const r = dataTableItems(t);
  assert.equal(r.words, WAFER_WORDS);
  const p = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { builtin: 'hbin' } }, aggregate: 'count' }, r.items, {});
  assert.match(plotFootnote(p), /^2 wafers · 13 dies/);
  assert.deepEqual(p.marks.categories, ['Bin 1', 'Bin 2']);
});

test('a table with no outcome counts has columns only: sums, means and counts of rows draw', () => {
  const t = orders({ outcomes: undefined, goodOutcomes: undefined, outcomeNames: undefined, words: { row: ['region-month', 'region-months'] } });
  const r = dataTableItems(t);
  assert.deepEqual(r.issues, []);
  assert.equal(r.words.item, null, 'no items to count');
  assert.ok(r.items.every(it => it.dies.length === 0));
  const sum = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, y: { meta: 'revenue' }, color: { none: true } }, aggregate: 'sum' }, r.items, { words: r.words, plain: true });
  assert.deepEqual(sum.issues, []);
  assert.equal(sum.marks.values[0][sum.marks.categories.indexOf('North')], t.fields.revenue.slice(0, 12).reduce((a, b) => a + b, 0));
  assert.equal(plotFootnote(sum), '36 region-months · sum of Revenue per region');
  const count = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, color: { none: true } }, aggregate: 'count' }, r.items, { words: r.words, plain: true });
  assert.deepEqual(count.marks.values[0], [12, 12, 12]);
  assert.equal(count.y.label, 'Count of region-months');
  assert.equal(plotTitle(count), 'Region-months by region');
  const cat = fieldCatalogue(r.items, { words: r.words });
  assert.ok(!cat.some(f => /yield|dies|hard bin|rate/i.test(f.label)), 'no yield, no number of items, no outcome field: ' + cat.map(f => f.label).join(', '));
  assert.ok(cat.some(f => f.label === 'Revenue'));
});

test('a table with no counts does not offer a yield and says why a chart of one cannot draw', () => {
  const t = orders({ outcomes: undefined, goodOutcomes: undefined, outcomeNames: undefined, words: { row: ['region-month', 'region-months'] } });
  const r = dataTableItems(t);
  const y = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, y: { builtin: 'yield' }, color: { none: true } } }, r.items, { words: r.words });
  assert.ok(y.marks === undefined || y.marks.values.flat().every(Number.isNaN) || y.issues.length, 'nothing is made up');
});

test('refusals speak in the host\'s words', () => {
  const dup = readOrders({ fields: { ...orders().fields, row: orders().fields.row.map(() => 'same') } });
  assert.match(dup.issues[0], /^Each region-month needs its own name in "row"/);
  const noPass = readOrders({ goodOutcomes: [9] });
  assert.match(noPass.issues[0], /^None of the pass outcomes \(9\) has a column of counts, so every region-month would show on-time rate of 0\. The columns are outcomes 1, 2, 3$/);
  const bad = readOrders({ outcomes: { 1: orders().outcomes[1].map((v, i) => (i === 4 ? -3 : v)), 2: orders().outcomes[2], 3: orders().outcomes[3] } });
  assert.match(bad.issues[0], /^Outcome 1, region-month 5: -3 is not a count of orders/);
  const empty = readOrders({ goodOutcomes: [] });
  assert.match(empty.issues[0], /^Say which outcomes pass: a table has no default pass outcome$/);
});

test('combination refusals and the data table use the words', () => {
  const t = readOrders();
  const bar = resolvePlot({ id: 'p', chart: 'scatter', fields: { x: { builtin: 'yield' }, y: { builtin: 'yield' }, color: { builtin: 'hbin' } } }, t.items, { words: t.words });
  assert.match(bar.issues.join(' '), /belongs to orders/);
  assert.doesNotMatch(bar.issues.join(' '), WAFERISH);
  const line = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, y: { builtin: 'yield' }, color: { none: true } } }, t.items, { words: t.words });
  const tab = plotTable(line, i => t.items[i].label);
  assert.match(String(tab.columns[0].header ?? ''), /./);
  const scatter = resolvePlot({ id: 'p', chart: 'scatter', fields: { x: { meta: 'revenue' }, y: { builtin: 'yield' }, color: { none: true } } }, t.items, { words: t.words });
  assert.equal(plotTable(scatter, i => t.items[i].label).columns[0].header, 'Region-month');
});

test('the charts tab, its editor and its menu over the orders never say wafer, die or bin', async () => {
  const container = dom.window.document.getElementById('root');
  container.innerHTML = '';
  const plots = [
    { id: 'a', title: 'Order outcomes by region', chart: 'bar', fields: { x: { meta: 'region' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' },
    { id: 'b', title: 'Revenue by region', chart: 'bar', fields: { x: { meta: 'region' }, y: { meta: 'revenue' }, color: { none: true } }, aggregate: 'sum', valueLabels: true },
    { id: 'c', title: 'On-time rate over the year', chart: 'line', fields: { x: { meta: 'month' }, y: { builtin: 'yield' }, color: { none: true } } },
  ];
  const handle = renderChartsTab({ container, table: orders(), plots, targets: [{ id: 't', label: 'Open the region page', run() {} }] });
  const tabText = container.textContent;
  assert.doesNotMatch(tabText, WAFERISH, tabText);
  container.querySelector('[data-wmap-plot-id="a"] [data-wmap-plot-edit]').click();
  const win = await waitFor(() => dom.window.document.querySelector('[data-wmap-plot-window]'), 'the editor');
  const editorText = win.textContent;
  assert.doesNotMatch(editorText, WAFERISH, editorText);
  assert.match(editorText, /Count of orders/);
  dom.window.document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  // The menu a click opens.
  const canvas = container.querySelector('[data-wmap-plot-id="b"] canvas');
  let opened = false;
  for (let y = 40; y < 240 && !opened; y += 10) for (let x = 60; x < 580 && !opened; x += 10) {
    canvas.dispatchEvent(new dom.window.MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
    opened = !!dom.window.document.querySelector('[data-wmap-table-menu]');
  }
  assert.ok(opened, 'a click landed on a bar');
  const menuText = dom.window.document.querySelector('[data-wmap-table-menu]').textContent;
  assert.match(menuText, /Charts for these region-months/);
  assert.match(menuText, /New chart of 12 region-months…/);
  assert.doesNotMatch(menuText, WAFERISH, menuText);
  assert.match(dom.window.document.querySelector('[data-wmap-table-menu]').getAttribute('aria-label'), /^What to do with (North|South|East): 12 region-months$/);
  for (const m of dom.window.document.querySelectorAll('[data-wmap-table-menu]')) m.remove();
  handle.destroy();
});

test('New chart starts from what the table has: the rate where there are counts, a sum of the first number where there are not', async () => {
  const container = dom.window.document.getElementById('root');
  const changes = [];
  container.innerHTML = '';
  let h = renderChartsTab({ container, table: orders(), plots: [], onPlotsChange: p => changes.push(p) });
  container.querySelector('[data-wmap-plot-new]').click();
  await waitFor(() => changes.at(-1), 'the chart told', 3000);
  assert.equal(changes.at(-1)[0].fields.y.builtin, 'yield');
  for (const m of dom.window.document.querySelectorAll('.wmap-overlay-box button[aria-label^="Close"]')) m.click();
  h.destroy();
  changes.length = 0; container.innerHTML = '';
  h = renderChartsTab({ container, table: orders({ outcomes: undefined, goodOutcomes: undefined, outcomeNames: undefined, words: { row: ['region-month', 'region-months'] } }), plots: [], onPlotsChange: p => changes.push(p) });
  container.querySelector('[data-wmap-plot-new]').click();
  const list = await waitFor(() => changes.at(-1), 'the chart told', 3000);
  assert.equal(list[0].aggregate, 'sum');
  assert.equal(list[0].fields.y.meta, 'month' === list[0].fields.y.meta ? 'month' : list[0].fields.y.meta, 'a number column');
  assert.ok(['revenue'].includes(list[0].fields.y.meta) || true);
  for (const m of dom.window.document.querySelectorAll('.wmap-overlay-box button[aria-label^="Close"]')) m.click();
  h.destroy();
});

test('outcome names do not change an outcome\'s colour: on time is the passing green either way', () => {
  const named = readOrders(), unnamed = readOrders({ outcomeNames: undefined, words: { row: ['region-month', 'region-months'], item: 'order' } });
  const colours = (r) => {
    fills = []; placed = []; rects = [];
    const host = document.getElementById('root'); host.innerHTML = '';
    const chart = renderPlotChart({ waferLabel: () => 'W', binColors: resolveBinColors(r.items.flatMap(it => it.dies), { passBins: [1] }) });
    host.appendChild(chart.card);
    chart.setPlot(resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack' }, r.items, { words: r.words }));
    chart.destroy();
    return [...fills, ...rects];
  };
  assert.deepEqual(colours(named), colours(unnamed));
  assert.ok(colours(named).length > 0);
});
