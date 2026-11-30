// Data colour schemes: one choice, every colour a reader sees that stands for data.
//
// A scheme is a complete set of colours, one per role, so a reader's choice reaches every map, chart, table tint and
// panel bar that shows the same kind of thing:
//
//   measured   a value with no good or bad end (sequential; Reverse applies here only)
//   rating     good to bad: a yield, a pass rate, a Ppk class, a shortfall tint (lightness runs one way, worst strongest;
//              the good end is a colour of its own)
//   signed     below to above a centre: a z-score, a correlation, a difference
//   counts     none is quiet, more is stronger: a stacked count map, a count heatmap
//   categories which one is this: a wafer, a split, a metadata value
//   bins       pass and fail lists for the bin colours, and the pass/fail display of a value map
//   quantity   the single fill of a bar that only says "how much"
//
// Lightness carries the order in every ramp, so it survives the common kinds of colour blindness and greyscale; hue
// only helps. Every stop was measured (`notes/tools/data-colours` in the project's notes; `tests/dataColors.test.mjs`
// re-measures them), so change a stop through that test, not around it.

import { noticeOnce } from './deprecate.js';
import type { PlotMode } from './buildView.js';
import { colorRegistryVersion, getBinColorScheme, hasValueColorScheme, resolveValueColorFn } from './colorSchemes.js';

export type Rgb = [number, number, number];

/** A role's stops for a light theme and for a dark one, from the low end (t = 0) to the high end (t = 1). */
export interface RoleStops { light: readonly string[]; dark: readonly string[] }

export interface DataColorScheme {
  /** Name shown in the Data colours menu. */
  label: string;
  /** A measured value, low to high. */
  measured: readonly string[];
  /**
   * Good to bad, drawn from the worst (t = 0, a yield of 0%) to the best (t = 1, 100%). A yield has no neutral
   * middle, so this is not a two-ended scale: lightness changes one way only, the worst the strongest (dark on a light
   * card, bright on a dark one) and the best the calmest, and hue only helps.
   */
  rating: RoleStops;
  /** Below to above a centre: the lowest value (t = 0), the centre (0.5), the highest (1). */
  signed: RoleStops;
  /** None to the most: t = 0 is the quiet colour. */
  counts: RoleStops;
  /** Which-one-is-this colours, in order; the list wraps. */
  categories: readonly string[];
  /** The bin palette: pass colours, indexed by bin number, then fail colours. */
  bins: { pass: readonly string[]; fail: readonly string[] };
  /** The pass/fail display of a value map. */
  passFail: { pass: string; failLow: string; failHigh: string };
  /** The fill of a bar that says only "how much". */
  quantity: string;
}

// ── Colour arithmetic ─────────────────────────────────────────────────────────────────────────────────────────────

const hexRgb = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgbHex = (c: readonly number[]): string => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** @internal A ramp's colour at `t` in [0, 1] (clamped; a non-finite `t` reads as 0). */
export function rampRgb(stops: readonly string[], t: number): Rgb {
  const v = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const u = v * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  return mixRgb(hexRgb(stops[i]), hexRgb(stops[i + 1]), u - i);
}

