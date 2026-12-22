import type { View, ViewRect } from '../renderer/buildView.js';
import { fontPx } from './toolbar.js';
import { findTestDef, buildMapTitle } from '../renderer/buildView.js';
import { niceStep, compactTickIndices } from '../renderer/axisTicks.js';
import { sortBinsForDisplay } from '../stats/binPareto.js';
import type { Die } from '../core/dies.js';
import { type Affine, affineInvert, affineVector } from '../core/transforms.js';
import { asList, compareNatural, maxOf, minOf } from '../core/utils.js';
import { valueColorFn } from '../renderer/dataColors.js';
import { NO_DATA_FILL } from '../renderer/colorMap.js';
import { contrastTextColor } from '../renderer/colorMap.js';
import { fmt, fmtColorbarAxis } from '../renderer/fmt.js';
import { resolveCanvasTheme, fadedDieAlpha, type CanvasTheme } from './canvasTheme.js';
import { hitGridDims } from './hitGrid.js';

/**
 * Append an isosceles triangle to the current path, centred on (cx, cy).
 * `dir` = +1 points the apex up (canvas y-up transform), -1 points it down.
 * `tri` is the half-size (apex distance from centre). Used for out-of-spec die
 * glyphs and their colorbar key, so the shape is defined in exactly one place.
 */
/**
 * Smallest die, in CSS pixels, that carries an out-of-spec ▽/△ mark. The mark has a
 * floor size (2.5 px half-width plus its halo) so it stays visible zoomed out; below
 * this the marks are larger than the dies, cover their neighbours and cannot be told
 * apart, and on a 100k-die wafer drawing them costs over a second per paint. The map
 * leaves them off and the colorbar says "zoom in".
 */
const MIN_MARKED_DIE_PX = 5;

/**
 * Smallest die pitch, in device pixels, that keeps a one-pixel kerf when dies are
 * snapped to the pixel grid (see `snapDies`). Below it a pixel of kerf would be a
 * quarter or more of the die, and the dies are drawn edge to edge instead.
 */
const SNAP_GAP_MIN_PITCH = 4;

function triPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, tri: number, dir: number): void {
  ctx.moveTo(cx, cy + dir * tri);
  ctx.lineTo(cx - tri * 0.9, cy - dir * tri * 0.6);
  ctx.lineTo(cx + tri * 0.9, cy - dir * tri * 0.6);
  ctx.closePath();
}

export interface ToCanvasOptions {
  /** Padding in CSS pixels inside the canvas edge. Default 16. */
  padding?: number;
  /** Draw a continuous colorbar (value modes) or bin legend (bin modes). Default true. */
  showColorbar?: boolean;
  /**
   * Draw a diagonal hatch on dies whose bin is not a pass bin (see
   * `ViewRect.binFail`). Default false — opt in from the Colour scheme menu.
   *
   * Gives pass/fail a second channel that is not hue, so the map keeps working
   * for a viewer with a colour-vision deficiency and when printed in
   * greyscale. Composes with any colour scheme; it changes no colours itself.
   */
  markFailingDies?: boolean;
  /** Width in CSS pixels of the colorbar strip. Default 16. */
  colorbarWidth?: number;
  /** Canvas background colour. Default '#f5f5f5'. */
  background?: string;
  /** Legend position for bin modes. Default 'default'. */
  legendPosition?: 'default' | 'compact' | 'bottom' | 'top' | 'left' | 'floating';
  /** Floating legend offset in CSS pixels. Used when `legendPosition === 'floating'`. */
  legendOffset?: { x: number; y: number };
  /**
   * Draw axis tick marks and labels. Default false.
   * When true, labels show die grid indices if `diePitchMm` is provided,
   * otherwise mm values.
   */
  showAxes?: boolean;
  /** Die pitch in mm — used to convert mm axis values to die-index labels. */
  diePitchMm?: { x: number; y: number };
  /**
   * Override the viewport transform. When provided, `originX`, `originY`,
   * and `ppm` replace the auto-fitted values — used by renderWaferMap for
   * zoom/pan. Also accepts a zoom-adjusted `snapDist` for hit testing.
   */
  viewport?: ViewportTransform;
  /**
   * Format to use for unitless values outside the normal display range [0.1, 9999].
   * `'engineering'` (default): multiples-of-3 exponent notation (e.g. `12E-6`).
   * `'si'`: SI prefix with no unit suffix (e.g. `12 µ`).
   * Values with a unit always use SI prefix regardless of this setting.
   */
  fallbackFormat?: 'si' | 'engineering';
  /** Named hard bin definitions — used to label the bin legend. */
  hbinDefs?: import('../renderer/buildWaferMap.js').BinDef[];
  /** Named soft bin definitions — used to label the bin legend. */
  sbinDefs?: import('../renderer/buildWaferMap.js').BinDef[];
  /** Named metadata-field definitions — used to label/color the metadata legend. */
  metadataFields?: import('../renderer/buildWaferMap.js').MetadataFieldDef[];
  /**
   * Draw the map title (test name / mode + stack context) above the colorbar or bin legend.
   * Default true. The title is placed in empty space adjacent to the legend/colorbar and does NOT
   * shrink the map. Set false to suppress (e.g. when a host renders its own heading).
   */
  showTitle?: boolean;
}

/**
 * @internal What only `renderWaferMap` knows while it draws: the legend row it
 * highlights, the one under the pointer, and the right-hand reserve that keeps the
 * wafer the same size across plot modes. A direct `toCanvas` caller has no pointer
 * or mode-switch state to pass, so these are not on `ToCanvasOptions`.
 */
export interface MapCanvasOptions extends ToCanvasOptions {
  /** The chrome palette, already resolved (`sharedCanvasTheme`): a gallery resolves it once for all its cards. */
  theme?: CanvasTheme;
  /** Currently highlighted bins (or metadata values) — drawn with an active indicator in the bin legend. */
  activeBin?: number | string | readonly (number | string)[];
  /** Bin legend row under the pointer — drawn with a background fill, which is
   *  deliberately a different channel from `activeBin`'s accent border and bold
   *  label so "selected" and "pointed at" never look the same. The legend is
   *  canvas-drawn, so this is the only way it can answer the pointer at all;
   *  a DOM `:hover` cannot reach it. */
  hoverBin?: number | string;
  /** Minimum right-side reserve in CSS pixels. Ensures the wafer draw width stays stable across plot mode switches. */
  minRightReserve?: number;
  /** Drawn over the dies and their labels, under the axes and legend, in CSS
   *  pixels with this draw's own geometry — the selection highlight. */
  afterDies?: (ctx: CanvasRenderingContext2D, vp: Pick<ViewportTransform, 'originX' | 'originY' | 'ppm'>,
    colours: { background: string; text: string }) => void;
}

/** Internal viewport state shared between toCanvas and renderWaferMap. */
export interface ViewportTransform {
  originX:  number;
  originY:  number;
  ppm:      number;   // pixels per mm
  snapDist: number;   // mm radius for getDieAtPoint proximity test
}

export interface HitTarget {
  /** Given a CSS-pixel position on the canvas, return the die at that point or null. */
  getDieAtPoint(x: number, y: number): Die | null;
}

/** A hit-testable row in the bin legend — one entry per unique bin (or metadata value). */
export interface BinLegendRow {
  bin: number | string;
  x: number;
  /** Top CSS-pixel of the row (relative to canvas). */
  y: number;
  /** Width in CSS pixels of the row. */
  w: number;
  /** Height in CSS pixels of the row. */
  h: number;
  /** Optional full label text for tooltips. */
  label?: string;
}

export interface ToCanvasResult {
  hitTarget:      HitTarget;
  /** The fitted viewport — useful as initial state for renderWaferMap. */
  viewport:       ViewportTransform;
  /** Non-empty only when a bin legend was drawn (hardbin / softbin modes). */
  binLegendRows:  BinLegendRow[];
  /** Floating legend box bounds, when rendered. */
  legendBox?:     { x: number; y: number; w: number; h: number };
}

const COLORBAR_MODES   = new Set(['value', 'stackedValues', 'stackedBins', 'stackedSoftBins', 'stackedFails']);
const BIN_LEGEND_MODES = new Set(['hardBin', 'softBin', 'metadata']);
// Resolved per draw, not module-level constants: they follow the host's
// `--wmap-font-size` (see FONT/fontPx in toolbar.ts). Canvas text cannot read
// a CSS variable, so each is a function called at paint time.
// Map-canvas type scale. Three tiers, expressed as offsets from
// `--wmap-font-size` so a host can still move the whole scale, but with the
// relative sizes fixed: title (base) > subtitle / scale note (-1) > colorbar
// labels / axis ticks (-2). These were briefly collapsed onto a single
// `fontPx()` — see CHANGELOG — which left the title and its subtitle separated
// only by weight and pushed the colorbar labels 2px past the band sized for
// them. Sizes here are plot-coupled: they annotate dense data rather than
// chrome, which is why they sit below the 11px DOM floor.
const COLORBAR_LABEL_FONT = () => `${fontPx(-2)}px system-ui, sans-serif`;
const COLORBAR_TICK_LEN     = 3;  // px tick mark to the right of the bar
const COLORBAR_LABEL_PAD    = 2;  // px between the tick and its label
const COLORBAR_EDGE_MARGIN  = 6;  // px kept clear between the label and the canvas edge
const COLORBAR_LABEL_GAP_MIN = 20;  // px — the historic fixed gap, now a floor
const MAP_TITLE_FONT      = () => `600 ${fontPx()}px system-ui, sans-serif`;   // primary identifier, above scale
/** Minimum spacing between colorbar tick centres, px. */
const COLORBAR_MIN_TICK_PX = 36;
const MAP_SUBTITLE_FONT   = () => `${fontPx(-1)}px system-ui, sans-serif`;       // secondary context, below scale
const SCALE_NOTE_FONT     = () => `600 ${fontPx(-1)}px system-ui, sans-serif`;   // log/linear scale note, below scale
const COLORBAR_STEPS = 128;
const AXIS_TICK_FONT  = () => `${fontPx(-2)}px system-ui, sans-serif`;
const AXIS_TICK_LEN   = 4;  // px
const BIN_ROW_H       = 17; // px per legend row (sized against COLORBAR_LABEL_FONT)
const BIN_SWATCH_SIZE = 11; // px
export const BIN_LEGEND_W               = 110; // px total right-side reserve for bin legend
export const BIN_LEGEND_W_COMPACT       =  64; // px right-side reserve for compact legend
// px of clear space between a side legend and the wafer area it sits beside.
export const BIN_LEGEND_MAP_GAP         = 12;
// px of clear space between a top/bottom legend and the axis labels or wafer next to it.
const BIN_LEGEND_EDGE_GAP               =  8;
export const BIN_LEGEND_ADAPT_COMPACT   = 280; // px canvas width — below this, auto-switch to compact
export const BIN_LEGEND_ADAPT_FLOATING  = 180; // px canvas width — below this, auto-switch to floating
// px — below either dimension no legend is drawn at all (see legendHasRoom).
// Sized so a floating box still leaves the wafer the majority of the canvas.
export const BIN_LEGEND_MIN_CANVAS_W = 150;
export const BIN_LEGEND_MIN_CANVAS_H = 120;
const BIN_COUNT_W          = 28;  // px reserved on the right of the legend for the die count
const BIN_LABEL_GAP        =  5;  // px gap between swatch and label
const BIN_FLOATING_PADDING =  8;  // px padding around floating legend box
// px heading row reserved inside the floating plate for the map title.
const BIN_FLOATING_TITLE_H = 15;
// px — a legend title drawn above the rows: its text height, and the gap to the
// first row. Row reservation and title placement both read these, so a long
// legend can never again be fitted to a height the title is also using.
const LEGEND_TITLE_H   = 12;
const LEGEND_TITLE_GAP =  6;

