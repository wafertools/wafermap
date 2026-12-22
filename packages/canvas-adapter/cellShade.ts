// Shading for table cells: a colour behind a number, so a table can be read across before it is read digit by digit.
//
// Four rules, the same everywhere a table uses them:
//   - a value compared with its peers (a group's mean among the groups, a wafer's mean among the wafers) is blue below the
//     average and warm above it, the signed scale's two hues (palette.ts), fading to nothing at the average;
//   - a yield is tinted only when it falls short of its reference, by the one rule the summary report and the docked panel
//     use (stats/presentation.ts `shortfallStep`): a lot with nothing wrong has no tint at all;
//   - a Ppk is tinted only when marginal or poor, at the shortfall tint's middle and strongest steps (capable has none);
//   - a value outside its test's limits is tinted at the shortfall tint's middle step: the bad side of the good-to-bad scale,
//     never a colour a pass could be mistaken for.
// The shade is translucent, so it sits on a light or a dark table alike and the cell's own text colour stays legible, and
// it is only ever a second cue: the number is always printed.

import { cssRgb, dataColorsFor, shortfallTint, signedColor } from '../renderer/dataColors.js';
import { NEGLIGIBLE_SPREAD, maxOf, minOf } from '../core/utils.js';
import { shortfallStep } from '../stats/presentation.js';

// The colours come from the reader's data colour scheme through custom properties its renderer sets on its root
// (`setDataColorVars`, toolbar.ts), so a table needs no plumbing and a scheme change restyles every cell at once. The
// fallback inside each `var()` is Classic's value, for a table drawn where no renderer set them.
const CLASSIC = dataColorsFor('classic');
const SIGNED_FALLBACK = { low: cssRgb(signedColor(0, CLASSIC, false)), high: cssRgb(signedColor(1, CLASSIC, false)) };
/** A colour of the scheme's signed scale at a share of full strength, translucent over whatever the cell sits on. */
const signedTint = (side: 'low' | 'high', share: number): string =>
  `color-mix(in srgb, var(--wmap-data-signed-${side}, ${SIGNED_FALLBACK[side]}) ${(share * 100).toFixed(0)}%, transparent)`;
/** The scheme's shortfall tint for a step, as the custom property its renderer sets. */
const shortfallVar = (step: 1 | 2 | 3): string => `var(--wmap-data-shortfall-${step}, ${shortfallTint(step, CLASSIC)})`;

/** The strongest a shade gets: a cell is tinted, never filled. */
const STRONGEST = 0.42;
/** Below this share of the largest deviation a cell is left unshaded: nothing to say. */
const QUIET = 0.05;

/**
 * A value among its peers, as a shade: `fraction` is its deviation from their average over the largest deviation among
 * them, from −1 to 1. Blue below, warm above, stronger the further it is, nothing at the average.
 */
export function signedShade(fraction: number): string | undefined {
  if (!Number.isFinite(fraction)) return undefined;
  const f = Math.max(-1, Math.min(1, fraction));
  if (Math.abs(f) < QUIET) return undefined;
  return signedTint(f < 0 ? 'low' : 'high', STRONGEST * Math.abs(f));
}

/**
 * The shade of each value among the others of its set, by `signedShade`: the deviation from the set's mean over the
 * set's largest deviation. A set of one, or of equal values, has no shade, and neither has a set whose values print the
 * same (`show`) or differ by under 1% of their mean: a colour must not tell apart numbers the table shows as one.
 */
export function shadesAmong(values: readonly number[], show?: (v: number) => string): Array<string | undefined> {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2) return values.map(() => undefined);
  if (show && new Set(finite.map(show)).size < 2) return values.map(() => undefined);
  const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
  const far = maxOf(finite.map(v => Math.abs(v - mean)));
  if (!(far > 0)) return values.map(() => undefined);
  // A spread of under 1% of the mean is too small to colour, however far apart its ends are within it.
  if (mean !== 0 && (maxOf(finite) - minOf(finite)) / Math.abs(mean) < NEGLIGIBLE_SPREAD) return values.map(() => undefined);
  return values.map(v => signedShade((v - mean) / far));
}

/**
 * A yield's shortfall below its reference, in points (yield minus reference, so negative is short), tinted by the summary
 * report's rule (`shortfallStep`); nothing at or above the reference.
 */
export function shortfallShade(points: number | null | undefined, of?: { reference: number; dies: number }): string | undefined {
  if (points === null || points === undefined || !Number.isFinite(points)) return undefined;
  const step = shortfallStep(points, of);
  return step ? shortfallVar(step) : undefined;
}

/** A Ppk tinted when marginal (under 1.33) or poor (under 1.0), by the shortfall tint's middle and strongest steps; capable has none. */
export function capabilityShade(ppk: number | null | undefined): string | undefined {
  if (ppk === null || ppk === undefined || !Number.isFinite(ppk)) return undefined;
  return ppk >= 1.33 ? undefined : shortfallVar(ppk >= 1.0 ? 2 : 3);
}

/** A value outside its limits, at the shortfall tint's middle step: the bad side of the good-to-bad scale, in any scheme. */
export function outOfLimitsShade(): string {
  return shortfallVar(2);
}