export const cssRgb = (c: readonly number[]): string => `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;

/**
 * A two-ended scale's dark form: the pale middle is swapped for a dark one, so a value near the centre fades into a dark
 * card instead of glowing, and each side keeps its strong end.
 */
const DARK_MIDDLE: Rgb = [62, 62, 66];
const darkForm = (s: readonly string[]): string[] => [
  s[1], rgbHex(mixRgb(hexRgb(s[1]), DARK_MIDDLE, 0.55)), rgbHex(DARK_MIDDLE), rgbHex(mixRgb(hexRgb(s[3]), DARK_MIDDLE, 0.55)), s[3],
];
const twoEnded = (s: readonly string[]): RoleStops => ({ light: s, dark: darkForm(s) });
/** Counts: the quiet end is a light grey on a light card and a dark grey on a dark one. */
const countStops = (light: readonly string[], dark: readonly string[]): RoleStops => ({ light: ['#e3e3e3', ...light], dark: ['#3a3a3d', ...dark] });

// ── The five schemes ──────────────────────────────────────────────────────────────────────────────────────────────

/** More colours for a chart with more groups than a scheme's first round: muted tones, never repeating one already there. */
const SECOND_ROUND = ['#882255', '#117733', '#AA4499', '#DDCC77', '#44AA99', '#6C5B9E', '#B8B84A', '#4D4D4D'];
const withSecondRound = (first: readonly string[]): string[] => [...first, ...SECOND_ROUND.filter(c => !first.some(f => f.toLowerCase() === c.toLowerCase()))];

const SCHEMES: Record<string, DataColorScheme> = {
  classic: {
    label: 'Classic',
    measured: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
    rating: {
      light: ['#6e0616', '#8c0b13', '#a82309', '#ba4400', '#c76300', '#ca8500', '#c0ab40', '#c0cd89', '#8ce9ff'],
      dark: ['#ffa390', '#ff9373', '#f5854c', '#dc7f21', '#b77e00', '#887e00', '#4d7b28', '#00707a', '#004794'] },
    signed: twoEnded(['#c51b7d', '#e9a3c9', '#f7f7f7', '#a1d76a', '#4d9221']),
    counts: countStops(['#fdd49e', '#fc8d59', '#d7301f', '#7f0000'], ['#843016', '#c0441f', '#f07a45', '#fdc497']),
    categories: withSecondRound(['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#A06CD5', '#8C6D31']),
    bins: {
      pass: ['#43a047', '#1b5e20', '#a5d6a7'],
      fail: ['#b2182b', '#17becf', '#f6a600', '#f7b6d2', '#225555', '#7986cb', '#aa4499', '#654522', '#ff8a65', '#999933',
        '#848482', '#fff176', '#cc6677', '#0067a5', '#a1caf1', '#009988', '#9c755f', '#555555', '#d55e00', '#663333',
        '#e377c2', '#604e97', '#c49c94'],
    },
    passFail: { pass: '#43a047', failLow: '#3498db', failHigh: '#b2182b' },
    quantity: '#4e79a7',
  },
  'okabe-ito': {
    label: 'Okabe-Ito',
    measured: ['#00204d', '#36448a', '#6b6b91', '#b49a6c', '#fde420'],
    rating: {
      light: ['#67170d', '#871904', '#a42a00', '#bb4300', '#cc6000', '#d38000', '#c9a836', '#c3cd80', '#94e8ff'],
      dark: ['#ffa589', '#fe956e', '#f28649', '#dd7e1c', '#bc7c00', '#887e00', '#148043', '#007088', '#004890'] },
    signed: twoEnded(['#5e3c99', '#b2abd2', '#f5f5f5', '#fdb863', '#c26a00']),
    counts: countStops(['#fde0b2', '#f0a35e', '#d55e00', '#7a2e00'], ['#7a3a10', '#b5551a', '#e8873d', '#f8cf9c']),
    categories: withSecondRound(['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#A06CD5', '#8C6D31']),
    bins: {
      pass: ['#009e73', '#44bb99'],
      fail: ['#d55e00', '#604e97', '#882d17', '#f3c300', '#225555', '#a1caf1', '#9467bd', '#8c564b', '#b07aa1', '#eedd88',
        '#f38400', '#663333'],
    },
    passFail: { pass: '#009e73', failLow: '#0072b2', failHigh: '#d55e00' },
    quantity: '#5a7fa8',
  },
  calm: {
    label: 'Calm',
    measured: ['#2a1a5e', '#3f5a9e', '#4f9bb0', '#9fd0a0', '#f0f5c8'],
    rating: {
      light: ['#5a241c', '#742f20', '#8c4223', '#a05826', '#ae7130', '#b78c41', '#b9ac62', '#c3cc93', '#a6e6ff'],
      dark: ['#f9ab99', '#f19b81', '#e48e63', '#d08447', '#b37f36', '#8f7b2d', '#57793f', '#006d77', '#00457d'] },
    signed: twoEnded(['#762a83', '#c2a5cf', '#f7f7f7', '#acd39e', '#1b7837']),
    counts: countStops(['#ecd9a8', '#c99a4e', '#8c5a1e', '#4a2a06'], ['#5c4020', '#8c6430', '#c49a50', '#efdcae']),
    categories: withSecondRound(['#A06CD5', '#88CCEE', '#44AA99', '#117733', '#999933', '#DDCC77', '#CC6677', '#882255', '#AA4499']),
    bins: {
      pass: ['#44aa99', '#1d6b5c', '#a6dccf'],
      fail: ['#cc6677', '#f0e442', '#33bbee', '#f38400', '#604e97', '#654522', '#ffcccc', '#848482', '#0077bb', '#ce93d8',
        '#cc3311', '#882255', '#999933', '#555555', '#f99379', '#9c755f', '#7986cb', '#ffbe7d', '#aa4499'],
    },
    passFail: { pass: '#44aa99', failLow: '#88ccee', failHigh: '#cc6677' },
    quantity: '#6f8faf',
  },
  vivid: {
    label: 'Vivid',
    measured: ['#000004', '#57106e', '#bc3754', '#f98e09', '#fcffa4'],
    rating: {
      light: ['#7a000e', '#9c0008', '#bd0000', '#d51200', '#e24a00', '#dd7a00', '#c7a914', '#c2ce75', '#7feaff'],
      dark: ['#ff9987', '#ff8569', '#ff7845', '#ed730c', '#c67600', '#848000', '#008356', '#00718c', '#00479e'] },
    signed: twoEnded(['#8e0152', '#de77ae', '#f7f7f7', '#7fbc41', '#276419']),
    counts: countStops(['#ffd39a', '#ff8a3d', '#d42a00', '#6b0000'], ['#7a1e00', '#c43a00', '#ff7a2e', '#ffd2a0']),
    categories: withSecondRound(['#0077BB', '#33BBEE', '#009988', '#EE7733', '#CC3311', '#EE3377', '#BBBBBB', '#5B3A9E']),
    bins: {
      pass: ['#009988', '#00574d', '#6fe0d0'],
      fail: ['#cc3311', '#66ccee', '#dcd300', '#f7b6d2', '#0072b2', '#aa3377', '#f28e2b', '#79706e', '#9575cd', '#ee6677',
        '#663333', '#999933', '#654522', '#c49c94', '#e377c2', '#604e97'],
    },
    passFail: { pass: '#009988', failLow: '#0077bb', failHigh: '#cc3311' },
    quantity: '#3a6ea5',
  },
  night: {
    label: 'Night',
    measured: ['#3a2f6b', '#3d6aa8', '#37a0b4', '#6fd6b8', '#def5e5'],
    rating: {
      light: ['#73002d', '#90002f', '#ab192a', '#bd3f22', '#c8621b', '#ca8423', '#c4aa49', '#c4cc87', '#9ae7ff'],
      dark: ['#ff9aae', '#ff8b8f', '#fa8062', '#e3793d', '#bf791f', '#8b7d12', '#1d8045', '#006f7b', '#004790'] },
    signed: twoEnded(['#6a3d9a', '#b39ddb', '#f2f2f2', '#a5d6a7', '#2e7d32']),
    counts: countStops(['#f4a7c3', '#e0628f', '#ad1457', '#4a0026'], ['#9a3a64', '#c45589', '#e889b0', '#fbd3e3']),
    categories: withSecondRound(['#88CCEE', '#EE8866', '#DDCC77', '#CC6677', '#AA4499', '#44AA99', '#BBCC33', '#DDDDDD']),
    bins: {
      pass: ['#4dd0e1', '#1e8fa3', '#b8f0f7'],
      fail: ['#f06292', '#dcd300', '#64b5f6', '#ff7f0e', '#604e97', '#882d17', '#848482', '#ffcccc', '#0072b2', '#882255',
        '#ce93d8', '#555555', '#999933', '#7986cb', '#9c755f', '#ffb74d', '#f99379', '#654522', '#d62728', '#aa4499',
        '#c2b280', '#e25822'],
    },
    passFail: { pass: '#4dd0e1', failLow: '#64b5f6', failHigh: '#f06292' },
    quantity: '#5c8fbf',
  },
};

const registry = new Map<string, DataColorScheme>(Object.entries(SCHEMES));

/** The scheme used when none is chosen, or the name is not registered. */
export const DEFAULT_DATA_COLORS = 'classic';

/**
 * Add a scheme a reader can choose in the Data colours menu, or replace one by name. Call once at startup, before
 * rendering. Every role must be complete: a missing stop would draw a blank or black die.
 */
export function registerDataColorScheme(name: string, scheme: DataColorScheme): void {
  const need = (ok: boolean, what: string): void => { if (!ok) throw new Error(`registerDataColorScheme('${name}'): ${what}`); };
  need(scheme.measured.length >= 2, "'measured' needs at least two colours");
  for (const r of ['rating', 'signed', 'counts'] as const) need(scheme[r].light.length >= 2 && scheme[r].dark.length >= 2, `'${r}' needs at least two light and two dark colours`);
  need(scheme.categories.length >= 1, "'categories' needs at least one colour");
  need(scheme.bins.pass.length >= 1 && scheme.bins.fail.length >= 1, "'bins.pass' and 'bins.fail' must each list at least one colour");
  const isHex = (c: unknown): boolean => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
  const allColours = [
    ...scheme.measured, ...scheme.rating.light, ...scheme.rating.dark, ...scheme.signed.light, ...scheme.signed.dark,
    ...scheme.counts.light, ...scheme.counts.dark, ...scheme.categories, ...scheme.bins.pass, ...scheme.bins.fail,
    scheme.passFail?.pass, scheme.passFail?.failLow, scheme.passFail?.failHigh, scheme.quantity,
  ];
  need(!!scheme.passFail && !!scheme.quantity, "'passFail' (pass, failLow, failHigh) and 'quantity' are required");
  need(allColours.every(isHex), 'every colour must be written as #rrggbb');
  registry.set(name, scheme);
}

/** The registered schemes as `{ name, label }`, in registration order (Classic first). */
export function listDataColorSchemes(): Array<{ name: string; label: string }> {
  return [...registry.entries()].map(([name, s]) => ({ name, label: s.label }));
}

/**
 * @internal The one rule for which scheme a surface draws: the reader's when registered (or a scheme with a host's bin
 * palette or value gradient over it, from {@link effectiveDataColors}), else Classic.
 */
export function dataColorsName(preferred: string | undefined): string {
  if (!preferred) return DEFAULT_DATA_COLORS;
  if (registry.has(preferred)) return preferred;
  return parseOverrides(preferred) ? preferred : DEFAULT_DATA_COLORS;
}

/** @internal The scheme named `name`; an unknown or missing name is Classic, never undefined. */
export function dataColorsFor(name?: string): DataColorScheme {
  const resolved = dataColorsName(name);
  return registry.get(resolved) ?? overriddenScheme(resolved).scheme;
}

// ── A host's bin palette and value gradient over a scheme ─────────────────────────────────────────────────────────
//
// `binColorScheme` and `valueColorScheme` name a bin palette and a value gradient (colorSchemes.ts) that replace those
// parts of whichever data colour scheme the reader chooses. Rather than carry three names to every surface, the three
// are folded into one scheme name, `<scheme>|bins:<palette>|values:<gradient>`, which every surface resolves through
// `dataColorsFor` like any other: a map, its colour bar, the charts, the panel and the reports then agree by
// construction. Such a name is never listed in the Colours menu; the reader's three choices are.

const OVERRIDE_RE = /^(.*)\|bins:([^|]*)\|values:([^|]*)$/;

interface Overrides { base: string; bins?: string; values?: string }

function parseOverrides(name: string): Overrides | undefined {
  const m = OVERRIDE_RE.exec(name);
  if (!m) return undefined;
  return { base: registry.has(m[1]) ? m[1] : DEFAULT_DATA_COLORS, bins: binOverride(m[2]), values: valueOverride(m[3]) };
}

/** A bin palette name that changes the scheme's bins: `'accessible'` or a host's palette; `'default'` changes nothing. */
function binOverride(name: string | undefined): string | undefined {
  if (!name || name === 'default') return undefined;
  if (name === 'accessible' || getBinColorScheme(name)) return name;
  noticeOnce(`binColorScheme:${name}`, `binColorScheme '${name}' is not registered; the colour scheme's own bin colours are used. Register it with registerBinColorScheme.`);
  return undefined;
}

