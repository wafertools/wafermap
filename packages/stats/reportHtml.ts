import type { StatsFinding, StatsSeverity } from './types.js';
import { type Synthesis, type SynthesisItem, type SynthesisTarget } from './synthesis.js';
import { formatFindingTooltip, findingMetricLabel, isProportionFinding } from './findingText.js';
import { arrangeFindings } from './filterFindings.js';
import { dataColorsFor, barOnWhite } from '../renderer/dataColors.js';
import { SEVERITY_MARK, meterGlyphs, itemCostText, shortfallColor, shortfallStep, formatPoints, barPercent, LEVEL_WORD, type MeterTier } from './presentation.js';
import { worthItems } from './worthItems.js';

export type { MeterTier };
import { fmt, plainBinTerms } from '../renderer/fmt.js';
import { buildFacetTable, attributeLabel, type FacetItem } from './facets.js';
import { escHtml } from '../core/utils.js';
import { derivedKeyText, derivedFields } from '../renderer/testLabel.js';
import type { ReportBlock, ReportCell, ReportDocument, ReportMetric, ReportPart, ReportSection } from './reportBlocks.js';



function renderSection(title: string, body: string, className = '', id?: string): string {
  const classes = ['report-section', className].filter(Boolean).join(' ');
  return `<section class="${classes}"${id ? ` id="${escHtml(id)}"` : ''}>
  <h2>${escHtml(title)}</h2>
  ${body}
</section>`;
}

function renderDefinitionList(
  entries: Array<{ label: string; value: string }>,
  className = 'meta-list',
): string {
  if (!entries.length) return '';
  const items = entries
    .map((entry) => `<div class="definition-item"><dt>${escHtml(entry.label)}</dt><dd>${escHtml(entry.value)}</dd></div>`)
    .join('\n');
  return `<dl class="${className}">
${items}
</dl>`;
}

/**
 * The single source of metadata content for every report and panel surface
 * — built from `buildFacetTable` over the actual item(s), never
 * `LotStatsSummary.lot` (which itself now omits — rather than silently
 * picking a winner for — any field the population disagrees on; see its own
 * `mixedIdentityFields`) or a per-file known-key list, both of which can
 * silently drop a field that varies across the population and can drift
 * from what the live Summary panel
 * shows (`buildMetadataInfoSection` in canvas-adapter/summaryPanel.ts,
 * which calls the same `buildFacetTable`). A population of one wafer is
 * just a facet table where every field has exactly one value, so the
 * wafer- and lot-level reports render identical content for the same
 * underlying metadata — never two independently-derived renderings.
 */
export function buildMetadataRows(items: FacetItem[]): Array<{ label: string; value: string }> {
  const table = buildFacetTable(items, { facetableOnly: items.length > 1 });
  return table.map((field) => ({
    label: attributeLabel(field.key),
    value: field.values.map((v) => v.value).join(', '),
  }));
}

function renderMetricGrid(items: ReportMetric[]): string {
  if (!items.length) return '';
  const nodes = items
    .map((item) => `<div class="metric">
  <dt>${escHtml(item.label)}</dt>
  <dd>${escHtml(item.value)}</dd>
  ${item.hint ? `<span class="metric-hint">${escHtml(item.hint)}</span>` : ''}
</div>`)
    .join('\n');
  return `<dl class="metric-grid">
${nodes}
</dl>`;
}

/** A table cell: raw HTML (the caller escapes), or HTML with a class for the `<td>`. */
type TableCell = string | { html: string; className?: string };

function renderTable(
  headers: string[],
  rows: TableCell[][],
  options: { className?: string; emptyMessage?: string } = {},
): string {
  if (!rows.length) {
    return `<p class="no-data">${escHtml(options.emptyMessage ?? 'No data')}</p>`;
  }
  const className = ['report-table', options.className].filter(Boolean).join(' ');
  const head = headers.map((header) => `<th>${escHtml(header)}</th>`).join('');
  const td = (cell: TableCell): string =>
    typeof cell === 'string' ? `<td>${cell}</td>` : `<td${cell.className ? ` class="${cell.className}"` : ''}>${cell.html}</td>`;
  const body = rows.map((row) => `<tr>${row.map(td).join('')}</tr>`).join('\n');
  return `<table class="${className}">
  <thead><tr>${head}</tr></thead>
  <tbody>${body}</tbody>
</table>`;
}

/**
 * Three marks filled by level (dots for severity, bars for impact), with the word beneath. Colour only reinforces it: the marks and the
 * word survive a black-and-white print and colour-blind reading (WCAG 1.4.1), which a bare coloured
 * badge did not. The dots are decoration, hidden from a screen reader that reads the word.
 */
