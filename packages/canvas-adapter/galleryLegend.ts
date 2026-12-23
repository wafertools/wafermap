/**
 * The gallery's lot legend: what each colour on the cards means over every wafer shown, how many dies it covers, and the
 * strip above the grid that draws it. The saved gallery image reads the same legend.
 */
import type { BinColors } from '../renderer/binColors.js';
import type { PlotMode } from '../renderer/buildView.js';
import { metadataValueColor, NO_DATA_FILL } from '../renderer/colorMap.js';
import { metadataCategoricalValue } from '../core/metadata.js';
import { diePassStatus, isYieldEligibleDie, type Die } from '../core/dies.js';
import { asList, compareNatural, toggleHighlight } from '../core/utils.js';
import { sortBinsForDisplay } from '../stats/binPareto.js';
import { prettyKey } from '../stats/facets.js';
import { PAT_MODE_FIELD, PAT_MODE_KEY } from './patMode.js';
import { BIN_LEGEND_MODES, CLR, FONT, MODE_LABELS, RADIUS, SPACE, TRACKING, wireTooltip } from './toolbar.js';
import type { CardViewOptions } from './renderWaferMap.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';

/**
 * A single stacked proportional bar — the population split at a glance.
 *
 * Chosen over one bar per bin because this legend is a horizontal strip: per-bin
 * bars would cost a row each and turn a two-line strip into a small chart, which
 * is the Insights bin pareto's job. One bar adds a single row and answers the
 * only question the strip is missing — "how is the population divided" — while
 * leaving the swatch order alone.
 *
 * Segments are ordered by descending count, so the bar reads as a pareto even
 * though the swatches above stay in bin order. Every segment gets a themed
 * tooltip; a segment too thin to see still carries its own, so a rare bin is
 * findable rather than merely present.
 */
/** Segments drawn individually before the tail is rolled into "Other". Past a
 *  dozen the bar stops being readable — every extra segment is a sliver — and
 *  the rolled-up tail says more than a row of invisible slices. Every bin still
 *  appears with its own count in the swatch rows above, so nothing is hidden. */
const SHARE_BAR_MAX_SEGMENTS = 12;

function buildShareBar(
  doc: Document,
  allSegments: Array<{ color: string; count: number; label: string }>,
  total: number,
): HTMLElement {
  // Caller sorts descending, so the tail is genuinely the smallest.
  let segments = allSegments;
  if (allSegments.length > SHARE_BAR_MAX_SEGMENTS) {
    const head = allSegments.slice(0, SHARE_BAR_MAX_SEGMENTS - 1);
    const tail = allSegments.slice(SHARE_BAR_MAX_SEGMENTS - 1);
    const tailCount = tail.reduce((sum, sg) => sum + sg.count, 0);
    segments = [...head, {
      // Neutral, so it can't be mistaken for a bin colour on the map.
      color: CLR.label,
      count: tailCount,
      label: `Other (${tail.length} bins)`,
    }];
  }
  const bar = doc.createElement('div');
  Object.assign(bar.style, {
    // A 1px gap marks where each segment ends. Segments sit in die-count order,
    // not palette order, so any two palette colours can end up side by side, and
    // at 8px tall the dark ones (black, indigo #332288, teal #225555, brown
    // #663333) run together without a divider, as do the pass greens. The
    // gap is transparent rather than a token-coloured border, so it is always
    // the strip's own ground in either theme. It adds to the 2px segment floor
    // below rather than eating into it, so a sliver bin stays visible.
    display: 'flex', columnGap: '1px', width: '100%', height: '8px', borderRadius: RADIUS.control,
    overflow: 'hidden', border: `1px solid ${CLR.menuBorder}`, boxSizing: 'border-box',
    marginTop: SPACE.xs, flexShrink: '0' } as Partial<CSSStyleDeclaration>);
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label',
    `Population split: ${segments.map(sg => `${sg.label} ${fmtLegendPercent((sg.count / total) * 100)}`).join(', ')}`);

  for (const seg of segments) {
    const pct = (seg.count / total) * 100;
    const cell = doc.createElement('div');
    Object.assign(cell.style, {
      // Proportional grow, NOT `flex: 0 0 <pct>%`. With a fixed percentage
      // basis the min-width below is additive on top of a basis already summing
      // to 100%, so a long tail of tiny segments overflows the bar and
      // `overflow: hidden` silently clips the rarest bins — the exact ones
      // worth seeing. Growing from a zero basis lets flexbox honour every
      // min-width and take the difference out of the largest segment instead.
      flex: `${pct} 1 0`,
      // A floor so a sub-pixel share stays visible and hoverable: a bin holding
      // three dies out of 200k is what someone scans a yield strip to find.
      minWidth: pct > 0 ? '2px' : '0',
      background: seg.color } as Partial<CSSStyleDeclaration>);
    wireTooltip(cell, `${seg.label} · ${seg.count.toLocaleString()} dies · ${fmtLegendPercent(pct)}`);
    bar.appendChild(cell);
  }
  return bar;
}

