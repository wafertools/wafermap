import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.HTMLDivElement = dom.window.HTMLDivElement;
globalThis.Node = dom.window.Node;

const { TABLE_CSV, buildBinSection, buildTestSection, buildLotTestSection, buildCompactMetadataRows, buildMetadataStripRow, buildMetadataStripBox, metadataEntries, renderWaferSummaryContent: renderWaferSummaryContentRaw, renderLotSummaryContent: renderLotSummaryContentRaw } =
  await import('../dist/packages/canvas-adapter/summaryPanel.js');
// These panels are built without a map, so each test states the pass bins it judges by.
const renderWaferSummaryContent = (panel, params) => renderWaferSummaryContentRaw(panel, { passBins: [1], ringCount: 4, ...params });
const renderLotSummaryContent = (panel, params) => renderLotSummaryContentRaw(panel, { passBins: [1], ringCount: 4, ...params });

function die(overrides) {
  return { x: 0, y: 0, testValues: {}, ...overrides };
}

function wafer(overrides) {
  return { diameter: 300, radius: 150, center: { x: 0, y: 0 }, orientation: 0, ...overrides };
}

test('buildBinSection — precomputed counts produce the same text as the raw-scan fallback', () => {
  const dies = [
    die({ hbin: 1 }), die({ hbin: 1 }), die({ hbin: 2 }),
    die({ hbin: 1, partial: true }), // excluded from both paths
  ];
  const fallback = buildBinSection(dies, undefined, 'hard', undefined, undefined, [1]);
  // 5th positional arg, not the 4th — the 4th is `binColors`. This previously
  // passed the counts object into the 4th (then colour-scheme) slot, so BOTH sides fell through
  // to the raw-die scan and the assertion compared the fallback with itself: the
  // precomputed path this test exists to cover was never actually exercised.
  const precomputed = buildBinSection(dies, undefined, 'hard', undefined, { 1: 2, 2: 1 }, [1]);
  assert.equal(fallback.textContent, precomputed.textContent);
});

test('buildBinSection — precomputed counts are used even when they disagree with dies (proves the fast path is taken)', () => {
  const dies = [die({ hbin: 1 })];
  const section = buildBinSection(dies, undefined, 'hard', undefined, { 1: 999 }, [1]);
  assert.match(section.textContent, /999/);
});

test('buildTestSection — precomputed perTestStats/testSpecYield produce the same text as the raw-scan fallback', () => {
  const dies = [
    die({ testValues: { 1050: 1 } }),
    die({ testValues: { 1050: 3 } }),
    die({ testValues: { 1050: 5 } }),
  ];
  const testDefs = [{ testNumber: 1050, name: 'Idsat', unit: 'A', limitLow: 0, limitHigh: 10 }];
  const fallback = buildTestSection(dies, testDefs);
  const precomputed = buildTestSection(dies, testDefs, undefined, {
    perTestStats: [{ testNumber: 1050, min: 1, max: 5, mean: 3, count: 3 }],
    testSpecYield: [{ testNumber: 1050, totalDies: 3, yieldPercent: 100, failLowDies: 0, failHighDies: 0 }],
  });
  assert.equal(fallback.textContent, precomputed.textContent);
});

test('buildTestSection — falls back per-test when a test is missing from precomputed data', () => {
  const dies = [die({ testValues: { 1050: 1 } }), die({ testValues: { 1060: 2 } })];
  const testDefs = [
    { testNumber: 1050, name: 'Idsat' },
    { testNumber: 1060, name: 'Vth' },
  ];
  // Only 1050 is precomputed — 1060 must still render via the raw scan.
  const section = buildTestSection(dies, testDefs, undefined, {
    perTestStats: [{ testNumber: 1050, min: 1, max: 1, mean: 1, count: 1 }],
  });
  assert.match(section.textContent, /Idsat/);
  assert.match(section.textContent, /Vth/);
});

test('metadataEntries — drops null/undefined/empty-string values, keeps everything else stringified', () => {
  const entries = metadataEntries({ lot: 'LOT123', waferId: 5, temperature: undefined, split: null, note: '' });
  assert.deepEqual(entries, [['lot', 'LOT123'], ['waferId', '5']]);
});