/** A value gradient name that changes the scheme's measured ramp; `'default'` changes nothing. */
function valueOverride(name: string | undefined): string | undefined {
  if (!name || name === 'default') return undefined;
  if (hasValueColorScheme(name)) return name;
  noticeOnce(`valueColorScheme:${name}`, `valueColorScheme '${name}' is not registered; the colour scheme's own colours are used. Register it with registerValueColorScheme.`);
  return undefined;
}

/**
 * @internal The scheme name every surface draws by: the reader's data colour scheme (`dataColors`), with the bin palette
 * (`binColorScheme`) and value gradient (`valueColorScheme`) they chose in its place where they chose one.
 */
export function effectiveDataColors(dataColors: string | undefined, binColorScheme?: string, valueColorScheme?: string): string {
  const parsed = dataColors ? parseOverrides(dataColors) : undefined;
  const base = parsed ? parsed.base : dataColorsName(dataColors);
  // A name that already carries a palette or gradient keeps it unless a new one is named.
  const bins = binOverride(binColorScheme) ?? parsed?.bins;
  const values = valueOverride(valueColorScheme) ?? parsed?.values;
  return bins || values ? `${base}|bins:${bins ?? ''}|values:${values ?? ''}` : base;
}

/** @internal The reader's data colour scheme within a name from {@link effectiveDataColors}. */
export function baseDataColors(name: string | undefined): string {
  const parsed = name ? parseOverrides(name) : undefined;
  return parsed ? parsed.base : dataColorsName(name);
}

