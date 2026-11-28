// Data colour schemes: one choice that reaches every colour standing for data. Every role of every scheme is measured under
// simulated colour blindness (Machado 2009, full severity) as CIELAB ΔE76, step by step, not just at its ends.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { buildView } from '../dist/packages/renderer/buildView.js';
import {
  dataColorsFor, dataColorsName, listDataColorSchemes, registerDataColorScheme, ratingT, ratingColor, signedColor, countColor, measuredColor,
  shortfallRgb, valueSchemeFor, valueColorFn, passFailFillsFor, legacyDataColors, migrateColorOptions, RATING_BREAKS,
} from '../dist/packages/renderer/dataColors.js';
import { binColorsForMaps } from '../dist/packages/renderer/binColors.js';
import { WAFER_PREFERENCE_KEYS } from '../dist/packages/canvas-adapter/renderWaferMap.js';

const MACHADO = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const KINDS = Object.keys(MACHADO);
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const seen = (rgb, kind) => { const l = rgb.map(lin); return MACHADO[kind].map(r => Math.min(1, Math.max(0, r[0] * l[0] + r[1] * l[1] + r[2] * l[2]))); };
const lab = ([r, g, b]) => {
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b, Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
};
const apart = (a, b, kind) => { const x = lab(seen(a, kind)), y = lab(seen(b, kind)); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const NAMES = ['classic', 'okabe-ito', 'calm', 'vivid', 'night'];

/** The smallest step between neighbours of an 11-step ramp, and between its two ends, worst of the four visions. */
function steps(f) {
  const ramp = Array.from({ length: 11 }, (_, i) => f(i / 10));
  let step = Infinity, ends = Infinity;
  for (const k of KINDS) {
    for (let i = 1; i < ramp.length; i++) step = Math.min(step, apart(ramp[i - 1], ramp[i], k));
    ends = Math.min(ends, apart(ramp[0], ramp[10], k));
  }
  return { step, ends };
}

test('five schemes, Classic first and the default; an unknown name is Classic', () => {
  assert.deepEqual(listDataColorSchemes().map(s => s.name).slice(0, 5), NAMES);
  assert.equal(dataColorsName(undefined), 'classic');
  assert.equal(dataColorsName('no-such-scheme'), 'classic');
  assert.equal(dataColorsFor('no-such-scheme'), dataColorsFor('classic'));
});

// Floors are under what each stop set measured when it was chosen (notes/tools/data-colours): a step of 11, worst vision.
for (const name of NAMES) {
  const s = dataColorsFor(name);
  for (const dark of [false, true]) {
    const tag = `${name}${dark ? ', dark' : ''}`;
    test(`rating scale — every step apart, the ends well apart (${tag})`, () => {
      const m = steps(t => ratingColor(t, s, dark));
      // A dark card leaves much less lightness to spend than a light one (a bright worst down to a deep best that must still clear
      // the card), so its floor is lower: between the top two key points the ends are well apart, and the key is read by its ticks.
      assert.ok(m.step >= (dark ? 1.4 : 5), `smallest step ${m.step.toFixed(1)}`);
      assert.ok(m.ends >= 50, `ends ${m.ends.toFixed(1)}`);
    });
    test(`signed scale — the ends well apart, every step visible (${tag})`, () => {
      const m = steps(t => signedColor(t, s, dark));
      assert.ok(m.ends >= (dark ? 25 : 30), `ends ${m.ends.toFixed(1)}`);
      assert.ok(m.step >= 4, `smallest step ${m.step.toFixed(1)}`);
    });
    test(`counts scale — none is quiet, every step apart (${tag})`, () => {
      const m = steps(t => countColor(t, s, dark));
      assert.ok(m.step >= 4.5 - (dark ? 0.6 : 0), `smallest step ${m.step.toFixed(1)}`);
      assert.notDeepEqual(countColor(0.02, s, dark), countColor(0, s, dark), 'one is not none');
    });
  }
  test(`measured ramp — every step apart (${name})`, () => {
    const m = steps(t => measuredColor(t, s));
    assert.ok(m.step >= 4.5, `smallest step ${m.step.toFixed(1)}`);
  });
  test(`categories — the first eight told apart under every vision (${name})`, () => {
    let closest = Infinity;
    const c = s.categories.slice(0, 8).map(hex);
    for (const k of KINDS) for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) closest = Math.min(closest, apart(c[i], c[j], k));
    assert.ok(closest >= 10, `closest pair ${closest.toFixed(1)}`);
  });
}

