// ── Summary panel ───────────────────────────────────────────────────────────
// Always-available docked panel (toggled via the toolbar) showing metadata,
// yield, bin breakdown, ring/quadrant yield, test values, and findings for a
// single wafer or a lot — plus one combined "Report" button
// (`renderSummaryReportHtml`/`renderLotSummaryReportHtml`, which already
// embed findings). Imported by renderWaferMap and renderWaferGallery.
//
// Bin/ring/quadrant/test/yield numbers here and in the opt-in Insights tab
// (insightsTab.ts) intentionally read the same shared computation —
// `StatsSummary.stats.hardBinCounts`/`.perTestStats`/`.testSpecYield`
// (analyzeWaferMap) and `buildRegionYieldData` (stats/regions.ts) — so the
// two surfaces can show overlapping numbers (compact text here, charts
// there) without ever being able to drift apart.

import type { Wafer } from '../core/wafer.js';
import { isYieldEligibleDie, diePassStatus } from '../core/dies.js';
import { siteJudged, siteRule } from '../stats/overview.js';
import { getDieKey, type Die, type PositionedDie } from '../core/dies.js';
import { excludedCounts, testValue } from '../core/dieTable.js';
import { limitSetName } from '../renderer/valueFilter.js';
import { waferDisplayLabel } from '../core/waferLabel.js';
import { itemRingCount } from '../core/ringCount.js';
import { stackBinsAreData } from '../core/aggregates.js';
import { commonPassBins, itemPassBins, passBinsLabel, requirePassBins } from '../core/passBins.js';
import { binFieldOf, isParametricTest, type BinDef, type TestDef, type YieldSummary, type MetadataFieldDef } from '../renderer/buildWaferMap.js';
import { testLabel, markedTestLabel, unmarkedLabel, derivedFields, derivedKeyText, derivedCsvCell, isDerivedTest, DERIVED_CSV_HEADER } from '../renderer/testLabel.js';
import type { StatsFinding, StatsSummary, LotStatsSummary } from '../stats/types.js';
import { buildRingRegions, buildQuadrantRegions, buildReticlePositionRegions, buildRegionYieldData, diesInRegion, type RegionYieldDatum } from '../stats/regions.js';
import { computeFunctionalYield } from '../stats/analyzeWaferMap.js';
// The report builders are loaded when a report is opened, not with the map (see `openReportModal`'s callers):
// they are most of the report's markup and stylesheet, and a panel that is never exported to a report never needs them.
import type { ReportMap } from '../stats/renderSummaryReport.js';
import { buildSynthesis, groupedByField, isShapeItem, synthesisKey, synthesisSource, type Synthesis, type SynthesisItem, type SynthesisTarget } from '../stats/synthesis.js';
import { ICONS } from './icons.js';
import { SEVERITY_MARK, meterGlyphs, formatPoints, shortfallColor, LEVEL_WORD, itemCostText, shortfallStep } from '../stats/presentation.js';
import { buildPanelTable, QUANTITY_BAR, type PanelTableSort } from './panelTable.js';
import { regionYieldRows } from '../stats/yieldRows.js';
import { formatFindingTooltip } from '../stats/findingText.js';
import { buildFacetTable, attributeLabel, type FacetCuration, type FacetItem } from '../stats/facets.js';
import { commonMetadata } from '../stats/facets.js';
import { resolveMetadataColumns, type MetadataColumn } from '../stats/metadataColumns.js';
import { resolveBinColors, resolveBinColorsByWafer, type BinColors } from '../renderer/binColors.js';
import { NO_DATA_FILL } from '../renderer/colorMap.js';
import { classifySpec } from '../renderer/spec.js';
import { describeWaferPopulation, populationLabel } from '../stats/population.js';
import { buildWarningsBanner, collectWarnings, type WaferWarning } from './warnings.js';
export { buildWarningsBanner };
import { fmtRow, fmtAggregationMethod, fmtStackedLabel, plainBinTerms } from '../renderer/fmt.js';
import type { PlotMode } from '../renderer/buildView.js';
import { getUniqueTestNumbers } from '../renderer/buildView.js';
import { describeValues } from '../stats/math.js';
import { pooledTestStatsSteps, type CapabilityItem } from '../stats/capability.js';
import { worthItems } from '../stats/worthItems.js';
import { binBreakdownRows, binBreakdownTitle, binCountsFrom, totalOf } from '../stats/binRows.js';
import { poolFunctionalYield } from '../stats/testPassRate.js';
import { makeSegmented, chartSwatchCss } from './charts/chartShell.js';
import { SHADOW, MOTION, LEADING, TRACKING, wireControlHover, controlStyle, SPACE, RADIUS, FONT, CLR, sevColor, openModal, wireTooltip, menuLayerFor, closeWithAnchor, readDataColors, importanceMark, type ExportAction, type SaveTextHandler } from './toolbar.js';
import { openReportModal } from './guideWindow.js';
import type { DieListDisplayOptions } from './dieList.js';
import type { DataTablesInput } from './dataTab.js';
import { exportCsv, type CsvColumn } from './tableExport.js';
// Re-exported from its original home so existing importers keep working; the
// implementation now lives in core/utils.ts (see its comment).
export { csvField } from '../core/utils.js';
import { type Chunked, drain, maxOf, minOf, asList, toggleHighlight } from '../core/utils.js';
import { capabilityShade } from './cellShade.js';
import { metadataDisplayValue } from '../core/metadata.js';
import type { WaferMetadata } from '../core/metadata.js';

// ── Panel option type ─────────────────────────────────────────────────────────

export interface SummaryPanelOptions {
  /** Which side of the content area to place the panel. Default 'right'. */
  placement?: 'right' | 'left';
  /** Open the panel immediately on render without requiring the user to click the toolbar button. Default false. */
  defaultOpen?: boolean;
}

// ── Styles ────────────────────────────────────────────────────────────────────

