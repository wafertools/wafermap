// A lot's regional finding is about the lot: wafers that each lean their own way are not evidence of a fault they share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap, analyzeWaferMap, analyzeWaferLot } from '../dist/index.js';
import { buildSynthesis } from '../dist/packages/stats/synthesis.js';
import { seededRandom } from '../dist/packages/stats/math.js';

const R = 11;
const SITES = [];
for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) if (x * x + y * y <= (R + 0.3) ** 2) SITES.push([x, y]);
const testDefs = n => Array.from({ length: n }, (_, i) => ({ testNumber: i + 1, name: `T${i + 1}`, testType: 'P' }));

function source(seed) {
  const rnd = seededRandom(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const wafer = (die, tests = 1) => buildWaferMap({
    results: SITES.map(([x, y]) => ({ x, y, hbin: 1, ...die(x / R, y / R) })), passBins: [1], testDefs: testDefs(tests) });
  return { rnd, normal, wafer };
}
const regional = lot => lot.findings.filter(f => f.stats.method === 'stouffer-z');
const analyse = wafers => analyzeWaferLot(wafers, { enableTestValueAnalysis: true });

test('gradients that point their own way on each wafer are rarely a finding about the lot', () => {
  let found = 0;
  for (let i = 0; i < 40; i++) {
    const { rnd, normal, wafer } = source(100 + i);
    const lot = analyse(Array.from({ length: 5 }, () => {
      const a = rnd() * 2 * Math.PI;
      return wafer((x, y) => ({ testValues: { 1: normal() + 0.7 * (x * Math.cos(a) + y * Math.sin(a)) } }));
    }));
    if (regional(lot).length) found++;
  }
  assert.ok(found <= 4, `${found} of 40 lots`);
});

test('a fault every wafer shares is found, also when its size varies or each wafer leans as well', () => {
  let found = 0;
  for (let i = 0; i < 12; i++) {
    const { rnd, normal, wafer } = source(200 + i);
    const lot = analyse(Array.from({ length: 5 }, () => {
      const a = rnd() * 2 * Math.PI, loss = 0.2 + 0.04 * normal();
      return wafer((x, y) => ({ hbin: rnd() < 0.15 + 0.08 * (x * Math.cos(a) + y * Math.sin(a)) + (Math.hypot(x, y) > 0.8 ? loss : 0) ? 2 : 1 }));
    }));
    if (regional(lot).some(f => /edge/.test(f.comparison.left))) found++;
  }
  assert.ok(found >= 11, `${found} of 12 lots`);
});

test('a strong fault on two wafers of four is still listed, by its wafers when the lot does not share it', () => {
  for (let i = 0; i < 6; i++) {
    const { rnd, wafer } = source(300 + i);
    const lot = analyse([0.3, 0.3, 0, 0].map(loss => wafer((x, y) => ({ hbin: rnd() < 0.05 + (x > 0 && y > 0 ? loss : 0) ? 2 : 1 }))));
    const s = buildSynthesis(lot, { passBins: [1] });
    const listed = [...s.items, ...(s.also?.items ?? []), ...(s.small ?? [])];
    assert.ok(listed.some(it => /NE|Sectors? E|Sector N/.test(it.brief)), listed.map(it => it.brief).join(' | '));
  }
});

test('twenty tests with nothing wrong on a wafer give a region about as often as the significance level says', () => {
  let found = 0;
  const N = 60;
  for (let i = 0; i < N; i++) {
    const { normal, wafer } = source(400 + i);
    const map = wafer(() => ({ testValues: Object.fromEntries(testDefs(20).map(t => [t.testNumber, normal()])) }), 20);
    if (analyzeWaferMap(map, { enableTestValueAnalysis: true }).findings.some(f => f.variable.kind === 'test')) found++;
  }
  assert.ok(found <= 7, `${found} of ${N} wafers`);
});

test('one bad wafer of a large lot is Medium at least; a small shortfall keeps its share of the lot', () => {
  const importance = points => {
    const { rnd, wafer } = source(500);
    const lot = analyse(Array.from({ length: 25 }, (_, w) => wafer(() => ({ hbin: rnd() < 0.1 + (w === 3 ? points : 0) ? 2 : 1 }))));
    const s = buildSynthesis(lot, { passBins: [1] });
    return [...s.items, ...(s.also?.items ?? []), ...(s.small ?? [])].find(it => it.category === 'wafers' && /Wafer 4\b/.test(it.subject) && /yield/.test(it.brief))?.impact;
  };
  assert.equal(importance(0.24), 'medium');
  assert.equal(importance(0.08), 'low');
  assert.equal(importance(0.9), 'medium');
});