test('the rating scale\'s good end is a colour of its own, never the quiet grey of counts', () => {
  for (const name of NAMES) {
    const s = dataColorsFor(name);
    for (const dark of [false, true]) {
      const good = ratingColor(1, s, dark), quiet = countColor(0, s, dark);
      assert.ok(Math.hypot(...good.map((v, i) => v - quiet[i])) > 40, `${name}${dark ? ' dark' : ''}`);
    }
  }
});

test('the yield key is linear from 0% to 100%: equal distances on it are equal differences in yield', () => {
  assert.deepEqual([...RATING_BREAKS], [0, 25, 50, 75, 100]);
  for (const p of [0, 7, 15, 25, 45, 50, 62.5, 75, 93, 98, 100]) assert.ok(Math.abs(ratingT(p) - p / 100) < 1e-12, `${p}%`);
  assert.equal(ratingT(-5), 0);
  assert.equal(ratingT(120), 1);
  assert.ok(ratingT(15) > ratingT(5) && ratingT(45) > ratingT(15), 'a lot yielding 15% is told apart from one yielding 45% and from 5%');
  assert.ok(Math.abs((ratingT(99) - ratingT(95)) - (ratingT(80) - ratingT(76))) < 1e-12, 'four points are the same distance anywhere on the key');
  assert.equal(ratingT(NaN), 0);
});

test('shortfall tints come from the rating scale\'s bad side, never its good side, each stronger than the last', () => {
  for (const name of NAMES) {
    const s = dataColorsFor(name);
    const good = ratingColor(1, s, false), worst = ratingColor(0, s, false);
    const steps3 = [1, 2, 3].map(n => shortfallRgb(n, s));
    steps3.forEach((c, i) => {
      const toGood = Math.hypot(...c.map((v, k) => v - good[k])), toWorst = Math.hypot(...c.map((v, k) => v - worst[k]));
      assert.ok(toWorst < toGood, `${name} step ${i + 1} is nearer the bad end`);
    });
    const d = steps3.map(c => Math.hypot(...c.map((v, k) => v - worst[k])));
    assert.ok(d[0] > d[1] && d[1] > d[2] - 1e-9, `${name}: stronger with each step`);
  }
});

test('one rule for which role colours a map: counts, signed or measured; Reverse for measured only', () => {
  assert.deepEqual(valueSchemeFor('stackedFails'), { role: 'counts', reversible: false });
  assert.deepEqual(valueSchemeFor('stackedBins'), { role: 'counts', reversible: false });
  assert.deepEqual(valueSchemeFor('value', { signed: true }), { role: 'signed', reversible: false });
  assert.deepEqual(valueSchemeFor('value'), { role: 'measured', reversible: true });
  assert.deepEqual(valueSchemeFor('stackedValues'), { role: 'measured', reversible: true });
  const f = valueColorFn('calm', 'measured', false, false), r = valueColorFn('calm', 'measured', true, false);
  assert.equal(f(0), r(1));
});

test('the pass/fail display follows the scheme: Okabe-Ito keeps pass and fail apart under every vision', () => {
  for (const name of NAMES) {
    const p = passFailFillsFor(name);
    assert.deepEqual(p, dataColorsFor(name).passFail);
    assert.ok(apart(hex(p.pass), hex(p.failHigh), 'normal') > 30, `${name}: pass against a high fail`);
  }
  const ok = passFailFillsFor('okabe-ito');
  for (const kind of KINDS) assert.ok(apart(hex(ok.pass), hex(ok.failHigh), kind) > 35, `okabe-ito, ${kind}`);
});

