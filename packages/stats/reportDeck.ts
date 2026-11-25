// The report as slides. `layoutReportSlides` decides the slides and what is on each, as plain data (pictures resolved);
// `renderReportDeckHtml` draws that layout as one self-contained HTML page of 16:9 slides: opened in a browser it is a
// presentation (arrow keys, F for full screen), and printed, each slide is one landscape page, so the browser's Save as
// PDF makes the PDF. A host draws the same layout in another format (tsmap writes a .pptx from it), so the slides, their
// order and where they break have one rule whatever the format.
//
// Written from the same report document as the HTML report (reportBlocks.ts). Always light, whatever the app's theme:
// it is shown on projectors and printed on paper.

import type { ReportBadge, ReportBlock, ReportCell, ReportDocument, ReportFigure, ReportMetric, ReportSection, ReportSwatch } from './reportBlocks.js';
import { findingRows, synthesisRows, synthesisLowStrengthLine } from './reportHtml.js';
import { SEVERITY_MARK, SHORTFALL_ALPHA, barPercent, formatPoints, shortfallColor, shortfallStep } from './presentation.js';
import { barOnWhite, dataColorsFor, shortfallRgb } from '../renderer/dataColors.js';
import { escHtml } from '../core/utils.js';

/** The program that made the report, named on the title page and the data details slide. */
export interface ReportProducer {
  /** Its name, as the product writes it (for example `tsmap`). */
  name: string;
  version: string;
  /** Where to find it, shown under its name. */
  url?: string;
  /** The program's mark for the title page, as an image URL or a `data:` URL. Absent: the title page has no mark. */
  icon?: string;
}

export interface ReportDeckOptions {
  /** The time the deck says it was made, as text. */
  now: string;
  /** This library's version, always named on the data details slide. */
  libraryVersion: string;
  producer?: ReportProducer;
  /** A second line under the title (a configuration's name, a meeting). */
  subtitle?: string;
  /** Further lines for the data details slide (the host's source files, a configuration name). */
  details?: ReportMetric[];
  /**
   * Each figure's picture, as an image URL or a `data:` URL (`drawReportFigures` in canvas-adapter draws them). A figure
   * without one is left out, and so is a section left with nothing to show.
   */
  figureSrc?: FigureSource;
}

/** A figure's picture: its URL, or its URL and a text alternative (a chart's title). */
export type FigureSource = (figure: ReportFigure) => string | { src: string; alt?: string; width?: number; height?: number } | undefined;

// ── The layout: plain data, for any writer ─────────────────────────────────────

/** One cell of a slide's table, as text and how to show it. */
export interface SlideCell {
  text: string;
  /** A figure: right-aligned. */
  numeric?: boolean;
  /** Written in grey (pass bins in a bin table, a cost). */
  muted?: boolean;
  /** Not wrapped. */
  nowrap?: boolean;
  /** Bold words before `text` ("Ring 4 (edge): pass rate" in What stands out). */
  lead?: string;
  /** A bar beside the figure, 0–100, in `color` when given (a writer that cannot draw one keeps the figure). */
  bar?: { percent: number; color?: string };
  /** A shortfall of 1, 2 or 4 and more points: the cell is tinted by step (`shortfallColor`). */
  shortfall?: 1 | 2 | 3;
  /** A level word in its colour: a finding's strength, an item's impact. */
  tone?: 'high' | 'medium';
  /** Set in under the row before it (a finding a pattern explains). */
  indent?: boolean;
}

/** Something placed on a slide, in reading order. */
export type SlideItem =
  /** `large`: a short table, set in larger type (24 px). */
  | { kind: 'table'; headers: string[]; numeric: boolean[]; rows: SlideCell[][]; large?: boolean }
  /** Tiles, `columns` to a row. */
  | { kind: 'metrics'; items: ReportMetric[]; columns: number }
  | { kind: 'definitions'; entries: ReportMetric[] }
  | { kind: 'text'; text: string; style: 'legend' | 'note' | 'headline' }
  | { kind: 'subheading'; text: string }
  /** Short labels in a row, each level in its colour (an item's importance, strength and reach). */
  | { kind: 'badges'; badges: ReportBadge[] }
  /** One map, large, with its legend beside it and, for one wafer of several, its label under it. */
  | { kind: 'map'; src: string; alt: string; legend: ReportSwatch[]; caption?: string;
      /** Below something else on its slide: drawn a little smaller (500 px, not 560). */
      compact?: boolean }
  /**
   * Many small maps in a grid of `columns`, each labelled, under one legend. `size` is each map's width in CSS pixels when
   * the maps to a slide were chosen; absent, the columns share the slide's width.
   */
  | { kind: 'grid'; columns: number; maps: Array<{ src: string; label: string }>; legend: ReportSwatch[]; size?: number }
  /** One or two charts side by side (one with the slide's width when it is wide); each picture has its title in it. */
  | { kind: 'charts'; charts: Array<{ src: string; alt: string; width?: number; height?: number }> }
  /**
   * An item's evidence side by side: its chart on the left, the maps of its dies on the right in a grid of `columns` maps
   * of `size` CSS pixels, each labelled, under the bins' legend (empty for value maps, which carry their colour bar).
   */
  | { kind: 'evidence'; chart?: { src: string; alt: string; width?: number; height?: number }; maps: Array<{ src: string; label: string }>; columns: number; size: number; legend: ReportSwatch[] };

/** A section's part of a slide: its heading, a smaller line under it (what the heading's detail was), and what is under them. */
export interface SlidePage { title: string; subtitle?: string; items: SlideItem[];
  /** A statement: its sentence is its whole message (nothing found here), set large in the middle of the slide. */
  statement?: boolean }

export type ReportSlide =
  /** `subtitle` is what followed a dash in the title ("Lot PVT-LOT-05"); `note` the host's own second line. */
  | { kind: 'title'; title: string; subtitle?: string; note?: string; facts: ReportMetric[]; madeWith: string; url?: string; icon?: string }
  /** Each entry with the number of the slide it starts on (1-based); a part of a load split in several is `part`. */
  | { kind: 'contents'; entries: Array<{ title: string; slide: number; part?: boolean }> }
  /** A part of a load split in several: what sets it apart, alone, and a line under it ("Part 1 of 2 · 19 wafers"). */
  | { kind: 'divider'; title: string; subtitle?: string }
  /** One section's page, several under one another, or (`columns`) the first two side by side and any others under them. */
  | { kind: 'sections'; pages: SlidePage[]; columns: boolean }
  | { kind: 'details'; entries: ReportMetric[] };

/** The deck's colours, as `#rrggbb`: always light, for projectors and paper. */
export interface SlideColours {
  /** Text. */
  ink: string;
  /** Secondary text: table headers, notes, labels. */
  muted: string;
  /** Rules under table rows. */
  line: string;
  /** The ground of a metric tile and a bar's track. */
  surface: string;
  /** A bar's fill. */
  bar: string;
  /** A High and a Medium level word. */
  high: string;
  medium: string;
  /** A shortfall's tint on white, steps 1 to 3 (`SlideCell.shortfall`). */
  shortfall: readonly [string, string, string];
  /** The same tints as translucent colours, for the HTML deck's styles (Classic's when absent). */
  shortfallTints?: readonly [string, string, string];
}

/** A shortfall's translucent tint as the colour it makes on white. */
const onWhite = (alpha: number, rgb: readonly number[]): string => '#' + rgb
  .map((c) => Math.round(255 - alpha * (255 - c)).toString(16).padStart(2, '0')).join('');

/** The deck's colours: the report's own ink and lines, with the bars and shortfall tints from a data colour scheme. */
export function slideColours(dataColors?: string): SlideColours {
  const scheme = dataColorsFor(dataColors);
  const tint = (step: 1 | 2 | 3): string => onWhite(SHORTFALL_ALPHA[step], shortfallRgb(step, scheme));
  return {
    ink: '#1f2328', muted: '#5c6570', line: '#d8dee6', surface: '#f7f8fa', bar: barOnWhite(scheme.quantity), high: '#b4372f', medium: '#a8741a',
    shortfall: [tint(1), tint(2), tint(3)],
    shortfallTints: [shortfallColor(1, dataColors), shortfallColor(2, dataColors), shortfallColor(3, dataColors)],
  };
}

