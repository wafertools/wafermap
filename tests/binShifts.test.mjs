// Test shifts in each fail bin (stats/binShifts.ts): how each fail bin's dies read against the passing dies of their own
// wafer, and the Overview's Tests section that shows it when no test can be judged.

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, click } from './fixtures/domHarness.mjs';

setupDom({ canvasSize: { width: 600, height: 400 } });
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });
window.HTMLElement.prototype.scrollIntoView = function () {};

const { buildWaferMap, analyzeWaferLot } = await import('../dist/index.js');
const { testShiftsByBin, binShiftRule, SHIFT_MIN_DIES } = await import('../dist/packages/stats/binShifts.js');
const { binShiftSentence, shiftText } = await import('../dist/packages/stats/overview.js');
const { seededRandom } = await import('../dist/packages/stats/math.js');
const { createInsightsTab } = await import('../dist/packages/canvas-adapter/insightsTab.js');

const DEFS = [{ testNumber: 1, name: 'leak', unit: 'A' }, { testNumber: 2, name: 'gain' }, { testNumber: 3, name: 'flat' }];

/**
 * Wafers of dies in rows, each wafer's values offset from the last. Every 7th die is bin 3 and reads `leak` 4σ high;
 * every 11th is bin 4 and reads `gain` 4σ low; `flat` never differs.
 */
function lot({ wafers = 3, bin3 = 7, bin4 = 11, defs = DEFS, values = true } = {}) {
  const rnd = seededRandom(11);
  const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
  return Array.from({ length: wafers }, (_, w) => {
    const results = [];
    for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) {
      if (Math.hypot(x, y) > 8.5) continue;
      const i = results.length;
      const hbin = bin3 && i % bin3 === 1 ? 3 : bin4 && i % bin4 === 2 ? 4 : 1;
      results.push({ x, y, hbin, ...(values ? { testValues: {
        1: 100 * w + normal() + (hbin === 3 ? 4 : 0), 2: 50 * w + normal() - (hbin === 4 ? 4 : 0), 3: normal(),
      } } : {}) });
    }
    return { ...buildWaferMap({ results, testDefs: values ? defs : [], waferConfig: { diameter: 200 }, dieConfig: { width: 10, height: 10 } }), label: `W${w + 1}`, waferIndex: w };
  });
}

const cellOf = (shifts, name, bin) => shifts.rows.find((r) => r.def.name === name).cells[shifts.bins.findIndex((b) => b.bin === bin)];

test('each bin is clear on the test that differs in it, with its direction, and on no other', () => {
  const shifts = testShiftsByBin(lot(), DEFS);
  assert.equal(shifts.field, 'hbin');
  assert.deepEqual(shifts.bins.map((b) => b.bin), [3, 4], 'the largest fail bin first');
  assert.ok(cellOf(shifts, 'leak', 3).clear && cellOf(shifts, 'leak', 3).shift > 3);
  assert.ok(cellOf(shifts, 'gain', 4).clear && cellOf(shifts, 'gain', 4).shift < -3);
  for (const [name, bin] of [['leak', 4], ['gain', 3], ['flat', 3], ['flat', 4]]) assert.equal(cellOf(shifts, name, bin).clear, false, `${name} bin ${bin}`);
  assert.equal(shifts.rows.at(-1).def.name, 'flat', 'tests with a clear shift come first');
  assert.equal(shifts.leftOut, false);
});

test('an offset between wafers is not a difference: each die is compared with its own wafer', () => {
  // `leak` steps by 100 from wafer to wafer, and the bin dies of the last wafers are over-represented.
  const maps = [...lot({ wafers: 1, bin3: 40 }), ...lot({ wafers: 3, bin3: 4 }).slice(2)];
  const cell = cellOf(testShiftsByBin(maps, DEFS), 'leak', 3);
  assert.ok(cell.shift > 3 && cell.shift < 5, `${cell.shift}`);
});

