// Parametric sweep maths: the curve, its crossing, and the separation at a level.
//
// The correctness that matters here is not the arithmetic but what the numbers
// are allowed to claim:
//
//  - x is the ORDINAL position unless the caller supplies real swept values,
//    because test numbers are identifiers and interpolating along them assumes
//    an even spacing the data never asserted
//  - a test with no data keeps its place in the sequence with count 0, so the
//    curve's shape is not silently closed up
//  - a crossing is only reported where the two series share an x
//  - a multiple crossing says so, instead of reporting the first as if it were
//    the only one
//  - a level neither curve reaches is null with a reason, not 0

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSweepData, previewXFromName, recordSweepTestNames } from '../dist/packages/stats/sweep.js';
import { NAME_PATTERN_EXAMPLES } from '../dist/packages/stats/sweepXFromName.js';
import { parseTestReference, parseExpression } from '../dist/packages/renderer/derivedTests/parser.js';

const defs = (numbers, extra = {}) =>
  numbers.map(n => ({ testNumber: n, name: `T${n}`, unit: 'V', ...extra }));

/** One die per row of `rows`; each row maps testNumber → value. */
const dies = (rows) => rows.map((testValues, i) => ({ x: i, y: 0, hbin: 1, testValues }));

const RISING  = [1010, 1011, 1012];
const FALLING = [1020, 1021, 1022];

/** Two dies whose medians rise 1→3 and fall 3→1, crossing in the middle. */
const CROSSING_DIES = dies([
  { 1010: 1, 1011: 2, 1012: 3, 1020: 3, 1021: 2, 1022: 1 },
  { 1010: 1, 1011: 2, 1012: 3, 1020: 3, 1021: 2, 1022: 1 },
]);

const SPEC = {
  id: 'sweep', title: 'Power Sweep',
  series: [
    { label: 'Rising',  tests: RISING },
    { label: 'Falling', tests: FALLING },
  ],
};

test('x is the ordinal position when no swept values are supplied', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), SPEC);
  assert.deepEqual(d.series[0].points.map(p => p.x), [0, 1, 2]);
  assert.deepEqual(d.series[0].points.map(p => p.testNumber), RISING);
  assert.equal(d.xLabel, 'Test');
});

test('supplied xValues become the axis and are used for interpolation', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), {
    ...SPEC,
    series: [
      { label: 'Rising',  tests: RISING,  xValues: [10, 20, 30] },
      { label: 'Falling', tests: FALLING, xValues: [10, 20, 30] },
    ],
  });
  assert.deepEqual(d.series[0].points.map(p => p.x), [10, 20, 30]);
  assert.equal(d.crossing.x, 20, 'the crossing is reported in swept units, not ordinals');
  assert.equal(d.xLabel, 'Sweep value');
});

test('mismatched xValues fall back to position and say so', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), {
    ...SPEC,
    series: [
      { label: 'Rising',  tests: RISING, xValues: [10, 20] },   // one short
      { label: 'Falling', tests: FALLING },
    ],
  });
  assert.deepEqual(d.series[0].points.map(p => p.x), [0, 1, 2]);
  assert.match(d.warnings[0], /2 x values for 3 tests/);
  assert.equal(d.crossing, null, 'an ordinal crossing must not be reported under a physical x label');
  assert.match(d.notMeasured, /not measured/);
});

test('median and spread band come from the population', () => {
  const d = buildSweepData(
    dies([{ 1010: 1 }, { 1010: 5 }, { 1010: 9 }]),
    defs([1010]),
    { id: 's', title: 'S', series: [{ label: 'A', tests: [1010] }] },
  );
  const p = d.series[0].points[0];
  assert.equal(p.median, 5);
  assert.equal(p.count, 3);
  assert.ok(p.p10 < p.median && p.p90 > p.median, 'band straddles the median');
});

test('a test with no data keeps its place with count 0', () => {
  const d = buildSweepData(
    dies([{ 1010: 1, 1012: 3 }]),          // 1011 never measured
    defs([1010, 1011, 1012]),
    { id: 's', title: 'S', series: [{ label: 'A', tests: [1010, 1011, 1012] }] },
  );
  const points = d.series[0].points;
  assert.equal(points.length, 3, 'the gap stays in the sequence');
  assert.equal(points[1].count, 0);
  assert.ok(Number.isNaN(points[1].median));
  assert.deepEqual(points.map(p => p.x), [0, 1, 2], 'positions do not close up');
});

test('non-finite values are excluded from the median', () => {
  const d = buildSweepData(
    dies([{ 1010: 2 }, { 1010: NaN }, { 1010: 4 }]),
    defs([1010]),
    { id: 's', title: 'S', series: [{ label: 'A', tests: [1010] }] },
  );
  assert.equal(d.series[0].points[0].count, 2);
  assert.equal(d.series[0].points[0].median, 3);
});