/** The report as slides. */
export interface ReportSlides {
  title: string;
  colours: SlideColours;
  /** The program and library that made it ("tsmap 1.6.0 and wafermap 0.41.0"). */
  generator: string;
  slides: ReportSlide[];
}

/** A chart wider than this (width over height) has a slide's width to itself rather than half of it. */
const WIDE_CHART = 1.9;

/** A grid of maps: at least this many per row (so a small lot's maps are not huge), at most this many, and rows per slide. */
const GRID_COLUMNS = 7;
const GRID_MAX_COLUMNS = 9;
const GRID_ROWS = 3;

/** Slide size in CSS pixels: 13.333 × 7.5 in at 96 px per inch, PowerPoint's wide slide. */
const W = 1280;
const H = 720;
/** Marks the title of a section's further slides. */
const CONTINUED = ' (continued)';

/**
 * A title as a slide shows it: the name, and what followed its first dash on a smaller line under it. "Hard bin breakdown
 * — share of 4,199 dies" is the title "Hard bin breakdown" over "Share of 4,199 dies"; a slide's title is never a chain.
 */
export function splitTitle(text: string): { title: string; subtitle?: string } {
  const at = text.indexOf(' — ');
  if (at < 0) return { title: text };
  const rest = text.slice(at + 3).trim();
  // Words ("share of 4,199 dies") start with a capital on a line of their own; a name (a test's, a lot's) keeps its own case.
  const prose = /^[a-z]+ [a-z]+\b/.test(rest);
  return { title: text.slice(0, at).trim(), ...(rest ? { subtitle: prose ? rest.charAt(0).toUpperCase() + rest.slice(1) : rest } : {}) };
}
/** A contents slide is added when a report has more than this many sections: fewer need no map. */
const CONTENTS_FROM = 4;
/**
 * How much one slide holds, in units of one table row (32 px at the deck's type size): its body is 574 px, about 18 rows;
 * the rest is spare, so an estimate that runs short never pushes a table off the foot of a slide.
 */
const BUDGET = 16.5;
/** The spare space at a slide's foot that a note under a table may use. */
const TAIL_ROOM = 2.5;
/**
 * A map or a grid of maps fills a slide but for one line: room for the sentence a group opens with above it (a map that
 * shares its slide is drawn a little smaller, `compact`), so the sentence is never alone on a slide.
 */
const FULL_SLIDE = BUDGET - 2.6;

/** At most this many table rows on a slide: a slide's table is read from across a room. */
const MAX_ROWS = 8;
/** A table row's height (20 px type) in units. */
const ROW = 1.3;

/** A line of text in row units: a note (16 px, about 130 characters to a line) or a slide's sentence (24 px, about 85). */
const textCost = (text: string, style: 'legend' | 'note' | 'headline' = 'note'): number => (style === 'headline'
  ? 0.5 + Math.ceil(text.length / 85) * 1.0
  : 0.35 + Math.ceil(text.length / 130) * 0.7);

function slideCell(cell: ReportCell): SlideCell {
  if (typeof cell === 'string') return { text: cell };
  if ('delta' in cell) {
    const step = shortfallStep(cell.delta);
    return { text: formatPoints(cell.delta), numeric: true, ...(step ? { shortfall: step as 1 | 2 | 3 } : {}) };
  }
  return {
    text: cell.text,
    ...(cell.numeric || cell.bar ? { numeric: true } : {}),
    ...(cell.muted ? { muted: true } : {}),
    ...(cell.flag ? { tone: 'high' as const } : {}),
    ...(cell.bar ? { bar: cell.bar } : {}),
  };
}

/** A right-aligned column: every cell in it is a figure. */
function numericColumns(rows: ReportCell[][], width: number): boolean[] {
  return Array.from({ length: width }, (_, c) => rows.length > 0 && rows.every((r) => {
    const cell = r[c];
    return cell !== undefined && typeof cell !== 'string' && ('delta' in cell || !!cell.numeric || !!cell.bar);
  }));
}

/** A table's header, shared by the pieces of its rows: the rows that share it are joined into one table on each slide. */
interface TableHead { headers: string[]; numeric: boolean[]; large?: boolean }

/**
 * One piece of a slide: its height in row units and what it is. A table is cut into pieces of rows, each slide's run of
 * them repeating the table's header, so a long table runs over several slides and every slide can be read alone.
 */
interface Piece {
  cost: number;
  item?: SlideItem;
  row?: { table: TableHead; cells: SlideCell[] };
  keepWithNext?: boolean;
  /** A note under what came before it: it may use the slide's spare space at the foot rather than start a slide alone. */
  tail?: boolean;
  /** A short table's first row: the whole table's height, so it starts a slide rather than split over two. */
  whole?: number;
  /** With `whole`: how many rows the table has. */
  wholeRows?: number;
  /** A long table's row that starts a slide: its rows are shared evenly over its slides, none left nearly empty. */
  breakBefore?: boolean;
}

/**
 * How many lines a table's header takes: a header longer than an even share of the slide's width (18 px type, about 10 px
 * a character, 20 px of margins) wraps. A table of many columns (a column per wafer) has a header of two lines or more.
 */
function headerLines(headers: readonly string[]): number {
  const chars = Math.max(4, Math.floor(((W - 128) / headers.length - 20) / 11));
  return Math.max(1, ...headers.map((h) => Math.ceil(h.length / chars)));
}

function tablePieces(headers: string[], numeric: boolean[], rows: SlideCell[][], baseRowCost: number): Piece[] {
  // A short table is set larger: its rows are taller.
  const large = rows.length <= FEW_ROWS;
  const rowCost = large ? baseRowCost * 1.35 : baseRowCost;
  const table: TableHead = { headers, numeric, ...(large ? { large: true } : {}) };
  const head = 1.4 + (headerLines(headers) - 1) * 0.85;
  const whole = rows.length <= MAX_ROWS ? head + rows.length * rowCost : undefined;
  // Over several slides, as many rows on each: 10 rows are 5 and 5, not 8 and 2.
  const per = Math.ceil(rows.length / Math.ceil(rows.length / MAX_ROWS));
  return rows.map((cells, i) => ({
    cost: rowCost + (i === 0 ? head : 0), row: { table, cells },
    ...(i === 0 && whole ? { whole, wholeRows: rows.length } : {}),
    ...(!whole && i > 0 && i % per === 0 ? { breakBefore: true } : {}),
  }));
}

/** A table of more columns than this is cut into blocks of columns: at slide width, each column must still hold a figure. */
const MAX_COLUMNS = 10;
/** The columns of one block, after the first. */
const BLOCK_COLUMNS = 8;

/**
 * A table's columns, in blocks that fit a slide: all of them, or the first (each row's name) with the others shared out
 * evenly, at most `BLOCK_COLUMNS` to a block (a grouping field with a value per wafer gives a column per wafer).
 */
function columnBlocks(n: number): number[][] {
  if (n <= MAX_COLUMNS) return [Array.from({ length: n }, (_, i) => i)];
  const blocks = Math.ceil((n - 1) / BLOCK_COLUMNS);
  const per = Math.ceil((n - 1) / blocks);
  return Array.from({ length: blocks }, (_, b) => [0, ...Array.from({ length: Math.min(per, n - 1 - b * per) }, (_, i) => 1 + b * per + i)]);
}

/** The room a grid of maps has on a slide, in CSS pixels: the body's width, and its height less the legend under the maps. */
const GRID_WIDTH = W - 128;
const GRID_HEIGHT = 500;
/** A map's label under it, and the gaps between the maps. */
const GRID_LABEL = 24;
const GRID_GAP_X = 12;
const GRID_GAP_Y = 8;

