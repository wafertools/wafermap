// Resolving a saved plot over a population of wafers (stats/plotData.ts): the data each mark draws, the level
// rules, pooled yield, and the reasons a plot cannot be drawn.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { resolvePlot, plotFootnote, plotTitle, combine, combinationIssue, fieldCatalogue, fieldsForRole, defaultPlot, fieldKey, titleDrift, describeTitleDrift, examplePlots, exampleGroups, EXAMPLE_GROUPS, defaultSweep } from '../dist/packages/stats/plotData.js';
import { sweepRuns } from '../dist/packages/stats/sweep.js';
import { yieldCounts } from '../dist/packages/stats/yield.js';

const DEFS = [
  { testNumber: 1050, name: 'Vth', unit: 'V' },
  { testNumber: 1060, name: 'Idsat', unit: 'A' },
];

/** A wafer of `n` dies, the first `pass` in bin 1 and the rest in bin 2. Vth is `vth0 + k/100`; Idsat is absent for the first `noIdsat` dies. */
function wafer(label, { n = 10, pass = 9, vth0 = 0.4, idsat = 1, noIdsat = 0, meta = {} } = {}) {
  const r = buildWaferMap({
    results: Array.from({ length: n }, (_, k) => ({
      x: k % 6, y: Math.floor(k / 6), hbin: k < pass ? 1 : 2,
      testValues: k < noIdsat ? { 1050: vth0 + k / 100 } : { 1050: vth0 + k / 100, 1060: idsat * (k + 1) },
    })),
    waferConfig: { diameter: 80, metadata: meta },
    dieConfig: { width: 1, height: 1 },
    passBins: [1], testDefs: DEFS,
  });
  return { label, dies: r.dies, metadata: r.metadata, passBins: [1], ringCount: r.ringCount, wafer: r.wafer };
}

const lot = () => [
  wafer('W1', { n: 10, pass: 9, vth0: 0.40, meta: { split: 'TT', temperature: 25 } }),
  wafer('W2', { n: 20, pass: 10, vth0: 0.45, noIdsat: 4, meta: { split: 'FF', temperature: 25 } }),
  wafer('W3', { n: 10, pass: 5, vth0: 0.50, meta: { split: 'TT', temperature: 85 } }),
];
const ctx = { testDefs: DEFS, passBins: [1] };
const spec = (chart, fields, over = {}) => ({ id: 'p', chart, fields, ...over });
const T = (n, name) => ({ test: n, name });

test('combine: each way of reducing a set, ignoring missing values', () => {
  const v = [1, 2, 3, 10, NaN];
  assert.equal(combine(v, 'mean'), 4);
  assert.equal(combine(v, 'median'), 2.5);
  assert.equal(combine(v, 'min'), 1);
  assert.equal(combine(v, 'max'), 10);
  assert.equal(combine(v, 'sum'), 16);
  assert.equal(combine(v, 'count'), 4);
  assert.ok(Number.isNaN(combine([], 'mean')));
  assert.equal(combine([], 'count'), 0);
});

test('scatter at die level: one point per die with both values, the missing ones counted', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050, 'Vth'), y: T(1060, 'Idsat'), color: { none: true } }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  assert.equal(r.level, 'die');
  assert.equal(r.marks.type, 'scatter');
  assert.equal(r.marks.points.length, 40 - 4);
  assert.equal(r.plotted, 36);
  assert.deepEqual(r.omitted, [{ field: 'Idsat', count: 4 }]);
  assert.deepEqual(r.population, { wafers: 3, dies: 40 });
  assert.deepEqual(r.groups, ['']);
  const p = r.marks.points[0];
  assert.ok(p.die && p.item === 0);
  assert.equal(r.x.label, 'Vth');
  assert.equal(r.x.unit, 'V');
  assert.equal(r.y.label, 'Idsat');
  assert.equal(r.y.unit, 'A');
  assert.equal(r.autoTitle, 'Idsat vs Vth');
});

test('a die carries the wafer it is on (item) so a click can open it', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { none: true } }), lot(), ctx);
  const items = new Set(r.marks.points.map(p => p.item));
  assert.deepEqual([...items].sort(), [0, 1, 2]);
});

test('colour follows the wafer when there is more than one and no tab grouping', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060) }), lot(), ctx);
  assert.deepEqual(r.groups, ['W1', 'W2', 'W3']);
  assert.equal(r.colorLabel, 'Wafer');
  assert.equal(r.autoTitle, 'Idsat vs Vth · by wafer');
  const one = resolvePlot(spec('scatter', { x: T(1050), y: T(1060) }), [lot()[0]], ctx);
  assert.deepEqual(one.groups, ['']);
});

test("colour follows the tab's Group by when there is one, and a chart's own field beats it", () => {
  const follow = resolvePlot(spec('scatter', { x: T(1050), y: T(1060) }), lot(), { ...ctx, groupBy: 'split' });
  assert.deepEqual(follow.groups, ['FF', 'TT']);
  const own = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { meta: 'temperature' } }), lot(), { ...ctx, groupBy: 'split' });
  assert.deepEqual(own.groups, ['25', '85']);
  const none = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { none: true } }), lot(), { ...ctx, groupBy: 'split' });
  assert.deepEqual(none.groups, ['']);
  const explicit = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { follow: 'groupBy' } }), lot(), { ...ctx, groupBy: 'split' });
  assert.deepEqual(explicit.groups, ['FF', 'TT']);
});

test('a followed Group by that no wafer has is quietly absent, a named one is an issue', () => {
  const quiet = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { none: true } }), lot(), { ...ctx, groupBy: 'nope' });
  assert.deepEqual(quiet.issues, []);
  const named = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { meta: 'nope' } }), lot(), ctx);
  assert.match(named.issues[0], /No wafer has a "Nope" value/);
});

test('level wafer: die-level values are aggregated per wafer, and the chart says so', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { none: true } }, { level: 'wafer', aggregate: 'median' }), lot(), ctx);
  assert.equal(r.level, 'wafer');
  assert.equal(r.marks.points.length, 3);
  assert.equal(r.population.wafers, 3);
  // W1: Vth 0.40..0.49 -> median 0.445
  assert.ok(Math.abs(r.marks.points[0].x - 0.445) < 1e-9);
  assert.match(r.aggregation, /median of Vth per wafer/);
  assert.match(plotFootnote(r), /3 wafers · 40 dies · median of Vth per wafer/);
  assert.equal(r.marks.points[0].die, undefined);
});

test('histogram: values by colour group, from Y or from X', () => {
  const a = resolvePlot(spec('histogram', { y: T(1050) }), lot(), { ...ctx, groupBy: 'split' });
  assert.equal(a.marks.type, 'histogram');
  assert.deepEqual(a.marks.values.map(v => v.length), [20, 20]);
  assert.equal(a.autoTitle, 'Vth · by split');
  const b = resolvePlot(spec('histogram', { x: T(1050), color: { none: true } }), lot(), ctx);
  assert.equal(b.marks.values[0].length, 40);
  assert.equal(b.x.label, 'Vth');
  assert.equal(b.x.unit, 'V');
});

