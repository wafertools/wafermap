// The Insights tab's Columns control and keys 0 to 5: one preference for every chart grid in the tab, carried as CSS variables.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'Blob', 'DOMRect', 'URL']) {
  if (dom.window[k]) globalThis[k] = dom.window[k];
}
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
const mm = () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
dom.window.matchMedia = mm; globalThis.matchMedia = mm;
class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
dom.window.ResizeObserver = FakeResizeObserver; globalThis.ResizeObserver = FakeResizeObserver;
dom.window.devicePixelRatio = 1;
const noop = () => {};
dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  return noop;
}, set: () => true });

const { buildWaferMap } = await import('../dist/index.js');
const { renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');

const wafer = label => ({
  ...buildWaferMap({
    results: Array.from({ length: 60 }, (_, k) => ({ x: k % 10, y: Math.floor(k / 10), hbin: k % 7 === 0 ? 2 : 1, testValues: { 1: 5 + (k % 10) / 10 } })),
    waferConfig: { diameter: 30 }, dieConfig: { width: 2, height: 2 }, passBins: [1],
    testDefs: [{ testNumber: 1, name: 'Vth', unit: 'V', limitLow: 0, limitHigh: 10 }],
  }), label,
});
const waitFor = async (cond, what) => { for (let i = 0; i < 300 && !cond(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(cond(), what); };
const press = (el, key, init = {}) => el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

async function openInsights() {
  const root = document.getElementById('root');
  root.innerHTML = '';
  const ctrl = renderWaferGallery(root, [wafer('W01'), wafer('W02')], { insights: { enabled: true, defaultOpen: true } });
  await waitFor(() => root.querySelector('[data-wmap-chart-grid]'), 'the Overview grid');
  const tab = root.querySelector('[data-wmap-chart-grid]').closest('div[style*="--wmap-insights"], div[style*="flex"]');
  return { root, ctrl, grid: root.querySelector('[data-wmap-chart-grid]') };
}
const cols = grid => {
  let el = grid;
  while (el) { const v = el.style?.getPropertyValue('--wmap-insights-cols'); if (v) return v; el = el.parentElement; }
  return '';
};

test('the number keys set every chart grid\'s columns in the Insights tab, and 0 returns to auto', async () => {
  const { root, ctrl, grid } = await openInsights();
  assert.equal(cols(grid), '');
  assert.match(grid.style.gridTemplateColumns, /var\(--wmap-insights-cols, auto-fit\)/);
  press(document.body, '3');
  assert.equal(cols(grid), '3');
  press(document.body, '5');
  assert.equal(cols(grid), '5');
  press(document.body, '0');
  assert.equal(cols(grid), '');
  ctrl.destroy();
});

test('the chosen columns are a most: each tab uses the smaller of it and the cards in its fullest grid', async () => {
  // jsdom has no layout, so a rendered element is taken to be on screen.
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetParent', { get() { return this.parentNode; }, configurable: true });
  try {
    const { ctrl, root } = await openInsights();
    const fullest = () => Math.max(0, ...Array.from(root.querySelectorAll('[data-wmap-chart-grid]')).map(g => g.children.length));
    const current = () => cols(root.querySelector('[data-wmap-chart-grid]'));
    // The Overview is sections, each a small grid of its own; every tab uses the smaller of five and its fullest grid.
    const overview = fullest();
    assert.ok(overview >= 2, `the Overview has a grid of ${overview} cards`);
    press(document.body, '5');
    await waitFor(() => current() === String(Math.min(5, overview)), `the Overview uses ${Math.min(5, overview)} columns`);
    root.querySelector('[data-wmap-insights-tab="correlation"]').click();
    await waitFor(() => root.querySelector('[data-wmap-chart-card][data-wmap-chart-title*="correlation matrix"]'), 'the Correlation tab');
    const correlation = fullest();
    assert.ok(correlation >= 1 && correlation < 5, `the Correlation tab has a fullest grid of ${correlation} cards`);
    await waitFor(() => current() === String(correlation), `the Correlation tab uses ${correlation} columns, not five`);
    root.querySelector('[data-wmap-insights-tab="overview"]').click();
    await waitFor(() => fullest() === overview && current() === String(Math.min(5, overview)), 'back on the Overview its columns return');
    press(document.body, '0');
    assert.equal(current(), '', 'Auto is unaffected');
    ctrl.destroy();
  } finally {
    delete dom.window.HTMLElement.prototype.offsetParent;
  }
});

test('the Insights column keys leave modified keys, other digits and text boxes alone', async () => {
  const { root, ctrl, grid } = await openInsights();
  press(document.body, '2', { ctrlKey: true });
  press(document.body, '2', { shiftKey: true });
  press(document.body, '7');
  const input = document.createElement('input');
  root.appendChild(input);
  press(input, '2');
  assert.equal(cols(grid), '');
  ctrl.destroy();
  press(document.body, '4');   // a destroyed tab no longer answers
  assert.equal(cols(grid), '');
});

// ── A plot of panels ──────────────────────────────────────────────────────────
// Over a plot of panels the number keys set that plot's columns, and the Insights tab's keys stand down.

const { resolvePlot } = await import('../dist/packages/stats/plotData.js');
const { renderPlotChart } = await import('../dist/packages/canvas-adapter/charts/plotChart.js');

test('over a chart of panels, the number keys set its columns, and not the tab\'s', async () => {
  const DEFS = [{ testNumber: 1050, name: 'Vth', unit: 'V' }];
  const w = (label, split) => {
    const r = buildWaferMap({
      results: Array.from({ length: 36 }, (_, k) => ({ x: k % 6, y: Math.floor(k / 6), hbin: 1, testValues: { 1050: 0.4 + k / 100 } })),
      waferConfig: { diameter: 10, metadata: { split } }, dieConfig: { width: 1, height: 1 }, passBins: [1], testDefs: DEFS,
    });
    return { label, dies: r.dies, metadata: r.metadata, passBins: [1], ringCount: r.ringCount, wafer: r.wafer };
  };
  const resolved = resolvePlot({ id: 'p', chart: 'histogram', fields: { y: { test: 1050 }, color: { none: true }, facet: { meta: 'split' } } },
    [w('W1', 'TT'), w('W2', 'FF'), w('W3', 'SS')], { testDefs: DEFS });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const plot = renderPlotChart({ ownerDocument: document });
  host.appendChild(plot.card);
  plot.setPlot(resolved);
  const grid = host.querySelector('[data-wmap-plot-panels]');
  assert.match(grid.style.gridTemplateColumns, /auto-fill/);
  assert.ok(host.querySelector('[data-wmap-select="panel-columns"]'), 'the Columns control is shown');
  assert.equal(grid.parentElement.style.overflowY, 'auto', 'the card body scrolls, for panels taller than the window it is expanded into');

  press(document.body, '3');   // the pointer is not over the plot
  assert.match(grid.style.gridTemplateColumns, /auto-fill/);

  plot.card.dispatchEvent(new dom.window.Event('pointerenter'));
  assert.ok(document.querySelector('[data-wmap-panels-hover]'), 'the chart marks that the pointer is over it');
  press(document.body, '2');
  assert.equal(grid.style.gridTemplateColumns, 'repeat(2, minmax(0, 1fr))');
  press(document.body, '0');
  assert.match(grid.style.gridTemplateColumns, /auto-fill/);

  plot.card.dispatchEvent(new dom.window.Event('pointerleave'));
  press(document.body, '4');
  assert.match(grid.style.gridTemplateColumns, /auto-fill/);
  plot.destroy();
  plot.card.dispatchEvent(new dom.window.Event('pointerenter'));
  press(document.body, '4');
  assert.match(grid.style.gridTemplateColumns, /auto-fill/, 'a destroyed chart no longer answers');
  host.remove();
});

test('the Insights tab\'s keys stand down while the pointer is over a chart of panels', async () => {
  const { ctrl, grid } = await openInsights();
  const marker = document.createElement('div');
  marker.dataset.wmapPanelsHover = '1';
  document.body.appendChild(marker);
  // Two: the Overview's sections are grids of two cards here, and a tab uses no more columns than its fullest grid.
  press(document.body, '2');
  assert.equal(cols(grid), '');
  marker.remove();
  press(document.body, '2');
  assert.equal(cols(grid), '2');
  ctrl.destroy();
});