/**
 * The evidence of an item: at least this much of a slide (about 300 px), and it stretches to fill the rest under its
 * sentence and labels; its maps share the right 40 % of the width.
 */
const EVIDENCE = 9.5;
const EVIDENCE_HEIGHT = 410;
const EVIDENCE_WIDTH = Math.floor((W - 128 - 32) * 0.4);
/** The pixel density charts are drawn at (canvas-adapter's capture), to know the size they were drawn at. */
const CAPTURE_RATIO = 2.5;
/** Half a slide's width, and the height charts have under a sentence, in CSS pixels. */
const HALF_W = (W - 128 - 32) / 2;
const CHART_H = 430;
/** Two charts share a slide only when each shows at least this share of the size it was drawn at. */
const PAIR_SCALE = 0.9;
/** Charts on a slide: at least this much of it (about 300 px), and they stretch to fill the rest under the text above. */
const CHARTS = 9.5;

/** The columns, and each map's size, that fit `n` maps beside an item's chart as large as they can be. */
function evidenceGridFit(n: number): { columns: number; size: number } {
  let best = { columns: n, size: 0 };
  for (let rows = 1; rows <= n; rows++) {
    const columns = Math.ceil(n / rows);
    const size = Math.floor(Math.min((EVIDENCE_WIDTH - (columns - 1) * GRID_GAP_X) / columns, (EVIDENCE_HEIGHT - rows * GRID_LABEL - (rows - 1) * GRID_GAP_Y - 22) / rows));
    if (size > best.size) best = { columns, size };
  }
  return best;
}

/** The columns, and each map's size, that fit `n` maps on a slide as large as they can be. */
function gridFit(n: number): { columns: number; size: number } {
  let best = { columns: n, size: 0 };
  for (let rows = 1; rows <= n; rows++) {
    const columns = Math.ceil(n / rows);
    const size = Math.floor(Math.min(
      (GRID_WIDTH - (columns - 1) * GRID_GAP_X) / columns,
      (GRID_HEIGHT - rows * GRID_LABEL - (rows - 1) * GRID_GAP_Y) / rows,
    ));
    if (size > best.size) best = { columns, size };
  }
  return best;
}

/** A slide's sentence is at most two lines (24 px type): longer, it ends at the last clause that fits. */
const SENTENCE_MAX = 170;
export function slideSentence(text: string): string {
  if (text.length <= SENTENCE_MAX) return text;
  const cut = Math.max(text.lastIndexOf('; ', SENTENCE_MAX), text.lastIndexOf('. ', SENTENCE_MAX));
  return cut > SENTENCE_MAX / 2 ? text.slice(0, cut) + (text[cut] === '.' ? '.' : '') : text;
}

/** A table of at most this many rows is set larger on a slide (`.few`). */
const FEW_ROWS = 5;
/** Metric tiles to a row: all in one up to 4, three to a row from 5, so the tiles are large. */
const metricColumns = (n: number): number => (n <= 4 ? Math.max(1, n) : 3);

/** The most label and value pairs on a slide (two to a row). */
const MAX_FIELDS = 16;
/** A value too long for its place: a list by how many and its first and last, else cut at a word. */
function shortValue(value: string): string {
  if (value.length <= 60) return value;
  const parts = value.split(', ');
  if (parts.length > 2) return `${parts.length} values: ${parts[0]} … ${parts[parts.length - 1]}`;
  return `${value.slice(0, value.lastIndexOf(' ', 57) > 30 ? value.lastIndexOf(' ', 57) : 57)} …`;
}

/** The most items of Worth a look on a slide. */
const MAX_ITEMS = 6;

/** "2 High, 5 Low": how many of each level, the strongest first. */
function levelCounts(levels: readonly string[]): string {
  const order = ['High', 'Medium', 'Low'];
  const counts = new Map<string, number>();
  for (const l of levels) counts.set(l, (counts.get(l) ?? 0) + 1);
  return [...counts].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([l, n]) => `${n} ${l}`).join(', ');
}

/** A cell's figure, for ranking: a delta, or the first number in its text; NaN when it has none ("—"). */
function cellNumber(cell: ReportCell | undefined): number {
  if (cell === undefined) return NaN;
  if (typeof cell !== 'string' && 'delta' in cell) return cell.delta;
  const m = /-?[\d,]*\.?\d+/.exec((typeof cell === 'string' ? cell : cell.text).replace(/−/g, '-'));
  return m ? Number(m[0].replace(/,/g, '')) : NaN;
}
const cellText = (cell: ReportCell | undefined): string => (cell === undefined ? '' : typeof cell === 'string' ? cell : 'delta' in cell ? formatPoints(cell.delta) : cell.text);
/** A row the table marks as bad news: a shortfall's tint, or a flagged cell. Never left out of a slide. */
const warns = (row: readonly ReportCell[]): boolean => row.some((c) => typeof c !== 'string' && ('delta' in c ? shortfallStep(c.delta) > 0 : !!c.flag));

/**
 * A table as a slide shows it (`SlideTable`): its slide columns; at most MAX_ROWS rows, the rows it marks as bad news
 * first and then the worst by its ranking column; and a note that describes the rows left out, so what is not shown is
 * never unsaid ("18 more tests: limit yield 99.2% to 100.0%, none marked"). Rows keep the table's order when it has no
 * ranking. The Summary report shows every row.
 */
export function fitTable(block: Extract<ReportBlock, { kind: 'table' }>): { headers: string[]; rows: ReportCell[][]; note?: string } {
  const hint = block.slide;
  const cols = hint?.columns ?? block.headers.map((_, i) => i);
  const pick = (r: readonly ReportCell[]): ReportCell[] => cols.map((c) => r[c]);
  const headers = cols.map((c) => block.headers[c]);
  if (block.rows.length <= MAX_ROWS) return { headers, rows: block.rows.map(pick) };
  const indexed = block.rows.map((r, i) => ({ r, i, warn: warns(r) }));
  let kept: typeof indexed;
  if (hint?.rank) {
    const { column, worst } = hint.rank;
    const badness = (r: readonly ReportCell[]): number => { const v = cellNumber(r[column]); return Number.isNaN(v) ? -Infinity : worst === 'low' ? -v : v; };
    kept = [...indexed].sort((a, b) => Number(b.warn) - Number(a.warn) || badness(b.r) - badness(a.r) || a.i - b.i).slice(0, MAX_ROWS);
  } else {
    // No ranking: the table's own order, every marked row kept.
    const marked = indexed.filter((x) => x.warn).slice(0, MAX_ROWS);
    kept = [...marked, ...indexed.filter((x) => !x.warn).slice(0, MAX_ROWS - marked.length)].sort((a, b) => a.i - b.i);
  }
  const keptSet = new Set(kept.map((x) => x.i));
  const left = indexed.filter((x) => !keptSet.has(x.i));
  const noun = hint?.noun ?? 'rows';
  const parts: string[] = [];
  if (hint?.describe !== undefined) {
    const d = hint.describe;
    const valued = left.filter((x) => Number.isFinite(cellNumber(x.r[d])));
    if (valued.length) {
      const lo = valued.reduce((a, b) => (cellNumber(b.r[d]) < cellNumber(a.r[d]) ? b : a));
      const hi = valued.reduce((a, b) => (cellNumber(b.r[d]) > cellNumber(a.r[d]) ? b : a));
      const name = block.headers[d].toLowerCase();
      parts.push(cellText(lo.r[d]) === cellText(hi.r[d]) ? `${name} ${cellText(lo.r[d])}` : `${name} ${cellText(lo.r[d])} to ${cellText(hi.r[d])}`);
    }
    if (valued.length < left.length) parts.push(`${left.length - valued.length} with no ${block.headers[d].toLowerCase()}`);
  }
  if (indexed.some((x) => x.warn) && !left.some((x) => x.warn)) parts.push('none marked');
  const note = `${left.length} more ${noun}${parts.length ? `: ${parts.join(', ')}` : ''}. Every row is in the Summary report.`;
  return { headers, rows: (hint?.rank ? kept : kept).map((x) => pick(x.r)), note };
}

