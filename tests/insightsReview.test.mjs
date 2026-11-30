// Insights review follow-ups: the Overview's headline population, the yield
// chart's reference line, correlation's sample size, and scatter's coefficient.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { cardMenuAction, cardMenuLabels } from './fixtures/cardMenu.mjs';
import { buildCorrelationMatrix, pearsonOfPairs, pearsonFromSums } from '../dist/packages/stats/correlation.js';

// Canvas is stubbed with a permissive proxy: these tests assert on the DOM chrome
// the panels build (titles, tiles, hints), never on pixels.
const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'Blob', 'DOMRect']) {
  globalThis[k] = k === 'window' ? dom.window : dom.window[k];
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.ResizeObserver = dom.window.ResizeObserver;
const noop = () => {};
dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return () => ({ width: 10 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 300 };
  return noop;
} });

const { buildWaferMap } = await import('../dist/index.js');
const { analyzeWaferLot } = await import('../dist/packages/stats/index.js');
const { createInsightsTab } = await import('../dist/packages/canvas-adapter/insightsTab.js');

const TEST_DEFS = [{ testNumber: 1050, name: 'vth_mV', unit: 'mV', limitLow: 9, limitHigh: 13 }];

function lotItems(count) {
  const mk = (i) => buildWaferMap({
    results: Array.from({ length: 24 }, (_, k) => ({
      x: k % 6, y: Math.floor(k / 6),
      hbin: k % 7 === 0 ? 2 : 1,
      testValues: { 1050: 10 + i * 0.15 + (k % 4) * 0.05 },
    })),
    waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${String(i + 1).padStart(2, '0')}` } },
    dieConfig: { width: 10, height: 10 },
    passBins: [1],
    testDefs: TEST_DEFS,
    hbinDefs: [{ bin: 1, name: 'Pass' }, { bin: 2, name: 'Fail' }],
  });
  const items = Array.from({ length: count }, (_, i) => ({ ...mk(i), label: `W${String(i + 1).padStart(2, '0')}` }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

function mountInsights(items, lot, defaultView) {
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  const tab = createInsightsTab({ getRingCount: () => 4,
    getItems: () => items,
    getLotStats: () => lot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    defaultView,
  });
  host.appendChild(tab.el);
  tab.render();
  return tab;
}

const cardTitles = (tab) => [...tab.el.querySelectorAll('[data-wmap-chart-title]')].map(t => t.textContent);
const text = (tab) => tab.el.textContent.replace(/\s+/g, ' ');

const die = (vals) => ({ x: 0, y: 0, testValues: vals });

test('correlation cells carry the pairwise n, not just r', () => {
  const defs = [
    { testNumber: 1, name: 'A' },
    { testNumber: 2, name: 'B' },
  ];
  // Six dies have both values; two more carry only A, so the PAIR count is 6
  // even though test A was measured on 8 dies. An r without its own n cannot be
  // interpreted, and the two are not the same number.
  const dies = [
    die({ 1: 1, 2: 2 }), die({ 1: 2, 2: 4 }), die({ 1: 3, 2: 6 }),
    die({ 1: 4, 2: 8 }), die({ 1: 5, 2: 10 }), die({ 1: 6, 2: 12 }),
    die({ 1: 7 }), die({ 1: 8 }),
  ];
  const m = buildCorrelationMatrix(dies, defs);
  const cell = m.cells.find(c => c.xIndex === 0 && c.yIndex === 1);
  assert.equal(cell.n, 6);
  assert.ok(Math.abs(cell.r - 1) < 1e-9, 'a perfect linear relation gives r = 1');
});

test('pearsonOfPairs and the matrix share one formula, so they cannot disagree', () => {
  const defs = [{ testNumber: 1, name: 'A' }, { testNumber: 2, name: 'B' }];
  const pairs = [
    { x: 1, y: 2.1 }, { x: 2, y: 3.9 }, { x: 3, y: 6.2 },
    { x: 4, y: 7.8 }, { x: 5, y: 10.1 }, { x: 6, y: 11.9 },
  ];
  const dies = pairs.map(p => die({ 1: p.x, 2: p.y }));
  const cell = buildCorrelationMatrix(dies, defs).cells.find(c => c.xIndex === 0 && c.yIndex === 1);
  const direct = pearsonOfPairs(pairs);
  assert.equal(direct.n, 6);
  // The scatter card reports this number for the pair the matrix cell links to.
  assert.ok(Math.abs(direct.r - cell.r) < 1e-12, `${direct.r} vs ${cell.r}`);
});

test('pearson is null below three points or with zero variance', () => {
  assert.equal(pearsonOfPairs([{ x: 1, y: 1 }, { x: 2, y: 2 }]).r, null);
  assert.equal(pearsonOfPairs([{ x: 1, y: 5 }, { x: 1, y: 5 }, { x: 1, y: 5 }]).r, null);
  assert.equal(pearsonFromSums(2, 0, 0, 0, 0, 0), null);
});

test('non-finite pairs are skipped rather than poisoning the coefficient', () => {
  const { r, n } = pearsonOfPairs([
    { x: 1, y: 2 }, { x: 2, y: 4 }, { x: NaN, y: 6 }, { x: 3, y: 6 }, { x: 4, y: Infinity },
  ]);
  assert.equal(n, 3);
  assert.ok(r !== null && Math.abs(r - 1) < 1e-9);
});


// ── Overview headline population ─────────────────────────────────────────────

test("a lot's Overview states its population, not just charts", () => {
  const { items, lot } = lotItems(6);
  const tab = mountInsights(items, lot, 'overview');
  const body = text(tab);
  // Previously the lot path opened straight into the yield chart: no wafer count,
  // no die count, nothing naming the population every chart below is computed over.
  assert.match(body, /6\s*Wafers/);
  assert.match(body, /Dies analysed/);
  // The mean must name its aggregation, exactly as the Summary panel's does — it
  // is not the die-weighted lot yield, and the two differ on an uneven lot.
  // The name itself now carries that ("per-wafer"); the die-weighted figure is
  // shown beside it only when the two actually differ, so this even lot shows
  // just the one number.
  assert.match(body, /\d+\.\d%Yield · pass: /);
  tab.destroy();
});

test('a single wafer keeps its own tiles rather than gaining lot ones', () => {
  const { items, lot } = lotItems(1);
  const tab = mountInsights(items, lot, 'overview');
  const body = text(tab);
  assert.match(body, /Total dies/);
  assert.doesNotMatch(body, /Mean per-wafer yield|pooled/i, 'no average of wafer yields and no statistics jargon');
  tab.destroy();
});

// ── Wafer-to-wafer trend ────────────────────────────────────────────────────

test('Distributions carries a trend by wafer order, explained', () => {
  const { items, lot } = lotItems(6);
  const tab = mountInsights(items, lot, 'distributions');
  assert.ok(cardTitles(tab).some(t => /Test value by wafer order/.test(t)), cardTitles(tab).join(' | '));
  const body = text(tab);
  // What a point and its band are, and that the axis is the wafers' own order — the whole premise: a reader who
  // assumes the x axis is sorted reads drift backwards.
  assert.match(body, /mean of \S+ per Wafer order/);
  assert.match(body, /band: ± 1 standard deviation of the dies at each wafer order/);
  assert.match(body, /drag across the chart to select wafers/);
  tab.destroy();
});

test('the trend card declines to draw a trend through one wafer', () => {
  const { items, lot } = lotItems(1);
  const tab = mountInsights(items, lot, 'distributions');
  assert.match(text(tab), /at least two wafers/);
  tab.destroy();
});


// ── Per-test pass rate by group ─────────────────────────────────────────────
//
// The suite could answer "which BIN is failing" (bin pareto) and "which group
// yields worse" (yield chart), but not "which TEST is failing, and does it fail
// more in one split than another" — the question a split experiment is usually
// run to answer.

const PF_DEFS = [
  { testNumber: 1, name: 'vth', limitLow: 0, limitHigh: 10 },
  { testNumber: 2, name: 'ioff', limitLow: 0, limitHigh: 10 },
  { testNumber: 90, name: 'scan_chain', testType: 'F' },
];
const pfDie = (testValues, testPass) => ({ x: 0, y: 0, testValues, testPass });

/** The Overview's pass-rate card over wafers made of `dies` (one wafer per item, its group's key as its split), grouped
 *  by split when there are several groups. `card` is undefined when the Overview has no such card. */
function mountPassRate(groups, testDefs = PF_DEFS) {
  const items = groups.flatMap((g, gi) => g.items.map((it, k) => {
    const r = buildWaferMap({
      results: it.dies.map((d, i) => ({ ...d, x: i, y: 0, hbin: 1 })),
      waferConfig: { diameter: 200, metadata: { split: g.key || 'one', wafer: `W${gi}${k}` } },
      dieConfig: { width: 10, height: 10 }, passBins: [1], testDefs,
    });
    return { ...r, label: `W${gi}${k}` };
  }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  const tab = mountInsights(items, lot, 'overview');
  if (groups.length > 1) {
    dom.window.document.body.appendChild(tab.el);
    tab.el.querySelector('[data-wmap-select="group-by"]').click();
    [...dom.window.document.querySelectorAll('[role="option"]')].find(o => /^Split/.test(o.textContent)).click();
  }
  const card = [...tab.el.querySelectorAll('[data-wmap-chart-card]')].find(c => /pass rate/i.test(c.dataset.wmapChartTitle || ''));
  return { card, destroy: () => tab.destroy() };
}

const seg = (handle) => [...handle.card.querySelectorAll('input[type=radio]')].map(r => r.value);

test('the card offers only the modes the data can answer', () => {
  // Limits + a functional verdict, but no recorded PARAMETRIC verdict: no
  // "Tester flag" mode, since it would render empty.
  const noFlags = [pfDie({ 1: 5 }, { 90: true })];
  const a = mountPassRate([{ key: '', items: [{ dies: noFlags }] }]);
  assert.deepEqual(seg(a), ['spec', 'functional']);
  a.destroy();

  // Add a recorded parametric verdict and the third mode appears.
  const withFlags = [pfDie({ 1: 5 }, { 1: true, 90: true })];
  const b = mountPassRate([{ key: '', items: [{ dies: withFlags }] }]);
  assert.deepEqual(seg(b), ['spec', 'testFlag', 'functional']);
  b.destroy();

  // A single mode is not worth a toggle.
  const c = mountPassRate([{ key: '', items: [{ dies: noFlags }] }], [PF_DEFS[0]]);
  assert.deepEqual(seg(c), []);
  assert.match(c.card.textContent, /test limits/);
  c.destroy();
});

test('each mode names how it judged, so a screenshot is never ambiguous', () => {
  const dies = [pfDie({ 1: 5 }, { 1: true, 90: true })];
  const handle = mountPassRate([{ key: '', items: [{ dies }] }]);
  assert.match(handle.card.textContent, /Parametric pass rate · test limits/);

  const pick = (v) => {
    const r = [...handle.card.querySelectorAll('input[type=radio]')].find(x => x.value === v);
    r.checked = true;
    r.dispatchEvent(new dom.window.Event('change'));
  };
  pick('testFlag');
  assert.match(handle.card.textContent, /Parametric pass rate · tester flag/);
  pick('functional');
  assert.match(handle.card.textContent, /Functional test pass rate/);
  handle.destroy();
});

test('a spec/tester disagreement is reported on the card, not silently resolved', () => {
  // Inside the limits, but the tester failed it — a guard band, a dynamic limit,
  // or a limits/data mismatch. Preferring either source would hide it.
  const dies = [
    pfDie({ 1: 5 }, { 1: true }),
    pfDie({ 1: 9.9 }, { 1: false }),
  ];
  const handle = mountPassRate([{ key: '', items: [{ dies }] }], [PF_DEFS[0]]);
  assert.match(handle.card.textContent, /1 die judged differently by test limits and the tester flag/);
  handle.destroy();
});

test('no disagreement note when the two sources agree', () => {
  const dies = [pfDie({ 1: 5 }, { 1: true })];
  const handle = mountPassRate([{ key: '', items: [{ dies }] }], [PF_DEFS[0]]);
  assert.doesNotMatch(handle.card.textContent, /judged differently/);
  handle.destroy();
});

test('grouping draws a legend naming each split', () => {
  const good = [pfDie({ 1: 5 }, { 90: true })];
  const bad = [pfDie({ 1: 99 }, { 90: false })];
  const handle = mountPassRate([
    { key: 'split A', items: [{ dies: good }] },
    { key: 'split B', items: [{ dies: bad }] },
  ]);
  assert.match(handle.card.textContent, /split A/);
  assert.match(handle.card.textContent, /split B/);
  handle.destroy();
});

test('a dataset with nothing judgeable has no pass-rate card, rather than an empty chart', () => {
  // A parametric test with no limits cannot be judged, and there are no
  // functional tests — so there is no pass/fail to report at all.
  const handle = mountPassRate(
    [{ key: '', items: [{ dies: [pfDie({ 7: 1 }, undefined)] }] }],
    [{ testNumber: 7, name: 'unbounded' }],
  );
  assert.equal(handle.card, undefined);
  handle.destroy();
});

test('the Overview mounts the pass-rate card alongside the bin pareto', () => {
  const { items, lot } = lotItems(4);
  const tab = mountInsights(items, lot, 'overview');
  const titles = cardTitles(tab).join(' | ');
  assert.match(titles, /pass rate/i, titles);
  tab.destroy();
});

// ── Correlation CSV ─────────────────────────────────────────────────────────
//
// The only Insights panel that gets its own CSV. Boxplot and trend would
// re-export per-wafer mean/σ/quartiles, which the Overview's test-values CSV
// already carries; the matrix is computed in the panel, is matrix-shaped, and is
// deliberately absent from the summary report.

test('correlation exports one row per pair, carrying r AND its own n', async () => {
  const { renderCorrelationPanel } = await import('../dist/packages/canvas-adapter/charts/correlation.js');
  const defs = [
    { testNumber: 1, name: 'vth' },
    { testNumber: 2, name: 'ioff' },
    { testNumber: 3, name: 'idsat' },
  ];
  const dies = Array.from({ length: 30 }, (_, i) => ({
    x: i, y: 0, testValues: { 1: i, 2: i * 2, 3: 30 - i },
  }));

  let saved = null;
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  const handle = renderCorrelationPanel({
    title: 'Test correlation matrix',
    items: [{ dies }], testDefs: defs,
    onSaveText: (text, filename) => { saved = { text, filename }; },
    ownerDocument: dom.window.document,
  });
  host.appendChild(handle.card);

  const btn = [...handle.card.querySelectorAll('button')].find(b => /CSV$/.test(b.textContent));
  assert.ok(btn, 'an onSaveText host gets an export button');
  btn.click();

  assert.equal(saved.filename, 'test-correlation.csv');
  const [header, ...rows] = saved.text.split('\n');
  assert.equal(header, 'Test X,Test X number,Test Y,Test Y number,r,n');
  // Long form: one row per unordered pair. A square grid would repeat every
  // value twice and make the reader work out which half is which.
  assert.equal(rows.length, 3, `3 tests → 3 pairs, got ${rows.length}`);
  for (const row of rows) {
    const n = row.split(',').pop();
    assert.equal(n, '30', 'n rides along per row — it varies when coverage differs');
  }
  // vth vs ioff is a perfect positive relation in this fixture.
  const perfect = rows.find(r => r.startsWith('ioff,2,vth,1') || r.startsWith('vth,1,ioff,2'));
  assert.ok(perfect && /,1\.000000,/.test(perfect), `expected r = 1 for the linear pair: ${perfect}`);
  handle.destroy();
});

test('no export button without a host save hook', async () => {
  const { renderCorrelationPanel } = await import('../dist/packages/canvas-adapter/charts/correlation.js');
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  const handle = renderCorrelationPanel({
    title: 'Test correlation matrix',
    items: [{ dies: [] }], testDefs: [{ testNumber: 1, name: 'vth' }],
    ownerDocument: dom.window.document,
  });
  host.appendChild(handle.card);
  assert.ok(![...handle.card.querySelectorAll('button')].some(b => /CSV$/.test(b.textContent)));
  handle.destroy();
});

test('the Statistics export names what it exports: one Export CSV that asks which table, by name, when there are several', async () => {
  // Two tables side by side with a bare "Export CSV" each would be ambiguous. The view has one Copy / Export CSV row,
  // as Wafers and Dies do, and with more than one table it lists them by name.
  const { items, lot } = lotItems(3);
  const tab = mountInsights(items, lot, 'data');
  const csvButtons = [...tab.el.querySelectorAll('button')].filter(b => /CSV$/.test(b.textContent ?? ''));
  assert.equal(csvButtons.length, 1, `one export button: ${csvButtons.map(b => b.textContent)}`);
  const tables = [...tab.el.querySelectorAll('[data-wmap-table-csv]')];
  assert.ok(tables.length >= 1, 'Statistics has at least the test-values table');
  csvButtons[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  if (tables.length > 1) {
    const names = [...dom.window.document.querySelectorAll('[role="menuitem"]')].map(i => i.textContent);
    assert.deepEqual(names, ['Test values', 'Functional tests'].slice(0, tables.length), `each table by name: ${names}`);
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
  tab.destroy();
});

// ── Single-wafer leaf clicks: focusTest ──────────────────────────────────────
//
// `renderWaferMap` passes no `openWafer` — opening the only wafer on screen in
// a modal is two maps of one wafer. That left the boxplot's leaf row inert,
// throwing away the OTHER half of the click: the selected test. `focusTest` is
// that half, and these pin which host gets which.

function mountInsightsWith(items, lot, deps) {
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  const tab = createInsightsTab({ getRingCount: () => 4,
    getItems: () => items,
    getLotStats: () => lot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    defaultView: 'distributions',
    ...deps,
  });
  host.appendChild(tab.el);
  tab.render();
  return tab;
}

const boxplotCard = (tab) => tab.el.querySelector('[data-wmap-chart-title="Test value distribution"]');

/** Click the first leaf row of the boxplot canvas. JSDOM has no layout, so the
 *  canvas is given a rect and the y is placed inside row 0's band
 *  (PADDING 12, row height 24, gap 5 — see boxplot.ts). */
function clickFirstBoxplotRow(tab) {
  const canvas = boxplotCard(tab).querySelector('canvas');
  canvas.getBoundingClientRect = () => ({ top: 0, left: 0, right: 600, bottom: 300, width: 600, height: 300, x: 0, y: 0 });
  // The one wafer's box fills the middle of the category axis, down the left.
  canvas.dispatchEvent(new dom.window.MouseEvent('click', { clientX: 300, clientY: 80, bubbles: true }));
  return canvas;
}

test('single-wafer boxplot leaf click focuses the test on the host map', () => {
  const { items, lot } = lotItems(1);
  const focused = [];
  const tab = mountInsightsWith(items, lot, { focusTest: (n) => focused.push(n) });
  clickFirstBoxplotRow(tab);
  assert.deepEqual(focused, [1050], 'the boxplot passes its own selected test, not testDefs[0] by luck');
  tab.destroy();
});

test('single-wafer boxplot says what its click does, in its own words', () => {
  const { items, lot } = lotItems(1);
  const tab = mountInsightsWith(items, lot, { focusTest: () => {} });
  const hint = boxplotCard(tab).textContent.replace(/\s+/g, ' ');
  assert.match(hint, /click a box to show this test on the map/i);
  assert.doesNotMatch(hint, /open that wafer/i, 'there is no other wafer to open');
  tab.destroy();
});

test('no leaf action at all means no click affordance is claimed', () => {
  const { items, lot } = lotItems(1);
  const tab = mountInsightsWith(items, lot, {});
  const hint = boxplotCard(tab).textContent.replace(/\s+/g, ' ');
  assert.doesNotMatch(hint, /click a box to/i);
  tab.destroy();
});

test('openWafer wins over focusTest — a gallery opens the wafer, already on that test', () => {
  const { items, lot } = lotItems(4);
  const opened = [];
  const focused = [];
  const tab = mountInsightsWith(items, lot, {
    openWafer: (i, label, testNumber) => opened.push([i, testNumber]),
    focusTest: (n) => focused.push(n),
  });
  clickFirstBoxplotRow(tab);
  assert.equal(opened.length, 1);
  assert.equal(opened[0][1], 1050, 'the wafer opens in value mode on the boxplot test');
  assert.deepEqual(focused, [], 'focusTest is not a second, parallel wiring');
  tab.destroy();
});

test('focusTest is ignored with more than one wafer — the clicked row is not the map', () => {
  const { items, lot } = lotItems(3);
  const focused = [];
  const tab = mountInsightsWith(items, lot, { focusTest: (n) => focused.push(n) });
  clickFirstBoxplotRow(tab);
  assert.deepEqual(focused, [], 'showing "this test" on a single map would show the wrong wafer');
  assert.doesNotMatch(boxplotCard(tab).textContent, /click a box to/i);
  tab.destroy();
});

// ── State that must survive render() (the Insights close/reopen round trip) ──
//
// A host closing Insights only hides it; reopening calls render(), which
// rebuilds every panel. Anything held inside a section is therefore silently
// reset by a gesture the user reads as "go back and look again".

function clipOutliersToggle(tab) {
  const label = [...boxplotCard(tab).querySelectorAll('label')]
    .find(l => l.textContent.includes('Clip outliers'));
  return label.querySelector('input[type="checkbox"]');
}

test('shared axis toggles survive a re-render, as the selected test already does', () => {
  const { items, lot } = lotItems(3);
  const tab = mountInsightsWith(items, lot, {});
  const box = clipOutliersToggle(tab);
  assert.equal(box.checked, false);
  box.checked = true;
  box.dispatchEvent(new dom.window.Event('change', { bubbles: true }));

  tab.render();
  assert.equal(clipOutliersToggle(tab).checked, true,
    'reopening Insights used to hand back the default, discarding the choice');
  tab.destroy();
});

// ── Yield by site ──────────────────────────────────────────────────────────────────────────────────────────

/** A lot whose dies were tested at the given sites in turn (none for a lot with no site numbers). */
function lotWithSites(sites, count = 3) {
  const mk = (i) => buildWaferMap({
    results: Array.from({ length: 24 }, (_, k) => ({
      x: k % 6, y: Math.floor(k / 6), hbin: k % 5 === 0 ? 2 : 1,
      ...(sites.length ? { siteNum: sites[k % sites.length] } : {}),
      testValues: { 1050: 10 + (k % 4) * 0.05 },
    })),
    waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}` } },
    dieConfig: { width: 10, height: 10 }, passBins: [1], testDefs: TEST_DEFS,
  });
  const items = Array.from({ length: count }, (_, i) => ({ ...mk(i), label: `W${String(i + 1).padStart(2, '0')}` }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

test('Yield by site is an Overview card only when the dies were tested at two sites or more', () => {
  const cardOf = (tab) => tab.el.querySelector('[data-wmap-chart-title="Yield by site"]');
  for (const [sites, expected] of [[[1, 2, 3, 4], true], [[1, 2], true], [[1], false], [[], false]]) {
    const { items, lot } = lotWithSites(sites);
    const tab = mountInsights(items, lot, 'overview');
    assert.equal(!!cardOf(tab), expected, `sites ${JSON.stringify(sites)}`);
    if (expected) assert.ok(cardOf(tab).querySelector('canvas'), 'drawn');
    tab.destroy();
  }
});

// ── The axis options are the same on every value-axis card ────────────────────────────────────────────────────

const labelsOf = (card) => [...card.querySelectorAll('label')].map(l => l.textContent.trim());
const checkbox = (card, text) => [...card.querySelectorAll('label')].find(l => l.textContent.includes(text))?.querySelector('input[type="checkbox"]');

test('every value-axis card offers the same axis choices: clip outliers and a log scale on the box, histogram and trend', () => {
  const { items, lot } = lotItems(3);
  const tab = mountInsights(items, lot, 'distributions');
  for (const title of ['Test value distribution', 'Value histogram', 'Probability plot', 'Test value by wafer order']) {
    const labels = labelsOf(tab.el.querySelector(`[data-wmap-chart-title="${title}"]`));
    assert.ok(labels.some(t => t.includes('Clip outliers')), `${title}: Clip outliers`);
    assert.ok(labels.some(t => t.includes('Log scale')), `${title}: Log scale`);
  }
  tab.destroy();
});

test('the correlation matrix reads within wafers by default; between wafers is offered from five wafers', () => {
  for (const [n, between] of [[6, true], [3, false]]) {
    const { items, lot } = lotItems(n);
    const tab = mountInsights(items, lot, 'correlation');
    const seg = tab.el.querySelector('[data-wmap-correlation-mode]');
    const values = [...seg.querySelectorAll('input[type="radio"]')].map(r => `${r.value}${r.checked ? '*' : ''}`);
    assert.deepEqual(values, between ? ['within*', 'between', 'pooled'] : ['within*', 'pooled'], `${n} wafers`);
    tab.destroy();
  }
});

test('the test scatter takes the shared axis choices over both its axes, and a log scale for each', () => {
  const { items, lot } = lotItems(3);
  const tab = mountInsights(items, lot, 'correlation');
  const card = tab.el.querySelector('[data-wmap-chart-title="Test scatter"]');
  const labels = labelsOf(card);
  for (const t of ['Clip outliers', 'Log X', 'Log Y']) assert.ok(labels.some(x => x.includes(t)), t);
  // A choice redraws the card without losing it.
  for (const t of ['Log X', 'Log Y', 'Clip outliers']) {
    const box = checkbox(card, t);
    box.checked = true;
    box.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  }
  assert.ok(tab.el.querySelector('[data-wmap-chart-title="Test scatter"] canvas'), 'the scatter is still drawn');
  tab.destroy();
});

// ── One Test picker for the Distributions section ──────────────────────────────────────────────────────────

/** A lot with two parametric tests, so a section has a test to choose between. */
function lotItemsTwoTests(count) {
  const mk = (i) => buildWaferMap({
    results: Array.from({ length: 24 }, (_, k) => ({
      x: k % 6, y: Math.floor(k / 6), hbin: 1,
      testValues: { 1050: 10 + i * 0.15 + (k % 4) * 0.05, 1060: 3 + (k % 5) * 0.1 },
    })),
    waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${String(i + 1).padStart(2, '0')}` } },
    dieConfig: { width: 10, height: 10 }, passBins: [1],
    testDefs: [...TEST_DEFS, { testNumber: 1060, name: 'Idsat', unit: 'A' }],
  });
  const items = Array.from({ length: count }, (_, i) => ({ ...mk(i), label: `W${String(i + 1).padStart(2, '0')}` }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

test('the Distributions section has one Test picker, and a card shows its own only while it is expanded', async () => {
  const { items, lot } = lotItemsTwoTests(3);
  const tab = mountInsights(items, lot, 'distributions');
  const row = tab.el.querySelector('[data-wmap-section-test]');
  assert.ok(row, 'the section picker, in the Test by test row');
  assert.match(row.textContent, /Test by test/);
  assert.match(row.textContent, /vth_mV/, 'it names the test now in force');
  const ownPicker = (title) => [...tab.el.querySelector(`[data-wmap-chart-title="${title}"]`).querySelectorAll('button')].find(b => /vth_mV|Idsat/.test(b.textContent) && /▾/.test(b.textContent));
  for (const title of ['Test value distribution', 'Value histogram', 'Probability plot', 'Test value by wafer order']) {
    assert.ok(ownPicker(title), `${title} has a picker of its own`);
    assert.equal(ownPicker(title).style.display, 'none', `${title}: hidden until the card is expanded`);
  }
  // Expanded, a card shows its own again.
  const box = tab.el.querySelector('[data-wmap-chart-title="Test value distribution"]');
  box.dataset.wmapExpanded = '1';
  await new Promise(r => setTimeout(r, 0));
  assert.equal(ownPicker('Test value distribution').style.display, '', 'shown while expanded');
  delete box.dataset.wmapExpanded;
  await new Promise(r => setTimeout(r, 0));
  assert.equal(ownPicker('Test value distribution').style.display, 'none', 'and hidden again after');
  tab.destroy();
});

// ── Tab switching reuses an already-built view ────────────────────────────────

test('insights — returning to a tab reuses its section instead of rebuilding it', () => {
  // Rebuilding cost seconds on a large lot: leaving Distributions and coming
  // back re-ran capability, boxplot, histogram and trend from scratch for a
  // panel that was already built and unchanged. Identity of the section element
  // is the observable proxy for "was it rebuilt".
  const { items, lot } = lotItems(4);
  const tab = mountInsights(items, lot, 'distributions');
  const sectionOf = (t) => t.el.querySelector('[data-wmap-chart-title]')?.closest('div');

  const first = sectionOf(tab);
  assert.ok(first, 'a section is built for the default view');

  const tabButton = (label) =>
    [...tab.el.querySelectorAll('button')].find(b => b.textContent === label);

  tabButton('Correlation')?.click();
  tabButton('Distributions')?.click();

  const again = sectionOf(tab);
  assert.ok(again, 'the section is back after switching away and returning');
  assert.equal(again, first, 'the SAME element is reused — a rebuild would produce a new one');
});

test('insights — a data or grouping change still rebuilds, cache or not', () => {
  // The cache must never outlive the thing it was built from. Only a tab switch
  // reuses; an explicit render() (new data, Group by, axis prefs) invalidates.
  const { items, lot } = lotItems(4);
  const tab = mountInsights(items, lot, 'distributions');
  const sectionOf = (t) => t.el.querySelector('[data-wmap-chart-title]')?.closest('div');

  const first = sectionOf(tab);
  tab.render();
  const afterRender = sectionOf(tab);
  assert.ok(afterRender, 'a section exists after an explicit render');
  assert.notEqual(afterRender, first, 'an explicit render rebuilds rather than reusing a stale section');
});

// ── Sweeps are plots ──────────────────────────────────────────────────────────
// A sweep is a plot with the sweep mark: it is a card on the Plot tab, beside the reader's other plots. The old
// `sweeps` option still works and becomes sweep plots; there is no tab of its own.

function mountWithSweeps(items, lot, defaultView, sweeps, onRemoveSweeps) {
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  const tab = createInsightsTab({ getRingCount: () => 4,
    getItems: () => items,
    getLotStats: () => lot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    defaultView,
    sweeps,
    onRemoveSweeps,
  });
  host.appendChild(tab.el);
  tab.render();
  return tab;
}

const SWEEP = {
  id: 's1', title: 'Vth sweep card',
  series: [{ label: 'A', tests: [1050] }, { label: 'B', tests: [1050] }],
};
// The title is the attribute's VALUE — the card's text also holds its body.
const chartTitleAttrs = (tab) => [...tab.el.querySelectorAll('[data-wmap-chart-title]')].map(c => c.dataset.wmapChartTitle);
const tabLabels = (tab) => [...tab.el.querySelectorAll('button[role="tab"]')].map(b => b.textContent);
const selectedTab = (tab) => tab.el.querySelector('button[role="tab"][aria-selected="true"]')?.textContent;

test('there is no Sweeps tab, whether or not sweeps are defined', () => {
  const { items, lot } = lotItems(2);
  const expected = ['Overview', 'Distributions', 'Correlation', 'Data', 'My charts'];
  assert.deepEqual(tabLabels(mountWithSweeps(items, lot, undefined, undefined)), expected);
  assert.deepEqual(tabLabels(mountWithSweeps(items, lot, undefined, [])), expected);
  assert.deepEqual(tabLabels(mountWithSweeps(items, lot, undefined, [SWEEP])), expected);
});

const later = (ms = 0) => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, what) {
  const end = Date.now() + 2000;
  for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await later(5); }
}

test('sweeps from the old option are cards on the Chart tab, not in Distributions', async () => {
  const { items, lot } = lotItems(2);
  const plotTab = mountWithSweeps(items, lot, 'plot', [SWEEP]);
  assert.equal(selectedTab(plotTab), 'My charts');
  await waitFor(() => chartTitleAttrs(plotTab).includes('Vth sweep card'), 'the sweep card');

  const distTab = mountWithSweeps(items, lot, 'distributions', [SWEEP]);
  assert.ok(!chartTitleAttrs(distTab).includes('Vth sweep card'), 'no sweep card in Distributions');
});

test("defaultView 'sweeps' opens the Chart tab, where sweeps are", () => {
  const { items, lot } = lotItems(2);
  assert.equal(selectedTab(mountWithSweeps(items, lot, 'sweeps', undefined)), 'My charts');
  assert.equal(selectedTab(mountWithSweeps(items, lot, 'sweeps', [SWEEP])), 'My charts');
});

test('a sweep naming no test of this data is kept and says so on its card; deleting one the host supplies tells the host', async () => {
  const { items, lot } = lotItems(2);
  const FOREIGN = { id: 'other', title: 'Other program', series: [{ label: 'A', tests: ['7000..7010'] }] };
  let removed;
  const tab = mountWithSweeps(items, lot, 'plot', [SWEEP, FOREIGN], ids => { removed = ids; });
  const card = await waitFor(() => tab.el.querySelector('[data-wmap-plot-id="other"]'), 'the sweep card');
  assert.match(card.textContent, /not in this lot.*saved with another test program/);
  assert.equal(card.style.opacity, '0.7', 'greyed, not dropped');
  assert.equal(tab.el.querySelector('[data-wmap-plot-id="s1"]').style.opacity, '1');
  card.querySelector('[data-wmap-plot-delete]').click();
  assert.deepEqual(removed, ['other'], 'only the deleted sweep is handed back');
  assert.ok(!tab.el.querySelector('[data-wmap-plot-id="other"]'));
});

// The Plot tab's buttons carry a hover hint: "Add examples", "Import plots…" and the rest do not explain
// themselves, and a card's Edit / Duplicate / Delete are bare words. The hint's text is recorded on the
// button, so this reads it rather than simulating a hover.
test('every button on the Chart tab has a hover hint', async () => {
  const { items, lot } = lotItems(2);
  const plotTab = mountWithSweeps(items, lot, 'plot', [SWEEP]);
  await waitFor(() => chartTitleAttrs(plotTab).includes('Vth sweep card'), 'the sweep card');
  const buttons = [...plotTab.el.querySelectorAll("button")].filter(b => Object.keys(b.dataset).some(k => k.startsWith('wmapPlot')));
  const hooks = buttons.map(b => Object.keys(b.dataset).find(k => k.startsWith('wmapPlot')));
  for (const hook of ['wmapPlotNew', 'wmapPlotImport', 'wmapPlotExport', 'wmapPlotDeleteAll', 'wmapPlotEdit', 'wmapPlotDuplicate', 'wmapPlotDelete']) {
    assert.ok(hooks.includes(hook), `the tab has a ${hook} button`);
  }
  for (const b of buttons) assert.ok((b.dataset.wmapTip ?? '').length > 10, `${b.textContent.trim()} has a hint`);
  // My plots | Examples is a switch, not a button: each segment explains itself.
  const views = [...plotTab.el.querySelectorAll('[data-wmap-plot-views] label')];
  assert.deepEqual(views.map(l => l.textContent), ['My charts', 'Examples']);
  for (const l of views) assert.ok((l.dataset.wmapTip ?? '').length > 10, `${l.textContent} has a hint`);
});

// A segmented control's option can carry a hint; the ones whose labels do not explain themselves do.
test('the Data tab\'s table switcher and the Chart editor\'s tabs explain themselves on hover', async () => {
  const { items, lot } = lotItems(2);
  const tab = mountWithSweeps(items, lot, 'data', undefined);
  const labels = [...tab.el.querySelectorAll('[role=radiogroup][aria-label=Table] button')];
  assert.deepEqual(labels.map(b => b.textContent), ['Statistics', 'Wafers', 'Dies']);
  for (const b of labels) assert.ok((b.dataset.wmapTip ?? '').length > 10, `${b.textContent} has a hint`);
});

// With a stepper field the Overview gains a Reticle cell yield card: the field as a grid, one cell per position in it.
test('the Overview has a Reticle cell yield card when the wafers carry a reticle, and not otherwise', () => {
  const build = (reticleConfig) => {
    const items = Array.from({ length: 2 }, (_, i) => ({
      ...buildWaferMap({
        results: Array.from({ length: 36 }, (_, k) => ({ x: k % 6, y: Math.floor(k / 6), hbin: k % 5 === 0 ? 2 : 1 })),
        waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}` } },
        dieConfig: { width: 10, height: 10 }, passBins: [1], reticleConfig,
      }),
      label: `W${i + 1}`,
    }));
    const lot = analyzeWaferLot(items, {});
    items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
    return { items, lot };
  };
  const withReticle = build({ width: 3, height: 2 });
  const tab = mountInsights(withReticle.items, withReticle.lot);
  assert.ok(cardTitles(tab).includes('Reticle cell yield'), `got ${cardTitles(tab)}`);
  assert.ok(cardTitles(tab).some(t => t.startsWith('Ring yieldHeatmap')) && cardTitles(tab).some(t => t.startsWith('Quadrant yieldHeatmap')), 'beside the ring and quadrant cards');
  const without = build(undefined);
  assert.ok(!cardTitles(mountInsights(without.items, without.lot)).includes('Reticle cell yield'));
});

