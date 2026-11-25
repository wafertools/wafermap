// Exports that data colour schemes replace, kept for one release. Each is wrapped here and nowhere else: the library's own
// code imports from the defining module, so only a host's call logs the notice (renderer/deprecate.ts).

import { deprecated } from './deprecate.js';
import { registerValueColorScheme as registerValueGradient, listValueColorSchemes as listValueGradients, resolveValueColorFn as resolveGradient } from './colorSchemes.js';
import type { ValueColorScheme } from './colorSchemes.js';
import { dataColorsFor, listDataColorSchemes, registerDataColorScheme } from './dataColors.js';

/** The release that removes these. */
const REMOVAL = '0.42.0';

/** A bin palette: pass and fail colour lists. */
export interface BinColorScheme {
  label: string;
  pass: readonly string[];
  fail: readonly string[];
}

/**
 * @deprecated Removed in 0.42.0. Register a data colour scheme with `registerDataColorScheme` instead. This still works: it adds a scheme
 * named `name` that is Classic with your bin palette, so it appears in the Data colours menu.
 */
export const registerBinColorScheme = deprecated(
  (name: string, scheme: BinColorScheme): void => {
    if (!scheme.pass.length || !scheme.fail.length) throw new Error(`registerBinColorScheme('${name}'): 'pass' and 'fail' must each list at least one colour`);
    registerDataColorScheme(name, { ...dataColorsFor('classic'), label: scheme.label, bins: { pass: scheme.pass, fail: scheme.fail } });
  },
  'registerBinColorScheme', 'Use registerDataColorScheme: a data colour scheme carries the bin palette with every other colour.', REMOVAL);

/** @deprecated Removed in 0.42.0. Use `listDataColorSchemes`. */
export const listBinColorSchemes = deprecated(
  (): Array<{ name: string; label: string }> => listDataColorSchemes(),
  'listBinColorSchemes', 'Use listDataColorSchemes.', REMOVAL);

/**
 * @deprecated Removed in 0.42.0. A reader's colours come from a data colour scheme (`registerDataColorScheme`). A gradient registered here is
 * offered only to a plot that names it in My charts.
 */
export const registerValueColorScheme = deprecated(
  (name: string, scheme: ValueColorScheme): void => registerValueGradient(name, scheme),
  'registerValueColorScheme', 'Use registerDataColorScheme: the reader chooses one scheme for every colour. A gradient registered here is offered only to a plot that names it.', REMOVAL);

/** @deprecated Removed in 0.42.0. Use `listDataColorSchemes`; this lists only the gradients a plot can name. */
export const listValueColorSchemes = deprecated(
  (): Array<{ name: string; label: string }> => listValueGradients(),
  'listValueColorSchemes', 'Use listDataColorSchemes; this lists only the gradients a plot can name.', REMOVAL);

/** @deprecated Removed in 0.42.0. The map draws from a data colour scheme; this resolves a plot gradient by name only. */
export const resolveValueColorFn = deprecated(
  (name?: string, reversed?: boolean, dark?: boolean): ((t: number) => string) => resolveGradient(name, reversed, dark),
  'resolveValueColorFn', 'The map draws from a data colour scheme (dataColors); this resolves a plot gradient by name only.', REMOVAL);