/**
 * Percentage for a legend row. Two decimals below 0.01% would be noise, but a
 * bin holding a handful of dies out of 100k must not read as "0.0%" — a rare
 * failure mode is exactly what someone scans this strip for — so anything
 * non-zero that would round to zero is shown as "<0.1%".
 */
export function fmtLegendPercent(pct: number): string {
  if (pct > 0 && pct < 0.1) return '<0.1%';
  return `${pct.toFixed(1)}%`;
}

export function yieldText(y: { passing: number; judged: number }): string {
  return `Yield ${fmtLegendPercent((y.passing / y.judged) * 100)}`;
}

export function yieldPopulationText(y: { passing: number; judged: number }): string {
  return `${y.passing.toLocaleString()} / ${y.judged.toLocaleString()} dies`;
}

/**
 * Tally dies per legend category across the visible cards.
 *
 * The population rule is NOT a local choice: `partial` and `edgeExcluded` dies
 * are painted as no-data/excluded grey rather than their bin colour
 * (buildView.ts's `EDGE_EXCLUDED_FILL`), so counting them would make this strip
 * disagree both with what is on the map and with the Summary panel, which
 * scopes bin counts to `isYieldEligibleDie`. It is the same rule buildView
 * already applies to its own per-card legend tallies, stated in one place there
 * and matched here.
 *
 * Deliberately recomputed from the visible items rather than read from
 * `lotStatsSummary`: the gallery can be showing a filtered subset of the
 * analysed lot, and a pooled precomputed total would then describe a
 * population that isn't on screen.
 */
function countLegendPopulation<K>(
  items: readonly WaferMapDisplayItem[],
  keyOf: (die: Die) => K | undefined,
  /**
   * When given, also counts the dies in this population that pass, each judged
   * by its OWN item's pass bins (`diePassStatus`, the rule yield uses) — so the
   * strip's yield shares the swatches' exact denominator.
   */
  passBinsOf?: (item: WaferMapDisplayItem) => readonly number[],
): { counts: Map<K, number>; total: number; pass: number } {
  const counts = new Map<K, number>();
  let total = 0, pass = 0;
  for (const item of items) {
    const passSet = passBinsOf ? new Set(passBinsOf(item)) : undefined;
    for (const die of item.dies) {
      if (!isYieldEligibleDie(die)) continue;
      const k = keyOf(die);
      if (k === undefined) continue;
      counts.set(k, (counts.get(k) ?? 0) + 1);
      total++;
      if (passSet && diePassStatus(die, passSet)) pass++;
    }
  }
  return { counts, total, pass };
}

/**
 * One clickable swatch+label row in the gallery's DOM legend strip — shared by the bin
 * (hardBin/softBin) and metadata legend branches in `rebuildLegend()` so the two can never
 * drift apart in markup/styling.
 */
