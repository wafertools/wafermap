import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeWaferLot, analyzeWaferMap, buildWaferMap } from '../dist/index.js';
import { outlierWafers } from '../dist/packages/stats/analyzeWaferLot.js';
import { classifyDie } from '../dist/packages/core/classify.js';
import { findingsTableHtml } from '../dist/packages/stats/reportHtml.js';
import { clipDiesToWafer } from '../dist/packages/core/transforms.js';
import { createWafer } from '../dist/packages/core/wafer.js';
import { generateDies } from '../dist/packages/core/dies.js';

function makeBaseDies() {
  const wafer = createWafer({ diameter: 60 });
  const dies = clipDiesToWafer(
    generateDies(wafer, { width: 10, height: 10, gridSize: 2 }),
    wafer,
    { width: 10, height: 10 },
  ).filter((die) => !die.partial);
  return { wafer, dies };
}

test('analyzeWaferMap detects ring-level yield loss', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { ring } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: ring === 3 ? 2 : 1 };
  });

  const result = buildWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    passBins: [1],
    ringCount: 3,
  });

  const summary = analyzeWaferMap(result, {
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
  });

  assert.equal(summary.level, 'wafer');
  assert.equal(summary.hasNotableFindings, true);
  assert.ok(summary.findings.some((finding) =>
    finding.variable.kind === 'yield' &&
    finding.comparison.family === 'ring' &&
    finding.comparison.left === 'Ring 3 (edge)' &&
    finding.effect.direction === 'lower',
  ));
  assert.equal(summary.stats.analyzedDies, enriched.length);
  assert.deepEqual(summary.stats.hardBinsConsidered, [1, 2]);
});

test('a bin found only in one region passes the relative-effect gate, however small its rate', () => {
  // Bin 2 on every 8th edge die (~12%) and nowhere else: below the 20-point
  // absolute gate, and with a zero rate in the rest of the wafer the relative
  // change has no finite ratio — it is the largest there is, not none.
  const wafer = createWafer({ diameter: 200 });
  const dies = clipDiesToWafer(generateDies(wafer, { width: 10, height: 10 }), wafer, { width: 10, height: 10 })
    .filter((die) => !die.partial);
  let edge = 0;
  const enriched = dies.map((die) => {
    const { ring } = classifyDie(die, wafer, { ringCount: 4 });
    return { ...die, hbin: ring === 4 && edge++ % 8 === 0 ? 2 : 1 };
  });
  const summary = analyzeWaferMap(buildWaferMap({ dies: enriched, waferConfig: { diameter: 200 }, passBins: [1] }));
  const finding = summary.findings.find((f) =>
    f.variable.kind === 'hardBin' && f.variable.bin === 2 &&
    f.comparison.left === 'Ring 4 (edge)' && f.effect.direction === 'higher');
  assert.ok(finding, 'an edge-only bin must be reported');
  assert.ok(finding.effect.absoluteDelta < 0.2, 'fixture must sit below the absolute gate');
  assert.equal(finding.effect.relativeDelta, undefined, 'no finite ratio against a zero background');
});

/** A 200 mm wafer of 10 mm dies, each given `hbin`/`sbin`/`testValues` by `assign(die, ring, i)`. */
function edgeFixture(assign, testDefs, diameter = 200) {
  const wafer = createWafer({ diameter });
  const dies = clipDiesToWafer(generateDies(wafer, { width: 10, height: 10 }), wafer, { width: 10, height: 10 })
    .filter((die) => !die.partial)
    .map((die, i) => ({ ...die, ...assign(die, classifyDie(die, wafer, { ringCount: 4 }).ring, i) }));
  return buildWaferMap({ dies, waferConfig: { diameter }, passBins: [1], testDefs });
}

test('a ring is not reported as low in a bin only because the edge is high in it', () => {
  // Bin 2 on a third of the edge and nowhere else: ring 3 matches the core, but
  // compared with "the rest" (which includes the edge) it looked low.
  let edge = 0;
  const summary = analyzeWaferMap(edgeFixture((die, ring) => ({ hbin: ring === 4 && edge++ % 3 === 0 ? 2 : 1 })));
  const bin2 = summary.findings.filter((f) => f.variable.kind === 'hardBin' && f.variable.bin === 2 && f.comparison.family === 'ring');
  assert.ok(bin2.some((f) => f.comparison.left === 'Ring 4 (edge)' && f.effect.direction === 'higher'));
  assert.deepEqual(bin2.filter((f) => f.effect.direction === 'lower').map((f) => f.comparison.left), [],
    'no inner ring may be reported low in bin 2');
  const yieldHigher = summary.findings.filter((f) => f.variable.kind === 'yield' && f.comparison.family === 'ring' && f.effect.direction === 'higher');
  assert.deepEqual(yieldHigher.map((f) => f.comparison.left), [], 'nor high in yield');
});

