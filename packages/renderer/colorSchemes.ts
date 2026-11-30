import { VIRIDIS, lerpKp, valueToGreyscale } from './colorMap.js';

// Value gradients and bin palettes, by name.
//
// A data colour scheme (dataColors.ts) colours everything a reader sees by default. A value gradient or bin palette named
// here replaces one part of it: `valueColorScheme` the measured ramp (and the ramp of a stacked count map),
// `binColorScheme` the bin palette, on top of whichever scheme the reader chooses (`effectiveDataColors`). A My charts
// plot can also name a gradient for itself (`colorGradient`). A host registers its own with `registerValueColorScheme`
// and `registerBinColorScheme`; those are listed in the Colours menu under their own labels.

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
/** The gradients the library registers itself; a host's own are every other name. */
const builtInGradients = new Set<string>();
/** Bumped on every registration, so a scheme built from a gradient or palette is rebuilt when either changes. */
let registryVersion = 0;

/** @internal The registration count, for caches built from these registries. */
export const colorRegistryVersion = (): number => registryVersion;

function registerBuiltInGradient(name: string, scheme: ValueColorScheme): void {
  valueRegistry.set(name, scheme);
  builtInGradients.add(name);
  registryVersion++;
}

/**
 * Register a named value gradient, making it selectable via the `valueColorScheme` option and listed under its label in
 * the Colours menu for value and stacked maps. It replaces the data colour scheme's measured ramp while it is chosen,
 * whichever scheme the reader picks. Call once at startup, before rendering.
 *
 * `forValue` must return a valid CSS colour (`#rrggbb`, `#rgb` or `rgb()`); an invalid string renders as a silent blank
 * or black die.
 */
export function registerValueColorScheme(name: string, scheme: ValueColorScheme): void {
  valueRegistry.set(name, scheme);
  builtInGradients.delete(name);
  registryVersion++;
}

/** @internal Whether `name` is a gradient a host registered (listed in the Colours menu), not one of the library's. */
export const isHostGradient = (name: string): boolean => valueRegistry.has(name) && !builtInGradients.has(name);

/** @internal Whether `name` is a registered gradient. */
export const hasValueColorScheme = (name: string): boolean => valueRegistry.has(name);

/** Retrieve a value gradient by name. Falls back to `'default'`, never undefined. */
export function getValueColorScheme(name?: string): ValueColorScheme {
  return valueRegistry.get(name ?? 'default') ?? valueRegistry.get('default')!;
}

/** The registered value gradients, as `{ name, label }`, in registration order (`'default'`, Viridis, first). */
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
registerBuiltInGradient('default', {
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
registerBuiltInGradient('cividis', {
  label: 'Cividis (colour-blind safe)',
  forValue: (t) => lerpKp(CIVIDIS, t) });

/**
 * Grey ramp — monochrome print output. Low = dark, high = light, the same rule
 * as every other built-in and the same as matplotlib's `gray`. For the print
 * habit of "more ink means more", set `reverseValueScheme` rather than reaching
 * for a separate reversed scheme.
 */
registerBuiltInGradient('greyscale', {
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
registerBuiltInGradient('plasma', {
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
registerBuiltInGradient('inferno', {
  label: 'Inferno',
  forValue: (t) => lerpKp(INFERNO_KP, t) });

// Mako is seaborn's cubehelix-derived sequential ramp, sampled at nine even stops from
// `sns.color_palette('mako', as_cmap=True)`.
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
 * Mako (seaborn) — near-black → blue → teal → pale green. Its low end is close to black, which on a light canvas can
 * read as unfilled.
 */
registerBuiltInGradient('mako', {
  label: 'Mako',
  forValue: (t) => lerpKp(MAKO_KP, t) });

const TRAFFIC_KP: readonly [number, number, number][] = [
  [ 46, 204,  113],  // green
  [241, 196,   15],  // yellow
  [231,  76,   60],  // red
];

/**
 * Green → yellow → red, for parameters where low is good and high is bad.
 * Not colour-blind safe: the ends are a red/green pair. Offered for readers who want the convention.
 */
registerBuiltInGradient('traffic', {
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

registerBuiltInGradient('jet', {
  label: 'Jet (MATLAB rainbow)',
  forValue: (t) => lerpKp(JET_KP, t) });

// ── Bin palettes ──────────────────────────────────────────────────────────────

/** A bin palette: pass colours, then fail colours, each taken in bin-number order. */
export interface BinColorScheme {
  /** Name shown in the Colours menu. */
  label: string;
  pass: readonly string[];
  fail: readonly string[];
}

const binRegistry = new Map<string, BinColorScheme>();

/**
 * Register a named bin palette, making it selectable via the `binColorScheme` option and listed under its label in the
 * Colours menu for bin maps. It replaces the data colour scheme's bin palette while it is chosen, whichever scheme the
 * reader picks; `BinDef.color` still wins over it. Call once at startup, before rendering.
 */
export function registerBinColorScheme(name: string, scheme: BinColorScheme): void {
  if (!scheme.pass.length || !scheme.fail.length) throw new Error(`registerBinColorScheme('${name}'): 'pass' and 'fail' must each list at least one colour`);
  if (name === 'default' || name === 'accessible') throw new Error(`registerBinColorScheme('${name}'): '${name}' is a built-in name; choose another`);
  binRegistry.set(name, { label: scheme.label, pass: [...scheme.pass], fail: [...scheme.fail] });
  registryVersion++;
}

/** @internal A host's bin palette by name, or undefined. */
export const getBinColorScheme = (name: string | undefined): BinColorScheme | undefined => (name ? binRegistry.get(name) : undefined);

/**
 * The bin palettes, as `{ name, label }`: `'default'` (the data colour scheme's own bins), `'accessible'` (the Okabe-Ito
 * scheme's colour-blind safe bins), then each a host registered, in registration order.
 */
export function listBinColorSchemes(): Array<{ name: string; label: string }> {
  return [
    { name: 'default', label: 'Default' },
    { name: 'accessible', label: 'Colour-blind safe' },
    ...[...binRegistry.entries()].map(([name, s]) => ({ name, label: s.label })),
  ];
}

/** @internal The host-registered bin palettes, as `{ name, label }`, for the Colours menu. */
export const listHostBinColorSchemes = (): Array<{ name: string; label: string }> =>
  [...binRegistry.entries()].map(([name, s]) => ({ name, label: s.label }));
