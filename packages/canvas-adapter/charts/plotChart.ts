// The plot builder's chart: draws a `ResolvedPlot` (stats/plotData.ts) as a card.
//
// One card, redrawn in place as the plot changes, so the editor can show every edit as it is made. It knows
// nothing about tests or test numbers: the resolver has already turned the saved recipe into points, bins and
// axes, so this is only drawing (scatter and histogram; the other marks arrive with phase 3). What it shares
// with the Insights scatter it takes from the same helpers: the card, the tick fitting, the SI axis formatting,
// the legend chip, and the pointer (`pointInteractions.ts`: tooltip, click-to-open, drag-to-select).
//
// Every plot states its population under the title (`plotFootnote`), and says why it is empty rather than
// drawing nothing.

import { COLUMN_OPTIONS, columnKeyChoice } from './cardColumns.js';
import { escHtml, maxOf, minOf } from '../../core/utils.js';
import { fiveNumberSummary, normalQuantile, sampleVariance } from '../../stats/math.js';
import { CONTROL_RULE_TEXT } from '../../stats/control.js';
import { PAT_VERDICT_LABEL } from '../../stats/pat.js';
import { fmt, fmtPlainNumber } from '../../renderer/fmt.js';
import { fitTicks } from '../../renderer/axisTicks.js';
import { timeTicks, formatDay } from '../../renderer/timeAxis.js';
import { WAFER_WORDS, counted, isWaferWords, type PlotWords } from '../../stats/plotWords.js';
import { PASS_FAIL_LABEL, axisValues, binOfLabel, plotFootnote, plotGuideSections, plotOpensBins, plotTestNumber, plotTitle, probabilityPosition, type PassFailCells, type PlotPoint, type PlotUnit, type ResolvedAxis, type ResolvedPlot } from '../../stats/plotData.js';
import type { PlotSpec } from '../../stats/plotSpec.js';
import { SPACE, LEADING, RADIUS, fontPx, FONT, CLR, controlStyle, markNoPrint, type SaveTextHandler } from '../toolbar.js';
import { exportCsv } from '../tableExport.js';
import { tableToTsv } from '../../core/tableCsv.js';
import { plotTable } from '../../stats/plotTable.js';
import {
  cardShell, chartCanvasOf, appendGuideCites, observeResize, observeDrawing, onRepaint, makeTooltip, attachChartTip, chartFillHeight, canvasRoom, setCardFill, applyCanvasFlow, prepareCanvas, positionChartTooltip,
  resolveChartCanvasColors, quietOf, makeAxisFormat, horizontalTickSpacing, VERTICAL_TICK_SPACING_PX, makeSeriesLegendItem,
  renderEmptyState, isExpandedCard, makeLabeledSelect, fillTextOnHalo, limitLines, limitExtent, stackLabelRows, placeClearOf, type LabelBox, strokeLimitLine, drawOffAxisLimits, limitLabelPlacement, shouldIncludeLimitsByDefault,
  WAFER_MENU_HINT, type CardChrome, type CardMenuRow, type LimitLine, type SaveImageHandler, type SeriesLegendItem, type WaferContextMenuHandler,
} from './chartShell.js';
import { guideCitesText } from '../../stats/guideSections.js';
import { categorical, quantityColor, QUANTITY_MIX } from './palette.js';
import { passFailFillsFor } from '../../renderer/dataColors.js';
import { mixCssColors } from '../../renderer/colorMap.js';
import { NO_DATA_FILL } from '../../renderer/colorMap.js';
import type { BinColors } from '../../renderer/binColors.js';
import { darkTextOnColor, plotGradient, ratingKeyTicks, scaleT, shortfallBarColor, type ReaderColors } from './divergingScale.js';
import { shortfallStep } from '../../stats/presentation.js';
import { wirePointInteractions, type DrawnPoint } from './pointInteractions.js';
import { plotAbout } from './cardAbout.js';

/** The plot area's left and top margins. A horizontal box or bar plot widens the left for its category labels (and the
 *  top for a pareto's share axis), per draw: see `renderPlotChart`'s own `LEFT` and `TOP`. */
const LEFT_DEFAULT = 64;
const RIGHT = 16;
const TOP_DEFAULT = 12;
const BOTTOM = 52;
/**
 * The narrowest a category's slot is drawn in a horizontal plot, per bar it holds. The card is the size of any other;
 * rows that do not fit it at this height scroll inside it, under a fixed value axis, so a pass rate of two thousand
 * tests is a card of the usual size, never one as tall as all its rows (which a canvas could not even hold) that would
 * stretch every card beside it. Expanded, the rows take the window's height and scroll beyond that.
 */
const ACROSS_SLOT_PER_MARK = 16;
/** Up: the narrowest a category is drawn before the chart scrolls instead (a mark is at least this wide, and a slot a little more). */
const UP_SLOT_PER_MARK = 8;
const UP_SLOT_MIN = 12;
/** The band at the foot of a scrolling chart that holds its scroll bar, px. */
const UP_SCROLL_BAND = 14;
/** The tallest a picture of a chart's rows is drawn (CSS pixels): every row, unless there are more than a canvas can hold. */
const PICTURE_ROWS_MAX = 8000;
/** The tallest a plot's colour legend is in the grid, about three lines of chips; more scroll. */
const LEGEND_GRID_MAX = 92;
const HISTOGRAM_BINS = 16;
const SAMPLE_LIMIT = 5000;
/** A probability curve draws at most this many points of a group, every point of its two tails among them. */
const PROBABILITY_POINTS = 1500;
const PROBABILITY_TAIL = 100;
/** The shares a normal-probability axis is labelled at, as far into the tails as the data reaches. */
const PROBABILITY_TICKS = [0.0001, 0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99, 0.999, 0.9999];
/** "0.01%", "5%", "99.9%": a share as its percentage, with no trailing zeros. */
const percentLabel = (p: number): string => `${+(p * 100).toPrecision(4)}%`;

/**
 * @internal Where each colour group's mark sits within its category, as fractions of the category's slot. Only the
 * groups with a value in that category take a place, centred, so a category that one group fills (a ring coloured by
 * ring, a wafer coloured by its split) gets one full-width mark rather than a sliver in a row of empty places. Every
 * mark has the same width, the width the fullest category needs, so marks compare across categories.
 * `present[c]` lists the groups with a value in category c, in legend order.
 */
export function categoryLayout(present: ReadonlyArray<readonly number[]>): {
  width: number;
  /** The left edge of group g's mark in category c, or undefined when g has none there. */
  left: (c: number, g: number) => number | undefined;
  /** The group whose mark covers fraction f of category c's slot, or undefined. */
  groupAt: (c: number, f: number) => number | undefined;
} {
  const BAND = 0.8;
  const width = BAND / Math.max(1, ...present.map(p => p.length));
  const start = (c: number) => (1 - present[c].length * width) / 2;
  return {
    width,
    left: (c, g) => { const i = present[c].indexOf(g); return i < 0 ? undefined : start(c) + i * width; },
    groupAt: (c, f) => { const i = Math.floor((f - start(c)) / width); return i >= 0 && i < present[c].length ? present[c][i] : undefined; },
  };
}

/**
 * The indices of a sorted group a probability curve draws: all of them up to `PROBABILITY_POINTS`, else every one of
 * the first and last `PROBABILITY_TAIL` (the tails are what the plot is read for) and evenly spaced ones between.
 */
function probabilitySample(n: number): number[] {
  if (n <= PROBABILITY_POINTS) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < PROBABILITY_TAIL; i++) out.push(i);
  const mid = PROBABILITY_POINTS - 2 * PROBABILITY_TAIL, span = n - 2 * PROBABILITY_TAIL;
  for (let j = 0; j < mid; j++) out.push(PROBABILITY_TAIL + Math.floor((j * span) / mid));
  for (let i = n - PROBABILITY_TAIL; i < n; i++) out.push(i);
  return out;
}

/** What a wafer opened from a plot is shown on: the plot's test, or its bins for a plot of yield or bins. */
const openOn = (spec: PlotSpec): [number | undefined, 'bins' | undefined] => [plotTestNumber(spec), plotOpensBins(spec) ? 'bins' : undefined];

export interface PlotChartOptions {
  ownerDocument?: Document;
  /**
   * @internal Which of the card's chrome to draw (all of it when absent): the title, the ⋯ menu, the expand button, the
   * border and padding (`frame`), the statement line under the title (`footnote`) and the colour legend (`legend`). With
   * this set, the row for a host's own buttons is left out too.
   */
  chrome?: CardChrome & { footnote?: boolean; legend?: boolean };
  onSaveImage?: SaveImageHandler;
  /** Where the card's Save data as CSV goes (the host's save dialog); absent = the browser's download. */
  onSaveText?: SaveTextHandler;
  /** The label of the wafer an item index names, for tooltips. */
  waferLabel: (item: number) => string;
  /** The maps' bin colours: a plot coloured by hard or soft bin draws each bin in its map colour. */
  binColors?: BinColors;
  /** The bin colours as they are now, read when the reader's colours change so a repaint draws with the new ones. */
  getBinColors?: () => BinColors | undefined;
  /** The reader's colour preferences (the map's value gradient and Reverse): a measured value takes that gradient. */
  readerColors?: ReaderColors;
  /** Right-click a mark that is one wafer (a wafer's bar or box, a point per wafer): that wafer's menu, as on the maps. */
  onWaferMenu?: WaferContextMenuHandler;
  /**
   * Click a point: open its wafer, on `testNumber` (the plot's own measurement) when it has one, or on its bins (`view`)
   * for a plot of yield or bins (stats/plotData.ts says which). Omit where there is no wafer to open.
   */
  onOpenWafer?: (item: number, testNumber?: number, view?: 'bins') => void;
  /** What a click on a bar or box that is not one wafer (or on a line's point) does, in the reader's words. Default `chart
   *  or tabulate what it counts`. Read at each draw. */
  selectActionLabel?: string;
  /** What a drag across a line chart selects, in the reader's words ("wafers"). Default `a run of points`. */
  selectRangeLabel?: string;
  /** Said after the title, to tell two charts of the same kind apart ("Yield by split · Ring 4"). */
  titleNote?: string;
  /** The statement of what the chart shows (its wafers and dies, how it counts) goes in the card's About this chart line
   *  instead of above the chart: for a card that leads with one sentence of its own. */
  footnoteInAbout?: boolean;
  /** What a click on a point does, in the reader's words. Default `open this wafer`. */
  openActionLabel?: string;
  /** Drag a rectangle over a scatter: the dies inside it, the pointer position and the canvas to anchor a menu on. */
  onSelectPoints?: (points: PlotPoint[], at: { x: number; y: number }, anchor: HTMLElement, info?: SelectInfo) => void;
  /**
   * @internal One panel of a faceted plot: headed by its value, smaller, and without the statement and legend, which
   * the grid above it carries for every panel. Its Save as PNG is the grid's.
   */
  panel?: { title: string };
  /**
   * @internal The element whose height the card is to show inside, when it can (the editor's window): the plot is drawn
   * shorter than its usual height, down to `FIT_MIN_HEIGHT`, so that its axis title shows without scrolling.
   */
  fitIn?: HTMLElement;
}

/** What a click on a box or bar picked, besides its units: the category (and colour) it stands for. */
export interface SelectInfo {
  category?: string; group?: string;
  /** The category's test, when the categories are a set's tests. */
  test?: number;
  /** A histogram bar's range of values. */
  range?: { lo: number; hi: number };
  /** A heatmap cell: its row and column. */
  cell?: { row: string; column: string };
  /** The mark in words, as its axis and legend name it ("Split TT", "Split TT and Hard bin 2"), for the population's name. */
  what?: string;
  /** The mark counts the passing or the failing dies of its wafers (Passing dies, Failing dies): only those are its dies. */
  counts?: 'pass' | 'fail';
}

export interface PlotChartHandle {
  card: HTMLElement;
  /** The row under the title, for the host's own buttons (Edit, Duplicate, Delete). */
  actions: HTMLElement;
  /** Draw `resolved`, replacing whatever was shown. */
  setPlot(resolved: ResolvedPlot): void;
  /** Rows of the host's own in the card's ⋯ menu (Edit as plot). Read each time the menu opens. */
  setMenuRows(read: () => CardMenuRow[]): void;
  /** @internal Show only these colour groups (all when empty): a faceted plot's legend filters every panel. */
  setActiveGroups(groups: ReadonlySet<number>): void;
  destroy(): void;
}

/**
 * A value as a heatmap cell or its colour bar shows it: a count as a whole number, a value with no unit (a z-score, a
 * share) to two decimals, anything else in its unit's own scaling.
 */
function cellText(v: number, unit: string | undefined, integer: boolean | undefined): string {
  if (integer) return Math.round(v).toLocaleString('en-GB');
  // A value that rounds to zero is zero, whichever side it came from.
  if (!unit) return `${v <= -0.005 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
  return fmt(v, unit);
}


/**
 * The two ends of a colour key, as the card and its saved image print them. A heatmap's ends read as its cells do. A
 * rating's key runs from 0% to 100%, so its ends read "0%" and "100%".
 */
function colorKeyEnds(scale: NonNullable<ResolvedPlot['colorScale']>, heatmap: boolean): { lo: string; hi: string; mid?: string } {
  // A position in the limits is named by what its ends mean, not by their numbers.
  if (scale.limits) return { lo: 'Low limit', mid: 'Centre', hi: 'High limit' };
  const text = (v: number) => (heatmap ? cellText(v, scale.unit, scale.integer) : fmt(v, scale.unit));
  return { lo: text(scale.lo), hi: text(scale.hi) };
}

/** The narrowest a panel of a faceted plot is laid out: the grid fits as many across as this allows. */
const PANEL_MIN_PX = 260;

/**
 * One image of a grid of panels, as laid out on screen: each panel's canvas at its place, its title above it. What a
 * faceted plot's Save as PNG saves, so the file shows every panel, not the first.
 */
function composePanels(grid: HTMLElement): HTMLCanvasElement | null {
  const cards = [...grid.querySelectorAll<HTMLElement>('[data-wmap-plot-panel]')];
  const first = cards[0]?.querySelector('canvas');
  if (!first) return null;
  const dpr = first.width / Math.max(1, first.getBoundingClientRect().width) || 1;
  const box = grid.getBoundingClientRect();
  const out = grid.ownerDocument.createElement('canvas');
  out.width = Math.ceil(box.width * dpr); out.height = Math.ceil(box.height * dpr);
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  const style = getComputedStyle(grid);
  ctx.fillStyle = style.backgroundColor && style.backgroundColor !== 'rgba(0, 0, 0, 0)' ? style.backgroundColor : '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  for (const c of cards) {
    const cv = c.querySelector('canvas');
    const title = c.dataset.wmapChartTitle ?? '';
    const r = (cv ?? c).getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    ctx.fillStyle = getComputedStyle(c).color || '#333';
    ctx.font = `600 ${Math.round(13 * dpr)}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(title, (cr.left - box.left + 8) * dpr, (cr.top - box.top + 6) * dpr);
    if (cv) ctx.drawImage(cv, (r.left - box.left) * dpr, (r.top - box.top) * dpr, r.width * dpr, r.height * dpr);
  }
  return out;
}

interface Scale {
  lo: number;
  hi: number;
  log: boolean;
  reverse: boolean;
  /** Position along the axis, 0 at the start edge to 1 at the end edge, reversal applied. */
  frac(v: number): number;
}

/**
 * The values an axis is fitted to: its own, plus a faceted plot's range over every panel (`ResolvedAxis.extent`), so
 * each panel's axis, its limit lines included, comes out the same.
 */
const spanOf = (values: number[], axis: ResolvedAxis): number[] => (axis.extent ? [...values, ...axis.extent] : values);

/** The foot of a log axis that bars stand on: the power of ten below the smallest value, so every bar has a length. */
const logFoot = (smallest: number): number => 10 ** (Math.ceil(Math.log10(smallest)) - 1);

function makeScale(values: readonly number[], axis: ResolvedAxis, opts: { floorAtZero?: boolean } = {}): Scale {
  const log = axis.scale === 'log';
  // A log axis has no place for zero or less, so the zero that bars are measured from is left out of its span.
  const spanned = log ? values.filter(v => v > 0) : values;
  let lo = spanned.length ? minOf(spanned) : log ? 1 : 0;
  let hi = spanned.length ? maxOf(spanned) : log ? 10 : 1;
  if (log) { lo = Math.log10(opts.floorAtZero ? logFoot(lo) : lo); hi = Math.log10(hi); }
  const pad = (hi - lo) * 0.05 || (log ? 0.5 : 1);
  // Bars stand on the axis itself, not a point a little way above its bottom edge: on zero, or on a log axis on its foot.
  const floored = opts.floorAtZero && (log || lo >= 0);
  lo = floored ? (log ? lo : 0) : lo - pad;
  hi += pad;
  const set = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? undefined : log ? (v > 0 ? Math.log10(v) : undefined) : v);
  const userLo = set(axis.min), userHi = set(axis.max);
  if (userLo !== undefined) lo = userLo;
  if (userHi !== undefined) hi = userHi;
  if (!(hi > lo)) hi = lo + 1;
  const span = hi - lo;
  const reverse = !!axis.reverse;
  const frac = (v: number): number => {
    const t = ((log ? Math.log10(Math.max(v, Number.MIN_VALUE)) : v) - lo) / span;
    return reverse ? 1 - t : t;
  };
  // `lo`/`hi` are reported in data units so ticks and labels never see the transform.
  return { lo: log ? 10 ** lo : lo, hi: log ? 10 ** hi : hi, log, reverse, frac };
}

/**
 * Tick values for a log axis. Over ten times or more they are decades, with 2 and 5 between them when that is
 * still sparse. Over a narrower range decades would leave one tick or none, so the ticks are the round values of a
 * linear axis (0.9, 1.0, 1.1…), placed by the log scale: the spacing shows it is logarithmic, the labels stay readable.
 */
/** An X value as a reader names it: on a wafer-order axis, the wafer. */
function xValueText(axis: ResolvedAxis, v: number): string {
  return axis.names?.[Math.round(v) - 1] ?? fmtAxisValue(axis, v);
}

/** A value on an axis, as its tooltip and its labels write it: a date as a date, a plain quantity with separators. */
function fmtAxisValue(axis: ResolvedAxis, v: number): string {
  return axis.time ? formatDay(v) : axis.plainNumbers ? fmtPlainNumber(v) : fmt(v, axis.unit);
}

function logTicks(lo: number, hi: number, lengthPx: number, minSpacing: (step: number, ticks: number[]) => number): { ticks: number[]; step: number } {
  if (hi / lo < 10) return fitTicks(lo, hi, lengthPx, minSpacing);
  const first = Math.floor(Math.log10(lo)), last = Math.ceil(Math.log10(hi));
  const within = (mantissas: number[]) => {
    const out: number[] = [];
    for (let e = first; e <= last; e++) for (const m of mantissas) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
    return out;
  };
  const decades = within([1]);
  const ticks = decades.length >= 4 ? decades : within([1, 2, 5]);
  return { ticks, step: 0 };
}

/** The least a plot's usual height is, and the least it is shortened to so that it shows whole. */
const FIT_MIN_HEIGHT = 220;

