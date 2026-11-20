// A presentation's maps and tests: the Stacked fails count (shared with the gallery's plot mode), the map settings (bins,
// maps to a slide, order, the stacked map), the test value maps, and the tests a presentation names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLot } from './fixtures/synthLots.mjs';

const { aggregateFailCounts } = await import('../dist/packages/core/aggregates.js');
const { lotReportOf, waferReportOf } = await import('../dist/packages/stats/renderSummaryReport.js');
const { analyzeWaferMap } = await import('../dist/packages/stats/analyzeWaferMap.js');
const { layoutReportSlides } = await import('../dist/packages/stats/reportDeck.js');
const { buildDataModeEntries } = await import('../dist/packages/canvas-adapter/toolbar.js');

const die = (x, y, hbin, extra = {}) => ({ x, y, hbin, ...extra });

test('Stacked fails counts, at each position, the wafers on which the die fails, each by its own pass bins', () => {
  const wafers = [
    { passBins: [1], dies: [die(0, 0, 1), die(1, 0, 2), die(2, 0, undefined)] },
    // Bin 3 passes on this wafer only: its die at (0,0) passes, (1,0) fails.
    { passBins: [1, 3], dies: [die(0, 0, 3), die(1, 0, 4), die(2, 0, undefined)] },
    { passBins: [1], dies: [die(0, 0, 3), die(1, 0, 1, { edgeExcluded: true }), die(2, 0, undefined)] },
  ];
  const by = new Map(aggregateFailCounts(wafers).map((d) => [`${d.x},${d.y}`, d]));
  assert.equal(by.get('0,0').testValues[0], 1, 'bin 3 fails on wafer 3, passes on wafer 2');
  assert.equal(by.get('1,0').testValues[0], 2, 'an edge-excluded die is not counted');
  assert.equal(by.get('2,0').testValues, undefined, 'no verdict on any wafer: no value');
  assert.equal(by.get('1,0').hbin, undefined, 'a stack has no bin of its own');
});

test('the gallery offers Stacked fails among the stacked modes; a lot-stack single map does not', () => {
  const dies = [die(0, 0, 1), die(1, 0, 2)];
  const gallery = buildDataModeEntries(dies, undefined, { includeStacked: true, includeFails: true }).stackedEntries.map((e) => e.label);
  assert.ok(gallery.includes('Stacked fails'));
  const single = buildDataModeEntries(dies, undefined, { includeStacked: true }).stackedEntries.map((e) => e.label);
  assert.ok(!single.includes('Stacked fails'), 'a stack built elsewhere has no wafers to judge');
});

const lot = () => buildLot({ name: 'maps:lot', wafers: 6, baseRate: 0.05, tests: 'parametric', signatures: [{ region: 'edge-ring', p: 0.6, bin: 5 }] });
const blocksOf = (doc, id) => doc.parts.flatMap((p) => p.sections.filter((s) => s.id === id).flatMap((s) => s.blocks));
const titlesOf = (doc, id) => doc.parts.flatMap((p) => p.sections.filter((s) => s.id === id).map((s) => s.title));

test('the map settings: Stacked fails first, then the wafers lowest yield first, a chosen number to a slide', () => {
  const maps = lot();
  const doc = lotReportOf(maps, { maps: { stacked: true, order: 'lowest', perSlide: 6 } });
  const blocks = blocksOf(doc, 'gallery');
  const stacked = blocks.find((b) => b.kind === 'figure');
  assert.equal(stacked.figure.kind, 'value-map');
  assert.equal(stacked.figure.mode, 'stackedFails');
  assert.equal(stacked.figure.lotSize, 6);
  const grid = blocks.find((b) => b.kind === 'figures');
  assert.equal(grid.perSlide, 6);
  const yields = grid.figures.map((f) => Number(f.label.match(/([\d.]+)%$/)[1]));
  assert.deepEqual(yields, [...yields].sort((a, b) => a - b), 'lowest first');
  // Without the settings: no stacked map, the order loaded.
  const plain = blocksOf(lotReportOf(maps), 'gallery');
  assert.ok(!plain.some((b) => b.kind === 'figure'));
});

test('one map to a slide is one large map per slide, each with its label and the legend', () => {
  const doc = lotReportOf(lot(), { maps: { perSlide: 1 }, sections: ['gallery'] });
  const src = (f) => (f.kind === 'bin-map' ? 'data:map' : undefined);
  const slides = layoutReportSlides(doc, { now: 'n', libraryVersion: '9', figureSrc: src }).slides.filter((s) => s.kind === 'sections');
  assert.equal(slides.length, 6);
  for (const s of slides) {
    const map = s.pages[0].items.find((i) => i.kind === 'map');
    assert.match(map.caption, /^W\d+ · [\d.]+%$/);
    assert.ok(map.legend.length > 0);
  }
});

