/** The one reading of a lot that the gallery, the Summary panel, Insights and the reports share (packages/stats/lotModel.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LotModel } from '../dist/packages/stats/lotModel.js';

const die = (x, hbin) => ({ x, y: 0, i: x, j: 0, hbin });
const item = (o = {}) => ({ wafer: { metadata: o.id ? { waferId: o.id } : undefined }, dies: [die(0, 1), die(1, 2)], passBins: [1], ringCount: 4, ...o });

test('a wafer missing from the list keeps the others at their places', () => {
  const lot = new LotModel([item({ id: 'W01' }), null, item()]);
  assert.deepEqual(lot.wafers.map(w => [w.index, w.label, w.identity]), [[0, 'W01', 'W01'], [2, 'Wafer 3 (no ID)', undefined]]);
  assert.equal(lot.dies.length, 4);
  assert.deepEqual(lot.passBins, [1], 'the shared pass bins are those of the wafers present');
});

test('pass bins are shared only when every wafer has the same', () => {
  assert.equal(new LotModel([item(), item({ passBins: [1, 2] })]).passBins, undefined);
  assert.equal(new LotModel([]).passBins, undefined);
  assert.deepEqual(new LotModel([item({ passBins: undefined })], { passBins: [3] }).passBins, [3]);
  assert.throws(() => new LotModel([item({ passBins: undefined })]).passBins);
});

test('no definitions is undefined; definitions the wafers disagree on are an empty list', () => {
  const def = (name, unit) => [{ testNumber: 1, name, unit }];
  assert.equal(new LotModel([item(), item({ testDefs: [] })]).testDefs, undefined);
  assert.deepEqual(new LotModel([item({ testDefs: def('Idd', 'A') }), item({ testDefs: def('Vth', 'V') })]).testDefs, []);
  assert.equal(new LotModel([item({ testDefs: def('Idd', 'A') }), item()]).testDefs.length, 1);
  assert.equal(new LotModel([item()]).hbinDefs, undefined);
  assert.deepEqual(new LotModel([item({ hbinDefs: [{ bin: 1, name: 'Pass' }] }), item({ hbinDefs: [{ bin: 1, name: 'Good' }, { bin: 2, name: 'Leak' }] })]).hbinDefs,
    [{ bin: 1, name: 'Pass' }, { bin: 2, name: 'Leak' }]);
});

test('the lot ring count is the caller\'s own, else the first wafer\'s, and never a default', () => {
  assert.equal(new LotModel([null, item({ ringCount: 5 }), item()]).ringCount, 5);
  assert.equal(new LotModel([item({ ringCount: 5 })], { ringCount: 3 }).ringCount, 3);
  assert.throws(() => new LotModel([]).ringCount);
});