export function renderPlotChart(options: PlotChartOptions): PlotChartHandle {
  const doc = options.ownerDocument ?? document;
  // A panel is saved as part of its grid, so it offers no PNG of its own.
  const { card, heading, body, controlsRow, setPngDecor, setPngCanvas, setAbout, setCardId, setMenuRows: setShellMenuRows } = cardShell(options.panel?.title ?? 'Chart', options.onSaveImage, doc, { png: !options.panel, chrome: options.chrome });
  if (options.chrome) controlsRow.style.display = 'none';
  if (options.panel) card.dataset.wmapPlotPanel = '1';
  /** A faceted plot's panels, each its own chart. */
  let panels: PlotChartHandle[] = [];
  card.dataset.wmapPlotCard = '1';
  const tooltip = makeTooltip(card);

  let resolved: ResolvedPlot | undefined;
  let hostMenuRows: () => CardMenuRow[] = () => [];
  /** Save data as CSV and Copy data: the numbers behind what is drawn (stats/plotTable.ts). */
  const dataRows = (): CardMenuRow[] => {
    const t = resolved && (resolved.marks || resolved.facets?.length) ? plotTable(resolved, options.waferLabel) : undefined;
    if (!t) return [];
    return [
      { label: 'Save data as CSV', onClick: () => { void exportCsv(t.columns, t.rows, `${t.name}.csv`, options.onSaveText); } },
      { label: 'Copy data', onClick: () => { void doc.defaultView?.navigator.clipboard?.writeText(tableToTsv(t.columns, t.rows)); } },
    ];
  };
  setShellMenuRows(() => [...dataRows(), ...hostMenuRows()]);
  let canvas: HTMLCanvasElement | undefined;
  let legend: HTMLElement | undefined;
  /** Everything above the canvas (the statement of what it shows, notes, the colour key): the canvas starts below it. */
  let above: HTMLElement | undefined;
  let pointer: { destroy: () => void } | undefined;
  /** A faceted plot's columns: undefined fits as many panels as the width holds; a count (1 to 5) divides the width that many ways. */
  let panelColumns: number | undefined;
  let stopPanelKeys: (() => void) | undefined;
  /** Whether the pointer is over this card, so the number keys mean this plot's panels (see `panelKeys`). */
  let pointerOver = false;
  card.addEventListener('pointerenter', () => { pointerOver = true; if (card.dataset.wmapPlotPanelsOwner) card.dataset.wmapPanelsHover = '1'; });
  card.addEventListener('pointerleave', () => { pointerOver = false; delete card.dataset.wmapPanelsHover; });
  let chips: SeriesLegendItem[] = [];
  const active = new Set<number>();          // legend filter: group indexes, empty = all
  const selected = new Set<PlotPoint>();
  let hovered: PlotPoint | null = null;
  let hoveredBin = -1;
  let drawn: Array<DrawnPoint<PlotPoint>> = [];
  let geometry: { x: Scale; y: Scale; plotW: number; plotH: number } | undefined;
  /**
   * A zoom into the plot, per axis in data units: set by Ctrl+wheel, Shift+drag or the keys, moved by a sideways wheel,
   * dropped by Reset zoom, Esc, a double click or a new plot. A view only: the plot, its data and its table are unchanged.
   */
  let zoom: { x?: [number, number]; y?: [number, number] } = {};
  /** What each axis spans with no zoom, noted at each draw without one: the range a zoom stays within. */
  const full: { x?: [number, number]; y?: [number, number] } = {};
  let zoomBtn: HTMLButtonElement | undefined;
  /** An axis as the plot draws it now: its range is the zoom's, when there is one. */
  const zoomAxis = (role: 'x' | 'y', axis: ResolvedAxis): ResolvedAxis => (zoom[role] ? { ...axis, min: zoom[role]![0], max: zoom[role]![1] } : axis);
  /** `heights`: what each bar is drawn to, its count or (`histNorm: 'percent'`) its share of its colour in percent. */
  let histogram: { edges: number[]; counts: number[][]; heights: number[][]; maxCount: number;
    /** Each colour's mean and standard deviation, when the plot draws normal curves and the colour has spread. */
    normal: Array<{ mean: number; sd: number } | undefined> } | undefined;
  /** Where the cells of a box or bar plot were drawn, for hover and click. */
  let cat: { slotW: number; n: number; /** The length of the category axis. */ plotW: number; layout: ReturnType<typeof categoryLayout>;
    /** Categories down the left (`orientation: 'horizontal'`). */
    across?: boolean;
    /** How far the rows are scrolled, and how much of the category axis is in view, in pixels. */
    offset: number; view: number;
    /** A stacked bar's segments per category, as canvas pixels along the value axis, for hover and click. */
    stacks?: Array<Array<{ g: number; p0: number; p1: number }>> } | undefined;
  let hoveredCell: { g: number; c: number } | null = null;
  /** How far a horizontal plot's rows are scrolled, and the scrollbar that moves them (`ACROSS_ROWS_MAX`). */
  let rowScroll = 0;
  /** Drawing the picture of a chart whose rows scroll: every row, the canvas as tall as they are (`pictureCanvas`). */
  let pictureAllRows = false;
  let rowBar: HTMLDivElement | undefined;
  /** The colour legend's chips, capped at `LEGEND_GRID_MAX` in the grid. */
  let chipLegend: HTMLElement | undefined;
  const hasFacets = () => !!resolved?.facets;
  /** Where the points of a line plot were drawn: the x position of each distinct x, for hover. */
  let lineX: number[] = [];
  let hoveredLine = -1;
  /** A probability curve's drawn points, made once per plot: hover and selection know a point by its object. */
  let probabilityPoints = new Map<number, PlotPoint>();

  /** Where this draw's limit labels are, so a label on one axis does not land on one on the other. Reset by `drawFrame`. */
  let limitLabelBoxes: LabelBox[] = [];
  let bottomMargin = BOTTOM;
  // Margins of this draw: the defaults, unless a horizontal box or bar plot needs room for its labels (set in `draw`).
  let LEFT = LEFT_DEFAULT, TOP = TOP_DEFAULT;
  /** A PAT verdict has a colour that says what it is (outliers and fails take the rating scale's bad side); any other value takes the palette's. */
  const verdictColour = (label: string): string | undefined => {
    const dc = options.readerColors?.dataColors;
    // Pass / fail takes the scheme's pass/fail display colours, as a value map's pass/fail display does.
    const colour = resolved?.spec.fields?.color;
    if (colour && 'builtin' in colour && colour.builtin === 'passFail') {
      const fills = passFailFillsFor(dc);
      return label === PASS_FAIL_LABEL.pass ? fills.pass : label === PASS_FAIL_LABEL.fail ? fills.failHigh : NO_DATA_FILL;
    }
    return label === PAT_VERDICT_LABEL.outlier ? shortfallBarColor(1, undefined, dc) : label === PAT_VERDICT_LABEL.fails ? shortfallBarColor(3, undefined, dc) : undefined;
  };
  /** The words the plot on screen is said in. */
  const wordsNow = (): PlotWords => resolved?.words ?? WAFER_WORDS;
  /** What the units of the plot on screen are called: its items at item level, its rows otherwise. */
  const unitMany = (level: 'die' | 'wafer'): string => (level === 'die' ? (wordsNow().item ?? WAFER_WORDS.item!).many : wordsNow().row.many);
  /** A count of marks' units in words: "1 wafer", "217 dies". */
  const unitCount = (n: number, level: 'die' | 'wafer'): string => counted(n, level === 'die' ? wordsNow().item ?? WAFER_WORDS.item! : wordsNow().row);
  const openThis = (): string => options.openActionLabel ?? `open this ${wordsNow().row.one}`;
  /** The pale quantity colour on the card's ground, worked out once for each draw: `colorOf` is asked for it once per mark. */
  let paleQuantity: string | undefined;
  const colorOf = (g: number): string => {
    const label = resolved?.groups[g] ?? '';
    if (resolved?.colorBins && options.binColors) {
      const bin = binOfLabel(label, wordsNow());
      return bin === undefined ? NO_DATA_FILL : (resolved.colorBins === 'hard' ? options.binColors.hard : options.binColors.soft).get(bin) ?? NO_DATA_FILL;
    }
    // One series with no colour: an amount, not an identity, in the pale quantity colour.
    const single = resolved && resolved.groups.length <= 1 && !resolved.colorLabel && !resolved.colorBins;
    if (single) return (paleQuantity ??= mixCssColors(resolveChartCanvasColors(card).bg, quantityColor(options.readerColors?.dataColors), QUANTITY_MIX / 100) ?? quantityColor(options.readerColors?.dataColors));
    return verdictColour(label) ?? resolved?.groupColorOwn?.[g] ?? categorical(resolved?.groupColorIndex?.[g] ?? g, options.readerColors?.dataColors);
  };
  const groupLabel = (g: number): string => resolved?.groups[g] || '';

  /**
   * A bar's own colour when the plot colours its bars (`colorBars`), for a theme: by its value on the plot's colour key, or,
   * for a yield short of its reference (`shortfallFrom`), one of three strengths of the attention colour.
   * Undefined keeps the bar's group colour (a bar that is not short, or no such setting).
   */
  const barColouring = (theme: { bg: string; text: string }): ((v: number, dies: number) => string | undefined) | undefined => {
    const r = resolved;
    if (!r || r.marks?.type !== 'bar' || ('stack' in r.marks && r.marks.stack)) return undefined;
    const quiet = { card: theme.bg, text: theme.text };
    if (r.shortfallFrom !== undefined) {
      const from = r.shortfallFrom;
      return (v, dies) => { const step = shortfallStep(v - from, { reference: from, dies }); return step ? shortfallBarColor(step, quiet, options.readerColors?.dataColors) : undefined; };
    }
    const scale = r.colorScale;
    if (r.spec.colorBars !== 'value' || !scale) return undefined;
    const gradient = plotGradient(r.spec.colorGradient, r.spec.colorReverse, scale.diverging, scale.rating, quiet, scale.counts, options.readerColors);
    return v => gradient(scaleT(scale, v));
  };

  /** The chart's size: as wide as the card, and the usual height for that width, whatever it holds (more scrolls). */
  function dims(): { w: number; h: number; plotW: number; plotH: number } {
    const w = body.clientWidth;
    const extra = bottomMargin - BOTTOM;
    let gridH = (options.panel ? Math.max(170, Math.min(280, w * 0.72)) : Math.max(FIT_MIN_HEIGHT, Math.min(420, w * 0.62))) + extra;
    // Expanded, the card is in a box of its own and fills that.
    const room = options.fitIn && !isExpandedCard(card) ? canvasRoom(options.fitIn, card, body, canvas!) : undefined;
    if (room !== undefined) gridH = Math.max(FIT_MIN_HEIGHT + extra, Math.min(gridH, room));
    const h = chartFillHeight(card, body, canvas!, gridH);
    return { w, h, plotW: Math.max(10, w - LEFT - RIGHT), plotH: Math.max(10, h - TOP - bottomMargin) };
  }

  /** The limit lines of the test an axis measures, as the plot's `limits` setting asks for them. */
  const linesOf = (axis: ResolvedAxis | undefined): LimitLine[] => {
    // The reader's own reference lines and bands, as values (a median or mean is worked out by the resolver): a band is
    // its two edges, shaded from the lower.
    const refs = (axis?.references ?? []).flatMap((r): LimitLine[] => r.to === undefined
      ? [{ value: r.at, kind: 'ref', end: 'lo', label: r.label ?? '' }]
      : [{ value: r.at, kind: 'ref', end: 'lo', label: r.label ?? '', bandTo: r.to }, { value: r.to, kind: 'ref', end: 'hi', label: r.label ?? '' }]);
    return [...limitLines(axis?.limits, resolved?.spec.limits ?? 'both'), ...refs].filter(l => axis?.scale !== 'log' || l.value > 0);
  };

  /**
   * The values an axis is fitted to: the data's (only those inside a clipped axis's range, and its ends), with the limits
   * added when the plot asks (`includeLimits`) or, by default, when that keeps the data a third of the axis: the rule
   * the Insights charts use.
   */
  const withLimits = (values: number[], lines: readonly LimitLine[], axis?: ResolvedAxis): number[] => {
    const c = axis?.clip;
    const data = c ? [...values.filter(v => v >= c.lo && v <= c.hi), c.lo, c.hi] : values;
    const finite = data.filter(Number.isFinite);
    if (!lines.length || finite.length === 0) return data;
    const { lo, hi } = limitExtent(lines);
    const include = (axis ? resolved?.spec.axes?.[axis === resolved?.x ? 'x' : 'y']?.includeLimits : undefined) ?? shouldIncludeLimitsByDefault(minOf(finite), maxOf(finite), lo, hi);
    return include ? [...data, ...lines.map(l => l.value)] : data;
  };

  /** Keep the marks inside the plot area while an axis is clipped: what lies beyond is counted in the footnote, not drawn. */
  let clipped: CanvasRenderingContext2D | undefined;
  /** Clips to the plot area when an axis is clipped, or `always` (rows scrolled past the plot's edges). */
  function clipMarks(ctx: CanvasRenderingContext2D, plotW: number, plotH: number, always = false): () => void {
    if (!always && !resolved?.x?.clip && !resolved?.y?.clip && !zoom.x && !zoom.y) return () => {};
    ctx.save();
    ctx.beginPath(); ctx.rect(LEFT, TOP, plotW, plotH); ctx.clip();
    clipped = ctx;
    return unclipMarks;
  }
  /** Ends `clipMarks`; `draw` calls it after every chart, so a clip never outlives the draw that set it. */
  function unclipMarks(): void { clipped?.restore(); clipped = undefined; }

  /**
   * The limit lines of the test on one axis, drawn under the marks: dashed, short for test limits and long for spec, each
   * labelled with its value. A limit outside the axis range gets an edge marker, so "off the plot" never reads as "no limit".
   */
  /**
   * `labelsOnTop`: draw the lines now and return the drawing of their labels, for after the marks, on a halo of the
   * background, so a bar drawn later cannot cover a label that had to move off its line.
   */
  function drawLimits(ctx: CanvasRenderingContext2D, color: string, plotW: number, plotH: number,
    scale: Scale, lines: readonly LimitLine[], axis: ResolvedAxis, orient: 'x' | 'y', labelsOnTop?: { halo: string }): () => void {
    const later: Array<() => void> = [];
    if (lines.length === 0) return () => {};
    const inside = lines.filter(l => l.value >= scale.lo && l.value <= scale.hi);
    const off = lines.filter(l => !inside.includes(l)).map(l => ({ value: l.value, label: l.label, side: (l.value < scale.lo ? 'lo' : 'hi') as 'lo' | 'hi' }));
    ctx.save();
    ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    const text = (l: LimitLine) => `${l.label} ${fmt(l.value, axis.unit)}`.trim();
    const rowH = fontPx(-1) + 2;
    // A reference band: shaded between its edges (clipped to the plot), under the lines.
    for (const l of lines) {
      if (l.bandTo === undefined) continue;
      const a = scale.frac(Math.min(l.value, l.bandTo)), b = scale.frac(Math.max(l.value, l.bandTo));
      const f0 = Math.max(0, Math.min(a, b)), f1 = Math.min(1, Math.max(a, b));
      if (f1 <= f0) continue;
      ctx.save(); ctx.globalAlpha = 0.1; ctx.fillStyle = color;
      if (orient === 'y') ctx.fillRect(LEFT, TOP + (1 - f1) * plotH, plotW, (f1 - f0) * plotH);
      else ctx.fillRect(LEFT + f0 * plotW, TOP, (f1 - f0) * plotW, plotH);
      ctx.restore();
    }
    if (orient === 'y') {
      const placed = inside.map(l => { const y = TOP + (1 - scale.frac(l.value)) * plotH; return { l, y, start: y - 6 - rowH / 2, end: y - 6 + rowH / 2 }; });
      const rows = stackLabelRows(placed, 1);
      const colW = placed.length ? maxOf(placed.map(p => ctx.measureText(text(p.l)).width)) + 8 : 0;
      placed.forEach(({ l, y }, k) => {
        ctx.globalAlpha = 0.7;
        strokeLimitLine(ctx, l, color, LEFT, y, LEFT + plotW, y);
        ctx.globalAlpha = 1;
        ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        const tx = LEFT + 3 + rows[k] * colW;
        // The label sits above its line; if that is where an X-axis limit label already is, it goes below the line's top.
        const box = placeClearOf(limitLabelBoxes, { x0: tx, x1: tx + ctx.measureText(text(l)).width, y0: y - 4 - rowH + 2, y1: y - 4 + 2 }, rowH);
        if (!labelsOnTop) { ctx.fillText(text(l), tx, box.y1 - 2); return; }
        later.push(() => {
          ctx.save();
          ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
          ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
          fillTextOnHalo(ctx, text(l), tx, box.y1 - 2, labelsOnTop.halo);
          ctx.restore();
        });
      });
    } else {
      const placed = inside.map(l => {
        const x = LEFT + scale.frac(l.value) * plotW;
        const full = text(l);
        const word = l.label.split(/\s+/)[0];
        const value = fmt(l.value, axis.unit);
        const variants = word && word !== l.label ? [full, `${word} ${value}`, word] : [full];
        const otherXs = inside.filter(o => o !== l).map(o => LEFT + scale.frac(o.value) * plotW);
        const { text: shown, side } = limitLabelPlacement(x, variants, t => ctx.measureText(t).width, LEFT, LEFT + plotW, l.end === 'lo', otherXs);
        const w = ctx.measureText(shown).width;
        return { l, x, side, shown, start: side < 0 ? x - 3 - w : x + 3, end: side < 0 ? x - 3 : x + 3 + w };
      });
      const rows = stackLabelRows(placed, 4);
      placed.forEach(({ l, x, side, shown, start, end }, k) => {
        ctx.globalAlpha = 0.7;
        strokeLimitLine(ctx, l, color, x, TOP, x, TOP + plotH);
        ctx.globalAlpha = 1;
        const align: CanvasTextAlign = side < 0 ? 'right' : 'left';
        ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'top';
        const top = TOP + 2 + rows[k] * rowH;
        const box = placeClearOf(limitLabelBoxes, { x0: start, x1: end, y0: top, y1: top + rowH }, rowH);
        if (!labelsOnTop) { ctx.fillText(shown, x + side * 3, box.y0); return; }
        later.push(() => {
          ctx.save();
          ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
          ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'top';
          fillTextOnHalo(ctx, shown, x + side * 3, box.y0, labelsOnTop.halo);
          ctx.restore();
        });
      });
    }
    ctx.restore();
    drawOffAxisLimits(ctx, off, { left: LEFT, right: LEFT + plotW, top: TOP, bottom: TOP + plotH }, orient === 'y' ? 'vertical' : 'horizontal', color, v => fmt(v, axis.unit), undefined, limitLabelBoxes);
    return () => later.forEach(f => f());
  }

  /** The room a date label needs side by side along an axis: the widest a label comes (a day and month, a month and year). */
  const dateSpacing = (ctx: CanvasRenderingContext2D): number => ctx.measureText('00 Mmm 0000').width + 14;

  function unitFormat(axis: ResolvedAxis, lo: number, hi: number, step?: number) {
    // A count or a sum of something with no unit reads as a plain number, not "(×10³)".
    if (axis.plainNumbers) { const tick = (v: number) => fmtPlainNumber(v, step); return { tick, tickWithUnit: tick, unitLabel: '' }; }
    return makeAxisFormat(Math.max(Math.abs(lo), Math.abs(hi)), axis.unit, step, axis.label);
  }

  function axisTitle(axis: ResolvedAxis, unitLabel: string): string {
    return unitLabel ? `${axis.label} (${unitLabel})` : axis.label;
  }

  /**
   * The x axis of a box or bar plot: one slot per category, labelled (slanted when they would not fit flat). With nested
   * levels, `labels` are the innermost values and `nest` each category's value at every level, outer first: the outer
   * levels are drawn as rows of labels spanning their categories, above the axis title, the outermost lowest.
   */
  /** `along` and `offset`: the whole length of the category axis and how far along it the view starts, when it scrolls. */
  interface CategoryAxis { labels: string[]; rotate: boolean; nest?: string[][]; along?: number; offset?: number }
  const NEST_ROW = 18;
  const fitText = (ctx: CanvasRenderingContext2D, text: string, room: number): string => {
    if (ctx.measureText(text).width <= room) return text;
    for (let n = text.length - 1; n > 0; n--) { const t = `${text.slice(0, n)}…`; if (ctx.measureText(t).width <= room) return t; }
    return '';
  };

  function drawFrame(ctx: CanvasRenderingContext2D, theme: ReturnType<typeof resolveChartCanvasColors>, w: number, h: number,
    plotW: number, plotH: number, x: Scale | CategoryAxis, y: Scale, xAxis: ResolvedAxis, yAxis: ResolvedAxis,
    /** Ticks placed by the caller, each at its axis position with its own label: a probability axis's shares. */
    fixedYTicks?: ReadonlyArray<{ at: number; label: string }>): void {
    limitLabelBoxes = [];   // each draw starts with no limit labels placed
    ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    const ySpacing = () => VERTICAL_TICK_SPACING_PX;
    const yDates = !fixedYTicks && yAxis.time ? timeTicks(y.lo, y.hi, plotH, VERTICAL_TICK_SPACING_PX) : undefined;
    const fitted = fixedYTicks || yDates ? undefined : y.log ? logTicks(y.lo, y.hi, plotH, ySpacing) : fitTicks(y.lo, y.hi, plotH, ySpacing);
    // Counts of things have no tick between two whole numbers: a count of 2 is not on an axis in steps of 0.2.
    const wholeTicks = yAxis.whole && fitted && fitted.step > 0 && fitted.step < 1
      ? { ticks: Array.from({ length: Math.max(0, Math.floor(y.hi) - Math.ceil(y.lo) + 1) }, (_, k) => Math.ceil(y.lo) + k), step: 1 } : undefined;
    const yTicksFit = fixedYTicks ? { ticks: fixedYTicks.map(t => t.at), step: 0 }
      : yDates ? { ticks: yDates.ticks, step: 0 }
      : wholeTicks ?? fitted!;
    const fixedLabel = new Map(fixedYTicks?.map(t => [t.at, t.label]));
    const autoFmt = yDates ? { tick: yDates.label, unitLabel: '' } : unitFormat(yAxis, y.lo, y.hi, yTicksFit.step || undefined);
    const yFmt = fixedYTicks ? { tick: (v: number) => fixedLabel.get(v) ?? '', unitLabel: '' } : autoFmt;
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 0.5;
    ctx.fillStyle = theme.textMuted;
    let xUnitLabel = '';
    if ('labels' in x) {
      const n = x.labels.length;
      const scrolled = x.along !== undefined && x.along > plotW + 0.5;
      const slotLen = (scrolled ? x.along! : plotW) / n, off = scrolled ? (x.offset ?? 0) : 0;
      // Labels of categories out of view are not drawn, and one half out of view is cut at the plot's edge.
      if (scrolled) { ctx.save(); ctx.beginPath(); ctx.rect(LEFT, TOP + plotH, plotW + 2, h - TOP - plotH); ctx.clip(); }
      x.labels.forEach((label, i) => {
        const cx = LEFT + (i + 0.5) * slotLen - off;
        if (scrolled && (cx < LEFT - slotLen || cx > LEFT + plotW + slotLen)) return;
        const text = label.length > 22 ? `${label.slice(0, 21)}…` : label;
        if (x.rotate) {
          ctx.save();
          ctx.translate(cx, TOP + plotH + 6);
          ctx.rotate(-Math.PI / 4);
          ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
          ctx.fillText(text, 0, 0);
          ctx.restore();
        } else {
          ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          ctx.fillText(text, cx, TOP + plotH + 4);
        }
      });
      if (scrolled) ctx.restore();
      if (x.nest) {
        // Each outer level: a label centred on each run of categories that share it, and a divider between runs, drawn
        // through the plot so a group reads as a group. The outermost level's dividers are the strongest.
        const levels = x.nest[0]?.length ?? 0;
        const slotW = slotLen;
        for (let k = levels - 2; k >= 0; k--) {
          const rowY = h - 6 - NEST_ROW - k * NEST_ROW;   // above the axis title; the outermost (k = 0) lowest
          const runKey = (i: number) => x.nest![i].slice(0, k + 1).join('\u001f');
          let start = 0;
          for (let i = 1; i <= n; i++) {
            const same = i < n && runKey(i) === runKey(start);
            if (same) continue;
            const x0 = LEFT + start * slotW - off, x1 = LEFT + i * slotW - off;
            // A run partly out of view is named over the part that shows; one wholly out of view is not drawn.
            const v0 = Math.max(x0, LEFT), v1 = Math.min(x1, LEFT + plotW);
            if (v1 <= v0) { start = i; continue; }
            ctx.fillStyle = theme.text;
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText(fitText(ctx, x.nest[start][k], v1 - v0 - 4), (v0 + v1) / 2, rowY);
            if (i < n && x1 >= LEFT && x1 <= LEFT + plotW) {
              ctx.save();
              ctx.strokeStyle = theme.border;
              ctx.globalAlpha = k === 0 ? 0.9 : 0.45;
              ctx.lineWidth = 1;
              ctx.beginPath(); ctx.moveTo(x1, TOP); ctx.lineTo(x1, rowY - 2); ctx.stroke();
              ctx.restore();
            }
            start = i;
          }
        }
        ctx.fillStyle = theme.textMuted;
      }
    } else if (xAxis.names?.length) {
      // Wafer order: a tick on a wafer, labelled with its ID, as many as fit side by side.
      const names = xAxis.names;
      const widest = maxOf(names.map(n => ctx.measureText(n).width)) + 10;
      const first = Math.max(1, Math.ceil(x.lo)), last = Math.min(names.length, Math.floor(x.hi));
      const perPx = plotW / Math.max(1, x.hi - x.lo);
      const step = Math.max(1, Math.ceil(widest / Math.max(perPx, 1e-9)));
      for (let v = first; v <= last; v += step) {
        const cx = LEFT + x.frac(v) * plotW;
        ctx.beginPath(); ctx.moveTo(cx, TOP); ctx.lineTo(cx, TOP + plotH); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(names[v - 1] ?? '', cx, TOP + plotH + 4);
      }
    } else if (xAxis.time) {
      // Dates: a tick on a day, week, month or year, labelled as a date.
      const dates = timeTicks(x.lo, x.hi, plotW, dateSpacing(ctx));
      for (const xv of dates.ticks) {
        const cx = LEFT + x.frac(xv) * plotW;
        ctx.beginPath(); ctx.moveTo(cx, TOP); ctx.lineTo(cx, TOP + plotH); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(dates.label(xv), cx, TOP + plotH + 4);
      }
    } else {
      const xSpacing = horizontalTickSpacing(ctx, Math.max(Math.abs(x.lo), Math.abs(x.hi)), xAxis.unit);
      const xTicksFit = x.log ? logTicks(x.lo, x.hi, plotW, xSpacing) : fitTicks(x.lo, x.hi, plotW, xSpacing);
      const xFmt = unitFormat(xAxis, x.lo, x.hi, xTicksFit.step || undefined);
      xUnitLabel = xFmt.unitLabel;
      for (const xv of xTicksFit.ticks) {
        const cx = LEFT + x.frac(xv) * plotW;
        ctx.beginPath(); ctx.moveTo(cx, TOP); ctx.lineTo(cx, TOP + plotH); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(xFmt.tick(xv), cx, TOP + plotH + 4);
      }
    }
    for (const yv of yTicksFit.ticks) {
      const cy = TOP + (1 - y.frac(yv)) * plotH;
      ctx.beginPath(); ctx.moveTo(LEFT, cy); ctx.lineTo(LEFT + plotW, cy); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(yFmt.tick(yv), LEFT - 4, cy);
    }
    // Axis titles carry the unit, scaled to the ticks ("Idsat (µA)").
    ctx.font = `${fontPx(0)}px system-ui, sans-serif`;
    ctx.fillStyle = theme.text;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(axisTitle(xAxis, xUnitLabel), LEFT + plotW / 2, h - 6);
    ctx.save();
    ctx.translate(14, TOP + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText(axisTitle(yAxis, yFmt.unitLabel), 0, 0);
    ctx.restore();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LEFT, TOP); ctx.lineTo(LEFT, TOP + plotH);
    ctx.moveTo(LEFT, TOP + plotH); ctx.lineTo(LEFT + plotW, TOP + plotH);
    ctx.stroke();
  }

  /**
   * The frame of a horizontal box or bar plot: the categories down the left (each slot labelled at its middle, the outer
   * levels of nested categories as columns further left, with dividers across the plot between their runs), the values
   * along the bottom. `widths`: the room the innermost labels have, and each outer level's, outermost first.
   */
  function drawFrameAcross(ctx: CanvasRenderingContext2D, theme: ReturnType<typeof resolveChartCanvasColors>, w: number, h: number,
    plotW: number, plotH: number, cats: CategoryAxis, widths: { inner: number; outer: number[] }, s: Scale, catAxis: ResolvedAxis, valueAxis: ResolvedAxis,
    /** The rows' whole length and how far they are scrolled, when they are longer than the plot (`ACROSS_ROWS_MAX`). */
    rows: { along: number; offset: number } = { along: plotH, offset: 0 }): void {
    limitLabelBoxes = [];
    ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    const spacing = horizontalTickSpacing(ctx, Math.max(Math.abs(s.lo), Math.abs(s.hi)), valueAxis.unit);
    const dates = valueAxis.time ? timeTicks(s.lo, s.hi, plotW, dateSpacing(ctx)) : undefined;
    const ticks = dates ? { ticks: dates.ticks, step: 0 } : s.log ? logTicks(s.lo, s.hi, plotW, spacing) : fitTicks(s.lo, s.hi, plotW, spacing);
    const f = dates ? { tick: dates.label, unitLabel: '' } : unitFormat(valueAxis, s.lo, s.hi, ticks.step || undefined);
    ctx.strokeStyle = theme.grid; ctx.lineWidth = 0.5; ctx.fillStyle = theme.textMuted;
    for (const v of ticks.ticks) {
      const cx = LEFT + s.frac(v) * plotW;
      ctx.beginPath(); ctx.moveTo(cx, TOP); ctx.lineTo(cx, TOP + plotH); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(f.tick(v), cx, TOP + plotH + 4);
    }
    const n = cats.labels.length, slot = rows.along / Math.max(1, n), top = TOP - rows.offset;
    // The row labels scroll with the rows, inside the plot's height: the value axis below stays put.
    ctx.save();
    ctx.beginPath(); ctx.rect(0, TOP - 1, LEFT + plotW + 1, plotH + 2); ctx.clip();
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const first = Math.max(0, Math.floor(rows.offset / slot)), last = Math.min(n, Math.ceil((rows.offset + plotH) / slot));
    for (let i = first; i < last; i++) ctx.fillText(fitText(ctx, cats.labels[i], widths.inner), LEFT - 6, top + (i + 0.5) * slot);
    if (cats.nest) {
      // Outer levels right to left, innermost-but-one nearest the plot; each label centred on its run of categories.
      const levels = cats.nest[0]?.length ?? 0;
      let right = LEFT - 6 - widths.inner - 10;
      for (let k = levels - 2; k >= 0; k--) {
        const room = widths.outer[k] ?? 0;
        const runKey = (i: number) => cats.nest![i].slice(0, k + 1).join('\u001f');
        let start = 0;
        for (let i = 1; i <= n; i++) {
          if (i < n && runKey(i) === runKey(start)) continue;
          const y0 = top + start * slot, y1 = top + i * slot;
          ctx.fillStyle = theme.text; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
          ctx.fillText(fitText(ctx, cats.nest[start][k], room), right, (y0 + y1) / 2);
          if (i < n) {
            ctx.save();
            ctx.strokeStyle = theme.border; ctx.globalAlpha = k === 0 ? 0.9 : 0.45; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(right - room, y1); ctx.lineTo(LEFT + plotW, y1); ctx.stroke();
            ctx.restore();
          }
          start = i;
        }
        right -= room + 10;
      }
      ctx.fillStyle = theme.textMuted;
    }
    ctx.restore();
    ctx.font = `${fontPx(0)}px system-ui, sans-serif`;
    ctx.fillStyle = theme.text;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(axisTitle(valueAxis, f.unitLabel), LEFT + plotW / 2, h - 6);
    ctx.save();
    ctx.translate(14, TOP + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText(axisTitle(catAxis, ''), 0, 0);
    ctx.restore();
    ctx.strokeStyle = theme.border; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LEFT, TOP); ctx.lineTo(LEFT, TOP + plotH);
    ctx.moveTo(LEFT, TOP + plotH); ctx.lineTo(LEFT + plotW, TOP + plotH);
    ctx.stroke();
  }

  function drawScatter(): void {
    if (!resolved || !canvas || resolved.marks?.type !== 'scatter' || !resolved.x || !resolved.y) return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const { w, h, plotW, plotH } = dims();
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    const all = resolved.marks.points;
    const visible = active.size === 0 ? all : all.filter(p => active.has(p.group));
    const scale = resolved.colorScale;
    const gradient = plotGradient(resolved.spec.colorGradient, resolved.spec.colorReverse, scale?.diverging, scale?.rating, { card: theme.bg, text: theme.text }, scale?.counts, options.readerColors);
    const xLines = linesOf(resolved.x), yLines = linesOf(resolved.y);
    const x = makeScale(withLimits(spanOf(all.map(p => p.x), resolved.x), xLines, resolved.x), zoomAxis('x', resolved.x));
    const y = makeScale(withLimits(spanOf(all.map(p => p.y), resolved.y), yLines, resolved.y), zoomAxis('y', resolved.y));
    geometry = { x, y, plotW, plotH };
    drawFrame(ctx, theme, w, h, plotW, plotH, x, y, resolved.x, resolved.y);
    drawLimits(ctx, theme.limitLine, plotW, plotH, x, xLines, resolved.x, 'x');
    drawLimits(ctx, theme.limitLine, plotW, plotH, y, yLines, resolved.y, 'y');
    clipMarks(ctx, plotW, plotH);

    // Every colour the same 2.5px dot at the same strength, translucent as the dots shown are dense: a strength that differed
    // by colour would read as a property of the data. Only the order differs: the colours with fewer dots are drawn last, so
    // a rare group (PAT outliers, a failing bin, a small split) lies on top of a dense one instead of under it.
    const step = visible.length > SAMPLE_LIMIT ? Math.ceil(visible.length / SAMPLE_LIMIT) : 1;
    const sampled: typeof visible = [];
    for (let i = 0; i < visible.length; i += step) sampled.push(visible[i]);
    ctx.globalAlpha = Math.max(0.15, Math.min(0.7, 200 / sampled.length));
    let layers: Array<typeof visible>;
    if (scale) layers = [sampled];
    else {
      const byGroup = new Map<typeof sampled[number]['group'], typeof sampled>();
      for (const p of sampled) { const g = byGroup.get(p.group); if (g) g.push(p); else byGroup.set(p.group, [p]); }
      layers = [...byGroup.values()].sort((a, b) => b.length - a.length);
    }
    drawn = [];
    const clipLeft = LEFT, clipRight = LEFT + plotW, clipTop = TOP, clipBottom = TOP + plotH;
    for (const layer of layers) {
      for (const p of layer) {
        const cx = LEFT + x.frac(p.x) * plotW, cy = TOP + (1 - y.frac(p.y)) * plotH;
        if (cx < clipLeft || cx > clipRight || cy < clipTop || cy > clipBottom) continue;
        drawn.push({ p, cx, cy });
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = scale && p.value !== undefined ? gradient(scaleT(scale, p.value)) : colorOf(p.group);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // y = x, then each colour's fitted line, sampled along X so a log axis draws the same line as a curve.
    const sc = resolved.marks;
    if (sc.type === 'scatter' && (sc.identity || sc.fits)) {
      const pxAt = (vx: number, vy: number): [number, number] => [LEFT + x.frac(vx) * plotW, TOP + (1 - y.frac(vy)) * plotH];
      const along = (f: (v: number) => number, color: string, dash: number[]) => {
        ctx.save();
        ctx.beginPath(); ctx.rect(LEFT, TOP, plotW, plotH); ctx.clip();
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash);
        ctx.beginPath();
        for (let k = 0; k <= 60; k++) {
          const t = k / 60;
          const vx = x.log ? 10 ** (Math.log10(x.lo) + (Math.log10(x.hi) - Math.log10(x.lo)) * t) : x.lo + (x.hi - x.lo) * t;
          const [px, py] = pxAt(vx, f(vx));
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      };
      if (sc.identity) along(v => v, theme.textMuted, [6, 4]);
      for (const fit of sc.fits ?? []) {
        if (active.size > 0 && !active.has(fit.group) && !scale) continue;
        along(v => fit.intercept + fit.slope * v, scale ? theme.text : colorOf(fit.group), []);
      }
    }
    const hot = hovered ? drawn.find(d => d.p === hovered) : undefined;
    if (hot) {
      ctx.beginPath(); ctx.arc(hot.cx, hot.cy, 5, 0, Math.PI * 2);
      ctx.lineWidth = 2; ctx.strokeStyle = theme.text; ctx.stroke();
    }
    if (selected.size > 0) {
      ctx.lineWidth = 1.5; ctx.strokeStyle = theme.text;
      let n = 0;
      for (const p of selected) {
        if (active.size > 0 && !active.has(p.group)) continue;
        if (++n > SAMPLE_LIMIT) break;
        ctx.beginPath();
        ctx.arc(LEFT + x.frac(p.x) * plotW, TOP + (1 - y.frac(p.y)) * plotH, 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function buildHistogram(): void {
    histogram = undefined;
    if (!resolved || resolved.marks?.type !== 'histogram' || !resolved.x) return;
    const values = resolved.marks.values;
    const flat = values.flat();
    if (flat.length === 0) return;
    const x = makeScale(withLimits(spanOf(flat, resolved.x), linesOf(resolved.x), resolved.x), resolved.x);
    const bins = Math.max(1, resolved.spec.bins ?? HISTOGRAM_BINS);
    // Bins are equal in the axis's own space: widths in decades on a log axis, in units on a linear one.
    const tLo = x.log ? Math.log10(x.lo) : x.lo, tHi = x.log ? Math.log10(x.hi) : x.hi;
    const edges = Array.from({ length: bins + 1 }, (_, i) => { const t = tLo + ((tHi - tLo) * i) / bins; return x.log ? 10 ** t : t; });
    const counts = values.map(() => new Array<number>(bins).fill(0));
    values.forEach((vs, g) => {
      for (const v of vs) {
        const t = x.log ? (v > 0 ? Math.log10(v) : NaN) : v;
        if (!Number.isFinite(t) || t < tLo || t > tHi) continue;
        const b = Math.min(bins - 1, Math.floor(((t - tLo) / (tHi - tLo)) * bins));
        counts[g][b]++;
      }
    });
    // Shares of each colour's own values in view, so a small group's shape compares with a large one's.
    const percent = resolved.spec.histNorm === 'percent';
    const heights = percent ? counts.map(c => { const t = c.reduce((a, b) => a + b, 0); return c.map(n => (t ? (n / t) * 100 : 0)); }) : counts;
    // A normal curve can rise above the bars: the axis reaches its peak, n × bin width / (σ√2π).
    let peak = 0;
    const normal: Array<{ mean: number; sd: number } | undefined> = values.map(() => undefined);
    if (resolved.spec.normalCurve && !x.log) {
      const binW = (edges[edges.length - 1] - edges[0]) / bins;
      values.forEach((vs, g) => {
        const f = vs.filter(Number.isFinite);
        if (f.length < 2) return;
        const mean = f.reduce((a, b) => a + b, 0) / f.length;
        const sd = Math.sqrt(sampleVariance(f, mean));
        if (!(sd > 0)) return;
        normal[g] = { mean, sd };
        peak = Math.max(peak, ((percent ? 100 : counts[g].reduce((a, b) => a + b, 0)) * binW) / (sd * Math.sqrt(2 * Math.PI)));
      });
    }
    histogram = { edges, counts, heights, normal, maxCount: Math.max(percent ? 0.001 : 1, peak, ...heights.map(c => maxOf(c))) };
  }

  function drawHistogram(): void {
    if (!resolved || !canvas || !histogram || !resolved.x || !resolved.y) return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const { w, h, plotW, plotH } = dims();
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    const { edges, counts, heights, normal, maxCount } = histogram;
    const x = makeScale([edges[0], edges[edges.length - 1]], { ...resolved.x, min: zoom.x?.[0] ?? edges[0], max: zoom.x?.[1] ?? edges[edges.length - 1] });
    const y = makeScale([0, maxCount], { label: resolved.y.label, scale: 'linear', min: 0, max: maxCount * 1.05 });
    geometry = { x, y, plotW, plotH };
    drawFrame(ctx, theme, w, h, plotW, plotH, x, y, resolved.x, resolved.y);
    drawLimits(ctx, theme.limitLine, plotW, plotH, x, linesOf(resolved.x), resolved.x, 'x');
    clipMarks(ctx, plotW, plotH);
    const groups = counts.map((_, g) => g).filter(g => active.size === 0 || active.has(g));
    const overlay = groups.length > 1;
    // Three colours or more blend into brown where their fills overlap, so each is drawn as a step outline over a faint
    // fill: every group's shape is readable on its own. One or two colours keep their translucent bars.
    const outlined = groups.length >= 3;
    const left = (b: number): number => LEFT + Math.min(x.frac(edges[b]), x.frac(edges[b + 1])) * plotW;
    const right = (b: number): number => LEFT + Math.max(x.frac(edges[b]), x.frac(edges[b + 1])) * plotW;
    for (const g of groups) {
      if (outlined) {
        ctx.fillStyle = colorOf(g); ctx.strokeStyle = colorOf(g); ctx.lineWidth = 1.75; ctx.lineJoin = 'round';
        ctx.globalAlpha = 0.1;
        heights[g].forEach((n, b) => { if (n === 0) return; const top = TOP + (1 - y.frac(n)) * plotH; ctx.fillRect(left(b), top, Math.max(1, right(b) - left(b)), TOP + plotH - top); });
        ctx.globalAlpha = 1;
        ctx.beginPath();
        let open = false;
        heights[g].forEach((n, b) => {
          const top = TOP + (1 - y.frac(n)) * plotH;
          if (!open) { ctx.moveTo(left(b), TOP + plotH); open = true; }
          ctx.lineTo(left(b), top); ctx.lineTo(right(b), top);
          if (b === heights[g].length - 1) ctx.lineTo(right(b), TOP + plotH);
        });
        ctx.stroke();
        continue;
      }
      ctx.globalAlpha = overlay ? 0.55 : 0.85;
      ctx.fillStyle = colorOf(g);
      heights[g].forEach((n, b) => {
        if (n === 0) return;
        const top = TOP + (1 - y.frac(n)) * plotH;
        ctx.fillRect(left(b), top, Math.max(1, right(b) - left(b) - 1), TOP + plotH - top);
      });
    }
    ctx.globalAlpha = 1;
    // Each colour's normal distribution, at its mean and standard deviation, scaled as its bars are: a count is n × bin
    // width × density, a share 100 × bin width × density.
    if (resolved.spec.normalCurve && !x.log) {
      const binW = (edges[edges.length - 1] - edges[0]) / (edges.length - 1);
      for (const g of groups) {
        const fit = normal[g];
        if (!fit) continue;
        const { mean, sd } = fit;
        const scale = (resolved.spec.histNorm === 'percent' ? 100 : counts[g].reduce((a, b) => a + b, 0)) * binW;
        ctx.save();
        ctx.beginPath(); ctx.rect(LEFT, TOP, plotW, plotH); ctx.clip();
        ctx.strokeStyle = colorOf(g); ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k <= 120; k++) {
          const v = edges[0] + ((edges[edges.length - 1] - edges[0]) * k) / 120;
          const dens = Math.exp(-0.5 * ((v - mean) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI));
          const px = LEFT + x.frac(v) * plotW, py = TOP + (1 - y.frac(scale * dens)) * plotH;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
    if (hoveredBin >= 0) {
      const x0 = LEFT + Math.min(x.frac(edges[hoveredBin]), x.frac(edges[hoveredBin + 1])) * plotW;
      const x1 = LEFT + Math.max(x.frac(edges[hoveredBin]), x.frac(edges[hoveredBin + 1])) * plotW;
      ctx.lineWidth = 1.5; ctx.strokeStyle = theme.text;
      ctx.strokeRect(x0, TOP, Math.max(1, x1 - x0), plotH);
    }
  }


  // ── box and bar ──
  function drawCategorical(): void {
    const m = resolved?.marks;
    if (!resolved || !canvas || !resolved.x || !resolved.y || !m || (m.type !== 'box' && m.type !== 'bar')) return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    // Across (`orientation: 'horizontal'`): categories down the left, values along the bottom. Every mark below is
    // placed by `along` (offset along the category axis) and a value-axis pixel, so both orientations draw the same.
    const across = resolved.spec.orientation === 'horizontal';
    // Nested categories label each slot with its innermost value; the outer values are rows (columns, across) of their own.
    const tickLabels = m.nest ? m.nest.parts.map(p => p[p.length - 1]) : m.categories;
    const n = m.categories.length, groups = resolved.groups.length;
    const shownGroup = (g: number) => active.size === 0 || active.has(g);
    const stacked = m.type === 'bar' && !!m.stack;
    const has = (g: number, c: number) => (m.type === 'bar' ? Number.isFinite(m.values[g][c]) : m.cells[g][c].length > 0);
    // The groups each category has a mark for, among those the legend shows. A stack is one mark per category.
    const present = Array.from({ length: n }, (_, c) => Array.from({ length: groups }, (_, g) => g).filter(g => shownGroup(g) && has(g, c)));
    const layout = categoryLayout(stacked ? present.map(p => (p.length ? [0] : [])) : present);
    // Measured before the canvas is sized, since the labels set the margins.
    const probe = canvas.getContext('2d');
    const measure = (t: string) => (probe ? probe.measureText(t).width : t.length * 6);
    if (probe) probe.font = `${fontPx(-1)}px system-ui, sans-serif`;
    const short = (t: string, k: number) => (t.length > k ? `${t.slice(0, k - 1)}…` : t);
    let rotate = false;
    let widths = { inner: 0, outer: [] as number[] };
    let slotPx = 0;
    const marksPerSlot = Math.max(1, ...present.map(p => (stacked ? Math.min(1, p.length) : p.length)));
    if (across) {
      widths = {
        inner: Math.min(200, maxOf(tickLabels.map(t => measure(short(t, 28))))),
        outer: m.nest ? m.nest.levels.slice(0, -1).map((_, k) => Math.min(140, maxOf(m.nest!.parts.map(p => measure(short(p[k], 20)))))) : [],
      };
      LEFT = Math.max(LEFT_DEFAULT, 30 + widths.inner + 6 + widths.outer.reduce((t, wd) => t + wd + 10, 0));
      if (m.cumulative) TOP = TOP_DEFAULT + 18;
      bottomMargin = BOTTOM;
      slotPx = Math.max(22, (marksPerSlot * ACROSS_SLOT_PER_MARK) / 0.8);
    } else {
      // Slant the labels when flat ones would collide. Categories that would be narrower than `slotPx` scroll instead.
      slotPx = Math.max(UP_SLOT_MIN, (marksPerSlot * UP_SLOT_PER_MARK) / 0.8);
      const widest = maxOf(tickLabels.map(c => measure(short(c, 22))));
      const slot = Math.max(slotPx, Math.max(10, body.clientWidth - LEFT - RIGHT) / Math.max(1, n));
      rotate = widest + 8 > slot;
      const outerRows = m.nest ? m.nest.levels.length - 1 : 0;
      bottomMargin = (rotate ? BOTTOM + Math.min(110, widest * 0.72) : BOTTOM) + outerRows * NEST_ROW;
    }
    // Bars that carry their value at the end need room beyond the longest: across, a margin on the right (so an axis
    // fixed at 100% still shows its labels); up, headroom on the value axis (below).
    const wantLabels = m.type === 'bar' && !stacked && !!resolved.spec.valueLabels;
    // A bar's value is written as the axis's ticks are: its unit (and any scaling, "×10⁻⁶") is in the axis title, so it is
    // not repeated on every bar. The tooltip keeps the whole reading.
    const barFmt = resolved.y!.time ? undefined : unitFormat(resolved.y!, 0, maxOf(m.values.flat().filter(Number.isFinite).map(Math.abs).concat(0)));
    const valueText = (v: number) => (barFmt ? barFmt.tick(v) : fmtAxisValue(resolved!.y!, v));
    const labelW = wantLabels ? maxOf(m.values.flat().filter(Number.isFinite).map(v => measure(valueText(v))).concat(0)) + 8 : 0;
    // A pareto line has its own axis, 0 to 100%: on the right (room comes off the plot), or across the top.
    const rightPad = across ? labelW : m.cumulative ? 40 : 0;
    const size = dims();
    const { plotW: fullW } = size;
    let { w, h, plotH } = size;
    // The picture (Save as PNG, a presentation) holds every row, not the ones in view: as tall as they are, up to a size
    // a canvas can hold (beyond that, the rows in view, as on screen).
    if (pictureAllRows && across && n * slotPx > plotH && n * slotPx <= PICTURE_ROWS_MAX) {
      plotH = n * slotPx;
      h = plotH + TOP + bottomMargin;
    }
    let plotW = Math.max(10, fullW - rightPad);
    // The same, up: a picture is as wide as its categories at their own width.
    if (pictureAllRows && !across && n * slotPx > plotW && n * slotPx <= PICTURE_ROWS_MAX) {
      plotW = n * slotPx;
      w = plotW + rightPad + LEFT + RIGHT;
    }
    // Up, a scroll bar under the labels and the axis title: a band at the foot of the canvas of its own.
    // (Not before the card has a width to measure: a chart not yet laid out has nothing to scroll.)
    const laidOut = body.clientWidth > 0;
    const bandH = !across && laidOut && n * slotPx > plotW + 0.5 ? UP_SCROLL_BAND : 0;
    const prep = prepareCanvas(canvas, card, w, h + bandH);
    if (!prep) return;
    const { ctx } = prep;

    const finite = (a: number[]) => a.filter(Number.isFinite);
    const lines = linesOf(resolved.y);
    // A stack spans each category's total of the colours shown.
    const stackTotals = stacked ? m.categories.map((_, c) => m.values.reduce((t, row, g) => t + (shownGroup(g) && Number.isFinite(row[c]) ? row[c] : 0), 0)) : [];
    const spanned = m.type === 'bar' ? [...(stacked ? stackTotals : finite(m.values.flat())), 0] : finite(m.cells.flat(2));
    ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    // Up, a bar's value reads flat when it fits the bar's width and otherwise turns to read upward, so a crowded chart
    // (25 wafers, say) still shows every value; only when even a turned value is wider than the bar are none drawn.
    const viewEst = across ? plotH : plotW;
    const alongEst = n * slotPx > viewEst + 0.5 && (across || laidOut) ? n * slotPx : viewEst;
    const gwEst = layout.width * (alongEst / n);
    const valueWidth = wantLabels && !across ? labelW - 8 : 0;
    // A flat value keeps a gap of 6 px from its neighbour's, so two figures never read as one.
    const flatFits = wantLabels && !across && valueWidth + 6 <= gwEst;
    const turnedFits = wantLabels && !across && !flatFits && fontPx(-1) <= gwEst + 4;
    const labelRoom = across ? labelW : turnedFits ? valueWidth + 8 : fontPx(-1) + 6;
    if (wantLabels && !across && spanned.length) {
      const top = maxOf(spanned), share = labelRoom / Math.max(1, plotH - labelRoom);
      const positive = spanned.filter(v => v > 0);
      // The room is a share of the axis's length, which on a log axis is a share of its decades.
      if (top > 0) spanned.push(resolved.y.scale === 'log' ? top * (top / logFoot(minOf(positive))) ** share : top * (1 + share));
    }
    const s = makeScale(withLimits(spanOf(spanned, resolved.y), lines, resolved.y), resolved.y, { floorAtZero: m.type === 'bar' });
    geometry = { x: s, y: s, plotW, plotH };   // only plotW/plotH are read for these marks
    // Across, rows that do not fit scroll: the category axis is as long as all of them at their own height, and `offset`
    // is how far down it the view starts. Otherwise the categories share the axis there is.
    const view = across ? plotH : plotW;
    const scrolls = n * slotPx > view + 0.5 && (across || laidOut);
    const alongLen = scrolls ? n * slotPx : view;
    const offset = scrolls ? Math.max(0, Math.min(rowScroll, alongLen - view)) : 0;
    rowScroll = offset;
    placeRowBar(scrolls, alongLen, offset, plotW + rightPad, plotH, across, plotW, h + bandH);
    if (across) drawFrameAcross(ctx, theme, w, h, plotW, plotH, { labels: tickLabels, rotate: false, nest: m.nest?.parts }, widths, s, resolved.x, resolved.y, { along: alongLen, offset });
    else drawFrame(ctx, theme, w, h, plotW, plotH, { labels: tickLabels, rotate, nest: m.nest?.parts, ...(scrolls ? { along: alongLen, offset } : {}) }, s, resolved.x, resolved.y);

    const slotW = alongLen / n;
    const gw = layout.width * slotW;
    // Up, a window of the categories: say which, at the foot of the plot, so a scrolled chart never reads as the whole.
    if (scrolls && !across) {
      const first = Math.floor(offset / slotW) + 1, last = Math.min(n, Math.ceil((offset + view) / slotW));
      ctx.save();
      ctx.fillStyle = theme.textMuted; ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
      ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${first.toLocaleString('en-GB')}–${last.toLocaleString('en-GB')} of ${n.toLocaleString('en-GB')}`, LEFT + plotW, h - 18);
      ctx.restore();
    }
    cat = { slotW, n, plotW: alongLen, layout, across, offset, view };
    /** A value's pixel on the value axis, and a point from (along, value pixel). */
    const vp = (v: number) => (across ? LEFT + s.frac(v) * plotW : TOP + (1 - s.frac(v)) * plotH);
    const ap = (a: number) => (across ? TOP + a - offset : LEFT + a - offset);
    // Where bars start: zero, or on a log axis (which has none) its foot.
    const base = vp(s.log ? s.lo : 0);
    const box = (a0: number, a1: number, p0: number, p1: number): [number, number, number, number] => (across
      ? [Math.min(p0, p1), ap(a0), Math.max(1, Math.abs(p1 - p0)), a1 - a0]
      : [ap(a0), Math.min(p0, p1), a1 - a0, Math.max(1, Math.abs(p1 - p0))]);
    const seg = (a0: number, p0: number, a1: number, p1: number): void => {
      ctx.beginPath();
      if (across) { ctx.moveTo(p0, ap(a0)); ctx.lineTo(p1, ap(a1)); } else { ctx.moveTo(ap(a0), p0); ctx.lineTo(ap(a1), p1); }
      ctx.stroke();
    };
    /** Bars grow away from the base: up, or to the right. */
    const beyond = (p: number) => (across ? p >= base : p <= base);

    // Each bar's value at its end, when the plot asks for it and every one fits: all of them or none, so a crowded chart
    // never labels some bars and not others. Their places are taken before the reference labels are placed, which then
    // move clear of them, and those labels are drawn last, over the bars.
    const labelBars = wantLabels && (across ? fontPx(-1) <= gw + 4 : flatFits || turnedFits);
    if (labelBars) {
      for (let g = 0; g < groups; g++) {
        if (!shownGroup(g)) continue;
        for (let c = 0; c < n; c++) {
          const left = layout.left(c, g), v = m.values[g][c];
          if (left === undefined || !Number.isFinite(v)) continue;
          const mid = ap(c * slotW + left * slotW + gw / 2), tw = ctx.measureText(valueText(v)).width, p = vp(v);
          if (across) limitLabelBoxes.push(beyond(p) ? { x0: p, x1: p + tw + 6, y0: mid - labelRoom / 2, y1: mid + labelRoom / 2 } : { x0: p - tw - 6, x1: p, y0: mid - 8, y1: mid + 8 });
          else if (turnedFits) limitLabelBoxes.push(beyond(p) ? { x0: mid - 8, x1: mid + 8, y0: p - tw - 6, y1: p } : { x0: mid - 8, x1: mid + 8, y0: p, y1: p + tw + 6 });
          else limitLabelBoxes.push(beyond(p) ? { x0: mid - tw / 2, x1: mid + tw / 2, y0: p - labelRoom, y1: p } : { x0: mid - tw / 2, x1: mid + tw / 2, y0: p, y1: p + labelRoom });
        }
      }
    }
    // The limits' labels are drawn after the marks, on the background, so a box or bar never covers them.
    const drawLimitLabels = drawLimits(ctx, theme.limitLine, plotW, plotH, s, lines, resolved.y, across ? 'x' : 'y', { halo: theme.bg });
    const unclip = clipMarks(ctx, plotW, plotH, scrolls);
    if (stacked) {
      cat.stacks = [];
      for (let c = 0; c < n; c++) {
        const left = layout.left(c, 0);
        const segs: Array<{ g: number; p0: number; p1: number }> = [];
        cat.stacks.push(segs);
        if (left === undefined) continue;
        let sum = 0;
        for (let g = 0; g < groups; g++) {
          const v = m.values[g][c];
          if (!shownGroup(g) || !Number.isFinite(v) || v <= 0) continue;
          const pa = sum > 0 ? vp(sum) : base, pb = vp(sum + v);
          ctx.fillStyle = colorOf(g);
          ctx.globalAlpha = 0.9;
          const a0 = c * slotW + left * slotW;
          ctx.fillRect(...box(a0 + 1, a0 + gw - 1, pa, pb));
          ctx.globalAlpha = 1;
          segs.push({ g, p0: Math.min(pa, pb), p1: Math.max(pa, pb) });
          sum += v;
        }
      }
    }
    const ownBar = barColouring(theme);
    /** The bars' values, written once the bars are drawn: across, into the margin kept for them beyond the plot. */
    const barLabels: Array<() => void> = [];
    for (let g = 0; g < groups && !stacked; g++) {
      if (active.size > 0 && !active.has(g)) continue;
      const color = colorOf(g);
      for (let c = 0; c < n; c++) {
        const left = layout.left(c, g);
        if (left === undefined) continue;
        const a0 = c * slotW + left * slotW;
        if (m.type === 'bar') {
          const v = m.values[g][c];
          if (!Number.isFinite(v)) continue;
          const p = vp(v);
          ctx.fillStyle = ownBar?.(v, m.yieldDies?.[g][c] ?? m.cellCount?.[g][c] ?? m.cells[g][c].length) ?? color;
          ctx.globalAlpha = 0.9;
          ctx.fillRect(...box(a0 + 1, a0 + gw - 1, base, p));
          ctx.globalAlpha = 1;
          // A bar that runs past a clipped axis has no end in view to write at.
          if (labelBars && !(across && p > LEFT + plotW + 0.5)) barLabels.push(() => {
            ctx.fillStyle = theme.text;
            ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
            const mid = ap(a0 + gw / 2);
            if (across) { ctx.textBaseline = 'middle'; ctx.textAlign = beyond(p) ? 'left' : 'right'; ctx.fillText(valueText(v), p + (beyond(p) ? 3 : -3), mid); }
            else if (turnedFits) {
              ctx.save();
              ctx.translate(mid, p + (beyond(p) ? -3 : 3));
              ctx.rotate(-Math.PI / 2);
              ctx.textAlign = beyond(p) ? 'left' : 'right';
              ctx.textBaseline = 'middle';
              ctx.fillText(valueText(v), 0, 0);
              ctx.restore();
            } else { ctx.textAlign = 'center'; ctx.textBaseline = beyond(p) ? 'bottom' : 'top'; ctx.fillText(valueText(v), mid, p + (beyond(p) ? -2 : 2)); }
          });
        } else {
          const cell = m.cells[g][c];
          if (cell.length === 0) continue;
          const mid = a0 + gw / 2, bw = Math.max(3, Math.min(gw * 0.7, 46));
          const q = fiveNumberSummary(Float64Array.from(cell));
          ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.5;
          if (cell.length === 1) {
            ctx.beginPath();
            if (across) ctx.arc(vp(q.median), ap(mid), 3, 0, Math.PI * 2); else ctx.arc(ap(mid), vp(q.median), 3, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }
          seg(mid, vp(q.min), mid, vp(q.max));
          for (const v of [q.min, q.max]) seg(mid - bw / 4, vp(v), mid + bw / 4, vp(v));
          ctx.globalAlpha = 0.35;
          ctx.fillRect(...box(mid - bw / 2, mid + bw / 2, vp(q.q1), vp(q.q3)));
          ctx.globalAlpha = 1;
          ctx.strokeRect(...box(mid - bw / 2, mid + bw / 2, vp(q.q1), vp(q.q3)));
          ctx.lineWidth = 2.5;
          seg(mid - bw / 2, vp(q.median), mid + bw / 2, vp(q.median));
        }
      }
    }
    unclip();
    const unclipLabels = clipMarks(ctx, across ? plotW + rightPad : plotW, plotH, scrolls);
    for (const write of barLabels) write();
    unclipLabels();
    drawLimitLabels();
    const hotLeft = hoveredCell ? layout.left(hoveredCell.c, stacked ? 0 : hoveredCell.g) : undefined;
    if (hoveredCell && hotLeft !== undefined) {
      // A hovered row half out of view is outlined only where it shows.
      if (scrolls) { ctx.save(); ctx.beginPath(); ctx.rect(LEFT - 1, TOP, plotW + 2, plotH); ctx.clip(); }
      ctx.lineWidth = 1.5; ctx.strokeStyle = theme.text;
      const a0 = hoveredCell.c * slotW + hotLeft * slotW;
      const sg = stacked ? cat.stacks?.[hoveredCell.c]?.find(x => x.g === hoveredCell!.g) : undefined;
      if (stacked && sg) ctx.strokeRect(...box(a0, a0 + gw, sg.p0, sg.p1));
      else if (!stacked) ctx.strokeRect(...box(a0, a0 + gw, across ? LEFT : TOP, across ? LEFT + plotW : TOP + plotH));
      if (scrolls) ctx.restore();
    }

    // The pareto line: each category's running share of the whole, on its own 0–100% axis (right, or across the top).
    if (m.cumulative) {
      const cp = (pct: number) => (across ? LEFT + (pct / 100) * plotW : TOP + (1 - pct / 100) * plotH);
      const at = (c: number, pct: number): [number, number] => (across ? [cp(pct), ap((c + 0.5) * slotW)] : [ap((c + 0.5) * slotW), cp(pct)]);
      ctx.save();
      ctx.strokeStyle = theme.text; ctx.fillStyle = theme.text; ctx.lineWidth = 1.5;
      ctx.beginPath();
      m.cumulative.forEach((pct, c) => { const [x, y] = at(c, pct); if (c === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.stroke();
      m.cumulative.forEach((pct, c) => { const [x, y] = at(c, pct); ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill(); });
      ctx.strokeStyle = theme.border; ctx.lineWidth = 1;
      ctx.beginPath();
      if (across) { ctx.moveTo(LEFT, TOP); ctx.lineTo(LEFT + plotW, TOP); } else { ctx.moveTo(LEFT + plotW, TOP); ctx.lineTo(LEFT + plotW, TOP + plotH); }
      ctx.stroke();
      ctx.fillStyle = theme.textMuted;
      ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
      if (across) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; for (const pct of [0, 25, 50, 75, 100]) ctx.fillText(`${pct}%`, cp(pct), TOP - 3); }
      else { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; for (const pct of [0, 25, 50, 75, 100]) ctx.fillText(`${pct}%`, LEFT + plotW + 4, cp(pct)); }
      ctx.restore();
    }
  }

  /** The test a category names, when the plot's categories are its set of tests. */
  function testOfCategory(category: string): { test?: number } {
    const set = resolved?.setTests;
    const k = set ? set.labels.indexOf(category) : -1;
    return k >= 0 ? { test: set!.tests[k] } : {};
  }

  function cellAt(e: MouseEvent): { g: number; c: number } | null {
    if (!cat || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const pos = cat.across ? e.clientY - rect.top - TOP : e.clientX - rect.left - LEFT;
    if (pos < 0 || pos > cat.view) return null;
    const along = pos + cat.offset;
    const c = Math.min(cat.n - 1, Math.floor(along / cat.slotW));
    const g = cat.layout.groupAt(c, (along - c * cat.slotW) / cat.slotW);
    if (g === undefined) return null;
    if (!cat.stacks) return { g, c };
    // In a stack, the colour is the segment under the pointer.
    const at = cat.across ? e.clientX - rect.left : e.clientY - rect.top;
    const sg = cat.stacks[c]?.find(x => at >= x.p0 && at <= x.p1);
    return sg ? { g: sg.g, c } : null;
  }

  /** A pass-rate bar's dies: how many pass and fail, and on which side of the limits the failures fell. */
  function passFailLine(pf: PassFailCells, values: readonly number[], units: readonly number[]): string {
    let pass = 0, low = 0, high = 0;
    for (const v of values) if (v === 100) pass++;
    if (pf.failSide) for (const u of units) { const s = pf.failSide[u]; if (s < 0) low++; else if (s > 0) high++; }
    const n = (k: number) => k.toLocaleString('en-GB');
    const sides = low + high > 0 ? ` (${n(low)} below the low limit · ${n(high)} above the high limit)` : '';
    return `${n(pass)} pass · ${n(values.length - pass)} fail${sides} · n = ${n(values.length)}`;
  }

  function cellTip(cell: { g: number; c: number }): string {
    const r = resolved!;
    const m = r.marks as Extract<NonNullable<typeof r.marks>, { type: 'box' | 'bar' }>;
    const noun = unitMany(r.level);
    const values = m.cells[cell.g][cell.c];
    // The colour group is named unless the category already names it (a ring coloured by ring).
    const parts = m.nest ? m.nest.parts[cell.c] : [m.categories[cell.c]];
    const group = r.groups.length > 1 && !parts.includes(groupLabel(cell.g)) ? ` · ${escHtml(groupLabel(cell.g))}` : '';
    const head = `<strong>${escHtml(m.categories[cell.c])}${group}</strong><br>`;
    if (values.length === 0) return `${head}no ${noun}`;
    // A cell of a table of wafers stands for the dies its rows count, not for the rows themselves.
    const dies = m.cellCount?.[cell.g][cell.c];
    const n = unitCount(dies ?? values.length, r.level);
    const open = (m.categoryItems && options.onOpenWafer ? `<br><em>click to ${escHtml(openThis())}</em>` : '')
      + (m.categoryItems && options.onWaferMenu ? WAFER_MENU_HINT : '');
    if (m.type === 'bar') {
      const v = m.values[cell.g][cell.c];
      const cum = m.cumulative ? `<br>${escHtml(`cumulative: ${m.cumulative[cell.c].toFixed(1)}% of the whole`)}` : '';
      // The passing and failing dies of a table's cell follow from its yield and its die count.
      const pass = dies !== undefined && Number.isFinite(v) ? Math.round((v / 100) * dies) : undefined;
      const detail = m.passFail
        ? (pass !== undefined ? `${pass.toLocaleString('en-GB')} pass · ${(dies! - pass).toLocaleString('en-GB')} fail · n = ${dies!.toLocaleString('en-GB')}` : passFailLine(m.passFail, values, m.cellUnits[cell.g][cell.c]))
        : n;
      return `${head}${escHtml(`${r.y!.label}: ${fmtAxisValue(r.y!, v)}`)}<br>${escHtml(detail)}${cum}${open}`;
    }
    const q = fiveNumberSummary(Float64Array.from(values));
    return `${head}${(['max', 'q3', 'median', 'q1', 'min'] as const).map(k => escHtml(`${{ max: 'max', q3: 'upper quartile', median: 'median', q1: 'lower quartile', min: 'min' }[k]}: ${fmtAxisValue(r.y!, q[k])}`)).join('<br>')}<br>${escHtml(n)}${open}`;
  }

  // ── line ──
  function drawLine(): void {
    const m = resolved?.marks;
    if (!resolved || !canvas || !resolved.x || !resolved.y || !m || m.type !== 'line') return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const { w, h, plotW, plotH } = dims();
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    const xLines = linesOf(resolved.x), yLines = linesOf(resolved.y);
    const x = makeScale(withLimits(spanOf(m.xs, resolved.x), xLines, resolved.x), zoomAxis('x', resolved.x));
    // Zoomed in along X, the values axis fits the points in view, so a closer look is not a flat line.
    const inView = (k: number) => !zoom.x || (m.xs[k] >= zoom.x[0] && m.xs[k] <= zoom.x[1]);
    const seen = (rows: number[][]) => rows.flatMap(row => row.filter((_, k) => inView(k)));
    const bandValues = m.band ? [...seen(m.band.lo), ...seen(m.band.hi)] : [];
    const y = makeScale(withLimits(spanOf([...seen(m.values), ...bandValues].filter(Number.isFinite), resolved.y), yLines, resolved.y), resolved.y);
    geometry = { x, y, plotW, plotH };
    drawFrame(ctx, theme, w, h, plotW, plotH, x, y, resolved.x, resolved.y);
    drawLimits(ctx, theme.limitLine, plotW, plotH, x, xLines, resolved.x, 'x');
    drawLimits(ctx, theme.limitLine, plotW, plotH, y, yLines, resolved.y, 'y');
    clipMarks(ctx, plotW, plotH);
    lineX = m.xs.map(v => LEFT + x.frac(v) * plotW);
    // Each colour's band under its line: a filled run of the X values with both ends known, broken where one is not.
    if (m.band) {
      const yPx = (v: number) => TOP + (1 - y.frac(v)) * plotH;
      m.band.lo.forEach((lo, g) => {
        if (active.size > 0 && !active.has(g)) return;
        const hi = m.band!.hi[g];
        ctx.save();
        ctx.fillStyle = colorOf(g);
        ctx.globalAlpha = 0.16;
        let run: number[] = [];
        const flush = () => {
          // A lone point has no width to fill: its band is a bar from low to high, capped.
          if (run.length === 1) {
            const i = run[0], x0 = lineX[i];
            ctx.globalAlpha = 0.55; ctx.strokeStyle = colorOf(g); ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x0, yPx(lo[i])); ctx.lineTo(x0, yPx(hi[i]));
            ctx.moveTo(x0 - 4, yPx(lo[i])); ctx.lineTo(x0 + 4, yPx(lo[i])); ctx.moveTo(x0 - 4, yPx(hi[i])); ctx.lineTo(x0 + 4, yPx(hi[i]));
            ctx.stroke();
            ctx.globalAlpha = 0.16;
          } else if (run.length) {
            ctx.beginPath();
            run.forEach((i, k) => { if (k === 0) ctx.moveTo(lineX[i], yPx(hi[i])); else ctx.lineTo(lineX[i], yPx(hi[i])); });
            for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(lineX[run[k]], yPx(lo[run[k]]));
            ctx.closePath();
            ctx.fill();
          }
          run = [];
        };
        lo.forEach((v, i) => { if (Number.isFinite(v) && Number.isFinite(hi[i])) run.push(i); else flush(); });
        flush();
        ctx.restore();
      });
    }
    m.values.forEach((series, g) => {
      if (active.size > 0 && !active.has(g)) return;
      ctx.strokeStyle = colorOf(g); ctx.fillStyle = colorOf(g); ctx.lineWidth = 2;
      let pen = false;
      ctx.beginPath();
      series.forEach((v, i) => {
        if (!Number.isFinite(v)) { pen = false; return; }
        const px = lineX[i], py = TOP + (1 - y.frac(v)) * plotH;
        if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        pen = true;
      });
      ctx.stroke();
      series.forEach((v, i) => {
        if (!Number.isFinite(v)) return;
        ctx.beginPath(); ctx.arc(lineX[i], TOP + (1 - y.frac(v)) * plotH, hoveredLine === i ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      });
    });
    if (hoveredLine >= 0) {
      ctx.lineWidth = 1; ctx.strokeStyle = theme.textMuted;
      ctx.beginPath(); ctx.moveTo(lineX[hoveredLine], TOP); ctx.lineTo(lineX[hoveredLine], TOP + plotH); ctx.stroke();
    }
  }

  function lineTip(e: MouseEvent): string | null {
    const m = resolved?.marks;
    if (!m || m.type !== 'line' || !canvas || !resolved?.x || lineX.length === 0) return null;
    const mx = e.clientX - canvas.getBoundingClientRect().left;
    let best = -1, bestD = 24;
    lineX.forEach((px, i) => { const d = Math.abs(px - mx); if (d < bestD) { bestD = d; best = i; } });
    hoveredLine = best;
    if (best < 0) return null;
    const rows = m.values.map((series, g) => ({ g, v: series[best], n: m.counts[g][best] })).filter(r => Number.isFinite(r.v) && (active.size === 0 || active.has(r.g)));
    return `<strong>${escHtml(`${resolved.x.label}: ${xValueText(resolved.x, m.xs[best])}`)}</strong><br>`
      + rows.map(r => {
        const lo = m.band?.lo[r.g][best], hi = m.band?.hi[r.g][best];
        const band = lo !== undefined && hi !== undefined && Number.isFinite(lo) && Number.isFinite(hi) ? `, band ${fmt(lo, resolved!.y!.unit)} to ${fmt(hi, resolved!.y!.unit)}` : '';
        return escHtml(`${resolved!.groups.length > 1 ? `${groupLabel(r.g)}: ` : ''}${fmtAxisValue(resolved!.y!, r.v)}${band} (${unitCount(r.n, resolved!.level)})`);
      }).join('<br>')
      + (options.onWaferMenu && lineWaferAt(best) !== undefined ? WAFER_MENU_HINT : '');
  }

  /** The one wafer a line's point at X index `i` stands for (a trend in wafer order), or undefined when it pools several. */
  function lineWaferAt(i: number): number | undefined {
    const m = resolved?.marks;
    if (m?.type !== 'line') return undefined;
    const items = new Set(m.cellUnits.flatMap((perX, g) => (active.size > 0 && !active.has(g) ? [] : (perX[i] ?? []).map(u => m.unit(u).item))));
    return items.size === 1 ? [...items][0] : undefined;
  }

  // ── probability ──
  function drawProbability(): void {
    const m = resolved?.marks;
    if (!resolved || !canvas || !resolved.x || !resolved.y || m?.type !== 'probability') return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const { w, h, plotW, plotH } = dims();
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    const linear = resolved.spec.probabilityAxis === 'linear';
    const shown = m.values.map((_, g) => g).filter(g => m.values[g].length > 0 && (active.size === 0 || active.has(g)));
    // The vertical axis reaches the smallest plotting position of the largest group, and at least 1% to 99%.
    const nMax = Math.max(1, ...shown.map(g => m.values[g].length));
    const pEdge = Math.min(0.01, probabilityPosition(0, nMax));
    const at = (p: number) => (linear ? p : normalQuantile(p));
    const lo = linear ? 0 : at(pEdge), hi = linear ? 1 : at(1 - pEdge);
    const pad = linear ? 0 : (hi - lo) * 0.03;
    const y = makeScale([lo - pad, hi + pad], { label: resolved.y.label, scale: 'linear', min: lo - pad, max: hi + pad });
    // Share ticks no closer than a line of text, kept outward from 50% so the middle is always labelled.
    const candidates = linear ? [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] : PROBABILITY_TICKS.filter(p => p >= pEdge && p <= 1 - pEdge);
    const ticks: Array<{ at: number; label: string }> = [];
    const px = (v: number) => TOP + (1 - y.frac(v)) * plotH;
    const mid = candidates.indexOf(0.5);
    ticks.push({ at: at(0.5), label: percentLabel(0.5) });
    for (const side of [candidates.slice(mid + 1), candidates.slice(0, mid).reverse()]) {
      let last = px(at(0.5));
      for (const p of side) {
        const yv = px(at(p));
        if (Math.abs(yv - last) < 16) continue;
        ticks.push({ at: at(p), label: percentLabel(p) });
        last = yv;
      }
    }
    const xLines = linesOf(resolved.x);
    const x = makeScale(withLimits(spanOf(shown.flatMap(g => [m.values[g][0], m.values[g][m.values[g].length - 1]]), resolved.x), xLines, resolved.x), zoomAxis('x', resolved.x));
    geometry = { x, y, plotW, plotH };
    drawFrame(ctx, theme, w, h, plotW, plotH, x, y, resolved.x, resolved.y, ticks);
    drawLimits(ctx, theme.limitLine, plotW, plotH, x, xLines, resolved.x, 'x');
    clipMarks(ctx, plotW, plotH);

    drawn = [];
    ctx.save();
    ctx.beginPath(); ctx.rect(LEFT, TOP, plotW, plotH); ctx.clip();
    for (const g of shown) {
      const vs = m.values[g], n = vs.length;
      const idx = probabilitySample(n);
      ctx.strokeStyle = colorOf(g); ctx.fillStyle = colorOf(g);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      idx.forEach((k, j) => {
        const cx = LEFT + x.frac(vs[k]) * plotW, cy = px(at(probabilityPosition(k, n)));
        if (j === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
        const key = g * 2 ** 26 + k;
        let point = probabilityPoints.get(key);
        if (!point) {
          const { item, die } = m.unit(m.units[g][k]);
          point = { x: vs[k], y: probabilityPosition(k, n), group: g, item, die };
          probabilityPoints.set(key, point);
        }
        drawn.push({ p: point, cx, cy });
      });
      ctx.stroke();
      // Small groups show each value as a point; a large one is a curve.
      if (n <= 300) for (const k of idx) { ctx.beginPath(); ctx.arc(LEFT + x.frac(vs[k]) * plotW, px(at(probabilityPosition(k, n))), 2.5, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
    if (selected.size > 0) {
      ctx.lineWidth = 1.5; ctx.strokeStyle = theme.text;
      let n = 0;
      for (const p of selected) {
        if (active.size > 0 && !active.has(p.group)) continue;
        if (++n > SAMPLE_LIMIT) break;
        ctx.beginPath(); ctx.arc(LEFT + x.frac(p.x) * plotW, px(at(p.y)), 4, 0, Math.PI * 2); ctx.stroke();
      }
    }
    const hot = hovered ? drawn.find(d => d.p === hovered) : undefined;
    if (hot) { ctx.beginPath(); ctx.arc(hot.cx, hot.cy, 5, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = theme.text; ctx.stroke(); }
  }

  function describeProbabilityPoint(p: PlotPoint): string {
    const r = resolved!;
    const m = r.marks as Extract<NonNullable<typeof r.marks>, { type: 'probability' }>;
    const n = m.values[p.group].length;
    const rank = Math.round(p.y * n + 0.5);
    const wafer = options.waferLabel(p.item);
    const where = p.die && p.die.x !== undefined ? `die (${p.die.x}, ${p.die.y})` : '';
    const head = [wafer, where].filter(Boolean).join(' · ');
    return (head ? `<strong>${escHtml(head)}</strong><br>` : '')
      + escHtml(`${r.x!.label}: ${xValueText(r.x!, p.x)}`) + '<br>'
      // The rank is the fact; the share is where (rank − ½) / n puts it on the axis, not a count at or below.
      + escHtml(`rank ${rank.toLocaleString('en-GB')} of ${n.toLocaleString('en-GB')}, plotted at ${+(p.y * 100).toPrecision(3)}%`)
      + (r.groups.length > 1 ? `<br>${escHtml(groupLabel(p.group))}` : '')
      + (options.onOpenWafer ? `<br><em>click to ${escHtml(openThis())}</em>` : '')
      + (options.onWaferMenu && !p.die ? WAFER_MENU_HINT : '');
  }

  // ── heatmap ──
  /** Where the heatmap's grid was drawn, for hover and click. */
  let heat: { left: number; cw: number; ch: number; rows: number; cols: number } | undefined;
  let hoveredHeat: { r: number; c: number } | null = null;

  function drawHeatmap(): void {
    const m = resolved?.marks;
    if (!resolved || !canvas || m?.type !== 'heatmap') return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const probe = canvas.getContext('2d');
    let rowW = 0, colW = 0;
    if (probe) {
      probe.font = `${fontPx(-1)}px system-ui, sans-serif`;
      rowW = maxOf(m.rows.map(t => probe.measureText(t.length > 24 ? `${t.slice(0, 23)}…` : t).width));
      colW = maxOf(m.cols.map(t => probe.measureText(t.length > 22 ? `${t.slice(0, 21)}…` : t).width));
    }
    // Room for the row labels at the left; the column labels slant when flat ones would collide.
    const left = Math.min(180, Math.max(LEFT, rowW + 24));
    const slot = Math.max(8, body.clientWidth - left - RIGHT) / Math.max(1, m.cols.length);
    const rotate = colW + 8 > slot;
    bottomMargin = rotate ? BOTTOM + Math.min(110, colW * 0.72) : BOTTOM;
    const { w, h } = dims();
    const plotW = Math.max(10, w - left - RIGHT), plotH = Math.max(10, h - TOP - bottomMargin);
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    const cw = plotW / m.cols.length, ch = plotH / m.rows.length;
    heat = { left, cw, ch, rows: m.rows.length, cols: m.cols.length };
    const scale = resolved.colorScale;
    const gradient = plotGradient(resolved.spec.colorGradient, resolved.spec.colorReverse, scale?.diverging, scale?.rating, { card: theme.bg, text: theme.text }, scale?.counts, options.readerColors);
        ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    for (let r = 0; r < m.rows.length; r++) {
      for (let c = 0; c < m.cols.length; c++) {
        const v = m.values[r][c];
        const x0 = left + c * cw, y0 = TOP + r * ch;
        const fill = Number.isFinite(v) && scale ? gradient(scaleT(scale, v)) : theme.track;
        ctx.fillStyle = fill;
        ctx.fillRect(x0, y0, cw, ch);
        // The value itself, where the cell has room for it: dark text on a light cell, white on a dark one.
        if (Number.isFinite(v) && cw >= 40 && ch >= 16) {
          const dark = darkTextOnColor(fill);
          ctx.fillStyle = dark ? '#1a1a1a' : '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          fillTextOnHalo(ctx, cellText(v, scale?.unit, scale?.integer), x0 + cw / 2, y0 + ch / 2, dark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)');
        }
      }
    }
    // A line between the cells, a frame round the whole and a tick at each row and column, so a pale or empty cell reads as a
    // cell against the card and each label is tied to its row or column.
    ctx.lineWidth = 1; ctx.setLineDash([]);
    ctx.strokeStyle = theme.border;
    ctx.beginPath();
    for (let r = 1; r < m.rows.length; r++) { const y = Math.round(TOP + r * ch) + 0.5; ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); }
    for (let c = 1; c < m.cols.length; c++) { const x = Math.round(left + c * cw) + 0.5; ctx.moveTo(x, TOP); ctx.lineTo(x, TOP + plotH); }
    ctx.stroke();
    ctx.strokeStyle = theme.textMuted;
    ctx.strokeRect(left + 0.5, TOP + 0.5, plotW - 1, plotH - 1);
    ctx.beginPath();
    for (let r = 0; r < m.rows.length; r++) { const y = Math.round(TOP + (r + 0.5) * ch) + 0.5; ctx.moveTo(left - 4, y); ctx.lineTo(left, y); }
    for (let c = 0; c < m.cols.length; c++) { const x = Math.round(left + (c + 0.5) * cw) + 0.5; ctx.moveTo(x, TOP + plotH); ctx.lineTo(x, TOP + plotH + 4); }
    ctx.stroke();
    if (hoveredHeat) { ctx.lineWidth = 2; ctx.strokeStyle = theme.text; ctx.strokeRect(left + hoveredHeat.c * cw, TOP + hoveredHeat.r * ch, cw, ch); }
    // Row labels at the left, column labels below, and the two axis titles.
    ctx.fillStyle = theme.textMuted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    m.rows.forEach((t, r) => ctx.fillText(t.length > 24 ? `${t.slice(0, 23)}…` : t, left - 8, TOP + (r + 0.5) * ch));
    m.cols.forEach((t, c) => {
      const text = t.length > 22 ? `${t.slice(0, 21)}…` : t, cx = left + (c + 0.5) * cw;
      if (rotate) { ctx.save(); ctx.translate(cx, TOP + plotH + 8); ctx.rotate(-Math.PI / 4); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(text, 0, 0); ctx.restore(); }
      else { ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(text, cx, TOP + plotH + 7); }
    });
    ctx.font = `${fontPx(0)}px system-ui, sans-serif`; ctx.fillStyle = theme.text;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(resolved.x?.label ?? '', left + plotW / 2, h - 6);
  }

  function heatAt(e: MouseEvent): { r: number; c: number } | null {
    if (!heat || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const c = Math.floor((e.clientX - rect.left - heat.left) / heat.cw), r = Math.floor((e.clientY - rect.top - TOP) / heat.ch);
    return r >= 0 && r < heat.rows && c >= 0 && c < heat.cols ? { r, c } : null;
  }

  function heatTip(cell: { r: number; c: number }): string {
    const r = resolved!;
    const m = r.marks as Extract<NonNullable<typeof r.marks>, { type: 'heatmap' }>;
    const v = m.values[cell.r][cell.c], n = m.cellUnits[cell.r][cell.c].length;
    return `<strong>${escHtml(`${m.rows[cell.r]} · ${m.cols[cell.c]}`)}</strong><br>`
      + (Number.isFinite(v) ? escHtml(`${r.colorScale?.label ?? 'Count'}: ${cellText(v, r.colorScale?.unit, r.colorScale?.integer)}`) + '<br>' : '')
      + escHtml(unitCount(n, r.level))
      + (n && options.onSelectPoints ? `<br><em>click or right-click to ${escHtml(options.selectActionLabel ?? 'chart or tabulate them')}</em>` : '');
  }

  // ── control chart ──
  function drawControl(): void {
    const m = resolved?.marks;
    if (!resolved || !canvas || !resolved.x || !resolved.y || m?.type !== 'control') return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const { w, h, plotW, plotH } = dims();
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    const L = m.limits;
    const yLines = linesOf(resolved.y);
    const x = makeScale(spanOf(m.xs, resolved.x), zoomAxis('x', resolved.x));
    const seenValues = zoom.x ? m.values.filter((_, k) => m.xs[k] >= zoom.x![0] && m.xs[k] <= zoom.x![1]) : m.values;
    const y = makeScale(withLimits(spanOf([...seenValues, L.ucl, L.lcl], resolved.y), yLines, resolved.y), resolved.y);
    geometry = { x, y, plotW, plotH };
    drawFrame(ctx, theme, w, h, plotW, plotH, x, y, resolved.x, resolved.y);
    drawLimits(ctx, theme.limitLine, plotW, plotH, y, yLines, resolved.y, 'y');
    clipMarks(ctx, plotW, plotH);
    const px = (k: number) => LEFT + x.frac(m.xs[k]) * plotW, py = (v: number) => TOP + (1 - y.frac(v)) * plotH;
    // The centre and the ±1σ, ±2σ zones faint, the ±3σ control limits dashed and labelled.
    ctx.save();
    ctx.beginPath(); ctx.rect(LEFT, TOP, plotW, plotH); ctx.clip();
    const hline = (v: number, dash: number[], alpha: number, width = 1) => {
      ctx.globalAlpha = alpha; ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = theme.text;
      ctx.beginPath(); ctx.moveTo(LEFT, py(v)); ctx.lineTo(LEFT + plotW, py(v)); ctx.stroke();
    };
    for (const k of [-2, -1, 1, 2]) hline(L.centre + k * L.sigma, [2, 4], 0.25);
    hline(L.centre, [], 0.6, 1.5);
    hline(L.ucl, [6, 4], 0.85); hline(L.lcl, [6, 4], 0.85);
    ctx.restore();
    ctx.fillStyle = theme.textMuted; ctx.font = `${fontPx(-1)}px system-ui, sans-serif`; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    const fmtY = (v: number) => fmt(v, resolved!.y!.unit);
    ctx.fillText(`UCL ${fmtY(L.ucl)}`, LEFT + plotW - 4, py(L.ucl) - 2);
    ctx.textBaseline = 'top';
    ctx.fillText(`LCL ${fmtY(L.lcl)}`, LEFT + plotW - 4, py(L.lcl) + 2);
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Centre ${fmtY(L.centre)}`, LEFT + plotW - 4, py(L.centre) - 2);
    // The baseline's end, when the limits come from the first points only.
    if (L.baseline < m.values.length) {
      const bx = (px(L.baseline - 1) + px(L.baseline)) / 2;
      ctx.save(); ctx.strokeStyle = theme.textMuted; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(bx, TOP); ctx.lineTo(bx, TOP + plotH); ctx.stroke(); ctx.restore();
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('limits from here ←', LEFT + 4, TOP + 2);
    }
    // The values joined in order; a point breaking a rule in the error colour, its rule numbers above it.
    ctx.strokeStyle = colorOf(0); ctx.lineWidth = 1.5; ctx.setLineDash([]);
    const filtered = active.size > 0;
    const groupAt = (k: number): number => m.group?.[k] ?? 0;
    if (!filtered) {
      ctx.beginPath(); m.values.forEach((v, k) => { if (k === 0) ctx.moveTo(px(k), py(v)); else ctx.lineTo(px(k), py(v)); }); ctx.stroke();
    } else {
      // The line stays one series in order, so the limits mean the same thing; a stretch of it that does not join two chosen
      // colours is dimmed, and the chosen stretches are drawn over it, so the chosen wafers stand out from the line as well.
      for (const lit of [false, true]) {
        ctx.globalAlpha = lit ? 1 : 0.2;
        ctx.beginPath();
        for (let k = 1; k < m.values.length; k++) {
          if ((active.has(groupAt(k - 1)) && active.has(groupAt(k))) !== lit) continue;
          ctx.moveTo(px(k - 1), py(m.values[k - 1])); ctx.lineTo(px(k), py(m.values[k]));
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const broken = new Map(m.violations.map(v => [v.index, v.rules]));
    drawn = [];
    m.values.forEach((v, k) => {
      const rules = broken.get(k);
      const g = groupAt(k);
      // A colour switched off in the legend dims its points, as the other charts do; a chosen colour's points are larger and
      // ringed, as the dimming of small dots beside a full-strength line is hard to see.
      const chosen = filtered && active.has(g);
      const dim = filtered && !chosen;
      ctx.globalAlpha = dim ? 0.2 : 1;
      // A rule break stays the alert colour.
      ctx.beginPath(); ctx.arc(px(k), py(v), (rules ? 4.5 : 3) + (chosen ? 1.5 : 0), 0, Math.PI * 2);
      ctx.fillStyle = rules ? theme.alert : colorOf(g); ctx.fill();
      if (chosen) { ctx.lineWidth = 1.5; ctx.strokeStyle = theme.text; ctx.stroke(); }
      if (rules) { ctx.fillStyle = theme.alert; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(rules.join(','), px(k), py(v) - (chosen ? 8 : 6)); }
      ctx.globalAlpha = 1;
      drawn.push({ p: { x: m.xs[k], y: v, group: g, item: m.items[k] }, cx: px(k), cy: py(v) });
    });
    const hot = hovered ? drawn.find(d => d.p === hovered) : undefined;
    if (hot) { ctx.beginPath(); ctx.arc(hot.cx, hot.cy, 6, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = theme.text; ctx.stroke(); }
  }

  function describeControlPoint(p: PlotPoint): string {
    const r = resolved!;
    const m = r.marks as Extract<NonNullable<typeof r.marks>, { type: 'control' }>;
    const k = m.items.indexOf(p.item);
    const z = (p.y - m.limits.centre) / m.limits.sigma;
    const rules = m.violations.find(v => v.index === k)?.rules;
    return `<strong>${escHtml(options.waferLabel(p.item))}</strong><br>`
      + escHtml(`${r.y!.label}: ${fmt(p.y, r.y!.unit)} (${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(1)}σ)`)
      + (rules ? `<br>${escHtml(`breaks rule ${rules.map(n => `${n} (${CONTROL_RULE_TEXT[n]})`).join(', ')}`)}` : '')
      + (options.onOpenWafer ? `<br><em>click to ${escHtml(openThis())}</em>` : '');
  }

  // ── goal plot ──
  function drawGoal(): void {
    const m = resolved?.marks;
    if (!resolved || !canvas || !resolved.x || !resolved.y || m?.type !== 'goal') return;
    applyCanvasFlow(canvas, above ?? 0);
    const theme = resolveChartCanvasColors(card);
    const { w, h, plotW, plotH } = dims();
    const prep = prepareCanvas(canvas, card, w, h);
    if (!prep) return;
    const { ctx } = prep;
    // Symmetric about a centred mean, from zero spread, wide enough for the Ppk 1 triangle.
    const reach = Math.max(0.5, ...m.points.map(p => Math.abs(p.x)));
    const x = makeScale([-reach, reach], { ...resolved.x, min: resolved.x.min ?? -reach * 1.05, max: resolved.x.max ?? reach * 1.05 });
    const y = makeScale([0, ...m.points.map(p => p.y), 1 / 6], { ...resolved.y, min: resolved.y.min ?? 0 }, { floorAtZero: true });
    geometry = { x, y, plotW, plotH };
    drawFrame(ctx, theme, w, h, plotW, plotH, x, y, resolved.x, resolved.y);
    const px = (v: number) => LEFT + x.frac(v) * plotW, py = (v: number) => TOP + (1 - y.frac(v)) * plotH;
    ctx.save();
    ctx.beginPath(); ctx.rect(LEFT, TOP, plotW, plotH); ctx.clip();
    ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    const contours: Array<[number, number[]]> = [[1, [6, 4]], [1.33, []]];
    for (const [ppk, dash] of contours) {
      const apex = 1 / (6 * ppk);
      ctx.strokeStyle = theme.textMuted; ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(px(-0.5), py(0)); ctx.lineTo(px(0), py(apex)); ctx.lineTo(px(0.5), py(0)); ctx.stroke();
      ctx.fillStyle = theme.textMuted; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(`Ppk ${ppk}`, px(0) + 4, py(apex) - 2);
    }
    ctx.restore();
    drawn = [];
    const shown = m.points.filter(p => active.size === 0 || active.has(p.group));
    for (const p of shown) {
      ctx.beginPath(); ctx.arc(px(p.x), py(p.y), 4, 0, Math.PI * 2); ctx.fillStyle = colorOf(p.group); ctx.fill();
      drawn.push({ p: { x: p.x, y: p.y, group: p.group, item: -1, value: p.testNumber }, cx: px(p.x), cy: py(p.y) });
    }
    // The tests outside the Ppk 1 triangle are named, worst first, each beside its point where the text clears every point
    // and every name already placed; a crowded one, and every test at Ppk 1 or better, goes unnamed (hover names it), so the
    // names that are drawn can be read and are the ones to act on.
    const taken: LabelBox[] = shown.map(p => ({ x0: px(p.x) - 5, x1: px(p.x) + 5, y0: py(p.y) - 5, y1: py(p.y) + 5 }));
    const fit = { x0: LEFT, x1: LEFT + plotW, y0: TOP, y1: TOP + plotH };
    const clear = (b: LabelBox) => b.x0 >= fit.x0 && b.x1 <= fit.x1 && b.y0 >= fit.y0 && b.y1 <= fit.y1
      && !taken.some(t => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);
    const rowH = fontPx(-1) + 2;
    ctx.fillStyle = theme.text; ctx.textBaseline = 'middle';
    for (const p of [...shown].filter(q => q.ppk < 1).sort((a, b) => a.ppk - b.ppk)) {
      const cx = px(p.x), cy = py(p.y), tw = ctx.measureText(p.label).width;
      const spots: Array<[number, number, CanvasTextAlign]> = [[cx + 7, cy, 'left'], [cx - 7, cy, 'right'], [cx, cy - 13, 'center'], [cx, cy + 13, 'center']];
      for (const [tx, ty, align] of spots) {
        const x0 = align === 'left' ? tx : align === 'right' ? tx - tw : tx - tw / 2;
        const box = { x0, x1: x0 + tw, y0: ty - rowH / 2, y1: ty + rowH / 2 };
        if (!clear(box)) continue;
        taken.push(box);
        ctx.textAlign = align; ctx.fillText(p.label, tx, ty);
        break;
      }
    }
    const hot = hovered ? drawn.find(d => d.p === hovered) : undefined;
    if (hot) { ctx.beginPath(); ctx.arc(hot.cx, hot.cy, 6, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = theme.text; ctx.stroke(); }
  }

  function describeGoalPoint(p: PlotPoint): string {
    const r = resolved!;
    const m = r.marks as Extract<NonNullable<typeof r.marks>, { type: 'goal' }>;
    const g = m.points.find(q => q.testNumber === p.value && q.group === p.group);
    if (!g) return '';
    return `<strong>${escHtml(g.label)}</strong>${r.groups.length > 1 ? ` · ${escHtml(groupLabel(g.group))}` : ''}<br>`
      + escHtml(`Ppk ${g.ppk.toFixed(2)} · ${unitCount(g.n, 'die')}`) + '<br>'
      + escHtml(`mean ${g.x >= 0 ? '+' : '−'}${Math.abs(g.x * 100).toFixed(1)}% of the window from its centre, σ ${(g.y * 100).toFixed(1)}% of it (${g.basis === 'spec' ? 'spec' : 'test'} limits)`);
  }

  /**
   * Show the rows' scrollbar beside the plot area, the height of the rows in view, when `scrolls`; hide it otherwise. Its
   * content is as tall as every row, so its own thumb and track say how many there are and where the view is.
   */
  function placeRowBar(scrolls: boolean, along: number, offset: number, plotRight: number, plotH: number, across = true, plotW = 0, h = 0): void {
    if (!rowBar || !canvas) return;
    rowBar.style.display = scrolls ? 'block' : 'none';
    if (!scrolls) return;
    if (across) {
      Object.assign(rowBar.style, {
        top: `${canvas.offsetTop + TOP}px`, height: `${plotH}px`, left: `${canvas.offsetLeft + LEFT + plotRight + 1}px`,
      } as Partial<CSSStyleDeclaration>);
      (rowBar.firstElementChild as HTMLElement).style.height = `${along}px`;
      if (Math.abs(rowBar.scrollTop - offset) >= 1) rowBar.scrollTop = offset;
    } else {
      // Up, the categories scroll sideways: the bar runs along the foot of the plot's width.
      Object.assign(rowBar.style, {
        left: `${canvas.offsetLeft + LEFT}px`, width: `${plotW}px`, top: `${canvas.offsetTop + h - 12}px`,
      } as Partial<CSSStyleDeclaration>);
      (rowBar.firstElementChild as HTMLElement).style.width = `${along}px`;
      if (Math.abs(rowBar.scrollLeft - offset) >= 1) rowBar.scrollLeft = offset;
    }
  }

  /**
   * The canvas Save as PNG (and a presentation) takes: the chart as drawn, or, when its rows scroll, a copy drawn with every
   * row, after which the chart is drawn again as it was, at the same place in its rows.
   */
  function pictureCanvas(): HTMLCanvasElement | null {
    const live = chartCanvasOf(card);
    if (!live || !rowBar || rowBar.style.display === 'none') return live;
    const keep = rowScroll;
    pictureAllRows = true;
    try {
      draw();
      const copy = live.ownerDocument.createElement('canvas');
      copy.width = live.width;
      copy.height = live.height;
      copy.dataset.wmapPixelRatio = String(live.width / (live.clientWidth || live.width));
      copy.getContext('2d')?.drawImage(live, 0, 0);
      return copy;
    } finally {
      pictureAllRows = false;
      rowScroll = keep;
      draw();
    }
  }

  // ── zoom ──
  const hasZoom = (): boolean => !!(zoom.x || zoom.y);
  /** The axes a zoom acts on: X for an ordered chart (a line, a control chart, a histogram, a probability plot), both for a scatter. */
  const zoomRoles = (): Array<'x' | 'y'> => (resolved?.marks?.type === 'scatter' ? ['x', 'y'] : ['x']);
  const zoomable = (): boolean => {
    // A panel of a faceted plot shares its axes with the others, so it has none of its own to zoom.
    if (options.panel) return false;
    const t = resolved?.marks?.type;
    return t === 'scatter' || t === 'line' || t === 'control' || t === 'histogram' || t === 'probability';
  };
  /** What an axis spans with no zoom, noted while the chart is drawn whole. */
  function noteFull(): void {
    if (!geometry || hasZoom()) return;
    full.x = [geometry.x.lo, geometry.x.hi];
    full.y = [geometry.y.lo, geometry.y.hi];
  }
  /** The position along an axis (0 at its start) as a value, in the axis's own scale. */
  const valueAt = (s: Scale, f: number): number => {
    const t = s.reverse ? 1 - f : f;
    return s.log ? 10 ** (Math.log10(s.lo) + t * (Math.log10(s.hi) - Math.log10(s.lo))) : s.lo + t * (s.hi - s.lo);
  };
  /** A range moved or scaled in the axis's own space (the logarithm, on a log axis), then kept inside what the axis spans whole. */
  function fit(range: [number, number], whole: [number, number] | undefined, log: boolean): [number, number] | undefined {
    const f = (v: number) => (log ? Math.log10(Math.max(v, Number.MIN_VALUE)) : v);
    const back = (v: number) => (log ? 10 ** v : v);
    let [lo, hi] = [f(range[0]), f(range[1])];
    if (!whole) return [back(lo), back(hi)];
    const [wl, wh] = [f(whole[0]), f(whole[1])];
    const span = hi - lo;
    // As wide as the whole axis, or wider: no zoom at all.
    if (!(span > 0) || span >= (wh - wl) * 0.999) return undefined;
    // Too close to read (a thousandth of the whole): no closer.
    const least = (wh - wl) / 1000;
    if (span < least) { const mid = (lo + hi) / 2; lo = mid - least / 2; hi = mid + least / 2; }
    if (lo < wl) { hi += wl - lo; lo = wl; }
    if (hi > wh) { lo -= hi - wh; hi = wh; }
    return [back(lo), back(hi)];
  }
  function setZoom(next: { x?: [number, number]; y?: [number, number] }): void {
    zoom = {};
    if (geometry) for (const role of zoomRoles()) {
      const r = next[role];
      const fitted = r ? fit(r, full[role], geometry[role].log) : undefined;
      if (fitted) zoom[role] = fitted;
    }
    tooltip.style.display = 'none';
    hovered = null; hoveredLine = -1;
    draw();
  }
  function resetZoom(): void { if (hasZoom()) setZoom({}); }
  /** Zoom in or out about a point of the plot (as fractions of its width and height), by a factor on the range. */
  function zoomAbout(factor: number, fx: number, fy: number): void {
    if (!geometry) return;
    const next: { x?: [number, number]; y?: [number, number] } = {};
    for (const role of zoomRoles()) {
      const s = geometry[role], f = role === 'x' ? fx : fy;
      const c = valueAt(s, f);
      const lg = (v: number) => (s.log ? Math.log10(v) : v), bk = (v: number) => (s.log ? 10 ** v : v);
      const cc = lg(c);
      next[role] = [bk(cc - (cc - lg(s.lo)) * factor), bk(cc + (lg(s.hi) - cc) * factor)];
    }
    setZoom(next);
  }
  /** Move the view along the axes by a share of the range. */
  function panBy(dx: number, dy: number): void {
    if (!geometry || !hasZoom()) return;
    const next: { x?: [number, number]; y?: [number, number] } = { ...zoom };
    for (const role of zoomRoles()) {
      const z = zoom[role];
      if (!z) continue;
      const share = role === 'x' ? dx : dy;
      const s = geometry[role];
      const lg = (v: number) => (s.log ? Math.log10(v) : v), bk = (v: number) => (s.log ? 10 ** v : v);
      const shift = share * (lg(z[1]) - lg(z[0])) * (s.reverse ? -1 : 1);
      next[role] = [bk(lg(z[0]) + shift), bk(lg(z[1]) + shift)];
    }
    setZoom(next);
  }
  /** The Reset zoom button: there while a zoom is. */
  function syncZoomUi(): void {
    if (!zoomBtn || !canvas) return;
    zoomBtn.style.display = hasZoom() ? 'block' : 'none';
    Object.assign(zoomBtn.style, { top: `${canvas.offsetTop + TOP + 4}px`, right: `${RIGHT + 8}px` } as Partial<CSSStyleDeclaration>);
  }
  /**
   * Zoom for the numeric charts. Ctrl or Cmd + wheel (a trackpad pinch sends the same) zooms about the pointer; Shift + drag
   * zooms to the box; once zoomed, a sideways wheel (or Shift + wheel) moves along the axis; the keys do the same from the
   * canvas (+, −, the arrows; 0 or Esc resets); a double click or the button resets. The plain wheel stays the page's.
   */
  function wireZoom(): void {
    if (!canvas || !zoomable()) return;
    const cv = canvas;
    // Reachable by keyboard: every gesture has a key (WCAG 2.1.1), and the canvas is what holds the keys.
    cv.tabIndex = 0;
    cv.setAttribute('aria-label', `${card.dataset.wmapChartTitle ?? 'Chart'}. Plus and minus zoom, the arrow keys move once zoomed, 0 or Escape resets.`);
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Reset zoom';
    btn.dataset.wmapZoomReset = '1';
    btn.setAttribute('aria-label', 'Reset zoom');
    Object.assign(btn.style, { ...controlStyle('outlined'), position: 'absolute', display: 'none', zIndex: '3', fontSize: FONT.sub, padding: '1px 8px' } as Partial<CSSStyleDeclaration>);
    markNoPrint(btn);
    btn.addEventListener('click', () => { resetZoom(); cv.focus({ preventScroll: true }); });
    body.appendChild(btn);
    zoomBtn = btn;
    const frac = (e: { clientX: number; clientY: number }): { fx: number; fy: number } | undefined => {
      if (!geometry) return undefined;
      const rect = cv.getBoundingClientRect();
      return { fx: (e.clientX - rect.left - LEFT) / geometry.plotW, fy: 1 - (e.clientY - rect.top - TOP) / geometry.plotH };
    };
    cv.addEventListener('wheel', e => {
      const at = frac(e);
      if (!at) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        // A pinch on a trackpad arrives as many small steps (a few units each), a mouse wheel as a few large ones (about 100
        // each): the small steps count for more, or a whole pinch would hardly move the axis.
        const dy = e.deltaY * unit;
        const gain = Math.abs(dy) < 40 ? 0.012 : 0.002;
        zoomAbout(Math.min(1.6, Math.max(0.6, Math.exp(dy * gain))), at.fx, at.fy);
        return;
      }
      // Zoomed in, a sideways swipe (or Shift + wheel) moves along X. A swipe that is mostly up or down is the page's, even
      // when a trackpad adds a little sideways drift to it.
      const dx = e.deltaX * unit, dy = e.deltaY * unit;
      const d = e.shiftKey ? (dx || dy) : Math.abs(dx) > Math.abs(dy) ? dx : 0;
      if (zoom.x && d) { e.preventDefault(); panBy(d / geometry!.plotW, 0); }
    }, { passive: false });
    // Safari sends a pinch as gesture events, not as a wheel with Ctrl held.
    let pinchScale = 1;
    cv.addEventListener('gesturestart', (e: Event) => { e.preventDefault(); pinchScale = 1; });
    cv.addEventListener('gesturechange', (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
      const at = frac({ clientX: g.clientX ?? 0, clientY: g.clientY ?? 0 });
      if (!at || !g.scale || !(g.scale > 0)) return;
      zoomAbout(Math.min(1.6, Math.max(0.6, pinchScale / g.scale)), at.fx, at.fy);
      pinchScale = g.scale;
    });
    cv.addEventListener('dblclick', () => resetZoom());
    cv.addEventListener('mousedown', down => {
      cv.focus({ preventScroll: true });
      if (!down.shiftKey || down.button !== 0) return;
      const a = frac(down);
      if (!a || !geometry) return;
      // Shift + drag is the zoom's, not the selection's.
      down.stopImmediatePropagation();
      down.preventDefault();
      const rect = cv.getBoundingClientRect();
      const band = doc.createElement('div');
      Object.assign(band.style, { position: 'absolute', border: `1px dashed ${CLR.value}`, background: 'rgba(80,120,200,0.12)', pointerEvents: 'none', zIndex: '3' } as Partial<CSSStyleDeclaration>);
      markNoPrint(band);
      body.appendChild(band);
      const x0 = down.clientX - rect.left, y0 = down.clientY - rect.top;
      const place = (mx: number, my: number): void => {
        const l = Math.min(x0, mx), t = Math.min(y0, my);
        Object.assign(band.style, { left: `${cv.offsetLeft + l}px`, top: `${cv.offsetTop + t}px`, width: `${Math.abs(mx - x0)}px`, height: `${Math.abs(my - y0)}px` } as Partial<CSSStyleDeclaration>);
      };
      const onMove = (m: MouseEvent): void => place(m.clientX - rect.left, m.clientY - rect.top);
      const onUp = (up: MouseEvent): void => {
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', onUp);
        band.remove();
        const b = frac(up);
        if (!b || !geometry || Math.abs(up.clientX - down.clientX) < 6) return;
        const next: { x?: [number, number]; y?: [number, number] } = {};
        const xs = [valueAt(geometry.x, a.fx), valueAt(geometry.x, b.fx)];
        next.x = [minOf(xs), maxOf(xs)];
        if (zoomRoles().includes('y') && Math.abs(up.clientY - down.clientY) >= 6) {
          const ys = [valueAt(geometry.y, a.fy), valueAt(geometry.y, b.fy)];
          next.y = [minOf(ys), maxOf(ys)];
        } else if (zoomRoles().includes('y')) next.y = zoom.y;
        setZoom(next);
      };
      doc.addEventListener('mousemove', onMove);
      doc.addEventListener('mouseup', onUp);
    }, true);
    cv.addEventListener('keydown', e => {
      if (!geometry) return;
      const mid = { fx: 0.5, fy: 0.5 };
      if (e.key === 'Escape' || e.key === '0') { if (hasZoom()) { e.preventDefault(); e.stopPropagation(); resetZoom(); } return; }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAbout(0.7, mid.fx, mid.fy); return; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAbout(1 / 0.7, mid.fx, mid.fy); return; }
      if (!hasZoom()) return;
      const step = 0.2;
      if (e.key === 'ArrowLeft') { e.preventDefault(); panBy(-step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); panBy(step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); panBy(0, step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); panBy(0, -step); }
    });
  }

  /**
   * The room the vertical value axis's tick labels need on the left. A count or a sum written in full ("900,000") is wider
   * than the default margin leaves, and the axis title would be drawn over it.
   */
  function leftForValueAxis(): number {
    const r = resolved, m = r?.marks;
    if (!r || !m || !r.y?.plainNumbers || !canvas) return LEFT_DEFAULT;
    if ((m.type === 'bar' || m.type === 'box') && r.spec.orientation === 'horizontal') return LEFT_DEFAULT;
    if (m.type !== 'bar' && m.type !== 'box' && m.type !== 'line' && m.type !== 'scatter' && m.type !== 'control') return LEFT_DEFAULT;
    const mctx = canvas.getContext('2d');
    if (!mctx) return LEFT_DEFAULT;
    mctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
    let hi = maxOf(axisValues(r, 'y').map(Math.abs).concat(0));
    // A stack reaches the sum of its colours.
    if (m.type === 'bar' && m.stack === 'stack') {
      for (let c = 0; c < m.categories.length; c++) hi = Math.max(hi, m.values.reduce((t, row) => t + (Number.isFinite(row[c]) ? row[c] : 0), 0));
    }
    // The ticks run a little past the data; a label, a gap to the axis, and the title's own column.
    return Math.max(LEFT_DEFAULT, Math.ceil(mctx.measureText(fmtPlainNumber(hi * 1.1)).width + 4 + 28));
  }

  function draw(): void {
    paleQuantity = undefined;
    paintColorKey?.();
    if (rowBar) rowBar.style.display = 'none';
    // A legend of many colours (a wafer each, a test each) scrolls after a few lines in the grid rather than making the
    // card, and every card in its row, as tall as all its chips; expanded, it shows every chip.
    if (chipLegend && !hasFacets()) chipLegend.style.maxHeight = isExpandedCard(card) ? '' : `${LEGEND_GRID_MAX}px`;
    if (legend && options.panel) legend.style.display = isExpandedCard(card) ? 'flex' : 'none';
    LEFT = leftForValueAxis(); TOP = TOP_DEFAULT;
    const t = resolved?.marks?.type;
    if (t === 'scatter') drawScatter();
    else if (t === 'control') drawControl();
    else if (t === 'heatmap') drawHeatmap();
    else if (t === 'goal') drawGoal();
    else if (t === 'probability') drawProbability();
    else if (t === 'histogram') drawHistogram();
    else if (t === 'box' || t === 'bar') drawCategorical();
    else if (t === 'line') drawLine();
    noteFull();
    syncZoomUi();
    unclipMarks();
  }

  function describePoint(p: PlotPoint): string {
    const r = resolved!;
    const wafer = options.waferLabel(p.item);
    const where = p.die && p.die.x !== undefined ? `die (${p.die.x}, ${p.die.y})` : '';
    const head = [wafer, where].filter(Boolean).join(' · ');
    const val = (axis: ResolvedAxis, v: number) => `${axis.label}: ${fmtAxisValue(axis, v)}`;
    return (head ? `<strong>${escHtml(head)}</strong><br>` : '')
      + escHtml(val(r.x!, p.x)) + '<br>' + escHtml(val(r.y!, p.y))
      + (r.colorScale && p.value !== undefined ? `<br>${escHtml(`${r.colorScale.label}: ${fmt(p.value, r.colorScale.unit)}`)}` : '')
      + (r.groups.length > 1 ? `<br>${escHtml(groupLabel(p.group))}` : '')
      + (options.onOpenWafer ? `<br><em>click to ${escHtml(openThis())}</em>` : '');
  }

  function histogramTip(e: MouseEvent): string | null {
    if (!histogram || !geometry || !resolved?.x) return null;
    const rect = canvas!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const t = (mx - LEFT) / geometry.plotW;
    if (t < 0 || t > 1) return null;
    const u = geometry.x.reverse ? 1 - t : t;
    const { edges, counts } = histogram;
    const bins = edges.length - 1;
    const b = Math.min(bins - 1, Math.max(0, Math.floor(u * bins)));
    hoveredBin = b;
    const axis = resolved.x;
    const lines = counts.map((c, g) => ({ g, n: c[b] })).filter(r => r.n > 0 && (active.size === 0 || active.has(r.g)));
    return `<strong>${escHtml(`${fmtAxisValue(axis, edges[b])} to ${fmtAxisValue(axis, edges[b + 1])}`)}</strong><br>`
      + (lines.length ? lines.map(r => {
        const share = resolved!.spec.histNorm === 'percent' ? ` (${histogram!.heights[r.g][b].toFixed(1)}% of ${resolved!.groups.length > 1 ? 'its colour' : 'them'})` : '';
        return escHtml(`${resolved!.groups.length > 1 ? `${groupLabel(r.g)}: ` : ''}${unitCount(r.n, resolved!.level)}${share}`);
      }).join('<br>') : 'none');
  }

  /**
   * Draws the colour key's strip again with the theme the card has now. The strip is first drawn when the key is built, which
   * can be before the card is in the page (its colours then read as a light card's), so every draw does it again.
   */
  let paintColorKey: (() => void) | undefined;

  /** The key to a continuous colour: its name, a gradient strip, and the range the strip spans. */
  function colorbar(scale: NonNullable<ResolvedPlot['colorScale']>): HTMLElement {
    const row = doc.createElement('div');
    row.dataset.wmapPlotColorbar = '1';
    Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: SPACE.md, marginTop: SPACE.md, marginBottom: SPACE.xl, fontSize: FONT.body, color: CLR.label } as Partial<CSSStyleDeclaration>);
    const strip = doc.createElement('canvas');
    // A key, not the chart: a saved picture draws its own key from the card's description (`PngDecor.colorbar`).
    strip.dataset.wmapKey = '1';
    strip.width = 200; strip.height = 10;
    Object.assign(strip.style, { width: '200px', height: '10px', borderRadius: RADIUS.control, flex: '0 0 auto' } as Partial<CSSStyleDeclaration>);
    const g = strip.getContext('2d');
    const paint = (): void => {
      const gradient = plotGradient(resolved?.spec.colorGradient, resolved?.spec.colorReverse, scale.diverging, scale.rating, quietOf(card), scale.counts, options.readerColors);
      if (g) for (let i = 0; i < 200; i++) { g.fillStyle = gradient(i / 199); g.fillRect(i, 0, 1, 10); }
    };
    paint();
    paintColorKey = paint;
    const ends = colorKeyEnds(scale, resolved?.marks?.type === 'heatmap');
    const lo = doc.createElement('span'); lo.textContent = ends.lo;
    const hi = doc.createElement('span'); hi.textContent = ends.hi;
    const name = doc.createElement('span'); name.textContent = scale.label;
    name.style.color = CLR.text;
    if (ends.mid) {
      // The centre is named under the middle of the strip.
      const wrap = doc.createElement('span');
      Object.assign(wrap.style, { position: 'relative', display: 'inline-block', lineHeight: LEADING.none } as Partial<CSSStyleDeclaration>);
      const mid = doc.createElement('span'); mid.textContent = ends.mid;
      Object.assign(mid.style, { position: 'absolute', left: '50%', top: '100%', transform: 'translateX(-50%)', fontSize: FONT.body, lineHeight: LEADING.tight, whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
      wrap.append(strip, mid);
      row.style.marginBottom = SPACE.xxl;
      row.append(name, lo, wrap, hi);
      return row;
    }
    if (scale.rating) {
      // The key's named points (25, 50, 75%), under the strip where they fall.
      const wrap = doc.createElement('span');
      Object.assign(wrap.style, { position: 'relative', display: 'inline-block', lineHeight: LEADING.none } as Partial<CSSStyleDeclaration>);
      for (const tk of ratingKeyTicks()) {
        const cap = doc.createElement('span'); cap.textContent = tk.text;
        Object.assign(cap.style, { position: 'absolute', left: `${tk.at * 100}%`, top: '100%', transform: 'translateX(-50%)', fontSize: FONT.body, lineHeight: LEADING.tight, whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
        wrap.appendChild(cap);
      }
      wrap.prepend(strip);
      row.style.marginBottom = SPACE.xxl;
      row.append(name, lo, wrap, hi);
      return row;
    }
    row.append(name, lo, strip, hi);
    return row;
  }

  /** The marks' units as points a selection can carry: the wafer each is on and, for a die, the die. */
  const unitPoints = (unit: (u: number) => PlotUnit, units: readonly number[], group: number): PlotPoint[] =>
    units.map(u => { const { item, die, dies } = unit(u); return { x: 0, y: 0, group, item, die, ...(dies ? { dies } : {}) }; });

  function rebuild(): void {
    pointer?.destroy(); pointer = undefined;
    body.innerHTML = '';
    canvas = undefined; legend = undefined; above = undefined; chips = []; hovered = null; hoveredBin = -1; drawn = []; geometry = undefined;
    cat = undefined; hoveredCell = null; rowBar = undefined; rowScroll = 0; zoom = {}; zoomBtn = undefined; chipLegend = undefined; heat = undefined; hoveredHeat = null; lineX = []; hoveredLine = -1; bottomMargin = BOTTOM; probabilityPoints = new Map();
    active.clear(); selected.clear(); paintColorKey = undefined;
    for (const p of panels) p.destroy();
    panels = [];
    stopPanelKeys?.(); stopPanelKeys = undefined;
    // Back to the shell's `hidden`, not unset: with overflow-x hidden an unset y computes to `auto`, and a scrollbar that
    // appears and goes with a sub-pixel overflow resizes the canvas every frame at a fractional device pixel ratio.
    body.style.overflowY = 'hidden';
    delete card.dataset.wmapPlotPanelsOwner; delete card.dataset.wmapPanelsHover;
    setPngCanvas(pictureCanvas);
    const r = resolved;
    // A plot of panels is as tall as its grid, and one that cannot be drawn as tall as its reason: neither is a flex item
    // filled by one canvas (with no canvas to size it, a zero basis collapses the card). Panels also take the whole row of
    // a grid of cards, where a column would squeeze them into one and stretch every card beside it to their height.
    const paneled = !!r?.facets && !options.panel;
    const oneCanvas = !paneled && !!r && !r.issues.length && !!r.marks && r.plotted !== 0;
    setCardFill(card, oneCanvas);
    card.style.gridColumn = paneled ? '1 / -1' : '';
    if (!r) return;
    heading.textContent = options.panel ? options.panel.title : options.titleNote ? `${plotTitle(r)} · ${options.titleNote}` : plotTitle(r);
    card.dataset.wmapChartTitle = heading.textContent;

    if (r.issues.length || !r.marks) {
      for (const issue of r.issues) renderEmptyState(body, issue);
      return;
    }
    const hint = doc.createElement('div');
    Object.assign(hint.style, { color: CLR.label, fontSize: FONT.body, marginBottom: SPACE.xs } as Partial<CSSStyleDeclaration>);
    const open = openThis();
    const interact = r.marks.type === 'scatter'
      ? (options.onOpenWafer ? ` · click a point to ${open}` : '') + (options.onSelectPoints ? ` · drag to select ${unitMany(r.level)}` : '')
      : (r.marks.type === 'box' || r.marks.type === 'bar') ? (options.onOpenWafer && r.marks.categoryItems ? ` · click a ${r.marks.type} to ${open}` : options.onSelectPoints ? ` · click or right-click to ${options.selectActionLabel ?? 'chart or tabulate what it counts'}` : '')
        + (r.marks.type === 'box' ? ' · box: quartiles; whiskers: minimum and maximum' : '')
      : r.marks.type === 'histogram' && options.onSelectPoints ? ` · click or right-click a bar to chart or tabulate its ${unitMany(r.level)}`
      : r.marks.type === 'heatmap' && options.onSelectPoints ? ` · click or right-click a cell to ${options.selectActionLabel ?? `chart or tabulate its ${unitMany(r.level)}`}`
      : r.marks.type === 'probability' ? (options.onOpenWafer ? ` · click a point to ${open}` : '') + (options.onSelectPoints ? ` · drag to select ${unitMany(r.level)}` : '')
      : r.marks.type === 'line' && options.onSelectPoints ? ` · click a point to ${options.selectActionLabel ?? 'chart or tabulate what it averages'} · drag across the chart to select ${options.selectRangeLabel ?? 'a run of points'}`
      : '';
    // A panel says only how much of the population it holds; the grid's statement covers the rest.
    hint.textContent = options.panel
      ? [counted(r.population.wafers, wordsNow().row), isWaferWords(wordsNow()) ? `${r.population.dies.toLocaleString('en-GB')} dies` : wordsNow().item ? counted(r.population.dies, wordsNow().item!) : ''].filter(Boolean).join(' · ')
      : plotFootnote(r) + (r.facets ? '' : interact);
    if (!options.panel) appendGuideCites(hint, plotGuideSections(r));
    markNoPrint(hint);   // on paper the card's print block says this, without the instructions to click
    above = doc.createElement('div');
    above.style.display = 'flow-root';   // keeps the legend's margin inside, so the canvas starts below it
    body.appendChild(above);
    if (options.footnoteInAbout && !options.panel) {
      setAbout({ text: `${plotAbout(r.spec).text} ${hint.textContent}`, noun: 'chart' });
    } else if (options.chrome?.footnote !== false) {
      above.appendChild(hint);
    }
    // Each fitted line in words: its equation, R² and n.
    // With a chip per colour, each line is that colour's chip tooltip instead: a lot of wafers would otherwise take a line
    // each and leave the plot no room.
    const chipFitNotes = new Map<number, string>();
    const fitList = r.marks?.type === 'scatter' ? r.marks.fits ?? [] : [];
    const chipsShown = r.groups.length > 1 && !r.colorScale && fitList.length === (r.fitNotes?.length ?? 0);
    if (chipsShown) fitList.forEach((f, i) => chipFitNotes.set(f.group, r.fitNotes![i]));
    for (const line of chipsShown ? [] : r.fitNotes ?? []) {
      const n = doc.createElement('div');
      n.dataset.wmapPlotFit = '1';
      n.textContent = line;
      Object.assign(n.style, { color: CLR.text, fontSize: FONT.body, marginBottom: SPACE.xxs, fontVariantNumeric: 'tabular-nums' } as Partial<CSSStyleDeclaration>);
      above.appendChild(n);
    }
    for (const note of r.notes) {
      const n = doc.createElement('div');
      markNoPrint(n);
      n.textContent = note;
      Object.assign(n.style, { color: CLR.warnText, fontSize: FONT.body, marginBottom: SPACE.xs } as Partial<CSSStyleDeclaration>);
      above.appendChild(n);
    }
    if (r.plotted === 0) { renderEmptyState(body, 'Nothing to plot: no mark has every value this chart needs.'); return; }

    // A panel keeps its legend out of sight in the grid, where the card's own filters every panel; expanded alone, it shows.
    if (r.groups.length > 1) {
      legend = doc.createElement('div');
      legend.dataset.wmapPlotLegend = '1';
      Object.assign(legend.style, { display: options.panel ? 'none' : 'flex', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md, marginBottom: SPACE.xl, overflowY: 'auto' } as Partial<CSSStyleDeclaration>);
      chipLegend = legend;
      // Kept in view while a tall grid of panels scrolls beneath it, so a colour can be switched off from anywhere in it.
      // Stacking context: the grid below is `isolation: isolate`, so nothing inside a panel (its own toolbar and expand
      // button) can rise above this legend whatever z-index it carries; the legend's 2 only has to beat the grid as a whole.
      if (r.facets) Object.assign(legend.style, { position: 'sticky', top: '0', zIndex: '2', background: CLR.menuBg, paddingBottom: SPACE.sm, marginBottom: SPACE.md } as Partial<CSSStyleDeclaration>);
      r.groups.forEach((g, i) => {
        const chip = makeSeriesLegendItem(g || '(none)', colorOf(i), doc);
        const fitNote = chipFitNotes.get(i);
        const editHint = options.readerColors?.onEditBinColor && resolved?.colorBins ? ' · right-click to change its colour' : '';
        attachChartTip(chip.el, (fitNote ? `${fitNote} — click to filter` : `${g || '(none)'} — click to filter`) + editHint);
        if (fitNote) chip.el.setAttribute('aria-description', fitNote);
        chip.el.addEventListener('click', () => {
          if (active.has(i)) active.delete(i); else active.add(i);
          chips.forEach((c, k) => c.setState({ selected: active.has(k), dimmed: active.size > 0 && !active.has(k) }));
          if (panels.length) for (const p of panels) p.setActiveGroups(active); else draw();
        });
        // A bin's chip: right-click (or the ContextMenu key, Shift+F10) offers Change colour…, where the host supports it.
        const editBin = options.readerColors?.onEditBinColor;
        const chipBin = resolved?.colorBins && editBin ? binOfLabel(g, wordsNow()) : undefined;
        if (editBin && chipBin !== undefined && resolved?.colorBins) {
          const kind = resolved.colorBins;
          const open = (at: { x: number; y: number }): void => { void import('../drilldown.js').then(({ openChangeColourMenu }) => { if (chip.el.isConnected) openChangeColourMenu(at, chip.el, () => editBin(chipBin, kind)); }); };
          chip.el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); open({ x: e.clientX, y: e.clientY }); });
          chip.el.addEventListener('keydown', e => {
            if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
            e.preventDefault();
            const rc = chip.el.getBoundingClientRect();
            open({ x: rc.left + rc.width / 2, y: rc.bottom });
          });
          chip.el.setAttribute('aria-description', `${fitNote ? `${fitNote}. ` : ''}Right-click to change its colour`);
        }
        chips.push(chip);
        legend!.appendChild(chip.el);
      });
      chips.forEach((c, k) => c.setState({ selected: active.has(k), dimmed: active.size > 0 && !active.has(k) }));
      if (options.chrome?.legend !== false) above.appendChild(legend);
    }

    if (r.colorScale && !options.panel) {
      legend = colorbar(r.colorScale);
      if (options.chrome?.legend !== false) above.appendChild(legend);
    }

    // Bars against the yield of all of them: a key of the three strengths, naming that yield.
    if (r.shortfallFrom !== undefined && !options.panel) {
      legend = doc.createElement('div');
      legend.dataset.wmapPlotShortfallKey = '1';
      Object.assign(legend.style, { display: 'flex', flexWrap: 'wrap', gap: SPACE.md, marginTop: SPACE.md, marginBottom: SPACE.xl, fontSize: FONT.body, color: CLR.text } as Partial<CSSStyleDeclaration>);
      const quiet = quietOf(card);
      const from = `${r.shortfallFrom.toFixed(1)}%`;
      const all = r.shortfallLine ? `the ${r.shortfallLine} (${from})` : from;
      for (const [step, words] of [[1, `1 or more points below ${all}`], [2, '2 or more'], [3, '4 or more']] as const) {
        const item = doc.createElement('span');
        Object.assign(item.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.xs } as Partial<CSSStyleDeclaration>);
        const sw = doc.createElement('span');
        Object.assign(sw.style, { width: '12px', height: '12px', borderRadius: RADIUS.control, background: shortfallBarColor(step, quiet, options.readerColors?.dataColors) } as Partial<CSSStyleDeclaration>);
        item.append(sw, doc.createTextNode(words));
        legend.appendChild(item);
      }
      // Said in the key itself: a bar of few dies can sit well below the line and take a paler colour, or none.
      const chance = doc.createElement('span');
      chance.textContent = 'and by more than chance gives for its number of dies';
      chance.style.color = CLR.label;
      legend.appendChild(chance);
      attachChartTip(legend, (r.shortfallLine ? `${from} is the ${r.shortfallLine} of the bars, drawn as a line across them.` : `${from} is the yield of all the bars together: passing dies over judged dies.`) + ' A bar of few dies needs a larger gap, since its yield moves more by chance.');
      if (options.chrome?.legend !== false) above.appendChild(legend);
    }

    // A faceted plot: a grid of panels, one chart each, sharing this card's statement, legend and Save as PNG.
    if (r.facets) {
      const grid = doc.createElement('div');
      grid.dataset.wmapPlotPanels = '1';
      grid.style.isolation = 'isolate';   // a stacking context of its own: see the sticky legend above
      Object.assign(grid.style, { display: 'grid', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
      const fitColumns = (): void => {
        grid.style.gridTemplateColumns = panelColumns ? `repeat(${panelColumns}, minmax(0, 1fr))` : `repeat(auto-fill, minmax(${PANEL_MIN_PX}px, 1fr))`;
      };
      fitColumns();
      // The columns control, and the keys 1 to 5 (0 is Auto) while the pointer is over this plot.
      const columnsLabel = makeLabeledSelect(
        'Columns:',
        COLUMN_OPTIONS,
        panelColumns ? String(panelColumns) : 'auto',
        v => { panelColumns = v === 'auto' ? undefined : Number(v); fitColumns(); },
        { hook: 'panel-columns', maxWidth: '90px', ownerDocument: doc, hint: 'The most panels that sit side by side; while the pointer is over this chart, the keys 1 to 5 set it and 0 returns to Auto' },
      );
      Object.assign(columnsLabel.style, { justifyContent: 'flex-end', marginBottom: SPACE.sm } as Partial<CSSStyleDeclaration>);
      const columnsTrigger = columnsLabel.querySelector('button') as (HTMLElement & { value: string }) | null;
      body.append(columnsLabel, grid);
      // As tall as its grid, which a column or two can make taller than the window the card is expanded into: the body scrolls.
      body.style.overflowY = 'auto';
      card.dataset.wmapPlotPanelsOwner = '1';
      if (pointerOver) card.dataset.wmapPanelsHover = '1';
      const onPanelKey = (e: KeyboardEvent): void => {
        const n = pointerOver ? columnKeyChoice(e) : undefined;
        if (n === undefined) return;
        e.preventDefault();
        panelColumns = n === 0 ? undefined : n;
        fitColumns();
        if (columnsTrigger) columnsTrigger.value = panelColumns ? String(panelColumns) : 'auto';
      };
      doc.addEventListener('keydown', onPanelKey);
      stopPanelKeys = () => doc.removeEventListener('keydown', onPanelKey);
      for (const f of r.facets) {
        const p = renderPlotChart({ ...options, panel: { title: f.label }, fitIn: undefined });
        grid.appendChild(p.card);
        p.setPlot(f.plot);
        panels.push(p);
      }
      setPngCanvas(() => composePanels(grid));
      return;
    }

    canvas = doc.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.cursor = r.marks.type === 'scatter' || r.marks.type === 'probability' ? 'crosshair' : 'default';
    body.appendChild(canvas);

    // A point that is one wafer (no die) opens that wafer's menu on a right-click.
    // A wafer's own point opens its wafer's menu; a die's point opens the menu on that die.
    const waferMenu = options.onWaferMenu || options.onSelectPoints
      ? (p: PlotPoint, e: MouseEvent) => {
        if (!p.die && options.onWaferMenu) options.onWaferMenu(p.item, plotTestNumber(r.spec), e);
        else if (p.die && options.onSelectPoints) { e.preventDefault(); options.onSelectPoints([p], { x: e.clientX, y: e.clientY }, canvas!); }
      }
      : undefined;
    wireZoom();
    if (r.marks.type === 'scatter') {
      const sc = r.marks;
      const selectable = !!options.onSelectPoints;
      pointer = wirePointInteractions<PlotPoint>({
        card, canvas, tooltip,
        drawn: () => drawn,
        describe: describePoint,
        clickable: () => !!options.onOpenWafer,
        onOpen: p => options.onOpenWafer?.(p.item, ...openOn(r.spec)),
        onContextMenu: waferMenu,
        onHover: p => { hovered = p; draw(); },
        select: selectable ? {
          pick: ({ x0, y0, x1, y1 }) => {
            if (!geometry) return [];
            const pool = active.size === 0 ? sc.points : sc.points.filter(p => active.has(p.group));
            return pool.filter(p => {
              const cx = LEFT + geometry!.x.frac(p.x) * geometry!.plotW;
              const cy = TOP + (1 - geometry!.y.frac(p.y)) * geometry!.plotH;
              return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
            });
          },
          onPicked: (picked, at) => {
            selected.clear();
            for (const p of picked) selected.add(p);
            draw();
            if (picked.length > 0) options.onSelectPoints!(picked, at, canvas!);
          },
          onClear: () => { selected.clear(); draw(); },
          hasSelection: () => selected.size > 0,
        } : undefined,
      });
    } else if (r.marks.type === 'control' || r.marks.type === 'goal') {
      const control = r.marks.type === 'control';
      pointer = wirePointInteractions<PlotPoint>({
        card, canvas, tooltip,
        drawn: () => drawn,
        describe: control ? describeControlPoint : describeGoalPoint,
        clickable: () => control && !!options.onOpenWafer,
        onOpen: p => { if (control) options.onOpenWafer?.(p.item, ...openOn(r.spec)); },
        onContextMenu: control ? waferMenu : undefined,
        onHover: p => { hovered = p; draw(); },
      });
    } else if (r.marks.type === 'probability') {
      const pm = r.marks;
      const linear = r.spec.probabilityAxis === 'linear';
      pointer = wirePointInteractions<PlotPoint>({
        card, canvas, tooltip,
        drawn: () => drawn,
        describe: describeProbabilityPoint,
        clickable: () => !!options.onOpenWafer,
        onOpen: p => options.onOpenWafer?.(p.item, ...openOn(r.spec)),
        onContextMenu: waferMenu,
        onHover: p => { hovered = p; draw(); },
        select: options.onSelectPoints ? {
          // Every unit inside the box, not only the points drawn: a sampled curve still selects all the dies it stands for.
          pick: ({ x0, y0, x1, y1 }) => {
            if (!geometry) return [];
            const out: PlotPoint[] = [];
            pm.values.forEach((vs, g) => {
              if (active.size > 0 && !active.has(g)) return;
              vs.forEach((v, k) => {
                const share = probabilityPosition(k, vs.length);
                const cx = LEFT + geometry!.x.frac(v) * geometry!.plotW;
                const cy = TOP + (1 - geometry!.y.frac(linear ? share : normalQuantile(share))) * geometry!.plotH;
                if (cx < x0 || cx > x1 || cy < y0 || cy > y1) return;
                const { item, die } = pm.unit(pm.units[g][k]);
                out.push({ x: v, y: share, group: g, item, die });
              });
            });
            return out;
          },
          onPicked: (picked, at) => {
            selected.clear();
            for (const p of picked) selected.add(p);
            draw();
            if (picked.length > 0) options.onSelectPoints!(picked, at, canvas!);
          },
          onClear: () => { selected.clear(); draw(); },
          hasSelection: () => selected.size > 0,
        } : undefined,
      });
    } else if (r.marks.type === 'histogram') {
      buildHistogram();
      canvas.addEventListener('mousemove', e => {
        const html = histogramTip(e);
        if (!html) { tooltip.style.display = 'none'; if (hoveredBin >= 0) { hoveredBin = -1; draw(); } return; }
        tooltip.innerHTML = html;
        tooltip.style.display = 'block';
        positionChartTooltip(tooltip, card, e.clientX, e.clientY);
        draw();
      });
      canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; if (hoveredBin >= 0) { hoveredBin = -1; draw(); } });
      const hm = r.marks;
      if (options.onSelectPoints) {
        canvas.style.cursor = 'pointer';
        // A click and a right-click open the same menu on the dies in the bar.
        const openBar = (e: MouseEvent): boolean => {
          if (!histogram || histogramTip(e) === null) return false;
          const b = hoveredBin;
          const { edges } = histogram;
          const log = geometry?.x.log;
          const tLo = log ? Math.log10(edges[0]) : edges[0], tHi = log ? Math.log10(edges[edges.length - 1]) : edges[edges.length - 1];
          const bins = edges.length - 1;
          const points: PlotPoint[] = [];
          hm.values.forEach((vs, g) => {
            if (active.size > 0 && !active.has(g)) return;
            const inBin: number[] = [];
            vs.forEach((v, k) => {
              const t = log ? (v > 0 ? Math.log10(v) : NaN) : v;
              if (!Number.isFinite(t) || t < tLo || t > tHi) return;
              if (Math.min(bins - 1, Math.floor(((t - tLo) / (tHi - tLo)) * bins)) === b) inBin.push(hm.units[g][k]);
            });
            // A loop, not `points.push(...)`: a bin on a large wafer holds one point per die, past the spread's argument limit.
            for (const point of unitPoints(hm.unit, inBin, g)) points.push(point);
          });
          if (points.length === 0) return false;
          tooltip.style.display = 'none';
          options.onSelectPoints!(points, { x: e.clientX, y: e.clientY }, canvas!, { range: { lo: edges[b], hi: edges[b + 1] }, ...(active.size === 1 ? { group: r.groups[[...active][0]] } : {}) });
          return true;
        };
        canvas.addEventListener('click', e => { openBar(e); });
        canvas.addEventListener('contextmenu', e => { if (openBar(e)) e.preventDefault(); });
      }
    } else if (r.marks.type === 'heatmap') {
      const hm = r.marks;
      canvas.addEventListener('mousemove', e => {
        const cell = heatAt(e);
        canvas!.style.cursor = cell && options.onSelectPoints && hm.cellUnits[cell.r][cell.c].length ? 'pointer' : 'default';
        if (!cell) { tooltip.style.display = 'none'; if (hoveredHeat) { hoveredHeat = null; draw(); } return; }
        tooltip.innerHTML = heatTip(cell);
        tooltip.style.display = 'block';
        positionChartTooltip(tooltip, card, e.clientX, e.clientY);
        if (!hoveredHeat || hoveredHeat.r !== cell.r || hoveredHeat.c !== cell.c) { hoveredHeat = cell; draw(); }
      });
      canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; if (hoveredHeat) { hoveredHeat = null; draw(); } });
      // A click and a right-click open the same menu on the dies (or wafers) a cell counts.
      const openCell = (e: MouseEvent): boolean => {
        const cell = heatAt(e);
        if (!cell || !options.onSelectPoints) return false;
        const units = hm.cellUnits[cell.r][cell.c];
        if (!units.length) return false;
        tooltip.style.display = 'none';
        options.onSelectPoints(unitPoints(hm.unit, units, 0), { x: e.clientX, y: e.clientY }, canvas!, { cell: { row: hm.rows[cell.r], column: hm.cols[cell.c] } });
        return true;
      };
      canvas.addEventListener('click', e => { openCell(e); });
      canvas.addEventListener('contextmenu', e => { if (openCell(e)) e.preventDefault(); });
    } else if (r.marks.type === 'box' || r.marks.type === 'bar') {
      const cm = r.marks;
      {
        // Rows (up: columns) that do not fit the card scroll: a native scrollbar at the plot's edge (keyboard operable when
        // focused), and the wheel over the plot, which passes to the page once they are at either end. Up, only a sideways
        // wheel or Shift + wheel scrolls them: the plain wheel stays the page's.
        const across = r.spec.orientation === 'horizontal';
        const bar = doc.createElement('div');
        bar.dataset.wmapRowScroll = '1';
        bar.tabIndex = 0;
        bar.setAttribute('aria-label', `Scroll the ${cm.categories.length} ${across ? 'rows' : 'categories'}`);
        Object.assign(bar.style, across
          ? { position: 'absolute', display: 'none', width: '12px', overflowY: 'auto', overflowX: 'hidden', zIndex: '1' }
          : { position: 'absolute', display: 'none', height: '12px', overflowX: 'auto', overflowY: 'hidden', zIndex: '1' } as Partial<CSSStyleDeclaration>);
        const spacer = doc.createElement('div');
        if (across) spacer.style.width = '1px'; else spacer.style.height = '1px';
        bar.appendChild(spacer);
        bar.addEventListener('scroll', () => {
          const pos = across ? bar.scrollTop : bar.scrollLeft;
          if (Math.abs(pos - rowScroll) < 1) return;
          rowScroll = pos;
          tooltip.style.display = 'none';
          draw();
        });
        canvas.addEventListener('wheel', e => {
          if (bar.style.display === 'none') return;
          const unit = e.deltaMode === 1 ? 16 : 1;
          if (across) {
            const before = bar.scrollTop;
            bar.scrollTop += e.deltaY * unit;
            if (bar.scrollTop !== before) e.preventDefault();
          } else {
            // A sideways wheel or swipe, or the vertical wheel with Shift (some browsers turn that into a sideways one).
            const d = e.deltaX || (e.shiftKey ? e.deltaY : 0);
            if (!d) return;
            const before = bar.scrollLeft;
            bar.scrollLeft += d * unit;
            if (bar.scrollLeft !== before) e.preventDefault();
          }
        }, { passive: false });
        body.appendChild(bar);
        rowBar = bar;
      }
      canvas.addEventListener('mousemove', e => {
        const cell = cellAt(e);
        canvas!.style.cursor = cell && ((cm.categoryItems && options.onOpenWafer) || (options.onSelectPoints && cm.cellUnits[cell.g][cell.c].length > 0)) ? 'pointer' : 'default';
        if (!cell) { tooltip.style.display = 'none'; if (hoveredCell) { hoveredCell = null; draw(); } return; }
        tooltip.innerHTML = cellTip(cell);
        tooltip.style.display = 'block';
        positionChartTooltip(tooltip, card, e.clientX, e.clientY);
        if (!hoveredCell || hoveredCell.g !== cell.g || hoveredCell.c !== cell.c) { hoveredCell = cell; draw(); }
      });
      canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; if (hoveredCell) { hoveredCell = null; draw(); } });
      // The same menu on a click and on a right-click: a wafer's own bar or box opens that wafer on a click and its menu on a
      // right-click; any other cell picks out what it counts and opens the menu on those dies either way.
      const openCellMenu = (e: MouseEvent, cell: { g: number; c: number }): boolean => {
        const units = cm.cellUnits[cell.g][cell.c];
        if (units.length === 0 || !options.onSelectPoints) return false;
        tooltip.style.display = 'none';
        const yField = r.spec.fields?.y;
        const counts = yField && 'builtin' in yField ? (yField.builtin === 'passDies' ? 'pass' as const : yField.builtin === 'failDies' ? 'fail' as const : undefined) : undefined;
        const what = [`${r.x?.label ? `${r.x.label} ` : ''}${cm.categories[cell.c]}`, ...(r.groups.length > 1 && r.colorLabel && !r.colorIsX ? [`${r.colorLabel} ${r.groups[cell.g]}`] : [])].join(' and ');
        options.onSelectPoints(unitPoints(cm.unit, units, cell.g), { x: e.clientX, y: e.clientY }, canvas!,
          { category: cm.categories[cell.c], ...(r.groups.length > 1 ? { group: r.groups[cell.g] } : {}), ...testOfCategory(cm.categories[cell.c]), what, ...(counts ? { counts } : {}) });
        return true;
      };
      canvas.addEventListener('contextmenu', e => {
        const cell = cellAt(e);
        if (!cell) return;
        const item = cm.categoryItems?.[cell.c];
        if (item !== undefined && item >= 0 && options.onWaferMenu) {
          tooltip.style.display = 'none';
          options.onWaferMenu(item, plotTestNumber(r.spec), e);
        } else if (openCellMenu(e, cell)) e.preventDefault();
      });
      canvas.addEventListener('click', e => {
        const cell = cellAt(e);
        if (!cell) return;
        const item = cm.categoryItems?.[cell.c];
        // A wafer's own bar or box opens that wafer; any other cell picks out what it counts.
        if (item !== undefined && item >= 0 && options.onOpenWafer) { options.onOpenWafer(item, ...openOn(r.spec)); return; }
        openCellMenu(e, cell);
      });
    } else if (r.marks.type === 'line') {
      canvas.addEventListener('mousemove', e => {
        const html = lineTip(e);
        if (!html) { tooltip.style.display = 'none'; draw(); return; }
        tooltip.innerHTML = html;
        tooltip.style.display = 'block';
        positionChartTooltip(tooltip, card, e.clientX, e.clientY);
        draw();
      });
      canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; if (hoveredLine >= 0) { hoveredLine = -1; draw(); } });
      const lm = r.marks;
      // A right-click on a point is its wafer's menu; on a point that is not one wafer, the menu a click opens.
      const linePoints = (): PlotPoint[] => lm.cellUnits.flatMap((perX, g) => (active.size > 0 && !active.has(g) ? [] : unitPoints(lm.unit, perX[hoveredLine] ?? [], g)));
      if (options.onWaferMenu || options.onSelectPoints) {
        canvas.addEventListener('contextmenu', e => {
          if (lineTip(e) === null || hoveredLine < 0) return;
          const item = lineWaferAt(hoveredLine);
          if (item !== undefined && options.onWaferMenu) {
            tooltip.style.display = 'none';
            options.onWaferMenu(item, plotTestNumber(r.spec), e);
          } else if (options.onSelectPoints) {
            const points = linePoints();
            if (points.length > 0) { e.preventDefault(); tooltip.style.display = 'none'; options.onSelectPoints(points, { x: e.clientX, y: e.clientY }, canvas!); }
          }
        });
      }
      if (options.onSelectPoints) {
        canvas.style.cursor = 'pointer';
        // A drag across the plot: every X between its ends, each with all the units it averages. The click the browser
        // sends after a drag is not also a click on a point.
        let dragged = false;
        canvas.addEventListener('mousedown', down => {
          if (down.button !== 0) return;
          dragged = false;
          const rect = canvas!.getBoundingClientRect();
          const x0 = down.clientX - rect.left;
          const onUp = (up: MouseEvent): void => {
            doc.removeEventListener('mouseup', onUp);
            const x1 = up.clientX - rect.left;
            if (Math.abs(x1 - x0) < 4) return;
            dragged = true;
            const [a, b] = x0 < x1 ? [x0, x1] : [x1, x0];
            const picked = lineX.map((px, i) => (px >= a && px <= b ? i : -1)).filter(i => i >= 0);
            const points = lm.cellUnits.flatMap((perX, g) => (active.size > 0 && !active.has(g) ? [] : picked.flatMap(i => unitPoints(lm.unit, perX[i] ?? [], g))));
            if (points.length > 0) { tooltip.style.display = 'none'; options.onSelectPoints!(points, { x: up.clientX, y: up.clientY }, canvas!); }
          };
          doc.addEventListener('mouseup', onUp);
        });
        canvas.addEventListener('click', e => {
          if (dragged) { dragged = false; return; }
          if (lineTip(e) === null || hoveredLine < 0) return;
          const points = linePoints();
          if (points.length > 0) { tooltip.style.display = 'none'; options.onSelectPoints!(points, { x: e.clientX, y: e.clientY }, canvas!); }
        });
      }
    }
    draw();
  }

  // A saved image carries what the card says around the canvas: the population, the colour key.
  setPngDecor(() => {
    const r = resolved;
    if (!r || !r.marks) return undefined;
    const gradient = plotGradient(r.spec.colorGradient, r.spec.colorReverse, r.colorScale?.diverging, r.colorScale?.rating, quietOf(card), r.colorScale?.counts, options.readerColors);
    return {
      caption: [plotFootnote(r), ...(r.fitNotes ?? []), ...r.notes, ...guideCitesText(plotGuideSections(r))],
      legend: r.groups.length > 1 ? r.groups.map((g, i) => ({ label: g || '(none)', color: colorOf(i) })) : undefined,
      colorbar: r.colorScale ? { label: r.colorScale.label, ...colorKeyEnds(r.colorScale, r.marks.type === 'heatmap'), ticks: r.colorScale.rating ? ratingKeyTicks() : undefined, color: gradient } : undefined,
    };
  });

  const resizeHandle = observeDrawing(card, () => draw());
  // A card shortened to fit does not resize by itself when the room grows or shrinks.
  const fitHandle = options.fitIn ? observeResize(options.fitIn, () => draw()) : undefined;
  // A change of the reader's data colours repaints this card where it stands: same plot, same place on the page.
  let gone = false;
  onRepaint(card, () => {
    if (gone || !resolved) return;
    if (options.getBinColors) options.binColors = options.getBinColors();
    rebuild();
  });

  return {
    card,
    actions: controlsRow,
    setPlot(next) {
      resolved = next;
      // A panel of a faceted plot is part of its grid's card, which carries the plot's id.
      if (!options.panel) setCardId(next.spec.id);
      setAbout(plotAbout(next.spec));
      rebuild();
    },
    setMenuRows(read) { hostMenuRows = read; },
    setActiveGroups(groups) {
      active.clear();
      for (const g of groups) active.add(g);
      chips.forEach((c, k) => c.setState({ selected: active.has(k), dimmed: active.size > 0 && !active.has(k) }));
      draw();
    },
    destroy() { gone = true; stopPanelKeys?.(); resizeHandle.disconnect(); fitHandle?.disconnect(); pointer?.destroy(); for (const p of panels) p.destroy(); },
  };
}