test('partial and edge-excluded dies are out of the population', () => {
  const all = [
    { x: 0, y: 0, hbin: 1, testValues: { 1010: 1 } },
    { x: 1, y: 0, hbin: 1, testValues: { 1010: 99 }, partial: true },
    { x: 2, y: 0, hbin: 1, testValues: { 1010: 99 }, edgeExcluded: true },
  ];
  const d = buildSweepData(all, defs([1010]), { id: 's', title: 'S', series: [{ label: 'A', tests: [1010] }] });
  assert.equal(d.series[0].points[0].count, 1);
  assert.equal(d.dieCount, 1, 'dieCount is the denominator behind every median');
});

// ── Crossing ──────────────────────────────────────────────────────────────────

test('a rising and a falling series cross in the middle', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), SPEC);
  assert.equal(d.crossing.x, 1);
  assert.equal(d.crossing.y, 2);
  assert.equal(d.crossing.multiple, false);
});

test('series that never cross report null', () => {
  const d = buildSweepData(
    dies([{ 1010: 1, 1011: 2, 1012: 3, 1020: 10, 1021: 11, 1022: 12 }]),
    defs([...RISING, ...FALLING]),
    SPEC,
  );
  assert.equal(d.crossing, null);
});

test('a multiple crossing is flagged, not reported as a single point', () => {
  // A weaves above and below B twice.
  const d = buildSweepData(
    dies([{ 1010: 0, 1011: 4, 1012: 0, 1020: 2, 1021: 2, 1022: 2 }]),
    defs([...RISING, ...FALLING]),
    SPEC,
  );
  assert.equal(d.crossing.multiple, true, 'one number cannot describe two crossings');
});

test('crossing is only measured where the two series share an x', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), {
    ...SPEC,
    series: [
      { label: 'Rising',  tests: RISING,  xValues: [0, 1, 2] },
      { label: 'Falling', tests: FALLING, xValues: [10, 11, 12] },   // disjoint
    ],
  });
  assert.equal(d.crossing, null, 'two sweeps over different x have no defined crossing');
});

test('crossing can be turned off', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), { ...SPEC, crossing: false });
  assert.equal(d.crossing, null);
});

// ── Separation ────────────────────────────────────────────────────────────────

test('separation is the horizontal distance between the curves at a level', () => {
  // Rising 1→3 over x 0..2, falling 3→1 over x 0..2. At y = 2 both are at x = 1.
  // At y = 2.5: rising reaches it at x = 1.5, falling at x = 0.5 → distance 1.
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), {
    ...SPEC, separationAt: [2, 2.5],
  });
  assert.equal(d.separations[0].distance, 0);
  assert.equal(d.separations[1].distance, 1);
});

test('a level neither curve reaches is null with a reason, never 0', () => {
  const d = buildSweepData(CROSSING_DIES, defs([...RISING, ...FALLING]), {
    ...SPEC, separationAt: [99],
  });
  assert.equal(d.separations[0].distance, null);
  assert.equal(d.separations[0].reason, 'first-series-never-reaches');
});

// ── Spec problems are reported, never silently drawn ──────────────────────────

test('an undeclared test is reported', () => {
  const d = buildSweepData(CROSSING_DIES, defs(RISING), SPEC);
  assert.ok(d.warnings.some(w => /test 1020 is not in this program/.test(w)));
});

test('a functional test in a sweep is reported and contributes no value', () => {
  const testDefs = [...defs([1010, 1012]), { testNumber: 1011, name: 'F', testType: 'F' }];
  const d = buildSweepData(
    dies([{ 1010: 1, 1012: 3, 1011: 1 }]),
    testDefs,
    { id: 's', title: 'S', series: [{ label: 'A', tests: [1010, 1011, 1012] }] },
  );
  assert.ok(d.warnings.some(w => /test 1011 is functional/.test(w)));
  assert.equal(d.series[0].points[1].count, 0, 'a functional verdict is not a measured value');
});

test('series measuring different units are reported', () => {
  const testDefs = [
    ...defs(RISING, { unit: 'V' }),
    ...defs(FALLING, { unit: 'A' }),
  ];
  const d = buildSweepData(CROSSING_DIES, testDefs, SPEC);
  assert.ok(d.warnings.some(w => /different units \(V and A\)/.test(w)));
});

test('an empty population still produces the sequence', () => {
  const d = buildSweepData([], defs([...RISING, ...FALLING]), SPEC);
  assert.equal(d.series[0].points.length, 3);
  assert.equal(d.series[0].points[0].count, 0);
  assert.equal(d.crossing, null);
  assert.equal(d.dieCount, 0);
});

// ── The V: two monotonic curves crossing near the bottom ─────────────────────
//
// The shape a SET/RESET threshold sweep makes, and the one the crossing and
// width measurements exist for. Each LINE is monotonic — it is the PAIR that
// traces the V — which is what makes a width unambiguous: a level above the
// crossing meets each curve exactly once.

