// The Insights Data tab (canvas-adapter/dataTab.ts) and the virtual table under
// its Dies and Wafers views. DOM chrome and exported text, never pixels.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'DOMRect']) {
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
const { createVirtualTable } = await import('../dist/packages/canvas-adapter/virtualTable.js');

const DEFS = [
  { testNumber: 1050, name: 'vth', unit: 'V', limitLow: 0.4, limitHigh: 0.6 },
  { testNumber: 1060, name: 'idsat', unit: 'A' },
];

function lotItems(count, dieCount = 24) {
  const mk = (i) => buildWaferMap({
    results: Array.from({ length: dieCount }, (_, k) => ({
      x: k % 6, y: Math.floor(k / 6), hbin: k % 7 === 0 ? 2 : 1,
      // Die 3 of every wafer has no idsat result: the long layout must skip it.
      testValues: k === 3 ? { 1050: 0.5 + k / 1000 } : { 1050: 0.5 + (i * 24 + k) / 1000, 1060: 0.001 + k / 1e5 },
    })),
    waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}`, split: i % 2 ? 'FF' : 'TT' } },
    dieConfig: { width: 10, height: 10 },
    passBins: [1], testDefs: DEFS,
  });
  const items = Array.from({ length: count }, (_, i) => ({ ...mk(i), label: `W${i + 1}` }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

function mount(items, lot, view = 'data', extra = {}) {
  const host = dom.window.document.getElementById('host');
  host.innerHTML = '';
  const tab = createInsightsTab({
    getItems: () => items, getLotStats: () => lot,
    getRingCount: () => 4, getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    defaultView: view, ...extra,
  });
  host.appendChild(tab.el);
  tab.render();
  return tab;
}

const click = (el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
const dataRoot = (tab) => tab.el.querySelector('[data-wmap-data-tab]');
const choose = (tab, view) => click(tab.el.querySelector(`[data-wmap-data-view="${view}"]`));
const drawnRows = (tab) => [...dataRoot(tab).querySelectorAll('tbody tr[aria-rowindex]')];

// ── Tab structure ────────────────────────────────────────────────────────────

test('Data then Chart are the last tabs, whether or not sweeps are defined (sweeps are charts)', () => {
  const { items, lot } = lotItems(2);
  const tab = mount(items, lot, 'overview');
  const labels = [...tab.el.querySelectorAll('[role="tab"]')].map(b => b.textContent);
  assert.deepEqual(labels, ['Overview', 'Distributions', 'Correlation', 'Data', 'My charts']);
  const withSweeps = mount(items, lot, 'overview', { sweeps: [{ id: 's', title: 'S', series: [{ label: 'A', tests: [1050] }] }] });
  assert.deepEqual([...withSweeps.el.querySelectorAll('[role="tab"]')].slice(-3).map(b => b.textContent), ['Correlation', 'Data', 'My charts']);
});

test('the Overview no longer carries the test tables, and points at the Data tab', () => {
  const { items, lot } = lotItems(2);
  const tab = mount(items, lot, 'overview');
  assert.ok(![...tab.el.querySelectorAll('button')].some(b => /CSV$/.test(b.textContent)), 'no CSV buttons on the Overview');
  const link = tab.el.querySelector('[data-wmap-open-data-tab]');
  assert.ok(link, 'a link to the Data tab');
  click(link);
  assert.ok(dataRoot(tab), 'the Data tab opened');
});

test('Statistics is the default view, and keeps the test-values table and its export', () => {
  const { items, lot } = lotItems(3);
  const tab = mount(items, lot);
  assert.equal(tab.el.querySelector('[data-wmap-data-view="statistics"]').getAttribute('aria-checked'), 'true');
  // One Copy / Export CSV row, as in Wafers and Dies; the tables publish their export to it rather than carry buttons.
  assert.ok(dataRoot(tab).querySelector('[data-wmap-data-export]') && dataRoot(tab).querySelector('[data-wmap-data-copy]'));
  assert.ok(dataRoot(tab).querySelector('[data-wmap-table-csv="test-values"]'), 'the test-values table offers its export');
  assert.ok(![...dataRoot(tab).querySelectorAll('button')].some(b => /CSV$/.test(b.textContent) && !b.dataset.wmapDataExport), 'no per-table CSV buttons');
  assert.match(dataRoot(tab).textContent, /vth/);
});

test('with Group by, Statistics shows one block per group', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot);
  const trigger = [...tab.el.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? '').toLowerCase() === 'group by');
  click(trigger);
  const option = [...dom.window.document.querySelectorAll('[role="option"]')].find(o => o.textContent.trim().startsWith('Split'));
  assert.ok(option, 'the split field is offered');
  click(option);
  const blocks = [...dataRoot(tab).querySelectorAll('[data-wmap-stats-group]')].map(b => b.dataset.wmapStatsGroup);
  assert.deepEqual(blocks.sort(), ['Split: FF', 'Split: TT']);
});

// ── Dies ─────────────────────────────────────────────────────────────────────

test('Dies: only the rows in view are drawn, and every die is counted', () => {
  const { items, lot } = lotItems(2, 600);
  const tab = mount(items, lot);
  choose(tab, 'dies');
  const total = items.reduce((n, it) => n + it.dies.length, 0);
  assert.ok(drawnRows(tab).length > 0 && drawnRows(tab).length < 100, `drawn ${drawnRows(tab).length}`);
  assert.equal(dataRoot(tab).querySelector('table').getAttribute('aria-rowcount'), String(total + 1));
  assert.match(dataRoot(tab).querySelector('[data-wmap-data-note]').textContent, new RegExp(`${total.toLocaleString()} dies on 2 wafers`));
});

test('Dies: wide export is the table in the order shown, a column per test, plain numbers', async () => {
  const { items, lot } = lotItems(2, 24);
  let saved;
  const tab = mount(items, lot, 'data', { onSaveText: (c, n, m) => { saved = { c, n, m }; } });
  choose(tab, 'dies');
  // Sort by Vth, descending (two clicks).
  const th = [...dataRoot(tab).querySelectorAll('th')].find(t => t.textContent.startsWith('vth'));
  click(th); click(th);
  click(dataRoot(tab).querySelector('[data-wmap-data-export]'));
  assert.equal(saved.n, 'die-list.csv');
  assert.equal(typeof saved.c, 'string');
  const lines = saved.c.split('\n');
  const header = lines[0].split(',');
  assert.ok(header.includes('vth (V)') && header.includes('idsat (A)'), lines[0]);
  const vth = lines.slice(1).map(l => Number(l.split(',')[header.indexOf('vth (V)')]));
  assert.equal(vth.length, 48);
  assert.deepEqual(vth, [...vth].sort((a, b) => b - a), 'rows follow the sort on screen');
  assert.ok(vth.every(Number.isFinite), 'values are plain numbers, not "534 mV"');
});

test('Dies: switching to Long keeps the sort, writes a row per die per test, and skips a missing result', async () => {
  const { items, lot } = lotItems(2, 24);
  let saved;
  const tab = mount(items, lot, 'data', { onSaveText: (c, n) => { saved = { c, n }; } });
  choose(tab, 'dies');
  const th = [...dataRoot(tab).querySelectorAll('th')].find(t => t.textContent.startsWith('vth'));
  click(th); click(th);
  click(tab.el.querySelector('[data-wmap-data-layout="long"]'));
  assert.equal(drawnRows(tab).length > 0, true, 'the table is still there');
  assert.equal(th.getAttribute('aria-sort'), 'descending', 'and still sorted');
  click(dataRoot(tab).querySelector('[data-wmap-data-export]'));
  assert.equal(saved.n, 'die-list-long.csv');
  const text = typeof saved.c === 'string' ? saved.c : await saved.c.text();
  const lines = text.split('\n');
  const header = lines[0].split(',');
  for (const h of ['Test', 'Test number', 'Unit', 'Value']) assert.ok(header.includes(h), h);
  const rows = lines.slice(1);
  // 48 dies × 2 tests, less the 2 dies (one per wafer) with no idsat result.
  assert.equal(rows.length, 48 * 2 - 2);
  assert.ok(rows.every(r => r.split(',')[header.indexOf('Value')] !== ''));
  assert.match(dataRoot(tab).querySelector('[data-wmap-data-how]').textContent, /Long format/);
});

test('Dies: Copy is offered for a small table and puts tab-separated text on the clipboard', async () => {
  const { items, lot } = lotItems(2, 24);
  let copied;
  Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async (t) => { copied = t; } }, configurable: true });
  const tab = mount(items, lot);
  choose(tab, 'dies');
  const btn = dataRoot(tab).querySelector('[data-wmap-data-copy]');
  assert.equal(btn.disabled, false);
  click(btn);
  await new Promise(r => setTimeout(r, 10));
  assert.ok(copied.split('\n')[0].includes('\t'));
  assert.equal(copied.split('\n').length, 49);
});

test('Dies: Copy is refused, with the reason, for a table too big to paste', () => {
  const { items, lot } = lotItems(1, 24);
  items[0] = { ...items[0], dies: Array.from({ length: 40000 }, (_, i) => ({ x: i % 200, y: Math.floor(i / 200), hbin: 1, testValues: { 1050: 0.5, 1060: 0.001 } })) };
  const tab = mount(items, lot);
  choose(tab, 'dies');
  assert.equal(dataRoot(tab).querySelector('[data-wmap-data-copy]').disabled, true);
});

// ── Wafers ───────────────────────────────────────────────────────────────────

test('Wafers: a row per wafer with the lot yield figure, metadata and per-test means', () => {
  const { items, lot } = lotItems(3);
  let saved;
  const tab = mount(items, lot, 'data', { onSaveText: (c, n) => { saved = { c, n }; } });
  choose(tab, 'wafers');
  assert.equal(drawnRows(tab).length, 3);
  const heads = [...dataRoot(tab).querySelectorAll('th')].map(t => t.textContent);
  for (const h of ['Wafer', 'Split', 'Dies', 'Yield %', 'vth (V) mean']) assert.ok(heads.includes(h), `${h} in ${heads}`);
  // The numbers come first; what differs between wafers follows them; what is the same on every wafer is said once.
  assert.ok(heads.indexOf('Yield %') < heads.indexOf('vth (V) mean') && heads.indexOf('vth (V) mean') < heads.indexOf('Split'), `numbers before attributes: ${heads}`);
  assert.ok(!heads.includes('Lot'), 'the lot, the same on every wafer, is not repeated down a column');
  // Named once, behind a link that opens them as a list (the lot details strip's card), not a run-on line.
  const shared = dataRoot(tab).querySelector('[data-wmap-data-shared]');
  assert.match(shared.textContent, /^\d+ fields? (is|are) the same on every wafer ▸$/);
  click(shared);
  const card = dom.window.document.querySelector('[role="dialog"][aria-label="Fields the same on every wafer"]');
  assert.ok(card, 'the link opens the field card');
  assert.match(card.textContent, /Lot\s*LOT1/);
  assert.equal(shared.getAttribute('aria-expanded'), 'true');
  card.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(dom.window.document.querySelector('[aria-label="Fields the same on every wafer"]'), null, 'Escape closes it');
  click(dataRoot(tab).querySelector('[data-wmap-data-export]'));
  assert.equal(saved.n, 'wafers.csv');
  const lines = saved.c.split('\n');
  const header = lines[0].split(',');
  assert.ok(header.includes('Lot'), 'the export keeps every attribute');
  assert.equal(lines.length, 4);
  const yieldCol = header.indexOf('Yield %');
  lines.slice(1).forEach((l, i) => {
    // Written to 15 significant digits, so equal to the lot's figure to far beyond display.
    assert.ok(Math.abs(Number(l.split(',')[yieldCol]) - lot.lotYieldSeries[i].yieldPercent) < 1e-9, 'the same yield every other panel reports');
  });
  assert.deepEqual(lines.slice(1).map(l => l.split(',')[header.indexOf('Split')]), ['TT', 'FF', 'TT']);
});

// ── Statistics compared across groups ───────────────────────────────────────

test('Statistics: with Group by on, one table compares every test across the groups, with its own CSV', () => {
  const { items, lot } = lotItems(4);
  let saved;
  const tab = mount(items, lot, 'data', { onSaveText: (c, n) => { saved = { c: String(c), n }; } });
  dom.window.document.body.appendChild(tab.el);
  tab.el.querySelector('[data-wmap-select="group-by"]').click();
  [...dom.window.document.querySelectorAll('[role="option"]')].find(o => /^Split/.test(o.textContent)).click();
  choose(tab, 'statistics');
  const box = dataRoot(tab).querySelector('[data-wmap-group-stats]');
  assert.ok(box, 'a comparison above the group tables');
  assert.match(box.textContent, /Compared across Split/);
  const heads = [...box.querySelectorAll('th')].map(t => t.textContent);
  assert.deepEqual(heads.slice(0, 4), ['Test', 'Split', 'N', 'Min']);
  assert.ok(heads.includes('Ppk') && heads.includes('Limit yield %'));
  const rows = [...box.querySelectorAll('tbody tr[aria-rowindex]')].map(r => [...r.children].map(c => c.textContent));
  assert.equal(rows.length, 4, 'two tests in two groups');
  // A test\'s groups sit side by side.
  assert.equal(rows[0][0], rows[1][0]);
  assert.deepEqual([rows[0][1], rows[1][1]].sort(), ['FF', 'TT']);
  assert.notEqual(rows[0][0], rows[2][0]);
  // Several tables on the view: Export CSV asks which.
  click(dataRoot(tab).querySelector('[data-wmap-data-export]'));
  const choice = [...dom.window.document.querySelectorAll('[role="menuitem"]')].find(i => /Compared across Split/.test(i.textContent));
  assert.ok(choice, 'the comparison is offered by its title');
  click(choice);
  assert.match(saved.n, /^statistics-by-split\.csv$/);
  const lines = saved.c.split('\n');
  assert.equal(lines[0], 'Test number,Test,Unit,Split,N,Min,Q1,Median,Mean,Q3,Max,Std dev,Below lo,Above hi,Ppk,Limit yield %');
  assert.equal(lines.length, 5);
  tab.destroy();
});

test('Statistics: without groups there is no comparison, only the one table as before', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot, 'data');
  choose(tab, 'statistics');
  assert.equal(dataRoot(tab).querySelector('[data-wmap-group-stats]'), null);
  tab.destroy();
});

// ── Shaded cells ─────────────────────────────────────────────────────────────

const shadeOf = (cell) => cell.style.background || cell.style.backgroundColor || '';
const cellsOf = (root, header) => {
  const heads = [...root.querySelectorAll('th')].map(t => t.textContent);
  const at = heads.indexOf(header);
  return [...root.querySelectorAll('tbody tr[aria-rowindex]')].map(r => r.children[at]);
};

/** Three wafers, the third of which loses about half its dies to bin 2: a wafer well short of the lot. */
function lotItemsOneShort() {
  const mk = (i) => buildWaferMap({
    results: Array.from({ length: 24 }, (_, k) => ({
      x: k % 6, y: Math.floor(k / 6), hbin: (i === 2 ? k % 2 === 0 : k % 7 === 0) ? 2 : 1,
      testValues: { 1050: 0.5 + (i * 24 + k) / 1000, 1060: 0.001 + k / 1e5 },
    })),
    waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}`, split: i % 2 ? 'FF' : 'TT' } },
    dieConfig: { width: 10, height: 10 }, passBins: [1], testDefs: DEFS,
  });
  const items = Array.from({ length: 3 }, (_, i) => ({ ...mk(i), label: `W${i + 1}` }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

test('Wafers: a wafer short of the lot\'s yield is tinted by the summary report\'s rule, and a lot with nothing wrong has no tint', () => {
  const { items: even, lot: evenLot } = lotItems(3);
  const level = mount(even, evenLot, 'data');
  choose(level, 'wafers');
  assert.ok(cellsOf(dataRoot(level), 'Yield %').every(c => shadeOf(c) === ''), 'equal yields: no tint at all');
  level.destroy();
  const { items, lot } = lotItemsOneShort();
  const tab = mount(items, lot, 'data');
  choose(tab, 'wafers');
  const yields = cellsOf(dataRoot(tab), 'Yield %').map(shadeOf);
  assert.match(yields[2], /--wmap-data-shortfall-3/, 'the short wafer, four points or more below, strongest');
  assert.equal(yields[0], '', 'a wafer above the lot is not tinted');
  tab.destroy();
});

test('Wafers: each test mean is blue below the lot\'s average and warm above', () => {
  const { items, lot } = lotItems(3);
  const tab = mount(items, lot, 'data');
  choose(tab, 'wafers');
  const root = dataRoot(tab);
  const means = cellsOf(root, 'vth (V) mean');
  assert.match(shadeOf(means[0]), /--wmap-data-signed-low/, 'the lowest wafer is blue');
  assert.match(shadeOf(means[2]), /--wmap-data-signed-high/, 'the highest is warm');
  assert.equal(shadeOf(means[1]), '', 'the middle one, at the average, is not shaded');
  tab.destroy();
});

test('Statistics compared across groups: the mean among the groups is shaded, and the share inside limits only when a group falls short', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot, 'data');
  dom.window.document.body.appendChild(tab.el);
  tab.el.querySelector('[data-wmap-select="group-by"]').click();
  [...dom.window.document.querySelectorAll('[role="option"]')].find(o => /^Split/.test(o.textContent)).click();
  choose(tab, 'statistics');
  const box = dataRoot(tab).querySelector('[data-wmap-group-stats]');
  const means = cellsOf(box, 'Mean');
  // Two groups differ: one is blue and the other warm, for each test that differs.
  const shaded = means.map(shadeOf).filter(Boolean);
  assert.ok(shaded.length >= 2, `some means are shaded: ${means.map(shadeOf)}`);
  assert.ok(shaded.some(x => /--wmap-data-signed-low/.test(x)) && shaded.some(x => /--wmap-data-signed-high/.test(x)), 'one group below, one above');
  assert.ok(cellsOf(box, 'Limit yield %').every(c => shadeOf(c) === ''), 'groups with the same share inside limits are not tinted: nothing is wrong');
  tab.destroy();
});

