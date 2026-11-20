// The stacked count maps default to the counts gradient on 0 to the number of wafers (renderer/buildView.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { buildView } from './fixtures/buildViewStated.mjs';
import { resolveValueColorFn } from '../dist/packages/renderer/colorSchemes.js';

const results = [];
for (let x = -3; x <= 3; x++) results.push({ x, y: 0, hbin: 1, testValues: { 0: Math.max(0, x) } });
const RESULT = buildWaferMap({ results, dieConfig: { width: 10, height: 10 }, waferConfig: { diameter: 100 } });

const build = (extra) => buildView(RESULT.wafer, RESULT.dies, { plotMode: 'stackedBins', isLotStack: true, lotSize: 4, ...extra });

test('a stacked count map defaults to the counts gradient on 0 to the wafer count', () => {
  const v = build({});
  assert.equal(v.valueColorScheme, 'counts');
  assert.deepEqual(v.valueRange, [0, 4]);
});

test('a gradient the caller names still wins, and a stacked value map keeps Viridis', () => {
  assert.equal(build({ valueColorScheme: 'default' }).valueColorScheme, 'default');
  assert.equal(build({ plotMode: 'stackedValues' }).valueColorScheme, 'default');
});

test('none is drawn in the quiet colour, a count is not', () => {
  const fills = build({}).rectangles.map(r => r.fill);
  const none = resolveValueColorFn('counts')(0);
  assert.ok(fills.includes(none), 'a die with none');
  assert.ok(fills.some(f => f !== none), 'a die with a count');
});
