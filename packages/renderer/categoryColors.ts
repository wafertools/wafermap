// The one palette for "which one is this?": a split, a lot, a wafer, any category a chart or the map is coloured by.
//
// It is the categories of the reader's data colour scheme (dataColors.ts). A value takes the colour at its place in the
// whole lot's values (never in the values one chart happens to show), so a split keeps its colour in every chart and on
// the map. It lives in the renderer so the map and the charts share it.

import { dataColorsFor } from './dataColors.js';

/** The `i`-th category colour of a data colour scheme (Classic when unnamed); the list wraps past its end. */
export function categorical(i: number, dataColors?: string): string {
  const list = dataColorsFor(dataColors).categories;
  return list[((i % list.length) + list.length) % list.length];
}
