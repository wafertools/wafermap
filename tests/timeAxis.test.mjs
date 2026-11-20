// Dates as numbers on an axis (renderer/timeAxis.ts): reading ISO text, writing it back, and where the ticks fall.

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDay, formatDay, timeTicks } from '../dist/packages/renderer/timeAxis.js';

test('an ISO date is the days since 1970-01-01, UTC', () => {
  assert.equal(parseDay('1970-01-01'), 0);
  assert.equal(parseDay('1970-01-02'), 1);
  assert.equal(parseDay('2026-03-14'), 20526);
  assert.equal(parseDay('1969-12-31'), -1);
});

test('a time of day is the fraction of a day, and a zone moves it to UTC', () => {
  assert.equal(parseDay('2026-03-14T12:00:00Z'), 20526.5);
  assert.equal(parseDay('2026-03-14 12:00'), 20526.5);
  assert.equal(parseDay('2026-03-14T12:00:00+02:00'), 20526 + 10 / 24);
  assert.equal(parseDay('2026-03-14T12:00:00-0130'), 20526 + 13.5 / 24);
  assert.ok(Math.abs(parseDay('2026-03-14T00:00:30.5Z') - (20526 + 30.5 / 86400)) < 1e-12);
});

test('text that is not a real date is not a date', () => {
  for (const t of ['', 'abc', '2026', '2026-13-01', '2026-02-30', '2026-00-10', '2026-01-00', '14/03/2026', '2026-03-14T25:00', '2026-03-14T12:60', 'L2026-03-14', '12', '2026-3-4']) {
    assert.equal(parseDay(t), undefined, t);
  }
  assert.equal(parseDay('2024-02-29'), 19782, 'a leap day is a day');
  assert.equal(parseDay('2025-02-29'), undefined);
});

test('a day number is written back as the text it came from', () => {
  assert.equal(formatDay(parseDay('2026-03-14')), '2026-03-14');
  assert.equal(formatDay(parseDay('2026-03-14T09:30:00Z')), '2026-03-14 09:30');
  assert.equal(formatDay(NaN), '');
});

const span = (a, b) => [parseDay(a), parseDay(b)];

test('a few days tick on days, a few months on months, many years on years', () => {
  let [lo, hi] = span('2026-03-01', '2026-03-08');
  let t = timeTicks(lo, hi, 600, 70);
  assert.deepEqual(t.ticks.map(t.label), ['1 Mar', '2 Mar', '3 Mar', '4 Mar', '5 Mar', '6 Mar', '7 Mar', '8 Mar']);
  [lo, hi] = span('2026-01-01', '2026-06-30');
  t = timeTicks(lo, hi, 600, 70);
  assert.deepEqual(t.ticks.map(t.label), ['Jan 2026', 'Feb 2026', 'Mar 2026', 'Apr 2026', 'May 2026', 'Jun 2026']);
  [lo, hi] = span('2010-01-01', '2026-12-31');
  t = timeTicks(lo, hi, 600, 70);
  assert.ok(t.ticks.every(v => t.label(v).length === 4), 'years');
  assert.ok(t.ticks.length >= 4 && t.ticks.length <= 9);
});

test('weeks tick on Mondays', () => {
  const [lo, hi] = span('2026-01-01', '2026-02-20');
  const t = timeTicks(lo, hi, 600, 60);
  assert.ok(t.ticks.length >= 4);
  for (const v of t.ticks) assert.equal(new Date(v * 86400000).getUTCDay(), 1, formatDay(v));
});

test('months tick on the first, and no tick is outside the range', () => {
  const [lo, hi] = span('2026-01-17', '2026-08-20');
  const t = timeTicks(lo, hi, 700, 60);
  for (const v of t.ticks) { assert.ok(v >= lo && v <= hi); assert.match(formatDay(v), /-01$/); }
});

test('days across years carry the year, within one year they do not', () => {
  let [lo, hi] = span('2025-12-28', '2026-01-04');
  let t = timeTicks(lo, hi, 700, 80);
  assert.ok(t.ticks.map(t.label).every(l => /\d{4}$/.test(l)));
  [lo, hi] = span('2026-03-01', '2026-03-06');
  t = timeTicks(lo, hi, 700, 80);
  assert.ok(t.ticks.map(t.label).every(l => !/\d{4}$/.test(l)));
});

test('hours tick when the range is a day or two, labelled by the time', () => {
  const lo = parseDay('2026-03-14T00:00:00Z'), hi = parseDay('2026-03-14T23:00:00Z');
  const t = timeTicks(lo, hi, 700, 60);
  assert.ok(t.ticks.length >= 4);
  assert.match(t.label(t.ticks[1]), /^\d\d:00$/);
});

test('no room, one value or no span: the ends, or the one tick', () => {
  assert.deepEqual(timeTicks(5, 5, 600, 60).ticks, [5]);
  assert.deepEqual(timeTicks(5, 4, 600, 60).ticks, [5]);
  const [lo, hi] = span('2026-01-01', '2026-12-31');
  const t = timeTicks(lo, hi, 30, 60);
  assert.ok(t.ticks.length >= 1 && t.ticks.length <= 2);
});

test('fewer ticks than room allows are never more than fit', () => {
  const [lo, hi] = span('2024-01-01', '2026-01-01');
  for (const width of [200, 400, 800]) {
    const t = timeTicks(lo, hi, width, 70);
    assert.ok(t.ticks.length <= Math.floor(width / 70) + 1, `${width}px: ${t.ticks.length} ticks`);
  }
});
