// Process capability panel — one normalized boxplot per parametric test with
// recorded values. Tests with both a lower and upper limit (spec limits, or
// test limits when there are none) normalize low→0/high→1 and get full Cp/Cpk/Pp/Ppk, sorted worst-Ppk-first; tests
// without full limits still render (muted, dashed) normalized onto their own
// observed range, after the spec'd tests, in test number order —
// see `buildCapabilityData` in stats/capability.ts for the two-tier sort.
// Ported from tsmap's charts/capability.ts (the first host to build this) —
// the first panel in wmap's own Analysis tab, proving the pattern: wmap now
// owns the underlying math (stats/capability.ts). `items` is whatever
// population the Analysis tab's shared Group-by control (owned at the tab
// level, not per-panel — see renderWaferGallery.ts) currently has selected;
// this panel doesn't compute or own grouping itself, matching every other
// panel in the tab reacting to one shared selection.

import { buildCapabilityData, type CapabilityDatum, type CapabilityItem } from '../../stats/capability.js';
import { capabilityColor } from './palette.js';
import type { ReaderColors } from './divergingScale.js';
import type { TestDef } from '../../renderer/buildWaferMap.js';
import { LEADING, SPACE, fontPx, FONT, CLR } from '../toolbar.js';
import { cardShell, onRepaint, guideCite, isExpandedCard, chartFillHeight, applyCanvasFlow, observeDrawing, makeTooltip, positionChartTooltip, renderEmptyState, resolveChartCanvasColors, type SaveImageHandler, chartSwatchCss, prepareCanvas, chartDpr } from './chartShell.js';
import { GUIDE_SECTIONS } from '../../stats/guideSections.js';
import { fmt } from '../../renderer/fmt.js';
import { limitSetName } from '../../renderer/valueFilter.js';
import { escHtml } from '../../core/utils.js';
import { DERIVED_MARK, DERIVED_KEY } from '../../renderer/testLabel.js';
import { cardAbout, cardKindId } from './cardAbout.js';

/**
 * Names for the limits a capability column is normalised to. Capability uses
 * a test's spec limits when it has them and its test limits otherwise
 * (`CapabilityDatum.limitBasis`), and the two are different numbers — so every
 * label says which, in the STDF terms an engineer reads on their datalog.
 */
function limitNames(basis: 'spec' | 'test' | undefined): { lo: string; hi: string; noun: string } {
  return basis === 'spec'
    ? { lo: 'LSL', hi: 'USL', noun: 'spec limits' }
    : { lo: 'Lo limit', hi: 'Hi limit', noun: 'test limits' };
}

/** Whether a row has a Ppk to judge it by: both limits, or one. */
const isLimited = (d: CapabilityDatum): boolean => d.hasSpec || d.oneSided !== undefined;

/** The shared basis of every limited row, or `'mixed'` when they differ. */
function sharedBasis(rows: readonly CapabilityDatum[]): 'spec' | 'test' | 'mixed' | undefined {
  let basis: 'spec' | 'test' | undefined;
  for (const d of rows) {
    if (!isLimited(d)) continue;
    const b = d.limitBasis ?? 'test';
    if (basis === undefined) basis = b;
    else if (basis !== b) return 'mixed';
  }
  return basis;
}

const CAP_MIN_COL = 30;
// The Analysis tab always gives this panel the full container width (unlike
// tsmap's original version of this panel, which usually lived in a small
// grid card and only got full width inside an expand modal) — so columns
// stretch to fill it, capped generously rather than pinned small, or a
// handful of tests would leave most of the width empty.
const CAP_MAX_COL = 160;
const CAP_LABEL_H = 104;
// Room above the plot for each column's Ppk readout. The chart is sorted
// worst-Ppk-first, so printing the number turns an ordering the user has to
// infer into one they can read — and it's the figure a capability chart exists
// to communicate, previously available only by hovering.
const CAP_TOP_MARGIN = 28;
// Left gutter for the normalized axis. The y scale is a normalization, not a
// measurement, so the axis names its two meaningful levels (the low limit at 0,
// the high limit at 1)
// rather than printing numbers that would be unitless and, for the unspec'd
// columns, meaningless.
const CAP_AXIS_W = 42;

