// Correlation matrix panel — Pearson r for every parametric test pair, drawn
// as colour-graduated cells. Clicking a non-diagonal cell calls
// `onSelectPair` so the scatter panel can update its X/Y in place. Ported
// from tsmap's charts/correlation.ts.
//
// Grouping is the Insights tab's "Show:" scope, not this panel's: it draws the
// population it is given, and warns (Simpson's paradox) when that population
// mixes the values of a wafer field.
//
// Deliberate simplification vs. tsmap's exact shape: tsmap's `filter`
// callback and `initialLimit`/`onLimitChange` exist because `main.ts` owns
// cross-panel caching; this panel computes `buildCorrelationMatrix`/
// `filterCorrelationMatrix`/`mixedFieldLabels` (for the Simpson's-paradox
// warning) itself from `items`/`groups`, and owns its own matrix-size state
// internally — same end-user behavior, one fewer indirection.

import { buildCoFailureMatrix } from '../../stats/coFailure.js';
import { buildCorrelationMatrix, demeanWithinGroups, groupMeans, filterCorrelationMatrix, correlationSampleNote, type CorrelationMatrix, type CorrelationTestInfo } from '../../stats/correlation.js';
import { maxOf, shortenDistinct } from '../../core/utils.js';
import { parseCssColor } from '../../renderer/colorMap.js';
import { signedEnds } from './palette.js';
import type { ReaderColors } from './divergingScale.js';
import { mixedFieldLabels, mixedFieldsWarning, type FacetItem, type FacetCuration } from '../../stats/facets.js';
import type { Die } from '../../core/dies.js';
import type { TestDef } from '../../renderer/buildWaferMap.js';
import { wireControlHover, wireTooltip, controlStyle, SPACE, RADIUS, fontPx, FONT, CLR, type SaveTextHandler } from '../toolbar.js';
import { exportCsv } from '../tableExport.js';
import { attachChartTip, cardShell, onRepaint, makeSegmented, setChartGrow, isExpandedCard, bodyRoom, observeDrawing, makeTooltip, positionChartTooltip, makeWaferSelect, renderEmptyState, resolveChartCanvasColors, type SaveImageHandler, prepareCanvas, chartDpr } from './chartShell.js';
import { escHtml } from '../../core/utils.js';
import { unmarkedLabel, derivedCsvCell, DERIVED_CSV_HEADER, DERIVED_MARK, DERIVED_KEY } from '../../renderer/testLabel.js';
import { cardAbout, cardKindId } from './cardAbout.js';

const MATRIX_LIMIT_MIN = 5;
const MATRIX_LIMIT_MAX = 100;
const MATRIX_LIMIT_DEFAULT = 20;

type CorrelationItem = FacetItem & { dies?: Die[]; label?: string };

export interface CorrelationPanelOptions {
  /** Host hook for the Export CSV button — see `saveTextFile` (toolbar.ts).
   *  Omit and no button is offered. */
  onSaveText?: SaveTextHandler;
  title?: string;
  items: CorrelationItem[];
  testDefs: TestDef[];
  onSaveImage?: SaveImageHandler;
  /** The reader's colours: the panel draws from their data colour scheme. */
  readerColors?: ReaderColors;
  /**
   * Grouping is NOT this panel's concern — the Insights tab owns one "Show:"
   * scope for every view and hands each panel the population it names. This
   * previously took a `groups` list and silently restricted to `groups[0]`,
   * with no way back to the pooled matrix.
   */
  /** Clicking a non-diagonal cell calls this — the Analysis tab wires it to drive the scatter panel's X/Y in place. */
  onSelectPair?: (xTestNumber: number, yTestNumber: number) => void;
  /** The host's wafer attributes (`attributes` on the render options), so the mixed-fields warning names each field as the rest of Insights does. */
  attributes?: Record<string, FacetCuration>;
  /** Document to build this panel's DOM into. Default `document` — pass the
   *  host's own `ownerDocument` when the container might live in a
   *  different document (e.g. a gallery card detached into its own popup
   *  window). */
  ownerDocument?: Document;
}

export interface CorrelationPanelHandle {
  card: HTMLElement;
  destroy: () => void;
}


