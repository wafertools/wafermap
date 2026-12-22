/**
 * The Summary panel apart from its contents: its box, the metadata line, what Export ▾ lists and what a click on a row
 * does to the view. Loaded with every map; the contents (summaryPanel.ts) load when a panel is first shown, so nothing
 * here may import them except as types.
 */
import { LotModel } from '../stats/lotModel.js';
import type { Wafer } from '../core/wafer.js';
import { type Die } from '../core/dies.js';
import { requirePassBins } from '../core/passBins.js';
import { type BinDef, type TestDef } from '../renderer/buildWaferMap.js';
import type { StatsFinding, StatsSummary } from '../stats/types.js';
import type { ReportMap } from '../stats/renderSummaryReport.js';
import { formatPoints, shortfallColor } from '../stats/presentation.js';
import { QUANTITY_BAR } from './panelTable.js';
import { buildFacetTable, attributeLabel, type FacetCuration, type FacetItem } from '../stats/facets.js';
import { resolveBinColors, type BinColors } from '../renderer/binColors.js';
import { NO_DATA_FILL } from '../renderer/colorMap.js';
import { fmtStackedLabel } from '../renderer/fmt.js';
import type { PlotMode } from '../renderer/buildView.js';
import { binBreakdownRows, binBreakdownTitle, binCountsFrom, totalOf } from '../stats/binRows.js';
import { SHADOW, MOTION, wireControlHover, SPACE, RADIUS, FONT, CLR, openModal, menuLayerFor, closeWithAnchor, readDataColors, type ExportAction } from './toolbar.js';
import { openReportModal } from './guideWindow.js';
import type { DataTablesInput } from './dataTab.js';
import { toggleHighlight } from '../core/utils.js';
import { metadataDisplayValue } from '../core/metadata.js';
import type { renderLotSummaryContentSteps, renderWaferSummaryContentSteps } from './summaryPanel.js';


// ── Panel option type ─────────────────────────────────────────────────────────

export interface SummaryPanelOptions {
  /** Which side of the content area to place the panel. Default 'right'. */
  placement?: 'right' | 'left';
  /** Open the panel immediately on render without requiring the user to click the toolbar button. Default false. */
  defaultOpen?: boolean;
}

// ── Styles ────────────────────────────────────────────────────────────────────

export const PANEL_BG    = CLR.panelBg;
export const BORDER      = `1px solid ${CLR.menuBorder}`;
export const LABEL_COLOR = CLR.label;
export const VALUE_COLOR = CLR.value;
export const TITLE_SIZE  = FONT.body;   // a heading is read, so it is body size, not the 10px it used to be

// ── Helpers ───────────────────────────────────────────────────────────────────

// `ownerDocument` defaults to the bare global so every existing call site
// (hundreds, throughout this file) stays valid unchanged — only the entry
// points reachable from a gallery card detached into its own popup window
// (createSummaryPanelEl, below) actually thread a real one through. Content
// built inside that panel via a bare-`document` `el()` call still renders
// correctly there (the DOM allows adopting a node created in one document
// into another document's tree on `appendChild`); what a wrong document
// would break is anything doc-level — `<style>` injection (this file injects
// none) or reading `document.activeElement`/listeners (not done via `el()`
// here) — so this is the low-risk half of the fix, not a full rewrite.
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles?: Partial<CSSStyleDeclaration>,
  text?: string,
  ownerDocument: Document = document,
): HTMLElementTagNameMap[K] {
  const e = ownerDocument.createElement(tag);
  if (styles) Object.assign(e.style, styles);
  if (text !== undefined) e.textContent = text;
  return e;
}

export function sectionTitle(label: string): HTMLDivElement {
  const d = el('div', {
    fontSize:      TITLE_SIZE,
    fontWeight:    '700',
    color:         LABEL_COLOR,
    marginBottom: SPACE.sm,
  }, label);
  return d;
}


/** Render a progress bar row: label left, bar + percent right.
 *  `fillPct` overrides bar width independently of the displayed value — use for
 *  range-normalised bars where the fill encodes relative spread, not absolute yield.
 *  `medianLinePct` draws a vertical rule at that fill % position (lot median marker).
 *
 *  Deliberately has NO colour-coded "below median" variant. It used to mute the
 *  fill for any wafer under the lot median, which (a) was a colour-only encoding
 *  with nothing on screen explaining it — WCAG 1.4.1, and the panel's own rule
 *  that every displayed element must be unambiguous — and (b) split a tight lot
 *  into two colours at an arbitrary midpoint, implying a difference that isn't
 *  there. Outliers are called out in the row's own label text instead,
 *  which survives greyscale, and the median is
 *  shown as a marker that is actually visible against the fill. */
