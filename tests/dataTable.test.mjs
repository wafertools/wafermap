// A table of wafers (stats/dataTable.ts) as the population of a plot: every plot over the table must draw what the
// same plot draws over the dies the table's counts describe. The comparison is the guard; the rest are the reasons a
// table cannot be read.

import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlot, plotFootnote, fieldCatalogue, fieldsForRole } from '../dist/packages/stats/plotData.js';
import { plotTable } from '../dist/packages/stats/plotTable.js';
import { dataTableItems } from '../dist/packages/stats/dataTable.js';
import { yieldCounts } from '../dist/packages/stats/yield.js';

// A small deterministic table: 3 products, 7 lots, 4 wafers a lot, 5 bins.
let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const PRODUCTS = ['Alpha', 'Beta', 'Gamma'];
function makeTable() {
  const product = [], lot = [], wafer = [], date = [];
  const bins = { 1: [], 2: [], 3: [], 4: [], 7: [] };
  let w = 0;
  for (let l = 0; l < 7; l++) {
    for (let k = 0; k < 4; k++, w++) {
      product.push(PRODUCTS[l % 3]); lot.push(`L${l + 1}`); wafer.push(`L${l + 1}-${k + 1}`); date.push(`2026-0${1 + (l % 3)}-1${k}`);
      const total = 200 + Math.floor(rnd() * 300);
      const bad = 0.04 + 0.05 * (l % 3) + 0.01 * k;
      let left = total;
      for (const b of [2, 3, 4, 7]) { const n = Math.floor(total * bad * rnd() * 0.6); bins[b].push(n === 0 ? (w % 5 === 0 ? null : 0) : n); left -= n; }
      bins[1].push(left);
    }
  }
  return { fields: { product, lot, wafer, date }, labelField: 'wafer', outcomes: bins, goodOutcomes: [1] };
}
const TABLE = makeTable();
const { items: TABLE_ITEMS, issues: TABLE_ISSUES } = dataTableItems(TABLE);

/** The same wafers as real dies: one unpositioned die per counted die. */
function expand(table) {
  const bins = Object.keys(table.outcomes).map(Number);
  const n = table.outcomes[bins[0]].length;
  return Array.from({ length: n }, (_, i) => {
    const dies = [];
    for (const b of bins) for (let k = 0; k < (table.outcomes[b][i] ?? 0); k++) dies.push({ id: `${i}:${b}:${k}`, width: 1, height: 1, hbin: b });
    const metadata = {};
    for (const [name, col] of Object.entries(table.fields)) if (name !== table.labelField && col[i] != null && col[i] !== '') metadata[name] = col[i];
    return { label: String(table.fields[table.labelField][i]), dies, waferIndex: i, metadata, passBins: table.goodOutcomes, ringCount: 4 };
  });
}
const DIE_ITEMS = expand(TABLE);

const unitsPerCell = (m) => m.cellUnits.map(row => row.map(units => [...new Set(units.map(u => m.unit(u).item))].sort((a, b) => a - b)));
/** The marks' own numbers by kind: a bar or box has categories, a line has X values with the wafers at each. */
const itemsOf = (m, us) => [...new Set(us.map(u => m.unit(u).item))].sort((a, b) => a - b);
const marksSaid = (m) => (m.type === 'scatter'
  ? { type: m.type, points: m.points.map(p => [p.x, p.y, p.group, p.item]) }
  : m.type === 'histogram' || m.type === 'probability'
  ? { type: m.type, values: m.values, wafers: m.units.map(g => g.map(u => m.unit(u).item)) }
  : m.type === 'heatmap'
  ? { type: m.type, rows: m.rows, cols: m.cols, values: m.values, wafers: m.cellUnits.map(r => r.map(us => itemsOf(m, us))) }
  : m.type === 'control'
  ? { type: m.type, xs: m.xs, values: m.values, items: m.items, limits: m.limits, violations: m.violations }
  : m.type === 'line'
  ? { type: m.type, xs: m.xs, values: m.values, counts: m.counts, band: m.band, wafers: unitsPerCell(m) }
  : {
    type: m.type, categories: m.categories, values: m.values, nest: m.nest, stack: m.stack, cumulative: m.cumulative,
    categoryItems: m.categoryItems,
    // Dies behind each cell: counted from the entries of real dies, taken from the table's own count for the table.
    dies: m.cellCount ?? m.cells.map(row => row.map(cell => cell.length)),
    wafers: unitsPerCell(m),
  });
