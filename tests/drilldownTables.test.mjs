// A click on a count opens exactly the dies it counts, for every count outside the charts: a map or gallery legend
// entry, a ring or quadrant of the yield diagram, and each cell of the Overview's tables (tests behind each bin, tests
// outside limits, test fail rate by site). Each count is taken as shown, and the dies its click rule picks are counted
// again, on the awkward lot (fixtures/awkwardLot.mjs). These check each rule on its own; clickableCounts.test.mjs drives
// the views and checks what a click on each figure really opens.

import test from 'node:test';
import assert from 'node:assert/strict';
import { withView } from './fixtures/withView.mjs';
import { sourceFromBins } from '../dist/packages/canvas-adapter/plotItems.js';
import { testsBehindBins, testsOutsideLimits, siteFailRates, behindBinsRule, outsideLimitsRule, siteRule } from '../dist/packages/stats/overview.js';
import { buildRegionYieldData, buildRingRegions, buildQuadrantRegions, diesInRegion } from '../dist/packages/stats/regions.js';
import { buildTestPassRateData, dieFailsTest } from '../dist/packages/stats/testPassRate.js';
import { awkwardLot, DEFS } from './fixtures/awkwardLot.mjs';

const items = awkwardLot();
/** The dies of the lot a table rule picks, each judged under its own wafer's pass bins. */
const ruleCount = (rule) => items.reduce((n, it) => { const pass = new Set(it.passBins); return n + it.dies.filter(d => rule(d, pass)).length; }, 0);

test('the fixture has the cases the rules can miss', () => {
  const dies = items.flatMap(it => it.dies);
  assert.ok(dies.some(d => d.edgeExcluded && d.hbin !== undefined), 'binned dies in the edge exclusion zone');
  assert.ok(dies.some(d => d.edgeExcluded && (d.testValues[1] < 0.2 || d.testValues[1] > 0.8)), 'dies outside the limits in the edge exclusion zone');
  assert.ok(dies.some(d => d.edgeExcluded && d.hbin !== 1 && d.hbin !== undefined), 'fail-bin dies in the edge exclusion zone');
  assert.ok(dies.some(d => !d.edgeExcluded && d.hbin === undefined), 'eligible dies with no bin');
});

test('a legend entry opens the dies its count states, on a map and across a gallery', () => {
  for (const it of items) {
    const counts = withView(it, { plotMode: 'hardBin' }).view.binCounts;
    assert.ok(counts.size > 2);
    for (const [bin, n] of counts) {
      const source = sourceFromBins([{ label: it.label, dies: it.dies, wafer: it.wafer, passBins: it.passBins, ringCount: it.ringCount }], 'hard', [bin], DEFS);
      assert.equal(source.items[0].dies.length, n, `${it.label} bin ${bin}`);
    }
  }
});

test('a ring or quadrant of the yield diagram opens the dies its n counts', () => {
  for (const builder of [buildRingRegions, buildQuadrantRegions]) {
    const rows = buildRegionYieldData(items.map(it => [...it.dies]), items.map(it => it.wafer), 4, wi => items[wi].passBins, builder);
    assert.ok(rows.length >= 4);
    for (const row of rows) {
      const n = items.reduce((s, it) => s + diesInRegion(it.dies, it.wafer, 4, row.key, builder).length, 0);
      assert.equal(n, row.n, row.label);
    }
  }
});

test('Tests behind each bin: each cell and each row total opens the dies it counts', () => {
  const behind = testsBehindBins(items, DEFS);
  assert.ok(behind && behind.rows.length >= 2 && behind.bins.length >= 2);
  // The row total is every fail bin's dies, not only the columns shown.
  const allFailBins = (r) => r.counts.reduce((a, b) => a + b, 0);
  for (const r of behind.rows) {
    r.counts.forEach((n, k) => assert.equal(ruleCount(behindBinsRule(behind.field, r.test, behind.bins[k])), n, `${r.test.def.name} bin ${behind.bins[k]}`));
    assert.equal(ruleCount(behindBinsRule(behind.field, r.test)), r.total, `${r.test.def.name} total`);
    assert.ok(r.total >= allFailBins(r));
  }
});

test('Parametric tests outside limits: a row opens the dies below and above the limits', () => {
  const rows = testsOutsideLimits(items, DEFS);
  assert.ok(rows.length >= 2);
  for (const r of rows) assert.equal(ruleCount(outsideLimitsRule(r.def)), r.low + r.high, r.def.name);
});

test('Parametric tests outside limits counts the dies its test\'s spec yield counts', () => {
  const pass = buildTestPassRateData([{ key: 'all', items: items.map(it => ({ dies: it.dies })) }], DEFS, 'spec');
  for (const r of testsOutsideLimits(items, DEFS)) {
    assert.equal(r.low + r.high, pass.rows.find(p => p.testNumber === r.def.testNumber).overall.failDies, r.def.name);
  }
});

test('Test fail rate by site: the yield row and each test cell open the dies behind the rate', () => {
  const rates = siteFailRates(items, DEFS);
  assert.ok(rates && rates.sites.length === 4);
  rates.sites.forEach((site, k) => {
    const judged = ruleCount(siteRule(site));
    const passed = items.reduce((n, it) => { const p = new Set(it.passBins); return n + it.dies.filter(d => siteRule(site)(d, p) && p.has(d.hbin)).length; }, 0);
    assert.ok(Math.abs(rates.yields[k] - 100 * passed / judged) < 1e-9, `site ${site} yield`);
    for (const row of rates.rows) {
      assert.ok(Math.abs(row.rates[k] - 100 * ruleCount(siteRule(site, row.test)) / judged) < 1e-9, `${row.test.def.name} at site ${site}`);
    }
  });
});

test('the pass-rate card: a test\'s bar opens the dies it counts as failing', () => {
  for (const kind of ['spec', 'functional']) {
    const data = buildTestPassRateData([{ key: 'all', items: items.map(it => ({ dies: it.dies })) }], DEFS, kind);
    assert.ok(data.rows.length >= 1, kind);
    for (const row of data.rows) {
      const def = DEFS.find(d => d.testNumber === row.testNumber);
      // The rule the card's click uses (insightsTab, the pass-rate card's onSelectPoints).
      const n = items.reduce((s, it) => s + it.dies.filter(d => dieFailsTest(d, def, kind) === true).length, 0);
      assert.equal(n, row.overall.failDies, `${kind} ${def.name}`);
    }
  }
});