function renderLegendSwatchRow(
  container: HTMLElement,
  opts: {
    color: string; label: string; isActive: boolean;
    /** `additive` is a Ctrl/Cmd click (or Ctrl/Cmd+Enter/Space): add or remove, not replace. */
    onClick: (additive: boolean) => void;
    /** Dies in this category, over the same population the map paints — see
     *  `countLegendPopulation`. Omitted only when there is genuinely nothing to
     *  count. */
    count?: number;
    /** Share of the legend population, 0–100. Shown beside the count. */
    percent?: number;
    /** Right-click, or the Menu key / Shift+F10, on the entry: where, and the element to anchor to. */
    onMenu?: (at: { x: number; y: number }, anchor: HTMLElement) => void;
    /** A tooltip for the entry: where its right-click menu changes the bin's colour, it says so. */
    hint?: string;
  },
): void {
  const entry = container.ownerDocument.createElement('div');
  Object.assign(entry.style, {
    display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer',
    userSelect: 'none', padding: `${SPACE.xxs} ${SPACE.xs}`, borderRadius: RADIUS.control });

  const swatch = container.ownerDocument.createElement('span');
  Object.assign(swatch.style, {
    display: 'inline-block', width: '13px', height: '13px', flexShrink: '0',
    background: opts.color,
    border: opts.isActive ? `2px solid ${CLR.iconActive}` : `1px solid ${CLR.menuBorder}`,
    borderRadius: RADIUS.control, boxSizing: 'border-box' });

  const lbl = container.ownerDocument.createElement('span');
  lbl.textContent = opts.label;
  Object.assign(lbl.style, {
    fontWeight: opts.isActive ? '700' : '400',
    color:      opts.isActive ? CLR.iconActive : CLR.text,
    whiteSpace: 'nowrap' });

  entry.appendChild(swatch);
  entry.appendChild(lbl);

  // Count and share. A per-card canvas legend already prints a count
  // (toCanvas.ts's LegendSwatch); this strip printed neither, so a gallery
  // shown without a Summary panel and without Insights — both optional, and
  // the panel only auto-mounts when the host supplies lotStatsSummary or a
  // wafer has findings — had NO surface anywhere stating the population split.
  // The share is this strip's own addition: a card legend identifies colours on
  // one wafer, where a percentage means little, while the lot strip's job is
  // precisely "how is the population divided".
  if (opts.count !== undefined) {
    const countEl = container.ownerDocument.createElement('span');
    countEl.textContent = opts.count.toLocaleString();
    Object.assign(countEl.style, {
      color: opts.isActive ? CLR.iconActive : CLR.text,
      fontWeight: opts.isActive ? '700' : '400',
      whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
    entry.appendChild(countEl);

    if (opts.percent !== undefined) {
      const pctEl = container.ownerDocument.createElement('span');
      pctEl.textContent = fmtLegendPercent(opts.percent);
      Object.assign(pctEl.style, { color: CLR.label, whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
      entry.appendChild(pctEl);
    }
  }

  if (opts.hint) wireTooltip(entry, opts.hint);
  entry.setAttribute('role', 'button');
  entry.setAttribute('aria-pressed', opts.isActive ? 'true' : 'false');
  entry.tabIndex = 0;
  entry.addEventListener('mouseenter', () => { entry.style.background = CLR.bgHover; });
  entry.addEventListener('mouseleave', () => { entry.style.background = 'transparent'; });
  entry.addEventListener('focus', () => { entry.style.background = CLR.bgHover; });
  entry.addEventListener('blur',  () => { entry.style.background = 'transparent'; });
  entry.addEventListener('click', e => opts.onClick(e.ctrlKey || e.metaKey));
  entry.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opts.onClick(e.ctrlKey || e.metaKey); }
    else if (opts.onMenu && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
      e.preventDefault();
      const r = entry.getBoundingClientRect();
      opts.onMenu({ x: r.left + r.width / 2, y: r.bottom }, entry);
    }
  });
  if (opts.onMenu) {
    const onMenu = opts.onMenu;
    entry.addEventListener('contextmenu', e => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }, entry); });
    wireTooltip(entry, 'Right-click: charts and tables for these dies');
  }

  container.appendChild(entry);
}

