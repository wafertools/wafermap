// The colours of a value that runs either side of zero (canvas-adapter/charts/divergingScale.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { divergingRgb, divergingColor, darkTextOn, darkTextOnColor, plotGradient, ratingRgb, yieldColor } from '../dist/packages/canvas-adapter/charts/divergingScale.js';
import { resolveValueColorFn } from '../dist/packages/renderer/colorSchemes.js';
import { countColor, cssRgb, dataColorsFor, measuredColor, ratingColor, signedColor } from '../dist/packages/renderer/dataColors.js';

const CLASSIC = dataColorsFor('classic');

test('the signed scale: the scheme\'s below, a light neutral at the centre, the scheme\'s above', () => {
  assert.deepEqual(divergingRgb(0), signedColor(0, CLASSIC, false));
  assert.deepEqual(divergingRgb(0.5), [247, 247, 247]);
  assert.deepEqual(divergingRgb(1), signedColor(1, CLASSIC, false));
  assert.notDeepEqual(divergingRgb(0, 'calm'), divergingRgb(0, 'classic'), 'another scheme, other colours');
});

test('a value outside the key, or not a number, is held at the ends or the middle', () => {
  assert.deepEqual(divergingRgb(-3), divergingRgb(0));
  assert.deepEqual(divergingRgb(7), divergingRgb(1));
  assert.deepEqual(divergingRgb(NaN), divergingRgb(0.5));
  assert.equal(divergingColor(0.5), 'rgb(247, 247, 247)');
});

test('the ramp changes smoothly: neighbouring steps are close, and the middle is the lightest', () => {
  let lightest = 0, at = 0;
  for (let i = 0; i <= 100; i++) {
    const [r, g, b] = divergingRgb(i / 100);
    const sum = r + g + b;
    if (sum > lightest) { lightest = sum; at = i; }
    if (i > 0) {
      const [pr, pg, pb] = divergingRgb((i - 1) / 100);
      assert.ok(Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb) < 40, `step ${i}`);
    }
  }
  assert.equal(at, 50);
});

test('dark text on the light cells, white on the dark ones', () => {
  assert.equal(darkTextOn(divergingRgb(0.5)), true, 'the neutral middle');
  assert.equal(darkTextOn(ratingRgb(0)), false, 'the strongest rating colour');
});

test('a chart\'s measured value takes the reader\'s scheme and Reverse', () => {
  const measured = (t, scheme, reversed) => cssRgb(measuredColor(t, dataColorsFor(scheme), reversed));
  assert.equal(plotGradient(undefined, undefined, false, false, undefined, false, { dataColors: 'calm' })(0), measured(0, 'calm', false), 'the scheme\'s measured ramp, in a chart');
  assert.equal(plotGradient(undefined, undefined, false, false, undefined, false, { dataColors: 'calm', reverseValueScheme: true })(0), measured(1, 'calm', false), 'with its Reverse');
  assert.notEqual(plotGradient(undefined, undefined, false, false, undefined, false, { dataColors: 'calm' })(0), plotGradient(undefined, undefined, false, false, undefined, false, { dataColors: 'vivid' })(0));
  assert.equal(plotGradient(undefined, undefined, false, true, undefined, false, { dataColors: 'calm' })(1), cssRgb(ratingColor(1, dataColorsFor('calm'), false)), 'a yield keeps its own scale');
});

test('a chart\'s gradient: its own setting first, then the scheme\'s role for what the value is, and reversible', () => {
  assert.equal(plotGradient(undefined, undefined, true)(0.5), 'rgb(247, 247, 247)', 'rescaled around zero: the signed scale');
  const traffic = resolveValueColorFn('traffic');
  assert.equal(plotGradient('traffic', undefined, true)(0), traffic(0), 'a named gradient; the setting wins over the rescaling');
  assert.equal(plotGradient('traffic', true, false)(0), traffic(1), 'reversed');
  assert.equal(plotGradient(undefined, undefined, false, true)(0), cssRgb(ratingColor(0, CLASSIC, false)), 'a rating: the floor is the worst colour');
  assert.equal(plotGradient(undefined, undefined, false, true)(1), cssRgb(ratingColor(1, CLASSIC, false)), 'and the best is the best, a colour of its own');
  assert.equal(plotGradient(undefined, undefined, false, false, undefined, true)(0), cssRgb(countColor(0, CLASSIC, false)), 'a count: none is quiet');
  assert.equal(plotGradient('cividis', undefined, false, true)(0), resolveValueColorFn('cividis')(0), 'a setting wins over the rating');
  assert.equal(plotGradient(undefined, undefined, true, true)(0), cssRgb(signedColor(0, CLASSIC, false)), 'values rescaled around zero are signed, not a rating');
});

test('text colour for any CSS colour the gradients return', () => {
  assert.equal(darkTextOnColor('rgb(247, 247, 247)'), true);
  assert.equal(darkTextOnColor('rgb(33, 102, 172)'), false);
  assert.equal(darkTextOnColor('#fde725'), true, 'a pale yellow, written in hex');
  assert.equal(darkTextOnColor('#440154'), false, 'a deep purple');
  assert.equal(darkTextOnColor('#fff'), true);
  assert.equal(darkTextOnColor('not a colour'), false, 'white where it cannot tell');
});

// Colour vision is measured for every scheme and role in dataColors.test.mjs.