test('inner rings are not reported low in a test only because the edge is high in it', () => {
  let edge = 0;
  const testDefs = [{ testNumber: 100, name: 'Idd' }];
  const summary = analyzeWaferMap(
    edgeFixture((die, ring) => ({ hbin: 1, testValues: { 100: ring === 4 && edge++ % 8 === 0 ? 2 : 0.5 } }), testDefs),
    { testDefs, enableTestValueAnalysis: true });
  const rings = summary.findings.filter((f) => f.variable.kind === 'test' && f.comparison.family === 'ring');
  assert.ok(rings.some((f) => f.comparison.left === 'Ring 4 (edge)' && f.effect.direction === 'higher'));
  assert.deepEqual(rings.filter((f) => f.effect.direction === 'lower').map((f) => f.comparison.left), []);
});

test('a yield loss is judged by its failure rate, as the bin rate of the same dies is', () => {
  // Failures 1-in-30 inside, 1-in-8 at the edge: a yield drop under the 20-point
  // gate, but a near-quadrupling of failures — the same verdict as the bin finding.
  // A 400 mm wafer, so the rates rest on enough dies to be significant among every
  // comparison the wafer makes (on 277 dies, 13 edge fails is within chance).
  let n = 0;
  const summary = analyzeWaferMap(edgeFixture((die, ring) => ({ hbin: n++ % (ring === 4 ? 8 : 30) === 0 ? 2 : 1 }), undefined, 400));
  const yieldLoss = summary.findings.find((f) => f.variable.kind === 'yield' && f.comparison.left === 'Ring 4 (edge)');
  assert.ok(yieldLoss, 'the edge yield loss must be reported');
  assert.ok(Math.abs(yieldLoss.effect.absoluteDelta) < 0.2, 'fixture must sit below the absolute gate');
  assert.equal(yieldLoss.effect.direction, 'lower');
});

test('the one soft bin every passing die carries is absorbed into the yield finding', () => {
  let edge = 0;
  const summary = analyzeWaferMap(edgeFixture((die, ring) =>
    ring === 4 && edge++ % 3 === 0 ? { hbin: 2, sbin: 21 } : { hbin: 1, sbin: 10 }));
  const yieldF = summary.findings.find((f) => f.variable.kind === 'yield' && f.comparison.left === 'Ring 4 (edge)');
  const sbin10 = summary.findings.find((f) => f.variable.kind === 'softBin' && f.variable.bin === 10 && f.comparison.left === 'Ring 4 (edge)');
  assert.ok(yieldF && sbin10);
  assert.ok(yieldF.absorbedIds?.includes(sbin10.id), 'SBin 10 restates yield and must be absorbed by it');
});

test('a test failing its limit only at the edge is reported', () => {
  let edge = 0;
  const testDefs = [{ testNumber: 100, name: 'Idd', limitHigh: 1 }];
  const summary = analyzeWaferMap(
    edgeFixture((die, ring) => ({ hbin: 1, testValues: { 100: ring === 4 && edge++ % 8 === 0 ? 2 : 0.5 } }), testDefs),
    { testDefs, enableTestValueAnalysis: true });
  const f = summary.findings.find((f) => f.id.startsWith('specLimit:100:') && f.comparison.left === 'Ring 4 (edge)');
  assert.ok(f, 'an edge-only limit failure must be reported');
  assert.ok(f.effect.absoluteDelta < 0.2);
});

test('a lot finding counts every wafer with the pattern, not only wafers that report it alone', () => {
  // Bin 2 on the edge of every wafer; on half of them too sparse (1 in 40) for
  // the wafer's own analysis to report. Tested on all wafers' data together,
  // the lot reports the edge pattern on all eight.
  const wafers = Array.from({ length: 8 }, (_, w) => {
    let edge = 0;
    return edgeFixture((die, ring) => ({ hbin: ring === 4 && edge++ % (w % 2 ? 40 : 6) === 0 ? 2 : 1 }));
  });
  const perWafer = wafers.map((m) => analyzeWaferMap(m));
  const alone = perWafer.filter((s) => s.findings.some((f) =>
    f.variable.bin === 2 && f.comparison.left === 'Ring 4 (edge)' && f.effect.direction === 'higher')).length;
  assert.ok(alone < 8, 'fixture must leave some wafers below their own gate');

  const lot = analyzeWaferLot(wafers, { perWaferSummaries: perWafer });
  const f = lot.findings.find((f) => f.variable.kind === 'hardBin' && f.variable.bin === 2 &&
    f.comparison.left === 'Ring 4 (edge)' && f.effect.direction === 'higher');
  assert.ok(f, 'the lot must report the edge pattern');
  assert.equal(f.highlight.kind, 'wafer');
  assert.equal(f.highlight.waferIndices.length, 8);
  assert.match(f.summary, /higher on 8\/8 wafers/);
  assert.equal(Object.keys(f.highlight.dieKeysByWafer).length, 8, 'each counted wafer names its region dies');
  // A summary that went through a structured clone has lost its comparisons; the
  // lot analyses that wafer again and reaches the same finding.
  const cloned = analyzeWaferLot(wafers, { perWaferSummaries: perWafer.map((s) => structuredClone(s)) });
  assert.ok(cloned.findings.some((g) => g.id === f.id));
});

