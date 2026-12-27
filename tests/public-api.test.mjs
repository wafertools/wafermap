import test from 'node:test';
import assert from 'node:assert/strict';

import { getDieKey, listBinColorSchemes, listValueColorSchemes, registerValueColorScheme } from '../dist/index.js';
import { aggregateBinCounts, aggregateValues } from '../dist/packages/core/aggregates.js';
import { applyOrientation, clipDiesToWafer, transformDies } from '../dist/packages/core/transforms.js';
import { applyProbeSequence } from '../dist/packages/core/probe.js';
import { buildHoverText } from '../dist/packages/renderer/buildView.js';
import { classifyDie, getRingLabel } from '../dist/packages/core/classify.js';
import { contrastTextColor, valueToGreyscale } from '../dist/packages/renderer/colorMap.js';
import { createWafer } from '../dist/packages/core/wafer.js';
import { generateDies } from '../dist/packages/core/dies.js';
import { generateReticleGrid } from '../dist/packages/core/reticle.js';
import { getValueColorScheme } from '../dist/packages/renderer/colorSchemes.js';
import { dataColorsFor } from '../dist/packages/renderer/dataColors.js';
import { resolveBinColors } from '../dist/packages/renderer/binColors.js';
import { buildView } from './fixtures/buildViewStated.mjs';
import { fmt, fmtColorbarAxis } from '../dist/packages/renderer/fmt.js';
import {
  assignGridIndices,
  inferWaferFromXY,
  resolveGridPitch,
} from '../dist/packages/core/inference/index.js';

function approxEqual(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
}

function buildSampleDies() {
  return [
    { id: '0_0', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10, testValues: { 0: 0.9 }, hbin: 1 },
    { id: '1_0', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10, testValues: { 0: 0.7 }, hbin: 2 },
    { id: '0_1', x: 0, y: 1, physX: 0, physY: 10, width: 10, height: 10, testValues: { 0: 0.8 }, hbin: 1 },
    { id: '1_1', x: 1, y: 1, physX: 10, physY: 10, width: 10, height: 10, testValues: { 0: 0.6 }, hbin: 2 },
  ];
}

test('core geometry, data mapping, sequencing, and reticle helpers stay stable', () => {
  const wafer = createWafer({
    diameter: 40,
    notch: { type: 'bottom' },
    metadata: { lot: 'LOT-001', waferNumber: 1 },
  });

  assert.equal(wafer.radius, 20);
  assert.deepEqual(wafer.center, { x: 0, y: 0 });
  assert.equal(wafer.notch?.length, 15.88);
  // SEMI M1 primary flat lengths
  for (const [diameter, length] of [[50.8, 15.88], [76.2, 22.22], [100, 32.5], [125, 42.5], [150, 57.5]]) {
    assert.equal(createWafer({ diameter, notch: { type: 'bottom' } }).notch?.length, length);
  }

  const dies = generateDies(wafer, { width: 10, height: 10, gridSize: 2 });
  assert.equal(dies.length, 25);
  assert.ok(dies.some((die) => die.id === '0_0'));

  const clipped = clipDiesToWafer(dies, wafer, { width: 10, height: 10 });
  assert.ok(clipped.length < dies.length);
  assert.ok(clipped.every((die) => die.insideWafer === true));
  assert.ok(clipped.some((die) => die.partial));

  const oriented = applyOrientation([
    { id: '1_0', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10 },
    { id: '0_1', x: 0, y: 1, physX: 0, physY: 10, width: 10, height: 10 },
  ], createWafer({ diameter: 100, orientation: 90 }));
  assert.equal(Math.round(oriented[0].physX), 0);
  assert.equal(Math.round(oriented[0].physY), -10);

  const transformed = transformDies(oriented, { rotation: 90, flipX: true }, wafer.center);
  assert.equal(Math.round(transformed[0].physX), 10);
  assert.equal(Math.abs(Math.round(transformed[0].physY)), 0);

  const sequenced = applyProbeSequence([
    { id: '0_1', x: 0, y: 1, physX: 0, physY: 10, width: 10, height: 10 },
    { id: '1_1', x: 1, y: 1, physX: 10, physY: 10, width: 10, height: 10 },
    { id: '0_0', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10 },
    { id: '1_0', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10 },
  ], { type: 'snake' });
  assert.deepEqual(
    sequenced.map((die) => `${die.id}:${die.probeIndex}`),
    ['0_1:0', '1_1:1', '1_0:2', '0_0:3'],
  );

  const customSequenced = applyProbeSequence([
    { id: 'a', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10 },
    { id: 'b', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10 },
  ], { type: 'custom', customOrder: ['b', 'a'] });
  assert.deepEqual(customSequenced.map((die) => die.probeIndex), [1, 0]);

  const reticles = generateReticleGrid(wafer, { width: 2, height: 2, diePitchX: 10, diePitchY: 10 });
  const shiftedReticles = generateReticleGrid(wafer, {
    width: 2,
    height: 2,
    diePitchX: 10,
    diePitchY: 10,
    anchorDie: { x: 1, y: 1 },
  });
  assert.ok(reticles.length > 0);
  assert.ok(reticles.every((reticle) => reticle.width === 20 && reticle.height === 20));
  assert.notDeepEqual(
    reticles.slice(0, 3).map((reticle) => `${reticle.x},${reticle.y}`),
    shiftedReticles.slice(0, 3).map((reticle) => `${reticle.x},${reticle.y}`),
  );
});

