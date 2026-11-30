// Radial position, stacked and 100% bars, sorting by value, the first N categories and the pareto line
// (stats/plotData.ts): the data each draws, and the combinations refused with a reason.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { resolvePlot, fieldCatalogue } from '../dist/packages/stats/plotData.js';
import { readPlotsFile, writePlotsFile, PLOTS_FORMAT, PLOTS_VERSION } from '../dist/packages/stats/plotSpec.js';

const DEFS = [{ testNumber: 1, name: 'Vth', unit: 'V' }];
/** A wafer of 10×10 dies; bins by position: 2 for the first `b2`, 3 for the next `b3`, 4 for one more, the rest 1. */
function wafer(label, b2, b3, meta = {}) {
  const r = buildWaferMap({
    results: Array.from({ length: 100 }, (_, k) => ({ x: k % 10, y: Math.floor(k / 10), hbin: k < b2 ? 2 : k < b2 + b3 ? 3 : k === b2 + b3 ? 4 : 1, testValues: { 1: k / 100 } })),
    waferConfig: { diameter: 30, metadata: meta }, dieConfig: { width: 1.6, height: 1.6 }, passBins: [1], testDefs: DEFS,
  });
  return { label, dies: r.dies, metadata: r.metadata, passBins: [1], ringCount: r.ringCount, wafer: r.wafer };
}
const lot = () => [wafer('W1', 10, 5, { split: 'A' }), wafer('W2', 20, 2, { split: 'B' }), wafer('W3', 6, 8, { split: 'A' })];
const ctx = { testDefs: DEFS };
const bar = (fields, over = {}) => ({ id: 'b', chart: 'bar', fields, ...over });

test('radial position: 0 at the centre to 100 at the edge, the measure the rings are bands of', () => {
  const items = lot();
  assert.ok(fieldCatalogue(items, ctx).some(f => 'builtin' in f.field && f.field.builtin === 'radius'));
  const r = resolvePlot({ id: 's', chart: 'scatter', fields: { x: { builtin: 'radius' }, y: { test: 1 }, color: { builtin: 'ring' } } }, items, ctx);
  assert.deepEqual(r.issues, []);
  assert.equal(r.x.unit, '%');
  const ringCount = items[0].ringCount;
  for (const p of r.marks.points) {
    assert.ok(p.x >= 0 && p.x <= 100.0001, `${p.x}`);
    const ring = Math.min(ringCount, Math.floor((p.x / 100) * ringCount) + 1);
    assert.equal(r.groups[p.group], `Ring ${ring}`, 'the ring a die is in is the band its radial position falls in');
  }
});

