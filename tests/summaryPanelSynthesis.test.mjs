// The results of both Summary panels: the verdict, the lot at a glance, then Worth a look: every comparison and pattern of
// High or Medium impact by what it costs, the rest folded. The same synthesis the HTML reports open with; a clean wafer or
// lot says so.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.HTMLDivElement = dom.window.HTMLDivElement;
globalThis.Node = dom.window.Node;

const { buildSynthesisSection, renderWaferSummaryContent: renderWaferSummaryContentRaw } =
  await import('../dist/packages/canvas-adapter/summaryPanel.js');
// These panels are built without a map, so each test states the pass bins it judges by.
const renderWaferSummaryContent = (panel, params) => renderWaferSummaryContentRaw(panel, { passBins: [1], ringCount: 4, ...params });

/** A lot of two wafers (5,000 analysed dies each) with region findings of known cost and dies. */
function lot(regions, extra = {}) {
  const findings = regions.map(({ name, dies, drop }, i) => ({
    id: `lot-region:yield|yield|||ring|ring:${i}`, level: 'lot', severity: 'info',
    variable: { kind: 'yield', label: 'Yield' },
    comparison: { family: 'ring', left: name, right: 'Rest of map' },
    effect: { direction: 'lower', absoluteDelta: -drop },
    stats: { method: 'stouffer-z', sampleSizeLeft: 2, sampleSizeRight: 0 },
    summary: `${name} yield is lower`,
    highlight: { kind: 'wafer', waferIndices: [0, 1], dieKeysByWafer: {
      0: Array.from({ length: dies / 2 }, (_, k) => `r${i}:${k}`), 1: Array.from({ length: dies / 2 }, (_, k) => `s${i}:${k}`) } },
  }));
  return {
    level: 'lot', hasNotableFindings: false, findings,
    lotYieldSeries: [{ waferIndex: 0, yieldPercent: 90 }, { waferIndex: 1, yieldPercent: 90 }],
    stats: { waferCount: 2, yield: { passDies: 9000, testedDies: 10000, yieldPercent: 90 } },
    perWafer: [0, 1].map(waferIndex => ({ waferIndex, summary: { stats: { analyzedDies: 5000, totalDies: 5000, testsConsidered: [], hardBinsConsidered: [] } } })),
    ...extra,
  };
}

test('a lot with nothing material says so, and still carries its verdict and what was compared', () => {
  const section = buildSynthesisSection(lot([{ name: 'A', dies: 1000, drop: 0.05 }]), [1], {});
  const text = section.textContent;
  assert.match(section.querySelector('[data-wmap-verdict]').textContent, /^Yield 90\.0%2 wafers/);
  assert.match(text, /Nothing stands out/);
  assert.match(text, /Compared: /);
  assert.equal(section.querySelectorAll('[data-wmap-item]').length, 0, 'no item listed');
});

test('Worth a look lists an item with its impact as a word and what it costs, never its strength', () => {
  const section = buildSynthesisSection(lot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.4 }]), [1], {});
  const worth = section.querySelector('[data-wmap-worth]');
  assert.ok(worth, 'Worth a look');
  const item = worth.querySelector('[data-wmap-item]');
  assert.match(item.textContent, /High.*Ring 4 \(edge\): pass rate, 400 dies/s);
  assert.ok(item.querySelector('[aria-label="Impact: High"]'), 'the level says what it is to a screen reader');
  assert.doesNotMatch(item.textContent, /≈ 400 dies/, 'the cost is not said twice when the few words end with it');
  assert.doesNotMatch(section.textContent, /Strength|Importance|[▮●]/, 'one scale on the face');
  assert.doesNotMatch(section.textContent, /Nothing stands out/);
});

test('every item is a row button that selects its finding, and the active one is marked', () => {
  const l = lot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.4 }]);
  const clicked = [];
  const section = buildSynthesisSection(l, [1], { onFindingClick: (f, row) => clicked.push([f.id, row.tagName]), activeFindingId: l.findings[0].id });
  const row = section.querySelector(`button[data-wmap-finding="${l.findings[0].id}"]`);
  assert.ok(row, 'the item is a button for its finding');
  assert.match(row.textContent, /High.*Ring 4 \(edge\): pass rate/s);
  assert.ok(row.querySelector('svg'), 'it ends with the show-on-map mark');
  assert.equal(row.getAttribute('aria-current'), 'true');
  row.dispatchEvent(new dom.window.Event('click'));
  assert.deepEqual(clicked, [[l.findings[0].id, 'BUTTON']]);
});

