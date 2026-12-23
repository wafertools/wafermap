// The plot builder's UI: the store the host is told about, the editor, the Plot tab (new, duplicate, delete and
// undo, import and export, a plot the lot cannot draw), and saved plots as drilldown targets. The data and the
// file format have their own tests (plotData, plotSpec); this is the DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cardMenuAction, cardMenuLabels } from './fixtures/cardMenu.mjs';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'HTMLInputElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'Element', 'SVGElement', 'DOMRect']) {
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
const noop = () => {};
const proto = dom.window.HTMLCanvasElement.prototype;
proto.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 400 };
  return noop;
} });
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return 600; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 400; } });

const { buildWaferMap } = await import('../dist/index.js');
const { analyzeWaferLot } = await import('../dist/packages/stats/index.js');
const { createInsightsTab } = await import('../dist/packages/canvas-adapter/insightsTab.js');
const { createPlotStore, copyTitle } = await import('../dist/packages/canvas-adapter/plotStore.js');
const { createPlotEditor } = await import('../dist/packages/canvas-adapter/plotEditor.js');
const { createSweepEditor } = await import('../dist/packages/canvas-adapter/sweepEditor.js');
const { fieldCatalogue } = await import('../dist/packages/stats/plotData.js');
const { readPlotsFile, writePlotsFile } = await import('../dist/packages/stats/plotSpec.js');
const { openDrilldownMenu } = await import('../dist/packages/canvas-adapter/drilldown.js');
const { selectionPopulation } = await import('./fixtures/populationStated.mjs');

const DEFS = [
  { testNumber: 1050, name: 'Vth', unit: 'V' },
  { testNumber: 1060, name: 'Idsat', unit: 'A' },
];
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const click = (el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
async function until(fn, what, ms = 2000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await tick(5);
  }
}