test('two curved monotonic lines crossing low report the crossing and a widening V', () => {
  // SET falls, RESET rises, both quadratic so the V has a rounded bottom.
  // set(t) = 0.2 + 2.8(1-t)²   reset(t) = 0.2 + 2.8t²   → cross at t=0.5, y=0.9
  const N = 9;
  const xs = Array.from({ length: N }, (_, i) => i);
  const setT = xs.map(i => 100 + i);
  const rstT = xs.map(i => 200 + i);
  const testDefs = [...setT, ...rstT].map(n => ({ testNumber: n, name: `T${n}`, unit: 'V' }));

  const die = { x: 0, y: 0, hbin: 1, testValues: {} };
  xs.forEach((_, i) => {
    const t = i / (N - 1);
    die.testValues[setT[i]] = 0.2 + 2.8 * (1 - t) ** 2;
    die.testValues[rstT[i]] = 0.2 + 2.8 * t ** 2;
  });

  const d = buildSweepData([die], testDefs, {
    id: 'v', title: 'SET / RESET', xLabel: 'Step',
    series: [
      { label: 'SET',   tests: setT, xValues: xs },
      { label: 'RESET', tests: rstT, xValues: xs },
    ],
    separationAt: [1.0, 2.0, 3.0],
  });

  assert.equal(d.crossing.x, 4, 'the curves cross at the middle step');
  assert.ok(Math.abs(d.crossing.y - 0.9) < 1e-9, 'and at the analytic crossing value');
  assert.equal(d.crossing.multiple, false, 'monotonic lines cross exactly once');

  const widths = d.separations.map(s => s.distance);
  assert.ok(widths.every(w => w !== null), 'every level above the crossing is measurable');
  assert.ok(
    widths[0] < widths[1] && widths[1] < widths[2],
    'the V widens as the level rises above the crossing',
  );
  assert.equal(widths[2], 8, 'at the top level the width is the whole sweep');
});

// ── Test ranges: one syntax, shared with derived-test expressions ─────────────
//
// A sweep's `tests` accepts "1010..1030", parsed by the SAME code as an
// expression's t[1010..1030]. What must hold is that the same text can never
// name different tests in the two places, and that a range can never slide
// xValues onto the wrong tests.

const EVEN = [1010, 1012, 1014, 1016, 1018, 1020];
const EVEN_ODD_OFFSET = EVEN.map(n => n + 1);   // 1011..1021, odd

test('a range expands to the declared tests only, so an even-numbered program needs no step', () => {
  const d = buildSweepData([], defs(EVEN), {
    id: 's', title: 'S',
    series: [{ label: 'A', tests: ['1010..1020'], xValues: [0, 1, 2, 3, 4, 5] }],
  });
  assert.deepEqual(d.series[0].points.map(p => p.testNumber), EVEN);
  assert.equal(d.xIsPhysical, true);
  assert.deepEqual(d.warnings, []);
});

test('ranges and numbers expand in the order written', () => {
  const d = buildSweepData([], defs([1010, 1011, 1012, 1030]), {
    id: 's', title: 'S', series: [{ label: 'A', tests: ['1010..1012', 1030] }],
  });
  assert.deepEqual(d.series[0].points.map(p => p.testNumber), [1010, 1011, 1012, 1030]);
});

test('the same range text names the same tests in a sweep and in an expression', () => {
  const testDefs = new Map(defs([...EVEN, ...EVEN_ODD_OFFSET, 1500]).map(d => [d.testNumber, d]));
  for (const text of ['1010..1020', '1011..1011', '1000..1016', '1010 .. 1500', '1020']) {
    const ref = parseTestReference(text, testDefs);
    // A single test is a scalar and a range a set that must be reduced.
    const source = text.includes('..') ? `mean(t[${text}])` : `t[${text}]`;
    const expr = parseExpression(source, { testDefs, constants: {} });
    assert.equal(ref.ok, true, text);
    assert.equal(expr.ok, true, text);
    assert.deepEqual(ref.tests, expr.reads.map(r => r.test), text);
  }
});

test('a range is rejected for the same reasons in both places', () => {
  const testDefs = new Map(defs(EVEN).map(d => [d.testNumber, d]));
  for (const [text, pattern] of [['1020..1010', /backwards/], ['2000..2010', /matches no declared test/], ['10.5', /test number/], ['1010..', /test number/], ['1010,1012', /Unexpected/]]) {
    const ref = parseTestReference(text, testDefs);
    assert.equal(ref.ok, false, text);
    assert.match(ref.message, pattern, text);
    const expr = parseExpression(`mean(t[${text}])`, { testDefs, constants: {} });
    assert.equal(expr.ok, false, `${text} must fail in an expression too`);
  }
});

test('a huge range is not a loop over every integer', () => {
  const testDefs = new Map(defs(EVEN).map(d => [d.testNumber, d]));
  const t0 = Date.now();
  const ref = parseTestReference('0..2000000000', testDefs);
  assert.ok(Date.now() - t0 < 200, 'resolved by filtering declared tests');
  assert.deepEqual(ref.tests, EVEN);
});

