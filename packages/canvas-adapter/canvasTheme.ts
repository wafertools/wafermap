// Canvas theming — resolves the chrome colours drawn onto the <canvas> (axis
// text, tick lines, colorbar/legend labels, active highlight, background) from
// the same `--wmap-*` CSS custom properties that theme the DOM chrome (see CLR
// in toolbar.ts). A canvas can't inherit CSS, so we read the computed variables
// ONCE per draw into a plain object and thread it through — never per die or per
// tick. That one `getComputedStyle` call is ~microseconds (benchmarked), so the
// draw cost is unchanged; per-primitive resolution would be catastrophic and is
// deliberately avoided.
//
// NOT included here: contrast/overlay effects (the dual dark+light strokes on
// ring/quadrant boundaries and colorbar limit lines, and per-die label contrast)
// are relative to the die colour *underneath*, not the theme, so they stay as
// literal rgba() in toCanvas. Data-viz colours are the orthogonal
// `binColorScheme`/`valueColorScheme`, untouched.

import type { WmapTokenName } from './toolbar.js';
import { mixCssColors } from '../renderer/colorMap.js';

/** Chrome colours drawn onto the canvas, resolved from `--wmap-*` per draw. */
export interface CanvasTheme {
  /** Canvas background fill. */
  background: string;
  /** Raised surface fill (e.g. gallery-export header strip). */
  surface: string;
  /** Primary on-canvas text (axis labels, legend labels, die-count). */
  text: string;
  /** Muted on-canvas text (overflow "+N", secondary counts). */
  textMuted: string;
  /** Axis tick lines / faint separators. */
  axisLine: string;
  /** Active-selection highlight (legend row, active bin). */
  accent: string;
  /** Row background under the pointer. Distinct from `accent`, which marks the
   *  SELECTED row — hover and selected must stay tellable apart (UI_STANDARDS).
   */
  hoverRow: string;
  /** Ground of the wafer disc, under the dies and in the kerf between them. It sets the
   *  wafer apart from the canvas, so a die whose colour is close to the canvas (a dark
   *  bin colour on a dark theme, a pale one on a light theme) still reads as part of the
   *  wafer instead of a gap in it. */
  waferFill: string;
}

/** How far the wafer disc is moved from the canvas background toward the text colour
 *  when `--wmap-wafer-bg` is not set: lighter on a dark canvas, darker on a light one. */
const WAFER_FILL_STEP = 0.16;

/** Light defaults — the values these colours had before theming. Used as the
 *  `var(--wmap-*, <default>)` fallback so unstyled hosts render identically. */
const LIGHT: CanvasTheme = {
  background: '#f5f5f5',
  surface:    '#fff',
  text:       '#333',
  // textMuted and accent read the same tokens as toolbar.ts's CLR.label and
  // CLR.iconActive, so they share those defaults: one token, one fallback.
  textMuted:  '#5d6e7e',
  axisLine:   '#bbb',
  accent:     '#1a65ca',
  hoverRow:   '#edf0f8',
  waferFill:  mixCssColors('#f5f5f5', '#333', WAFER_FILL_STEP) ?? '#f5f5f5',
};

/**
 * Resolve the canvas chrome palette from `--wmap-*` custom properties on `el`
 * (the render container, where a host sets its theme). Call ONCE per draw.
 * Each token falls back to its light default, so a host that sets no variables
 * gets the previous appearance exactly.
 *
 * `background` maps to `--wmap-canvas-bg` (a canvas can be a different shade
 * from the DOM surface — often a touch darker/lighter than the panel), falling
 * back to `--wmap-surface` and then the light default, so hosts that only set
 * the general surface token still get a sensible canvas.
 */
export function resolveCanvasTheme(el: HTMLElement | null): CanvasTheme {
  if (!el || typeof getComputedStyle !== 'function') return { ...LIGHT };
  const cs = getComputedStyle(el);
  // `name` is constrained to `WmapTokenName` — the same list `CLR` and
  // `copyWmapThemeTokens` read from in toolbar.ts — so a renamed or typo'd
  // token fails to compile here instead of silently reading a stale variable.
  const read = (name: WmapTokenName, fallback: string): string => {
    const v = cs.getPropertyValue(`--wmap-${name}`).trim();
    return v || fallback;
  };
  const background = read('canvas-bg', read('surface', LIGHT.background));
  const text = read('text', LIGHT.text);
  return {
    background,
    surface:    read('surface',    LIGHT.surface),
    text,
    // Derived from the canvas and text colours, so it follows any theme without a value per
    // theme; a host can set it outright. Unreadable colours leave the disc as the canvas.
    waferFill:  read('wafer-bg', mixCssColors(background, text, WAFER_FILL_STEP) ?? background),
    textMuted:  read('text-muted', LIGHT.textMuted),
    axisLine:   read('border',     LIGHT.axisLine),
    accent:     read('icon-active', LIGHT.accent),
    hoverRow:   read('bg-hover',    LIGHT.hoverRow),
  };
}

/**
 * One theme for every map drawn under `root` within one task: the first draw resolves it, the rest reuse it, and the
 * next task resolves afresh (a host changes its `--wmap-*` variables in a task of its own, a theme or colour-scheme
 * change, so a redraw after it reads the new values). For a gallery, whose cards all inherit the grid's variables and
 * redraw together: one style read per redraw instead of one per card.
 */
export function sharedCanvasTheme(root: HTMLElement): () => CanvasTheme {
  let theme: CanvasTheme | undefined;
  return () => {
    if (!theme) {
      theme = resolveCanvasTheme(root);
      (root.ownerDocument.defaultView ?? globalThis).setTimeout(() => { theme = undefined; }, 0);
    }
    return theme;
  };
}

/** Whether a canvas background colour is dark, so a gradient with a dark form (`counts`) takes it. */
export function isDarkCanvas(background: string | undefined): boolean {
  if (!background) return false;
  const m = /^rgba?\(\s*(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/i.exec(background)
    ?? /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(background.trim());
  if (!m) return false;
  const [r, g, b] = m[0].startsWith('#') ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [Number(m[1]), Number(m[2]), Number(m[3])];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}
