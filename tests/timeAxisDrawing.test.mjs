// A date axis on the canvas: a line, a scatter and a control chart of a date column label their ticks as dates, over a
// table of wafers and over real dies alike.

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


// A year of weekly wafers.
const N = 52;
const dateCol = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2026, 0, 5 + 7 * i)).toISOString().slice(0, 10));
const table = {
  fields: { wafer: dateCol.map((_, i) => `W${i + 1}`), date: dateCol, lot: dateCol.map((_, i) => `L${1 + Math.floor(i / 13)}`) },
  labelField: 'wafer',
  outcomes: { 1: dateCol.map((_, i) => 900 - 3 * i), 2: dateCol.map((_, i) => 60 + 2 * i), 3: dateCol.map(() => 40) },
  goodOutcomes: [1],
};
const { items } = dataTableItems(table);
const labels = () => placed.map(p => p.t);
const MONTH_YEAR = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 2026$/;

test('a line along a date column labels its X ticks as dates', () => {
  draw({ id: 'l', chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } }, items);
  const ticks = labels().filter(t => MONTH_YEAR.test(t));
  assert.ok(ticks.length >= 3, `date ticks: ${labels().join(' | ')}`);
  assert.ok(!labels().some(t => /^20[0-9]{3}\.?[0-9]*$/.test(t) && t.length > 4), 'no day numbers written as plain numbers');
  assert.ok(labels().includes('Date'), 'the axis is titled by the column');
});

test('a scatter of two dates-and-yield draws dates on its date axis', () => {
  draw({ id: 's', chart: 'scatter', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } }, items);
  assert.ok(labels().some(t => MONTH_YEAR.test(t)), labels().join(' | '));
});

test('a control chart along a date column draws dates', () => {
  draw({ id: 'c', chart: 'control', fields: { x: { meta: 'date' }, y: { builtin: 'yield' } } }, items);
  assert.ok(labels().some(t => MONTH_YEAR.test(t)), labels().join(' | '));
});

test('a box of dates as its values puts dates on the value axis', () => {
  draw({ id: 'b', chart: 'box', fields: { x: { meta: 'lot' }, y: { meta: 'date' }, color: { none: true } } }, items);
  assert.ok(labels().some(t => MONTH_YEAR.test(t)), labels().join(' | '));
});

test('the dashboard bars draw: yield per wafer by lot with its values, and the bin mix as shares', () => {
  // Values are printed only where every one fits its bar, so a dozen wafers on a 600 px card.
  draw({ id: 'y', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { meta: 'lot' } }, valueLabels: true }, items.slice(0, 12));
  assert.ok(labels().includes('W1') || labels().some(t => /^W\d+$/.test(t)), 'wafer names on the axis');
  // Plain numbers: the unit is in the axis title ("Yield (%)"), not repeated on every bar.
  assert.ok(labels().some(t => /^\d+\.\d$/.test(t)), `values printed: ${labels().slice(0, 30).join(' | ')}`);
  assert.ok(!labels().some(t => /^\d+(\.\d+)?%$/.test(t)), 'no bar value carries the unit');
  assert.ok(labels().includes('Yield (%)'), 'the axis title names the unit');
  draw({ id: 'm', chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' }, items);
  assert.ok(labels().some(t => /^W\d+$/.test(t)));
});