export function renderMeter(tier: MeterTier, word: string, scale: 'severity' | 'impact'): string {
  return `<span class="meter"><span class="meter-dots" aria-hidden="true">${meterGlyphs(tier, scale)}</span><span class="meter-word">${escHtml(word)}</span></span>`;
}

export function renderSeverityMeter(severity: StatsSeverity): string {
  const { tier, word } = SEVERITY_MARK[severity];
  return renderMeter(tier, word, 'severity');
}

export const severityTier = (severity: StatsSeverity): MeterTier => SEVERITY_MARK[severity].tier;

/**
 * A value with a bar beside it, for scanning a column of yields or shares. The figure is always
 * printed; the bar is a second way to read it, scaled 0–100 (so a yield bar is never stretched
 * to its own column's range). The figure sits beside the bar, never on it: a bar takes the bin's
 * own colour, and no one ink reads on every colour a bin can have.
 */
function barCell(percent: number, text: string, className = '', color?: string): TableCell {
  const fill = color ? `;background:${escHtml(color)}` : '';
  return { html: `<span class="cellbar"><span class="cellbar-value">${escHtml(text)}</span><span class="cellbar-track" aria-hidden="true"><i style="width:${barPercent(percent).toFixed(1)}%${fill}"></i></span></span>`, className: ['barcell', className].filter(Boolean).join(' ') };
}

/** A signed difference in yield points, tinted by `shortfallStep` (only a shortfall of a point or more). */
function deltaCell(points: number): TableCell {
  const step = shortfallStep(points);
  return { html: escHtml(formatPoints(points)), className: ['numeric', step ? `low-${step}` : ''].filter(Boolean).join(' ') };
}

// ── The HTML writer of a report document (reportBlocks.ts) ──────────────────────

function cellHtml(cell: ReportCell): TableCell {
  if (typeof cell === 'string') return escHtml(cell);
  if ('delta' in cell) return deltaCell(cell.delta);
  const muted = cell.muted ? 'muted-row' : '';
  if (cell.bar) return barCell(cell.bar.percent, cell.text, muted, cell.bar.color);
  const className = [cell.numeric ? 'numeric' : '', muted, cell.flag ? 'flagged' : ''].filter(Boolean).join(' ');
  return className ? { html: escHtml(cell.text), className } : escHtml(cell.text);
}

function blockHtml(block: ReportBlock): string {
  switch (block.kind) {
    case 'metrics':     return renderMetricGrid(block.items);
    case 'definitions': return renderDefinitionList(block.entries);
    case 'table':       return renderTable(block.headers, block.rows.map((row) => row.map(cellHtml)), { className: 'compact', emptyMessage: block.emptyMessage });
    case 'text':        return `<p class="report-${block.style}">${escHtml(block.text)}</p>`;
    case 'subheading':  return `<h${block.level} class="report-subheading">${escHtml(block.text)}</h${block.level}>`;
    case 'findings':    return findingsTableHtml(block.findings, block.totalWafers, block.scope, block.live);
    case 'synthesis':   return synthesisBodyHtml(block.synthesis, block.anchorFor, block.headline !== false, block.checked !== false, block.findingsListed !== false);
    // The HTML report has no pictures: its figures are left out.
    case 'figure':
    case 'figures':
    case 'charts':
    case 'evidence':
    case 'plots':       return '';
    case 'badges':      return `<p class="report-note">${escHtml(block.badges.map((b) => b.text).join(' · '))}</p>`;
  }
}

/** A block that only shows or describes pictures: a picture, or the legend under one. */
const pictureOnly = (b: ReportBlock): boolean =>
  b.kind === 'figure' || b.kind === 'figures' || b.kind === 'charts' || b.kind === 'evidence' || b.kind === 'plots' || (b.kind === 'text' && b.style === 'legend');

/** A section the HTML report shows: one with more than pictures and their legends. */
const hasText = (s: ReportSection): boolean => s.blocks.some((b) => !pictureOnly(b));

/**
 * A part's sections, with a contents line when there are four or more. The ids carry the part's `scope`
 * so several parts in one document cannot clash; a section with its own anchor keeps it.
 */