test('bar: yield by temperature is passing dies over tested dies, not an average of wafer yields', () => {
  const r = resolvePlot(spec('bar', { x: { meta: 'temperature' }, y: { builtin: 'yield' }, color: { none: true } }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  assert.equal(r.level, 'wafer');
  assert.deepEqual(r.marks.categories, ['25', '85']);
  // 25 C: W1 9/10 and W2 10/20 -> 19/30
  assert.ok(Math.abs(r.marks.values[0][0] - (19 / 30) * 100) < 1e-9);
  assert.ok(Math.abs(r.marks.values[0][1] - 50) < 1e-9);
  assert.equal(r.y.label, 'Yield');
  assert.equal(r.y.unit, '%');
  assert.match(r.aggregation, /passing dies ÷ tested dies/);
  const mean = resolvePlot(spec('bar', { x: { meta: 'temperature' }, y: { builtin: 'yield' }, color: { none: true } }, { aggregate: 'mean' }), lot(), ctx);
  assert.ok(Math.abs(mean.marks.values[0][0] - 70) < 1e-9);
  assert.equal(mean.y.label, 'Average of wafer yields');
});

test('bar: a test aggregate by split, coloured by temperature, is a clustered bar', () => {
  const r = resolvePlot(spec('bar', { x: { meta: 'split' }, y: T(1050), color: { meta: 'temperature' } }, { aggregate: 'max' }), lot(), ctx);
  assert.deepEqual(r.marks.categories, ['FF', 'TT']);
  assert.deepEqual(r.groups, ['25', '85']);
  // temperature 25, FF = W2: Vth up to 0.45 + 19/100; 85, FF has none
  assert.ok(Math.abs(r.marks.values[0][0] - 0.64) < 1e-9);
  assert.ok(Number.isNaN(r.marks.values[1][0]));
  assert.equal(r.level, 'die');
  assert.equal(r.y.label, 'Max Vth');
  assert.equal(r.y.unit, 'V');
});

test('bar with no Y counts what it stands for', () => {
  const r = resolvePlot(spec('bar', { x: { meta: 'split' }, color: { none: true } }), lot(), ctx);
  assert.equal(r.level, 'wafer');
  assert.deepEqual(r.marks.values, [[1, 2]]);
  assert.equal(r.y.label, 'Count of wafers');
  assert.equal(r.autoTitle, 'Dies by split');
});

test('bar and box default to wafer on X', () => {
  const r = resolvePlot(spec('box', { y: T(1050), color: { none: true } }), lot(), ctx);
  assert.deepEqual(r.marks.categories, ['W1', 'W2', 'W3']);
  assert.deepEqual(r.marks.cells[0].map(c => c.length), [10, 20, 10]);
  assert.equal(r.autoTitle, 'Vth by wafer');
  assert.equal(r.x.label, 'Wafer');
});

test('box: a numeric lot field is one category per value, in numeric order', () => {
  const items = [wafer('a', { meta: { slot: 10 } }), wafer('b', { meta: { slot: 9 } }), wafer('c', { meta: { slot: 10 } })];
  const r = resolvePlot(spec('box', { x: { meta: 'slot' }, y: T(1050), color: { none: true } }), items, ctx);
  assert.deepEqual(r.marks.categories, ['9', '10']);
  assert.deepEqual(r.marks.cells[0].map(c => c.length), [10, 20]);
});

test('box needs a measured field, and yield as a combination needs the yield field', () => {
  assert.match(resolvePlot(spec('box', { x: { meta: 'split' } }), lot(), ctx).issues[0], /Choose a field for Y/);
  assert.match(resolvePlot(spec('bar', { x: { meta: 'split' }, y: T(1050) }, { aggregate: 'yield' }), lot(), ctx).issues[0], /Yield as a combination needs Yield/);
  assert.match(resolvePlot(spec('box', { x: { meta: 'split' }, y: T(1050) }, { aggregate: 'count' }), lot(), ctx).issues[0], /measured field/);
});

test('line: a mean per distinct X, by colour group, in X order', () => {
  const r = resolvePlot(spec('line', { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { none: true } }, { aggregate: 'mean' }), lot(), ctx);
  assert.deepEqual(r.marks.xs, [1, 2, 3]);
  assert.deepEqual(r.marks.values, [[90, 50, 50]]);
  assert.equal(r.level, 'wafer');
  assert.equal(r.autoTitle, 'Yield over wafer order');
  const byTemp = resolvePlot(spec('line', { x: { meta: 'temperature' }, y: T(1050), color: { meta: 'split' } }, { aggregate: 'min' }), lot(), ctx);
  assert.deepEqual(byTemp.marks.xs, [25, 85]);
  assert.deepEqual(byTemp.groups, ['FF', 'TT']);
  assert.ok(Number.isNaN(byTemp.marks.values[0][1]));
});

test('a wafer-level field cannot be split by a die-level one, except a yield in a bar or line', () => {
  const r = resolvePlot(spec('box', { x: { builtin: 'hbin' }, y: { builtin: 'yield' } }), lot(), ctx);
  assert.match(r.issues[0], /Yield is one figure per wafer, and Hard bin belongs to dies, so a box of it cannot be split by Hard bin/);
  assert.match(r.issues[0], /A bar chart of yield can/);
  const wc = resolvePlot(spec('scatter', { x: { builtin: 'waferOrder' }, y: { builtin: 'waferOrder' }, color: { builtin: 'site' } }), lot(), ctx);
  assert.match(wc.issues[0], /per die/);
  assert.match(wc.issues[0], /bar chart of yield/);
});

test('yield is taken per ring, quadrant, bin or die position in a bar, passing dies over tested dies', () => {
  const items = lot();
  const overall = items.reduce((a, it) => { const c = yieldCounts(it.dies, [1]); return { pass: a.pass + c.pass, total: a.total + c.total }; }, { pass: 0, total: 0 });
  for (const x of [{ builtin: 'quadrant' }, { builtin: 'hbin' }, { builtin: 'x' }, { builtin: 'y' }]) {
    const r = resolvePlot(spec('bar', { x, y: { builtin: 'yield' }, color: { none: true } }), items, ctx);
    assert.deepEqual(r.issues, [], JSON.stringify(x));
    assert.equal(r.level, 'die');
    // Every judged die is in exactly one bar, so the bars' passes and counts add up to the lot's.
    const cells = r.marks.cells[0];
    const total = cells.reduce((a, c) => a + c.length, 0);
    const pass = cells.reduce((a, c) => a + c.filter(v => v === 100).length, 0);
    assert.deepEqual({ pass, total }, overall, JSON.stringify(x));
    r.marks.values[0].forEach((v, i) => { const want = cells[i].length ? (cells[i].filter(q => q === 100).length / cells[i].length) * 100 : NaN; assert.ok(Number.isNaN(want) ? Number.isNaN(v) : Math.abs(v - want) < 1e-9, `${v} vs ${want}`); });
    assert.match(r.aggregation, /passing dies ÷ tested dies, per/);
  }
});

test('yield per ring split by wafer, and a line of yield over wafer order split by ring, resolve', () => {
  const bar = resolvePlot(spec('bar', { x: { builtin: 'quadrant' }, y: { builtin: 'yield' }, color: { builtin: 'wafer' } }), lot(), ctx);
  assert.deepEqual(bar.issues, []);
  assert.equal(bar.groups.length, lot().length);
  const line = resolvePlot(spec('line', { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { builtin: 'quadrant' } }), lot(), ctx);
  assert.deepEqual(line.issues, []);
  assert.equal(line.y.label, 'Yield');
});

test('a bar of die counts per wafer can be coloured by a die-level field', () => {
  const r = resolvePlot(spec('bar', { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  assert.equal(r.level, 'die');
});

test('die X and die Y can be the categories of a bar or box', () => {
  const r = resolvePlot(spec('bar', { x: { builtin: 'x' }, color: { none: true } }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  assert.ok(r.marks.categories.every((c, i, a) => i === 0 || Number(c) > Number(a[i - 1])), 'in numeric order');
  const c = resolvePlot(spec('bar', { x: { test: 1050 }, color: { none: true } }), lot(), ctx);
  assert.match(c.issues[0], /is continuous, so a bar cannot have one bar per value/);
});

test('a category in a role that needs a number is a reason, never an exception', () => {
  const kinds = ['scatter', 'line', 'histogram', 'box', 'bar'];
  const fields = [{ builtin: 'ring' }, { builtin: 'wafer' }, { builtin: 'hbin' }, { meta: 'split' }, { builtin: 'yield' }, { builtin: 'x' }, { test: 1050 }, undefined];
  for (const chart of kinds) for (const x of fields) for (const y of fields) for (const color of [undefined, { builtin: 'ring' }, { builtin: 'wafer' }]) {
    const f = {}; if (x) f.x = x; if (y) f.y = y; if (color) f.color = color;
    assert.doesNotThrow(() => resolvePlot(spec(chart, f), lot(), ctx), `${chart} ${JSON.stringify(f)}`);
  }
  const r = resolvePlot(spec('scatter', { x: { test: 1050 }, y: { builtin: 'ring' } }), lot(), ctx);
  assert.match(r.issues[0], /Ring is a category, not a number, so it cannot be the Y of a scatter/);
  assert.match(r.issues[0], /Use it as the X of a bar or box chart/);
});

test('a die-level category as X: hard bin, ring and quadrant', () => {
  const r = resolvePlot(spec('bar', { x: { builtin: 'hbin' }, color: { none: true } }), lot(), ctx);
  assert.deepEqual(r.marks.categories, ['Bin 1', 'Bin 2']);
  assert.deepEqual(r.marks.values, [[24, 16]]);
  const q = resolvePlot(spec('bar', { x: { builtin: 'quadrant' }, color: { none: true } }), lot(), ctx);
  assert.ok(q.marks.categories.every(c => ['NE', 'NW', 'SW', 'SE'].includes(c)));
  assert.equal(q.marks.values[0].reduce((a, b) => a + b, 0), 40 - (q.omitted[0]?.count ?? 0));
  const ring = resolvePlot(spec('bar', { x: { builtin: 'ring' }, color: { none: true } }), lot(), ctx);
  assert.ok(ring.marks.categories.every(c => /^Ring \d$/.test(c)));
});

test('a continuous die-level field is not a category on a bar or box', () => {
  const r = resolvePlot(spec('bar', { x: T(1050), y: T(1060) }), lot(), ctx);
  assert.match(r.issues[0], /Vth is continuous/);
});

test('a test the dies do not have is an issue naming it', () => {
  const r = resolvePlot(spec('scatter', { x: T(3001, 'Leak'), y: T(1060) }), lot(), ctx);
  assert.equal(r.marks, undefined);
  assert.match(r.issues[0], /Needs test 3001 \(Leak\), which is not in these dies/);
});

test('a test number that names another test here is refused, not drawn', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050, 'Leakage'), y: T(1060) }), lot(), ctx);
  assert.equal(r.marks, undefined);
  assert.match(r.issues[0], /Test 1050 was "Leakage" when this chart was saved; in these dies it is "Vth"/);
  const same = resolvePlot(spec('scatter', { x: T(1050, ' vth '), y: T(1060), color: { none: true } }), lot(), ctx);
  assert.deepEqual(same.issues, []);
});

test('a test present in the dies but not in the list is drawn under its number', () => {
  const r = resolvePlot(spec('histogram', { y: { test: 1050 }, color: { none: true } }), lot(), {});
  assert.deepEqual(r.issues, []);
  assert.equal(r.x.label, 'Test 1050');
});


test('a chart from a newer version, or with a role missing, says so', () => {
  assert.match(resolvePlot({ id: 'p', chart: 'ripple', fields: {} }, lot(), ctx).issues[0], /newer version/);
  assert.match(resolvePlot({ id: 'p', chart: 'sweep', sweep: { series: [] } }, lot(), ctx).issues[0], /drawn by the sweep panel/, 'a sweep is not a field chart');
  assert.match(resolvePlot(spec('scatter', { x: T(1050) }), lot(), ctx).issues[0], /Choose a field for Y/);
  assert.match(resolvePlot(spec('scatter', { y: T(1050) }), lot(), ctx).issues[0], /Choose a field for X/);
  assert.match(resolvePlot(spec('histogram', {}), lot(), ctx).issues[0], /Choose a field/);
});

test('a log axis falls back to linear when a value is not above zero, and says so', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: { builtin: 'x' }, color: { none: true }, }, { axes: { y: { scale: 'log' }, x: { scale: 'log' } } }), lot(), ctx);
  assert.equal(r.x.scale, 'log');
  assert.equal(r.y.scale, 'linear');
  assert.match(r.notes[0], /Y axis stays linear/);
});

