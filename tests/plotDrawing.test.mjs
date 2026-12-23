// What the plot chart puts on the canvas: a goal plot names the tests it can without writing one name over another, bars
// on a log axis stand on a power of ten, a chart told what to fit in is drawn no taller than it need be, and a chart or
// sweep that cannot be drawn leaves its card as tall as the reason.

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
let placed = [];    // each fillText: { t, x, y, align, clip }, `clip` the rectangle it was cut to, if any
let path = null, clip = null, saved = [];
let rects = [];     // each fillRect: { x, y, w, h }
const state = {};
const proto = dom.window.HTMLCanvasElement.prototype;
proto.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 400 };
  if (p === 'fill') return () => { fills.push(state.fillStyle); };
  if (p === 'fillText') return (t, x, y) => { placed.push({ t: String(t), x, y, align: state.textAlign ?? 'start', clip }); };
  if (p === 'rect') return (x, y, w, h) => { path = { x, y, w, h }; };
  if (p === 'clip') return () => { clip = path; };
  if (p === 'save') return () => { saved.push(clip); };
  if (p === 'restore') return () => { clip = saved.pop() ?? null; };
  if (p === 'fillRect') return (x, y, w, h) => { rects.push({ x, y, w, h }); };
  if (p in state) return state[p];
  return noop;
}, set: (_, p, v) => { state[p] = v; return true; } });
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return 600; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 400; } });
// A card body has a width to lay the plot out in.
Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });

const { buildWaferMap } = await import('../dist/index.js');
const { resolvePlot } = await import('../dist/packages/stats/plotData.js');
const { renderPlotChart } = await import('../dist/packages/canvas-adapter/charts/plotChart.js');
const { renderSweepPanel } = await import('../dist/packages/canvas-adapter/charts/sweep.js');

function draw(spec, items, defs) {
  fills = []; placed = []; rects = []; clip = null; saved = [];
  const host = document.getElementById('root');
  host.innerHTML = '';
  const chart = renderPlotChart({ waferLabel: () => 'W' });
  host.appendChild(chart.card);
  chart.setPlot(resolvePlot(spec, items, { testDefs: defs, passBins: [1] }));
  chart.destroy();
}

test('a goal plot names tests without writing one name over another', () => {
  const defs = Array.from({ length: 8 }, (_, i) => ({ testNumber: i + 1, name: `Test${i + 1}`, limitLow: 0, limitHigh: 1 }));
  const r = buildWaferMap({
    results: Array.from({ length: 40 }, (_, k) => ({ x: k % 8, y: Math.floor(k / 8), hbin: 1, testValues: Object.fromEntries(defs.map(d => [d.testNumber, 0.1 + 0.8 * ((k % 10) / 9)])) })),
    waferConfig: { diameter: 80 }, dieConfig: { width: 10, height: 10 }, passBins: [1], testDefs: defs,
  });
  const items = [{ label: 'W1', dies: r.dies, wafer: r.wafer, waferIndex: 0, metadata: r.metadata, passBins: [1], ringCount: 4 }];
  draw({ id: 'g', chart: 'goal', fields: {} }, items, defs);
  const names = placed.filter(p => /^Test\d$/.test(p.t));
  assert.ok(names.length >= 1, 'the crowded tests are not all dropped');
  assert.ok(names.length < 8, 'identical points cannot all be named');
  const box = (p) => { const w = p.t.length * 6, x0 = p.align === 'left' ? p.x : p.align === 'right' ? p.x - w : p.x - w / 2; return { x0, x1: x0 + w, y0: p.y - 6, y1: p.y + 6 }; };
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = box(names[i]), b = box(names[j]);
    assert.ok(!(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0), `${names[i].t} and ${names[j].t} overlap`);
  }
});

/** Three wafers with a different number of failing dies each, so their yields differ. */
function wafers() {
  return [1, 4, 9].map((failing, i) => {
    const r = buildWaferMap({
      results: Array.from({ length: 40 }, (_, k) => ({ x: k % 8, y: Math.floor(k / 8), hbin: k < failing ? 2 : 1 })),
      waferConfig: { diameter: 80, metadata: { waferId: `W${i + 1}` } }, dieConfig: { width: 10, height: 10 }, passBins: [1],
    });
    return { label: `W${i + 1}`, dies: r.dies, wafer: r.wafer, waferIndex: i, metadata: r.metadata, passBins: [1], ringCount: 4 };
  });
}
/** The bars of a chart: the filled rectangles wider than a swatch and narrower than the background. */
const bars = () => rects.filter(r => r.w > 20 && r.w < 400);
const foot = (r) => r.y + r.h;

