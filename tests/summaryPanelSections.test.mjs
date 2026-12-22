// Summary-panel section behaviour: which bin type the breakdown follows, the
// pareto ordering, the merged region section, per-panel collapse/selector state,
// the trimmed test table, and the population labelling.
//
// Separate from summaryPanel.test.mjs (which covers the individual section
// builders and the CSV exports) because everything here is about how the panel
// as a whole composes and remembers those sections.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.HTMLDivElement = dom.window.HTMLDivElement;
globalThis.Node = dom.window.Node;

const {
  buildBinBreakdownSection: buildBinBreakdownSectionRaw, buildRegionYieldPanelSection,
  buildTestSection, buildLotOverviewSection,
  renderWaferSummaryContent: renderWaferSummaryContentRaw, renderLotSummaryContent: renderLotSummaryContentRaw,
} = await import('../dist/packages/canvas-adapter/summaryPanel.js');
// These panels are built without a map, so each test states the pass bins it judges by.
const renderWaferSummaryContent = (panel, params) => renderWaferSummaryContentRaw(panel, { passBins: [1], ringCount: 4, ...params });
const renderLotSummaryContent = (panel, params) => renderLotSummaryContentRaw(panel, { passBins: [1], ringCount: 4, ...params });
const buildBinBreakdownSection = (params) => buildBinBreakdownSectionRaw({ passBins: [1], ringCount: 4, ...params });

function die(overrides) {
  return { x: 0, y: 0, testValues: {}, ...overrides };
}
function wafer(overrides) {
  return { diameter: 300, radius: 150, center: { x: 0, y: 0 }, orientation: 0, ...overrides };
}
function panelDiv() {
  return document.createElement('div');
}
/** Dies carrying both a hard and a soft bin, so the hard/soft choice is a real one. */
function dualBinDies() {
  return [
    die({ hbin: 1, sbin: 1 }), die({ hbin: 1, sbin: 1 }), die({ hbin: 1, sbin: 1 }),
    die({ hbin: 4, sbin: 7 }), die({ hbin: 4, sbin: 7 }),
    die({ hbin: 2, sbin: 5 }),
  ];
}
function segmentValues(section) {
  return [...section.querySelectorAll('input[type=radio]')].map(r => r.value);
}
function pickSegment(section, value) {
  const radio = [...section.querySelectorAll('input[type=radio]')].find(r => r.value === value);
  assert.ok(radio, `expected a "${value}" option`);
  radio.checked = true;
  radio.dispatchEvent(new dom.window.Event('change'));
}

// ── Bin breakdown follows the plot mode ──────────────────────────────────────

test('bin breakdown opens on the plot mode\'s bin type, not on whichever bin data exists', () => {
  const dies = dualBinDies();
  const hard = buildBinBreakdownSection({ dies, plotMode: 'hardBin' });
  const soft = buildBinBreakdownSection({ dies, plotMode: 'softBin' });
  assert.match(hard.textContent, /Hard bin breakdown/);
  // The regression this exists for: both bin types have data, so the old
  // `hasHbin ? 'hard' : 'soft'` rule showed a hard-bin breakdown beside a
  // soft-bin map.
  assert.match(soft.textContent, /Soft bin breakdown/);
  assert.doesNotMatch(soft.textContent, /Hard bin breakdown/);
});

test('stacked bin plot modes follow the same rule as their unstacked counterparts', () => {
  const dies = dualBinDies();
  assert.match(buildBinBreakdownSection({ dies, plotMode: 'stackedSoftBins' }).textContent, /Soft bin breakdown/);
  assert.match(buildBinBreakdownSection({ dies, plotMode: 'stackedBins' }).textContent, /Hard bin breakdown/);
});

test('a non-bin plot mode falls back to whichever bin type has data', () => {
  const softOnly = [die({ sbin: 3 }), die({ sbin: 3 })];
  assert.match(buildBinBreakdownSection({ dies: softOnly, plotMode: 'value' }).textContent, /Soft bin breakdown/);
});

test('the bin type requested by the plot mode is overridden when that type has no data', () => {
  const hardOnly = [die({ hbin: 1 }), die({ hbin: 2 })];
  // A soft-bin plot mode over hard-only data must not render an empty section.
  const section = buildBinBreakdownSection({ dies: hardOnly, plotMode: 'softBin' });
  assert.match(section.textContent, /Hard bin breakdown/);
  assert.match(section.textContent, /Bin 1/);
});

