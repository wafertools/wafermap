// The plot builder's saved recipe and its file (stats/plotSpec.ts): reading is lenient and keeps what it does not
// understand, writing round-trips, importing never overwrites.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readPlot, readPlotsFile, writePlotsFile, addPlots, newPlotId, plotIssue, sameField, PLOTS_FORMAT, PLOTS_VERSION,
} from '../dist/packages/stats/plotSpec.js';

const scatter = (over = {}) => ({
  id: 'p1', chart: 'scatter', fields: { x: { test: 1050, name: 'Vth' }, y: { test: 1060 } }, ...over,
});
const file = (plots, extra = {}) => JSON.stringify({ format: PLOTS_FORMAT, version: PLOTS_VERSION, plots, ...extra });

test('a written file reads back unchanged', () => {
  const plots = [
    scatter({ title: 'Vth vs Idsat', axes: { x: { scale: 'log', min: 1 }, y: { label: 'Idsat (A)', reverse: true } }, level: 'wafer', aggregate: 'median' }),
    { id: 'p2', chart: 'bar', fields: { x: { meta: 'temperature' }, y: { builtin: 'yield' }, color: { none: true } }, aggregate: 'yield' },
    { id: 'p3', chart: 'histogram', fields: { y: { test: 7 }, color: { follow: 'groupBy' } }, bins: 40 },
  ];
  const text = writePlotsFile(plots);
  const back = readPlotsFile(text);
  assert.equal(back.error, undefined);
  assert.deepEqual(back.warnings, []);
  assert.deepEqual(back.plots, plots);
  const wrapper = JSON.parse(text);
  assert.equal(wrapper.format, PLOTS_FORMAT);
  assert.equal(wrapper.version, PLOTS_VERSION);
});

test('a bare array of charts is accepted', () => {
  const r = readPlotsFile(JSON.stringify([scatter()]));
  assert.equal(r.plots.length, 1);
});

test('a file that is not a charts file is refused by name, not by shape', () => {
  assert.match(readPlotsFile('{"wafers": []}').error, /not a charts file/);
  assert.match(readPlotsFile('{"format":"someone-elses","plots":[]}').error, /not a charts file/);
  assert.match(readPlotsFile('42').error, /not a charts file/);
});

test('a syntax error is reported as one', () => {
  const r = readPlotsFile('{\n  "format": "wafermap-plots",\n  "plots": [ ,]\n}');
  assert.match(r.error, /Not valid JSON/);
});

test('every good chart is kept and each bad setting is named', () => {
  const r = readPlotsFile(file([
    scatter({ title: 'Good' }),
    scatter({ id: 'p2', title: 'Odd', level: 'galaxy', bins: 0, aggregate: 'mode', axes: { x: { scale: 'sqrt', min: 'low' } } }),
    { id: 'p3', fields: {} },
    'nonsense',
  ]));
  assert.equal(r.error, undefined);
  assert.deepEqual(r.plots.map(p => p.id), ['p1', 'p2']);
  const odd = r.plots[1];
  assert.equal(odd.level, undefined);
  assert.equal(odd.bins, undefined);
  assert.equal(odd.aggregate, undefined);
  assert.equal(odd.axes.x.scale, undefined);
  assert.equal(odd.axes.x.min, undefined);
  const w = r.warnings.join('\n');
  assert.match(w, /"Odd"\.level/);
  assert.match(w, /"Odd"\.bins/);
  assert.match(w, /"Odd"\.aggregate/);
  assert.match(w, /axes\.x\.scale/);
  assert.match(w, /chart 3: no chart/);
  assert.match(w, /chart 4: not an object/);
});

test('a file with charts but none readable is an error', () => {
  const r = readPlotsFile(file([{ fields: {} }, 5]));
  assert.match(r.error, /No chart in the file could be read/);
});

test('an empty list is a valid, empty file', () => {
  const r = readPlotsFile(file([]));
  assert.equal(r.error, undefined);
  assert.deepEqual(r.plots, []);
});

test('settings this version does not know survive a read and write', () => {
  const newer = scatter({ shiny: { a: 1 }, axes: { x: { scale: 'log', tickFormat: 'si' } }, fields: { x: { test: 1 }, y: { test: 2 }, size: { test: 3 } } });
  const back = JSON.parse(writePlotsFile(readPlotsFile(file([newer], { version: PLOTS_VERSION + 1 })).plots)).plots[0];
  assert.deepEqual(back.shiny, { a: 1 });
  assert.equal(back.axes.x.tickFormat, 'si');
  assert.deepEqual(back.fields.size, { test: 3 });
});

test('a newer file version is read with a warning', () => {
  const r = readPlotsFile(file([scatter()], { version: PLOTS_VERSION + 1 }));
  assert.equal(r.plots.length, 1);
  assert.match(r.warnings.join(), /newer version/);
});