/** A CSS colour as RGB: `#rgb`, `#rrggbb`, `rgb()` or `rgba()`; anything else is undefined. */
function parseCssRgb(c: string): Rgb | undefined {
  const t = c.trim();
  if (/^#[0-9a-f]{6}$/i.test(t)) return hexRgb(t);
  if (/^#[0-9a-f]{3}$/i.test(t)) return hexRgb('#' + t[1] + t[1] + t[2] + t[2] + t[3] + t[3]);
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

/** A gradient as stops for the surfaces that read a ramp (charts, keys); the map's own dies call the gradient itself. */
function sampleGradient(fn: (t: number) => string): string[] | undefined {
  const stops: string[] = [];
  for (let i = 0; i <= 64; i++) {
    const rgb = parseCssRgb(fn(i / 64));
    if (!rgb) return undefined;
    stops.push(rgbHex(rgb));
  }
  return stops;
}

interface OverriddenScheme { scheme: DataColorScheme; values?: string; version: number }
const overridden = new Map<string, OverriddenScheme>();

function overriddenScheme(name: string): OverriddenScheme {
  const cached = overridden.get(name);
  if (cached && cached.version === colorRegistryVersion()) return cached;
  const o = parseOverrides(name)!;
  const base = registry.get(o.base)!;
  const scheme: DataColorScheme = { ...base };
  if (o.bins) {
    const palette = o.bins === 'accessible' ? registry.get('okabe-ito')!.bins : getBinColorScheme(o.bins)!;
    scheme.bins = { pass: palette.pass, fail: palette.fail };
  }
  if (o.values) {
    const light = sampleGradient(resolveValueColorFn(o.values, false, false));
    const dark = sampleGradient(resolveValueColorFn(o.values, false, true));
    if (light) {
      scheme.measured = light;
      scheme.counts = { light, dark: dark ?? light };
    }
  }
  const entry = { scheme, values: o.values, version: colorRegistryVersion() };
  overridden.set(name, entry);
  return entry;
}

// ── Roles ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The yield and pass-rate key: a linear scale from 0% to 100%, named at these points. Fixed, not a setting. */
export const RATING_BREAKS: readonly number[] = [0, 25, 50, 75, 100];

/**
 * @internal Where a yield or pass rate, in percent, sits on the rating scale: 0 at 0%, 1 at 100%, linear between, so
 * equal distances on the key are equal differences in yield and a lot yielding 15% is told apart from one yielding 45%.
 */
export function ratingT(percent: number): number {
  if (!Number.isFinite(percent) || percent <= RATING_BREAKS[0]) return 0;
  if (percent >= 100) return 1;
  for (let i = 1; i < RATING_BREAKS.length; i++) {
    if (percent <= RATING_BREAKS[i]) return (i - 1 + (percent - RATING_BREAKS[i - 1]) / (RATING_BREAKS[i] - RATING_BREAKS[i - 1])) / (RATING_BREAKS.length - 1);
  }
  return 1;
}

/** @internal The inverse of {@link ratingT}: the percent at `t`, for a colour key's ticks. */
export function ratingPercentAt(t: number): number {
  const u = Math.min(1, Math.max(0, t)) * (RATING_BREAKS.length - 1);
  const i = Math.min(RATING_BREAKS.length - 2, Math.floor(u));
  return RATING_BREAKS[i] + (RATING_BREAKS[i + 1] - RATING_BREAKS[i]) * (u - i);
}

/** @internal Good to bad: `t` 0 is the worst (a yield of 0%), 1 the best (100%). */
export const ratingColor = (t: number, scheme: DataColorScheme, dark: boolean): Rgb => rampRgb(dark ? scheme.rating.dark : scheme.rating.light, t);
/** @internal Below to above a centre: `t` 0 is the lowest value, 0.5 the centre. */
export const signedColor = (t: number, scheme: DataColorScheme, dark: boolean): Rgb => rampRgb(dark ? scheme.signed.dark : scheme.signed.light, Number.isFinite(t) ? t : 0.5);
/**
 * @internal None to the most: `t` 0 is the quiet colour. Any `t` above 0 starts 15% along, so a single occurrence is
 * never mistaken for none.
 */
export function countColor(t: number, scheme: DataColorScheme, dark: boolean): Rgb {
  const v = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  return rampRgb(dark ? scheme.counts.dark : scheme.counts.light, v > 0 ? 0.15 + 0.85 * v : 0);
}
/** @internal A measured value; `reversed` flips the ramp (Reverse applies to this role only). */
export const measuredColor = (t: number, scheme: DataColorScheme, reversed = false, greyscale = false): Rgb =>
  rampRgb(greyscale ? GREY_RAMP : scheme.measured, reversed ? 1 - (Number.isFinite(t) ? t : 0) : t);

/**
 * The measured ramp in greys, for a reader who prints in black and white or wants to read a value without hue. Lightness
 * alone carries the order, low dark to high light, in the range of `valueToGreyscale` (never pure black or white), and
 * it is the same on a light and a dark theme. Reverse applies to it as to any measured ramp.
 */
const GREY_RAMP: readonly string[] = ['#1e1e1e', '#5c5c5c', '#8a8a8a', '#b8b8b8', '#e6e6e6'];

/** Where each shortfall step sits on the rating scale: all on its bad side, so a tint never shows the good colour. */
const SHORTFALL_T: Readonly<Record<1 | 2 | 3, number>> = { 1: 0.625, 2: 0.45, 3: 0.25 };
/** How much of that colour a table cell takes: a tint, never a fill, so the number stays legible on a light or dark card. */
export const SHORTFALL_ALPHA: Readonly<Record<1 | 2 | 3, number>> = { 1: 0.14, 2: 0.26, 3: 0.42 };

/** @internal The solid colour of shortfall step 1, 2 or 3 (a bar's fill), from the rating scale's bad side. */
export const shortfallRgb = (step: 1 | 2 | 3, scheme: DataColorScheme, dark = false): Rgb => {
  // The dark form swaps its bad end for a lighter one; either way it is the bad side of the scale.
  return ratingColor(SHORTFALL_T[step], scheme, dark);
};

/** @internal The translucent tint of shortfall step 1, 2 or 3 (a table cell's background). */
export const shortfallTint = (step: 1 | 2 | 3, scheme: DataColorScheme): string => {
  const [r, g, b] = ratingColor(SHORTFALL_T[step], scheme, false);
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${SHORTFALL_ALPHA[step]})`;
};

/** A bar's fill on a white page (a report): the quantity colour at 55%, the rest white. */
export const barOnWhite = (quantity: string): string => rgbHex(mixRgb(hexRgb('#ffffff'), hexRgb(quantity), 0.55));

/** The five colours the pass/fail display of a value map and its legend draw. */
export interface PassFailFills { pass: string; failLow: string; failHigh: string }

// ── Which role a map draws ────────────────────────────────────────────────────────────────────────────────────────

/** Which role of the scheme colours a map's dies. */
export type ValueRole = 'measured' | 'counts' | 'signed';

/** The stacked modes whose dies are counts of wafers: they always take the counts role. */
const COUNT_MODES: ReadonlySet<PlotMode> = new Set<PlotMode>(['stackedBins', 'stackedSoftBins', 'stackedFails']);

/**
 * @internal The one rule for which role colours a map, and whether Reverse applies. A stacked count map takes `counts`
 * and a signed map (the difference map) `signed`, whatever the reader chose; any other map takes the scheme's `measured`
 * ramp. Reverse applies to `measured` only (a reversed counts scale would make none the strong colour).
 */
export function valueSchemeFor(plotMode: PlotMode | undefined, options: { signed?: boolean } = {}): { role: ValueRole; reversible: boolean } {
  if (plotMode && COUNT_MODES.has(plotMode)) return { role: 'counts', reversible: false };
  if (options.signed) return { role: 'signed', reversible: false };
  return { role: 'measured', reversible: true };
}

/**
 * The colour function a value surface must use: the scheme's role at `t` in [0, 1], reversed for `measured` when asked.
 *
 * **Every surface that colours a map value resolves through this** (die fills, the colour bar, the mapless summary's bars),
 * so one reading is one colour on the whole screen.
 */
export function valueColorFn(schemeName: string | undefined, role: ValueRole, reversed: boolean, dark: boolean, greyscale = false): (t: number) => string {
  const scheme = dataColorsFor(schemeName);
  // A host's own gradient colours a measured value and a stacked count map exactly as it defines them, Reverse included.
  const resolved = dataColorsName(schemeName);
  const gradient = registry.has(resolved) ? undefined : overriddenScheme(resolved).values;
  if (gradient && (role === 'measured' || role === 'counts') && !greyscale) return resolveValueColorFn(gradient, reversed, dark);
  if (role === 'counts') return t => cssRgb(countColor(t, scheme, dark));
  if (role === 'signed') return t => cssRgb(signedColor(t, scheme, dark));
  return t => cssRgb(measuredColor(t, scheme, reversed, greyscale));
}

/** @internal The pass/fail display's fills for a scheme. */
export const passFailFillsFor = (schemeName: string | undefined): PassFailFills => ({ ...dataColorsFor(schemeName).passFail });

/** The CSS custom properties a surface sets on its root so a table tint or panel bar needs no plumbing from the scheme. */
export function dataColorVars(schemeName: string | undefined, dark: boolean): Record<string, string> {
  const s = dataColorsFor(schemeName);
  return {
    '--wmap-data-scheme': dataColorsName(schemeName),
    '--wmap-data-quantity': s.quantity,
    '--wmap-data-shortfall-1': shortfallTint(1, s), '--wmap-data-shortfall-2': shortfallTint(2, s), '--wmap-data-shortfall-3': shortfallTint(3, s),
    '--wmap-data-signed-low': cssRgb(signedColor(0, s, dark)), '--wmap-data-signed-high': cssRgb(signedColor(1, s, dark)),
  };
}