test('a test missing from a range cannot slide the x values onto the wrong tests', () => {
  // 1014 is not declared in this lot: the range matches 5 tests, not 6.
  const present = EVEN.filter(n => n !== 1014);
  const rows = [Object.fromEntries([...present.map((n, i) => [n, i]), ...present.map((n, i) => [n + 100, 5 - i])])];
  const d = buildSweepData(dies(rows), defs([...present, ...present.map(n => n + 100)]), {
    id: 's', title: 'S', xLabel: 'Power (dBm)',
    series: [
      { label: 'Rising',  tests: ['1010..1020'], xValues: [0, 1, 2, 3, 4, 5] },
      { label: 'Falling', tests: ['1110..1120'], xValues: [0, 1, 2, 3, 4, 5] },
    ],
    separationAt: [2],
  });
  assert.equal(d.xIsPhysical, false);
  assert.match(d.warnings[0], /"Rising": 6 x values for 5 tests — the ranges matched 1010, 1012, 1016, 1018, 1020/);
  assert.equal(d.crossing, null);
  assert.deepEqual(d.separations, []);
  assert.equal(d.xLabel, 'Test', 'the physical label is not put on an ordinal axis');
  assert.match(d.notMeasured, /not measured/);
});

test('an unreadable range entry is reported and contributes no tests', () => {
  const d = buildSweepData([], defs(EVEN), {
    id: 's', title: 'S', series: [{ label: 'A', tests: ['1010..1012', 'abc'] }],
  });
  assert.deepEqual(d.series[0].points.map(p => p.testNumber), [1010, 1012]);
  assert.match(d.warnings[0], /"A": "abc"/);
});

// ── x values read from test names (`xFromName`), `xUnit`, `xScale: 'log'` ──
//
// A program that records the swept quantity only in the test text — a CDF of
// resistance, one test per threshold, named "… LEVEL_12K / …". The
// pattern is a placeholder template, not a regex (see stats/sweepXFromName.ts).

const { compileXNamePattern, readXFromName } = await import('../dist/packages/stats/sweepXFromName.js');

// A long test text, truncated at STDF's 255 characters as it arrives.
const PTR_NAME = 'Cum_share= LEVEL_12K / Total_n= Parametric test descriptor [Test name=run3_a, Test suite name=Main.Readout_flow.Read_after_bake, Test number=41285, Test text=Reg_A, Low limit=0.0, Low limit compa';
const read = (pattern, name) => readXFromName(compileXNamePattern(pattern), name);

test('a name pattern finds the value anywhere in the name, with its SI prefix', () => {
  assert.equal(read('LEVEL_{x}', PTR_NAME), 12000);
  // The prefix written into the pattern keeps the number as the name shows it.
  assert.equal(read('LEVEL_{x}K', PTR_NAME), 12);
  // Literal text ignores case — test text changes case between programs.
  assert.equal(read('level_{x}', PTR_NAME), 12000);
  assert.equal(read('Cum*LEVEL_{x}', PTR_NAME), 12000);
  assert.equal(read('BASE_{x}', PTR_NAME), null);
});

test('the SI prefix is case-sensitive: m is milli, M is mega; K is the one alias', () => {
  assert.equal(read('R_{x}', 'R_1M'), 1e6);
  assert.equal(read('V_{x}', 'V_10m'), 0.01);
  assert.equal(read('R_{x}', 'R_2.5k'), 2500);
  assert.equal(read('R_{x}', 'R_2.5K'), 2500);
});

test('a letter after the number is a prefix only when it stands alone or leads a unit', () => {
  // Alone, or before a unit symbol: a prefix.
  assert.equal(read('T_{x}', 'T_12K / Total'), 12000);
  assert.equal(read('T_{x}', 'T_12kohm'), 12000);
  assert.equal(read('T_{x}', 'T_10GHz'), 1e10);
  assert.equal(read('T_{x}', 'T_5us'), 5e-6);
  // A unit in capitals, as test text often is: the text has lost its case, so
  // the prefix is read in any case too — K, N, U, P are unambiguous.
  assert.equal(read('R_{x}', 'R_12KOHM'), 12000);
  assert.equal(read('T_{x}', 'T_5NS'), 5e-9);
  assert.equal(read('I_{x}', 'I_3UA'), 3e-6);
  assert.equal(read('C_{x}', 'C_2PF'), 2e-12);
  // Starting a word: not a prefix. These read 12,000, 1.2e-8, 3e-12 and 0.01.
  assert.equal(read('LEVEL_{x}', 'LEVEL_12Kangaroos'), 12);
  assert.equal(read('T_{x}', 'T_12nodes'), 12);
  assert.equal(read('T_{x}', 'T_3pass'), 3);
  assert.equal(read('T_{x}', 'T_10mins'), 10);
});