test('Comparison by group: each group\'s mean is shaded among the groups, blue below and warm above, with the numbers still printed', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot, 'distributions');
  dom.window.document.body.appendChild(tab.el);
  tab.el.querySelector('[data-wmap-select="group-by"]').click();
  [...dom.window.document.querySelectorAll('[role="option"]')].find(o => /^Split/.test(o.textContent)).click();
  const row = tab.el.querySelector('[data-wmap-compare-test]').closest('tr');
  const groupCells = [...row.children].slice(1, 3);
  assert.ok(groupCells.every(c => /\d/.test(c.textContent)), 'the means are printed');
  const shades = groupCells.map(shadeOf);
  assert.ok(shades.every(Boolean), `both group means are shaded: ${shades}`);
  assert.notEqual(shades[0], shades[1]);
  assert.ok(shades.some(x => /--wmap-data-signed-low/.test(x)) && shades.some(x => /--wmap-data-signed-high/.test(x)), 'one below, one above');
  tab.destroy();
});

test('Dies: a reading outside its test\'s limits is tinted warm', () => {
  const { items: base, lot } = lotItems(1);
  const set = (d, v) => ({ ...d, testValues: { ...d.testValues, 1050: v } });
  // One reading above the high limit of 0.6 and one below the low limit of 0.4.
  const items = [{ ...base[0], dies: base[0].dies.map((d, i) => (i === 2 ? set(d, 0.9) : i === 5 ? set(d, 0.1) : d)) }];
  const tab = mount(items, lot, 'data');
  choose(tab, 'dies');
  const root = dataRoot(tab);
  const heads = [...root.querySelectorAll('th')].map(t => t.textContent);
  const col = heads.findIndex(h => /^vth/.test(h));
  const shades = [...root.querySelectorAll('tbody tr[aria-rowindex]')].map(r => shadeOf(r.children[col]));
  const def = DEFS[0];
  const outside = items[0].dies.filter(d => { const v = d.testValues?.[1050]; return v !== undefined && ((def?.limitLow !== undefined && v < def.limitLow) || (def?.limitHigh !== undefined && v > def.limitHigh)); }).length;
  assert.equal(outside, 2, 'two readings are outside the limits');
  assert.equal(shades.filter(Boolean).length, 2, 'exactly the dies outside the limits are tinted');
  tab.destroy();
});