test('a lot counts edge-ring and edge-local wafers as one edge pattern', () => {
  const wafers = Array.from({ length: 3 }, () => edgeFixture(() => ({ hbin: 1 })));
  const pattern = (label, confidence, dieKeys) => ({
    id: `spatial-pattern:${label}`, level: 'wafer', severity: 'notable',
    variable: { kind: 'spatialPattern', label }, comparison: { family: 'spatial-pattern', left: label, right: 'Wafer' },
    effect: { direction: 'different', effectSize: 0.2 }, stats: { method: 'geometry', sampleSizeLeft: 5, sampleSizeRight: 100 },
    summary: `Spatial pattern: ${label.toLowerCase()} (${confidence} confidence) — 24% of edge dies failing`,
    highlight: { kind: 'dies', dieKeys } });
  const labels = ['Edge-ring', 'Edge-local', 'Edge-ring'];
  const perWaferSummaries = wafers.map((m, i) => ({
    ...analyzeWaferMap(m), findings: [pattern(labels[i], i ? 'medium' : 'high', [`${i},0`])] }));
  const lot = analyzeWaferLot(wafers, { perWaferSummaries });
  const edge = lot.findings.filter((f) => f.variable.kind === 'spatialPattern');
  assert.equal(edge.length, 1, 'one lot row for the edge family');
  assert.equal(edge[0].summary, 'Spatial pattern: edge (edge-ring on 2, edge-local on 1), seen on 3/3 wafers (100%)');
  assert.deepEqual(edge[0].highlight.dieKeysByWafer, { 0: ['0,0'], 1: ['1,0'], 2: ['2,0'] });
});

test('analyzeWaferMap populates hardBinCounts over the yield-eligible population', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die, i) => ({ ...die, hbin: i % 2 === 0 ? 1 : 2 }));
  // A partial die with a bin assigned must not be counted — hardBinCounts is
  // scoped to the same isYieldEligibleDie population every other bin display
  // (binPareto, summaryPanel's bin section) uses, or the two would disagree.
  enriched.push({ x: 999, y: 999, hbin: 1, partial: true });

  const result = buildWaferMap({ dies: enriched, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 });
  const summary = analyzeWaferMap(result);

  const expectedBin1 = enriched.filter(d => d.hbin === 1 && !d.partial && !d.edgeExcluded).length;
  const expectedBin2 = enriched.filter(d => d.hbin === 2 && !d.partial && !d.edgeExcluded).length;
  assert.equal(summary.stats.hardBinCounts[1], expectedBin1);
  assert.equal(summary.stats.hardBinCounts[2], expectedBin2);
  const totalCounted = Object.values(summary.stats.hardBinCounts).reduce((a, b) => a + b, 0);
  assert.equal(totalCounted, expectedBin1 + expectedBin2);
});

test('analyzeWaferMap detects quadrant-level yield loss and respects filtering options', () => {
  const { dies } = makeBaseDies();
  const enriched = dies.map((die) => ({
    ...die,
    hbin: die.x >= 0 && die.y >= 0 ? 2 : 1,
  }));

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    passBins: [1],
  }, {
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
  });

  assert.ok(summary.findings.some((finding) =>
    finding.comparison.family === 'quadrant' &&
    finding.comparison.left === 'NE' &&
    finding.effect.direction === 'lower',
  ));
  assert.equal(summary.stats.softBinsConsidered.length, 0);
  assert.deepEqual(summary.stats.testsConsidered, []);
});

test('analyzeWaferMap detects hard-bin, soft-bin, and test-value regional patterns', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { ring, quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    // Deterministic within-region jitter so each group has real variance — a
    // constant-per-region value has zero within-group spread, which Welch
    // correctly treats as unmeasurable (no finding). Real test data always varies.
    const jitter = (((die.x * 7 + die.y * 13) % 10) - 4.5) * 0.05; // ~±0.225
    return {
      ...die,
      testValues: { 0: (quadrant === 'NE' ? 10 : 1) + jitter },
      hbin: quadrant === 'NE' ? 8 : 1,
      sbin: ring === 3 ? 23 : 1,
    };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    passBins: [1],
    testDefs: [{ testNumber: 0, name: 'Idsat', unit: 'A' }],
    hbinDefs: [{ bin: 8, name: 'NE Fail' }],
    sbinDefs: [{ bin: 23, name: 'Edge Signature' }],
    ringCount: 3,
  }, {
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
    enableTestValueAnalysis: true,
  });

  assert.ok(summary.findings.some((finding) =>
    finding.variable.kind === 'hardBin' &&
    finding.variable.bin === 8 &&
    finding.comparison.family === 'quadrant' &&
    finding.comparison.left === 'NE',
  ));
  assert.ok(summary.findings.some((finding) =>
    finding.variable.kind === 'softBin' &&
    finding.variable.bin === 23 &&
    finding.comparison.family === 'ring' &&
    finding.comparison.left === 'Ring 3 (edge)',
  ));
  assert.ok(summary.findings.some((finding) =>
    finding.variable.kind === 'test' &&
    finding.variable.label === 'Idsat' &&
    finding.comparison.family === 'quadrant' &&
    finding.comparison.left === 'NE' &&
    finding.effect.direction === 'higher',
  ));
  assert.deepEqual(summary.stats.testsConsidered, [0]);
  assert.deepEqual(summary.stats.hardBinsConsidered, [1, 8]);
  assert.deepEqual(summary.stats.softBinsConsidered, [1, 23]);
});