test('bin section states the denominator — the share of how many dies', () => {
  const section = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin' });
  // The panel also shows a "Mean wafer yield" percentage, which is a different
  // statistic over a different denominator; a bare "%" for both is what made the
  // two indistinguishable.
  assert.match(section.textContent, /share of 6 dies/);
});

// ── Pareto ordering ──────────────────────────────────────────────────────────

test('bin rows are pass-bins-first then failing bins by descending count, not by bin number', () => {
  // hbin 1 ×3 (pass), hbin 4 ×2, hbin 2 ×1. Bin-number order would put 2 above 4.
  const section = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', passBins: [1] });
  const labels = [...section.querySelectorAll('span')]
    .map(s => s.textContent)
    .filter(t => /^Bin \d/.test(t));
  assert.deepEqual(labels, ['Bin 1  (3)', 'Bin 4  (2)', 'Bin 2  (1)']);
});

test('a pass bin is pinned to the top even when it is not the largest', () => {
  const dies = [
    die({ hbin: 1 }),
    die({ hbin: 9 }), die({ hbin: 9 }), die({ hbin: 9 }),
  ];
  const section = buildBinBreakdownSection({ dies, plotMode: 'hardBin', passBins: [1] });
  const labels = [...section.querySelectorAll('span')]
    .map(s => s.textContent)
    .filter(t => /^Bin \d/.test(t));
  assert.deepEqual(labels, ['Bin 1  (1)', 'Bin 9  (3)']);
});

test('multiple pass bins keep bin-number order among themselves', () => {
  const dies = [
    die({ hbin: 3 }), die({ hbin: 3 }),
    die({ hbin: 1 }),
    die({ hbin: 8 }), die({ hbin: 8 }), die({ hbin: 8 }), die({ hbin: 8 }),
  ];
  const section = buildBinBreakdownSection({ dies, plotMode: 'hardBin', passBins: [1, 3] });
  const labels = [...section.querySelectorAll('span')]
    .map(s => s.textContent)
    .filter(t => /^Bin \d/.test(t));
  assert.deepEqual(labels, ['Bin 1  (1)', 'Bin 3  (2)', 'Bin 8  (4)']);
});

// ── Hard/soft selector ───────────────────────────────────────────────────────

test('the hard/soft selector appears only when both bin types have data', () => {
  const panel = panelDiv();
  const both = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel });
  assert.deepEqual(segmentValues(both), ['hard', 'soft']);

  const hardOnly = buildBinBreakdownSection({ dies: [die({ hbin: 1 })], plotMode: 'hardBin', panel: panelDiv() });
  assert.deepEqual(segmentValues(hardOnly), [], 'a one-option toggle is noise');
});

test('picking soft rebuilds the section in place and the choice survives a panel re-render', () => {
  const panel = panelDiv();
  const host = document.createElement('div');
  panel.appendChild(host);
  const section = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel });
  host.appendChild(section);

  pickSegment(section, 'soft');
  assert.match(host.textContent, /Soft bin breakdown/);

  // A later re-render (new stats, plot-mode change elsewhere) must not silently
  // revert an explicit user choice back to the plot-mode default.
  const rebuilt = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel });
  assert.match(rebuilt.textContent, /Soft bin breakdown/);
});

// ── Merged region section ────────────────────────────────────────────────────

const positionedDies = () => Array.from({ length: 40 }, (_, i) => die({
  x: i % 8, y: Math.floor(i / 8),
  physX: -100 + (i % 8) * 25, physY: -60 + Math.floor(i / 8) * 25,
  hbin: i % 5 === 0 ? 4 : 1,
}));

test('region yield is one section defaulting to Ring, with Quadrant behind the selector', () => {
  const panel = panelDiv();
  const section = buildRegionYieldPanelSection({
    diesByWafer: [positionedDies()], allWafers: [wafer()], ringCount: 4, passBins: [1], panel,
  });
  assert.ok(section);
  assert.match(section.textContent, /Ring Yield/);
  // The two stacked always-on sections are what this replaced.
  assert.doesNotMatch(section.textContent, /Quadrant Yield/);
  assert.deepEqual(segmentValues(section), ['ring', 'quadrant']);
});