// ── The virtual table ────────────────────────────────────────────────────────

function table(n, extra = {}) {
  const rows = Array.from({ length: n }, (_, i) => ({ id: i, v: (i * 7919) % 1000, s: `r${i}` }));
  const t = createVirtualTable({
    columns: [
      { header: 'id', get: r => String(r.id), numeric: true, sortKey: r => r.id },
      { header: 'v', get: r => `${r.v} units`, numeric: true, sortKey: r => r.v },
      { header: 's', get: r => r.s },
    ],
    rows, ariaLabel: 'test', ownerDocument: dom.window.document, ...extra,
  });
  dom.window.document.getElementById('host').replaceChildren(t.el);
  return { t, rows };
}

test('virtual table: a window of rows plus spacers, never all of them', () => {
  const { t } = table(10000);
  const { first, last } = t.drawnRange();
  assert.equal(first, 0);
  assert.ok(last < 100);
  const trs = t.el.querySelectorAll('tbody tr');
  assert.equal(trs.length, last - first + 1 + 2, 'rows plus the two spacers');
  assert.equal(t.el.querySelector('table').getAttribute('aria-rowcount'), '10001');
});

test('virtual table: scrolling moves the window and the spacers keep the height', () => {
  const { t } = table(10000);
  t.el.scrollTop = 5000 * 24;
  t.el.dispatchEvent(new dom.window.Event('scroll'));
  return new Promise(resolve => dom.window.requestAnimationFrame(() => {
    const { first, last } = t.drawnRange();
    assert.ok(first > 4900 && last < 5200, `${first}..${last}`);
    const spacers = [...t.el.querySelectorAll('tbody tr[aria-hidden]')].map(tr => parseInt(tr.firstElementChild.style.height, 10));
    assert.equal(spacers[0] + (last - first + 1) * 24 + spacers[1], 10000 * 24);
    resolve();
  }));
});

