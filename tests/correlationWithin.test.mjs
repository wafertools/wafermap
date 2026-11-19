// The correlation within groups (stats/correlation.ts demeanWithinGroups): each group's mean taken off every test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCorrelationMatrix, demeanWithinGroups, groupMeans, filterCorrelationMatrix } from '../dist/packages/stats/correlation.js';

const DEFS = [{ testNumber: 1, name: 'A', unit: 'V' }, { testNumber: 2, name: 'B', unit: 'V' }];
/** A group centred on (ca, cb): the two tests are independent noise around it (a fixed, uncorrelated pattern). */
const group = (ca, cb) => Array.from({ length: 24 }, (_, k) => ({ x: k, y: 0, hbin: 1, testValues: { 1: ca + (k % 4) / 10, 2: cb + (Math.floor(k / 4) % 6) / 10 } }));
const slow = group(0, 0), fast = group(5, 5);
const r = m => m.cells.find(c => c.xIndex !== c.yIndex)?.r;

test('two groups that differ on both tests correlate when pooled and not within the groups', () => {
  assert.ok(r(buildCorrelationMatrix([...slow, ...fast], DEFS)) > 0.9, 'pooled: the difference between groups reads as a relationship');
  const within = demeanWithinGroups([slow, fast], DEFS);
  assert.equal(within.length, 48);
  assert.ok(Math.abs(r(buildCorrelationMatrix(within, DEFS))) < 0.1, 'within: nothing is left of it');
});

test('each group\'s mean is taken off, so every group is centred on zero', () => {
  const within = demeanWithinGroups([slow, fast], DEFS);
  for (const part of [within.slice(0, 24), within.slice(24)]) {
    const mean = part.reduce((a, d) => a + d.testValues[1], 0) / part.length;
    assert.ok(Math.abs(mean) < 1e-9);
  }
});

test('between wafers is one row per wafer, its mean of each test, so wafers that move together correlate', () => {
  const wafers = [0, 1, 2, 3, 4].map(c => group(c, c * 2));
  const means = groupMeans(wafers, DEFS);
  assert.equal(means.length, 5);
  assert.ok(Math.abs(means[2].testValues[1] - (2 + 0.15)) < 1e-9, 'the mean of the wafer\'s values');
  assert.ok(r(buildCorrelationMatrix(means, DEFS)) > 0.99);
});

test('the matrix sits correlated tests side by side', () => {
  // Two pairs, (1,3) and (2,4), each strongly correlated within, independent between: in test-number order they interleave.
  const defs = [1, 2, 3, 4].map(n => ({ testNumber: n, name: `T${n}`, unit: 'V' }));
  const dies = Array.from({ length: 60 }, (_, k) => {
    const a = Math.sin(k * 1.3), b = Math.cos(k * 0.7);
    return { x: k, y: 0, hbin: 1, testValues: { 1: a, 3: a + 0.05 * Math.sin(k * 5.1), 2: b, 4: b + 0.05 * Math.cos(k * 4.3) } };
  });
  const { matrix } = filterCorrelationMatrix(buildCorrelationMatrix(dies, defs), { minTests: 4 });
  const order = matrix.tests.map(t => t.testNumber);
  const pos = n => order.indexOf(n);
  assert.equal(Math.abs(pos(1) - pos(3)), 1, order.join());
  assert.equal(Math.abs(pos(2) - pos(4)), 1, order.join());
});