test('a bin with too few dies is not compared, and no fail bin gives no table', () => {
  const few = testShiftsByBin(lot({ wafers: 1, bin4: 60 }), DEFS);
  assert.ok(lot({ wafers: 1, bin4: 60 })[0].dies.filter((d) => d.hbin === 4).length < SHIFT_MIN_DIES);
  assert.deepEqual(few.bins.map((b) => b.bin), [3]);
  assert.equal(testShiftsByBin(lot({ bin3: 0, bin4: 0 }), DEFS), null);
});

test('only the tests that differ most are listed, and the rest are counted', () => {
  const shifts = testShiftsByBin(lot(), DEFS, { bins: 1, tests: 2 });
  assert.equal(shifts.bins.length, 1);
  assert.equal(shifts.rows.length, 2);
  assert.equal(shifts.more, 1);
});

test('a cell opens the dies it counts, leaving out a wafer with too few passing dies', () => {
  const maps = lot();
  // The first wafer records `leak` on its fail dies only.
  const results = maps[0].dies.map((d) => ({ x: d.x, y: d.y, hbin: d.hbin, testValues: d.hbin === 1 ? { 2: d.testValues[2], 3: d.testValues[3] } : { ...d.testValues } }));
  maps[0] = { ...buildWaferMap({ results, testDefs: DEFS, waferConfig: { diameter: 200 }, dieConfig: { width: 10, height: 10 } }), label: 'W1', waferIndex: 0 };
  const shifts = testShiftsByBin(maps, DEFS);
  assert.equal(shifts.leftOut, true);
  for (const row of shifts.rows) row.cells.forEach((c, k) => {
    const rule = binShiftRule(maps, shifts.field, row.def.testNumber, shifts.bins[k].bin);
    const n = maps.reduce((sum, m) => sum + m.dies.filter((d) => rule(d, new Set(m.passBins))).length, 0);
    assert.equal(n, c.n, `${row.def.name} bin ${shifts.bins[k].bin}`);
  });
  assert.ok(cellOf(shifts, 'leak', 3).n < cellOf(shifts, 'gain', 3).n);
});