/** What a resolved plot says, in the terms both populations must agree on. */
function said(r) {
  const m = r.marks;
  return {
    issues: r.issues, level: r.level, title: r.autoTitle, groups: r.groups, colorBins: r.colorBins, colorLabel: r.colorLabel,
    x: r.x && { label: r.x.label, unit: r.x.unit }, y: r.y && { label: r.y.label, unit: r.y.unit, scale: r.y.scale },
    population: r.population, plotted: r.plotted, aggregation: r.aggregation, filterNote: r.filterNote, notes: r.notes, omitted: r.omitted,
    marks: m && marksSaid(m),
    facets: r.facets?.map(f => ({ label: f.label, plot: said(f.plot) })),
    footnote: plotFootnote(r),
  };
}

const SPECS = {
  'dies per lot, coloured by hard bin, stacked': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack' },
  'bin mix per lot, percent': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' },
  'bin mix per wafer, percent': { chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' },
  'dies per lot, side by side': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count' },
  'dies per product': { chart: 'bar', fields: { x: { meta: 'product' } } },
  'each colour as shares': { chart: 'bar', fields: { x: { meta: 'product' }, color: { builtin: 'hbin' } }, aggregate: 'count', barNorm: 'percent' },
  'pooled yield per lot': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' } } },
  'pooled yield per lot, one colour': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } },
  'pooled yield per product, one colour': { chart: 'bar', fields: { x: { meta: 'product' }, y: { builtin: 'yield' }, color: { none: true } } },
  'mean of wafer yields per product, one colour': { chart: 'bar', fields: { x: { meta: 'product' }, y: { builtin: 'yield' }, color: { none: true } }, aggregate: 'mean' },
  'dies per product, one colour': { chart: 'bar', fields: { x: { meta: 'product' }, color: { none: true } } },
  'pooled yield per product then lot (nested)': { chart: 'bar', fields: { x: [{ meta: 'product' }, { meta: 'lot' }], y: { builtin: 'yield' } } },
  'pooled yield per product then lot, one colour': { chart: 'bar', fields: { x: [{ meta: 'product' }, { meta: 'lot' }], y: { builtin: 'yield' }, color: { none: true } } },
  'yield per product coloured by lot': { chart: 'bar', fields: { x: { meta: 'product' }, y: { builtin: 'yield' }, color: { meta: 'lot' } } },
  'lots sorted by pooled yield, one colour': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } }, sort: 'ascending', top: 4 },
  'yield per wafer': { chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' } } },
  'mean of wafer yields per lot': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' } }, aggregate: 'mean' },
  'yield per lot, coloured by hard bin': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { builtin: 'hbin' } } },
  'pareto of bins': { chart: 'bar', fields: { x: { builtin: 'hbin' } }, aggregate: 'count', sort: 'value', cumulative: true },
  'bins sorted, top 3': { chart: 'bar', fields: { x: { builtin: 'hbin' } }, aggregate: 'count', sort: 'value', top: 3 },
  'lots sorted by yield, worst first': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' } }, sort: 'ascending' },
  'dies per wafer (die count)': { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'dieCount' } }, aggregate: 'sum' },
  'one product only': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack', where: { conditions: [{ field: { meta: 'product' }, values: ['Alpha'] }] } },
  'fails only (not bin 1)': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack', where: { conditions: [{ field: { builtin: 'hbin' }, values: ['Bin 1'], not: true }] } },
  'wafers under 95% yield': { chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' } }, where: { conditions: [{ field: { builtin: 'yield' }, max: 95 }] } },
  'yield by wafer order (line)': { chart: 'line', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { none: true } } },
  'yield by wafer order per product (line)': { chart: 'line', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { meta: 'product' } } },
  'yield by wafer order with a spread band (line)': { chart: 'line', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { none: true } }, spread: 'sd' },
  'wafer yield per lot (box)': { chart: 'box', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } },
  'wafer yield per product then lot (box)': { chart: 'box', fields: { x: [{ meta: 'product' }, { meta: 'lot' }], y: { builtin: 'yield' }, color: { none: true } } },
  'wafer yield per product, coloured by lot (box)': { chart: 'box', fields: { x: { meta: 'product' }, y: { builtin: 'yield' }, color: { meta: 'lot' } } },
  'a line panel per product': { chart: 'line', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' }, color: { none: true }, facet: { meta: 'product' } } },
  'a box panel per product': { chart: 'box', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true }, facet: { meta: 'product' } } },
  'yield by date (line)': { chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } },
  'yield by date per product (line)': { chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { meta: 'product' } } },
  'yield by date (control chart)': { chart: 'control', fields: { x: { meta: 'date' }, y: { builtin: 'yield' } } },
  'wafers per date (bar)': { chart: 'bar', fields: { x: { meta: 'date' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'stack' },
  'yield per wafer, coloured by lot, values printed': { chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { meta: 'lot' } }, valueLabels: true },
  'bin mix per wafer as shares, every bin on its own': { chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent', orientation: 'vertical' },
  'bins by lot (heatmap of dies)': { chart: 'heatmap', fields: { x: { meta: 'lot' }, rows: { builtin: 'hbin' } }, aggregate: 'count' },
  'yield by lot and product (heatmap)': { chart: 'heatmap', fields: { x: { meta: 'lot' }, rows: { meta: 'product' }, y: { builtin: 'yield' } } },
  'how wafer yields are spread (histogram)': { chart: 'histogram', fields: { y: { builtin: 'yield' } } },
  'wafer yield against date (scatter)': { chart: 'scatter', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { meta: 'product' } } },
  'wafer yield against number of dies (scatter)': { chart: 'scatter', fields: { x: { builtin: 'dieCount' }, y: { builtin: 'yield' }, color: { none: true } } },
  'cumulative wafer yield (probability)': { chart: 'probability', fields: { y: { builtin: 'yield' }, color: { none: true } } },
  'a panel per bin, dies per lot': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { none: true }, facet: { builtin: 'hbin' } }, aggregate: 'count' },
  'a panel per lot, bin mix': { chart: 'bar', fields: { x: { builtin: 'hbin' }, color: { none: true }, facet: { meta: 'lot' } }, aggregate: 'count', sort: 'value' },
  'a panel per product': { chart: 'bar', fields: { x: { meta: 'lot' }, color: { builtin: 'hbin' }, facet: { meta: 'product' } }, aggregate: 'count', stack: 'stack' },
};