test('picking Quadrant swaps the section, including its title', () => {
  const panel = panelDiv();
  const host = document.createElement('div');
  panel.appendChild(host);
  const section = buildRegionYieldPanelSection({
    diesByWafer: [positionedDies()], allWafers: [wafer()], ringCount: 4, passBins: [1], panel,
  });
  host.appendChild(section);
  pickSegment(section, 'quadrant');
  assert.match(host.textContent, /Quadrant Yield/);
  assert.doesNotMatch(host.textContent, /Ring Yield/);
});

// ── Collapse persistence ─────────────────────────────────────────────────────

function chevronFor(section) {
  const btn = section.querySelector('button[aria-expanded]');
  assert.ok(btn, 'expected a collapse toggle');
  return btn;
}

test('a collapsed section stays collapsed across a re-render of the same panel', () => {
  const panel = panelDiv();
  const first = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel });
  const toggle = chevronFor(first);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');

  // The panel render functions begin with `panel.innerHTML = ''`, so without
  // out-of-DOM state every collapse is undone by the next stats update.
  const rebuilt = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel });
  assert.equal(chevronFor(rebuilt).getAttribute('aria-expanded'), 'false');
});

test('collapse state is per panel, not global', () => {
  const a = panelDiv(), b = panelDiv();
  chevronFor(buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel: a })).click();
  const other = buildBinBreakdownSection({ dies: dualBinDies(), plotMode: 'hardBin', panel: b });
  assert.equal(chevronFor(other).getAttribute('aria-expanded'), 'true');
});

// ── Test table ───────────────────────────────────────────────────────────────

const specDies = () => Array.from({ length: 20 }, (_, i) => die({
  hbin: 1, testValues: { 1050: 10 + (i % 5) * 0.4 },
}));
const specDefs = [{ testNumber: 1050, name: 'Idsat', unit: 'A', limitLow: 9, limitHigh: 13 }];

test('the compact table shows Ppk and drops the columns that never fitted', () => {
  const dies = specDies();
  // 'compact' is the docked panel's set; the default is the full table (see the
  // column-set tests at the end of this file).
  const section = buildTestSection(dies, specDefs, undefined, undefined, undefined, undefined, [{ dies }], undefined, 'compact');
  const headers = [...section.querySelectorAll('th')].map(th => th.textContent);
  assert.deepEqual(headers, ['Test', 'Mean', 'Ppk', 'Limit yield']);
  // Twelve columns in a 260px panel meant four were visible; the rest live in
  // the report and the CSV.
  for (const gone of ['Q1', 'Q3', 'Median', 'Std dev', 'Min', 'Max', 'LSL', 'USL']) {
    assert.ok(!headers.includes(gone), `${gone} should not be an on-screen column`);
  }
});

test('a test with one limit has a Ppk; with no limits the column is absent', () => {
  const dies = specDies();
  const oneSided = [{ testNumber: 1050, name: 'Idsat', unit: 'A', limitHigh: 13 }];
  const section = buildTestSection(dies, oneSided, undefined, undefined, undefined, undefined, [{ dies }], undefined, 'compact');
  const headers = [...section.querySelectorAll('th')].map(th => th.textContent);
  assert.ok(headers.includes('Ppk'));
  const none = buildTestSection(dies, [{ testNumber: 1050, name: 'Idsat', unit: 'A' }], undefined, undefined, undefined, undefined, [{ dies }], undefined, 'compact');
  assert.ok(![...none.querySelectorAll('th')].some(th => th.textContent === 'Ppk'));
});

test('Ppk column is absent entirely when no capability population is supplied', () => {
  const section = buildTestSection(specDies(), specDefs, undefined, undefined, undefined, undefined, undefined, undefined, 'compact');
  const headers = [...section.querySelectorAll('th')].map(th => th.textContent);
  assert.ok(!headers.includes('Ppk'));
});

test('a uniform N moves to the section title instead of repeating down a column', () => {
  const dies = specDies();
  const section = buildTestSection(dies, specDefs, undefined, undefined, undefined, undefined, [{ dies }], undefined, 'compact');
  const headers = [...section.querySelectorAll('th')].map(th => th.textContent);
  assert.ok(!headers.includes('N'));
  assert.match(section.textContent, /N=20/);
});