test('one preference: dataColors is saved; the old two are not preference keys', () => {
  assert.ok(WAFER_PREFERENCE_KEYS.includes('dataColors'));
  assert.ok(WAFER_PREFERENCE_KEYS.includes('reverseValueScheme'));
  assert.ok(!WAFER_PREFERENCE_KEYS.includes('binColorScheme') && !WAFER_PREFERENCE_KEYS.includes('valueColorScheme'));
});

test('the deprecated options are read for one release as a hint: accessible is Okabe-Ito, anything else is ignored', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    assert.equal(legacyDataColors('accessible', undefined), 'okabe-ito');
    assert.equal(legacyDataColors('default', 'default'), undefined);
    assert.equal(legacyDataColors('my-palette', 'plasma'), undefined);
    assert.deepEqual(migrateColorOptions({ binColorScheme: 'accessible', showAxes: true }), { dataColors: 'okabe-ito', showAxes: true });
    assert.deepEqual(migrateColorOptions({ binColorScheme: 'accessible', dataColors: 'calm' }), { dataColors: 'calm' }, 'an explicit choice wins');
    assert.deepEqual(migrateColorOptions({ showAxes: true }), { showAxes: true });
  } finally { console.warn = warn; }
});

test('a host can add a scheme, and binColorsForMaps takes a scheme', () => {
  const calm = dataColorsFor('calm');
  registerDataColorScheme('house', { ...calm, label: 'House', bins: { pass: ['#00ff00'], fail: ['#ff0000'] } });
  assert.ok(listDataColorSchemes().some(s => s.name === 'house' && s.label === 'House'));
  const results = [{ x: 0, y: 0, hbin: 1 }, { x: 1, y: 0, hbin: 2 }];
  const map = buildWaferMap({ results, dieConfig: { width: 10, height: 10 }, waferConfig: { diameter: 100 }, passBins: [1] });
  assert.equal(binColorsForMaps([map], { dataColors: 'house' }).hard.get(1), '#00ff00');
  assert.equal(binColorsForMaps([map], { dataColors: 'calm' }).hard.get(1), calm.bins.pass[0]);
  assert.equal(binColorsForMaps([map]).hard.get(1), dataColorsFor('classic').bins.pass[0]);
  assert.throws(() => registerDataColorScheme('broken', { ...calm, bins: { pass: [], fail: ['#f00'] } }));
});

test('a view draws every colour from its scheme: dies, bins and the pass/fail display', () => {
  const results = Array.from({ length: 6 }, (_, x) => ({ x, y: 0, hbin: x < 4 ? 1 : 2, testValues: { 0: x } }));
  const map = buildWaferMap({ results, dieConfig: { width: 10, height: 10 }, waferConfig: { diameter: 100 }, testDefs: [{ testNumber: 0, name: 'T', limitLow: 1, limitHigh: 4 }], passBins: [1] });
  const view = o => buildView(map.wafer, map.dies, { passBins: [1], ringCount: 4, testDefs: map.testDefs, ...o });
  for (const name of NAMES) {
    const bins = view({ plotMode: 'hardBin', dataColors: name });
    assert.equal(bins.dataColors, name);
    assert.equal(bins.binColors.hard.get(1), dataColorsFor(name).bins.pass[0]);
    assert.equal(bins.binColors.hard.get(2), dataColorsFor(name).bins.fail[0]);
    const spec = view({ plotMode: 'value', activeTest: 0, passFailDisplay: 'spec', dataColors: name });
    assert.deepEqual(spec.passFailFills, dataColorsFor(name).passFail);
  }
  const a = view({ plotMode: 'value', activeTest: 0, dataColors: 'calm' }).rectangles.map(r => r.fill);
  const b = view({ plotMode: 'value', activeTest: 0, dataColors: 'vivid' }).rectangles.map(r => r.fill);
  assert.notDeepEqual(a, b, 'the measured ramp follows the scheme');
});

