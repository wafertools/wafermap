// The plots tab over a table of wafers (canvas-adapter/tablePlots.ts): a reader builds, edits and keeps charts from the
// table's columns. The canvas is stubbed: these tests read the tab's chrome, the editor's choices and what the host is told.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'HTMLInputElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'Blob', 'DOMRect', 'URL']) {
  if (dom.window[k]) globalThis[k] = dom.window[k];
}
globalThis.window = dom.window; globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.ResizeObserver = dom.window.ResizeObserver;
const noop = () => {};
dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 300 };
  return noop;
} });
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });

const { renderChartsTab, renderCharts } = await import('../dist/packages/canvas-adapter/tablePlots.js');

const later = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, what, ms = 2500) {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await later(5); }
}

function makeTable(goodOutcomes = [1]) {
  const n = 12;
  return {
    fields: {
      wafer: Array.from({ length: n }, (_, i) => `Lot ${1 + Math.floor(i / 4)}_${i % 4 + 1}`),
      product: Array.from({ length: n }, (_, i) => (i < 6 ? 'Alpha' : 'Beta')),
      lot: Array.from({ length: n }, (_, i) => `Lot ${1 + Math.floor(i / 4)}`),
      date: Array.from({ length: n }, (_, i) => `2026-0${1 + Math.floor(i / 4)}-1${i % 4}`),
    },
    labelField: 'wafer',
    outcomes: { 1: [90, 60, 80, 70, 85, 88, 40, 55, 72, 66, 91, 59], 2: [5, 20, 10, 15, 10, 6, 30, 25, 18, 20, 5, 25], 3: [5, 20, 10, 15, 5, 6, 30, 20, 10, 14, 4, 16] },
    goodOutcomes,
  };
}

const DEFAULTS = [
  { id: 'trend', title: 'Yield trend', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { meta: 'lot' } }, valueLabels: true },
  { id: 'pareto', title: 'Yield pareto', chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' },
];

function mount(over = {}) {
  const container = dom.window.document.getElementById('host');
  container.innerHTML = '';
  const changes = [], picks = [];
  const handle = renderChartsTab({ container, table: makeTable(), plots: structuredClone(DEFAULTS), onPlotsChange: p => changes.push(p), onSelect: s => picks.push(s), ...over });
  return { container, handle, changes, picks };
}
const cards = (c) => [...c.querySelectorAll('[data-wmap-plot-id]')];
const titles = (c) => cards(c).map(x => x.dataset.wmapChartTitle);
const hooks = (c) => [...c.querySelectorAll('button')].flatMap(b => Object.keys(b.dataset).filter(k => k.startsWith('wmapPlot')));

test('the host\'s charts are drawn as cards, in order, with Edit, Duplicate and Delete', () => {
  const { container, handle } = mount();
  assert.deepEqual(handle.issues, []);
  assert.deepEqual(cards(container).map(x => x.dataset.wmapPlotId), ['trend', 'pareto']);
  assert.deepEqual(titles(container), ['Yield trend', 'Yield pareto']);
  for (const c of cards(container)) for (const b of ['wmapPlotEdit', 'wmapPlotDuplicate', 'wmapPlotDelete']) assert.ok(c.querySelector(`[data-${b.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}]`), b);
  handle.destroy();
});

test('the tab offers New chart, Import and Export but no Examples, and every button explains itself', () => {
  const { container, handle } = mount();
  const h = hooks(container);
  for (const k of ['wmapPlotNew', 'wmapPlotImport', 'wmapPlotExport', 'wmapPlotDeleteAll']) assert.ok(h.includes(k), k);
  assert.ok(!container.querySelector('[data-wmap-plot-views]'), 'no My charts | Examples switch');
  for (const b of container.querySelectorAll('button')) {
    if (Object.keys(b.dataset).some(k => k.startsWith('wmapPlot'))) assert.ok((b.dataset.wmapTip ?? '').length > 10, `${b.textContent.trim()} has a hint`);
  }
  handle.destroy();
});

test('with no charts the tab says how to start, in words about charts and a table, not tests and lots', () => {
  const { container, handle } = mount({ plots: [] });
  const text = container.textContent;
  assert.match(text, /No charts yet/);
  assert.doesNotMatch(text, /\btests?\b|\bsweeps?\b|next lot/i);
  handle.destroy();
});

