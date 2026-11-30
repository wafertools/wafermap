// A drilldown opens on exactly what the clicked mark counted. For every chart type and field, the dies a mark's menu opens
// on are taken, and the mark's own value is worked out again from them: a bar of yield from their passing and tested dies,
// a bar of Passing dies by counting them, a mean from their readings. If the drilldown held other dies (every die of the
// mark's wafers, say), the number would differ from the one the reader clicked.

import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlot, passFailOf } from '../dist/packages/stats/plotData.js';
import { sourceFromPoints } from '../dist/packages/canvas-adapter/plotItems.js';
import { awkwardLot, DEFS } from './fixtures/awkwardLot.mjs';

const items = awkwardLot();
const ctx = { testDefs: DEFS };
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const val = (d) => { const v = d.testValues?.[1]; return typeof v === 'number' && Number.isFinite(v) ? v : undefined; };

/** The mark's value worked out again from the dies its drilldown opens on, per wafer. */
function recompute(spec, level, picked) {
  const y = spec.fields.y;
  const yb = y && 'builtin' in y ? y.builtin : undefined;
  const pf = (it) => { const pass = new Set(it.passBins); return it.dies.map(d => passFailOf(d, pass)); };
  if (!y) return level === 'die' ? picked.reduce((n, it) => n + it.dies.length, 0) : picked.length;
  if (yb === 'passDies' || yb === 'failDies') return picked.reduce((n, it) => n + pf(it).filter(v => v === (yb === 'passDies' ? 'Pass' : 'Fail')).length, 0);
  if (yb === 'yield') {
    let pass = 0, tested = 0;
    for (const it of picked) for (const v of pf(it)) if (v !== undefined) { tested++; if (v === 'Pass') pass++; }
    return 100 * pass / tested;
  }
  // Per wafer, the mean of its die count; split by a die field (a ring, a bin), the dies of the ring added up.
  if (yb === 'dieCount') return level === 'die' ? picked.reduce((n, it) => n + it.dies.length, 0) : mean(picked.map(it => it.dies.length));
  if (y && 'test' in y) {
    if (level === 'die') return mean(picked.flatMap(it => it.dies.map(val).filter(v => v !== undefined)));
    return mean(picked.map(it => mean(it.dies.map(val).filter(v => v !== undefined))));
  }
  throw new Error(`no reference for ${JSON.stringify(y)}`);
}

/** Every mark of a resolved plot with the units behind it and the value it shows. */
function marksOf(r) {
  const m = r.marks;
  const out = [];
  if (m.type === 'bar') m.cellUnits.forEach((row, g) => row.forEach((units, c) => { if (units.length) out.push({ name: `${m.categories[c]}/${r.groups[g]}`, units, value: m.values[g][c], unit: m.unit }); }));
  if (m.type === 'line') m.cellUnits.forEach((row, g) => row.forEach((units, x) => { if (units.length) out.push({ name: `x=${m.xs[x]}/${r.groups[g]}`, units, value: m.values[g][x], unit: m.unit }); }));
  if (m.type === 'heatmap') m.cellUnits.forEach((row, ri) => row.forEach((units, ci) => { if (units.length) out.push({ name: `${m.rows[ri]}/${m.cols[ci]}`, units, value: m.values[ri][ci], unit: m.unit }); }));
  return out;
}

const X = [{ meta: 'split' }, { builtin: 'wafer' }, { builtin: 'ring' }, { builtin: 'hbin' }, { builtin: 'passFail' }];
const Y = [undefined, { builtin: 'yield' }, { builtin: 'passDies' }, { builtin: 'failDies' }, { test: 1 }, { builtin: 'dieCount' }];
const FILTERS = [undefined, { conditions: [{ field: { builtin: 'ring' }, values: ['Ring 1', 'Ring 2'] }] }];

const specs = [];
for (const where of FILTERS) {
  for (const x of X) for (const y of Y) specs.push({ id: 'b', chart: 'bar', fields: { x, ...(y ? { y } : {}), color: { none: true } }, ...(where ? { where } : {}) });
  for (const y of Y.slice(1)) specs.push({ id: 'l', chart: 'line', fields: { x: { builtin: 'waferOrder' }, y, color: { none: true } }, ...(where ? { where } : {}) });
  for (const y of [{ builtin: 'yield' }, { test: 1 }]) specs.push({ id: 'h', chart: 'heatmap', fields: { x: { builtin: 'wafer' }, rows: { builtin: 'ring' }, y }, ...(where ? { where } : {}) });
}

test('every mark\'s drilldown holds the dies the mark counted: its value comes out the same from them', () => {
  let checked = 0;
  const wrong = [];
  for (const spec of specs) {
    const r = resolvePlot(spec, items, ctx);
    if (r.issues.length || !r.marks) continue;
    for (const mark of marksOf(r)) {
      if (!Number.isFinite(mark.value)) continue;
      const source = sourceFromPoints(mark.units.map(u => ({ x: 0, y: 0, group: 0, ...mark.unit(u) })), items, DEFS);
      const again = recompute(spec, r.level, source.items);
      checked++;
      if (Math.abs(again - mark.value) > 1e-9 * Math.max(1, Math.abs(mark.value))) {
        wrong.push(`${spec.chart} x=${JSON.stringify(spec.fields.x)} y=${JSON.stringify(spec.fields.y ?? null)}${spec.where ? ' (filtered)' : ''} ${mark.name}: shows ${mark.value}, its drilldown gives ${again}`);
      }
    }
  }
  assert.ok(checked > 200, `checked ${checked} marks`);
  assert.deepEqual(wrong, [], `${wrong.length} marks whose drilldown is not what they counted:\n${wrong.slice(0, 15).join('\n')}`);
});