test('aggregation, inference, classification, formatting, and color helpers are deterministic', () => {
  const diesByWafer = [
    [
      { id: '0_0', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10, testValues: { 0: 1 }, hbin: 2 },
      { id: '1_0', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10, testValues: { 0: 9 }, hbin: 1 },
    ],
    [
      { id: '0_0', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10, testValues: { 0: 3 }, hbin: 2 },
      { id: '1_0', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10, testValues: { 0: 7 }, hbin: 2 },
    ],
    [
      { id: '0_0', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10, testValues: { 0: 5 }, hbin: 1 },
      { id: '1_0', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10, testValues: { 0: 11 }, hbin: 2 },
    ],
  ];

  assert.deepEqual(aggregateValues(diesByWafer, 'mean').find((die) => die.x === 0 && die.y === 0)?.testValues, { 0: 3 });
  assert.deepEqual(aggregateValues(diesByWafer, 'median').find((die) => die.x === 0 && die.y === 0)?.testValues, { 0: 3 });
  approxEqual(
    aggregateValues(diesByWafer, 'stddev').find((die) => die.x === 0 && die.y === 0)?.testValues?.[0] ?? 0,
    Math.sqrt(4),
  );
  assert.deepEqual(aggregateValues(diesByWafer, 'min').find((die) => die.x === 0 && die.y === 0)?.testValues, { 0: 1 });
  assert.deepEqual(aggregateValues(diesByWafer, 'max').find((die) => die.x === 0 && die.y === 0)?.testValues, { 0: 5 });
  assert.deepEqual(aggregateValues(diesByWafer, 'count').find((die) => die.x === 0 && die.y === 0)?.testValues, { 0: 3 });
  assert.deepEqual(aggregateBinCounts(diesByWafer, 2).find((die) => die.x === 0 && die.y === 0)?.testValues, { 0: 2 });

  assert.deepEqual(classifyDie({ id: '1_1', x: 1, y: 1, physX: 9, physY: 9, width: 1, height: 1 }, createWafer({ diameter: 20 }), { ringCount: 4 }), { ring: 4, quadrant: 'NE' });
  assert.equal(getRingLabel(1, 1), 'Full Wafer');
  assert.equal(getRingLabel(1, 2), 'Ring 1 (core)');
  assert.equal(getRingLabel(2, 2), 'Ring 2 (edge)');
  assert.equal(getRingLabel(3, 5), 'Ring 3');
  assert.equal(getRingLabel(1, 4), 'Ring 1 (core)');
  assert.equal(getRingLabel(4, 4), 'Ring 4 (edge)');

  assert.deepEqual(assignGridIndices([
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ]), {
    indices: [{ x: -1, y: -1 }, { x: 0, y: 0 }],
    offsetX: 1,
    offsetY: 1,
    confidence: 1,
  });

  const inferredWafer = inferWaferFromXY([
    { x: 90, y: 0 },
    { x: -90, y: 0 },
    { x: 0, y: 90 },
    { x: 0, y: -90 },
  ]);
  assert.deepEqual(inferredWafer, {
    center: { x: 0, y: 0 },
    diameter: 200,
    radius: 100,
    confidence: 1,
    method: 'snapped-200mm',
  });

  assert.deepEqual(resolveGridPitch([
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 0, y: 1 },
    { x: 2, y: 1 },
  ]), {
    pitchX: 1,
    pitchY: 0.5,
    units: 'normalized',
    confidence: 0.5,
  });
  assert.deepEqual(resolveGridPitch([], { width: 11 }), {
    pitchX: 11,
    pitchY: 11,
    units: 'mm',
    confidence: 0,
  });

  // Case 4 (diameter only, no die size): an asymmetric/circular grid where the
  // widest row and tallest column don't line up on both axes at once — every
  // die's corner must still fit inside the given diameter (containment clamp),
  // even though the naive per-axis "spans the full diameter" estimate would
  // place some corners outside it.
  {
    const asymmetricGrid = [];
    for (let y = -8; y <= 8; y++) {
      const halfWidth = Math.round(12 * Math.sqrt(1 - (y / 8.5) ** 2));
      for (let x = -halfWidth; x <= halfWidth; x++) asymmetricGrid.push({ x, y });
    }
    const diameter = 300;
    const asymmetricPitch = resolveGridPitch(asymmetricGrid, undefined, diameter);
    const radius = diameter / 2;
    const xs = asymmetricGrid.map(p => p.x), ys = asymmetricGrid.map(p => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    for (const p of asymmetricGrid) {
      const cornerDist = Math.hypot(
        asymmetricPitch.pitchX * (Math.abs(p.x - cx) + 0.5),
        asymmetricPitch.pitchY * (Math.abs(p.y - cy) + 0.5),
      );
      assert.ok(cornerDist <= radius + 1e-9, `die (${p.x},${p.y}) corner at ${cornerDist} exceeds radius ${radius}`);
    }

    // The clamp only ever shrinks the naive per-axis estimate (never grows it)
    // and preserves its aspect ratio.
    const xs2 = asymmetricGrid.map(p => p.x), ys2 = asymmetricGrid.map(p => p.y);
    const naiveX = diameter / (Math.max(...xs2) - Math.min(...xs2) + 1);
    const naiveY = diameter / (Math.max(...ys2) - Math.min(...ys2) + 1);
    assert.ok(asymmetricPitch.pitchX <= naiveX + 1e-9);
    assert.ok(asymmetricPitch.pitchY <= naiveY + 1e-9);
    approxEqual(asymmetricPitch.pitchY / asymmetricPitch.pitchX, naiveY / naiveX);
  }

  assert.equal(fmt(0), '0');
  assert.equal(fmt(1234), '1234');
  assert.equal(fmt(1e6, undefined, 'engineering'), '1.00E+6');
  assert.equal(fmt(2e-6, 'A'), '2.00 µA');
  assert.equal(fmtColorbarAxis(1e-6, 'Idsat', 'A').axisLabel, 'Idsat (µA)');
  assert.equal(fmtColorbarAxis(1e-6, 'Idsat', 'A').tickFmt(2e-6), '2.00');

  // Bin colour follows passBins, not the number: bin 1 passes by default.
  const binColors = resolveBinColors([{ hbin: 1 }, { hbin: 2 }, { hbin: 2 }], { passBins: [1] });
  assert.equal(binColors.hard.get(1), dataColorsFor('classic').bins.pass[0]);
  assert.equal(binColors.hard.get(2), dataColorsFor('classic').bins.fail[0]);
  assert.equal(valueToGreyscale(1), 'rgb(230,230,230)');
  assert.equal(contrastTextColor('#ffffff'), '#000000');
  assert.equal(contrastTextColor('#000000'), '#ffffff');

  assert.equal(dataColorsFor('classic').label, 'Classic');
  assert.ok(listBinColorSchemes().some((scheme) => scheme.name === 'accessible'));
  assert.ok(listValueColorSchemes().some((scheme) => scheme.name === 'default'));

  registerValueColorScheme('custom-suite', {
    label: 'Custom Suite',
    forValue: (t) => `value-${t.toFixed(2)}`,
  });
  assert.equal(getValueColorScheme('custom-suite').label, 'Custom Suite');
  assert.ok(listValueColorSchemes().some((scheme) => scheme.name === 'custom-suite'));
});