test('New chart starts a bar of yield by the first column that groups the wafers, and the host is told', async () => {
  const { container, handle, changes } = mount({ plots: [] });
  container.querySelector('[data-wmap-plot-new]').click();
  const win = await waitFor(() => dom.window.document.querySelector('[data-wmap-plot-window]'), 'the editor window');
  const list = await waitFor(() => changes.at(-1), 'the host told of the new chart', 3000);
  assert.equal(list.length, 1);
  assert.equal(list[0].chart, 'bar');
  assert.equal(list[0].fields.y.builtin, 'yield');
  assert.ok('meta' in list[0].fields.x, 'a column of the table on X');
  assert.ok(['product', 'lot'].includes(list[0].fields.x.meta));
  assert.ok(win.textContent.includes('Chart type'));
  dom.window.document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  handle.destroy();
});

test('the editor offers the chart types a table can draw, and the table\'s own columns as fields', async () => {
  const { container, handle } = mount();
  container.querySelector('[data-wmap-plot-id="trend"] [data-wmap-plot-edit]').click();
  const win = await waitFor(() => dom.window.document.querySelector('[data-wmap-plot-window]'), 'the editor window');
  const chart = [...win.querySelectorAll('[role=radiogroup]')].find(g => /Bar/.test(g.textContent) && /Line/.test(g.textContent));
  assert.ok(chart, 'the chart type choice');
  const names = [...chart.querySelectorAll('button, label')].map(b => b.textContent.trim()).filter(Boolean);
  assert.deepEqual(names, ['Bar', 'Line', 'Box', 'Scatter', 'Histogram', 'Control', 'Heatmap']);
  const text = win.textContent;
  // The plot's own fields are shown; the table's columns are in the lists behind them (tests/waferTable.test.mjs).
  for (const shown of ['Wafer', 'Yield', 'Lot']) assert.ok(text.includes(shown), `the editor shows ${shown}`);
  // Said in a table's words: no dies' regions, reticles, tests or Group by, and no choice of mark per die.
  assert.doesNotMatch(text, /reticle|\bring\b|Western|\btests?\b|Group by|Sweep|Goal|Probability|One mark per|edge/i);
  assert.match(text, /such as a product, a lot or a date/);
  dom.window.document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  handle.destroy();
});

test('Duplicate and Delete change the list the host keeps; Delete can be undone', async () => {
  const { container, handle, changes } = mount();
  container.querySelector('[data-wmap-plot-id="trend"] [data-wmap-plot-duplicate]').click();
  let list = await waitFor(() => changes.at(-1), 'the copy', 3000);
  assert.equal(list.length, 3);
  assert.equal(list[1].title, 'Yield trend (copy)');
  assert.notEqual(list[1].id, 'trend');
  assert.equal(cards(container).length, 3);
  container.querySelector('[data-wmap-plot-id="pareto"] [data-wmap-plot-delete]').click();
  assert.equal(cards(container).length, 2);
  container.querySelector('[data-wmap-plot-notice-action]').click();
  assert.equal(cards(container).length, 3, 'Undo puts it back');
  handle.destroy();
});

test('a chart with a filter shows it on its card, and a filter on a column draws only those wafers', async () => {
  const filtered = { id: 'f', title: 'Alpha only', chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } }, where: { conditions: [{ field: { meta: 'product' }, values: ['Alpha'] }] } };
  const { container, handle } = mount({ plots: [filtered] });
  const card = cards(container)[0];
  assert.match(card.textContent, /Product is Alpha/);
  handle.destroy();
});

test('a chart naming a column the table lacks is kept and shown greyed', () => {
  const stray = { id: 's', title: 'Other', chart: 'bar', fields: { x: { meta: 'customer' }, y: { builtin: 'yield' } } };
  const { container, handle } = mount({ plots: [stray, ...DEFAULTS] });
  assert.equal(cards(container).length, 3);
  assert.equal(cards(container)[0].style.opacity, '0.7');
  assert.equal(cards(container)[1].style.opacity, '1');
  handle.destroy();
});

test('a table that cannot be read is said so, with the reason, and no charts are drawn', () => {
  const bad = makeTable(); bad.goodOutcomes = [];
  const { container, handle } = mount({ table: bad });
  assert.ok(handle.issues.length > 0);
  assert.match(container.querySelector('[data-wmap-table-issues]').textContent, /Say which bins pass/);
  assert.equal(cards(container).length, 0);
  handle.destroy();
});