test('axis settings and the title the user typed override the automatic ones', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { none: true } },
    { title: 'My chart', axes: { x: { label: 'Threshold', min: 0.3, max: 0.9, reverse: true } } }), lot(), ctx);
  assert.equal(plotTitle(r), 'My chart');
  assert.equal(r.autoTitle, 'Idsat vs Vth');
  assert.equal(r.x.label, 'Threshold');
  assert.equal(r.x.min, 0.3);
  assert.equal(r.x.reverse, true);
  assert.equal(plotTitle({ ...r, spec: { ...r.spec, title: undefined } }), 'Idsat vs Vth');
});

test('the footnote states population, aggregation and what was left out', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { none: true } }), lot(), ctx);
  assert.equal(plotFootnote(r), '3 wafers · 40 dies · r = 0.808 · n = 36 · 4 dies without Idsat not plotted');
  const one = resolvePlot(spec('histogram', { y: T(1050), color: { none: true } }), [lot()[0]], ctx);
  assert.equal(plotFootnote(one), '1 wafer · 10 dies');
});

test('an empty population resolves without throwing', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060) }), [], ctx);
  assert.deepEqual(r.population, { wafers: 0, dies: 0 });
  assert.equal(r.plotted, 0);
});

test('ring and quadrant need the wafer; without it the dies are counted as left out', () => {
  const items = lot().map(it => ({ ...it, wafer: undefined }));
  const r = resolvePlot(spec('bar', { x: { builtin: 'quadrant' }, color: { none: true } }), items, ctx);
  assert.equal(r.plotted, 0);
  assert.deepEqual(r.omitted, [{ field: 'Quadrant', count: 40 }]);
});

// ── what can be chosen ──

test('the catalogue is the lot\'s: its tests, the die fields it has data for, and its wafer and lot fields', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const keys = cat.map(f => fieldKey(f.field));
  assert.deepEqual(keys.filter(k => k.startsWith('test:')), ['test:1050', 'test:1060']);
  for (const k of ['builtin:x', 'builtin:y', 'builtin:ring', 'builtin:quadrant', 'builtin:hbin', 'builtin:wafer', 'builtin:waferOrder', 'builtin:yield', 'builtin:dieCount', 'meta:split', 'meta:temperature']) {
    assert.ok(keys.includes(k), k);
  }
  assert.ok(!keys.includes('builtin:sbin'), 'no soft bins in this lot');
  assert.ok(!keys.includes('builtin:site'), 'no site numbers in this lot');
  const test1050 = cat.find(f => fieldKey(f.field) === 'test:1050');
  assert.equal(test1050.label, 'Vth · 1050', 'the number is in the text, so a filter finds either');
  assert.equal(test1050.group, 'Tests');
  assert.equal(cat.find(f => fieldKey(f.field) === 'meta:temperature').kind, 'numeric');
  assert.equal(cat.find(f => fieldKey(f.field) === 'meta:split').kind, 'categorical');
});

test('one wafer has no wafer order', () => {
  const keys = fieldCatalogue([lot()[0]], ctx).map(f => fieldKey(f.field));
  assert.ok(!keys.includes('builtin:waferOrder'));
});

test('a functional test is not offered as a value', () => {
  const defs = [...DEFS, { testNumber: 2000, name: 'Cont', testType: 'F' }];
  const keys = fieldCatalogue(lot(), { testDefs: defs }).map(f => fieldKey(f.field));
  assert.ok(!keys.includes('test:2000'));
});