test('an M before a unit in capitals is refused, not guessed — milli or mega?', () => {
  // "2MV" in shouted test text is far more likely 2 mV than 2 MV.
  assert.deepEqual(read('V_{x}', 'V_2MV'), { ambiguous: '2MV' });
  assert.deepEqual(read('F_{x}', 'F_5MHZ'), { ambiguous: '5MHZ' });
  // Alone, M keeps its SI meaning; spelled out in the pattern it is literal text.
  assert.equal(read('R_{x}', 'R_1M'), 1e6);
  assert.equal(read('V_{x}MV', 'V_2MV'), 2);
  // The sweep reports it by name, with the way out.
  const d = buildSweepData(dies([{ 5001: 1, 5002: 2 }]),
    [{ testNumber: 5001, name: 'V_2MV' }, { testNumber: 5002, name: 'V_5MV' }],
    { id: 'm', title: 'M', series: [{ label: 'A', tests: [5001, 5002], xFromName: 'V_{x}' }] });
  assert.ok(d.warnings.some(w => /"2MV" is written in capitals, where M could be milli or mega/.test(w)), d.warnings.join(' | '));
});

test('a prefixed value is exact, not a product carrying binary rounding', () => {
  // 5 × 1e-6 is 4.9999999999999996e-6, which leaks into every label.
  assert.equal(read('T_{x}', 'T_5u'), 0.000005);
  assert.equal(read('T_{x}', 'T_12n'), 1.2e-8);
});

test('a pattern must contain {x} exactly once', () => {
  assert.ok('error' in compileXNamePattern('LEVEL_'));
  assert.ok('error' in compileXNamePattern('{x}_{x}'));
});

test('a hostile pattern cannot freeze the reader — its cost is bounded', () => {
  const t = Date.now();
  read('*a*a*a*a*a*a*a*a*a*a*{x}b', 'a'.repeat(255));
  assert.ok(Date.now() - t < 500, 'a regex engine would backtrack exponentially here');
});

/** Four thresholds per series, one decade apart, named the way the program names them. */
const CDF_TESTS = [2001, 2002, 2003, 2004, 2011, 2012, 2013, 2014];
const THRESHOLDS = ['1K', '10K', '100K', '1M'];
const cdfDefs = CDF_TESTS.map((n, i) => ({
  testNumber: n, unit: '', name: `Cum_share= LEVEL_${THRESHOLDS[i % 4]} / Total_n= (${n < 2010 ? 'before' : 'after'})`,
}));
// Before: fraction below threshold 0.1, 0.4, 0.8, 1.0 — after: shifted up one step
// in resistance, 0.02, 0.2, 0.6, 0.95. Level 0.5 is crossed between 10K and 100K.
const CDF_DIES = dies([{ 2001: 0.1, 2002: 0.4, 2003: 0.8, 2004: 1.0, 2011: 0.02, 2012: 0.2, 2013: 0.6, 2014: 0.95 }]);
const CDF_SPEC = {
  id: 'cdf', title: 'Level CDF', xLabel: 'Level threshold', xUnit: 'Ω', xScale: 'log', separationAt: [0.5],
  series: [
    { label: 'Before', tests: ['2001..2004'], xFromName: 'LEVEL_{x}' },
    { label: 'After',  tests: ['2011..2014'], xFromName: 'LEVEL_{x}' },
  ],
};

test('xFromName gives a physical axis in base units, and xUnit travels with it', () => {
  const d = buildSweepData(CDF_DIES, cdfDefs, CDF_SPEC);
  assert.equal(d.xIsPhysical, true);
  assert.deepEqual(d.series[0].points.map(p => p.x), [1e3, 1e4, 1e5, 1e6]);
  assert.equal(d.xUnit, 'Ω');
  assert.equal(d.xScale, 'log');
  assert.deepEqual(d.warnings, []);
});

test('on a log axis a width is interpolated in log x and reported as a ratio', () => {
  const d = buildSweepData(CDF_DIES, cdfDefs, CDF_SPEC);
  const [w] = d.separations;
  // Before reaches 0.5 a quarter of the way from 10K (0.4) to 100K (0.8) in
  // log x: 10^4.25. After, three quarters of the way from 10K (0.2) to 100K (0.6).
  assert.ok(Math.abs(w.from - 10 ** 4.25) < 1e-6);
  assert.ok(Math.abs(w.to - 10 ** 4.75) < 1e-6);
  assert.ok(Math.abs(w.ratio - 10 ** 0.5) < 1e-9);
  // Linear interpolation would have put them at 32.5k and 77.5k instead.
  const lin = buildSweepData(CDF_DIES, cdfDefs, { ...CDF_SPEC, xScale: 'linear' }).separations[0];
  assert.equal(lin.ratio, undefined);
  assert.ok(Math.abs(lin.from - 32500) < 1e-6);
});

test('a name the pattern does not fit is reported and nothing is measured', () => {
  const broken = cdfDefs.map(d => d.testNumber === 2003 ? { ...d, name: 'LEVEL_TOTAL' } : d);
  const d = buildSweepData(CDF_DIES, broken, CDF_SPEC);
  assert.equal(d.xIsPhysical, false);
  assert.ok(d.notMeasured);
  assert.ok(d.warnings.some(w => /found no x value in the name of test 2003/.test(w)), d.warnings.join(' | '));
});

