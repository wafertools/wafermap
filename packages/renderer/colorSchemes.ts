import { VIRIDIS, lerpKp, valueToGreyscale } from './colorMap.js';

// Two registries, not one.
//
// Bin palettes and value gradients used to be fused into a single `ColorScheme`
// object ({ forBin, forValue }) selected by one `colorScheme` option. Every
// consequence of that was a defect:
//   - a bin map and a value map could not keep separate choices, so picking a
//     gradient for values and switching to a bin mode reset it (the "not
//     bin-compatible" reset, written out in three places);
//   - every value scheme had to carry a bin palette nobody could select, and a
//     host's own registered bin palette could never appear in the bin menu,
//     which filtered by hardcoded name;
//   - bin colours were hashed from the bin NUMBER, which guarantees identical
//     colours for different bins and ties "green" to bin 1 regardless of
//     `passBins`.
// Bins are categories and values are a continuum; they are chosen, persisted
// and resolved separately. Bin colours are assigned by `resolveBinColors`
// (binColors.ts) from the palette's pass and fail lists — see there for why.

// ── Value gradients ───────────────────────────────────────────────────────────

export interface ValueColorScheme {
  /** Human-readable display name. */
  label: string;
  /**
   * Return a CSS colour string for a continuous value t ∈ [0, 1]. Values are
   * pre-normalized by buildView before this is called.
   */
  forValue: (t: number) => string;
  /**
   * The same gradient for a dark theme, when it must differ there (a scale whose quiet end is the card colour). Used in
   * place of `forValue` when the caller says the map is drawn on a dark theme.
   */
  forDarkValue?: (t: number) => string;
}

const valueRegistry = new Map<string, ValueColorScheme>();

/**
 * Register a named value gradient, making it selectable via the
 * `valueColorScheme` option and listed in the toolbar for value and stacked
 * modes. Call once at startup, before rendering.
 *
 * `forValue` must return a valid CSS colour — an invalid string renders as a
 * silent blank or black die.
 */
export function registerValueColorScheme(name: string, scheme: ValueColorScheme): void {
  valueRegistry.set(name, scheme);
}

/** Retrieve a value gradient by name. Falls back to `'default'`, never undefined. */
export function getValueColorScheme(name?: string): ValueColorScheme {
  return valueRegistry.get(name ?? 'default') ?? valueRegistry.get('default')!;
}

/** All registered value gradients as `{ name, label }`, in registration order. */
export function listValueColorSchemes(): Array<{ name: string; label: string }> {
  return [...valueRegistry.entries()].map(([name, s]) => ({ name, label: s.label }));
}

/**
 * The colour function a value surface must actually use: the named gradient,
 * flipped when `reversed`.
 *
 * **Every surface that colours by value resolves through this** — die fills
 * (`buildView`), the colorbar (`toCanvas`) and the mapless summary's bars, which
 * each look the gradient up independently. Applying the flip at only some of
 * them would show one reading as two different colours on the same screen, with
 * the colorbar — the thing an engineer reads the map against — the most likely
 * to be missed. Reversing is a flag rather than a second registered entry per
 * ramp so the menu stays one list and a host's own gradient gets it for free.
 */
export function resolveValueColorFn(name?: string, reversed?: boolean, dark?: boolean): (t: number) => string {
  const scheme = getValueColorScheme(name);
  const forValue = dark && scheme.forDarkValue ? scheme.forDarkValue : scheme.forValue;
  return reversed ? (t: number) => forValue(1 - t) : forValue;
}

// ── Bin palettes ──────────────────────────────────────────────────────────────

export interface BinColorScheme {
  /** Human-readable display name. */
  label: string;
  /**
   * Colours for passing bins, indexed by bin number: pass bin 1 takes the first,
   * pass bin 2 the second, wrapping round. Convention is greens: an engineer
   * reads green as pass before reading the legend.
   */
  pass: readonly string[];
  /**
   * Colours for failing bins, indexed by bin number: fail bin 2 takes the
   * first, bin 3 the second, wrapping round. Put the most distinct colours at
   * the front — the low bin numbers most programs use land there. Must not
   * resemble the pass colours — a fail bin that reads as a pass is the most
   * expensive misreading a wafer map can produce.
   */
  fail: readonly string[];
}