test('virtual table: a walk of orderedRows is not disturbed by a sort or new rows made while it runs', () => {
  // A large export yields to the page between slices, and the header is still clickable: the file must hold every row once,
  // in the order it was started in.
  const { t, rows } = table(50);
  const started = [...t.orderedRows()].map(r => r.id);
  const walk = t.orderedRows()[Symbol.iterator]();
  const seen = [walk.next().value.id, walk.next().value.id];
  t.el.querySelectorAll('thead th')[1].click();                 // sort by v mid-walk
  seen.push(walk.next().value.id);
  t.el.querySelectorAll('thead th')[1].click();                 // and again, descending
  t.setRows(rows.slice(0, 10));                                 // and the rows are replaced
  for (let r = walk.next(); !r.done; r = walk.next()) seen.push(r.value.id);
  assert.deepEqual(seen, started, 'every row once, in the order the walk began in');
  assert.equal(new Set(seen).size, 50);
});

test('virtual table: sorting orders by key, numbers by value, and orderedRows follows it', () => {
  const { t, rows } = table(200);
  const th = t.el.querySelectorAll('th')[1];
  click(th);
  const asc = [...t.orderedRows()].map(r => r.v);
  assert.deepEqual(asc, rows.map(r => r.v).sort((a, b) => a - b));
  click(th);
  assert.deepEqual([...t.orderedRows()].map(r => r.v), asc.slice().reverse());
  assert.equal(th.getAttribute('aria-sort'), 'descending');
  assert.equal([...t.el.querySelectorAll('th')].filter(h => h.getAttribute('aria-sort') !== 'none').length, 1);
});