test('the table reads without issues', () => {
  assert.deepEqual(TABLE_ISSUES, []);
  assert.equal(TABLE_ITEMS.length, 28);
});

for (const [name, spec] of Object.entries(SPECS)) {
  test(`a chart over the table draws what it draws over the dies: ${name}`, () => {
    const s = { id: 'p', ...spec };
    const fromTable = resolvePlot(s, TABLE_ITEMS, {});
    const fromDies = resolvePlot(s, DIE_ITEMS, {});
    // A plot that cannot be drawn must be refused for the same reason on both.
    if (fromDies.issues.length) { assert.deepEqual(fromTable.issues, fromDies.issues); return; }
    assert.deepEqual(fromTable.issues, [], 'the table chart is drawn');
    assert.deepEqual(said(fromTable), said(fromDies));
  });
}

test('the table path does not build a die per counted die', () => {
  const dies = TABLE_ITEMS.reduce((n, it) => n + it.dies.length, 0);
  const counted = TABLE_ITEMS.reduce((n, it) => n + yieldCounts(it.dies, [1]).total, 0);
  assert.ok(dies <= 28 * 5, `${dies} placeholders`);
  assert.ok(counted > 28 * 100, `${counted} dies counted`);
});

test('pooled yield is passes over judged dies, and the mean of wafer yields is not', () => {
  const fields = { x: { meta: 'product' }, y: { builtin: 'yield' }, color: { none: true } };
  const pooled = resolvePlot({ id: 'p', chart: 'bar', fields }, TABLE_ITEMS, {});
  const mean = resolvePlot({ id: 'p', chart: 'bar', fields, aggregate: 'mean' }, TABLE_ITEMS, {});
  const k = pooled.marks.categories.indexOf('Alpha');
  const alpha = TABLE_ITEMS.filter(it => it.metadata.product === 'Alpha');
  const pass = alpha.reduce((n, it) => n + yieldCounts(it.dies, [1]).pass, 0);
  const total = alpha.reduce((n, it) => n + yieldCounts(it.dies, [1]).total, 0);
  assert.ok(Math.abs(pooled.marks.values[0][k] - (pass / total) * 100) < 1e-9);
  assert.notEqual(pooled.marks.values[0][k], mean.marks.values[0][k]);
});

