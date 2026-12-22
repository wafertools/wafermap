import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { classifyPattern } from '../dist/packages/stats/patternClassification.js';
import { analyzeWaferMap } from '../dist/packages/stats/analyzeWaferMap.js';

const WAFER = { diameter: 300 };
const DIE   = { width: 8, height: 12 };
const pitchX = 8, pitchY = 12, waferRadius = 150;

function allDiesOnWafer() {
  const results = [];
  const iMax = Math.ceil(waferRadius / pitchX);
  const jMax = Math.ceil(waferRadius / pitchY);
  const halfDiag = Math.hypot(pitchX / 2, pitchY / 2);
  for (let i = -iMax; i <= iMax; i++) {
    for (let j = -jMax; j <= jMax; j++) {
      if (Math.hypot(i * pitchX, j * pitchY) + halfDiag <= waferRadius) {
        results.push({ i, j });
      }
    }
  }
  return results;
}

function buildResult(failPredicate) {
  const positions = allDiesOnWafer();
  const results = positions.map(({ i, j }) => ({
    x: i, y: j, hbin: failPredicate(i, j) ? 2 : 1,
  }));
  return buildWaferMap({ results, waferConfig: WAFER, dieConfig: DIE });
}

// Edge-ring: all dies in the outermost ring fail
function makeEdgeRing() {
  return buildResult((i, j) => {
    const norm = Math.hypot(i * pitchX, j * pitchY) / waferRadius;
    return norm >= 0.75;
  });
}

// Center: all dies within the central 25% of radius fail
function makeCenter() {
  return buildResult((i, j) => {
    const norm = Math.hypot(i * pitchX, j * pitchY) / waferRadius;
    return norm <= 0.25;
  });
}

// Near-full: 70% of dies fail uniformly
function makeNearFull() {
  return buildResult((i, j) => {
    return ((Math.abs(i * 13 + j * 7)) % 10) < 7;
  });
}

// Scratch: a single horizontal row of failing dies across the wafer
function makeScratch() {
  return buildResult((i, j) => j === 0);
}

// Donut: annular band between 30% and 60% radius, low edge RDD
function makeDonut() {
  return buildResult((i, j) => {
    const norm = Math.hypot(i * pitchX, j * pitchY) / waferRadius;
    return norm >= 0.30 && norm <= 0.60;
  });
}

// Scattered random fails (low rate, non-spatial)
function makeRandom() {
  return buildResult((i, j) => ((Math.abs(i * 17 + j * 31)) % 50) === 0);
}

// Helper to run classifyPattern directly from a WaferMapResult
function classify(result) {
  return classifyPattern(result.dies, result.wafer, { passBins: [1], ringCount: 4 });
}

test('edge-ring pattern — high confidence', () => {
  const result = makeEdgeRing();
  const c = classify(result);
  assert.ok(c !== null, 'should return a classification');
  assert.equal(c.pattern, 'edge-ring');
  assert.equal(c.confidence, 'high');
  assert.ok(c.features.edgeRdd > 0.70, `edgeRdd should be high, got ${c.features.edgeRdd}`);
});

test('a fragmented edge ring — scattered fails all round the rim — is an edge ring', () => {
  // One in five rim dies fails, spread round the whole circumference, so no
  // connected group of failing dies is large enough to be "salient".
  let k = 0;
  const c = classify(buildResult((i, j) => Math.hypot(i * pitchX, j * pitchY) / waferRadius >= 0.8 && k++ % 5 === 0));
  assert.ok(c.features.salienceSize < 5, `fixture must be fragmented, got a ${c.features.salienceSize}-die group`);
  assert.equal(c.pattern, 'edge-ring');
});

test('center pattern — high confidence', () => {
  const result = makeCenter();
  const c = classify(result);
  assert.ok(c !== null);
  assert.equal(c.pattern, 'center');
  assert.ok(c.features.centroidDistNorm < 0.25, `centroidDistNorm should be low, got ${c.features.centroidDistNorm}`);
});

test('near-full pattern', () => {
  const result = makeNearFull();
  const c = classify(result);
  assert.ok(c !== null);
  assert.equal(c.pattern, 'near-full');
  assert.ok(c.features.globalRdd >= 0.60, `globalRdd should be high, got ${c.features.globalRdd}`);
});

test('scratch pattern — a row across the wafer', () => {
  const result = makeScratch();
  const c = classify(result);
  assert.ok(c !== null);
  assert.equal(c.pattern, 'scratch');
  assert.ok(c.features.linearScore >= 0.60, `linearScore should be high, got ${c.features.linearScore}`);
  assert.ok(c.features.eccentricity >= 0.70, `eccentricity should be high, got ${c.features.eccentricity}`);
});