test('without handlers nothing is a button, and no row claims to act', () => {
  const regions = Array.from({ length: 4 }, (_, i) => ({ name: `R${i}`, dies: 1000, drop: 0.3 - i * 0.03 }));
  const section = buildSynthesisSection(lot(regions), [1], {});
  assert.equal(section.querySelectorAll('button[data-wmap-finding], button[data-wmap-test], button[data-wmap-group]').length, 0);
  assert.equal(section.querySelectorAll('svg').length, 0, 'no show-on-map mark without an action');
});

test('a test\'s dies outside its limits is a routine fact: Failing tests shows it, not Worth a look', () => {
  const l = lot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.4 }]);
  l.stats.testSpecYield = [{ testNumber: 9, label: 'IDDQ', failLowDies: 0, failHighDies: 300, totalDies: 10000, passDies: 9700, yieldPercent: 97 }];
  const section = buildSynthesisSection(l, [1], { onFindingClick: () => {}, onTestClick: () => {} });
  assert.equal(section.querySelector('[data-wmap-worth] [data-wmap-test="9"]'), null);
  assert.doesNotMatch(section.querySelector('[data-wmap-worth]').textContent, /IDDQ/);
});

test('every item is listed: High and Medium in view, by what they cost, the Low ones behind one line that counts them', () => {
  const regions = Array.from({ length: 12 }, (_, i) => ({ name: `R${i}`, dies: 1000, drop: 0.3 - i * 0.02 }));
  const section = buildSynthesisSection(lot(regions), [1], {});
  const items = [...section.querySelectorAll('[data-wmap-item]')];
  assert.ok(items.length >= 10, 'no cap: every material item is listed');
  assert.match(section.textContent, /R3: pass rate, [\d,]+ dies/);
  const more = section.querySelector('button[data-wmap-more="worth"]');
  assert.ok(more, 'the Low items are behind one line that counts them');
  {
    assert.match(more.textContent, /^▸ \d+ more, all Low$/);
    for (const it of more.nextElementSibling.querySelectorAll('[aria-label^="Impact:"]')) assert.equal(it.getAttribute('aria-label'), 'Impact: Low');
  }
  const shown = [...section.querySelector('[data-wmap-worth]').querySelectorAll('[aria-label^="Impact:"]')].map(e => e.getAttribute('aria-label'));
  assert.ok(!shown.includes('Impact: Low'), shown.join());
});

test('wafers judged by different pass bins: no bin is called a failure, and the verdict names no bins', () => {
  const l = lot([{ name: 'A', dies: 1000, drop: 0.4 }]);
  // a hard-bin finding that would be a "failing bin" if the pass bins were assumed
  l.findings.push({
    id: 'lot-region:hardBin|hardBin|2||ring|ring:0', level: 'lot', severity: 'unusual',
    variable: { kind: 'hardBin', bin: 2, label: 'HBin 2' },
    comparison: { family: 'ring', left: 'A', right: 'Rest of map' },
    effect: { direction: 'higher', absoluteDelta: 0.4 },
    stats: { method: 'stouffer-z', sampleSizeLeft: 2, sampleSizeRight: 0 },
    summary: '', highlight: l.findings[0].highlight,
  });
  const text = buildSynthesisSection(l, undefined, {}).textContent;
  assert.doesNotMatch(text, /pass bin/, 'the verdict names no pass bins');
  assert.doesNotMatch(text, /hard bin 2|accounts for/, 'no bin is attributed without known pass bins');
  assert.match(text, /A: pass rate, 400 dies/);
});

test('the wafer panel opens with its verdict, says a clean wafer is clean, and shows the wafer at a glance', () => {
  const panel = document.createElement('div');
  const dies = [];
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) dies.push({ x, y, testValues: {}, hbin: x > 1 ? 2 : 1 });
  const statsSummary = {
    level: 'wafer', hasNotableFindings: false, findings: [],
    stats: { totalDies: 49, analyzedDies: 49, yieldPercent: 80, testsConsidered: [], hardBinsConsidered: [1, 2] },
  };
  renderWaferSummaryContent(panel, {
    wafer: { diameter: 300, radius: 150, center: { x: 0, y: 0 }, orientation: 0 }, dies, statsSummary,
    passBins: [1], onFindingClick: () => {},
  });
  assert.match(panel.querySelector('[data-wmap-verdict]').textContent, /^Yield 80\.0%49 dies; pass bin 1/);
  assert.match(panel.textContent, /Nothing stands out/, 'a wafer with no findings is stated as clean');
  assert.ok(panel.querySelector('[data-wmap-glance-section="bins"]'), 'where the dies go');
  assert.equal(panel.querySelector('[data-wmap-wafer-strip]'), null, 'one wafer has no strip of wafers');
  const refs = [...panel.querySelectorAll('[data-wmap-reference]')].map(b => b.dataset.wmapReference);
  assert.ok(refs.includes('ref:bins') && refs.includes('ref:details') && !refs.includes('ref:wafers'), refs.join());
});
