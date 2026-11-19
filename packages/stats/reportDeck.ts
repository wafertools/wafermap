// The report as slides. `layoutReportSlides` decides the slides and what is on each, as plain data (pictures resolved);
// `renderReportDeckHtml` draws that layout as one self-contained HTML page of 16:9 slides: opened in a browser it is a
// presentation (arrow keys, F for full screen), and printed, each slide is one landscape page, so the browser's Save as
// PDF makes the PDF. A host draws the same layout in another format (tsmap writes a .pptx from it), so the slides, their
// order and where they break have one rule whatever the format.
//
// Written from the same report document as the HTML report (reportBlocks.ts). Always light, whatever the app's theme:
// it is shown on projectors and printed on paper.

import type { ReportBlock, ReportCell, ReportDocument, ReportFigure, ReportMetric, ReportSection, ReportSwatch } from './reportBlocks.js';
import { findingRows, synthesisRows, synthesisLowStrengthLine } from './reportHtml.js';
import { SEVERITY_MARK, SHORTFALL_ALPHA, SHORTFALL_RGB, barPercent, formatPoints, shortfallColor, shortfallStep } from './presentation.js';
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
  | { kind: 'table'; headers: string[]; numeric: boolean[]; rows: SlideCell[][] }
  | { kind: 'metrics'; items: ReportMetric[] }
  | { kind: 'definitions'; entries: ReportMetric[] }
  | { kind: 'text'; text: string; style: 'legend' | 'note' | 'headline' }
  | { kind: 'subheading'; text: string }
  /** One map, large, with its legend beside it. */
  | { kind: 'map'; src: string; alt: string; legend: ReportSwatch[] }
  /** Many small maps in a grid of `columns`, each labelled, under one legend. */
  | { kind: 'grid'; columns: number; maps: Array<{ src: string; label: string }>; legend: ReportSwatch[] }
  /** One or two charts side by side (one with the slide's width when it is wide); each picture has its title in it. */
  | { kind: 'charts'; charts: Array<{ src: string; alt: string; width?: number; height?: number }> };

/** A section's part of a slide: its heading and what is under it. */
export interface SlidePage { title: string; items: SlideItem[] }

export type ReportSlide =
  | { kind: 'title'; title: string; subtitle?: string; facts: ReportMetric[]; madeWith: string; url?: string; icon?: string }
  /** Each entry with the number of the slide it starts on (1-based); a part of a load split in several is `part`. */
  | { kind: 'contents'; entries: Array<{ title: string; slide: number; part?: boolean }> }
  | { kind: 'divider'; title: string }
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
}

/** A shortfall's translucent tint as the colour it makes on white. */
const onWhite = (alpha: number): string => '#' + SHORTFALL_RGB.split(',')
  .map((c) => Math.round(255 - alpha * (255 - Number(c))).toString(16).padStart(2, '0')).join('');

export const SLIDE_COLOURS: SlideColours = {
  ink: '#1f2328', muted: '#5c6570', line: '#d8dee6', surface: '#f7f8fa', bar: '#9db8d3', high: '#b4372f', medium: '#a8741a',
  shortfall: [onWhite(SHORTFALL_ALPHA[1]), onWhite(SHORTFALL_ALPHA[2]), onWhite(SHORTFALL_ALPHA[3])],
};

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
/** A contents slide is added when a report has more than this many sections: fewer need no map. */
const CONTENTS_FROM = 4;
/**
 * How much one slide holds, in units of one table row (32 px at the deck's type size): its body is 574 px, about 18 rows;
 * the rest is spare, so an estimate that runs short never pushes a table off the foot of a slide.
 */
const BUDGET = 16.5;
/** The spare space at a slide's foot that a note under a table may use. */
const TAIL_ROOM = 2.5;

/** A line of small grey text under a table (15 px type, about 140 characters to a line), in row units. */
const textCost = (text: string): number => 0.35 + Math.ceil(text.length / 140) * 0.6;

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
interface TableHead { headers: string[]; numeric: boolean[] }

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
}

/**
 * How many lines a table's header takes: a header longer than an even share of the slide's width (18 px type, about 10 px
 * a character, 20 px of margins) wraps. A table of many columns (a column per wafer) has a header of two lines or more.
 */
function headerLines(headers: readonly string[]): number {
  const chars = Math.max(4, Math.floor(((W - 128) / headers.length - 20) / 10));
  return Math.max(1, ...headers.map((h) => Math.ceil(h.length / chars)));
}