test('a differing N stays a column — that is the case worth seeing', () => {
  const dies = [
    ...Array.from({ length: 6 }, () => die({ hbin: 1, testValues: { 1050: 11, 1051: 4 } })),
    ...Array.from({ length: 3 }, () => die({ hbin: 1, testValues: { 1050: 12 } })),
  ];
  const defs = [
    { testNumber: 1050, name: 'Idsat' },
    { testNumber: 1051, name: 'Ioff' },
  ];
  const section = buildTestSection(dies, defs, undefined, undefined, undefined, undefined, undefined, undefined, 'compact');
  const headers = [...section.querySelectorAll('th')].map(th => th.textContent);
  assert.ok(headers.includes('N'), `expected an N column when counts differ: ${headers}`);
});

// ── Lot population + per-wafer bars ──────────────────────────────────────────

test('lot overview states the die population, not just a wafer count and a percentage', () => {
  const lotSummary = {
    stats: { waferCount: 2, yield: { passDies: 1700, testedDies: 2000, yieldPercent: 85 } },
    perWafer: [
      { waferIndex: 0, summary: { stats: { yieldPercent: 80 } } },
      { waferIndex: 1, summary: { stats: { yieldPercent: 90 } } },
    ],
  };
  const perWaferSummaries = [
    { stats: { analyzedDies: 1000, excludedDies: 40 } },
    { stats: { analyzedDies: 1000, excludedDies: 60 } },
  ];
  const section = buildLotOverviewSection(lotSummary, perWaferSummaries);
  assert.match(section.textContent, /Dies analysed/);
  assert.match(section.textContent, /2,000/);
  assert.match(section.textContent, /100/, 'excluded dies are stated too');
  // The lot's yield, from `stats.yield`: passing dies over tested dies.
  assert.match(section.textContent, /85\.0%Yield/);
});

function lotOf(yields) {
  return {
    level: 'lot', hasNotableFindings: false, findings: [],
    lotYieldSeries: yields.map((y, i) => ({ waferIndex: i, yieldPercent: y })),
    stats: { waferCount: yields.length },
    perWafer: yields.map((y, i) => ({ waferIndex: i, summary: { level: 'wafer', findings: [], stats: { yieldPercent: y, totalDies: 100, analyzedDies: 100, testsConsidered: [], hardBinsConsidered: [] } } })),
  };
}

// ── Panel composition ────────────────────────────────────────────────────────

/** A finding shaped as `analyzeWaferMap` emits them — the narrative renderer
 *  reads `comparison.left`, so a partial fixture throws rather than rendering. */
function finding(i) {
  return {
    id: `f${i}`, level: 'wafer', severity: 'notable',
    variable: { kind: 'yield', label: 'Yield' },
    comparison: { family: 'ring', left: 'Ring 4 (edge)', right: 'rest of map' },
    effect: { direction: 'lower', absoluteDelta: -8.8, relativeDelta: -0.1 },
    stats: { method: 'welch', pValue: 0.001, sampleSizeLeft: 100, sampleSizeRight: 900 },
    summary: `Ring 4 (edge) shows reduced yield (${i}).`,
    highlight: { kind: 'region', regionFamily: 'ring', regionKeys: ['ring-4'] },
  };
}

function sectionTitlesOf(panel) {
  return [...panel.querySelectorAll('div, span')]
    .map(e => e.textContent)
    .filter(t => /^(Findings|Hard bin breakdown|Soft bin breakdown|Ring Yield|Quadrant Yield|Test values)/.test(t));
}


test('Worth a look comes after the glance, and holds every finding', () => {
  const panel = panelDiv();
  const statsSummary = {
    level: 'wafer', hasNotableFindings: false,
    stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0, yieldPercent: 50 },
    findings: [finding(1)],
  };
  renderWaferSummaryContent(panel, { wafer: wafer(), dies: dualBinDies(), statsSummary, plotMode: 'hardBin', onFindingClick: () => {} });
  const order = [...panel.querySelectorAll('[data-wmap-glance-section], [data-wmap-worth]')].map(e => e.dataset.wmapWorth ? 'worth' : 'glance');
  assert.ok(order.includes('glance') && order.includes('worth'), order.join());
  assert.ok(order.lastIndexOf('glance') < order.indexOf('worth'), `the glance before Worth a look: ${order}`);
  assert.ok(panel.querySelector('[data-wmap-finding="f1"]'), 'the finding is listed, as an item or its evidence');
});

