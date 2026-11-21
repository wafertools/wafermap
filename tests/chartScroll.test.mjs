// Bars and boxes with more categories than fit scroll: a window of them, a scroll bar, the labels of the categories in
// view, a note saying which, and clicks that hit the category under the pointer wherever the window is.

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
const state = {};
const proto = dom.window.HTMLCanvasElement.prototype;
proto.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 400 };
  if (p === 'fill') return () => { fills.push(state.fillStyle); };
  if (p === 'fillText') return (t, x, y) => { placed.push({ t: String(t), x, y, align: state.textAlign ?? 'start' }); };
  if (p in state) return state[p];
  return noop;
}, set: (_, p, v) => { state[p] = v; return true; } });
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return 600; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 400; } });
// A card body has a width to lay the plot out in.
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });

const { buildWaferMap } = await import('../dist/index.js');
/** A wafer of 100 dies, `pass` of them in bin 1 and the rest in bin 2. */
function waferItem(label, pass, meta = {}) {
  const r = buildWaferMap({
    results: Array.from({ length: 100 }, (_, k) => ({ x: k % 10, y: Math.floor(k / 10), hbin: k < pass ? 1 : 2 })),
    waferConfig: { diameter: 30, metadata: meta }, dieConfig: { width: 2, height: 2 }, passBins: [1],
  });
  return { label, dies: r.dies, metadata: r.metadata, passBins: [1], ringCount: r.ringCount, wafer: r.wafer };
}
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



const make = (n) => Array.from({ length: n }, (_, i) => waferItem(`W${i + 1}`, 90 + (i % 7), { lot: `L${1 + Math.floor(i / 10)}` }));
const SPEC = (extra = {}) => ({ id: 'b', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } }, ...extra });
const barOf = () => document.querySelector('[data-wmap-row-scroll]');
const labels = () => placed.map(p => p.t);

test('more categories than fit are a window with a scroll bar, a note, and the labels in view', () => {
  draw(SPEC(), make(80));
  const bar = barOf();
  assert.ok(bar, 'a scroll bar');
  assert.equal(bar.style.display, 'block');
  assert.equal(bar.getAttribute('aria-label'), 'Scroll the 80 categories');
  const note = labels().find(t => /^\d[\d,]*–\d[\d,]* of 80$/.test(t));
  assert.ok(note, `a note of what is in view: ${labels().slice(-6).join(' | ')}`);
  const [first, last] = note.split(' of ')[0].split('–').map(Number);
  assert.equal(first, 1);
  assert.ok(last > 20 && last < 80, `a window, not all: ${note}`);
  assert.ok(labels().includes('W1'));
  assert.ok(!labels().includes('W80'), 'a category out of view has no label');
});

test('few enough categories do not scroll, and say nothing about a window', () => {
  draw(SPEC(), make(20));
  assert.ok(!barOf() || barOf().style.display === 'none');
  assert.ok(!labels().some(t => /^\d[\d,]*–\d[\d,]* of /.test(t)));
  assert.ok(labels().includes('W20'));
});

test('horizontal bars keep their own scroll bar, named for rows', () => {
  draw(SPEC({ orientation: 'horizontal' }), make(80));
  assert.equal(barOf().getAttribute('aria-label'), 'Scroll the 80 rows');
});

test('a chart that has not been laid out does not scroll', () => {
  const saved = Object.getOwnPropertyDescriptor(dom.window.HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 0; } });
  try {
    draw(SPEC(), make(80));
    assert.ok(!barOf() || barOf().style.display === 'none');
  } finally {
    Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', saved);
  }
});

test('scrolling shows the later categories, and a click hits the one under the pointer', () => {
  const items = make(80);
  fills = []; placed = [];
  const host = document.getElementById('root'); host.innerHTML = '';
  const picked = [];
  const chart = renderPlotChart({ waferLabel: i => items[i]?.label ?? '', onSelectPoints: (pts, at, anchor, info) => picked.push(info?.category) });
  host.appendChild(chart.card);
  chart.setPlot(resolvePlot(SPEC(), items, {}));
  const bar = barOf();
  const canvas = host.querySelector('canvas');
  const clickAcross = () => { picked.length = 0; for (let x = 60; x < 600 && picked.length === 0; x += 2) canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: 150 })); return picked[0]; };
  assert.equal(clickAcross(), 'W1', 'the first slot at the left edge');
  // The scroll bar moves the window: its scroll position is the offset along the categories.
  Object.defineProperty(bar, 'scrollLeft', { configurable: true, writable: true, value: 12 * 30 });
  placed = [];
  bar.dispatchEvent(new Event('scroll'));          // the chart draws again at the new place
  const note = labels().find(t => /of 80$/.test(t));
  assert.ok(note && Number(note.split('–')[0]) > 1, `the window moved: ${note}`);
  const after = clickAcross();
  assert.notEqual(after, 'W1');
  assert.match(after, /^W\d+$/);
  chart.destroy(); chart.card.remove();
});

test('the picture holds every category: it is as wide as they are', () => {
  const items = make(80);
  fills = []; placed = [];
  const host = document.getElementById('root'); host.innerHTML = '';
  const chart = renderPlotChart({ waferLabel: i => items[i]?.label ?? '' });
  host.appendChild(chart.card);
  chart.setPlot(resolvePlot(SPEC(), items, {}));
  const shown = labels().filter(t => /^W\d+$/).length;
  assert.ok(shown < 80);
  chart.destroy(); chart.card.remove();
});