function partSectionsHtml(part: ReportPart): string {
  const shown = part.sections.filter(hasText);
  const nav = shown.length >= 4;
  const ids = shown.map((s, i) => s.anchor ?? (nav ? `sec-${part.scope}${i + 1}` : undefined));
  const sections = shown.map((s, i) => renderSection(s.title, s.blocks.map(blockHtml).join('\n'), s.className, ids[i])).join('\n');
  if (!nav) return sections;
  const links = shown.map((s, i) => `<a href="#${ids[i]}">${escHtml(s.title)}</a>`).join('');
  return `<nav class="report-toc" aria-label="Sections">${links}</nav>\n${sections}`;
}

function partMainHtml(part: ReportPart, now: string): string {
  return `<main class="report">
  <header class="report-header">
    <h1>${escHtml(part.title)}</h1>
    <p class="report-subtitle">Generated ${escHtml(now)}</p>
  </header>
  ${partSectionsHtml(part)}
  <p class="footer">Generated ${escHtml(now)}</p>
</main>`;
}

/** A report document as one standalone HTML page, for `openHtmlReport()`. `now` is the time it states it was made. */
export function renderReportHtml(doc: ReportDocument, now: string): string {
  const head = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escHtml(doc.title)}</title>
<style>
${reportStyles(doc.dataColors)}
</style>
</head>
<body>`;
  const foot = `${reportScripts(doc.live)}
</body>
</html>`;
  if (!doc.banner) return `${head}\n${doc.parts.map((p) => partMainHtml(p, now)).join('\n')}\n${foot}`;
  // Several parts: a banner says why, and a rule spaces each part from the one before; each part's own
  // header already names it.
  const banner = `<p style="max-width:1080px;margin:0 auto 8px;padding:8px 12px;background:var(--report-surface);border:1px solid var(--report-line);border-radius:4px;font-size:12px;color:var(--report-muted);">${escHtml(doc.banner)}</p>`;
  const mains = doc.parts.map((p, i) => {
    const spacer = i === 0 ? '' : '<hr style="max-width:1080px;margin:32px auto 0;border:none;border-top:3px solid var(--report-line-strong);">';
    return `${spacer}\n${partMainHtml(p, now)}`;
  }).join('\n');
  return `${head}
<div class="report" style="padding-top:24px;">
${banner}
</div>
${mains}
${foot}`;
}

export function formatFindingDelta(finding: Pick<StatsFinding, 'effect' | 'variable'>): string {
  // A spatial pattern is a shape, not a difference between two populations: its
  // extent is in the coverage column.
  if (finding.variable.kind === 'spatialPattern') return '—';
  const delta = finding.effect.absoluteDelta ?? 0;
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';

  // Every rate in points, as the panel states it: a ratio of two rates
  // ("+401%") reads as a shift in the test's values.
  if (isProportionFinding(finding)) {
    return `${sign}${Math.abs(delta * 100).toFixed(1)} points`;
  }

  if (finding.variable.kind === 'test') {
    if (finding.effect.relativeDelta !== undefined && Number.isFinite(finding.effect.relativeDelta)) {
      const pct = Math.abs(finding.effect.relativeDelta * 100).toFixed(1);
      return `${sign}${pct}%`;
    }
    return `${sign}${fmt(Math.abs(delta), finding.variable.unit)}`;
  }

  return `${sign}${fmt(Math.abs(delta), finding.variable.unit)}`;
}

/**
 * The `†` key under a findings table, as HTML — `''` when no finding in it is
 * about a derived test. A printed report has no hover, so unlike the on-screen
 * key this one names each derived test's expression: for a reader of the PDF
 * it is the only place to learn what a value was computed from.
 */
export function derivedFindingsKeyHtml(findings: StatsFinding[]): string {
  const text = derivedKeyText(findings.map(f => ({ label: f.variable.label, ...derivedFields(f.variable) })));
  return text ? `<p class="report-note">${escHtml(text)}</p>` : '';
}

/**
 * THE findings table, for every HTML report — the wafer and lot reports' Findings
 * sections and the findings-only report alike, with the derived-test key under
 * it when any row is about a derived test.
 *
 * It existed twice until 0.30.3, once per report module, and the copies had
 * already drifted: only the findings report translated the internal bin terms
 * ("HBin 2" → "hard bin 2"), so the wafer and lot reports printed the jargon the
 * design principles keep out of the UI.
 *
 * `totalWafers` switches the coverage column from "N (region/rest)" to a count
 * of wafers, for lot-level findings.
 */
/**
 * The anchor a finding's table row carries when the table is the page's one table for that
 * summary. Injective (every character outside A–Z a–z 0–9 becomes `_` and its hex code), so two
 * finding ids can never share an anchor, and valid in an `id` attribute whatever the id holds.
 */
export function findingAnchor(id: string, scope = ''): string {
  return `finding-${scope}` + id.replace(/[^A-Za-z0-9]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`);
}