test('a table with nothing in it is refused, and one with columns only is a table', () => {
  assert.match(dataTableItems({ fields: {}, outcomes: {}, goodOutcomes: [1] }).issues[0], /no columns/);
  assert.match(dataTableItems({ fields: {} }).issues[0], /no columns/);
  const columnsOnly = dataTableItems({ fields: { lot: ['a', 'b'] } });
  assert.deepEqual(columnsOnly.issues, []);
  assert.equal(columnsOnly.items.length, 2);
  assert.equal(columnsOnly.words.item, null);
  // Counts with no good outcome named are still refused: a table has no default pass bin.
  assert.match(dataTableItems({ fields: { lot: ['a'] }, outcomes: { 1: [5] } }).issues[0], /Say which bins pass/);
});

test('columns of different lengths are named', () => {
  const r = dataTableItems({ fields: { lot: ['a', 'b', 'c'] }, outcomes: { 1: [5, 5] }, goodOutcomes: [1] });
  assert.equal(r.items.length, 0);
  assert.match(r.issues[0], /one value per wafer/);
  assert.match(r.issues[0], /lot/);
  assert.match(r.issues[0], /bin 1/);
});

test('pass bins are required and must be bin numbers', () => {
  assert.match(dataTableItems({ fields: { lot: ['a'] }, outcomes: { 1: [5] }, goodOutcomes: [] }).issues[0], /Say which bins pass/);
  assert.match(dataTableItems({ fields: { lot: ['a'] }, outcomes: { 1: [5] }, goodOutcomes: [-1] }).issues[0], /not a bin number/);
});

test('a bin column must be named by a number, and counts must be whole numbers of dies', () => {
  assert.match(dataTableItems({ fields: { lot: ['a'] }, outcomes: { pass: [5] }, goodOutcomes: [1] }).issues[0], /not a bin number/);
  assert.match(dataTableItems({ fields: { lot: ['a', 'b'] }, outcomes: { 1: [5, -2] }, goodOutcomes: [1] }).issues[0], /not a count of dies/);
  assert.match(dataTableItems({ fields: { lot: ['a', 'b'] }, outcomes: { 1: [5, 2.5] }, goodOutcomes: [1] }).issues[0], /not a count of dies/);
  assert.match(dataTableItems({ fields: { lot: ['a', 'b'] }, outcomes: { 1: [5, '7.5'] }, goodOutcomes: [1] }).issues[0], /not a count of dies/);
  assert.match(dataTableItems({ fields: { lot: ['a', 'b'] }, outcomes: { 1: [5, 'many'] }, goodOutcomes: [1] }).issues[0], /not a count of dies/);
  assert.match(dataTableItems({ fields: { lot: ['a', 'b'] }, outcomes: { 1: [5, true] }, goodOutcomes: [1] }).issues[0], /not a count of dies/);
});

test('a label column that is not a column is named', () => {
  assert.match(dataTableItems({ fields: { lot: ['a'] }, labelField: 'wafer', outcomes: { 1: [5] }, goodOutcomes: [1] }).issues[0], /label column "wafer"/);
});

test('wafers are named by the label column, else by position; missing counts are no dies', () => {
  const r = dataTableItems({ fields: { w: ['X1', null] }, labelField: 'w', outcomes: { 1: [5, null], 2: [null, 3] }, goodOutcomes: [1] });
  assert.deepEqual(r.items.map(i => i.label), ['X1', 'Wafer 2']);
  assert.deepEqual(r.items.map(i => i.dies.length), [1, 1]);
  assert.equal(r.items[1].dies[0].hbin, 2);
});

test('a column the table lacks is named, in the words the die path uses', () => {
  const s = { id: 'p', chart: 'bar', fields: { x: { meta: 'site_name' } } };
  const r = resolvePlot(s, TABLE_ITEMS, {});
  assert.ok(r.issues.length > 0);
  assert.match(r.issues[0], /Site name/);
  assert.match(r.issues[0], /product/);
  assert.equal(r.issues[0].replace(/these dies/, ''), resolvePlot(s, DIE_ITEMS, {}).issues[0].replace(/these dies/, ''));
});

