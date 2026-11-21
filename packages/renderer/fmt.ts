import { stepDecimals } from './axisTicks.js';

const SI_PREFIXES: [number, string][] = [
  [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'],
  [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f'],
];

/** Multiplier per SI prefix letter. Exported for the one place that PARSES a
 *  prefixed number (`stats/sweepXFromName.ts`), so reading and printing values
 *  agree on every prefix. Internal — not re-exported from the package. */
export const SI_PREFIX_SCALE: Record<string, number> = {
  T: 1e12, G: 1e9, M: 1e6, k: 1e3,
  m: 1e-3, µ: 1e-6, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15,
};

// Base units test defs commonly carry (electrical + frequency). Used only to detect a caller
// passing an already-prefixed unit (e.g. "MHz", "nA") despite the documented contract that
// `unit` must be the bare base unit — see the TestDef.unit note in docs/api/core.md.
// Also read by `stats/sweepXFromName.ts`, to tell a prefix before a unit
// (`12kΩ`, `10GHz`) from a letter that merely starts a word (`12Kangaroos`).
export const KNOWN_BASE_UNITS = ['Hz', 'V', 'A', 'W', 'F', 'Ω', 'Ohm', 'ohm', 'S', 'H', 'J', 'C', 's'];

/**
 * If `unit` looks like a known base unit with a single SI-prefix letter stuck on the front
 * (e.g. "MHz" = M + Hz, "nA" = n + A), return the scale that converts a value already expressed
 * in that prefixed unit back to the bare base unit, plus the bare unit itself. Otherwise `unit`
 * is treated as already bare (scale 1) — this is what keeps `fmt(2100, 'MHz')` from rendering as
 * the double-prefixed "kMHz" instead of "2.10 GHz".
 */
function resolveUnitPrefix(unit: string): { preScale: number; base: string } {
  for (const base of KNOWN_BASE_UNITS) {
    if (unit.length === base.length + 1 && unit.endsWith(base)) {
      const p = unit[0];
      if (p in SI_PREFIX_SCALE) return { preScale: SI_PREFIX_SCALE[p], base };
    }
  }
  return { preScale: 1, base: unit };
}

/**
 * Whether a test's name already ends with its own unit as a separate token (`fmax_MHz`, `Vth (mV)`, `Idsat uA`). Such
 * a name states its unit, so an axis title must not append a differently scaled one ("fmax_MHz (GHz)").
 */
export function nameStatesUnit(name: string | null | undefined, unit: string | undefined): boolean {
  if (!name || !unit) return false;
  let end = name.trimEnd();
  // One closing bracket may follow the unit: "Vth (mV)", "leak [nA]".
  if (end.endsWith(')') || end.endsWith(']')) end = end.slice(0, -1);
  if (!end.endsWith(unit)) return false;
  const before = end.length === unit.length ? '' : end[end.length - unit.length - 1];
  return before === '' || /[\s_\-/([]/.test(before);
}

function siFormat(v: number, unit: string): string {
  const { preScale, base } = resolveUnitPrefix(unit);
  const baseValue = v * preScale;
  const abs = Math.abs(baseValue);
  const [scale, prefix] = SI_PREFIXES.find(([s]) => abs >= s * 0.9999) ?? [1e-15, 'f'];
  const scaled = baseValue / scale;
  const a = Math.abs(scaled);
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  return `${scaled.toFixed(digits)} ${prefix}${base}`;
}

/**
 * A percentage: a share, not a quantity with a unit, so no SI prefix (0.5% is never "500 m%") and no space before the
 * sign ("83.8%"), with the significant figures `fmt` gives any value.
 */
function fmtPercent(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return '0%';
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(a)));
  return `${v.toFixed(digits)}%`;
}

function engFormat(v: number): string {
  const abs = Math.abs(v);
  const exp3 = Math.floor(Math.log10(abs) / 3) * 3;
  const clamped = Math.max(-15, Math.min(12, exp3));
  const scaled = v / Math.pow(10, clamped);
  const a = Math.abs(scaled);
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  const expStr = clamped === 0 ? '' : `E${clamped > 0 ? '+' : ''}${clamped}`;
  return `${scaled.toFixed(digits)}${expStr}`;
}

/**
 * Plain-language labels for lot-stack aggregation methods. Maps internal API terms to the words
 * shown to the user (e.g. `countBin` → "occurrence count"). Shared by the canvas map title and the
 * DOM summary panel so both name the method identically.
 */
export const AGGREGATION_METHOD_LABELS: Record<string, string> = {
  mean: 'mean', median: 'median', stddev: 'std dev', min: 'min', max: 'max',
  count: 'count', countBin: 'occurrence count', percent: 'occurrence %',
};

/** Format an aggregation method for display, falling back to the raw key or "aggregated". */
export function fmtAggregationMethod(method: string | undefined): string {
  return AGGREGATION_METHOD_LABELS[method ?? ''] ?? method ?? 'aggregated';
}

/** A lot stack as the header and the Summary panel name it: "25 wafers stacked · occurrence count". */
export function fmtStackedLabel(lotSize: number, method: string | undefined): string {
  return method ? `${lotSize} wafers stacked · ${fmtAggregationMethod(method)}` : `${lotSize} wafers stacked`;
}

/**
 * Map internal bin terms to plain language for display — "HBin 2" →
 * "hard bin 2" (CLAUDE.md: internal API terms must never appear in the UI).
 * Shared by the Summary panel and the printable reports so both surfaces
 * speak the same language; stats-level `StatsFinding` text keeps the
 * compact internal terms (they're also machine-consumed and test-asserted).
 */
export function plainBinTerms(text: string): string {
  return text.replace(/\bHBin\b/g, 'hard bin').replace(/\bSBin\b/g, 'soft bin');
}

/**
 * A stored number as text, in the fewest digits that are still exactly it. STDF
 * stores limits and results as 32-bit floats, so a limit written as 1.6 arrives as
 * 1.600000023841858; a value that is exactly a float32 is written in the shortest
 * digits that are still that float32 ("1.6", "2.0087667"), any other number as it
 * is. For a value shown as itself — a limit, a category of a discrete X — where
 * `fmt`'s rounding to a few figures would hide a real difference. Display only:
 * comparisons keep the exact value.
 */
export function fmtExact(v: number): string {
  if (!Number.isFinite(v) || Math.fround(v) !== v) return String(v);
  for (let p = 1; p <= 9; p++) {
    const shortest = Number(v.toPrecision(p));
    if (Math.fround(shortest) === v) return String(shortest);
  }
  return String(v);
}

/**
 * Format a numeric value for display (tooltips, overlays, single-value labels).
 *
 * - With a unit: always uses SI prefix (e.g. `12 µV`).
 * - Without a unit, `fallbackFormat: 'si'`: SI prefix with no unit suffix (e.g. `12 µ`).
 * - Without a unit, `fallbackFormat: 'engineering'` (default): fixed decimal for [0.1, 9999],
 *   engineering notation (E±N, multiples of 3) outside that range.
 */
export function fmt(v: number, unit?: string, fallbackFormat?: 'si' | 'engineering'): string {
  if (!isFinite(v)) return String(v);
  if (unit === '%') return fmtPercent(v);
  const abs = Math.abs(v);
  if (abs === 0) return unit ? `0 ${unit}` : '0';
  if (unit !== undefined) return siFormat(v, unit);
  if (fallbackFormat === 'si') return siFormat(v, '');
  if (abs >= 0.1 && abs < 1e4) {
    return abs >= 1000 ? v.toFixed(0) : abs >= 100 ? v.toFixed(1) : abs >= 10 ? v.toFixed(2) : v.toFixed(3);
  }
  return engFormat(v);
}

/**
 * A quantity written as people write one: thousands separators, no exponent and no prefix. For a count or a sum
 * (orders, revenue, dies) where `fmt` would write "767E+3" and an axis would carry "(×10³)". `step`, the spacing of the
 * ticks being labelled, fixes the decimals of a tick grid as `fmtColorbarAxis` does; without it a whole number has none
 * and a fraction the figures `fmt` gives it.
 */
export function fmtPlainNumber(v: number, step?: number): string {
  if (!Number.isFinite(v)) return String(v);
  const abs = Math.abs(v);
  const decimals = step !== undefined && step > 0 ? Math.min(9, stepDecimals(step))
    : Number.isInteger(v) || abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 10 ? 2 : 3;
  return v.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/**
 * A tick label in a shared scale. With `step` — the spacing of the ticks being
 * labelled — every label carries exactly the decimals that step needs
 * (`stepDecimals`): a 1–10 axis in steps of 2 reads "2 4 6 8", and a bandgap's
 * 1.195–1.205 V in steps of 2 mV reads "1.196 1.198 1.200". Without a step the
 * decimals follow each value's own size — the right rule for a lone value such
 * as a die label, and the wrong one for a tick grid, where it printed "2.00" on
 * a coarse axis and "1.20" five times on a fine one.
 */
function makeTickFormatter(scale: number, step?: number): (v: number) => string {
  const fixed = step !== undefined && step > 0 ? stepDecimals(step / scale) : undefined;
  return (v: number): string => {
    if (!isFinite(v)) return String(v);
    if (v === 0) return '0';
    const scaled = v / scale;
    if (fixed !== undefined) return scaled.toFixed(fixed);
    const a = Math.abs(scaled);
    const digits = a >= 100 ? 0 : a >= 10 ? 1 : 2;
    return scaled.toFixed(digits);
  };
}

/**
 * A data value shown at an axis end — the colorbar's exact min and max — which
 * is not on the tick grid. One decimal more than the ticks, dropped again when
 * it is a zero: with the ticks' own decimals a 9.87 maximum on a 2-step axis
 * would print as "10", a value past the data.
 */
function makeEdgeFormatter(scale: number, step: number | undefined, tick: (v: number) => string): (v: number) => string {
  if (step === undefined || !(step > 0)) return tick;
  const d = stepDecimals(step / scale) + 1;
  return (v: number): string => {
    if (!isFinite(v)) return String(v);
    if (v === 0) return '0';
    const s = (v / scale).toFixed(d);
    return s.endsWith('0') ? s.slice(0, d === 1 ? -2 : -1) : s;
  };
}

export interface AxisFormat {
  /** A tick label: a bare number in the axis's shared scale. */
  tickFmt: (v: number) => string;
  /** A data value at an axis end (not on the tick grid) — see `makeEdgeFormatter`. */
  edgeFmt: (v: number) => string;
  /** Name plus scaled unit, shown once for the axis — e.g. `"Idsat (mA)"`. */
  axisLabel: string;
  /** The scaled unit alone (`"mA"`), for an axis that prints it on every tick; `''` when none. */
  scaledUnit: string;
}

const SUPERSCRIPT: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
/** An axis's exponent note, as a reader writes it: ×10³, ×10⁻⁶; nothing for a power of zero. */
const timesTen = (exp: number): string => (exp === 0 ? '' : `×10${[...String(exp)].map(c => SUPERSCRIPT[c]).join('')}`);

/**
 * The formatting for one numeric axis: a shared SI scale chosen from `vRef`
 * (typically the largest-magnitude value), applied to every tick so the axis
 * reads consistently, with the scaled unit returned once.
 *
 * Pass `step` — the spacing of the ticks, from `fitTicks` (`axisTicks.ts`) —
 * for a tick grid. Omit it for lone values, which keep size-based decimals.
 * Without a unit, values in [0.1, 9999] are unscaled and, with no step, use
 * `fmt()` as before.
 */
export function fmtColorbarAxis(
  vRef: number,
  name: string | null | undefined,
  unit: string | undefined,
  fallbackFormat: 'si' | 'engineering' = 'engineering',
  step?: number,
): AxisFormat {
  const abs = Math.abs(vRef);
  const build = (scale: number, axisLabel: string, scaledUnit: string, plain?: (v: number) => string): AxisFormat => {
    const tickFmt = plain && step === undefined ? plain : makeTickFormatter(scale, step);
    return { tickFmt, edgeFmt: makeEdgeFormatter(scale, step, tickFmt), axisLabel, scaledUnit };
  };

  // A percentage axis is never prefixed: ticks are plain numbers and the label carries the sign.
  if (unit === '%') return build(1, name ? `${name} (%)` : '%', '%');

  // The name already carries the unit it was measured in: keep that unit, unscaled, and let the name be the title.
  if (unit && nameStatesUnit(name, unit)) {
    // A prefixed unit (MHz, mV, nA) is already the readable one. A base unit (A, V, s) with very small or large values
    // is not ("0.00" at every tick), so those take the exponent form the unitless branch uses: "Idsat_A (×10⁻⁶)".
    const readable = abs === 0 || (abs >= 0.1 && abs < 1e4);
    if (resolveUnitPrefix(unit).preScale !== 1 || readable) return build(1, name!, unit);
    return fmtColorbarAxis(vRef, name, undefined, fallbackFormat, step);
  }

  if (unit) {
    // With unit: pick SI prefix from vRef (folded back to the bare base unit first, in case
    // `unit` itself is already prefixed — see resolveUnitPrefix), ticks are bare scaled numbers,
    // label carries prefix+unit.
    const { preScale, base } = resolveUnitPrefix(unit);
    const baseAbs = abs * preScale;
    const [scale, prefix] = baseAbs === 0
      ? ([1, ''] as [number, string])
      : (SI_PREFIXES.find(([s]) => baseAbs >= s * 0.9999) ?? [1e-15, 'f']);

    const scaledUnit = `${prefix}${base}`;
    return build(scale / preScale, name ? `${name} (${scaledUnit})` : scaledUnit, scaledUnit);
  }

  // No unit. Values in the normal display range [0.1, 9999] need no scaling —
  // ticks show as plain numbers and the label is just the name.
  if (abs === 0 || (abs >= 0.1 && abs < 1e4)) {
    return build(1, name ?? '', '', v => fmt(v, undefined, fallbackFormat));
  }

  if (fallbackFormat === 'si') {
    // SI prefix mode: scale ticks by the SI prefix factor; label uses ×10ⁿ notation
    // (the prefix letter alone is cryptic without a unit).
    const [scale] = SI_PREFIXES.find(([s]) => abs >= s * 0.9999) ?? [1e-15, 'f'];
    const exp      = Math.round(Math.log10(scale));
    const expLabel = timesTen(exp);
    return build(scale, name ? (expLabel ? `${name} (${expLabel})` : name) : expLabel, expLabel);
  }

  // Engineering mode: pick the shared E±N exponent from vRef, ticks are bare scaled numbers,
  // label carries the exponent so "8.00" with "Cgg ×10⁻¹⁵" is unambiguous.
  const exp3    = Math.floor(Math.log10(abs) / 3) * 3;
  const clamped = Math.max(-15, Math.min(12, exp3));
  const scale   = Math.pow(10, clamped);
  const expLabel  = timesTen(clamped);
  return build(scale, name ? (expLabel ? `${name} (${expLabel})` : name) : expLabel, expLabel);
}


/**
 * One formatter for a row of one test's values (a statistics row: min, quartiles, mean, max, spread), so every cell of
 * the row is in one unit: "1760 MHz" beside "127 MHz", never "1.76 GHz" beside "127 MHz". The unit is the one the map's
 * colour bar gives a value of `ref`'s size (`fmtColorbarAxis`), so the table and the map name a test alike: `fmax_MHz`
 * stays in MHz. A unitless or percentage value has no prefix to share and is formatted cell by cell, as `fmt` does.
 */
export function fmtRow(ref: number, unit: string | undefined, name?: string | null, fallbackFormat?: 'si' | 'engineering'): (v: number) => string {
  const each = (v: number): string => fmt(v, unit, fallbackFormat);
  if (!unit || unit === '%' || !Number.isFinite(ref)) return each;
  const { preScale, base } = resolveUnitPrefix(unit);
  const { scaledUnit } = fmtColorbarAxis(ref, name, unit, fallbackFormat);
  if (!scaledUnit.endsWith(base)) return each;
  const prefix = scaledUnit.slice(0, scaledUnit.length - base.length);
  const prefixScale = prefix === '' ? 1 : SI_PREFIX_SCALE[prefix];
  if (prefixScale === undefined) return each;
  const factor = preScale / prefixScale;
  return (v: number): string => {
    if (!Number.isFinite(v)) return String(v);
    const scaled = v * factor;
    const a = Math.abs(scaled);
    if (a === 0) return `0 ${scaledUnit}`;
    // Three significant figures below 1 ("0.00412 mA"), so a small spread in a row of large values does not read as 0.
    const digits = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : Math.min(6, 2 - Math.floor(Math.log10(a)));
    return `${scaled.toFixed(digits)} ${scaledUnit}`;
  };
}