/**
 * `anchorScope`: give each row an `id` so the synthesis can link to it, prefixed so two summaries in
 * one document cannot share one. Only for the page's one table per summary — a per-wafer table
 * repeats ids that another wafer's table also carries — so it is left out there.
 */
/** Said under a findings table that has a pattern, since the indent alone does not say what the order is. */
const FINDINGS_ORDER_NOTE = 'Indented rows are the findings a pattern explains, most severe first. The other findings follow, grouped by region, most severe first.';

/** A findings table's rows as text, in the panel's order, for every writer: the HTML table below and the slide deck. */
export interface FindingRow {
  finding: StatsFinding;
  /** A finding a pattern explains, shown under that pattern. */
  nested: boolean;
  region: string;
  metric: string;
  delta: string;
  coverage: string;
}

/**
 * The rows of a findings table, the note on their order when a pattern is among them, and the derived-test
 * key. `totalWafers` makes the coverage a count of wafers (a lot's findings).
 */
export function findingRows(findings: StatsFinding[], totalWafers?: number): { rows: FindingRow[]; coverageHeader: string; notes: string[] } {
  // The panel's arrangement: each pattern with the findings it explains beneath it, then the rest
  // by region, most severe first. The same finding sits in the same place on both surfaces.
  const arranged = arrangeFindings(findings);
  const ordered: Array<{ f: StatsFinding; nested: boolean }> = [
    ...arranged.patterns.flatMap((p) => [{ f: p.finding, nested: false }, ...p.children.map((f) => ({ f, nested: true }))]),
    ...arranged.groups.flatMap((g) => g.findings.map((f) => ({ f, nested: false }))),
  ];
  const rows = ordered.map(({ f, nested }): FindingRow => ({
    finding: f, nested,
    region: f.comparison.left,
    metric: plainBinTerms(findingMetricLabel(f)),
    delta: formatFindingDelta(f),
    coverage: formatFindingCoverage(f, totalWafers),
  }));
  const derived = derivedKeyText(findings.map(f => ({ label: f.variable.label, ...derivedFields(f.variable) })));
  return {
    rows,
    coverageHeader: totalWafers !== undefined ? 'Wafers' : 'N (region/rest)',
    notes: [...(arranged.patterns.length ? [FINDINGS_ORDER_NOTE] : []), ...(derived ? [derived] : [])],
  };
}

export function findingsTableHtml(findings: StatsFinding[], totalWafers?: number, anchorScope?: string, live = false): string {
  const { rows: read, coverageHeader, notes } = findingRows(findings, totalWafers);
  const rows = read.length
    ? read.map(({ finding: f, nested, region, metric, delta, coverage }) => `<tr class="tier-${severityTier(f.severity)}${nested ? ' nested' : ''}${live ? ' live' : ''}"${anchorScope !== undefined ? ` id="${findingAnchor(f.id, anchorScope)}"` : ''}${live ? ` data-finding="${escHtml(f.id)}"` : ''} title="${escHtml(formatFindingTooltip(f))}${live ? '\nClick to show it on the map' : ''}">
      <td class="tight">${renderSeverityMeter(f.severity)}</td>
      <td class="tight">${escHtml(region)}</td>
      <td>${escHtml(metric)}</td>
      <td class="numeric">${escHtml(delta)}</td>
      <td class="numeric">${escHtml(coverage)}</td>
    </tr>`).join('\n')
    : '<tr><td colspan="5" class="no-data">No significant findings</td></tr>';
  return `<table class="report-table findings-table compact">
  <thead>
    <tr>
      <th>Strength</th>
      <th>Region</th>
      <th>Metric</th>
      <th class="numeric">Delta</th>
      <th class="numeric">${coverageHeader}</th>
    </tr>
  </thead>
  <tbody>
    ${rows}
  </tbody>
</table>${notes.map((n) => `<p class="report-note">${escHtml(n)}</p>`).join('')}`;
}

/**
 * The synthesis section's body: the headline, the items, and what was compared. Every item links to its
 * evidence the same way — the lead by a "See" line naming its target and its parts, each further item and
 * Watch line by its own text — wherever `anchorFor` finds that evidence on the page, so a link never points
 * at nothing and no item is linked only because of where its figures came from.
 */
/** One line of "Worth a look", as text, for every writer. */
export interface SynthesisRow {
  item: SynthesisItem;
  /** High, Medium or Low: what the item costs. */
  impact: string;
  brief: string;
  text: string;
  cost: string;
}