test('there is no separate Findings section, and no filter controls', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer(), dies: dualBinDies(),
    statsSummary: {
      level: 'wafer', hasNotableFindings: false,
      stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 },
      findings: Array.from({ length: 12 }, (_, i) => finding(i)),
    },
    onFindingClick: () => {},
  });
  assert.doesNotMatch(panel.textContent, /Kind:|Region:|Detail|Findings \(/);
  assert.equal(panel.querySelectorAll('select').length, 0);
  assert.equal(panel.querySelectorAll('[aria-pressed]').length, 0, 'no severity filter chips');
});

test('a pattern’s item holds its findings, and a low-strength finding is counted apart', () => {
  const pattern = {
    ...finding(0), id: 'p', severity: 'unusual', relatedIds: ['f1'],
    variable: { kind: 'spatialPattern', label: 'Spatial pattern' },
    comparison: { family: 'spatial-pattern', left: 'edge-ring', right: 'random' },
    summary: 'Spatial pattern: edge-ring',
  };
  const render = (activeFindingId) => {
    const panel = panelDiv();
    renderWaferSummaryContent(panel, {
      wafer: wafer(), dies: dualBinDies(),
      statsSummary: {
        level: 'wafer', hasNotableFindings: true,
        stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 },
        findings: [pattern, finding(1), { ...finding(2), severity: 'info', effect: { direction: 'lower', absoluteDelta: 0, relativeDelta: 0 } }],
      },
      onFindingClick: () => {}, activeFindingId,
    });
    return panel;
  };
  const panel = render(null);
  const toggle = [...panel.querySelectorAll('button[data-wmap-evidence]')].find(b => /finding/.test(b.textContent));
  assert.ok(toggle, 'the item the pattern leads says how many findings it holds');
  assert.match(toggle.textContent, /^▸ \d+ findings?$/);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  const list = toggle.nextElementSibling;
  assert.equal(list.style.display, 'none');
  toggle.click();
  assert.match(toggle.textContent, /^▾ /);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(list.style.display, 'block');
  assert.ok(panel.querySelector('[data-wmap-finding="p"]') && panel.querySelector('[data-wmap-finding="f1"]'), 'the pattern and its finding are both listed');

  // Showing one of the findings in a list re-renders the panel; the list it is in stays open.
  const again = render('p');
  const holding = [...again.querySelectorAll('button[data-wmap-evidence]')].find(b => b.nextElementSibling?.querySelector('[data-wmap-finding="p"]'));
  assert.ok(holding, 'the finding on the map is in a list');
  assert.equal(holding.getAttribute('aria-expanded'), 'true', 'the list holding the finding on the map is open');

  // A finding of low strength no item holds is counted in what was compared (in the details view), and listed in the report.
  panel.querySelector('[data-wmap-reference="ref:details"]').click();
  assert.match(panel.querySelector('[data-wmap-checked]').textContent, /1 finding of low strength/);
});

test('the lot panel\'s Bins view lists both bin types, and its headline follows the gallery plot mode', () => {
  const panel = panelDiv();
  const dies = dualBinDies();
  const item = (label) => ({ label, wafer: wafer(), dies, statsSummary: { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 } } });
  renderLotSummaryContent(panel, { lotSummary: lotOf([80, 90]), items: [item('W1'), item('W2')], plotMode: 'softBin' });
  const bins = panel.querySelector('[data-wmap-reference="ref:bins"]');
  assert.ok(bins, 'Where the dies go opens the Bins view');
  assert.match(panel.querySelector('[data-wmap-glance-section="bins"]').textContent, /Bin 7/, 'where the dies go names the soft bins the map shows');
  bins.click();
  assert.match(panel.textContent, /Hard bins.*Soft bins/s, 'the view lists both bin types');
  assert.equal(panel.querySelectorAll('table').length, 2);
  assert.ok(panel.querySelector('[data-wmap-back]'), 'with a way back');
});


// ── Metadata is rendered once, not twice ─────────────────────────────────────