test('analyzeWaferMap detects repeating reticle-local patterns when reticle config is present', () => {
  const { dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const localCol = ((die.x % 2) + 2) % 2;
    const localRow = ((die.y % 2) + 2) % 2;
    const isBadCell = localCol === 1 && localRow === 0;
    // Deterministic within-group jitter so values have real variance (constant
    // per group → zero within-group spread → Welch correctly finds nothing).
    const jitter = (((die.x * 7 + die.y * 13) % 10) - 4.5) * 0.05;
    return {
      ...die,
      testValues: { 0: (isBadCell ? 10 : 1) + jitter },
      hbin: isBadCell ? 9 : 1,
      sbin: isBadCell ? 31 : 1,
    };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    reticleConfig: { width: 2, height: 2 },
    passBins: [1],
    testDefs: [{ testNumber: 0, name: 'Leakage', unit: 'A' }],
    hbinDefs: [{ bin: 9, name: 'Reticle Cell Fail' }],
    sbinDefs: [{ bin: 31, name: 'Reticle Cell Soft Fail' }],
  }, {
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
    enableTestValueAnalysis: true,
  });

  assert.ok(summary.findings.some((finding) =>
    finding.comparison.family === 'reticle-position' &&
    finding.comparison.right === 'Other reticle positions' &&
    finding.comparison.left === 'Reticle cell (1, 0)' &&
    finding.variable.kind === 'hardBin' &&
    finding.variable.bin === 9,
  ));
  assert.ok(summary.findings.some((finding) =>
    finding.comparison.family === 'reticle-position' &&
    finding.comparison.right === 'Other reticle positions' &&
    finding.comparison.left === 'Reticle cell (1, 0)' &&
    finding.variable.kind === 'softBin' &&
    finding.variable.bin === 31,
  ));
  assert.ok(summary.findings.some((finding) =>
    finding.comparison.family === 'reticle-position' &&
    finding.comparison.left === 'Reticle cell (1, 0)' &&
    finding.variable.kind === 'test' &&
    finding.variable.label === 'Leakage' &&
    finding.effect.direction === 'higher',
  ));
});

test('analyzeWaferLot emits repeated-pattern and inter-wafer findings', () => {
  const { wafer, dies } = makeBaseDies();
  const patternDies = dies.map((die) => {
    const { ring } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: ring === 3 ? 2 : 1 };
  });
  const passDies = dies.map((die) => ({ ...die, hbin: 1 }));
  const lowYieldDies = dies.map((die) => ({ ...die, hbin: 2 }));

  const lot = analyzeWaferLot([
    { dies: patternDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: passDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: lowYieldDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: patternDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    ...[1, 2, 3].map(() => ({ dies: patternDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 })),
  ], {
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
  });

  assert.equal(lot.level, 'lot');
  assert.equal(lot.stats.waferCount, 7);
  assert.equal(lot.perWafer.length, 7);
  assert.ok(lot.findings.some((finding) =>
    finding.level === 'lot' &&
    finding.variable.kind === 'yield' &&
    finding.comparison.family === 'ring' &&
    finding.comparison.left === 'Ring 3 (edge)' &&
    finding.highlight.kind === 'wafer' &&
    finding.highlight.waferIndices.length === 5,
  ));
  assert.equal(lot.hasNotableFindings, true);
  assert.equal(lot.perWafer[0].summary.hasNotableFindings, true);
  assert.equal(lot.perWafer[1].summary.hasNotableFindings, false);
  // perWafer[2] is all-failing (near-full pattern) — spatial-pattern finding makes it notable
  assert.equal(lot.perWafer[2].summary.hasNotableFindings, true);
  assert.equal(lot.perWafer[3].summary.hasNotableFindings, true);
});

test('lot findings report uses the lot wafer count for coverage', () => {
  const { wafer, dies } = makeBaseDies();
  const patternDies = dies.map((die) => {
    const { ring } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: ring === 3 ? 2 : 1 };
  });
  const passDies = dies.map((die) => ({ ...die, hbin: 1 }));

  const lot = analyzeWaferLot([
    { dies: patternDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: passDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: passDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: patternDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: passDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
    { dies: passDies, waferConfig: { diameter: 60 }, passBins: [1], ringCount: 3 },
  ], {
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
  });

  const html = findingsTableHtml(lot.findings, lot.stats.waferCount);

  assert.match(html, /2\/6/);
  assert.doesNotMatch(html, /2\/4/);
});
test('analyzeWaferMap handles wafers with no data', () => {
  const { wafer, dies } = makeBaseDies();
  const emptyDies = dies.map(die => ({ ...die, hbin: undefined, sbin: undefined, values: undefined }));

  const summary = analyzeWaferMap({
    dies: emptyDies,
    waferConfig: { diameter: 60 },
    passBins: [1],
  });

  assert.equal(summary.level, 'wafer');
  assert.equal(summary.hasNotableFindings, false);
  assert.equal(summary.findings.length, 0);
});