test('virtual table: setRows keeps the sort', () => {
  const { t } = table(50);
  click(t.el.querySelectorAll('th')[0]);
  click(t.el.querySelectorAll('th')[0]);                       // id descending
  t.setRows(Array.from({ length: 5 }, (_, i) => ({ id: i, v: 0, s: '' })));
  assert.deepEqual([...t.orderedRows()].map(r => r.id), [4, 3, 2, 1, 0]);
});

test('virtual table: rows with no value sort last in either direction', () => {
  const rows = [{ k: 3 }, { k: undefined }, { k: 1 }, { k: 2 }];
  const t = createVirtualTable({
    columns: [{ header: 'k', get: r => String(r.k ?? ''), sortKey: r => r.k }],
    rows, ariaLabel: 't', ownerDocument: dom.window.document,
  });
  const th = t.el.querySelector('th');
  click(th);
  assert.deepEqual([...t.orderedRows()].map(r => r.k), [1, 2, 3, undefined]);
  click(th);
  assert.deepEqual([...t.orderedRows()].map(r => r.k), [3, 2, 1, undefined]);
});

test('virtual table: a header is operable from the keyboard', () => {
  const { t } = table(20);
  const th = t.el.querySelectorAll('th')[1];
  assert.equal(th.tabIndex, 0);
  th.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(th.getAttribute('aria-sort'), 'ascending');
});