test('the warning for a name pattern shows the names it had to match, so the pattern can be corrected', () => {
  const named = [{ testNumber: 1, name: 'Fmax @ 0.55 V' }, { testNumber: 2, name: 'Fmax @ 0.60 V' }, { testNumber: 3, name: 'Fmax @ 0.65 V' }, { testNumber: 4, name: 'Fmax @ 0.70 V' }];
  const spec = { id: 's', title: 'S', series: [{ label: 'Up', tests: [1, 2, 3, 4, 9], xFromName: 'VDD={x}' }] };
  const d = buildSweepData(dies([{ 1: 1, 2: 2, 3: 3, 4: 4 }]), named, spec);
  const w = d.warnings.find(x => /found no x value/.test(x));
  assert.ok(w, d.warnings.join(' | '));
  assert.match(w, /The names are: 1 "Fmax @ 0.55 V", 2 "Fmax @ 0.60 V", 3 "Fmax @ 0.65 V", … \(2 more\)\./, w);
  const missing = buildSweepData(dies([{ 1: 1 }]), named, { ...spec, series: [{ label: 'Up', tests: [9], xFromName: 'x{x}' }] });
  assert.ok(missing.warnings.some(x => /9 \(not in this data\)/.test(x)), 'a test the data lacks is said to be missing, not shown with an empty name');
});

test('giving both xValues and xFromName is reported, not resolved by preference', () => {
  const spec = { ...CDF_SPEC, series: [{ ...CDF_SPEC.series[0], xValues: [1, 2, 3, 4] }, CDF_SPEC.series[1]] };
  const d = buildSweepData(CDF_DIES, cdfDefs, spec);
  assert.ok(d.warnings.some(w => /both xValues and xFromName/.test(w)));
  assert.ok(d.notMeasured);
});

test('a series that revisits an x value is drawn but not measured', () => {
  const dup = cdfDefs.map(d => d.testNumber === 2002 ? { ...d, name: 'LEVEL_1K' } : d);
  const d = buildSweepData(CDF_DIES, dup, CDF_SPEC);
  assert.equal(d.xIsPhysical, true);
  assert.match(d.notMeasured ?? '', /revisits an x value/);
  assert.equal(d.crossing, null);
  assert.deepEqual(d.separations, []);
});

test('a log axis with a non-positive x falls back to linear and says so', () => {
  const spec = { ...CDF_SPEC, series: CDF_SPEC.series.map(s => ({ label: s.label, tests: s.tests, xValues: [0, 1, 2, 3] })) };
  const d = buildSweepData(CDF_DIES, cdfDefs, spec);
  assert.equal(d.xScale, 'linear');
  assert.ok(d.warnings.some(w => /log x axis needs every x value to be positive/.test(w)));
});

test('testsNotInLot — a chart of any kind whose tests are all from another test program says so; one test here is enough', async () => {
  const { testsNotInLot } = await import('../dist/packages/stats/plotData.js');
  const { sweepToPlot } = await import('../dist/packages/stats/plotSpec.js');
  const P = n => ({ testNumber: n, name: `T${n}` });
  const sweep = sweepToPlot({ id: 's', title: 'S', series: [{ label: 'A', tests: ['1200..1210'] }, { label: 'B', tests: [1300], testNames: { 1300: 'T1300' } }] });
  assert.equal(testsNotInLot(sweep, [P(1205)]), null, 'a range matching one declared test');
  assert.equal(testsNotInLot(sweep, [P(1300)]), null, 'a plain number that is declared');
  assert.match(testsNotInLot(sweep, [P(5), P(6)]) ?? '', /^This chart’s tests are not in this lot: tests 1200\.\.1210 and T1300 \(test 1300\)\. The chart was saved with another test program$/);
  assert.match(testsNotInLot(sweep, [{ ...P(1300), name: 'Leak' }]) ?? '', /T1300 \(test 1300, which is "Leak" here\)/, 'the number is here, but it is another test');

  const scatter = { id: 'p', chart: 'scatter', fields: { x: { test: 1001, name: 'vth' }, y: { test: 1003, name: 'idsat' } } };
  assert.equal(testsNotInLot(scatter, [{ testNumber: 1003, name: 'idsat' }]), null, 'one of its tests is here');
  assert.equal(testsNotInLot(scatter, [], () => new Set([1001])), null, 'values held by the dies count too');
  assert.match(testsNotInLot(scatter, [P(1400)]) ?? '', /tests are not in this lot: vth \(test 1001\) and idsat \(test 1003\)/);
  const one = { id: 'h', chart: 'histogram', fields: { y: { binned: { test: 1005, name: 'ioff' } } } };
  assert.match(testsNotInLot(one, [P(1400)]) ?? '', /^This chart’s test is not in this lot: ioff \(test 1005\)/);
  const set = { id: 'b', chart: 'box', fields: { y: { tests: [1, 2, 3, 4, 5] } } };
  assert.match(testsNotInLot(set, [P(9)]) ?? '', /test 1, test 2, test 3 and 2 more/);
  const yieldBySplit = { id: 'y', chart: 'bar', fields: { x: { meta: 'split' }, y: { builtin: 'yield' } } };
  assert.equal(testsNotInLot(yieldBySplit, [P(9)]), null, 'a chart that names no test is never caught');
});


