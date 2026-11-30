// One chart, or several, over a table with none of the plots tab around them (renderCharts): what is drawn, what is
// left out, what a click tells the page, and a redraw. The canvas is stubbed: these tests read the chrome.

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

const { renderCharts } = await import('../dist/packages/canvas-adapter/tablePlots.js');

const later = (ms) => new Promise(r => setTimeout(r, ms));
const root = () => { const c = dom.window.document.getElementById('host'); c.innerHTML = ''; return c; };

function makeTable(over = {}) {
  const n = 12;
  return {
    fields: {
      wafer: Array.from({ length: n }, (_, i) => `Lot ${1 + Math.floor(i / 4)}_${i % 4 + 1}`),
      product: Array.from({ length: n }, (_, i) => (i < 6 ? 'Alpha' : 'Beta')),
      lot: Array.from({ length: n }, (_, i) => `Lot ${1 + Math.floor(i / 4)}`),
    },
    labelField: 'wafer',
    outcomes: { 1: [90, 60, 80, 70, 85, 88, 40, 55, 72, 66, 91, 59], 2: [10, 40, 20, 30, 15, 12, 60, 45, 28, 34, 9, 41] },
    goodOutcomes: [1],
    ...over,
  };
}
const YIELD = { id: 'y', title: 'Yield by lot', chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } };
const MIX = { id: 'm', title: 'Where the dies went', chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' };
const cards = (c) => [...c.querySelectorAll('[data-wmap-chart-card]')];
const hidden = (el) => !el || el.style.display === 'none';
const menu = () => dom.window.document.querySelector('[data-wmap-table-menu]');
const dropMenus = () => { for (const m of dom.window.document.querySelectorAll('[data-wmap-table-menu]')) m.remove(); };

function clickABar(container) {
  dropMenus();
  const canvas = container.querySelector('canvas');
  const picks = [];
  return { canvas, picks, run(until) {
    for (let y = 40; y < 240; y += 10) for (let x = 60; x < 580; x += 10) {
      canvas.dispatchEvent(new dom.window.MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
      if (until()) return true;
    }
    return false;
  } };
}

test('one chart is one chart: its title, and none of the tab around it', () => {
  const container = root();
  const h = renderCharts({ container, table: makeTable(), plots: [YIELD] });
  assert.deepEqual(h.issues, []);
  assert.equal(cards(container).length, 1);
  assert.equal(container.querySelector('[data-wmap-chart-grid]'), null, 'one chart, no grid');
  assert.equal(cards(container)[0].dataset.wmapChartTitle, 'Yield by lot');
  const text = container.textContent;
  assert.match(text, /Yield by lot/);
  for (const word of ['New chart', 'Import charts', 'Export charts', 'Delete all', 'Edit', 'Duplicate', 'Delete']) assert.ok(!text.includes(word), `no "${word}"`);
  assert.equal(container.querySelectorAll('[data-wmap-plot-new], [data-wmap-plot-edit], [data-wmap-plot-delete]').length, 0);
  h.destroy();
});

test('by default the menu, the expand button, the statement and the frame are left out', () => {
  const container = root();
  renderCharts({ container, table: makeTable(), plots: [YIELD] });
  const card = cards(container)[0];
  assert.ok(hidden(card.querySelector('[data-wmap-card-menu]')), 'no ⋯ menu');
  assert.ok(hidden(card.querySelector('[data-wmap-card-expand]')), 'no expand button');
  assert.equal(card.style.borderStyle, 'none', 'no frame');
  assert.doesNotMatch(container.textContent, /12 wafers|dies passed|passing dies/, 'no statement under the title');
  assert.ok(hidden(card.querySelector('[data-wmap-controls]')), 'no row for buttons');
});

test('each part can be turned on, and the title and legend off', () => {
  const container = root();
  renderCharts({ container, table: makeTable(), plots: [MIX], chrome: { menu: true, expand: true, footnote: true, frame: true } });
  const card = cards(container)[0];
  assert.ok(!hidden(card.querySelector('[data-wmap-card-menu]')), '⋯ menu on');
  assert.ok(!hidden(card.querySelector('[data-wmap-card-expand]')), 'expand on');
  assert.notEqual(card.style.borderStyle, 'none');
  assert.match(container.textContent, /12 wafers/, 'the statement is back');
  assert.ok(container.querySelector('[data-wmap-plot-legend]'), 'the legend');
  const bare = root();
  renderCharts({ container: bare, table: makeTable(), plots: [MIX], chrome: { title: false, legend: false } });
  const b = cards(bare)[0];
  assert.ok(hidden(b.querySelector('[data-wmap-card-menu]')));
  assert.equal(bare.querySelector('[data-wmap-plot-legend]'), null, 'no legend');
  const heading = [...b.querySelectorAll('div')].find(d => d.textContent === 'Where the dies went' && d.style.fontWeight === '600');
  assert.ok(hidden(heading), 'the title is hidden');
});

test('several charts are several charts in a grid', () => {
  const container = root();
  renderCharts({ container, table: makeTable(), plots: [YIELD, MIX] });
  assert.equal(cards(container).length, 2);
  assert.ok(container.querySelector('[data-wmap-chart-grid]'));
  assert.deepEqual(cards(container).map(c => c.dataset.wmapChartTitle), ['Yield by lot', 'Where the dies went']);
});

test('a click tells the page what the mark stands for; with targets, it opens a menu of them and nothing else', () => {
  const container = root();
  const picks = [], ran = [];
  renderCharts({ container, table: makeTable(), plots: [MIX], onSelect: s => picks.push(s), targets: [{ id: 'go', label: 'Open the lot page', run: s => ran.push(s) }, { id: 'one', label: 'Open the wafer', unavailable: s => (s.wafers.length > 1 ? 'Pick one wafer' : null), run: () => ran.push('no') }] });
  const { run } = clickABar(container);
  assert.ok(run(() => !!menu()), 'a click landed on a bar and opened the menu');
  assert.match(picks[0].category, /^Lot \d$/);
  assert.equal(picks[0].labels.length, 4);
  assert.equal(picks[0].rows[0].lot, picks[0].category);
  const text = menu().textContent;
  assert.match(text, /Open the lot page/);
  assert.doesNotMatch(text, /Charts for these|New chart of/, 'no editor, no list of charts');
  assert.match(menu().getAttribute('aria-label'), /^What to do with Lot \d: 4 wafers$/);
  const items = [...menu().querySelectorAll('[role=menuitem], button')];
  items.find(e => e.textContent.trim() === 'Open the wafer').click();
  assert.equal(ran.length, 0, 'a target that cannot take it does nothing');
  items.find(e => e.textContent.trim() === 'Open the lot page').click();
  assert.equal(ran.length, 1);
  assert.equal(ran[0].wafers.length, 4);
  dropMenus();
});

test('with no targets a click only tells the page', () => {
  const container = root();
  const picks = [];
  renderCharts({ container, table: makeTable(), plots: [MIX], onSelect: s => picks.push(s) });
  const { run } = clickABar(container);
  run(() => picks.length > 0);
  assert.ok(picks.length > 0);
  assert.equal(menu(), null, 'no menu');
});

test('with no handlers there is nothing to click and no hint to click', () => {
  const container = root();
  renderCharts({ container, table: makeTable(), plots: [MIX], chrome: { footnote: true } });
  assert.doesNotMatch(container.textContent, /click or right-click/);
});

test('a changed table and other charts redraw the charts', () => {
  const container = root();
  const h = renderCharts({ container, table: makeTable(), plots: [YIELD] });
  assert.deepEqual(h.setTable(makeTable({ goodOutcomes: [1, 2] })), []);
  assert.equal(cards(container).length, 1);
  h.setPlots([YIELD, MIX]);
  assert.equal(cards(container).length, 2);
  assert.ok(h.setTable(makeTable({ goodOutcomes: [] })).length > 0);
  assert.match(container.querySelector('[data-wmap-table-issues]').textContent, /Say which bins pass/);
  assert.equal(cards(container).length, 0);
  assert.deepEqual(h.setTable(makeTable()), []);
  assert.equal(cards(container).length, 2);
  h.destroy();
  assert.equal(container.children.length, 0);
});

test('the table\'s words are used: orders, not wafers', () => {
  const container = root();
  const t = makeTable({ words: { row: ['region-month', 'region-months'], item: 'order', rate: 'On-time rate' }, outcomeNames: { 1: 'On time', 2: 'Late' } });
  renderCharts({ container, table: t, plots: [{ ...MIX, title: undefined }, { ...YIELD, title: undefined }], chrome: { footnote: true } });
  const text = container.textContent;
  assert.match(text, /Orders by lot/);
  assert.match(text, /On time/);
  assert.match(text, /On-time rate/);
  assert.doesNotMatch(text, /\bwafers?\b|\bdies?\b|\bBin\b|\byield\b/i);
});

test('the height can be set, and a chart sits on the page\'s own background', () => {
  const container = root();
  renderCharts({ container, table: makeTable(), plots: [YIELD], height: '240px' });
  const card = cards(container)[0];
  assert.equal(card.style.height, '240px');
  assert.equal(card.style.background, 'transparent');
});

test('a colour that repeats X keeps its chips, so each value can be shown or hidden; a wafer is a category like any other', () => {
  const byLot = root();
  renderCharts({ container: byLot, table: makeTable(), plots: [{ id: 'l', chart: 'bar', fields: { x: { meta: 'lot' }, color: { meta: 'lot' } }, aggregate: 'count' }] });
  const chips = byLot.querySelector('[data-wmap-plot-legend]');
  assert.ok(chips, 'Lot on X and as the colour: chips');
  assert.match(chips.textContent, /Lot 1.*Lot 2.*Lot 3/);
  const byWafer = root();
  renderCharts({ container: byWafer, table: makeTable(), plots: [{ id: 'w', chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'wafer' } }, aggregate: 'count' }] });
  const waferChips = byWafer.querySelector('[data-wmap-plot-legend]');
  assert.ok(waferChips, 'Wafer on X and as the colour: chips, as for any other field');
  assert.equal(waferChips.children.length, 12, 'one per wafer');
});