test('a scratch at any angle is a scratch: thin and long along its own axis', () => {
  // A line at 30° through the centre, one die wide in physical units: neither a row, a column nor a diagonal.
  const slope = Math.tan(Math.PI / 6);
  const line = (i, j) => Math.abs(j * pitchY - slope * i * pitchX) < pitchY / 2 && Math.hypot(i * pitchX, j * pitchY) <= 120;
  const c = classify(buildResult(line));
  assert.equal(c.pattern, 'scratch');
  assert.ok(c.features.lineWidth < 0.8, `lineWidth ${c.features.lineWidth}`);
  assert.ok(c.features.lineLength >= 8, `lineLength ${c.features.lineLength}`);
  // Broken into pieces with gaps of one die, it is still one scratch.
  const broken = classify(buildResult((i, j) => line(i, j) && ((i % 4) + 4) % 4 !== 0));
  assert.equal(broken.pattern, 'scratch');
});

test('a thin arc along the rim is not a scratch', () => {
  const arc = (i, j) => {
    const r = Math.hypot(i * pitchX, j * pitchY) / waferRadius;
    const a = Math.atan2(j * pitchY, i * pitchX);
    return r >= 0.85 && a > 0.3 && a < 1.3;
  };
  assert.notEqual(classify(buildResult(arc)).pattern, 'scratch');
});

test('donut pattern', () => {
  const result = makeDonut();
  const c = classify(result);
  const [centre, ring2, ring3, , rim] = c.features.radialFailRates;
  assert.ok(Math.max(ring2, ring3) - centre >= 0.15 && Math.max(ring2, ring3) - rim >= 0.15,
    `a raised band at mid-radius: ${c.features.radialFailRates}`);
  assert.ok(c !== null);
  assert.equal(c.pattern, 'donut');
  assert.ok(c.features.minDistNorm >= 0.20, `minDistNorm should be non-zero, got ${c.features.minDistNorm}`);
});

test('random pattern — returns random or null for very sparse data', () => {
  const result = makeRandom();
  const c = classify(result);
  // Very sparse scatter: either null (below min threshold) or 'random'
  if (c !== null) {
    assert.equal(c.pattern, 'random');
  }
});

test('returns null when failing dies below minimum threshold', () => {
  // Only 2 failing dies — below default minimumFailingDies of 5
  const result = buildWaferMap({
    results: [
      { x: 0, y: 0, hbin: 1 },
      { x: 1, y: 0, hbin: 1 },
      { x: 2, y: 0, hbin: 2 },
      { x: 3, y: 0, hbin: 1 },
      { x: 0, y: 1, hbin: 2 },
    ],
    waferConfig: WAFER,
    dieConfig: DIE,
  });
  const c = classify(result);
  assert.equal(c, null);
});

test('analyzeWaferMap emits spatial-pattern finding for edge-ring', () => {
  const result = makeEdgeRing();
  const summary = analyzeWaferMap(result);
  const patternFindings = summary.findings.filter(f => f.comparison.family === 'spatial-pattern');
  assert.ok(patternFindings.length === 1, 'should have exactly one spatial-pattern finding');
  assert.ok(patternFindings[0].summary.toLowerCase().includes('edge-ring'));
  assert.equal(patternFindings[0].severity, 'unusual');
});

test('adaptive minimumFailingDies — returns null when fails below 0.3% of die count', () => {
  // Large wafer (~1500 dies): adaptive minimum = max(5, round(1500 * 0.003)) = 5
  // So 4 failing dies should return null
  const positions = allDiesOnWafer();
  const results = positions.map(({ i, j }, idx) => ({
    x: i, y: j, hbin: idx < 4 ? 2 : 1, // exactly 4 failing dies
  }));
  const result = buildWaferMap({ results, waferConfig: WAFER, dieConfig: DIE });
  const c = classify(result);
  assert.equal(c, null, 'should return null when failing dies below adaptive minimum');
});

test('RELATED_FAMILIES — an edge-ring pattern names the ring findings it explains, which keep their own strength', () => {
  const result = makeEdgeRing();
  const summary = analyzeWaferMap(result);
  const patternFinding = summary.findings.find(f => f.comparison.family === 'spatial-pattern');
  assert.ok(patternFinding, 'should have a spatial-pattern finding');
  // The ring findings the pattern explains are listed under it, each with its own strength: never marked down for it.
  const ringFindings = summary.findings.filter(f => f.comparison.family === 'ring' && patternFinding.relatedIds?.includes(f.id));
  assert.ok(ringFindings.length > 0, 'the pattern lists the ring findings it explains');
  for (const rf of ringFindings) assert.notEqual(rf.severity, 'info', `${rf.id} keeps its own strength`);
});

