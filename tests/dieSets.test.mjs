/** The die sets a synthesis compares its findings by (packages/stats/dieSets.ts), against plain sets of keys. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DieSets, sharedDies } from '../dist/packages/stats/dieSets.js';

const finding = highlight => ({ highlight });
const keysOf = f => new Set('dieKeysByWafer' in f.highlight
  ? Object.entries(f.highlight.dieKeysByWafer).flatMap(([w, list]) => list.map(k => `${w}:${k}`)) : f.highlight.dieKeys ?? []);

test('sizes, shared dies and unions agree with sets of keys', () => {
  let seed = 5;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const list = () => Array.from({ length: Math.floor(rnd() * 80) }, () => `${Math.floor(rnd() * 12) - 6},${Math.floor(rnd() * 12) - 6}`);
  const findings = Array.from({ length: 40 }, (_, i) => finding(i % 4 === 0
    ? { kind: 'die-set', dieKeys: list() }
    : { kind: 'lot', dieKeysByWafer: Object.fromEntries([0, 1, 2, 10].filter(() => rnd() < 0.6).map(w => [w, list()])) }));
  const sets = new DieSets();
  for (const a of findings) {
    assert.equal(sets.ofFinding(a).size, keysOf(a).size);
    for (const b of findings) {
      const shared = [...keysOf(a)].filter(k => keysOf(b).has(k)).length;
      assert.equal(sharedDies(sets.ofFinding(a), sets.ofFinding(b)), shared);
      assert.equal(sets.union([sets.ofFinding(a), sets.ofFinding(b)]).size, keysOf(a).size + keysOf(b).size - shared);
    }
  }
});

test('a die named without a wafer is not the die at that position on a wafer', () => {
  const sets = new DieSets();
  const own = sets.ofFinding(finding({ kind: 'die-set', dieKeys: ['1,1'] }));
  const lot = sets.ofFinding(finding({ kind: 'lot', dieKeysByWafer: { 0: ['1,1'] } }));
  assert.equal(sharedDies(own, lot), 0);
});

test('a finding without dies is an empty set', () => {
  assert.equal(new DieSets().ofFinding(finding({ kind: 'none' })).size, 0);
  assert.equal(new DieSets().ofFinding({}).size, 0);
});