test('the name-pattern preview shows each test\'s name and what the pattern reads from it', () => {
  const named = [
    { testNumber: 10, name: 'Fmax @ 0.55 V' }, { testNumber: 11, name: 'Fmax @ 0.60 V' }, { testNumber: 12, name: 'Fmax (no level)' },
    { testNumber: 13, name: 'Fmax @ 0.70 V' }, { testNumber: 14, name: 'Fmax @ 0.75 V' },
  ];
  const series = { label: 'Up', tests: ['10..14', 99], xFromName: '@ {x}' };
  const p = previewXFromName(series, named, 4);
  assert.equal(p.error, undefined);
  assert.equal(p.total, 6, 'a range is expanded as the chart expands it, and a test the data lacks still counts');
  assert.deepEqual(p.rows.map(r => [r.test, r.x]), [[10, 0.55], [11, 0.6], [12, null], [13, 0.7]]);
  assert.equal(p.rows[0].name, 'Fmax @ 0.55 V');
  const missing = previewXFromName({ label: 'Up', tests: [99], xFromName: '@ {x}' }, named);
  assert.deepEqual(missing.rows, [{ test: 99, name: undefined, x: null }]);
});

test('the preview of a pattern with no {x}, or none yet, carries the names and the pattern\'s own problem', () => {
  const named = [{ testNumber: 10, name: 'Fmax @ 0.55 V' }];
  for (const xFromName of ['', 'no placeholder']) {
    const p = previewXFromName({ label: 'Up', tests: [10], xFromName }, named);
    assert.match(p.error, /exactly once/);
    assert.deepEqual(p.rows, [{ test: 10, name: 'Fmax @ 0.55 V', x: null }]);
  }
});

test('"@ {x}" reads 0.55 from "Fmax @ 0.55 V", and so does a bare {x}, which takes the first number', () => {
  const named = [{ testNumber: 10, name: 'Fmax @ 0.55 V' }];
  for (const pat of ['@ {x}', '{x}', '@ {x} V', 'Fmax @ {x}']) {
    assert.equal(previewXFromName({ label: 'Up', tests: [10], xFromName: pat }, named).rows[0].x, 0.55, pat);
  }
});

test('every worked name-pattern example reads what it says, so the editor and the guide cannot mislead', () => {
  assert.ok(NAME_PATTERN_EXAMPLES.length >= 8);
  for (const ex of NAME_PATTERN_EXAMPLES) {
    const got = previewXFromName({ label: 'S', tests: [1], xFromName: ex.pattern }, [{ testNumber: 1, name: ex.name }]).rows[0].x;
    assert.equal(got, ex.reads, `${ex.name} with ${ex.pattern}`);
  }
});

test('? matches exactly one character, so a fixed-shape name can be read by position', () => {
  const read = (name, xFromName) => previewXFromName({ label: 'S', tests: [1], xFromName }, [{ testNumber: 1, name }]).rows[0].x;
  assert.deepEqual(['12314', '12325', '12336'].map(n => read(n, '123?{x}')), [4, 5, 6], 'the last digit of each');
  assert.equal(read('1234', '123?{x}'), null, 'it must find a character to skip: nothing is left for {x}');
  assert.equal(read('12', '1??{x}'), null);
  assert.equal(read('A-12-7', 'A-??-{x}'), 7, 'two characters, here a two-digit field');
  assert.equal(read('A-1-7', 'A-??-{x}'), null, 'a field of the wrong width does not fit');
  assert.equal(read('Vth?5', 'Vth?{x}'), 5, 'a literal question mark in a name is matched by ? too, as any character is');
  assert.equal(read('😀7', '?{x}'), 7, 'a character outside the basic plane counts as one');
});

test('? cannot make a pattern slow: a long name with many wildcards is read at once', () => {
  const name = 'A'.repeat(2000) + '5';
  const t0 = Date.now();
  assert.equal(previewXFromName({ label: 'S', tests: [1], xFromName: '?*?*?*?*?*?*{x}' }, [{ testNumber: 1, name }]).rows[0].x, 5);
  assert.ok(Date.now() - t0 < 500, 'bounded by pattern length times name length');
});

// ── A sweep set up on one test program, opened on another that reuses its numbers ──

test('recordSweepTestNames keeps the names the tests have, and leaves out tests the data does not hold', () => {
  const sweep = recordSweepTestNames({ series: [{ label: 'R', tests: ['1010..1012', 9999] }] }, defs([...RISING]));
  assert.deepEqual(sweep.series[0].testNames, { 1010: 'T1010', 1011: 'T1011', 1012: 'T1012' });
});