export function toCanvas(
  canvas: HTMLCanvasElement,
  view: View,
  options: ToCanvasOptions = {},
): ToCanvasResult {
  return drawMapCanvas(canvas, view, options);
}

/** @internal `toCanvas` plus the interaction state `renderWaferMap` draws with. */
export function drawMapCanvas(
  canvas: HTMLCanvasElement,
  view: View,
  options: MapCanvasOptions = {},
): ToCanvasResult {
  // The canvas chrome palette, resolved ONCE per draw from the container's
  // --wmap-* variables (see canvasTheme.ts), or once per redraw for a gallery's
  // cards (`options.theme`). Never read per-primitive.
  const theme = options.theme ?? resolveCanvasTheme(canvas.parentElement ?? canvas);

  const {
    padding       = 16,
    showColorbar  = true,
    markFailingDies = false,
    colorbarWidth = 16,
    // Default the background to the resolved theme (was hardcoded '#f5f5f5');
    // an explicit `background` option still wins.
    background    = theme.background,
    legendPosition   = 'default',
    legendOffset,
    showAxes      = false,
    diePitchMm,
    viewport: viewportOverride,
    activeBin,
    hoverBin,
    afterDies,
    fallbackFormat,
    minRightReserve,
    hbinDefs,
    sbinDefs,
    metadataFields,
    showTitle     = true,
  } = options;
  const activeBins: readonly (number | string)[] = asList(activeBin);

  const cssW    = Math.floor(canvas.clientWidth  || canvas.width);
  const cssH    = Math.floor(canvas.clientHeight || canvas.height);

  // Below this the legend stops being a legend and becomes an occlusion: at
  // gallery sizes like 86x50 the floating box covered the whole card, so the
  // map was pure chrome with no wafer visible at all. Suppressing it is not a
  // lost control either — the rows would be sub-pixel and unclickable at that
  // size, and the gallery's own lot legend still offers bin highlighting.
  const legendHasRoom = cssW >= BIN_LEGEND_MIN_CANVAS_W && cssH >= BIN_LEGEND_MIN_CANVAS_H;

  // Any solid pass/fail display (spec-limit judgement or recorded test verdict)
  // replaces the colorbar with a categorical legend.
  const drawColorbar   = showColorbar && legendHasRoom && COLORBAR_MODES.has(view.plotMode) && view.passFailDisplay === 'off';
  const drawBinLegend  = showColorbar && legendHasRoom && BIN_LEGEND_MODES.has(view.plotMode);
  const drawSpecLegend = showColorbar && legendHasRoom && view.plotMode === 'value' && (
    (view.passFailDisplay === 'spec' && view.specCounts !== undefined) ||
    (view.passFailDisplay === 'test' && view.passFailCounts !== undefined));
  // The bin and pass/fail legends share the same layout/rendering machinery.
  const drawLegend     = drawBinLegend || drawSpecLegend;

  // Pass bins first, then failing bins by die count — `sortBinsForDisplay`, the
  // one order every bin list uses (Summary panel, report, gallery strip, Insights
  // pareto). Pass status from the resolved colours, never `passBins`, which are
  // hard-bin numbers and would misjudge every soft bin.
  const binLegendEntries: Array<[number, number]> = drawBinLegend && view.plotMode !== 'metadata' && view.binCounts
    ? sortBinsForDisplay(view.binCounts.entries(),
        view.plotMode === 'softBin' ? view.binColors.pass.soft : view.binColors.pass.hard)
    : [];
  // 'metadata' mode's own entries. Order comes from `metadataColorMap`, which
  // buildView already built in natural (alphanumeric) order — reading it rather than
  // re-sorting `metadataCounts` here means the legend order and the colour assignment
  // are the same list by construction and cannot drift apart. `metadataCounts` is
  // keyed in die-iteration order, so it only supplies the counts.
  const metadataLegendEntries: Array<[string, number]> = drawBinLegend && view.plotMode === 'metadata' && view.metadataCounts
    ? [...(view.metadataColorMap?.keys() ?? [...view.metadataCounts.keys()].sort(compareNatural))]
        .map((value): [string, number] => [value, view.metadataCounts!.get(value) ?? 0])
    : [];

  // Unified legend entries: a swatch colour + label + count, sourced from bin counts (bin modes)
  // or spec categories (spec mode). `key` stays a number so the existing activeBin highlight and
  // hit-row plumbing work unchanged; spec entries use negative sentinel keys that never match a bin.
  type LegendSwatch = { key: number; color: string; label: string; compactLabel: string; count: number; tooltip: string };
  const specSwatches: LegendSwatch[] = [];
  if (drawSpecLegend && view.passFailDisplay === 'test') {
    // Recorded test verdict: a single undirected fail category.
    const pc = view.passFailCounts!;
    specSwatches.push({ key: -1, color: view.passFailFills.pass, label: 'Pass', compactLabel: 'Pass', count: pc.pass, tooltip: `Pass · ${pc.pass} dies` });
    specSwatches.push({ key: -2, color: view.passFailFills.failHigh, label: 'Fail', compactLabel: 'Fail', count: pc.fail, tooltip: `Fail · ${pc.fail} dies` });
  } else if (drawSpecLegend) {
    const sc = view.specCounts!;
    const td = findTestDef(view.testDefs, view.activeTest);
    specSwatches.push({ key: -1, color: view.passFailFills.pass, label: 'Pass', compactLabel: 'Pass', count: sc.pass, tooltip: `Pass · ${sc.pass} dies` });
    if (td?.limitHigh !== undefined)
      specSwatches.push({ key: -2, color: view.passFailFills.failHigh, label: 'Fail high', compactLabel: 'Fail hi', count: sc.failHigh, tooltip: `Fail high · ${sc.failHigh} dies` });
    if (td?.limitLow !== undefined)
      specSwatches.push({ key: -3, color: view.passFailFills.failLow, label: 'Fail low', compactLabel: 'Fail lo', count: sc.failLow, tooltip: `Fail low · ${sc.failLow} dies` });
  }
  // Row count used for layout reserves applies to whichever legend is active.
  const legendEntryCount = drawSpecLegend ? specSwatches.length
    : view.plotMode === 'metadata' ? metadataLegendEntries.length
    : binLegendEntries.length;

  // Derive DPR from the canvas's own window, not the bare global — a canvas
  // rendered inside a gallery card detached into its own popup window must use
  // THAT window's device pixel ratio (it may be on a different display), not
  // whichever window happened to be in lexical scope when this module loaded.
  const dpr     = (canvas.ownerDocument.defaultView ?? window).devicePixelRatio ?? 1;

  // Canvas not yet laid out — bail without touching canvas dimensions so that
  // the ResizeObserver fires when layout is resolved and triggers a real render.
  if (cssW <= 0 || cssH <= 0) {
    const vp: ViewportTransform = { originX: 0, originY: 0, ppm: 1, snapDist: 1 };
    return { hitTarget: { getDieAtPoint: () => null }, viewport: vp, binLegendRows: [] };
  }

  // When the caller leaves legendPosition at 'default', auto-adapt for small canvases
  // so gallery cards use proportionally less side space for the legend.
  const effectiveLegendPosition: typeof legendPosition =
    legendPosition !== 'default' ? legendPosition
    : cssW < BIN_LEGEND_ADAPT_FLOATING ? 'floating'
    : cssW < BIN_LEGEND_ADAPT_COMPACT  ? 'compact'
    : 'default';

  const legendIsRight    = effectiveLegendPosition === 'default' || effectiveLegendPosition === 'compact';
  const legendIsLeft     = effectiveLegendPosition === 'left';
  const legendIsBottom   = effectiveLegendPosition === 'bottom';
  const legendIsTop      = effectiveLegendPosition === 'top';
  const legendIsFloating = effectiveLegendPosition === 'floating';
  const legendWidth = effectiveLegendPosition === 'compact' || effectiveLegendPosition === 'floating' ? BIN_LEGEND_W_COMPACT : BIN_LEGEND_W;

  const maxLegendRows  = Math.floor((cssH - 2 * padding) / BIN_ROW_H);
  const legendRowCount = legendEntryCount > maxLegendRows ? maxLegendRows - 1 : legendEntryCount;
  const bottomLegendReserve = drawLegend && legendIsBottom ? legendRowCount * BIN_ROW_H + BIN_LEGEND_EDGE_GAP : 0;
  const topLegendReserve    = drawLegend && legendIsTop    ? legendRowCount * BIN_ROW_H + BIN_LEGEND_EDGE_GAP : 0;
  // ── Colorbar label band ────────────────────────────────────────────────────
  // The band to the right of the bar has to be sized from the text that will
  // actually be drawn in it. It used to be a pair of constants (`labelGap = 20`
  // and `colorbarWidth + 28`) tuned when COLORBAR_LABEL_FONT was a hardcoded
  // 10px; once the font became themeable via fontPx() the labels grew but the
  // band did not, and the last glyph was shaved off at the canvas edge.
  //
  // The tick set itself can't be used here — it depends on the bar height,
  // which depends on this reserve. The endpoints bound the width instead:
  // intermediate ticks are "nice" numbers between them, so the only case they
  // can exceed both is a range spanning zero, where an intermediate tick may
  // carry a minus sign the endpoints' widest value does not. Measuring the
  // negated larger magnitude covers that.
  const cbIsCountMode = view.plotMode === 'stackedBins' || view.plotMode === 'stackedSoftBins' || view.plotMode === 'stackedFails';
  const cbTestDef = findTestDef(view.testDefs, view.activeTest!);
  const cbName = cbIsCountMode
    ? 'Count'
    : (cbTestDef?.name ?? (view.activeTest != null ? `Test ${view.activeTest}` : undefined));
  const cbUnit = cbIsCountMode ? undefined : cbTestDef?.unit;
  const [cbVMin, cbVMax] = view.valueRange;
  const cbIntFmt = (v: number) => String(Math.round(v));
  // The linear bar's labels take their decimals from its tick step, which is
  // not known until the bar is laid out. A taller bar means a finer step and
  // more decimals, and the bar is never taller than the canvas — so measuring
  // with the finest step it could have bounds the widest label it will draw.
  // A log bar's ticks are decades, not a linear grid, and keep size-based labels.
  const cbFinestStep = view.logScale || view.allIntegerValues
    ? undefined
    : niceStep(Math.max(0, cbVMax - cbVMin) * COLORBAR_MIN_TICK_PX / Math.max(1, cssH)) || undefined;
  const cbBandFmt = view.allIntegerValues
    ? cbIntFmt
    : fmtColorbarAxis(cbVMax, cbName, cbUnit, fallbackFormat, cbFinestStep).edgeFmt;

  let colorbarLabelW = 0;
  if (drawColorbar) {
    // Same context object the draw uses; `canvas.width` is assigned below and
    // resets its state, so only the measurement is kept, never the font.
    const measureCtx = canvas.getContext('2d')!;
    measureCtx.font = COLORBAR_LABEL_FONT();
    const candidates = [cbBandFmt(cbVMin), cbBandFmt(cbVMax)];
    if (cbVMin < 0) candidates.push(cbBandFmt(-Math.max(Math.abs(cbVMin), Math.abs(cbVMax))));
    for (const label of candidates) {
      colorbarLabelW = Math.max(colorbarLabelW, measureCtx.measureText(label).width);
    }
  }
  // Keep the label's right edge COLORBAR_EDGE_MARGIN clear of the canvas edge:
  //   labelX + labelW <= cssW - margin, with labelX = cssW - padding - labelGap
  //                                              + colorbarWidth's tick + gap
  // solves to labelGap >= labelW + tickLen + labelPad + margin - padding.
  // The `Math.max` floor keeps the previous layout byte-for-byte at the label
  // widths that already fitted, so nothing shifts for existing narrow labels.
  const colorbarLabelGap = Math.max(
    COLORBAR_LABEL_GAP_MIN,
    Math.ceil(colorbarLabelW) + COLORBAR_TICK_LEN + COLORBAR_LABEL_PAD + COLORBAR_EDGE_MARGIN - padding);
  // The wafer must clear the bar as well as the labels. The extra 8px is the
  // slack the old `colorbarWidth + 28` carried over `labelGap = 20`; keeping it
  // means a default-width colorbar reserves exactly what it always did.
  const rightReserve    = drawColorbar ? colorbarWidth + colorbarLabelGap + 8 : drawLegend && legendIsRight ? legendWidth + BIN_LEGEND_MAP_GAP : 0;
  const leftLegendReserve   = drawLegend && legendIsLeft   ? legendWidth + BIN_LEGEND_MAP_GAP : 0;
  const axisReserve     = showAxes ? 32 : 0;
  const axisLeftReserve = showAxes ? 36 : 0;
  // When the caller specifies a minimum right reserve, use it so the wafer size
  // stays constant when switching between value and bin plot modes.
  const effectiveRightReserve = minRightReserve != null
    ? Math.max(rightReserve, minRightReserve)
    : rightReserve;
  const drawW = cssW - 2 * padding - effectiveRightReserve - axisLeftReserve - leftLegendReserve;
  const drawH = cssH - 2 * padding - axisReserve - bottomLegendReserve - topLegendReserve;

  canvas.width  = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  // ── Background ─────────────────────────────────────────────────────────────
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, cssW, cssH);

  // ── Compute data bounding box ───────────────────────────────────────────────
  const pts = view.hoverPoints;
  if (!pts.length) {
    const vp: ViewportTransform = { originX: 0, originY: 0, ppm: 1, snapDist: 1 };
    return { hitTarget: { getDieAtPoint: () => null }, viewport: vp, binLegendRows: [] };
  }

  const firstRect = view.rectangles[0];
  const halfW = firstRect ? firstRect.width  / 2 : 0;
  const halfH = firstRect ? firstRect.height / 2 : 0;

  const bounds = view.dieBounds;
  const minX = (bounds?.minX ?? 0) - halfW;
  const maxX = (bounds?.maxX ?? 0) + halfW;
  const minY = (bounds?.minY ?? 0) - halfH;
  const maxY = (bounds?.maxY ?? 0) + halfH;

  const dataW = maxX - minX;
  const dataH = maxY - minY;

  let originX: number, originY: number, ppm: number;
  if (viewportOverride) {
    ({ originX, originY, ppm } = viewportOverride);
  } else {
    // The notch arrow is drawn in screen space at OFFSET+ARROW_L px beyond the
    // wafer edge. Reserve that footprint on the notch side before fitting so it
    // is never clipped by the container.
    const ARROW_FOOTPRINT = 4 + 9; // OFFSET + ARROW_L (must match draw constants below)
    const nd = view.notchDir;
    const arrowTop    = nd && nd.y >  0.1 ? ARROW_FOOTPRINT : 0;
    const arrowBottom = nd && nd.y < -0.1 ? ARROW_FOOTPRINT : 0;
    const arrowLeft   = nd && nd.x < -0.1 ? ARROW_FOOTPRINT : 0;
    const arrowRight  = nd && nd.x >  0.1 ? ARROW_FOOTPRINT : 0;

    const fitW = drawW - arrowLeft - arrowRight;
    const fitH = drawH - arrowTop - arrowBottom;
    ppm     = Math.min(fitW / dataW, fitH / dataH);
    originX = padding + axisLeftReserve + leftLegendReserve + arrowLeft + (fitW - dataW * ppm) / 2 - minX * ppm;
    originY = padding + topLegendReserve + arrowTop + (fitH - dataH * ppm) / 2 + maxY * ppm;
  }

  const snapDist = viewportOverride?.snapDist ?? Math.max(halfW, halfH, 1) * 1.5;

  // Wafer circle in screen space — used to keep the map title clear of the map.
  const waferCx   = originX + view.waferCenter.x * ppm;
  const waferCy   = originY - view.waferCenter.y * ppm;
  const waferRpx  = view.waferRadius * ppm;

  // Half-width of the wafer circle at a given screen y (0 outside the circle's vertical span).
  // Used to find the free horizontal gap beside the wafer at the title's baseline.
  const waferHalfChordAt = (y: number): number => {
    const dy = Math.abs(y - waferCy);
    return dy >= waferRpx ? 0 : Math.sqrt(waferRpx * waferRpx - dy * dy);
  };

  // Draw the map title, truncated with an ellipsis so it never overlaps the wafer circle.
  // `align` controls which edge `anchorX` pins to; `limitX` is the boundary the text must not
  // cross toward the wafer (left boundary for right-aligned, right boundary for left-aligned).
  const drawTitleFitted = (
    title: string, anchorX: number, y: number,
    align: 'left' | 'right', baseline: 'top' | 'bottom', limitX: number,
    // Defaulted to a hardcoded '#333' until now, which meant every map title
    // — "Hard bin", the plot-mode heading, the colorbar's — rendered near-black
    // on every dark theme and read as a smudge rather than text. The one call
    // site that looked right was the only one passing a colour explicitly.
    font: string = MAP_TITLE_FONT(), color: string = theme.text,
  ): void => {
    if (!title) return;
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    const maxW = align === 'right' ? anchorX - limitX : limitX - anchorX;
    let text = title;
    if (maxW > 8 && ctx.measureText(text).width > maxW) {
      while (text.length > 1 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
      text = text + '…';
    }
    if (maxW > 8) ctx.fillText(text, anchorX, y);
    ctx.restore();
  };

  // ── Draw rectangles ────────────────────────────────────────────────────────
  ctx.save();
  ctx.setTransform(ppm * dpr, 0, 0, -ppm * dpr, originX * dpr, originY * dpr);
  // Map-space sizes for strokes and markers. The transform above maps 1 mm to
  // ppm·dpr device pixels, so `n * cssPx` draws n CSS pixels: the same physical
  // size at every display scale, just sharper as dpr rises — the canvas
  // convention, and what the colorbar's screen-space limit markers already do.
  // Dividing by ppm·dpr instead pinned sizes to DEVICE pixels, so every line
  // and marker halved on a 2× display and thirded on a 3× one.
  const cssPx    = 1 / ppm;
  // Set when the map has out-of-spec dies too small to carry their ▽/△ mark (see
  // MIN_MARKED_DIE_PX); the colorbar then says so instead of keying marks that are not drawn.
  let specMarksHidden = false;
  // The one deliberate exception: the die outline is a hairline separator, one
  // device pixel wide at most. In CSS pixels it would cover a larger share of
  // each small die as dpr rises and grey out a dense map on a high-DPI screen.
  const devicePx = 1 / (ppm * dpr);

  // A kerf narrower than one device pixel cannot be drawn as it is, and neither can
  // a die's edges at that scale: anti-aliased, the gap's and the edges' partial
  // coverage beats against the pixel grid into light bands across a dense wafer.
  // So the dies are then snapped to whole device pixels, without outlines: a die of
  // at least SNAP_GAP_MIN_PITCH pixels keeps a kerf of exactly one pixel, the same
  // for every die (a separator that cannot beat), and a smaller one is drawn edge to
  // edge across its pitch. Zoomed in until the kerf is a pixel or more, the dies
  // are drawn as before.
  const snapDies = view.rectangles.length > 0 && view.dieGap * ppm * dpr < 1;

  // The wafer disc's own ground, under the dies and showing in the kerf between them, so a
  // die coloured close to the canvas still reads as part of the wafer. The boundary itself
  // is stroked later with the other overlays, on top of the dies.
  for (const overlay of view.overlays) {
    if (overlay.kind !== 'wafer-boundary' || !overlay.closed) continue;
    ctx.beginPath();
    for (const ring of overlay.points) {
      ring.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.fillStyle = theme.waferFill;
    ctx.fill();
  }

  // Batch rectangles by fill color — one beginPath/fill per unique color instead of per die.
  // Uses ctx.rect() on pre-parsed ViewRect coords, eliminating svgPathToCanvas string parsing.
  if (view.rectangles.length > 0) {
    // Faded dies are batched by why they are faded, not by colour: their colour is the theme's.
    const byColor = new Map<string, ViewRect[]>();
    for (const rect of view.rectangles) {
      const fill = rect.faded ?? String(rect.fill);
      let group = byColor.get(fill);
      if (!group) { group = []; byColor.set(fill, group); }
      group.push(rect);
    }
    // At most PATH_SHAPES rectangles per path. WebKit's canvas (the desktop
    // app on Linux) slows down faster than linearly with a path's size: one
    // path per colour made a hard-bin gallery of 10 × 10k dies take 377 ms to
    // fill, and paths of 256 take 43 ms. Chrome is unaffected (78 → 69 ms).
    // Snapped: device-pixel coordinates under an identity transform. A die's edges
    // are its pitch's, rounded, so two neighbours round one shared edge to one pixel
    // boundary; its right and bottom edges then give up the one-pixel kerf when the
    // pitch is wide enough to keep it. A die narrower than a pixel still gets one.
    const scale = ppm * dpr, ox = originX * dpr, oy = originY * dpr, g = view.dieGap / 2;
    if (snapDies) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    for (const [fill, group] of byColor) {
      const faded = fill === 'legend' || fill === 'filter' ? fill : null;
      ctx.fillStyle = faded ? theme.text : fill;
      ctx.globalAlpha = faded ? fadedDieAlpha(theme, faded) : 1;
      for (let i = 0; i < group.length; i += PATH_SHAPES) {
        ctx.beginPath();
        const end = Math.min(group.length, i + PATH_SHAPES);
        for (let j = i; j < end; j++) {
          const r = group[j];
          if (snapDies) {
            const hw = r.width / 2 + g, hh = r.height / 2 + g;
            const kx = 2 * hw * scale >= SNAP_GAP_MIN_PITCH ? 1 : 0, ky = 2 * hh * scale >= SNAP_GAP_MIN_PITCH ? 1 : 0;
            const x0 = Math.round(ox + (r.x - hw) * scale), x1 = Math.max(x0 + 1, Math.round(ox + (r.x + hw) * scale) - kx);
            const y0 = Math.round(oy - (r.y + hh) * scale), y1 = Math.max(y0 + 1, Math.round(oy - (r.y - hh) * scale) - ky);
            ctx.rect(x0, y0, x1 - x0, y1 - y0);
          } else {
            ctx.rect(r.x - r.width / 2, r.y - r.height / 2, r.width, r.height);
          }
        }
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (snapDies) ctx.restore();
    // Die outlines (constant colour and width), stroked as their merged edges,
    // not one rectangle per die: WebKit's canvas (the desktop app on Linux)
    // took ~5 s to stroke a 266k-die gallery rectangle by rectangle. Square caps
    // fill each corner exactly as a rectangle's mitred corner did. Stroked
    // PATH_SHAPES edges to a path, not all in one: WebKit rasterises one
    // path of every edge far more slowly than many small ones (a 25-card
    // gallery's switch to value mode, 3.8 s → 1.8 s). Chrome draws the same
    // pixels either way.
    // Not when snapped: a separator a fraction of a pixel wide is the same beat
    // against the pixel grid as the kerf it would mark.
    if (!snapDies) {
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 0.5 * devicePx;
      ctx.lineCap = 'square';
      const outline = outlineCache.get(view.rectangles) ?? outlineSegments(view.rectangles);
      outlineCache.set(view.rectangles, outline);
      const perPath = PATH_SHAPES * 4;
      for (let s = 0; s < outline.length; s += perPath) {
        ctx.beginPath();
        const end = Math.min(outline.length, s + perPath);
        for (let i = s; i < end; i += 4) { ctx.moveTo(outline[i], outline[i + 1]); ctx.lineTo(outline[i + 2], outline[i + 3]); }
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }

    // Out-of-spec markers (value mode, 'data' colorbar range): the die keeps its
    // gradient fill, so flag out-of-spec dies with a triangle glyph — down = below
    // low limit (fail-low), up = above high limit (fail-high). Shape (not colour)
    // carries the meaning, so it survives greyscale and colour-vision deficiency.
    // The glyph colour is chosen per die for maximum contrast against that die's
    // own gradient fill (black or white), with an opposite-colour halo so it reads
    // on any scheme. Sizes are in CSS pixels (`cssPx`) so they hold a constant
    // on-screen size at any zoom and any display scale.
    // Failing-die hatch (bin modes, opt-in via `markFailingDies`). A second,
    // non-colour channel for pass/fail so the map does not depend on hue alone.
    //
    // Deliberately marks FAILING dies rather than passing ones: on a healthy
    // lot the passing dies are the overwhelming majority, so hatching those
    // would ink the whole wafer and bury the thing the reader is looking for.
    // Which dies those are comes from `ViewRect.binFail` (set against the
    // caller's `passBins`) — never from the bin number, since any bin can be a
    // pass bin or a fail bin, bin 1 included.
    //
    // 45° at a die-proportional pitch, drawn in the same contrast colour the
    // spec markers use so it reads on any colour scheme, and clipped to each
    // die so it cannot bleed into a neighbour. Survives greyscale printing,
    // which is the case a palette switch can never fix.
    if (markFailingDies) {
      const failing = view.rectangles.filter(r => r.binFail);
      if (failing.length > 0) {
        const byGlyph = new Map<string, ViewRect[]>();
        for (const r of failing) {
          const g = contrastTextColor(String(r.fill));
          let group = byGlyph.get(g);
          if (!group) { group = []; byGlyph.set(g, group); }
          group.push(r);
        }
        ctx.save();
        ctx.lineCap = 'butt';
        for (const [glyph, group] of byGlyph) {
          ctx.strokeStyle = glyph;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = Math.max(0.6 * cssPx, Math.min(group[0].width, group[0].height) * 0.10);
          for (const r of group) {
            const hw = r.width / 2, hh = r.height / 2;
            const step = Math.max(1.6 * cssPx, Math.min(r.width, r.height) / 3);
            ctx.save();
            ctx.beginPath();
            ctx.rect(r.x - hw, r.y - hh, r.width, r.height);
            ctx.clip();
            ctx.beginPath();
            // Lines of slope 1 across the die's bounding box.
            for (let o = -(hw + hh); o <= hw + hh; o += step) {
              ctx.moveTo(r.x - hw + o, r.y - hh);
              ctx.lineTo(r.x - hw + o + r.height, r.y + hh);
            }
            ctx.stroke();
            ctx.restore();
          }
        }
        ctx.restore();
      }
    }

    const marked = view.rectangles.filter(r => r.specMark);
    specMarksHidden = marked.length > 0
      && Math.min(marked[0].width, marked[0].height) < MIN_MARKED_DIE_PX * cssPx;
    if (marked.length > 0 && !specMarksHidden) {
      // Bucket by (shape, glyph colour). contrastTextColor yields only black or
      // white, so there are at most 4 buckets → ≤8 draw calls regardless of die
      // count, matching the previous marker's efficiency class. ViewRect is never
      // mutated — the glyph colour lives only in these transient buckets.
      const buckets = new Map<string, ViewRect[]>();
      for (const r of marked) {
        const g = contrastTextColor(String(r.fill));
        const key = `${r.specMark}|${g}`;
        let group = buckets.get(key);
        if (!group) { group = []; buckets.set(key, group); }
        group.push(r);
      }
      const haloW = 2.5 * cssPx;
      ctx.lineJoin = 'round';
      for (const [key, group] of buckets) {
        const [mark, glyph] = key.split('|');
        const halo = glyph === '#000000' ? '#ffffff' : '#000000';
        const dir = mark === 'failHigh' ? 1 : -1; // up for fail-high, down for fail-low
        // Triangle half-size: proportional to die, floored so it stays visible zoomed out.
        const minDie = Math.min(group[0].width, group[0].height);
        const tri = Math.max(2.5 * cssPx, minDie * 0.30);
        // Halo pass (opposite colour), then fill pass — both over one batched path.
        ctx.beginPath();
        for (const r of group) triPath(ctx, r.x, r.y, tri, dir);
        ctx.strokeStyle = halo;
        ctx.lineWidth   = haloW;
        ctx.stroke();
        ctx.fillStyle = glyph;
        ctx.fill();
      }
    }
  }

  // ── Draw overlays ──────────────────────────────────────────────────────────
  // Reticle fields run past the wafer's edge, so their lines stop short of a legend or colour bar beside the map.
  const reticleX1 = leftLegendReserve > 0 ? padding + axisLeftReserve + leftLegendReserve - BIN_LEGEND_MAP_GAP / 2 : 0;
  const reticleX2 = rightReserve > 0 ? cssW - padding - rightReserve + BIN_LEGEND_MAP_GAP / 2 : cssW;
  for (const overlay of view.overlays) {
    const clipped = overlay.kind === 'reticle' && (leftLegendReserve > 0 || rightReserve > 0);
    if (clipped) {
      ctx.save();
      ctx.beginPath();
      ctx.rect((reticleX1 - originX) / ppm, (originY - cssH) / ppm, (reticleX2 - reticleX1) / ppm, cssH / ppm);
      ctx.clip();
    }
    ctx.beginPath();
    for (const polyline of overlay.points) {
      for (let i = 0; i < polyline.length; i++) {
        if (i === 0) ctx.moveTo(polyline[i].x, polyline[i].y);
        else ctx.lineTo(polyline[i].x, polyline[i].y);
      }
      if (overlay.closed) ctx.closePath();
    }
    if (overlay.fill && !overlay.fill.startsWith('rgba(0,0,0,0)')) {
      ctx.fillStyle = overlay.fill;
      ctx.fill();
    }
    // Ring, quadrant, and reticle overlays use dual-stroke (dark halo + light
    // core) so they read on any die colour or gap — a single flat colour
    // (even white) disappears against a same-toned fill or the canvas
    // background. This ignores overlay.lineColor/lineWidth entirely for these
    // three kinds; those fields only apply to the plain single-stroke overlays
    // in the else branch (wafer boundary, probe path).
    if (overlay.kind === 'ring-boundary' || overlay.kind === 'quadrant-boundary' || overlay.kind === 'reticle') {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth   = 3 * cssPx;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth   = 1 * cssPx;
      ctx.stroke();
    } else {
      ctx.strokeStyle = overlay.lineColor;
      ctx.lineWidth   = overlay.lineWidth * cssPx;
      ctx.stroke();
    }
    if (clipped) ctx.restore();
  }

  ctx.restore();

  // ── Draw notch orientation arrow (fixed px, screen space) ─────────────────
  // Arrow points inward toward the wafer. Clipped to the wafer draw area so it
  // never overlaps the toolbar, legend, or canvas edge.
  if (view.notchDir) {
    const cx = originX + view.waferCenter.x * ppm;
    const cy = originY - view.waferCenter.y * ppm;
    const nx =  view.notchDir.x;
    const ny = -view.notchDir.y;  // canvas Y is inverted relative to data Y
    const r_px = view.waferRadius * ppm;
    const OFFSET = 4;   // px gap between wafer edge and arrow tip
    const ARROW_L = 9;  // px arrow length (tip to base)
    const ARROW_W = 5;  // px half-width at base
    // Tip points inward (toward the wafer), base is further out
    const tipX  = cx + nx * (r_px + OFFSET);
    const tipY  = cy + ny * (r_px + OFFSET);
    const baseX = tipX + nx * ARROW_L;
    const baseY = tipY + ny * ARROW_L;
    const perp = { x: -ny, y: nx };
    // Safe drawing area — avoids toolbar (top), legend/colorbar (right), and canvas edges
    const safeX1 = padding + axisLeftReserve + leftLegendReserve;
    const safeX2 = cssW - padding - rightReserve;
    const safeY1 = padding + topLegendReserve;
    const safeY2 = cssH - padding - bottomLegendReserve - axisReserve;
    ctx.save();
    ctx.beginPath();
    ctx.rect(safeX1, safeY1, safeX2 - safeX1, safeY2 - safeY1);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + perp.x * ARROW_W, baseY + perp.y * ARROW_W);
    ctx.lineTo(baseX - perp.x * ARROW_W, baseY - perp.y * ARROW_W);
    ctx.closePath();
    ctx.fillStyle = theme.text;
    ctx.fill();
    ctx.restore();
  }

  // ── Draw text labels (screen coords to avoid Y-flip distortion) ────────────
  ctx.save();
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';

  // Die labels share one uniform size per render, sized to fit the *longest*
  // label currently present (not each die's own text length) and recomputed
  // here — at draw time, with the live ppm — because buildView doesn't know the
  // interactive zoom level (pan/zoom re-renders via toCanvas without rebuilding
  // the view). All dies share one pitch/gap/rotation, so view.rectangles[0]'s
  // width/height stands in for "the" die box size.
  let dieLabelFontSize = 0;
  if (view.rectangles.length > 0) {
    let maxLen = 1;
    for (const t of view.texts) {
      if (t.role === 'indicator') continue;
      if (t.text.length > maxLen) maxLen = t.text.length;
    }
    const boxW = view.rectangles[0].width  * ppm;
    const boxH = view.rectangles[0].height * ppm;
    const minSidePx     = Math.min(boxW, boxH);
    const widthBudgetPx = boxW / maxLen;
    dieLabelFontSize = Math.max(8, Math.min(64, Math.round(Math.min(minSidePx * 0.55, widthBudgetPx * 1.8))));
  }

  for (const text of view.texts) {
    const sx = originX + text.x * ppm;
    const sy = originY - text.y * ppm;
    ctx.font      = `${text.role === 'indicator' ? text.fontSize : dieLabelFontSize}px system-ui, sans-serif`;
    ctx.fillStyle = text.color;
    ctx.fillText(text.text, sx, sy);
  }
  ctx.restore();

  afterDies?.(ctx, { originX, originY, ppm }, { background, text: theme.text });

  // ── Draw axis ticks ────────────────────────────────────────────────────────
  if (showAxes) {
    drawAxisTicks(ctx, cssW, cssH, originX, originY, ppm, padding, axisReserve, axisLeftReserve,
      // The axes belong to the map area: they stop short of the legend / colorbar
      // reserves rather than running underneath them.
      { left: padding + leftLegendReserve, right: cssW - padding - effectiveRightReserve,
        top: padding + topLegendReserve, bottom: cssH - padding - bottomLegendReserve },
      // Labels name die positions, so none is drawn beyond the dies (in mm from the origin).
      { minX, maxX, minY, maxY },
      diePitchMm, view.gridToScreen, view.rotation, theme, view.compact);
  }

  // ── Draw colorbar ──────────────────────────────────────────────────────────
  if (drawColorbar) {
    const forValue  = valueColorFn(view.dataColors, view.valueRole, view.reverseValueScheme, view.darkTheme, view.greyscaleValues);
    const labelGap  = colorbarLabelGap;
    // Bar occupies ~75% of the usable height, centred in that area.
    const cbUsableH = drawH;
    const cbH       = Math.round(cbUsableH * 0.75);
    const cbY       = padding + Math.round((cbUsableH - cbH) / 2);
    const cbX       = cssW - padding - colorbarWidth - labelGap;
    const vMin = cbVMin, vMax = cbVMax;
    const vRange    = vMax - vMin;

    // Primary title just ABOVE the bar, right-aligned and truncated so it never overlaps the wafer.
    // Clamped to sit at or below the toolbar clearance line so the floating toolbar never covers it.
    // Supporting context (secondary) and the scale note go BELOW the bar, stacked via `belowCursor`
    // in the roomy lower-right area beneath the colorbar.
    const cbBinDefs = view.plotMode === 'stackedSoftBins' ? sbinDefs : hbinDefs;
    const { primary: titlePrimary, secondary: titleSecondary, note: titleNote } = showTitle
      ? buildMapTitle(view, fallbackFormat, cbBinDefs)
      : { primary: '', secondary: '', note: undefined };
    if (showTitle) {
      const aboveY = Math.max(cbY - 6, padding + 11);
      const aboveLimit = waferCx + Math.max(waferHalfChordAt(aboveY), waferHalfChordAt(aboveY - 12)) + 8;
      drawTitleFitted(titlePrimary, cssW - padding, aboveY, 'right', 'bottom', aboveLimit);
    }
    let belowCursor = cbY + cbH + 4;
    const belowLimitAt = (y: number) =>
      waferCx + Math.max(waferHalfChordAt(y), waferHalfChordAt(y + 12)) + 8;

    // Pre-compute log constants (only valid when view.logScale is true).
    const logMin   = view.logScale && vMin > 0 ? Math.log10(vMin) : 0;
    const logRange = view.logScale && vMax > 0 ? Math.log10(vMax) - logMin : 1;

    // Pixel position of a value along the colorbar (0 = top, cbH = bottom).
    const tickPy = (v: number): number =>
      view.logScale
        ? (1 - (Math.log10(v) - logMin) / logRange) * cbH
        : (1 - (v - vMin) / vRange) * cbH;

    // Gradient strip.
    for (let i = 0; i < COLORBAR_STEPS; i++) {
      const t  = 1 - i / (COLORBAR_STEPS - 1);
      const sy = cbY + (i / COLORBAR_STEPS) * cbH;
      const sh = cbH / COLORBAR_STEPS + 1;
      ctx.fillStyle = forValue(t);
      ctx.fillRect(cbX, sy, colorbarWidth, sh);
    }

    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth   = 0.5;
    ctx.strokeRect(cbX, cbY, colorbarWidth, cbH);

    // Ticks + labels.
    ctx.fillStyle   = theme.text;
    ctx.font        = COLORBAR_LABEL_FONT();
    ctx.textAlign   = 'left';
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth   = 0.5;

    const tickLen       = COLORBAR_TICK_LEN;
    const minPixels     = COLORBAR_MIN_TICK_PX;
    const endpointGuard = 14;

    // The linear grid's step, for its labels' decimals; undefined for the log
    // and integer bars, which format by their own rules.
    let cbStep: number | undefined;
    const ticks: number[] = view.logScale && logRange > 0
      ? logTicks(vMin, vMax, cbH, minPixels, endpointGuard, logMin, logRange)
      : view.allIntegerValues
      ? (() => {
          // Integer-valued data: snap ticks to whole numbers with sensible spacing.
          const intStep = Math.max(1, niceStep(vRange * minPixels / cbH));
          const ts: number[] = [];
          const first = Math.ceil(vMin / intStep) * intStep;
          for (let v = first; v <= vMax + intStep * 1e-6; v += intStep) {
            const py = (1 - (v - vMin) / vRange) * cbH;
            if (py > endpointGuard && py < cbH - endpointGuard) ts.push(Math.round(v));
          }
          return ts;
        })()
      : (() => {
          const step  = vRange > 0 ? niceStep(vRange * minPixels / cbH) : 0;
          const ts: number[] = [];
          if (step > 0) {
            cbStep = step;
            const first = Math.ceil(vMin / step) * step;
            for (let v = first; v <= vMax + step * 1e-6; v += step) {
              const py = (1 - (v - vMin) / vRange) * cbH;
              if (py > endpointGuard && py < cbH - endpointGuard) ts.push(v);
            }
          }
          return ts;
        })();

    // Derived above, where the label band was measured — same values.
    const testDef = cbTestDef;
    const isCountMode = cbIsCountMode;
    const cbAxis = fmtColorbarAxis(vMax, cbName, cbUnit, fallbackFormat, cbStep);
    const tickFmt = view.allIntegerValues ? cbIntFmt : cbAxis.tickFmt;
    // The exact min and max are data values, not grid values: one decimal more
    // than the ticks where the ticks' own would round past the data.
    const edgeFmt = view.allIntegerValues ? cbIntFmt : cbAxis.edgeFmt;

    // Draw intermediate ticks.
    ctx.textBaseline = 'middle';
    for (const v of ticks) {
      const sy = cbY + tickPy(v);
      ctx.beginPath();
      ctx.moveTo(cbX + colorbarWidth, sy);
      ctx.lineTo(cbX + colorbarWidth + tickLen, sy);
      ctx.stroke();
      ctx.fillText(tickFmt(v), cbX + colorbarWidth + tickLen + COLORBAR_LABEL_PAD, sy);
    }

    // Always draw exact min/max at the bar edges.
    ctx.beginPath();
    ctx.moveTo(cbX + colorbarWidth, cbY);
    ctx.lineTo(cbX + colorbarWidth + tickLen, cbY);
    ctx.stroke();
    ctx.textBaseline = 'top';
    ctx.fillText(edgeFmt(vMax), cbX + colorbarWidth + tickLen + COLORBAR_LABEL_PAD, cbY);

    ctx.beginPath();
    ctx.moveTo(cbX + colorbarWidth, cbY + cbH);
    ctx.lineTo(cbX + colorbarWidth + tickLen, cbY + cbH);
    ctx.stroke();
    ctx.textBaseline = 'bottom';
    ctx.fillText(edgeFmt(vMin), cbX + colorbarWidth + tickLen + COLORBAR_LABEL_PAD, cbY + cbH);

    // Spec limit markers — left-side labels + dual-stroke line (white halo + dark rule).
    // In spec mode: limits sit at the bar endpoints, so draw left-side labels there.
    // In data mode: limits may fall anywhere within the bar, draw inline markers.
    if (!isCountMode && testDef && (testDef.limitLow !== undefined || testDef.limitHigh !== undefined)) {
      type LimitMarker = { value: number; label: string; py: number };
      const limitMarkers: LimitMarker[] = [];
      const isSpecMode = view.colorbarRangeMode === 'spec';

      for (const [value, label] of [
        [testDef.limitLow,  'Lo limit'] as const,
        [testDef.limitHigh, 'Hi limit'] as const,
      ]) {
        if (value === undefined) continue;
        if (view.logScale && value <= 0) continue;
        const py = tickPy(value);
        // In spec mode the limit is at an endpoint (py ≈ 0 or cbH) — always include it.
        // In data mode skip limits that fall outside the bar.
        if (!isSpecMode && (py < -endpointGuard || py > cbH + endpointGuard)) continue;
        limitMarkers.push({ value, label, py: Math.max(0, Math.min(cbH, py)) });
      }

      if (limitMarkers.length > 0) {
        ctx.save();
        ctx.font         = COLORBAR_LABEL_FONT();
        ctx.textAlign    = 'right';
        ctx.textBaseline = 'middle';

        for (const { py, label } of limitMarkers) {
          const sy = cbY + py;
          // In data mode: dual-stroke line across the bar so it reads on any gradient colour.
          if (!isSpecMode) {
            ctx.strokeStyle = 'rgba(255,255,255,0.85)';
            ctx.lineWidth   = 3;
            ctx.beginPath();
            ctx.moveTo(cbX, sy);
            ctx.lineTo(cbX + colorbarWidth, sy);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(0,0,0,0.7)';
            ctx.lineWidth   = 1;
            ctx.beginPath();
            ctx.moveTo(cbX, sy);
            ctx.lineTo(cbX + colorbarWidth, sy);
            ctx.stroke();
          }
          // Left-side label in both modes.
          ctx.fillStyle = theme.text;
          ctx.fillText(label, cbX - 3, sy);

          // Key: a tiny triangle to the left of the label tying the out-of-spec die
          // marker shape to its limit (▽ below LSL, △ above USL). Shown in both
          // colorbar ranges, since the ▽/△ die markers now appear in both — and
          // only when the map draws them.
          // Screen space here: y increases downward, so apex-up needs dir=-1.
          if (specMarksHidden) continue;
          const dir = label === 'Hi limit' ? -1 : 1; // up for the high limit (fail-high), down for the low limit
          const keyTri = 4;
          const kx = cbX - 3 - ctx.measureText(label).width - keyTri - 4;
          ctx.beginPath();
          triPath(ctx, kx, sy, keyTri, dir);
          ctx.strokeStyle = '#fff';
          ctx.lineWidth   = 2;
          ctx.lineJoin    = 'round';
          ctx.stroke();
          ctx.fillStyle = theme.text;
          ctx.fill();
        }

        ctx.restore();
      }
    }

    // Scale annotation directly below the bar — truthful per map:
    //  - log applied            → "log₁₀"
    //  - log requested but the data range included ≤ 0 → "linear — log n/a"
    // Drawn only for continuous value modes (count-stacked bins have no log option).
    if (!isCountMode) {
      const scaleNote = view.logScale
        ? 'log₁₀'
        : view.logScaleRequested
        ? 'linear — log n/a'
        : null;
      if (scaleNote) {
        ctx.save();
        ctx.fillStyle    = theme.text;
        ctx.font         = SCALE_NOTE_FONT();
        ctx.textAlign    = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(scaleNote, cssW - padding, belowCursor);
        ctx.restore();
        belowCursor += 15;
      }
    }

    // The out-of-spec marks were left off dies too small to carry them: say so, or
    // the absence reads as "nothing outside the limits".
    if (specMarksHidden) {
      ctx.save();
      ctx.fillStyle    = theme.text;
      ctx.font         = SCALE_NOTE_FONT();
      ctx.textAlign    = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('▽△ limit marks: zoom in', cssW - padding, belowCursor);
      ctx.restore();
      belowCursor += 15;
    }

    // Supporting context (e.g. "stacked (6 wafers)") beneath the scale note, in the roomy
    // lower-right area below the colorbar.
    if (showTitle && titleSecondary) {
      drawTitleFitted(titleSecondary, cssW - padding, belowCursor, 'right', 'top',
        belowLimitAt(belowCursor), MAP_SUBTITLE_FONT(), theme.text);
      belowCursor += 15;
    }
    // The derived-test key, on its own line: the title above the bar carries the
    // `†`, and a glyph must never be on screen without the words for it. This
    // corner is already where the stacked-map context goes, so a derived test
    // adds a line to space that exists rather than moving anything.
    if (showTitle && titleNote) {
      drawTitleFitted(titleNote, cssW - padding, belowCursor, 'right', 'top',
        belowLimitAt(belowCursor), MAP_SUBTITLE_FONT(), theme.text);
    }
  }

  // ── Draw bin legend ────────────────────────────────────────────────────────
  const binLegendRows: BinLegendRow[] = [];
  let legendBox: { x: number; y: number; w: number; h: number } | undefined;

  if (drawLegend) {
    const isCompact = effectiveLegendPosition === 'compact';

    const activeDefs = view.plotMode === 'softBin' ? sbinDefs : hbinDefs;
    const binDefMap  = activeDefs ? new Map(activeDefs.map(d => [d.bin, d])) : null;
    // The view's own resolved colours — the same map the die fills came from,
    // so a swatch can never disagree with the dies it names.
    const activeBinColors = view.plotMode === 'softBin' ? view.binColors.soft : view.binColors.hard;
    const binColor = (bin: number): string => activeBinColors.get(bin) ?? NO_DATA_FILL;

    type LegendEntry = {
      key: number | string;  // bin number, negative sentinel for spec categories, or a metadata value string
      color: string;
      count: number;
      label: string;
      tooltipLabel: string;
      labelWidth: number;
      countWidth: number;
      totalWidth: number;
    };

    const measure = (label: string, count: number): { labelWidth: number; countWidth: number; totalWidth: number } => {
      const labelWidth = ctx.measureText(label).width;
      const countWidth = isCompact ? 0 : ctx.measureText(String(count)).width;
      const totalWidth = BIN_SWATCH_SIZE + BIN_LABEL_GAP + labelWidth + (countWidth ? BIN_COUNT_W : 0);
      return { labelWidth, countWidth, totalWidth };
    };

    const activeMetadataFieldDef = metadataFields?.find(f => f.key === view.activeMetadataKey);

    const legendEntries: LegendEntry[] = drawSpecLegend
      ? specSwatches.map(s => {
          const label = isCompact ? s.compactLabel : s.label;
          return { key: s.key, color: s.color, count: s.count, label, tooltipLabel: s.tooltip, ...measure(label, s.count) };
        })
      : view.plotMode === 'metadata'
      ? metadataLegendEntries.map(([value, count]) => {
          const valueDef = activeMetadataFieldDef?.values?.find(v => v.value === value);
          const fullLabel = valueDef?.label ?? value;
          const label = isCompact ? value : fullLabel;
          // Read the resolved colour straight off the view — built by buildView from the same
          // filtered die population as metadataLegendEntries, so this can never diverge from
          // the colour dies are actually filled with. See View.metadataColorMap.
          const color = view.metadataColorMap?.get(value) ?? '#d6d9dd';
          return { key: value, color, count, label, tooltipLabel: `${fullLabel} · ${count} dies`, ...measure(label, count) };
        })
      : binLegendEntries.map(([bin, count]) => {
          const binDef = binDefMap?.get(bin);
          const fullLabel = binDef?.name ? `${bin} · ${binDef.name}` : `Bin ${bin}`;
          const label = isCompact ? String(bin) : fullLabel;
          return { key: bin, color: binColor(bin), count, label, tooltipLabel: `${fullLabel} · ${count} dies`, ...measure(label, count) };
        });

    const availableWidth = cssW - padding * 2;

    if (legendEntries.length > 0) {
    // The height the ROWS may use. Anything sharing the legend's column comes
    // out of it first: a title above the rows, or a floating plate's padding
    // and heading row. Rows used to be
    // fitted to the full canvas height and the title placed afterwards, so a
    // legend long enough to fill the height had its title drawn over row one.
    const legendChromeH = legendIsFloating
      ? BIN_FLOATING_PADDING * 2 + (showTitle ? BIN_FLOATING_TITLE_H : 0)
      : showTitle && !legendIsTop
      ? LEGEND_TITLE_H + LEGEND_TITLE_GAP
      : 0;
    const maxRows = Math.max(1, Math.floor((cssH - 2 * padding - legendChromeH) / BIN_ROW_H));
    let legendRows = legendEntries.length;
    let legendCols = 1;
    let legendHeight = legendRows * BIN_ROW_H;
    let columnWidths: number[] = [];
    let overflow = 0;

    const isHorizontal = legendIsBottom || legendIsTop;
    if (isHorizontal) {
      const minColWidth = maxOf(legendEntries.map(e => e.totalWidth));
      const maxCols = Math.max(1, Math.min(legendEntries.length, Math.floor((availableWidth + 8) / (minColWidth + 8))));
      for (let cols = maxCols; cols >= 1; cols--) {
        const rows = Math.ceil(legendEntries.length / cols);
        if (rows > maxRows) continue;
        const widths = new Array(cols).fill(0);
        for (let i = 0; i < legendEntries.length; i++) {
          const col = i % cols;
          widths[col] = Math.max(widths[col], legendEntries[i].totalWidth);
        }
        const total = widths.reduce((sum, w) => sum + w, 0) + (cols - 1) * 8;
        if (total <= availableWidth || cols === 1) {
          legendCols = cols;
          columnWidths = widths;
          legendRows = rows;
          legendHeight = rows * BIN_ROW_H;
          break;
        }
      }
    } else {
      legendRows = Math.min(legendEntries.length, maxRows);
      legendHeight = legendRows * BIN_ROW_H;
      if (legendEntries.length > maxRows) {
        overflow = legendEntries.length - (maxRows - 1);
      }
      columnWidths = [legendWidth];
    }

    let originXLegend: number;
    let originYLegend: number;
    if (legendIsFloating) {
      // Measure full labels (floating is never compact) so the box fits all content.
      const floatingEntryWidth = maxOf(legendEntries.map(e =>
        BIN_SWATCH_SIZE + BIN_LABEL_GAP + ctx.measureText(e.label).width + BIN_COUNT_W));
      const floatingWidth = Math.ceil(floatingEntryWidth);
      columnWidths = [floatingWidth];
      // Reserve a heading row inside the plate. The title used to be drawn
      // ABOVE the box, which put it straight onto the wafer with no backdrop —
      // "Hard bin" rendered half-hidden behind dies on every small card. The
      // plate exists precisely because this legend sits over the map, so the
      // heading belongs inside it rather than floating unprotected next to it.
      const floatingTitleH = showTitle ? BIN_FLOATING_TITLE_H : 0;
      const boxW = floatingWidth + BIN_FLOATING_PADDING * 2;
      const boxH = legendHeight + floatingTitleH + BIN_FLOATING_PADDING * 2;
      const offsetX = legendOffset?.x ?? 0;
      const offsetY = legendOffset?.y ?? 0;
      originXLegend = Math.min(Math.max(cssW - padding - boxW + offsetX, padding), cssW - padding - boxW);
      originYLegend = Math.min(Math.max(cssH - padding - boxH + offsetY, padding), cssH - padding - boxH);
      legendBox = { x: originXLegend, y: originYLegend, w: boxW, h: boxH };
      // The floating legend sits ON the wafer, so it needs an opaque plate to
      // stay readable. That plate was a hardcoded `rgba(255,255,255,0.92)`,
      // which put white behind light-coloured text on every dark theme — the
      // one place in this file where the map stopped following the host's
      // colours. Theme tokens instead; `globalAlpha` keeps the wafer faintly
      // visible through it, which the old rgba() was really doing.
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = theme.surface;
      ctx.fillRect(originXLegend, originYLegend, boxW, boxH);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = theme.axisLine;
      ctx.lineWidth = 1;
      ctx.strokeRect(originXLegend, originYLegend, boxW, boxH);
      ctx.restore();
      originXLegend += BIN_FLOATING_PADDING;
      originYLegend += BIN_FLOATING_PADDING + floatingTitleH;
    } else if (legendIsBottom) {
      originXLegend = padding;
      originYLegend = cssH - padding - legendHeight;
    } else if (legendIsTop) {
      originXLegend = padding;
      originYLegend = padding;
    } else if (legendIsLeft) {
      originXLegend = padding;
      // Centred, but never above the reserved title row.
      originYLegend = Math.max(padding + Math.round((cssH - 2 * padding - legendHeight) / 2), padding + legendChromeH);
    } else {
      // right (default / compact)
      originXLegend = cssW - padding - legendWidth + 4;
      // Centred, but never above the reserved title row.
      originYLegend = Math.max(padding + Math.round((cssH - 2 * padding - legendHeight) / 2), padding + legendChromeH);
    }

    // Legend title. Primary identifier sits directly ABOVE the legend block (aligned to its leading
    // edge) so it reads as the legend's heading and is never near the toolbar. Bin modes have no
    // secondary; the spec legend adds a "Spec pass/fail" secondary line BELOW the legend.
    // (Stacked-bin modes use the colorbar branch above, not this legend.)
    if (showTitle) {
      const activeBinDefs = view.plotMode === 'softBin' ? sbinDefs : hbinDefs;
      const { primary, secondary, note } = buildMapTitle(view, fallbackFormat, activeBinDefs);
      const GAP = LEGEND_TITLE_GAP;
      // Supplementary lines under the legend: the pass/fail kind, then the
      // derived-test key when the test is derived. Stacked 16px apart in every
      // layout, so the key lands exactly where a second line already would.
      const subLines = [secondary, note].filter((t): t is string => !!t);
      const drawSubLines = (x: number, y: number, limit: (y: number) => number) =>
        subLines.forEach((t, i) => drawTitleFitted(t, x, y + i * 16, 'left', 'top', limit(y + i * 16), MAP_SUBTITLE_FONT(), theme.text));
      // Wafer-clearance limit for a left-aligned title at screen y (right boundary it must not cross).
      const leftAlignLimit = (y: number) =>
        waferCx - Math.max(waferHalfChordAt(y), waferHalfChordAt(y - 12)) - 8;
      const sideLimit = (y: number) => legendIsRight ? cssW - padding : leftAlignLimit(y);
      const legendBottom = legendIsFloating ? legendBox!.y + legendBox!.h : originYLegend + legendHeight;
      if (legendIsTop) {
        // Legend hugs the top → primary just below it, secondary below that.
        const y = legendBottom + GAP;
        drawTitleFitted(primary, originXLegend, y, 'left', 'top',
          waferCx - Math.max(waferHalfChordAt(y), waferHalfChordAt(y + 12)) - 8);
        drawSubLines(originXLegend, y + 16, leftAlignLimit);
      } else if (legendIsFloating) {
        // Floating box → primary INSIDE the plate's reserved heading row, so it
        // gets the same backdrop the rows do. Secondary still goes below the
        // box: it is supplementary, and stacking both inside would make the
        // plate taller than the map it is sitting on.
        drawTitleFitted(primary, legendBox!.x + BIN_FLOATING_PADDING,
          legendBox!.y + BIN_FLOATING_PADDING, 'left', 'top',
          legendBox!.x + legendBox!.w - BIN_FLOATING_PADDING);
        drawSubLines(legendBox!.x, legendBottom + GAP, () => legendBox!.x + legendBox!.w);
      } else {
        // right / default / compact / left / bottom → primary just above the legend's first row,
        // left-aligned to the swatch column, never above the canvas padding. Secondary below.
        const yAbove = Math.max(originYLegend - GAP, padding + LEGEND_TITLE_H);
        drawTitleFitted(primary, originXLegend, yAbove, 'left', 'bottom', sideLimit(yAbove));
        drawSubLines(originXLegend, legendBottom + GAP, sideLimit);
      }
    }

    ctx.save();
    ctx.font = COLORBAR_LABEL_FONT();
    const columnGap = isHorizontal ? 8 : 0;

    const truncate = (text: string, maxW: number): string => {
      if (ctx.measureText(text).width <= maxW) return text;
      let lo = 0;
      let hi = text.length;
      const ellipsis = '…';
      const ellW = ctx.measureText(ellipsis).width;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid)).width + ellW <= maxW) lo = mid;
        else hi = mid - 1;
      }
      return lo === 0 ? ellipsis : text.slice(0, lo) + ellipsis;
    };

    if (isHorizontal) {
      let idx = 0;
      for (let row = 0; row < legendRows; row++) {
        let x = originXLegend;
        for (let col = 0; col < legendCols; col++) {
          const entry = legendEntries[idx++];
          if (!entry) break;
          const isActive = activeBins.includes(entry.key);
          // Not both at once: an active row already reads as picked out, and
          // adding the hover fill on top would just make it noisier.
          const isHover = !isActive && entry.key === hoverBin;
          const swatchX = x;
          const labelX = x + BIN_SWATCH_SIZE + BIN_LABEL_GAP;
          const midY = originYLegend + row * BIN_ROW_H + BIN_ROW_H / 2;
          const swatchY = originYLegend + row * BIN_ROW_H + Math.round((BIN_ROW_H - BIN_SWATCH_SIZE) / 2);
          const labelMaxW = columnWidths[col] - BIN_SWATCH_SIZE - BIN_LABEL_GAP - BIN_COUNT_W;
          if (isHover) {
            ctx.fillStyle = theme.hoverRow;
            ctx.fillRect(x, originYLegend + row * BIN_ROW_H, columnWidths[col], BIN_ROW_H);
          }
          ctx.fillStyle = entry.color;
          ctx.fillRect(swatchX, swatchY, BIN_SWATCH_SIZE, BIN_SWATCH_SIZE);
          ctx.strokeStyle = isActive ? theme.accent : 'rgba(0,0,0,0.25)';
          ctx.lineWidth = isActive ? 2 : 0.75;
          ctx.strokeRect(swatchX, swatchY, BIN_SWATCH_SIZE, BIN_SWATCH_SIZE);
          ctx.fillStyle = isActive ? theme.accent : theme.text;
          ctx.font = isActive ? `bold ${COLORBAR_LABEL_FONT()}` : COLORBAR_LABEL_FONT();
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(truncate(entry.label, labelMaxW), labelX, midY);
          ctx.fillStyle = theme.textMuted;
          ctx.font = COLORBAR_LABEL_FONT();
          ctx.textAlign = 'right';
          ctx.fillText(String(entry.count), x + columnWidths[col] - 2, midY);
          binLegendRows.push({
            bin: entry.key,
            x,
            y: originYLegend + row * BIN_ROW_H,
            w: columnWidths[col],
            h: BIN_ROW_H,
            label: entry.tooltipLabel,
          });
          x += columnWidths[col] + columnGap;
        }
      }
    } else {
      const colW = columnWidths[0];
      const showCount = effectiveLegendPosition !== 'compact';
      const maxLabelW = colW - BIN_SWATCH_SIZE - BIN_LABEL_GAP - (showCount ? BIN_COUNT_W : 0);
      const countX = originXLegend + colW - 2;
      let visibleEntries = legendEntries;
      if (overflow > 0) visibleEntries = legendEntries.slice(0, maxRows - 1);
      let rowY = originYLegend;
      for (const entry of visibleEntries) {
        const isActive = activeBins.includes(entry.key);
        // Same hover treatment as the grid legend above. Both blocks push into
        // `binLegendRows`, so both are hit-testable and both must answer the
        // pointer — the first version only handled the grid one, and this
        // (floating/compact) variant is what most single maps actually render,
        // so the feature looked completely dead when tested.
        const isHover = !isActive && entry.key === hoverBin;
        const swatchX = originXLegend;
        const labelX = originXLegend + BIN_SWATCH_SIZE + BIN_LABEL_GAP;
        const midY = rowY + BIN_ROW_H / 2;
        const swatchY = rowY + Math.round((BIN_ROW_H - BIN_SWATCH_SIZE) / 2);
        // Floating always shows full labels (entry.label is already full when not compact).
        const displayLabel = entry.label;
        if (isHover) {
          ctx.fillStyle = theme.hoverRow;
          ctx.fillRect(originXLegend - 3, rowY, colW + 3, BIN_ROW_H);
        }
        ctx.fillStyle = entry.color;
        ctx.fillRect(swatchX, swatchY, BIN_SWATCH_SIZE, BIN_SWATCH_SIZE);
        ctx.strokeStyle = isActive ? theme.accent : 'rgba(0,0,0,0.25)';
        ctx.lineWidth = isActive ? 2 : 0.75;
        ctx.strokeRect(swatchX, swatchY, BIN_SWATCH_SIZE, BIN_SWATCH_SIZE);
        ctx.fillStyle = isActive ? theme.accent : theme.text;
        ctx.font = isActive ? `bold ${COLORBAR_LABEL_FONT()}` : COLORBAR_LABEL_FONT();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncate(displayLabel, maxLabelW), labelX, midY);
        if (showCount || legendIsFloating) {
          ctx.fillStyle = theme.textMuted;
          ctx.font = COLORBAR_LABEL_FONT();
          ctx.textAlign = 'right';
          ctx.fillText(String(entry.count), countX, midY);
        }
        binLegendRows.push({
          bin: entry.key,
          x: originXLegend,
          y: rowY,
          w: colW,
          h: BIN_ROW_H,
          label: entry.tooltipLabel,
        });
        rowY += BIN_ROW_H;
      }
      if (overflow > 0) {
        ctx.fillStyle = theme.textMuted;
        ctx.font = COLORBAR_LABEL_FONT();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`+ ${overflow} more`, originXLegend + BIN_SWATCH_SIZE + BIN_LABEL_GAP, rowY + BIN_ROW_H / 2);
      }
    }
  }

  if (legendEntries.length > 0) ctx.restore();
}

  // ── Build viewport and hit target ──────────────────────────────────────────
  const viewport: ViewportTransform = { originX, originY, ppm, snapDist };

  // Uniform-grid spatial index over hoverPoints for O(1) hit-testing.
  // Each cell holds the indices of dies whose centre falls in that cell.
  // Cell size = typical die pitch so most queries touch only 1–4 cells —
  // bounded by hitGridDims, so geometry wrong by orders of magnitude yields a
  // coarser grid instead of an impossible allocation (see hitGrid.ts).
  const rectW = view.rectangles[0]?.width  ?? 1;
  const rectH = view.rectangles[0]?.height ?? 1;
  const dieBounds = view.dieBounds;
  // minOf/maxOf, not `minOf(pts.map(…))`: `pts` is one entry per die, and a
  // spread passes one argument per element — V8 throws RangeError above ~131k of
  // them. This is the fallback path taken when `view.dieBounds` is absent, so it
  // would have failed only on a large lot, and only when that field was missing.
  const idxMinX = dieBounds ? dieBounds.minX : (pts.length ? minOf(pts.map(p => p.x)) : 0);
  const idxMinY = dieBounds ? dieBounds.minY : (pts.length ? minOf(pts.map(p => p.y)) : 0);
  const idxMaxX = dieBounds ? dieBounds.maxX : (pts.length ? maxOf(pts.map(p => p.x)) : 1);
  const idxMaxY = dieBounds ? dieBounds.maxY : (pts.length ? maxOf(pts.map(p => p.y)) : 1);
  const { cellW, cellH, nCols, nRows } =
    hitGridDims(idxMaxX - idxMinX, idxMaxY - idxMinY, rectW * 1.5, rectH * 1.5, pts.length);
  const gridCells: number[][] = Array.from({ length: nCols * nRows }, () => []);
  for (let i = 0; i < pts.length; i++) {
    const col = Math.floor((pts[i].x - idxMinX) / cellW);
    const row = Math.floor((pts[i].y - idxMinY) / cellH);
    // A non-finite position has no cell; file it in cell 0 rather than index NaN.
    const ci = Number.isFinite(col) ? Math.max(0, Math.min(nCols - 1, col)) : 0;
    const ri = Number.isFinite(row) ? Math.max(0, Math.min(nRows - 1, row)) : 0;
    gridCells[ri * nCols + ci].push(i);
  }
  function cellsForRadius(mx: number, my: number, r: number): number[] {
    const c0 = Math.max(0, Math.floor((mx - r - idxMinX) / cellW));
    const c1 = Math.min(nCols - 1, Math.floor((mx + r - idxMinX) / cellW));
    const r0 = Math.max(0, Math.floor((my - r - idxMinY) / cellH));
    const r1 = Math.min(nRows - 1, Math.floor((my + r - idxMinY) / cellH));
    const out: number[] = [];
    for (let rr = r0; rr <= r1; rr++)
      for (let cc = c0; cc <= c1; cc++)
        for (const idx of gridCells[rr * nCols + cc]) out.push(idx);
    return out;
  }

  const hitTarget: HitTarget = {
    getDieAtPoint(px: number, py: number): Die | null {
      const mx = (px - originX) / ppm;
      const my = (originY - py) / ppm;

      // Exact rectangle containment using the spatial index.
      const exactRadius = Math.max(rectW, rectH);
      for (const i of cellsForRadius(mx, my, exactRadius)) {
        const r = view.rectangles[i];
        if (r && Math.abs(mx - r.x) <= r.width / 2 && Math.abs(my - r.y) <= r.height / 2) {
          return view.dies[i] ?? null;
        }
      }

      // Nearest-centre fallback for clicks in the kerf gap.
      let bestDie: Die | null = null;
      let bestDist = snapDist * snapDist;
      for (const i of cellsForRadius(mx, my, snapDist)) {
        const dx = pts[i].x - mx;
        const dy = pts[i].y - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist) {
          bestDist = d2;
          bestDie  = view.dies[i] ?? null;
        }
      }
      return bestDie;
    },
  };

  return { hitTarget, viewport, binLegendRows, legendBox };
}