/**
 * Black or white, whichever reads better ON the given fill.
 *
 * The in-cell r values previously picked their colour from |r| alone
 * (`|r| > 0.6 ? theme.bg : theme.text`). That was tuned against a light
 * background, where a strong cell is saturated and `theme.bg` is white. Invert
 * the theme and the same rule puts near-black text on a mid-saturation blue,
 * because it was reasoning about correlation strength rather than about the
 * colour actually under the text. Measuring the fill works in both themes and
 * needs no threshold — the same approach the wafer map already uses for its
 * out-of-spec markers, which are drawn per die against each die's own fill.
 *
 * Rec. 601 luma: cheap, and adequate for a black-or-white decision.
 */
function textOn(fill: string): string {
  const rgb = parseCssColor(fill);
  if (!rgb) return '#000';
  const luma = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
  return luma > 140 ? '#111' : '#fff';
}

// Interpolate a colour string toward a background RGB by factor t (0=bg, 1=colour).
function blendTowardBg(colour: string, bg: [number, number, number], t: number): string {
  const fg = parseCssColor(colour);
  if (!fg) return colour;
  const R = Math.round(bg[0] + (fg[0] - bg[0]) * t);
  const G = Math.round(bg[1] + (fg[1] - bg[1]) * t);
  const B = Math.round(bg[2] + (fg[2] - bg[2]) * t);
  return `rgb(${R},${G},${B})`;
}