test('the sentence names the largest clear shift, and says so when there is none', () => {
  const maps = lot();
  const shifts = testShiftsByBin(maps, DEFS);
  const word = shifts.lead.cell.shift > 0 ? 'above' : 'below';
  assert.match(binShiftSentence(shifts).text, new RegExp(`^Hard bin ${shifts.lead.bin} dies read ${shifts.lead.def.name} \\d\\.\\dσ ${word} passing dies\\.$`));
  const none = testShiftsByBin(maps, [DEFS[2]]);
  assert.equal(none.lead, undefined);
  assert.equal(binShiftSentence(none).text, 'No fail bin differs clearly from the passing dies on any test.');
  assert.deepEqual([2.84, -2.66, 0.02, -0.01, 12.4].map(shiftText), ['+2.8σ', '−2.7σ', '0.0σ', '0.0σ', '+12σ']);
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits until no card of the Tests section is still being worked out. */
async function drawn(read) {
  for (let i = 0; i < 200 && read().section?.querySelector('[aria-busy]'); i++) await wait(25);
}

function mount(maps) {
  const root = document.getElementById('root');
  root.innerHTML = '';
  const tab = createInsightsTab({
    getRingCount: () => 4, getItems: () => maps, getLotStats: () => (maps.length > 1 ? analyzeWaferLot(maps) : undefined),
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
  });
  root.appendChild(tab.el);
  tab.el.style.display = 'flex';
  tab.render();
  const read = () => {
    const section = tab.el.querySelector('[data-wmap-overview-section="tests"]');
    const titles = section ? [...section.querySelectorAll('[data-wmap-chart-title]')].map((c) => c.dataset.wmapChartTitle) : [];
    return { tab, section, titles };
  };
  return read;
}

/** The Overview once its Tests section is complete. */
async function overview(maps) {
  const read = mount(maps);
  await drawn(read);
  return read();
}

test('with no test that can be judged, Tests shows the shifts and Tests by wafer', async () => {
  const { tab, section, titles } = await overview(lot());
  assert.deepEqual(titles, ['Test shifts in each fail bin', 'Tests by wafer (z-scores)']);
  assert.match(section.querySelector('[data-wmap-overview-sentence]').textContent, /^Hard bin [34] dies read (leak|gain) /);
  assert.equal(section.querySelector('[aria-busy]'), null);
  const card = section.querySelector('[data-wmap-chart-title="Test shifts in each fail bin"]');
  assert.deepEqual([...card.querySelectorAll('th')].map((th) => th.textContent.replace(/ \(\d+\)$/, '')), ['Test', 'Bin 3', 'Bin 4']);
  const cell = card.querySelector('tbody td:nth-child(2)');
  assert.equal(cell.tabIndex, 0);
  assert.match(cell.dataset.wmapTip, /^96 dies with a value/);
  const opened = () => document.querySelector('[data-wmap-drilldown-menu]');
  click(window, cell);
  assert.match(opened().getAttribute('aria-label'), /in hard bin 3 with a value for (leak|gain)/);
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  opened()?.remove();
  // The same from the keyboard.
  cell.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.match(opened().getAttribute('aria-label'), /in hard bin 3 with a value for (leak|gain)/);
  tab.destroy?.();
});

test('without fail bins Tests shows Tests by wafer alone; one wafer shows the shifts alone', async () => {
  const passing = await overview(lot({ bin3: 0, bin4: 0 }));
  assert.deepEqual(passing.titles, ['Tests by wafer (z-scores)']);
  assert.equal(passing.section.querySelector('[data-wmap-overview-sentence]'), null);
  passing.tab.destroy?.();
  const one = await overview(lot({ wafers: 1 }));
  assert.deepEqual(one.titles, ['Test shifts in each fail bin']);
  one.tab.destroy?.();
  const neither = await overview(lot({ wafers: 1, bin3: 0, bin4: 0 }));
  assert.equal(neither.section, null);
  neither.tab.destroy?.();
});

test('a lot with a limit, or with no tests, keeps its Tests section as it was', async () => {
  const limited = await overview(lot({ defs: [{ ...DEFS[0], limitHigh: 250 }, DEFS[1], DEFS[2]] }));
  assert.ok(!limited.titles.includes('Test shifts in each fail bin'));
  assert.ok(limited.titles.some((t) => /pass rate|outside limits/i.test(t)), limited.titles.join());
  limited.tab.destroy?.();
  const bare = await overview(lot({ values: false }));
  assert.equal(bare.section, null);
  bare.tab.destroy?.();
});

test('Tests by wafer is drawn after the rest of the Overview, and not at all once the tab has gone', async () => {
  const read = mount(lot());
  const first = read();
  assert.ok(!first.titles.includes('Tests by wafer (z-scores)'));
  assert.ok(first.section.querySelector('[aria-busy]'), 'its place is held');
  await drawn(read);
  assert.ok(read().titles.includes('Tests by wafer (z-scores)'));
  assert.equal(read().section.querySelector('[aria-busy]'), null);
  first.tab.destroy?.();

  const gone = mount(lot())();
  gone.tab.destroy();
  await wait(500);
  assert.equal(gone.section.querySelector('[data-wmap-chart-title="Tests by wafer (z-scores)"]'), null);
});

test('a section whose grid finds no difference between wafers, with no fail bin, is taken away', async () => {
  const flat = lot({ bin3: 0, bin4: 0 }).map((m) => ({ ...m, dies: m.dies.map((d) => ({ ...d, testValues: { 1: 1, 2: 2, 3: 3 } })) }));
  const view = await overview(flat);
  assert.equal(view.section, null);
  assert.ok(![...view.tab.el.querySelectorAll('[data-wmap-section-link]')].some((b) => b.textContent === 'Tests'));
  view.tab.destroy?.();
});