test('a stacked bar of counts: one bar per wafer, its colours one on another; 100% makes them shares', () => {
  const s = resolvePlot(bar({ x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, { stack: 'stack' }), lot(), ctx);
  assert.deepEqual(s.issues, []);
  assert.equal(s.marks.stack, 'stack');
  assert.equal(s.marks.values.reduce((t, row) => t + (Number.isFinite(row[0]) ? row[0] : 0), 0), 100, 'W1’s colours add to its 100 dies');
  const p = resolvePlot(bar({ x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, { stack: 'percent' }), lot(), ctx);
  for (let c = 0; c < 3; c++) {
    const total = p.marks.values.reduce((t, row) => t + (Number.isFinite(row[c]) ? row[c] : 0), 0);
    assert.ok(Math.abs(total - 100) < 1e-9);
  }
  assert.equal(p.y.unit, '%');
  assert.match(p.y.label, /Share of each wafer's dies/);
});

test('stacking a mean is refused, with the reason', () => {
  const r = resolvePlot(bar({ x: { builtin: 'wafer' }, y: { test: 1 }, color: { builtin: 'hbin' } }, { stack: 'stack', aggregate: 'mean' }), lot(), ctx);
  assert.match(r.issues.join(), /Stacking adds the colours' values.*not a mean/);
  assert.match(resolvePlot({ id: 'x', chart: 'box', fields: { y: { test: 1 } }, stack: 'stack' }, lot(), ctx).issues.join(), /Only a bar chart stacks/);
});

test('a cumulative line is refused with the condition that is not met: a rate does not add up; a count needs Largest first', () => {
  // Yield by wafer, largest first: ordered right, but yields do not add up.
  const rate = resolvePlot(bar({ x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } }, { sort: 'value', cumulative: true }), lot(), ctx);
  assert.match(rate.issues.join(), /A cumulative line adds the bars up, which means something for a count or a sum, not a yield/);
  assert.doesNotMatch(rate.issues.join(), /Largest first/, 'the order is right, so it is not named');
  // Counts of bins in field order: they add up, but are not ordered.
  const order = resolvePlot(bar({ x: { builtin: 'hbin' }, color: { none: true } }, { cumulative: true }), lot(), ctx);
  assert.match(order.issues.join(), /A cumulative line needs Order: Largest first/);
});

test('a pareto: bins by count largest first, the first two kept, a cumulative share of the whole', () => {
  const r = resolvePlot(bar({ x: { builtin: 'hbin' }, color: { none: true } }, { sort: 'value', top: 2, cumulative: true }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  // Bin 1: 300 − (36 + 15) − 3 = 246; bin 2: 36; bin 3: 15; bin 4: 3.
  assert.deepEqual(r.marks.categories, ['Bin 1', 'Bin 2']);
  assert.deepEqual(r.marks.values[0], [246, 36]);
  assert.ok(Math.abs(r.marks.cumulative[0] - 82) < 1e-9);
  assert.ok(Math.abs(r.marks.cumulative[1] - 94) < 1e-9, 'of all 300, not only the two shown');
  assert.match(r.notes.join(), /Showing the first 2 of 4 hard bin values, largest first/);
});

test('a box sorts by median; a cumulative line needs a sorted bar of counts; nested categories do not sort', () => {
  const b = resolvePlot({ id: 'x', chart: 'box', fields: { x: { meta: 'split' }, y: { test: 1 }, color: { none: true } }, sort: 'value' }, [wafer('W1', 0, 0, { split: 'A' }), wafer('W2', 0, 0, { split: 'B' })], ctx);
  assert.deepEqual(b.issues, []);
  assert.match(resolvePlot(bar({ x: { builtin: 'hbin' } }, { cumulative: true }), lot(), ctx).issues.join(), /cumulative line needs/);
  assert.match(resolvePlot(bar({ x: [{ meta: 'split' }, { builtin: 'hbin' }] }, { sort: 'value' }), lot(), ctx).issues.join(), /need one category field/);
});

test('the layout settings read and write back; a wrong one is dropped with a reason', () => {
  const plots = [bar({ x: { builtin: 'hbin' } }, { sort: 'value', top: 3, cumulative: true }), bar({ x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, { id: 'c', stack: 'percent' })];
  const back = readPlotsFile(writePlotsFile(readPlotsFile(JSON.stringify({ format: PLOTS_FORMAT, version: PLOTS_VERSION, plots })).plots));
  assert.deepEqual(back.plots, plots);
  const bad = readPlotsFile(JSON.stringify({ format: PLOTS_FORMAT, version: PLOTS_VERSION, plots: [bar({ x: { builtin: 'hbin' } }, { stack: 'sideways', top: 0, sort: 'name', cumulative: 'yes' })] }));
  for (const k of ['stack', 'top', 'sort', 'cumulative']) assert.equal(k in bad.plots[0], false, k);
  assert.equal(bad.warnings.length, 4);
});

test('Pass / fail: each die by its own wafer\'s pass bins, so the share of Pass is the yield; counts add up, so a pareto is allowed', () => {
  const items = lot();
  // W2 passes bins 1 and 2: its bin-2 dies are Pass there, not Fail.
  items[1] = { ...items[1], passBins: [1, 2] };
  assert.ok(fieldCatalogue(items, ctx).some(f => 'builtin' in f.field && f.field.builtin === 'passFail' && f.label === 'Pass / fail' && f.categorical));
  const r = resolvePlot(bar({ x: { builtin: 'wafer' }, color: { builtin: 'passFail' } }), items, ctx);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.groups, ['Pass', 'Fail'], 'Pass first');
  // W1: 10 + 5 + 1 fail; W2: bins 3 and 4 fail (2 + 1); W3: 6 + 8 + 1 fail.
  assert.deepEqual(r.marks.values[0], [84, 97, 85]);
  assert.deepEqual(r.marks.values[1], [16, 3, 15]);
  // A pareto of the Pass / fail counts is allowed: they add up.
  const p = resolvePlot(bar({ x: { builtin: 'passFail' }, color: { none: true } }, { sort: 'value', cumulative: true }), items, ctx);
  assert.deepEqual(p.issues, []);
  assert.deepEqual(p.marks.categories, ['Pass', 'Fail']);
  assert.deepEqual(p.marks.values[0], [266, 34]);
  // The failing dies by split, filtered to Fail, largest first with a cumulative line: a pareto of fails.
  const fails = resolvePlot(bar({ x: { meta: 'split' }, color: { none: true } }, { level: 'die', sort: 'value', cumulative: true, where: { conditions: [{ field: { builtin: 'passFail' }, values: ['Fail'] }] } }), items, ctx);
  assert.deepEqual(fails.issues, []);
  assert.deepEqual(fails.marks.categories, ['A', 'B'], 'split A (W1, W3) has more fails than B');
  assert.deepEqual(fails.marks.values[0], [31, 3]);
});

test('Passing dies and Failing dies: each wafer\'s counts by its own pass bins, added up across wafers, so they stack and take a pareto', () => {
  const items = lot();
  items[1] = { ...items[1], passBins: [1, 2] };
  const cat = fieldCatalogue(items, ctx);
  for (const [b, label] of [['passDies', 'Passing dies'], ['failDies', 'Failing dies']]) {
    assert.ok(cat.some(f => 'builtin' in f.field && f.field.builtin === b && f.label === label && !f.categorical), label);
  }
  // Combine values by left on Automatic: the wafers of a split are added up, not averaged.
  const pass = resolvePlot(bar({ x: { meta: 'split' }, y: { builtin: 'passDies' }, color: { none: true } }), items, ctx);
  assert.deepEqual(pass.issues, []);
  assert.deepEqual(pass.marks.categories, ['A', 'B']);
  assert.deepEqual(pass.marks.values[0], [84 + 85, 97]);
  // Failing dies by split, largest first, with a cumulative line: a pareto, no filter or level to set.
  const fail = resolvePlot(bar({ x: { meta: 'split' }, y: { builtin: 'failDies' }, color: { none: true } }, { sort: 'value', cumulative: true }), items, ctx);
  assert.deepEqual(fail.issues, []);
  assert.deepEqual(fail.marks.values[0], [16 + 15, 3]);
  assert.ok(Math.abs(fail.marks.cumulative[1] - 100) < 1e-9);
  // Passing over passing plus failing is the yield.
  const y = resolvePlot(bar({ x: { meta: 'split' }, y: { builtin: 'yield' }, color: { none: true } }), items, ctx);
  assert.ok(Math.abs(y.marks.values[0][0] - 100 * 169 / 200) < 1e-9);
});

test('a click on a bar of Passing dies opens on the passing dies of its wafers, named for the bar clicked', async () => {
  const { sourceFromPoints } = await import('../dist/packages/canvas-adapter/plotItems.js');
  const items = lot();
  // The bar of split A (wafers W1 and W3) as the chart hands it over: its units, each with the dies its value is made from.
  const barPoints = (y) => { const r = resolvePlot(bar({ x: { meta: 'split' }, y: { builtin: y }, color: { none: true } }), items, ctx); return r.marks.cellUnits[0][0].map(u => ({ x: 0, y: 0, group: 0, ...r.marks.unit(u) })); };
  const passing = sourceFromPoints(barPoints('passDies'), items, DEFS, { what: 'Split A', counts: 'pass' });
  assert.equal(passing.items.reduce((n, it) => n + it.dies.length, 0), 84 + 85, 'the passing dies the bar counts, not every die of its wafers');
  assert.equal(passing.population, 'that pass in Split A, across 2 wafers');
  const failing = sourceFromPoints(barPoints('failDies'), items, DEFS, { what: 'Split A', counts: 'fail' });
  assert.equal(failing.items.reduce((n, it) => n + it.dies.length, 0), 16 + 15);
  assert.equal(failing.population, 'that fail in Split A, across 2 wafers');
  // Named for the bar; a drag, with nothing to name, is "selected in the chart".
  const points = [{ item: 0 }, { item: 2 }];
  assert.equal(sourceFromPoints(points, items, DEFS, { what: 'Split A' }).population, 'in Split A, across 2 wafers');
  assert.equal(sourceFromPoints(points, items, DEFS).population, 'selected in the chart, across 2 wafers');
});

test('stacked with one colour: each bar is its own value, under its own label, with the reason', () => {
  for (const stack of ['percent', 'stack']) {
    const r = resolvePlot(bar({ x: { meta: 'split' }, y: { builtin: 'passDies' }, color: { none: true } }, { stack }), lot(), ctx);
    assert.deepEqual(r.issues, []);
    assert.deepEqual(r.marks.values[0], resolvePlot(bar({ x: { meta: 'split' }, y: { builtin: 'passDies' }, color: { none: true } }), lot(), ctx).marks.values[0]);
    assert.equal(r.y.label, 'Passing dies');
    assert.equal(r.y.unit, undefined);
    assert.equal(r.marks.stack, undefined);
    assert.match(r.notes.join(), /needs a colour: with one colour each bar shows its own value/);
  }
});

test('Passing dies split by a die field, on X or as the colour, is the passing dies of each part, on a bar or a line', () => {
  const passDies = { builtin: 'passDies' };
  const byRing = resolvePlot(bar({ x: { builtin: 'ring' }, y: passDies, color: { none: true } }), lot(), ctx);
  const total = values => values.flat().filter(Number.isFinite).reduce((a, b) => a + b, 0);
  // The lot's passing dies: 100 a wafer, less 16, 23 and 15 in fail bins.
  assert.equal(total(byRing.marks.values), 84 + 77 + 85);
  const byColour = resolvePlot(bar({ x: { builtin: 'wafer' }, y: passDies, color: { builtin: 'hbin' } }, { stack: 'stack' }), lot(), ctx);
  assert.deepEqual(byColour.issues, []);
  // The fail dies are not counted, which is not a missing value to report.
  assert.deepEqual(byColour.omitted, []);
  assert.deepEqual(byRing.omitted, []);
  assert.equal(total(byColour.marks.values), 84 + 77 + 85);
  const line = resolvePlot({ id: 'l', chart: 'line', fields: { x: { builtin: 'x' }, y: passDies, color: { none: true } } }, lot(), ctx);
  assert.deepEqual(line.issues, []);
  assert.equal(total(line.marks.values), 84 + 77 + 85);
  assert.equal(line.y.label, 'Passing dies');
  assert.deepEqual(line.omitted, []);
  assert.match(resolvePlot(bar({ x: { builtin: 'ring' }, y: passDies, color: { none: true } }, { aggregate: 'mean' }), lot(), ctx).issues.join(), /adds up: set Combine values by/);
  assert.match(resolvePlot({ id: 'x', chart: 'box', fields: { x: { builtin: 'ring' }, y: passDies, color: { none: true } } }, lot(), ctx).issues.join(), /draw it as a bar, a line or a heatmap/);
});