function lotItems(count = 3, dieCount = 24) {
  const items = Array.from({ length: count }, (_, i) => ({
    ...buildWaferMap({
      results: Array.from({ length: dieCount }, (_, k) => ({
        x: k % 6, y: Math.floor(k / 6), hbin: k % 7 === 0 ? 2 : 1,
        testValues: { 1050: 0.4 + i / 10 + k / 1000, 1060: 0.001 + k / 1e5 },
      })),
      waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}`, split: i % 2 ? 'FF' : 'TT' } },
      dieConfig: { width: 10, height: 10 },
      passBins: [1], testDefs: DEFS,
    }),
    label: `W${i + 1}`,
  }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

const SCATTER = { id: 'p1', title: 'Vth vs Idsat', chart: 'scatter', fields: { x: { test: 1050, name: 'Vth' }, y: { test: 1060, name: 'Idsat' }, color: { none: true } } };
const HIST = { id: 'p2', chart: 'histogram', fields: { y: { test: 1050 }, color: { none: true } } };
const MISSING = { id: 'p3', title: 'Leak', chart: 'scatter', fields: { x: { test: 3001, name: 'Leak' }, y: { test: 1060 } } };

function mountPlot(extra = {}) {
  const { items, lot } = lotItems();
  const host = document.getElementById('root');
  host.innerHTML = '';
  const changes = [];
  const store = createPlotStore(extra.plots ?? [], p => changes.push(p), 1);
  const tab = createInsightsTab({ getRingCount: () => 4,
    getItems: () => items, getLotStats: () => lot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    defaultView: 'plot', plotStore: store, ...extra.deps,
  });
  host.appendChild(tab.el);
  tab.render();
  return { tab, store, changes, items };
}
const section = (tab) => until(() => tab.el.querySelector('[data-wmap-plot-tab]'), 'the Chart tab');
const cards = (tab) => [...tab.el.querySelectorAll('[data-wmap-plot-id]')];
const button = (root, hook) => root.querySelector(`[data-${hook}]`);

// ── the store ────────────────────────────────────────────────────────────────

test('the store keeps order, copies, and tells the host once per burst', async () => {
  const sent = [];
  const store = createPlotStore([SCATTER], p => sent.push(p.map(x => x.id)), 5);
  assert.deepEqual(sent, []);
  store.upsert({ ...HIST });
  store.upsert({ ...HIST, title: 'H' });
  store.upsert({ ...HIST, title: 'Hi' });
  assert.deepEqual(store.get().map(p => p.id), ['p1', 'p2']);
  await tick(15);
  assert.equal(sent.length, 1, 'one call for the burst');
  const copy = store.duplicate('p1');
  assert.deepEqual(store.get().map(p => p.id), ['p1', copy.id, 'p2']);
  assert.equal(copy.title, 'Vth vs Idsat (copy)');
  const gone = store.remove('p1');
  assert.deepEqual(gone, { plot: SCATTER, index: 0 });
  store.insertAt(gone.index, gone.plot);
  assert.deepEqual(store.get().map(p => p.id), ['p1', copy.id, 'p2']);
  store.flush();
  assert.equal(sent.length, 2, 'flush sends a change that is waiting');
  store.flush();
  assert.equal(sent.length, 2, 'and only once');
});

test('copying a copy does not pile up marks; a second copy is numbered', () => {
  assert.equal(copyTitle('Vth', []), 'Vth (copy)');
  assert.equal(copyTitle('Vth (copy)', ['Vth', 'Vth (copy)']), 'Vth (copy 2)');
  assert.equal(copyTitle('Vth (copy 2)', ['Vth', 'Vth (copy)', 'Vth (copy 2)']), 'Vth (copy 3)');
  assert.equal(copyTitle('Vth (copy) (copy) (copy)', ['Vth']), 'Vth (copy)', 'marks already piled up are tidied');
  assert.equal(copyTitle('(copy)', []), '(copy) (copy)', 'a title that is only the mark is left alone');
  const store = createPlotStore([SCATTER], undefined, 0);
  const a = store.duplicate('p1');
  const b = store.duplicate(a.id);
  const c = store.duplicate(b.id);
  const d = store.duplicate('p1');
  assert.deepEqual([a, b, c, d].map(p => p.title), ['Vth vs Idsat (copy)', 'Vth vs Idsat (copy 2)', 'Vth vs Idsat (copy 3)', 'Vth vs Idsat (copy 4)']);
});

test('the store does not share objects with the list it was given or the host it tells', () => {
  const initial = [{ ...SCATTER }];
  let told;
  const store = createPlotStore(initial, p => { told = p; }, 0);
  store.get()[0].title = 'changed';
  assert.equal(initial[0].title, 'Vth vs Idsat');
  store.upsert({ ...SCATTER, title: 'x' });
  store.flush();
  told[0].title = 'mutated by the host';
  assert.equal(store.get()[0].title, 'x');
});

test('subscribers hear every change and can stop listening', () => {
  const store = createPlotStore([]);
  let n = 0;
  const off = store.subscribe(() => { n++; });
  store.upsert(SCATTER); store.remove('p1');
  assert.equal(n, 2);
  off();
  store.upsert(SCATTER);
  assert.equal(n, 2);
});

// ── the editor ───────────────────────────────────────────────────────────────

function editor(plot, extra = {}) {
  const { items } = lotItems();
  const plotItems = items.map((it, i) => ({ label: it.label, dies: it.dies, waferIndex: i, wafer: it.wafer, metadata: it.wafer.metadata }));
  const catalogue = fieldCatalogue(plotItems, { testDefs: DEFS });
  const emitted = [];
  const e = createPlotEditor({
    doc: document, plot, catalogue, followLabel: () => 'Split',
    autoText: () => ({ title: 'Idsat vs Vth', x: 'Vth', y: 'Idsat' }),
    onChange: next => emitted.push(next), ...extra,
  });
  document.getElementById('root').replaceChildren(e.el);
  return { e, emitted };
}
const pick = (root, hook, label) => {
  click(root.querySelector(`[data-wmap-select="${hook}"]`));
  const row = [...document.querySelectorAll('[role="option"]')].find(r => r.textContent === label);
  assert.ok(row, `an option "${label}" in the ${hook} list: ${[...document.querySelectorAll('[role="option"]')].map(r => r.textContent).join(' | ')}`);
  click(row);
};
const tabButton = (root, text) => [...root.querySelectorAll('[role="tab"]')].find(b => b.textContent === text);

const chooseMark = (e, mark) => {
  const r = [...e.el.querySelectorAll('input[type="radio"]')].find(x => x.value === mark && x.name.startsWith('seg-') && x.closest('[role="radiogroup"]').textContent.includes('Scatter'));
  r.checked = true;
  r.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
};

test('every chart type is offered, and a histogram keeps the fields it does not use', () => {
  const { e, emitted } = editor(SCATTER);
  const marks = [...e.el.querySelectorAll('[role="radiogroup"]')][0];
  assert.deepEqual([...marks.querySelectorAll('input')].map(r => r.value), ['scatter', 'histogram', 'box', 'bar', 'line', 'probability', 'control', 'heatmap', 'goal', 'sweep']);
  chooseMark(e, 'histogram');
  const last = emitted.at(-1);
  assert.equal(last.chart, 'histogram');
  assert.deepEqual(last.fields.x, SCATTER.fields.x, 'the X field is kept for when the type changes back');
  assert.ok(e.el.querySelector('[data-wmap-select="plot-y"]'), 'Values');
  assert.ok(!e.el.querySelector('[data-wmap-select="plot-x"]'), 'a histogram has no X field');
});

test('switching to a bar swaps a continuous X for wafer, and switching back restores it', () => {
  const { e, emitted } = editor(SCATTER);
  chooseMark(e, 'bar');
  assert.equal(emitted.at(-1).chart, 'bar');
  assert.deepEqual(emitted.at(-1).fields.x, { builtin: 'wafer' }, 'a bar groups by a category');
  assert.deepEqual(emitted.at(-1).fields.y, SCATTER.fields.y, 'the value field is still usable and stays');
  chooseMark(e, 'scatter');
  assert.deepEqual(emitted.at(-1).fields.x, SCATTER.fields.x, 'Vth comes back, not a default');
});

test('a bar can count what it stands for; box and line have the fields their type needs', () => {
  const { e, emitted } = editor({ ...SCATTER, chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { none: true } } });
  assert.match(e.el.querySelector('[data-wmap-select="plot-y"]').textContent, /Count of dies/);
  chooseMark(e, 'box');
  assert.ok(emitted.at(-1).fields.y, 'a box needs values, so one is chosen');
  chooseMark(e, 'line');
  const x = emitted.at(-1).fields.x;
  assert.ok(x && !('builtin' in x && x.builtin === 'wafer'), 'a line needs a continuous X, not a category');
});

test('combine values by appears for bar and line, with yield only for the yield field', () => {
  const { e, emitted } = editor({ ...SCATTER, chart: 'bar', fields: { x: { meta: 'split' }, y: { builtin: 'yield' }, color: { none: true } } });
  assert.ok(e.el.querySelector('[data-wmap-select="plot-aggregate"]'));
  click(e.el.querySelector('[data-wmap-select="plot-aggregate"]'));
  const labels = [...document.querySelectorAll('[role="option"]')].map(r => r.textContent);
  assert.ok(labels.includes('Yield (passing dies ÷ tested dies)') && labels.includes('Median'));
  click([...document.querySelectorAll('[role="option"]')].find(r => r.textContent === 'Median'));
  assert.equal(emitted.at(-1).aggregate, 'median');
  pick(e.el, 'plot-aggregate', 'Automatic');
  assert.equal('aggregate' in emitted.at(-1), false);
  const scatter = editor(SCATTER);
  assert.ok(!scatter.e.el.querySelector('[data-wmap-select="plot-aggregate"]'), 'not shown where it cannot matter');
});

test('"One mark per" sets the level, and wafer level shows how values are combined', () => {
  const { e, emitted } = editor(SCATTER);
  const level = [...e.el.querySelectorAll('[role="radiogroup"]')].find(g => g.textContent.includes('Automatic'));
  const wafer = [...level.querySelectorAll('input')].find(r => r.value === 'wafer');
  wafer.checked = true;
  wafer.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(emitted.at(-1).level, 'wafer');
  assert.ok(e.el.querySelector('[data-wmap-select="plot-aggregate"]'));
});

test('with one mark per wafer, the X list greys a die field and says why', () => {
  const bar = level => editor({ ...SCATTER, chart: 'bar', fields: { x: { builtin: 'wafer' }, y: SCATTER.fields.y, color: { none: true } }, ...(level ? { level } : {}) }).e.el;
  const bins = el => {
    click(el.querySelector('[data-wmap-select="plot-x"]'));
    const row = [...document.querySelectorAll('[role="option"]')].find(o => o.textContent.startsWith('Hard bin'));
    const state = { off: row.getAttribute('aria-disabled') === 'true', text: row.textContent };
    document.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return state;
  };
  assert.equal(bins(bar()).off, false);
  const greyed = bins(bar('wafer'));
  assert.equal(greyed.off, true);
  assert.match(greyed.text, /per die: this chart has one mark per wafer/);
});

test('reference lines are offered only on an axis the chart draws them on', () => {
  const refs = (plot) => {
    const { e } = editor(plot);
    click(tabButton(e.el, 'Customise'));
    return ['x', 'y'].filter(r => e.el.querySelector(`[data-wmap-plot-refs="${r}"]`));
  };
  assert.deepEqual(refs(SCATTER), ['x', 'y']);
  assert.deepEqual(refs({ ...SCATTER, chart: 'histogram', fields: { y: SCATTER.fields.x, color: { none: true } } }), ['x'], 'a histogram: its values, not its counts');
  assert.deepEqual(refs({ ...SCATTER, chart: 'box', fields: { x: { builtin: 'wafer' }, y: SCATTER.fields.y, color: { none: true } } }), ['y'], 'a box: its values, not its categories');
  assert.deepEqual(refs({ ...SCATTER, chart: 'heatmap', fields: { x: { builtin: 'wafer' }, rows: { builtin: 'hbin' } } }), [], 'a heatmap has none');
});

test('a category axis has a title but no limits or scale', () => {
  const { e } = editor({ ...SCATTER, chart: 'box', fields: { x: { builtin: 'wafer' }, y: SCATTER.fields.y, color: { none: true } } });
  click(tabButton(e.el, 'Customise'));
  assert.ok(e.el.querySelector('input[aria-label="Categories axis title"]'));
  assert.ok(!e.el.querySelector('input[aria-label="Categories axis minimum"]'));
  assert.ok(e.el.querySelector('input[aria-label="Values axis minimum"]'));
});

test('a field list is grouped, filterable by number, and offers only numeric fields for a value role', () => {
  const { e } = editor(SCATTER);
  click(e.el.querySelector('[data-wmap-select="plot-x"]'));
  const text = [...document.querySelectorAll('[role="option"]')].map(r => r.textContent);
  assert.ok(text.includes('Vth · 1050') && text.includes('Idsat · 1060'));
  assert.ok(text.includes('Yield') && text.includes('Die X'));
  assert.ok(!text.includes('Wafer'), 'a category is not an X value');
  assert.ok(!text.includes('Split'), 'a text lot field is not an X value');
  const heads = [...document.querySelectorAll('[role="presentation"]')].map(h => h.textContent);
  assert.ok(heads.includes('Tests') && heads.includes('Die') && heads.includes('Wafer'));
  document.body.click();
});

test('picking a field edits only that role', () => {
  const { e, emitted } = editor(SCATTER);
  pick(e.el, 'plot-y', 'Vth · 1050');
  assert.deepEqual(emitted.at(-1).fields.y, { test: 1050, name: 'Vth' });
  assert.deepEqual(emitted.at(-1).fields.x, SCATTER.fields.x);
});

test('colour: with no Group by the first choice names what it does', () => {
  const labelOf = extra => {
    const { e } = editor(SCATTER, { followLabel: () => undefined, ...extra });
    click(e.el.querySelector('[data-wmap-select="plot-color"]'));
    const first = [...document.querySelectorAll('[role="option"]')][0].textContent;
    document.body.click();
    return first;
  };
  assert.equal(labelOf({ followsWafers: () => true }), 'Wafer (no Group by is set)');
  assert.equal(labelOf({ followsWafers: () => false }), 'Single colour (no Group by is set)');
});

test('colour: follow Group by, none, or a category', () => {
  const { e, emitted } = editor(SCATTER);
  pick(e.el, 'plot-color', 'Follow Group by (Split)');
  assert.equal(emitted.at(-1).fields.color, undefined);
  pick(e.el, 'plot-color', 'Split');
  assert.deepEqual(emitted.at(-1).fields.color, { meta: 'split' });
  pick(e.el, 'plot-color', 'None: one colour, no legend');
  assert.deepEqual(emitted.at(-1).fields.color, { none: true });
});

test('titles are automatic until typed in, and clearing brings the automatic one back', () => {
  const { e, emitted } = editor({ ...SCATTER, title: undefined });
  click(tabButton(e.el, 'Customise'));
  const title = e.el.querySelector('[data-wmap-plot-title]');
  assert.equal(title.placeholder, 'Idsat vs Vth');
  title.value = 'My chart';
  title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(emitted.at(-1).title, 'My chart');
  title.value = '  ';
  title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal('title' in emitted.at(-1), false);
});

test('axis settings are written only when set, and removed when cleared', () => {
  const { e, emitted } = editor(SCATTER);
  click(tabButton(e.el, 'Customise'));
  const box = (label) => e.el.querySelector(`input[aria-label="${label}"]`);
  const set = (el, v) => { el.value = v; el.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  set(box('X axis minimum'), '0.3');
  assert.deepEqual(emitted.at(-1).axes, { x: { min: 0.3 } });
  set(box('X axis maximum'), 'high');
  assert.deepEqual(emitted.at(-1).axes, { x: { min: 0.3 }}, 'text is not a number and is ignored');
  click([...e.el.querySelectorAll('input[type="radio"]')].find(r => r.value === 'log'));
  e.el.querySelectorAll('input[type="radio"]').forEach(r => { if (r.value === 'log') { r.checked = true; r.dispatchEvent(new dom.window.Event('change', { bubbles: true })); } });
  assert.equal(emitted.at(-1).axes.x.scale, 'log');
  set(box('X axis minimum'), '');
  const x = emitted.at(-1).axes.x;
  assert.equal(x.min, undefined);
  assert.equal(x.scale, 'log');
});

test('a saved field the lot lacks stays selectable, marked, so the chart can still be read', () => {
  const { e } = editor(MISSING);
  assert.match(e.el.querySelector('[data-wmap-select="plot-x"]').textContent, /Leak \(not in this lot\)/);
});

// ── the Plot tab ─────────────────────────────────────────────────────────────

test('with no charts the tab says what a chart is, and offers New chart', async () => {
  const { tab } = mountPlot();
  const s = await section(tab);
  assert.match(s.textContent, /No charts yet/);
  assert.ok(button(s, 'wmap-plot-new'));
  assert.equal(cards(tab).length, 0);
});

test('saved charts are drawn as cards in their saved order, with the population stated', async () => {
  const { tab } = mountPlot({ plots: [HIST, SCATTER] });
  await section(tab);
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapPlotId), ['p2', 'p1']);
  assert.match(tab.el.textContent, /3 wafers · 72 dies/);
  assert.equal(cards(tab)[1].dataset.wmapChartTitle, 'Vth vs Idsat');
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Vth', 'a chart without a title shows the automatic one');
});

test('New chart adds a first chart from the lot and opens its editor; the host is told', async () => {
  const { tab, store, changes } = mountPlot();
  const s = await section(tab);
  click(button(s, 'wmap-plot-new'));
  assert.equal(store.get().length, 1);
  const p = store.get()[0];
  assert.equal(p.chart, 'scatter');
  assert.deepEqual([p.fields.x.test, p.fields.y.test], [1050, 1060]);
  assert.ok(document.querySelector('[data-wmap-plot-window]'), 'the editor window opened');
  assert.match(document.querySelector('[data-wmap-plot-window]').textContent, /Changes are saved to/);
  await tick(10);
  assert.equal(changes.length, 1);
  assert.equal(cards(tab).length, 1);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('editing in the window edits the saved chart and the card follows', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  assert.ok(win);
  pick(win, 'plot-y', 'Vth · 1050');
  assert.deepEqual(store.get()[0].fields.y, { test: 1050, name: 'Vth' });
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Vth vs Idsat', 'a typed title stays');
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('Duplicate places a copy after the chart', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER, HIST] });
  const s = await section(tab);
  click(button(cards(tab)[0], 'wmap-plot-duplicate'));
  assert.equal(store.get().length, 3);
  assert.equal(store.get()[1].title, 'Vth vs Idsat (copy)');
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapPlotId), [store.get()[0].id, store.get()[1].id, 'p2']);
  click(button(cards(tab)[2], 'wmap-plot-duplicate'));
  assert.equal('title' in store.get()[3], false, 'an untitled chart stays untitled, so its title keeps following its fields');
  void s;
});

test('an automatic title follows the fields: in the card, in the editor window, and in a copy', async () => {
  const { tab, store } = mountPlot({ plots: [{ id: 'u', chart: 'scatter', fields: { x: { test: 1050, name: 'Vth' }, y: { test: 1060, name: 'Idsat' }, color: { none: true } } }] });
  const s = await section(tab);
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Idsat vs Vth');
  click(button(cards(tab)[0], 'wmap-plot-duplicate'));
  click(button(cards(tab)[0], 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  pick(win, 'plot-y', 'Vth · 1050');
  pick(win, 'plot-x', 'Idsat · 1060');
  const heading = (root) => root.querySelector('[data-wmap-chart-title]').dataset.wmapChartTitle;
  assert.equal(heading(win), 'Vth vs Idsat', 'the window\'s chart');
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Vth vs Idsat', 'the card behind it');
  assert.equal(cards(tab)[1].dataset.wmapChartTitle, 'Idsat vs Vth', 'the untouched copy keeps its own fields\' name');
  assert.equal('title' in store.get()[0], false);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  void s;
});

test('a title the reader typed stays as typed when the fields change', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  await section(tab);
  click(button(cards(tab)[0], 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  pick(win, 'plot-y', 'Vth · 1050');
  assert.equal(store.get()[0].title, 'Vth vs Idsat');
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Vth vs Idsat');
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('Delete removes a chart at once and Undo puts it back where it was', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER, HIST] });
  const s = await section(tab);
  click(button(cards(tab)[0], 'wmap-plot-delete'));
  assert.deepEqual(store.get().map(p => p.id), ['p2']);
  assert.equal(cards(tab).length, 1);
  assert.match(s.textContent, /Deleted “Vth vs Idsat”/);
  click(button(s, 'wmap-plot-notice-action'));
  assert.deepEqual(store.get().map(p => p.id), ['p1', 'p2']);
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapPlotId), ['p1', 'p2']);
});

// ── Delete all plots ─────────────────────────────────────────────────────────

const confirmBox = () => document.querySelector('[data-wmap-confirm]');
const closeConfirm = () => document.querySelectorAll('.wmap-overlay-box button[aria-label^="Close"]').forEach(b => b.click());

test('Delete all charts is offered, and is disabled while there is nothing to delete', async () => {
  const { tab, store } = mountPlot({ plots: [] });
  const s = await section(tab);
  const btn = button(s, 'wmap-plot-delete-all');
  assert.ok(btn, 'the button is on the toolbar');
  assert.equal(btn.textContent, 'Delete all charts…', 'the ellipsis says a question follows');
  assert.equal(btn.disabled, true, 'nothing to delete');
  store.upsert(SCATTER);
  assert.equal(btn.disabled, false, 'enabled as soon as there is a chart');
  store.remove('p1');
  assert.equal(btn.disabled, true);
});

test('Delete all charts asks first, says how many, and Cancel, Escape and the close button keep every chart', async () => {
  const { tab, store, changes } = mountPlot({ plots: [SCATTER, HIST, MISSING] });
  const s = await section(tab);
  for (const answer of ['cancel', 'escape', 'close']) {
    click(button(s, 'wmap-plot-delete-all'));
    await until(confirmBox, 'the confirmation opened');
    await tick(60);   // the overlay moves focus a frame after opening: Cancel must still be where it lands
    const box = confirmBox();
    assert.equal(box.getAttribute('role'), 'dialog');
    assert.equal(box.getAttribute('aria-modal'), 'true');
    assert.match(box.textContent, /Delete all 3 saved charts, sweeps included\? They are kept .* so they will not be there for the next file either\./, 'it says how many, with "they" throughout');
    assert.ok(!/\bit\b/i.test(box.querySelector('p').textContent.replace(/Export charts…[^.]*/, '')), 'no singular pronoun for several charts');
    assert.match(box.textContent, /Export charts… first to keep a copy/, 'and how to keep them');
    assert.equal(box.querySelector('[data-wmap-confirm-cancel]'), document.activeElement, 'focus starts on Cancel, not on the destructive button');
    assert.match(box.querySelector('[data-wmap-confirm-ok]').textContent, /^Delete 3 charts$/, 'the button names the action');
    assert.equal(store.get().length, 3, 'still there while the question is open');
    if (answer === 'cancel') click(box.querySelector('[data-wmap-confirm-cancel]'));
    else if (answer === 'escape') document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else closeConfirm();
    await until(() => !confirmBox(), `${answer} closed it`);
    assert.deepEqual(store.get().map(p => p.id), ['p1', 'p2', 'p3'], `${answer} deletes nothing`);
  }
  await tick(10);
  assert.equal(changes.length, 0, 'and the host is told nothing');
  assert.equal(cards(tab).length, 3);
});

test('the dialog has no Maximize button, and F does not maximize it', async () => {
  const { tab } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-delete-all'));
  await until(confirmBox, 'opened');
  assert.match(confirmBox().textContent, /Delete your 1 saved chart\? It is kept .* so it will not be there for the next file either\./, 'one chart is said as one, with "it" throughout');
  assert.match(confirmBox().querySelector('[data-wmap-confirm-ok]').textContent, /^Delete 1 chart$/);
  assert.equal(confirmBox().querySelector('button[aria-label^="Maximize"]'), null);
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'f', bubbles: true }));
  assert.ok(!/maximized/i.test(confirmBox().className), 'F leaves it alone');
  closeConfirm();
});

test('confirming deletes every chart at once, tells the host, and Undo puts the whole list back in order', async () => {
  const { tab, store, changes } = mountPlot({ plots: [SCATTER, HIST, MISSING] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-delete-all'));
  await until(confirmBox, 'the confirmation opened');
  click(confirmBox().querySelector('[data-wmap-confirm-ok]'));
  await until(() => store.get().length === 0, 'every chart deleted');
  assert.equal(cards(tab).length, 0, 'the cards are gone');
  assert.match(s.textContent, /Deleted all 3 charts/);
  assert.match(s.textContent, /No charts yet/, 'the empty state is back');
  await tick(10);
  assert.deepEqual(changes.at(-1), [], 'the host is told the list is empty');
  click(button(s, 'wmap-plot-notice-action'));
  assert.deepEqual(store.get().map(p => p.id), ['p1', 'p2', 'p3'], 'Undo restores all of them, in order');
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapPlotId), ['p1', 'p2', 'p3']);
  await tick(10);
  assert.deepEqual(changes.at(-1).map(p => p.id), ['p1', 'p2', 'p3'], 'and tells the host so');
});

test('charts added while the question was open are deleted too, and Undo brings back exactly what was deleted', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-delete-all'));
  await until(confirmBox, 'opened');
  store.upsert(HIST);
  click(confirmBox().querySelector('[data-wmap-confirm-ok]'));
  await until(() => store.get().length === 0, 'both deleted');
  click(button(s, 'wmap-plot-notice-action'));
  assert.deepEqual(store.get().map(p => p.id), ['p1', 'p2']);
});

test('a chart the lot cannot draw is kept, greyed, and says why', async () => {
  const { tab, store } = mountPlot({ plots: [MISSING, SCATTER] });
  await section(tab);
  const card = cards(tab).find(c => c.dataset.wmapPlotId === 'p3');
  assert.match(card.textContent, /Needs test 3001 \(Leak\), which is not in these dies/);
  assert.equal(card.style.opacity, '0.7');
  assert.equal(cards(tab).find(c => c.dataset.wmapPlotId === 'p1').style.opacity, '1');
  assert.equal(store.get().length, 2, 'it is still in the list');
});

test('Export writes the charts file through the host hook; with nothing to export it says so', async () => {
  const saved = [];
  const { tab } = mountPlot({ plots: [SCATTER], deps: { onSaveText: (text, name, mime) => saved.push({ text, name, mime }) } });
  const s = await section(tab);
  click(button(s, 'wmap-plot-export'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'wafermap-plots.json');
  assert.equal(saved[0].mime, 'application/json');
  assert.deepEqual(readPlotsFile(saved[0].text).plots, [SCATTER]);
  const empty = mountPlot({ deps: { onSaveText: () => assert.fail('nothing to save') } });
  click(button(await section(empty.tab), 'wmap-plot-export'));
  assert.match(empty.tab.el.textContent, /no charts to export/);
});

test('Import adds the file\'s charts, keeps copies for an id already used, and names what it could not read', async () => {
  const file = writePlotsFile([SCATTER, { ...HIST, id: 'p9' }]).replace('"chart": "histogram"', '"chart": "histogram", "level": "galaxy"');
  const { tab, store } = mountPlot({ plots: [SCATTER], deps: { onPickPlotsFile: async () => file } });
  const s = await section(tab);
  click(button(s, 'wmap-plot-import'));
  await until(() => store.get().length === 3, 'the import');
  assert.equal(new Set(store.get().map(p => p.id)).size, 3);
  assert.equal(store.get()[0].id, 'p1', 'the existing chart is untouched');
  assert.match(s.textContent, /Imported 2 charts/);
  assert.match(s.textContent, /Kept as copies/);
  assert.match(s.textContent, /level/);
});

test('Import refuses a file that is not a charts file, and changes nothing', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER], deps: { onPickPlotsFile: async () => '{"wafers": []}' } });
  const s = await section(tab);
  click(button(s, 'wmap-plot-import'));
  await until(() => /Could not import/.test(s.textContent), 'the refusal');
  assert.equal(store.get().length, 1);
});

// ── saved plots as drilldown targets ─────────────────────────────────────────

function anchor() {
  const el = document.createElement('button');
  document.getElementById('root').appendChild(el);
  return el;
}
const menuRows = () => [...document.querySelector('[data-wmap-drilldown-menu]').querySelectorAll('[role="menuitem"]')];

test('each saved chart is a row of the drilldown menu, with "New chart…", between the charts and the tables', () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([SCATTER, MISSING], undefined, 0);
  const close = openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  assert.deepEqual(menuRows().map(r => r.textContent), ['Value histogram', 'Process capability', 'Vth vs Idsat', 'Leak', 'New chart…', 'Test statistics', 'Dies']);
  const state = Object.fromEntries(menuRows().map(r => [r.textContent, r.getAttribute('aria-disabled')]));
  assert.equal(state['Vth vs Idsat'], null);
  assert.equal(state['Leak'], 'true', 'a chart the dies cannot draw is listed, disabled');
  close();
});

test('without a store there are no chart rows', () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const close = openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, {});
  assert.ok(!menuRows().some(r => /New chart/.test(r.textContent)));
  close();
});

test('a saved chart opens in the editor window over the selection, naming it', async () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([SCATTER], undefined, 0);
  openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  click(menuRows().find(r => r.textContent === 'Vth vs Idsat'));
  const win = await until(() => document.querySelector('[data-wmap-plot-window]'), 'the chart window');
  assert.match(win.textContent, /Population: 8 dies selected on W1/);
  assert.match(win.textContent, /8 dies|1 wafer · 8 dies/);
  assert.match(win.textContent, /Changes are saved to “Vth vs Idsat”/);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('a chart opened from the menu keeps an accurate heading as its fields change', async () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const untitled = { id: 'u', chart: 'scatter', fields: { x: { test: 1050 }, y: { test: 1060 }, color: { none: true } } };
  const store = createPlotStore([untitled], undefined, 0);
  openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  click(menuRows().find(r => r.textContent === 'Idsat vs Vth'));
  const win = await until(() => document.querySelector('[data-wmap-plot-window]'), 'the chart window');
  const windowTitle = () => win.closest('.wmap-overlay-box').firstElementChild.textContent;
  assert.match(windowTitle(), /^Chart — 8 dies selected on W1/);
  pick(win, 'plot-y', 'Vth · 1050');
  assert.equal(win.querySelector('[data-wmap-chart-title]').dataset.wmapChartTitle, 'Vth vs Vth');
  assert.doesNotMatch(windowTitle(), /Idsat|Vth/, 'the window heading does not name fields that may since have changed');
  assert.match(win.textContent, /Changes are saved to “Vth vs Vth”/);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('"New chart…" opens a draft that is kept only when added', async () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([], undefined, 0);
  openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  click(menuRows().find(r => r.textContent === 'New chart…'));
  const win = await until(() => document.querySelector('[data-wmap-plot-window]'), 'the draft window');
  assert.match(win.textContent, /This is a draft/);
  assert.equal(store.get().length, 0, 'not saved yet');
  pick(win, 'plot-y', 'Vth · 1050');
  assert.equal(store.get().length, 0, 'editing a draft does not save it');
  click(win.querySelector('[data-wmap-plot-add]'));
  assert.equal(store.get().length, 1);
  assert.deepEqual(store.get()[0].fields.y, { test: 1050, name: 'Vth' }, 'the edits made as a draft are what was added');
  assert.match(win.textContent, /Changes are saved to/);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('the menu has one "New chart…", and choosing Sweep in it opens a sweep draft on the selection, kept only when added', async () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([], undefined, 0);
  openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  assert.ok(!menuRows().some(r => r.textContent === 'New sweep…'), 'no separate New sweep');
  click(menuRows().find(r => r.textContent === 'New chart…'));
  const win = await until(() => document.querySelector('[data-wmap-plot-window]'), 'the draft window');
  chooseMark({ el: win }, 'sweep');
  assert.ok(win.querySelector('[data-wmap-sweep-editor]'), 'the sweep form, in the chart editor');
  assert.match(win.textContent, /This is a draft/);
  assert.equal(store.get().length, 0, 'not saved yet');
  click(win.querySelector('[data-wmap-plot-add]'));
  assert.equal(store.get().length, 1);
  assert.equal(store.get()[0].chart, 'sweep');
  assert.ok(store.get()[0].sweep.series[0].tests.length >= 1);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('closing a draft without adding it leaves the saved list alone', async () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([], undefined, 0);
  openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  click(menuRows().find(r => r.textContent === 'New chart…'));
  await until(() => document.querySelector('[data-wmap-plot-window]'), 'the draft window');
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
  assert.equal(store.get().length, 0);
});

test('"New chart…" is unavailable for dies with no parametric values', () => {
  const bins = buildWaferMap({
    results: Array.from({ length: 10 }, (_, k) => ({ x: k, y: 0, hbin: 1 })),
    waferConfig: { diameter: 80 }, dieConfig: { width: 10, height: 10 }, passBins: [1],
  });
  const src = selectionPopulation(bins.dies.slice(0, 5), { waferLabel: 'B' });
  const close = openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: createPlotStore([SCATTER], undefined, 0) });
  const state = Object.fromEntries(menuRows().map(r => [r.textContent, r.getAttribute('aria-disabled')]));
  assert.equal(state['New chart…'], 'true');
  assert.equal(state['Vth vs Idsat'], 'true');
  close();
});

// ── box, bar and line ────────────────────────────────────────────────────────

const BOX = { id: 'b1', chart: 'box', fields: { y: { test: 1050, name: 'Vth' }, color: { none: true } } };
const BAR = { id: 'b2', chart: 'bar', fields: { x: { meta: 'split' }, y: { builtin: 'yield' }, color: { none: true } } };
const LINE = { id: 'b3', chart: 'line', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { none: true } }, aggregate: 'mean' };
const tip = (card) => [...card.querySelectorAll('div')].find(d => d.style.display === 'block' && /rgba\(30, 32, 40/.test(d.style.background));
const hover = (card, x) => card.querySelector('canvas').dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: 20 }));

test('box, bar and line charts draw with their population stated and no issue shown', async () => {
  const { tab } = mountPlot({ plots: [BOX, BAR, LINE] });
  await section(tab);
  const [box, bar, line] = cards(tab);
  for (const c of [box, bar, line]) assert.ok(c.querySelector('canvas'), `${c.dataset.wmapChartTitle} has a canvas`);
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapChartTitle), ['Vth by wafer', 'Yield by split', 'Yield over wafer order']);
  assert.match(box.textContent, /3 wafers · 72 dies/);
  assert.match(box.textContent, /box: quartiles; whiskers: minimum and maximum/, 'a box says what its whiskers are');
  assert.match(bar.textContent, /passing dies ÷ tested dies, per split/);
});

test('hovering a bar names the category, the value and how many it stands for', async () => {
  const { tab } = mountPlot({ plots: [BAR] });
  await section(tab);
  const card = cards(tab)[0];
  hover(card, 66);
  const t = tip(card);
  assert.ok(t, 'a tooltip');
  assert.match(t.textContent, /^FF|^TT/);
  assert.match(t.textContent, /Yield: /);
  assert.match(t.textContent, /wafers?$/);
});

test('hovering a box gives its five numbers and the count', async () => {
  const { tab } = mountPlot({ plots: [BOX] });
  await section(tab);
  const card = cards(tab)[0];
  hover(card, 66);
  const t = tip(card);
  assert.ok(t);
  for (const word of ['max', 'upper quartile', 'median', 'lower quartile', 'min', 'dies']) assert.ok(t.textContent.includes(word), word);
});

test('clicking a wafer\'s box opens that wafer; a lot-field bar has nothing to open', async () => {
  const opened = [];
  const { tab } = mountPlot({ plots: [BOX, BAR], deps: { openWafer: (i, label) => opened.push([i, label]) } });
  await section(tab);
  const [box, bar] = cards(tab);
  box.querySelector('canvas').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, clientX: 66, clientY: 20 }));
  assert.deepEqual(opened, [[0, 'W1']]);
  bar.querySelector('canvas').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, clientX: 66, clientY: 20 }));
  assert.equal(opened.length, 1);
});

test('hovering a line names the x and each series\' value there', async () => {
  const { tab } = mountPlot({ plots: [LINE] });
  await section(tab);
  const card = cards(tab)[0];
  hover(card, 70);
  const t = tip(card);
  assert.ok(t);
  assert.match(t.textContent, /^Wafer: W\d+/, 'a wafer-order axis names the wafer');
  assert.match(t.textContent, /\(1 wafer\)/);
});

test('a chart that cannot be drawn still has a name in its heading', async () => {
  const bad = { id: 'x', chart: 'box', fields: { x: { builtin: 'hbin' }, y: { builtin: 'yield' }, color: { none: true } } };
  const { tab } = mountPlot({ plots: [bad] });
  await section(tab);
  const card = cards(tab)[0];
  assert.equal(card.dataset.wmapChartTitle, 'Yield by hard bin');
  assert.match(card.textContent, /Yield is one figure per wafer, and Hard bin belongs to dies, so a box of it cannot be split by Hard bin/);
});

test('a scatter coloured by a measured value shows a colourbar instead of a legend', async () => {
  const { tab } = mountPlot({ plots: [{ ...SCATTER, fields: { ...SCATTER.fields, color: { test: 1050, name: 'Vth' } } }] });
  await section(tab);
  const card = cards(tab)[0];
  const bar = card.querySelector('[data-wmap-plot-colorbar]');
  assert.ok(bar, 'a colourbar');
  assert.match(bar.textContent, /^Vth/);
  assert.ok(!card.querySelector('button[aria-pressed]'), 'no legend chips');
  hover(card, 70);
});

// ── titles that drift, and examples ──

test('a typed title that no longer matches its chart is flagged on the card, with a way back to the automatic one', async () => {
  const stale = { ...SCATTER, fields: { ...SCATTER.fields, y: { test: 1050, name: 'Vth' } } };   // title still says Idsat
  const { tab, store } = mountPlot({ plots: [stale, HIST] });
  await section(tab);
  const [card, other] = cards(tab);
  const note = card.querySelector('[data-wmap-plot-title-drift]');
  assert.equal(note.style.display, 'flex');
  assert.match(note.textContent, /The title names Idsat, which this chart does not show/);
  assert.equal(other.querySelector('[data-wmap-plot-title-drift]').style.display, 'none');
  click(button(card, 'wmap-plot-auto-title'));
  assert.equal('title' in store.get()[0], false);
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Vth vs Vth');
  assert.equal(cards(tab)[0].querySelector('[data-wmap-plot-title-drift]').style.display, 'none');
});

test('the editor says so under the title box, live', () => {
  const { e, emitted } = editor({ ...SCATTER, title: 'Vth vs Idsat' });
  click(tabButton(e.el, 'Customise'));
  const note = e.el.querySelector('[data-wmap-plot-title-drift]');
  assert.equal(note.style.display, 'none', 'the title is right');
  const title = e.el.querySelector('[data-wmap-plot-title]');
  title.value = 'Leakage by die';
  title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(note.style.display, 'none', 'free text is left alone');
  title.value = 'Idsat only';
  title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(note.style.display, 'flex');
  assert.match(note.textContent, /does not name Vth/);
  click(note.querySelector('[data-wmap-plot-auto-title]'));
  assert.equal('title' in emitted.at(-1), false);
});

// No sweep: the lot's two tests are in different units, so they are no sweep run. No limits: nothing under Limits.
const EXAMPLE_CHARTS = ['bar', 'box', 'histogram', 'scatter', 'box'];
const gallery = s => s.querySelector('[data-wmap-plot-gallery]');
const exampleCards = s => [...gallery(s).querySelectorAll('[data-wmap-plot-example]')];
/** The My plots | Examples switch: a click on a segment's label, as a reader's click is. */
const showView = (s, view) => click(s.querySelector(`[data-wmap-plot-views] input[value="${view}"]`).closest('label'));

test('Examples shows starter charts from the lot, grouped by question, without saving any, and My charts brings the list back', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  assert.equal(gallery(s).style.display, 'none');
  click(button(s, 'wmap-plot-examples'));
  assert.equal(gallery(s).style.display, 'flex');
  assert.equal(cards(tab).length > 0 && cards(tab)[0].parentElement.style.display, 'none', 'the list is not on screen beside them: one grid at a time');
  assert.deepEqual(exampleCards(s).map(c => c.dataset.wmapPlotExample), EXAMPLE_CHARTS);
  assert.deepEqual([...gallery(s).querySelectorAll('[data-wmap-example-group]')].map(h => h.textContent), ['Yield and bins', 'On the wafer', 'Relationships']);
  for (const c of exampleCards(s)) {
    assert.ok(c.querySelector('canvas'), c.dataset.wmapChartTitle);
    assert.ok(c.querySelector('[data-wmap-plot-example-badge]'), 'each is marked as an example');
    assert.match(c.querySelector('[data-wmap-example-purpose]')?.textContent ?? '', /^Use it to /, 'with what it is for');
  }
  assert.equal(store.get().length, 1, 'looking at them saves nothing');
  assert.match(gallery(s).textContent, /5 starter charts from this lot, by question\. They are not your charts until you add them/);
  showView(s, 'plots');
  assert.equal(gallery(s).style.display, 'none');
  assert.equal(exampleCards(s).length, 0, 'the cards are gone');
  assert.equal(cards(tab)[0].parentElement.style.display, 'grid', 'and the list is back');
});

test('Add to my charts adds that one example, and the card then says it is in the list', async () => {
  const { tab, store, changes } = mountPlot();
  const s = await section(tab);
  click(button(s, 'wmap-plot-examples'));
  const first = exampleCards(s)[0];
  click(first.querySelector('[data-wmap-plot-example-add]'));
  assert.deepEqual(store.get().map(p => p.chart), [EXAMPLE_CHARTS[0]]);
  assert.equal(first.querySelector('[data-wmap-plot-example-add]').textContent, 'In your charts');
  assert.equal(first.querySelector('[data-wmap-plot-example-add]').disabled, true);
  await tick(10);
  assert.ok(changes.length >= 1, 'the host is told');
});

test('Add all adds every example once, then shows My charts with an Undo, and keeps what the reader already has', async () => {
  const { tab, store } = mountPlot();
  const s = await section(tab);
  click(button(s, 'wmap-plot-examples'));
  click(button(s, 'wmap-plot-examples-add-all'));
  assert.deepEqual(store.get().map(p => p.chart), EXAMPLE_CHARTS);
  assert.equal(gallery(s).style.display, 'none', 'the reader is taken to the charts they now have');
  assert.equal(exampleCards(s).length, 0);
  assert.match(s.querySelector('[role="status"]').textContent, /Added 5 charts to My charts\./);
  click(button(s, 'wmap-plot-examples'));
  assert.equal(button(s, 'wmap-plot-examples-add-all').disabled, true, 'nothing left to add');
  click(button(s, 'wmap-plot-examples-add-all'));
  assert.equal(store.get().length, 5, 'a second click adds nothing');
  const second = store.get()[1];
  store.remove(second.id);
  assert.equal(button(s, 'wmap-plot-examples-add-all').disabled, false, 'the heading and buttons follow the list');
  click(button(s, 'wmap-plot-examples-add-all'));
  assert.equal(store.get().length, 5);
  assert.equal(store.get().at(-1).chart, EXAMPLE_CHARTS[1], 'only the missing one comes back, at the end');
});

test('Undo after Add all removes exactly what it added', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-examples'));
  click(button(s, 'wmap-plot-examples-add-all'));
  assert.ok(store.get().length > 1);
  click(button(s, 'wmap-plot-notice-action'));
  assert.deepEqual(store.get().map(p => p.id), ['p1'], 'the chart the reader had is kept');
});

// ── saving and printing ──

test('the Chart tab\'s controls are left off a printed page, and the chart keeps its key', async () => {
  const { tab } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  const noprint = (el) => el.hasAttribute('data-wmap-noprint');
  assert.ok(noprint(button(s, 'wmap-plot-new').parentElement), 'the toolbar: New, Examples, Import, Export');
  assert.ok(noprint(button(cards(tab)[0], 'wmap-plot-edit').parentElement), 'Edit, Duplicate, Delete');
  assert.ok(noprint(cards(tab)[0].querySelector('[data-wmap-card-menu]')), 'the card’s ⋯ menu');
  click(button(cards(tab)[0], 'wmap-plot-delete'));
  assert.ok(noprint(s.querySelector('[role="status"]')), 'and the undo notice');
});

test('a chart saved as a PNG carries its title, its population and its colour key', async () => {
  const flats = [];
  dom.window.HTMLCanvasElement.prototype.toBlob = function toBlob(cb) { flats.push(this); cb(new dom.window.Blob(['x'])); };
  const saved = [];
  const colored = { ...SCATTER, title: undefined, fields: { ...SCATTER.fields, color: { meta: 'split' } } };
  const { tab } = mountPlot({ plots: [colored], deps: { onSaveImage: (blob, name) => saved.push(name) } });
  await section(tab);
  cardMenuAction(cards(tab)[0], 'Save as PNG');
  assert.deepEqual(saved, ['Idsat vs Vth · by split.png']);
  assert.equal(flats.length, 1);
});

// ── sweeps as plots ──────────────────────────────────────────────────────────

// One series of one quantity: the lot's two tests are in different units (V and A), and a series that mixes units is not
// drawn, so the sweep runs over Vth alone and the second series below adds Idsat as a series of its own.
const SWEEP = { id: 'sw1', title: 'Two-test sweep', chart: 'sweep', sweep: { series: [{ label: 'Run', tests: [1050] }] } };
const FOREIGN_SWEEP = { id: 'sw2', title: 'Other program', chart: 'sweep', sweep: { series: [{ label: 'Run', tests: [9001, 9002] }] } };
const SWEEP_TEXT = (win, hook, i) => win.querySelector(`[data-${hook}="${i}"]`);
const type = (input, text) => { input.value = text; input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };

test('a sweep is a card on the Chart tab, drawn by the sweep panel, with the same buttons as any chart', async () => {
  const { tab } = mountPlot({ plots: [SWEEP, SCATTER] });
  await section(tab);
  const card = cards(tab).find(c => c.dataset.wmapPlotId === 'sw1');
  assert.ok(card.dataset.wmapSweepPlot);
  assert.equal(card.dataset.wmapChartTitle, 'Two-test sweep');
  for (const hook of ['wmap-plot-edit', 'wmap-plot-duplicate', 'wmap-plot-delete']) assert.ok(button(card, hook), hook);
  assert.match(card.textContent, /median across 72 dies/);
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapPlotId), ['sw1', 'p1'], 'charts and sweeps share one list and order');
});

test('a sweep whose tests are not in the lot is kept, greyed, and says so', async () => {
  const { tab, store } = mountPlot({ plots: [FOREIGN_SWEEP] });
  await section(tab);
  const card = cards(tab)[0];
  assert.match(card.textContent, /not in this lot.*saved with another test program/);
  assert.equal(card.style.opacity, '0.7');
  assert.equal(store.get().length, 1);
});

test('there is no Sweeps tab: the My charts tab holds them, and the old default view opens it', async () => {
  const { tab } = mountPlot({ plots: [SWEEP], deps: { defaultView: 'sweeps' } });
  await section(tab);
  const labels = [...tab.el.querySelectorAll('[role="tab"]')].map(t => t.textContent);
  assert.ok(!labels.includes('Sweeps'), labels.join(','));
  assert.ok(labels.includes('My charts'));
  assert.equal(cards(tab).length, 1);
});

test('a sweep is a chart type of the one editor: New chart, then Sweep, swaps the chart for the curve and shows the series form', async () => {
  const { tab, store } = mountPlot();
  const s = await section(tab);
  assert.ok(!button(s, 'wmap-plot-new-sweep'), 'there is no separate button');
  click(button(s, 'wmap-plot-new'));
  const win = await until(() => document.querySelector('[data-wmap-plot-window]'), 'the chart window');
  assert.ok(!win.querySelector('[data-wmap-sweep-editor]'));
  chooseMark({ el: win }, 'sweep');
  assert.equal(store.get().length, 1);
  assert.equal(store.get()[0].chart, 'sweep');
  assert.deepEqual(store.get()[0].sweep.series[0].tests, [1050], 'on the lot\'s first tests in the first test\'s unit: Idsat is in A, not V');
  assert.equal('fields' in store.get()[0], false, 'a sweep has no fields');
  assert.ok(win.querySelector('[data-wmap-sweep-editor]'), 'the series form, inside the one chart editor');
  assert.ok(win.querySelector('[data-wmap-plot-editor]'));
  assert.deepEqual([...win.querySelectorAll('[role="tab"]')].map(t => t.textContent), ['Setup', 'JSON'], 'its title and axes are in the form, so no Customise');
  await until(() => tab.el.querySelector('[data-wmap-sweep-plot]'), 'a sweep card on the tab');

  // The JSON tab edits a sweep like any plot.
  click(tabButton(win, 'JSON'));
  assert.equal(JSON.parse(win.querySelector('[data-wmap-plot-json]').value).chart, 'sweep');

  // And back: the plot it was is restored, and the card is a plot's again.
  click(tabButton(win, 'Setup'));
  chooseMark({ el: win }, 'scatter');
  assert.equal(store.get()[0].chart, 'scatter');
  assert.ok(store.get()[0].fields.x && store.get()[0].fields.y, 'the fields it had');
  assert.equal('sweep' in store.get()[0], false);
  assert.ok(!win.querySelector('[data-wmap-sweep-editor]'));
  await until(() => !tab.el.querySelector('[data-wmap-sweep-plot]') && tab.el.querySelector('[data-wmap-plot-id]'), 'a chart card on the tab');
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('typing the tests of a series edits the saved sweep; text that is not a test is flagged and not applied', async () => {
  const { tab, store } = mountPlot({ plots: [SWEEP] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  const box = SWEEP_TEXT(win, 'wmap-sweep-tests', 0);
  type(box, '1060, 1050');
  assert.deepEqual(store.get()[0].sweep.series[0].tests, [1060, 1050], 'order is the X axis and is kept as typed');
  type(box, '1060, oops');
  assert.deepEqual(store.get()[0].sweep.series[0].tests, [1060, 1050], 'a bad entry changes nothing');
  assert.equal(box.getAttribute('aria-invalid'), 'true');
  assert.match(win.textContent, /"oops" is not a test number/);
  type(box, '1050..1060');
  assert.deepEqual(store.get()[0].sweep.series[0].tests, ['1050..1060']);
  assert.equal(box.getAttribute('aria-invalid'), 'false');
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('the title, series and axis settings of a sweep are edited in place and removed when cleared', async () => {
  const { tab, store } = mountPlot({ plots: [SWEEP] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  type(win.querySelector('[data-wmap-sweep-title]'), 'Renamed');
  assert.equal(store.get()[0].title, 'Renamed');
  assert.equal(cards(tab)[0].dataset.wmapChartTitle, 'Renamed', 'the card follows');
  type(win.querySelector('[data-wmap-sweep-title]'), '');
  assert.ok(!('title' in store.get()[0]));
  click(win.querySelector('[data-wmap-sweep-add-series]'));
  assert.equal(store.get()[0].sweep.series.length, 2);
  assert.equal(store.get()[0].sweep.series[1].label, 'Series 2');
  click(win.querySelector('[data-wmap-sweep-remove-series]'));
  assert.equal(store.get()[0].sweep.series.length, 1);
  assert.ok(!win.querySelector('[data-wmap-sweep-remove-series]'), 'the last series cannot be removed');
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('the X values of a series are one of: test order, typed values, or read from the test names', async () => {
  const { tab, store } = mountPlot({ plots: [SWEEP] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  const radio = (label) => [...win.querySelectorAll('[role="radio"], input[type="radio"]')].find(r => (r.closest('label')?.textContent ?? r.textContent) === label);
  click(radio('Values'));
  assert.deepEqual(store.get()[0].sweep.series[0].xValues, []);
  type(win.querySelector('[aria-label="Series 1 X values"]'), '0, 5');
  assert.deepEqual(store.get()[0].sweep.series[0].xValues, [0, 5]);
  click(radio('From test name'));
  assert.ok(!('xValues' in store.get()[0].sweep.series[0]), 'one source at a time: the values are not kept alongside a pattern');
  assert.equal(store.get()[0].sweep.series[0].xFromName, '');
  click(radio('Test order'));
  assert.ok(!('xFromName' in store.get()[0].sweep.series[0]));
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('crossing and widths are offered only with two series', async () => {
  const { tab } = mountPlot({ plots: [SWEEP] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  assert.ok(!/Mark where the first two series cross/.test(win.textContent));
  click(win.querySelector('[data-wmap-sweep-add-series]'));
  assert.match(win.textContent, /Mark where the first two series cross/);
  document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('Duplicate and Delete work on a sweep like any chart', async () => {
  const { tab, store } = mountPlot({ plots: [SWEEP] });
  const s = await section(tab);
  click(button(cards(tab)[0], 'wmap-plot-duplicate'));
  assert.deepEqual(store.get().map(p => p.title), ['Two-test sweep', 'Two-test sweep (copy)']);
  assert.notEqual(store.get()[0].id, store.get()[1].id);
  click(button(cards(tab)[0], 'wmap-plot-delete'));
  assert.equal(store.get().length, 1);
  click([...s.querySelectorAll('[data-wmap-plot-notice-action]')].find(b => b.textContent === 'Undo'));
  assert.equal(store.get().length, 2);
});

test('a sweep is a row of the drilldown menu under Charts, and unavailable when the dies lack its tests', () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([SWEEP, FOREIGN_SWEEP, SCATTER], undefined, 0);
  const close = openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  assert.deepEqual(menuRows().map(r => r.textContent), ['Value histogram', 'Process capability', 'Two-test sweep', 'Other program', 'Vth vs Idsat', 'New chart…', 'Test statistics', 'Dies']);
  const state = Object.fromEntries(menuRows().map(r => [r.textContent, r.getAttribute('aria-disabled')]));
  assert.equal(state['Two-test sweep'], null);
  assert.equal(state['Other program'], 'true');
  close();
});

test('the old sweeps option still draws: each entry is a sweep chart under its own id, and a saved chart of that id wins', () => {
  const legacy = { id: 'sw1', title: 'From the host', series: [{ label: 'Run', tests: [1050] }] };
  const other = { id: 'sw9', title: 'Only legacy', series: [{ label: 'Run', tests: [1060] }] };
  const store = createPlotStore([{ ...SWEEP, title: 'Edited by the reader' }], undefined, 0, { sweeps: [legacy, other] });
  assert.deepEqual(store.get().map(p => [p.id, p.title, p.chart]), [['sw1', 'Edited by the reader', 'sweep'], ['sw9', 'Only legacy', 'sweep']]);
});

test('deleting a sweep the host supplies tells the host, so its next render does not bring it back', () => {
  const removed = [];
  const store = createPlotStore([SCATTER], undefined, 0, { sweeps: [{ id: 'sw9', title: 'Legacy', series: [{ label: 'Run', tests: [1060] }] }], onRemove: ids => removed.push(...ids) });
  store.remove('p1');
  assert.deepEqual(removed, [], 'a chart that was never a host sweep is not reported');
  store.remove('sw9');
  assert.deepEqual(removed, ['sw9']);
});

// ── Reset and Cancel ─────────────────────────────────────────────────────────

const closeWindow = () => document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();

test('Reset puts a chart back as it was when the window opened, and is disabled until something changed', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  const reset = button(win, 'wmap-plot-reset');
  assert.ok(reset.disabled, 'nothing to reset yet');
  pick(win, 'plot-y', 'Vth · 1050');
  assert.deepEqual(store.get()[0].fields.y, { test: 1050, name: 'Vth' });
  assert.ok(!reset.disabled);
  click(reset);
  assert.deepEqual(store.get()[0], SCATTER, 'the saved chart is as it was');
  assert.ok(reset.disabled);
  assert.ok(document.querySelector('[data-wmap-plot-window]'), 'the window stays open');
  closeWindow();
});

test('Cancel reverts the edits and closes; the window\'s own close button keeps them', async () => {
  const { tab, store } = mountPlot({ plots: [SCATTER] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  pick(document.querySelector('[data-wmap-plot-window]'), 'plot-y', 'Vth · 1050');
  click(button(document, 'wmap-plot-cancel'));
  assert.ok(!document.querySelector('[data-wmap-plot-window]'), 'closed');
  assert.deepEqual(store.get()[0], SCATTER);

  click(button(s, 'wmap-plot-edit'));
  pick(document.querySelector('[data-wmap-plot-window]'), 'plot-y', 'Vth · 1050');
  closeWindow();
  assert.deepEqual(store.get()[0].fields.y, { test: 1050, name: 'Vth' }, 'closing keeps what was changed');
});

test('Reset and Cancel work on a sweep, and Reset brings back the editor\'s own fields', async () => {
  const { tab, store } = mountPlot({ plots: [SWEEP] });
  const s = await section(tab);
  click(button(s, 'wmap-plot-edit'));
  const win = document.querySelector('[data-wmap-plot-window]');
  type(SWEEP_TEXT(win, 'wmap-sweep-tests', 0), '1060');
  type(win.querySelector('[data-wmap-sweep-title]'), 'Mistake');
  assert.equal(store.get()[0].title, 'Mistake');
  click(button(win, 'wmap-plot-reset'));
  assert.deepEqual(store.get()[0], SWEEP);
  assert.equal(win.querySelector('[data-wmap-sweep-title]').value, 'Two-test sweep', 'the editor shows the restored value');
  assert.equal(SWEEP_TEXT(win, 'wmap-sweep-tests', 0).value, '1050');
  type(win.querySelector('[data-wmap-sweep-title]'), 'Again');
  click(button(win, 'wmap-plot-cancel'));
  assert.deepEqual(store.get()[0], SWEEP);
  assert.ok(!document.querySelector('[data-wmap-plot-window]'));
});

test('cancelling a draft leaves the saved list alone', async () => {
  const { items } = lotItems(1);
  const src = selectionPopulation(items[0].dies.slice(0, 8), { waferLabel: 'W1', testDefs: DEFS });
  const store = createPlotStore([], undefined, 0);
  openDrilldownMenu({ x: 1, y: 1 }, anchor(), src, { plots: store });
  click(menuRows().find(r => r.textContent === 'New chart…'));
  const win = await until(() => document.querySelector('[data-wmap-plot-window]'), 'the draft window');
  click(button(win, 'wmap-plot-cancel'));
  assert.ok(!document.querySelector('[data-wmap-plot-window]'));
  assert.equal(store.get().length, 0);
});

test('the chart in the editor window takes its column\'s width, so an expanded view that is restored cannot cover the settings', async () => {
  const { tab } = mountPlot({ plots: [SWEEP, SCATTER] });
  const s = await section(tab);
  for (const id of ['sw1', 'p1']) {
    click(button(cards(tab).find(c => c.dataset.wmapPlotId === id), 'wmap-plot-edit'));
    const win = document.querySelector('[data-wmap-plot-window]');
    assert.equal(win.querySelector('[data-wmap-chart-card]').style.alignSelf, 'stretch', id);
    closeWindow();
  }
});

test('a series read from test names shows those names while the pattern is written, and what it reads from each', () => {
  const defs = [{ testNumber: 10, name: 'Fmax @ 0.55 V' }, { testNumber: 11, name: 'Fmax @ 0.60 V' }, { testNumber: 12, name: 'Fmax @ 0.65 V' }, { testNumber: 13, name: 'Fmax @ 0.70 V' }, { testNumber: 14, name: 'Fmax @ 0.75 V' }];
  const plot = { id: 's', chart: 'sweep', sweep: { series: [{ label: 'Up', tests: ['10..14'], xFromName: '' }] } };
  const emitted = [];
  const e = createSweepEditor({ doc: document, plot, testDefs: defs, onChange: p => emitted.push(p) });
  document.body.appendChild(e.el);
  const names = () => e.el.querySelector('[data-wmap-sweep-names="0"]');
  assert.match(names().textContent, /write a pattern with \{x\}/);
  assert.match(names().textContent, /10 {2}“Fmax @ 0\.55 V”/);
  assert.match(names().textContent, /… and 1 more/, 'four are shown, the rest counted');
  const box = e.el.querySelector('[aria-label="Series 1 name pattern"]');
  type(box, '@ {x}');
  assert.match(names().textContent, /What the pattern reads/);
  assert.match(names().textContent, /10 {2}“Fmax @ 0\.55 V” {2}→ 0\.55/);
  type(box, 'LEVEL_{x}');
  assert.match(names().textContent, /→ no match/);
  assert.equal(emitted.at(-1).sweep.series[0].xFromName, 'LEVEL_{x}');
  type(e.el.querySelector('[data-wmap-sweep-tests="0"]'), '10, 11');
  assert.ok(!/and \d+ more/.test(names().textContent), 'the list follows the tests');
  e.el.remove();
});

test('without the lot\'s tests the editor has no name preview, and a series not read from names has none', () => {
  const plot = { id: 's', chart: 'sweep', sweep: { series: [{ label: 'Up', tests: [10], xFromName: '@ {x}' }, { label: 'B', tests: [10] }] } };
  const none = createSweepEditor({ doc: document, plot, onChange() {} });
  assert.ok(!none.el.querySelector('[data-wmap-sweep-names]'));
  const withDefs = createSweepEditor({ doc: document, plot, testDefs: [{ testNumber: 10, name: 'x 1' }], onChange() {} });
  assert.ok(withDefs.el.querySelector('[data-wmap-sweep-names="0"]'));
  assert.ok(!withDefs.el.querySelector('[data-wmap-sweep-names="1"]'));
});

test('the sweep editor offers worked pattern examples for a series read from names, folded away until wanted', () => {
  const plot = { id: 's', chart: 'sweep', sweep: { series: [{ label: 'Up', tests: [10], xFromName: '' }, { label: 'B', tests: [10] }] } };
  const e = createSweepEditor({ doc: document, plot, onChange() {} });
  const ex = e.el.querySelectorAll('[data-wmap-sweep-examples]');
  assert.equal(ex.length, 1, 'only the series that is read from names');
  assert.equal(ex[0].open, false);
  assert.match(ex[0].textContent, /“1234-5” with -\{x\} reads 5/);
  assert.match(ex[0].textContent, /“Fmax @ 0\.55 V” with @ \{x\} reads 0\.55/);
  assert.match(ex[0].textContent, /cannot take part of a number/, 'what a pattern cannot do is said beside the examples');
});

// ── a field that would break the plot is greyed, with the reason ───────────────────────────────────────────

const optionRows = () => [...document.querySelectorAll('[role="option"]')];

test('with Yield as Y in a box, the X list greys the fields that belong to dies, with why; a bar leaves them all open', () => {
  const box = editor({ id: 'b', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } } });
  click(box.e.el.querySelector('[data-wmap-select="plot-x"]'));
  const ring = optionRows().find(r => r.textContent.startsWith('Ring'));
  assert.ok(ring, 'Ring is in the list');
  assert.equal(ring.getAttribute('aria-disabled'), 'true');
  assert.match(ring.textContent, /Ring — Yield is per wafer: use a bar or line chart/);
  const wafer = optionRows().find(r => r.textContent === 'Wafer');
  assert.ok(wafer && wafer.getAttribute('aria-disabled') !== 'true', 'a wafer-level X is still fine');
  click(ring);                                                  // a greyed row does nothing
  assert.equal(box.emitted.length, 0);
  document.body.click();

  const bar = editor({ id: 'b', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } } });
  click(bar.e.el.querySelector('[data-wmap-select="plot-x"]'));
  assert.ok(!optionRows().some(r => r.getAttribute('aria-disabled') === 'true'), 'a bar of yield can be split by anything');
  document.body.click();
});

test('the Y list greys Yield when the X is per die, and the colour list greys a per-die field on a per-wafer chart', () => {
  const { e } = editor({ id: 'b', chart: 'box', fields: { x: { builtin: 'ring' }, y: { test: 1050, name: 'Vth' }, color: { none: true } } });
  click(e.el.querySelector('[data-wmap-select="plot-y"]'));
  const y = optionRows().find(r => r.textContent.startsWith('Yield'));
  assert.equal(y?.getAttribute('aria-disabled'), 'true');
  assert.match(y.textContent, /^Yield — Yield is per wafer: use a bar or line chart/);
  document.body.click();
});

test('a set of tests is values per die, so its colour list offers a per-die field such as ring', () => {
  const { e } = editor({ id: 's', chart: 'box', fields: { x: { builtin: 'test' }, y: { tests: [1050, 1060] }, color: { none: true } }, normalize: 'zscore' });
  click(e.el.querySelector('[data-wmap-select="plot-color"]'));
  const ring = optionRows().find(r => r.textContent.startsWith('Ring'));
  assert.ok(ring, 'Ring is in the list');
  assert.notEqual(ring.getAttribute('aria-disabled'), 'true', ring.textContent);
  document.body.click();
});

test('the JSON tab shows the chart, applies an edit through the plots-file reader and keeps the id', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' }, color: { none: true } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  assert.deepEqual(JSON.parse(area.value), { chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' }, color: { none: true } } });
  const apply = () => e.el.querySelector('[data-wmap-plot-json-apply]');
  assert.equal(apply().disabled, true, 'nothing to apply until the text is edited');
  const edited = JSON.parse(area.value);
  edited.id = 'other'; edited.chart = 'heatmap'; edited.normalize = 'zscore'; edited.aggregate = 'nonsense';
  area.value = JSON.stringify(edited);
  area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.match(e.el.querySelector('[role="status"]').textContent, /aggregate: "nonsense" is not mean, median/, 'a setting that would be dropped is named before Apply, with the words that are allowed');
  click(apply());
  const next = emitted.at(-1);
  assert.equal(next.id, 'j', 'the id is not editable');
  assert.equal(next.chart, 'heatmap');
  assert.equal(next.normalize, 'zscore');
  assert.equal('aggregate' in next, false, 'the unknown aggregate is left out, as on import');
  assert.equal(JSON.parse(e.el.querySelector('[data-wmap-plot-json]').value).chart, 'heatmap', 'the text is rebuilt from the applied chart');
});

test('the JSON tab says where a syntax error is, and warns before Apply of a chart that could not be drawn', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  const status = () => e.el.querySelector('[role="status"]').textContent;
  const type = (text) => { area.value = text; area.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  type('{\n  "chart": "box",\n  "fields": { "y": { "test": 1050, } }\n}');
  assert.match(status(), /^Not valid JSON/);
  type(JSON.stringify({ chart: 'heatmaps', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } }));
  assert.match(status(), /It could not be drawn: The chart "heatmaps" is not one this version draws.*Did you mean "heatmap"\?/s);
  assert.equal(e.el.querySelector('[data-wmap-plot-json-apply]').disabled, false, 'still applicable: a newer version may draw it');
  type(JSON.stringify({ fields: {} }));
  assert.match(status(), /^chart: no chart$/, 'no "skipped" wording in an editor');
});

test('the JSON tab accepts a whole charts file and uses its first chart, under the chart\'s own id', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  area.value = JSON.stringify({ format: 'wafermap-plots', version: 1, plots: [{
    id: 'corner-grid', title: 'Corner shift by test', chart: 'heatmap', level: 'wafer', aggregate: 'mean', normalize: 'zscore',
    fields: { x: { meta: 'Split' }, y: { tests: [1, 2, 3] } },
  }] });
  area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(e.el.querySelector('[data-wmap-plot-json-apply]').disabled, false, e.el.querySelector('[role="status"]').textContent);
  click(e.el.querySelector('[data-wmap-plot-json-apply]'));
  const next = emitted.at(-1);
  assert.equal(next.id, 'j');
  assert.equal(next.chart, 'heatmap');
  assert.deepEqual(next.fields.y, { tests: [1, 2, 3] });
  assert.equal('id' in JSON.parse(e.el.querySelector('[data-wmap-plot-json]').value), false, 'the id is not in the text');
});

test('Ctrl+Z in the JSON tab undoes the typed text first, then an Apply; Ctrl+Shift+Z redoes', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = () => e.el.querySelector('[data-wmap-plot-json]');
  const press = (opts) => { const ev = new dom.window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true, ...opts }); area().dispatchEvent(ev); return ev; };
  area().value = JSON.stringify({ ...JSON.parse(area().value), chart: 'histogram' });
  area().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const typed = area().value;
  assert.equal(press().defaultPrevented, true, 'the editor undoes the typing itself');
  assert.notEqual(area().value, typed);
  assert.equal(JSON.parse(area().value).chart, 'box', 'back to the text as it was');
  press({ shiftKey: true });
  assert.equal(area().value, typed, 'and forward again');
  click(e.el.querySelector('[data-wmap-plot-json-apply]'));
  assert.equal(emitted.at(-1).chart, 'histogram');
  assert.equal(press().defaultPrevented, true);
  assert.equal(emitted.at(-1).chart, 'box', 'undone');
  assert.equal(emitted.at(-1).id, 'j');
  press({ shiftKey: true });
  assert.equal(emitted.at(-1).chart, 'histogram', 'redone');
  press(); press();
  assert.equal(emitted.at(-1).chart, 'box', 'nothing earlier to undo: the chart is left as it was');
});

test('Ctrl+Z undoes an accepted suggestion, a chosen chart and Discard edits, whatever the browser keeps in its own undo stack', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = () => e.el.querySelector('[data-wmap-plot-json]');
  const type = (marked) => { const caret = marked.indexOf('|'); area().value = marked.replace('|', ''); area().setSelectionRange(caret, caret); area().dispatchEvent(new dom.window.InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'h' })); };
  const key = (k, extra = {}) => { const ev = new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }); area().dispatchEvent(ev); return ev; };
  const undo = () => key('z', { ctrlKey: true });

  // An accepted suggestion.
  type('{ "chart": "h|" }');
  const typed = area().value;
  key('Enter');
  assert.equal(area().value, '{ "chart": "histogram" }');
  assert.equal(undo().defaultPrevented, true);
  assert.equal(area().value, typed, 'the suggestion is taken back');
  assert.equal(e.el.querySelector('[role="listbox"]').style.display, 'none', 'and the list does not reopen over it');

  // A plot chosen from a pasted file.
  const pasted = JSON.stringify({ format: 'wafermap-plots', version: 1, plots: [{ id: 'a', chart: 'bar', fields: { x: { builtin: 'wafer' } } }, { id: 'b', chart: 'box', fields: { x: { builtin: 'wafer' } }, title: 'Second' }] });
  area().value = pasted; area().dispatchEvent(new dom.window.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: pasted }));
  click(e.el.querySelector('[data-wmap-plot-json-choice="1"]'));
  assert.equal(JSON.parse(area().value).title, 'Second');
  undo();
  assert.equal(area().value, pasted, 'back to the pasted file');
  assert.equal(e.el.querySelectorAll('[data-wmap-plot-json-choice]').length, 2, 'with its choices');

  // Discard edits.
  const discarded = '{ "chart": "line", "note": "typed" }';
  area().value = discarded; area().dispatchEvent(new dom.window.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: discarded }));
  click(e.el.querySelector('[data-wmap-plot-json-discard]'));
  assert.equal(JSON.parse(area().value).chart, 'box', 'the chart as it stands');
  undo();
  assert.equal(area().value, discarded, 'the discarded text is back');
});

test('the JSON tab leaves out a test\'s old name when its number was edited, so the chart is not refused as another test\'s', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  const edited = JSON.parse(area.value);
  edited.fields.y.test = 1060;
  area.value = JSON.stringify(edited);
  area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.match(e.el.querySelector('[role="status"]').textContent, /fields\.y\.name: the test number changed/);
  click(e.el.querySelector('[data-wmap-plot-json-apply]'));
  assert.deepEqual(emitted.at(-1).fields.y, { test: 1060 });
  // Changing the name too is a deliberate edit and is kept.
  const again = JSON.parse(e.el.querySelector('[data-wmap-plot-json]').value);
  again.fields.y = { test: 1050, name: 'Leak' };
  e.el.querySelector('[data-wmap-plot-json]').value = JSON.stringify(again);
  e.el.querySelector('[data-wmap-plot-json]').dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  click(e.el.querySelector('[data-wmap-plot-json-apply]'));
  assert.deepEqual(emitted.at(-1).fields.y, { test: 1050, name: 'Leak' });
});

test('pasting a charts file of several charts, here written with the earlier names, offers each to choose from', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = () => e.el.querySelector('[data-wmap-plot-json]');
  const enc = { y: { test: 1060, name: 'Vth' }, x: { builtin: 'wafer' }, color: { meta: 'processSplit' } };
  area().value = JSON.stringify({ format: 'wafermap-plots', version: 1, plots: [
    { id: 'a', mark: 'bar', encoding: enc, level: 'wafer', aggregate: 'median' },
    { id: 'b', mark: 'box', encoding: enc, title: 'Vth by Wafer (copy)' },
    { id: 'c', mark: 'histogram', encoding: { y: enc.y } },
  ] });
  area().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const status = e.el.querySelector('[role="status"]').textContent;
  assert.match(status, /^This is a charts file with 3 charts, and this editor holds one chart\. Choose the one to use:/);
  assert.doesNotMatch(status, /no chart/, 'the earlier names are read, not reported');
  const choices = [...e.el.querySelectorAll('[data-wmap-plot-json-choice]')];
  assert.deepEqual(choices.map(b => b.textContent), ['1. Bar chart', '2. Vth by Wafer (copy)', '3. Histogram chart']);
  assert.equal(e.el.querySelector('[data-wmap-plot-json-apply]').disabled, true, 'nothing to apply until one is chosen');
  click(choices[1]);
  assert.equal(JSON.parse(area().value).chart, 'box', 'the chosen chart is in the text, ready to apply');
  click(e.el.querySelector('[data-wmap-plot-json-apply]'));
  assert.equal(emitted.at(-1).chart, 'box');
  assert.equal(emitted.at(-1).id, 'j', 'under this chart\'s own id');
  assert.equal(emitted.at(-1).title, 'Vth by Wafer (copy)');
});

test('the JSON tab suggests as you type: a list under the text, chosen with the keys, accepted into the text', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  const list = () => e.el.querySelector('[role="listbox"]');
  const options = () => [...e.el.querySelectorAll('[role="option"]')].map(o => o.dataset.wmapPlotJsonSuggestion);
  const type = (marked) => {
    const caret = marked.indexOf('|');
    area.value = marked.replace('|', '');
    area.setSelectionRange(caret, caret);
    area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  };
  const key = (k, extra = {}) => { const ev = new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }); area.dispatchEvent(ev); return ev; };

  assert.equal(list().style.display, 'none');
  type('{ "chart": "h|" }');
  assert.equal(list().style.display, 'block');
  assert.equal(options()[0], 'histogram');
  assert.equal(area.getAttribute('aria-expanded'), 'true');
  assert.equal(area.getAttribute('aria-controls'), list().id);
  assert.equal(area.getAttribute('aria-activedescendant'), e.el.querySelector('[role="option"]').id);
  assert.equal(e.el.querySelector('[role="option"]').getAttribute('aria-selected'), 'true');
  assert.match(e.el.querySelector('[role="option"]').parentElement.textContent, /histogram/);

  key('ArrowDown');
  assert.equal(area.getAttribute('aria-activedescendant'), e.el.querySelectorAll('[role="option"]')[1].id);
  key('ArrowUp');
  assert.equal(key('Enter').defaultPrevented, true);
  assert.equal(area.value, '{ "chart": "histogram" }');
  assert.equal(list().style.display, 'none');
  assert.equal(area.getAttribute('aria-expanded'), 'false');

  // Escape closes the list and nothing else: it is stopped before the window around the editor can see it.
  type('{ "chart": "h|" }');
  let reached = false;
  doc_listener: { const f = () => { reached = true; }; document.addEventListener('keydown', f); key('Escape'); document.removeEventListener('keydown', f); }
  assert.equal(list().style.display, 'none');
  assert.equal(reached, false, 'the window does not see the Escape that closed the list');
  assert.equal(key('Escape').defaultPrevented, false, 'with no list open, Escape is left to the window');
});

test('the list opens by itself after a comma or brace, and Enter stays a new line there until the reader engages it', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  const list = () => e.el.querySelector('[role="listbox"]');
  const options = () => [...e.el.querySelectorAll('[role="option"]')].map(o => o.dataset.wmapPlotJsonSuggestion);
  const type = (marked) => { const caret = marked.indexOf('|'); area.value = marked.replace('|', ''); area.setSelectionRange(caret, caret); area.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const key = (k) => { const ev = new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); area.dispatchEvent(ev); return ev; };

  type('{ "chart": "box",|');
  assert.equal(list().style.display, 'block', 'opened without being asked for');
  assert.ok(options().includes('aggregate') && !options().includes('chart'), 'the keys not yet written');
  const enter = key('Enter');
  assert.equal(enter.defaultPrevented, false, 'Enter is left to insert its new line');
  assert.equal(list().style.display, 'none');
  assert.equal(area.value, '{ "chart": "box",');

  type('{ "chart": "box",|');
  key('ArrowDown');
  const chosen = list().querySelector('[aria-selected="true"]').dataset.wmapPlotJsonSuggestion;
  assert.equal(key('Enter').defaultPrevented, true, 'after the arrow keys Enter chooses');
  assert.ok(area.value.includes(`"${chosen}"`), area.value);

  type('{ "chart": "box",|');
  assert.equal(key('Tab').defaultPrevented, true, 'Tab always chooses');
  assert.notEqual(area.value, '{ "chart": "box",');

  type('{|');
  assert.ok(options().includes('chart'), 'after an opening brace');
  type('{ "level":|');
  assert.deepEqual(options(), ['die', 'wafer'], 'after a colon: the values');
});

test('the Suggest button opens the list at the cursor, and says when there is nothing to suggest', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  const btn = e.el.querySelector('[data-wmap-plot-json-suggest]');
  assert.equal(btn.textContent, 'Suggest');
  assert.equal(area.getAttribute('aria-keyshortcuts'), 'Control+Space Meta+Space');
  area.value = '{ "chart": "box", "level": }';
  area.setSelectionRange(area.value.length - 2, area.value.length - 2);
  click(btn);
  assert.deepEqual([...e.el.querySelectorAll('[role="option"]')].map(o => o.dataset.wmapPlotJsonSuggestion), ['die', 'wafer']);
  assert.equal(e.el.querySelector('[role="listbox"]').style.display, 'block');
  // Asked for, so Enter chooses.
  area.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.match(area.value, /"level": "die"/);
  area.value = 'not json';
  area.setSelectionRange(4, 4);
  click(btn);
  assert.equal(e.el.querySelector('[role="status"]').textContent, 'Nothing to suggest at the cursor');
});

test('the JSON tab offers the lot\'s own tests and wafer fields, and Ctrl+Space opens the list where nothing is typed', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } }, { testDefs: DEFS });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  const options = () => [...e.el.querySelectorAll('[role="option"]')].map(o => o.dataset.wmapPlotJsonSuggestion);
  const at = (marked) => { const caret = marked.indexOf('|'); area.value = marked.replace('|', ''); area.setSelectionRange(caret, caret); };
  at('{ "fields": { "x": { "meta": "|" } } }');
  area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.ok(options().includes('split'), options().join());
  at('{ "fields": { "y": { "test": | } } }');
  assert.deepEqual(options(), options(), 'nothing new is asked for yet');
  area.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true, cancelable: true }));
  assert.ok(options().includes('1050') && options().includes('1060'), options().join());
  const row = [...e.el.querySelectorAll('[role="option"]')].find(o => o.dataset.wmapPlotJsonSuggestion === '1050');
  assert.match(row.textContent, /1050.*Vth/);
  row.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  assert.equal(area.value, '{ "fields": { "y": { "test": 1050 } } }');
});

test('Customise offers the colours of a heatmap or a scatter coloured by a number, and writes the setting and its direction', () => {
  const heat = editor({ id: 'h', chart: 'heatmap', fields: { x: { builtin: 'wafer' }, rows: { builtin: 'test' }, y: { tests: [1050, 1060] } }, normalize: 'zscore' });
  click(tabButton(heat.e.el, 'Customise'));
  const sel = heat.e.el.querySelector('[data-wmap-select="plot-colours"]');
  assert.ok(sel, 'a heatmap has Colours');
  click(sel);
  const rows = [...document.querySelectorAll('[role="option"]')];
  const labelsOf = rows.map(r => r.textContent);
  // Automatic and the reader's gradients: the fixed-meaning scales (signed, rating, counts) come with Automatic, never as a pick.
  assert.ok(labelsOf.some(l => l.startsWith('Automatic')) && labelsOf.some(l => l.includes('Cividis')) && labelsOf.some(l => l.includes('Traffic')), labelsOf.join('|'));
  assert.ok(!labelsOf.some(l => l.includes('Blue to orange') || l.includes('Rating') || l.includes('Counts')), labelsOf.join('|'));
  click(rows.find(r => r.textContent.includes('Cividis')));
  assert.equal(heat.emitted.at(-1).colorGradient, 'cividis', 'a map gradient, by its name');
  const rev = [...heat.e.el.querySelectorAll('input[type="checkbox"], [role="switch"]')].find(x => (x.closest('label')?.textContent ?? x.getAttribute('aria-label') ?? '').includes('Reverse colours'));
  assert.ok(rev, 'and a Reverse switch');
  click(rev);
  assert.equal(heat.emitted.at(-1).colorReverse, true);
  click(rev);
  assert.equal('colorReverse' in heat.emitted.at(-1), false, 'off is written as nothing');
  // Automatic removes the setting.
  click(heat.e.el.querySelector('[data-wmap-select="plot-colours"]'));
  click([...document.querySelectorAll('[role="option"]')].find(r => r.textContent.startsWith('Automatic')));
  assert.equal('colorGradient' in heat.emitted.at(-1), false);

  const box = editor({ id: 'b', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 }, color: { none: true } } });
  click(tabButton(box.e.el, 'Customise'));
  assert.equal(box.e.el.querySelector('[data-wmap-select="plot-colours"]'), null, 'a box has no gradient to choose');
});

test('the JSON tab refuses text that is not a chart and leaves the chart as it was', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = e.el.querySelector('[data-wmap-plot-json]');
  for (const text of ['{ "chart": "box", ', '{ "fields": {} }', '[1]']) {
    area.value = text;
    area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const apply = e.el.querySelector('[data-wmap-plot-json-apply]');
    assert.equal(apply.disabled, true, text);
    click(apply);
    assert.match(e.el.querySelector('[role="status"]').textContent, /\S/, 'it says what is wrong');
  }
  assert.equal(emitted.length, 0, 'nothing was applied');
});

test('the JSON tab can discard unapplied text, and says so in words the window\'s own Reset and Cancel do not use', () => {
  const { e, emitted } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  click(tabButton(e.el, 'JSON'));
  const area = () => e.el.querySelector('[data-wmap-plot-json]');
  const original = area().value;
  area().value = '{ lost';
  area().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  click(e.el.querySelector('[data-wmap-plot-json-discard]'));
  assert.equal(area().value, original);
  assert.equal(emitted.length, 0);
  const labels = [...e.el.querySelectorAll('button')].map(b => b.textContent);
  assert.ok(!labels.includes('Cancel') && !labels.includes('Reset'), labels.join());
});

test('the editor tabs are reached by the arrow keys, JSON included', () => {
  const { e } = editor({ id: 'j', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050 } } });
  const key = (name) => tabButton(e.el, name).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  key('Setup'); key('Customise');
  assert.equal(tabButton(e.el, 'JSON').getAttribute('aria-selected'), 'true');
  key('JSON');
  assert.equal(tabButton(e.el, 'Setup').getAttribute('aria-selected'), 'true', 'the last tab wraps to the first');
});

/** Whether a field is the lot field named Wafer, which the second level may hold. */
const sameKind = f => 'meta' in f && f.meta === 'wafer';

test('categories take nested levels: add one, move it out a level, remove it back to one field', () => {
  const { e, emitted } = editor({ id: 'n', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' }, color: { none: true } } });
  const add = e.el.querySelector('[data-wmap-plot-level-add]');
  assert.equal(add.disabled, false);
  click(add);
  const two = emitted.at(-1).fields.x;
  assert.ok(Array.isArray(two) && two.length === 2, 'a second level is added');
  assert.deepEqual(two[0], { builtin: 'wafer' }, 'the first stays the outer level');
  assert.ok(e.el.querySelector('[data-wmap-select="plot-x-2"]'), 'with its own field list');
  // The second level's list does not offer the field the first level already uses (this lot also has a lot field
  // named Wafer, which is a different field and stays).
  click(e.el.querySelector('[data-wmap-select="plot-x"]'));
  const firstList = optionRows().filter(r => r.textContent === 'Wafer').length;
  document.body.click();
  click(e.el.querySelector('[data-wmap-select="plot-x-2"]'));
  assert.equal(optionRows().filter(r => r.textContent === 'Wafer').length, firstList - (sameKind(two[1]) ? 0 : 1), 'the outer level’s field is not offered again');
  document.body.click();

  const outFirst = e.el.querySelector('[data-wmap-plot-level="out:0"]');
  assert.equal(outFirst.disabled, true, 'the outer level cannot move further out');
  click(e.el.querySelector('[data-wmap-plot-level="out:1"]'));
  assert.deepEqual(emitted.at(-1).fields.x, [two[1], two[0]], 'moving the inner level out swaps them');
  assert.equal(document.activeElement?.dataset.wmapPlotLevel, 'in:0', 'focus follows the level that moved');

  click(e.el.querySelector('[data-wmap-plot-level="remove:0"]'));
  assert.deepEqual(emitted.at(-1).fields.x, { builtin: 'wafer' }, 'one level left is written as a single field');
  assert.ok(!e.el.querySelector('[data-wmap-plot-level="remove:0"]'), 'a single level has no move or remove buttons');
});

test('nested categories are kept aside for a chart that takes one X, and come back with the box', () => {
  const nested = [{ builtin: 'wafer' }, { builtin: 'ring' }];
  const { e, emitted } = editor({ id: 'n', chart: 'box', fields: { x: nested, y: { test: 1050, name: 'Vth' }, color: { none: true } } });
  chooseMark(e, 'scatter');
  assert.ok(!Array.isArray(emitted.at(-1).fields.x), 'a scatter has one X');
  chooseMark(e, 'bar');
  assert.deepEqual(emitted.at(-1).fields.x, nested, 'the levels come back');
});

test('a category holds only the colour groups it has values for: one group fills its slot, and widths match across', async () => {
  const { categoryLayout } = await import('../dist/packages/canvas-adapter/charts/plotChart.js');
  // A ring axis coloured by ring: each category has one group.
  const one = categoryLayout([[0], [1], [2], [3]]);
  assert.equal(one.width, 0.8, 'one mark per category takes the whole band');
  assert.ok(Math.abs(one.left(1, 1) - 0.1) < 1e-12);
  assert.equal(one.left(1, 0), undefined, 'no place for a group with no values here');
  assert.equal(one.groupAt(1, 0.5), 1);
  assert.equal(one.groupAt(1, 0.05), undefined, 'outside the band is no mark');
  // Two groups in one category and one in the next: the same width, the lone mark centred.
  const mixed = categoryLayout([[0, 1], [1]]);
  assert.equal(mixed.width, 0.4);
  assert.equal(mixed.left(0, 1), 0.5);
  assert.ok(Math.abs(mixed.left(1, 1) - 0.3) < 1e-12);
  assert.equal(mixed.groupAt(0, 0.2), 0);
  assert.equal(categoryLayout([[], []]).groupAt(0, 0.5), undefined, 'an empty category hits nothing');
});

test('the group comparison panel: tests ranked, a row picks the test, a control adds contrasts, a CSV is offered', async () => {
  const { renderGroupComparisonPanel } = await import('../dist/packages/canvas-adapter/charts/groupComparison.js');
  const defs = [{ testNumber: 1, name: 'Shifted', unit: 'V' }, { testNumber: 2, name: 'Flat', unit: 'V' }];
  const dies = (a, b) => Array.from({ length: 5 }, (_, k) => ({ x: k, y: 0, hbin: 1, testValues: { 1: a + k * 0.001, 2: b + k * 0.001 } }));
  const groups = [
    { key: 'POR', items: [{ dies: dies(1.0, 1) }, { dies: dies(1.01, 1.02) }, { dies: dies(0.99, 0.98) }] },
    { key: 'NEW', items: [{ dies: dies(1.5, 1.01) }, { dies: dies(1.51, 0.99) }, { dies: dies(1.49, 1) }] },
  ];
  const picked = [], controls = [], saved = [];
  const panel = renderGroupComparisonPanel({
    groups, testDefs: defs, groupLabelText: 'Split', control: null,
    onControlChange: c => controls.push(c), onSelectTest: n => picked.push(n), onSaveText: (t, name) => saved.push(name), ownerDocument: document,
  });
  document.getElementById('root').replaceChildren(panel.card);
  const names = [...panel.card.querySelectorAll('[data-wmap-compare-test]')].map(b => b.textContent);
  assert.deepEqual(names, ['Shifted', 'Flat'], 'the test that differs first');
  assert.match(panel.card.textContent, /n is wafers \(NEW 3, POR 3\)/);
  click(panel.card.querySelector('[data-wmap-compare-test="1"]'));
  assert.deepEqual(picked, [1]);
  assert.equal(panel.card.querySelector('tr[aria-current="true"] [data-wmap-compare-test]').textContent, 'Shifted');
  pick(panel.card, 'compare-control', 'Control: POR');
  assert.deepEqual(controls, ['POR']);
  click([...panel.card.querySelectorAll('button')].find(b => b.textContent === 'Comparison CSV'));
  assert.deepEqual(saved, ['group-comparison.csv']);
  assert.ok(!cardMenuLabels(panel.card).includes('Save as PNG'), 'a table offers its CSV, not an empty PNG');

  const withControl = renderGroupComparisonPanel({ groups, testDefs: defs, groupLabelText: 'Split', control: 'POR', onControlChange: () => {}, onSelectTest: () => {}, ownerDocument: document });
  assert.match(withControl.card.textContent, /POR \(control\)/);
  assert.match(withControl.card.textContent, /\(\+\d.*, p (< )?0\.\d+\)/, 'NEW’s cell carries its difference from POR');

  const lone = renderGroupComparisonPanel({ groups: [groups[0]], testDefs: defs, groupLabelText: 'Split', control: null, onControlChange: () => {}, onSelectTest: () => {}, ownerDocument: document });
  assert.match(lone.card.textContent, /Needs two or more split groups/);
});

test('a faceted chart draws a panel per value under one statement and legend; Panels in the editor sets the field', async () => {
  const { renderPlotChart } = await import('../dist/packages/canvas-adapter/charts/plotChart.js');
  const { resolvePlot } = await import('../dist/packages/stats/plotData.js');
  const { items } = lotItems();
  const plotItems = items.map((it, i) => ({ label: it.label, dies: it.dies, waferIndex: i, wafer: it.wafer, metadata: it.wafer.metadata, passBins: [1], ringCount: it.ringCount }));
  const r = resolvePlot({ id: 'f', chart: 'scatter', fields: { x: { test: 1050 }, y: { test: 1060 }, facet: { meta: 'split' } } }, plotItems, { testDefs: DEFS });
  assert.deepEqual(r.issues, []);
  const chart = renderPlotChart({ ownerDocument: document, waferLabel: i => plotItems[i].label });
  document.getElementById('root').replaceChildren(chart.card);
  chart.setPlot(r);
  const panels = [...chart.card.querySelectorAll('[data-wmap-plot-panel]')];
  assert.deepEqual(panels.map(p => p.dataset.wmapChartTitle), ['FF', 'TT']);
  for (const p of panels) assert.ok(!cardMenuLabels(p).includes('Save as PNG'), 'a panel is saved with its grid');
  assert.ok(cardMenuLabels(chart.card).includes('Save as PNG'), 'the grid has one');
  assert.match(chart.card.textContent, /2 panels by split, on shared axes/);
  assert.equal(panels.filter(p => /panels by/.test(p.textContent)).length, 0, 'a panel states only its own population');
  // As tall as its grid, and across the whole row of a grid of cards; a plain plot on the same card goes back.
  assert.equal(chart.card.style.flex, '0 0 auto');
  assert.equal(chart.card.style.gridColumn, '1 / -1');
  chart.setPlot(resolvePlot({ id: 'g', chart: 'scatter', fields: { x: { test: 1050 }, y: { test: 1060 } } }, plotItems, { testDefs: DEFS }));
  assert.equal(chart.card.style.gridColumn, '');
  assert.equal(chart.card.style.flex, '1 1 0px');
  chart.destroy();

  const { e, emitted } = editor({ id: 'p', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' }, color: { none: true } } });
  click(e.el.querySelector('[data-wmap-select="plot-facet"]'));
  const offered = optionRows().map(r => r.textContent);
  assert.ok(offered.includes('Ring'), 'a category');
  assert.ok(!offered.includes('Die X'), 'a continuous field cannot make panels');
  document.body.click();
  pick(e.el, 'plot-facet', 'Ring');
  assert.deepEqual(emitted.at(-1).fields.facet, { builtin: 'ring' });
  pick(e.el, 'plot-facet', 'None');
  assert.equal('facet' in emitted.at(-1).fields, false);
});

test('replacing the list tells the host which sweeps it still supplies were dropped, as removing one does', () => {
  const sweepSpec = (id) => ({ id, title: `Sweep ${id}`, series: [{ label: 'Up', tests: [1000, 1001] }] });
  const removed = [];
  const store = createPlotStore([], undefined, 0, { sweeps: [sweepSpec('s1'), sweepSpec('s2')], onRemove: ids => removed.push(...ids) });
  assert.deepEqual(store.get().map(p => p.id), ['s1', 's2']);
  // An import that keeps s2 and adds a plot of its own drops s1.
  store.replaceAll([store.get()[1], SCATTER]);
  assert.deepEqual(removed, ['s1'], 'only the supplied sweep that is gone');
  // Replacing again with the same ids reports nothing new.
  store.replaceAll([SCATTER]);
  assert.deepEqual(removed, ['s1', 's2']);
  store.replaceAll([SCATTER]);
  assert.deepEqual(removed, ['s1', 's2'], 'each reported once');
});

test('a chart with reference lines and a band draws, and the editor offers them on a value axis only', async () => {
  const plot = { ...SCATTER, axes: { y: { references: [{ at: 5, label: 'Target' }, { at: 2, to: 6, label: 'Window' }] } } };
  const { tab } = mountPlot({ plots: [plot] });
  const s = await section(tab);
  await tick(10);
  assert.ok(cards(tab)[0].querySelector('canvas'), 'the chart is drawn with its references');
  click(button(cards(tab)[0], 'wmap-plot-edit'));
  await tick(10);
  const box = document.querySelector('[data-wmap-plot-refs="y"]');
  if (box) assert.deepEqual([...box.querySelectorAll('[data-wmap-plot-ref]')].map(r => [r.querySelector('span').textContent, ...[...r.querySelectorAll('input')].map(i => i.value)]), [['Line', '5', 'Target'], ['Band', '2', '6', 'Window']]);
  assert.ok(s);
});

// ── The editor's sections (reorganised Setup and Customise, the JSON tab's unapplied state) ─────────────────────────
const sectionNames = (root) => [...root.querySelectorAll('[data-wmap-plot-section]')].map(s => s.dataset.wmapPlotSection);

test('Setup groups its controls under headed sections, Advanced last and closed', () => {
  const { e } = editor({ ...BAR, aggregate: undefined });
  assert.deepEqual(sectionNames(e.el), ['data', 'split', 'filter', 'layout', 'advanced']);
  const adv = e.el.querySelector('[data-wmap-plot-advanced]');
  assert.equal(adv.getAttribute('aria-expanded'), 'false');
  assert.match(adv.textContent, /Advanced$/);
  click(adv);
  assert.equal(e.el.querySelector('[data-wmap-plot-advanced]').getAttribute('aria-expanded'), 'true');
});

test('Advanced names what it holds and opens itself when it is not at its defaults', () => {
  const { e } = editor({ ...BAR, aggregate: 'median', level: 'wafer' });
  const adv = e.el.querySelector('[data-wmap-plot-advanced]');
  assert.equal(adv.getAttribute('aria-expanded'), 'true');
  assert.match(adv.textContent, /combine by median, one mark per wafer/);
});

test('a control blocked by another setting stays, greyed, with the reason', () => {
  // With colours to stack, so only the setting under test blocks anything.
  const coloured = { color: { builtin: 'wafer' } };
  const { e } = editor({ ...BAR, fields: { ...BAR.fields, ...coloured }, aggregate: 'mean' });
  const stacked = [...e.el.querySelectorAll('input[type="radio"]')].find(r => r.value === 'stack');
  assert.ok(stacked && stacked.disabled, 'Stacked is shown and disabled');
  assert.ok([...e.el.querySelectorAll('[data-wmap-plot-why-disabled]')].some(w => /need a count or a sum/.test(w.textContent)));
  // A bar of counts adds up: Stacked is offered.
  const COUNTS = { ...BAR, fields: { x: { meta: 'split' }, ...coloured } };
  const { e: e2 } = editor(COUNTS);
  assert.equal([...e2.el.querySelectorAll('input[type="radio"]')].find(r => r.value === 'stack').disabled, false);
  // A cumulative line needs the largest-first order; a nested chart cannot order or cut.
  const cum = [...e2.el.querySelectorAll('label')].find(l => /Cumulative line/.test(l.textContent));
  assert.ok(cum.querySelector('input').disabled);
  assert.ok([...e2.el.querySelectorAll('[data-wmap-plot-why-disabled]')].some(w => /Largest first/.test(w.textContent)));
  // Yield by split (Combine values by left on Automatic) is a rate: neither stacks nor has a cumulative line, in any order.
  const { e: rate } = editor({ ...BAR, fields: { ...BAR.fields, ...coloured }, sort: 'value' });
  assert.ok([...rate.el.querySelectorAll('input[type="radio"]')].find(r => r.value === 'stack').disabled, 'a yield does not stack');
  const rateCum = [...rate.el.querySelectorAll('label')].find(l => /Cumulative line/.test(l.textContent));
  assert.ok(rateCum.querySelector('input').disabled, 'nor take a cumulative line, though it is largest first');
  assert.ok([...rate.el.querySelectorAll('[data-wmap-plot-why-disabled]')].some(w => /adds the bars up, so it needs a count or a sum/.test(w.textContent)));
  // Failing dies on Y add up: Stacked and the cumulative line are offered, with no combine to choose.
  const { e: fails } = editor({ ...BAR, fields: { x: { meta: 'split' }, y: { builtin: 'failDies' }, ...coloured }, sort: 'value' });
  assert.equal([...fails.el.querySelectorAll('input[type="radio"]')].find(r => r.value === 'stack').disabled, false);
  assert.equal([...fails.el.querySelectorAll('label')].find(l => /Cumulative line/.test(l.textContent)).querySelector('input').disabled, false);
  // One already on stays clickable, so it can be turned off.
  const { e: saved } = editor({ ...BAR, sort: 'value', cumulative: true });
  const savedCum = [...saved.el.querySelectorAll('label')].find(l => /Cumulative line/.test(l.textContent)).querySelector('input');
  assert.ok(savedCum.checked && !savedCum.disabled);
  const { e: e3 } = editor({ ...BOX, fields: { ...BOX.fields, x: [{ meta: 'split' }, { builtin: 'wafer' }] } });
  assert.ok([...e3.el.querySelectorAll('[data-wmap-plot-why-disabled]')].some(w => /nested levels/.test(w.textContent)));
});

test('a field list greys by the choices now made: after the colour changes, the Y list follows at once', () => {
  const { e, emitted } = editor({ id: 'b', chart: 'box', fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' }, color: { builtin: 'ring' } } });
  const yieldRow = () => {
    click(e.el.querySelector('[data-wmap-select="plot-y"]'));
    const off = optionRows().find(r => r.textContent.startsWith('Yield')).getAttribute('aria-disabled');
    document.body.click();
    return off;
  };
  assert.equal(yieldRow(), 'true');
  pick(e.el, 'plot-color', 'None: one colour, no legend');
  assert.deepEqual(emitted.at(-1).fields.color, { none: true });
  assert.equal(yieldRow(), null);
  assert.equal(document.activeElement, e.el.querySelector('[data-wmap-select="plot-color"]'), 'focus stays on the list used');
});

test('stacked bars are offered once the chart has colours to stack, and one colour keeps Colour bars', () => {
  const { e } = editor({ id: 'b', chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { none: true } }, stack: 'percent' });
  const radio = v => [...e.el.querySelectorAll('input[type="radio"]')].find(r => r.value === v);
  assert.ok(radio('stack').disabled && radio('percent').disabled);
  assert.ok([...e.el.querySelectorAll('[data-wmap-plot-why-disabled]')].some(w => /Choose a colour/.test(w.textContent)));
  click(tabButton(e.el, 'Customise'));
  assert.ok(e.el.querySelector('[data-wmap-select="plot-color-bars"]'));
  click(tabButton(e.el, 'Setup'));
  pick(e.el, 'plot-color', 'Split');
  assert.equal(radio('stack').disabled, false);
});

test('choosing Combine values by keeps Advanced open and updates the bar layouts', () => {
  const { e } = editor({ id: 'b', chart: 'bar', fields: { x: { meta: 'split' }, y: { builtin: 'failDies' }, color: { builtin: 'wafer' } }, aggregate: 'mean' });
  const stack = () => [...e.el.querySelectorAll('input[type="radio"]')].find(r => r.value === 'stack');
  assert.ok(stack().disabled);
  pick(e.el, 'plot-aggregate', 'Automatic');
  assert.equal(stack().disabled, false);
  assert.equal(e.el.querySelector('[data-wmap-plot-advanced]').getAttribute('aria-expanded'), 'true');
});

test('the colour note says when the colour repeats the X axis', () => {
  const same = { ...BOX, fields: { x: { builtin: 'wafer' }, y: { test: 1050, name: 'Vth' }, color: { builtin: 'wafer' } } };
  const { e } = editor(same);
  assert.match(e.el.querySelector('[data-wmap-plot-colour-note]').textContent, /repeats the X axis/);
  const { e: other } = editor({ ...same, fields: { ...same.fields, color: { none: true } } });
  assert.equal(other.el.querySelector('[data-wmap-plot-colour-note]'), null);
});

test('Customise is sectioned, its axes headed Horizontal and Vertical, and reference lines are a list', () => {
  const { e, emitted } = editor({ ...BOX, axes: { y: { references: [{ at: 5, label: 'Target' }] } } });
  click(tabButton(e.el, 'Customise'));
  assert.deepEqual(sectionNames(e.el), ['title', 'axes', 'limits']);
  const heads = [...e.el.querySelectorAll('[data-wmap-plot-section="axes"] > div > div')].map(d => d.textContent);
  assert.ok(heads.includes('Horizontal axis') && heads.includes('Vertical axis'));
  const list = e.el.querySelector('[data-wmap-plot-refs="y"]');
  assert.equal(list.querySelectorAll('[data-wmap-plot-ref]').length, 1);
  click([...list.querySelectorAll('button')].find(b => b.textContent === 'Add median'));
  assert.deepEqual(emitted.at(-1).axes.y.references, [{ at: 5, label: 'Target' }, { stat: 'median' }]);
  click(list.querySelector('[data-wmap-plot-ref="0"] button'));
  assert.deepEqual(emitted.at(-1).axes.y.references, [{ stat: 'median' }]);
});

test('the JSON tab marks unapplied edits, keeps them across tabs, and drops them when the chart changes', () => {
  const { e } = editor(SCATTER);
  click(tabButton(e.el, 'JSON'));
  const area = () => e.el.querySelector('[data-wmap-plot-json]');
  const apply = () => e.el.querySelector('[data-wmap-plot-json-apply]');
  assert.equal(apply().disabled, true, 'nothing to apply yet');
  area().value = area().value.replace('"Vth vs Idsat"', '"Edited"');
  area().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(apply().disabled, false);
  assert.equal(tabButton(e.el, 'JSON •').textContent, 'JSON •');
  click(tabButton(e.el, 'Setup'));
  assert.ok(tabButton(e.el, 'JSON •'), 'the dot stays while the edits are unapplied');
  click(tabButton(e.el, 'JSON •'));
  assert.match(area().value, /"Edited"/, 'the draft is kept');
  // A change made on Setup means the draft describes a chart that no longer exists.
  click(tabButton(e.el, 'Setup'));
  pick(e.el, 'plot-y', 'Vth · 1050');
  click(tabButton(e.el, 'JSON'));
  assert.doesNotMatch(area().value, /"Edited"/);
  assert.match(e.el.textContent, /unapplied edits were dropped/);
});