test('the wafer panel drops its metadata section when the caller already shows it', () => {
  const meta = { lot: 'LOT123', waferId: 'W01' };
  const withSection = panelDiv();
  renderWaferSummaryContent(withSection, { wafer: wafer({ metadata: meta }), dies: dualBinDies() });
  assert.match(withSection.textContent, /Wafer information/);
  assert.match(withSection.textContent, /LOT123/);

  // `renderWaferMap` passes this whenever its identity header is mounted — that
  // header's expandable panel is built from the same metadataEntries helpers, so
  // without this the same fields print twice in a 260px column.
  const suppressed = panelDiv();
  renderWaferSummaryContent(suppressed, {
    wafer: wafer({ metadata: meta }), dies: dualBinDies(), metadataShownElsewhere: true,
  });
  assert.doesNotMatch(suppressed.textContent, /Wafer information/);
  // The rest of the panel is untouched.
  assert.match(suppressed.textContent, /bin breakdown/);
});

// ── Per-wafer findings folded into the wafer yield rows ──────────────────────

test('the lot panel offers one report, not a summary/findings pair', () => {
  const items = [
    { label: 'W1', wafer: wafer(), dies: dualBinDies(), statsSummary: { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 } } },
  ];
  const panel = panelDiv();
  renderLotSummaryContent(panel, { lotSummary: lotOf([80]), items });
  const labels = [...panel.querySelectorAll('button')].map(b => b.textContent);
  assert.ok(labels.includes('Summary report'));
  // The separate findings report was a strict subset of this document AND
  // appeared only when some wafer had findings, so the panel's set of exports
  // changed with the data in a way no label explained.
  assert.ok(!labels.includes('Findings report'), labels.join(' | '));
});

// ── Column set follows the surface, not one surface's constraint ─────────────

test('the compact column set is the docked panel\'s alone — other callers keep the full table', async () => {
  const { buildLotTestSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
  const dies = Array.from({ length: 12 }, (_, i) => die({ hbin: 1, testValues: { 1050: 10 + (i % 5) * 0.4 } }));
  const defs = [{ testNumber: 1050, name: 'Idsat', unit: 'A', limitLow: 9, limitHigh: 13 }];

  // Insights' Overview card is a full-width sibling of the chart grid. Trimming
  // it to the 260px panel's budget lost min/quartiles/max/σ for no benefit —
  // which is exactly what happened when the compact set was introduced
  // unconditionally.
  const full = buildLotTestSection(dies, defs, undefined, undefined, undefined, [{ dies }]);
  const fullHeaders = [...full.querySelectorAll('th')].map(t => t.textContent);
  for (const col of ['Min', 'Q1', 'Median', 'Mean', 'Q3', 'Max', 'Std dev', 'Lo limit', 'Hi limit', 'Below lo', 'Above hi']) {
    assert.ok(fullHeaders.includes(col), `full table must keep ${col}: ${fullHeaders}`);
  }

  const compact = buildLotTestSection(dies, defs, undefined, undefined, undefined, [{ dies }], undefined, 'compact');
  const compactHeaders = [...compact.querySelectorAll('th')].map(t => t.textContent);
  assert.deepEqual(compactHeaders, ['Test', 'Mean', 'Ppk', 'Limit yield']);
});

test('the docked wafer panel asks for the compact set', () => {
  const dies = Array.from({ length: 12 }, (_, i) => die({ hbin: 1, testValues: { 1050: 10 + (i % 5) * 0.4 } }));
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer(), dies,
    testDefs: [{ testNumber: 1050, name: 'Idsat', unit: 'A', limitLow: 9, limitHigh: 13 }],
  });
  const headers = [...panel.querySelectorAll('th')].map(t => t.textContent);
  assert.ok(!headers.includes('Std dev'), `panel stays compact: ${headers}`);
});

// ── Default collapse state ──────────────────────────────────────────────────
//
// Seven always-open sections in a 300px column pushed findings and the bin
// breakdown — the two that are acted on — below two dense reference tables.
// Collapsing the reference sections lifts the rest WITHOUT reordering them,
// which was the alternative considered and rejected (sections moving between
// renders is disorienting; a shorter panel is not).

/** `{ title, open }` per section, in panel order. */
function sectionOpenState(panel) {
  return [...panel.querySelectorAll('button[aria-expanded]')].map(btn => ({
    // The toggle's text starts with the ▶/▼ disclosure glyph and can end with a
    // badge count, so match on words rather than anchoring to either end.
    title: btn.textContent.replace(/\s+/g, ' ').replace(/[▶▼]/g, '').trim(),
    open: btn.getAttribute('aria-expanded') === 'true',
  }));
}