export interface CapabilityPanelOptions {
  title?: string;
  items: CapabilityItem[];
  testDefs: TestDef[];
  onSaveImage?: SaveImageHandler;
  /** The reader's colours: the panel draws from their data colour scheme. */
  readerColors?: ReaderColors;
  /** Test to mark as the section's current one, if any. */
  selectedTestNumber?: number;
  /** Clicking a test's box calls this — the Analysis tab wires it to drive the boxplot panel's selected test in place, mirroring tsmap's original capability→boxplot link. */
  onSelectTest?: (testNumber: number) => void;
  /**
   * Grouping is NOT this panel's concern. The Insights tab owns one "Show:"
   * scope for every view and hands each panel the population it names, so a
   * narrowed population arrives here as plain `items`. This panel previously
   * took a `groups` list and silently restricted itself to `groups[0]` with no
   * way back to the pooled view — a chart captioned as the lot while drawing
   * one sixth of it.
   */
  /** Document to build this panel's DOM into. Default `document` — pass the
   *  host's own `ownerDocument` when the container might live in a
   *  different document (e.g. a gallery card detached into its own popup
   *  window). */
  ownerDocument?: Document;
}

function fmtIndex(v: number | null): string {
  return v === null ? '—' : v.toFixed(2);
}

export interface CapabilityPanelHandle {
  card: HTMLElement;
  /**
   * Whether any test in `testDefs` is parametric at all (has a `testNumber`)
   * — a chart with zero parametric tests has nothing to draw regardless of
   * spec-limit coverage (see `buildCapabilityData`'s fallback tier: tests
   * without spec limits still render, so lacking limits is no longer an
   * empty-chart condition on its own). This is a property of `testDefs`
   * alone, not the selected group. The Analysis tab uses this to avoid
   * forcing a large fixed height on a card that has nothing to draw.
   */
  hasData: boolean;
  /** Disconnect this panel's own ResizeObserver. Call when removing the card from the DOM. */
  /** Mark the test the section is showing. Redraws only when it changes. */
  setTest: (testNumber: number) => void;
  destroy: () => void;
}