test('each role is offered only what it can use', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const labels = (mark, role) => fieldsForRole(cat, mark, role).map(f => f.label);
  assert.ok(labels('scatter', 'x').includes('Vth · 1050') && labels('scatter', 'x').includes('Yield'));
  assert.ok(!labels('scatter', 'x').includes('Wafer') && !labels('scatter', 'x').includes('Split'));
  assert.ok(labels('histogram', 'y').includes('Idsat · 1060'));
  assert.ok(labels('scatter', 'color').includes('Wafer') && labels('scatter', 'color').includes('Split'));
  assert.ok(labels('scatter', 'color').includes('Vth · 1050'), 'a scatter can be coloured by a measured value');
  assert.ok(!labels('bar', 'color').includes('Vth · 1050'), 'a bar can not');
  assert.ok(labels('bar', 'x').includes('Temperature'), labels('bar', 'x').join(','));
  assert.ok(!labels('bar', 'x').includes('Vth · 1050'), 'a bar groups by a category, not a measurement');
});

test('a first chart is never empty: two tests, one test, or neither', () => {
  const cat = fieldCatalogue(lot(), ctx);
  assert.deepEqual(defaultPlot(cat, 'a'), { id: 'a', chart: 'scatter', fields: { x: { test: 1050, name: 'Vth' }, y: { test: 1060, name: 'Idsat' } } });
  const one = fieldCatalogue(lot(), { testDefs: [DEFS[0]] }).filter(f => f.group !== 'Tests' || f.field.test === 1050);
  assert.equal(defaultPlot(one, 'b').chart, 'histogram');
  const none = defaultPlot(cat.filter(f => f.group !== 'Tests'), 'c');
  assert.deepEqual(none.fields, { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' } });
});

test('a first scatter over many wafers is coloured by bin, unless a Group by gives the colours', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const colour = over => defaultPlot(cat, 'a', over).fields.color;
  assert.equal(colour({ wafers: 10 }), undefined);
  assert.deepEqual(colour({ wafers: 11 }), { builtin: 'hbin' });
  assert.equal(colour({ wafers: 25, groupBy: 'split' }), undefined);
  const noBins = cat.filter(f => !['hbin', 'sbin'].includes(f.field.builtin));
  assert.deepEqual(defaultPlot(noBins, 'a', { wafers: 25 }).fields.color, { none: true });
});

// ── a continuous colour ──

test('a scatter can be coloured on a gradient by a measured value, and says what the colours span', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: T(1050) }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.groups, ['']);
  assert.equal(r.colorScale.label, 'Vth');
  assert.equal(r.colorScale.unit, 'V');
  const vs = r.marks.points.map(p => p.value);
  assert.equal(r.colorScale.lo, Math.min(...vs));
  assert.equal(r.colorScale.hi, Math.max(...vs));
  assert.equal(r.autoTitle, 'Idsat vs Vth', 'colouring by the X field adds nothing to say');
  const other = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { builtin: 'yield' } }), lot(), ctx);
  assert.equal(other.autoTitle, 'Idsat vs Vth · by yield');
});

test('a die without the colour value is left out and counted, not drawn grey', () => {
  const r = resolvePlot(spec('scatter', { x: T(1050), y: { builtin: 'x' }, color: T(1060) }), lot(), ctx);
  assert.equal(r.plotted, 36);
  assert.deepEqual(r.omitted, [{ field: 'Idsat', count: 4 }]);
});

test('a continuous colour on a wafer-level scatter is the per-wafer aggregate of the value', () => {
  const r = resolvePlot(spec('scatter', { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: T(1050) }, { aggregate: 'max' }), lot(), ctx);
  assert.deepEqual(r.issues, []);
  assert.equal(r.level, 'wafer');
  assert.equal(r.marks.points.length, 3);
  assert.ok(Math.abs(r.marks.points[0].value - 0.49) < 1e-9, 'W1 Vth max is 0.40 + 9/100');
});

test('a continuous colour is for a scatter only; a lot field with numbers still colours as categories', () => {
  assert.match(resolvePlot(spec('histogram', { y: T(1050), color: T(1060) }), lot(), ctx).issues[0], /can colour a scatter but not a histogram/);
  assert.match(resolvePlot(spec('bar', { x: { meta: 'split' }, color: { builtin: 'yield' } }), lot(), ctx).issues[0], /can colour a scatter but not a bar/);
  const t = resolvePlot(spec('scatter', { x: T(1050), y: T(1060), color: { meta: 'temperature' } }), lot(), ctx);
  assert.deepEqual(t.groups, ['25', '85']);
  assert.equal(t.colorScale, undefined);
});

test('the colour list for a scatter includes measured values; for other types it does not', () => {
  const cat = fieldCatalogue(lot(), ctx);
  assert.ok(fieldsForRole(cat, 'scatter', 'color').some(f => f.label === 'Vth · 1050'));
  assert.ok(!fieldsForRole(cat, 'bar', 'color').some(f => f.label === 'Vth · 1050'));
  assert.ok(!fieldsForRole(cat, 'histogram', 'color').some(f => f.label === 'Vth · 1050'));
});

// ── a typed title that no longer matches ──

test('an automatic title is never checked', () => {
  const cat = fieldCatalogue(lot(), ctx);
  assert.deepEqual(titleDrift(spec('scatter', { x: T(1050), y: T(1060) }), cat), { names: [], omits: [] });
});

test('a title naming a test the chart does not use is reported', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const d = titleDrift(spec('scatter', { x: T(1050), y: T(1050) }, { title: 'Vth vs Idsat' }), cat);
  assert.deepEqual(d.names, ['Idsat']);
  assert.match(describeTitleDrift(d), /The title names Idsat, which this chart does not show\./);
});

test('a title that names one of the two fields but not the other is half a description', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const d = titleDrift(spec('scatter', { x: T(1050), y: T(1060) }, { title: 'Vth over the lot' }), cat);
  assert.deepEqual(d, { names: [], omits: ['Idsat'] });
  assert.match(describeTitleDrift(d), /does not name Idsat, which this chart shows/);
});

test('free text that names none of the fields is left alone, and so is a title that is right', () => {
  const cat = fieldCatalogue(lot(), ctx);
  assert.equal(describeTitleDrift(titleDrift(spec('scatter', { x: T(1050), y: T(1060) }, { title: 'Process check' }), cat)), null);
  assert.equal(describeTitleDrift(titleDrift(spec('scatter', { x: T(1050), y: T(1060) }, { title: 'Idsat against Vth, lot 5' }), cat)), null);
});

test('a test cut into ranges is still that test to its title', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const ranged = spec('box', { x: { binned: T(1050), bins: 5 }, y: T(1060) }, { title: 'Idsat across ranges of Vth' });
  assert.equal(describeTitleDrift(titleDrift(ranged, cat)), null);
  // Naming a test it does not use is still reported.
  assert.deepEqual(titleDrift({ ...ranged, title: 'Idsat across ranges of Ioff' }, cat).names.length > 0 || titleDrift({ ...ranged, title: 'Idsat across ranges of Ioff' }, cat).omits.includes('Vth'), true);
});

test('a short test name the chart shows is found in its title; one it does not show is not looked for', () => {
  const defs = [{ testNumber: 1, name: 'VT' }, { testNumber: 2, name: 'IDSAT' }, { testNumber: 3, name: 'ID' }];
  const items = [wafer('a')].map(w => ({ ...w, dies: w.dies.map(d => ({ ...d, testValues: { 1: 1, 2: 2, 3: 3 } })) }));
  const cat = fieldCatalogue(items, { testDefs: defs });
  assert.deepEqual(titleDrift(spec('scatter', { x: { test: 1 }, y: { test: 2 } }, { title: 'IDSAT against VT' }), cat), { names: [], omits: [] });
  assert.deepEqual(titleDrift(spec('scatter', { x: { test: 1 }, y: { test: 2 } }, { title: 'IDSAT against VT, ID' }), cat).names, [], 'ID is too short to be taken for a test it names');
});