function fullPanel() {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer(), dies: dualBinDies(),
    statsSummary: { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0, yieldPercent: 50 }, findings: [finding(1)] },
    plotMode: 'hardBin',
    onFindingClick: () => {},
  });
  return panel;
}

test('a section\'s ▸ opens its full table in the panel\'s place, and Back returns to the summary', () => {
  const panel = fullPanel();
  const ref = panel.querySelector('[data-wmap-reference]');
  assert.ok(ref, 'a section that opens a table');
  ref.click();
  assert.ok(panel.querySelector('[data-wmap-back]'), 'a detail view, with Back');
  assert.equal(panel.querySelector('[data-wmap-verdict]').closest('[data-wmap-results] > div').style.display, 'none', 'the summary gives way to it');
  panel.querySelector('[data-wmap-back]').click();
  assert.equal(panel.querySelector('[data-wmap-back]'), null);
});

test('a bar in a detail table sits on a track of its own width, so a narrow table cannot squeeze it away', () => {
  const panel = panelDiv();
  const dies = dualBinDies();
  const item = (label) => ({ label, wafer: wafer(), dies, statsSummary: { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 } } });
  renderLotSummaryContent(panel, { lotSummary: lotOf([80, 90]), items: [item('W1'), item('W2')] });
  panel.querySelector('[data-wmap-reference="ref:bins"]').click();
  const tracks = [...panel.querySelectorAll('td span[aria-hidden="true"]')].filter(t => t.style.width.endsWith('px') && t.firstElementChild);
  assert.ok(tracks.length > 0, 'bars have a fixed-width track');
  for (const t of tracks) assert.match(t.firstElementChild.style.width, /^\d+%$/, 'the bar is a share of its track');
});

test('Wafer yield shows the fields that make groups of wafers, never a date or a time', () => {
  const panel = panelDiv();
  const dies = dualBinDies();
  const meta = (i) => ({ waferId: `W${i}`, split: i % 2 ? 'A' : 'B', testDate: `2026-01-0${i}`, setupTime: `0${i}:00` });
  const items = [1, 2, 3, 4].map(i => ({ label: `W${i}`, wafer: wafer({ metadata: meta(i) }), dies,
    statsSummary: { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 } } }));
  renderLotSummaryContent(panel, { lotSummary: lotOf([80, 90, 85, 70]), items });
  panel.querySelector('[data-wmap-reference="ref:wafers"]').click();
  const heads = [...panel.querySelectorAll('th')].map(t => t.textContent.replace(/[▲▼]/g, '').trim());
  assert.ok(heads.some(h => /split/i.test(h)), heads.join());
  assert.ok(!heads.some(h => /date|time/i.test(h)), `no date or time column: ${heads.join()}`);
});

test('every reference view, on a wafer and on a lot, opens and goes back to the summary', () => {
  const dies = dualBinDies();
  const item = (label) => ({ label, wafer: wafer(), dies, statsSummary: { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0 } } });
  const lot = panelDiv();
  renderLotSummaryContent(lot, { lotSummary: lotOf([80, 90]), items: [item('W1'), item('W2')] });
  for (const panel of [fullPanel(), lot]) {
    const ids = [...panel.querySelectorAll('[data-wmap-reference]')].map(b => b.dataset.wmapReference);
    assert.ok(ids.length >= 2, ids.join());
    for (const id of ids) {
      panel.querySelector(`[data-wmap-reference="${id}"]`).click();
      assert.ok(panel.querySelector('[data-wmap-back]'), `${id} opens`);
      panel.querySelector('[data-wmap-back]').click();
      assert.equal(panel.querySelector('[data-wmap-back]'), null, `${id}: Back returns to the summary`);
      assert.ok(panel.querySelector(`[data-wmap-reference="${id}"]`).offsetParent !== undefined);
    }
  }
});

// ── Findings notice ──────────────────────────────────────────────────────────
// A host row at the top of the Findings section, for stating that a category of
// finding is absent and offering to compute it. The case that motivates it: the
// regional test-value pass is expensive, so a host may skip it — and a reader
// looking at the Findings list has no way to tell that it did. See FindingsNotice.