test('analyzeWaferLot handles empty lot', () => {
  const lot = analyzeWaferLot([]);

  assert.equal(lot.level, 'lot');
  assert.equal(lot.hasNotableFindings, false);
  assert.equal(lot.findings.length, 0);
  assert.equal(lot.perWafer.length, 0);
});

test('analyzeWaferLot lot identity: agreeing fields are kept, disagreeing fields are omitted and reported', () => {
  const { dies } = makeBaseDies();
  const passDies = dies.map((die) => ({ ...die, hbin: 1 }));

  const lot = analyzeWaferLot([
    { dies: passDies, waferConfig: { diameter: 60, metadata: { lot: 'LOT-A', product: 'X1', waferId: 'W01' } }, passBins: [1] },
    { dies: passDies, waferConfig: { diameter: 60, metadata: { lot: 'LOT-A', product: 'X1', waferId: 'W02' } }, passBins: [1] },
    { dies: passDies, waferConfig: { diameter: 60, metadata: { lot: 'LOT-B', product: 'X1', waferId: 'W03' } }, passBins: [1] },
  ]);

  // 'lot' disagrees across wafers (A, A, B) — omitted from the identity, not
  // silently taken from the first wafer.
  assert.equal(lot.lot.lot, undefined);
  // 'product' agrees across all three wafers — kept.
  assert.equal(lot.lot.product, 'X1');
  // 'waferId' is always excluded from lot identity, agreeing or not.
  assert.equal(lot.lot.waferId, undefined);
  assert.deepEqual(lot.mixedIdentityFields, ['lot']);
});

test('analyzeWaferLot lot identity: fully agreeing wafers report no mixedIdentityFields', () => {
  const { dies } = makeBaseDies();
  const passDies = dies.map((die) => ({ ...die, hbin: 1 }));

  const lot = analyzeWaferLot([
    { dies: passDies, waferConfig: { diameter: 60, metadata: { lot: 'LOT-A', product: 'X1' } }, passBins: [1] },
    { dies: passDies, waferConfig: { diameter: 60, metadata: { lot: 'LOT-A', product: 'X1' } }, passBins: [1] },
  ]);

  assert.deepEqual(lot.lot, { lot: 'LOT-A', product: 'X1' });
  assert.equal(lot.mixedIdentityFields, undefined);
});

test('analyzeWaferMap populates perTestStats with quartiles', () => {
  const { dies } = makeBaseDies();
  const enriched = dies.map((die, i) => ({
    ...die,
    testValues: { 1050: i % 10 + Math.random() * 0.1 },
  }));

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
  }, { computePerTestStats: true });

  assert.ok(summary.stats.perTestStats, 'perTestStats should be populated');
  const entry = summary.stats.perTestStats.find(s => s.testNumber === 1050);
  assert.ok(entry, 'should have entry for test 1050');
  assert.ok(entry.count > 0);
  assert.ok(entry.q1 <= entry.median, 'q1 <= median');
  assert.ok(entry.median <= entry.q3, 'median <= q3');
  assert.ok(entry.min <= entry.q1, 'min <= q1');
  assert.ok(entry.q3 <= entry.max, 'q3 <= max');
});

test('perTestStats screens non-finite readings instead of letting one poison the row', () => {
  // Before this was screened, computePerTestStats collected every defined value
  // including NaN: `mean` and `stddev` came back NaN for the whole test, and the
  // sort was left in an order the spec does not define because `(a, b) => a - b`
  // returns NaN. One bad reading took out a test's entire statistics, silently.
  const { dies } = makeBaseDies();
  const clean = dies.map((die, i) => ({ ...die, testValues: { 1050: i % 10 } }));
  const poisoned = clean.map((die, i) => (i === 3
    ? { ...die, testValues: { 1050: NaN } }
    : i === 5 ? { ...die, testValues: { 1050: Infinity } } : die));

  const of = (input) => analyzeWaferMap({ dies: input, waferConfig: { diameter: 60 } },
    { computePerTestStats: true }).stats.perTestStats.find(s => s.testNumber === 1050);
  const a = of(clean);
  const b = of(poisoned);

  assert.ok(Number.isFinite(b.mean) && Number.isFinite(b.stddev),
    `mean/stddev must stay finite, got ${b.mean}/${b.stddev}`);
  assert.ok(Number.isFinite(b.min) && Number.isFinite(b.max));
  assert.equal(b.count, a.count - 2, 'the two unusable readings are out of the population, not counted as measurements');
  assert.ok(b.min <= b.q1 && b.q1 <= b.median && b.median <= b.q3 && b.q3 <= b.max,
    'the five-number summary is still ordered');
});