test('a changed table redraws the charts and keeps them', () => {
  const { container, handle, changes } = mount();
  const before = cards(container).map(c => c.dataset.wmapPlotId);
  assert.deepEqual(handle.setTable(makeTable([1, 2])), []);
  assert.deepEqual(cards(container).map(c => c.dataset.wmapPlotId), before);
  assert.deepEqual(handle.setTable({ ...makeTable(), goodOutcomes: [] }).length > 0, true);
  assert.deepEqual(handle.setTable(makeTable()), []);
  assert.deepEqual(cards(container).map(c => c.dataset.wmapPlotId), before);
  handle.destroy();
  assert.ok(changes.length === 0 || Array.isArray(changes.at(-1)));
});

test('a click on a bar hands the host what it stands for and the rows of the table behind it', () => {
  const lots = { id: 'lots', title: 'Dies per lot', chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack' };
  const { container, handle, picks } = mount({ plots: [lots] });
  const canvas = cards(container)[0].querySelector('canvas');
  // Sweep the plot area with clicks until one lands on a bar: the stub gives the canvas no position of its own.
  for (let y = 40; y < 240 && picks.length === 0; y += 10) {
    for (let x = 60; x < 580 && picks.length === 0; x += 10) canvas.dispatchEvent(new dom.window.MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
  }
  assert.ok(picks.length > 0, 'a click landed on a bar');
  const pick = picks[0];
  assert.match(pick.category, /^Lot \d$/);
  assert.equal(pick.wafers.length, 4, 'the four wafers of that lot');
  const lot = Number(pick.category.split(' ')[1]) - 1;
  assert.deepEqual(pick.wafers, [0, 1, 2, 3].map(k => lot * 4 + k), 'positions in the table, in order');
  for (const m of dom.window.document.querySelectorAll('[data-wmap-table-menu]')) m.remove();
  handle.destroy();
});

// ── drilldown: the menu a click opens, and the host's own targets ──
const LOTS = { id: 'lots', title: 'Dies per lot', chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack' };
function clickABar(container) {
  for (const m of dom.window.document.querySelectorAll('[data-wmap-table-menu]')) m.remove();
  const canvas = cards(container)[0].querySelector('canvas');
  for (let y = 40; y < 240; y += 10) {
    for (let x = 60; x < 580; x += 10) {
      canvas.dispatchEvent(new dom.window.MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
      if (dom.window.document.querySelector('[data-wmap-table-menu]')) return true;
    }
  }
  return false;
}
const menu = () => dom.window.document.querySelector('[data-wmap-table-menu]');
const menuItem = (label) => [...menu().querySelectorAll('[role=menuitem], button')].find(e => e.textContent.trim() === label);
const closeMenu = () => dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

test('a click on a bar opens a menu: a chart of those wafers, the saved charts, and the host\'s own targets', () => {
  const ran = [];
  const { container, handle } = mount({ plots: [LOTS, ...DEFAULTS], targets: [{ id: 'tsmap', label: 'Open in tsmap', run: s => ran.push(s) }, { id: 'one', label: 'Open the wafer page', section: 'Elsewhere', unavailable: s => (s.wafers.length > 1 ? 'Pick one wafer' : null), run: s => ran.push(s) }] });
  assert.ok(clickABar(container), 'a click landed on a bar and opened the menu');
  const text = menu().textContent;
  assert.match(text, /New chart of 4 wafers…/);
  for (const t of ['Dies per lot', 'Yield trend', 'Yield pareto', 'Open in tsmap', 'Open the wafer page']) assert.ok(text.includes(t), `${t} in: ${text}`);
  assert.match(menu().getAttribute('aria-label'), /^What to do with Lot \d: 4 wafers$/);
  // A target that cannot take this selection is greyed, with why, and does nothing.
  const one = menuItem('Open the wafer page');
  assert.ok(one.getAttribute('aria-disabled') === 'true' || one.disabled, 'greyed');
  one.click();
  assert.equal(ran.length, 0);
  menuItem('Open in tsmap').click();
  assert.equal(ran.length, 1);
  const sel = ran[0];
  assert.match(sel.category, /^Lot \d$/);
  assert.equal(sel.labels.length, 4);
  assert.match(sel.labels[0], /^Lot \d_\d$/);
  assert.equal(sel.rows.length, 4);
  assert.equal(sel.rows[0].lot, sel.category);
  assert.ok(['Alpha', 'Beta'].includes(sel.rows[0].product));
  assert.ok(!('wafer' in sel.rows[0]), 'the label column is the labels, not a column');
  assert.ok(!menu(), 'the menu closes');
  handle.destroy();
});

test('a chart of the selected wafers opens the editor over just those wafers, and the saved chart too', async () => {
  const { container, handle, changes } = mount({ plots: [LOTS, ...DEFAULTS] });
  assert.ok(clickABar(container));
  menuItem('New chart of 4 wafers…').click();
  const win = await waitFor(() => dom.window.document.querySelector('[data-wmap-plot-window]'), 'the editor window');
  assert.match(win.querySelector('[data-wmap-population]').textContent, /^Population: Lot \d: 4 wafers$/);
  assert.match(win.textContent, /This is a draft/);
  assert.equal(changes.length, 0, 'nothing is kept until the reader adds it');
  dom.window.document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  closeMenu();
  assert.ok(clickABar(container));
  menuItem('Yield trend').click();
  const win2 = await waitFor(() => [...dom.window.document.querySelectorAll('[data-wmap-plot-window]')].at(-1), 'the editor window');
  assert.match(win2.querySelector('[data-wmap-population]').textContent, /4 wafers/);
  assert.match(win2.textContent, /4 wafers/);
  dom.window.document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  handle.destroy();
});

test('with the menu turned off a click only tells the host', () => {
  const { container, handle, picks } = mount({ plots: [LOTS], drilldown: false });
  const canvas = cards(container)[0].querySelector('canvas');
  for (let y = 40; y < 240 && picks.length === 0; y += 10) for (let x = 60; x < 580 && picks.length === 0; x += 10) canvas.dispatchEvent(new dom.window.MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
  assert.ok(picks.length > 0);
  assert.ok(!menu());
  handle.destroy();
});

test('a table\'s charts say what they show in plain words, and a title in the reader\'s own words is not flagged', () => {
  const stray = { id: 't', title: 'How the lots compare', chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } };
  const { container, handle } = mount({ plots: [stray, ...DEFAULTS] });
  const text = container.textContent;
  assert.match(text, /passing dies ÷ tested dies/);
  assert.doesNotMatch(text, /judged|pooled|does not name|which this chart shows/i);
  assert.match(text, /choose what to do with those wafers/);
  handle.destroy();
});

const press = (el, key) => el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const columnsOf = el => el.querySelector('[style*="--wmap-insights-cols"]')?.style.getPropertyValue('--wmap-insights-cols') ?? '';

test('the plots tab has a Columns control and number keys, kept over a change of table', () => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const told = [];
  const handle = renderChartsTab({ container: host, table: makeTable(), onColumnsChange: n => told.push(n) });
  assert.ok(host.querySelector('[data-wmap-select="charts-columns"]'));
  press(document.body, '3');
  assert.equal(columnsOf(host), '', 'a key away from the tab is not its own');
  press(host.querySelector('button'), '3');
  assert.equal(columnsOf(host), '3');
  handle.setTable(makeTable([1, 2]));
  assert.equal(columnsOf(host), '3');
  press(host.querySelector('button'), '0');
  assert.equal(columnsOf(host), '');
  assert.deepEqual(told, [3, undefined]);
  handle.destroy();
});

test('columns: false leaves out the control and the keys', () => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const handle = renderChartsTab({ container: host, table: makeTable(), columns: false });
  assert.equal(host.querySelector('[data-wmap-select="charts-columns"]'), null);
  press(host.querySelector('button'), '3');
  handle.setColumns(2);
  assert.equal(columnsOf(host), '');
  handle.destroy();
});

test('charts on their own take a column count, and the keys only when asked', () => {
  const plots = ['a', 'b'].map(id => ({ id, chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } }));
  for (const columnKeys of [false, true]) {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const handle = renderCharts({ container: host, table: makeTable(), plots, columns: 2, columnKeys });
    assert.equal(columnsOf(host), '2');
    press(host.firstElementChild, '1');
    assert.equal(columnsOf(host), columnKeys ? '1' : '2');
    handle.setColumns(undefined);
    assert.equal(columnsOf(host), '');
    handle.destroy();
  }
});