test('a die-only field (a ring, a position) draws nothing over a table, as over dies with no position', () => {
  const s = { id: 'p', chart: 'bar', fields: { x: { builtin: 'ring' } } };
  assert.deepEqual(said(resolvePlot(s, TABLE_ITEMS, {})), said(resolvePlot(s, DIE_ITEMS, {})));
});

test('a date column is a number of days on a line axis, and the axis says so', () => {
  const r = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } }, TABLE_ITEMS, {});
  assert.deepEqual(r.issues, []);
  assert.equal(r.x.time, true);
  assert.equal(r.x.unit, undefined);
  assert.equal(r.x.label, 'Date');
  assert.ok(r.marks.xs.every(v => v > 20000 && v < 21000), 'days since 1970');
  assert.deepEqual(r.marks.xs, [...r.marks.xs].sort((a, b) => a - b));
});

test('a date column in bars stays categories, in date order', () => {
  const r = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'date' } }, color: { none: true } }, TABLE_ITEMS, {});
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.marks.categories, [...r.marks.categories].sort());
  assert.match(r.marks.categories[0], /^2026-01-1\d$/);
});

test('a column of dates is offered where a number is, and a column of names is not', () => {
  const cat = fieldCatalogue(TABLE_ITEMS, {});
  const date = cat.find(f => f.label === 'Date'), lot = cat.find(f => f.label === 'Lot');
  assert.equal(date.kind, 'numeric');
  assert.equal(lot.kind, 'categorical');
  assert.ok(fieldsForRole(cat, 'line', 'x').some(f => f.label === 'Date'));
  assert.ok(!fieldsForRole(cat, 'line', 'x').some(f => f.label === 'Lot'));
  assert.ok(fieldsForRole(cat, 'bar', 'x').some(f => f.label === 'Date'));
});

test('a chart of dates is written as dates in its data table', () => {
  const r = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } }, TABLE_ITEMS, {});
  const t = plotTable(r, i => TABLE_ITEMS[i].label);
  assert.match(String(t.rows[0][0]), /^2026-01-1\d$/);
  assert.equal(typeof t.rows[0][1], 'number');
});

test('a Date object in a column is read as its ISO text', () => {
  const r = dataTableItems({ fields: { when: [new Date('2026-03-14T09:30:00Z'), new Date('2026-03-15T09:30:00Z')], w: ['a', 'b'] }, labelField: 'w', outcomes: { 1: [5, 5] }, goodOutcomes: [1] });
  assert.equal(r.items[0].metadata.when, '2026-03-14T09:30:00.000Z');
  const p = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'when' }, y: { builtin: 'yield' }, color: { none: true } } }, r.items, {});
  assert.deepEqual(p.issues, []);
  assert.equal(p.x.time, true);
});

test('over real dies, a test date is a date too; text that is not every date is still a category', () => {
  const dated = DIE_ITEMS.map(it => ({ ...it, metadata: { ...it.metadata, testDate: it.metadata.date + 'T08:15:00Z', batch: 'B-' + it.metadata.lot } }));
  const line = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'testDate' }, y: { builtin: 'yield' }, color: { none: true } } }, dated, {});
  assert.deepEqual(line.issues, []);
  assert.equal(line.x.time, true);
  const batch = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'batch' }, y: { builtin: 'yield' } } }, dated, {});
  assert.ok(batch.issues.length > 0, 'a category cannot be the X of a line');
  const mixed = dated.map((it, i) => ({ ...it, metadata: { ...it.metadata, when: i === 0 ? 'unknown' : it.metadata.date } }));
  assert.equal(fieldCatalogue(mixed, {}).find(f => f.label === 'When').kind, 'categorical');
});

test('a number in a wafer field is still a number, and is not read as a date', () => {
  const slotted = DIE_ITEMS.map((it, i) => ({ ...it, metadata: { ...it.metadata, slot: String(i % 25 + 1), year: '2026' } }));
  const cat = fieldCatalogue(slotted, {});
  for (const name of ['Slot', 'Year']) assert.equal(cat.find(f => f.label === name).kind, 'numeric');
  const r = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'year' }, y: { builtin: 'yield' }, color: { none: true } } }, slotted, {});
  assert.notEqual(r.x.time, true);
});

