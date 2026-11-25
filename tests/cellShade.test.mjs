// The shades behind table cells (canvas-adapter/cellShade.ts): four rules, translucent so a table can be light or dark.

import test from 'node:test';
import assert from 'node:assert/strict';
import { signedShade, shadesAmong, shortfallShade, capabilityShade, outOfLimitsShade } from '../dist/packages/canvas-adapter/cellShade.js';

// The colours are the reader's data colour scheme, read through custom properties its renderer sets on its root
// (`setDataColorVars`): a shade names the property and its strength, and the fallback is Classic's.
const signed = (side, pct) => new RegExp(`^color-mix\\(in srgb, var\\(--wmap-data-signed-${side}, rgb\\([^)]*\\)\\) ${pct}%, transparent\\)$`);
const step = (n) => new RegExp(`^var\\(--wmap-data-shortfall-${n}, rgba\\([^)]*\\)\\)$`);

test('a value among its peers is blue below, warm above, stronger the further it is, and nothing at the average', () => {
  assert.equal(signedShade(0), undefined);
  assert.equal(signedShade(0.03), undefined, 'too close to the average to say anything');
  assert.equal(signedShade(NaN), undefined);
  assert.match(signedShade(-1), signed('low', 42), 'the scheme\'s below at full strength');
  assert.match(signedShade(1), signed('high', 42), 'the scheme\'s above');
  assert.match(signedShade(0.5), signed('high', 21), 'half as far, half as strong');
  assert.equal(signedShade(9), signedShade(1), 'held at the ends');
});

test('the shades among a set are measured from its mean, over its largest deviation', () => {
  { const [a, b, c] = shadesAmong([1, 2, 3]); assert.match(a, signed('low', 42)); assert.equal(b, undefined); assert.match(c, signed('high', 42)); }
  assert.deepEqual(shadesAmong([5]), [undefined], 'one value has no peers');
  assert.deepEqual(shadesAmong([4, 4, 4]), [undefined, undefined, undefined], 'equal values say nothing');
  { const [a, b, c] = shadesAmong([1, NaN, 3]); assert.match(a, signed('low', 42)); assert.equal(b, undefined, 'a missing value is left out and left unshaded'); assert.match(c, signed('high', 42)); }
});

test('a yield is tinted only when it falls short of its reference, by the summary report\'s rule', () => {
  assert.equal(shortfallShade(0), undefined, 'at the reference: nothing');
  assert.equal(shortfallShade(3), undefined, 'above it: nothing, so a lot with nothing wrong has no tint');
  assert.equal(shortfallShade(-0.5), undefined, 'under a point short: nothing');
  assert.match(shortfallShade(-1), step(1), 'a point short: light');
  assert.match(shortfallShade(-2), step(2), 'two points: medium');
  assert.match(shortfallShade(-4), step(3), 'four points: strong');
  assert.equal(shortfallShade(-30), shortfallShade(-4), 'and no stronger');
  assert.equal(shortfallShade(null), undefined);
  assert.equal(shortfallShade(undefined), undefined);
});

test('a Ppk is tinted only when marginal or poor, by the shortfall tint; a reading outside its limits takes the bad side of the good-to-bad scale', () => {
  assert.equal(capabilityShade(1.5), undefined, 'capable: nothing to say');
  assert.match(capabilityShade(1.1), step(2));
  assert.match(capabilityShade(0.5), step(3));
  assert.equal(capabilityShade(null), undefined);
  assert.match(outOfLimitsShade(), step(2), 'outside its limits is a shortfall tint, never the signed scale\'s upper colour');
});

test('values the table prints the same are not told apart by colour', () => {
  const show = v => v.toFixed(2);
  assert.deepEqual(shadesAmong([1.8001, 1.8004, 1.8002], show), [undefined, undefined, undefined]);
  assert.match(shadesAmong([1.8, 1.9, 2.0], show)[0], signed('low', 42), 'values that print differently are shaded as before');
});

test('a spread of under 1% of the mean is not coloured, even where the numbers print differently', () => {
  assert.deepEqual(shadesAmong([1.80, 1.81, 1.805]), [undefined, undefined, undefined]);
  assert.match(shadesAmong([1.8, 1.9, 2.0])[0], signed('low', 42));
});

test('the custom properties a renderer sets carry the scheme: its signed ends, quantity bar and shortfall steps from the rating scale\'s bad side', async () => {
  const { dataColorVars, listDataColorSchemes } = await import('../dist/packages/renderer/dataColors.js');
  for (const { name } of listDataColorSchemes()) {
    for (const dark of [false, true]) {
      const v = dataColorVars(name, dark);
      for (const k of ['--wmap-data-quantity', '--wmap-data-shortfall-1', '--wmap-data-shortfall-2', '--wmap-data-shortfall-3', '--wmap-data-signed-low', '--wmap-data-signed-high']) assert.ok(v[k], `${name} ${k}`);
    }
  }
  assert.notEqual(dataColorVars('calm', false)['--wmap-data-shortfall-3'], dataColorVars('night', false)['--wmap-data-shortfall-3']);
});