function blockPieces(block: ReportBlock, source: FigureSource): Piece[] {
  const src = (f: ReportFigure): string | undefined => { const r = source(f); return typeof r === 'string' ? r : r?.src; };
  switch (block.kind) {
    case 'figure': {
      const url = src(block.figure);
      return url ? [{ cost: FULL_SLIDE, item: { kind: 'map', src: url, alt: block.alt, legend: block.legend, ...(block.caption ? { caption: block.caption } : {}) } }] : [];
    }
    case 'badges':
      return block.badges.length ? [{ cost: 1.6, item: { kind: 'badges', badges: block.badges } }] : [];
    case 'evidence': {
      const r = block.chart ? source(block.chart) : undefined;
      const chartUrl = typeof r === 'string' ? r : r?.src;
      const chart = chartUrl ? { src: chartUrl, alt: (typeof r === 'object' ? r?.alt : undefined) ?? 'Chart', ...(typeof r === 'object' && r?.width && r?.height ? { width: r.width, height: r.height } : {}) } : undefined;
      const maps = block.maps.flatMap((m) => { const url = src(m.figure); return url ? [{ src: url, label: m.label }] : []; });
      if (!chart && !maps.length) return [];
      // The maps share the right half of the slide's width and the evidence's height: as few rows as keep them large.
      const fit = maps.length ? evidenceGridFit(maps.length) : { columns: 1, size: 0 };
      return [{ cost: EVIDENCE, item: { kind: 'evidence', ...(chart ? { chart } : {}), maps, columns: fit.columns, size: fit.size, legend: block.legend } }];
    }
    case 'plots':
    case 'charts': {
      const shown = (block.kind === 'charts' ? block.charts : block.plots).flatMap((c: ReportFigure) => {
        const r = source(c);
        const url = typeof r === 'string' ? r : r?.src;
        if (!url) return [];
        const o = typeof r === 'object' ? r : undefined;
        return [{ src: url, alt: o?.alt ?? 'Chart', width: o?.width, height: o?.height, wide: !!o?.width && !!o?.height && o.width / o.height > WIDE_CHART }];
      });
      // Two to a slide, side by side, in the order chosen, when each still shows at least PAIR_SCALE of the size it was
      // drawn at in half the slide; else one with the slide's width (a heatmap of every wafer, a tall chart).
      const halfFits = (c: { width?: number; height?: number }): boolean => !c.width || !c.height
        || Math.min(HALF_W / (c.width / CAPTURE_RATIO), CHART_H / (c.height / CAPTURE_RATIO)) >= PAIR_SCALE;
      const pieces: Piece[] = [];
      for (let i = 0; i < shown.length;) {
        const pair = !shown[i].wide && shown[i + 1] && !shown[i + 1].wide && halfFits(shown[i]) && halfFits(shown[i + 1]);
        const take = shown.slice(i, i + (pair ? 2 : 1));
        pieces.push({ cost: CHARTS, item: { kind: 'charts', charts: take.map(({ wide: _w, ...c }) => c) } });
        i += take.length;
      }
      return pieces;
    }
    case 'figures': {
      const maps = block.figures.flatMap((f) => { const url = src(f.figure); return url ? [{ src: url, label: f.label }] : []; });
      // One to a slide: each large, with the legend and its label.
      if (block.perSlide === 1) {
        return maps.map((m): Piece => ({ cost: FULL_SLIDE, item: { kind: 'map', src: m.src, alt: m.label, legend: block.legend, caption: m.label } }));
      }
      // A chosen number to a slide: in the rows and columns that give the largest maps, so fewer maps are larger.
      if (block.perSlide) {
        const { columns, size } = gridFit(Math.min(block.perSlide, maps.length));
        const pieces: Piece[] = [];
        for (let i = 0; i < maps.length; i += block.perSlide) {
          pieces.push({ cost: FULL_SLIDE, item: { kind: 'grid', columns, size, maps: maps.slice(i, i + block.perSlide), legend: block.legend } });
        }
        return pieces;
      }
      // As few slides as hold every map at a readable size (at most GRID_ROWS rows of at most GRID_MAX_COLUMNS), the maps
      // spread evenly over them so no slide is left nearly empty, each with the legend so it can be read alone.
      const slidesNeeded = Math.ceil(maps.length / (GRID_ROWS * GRID_MAX_COLUMNS));
      const per = Math.ceil(maps.length / Math.max(1, slidesNeeded));
      const columns = Math.max(GRID_COLUMNS, Math.ceil(per / GRID_ROWS));
      const pieces: Piece[] = [];
      for (let i = 0; i < maps.length; i += per) pieces.push({ cost: FULL_SLIDE, item: { kind: 'grid', columns, maps: maps.slice(i, i + per), legend: block.legend } });
      return pieces;
    }
    case 'metrics':
      return [{ cost: Math.ceil(block.items.length / metricColumns(block.items.length)) * 5.2, item: { kind: 'metrics', items: block.items, columns: metricColumns(block.items.length) } }];
    case 'definitions': {
      // On a slide: a long list of values by its count and its ends; at most MAX_FIELDS fields, the rest named in a note.
      const entries = block.entries.slice(0, MAX_FIELDS).map((e) => ({ ...e, value: shortValue(e.value) }));
      const left = block.entries.slice(MAX_FIELDS);
      const note = left.length ? `${left.length} more: ${left.map((e) => e.label).join(', ')}. Every value is in the Summary report.` : undefined;
      return [
        { cost: Math.ceil(entries.length / 2) * 1.3, item: { kind: 'definitions', entries } },
        ...(note ? [{ cost: textCost(note), item: { kind: 'text', text: note, style: 'note' }, tail: true } as Piece] : []),
      ];
    }
    case 'text': {
      // A slide's sentence at most two lines.
      const text = block.style === 'headline' ? slideSentence(block.text) : block.text;
      return text ? [{ cost: textCost(text, block.style), item: { kind: 'text', text, style: block.style }, tail: block.style === 'legend', keepWithNext: block.style === 'headline' }] : [];
    }
    case 'subheading':
      return [{ cost: 1.8, item: { kind: 'subheading', text: block.text }, keepWithNext: true }];
    case 'table': {
      if (!block.rows.length) return [{ cost: 1, item: { kind: 'text', text: block.emptyMessage ?? 'No data', style: 'note' } }];
      // On a slide: at most MAX_ROWS rows, the bad news first, and what is left out described (`fitTable`).
      const fit = fitTable(block);
      const numeric = numericColumns(fit.rows, fit.headers.length);
      const cells = fit.rows.map((r) => r.map(slideCell));
      // A table too wide for a slide is shown as several, each with the first column (the row's name).
      return [
        ...columnBlocks(fit.headers.length).flatMap((cols) =>
          tablePieces(cols.map((c) => fit.headers[c]), cols.map((c) => numeric[c]), cells.map((r) => cols.map((c) => r[c])), ROW)),
        ...(fit.note ? [{ cost: textCost(fit.note), item: { kind: 'text', text: fit.note, style: 'note' }, tail: true } as Piece] : []),
      ];
    }
    case 'findings': {
      const { rows: all, coverageHeader, notes } = findingRows(block.findings, block.totalWafers);
      if (!all.length) return [{ cost: 1, item: { kind: 'text', text: 'No significant findings', style: 'note' } }];
      // The strongest MAX_ROWS, in the table's own order (a pattern with what it explains under it); the rest counted by strength.
      const strength = (r: typeof all[number]): number => ['high', 'medium', 'low'].indexOf(SEVERITY_MARK[r.finding.severity].tier);
      const kept = new Set([...all].map((r, i) => ({ r, i })).sort((a, b) => strength(a.r) - strength(b.r) || a.i - b.i).slice(0, MAX_ROWS).map((x) => x.r));
      const rows = all.filter((r) => kept.has(r));
      const left = all.filter((r) => !kept.has(r));
      const leftNote = left.length ? `${left.length} more finding${left.length === 1 ? '' : 's'}: ${levelCounts(left.map((r) => SEVERITY_MARK[r.finding.severity].level))}. Every finding is in the Summary report.` : undefined;
      const cells = rows.map((r): SlideCell[] => {
        const tier = SEVERITY_MARK[r.finding.severity].tier;
        return [
          { text: SEVERITY_MARK[r.finding.severity].level, nowrap: true, ...(tier === 'high' || tier === 'medium' ? { tone: tier } : {}) },
          { text: r.region, ...(r.nested ? { indent: true } : {}) },
          { text: r.metric },
          { text: r.delta, numeric: true },
          { text: r.coverage, numeric: true },
        ];
      });
      return [
        ...tablePieces(['Strength', 'Region', 'Metric', 'Delta', coverageHeader], [false, false, false, true, true], cells, ROW),
        ...[...(leftNote ? [leftNote] : []), ...notes].map((n): Piece => ({ cost: textCost(n), item: { kind: 'text', text: n, style: 'note' }, tail: true })),
      ];
    }
    case 'synthesis': {
      const s = block.synthesis;
      // The costliest MAX_ITEMS, by their short names on a slide; the rest counted by importance.
      const allRead = synthesisRows(s);
      const read = allRead.slice(0, MAX_ITEMS);
      const leftItems = allRead.slice(MAX_ITEMS);
      // Its items by their short names when each has a slide of its own, or when they are the Low ones listed together.
      const cells = read.map((r): SlideCell[] => [
        { text: r.impact, nowrap: true, ...(r.item.impact === 'high' || r.item.impact === 'medium' ? { tone: r.item.impact } : {}) },
        block.brief ? { text: r.brief } : { lead: r.brief, text: r.text },
        { text: r.cost, numeric: true, muted: true },
      ]);
      const low = [
        leftItems.length ? `${leftItems.length} more item${leftItems.length === 1 ? '' : 's'}: ${levelCounts(leftItems.map((r) => r.impact))}.` : '',
        synthesisLowStrengthLine(s, block.findingsListed === false ? '' : 'in the Findings table') ?? '',
      ].filter(Boolean).join(' ') || undefined;
      const checked = block.findingsListed === false ? s.checked : `${s.checked} Every finding is in the Findings table.`;
      return [
        ...(block.headline !== false ? [{ cost: textCost(s.headline, 'headline'), item: { kind: 'text', text: s.headline, style: 'headline' } } as Piece] : []),
        ...(s.nothing ? [{ cost: 1, item: { kind: 'text', text: s.nothing, style: 'note' } } as Piece] : []),
        // A row is as tall as its text, which wraps at about 75 characters (27 px a line).
        ...tablePieces(['Impact', 'What stands out', 'Cost'], [false, false, true], cells, ROW)
          .map((p, i) => ({ ...p, cost: p.cost - ROW + 0.45 + Math.ceil((read[i].brief.length + (block.brief ? 0 : read[i].text.length + 1)) / 75) * 0.85 })),
        ...(low ? [{ cost: textCost(low), item: { kind: 'text', text: low, style: 'note' } } as Piece] : []),
        ...(block.checked !== false ? [{ cost: textCost(checked), item: { kind: 'text', text: checked, style: 'note' } } as Piece] : []),
      ];
    }
  }
}

