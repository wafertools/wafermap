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
const worth = tab => tab.el.querySelector('[data-wmap-worth-a-look]');
const cards = tab => [...worth(tab).querySelectorAll('[data-wmap-worth-key]')];

test('the Overview draws the panel\'s items as cards, in its order, each saying why with its levels', () => {
  assert.ok(synthesis.items.length >= 1, 'the lot has items');
  const { tab } = mount();
  assert.ok(worth(tab), 'a What stands out section on Overview');
  assert.match(worth(tab).querySelector('h3').textContent, /^What stands out$/, 'the same name as beside the map');
  const want = carded(synthesis);
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapWorthKey), want.map(synthesisKey), 'the same items, in the same order');
  for (const [i, c] of cards(tab).entries()) {
    assert.ok(c.textContent.includes(`Shown because: ${want[i].reason}`), 'the item in one short sentence');
    assert.match(c.textContent, /Impact: (High|Medium|Low)\./, 'its impact, in the panel\'s words');
    assert.ok(want[i].text.startsWith(want[i].reason.replace(/ — about [\d,]+ dies lost$/, '')), 'the start of the panel\'s sentence');
    assert.ok(c.querySelector('canvas'), 'a chart');
  }
});

test('Worth a look leads the Overview: it comes before the fixed cards, which follow as reference', () => {
  const { tab } = mount();
  const w = worth(tab);
  const fixed = [...tab.el.querySelectorAll('[data-wmap-card-menu]')].find(b => !w.contains(b));
  assert.ok(fixed, 'the fixed cards are there');
  assert.ok(w.compareDocumentPosition(fixed) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'Worth a look is first');
});

test('Show on map hands the item\'s target to the host, as its row would', () => {
  const { tab, shown } = mount();
  click(window, cards(tab)[0].querySelector('[data-wmap-worth-show-on-map]'));
  assert.deepEqual(shown, [synthesis.items[0].target]);
});

test('without a host that shows the map, the cards offer no Show on map', () => {
  const { tab } = mount({ showOnMap: undefined });
  assert.equal(worth(tab).querySelector('[data-wmap-worth-show-on-map]'), null);
});

test('under a filter, Worth a look draws the list What stands out has for what the filter keeps', () => {
  const filter = { conditions: [{ field: { builtin: 'wafer' }, values: ['W1', 'W2'] }] };
  // The host's analysis over the wafers kept, as What stands out beside the map shows it.
  const kept = analyzeWaferLot(maps.slice(0, 2));
  const { tab } = mount({ filter, getSynthesisSummary: () => kept });
  const want = carded(buildSynthesis(kept, { passBins })).map(synthesisKey);
  assert.deepEqual(cards(tab).map(c => c.dataset.wmapWorthKey), want);
  for (const key of want) assert.equal(tab.showWorthCard(key), true, `the panel's Chart link for ${key} finds its card`);
});

test('under a filter with no analysis of what it keeps yet, Worth a look is left out rather than drawn from the whole lot', () => {
  const { tab } = mount({ filter: { conditions: [{ field: { builtin: 'wafer' }, values: ['W1'] }] }, getSynthesisSummary: () => undefined });
  assert.equal(worth(tab), null);
});

test('showWorthCard opens the Overview at that card, and says when there is none', () => {
  const { tab } = mount();
  tab.el.querySelector('[data-wmap-insights-tab="data"]').click();
  const key = synthesisKey(synthesis.items[0]);
  assert.equal(tab.showWorthCard(key), true);
  assert.equal(tab.el.querySelector('[data-wmap-insights-tab="overview"]').getAttribute('aria-selected'), 'true');
  assert.equal(tab.showWorthCard('finding:no-such'), false);
});

test('every large item has one Chart link, which opens its chart view in the panel, with a way on to Insights', () => {
  const asked = [];
  const section = buildSynthesisSection(lot, passBins, { onFindingClick: () => {}, onTestClick: () => {}, onShowChart: key => asked.push(key) });
  for (const head of section.querySelectorAll('[data-wmap-category] > button[aria-expanded="false"]')) click(window, head);
  const links = [...section.querySelectorAll('[data-wmap-synthesis-chart]')];
  const large = [...synthesis.items, ...(synthesis.also?.items ?? []), ...(synthesis.possible ?? [])];
  assert.deepEqual(new Set(links.map(l => l.dataset.wmapSynthesisChart)), new Set(large.map(synthesisKey)), 'one per large item, none for small ones');
  for (const l of links) assert.equal(l.closest('button[data-wmap-finding], button[data-wmap-test]'), null, 'never inside the row\'s own button');
  click(window, links[0]);
  assert.ok(section.querySelector('[data-wmap-back]'), 'the chart view opens in the panel\'s place, with Back');
  const onward = [...section.querySelectorAll('button')].find(b => /Open in Insights/.test(b.textContent));
  assert.ok(onward, 'and a way on to Insights');
  click(window, onward);
  assert.deepEqual(asked, [links[0].dataset.wmapSynthesisChart]);
  const none = buildSynthesisSection(lot, passBins, { onFindingClick: () => {}, onTestClick: () => {} });
  for (const head of none.querySelectorAll('[data-wmap-category] > button[aria-expanded="false"]')) click(window, head);
  click(window, none.querySelector('[data-wmap-synthesis-chart]'));
  assert.ok(![...none.querySelectorAll('button')].some(b => /Open in Insights/.test(b.textContent)), 'no Insights, no way on to it');
});