export function renderCorrelationPanel(options: CorrelationPanelOptions): CorrelationPanelHandle {
  // Cells use the fixed sign-aware correlation hues (palette.ts).
  const { title = 'Test correlation matrix', items, testDefs, onSaveImage, onSelectPair } = options;
  let ends = signedEnds(options.readerColors?.dataColors);
  let CORRELATION_NEGATIVE = ends.low, CORRELATION_POSITIVE = ends.high;
  const { card, body, controlsRow, setPngDecor, setAbout, setCardId } = cardShell(title, onSaveImage, options.ownerDocument);
  setCardId(cardKindId('correlation'));
  setAbout(cardAbout('correlation'));
  // The sign scale is page markup under the matrix; a saved image gets it as a colour bar so the hues can be read.
  setPngDecor(() => {
    const bg = parseCssColor(card.ownerDocument.defaultView?.getComputedStyle(card).backgroundColor ?? '') ?? [255, 255, 255];
    return { colorbar: { label: 'Pearson r', lo: '−1', hi: '+1', color: (t: number) => blendTowardBg(t < 0.5 ? CORRELATION_NEGATIVE : CORRELATION_POSITIVE, bg as [number, number, number], Math.abs(2 * t - 1)) } };
  });
  setChartGrow(card, 'square');

  body.style.overflowX = 'auto';
  // Size to the matrix's own content instead of stretching to the grid
  // row's tallest neighbour (the scatter panel) — a 3×3 matrix in a
  // scatter-height card is mostly dead space (same opt-out boxplot uses).
  card.style.alignSelf = 'start';

  let limit = MATRIX_LIMIT_DEFAULT;
  // Defaults to pooling every wafer
  // (matching today's behavior); narrowing to one wafer also resolves the
  // Simpson's-paradox warning below, since a single wafer can't be "mixed".
  let activeWaferIndex: number | null = null;

  const matrixLimitLabel = card.ownerDocument.createElement('label');
  matrixLimitLabel.textContent = 'Max tests:';
  wireTooltip(matrixLimitLabel, `The most tests the matrix shows, from ${MATRIX_LIMIT_MIN} to ${MATRIX_LIMIT_MAX}`);

  Object.assign(matrixLimitLabel.style, { color: CLR.label, fontSize: FONT.body, display: 'flex', alignItems: 'center', gap: SPACE.xs } as Partial<CSSStyleDeclaration>);
  const matrixLimitInput = card.ownerDocument.createElement('input');
  matrixLimitInput.type = 'number';
  matrixLimitInput.min = String(MATRIX_LIMIT_MIN);
  matrixLimitInput.max = String(MATRIX_LIMIT_MAX);
  matrixLimitInput.value = String(limit);
  Object.assign(matrixLimitInput.style, { width: '52px', boxSizing: 'border-box', fontSize: FONT.body, padding: `${SPACE.xxs} ${SPACE.xs}`, background: CLR.menuBg, color: CLR.value, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control } as Partial<CSSStyleDeclaration>);
  matrixLimitInput.addEventListener('change', () => {
    const v = Math.max(MATRIX_LIMIT_MIN, Math.min(MATRIX_LIMIT_MAX, parseInt(matrixLimitInput.value, 10) || MATRIX_LIMIT_DEFAULT));
    matrixLimitInput.value = String(v);
    if (v !== limit) { limit = v; rebuild(); }
  });
  matrixLimitLabel.appendChild(matrixLimitInput);
  controlsRow.appendChild(matrixLimitLabel);

  // No group control of its own. This panel used to carry a
  // restrict-to-one-group dropdown defaulting to `groups[0]` — so grouping a
  // six-lot load silently reduced the matrix to one lot, with no "all groups"
  // option to return to and nothing on the card saying which lot it was. The
  // Insights tab now owns one "Show:" scope for every view, and a narrowed
  // population arrives here with `groups` already undefined.
  if (items.length > 1) {
    controlsRow.appendChild(makeWaferSelect(items, activeWaferIndex, i => { activeWaferIndex = i; rebuild(); }, { ownerDocument: card.ownerDocument }));
  }

  // How the dies are correlated. Within wafers (each wafer's means taken off) is the die-to-die relationship: on a lot of
  // process splits the pooled matrix mostly measures the splits, which move the tests together or apart. Between wafers is
  // the wafers' means; all dies pooled is both at once.
  let mode: 'within' | 'between' | 'pooled' = 'within';
  /** The mode the matrix on screen was built in (one wafer picked is always pooled). */
  let shownMode: 'within' | 'between' | 'pooled' = 'within';
  // What the matrix compares: the tests' values (Pearson r), or which dies they fail on (the share of the dies failing either
  // that fail both). Offered when two tests have limits to fail by.
  let fails = false;
  if (testDefs.filter(d => d.limitLow !== undefined || d.limitHigh !== undefined).length >= 2) {
    const kind = makeSegmented(
      [['values', 'Values', 'How the tests’ values move together (Pearson r)'], ['fails', 'Fails together', 'Which tests fail on the same dies: the share of the dies failing either of two tests that fail both']],
      'values', v => { fails = v === 'fails'; rebuild(); }, card.ownerDocument);
    kind.dataset.wmapCorrelationKind = '1';
    controlsRow.appendChild(kind);
  }
  if (items.length >= 2) {
    const seg = makeSegmented(
      [['within', 'Within wafers', 'Die to die, once each wafer’s mean is taken off every test: a difference between wafers or splits is not read as a relationship between tests'],
       // A correlation of four points or fewer says little: between wafers needs five.
       ...(items.length >= 5 ? [['between', 'Between wafers', 'One point per wafer, its mean of each test: whether a wafer high on one test is high on another']] as Array<[string, string, string]> : []),
       ['pooled', 'All dies together', 'Every die as it is: the relationship within wafers and the difference between them together']],
      'within', v => { mode = v as typeof mode; rebuild(); }, card.ownerDocument);
    seg.dataset.wmapCorrelationMode = '1';
    controlsRow.appendChild(seg);
  }

  function currentItems(): CorrelationItem[] {
    if (activeWaferIndex !== null) return items[activeWaferIndex] ? [items[activeWaferIndex]] : [];
    return items;
  }

  // Export CSV — the one Insights panel that gets one.
  //
  // Not every panel should: boxplot and trend would re-export per-wafer
  // mean/σ/quartiles, which the Overview's test-values CSV already carries, and a
  // second button for the same numbers is chrome without information. The
  // correlation matrix is the exception — it is computed here, it is matrix-shaped
  // (awkward to lift out of rendered HTML), and it is deliberately absent from the
  // summary report, whose length a 250-test matrix would wreck.
  if (options.onSaveText) {
    const exportBtn = card.ownerDocument.createElement('button');
    exportBtn.type = 'button';
    exportBtn.textContent = 'Correlation CSV';
    wireTooltip(exportBtn, 'Save the correlation coefficients as a CSV file, one row per pair of tests');
    Object.assign(exportBtn.style, {
      ...controlStyle('outlined'), color: CLR.text,
    } as Partial<CSSStyleDeclaration>);
  wireControlHover(exportBtn);
    exportBtn.addEventListener('click', () => {
      // Long form (one row per pair), not the square grid: a grid needs the reader
      // to reconstruct which half is which and repeats every value twice, while
      // one row per pair sorts and filters in a spreadsheet directly. `n` rides
      // along per row because it varies by pair when tests have different coverage,
      // and an r without its n is not interpretable.
      const m = lastMatrix;
      if (!m) return;
      // A CSV has no key to explain a glyph, so a derived test is stated as data
      // — a "derived from" column per side, present only when one is derived.
      const anyDerived = m.tests.some(t => t.derived);
      type Pair = { x: (typeof m.tests)[number]; y: (typeof m.tests)[number]; r: number | null; n: number };
      const pairs: Pair[] = [];
      for (let yi = 0; yi < m.tests.length; yi++) {
        for (let xi = yi + 1; xi < m.tests.length; xi++) {
          const cell = m.cells.find(c => c.xIndex === xi && c.yIndex === yi);
          if (cell) pairs.push({ x: m.tests[xi], y: m.tests[yi], r: cell.r, n: cell.n });
        }
      }
      exportCsv<Pair>([
        { header: 'Test X', get: p => unmarkedLabel(p.x.label) },
        { header: 'Test X number', get: p => p.x.testNumber },
        { header: 'Test Y', get: p => unmarkedLabel(p.y.label) },
        { header: 'Test Y number', get: p => p.y.testNumber },
        { header: fails ? 'Share failing both' : 'r', get: p => p.r === null ? '' : p.r.toFixed(6) },
        { header: fails ? 'Dies failing either' : 'n', get: p => p.n },
        ...(anyDerived ? [
          { header: `Test X ${DERIVED_CSV_HEADER.toLowerCase()}`, get: (p: Pair) => derivedCsvCell(p.x) },
          { header: `Test Y ${DERIVED_CSV_HEADER.toLowerCase()}`, get: (p: Pair) => derivedCsvCell(p.y) },
        ] : []),
      ], pairs, 'test-correlation.csv', options.onSaveText);
    });
    controlsRow.appendChild(exportBtn);
  }

  const hintRow = card.ownerDocument.createElement('div');
  Object.assign(hintRow.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xs, marginBottom: SPACE.sm } as Partial<CSSStyleDeclaration>);
  card.insertBefore(hintRow, body);

  const tooltip = makeTooltip(card);
  attachChartTip(matrixLimitLabel, 'Cap on how many tests the matrix includes (strongest correlations kept first)');

  let draw: () => void = () => {};

  function renderSummary(strongPairs: number, moderatePairs: number, uncertainPairs: number, hiddenWeakPairs: number, strongestPair: { xLabel: string; yLabel: string; r: number } | null, mixedFields: string[], pairN: number | null, sampled: Pick<CorrelationMatrix, 'sample' | 'testSample'>, anyDerived: boolean): void {
    hintRow.innerHTML = '';

    // A sampled matrix must say so where the reader cannot miss it. Above
    // ~25k dies the matrix is computed from an even spread rather than every die
    // (see CORRELATION_DIE_BUDGET), and above 300 tests from a selection of the
    // tests (CORRELATION_TEST_BUDGET) — sound, but an unlabelled one is a number
    // the reader takes for the whole population.
    const sampleNote = correlationSampleNote(sampled);
    if (sampleNote) {
      const note = card.ownerDocument.createElement('div');
      note.dataset.wmapCaption = '1';
      note.textContent = sampled.sample
        ? `${sampleNote} — r is an estimate, not the whole population.`
        : `${sampleNote}.`;
      Object.assign(note.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
      hintRow.appendChild(note);
    }

    if (mixedFields.length > 0) {
      const warn = card.ownerDocument.createElement('div');
      warn.dataset.wmapCaption = '1';
      warn.textContent = `⚠ ${mixedFieldsWarning(mixedFields, 'correlation')} Choose Within wafers to take the wafers’ differences out.`;
      Object.assign(warn.style, { color: CLR.warnText, background: CLR.warnBg, border: `1px solid ${CLR.warnBorder}`, borderRadius: RADIUS.control, padding: `${SPACE.xs} ${SPACE.md}`, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
      hintRow.appendChild(warn);
    }

    // One-line key with an inline colour scale — the sign hues were
    // previously unexplained anywhere on the card.
    const hint = card.ownerDocument.createElement('span');
    Object.assign(hint.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.sm, color: CLR.label, fontSize: FONT.body, flexWrap: 'wrap' } as Partial<CSSStyleDeclaration>);
    const hintText = card.ownerDocument.createElement('span');
    hintText.dataset.wmapCaption = '1';
    // Population stated up front: the summary line below counts "strong pairs"
    // by |r|, and |r| over 6 dies is not the same claim as over 6,000.
    // `n` is the median across displayed pairs because tests can have different
    // coverage — a single number would otherwise silently be one pair's.
    // The derived-test key rides on this line whenever a marked name is on the
    // matrix — a glyph with no key reads as a rendering artefact.
    hintText.textContent = fails
      ? `Share of the dies failing either that fail both${pairN !== null ? ` · ${pairN.toLocaleString()} failing dies per pair (median)` : ''} · click a cell to view that pair in scatter ·`
      : (pairN !== null
      ? `Pearson r${shownMode === 'within' ? ' within wafers' : shownMode === 'between' ? ' of wafer means' : ''} · n ≈ ${pairN.toLocaleString()} ${shownMode === 'between' ? 'wafers' : 'dies'} per pair · click a cell to view that pair in scatter ·`
      : 'Pearson r · click a cell to view that pair in scatter ·')
      + (anyDerived ? ` ${DERIVED_MARK} ${DERIVED_KEY} ·` : '');
    hint.appendChild(hintText);
    const scaleWrap = card.ownerDocument.createElement('span');
    Object.assign(scaleWrap.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.xs } as Partial<CSSStyleDeclaration>);
    const lo = card.ownerDocument.createElement('span'); lo.textContent = fails ? '0' : '−1';
    const bar = card.ownerDocument.createElement('span');
    Object.assign(bar.style, {
      display: 'inline-block', width: '64px', height: '8px', borderRadius: RADIUS.control,
      border: `1px solid ${CLR.menuBorder}`,
      background: fails ? `linear-gradient(to right, ${CLR.menuBg}, ${CORRELATION_POSITIVE})` : `linear-gradient(to right, ${CORRELATION_NEGATIVE}, ${CLR.menuBg}, ${CORRELATION_POSITIVE})`,
    } as Partial<CSSStyleDeclaration>);
    const hi = card.ownerDocument.createElement('span'); hi.textContent = fails ? '1' : '+1';
    scaleWrap.append(lo, bar, hi);
    hint.appendChild(scaleWrap);
    hintRow.appendChild(hint);

    const summaryLine = card.ownerDocument.createElement('span');

    summaryLine.dataset.wmapCaption = '1';
    // Pairs strong or moderate by |r| that this many points often give by chance: counted apart, so they do not read as found.
    const tooFew = `${uncertainPairs} more pair${uncertainPairs !== 1 ? 's' : ''} with |r| ≥ 0.4 could be chance: too few ${shownMode === 'between' ? 'wafers' : 'dies'} to tell`;
    Object.assign(summaryLine.style, { color: CLR.value, fontSize: FONT.body, fontWeight: '500' } as Partial<CSSStyleDeclaration>);
    if (fails) {
      summaryLine.textContent = strongestPair && strongestPair.r > 0
        ? `Most shared failures: ${strongestPair.xLabel} ↔ ${strongestPair.yLabel} (${Math.round(100 * strongestPair.r)}% of the dies failing either fail both)`
        : 'No two tests fail on the same dies';
    } else if (strongPairs === 0 && moderatePairs === 0) {
      summaryLine.textContent = strongestPair
        ? `No significant correlations found — strongest pair: ${strongestPair.xLabel} ↔ ${strongestPair.yLabel} (r = ${strongestPair.r.toFixed(2)})`
        : 'No significant correlations found';
      if (uncertainPairs > 0) summaryLine.textContent += ` · ${tooFew}`;
    } else {
      const parts: string[] = [];
      if (strongPairs > 0) parts.push(`${strongPairs} strong (|r| ≥ 0.7)`);
      if (moderatePairs > 0) parts.push(`${moderatePairs} moderate (0.4–0.7)`);
      const total = strongPairs + moderatePairs;
      let text = parts.join(', ') + ` pair${total !== 1 ? 's' : ''} found`;
      if (uncertainPairs > 0) text += ` · ${tooFew}`;
      if (hiddenWeakPairs > 0) text += ` · ${hiddenWeakPairs} weak pair${hiddenWeakPairs !== 1 ? 's' : ''} not shown`;
      summaryLine.textContent = text;
    }
    hintRow.appendChild(summaryLine);
  }

  function buildMatrixView(matrix: CorrelationMatrix): () => void {
    body.innerHTML = '';

    if (matrix.tests.length < 2) {
      renderEmptyState(body, 'Need at least two parametric tests for a correlation matrix.');
      return () => {};
    }

    const canvas = card.ownerDocument.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.cursor = 'default';
    body.appendChild(canvas);

    const n = matrix.tests.length;

    const shortLabel = (t: CorrelationTestInfo) => t.label.split(' (#')[0];
    // Cut to fit, but never so that two tests read the same.
    const rowNames = shortenDistinct(matrix.tests.map(shortLabel), 14);
    const headerNames = shortenDistinct(matrix.tests.map(shortLabel), 10);
    const LABEL_W = maxOf(rowNames.map(l => l.length)) * 6.5 + 8;
    const LABEL_H = Math.round(Math.max(10, maxOf(headerNames.map(l => l.length))) * 6.5 * Math.sin(Math.PI / 4)) + 14;

    const MIN_CELL = 14;
    // Cell size at or above which the r value is printed inside the cell.
    const R_LABEL_MIN_CELL = 28;
    // Upper bound on cell growth. This was 26 — one pixel below
    // R_LABEL_MIN_CELL — so `cs` could never reach the threshold and the
    // in-cell r values below were unreachable code: the matrix rendered
    // colour-only at every size, in a card it left mostly empty, while the
    // caption told the reader how many strong pairs existed without letting
    // them see which. Kept deliberately above the label threshold, and the two
    // constants are named so the relationship survives future tuning.
    const PREF_CELL = 44;

    let selectedXi = -1;
    let selectedYi = -1;

    // Expanded, a cell grows to what the shorter side allows — up to this, so
    // three tests do not become three giant tiles.
    const EXPANDED_MAX_CELL = 96;

    function cellSize(availW: number): number {
      const plotW = Math.max(0, availW - LABEL_W);
      const byWidth = Math.floor(plotW / n);
      if (!isExpandedCard(card)) return Math.max(MIN_CELL, Math.min(PREF_CELL, byWidth));
      const byHeight = Math.floor((bodyRoom(card, body, canvas) - LABEL_H - 4) / n);
      return Math.max(MIN_CELL, Math.min(EXPANDED_MAX_CELL, byWidth, byHeight));
    }

    const cellsByRow = new Map<number, typeof matrix.cells>();
    for (const cell of matrix.cells) {
      let row = cellsByRow.get(cell.yIndex);
      if (!row) { row = []; cellsByRow.set(cell.yIndex, row); }
      row.push(cell);
    }

    function drawMatrix() {
      const theme = resolveChartCanvasColors(card);
      const bgRgb: [number, number, number] = parseCssColor(theme.bg) ?? [255, 255, 255];

      // body's own width, not card's — see capability.ts's identical fix.
      const availW = body.clientWidth;
      const cs = cellSize(availW);
      const plotW = cs * n;
      const totalH = LABEL_H + cs * n + 4;
      // The last slanted name runs past its column: into the room beside the matrix, where there is any.
      const totalW = Math.max(LABEL_W + plotW, Math.min(availW, LABEL_W + plotW + LABEL_H - cs / 2));

      const prep = prepareCanvas(canvas, card, totalW, totalH);
      if (!prep) return;
      const { ctx } = prep;

      ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
      ctx.fillStyle = theme.text;
      matrix.tests.forEach((t, xi) => {
        const cx = LABEL_W + xi * cs + cs / 2;
        ctx.save();
        ctx.translate(cx, LABEL_H - 4);
        ctx.rotate(-Math.PI / 4);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = xi === selectedXi ? theme.text : theme.textMuted;
        ctx.fillText(headerNames[xi], 0, 0);
        ctx.restore();
      });

      matrix.tests.forEach((t, yi) => {
        const cy = LABEL_H + yi * cs;
        const midY = cy + cs / 2;

        ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = yi === selectedYi ? theme.text : theme.textMuted;
        ctx.fillText(rowNames[yi], LABEL_W - 4, midY);

        (cellsByRow.get(yi) ?? []).forEach(cell => {
          const xi = cell.xIndex;
          const cx = LABEL_W + xi * cs;
          const isSelected = xi === selectedXi && yi === selectedYi;
          const isDiag = xi === yi;
          const r = cell.r;

          if (r === null) {
            ctx.fillStyle = theme.border;
            ctx.globalAlpha = 0.4;
            ctx.fillRect(cx + 1, cy + 1, cs - 2, cs - 2);
            ctx.globalAlpha = 1;
            return;
          }

          let cellFill = theme.bgHover;
          if (isDiag) {
            ctx.fillStyle = theme.bgHover;
          } else {
            // Sign carried by hue (vermillion = positive, blue = negative, as every
            // signed scale: palette.ts), magnitude by intensity, so r = −0.9 and
            // r = +0.9 draw differently.
            cellFill = blendTowardBg(r >= 0 ? CORRELATION_POSITIVE : CORRELATION_NEGATIVE, bgRgb, Math.abs(r));
            ctx.fillStyle = cellFill;
          }
          ctx.fillRect(cx + 1, cy + 1, cs - 2, cs - 2);

          if (cs >= R_LABEL_MIN_CELL && !isDiag) {
            ctx.font = `${Math.min(10, cs * 0.35)}px system-ui, sans-serif`;
            ctx.fillStyle = textOn(cellFill);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(r.toFixed(2), cx + cs / 2, cy + cs / 2);
          }

          if (isSelected) {
            ctx.strokeStyle = theme.text;
            ctx.lineWidth = 2;
            ctx.strokeRect(cx + 1, cy + 1, cs - 2, cs - 2);
            ctx.lineWidth = 1;
          }
        });
      });

      ctx.strokeStyle = theme.bg;
      ctx.lineWidth = 1;
      for (let i = 0; i <= n; i++) {
        const x = LABEL_W + i * cs;
        ctx.beginPath(); ctx.moveTo(x, LABEL_H); ctx.lineTo(x, LABEL_H + n * cs); ctx.stroke();
        const y = LABEL_H + i * cs;
        ctx.beginPath(); ctx.moveTo(LABEL_W, y); ctx.lineTo(LABEL_W + n * cs, y); ctx.stroke();
      }
    }

    function cellAt(e: MouseEvent) {
      const rect = canvas.getBoundingClientRect();
      const availW = body.clientWidth;
      const cs = cellSize(availW);
      const ox = (e.clientX - rect.left) * (canvas.width / chartDpr(canvas) / rect.width);
      const oy = (e.clientY - rect.top) * (canvas.height / chartDpr(canvas) / rect.height);
      const xi = Math.floor((ox - LABEL_W) / cs);
      const yi = Math.floor((oy - LABEL_H) / cs);
      return (xi >= 0 && xi < n && yi >= 0 && yi < n) ? { xi, yi } : null;
    }

    canvas.addEventListener('mousemove', e => {
      const hit = cellAt(e);
      if (!hit) { tooltip.style.display = 'none'; canvas.style.cursor = 'default'; return; }
      const { xi, yi } = hit;
      const isDiag = xi === yi;
      canvas.style.cursor = isDiag || !onSelectPair ? 'default' : 'pointer';
      const cell = matrix.cells.find(c => c.xIndex === xi && c.yIndex === yi);
      const xLabel = matrix.tests[xi].label;
      const yLabel = matrix.tests[yi].label;
      if (isDiag) {
        tooltip.innerHTML = `<strong>${escHtml(xLabel)}</strong>`;
      } else if (cell?.r !== null && cell?.r !== undefined) {
        tooltip.innerHTML = `<strong>${escHtml(shortLabel(matrix.tests[yi]))}</strong> (#${matrix.tests[yi].testNumber}) vs <strong>${escHtml(shortLabel(matrix.tests[xi]))}</strong> (#${matrix.tests[xi].testNumber})<br>${fails ? `${(100 * cell.r).toFixed(0)}% of the dies failing either fail both · ${cell.n.toLocaleString()} fail either` : `r = ${cell.r.toFixed(4)} · n = ${cell.n.toLocaleString()}`}${onSelectPair ? '<br><em>click to view in scatter</em>' : ''}`;
      } else {
        tooltip.innerHTML = `${escHtml(`${yLabel} vs ${xLabel}`)}<br><em>insufficient data</em>`;
      }
      tooltip.style.display = 'block';
      positionChartTooltip(tooltip, card, e.clientX, e.clientY);
    });
    canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });

    canvas.addEventListener('click', e => {
      const hit = cellAt(e);
      if (!hit || !onSelectPair) return;
      const { xi, yi } = hit;
      if (xi === yi) return;
      selectedXi = xi;
      selectedYi = yi;
      drawMatrix();
      onSelectPair(matrix.tests[xi].testNumber, matrix.tests[yi].testNumber);
    });

    return drawMatrix;
  }

  // Held for the CSV export, which must emit exactly what is on screen — the
  // TRIMMED matrix (see filterCorrelationMatrix), not the full one, so the file
  // and the card can never disagree about which tests were included.
  let lastMatrix: CorrelationMatrix | null = null;

  let paintMatrix: (() => void) | undefined;
  function rebuild(): void {
    const scopedItems = currentItems();
    // One wafer picked is within that wafer whatever the mode: there is nothing to take off or to average over.
    const perWafer = !fails && activeWaferIndex === null && scopedItems.length >= 2 ? mode : 'pooled';
    const waferDies = scopedItems.map(it => it.dies ?? []);
    const dies = perWafer === 'within' ? demeanWithinGroups(waferDies, testDefs)
      : perWafer === 'between' ? groupMeans(waferDies, testDefs)
      : waferDies.flat();
    shownMode = perWafer;
    const fullMatrix = fails ? buildCoFailureMatrix(dies, testDefs) : buildCorrelationMatrix(dies, testDefs);
    const { matrix, strongPairs, moderatePairs, uncertainPairs, hiddenWeakPairs, strongestPair } = filterCorrelationMatrix(fullMatrix, { minTests: 6, maxTests: limit, correlated: !fails });
    // Within wafers, what mixes the wafers is what was taken out: no warning. Between wafers the points are wafers, so a
    // difference between lots or splits is exactly what the matrix measures, and the warning stays.
    const mixedFields = perWafer === 'within' || fails ? [] : mixedFieldLabels(scopedItems, { curation: options.attributes });
    // Median of the off-diagonal pair counts, not the die total: tests can have
    // different coverage, so no single n describes every cell. Median is the
    // honest one-number summary and the per-cell tooltip carries the exact value.
    const offDiag = matrix.cells.filter(c => c.xIndex !== c.yIndex).map(c => c.n).sort((a, b) => a - b);
    const pairN = offDiag.length ? offDiag[Math.floor(offDiag.length / 2)] : null;
    lastMatrix = matrix;
    // `fullMatrix`'s sample note, not `matrix`'s: filterCorrelationMatrix narrows
    // which tests are shown, and does not carry the sampling forward.
    // Kept, so a change of the reader's colours draws the same matrix again without working it out again.
    paintMatrix = () => {
      renderSummary(strongPairs, moderatePairs, uncertainPairs, hiddenWeakPairs, strongestPair, mixedFields, pairN, fullMatrix, matrix.tests.some(t => t.derived));
      draw = buildMatrixView(matrix);
      draw();
    };
    paintMatrix();
  }

  const resizeHandle = observeDrawing(card, () => draw());
  rebuild();
  onRepaint(card, () => {
    ends = signedEnds(options.readerColors?.dataColors);
    CORRELATION_NEGATIVE = ends.low; CORRELATION_POSITIVE = ends.high;
    paintMatrix?.();
  });
  return { card, destroy: () => resizeHandle.disconnect() };
}