export interface LotLegendEntry { key: number | string; color: string; label: string; count: number; percent: number | undefined }
export interface LotLegend {
  mode: PlotMode;
  caption: string;
  /** Passing and judged dies of the whole lot, in the bin modes. */
  yield?: { passing: number; judged: number };
  /** Pass bins first, then failing bins by die count; a field's values in the order the cards colour them. */
  entries: LotLegendEntry[];
}

/** What the legend is read from: the cards' items (null while one is still arriving), those shown, and the shared options. */
export interface LegendContext {
  items: readonly (WaferMapDisplayItem | null)[];
  shown: readonly WaferMapDisplayItem[];
  shared: CardViewOptions;
  /** The gallery's bin colours; asked for in the bin modes only, since resolving them reads every wafer. */
  colors: () => BinColors;
  passBinsOf: (item: WaferMapDisplayItem) => readonly number[];
  /** The order the cards colour a field's values in, when they have one. */
  valueOrder: () => readonly string[] | undefined;
  dataColors: Parameters<typeof metadataValueColor>[1];
}

/**
 * The lot's legend: what each colour on the cards means, over every visible wafer. One rule for the strip above the
 * grid and for the saved gallery image. `undefined` in a mode whose cards have no categories, or with none to name.
 */
export function lotLegend({ items: currentItems, shown: resolvedItems, shared: sharedOpts, colors: resolveColors, passBinsOf, valueOrder, dataColors }: LegendContext): LotLegend | undefined {
  const mode = sharedOpts.plotMode ?? 'hardBin';
  if (!BIN_LEGEND_MODES.has(mode)) return undefined;

  if (mode === 'metadata') {
    const key = sharedOpts.activeMetadataKey;
    if (!key) return undefined;
    const tally = countLegendPopulation(resolvedItems, die => metadataCategoricalValue(die.metadata?.[key]));
    // The SAME ordered list the cards colour from, not a second natural sort of this legend's own tally. A comment used
    // to ask the two orderings to stay in step and nothing made them — they agreed only while every wafer happened to
    // carry every value. Values seen only by an unresolved card can't appear in the tally, so anything the order lists
    // but this legend has no count for is dropped rather than shown as an empty swatch.
    const values = (valueOrder() ?? [...tally.counts.keys()].sort(compareNatural))
      .filter(v => tally.counts.has(v));
    if (!values.length) return undefined;
    const field = currentItems.flatMap(it => it?.metadataFields ?? []).find(f => f.key === key)
      ?? (key === PAT_MODE_KEY ? PAT_MODE_FIELD : undefined);
    return {
      mode,
      // Resolved exactly as `buildMapTitle` resolves it for a card title (field label, else prettyKey of the key), so
      // this legend and any card title that IS drawn cannot disagree.
      caption: field?.label ?? prettyKey(key),
      entries: values.map((value, index) => {
        const def = field?.values?.find(v => v.value === value);
        const count = tally.counts.get(value) ?? 0;
        return {
          key: value, color: def?.color ?? metadataValueColor(index, dataColors), label: def?.label ?? value,
          count, percent: tally.total > 0 ? (count / tally.total) * 100 : undefined };
      }) };
  }

  const colors = resolveColors();
  const tally = countLegendPopulation(resolvedItems, die => (mode === 'softBin' ? die.sbin : die.hbin) ?? undefined, passBinsOf);
  // The same gallery-wide assignment every card was given, so each swatch names the colour the dies actually carry.
  // Pass bins first, then failing bins by die count — `sortBinsForDisplay`, the one order every bin list uses (per-card
  // canvas legend, Summary panel, report, Insights pareto). This strip used to sort by number to keep a swatch still
  // under the pointer, but a program with dozens of bins is read for its biggest failures first, and a number-ordered
  // strip beside count-ordered panels showed one lot two ways.
  // Pass status comes from the resolved colours, never `passBins`: those are HARD bin numbers, and a soft bin passes
  // when every die carrying it does.
  const bins = sortBinsForDisplay(tally.counts.entries(), mode === 'softBin' ? colors.pass.soft : colors.pass.hard)
    .map(([bin]) => bin);
  if (!bins.length) return undefined;
  // Hard and soft bins have independent number spaces — pick the correct defs for the active mode. Collected from the
  // items (defs live on WaferMapResult, not on sharedOpts), first occurrence of a bin number wins.
  const names = new Map<number, string | undefined>();
  for (const d of currentItems.flatMap(it => (mode === 'softBin' ? it?.sbinDefs : it?.hbinDefs) ?? [])) {
    if (!names.has(d.bin)) names.set(d.bin, d.name);
  }
  const fills = mode === 'softBin' ? colors.soft : colors.hard;
  return {
    mode,
    // Hard and soft bins are INDEPENDENT number spaces — "Bin 3" means two different things depending on the mode — so
    // an unlabelled row of bin swatches is genuinely ambiguous.
    caption: MODE_LABELS[mode],
    ...(tally.total > 0 ? { yield: { passing: tally.pass, judged: tally.total } } : {}),
    entries: bins.map(bin => {
      const name = names.get(bin);
      const count = tally.counts.get(bin) ?? 0;
      return {
        key: bin, color: fills.get(bin) ?? NO_DATA_FILL, label: name ? `${bin} · ${name}` : `Bin ${bin}`,
        count, percent: tally.total > 0 ? (count / tally.total) * 100 : undefined };
    }) };
}