/**
 * "Worth a look", as the panel lists it: the comparisons and patterns, High and Medium first by what they cost, then the
 * Low ones (the report has room for every one), then groups too small to confirm, then the possible ones. A test's dies
 * outside its limits are in the test tables, not here. Strength is in the Findings table.
 */
export function synthesisRows(synthesis: Synthesis): SynthesisRow[] {
  const listed = worthItems(synthesis);
  const row = (item: SynthesisItem, possible: boolean): SynthesisRow => ({
    item, impact: LEVEL_WORD[item.impact], brief: plainBinTerms(item.brief), text: plainBinTerms(item.text), cost: itemCostText(item, possible),
  });
  return [...listed.map((it) => row(it, false)), ...(synthesis.possible ?? []).map((it) => row(it, true))];
}

/** The line under "Worth a look" that counts the findings of low strength, when there are any. */
export function synthesisLowStrengthLine(synthesis: Synthesis, where: string | undefined = 'in the Findings table below'): string | undefined {
  const n = synthesis.lowStrengthIds.length;
  return n ? `Low strength: ${n} finding${n === 1 ? '' : 's'}${where ? `, ${where}` : ''}.` : undefined;
}

function synthesisBodyHtml(synthesis: Synthesis, anchorFor: (target: SynthesisTarget) => string | undefined, headline = true, checked = true, findingsListed = true): string {
  const link = (text: string, target: SynthesisTarget): string => {
    const anchor = anchorFor(target);
    return anchor ? `<a href="#${escHtml(anchor)}">${escHtml(text)}</a>` : escHtml(text);
  };
  const rows = synthesisRows(synthesis).map((r) =>
    `<tr><td class="synthesis-marks"><span class="importance importance-${r.item.impact}" aria-label="Impact: ${escHtml(r.impact)}"><i aria-hidden="true"></i>${escHtml(r.impact)}</span></td>`
    + `<td><span class="synthesis-brief">${link(r.brief, r.item.target)}</span> ${escHtml(r.text)}</td>`
    + `<td class="synthesis-share">${escHtml(r.cost)}</td></tr>`);
  const table = rows.length ? `<table class="synthesis-table">
${rows.join('\n')}
  </table>` : '';
  const none = synthesis.nothing ? `<p class="synthesis-none">${escHtml(synthesis.nothing)}</p>` : '';
  const lowLine = synthesisLowStrengthLine(synthesis, findingsListed ? undefined : '');
  const low = lowLine ? `<p class="synthesis-checked">${escHtml(lowLine)}</p>` : '';
  return `${headline ? `<p class="synthesis-headline">${escHtml(synthesis.headline)}</p>` : ''}
  ${none}
  ${table}
  ${low}
  ${checked ? `<p class="synthesis-checked">${escHtml(synthesis.checked)}${findingsListed ? ' Every finding is in the Findings table below.' : ''}</p>` : ''}`;
}


/**
 * For a report shown inside the app (the panel's modal): a click on a finding's row tells the page that
 * holds the report, which selects that finding on the map. Inert when the report is opened on its own
 * (no parent window) or where scripts are blocked, and the rows stay a plain table either way.
 */
/**
 * Keeps the report's own links (the contents line, the synthesis's "See" links) inside the
 * report, and gives the reader a way back. Shown in an `<iframe srcdoc>`, as the in-app modal
 * does, a document's base URL is the host page's, so `href="#sec-3"` resolves to the host's
 * address and the frame loads the host app; and such a frame has no history of its own. So the
 * report scrolls to the target itself and keeps the places it jumped from: a Back button (and
 * Alt+←) returns to the last one. As a page of its own it also records each jump in the
 * browser's history, so the browser's Back does the same.
 */