test('a mark or a field kind from a newer version is kept and reported, not dropped', () => {
  const r = readPlotsFile(file([
    { id: 'a', chart: 'ripple', fields: {}, ripple: { depth: 3 } },
    { id: 'b', chart: 'scatter', fields: { x: { wavelet: 3 }, y: { test: 1 } } },
    { id: 'c', chart: 'scatter', fields: { x: { builtin: 'reticleRow' }, y: { test: 1 } } },
    scatter({ id: 'd' }),
  ]));
  assert.deepEqual(r.plots.map(p => p.id), ['a', 'b', 'c', 'd']);
  assert.match(plotIssue(r.plots[0]), /newer version/);
  assert.match(plotIssue(r.plots[1]), /newer version/);
  assert.match(plotIssue(r.plots[2]), /newer version/);
  assert.equal(plotIssue(r.plots[3]), undefined);
  assert.deepEqual(r.plots[0].ripple, { depth: 3 }, 'what a newer build wrote is kept');
});

test('colour: follow, none, a field, and a bad value', () => {
  const r = readPlotsFile(file([
    scatter({ id: 'a', fields: { x: { test: 1 }, y: { test: 2 }, color: { follow: 'groupBy' } } }),
    scatter({ id: 'b', fields: { x: { test: 1 }, y: { test: 2 }, color: { none: true } } }),
    scatter({ id: 'c', fields: { x: { test: 1 }, y: { test: 2 }, color: { meta: 'split' } } }),
    scatter({ id: 'd', fields: { x: { test: 1 }, y: { test: 2 }, color: { meta: '' } } }),
  ]));
  assert.deepEqual(r.plots[0].fields.color, { follow: 'groupBy' });
  assert.deepEqual(r.plots[1].fields.color, { none: true });
  assert.deepEqual(r.plots[2].fields.color, { meta: 'split' });
  assert.equal(r.plots[3].fields.color, undefined);
  assert.match(r.warnings.join(), /metadata key is empty/);
});

test('a test number must be a whole number', () => {
  const r = readPlotsFile(file([scatter({ fields: { x: { test: 1.5 }, y: { test: '7' } } })]));
  assert.equal(r.plots[0].fields.x, undefined);
  assert.equal(r.plots[0].fields.y, undefined);
  assert.equal(r.warnings.length, 2);
});

test('a missing or repeated id is replaced; an empty title is dropped', () => {
  const r = readPlotsFile(file([scatter({ title: '  ' }), scatter(), { chart: 'histogram', fields: { y: { test: 1 } } }]));
  assert.equal(r.plots.length, 3);
  assert.equal(new Set(r.plots.map(p => p.id)).size, 3);
  assert.equal(r.plots[0].title, undefined);
  assert.match(r.warnings.join(), /no id/);
});

test('importing adds charts as copies and never replaces one with the same id', () => {
  const mine = [scatter({ title: 'Mine', level: 'wafer' })];
  const theirs = [scatter({ title: 'Theirs' }), scatter({ id: 'other', title: 'New' })];
  const { plots, copies } = addPlots(mine, theirs);
  assert.equal(plots.length, 3);
  assert.deepEqual(plots[0], mine[0]);
  assert.deepEqual(copies, ['Theirs']);
  assert.equal(new Set(plots.map(p => p.id)).size, 3);
  assert.equal(plots.find(p => p.title === 'Theirs').chart, 'scatter');
});

test('generated ids are distinct', () => {
  assert.equal(new Set(Array.from({ length: 1000 }, newPlotId)).size, 1000);
});

test('sameField compares by kind and key', () => {
  assert.ok(sameField({ test: 1, name: 'a' }, { test: 1 }));
  assert.ok(!sameField({ test: 1 }, { test: 2 }));
  assert.ok(sameField({ meta: 'split' }, { meta: 'split' }));
  assert.ok(!sameField({ meta: 'split' }, { builtin: 'wafer' }));
  assert.ok(sameField(undefined, undefined));
  assert.ok(!sameField(undefined, { test: 1 }));
});

// ── the names: chart and fields ──────────────────────────────────────────────

test('a chart with no fields gets an empty object, so a reader of the list can rely on it; a sweep stays without', () => {
  const r = readPlotsFile(JSON.stringify([{ id: 'h', chart: 'histogram' }, { id: 's', chart: 'sweep', sweep: { series: [] } }]));
  assert.deepEqual(r.plots[0].fields, {});
  assert.ok(!('fields' in r.plots[1]));
  assert.ok(!/fields/.test(writePlotsFile([r.plots[1]])));
});