const PANEL_BG    = CLR.panelBg;
const BORDER      = `1px solid ${CLR.menuBorder}`;
const LABEL_COLOR = CLR.label;
const VALUE_COLOR = CLR.value;
const TITLE_SIZE  = FONT.body;   // a heading is read, so it is body size, not the 10px it used to be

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
function el<K extends keyof HTMLElementTagNameMap>(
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

/**
 * A statistics table's export, for a host's one Copy / Export CSV row (the Data tab's Statistics view): its title, the
 * file name, and the columns and rows at full precision. Set on the table's element by the builders when the table is
 * not the docked panel's own.
 */
export interface TableCsv {
  title: string; fileName: string; build: () => { columns: CsvColumn<any>[]; rows: readonly unknown[] };
  /** Saves the CSV through the save hook the table was built with. */
  save: () => void | Promise<void>;
}
export const TABLE_CSV = new WeakMap<HTMLElement, TableCsv>();

function sectionTitle(label: string): HTMLDivElement {
  const d = el('div', {
    fontSize:      TITLE_SIZE,
    fontWeight:    '700',
    color:         LABEL_COLOR,
    marginBottom: SPACE.sm,
  }, label);
  return d;
}

/**
 * Per-panel UI state that must survive a re-render. Both `renderWaferSummaryContent`
 * and `renderLotSummaryContent` start with `panel.innerHTML = ''`, so anything held
 * only in the DOM (which section is collapsed, which bin type the bin section is
 * showing) is destroyed on every stats/plot-mode update. Keyed on the panel element
 * so a detached window's panel keeps its own state, and weakly so a torn-down panel
 * doesn't leak.
 */
interface PanelUiState {
  /** Section keys the user has explicitly collapsed. */
  collapsed: Set<string>;
  /** Bin-section override. `undefined` = follow the map's plot mode. */
  binMode?: 'hard' | 'soft';
  regionMode: 'ring' | 'quadrant' | 'reticleCell';
  waferSort: 'slot' | 'yield';
  /** Evidence lists under the items that the reader opened (by item key), kept across re-renders. */
  opened: Set<string>;
  /** Finding categories the reader opened, kept across re-renders. Every category starts closed. */
  categoriesOpen: Set<string>;
  /** The detail view shown in the panel's place, or null for the list. */
  detail: string | null;
  /** Each detail table's sort, by table. */
  sorts: Map<string, PanelTableSort>;
}

const PANEL_UI = new WeakMap<HTMLElement, PanelUiState>();

/**
 * Sections that start collapsed.
 *
 * Every section used to open expanded, which put seven of them in a 300px
 * column and pushed the ones people actually act on — findings, and the bin
 * breakdown that explains the colours on screen — below the fold behind two
 * dense tables. Collapsing the three reference sections lifts the rest without
 * REORDERING anything, which matters: the alternative considered was ordering
 * sections by plot mode, and having sections move between renders is
 * disorienting in a way a shorter panel is not.
 *
 * The three chosen are the ones read deliberately rather than scanned: regional
 * yield answers a question you have to already be asking, and the two test
 * tables are reference data that also exist in the CSV export, the summary
 * report and the Insights panels. What stays open is the population headline,
 * findings, per-wafer yield (a lot's own headline) and the bin breakdown.
 *
 * This is screen space, not work: content is still built and hidden with
 * `display: none`, so a collapsed section costs the same to render. Deferring
 * the build too would be a separate change — not every section goes through
 * `opts.render`, so there is no single place to hang it.
 */
const DEFAULT_COLLAPSED_SECTIONS = ['regionYield', 'testValues', 'functionalTests'] as const;

function panelUiState(panel: HTMLElement | undefined): PanelUiState {
  // No panel element means no persistence — the caller gets a throwaway state,
  // so seed it the same way or a detached render would disagree with a docked
  // one about what starts open.
  if (!panel) return { collapsed: new Set(DEFAULT_COLLAPSED_SECTIONS), regionMode: 'ring', waferSort: 'slot', opened: new Set(), categoriesOpen: new Set(), detail: null, sorts: new Map() };
  let s = PANEL_UI.get(panel);
  if (!s) {
    // Seeded once per panel element. Because the set records what is COLLAPSED,
    // seeding it is all "default collapsed" needs — and a user who opens one of
    // these removes it from the set, so their choice sticks across re-renders
    // exactly like a user-collapsed section already did, in both directions.
    s = { collapsed: new Set(DEFAULT_COLLAPSED_SECTIONS), regionMode: 'ring', waferSort: 'slot', opened: new Set(), categoriesOpen: new Set(), detail: null, sorts: new Map() };
    PANEL_UI.set(panel, s);
  }
  return s;
}

/** Collapsible section wrapper. Returns the outer container and the content div.
 *
 *  `opts.control` is a header-right slot for a section-scoped selector (the bin
 *  section's hard/soft, region's ring/quadrant, wafer yield's sort order). It is
 *  handed a `rerender` callback that rebuilds just this section's content, so a
 *  selector never needs a whole-panel re-render — which matters because the panel
 *  render functions are driven by the host's data, not by panel-local UI state.
 *
 *  `opts.stateKey` + `opts.panel` persist the collapsed flag across the
 *  `innerHTML = ''` that begins every re-render. */
function collapsibleSection(
  label: string,
  defaultOpen = true,
  opts?: {
    stateKey?: string;
    panel?: HTMLElement;
    control?: (rerender: () => void) => HTMLElement | null;
    /** Fills the content div. Required when `control` is used, so the control can rebuild it. */
    render?: (content: HTMLElement) => void;
    /** A few plain words at the header's end ("1 unusual"), read even while the section is collapsed. */
    note?: string;
  },
): { outer: HTMLDivElement; content: HTMLDivElement } {
  const outer = el('div');
  const ui = panelUiState(opts?.panel);
  if (opts?.stateKey && opts.panel) {
    defaultOpen = !ui.collapsed.has(opts.stateKey);
  }

  const toggle = document.createElement('button');
  toggle.type = 'button';
  Object.assign(toggle.style, {
    display:        'flex',
    alignItems:     'center',
    gap: SPACE.xs,
    width:          '100%',
    background:     'none',
    border:         'none',
    cursor:         'pointer',
    padding:        '0 0 6px',
    textAlign:      'left',
  });

  const arrow = el('span', {
    fontSize:    FONT.meta,   // ornament exemption (UI_STANDARDS.md type scale)
    color:       LABEL_COLOR,
    transition:  `transform ${MOTION.base}`,
    transform:   defaultOpen ? 'rotate(90deg)' : 'rotate(0deg)',
    display:     'inline-block',
    lineHeight:  LEADING.none,
    marginRight: '1px',
  }, '▶');

  const titleEl = el('span', {
    fontSize:      TITLE_SIZE,
    fontWeight:    '700',
    letterSpacing: TRACKING,
    textTransform: 'uppercase',
    color:         LABEL_COLOR,
    flex:          '1',
  }, label);

  // A section header is clickable, so it must react to being pointed at —
  // it had `cursor: pointer` and no hover of any kind. 'bare' keeps its
  // transparent resting background and only lifts it on hover.
  wireControlHover(toggle, 'bare');
  toggle.setAttribute('aria-expanded', defaultOpen ? 'true' : 'false');
  toggle.appendChild(arrow);
  toggle.appendChild(titleEl);

  if (opts?.note) {
    toggle.appendChild(el('span', { fontSize: FONT.body, color: LABEL_COLOR, whiteSpace: 'nowrap' }, opts.note));
  }

  const content = el('div');
  content.style.display = defaultOpen ? 'block' : 'none';

  let open = defaultOpen;
  toggle.addEventListener('click', () => {
    open = !open;
    content.style.display = open ? 'block' : 'none';
    arrow.style.transform = open ? 'rotate(90deg)' : 'rotate(0deg)';
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (opts?.stateKey && opts.panel) {
      if (open) ui.collapsed.delete(opts.stateKey);
      else ui.collapsed.add(opts.stateKey);
    }
  });

  // The control cannot live inside `toggle` — it is a <button>, and neither a
  // nested button nor a radio input is operable (or valid) inside one. Header
  // becomes a flex row: the toggle button takes the space, the control sits
  // beside it and swallows its own clicks so picking an option doesn't also
  // collapse the section.
  if (opts?.control) {
    const header = el('div', { display: 'flex', alignItems: 'center', gap: SPACE.sm });
    toggle.style.width = 'auto';
    toggle.style.flex  = '1';
    header.appendChild(toggle);
    const rerender = () => {
      content.innerHTML = '';
      opts.render?.(content);
    };
    const controlEl = opts.control(rerender);
    if (controlEl) {
      controlEl.style.marginBottom = '6px';
      controlEl.addEventListener('click', e => e.stopPropagation());
      header.appendChild(controlEl);
    }
    outer.appendChild(header);
  } else {
    outer.appendChild(toggle);
  }

  outer.appendChild(content);
  opts?.render?.(content);
  return { outer, content };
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
function progressRow(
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

/** Big stat card — used for yield % and total dies. `sublabel` renders as
 *  its own smaller line under the label, so qualifying context ("pass:
 *  bin 1") wraps as a deliberate second line instead of breaking a
 *  parenthetical mid-word at narrow panel widths. */
/** Row of `statCard`s. Drops the divider after the last one — a rule belongs
 *  between items, and a trailing one reads as an unfinished row. Call
 *  `finish()` once every card has been appended. */
function statCardRow(): HTMLDivElement & { finish(): void } {
  const row = el('div', { display: 'flex', gap: SPACE.sm, marginBottom: SPACE.md }) as HTMLDivElement & { finish(): void };
  row.finish = () => {
    const last = row.lastElementChild as HTMLElement | null;
    if (last) Object.assign(last.style, { borderRight: 'none', paddingRight: '0' });
  };
  return row;
}

function statCard(value: string, label: string, sublabel?: string): HTMLDivElement {
  // A readout, not a boxed card — matching the Insights population line. These
  // were bordered boxes on a surface that already has its own border and
  // background, so each one drew a second frame inside a frame and paid for it
  // in vertical space, in the narrowest column in the app. The rule between
  // them does the separating; `statCardRow` removes the trailing one.
  const card = el('div', {
    padding: `${SPACE.xxs} ${SPACE.md} ${SPACE.xxs} 0`,
    borderRight: BORDER,
    textAlign:   'center',
    flex:        '1',
  });
  const v = el('div', {
    // Heading tier, matching the Insights population line. The same readout
    // rendered at two sizes in two places is the drift this work exists to stop.
    fontSize:   FONT.heading,
    fontWeight: '700',
    color:      VALUE_COLOR,
    lineHeight: LEADING.tight,
  }, value);
  const lbl = el('div', {
    fontSize:   FONT.body,
    color:      LABEL_COLOR,
    marginTop: SPACE.xxs,
  }, label);
  card.appendChild(v);
  card.appendChild(lbl);
  if (sublabel) {
    card.appendChild(el('div', {
      fontSize: FONT.body,
      color:    LABEL_COLOR,
      opacity:  '0.85',
    }, sublabel));
  }
  return card;
}

/** Key-value row for metadata. */
function kvRow(key: string, value: string): HTMLDivElement {
  const row = el('div', {
    display:        'flex',
    justifyContent: 'space-between',
    fontSize:       FONT.body,
    gap: SPACE.md,
    marginBottom:   '3px',
  });
  const k = el('span', { color: LABEL_COLOR, flexShrink: '0' }, key);
  const v = el('span', { color: VALUE_COLOR, textAlign: 'right', fontWeight: '500', wordBreak: 'break-all' }, value);
  row.appendChild(k);
  row.appendChild(v);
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

const STRIP_BOX_STYLE: Partial<CSSStyleDeclaration> = {
  display:       'flex',
  flexDirection: 'column',
  gap: SPACE.sm,
  background:    CLR.menuBg,
  border:        `1px solid ${CLR.menuBorder}`,
  borderRadius:  RADIUS.container,
  padding: `${SPACE.sm} ${SPACE.lg}`,
  boxShadow:     SHADOW.panel,
  fontSize:      FONT.body,
  lineHeight:    LEADING.none,
  boxSizing:     'border-box',
  width:         '100%',
  minWidth:      '0',
};

/** `buildMetadataStripRow` wrapped in the boxed-strip chrome every
 *  standalone, always-visible metadata strip uses (border/background/shadow
 *  — the same look as the gallery legend strip). Not used by the gallery
 *  legend itself, which stacks a bin-swatch row inside the same box below
 *  the metadata row and so builds its own box around both rather than two
 *  nested boxes — that caller uses `buildMetadataStripRow` directly. */
export function buildMetadataStripBox(
  items: Array<{ metadata?: Record<string, unknown> }>,
  stacked?: MetadataStripStacked,
  options?: { facetableOnly?: boolean; curation?: Record<string, FacetCuration> },
): HTMLDivElement | null {
  const row = buildMetadataStripRow(items, stacked, options);
  if (!row) return null;
  const box = el('div', STRIP_BOX_STYLE);
  box.appendChild(row);
  return box;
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

/**
 * The single source of metadata display in the Summary panel — used by both
 * the single-wafer and lot paths, always built via `buildMetadataStripRow`/
 * `buildFacetTable` (the same function the gallery legend strip and Insights
 * header strip use) rather than reading `wafer.metadata` directly (drifts
 * from the strip's truncation/formatting) or `LotStatsSummary.lot`
 * (`analyzeWaferLot`'s first-wafer-wins field, which silently collapses any
 * field that varies across the lot to one wafer's value — see CLAUDE.md on
 * identifying aggregated populations). A population of one wafer is just a
 * facet table where every field has exactly one value, so the single-wafer
 * and lot panels can never render different content for the same
 * underlying metadata.
 */
export function buildMetadataInfoSection(
  items: Array<{ metadata?: Record<string, unknown> }>,
  stacked?: MetadataStripStacked,
): HTMLDivElement | null {
  const row = buildMetadataStripRow(items, stacked, { facetableOnly: items.length > 1 });
  if (!row) return null;
  const wrap = el('div');
  wrap.appendChild(sectionTitle('Wafer information'));
  wrap.appendChild(row);
  return wrap;
}

export function buildYieldSection(
  yieldSummary: YieldSummary,
  dataCoverage: { filledDies: number; totalDies: number; edgeExcludedDies: number; ratio: number },
  passBins: number[],
): HTMLDivElement {
  const wrap = el('div');
  wrap.appendChild(sectionTitle('Summary'));

  const cards = statCardRow();
  // yieldSummary.totalDies, not dataCoverage.totalDies: yield is deliberately
  // non-spatial (isYieldEligibleDie never checks position), so it already
  // includes coordinate-less dies with bin data — dataCoverage.totalDies is
  // scoped to positioned dies only (it's the map's fill-coverage denominator)
  // and would read misleadingly as "0" for a coordinate-less wafer sitting
  // right next to a non-zero Yield card.
  cards.appendChild(statCard(String(yieldSummary.totalDies), 'Total dies'));
  if (yieldSummary.partialDies > 0) {
    cards.appendChild(statCard(String(yieldSummary.partialDies), 'Partial'));
  }
  if (yieldSummary.yieldPercent !== null) {
    const binLabel = passBinsLabel([passBins]);
    cards.appendChild(statCard(`${yieldSummary.yieldPercent.toFixed(1)}%`, 'Yield', `pass: ${binLabel}`));
  }
  cards.finish();
  wrap.appendChild(cards);

  if (yieldSummary.edgeExcludedDies > 0) {
    wrap.appendChild(kvRow('Edge excluded (outer zone)', String(yieldSummary.edgeExcludedDies)));
  }

  return wrap;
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
function binRows(
  binCounts: Map<number, number>,
  binDefs: BinDef[] | undefined,
  colors: ReadonlyMap<number, string>,
  /** Bins of THIS type that pass — `BinColors.pass.hard`/`.soft`, never `passBins` for soft bins. */
  passing: Iterable<number>,
): HTMLDivElement[] {
  return binBreakdownRows(binCounts, binDefs, passing).map(row =>
    progressRow(`${row.label}  (${row.count})`, row.percent, colors.get(row.bin) ?? NO_DATA_FILL));
}

/**
 * The panels' bin section: identical bars to `buildBinSection`, wrapped in a
 * collapsible shell with a Hard/Soft selector.
 *
 * Which bin type it opens on is derived from the map's own plot mode, not from
 * which bin data happens to exist. The old rule (`hasHbin ? 'hard' : 'soft'`) meant
 * a soft-bin map always sat beside a hard-bin breakdown whenever both bin types
 * were present — the panel silently describing a different population from the one
 * on screen. `maplessSummary.ts` already derived this correctly from `plotMode`;
 * this makes all three call sites agree.
 *
 * The selector only appears when both bin types actually have data — a one-option
 * toggle is noise.
 */
export function buildBinBreakdownSection(params: {
  dies: Die[];
  hbinDefs?: BinDef[];
  sbinDefs?: BinDef[];
  /** The map's resolved bin colours (`View.binColors`). Omitted ⇒ resolved from `dies`. */
  binColors?: BinColors;
  hardCounts?: Record<number, number>;
  softCounts?: Record<number, number>;
  /** The map's active plot mode. `hardBin`/`softBin` pick the matching bin type. */
  plotMode?: PlotMode;
  /** The pass bins to resolve colours by, when `binColors` is omitted. Never defaulted: with neither the section is refused. */
  passBins?: number[];
  panel?: HTMLElement;
}): HTMLDivElement | null {
  const { dies, hbinDefs, sbinDefs, hardCounts, softCounts, plotMode, passBins, panel } = params;
  const binColors = params.binColors ?? resolveBinColors(dies, { passBins: requirePassBins({ passBins }, 'buildBinBreakdownSection'), hbinDefs, sbinDefs });

  const countsFor = (mode: 'hard' | 'soft'): Map<number, number> =>
    binCountsFrom(dies, mode, mode === 'hard' ? hardCounts : softCounts);

  const hardMap = countsFor('hard');
  const softMap = countsFor('soft');
  const hasHard = hardMap.size > 0;
  const hasSoft = softMap.size > 0;
  if (!hasHard && !hasSoft) return null;

  const ui = panelUiState(panel);
  // Precedence: an explicit user override, then the plot mode, then whichever
  // bin type has data at all.
  const fromPlotMode = plotMode === 'softBin' || plotMode === 'stackedSoftBins' ? 'soft'
                     : plotMode === 'hardBin' || plotMode === 'stackedBins'     ? 'hard'
                     : undefined;
  let mode: 'hard' | 'soft' = ui.binMode ?? fromPlotMode ?? (hasHard ? 'hard' : 'soft');
  if (mode === 'hard' && !hasHard) mode = 'soft';
  if (mode === 'soft' && !hasSoft) mode = 'hard';

  const counts  = mode === 'hard' ? hardMap : softMap;
  const binDefs = mode === 'hard' ? hbinDefs : sbinDefs;
  const total   = totalOf(counts);

  const { outer } = collapsibleSection(
    binBreakdownTitle(mode, total),
    true,
    {
      stateKey: 'bins',
      panel,
      render: content => {
        const colors = mode === 'hard' ? binColors.hard : binColors.soft;
        for (const row of binRows(counts, binDefs, colors, binColors.pass[mode])) content.appendChild(row);
      },
      control: (hasHard && hasSoft && panel)
        ? () => makeSegmented(
            [['hard', 'Hard', 'The physical sort result: where the part goes on the handler'], ['soft', 'Soft', 'The test program’s failure category: many soft bins can map to one hard bin']],
            mode,
            v => {
              ui.binMode = v as 'hard' | 'soft';
              // Rebuilds the whole section, not just its content: the title
              // carries the bin type and its own N, both of which change here.
              const replacement = buildBinBreakdownSection(params);
              if (replacement) outer.replaceWith(replacement);
            },
            panel.ownerDocument,
            true,
          )
        : undefined,
    },
  );
  return outer;
}

/**
 * Region yield as ONE section with a Ring/Quadrant selector, replacing the two
 * always-on stacked sections (`Ring Yield` + `Quadrant Yield`) this used to render.
 *
 * Ring is the default and quadrant is opt-in because they are not equally
 * informative. Ring yield tracks the edge roll-off that dominates real wafer maps
 * (85% core → 70% edge is routine, and is what the edge-local findings are about).
 * Quadrant yield averages over half the wafer twice and lands within a point or two
 * of the wafer mean on almost every lot — and in the case where a quadrant really
 * is asymmetric, the findings engine already reports it with a significance test
 * behind it, which four bare bars do not have. Between them they were consuming
 * eight rows of a 260px column to say one thing.
 *
 * Works uniformly for a single wafer (`diesByWafer: [dies]`, `allWafers: [wafer]`)
 * or a whole lot.
 */
export function buildRegionYieldPanelSection(params: {
  diesByWafer: Die[][];
  allWafers: Wafer[];
  ringCount: number;
  /** One set for every wafer, or a lookup by index into `allWafers` — see `buildRegionYieldData`. */
  passBins: readonly number[] | ((waferIndex: number) => readonly number[]);
  panel?: HTMLElement;
}): HTMLDivElement | null {
  const { diesByWafer, allWafers, ringCount, passBins, panel } = params;
  const ui = panelUiState(panel);

  // A reticle cell is a region only when the wafers carry a stepper field (`wafer.reticle`).
  const hasReticle = allWafers.some(w => w.reticle !== undefined);
  const builders = {
    ring: buildRingRegions,
    quadrant: buildQuadrantRegions,
    reticleCell: (dies: PositionedDie[], wafer: Wafer) => buildReticlePositionRegions(dies, wafer.reticle),
  };
  const build = (family: 'ring' | 'quadrant' | 'reticleCell') => buildRegionYieldData(diesByWafer, allWafers, ringCount, passBins, builders[family]);

  // Nothing to show at all if neither family resolves (no positioned dies).
  if (!build('ring').length && !build('quadrant').length) return null;

  // A remembered Reticle cell choice does not outlive the reticle it was made for.
  const family = ui.regionMode === 'reticleCell' && !hasReticle ? 'ring' : ui.regionMode;
  const { outer } = collapsibleSection(
    family === 'ring' ? 'Ring Yield' : family === 'quadrant' ? 'Quadrant Yield' : 'Reticle Cell Yield',
    true,
    {
      stateKey: 'regionYield',
      panel,
      render: content => {
        const data = build(family);
        if (!data.length) {
          content.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR }, 'No positioned dies for this breakdown.'));
          return;
        }
        // Each region against the yield of everything it divides, as the report's tables do.
        for (const { label, n, yieldPercent, delta, step } of regionYieldRows(data).rows) {
          content.appendChild(progressRow(`${label} (N=${n})`, yieldPercent, undefined, undefined, undefined, { delta, step }));
        }
      },
      control: panel
        ? () => makeSegmented(
            [['ring', 'Ring', 'Concentric bands from the centre to the edge'], ['quadrant', 'Quadrant', 'The four quarters of the wafer'],
             ...(hasReticle ? [['reticleCell', 'Reticle cell', 'Each position within the stepper field, counting every field']] as Array<[string, string, string]> : [])],
            family,
            v => {
              ui.regionMode = v as 'ring' | 'quadrant' | 'reticleCell';
              // Whole-section rebuild: the title names the family.
              const replacement = buildRegionYieldPanelSection(params);
              if (replacement) outer.replaceWith(replacement);
            },
            panel.ownerDocument,
            true,
          )
        : undefined,
    },
  );
  return outer;
}

/** Lot overview — wafer count and the lot's yield (`stats.yield`). Metadata is a
 *  separate section (`buildMetadataInfoSection`) built from the lot's own
 *  items, not from `lotSummary.lot` — see that function's doc comment. */
export function buildLotOverviewSection(
  lotSummary: LotStatsSummary,
  /** Per-wafer summaries, for the analysed/excluded die tally below. */
  perWaferSummaries: StatsSummary[] = [],
): HTMLDivElement {
  const wrap = el('div');
  const population = describeWaferPopulation(lotSummary.perWafer.map(pw => pw.summary.wafer));
  wrap.appendChild(sectionTitle(population.lotId !== undefined ? 'Lot summary' : 'Summary'));

  const cards = statCardRow();
  cards.appendChild(statCard(String(lotSummary.stats.waferCount), 'Wafers'));

  // The lot's yield: passing dies over tested dies, summed over the wafers (`stats.yield`). The one lot
  // yield every surface shows, so the panel, Insights, the reports and the findings headline agree.
  const lotYield = lotSummary.stats.yield;
  if (lotYield) cards.appendChild(statCard(`${lotYield.yieldPercent.toFixed(1)}%`, 'Yield'));
  cards.finish();
  wrap.appendChild(cards);

  // The lot panel's population, which it previously never stated at all — it
  // showed a wafer count and a percentage over an unnamed set of dies. The rule
  // in CLAUDE.md is that an aggregated or filtered population must be identified.
  if (perWaferSummaries.length) {
    const analysed = perWaferSummaries.reduce((a, s) => a + s.stats.analyzedDies, 0);
    const excluded = perWaferSummaries.reduce((a, s) => a + s.stats.excludedDies, 0);
    if (analysed || excluded) {
      wrap.appendChild(kvRow(
        'Dies analysed',
        excluded ? `${analysed.toLocaleString()} (${excluded.toLocaleString()} excluded)` : analysed.toLocaleString(),
      ));
    }
  }

  return wrap;
}


/** Full descriptive-stats row used by the Test Values table. */
interface TestStatRow {
  testNumber: number;
  min: number;
  max: number;
  mean: number;
  count: number;
  stddev: number;
  median: number;
  q1: number;
  q3: number;
}

function computeDescriptive(vals: number[]): Omit<TestStatRow, 'testNumber'> {
  return describeValues(Float64Array.from(vals));
}

/**
 * Identity context stamped onto a per-test CSV export, so a file that has
 * left the app still says which wafer(s) it describes. Die-level metadata is
 * deliberately absent from these two exports: a row here aggregates over many
 * dies, so no single die-level value exists, and printing one would be a
 * false claim about the data.
 */
export interface CsvExportContext {
  /** Single-wafer export: one constant leading column per field. */
  waferMetadata?: WaferMetadata;
  /**
   * Pooled (lot) export: only fields identical across every wafer are
   * emitted, via `commonMetadata` — so a mixed-lot pool prints no false
   * "Lot" column.
   */
  perWaferMetadata?: WaferMetadata[];
  /** Plain-language population size, e.g. "all dies of 12 wafers". Appended to the
   *  section title and emitted as a `Population` CSV column. */
  populationLabel?: string;
}

/** Resolve `CsvExportContext` into leading identity columns for a per-test
 *  CSV — wafer-scoped only, `dies: []` so no die column is ever produced.
 *  `reservedLabels` are the export's own column names (Test, Unit, N, …). */
function resolveCsvIdentityColumns(csv: CsvExportContext | undefined, reservedLabels: string[]): MetadataColumn[] {
  if (!csv) return [];
  const waferMetadata = csv.waferMetadata
    ?? (csv.perWaferMetadata ? commonMetadata(csv.perWaferMetadata.map(m => ({ metadata: m }))) : undefined);
  if (!waferMetadata || !Object.keys(waferMetadata).length) return [];
  return resolveMetadataColumns({
    // 'identity', not the default 'auto'. These are IDENTITY columns — the point
    // is that a file which has left the app still says which wafer(s) it
    // describes. A host mapping an STDF header into wafer metadata also carries
    // WCR geometry (Center X/Y, Die Ht/Wid, Pos X/Y, Wafr Siz, Wf Flat, Wf Units,
    // Job Rev), and 'auto' stamped every one of them as a constant leading column
    // on every row — fifteen columns before the first statistic, none of which
    // identified anything. The die list keeps 'auto': it is a raw-dies dump where
    // the full context is the point.
    waferMetadata, waferKeys: 'identity', waferPlacement: 'csv', reservedLabels,
  }).columns;
}

/** Population column value, when the export describes a pooled set. Documented on
 *  `CsvExportContext.populationLabel` from the start but never actually emitted —
 *  so a pooled file (every test showing one big N) carried nothing saying it was
 *  pooled rather than one wafer's. */
function csvPopulationColumn(csv: CsvExportContext | undefined): MetadataColumn[] {
  if (!csv?.populationLabel) return [];
  return [{
    key: 'population', label: 'Population', scope: 'wafer',
    constant: csv.populationLabel,
    // These exports have no die rows — every value is the column's constant.
    get: () => csv.populationLabel!,
    csvOnly: true,
  }];
}

/**
 * {@link buildTestSectionSteps}, run straight through — the entry for every
 * caller that is not staging its render across tasks.
 */
export function buildTestSection(...args: Parameters<typeof buildTestSectionSteps>): HTMLDivElement | null {
  return drain(buildTestSectionSteps(...args));
}

/**
 * @internal The Test Values table as a {@link Chunked} computation: one step per
 * test for the descriptive statistics, plus the steps of the capability pass it
 * delegates to. This is the single largest piece of work in either summary
 * panel — at lot scale it scans the pooled dies once per test and sorts every
 * test's values — so it is the one that has to be interruptible for the panel
 * not to block the main thread for seconds at a time.
 */
export function* buildTestSectionSteps(
  dies: Die[],
  testDefs: TestDef[] | undefined,
  fallbackFormat?: 'si' | 'engineering',
  /**
   * When supplied, each test's descriptive stats and spec-yield are read from
   * `.perTestStats`/`.testSpecYield` (already computed once by
   * `analyzeWaferMap`, or pooled across a lot by `buildLotTestSection`)
   * instead of re-scanning `dies`. A test falls back to a raw-die scan when
   * it's missing from `perTestStats` entirely, or when `stddev`/`median`/
   * `q1`/`q3` weren't included (e.g. lot pooling, which can reconstruct
   * min/max/mean/count exactly across wafers but not quantiles — see
   * `buildLotTestSection`'s doc comment). Structurally a subset of
   * `StatsSummary['stats']`, so a real `StatsSummary` can be passed directly.
   */
  precomputedTestStats?: {
    perTestStats?: Array<{
      testNumber: number; min: number; max: number; mean: number; count: number;
      stddev?: number; median?: number; q1?: number; q3?: number;
    }>;
    testSpecYield?: Array<{ testNumber: number; totalDies: number; yieldPercent: number | null; failLowDies?: number; failHighDies?: number }>;
  },
  /** Optional host hook for the "Export CSV" button — see `saveTextFile` (toolbar.ts). */
  onSaveText?: SaveTextHandler,
  /** Wafer identity to stamp on the CSV export. See {@link CsvExportContext}. */
  csv?: CsvExportContext,
  /**
   * Population for the Ppk column — one item per wafer (see `stats/capability.ts`).
   * Passing `[{ dies }]` for a single wafer is correct. Omit to drop the column.
   */
  capabilityItems?: CapabilityItem[],
  /** Panel element owning the collapsed state. Omit for a stateless render. */
  panel?: HTMLElement,
  /**
   * On-screen column set.
   *
   * `'compact'` (Test / N / Mean / Ppk / Spec yield) exists for the docked Summary
   * panel's 260px column, where the full set meant four visible columns and a
   * horizontal scrollbar nested inside a vertical one. `'full'` adds the
   * descriptive statistics back and is the DEFAULT, because every other consumer
   * — the Insights Overview card above all — has the width to show them, and
   * silently trimming a full-width table to a narrow surface's budget loses real
   * information for no benefit. The CSV export always carries every column
   * regardless.
   */
  columns: 'compact' | 'full' = 'full',
): Chunked<HTMLDivElement | null> {
  const activeDies = dies.filter(d => isYieldEligibleDie(d));
  const perTestStatsByNumber = new Map((precomputedTestStats?.perTestStats ?? []).map(s => [s.testNumber, s]));
  const specYieldByNumber = new Map((precomputedTestStats?.testSpecYield ?? []).map(s => [s.testNumber, s]));

  // Build a unified list of { testNumber, name, unit } from testDefs when present,
  // or from the testNumber keys found in die.testValues when absent.
  type TestEntry = { testNumber: number; name: string; unit?: string; limitLow?: number; limitHigh?: number; limitLowInclusive?: boolean; limitHighInclusive?: boolean; derived?: true; expression?: string };
  let entries: TestEntry[];

  if (testDefs?.length) {
    // Functional (pass/fail) tests are excluded — every column in this table
    // (mean/σ/median/quartiles) is a parametric statistic.
    entries = testDefs
      .filter(isParametricTest)
      // `derived`/`expression` travel with the entry: this table prints a mean
      // and a sigma per test, and a derived quantity must not read as a
      // measured one here any more than it may in the capability grid.
      .map(def => ({
        testNumber: def.testNumber, name: def.name, unit: def.unit,
        limitLow: def.limitLow, limitHigh: def.limitHigh,
        limitLowInclusive: def.limitLowInclusive, limitHighInclusive: def.limitHighInclusive,
        ...derivedFields(def),
      }));
  } else {
    const testNumbers = getUniqueTestNumbers(activeDies);
    entries = testNumbers.map(tn => ({ testNumber: tn, name: testLabel(undefined, tn) }));
  }

  if (!entries.length) return null;

  const entriesWithData = entries.filter(e =>
    activeDies.some(d => {
      const v = testValue(d, e.testNumber);
      return v !== undefined && isFinite(v);
    })
  );
  if (!entriesWithData.length) return null;

  const hasAnyLimit = entriesWithData.some(e => e.limitLow !== undefined || e.limitHigh !== undefined);

  // One resolved row per test — computed once, shared by both the on-screen
  // table and the CSV export so the two can never drift apart.
  type ResolvedRow = {
    entry: TestEntry;
    stats: TestStatRow;
    specYieldPct: number | null;
    specN: number;
    /** Dies below the low limit and above the high limit. */
    below: number | undefined;
    above: number | undefined;
  };
  const rows: ResolvedRow[] = [];

  const hasFullStats = (p?: { stddev?: number; median?: number; q1?: number; q3?: number }): boolean =>
    !!p && p.stddev !== undefined && p.median !== undefined && p.q1 !== undefined && p.q3 !== undefined;
  const hasLimit = (e: TestEntry): boolean => e.limitLow !== undefined || e.limitHigh !== undefined;

  // ── One pooled pass over the dies, for everything below that needs them ──
  //
  // The Ppk column, the descriptive statistics and the spec-yield tally all
  // read the same values off the same dies, and each used to walk them
  // separately — three O(dies x tests) passes, which on a 50-wafer lot of
  // 4,000 dies x 100 tests was the whole of a 41 s panel render. They now
  // share `pooledTestStatsSteps`, which collects each test's values once,
  // sorts them once, and derives all three.
  //
  // Skipped entirely when nothing actually needs the dies: a single wafer whose
  // `analyzeWaferMap` summary already carries full per-test statistics and spec
  // yields, with no Ppk column asked for, must not pay for a pass. Without
  // `testDefs` there is nothing for it to key on either (the entries came from
  // the dies' own keys), and those tests keep the raw scan below.
  const wantsPpk = !!(capabilityItems?.length && testDefs?.length);
  const needsPooledDies = wantsPpk || entriesWithData.some(e =>
    !hasFullStats(perTestStatsByNumber.get(e.testNumber))
    || (hasLimit(e) && !specYieldByNumber.has(e.testNumber)));
  const pooled = (needsPooledDies && testDefs?.length)
    ? yield* pooledTestStatsSteps(capabilityItems ?? [{ dies }], testDefs)
    : undefined;

  for (const entry of entriesWithData) {
    yield;
    const precomputed = perTestStatsByNumber.get(entry.testNumber);
    // The pooled pass counted these; `undefined` for a test it did not cover.
    const pooledSpec = pooled?.specTally.get(entry.testNumber);
    const pooledStats = pooled?.stats.get(entry.testNumber);
    // One scan of the dies for this test — the last resort, for a test no
    // precomputed summary and no pooled pass covered.
    const scanValues = (): number[] => activeDies
      .map(d => testValue(d, entry.testNumber))
      .filter((v): v is number => v !== undefined && isFinite(v));

    let stats: TestStatRow;
    if (hasFullStats(precomputed)) {
      const p = precomputed!;
      stats = {
        testNumber: entry.testNumber, min: p.min, max: p.max, mean: p.mean, count: p.count,
        stddev: p.stddev!, median: p.median!, q1: p.q1!, q3: p.q3!,
      };
    } else if (pooledStats) {
      stats = { testNumber: entry.testNumber, ...pooledStats };
    } else {
      const vals = scanValues();
      if (!vals.length) continue;
      stats = { testNumber: entry.testNumber, ...computeDescriptive(vals) };
    }

    let specYieldPct: number | null = null;
    let specN = 0;
    let below: number | undefined = 0, above: number | undefined = 0;
    if (hasLimit(entry)) {
      const specYieldEntry = specYieldByNumber.get(entry.testNumber);
      if (specYieldEntry) {
        ({ yieldPercent: specYieldPct, totalDies: specN, failLowDies: below, failHighDies: above } = specYieldEntry);
      } else if (pooledSpec) {
        specN = pooledSpec.n;
        below = pooledSpec.low; above = pooledSpec.high;
        specYieldPct = specN > 0 ? ((specN - pooledSpec.fail) / specN) * 100 : null;
      } else {
        // No precomputed summary and no pooled pass for this test — the last
        // resort, one scan of the dies for this test alone.
        const vals = scanValues();
        for (const v of vals) {
          const c = classifySpec(v, entry);
          if (c === 'failLow') below++; else if (c === 'failHigh') above++;
        }
        const specFail = below + above;
        specN = vals.length;
        specYieldPct = vals.length > 0 ? ((vals.length - specFail) / vals.length) * 100 : null;
      }
    }

    rows.push({ entry, stats, specYieldPct, specN, below, above });
  }
  if (!rows.length) return null;

  // Ppk per test, out of the pooled pass above — the same
  // `pooledTestStatsSteps` computation behind `buildCapabilityData`, which the
  // Insights capability panel and the summary report use, not a local mean/σ
  // division, so the three surfaces cannot disagree.
  //
  // Ppk, not Cpk, and deliberately. Cp/Cpk use the pooled WITHIN-wafer stddev;
  // on the single-wafer panel there is exactly one subgroup, so `stdWithin` and
  // `stdOverall` are the same sample variance and `cpk === ppk` identically —
  // labelling that column "Cpk" would name a short-term index that the data does
  // not contain. On the lot panel the two genuinely differ, and Ppk is the honest
  // one: Cpk excludes wafer-to-wafer shift, which at wafer test is often the
  // dominant variance component, so it flatters exactly the failure mode most
  // worth seeing. It also matches `buildCapabilityData`'s own worst-Ppk-first
  // ordering, which the Insights capability panel renders. The Cpk/Ppk pair is a
  // real drift diagnostic, but it needs two columns and lives in the summary
  // report (`renderSummaryReport.ts`'s capability section prints all four).
  //
  // Needs BOTH limits (`hasSpec`); single-sided tests get no index and render '—'.
  //
  // `wantsPpk` gates it HERE, not in the pooled pass: the pass always derives
  // capability (it is a few quantile lookups on an array it has already sorted)
  // so that one memoised result serves the panel, the Insights capability chart
  // and the summary report alike. Whether this table shows a Ppk column is this
  // table's decision — it needs the lot as its population, which is exactly
  // what `capabilityItems` supplies.
  const ppkByTest = new Map<number, number | null>();
  for (const d of (wantsPpk ? pooled?.capability : undefined) ?? []) {
    if (d.hasSpec) ppkByTest.set(d.testNumber, d.ppk);
  }
  const hasPpk = ppkByTest.size > 0;

  // N in the section title when every test shares it, which is the common case
  // (all tests run on all dies) — a whole column repeating "2873" 6 times inside a
  // 260px panel. Kept as a column only when counts actually differ, which is
  // itself the interesting case and was previously invisible among identical values.
  const counts = new Set(rows.map(r => r.stats.count));
  const uniformN = counts.size === 1 ? rows[0].stats.count : null;
  // Values the value filter took out: shown, never silent. A per-test column when
  // any test lost values, and the total (with the limit set) beside N in the title.
  const excl = excludedCounts(activeDies);
  const exclOf = (tn: number): number => excl?.counts.get(tn) ?? 0;
  const exclTotal = excl ? [...excl.counts.values()].reduce((a, b) => a + b, 0) : 0;

  const outer = el('div');

  const headerRow = el('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACE.sm });
  const nNote = (uniformN !== null ? ` · N=${uniformN.toLocaleString()}` : '')
    + (excl ? ` · ${exclTotal.toLocaleString()} outside ${limitSetName(excl.by)} excluded` : '');
  const titleText = csv?.populationLabel
    ? `Test values  (${rows.length}) — ${csv.populationLabel}${nNote}`
    : `Test values  (${rows.length})${nNote}`;
  const title = sectionTitle(titleText);
  title.style.marginBottom = '0';
  headerRow.appendChild(title);

  const buildCsv = () => {
    // Values are written as plain numbers at full precision (tableCsv.ts), not in
    // the screen's formatting. Units are per-test (the "Unit" column) rather than
    // baked into each value, so every value column is one consistent kind of cell.
    type Row = typeof rows[number];
    const data: CsvColumn<Row>[] = [
      { header: 'Test', get: r => r.entry.name },
      { header: 'Unit', get: r => r.entry.unit ?? '' },
      { header: 'N', get: r => r.stats.count },
      ...(excl ? [{ header: `Excluded (outside ${limitSetName(excl.by)})`, get: (r: Row) => exclOf(r.entry.testNumber) }] : []),
      { header: 'Min', get: r => r.stats.min },
      { header: 'Q1', get: r => r.stats.q1 },
      { header: 'Median', get: r => r.stats.median },
      { header: 'Mean', get: r => r.stats.mean },
      { header: 'Q3', get: r => r.stats.q3 },
      { header: 'Max', get: r => r.stats.max },
      { header: 'Std dev', get: r => r.stats.stddev },
    ];
    if (hasPpk) {
      data.push({ header: 'Ppk', get: r => {
        const ppk = ppkByTest.get(r.entry.testNumber);
        return ppk === undefined || ppk === null ? '' : ppk.toFixed(3);
      } });
    }
    // `Spec Yield N` only when it can actually differ from the row's own `N` —
    // otherwise it repeated the same number in two adjacent columns on every row.
    // It CAN differ: a die with a value but no verdict counts toward N and not
    // toward the spec population, so the column is kept whenever that happens.
    const specNDiffers = rows.some(r => r.specYieldPct !== null && r.specN !== r.stats.count);
    if (hasAnyLimit) {
      data.push(
        { header: 'Lo limit', get: r => r.entry.limitLow },
        { header: 'Hi limit', get: r => r.entry.limitHigh },
        { header: 'Below lo', get: r => r.entry.limitLow !== undefined ? r.below ?? '' : '' },
        { header: 'Above hi', get: r => r.entry.limitHigh !== undefined ? r.above ?? '' : '' },
        { header: 'Limit yield %', get: r => r.specYieldPct !== null ? r.specYieldPct.toFixed(1) : '' },
      );
      if (specNDiffers) {
        data.push({ header: 'Limit yield N', get: r => (r.entry.limitLow !== undefined || r.entry.limitHigh !== undefined) ? r.specN : '' });
      }
    }
    // Derived tests are stated as data, not a glyph: a CSV has no key, and it
    // goes to tools that will otherwise treat the value as measured. Only when
    // some row is derived, so a measured-only export keeps its columns.
    if (rows.some(r => isDerivedTest(r.entry))) {
      data.push({ header: DERIVED_CSV_HEADER, get: r => derivedCsvCell(r.entry) });
    }
    const idCols = [...resolveCsvIdentityColumns(csv, data.map(c => c.header)), ...csvPopulationColumn(csv)];
    return { columns: [...idCols.map(c => ({ header: c.label, get: () => c.constant ?? '' })), ...data] as CsvColumn<any>[], rows };
  };
  // The docked Summary panel (which owns its collapsed state, so passes `panel`) does not export: Data tables opens the
  // same tables with Export CSV and Copy. A stateless build (the Data tab's Statistics view) registers its export, and the
  // view's own Copy / Export CSV row offers it.
  if (panel === undefined) { outer.dataset.wmapTableCsv = 'test-values'; TABLE_CSV.set(outer, { title: 'Test values', fileName: 'test-values.csv', build: buildCsv, save: () => { const b = buildCsv(); return exportCsv(b.columns, b.rows, 'test-values.csv', onSaveText); } }); }
  outer.appendChild(headerRow);

  const table = el('table', {
    width:         '100%',
    borderCollapse: 'collapse',
    fontSize:      FONT.body,
  });
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  // Deliberately NOT the CSV's twelve columns. Twelve columns in a 260px panel
  // meant four were visible and the rest sat behind a horizontal scrollbar nested
  // inside a vertical one — unreadable, and duplicated in three places that do
  // have the width (the summary report, the CSV export, and the Insights
  // boxplot/capability panels). What survives is what drives a decision: the
  // centre of the distribution, how capable the process is against its spec, and
  // what fraction of dies made it. The full table is one click away in the report.
  const headers = ['Test'];
  if (uniformN === null) headers.push('N');
  if (excl) headers.push('Excl.');
  if (columns === 'full') headers.push('Min', 'Q1', 'Median');
  headers.push('Mean');
  if (columns === 'full') headers.push('Q3', 'Max', 'Std dev');
  if (hasPpk) headers.push('Ppk');
  if (columns === 'full' && hasAnyLimit) headers.push('Lo limit', 'Hi limit', 'Below lo', 'Above hi');
  if (hasAnyLimit) headers.push('Limit yield');
  for (const h of headers) {
    const th = el('th', {
      textAlign:    h === 'Test' ? 'left' : 'right',
      // Body size at 600: a column heading is read to know what the numbers are, so it is never below the body
      // size. The weight, the letter spacing and the muted colour keep it quieter than the data under it.
      fontWeight:   '600',
      fontSize:     FONT.body,
      color:        LABEL_COLOR,
      padding:      '3px 8px 5px',
      borderBottom: `1px solid ${CLR.menuBorder}`,
      whiteSpace:   'nowrap',
    }, h);
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');

  for (const { entry, stats, specYieldPct, specN, below, above } of rows) {
    // One unit for the row: its quartiles, spread and limits beside each other read as one scale.
    const f = fmtRow(stats.median, entry.unit, entry.name, fallbackFormat);

    const row = document.createElement('tr');
    const cell = (text: string, align: 'left' | 'right' = 'right', shade?: string) => {
      const td = el('td', {
        textAlign:   align,
        ...(shade ? { background: shade } : {}),
        padding: `${SPACE.xs} ${SPACE.md}`,
        borderBottom: `1px solid ${CLR.menuBorder}`,
        // CLR.text, not VALUE_COLOR. `value` is the deliberately darker emphasis
        // shade for headings and big stat figures; applying it to every cell of
        // a table makes the whole table read as emphasised, which is the same as
        // none of it being emphasised.
        color:       CLR.text,
        whiteSpace:  'nowrap',
      }, text);
      row.appendChild(td);
    };
    cell(markedTestLabel(entry, entry.testNumber), 'left');
    if (uniformN === null) cell(`${stats.count}`);
    if (excl) cell(exclOf(entry.testNumber) > 0 ? `${exclOf(entry.testNumber)}` : '—');
    if (columns === 'full') { cell(f(stats.min)); cell(f(stats.q1)); cell(f(stats.median)); }
    cell(f(stats.mean));
    if (columns === 'full') { cell(f(stats.q3)); cell(f(stats.max)); cell(f(stats.stddev)); }
    if (hasPpk) {
      const ppk = ppkByTest.get(entry.testNumber);
      cell(ppk === undefined || ppk === null ? '—' : ppk.toFixed(2), 'right', capabilityShade(ppk));
    }
    if (columns === 'full' && hasAnyLimit) {
      cell(entry.limitLow  !== undefined ? f(entry.limitLow)  : '—');
      cell(entry.limitHigh !== undefined ? f(entry.limitHigh) : '—');
      cell(entry.limitLow  !== undefined && below !== undefined ? below.toLocaleString('en-GB') : '—');
      cell(entry.limitHigh !== undefined && above !== undefined ? above.toLocaleString('en-GB') : '—');
    }
    if (hasAnyLimit) {
      // The per-test spec N is dropped from the cell when it equals the section's
      // own N — same reasoning as the N column above.
      cell(specYieldPct !== null
        ? (uniformN !== null && specN === uniformN ? `${specYieldPct.toFixed(1)}%` : `${specYieldPct.toFixed(1)}% (N=${specN})`)
        : '—');
    }

    tbody.appendChild(row);
  }
  table.appendChild(tbody);

  const scroll = el('div', { overflowX: 'auto' });
  scroll.appendChild(table);
  const tableBlock = withDerivedKey(scroll, rows.map(r => ({ label: r.entry.name, ...derivedFields(r.entry) })));

  // Collapsible only when a panel owns the state; the report and any other
  // stateless consumer keep the flat title + table they had.
  if (!panel) {
    outer.appendChild(tableBlock);
    return outer;
  }
  // Reuse the section shell rather than the local header row: the title becomes
  // the shell's label (so collapsing hides the table, not the title) and Export
  // CSV becomes its header control.
  headerRow.remove();
  const { outer: shell } = collapsibleSection(titleText, true, {
    stateKey: 'testValues',
    panel,
    render: content => content.appendChild(tableBlock),
  });
  return shell;
}

/**
 * "Functional Tests" section — one row per functional (`testType: 'F'`) test
 * with pass/fail counts and pass rate. The functional counterpart of
 * `buildTestSection`, which shows parametric statistics functional tests are
 * excluded from. Shared by the Summary panel, the Insights Overview tab, and
 * the pooled lot variant (`buildLotFunctionalSection`).
 *
 * `precomputed` takes `StatsSummary.stats.functionalYield` (already computed
 * by `analyzeWaferMap`, or pooled by `buildLotFunctionalSection`); without it
 * the rows are computed from `dies` via `computeFunctionalYield`, so both
 * paths share one computation.
 */
export function buildFunctionalTestSection(
  dies: Die[],
  testDefs: TestDef[] | undefined,
  precomputed?: NonNullable<StatsSummary['stats']['functionalYield']>,
  /** Optional host hook for the "Export CSV" button — see `saveTextFile` (toolbar.ts). */
  onSaveText?: SaveTextHandler,
  /** Wafer identity to stamp on the CSV export. See {@link CsvExportContext}. */
  csv?: CsvExportContext,
  /** Panel element owning the collapsed state. Omit for a stateless render. */
  panel?: HTMLElement,
): HTMLDivElement | null {
  const rows = precomputed ?? computeFunctionalYield(dies, testDefs);
  if (!rows?.length) return null;

  // Same N treatment as the parametric table: hoisted to the title when every
  // functional test shares it. The pass-rate cell also used to re-print it as
  // "(N=2873)" beside an N column already showing 2873 — the same number three
  // times across one row. Computed before the title because the title carries it,
  // on the stateless path too: dropping the column without hoisting the value
  // would lose the population outright.
  const fnCounts = new Set(rows.map(r => r.totalDies));
  const fnUniformN = fnCounts.size === 1 ? rows[0].totalDies : null;
  const fnNote = fnUniformN !== null ? ` · N=${fnUniformN.toLocaleString()}` : '';

  const outer = el('div');

  const headerRow = el('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACE.sm });
  const titleText = csv?.populationLabel
    ? `Functional tests  (${rows.length}) — ${csv.populationLabel}${fnNote}`
    : `Functional tests  (${rows.length})${fnNote}`;
  const title = sectionTitle(titleText);
  title.style.marginBottom = '0';
  headerRow.appendChild(title);

  const buildCsv = () => {
    type Row = typeof rows[number];
    const data: CsvColumn<Row>[] = [
      { header: 'Test', get: r => unmarkedLabel(r.label) },
      { header: 'N', get: r => r.totalDies },
      { header: 'Pass', get: r => r.passDies },
      { header: 'Fail', get: r => r.failDies },
      { header: 'Pass Rate %', get: r => r.passRatePercent !== null ? r.passRatePercent.toFixed(1) : '' },
    ];
    // As the parametric export: plain names, and the derivation as a column.
    if (rows.some(r => isDerivedTest(r))) data.push({ header: DERIVED_CSV_HEADER, get: r => derivedCsvCell(r) });
    const idCols = [...resolveCsvIdentityColumns(csv, data.map(c => c.header)), ...csvPopulationColumn(csv)];
    return { columns: [...idCols.map(c => ({ header: c.label, get: () => c.constant ?? '' })), ...data] as CsvColumn<any>[], rows };
  };
  if (panel === undefined) { outer.dataset.wmapTableCsv = 'functional-tests'; TABLE_CSV.set(outer, { title: 'Functional tests', fileName: 'functional-tests.csv', build: buildCsv, save: () => { const b = buildCsv(); return exportCsv(b.columns, b.rows, 'functional-tests.csv', onSaveText); } }); }
  outer.appendChild(headerRow);

  const table = el('table', {
    width:          '100%',
    borderCollapse: 'collapse',
    fontSize:       FONT.body,
  });
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const fnHeaders = fnUniformN === null ? ['Test', 'N', 'Pass', 'Fail', 'Pass rate'] : ['Test', 'Pass', 'Fail', 'Pass rate'];
  for (const h of fnHeaders) {
    headRow.appendChild(el('th', {
      textAlign:     h === 'Test' ? 'left' : 'right',
      fontWeight:    '600',
      fontSize:      FONT.body,
      color:         LABEL_COLOR,
      padding:       '3px 8px 5px',
      borderBottom:  `1px solid ${CLR.menuBorder}`,
      whiteSpace:    'nowrap',
    }, h));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const r of rows) {
    const row = document.createElement('tr');
    const cell = (text: string, align: 'left' | 'right' = 'right') => {
      row.appendChild(el('td', {
        textAlign:    align,
        padding: `${SPACE.xs} ${SPACE.md}`,
        borderBottom: `1px solid ${CLR.menuBorder}`,
        color:        VALUE_COLOR,
        whiteSpace:   'nowrap',
      }, text));
    };
    cell(r.label, 'left');
    if (fnUniformN === null) cell(String(r.totalDies));
    cell(String(r.passDies));
    cell(String(r.failDies));
    cell(r.passRatePercent !== null ? `${r.passRatePercent.toFixed(1)}%` : '—');
    tbody.appendChild(row);
  }
  table.appendChild(tbody);

  const scroll = el('div', { overflowX: 'auto' });
  scroll.appendChild(table);

  // Labels are marked at the source (`computeFunctionalYield`); this is the key for them.
  const fnBlock = withDerivedKey(scroll, rows);
  if (!panel) {
    outer.appendChild(fnBlock);
    return outer;
  }
  headerRow.remove();
  const { outer: shell } = collapsibleSection(
    titleText, true,
    { stateKey: 'functionalTests', panel, render: content => content.appendChild(fnBlock) },
  );
  return shell;
}

/**
 * Lot-pooled "Functional Tests" section: when every wafer's
 * `StatsSummary.stats.functionalYield` is available, sums pass/fail/total
 * counts across wafers (exact — counts pool losslessly, unlike quantiles);
 * otherwise recomputes from the pooled dies.
 */
export function buildLotFunctionalSection(
  allDies: Die[],
  testDefs: TestDef[] | undefined,
  perWaferSummaries?: StatsSummary[],
  onSaveText?: SaveTextHandler,
  /** Panel element owning the collapsed state. Omit for a stateless render. */
  panel?: HTMLElement,
): HTMLDivElement | null {
  const csv: CsvExportContext | undefined = perWaferSummaries?.length ? {
    perWaferMetadata: perWaferSummaries.map(s => s.wafer ?? {}),
    populationLabel: `all dies of ${perWaferSummaries.length} wafer${perWaferSummaries.length === 1 ? '' : 's'}`,
  } : undefined;
  const pooled = poolFunctionalYield(perWaferSummaries);
  if (pooled) {
    return buildFunctionalTestSection(allDies, testDefs, pooled, onSaveText, csv, panel);
  }

  return buildFunctionalTestSection(allDies, testDefs, undefined, onSaveText, csv, panel);
}

// ── Findings display vocabulary ──────────────────────────────────────────────
// Severity is encoded exactly once per element: a small dot on group headers,
// a thin left border on rows. Coloured all-caps headings on top of both made
// an ordinary findings list read like an incident page.

/**
 * A finding's severity as three dots filled by level (●●● unusual, ●●○ notable, ●○○ minor), coloured by
 * severity. The number of filled dots carries the level on its own, so it reads without colour, and it
 * is the same mark the reports draw. Named for a screen reader and on hover; callers that sit beside
 * the severity word hide it from assistive technology.
 */
function sevDot(s: StatsFinding['severity']): HTMLSpanElement {
  const { tier, word } = SEVERITY_MARK[s];
  const dots = el('span', {
    flexShrink: '0', letterSpacing: '1px', lineHeight: LEADING.none, color: sevColor(s),
  }, meterGlyphs(tier, 'severity'));
  dots.setAttribute('role', 'img');
  dots.setAttribute('aria-label', word);
  wireTooltip(dots, word);
  return dots;
}


/**
 * The `†` key for a findings list, or `null` when none of the shown findings
 * is about a derived test. The glyph sits inside the finding sentences, and a
 * glyph on screen without its words reads as a rendering artefact.
 */
function derivedFindingsKey(shown: StatsFinding[]): HTMLElement | null {
  return derivedKeyLine(shown.map(f => ({ label: f.variable.label, ...derivedFields(f.variable) })));
}

/** {@link derivedKeyText} as a panel line, or `null` when nothing shown is derived. */
function derivedKeyLine(entries: Parameters<typeof derivedKeyText>[0]): HTMLElement | null {
  const text = derivedKeyText(entries);
  return text ? el('div', { fontSize: FONT.body, color: LABEL_COLOR, marginTop: SPACE.sm, lineHeight: LEADING.base }, text) : null;
}

/**
 * A table's scroller with the `†` key under it — outside the scroller, so a wide
 * table scrolling sideways never carries the key out of view. Returns the
 * scroller alone when no row is derived.
 */
function withDerivedKey(scroll: HTMLElement, entries: Parameters<typeof derivedKeyText>[0]): HTMLElement {
  const key = derivedKeyLine(entries);
  if (!key) return scroll;
  const block = el('div', {});
  block.append(scroll, key);
  return block;
}


// ── What stands out ───────────────────────────────────────────────────────────

/** What the result rows act on, and what is selected now. */
export interface SynthesisSectionActions {
  /** Selects a finding: its dies on the map. */
  onFindingClick?: (finding: StatsFinding, row: HTMLButtonElement) => void;
  activeFindingId?: string | null;
  /** Shows a test on the map with the dies it fails. Omitted ⇒ test rows are shown but do not act. */
  onTestClick?: (testNumber: number) => void;
  /** The test `onTestClick` last showed, while it is still shown. */
  activeTest?: number | null;
  /** The map's bin colours, so a bin carries the swatch the legend shows. */
  binColors?: BinColors;
  /** Opens an item's card in Insights (by `synthesisKey`), from its chart view. Omitted ⇒ no such link. */
  onShowChart?: (key: string) => void;
  /** The host's wafer attributes: which fields groups are compared in, and what they are called. */
  attributes?: Record<string, FacetCuration>;
  /** Opens one wafer of a lot, for an item found on that wafer alone. Omitted ⇒ inert. */
  onOpenWafer?: (waferIndex: number) => void;
  /** A host's notice about the analysis (`findingsNotice`), shown under the verdict. */
  notice?: FindingsNotice;
  /** Shows a set of dies or wafers on the map (a group's wafers, a bin, a ring, a wafer). Omitted ⇒ those rows do not act. */
  onShowDies?: (selection: DieSelection) => void;
  /** The selection `onShowDies` last showed (its key), while it is still shown. */
  activeSelection?: string | null;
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
const binKindShown = (mode: PlotMode | undefined): 'hardBin' | 'softBin' | undefined =>
  mode === 'hardBin' || mode === 'stackedBins' ? 'hardBin' : mode === 'softBin' || mode === 'stackedSoftBins' ? 'softBin' : undefined;

const binRowKey = (mode: 'hard' | 'soft', bin: number): string => `bin:${mode}:${bin}`;

/** A row's click: shows its selection; Ctrl/Cmd on a bin row adds to the filter, as on the legend. */
const showRow = (onShowDies: ((selection: DieSelection) => void) | undefined) => (sel: DieSelection) =>
  (onShowDies ? (e: MouseEvent) => onShowDies(sel.bin && (e.ctrlKey || e.metaKey) ? { ...sel, additive: true } : sel) : undefined);

/** The keys of the bin rows the map is filtered to, so a row is marked exactly while its legend entry is. */
function filteredBinRowKeys(plotMode: PlotMode | undefined, highlightBin: number | number[] | undefined): Set<string> {
  const kind = binKindShown(plotMode);
  return new Set(kind ? asList(highlightBin).map(bin => binRowKey(kind === 'hardBin' ? 'hard' : 'soft', bin)) : []);
}

/** A row under the finding categories that opens a detail view: wafers, regions, bins, tests, details. */
export interface ReferenceView {
  id: string;
  title: string;
  /** One line under the title: the figure worth seeing without opening it. */
  headline: string;
  /** A line under the detail view's title: the population it counts. */
  note?: string;
  /** Fills the detail view; `rerender` draws it again (a sort). */
  build: (content: HTMLElement, rerender: () => void) => void;
  /** A link under the table to the full one (the Data tables dialog). */
  fullTable?: () => void;
}

/** What the panel adds around the categories: its reference rows, the report buttons, an item's chart. */
export interface ResultsExtras {
  references?: ReferenceView[];
  /** The Summary report / Data tables buttons, placed under the list. */
  reportRow?: HTMLElement | null;
  /** Draws an item's chart into its chart view; returns its teardown. Omitted ⇒ the view has the item's sentence only. */
  drawChart?: (item: SynthesisItem, into: HTMLElement) => (() => void) | void;
  /** The glance sections under the yield ({@link glanceSections}); `openView` opens a reference view by id. */
  glance?: (openView: (id: string) => void, synthesis: Synthesis) => HTMLElement[];
}


/** The marker every acting row ends with: this row shows something on the map. */
/** The tooltip line every row marked by {@link showOnMapMark} ends with. */
const SHOW_ON_MAP_TIP = 'Click to show it on the map';

function showOnMapMark(): HTMLSpanElement {
  const mark = el('span', { display: 'inline-flex', width: '12px', height: '12px', flexShrink: '0', color: CLR.icon, alignSelf: 'center' });
  mark.innerHTML = ICONS.wafer;
  const svg = mark.querySelector('svg');
  if (svg) { svg.setAttribute('width', '12'); svg.setAttribute('height', '12'); }
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

/** A small text link (Chart, Full table): never inside a row button, since a button in a button is invalid. */
function textLink(label: string, onClick: () => void, aria?: string, tip?: string): HTMLButtonElement {
  const b = el('button', {
    border: 'none', background: 'none', padding: `0 ${SPACE.xs}`, fontSize: FONT.body, color: CLR.icon, cursor: 'pointer',
    textDecoration: 'underline', textUnderlineOffset: '2px', flexShrink: '0', alignSelf: 'center', font: 'inherit',
  }, label) as HTMLButtonElement;
  b.style.fontSize = FONT.body;   // `font: inherit` above resets the size, so it is set again here
  b.type = 'button';
  if (aria) b.setAttribute('aria-label', aria);
  wireControlHover(b, 'bare');
  if (tip) wireTooltip(b, tip);
  b.addEventListener('click', e => { e.stopPropagation(); onClick(); });
  return b;
}

/**
 * The panel's results, wafer and lot alike: the verdict, then what was found in fixed categories (Groups of wafers, Tests
 * outside limits, Patterns on the wafer, Test sites, Wafers), each one row that opens to its items, tinted by how much it
 * matters; then the reference rows (wafers, regions, bins, tests, details), each opening a detail view in the panel's
 * place, so the map is never covered.
 *
 * One rule for what acts: every item, finding, wafer, region, bin and test row shows its dies on the map. Chart and Full
 * table are separate small links.
 */
export function buildSynthesisSection(
  source: StatsSummary | LotStatsSummary,
  /** The pass bins every wafer was judged by; omitted when they differ, and the items then rest on yield alone. */
  passBins: readonly number[] | undefined,
  actions: SynthesisSectionActions,
  /** Panel element owning the open categories, the detail view and the sorts. Omit for a stateless render. */
  panel?: HTMLElement,
  /** Opens the full report, which lists every finding. Omitted ⇒ no link. */
  onOpenReport?: () => void,
  extras: ResultsExtras = {},
): HTMLDivElement {
  const { onFindingClick, activeFindingId = null, onTestClick, activeTest = null, onShowChart, attributes, onOpenWafer, notice, onShowDies, activeSelection = null } = actions;
  const synthesis = buildSynthesis(source, { passBins, attributes });
  const byId = new Map(synthesisSource(source).findings.map(f => [f.id, f]));
  const ui = panelUiState(panel);
  const outer = el('div', {});
  outer.dataset.wmapResults = '1';
  const list = el('div', {});
  const detail = el('div', { display: 'none' });
  outer.append(list, detail);

  const groupSelection = (t: SynthesisTarget & { kind: 'group' }, it?: SynthesisItem): DieSelection | undefined =>
    t.waferIndices?.length ? { key: `${it ? synthesisKey(it) : `group:${t.field}`}:${t.waferIndices.join(',')}`, label: it ? plainBinTerms(it.brief) : t.field, waferIndices: t.waferIndices } : undefined;
  /** A test that differs between groups: the test on the cards, its group's wafers outlined, no dies picked out. */
  const testGroupSelection = (chip: SynthesisItem['chips'][number]): DieSelection | undefined =>
    chip.target.kind === 'test' && chip.waferIndices?.length
      ? { key: `testgroup:${chip.target.testNumber}:${chip.waferIndices.join(',')}`, label: plainBinTerms(chip.label), test: chip.target.testNumber, waferIndices: chip.waferIndices }
      : undefined;
  const itemSelection = (it?: SynthesisItem): DieSelection | undefined => (it?.chips[0] ? testGroupSelection(it.chips[0]) : undefined);
  const isActive = (t: SynthesisTarget, it?: SynthesisItem): boolean =>
    itemSelection(it) ? activeSelection === itemSelection(it)!.key
    : t.kind === 'finding' ? activeFindingId === t.id
      : t.kind === 'test' ? activeTest === t.testNumber
      : t.kind === 'group' ? !!activeSelection && activeSelection === groupSelection(t, it)?.key : false;
  /** Wires `btn` to show `target`; false when nothing can show it here, and the element stays inert. */
  const wire = (btn: HTMLButtonElement, target: SynthesisTarget, tip: string, it?: SynthesisItem): boolean => {
    if (target.kind === 'finding') {
      const finding = byId.get(target.id);
      if (!finding || !onFindingClick) return false;
      btn.dataset.wmapFinding = finding.id;
      wireTooltip(btn, `${formatFindingTooltip(finding)}\n${tip}`);
      btn.addEventListener('click', () => onFindingClick(finding, btn));
    } else if (target.kind === 'group') {
      const sel = groupSelection(target, it);
      if (!sel || !onShowDies) return false;
      btn.dataset.wmapGroup = sel.key;
      wireTooltip(btn, `${it ? plainBinTerms(it.text) : ''}\nClick to outline these wafers on the map`);
      btn.addEventListener('click', () => onShowDies(sel));
    } else if (target.kind === 'wafer') {
      if (!onOpenWafer) return false;
      btn.dataset.wmapOpenWafer = String(target.waferIndex);
      wireTooltip(btn, `${it ? plainBinTerms(it.text) : ''}\nFound on this wafer only. Click to open the wafer.`);
      btn.addEventListener('click', () => onOpenWafer(target.waferIndex));
      return true;
    } else if (itemSelection(it)) {
      // A test that differs between groups: its values, with the group it differs on outlined.
      const sel = itemSelection(it)!;
      if (!onShowDies) return false;
      btn.dataset.wmapTestGroup = sel.key;
      wireTooltip(btn, `${it ? plainBinTerms(it.text) : ''}\nClick to show ${sel.label} on the map, with the group's wafers outlined`);
      btn.addEventListener('click', () => onShowDies(sel));
    } else {
      if (!onTestClick) return false;
      btn.dataset.wmapTest = String(target.testNumber);
      wireTooltip(btn, tip);
      btn.addEventListener('click', () => onTestClick(target.testNumber));
    }
    btn.setAttribute('aria-current', isActive(target, it) ? 'true' : 'false');
    if (isActive(target, it)) btn.dataset.on = 'true';
    return true;
  };
  const tipFor = (t: SynthesisTarget): string => t.kind === 'test' ? 'Click to show this test on the map, with the dies it fails' : SHOW_ON_MAP_TIP;

  /** A row: a light box, filled when it is the one shown on the map. */
  const row = (target: SynthesisTarget, children: HTMLElement[], it?: SynthesisItem, column = false): HTMLElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const on = isActive(target, it);
    Object.assign(btn.style, {
      display: 'flex', flexDirection: column ? 'column' : 'row', alignItems: column ? 'stretch' : 'baseline', gap: column ? SPACE.xxs : SPACE.sm,
      width: '100%', textAlign: 'left', font: 'inherit', fontSize: FONT.body, lineHeight: LEADING.base, color: CLR.text,
      border: `1px solid ${on ? CLR.controlBorder : 'transparent'}`, borderRadius: RADIUS.container,
      background: on ? CLR.bgActive : 'transparent', fontWeight: '400',
      padding: `${SPACE.xs} ${SPACE.sm}`, cursor: 'pointer',
    });
    for (const c of children) btn.appendChild(c);
    if (!wire(btn, target, tipFor(target), it)) {
      // Nothing to show it with (a stateless render, or a host without the action): a plain block, not a dead button.
      const plain = el('div', {});
      plain.style.cssText = btn.style.cssText;
      plain.style.cursor = 'default';
      while (btn.firstChild) plain.appendChild(btn.firstChild);
      plain.querySelector('[data-wmap-mark]')?.remove();
      return plain;
    }
    wireControlHover(btn, 'bare');
    return btn;
  };
  const marked = (): HTMLSpanElement => { const m = showOnMapMark(); m.dataset.wmapMark = ''; return m; };

  /** A finding of an item's evidence, or of the low-strength list: its strength and its sentence, showing its dies. */
  const findingRow = (f: StatsFinding): HTMLElement => {
    const r = row({ kind: 'finding', id: f.id }, [sevDot(f.severity), el('span', { flex: '1', minWidth: '0' }, plainBinTerms(f.summary)), marked()]);
    r.style.fontSize = FONT.body;   // a clickable row
    return r;
  };
  /**
   * The disclosure under an item: "▸ 3 findings", strongest named, opening the list of its evidence. Remembered per item, and
   * open while it holds the finding on the map.
   */
  const evidenceToggle = (key: string, ids: readonly string[], label: string): HTMLElement | null => {
    const findings = ids.map(id => byId.get(id)).filter((f): f is StatsFinding => !!f);
    if (findings.length === 0) return null;
    const wrap = el('div', { marginLeft: SPACE.sm });
    const open = ui.opened.has(key) || findings.some(f => f.id === activeFindingId);
    const btn = el('button', {
      border: 'none', background: 'none', padding: `0 ${SPACE.xs}`, fontSize: FONT.body, color: CLR.icon, cursor: 'pointer', textAlign: 'left',
    }, `${open ? '▾' : '▸'} ${label}`) as HTMLButtonElement;
    btn.type = 'button';
    btn.setAttribute('aria-expanded', String(open));
    btn.dataset.wmapEvidence = key;
    wireControlHover(btn, 'bare');
    const inner = el('div', { marginLeft: SPACE.sm, display: open ? 'block' : 'none' });
    inner.setAttribute('role', 'list');
    for (const f of findings) {
      const li = el('div', {});
      li.setAttribute('role', 'listitem');
      li.appendChild(findingRow(f));
      inner.appendChild(li);
    }
    const derivedKey = derivedFindingsKey(findings);
    if (derivedKey) inner.appendChild(derivedKey);
    btn.addEventListener('click', () => {
      // From what is shown, not from what was remembered: the toggle is also open while one of its findings is on the map.
      const now = inner.style.display === 'none';
      if (now) ui.opened.add(key); else ui.opened.delete(key);
      inner.style.display = now ? 'block' : 'none';
      btn.textContent = `${now ? '▾' : '▸'} ${label}`;
      btn.setAttribute('aria-expanded', String(now));
    });
    wrap.append(btn, inner);
    return wrap;
  };
  const findingsLabel = (n: number) => `${n} finding${n === 1 ? '' : 's'}`;
  /** "▸ 2 findings: the strongest's subject" — what is under the item, without opening it. */
  const evidenceLabel = (it: SynthesisItem): string => {
    const ids = it.evidenceIds.filter(id => !(it.target.kind === 'finding' && it.target.id === id));
    return ids.length ? findingsLabel(ids.length) : '';
  };

  // ── Detail views: the panel's place, with Back; the map beside it stays as it is. ─────────────────────────────────
  const views = new Map<string, { title: string; note?: string; build: (content: HTMLElement, rerender: () => void) => void | (() => void); fullTable?: () => void }>();
  let teardown: (() => void) | void;
  // The control that opened a view, so Back returns the keyboard there.
  let opener: HTMLElement | null = null;
  const showView = (id: string | null): void => {
    if (typeof teardown === 'function') teardown();
    teardown = undefined;
    const v = id ? views.get(id) : undefined;
    const wasDetail = ui.detail !== null;
    const active = list.ownerDocument.activeElement;
    if (v && !wasDetail) opener = active instanceof HTMLElement && active !== list.ownerDocument.body ? active : null;
    ui.detail = v ? id! : null;
    detail.style.display = v ? 'block' : 'none';
    list.style.display = v ? 'none' : 'block';
    detail.innerHTML = '';
    if (!v) {
      // Back: the list is shown again and the keyboard returns to the row that opened the view, if it is still there.
      if (wasDetail && opener?.isConnected) opener.focus();
      opener = null;
      return;
    }
    const back = textLink('‹ Back to summary', () => showView(null));
    back.style.fontSize = FONT.body;
    back.style.padding = '0';
    back.dataset.wmapBack = '1';
    const title = el('div', { fontSize: FONT.heading, fontWeight: '600', color: CLR.value, margin: `${SPACE.sm} 0 ${SPACE.xxs}` }, v.title);
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '3');
    detail.append(back, title);
    // The row that was focused is hidden now: the keyboard moves to Back (which also scrolls it into view).
    if (!wasDetail) back.focus();
    if (v.note) detail.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR, marginBottom: SPACE.sm, lineHeight: LEADING.base }, v.note));
    const content = el('div', {});
    detail.appendChild(content);
    // A view's build may return its teardown (a chart's); anything else it returns (a table it appended) is not one.
    const draw = (): void => { content.innerHTML = ''; const off = v.build(content, draw); teardown = typeof off === 'function' ? off : undefined; };
    draw();
    if (v.fullTable) {
      const full = textLink('Full table ▸', v.fullTable);
      full.style.marginTop = SPACE.sm;
      full.style.padding = '0';
      full.dataset.wmapFullTable = '1';
      detail.appendChild(full);
    }
  };

  // ── The verdict ──────────────────────────────────────────────────────────────────────────────────────────────────
  const verdictText = plainBinTerms(synthesis.headline);
  const m = /^Yield ([\d.]+%)\s*(.*)$/.exec(verdictText);
  const verdict = el('div', { marginBottom: SPACE.sm });
  verdict.dataset.wmapVerdict = '1';
  verdict.appendChild(el('div', { fontSize: '22px', fontWeight: '600', color: CLR.value, lineHeight: LEADING.tight }, m ? `Yield ${m[1]}` : verdictText));
  if (m && m[2]) verdict.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR, lineHeight: LEADING.base, marginTop: SPACE.xxs }, m[2].replace(/^\(|\)\.?$/g, '').replace(/\), /, '; ')));
  list.appendChild(verdict);
  // The report and the tables behind everything below, where a reader looks for them first.
  if (extras.reportRow) { extras.reportRow.style.margin = `0 0 ${SPACE.md}`; list.appendChild(extras.reportRow); }
  if (notice) list.appendChild(buildFindingsNoticeRow(notice, list.ownerDocument));
  if (synthesis.nothing) list.appendChild(el('div', { fontSize: FONT.body, lineHeight: LEADING.base, color: CLR.text, margin: `0 0 ${SPACE.sm}` }, synthesis.nothing));
  /**
   * The disclosure under an item about tests that differ between groups: "▸ 6 tests", one row per test with the group it
   * differs on and by how much; each row shows that test with that group outlined. Open while one of its tests, or the
   * item, is on the map.
   */
  const testsToggle = (key: string, tests: Array<{ label: string; sel: DieSelection }>): HTMLElement => {
    const wrap = el('div', { marginLeft: SPACE.sm });
    const label = `${tests.length} tests`;
    const open = ui.opened.has(`tests:${key}`) || tests.some(t => t.sel.key === activeSelection);
    const btn = el('button', {
      border: 'none', background: 'none', padding: `0 ${SPACE.xs}`, fontSize: FONT.body, color: CLR.icon, cursor: 'pointer', textAlign: 'left',
    }, `${open ? '▾' : '▸'} ${label}`) as HTMLButtonElement;
    btn.type = 'button';
    btn.setAttribute('aria-expanded', String(open));
    btn.dataset.wmapTests = key;
    wireControlHover(btn, 'bare');
    const inner = el('div', { marginLeft: SPACE.sm, display: open ? 'block' : 'none' });
    inner.setAttribute('role', 'list');
    for (const t of tests) {
      const li = el('div', {});
      li.setAttribute('role', 'listitem');
      const on = activeSelection === t.sel.key;
      const r = el('button', {
        display: 'flex', gap: SPACE.sm, alignItems: 'baseline', width: '100%', textAlign: 'left', font: 'inherit', fontSize: FONT.body,
        color: CLR.text, border: `1px solid ${on ? CLR.controlBorder : 'transparent'}`, borderRadius: RADIUS.container,
        background: on ? CLR.bgActive : 'transparent', padding: `${SPACE.xxs} ${SPACE.sm}`, cursor: 'pointer',
      }) as HTMLButtonElement;
      r.type = 'button';
      wireControlHover(r, 'bare');
      if (on) r.dataset.on = 'true';
      r.dataset.wmapTestGroup = t.sel.key;
      r.setAttribute('aria-current', on ? 'true' : 'false');
      r.append(el('span', { flex: '1', minWidth: '0' }, plainBinTerms(t.label)), marked());
      if (onShowDies) {
        wireTooltip(r, `Click to show ${plainBinTerms(t.label.replace(/,.*$/, ''))} on the map, with the group's wafers outlined`);
        r.addEventListener('click', () => onShowDies(t.sel));
      } else { r.disabled = true; r.style.cursor = 'default'; r.querySelector('[data-wmap-mark]')?.remove(); }
      li.appendChild(r);
      inner.appendChild(li);
    }
    btn.addEventListener('click', () => {
      const now = !ui.opened.has(`tests:${key}`) && inner.style.display === 'none';
      if (now) ui.opened.add(`tests:${key}`); else ui.opened.delete(`tests:${key}`);
      inner.style.display = now ? 'block' : 'none';
      btn.textContent = `${now ? '▾' : '▸'} ${label}`;
      btn.setAttribute('aria-expanded', String(now));
    });
    wrap.append(btn, inner);
    return wrap;
  };

  // ── The lot at a glance: the wafers, where the dies go, failing tests, on the wafer, test sites ─────────────────
  for (const ref of extras.references ?? []) views.set(ref.id, ref);
  for (const sec of extras.glance?.(id => showView(id), synthesis) ?? []) {
    // The wafers' strip belongs to the yield it spreads: under the verdict, above the report buttons.
    if (sec.dataset.wmapWaferStrip && verdict.nextSibling) list.insertBefore(sec, verdict.nextSibling);
    else list.appendChild(sec);
  }

  // ── Worth a look: comparisons and patterns, every High and Medium by what it costs, every wafer shape; the rest folded ─
  const all = worthItems(synthesis);
  const shown = all.filter(it => it.impact !== 'low' || isShapeItem(it));
  const folded = all.filter(it => !shown.includes(it));
  const possible = synthesis.possible ?? [];

  /**
   * The finding window: an item opened over the map, with Insights open or not. Its title; its level and sentence; a muted
   * line with what it costs and how strong it is; its chart; then Show on map (the row's own action), Open in Insights and
   * About this chart, which holds the findings it rests on.
   */
  const openFindingWindow = (it: SynthesisItem, from: HTMLElement, rowEl: HTMLElement): void => {
    const doc = from.ownerDocument;
    const key = synthesisKey(it);
    let off: (() => void) | void = undefined;
    const h = openModal({
      title: plainBinTerms(it.brief), ownerDocument: doc, anchor: from,
      boxSize: { width: 'min(760px, 94vw)', height: 'min(640px, 90vh)' },
      onClose: () => { off?.(); from.focus?.(); },
    });
    const body = el('div', { display: 'flex', flexDirection: 'column', gap: SPACE.sm, padding: `${SPACE.sm} ${SPACE.md} ${SPACE.md}`, overflow: 'auto', flex: '1', minWidth: '0', minHeight: '0', color: CLR.text, fontSize: FONT.body, lineHeight: LEADING.base });
    body.dataset.wmapFindingWindow = key;
    const sentence = el('div', { display: 'flex', gap: SPACE.sm, alignItems: 'flex-start' });
    sentence.append(importanceMark(doc, it.impact, LEVEL_WORD[it.impact], `Impact: ${LEVEL_WORD[it.impact]}`), el('span', { flex: '1', minWidth: '0' }, plainBinTerms(it.text)));
    body.appendChild(sentence);
    const cost = itemCostText(it, false);
    const muted = [cost, it.strength ? `Strength: ${LEVEL_WORD[it.strength]}` : ''].filter(Boolean).join(' · ');
    if (muted) body.appendChild(el('div', { fontSize: FONT.meta, color: LABEL_COLOR }, muted));
    const chart = el('div', { flex: '1 1 auto', minHeight: '260px', display: 'flex', flexDirection: 'column' });
    body.appendChild(chart);
    if (extras.drawChart) off = extras.drawChart(it, chart);
    else chart.remove();
    const actions = el('div', { display: 'flex', flexWrap: 'wrap', gap: SPACE.sm, alignItems: 'center' });
    const btn = (label: string, hook: string, primary: boolean, run: () => void): HTMLButtonElement => {
      const b = el('button', { ...controlStyle(primary ? 'toggle' : 'outlined', primary) }, label) as HTMLButtonElement;
      b.type = 'button';
      b.dataset[hook] = '1';
      wireControlHover(b);
      b.addEventListener('click', run);
      actions.appendChild(b);
      return b;
    };
    btn('Show on map', 'wmapFindingShow', true, () => { h.close(); rowEl.click(); });
    if (onShowChart) btn('Open in Insights', 'wmapFindingInsights', false, () => { h.close(); onShowChart(key); });
    body.appendChild(actions);
    const ev = evidenceToggle(`chart-ev:${key}`, it.evidenceIds, 'About this chart: the findings it rests on');
    if (ev) body.appendChild(ev);
    h.contentWrap.appendChild(body);
  };

  /** One item: its level, its few words, its cost; Map is the row itself, Chart a link beside it; then its findings. */
  const worthBlock = (it: SynthesisItem, band: 'large' | 'possible' | 'small', into: HTMLElement): void => {
    const holder = el('div', { borderBottom: `1px solid ${CLR.separator}`, padding: `${SPACE.xxs} 0` });
    holder.setAttribute('role', 'listitem');
    const line = el('div', { display: 'flex', alignItems: 'flex-start', gap: SPACE.xs });
    const level = el('span', { width: '54px', flexShrink: '0', paddingTop: '2px' });
    level.appendChild(importanceMark(line.ownerDocument, it.impact, LEVEL_WORD[it.impact], `Impact: ${LEVEL_WORD[it.impact]}`));
    const words = el('span', { display: 'flex', flexDirection: 'column', flex: '1', minWidth: '0' });
    const top = el('span', { display: 'flex', gap: SPACE.sm, alignItems: 'baseline' });
    top.append(el('span', { flex: '1', minWidth: '0' }, plainBinTerms(band === 'possible' ? it.text : it.brief)), marked());
    words.appendChild(top);
    const cost = itemCostText(it, band === 'possible');
    const meta = el('span', { fontSize: FONT.meta, color: LABEL_COLOR, fontVariantNumeric: 'tabular-nums' }, cost);
    meta.dataset.wmapItemLevels = '1';
    words.appendChild(meta);
    const r = row(it.target, [level, words], it);
    r.style.flex = '1';
    r.style.minWidth = '0';
    r.style.alignItems = 'flex-start';
    r.dataset.wmapItem = synthesisKey(it);
    line.appendChild(r);
    if (band !== 'possible') {
      const link = textLink('Chart', () => openFindingWindow(it, link, r), `Chart: ${it.brief}`);
      link.dataset.wmapSynthesisChart = synthesisKey(it);
      wireTooltip(link, 'Open this item’s chart in a window over the map');
      link.style.paddingTop = '3px';
      line.appendChild(link);
    }
    holder.appendChild(line);
    const tests = it.chips.map(c => ({ c, sel: testGroupSelection(c) })).filter(x => !!x.sel);
    if (tests.length > 1) holder.appendChild(testsToggle(synthesisKey(it), tests.map(x => ({ label: x.c.label, sel: x.sel! }))));
    if (it.target.kind !== 'wafer') {
      const label = evidenceLabel(it);
      const ev = label ? evidenceToggle(synthesisKey(it), it.evidenceIds.filter(id => !(it.target.kind === 'finding' && it.target.id === id)), label) : null;
      if (ev) holder.appendChild(ev);
    }
    into.appendChild(holder);
  };
  const bandOf = (it: SynthesisItem): 'large' | 'small' => (synthesis.small?.includes(it) ? 'small' : 'large');

  if (shown.length || folded.length || possible.length) {
    const h = el('div', { display: 'flex', alignItems: 'baseline', gap: SPACE.sm, margin: `${SPACE.md} 0 ${SPACE.xs}` });
    const title = el('span', { fontSize: FONT.body, fontWeight: '600', color: LABEL_COLOR }, 'Worth a look');
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '3');
    h.appendChild(title);
    if (onShowChart && shown[0]) {
      const ins = textLink('all in Insights ▸', () => onShowChart(synthesisKey(shown[0])));
      Object.assign(ins.style, { marginLeft: 'auto', padding: '0' } as Partial<CSSStyleDeclaration>);
      h.appendChild(ins);
    }
    list.appendChild(h);
    const box = el('div', {});
    box.setAttribute('role', 'list');
    box.dataset.wmapWorth = '1';
    for (const it of shown) worthBlock(it, bandOf(it), box);
    list.appendChild(box);
    const rest = [...folded.map(it => ({ it, band: bandOf(it) as 'large' | 'possible' | 'small' })), ...possible.map(it => ({ it, band: 'possible' as const }))];
    if (rest.length) {
      const key = 'more:worth';
      const more = el('div', {});
      more.setAttribute('role', 'list');
      const open = ui.opened.has(key) || rest.some(x => isActive(x.it.target, x.it));
      more.style.display = open ? 'block' : 'none';
      for (const x of rest) worthBlock(x.it, x.band, more);
      const lows = rest.filter(x => x.band !== 'possible').length;
      const label = `${rest.length} more${lows === rest.length ? ', all Low' : ''}`;
      const btn = el('button', {
        border: 'none', background: 'none', padding: `${SPACE.xs} ${SPACE.sm}`, fontSize: FONT.body, color: CLR.icon, cursor: 'pointer', textAlign: 'left',
      }, `${open ? '▾' : '▸'} ${label}`) as HTMLButtonElement;
      btn.type = 'button';
      btn.dataset.wmapMore = 'worth';
      btn.setAttribute('aria-expanded', String(open));
      wireControlHover(btn, 'bare');
      btn.addEventListener('click', () => {
        const now = more.style.display === 'none';
        if (now) ui.opened.add(key); else ui.opened.delete(key);
        more.style.display = now ? 'block' : 'none';
        btn.textContent = `${now ? '▾' : '▸'} ${label}`;
        btn.setAttribute('aria-expanded', String(now));
      });
      list.append(btn, more);
    }
  }
  // Findings of low strength no item holds: in the report, and counted in Lot details' What was compared.

  // ── Lot (or wafer) details, closed: the fields, how the lot is stacked, and what was compared ───────────────────
  const details = (extras.references ?? []).find(r => r.id === 'ref:details');
  const checked = plainBinTerms(synthesis.checked);
  if (details) {
    views.set(details.id, { ...details, build: (content, rerender) => {
      details.build(content, rerender);
      const box = el('div', { marginTop: SPACE.md });
      box.dataset.wmapChecked = '1';
      box.appendChild(el('div', { fontWeight: '600', color: CLR.value, marginBottom: SPACE.xxs }, 'What was compared'));
      box.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR, lineHeight: LEADING.base }, checked));
      content.appendChild(box);
    } });
    const b = el('button', {
      display: 'grid', gridTemplateColumns: '12px 1fr', gap: SPACE.sm, width: '100%', textAlign: 'left', font: 'inherit', fontSize: FONT.body,
      color: CLR.text, background: 'transparent', border: 'none', padding: `${SPACE.sm} ${SPACE.xs}`, cursor: 'pointer', marginTop: SPACE.sm,
    }) as HTMLButtonElement;
    b.type = 'button';
    wireControlHover(b, 'bare');
    b.dataset.wmapReference = details.id;
    const chev = el('span', { color: LABEL_COLOR, fontSize: FONT.meta, lineHeight: LEADING.base }, '▸');
    chev.setAttribute('aria-hidden', 'true');
    const names = el('span', { minWidth: '0', display: 'flex', gap: SPACE.sm, alignItems: 'baseline' });
    names.appendChild(el('span', { fontWeight: '600', color: CLR.value }, details.title));
    if (details.headline) names.appendChild(el('span', { fontSize: FONT.meta, color: LABEL_COLOR, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: '0' }, details.headline));
    b.append(chev, names);
    b.addEventListener('click', () => showView(details.id));
    list.appendChild(b);
  } else {
    list.appendChild(el('div', { fontSize: FONT.body, lineHeight: LEADING.base, color: LABEL_COLOR, marginTop: SPACE.md }, checked));
  }
  // Without the report button at the top (a host that draws this section alone), the report is offered here.
  if (onOpenReport && !extras.reportRow) {
    const full = textLink('Full report, with every finding ▸', onOpenReport);
    full.style.fontSize = FONT.body;
    full.style.padding = '0';
    full.style.marginTop = SPACE.sm;
    list.appendChild(full);
  }

  // Back where the reader was: a detail view stays open across a re-render (a row clicked in it redraws the panel).
  if (ui.detail && views.has(ui.detail)) showView(ui.detail);
  return outer;
}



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

