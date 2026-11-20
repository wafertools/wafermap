// Chart-only colour vocabulary for the Insights panels.
//
// Deliberately decoupled from the wafer map's registered colour schemes
// (renderer/colorSchemes.ts): those ramps encode *die values on the map*,
// and reusing them for chart quantities misfires badly — the default
// thermal ramp rendered a 95% yield ring saturated red (alarm colour for
// an objectively good number), and a data-range-normalized ramp let a
// *better* wafer draw redder than a worse one. Charts instead follow three
// fixed rules:
//
// - **Quantity** (bar lengths, box fills, histogram mass): one neutral
//   colour. The geometry already carries the value; colour variation would
//   only add false meaning. Inherently colour-vision-safe.
// - **Identity** (which bin, which group): bins keep the *map's* scheme
//   (`forBin`) so the same bin is the same colour in both views — including
//   the accessible scheme when the user selects it. Facet groups, which
//   have no map identity, use the Okabe-Ito colour-blind-safe categorical
//   palette below.
// - **Semantics** (capable/marginal/poor, correlated/anti-correlated):
//   fixed Okabe-Ito hues, always reinforced by position or a label so
//   colour is never the sole carrier.
//
// This is why Insights has no colour-scheme picker of its own: identity
// colours follow the map's picker automatically, and everything else is
// CVD-safe by construction.

/** Neutral single fill for "how much" encodings (bars, boxes, histogram). */
export const QUANTITY = '#4e79a7';

/** How much of `QUANTITY` a bar or mark takes against the card colour, in percent: pale, but strong enough to read as a mark. */
export const QUANTITY_MIX = 78;

export { categorical, CATEGORICAL_COUNT } from '../../renderer/categoryColors.js';

/**
 * Semantic capability colour from Ppk against the conventional 1.33
 * threshold: capable (≥1.33), marginal (≥1.0), poor (<1.0). Okabe-Ito
 * hues (bluish green / orange / vermillion) rather than pure green/red so
 * the distinction survives the common colour-vision deficiencies; the
 * per-column Ppk value in the tooltip and the worst-first sort carry the
 * same information positionally.
 */
export function capabilityColor(ppk: number | null): string {
  if (ppk === null) return '#999999';
  return ppk >= 1.33 ? '#009E73' : ppk >= 1.0 ? '#E69F00' : '#D55E00';
}

/**
 * The two ends of every signed scale (a correlation, a z-score, a difference): warm is positive or above average, blue is
 * negative or below, so one colour never means "high" on one chart and "low" on the next. Okabe-Ito blue and vermillion,
 * which stay far apart under every common colour-vision deficiency.
 */
export const SIGNED_LOW = '#0072B2';
export const SIGNED_HIGH = '#D55E00';

/** Correlation sign hues (vermillion = positive, blue = negative); |r| sets intensity via background blend. */
export const CORRELATION_POSITIVE = SIGNED_HIGH;
export const CORRELATION_NEGATIVE = SIGNED_LOW;