test('a reticle cell key names its column and row, and the general key parser still leaves it alone', async () => {
  const { parseRegionKey, parseReticleCellKey } = await import('../dist/packages/stats/regions.js');
  assert.deepEqual(parseReticleCellKey('reticle-position:cell:2,1'), { column: 2, row: 1 });
  assert.deepEqual(parseReticleCellKey('reticle-position:cell:10,0'), { column: 10, row: 0 });
  assert.equal(parseReticleCellKey('ring:2'), undefined);
  assert.equal(parseRegionKey('reticle-position:cell:1,0').family, 'unknown');
});

test('the test scatter card names X and Y, states r and n, and prints its settings without the instructions', () => {
  const { items, lot } = lotItems(3);
  const tab = mountInsights(items, lot, 'correlation');
  const card = tab.el.querySelector('[data-wmap-chart-title="Test scatter"]');
  assert.ok(card, 'the scatter card');
  assert.match(card.textContent, /X:/);
  assert.match(card.textContent, /Y:/);
  assert.match(card.textContent, /n = \d+/);
  assert.ok(card.querySelector('[data-wmap-controls]').hasAttribute('data-wmap-noprint'), 'dropdowns do not print');
  tab.destroy();
});

test('Edit as chart on an Insights card opens it as a draft chart with its test filled in, kept only when added', async () => {
  const { items, lot } = lotItems(3);
  let saved;
  const tab = mountInsightsWith(items, lot, { onPlotsChange: p => { saved = p; } });
  const card = boxplotCard(tab);
  assert.deepEqual(cardMenuLabels(card), ['Save as PNG', 'Save data as CSV', 'Copy data', 'Edit as chart', 'About this chart']);
  cardMenuAction(card, 'Edit as chart');
  const win = await waitFor(() => dom.window.document.querySelector('[data-wmap-plot-window]'), 'the chart editor');
  assert.match(win.textContent, /This is a draft/);
  assert.equal(saved, undefined, 'nothing kept yet');
  win.querySelector('[data-wmap-plot-add]').click();
  const plot = (await waitFor(() => saved, 'the host told of the added chart')).at(-1);
  assert.equal(plot.chart, 'box');
  assert.equal(plot.fields.y.test, 1050, 'the section’s test, as the chart’s own field');
  assert.ok(!JSON.stringify(plot).includes('"slot"'), 'a chart of its own follows nothing');
  dom.window.document.querySelector('.wmap-overlay-box button[aria-label^="Close"]')?.click();
});