const yieldBars = (scale) => ({ id: 'y', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } }, valueLabels: true, axes: { y: { scale } } });

test('yield bars on a log axis stand on the power of ten below them, each with a height', () => {
  draw(yieldBars('log'), wafers(), []);
  const drawn = bars();
  assert.equal(drawn.length, 3);
  for (const r of drawn) {
    assert.ok(r.h > 1 && r.y >= 0 && foot(r) <= 400, JSON.stringify(r));
    assert.ok(Math.abs(foot(r) - foot(drawn[0])) < 0.5, 'one baseline');
  }
  assert.ok(drawn[0].h > drawn[2].h, 'the higher yield is the taller bar');
  // The yields are between 70% and 100%, so the axis stands on 10.
  assert.ok(placed.some(p => /^10(\.0)?$/.test(p.t)), placed.map(p => p.t).join(' '));
});

test('stacked counts on a log axis start from the same foot, each segment on the one below', () => {
  draw({ id: 's', chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stacked', axes: { y: { scale: 'log' } } }, wafers(), []);
  const columns = new Map();
  for (const r of bars()) { const x = Math.round(r.x); columns.set(x, [...(columns.get(x) ?? []), r]); }
  assert.equal(columns.size, 3);
  const feet = [...columns.values()].map(segments => Math.max(...segments.map(foot)));
  assert.ok(feet.every(f => Math.abs(f - feet[0]) < 0.5 && f <= 400), feet.join(' '));
  for (const segments of columns.values()) {
    const [below, above] = [...segments].sort((a, b) => foot(b) - foot(a));
    assert.ok(Math.abs(foot(above) - below.y) < 0.5, JSON.stringify(segments));
  }
});

test('a goal plot on a log axis is drawn', () => {
  const defs = [{ testNumber: 1, name: 'T', limitLow: 0, limitHigh: 1 }];
  const items = wafers().map(w => ({ ...w, dies: w.dies.map((d, k) => ({ ...d, testValues: { 1: 0.2 + (k % 7) / 10 } })) }));
  assert.doesNotThrow(() => draw({ id: 'g', chart: 'goal', fields: {}, axes: { y: { scale: 'log' } } }, items, defs));
});

test('a chart told what to fit in is shorter than usual only when that is short, and never below its floor', () => {
  const heightIn = (frameHeight) => {
    const host = document.getElementById('root');
    host.innerHTML = '';
    const frame = document.createElement('div');
    if (frameHeight !== undefined) Object.defineProperty(frame, 'clientHeight', { value: frameHeight });
    host.appendChild(frame);
    const chart = renderPlotChart({ waferLabel: () => 'W', ...(frameHeight !== undefined ? { fitIn: frame } : {}) });
    frame.appendChild(chart.card);
    chart.setPlot(resolvePlot(yieldBars('linear'), wafers(), { passBins: [1] }));
    const h = parseFloat(chart.card.querySelector('canvas').style.height);
    chart.destroy();
    return h;
  };
  const usual = heightIn(undefined);
  assert.equal(heightIn(2000), usual);
  const fitted = heightIn(320);
  assert.ok(fitted < usual && fitted >= 220, `${fitted} of ${usual}`);
  assert.ok(heightIn(50) >= 220);
});

// A card whose flex basis is zero closes up in a column no taller than its contents unless a canvas sets its height.
test('a chart that cannot be drawn has a card as tall as its reason, and shares out the height again once it can', () => {
  const chart = renderPlotChart({ waferLabel: () => 'W' });
  document.getElementById('root').replaceChildren(chart.card);
  const show = (spec) => chart.setPlot(resolvePlot(spec, wafers(), { passBins: [1] }));
  show({ id: 'h', chart: 'heatmap', fields: { x: { builtin: 'ring' } } });
  assert.match(chart.card.textContent, /Choose a field for the rows/);
  assert.equal(chart.card.style.flex, '0 0 auto');
  show(yieldBars('linear'));
  assert.equal(chart.card.style.flex, '1 1 0px');
  chart.destroy();
});

test('a sweep that cannot be drawn has a card as tall as its reason, and shares out the height again once it can', () => {
  const defs = [1, 2].map(testNumber => ({ testNumber, name: `T${testNumber}`, unit: 'V' }));
  const dies = wafers()[0].dies.map((d, k) => ({ ...d, testValues: { 1: k, 2: 2 * k } }));
  const spec = (tests) => ({ id: 's', title: 'Sweep', series: tests ? [{ label: 'A', tests, x: [1, 2] }] : [] });
  const panel = renderSweepPanel({ spec: spec(), dies, testDefs: defs });
  document.getElementById('root').replaceChildren(panel.card);
  assert.match(panel.card.textContent, /defines no series/);
  assert.equal(panel.card.style.flex, '0 0 auto');
  panel.setSpec(spec([1, 2]));
  assert.equal(panel.card.style.flex, '1 1 0px');
  panel.setSpec(spec([8, 9]));
  assert.equal(panel.card.style.flex, '0 0 auto');
  panel.destroy();
});

test('a sweep with nothing drawn says why, and claims nothing about a crossing', () => {
  const defs = [{ testNumber: 1, name: 'Vth', unit: 'V' }, { testNumber: 2, name: 'Idsat', unit: 'A' }];
  const dies = wafers()[0].dies.map((d, k) => ({ ...d, testValues: { 1: k, 2: 2 * k } }));
  const spec = { id: 's', title: 'Sweep', series: [{ label: 'A', tests: [1, 2], x: [1, 2] }, { label: 'B', tests: [2, 1], x: [1, 2] }] };
  const panel = renderSweepPanel({ spec, dies, testDefs: defs });
  document.getElementById('root').replaceChildren(panel.card);
  const text = () => panel.card.textContent;
  assert.match(text(), /Nothing is drawn, for the reasons below\./);
  assert.match(text(), /"A": its tests measure different units \(V, A\)/);
  assert.doesNotMatch(text(), /No values recorded|Crossing|cross over|unlike quantities/);
  // Tests that hold no values here are said to hold none.
  panel.setDies(dies.map(d => ({ ...d, testValues: {} })));
  assert.match(text(), /No values recorded for the tests in this sweep\./);
  assert.doesNotMatch(text(), /cross over/);
  panel.destroy();
});

test('a sweep keys only the series it draws', () => {
  const defs = [{ testNumber: 1, name: 'Vth', unit: 'V' }, { testNumber: 2, name: 'Idsat', unit: 'A' }, { testNumber: 3, name: 'Vsat', unit: 'V' }];
  const dies = wafers()[0].dies.map((d, k) => ({ ...d, testValues: { 1: k, 2: 2 * k, 3: k + 1 } }));
  const series = [{ label: 'Rising', tests: [1, 3] }, { label: 'Mixed', tests: [1, 2] }, { label: 'Falling', tests: [3, 1] }];
  placed = [];
  document.getElementById('root').replaceChildren();
  const panel = renderSweepPanel({ spec: { id: 's', title: 'Sweep', series }, dies, testDefs: defs });
  document.getElementById('root').appendChild(panel.card);
  panel.setDies(dies);
  const words = placed.map(p => p.t);
  assert.ok(words.includes('Rising') && words.includes('Falling'), words.join(' '));
  assert.equal(words.includes('Mixed'), false);
  panel.destroy();
});

/** The words a sweep writes on its canvas, over dies holding all of `defs`. */
function sweepWords(series, defs, extra = {}) {
  const dies = wafers()[0].dies.map((d, k) => ({ ...d, testValues: Object.fromEntries(defs.map(t => [t.testNumber, k + t.testNumber])) }));
  document.getElementById('root').replaceChildren();
  const panel = renderSweepPanel({ spec: { id: 's', title: 'Sweep', series, ...extra }, dies, testDefs: defs });
  document.getElementById('root').appendChild(panel.card);
  placed = [];
  panel.setDies(dies);
  const words = placed.map(p => p.t);
  panel.destroy();
  return words;
}
const SWEEP_DEFS = [
  { testNumber: 1, name: 'Idsat', unit: 'A' }, { testNumber: 2, name: 'Vth', unit: 'V' },
  { testNumber: 3, name: 'Vsat', unit: 'V' }, { testNumber: 4, name: 'Vlin', unit: 'V' },
];

test('a sweep whose first series is not drawn takes its axis unit and test names from one that is', () => {
  const words = sweepWords([{ label: 'Mixed', tests: [1, 2] }, { label: 'Volts', tests: [3, 4] }], SWEEP_DEFS);
  assert.ok(words.includes('Value (V)'), words.join(' | '));
  assert.ok(words.includes('Vsat') && words.includes('Vlin'), words.join(' | '));
  assert.equal(words.some(w => /\(A\)|\dm?A$|^Idsat$|^Vth$/.test(w)), false, words.join(' | '));
});

test('a test-order position past the end of the first drawn series is named by one that reaches it', () => {
  const words = sweepWords([{ label: 'Short', tests: [2] }, { label: 'Long', tests: [3, 4] }], SWEEP_DEFS);
  assert.ok(words.includes('Vth') && words.includes('Vlin'), words.join(' | '));
});

test('a swept-value axis has no tick at a value only an undrawn series has', () => {
  const words = sweepWords([{ label: 'Mixed', tests: [1, 2], xValues: [700, 900] }, { label: 'Volts', tests: [3, 4], xValues: [1, 2] }], SWEEP_DEFS);
  assert.ok(words.includes('1') && words.includes('2'), words.join(' | '));
  assert.equal(words.includes('700') || words.includes('900'), false, words.join(' | '));
});

test('bar values keep a gap between neighbours, or turn, so two figures never read as one', () => {
  const lot = n => Array.from({ length: n }, (_, i) => {
    const r = buildWaferMap({
      results: Array.from({ length: 40 }, (_, k) => ({ x: k % 8, y: Math.floor(k / 8), hbin: k < 14 + (i % 3) ? 2 : 1 })),
      waferConfig: { diameter: 80, metadata: { waferId: `W${i + 1}` } }, dieConfig: { width: 10, height: 10 }, passBins: [1],
    });
    return { label: `W${i + 1}`, dies: r.dies, wafer: r.wafer, waferIndex: i, metadata: r.metadata, passBins: [1], ringCount: 4 };
  });
  let flatCharts = 0, turnedCharts = 0;
  // Every count from a roomy chart to a crowded one, so the point where the figures turn is covered.
  for (let n = 4; n <= 40; n++) {
    draw(yieldBars('linear'), lot(n), []);
    const values = placed.filter(p => /^\d+(\.\d+)?$/.test(p.t));
    // A turned figure is drawn at its rotated origin; a flat one is centred over its bar.
    const flat = values.filter(p => p.align === 'center' && p.x !== 0).sort((a, b) => a.x - b.x);
    if (flat.length === n) flatCharts++;
    else if (values.filter(p => p.x === 0).length >= n) turnedCharts++;
    for (let i = 1; i < flat.length; i++) {
      const gap = flat[i].x - flat[i - 1].x - (flat[i].t.length + flat[i - 1].t.length) * 3;
      assert.ok(gap >= 6, `${n} bars: ${flat[i - 1].t} and ${flat[i].t} are ${gap.toFixed(1)} px apart`);
    }
  }
  assert.ok(flatCharts > 0 && turnedCharts > 0, `flat on ${flatCharts} charts, turned on ${turnedCharts}`);
});

/** Sixty wafers, a few of them with failing dies: more rows than a chart shows at once. */
function manyWafers() {
  const [one] = wafers();
  return Array.from({ length: 60 }, (_, i) => {
    const r = buildWaferMap({
      results: Array.from({ length: 40 }, (_, k) => ({ x: k % 8, y: Math.floor(k / 8), hbin: k < i % 3 ? 2 : 1 })),
      waferConfig: { diameter: 80, metadata: { waferId: `W${i + 1}` } }, dieConfig: { width: 10, height: 10 }, passBins: [1],
    });
    return { ...one, label: `W${i + 1}`, dies: r.dies, wafer: r.wafer, waferIndex: i, metadata: r.metadata };
  });
}

test('bars across that scroll write every value whole, in the margin beyond the plot', () => {
  draw({ ...yieldBars(undefined), axes: { y: { min: 0, max: 100 } }, orientation: 'horizontal' }, manyWafers(), []);
  const values = placed.filter(p => /^(100|97\.5|95\.0|95|100\.0)$/.test(p.t) && p.align === 'left');
  assert.ok(values.length >= 10, `the values are written: ${placed.map(p => p.t).join(' ')}`);
  assert.ok(values.some(p => p.t.startsWith('100')), 'a full bar has its value too');
  assert.ok(values.every(p => p.clip), 'the rows are cut to the plot, so they scroll');
  for (const p of values) assert.ok(p.x + p.t.length * 6 <= p.clip.x + p.clip.w + 0.5, `${p.t} at ${p.x} runs past ${p.clip.x + p.clip.w}`);
});

test('the key of bars short of the yield says that chance counts too', () => {
  draw({ ...yieldBars(undefined), colorBars: 'shortfall' }, wafers(), []);
  const key = document.querySelector('[data-wmap-plot-shortfall-key]');
  assert.ok(key, 'the key is drawn');
  assert.match(key.textContent, /4 or more.*by more than chance gives for its number of dies/);
});