const binRegistry = new Map<string, BinColorScheme>();

/**
 * Register a named bin palette, making it selectable via the `binColorScheme`
 * option and listed in the toolbar for hard/soft-bin modes. Call once at
 * startup, before rendering.
 *
 * Throws on an empty `pass` or `fail` list: there would be nothing to colour
 * that category with, and the failure is better at registration than as
 * uncoloured dies later.
 */
export function registerBinColorScheme(name: string, scheme: BinColorScheme): void {
  if (!scheme.pass.length || !scheme.fail.length) {
    throw new Error(`registerBinColorScheme('${name}'): 'pass' and 'fail' must each list at least one colour`);
  }
  binRegistry.set(name, scheme);
}

/** Retrieve a bin palette by name. Falls back to `'default'`, never undefined. */
export function getBinColorScheme(name?: string): BinColorScheme {
  return binRegistry.get(name ?? 'default') ?? binRegistry.get('default')!;
}

/** All registered bin palettes as `{ name, label }`, in registration order. */
export function listBinColorSchemes(): Array<{ name: string; label: string }> {
  return [...binRegistry.entries()].map(([name, s]) => ({ name, label: s.label }));
}

// ── Built-in value gradients ──────────────────────────────────────────────────
//
// The `counts` gradient is the exception to the rule below, for the stacked *count* maps only (`stackedBins`,
// `stackedSoftBins`, `stackedFails`, where it is their default): there the normal state, a count of zero, is the quiet
// colour, and any count above zero is warmer and darker the more wafers share it. Viridis stays the default for every
// other value (a measurement's mean has no "none").
//
// Every built-in reads low = dark, high = light, which is how each of these
// ramps is defined by matplotlib and seaborn and how anyone who recognises one
// will read it. That direction is not decoration: it is what makes the rare,
// interesting end of a map the bright end. That holds for a measured value
// (`stackedValues` keeps Viridis). The stacked count maps use `counts` instead:
// there the healthy bulk of the wafer (count 0) is the quiet colour of the page
// and the edge ring or scratch is the strong colour, on a key from none to
// every wafer, so two lots read against the same scale.
//
// A caller who wants the opposite for a given map sets `reverseValueScheme`
// (see `resolveValueColorFn`) rather than selecting a separately registered
// reversed twin — one flag, not two entries per ramp.
//
// The blue–cyan–yellow–red "thermal" ramp that used to be the default was
// removed in favour of these. Like every rainbow ramp its lightness is not
// monotonic — cyan and yellow are both near-peak, blue and red much darker — so
// two different readings land at the same apparent intensity and the fast hue
// turns at cyan and yellow draw contours that are not in the data. `'jet'`
// keeps that family available for anyone who wants it, honestly labelled.

/**
 * Viridis — perceptually uniform dark purple → teal → green → yellow, and the
 * widest lightness span of the built-ins (L* ~10 → ~93), which is what lets a
 * dense die grid resolve small differences. Colour-blind safe.
 *
 * This IS the default gradient; there is no separate `'viridis'` entry, because
 * two menu rows drawing identical maps is the defect that removed the old
 * standalone "Thermal" row.
 */
registerValueColorScheme('default', {
  label: 'Default (Viridis)',
  forValue: (t) => lerpKp(VIRIDIS, t) });

// Cividis keypoints — blue-grey to yellow, avoids red/green transitions.
const CIVIDIS: readonly [number, number, number][] = [
  [  0,  32,  77],
  [ 54,  68, 130],
  [107, 107, 145],
  [180, 154, 108],
  [253, 228,  32],
];

/**
 * Cividis — designed to read the same with and without the common forms of
 * colour-vision deficiency. Was named 'accessible' when bins and values shared
 * one scheme; the bin half of that is now the 'accessible' bin palette.
 */
