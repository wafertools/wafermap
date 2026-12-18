// dieNumber: the record's place in its wafer's input, counting from 1, stamped before retests are merged.
import test from 'node:test';
import assert from 'node:assert/strict';

const { buildWaferMap, getDieKey, hasPosition } = await import('../dist/index.js');

const build = (results, extra = {}) => buildWaferMap({ results, waferConfig: { diameter: 80 }, dieConfig: { width: 10, height: 10 }, passBins: [1], ...extra });
const unpositioned = (r) => r.dies.filter(d => !hasPosition(d));

test('every record is numbered from 1 in input order, positioned or not', () => {
  const r = build([{ x: 0, y: 0, hbin: 1 }, { hbin: 2 }, { x: 1, y: 0, hbin: 1 }, { hbin: 1 }]);
  const byNumber = r.dies.filter(d => d.dieNumber !== undefined).sort((a, b) => a.dieNumber - b.dieNumber);
  assert.deepEqual(byNumber.map(d => d.dieNumber), [1, 2, 3, 4]);
  assert.deepEqual(unpositioned(r).map(d => d.dieNumber).sort(), [2, 4]);
});

// Part IDs merge records only when no one of them covers over a fifth of the unpositioned records (a default is not an
// identifier), so these wafers have ten: nine distinct IDs and the first one again.
const tenRecords = () => [...Array.from({ length: 9 }, (_, k) => ({ hbin: k === 4 ? 2 : 1, partId: `p${k + 1}` })), { hbin: 1, partId: 'p1' }];

test('an unpositioned die is named by its number, whatever the retest policy', () => {
  for (const retestPolicy of ['last', 'first', 'best', 'worst']) {
    const r = build(tenRecords(), { retestPolicy });
    for (const d of unpositioned(r)) assert.equal(d.id, `unpositioned_${d.dieNumber}`, retestPolicy);
  }
  // p1 is recorded twice (records 1 and 10): the merged die keeps the number of the record that won.
  const numbers = (retestPolicy) => unpositioned(build(tenRecords(), { retestPolicy })).map(d => d.dieNumber).sort((a, b) => a - b);
  assert.deepEqual(numbers('last'), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(numbers('first'), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('a record keeps its id when another record is merged away', () => {
  const idOfBin2 = (retestPolicy) => getDieKey(unpositioned(build(tenRecords(), { retestPolicy })).find(d => d.hbin === 2));
  assert.equal(idOfBin2('last'), 'id:unpositioned_5');
  assert.equal(idOfBin2('first'), 'id:unpositioned_5');
});

test('a number the host supplies is kept; duplicate host numbers fall back to the list place', () => {
  const kept = build([{ hbin: 1, dieNumber: 40 }, { hbin: 1, dieNumber: 41 }]);
  assert.deepEqual(unpositioned(kept).map(d => d.id).sort(), ['unpositioned_40', 'unpositioned_41']);
  const dup = build([{ hbin: 1, dieNumber: 5 }, { hbin: 1, dieNumber: 5 }]);
  assert.deepEqual(unpositioned(dup).map(d => d.id).sort(), ['unpositioned_0', 'unpositioned_1']);
});

test('two wafers number their own records from 1', () => {
  const a = build([{ hbin: 1 }, { hbin: 1 }]), b = build([{ hbin: 1 }, { hbin: 1 }, { hbin: 1 }]);
  assert.deepEqual(unpositioned(a).map(d => d.dieNumber).sort(), [1, 2]);
  assert.deepEqual(unpositioned(b).map(d => d.dieNumber).sort(), [1, 2, 3]);
});

test('columns are numbered the way rows are', () => {
  const r = buildWaferMap({
    results: { count: 3, x: Int16Array.from([0, -32768, -32768]), y: Int16Array.from([0, -32768, -32768]), hbin: Uint16Array.from([1, 2, 1]) },
    waferConfig: { diameter: 80 }, dieConfig: { width: 10, height: 10 }, passBins: [1],
  });
  assert.deepEqual(r.dies.filter(d => d.dieNumber !== undefined).map(d => d.dieNumber).sort(), [1, 2, 3]);
});

test('a lot stack has no records, so its dies carry no number', () => {
  const wafers = [[{ x: 0, y: 0, hbin: 1 }, { x: 1, y: 0, hbin: 1 }], [{ x: 0, y: 0, hbin: 1 }, { x: 1, y: 0, hbin: 2 }]];
  const r = buildWaferMap({ lotStack: { results: wafers, method: 'mode' }, waferConfig: { diameter: 80 }, dieConfig: { width: 10, height: 10 }, passBins: [1] });
  assert.ok(r.dies.every(d => d.dieNumber === undefined));
});