test('the tests a presentation names: only theirs in the test tables, a value map each, one chart each', () => {
  const maps = lot();
  const defs = maps[0].testDefs.filter((d) => d.testType !== 'F');
  const chosen = defs.slice(0, 2).map((d) => d.testNumber);
  const doc = lotReportOf(maps, { tests: chosen, charts: ['card-box', 'card-pass-rate'], valueMaps: { method: 'median' } });
  const testTable = blocksOf(doc, 'test-values').find((b) => b.kind === 'table');
  assert.equal(testTable.rows.length, 2, 'a row per named test');
  const values = blocksOf(doc, 'value-maps').filter((b) => b.kind === 'figure');
  assert.equal(values.length, 2);
  assert.deepEqual(titlesOf(doc, 'value-maps'), defs.slice(0, 2).map((d) => `Test value map — ${d.name}${d.unit && !d.name.endsWith(d.unit) ? ` (${d.unit})` : ''}`), 'a section per test, titled by it');
  assert.ok(values.every((b) => b.figure.mode === 'stackedValues' && b.figure.aggrMethod === 'median'));
  const charts = doc.parts.flatMap((p) => p.sections.flatMap((s) => s.blocks.filter((b) => b.kind === 'charts').flatMap((b) => b.charts)));
  assert.deepEqual(charts.filter((c) => c.cardId === 'card-box').map((c) => c.test), chosen, 'a one-test chart per test');
  assert.deepEqual(charts.filter((c) => c.cardId === 'card-pass-rate').map((c) => c.test), [undefined], 'an all-tests chart once');
});

test('test value maps of every wafer: a grid per test of the wafers’ own maps', () => {
  const maps = lot();
  const doc = lotReportOf(maps, { tests: [maps[0].testDefs[0].testNumber], valueMaps: { layout: 'every' } });
  const grid = blocksOf(doc, 'value-maps').find((b) => b.kind === 'figures');
  assert.equal(grid.figures.length, 6);
  assert.ok(grid.figures.every((f) => f.figure.mode === 'value'));
});

test('a wafer presentation has its own map of each test', () => {
  const map = lot()[0];
  const doc = waferReportOf(map, analyzeWaferMap(map), { tests: [map.testDefs[0].testNumber] });
  const figs = blocksOf(doc, 'value-maps').filter((b) => b.kind === 'figure');
  assert.equal(figs.length, 1);
  assert.equal(figs[0].figure.mode, 'value');
});

test('fewer maps to a slide are larger: each count laid out in the rows that give the largest maps', () => {
  const maps = buildLot({ name: 'maps:full', wafers: 25, baseRate: 0.05 });
  const sizeFor = (perSlide) => {
    const doc = lotReportOf(maps, { maps: { perSlide }, sections: ['gallery'] });
    const slides = layoutReportSlides(doc, { now: 'n', libraryVersion: '9', figureSrc: (f) => (f.kind === 'bin-map' ? 'data:map' : undefined) }).slides;
    return slides.find((s) => s.kind === 'sections').pages[0].items.find((i) => i.kind === 'grid').size;
  };
  const [twelve, six, two] = [12, 6, 2].map(sizeFor);
  assert.ok(twelve < six && six < two, `${twelve} < ${six} < ${two}`);
  assert.ok(two >= 450, 'two to a slide fill its height');
});

test('with no tests chosen, a presentation is about the tests the analysis points at, the first of them the one Insights opens on', async () => {
  const { pointedTests } = await import('../dist/packages/stats/worthItems.js');
  const maps = lot();
  const doc = lotReportOf(maps, { charts: ['card-box'] });
  const charts = doc.parts.flatMap((p) => p.sections.flatMap((s) => s.blocks.filter((b) => b.kind === 'charts').flatMap((b) => b.charts)));
  const tests = charts.filter((c) => c.cardId === 'card-box').map((c) => c.test);
  assert.ok(tests.length >= 1 && tests.length <= 3, `one to three tests: ${tests}`);
  // The value maps are of the same tests.
  assert.deepEqual(titlesOf(doc, 'value-maps').length, tests.length);
  // The fallback with no items: the lowest Ppk first, never a test the defs do not have.
  const defs = maps[0].testDefs;
  const ppk = pointedTests([], [], defs, maps.map((m) => m.dies), 2);
  assert.ok(ppk.every((n) => defs.some((d) => d.testNumber === n)));
});