registerValueColorScheme('cividis', {
  label: 'Cividis (colour-blind safe)',
  forValue: (t) => lerpKp(CIVIDIS, t) });

/**
 * Grey ramp — monochrome print output. Low = dark, high = light, the same rule
 * as every other built-in and the same as matplotlib's `gray`. For the print
 * habit of "more ink means more", set `reverseValueScheme` rather than reaching
 * for a separate reversed scheme.
 */
registerValueColorScheme('greyscale', {
  label: 'Greyscale',
  forValue: (t) => valueToGreyscale(t) });

const PLASMA_KP: readonly [number, number, number][] = [
  [ 13,   8, 135],
  [126,   3, 168],
  [204,  71, 120],
  [248, 149,  64],
  [240, 249,  33],
];

/** Vibrant, perceptually uniform purple → yellow. */
registerValueColorScheme('plasma', {
  label: 'Plasma',
  forValue: (t) => lerpKp(PLASMA_KP, t) });

const INFERNO_KP: readonly [number, number, number][] = [
  [  0,   0,   4],
  [ 87,  16, 110],
  [188,  55,  84],
  [249, 142,   9],
  [252, 255, 164],
];

/** Black → purple → orange → pale yellow; strong ordering on dark dashboards. */
registerValueColorScheme('inferno', {
  label: 'Inferno',
  forValue: (t) => lerpKp(INFERNO_KP, t) });

// Mako is seaborn's cubehelix-derived sequential ramp, sampled at nine even
// stops from `sns.color_palette('mako', as_cmap=True)`. Its sibling Crest was
// measured alongside it and deliberately not kept: at L* ~31 → ~78 against
// Viridis's ~10 → ~93 it has too little lightness span for a dense die grid —
// on a stacked map a scratch all but disappeared into the surrounding green.
// Seaborn pitches crest at line plots, where mako's dark end gets lost; that is
// a different job from colouring thousands of adjacent dies.

const MAKO_KP: readonly [number, number, number][] = [
  [ 11,   4,   5],
  [ 43,  28,  53],
  [ 62,  53, 107],
  [ 59,  86, 152],
  [ 53, 123, 163],
  [ 53, 159, 171],
  [ 75, 194, 173],
  [153, 221, 182],
  [222, 245, 229],
];

/**
 * Mako (seaborn) — near-black → blue → teal → pale green. The closest thing to
 * Viridis in span, with more separation at the top end; its low end is close to
 * black, which on a light canvas can read as unfilled.
 */
registerValueColorScheme('mako', {
  label: 'Mako',
  forValue: (t) => lerpKp(MAKO_KP, t) });

const TRAFFIC_KP: readonly [number, number, number][] = [
  [ 46, 204,  113],  // green
  [241, 196,   15],  // yellow
  [231,  76,   60],  // red
];

/**
 * Green → yellow → red, for parameters where low is good and high is bad.
 * Not colour-blind safe (the ends are a red/green pair).
 */
registerValueColorScheme('traffic', {
  label: 'Traffic (Green–Yellow–Red)',
  forValue: (t) => lerpKp(TRAFFIC_KP, t) });

/**
 * The classic MATLAB rainbow: dark navy → blue → cyan → yellow → red → dark red.
 * Offered for familiarity only — like every rainbow ramp it is not perceptually
 * uniform; prefer Viridis or Cividis when read accuracy or colour-blind safety
 * matters.
 */
const JET_KP: readonly [number, number, number][] = [
  [  0,   0, 128],  // dark navy
  [  0,   0, 255],  // blue
  [  0, 255, 255],  // cyan
  [255, 255,   0],  // yellow
  [255,   0,   0],  // red
  [128,   0,   0],  // dark red
];

registerValueColorScheme('jet', {
  label: 'Jet (MATLAB rainbow)',
  forValue: (t) => lerpKp(JET_KP, t) });