/**
 * Builds the notice row. Deliberately quiet: this is an offer, not a warning —
 * `buildWarningsBanner` owns the loud treatment, and a notice competing with it
 * for alarm would misrepresent "some analysis is optional" as "something is
 * wrong".
 */
function buildFindingsNoticeRow(notice: FindingsNotice, ownerDocument: Document): HTMLDivElement {
  const row = el('div', {
    display: 'flex', flexDirection: 'column', gap: SPACE.xs,
    padding: SPACE.md, marginBottom: SPACE.md,
    background: CLR.bgHover, borderRadius: RADIUS.control,
  }, undefined, ownerDocument);
  row.appendChild(el('div', {
    fontSize: FONT.body, color: CLR.value }, notice.message, ownerDocument));
  if (notice.detail) {
    row.appendChild(el('div', {
      fontSize: FONT.body, color: LABEL_COLOR }, notice.detail, ownerDocument));
  }
  if (notice.actionLabel && notice.onAction) {
    const btn = el('button', controlStyle('outlined') as Record<string, string>,
      notice.actionLabel, ownerDocument);
    btn.type = 'button';
    btn.style.alignSelf = 'flex-start';
    btn.style.marginTop = SPACE.xs;
    wireControlHover(btn);
    btn.addEventListener('click', notice.onAction);
    row.appendChild(btn);
  }
  return row;
}