// ── No data colour is written down outside the registry ─────────────────────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('the consumers of data colours hold no colour literals of their own: the registry is the one place', () => {
  const files = [
    'renderer/binColors.ts', 'renderer/categoryColors.ts', 'canvas-adapter/cellShade.ts', 'canvas-adapter/panelTable.ts',
    'canvas-adapter/maplessSummary.ts', 'canvas-adapter/charts/palette.ts', 'canvas-adapter/charts/divergingScale.ts',
    'canvas-adapter/charts/correlation.ts', 'canvas-adapter/charts/regionYieldDiagram.ts', 'canvas-adapter/charts/commonality.ts',
    'stats/presentation.ts',
  ];
  const offenders = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, 'packages', f), 'utf8').split('\n');
    src.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
      if (/['"`]#[0-9a-fA-F]{3,8}['"`]/.test(code)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  // Not data: the grey of a capability bar with no limits, a theme's default card and text, and a canvas fallback black.
  assert.deepEqual(offenders.filter(o => !/#999999|DEFAULT_QUIET|return '#000'|'#111' : '#fff'/.test(o)), []);
});

test('registerDataColorScheme — rejects a scheme without passFail or quantity, and colours not written as #rrggbb', () => {
  const calm = dataColorsFor('calm');
  const { passFail: _p, ...noPassFail } = calm;
  assert.throws(() => registerDataColorScheme('no-pass-fail', noPassFail), /passFail/);
  assert.throws(() => registerDataColorScheme('short-hex', { ...calm, quantity: '#abc' }), /#rrggbb/);
  assert.throws(() => registerDataColorScheme('rgb-text', { ...calm, measured: ['rgb(0,0,0)', '#ffffff'] }), /#rrggbb/);
  assert.ok(!listDataColorSchemes().some((s) => ['no-pass-fail', 'short-hex', 'rgb-text'].includes(s.name)), 'nothing was registered');
});

// A yield has no neutral middle: the rating scale's lightness runs one way only (a pale middle would make 50% and 100% look
// alike in greyscale and leave the common yields looking empty).
test('the rating scale\'s lightness changes one way only, worst the strongest, in every scheme and theme', () => {
  const Y = ([r, g, b]) => 0.2126729 * lin(r) + 0.7151522 * lin(g) + 0.072175 * lin(b);
  for (const name of NAMES) {
    const s = dataColorsFor(name);
    for (const dark of [false, true]) {
      const ys = Array.from({ length: 21 }, (_, i) => Y(ratingColor(i / 20, s, dark)));
      const diffs = ys.slice(1).map((y, i) => y - ys[i]);
      assert.ok(diffs.every(d => (dark ? d <= 1e-9 : d >= -1e-9)), `${name}${dark ? ' dark' : ''}: ${ys.map(v => v.toFixed(2)).join(' ')}`);
      assert.ok(Math.abs(ys[20] - ys[0]) > 0.2, `${name}${dark ? ' dark' : ''}: the two ends differ in lightness`);
    }
  }
});

test('Greyscale draws a measured value in greys, lightest at the high end, and Reverse flips it; counts and signed ignore it', () => {
  const grey = valueColorFn('classic', 'measured', false, false, true);
  const lum = (css) => { const m = css.match(/\d+/g).map(Number); assert.equal(m[0], m[1]); assert.equal(m[1], m[2]); return m[0]; };
  const ramp = [0, 0.25, 0.5, 0.75, 1].map(t => lum(grey(t)));
  assert.deepEqual([...ramp].sort((a, b) => a - b), ramp, 'low is dark, high is light');
  assert.ok(ramp[0] > 0 && ramp[4] < 255, 'never pure black or white');
  const flipped = valueColorFn('classic', 'measured', true, false, true);
  assert.equal(flipped(0), grey(1));
  for (const role of ['counts', 'signed']) assert.equal(valueColorFn('classic', role, false, false, true)(0.7), valueColorFn('classic', role, false, false, false)(0.7));
});