const IN_PAGE_LINKS_SCRIPT = `<script>
(function () {
  var embedded = location.href === 'about:srcdoc';
  var stack = [];
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'report-back';
  btn.textContent = '\u2190 Back';
  btn.title = 'Back to where you were (Alt+\u2190)';
  btn.hidden = true;
  document.body.appendChild(btn);
  function restore() {
    var from = stack.pop();
    if (!from) return;
    window.scrollTo(0, from.y);
    if (from.link) from.link.focus({ preventScroll: true });
    btn.hidden = stack.length === 0;
  }
  function goBack() { if (stack.length) { if (embedded) restore(); else history.back(); } }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var id = decodeURIComponent(a.getAttribute('href').slice(1));
    var target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    stack.push({ y: window.scrollY, link: a });
    if (!embedded) history.pushState({ wmapReportJump: stack.length }, '', '#' + id);
    target.scrollIntoView({ block: 'start' });
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    // Marked for a moment: near the end of the page the target cannot reach the top, and
    // without the mark nothing says which row the link meant.
    target.classList.remove('report-jumped');
    void target.offsetWidth;
    target.classList.add('report-jumped');
    btn.hidden = false;
  });
  btn.addEventListener('click', goBack);
  document.addEventListener('keydown', function (e) {
    if (e.altKey && e.key === 'ArrowLeft' && stack.length) { e.preventDefault(); goBack(); }
  });
  window.addEventListener('popstate', function () { if (stack.length) restore(); });
})();
</script>`;

/** The scripts at the foot of every report document: in-page links, and for a `live` report the finding clicks. */
export function reportScripts(live: boolean | undefined): string {
  return live ? `${IN_PAGE_LINKS_SCRIPT}\n${LIVE_FINDINGS_SCRIPT}` : IN_PAGE_LINKS_SCRIPT;
}

export const LIVE_FINDINGS_SCRIPT = `<script>
document.addEventListener('click', function (e) {
  var row = e.target.closest && e.target.closest('[data-finding]');
  if (row && window.parent !== window) window.parent.postMessage({ wmapFinding: row.getAttribute('data-finding') }, '*');
});
</script>`;

export function formatFindingCoverage(
  finding: Pick<StatsFinding, 'stats'>,
  total?: number,
): string {
  if (total !== undefined) {
    return `${finding.stats.sampleSizeLeft}/${total}`;
  }
  return `${finding.stats.sampleSizeLeft}/${finding.stats.sampleSizeRight}`;
}

