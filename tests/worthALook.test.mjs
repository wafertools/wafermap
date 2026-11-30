// Worth a look: the items "What stands out" lists beside the map, drawn on the Insights Overview as the charts that show
// them. One list for both: the cards are the panel's top items in its order and words, each card goes to the map, and
// each of the panel's top rows goes to its card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, click } from './fixtures/domHarness.mjs';

const dom = setupDom({ canvasSize: { width: 600, height: 400 } });
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });
window.HTMLElement.prototype.scrollIntoView = function () {};

const { analyzeWaferLot } = await import('../dist/index.js');
const { buildSynthesis, synthesisKey } = await import('../dist/packages/stats/synthesis.js');
const { createInsightsTab } = await import('../dist/packages/canvas-adapter/insightsTab.js');
const { buildSynthesisSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
const { buildLot, passBinsOf } = await import('./fixtures/synthLots.mjs');

// An edge ring of failures with a test failing there, on four wafers: an item with a chart, and more besides.
const SPEC = { name: 'worth', wafers: 4, tests: 'both', signatures: [{ region: 'edge-ring', p: 0.35, bin: 5 }], testFailures: [{ test: 101, region: 'edge-ring', p: 0.3, binning: 6 }] };
const maps = buildLot(SPEC);
const lot = analyzeWaferLot(maps);
const passBins = passBinsOf(SPEC);
const items = maps.map((m, i) => ({ ...m, label: `W${i + 1}` }));
const synthesis = buildSynthesis(lot, { passBins });
/** The items Insights draws as cards: the top ones. The small ones are lines that go to the map or their wafer. */
const carded = (s) => s.items;

function mount(extra = {}) {
  const root = document.getElementById('root');
  root.innerHTML = '';
  const shown = [];
  const tab = createInsightsTab({
    getRingCount: () => 4, getItems: () => items, getLotStats: () => lot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    showOnMap: target => shown.push(target), ...extra,
  });
  root.appendChild(tab.el);
  tab.el.style.display = 'flex';
  tab.render();
  return { tab, shown };
}
const sections = tab => [...tab.el.querySelectorAll('[data-wmap-overview-section]')];
const keysIn = tab => sections(tab).flatMap(sec => sec.dataset.wmapWorthKeys?.split('\u001f') ?? []);
const listed = s => [...s.items, ...(s.also?.items ?? []), ...(s.small ?? [])].filter(i => !i.routine);

test('the Overview is sections in the engineer\'s order: Yield, Bins, Tests, Where, Why', () => {
  const { tab } = mount();
  const ids = sections(tab).map(sec => sec.dataset.wmapOverviewSection);
  const ORDER = ['yield', 'bins', 'tests', 'where', 'why'];
  assert.ok(ids.length >= 3, ids.join());
  assert.deepEqual(ids, ORDER.filter(id => ids.includes(id)), 'in order');
  assert.equal(tab.el.querySelector('[data-wmap-worth-a-look]'), null, 'no separate list repeating them');
});

test('every item What stands out lists is placed in its section, which leads with the top one as its sentence', () => {
  const { tab } = mount();
  const keys = keysIn(tab);
  for (const it of listed(synthesis)) assert.ok(keys.includes(synthesisKey(it)), `${it.brief} has a section`);
  for (const sec of sections(tab)) {
    const own = sec.dataset.wmapWorthKeys?.split('\u001f') ?? [];
    if (!own.length) continue;
    const top = listed(synthesis).find(i => synthesisKey(i) === own[0]);
    const sentence = sec.querySelector('[data-wmap-overview-sentence]');
    assert.ok(sentence.textContent.includes(top.reason.slice(0, 30)), `${sec.dataset.wmapOverviewSection}: its top item, in one sentence`);
    assert.ok(sentence.querySelector('[aria-label^="Impact:"]'), 'with its level as a word');
  }
});

test('under a filter, the sections follow what What stands out has for what the filter keeps', () => {
  const filter = { conditions: [{ field: { builtin: 'wafer' }, values: ['W1', 'W2'] }] };
  const kept = analyzeWaferLot(maps.slice(0, 2));
  const { tab } = mount({ filter, getSynthesisSummary: () => kept });
  const want = listed(buildSynthesis(kept, { passBins })).map(synthesisKey);
  assert.deepEqual(new Set(keysIn(tab)), new Set(want));
  for (const key of want) assert.equal(tab.showWorthCard(key), true, `the panel's Chart link for ${key} finds its section`);
});

test('under a filter with no analysis of what it keeps yet, no section claims an item: their sentences are their own figures', () => {
  const { tab } = mount({ filter: { conditions: [{ field: { builtin: 'wafer' }, values: ['W1'] }] }, getSynthesisSummary: () => undefined });
  assert.deepEqual(keysIn(tab), []);
  for (const sentence of tab.el.querySelectorAll('[data-wmap-overview-sentence]')) assert.equal(sentence.querySelector('[aria-label^="Impact:"]'), null);
});

test('showWorthCard opens the Overview at that card, and says when there is none', () => {
  const { tab } = mount();
  tab.el.querySelector('[data-wmap-insights-tab="data"]').click();
  const key = synthesisKey(synthesis.items[0]);
  assert.equal(tab.showWorthCard(key), true);
  assert.equal(tab.el.querySelector('[data-wmap-insights-tab="overview"]').getAttribute('aria-selected'), 'true');
  assert.equal(tab.showWorthCard('finding:no-such'), false);
});

test('every item of Worth a look has one Chart link, which opens the finding window over the map, with Show on map and Open in Insights', () => {
  const asked = [], findings = [];
  const section = buildSynthesisSection(lot, passBins, { onFindingClick: id => findings.push(id), onTestClick: () => {}, onShowChart: key => asked.push(key) });
  document.body.appendChild(section);
  const links = [...section.querySelectorAll('[data-wmap-synthesis-chart]')];
  // Every comparison and pattern, large or small; a group too small to confirm has none, and a routine count is not listed.
  const listed = [...synthesis.items, ...(synthesis.also?.items ?? []), ...(synthesis.small ?? [])].filter(i => !i.routine);
  assert.deepEqual(new Set(links.map(l => l.dataset.wmapSynthesisChart)), new Set(listed.map(synthesisKey)), 'one per listed item');
  for (const l of links) assert.equal(l.closest('button[data-wmap-finding], button[data-wmap-test]'), null, 'never inside the row\'s own button');
  const findingLink = links.find(l => listed.find(i => synthesisKey(i) === l.dataset.wmapSynthesisChart)?.target.kind === 'finding') ?? links[0];
  click(window, findingLink);
  const win = () => document.querySelector(`[data-wmap-finding-window="${findingLink.dataset.wmapSynthesisChart}"]`);
  assert.ok(win(), 'the finding window opens');
  assert.equal(section.querySelector('[data-wmap-back]'), null, 'the panel stays as it is');
  assert.ok(win().querySelector('[aria-label^="Impact:"]'), 'with its level');
  click(window, win().querySelector('[data-wmap-finding-insights]'));
  assert.deepEqual(asked, [findingLink.dataset.wmapSynthesisChart]);
  assert.equal(win(), null, 'Open in Insights closes it');
  click(window, findingLink);
  click(window, win().querySelector('[data-wmap-finding-show]'));
  assert.equal(win(), null, 'Show on map closes it');
  assert.ok(findings.length >= 1, 'and does what the row does');
  const none = buildSynthesisSection(lot, passBins, { onFindingClick: () => {}, onTestClick: () => {} });
  document.body.appendChild(none);
  const l2 = none.querySelector('[data-wmap-synthesis-chart]');
  click(window, l2);
  const w2 = document.querySelector(`[data-wmap-finding-window="${l2.dataset.wmapSynthesisChart}"]`);
  assert.equal(w2.querySelector('[data-wmap-finding-insights]'), null, 'no Insights, no way on to it');
  click(window, w2.querySelector('[data-wmap-finding-show]'));
  section.remove(); none.remove();
});

test('the sections are linked from a line in the sticky band under the tabs, which marks the one jumped to', () => {
  const { tab } = mount();
  const nav = tab.el.querySelector('[data-wmap-section-nav]');
  assert.ok(nav, 'a line of section links');
  assert.equal(nav.getAttribute('aria-label'), 'Sections');
  assert.equal(nav.parentElement.style.position, 'sticky', 'in the band that stays on screen, not in a card that scrolls away');
  const links = [...nav.querySelectorAll('button')];
  const names = sections(tab).map(sec => sec.dataset.wmapNavSection);
  assert.deepEqual(links.map(b => b.textContent), names, 'one link per section, in order, the first one too');
  let scrolled = 0;
  const was = window.scrollBy;
  window.scrollBy = () => { scrolled++; };
  try {
    click(window, links[links.length - 1]);
    assert.equal(scrolled, 1, 'a link scrolls to its section');
    assert.equal(links[links.length - 1].getAttribute('aria-current'), 'true', 'and marks it');
    assert.equal(links.filter(b => b.getAttribute('aria-current')).length, 1, 'one section marked at a time');
    click(window, links[0]);
    assert.equal(links[0].getAttribute('aria-current'), 'true', 'the first section is the way back up');
  } finally { window.scrollBy = was; }
  assert.equal(tab.el.querySelector('[data-wmap-overview-section] nav'), null, 'no row of links left inside the Overview');
});

test('the section line follows the open tab, and is hidden on a tab with fewer than two sections', () => {
  const { tab } = mount();
  click(window, tab.el.querySelector('[data-wmap-insights-tab="distributions"]'));
  const nav = tab.el.querySelector('[data-wmap-section-nav]');
  const labels = [...nav.querySelectorAll('button')].map(b => b.textContent);
  assert.ok(labels.includes('Test by test') && labels.includes('All tests'), labels.join());
  click(window, tab.el.querySelector('[data-wmap-insights-tab="data"]'));
  assert.equal(nav.style.display, 'none');
});

test('Where shows the chart of the region its items name, first, and an item\'s Chart link lands on that chart', () => {
  const Q = { name: 'worth-quadrant', wafers: 6, tests: 'both', signatures: [{ region: 'quadrant-NE', p: 0.45, bin: 5 }] };
  const qMaps = buildLot(Q);
  const qLot = analyzeWaferLot(qMaps);
  const qItems = qMaps.map((m, i) => ({ ...m, label: `W${i + 1}` }));
  const qSyn = buildSynthesis(qLot, { passBins: passBinsOf(Q) });
  const whereItem = qSyn.items.find(it => (it.category === 'patterns' || it.category === 'sites') && /quadrant/i.test(JSON.stringify(it.chart)));
  assert.ok(whereItem, `a Where item about a quadrant: ${qSyn.items.map(i => i.brief).join(' | ')}`);
  const root = document.getElementById('root');
  root.innerHTML = '';
  const tab = createInsightsTab({
    getRingCount: () => 4, getItems: () => qItems, getLotStats: () => qLot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
  });
  root.appendChild(tab.el);
  tab.render();
  const where = tab.el.querySelector('[data-wmap-overview-section="where"]');
  const key = synthesisKey(whereItem);
  const carrying = [...where.querySelectorAll('[data-wmap-worth-keys]')].filter(c => c.dataset.wmapWorthKeys.split('\u001f').includes(key));
  assert.equal(carrying.length, 1, 'one chart carries the item');
  const card = carrying[0];
  assert.match(card.textContent, /Quadrant/i, 'and it is the quadrant chart');
  assert.notEqual(card.parentElement.style.display, 'none', 'shown, not folded under More charts');
  const cards = [...where.querySelectorAll('[data-wmap-chart-card]')].filter(c => c.parentElement.style.display !== 'none');
  assert.ok(cards[0] === card || card.contains(cards[0]), 'first, as the sentence names it');
  assert.ok(tab.showWorthCard(key), 'the Chart link finds it');
  assert.equal(card.style.outline.includes('2px'), true, 'and outlines that chart, not the section');
});
