// Each wafer's identity colour: the same colour for a wafer in every chart, on its gallery card and in the Summary
// panel's strip, so a reader can follow one wafer from chart to chart.
//
// Light colours, so a mark filled with one keeps a dark outline and its label readable in either theme. The first eight
// are Paul Tol's "light" set, which stays apart for the common colour-blind readers; no tested colour-blind-safe set goes
// further. The rest were picked one at a time as the colour farthest (CIELAB) from every colour before it, as seen with
// normal vision, deuteranopia and protanopia (Machado 2009), and from white and the no-data grey, with the three wafers
// before it (and, as the list wraps, the first three after the last) weighted double, so wafers side by side never share
// a hue (two magentas once sat at W16 and W17). Chroma is
// capped so every colour stays light. Written out rather than computed so it cannot drift: notes/tools/wafer-colours/pick.py. Past thirty the
// list wraps. Colour is never a wafer's only label: the axis, legend and tooltip name it.

export const WAFER_COLORS: readonly string[] = [
  '#77AADD', '#BBCC33', '#44BB99', '#EEDD88', '#99DDFF', '#EE8866', '#FFAABB', '#AAAA00', '#8894F4', '#F4C494',
  '#C494B8', '#DC8840', '#DC8888', '#F4D064', '#F4ACDC', '#7CACF4', '#7CB870', '#DCB858', '#4CD0B8', '#DC7CD0',
  '#ACDCAC', '#D0C470', '#64E8D0', '#58D0DC', '#DCB894', '#F488A0', '#DCA058', '#E8D070', '#E8A07C', '#64B8C4',
];

/** The colour of the wafer at `index` in the set loaded (its lot position, `waferIndex`). */
export function waferColor(index: number): string {
  const n = WAFER_COLORS.length;
  return WAFER_COLORS[((Math.floor(index) % n) + n) % n];
}