/** Minimal params for renderWaferSummaryContent's findings path. */
function waferParams(statsSummary, findingsNotice) {
  return {
    wafer: wafer(), dies: dualBinDies(), statsSummary,
    onFindingClick: () => {},
    activeFindingId: null,
    findingsNotice,
  };
}
const noFindings = { level: 'wafer', hasNotableFindings: false, findings: [], stats: { totalDies: 0, analyzedDies: 0, yieldPercent: null, testsConsidered: [], hardBinsConsidered: [] } };
const findingsSectionOf = (panel) => panel.querySelector('[data-wmap-results]');

test('the findings notice renders its message, detail and action', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, waferParams(noFindings, {
    message: 'Test-value findings are not included.',
    detail: 'Regional analysis of 30 tests across 25 wafers — about 10s.',
    actionLabel: 'Analyse',
    onAction: () => {},
  }));
  const text = panel.textContent ?? '';
  assert.match(text, /Test-value findings are not included\./);
  assert.match(text, /30 tests across 25 wafers — about 10s/);
  const btn = [...panel.querySelectorAll('button')].find(b => b.textContent === 'Analyse');
  assert.ok(btn, 'expected an "Analyse" action button');
});

test('the notice renders even when the lot has no findings at all', () => {
  // The load-bearing case: on a lot whose only findings WOULD have come from the
  // skipped analysis, the section is otherwise empty and used to return null —
  // hiding the very offer to run it, exactly when it matters most.
  const panel = panelDiv();
  renderWaferSummaryContent(panel, waferParams(noFindings, {
    message: 'Test-value findings are not included.', actionLabel: 'Analyse', onAction: () => {},
  }));
  assert.ok(findingsSectionOf(panel), 'expected the results, with the notice in them');
  assert.match(findingsSectionOf(panel).textContent, /Test-value findings are not included\./);
  assert.match(panel.textContent ?? '', /Test-value findings are not included\./);
});

test('no notice and no findings: What stands out says nothing stands out, with no notice row and no empty list', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, waferParams(noFindings, undefined));
  assert.match(panel.textContent ?? '', /Nothing stands out/);
  assert.equal(panel.querySelectorAll('[data-wmap-evidence]').length, 0, 'no finding lists to open');
});

test('the notice action fires exactly once per click', () => {
  const panel = panelDiv();
  let calls = 0;
  renderWaferSummaryContent(panel, waferParams(noFindings, {
    message: 'Test-value findings are not included.',
    actionLabel: 'Analyse',
    onAction: () => { calls++; },
  }));
  const btn = [...panel.querySelectorAll('button')].find(b => b.textContent === 'Analyse');
  btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  assert.equal(calls, 1);
});

test('a message-only notice renders no button', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, waferParams(noFindings, {
    message: 'Test-value findings are not included.',
  }));
  assert.match(panel.textContent ?? '', /Test-value findings are not included\./);
  assert.equal([...panel.querySelectorAll('button')].some(b => b.textContent === 'Analyse'), false);
});

test('Failing tests: a functional test row acts like a measured one — it goes through onTestClick and marks itself active', () => {
  const stats = {
    totalDies: 6, testsConsidered: [], hardBinsConsidered: [], analyzedDies: 6, excludedDies: 0, yieldPercent: 50,
    testSpecYield: [{ testNumber: 1, label: 'Iddq', totalDies: 6, passDies: 4, failLowDies: 0, failHighDies: 2, yieldPercent: 66.7 }],
    functionalYield: [{ testNumber: 2004, label: 'pll_lock', totalDies: 6, passDies: 5, failDies: 1, passRatePercent: 83.3 }],
  };
  const statsSummary = { level: 'wafer', hasNotableFindings: false, stats, findings: [] };
  const clicked = [];
  const shown = [];
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer(), dies: dualBinDies(), statsSummary, plotMode: 'hardBin',
    onTestClick: (n) => clicked.push(n), onShowDies: (sel) => shown.push(sel.key), activeTest: 2004,
  });
  const fn = panel.querySelector('[data-wmap-glance="test:2004"]');
  const measured = panel.querySelector('[data-wmap-glance="test:1"]');
  assert.ok(fn && measured, 'both tests are listed under Failing tests');
  assert.equal(fn.dataset.on, 'true', 'the active functional test is marked');
  fn.click(); measured.click();
  assert.deepEqual(clicked, [2004, 1], 'both rows plot their test');
  assert.deepEqual(shown, [], 'neither row falls back to outlining dies');
});
