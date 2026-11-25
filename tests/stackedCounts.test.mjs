// The stacked count maps default to the counts gradient on 0 to the number of wafers (renderer/buildView.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { buildView } from './fixtures/buildViewStated.mjs';
import { valueColorFn } from '../dist/packages/renderer/dataColors.js';

const results = [];
for (let x = -3; x <= 3; x++) results.push({ x, y: 0, hbin: 1, testValues: { 0: Math.max(0, x) } });
const RESULT = buildWaferMap({ results, dieConfig: { width: 10, height: 10 }, waferConfig: { diameter: 100 } });

const build = (extra) => buildView(RESULT.wafer, RESULT.dies, { plotMode: 'stackedBins', isLotStack: true, lotSize: 4, ...extra });

test('a stacked count map defaults to the counts gradient on 0 to the wafer count', () => {
  const v = build({});
  assert.equal(v.valueRole, 'counts');
  assert.deepEqual(v.valueRange, [0, 4]);
});

test('a count map always takes the counts gradient, whatever the reader chose; a stacked value map takes the reader\'s', () => {
  assert.equal(build({ dataColors: 'calm' }).valueRole, 'counts', 'a scheme\'s measured ramp never reaches a count map: it takes the scheme\'s counts');
  assert.equal(build({ dataColors: 'calm' }).dataColors, 'calm');
  assert.equal(build({ dataColors: 'calm', reverseValueScheme: true }).reverseValueScheme, false, 'nor does Reverse');
  assert.equal(build({ plotMode: 'stackedValues' }).valueRole, 'measured');
  assert.equal(build({ plotMode: 'stackedValues', dataColors: 'calm', reverseValueScheme: true }).reverseValueScheme, true);
});

test('none is drawn in the quiet colour, a count is not', () => {
  const fills = build({}).rectangles.map(r => r.fill);
  const none = valueColorFn('classic', 'counts', false, false)(0);
  assert.ok(fills.includes(none), 'a die with none');
  assert.ok(fills.some(f => f !== none), 'a die with a count');
});
