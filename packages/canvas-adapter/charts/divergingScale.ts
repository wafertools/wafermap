// The colours a plot can give a continuous value, all from the reader's data colour scheme (renderer/dataColors.ts):
// the scheme's measured ramp for a value with no good or bad end, its rating scale for a yield or pass rate (a key
// stretched where most values sit: `ratingT`), its signed scale for a value either side of zero, and its counts scale
// for a count. Lightness carries the order in each, so it survives every common kind of colour blindness.
//
// `plotGradient` is the one place a plot's gradient is resolved, so the cells, the points, the colour key and the saved
// image cannot disagree about what a colour means.

import { resolveValueColorFn } from '../../renderer/colorSchemes.js';
import { countColor, cssRgb, dataColorsFor, measuredColor, ratingColor, ratingT, RATING_BREAKS, shortfallRgb, signedColor, type Rgb } from '../../renderer/dataColors.js';
import { parseCssColor, relativeLuminance as luminanceOf } from '../../renderer/colorMap.js';

/** The card and text colours a theme draws with: whether it is dark picks the form of the scales. */
export interface QuietColors { card: string; text: string }
const DEFAULT_QUIET: QuietColors = { card: '#f5f5f5', text: '#111111' };

/** Whether a theme's card colour is dark, so the dark forms of the scales are used. */
const isDarkQuiet = (q: QuietColors): boolean => { const c = parseCssColor(q.card); return !!c && luminanceOf(c) < 0.2; };

/** The colour at `t` in [0, 1] on the signed scale (the lowest value at 0, the centre at 0.5), in the form for a theme. */
export const divergingRgb = (t: number, dataColors?: string, quiet: QuietColors = DEFAULT_QUIET): Rgb => signedColor(t, dataColorsFor(dataColors), isDarkQuiet(quiet));
export const divergingColor = (t: number, dataColors?: string, quiet?: QuietColors): string => cssRgb(divergingRgb(t, dataColors, quiet));
/** The colour at `t` on the rating scale, `t` = 0 the floor (worst) and 1 the best, in the form for a theme's card. */
export const ratingRgb = (t: number, quiet: QuietColors = DEFAULT_QUIET, dataColors?: string): Rgb => ratingColor(Number.isFinite(t) ? t : 1, dataColorsFor(dataColors), isDarkQuiet(quiet));
/**
 * A bar's colour for a yield `step` short of the yield of all the bars together (1: a point or more, 2: two, 3: four),
 * from the rating scale's bad side: opaque, so a bar stays a solid mark.
 */
export const shortfallBarColor = (step: 1 | 2 | 3, quiet: QuietColors = DEFAULT_QUIET, dataColors?: string): string =>
  cssRgb(shortfallRgb(step, dataColorsFor(dataColors), isDarkQuiet(quiet)));
/** The colour of a yield or pass rate, in percent, on the fixed key: 0% the worst, 100% the best, breakpoints between. */
export const yieldColor = (percent: number, quiet?: QuietColors, dataColors?: string): string => cssRgb(ratingRgb(ratingT(percent), quiet, dataColors));

/**
 * Where a value sits on a plot's colour key, in [0, 1]: a rating (a yield, a pass rate) linearly from 0% to 100%
 * (`ratingT`); any other value linearly over its range.
 */
export const scaleT = (scale: { lo: number; hi: number; rating?: true }, v: number): number =>
  scale.rating ? ratingT(v) : (v - scale.lo) / (scale.hi - scale.lo || 1);

/** The captions under a rating key: each named point between its ends (25, 50, 75%), at its place along the key. */
export const ratingKeyTicks = (): Array<{ at: number; text: string }> =>
  RATING_BREAKS.slice(1, -1).map((b, i) => ({ at: (i + 1) / (RATING_BREAKS.length - 1), text: `${b}` }));

/** The reader's colour preferences a chart follows: the data colour scheme and Reverse for a measured value. */
export interface ReaderColors {
  dataColors?: string;
  reverseValueScheme?: boolean;
  /** A measured value in greys (`greyscaleValues`). */
  greyscaleValues?: boolean;
  /** The host's hook for changing one bin's colour: a bin's chip in a chart key then offers **Change colour…** on right-click. */
  onEditBinColor?: (bin: number, kind: 'hard' | 'soft') => void;
}

/**
 * The colour of a value at `t` in [0, 1] of a plot's key. A value rescaled around zero (`diverging`) takes the signed
 * scale, a rating (a yield, a pass rate) the rating scale and a count the counts scale, all of the reader's data colour
 * scheme, and any other value its measured ramp with the reader's Reverse. `scheme` is a plot's own choice of gradient
 * (`listValueColorSchemes`) and wins over all of these. `reversed` is the plot's own flip.
 */
export function plotGradient(scheme: string | undefined, reversed: boolean | undefined, diverging: boolean | undefined, rating?: boolean, quiet?: QuietColors, counts?: boolean, reader: ReaderColors = {}): (t: number) => string {
  const dark = quiet ? isDarkQuiet(quiet) : false;
  const colors = dataColorsFor(reader.dataColors);
  const own = scheme || undefined;
  let base: (t: number) => string;
  let flip = !!reversed;
  if (own) base = resolveValueColorFn(own, false, dark);
  else if (diverging) base = (t: number) => cssRgb(signedColor(t, colors, dark));
  else if (rating) base = (t: number) => cssRgb(ratingColor(Number.isFinite(t) ? t : 1, colors, dark));
  else if (counts) base = (t: number) => cssRgb(countColor(t, colors, dark));
  else {
    base = (t: number) => cssRgb(measuredColor(t, colors, false, reader.greyscaleValues));
    if (reader.reverseValueScheme) flip = !flip;
  }
  return flip ? (t: number) => base(1 - t) : base;
}

/** Whether dark text reads better than white on `rgb` (WCAG relative luminance: the crossover of the two contrasts). */
export const darkTextOn = (rgb: Rgb): boolean => luminanceOf(rgb) > 0.179;

/** Whether dark text reads better on a CSS colour (`rgb(...)` or `#rgb`/`#rrggbb`); white when the colour cannot be read. */
export function darkTextOnColor(color: string): boolean {
  const rgb = parseCssColor(color);
  return rgb ? darkTextOn(rgb) : false;
}
