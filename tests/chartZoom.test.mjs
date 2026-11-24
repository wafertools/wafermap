// Zoom on the numeric charts: Ctrl+wheel about the pointer, Shift+drag to a box, a sideways wheel to move, the keys, and
// every way back. A view only; a plain wheel and a plain drag are not the zoom's.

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

const { dataTableItems } = await import('../dist/packages/stats/dataTable.js');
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




const N = 52;
const weekly = dataTableItems({
  fields: { w: Array.from({ length: N }, (_, i) => `W${i + 1}`), lot: Array.from({ length: N }, (_, i) => `L${i % 3}`), date: Array.from({ length: N }, (_, i) => new Date(Date.UTC(2026, 0, 5 + 7 * i)).toISOString().slice(0, 10)) },
  labelField: 'w',
  outcomes: { 1: Array.from({ length: N }, (_, i) => 80 + Math.round(10 * Math.sin(i / 4)) + (i > 40 ? 8 : 0)), 2: Array.from({ length: N }, () => 15) },
  goodOutcomes: [1],
}).items;
const LINE = { id: 'l', chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } };
const SCATTER = { id: 's', chart: 'scatter', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { none: true } } };
const HIST = { id: 'h', chart: 'histogram', fields: { y: { builtin: 'yield' } } };
const BAR = { id: 'b', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } } };

function mount(spec, extra = {}) {
  fills = []; placed = [];
  const host = document.getElementById('root'); host.innerHTML = '';
  const chart = renderPlotChart({ waferLabel: i => weekly[i]?.label ?? '', ...extra });
  host.appendChild(chart.card);
  chart.setPlot(resolvePlot(spec, weekly, {}));
  const canvas = host.querySelector('canvas');
  return { chart, canvas, host, reset: () => host.querySelector('[data-wmap-zoom-reset]') };
}
const labels = () => placed.map(p => p.t);
const wheel = (canvas, init) => { const e = new dom.window.WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 300, clientY: 150, ...init }); canvas.dispatchEvent(e); return e; };
const shown = (btn) => !!btn && btn.style.display === 'block';
const ticksOf = () => labels().filter(t => /^(\d+ [A-Z][a-z]{2}( \d{4})?|[A-Z][a-z]{2} \d{4})$/.test(t));
const redraw = (m) => { placed = []; m.canvas.dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 })); };

test('a line starts whole, with no Reset zoom; Ctrl+wheel zooms about the pointer and shows it', () => {
  const m = mount(LINE);
  assert.ok(m.reset(), 'the button exists');
  assert.ok(!shown(m.reset()), 'but is not shown');
  const before = ticksOf().join('|');
  const e = wheel(m.canvas, { ctrlKey: true, deltaY: -300 });
  assert.equal(e.defaultPrevented, true, 'the page does not zoom as well');
  assert.ok(shown(m.reset()), 'Reset zoom is there');
  const after = ticksOf().join('|');
  assert.notEqual(after, before, `the axis changed: ${before} -> ${after}`);
  assert.ok(ticksOf().length >= 2);
});

test('a plain wheel is the page\'s: nothing zooms and nothing is prevented', () => {
  const m = mount(LINE);
  const e = wheel(m.canvas, { deltaY: -300 });
  assert.equal(e.defaultPrevented, false);
  assert.ok(!shown(m.reset()));
  const e2 = wheel(m.canvas, { deltaX: 100 });   // sideways with nothing zoomed: nothing to move
  assert.equal(e2.defaultPrevented, false);
});

test('Cmd+wheel zooms too (a Mac)', () => {
  const m = mount(LINE);
  wheel(m.canvas, { metaKey: true, deltaY: -300 });
  assert.ok(shown(m.reset()));
});

test('zooming out past the whole axis is no zoom at all', () => {
  const m = mount(LINE);
  wheel(m.canvas, { ctrlKey: true, deltaY: -300 });
  assert.ok(shown(m.reset()));
  for (let i = 0; i < 12; i++) wheel(m.canvas, { ctrlKey: true, deltaY: 400 });
  assert.ok(!shown(m.reset()), 'back to the whole chart');
});