test('Statistics By Wafer: one table, a row per test and wafer, with dies below and above the limits', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot, 'data');
  dom.window.document.body.appendChild(tab.el);
  choose(tab, 'statistics');
  dataRoot(tab).querySelector('[data-wmap-select="stats-by"]').click();
  [...dom.window.document.querySelectorAll('[role="option"]')].find(o => o.textContent.trim() === 'Wafer').click();
  const box = dataRoot(tab).querySelector('[data-wmap-group-stats]');
  assert.ok(box, 'the comparison table');
  assert.match(box.textContent, /Compared across Wafer/);
  const heads = [...box.querySelectorAll('th')].map(t => t.textContent);
  assert.ok(heads.includes('Below lo') && heads.includes('Above hi'), heads.join());
  const rows = [...box.querySelectorAll('tbody tr[aria-rowindex]')];
  assert.equal(rows.length, 8, 'two tests on four wafers');
  tab.destroy();
});

test('Wafers: each hard bin is a column of dies and share, and Yield-eligible dies only when it differs from Dies', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot, 'data');
  choose(tab, 'wafers');
  const heads = [...dataRoot(tab).querySelectorAll('thead th')].map(t => t.textContent);
  assert.ok(heads.some(h => /^Bin 1 \(pass\)/.test(h)), heads.join());
  assert.ok(heads.findIndex(h => /^Bin 1 \(pass\)/.test(h)) < heads.findIndex(h => /^Bin \d+$/.test(h)), 'pass bins first');
  assert.ok(!heads.includes('Yield-eligible dies'), 'every die is yield-eligible here');
  const cell = dataRoot(tab).querySelector('tbody tr[aria-rowindex]').children[heads.findIndex(h => /^Bin 1/.test(h))].textContent;
  assert.match(cell, /^\d[\d,]* · \d+\.\d%$/);
  tab.destroy();
});

