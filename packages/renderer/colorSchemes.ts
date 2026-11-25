import { VIRIDIS, lerpKp, valueToGreyscale } from './colorMap.js';

// Plot gradients: the named ramps a My charts plot can choose for itself (`colorGradient`).
//
// What the reader sees everywhere else (maps, Insights, tables, reports) is coloured by a data colour scheme
// (dataColors.ts). These ramps only serve a plot that names its own gradient, and a host that registered one.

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

/** The gradients a plot can choose for itself, as `{ name, label }`, in registration order. */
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

const TRAFFIC_KP: readonly [number, number, number][] = [
  [ 46, 204,  113],  // green
  [241, 196,   15],  // yellow
  [231,  76,   60],  // red
];

/**
 * Green → yellow → red, for parameters where low is good and high is bad.
 * Not colour-blind safe: the ends are a red/green pair. Offered for readers who want the convention.
 */
registerValueColorScheme('traffic', {
  label: 'Traffic (green–yellow–red)',
  forValue: (t) => lerpKp(TRAFFIC_KP, t) });

/**
 * The classic MATLAB rainbow: dark navy → blue → cyan → yellow → red → dark red.
 * Offered for familiarity only — like every rainbow ramp it is not perceptually
 * uniform, and not colour-blind safe; prefer Viridis or Cividis when read
 * accuracy or colour-blind safety matters.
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
