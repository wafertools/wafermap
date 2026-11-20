// The one palette for "which one is this?": a split, a lot, a wafer, any category a chart or the map is coloured by.
//
// A value takes the colour at its place in the whole lot's values (never in the values one chart happens to show), so a
// split keeps its colour in every chart and on the map. It lives in the renderer so the map and the charts share it.

/**
 * Okabe-Ito colour-blind-safe categorical palette — group/series identity
 * only (facet groups, overlaid histogram series), never quantities.
 * Yellow is omitted: it is illegible as a thin line/small swatch on white.
 */
const OKABE_ITO = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#8C6D31', '#999999'];

/**
 * Eight more, for a chart with more than eight groups (a lot of 13 wafers coloured by wafer, say). Muted tones chosen to sit
 * beside the Okabe-Ito set rather than shout over it: each is more than 60 apart in RGB from every colour before it, and
 * none repeats a first-round hue at full strength. Written out rather than computed so it cannot drift, and so the first
 * eight stay exactly the Okabe-Ito set. Past sixteen the palette wraps. Colour is still never the only carrier: a legend
 * names every group, and a mark's tooltip says which group it is in.
 */
const SECOND_ROUND = ['#332288', '#882255', '#117733', '#AA4499', '#DDCC77', '#44AA99', '#6C5B9E', '#B8B84A'];

const CATEGORICAL = [...OKABE_ITO, ...SECOND_ROUND];

export function categorical(i: number): string {
  return CATEGORICAL[((i % CATEGORICAL.length) + CATEGORICAL.length) % CATEGORICAL.length];
}

/** How many series colours are distinct from one another before the palette repeats. */
export const CATEGORICAL_COUNT = CATEGORICAL.length;