// ── Lot-level section builders ────────────────────────────────────────────────

/**
 * Aggregate test value stats across all wafers in the lot. When every
 * wafer's `StatsSummary.stats.perTestStats`/`.testSpecYield` is available
 * (`perWaferSummaries`), pools mean (n-weighted)/min/max and sums spec
 * pass/fail counts directly from those instead of re-scanning `allDies` —
 * exact, since these are the same per-wafer aggregates `analyzeWaferMap`
 * already computed once each. (Quartiles/median aren't pooled this way —
 * they aren't reconstructable from per-wafer quartiles alone — but
 * `buildTestSection`'s display doesn't need them.)
 */
/** {@link buildLotTestSectionSteps}, run straight through. */
export function buildLotTestSection(...args: Parameters<typeof buildLotTestSectionSteps>): HTMLDivElement | null {
  return drain(buildLotTestSectionSteps(...args));
}

/** @internal {@link buildLotTestSection} as a {@link Chunked} computation —
 *  see {@link buildTestSectionSteps}, which does the work. */
export function* buildLotTestSectionSteps(
  allDies: Die[],
  testDefs: TestDef[] | undefined,
  fallbackFormat?: 'si' | 'engineering',
  perWaferSummaries?: StatsSummary[],
  /** Optional host hook for the "Export CSV" button — see `saveTextFile` (toolbar.ts). */
  onSaveText?: SaveTextHandler,
  /**
   * One item per wafer for the Ppk column — the lot is the population Ppk is
   * meant to describe, so every wafer must be passed, not the pooled die array.
   */
  capabilityItems?: CapabilityItem[],
  /** Panel element owning the collapsed state. Omit for a stateless render. */
  panel?: HTMLElement,
  /** See `buildTestSection`'s `columns`. Defaults to the full set. */
  columns: 'compact' | 'full' = 'full',
): Chunked<HTMLDivElement | null> {
  const csv: CsvExportContext | undefined = perWaferSummaries?.length ? {
    perWaferMetadata: perWaferSummaries.map(s => s.wafer ?? {}),
    populationLabel: `all dies of ${perWaferSummaries.length} wafer${perWaferSummaries.length === 1 ? '' : 's'}`,
  } : undefined;

  let pooled: {
    perTestStats?: Array<{ testNumber: number; min: number; max: number; mean: number; count: number }>;
    testSpecYield?: Array<{ testNumber: number; totalDies: number; yieldPercent: number | null; failLowDies: number; failHighDies: number }>;
  } | undefined;

  if (perWaferSummaries?.length && perWaferSummaries.every(s => s.stats.perTestStats !== undefined)) {
    const byTest = new Map<number, { n: number; sum: number; min: number; max: number }>();
    for (const s of perWaferSummaries) {
      for (const t of s.stats.perTestStats ?? []) {
        const acc = byTest.get(t.testNumber);
        if (!acc) {
          byTest.set(t.testNumber, { n: t.count, sum: t.mean * t.count, min: t.min, max: t.max });
        } else {
          acc.n += t.count;
          acc.sum += t.mean * t.count;
          acc.min = Math.min(acc.min, t.min);
          acc.max = Math.max(acc.max, t.max);
        }
      }
    }
    pooled = {
      perTestStats: [...byTest.entries()].map(([testNumber, acc]) => ({
        testNumber, count: acc.n, min: acc.min, max: acc.max, mean: acc.sum / acc.n,
      })),
    };
  }

  if (perWaferSummaries?.length && perWaferSummaries.every(s => s.stats.testSpecYield !== undefined)) {
    const byTest = new Map<number, { passDies: number; totalDies: number; failLowDies: number; failHighDies: number }>();
    for (const s of perWaferSummaries) {
      for (const t of s.stats.testSpecYield ?? []) {
        const acc = byTest.get(t.testNumber);
        if (!acc) byTest.set(t.testNumber, { passDies: t.passDies, totalDies: t.totalDies, failLowDies: t.failLowDies, failHighDies: t.failHighDies });
        else { acc.passDies += t.passDies; acc.totalDies += t.totalDies; acc.failLowDies += t.failLowDies; acc.failHighDies += t.failHighDies; }
      }
    }
    pooled = {
      ...pooled,
      testSpecYield: [...byTest.entries()].map(([testNumber, acc]) => ({
        testNumber, totalDies: acc.totalDies, failLowDies: acc.failLowDies, failHighDies: acc.failHighDies,
        yieldPercent: acc.totalDies > 0 ? (acc.passDies / acc.totalDies) * 100 : null,
      })),
    };
  }

  return yield* buildTestSectionSteps(allDies, testDefs, fallbackFormat, pooled, onSaveText, csv, capabilityItems, panel, columns);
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

/** The panel's title, pinned to the top while the panel scrolls. The Summary button in the host's chrome row opens and closes the panel. */
function panelHeader(text: string): HTMLDivElement {
  const header = el('div', {
    display:      'flex',
    alignItems:   'flex-start',
    gap:          SPACE.sm,
    position:     'sticky',
    // The panel's padding is SPACE.xl: the header reaches over it, so it pins flush to the top
    // edge and rows scrolling under it are hidden, not seen through a gap.
    top:          `calc(-1 * ${SPACE.xl})`,
    zIndex:       '1',
    margin:       `calc(-1 * ${SPACE.xl}) calc(-1 * ${SPACE.xl}) ${SPACE.lg}`,
    padding:      `${SPACE.xl} ${SPACE.xl} ${SPACE.sm}`,
    background:   PANEL_BG,
  });
  header.appendChild(el('div', {
    flex:       '1',
    minWidth:   '0',
    fontSize:   FONT.heading,
    fontWeight: '600',
    color:      VALUE_COLOR,
  }, text));
  return header;
}

type WaferPanelParams = Parameters<typeof renderWaferSummaryContentSteps>[1];
type LotPanelParams = Parameters<typeof renderLotSummaryContentSteps>[1];

/** What a wafer's Summary can export: its Summary report and its Data tables. The panel's own buttons and a host's Export menu both open these. */
export function waferExportActions(anchor: HTMLElement, params: WaferPanelParams): { openReport: (() => void) | null; openTables: (() => void) | null } {
  const {
    wafer, dies, yieldSummary, dataCoverage, hbinDefs, sbinDefs, testDefs, statsSummary, passBins, ringCount,
    binColors, onFindingClick, onSaveText, metadataFields, dieListOptions, onLocateDie, attributes,
  } = params;
  const openReport = (yieldSummary && dataCoverage)
    ? (): void => {
        void import('../stats/renderSummaryReport.js').then(({ renderWaferReportHtml }) => {
          openReportModal(renderWaferReportHtml({
            wafer, dies, yield: yieldSummary, dataCoverage,
            hbinDefs, sbinDefs, testDefs,
            passBins,
            ringCount,
          }, statsSummary, { binColors, live: !!onFindingClick, dataColors: readDataColors(anchor) }), {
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
  const lotRingCount = (): number => ringCountOpt ?? itemRingCount(items.find((it): it is NonNullable<typeof it> => !!it));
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
        const allDies = items.flatMap(it => it?.dies ?? []);
        if (!allDies.length) return;
        const present = items.map((it, i) => ({ it, i })).filter((x): x is { it: NonNullable<typeof x.it>; i: number } => !!x.it);
        openDataTablesModal(anchor, {
          items: present.map(({ it, i }) => ({
            label: waferDisplayLabel(it, i), dies: it.dies ?? [], waferIndex: i, wafer: it.wafer,
            passBins: itemPassBins(it, passBins), statsSummary: it.statsSummary,
          })),
          testDefs, ringCount: lotRingCount(), metadataFields: items.find(it => it?.metadataFields?.length)?.metadataFields,
          dieListOptions, onSaveText, onLocateDie, attributes,
        }, `Data tables — ${allDies.length.toLocaleString()} dies across ${items.length} wafer${items.length === 1 ? '' : 's'}`);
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
 * The panel's Summary report and Data tables: handed to the host's Export menu when it has one (`onExport`), so they
 * are not offered twice; otherwise drawn as buttons at the top of the panel, for a host that draws the panel alone.
 */
function exportOrButtons(
  onExport: ((actions: ExportAction[]) => void) | undefined,
  openReport: (() => void) | null,
  openTables: (() => void) | null,
): HTMLDivElement | null {
  if (onExport) {
    onExport(exportActionList({ openReport, openTables }));
    return null;
  }
  return reportButtonRow(
    openReport ? reportButton('Summary report', openReport) : null,
    openTables ? reportButton('Data tables', openTables) : null,
  );
}

function reportButton(label: string, onClick: () => void): HTMLButtonElement {
  // "Summary report" / "View die list". These restated the outlined-button
  // shape by hand and wired no hover, so they read as labels — the shape's
  // own definition (controlStyle) plus wireControlHover is the whole point of
  // having it.
  const btn = el('button', controlStyle('outlined') as Record<string, string>, label);
  btn.type = 'button';
  wireControlHover(btn);
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Lays one or more `reportButton`s ("Summary report", "View die list") on a
 * single row, wrapping if the panel is too narrow, rather than each claiming
 * its own line — these are small, related actions, not a list. Returns
 * `null` for an empty/all-`null` input so a caller can conditionally append
 * without an extra `if`.
 */
function reportButtonRow(...buttons: Array<HTMLButtonElement | null>): HTMLDivElement | null {
  const present = buttons.filter((b): b is HTMLButtonElement => !!b);
  if (!present.length) return null;
  const row = el('div', { display: 'flex', flexWrap: 'wrap', gap: SPACE.sm, marginBottom: SPACE.lg });
  for (const b of present) row.appendChild(b);
  return row;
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

// ── Reference views: the detail behind the results, one sortable table each ─────────────────────────────────────────

/** One wafer the panel covers, as its reference views read it. `index` is its lot `waferIndex` (0 on a single map). */
/** Which dies a panel row shows, each judged under its own wafer's pass bins. */
type DiePick = (d: Die, pass: ReadonlySet<number>) => boolean;

/** The keys of the dies `pick` accepts, by wafer: what a panel row shows on the maps. */
function keysByWafer(wafers: readonly RefWafer[], pick: DiePick): Record<number, string[]> {
  const by: Record<number, string[]> = {};
  for (const w of wafers) {
    const pass = new Set(w.passBins);
    const keys = w.dies.filter(d => pick(d, pass)).map(getDieKey);
    if (keys.length) by[w.index] = keys;
  }
  return by;
}

interface RefWafer {
  index: number;
  label: string;
  wafer?: Wafer;
  dies: readonly Die[];
  passBins: readonly number[];
  yieldPercent: number | null;
  metadata?: Record<string, unknown>;
}

/**
 * The panel's reference rows — wafers, regions, hard bins, parametric tests, functional tests, details — each a detail
 * view of one sortable table whose rows show their dies on the map. One builder for the wafer and the lot panel, so the
 * two cannot drift apart.
 */
function referenceViews(o: {
  panel: HTMLElement;
  wafers: RefWafer[];
  /** Lot or wafer: a single map has no Wafers view. */
  lot: boolean;
  ringCount: () => number;
  hbinDefs?: BinDef[];
  sbinDefs?: BinDef[];
  binColors: BinColors;
  plotMode?: PlotMode;
  /** The map's legend filter: the bin rows it holds are marked. */
  highlightBin?: number | number[];
  testSpecYield?: NonNullable<StatsSummary['stats']['testSpecYield']>;
  functionalYield?: NonNullable<StatsSummary['stats']['functionalYield']>;
  actions: SynthesisSectionActions;
  onOpenWafer?: (waferIndex: number) => void;
  /** The Data tables dialog, for each test view's Full table link. */
  openDataTables?: () => void;
  /** The lot's or wafer's details (identity, counts, how a stack is made), for the last view. */
  details?: { title: string; headline: string; build: (content: HTMLElement) => void };
  /** Bins and regions count a stack only when its dies carry real bins. */
  binsAreData: boolean;
  /** The fields What stands out compares groups of wafers on, its first: the Wafer yield view shows them as columns. */
  groupFields?: string[];
}): ReferenceView[] {
  const ui = panelUiState(o.panel);
  const { onShowDies, activeSelection = null, onTestClick, activeTest = null } = o.actions;
  const sortOf = (id: string, key: string, dir: 1 | -1): PanelTableSort => ui.sorts.get(id) ?? ui.sorts.set(id, { key, dir }).get(id)!;
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
  const views: ReferenceView[] = [];
  const show = showRow(onShowDies);
  const filtered = filteredBinRowKeys(o.plotMode, o.highlightBin);

  // Wafers: each wafer's yield, with the fields that tell the wafers apart (a split, a tool), lowest first.
  if (o.lot && o.wafers.length > 1) {
    // The fields that tell the wafers apart as groups: those What stands out compares groups on first (Split, Tester),
    // then any other that forms real groups (at most half as many values as wafers). Never a date or a time, which
    // differ between wafers without making groups of them.
    const fields = (() => {
      const distinct = (k: string) => new Set(o.wafers.map(w => w.metadata?.[k]).filter(v => v !== undefined && v !== null && typeof v !== 'object').map(String)).size;
      // A date or a time by its name or by its values ("2025-06-18T08:50:00" under a key that does not say so).
      const dated = (k: string) => /date|time|timestamp/i.test(k) || o.wafers.some(w => /^\d{4}-\d{2}-\d{2}([T ]|$)/.test(String(w.metadata?.[k] ?? '')));
      const grouping = (k: string) => !/^(waferId|wafer|lot|lotId)$/i.test(k) && !dated(k) && distinct(k) > 1;
      const named = (o.groupFields ?? []).filter(grouping);
      const rest = [...new Set(o.wafers.flatMap(w => Object.keys(w.metadata ?? {})))]
        .filter(k => grouping(k) && !named.includes(k) && distinct(k) <= Math.max(2, Math.floor(o.wafers.length / 2)));
      // Not a field the wafer's own label already carries ("W10 · FF" beside a Split column of FF).
      const inLabel = (k: string) => o.wafers.every(w => { const v = w.metadata?.[k]; return v === undefined || v === null || w.label.split(' · ').includes(String(v)); });
      // One field: the yield bar and Open keep their room in a narrow panel.
      return [...new Set([...named, ...rest])].filter(k => !inLabel(k)).slice(0, 1);
    })();
    const ranked = o.wafers.filter(w => w.yieldPercent !== null).sort((a, b) => a.yieldPercent! - b.yieldPercent!);
    views.push({
      id: 'ref:wafers', title: 'Wafer yield',
      headline: ranked.length ? `Lowest: ${ranked.slice(0, 2).map(w => `${w.label} ${pct(w.yieldPercent)}`).join(', ')}` : '',
      note: 'Each wafer’s own yield. Click a wafer to outline it on the map.',
      build: (content, rerender) => content.appendChild(buildPanelTable({
        columns: [
          { key: 'wafer', label: 'Wafer', value: w => w.label },
          ...fields.map(f => ({ key: `f:${f}`, label: o.actions.attributes?.[f]?.label ?? attributeLabel(f), value: (w: RefWafer) => w.metadata?.[f] === undefined ? undefined : String(w.metadata[f]) })),
          { key: 'yield', label: 'Yield', numeric: true, value: w => w.yieldPercent ?? undefined, text: w => pct(w.yieldPercent), bar: {} },
        ],
        rows: o.wafers, sort: sortOf('wafers', 'yield', 1), rowKey: w => `wafer:${w.index}`, activeKey: activeSelection,
        onRow: w => show({ key: `wafer:${w.index}`, label: w.label, waferIndices: [w.index] }),
        rowLink: o.onOpenWafer ? w => ({ label: 'Open', ariaLabel: `Open ${w.label}`, onClick: () => o.onOpenWafer!(w.index) }) : undefined,
        rerender, ownerDocument: content.ownerDocument,
      })),
    });
  }

  // Regions: ring and quadrant yield, every wafer's dies pooled; a row shows its dies on each wafer.
  const positioned = o.wafers.filter((w): w is RefWafer & { wafer: Wafer } => !!w.wafer);
  if (o.binsAreData && positioned.length) {
    const ringCount = o.ringCount();
    const data = (builder: typeof buildRingRegions) => buildRegionYieldData(positioned.map(w => [...w.dies]), positioned.map(w => w.wafer), ringCount, k => positioned[k].passBins, builder);
    const rings = data(buildRingRegions), quads = data(buildQuadrantRegions);
    const lowest = [...rings].sort((a, b) => a.yieldPercent - b.yieldPercent)[0];
    const regionTable = (id: string, label: string, rows: RegionYieldDatum[], builder: typeof buildRingRegions, rerender: () => void, doc: Document) => buildPanelTable({
      columns: [
        { key: 'region', label, value: r => r.label },
        { key: 'dies', label: 'Dies', numeric: true, value: r => r.n, text: r => r.n.toLocaleString('en-GB') },
        { key: 'yield', label: 'Yield', numeric: true, value: r => r.yieldPercent, text: r => pct(r.yieldPercent), bar: {} },
      ],
      rows, sort: sortOf(id, 'region', 1), rowKey: r => `region:${r.key}`, activeKey: activeSelection,
      onRow: r => show({ key: `region:${r.key}`, label: r.label, dieKeysByWafer: Object.fromEntries(positioned.map(w => [w.index, diesInRegion(w.dies, w.wafer, ringCount, r.key, builder).map(getDieKey)])) }),
      rerender, ownerDocument: doc,
    });
    if (rings.length || quads.length) views.push({
      id: 'ref:regions', title: 'Regions',
      headline: lowest ? `Lowest: ${lowest.label}, ${pct(lowest.yieldPercent)}` : '',
      note: o.lot ? `All wafers’ dies together. Click a region to show its dies on the map.` : 'Click a region to show its dies on the map.',
      build: (content, rerender) => {
        if (rings.length) content.appendChild(regionTable('rings', 'Ring', rings, buildRingRegions, rerender, content.ownerDocument));
        if (quads.length) { const q = regionTable('quads', 'Quadrant', quads, buildQuadrantRegions, rerender, content.ownerDocument); q.style.marginTop = SPACE.md; content.appendChild(q); }
      },
    });
  }

  // Bins: each bin's share of the dies, in its map colour; a row filters the map to it, as its legend entry does.
  if (o.binsAreData) {
    const allDies = o.wafers.flatMap(w => w.dies);
    const kinds = (['hard', 'soft'] as const).map(mode => {
      const counts = binCountsFrom(allDies, mode);
      return { mode, counts, rows: counts.size ? binBreakdownRows(counts, mode === 'hard' ? o.hbinDefs : o.sbinDefs, o.binColors.pass[mode]) : [] };
    }).filter(k => k.rows.length);
    const first = o.plotMode === 'softBin' || o.plotMode === 'stackedSoftBins' ? kinds.find(k => k.mode === 'soft') ?? kinds[0] : kinds[0];
    if (first) {
      const fails = first.rows.filter(r => !r.passing).slice(0, 2);
      views.push({
        id: 'ref:bins', title: first.mode === 'hard' && kinds.length === 1 ? 'Hard bins' : 'Bins',
        headline: fails.map(r => `Bin ${r.bin}: ${pct(r.percent)}`).join(', '),
        note: `Share of all ${totalOf(first.counts).toLocaleString('en-GB')} dies. Click a bin to show its dies on the map.`,
        build: (content, rerender) => {
          for (const k of kinds) {
            const colors = k.mode === 'hard' ? o.binColors.hard : o.binColors.soft;
            const kind = k.mode === 'hard' ? 'hardBin' as const : 'softBin' as const;
            if (kinds.length > 1) content.appendChild(el('div', { fontWeight: '600', color: CLR.value, margin: `${content.childElementCount ? SPACE.md : '0'} 0 ${SPACE.xs}` }, k.mode === 'hard' ? 'Hard bins' : 'Soft bins'));
            content.appendChild(buildPanelTable({
              columns: [
                { key: 'bin', label: 'Bin', numeric: false, value: r => r.bin, text: r => String(r.bin), swatch: r => colors.get(r.bin) ?? NO_DATA_FILL },
                { key: 'name', label: 'Name', value: r => r.name ?? (r.passing ? 'Pass' : '') },
                { key: 'dies', label: 'Dies', numeric: true, value: r => r.count, text: r => r.count.toLocaleString('en-GB') },
                { key: 'share', label: 'Share', numeric: true, value: r => r.percent, text: r => pct(r.percent), bar: { colour: r => colors.get(r.bin) } },
              ],
              rows: k.rows, sort: sortOf(`bins:${k.mode}`, 'share', -1), rowKey: r => binRowKey(k.mode, r.bin), activeKey: filtered,
              onRow: r => show({ key: binRowKey(k.mode, r.bin), label: r.label, bin: { kind, bin: r.bin } }),
              rerender, ownerDocument: content.ownerDocument,
            }));
          }
        },
      });
    }
  }

  // Parametric tests: dies outside each test's limits; a row shows the test on the map with the dies it fails.
  const spec = (o.testSpecYield ?? []).filter(t => t.totalDies > 0);
  if (spec.length) {
    const low = [...spec].sort((a, b) => (a.yieldPercent ?? 101) - (b.yieldPercent ?? 101))[0];
    views.push({
      id: 'ref:tests', title: 'Parametric tests',
      headline: `${spec.length} test${spec.length === 1 ? '' : 's'}; lowest ${plainBinTerms(low.label)} ${pct(low.yieldPercent)}`,
      note: 'Yield against each test’s limits. Click a test to show it on the map, with the dies it fails.',
      fullTable: o.openDataTables,
      build: (content, rerender) => content.appendChild(buildPanelTable({
        columns: [
          { key: 'test', label: 'Test', value: t => t.label },
          { key: 'out', label: 'Dies outside limits', numeric: true, value: t => t.failLowDies + t.failHighDies, text: t => (t.failLowDies + t.failHighDies).toLocaleString('en-GB'), bar: {} },
          { key: 'yield', label: 'Yield', numeric: true, value: t => t.yieldPercent ?? undefined, text: t => pct(t.yieldPercent) },
        ],
        rows: spec, sort: sortOf('tests', 'yield', 1), rowKey: t => `test:${t.testNumber}`, activeKey: activeTest !== null ? `test:${activeTest}` : null,
        onRow: t => (onTestClick ? () => onTestClick(t.testNumber) : undefined),
        rerender, ownerDocument: content.ownerDocument,
      })),
    });
  }

  // Functional tests: pass rate; a row shows the dies that fail it.
  const func = (o.functionalYield ?? []).filter(t => t.totalDies > 0);
  if (func.length) {
    const low = [...func].sort((a, b) => (a.passRatePercent ?? 101) - (b.passRatePercent ?? 101))[0];
    views.push({
      id: 'ref:functional', title: 'Functional tests',
      headline: `${func.length} test${func.length === 1 ? '' : 's'}; lowest ${plainBinTerms(low.label)} ${pct(low.passRatePercent)}`,
      note: 'Pass rate of each functional test. Click a test to show it on the map, with the dies that fail it.',
      fullTable: o.openDataTables,
      build: (content, rerender) => content.appendChild(buildPanelTable({
        columns: [
          { key: 'test', label: 'Test', value: t => t.label },
          { key: 'failed', label: 'Failing dies', numeric: true, value: t => t.failDies, text: t => t.failDies.toLocaleString('en-GB'), bar: {} },
          { key: 'rate', label: 'Pass rate', numeric: true, value: t => t.passRatePercent ?? undefined, text: t => pct(t.passRatePercent) },
        ],
        rows: func, sort: sortOf('functional', 'rate', 1), rowKey: t => `test:${t.testNumber}`, activeKey: activeTest !== null ? `test:${activeTest}` : null,
        onRow: t => (onTestClick ? () => onTestClick(t.testNumber) : undefined),
        rerender, ownerDocument: content.ownerDocument,
      })),
    });
  }

  // Failing tests: parametric and functional together, by failing dies (the glance's Failing tests, in full).
  if (spec.length || func.length) {
    type Row = { n: number; label: string; kind: string; dies: number; rate: number | null };
    const rows: Row[] = [
      ...spec.map(t => ({ n: t.testNumber, label: t.label, kind: 'Limits', dies: t.failLowDies + t.failHighDies, rate: t.yieldPercent ?? null })),
      ...func.map(t => ({ n: t.testNumber, label: t.label, kind: 'Functional', dies: t.failDies, rate: t.passRatePercent ?? null })),
    ];
    views.push({
      id: 'ref:failing', title: 'Failing tests', headline: '',
      note: 'Dies outside each test’s limits, or failing a functional test. Click a test to show it on the map.',
      fullTable: o.openDataTables,
      build: (content, rerender) => content.appendChild(buildPanelTable({
        columns: [
          { key: 'test', label: 'Test', value: t => plainBinTerms(t.label) },
          { key: 'kind', label: 'Judged by', value: t => t.kind },
          { key: 'dies', label: 'Failing dies', numeric: true, value: t => t.dies, text: t => t.dies.toLocaleString('en-GB'), bar: {} },
          { key: 'rate', label: 'Pass rate', numeric: true, value: t => t.rate ?? undefined, text: t => pct(t.rate) },
        ],
        rows, sort: sortOf('failing', 'dies', -1), rowKey: t => `test:${t.n}`,
        activeKey: activeTest !== null ? `test:${activeTest}` : null,
        onRow: t => (onTestClick ? () => onTestClick(t.n) : undefined),
        rerender, ownerDocument: content.ownerDocument,
      })),
    });
  }

  if (o.details) views.push({ id: 'ref:details', title: o.details.title, headline: o.details.headline, build: content => o.details!.build(content) });
  return views;
}

/** The data the glance sections read: the same as the reference views', and the analysis they flag from. */
type GlanceInput = Parameters<typeof referenceViews>[0];

/** Fail bins written out in Where the dies go, and tests in Failing tests, before "N more". */
const GLANCE_ROWS = 5;
/** Below this many judged dies per site the panel does not compare sites: one wafer's 55 dies a site is noise. */
const MIN_SITE_DIES = 150;

/**
 * The lot (or wafer) at a glance, in a fixed order under the yield: the wafers as a strip with the lowest named (a lot),
 * where the dies go (fail bins), which tests fail, on the wafer (rings, for one wafer), and the test sites. Each row
 * shows its dies on the map; each section's "▸" opens the full table in the panel's place. The analysis is not repeated
 * here, except that a site an item names is marked and its line says what it fails.
 */
function glanceSections(o: GlanceInput, openView: (id: string) => void, synthesis: { items: SynthesisItem[]; also?: { items: SynthesisItem[] }; small?: SynthesisItem[] }): HTMLElement[] {
  const out: HTMLElement[] = [];
  const doc = o.panel.ownerDocument;
  const { onShowDies, activeSelection = null, onTestClick, activeTest = null } = o.actions;
  const pct = (v: number) => `${v.toFixed(1)}%`;
  const count = (n: number) => Math.round(n).toLocaleString('en-GB');

  const head = (title: string, right?: string, view?: string): HTMLElement => {
    const h = el('div', { display: 'flex', alignItems: 'baseline', gap: SPACE.sm, margin: `${SPACE.md} 0 ${SPACE.xs}` });
    const t = view ? textLink(`${title} ▸`, () => openView(view), `${title}: the full table`, 'Open the full table') : el('span', {}, title);
    if (view) t.dataset.wmapReference = view;
    Object.assign(t.style, { fontSize: FONT.body, fontWeight: '600', color: LABEL_COLOR, padding: '0', textDecoration: 'none' } as Partial<CSSStyleDeclaration>);
    t.setAttribute('role', 'heading');
    t.setAttribute('aria-level', '3');
    h.appendChild(t);
    if (right) h.appendChild(el('span', { marginLeft: 'auto', fontSize: FONT.meta, color: LABEL_COLOR, fontVariantNumeric: 'tabular-nums' }, right));
    return h;
  };
  const bar = (frac: number, colour: string, width = '80px'): HTMLElement => {
    const track = el('span', { display: 'inline-block', width, height: '8px', borderRadius: RADIUS.pill, background: CLR.separator, overflow: 'hidden', flexShrink: '0' });
    track.appendChild(el('span', { display: 'block', height: '100%', width: `${Math.max(0, Math.min(1, frac)) * 100}%`, background: colour }));
    track.setAttribute('aria-hidden', 'true');
    return track;
  };
  /** One glance row: a button that shows its dies on the map, or a plain row when nothing can show them. */
  const glanceRow = (cells: HTMLElement[], act: ((e: MouseEvent) => void) | undefined, key: string, active: boolean, tip?: string): HTMLElement => {
    const style = { display: 'flex', alignItems: 'center', gap: SPACE.sm, width: '100%', textAlign: 'left', font: 'inherit', fontSize: FONT.body,
      lineHeight: LEADING.base, color: CLR.text, border: `1px solid ${active ? CLR.controlBorder : 'transparent'}`, borderRadius: RADIUS.container,
      background: active ? CLR.bgActive : 'transparent', padding: `${SPACE.xxs} ${SPACE.sm}`, fontVariantNumeric: 'tabular-nums' } as Partial<CSSStyleDeclaration>;
    if (!act) { const d = el('div', style); d.append(...cells); return d; }
    const b = el('button', { ...style, cursor: 'pointer' }) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.wmapGlance = key;
    b.setAttribute('aria-current', active ? 'true' : 'false');
    if (active) b.dataset.on = 'true';
    b.append(...cells);
    wireControlHover(b, 'bare');
    wireTooltip(b, tip ?? SHOW_ON_MAP_TIP);
    b.addEventListener('click', act);
    return b;
  };
  const show = showRow(onShowDies);
  const filtered = filteredBinRowKeys(o.plotMode, o.highlightBin);
  const keysWhere = (pick: DiePick) => keysByWafer(o.wafers, pick);

  // ── The wafers, as a strip (a lot) ──────────────────────────────────────────────────────────────────────────────
  const ranked = o.wafers.filter(w => w.yieldPercent !== null);
  if (o.lot && ranked.length > 1) {
    const box = el('div', { margin: `${SPACE.sm} 0 ${SPACE.xxs}` });
    box.dataset.wmapWaferStrip = '1';
    const mean = ranked.reduce((n, w) => n + w.yieldPercent!, 0) / ranked.length;
    // Low: a point or more under the wafers' mean, by the report's shortfall rule; at most three are named, worst first.
    const short = [...ranked].filter(w => shortfallStep(w.yieldPercent! - mean) > 0).sort((a, b) => a.yieldPercent! - b.yieldPercent!);
    const lowest = short.slice(0, 3);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    // Bars above, and under each low wafer's bar a short mark in the warning colour.
    const W = 280, BARS = 40, H = BARS + 5, gap = 2, bw = Math.max(2, (W - gap * (ranked.length - 1)) / ranked.length);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', String(H));
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Yield of each of ${ranked.length} wafers, ${pct(minOf(ranked.map(w => w.yieldPercent!)))} to ${pct(maxOf(ranked.map(w => w.yieldPercent!)))}`);
    ranked.forEach((w, i) => {
      const h = Math.max(1, BARS * w.yieldPercent! / 100);
      const r = doc.createElementNS(NS, 'rect');
      r.setAttribute('x', String(i * (bw + gap)));
      r.setAttribute('y', String(BARS - h));
      r.setAttribute('width', String(bw));
      r.setAttribute('height', String(h));
      r.setAttribute('fill', QUANTITY_BAR);
      if (short.includes(w)) {
        const tick = doc.createElementNS(NS, 'rect');
        for (const [k, v] of [['x', String(i * (bw + gap))], ['y', String(BARS + 2)], ['width', String(bw)], ['height', '3'], ['fill', CLR.warnText]]) tick.setAttribute(k, v);
        svg.appendChild(tick);
      }
      // wafermap's own tooltip, not the browser's slow, unthemed SVG <title>.
      wireTooltip(r as unknown as HTMLElement, `${w.label}: ${pct(w.yieldPercent!)}${onShowDies ? `\n${SHOW_ON_MAP_TIP}` : ''}`);
      if (onShowDies) {
        r.style.cursor = 'pointer';
        r.addEventListener('click', () => onShowDies({ key: `wafer:${w.index}`, label: w.label, waferIndices: [w.index] }));
      }
      svg.appendChild(r);
    });
    const line = doc.createElementNS(NS, 'line');
    const y = BARS - BARS * mean / 100;
    for (const [k, v] of [['x1', '0'], ['x2', String(W)], ['y1', String(y)], ['y2', String(y)], ['stroke', CLR.value], ['stroke-width', '1'], ['stroke-dasharray', '3 3']]) line.setAttribute(k, v);
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);
    box.appendChild(svg);
    const names = el('div', { fontSize: FONT.body, color: LABEL_COLOR, lineHeight: LEADING.base, display: 'flex', flexWrap: 'wrap', gap: `0 ${SPACE.xs}`, alignItems: 'baseline' });
    names.appendChild(el('span', {}, lowest.length ? 'Below the mean:' : 'Every wafer within a point of the mean'));
    lowest.forEach((w, i) => {
      const link = textLink(`${w.label} ${pct(w.yieldPercent!)}${i < lowest.length - 1 ? ',' : ''}`, () => onShowDies?.({ key: `wafer:${w.index}`, label: w.label, waferIndices: [w.index] }), `Outline ${w.label} on the map`, 'Outline this wafer on the map');
      Object.assign(link.style, { padding: '0', color: i === 0 ? CLR.warnText : CLR.text, fontWeight: i === 0 ? '600' : '400', textDecoration: 'none' } as Partial<CSSStyleDeclaration>);
      if (!onShowDies) link.disabled = true;
      names.appendChild(link);
    });
    const all = textLink('All wafers ▸', () => openView('ref:wafers'), undefined, 'Open the table of all wafers');
    all.dataset.wmapReference = 'ref:wafers';
    all.style.padding = '0';
    all.style.marginLeft = 'auto';
    names.appendChild(all);
    box.appendChild(names);
    out.push(box);
  }

  // ── Where the dies go: the fail bins ────────────────────────────────────────────────────────────────────────────
  if (o.binsAreData) {
    const allDies = o.wafers.flatMap(w => w.dies);
    // Soft bins when the map shows them, or when the dies carry no hard bin.
    const mode: 'hard' | 'soft' = ((o.plotMode === 'softBin' || o.plotMode === 'stackedSoftBins') || binFieldOf([allDies]) === 'sbin') && binCountsFrom(allDies, 'soft').size ? 'soft' : 'hard';
    const counts = binCountsFrom(allDies, mode);
    const rows = counts.size ? binBreakdownRows(counts, mode === 'hard' ? o.hbinDefs : o.sbinDefs, o.binColors.pass[mode]) : [];
    const fails = rows.filter(r => !r.passing).sort((a, b) => b.count - a.count);
    if (fails.length) {
      const total = totalOf(counts);
      const failing = fails.reduce((n, r) => n + r.count, 0);
      const box = el('div', {});
      box.dataset.wmapGlanceSection = 'bins';
      box.appendChild(head('Where the dies go', `${count(failing)} fail · ${pct(100 * failing / total)}`, 'ref:bins'));
      const colours = mode === 'hard' ? o.binColors.hard : o.binColors.soft;
      const kind = mode === 'hard' ? 'hardBin' as const : 'softBin' as const;
      for (const r of fails.slice(0, GLANCE_ROWS)) {
        const colour = colours.get(r.bin) ?? NO_DATA_FILL;
        const sw = el('span', {});
        sw.style.cssText = `${chartSwatchCss(colour)};flex-shrink:0`;
        sw.setAttribute('aria-hidden', 'true');
        const name = el('span', { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
        name.append(`Bin ${r.bin}`);
        if (r.name) name.appendChild(el('span', { color: LABEL_COLOR }, ` ${r.name}`));
        const key = binRowKey(mode, r.bin);
        box.appendChild(glanceRow([sw, name, bar(r.count / fails[0].count, colour, '44px'), el('span', { width: '44px', textAlign: 'right' }, count(r.count)), el('span', { width: '40px', textAlign: 'right', color: LABEL_COLOR }, pct(r.percent))],
          show({ key, label: r.label, bin: { kind, bin: r.bin } }), key, filtered.has(key),
          `${r.label}\n${SHOW_ON_MAP_TIP}`));
      }
      if (fails.length > GLANCE_ROWS) {
        const more = textLink(`${fails.length - GLANCE_ROWS} more bins ▸`, () => openView('ref:bins'));
        more.style.padding = `0 ${SPACE.sm}`;
        box.appendChild(more);
      }
      out.push(box);
    }
  }

  // ── Failing tests: parametric (outside limits) and functional (failing) together, by failing dies ────────────────
  type TestRow = { n: number; label: string; dies: number; total: number };
  const tests: TestRow[] = [
    ...(o.testSpecYield ?? []).filter(t => t.totalDies > 0).map(t => ({ n: t.testNumber, label: t.label, dies: t.failLowDies + t.failHighDies, total: t.totalDies })),
    ...(o.functionalYield ?? []).filter(t => t.totalDies > 0).map(t => ({ n: t.testNumber, label: t.label, dies: t.failDies, total: t.totalDies })),
  ].filter(t => t.dies > 0).sort((a, b) => b.dies - a.dies);
  if (tests.length) {
    const box = el('div', {});
    box.dataset.wmapGlanceSection = 'tests';
    box.appendChild(head('Failing tests', `dies · % of ${o.lot ? 'lot' : 'wafer'}`, 'ref:failing'));
    for (const t of tests.slice(0, GLANCE_ROWS)) {
      const label = plainBinTerms(t.label);
      const name = el('span', { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, label);
      const cells = [name, bar(t.dies / tests[0].dies, QUANTITY_BAR, '44px'), el('span', { width: '44px', textAlign: 'right' }, count(t.dies)), el('span', { width: '40px', textAlign: 'right', color: LABEL_COLOR }, pct(100 * t.dies / t.total))];
      box.appendChild(glanceRow(cells, onTestClick ? () => onTestClick(t.n) : undefined, `test:${t.n}`, activeTest === t.n, 'Click to show this test on the map, with the dies it fails'));
    }
    if (tests.length > GLANCE_ROWS) {
      const more = textLink(`${tests.length - GLANCE_ROWS} more tests ▸`, () => openView('ref:failing'));
      more.style.padding = `0 ${SPACE.sm}`;
      box.appendChild(more);
    }
    out.push(box);
  }

  // ── On the wafer: rings, for one wafer (a lot's place on the wafer is in Worth a look and Insights) ─────────────
  const positioned = o.wafers.filter((w): w is RefWafer & { wafer: Wafer } => !!w.wafer);
  if (!o.lot && o.binsAreData && positioned.length) {
    const ringCount = o.ringCount();
    const rings = buildRegionYieldData(positioned.map(w => [...w.dies]), positioned.map(w => w.wafer), ringCount, k => positioned[k].passBins, buildRingRegions);
    const quads = buildRegionYieldData(positioned.map(w => [...w.dies]), positioned.map(w => w.wafer), ringCount, k => positioned[k].passBins, buildQuadrantRegions);
    if (rings.length) {
      const box = el('div', {});
      box.dataset.wmapGlanceSection = 'wafer';
      box.appendChild(head('On the wafer', 'yield', 'ref:regions'));
      for (const r of rings) {
        const key = `region:${r.key}`;
        box.appendChild(glanceRow([el('span', { flex: '1' }, r.label), bar(r.yieldPercent / 100, QUANTITY_BAR, '96px'), el('span', { width: '44px', textAlign: 'right' }, pct(r.yieldPercent))],
          show({ key, label: r.label, dieKeysByWafer: Object.fromEntries(positioned.map(w => [w.index, diesInRegion(w.dies, w.wafer, ringCount, r.key, buildRingRegions).map(getDieKey)])) }), key, activeSelection === key));
      }
      if (quads.length) {
        const lo = minOf(quads.map(q => q.yieldPercent)), hi = maxOf(quads.map(q => q.yieldPercent));
        box.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR, padding: `${SPACE.xxs} ${SPACE.sm}` }, `Quadrants ${pct(lo)}–${pct(hi)}.`));
      }
      out.push(box);
    }
  }

  // ── Test sites ──────────────────────────────────────────────────────────────────────────────────────────────────
  const siteTally = new Map<number, { pass: number; total: number }>();
  for (const w of o.wafers) {
    const passSet = new Set(w.passBins);
    for (const d of w.dies) {
      if (!siteJudged(d, passSet)) continue;
      const t = siteTally.get(d.siteNum!) ?? siteTally.set(d.siteNum!, { pass: 0, total: 0 }).get(d.siteNum!)!;
      t.total++;
      if (diePassStatus(d, passSet)) t.pass++;
    }
  }
  if (siteTally.size > 1) {
    const sites = [...siteTally].sort((a, b) => a[0] - b[0]);
    const box = el('div', {});
    box.dataset.wmapGlanceSection = 'sites';
    box.appendChild(head('Test sites', 'yield'));
    const enough = sites.every(([, t]) => t.total >= MIN_SITE_DIES);
    const all = [...synthesis.items, ...(synthesis.also?.items ?? []), ...(synthesis.small ?? [])];
    const siteItem = all.find(it => it.category === 'sites');
    const flagged = siteItem ? Number(/Site (\d+)/.exec(siteItem.subject)?.[1]) : NaN;
    if (enough) {
      for (const [site, t] of sites) {
        const y = 100 * t.pass / t.total;
        const key = `site:${site}`;
        const on = site === flagged;
        box.appendChild(glanceRow([el('span', { flex: '1', fontWeight: on ? '600' : '400', color: on ? CLR.warnText : CLR.text }, `Site ${site}`), bar(y / 100, on ? CLR.warnText : QUANTITY_BAR, '96px'), el('span', { width: '44px', textAlign: 'right' }, pct(y))],
          // The dies the yield beside it is out of.
          show({ key, label: `Site ${site}`, dieKeysByWafer: keysWhere(siteRule(site)) }), key, activeSelection === key));
      }
      if (siteItem) box.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR, lineHeight: LEADING.base, padding: `${SPACE.xxs} ${SPACE.sm}` }, plainBinTerms(siteItem.reason)));
    } else {
      const ys = sites.map(([, t]) => 100 * t.pass / t.total);
      box.appendChild(el('div', { fontSize: FONT.body, color: LABEL_COLOR, lineHeight: LEADING.base, padding: `0 ${SPACE.sm}` },
        `${pct(minOf(ys))}–${pct(maxOf(ys))} across ${sites.length} sites; about ${count(sites[0][1].total)} dies each is too few to tell them apart.`));
    }
    out.push(box);
  }
  return out;
}

/**
 * {@link renderWaferSummaryContentSteps}, run straight through — the entry for a
 * caller that does not stage its render.
 */
export function renderWaferSummaryContent(...args: Parameters<typeof renderWaferSummaryContentSteps>): void {
  drain(renderWaferSummaryContentSteps(...args));
}

/**
 * @internal Render all wafer-level sections into a panel element, as a
 * {@link Chunked} computation. Clears existing content.
 *
 * Chunked for the same reason the lot panel is: the Test Values table walks
 * every die once per test, which on a single 400,000-die wafer is seconds of
 * uninterruptible work on the main thread. Sections are appended as they are
 * built, so the panel fills in. The synchronous entry above is this drained —
 * one implementation, not a second progressive copy.
 */
export function* renderWaferSummaryContentSteps(
  panel: HTMLDivElement,
  params: {
    wafer:        Wafer;
    dies:         Die[];
    yieldSummary?: YieldSummary;
    dataCoverage?: { filledDies: number; totalDies: number; edgeExcludedDies: number; ratio: number };
    hbinDefs?:    BinDef[];
    sbinDefs?:    BinDef[];
    testDefs?:    TestDef[];
    statsSummary?: StatsSummary;
    /**
     * Warnings to show above the panel. Collected by the renderer via
     * `collectWarnings` so this banner, the toolbar indicator and `onWarning`
     * all show the same set. Falls back to the summary's own analysis warnings
     * when omitted, which is the only set a bare panel could know about.
     */
    warnings?: WaferWarning[];
    /** The map's own pass bins (`WaferMapResult.passBins`): every yield and bin verdict in the panel judges by them. */
    passBins:     number[];
    /** The map's own ring count (`WaferMapResult.ringCount`). Required, never defaulted. */
    ringCount:    number;
    /** The map's resolved bin colours (`View.binColors`), so bars match die fills. */
    binColors?:   BinColors;
    /**
     * The map's active plot mode. Selects which bin type the bin breakdown opens
     * on, so the panel describes the population actually on screen — see
     * `buildBinBreakdownSection`. Omitting it falls back to whichever bin type
     * has data, which is the old (wrong-for-soft-bin-maps) behaviour.
     */
    plotMode?:    PlotMode;
    /** The map's legend filter, so the bin rows say what the legend says. */
    highlightBin?: number | number[];
    fallbackFormat?: 'si' | 'engineering';
    onFindingClick?: (finding: StatsFinding, row: HTMLButtonElement) => void;
    activeFindingId?: string | null;
    /** Shows a test on the map with the dies it fails, for the "What stands out" rows about a test. */
    onTestClick?: (testNumber: number) => void;
    /** The test `onTestClick` last showed, while it is still shown. */
    activeTest?: number | null;
    /** Opens a "What stands out" item's card in Insights (`synthesisKey`). Omitted ⇒ no Chart links. */
    onShowChart?: (key: string) => void;
    /** See {@link FindingsNotice} — a host row at the top of What stands out. */
    findingsNotice?: FindingsNotice;
    onSaveText?: SaveTextHandler;
    /** Label/order hints for die metadata columns, e.g. `WaferMapResult.metadataFields`. */
    metadataFields?: MetadataFieldDef[];
    /** See `RenderOptions.dieList` — gates the "View die list" link below. */
    dieListOptions?: DieListDisplayOptions;
    /** A die row clicked in the Data tables: show that die on its map. */
    onLocateDie?: (die: Die, waferIndex: number | undefined, testNumber?: number) => void;
    /** The host's wafer attributes (`attributes` on the render options): what the Data tables call each field. */
    attributes?: Record<string, FacetCuration>;
    /**
     * Suppress the "Wafer information" metadata section because the caller already
     * renders this metadata elsewhere — `renderWaferMap` passes true whenever its
     * identity header is mounted (`showIdentity`, the default), since that
     * header's expandable panel is built from the very same
     * `metadataEntries`/`buildCompactMetadataRows` helpers.
     *
     * This mirrors a decision the lot panel already makes for itself: it omits
     * the section unconditionally because the gallery's top strip covers it (see
     * `renderLotSummaryContent`). Two copies of the same fields in a 260px column,
     * authoritative in neither place, is the thing being avoided in both cases.
     */
    metadataShownElsewhere?: boolean;
    /** Receives the panel's Summary report and Data tables for the host's Export menu; the panel then draws no buttons for them. */
    onExportActions?: (actions: ExportAction[]) => void;
    /** Shows a bin's, a region's or a functional test's dies on the map. Omitted ⇒ those rows do not act. */
    onShowDies?: (selection: DieSelection) => void;
    /** The selection `onShowDies` last showed, while it is still shown. */
    activeSelection?: string | null;
  },
): Chunked<void> {
  const savedScroll = panel.scrollTop;
  panel.innerHTML = '';
  const {
    wafer, dies, yieldSummary, dataCoverage,
    hbinDefs, sbinDefs, testDefs,
    statsSummary, passBins, ringCount,
    binColors, plotMode, highlightBin,
    onFindingClick, activeFindingId = null, onTestClick, activeTest = null, onShowChart,
    findingsNotice,
    attributes, metadataShownElsewhere,
    onShowDies, activeSelection = null,
  } = params;

  panel.appendChild(panelHeader('Wafer Summary'));

  const warnings = params.warnings ?? collectWarnings({ statsSummary });
  if (warnings.length) panel.appendChild(buildWarningsBanner(warnings, panel.ownerDocument));

  const { openReport, openTables } = waferExportActions(panel, params);
  const reportRow = exportOrButtons(params.onExportActions, openReport, openTables);
  const lotStackStats = statsSummary?.stats.isLotStack ? statsSummary.stats : undefined;
  const stacked = lotStackStats?.lotSize !== undefined
    ? { lotSize: lotStackStats.lotSize, aggrMethod: fmtAggregationMethod(lotStackStats.aggregationMethod) }
    : undefined;
  // A value stack's dies carry one wafer's bins, not the stack's (stackBinsAreData): a bin breakdown
  // or a region yield counted from them would describe that wafer under the stack's name.
  const binsAreData = stackBinsAreData(lotStackStats !== undefined, lotStackStats?.aggregationMethod);

  if (!statsSummary) {
    // Nothing analysed: the figures alone, as sections.
    if (reportRow) panel.appendChild(reportRow);
    const meta = metadataShownElsewhere ? null : buildMetadataInfoSection([{ metadata: wafer.metadata ?? undefined }], stacked);
    if (meta) panel.appendChild(meta);
    if (yieldSummary && dataCoverage) panel.appendChild(buildYieldSection(yieldSummary, dataCoverage, passBins));
    yield;
    if (binsAreData) panel.appendChild(buildBinBreakdownSection({ dies, hbinDefs, sbinDefs, binColors, plotMode, passBins, panel }) ?? el('div'));
    panel.appendChild(el('div', { height: '12px', flexShrink: '0' }));
    panel.scrollTop = savedScroll;
    return;
  }

  const colours = binColors ?? resolveBinColors(dies, { passBins, hbinDefs, sbinDefs });
  const actions: SynthesisSectionActions = { onFindingClick, activeFindingId, onTestClick, activeTest, binColors: colours, onShowChart, attributes, notice: findingsNotice, onShowDies, activeSelection };
  const refInput: GlanceInput = {
    panel, lot: false, ringCount: () => ringCount, hbinDefs, sbinDefs, binColors: colours, plotMode, highlightBin, binsAreData,
    wafers: [{ index: 0, label: wafer.metadata?.waferId !== undefined ? String(wafer.metadata.waferId) : 'This wafer', wafer, dies, passBins,
      yieldPercent: statsSummary.stats.yieldPercent ?? null, metadata: wafer.metadata ?? undefined }],
    testSpecYield: statsSummary.stats.testSpecYield, functionalYield: statsSummary.stats.functionalYield,
    actions, openDataTables: openTables ?? undefined,
    details: {
      title: stacked ? 'Stack details' : 'Wafer details',
      headline: stacked ? `${stacked.lotSize} wafers stacked (${stacked.aggrMethod})` : `${dies.length.toLocaleString('en-GB')} dies`,
      build: content => {
        const meta = metadataShownElsewhere ? null : buildMetadataInfoSection([{ metadata: wafer.metadata ?? undefined }], stacked);
        if (meta) content.appendChild(meta);
        if (yieldSummary && dataCoverage) content.appendChild(buildYieldSection(yieldSummary, dataCoverage, passBins));
      },
    },
  };
  const references = referenceViews(refInput);
  yield;
  panel.appendChild(buildSynthesisSection(statsSummary, passBins, actions, panel, openReport ?? undefined, {
    references, reportRow, glance: (open, syn) => glanceSections(refInput, open, syn),
    drawChart: (item, into) => drawItemChart(item, into, [{ label: wafer.metadata?.waferId !== undefined ? String(wafer.metadata.waferId) : 'Wafer', dies, wafer, passBins, ringCount }], testDefs, attributes),
  }));

  // Browsers ignore padding-bottom on scrollable containers. A bottom spacer
  // ensures the last row is not clipped when scrolled to the end.
  panel.appendChild(el('div', { height: '12px', flexShrink: '0' }));

  panel.scrollTop = savedScroll;
}

/**
 * An item's chart, drawn in the panel's chart view: the same plot Insights draws for it, over the panel's wafers. Loaded
 * when first asked for, so a panel that never opens a chart never loads the chart code.
 */
function drawItemChart(
  item: SynthesisItem, into: HTMLElement,
  wafers: Array<{ label: string; dies: Die[]; wafer?: Wafer; waferIndex?: number; passBins: readonly number[]; ringCount: number }>,
  testDefs: TestDef[] | undefined, attributes: Record<string, FacetCuration> | undefined,
): () => void {
  const holder = el('div', { minHeight: '240px' });
  into.appendChild(holder);
  let destroy: (() => void) | undefined;
  let gone = false;
  void import('./panelChart.js').then(({ drawPanelChart }) => {
    if (gone) return;
    destroy = drawPanelChart(item, holder, wafers.map((w, i) => ({ ...w, waferIndex: w.waferIndex ?? i })), testDefs, attributes);
  });
  return () => { gone = true; destroy?.(); };
}

/** Render lot-level content into the panel. Clears existing content. */
/** A gallery item as the lot report reads it — every field optional, since a slot may not have loaded. */
type ReportItem = {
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
  const maps: ReportMap[] = [];
  items.forEach((item, i) => {
    if (!item?.wafer || !item.dies) return;
    maps.push({
      ...item,
      wafer: item.wafer,
      dies: item.dies,
      label: waferDisplayLabel(item, i),
      passBins: [...itemPassBins(item, passBins)],
      ringCount: itemRingCount(item, ringCount),
    });
  });
  return maps;
}

/**
 * {@link renderLotSummaryContentSteps}, run straight through — the entry for a
 * caller that is not staging the render across tasks.
 */
export function renderLotSummaryContent(...args: Parameters<typeof renderLotSummaryContentSteps>): void {
  drain(renderLotSummaryContentSteps(...args));
}

/**
 * @internal The lot summary panel as a {@link Chunked} computation: it pools
 * every die of every wafer and derives bin, region and per-test sections from
 * that pool, which at lot scale is the longest single piece of work anywhere in
 * this library — 15.3 s on a 50-wafer lot of 4,000 dies x 100 tests, enough for
 * the browser to offer to kill the page. Each step is one section, or one test
 * within the Test Values table, and each section is appended as it is built, so
 * the panel fills in rather than arriving at once.
 */
export function* renderLotSummaryContentSteps(
  panel: HTMLDivElement,
  params: {
    lotSummary:       LotStatsSummary;
    /** `passBins` on an item is that wafer's own (`WaferMapResult.passBins`) and wins over the top-level fallback. */
    items:            Array<ReportItem & { metadataFields?: MetadataFieldDef[] } | null>;
    hbinDefs?:        BinDef[];
    sbinDefs?:        BinDef[];
    testDefs?:        TestDef[];
    passBins?:        number[];
    ringCount?:       number;
    /** The gallery-wide bin colours, so bars match every card. */
    binColors?:       BinColors;
    /** The gallery's active plot mode — see the wafer panel's `plotMode`. */
    plotMode?:        PlotMode;
    /** The gallery's legend filter — see the wafer panel's `highlightBin`. */
    highlightBin?:    number | number[];
    fallbackFormat?:  'si' | 'engineering';
    onFindingClick?:  (finding: StatsFinding, row: HTMLButtonElement) => void;
    activeFindingId?: string | null;
    /** Shows a test on the map with the dies it fails, for the "What stands out" rows about a test. */
    onTestClick?: (testNumber: number) => void;
    /** The test `onTestClick` last showed, while it is still shown. */
    activeTest?: number | null;
    /** Opens a "What stands out" item's card in Insights (`synthesisKey`). Omitted ⇒ no Chart links. */
    onShowChart?: (key: string) => void;
    onWaferClick?:    (waferIndex: number) => void;
    /** See {@link FindingsNotice} — a host row at the top of What stands out. */
    findingsNotice?: FindingsNotice;
    onSaveText?: SaveTextHandler;
    /** See the wafer panel's `warnings` — collected by the renderer so every surface agrees. */
    warnings?: WaferWarning[];
    /** See `RenderOptions.dieList` — gates the "View die list" link below. */
    dieListOptions?: DieListDisplayOptions;
    /** A die row clicked in the Data tables: show that die on its map. */
    onLocateDie?: (die: Die, waferIndex: number | undefined, testNumber?: number) => void;
    /** The host's wafer attributes (`attributes` on the render options): what the Data tables call each field. */
    attributes?: Record<string, FacetCuration>;

    /** Receives the panel's Summary report and Data tables for the host's Export menu; the panel then draws no buttons for them. */
    onExportActions?: (actions: ExportAction[]) => void;
    /** Shows a group's wafers, a wafer, a bin's, a region's or a functional test's dies on the cards. Omitted ⇒ those rows do not act. */
    onShowDies?: (selection: DieSelection) => void;
    /** The selection `onShowDies` last showed, while it is still shown. */
    activeSelection?: string | null;
  },
): Chunked<void> {
  const savedScroll = panel.scrollTop;
  panel.innerHTML = '';
  const {
    lotSummary, items,
    hbinDefs, sbinDefs, testDefs,
    passBins, ringCount: ringCountOpt,
    binColors, plotMode, highlightBin,
    onFindingClick, activeFindingId = null, onTestClick, activeTest = null, onShowChart,
    onWaferClick,
    findingsNotice,
    attributes,
    onShowDies, activeSelection = null,
  } = params;
  // The lot-level ring figures use one ring count: the caller's own, else the first wafer's (wafers built with different
  // ring counts are named by `ring-count-mixed`, not pooled). There is no default.
  // Read only where a ring figure is drawn: a lot panel whose wafers have not resolved yet has none to draw.
  const lotRingCount = (): number => ringCountOpt ?? itemRingCount(items.find((it): it is NonNullable<typeof it> => !!it));

  // Names the population, not an assumed lot: "Lot LOT123 · 13 wafers" only
  // when every wafer records that lot, else "26 wafers from 2 lots" / "13 wafers".
  // The lot is the title ("Lot PVT-LOT-05 · 25 wafers"): the panel is already the Summary, and the shorter line fits.
  panel.appendChild(panelHeader(populationLabel(describeWaferPopulation(lotSummary.perWafer.map(pw => pw.summary.wafer)))));

  // collectWarnings de-duplicates on code+message: the same geometry advisory
  // legitimately fires on many wafers of a lot, and listing it once per wafer
  // would bury the one that differs.
  const allWarnings = params.warnings ?? collectWarnings({ lotStatsSummary: lotSummary });
  if (allWarnings.length) panel.appendChild(buildWarningsBanner(allWarnings, panel.ownerDocument));


  const allWafers: Wafer[] = [];
  const diesByWafer: Die[][] = [];
  const allDies: Die[] = [];
  // Index-aligned with allWafers (which skips items without a wafer), for region
  // yield: each wafer's dies and that wafer's own pass bins.
  const regionDies: Die[][] = [];
  const regionPassBins: (readonly number[])[] = [];
  // Per-die wafer attribution for the lot-wide die list below — the one
  // thing only this lot-pooled context can supply, since a single die
  // carries no wafer identity of its own. waferByDie feeds Ring/Quadrant
  // classification the same way waferLabelByDie feeds the "Wafer" column.
  const waferLabelByDie = new WeakMap<Die, string>();
  const waferByDie = new WeakMap<Die, Wafer>();
  for (let i = 0; i < items.length; i++) {
    // One wafer per step: pooling is only ~100 ms for a 200,000-die lot, but it
    // is the first thing to run and a step boundary here costs nothing.
    yield;
    const item = items[i];
    if (!item) { diesByWafer.push([]); continue; }
    if (item.wafer) {
      allWafers.push(item.wafer);
      regionDies.push(item.dies ?? []);
      regionPassBins.push(itemPassBins(item, passBins));
    }
    const wd = item.dies ?? [];
    const label = waferDisplayLabel(item, i);
    for (const d of wd) {
      waferLabelByDie.set(d, label);
      if (item.wafer) waferByDie.set(d, item.wafer);
    }
    diesByWafer.push(wd);
    // A loop, not `allDies.push(...wd)`: the spread passes one argument per
    // die, and V8 throws RangeError above ~131k of them — so this failed on a
    // single wafer with more dies than that, while any lot of ordinary wafers
    // passed.
    for (const d of wd) allDies.push(d);
  }

  const { openReport, openTables } = lotExportActions(panel, params);
  const reportRow = exportOrButtons(params.onExportActions, openReport, openTables);
  const perWaferSummaries = items.map(i => i?.statsSummary).filter((s): s is StatsSummary => !!s);

  // The pass bins are named only when every wafer shares them; a lot mixing programs gets items that rest on yield alone.
  const lotPassBins = commonPassBins(items.map(it => (it ? itemPassBins(it, passBins) : undefined)).filter((b): b is readonly number[] => b !== undefined));
  // The gallery-wide colours when given; otherwise resolved wafer by wafer, so a lot mixing test
  // programs is judged per wafer here too.
  const lotBinColors = binColors ?? resolveBinColorsByWafer(
    items.flatMap((it) => it ? [{ dies: it.dies ?? [], passBins: itemPassBins(it, passBins) }] : []),
    { hbinDefs, sbinDefs }).colors;
  const actions: SynthesisSectionActions = { onFindingClick, activeFindingId, onTestClick, activeTest, binColors: lotBinColors, onShowChart, attributes, onOpenWafer: onWaferClick, notice: findingsNotice, onShowDies, activeSelection };
  const present = items.map((it, i) => ({ it, i })).filter((x): x is { it: NonNullable<typeof x.it>; i: number } => !!x.it);
  const population = describeWaferPopulation(lotSummary.perWafer.map(pw => pw.summary.wafer));
  const refInput: GlanceInput = {
    panel, lot: true, ringCount: lotRingCount, hbinDefs, sbinDefs, binColors: lotBinColors, plotMode, highlightBin, binsAreData: true,
    groupFields: (() => {
      const syn = buildSynthesis(lotSummary, { passBins: lotPassBins, attributes });
      const all = [...syn.items, ...(syn.also?.items ?? []), ...(syn.possible ?? [])];
      return [...new Set(all.flatMap(it => it.target.kind === 'group' ? [it.target.field] : groupedByField(it) !== undefined ? [groupedByField(it)!] : []))];
    })(),
    wafers: present.map(({ it, i }) => ({
      index: i, label: waferDisplayLabel(it, i), wafer: it.wafer, dies: it.dies ?? [], passBins: itemPassBins(it, passBins),
      yieldPercent: lotSummary.perWafer.find(pw => pw.waferIndex === i)?.summary.stats.yieldPercent ?? it.statsSummary?.stats.yieldPercent ?? null,
      metadata: it.wafer?.metadata ?? undefined,
    })),
    testSpecYield: lotSummary.stats.testSpecYield, functionalYield: lotSummary.stats.functionalYield,
    actions, onOpenWafer: onWaferClick, openDataTables: openTables ?? undefined,
    details: {
      title: 'Lot details', headline: populationLabel(population),
      build: content => {
        content.appendChild(buildLotOverviewSection(lotSummary, perWaferSummaries));
        // What every wafer of the lot shares (part type, program, tester), named as the rest of the app names it.
        const shared = metadataEntries(commonMetadata(present.map(({ it }) => ({ metadata: it.wafer?.metadata ?? undefined }))) ?? {});
        if (shared.length) {
          const box = el('div', { marginTop: SPACE.md });
          box.dataset.wmapLotShared = '1';
          for (const [k, v] of shared) box.appendChild(kvRow(attributes?.[k]?.label ?? attributeLabel(k), v));
          content.appendChild(box);
        }
      },
    },
  };
  const references = referenceViews(refInput);
  yield;
  panel.appendChild(buildSynthesisSection(lotSummary, lotPassBins, actions, panel, openReport, {
    references, reportRow, glance: (open, syn) => glanceSections(refInput, open, syn),
    drawChart: (item, into) => drawItemChart(item, into, present.map(({ it, i }) => ({
      label: waferDisplayLabel(it, i), dies: it.dies ?? [], wafer: it.wafer, waferIndex: i, passBins: itemPassBins(it, passBins), ringCount: itemRingCount(it, ringCountOpt),
    })), testDefs, attributes),
  }));

  panel.appendChild(el('div', { height: '12px', flexShrink: '0' }));

  panel.scrollTop = savedScroll;
}