// ── Built-in bin palettes ─────────────────────────────────────────────────────
//
// Both lists were selected by measurement, not by eye: a greedy max–min pick
// (CIEDE2000) from the Okabe-Ito, Paul Tol, Kelly, Tableau and d3 categorical
// sets, keeping clear of the no-data, dimmed, partial and edge-excluded fills
// and excluding every green from the fail list. The front of each list is the
// most distinct, because the lowest bin numbers — the ones most programs use —
// take the front slots.
// `tests/binPalettes.test.mjs` re-measures them and fails if an edit erodes the
// separation, so change these through that test, not around it.

/**
 * Default — 3 pass greens, 19 fail colours, every pair ≥ 16 ΔE00 apart for
 * normal colour vision. Bin 2, the conventional first fail bin, is red, so the
 * common bin-1/bin-2 map reads pass-green / fail-red as engineers expect.
 * That is the FRONT of the fail list, not a rule about failing: every other
 * fail bin takes its own distinct colour (bin 3 indigo, bin 4 amber, bin 5
 * black …), and a lot binning 1/3/4 has no red in it at all. Green does mean
 * pass — the whole pass list is greens — but red does not mean fail, it means
 * bin 2. Do not describe this palette as "green = pass, red = fail"; the
 * quickstart said that and it was wrong for every map past two bins.
 */
registerBinColorScheme('default', {
  label: 'Default',
  pass: ['#2ca02c', '#98df8a', '#1b5e20'],
  fail: [
    '#d62728', '#332288', '#e69f00', '#000000', '#0072b2', '#654522', '#ff9d9a',
    '#aa3377', '#499894', '#e377c2', '#f0e442', '#225555', '#79706e', '#33bbee',
    '#ee7733', '#999933', '#9467bd', '#663333', '#cc6677',
  ],
});

/**
 * Colour-blind safe — 2 pass colours (Okabe-Ito bluish green family), 14 fail
 * colours, every pair ≥ 8.8 ΔE00 apart under simulated deuteranopia,
 * protanopia AND tritanopia simultaneously. Fewer colours than Default because
 * that is what the constraint allows; past 14 fail bins the colours repeat and
 * the map raises a `bin-colors-shared` warning. `markFailingDies` adds a
 * pass/fail channel that does not depend on colour at all.
 */
registerBinColorScheme('accessible', {
  label: 'Colour-blind safe',
  pass: ['#009e73', '#44bb99'],
  fail: [
    '#d55e00', '#000000', '#604e97', '#882d17', '#f3c300', '#222255', '#225555',
    '#a1caf1', '#9467bd', '#8c564b', '#b07aa1', '#eedd88', '#f38400', '#663333',
  ],
});

// ── Counts ────────────────────────────────────────────────────────────────────
//
// Zero is the card colour nudged 8% towards the text colour of the theme. Any count above zero starts 15% of the way
// along the ramp, so a single occurrence is never mistaken for none. Light themes run pale to dark red; dark themes
// reverse the lightness (dark brown to pale), so the strong end is always the one that stands out from the ground.

const COUNTS_LIGHT = { quiet: [227, 227, 227], stops: ['#fdd49e', '#fc8d59', '#d7301f', '#7f0000'] } as const;
const COUNTS_DARK = { quiet: [58, 58, 61], stops: ['#7f2704', '#d7301f', '#fc8d59', '#fee8c8'] } as const;

function countsRamp(def: { quiet: readonly number[]; stops: readonly string[] }): (t: number) => string {
  const pts: Array<readonly number[]> = [def.quiet, ...def.stops.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)])];
  return (t) => {
    if (!(t > 0)) return `rgb(${pts[0].join(', ')})`;
    const u = (0.15 + 0.85 * Math.min(1, t)) * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(u)), f = u - i;
    const c = pts[i].map((v, k) => Math.round(v + (pts[i + 1][k] - v) * f));
    return `rgb(${c.join(', ')})`;
  };
}

registerValueColorScheme('counts', {
  label: 'Counts (quiet when none)',
  forValue: countsRamp(COUNTS_LIGHT),
  forDarkValue: countsRamp(COUNTS_DARK) });