test('tests that carry other names than the sweep recorded are not drawn, and the sweep says so', () => {
  const spec = recordSweepTestNames(SPEC, defs([...RISING, ...FALLING]));
  const other = defs([...RISING, ...FALLING]).map(d => ({ ...d, name: `Other ${d.testNumber}` }));
  const d = buildSweepData(CROSSING_DIES, other, spec);
  assert.ok(d.series.every(s => s.points.every(p => p.count === 0)), 'no value is drawn from a renamed test');
  assert.ok(d.warnings.some(w => /not the one this sweep was set up on/.test(w) && /"T1010"/.test(w) && /"Other 1010"/.test(w)));
  assert.equal(d.crossing ?? null, null);
  assert.match(d.notMeasured, /not the ones this sweep was set up on/);
});

test('the same names, in any case, draw as before; a sweep with no recorded names is not checked', () => {
  const recorded = recordSweepTestNames(SPEC, defs([...RISING, ...FALLING]));
  const upper = defs([...RISING, ...FALLING]).map(d => ({ ...d, name: ` ${d.name.toUpperCase()} ` }));
  const same = buildSweepData(CROSSING_DIES, upper, recorded);
  assert.deepEqual(same.warnings, []);
  assert.ok(same.crossing);
  const other = defs([...RISING, ...FALLING]).map(d => ({ ...d, name: 'Else' }));
  const unchecked = buildSweepData(CROSSING_DIES, other, SPEC);
  assert.ok(unchecked.crossing);
});

test('a series whose tests measure different units is not drawn, and says why', () => {
  const d = [{ testNumber: 1, name: 'Vth', unit: 'mV' }, { testNumber: 2, name: 'Idsat', unit: 'uA' }, { testNumber: 3, name: 'Ioff', unit: 'nA' }];
  const data = buildSweepData(dies([{ 1: 300, 2: 700, 3: 5 }]), d, { id: 's', title: 'S', series: [{ label: 'Mixed', tests: [1, 2, 3] }] });
  assert.ok(data.series[0].points.every(p => p.count === 0 && Number.isNaN(p.median)), 'no values drawn');
  assert.ok(data.warnings.some(w => w.includes('different units') && w.includes('mV') && w.includes('uA') && w.includes('nA')));
});

test('a series in one unit is drawn; a test with no unit stated does not split it', () => {
  const d = [{ testNumber: 1, name: 'A', unit: 'mV' }, { testNumber: 2, name: 'B' }, { testNumber: 3, name: 'C', unit: 'mV' }];
  const data = buildSweepData(dies([{ 1: 1, 2: 2, 3: 3 }]), d, { id: 's', title: 'S', series: [{ label: 'One', tests: [1, 2, 3] }] });
  assert.deepEqual(data.series[0].points.map(p => p.median), [1, 2, 3]);
  assert.equal(data.warnings.some(w => w.includes('different units')), false);
});

const MIXED_DEFS = [{ testNumber: 1, name: 'Vth', unit: 'V' }, { testNumber: 2, name: 'Idsat', unit: 'A' }];

test('a series that is not drawn leaves no crossing or width claimed about it', () => {
  const data = buildSweepData(dies([{ 1: 1, 2: 2 }, { 1: 3, 2: 4 }]), MIXED_DEFS, {
    id: 's', title: 'S', separationAt: [2],
    series: [{ label: 'One', tests: [1, 1], x: [1, 2] }, { label: 'Mixed', tests: [1, 2], x: [1, 2] }],
  });
  assert.equal(data.notMeasured, '"Mixed" is not drawn');
  assert.equal(data.crossing, null);
  assert.deepEqual(data.separations, []);
  assert.equal(data.warnings.some(w => /unlike quantities/.test(w)), false, 'nothing is compared');
});

test('neither series drawn is said of both, and nothing is said where no measurement was asked for', () => {
  const spec = { id: 's', title: 'S', series: [{ label: 'A', tests: [1, 2], x: [1, 2] }, { label: 'B', tests: [2, 1], x: [1, 2] }] };
  const population = dies([{ 1: 1, 2: 2 }]);
  assert.equal(buildSweepData(population, MIXED_DEFS, spec).notMeasured, '"A" and "B" are not drawn');
  assert.equal(buildSweepData(population, MIXED_DEFS, { ...spec, crossing: false }).notMeasured, undefined);
});

test('drawn series of different units past the first two are named, with the unit the axis is in', () => {
  const testDefs = [{ testNumber: 1, name: 'Vth', unit: 'V' }, { testNumber: 2, name: 'Idsat', unit: 'A' }];
  const data = buildSweepData(dies([{ 1: 1, 2: 2 }]), testDefs, {
    id: 's', title: 'S', series: [{ label: 'Mixed', tests: [1, 2] }, { label: 'Volts', tests: [1] }, { label: 'Amps', tests: [2] }],
  });
  assert.ok(data.warnings.includes('Series measure different units (V, A) — the value axis is in V.'), data.warnings.join(' '));
  assert.equal(data.warnings.some(w => /unlike quantities/.test(w)), false);
});