export function reportStyles(dataColors?: string): string {
  return `
  :root {
    --report-font: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    --report-text: #1f2328;
    --report-muted: #5c6570;
    --report-link: #0b5cad;
    --report-subtle: #7a828d;
    --report-line: #d8dee6;
    --report-line-strong: #c7ced8;
    --report-surface: #f7f8fa;
    --report-surface-alt: #fbfcfd;
    /* A tint says "look here"; the dots and the word say what. Text on a tint is always full ink:
       the muted grey is 3.3:1 on the strongest pastel, below AA. */
    --report-tier-high-bg: #fbe4e2;
    --report-tier-high-edge: #b4372f;
    --report-tier-medium-bg: #fdf0d5;
    --report-tier-medium-edge: #a8741a;
    --report-tier-low-bg: #edf2f7;
    --report-tier-low-edge: #5f7f9f;
    --report-low-1: ${shortfallColor(1, dataColors)};
    --report-low-2: ${shortfallColor(2, dataColors)};
    --report-low-3: ${shortfallColor(3, dataColors)};
    --report-bar: ${barOnWhite(dataColorsFor(dataColors).quantity)};
    /* Importance: attention, not failure (red is the fail bins'). */
    --report-attention-edge: #92400e;
  }

  html {
    background: #fff;
  }

  body {
    margin: 0;
    color: var(--report-text);
    background: #fff;
    font-family: var(--report-font);
    font-size: 13px;
    line-height: 1.45;
    font-variant-numeric: tabular-nums;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }

  .report {
    max-width: 1080px;
    margin: 0 auto;
    padding: 24px 28px 32px;
  }

  .report-header {
    margin: 0 0 16px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--report-line);
  }

  h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.01em;
  }

  .report-subtitle {
    margin: 6px 0 0;
    color: var(--report-muted);
    font-size: 12px;
  }

  /* Sub-headings and notes inside a section — used by the split comparison,
     which nests one block per facet under a single section heading. */
  .synthesis-headline { font-weight: 600; margin: 0 0 8px; }
  .synthesis-items { list-style: none; margin: 0 0 8px; padding: 0; }
  .synthesis-items li {
    display: grid;
    grid-template-columns: 96px 1fr;
    gap: 10px;
    align-items: start;
    margin: 0 0 8px;
    padding: 9px 12px;
    border-left: 4px solid var(--report-tier-low-edge);
    border-radius: 0 4px 4px 0;
    background: var(--report-tier-low-bg);
    line-height: 1.45;
  }
  .synthesis-items li.tier-high { border-color: var(--report-tier-high-edge); background: var(--report-tier-high-bg); }
  .synthesis-items li.tier-medium { border-color: var(--report-tier-medium-edge); background: var(--report-tier-medium-bg); }
  .synthesis-smaller { margin: 0 0 4px; color: var(--report-muted); }
  .synthesis-more { list-style: none; margin: 0 0 8px; padding: 0; }
  .synthesis-more li { display: grid; grid-template-columns: 96px 1fr auto; gap: 10px; align-items: baseline; margin: 0 0 3px; }
  .synthesis-share { font-variant-numeric: tabular-nums; color: var(--report-muted); }
  .synthesis-checked, .synthesis-none { color: var(--report-muted); margin: 0; }
  .synthesis a { color: var(--report-link); text-decoration: underline; text-underline-offset: 2px; }
  .synthesis-see { display: block; margin-top: 4px; color: var(--report-muted); }
  /* An item's impact as the panel shows it: a dot and the level's word (a ring for Low), no tint. */
  .importance { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--report-muted); }
  .importance i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .importance-high { color: var(--report-attention-edge); font-weight: 600; }
  .importance-low i { background: none; border: 1.5px solid currentColor; }
  .synthesis-table { width: 100%; border-collapse: collapse; margin: 0 0 8px; line-height: 1.45; }
  .synthesis-table td { padding: 4px 8px; border-bottom: 1px solid var(--report-line); vertical-align: top; }
  .synthesis-table td.synthesis-marks { width: 6em; color: var(--report-muted); font-size: 12px; white-space: nowrap; }
  .synthesis-table td.synthesis-share { text-align: right; white-space: nowrap; }
  .synthesis-brief { font-weight: 600; }

  .report-subheading {
    margin: 14px 0 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--report-text);
  }
  h4.report-subheading {
    margin: 10px 0 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--report-muted);
  }
  .report-note {
    margin: 4px 0 0;
    font-size: 11px;
    color: var(--report-muted);
  }

  section.report-section {
    margin-top: 18px;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  section.report-section + section.report-section {
    border-top: 1px solid var(--report-line);
    padding-top: 14px;
  }

  h2 {
    margin: 0 0 8px;
    color: var(--report-muted);
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.09em;
  }

  .no-data {
    margin: 0;
    color: var(--report-muted);
    font-style: italic;
  }

  .definition-item {
    display: contents;
  }

  .meta-list {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    column-gap: 14px;
    row-gap: 6px;
    align-items: baseline;
  }

  .meta-list dt {
    margin: 0;
    color: var(--report-muted);
    font-size: 12px;
    white-space: nowrap;
  }

  .meta-list dd {
    margin: 0;
    min-width: 0;
  }

  .metric-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px 14px;
  }

  .metric {
    padding-top: 10px;
    border-top: 1px solid var(--report-line);
  }

  .metric dt {
    margin: 0 0 3px;
    color: var(--report-muted);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .metric dd {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    line-height: 1.15;
  }

  .metric-hint {
    display: block;
    margin-top: 3px;
    color: var(--report-subtle);
    font-size: 11px;
  }

  table.report-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-variant-numeric: tabular-nums;
  }

  table.report-table thead {
    display: table-header-group;
  }

  table.report-table th,
  table.report-table td {
    padding: 4px 8px;
    text-align: left;
    vertical-align: top;
    border-bottom: 1px solid var(--report-line);
  }

  table.report-table thead th {
    padding-top: 3px;
    padding-bottom: 5px;
    color: var(--report-muted);
    /* 11px, not 10px. This document prints (see @page below), where 10px is
       about 7.5pt — too small to read on paper. The report keeps its own
       document scale (20 title / 18 stat / 13 / 12 body / 11 label) rather than
       the app's denser tiers; this is a print-legibility floor, not an
       alignment to those. */
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    border-bottom: 1px solid var(--report-line-strong);
    background: transparent;
  }

  table.report-table tbody tr:last-child td {
    border-bottom: none;
  }

  table.report-table.compact th,
  table.report-table.compact td {
    padding-top: 3px;
    padding-bottom: 3px;
  }

  table.report-table .numeric {
    text-align: right;
    white-space: nowrap;
  }

  table.report-table .muted {
    color: var(--report-muted);
  }

  table.report-table .tight {
    white-space: nowrap;
  }

  table.report-table .summary {
    color: var(--report-muted);
    font-size: 12px;
  }

  /* Tiles for the key figures, so they read as a row of facts and not a line of the list. */
  .metric-grid .metric {
    padding: 10px 12px;
    background: var(--report-surface);
    border: 1px solid var(--report-line);
    border-radius: 6px;
  }

  .report-toc {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin: 0 0 18px;
    padding: 8px 0;
    border-top: 1px solid var(--report-line);
    border-bottom: 1px solid var(--report-line);
    font-size: 12px;
  }

  .report-toc a { color: var(--report-muted); text-decoration: none; }
  .report-toc a:hover { color: var(--report-text); text-decoration: underline; }

  /* Shown after an in-page jump; returns to where the reader was. */
  .report-back {
    position: fixed; right: 16px; bottom: 16px; z-index: 10;
    font: 600 13px var(--report-font); color: var(--report-link);
    background: #fff; border: 1px solid var(--report-line-strong); border-radius: 4px;
    padding: 6px 12px; cursor: pointer; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
  }
  .report-back:hover { background: var(--report-surface); }
  .report-back:focus-visible { outline: 2px solid var(--report-link); outline-offset: 2px; }
  .report-back[hidden] { display: none; }
  [tabindex="-1"]:focus { outline: none; }
  .report-jumped { animation: report-jumped 2s ease-out; }
  @keyframes report-jumped {
    0%, 60% { outline: 2px solid var(--report-link); outline-offset: -2px; }
    100% { outline: 2px solid transparent; outline-offset: -2px; }
  }
  @media (prefers-reduced-motion: reduce) { .report-jumped { animation-duration: 0.01s; animation-delay: 1.5s; animation-fill-mode: backwards; } }

  /* The value is always printed; the bar beside it is for scanning a column. */
  table.report-table td.barcell { min-width: 150px; }
  .cellbar { display: flex; align-items: center; gap: 8px; }
  .cellbar-value { flex: none; min-width: 3.5em; text-align: right; font-variant-numeric: tabular-nums; }
  .cellbar-track { flex: 1; height: 12px; }
  .cellbar i {
    display: block;
    height: 100%;
    background: var(--report-bar);
    border-radius: 0 2px 2px 0;
  }

  /* Shortfall below the reference, light to strong. Full ink on every tint (see the tier tokens). */
  table.report-table td.low-1 { background: var(--report-low-1); }
  table.report-table td.low-2 { background: var(--report-low-2); }
  table.report-table td.low-3 { background: var(--report-low-3); }
  table.report-table td.muted-row, table.report-table td.muted-row .cellbar { color: var(--report-muted); }
  .report-legend { margin: 6px 0 0; color: var(--report-muted); font-size: 11px; }
  .report-headline { margin: 0 0 8px; font-size: 13px; }
  table.report-table td.flagged { color: var(--report-tier-high-edge); font-weight: 600; }

  .meter {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    line-height: 1.2;
    white-space: nowrap;
  }

  .meter-dots {
    font-size: 12px;
    letter-spacing: 2px;
  }

  .meter-word {
    color: var(--report-text);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
  }

  /* In the app, a row shows its finding on the map. */
  table.findings-table tr.live { cursor: pointer; }
  table.findings-table tr.live:hover td { box-shadow: inset 0 0 0 9999px rgba(0, 0, 0, 0.04); }

  /* A finding a pattern explains sits beneath it, indented. */
  table.findings-table tr.nested td:first-child { padding-left: 22px; }
  table.findings-table tr.nested td { font-size: 12px; }

  /* Findings table: the row carries the tier as a tint and a left edge; the meter carries it in words. */
  table.findings-table tr.tier-high td { background: var(--report-tier-high-bg); }
  table.findings-table tr.tier-medium td { background: var(--report-tier-medium-bg); }
  table.findings-table tr.tier-high td:first-child { box-shadow: inset 4px 0 0 var(--report-tier-high-edge); }
  table.findings-table tr.tier-medium td:first-child { box-shadow: inset 4px 0 0 var(--report-tier-medium-edge); }

  .footer {
    margin-top: 14px;
    padding-top: 10px;
    border-top: 1px solid var(--report-line);
    color: var(--report-muted);
    font-size: 11px;
  }

  @media print {
    @page {
      margin: 10mm 8mm 12mm;
    }

    body {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      /* The type is sized in screen px: 12px body is about 9pt on paper, under the ~10pt floor for printed reading
         matter. Scaling the whole document keeps every size in proportion, so the page is sized for paper without
         a second set of rules to keep in step with the screen's. */
      zoom: 1.25;
    }

    .report {
      max-width: none;
      padding: 0;
    }

    .report-toc { display: none; }
    .report-back { display: none; }

    section.report-section,
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    thead {
      display: table-header-group;
    }

    .report-header {
      padding-bottom: 8px;
      margin-bottom: 12px;
    }

    .footer {
      margin-top: 10px;
    }
  }
  `;
}