test('renderer scene assembly preserves the public contract', async () => {
  const wafer = createWafer({
    diameter: 60,
    metadata: {
      lot: 'LOT-001',
      waferNumber: 1,
      testDate: '2026-04-21',
      testProgram: 'CP1',
      temperature: 25,
    },
  });

  const dies = applyProbeSequence(buildSampleDies(), { type: 'snake' });
  const reticles = generateReticleGrid(wafer, { width: 2, height: 2, diePitchX: 10, diePitchY: 10 });

  const hbinDefs = [{ bin: 1, name: 'Pass', color: '#00aa00' }];
  const sbinDefs = [{ bin: 2, name: 'SoftFail', color: '#aa0000' }];
  const scene = buildView(wafer, dies, {
    plotMode: 'hardBin',
    // BinDef.color applies by default now — no 'custom' scheme to select.
    showDieLabels: true,
    showReticle: true,
    showProbePath: true,
    showRingBoundaries: true,
    showQuadrantBoundaries: true,
    showXYIndicator: true,
    ringCount: 4,
    reticles,
    highlightBin: 1,
    testDefs: [{ testNumber: 0, name: 'Idsat', unit: 'A' }],
  }, { hbinDefs, sbinDefs });

  assert.equal(scene.metadata?.lot, 'LOT-001');
  assert.equal(scene.valueRange[0], 0.6);
  assert.equal(scene.valueRange[1], 0.9);
  assert.ok(scene.rectangles.some((rect) => rect.fill === '#00aa00'));
  assert.ok(scene.rectangles.some((rect) => rect.fill === '#e8e9ea'));
  assert.ok(scene.texts.some((text) => text.text === '+X'));
  assert.ok(scene.texts.some((text) => text.text === '+Y'));
  const firstDie = scene.dies[0];
  const hoverText = buildHoverText(firstDie, 'hardBin', { hbinDefs, sbinDefs });
  assert.ok(hoverText.includes('Die ('));
  assert.ok(hoverText.includes('HBin:'));
  assert.ok(scene.overlays.some((overlay) => overlay.kind === 'wafer-boundary'));
  assert.ok(scene.overlays.some((overlay) => overlay.kind === 'reticle'));
  assert.ok(scene.overlays.some((overlay) => overlay.kind === 'probe-path'));
  assert.ok(scene.overlays.some((overlay) => overlay.kind === 'ring-boundary'));
  assert.ok(scene.overlays.some((overlay) => overlay.kind === 'quadrant-boundary'));
  assert.ok(scene.overlays.some((overlay) => overlay.kind === 'xy-indicator'));

  assert.equal(getDieKey({ x: 3, y: -2 }), '3,-2');

  // No longer a public export (0.22.0) — imported from its module so the coverage
  // survives the surface reduction. Asserted here rather than deleted because this
  // is the only check that the overlay emits one text run per die.
  const { generateTextOverlay } = await import('../dist/packages/renderer/buildView.js');
  const textOverlay = generateTextOverlay(dies, null, {
    plotMode: 'value',
    colorFns: { forValue: getValueColorScheme('default').forValue, forBin: () => '#000000' },
    normalize: (v) => v,
    activeTest: 0,
    valueRange: [0.6, 0.9],
    testDefs: [{ testNumber: 0, name: 'Idsat', unit: 'A' }],
  });
  assert.equal(textOverlay.length, dies.length);
});