test('metadataEntries — empty input returns an empty array', () => {
  assert.deepEqual(metadataEntries({}), []);
});

test('buildCompactMetadataRows — returns null for a metadata object with nothing displayable', () => {
  assert.equal(buildCompactMetadataRows({ note: '', temperature: undefined }), null);
});

test('buildCompactMetadataRows — one field per line', () => {
  const meta = { lot: 'LOT123', waferId: 'W01' };
  const compact = buildCompactMetadataRows(meta);
  // The shared field list: a label cell and a value cell per field, in two aligned columns.
  assert.equal(compact.children.length, 4, 'a label and a value per field');
  assert.equal(compact.style.gridTemplateColumns, 'max-content 1fr');
  assert.deepEqual([...compact.children].filter((_, i) => i % 2 === 1).map(c => c.textContent), ['LOT123', 'W01']);
});

test('buildMetadataStripRow — returns null for no items and no stacked context', () => {
  assert.equal(buildMetadataStripRow([]), null);
  assert.equal(buildMetadataStripRow([{ metadata: {} }]), null);
});

test('buildMetadataStripRow — a field that varies across items shows every distinct value, not just the first item\'s (the gallery-vs-Insights metadata bug)', () => {
  const items = [
    { metadata: { lot: 'LOT123', split: 'TT' } },
    { metadata: { lot: 'LOT123', split: 'FF' } },
    { metadata: { lot: 'LOT123', split: 'FS' } },
  ];
  const row = buildMetadataStripRow(items);
  assert.match(row.textContent, /Lot: LOT123/);
  // `split` is curated first (DEFAULT_FACET_CURATION), and its 3 same-coverage
  // values sort alphabetically — not insertion order, so this is "FF, FS, TT".
  assert.match(row.textContent, /Split: FF, FS, TT/);
  assert.doesNotMatch(row.textContent, /^Split: TT$/m, 'must not collapse to only the first item\'s value');
});

test('buildMetadataStripRow — stacked context prefixes "N wafers stacked" even with no metadata', () => {
  const row = buildMetadataStripRow([], { lotSize: 5, aggrMethod: 'mean' });
  assert.match(row.textContent, /5 wafers stacked · mean/);
});

test('buildMetadataStripBox — null for empty input, otherwise wraps the row in boxed chrome', () => {
  assert.equal(buildMetadataStripBox([]), null);
  const box = buildMetadataStripBox([{ metadata: { lot: 'LOT123' } }]);
  assert.match(box.textContent, /Lot: LOT123/);
  assert.equal(box.style.border !== '', true, 'has boxed chrome, unlike the bare row');
});