test('no example chart is warned of its own title', () => {
  for (const split of [false, true]) {
    const items = Array.from({ length: 6 }, (_, i) => wafer(`W${i + 1}`, { vth0: 0.4 + i * 0.01, ...(split ? { meta: { split: i % 2 ? 'FF' : 'TT' } } : {}) }));
    const cat = fieldCatalogue(items, ctx);
    for (const p of examplePlots(cat, items.length, () => 'x')) assert.equal(describeTitleDrift(titleDrift(p, cat)), null, p.title);
  }
});

test('a name must match as a word: Vth does not match vth_n_mV, case does not matter', () => {
  const defs = [{ testNumber: 1, name: 'vth' }, { testNumber: 2, name: 'vth_n_mV' }];
  const items = [wafer('a')].map(w => ({ ...w, dies: w.dies.map(d => ({ ...d, testValues: { 1: 1, 2: 2 } })) }));
  const cat = fieldCatalogue(items, { testDefs: defs });
  assert.deepEqual(titleDrift(spec('histogram', { y: { test: 2 } }, { title: 'VTH_N_MV spread' }), cat).names, [], 'the title names the drawn test, in other case');
  assert.deepEqual(titleDrift(spec('histogram', { y: { test: 2 } }, { title: 'vth_n_mV spread' }), cat).names, [], 'vth is not found inside vth_n_mV');
  assert.deepEqual(titleDrift(spec('histogram', { y: { test: 1 } }, { title: 'vth_n_mV spread' }), cat).names, ['vth_n_mV']);
});

test('generic words and lot fields in a title are not mistaken for fields', () => {
  const cat = fieldCatalogue(lot(), ctx);
  const d = titleDrift(spec('bar', { x: { meta: 'split' }, y: T(1050) }, { title: 'Vth by Wafer and Temperature' }), cat);
  assert.deepEqual(d.names, []);
});

// ── examples ──

test('examples: about a dozen starter charts grouped by question, each titled with a line on what it is for, and each resolves', () => {
  const cat = fieldCatalogue(lot(), ctx);
  let n = 0;
  const groups = exampleGroups(cat, 3, () => `e${n++}`);
  assert.deepEqual(groups.map(g => g.group), EXAMPLE_GROUPS.filter(g => groups.some(x => x.group === g)), 'in the order of the questions');
  const all = groups.flatMap(g => g.examples);
  assert.ok(all.length >= 6 && all.length <= 14, `${all.length} examples`);
  assert.equal(new Set(all.map(e => e.spec.id)).size, all.length);
  for (const { spec: p, purpose } of all) {
    assert.ok(p.title && !/^Mean \d|\bby Test and\b/.test(p.title), `a plain title: ${p.title}`);
    assert.match(purpose, /^Use it to /, p.title);
    if (p.chart === 'sweep') continue;
    const r = resolvePlot(p, lot(), ctx);
    assert.deepEqual(r.issues, [], `${p.title}: ${r.issues}`);
    assert.ok(r.plotted > 0, p.title);
  }
  const rel = groups.find(g => g.group === 'Relationships').examples[0].spec;
  assert.deepEqual(rel.fields, { x: { test: 1050, name: 'Vth' }, y: { test: 1060, name: 'Idsat' }, color: { meta: 'split' } }, 'two tests, coloured by the split');
  assert.equal(rel.fit, 'linear');
  assert.deepEqual(examplePlots(cat, 3, () => 'x').map(p => p.chart), all.map(e => e.spec.chart), 'examplePlots is the groups in order');
  assert.equal(all.some(e => e.spec.chart === 'sweep'), false, 'Vth and Idsat are not a sweep: no run of one unit, so no example sweep');
});

test('examples repeat no chart the Overview or Distributions draws', () => {
  const items = Array.from({ length: 6 }, (_, i) => wafer(`W${i + 1}`, { vth0: 0.4 + i * 0.01, meta: { split: i % 2 ? 'FF' : 'TT' } }));
  const ex = examplePlots(fieldCatalogue(items, ctx), items.length, () => 'x');
  assert.equal(ex.some(p => p.chart === 'control'), false, 'the trend card has the control chart');
  assert.equal(ex.some(p => p.chart === 'probability'), false, 'Distributions has the probability plot');
  assert.equal(ex.some(p => p.chart === 'box' && p.fields?.x?.builtin === 'wafer'), false, 'nor the box by wafer');
  assert.equal(ex.some(p => p.fields?.y?.builtin === 'yield'), false, 'nor a bar of yield, which Yield and Why draw');
  for (const p of ex.filter(p => p.chart !== 'sweep')) assert.deepEqual(resolvePlot(p, items, ctx).issues, [], p.title);
});

test('examples: a sweep for each run of tests in one unit whose names differ only in the swept value', () => {
  const defs = [
    ...[0.65, 0.75, 0.85].map((v, i) => ({ testNumber: 3001 + i, name: `Fmax @ ${v.toFixed(2)}V`, unit: 'MHz', testType: 'P' })),
    ...[0.65, 0.75, 0.85].map((v, i) => ({ testNumber: 3101 + i, name: `Iddq @ ${v.toFixed(2)}V`, unit: 'uA', testType: 'P' })),
    { testNumber: 1050, name: 'Vth', unit: 'mV', testType: 'P' },
  ];
  const runs = sweepRuns(defs);
  assert.deepEqual(runs.map(r => [r.pattern, r.tests, r.unit, r.xUnit]), [
    ['Fmax @ {x}V', [3001, 3002, 3003], 'MHz', 'V'],
    ['Iddq @ {x}V', [3101, 3102, 3103], 'uA', 'V'],
  ]);
  const p = defaultSweep(defs, 's');
  assert.equal(p.title, 'Fmax @ …V');
  assert.deepEqual(p.sweep.series[0].tests, [3001, 3002, 3003]);
  assert.equal(p.sweep.series[0].xFromName, 'Fmax @ {x}V', 'the x axis is the voltage read from the names');
  assert.equal(p.sweep.xUnit, 'V');
});

test('a sweep reads a minus only where it is a sign: "VDD-1" is a separator, "@ -40C" a temperature', () => {
  const dash = [3, 1, 2].map(n => ({ testNumber: 100 + n, name: `VDD-${n}`, unit: 'mA', testType: 'P' }));
  assert.deepEqual(sweepRuns(dash)[0].tests, [101, 102, 103], 'the numbers 1, 2, 3 run upwards');
  const cold = [-40, 25, 125].map((t, i) => ({ testNumber: 200 + i, name: `Leak @ ${t}C`, unit: 'nA', testType: 'P' }));
  assert.deepEqual(sweepRuns(cold)[0].tests, [200, 201, 202], 'a temperature below zero sorts first');
});

test('sweep runs never mix units, and a name with no number is in no run', () => {
  const defs = [
    { testNumber: 1, name: 'Leak @ 1V', unit: 'nA', testType: 'P' },
    { testNumber: 2, name: 'Leak @ 2V', unit: 'uA', testType: 'P' },
    { testNumber: 3, name: 'Leak @ 3V', unit: 'nA', testType: 'P' },
    { testNumber: 4, name: 'Vth', unit: 'mV', testType: 'P' },
  ];
  assert.deepEqual(sweepRuns(defs), [], 'two in nA and one in µA: no run of three in one unit');
  const p = defaultSweep(defs, 's');
  assert.deepEqual(p.sweep.series[0].tests, [1, 3], 'with no run, the first tests in the first test\'s unit only');
});