/** A page's items: each run of table rows joined into one table with its header. */
function pieceItems(pieces: Piece[]): SlideItem[] {
  const out: SlideItem[] = [];
  let open: { head: TableHead; item: Extract<SlideItem, { kind: 'table' }> } | undefined;
  for (const p of pieces) {
    if (p.row) {
      if (!open || open.head !== p.row.table) {
        open = { head: p.row.table, item: { kind: 'table', headers: p.row.table.headers, numeric: p.row.table.numeric, rows: [], ...(p.row.table.large ? { large: true } : {}) } };
        out.push(open.item);
      }
      open.item.rows.push(p.row.cells);
    } else if (p.item) {
      open = undefined;
      // A large map below something else on its slide (a group's sentence) is drawn a little smaller to fit.
      out.push(p.item.kind === 'map' && out.length ? { ...p.item, compact: true } : p.item);
    }
  }
  return out;
}

/** One slide's worth of a section: its page and how much of a slide its body takes. */
interface SectionPage extends SlidePage { cost: number;
  /** Only tables of a few columns and short notes: it can share a slide side by side with another narrow page. */
  narrow: boolean }

/** A section's pages: its blocks laid into pages of at most `BUDGET` units, the title marked on each further page. */
function sectionPages(section: ReportSection, src: FigureSource): SectionPage[] {
  const pages: Array<{ pieces: Piece[]; cost: number }> = [{ pieces: [], cost: 0 }];
  const pieces = section.blocks.flatMap((b) => blockPieces(b, src));
  const narrow = section.blocks.every((b) => (b.kind === 'table' && b.headers.length <= NARROW_COLUMNS) || b.kind === 'text');
  const rowsOn = (pg: { pieces: Piece[] }): number => pg.pieces.filter((x) => x.row).length;
  pieces.forEach((p, i) => {
    const page = pages[pages.length - 1];
    // A heading or a sentence never ends a slide: it moves to the next one with what it heads.
    const need = p.keepWithNext ? p.cost + (pieces[i + 1]?.whole ?? pieces[i + 1]?.cost ?? 0) + 1.2 : p.whole ?? p.cost;
    const full = page.cost > 0 && page.cost + need > BUDGET + (p.tail ? TAIL_ROOM : 0);
    const rowsFull = p.row && rowsOn(page) + (p.wholeRows ?? 1) > MAX_ROWS && rowsOn(page) > 0;
    if (full || rowsFull || (p.breakBefore && page.pieces.length)) pages.push({ pieces: [], cost: 0 });
    const into = pages[pages.length - 1];
    into.pieces.push(p);
    into.cost += p.cost;
  });
  // A slide of notes alone ("Compared: …", "Nothing else was found") is never made: they go under what they note.
  for (let k = pages.length - 1; k > 0; k--) {
    if (pages[k].pieces.every((x) => x.item?.kind === 'text' && x.item.style !== 'headline')) {
      pages[k - 1].pieces.push(...pages[k].pieces);
      pages[k - 1].cost += pages[k].cost;
      pages.splice(k, 1);
    }
  }
  // A section of notes alone (nothing was found here): its first note is the slide's sentence, the message it gives.
  const first = pages[0];
  if (first.pieces.length && first.pieces.every((x) => x.item?.kind === 'text' && x.item.style !== 'headline')) {
    // The first that fits two lines: a list cut short would say less than it seems to.
    const at = first.pieces.findIndex((x) => { const t = (x.item as Extract<SlideItem, { kind: 'text' }>).text; return slideSentence(t) === t; });
    if (at >= 0) {
      const lead = first.pieces[at].item as Extract<SlideItem, { kind: 'text' }>;
      first.pieces.splice(at, 1);
      first.pieces.unshift({ cost: textCost(lead.text, 'headline'), item: { ...lead, style: 'headline' } });
    }
  }
  const { title, subtitle } = splitTitle(section.title);
  return pages.filter((pg) => pg.pieces.length).map((pg, i) => ({
    title: i === 0 ? title : `${title}${CONTINUED}`,
    ...(subtitle ? { subtitle } : {}),
    // Only a sentence (and its notes): a statement.
    ...(pg.pieces.every((x) => x.item?.kind === 'text') && pg.pieces.filter((x) => x.item?.kind === 'text' && x.item.style === 'headline').length === 1 ? { statement: true } : {}),
    items: pieceItems(pg.pieces),
    cost: pg.cost,
    narrow,
  }));
}

/** A table of at most this many columns fits half a slide's width. */
const NARROW_COLUMNS = 5;

/** A slide of sections: one page, pages one under another, or two narrow pages side by side. */
interface SlideLayout { pages: SectionPage[]; columns: boolean;
  /** It holds one section, all of it: the only kind a narrow section may stand beside. */
  whole?: boolean }