test('buildFunctionalTestSection — pass-rate rows from recorded verdicts and legacy 0/1 data', async () => {
  const { buildFunctionalTestSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
  const defs = [
    { testNumber: 1050, name: 'Idsat' },
    { testNumber: 2001, name: 'scan_chain', testType: 'F' },
    { testNumber: 2002, name: 'bist', testType: 'F' },
  ];
  const dies = [
    die({ testPass: { 2001: true },  testValues: { 1050: 1, 2002: 1 } }),
    die({ testPass: { 2001: false }, testValues: { 1050: 2, 2002: 0 } }),
    die({ testPass: { 2001: true },  testValues: { 1050: 3 } }),          // no bist verdict
    die({ testPass: { 2001: true },  testValues: { 2002: 1 }, partial: true }), // excluded
  ];
  const section = buildFunctionalTestSection(dies, defs);
  assert.ok(section, 'section renders when functional defs exist');
  assert.match(section.textContent, /Functional tests/);
  assert.match(section.textContent, /scan_chain/);
  assert.match(section.textContent, /bist/);
  // scan_chain: 3 verdicts, 2 pass → 66.7%; bist (legacy 0/1): 2 of 2 → 50.0%.
  // The counts differ between the two tests here, so N stays as its own column
  // rather than being hoisted to the title, and the pass-rate cell carries the
  // percentage alone — it no longer repeats the N that the column already shows.
  assert.match(section.textContent, /scan_chain32166\.7%/);
  assert.match(section.textContent, /bist21150\.0%/);
  assert.match(section.textContent, /TestNPassFailPass rate/);
  // parametric test never appears
  assert.doesNotMatch(section.textContent, /Idsat/);
});

test('buildFunctionalTestSection — null without functional defs; precomputed rows win', async () => {
  const { buildFunctionalTestSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
  assert.equal(buildFunctionalTestSection([die({ testValues: { 1050: 1 } })], [{ testNumber: 1050, name: 'Idsat' }]), null);

  const precomputed = [{ testNumber: 2001, label: 'scan_chain', passDies: 90, failDies: 10, totalDies: 100, passRatePercent: 90 }];
  const section = buildFunctionalTestSection([], [{ testNumber: 2001, name: 'scan_chain', testType: 'F' }], precomputed);
  assert.match(section.textContent, /90\.0%/);
  // One test, so every row shares N: the column is dropped and the population
  // moves into the section title. It must still be stated somewhere — dropping
  // a uniform column must never drop the number itself.
  assert.match(section.textContent, /N=100/);
  assert.doesNotMatch(section.textContent, /TestNPassFail/);
});

test('buildLotFunctionalSection — pools per-wafer functionalYield counts exactly', async () => {
  const { buildLotFunctionalSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
  const defs = [{ testNumber: 2001, name: 'scan_chain', testType: 'F' }];
  const mkSummary = (passDies, failDies) => ({
    stats: { functionalYield: [{ testNumber: 2001, label: 'scan_chain', passDies, failDies, totalDies: passDies + failDies, passRatePercent: (passDies / (passDies + failDies)) * 100 }] },
  });
  const section = buildLotFunctionalSection([], defs, [mkSummary(8, 2), mkSummary(6, 4)]);
  // pooled: 14 pass / 20 total = 70.0%, with N=20 hoisted into the title
  assert.match(section.textContent, /70\.0%/);
  assert.match(section.textContent, /N=20/);
  assert.match(section.textContent, /scan_chain1467/);
});

// ── CsvExportContext: wafer identity on the per-test CSVs ──────────────────
//
// Neither exported CSV previously carried any wafer/lot identifier at all —
// concatenating several wafers' test-values.csv files produced rows with no
// way to tell which wafer a row came from.

/** Saves a statistics table's CSV through the save hook it was built with: the export a Data tab's Export CSV runs. */
const saveTable = (section) => {
  const el = section.matches?.('[data-wmap-table-csv]') ? section : section.querySelector('[data-wmap-table-csv]');
  return TABLE_CSV.get(el).save();
};
const clickExport = saveTable;

test('buildTestSection — a supplied waferMetadata is stamped as leading CSV columns, not table columns', () => {
  const dies = [die({ testValues: { 1050: 1 } }), die({ testValues: { 1050: 3 } })];
  const testDefs = [{ testNumber: 1050, name: 'Idsat', unit: 'A' }];

  const saved = {};
  const section = buildTestSection(dies, testDefs, undefined, undefined, (text) => { saved.text = text; }, {
    waferMetadata: { lot: 'L1', waferId: 'W1' },
  });
  clickExport(section);

  const headerLine = saved.text.split('\n')[0];
  assert.match(headerLine, /^Lot,Wafer/);
  // The on-screen table must NOT gain a Lot/Wafer column — wafer metadata is CSV-only by default.
  const domHeaders = [...section.querySelectorAll('thead th')].map(th => th.textContent);
  assert.ok(!domHeaders.some(h => /lot/i.test(h)));
});

test('buildLotTestSection — pooled CSV gains the wafer identity that was previously entirely absent', () => {
  const testDefs = [{ testNumber: 1050, name: 'Idsat', unit: 'A' }];
  const mkSummary = (waferId, min, max, mean, count) => ({
    wafer: { lot: 'L1', waferId },
    stats: { perTestStats: [{ testNumber: 1050, min, max, mean, count }] },
  });
  const perWaferSummaries = [mkSummary('W1', 1, 5, 3, 10), mkSummary('W2', 2, 6, 4, 10)];
  const dies = [die({ testValues: { 1050: 3 } })];

  const saved = {};
  const section = buildLotTestSection(dies, testDefs, undefined, perWaferSummaries, (text) => { saved.text = text; });
  clickExport(section);

  const headerLine = saved.text.split('\n')[0];
  // 'Lot' is common across both wafers and must appear; 'Wafer' (waferId) varies and must NOT.
  assert.match(headerLine, /^Lot,/);
  assert.ok(!headerLine.includes('Wafer'), `pooled CSV must not claim a single wafer identity: ${headerLine}`);

  // Population is named on screen — an aggregated population must be identified.
  assert.match(section.textContent, /all dies of 2 wafers/);
});

test('buildLotTestSection — a mixed lot (no common metadata) emits no false identity column at all', () => {
  const testDefs = [{ testNumber: 1050, name: 'Idsat', unit: 'A' }];
  const mkSummary = (lot, waferId) => ({
    wafer: { lot, waferId },
    stats: { perTestStats: [{ testNumber: 1050, min: 1, max: 5, mean: 3, count: 10 }] },
  });
  // Different lots — nothing is common, so no identity column should appear at all.
  const perWaferSummaries = [mkSummary('L1', 'W1'), mkSummary('L2', 'W2')];
  const dies = [die({ testValues: { 1050: 3 } })];

  const saved = {};
  const section = buildLotTestSection(dies, testDefs, undefined, perWaferSummaries, (text) => { saved.text = text; });
  clickExport(section);

  const headerLine = saved.text.split('\n')[0];
  // No METADATA identity columns — nothing is common across these wafers, and a
  // "Lot" column would be a false claim.
  assert.ok(!/\bLot\b/.test(headerLine), `no false Lot column: ${headerLine}`);
  assert.ok(!/\bWafer\b/.test(headerLine), `no false Wafer column: ${headerLine}`);
  // Population IS emitted, and must be: a mixed pool has no shared identity but
  // it is still a pool, and a file whose N is the sum of several wafers has to say
  // so or it reads as one wafer's data.
  assert.ok(headerLine.startsWith('Population,Test,'), `expected a Population column: ${headerLine}`);
  assert.ok(saved.text.split('\n')[1].startsWith('all dies of 2 wafers,'));
});

test('buildTestSection / buildFunctionalTestSection CSVs never contain a die-level metadata key', async () => {
  const { buildFunctionalTestSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
  const dies = [die({ testValues: { 1050: 1 }, metadata: { part_id: 'XJ-1' } })];
  const testDefs = [{ testNumber: 1050, name: 'Idsat' }];

  const saved1 = {};
  const s1 = buildTestSection(dies, testDefs, undefined, undefined, (text) => { saved1.text = text; }, {
    waferMetadata: { lot: 'L1' },
  });
  clickExport(s1);
  assert.ok(!saved1.text.split('\n')[0].toLowerCase().includes('part'));

  const funcDies = [die({ testValues: {}, testPass: { 2001: true }, metadata: { part_id: 'XJ-1' } })];
  const funcDefs = [{ testNumber: 2001, name: 'scan_chain', testType: 'F' }];
  const saved2 = {};
  const s2 = buildFunctionalTestSection(funcDies, funcDefs, undefined, (text) => { saved2.text = text; }, {
    waferMetadata: { lot: 'L1' },
  });
  clickExport(s2);
  assert.ok(!saved2.text.split('\n')[0].toLowerCase().includes('part'));
});

// ── "Data tables" button: gates the modal of Statistics (| Wafers) | Dies tables ──
//
// No dedicated toolbar button — reached only from an already-open summary
// panel, the same way "Summary report" opens the HTML report without one.

function panelDiv() {
  return document.createElement('div');
}

function clickLink(panel, text) {
  const btn = [...panel.querySelectorAll('button')].find(b => b.textContent === text);
  assert.ok(btn, `expected a "${text}" button in the panel`);
  btn.click();
}

test('renderWaferSummaryContent — "Data tables" is present by default (no dieListOptions at all)', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer({ metadata: { lot: 'L1' } }),
    dies: [die({ hbin: 1 })],
  });
  assert.ok([...panel.querySelectorAll('button')].some(b => b.textContent === 'Data tables'));
});

test('renderWaferSummaryContent — "Data tables" is absent when explicitly disabled', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer({ metadata: { lot: 'L1' } }),
    dies: [die({ hbin: 1 })],
    dieListOptions: { enabled: false },
  });
  assert.ok(![...panel.querySelectorAll('button')].some(b => b.textContent === 'Data tables'));
});