// ── Dies: the fields of each die's wafer ─────────────────────────────────────

test('Dies: a wafer field that groups the wafers is a column after Wafer, with each die\'s own value, and is in the export', async () => {
  const { items, lot } = lotItems(4);
  let saved;
  const tab = mount(items, lot, 'data', { onSaveText: (c, n) => { saved = { c, n }; } });
  choose(tab, 'dies');
  const heads = [...dataRoot(tab).querySelectorAll('th')].map(t => t.textContent);
  assert.equal(heads[0], 'Wafer');
  assert.equal(heads[1], 'Split', `the grouping field follows Wafer: ${heads}`);
  assert.ok(!heads.includes('Lot'), 'a field the same on every wafer is not a column');
  // Named behind the link, as in the Wafers table.
  assert.match(dataRoot(tab).querySelector('[data-wmap-data-shared]').textContent, /the same on every wafer/);
  // A filter on it narrows the dies; a die's value is its own wafer's.
  const cells = drawnRows(tab).map(r => [...r.children].map(c => c.textContent));
  for (const c of cells) assert.equal(c[1], Number(c[0].slice(1)) % 2 ? 'TT' : 'FF', `${c[0]} is ${c[1]}`);
  click(dataRoot(tab).querySelector('[data-wmap-data-export]'));
  const text = typeof saved.c === 'string' ? saved.c : await saved.c.text();
  const [header, ...lines] = text.trim().split('\n');
  const h = header.split(',');
  assert.ok(h.includes('Split') && h.includes('Lot'), `both are in the export: ${header}`);
  const w = h.indexOf('Wafer'), sp = h.indexOf('Split');
  assert.deepEqual([...new Set(lines.map(l => l.split(',')).map(c => `${c[w]}=${c[sp]}`))].sort(), ['W1=TT', 'W2=FF', 'W3=TT', 'W4=FF']);
  tab.destroy();
});