test('enableTestValueAnalysis: false — no test findings, no perTestStats', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: 1, testValues: { 1050: quadrant === 'NE' ? 10 : 1 } };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 1050, name: 'Idsat', unit: 'A' }],
  }, { enableTestValueAnalysis: false, minimumSampleSize: 3, minimumEffectSize: 0.2 });

  assert.ok(!summary.findings.some(f => f.variable.kind === 'test'),
    'no test-value findings should be produced when it is off');
  assert.equal(summary.stats.perTestStats, undefined,
    'perTestStats should not be populated when it is off');
  assert.equal(summary.stats.testValueAnalysis.state, 'off');
});

test('computePerTestStats yields quartiles WITHOUT regional test findings', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: 1, testValues: { 1050: quadrant === 'NE' ? 10 : 1 } };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 1050, name: 'Idsat', unit: 'A' }],
  }, { enableTestValueAnalysis: false, computePerTestStats: true, minimumSampleSize: 3, minimumEffectSize: 0.2 });

  assert.ok(summary.stats.perTestStats?.length, 'perTestStats should be populated');
  assert.ok(!summary.findings.some(f => f.variable.kind === 'test'),
    'computePerTestStats must NOT run the regional Welch findings pass');
});

test('enableTestValueAnalysis implies perTestStats', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: 1, testValues: { 1050: quadrant === 'NE' ? 10 : 1 } };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 1050, name: 'Idsat', unit: 'A' }],
  }, { enableTestValueAnalysis: true, minimumSampleSize: 3, minimumEffectSize: 0.2 });

  assert.ok(summary.stats.perTestStats?.length,
    'enableTestValueAnalysis should also populate perTestStats');
});

test('test-value findings — constant-per-region values produce NO finding (zero within-group variance)', () => {
  // Two rings only, value constant within each (inner ring = 1, outer = 10).
  // With exactly two regions, the only comparison is constant-vs-constant — ZERO
  // within-group spread on both sides. Welch is undefined on constant groups; the
  // difference is statistically unmeasurable, so NO test-value finding should fire
  // (regression for the old p=0 / infinite-effect behaviour). Other region
  // families are disabled so none can straddle the ring boundary and reintroduce
  // variance into the "rest of wafer" comparison.
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { ring } = classifyDie(die, wafer, { ringCount: 2 });
    return { ...die, hbin: 1, testValues: { 1050: ring === 2 ? 10 : 1 } };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 1050, name: 'Idsat', unit: 'A' }],
    ringCount: 2,
  }, {
    enableTestValueAnalysis: true,
    minimumSampleSize: 3,
    minimumEffectSize: 0.2,
  });

  assert.ok(!summary.findings.some(f => f.variable.kind === 'test'),
    'constant-vs-constant values must not produce any test-value finding');
});

test('test-value findings — stable on large-magnitude, low-variance values', () => {
  // Values ~1e6 with a tiny (~few-ppm) spread and a real ~0.5 NE shift. The raw
  // one-pass variance (Σx² − n·mean²) catastrophically cancels at this scale and
  // would mis-estimate variance (→ wrong/garbage p-values). The shifted
  // accumulator must still detect the genuine NE difference.
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    const jitter = (((die.x * 7 + die.y * 13) % 10) - 4.5) * 0.1; // ~±0.45 within-group
    const base = 1_000_000 + (quadrant === 'NE' ? 0.6 : 0); // tiny real shift on a huge base
    return { ...die, hbin: 1, testValues: { 1050: base + jitter } };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 1050, name: 'Idsat', unit: 'V' }],
  }, { enableTestValueAnalysis: true, minimumSampleSize: 3, minimumEffectSize: 0.2 });

  const testFinding = summary.findings.find(
    f => f.variable.kind === 'test' && f.comparison.left === 'NE',
  );
  assert.ok(testFinding, 'should detect the NE shift even on a 1e6 base');
  assert.ok(Number.isFinite(testFinding.stats.pValue), 'p-value must be finite');
  assert.ok(testFinding.stats.pValue >= 0 && testFinding.stats.pValue <= 1, 'p-value in [0,1]');
});

test('yield findings — hbin-less (sbin-only) dies are not counted as fails (H3)', () => {
  // Outer ring: every die actually PASSES (hbin 1) but half carry only an sbin and
  // no hbin. Inner rings: all pass with hbin 1. With the old full-bucket denominator
  // the sbin-only outer dies counted as fails, deflating outer-ring yield to ~50%
  // and manufacturing a spurious "outer ring lower yield" finding. With the
  // hbin-bearing denominator the outer ring is correctly 100% pass → no finding.
  const { wafer, dies } = makeBaseDies();
  let n = 0;
  const enriched = dies.map((die) => {
    const { ring } = classifyDie(die, wafer, { ringCount: 3 });
    if (ring === 3) {
      const sbinOnly = (n++ % 2 === 0);
      return sbinOnly
        ? { ...die, sbin: 1 }            // eligible via sbin, NO hbin
        : { ...die, hbin: 1, sbin: 1 };  // genuine pass
    }
    return { ...die, hbin: 1, sbin: 1 };
  });

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    passBins: [1],
    ringCount: 3,
  }, { minimumSampleSize: 3, minimumEffectSize: 0.05 });

  const outerYieldFinding = summary.findings.find(
    f => f.variable.kind === 'yield' && /Ring 3/.test(f.comparison.left ?? ''),
  );
  assert.ok(!outerYieldFinding,
    'sbin-only dies must not deflate outer-ring yield into a spurious finding');
});