test('renderWaferSummaryContent — "Data tables" is absent when there are no dies, even with the default enabled', () => {
  const panel = panelDiv();
  renderWaferSummaryContent(panel, {
    wafer: wafer({ metadata: {} }),
    dies: [],
  });
  assert.ok(![...panel.querySelectorAll('button')].some(b => b.textContent === 'Data tables'));
});

const untilFound = async (find, tries = 200) => {
  for (let i = 0; i < tries; i++) { const v = find(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  return find();
};
const dieRows = () => [...document.querySelectorAll('.wmap-dielist-table tbody tr[aria-rowindex]')];

test('renderWaferSummaryContent — "Data tables" opens a modal with this wafer\'s dies and metadata', async () => {
  const panel = panelDiv();
  document.body.innerHTML = '';
  renderWaferSummaryContent(panel, {
    wafer: wafer({ metadata: { lot: 'L1', waferId: 'W1' } }),
    dies: [die({ hbin: 1, metadata: { part_id: 'XJ-1' } }), die({ hbin: 2 })],
    dieListOptions: { enabled: true },
  });
  clickLink(panel, 'Data tables');

  assert.ok(await untilFound(() => document.body.querySelector('.wmap-dielist-table')), 'expected a die table to have been mounted into the modal');
  const headers = [...document.querySelectorAll('.wmap-dielist-th')].map(th => th.textContent);
  assert.ok(headers.some(h => /part/i.test(h)), `expected a part_id column: ${headers}`);
  assert.equal(dieRows().length, 2);
  // Statistics is offered alongside; a single wafer has no Wafers table.
  assert.deepEqual([...document.querySelectorAll('[data-wmap-data-view]')].map(b => b.dataset.wmapDataView), ['statistics', 'dies']);
});

test('renderLotSummaryContent — "Data tables" pools every wafer\'s dies with a Wafer column, and offers a Wafers table', async () => {
  const panel = panelDiv();
  document.body.innerHTML = '';
  const lotSummary = { level: 'lot', hasNotableFindings: false, findings: [], lotYieldSeries: [], stats: { waferCount: 2 }, perWafer: [] };
  const items = [
    { label: 'W1', wafer: wafer({ metadata: { lot: 'L1', waferId: 'W1' } }), dies: [die({ hbin: 1 })] },
    { label: 'W2', wafer: wafer({ metadata: { lot: 'L1', waferId: 'W2' } }), dies: [die({ hbin: 2 }), die({ hbin: 1 })] },
  ];
  renderLotSummaryContent(panel, { lotSummary, items, dieListOptions: { enabled: true } });
  clickLink(panel, 'Data tables');

  assert.ok(await untilFound(() => document.body.querySelector('.wmap-dielist-table')));
  const headers = [...document.querySelectorAll('.wmap-dielist-th')].map(th => th.textContent);
  assert.equal(headers[0], 'Wafer', `expected the Wafer column leading: ${headers}`);
  const rows = dieRows();
  assert.equal(rows.length, 3, 'all dies across both wafers');
  assert.deepEqual(rows.map(r => r.querySelector('td').textContent).sort(), ['W1', 'W2', 'W2']);
  assert.deepEqual([...document.querySelectorAll('[data-wmap-data-view]')].map(b => b.dataset.wmapDataView), ['statistics', 'wafers', 'dies']);
});

// ── "Summary report": opens in an in-app modal by default —
// no setReportOpener/window.open required just to view a report. ─────────────

/** The report builders load on demand, so a report opens a tick after its button is clicked. */
const until = async (find, tries = 100) => {
  for (let i = 0; i < tries; i++) { const v = find(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  return find();
};

test('renderWaferSummaryContent — "Summary report" opens an in-app modal with the report as an iframe, not window.open', async () => {
  const panel = panelDiv();
  document.body.innerHTML = '';
  renderWaferSummaryContent(panel, {
    wafer: wafer({ metadata: { lot: 'L1' } }),
    dies: [die({ hbin: 1 })],
    yieldSummary: { passDies: 1, failDies: 0, edgeExcludedDies: 0, partialDies: 0, totalDies: 1, yieldPercent: 100, yieldPercentGross: null },
    dataCoverage: { filledDies: 1, totalDies: 1, edgeExcludedDies: 0, ratio: 1, unpositionedDies: 0 },
  });
  clickLink(panel, 'Summary report');

  const modal = await until(() => document.body.querySelector('.wmap-modal-box'));
  assert.ok(modal, 'expected an in-app modal to have been mounted, not a window.open() call');
  const iframe = modal.querySelector('iframe');
  assert.ok(iframe, 'expected the report HTML to be rendered via an iframe');
  assert.match(iframe.srcdoc, /<!DOCTYPE html>/i);
  assert.match(iframe.srcdoc, /L1/, 'expected the actual report content in srcdoc, not a placeholder');
  assert.ok(modal.querySelector('button[aria-label="Print / Save as PDF"]'), 'expected a print header button');
  assert.ok([...modal.querySelectorAll('button')].some(b => b.textContent.includes('Open as full page')), 'expected the "open as full page" fallback link');
});

test('renderLotSummaryContent — "Summary report" opens an in-app modal too', async () => {
  const panel = panelDiv();
  document.body.innerHTML = '';
  const lotSummary = { level: 'lot', hasNotableFindings: false, findings: [], lotYieldSeries: [], stats: { waferCount: 1 }, perWafer: [] };
  const items = [{ label: 'W1', wafer: wafer({ metadata: { lot: 'L1' } }), dies: [die({ hbin: 1 })] }];
  renderLotSummaryContent(panel, { lotSummary, items });
  clickLink(panel, 'Summary report');

  const modal = await until(() => document.body.querySelector('.wmap-modal-box'));
  assert.ok(modal, 'expected an in-app modal to have been mounted');
  assert.ok(modal.querySelector('iframe'), 'expected the lot report HTML to be rendered via an iframe');
});

test('renderLotSummaryContent — "Data tables" Dies CSV: a common field once per row, a field that groups the wafers with each die\'s own value', async () => {
  const panel = panelDiv();
  document.body.innerHTML = '';
  const lotSummary = { level: 'lot', hasNotableFindings: false, findings: [], lotYieldSeries: [], stats: { waferCount: 2 }, perWafer: [] };
  const items = [
    // 'lot' is common to both, 'product' is not — the mixed-lot "no false claim" case.
    { label: 'W1', wafer: wafer({ metadata: { lot: 'L1', product: 'A' } }), dies: [die({ hbin: 1 })] },
    { label: 'W2', wafer: wafer({ metadata: { lot: 'L1', product: 'B' } }), dies: [die({ hbin: 2 })] },
  ];
  const saved = {};
  renderLotSummaryContent(panel, {
    lotSummary, items, dieListOptions: { enabled: true }, onSaveText: (text) => { saved.text = text; },
  });
  clickLink(panel, 'Data tables');

  const exportBtn = await untilFound(() => document.querySelector('[data-wmap-data-export]'));
  assert.ok(exportBtn, 'expected an Export CSV button inside the modal');
  exportBtn.click();

  const [headerLine, ...lines] = saved.text.trim().split('\n');
  const head = headerLine.split(',');
  assert.ok(head.includes('Lot'), `common field should appear: ${headerLine}`);
  // A field that differs between the wafers is each die's own wafer's value, never one wafer's value for all.
  const waferCol = head.indexOf('Wafer'), product = head.indexOf('Product');
  assert.ok(product >= 0, `a field that groups the wafers is a column: ${headerLine}`);
  const byWafer = Object.fromEntries(lines.map(l => l.split(',')).map(c => [c[waferCol], c[product]]));
  assert.deepEqual(byWafer, { W1: 'A', W2: 'B' });
});

test('renderLotSummaryContent — "Data tables" is present by default (no dieListOptions at all)', () => {
  const panel = panelDiv();
  const lotSummary = { level: 'lot', hasNotableFindings: false, findings: [], lotYieldSeries: [], stats: { waferCount: 1 }, perWafer: [] };
  const items = [{ label: 'W1', wafer: wafer({ metadata: {} }), dies: [die({ hbin: 1 })] }];
  renderLotSummaryContent(panel, { lotSummary, items });
  assert.ok([...panel.querySelectorAll('button')].some(b => b.textContent === 'Data tables'));
});

test('renderLotSummaryContent — "Data tables" is absent when explicitly disabled', () => {
  const panel = panelDiv();
  const lotSummary = { level: 'lot', hasNotableFindings: false, findings: [], lotYieldSeries: [], stats: { waferCount: 1 }, perWafer: [] };
  const items = [{ label: 'W1', wafer: wafer({ metadata: {} }), dies: [die({ hbin: 1 })] }];
  renderLotSummaryContent(panel, { lotSummary, items, dieListOptions: { enabled: false } });
  assert.ok(![...panel.querySelectorAll('button')].some(b => b.textContent === 'Data tables'));
});

// ── CSV identity columns are IDENTITY, not the whole metadata blob ──────────
//
// A host that maps an STDF header into wafer metadata carries WCR geometry
// (Center X/Y, Die Ht/Wid, Pos X/Y, Wafr Siz, Wf Flat, Wf Units, Job Rev)
// alongside the identity fields. The export used `waferKeys: 'auto'`, so all
// fifteen became constant leading columns on every row — pushing the statistics
// off the right of the screen while answering none of "which wafer is this?".

const STDF_SHAPED_METADATA = {
  lot: 'PVT-LOT-05', waferId: 'W03', product: 'CHIP-PVT', testProgram: 'corner_test',
  centerX: 0, centerY: 0, dieHt: 16.9, dieWid: 16.9, jobRev: '1.0', nodeName: 'node-01',
  posX: 'R', posY: 'U', testerType: 'UltraTester-9000', wafrSiz: 300, wfFlat: 'D', wfUnits: 3,
};

test('per-test CSV carries the identity fields and drops the geometry blob', () => {
  const testDefs = [{ testNumber: 1050, name: 'vth', unit: 'mV', limitLow: 260, limitHigh: 380 }];
  const dies = Array.from({ length: 12 }, (_, i) => die({ hbin: 1, testValues: { 1050: 300 + i } }));
  const saved = {};
  const section = buildTestSection(
    dies, testDefs, undefined, undefined, (text) => { saved.text = text; },
    { waferMetadata: STDF_SHAPED_METADATA },
  );
  clickExport(section);
  const header = saved.text.split('\n')[0];

  for (const identity of ['Lot', 'Product', 'Test Program', 'Wafer Id']) {
    assert.ok(header.includes(identity), `${identity} identifies the population: ${header}`);
  }
  for (const noise of ['Center X', 'Die Ht', 'Pos X', 'Wafr Siz', 'Wf Flat', 'Wf Units', 'Job Rev', 'Tester Type']) {
    assert.ok(!header.includes(noise), `${noise} is setup/geometry, not identity: ${header}`);
  }
  // And the statistics still start near the front rather than behind 15 columns.
  assert.ok(header.indexOf('Test,') < 40, `statistics must not be pushed right: ${header}`);
});

test('a lot per-test CSV says which wafers it covers', () => {
  const testDefs = [{ testNumber: 1050, name: 'vth' }];
  const mkSummary = () => ({
    wafer: { lot: 'L1' },
    stats: { perTestStats: [{ testNumber: 1050, min: 1, max: 5, mean: 3, count: 10 }] },
  });
  const saved = {};
  const section = buildLotTestSection(
    [die({ testValues: { 1050: 3 } })], testDefs, undefined,
    [mkSummary(), mkSummary(), mkSummary()],
    (text) => { saved.text = text; },
  );
  clickExport(section);
  const [header, first] = saved.text.split('\n');
  // `populationLabel` was documented as emitting this column from the start and
  // never did — so a file whose N is the sum of several wafers read as one
  // wafer's data.
  assert.ok(header.includes('Population'), header);
  assert.ok(first.includes('all dies of 3 wafers'), first);
});

test('Spec Yield N is emitted only when it can differ from the row N', () => {
  const testDefs = [{ testNumber: 1050, name: 'vth', limitLow: 0, limitHigh: 1000 }];
  const saved = {};
  // Every die has a value, so the spec population and N are the same number —
  // the column would repeat it in two adjacent cells on every row.
  const same = Array.from({ length: 10 }, (_, i) => die({ hbin: 1, testValues: { 1050: 300 + i } }));
  const section = buildTestSection(same, testDefs, undefined, undefined, (t) => { saved.text = t; });
  clickExport(section);
  assert.ok(!saved.text.split('\n')[0].includes('Limit Yield N'), saved.text.split('\n')[0]);
});