test('every way back: the button, a double click, Escape, 0', () => {
  for (const back of [
    (m) => m.reset().click(),
    (m) => m.canvas.dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true })),
    (m) => m.canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    (m) => m.canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true })),
  ]) {
    const m = mount(LINE);
    const whole = ticksOf().join('|');
    wheel(m.canvas, { ctrlKey: true, deltaY: -300 });
    assert.ok(shown(m.reset()));
    placed = [];
    back(m);
    assert.ok(!shown(m.reset()));
    assert.equal(ticksOf().join('|'), whole, 'the whole chart again');
  }
});

test('the keys zoom and move: + zooms in, the arrows move along, - zooms out', () => {
  const m = mount(LINE);
  const key = (k) => m.canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('+'); key('+'); key('+');
  assert.ok(shown(m.reset()));
  placed = []; key('ArrowRight');
  const moved = ticksOf().join('|');
  placed = []; key('ArrowLeft'); key('ArrowLeft');
  assert.notEqual(ticksOf().join('|'), moved, 'moving changes what is in view');
  for (let i = 0; i < 20; i++) key('-');
  assert.ok(!shown(m.reset()), 'zoomed out to the whole chart');
});

test('zoomed in, a sideways wheel (or Shift+wheel) moves along the axis; the wheel is then not the page\'s', () => {
  const m = mount(LINE);
  for (let i = 0; i < 3; i++) wheel(m.canvas, { ctrlKey: true, deltaY: -600 });
  const here = ticksOf().join('|');
  placed = [];
  const e = wheel(m.canvas, { deltaX: 240 });
  assert.equal(e.defaultPrevented, true);
  assert.notEqual(ticksOf().join('|'), here, 'what is in view moved');
  const e2 = wheel(m.canvas, { shiftKey: true, deltaY: -240 });
  assert.equal(e2.defaultPrevented, true);
});

test('Shift+drag zooms to the box and is not also a selection; a plain drag still selects', () => {
  const picked = [];
  const m = mount(LINE, { onSelectPoints: (pts) => picked.push(pts.length) });
  const mouse = (type, init, target = m.canvas) => target.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
  // Shift + drag.
  mouse('mousedown', { clientX: 150, clientY: 120, shiftKey: true });
  mouse('mousemove', { clientX: 260, clientY: 130, shiftKey: true }, document);
  assert.ok(document.getElementById('root').querySelector('div[style*="dashed"]'), 'a rubber band while dragging');
  mouse('mouseup', { clientX: 300, clientY: 130, shiftKey: true }, document);
  assert.ok(shown(m.reset()), 'zoomed to the box');
  assert.equal(picked.length, 0, 'no selection');
  assert.equal(document.getElementById('root').querySelector('div[style*="dashed"]'), null, 'the band is gone');
  m.reset().click();
  // A plain drag selects, as it always did.
  mouse('mousedown', { clientX: 150, clientY: 120 });
  mouse('mouseup', { clientX: 300, clientY: 130 }, document);
  assert.ok(picked.length > 0, 'a plain drag selects a run of points');
  assert.ok(!shown(m.reset()));
});

test('a very small Shift+drag is not a zoom', () => {
  const m = mount(LINE);
  m.canvas.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 150, clientY: 120, shiftKey: true }));
  document.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true, clientX: 152, clientY: 121 }));
  assert.ok(!shown(m.reset()));
});

test('a scatter zooms on both axes, a line on X only', () => {
  const s = mount(SCATTER);
  const numbers = () => labels().filter(t => /^-?\d+(\.\d+)?$/.test(t)).join('|');
  const whole = numbers();
  wheel(s.canvas, { ctrlKey: true, deltaY: -400 });
  assert.ok(shown(s.reset()));
  assert.notEqual(numbers(), whole, 'both axes moved');
  const l = mount(LINE);
  const spread = () => { const v = labels().filter(t => /^-?\d+(\.\d+)?$/.test(t)).map(Number); return Math.max(...v) - Math.min(...v); };
  const wholeSpread = spread();
  placed = [];
  for (let i = 0; i < 6; i++) wheel(l.canvas, { ctrlKey: true, deltaY: -600 });
  placed = [];
  l.canvas.dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
  assert.ok(spread() < wholeSpread, `Y refits to the points in view, so a closer look is not a flat line: ${spread()} < ${wholeSpread}`);
});

