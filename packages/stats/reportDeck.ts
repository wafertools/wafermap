// The report as a slide deck: one self-contained HTML page of 16:9 slides. Opened in a browser it is a
// presentation (arrow keys, F for full screen); printed, each slide is one landscape page, so the browser's
// Save as PDF makes the PDF. Written from the same report document as the HTML report (reportBlocks.ts),
// so a section's content has one rule whatever it is written as.
//
// The deck is always light, whatever the app's theme: it is shown on projectors and printed on paper.

import type { ReportBlock, ReportCell, ReportDocument, ReportFigure, ReportMetric, ReportSection, ReportSwatch } from './reportBlocks.js';
import { findingRows, synthesisRows, synthesisLowStrengthLine } from './reportHtml.js';
import { SEVERITY_MARK, barPercent, formatPoints, shortfallColor, shortfallStep } from './presentation.js';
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

/** A chart wider than this (width over height) has a slide's width to itself rather than half of it. */
const WIDE_CHART = 1.9;

/** A grid of maps: at least this many per row (so a small lot's maps are not huge), at most this many, and rows per slide. */
const GRID_COLUMNS = 7;
const GRID_MAX_COLUMNS = 9;
const GRID_ROWS = 3;

/** Slide size in CSS pixels: 13.333 × 7.5 in at 96 px per inch, PowerPoint's wide slide. */
const W = 1280;
const H = 720;
/**
 * How much one slide holds, in units of one table row (32 px at the deck's type size): its body is 574 px, about 18 rows;
 * the rest is spare, so an estimate that runs short never pushes a table off the foot of a slide.
 */
const BUDGET = 16.5;
/** The spare space at a slide's foot that a note under a table may use. */
const TAIL_ROOM = 2.5;

const esc = escHtml;

/** A line of small grey text under a table (15 px type, about 140 characters to a line), in row units. */
const textCost = (text: string): number => 0.35 + Math.ceil(text.length / 140) * 0.6;

function cellHtml(cell: ReportCell): string {
  if (typeof cell === 'string') return `<td>${esc(cell)}</td>`;
  if ('delta' in cell) {
    const step = shortfallStep(cell.delta);
    return `<td class="num${step ? ` low-${step}` : ''}">${esc(formatPoints(cell.delta))}</td>`;
  }
  const cls = [cell.numeric || cell.bar ? 'num' : '', cell.muted ? 'muted' : ''].filter(Boolean).join(' ');
  const bar = cell.bar
    ? `<span class="bar" aria-hidden="true"><i style="width:${barPercent(cell.bar.percent).toFixed(1)}%${cell.bar.color ? `;background:${esc(cell.bar.color)}` : ''}"></i></span>`
    : '';
  return `<td${cls ? ` class="${cls}"` : ''}>${cell.bar ? `<span class="barcell">${esc(cell.text)}${bar}</span>` : esc(cell.text)}</td>`;
}

/** A right-aligned column: every cell in it is a figure. */
function numericColumns(rows: ReportCell[][], width: number): boolean[] {
  return Array.from({ length: width }, (_, c) => rows.length > 0 && rows.every((r) => {
    const cell = r[c];
    return cell !== undefined && typeof cell !== 'string' && ('delta' in cell || !!cell.numeric || !!cell.bar);
  }));
}

/**
 * One piece of a slide: its height in row units and its HTML. A table is cut into pieces of rows, each
 * repeating the table's header, so a long table runs over several slides and every slide can be read alone.
 */
interface Piece { cost: number; html: string; keepWithNext?: boolean; table?: { head: string; className: string };
  /** A note under what came before it: it may use the slide's spare space at the foot rather than start a slide alone. */
  tail?: boolean }