export function renderCapabilityPanel(options: CapabilityPanelOptions): CapabilityPanelHandle {
  // Boxes use the fixed capable/marginal/poor hues (palette.ts).
  const { title = 'Process capability', items, testDefs, onSaveImage, onSelectTest } = options;
  /** The data colour scheme now: read each time, so a repaint after a change draws with the reader's current choice. */
  let dc = options.readerColors?.dataColors;
  /** Test the surrounding section is showing, marked in the plot. */
  let selectedTest: number | null = options.selectedTestNumber ?? null;
  const { card, body, setAbout, setCardId } = cardShell(title, onSaveImage, options.ownerDocument);
  setCardId(cardKindId('capability'));
  setAbout(cardAbout('capability'));

  const hasData = testDefs.some(d => d.testNumber !== undefined);

  // Columns beyond the card's width scroll under a fixed axis (see `buildView`), so the body itself never scrolls sideways.
  body.style.overflowX = 'hidden';

  // No group control of its own: the Insights tab owns ONE "Show:" scope for
  // every view (see `insightsTab.ts`), and a scoped population arrives here with
  // `groups` already undefined. `items` is always the population to draw.
  function currentItems(): CapabilityItem[] {
    return items;
  }

  const hintRow = card.ownerDocument.createElement('div');
  Object.assign(hintRow.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xs, marginBottom: SPACE.sm } as Partial<CSSStyleDeclaration>);
  card.insertBefore(hintRow, body);

  const tooltip = makeTooltip(card);

  let draw: () => void = () => {};

  function renderCaption(shownCount: number, unspecCount: number, oneSidedCount: number, totalTests: number, derivedCount: number, basis: 'spec' | 'test' | 'mixed' | undefined, excludedValues?: { total: number; limitSet: 'validity' | 'spec' | 'test' }): void {
    hintRow.innerHTML = '';
    const line = card.ownerDocument.createElement('span');
    Object.assign(line.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.sm, color: CLR.value, fontSize: FONT.body, fontWeight: '500' } as Partial<CSSStyleDeclaration>);

    const excluded = totalTests - shownCount;
    const unspecNote = (unspecCount > 0 ? ` · ${unspecCount} without limits` : '')
      + (oneSidedCount > 0 ? ` · ${oneSidedCount} with one limit` : '')
      + (excludedValues ? ` · ${excludedValues.total.toLocaleString('en-GB')} values outside ${limitSetName(excludedValues.limitSet)} excluded` : '');
    const summary = card.ownerDocument.createElement('span');
    summary.dataset.wmapCaption = '1';
    summary.textContent = excluded > 0
      ? `${shownCount} of ${totalTests} tests shown${unspecNote} · ${excluded} excluded (no recorded values)`
      : `${shownCount} test${shownCount !== 1 ? 's' : ''} shown${unspecNote}`;
    line.appendChild(summary);

    hintRow.appendChild(line);

    // The normalization used to live only in a native `title` on an ⓘ. That
    // hid the chart's entire premise: with no axis, no printed Ppk and no
    // legend, a reader who never hovered had no way to learn that y is a
    // normalization, that the order is a ranking, or that box colour is a
    // verdict. A chart whose meaning is only reachable by hover is unreadable
    // on touch, unreachable by keyboard, and undiscoverable for everyone else.
    // The axis, the per-column Ppk and the legend below now carry it visibly;
    // this line states the one thing none of them can show.
    // Describe only what is actually plotted. A lot whose tests carry no spec
    // limits at all still renders (every column falls into the unspec'd tier),
    // and telling that reader about LSL/USL normalisation would describe a
    // chart they are not looking at.
    const allUnspec = unspecCount >= shownCount;
    const method = card.ownerDocument.createElement('div');
    method.dataset.wmapCaption = '1';
    method.textContent = allUnspec
      ? 'No test has limits, so each is normalised to its own observed range '
        + '(min = 0, max = 1), in test number order. Ppk needs limits, so none is shown.'
      : (basis === 'mixed'
          ? 'Normalised to each test\'s spec limits (LSL = 0, USL = 1), or its test limits '
            + '(Lo limit = 0, Hi limit = 1) where it has no spec limits, worst Ppk first. '
          : `Normalised to ${limitNames(basis).noun} (${limitNames(basis).lo} = 0, ${limitNames(basis).hi} = 1), worst Ppk first. `)
        + (oneSidedCount > 0 ? 'A test with one limit has its Ppk to that limit; its box is dashed and normalised to its own observed range (min = 0, max = 1). ' : '')
        + (unspecCount > 0 ? 'Tests without limits follow in test number order, normalised to their own observed range and drawn muted/dashed.' : '');
    if (!allUnspec) method.append(' ', guideCite(card.ownerDocument, GUIDE_SECTIONS.goal), '.');
    Object.assign(method.style, {
      color: CLR.label, fontSize: FONT.body, lineHeight: LEADING.base, marginTop: SPACE.xs, maxWidth: '78ch',
    } as Partial<CSSStyleDeclaration>);
    hintRow.appendChild(method);

    // With nothing spec'd there are no capability verdicts to key, so the
    // three-band legend would explain colours that never appear.
    hintRow.appendChild(buildCapabilityLegend(card.ownerDocument, unspecCount > 0, allUnspec, derivedCount > 0));
  }

  /**
   * Capability-verdict key. The colours already encode capable/marginal/poor
   * (Okabe-Ito, so the distinction survives colour-vision deficiency), but
   * nothing on screen said what the bands were — leaving an all-orange chart
   * reading as a palette choice rather than "every test is marginal".
   */
  function buildCapabilityLegend(doc: Document, includeUnspec: boolean, allUnspec = false, includeDerived = false): HTMLElement {
    const row = doc.createElement('div');
    Object.assign(row.style, {
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: `${SPACE.xs} ${SPACE.xl}`,
      marginTop: SPACE.xl, marginBottom: SPACE.xs, fontSize: FONT.body, color: CLR.label,
    } as Partial<CSSStyleDeclaration>);

    const entries: Array<{ color: string; label: string; dashed?: boolean }> = allUnspec ? [] : [
      { color: capabilityColor(2, dc),    label: 'Capable · Ppk ≥ 1.33' },
      { color: capabilityColor(1.1, dc),  label: 'Marginal · Ppk ≥ 1.0' },
      { color: capabilityColor(0.5, dc),  label: 'Poor · Ppk < 1.0' },
    ];
    if (includeUnspec) entries.push({ color: CLR.label, label: 'No limits · no Ppk', dashed: true });

    for (const e of entries) {
      const item = doc.createElement('span');
      Object.assign(item.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
      const sw = doc.createElement('span');
      // The shared chip — this was an 11px bordered square of its own, so the
      // same colour key looked different here from the histogram and scatter.
      // No opacity override: the solid chips were drawn at 0.75 here and at
      // full strength in every other chart, which is one more way the same key
      // differed per surface.
      sw.style.cssText = chartSwatchCss(e.color, e.dashed ? 'outline' : 'solid');
      const txt = doc.createElement('span');
      txt.textContent = e.label;
      item.append(sw, txt);
      row.appendChild(item);
    }

    // The marker's key. A glyph a reader has to decode is worse than no marker
    // at all — it reads as a rendering artefact — so wherever the dagger can
    // appear, the line saying what it means appears with it. It carries no
    // colour swatch because it is not a colour: it qualifies the test name, not
    // the box.
    if (includeDerived) {
      const item = doc.createElement('span');
      Object.assign(item.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
      const mark = doc.createElement('span');
      mark.textContent = DERIVED_MARK;
      Object.assign(mark.style, { color: CLR.value, fontWeight: '600' } as Partial<CSSStyleDeclaration>);
      const txt = doc.createElement('span');
      txt.textContent = DERIVED_KEY;
      item.append(mark, txt);
      row.appendChild(item);
    }
    return row;
  }

  function buildView(rows: CapabilityDatum[]): () => void {
    body.innerHTML = '';

    if (rows.length === 0) {
      renderEmptyState(body, 'No parametric tests have any recorded values.', { maxWidth: '480px' } as Partial<CSSStyleDeclaration>);
      return () => {};
    }

    const canvas = card.ownerDocument.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.cursor = 'default';
    body.appendChild(canvas);
    // More columns than the card is wide: only the columns in view are drawn, offset by `colScroll`, and a native
    // scrollbar under the labels moves them (as does a sideways wheel or trackpad). A canvas as wide as every column
    // would pass what a browser can draw: two thousand tests at the narrowest column are 60,000 pixels.
    let colScroll = 0;
    const colBar = card.ownerDocument.createElement('div');
    colBar.dataset.wmapColScroll = '1';
    colBar.tabIndex = 0;
    colBar.setAttribute('aria-label', `Scroll the ${rows.length} tests`);
    Object.assign(colBar.style, { position: 'absolute', display: 'none', height: '12px', overflowX: 'auto', overflowY: 'hidden', zIndex: '1' } as Partial<CSSStyleDeclaration>);
    const colSpacer = card.ownerDocument.createElement('div');
    colSpacer.style.height = '1px';
    colBar.appendChild(colSpacer);
    body.appendChild(colBar);
    colBar.addEventListener('scroll', () => {
      if (Math.abs(colBar.scrollLeft - colScroll) < 1) return;
      colScroll = colBar.scrollLeft;
      tooltip.style.display = 'none';
      drawChart();
    });
    canvas.addEventListener('wheel', e => {
      if (colBar.style.display === 'none') return;
      const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (!dx) return;
      const before = colBar.scrollLeft;
      colBar.scrollLeft += e.deltaMode === 1 ? dx * 16 : dx;
      if (colBar.scrollLeft !== before) e.preventDefault();
    }, { passive: false });

    const n = rows.length;
    const domainMin = Math.min(0, ...rows.map(d => d.min));
    const domainMax = Math.max(1, ...rows.map(d => d.max));
    const domainPad = (domainMax - domainMin) * 0.05 || 0.1;
    const plotMin = domainMin - domainPad;
    const plotMax = domainMax + domainPad;
    const plotSpan = plotMax - plotMin || 1;

    // Expanded, the columns spread across the whole width instead of stopping
    // at the grid cap — the box inside each stays at the grid's widest (below).
    function colSize(availW: number): number {
      const byWidth = Math.floor(availW / n);
      return Math.max(CAP_MIN_COL, isExpandedCard(card) ? byWidth : Math.min(CAP_MAX_COL, byWidth));
    }

    function yFor(v: number, plotTop: number, plotH: number): number {
      return plotTop + (1 - (v - plotMin) / plotSpan) * plotH;
    }

    /**
     * Name the two levels the normalization is built around, in the left
     * gutter. Deliberately labels rather than numbers: the scale is unitless,
     * and — as the per-column dashed ticks below already account for — 0 and 1
     * are real spec limits only for the spec'd columns. Drawing full-width
     * rules here would imply every column shares one spec, which is the exact
     * falsehood those per-column ticks exist to avoid, so the gutter gets a
     * short tick and a label and the plot area stays clean.
     */
    function drawNormalisedAxis(
      ctx: CanvasRenderingContext2D,
      theme: ReturnType<typeof resolveChartCanvasColors>,
      plotTop: number, plotH: number, plotW: number,
    ): void {
      // What 0 and 1 MEAN depends on the column: a spec'd test's are its real
      // limits, an unspec'd test's are just its own observed min/max. So the
      // labels track what is actually on screen rather than assuming limits
      // exist. With no spec'd column at all, "LSL/USL" would name limits that
      // are not in the data; with a mix, the limit names are right for the
      // solid columns and the dashed ones are marked as the exception by the
      // legend, the muted styling and their "—" Ppk.
      const specd   = rows.filter(d => d.hasSpec).length;
      const allSpecd = specd === rows.length;
      const noneSpecd = specd === 0;
      const basis = sharedBasis(rows);
      const names = basis === 'mixed' ? { lo: 'Lo', hi: 'Hi', noun: 'limits' } : limitNames(basis);
      // The gutter holds three or four characters beside the rotated title, so
      // the test-limit ticks read "Lo"/"Hi" — the title names which limits.
      const hiLabel = noneSpecd ? 'max' : basis === 'spec' ? names.hi : 'Hi';
      const loLabel = noneSpecd ? 'min' : basis === 'spec' ? names.lo : 'Lo';
      const axisTitle = allSpecd ? `normalised to ${names.noun}`
        : noneSpecd ? 'normalised to range'
        : 'normalised (per test)';

      ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const [v, label] of [[1, hiLabel], [0, loLabel]] as const) {
        const y = yFor(v, plotTop, plotH);
        if (y < plotTop - 1 || y > plotTop + plotH + 1) continue;
        ctx.strokeStyle = theme.limitLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(CAP_AXIS_W - 5, y);
        ctx.lineTo(CAP_AXIS_W, y);
        ctx.stroke();
        ctx.fillStyle = theme.textMuted;
        ctx.fillText(label, CAP_AXIS_W - 8, y);
      }
      // Axis title, rotated up the gutter — says what the scale IS, which no
      // tick label can.
      ctx.save();
      ctx.translate(9, plotTop + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = theme.textMuted;
      ctx.fillText(axisTitle, 0, 0);
      ctx.restore();
      void plotW;
    }

    let hovered = -1;

    function drawChart() {
      applyCanvasFlow(canvas);
      // body's own width, not card's — canvas lives directly in body (whose
      // overflowX:auto engages when the content-driven totalW below exceeds
      // it, an intentional horizontal scroll for many-column layouts), so
      // measuring from it directly stays correct even when body has its own
      // vertical scrollbar narrowing it.
      const availW = body.clientWidth;
      const cs = colSize(availW - CAP_AXIS_W);
      const allW = cs * n;
      const viewW = Math.max(10, Math.min(allW, availW - CAP_AXIS_W));
      const scrolls = allW > viewW + 0.5;
      const BAR = scrolls ? 14 : 0;
      colScroll = scrolls ? Math.max(0, Math.min(colScroll, allW - viewW)) : 0;
      const plotW = viewW;
      const plotTop = CAP_TOP_MARGIN;
      const totalW = CAP_AXIS_W + viewW;
      const totalH = chartFillHeight(card, body, canvas, CAP_TOP_MARGIN + 200 + CAP_LABEL_H + BAR);
      const plotBottom = Math.max(plotTop + 60, totalH - CAP_LABEL_H - BAR);
      const plotH = plotBottom - plotTop;
      colBar.style.display = scrolls ? 'block' : 'none';
      if (scrolls) {
        Object.assign(colBar.style, { left: `${canvas.offsetLeft + CAP_AXIS_W}px`, width: `${viewW}px`, top: `${canvas.offsetTop + totalH - 13}px` } as Partial<CSSStyleDeclaration>);
        colSpacer.style.width = `${allW}px`;
        if (Math.abs(colBar.scrollLeft - colScroll) >= 1) colBar.scrollLeft = colScroll;
      }

      const prep = prepareCanvas(canvas, card, totalW, totalH);
      if (!prep) return;
      const { ctx } = prep;

      // Resolved to concrete color strings, not raw `var(...)` — canvas
      // fillStyle/strokeStyle can't parse CSS custom-property syntax at all
      // (see chartShell.ts's resolveChartCanvasColors doc comment).
      const theme = resolveChartCanvasColors(card);

      // The columns in view, clipped to the plot's width (labels included); the axis gutter is drawn after, unclipped.
      ctx.save();
      ctx.beginPath(); ctx.rect(CAP_AXIS_W, 0, viewW, totalH); ctx.clip();
      const first = Math.max(0, Math.floor(colScroll / cs) - 1), last = Math.min(n, Math.ceil((colScroll + viewW) / cs) + 1);
      rows.forEach((d, i) => {
        if (i < first || i >= last) return;
        const x = CAP_AXIS_W + i * cs - colScroll;
        const midX = x + cs / 2;
        const boxW = Math.max(4, Math.min(cs, CAP_MAX_COL) * 0.55);

        if (i === hovered) {
          // Bounded to the plot area only (not the rotated labels below it) —
          // covering the full column height smeared through the label text.
          ctx.fillStyle = theme.bgHover;
          ctx.fillRect(x, plotTop, cs, plotBottom - plotTop);
        }

        // The test the whole section is showing, marked with an accent RULE
        // rather than a fill — hover already owns the fill, and "pointed at"
        // and "chosen" have to stay tellable apart when they land on the same
        // column. This panel used to broadcast a selection and never show one,
        // so it was the only chart on the page that could not say which test
        // its siblings were displaying.
        if (rows[i].testNumber === selectedTest) {
          ctx.fillStyle = theme.accent;
          ctx.fillRect(x, plotBottom - 2, cs, 2);
        }

        // LSL/USL reference ticks only make sense for this column's own
        // normalization — a spec'd test's 0/1 are its real limits, but an
        // unspec'd test's 0/1 are just its own min/max, so drawing a
        // full-width line at y=0/y=1 would falsely imply every column shares
        // one spec. Drawn per-column instead, only where a spec exists.
        if (d.hasSpec) {
          const yLsl = yFor(0, plotTop, plotH);
          const yUsl = yFor(1, plotTop, plotH);
          ctx.strokeStyle = theme.limitLine;
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, yLsl); ctx.lineTo(x + cs, yLsl);
          ctx.moveTo(x, yUsl); ctx.lineTo(x + cs, yUsl);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Unspec'd tests have no Ppk to judge "good/bad" by, so they don't
        // get the semantic capability colours — a muted, dashed box signals
        // "no capability judgment available" rather than implying a score.
        // Spec'd tests use the fixed capable/marginal/poor hues (palette.ts)
        // against the conventional Ppk 1.33/1.0 thresholds, not the map's
        // value ramp (whose colours carry no capability meaning).
        const color = isLimited(d) ? capabilityColor(d.ppk, dc) : theme.textMuted;
        const yMin = yFor(d.min, plotTop, plotH);
        const yQ1 = yFor(d.q1, plotTop, plotH);
        const yMedian = yFor(d.median, plotTop, plotH);
        const yQ3 = yFor(d.q3, plotTop, plotH);
        const yMax = yFor(d.max, plotTop, plotH);

        ctx.strokeStyle = theme.textMuted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(midX, yMin); ctx.lineTo(midX, yQ1);
        ctx.moveTo(midX, yQ3); ctx.lineTo(midX, yMax);
        ctx.moveTo(midX - boxW / 4, yMin); ctx.lineTo(midX + boxW / 4, yMin);
        ctx.moveTo(midX - boxW / 4, yMax); ctx.lineTo(midX + boxW / 4, yMax);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(midX - boxW / 2, Math.min(yQ1, yQ3), boxW, Math.max(1, Math.abs(yQ3 - yQ1)));
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        if (!d.hasSpec) ctx.setLineDash([4, 2]);
        ctx.strokeRect(midX - boxW / 2, Math.min(yQ1, yQ3), boxW, Math.max(1, Math.abs(yQ3 - yQ1)));
        ctx.setLineDash([]);

        ctx.strokeStyle = theme.text;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(midX - boxW / 2, yMedian); ctx.lineTo(midX + boxW / 2, yMedian);
        ctx.stroke();
        ctx.lineWidth = 1;

        // Ppk above each column, in that column's own verdict colour. This is
        // the number the chart is sorted by and the number its colours encode
        // — leaving it hoverable-only meant the reader could see that one box
        // was worse than another but never by how much, or against what
        // threshold. An unspec'd column has no Ppk to show and says so.
        ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = isLimited(d) ? color : theme.textMuted;
        ctx.fillText(isLimited(d) ? fmtIndex(d.ppk) : '—', midX, plotTop - 8);

        // Under the box, the dies outside its limits: ▽ below the low limit, △ above the high one, as the map marks them.
        // The total alone when both do not fit the column.
        if (isLimited(d) && ((d.below ?? 0) + (d.above ?? 0)) > 0) {
          const both = [d.below ? `▽${d.below}` : '', d.above ? `△${d.above}` : ''].filter(Boolean).join(' ');
          const text = ctx.measureText(both).width <= cs - 2 ? both : String((d.below ?? 0) + (d.above ?? 0));
          ctx.fillStyle = theme.text;
          ctx.textBaseline = 'top';
          ctx.fillText(text, midX, plotBottom + 3);
        }
        // Truncate the NAME, then place the marker in front of it — so a long
        // name can never eat the one glyph that says this was not measured.
        const lbl = d.label.length > 12 ? `${d.label.slice(0, 11)}…` : d.label;
        ctx.save();
        ctx.translate(midX, plotBottom + 20);
        ctx.rotate(-Math.PI / 4);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
        // The marker goes in front of the name, as on every other surface.
        // These labels are right-aligned at each column, so names end on one
        // diagonal and the marker sits just before wherever each name starts.
        ctx.fillStyle = theme.textMuted;
        ctx.fillText(lbl, 0, 0);
        if (d.derived) {
          ctx.fillStyle = theme.text;
          ctx.fillText(`${DERIVED_MARK} `, -ctx.measureText(lbl).width, 0);
        }
        ctx.restore();
      });
      ctx.restore();

      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(CAP_AXIS_W, plotTop, plotW, plotH);

      drawNormalisedAxis(ctx, theme, plotTop, plotH, plotW);
    }

    function colAt(e: MouseEvent): number {
      const rect = canvas.getBoundingClientRect();
      const availW = body.clientWidth;
      const cs = colSize(availW - CAP_AXIS_W);
      const ox = (e.clientX - rect.left) * (canvas.width / chartDpr(canvas) / rect.width) - CAP_AXIS_W;
      if (ox < 0) return -1;
      const col = Math.floor((ox + colScroll) / cs);
      return col >= 0 && col < n ? col : -1;
    }

    canvas.addEventListener('mousemove', e => {
      const col = colAt(e);
      if (col !== hovered) { hovered = col; drawChart(); }
      if (col === -1) { tooltip.style.display = 'none'; return; }
      const d = rows[col];
      // fmt(v, unit) applies proper SI-prefix scaling (e.g. "33.3 pA") —
      // a naive .toFixed(2) collapses pA/nA-scale measurements to "0.00",
      // which reads as "no signal" rather than a real small value.
      const fv = (v: number) => escHtml(fmt(v, d.unit));
      // The tooltip has room for words, so it says it rather than relying on
      // the glyph, and shows the expression — "where did this number come
      // from" is the actual question a derived test raises, and the answer is
      // the author's own text, matchable against their test program.
      const derivedNote = d.derived
        ? `<em>${DERIVED_MARK} ${escHtml(DERIVED_KEY)}</em>`
          + (d.expression ? `<br><code>${escHtml(d.expression)}</code>` : '')
          + '<br>'
        : '';
      tooltip.innerHTML = `<strong>${escHtml(d.label)}</strong> (n=${d.n}${d.excluded ? `, ${d.excluded.count} outside ${limitSetName(d.excluded.limitSet)} excluded` : ''})<br>${derivedNote}`
        + (d.hasSpec
          ? `${limitNames(d.limitBasis).lo} ${fv(d.lsl!)} · ${limitNames(d.limitBasis).hi} ${fv(d.usl!)}<br>`
            + `mean ${fv(d.mean)}<br>`
            + `Cp ${fmtIndex(d.cp)} · Cpk ${fmtIndex(d.cpk)}<br>`
            + `Pp ${fmtIndex(d.pp)} · Ppk ${fmtIndex(d.ppk)}`
            + (d.below !== undefined ? `<br>${d.below.toLocaleString('en-GB')} below ${limitNames(d.limitBasis).lo} · ${(d.above ?? 0).toLocaleString('en-GB')} above ${limitNames(d.limitBasis).hi}` : '')
          : d.oneSided
          ? (d.oneSided === 'low' ? `${limitNames(d.limitBasis).lo} ${fv(d.lsl!)}` : `${limitNames(d.limitBasis).hi} ${fv(d.usl!)}`) + ' (one limit)<br>'
            + `mean ${fv(d.mean)}<br>`
            + `Cpk ${fmtIndex(d.cpk)} · Ppk ${fmtIndex(d.ppk)}<br>`
            + (d.oneSided === 'low' ? `${(d.below ?? 0).toLocaleString('en-GB')} below it` : `${(d.above ?? 0).toLocaleString('en-GB')} above it`)
          : `<em>No limits, so no Ppk</em><br>`
            + `mean ${fv(d.mean)} · stddev ${fv(d.stdOverall)}`)
        + (onSelectTest ? '<br><em>click to view in boxplot</em>' : '');
      tooltip.style.display = 'block';
      positionChartTooltip(tooltip, card, e.clientX, e.clientY);
      canvas.style.cursor = onSelectTest ? 'pointer' : 'default';
    });
    canvas.addEventListener('mouseleave', () => { if (hovered !== -1) { hovered = -1; drawChart(); } tooltip.style.display = 'none'; });
    canvas.addEventListener('click', e => {
      if (!onSelectTest) return;
      const col = colAt(e);
      if (col === -1) return;
      onSelectTest(rows[col].testNumber);
    });

    return drawChart;
  }

  function rebuild(): void {
    const data = buildCapabilityData(currentItems(), testDefs);
    const totalTestable = testDefs.filter(d => d.testNumber !== undefined).length;
    const unspecCount = data.filter(d => !isLimited(d)).length;
    const oneSidedCount = data.filter(d => d.oneSided).length;
    const lostValues = data.reduce((n, d) => n + (d.excluded?.count ?? 0), 0);
    const lostSet = data.find(d => d.excluded)?.excluded?.limitSet;
    renderCaption(data.length, unspecCount, oneSidedCount, totalTestable, data.filter(d => d.derived).length, sharedBasis(data),
      lostValues > 0 && lostSet ? { total: lostValues, limitSet: lostSet } : undefined);
    draw = buildView(data);
    draw();
  }

  const resizeHandle = observeDrawing(card, () => draw());
  rebuild();
  onRepaint(card, () => { dc = options.readerColors?.dataColors; rebuild(); });
  return {
    card, hasData,
    setTest: (testNumber: number) => {
      if (selectedTest === testNumber) return;
      selectedTest = testNumber;
      // `drawChart` is reassigned per rebuild; call through the live binding.
      draw();
    },
    destroy: () => resizeHandle.disconnect(),
  };
}