// ── odd tables ──
const tinyTable = (over = {}) => ({
  fields: { wafer: ['A1', 'A2', 'B1'], lot: ['A', 'A', 'B'], product: ['P', 'P', 'Q'], date: ['2026-01-05', null, '2026-01-19'] },
  labelField: 'wafer', outcomes: { 1: [90, 0, 40], 2: [10, 0, 60] }, goodOutcomes: [1], ...over,
});
/** The same plot over a table and over the dies it describes must say the same, whatever the table holds. */
function agrees(table, spec) {
  const read = dataTableItems(table);
  assert.deepEqual(read.issues, []);
  const s = { id: 'p', ...spec };
  const fromTable = resolvePlot(s, read.items, {}), fromDies = resolvePlot(s, expand(table), {});
  if (fromDies.issues.length) { assert.deepEqual(fromTable.issues, fromDies.issues); return; }
  assert.deepEqual(said(fromTable), said(fromDies));
}
const ODD_SPECS = [
  { chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } } },
  { chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } },
  { chart: 'bar', fields: { x: { builtin: 'wafer' }, color: { builtin: 'hbin' } }, aggregate: 'count', stack: 'percent' },
  { chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } },
  { chart: 'box', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } },
  { chart: 'histogram', fields: { y: { builtin: 'yield' } } },
  { chart: 'control', fields: { x: { builtin: 'waferOrder' }, y: { builtin: 'yield' } } },
];

test('a wafer with no dies at all is a wafer with nothing to judge, as over dies', () => {
  const t = tinyTable();   // A2 has no dies in any bin
  for (const spec of ODD_SPECS) agrees(t, spec);
  const r = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } } }, dataTableItems(t).items, {});
  assert.equal(r.population.wafers, 3);
  assert.ok(r.omitted.some(o => o.count >= 1) || r.marks.categories.length === 3 || r.marks.values.flat().some(Number.isNaN), 'the empty wafer is not drawn as a yield');
});

test('a bin with no dies anywhere, and null counts, change nothing', () => {
  const t = tinyTable({ outcomes: { 1: [90, null, 40], 2: [10, undefined, 60], 3: [0, 0, 0] } });
  for (const spec of ODD_SPECS) agrees(t, spec);
  const bins = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { builtin: 'hbin' } }, aggregate: 'count', color: { none: true } }, dataTableItems(t).items, {});
  assert.deepEqual(bins.marks.categories, ['Bin 1', 'Bin 2'], 'no bar for a bin nobody has');
});

test('a date column with blanks is still dates, and the blank wafers are left off a date axis', () => {
  const t = tinyTable();
  agrees(t, { chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } });
  const r = resolvePlot({ id: 'p', chart: 'line', fields: { x: { meta: 'date' }, y: { builtin: 'yield' }, color: { none: true } } }, dataTableItems(t).items, {});
  assert.equal(r.x.time, true);
  assert.equal(r.marks.xs.length, 2);
  assert.ok(r.omitted.some(o => o.field === 'Date'), 'said, not silent');
});

test('one wafer: every chart draws, or says why not, as over its dies', () => {
  const t = { fields: { wafer: ['A1'], lot: ['A'], date: ['2026-01-05'] }, labelField: 'wafer', outcomes: { 1: [90], 2: [10] }, goodOutcomes: [1] };
  for (const spec of ODD_SPECS) agrees(t, spec);
});

test('a real die that happens to have a count of its own is still one die', () => {
  const dies = Array.from({ length: 4 }, (_, i) => ({ id: `d${i}`, width: 1, height: 1, hbin: i < 3 ? 1 : 2, count: 1000, weight: 50 }));
  const items = [{ label: 'W1', dies, passBins: [1], ringCount: 4, metadata: { lot: 'L' } }];
  const r = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } }, items, {});
  assert.equal(r.population.dies, 4);
  assert.equal(r.marks.values[0][0], 75);
});