test('error conditions are properly validated', () => {
  // createWafer validation
  assert.throws(() => createWafer({ diameter: 0 }), /diameter must be > 0/);
  assert.throws(() => createWafer({ diameter: -10 }), /diameter must be > 0/);

  // applyProbeSequence validation
  const dies = [
    { id: 'a', x: 0, y: 0, physX: 0, physY: 0, width: 10, height: 10 },
    { id: 'b', x: 1, y: 0, physX: 10, physY: 0, width: 10, height: 10 },
  ];

  assert.throws(() => applyProbeSequence(dies, { type: 'custom' }), /customOrder is required/);
  assert.throws(() => applyProbeSequence(dies, { type: 'custom', customOrder: ['a', 'c'] }), /die IDs not found in customOrder: b/);
});

test('inference functions handle edge cases', () => {
  // assignGridIndices with empty input
  const emptyGrid = assignGridIndices([]);
  assert.deepEqual(emptyGrid.indices, []);
  assert.equal(emptyGrid.confidence, 1); // Empty input has default confidence

  // assignGridIndices with single point
  const singlePoint = assignGridIndices([{ x: 0, y: 0 }]);
  assert.deepEqual(singlePoint.indices, [{ x: 0, y: 0 }]);
  assert.equal(singlePoint.confidence, 1); // Single integer point has full confidence

  // inferWaferFromXY with insufficient points
  const insufficient = inferWaferFromXY([{ x: 0, y: 0 }]);
  assert.equal(insufficient.confidence, 0.5); // Single point at origin has low confidence

  // inferWaferFromXY with collinear points
  const collinear = inferWaferFromXY([
    { x: -50, y: 0 },
    { x: 0, y: 0 },
    { x: 50, y: 0 },
  ]);
  assert.ok(collinear.confidence < 1); // Collinear points have lower confidence

  // resolveGridPitch with empty input
  const emptyPitch = resolveGridPitch([]);
  assert.equal(emptyPitch.confidence, 0);
  assert.equal(emptyPitch.units, 'normalized');

  // resolveGridPitch with single point
  const singlePitch = resolveGridPitch([{ x: 0, y: 0 }]);
  assert.equal(singlePitch.confidence, 0.4);
});