test('analyzeWaferMap respects minimum sample size filtering', () => {
  const { wafer, dies } = makeBaseDies();
  // Create a wafer with very few dies in each ring
  const minimalDies = dies.slice(0, 2).map((die, i) => ({
    ...die,
    hbin: i === 0 ? 1 : 2,
  }));

  const summary = analyzeWaferMap({
    dies: minimalDies,
    waferConfig: { diameter: 60 },
    passBins: [1],
  }, {
    minimumSampleSize: 5, // Higher than available
  });

  assert.equal(summary.hasNotableFindings, false);
});

test('functional tests (testType F) are excluded from perTestStats and test-value findings', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die, i) => {
    const { quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    return {
      ...die,
      testValues: {
        1050: quadrant === 'NE' ? 10 : 1,   // parametric, with a strong regional signal
        2001: i % 7 === 0 ? 0 : 1,          // functional pass/fail outcome
      },
    };
  });
  const testDefs = [
    { testNumber: 1050, name: 'Idsat', unit: 'A' },
    { testNumber: 2001, name: 'scan_chain', testType: 'F' },
  ];

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs,
  }, { enableTestValueAnalysis: true, computePerTestStats: true, minimumSampleSize: 3, minimumEffectSize: 0.2 });

  assert.ok(summary.stats.perTestStats.some(s => s.testNumber === 1050),
    'parametric test should appear in perTestStats');
  assert.ok(!summary.stats.perTestStats.some(s => s.testNumber === 2001),
    'functional test must not appear in perTestStats');
  assert.ok(!summary.findings.some(f => f.variable.kind === 'test' && f.variable.index === 2001),
    'functional test must not produce test-value findings');
});

test('functional tests are excluded even when explicitly requested via testNumbers', () => {
  const { dies } = makeBaseDies();
  const enriched = dies.map((die, i) => ({ ...die, testValues: { 2001: i % 2 } }));

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 2001, name: 'scan_chain', testType: 'F' }],
  }, { computePerTestStats: true, testNumbers: [2001] });

  assert.equal(summary.stats.perTestStats, undefined,
    'no perTestStats when the only requested test is functional');
});

test('functionalYield: per-test pass rate with verdict-only denominators', () => {
  const { dies } = makeBaseDies();
  const enriched = dies.map((die, i) => ({
    ...die,
    // 2001 via recorded verdicts: every 5th die has NO verdict, every 3rd fails.
    ...(i % 5 === 0 ? {} : { testPass: { 2001: i % 3 !== 0 } }),
    // 2002 via legacy 0/1 encoding.
    testValues: { 2002: i % 4 === 0 ? 0 : 1 },
  }));
  const testDefs = [
    { testNumber: 2001, name: 'scan_chain', testType: 'F' },
    { testNumber: 2002, name: 'bist', testType: 'F' },
  ];

  const summary = analyzeWaferMap({ dies: enriched, waferConfig: { diameter: 60 }, testDefs });
  const fy = summary.stats.functionalYield;
  assert.ok(fy, 'functionalYield populated when functional defs exist');

  const scan = fy.find(t => t.testNumber === 2001);
  const active = enriched.filter(d => !d.partial && !d.edgeExcluded);
  const expectedTotal = active.filter((_, ) => true).filter(d => d.testPass?.[2001] !== undefined).length;
  assert.equal(scan.totalDies, expectedTotal, 'denominator = dies with a verdict only');
  assert.equal(scan.passDies + scan.failDies, scan.totalDies);
  assert.ok(scan.passRatePercent > 0 && scan.passRatePercent < 100);

  const bist = fy.find(t => t.testNumber === 2002);
  assert.ok(bist, 'legacy 0/1-encoded functional test gets a pass rate too');
  assert.equal(bist.passDies + bist.failDies, bist.totalDies);

  // A parametric test never appears in functionalYield.
  assert.ok(!fy.some(t => t.testNumber === 1050));
});

test('regional functional pass-rate finding fires on a low-pass-rate quadrant', () => {
  const { wafer, dies } = makeBaseDies();
  const enriched = dies.map((die) => {
    const { quadrant } = classifyDie(die, wafer, { ringCount: 3 });
    return { ...die, hbin: 1, testPass: { 2001: quadrant === 'NE' ? false : true } };
  });
  const testDefs = [{ testNumber: 2001, name: 'scan_chain', testType: 'F' }];

  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs,
  }, { enableTestValueAnalysis: true, minimumSampleSize: 3, minimumEffectSize: 0.2 });

  const f = summary.findings.find(x => x.variable.kind === 'functionalTest');
  assert.ok(f, 'a functionalTest finding should be produced');
  // A wafer of a few dozen dies: counts too small for the z-test, so the exact test.
  assert.equal(f.stats.method, 'fisher-exact');
  assert.match(f.variable.label, /scan_chain pass rate/);
  assert.match(f.summary, /pass rate .* percentage points lower/);
  assert.equal(f.highlight?.kind, 'region');
});