test('a chart without a chart is skipped by name', () => {
  const r = readPlotsFile(JSON.stringify([{ id: 'n', fields: {} }, { id: 'ok', chart: 'histogram' }]));
  assert.equal(r.plots.length, 1);
  assert.match(r.warnings.join(), /no chart, skipped/);
});

test('the limits setting is one of both, test, spec or none, and anything else is dropped with a warning', () => {
  const file = (limits) => JSON.stringify({ format: PLOTS_FORMAT, version: PLOTS_VERSION, plots: [{ id: 'a', chart: 'histogram', fields: { y: { test: 1050 } }, limits }] });
  assert.equal(readPlotsFile(file('spec')).plots[0].limits, 'spec');
  const bad = readPlotsFile(file('both-ish'));
  assert.equal(bad.plots[0].limits, undefined);
  assert.match(bad.warnings.join(' '), /limits: "both-ish" is not both, test, spec or none/);
});

test('a field keeps the settings this build does not know, so a round trip through it strips nothing', () => {
  const file = JSON.stringify({ format: 'wafermap-plots', version: 1, plots: [{
    id: 'a', chart: 'scatter',
    fields: { x: { test: 1050, name: 'Vth', unit: 'V' }, y: { builtin: 'yield', smoothing: 3 }, color: { meta: 'split', palette: 'warm' } },
  }] });
  const { plots, warnings } = readPlotsFile(file);
  assert.deepEqual(warnings, []);
  assert.deepEqual(plots[0].fields.x, { test: 1050, name: 'Vth', unit: 'V' });
  assert.deepEqual(plots[0].fields.y, { builtin: 'yield', smoothing: 3 });
  assert.deepEqual(plots[0].fields.color, { meta: 'split', palette: 'warm' });
  const again = readPlotsFile(writePlotsFile(plots)).plots;
  assert.deepEqual(again, plots, 'written and read again, unchanged');
});

test('a setting or field role this version does not use is kept, and the reader is told it does nothing', () => {
  const w = [];
  const p = readPlot({ id: 'a', chart: 'box', normalise: 'zscore', fields: { x: { builtin: 'wafer' }, y: { test: 1 }, colour: { meta: 'split' } } }, 'chart', w);
  assert.equal(p.normalise, 'zscore', 'kept, so a newer version\'s setting survives a round trip');
  assert.deepEqual(w, [
    'chart.normalise: not a setting this version uses, kept. Did you mean "normalize"?',
    'chart.fields.colour: not a field role this version uses (x, y, color, rows, facet), kept. Did you mean "color"?',
  ]);
  const clean = [];
  readPlot({ id: 'a', chart: 'box', normalize: 'zscore', fields: { x: { builtin: 'wafer' }, y: { test: 1 } } }, 'chart', clean);
  assert.deepEqual(clean, [], 'a chart of known settings has no warnings');
});

test('a field that is not an object says what a field looks like, and a quoted test number says to drop the quotes', () => {
  const w = [];
  readPlot({ id: 'a', chart: 'box', fields: { x: 'wafer', y: { test: '1050' } } }, 'chart', w);
  assert.match(w[0], /^chart\.fields\.x: not a field, left out\. A field is written like \{ "test": 1050 \}/);
  assert.match(w[1], /\(write the number without quotes\)$/);
});

test('a chart written with the earlier names mark and encoding is read as chart and fields, without a warning', () => {
  const r = readPlotsFile(file([
    { id: 'old', mark: 'box', encoding: { y: { test: 1060, name: 'Vth' }, x: { builtin: 'wafer' }, color: { meta: 'split' } }, aggregate: 'median' },
  ]));
  assert.deepEqual(r.warnings, []);
  assert.equal(r.plots[0].chart, 'box');
  assert.deepEqual(r.plots[0].fields.y, { test: 1060, name: 'Vth' });
  assert.equal('mark' in r.plots[0] || 'encoding' in r.plots[0], false);
});

test('colorGradient and colorReverse are read, and a bad value is left out with a reason', () => {
  const w = [];
  const ok = readPlot({ id: 'a', chart: 'heatmap', colorGradient: 'traffic', colorReverse: true, fields: { x: { builtin: 'wafer' }, rows: { builtin: 'test' }, y: { tests: [1, 2] } } }, 'chart', w);
  assert.deepEqual(w, []);
  assert.equal(ok.colorGradient, 'traffic');
  assert.equal(ok.colorReverse, true);
  const bad = [];
  const p = readPlot({ id: 'a', chart: 'scatter', colorGradient: 5, colorReverse: 'yes', fields: { x: { test: 1 }, y: { test: 2 } } }, 'chart', bad);
  assert.equal('colorGradient' in p, false);
  assert.equal('colorReverse' in p, false);
  assert.match(bad.join('\n'), /chart\.colorGradient: not the name of a gradient/);
  assert.match(bad.join('\n'), /chart\.colorReverse: not true or false/);
});