// ── Axis tick rendering ────────────────────────────────────────────────────────

function drawAxisTicks(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  originX: number,
  originY: number,
  ppm: number,
  padding: number,
  axisReserve: number,
  axisLeftReserve: number,
  area: { left: number; right: number; top: number; bottom: number },
  extentMm: { minX: number; maxX: number; minY: number; maxY: number },
  diePitchMm: { x: number; y: number } | undefined,
  gridToScreen: Affine<'grid', 'screen'>,
  rotation: number,
  theme: CanvasTheme,
  compact?: View['compact'],
): void {
  ctx.save();
  ctx.font        = AXIS_TICK_FONT();
  ctx.fillStyle   = theme.text;
  ctx.strokeStyle = theme.axisLine;
  ctx.lineWidth   = 0.5;

  const axisY = area.bottom - axisReserve + padding + 4;
  const axisX = area.left + axisLeftReserve - 4;

  // Convert a display-space mm position to the die grid index for axis labels.
  //
  // Derived by INVERTING the authoritative grid→screen matrix rather than
  // re-deriving the inverse by hand from a summed rotation + XOR'd flip flags.
  // That summary is lossy — rotate→mirror→rotate cannot be collapsed into one
  // angle plus flip booleans, because rotation and mirroring don't commute — so
  // the hand-rolled version silently mislabeled ticks (dies named as their mirror
  // image) whenever a baked wafer orientation, a data-axis flip and an interactive
  // rotation were combined. The matrix inverse is correct for every combination.
  //
  // Screen→grid maps each screen axis back onto whichever grid axis feeds it; for
  // the cardinal rotations exactly one component is non-zero, which is what makes a
  // single-coordinate (per-axis) tick label well defined. Non-cardinal rotations
  // don't separate into independent axes, so ticks fall back to raw mm.
  const screenToGrid = affineInvert(gridToScreen);
  const srcOfScreenX = affineVector(screenToGrid, 1, 0); // which grid axis screen +X reads from
  const srcOfScreenY = affineVector(screenToGrid, 0, 1);
  const CARDINAL = 1e-9;

  /** Resolve one screen axis to (grid pitch, sign), or null when not axis-separable. */
  function axisSource(src: { x: number; y: number }): { pitch: number; sign: number; axis: 'x' | 'y' } | null {
    if (!diePitchMm) return null;
    if (Math.abs(src.y) < CARDINAL && Math.abs(src.x) > CARDINAL) {
      return { pitch: diePitchMm.x, sign: Math.sign(src.x), axis: 'x' };
    }
    if (Math.abs(src.x) < CARDINAL && Math.abs(src.y) > CARDINAL) {
      return { pitch: diePitchMm.y, sign: Math.sign(src.y), axis: 'y' };
    }
    return null;
  }

  // A compact view has no physical positions to invert: its dies sit one pitch apart about the
  // grid centre, and the label of each column or row is the ORIGINAL die coordinate it stands
  // for, read from the layout. Ticks sit on die centres (not on multiples of the pitch, which
  // fall between dies when the count is even), at the start of each group of dies, or at every
  // die once the cells are wide enough to label them all (see `compactTickIndices`).
  function compactTicks(
    src: { pitch: number; sign: number; axis: 'x' | 'y' } | null,
    minGapPx: number,
  ): { mm: number; label: string }[] | null {
    if (!compact || !src) return null;
    const values = src.axis === 'x' ? compact.columns : compact.rows;
    const breaks = src.axis === 'x' ? compact.columnBreaks : compact.rowBreaks;
    const centre = src.axis === 'x' ? compact.centreColumn : compact.centreRow;
    return compactTickIndices(values.length, breaks, src.pitch * ppm, minGapPx)
      .map(k => ({ mm: src.sign * (k - centre) * src.pitch, label: String(values[k]) }));
  }

  const xAxisSrc = axisSource(srcOfScreenX);
  const yAxisSrc = axisSource(srcOfScreenY);

  function dieIndexForDisplayX(mm: number): number {
    if (!xAxisSrc) return mm;
    return Math.round((mm * xAxisSrc.sign) / xAxisSrc.pitch);
  }

  function dieIndexForDisplayY(mm: number): number {
    if (!yAxisSrc) return mm;
    return Math.round((mm * yAxisSrc.sign) / yAxisSrc.pitch);
  }

  // When displaying die indices, snap ticks to whole-die boundaries and pick
  // a step size (in mm) that gives ~one tick per 50px for each axis independently.
  // For mm display, use a single nice step targeting 50px.
  function tickStep(pitchMm: number | undefined): number {
    if (!pitchMm) return niceStep(50 / ppm);
    const diesPer50px = 50 / (pitchMm * ppm);
    const dieStep = Math.max(1, Math.round(diesPer50px));
    return dieStep * pitchMm;
  }

  // Which pitch drives each screen axis — from the same inverse-derived mapping
  // the labels use, so tick spacing and tick labels can never disagree.
  const xPitchMm = xAxisSrc?.pitch;
  const yPitchMm = yAxisSrc?.pitch;

  const tickStepX = tickStep(xPitchMm);
  const tickStepY = tickStep(yPitchMm);

  // X axis (bottom)
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  const xStartMm = Math.ceil(Math.max((area.left - originX) / ppm, extentMm.minX) / tickStepX) * tickStepX;
  const xEndMm   = Math.min((area.right - originX) / ppm, extentMm.maxX);
  // Labels along the bottom need their width; labels down the side only their height.
  const xTicks = compactTicks(xAxisSrc, 36) ?? stepTicks(xStartMm, xEndMm, tickStepX, mm => diePitchMm ? String(dieIndexForDisplayX(mm)) : fmt(mm));
  for (const { mm, label } of xTicks) {
    const sx = originX + mm * ppm;
    if (sx < area.left || sx > area.right) continue;
    ctx.beginPath();
    ctx.moveTo(sx, axisY - AXIS_TICK_LEN);
    ctx.lineTo(sx, axisY);
    ctx.stroke();
    ctx.fillText(label, sx, axisY + 2);
  }

  // Y axis (left) — remember Y is flipped: screen y = originY - mm * ppm
  ctx.textAlign    = 'right';
  ctx.textBaseline = 'middle';
  const yStartMm = Math.ceil(Math.max((originY - (area.bottom - axisReserve)) / ppm, extentMm.minY) / tickStepY) * tickStepY;
  const yEndMm   = Math.min((originY - area.top) / ppm, extentMm.maxY);
  const yTicks = compactTicks(yAxisSrc, 16) ?? stepTicks(yStartMm, yEndMm, tickStepY, mm => diePitchMm ? String(dieIndexForDisplayY(mm)) : fmt(mm));
  for (const { mm, label } of yTicks) {
    const sy = originY - mm * ppm;
    if (sy < area.top || sy > area.bottom - axisReserve) continue;
    ctx.beginPath();
    ctx.moveTo(axisX, sy);
    ctx.lineTo(axisX + AXIS_TICK_LEN, sy);
    ctx.stroke();
    ctx.fillText(label, axisX - 2, sy);
  }

  ctx.restore();
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Ticks at every `step` mm from `start` to `end`, labelled by `labelFor`. */
function stepTicks(start: number, end: number, step: number, labelFor: (mm: number) => string): { mm: number; label: string }[] {
  const ticks: { mm: number; label: string }[] = [];
  for (let mm = start; mm <= end; mm += step) ticks.push({ mm, label: labelFor(mm) });
  return ticks;
}

function logTicks(
  vMin: number, vMax: number,
  cbH: number, minPixels: number, endpointGuard: number,
  logMin: number, logRange: number,
): number[] {
  const ticks: number[] = [];
  const decades = logRange;

  if (decades < 1) {
    // Narrow range (< 1 decade): linear niceStep on actual values, log-positioned.
    const step = niceStep((vMax - vMin) * minPixels / cbH);
    if (step > 0) {
      const first = Math.ceil(vMin / step) * step;
      for (let v = first; v <= vMax + step * 1e-6; v += step) {
        if (v <= vMin || v >= vMax) continue;
        const py = (1 - (Math.log10(v) - logMin) / logRange) * cbH;
        if (py > endpointGuard && py < cbH - endpointGuard) ticks.push(v);
      }
    }
    return ticks;
  }

  // 1–3 decades: 1×, 2×, 5× multiples per decade. >3 decades: decade ticks only.
  const mults     = decades < 3 ? [1, 2, 5] : [1];
  const floorDec  = Math.floor(Math.log10(vMin));
  const ceilDec   = Math.ceil(Math.log10(vMax));

  for (let exp = floorDec; exp <= ceilDec; exp++) {
    for (const m of mults) {
      const v  = m * Math.pow(10, exp);
      if (v <= vMin || v >= vMax) continue;
      const py = (1 - (Math.log10(v) - logMin) / logRange) * cbH;
      if (py > endpointGuard && py < cbH - endpointGuard) ticks.push(v);
    }
  }
  return ticks;
}

export { fmt, fmtColorbarAxis } from '../renderer/fmt.js';

/** Die rectangles, or outline edges, per canvas path — see the fill and outline loops in `drawMapCanvas`. */
export const PATH_SHAPES = 256;

/** Outline segments per rectangle list: a redraw of the same view (hover, resize) reuses them. */
const outlineCache = new WeakMap<readonly ViewRect[], Float64Array>();

/**
 * The union of the rectangles' edges as the fewest straight segments, four
 * numbers each (`x0, y0, x1, y1`): each rectangle contributes its four edges, edges on the
 * same line are sorted, and overlapping or touching ones merge. A die grid's
 * outline becomes a few long lines per row and column instead of four sides per
 * die. Works for any axis-aligned rectangles, gridded or not.
 */
export function outlineSegments(rects: readonly { x: number; y: number; width: number; height: number }[]): Float64Array {
  // Edges on one line, keyed by the line's coordinate. Keys are rounded so the
  // shared edge of two neighbours (computed as one's right and the other's
  // left) lands on the same line despite floating-point noise.
  const key = (v: number) => Math.round(v * 1e6);
  const horizontal = new Map<number, { at: number; spans: number[][] }>();
  const vertical = new Map<number, { at: number; spans: number[][] }>();
  const add = (lines: typeof horizontal, at: number, a: number, b: number) => {
    const k = key(at);
    let line = lines.get(k);
    if (!line) lines.set(k, line = { at, spans: [] });
    line.spans.push([a, b]);
  };
  for (const r of rects) {
    const x0 = r.x - r.width / 2, x1 = r.x + r.width / 2;
    const y0 = r.y - r.height / 2, y1 = r.y + r.height / 2;
    add(horizontal, y0, x0, x1); add(horizontal, y1, x0, x1);
    add(vertical, x0, y0, y1); add(vertical, x1, y0, y1);
  }
  const out: number[] = [];
  const merge = (lines: typeof horizontal, emit: (at: number, a: number, b: number) => void) => {
    for (const { at, spans } of lines.values()) {
      spans.sort((p, q) => p[0] - q[0]);
      let [a, b] = spans[0];
      for (let i = 1; i < spans.length; i++) {
        const [c, d] = spans[i];
        if (key(c) <= key(b)) { if (d > b) b = d; }
        else { emit(at, a, b); a = c; b = d; }
      }
      emit(at, a, b);
    }
  };
  merge(horizontal, (y, a, b) => out.push(a, y, b, y));
  merge(vertical, (x, a, b) => out.push(x, a, x, b));
  return Float64Array.from(out);
}
