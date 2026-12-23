// What is drawn is kept while nothing it shows has changed: a hidden chart or map is not drawn, one shown again at the same size
// keeps its picture, and Insights keeps its charts. Every change must still show.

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
const observers = [];
class FakeResizeObserver { constructor(cb) { this.cb = cb; this.els = []; observers.push(this); } observe(el) { this.els.push(el); } unobserve() {} disconnect() { this.els = []; } }
dom.window.ResizeObserver = FakeResizeObserver; globalThis.ResizeObserver = FakeResizeObserver;
const notify = el => { for (const o of observers) if (o.els.includes(el)) o.cb([{ target: el }], o); };
dom.window.devicePixelRatio = 1;
const noop = () => {};
let clears = 0, marks = 0;
dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return t => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  // One pixel is the mark that shows a kept picture again (`showPictureAgain`), not a drawing.
  if (p === 'clearRect' || p === 'fillRect') return (x, y, w, h) => { if (w === 1 && h === 1) marks++; else clears++; };
  return noop;
}, set: () => true });

const { buildWaferMap } = await import('../dist/index.js');
const { renderWaferGallery, renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');
const { analyzeWaferMap } = await import('../dist/packages/stats/index.js');
const { observeDrawing, noteDrawn } = await import('../dist/packages/canvas-adapter/observeResize.js');

const frame = () => new Promise(r => dom.window.requestAnimationFrame(() => setTimeout(r)));
const waitFor = async (cond, what) => { for (let i = 0; i < 400 && !cond(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(cond(), what); };
const results = failEvery => Array.from({ length: 100 }, (_, k) => ({ x: k % 10, y: Math.floor(k / 10), hbin: k % failEvery === 0 ? 2 : 1, testValues: { 1: 5 + (k % 10) / 10 } }));
const wafer = (label, failEvery = 7, passBins = [1]) => ({
  ...buildWaferMap({ results: results(failEvery), waferConfig: { diameter: 40 }, dieConfig: { width: 2, height: 2 }, passBins, testDefs: [{ testNumber: 1, name: 'Vth', unit: 'V', limitLow: 0, limitHigh: 10 }] }), label,
});
const freshRoot = () => { const root = document.getElementById('root'); root.innerHTML = ''; return root; };

test('a chart is drawn for a size it has not been drawn at, and never while it is hidden', async () => {
  const card = document.createElement('div'), canvas = document.createElement('canvas');
  card.appendChild(canvas); document.body.appendChild(card);
  let size = { width: 300, height: 200 };
  card.getBoundingClientRect = () => size;
  canvas.getClientRects = () => (size.width ? [size] : []);
  let draws = 0;
  const draw = () => { draws++; noteDrawn(canvas, card); };
  const watch = observeDrawing(card, draw);
  const resized = async to => { size = to; notify(card); await frame(); return draws; };
  draw();
  assert.equal(await resized(size), 1, 'the first notification, at the size it was just drawn at');
  assert.equal(await resized({ width: 400, height: 200 }), 2, 'a new size');
  assert.equal(await resized({ width: 0, height: 0 }), 2, 'hidden');
  marks = 0;
  assert.equal(await resized({ width: 400, height: 200 }), 2, 'shown again as it was');
  assert.equal(marks, 1, 'its kept picture is shown again');
  await resized({ width: 0, height: 0 });
  draw();
  assert.equal(await resized({ width: 400, height: 200 }), 4, 'drawn while hidden, so drawn again when shown');
  await resized({ width: 0, height: 0 });
  assert.equal(await resized({ width: 250, height: 200 }), 5, 'shown again at another size');
  watch.disconnect(); card.remove();
});

const views = root => ({
  insights: root.querySelector('[data-wmap-view="insights"]'),
  maps: root.querySelector('[data-wmap-view]:not([data-wmap-view="insights"])'),
});
const chartCard = root => root.querySelector('[data-wmap-chart-card]');

/** Open Insights, close it, run `change`, open it again: whether the same chart is still there. */
async function keptAfter(change, single = false) {
  const root = freshRoot();
  const ctrl = single
    ? renderWaferMap(root, wafer('W01'), { insights: { enabled: true } })
    : renderWaferGallery(root, [wafer('W01'), wafer('W02')], { insights: { enabled: true } });
  await waitFor(() => views(root).insights, 'the Insights button');
  views(root).insights.click();
  await waitFor(() => chartCard(root), 'the charts');
  const first = chartCard(root);
  views(root).maps.click();
  await frame();
  await change(ctrl);
  await frame(); await frame();
  views(root).insights.click();
  await waitFor(() => chartCard(root), 'the charts again');
  await frame();
  const kept = chartCard(root) === first;
  ctrl.destroy();
  return kept;
}

test('switching between Maps and Insights shows the kept pictures again, however quickly', async () => {
  const root = freshRoot();
  const ctrl = renderWaferGallery(root, [wafer('W01'), wafer('W02')], { insights: { enabled: true } });
  await waitFor(() => views(root).insights, 'the Insights button');
  views(root).insights.click();
  await waitFor(() => chartCard(root)?.querySelector('canvas') ?? root.querySelector('[data-wmap-chart-card] canvas'), 'the charts');
  await frame();
  const maps = root.querySelectorAll('.wmap-gallery-card canvas').length, charts = root.querySelectorAll('[data-wmap-chart-card] canvas').length;
  assert.ok(maps === 2 && charts > 0);
  marks = 0;
  views(root).maps.click();
  await frame(); await frame();
  assert.ok(marks >= maps, `every map: ${marks}`);
  marks = 0;
  views(root).insights.click(); views(root).maps.click(); views(root).insights.click();
  await frame(); await frame();
  assert.ok(marks >= maps + charts, `every map and chart: ${marks}`);
  ctrl.destroy();
});

for (const single of [false, true]) {
  const where = single ? 'a single map' : 'a gallery';
  test(`${where}: Insights keeps its charts when it is opened again and nothing changed`, async () => {
    assert.equal(await keptAfter(() => {}, single), true);
    assert.equal(await keptAfter(c => c.setOptions({ showRingBoundaries: true }), single), true, 'a setting of the maps alone');
  });
  test(`${where}: a change made while Insights is closed shows when it is opened`, async () => {
    const changes = {
      'other data': c => (single ? c.setResult(wafer('W01', 3)) : c.setItems([wafer('W01', 3), wafer('W02', 3)])),
      'the bin palette': c => c.setOptions({ binColorScheme: 'accessible' }),
      'the charts\' axis setting': c => c.setOptions({ chartAxisIncludesLimits: true }),
      'the theme': () => { document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; },
      'the text size': () => { document.documentElement.style.setProperty('--wmap-font-size', `${13 + Math.random()}px`); },
    };
    for (const [what, change] of Object.entries(changes)) assert.equal(await keptAfter(change, single), false, what);
  });
}

test('the Summary panel of one wafer states the ring yields of the dies it is given', async () => {
  const root = freshRoot();
  const ringRows = () => root.querySelector('[data-wmap-glance-section="wafer"]')?.textContent ?? '';
  const first = wafer('W01'), next = wafer('W01', 2);
  const ctrl = renderWaferMap(root, first, { statsSummary: analyzeWaferMap(first), summaryPanel: { defaultOpen: true } });
  await waitFor(() => ringRows().includes('%'), 'the ring rows');
  const before = ringRows();
  ctrl.setOptions({ binColorScheme: 'accessible' });
  await frame();
  assert.equal(ringRows(), before, 'a palette change leaves the figures');
  ctrl.setResult(next);
  ctrl.setStatsSummary?.(analyzeWaferMap(next));
  await waitFor(() => ringRows().includes('%') && ringRows() !== before, 'the figures of the new dies');
  ctrl.destroy();
});

test('a map is drawn when its size changes, not when it is hidden and shown again', async () => {
  const root = freshRoot();
  const ctrl = renderWaferMap(root, wafer('W01'));
  const canvas = root.querySelector('canvas');
  let w = 400;
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => w });
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => w });
  const target = observers.flatMap(o => o.els).filter(e => e === canvas || (e.contains?.(canvas) && root.contains(e)));
  assert.ok(target.length > 0, 'the map watches its size');
  const drawsAt = async to => { w = to; clears = 0; for (const t of new Set(target)) notify(t); await frame(); await frame(); return clears > 0; };
  assert.equal(await drawsAt(500), true, 'a new size');
  assert.equal(await drawsAt(0), false, 'hidden');
  marks = 0;
  assert.equal(await drawsAt(500), false, 'shown again');
  assert.equal(marks, 1, 'its kept picture is shown again, which WebKitGTK does only when something is drawn on it');
  assert.equal(await drawsAt(300), true, 'another size');
  ctrl.destroy();
});