function tablePieces(headers: string[], rows: string[], numeric: boolean[], rowCost: number, className = ''): Piece[] {
  // One object per table: the rows that share it are joined into one <table> on each slide.
  const table = { head: `<thead><tr>${headers.map((h, i) => `<th${numeric[i] ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>`, className };
  return rows.map((html, i) => ({ cost: rowCost + (i === 0 ? 1.1 : 0), html, table }));
}

function swatchesHtml(legend: readonly ReportSwatch[], column = false): string {
  return legend.length
    ? `<ul class="swatches${column ? ' column' : ''}">${legend.map((l) => `<li><i style="background:${esc(l.color)}"></i>${esc(l.label)}</li>`).join('')}</ul>`
    : '';
}

function blockPieces(block: ReportBlock, source: FigureSource): Piece[] {
  const src = (f: ReportFigure): string | undefined => { const r = source(f); return typeof r === 'string' ? r : r?.src; };
  switch (block.kind) {
    case 'figure': {
      const url = src(block.figure);
      return url ? [{ cost: BUDGET, html: `<div class="figure"><figure class="map"><img src="${esc(url)}" alt="${esc(block.alt)}"></figure>${swatchesHtml(block.legend, true)}</div>` }] : [];
    }
    case 'charts': {
      const shown = block.charts.flatMap((c) => {
        const r = source(c);
        const url = typeof r === 'string' ? r : r?.src;
        if (!url) return [];
        const alt = (typeof r === 'object' ? r.alt : undefined) ?? 'Chart';
        const wide = typeof r === 'object' && !!r.width && !!r.height && r.width / r.height > WIDE_CHART;
        return [{ wide, html: `<figure class="chart"><img src="${esc(url)}" alt="${esc(alt)}"></figure>` }];
      });
      // Two to a slide, side by side, in the order chosen; a wide chart (a heatmap of every wafer) has a slide's width.
      // Each picture carries its own title, caption and key.
      const pieces: Piece[] = [];
      for (let i = 0; i < shown.length;) {
        const pair = !shown[i].wide && shown[i + 1] && !shown[i + 1].wide;
        const take = shown.slice(i, i + (pair ? 2 : 1));
        pieces.push({ cost: BUDGET, html: `<div class="charts${take.length === 1 ? ' one' : ''}">${take.map((t) => t.html).join('')}</div>` });
        i += take.length;
      }
      return pieces;
    }
    case 'figures': {
      const cells = block.figures.flatMap((f) => {
        const url = src(f.figure);
        return url ? [`<figure><img src="${esc(url)}" alt="${esc(f.label)}"><figcaption>${esc(f.label)}</figcaption></figure>`] : [];
      });
      // As few slides as hold every map at a readable size (at most GRID_ROWS rows of at most GRID_MAX_COLUMNS), the maps
      // spread evenly over them so no slide is left nearly empty, each with the legend so it can be read alone.
      const slidesNeeded = Math.ceil(cells.length / (GRID_ROWS * GRID_MAX_COLUMNS));
      const per = Math.ceil(cells.length / Math.max(1, slidesNeeded));
      const columns = Math.max(GRID_COLUMNS, Math.ceil(per / GRID_ROWS));
      const pieces: Piece[] = [];
      for (let i = 0; i < cells.length; i += per) {
        const chunk = cells.slice(i, i + per);
        pieces.push({ cost: BUDGET, html: `<div class="grid" style="grid-template-columns:repeat(${columns},1fr)">${chunk.join('')}</div>${swatchesHtml(block.legend)}` });
      }
      return pieces;
    }
    case 'metrics':
      return [{ cost: Math.ceil(block.items.length / 4) * 3, html: `<dl class="metrics">${block.items.map((m) =>
        `<div><dd>${esc(m.value)}</dd><dt>${esc(m.label)}</dt>${m.hint ? `<span>${esc(m.hint)}</span>` : ''}</div>`).join('')}</dl>` }];
    case 'definitions':
      return [{ cost: Math.ceil(block.entries.length / 2) * 1.1, html: `<dl class="defs">${block.entries.map((e) =>
        `<div><dt>${esc(e.label)}</dt><dd>${esc(e.value)}</dd></div>`).join('')}</dl>` }];
    case 'text':
      return block.text ? [{ cost: textCost(block.text), html: `<p class="${block.style}">${esc(block.text)}</p>`, tail: block.style === 'legend' }] : [];
    case 'subheading':
      return [{ cost: 1.6, html: `<h3>${esc(block.text)}</h3>`, keepWithNext: true }];
    case 'table': {
      if (!block.rows.length) return [{ cost: 1, html: `<p class="note">${esc(block.emptyMessage ?? 'No data')}</p>` }];
      const numeric = numericColumns(block.rows, block.headers.length);
      return tablePieces(block.headers, block.rows.map((r) => `<tr>${r.map(cellHtml).join('')}</tr>`), numeric, 1);
    }
    case 'findings': {
      const { rows, coverageHeader, notes } = findingRows(block.findings, block.totalWafers);
      if (!rows.length) return [{ cost: 1, html: '<p class="note">No significant findings</p>' }];
      const html = rows.map((r) => `<tr class="tier-${SEVERITY_MARK[r.finding.severity].tier}${r.nested ? ' nested' : ''}">`
        + `<td class="nowrap">${esc(SEVERITY_MARK[r.finding.severity].level)}</td><td>${esc(r.region)}</td><td>${esc(r.metric)}</td>`
        + `<td class="num">${esc(r.delta)}</td><td class="num">${esc(r.coverage)}</td></tr>`);
      return [
        ...tablePieces(['Strength', 'Region', 'Metric', 'Delta', coverageHeader], html, [false, false, false, true, true], 1, 'findings'),
        ...notes.map((n) => ({ cost: textCost(n), html: `<p class="note">${esc(n)}</p>`, tail: true })),
      ];
    }
    case 'synthesis': {
      const s = block.synthesis;
      const read = synthesisRows(s);
      const rows = read.map((r) => `<tr><td class="nowrap impact-${r.item.impact}">${esc(r.impact)}</td>`
        + `<td><strong>${esc(r.brief)}</strong> ${esc(r.text)}</td><td class="num muted">${esc(r.cost)}</td></tr>`);
      const low = synthesisLowStrengthLine(s);
      return [
        { cost: 1.2, html: `<p class="headline">${esc(s.headline)}</p>` },
        ...(s.nothing ? [{ cost: 1, html: `<p class="note">${esc(s.nothing)}</p>` }] : []),
        // A row is as tall as its text, which wraps at about 85 characters (24 px a line).
        ...tablePieces(['Impact', 'What stands out', 'Cost'], rows, [false, false, true], 1, 'synthesis')
          .map((p, i) => ({ ...p, cost: p.cost - 1 + 0.3 + Math.ceil((read[i].brief.length + read[i].text.length + 1) / 85) * 0.75 })),
        ...(low ? [{ cost: textCost(low), html: `<p class="note">${esc(low)}</p>` }] : []),
        { cost: textCost(`${s.checked} Every finding is in the Findings table.`), html: `<p class="note">${esc(s.checked)} Every finding is in the Findings table.</p>` },
      ];
    }
  }
}

/** Joins a slide's pieces, wrapping each run of table rows in one table with its header. */
function piecesHtml(pieces: Piece[]): string {
  let out = '';
  let open: { head: string; className: string } | undefined;
  for (const p of pieces) {
    if (open && p.table !== open) { out += '</tbody></table>'; open = undefined; }
    if (p.table && !open) { open = p.table; out += `<table${p.table.className ? ` class="${p.table.className}"` : ''}>${p.table.head}<tbody>`; }
    out += p.html;
  }
  if (open) out += '</tbody></table>';
  return out;
}

/** One slide's worth of a section: its heading, its body and how much of a slide the body takes. */
interface SectionPage { title: string; body: string; cost: number;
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
    title: i === 0 ? section.title : `${section.title} (continued)`,
    body: piecesHtml(pg.pieces),
    cost: pg.cost,
    narrow,
  }));
}

/** What a further section's heading takes on a shared slide (84 px with its margins), in row units. */
const SHARED_HEADING = 2.6;

/** A table of at most this many columns fits half a slide's width. */
const NARROW_COLUMNS = 5;

/** A slide: one page, pages one under another, or two narrow pages side by side. */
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

/** The report document as a self-contained HTML slide deck. */
export function renderReportDeckHtml(doc: ReportDocument, options: ReportDeckOptions): string {
  const slides: string[] = [];
  const producer = options.producer;

  // Title slide: the program's mark is the only colour on it.
  slides.push(`<section class="slide title-slide">
  ${producer?.icon ? `<img class="mark" src="${esc(producer.icon)}" alt="" width="96" height="96">` : ''}
  <h1>${esc(doc.title)}</h1>
  ${options.subtitle ? `<p class="subtitle">${esc(options.subtitle)}</p>` : ''}
  <dl class="facts">${[...(doc.facts ?? []), { label: 'Prepared', value: options.now }].map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
  <p class="made-with">${esc(madeWith(options))}${producer?.url ? `<br>${esc(producer.url.replace(/^https?:\/\//, ''))}` : ''}</p>
</section>`);

  for (const part of doc.parts) {
    if (doc.parts.length > 1) slides.push(`<section class="slide divider-slide"><h1>${esc(part.title)}</h1></section>`);
    for (const { pages, columns } of packSlides(part.sections, options.figureSrc ?? (() => undefined))) {
      // Two narrow sections side by side come first; any section after them is under both.
      const side = columns ? pages.slice(0, 2) : [];
      const under = columns ? pages.slice(2) : pages;
      const body = (side.length ? `<div class="columns">${side.map((pg) => `<div><h2>${esc(pg.title)}</h2><div class="body">${pg.body}</div></div>`).join('')}</div>` : '')
        + under.map((pg, i) => `<h2${i || side.length ? ' class="next"' : ''}>${esc(pg.title)}</h2><div class="body">${pg.body}</div>`).join('');
      slides.push(`<section class="slide${pages.length > 1 ? ' shared' : ''}">${body}</section>`);
    }
  }

  // Data details, always last: what a reader needs to trace a figure back to its data and settings.
  const details: ReportMetric[] = [
    ...(doc.details ?? []),
    ...(options.details ?? []),
    { label: 'Made with', value: madeWith(options).replace(/^Made with /, '') },
    { label: 'Prepared', value: options.now },
  ];
  slides.push(`<section class="slide"><h2>Data details</h2><div class="body"><dl class="defs single">${details.map((d) =>
    `<div><dt>${esc(d.label)}</dt><dd>${esc(d.value)}</dd></div>`).join('')}</dl></div></section>`);

  const total = slides.length;
  const numbered = slides.map((s, i) => s.replace('<section class="slide', `<section aria-roledescription="slide" aria-label="${i + 1} of ${total}" data-n="${i + 1} / ${total}" class="slide`));

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${esc(madeWith(options).replace(/^Made with /, ''))}">
<title>${esc(doc.title)}</title>
<style>
${deckStyles()}
</style>
</head>
<body>
<main class="deck" aria-label="${esc(doc.title)}">
${numbered.join('\n')}
</main>
<p class="hint" role="note">Use the arrow keys to move between slides and F for full screen. To make a PDF, use Print and choose Save as PDF, Landscape.</p>
<script>
${DECK_SCRIPT}
</script>
</body>
</html>`;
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
  window.addEventListener('hashchange', function () { var n = parseInt(location.hash.slice(1), 10); if (!isNaN(n) && n - 1 !== i) show(n - 1); });
  var start = parseInt(location.hash.slice(1), 10);
  fit();
  show(isNaN(start) ? 0 : start - 1);
})();`;

function deckStyles(): string {
  return `
  :root {
    --ink: #1f2328; --muted: #5c6570; --line: #d8dee6; --surface: #f7f8fa;
    --bar: #9db8d3; --high: #b4372f; --high-bg: #fbe4e2; --medium: #a8741a; --medium-bg: #fdf0d5;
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
  .findings tr.nested td:nth-child(2) { padding-left: 28px; }
  .findings tr.tier-high td:first-child, .impact-high { color: var(--high); font-weight: 600; }
  .findings tr.tier-medium td:first-child, .impact-medium { color: var(--medium); font-weight: 600; }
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
