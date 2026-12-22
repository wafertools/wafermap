/** What a surface says and draws when an optional part, or the analysis behind it, is not there. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './fixtures/domHarness.mjs';
import { buildWaferMap } from '../dist/index.js';
import { buildView } from '../dist/packages/renderer/buildView.js';
import { analyzeWaferLot, renderWaferReportHtml } from '../dist/packages/stats/index.js';
import { whereSentence, whySentence } from '../dist/packages/stats/overview.js';
import { renderWaferGallery, renderWaferMap } from '../dist/packages/canvas-adapter/index.js';

const NOTHING = /No region, pattern or test site stands out/;
const NOT_ANALYSED = 'Regions, patterns and test sites have not been analysed.';
const wafer = (id, split = 'A') => ({
  ...buildWaferMap({
    results: Array.from({ length: 81 }, (_, i) => ({ x: i % 9, y: Math.floor(i / 9), hbin: i % 9 > 6 ? 2 : 1, testValues: { 100: 1 + (i % 7) * 0.1 } })),
    waferConfig: { diameter: 100, metadata: { waferId: id, split } }, dieConfig: { width: 10, height: 10 }, passBins: [1],
    testDefs: [{ testNumber: 100, name: 'Vt' }],
  }), label: id,
});
const until = async cond => { for (let i = 0; i < 300 && !cond(); i++) await new Promise(r => setTimeout(r, 10)); return cond(); };
const sentence = (root, id) => [...root.querySelectorAll(`[data-wmap-overview-sentence="${id}"] > span`)].at(-1)?.textContent;

test('the sentences claim that nothing stands out only when there was an analysis', () => {
  assert.match(whereSentence([], true).text, NOTHING);
  assert.equal(whereSentence(undefined, true).text, NOT_ANALYSED);
  assert.equal(whereSentence(undefined, false), null);
  assert.ok(whySentence([]));
  assert.equal(whySentence(undefined), null);
});

test('Insights without stats says the regions have not been analysed, on a map and in a gallery', async () => {
  for (const mount of [r => renderWaferMap(r, wafer('W01'), { insights: { defaultOpen: true } }),
    r => renderWaferGallery(r, ['A', 'B', 'A', 'B'].map((s, i) => wafer(`W0${i + 1}`, s)), { insights: { defaultOpen: true } })]) {
    const { root, cleanup } = setupDom();
    try {
      const c = mount(root);
      assert.ok(await until(() => sentence(root, 'where')), 'the Where section is drawn');
      assert.equal(sentence(root, 'where'), NOT_ANALYSED);
      assert.equal(sentence(root, 'why'), undefined);
      c.destroy();
    } finally { cleanup(); }
  }
});

test('Insights showing one group of an analysed lot does not claim that group was analysed', async () => {
  const { root, window, cleanup } = setupDom();
  try {
    const maps = ['A', 'B', 'A', 'B'].map((s, i) => wafer(`W0${i + 1}`, s));
    const g = renderWaferGallery(root, maps, { lotStatsSummary: analyzeWaferLot(maps), arrangement: { groupBy: 'split' }, insights: { defaultOpen: true } });
    assert.ok(await until(() => sentence(root, 'where')));
    assert.notEqual(sentence(root, 'where'), NOT_ANALYSED, 'the whole lot was analysed');
    const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    click([...root.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Show'));
    click([...window.document.querySelectorAll('[role="option"]')].find(o => o.textContent.trim().startsWith('A') && !o.textContent.includes('All')));
    assert.ok(await until(() => sentence(root, 'where') === NOT_ANALYSED), `says: ${sentence(root, 'where')}`);
    g.destroy();
  } finally { cleanup(); }
});

test("a wafer's report is analysed when the map has no stats, and says so when it cannot be", async () => {
  const m = wafer('W01');
  const { statsSummary: _, dataAxisFlip: __, ...pieces } = m;
  const html = renderWaferReportHtml(pieces);
  assert.ok(!NOTHING.test(html));
  assert.ok(html.includes(NOT_ANALYSED));

  const { root, window, cleanup } = setupDom();
  try {
    const c = renderWaferMap(root, m);
    const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    click([...root.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('Reports')));
    click([...window.document.querySelectorAll('[role^="menuitem"]')].find(b => b.textContent.includes('Summary report')));
    const frame = () => window.document.querySelector('iframe');
    assert.ok(await until(frame), 'the report opens');
    const shown = frame().srcdoc || frame().getAttribute('srcdoc');
    assert.ok(shown.includes('Worth a look'));
    assert.ok(!shown.includes(NOT_ANALYSED));
    c.destroy();
  } finally { cleanup(); }
});

test('without a toolbar no divider shows beside nothing', async () => {
  const shown = async opts => {
    const { root, cleanup } = setupDom();
    try {
      const c = renderWaferMap(root, wafer('W01'), opts);
      await new Promise(r => setTimeout(r, 60));
      const n = [...root.querySelectorAll('[data-wmap-chrome-sep]')].filter(s => s.style.display !== 'none').length;
      c.destroy();
      return n;
    } finally { cleanup(); }
  };
  assert.equal(await shown({ showToolbar: false }), 0);
  assert.equal(await shown({ showToolbar: false, insights: { enabled: true } }), 0);
});

test('value mode with no test chosen names the test it draws', () => {
  const m = wafer('W01');
  assert.equal(buildView(m.wafer, m.dies, { plotMode: 'value', passBins: [1], testDefs: m.testDefs }).activeTest, 100);
  assert.equal(buildView(m.wafer, m.dies, { plotMode: 'value', passBins: [1] }).activeTest, 100, 'and without definitions');
});

// ── Analyse: the offer beside that sentence ──────────────────────────────────

const analyseButton = root => root.querySelector('[data-wmap-overview-analyse]');
const press = (window, el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const show = (window, root, name) => {
  press(window, [...root.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Show'));
  press(window, [...window.document.querySelectorAll('[role="option"]')].find(o => o.textContent.trim().startsWith(name) && !o.textContent.includes('All')));
};

test('Analyse on a map given no stats: findings, the Summary button, and the host is told', async () => {
  const { root, window, cleanup } = setupDom();
  try {
    const told = [];
    const c = renderWaferMap(root, wafer('W01'), { insights: { defaultOpen: true }, onStatsSummaryChange: s => told.push(s) });
    assert.ok(await until(() => analyseButton(root)));
    press(window, analyseButton(root));
    assert.match(sentence(root, 'where'), /^Analysing/);
    assert.ok(await until(() => sentence(root, 'where') && !/Analysing|not been analysed/.test(sentence(root, 'where'))));
    assert.equal(analyseButton(root), null);
    assert.equal(told.length, 1);
    assert.equal(told[0].stats.testValueAnalysis.state, 'done');
    c.setInsightsOpen(false);
    assert.ok([...root.querySelectorAll('button')].some(b => b.textContent.trim() === 'Summary' && b.style.display !== 'none'));
    c.destroy();
  } finally { cleanup(); }
});

test('Analyse on a gallery given no stats analyses the lot once and offers its Summary', async () => {
  const { root, window, cleanup } = setupDom();
  try {
    const told = [];
    const g = renderWaferGallery(root, ['A', 'B', 'A', 'B'].map((s, i) => wafer(`W0${i + 1}`, s)), { insights: { defaultOpen: true }, onStatsSummaryChange: c => told.push(c) });
    assert.ok(await until(() => analyseButton(root)));
    press(window, analyseButton(root));
    assert.ok(await until(() => told.length && sentence(root, 'where') && !/Analysing/.test(sentence(root, 'where'))));
    assert.notEqual(sentence(root, 'where'), NOT_ANALYSED);
    assert.equal(told[0].summaries.length, 4);
    press(window, root.querySelector('[data-wmap-view="map"], [data-wmap-view="maps"]') ?? [...root.querySelectorAll('button')].find(b => b.textContent.trim() === 'Maps'));
    assert.ok(await until(() => [...root.querySelectorAll('button')].some(b => b.textContent.trim() === 'Summary' && b.style.display !== 'none')), 'the Summary button appears');
    g.destroy();
  } finally { cleanup(); }
});

test('Analyse on one group: kept while switching, dropped with the data, and the lot is left as it was', async () => {
  const { root, window, cleanup } = setupDom();
  try {
    const maps = ['A', 'B', 'A', 'B'].map((s, i) => wafer(`W0${i + 1}`, s));
    const told = [];
    const g = renderWaferGallery(root, maps, {
      lotStatsSummary: analyzeWaferLot(maps), arrangement: { groupBy: 'split' }, insights: { defaultOpen: true }, onStatsSummaryChange: c => told.push(c),
    });
    assert.ok(await until(() => sentence(root, 'where')));
    assert.equal(analyseButton(root), null, 'the whole lot needs none');
    show(window, root, 'A');
    assert.ok(await until(() => analyseButton(root)));
    press(window, analyseButton(root));
    show(window, root, 'B');
    assert.ok(await until(() => analyseButton(root)), 'the other group has its own offer while the first runs');
    await new Promise(r => setTimeout(r, 150));
    assert.equal(sentence(root, 'where'), NOT_ANALYSED, 'and is not changed by it');
    show(window, root, 'A');
    assert.ok(await until(() => sentence(root, 'where') && !/Analysing|not been analysed/.test(sentence(root, 'where'))));
    assert.equal(told.length, 0, 'the lot was not analysed again');

    g.setItems(['A', 'B', 'A', 'B'].map((s, i) => wafer(`W1${i + 1}`, s)));
    assert.ok(await until(() => { const b = analyseButton(root); return b && sentence(root, 'where') === NOT_ANALYSED; }), `after new data: ${sentence(root, 'where')}`);
    g.destroy();
  } finally { cleanup(); }
});

test('no offer when the wafers cannot be analysed', async () => {
  const { root, cleanup } = setupDom();
  try {
    const { dataAxisFlip: _, ...pieces } = wafer('W01');
    const c = renderWaferMap(root, pieces, { insights: { defaultOpen: true } });
    assert.ok(await until(() => sentence(root, 'where') === NOT_ANALYSED));
    assert.equal(analyseButton(root), null);
    c.destroy();
  } finally { cleanup(); }
});