test('examples: a single wafer gets only what makes sense for one', () => {
  const cat = fieldCatalogue([lot()[0]], ctx);
  const ex = examplePlots(cat, 1, () => 'x');
  assert.equal(ex.some(p => /^Bin share by/.test(p.title)), false, 'nothing compares wafers or splits');
  for (const p of ex) assert.deepEqual(resolvePlot(p, [lot()[0]], ctx).issues, [], p.title);
});

test('examples: with no tests there is nothing to draw but the bins', () => {
  const cat = fieldCatalogue(lot(), ctx).filter(f => f.group !== 'Tests');
  assert.deepEqual(examplePlots(cat, 3, () => 'x').map(p => p.title), ['Bin share by split', 'Hard bins, largest first']);
});

test('examples: with no field that divides the wafers, nothing is split by one', () => {
  const items = [wafer('a'), wafer('b'), wafer('c')];
  const ex = examplePlots(fieldCatalogue(items, ctx), 3, () => 'x');
  assert.ok(ex.length > 0);
  assert.equal(ex.some(p => p.fields?.color && 'meta' in p.fields.color), false);
});

test('combinationIssue: one rule for the chart and the editor, in a long and a short form', () => {
  const yieldF = { label: 'Yield', level: 'wafer', kind: 'numeric', yield: true };
  const ring = { label: 'Ring', level: 'die', kind: 'categorical', yield: false };
  const wafer = { label: 'Wafer', level: 'wafer', kind: 'categorical', yield: false };
  const vth = { label: 'Vth', level: 'die', kind: 'numeric', yield: false };
  assert.equal(combinationIssue('bar', { x: ring, y: yieldF }), undefined, 'a bar of yield splits by a die-level field');
  assert.equal(combinationIssue('line', { x: wafer, y: yieldF, color: ring }), undefined);
  const box = combinationIssue('box', { x: ring, y: yieldF });
  assert.match(box.long, /Yield is one figure per wafer, and Ring belongs to dies/);
  assert.equal(box.short, 'Yield is per wafer: use a bar or line chart');
  assert.equal(combinationIssue('box', { x: wafer, y: vth, color: ring }), undefined, 'a measured value is per die, so a die-level colour is fine');
  assert.match(combinationIssue('scatter', { x: wafer, y: wafer, color: ring }).short, /Ring is per die/);
  assert.equal(combinationIssue('bar', { x: wafer, color: ring }), undefined, 'counting dies per wafer and ring');
  assert.equal(combinationIssue('box', { y: yieldF }), undefined, 'a missing field is never a conflict');
});

// ── limits on the axis of a measured test ──────────────────────────────────────────────────────────────────

const LIMITED = { ...ctx, testDefs: DEFS.map(d => (d.testNumber === 1050 ? { ...d, limitLow: 2, limitHigh: 9, specLow: 1, specHigh: 10 } : d)) };
const LIM = { limitLow: 2, limitHigh: 9, specLow: 1, specHigh: 10 };

test('a test\'s limits ride on the axis that measures it, and only there', () => {
  const sc = resolvePlot(spec('scatter', { x: T(1050, 'Vth'), y: T(1060, 'Idsat') }), lot(), LIMITED);
  assert.deepEqual(sc.x.limits, LIM);
  assert.equal(sc.y.limits, undefined, 'a test without limits has none');
  const h = resolvePlot(spec('histogram', { y: T(1050, 'Vth') }), lot(), LIMITED);
  assert.deepEqual(h.x.limits, LIM, 'the values axis');
  assert.equal(h.y.limits, undefined, 'the count axis never carries the test\'s limits');
  const box = resolvePlot(spec('box', { x: { builtin: 'wafer' }, y: T(1050, 'Vth') }), lot(), LIMITED);
  assert.deepEqual(box.y.limits, LIM);
  const mean = resolvePlot(spec('bar', { x: { builtin: 'wafer' }, y: T(1050, 'Vth') }), lot(), LIMITED);
  assert.deepEqual(mean.y.limits, LIM, 'a mean is compared with the limits');
  const sum = resolvePlot(spec('bar', { x: { builtin: 'wafer' }, y: T(1050, 'Vth') }, { aggregate: 'sum' }), lot(), LIMITED);
  assert.equal(sum.y.limits, undefined, 'a sum or a count is not a value the limits describe');
  const yld = resolvePlot(spec('bar', { x: { builtin: 'quadrant' }, y: { builtin: 'yield' } }), lot(), LIMITED);
  assert.equal(yld.y.limits, undefined);
  const line = resolvePlot(spec('line', { x: { builtin: 'waferOrder' }, y: T(1050, 'Vth') }), lot(), LIMITED);
  assert.deepEqual(line.y.limits, LIM);
});

test('no limits on a test whose limits the lot disagrees about (the reconciled list drops them)', () => {
  const none = { ...ctx, testDefs: DEFS };
  assert.equal(resolvePlot(spec('histogram', { y: T(1050, 'Vth') }), lot(), none).x.limits, undefined);
});

test('a lot field is a number only when every value is written as a plain decimal', () => {
  const kindOf = (...values) => {
    const items = values.map((v, i) => wafer(`W${i + 1}`, { meta: { lot: v } }));
    return fieldCatalogue(items, ctx).find(f => 'meta' in f.field && f.field.meta === 'lot')?.kind;
  };
  assert.equal(kindOf('25', '85', '125'), 'numeric', 'a temperature');
  assert.equal(kindOf('-40', '25.5', '.5', '+3'), 'numeric', 'signs and fractions');
  // Names that `Number()` would read as quantities.
  assert.equal(kindOf('1E3', '2E5'), 'categorical', 'exponent-looking lot IDs');
  assert.equal(kindOf('0x10', '0x1A'), 'categorical', 'hexadecimal');
  assert.equal(kindOf('Infinity', '-Infinity'), 'categorical');
  assert.equal(kindOf('12', '1E3'), 'categorical', 'one name among numbers makes the field a category');
});

test('a ring or quadrant of a chart is the wafer\'s own ring, whatever the default is', () => {
  const grid = [];
  for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) grid.push({ x, y, hbin: 1 });
  const item = (ringCount) => {
    const r = buildWaferMap({ results: grid, waferConfig: { diameter: 90 }, dieConfig: { width: 10, height: 10 }, passBins: [1], ringCount });
    return { label: `R${ringCount}`, dies: r.dies, passBins: r.passBins, ringCount: r.ringCount, wafer: r.wafer };
  };
  const rings = (it) => resolvePlot(spec('bar', { x: { builtin: 'ring' }, color: { none: true } }), [it], {}).marks.categories;
  assert.equal(rings(item(6)).length, 6, 'a wafer built with six rings has six');
  assert.deepEqual(rings(item(6)), ['Ring 1', 'Ring 2', 'Ring 3', 'Ring 4', 'Ring 5', 'Ring 6']);
  assert.ok(rings(item(4)).length <= 4 && !rings(item(4)).includes('Ring 5'));
  assert.throws(() => rings({ ...item(6), ringCount: undefined }), /no ring count/, 'no default stands in for a missing one');
});


