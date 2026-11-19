// What a report can hold, and a host's choice of it: the sections in the report's own order, each with why this data has
// none of it; the charts a report can include; a chosen, ordered set of sections; and "Add to report" on a chart card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, makeCanvasContext } from './fixtures/domHarness.mjs';
import { cardMenuLabels, cardMenuAction } from './fixtures/cardMenu.mjs';
import { buildLot } from './fixtures/synthLots.mjs';

setupDom({ canvasSize: { width: 600, height: 400 }, context: () => makeCanvasContext() });

const { lotReportOf, waferReportOf } = await import('../dist/packages/stats/renderSummaryReport.js');
const { analyzeWaferMap } = await import('../dist/packages/stats/analyzeWaferMap.js');
const { REPORT_SECTIONS, REPORT_CHARTS, reportSectionsOf } = await import('../dist/packages/stats/reportContents.js');
const { CHART_CATALOGUE, catalogueCardId } = await import('../dist/packages/stats/chartCatalogue.js');
const { cardShell, setCardReportHook } = await import('../dist/packages/canvas-adapter/charts/chartShell.js');

const withSplit = (maps) => maps.map((m, i) => ({ ...m, wafer: { ...m.wafer, metadata: { ...m.wafer.metadata, split: i % 2 ? 'A' : 'B' } } }));
const ids = (doc) => [...new Set(doc.parts[0].sections.map((s) => s.id))];

test('the sections list is in the order the reports are built in, wafer and lot', () => {
  const maps = withSplit(buildLot({ name: 'contents:order', wafers: 4, baseRate: 0.05, tests: 'both', signatures: [{ region: 'edge-ring', p: 0.6, bin: 5 }] }));
  const lot = lotReportOf(maps, { charts: ['card-yield'] });
  const order = REPORT_SECTIONS.lot.map((s) => s.id);
  assert.deepEqual(ids(lot), order.filter((id) => ids(lot).includes(id)), 'a lot report keeps the listed order');
  const wafer = waferReportOf(maps[0], analyzeWaferMap(maps[0]), { charts: ['card-yield'] });
  const worder = REPORT_SECTIONS.wafer.map((s) => s.id);
  assert.deepEqual(ids(wafer), worder.filter((id) => ids(wafer).includes(id)), 'a wafer report keeps the listed order');
  // Every section a report can make is in the list.
  for (const id of [...ids(lot)]) assert.ok(order.includes(id), `${id} is listed for a lot`);
  for (const id of [...ids(wafer)]) assert.ok(worder.includes(id), `${id} is listed for a wafer`);
});

test('a report takes the sections asked for, in the order asked, and the two bin tables stay together', () => {
  const maps = buildLot({ name: 'contents:choose', wafers: 3, baseRate: 0.05, tests: 'parametric' });
  const doc = lotReportOf(maps, { sections: ['findings', 'bins', 'summary', 'bins'] });
  const got = doc.parts[0].sections.map((s) => s.id);
  assert.deepEqual([...new Set(got)], ['findings', 'bins', 'summary'].filter((id) => got.includes(id)));
  assert.equal(got.filter((id) => id === 'bins').length, 2, 'hard and soft bins, once each');
  assert.deepEqual(lotReportOf(maps, { sections: [] }).parts[0].sections, [], 'none asked for, none made');
});

test('a section this data has nothing for is marked unavailable, with the reason', () => {
  // Bins only: no test sections.
  const maps = buildLot({ name: 'contents:bins-only', wafers: 3, baseRate: 0.05, tests: 'none' });
  const sections = reportSectionsOf(lotReportOf(maps), 'lot');
  const tests = sections.find((s) => s.id === 'test-values');
  assert.equal(tests.available, false);
  assert.equal(tests.empty, 'no parametric test has values');
  assert.equal(sections.find((s) => s.id === 'bins').available, true);
  assert.equal(sections.find((s) => s.id === 'charts').available, true, 'charts are the host’s choice, always offered');
});

test('the charts a report can include are Insights’ charts, once each, in Insights’ order', () => {
  const chartIds = REPORT_CHARTS.map((c) => c.id);
  assert.equal(new Set(chartIds).size, chartIds.length);
  for (const id of ['card-yield', 'card-bin-pareto', 'card-pass-rate', 'card-capability', 'card-scatter']) assert.ok(chartIds.includes(id), id);
  const tabs = REPORT_CHARTS.map((c) => c.tab);
  assert.deepEqual([...new Set(tabs)], ['overview', 'distributions', 'correlation']);
  // Tables are not pictures: they are not offered.
  const tables = new Set(CHART_CATALOGUE.filter((e) => e.kind === 'table').map((e) => e.id));
  for (const c of REPORT_CHARTS) assert.ok(!tables.has(c.id));
});

test('the pass-rate cards, one per judgement, are one chart to a report', () => {
  assert.equal(catalogueCardId('card-pass-rate-spec'), 'card-pass-rate');
  assert.equal(catalogueCardId('card-pass-rate-functional'), 'card-pass-rate');
  assert.equal(catalogueCardId('card-yield'), 'card-yield');
});

test('a chart card in a view with the host’s report offers Add to report, then Remove from report', () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const report = new Set();
  const calls = [];
  setCardReportHook(root, { has: (id) => report.has(id), toggle: (id, title) => { calls.push([id, title]); if (!report.delete(id)) report.add(id); } });
  const shell = cardShell('Parametric pass rate · test limits', undefined, document);
  shell.setCardId('card-pass-rate-spec');
  shell.body.appendChild(document.createElement('canvas'));
  root.appendChild(shell.card);
  assert.ok(cardMenuLabels(shell.card).includes('Add to report'));
  cardMenuAction(shell.card, 'Add to report');
  assert.deepEqual(calls, [['card-pass-rate', 'Parametric pass rate · test limits']], 'by the catalogue’s id, with the heading');
  assert.ok(cardMenuLabels(shell.card).includes('Remove from report'));
  // Outside a view with a report hook (a drilldown window), no row.
  const lone = cardShell('Elsewhere', undefined, document);
  lone.setCardId('card-yield');
  lone.body.appendChild(document.createElement('canvas'));
  document.body.appendChild(lone.card);
  assert.ok(!cardMenuLabels(lone.card).some((l) => /report/.test(l)));
  setCardReportHook(root, undefined);
  assert.ok(!cardMenuLabels(shell.card).some((l) => /report/.test(l)), 'the hook taken away, the row goes');
  root.remove(); lone.card.remove();
});

test('a load in several identity groups has its charts once, in a part of their own for all the wafers', () => {
  const a = buildLot({ name: 'contents:lotA', wafers: 2, baseRate: 0.05 });
  const b = buildLot({ name: 'contents:lotB', wafers: 2, baseRate: 0.05 });
  const doc = lotReportOf([...a, ...b], { charts: ['card-yield'] });
  const withCharts = doc.parts.filter((p) => p.sections.some((s) => s.id === 'charts'));
  assert.equal(withCharts.length, 1, 'the charts appear once');
  assert.equal(withCharts[0], doc.parts.at(-1), 'after the groups');
  assert.match(withCharts[0].title, /all 4 wafers$/);
  assert.equal(lotReportOf([...a, ...b], { charts: ['card-yield'], sections: ['summary'] }).parts.length, 2, 'Charts not chosen, no such part');
});