test('buildHoverText shows only per-die metadata — wafer-level facts belong to the identity header/badge, not the hover', () => {
  const die = { id: '0_0', x: 0, y: 0, physX: 0, physY: 0, width: 1, height: 1, hbin: 1 };
  // A wafer-level facts object is no longer accepted at all — wmap's own
  // identity header (renderWaferMap) / card header (renderWaferGallery)
  // is the one place lot/waferId/product/etc. are shown, so repeating them
  // on every die's hover would just be duplication. Only genuinely per-die
  // `die.metadata` belongs here.
  const waferMeta = { lot: 'LOT-001', product: 'WidgetA', testProgram: 'PGM_X', waferId: 'W01', temperature: 25 };

  const base = buildHoverText(die, 'hardBin', { waferMeta });
  assert.ok(!base.includes('Lot:'), 'wafer-level facts must not leak into the hover');
  assert.ok(!base.includes('Product:'), 'wafer-level facts must not leak into the hover');

  // A genuinely per-die annotation (die.metadata) still appears, Title-Cased
  // (prettyKey) — same resolution the die-list/CSV columns use.
  const dieWithMetadata = { ...die, metadata: { testProgram: 'PGM_RETEST', site: 3 } };
  const withDieMeta = buildHoverText(dieWithMetadata, 'hardBin', { waferMeta });
  assert.ok(withDieMeta.includes('Test Program: PGM_RETEST'), 'per-die metadata appears');
  assert.ok(withDieMeta.includes('Site: 3'), 'genuinely per-die annotation appears');
  assert.ok(!withDieMeta.includes('Lot:'), 'wafer-level facts still absent alongside per-die metadata');

  // A metadataFields label wins over the auto prettyKey label — same
  // resolution the die-list/CSV columns use.
  const labelled = buildHoverText(dieWithMetadata, 'hardBin', {
    metadataFields: [{ key: 'site', label: 'Site number' }],
  });
  assert.ok(labelled.includes('Site number: 3'), 'declared metadataFields label wins');

  // No per-die metadata at all → no metadata lines, no crash.
  const none = buildHoverText(die, 'hardBin');
  assert.ok(none.includes('Die ('));
  assert.ok(!none.includes('Lot:'));
});