test('Dies: with Group by set, its field comes first', () => {
  const { items, lot } = lotItems(4);
  const tab = mount(items, lot, 'data');
  tab.el.querySelector('[data-wmap-select="group-by"]').click();
  [...dom.window.document.querySelectorAll('[role="option"]')].find(o => /^Split/.test(o.textContent)).click();
  choose(tab, 'dies');
  const heads = [...dataRoot(tab).querySelectorAll('th')].map(t => t.textContent);
  assert.equal(heads[1], 'Split');
  tab.destroy();
});

test('Columns sets cards, so the Data tab, which is tables, has no Columns control and ignores its keys', () => {
  const { items, lot } = lotItems(3);
  const tab = mount(items, lot, 'overview');
  assert.ok(tab.el.querySelector('[data-wmap-select="insights-columns"]'), 'Overview has Columns');
  click(tab.el.querySelector('[data-wmap-insights-tab="data"]'));
  assert.equal(tab.el.querySelector('[data-wmap-select="insights-columns"]'), null, 'the Data tab has none');
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '2', bubbles: true }));
  click(tab.el.querySelector('[data-wmap-insights-tab="overview"]'));
  assert.equal(tab.el.querySelector('[data-wmap-select="insights-columns"]').textContent.replace(/\s*▾\s*$/, '').trim(), 'Auto', 'a key pressed on the Data tab changed nothing');
  tab.destroy();
});

test('Dies: a Pass / fail column after the bins, by each die\'s wafer\'s pass bins, plotted as the Pass / fail field', () => {
  const { items, lot } = lotItems(2);
  const tab = mount(items, lot, 'data');
  choose(tab, 'dies');
  const heads = [...dataRoot(tab).querySelectorAll('thead tr:first-child th')].map(t => t.textContent);
  const at = heads.indexOf('Pass / fail');
  assert.ok(at > heads.indexOf('Hard bin'), `after the bins: ${heads}`);
  const rows = drawnRows(tab).map(r => [...r.children].map(c => c.textContent));
  const hb = heads.indexOf('Hard bin');
  for (const c of rows) assert.equal(c[at], c[hb] === '1' ? 'Pass' : 'Fail', `bin ${c[hb]} is ${c[at]}`);
  tab.destroy();
});