/**
 * Lays sections onto slides so that a slide is not left mostly empty. A section that fits whole joins the slide before
 * it: beside it when both are narrow tables, else under it with its own heading. A section that runs over several
 * slides starts on a slide of its own.
 */
function packSlides(sections: readonly ReportSection[], src: FigureSource): SlideLayout[] {
  // One section to a slide, one message each: sections are never stacked or set side by side.
  return sections.map((s) => sectionPages(s, src)).filter((pages) => pages.length)
    .flatMap((pages) => pages.map((pg): SlideLayout => ({ pages: [pg], columns: false, whole: pages.length === 1 })));
}

function madeWith(options: ReportDeckOptions): string {
  return options.producer
    ? `Made with ${options.producer.name} ${options.producer.version} and wafermap ${options.libraryVersion}`
    : `Made with wafermap ${options.libraryVersion}`;
}

/** The report document as slides: what each slide holds, in order, for any writer. */
export function layoutReportSlides(doc: ReportDocument, options: ReportDeckOptions): ReportSlides {
  const producer = options.producer;
  const named = splitTitle(doc.title);
  const slides: ReportSlide[] = [{
    kind: 'title', title: named.title, ...(named.subtitle ? { subtitle: named.subtitle } : {}), ...(options.subtitle ? { note: options.subtitle } : {}),
    facts: [...(doc.facts ?? []), { label: 'Prepared', value: options.now }],
    madeWith: madeWith(options),
    ...(producer?.url ? { url: producer.url.replace(/^https?:\/\//, '') } : {}),
    ...(producer?.icon ? { icon: producer.icon } : {}),
  }];

  // What the contents slide lists: each part (in a deck of several) and each section, at the slide it starts on.
  const contents: Array<{ title: string; at: number; part?: boolean }> = [];
  const shownParts = doc.parts.map((part) => ({ part, laid: packSlides(part.sections, options.figureSrc ?? (() => undefined)) }))
    // A part left with nothing to show (its charts not drawn) has no slides, and no divider or contents entry either.
    .filter((p) => p.laid.length);
  shownParts.forEach(({ part, laid }, pi) => {
    if (shownParts.length > 1) {
      // The divider names what sets the part apart, alone; the presentation's title and the lot are said already.
      const heading = part.heading ?? splitTitle(part.title).subtitle ?? part.title;
      const sub = [`Part ${pi + 1} of ${shownParts.length}`, ...(part.note ? [part.note] : [])].join(' · ');
      contents.push({ title: heading, at: slides.length, part: true });
      slides.push({ kind: 'divider', title: heading, subtitle: sub });
    }
    for (const { pages, columns } of laid) {
      // One entry for a run of sections of one name (a group comparison's field after field).
      for (const pg of pages) if (!pg.title.endsWith(CONTINUED) && contents[contents.length - 1]?.title !== pg.title) contents.push({ title: pg.title, at: slides.length });
      slides.push({ kind: 'sections', columns, pages: pages.map(({ title, subtitle, items, statement }) => ({ title, ...(subtitle ? { subtitle } : {}), ...(statement ? { statement } : {}), items })) });
    }
  });

  // Data details, always last: what a reader needs to trace a figure back to its data and settings.
  slides.push({ kind: 'details', entries: [
    ...(doc.details ?? []),
    ...(options.details ?? []),
    { label: 'Made with', value: madeWith(options).replace(/^Made with /, '') },
    { label: 'Prepared', value: options.now },
  ] });
  contents.push({ title: 'Data details', at: slides.length - 1 });

  // Contents, after the title page, every entry with its slide's number.
  if (contents.filter((c) => !c.part).length > CONTENTS_FROM) {
    // 1-based, and one further on for the contents slide itself.
    slides.splice(1, 0, { kind: 'contents', entries: contents.map((c) => ({ title: c.title, slide: c.at + 2, ...(c.part ? { part: true } : {}) })) });
  }
  return { title: doc.title, colours: slideColours(doc.dataColors), generator: madeWith(options).replace(/^Made with /, ''), slides };
}

// ── The HTML writer ────────────────────────────────────────────────────────────

const esc = escHtml;

function cellHtml(cell: SlideCell): string {
  const cls = [cell.numeric ? 'num' : '', cell.muted ? 'muted' : '', cell.nowrap ? 'nowrap' : '', cell.shortfall ? `low-${cell.shortfall}` : '',
    cell.tone ? `tone-${cell.tone}` : '', cell.indent ? 'indent' : ''].filter(Boolean).join(' ');
  const text = cell.lead ? `<strong>${esc(cell.lead)}</strong> ${esc(cell.text)}` : esc(cell.text);
  const bar = cell.bar
    ? `<span class="bar" aria-hidden="true"><i style="width:${barPercent(cell.bar.percent).toFixed(1)}%${cell.bar.color ? `;background:${esc(cell.bar.color)}` : ''}"></i></span>`
    : '';
  return `<td${cls ? ` class="${cls}"` : ''}>${cell.bar ? `<span class="barcell">${text}${bar}</span>` : text}</td>`;
}

function swatchesHtml(legend: readonly ReportSwatch[], column = false): string {
  return legend.length
    ? `<ul class="swatches${column ? ' column' : ''}">${legend.map((l) => `<li><i style="background:${esc(l.color)}"></i>${esc(l.label)}</li>`).join('')}</ul>`
    : '';
}

function itemHtml(item: SlideItem): string {
  switch (item.kind) {
    case 'table':
      // A short table in larger type, so it reads across a room and fills its slide.
      return `<table${item.large ? ' class="few"' : ''}><thead><tr>${item.headers.map((h, i) => `<th${item.numeric[i] ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>`
        + `<tbody>${item.rows.map((r) => `<tr>${r.map(cellHtml).join('')}</tr>`).join('')}</tbody></table>`;
    case 'metrics':
      return `<dl class="metrics" style="grid-template-columns:repeat(${item.columns},1fr)">${item.items.map((m) => `<div><dd>${esc(m.value)}</dd><dt>${esc(m.label)}</dt>${m.hint ? `<span>${esc(m.hint)}</span>` : ''}</div>`).join('')}</dl>`;
    case 'definitions':
      return `<dl class="defs">${item.entries.map((e) => `<div><dt>${esc(e.label)}</dt><dd>${esc(e.value)}</dd></div>`).join('')}</dl>`;
    case 'text':
      return `<p class="${item.style}">${esc(item.text)}</p>`;
    case 'subheading':
      return `<h3>${esc(item.text)}</h3>`;
    case 'badges':
      return `<ul class="badges">${item.badges.map((b) => `<li${b.tone && b.tone !== 'low' ? ` class="tone-${b.tone}"` : ''}>${esc(b.text)}</li>`).join('')}</ul>`;
    case 'map':
      return `<div class="figure"><figure class="map${item.compact ? ' compact' : ''}"><img src="${esc(item.src)}" alt="${esc(item.alt)}">${item.caption ? `<figcaption>${esc(item.caption)}</figcaption>` : ''}</figure>${swatchesHtml(item.legend, true)}</div>`;
    case 'grid':
      return `<div class="grid" style="grid-template-columns:repeat(${item.columns},${item.size ? `${item.size}px);justify-content:center` : '1fr)'}">${item.maps.map((m) =>
        `<figure><img src="${esc(m.src)}" alt="${esc(m.label)}"><figcaption>${esc(m.label)}</figcaption></figure>`).join('')}</div>${swatchesHtml(item.legend)}`;
    case 'evidence': {
      const chart = item.chart ? `<figure class="chart"><img src="${esc(item.chart.src)}" alt="${esc(item.chart.alt)}"></figure>` : '';
      const maps = item.maps.length
        ? `<div class="evidence-maps"><div class="grid" style="grid-template-columns:repeat(${item.columns},${item.size}px);justify-content:center">${item.maps.map((m) =>
          `<figure><img src="${esc(m.src)}" alt="${esc(m.label)}">${m.label ? `<figcaption>${esc(m.label)}</figcaption>` : ''}</figure>`).join('')}</div>${swatchesHtml(item.legend)}</div>`
        : '';
      return `<div class="evidence${chart && maps ? '' : ' one'}">${chart}${maps}</div>`;
    }
    case 'charts':
      return `<div class="charts${item.charts.length === 1 ? ' one' : ''}">${item.charts.map((c) =>
        `<figure class="chart"><img src="${esc(c.src)}" alt="${esc(c.alt)}"></figure>`).join('')}</div>`;
  }
}

function slideHtml(slide: ReportSlide): string {
  switch (slide.kind) {
    case 'title':
      // The program's mark is the only colour on the title page.
      return `<section class="slide title-slide">
  ${slide.icon ? `<img class="mark" src="${esc(slide.icon)}" alt="" width="96" height="96">` : ''}
  <h1>${esc(slide.title)}</h1>
  ${slide.subtitle ? `<p class="subtitle lead">${esc(slide.subtitle)}</p>` : ''}
  ${slide.note ? `<p class="subtitle">${esc(slide.note)}</p>` : ''}
  <dl class="facts">${slide.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
  <p class="made-with">${esc(slide.madeWith)}${slide.url ? `<br>${esc(slide.url)}` : ''}</p>
</section>`;
    case 'contents': {
      // Every entry a link to its slide, which a printed PDF keeps as a link too.
      const items = slide.entries.map((c) => `<li class="${c.part ? 'toc-part' : ''}"><a href="#slide-${c.slide}"><span>${esc(c.title)}</span><span class="toc-n">${c.slide}</span></a></li>`);
      return `<section class="slide"><h2>Contents</h2><div class="body"><ol class="toc${items.length > 22 ? ' many' : ''}">${items.join('')}</ol></div></section>`;
    }
    case 'divider':
      return `<section class="slide divider-slide"><h1>${esc(slide.title)}</h1>${slide.subtitle ? `<p class="subtitle">${esc(slide.subtitle)}</p>` : ''}</section>`;
    case 'sections': {
      const page = (pg: SlidePage): string => `<div class="body${pg.statement ? ' statement' : ''}">${pg.items.map(itemHtml).join('')}</div>`;
      const heading = (pg: SlidePage, cls = ''): string => `<h2${cls ? ` class="${cls}"` : ''}>${esc(pg.title)}</h2>${pg.subtitle ? `<p class="h2-sub">${esc(pg.subtitle)}</p>` : ''}`;
      // Two narrow sections side by side come first; any section after them is under both.
      const side = slide.columns ? slide.pages.slice(0, 2) : [];
      const under = slide.columns ? slide.pages.slice(2) : slide.pages;
      const body = (side.length ? `<div class="columns">${side.map((pg) => `<div>${heading(pg)}${page(pg)}</div>`).join('')}</div>` : '')
        + under.map((pg, i) => `${heading(pg, i || side.length ? 'next' : '')}${page(pg)}`).join('');
      return `<section class="slide${slide.pages.length > 1 ? ' shared' : ''}">${body}</section>`;
    }
    case 'details':
      return `<section class="slide"><h2>Data details</h2><div class="body"><dl class="defs single">${slide.entries.map((d) =>
        `<div><dt>${esc(d.label)}</dt><dd>${esc(d.value)}</dd></div>`).join('')}</dl></div></section>`;
  }
}

/** Slides as a self-contained HTML deck. */
export function slidesHtml(deck: ReportSlides): string {
  const total = deck.slides.length;
  const numbered = deck.slides.map((s, i) => slideHtml(s).replace('<section class="slide', `<section id="slide-${i + 1}" aria-roledescription="slide" aria-label="${i + 1} of ${total}" data-n="${i + 1} / ${total}" class="slide`));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${esc(deck.generator)}">
<title>${esc(deck.title)}</title>
<style>
${deckStyles(deck.colours)}
</style>
</head>
<body>
<main class="deck" aria-label="${esc(deck.title)}">
${numbered.join('\n')}
</main>
<p class="hint" role="note">Use the arrow keys to move between slides and F for full screen. To make a PDF, use Print and choose Save as PDF, Landscape.</p>
<script>
${DECK_SCRIPT}
</script>
</body>
</html>`;
}

/** The report document as a self-contained HTML slide deck. */
export function renderReportDeckHtml(doc: ReportDocument, options: ReportDeckOptions): string {
  return slidesHtml(layoutReportSlides(doc, options));
}

/** One slide at a time, scaled to the window. Without the script every slide shows, one under the other. */
const DECK_SCRIPT = `(function () {
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  if (!slides.length) return;
  var i = 0;
  document.body.classList.add('presenting');
  // The keys hint covers the foot of a slide: it shows for a few seconds at the start, and again on a key that does nothing.
  var hint = document.querySelector('.hint');
  var hintTimer = 0;
  function flashHint() {
    if (!hint) return;
    hint.classList.remove('faded');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { hint.classList.add('faded'); }, 4000);
  }
  function fit() {
    var s = Math.min(window.innerWidth / ${W}, window.innerHeight / ${H});
    document.documentElement.style.setProperty('--scale', String(s));
  }
  function show(n) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach(function (el, k) { el.classList.toggle('current', k === i); el.setAttribute('aria-hidden', k === i ? 'false' : 'true'); });
    if (history.replaceState) history.replaceState(null, '', '#' + (i + 1));
  }
  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ' || k === 'Enter') { show(i + 1); e.preventDefault(); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') { show(i - 1); e.preventDefault(); }
    else if (k === 'Home') { show(0); e.preventDefault(); }
    else if (k === 'End') { show(slides.length - 1); e.preventDefault(); }
    else if (k === 'f' || k === 'F') {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    }
    else if (k.length === 1 || k === 'Escape') flashHint();
  });
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('a')) return;
    show(e.clientX < window.innerWidth / 3 ? i - 1 : i + 1);
  });
  window.addEventListener('resize', fit);
  // A slide's address is #N or #slide-N (the contents slide links to the second, which a printed PDF keeps).
  function hashSlide() { var m = /(\\d+)$/.exec(location.hash); return m ? parseInt(m[1], 10) : NaN; }
  window.addEventListener('hashchange', function () { var n = hashSlide(); if (!isNaN(n) && n - 1 !== i) show(n - 1); });
  var start = hashSlide();
  fit();
  show(isNaN(start) ? 0 : start - 1);
  flashHint();
})();`;

function deckStyles(C: SlideColours): string {
  return `
  :root {
    --ink: ${C.ink}; --muted: ${C.muted}; --line: ${C.line}; --surface: ${C.surface};
    --bar: ${C.bar}; --high: ${C.high}; --medium: ${C.medium};
    --low-1: ${(C.shortfallTints ?? [shortfallColor(1), shortfallColor(2), shortfallColor(3)])[0]}; --low-2: ${(C.shortfallTints ?? [shortfallColor(1), shortfallColor(2), shortfallColor(3)])[1]}; --low-3: ${(C.shortfallTints ?? [shortfallColor(1), shortfallColor(2), shortfallColor(3)])[2]};
    --scale: 1;
    color-scheme: light;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #e9ecf0; color: var(--ink);
    font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", sans-serif; }
  .deck { display: flex; flex-direction: column; align-items: center; gap: 24px; padding: 24px 0; }
  .slide { position: relative; width: ${W}px; height: ${H}px; padding: 48px 64px 40px; background: #fff; overflow: hidden;
    box-shadow: 0 1px 4px rgba(0,0,0,.15); display: flex; flex-direction: column; }
  .slide::after { content: attr(data-n); position: absolute; right: 32px; bottom: 18px; font-size: 13px; color: var(--muted); }
  .title-slide::after, .divider-slide::after { content: none; }
  h1 { font-size: 52px; line-height: 1.12; margin: 0 0 12px; font-weight: 700; }
  h2 { font-size: 34px; line-height: 1.2; margin: 0 0 18px; font-weight: 700; }
  h2:has(+ .h2-sub) { margin-bottom: 2px; }
  .h2-sub { font-size: 20px; color: var(--muted); margin: 0 0 16px; }
  h2.next { margin-top: 26px; }
  .columns { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; min-height: 0; }
  .columns h2 { font-size: 28px; }
  .columns .bar { width: 90px; }
  .slide.shared .body { flex: none; }
  h3 { font-size: 24px; margin: 14px 0 8px; }
  .body { flex: 1; min-height: 0; font-size: 20px; display: flex; flex-direction: column; }
  .body > * { flex: none; }
  /* Charts and an item's evidence take the rest of the slide under the text above them. */
  .body > .charts, .body > .evidence { flex: 1 1 auto; min-height: 0; }
  .title-slide { justify-content: center; padding-left: 96px; }
  .title-slide .mark { display: block; margin-bottom: 28px; }
  .subtitle { font-size: 24px; color: var(--muted); margin: 0 0 12px; }
  .subtitle.lead { font-size: 30px; color: var(--ink); }
  .title-slide .subtitle:last-of-type { margin-bottom: 32px; }
  .facts { display: grid; grid-template-columns: max-content auto; column-gap: 32px; row-gap: 6px; margin: 0 0 6px; font-size: 20px; }
  .facts div { display: contents; }
  .facts dt { color: var(--muted); }
  .facts dd { margin: 0; }
  .made-with { position: absolute; left: 96px; bottom: 44px; margin: 0; font-size: 16px; color: var(--muted); line-height: 1.5; }
  .divider-slide { justify-content: center; padding-left: 96px; }
  .divider-slide h1 { font-size: 60px; }
  table { border-collapse: collapse; width: 100%; font-size: 20px; }
  table + table, p + table, h3 + table { margin-top: 14px; }
  table + table { margin-top: 22px; }
  /* A statement: one sentence, large, in the middle of the slide. */
  .body.statement { justify-content: center; }
  .body.statement .headline { font-size: 34px; line-height: 1.3; max-width: 960px; }
  table.few { font-size: 24px; }
  table.few th, table.few td { padding: 12px 16px; }
  th { text-align: left; font-weight: 600; color: var(--muted); border-bottom: 2px solid var(--line); padding: 8px 12px; }
  td { padding: 7px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .nowrap { white-space: nowrap; }
  .muted { color: var(--muted); }
  .barcell { display: inline-flex; align-items: center; gap: 10px; justify-content: flex-end; }
  .bar { display: inline-block; width: 120px; height: 10px; background: var(--surface); border: 1px solid var(--line); }
  .bar i { display: block; height: 100%; background: var(--bar); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .low-1 { background: var(--low-1); } .low-2 { background: var(--low-2); } .low-3 { background: var(--low-3); }
  td.low-1, td.low-2, td.low-3 { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  td.indent { padding-left: 28px; }
  .tone-high { color: var(--high); font-weight: 600; }
  .tone-medium { color: var(--medium); font-weight: 600; }
  .headline { font-size: 24px; line-height: 1.35; margin: 0 0 14px; }
  p.note, p.legend { color: var(--muted); font-size: 16px; margin: 10px 0 0; }
  .badges { list-style: none; display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 14px; padding: 0; }
  .badges li { font-size: 17px; padding: 4px 12px; border-radius: 999px; background: var(--surface); border: 1px solid var(--line); color: var(--ink); }
  .badges li.tone-high { border-color: var(--high); }
  .badges li.tone-medium { border-color: var(--medium); }
  .metrics { display: grid; gap: 24px; margin: 12px 0 0; }
  .metrics div { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 32px 30px; }
  .metrics dd { margin: 0; font-size: 60px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .metrics dt { color: var(--muted); font-size: 20px; margin-top: 6px; }
  .metrics span { display: block; color: var(--muted); font-size: 16px; margin-top: 4px; }
  .defs { display: grid; grid-template-columns: max-content auto max-content auto; column-gap: 24px; row-gap: 6px; margin: 0; }
  .defs.single { grid-template-columns: max-content auto; }
  .defs div { display: contents; }
  .defs dt { color: var(--muted); }
  .defs dd { margin: 0; }
  figure { margin: 0; }
  .figure { display: flex; gap: 48px; align-items: flex-start; }
  /* A map as large as the rest of the slide allows, 560 px at most, square. */
  .body > .figure { flex: 1 1 auto; min-height: 0; }
  figure.map { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  figure.map img { display: block; flex: 1 1 auto; min-height: 0; max-height: 560px; height: 100%; width: auto; aspect-ratio: 1; object-fit: contain; }
  .slide.shared figure.map img { height: 420px; flex: none; }
  figure.map figcaption { text-align: center; font-size: 17px; margin-top: 4px; }
  .swatches.column { flex-direction: column; flex-wrap: nowrap; gap: 8px; margin: 8px 0 0; font-size: 17px; color: var(--ink); }
  .swatches.column i { width: 16px; height: 16px; }
  .grid { display: grid; gap: 8px 12px; }
  /* A chart fills its share of the space, at its own shape: enlarged, never cropped. */
  .charts { display: flex; gap: 32px; }
  .charts figure, .evidence figure.chart { flex: 1 1 0; min-width: 0; min-height: 0; }
  .charts img, .evidence .chart img { display: block; width: 100%; height: 100%; object-fit: contain; object-position: center top; }
  .evidence { display: flex; gap: 32px; margin: 4px 0 0; }
  .evidence figure.chart { flex: 3 1 0; }
  .evidence .evidence-maps { flex: 2 1 0; min-width: 0; }
  /* Sharing its slide with another section, a chart has no rest of the slide to fill: its own height, capped. */
  .slide.shared .charts img { height: auto; max-height: 420px; }
  .grid figure { text-align: center; }
  .grid img { width: 100%; aspect-ratio: 1; object-fit: contain; display: block; }
  .grid figcaption { font-size: 16px; color: var(--ink); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .swatches { list-style: none; display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 10px 0 0; padding: 0; font-size: 16px; color: var(--muted); }
  .swatches i { display: inline-block; width: 12px; height: 12px; margin-right: 6px; vertical-align: -1px; border: 1px solid rgba(0,0,0,.25);
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .toc { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 48px; font-size: 20px; }
  .toc.many { columns: 3; font-size: 16px; }
  .toc li { break-inside: avoid; }
  .toc a { display: flex; gap: 12px; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid var(--line); color: var(--ink); text-decoration: none; }
  .toc a:hover { color: #0b5cad; }
  .toc .toc-n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .toc li.toc-part a { font-weight: 700; border-bottom-color: var(--ink); margin-top: 6px; }
  .toc li.toc-part { break-after: avoid; }
  .hint { position: fixed; left: 50%; bottom: 8px; transform: translateX(-50%); margin: 0; padding: 6px 12px; font-size: 13px;
    color: var(--muted); background: rgba(255,255,255,.9); border: 1px solid var(--line); border-radius: 4px; }
  body:not(.presenting) .hint { display: none; }
  .hint { transition: opacity .6s; }
  .hint.faded { opacity: 0; pointer-events: none; }

  /* Presenting: one slide, scaled to the window. */
  body.presenting { overflow: hidden; }
  body.presenting .deck { display: block; padding: 0; }
  body.presenting .slide { display: none; position: fixed; left: 50%; top: 50%; box-shadow: none;
    transform: translate(-50%, -50%) scale(var(--scale)); transform-origin: center; }
  body.presenting .slide.current { display: flex; }

  /* Printing: every slide, one landscape page each. */
  @page { size: 13.333in 7.5in; margin: 0; }
  @media print {
    html, body, body.presenting { background: #fff; overflow: visible; }
    .hint { display: none !important; }
    .deck, body.presenting .deck { display: block; padding: 0; }
    .slide, body.presenting .slide, body.presenting .slide.current { display: flex; position: relative; left: auto; top: auto;
      transform: none; box-shadow: none; break-after: page; page-break-after: always; }
  }
`;
}