test('examples are drawn from the data: the test that moves most between wafers leads, and the split that explains it', () => {
  // Three tests: Flat barely moves between wafers, Drift rises wafer by wafer, Follow tracks Drift. Split A/B divides the drift.
  const DEFS3 = [{ testNumber: 1, name: 'Flat', unit: 'V' }, { testNumber: 2, name: 'Drift', unit: 'V' }, { testNumber: 3, name: 'Follow', unit: 'V' }];
  const mk = (label, level, split) => {
    const r = buildWaferMap({
      results: Array.from({ length: 40 }, (_, k) => ({ x: k % 8, y: Math.floor(k / 8), hbin: 1,
        testValues: { 1: Math.sin(k * 7) * 0.1, 2: level + Math.sin(k * 3) * 0.05, 3: 2 * level + Math.cos(k * 5) * 0.01 } })),
      waferConfig: { diameter: 30, metadata: { split } }, dieConfig: { width: 2, height: 2 }, passBins: [1], testDefs: DEFS3,
    });
    return { label, dies: r.dies, metadata: r.metadata, passBins: [1], ringCount: r.ringCount, wafer: r.wafer };
  };
  const items = [mk('W1', 1, 'A'), mk('W2', 1.1, 'A'), mk('W3', 2, 'B'), mk('W4', 2.1, 'B')];
  const c3 = { testDefs: DEFS3, passBins: [1] };
  const ex = examplePlots(fieldCatalogue(items, c3), items.length, () => 'x', { items, ctx: c3 });
  const sc = ex.find(p => p.chart === 'scatter');
  assert.equal(sc.fields.x.test, 2, 'Drift leads');
  assert.equal(sc.fields.y.test, 3, 'Follow, which tracks it, is the partner');
  assert.deepEqual(ex.find(p => p.chart === 'bar' && p.stack === 'percent').fields.x, { meta: 'split' }, 'the bins by the split that explains it');
  for (const p of ex.filter(p => p.chart !== 'sweep')) assert.deepEqual(resolvePlot(p, items, c3).issues, [], p.chart);
});

test('examples follow the data: the most-failing test widened, the tests placed in their limits, no split that explains nothing', () => {
  // Vth fails its limits on a few dies, Leak on many; the outer ring yields worst; Scan is a pass/fail test.
  const DEFS4 = [
    { testNumber: 1, name: 'Vth', unit: 'V', limitLow: 0.1, limitHigh: 0.9 },
    { testNumber: 2, name: 'Leak', unit: 'A', limitLow: 0, limitHigh: 2e-9 },
    { testNumber: 3, name: 'Scan', testType: 'F' },
  ];
  const mk = (label, i) => {
    const r = buildWaferMap({
      results: Array.from({ length: 100 }, (_, k) => {
        const x = k % 10, y = Math.floor(k / 10), edge = x === 0 || x === 9 || y === 0 || y === 9;
        return { x, y, hbin: edge && k % 3 === 0 ? 2 : 1,
          testValues: { 1: 0.05 + (k % 20) * 0.045 + i * 0.01, 2: (k % 4) * 1e-9 }, testPass: { 3: k % 7 !== 0 } };
      }),
      waferConfig: { diameter: 40, metadata: { split: i % 2 ? 'B' : 'A' } }, dieConfig: { width: 3, height: 3 }, passBins: [1], testDefs: DEFS4,
    });
    return { label, dies: r.dies, metadata: r.metadata, passBins: [1], ringCount: r.ringCount, wafer: r.wafer };
  };
  const items = [0, 1, 2, 3].map(i => mk(`W${i + 1}`, i));
  const c = { testDefs: DEFS4 };
  const ex = examplePlots(fieldCatalogue(items, c), items.length, () => 'x', { items, ctx: c });
  const whatIf = ex.find(p => p.whatIf);
  assert.equal(whatIf.fields.y.test, 2, 'Leak, which fails most, not Vth, which comes first');
  assert.match(whatIf.title, /^What wider limits of Leak would pass/);
  assert.ok(whatIf.whatIf.lo < 0 && whatIf.whatIf.hi > 2e-9, 'the limits widened by a tenth of the window');
  assert.ok(ex.some(p => p.normalize === 'limits' && p.fields.y.tests.length === 2), 'the tests with limits, each placed between them');
  assert.equal(ex.some(p => p.fields?.color?.meta === 'split' || p.fields?.x?.meta === 'split'), false, 'a split that explains nothing about the lead test divides no example');
  for (const p of ex.filter(p => p.chart !== 'sweep')) assert.deepEqual(resolvePlot(p, items, c).issues, [], p.chart);
});

test('examples add a goal plot only where the test definitions carry limits', () => {
  const L = [{ testNumber: 1050, name: 'Vth', unit: 'V', limitLow: 0.3, limitHigh: 0.7 }, { testNumber: 1060, name: 'Idsat', unit: 'A', limitLow: 0 }];
  const items = lot();
  const c = { testDefs: L, passBins: [1] };
  const ex = examplePlots(fieldCatalogue(items, c), items.length, () => 'x', { items, ctx: c });
  const goal = ex.find(p => p.chart === 'goal');
  assert.ok(goal, 'a goal plot, coloured by the split');
  assert.deepEqual(resolvePlot(goal, items, c).issues, []);
  const none = examplePlots(fieldCatalogue(items, ctx), items.length, () => 'x', { items, ctx });
  assert.equal(none.some(p => p.chart === 'goal'), false, 'no limits, no goal plot');
});

test('a mistyped chart, built-in field or wafer field is named, with what is valid and the likely intent', () => {
  const issue = (plot) => resolvePlot(plot, lot(), ctx).issues[0];
  assert.match(issue(spec('heatmaps', { x: { builtin: 'wafer' }, y: T(1050, 'Vth') })), /The chart "heatmaps" is not one this version draws \(.*heatmap.*\)\. Did you mean "heatmap"\?/);
  assert.match(issue(spec('box', { x: { builtin: 'wfer' }, y: T(1050, 'Vth') })), /^X: "wfer" is not a built-in field of this version \(wafer, .*\)\. Did you mean "wafer"\?/);
  assert.match(issue(spec('box', { x: { meta: 'Split' }, y: T(1050, 'Vth') })), /No wafer has a "Split" value\. Did you mean "split"\? Wafer fields in these dies: split, temperature\./);
  assert.match(issue(spec('box', { x: { builtin: 'wafer' }, y: { weird: 1 } })), /^Y: \{"weird":1\} is not a field this version reads \(a newer version may have added it\)\. A field is written like \{ "test": 1050 \}/);
});

test('a heatmap of rescaled values has a colour key equally far either side of zero; other heatmaps run low to high', () => {
  const z = resolvePlot(spec('heatmap', { x: { meta: 'split' }, y: { tests: [1050, 1060] } }, { level: 'wafer', aggregate: 'mean', normalize: 'zscore' }), lot(), ctx);
  assert.deepEqual(z.issues, []);
  assert.equal(z.colorScale.diverging, true);
  assert.equal(z.colorScale.lo, -z.colorScale.hi, 'zero is the middle of the key');
  const cells = z.marks.values.flat().filter(Number.isFinite);
  assert.ok(z.colorScale.hi >= Math.max(...cells.map(Math.abs)) - 1e-12, 'and the key covers every cell');
  const robust = resolvePlot(spec('heatmap', { x: { meta: 'split' }, y: { tests: [1050, 1060] } }, { level: 'wafer', aggregate: 'mean', normalize: 'robust' }), lot(), ctx);
  assert.equal(robust.colorScale.diverging, true);
  const plain = resolvePlot(spec('heatmap', { x: { meta: 'split' }, rows: { builtin: 'wafer' }, y: T(1050, 'Vth') }, { level: 'wafer', aggregate: 'mean' }), lot(), ctx);
  assert.deepEqual(plain.issues, []);
  assert.equal(plain.colorScale.diverging, undefined);
  const measured = plain.marks.values.flat().filter(Number.isFinite);
  assert.equal(plain.colorScale.lo, Math.min(...measured), 'a value as measured runs from its lowest cell');
  assert.equal(plain.colorScale.hi, Math.max(...measured), 'to its highest');
});