test('a chart card\'s menu saves and copies the data behind the chart', async () => {
  const { items, lot } = lotItems(3);
  const saved = [];
  const tab = mountInsightsWith(items, lot, { onSaveText: (text, name, mime) => { saved.push({ text: String(text), name, mime }); } });
  const card = boxplotCard(tab);
  cardMenuAction(card, 'Save data as CSV');
  await waitFor(() => saved.length, 'the CSV handed to the host');
  assert.equal(saved[0].mime, 'text/csv');
  assert.match(saved[0].name, /^Test-value-distribution.*\.csv$/);
  const lines = saved[0].text.split('\n');
  assert.match(lines[0], /^Wafer,N,Min,Q1,Median,Q3,Max$/, 'a box is its five-number summary per wafer');
  assert.equal(lines.length, 4, 'a header and a row per wafer');
  let copied = '';
  Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { copied = t; } } });
  cardMenuAction(card, 'Copy data');
  await waitFor(() => copied, 'the data on the clipboard');
  assert.match(copied.split('\n')[0], /^Wafer\tN\tMin\tQ1\tMedian\tQ3\tMax$/, 'tab-separated, to paste into a spreadsheet');
  tab.destroy();
});

test('About this chart shows one line under the card’s heading, and hides it again', () => {
  const { items, lot } = lotItems(3);
  const tab = mountInsightsWith(items, lot, {});
  const card = boxplotCard(tab);
  const line = () => card.querySelector('[data-wmap-card-about]');
  assert.equal(line().textContent, '', 'hidden, and not part of the card’s text');
  cardMenuAction(card, 'About this chart');
  assert.match(line().textContent, /middle half/);
  assert.notEqual(line().style.display, 'none');
  cardMenuAction(card, 'About this chart');
  assert.equal(line().style.display, 'none');
  assert.equal(line().textContent, '');
});