export function progressRow(
  label: string,
  value: number,
  color = QUANTITY_BAR,
  fillPct?: number,
  medianLinePct?: number,
  /**
   * The row read against its reference (the lot's median, the wafer's own yield): the signed
   * difference in points is printed after the figure, and a shortfall of a point or more tints the
   * row, as in the report. The figure carries it; the tint only draws the eye.
   */
  read?: { delta: number; step: 0 | 1 | 2 | 3 },
): HTMLDivElement {
  const row = el('div', { marginBottom: '5px' });
  if (read && read.step > 0) {
    Object.assign(row.style, {
      background: `var(--wmap-data-shortfall-${read.step}, ${shortfallColor(read.step as 1 | 2 | 3)})`,
      borderRadius: RADIUS.container,
      padding: '2px 4px',
      marginLeft: '-4px',
      marginRight: '-4px',
    });
  }

  const top = el('div', {
    display:        'flex',
    justifyContent: 'space-between',
    fontSize:       FONT.body,
    color:          VALUE_COLOR,
    marginBottom: SPACE.xxs,
  });
  // Muted label against a strong figure: at 12px, giving both the full value
  // colour made every row read as emphasised, so a column of bars became a wall
  // of bold. The number is the thing being compared; the label just names it.
  const lbl = el('span', { color: LABEL_COLOR }, label);
  const pct = el('span', { fontWeight: '600', fontVariantNumeric: 'tabular-nums' }, `${value.toFixed(1)}%`);
  if (read) {
    // Full ink on a tinted row: the muted label colour does not clear AA on the strongest tint.
    pct.appendChild(el('span', { fontWeight: '400', marginLeft: SPACE.sm, color: read.step > 0 ? VALUE_COLOR : LABEL_COLOR }, formatPoints(read.delta)));
    if (read.step > 0) lbl.style.color = VALUE_COLOR;
  }
  top.appendChild(lbl);
  top.appendChild(pct);

  const barWidth  = fillPct !== undefined ? fillPct : Math.min(100, Math.max(0, value));
  const fillColor = color;
  const track = el('div', {
    position:     'relative',
    height:       '9px',
    background:   CLR.bgActive,
    borderRadius: RADIUS.control,
    overflow:     'hidden',
  });
  const fill = el('div', {
    height:       '100%',
    width:        `${barWidth}%`,
    background:   fillColor,
    borderRadius: RADIUS.control,
    transition:   `width ${MOTION.base}`,
  });
  track.appendChild(fill);
  if (medianLinePct !== undefined) {
    // 2px of `CLR.value` at 0.8, not 1px of `CLR.infoText` at 0.5: the marker
    // sits ON the fill for every above-median row, and a faint mid-tone hairline
    // on saturated `barFill` was invisible in practice — the muted "below median"
    // fill was the only thing left hinting the median existed, and it said so
    // without a key. This reads against both the fill and the empty track.
    const line = el('div', {
      position:   'absolute',
      top:        '0',
      bottom:     '0',
      left:       `${medianLinePct}%`,
      width:      '2px',
      marginLeft: '-1px',
      background: CLR.value,
      opacity:    '0.8',
    });
    track.appendChild(line);
  }
  row.appendChild(top);
  row.appendChild(track);
  return row;
}


// ── Section builders ──────────────────────────────────────────────────────────

/** Label immediately followed by its value, left-aligned — unlike `kvRow`
 *  (label/value pinned to opposite ends of the row via `space-between`),
 *  which reads fine in a narrow sidebar column but pushes the value far
 *  from its label once the row spans a full-width card, as the metadata
 *  card does. */
/**
 * A list of fields, one per line: the labels in a column of their own, the values aligned in the next. The one layout for
 * a wafer's fields wherever they are listed in full (the strip's "more fields" card, a card's wafer info), so they read
 * the same.
 */
export function buildFieldList(pairs: ReadonlyArray<readonly [string, string]>): HTMLDivElement {
  const grid = el('div', {
    display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: SPACE.lg, rowGap: SPACE.xs, alignItems: 'baseline',
    fontSize: FONT.body, color: CLR.text,
  });
  for (const [key, value] of pairs) {
    grid.appendChild(el('span', { color: LABEL_COLOR, whiteSpace: 'nowrap' }, key));
    grid.appendChild(el('span', { overflowWrap: 'anywhere' }, value));
  }
  return grid;
}

/**
 * Opens a card listing fields one per line (`buildFieldList`) under `anchor`, the one card a strip's "N more fields" and the
 * Data tab's "fields the same on every wafer" open. It scrolls when long and closes on Escape (focus back to `trigger`), a
 * click outside, or the returned function. `trigger` is marked expanded while it is open.
 */
export function openFieldListCard(o: {
  anchor: HTMLElement; trigger: HTMLElement; pairs: ReadonlyArray<readonly [string, string]>; label?: string; onClose?: () => void;
}): () => void {
  const { anchor, trigger } = o;
  const doc = anchor.ownerDocument;
  const card = doc.createElement('div');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', o.label ?? 'All fields');
  card.tabIndex = -1;
  const at = anchor.getBoundingClientRect();
  const win = doc.defaultView ?? window;
  const width = Math.min(560, (win.innerWidth || 800) - 24);
  Object.assign(card.style, {
    position: 'fixed', top: `${at.bottom + 6}px`, left: `${Math.max(12, Math.min(at.left, (win.innerWidth || 800) - width - 12))}px`,
    width: `${width}px`, maxHeight: `${Math.max(160, (win.innerHeight || 800) - at.bottom - 24)}px`, overflowY: 'auto',
    boxSizing: 'border-box', padding: `${SPACE.md} ${SPACE.lg}`, background: CLR.menuBg, border: `1px solid ${CLR.menuBorder}`,
    borderRadius: RADIUS.control, boxShadow: SHADOW.menu, pointerEvents: 'auto', fontSize: FONT.body, color: CLR.text,
  } as Partial<CSSStyleDeclaration>);
  card.appendChild(buildFieldList(o.pairs));
  menuLayerFor(anchor).appendChild(card);
  let open = true;
  const close = (refocus: boolean): void => {
    if (!open) return;
    open = false;
    card.remove();
    doc.removeEventListener('pointerdown', onOutside, true);
    doc.removeEventListener('keydown', onKey, true);
    trigger.setAttribute('aria-expanded', 'false');
    o.onClose?.();
    if (refocus) trigger.focus();
  };
  const onOutside = (e: Event): void => { if (!card.contains(e.target as Node) && !trigger.contains(e.target as Node)) close(false); };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } };
  doc.addEventListener('pointerdown', onOutside, true);
  doc.addEventListener('keydown', onKey, true);
  trigger.setAttribute('aria-expanded', 'true');
  trigger.setAttribute('aria-haspopup', 'dialog');
  card.focus();
  closeWithAnchor(trigger, () => open, () => close(false));
  return () => close(false);
}

