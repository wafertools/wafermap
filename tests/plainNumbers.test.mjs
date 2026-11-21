// A count or a sum of something with no unit (orders, revenue, dies) is written as people write one: 767,168, not 767E+3,
// and its axis carries no "(×10³)". A measured test keeps its unit and its scale.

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



import { fmtPlainNumber } from '../dist/packages/renderer/fmt.js';

test('a plain number has thousands separators, no exponent, and the decimals its ticks need', () => {
  assert.equal(fmtPlainNumber(767168), '767,168');
  assert.equal(fmtPlainNumber(0), '0');
  assert.equal(fmtPlainNumber(-1234567), '-1,234,567');
  assert.equal(fmtPlainNumber(12), '12');
  assert.equal(fmtPlainNumber(1234.5678), '1,235');
  assert.equal(fmtPlainNumber(12.3456), '12.35');
  assert.equal(fmtPlainNumber(0.12345), '0.123');
  assert.equal(fmtPlainNumber(100000, 50000), '100,000');
  assert.equal(fmtPlainNumber(2.5, 0.5), '2.5');
  assert.equal(fmtPlainNumber(NaN), 'NaN');
});

const table = {
  fields: { row: ['A 1', 'A 2', 'B 1', 'B 2'], region: ['A', 'A', 'B', 'B'], revenue: [767168, 801000, 650250, 912400], temp: [25, 27, 85, 90] },
  labelField: 'row', outcomes: { 1: [900, 950, 880, 990], 2: [100, 50, 120, 10] }, goodOutcomes: [1],
};
const { items } = dataTableItems(table);
const labels = () => placed.map(p => p.t);

test('a sum of a plain column is marked as plain numbers on its axis, and a count of dies too', () => {
  const sum = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, y: { meta: 'revenue' }, color: { none: true } }, aggregate: 'sum' }, items, {});
  assert.equal(sum.y.plainNumbers, true);
  const count = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, color: { none: true } }, aggregate: 'count' }, items, {});
  assert.equal(count.y.plainNumbers, true);
  const dies = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, y: { builtin: 'dieCount' }, color: { none: true } }, aggregate: 'sum' }, items, {});
  assert.equal(dies.y.plainNumbers, true);
  const line = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'row' }, y: { meta: 'revenue' } } }, items, {});
  assert.notEqual(line.issues.length, undefined);
});

test('a share, a yield and a date are not plain numbers', () => {
  const yld = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, y: { builtin: 'yield' }, color: { none: true } } }, items, {});
  assert.equal(yld.y.plainNumbers, undefined);
  const share = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'region' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' }, items, {});
  assert.equal(share.y.plainNumbers, undefined);
});

test('a measured test keeps its unit and its scale', () => {
  const defs = [{ testNumber: 1, name: 'Vth', unit: 'V' }];
  const dies = [{ id: 'a', width: 1, height: 1, hbin: 1, testValues: { 1: 0.0004 } }, { id: 'b', width: 1, height: 1, hbin: 1, testValues: { 1: 0.0006 } }];
  const r = resolvePlot({ id: 'p', chart: 'histogram', fields: { y: { test: 1, name: 'Vth' } } }, [{ label: 'W1', dies, passBins: [1], ringCount: 4 }], { testDefs: defs });
  assert.equal(r.x.plainNumbers, undefined);
  assert.equal(r.x.unit, 'V');
});

test('bars print 767,168, and the axis has no exponent note', () => {
  draw({ id: 'b', chart: 'bar', fields: { x: { meta: 'region' }, y: { meta: 'revenue' }, color: { none: true } }, aggregate: 'sum', valueLabels: true }, items);
  const l = labels();
  assert.ok(l.includes('1,568,168') || l.some(t => /^\d{1,3}(,\d{3})+$/.test(t)), `grouped labels: ${l.join(' | ')}`);
  assert.ok(!l.some(t => /E\+\d|×10/.test(t)), `no exponent: ${l.join(' | ')}`);
});

test('a count axis reads in whole numbers with separators', () => {
  draw({ id: 'c', chart: 'bar', fields: { x: { meta: 'region' }, color: { builtin: 'hbin' } }, aggregate: 'count' }, items);
  const l = labels();
  assert.ok(l.some(t => /^\d{1,3}(,\d{3})+$/.test(t)), `a tick like 1,500: ${l.join(' | ')}`);
  assert.ok(!l.some(t => /E\+\d|×10/.test(t)));
});

test('a count of two things has no tick between 1 and 2', () => {
  draw({ id: 'c', chart: 'bar', fields: { x: { meta: 'region' }, color: { none: true } }, aggregate: 'count' }, items);
  const ticks = labels().filter(t => /^\d+(\.\d+)?$/.test(t));
  assert.ok(ticks.length >= 2, ticks.join(' | '));
  assert.ok(ticks.every(t => Number.isInteger(Number(t))), `whole ticks: ${ticks.join(' | ')}`);
});

test('the value axis has room for its labels written in full: the title is not drawn over them', () => {
  const big = { ...table, fields: { ...table.fields, revenue: [767168000, 801000000, 650250000, 912400000] } };
  const bigItems = dataTableItems(big).items;
  draw({ id: 'b', chart: 'bar', fields: { x: { meta: 'region' }, y: { meta: 'revenue' }, color: { none: true } }, aggregate: 'sum' }, bigItems);
  const ticks = placed.filter(p => p.align === 'right' && /^\d{1,3}(,\d{3})+$/.test(p.t));
  assert.ok(ticks.length >= 2, placed.map(p => p.t).join(' | '));
  // The title is drawn at x = 14 and is about 16 px across: every label starts to its right (the title is drawn at x = 14, up to about x = 22).
  for (const t of ticks) assert.ok(t.x - t.t.length * 6 >= 26, `${t.t} starts at ${t.x - t.t.length * 6}`);
});

test('a wafer field of tiny values keeps the exponent notation it always had', () => {
  const tiny = dataTableItems({ fields: { w: ['a', 'b', 'c'], leak: [0.00001, 0.00003, 0.00002] }, labelField: 'w' }).items;
  const r = resolvePlot({ id: 'p', chart: 'histogram', fields: { y: { meta: 'leak' } } }, tiny, {});
  assert.equal(r.x.plainNumbers, undefined);
});
