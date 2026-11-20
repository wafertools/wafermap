// Dates as numbers on a chart axis: reading a date as a number of days, and where an axis of dates puts its ticks.
//
// A date or time travels as text ("2026-03-14", "2026-03-14T09:30:00Z") in a wafer field. To be the X of a line or a
// scatter it becomes a number: the days since 1970-01-01 (UTC), with the time of day as a fraction. The axis then ticks
// on days, weeks, months or years as the room allows, and labels them as dates. Pure, no DOM.
//
// A date with no zone is read as UTC, so the same text is the same number on every machine.

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 2026-03-14, 2026-03-14T09:30, 2026-03-14 09:30:15.5, with an optional Z or ±hh:mm / ±hhmm.
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * A date or date-time as days since 1970-01-01 UTC (fractional for the time of day), or `undefined` when the text is not
 * an ISO date: a month beyond 12, a 31st of February, or any other text.
 */
export function parseDay(text: string): number | undefined {
  const m = ISO.exec(text.trim());
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hh = m[4] === undefined ? 0 : Number(m[4]), mi = m[5] === undefined ? 0 : Number(m[5]);
  const ss = (m[6] === undefined ? 0 : Number(m[6])) + (m[7] === undefined ? 0 : Number(m[7]));
  if (mo < 1 || mo > 12 || d < 1 || hh > 23 || mi > 59 || ss >= 61) return undefined;
  const ms = Date.UTC(y, mo - 1, d, hh, mi, 0, 0) + ss * 1000;
  // Reject a day the month does not have (31 February rolls into March).
  if (new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return undefined;
  let offset = 0;
  const z = m[8];
  if (z && z !== 'Z') {
    const sign = z[0] === '-' ? -1 : 1, digits = z.slice(1).replace(':', '');
    offset = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * 60_000;
  }
  return (ms - offset) / DAY_MS;
}

const parts = (days: number): { y: number; mo: number; d: number; hh: number; mi: number } => {
  const dt = new Date(Math.round(days * 1440) * 60_000);
  return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth(), d: dt.getUTCDate(), hh: dt.getUTCHours(), mi: dt.getUTCMinutes() };
};
const two = (n: number): string => String(n).padStart(2, '0');

/** A day number as `YYYY-MM-DD`, with `HH:MM` when it has a time of day: the form a table or a tooltip states it in. */
export function formatDay(days: number): string {
  if (!Number.isFinite(days)) return '';
  const p = parts(days);
  const date = `${p.y}-${two(p.mo + 1)}-${two(p.d)}`;
  return Number.isInteger(days) ? date : `${date} ${two(p.hh)}:${two(p.mi)}`;
}

export interface TimeTicks {
  ticks: number[];
  /** The tick's label, in the coarsest form that tells the ticks apart (a year, a month, a day, a time). */
  label: (v: number) => string;
}

type Grain = 'hour' | 'day' | 'month' | 'year';
interface Candidate { grain: Grain; step: number }

// From finest to coarsest: every step is a round number of its grain, so a tick lands on something a reader names.
const LADDER: Candidate[] = [
  { grain: 'hour', step: 1 }, { grain: 'hour', step: 3 }, { grain: 'hour', step: 6 }, { grain: 'hour', step: 12 },
  { grain: 'day', step: 1 }, { grain: 'day', step: 2 }, { grain: 'day', step: 7 }, { grain: 'day', step: 14 },
  { grain: 'month', step: 1 }, { grain: 'month', step: 2 }, { grain: 'month', step: 3 }, { grain: 'month', step: 6 },
  { grain: 'year', step: 1 }, { grain: 'year', step: 2 }, { grain: 'year', step: 5 }, { grain: 'year', step: 10 },
  { grain: 'year', step: 20 }, { grain: 'year', step: 50 }, { grain: 'year', step: 100 },
];

/** The ticks of a candidate step that fall in [lo, hi]. */
function ticksOf(c: Candidate, lo: number, hi: number): number[] {
  const out: number[] = [];
  if (c.grain === 'hour') {
    const s = c.step / 24;
    for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(v);
  } else if (c.grain === 'day') {
    // A week starts on Monday (1970-01-01 was a Thursday, day 0, so Monday is day 4 + 7k).
    const s = c.step, base = c.step === 7 || c.step === 14 ? 4 : 0;
    for (let v = Math.ceil((lo - base) / s) * s + base; v <= hi + 1e-9; v += s) out.push(v);
  } else {
    const a = parts(lo);
    const monthIndex = (y: number, mo: number) => y * 12 + mo;
    const stepMonths = c.grain === 'year' ? c.step * 12 : c.step;
    let k = Math.ceil(monthIndex(a.y, a.mo) / stepMonths) * stepMonths;
    for (;; k += stepMonths) {
      const day = Date.UTC(Math.floor(k / 12), k % 12, 1) / DAY_MS;
      if (day > hi + 1e-9) break;
      if (day >= lo - 1e-9) out.push(day);
    }
  }
  return out;
}

/**
 * Ticks for a date axis from `lo` to `hi` (days). The finest round step that leaves each label `minSpacingPx` of room
 * across `lengthPx`: hours, days, weeks, months or years. Never more ticks than fit, and always at least the range's
 * ends when nothing round fits.
 */
export function timeTicks(lo: number, hi: number, lengthPx: number, minSpacingPx: number): TimeTicks {
  const span = hi - lo;
  if (!(span > 0) || !(lengthPx > 0) || !Number.isFinite(span)) return { ticks: Number.isFinite(lo) ? [lo] : [], label: formatDay };
  let chosen: { c: Candidate; ticks: number[] } | undefined;
  for (const c of LADDER) {
    const ticks = ticksOf(c, lo, hi);
    if (ticks.length === 0) continue;
    if (ticks.length > 1 && (lengthPx / (ticks.length - 1)) * ((ticks[ticks.length - 1] - ticks[0]) / span) >= minSpacingPx) { chosen = { c, ticks }; break; }
    if (ticks.length <= 1 && !chosen) chosen = { c, ticks };
  }
  if (!chosen) return { ticks: [lo, hi], label: formatDay };
  const { c, ticks } = chosen;
  const first = parts(ticks[0]), last = parts(ticks[ticks.length - 1]);
  const manyYears = first.y !== last.y;
  const label = (v: number): string => {
    const p = parts(v);
    if (c.grain === 'year') return String(p.y);
    if (c.grain === 'month') return `${MONTHS[p.mo]} ${p.y}`;
    if (c.grain === 'day') return `${p.d} ${MONTHS[p.mo]}${manyYears ? ` ${p.y}` : ''}`;
    const sameDay = first.y === last.y && first.mo === last.mo && first.d === last.d;
    return sameDay ? `${two(p.hh)}:${two(p.mi)}` : `${p.d} ${MONTHS[p.mo]} ${two(p.hh)}:${two(p.mi)}`;
  };
  return { ticks, label };
}