/** Order-preserving [key, value] pairs from a metadata-like record, with
 *  null/undefined/empty-string entries dropped. The single source of truth
 *  for "what counts as a displayable metadata field" — shared by the map
 *  metadata badge and `buildMetadataStripRow`/`buildFacetSummaryChips` so
 *  they can't drift on what they consider "no metadata". */
export function metadataEntries(meta: Record<string, unknown>): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(meta)) {
    const str = metadataDisplayValue(v);
    if (str !== undefined) out.push([k, str]);
  }
  return out;
}

/** Single-line, wrap-when-needed "Label: value1, value2 [+N more]" chips —
 *  the gallery's top-of-grid strip summary over a whole (possibly multi-lot)
 *  population, one chip per `FacetField` from `stats/facets.ts`'s
 *  `buildFacetTable`. Shows every distinct value a field takes
 *  across the population — so a mixed-lot gallery still surfaces "Lot:
 *  LOT123, LOT456" instead of silently dropping a field the moment it
 *  varies. `field.values` is already sorted by coverage (`buildFacetTable`),
 *  so the values shown inline are the most common ones. A field is named by
 *  `attributeLabel`, the one name every surface gives a wafer attribute (Group
 *  by, the plot fields, the Wafers table, the reports), so this strip reads as
 *  the same field as those, not a differently-named one.
 *  Returns `null` for an empty table. */
/**
 * Fields worth reading at a glance, in the order an engineer scans them:
 * which lot, which device, which program, which split arm. Everything else a
 * load carries — tester provenance (node, tester type, job rev) and the raw
 * WCR geometry fields (wafer size, die dimensions, units, flat, centre and
 * axis directions) — is reference material, not identity, and pushed behind
 * the disclosure. A strip that lists all sixteen is not a summary.
 *
 * Matching is on the normalised key, so `testProgram`/`test_program`/`TEST
 * PROGRAM` all resolve to the same field.
 */
const STRIP_PRIMARY_FIELDS = ['lot', 'product', 'testprogram', 'split'];

const stripFieldRank = (key: string): number => {
  const i = STRIP_PRIMARY_FIELDS.indexOf(key.toLowerCase().replace(/[^a-z]/g, ''));
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
};

/** The resize observers behind each strip, held weakly by the strip itself. */
const stripObservers = new WeakMap<HTMLElement, ResizeObserver>();
/** The way to lay a strip out for a width its host chose. */
const stripFitters = new WeakMap<HTMLElement, (px: number) => number>();

/**
 * Lay a metadata strip out for `px` of room, now, and return the width its fields (and the "N more fields" button) take.
 * For a strip that is only as wide as its content, such as the one in the chrome row: the host measures what the other
 * controls leave, hands it here, and sizes the strip to the answer, so fields are hidden only when there is no room.
 * Returns 0 for an element that is not a strip.
 */
export function fitMetadataStrip(row: HTMLElement, px: number): number {
  // The strip may sit inside the element that `buildMetadataStripRow` returns (a stacked-lot line goes above it).
  const strip = [row, ...Array.from(row.querySelectorAll<HTMLElement>('*'))].find(e => stripFitters.has(e));
  return strip ? stripFitters.get(strip)!(px) : 0;
}

/** Most values one field lists on the strip, however much room there is. */
const STRIP_MAX_VALUES = 12;

