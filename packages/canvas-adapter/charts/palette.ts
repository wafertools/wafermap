// Chart colour vocabulary for the Insights panels, all from the reader's data colour scheme (renderer/dataColors.ts):
//
// - **Quantity** (bar lengths, box fills, histogram mass): the scheme's one neutral fill. The geometry already carries
//   the value; colour variation would only add false meaning.
// - **Identity** (which bin, which group): bins keep the map's colours (`View.binColors`) so the same bin is the same
//   colour in both views; groups take the scheme's categories.
// - **Semantics** (capable/marginal/poor, correlated/anti-correlated): the rating scale's bad side and the signed scale's
//   ends, always reinforced by position or a label so colour is never the sole carrier.
//
// Every function takes the scheme's name (`ReaderColors.dataColors`); none reads a colour of its own.

import { dataColorsFor, ratingColor, cssRgb, signedColor } from '../../renderer/dataColors.js';

/** The neutral single fill for "how much" encodings (bars, boxes, histogram). */
export const quantityColor = (dataColors?: string): string => dataColorsFor(dataColors).quantity;

/** How much of the quantity colour a bar or mark takes against the card colour, in percent: pale, but strong enough to read as a mark. */
export const QUANTITY_MIX = 78;

export { categorical } from '../../renderer/categoryColors.js';

/**
 * Capability colour from Ppk against the conventional 1.33 threshold: capable (≥ 1.33) is the quantity colour, as any
 * normal bar is; marginal (≥ 1.0) and poor (< 1.0) are two steps of the rating scale's bad side, so what needs attention
 * carries the colour and no class rests on telling green from orange. The per-column Ppk in the tooltip and the
 * worst-first sort carry the same information positionally.
 */
export function capabilityColor(ppk: number | null, dataColors?: string, dark = false): string {
  if (ppk === null) return '#999999';
  const scheme = dataColorsFor(dataColors);
  return ppk >= 1.33 ? scheme.quantity : cssRgb(ratingColor(ppk >= 1.0 ? 0.2 : 0, scheme, dark));
}

/**
 * The two ends of every signed scale (a correlation, a z-score, a difference): the scheme's below and above, so one colour
 * never means "high" on one chart and "low" on the next.
 */
export function signedEnds(dataColors?: string, dark = false): { low: string; high: string } {
  const scheme = dataColorsFor(dataColors);
  return { low: cssRgb(signedColor(0, scheme, dark)), high: cssRgb(signedColor(1, scheme, dark)) };
}