test('RELATED_FAMILIES — an edge-local pattern names the sector, quadrant and arc findings it explains, which keep their own strength', () => {
  // Edge-local: failures in a localised arc near one edge
  const result = buildResult((i, j) => {
    const norm = Math.hypot(i * pitchX, j * pitchY) / waferRadius;
    // An outer arc from the right edge round to the upper left (0 to 120 degrees), a third of the way round
    const angle = Math.atan2(j * pitchY, i * pitchX) * 180 / Math.PI;
    return norm >= 0.65 && angle > 0 && angle < 120;
  });
  const summary = analyzeWaferMap(result);
  const patternFinding = summary.findings.find(f => f.comparison.family === 'spatial-pattern');
  assert.ok(patternFinding && patternFinding.comparison.left === 'Edge-local', 'the wafer is classified as edge-local');
  const relatedSet = new Set(patternFinding.relatedIds ?? []);
  const related = summary.findings.filter(f =>
    relatedSet.has(f.id) &&
    ['sector', 'quadrant', 'edge-arc'].includes(f.comparison.family),
  );
  assert.ok(related.length > 0, 'the pattern lists a sector, quadrant or arc finding it explains');
  for (const rf of related) {
    assert.notEqual(rf.severity, 'info', `${rf.comparison.family} finding related to edge-local keeps its own strength`);
  }
});

// ── Tested against chance ──────────────────────────────────────────────────────

/** A grid of radius `R` dies, each failing when `fails(x, y, r)` says so, r as a fraction of R. */
function gridWafer(R, fails, order = (a) => a) {
  const results = [];
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) {
    if (Math.hypot(Math.abs(x) + 0.5, Math.abs(y) + 0.5) > R + 1) continue;
    results.push({ x, y, hbin: fails(x, y, Math.hypot(x, y) / R) ? 2 : 1 });
  }
  return buildWaferMap({ results: order(results), waferConfig: { diameter: 2 * (R + 1) * 5 }, dieConfig: { width: 5, height: 5 }, passBins: [1] });
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const classifyAt = (m, significanceLevel) => classifyPattern(m.dies, m.wafer, { passBins: [1], ringCount: m.ringCount, significanceLevel });

test('chance: on small wafers of random fails a shape is set aside as random far more often than without the test', () => {
  // 221-die wafers at a 20% fail rate: the shape rules alone name a pattern on about a third of them.
  let shaped = 0, reported = 0, resembles = 0;
  for (let s = 0; s < 60; s++) {
    const r = seeded(1000 + s);
    const m = gridWafer(8, () => r() < 0.2);
    const raw = classifyAt(m, undefined);
    const tested = classifyAt(m, 0.05);
    if (raw && raw.pattern !== 'random' && raw.pattern !== 'none') shaped++;
    if (tested && tested.pattern !== 'random' && tested.pattern !== 'none') reported++;
    if (tested?.resembles) {
      resembles++;
      assert.equal(tested.pattern, 'random');
      assert.equal(tested.resembles, raw.pattern, 'resembles names the shape the rules gave');
      // A small wafer's level is halved.
      assert.ok(tested.pValue >= 0.05 / 2);
    }
  }
  assert.ok(shaped >= 10, `the rules alone shape ${shaped} of 60`);
  assert.ok(reported <= 3, `${reported} of 60 random wafers still report a shape`);
  assert.equal(resembles, shaped - reported);
});

test('chance: a clear pattern keeps its label, with its p-value', () => {
  const r = seeded(7);
  const m = gridWafer(13, (x, y, rr) => r() < (rr > 0.85 ? 0.6 : 0.02));
  const c = classifyAt(m, 0.05);
  assert.equal(c.pattern, 'edge-ring');
  assert.ok(c.pValue < 0.05, `p ${c.pValue}`);
  assert.equal(c.resembles, undefined);
});

test('chance: the p-value does not depend on the order the dies arrive in', () => {
  const r1 = seeded(11), r2 = seeded(11);
  const fails = (r) => (x, y, rr) => r() < (rr < 0.3 ? 0.5 : 0.04);
  const a = classifyAt(gridWafer(10, fails(r1)), 0.05);
  const b = classifyAt(gridWafer(10, fails(r2), (rs) => [...rs].reverse()), 0.05);
  assert.equal(a.pattern, b.pattern);
  assert.equal(a.pValue, b.pValue);
});

test('chance: near-full is a fail rate, not a shape, and is not tested', () => {
  const r = seeded(3);
  const c = classifyAt(gridWafer(10, () => r() < 0.8), 0.05);
  assert.equal(c.pattern, 'near-full');
  assert.equal(c.pValue, undefined);
});

test('chance: the pattern finding states its permutation p-value', () => {
  const r = seeded(7);
  const s = analyzeWaferMap(gridWafer(13, (x, y, rr) => r() < (rr > 0.85 ? 0.6 : 0.02)));
  const f = s.findings.find(x => x.comparison.family === 'spatial-pattern');
  assert.ok(f, 'an edge ring is found');
  assert.equal(f.stats.method, 'permutation');
  assert.ok(f.stats.pValue < 0.05);
  assert.equal(s.stats.spatialPattern.pValue, f.stats.pValue);
});