export function buildFacetSummaryChips(
  table: Array<{ key: string; values: Array<{ value: string }> }>,
  /** How many values a field lists before it has been laid out (no width yet: first paint, a hidden parent). */
  maxValuesPerField = 3,
  /** The host's wafer attributes, over the defaults: what each field is called. */
  curation?: Record<string, FacetCuration>,
): HTMLDivElement | null {
  if (!table.length) return null;

  const gap = SPACE.lg;
  const row = el('div', {
    // No `fontSize`: it INHERITS from whatever mounts the strip, so the host
    // decides the tier. It used to pin `FONT.body` here, two levels below the
    // caller, which silently overrode the size the mounting surface had set —
    // raising the gallery's identity strip appeared to do nothing at all until
    // this was found. There is one caller (`buildMetadataStripRow`), so the
    // size has no business being decided here.
    //
    // `flex: 1 1 0%` takes the width the strip's own row has left, which is the
    // width the layout below measures against. It does not depend on its content,
    // so re-laying out cannot change it and feed the observer.
    display: 'flex', flexWrap: 'nowrap', alignItems: 'baseline', gap: `${SPACE.xs} ${gap}`,
    flex: '1 1 0%', minWidth: '0', overflow: 'hidden', position: 'relative',
  });
  // Primary fields first, in the order above; everything else keeps its
  // existing relative order behind them.
  const ordered = [...table].sort((a, b) => stripFieldRank(a.key) - stripFieldRank(b.key));

  /** A field's text when it lists its first `k` values. The distinct-value count goes in the label, not
   *  in a trailing "+N more": the strip's one real disclosure button reads "N more fields", and two
   *  adjacent "more" phrases read as one control. */
  const labelFor = (f: { key: string; values: unknown[] }, k: number): string =>
    `${attributeLabel(f.key, curation)}${k < f.values.length ? ` (${f.values.length})` : ''}: `;
  const valuesFor = (f: { values: Array<{ value: string }> }, k: number): string =>
    f.values.slice(0, k).map(v => v.value).join(', ') + (k < f.values.length ? ', \u2026' : '');

  const chips = ordered.map(field => {
    // Never shrinks: a field that does not fit is hidden (see `layout`), and one that is shown whole must not be squeezed to nothing
    // beside its neighbours, where its text would draw over theirs.
    const chip = el('span', { whiteSpace: 'nowrap', minWidth: '0', flexShrink: '0' });
    const label = el('span', { color: LABEL_COLOR });
    const value = document.createTextNode('');
    chip.append(label, value);
    const setValues = (k: number) => {
      label.textContent = labelFor(field, k);
      value.data = valuesFor(field, k);
    };
    return { field, chip, setValues, max: Math.min(field.values.length, STRIP_MAX_VALUES) };
  });
  for (const c of chips) row.appendChild(c.chip);

  const toggle = el('button', {
    background: 'none', border: 'none', padding: '0', cursor: 'pointer',
    color: CLR.iconActive, fontSize: FONT.body, whiteSpace: 'nowrap', flexShrink: '0',
  }) as HTMLButtonElement;
  toggle.type = 'button';
  wireControlHover(toggle, 'bare');
  row.appendChild(toggle);

  // Measures text in the strip's own font without disturbing its layout.
  const measurer = el('span', { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none', left: '0', top: '0' });
  row.appendChild(measurer);
  const widthOf = (text: string): number => {
    measurer.textContent = text;
    return measurer.getBoundingClientRect().width;
  };

  /** Closes the open list of every field, or null while it is shut. */
  let closePopover: (() => void) | null = null;

  /**
   * Every field, in a card under the strip, one per line: the label, then all its values. The strip itself never grows
   * (it sits in a row of controls, where a wrapped line is cramped and cut off), and the card scrolls when the list is long.
   */
  function openPopover(): void {
    closePopover = openFieldListCard({
      anchor: row, trigger: toggle,
      pairs: ordered.map(f => [attributeLabel(f.key, curation), f.values.map(x => x.value).join(', ')] as const),
      onClose: () => { closePopover = null; },
    });
  }

  /**
   * Fill the width the strip has, and overflow only when it must. Fields are taken in priority order;
   * each lists as many values as fit (down to one), and the first field that cannot fit even one
   * value, and every field after it, goes behind "N more fields". Asked of the layout, not predicted
   * from character counts. With no width yet (not mounted, or an ancestor is hidden) the earlier fixed
   * rule applies: the primary fields with `maxValuesPerField` values, the rest behind the button.
   *
   * `forcedPx` is the room a host has worked out for the strip (see `fitMetadataStrip`), for a strip that sizes to its
   * content instead of filling a box: the width the strip itself has would only ever be what it already takes.
   * Returns the width the shown fields and the button take.
   */
  let forcedUsed: number | null = null;
  function layout(forcedPx?: number): number {
    const px = forcedPx ?? row.clientWidth;
    let usedWidth = 0;
    toggle.setAttribute('aria-expanded', String(!!closePopover));
    Object.assign(row.style, { flexWrap: 'nowrap', overflow: 'hidden' });
    let shown = 0;
    if (!px && forcedPx === undefined) {
      for (const c of chips) {
        const primary = stripFieldRank(c.field.key) !== Number.MAX_SAFE_INTEGER;
        c.chip.style.display = primary ? '' : 'none';
        if (primary) { c.setValues(Math.min(c.field.values.length, maxValuesPerField)); shown++; }
      }
    } else {
      const gapPx = parseFloat((row.ownerDocument.defaultView ?? window).getComputedStyle(row).columnGap) || 0;
      toggle.textContent = `${chips.length} more fields`;
      const toggleW = toggle.getBoundingClientRect().width + gapPx;
      let used = 0;
      let full = false;
      chips.forEach((c, i) => {
        if (full) { c.chip.style.display = 'none'; return; }
        const lead = shown > 0 ? gapPx : 0;
        const reserve = i < chips.length - 1 ? toggleW : 0;
        const budget = px - used - lead - reserve;
        let k = c.max;
        while (k > 1 && widthOf(labelFor(c.field, k) + valuesFor(c.field, k)) > budget) k--;
        const w = widthOf(labelFor(c.field, k) + valuesFor(c.field, k));
        if (w > budget && shown > 0) { full = true; c.chip.style.display = 'none'; return; }
        // The first field is always shown, clipped if it must be, rather than an empty strip.
        c.setValues(k);
        c.chip.style.display = '';
        if (shown === 0) Object.assign(c.chip.style, { overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: '1' });
        used += lead + w;
        shown++;
      });
      usedWidth = used;
    }
    const hidden = chips.length - shown;
    toggle.textContent = `${hidden} more field${hidden === 1 ? '' : 's'}`;
    toggle.style.display = hidden > 0 ? '' : 'none';
    if (hidden > 0 && px) usedWidth += (parseFloat((row.ownerDocument.defaultView ?? window).getComputedStyle(row).columnGap) || 0) + toggle.getBoundingClientRect().width;
    return usedWidth;
  }

  toggle.addEventListener('click', () => { if (closePopover) closePopover(); else openPopover(); });
  layout();
  stripFitters.set(row, (px: number) => { const used = layout(px); forcedUsed = used; return used; });
  // Re-fit when the strip's width changes (a resized window, a panel opening beside it). The observer is made by the window the
  // strip is in NOW: a strip is built before it is placed, and a panel moved into a detached wafer's own window is then in a
  // window whose layout an observer of the opener's does not report. So look again, for a few seconds, until the strip has an
  // observer of the window it is in; a strip that moves later is caught by the same look when its width next changes.
  let observer: ResizeObserver | null = null;
  let observedBy: Window | null = null;
  const observeInOwnWindow = (): void => {
    const win = row.ownerDocument.defaultView as (Window & typeof globalThis) | null;
    // The window's own class where it has one, else the global (a host without a window of its own, or a test harness).
    const RO = win?.ResizeObserver ?? (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
    if (!win || win === observedBy || !RO) return;
    observer?.disconnect();
    observedBy = win;
    observer = new RO(() => {
      observeInOwnWindow();
      // A strip sized by its host (`fitMetadataStrip`) is already laid out for the width the host gave it.
      if (forcedUsed !== null && Math.abs(row.clientWidth - forcedUsed) <= 12) return;
      forcedUsed = null;
      layout();
    });
    observer.observe(row);
    // Kept alive by the row it watches: an observer nothing references can be collected before it ever fires.
    stripObservers.set(row, observer);
    layout();
  };
  observeInOwnWindow();
  {
    let tries = 0;
    const look = (): void => {
      observeInOwnWindow();
      if (++tries < 40) setTimeout(look, 250);
    };
    setTimeout(look, 250);
  }
  return row;
}

export interface MetadataStripStacked {
  lotSize: number;
  aggrMethod?: string;
}

/** The single correct way to summarize a population's identity as an
 *  always-visible strip: computed via `buildFacetTable`/`buildFacetSummaryChips`
 *  over every item's own metadata, so a field that varies across items (e.g. a
 *  lot with mixed `split` values) shows every distinct value it takes — never
 *  silently collapsed to one item's value (e.g. `analyzeWaferLot`'s
 *  first-wafer-wins `lot` field), which misrepresents the population (see
 *  CLAUDE.md: aggregated/filtered populations must be identified). Shared by
 *  the gallery legend strip and the Insights header strip so the two surfaces
 *  can't drift on content or field order again. Returns `null` when there's
 *  nothing to show. */
export function buildMetadataStripRow(
  items: Array<{ metadata?: Record<string, unknown> }>,
  stacked?: MetadataStripStacked,
  // `facetableOnly` (default true, matching `buildFacetTable`) drops
  // `waferId` — right for a multi-item population, where every distinct
  // wafer ID would otherwise clutter the strip with something each card
  // already shows as its own title. A single-item caller (a lone wafer's own
  // Insights strip) has no such clutter risk and no other on-screen identity
  // once Insights covers the badge, so it passes `false` to keep `waferId` visible.
  options?: { facetableOnly?: boolean; curation?: Record<string, FacetCuration> },
): HTMLDivElement | null {
  const facetTable = buildFacetTable(items as FacetItem[], options);
  const chips = buildFacetSummaryChips(facetTable, undefined, options?.curation);
  if (!chips && !stacked) return null;

  // `width: 100%`, not shrink-to-fit: the fields strip inside fills this row and measures itself against it.
  const row = el('div', { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 14px', width: '100%', minWidth: '0' });
  if (stacked) {
    const span = el('span', { fontWeight: '500', whiteSpace: 'nowrap' },
      fmtStackedLabel(stacked.lotSize, stacked.aggrMethod));
    row.appendChild(span);
  }
  if (chips) row.appendChild(chips);
  return row;
}

/** Same row visual language as `metaRow`, one field per line —
 *  for the metadata badge's expand-on-click popover, where each field
 *  reading on its own line is more legible than wrapped inline chips and the
 *  cost is only paid while the popover is open, not by default.
 *  Returns `null` for empty input. */
export function buildCompactMetadataRows(meta: Record<string, unknown>, curation?: Record<string, FacetCuration>): HTMLDivElement | null {
  const entries = metadataEntries(meta);
  if (!entries.length) return null;

  return buildFieldList(entries.map(([k, v]) => [attributeLabel(k, curation), v] as const));
}

export function buildBinSection(
  dies: Die[],
  binDefs: BinDef[] | undefined,
  mode: 'hard' | 'soft',
  /**
   * The map's resolved bin colours (`View.binColors`) — colours AND pass
   * verdicts, so bars match die fills and pass rows sit where the map's legend
   * puts them. Omitted ⇒ resolved here from `dies` — never a second rule.
   */
  binColors?: BinColors,
  /**
   * Precomputed counts (e.g. `StatsSummary.stats.hardBinCounts`/`.softBinCounts`,
   * already scoped to the yield-eligible population) — used directly instead
   * of re-walking `dies` when supplied.
   */
  precomputedCounts?: Record<number, number>,
  /** Used only to resolve colours and verdicts when `binColors` is omitted. */
  passBins?: readonly number[],
): HTMLDivElement | null {
  const binCounts = binCountsFrom(dies, mode, precomputedCounts);
  if (!binCounts.size) return null;

  // The map's own resolution when given; otherwise the same resolver the map
  // uses, so a caller with no map beside it still gets one rule for both.
  const resolved = binColors ?? resolveBinColors(dies, {
    passBins: requirePassBins({ passBins }, 'buildBinSection'), ...(mode === 'hard' ? { hbinDefs: binDefs } : { sbinDefs: binDefs }) });
  const wrap = el('div');
  wrap.appendChild(sectionTitle(binBreakdownTitle(mode, totalOf(binCounts))));
  for (const row of binRows(binCounts, binDefs, resolved[mode], resolved.pass[mode])) wrap.appendChild(row);
  return wrap;
}

/** Bin bars in the shared display order — see `sortBinsForDisplay` (stats/binPareto.ts),
 *  which the summary report's two bin tables use too. */
export function binRows(
  binCounts: Map<number, number>,
  binDefs: BinDef[] | undefined,
  colors: ReadonlyMap<number, string>,
  /** Bins of THIS type that pass — `BinColors.pass.hard`/`.soft`, never `passBins` for soft bins. */
  passing: Iterable<number>,
): HTMLDivElement[] {
  return binBreakdownRows(binCounts, binDefs, passing).map(row =>
    progressRow(`${row.label}  (${row.count})`, row.percent, colors.get(row.bin) ?? NO_DATA_FILL));
}

/** Dies or wafers to show on the map, from a row that is not a finding or a test. */
export interface DieSelection {
  /** Stable key: the row it came from, so a second click on it clears it. */
  key: string;
  /** What is shown, in the reader's words ("Split TT wafers", "Hard bin 2"). */
  label: string;
  /** Wafers to outline (lot `waferIndex`). */
  waferIndices?: number[];
  /** Die keys (`getDieKey`) per wafer, lot `waferIndex` → keys. On a single map, index 0. */
  dieKeysByWafer?: Record<number, string[]>;
  /** A bin row: filters the map to the bin, as its legend entry does ({@link binRowFilter}). */
  bin?: { kind: 'hardBin' | 'softBin'; bin: number };
  /** A bin row clicked with Ctrl/Cmd: the bin is added to the filter, or taken out of it. */
  additive?: boolean;
  /** A test to plot on the cards (a test that differs between groups: its values, with the group's wafers outlined). */
  test?: number;
}

/**
 * The plot mode and legend filter after a click on a bin's row: the same toggle as the bin's legend entry, on a map of
 * that bin kind (a gallery's stack of that kind stays as it is). A map showing something else changes to the bin first.
 */
export function binRowFilter(
  { kind, bin }: NonNullable<DieSelection['bin']>, additive: boolean,
  now: { plotMode?: PlotMode; highlightBin?: number | number[] },
): { plotMode: PlotMode; highlightBin: number | number[] | undefined } {
  const shown = binKindShown(now.plotMode) === kind;
  return { plotMode: shown ? now.plotMode! : kind, highlightBin: toggleHighlight(shown ? now.highlightBin : undefined, bin, additive) };
}

/**
 * The view a panel row or a bin filter replaced, put back when it ends; the single map and the gallery share this rule.
 * `held`: a row or a bin filter still shows, so what is kept stays; otherwise the view as it is now replaces it.
 * `forget` whenever the reader chooses a view themselves.
 */
export function savedView<V>(now: () => V, held: () => boolean) {
  let saved: V | null = null;
  return {
    remember(): void { if (saved === null || !held()) saved = now(); },
    forget(): void { saved = null; },
    take(): V | null { const view = saved; saved = null; return view; },
  };
}

/** The bin kind a plot mode shows, its stack included. */
export const binKindShown = (mode: PlotMode | undefined): 'hardBin' | 'softBin' | undefined =>
  mode === 'hardBin' || mode === 'stackedBins' ? 'hardBin' : mode === 'softBin' || mode === 'stackedSoftBins' ? 'softBin' : undefined;



/**
 * A host-supplied row at the top of the Findings section, for stating that a
 * category of finding is NOT present and offering to compute it.
 *
 * This exists because the absence of a finding category is invisible: a reader
 * looking at a Findings list has no way to tell that a whole class of analysis
 * was skipped. Advertising the *control* elsewhere (a menu item) does not fix
 * that — the reader has no reason to go looking. The notice belongs where the
 * gap is.
 *
 * The renderers build one themselves for a skipped test-value analysis
 * (`testValueOffer.ts`), priced from what the summary records: an unpriced
 * "Analyse" button on a lot where the answer takes half a minute is worse than
 * no button.
 *
 * @deprecated The renderers raise their own notice for the skipped test-value
 * analysis. Kept so a host's notice still replaces it; see API_REMOVALS.md.
 */
export interface FindingsNotice {
  /** What is missing, stated plainly. Not a question, not an exhortation. */
  message: string;
  /** Supporting detail — normally the size of the job and its expected cost. */
  detail?: string;
  /** Action label. Omit (with `onAction`) for a message-only notice. */
  actionLabel?: string;
  onAction?: () => void;
}



// ── Panel container ───────────────────────────────────────────────────────────

export function createSummaryPanelEl(
  placement: 'right' | 'left',
  /**
   * Inset from the edge this panel docks against — stated by the caller,
   * because only the caller knows what that edge IS.
   *
   * `renderWaferMap` docks it inside `mapBox` and passes `EDGE_GUTTER`, the
   * same inset its chrome row uses, so the panel lines up with the toolbar
   * above it. It used to pass a smaller inset so the panel would align with a
   * toolbar FLOATING in the map's own corner; that toolbar now sits in a row
   * above the map, and the small inset aligned with nothing.
   * `renderWaferGallery` docks it at the edge of the gallery region itself,
   * where it is a bounded surface against the window and takes `EDGE_GUTTER`
   * like every other card there.
   *
   * Internal (not exported from the package), so this is a positional
   * parameter rather than an options bag. It has NO default on purpose: a
   * default is a guess about context, and guessing wrong is what put a 4px
   * gutter on the gallery's panel where 12 belonged, and 12px inside a map card
   * where 4 belonged.
   */
  edgeInset: string,
  // Pass the render's own ownerDocument — this panel is the auto-mounted
  // Summary panel, reachable from a wafer detached into its own popup window
  // (buildDetachedController passes statsSummary through); without this the
  // panel root builds into the bare global document while everything else
  // in that render correctly follows the popup's own document.
  ownerDocument: Document = document,
  /**
   * Right-click on a finding (its row, a parent row or a finding named in the text): the host selects that finding's
   * dies if they are not already and opens the drilldown menu on them. Without it the browser's menu is left alone.
   */
  onFindingMenu?: (findingId: string, row: HTMLElement, at: { x: number; y: number }) => void,
): HTMLDivElement {
  const panel = el('div', {
    background:  PANEL_BG,
    // Set the inherited text colour explicitly. Without it the panel's own
    // unstyled text took whatever the HOST page happened to set — which looked
    // right embedded in tsmap and fell back to browser-default black
    // standalone, so `CLR.text` never actually reached six of the panel's text
    // elements. Also collapses two apparent text styles into one real role.
    color:       CLR.text,
    // Digits share one advance width, so figures line up down a column instead
    // of jittering — this panel is read by scanning columns of percentages and
    // counts. system-ui supports it; the exported HTML report already set it
    // (reportHtml.ts) while the live UI did not, so the two disagreed.
    fontVariantNumeric: 'tabular-nums',
    border:      BORDER,
    borderRadius:RADIUS.container,
    padding: SPACE.xl,
    overflowY:   'auto',
    overflowX:   'hidden',
    flexShrink:  '0',
    boxSizing:   'border-box',
    fontFamily:  FONT.family,
    // `sub`, matching the chrome, tab labels and card titles around it. At
    // `body` this panel was the smallest text on screen while holding the
    // densest content — yield figures, findings prose and per-test tables —
    // and it became the sole outlier once the identity strip was raised.
    // Descendants that set their own size (the die-list table, the muted
    // labels) are unaffected; this is the panel's inherited baseline.
    fontSize:    FONT.sub,
    boxShadow:   SHADOW.panel,
  }, undefined, ownerDocument);
  panel.dataset.wmapPlacement = placement === 'left' ? 'left' : 'right';

  // Inset from the map area's edge, stated by the caller. This panel is
  // styled as a CARD —
  // border on all four sides, `RADIUS.container`, its own shadow — not as
  // docked IDE-style chrome, which would carry a single divider border and be
  // correct flush to the edge. Pressed against the window its rounded corners
  // read as clipped and the shadow has nowhere to fall. Applied only to the
  // edge it docks AGAINST; the opposite side is bounded by the map, not the
  // window, and spacing there is the layout's business.
  // Anything but 'left' (a JavaScript caller passing a value the type no longer allows) docks on the right.
  if (placement === 'left') panel.style.marginLeft  = edgeInset;
  else                      panel.style.marginRight = edgeInset;

  // 300px, up from 260 (and 220 before that) — at 260 the findings narrative
  // wrapped every two or three words and stat-tile labels broke
  // mid-parenthetical; the 12px control/body tier (UI_STANDARDS.md type
  // scale) then pushed the per-test table's last column past the edge.
  panel.style.width    = '300px';
  // Bound the panel by its container (the flex row), not the viewport. A
  // viewport-relative cap (e.g. 100vh) overflows a container shorter than the
  // viewport, stretching the row and clipping the wafer. With the wrapper
  // pinned to the container height, `100%` keeps the panel inside it and lets
  // overflowY:auto scroll the panel internally.
  panel.style.maxHeight = '100%';

  if (onFindingMenu) {
    panel.addEventListener('contextmenu', (e: MouseEvent) => {
      const row = (e.target as Element | null)?.closest<HTMLElement>('[data-wmap-finding]');
      if (!row?.dataset.wmapFinding) return;
      e.preventDefault();
      onFindingMenu(row.dataset.wmapFinding, row, { x: e.clientX, y: e.clientY });
    });
  }
  return panel;
}

/** Wrap the canvas + panel in a flex container according to placement. */
export function wrapWithSummaryPanel(
  content: HTMLElement,
  panel: HTMLDivElement,
  placement: 'right' | 'left',
): HTMLDivElement {
  const wrapper = el('div', {
    display:       'flex',
    flexDirection: 'row',
    gap: SPACE.md,
    width:         '100%',
    // Fill the container's height so the whole subtree is bounded by it. The
    // container (a plain block in the common embedding) gives no height to a
    // `flex:1` child, so the row would otherwise size to its tallest child (the
    // panel) and overflow — dragging the canvas past the container and clipping
    // the wafer. `height:100%` + a min-height floor pins it to the container.
    height:        '100%',
    flex:          '1 1 0',
    minHeight:     '0',
    boxSizing:     'border-box',
    // Stretch children to the row height (horizontal layout) so the canvas and
    // panel both track the container, not their own content.
    alignItems:    'stretch',
  });

  // Content takes all remaining space
  content.style.flex     = '1 1 0';
  content.style.minWidth = '0';
  content.style.minHeight = '0';

  if (placement === 'left') {
    wrapper.appendChild(panel);
    wrapper.appendChild(content);
  } else {
    wrapper.appendChild(content);
    wrapper.appendChild(panel);
  }

  return wrapper;
}

/**
 * A click on a finding in the report modal: close the modal and show that finding on the map, exactly as
 * clicking its row in the panel does. An id the panel does not hold (a lot report split into several groups
 * has findings of its own) is ignored.
 */
function showFindingFromReport(
  panel: HTMLElement,
  findings: readonly StatsFinding[],
  id: string,
  handle: { close: () => void },
  onFindingClick: ((finding: StatsFinding, row: HTMLButtonElement) => void) | undefined,
): void {
  const finding = findings.find(f => f.id === id);
  if (!finding || !onFindingClick) return;
  handle.close();
  const row = [...panel.querySelectorAll<HTMLButtonElement>('button[data-wmap-finding]')].find(b => b.dataset.wmapFinding === id)
    ?? panel.ownerDocument.createElement('button');
  onFindingClick(finding, row);
}

type WaferPanelParams = Parameters<typeof renderWaferSummaryContentSteps>[1];
type LotPanelParams = Parameters<typeof renderLotSummaryContentSteps>[1];

/** What a wafer's Summary can export: its Summary report and its Data tables. The panel's own buttons and a host's Export menu both open these. `analyse` gives the report its findings when the wafer has no stats yet. */
export function waferExportActions(anchor: HTMLElement, params: WaferPanelParams, analyse?: () => StatsSummary | undefined): { openReport: (() => void) | null; openTables: (() => void) | null } {
  const {
    wafer, dies, yieldSummary, dataCoverage, hbinDefs, sbinDefs, testDefs, statsSummary, passBins, ringCount,
    binColors, onFindingClick, onSaveText, metadataFields, dieListOptions, onLocateDie, attributes,
  } = params;
  const openReport = (yieldSummary && dataCoverage)
    ? (): void => {
        void import('../stats/renderSummaryReport.js').then(({ renderWaferReportHtml }) => {
          const summary = statsSummary ?? analyse?.();
          openReportModal(renderWaferReportHtml({
            wafer, dies, yield: yieldSummary, dataCoverage,
            hbinDefs, sbinDefs, testDefs,
            passBins,
            ringCount,
          }, summary, { binColors, live: !!onFindingClick && !!statsSummary, dataColors: readDataColors(anchor) }), {
            anchor: anchor,
            onFinding: (id, handle) => showFindingFromReport(anchor, statsSummary?.findings ?? [], id, handle, onFindingClick),
          });
        });
      }
    : null;
  const openTables = ((dieListOptions?.enabled ?? true) && dies.length)
    ? (): void => {
        openDataTablesModal(anchor, {
          items: [{ label: wafer.metadata?.waferId !== undefined ? String(wafer.metadata.waferId) : 'this wafer', dies, wafer, passBins }],
          testDefs, ringCount, metadataFields, dieListOptions, onSaveText, onLocateDie, attributes,
        }, `Data tables — ${dies.length.toLocaleString()} dies`);
      }
    : null;

  return { openReport, openTables };
}

/** What a lot's Summary can export: the lot's Summary report and its Data tables. See {@link waferExportActions}. */
export function lotExportActions(anchor: HTMLElement, params: LotPanelParams): { openReport: () => void; openTables: (() => void) | null } {
  const {
    lotSummary, items, testDefs, passBins, ringCount: ringCountOpt, binColors, onFindingClick,
    onSaveText, dieListOptions, onLocateDie, attributes,
  } = params;
  const lot = new LotModel(items, { passBins, ringCount: ringCountOpt });
  const openReport = (): void => {
    // No `lotSummary` here — grouping, per-group analysis, and rendering
    // all happen inside renderLotSummaryReportHtml now (see its own doc
    // comment). The on-screen panel above still uses the pooled `lotSummary`
    // param for its own display, which is a separate, unaffected concern.
    void import('../stats/renderSummaryReport.js').then(({ renderLotReportHtml }) => {
      openReportModal(renderLotReportHtml(reportMapsFromItems(items, ringCountOpt, passBins), { binColors, live: !!onFindingClick, attributes, dataColors: readDataColors(anchor) }), {
        anchor,
        onFinding: (id, handle) => showFindingFromReport(anchor, lotSummary.findings, id, handle, onFindingClick),
      });
    });
  };
  const openTables = (dieListOptions?.enabled ?? true)
    ? (): void => {
        if (!lot.dies.length) return;
        openDataTablesModal(anchor, {
          items: lot.wafers.map(w => ({
            label: w.label, dies: w.dies, waferIndex: w.index, wafer: w.wafer, passBins: w.passBins, statsSummary: w.source.statsSummary,
          })),
          testDefs, ringCount: lot.ringCount, metadataFields: lot.metadataFields,
          dieListOptions, onSaveText, onLocateDie, attributes,
        }, `Data tables — ${lot.dies.length.toLocaleString()} dies across ${items.length} wafer${items.length === 1 ? '' : 's'}`);
      }
    : null;

  return { openReport, openTables };
}

/** The two exports as the Export menu lists them. */
export function exportActionList(a: { openReport: (() => void) | null; openTables: (() => void) | null }): ExportAction[] {
  const list: ExportAction[] = [];
  if (a.openReport) list.push({ label: 'Summary report', run: a.openReport });
  if (a.openTables) list.push({ label: 'Data tables', run: a.openTables });
  return list;
}

/**
 * Opens the Data tables (Statistics, Wafers for a lot, and Dies) in wmap's own
 * modal — the same tables as Insights' Data tab, over the wafer or lot this panel
 * describes, with Export CSV and Copy. It does not depend on Insights being
 * enabled: the tables are loaded on first use and built from the dies given.
 * The panel's "Data tables" button, single-wafer and lot alike.
 */
function openDataTablesModal(
  anchor: HTMLElement,
  input: Omit<DataTablesInput, 'doc' | 'view'>,
  title: string,
): void {
  // `anchor` (a live element from this render, the panel itself) is required,
  // not optional: without it `openOverlay` builds the modal onto bare `doc.body`,
  // which sits BEHIND a host's own native <dialog> (top layer) regardless of
  // z-index. `ownerDocument` is passed explicitly for the same reason as the
  // expand modal's: the anchor may live in a gallery card's own detached popup
  // window, and the table's injected styles must reach that document.
  const ownerDocument = anchor.ownerDocument;
  void import('./dataTab.js').then(({ renderDataTables }) => {
    // A row click closes the table and shows that die on the map it covers.
    let close: (() => void) | undefined;
    const locate = input.onLocateDie;
    const tables = renderDataTables({
      ...input, doc: ownerDocument, view: 'dies',
      onLocateDie: locate ? (die, waferIndex, testNumber) => { close?.(); locate(die, waferIndex, testNumber); } : undefined,
    });
    const handle = openModal({ title, onClose: () => tables.destroy(), anchor, ownerDocument, boxSize: { width: 'min(96vw, 1200px)', height: 'min(92vh, 780px)' } });
    close = () => handle.close();
    handle.contentWrap.appendChild(tables.el);
  });
}

/** Render lot-level content into the panel. Clears existing content. */
/** A gallery item as the lot report reads it — every field optional, since a slot may not have loaded. */
export type ReportItem = {
  label?: string; wafer?: Wafer; dies?: Die[]; passBins?: readonly number[]; ringCount?: number;
  hbinDefs?: BinDef[]; sbinDefs?: BinDef[]; testDefs?: TestDef[]; statsSummary?: StatsSummary;
};

/**
 * @internal Gallery items as report maps — the one conversion for the gallery's
 * and the lot panel's report buttons. A slot not yet loaded is skipped, but each
 * wafer keeps the label its position gives it, so a report names wafers exactly
 * as the cards do. `ringCount` fills in only for an item built without one; `passBins` only from the caller's own option, never a default.
 */
export function reportMapsFromItems(
  items: ReadonlyArray<ReportItem | null | undefined>,
  ringCount: number | undefined,
  /** For an item built without pass bins, from the caller's own `passBins` option. Never a built-in default: an item with neither is refused. */
  passBins?: readonly number[],
): ReportMap[] {
  return new LotModel(items, { passBins, ringCount }).wafers.flatMap(w => (w.source.wafer && w.source.dies ? [{
    ...w.source, wafer: w.source.wafer, dies: w.source.dies, label: w.label, passBins: [...w.passBins], ringCount: w.ringCount,
  }] : []));
}