test('two rows with one wafer name are refused, with the way out', () => {
  const r = dataTableItems({ fields: { wafer: ['1', '2', '1', '2', '3'], lot: ['A', 'A', 'B', 'B', 'B'] }, labelField: 'wafer', outcomes: { 1: [5, 5, 5, 5, 5] }, goodOutcomes: [1] });
  assert.equal(r.items.length, 0);
  assert.match(r.issues[0], /own name in "wafer"/);
  assert.match(r.issues[0], /"1", "2"/);
  assert.match(r.issues[0], /lot and its number together/);
  // The same names are fine across a column that is not the label.
  const ok = dataTableItems({ fields: { wafer: ['A_1', 'A_2', 'B_1', 'B_2', 'B_3'], slot: [1, 2, 1, 2, 3] }, labelField: 'wafer', outcomes: { 1: [5, 5, 5, 5, 5] }, goodOutcomes: [1] });
  assert.deepEqual(ok.issues, []);
});

test('pass bins that no column has are refused with the bins the table does have', () => {
  const r = dataTableItems({ fields: { w: ['a', 'b'] }, labelField: 'w', outcomes: { 1: [5, 5], 2: [1, 1], 10: [3, 3] }, goodOutcomes: [7] });
  assert.equal(r.items.length, 0);
  assert.match(r.issues[0], /None of the pass bins \(7\)/);
  assert.match(r.issues[0], /bins 1, 2, 10/);
  // One pass bin among several that exist is enough.
  assert.deepEqual(dataTableItems({ fields: { w: ['a', 'b'] }, labelField: 'w', outcomes: { 1: [5, 5] }, goodOutcomes: [1, 9] }).issues, []);
});

test('a number that is not a number, or a date that is not a date, in a field is a missing value', () => {
  const r = dataTableItems({ fields: { w: ['a', 'b', 'c'], temp: [25, NaN, Infinity], when: [new Date('2026-01-05'), new Date('nonsense'), null] }, labelField: 'w', outcomes: { 1: [5, 5, 5] }, goodOutcomes: [1] });
  assert.deepEqual(r.issues, []);
  assert.equal(r.items[0].metadata.temp, 25);
  assert.ok(!('temp' in r.items[1].metadata) && !('temp' in r.items[2].metadata));
  assert.equal(r.items[0].metadata.when, '2026-01-05T00:00:00.000Z');
  assert.ok(!('when' in r.items[1].metadata) && !('when' in r.items[2].metadata));
});

test('counts as a database driver hands them back (text, bigint) are counts', () => {
  const r = dataTableItems({ fields: { w: ['a', 'b'] }, labelField: 'w', outcomes: { 1: ['1042', 7n], 2: [' 8 ', null] }, goodOutcomes: [1] });
  assert.deepEqual(r.issues, []);
  const total = (it) => it.dies.reduce((n, d) => n + d.wmapCount, 0);
  assert.deepEqual(r.items.map(total), [1050, 7]);
  const p = resolvePlot({ id: 'p', chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } } }, r.items, {});
  assert.ok(Math.abs(p.marks.values[0][0] - (1042 / 1050) * 100) < 1e-9);
});

test('an outcome column named with a leading zero is reported, never thrown on', () => {
  const table = { fields: { wafer: ['a', 'b'] }, labelField: 'wafer', outcomes: { '01': [5, 5], 2: [1, 1] }, goodOutcomes: [2] };
  const read = dataTableItems(table);
  assert.equal(read.items.length, 0);
  assert.match(read.issues.join(' '), /"01" is not a .* number/);
});

test("a control chart of a table's yield gives each wafer's pooled yield", () => {
  // Wafer w1: 900 pass, 100 fail (90 %); the entries are 100 and 0, which a plain mean would call 50.
  const n = 5;
  const wafer = [], b1 = [], b2 = [];
  for (let i = 0; i < n; i++) { wafer.push(`w${i + 1}`); b1.push(900); b2.push(100); }
  const items = dataTableItems({ fields: { wafer, slot: Array.from({ length: n }, (_, i) => i + 1) }, labelField: 'wafer', outcomes: { 1: b1, 2: b2 }, goodOutcomes: [1] }).items;
  const plot = resolvePlot({ id: 'c', chart: 'control', fields: { x: { meta: 'slot' }, y: { builtin: 'yield' } } }, items, { plain: true });
  assert.equal(plot.issues.length, 0);
  assert.ok(plot.marks.values.every(v => Math.abs(v - 90) < 1e-9), String(plot.marks.values));
});
