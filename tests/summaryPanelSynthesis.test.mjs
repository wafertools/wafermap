// The results at the top of both Summary panels: the verdict, then what was found in fixed categories, each a row tinted
// by its importance that opens to its items. The same synthesis the HTML reports open with; a clean wafer or lot says so.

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
    stats: { waferCount: 2 },
    perWafer: [0, 1].map(waferIndex => ({ waferIndex, summary: { stats: { analyzedDies: 5000, totalDies: 5000, testsConsidered: [], hardBinsConsidered: [] } } })),
    ...extra,
  };
}

test('a lot with nothing material says so, and still carries its verdict and what was compared', () => {
  const section = buildSynthesisSection(lot([{ name: 'A', dies: 1000, drop: 0.05 }]), [1], {});
  const text = section.textContent;
  assert.match(section.querySelector('[data-wmap-verdict]').textContent, /^Yield 90\.0%mean of 2 wafers/);
  assert.match(text, /Nothing stands out/);
  assert.match(text, /Compared: /);
  assert.equal(section.querySelectorAll('[data-wmap-category]').length, 1, 'only the low-strength row: no finding category is empty-listed');
});

test('a category is one row with its importance in words, and opens to its items with their levels in words', () => {
  const section = buildSynthesisSection(lot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.4 }]), [1], {});
  const cat = section.querySelector('[data-wmap-category="category:patterns"]');
  assert.ok(cat, 'a ring loss sits in Patterns on the wafer');
  const head = cat.querySelector('button');
  assert.match(head.textContent, /Patterns on the wafer.*Importance: High/s);
  assert.equal(head.getAttribute('aria-expanded'), 'false', 'a category starts closed');
  assert.doesNotMatch(cat.textContent, /Impact:/, 'its items wait until it is opened');
  head.dispatchEvent(new dom.window.Event('click'));
  assert.equal(head.getAttribute('aria-expanded'), 'true');
  assert.match(cat.textContent, /Ring 4 \(edge\): pass rate, 400 dies/);
  assert.match(cat.textContent, /Impact: High( · Strength: (Medium|Low))?/, 'levels as words, no glyphs; strength said only when it is not High');
  assert.doesNotMatch(section.textContent, /[▮●]/);
  assert.doesNotMatch(section.textContent, /Nothing stands out/);
});

test('every item is a row button that selects its finding, and the active one is marked', () => {
  const l = lot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.4 }]);
  const clicked = [];
  const section = buildSynthesisSection(l, [1], { onFindingClick: (f, row) => clicked.push([f.id, row.tagName]), activeFindingId: l.findings[0].id });
  const row = section.querySelector(`button[data-wmap-finding="${l.findings[0].id}"]`);
  assert.ok(row, 'the category holding the active finding is open, and the item is a button for its finding');
  assert.match(row.textContent, /Ring 4 \(edge\): pass rate.*Impact: High/s);
  assert.ok(row.querySelector('svg'), 'it ends with the show-on-map mark');
  assert.equal(row.getAttribute('aria-current'), 'true');
  row.dispatchEvent(new dom.window.Event('click'));
  assert.deepEqual(clicked, [[l.findings[0].id, 'BUTTON']]);
});

test('without handlers nothing is a button, and no row claims to act', () => {
  const regions = Array.from({ length: 4 }, (_, i) => ({ name: `R${i}`, dies: 1000, drop: 0.3 - i * 0.03 }));
  const section = buildSynthesisSection(lot(regions), [1], {});
  for (const c of section.querySelectorAll('[data-wmap-category] > button')) c.dispatchEvent(new dom.window.Event('click'));
  assert.equal(section.querySelectorAll('button[data-wmap-finding], button[data-wmap-test], button[data-wmap-group]').length, 0);
  assert.equal(section.querySelectorAll('svg').length, 0, 'no show-on-map mark without an action');
});

test('a test item is a row in Tests outside limits that shows its test', () => {
  const l = lot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.4 }]);
  l.stats.testSpecYield = [{ testNumber: 9, label: 'IDDQ', failLowDies: 0, failHighDies: 300, totalDies: 10000, passDies: 9700, yieldPercent: 97 }];
  const tests = [];
  const section = buildSynthesisSection(l, [1], { onFindingClick: () => {}, onTestClick: (n) => tests.push(n), activeTest: 9 });
  const cat = section.querySelector('[data-wmap-category="category:tests"]');
  assert.ok(cat, 'a test against its limits sits in Tests outside limits');
  if (cat.querySelector('button').getAttribute('aria-expanded') !== 'true') cat.querySelector('button').dispatchEvent(new dom.window.Event('click'));
  const row = section.querySelector('button[data-wmap-test="9"]');
  assert.ok(row, 'the test is a row');
  assert.match(row.querySelector('[data-wmap-item-levels]').textContent, /Impact: (High|Medium|Low)$/, 'a count against limits has an impact and no strength');
  assert.equal(row.getAttribute('aria-current'), 'true');
  row.dispatchEvent(new dom.window.Event('click'));
  assert.deepEqual(tests, [9]);
});

test('every item of a category is listed, each with its share of the dies, under one category row', () => {
  const regions = Array.from({ length: 12 }, (_, i) => ({ name: `R${i}`, dies: 1000, drop: 0.3 - i * 0.02 }));
  const section = buildSynthesisSection(lot(regions), [1], {});
  const cat = section.querySelector('[data-wmap-category="category:patterns"]');
  if (cat.querySelector('button').getAttribute('aria-expanded') !== 'true') cat.querySelector('button').dispatchEvent(new dom.window.Event('click'));
  assert.equal(section.querySelectorAll('[data-wmap-category="category:patterns"]').length, 1);
  assert.ok(cat.querySelectorAll('[data-wmap-item]').length >= 10, 'no cap: every large item is listed');
  assert.match(cat.textContent, /R3: pass rate, [\d,]+ dies\d+\.\d%/);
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

test('the wafer panel opens with its verdict, says a clean wafer is clean, and lists its reference rows', () => {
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
  assert.deepEqual([...panel.querySelectorAll('[data-wmap-reference]')].map(b => b.dataset.wmapReference), ['ref:bins', 'ref:details'],
    'a wafer has no Wafers view; regions need a wafer outline');
});