test('no functional findings or functionalYield without functional defs', () => {
  const { dies } = makeBaseDies();
  const enriched = dies.map((die, i) => ({ ...die, hbin: 1, testValues: { 1050: i } }));
  const summary = analyzeWaferMap({
    dies: enriched,
    waferConfig: { diameter: 60 },
    testDefs: [{ testNumber: 1050, name: 'Idsat' }],
  }, { enableTestValueAnalysis: true });
  assert.equal(summary.stats.functionalYield, undefined);
  assert.ok(!summary.findings.some(f => f.variable.kind === 'functionalTest'));
});

test('a repeated edge arc that is part of each wafer\'s edge ring is listed under the lot\'s pattern', () => {
  const pattern = (relatedIds) => ({
    id: 'spatial-pattern:edge-ring', level: 'wafer', severity: 'unusual',
    variable: { kind: 'spatialPattern', label: 'Edge-ring' },
    comparison: { family: 'spatial-pattern', left: 'Edge-ring', right: 'Wafer' },
    effect: { direction: 'different' }, stats: { method: 'geometry' },
    summary: 'Edge-ring', highlight: { kind: 'dies', dieKeys: [] }, relatedIds });
  const arc = (id, bearing) => ({
    id, level: 'wafer', severity: 'notable',
    variable: { kind: 'yield', label: 'Yield' },
    comparison: { family: 'edge-arc', left: `Edge arc near ${bearing}`, right: 'Background' },
    effect: { direction: 'lower' }, stats: { method: 'arc' },
    summary: `Edge arc near ${bearing}`, highlight: { kind: 'dies', dieKeys: [] } });
  const perWaferFindings = [
    [pattern(['ese']), arc('ese', 'ESE')],
    [pattern(['ese']), arc('ese', 'ESE'), arc('nnw', 'NNW')],   // NNW not part of the ring here…
    [arc('nnw', 'NNW')],                                          // …nor on a wafer without one
  ];
  const results = perWaferFindings.map((_, i) => buildWaferMap({
    results: Array.from({ length: 20 }, (_, k) => ({ x: k % 5, y: Math.floor(k / 5), hbin: 1 })),
    waferConfig: { diameter: 60, metadata: { lot: 'L1', wafer: `W${i}` } },
    dieConfig: { width: 10, height: 10 }, passBins: [1] }));
  const perWaferSummaries = results.map((r, i) => ({ ...analyzeWaferMap(r), findings: perWaferFindings[i] }));
  const lot = analyzeWaferLot(results, { perWaferSummaries });
  const lotPattern = lot.findings.find(f => f.variable.kind === 'spatialPattern');
  const ese = lot.findings.find(f => f.comparison.left === 'Edge arc near ESE');
  const nnw = lot.findings.find(f => f.comparison.left === 'Edge arc near NNW');
  assert.ok(ese && nnw && lotPattern);
  assert.deepEqual(lotPattern.relatedIds, [ese.id]);
});

test('outlier wafers: Dixon\'s Q below 8 wafers, the generalised ESD test from 8', () => {
  // Two wafers: no telling which is the odd one.
  assert.equal(outlierWafers([30, 90]), null);
  // Small lots are judged, not skipped: 30 against 90/91/92 is an outlier (Q = 60/62).
  const small = outlierWafers([90, 30, 91, 92]);
  assert.equal(small.method, 'dixon-q');
  assert.deepEqual(small.outliers.map(o => [o.index, o.severity]), [[1, 'unusual']]);
  // A steady decline (memory-ring's six wafers) has no outlier.
  assert.deepEqual(outlierWafers([84.6, 82.7, 80.5, 78.8, 77.7, 74.0]).outliers, []);
  // A tight lot with even spacing: nothing.
  assert.deepEqual(outlierWafers([90.0, 90.2, 90.4, 90.6, 90.8]).outliers, []);
  // From 8 wafers, generalised ESD — and a second low wafer does not mask the first.
  const big = outlierWafers([90, 91, 92, 93, 94, 91, 92, 60, 62]);
  assert.equal(big.method, 'generalized-esd');
  assert.deepEqual(big.outliers.map(o => o.index).sort(), [7, 8]);
  // No spread at all: nothing to call an outlier.
  assert.equal(outlierWafers([90, 90, 90]), null);
  // A tight 8-wafer lot: W04 stands apart statistically but is only 1.55 points
  // above the median — below the 3-point minimum, so not an outlier.
  assert.deepEqual(outlierWafers([95.2, 94.7, 94.6, 96.5, 94.8, 95.1, 95.4, 94.3]).outliers, []);
  // power-device: W3 is 4.3 points below the median — an outlier.
  assert.deepEqual(outlierWafers([89.1, 89.1, 84.8, 88.5, 89.4]).outliers.map(o => [o.index, o.severity]), [[2, 'notable']]);
});