function tablePieces(headers: string[], numeric: boolean[], rows: SlideCell[][], rowCost: number): Piece[] {
  const table: TableHead = { headers, numeric };
  const head = 1.1 + (headerLines(headers) - 1) * 0.75;
  return rows.map((cells, i) => ({ cost: rowCost + (i === 0 ? head : 0), row: { table, cells } }));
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

function blockPieces(block: ReportBlock, source: FigureSource): Piece[] {
  const src = (f: ReportFigure): string | undefined => { const r = source(f); return typeof r === 'string' ? r : r?.src; };
  switch (block.kind) {
    case 'figure': {
      const url = src(block.figure);
      return url ? [{ cost: BUDGET, item: { kind: 'map', src: url, alt: block.alt, legend: block.legend } }] : [];
    }
    case 'charts': {
      const shown = block.charts.flatMap((c) => {
        const r = source(c);
        const url = typeof r === 'string' ? r : r?.src;
        if (!url) return [];
        const o = typeof r === 'object' ? r : undefined;
        return [{ src: url, alt: o?.alt ?? 'Chart', width: o?.width, height: o?.height, wide: !!o?.width && !!o?.height && o.width / o.height > WIDE_CHART }];
      });
      // Two to a slide, side by side, in the order chosen; a wide chart (a heatmap of every wafer) has a slide's width.
      const pieces: Piece[] = [];
      for (let i = 0; i < shown.length;) {
        const pair = !shown[i].wide && shown[i + 1] && !shown[i + 1].wide;
        const take = shown.slice(i, i + (pair ? 2 : 1));
        pieces.push({ cost: BUDGET, item: { kind: 'charts', charts: take.map(({ wide: _w, ...c }) => c) } });
        i += take.length;
      }
      return pieces;
    }
    case 'figures': {
      const maps = block.figures.flatMap((f) => { const url = src(f.figure); return url ? [{ src: url, label: f.label }] : []; });
      // As few slides as hold every map at a readable size (at most GRID_ROWS rows of at most GRID_MAX_COLUMNS), the maps
      // spread evenly over them so no slide is left nearly empty, each with the legend so it can be read alone.
      const slidesNeeded = Math.ceil(maps.length / (GRID_ROWS * GRID_MAX_COLUMNS));
      const per = Math.ceil(maps.length / Math.max(1, slidesNeeded));
      const columns = Math.max(GRID_COLUMNS, Math.ceil(per / GRID_ROWS));
      const pieces: Piece[] = [];
      for (let i = 0; i < maps.length; i += per) pieces.push({ cost: BUDGET, item: { kind: 'grid', columns, maps: maps.slice(i, i + per), legend: block.legend } });
      return pieces;
    }
    case 'metrics':
      return [{ cost: Math.ceil(block.items.length / 4) * 3, item: { kind: 'metrics', items: block.items } }];
    case 'definitions':
      return [{ cost: Math.ceil(block.entries.length / 2) * 1.1, item: { kind: 'definitions', entries: block.entries } }];
    case 'text':
      return block.text ? [{ cost: textCost(block.text), item: { kind: 'text', text: block.text, style: block.style }, tail: block.style === 'legend' }] : [];
    case 'subheading':
      return [{ cost: 1.6, item: { kind: 'subheading', text: block.text }, keepWithNext: true }];
    case 'table': {
      if (!block.rows.length) return [{ cost: 1, item: { kind: 'text', text: block.emptyMessage ?? 'No data', style: 'note' } }];
      const numeric = numericColumns(block.rows, block.headers.length);
      const cells = block.rows.map((r) => r.map(slideCell));
      // A table too wide for a slide is shown as several, each with the first column (the row's name).
      return columnBlocks(block.headers.length).flatMap((cols) =>
        tablePieces(cols.map((c) => block.headers[c]), cols.map((c) => numeric[c]), cells.map((r) => cols.map((c) => r[c])), 1));
    }
    case 'findings': {
      const { rows, coverageHeader, notes } = findingRows(block.findings, block.totalWafers);
      if (!rows.length) return [{ cost: 1, item: { kind: 'text', text: 'No significant findings', style: 'note' } }];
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
        ...tablePieces(['Strength', 'Region', 'Metric', 'Delta', coverageHeader], [false, false, false, true, true], cells, 1),
        ...notes.map((n): Piece => ({ cost: textCost(n), item: { kind: 'text', text: n, style: 'note' }, tail: true })),
      ];
    }
    case 'synthesis': {
      const s = block.synthesis;
      const read = synthesisRows(s);
      const cells = read.map((r): SlideCell[] => [
        { text: r.impact, nowrap: true, ...(r.item.impact === 'high' || r.item.impact === 'medium' ? { tone: r.item.impact } : {}) },
        { lead: r.brief, text: r.text },
        { text: r.cost, numeric: true, muted: true },
      ]);
      const low = synthesisLowStrengthLine(s);
      const checked = `${s.checked} Every finding is in the Findings table.`;
      return [
        { cost: 1.2, item: { kind: 'text', text: s.headline, style: 'headline' } },
        ...(s.nothing ? [{ cost: 1, item: { kind: 'text', text: s.nothing, style: 'note' } } as Piece] : []),
        // A row is as tall as its text, which wraps at about 85 characters (24 px a line).
        ...tablePieces(['Impact', 'What stands out', 'Cost'], [false, false, true], cells, 1)
          .map((p, i) => ({ ...p, cost: p.cost - 1 + 0.3 + Math.ceil((read[i].brief.length + read[i].text.length + 1) / 85) * 0.75 })),
        ...(low ? [{ cost: textCost(low), item: { kind: 'text', text: low, style: 'note' } } as Piece] : []),
        { cost: textCost(checked), item: { kind: 'text', text: checked, style: 'note' } },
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
        open = { head: p.row.table, item: { kind: 'table', headers: p.row.table.headers, numeric: p.row.table.numeric, rows: [] } };
        out.push(open.item);
      }
      open.item.rows.push(p.row.cells);
    } else if (p.item) {
      open = undefined;
      out.push(p.item);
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
  pieces.forEach((p, i) => {
    const page = pages[pages.length - 1];
    // A heading never ends a slide: it moves to the next one with what it heads.
    const need = p.keepWithNext ? p.cost + (pieces[i + 1]?.cost ?? 0) + 1.2 : p.cost;
    if (page.cost > 0 && page.cost + need > BUDGET + (p.tail ? TAIL_ROOM : 0)) pages.push({ pieces: [], cost: 0 });
    const into = pages[pages.length - 1];
    into.pieces.push(p);
    into.cost += p.cost;
  });
  return pages.filter((pg) => pg.pieces.length).map((pg, i) => ({
    title: i === 0 ? section.title : `${section.title}${CONTINUED}`,
    items: pieceItems(pg.pieces),
    cost: pg.cost,
    narrow,
  }));
}

/** What a further section's heading takes on a shared slide (84 px with its margins), in row units. */
const SHARED_HEADING = 2.6;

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
  const slides: Array<SlideLayout & { cost: number }> = [];
  const all = sections.map((s) => sectionPages(s, src)).filter((pages) => pages.length);
  // A section that fits on one slide, and whether it can stand beside another.
  const whole = (pages: SectionPage[] | undefined): SectionPage | undefined => (pages?.length === 1 ? pages[0] : undefined);
  all.forEach((pages, si) => {
    const page = whole(pages);
    const last = slides[slides.length - 1];
    // Two narrow sections side by side, when the slide before holds one narrow section alone.
    if (page?.narrow && last && !last.columns && last.pages.length === 1 && last.pages[0].narrow && last.whole) {
      last.columns = true;
      last.pages.push(page);
      last.cost = Math.max(last.cost, page.cost);
      return;
    }
    // Under the slide before, unless this narrow section would rather stand beside the narrow one after it.
    const pairsNext = page?.narrow && whole(all[si + 1])?.narrow;
    if (page && !pairsNext && last && last.cost + SHARED_HEADING + page.cost <= BUDGET) {
      last.pages.push(page);
      last.cost += SHARED_HEADING + page.cost;
      last.whole = false;
      return;
    }
    pages.forEach((pg) => slides.push({ pages: [pg], columns: false, cost: pg.cost, whole: !!page }));
  });
  return slides;
}

function madeWith(options: ReportDeckOptions): string {
  return options.producer
    ? `Made with ${options.producer.name} ${options.producer.version} and wafermap ${options.libraryVersion}`
    : `Made with wafermap ${options.libraryVersion}`;
}

/** The report document as slides: what each slide holds, in order, for any writer. */
export function layoutReportSlides(doc: ReportDocument, options: ReportDeckOptions): ReportSlides {
  const producer = options.producer;
  const slides: ReportSlide[] = [{
    kind: 'title', title: doc.title, ...(options.subtitle ? { subtitle: options.subtitle } : {}),
    facts: [...(doc.facts ?? []), { label: 'Prepared', value: options.now }],
    madeWith: madeWith(options),
    ...(producer?.url ? { url: producer.url.replace(/^https?:\/\//, '') } : {}),
    ...(producer?.icon ? { icon: producer.icon } : {}),
  }];

  // What the contents slide lists: each part (in a deck of several) and each section, at the slide it starts on.
  const contents: Array<{ title: string; at: number; part?: boolean }> = [];
  for (const part of doc.parts) {
    const laid = packSlides(part.sections, options.figureSrc ?? (() => undefined));
    // A part left with nothing to show (its charts not drawn) has no slides, and no divider or contents entry either.
    if (!laid.length) continue;
    if (doc.parts.length > 1) {
      contents.push({ title: part.title, at: slides.length, part: true });
      slides.push({ kind: 'divider', title: part.title });
    }
    for (const { pages, columns } of laid) {
      for (const pg of pages) if (!pg.title.endsWith(CONTINUED)) contents.push({ title: pg.title, at: slides.length });
      slides.push({ kind: 'sections', columns, pages: pages.map(({ title, items }) => ({ title, items })) });
    }
  }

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
  return { title: doc.title, colours: SLIDE_COLOURS, generator: madeWith(options).replace(/^Made with /, ''), slides };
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
      return `<table><thead><tr>${item.headers.map((h, i) => `<th${item.numeric[i] ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>`
        + `<tbody>${item.rows.map((r) => `<tr>${r.map(cellHtml).join('')}</tr>`).join('')}</tbody></table>`;
    case 'metrics':
      return `<dl class="metrics">${item.items.map((m) => `<div><dd>${esc(m.value)}</dd><dt>${esc(m.label)}</dt>${m.hint ? `<span>${esc(m.hint)}</span>` : ''}</div>`).join('')}</dl>`;
    case 'definitions':
      return `<dl class="defs">${item.entries.map((e) => `<div><dt>${esc(e.label)}</dt><dd>${esc(e.value)}</dd></div>`).join('')}</dl>`;
    case 'text':
      return `<p class="${item.style}">${esc(item.text)}</p>`;
    case 'subheading':
      return `<h3>${esc(item.text)}</h3>`;
    case 'map':
      return `<div class="figure"><figure class="map"><img src="${esc(item.src)}" alt="${esc(item.alt)}"></figure>${swatchesHtml(item.legend, true)}</div>`;
    case 'grid':
      return `<div class="grid" style="grid-template-columns:repeat(${item.columns},1fr)">${item.maps.map((m) =>
        `<figure><img src="${esc(m.src)}" alt="${esc(m.label)}"><figcaption>${esc(m.label)}</figcaption></figure>`).join('')}</div>${swatchesHtml(item.legend)}`;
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
  ${slide.subtitle ? `<p class="subtitle">${esc(slide.subtitle)}</p>` : ''}
  <dl class="facts">${slide.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
  <p class="made-with">${esc(slide.madeWith)}${slide.url ? `<br>${esc(slide.url)}` : ''}</p>
</section>`;
    case 'contents': {
      // Every entry a link to its slide, which a printed PDF keeps as a link too.
      const items = slide.entries.map((c) => `<li class="${c.part ? 'toc-part' : ''}"><a href="#slide-${c.slide}"><span>${esc(c.title)}</span><span class="toc-n">${c.slide}</span></a></li>`);
      return `<section class="slide"><h2>Contents</h2><div class="body"><ol class="toc${items.length > 22 ? ' many' : ''}">${items.join('')}</ol></div></section>`;
    }
    case 'divider':
      return `<section class="slide divider-slide"><h1>${esc(slide.title)}</h1></section>`;
    case 'sections': {
      const page = (pg: SlidePage): string => `<div class="body">${pg.items.map(itemHtml).join('')}</div>`;
      // Two narrow sections side by side come first; any section after them is under both.
      const side = slide.columns ? slide.pages.slice(0, 2) : [];
      const under = slide.columns ? slide.pages.slice(2) : slide.pages;
      const body = (side.length ? `<div class="columns">${side.map((pg) => `<div><h2>${esc(pg.title)}</h2>${page(pg)}</div>`).join('')}</div>` : '')
        + under.map((pg, i) => `<h2${i || side.length ? ' class="next"' : ''}>${esc(pg.title)}</h2>${page(pg)}`).join('');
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
${deckStyles()}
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
})();`;

function deckStyles(): string {
  const C = SLIDE_COLOURS;
  return `
  :root {
    --ink: ${C.ink}; --muted: ${C.muted}; --line: ${C.line}; --surface: ${C.surface};
    --bar: ${C.bar}; --high: ${C.high}; --medium: ${C.medium};
    --low-1: ${shortfallColor(1)}; --low-2: ${shortfallColor(2)}; --low-3: ${shortfallColor(3)};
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
  h1 { font-size: 46px; line-height: 1.15; margin: 0 0 8px; font-weight: 700; }
  h2 { font-size: 32px; line-height: 1.2; margin: 0 0 20px; font-weight: 700; }
  h2.next { margin-top: 26px; }
  .columns { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; min-height: 0; }
  .columns h2 { font-size: 28px; }
  .columns .bar { width: 90px; }
  .slide.shared .body { flex: none; }
  h3 { font-size: 20px; margin: 14px 0 6px; }
  .body { flex: 1; min-height: 0; font-size: 18px; }
  .title-slide { justify-content: center; padding-left: 96px; }
  .title-slide .mark { display: block; margin-bottom: 28px; }
  .subtitle { font-size: 22px; color: var(--muted); margin: 0 0 28px; }
  .facts { display: grid; grid-template-columns: max-content auto; column-gap: 32px; row-gap: 6px; margin: 0 0 6px; font-size: 19px; }
  .facts div { display: contents; }
  .facts dt { color: var(--muted); }
  .facts dd { margin: 0; }
  .made-with { position: absolute; left: 96px; bottom: 44px; margin: 0; font-size: 14px; color: var(--muted); line-height: 1.5; }
  .divider-slide { justify-content: center; padding-left: 96px; }
  table { border-collapse: collapse; width: 100%; font-size: 18px; }
  table + table, p + table, h3 + table { margin-top: 14px; }
  table + table { margin-top: 22px; }
  th { text-align: left; font-weight: 600; color: var(--muted); border-bottom: 2px solid var(--line); padding: 6px 10px; }
  td { padding: 5px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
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
  .headline { font-size: 21px; margin: 0 0 12px; }
  p.note, p.legend { color: var(--muted); font-size: 15px; margin: 10px 0 0; }
  .metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 0; }
  .metrics div { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 14px 18px; }
  .metrics dd { margin: 0; font-size: 30px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .metrics dt { color: var(--muted); font-size: 15px; margin-top: 2px; }
  .metrics span { display: block; color: var(--muted); font-size: 13px; margin-top: 2px; }
  .defs { display: grid; grid-template-columns: max-content auto max-content auto; column-gap: 24px; row-gap: 6px; margin: 0; }
  .defs.single { grid-template-columns: max-content auto; }
  .defs div { display: contents; }
  .defs dt { color: var(--muted); }
  .defs dd { margin: 0; }
  figure { margin: 0; }
  .figure { display: flex; gap: 48px; align-items: flex-start; }
  figure.map img { display: block; width: 560px; height: 560px; object-fit: contain; }
  .swatches.column { flex-direction: column; flex-wrap: nowrap; gap: 8px; margin: 8px 0 0; font-size: 17px; color: var(--ink); }
  .swatches.column i { width: 16px; height: 16px; }
  .grid { display: grid; gap: 8px 12px; }
  .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; align-items: start; }
  .charts figure { display: flex; justify-content: center; }
  .charts img { max-width: 100%; max-height: 560px; object-fit: contain; border: 1px solid var(--line); }
  .charts.one { grid-template-columns: 1fr; }
  .grid figure { text-align: center; }
  .grid img { width: 100%; aspect-ratio: 1; object-fit: contain; display: block; }
  .grid figcaption { font-size: 14px; color: var(--ink); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .swatches { list-style: none; display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 10px 0 0; padding: 0; font-size: 14px; color: var(--muted); }
  .swatches i { display: inline-block; width: 12px; height: 12px; margin-right: 6px; vertical-align: -1px; border: 1px solid rgba(0,0,0,.25);
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .toc { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 48px; font-size: 18px; }
  .toc.many { columns: 3; font-size: 15px; }
  .toc li { break-inside: avoid; }
  .toc a { display: flex; gap: 12px; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid var(--line); color: var(--ink); text-decoration: none; }
  .toc a:hover { color: #0b5cad; }
  .toc .toc-n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .toc li.toc-part a { font-weight: 700; border-bottom-color: var(--ink); margin-top: 6px; }
  .toc li.toc-part { break-after: avoid; }
  .hint { position: fixed; left: 50%; bottom: 8px; transform: translateX(-50%); margin: 0; padding: 6px 12px; font-size: 13px;
    color: var(--muted); background: rgba(255,255,255,.9); border: 1px solid var(--line); border-radius: 4px; }
  body:not(.presenting) .hint { display: none; }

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
