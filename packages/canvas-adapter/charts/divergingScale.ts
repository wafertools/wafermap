// The colours a plot can give a continuous value: the map's gradients, and two that suit plots.
//
// The map's value gradients run from dark to light and say "low to high". A value that runs either side of zero (a
// z-score) needs a middle that is a colour of its own: blue below, a light neutral at zero and warm above, the same two
// hues as every signed scale (palette.ts), so an average cell fades into the page rather than competing with the
// extremes. A rating (a pass rate, a yield) runs from vermillion for bad to pale green for good, so it survives the common
// kinds of colour blindness. Any of the map's own gradients (Viridis, Cividis, Plasma, Traffic…) can be chosen as well.
//
// `plotGradient` is the one place a plot's gradient is resolved, so the cells, the points, the colour key and the saved
// image cannot disagree about what a colour means.

import { registerValueColorScheme, resolveValueColorFn } from '../../renderer/colorSchemes.js';
import { SIGNED_HIGH, SIGNED_LOW } from './palette.js';

type Rgb = [number, number, number];

const fromHex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const NEUTRAL: Rgb = [247, 247, 247];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const LOW = fromHex(SIGNED_LOW), HIGH = fromHex(SIGNED_HIGH);
/** From the lowest value (t = 0) to the highest (t = 1): the signed scale's blue, a tint, a neutral, a tint, its vermillion. */
const DIVERGING: Rgb[] = [LOW, mix(LOW, NEUTRAL, 0.5), NEUTRAL, mix(HIGH, NEUTRAL, 0.5), HIGH];
/** The same scale on a dark theme, where a near-white middle would glow: the middle is the card colour nudged towards the text. */
const divergingStopsDark = (card: Rgb, text: Rgb): Rgb[] => { const n = mix(card, text, 0.08); return [LOW, mix(LOW, n, 0.5), n, mix(HIGH, n, 0.5), HIGH]; };
const AMBER = fromHex('#E69F00'), GOOD = fromHex('#009E73');

/** The card and text colours a theme draws with: the pale end of the yield scale is made from them. */
export interface QuietColors { card: string; text: string }
const DEFAULT_QUIET: QuietColors = { card: '#f5f5f5', text: '#111111' };

function parseCss(color: string): Rgb | null {
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/i.exec(color);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return null;
  return fromHex('#' + (hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1]));
}

/**
 * A yield or pass rate: vermillion at the lowest value, amber, pale amber, then a pale green of its own at the highest.
 * The pale stops are the theme's card colour nudged towards its text, so the normal state is quiet and what needs attention
 * carries the strong colour. Pale is not empty: the best yield keeps its green, so it never takes the card colour.
 */
function ratingStops(quiet: QuietColors): Rgb[] {
  const card = parseCss(quiet.card) ?? parseCss(DEFAULT_QUIET.card)!, text = parseCss(quiet.text) ?? parseCss(DEFAULT_QUIET.text)!;
  const n = mix(card, text, 0.08);
  const dark = relativeLuminance(card) < 0.2;
  return [fromHex(SIGNED_HIGH), AMBER, mix(AMBER, n, 0.6), mix(GOOD, n, dark ? 0.45 : 0.62)];
}

function along(stops: readonly Rgb[], t: number): Rgb {
  const u = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0.5)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  const f = u - i;
  const a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** The signed scale's colour at `t` for a theme: the dark form on a dark card, else the one fixed scale. */
function divergingFor(t: number, quiet?: QuietColors): Rgb {
  const card = quiet && parseCss(quiet.card), text = quiet && parseCss(quiet.text);
  return card && text && relativeLuminance(card) < 0.2 ? along(divergingStopsDark(card, text), t) : along(DIVERGING, t);
}

const css = ([r, g, b]: Rgb): string => `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;

/** The colour at `t` in [0, 1] on the signed scale (blue below, warm above), where 0.5 is zero. */
export const divergingRgb = (t: number): Rgb => along(DIVERGING, t);
export const divergingColor = (t: number): string => css(divergingRgb(t));
/** The colour at `t` on the rating scale (vermillion for bad to pale green for good) in a theme's card and text colours. */
export const ratingRgb = (t: number, quiet: QuietColors = DEFAULT_QUIET): Rgb => along(ratingStops(quiet), t);
/** The colour of a yield or pass rate, in percent, on the fixed scale from `floor` (full vermillion) to 100%. */
export const yieldColor = (percent: number, quiet?: QuietColors, floor = 50): string => css(ratingRgb((percent - floor) / (100 - floor), quiet));

/** The gradients only a plot offers, beside the map's own (`listValueColorSchemes`). */
export const PLOT_GRADIENTS: ReadonlyArray<{ name: string; label: string }> = [
  { name: 'diverging', label: 'Blue to orange, around zero' },
  { name: 'rating', label: 'Rating: vermillion to pale green (colour-blind safe)' },
];

// Registered too, so a map of a signed quantity (the difference map) can use it and any map's colour menu lists it.
// The map has no card colour to hand, so its dark form uses the dark theme's usual card and text.
const DARK_CARD = { card: '#2a2a2d', text: '#eeeeee' };
registerValueColorScheme('diverging', { label: PLOT_GRADIENTS[0].label, forValue: divergingColor, forDarkValue: (t) => css(divergingFor(t, DARK_CARD)) });

/**
 * The colour of a value at `t` in [0, 1] of a plot's key. `scheme` is a name from `PLOT_GRADIENTS` or a map gradient;
 * unset, a value rescaled around zero (`diverging`) takes the signed scale, a rating (a yield, a pass rate) the rating
 * scale, and any other the map's default. `reversed` flips the key.
 */
export function plotGradient(scheme: string | undefined, reversed: boolean | undefined, diverging: boolean | undefined, rating?: boolean, quiet?: QuietColors, counts?: boolean): (t: number) => string {
  const name = scheme ?? (diverging ? 'diverging' : rating ? 'rating' : counts ? 'counts' : undefined);
  const base = name === 'diverging' ? (t: number) => css(divergingFor(t, quiet))
    : name === 'rating' ? (t: number) => css(ratingRgb(t, quiet))
    : resolveValueColorFn(name, false, quiet ? isDarkQuiet(quiet) : false);
  return reversed ? (t: number) => base(1 - t) : base;
}

/** Whether a theme's card colour is dark, so the counts gradient takes its dark form. */
const isDarkQuiet = (q: QuietColors): boolean => { const c = parseCss(q.card); return !!c && relativeLuminance(c) < 0.2; };

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number): number => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Whether dark text reads better than white on `rgb` (WCAG relative luminance: the crossover of the two contrasts). */
export const darkTextOn = (rgb: Rgb): boolean => relativeLuminance(rgb) > 0.179;

/** Whether dark text reads better on a CSS colour (`rgb(...)` or `#rgb`/`#rrggbb`); white when the colour cannot be read. */
export function darkTextOnColor(color: string): boolean {
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/i.exec(color);
  if (rgb) return darkTextOn([Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]);
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return false;
  const h = hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1];
  return darkTextOn([parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]);
}