/** What the strip's entries do. */
export interface LegendActions {
  /** An entry was clicked: the bins or values to highlight now. */
  onHighlight: (change: Pick<CardViewOptions, 'highlightBin'> | Pick<CardViewOptions, 'highlightMetadataValue'>) => void;
  onBinMenu: (kind: 'hard' | 'soft', bin: number, at: { x: number; y: number }, anchor: HTMLElement) => void;
  /** Whether a bin's right-click menu can change its colour, which the entry's tip then says. */
  coloursEditable: boolean;
}

/** Draw the legend into the strip above the grid, which must be empty. `shared` is read again at each click: the strip may outlive the options it was drawn with. */
export function drawLegendStrip(el: HTMLElement, legend: LotLegend, shared: () => CardViewOptions, actions: LegendActions): void {
  const doc = el.ownerDocument;
  const binsRow = doc.createElement('div');
  Object.assign(binsRow.style, {
    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: `${SPACE.sm} ${SPACE.xl}`,
    // A lot can carry dozens of bins, and each entry is now wider than a bare
    // swatch+label was — so an unbounded wrapped strip would push the cards
    // off screen on exactly the lots where the legend matters most. Bounded
    // to roughly three rows and scrolled past that; the share bar sits below
    // and stays visible, so the population split never scrolls away.
    maxHeight: '86px', overflowY: 'auto', overflowX: 'hidden' } as Partial<CSSStyleDeclaration>);
  el.appendChild(binsRow);

  // What this row of swatches is keyed on. It matters most here of anywhere: a card draws its own legend with a
  // "Hard bin"/"Soft bin" title from `buildMapTitle`, but that legend is suppressed below BIN_LEGEND_MIN_CANVAS_W/H
  // (toCanvas.ts) — at gallery card sizes this shared strip is frequently the ONLY legend on screen.
  const captionEl = doc.createElement('span');
  captionEl.textContent = legend.caption;
  Object.assign(captionEl.style, {
    fontSize:      FONT.body,
    fontWeight:    '700',
    letterSpacing: TRACKING,
    textTransform: 'uppercase',
    color:         CLR.label,
    flexShrink:    '0' } as Partial<CSSStyleDeclaration>);
  binsRow.appendChild(captionEl);

  // Yield, in bin modes only. Deliberately not shown for metadata mode: a
  // metadata field has no pass/fail notion, and a yield figure printed beside
  // one would be describing a different question from the swatches under it.
  //
  // It needs no separate computation and cannot disagree with the Summary
  // panel: the legend population is already exactly the yield-eligible one
  // (partial and edge-excluded dies excluded, above), and every die in it is
  // judged by its OWN wafer's pass bins (diePassStatus, the rule yield uses),
  // counted in the same pass as the swatches. Summing a pass-bin list over the
  // bin tally was wrong twice over: in soft-bin mode it applied hard-bin
  // numbers to soft bins (~0% for most programs), and a gallery of wafers built
  // with different pass bins has no single list to sum.
  if (legend.yield) {
    const yieldEl = doc.createElement('span');
    yieldEl.textContent = yieldText(legend.yield);
    Object.assign(yieldEl.style, {
      fontSize: FONT.body, fontWeight: '700', color: CLR.value,
      whiteSpace: 'nowrap', flexShrink: '0' } as Partial<CSSStyleDeclaration>);
    // The denominator, stated rather than implied — the whole point of the
    // numbers on this strip is that the population is named, not guessed at.
    const ofEl = doc.createElement('span');
    ofEl.textContent = yieldPopulationText(legend.yield);
    Object.assign(ofEl.style, {
      fontSize: FONT.body, color: CLR.label, whiteSpace: 'nowrap', flexShrink: '0' } as Partial<CSSStyleDeclaration>);
    binsRow.appendChild(yieldEl);
    binsRow.appendChild(ofEl);
  }

  if (legend.mode === 'metadata') {
    const activeValues = asList(shared().highlightMetadataValue);
    for (const entry of legend.entries) {
      const value = entry.key as string;
      renderLegendSwatchRow(binsRow, {
        color: entry.color, isActive: activeValues.includes(value), label: entry.label,
        count: entry.count, percent: entry.percent,
        onClick: (additive) => {
          const next = toggleHighlight(shared().highlightMetadataValue, value, additive);
          actions.onHighlight({ highlightMetadataValue: next });
        } });
    }
    return;
  }

  const activeBins = asList(shared().highlightBin);
  const kind = legend.mode === 'softBin' ? 'soft' : 'hard';
  for (const entry of legend.entries) {
    const bin = entry.key as number;
    renderLegendSwatchRow(binsRow, {
      color: entry.color, isActive: activeBins.includes(bin), label: entry.label,
      count: entry.count, percent: entry.percent,
      onMenu: (at, anchor) => actions.onBinMenu(kind, bin, at, anchor),
      hint: actions.coloursEditable ? `${entry.label} · right-click to change its colour` : undefined,
      onClick: (additive) => {
        const next = toggleHighlight(shared().highlightBin, bin, additive);
        actions.onHighlight({ highlightBin: next });
      } });
  }

  // One stacked proportional bar, segments in DESCENDING count — the pareto
  // reading, without reordering the swatches above it. A strip of per-bin
  // bars would need a row each and would not fit a horizontal legend; one bar
  // shows the same split in a single row, and reads at a glance in a way a
  // column of percentages does not.
  const counted = legend.entries.reduce((n, e) => n + e.count, 0);
  if (counted > 0 && legend.entries.length > 1) {
    el.appendChild(buildShareBar(
      doc,
      [...legend.entries].sort((a, b) => b.count - a.count).map(({ color, count, label }) => ({ color, count, label })),
      counted,
    ));
  }
}