test('a heatmap whose cells are within 1% of their mean has a key at least that wide, so noise is not drawn as a spread', () => {
  const flat = [wafer('W1', { vth0: 1.8000, meta: { split: 'TT' } }), wafer('W2', { vth0: 1.8004, meta: { split: 'TT' } }), wafer('W3', { vth0: 1.8002, meta: { split: 'TT' } })];
  const r = resolvePlot(spec('heatmap', { x: { meta: 'split' }, rows: { builtin: 'wafer' }, y: T(1050, 'Vth') }, { level: 'wafer', aggregate: 'mean' }), flat, ctx);
  const cells = r.marks.values.flat().filter(Number.isFinite);
  const mid = (Math.min(...cells) + Math.max(...cells)) / 2;
  assert.ok(Math.abs(r.colorScale.hi - r.colorScale.lo - mid * 0.01) < 1e-9, 'a hundredth of the mean wide');
  assert.ok(r.colorScale.lo < Math.min(...cells) && r.colorScale.hi > Math.max(...cells), 'with every cell inside it');
});

test('a heatmap of a yield or a pass rate is a rating (bad to good); a z-score is signed; a measured value is neither', () => {
  const rows = { x: { meta: 'split' }, rows: { builtin: 'wafer' } };
  const yieldMap = resolvePlot(spec('heatmap', { ...rows, y: { builtin: 'yield' } }, { level: 'wafer', aggregate: 'mean' }), lot(), ctx);
  assert.deepEqual(yieldMap.issues, []);
  assert.equal(yieldMap.colorScale.rating, true);
  assert.deepEqual([yieldMap.colorScale.lo, yieldMap.colorScale.hi], [0, 100], 'on a fixed scale, so the same yield is always the same colour');
  const limited = { ...ctx, testDefs: [{ testNumber: 1050, name: 'Vth', unit: 'V', limitLow: 0.3, limitHigh: 0.6 }, DEFS[1]] };
  const pass = resolvePlot(spec('heatmap', { ...rows, y: { passRate: 1050 } }, { level: 'wafer', aggregate: 'mean' }), lot(), limited);
  assert.deepEqual(pass.issues, []);
  assert.equal(pass.colorScale.rating, true);
  const z = resolvePlot(spec('heatmap', { x: { meta: 'split' }, y: { tests: [1050, 1060] } }, { level: 'wafer', aggregate: 'mean', normalize: 'zscore' }), lot(), ctx);
  assert.equal(z.colorScale.rating, undefined);
  assert.equal(z.colorScale.diverging, true);
  const measured = resolvePlot(spec('heatmap', { ...rows, y: T(1050, 'Vth') }, { level: 'wafer', aggregate: 'mean' }), lot(), ctx);
  assert.equal(measured.colorScale.rating, undefined);
  assert.equal(measured.colorScale.diverging, undefined);
});

test('the Re-probed field is the share of dies probed more than once, offered only when a lot has re-probes', () => {
  const retested = (retests) => {
    const w = wafer('W1', { n: 10, pass: 9 });
    w.dies = w.dies.map((d, k) => (k < retests ? { ...d, retestCount: 2 } : d));
    return w;
  };
  const withRetests = [retested(3)];
  assert.ok(fieldCatalogue(withRetests, ctx).some(f => 'builtin' in f.field && f.field.builtin === 'reprobed'));
  assert.ok(!fieldCatalogue([wafer('W1', { n: 10, pass: 9 })], ctx).some(f => 'builtin' in f.field && f.field.builtin === 'reprobed'), 'not offered with none');
  const r = resolvePlot(spec('bar', { x: { builtin: 'wafer' }, y: { builtin: 'reprobed' } }, { aggregate: 'mean' }), withRetests, ctx);
  assert.deepEqual(r.issues, []);
  assert.ok(Math.abs(r.marks.values[0][0] - 30) < 1e-9, '3 of 10 dies re-probed is 30%');
});

test('a heatmap of wafers under Group by sits the wafers with their group', () => {
  const wafers = [wafer('W1', { vth0: 0.4, meta: { split: 'B' } }), wafer('W2', { vth0: 0.5, meta: { split: 'A' } }), wafer('W3', { vth0: 0.6, meta: { split: 'B' } }), wafer('W4', { vth0: 0.7, meta: { split: 'A' } })];
  const heat = (c) => resolvePlot(spec('heatmap', { x: { builtin: 'wafer' }, y: { tests: [1050, 1060] } }, { level: 'wafer', aggregate: 'mean', normalize: 'zscore' }), wafers, c);
  assert.deepEqual(heat(ctx).marks.cols, ['W1', 'W2', 'W3', 'W4'], 'in the lot\'s order without grouping');
  assert.deepEqual(heat({ ...ctx, groupBy: 'split' }).marks.cols, ['W2', 'W4', 'W1', 'W3'], 'group A, then group B');
});

test('wafers carry no colour of their own: the axis names them, and Group by wafer takes the Group by palette', () => {
  const items = lot().map((it, i) => ({ ...it, waferIndex: i + 4 }));
  const bar = resolvePlot(spec('bar', { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { builtin: 'wafer' } }), items, ctx);
  assert.equal(bar.groupColors, undefined, 'no identity colours');
  assert.equal(bar.colorRepeatsX, true, 'the axis names the wafers: no legend');
  const trend = resolvePlot(spec('line', { x: { builtin: 'waferOrder' }, y: T(1050, 'Vth'), color: { none: true } }, { aggregate: 'mean' }), items, ctx);
  assert.equal(trend.x.nameColors, undefined, 'wafer order carries names only');
  assert.deepEqual(trend.x.names, items.map(it => it.label));
});

test('a bin chart keys its bins even when the bins are its X; a table of it has no repeated column', () => {
  const r = resolvePlot(spec('bar', { x: { builtin: 'hbin' }, color: { builtin: 'hbin' } }), lot(), ctx);
  assert.equal(r.colorRepeatsX, undefined, 'a legend of the bins\' map colours');
  assert.equal(r.colorIsX, true);
  assert.equal(r.colorBins, 'hard');
});

test('a split keeps its place in the palette when a chart lacks one of the others, and a defined colour wins', () => {
  const wafers = [wafer('W1', { vth0: 0.4, meta: { split: 'FF' } }), wafer('W2', { vth0: 0.5, meta: { split: 'SS' } }), wafer('W3', { vth0: 0.6, meta: { split: 'TT' } })];
  const lotValues = (key) => (key === 'split' ? ['FF', 'SS', 'TT'] : undefined);
  const plot = spec('bar', { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { meta: 'split' } });
  const all = resolvePlot(plot, wafers, { ...ctx, lotValues });
  assert.deepEqual(all.groupColorIndex, [0, 1, 2]);
  const some = resolvePlot(plot, [wafers[0], wafers[2]], { ...ctx, lotValues });
  assert.deepEqual(some.groups, ['FF', 'TT']);
  assert.deepEqual(some.groupColorIndex, [0, 2], 'TT keeps the third colour though the chart has two groups');
  const own = resolvePlot(plot, wafers, { ...ctx, lotValues, valueColor: (k, v) => (v === 'SS' ? '#123456' : undefined) });
  assert.deepEqual(own.groupColorOwn, [undefined, '#123456', undefined]);
});

test('a box or bar with a wafer on X and a followed colour is coloured a wafer each', () => {
  for (const chart of ['box', 'bar']) {
    const r = resolvePlot(spec(chart, { x: { builtin: 'wafer' }, y: T(1050), color: { follow: 'groupBy' } }), lot(), ctx);
    assert.deepEqual(r.groups, ['W1', 'W2', 'W3'], chart);
    assert.equal(r.colorLabel, 'Wafer', chart);
  }
  const none = resolvePlot(spec('box', { x: { builtin: 'wafer' }, y: T(1050), color: { none: true } }), lot(), ctx);
  assert.deepEqual(none.groups, ['']);
});