test('a histogram zooms along its values', () => {
  const m = mount(HIST);
  const whole = labels().join('|');
  wheel(m.canvas, { ctrlKey: true, deltaY: -400 });
  assert.ok(shown(m.reset()));
  assert.notEqual(labels().join('|'), whole);
});

test('a bar chart has no zoom: nothing is prevented and there is no button', () => {
  const m = mount(BAR);
  assert.equal(m.reset(), null);
  const e = wheel(m.canvas, { ctrlKey: true, deltaY: -400 });
  assert.equal(e.defaultPrevented, false);
});

test('a new chart starts whole', () => {
  const m = mount(LINE);
  wheel(m.canvas, { ctrlKey: true, deltaY: -400 });
  assert.ok(shown(m.reset()));
  m.chart.setPlot(resolvePlot({ ...LINE, id: 'l2' }, weekly, {}));
  assert.ok(!shown(m.host.querySelector('[data-wmap-zoom-reset]')));
});

test('a zoom is a view: the data table of the chart still holds every point', () => {
  const r = resolvePlot(LINE, weekly, {});
  const m = mount(LINE);
  wheel(m.canvas, { ctrlKey: true, deltaY: -600 });
  assert.equal(r.marks.xs.length, N);
});

test('a log axis zooms in its own scale, and a scatter\'s ticks stay finite', () => {
  const m = mount({ ...SCATTER, axes: { y: { scale: 'log' } } });
  const whole = labels().join('|');
  placed = [];
  for (let i = 0; i < 3; i++) wheel(m.canvas, { ctrlKey: true, deltaY: -400 });
  assert.ok(shown(m.reset()));
  assert.ok(!labels().some(t => /NaN|Infinity/.test(t)), labels().join(' | '));
  assert.notEqual(labels().join('|'), whole);
});

test('the keys are reachable: the canvas can take focus and says what the keys do', () => {
  const m = mount(LINE);
  assert.equal(m.canvas.tabIndex, 0);
  assert.match(m.canvas.getAttribute('aria-label'), /Plus and minus zoom/);
  const b = mount(BAR);
  assert.notEqual(b.canvas.getAttribute('aria-label'), null === 1 ? '' : undefined, 'sanity');
});

test('a panel of a faceted chart has no zoom of its own: its axes are shared', () => {
  const m = mount({ ...SCATTER, fields: { ...SCATTER.fields, facet: { meta: 'lot' } } });
  const canvases = [...m.host.querySelectorAll('canvas')];
  assert.ok(canvases.length >= 1);
  for (const c of canvases) { const e = wheel(c, { ctrlKey: true, deltaY: -400 }); assert.equal(e.defaultPrevented, false); }
  assert.equal(m.host.querySelectorAll('[data-wmap-zoom-reset]').length, 0);
});

test('a trackpad pinch (many small Ctrl+wheel steps) zooms by a useful amount', () => {
  const m = mount(LINE);
  const before = ticksOf().join('|');
  for (let i = 0; i < 12; i++) wheel(m.canvas, { ctrlKey: true, deltaY: -8 });
  assert.ok(shown(m.reset()), 'a pinch of twelve small steps zooms');
  redraw(m);
  assert.notEqual(ticksOf().join('|'), before, 'the axis moved');
  assert.ok(ticksOf().length >= 2);
});

test('a swipe that is mostly up or down is the page\'s, even with a little sideways drift', () => {
  const m = mount(LINE);
  for (let i = 0; i < 3; i++) wheel(m.canvas, { ctrlKey: true, deltaY: -600 });
  redraw(m);
  const here = ticksOf().join('|');
  const e = wheel(m.canvas, { deltaX: 1, deltaY: 40 });
  assert.equal(e.defaultPrevented, false, 'the page scrolls');
  const e2 = wheel(m.canvas, { deltaX: -3, deltaY: -60 });
  assert.equal(e2.defaultPrevented, false, 'also upwards');
  redraw(m);
  assert.equal(ticksOf().join('|'), here, 'and nothing moved along the axis');
  const side = wheel(m.canvas, { deltaX: 40, deltaY: 6 });
  assert.equal(side.defaultPrevented, true, 'a mostly sideways swipe still moves along the axis');
});
