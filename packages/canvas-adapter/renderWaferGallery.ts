import { createViewSwitch, type ViewSwitch } from './viewSwitch.js';
import { columnKeyChoice, keyBelongsToWindow, trackReader } from './charts/cardColumns.js';
import { composeChartPng } from './composePng.js';
import { waferOpenMode } from './openWaferMode.js';
import type { ReaderColors } from './charts/divergingScale.js';
import { createSummaryToggle, type SummaryToggle } from './summaryToggle.js';
import type { PlotMode } from '../renderer/buildView.js';
import { getUniqueTestNumbers, resolveTestNumber, findTestDef, collectMetadataValues } from '../renderer/buildView.js';
import { metadataCategoricalValue } from '../core/metadata.js';
import { resolveBinColorsForMaps, mergeBinDefs, binColorWarning, mixedPassBinsWarning, binColorsEqual, type BinColors } from '../renderer/binColors.js';
import { commonPassBins, itemPassBins } from '../core/passBins.js';
import { PAT_MODE_FIELD, PAT_MODE_KEY, PAT_MODE_ORDER, isPatMode, patModeOffered, withPatField, withPatVerdicts } from './patMode.js';
import { requireRingCount } from '../core/ringCount.js';
import { NO_DATA_FILL } from '../renderer/colorMap.js';
import { effectiveDataColors } from '../renderer/dataColors.js';
import { metadataValueColor } from '../renderer/colorMap.js';
import { isDarkCanvas, resolveCanvasTheme, sharedCanvasTheme } from './canvasTheme.js';
import { watchTheme } from './themeWatch.js';
import { followBackdrop } from './backdrop.js';
import { ICONS } from './icons.js';
import { chromeButtonFrom, chromeSeparator, fitChromeRow, fitViewSwitch, labelChromeButton, styleChromeSurface, syncChromeSeparators, type ChromeFit } from './chromeRow.js';
import { setHint, SHADOW, MOTION, LEADING, TRACKING, wireControlHover, SPACE, EDGE_GUTTER, MAP_CHROME_INSET, RADIUS, FONT, CLR, sevColor, MODE_LABELS, BIN_LEGEND_MODES, STACKED_MODES, applyOverlayZ, getTooltip, hideTooltip, createToolbarHelpers, buildModeMenuEl, openDetachWindow, openFloatingWindow, openModal, copyWmapThemeTokens, syncWmapPopupTheme, makePaletteBtn, setDataColorVars, makeLogScaleBtn, legendStyleRows, makeViewBtn, makeExportBtn, isReoriented, orientationRows, menuLayerFor, saveImageBlob, markMenuTrigger, wireMenuA11y, wireTooltip, requestedPassFailDisplay, overlayMenuRows, anyOverlayActive, openCompactDiagnostics, roomForPanel, logWmapVersionOnce, type ModeEntry, type SaveImageHandler, type SaveTextHandler, type CheckMenuRow, type OverlayHandle , buildDataModeEntries, metadataKeyHasData, metadataModeEntry, plotModeName, wireModeButtonName, type ModeButtonName, type ExportAction } from './toolbar.js';
import { openReportModal, openUserGuideWindow, registerGuideOpener, type UserGuideExtension } from './guideWindow.js';
import { waferDisplayLabel, waferIdentityLabel } from '../core/waferLabel.js';
import type { FilterSource, PageFilterController } from './pageFilter.js';
import { bandButton, filterKeepsNothing } from './filterButton.js';
import { metadataDisplayValue } from '../core/metadata.js';
import { withExportContext } from './exportName.js';
import { sortBinsForDisplay } from '../stats/binPareto.js';
import { diePassStatus, isYieldEligibleDie, type Die } from '../core/dies.js';
import { aggregateBinCounts } from '../core/aggregates.js';
import { stackFails, stackTestValues } from '../renderer/stacks.js';
import type { AggregationMethod } from '../core/aggregates.js';
import { renderWaferMap, renderWaferMapCard, toPublicViewOptions } from './renderWaferMap.js';
import { findingPlace, waferPopulation, selectionPopulation, LOT_STACK_REASON, type DrilldownSource } from './chartPopulation.js';
import { sourceFromBins } from './plotItems.js';
import type { DrilldownContext } from './drilldown.js';
import { plotStoreFor, type WithPlotStore } from './plotStore.js';
import type { WaferViewOptions, CardViewOptions, CardController } from './renderWaferMap.js';
import { classifyChanged, COLOR_KEYS, findingBin, findingPlotMode } from './renderWaferMap.js';
import { findingDiesByWafer, findingsTally } from '../stats/filterFindings.js';
import { synthesisKey, synthesisSource } from '../stats/synthesis.js';
import type { RenderableWaferMap } from './renderWaferMap.js';
import { buildWaferMap, computeCoverage, computeYield, defaultBinMode, getTestPassStatus, isParametricTest, getDieTestValue, isBuiltMap } from '../renderer/buildWaferMap.js';
import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import type { LotStatsSummary, StatsFinding, StatsSummary } from '../stats/types.js';
import { analyzeWaferMap } from '../stats/analyzeWaferMap.js';
import { lotTestValueStatus } from '../stats/testValueBudget.js';
import { testValueNotice } from './testValueOffer.js';
import { axisPrefsFromOptions, optionsFromAxisPrefs, CHART_PREF_KEYS } from './chartPrefs.js';
import { collectWarnings, buildWarningsMenuEl, severityOf, type WarningsOptions, type WaferWarning } from './warnings.js';
import { asList, compareNatural, arrayEqual, toggleHighlight } from '../core/utils.js';
import { buildCompactMap, compactLayoutOffered, type CompactMap } from '../core/compact.js';
import type { SummaryPanelOptions, FindingsNotice, DieSelection } from './summaryPanel.js';
import { attachExpandableMetadata } from './identityHeader.js';
import { createSummaryPanelEl, buildMetadataStripRow, fitMetadataStrip, metadataEntries, renderLotSummaryContentSteps, reportMapsFromItems, lotExportActions, exportActionList, binRowFilter } from './summaryPanel.js';
import { commonMetadata, prettyKey, type WaferAttributeDef } from '../stats/facets.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import { testLabel, markedTestLabel } from '../renderer/testLabel.js';
import { mergeTestDefs } from '../stats/mergeTestDefs.js';
import type { MergedTestDefs } from '../stats/mergeTestDefs.js';
// TYPE-ONLY — see renderWaferMap.ts's identical import for why. The chart
// suite is fetched on first open, not shipped in the initial /render chunk.
import type { InsightsOptions, InsightsTabHandle } from './insightsTab.js';
import type { DieListDisplayOptions } from './dieList.js';
import { getDieKey, hasPosition } from '../core/dies.js';
import { testValue } from '../core/dieTable.js';
import { runChunked, type ChunkedRun } from './chunked.js';
import { markRoot } from './hostReset.js';

// ── Public types ───────────────────────────────────────────────────────────────

/**
 * The data and display overrides for a single gallery card.
 *
 * `WaferMapResult` satisfies this interface structurally, so you can pass
 * `buildWaferMap(...)` results directly. Spread in display overrides as needed:
 *
 * ```ts
 * renderWaferGallery(container, [
 *   result1,
 *   { ...result2, label: 'W02', statsSummary: summary2 },
 * ]);
 * ```
 */
export interface WaferMapDisplayItem extends RenderableWaferMap {
  // Everything above the per-card overrides below comes from RenderableWaferMap:
  // `wafer` and `dies` required, and every other WaferMapResult field optional —
  // hbinDefs/sbinDefs/testDefs/metadataFields/reticles, the geometry `warnings`
  // the gallery collects into the lot bar's indicator, and the isLotStack/
  // aggrMethod/lotSize stack context that drives the map title's
  // "(N wafers · method)" qualifier.
  //
  // This used to restate a hand-picked subset of those fields. The two lists
  // drifted — renderWaferMap reads `dataCoverage`, `viewport`, `legendBox`,
  // `binLegendRows` and `reticleConfig` off the item, none of which were
  // declared here, and the gallery bridged the gap with `item as WaferMapResult`.
  // Extending the render function's own input type means a card is, by
  // construction, something renderWaferMap can accept.

  // Per-card display overrides.
  label?:        string;
  /** Merged on top of the shared gallery options for this card only. */
  viewOptions?:  Partial<WaferViewOptions>;
  /** Shown in the findings panel when this card is opened in its own window. */
  statsSummary?: import('../stats/types.js').StatsSummary;
  onClick?:      (die: Die, event: MouseEvent) => void;
  onSelect?:     (dies: Die[]) => void;

}

/**
 * A factory function that builds a WaferMapDisplayItem on demand.
 * The gallery calls each factory in a deferred task (`setTimeout(0)`) so the
 * browser stays responsive while large item sets are built progressively.
 */
export type WaferMapDisplayItemFactory = () => WaferMapDisplayItem;

export interface GalleryOptions {
  /**
   * Lets the reader change one bin's colour from where they see it. Right-click (or the ContextMenu key, Shift+F10) on a
   * bin's legend entry opens a menu with **Change colour…**, which calls this with the bin and its type; the host
   * opens its own bin definitions there. A left click is unchanged (it selects or filters the bin). The menu item and
   * its tooltip hint appear only when this is supplied; a bin's colour itself lives in the host's `BinDef.color`.
   */
  onEditBinColor?: (bin: number, kind: 'hard' | 'soft') => void;
  /** Initial shared scene options applied to all cards. */
  viewOptions?:         WaferViewOptions;
  /** Called whenever a shared gallery option changes. */
  onViewOptionsChange?: (
    opts:     WaferViewOptions,
    changed:  (keyof WaferViewOptions)[],
    category: 'preference' | 'state' | 'mixed',
  ) => void;
  /**
   * Called once the gallery has finished building: every factory resolved, and
   * the lot-wide surfaces (legend, shared colours, summary panel) settled.
   *
   * Exists so a host can hold its own progress indicator over a large lot's
   * load without polling the gallery's DOM. **Always fires, and always
   * asynchronously, whichever form the items took** — a host passing factories
   * and a host passing pre-built items get the same one signal, so neither has
   * to know which path the gallery took. With factories it fires after the last
   * card; with pre-built items, on the next task after mount (never before
   * `renderWaferGallery` returns, so the controller is always in hand).
   *
   * **It waits for the Summary panel's own render to finish**, which on a large
   * lot is seconds after the last card appears — the panel is staged across
   * tasks, and on 50 wafers x 8,000 dies x 50 tests in Chrome the cards are in
   * at 3.6 s and the panel at 8.2 s. That is the point of it: a host clearing
   * its indicator when the cards land would leave the rest of the wait
   * unexplained, which is the failure this signal exists to prevent. There is
   * deliberately no earlier "cards are in" variant — one settle signal, one
   * meaning.
   *
   * Fires once per build, so a rebuild fires it again — `setItems`, and the
   * internal rebuild that switching into a stacked mode does. It says "the
   * gallery is settled", not "this happened for the first time".
   */
  onItemsResolved?: () => void;
  /**
   * Called as each card is built, with how many of the expected items now
   * exist and how many there will be. `total` is the count `setItems` was
   * given, so it is correct from the first call and a progress bar can be
   * sized before anything arrives.
   *
   * This is the *advance* signal; `onItemsResolved` is the *settled* one, and
   * they are not interchangeable. A progressive mount of a large lot runs for
   * 10-25 s, and a host indicator that can only say "loading" for that long
   * reads as a hang — which is the failure the progressive path exists to
   * prevent, reintroduced one layer up.
   *
   * **Fires on the pre-built path too**, so no host has to branch on which
   * form it passed: a fully pre-built mount is one call with
   * `resolved === total`. A mixed set reports its pre-built items in one call
   * and then one call per factory.
   *
   * It covers the cards only. On a large lot the Summary panel keeps filling
   * in for seconds after the last card, with no card activity to report —
   * `onItemsResolved` is what marks the end of *that*. There is deliberately
   * no third callback between them: if a host needs to name that phase, it
   * knows it has begun when `resolved === total` and ended when
   * `onItemsResolved` fires.
   *
   * Deferred a task and generation-guarded like every callback here, so a
   * gallery rebuilt or destroyed before the turn arrives stays quiet. Not
   * called at all for an empty item list.
   */
  onItemResolved?: (resolved: number, total: number) => void;
  /**
   * Draw a legend on every card as well as the lot-level one. Default false.
   *
   * The lot legend already names every bin and is interactive, so per-card
   * legends are off by default and the cards spend that width on the wafer.
   * Turn this on when per-card bin highlighting matters more than card size.
   *
   * Ignored — cards always keep their own — when the plot mode is `value` with
   * `colorbarRangeMode: 'data'`, where each card is scaled to its own range and
   * a shared legend could not describe it. The toolbar shows the toggle
   * disabled with that reason rather than appearing to do nothing.
   */
  perCardLegend?:        boolean;
  /**
   * A prefix for every file the gallery, its cards and their detached windows
   * save — PNGs and CSVs alike. The lots, wafer or wafer count, and content
   * follow it (`<prefix>_25-wafers_gallery-hard-bin.png`), except any the prefix
   * already names. See docs/api/render-map.md §5.4.5.
   */
  downloadFilename?:     string;
  /**
   * Host hook for persisting the composite gallery PNG. When provided, the save
   * action calls `onSaveImage(blob, suggestedName)` instead of triggering a
   * browser `<a download>` — letting embedded hosts (Tauri, Electron, WebView2)
   * route the image through a native save dialog. `suggestedName` includes the
   * `.png` extension and is the generated name (see `downloadFilename`). When omitted, the
   * default browser download behaviour is unchanged.
   */
  onSaveImage?:          SaveImageHandler;
  /**
   * Host hook for saving the Summary/Insights test-values table's "Export CSV"
   * button. Mirrors `onSaveImage` — when provided, called with
   * `(text, suggestedName, mimeType)` instead of triggering a browser
   * `<a download>` (a silent no-op in Tauri/Electron/WebView2). When omitted,
   * the default browser download behaviour is unchanged.
   */
  onSaveText?:           SaveTextHandler;
  /** Precomputed lot-level stats summary. Enables the summary panel toggle button in the control bar. */
  lotStatsSummary?:        LotStatsSummary;
  /**
   * Called after the gallery re-analyses the lot itself: when the reader asks, from the lot Findings section, for the
   * test-value analysis the summaries record as not run (`stats.testValueAnalysis`). `summaries` holds each item's
   * new summary in item order, `lotStatsSummary` the lot's; the gallery already shows them. Keep them so the host's
   * own copies (reports, logs) match.
   */
  onStatsSummaryChange?: (change: { summaries: StatsSummary[]; lotStatsSummary: LotStatsSummary }) => void;
  /**
   * Options for the always-available Summary panel alongside the gallery
   * grid — a "Lot" tab with full lot-level stats (metadata, yield, bin
   * breakdown, ring/quadrant yield, test values, findings) and a combined
   * Report button, plus a "Findings" tab listing every wafer that has its own
   * per-wafer findings (click a row to open that wafer). Independent of
   * `insights` below: this always shows/hides its own toolbar button
   * regardless of whether Insights is open, since Insights has no per-wafer
   * map for a finding to highlight against.
   */
  summaryPanel?:           SummaryPanelOptions;
  /**
   * A row at the top of the Findings section stating that a category of finding
   * is not present, and optionally offering to compute it — see
   * {@link FindingsNotice}. Replaces the built-in offer of the skipped
   * test-value analysis while set.
   *
   * @deprecated The renderers offer the skipped test-value analysis themselves
   * (from `stats.testValueAnalysis`) and report the re-run through
   * `onStatsSummaryChange`. See API_REMOVALS.md.
   */
  findingsNotice?: FindingsNotice;
  /**
   * Display preferences for the lot-wide "View die list" link inside the
   * Summary panel — every die across every wafer, pooled, with a Wafer
   * column and CSV export. **On by default** whenever `summaryPanel` is
   * reachable at all, since that panel is the link's only home; pass
   * `{ enabled: false }` to hide it. See `DieListDisplayOptions` and wmap's
   * own coordinate-less die-list table, which this reuses.
   */
  dieList?:                DieListDisplayOptions;
  /**
   * Fix the number of columns in the gallery grid. When set, overrides the
   * auto-computed layout and the toolbar columns control: the columns share the
   * full grid width, with no density-derived card size cap.
   * Omit (default) to let the gallery auto-size cards based on die pitch.
   */
  columns?:                number;
  /**
   * Show a help button in the gallery control bar that opens the built-in end-user guide in a modal.
   * Default false. Enable in applications that want to surface the guide without linking externally.
   */
  showHelpButton?:         boolean;
  /**
   * Host-supplied content inserted into the built-in end-user guide window
   * (see `showHelpButton`) — e.g. a host app's own documentation, so the user
   * has one help button instead of two. See `UserGuideExtension`.
   */
  userGuideExtension?:     UserGuideExtension;
  /**
   * Base `z-index` for wmap's transient overlays — toolbar menus, the die
   * tooltip, the expand modal, and the user-guide modal. wmap layers its own
   * overlays from this value upward. Set this when embedding the gallery inside
   * your own modal/overlay so wmap's menus and tooltips appear above it.
   *
   * Omit it and wmap defaults overlays to a high value (above typical app modal
   * layers). Applied for the lifetime of this render and restored on `destroy()`.
   */
  zIndex?:                 number;
  /**
   * Show an "Insights" tab in the control bar (see `InsightsOptions`).
   * Selecting it replaces the gallery grid with wmap's own chart suite
   * across Overview/Distributions/Correlation sub-tabs. The tab computes
   * its own "Group by" facets from each item's `wafer.metadata`
   * (`stats/facets.ts`) and, when `lotStatsSummary` is also provided,
   * reuses its precomputed per-wafer yield directly rather than
   * recomputing it — no other host wiring beyond this option.
   */
  insights?:               InsightsOptions;
  /**
   * What the host calls its wafer attributes (lot, product, temperature, your own columns), over the defaults: a label, whether it
   * is a Group by and Compare by choice (`facet: false` keeps a low-value field like a program revision out of those lists, while
   * it still shows on the header strip, in the Wafers table and in reports), and whether it is a date (grouped by day). One entry
   * per metadata key, so the strip, Group by, the plot fields, the Wafers table and the reports all name an attribute the same way.
   */
  attributes?: Record<string, WaferAttributeDef>;
  /**
   * Built-in surfacing of the library's own data warnings (see `WarningsOptions`).
   * Defaults on. The gallery collects across every item and de-duplicates, so a
   * geometry advisory affecting the whole lot is stated once, not per card.
   */
  warnings?:               WarningsOptions;
}

export interface GalleryController {
  /** Replace all items — destroys existing cards and rebuilds the grid. Accepts pre-built items, factory functions, or a mix. */
  setItems(items: Array<WaferMapDisplayItem | WaferMapDisplayItemFactory>): void;
  /** Merge shared scene option overrides across all cards. */
  setOptions(opts: Partial<WaferViewOptions>): void;
  /** Return the current shared scene options. */
  getOptions(): WaferViewOptions;
  /** Replace the lot-level stats summary used by the built-in Summary panel. */
  setLotStatsSummary(summary: LotStatsSummary | undefined): void;
  /**
   * Replace the lot Findings-section notice (see `FindingsNotice`). Pass
   * `undefined` to clear it, which brings back the built-in offer.
   *
   * @deprecated With `findingsNotice`. See API_REMOVALS.md.
   */
  setFindingsNotice(notice: FindingsNotice | undefined): void;
  /**
   * Set the number of grid columns, as the toolbar's Columns control does: the
   * columns share the full grid width. Pass `undefined` to return to the
   * automatic layout, which sizes cards by die pitch.
   */
  setColumns(columns: number | undefined): void;
  /**
   * The bin colours every card draws, resolved once over the whole gallery with
   * the palette currently chosen — for a host surface of its own (a table
   * swatch, an export). Hard and soft bins are separate maps.
   */
  getBinColors(): BinColors;
  /**
   * Opens the built-in end-user guide window — the same action the help
   * toolbar button performs, but callable directly. Works regardless of
   * `showHelpButton`'s current value, so a host that hides wmap's own help
   * button (e.g. to fold it into its own combined help menu) can still
   * trigger the guide without a DOM query against wmap's internal button
   * markup.
   */
  openUserGuide(): void;
  /** Remove all DOM and event listeners. */
  destroy(): void;
}


// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * A column count the grid can lay out: a whole number of at least 1, or
 * `undefined` for the automatic layout. Anything else (0, negative, NaN, a
 * string from untyped JS) falls back to automatic rather than writing an
 * invalid `grid-template-columns`; fractions round to the nearest column.
 */
function normalizeColumns(cols: unknown): number | undefined {
  if (typeof cols !== 'number' || !Number.isFinite(cols)) return undefined;
  const n = Math.round(cols);
  return n >= 1 ? n : undefined;
}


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
function fmtLegendPercent(pct: number): string {
  if (pct > 0 && pct < 0.1) return '<0.1%';
  return `${pct.toFixed(1)}%`;
}

function yieldText(y: { passing: number; judged: number }): string {
  return `Yield ${fmtLegendPercent((y.passing / y.judged) * 100)}`;
}

function yieldPopulationText(y: { passing: number; judged: number }): string {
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

// ── Main export ───────────────────────────────────────────────────────────────

export function renderWaferGallery(
  container: HTMLElement,
  items: Array<WaferMapDisplayItem | WaferMapDisplayItemFactory>,
  options: GalleryOptions = {},
): GalleryController {
  logWmapVersionOnce();
  const cardPadding          = 6;   // CSS px inside each card canvas
  let currentColumns         = normalizeColumns(options.columns);
  const showHelpButton       = options.showHelpButton       ?? false;
  const userGuideExtension   = options.userGuideExtension;
  const insightsEnabled      = options.insights?.enabled ?? true;
  /** What each card's own map gets of `insights`: the sweep definitions, for
   *  drilldown on that card's selection, and nothing that makes it an Insights host. */
  // The reader's saved plots, one list for the Plot tab and for every drilldown menu, including each card's own.
  const plotStore = plotStoreFor(options.insights);
  const cardInsights: InsightsOptions & WithPlotStore = { enabled: false, plotStore };
  // Host-supplied overlay stacking (no-op when undefined; safe high default
  // applies). Restored on destroy() via the returned disposer.
  const disposeOverlayZ      = applyOverlayZ(options.zIndex);
  const summaryPanelOpts      = options.summaryPanel;
  // Each wafer is judged by its own pass bins, carried on the item
  // (`WaferMapResult.passBins`). There is no gallery-level option: one list for
  // the whole gallery is wrong the moment it holds wafers from two programs.
  const passBinsOf = (item: WaferMapDisplayItem | null | undefined): number[] => [...itemPassBins(item)];
  // Ring count likewise lives on each item (`WaferMapResult.ringCount`): every card
  // and every wafer's own analysis uses its own. Lot-level ring figures (Summary
  // panel, report, Insights) need one, and take the first wafer's; wafers built
  // with different ring counts are named by `ring-count-mixed` rather than pooled
  // silently under one wafer's definition of "Ring 2".
  const itemRingCounts = (): number[] => originalItems.flatMap(it => it ? [requireRingCount(it, 'renderWaferGallery')] : []);
  const lotRingCount = (): number | undefined => itemRingCounts()[0];
  function mixedRingCountWarning(counts: number[]): WaferWarning | null {
    const distinct = [...new Set(counts)].sort((a, b) => a - b);
    if (distinct.length < 2) return null;
    return {
      code: 'ring-count-mixed',
      severity: 'warning',
      message: `These wafers were built with different ring counts (${distinct.join(', ')}). Each card and each `
        + `wafer's findings use their own; the lot's ring yield in the Summary panel, report and Insights uses `
        + `${counts[0]} rings.` };
  }
  let currentLotStats        = options.lotStatsSummary;
  /** The lot analysed again over the wafers and dies the page filter keeps; unset until that analysis lands. */
  let filteredLot: typeof currentLotStats;
  /** What the Summary panel describes: the host's lot stats, or while the page filter narrows, the lot analysed over what it keeps. */
  const lotStats = (): typeof currentLotStats => (filterNarrowing ? filteredLot : currentLotStats);
  let currentLegendStyle     = options.viewOptions?.legendPosition ?? 'default' as 'default' | 'compact' | 'bottom' | 'top' | 'left' | 'floating';

  // Whether each card draws its own legend. Off by default: the lot legend
  // below the toolbar shows the same bins and is itself interactive — clicking
  // a row highlights that bin across every card — so a per-card copy costs
  // roughly a third of each card's width to duplicate a control the user
  // already has. Turning this on restores per-card legends, whose distinct
  // value is highlighting a bin on one card independently of the rest.
  //
  // See perCardLegendBlockedReason for the case where this cannot apply.
  let perCardLegend = options.perCardLegend ?? false;

  /**
   * Why the per-card-legend toggle cannot take effect right now, or null.
   *
   * A data-ranged colorbar is normalised to each card's *own* min/max, so the
   * cards are not on a common scale and no lot-level bar can describe them.
   * Suppressing them would leave thirteen differently-scaled maps with one
   * legend that matches none of them — actively misleading rather than merely
   * terse. A spec-ranged colorbar comes from the test's limits, which are the
   * same for every card, so it has no such problem.
   */
  function perCardLegendBlockedReason(): string | null {
    const mode = sharedOpts.plotMode ?? 'hardBin';
    // The lot-level strip (legendEl/rebuildLegend) only ever draws bin
    // swatches — hardBin/softBin/metadata. Value mode's legend is a colorbar,
    // which that strip has no equivalent for at all, spec-ranged or not: this
    // used to check colorbarRangeMode === 'data' specifically (true when each
    // card is scaled to its own range, so no shared bar could describe them),
    // but a SPEC-ranged value gallery has an identical range on every card and
    // was still wrongly let through — suppressing every card's colorbar with
    // nothing standing in for it, gallery-wide. The real dividing line is
    // simply whether BIN_LEGEND_MODES has a lot-level row for this mode.
    if (!BIN_LEGEND_MODES.has(mode)) {
      return sharedOpts.colorbarRangeMode === 'data'
        ? 'Each map has its own value range, so it keeps its own colour bar'
        : 'These wafers have no shared colour bar for value mode, so each map keeps its own';
    }
    return null;
  }

  /** Push the effective per-card legend state to every card. */
  function applyPerCardLegend(): void {
    const showLegend = perCardLegend || perCardLegendBlockedReason() !== null;
    for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions({ showLegend });
  }

  let sharedOpts: CardViewOptions = {
    // From the items already built; a factory's wafer is not known yet.
    plotMode:               defaultBinMode(items.flatMap(it => (typeof it === 'function' ? [] : [it.dies ?? []]))),
    showDieLabels:               false,
    showRingBoundaries:     false,
    showQuadrantBoundaries: false,
    rotation:               0,
    flipX:                  false,
    flipY:                  false,
    ...(options.viewOptions ?? {}) };

  /** The scheme every surface of the gallery draws by: the reader's scheme with any bin palette or value gradient chosen over it. */
  const drawColors = (): string => effectiveDataColors(sharedOpts.dataColors, sharedOpts.binColorScheme, sharedOpts.valueColorScheme);

  /** The data colour scheme's DOM colours (table tints, panel bars) follow the gallery's choice, on its container. */
  const applyDataVars = (): void => setDataColorVars(container, drawColors(), isDarkCanvas(resolveCanvasTheme(container).background));
  applyDataVars();
  // The light and dark forms of the signed ends differ, so a theme switch sets them again.
  const stopWatchingTheme = watchTheme(container.ownerDocument, applyDataVars);

  let cardControllers: (CardController | null)[] = [];
  /** Each card canvas's own Save image picture, for the gallery image. */
  const savedImageOf = new WeakMap<HTMLCanvasElement, () => HTMLCanvasElement>();
  let cardContainers: HTMLDivElement[] = [];      // canvasWrapper per card
  let cardExpandBtns: HTMLButtonElement[] = [];   // per-card header button — toggles expand/reattach
  let currentItems:  WaferMapDisplayItem[] = [];

  // Every gallery-level file — the composite PNG, the lot Summary panel's and
  // die list's CSVs, the lot Insights charts — is named for the lots and wafers
  // currently shown (see exportName.ts). Cards and detached windows are
  // renderers in their own right: they get the host's RAW hooks and name their
  // files for their own wafer, so these must never be passed to them.
  const exportHooks = withExportContext(() => {
    const shown = currentItems.filter((it): it is WaferMapDisplayItem => it != null);
    const lots = [...new Set(shown.map(it => metadataDisplayValue(it.wafer.metadata?.lot)).filter((l): l is string => l !== undefined))]
      .sort(compareNatural);
    return {
      prefix: options.downloadFilename,
      lots,
      ...(shown.length === 1 ? { wafer: waferIdentityLabel(shown[0]) } : { waferCount: shown.length }),
    };
  }, options.onSaveImage, options.onSaveText);
  // Per-wafer source items; null = factory not yet resolved. Populated from `items`
  // immediately (not lazily before buildCards) so findings-gated UI decided during
  // this function's own setup — e.g. the Lot Summary button/panel's "any item
  // carries per-wafer findings" check below — sees real data for plain (non-factory)
  // items instead of an empty array that hasn't been filled in yet.
  let originalItems: (WaferMapDisplayItem | null)[] =
    items.map(it => (typeof it === 'function' ? null : it) as WaferMapDisplayItem);

  // ── Page filter ─────────────────────────────────────────────────────────────
  // `originalItems` is the source as the host gave it and is never narrowed. What the cards, the Summary panel, the
  // legend and the report read is `activeItems()`: the same items with the dies the page filter drops flagged
  // `filteredOut` (drawn dimmed, counted nowhere), and a wafer it drops whole hidden. Insights reads the source and
  // applies the filter itself, through the same controller. The controller loads on demand.
  let pageFilter: PageFilterController | null = null;
  let pageFilterLoad: Promise<PageFilterController> | null = null;
  let galleryDestroyed = false;
  /** Bumped when the filter changes, so each item's view is derived again. */
  let filterVersion = 0;
  /** Whether the filter narrows anything right now: lot stats from the host then describe dies that are not shown. */
  let filterNarrowing = false;
  /** A filter change that arrived while factories were still resolving: applied once the lot is in. */
  let filterDirty = false;
  const hiddenItems = new WeakSet<WaferMapDisplayItem>();
  const viewMemo = new WeakMap<WaferMapDisplayItem, { v: number; item: WaferMapDisplayItem }>();
  const filterIsOn = (): boolean => { const f = pageFilter?.get(); return !!f && !f.off; };

  function filterSource(it: WaferMapDisplayItem, index: number): FilterSource {
    return {
      dies: it.dies, wafer: it.wafer, label: waferDisplayLabel(it, index), identity: waferIdentityLabel(it), waferIndex: index,
      passBins: itemPassBins(it), testDefs: it.testDefs, statsSummary: it.statsSummary,
    };
  }
  /** Each wafer's analysis over what the filter keeps, by source item: what its card and the Summary panel show. */
  const filteredSummaries = new Map<WaferMapDisplayItem, StatsSummary>();
  /**
   * One source item as the filter leaves it, for drawing: itself when nothing of it is dropped, else its dies with the
   * dropped ones flagged (a card draws them dimmed), its yield and coverage over the dies kept, and its summary the
   * analysis of those dies once that has run.
   */
  function filterView(it: WaferMapDisplayItem, index: number): WaferMapDisplayItem {
    if (!pageFilter || !filterIsOn()) return it;
    const memo = viewMemo.get(it);
    if (memo && memo.v === filterVersion) return memo.item;
    const m = pageFilter.mark([filterSource(it, index)]);
    let out = it;
    if (m.narrowing) {
      const dies = m.items[0].dies;
      const kept = dies.filter(d => !d.filteredOut);
      out = {
        ...it, dies, statsSummary: filteredSummaries.get(it),
        ...(it.yield ? { yield: computeYield(dies, [...itemPassBins(it)], it.yield.yieldPercentGross != null ? 'denominator-only' : 'exclude') } : {}),
        ...(it.dataCoverage ? { dataCoverage: computeCoverage(kept) } : {}),
      };
      if (m.hidden.size) hiddenItems.add(out);
    }
    viewMemo.set(it, { v: filterVersion, item: out });
    return out;
  }
  const patMemo = new WeakMap<WaferMapDisplayItem, WaferMapDisplayItem>();
  /**
   * One source item as a card draws it: as the filter leaves it, and in the PAT verdict mode with each die carrying its
   * verdict, judged over the dies the filter keeps. A copy; the host's dies are never changed.
   */
  function viewItem(it: WaferMapDisplayItem, index: number): WaferMapDisplayItem {
    const f = filterView(it, index);
    if (!isPatMode(sharedOpts)) return f;
    const memo = patMemo.get(f);
    if (memo) return memo;
    const out: WaferMapDisplayItem = { ...f, dies: withPatVerdicts(f.dies, f.testDefs, itemPassBins(f)), metadataFields: withPatField(f.metadataFields) };
    if (hiddenItems.has(f)) hiddenItems.add(out);
    patMemo.set(f, out);
    return out;
  }
  const dataMemo = new WeakMap<WaferMapDisplayItem, { v: number; item: WaferMapDisplayItem | null }>();
  /**
   * One source item as everything but a card reads it (the Summary panel, the report, the tables, a stack): the dies the
   * filter drops are gone, and a wafer it drops whole is `null`, as one whose factory has not resolved is, so every
   * position still means the same wafer.
   */
  function dataItem(it: WaferMapDisplayItem, index: number): WaferMapDisplayItem | null {
    if (!pageFilter || !filterIsOn()) return it;
    const memo = dataMemo.get(it);
    if (memo && memo.v === filterVersion) return memo.item;
    const view = filterView(it, index);
    const out = view === it ? it : hiddenItems.has(view) ? null : { ...view, dies: view.dies.filter(d => !d.filteredOut) };
    dataMemo.set(it, { v: filterVersion, item: out });
    return out;
  }
  /** The items every surface but the cards and Insights reads: `originalItems` itself when no filter is in force. */
  function activeItems(): (WaferMapDisplayItem | null)[] {
    if (!pageFilter || !filterIsOn()) return originalItems;
    return originalItems.map((it, i) => (it ? dataItem(it, i) : null));
  }
  let filterAnalysisRun = 0;
  let filterAnalysisPending = false;
  /**
   * Analyse the wafers and dies the filter keeps, as the host's lot stats analysed the whole lot, so the Summary panel,
   * the findings and each card's own summary describe what is shown. Only where there was an analysis to begin with
   * (the host's lot stats or a card's summary) and every item is a built map; otherwise the panel has nothing to
   * show while the filter narrows. The panel keeps showing its last content until this lands.
   */
  function analyseFiltered(): void {
    const run = ++filterAnalysisRun;
    filteredLot = undefined;
    filteredSummaries.clear();
    const settle = (): void => {
      filterAnalysisPending = false; renderGallerySummaryPanel(); refreshLotSummaryButton();
      // Worth a look draws What stands out's list, which has just changed.
      if (insightsOpen) insightsTab?.render();
    };
    if (!filterNarrowing) { settle(); return; }
    const raw = analysableItems();
    if (!raw || !(currentLotStats || raw.some(it => it.statsSummary))) { settle(); return; }
    const kept = activeItems().flatMap((it, i) => (it ? [{ it, i }] : []));
    if (kept.length === 0) { settle(); return; }
    filterAnalysisPending = true;
    const options0 = currentLotStats?.analysisOptions ?? raw.find(it => it.statsSummary)?.statsSummary?.analysisOptions ?? {};
    void import('../stats/analyzeWaferLot.js').then(async ({ analyzeWaferLotAsync, remapLotWaferIndices }) => {
      const lot = await analyzeWaferLotAsync(kept.map(k => k.it) as WaferMapResult[], options0);
      if (run !== filterAnalysisRun || galleryDestroyed) return;
      const positions = kept.map(k => k.i);
      filteredLot = remapLotWaferIndices(lot, positions);
      lot.perWafer.forEach((w, k) => filteredSummaries.set(originalItems[positions[k]]!, w.summary));
      // Every item's view is derived again, now carrying its summary; the cards take it in place.
      filterVersion++;
      originalItems.forEach((it, i) => {
        if (!it || STACKED_MODES.has(sharedOpts.plotMode!)) return;
        const v = viewItem(it, i);
        currentItems[i] = v;
        cardControllers[i]?.setStatsSummary(v.statsSummary);
      });
      refreshGalleryWarnings();
      settle();
    }).catch(() => { if (run === filterAnalysisRun) settle(); });
  }
  /** Items about to become cards: pre-built ones seen through the filter, factories left to resolve first. */
  const throughFilter = (list: Array<WaferMapDisplayItem | WaferMapDisplayItemFactory>): Array<WaferMapDisplayItem | WaferMapDisplayItemFactory> =>
    ((pageFilter && filterIsOn()) || isPatMode(sharedOpts) ? list.map((e, i) => (typeof e === 'function' ? e : viewItem(e, i))) : list);

  /** Load the filter (once) and start from the host's: resolves with the controller the maps and Insights share. */
  function ensurePageFilter(): Promise<PageFilterController> {
    pageFilterLoad ??= import('./pageFilter.js').then(({ createPageFilter }) => {
      const ctl = createPageFilter({
        doc: container.ownerDocument, initial: options.insights?.filter, onChange: options.insights?.onFilterChange,
        savedFilters: options.insights?.savedFilters, onSavedFiltersChange: options.insights?.onSavedFiltersChange,
        pickFiltersFile: options.insights?.onPickFiltersFile, onSaveText: options.onSaveText,  // the file is the reader's, not this lot's: no lot or wafer prefix
        attributes: options.attributes, getRingCount: () => requireRingCount({ ringCount: lotRingCount() }, 'the page filter'),
      });
      if (galleryDestroyed) return ctl;
      pageFilter = ctl;
      filterBand = ctl.createBand(() => originalSources(), { marginLeft: EDGE_GUTTER, marginRight: EDGE_GUTTER, marginBottom: SPACE.lg });
      markRoot(filterBand.el);
      container.insertBefore(filterBand.el, bodyEl);
      ctl.subscribe(applyPageFilter);
      if (ctl.get()) applyPageFilter();
      return ctl;
    });
    return pageFilterLoad;
  }
  let filterBand: ReturnType<PageFilterController['createBand']> | null = null;
  let filterButtonEl: HTMLButtonElement | null = null;
  /** Shown above the grid while the filter keeps no wafer. */
  let filterEmptyEl: HTMLDivElement | null = null;
  let bandTimer: ReturnType<typeof setTimeout> | undefined;
  const originalSources = (): FilterSource[] => originalItems.flatMap((it, i) => (it ? [filterSource(it, i)] : []));

  /** State the filter above the cards, with what it keeps. Coalesced: a lot resolving item by item does it once. */
  function refreshFilterBand(): void {
    clearTimeout(bandTimer);
    bandTimer = setTimeout(() => {
      if (!pageFilter || !filterBand) return;
      const sources = originalSources();
      const kept = pageFilter.keep(sources);
      filterBand.refresh(kept.result, sources);
      filterBand.el.style.display = pageFilter.get() && !insightsOpen ? '' : 'none';
      // Every card hidden: say why where the maps would be.
      const none = filterIsOn() && sources.length > 0 && kept.items.length === 0;
      filterEmptyEl ??= filterKeepsNothing(container.ownerDocument, 'wmapGalleryFilterEmpty');
      filterEmptyEl.style.gridColumn = '1 / -1';
      // A card rebuild empties the grid, so it is put back each time.
      if (none && !filterEmptyEl.isConnected) gridEl.prepend(filterEmptyEl);
      else if (!none) filterEmptyEl.remove();
    }, 0);
  }

  /**
   * The items or the host's analysis changed under a filter that stays: the filtered lot analysis is rerun over what is
   * there now, so the Summary panel and findings never describe the items or analysis they replaced. The cards are
   * built from the new items already; a lot still arriving is analysed when it is in (`filterDirty`).
   */
  function reanalyseFiltered(): void {
    if (!pageFilter) return;
    if (pendingFactoryCount > 0) { if (filterIsOn()) filterDirty = true; return; }
    filterVersion++;
    filterNarrowing = filterIsOn() && originalItems.some((it, i) => it !== null && filterView(it, i) !== it);
    filteredLot = undefined;
    filterAnalysisPending = filterNarrowing && !!currentLotStats;
    analyseFiltered();
  }

  /** The filter changed (or just loaded): derive every item's view again and rebuild the cards from it. */
  function applyPageFilter(): void {
    filterVersion++;
    filterNarrowing = false;
    if (pendingFactoryCount > 0) { filterDirty = true; refreshFilterBand(); return; }
    filterDirty = false;
    const mode = sharedOpts.plotMode!;
    filterNarrowing = filterIsOn() && originalItems.some((it, i) => it !== null && filterView(it, i) !== it);
    // Until the analysis lands the old lot figures are not the filtered ones, so none stand.
    filteredLot = undefined;
    filterAnalysisPending = filterNarrowing && !!currentLotStats;
    if (originalItems.length > 0) {
      if (STACKED_MODES.has(mode)) {
        sharedOpts = { ...sharedOpts, ...stackedSharedOpts(mode) };
        buildCards(buildStackedItems(mode));
      } else {
        buildCards(throughFilter(originalItems.filter((it): it is WaferMapDisplayItem => it !== null)));
      }
    }
    refreshFilterBand();
    analyseFiltered();
  }

  /**
   * The population's ONE test namespace — see `stats/mergeTestDefs.ts`.
   *
   * Every site below used to write `originalItems.find(it => it?.testDefs?.length)`,
   * i.e. borrow one arbitrary wafer's list and apply its names, units and limits
   * to every other wafer's values. `TestDef.testNumber` identifies a test within
   * a test program, so across a multi-program load that pooled unrelated
   * measurements under one number and normalised them against the wrong limits.
   *
   * Deliberately recomputed on each call rather than cached: `originalItems` is
   * filled in lazily by card factories, so any cache key cheap enough to be worth
   * keeping would be stale exactly when a late-arriving wafer introduces the
   * collision. The merge is a linear pass over defs the caller already holds.
   */
  function mergedTestDefs(): MergedTestDefs {
    return mergeTestDefs(activeItems());
  }

  /**
   * The reconciled lot-wide test list, or `undefined` when NO item supplied any
   * test definitions at all.
   *
   * The distinction matters and used to be lost. Returning `undefined` for an
   * empty list conflated "nobody described any tests" with "every test was
   * withheld because the files disagree" — and the two consumers that fall back
   * to discovering raw test numbers from the dies (`buildDataModeEntries` and
   * the stacked-value builder) then did exactly that in the second case,
   * reintroducing every withheld number as "Test 1001" and pooling one lot's
   * nanoamps with another's millivolts under it. The withholding was undone by
   * its own success. An empty array now means "reconciled to nothing", which no
   * fallback may override.
   */
  function lotTestDefs(): TestDef[] | undefined {
    if (!activeItems().some(it => it?.testDefs?.length)) return undefined;
    return mergedTestDefs().defs;
  }
  // The Plot mode button's name for the mode (wireModeButtonName); set once the lot toolbar is built.
  let modeButtonName: ModeButtonName | null = null;
  let buildGeneration = 0;  // incremented on each buildCards call; stale factory callbacks check this
  // Tracked separately from `cardControllers` containing nulls, since a detached
  // card's controller is ALSO null (its live view is in a popup window instead)
  // — conflating the two would make updateShared() think a factory is still
  // resolving whenever any card is merely detached, silently skipping the
  // immediate stacked-mode rebuild it should otherwise take.
  let pendingFactoryCount = 0;

  // A card can be detached into its own real OS window (via window.open, or a
  // host-registered opener — see setDetachWindowOpener) rather than an in-page
  // div, so it can be dragged outside the host browser/Tauri window's own
  // bounds. Several may be open at once, so state is keyed by a generated
  // window id rather than by card index (indices shift whenever buildCards()
  // rebuilds the grid, e.g. on a stacked-mode transition). The popup's
  // controller is a FRESH renderWaferMap() instance (not the grid card's
  // original one) — the grid slot's own controller is destroyed at detach time
  // and only rebuilt on reattach, so exactly one live controller ever exists
  // for a given wafer at a time.
  interface DetachedWindow {
    id: number;
    ctrl: CardController;      // live controller rendered inside the detached document
    close: () => void;            // tears down the window/floating box and calls handlePopupClosed
    closePollId: ReturnType<typeof setInterval> | null; // real popup only — null for the in-page fallback
    setTitle: (text: string) => void; // updates whatever "title" this detach target has (OS title, or an in-page header)
    // null once buildCards() can no longer place this window's card in the
    // rebuilt grid ("unlinked") — this is the single source of truth for that
    // state; there is deliberately no separate boolean flag, since one would
    // only ever duplicate what cardIndex's null-ness already says.
    cardIndex: number | null;
    label: string;
    // Real popup only (separate document, one-time theme-token copy) — tears
    // down the observer/listener that keep it in sync with later host theme
    // changes. Undefined for the in-page floating-window fallback, which
    // shares the host's own document and so inherits --wmap-* changes live.
    stopThemeSync?: () => void;
  }
  const detachedWindows = new Map<number, DetachedWindow>();
  let nextWindowId = 0;


  let lotSummaryToggle: SummaryToggle | null = null;
  let activeLotFindingId: string | null = null;
  // The test a "What stands out" row is showing (its values, its failing dies ringed), or null.
  // Released by everything that releases a finding, since it describes the map the same way.
  let activeLotTest: number | null = null;
  /** The panel row (a group, a wafer, a region, a functional test) the cards show, by its key. A bin row holds no state
   *  of its own: it is marked while the legend filter holds its bin. */
  let activeLotSelection: string | null = null;
  // The shared plot mode and test before a panel row first changed them, put back when that row is
  // clicked again. Dropped when the user changes the view themselves.
  let viewBeforeFinding: { plotMode: PlotMode | undefined; activeTest: number | undefined } | null = null;
  function rememberViewBeforeFinding(): void {
    // Kept while a row or a bin filter holds the view that was changed; otherwise it is the view as it is now.
    if (viewBeforeFinding === null || (!lotRowActive() && sharedOpts.highlightBin === undefined)) viewBeforeFinding = { plotMode: sharedOpts.plotMode, activeTest: sharedOpts.activeTest };
  }
  /** Whether a finding, a test or a die or wafer row of the lot panel is the one the cards show. */
  const lotRowActive = (): boolean => activeLotFindingId !== null || activeLotTest !== null || activeLotSelection !== null;
  function restoreViewBeforeFinding(): void {
    if (viewBeforeFinding) updateShared({ ...viewBeforeFinding }, { fireCallback: false });
    viewBeforeFinding = null;
  }
  // Finding-highlight state: indices of cards implicated by the summary-panel
  // finding the user is currently inspecting (outlined until they clear it).
  let findingHighlightIndices = new Set<number>();

  // Findings sidebar state
  let gallerySummaryPanelEl: HTMLDivElement | null = null;
  // 'lot' = lot-level findings (requires currentLotStats)
  // 'wafers' = per-wafer findings index (requires items with statsSummary)

  // ── Per-wafer summary helpers ─────────────────────────────────────────────

  // Resolve the per-wafer StatsSummary for a given item index.
  // Falls back to lotStatsSummary.perWafer so a single analyzeWaferLot call
  // is sufficient — no separate analyzeWaferMap per item required.
  function perWaferSummary(index: number): StatsSummary | undefined {
    return activeItems()[index]?.statsSummary
      ?? lotStats()?.perWafer.find(pw => pw.waferIndex === index)?.summary;
  }

  // True when any wafer has per-wafer findings, either on the item or in the lot summary.
  function hasAnyPerWaferFindings(): boolean {
    if (activeItems().some(it => it?.statsSummary?.findings.length)) return true;
    if (lotStats()?.perWafer.some(pw => pw.summary.findings.length)) return true;
    return false;
  }

  // ── Toolbar helpers ────────────────────────────────────────────────────────

  // Shared document-level singleton tooltip (toolbar.ts) — the same node every
  // card's renderWaferMap uses, so only one tooltip is ever visible at a time.
  const tooltip = getTooltip();
  const tbHelpers = createToolbarHelpers(tooltip);
  const { makeBtn, setActive, makeSep, syncSeparators, syncToolbarVisible, makeMenuRow, makeMenuSection, makeDropdown, closeOpenMenu, getOpenMenu, setOpenMenu } = tbHelpers;
  // container.ownerDocument, not the bare global — matches renderWaferMap.ts's
  // own fix for the same gap (see its comment): a host could in principle
  // mount the gallery into a container that belongs to a different document.
  container.ownerDocument.addEventListener('click', closeOpenMenu, true);
  // Window focus loss (alt-tab / app switch, notably in a Tauri WebView) does
  // not fire mouseleave, which would leave a toolbar tooltip lingering visible.
  const onWindowBlur = () => hideTooltip();
  window.addEventListener('blur', onWindowBlur);

  // Host-supplied row at the top of the lot Findings section — see FindingsNotice (deprecated).
  let hostFindingsNotice: FindingsNotice | undefined = options.findingsNotice;
  // The lot Findings section's own offer of a test-value analysis that did not
  // run (`testValueNotice`), lot-wide: one decision and one run for every wafer.
  // A notice the host still passes takes its place.
  let analysingTestValues: AbortController | null = null;
  /** The items as built maps, when every item is one: only those can be analysed again. */
  function analysableItems(): WaferMapDisplayItem[] | null {
    const items = originalItems;
    return items.length > 0 && items.every(it => it != null && isBuiltMap(it)) ? items : null;
  }
  function lotTestValueStatusNow() {
    return currentLotStats?.stats.testValueAnalysis
      ?? lotTestValueStatus(activeItems().flatMap(it => (it?.statsSummary ? [it.statsSummary] : [])));
  }
  const findingsNotice = (): FindingsNotice | undefined => hostFindingsNotice
    ?? (analysableItems() ? testValueNotice(lotTestValueStatusNow(), activeItems().length, analysingTestValues !== null, analyseTestValues) : undefined);
  function analyseTestValues(): void {
    const items = analysableItems();
    if (analysingTestValues || !items) return;
    const run = new AbortController();
    analysingTestValues = run;
    renderGallerySummaryPanel();
    const analysisOptions = currentLotStats?.analysisOptions ?? items[0].statsSummary?.analysisOptions ?? {};
    // Loaded when asked for: the lot analysis is not part of the gallery's first download.
    void import('../stats/analyzeWaferLot.js')
      .then(({ analyzeWaferLotAsync }) =>
        analyzeWaferLotAsync(items as WaferMapResult[], { ...analysisOptions, enableTestValueAnalysis: true, signal: run.signal }))
      .then((lot) => {
        if (run.signal.aborted) return;
        analysingTestValues = null;
        const summaries = lot.perWafer.map(w => w.summary);
        // In place: each item and its card take the new summary, so nothing is rebuilt.
        originalItems = originalItems.map((it, i) => (it ? { ...it, statsSummary: summaries[i] } : it));
        if (!STACKED_MODES.has(sharedOpts.plotMode!)) {
          currentItems = currentItems.map((it, i) => (it ? { ...it, statsSummary: summaries[i] } : it));
          cardControllers.forEach((ctrl, i) => ctrl?.setStatsSummary(summaries[i]));
        }
        currentLotStats = lot;
        refreshGalleryWarnings();
        renderGallerySummaryPanel();
        refreshLotSummaryButton();
        options.onStatsSummaryChange?.({ summaries, lotStatsSummary: lot });
      })
      .catch((err) => {
        if (run.signal.aborted) return;
        analysingTestValues = null;
        renderGallerySummaryPanel();
        throw err;
      });
  }
  /** Drops a run in progress: what it analyses is being replaced, so its result would describe something else. */
  function cancelTestValueRun(): void {
    analysingTestValues?.abort();
    analysingTestValues = null;
  }

  function applyFindingHighlight(indices: number[]): void {
    findingHighlightIndices = new Set(indices);
    const cards = [...gridEl.querySelectorAll<HTMLElement>('.wmap-gallery-card')];
    let firstHighlighted: HTMLElement | undefined;
    // While some cards are outlined, the others are dimmed, so the outlined ones are what the eye finds.
    const some = findingHighlightIndices.size > 0;
    cards.forEach((card, i) => {
      const active = findingHighlightIndices.has(i);
      card.style.outline       = active ? `3px solid ${CLR.findingHighlight}` : '';
      card.style.outlineOffset = active ? '-3px' : '';
      card.style.opacity       = some && !active ? '0.35' : '';
      card.style.transition    = `opacity ${MOTION.base}`;
      if (active && firstHighlighted === undefined) firstHighlighted = card;
    });
    firstHighlighted?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }

  function clearFindingHighlight(): void {
    applyFindingHighlight([]);
  }

  /**
   * The one rule for the cards when the panel shows something: when it concerns some of the wafers, those cards are
   * outlined and the others dimmed; when it concerns every wafer (or none), no card is singled out. Every panel row, and
   * Insights' Show on map, comes through here, so a finding, a test, a bin, a region, a group and a wafer all behave alike.
   */
  function markWafers(indices: readonly number[]): void {
    const unique = [...new Set(indices)];
    const cards = gridEl.querySelectorAll('.wmap-gallery-card').length;
    if (unique.length > 0 && unique.length < cards) applyFindingHighlight(unique);
    else clearFindingHighlight();
  }

  // True while the gallery itself sets card selections for a lot finding, so
  // the cards' selection callbacks are not mistaken for the user's.
  let settingFindingSelection = false;

  /** Clears every card's selection, but for the card the user has just selected on (`keep`). */
  function clearDieZoneHighlight(keep?: (typeof cardControllers)[number]): void {
    settingFindingSelection = true;
    for (const ctrl of cardControllers) if (ctrl && ctrl !== keep) ctrl.clearSelection();
    settingFindingSelection = false;
  }

  /** A card's selection callback: the user's own selection change releases the
   *  active lot row, as it does a single map's, then reaches the host. */
  function cardOnSelect(item: WaferMapDisplayItem, ownCard = true): (dies: Die[]) => void {
    return (dies) => {
      if (!settingFindingSelection && lotRowActive()) {
        viewBeforeFinding = null;
        clearLotFindingHighlight(ownCard ? cardControllers[currentItems.indexOf(item)] : undefined);
        renderGallerySummaryPanel();
      }
      cardSelectionCounts.set(item, dies.length);
      if (selectAcrossWafers && !propagatingSelection && !settingFindingSelection) propagateSelection(item, dies);
      item.onSelect?.(dies);
    };
  }

  /**
   * Open wafer `waferIndex` from Insights in a window of its own, on `testNumber` when given, else in the mode that
   * describes what opened it (openWaferMode.ts).
   */
  function openWaferWindow(waferIndex: number, title: string, testNumber?: number, view?: 'bins'): CardController | null {
    const item = activeItems()[waferIndex];
    if (!item) return null;
    let ctrl: CardController | null = null;
    const handle = openModal({ title, onClose: () => ctrl?.destroy(), anchor: container });
    augmentOverlayTitleWithMetadata(handle, title, item.wafer.metadata ?? undefined);
    const plain = waferOpenMode(sharedOpts.plotMode, sharedOpts.activeTest, testNumber, view);
    ctrl = buildDetachedController(handle.contentWrap, item, testNumber, plain ? { plotMode: plain } : undefined, roomForPanel(handle));
    return ctrl;
  }

  /** Ring `die` on the card of wafer `waferIndex` (and no other), on `testNumber` when given, scrolled into view. */
  function locateOnCard(waferIndex: number | undefined, die: Die, testNumber?: number): void {
    if (waferIndex === undefined) return;
    cardControllers.forEach((ctrl, i) => { if (ctrl && i !== waferIndex) ctrl.locateDie(null); });
    // A stacked mode's cards are not wafers, so only a wafer's own card takes the test.
    if (testNumber !== undefined && !STACKED_MODES.has(sharedOpts.plotMode ?? 'hardBin')) cardControllers[waferIndex]?.setOptions({ plotMode: 'value', activeTest: testNumber });
    cardControllers[waferIndex]?.locateDie(die);
    gridEl.querySelectorAll<HTMLElement>('.wmap-gallery-card')[waferIndex]?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }

  // ── Select the same dies on every wafer ──────────────────────────────────
  // Off by default: each card selects on its own. On, a selection made on any card
  // (a box, a click, the clear) is applied to every other card at the same die
  // positions, so a region — the edge ring, a scratch zone, a reticle corner — is
  // read lot-wide, and the drilldown menu opens on those dies across all the wafers.
  let selectAcrossWafers = false;
  let propagatingSelection = false;
  /** The positions picked, while `selectAcrossWafers` is on. */
  let acrossKeys = new Set<string>();

  function propagateSelection(origin: WaferMapDisplayItem, dies: Die[]): void {
    propagatingSelection = true;
    try {
      acrossKeys = new Set(dies.map(d => getDieKey(d)));
      currentItems.forEach((it, i) => {
        const ctrl = cardControllers[i];
        if (!ctrl || !it || it === origin) return;
        ctrl.setSelection(it.dies.filter(d => acrossKeys.has(getDieKey(d))));
      });
    } finally {
      propagatingSelection = false;
    }
    syncSelectAcrossBtn();
  }

  /** Clear the selection on every card, each as the user's own clear. */
  function clearAllCardSelections(): void {
    acrossKeys = new Set();
    propagatingSelection = true;
    try {
      for (const ctrl of cardControllers) ctrl?.clearSelection();
    } finally {
      propagatingSelection = false;
    }
    syncSelectAcrossBtn();
  }

  /**
   * The drilldown population for the dies selected across wafers: one item per wafer the positions
   * fall on, in lot order. `undefined` when the mode is off or nothing is selected, so a card falls
   * back to its own selection or wafer. Files go through the gallery's own hooks, named for the lot.
   */
  function acrossSelectionSource(): { source: DrilldownSource; ctx: Partial<DrilldownContext> } | undefined {
    if (!selectAcrossWafers || acrossKeys.size === 0) return undefined;
    const picked: DrilldownSource['items'] = [];
    let stacked = false;
    currentItems.forEach((it, i) => {
      if (!it) return;
      const dies = it.dies.filter(d => acrossKeys.has(getDieKey(d)));
      if (dies.length === 0) return;
      if (it.isLotStack) stacked = true;
      picked.push({ label: waferIdentityLabel(it) ?? it.label ?? `Wafer ${i + 1}`, dies, waferIndex: i, wafer: it.wafer, passBins: passBinsOf(it), ringCount: requireRingCount(it, 'renderWaferGallery') });
    });
    if (picked.length === 0) return undefined;
    const merged = mergedTestDefs();
    const view = sharedOpts;
    return {
      source: {
        items: picked,
        population: picked.length === 1 ? `selected on ${picked[0].label}` : `selected at the same die positions on ${picked.length} wafers`,
        testDefs: merged.defs,
        activeTest: view.plotMode === 'value' ? view.activeTest : undefined,
        notMeasuredReason: stacked ? LOT_STACK_REASON : undefined,
      },
      ctx: { plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, onSaveImage: exportHooks.onSaveImage, onSaveText: exportHooks.onSaveText, onLocateDie: (die, wi, tn) => locateOnCard(wi, die, tn) },
    };
  }

  /**
   * The dies selected on the cards now, whichever way they got there (a finding, a box on one card, a box on each):
   * one item per wafer that has any, in lot order. `undefined` when fewer than two wafers have a selection, so a
   * card then offers its own as it always has.
   */
  function selectedOnCardsSource(): { source: DrilldownSource; ctx: Partial<DrilldownContext> } | undefined {
    const picked: DrilldownSource['items'] = [];
    let stacked = false;
    currentItems.forEach((it, i) => {
      const dies = it ? cardControllers[i]?.getSelectedDies() ?? [] : [];
      if (!it || dies.length === 0) return;
      if (it.isLotStack) stacked = true;
      picked.push({ label: waferIdentityLabel(it) ?? it.label ?? `Wafer ${i + 1}`, dies, waferIndex: i, wafer: it.wafer, passBins: passBinsOf(it), ringCount: requireRingCount(it, 'renderWaferGallery') });
    });
    if (picked.length < 2) return undefined;
    const view = sharedOpts;
    return {
      source: {
        items: picked,
        population: `selected on ${picked.length} wafers`,
        testDefs: mergedTestDefs().defs,
        activeTest: view.plotMode === 'value' ? view.activeTest : undefined,
        notMeasuredReason: stacked ? LOT_STACK_REASON : undefined,
      },
      ctx: { plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, onSaveImage: exportHooks.onSaveImage, onSaveText: exportHooks.onSaveText, onLocateDie: (die, wi, tn) => locateOnCard(wi, die, tn) },
    };
  }

  /**
   * What a right-click on card `cardIndex`'s map opens the drilldown on: the lot-wide selection when "same dies on every
   * wafer" is on, the picked wafers when no dies are selected, and otherwise the dies selected on every wafer (with a
   * row to narrow to this wafer's) when more than one wafer has some. `undefined` leaves it to the card's own selection.
   */
  function cardDrilldownScope(cardIndex: number): { source: DrilldownSource; ctx: Partial<DrilldownContext>; narrowable?: boolean } | undefined {
    const direct = acrossSelectionSource() ?? pickedWafersSource(cardIndex);
    if (direct) return direct;
    const all = selectedOnCardsSource();
    const mine = all?.source.items.some(it => it.waferIndex === cardIndex);
    return all && mine ? { ...all, narrowable: true } : undefined;
  }

  /** Right-click on a finding in the lot Summary panel: show it on the cards if it is not shown, then open the drilldown menu on all the dies it selected. */
  function onFindingMenu(id: string, row: HTMLElement, at: { x: number; y: number }): void {
    if (activeLotFindingId !== id) row.click();
    const anchor = gallerySummaryPanelEl;
    if (!anchor) return;
    // A finding that names wafers but no dies (a wafer's yield, say) opens on those whole wafers.
    const finding = lotStats()?.findings.find(f => f.id === id);
    const selected = acrossSelectionSource() ?? selectedOnCardsSource() ?? singleCardSelectionSource();
    const sel = selected ?? (finding ? wholeWafersSource(findingWaferIndices(finding)) : undefined);
    if (!sel) return;
    // The selection is the finding's while it is the one shown: named for where it is, as clicked.
    if (selected && finding && activeLotFindingId === id) {
      const its = sel.source.items;
      sel.source = { ...sel.source, population: `${findingPlace(finding)}${its.length === 1 ? ` on ${its[0].label}` : `, across ${its.length} wafers`}` };
    }
    void import('./drilldown.js').then(({ openDrilldownMenu }) => {
      if (anchor.isConnected) openDrilldownMenu(at, anchor, sel.source, { plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, ...sel.ctx });
    });
  }

  /**
   * Right-click on a bin's entry in the lot legend strip: the dies in that bin on every wafer shown, with no selection
   * made. When several bins are filtered in and this is one of them, all of them, with a row to narrow to this bin.
   */
  function openBinLegendMenu(kind: 'hard' | 'soft', bin: number, at: { x: number; y: number }, anchor: HTMLElement): void {
    const lit = asList(sharedOpts.highlightBin);
    const bins = lit.length > 1 && lit.includes(bin) ? [...lit] : [bin];
    const shares: Array<Parameters<typeof sourceFromBins>[0][number]> = [];
    let stacked = false;
    currentItems.forEach((it, i) => {
      if (!it) return;
      if (it.isLotStack) stacked = true;
      shares.push({ label: waferIdentityLabel(it) ?? it.label ?? `Wafer ${i + 1}`, dies: it.dies, waferIndex: i, wafer: it.wafer, passBins: passBinsOf(it), ringCount: requireRingCount(it, 'renderWaferGallery') });
    });
    const defs = mergedTestDefs().defs;
    const source = sourceFromBins(shares, kind, bins, defs, undefined, stacked);
    const edit = options.onEditBinColor;
    const changeColour = edit ? () => edit(bin, kind) : undefined;
    if (!source) {
      if (changeColour) void import('./drilldown.js').then(({ openChangeColourMenu }) => { if (anchor.isConnected) openChangeColourMenu(at, anchor, changeColour); });
      return;
    }
    const base: DrilldownContext = { changeColour, plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, onSaveImage: exportHooks.onSaveImage, onSaveText: exportHooks.onSaveText, onLocateDie: (die, wi, tn) => locateOnCard(wi, die, tn) };
    const own = bins.length > 1 ? sourceFromBins(shares, kind, [bin], defs, undefined, stacked) : null;
    const ctx: DrilldownContext = own ? { ...base, narrower: { label: `Only ${kind} bin ${bin}`, backLabel: 'All filtered bins', source: own, ctx: base } } : base;
    void import('./drilldown.js').then(({ openDrilldownMenu }) => {
      if (anchor.isConnected) openDrilldownMenu(at, anchor, source, ctx);
    });
  }

  /** Every die of the wafers on cards `indices`, as a source; `undefined` when there are none. */
  function wholeWafersSource(indices: readonly number[] | null, kind = ''): { source: DrilldownSource; ctx: Partial<DrilldownContext> } | undefined {
    const picked: DrilldownSource['items'] = [];
    let stacked = false;
    for (const i of [...(indices ?? [])].sort((a, b) => a - b)) {
      const it = currentItems[i];
      if (!it) continue;
      if (it.isLotStack) stacked = true;
      picked.push({ label: waferIdentityLabel(it) ?? it.label ?? `Wafer ${i + 1}`, dies: it.dies, waferIndex: i, wafer: it.wafer, passBins: passBinsOf(it), ringCount: requireRingCount(it, 'renderWaferGallery') });
    }
    if (picked.length === 0) return undefined;
    const view = sharedOpts;
    return {
      source: {
        items: picked,
        population: picked.length === 1 ? `on ${picked[0].label}` : `on ${picked.length} ${kind}wafers`,
        testDefs: mergedTestDefs().defs,
        activeTest: view.plotMode === 'value' ? view.activeTest : undefined,
        notMeasuredReason: stacked ? LOT_STACK_REASON : undefined,
      },
      ctx: { plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, onSaveImage: exportHooks.onSaveImage, onSaveText: exportHooks.onSaveText, onLocateDie: (die, wi, tn) => locateOnCard(wi, die, tn) },
    };
  }

  /** The one card that has a selection, as a source; `undefined` when none or several do. */
  function singleCardSelectionSource(): { source: DrilldownSource; ctx: Partial<DrilldownContext> } | undefined {
    let found: number | undefined;
    for (let i = 0; i < cardControllers.length; i++) {
      if ((cardControllers[i]?.getSelectedDies().length ?? 0) === 0) continue;
      if (found !== undefined) return undefined;
      found = i;
    }
    const it = found === undefined ? undefined : currentItems[found];
    if (found === undefined || !it) return undefined;
    const dies = cardControllers[found]!.getSelectedDies();
    const view = sharedOpts;
    return {
      source: selectionPopulation(dies, {
        waferLabel: waferIdentityLabel(it), testDefs: it.testDefs, isLotStack: it.isLotStack,
        activeTest: view.plotMode === 'value' ? view.activeTest : undefined, waferIndex: found, wafer: it.wafer, passBins: passBinsOf(it), ringCount: requireRingCount(it, 'renderWaferGallery'),
      }),
      ctx: { onSaveImage: exportHooks.onSaveImage, onSaveText: exportHooks.onSaveText, onLocateDie: (die, wi, tn) => locateOnCard(wi ?? found, die, tn) },
    };
  }

  function setSelectAcrossWafers(on: boolean): void {
    // Switching it off ends the lot-wide selection: with propagation gone the cards could only be
    // cleared one at a time.
    if (!on) clearAllCardSelections();
    selectAcrossWafers = on;
    syncSelectAcrossBtn();
  }

  function applyDieZoneHighlight(dieKeys: string[], cardIndices?: number[]): void {
    const keySet = new Set(dieKeys);
    const targets = cardIndices ?? cardControllers.map((_, i) => i);
    for (const ci of targets) {
      const item = currentItems[ci];
      const ctrl = cardControllers[ci];
      if (!item || !ctrl) continue;
      const matched = item.dies.filter(d => keySet.has(getDieKey(d)));
      ctrl.setSelection(matched);
    }
  }

  // ── Picking whole wafers ──────────────────────────────────────────────────
  // Ctrl/Cmd+click a card's header to add or remove that wafer. Picked cards are outlined, counted in the
  // toolbar, and a right-click on one of them opens the drilldown menu on every die of every picked wafer
  // (with a Wafers table). Dies selected on a map take precedence: the pick is for when nothing is.
  const pickedCards = new Set<number>();
  /** Each card's own selection size, from its `onSelect`; a pick yields to a die selection. */
  const cardSelectionCounts = new Map<WaferMapDisplayItem, number>();

  function syncPickedCards(): void {
    const cards = [...gridEl.querySelectorAll<HTMLElement>('.wmap-gallery-card')];
    cards.forEach((el, i) => {
      el.style.outline = pickedCards.has(i) ? `2px solid ${CLR.iconActive}` : '';
      el.style.outlineOffset = pickedCards.has(i) ? '-2px' : '';
    });
    const n = pickedCards.size;
    btnPicked.style.display = n > 0 ? '' : 'none';
    btnPicked.textContent = `${n} wafer${n === 1 ? '' : 's'} picked ✕`;
    btnPicked.ariaLabel = `${n} wafer${n === 1 ? '' : 's'} picked. Click to clear.`;
    syncLotTools();
  }
  function togglePickedCard(index: number): void {
    if (index < 0) return;
    if (pickedCards.has(index)) pickedCards.delete(index); else pickedCards.add(index);
    syncPickedCards();
  }
  function clearPickedCards(): void {
    pickedCards.clear();
    syncPickedCards();
  }

  /** Every die of the picked wafers as a drilldown population — when `cardIndex`, the card asked, is one of them. */
  function pickedWafersSource(cardIndex: number): { source: DrilldownSource; ctx: Partial<DrilldownContext> } | undefined {
    if (pickedCards.size === 0 || !pickedCards.has(cardIndex)) return undefined;
    for (const n of cardSelectionCounts.values()) if (n > 0) return undefined;
    return wholeWafersSource([...pickedCards], 'picked ');
  }

  // ── Gallery summary panel ──────────────────────────────────────────────────

  // Per-wafer findings index — the panel's ENTIRE content in the one case the
  // lot panel cannot cover: no `lotStatsSummary`, so there is no `perWafer`
  // series for the Wafer Yield section to list and no lot stats to show. When lot
  // stats DO exist this is not rendered at all: the panel's Wafer yield table lists every wafer, and a
  // defect on one wafer is an item under Wafers.
  /** Wafers that have at least one per-wafer finding, with their severity tallies. */
  function wafersWithFindings(): Array<{ index: number; item: WaferMapDisplayItem; unusualCount: number; notableCount: number; totalCount: number }> {
    const out: Array<{ index: number; item: WaferMapDisplayItem; unusualCount: number; notableCount: number; totalCount: number }> = [];
    for (let i = 0; i < activeItems().length; i++) {
      const item = activeItems()[i];
      if (!item) continue;
      const findings = perWaferSummary(i)?.findings ?? [];
      if (!findings.length) continue;
      const tally = findingsTally(findings);
      out.push({ index: i, item, unusualCount: tally.unusual, notableCount: tally.notable, totalCount: tally.total });
    }
    return out;
  }

  /** Open a wafer by index — the Wafer Yield rows only know the index, while
   *  `openWindowForCard` wants the item too. */
  /**
   * A Wafer Yield row: that wafer in a window of its own, on its bins, as a yield opens from Insights. The wafer's own
   * item, never its card, which a stacked mode has turned into a stack.
   */
  function openYieldWindow(waferIndex: number): void {
    const item = activeItems()[waferIndex];
    if (item) openWaferWindow(waferIndex, `Wafer ${item.label ?? waferIndex + 1}`, undefined, 'bins');
  }

  /** The full lot summary report — stats, split comparison, lot findings AND a
   *  per-wafer findings section. Reached from the no-lot-stats fallback list
   *  below; the lot panel builds its own via `renderLotSummaryContent`. */
  function openLotSummaryReport(): void {
    // Loaded when opened, not with the gallery.
    void import('../stats/renderSummaryReport.js').then(({ renderLotReportHtml }) => {
      openReportModal(renderLotReportHtml(reportMapsFromItems(activeItems(), lotRingCount()), { dataColors: drawColors() }), { anchor: container });
    });
  }

  function renderPerWaferIndexFallback(): void {
    if (!gallerySummaryPanelEl) return;
    gallerySummaryPanelEl.innerHTML = '';

    const wafers = wafersWithFindings();

    // State the denominator. The list is a subset by design; saying so is what
    // stops it reading as the full wafer list.
    const total = activeItems().filter(Boolean).length;
    if (total > 0) {
      const heading = container.ownerDocument.createElement('div');
      const withCount = wafers.length;
      heading.textContent = withCount === 0
        ? (total === 1 ? 'No findings on the wafer' : `No findings on any of the ${total} wafers`)
        : `${withCount} of ${total} wafer${total === 1 ? '' : 's'} with findings`;
      Object.assign(heading.style, {
        fontSize: FONT.body, color: CLR.label, marginBottom: SPACE.md } as Partial<CSSStyleDeclaration>);
      gallerySummaryPanelEl.appendChild(heading);
    }

    // The lot's Summary report is in Export ▾ (`galleryExportActions`), which offers it without lot statistics too.

    // Wafer rows
    if (wafers.length === 0) {
      // The heading has said it when there are wafers.
      if (total === 0) {
        const empty = container.ownerDocument.createElement('div');
        Object.assign(empty.style, { color: CLR.icon, fontSize: FONT.body, padding: '4px 0' });
        empty.textContent = filterIsOn() ? 'The filter keeps no wafer.' : 'No findings on any wafer.';
        gallerySummaryPanelEl.appendChild(empty);
      }
    } else {
      for (const { index, item, unusualCount, notableCount, totalCount } of wafers) {
        const topSeverity: 'unusual' | 'notable' | 'info' =
          unusualCount ? 'unusual' : notableCount ? 'notable' : 'info';
        // Badge shows notable+unusual count if any exist, otherwise total findings count
        const badgeCount = (unusualCount + notableCount) || totalCount;

        const row = container.ownerDocument.createElement('button');
        row.type = 'button';
        Object.assign(row.style, {
          display:        'flex',
          alignItems:     'center',
          justifyContent: 'space-between',
          width:          '100%',
          padding:        '5px 8px',
          marginBottom: SPACE.xs,
          border:         'none',
          borderLeft:     `3px solid ${sevColor(topSeverity)}`,
          borderRadius:   RADIUS.control,
          background:     CLR.bgHover,
          cursor:         'pointer',
          fontSize:       FONT.body,
          textAlign:      'left',
          boxSizing:      'border-box' });
        row.addEventListener('mouseover', () => { row.style.background = CLR.bgActive; });
        row.addEventListener('mouseout',  () => { row.style.background = CLR.bgHover; });

        const labelSpan = container.ownerDocument.createElement('span');
        labelSpan.textContent = waferDisplayLabel(item, index);
        Object.assign(labelSpan.style, {
          color:         CLR.iconHover,
          overflow:      'hidden',
          textOverflow:  'ellipsis',
          whiteSpace:    'nowrap' });

        const badge = container.ownerDocument.createElement('span');
        badge.textContent = String(badgeCount);
        // The bare number said nothing about what it counted. The row is a
        // button, so its accessible name is what a screen reader announces —
        // spell the whole thing out there rather than leaving "W08, 8".
        row.setAttribute('aria-label',
          `${waferDisplayLabel(item, index)} — ${badgeCount} finding${badgeCount === 1 ? '' : 's'}`
          + `${unusualCount ? `, ${unusualCount} of high strength` : ''} — view wafer`);
        Object.assign(badge.style, {
          marginLeft: SPACE.sm,
          flexShrink:   '0',
          background:   sevColor(topSeverity),
          color:        '#fff',
          borderRadius: RADIUS.container,
          padding:      '1px 5px',
          fontSize:     FONT.body,
          fontWeight:   '600' });

        row.appendChild(labelSpan);
        row.appendChild(badge);
        // Open this wafer in its own window — openWindowForCard already calls setSummaryVisible(true)
        row.addEventListener('click', () => openWindowForCard(index, item));
        gallerySummaryPanelEl.appendChild(row);
      }
    }

    // Bottom spacer so last row isn't clipped when scrolled
    const spacer = container.ownerDocument.createElement('div');
    spacer.style.height = '12px';
    gallerySummaryPanelEl.appendChild(spacer);
  }

  /** The lot panel render in flight, if any — see `renderGallerySummaryPanel`. */
  let lotPanelRun: ChunkedRun | null = null;

  /**
   * Set while a build is waiting on the lot panel before telling the host the
   * gallery has settled — see the settle branch of `resolveNext`.
   *
   * It is deliberately NOT cleared when a render is cancelled: a cancel here
   * always means another render is starting in its place (that is the first
   * thing `renderGallerySummaryPanel` does), so the replacement run inherits
   * the pending emit and the host still gets exactly one signal. The only
   * path that drops it is `destroy()`, where every other deferred callback is
   * dropped too.
   */
  let panelSettleEmit: (() => void) | null = null;

  function renderGallerySummaryPanel(): void {
    if (!gallerySummaryPanelEl) return;
    // The filter's analysis is still running: the panel keeps what it shows until the filtered figures land.
    if (filterNarrowing && currentLotStats && !filteredLot && filterAnalysisPending) return;
    // A render already staging is now describing a lot, a filter or a
    // highlight that is no longer current, and it would keep appending
    // sections to a panel this one is about to clear. Abandon it first.
    lotPanelRun?.cancel();
    lotPanelRun = null;

    // One panel, no tabs. The old Lot/Findings tab pair put a findings list in
    // BOTH tabs (lot-level in "Lot", none at all in "Findings" — which listed
    // wafers) and gave two identical-looking per-wafer lists two different click
    // actions. The per-wafer list now lives inside the lot panel as badges on the
    // Wafer Yield rows.
    const lotNow = lotStats();
    if (lotNow) {
      // Lot-level view — full stats (metadata/yield/bin/ring/quadrant/test
      // values) plus findings and a combined Report button. Bin/ring/
      // quadrant/test numbers here and in the Insights tab's Overview
      // sub-tab intentionally read the same shared computation
      // (`buildRegionYieldData`, `StatsSummary.stats.*` — see
      // summaryPanel.ts's header comment), so the two surfaces can overlap
      // without ever disagreeing.
      // Staged across tasks rather than rendered in one: pooling every die of
      // every wafer and deriving the bin, region and per-test sections from
      // that pool is the longest single piece of work this library does — 15.3 s
      // on a 50-wafer lot of 4,000 dies x 100 tests, which is where the browser
      // starts offering to kill the page. `runChunked`'s first slice is long
      // enough that an ordinary lot still renders in one synchronous pass and
      // looks exactly as it did.
      lotPanelRun = runChunked(renderLotSummaryContentSteps(gallerySummaryPanelEl, lotPanelParams(lotNow)), {
        // The panel is the last lot-wide surface to settle, so finishing it is
        // what makes `onItemsResolved` true — see `panelSettleEmit`.
        onDone: () => { const emit = panelSettleEmit; panelSettleEmit = null; emit?.(); },
      });
    } else {
      renderPerWaferIndexFallback();
    }
  }

  /** What the lot Summary panel shows and acts on; Export ▾ reads the same. */
  function lotPanelParams(lotNow: LotStatsSummary): Parameters<typeof renderLotSummaryContentSteps>[1] {
      const lotHbinDefs = mergeBinDefs(activeItems().map(it => it?.hbinDefs));
      const lotSbinDefs = mergeBinDefs(activeItems().map(it => it?.sbinDefs));
      return {
        lotSummary: lotNow,
        items:      activeItems(),
        hbinDefs:   lotHbinDefs.length ? lotHbinDefs : undefined,
        sbinDefs:   lotSbinDefs.length ? lotSbinDefs : undefined,
        testDefs:   lotTestDefs(),
        ringCount:      lotRingCount(),
        // Resolved from the wafers loaded now: `sharedOpts.binColors` is refreshed a frame after the item set
        // changes, so while a lot loads it can lag behind the wafers this panel counts.
        binColors:      lotBinColors(),
        // See renderWaferMap's equivalent — the lot bin breakdown follows the
        // gallery's active plot mode.
        plotMode:       sharedOpts.plotMode ?? 'hardBin',
        highlightBin:   sharedOpts.highlightBin,
        fallbackFormat: sharedOpts.fallbackFormat,
        activeFindingId: activeLotFindingId,
        warnings: (options.warnings?.display ?? true) ? currentWarnings : [],
        findingsNotice: findingsNotice(),
        onSaveText: exportHooks.onSaveText,
        attributes: options.attributes,
        onFindingClick: (finding, row) => {
          if (activeLotFindingId === finding.id) {
            clearLotFindingHighlight();
            restoreViewBeforeFinding();
          } else {
            rememberViewBeforeFinding();
            applyLotFindingHighlight(finding, row);
          }
          renderGallerySummaryPanel();
        },
        activeTest: activeLotTest,
        onTestClick: (testNumber) => {
          const again = activeLotTest === testNumber;
          if (!again) rememberViewBeforeFinding();
          clearLotFindingHighlight();
          if (again) restoreViewBeforeFinding(); else applyLotTestHighlight(testNumber);
          renderGallerySummaryPanel();
        },
        // An item's Chart link: its Worth a look card in Insights' Overview.
        onShowChart: insightsEnabled ? (key) => {
          setInsightsOpen(true);
          void ensureInsightsTab().then(tab => tab?.showWorthCard(key));
        } : undefined,
        // A wafer's Open link, and an item found on one wafer alone: open the wafer on its bins.
        onWaferClick: openYieldWindow,
        // A bin: the cards filtered to it, as its legend entry does. A group's wafers, a wafer, a region, a functional
        // test: shown on the cards; again to clear.
        activeSelection: activeLotSelection,
        onShowDies: (sel) => {
          if (sel.bin) {
            filterToLotBinRow(sel.bin, !!sel.additive);
            return;
          }
          const again = activeLotSelection === sel.key;
          if (!again) rememberViewBeforeFinding();
          clearLotFindingHighlight();
          if (again) restoreViewBeforeFinding(); else applyLotSelection(sel);
          renderGallerySummaryPanel();
        },
        dieListOptions: options.dieList, onLocateDie: (die, wi, tn) => locateOnCard(wi, die, tn),
        // The Summary button opens and closes the panel and Export ▾ holds its report and tables, so the panel draws
        // neither a close button nor those buttons.
        onExportActions: () => { /* listed by Export ▾ */ },
      };
  }

  /** The cards a finding is about, or `null` when it does not name any (in
   *  which case there is no honest subset to scope a withheld test to). */
  function findingWaferIndices(finding: StatsFinding): number[] | null {
    const h = finding.highlight as { kind?: string; waferIndices?: number[] };
    return h?.kind === 'wafer' && h.waferIndices?.length ? h.waferIndices : null;
  }


  /** Cards a finding put into value mode on a WITHHELD test, so it can be
   *  taken back off it. See `applyLotFindingHighlight`. */
  let findingScopedCards: number[] = [];

  /** Return any finding-scoped cards to whatever the gallery as a whole is
   *  showing. Reads `sharedOpts` rather than a saved snapshot: the shared mode
   *  is what every other card is on, so this can never leave one card behind. */
  function restoreFindingScopedCards(): void {
    if (findingScopedCards.length === 0) return;
    for (const i of findingScopedCards) {
      cardControllers[i]?.setOptions({
        plotMode: sharedOpts.plotMode, activeTest: sharedOpts.activeTest,
      });
    }
    findingScopedCards = [];
  }

  /** Takes the active row off the cards, leaving the legend filter as it is. */
  function releaseLotRow(keep?: (typeof cardControllers)[number]): void {
    activeLotFindingId = null;
    activeLotTest = null;
    activeLotSelection = null;
    clearFindingHighlight();
    clearDieZoneHighlight(keep);
    restoreFindingScopedCards();
  }

  function clearLotFindingHighlight(keep?: (typeof cardControllers)[number]): void {
    releaseLotRow(keep);
    updateShared({ highlightBin: undefined }, { fireCallback: false });
  }

  /** A legend click releases the active lot row: the user has changed what
   *  the map shows, so the row no longer describes it. */
  function releaseLotFindingForLegend(): void {
    // A legend click is the user's own view: nothing is put back over it later.
    viewBeforeFinding = null;
    if (!lotRowActive()) return;
    clearLotFindingHighlight();
    renderGallerySummaryPanel();
  }

  /**
   * Plot `testNumber` on the cards: the whole gallery when the lot agrees about the test, otherwise only
   * `wafers` (the ones the caller has reason to think it means the same thing on). A finding about a test
   * and a "What stands out" row about a test both come here, so the two can never disagree about it.
   */
  function showTestOnCards(testNumber: number, wafers: number[] | null): void {
    // A finding comes from PER-WAFER analysis, which reads that wafer's own
    // testDefs — so its test number is meaningful for the wafers it names and
    // not necessarily for any other. Switching the whole gallery to it was an
    // unguarded write of `activeTest` that bypassed every reconciliation the
    // merged list performs: click a `leakage` finding raised on one lot's
    // wafers and every card plots its own `testValues[1001]`, which in a lot
    // that calls 1001 `vth_n_mV` is a different physical quantity in
    // different units, laid out as though it were one comparison.
    //
    // So: switch the whole gallery only when the population actually agrees
    // about this test (it survived `mergeTestDefs`). Otherwise switch only the
    // wafers named — they come from files that do agree, so the test is
    // unambiguous for them — and leave everything else alone.
    // `lotTestDefs()` (not `mergedTestDefs()`) so "nobody supplied any test
    // definitions" reads as agreement, not disagreement: with nothing to
    // reconcile there is nothing to contradict, and treating that as a
    // collision would silently downgrade every finding click to per-card
    // scoping for the many hosts that pass no `testDefs` at all.
    const reconciled = lotTestDefs();
    const agreed = reconciled === undefined || reconciled.some(d => d.testNumber === testNumber);
    if (agreed) {
      updateShared({ plotMode: 'value', activeTest: testNumber, highlightBin: undefined }, { fireCallback: false });
    } else {
      updateShared({ highlightBin: undefined }, { fireCallback: false });
      // A withheld test with no wafer list has no honest target at all, so
      // the plot mode is left exactly as it was rather than defaulting to the
      // lot-wide switch — that default is the whole bug.
      //
      // Nor is there one in a stacked mode: the cards are then aggregates over
      // the whole lot, not wafers, so a finding's `waferIndices` do not index
      // them and poking `cardControllers[i]` would put a STACK into value mode
      // on the very test the lot cannot agree about — aggregating one lot's
      // nanoamps with another's millivolts per die position.
      const stacked = STACKED_MODES.has(sharedOpts.plotMode ?? 'hardBin');
      const scopeTo = stacked ? null : wafers;
      if (scopeTo) {
        for (const i of scopeTo) {
          cardControllers[i]?.setOptions({ plotMode: 'value', activeTest: testNumber });
        }
        findingScopedCards = [...scopeTo];
      }
    }
  }

  /**
   * A "What stands out" row about a test: plot it, and ring the dies it fails on each card. Scoped,
   * when the lot disagrees about the test, to the wafers that report failures on it.
   */
  function applyLotTestHighlight(testNumber: number): void {
    activeLotTest = testNumber;
    const failing = (ci: number): string[] | undefined => currentItems[ci]?.statsSummary?.stats.testFailures?.[testNumber]?.dieKeys;
    const wafers = currentItems.map((_, ci) => ci).filter(ci => failing(ci)?.length);
    showTestOnCards(testNumber, wafers.length ? wafers : null);
    clearDieZoneHighlight();
    markWafers(wafers);
    if (STACKED_MODES.has(sharedOpts.plotMode ?? 'hardBin')) return;
    for (const ci of wafers) applyDieZoneHighlight(failing(ci)!, [ci]);
  }

  /**
   * A panel row that is not a finding, a test or a bin: outline its wafers and ring its dies on each card.
   */
  function applyLotSelection(sel: DieSelection): void {
    activeLotSelection = sel.key;
    // A test that differs between groups: its values on the cards, the group's wafers outlined, no dies picked out.
    if (sel.test !== undefined) showTestOnCards(sel.test, sel.waferIndices ?? null);
    const byWafer = Object.entries(sel.dieKeysByWafer ?? {}).filter(([, keys]) => keys.length);
    markWafers(sel.waferIndices ?? byWafer.map(([ci]) => Number(ci)));
    if (STACKED_MODES.has(sharedOpts.plotMode ?? 'hardBin')) return;
    for (const [ci, keys] of byWafer) applyDieZoneHighlight(keys, [Number(ci)]);
  }

  /** A click on a bin's row: the lot legend's toggle, releasing whatever row selected dies. Taking the last bin out puts
   *  back the view the panel changed from. */
  function filterToLotBinRow(bin: NonNullable<DieSelection['bin']>, additive: boolean): void {
    const next = binRowFilter(bin, additive, { plotMode: sharedOpts.plotMode ?? 'hardBin', highlightBin: sharedOpts.highlightBin });
    if (next.highlightBin !== undefined) rememberViewBeforeFinding();
    if (lotRowActive()) {
      releaseLotRow();
      renderGallerySummaryPanel();
    }
    if (next.highlightBin !== undefined) updateShared(next, { fireCallback: false });
    else {
      updateShared({ highlightBin: undefined }, { fireCallback: false });
      restoreViewBeforeFinding();
    }
  }

  function applyLotFindingHighlight(finding: StatsFinding, row?: HTMLButtonElement): void {
    activeLotSelection = null;
    // Toggle off if already active.
    if (activeLotFindingId === finding.id) {
      clearLotFindingHighlight();
      return;
    }

    activeLotFindingId   = finding.id;
    activeLotTest        = null;
    if (row) {
      row.style.background = CLR.bgActive;
      row.style.fontWeight = '600';
    }

    // Switch to the mode that makes this finding's data visible, with the legend
    // filtered to the finding's own bin (none for a yield or test finding), so
    // the legend never names a different bin from the finding.
    restoreFindingScopedCards();
    const { kind, index } = finding.variable;
    if (kind === 'test') {
      showTestOnCards(index ?? 0, findingWaferIndices(finding));
    } else {
      const hasHardBins = currentItems.some(it => it?.dies?.some(d => d.hbin != null));
      const lotPassBins = commonPassBins(currentItems.map(it => (it ? itemPassBins(it) : undefined)));
      updateShared({ plotMode: findingPlotMode(finding, sharedOpts.plotMode, hasHardBins), highlightBin: findingBin(finding, lotPassBins, hasHardBins) }, { fireCallback: false });
    }

    // Clear all card outlines and die zone selections before applying new ones.
    clearFindingHighlight();
    clearDieZoneHighlight();

    // The finding's dies on each card (`findingDiesByWafer`, the rule a presentation's maps of an item follow): some
    // wafers outlined, each with its own dies; or the same dies on every card.
    const covered = findingDiesByWafer(finding, ci => currentItems[ci]?.statsSummary?.findings);
    if (!covered.allWafers) {
      markWafers([...covered.byWafer.keys()]);
      for (const [ci, dieKeys] of covered.byWafer) if (dieKeys.length) applyDieZoneHighlight(dieKeys, [ci]);
    } else {
      const dieKeys = covered.byWafer.get(-1);
      if (dieKeys?.length) applyDieZoneHighlight(dieKeys);
    }
  }

  function lotSummaryOpen(): boolean {
    return !!gallerySummaryPanelEl && gallerySummaryPanelEl.style.display !== 'none';
  }
  /** The one way the lot panel opens or closes: the Summary button and the panel's own close button. */
  function setLotSummaryOpen(open: boolean): void {
    if (!gallerySummaryPanelEl || open === lotSummaryOpen()) return;
    // Re-render on open so the index reflects all items resolved so far.
    if (open) renderGallerySummaryPanel();
    gallerySummaryPanelEl.style.display = open ? 'flex' : 'none';
    refreshLotSummaryButton();
  }

  /** Fits the chrome row to its width, step by step (chromeRow.ts). */
  let chromeFit: ChromeFit | null = null;
  let syncExportBtn: (() => void) | null = null;

  function refreshLotSummaryButton(): void {
    syncExportBtn?.();
    if (!lotSummaryToggle) return;
    // The toolbar's own controls change with the view too: drop a separator left with nothing beside
    // it, and the toolbar itself when nothing in it shows.
    syncSeparators(barEl);
    syncToolbarVisible(barEl, 'inline-flex');
    // Hidden while Insights is open: the panel sits behind the Insights grid there.
    lotSummaryToggle.sync({
      visible: !!(currentLotStats || lotStats() || hasAnyPerWaferFindings()) && !!gallerySummaryPanelEl && !insightsOpen,
      open: lotSummaryOpen(),
      notable: !!(lotStats()?.hasNotableFindings || activeItems().some(it => it?.statsSummary?.hasNotableFindings)),
    });
    // The Summary and Export buttons come and go with the lot's summary: fit the row to what it now holds.
    chromeFit?.refit();
  }

  // ── Gallery control bar ────────────────────────────────────────────────────


  /** What Export ▾ lists: the lot's Summary report and Data tables, and, beside the maps, an image of every wafer. */
  function galleryExportActions(): ExportAction[] {
    const lotNow = lotStats();
    const list: ExportAction[] = lotNow
      ? exportActionList(lotExportActions(gallerySummaryPanelEl ?? container, lotPanelParams(lotNow)))
      : activeItems().some(it => it?.wafer) ? [{ label: 'Summary report', run: openLotSummaryReport }] : [];
    if (!insightsOpen) list.push({ label: 'Gallery image', run: downloadGalleryPng });
    return list;
  }

  const barEl = container.ownerDocument.createElement('div');
  barEl.dataset.wmapToolbar = 'gallery';
  Object.assign(barEl.style, {
    // Last item in `chromeRowEl`, after the identity pill — which, being
    // `flex: 1`, pushes this to the trailing edge. That placement is what stops
    // the Insights toggle moving: the bar is shrink-to-fit, so when the
    // grid-specific controls hide on entering Insights it collapses from ~330px
    // to ~80px, and while it was left-anchored that dragged every button at its
    // right end ~250px leftward. Anchored to the trailing edge it shrinks away
    // from that edge instead of toward it, and the controls that survive into
    // Insights do not move at all.
    //
    // `flexShrink: 0` gives the toolbar priority over the identity text when
    // the row runs short: every control here must stay hittable at any width,
    // while the identity degrades gracefully via its own "+N more".
    //
    // It also aligns the two views' chrome, which is the point: the Insights
    // suite is the same content in both, differing only in how many wafers fed
    // it, so its surrounding frame should not be arranged differently depending
    // on which view opened it.
    flexShrink:    '0',
    // Holds the trailing edge even when the identity pill is hidden — a lot
    // with no metadata at all renders no pill, and without this the toolbar
    // would fall back to the left of the row and sit in a different place than
    // in every other gallery. With the pill present this is a no-op, since a
    // `flex: 1` sibling already absorbs the free space.
    marginLeft:    'auto',
    display:       'inline-flex',
    flexDirection: 'row',
    alignItems:    'center',
    gap:           '0',
    background:    CLR.menuBg,
    border:        `1px solid ${CLR.menuBorder}`,
    // `RADIUS.control` and no padding — the same toolbar renderWaferMap and each
    // gallery card already render. This one was a container-radius, 36px-tall
    // variant of a 30px control-radius bar, so the identical cluster of icon
    // buttons had two sizes and two corner depths depending on which renderer
    // mounted it.
    borderRadius:  RADIUS.control,
    padding:       '0',
    boxShadow:     SHADOW.panel,
    flexWrap:      'wrap',
    minWidth:      '0',
    overflowX:     'auto' });

  const closeModeMenu = (): void => {
    const m = getOpenMenu();
    if (m) { m.remove(); setOpenMenu(null); }
    markMenuTrigger(btnMode, false);
  };
  // Names what the cards are coloured by beside the icon, when the lot toolbar has room (wireModeButtonName).
  function syncModeButtonName(): void {
    modeButtonName?.update(plotModeName(sharedOpts, lotTestDefs(), activeItems().flatMap(it => it?.metadataFields ?? [])));
  }
  const btnMode = makeBtn('mode', 'Plot mode', () => {
    if (getOpenMenu()) { closeModeMenu(); return; }

    // Use originalItems (per-wafer source) — currentItems may be aggregated cards
    // in stacked modes, which don't accurately reflect the full data availability.
    const dies      = activeItems().flatMap(it => it?.dies ?? []);
    const testDefs  = lotTestDefs();
    // Value mode is available for any per-test data — numeric values or recorded
    // pass/fail verdicts (functional tests). Stacked values need numeric values.
    // Gallery aggregates across its own items, so stacked modes are always offered.
    const { testEntries: rawTestEntries, binEntries, stackedEntries } =
      buildDataModeEntries(dies, testDefs, { includeStacked: true, includeFails: true });

    // Say how many wafers actually carry each test.
    //
    // A gallery's active test is lot-wide, but a test is not: across a mixed
    // load a test number can exist in one lot and nowhere else, and picking it
    // then renders every other card empty with no explanation. That is honest —
    // empty means no data — but it reads as a broken grid, and it is at its
    // most confusing exactly when reconciliation has withheld the numbers the
    // lots SHARE, leaving the menu offering the ones unique to a single lot.
    // Naming the coverage turns "why is everything blank" into a fact stated
    // before the click rather than a puzzle after it.
    const waferCount = activeItems().filter(Boolean).length;
    const coverageOf = (testNumber: number | undefined): number => {
      if (testNumber === undefined) return waferCount;
      let n = 0;
      for (const it of activeItems()) {
        if (it?.dies?.some(d => getTestPassStatus(d, testNumber) !== undefined || testValue(d, testNumber) !== undefined)) n++;
      }
      return n;
    };
    const testEntries: ModeEntry[] = waferCount < 2 ? rawTestEntries : rawTestEntries.map(e => {
      const covered = coverageOf(e.activeTest);
      return covered === waferCount ? e : { ...e, label: `${e.label} — ${covered} of ${waferCount} wafers` };
    });

    const currentMode    = sharedOpts.plotMode ?? 'hardBin';
    const currentTestIdx = sharedOpts.activeTest ?? 0;

    function isCurrentEntry(e: ModeEntry): boolean {
      if (e.plotMode !== currentMode) return false;
      if (e.plotMode === 'value') return currentTestIdx === (e.activeTest ?? 0);
      if (e.plotMode === 'metadata') return sharedOpts.activeMetadataKey === e.activeMetadataKey;
      return true;
    }

    function pickEntry(entry: ModeEntry, menu: HTMLElement): void {
      // The reader's own choice of view: a bin filter's saved view is not put back over it.
      if (!lotRowActive()) viewBeforeFinding = null;
      if (entry.activeTest !== undefined) {
        updateShared({ plotMode: 'value', activeTest: entry.activeTest, activeMetadataKey: undefined, logScale: entry.logScale });
      } else if (entry.activeMetadataKey !== undefined) {
        updateShared({ plotMode: entry.plotMode, activeTest: undefined, activeMetadataKey: entry.activeMetadataKey, passFailDisplay: 'off' });
      } else {
        // Leaving value mode → clear spec pass/fail (only valid in value mode), matching single-map.
        updateShared({ plotMode: entry.plotMode, activeTest: undefined, activeMetadataKey: undefined, passFailDisplay: 'off' });
      }
      menu.remove();
      setOpenMenu(null);
      markMenuTrigger(btnMode, false);
    }

    // One entry per configured metadataFields[].key actually present across the
    // lot (opt-in, never auto-detected — see MetadataFieldDef). Deduplicated by
    // key, first item's def wins, mirroring the hbinDefs/sbinDefs dedup pattern
    // used elsewhere in this file (e.g. itemsHaveCustomColors's neighbours).
    const seenMetadataKeys = new Set<string>();
    const metadataModeEntries: ModeEntry[] = activeItems()
      .flatMap(it => it?.metadataFields ?? [])
      .filter(f => !seenMetadataKeys.has(f.key) && seenMetadataKeys.add(f.key))
      .filter(f => metadataKeyHasData(dies, f.key))
      .map(metadataModeEntry);
    // The PAT verdict, once the lot is in: judged per wafer, over the dies the filter keeps.
    if (pendingFactoryCount === 0 && patModeOffered(activeItems())) metadataModeEntries.push(metadataModeEntry(PAT_MODE_FIELD));

    const menu = buildModeMenuEl(
      btnMode.getBoundingClientRect(),
      testEntries, binEntries, stackedEntries,
      isCurrentEntry, pickEntry,
      { makeMenuRow, makeMenuSection },
      currentMode,
      btnMode.ownerDocument.defaultView ?? window,
      metadataModeEntries,
    );
    menuLayerFor(btnMode).appendChild(menu);
    setOpenMenu(menu);
    markMenuTrigger(btnMode, true);
    wireMenuA11y(menu, btnMode, closeModeMenu);
  });
  markMenuTrigger(btnMode, false);

  const itemsHaveDefinedBinColors = (): boolean =>
    currentItems.flatMap(it => it ? [...(it.hbinDefs ?? []), ...(it.sbinDefs ?? [])] : []).some(d => d.color);

  const { btn: btnPalette, sync: syncPaletteBtn } = makePaletteBtn(
    tbHelpers,
    () => ({ ...sharedOpts, plotMode: sharedOpts.plotMode ?? 'hardBin', insightsOpen }),
    itemsHaveDefinedBinColors,
    partial => updateShared(partial),
  );
  syncPaletteBtn();

  const hasReticleInItems = items.some(it => typeof it !== 'function' && ((it as WaferMapDisplayItem).reticles?.length ?? 0) > 0);

  // Resolve the shared active test's def (the one all value cards show) — gates the
  // pass/fail display entries, the "Colour bar range" button, and the log-scale button,
  // mirroring single-map.
  function activeTestDefShared(): { testNumber: number; td: import('../renderer/buildWaferMap.js').TestDef | undefined } {
    const testDefs = lotTestDefs();
    const { testNumber } = resolveTestNumber(sharedOpts.activeTest ?? 0, testDefs);
    return { testNumber, td: findTestDef(testDefs, testNumber) };
  }
  function activeTestHasLimits(): boolean {
    if ((sharedOpts.plotMode ?? 'hardBin') !== 'value') return false;
    const { td } = activeTestDefShared();
    return td !== undefined && (td.limitLow !== undefined || td.limitHigh !== undefined);
  }
  function activeTestIsFunctional(): boolean {
    if ((sharedOpts.plotMode ?? 'hardBin') !== 'value') return false;
    const { td } = activeTestDefShared();
    return td !== undefined && !isParametricTest(td);
  }
  function activeTestHasRecordedStatus(): boolean {
    if ((sharedOpts.plotMode ?? 'hardBin') !== 'value') return false;
    const { testNumber, td } = activeTestDefShared();
    return activeItems().some(it => it?.dies?.some(d => getTestPassStatus(d, testNumber, td) !== undefined));
  }

  /**
   * Lot-wide min/max for the active test's 'data' colour range in plain `value`
   * mode — every card must be compared on one shared scale, not each auto-scaled
   * to only its own dies.
   *
   * Returns undefined when a spec-anchored range applies instead: the active
   * test's limits are identical for every card already, so buildView's own
   * per-card spec-range handling is already consistent lot-wide and needs no
   * override here. Also undefined for a functional test (no scalar to range).
   */
  function sharedDataValueRange(testNumber: number, td: import('../renderer/buildWaferMap.js').TestDef | undefined): [number, number] | undefined {
    if (!td || !isParametricTest(td)) return undefined;
    const hasLimits = td.limitLow !== undefined || td.limitHigh !== undefined;
    const effectiveSpecDisplay = requestedPassFailDisplay(sharedOpts) === 'spec' && hasLimits;
    const colorbarRangeMode = effectiveSpecDisplay ? 'spec' : (sharedOpts.colorbarRangeMode ?? 'spec');
    if (colorbarRangeMode === 'spec' && hasLimits) return undefined;
    let lo = Infinity, hi = -Infinity;
    for (const item of activeItems()) {
      if (!item) continue;
      for (const die of item.dies) {
        const v = getDieTestValue(die, testNumber);
        if (v !== undefined) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
    }
    if (!isFinite(lo)) return undefined;
    return lo === hi ? [lo, lo + 1] : [lo, hi];
  }

  /**
   * Assign one lot-wide display option and push it to every live card — but
   * only when its VALUE changed.
   *
   * THE way a shared option reaches the cards. All three lot-wide options
   * (`binColors`, `valueRange`, `metadataValueOrder`) are re-derived from the
   * whole population whenever the item set changes, and every derivation
   * allocates a fresh object, so `prev !== next` is true even when the lot's
   * bins, range and values are identical. Each card's `setOptions` is
   * unconditional — it rebuilds the view and redraws the canvas for any patch
   * it is handed — so an unchanged push is a full redraw of every card on
   * screen for no visible difference.
   *
   * That is quadratic on the incremental path: a gallery resolving n wafers
   * re-derives after each one and pushes to the k cards already built, so the
   * load does n(n+1)/2 redraws. Measured in Chrome on 50 wafers x 8,000 dies x
   * 50 tests, the bin-colour map alone accounted for 1,275 pushes and 24 s of a
   * 64 s load; with this check it is 1 push, and the redraw count is 2n.
   *
   * `eq` is only consulted when both sides are present — undefined on either
   * side is a real change (an option being cleared or set for the first time),
   * which is what makes this safe for the case that must still write: LEAVING
   * metadata mode, where the stale order has to be cleared.
   *
   * Returns whether anything was pushed, for callers with follow-on work.
   */
  function pushSharedOption<K extends 'binColors' | 'valueRange' | 'metadataValueOrder' | 'compactMap'>(
    key: K,
    next: CardViewOptions[K],
    eq: (a: NonNullable<CardViewOptions[K]>, b: NonNullable<CardViewOptions[K]>) => boolean,
  ): boolean {
    const prev = sharedOpts[key];
    if (prev === next) return false;
    if (prev != null && next != null && eq(prev, next)) return false;
    sharedOpts = { ...sharedOpts, [key]: next };
    for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions({ [key]: next });
    return true;
  }

  /**
   * The lot-wide metadata value order for the active metadata key, or undefined
   * outside `metadata` mode. Every card colours from this ONE list, so a wafer
   * that happens not to carry one of the values still paints the others in the
   * colours the shared legend names — see `ViewOptions.metadataValueOrder`.
   */
  function sharedMetadataValueOrder(): CardViewOptions['metadataValueOrder'] {
    if ((sharedOpts.plotMode ?? 'hardBin') !== 'metadata') return undefined;
    const key = sharedOpts.activeMetadataKey;
    if (!key) return undefined;
    if (isPatMode(sharedOpts)) return { key, values: [...PAT_MODE_ORDER] };
    const distinct = new Set<string>();
    for (const item of activeItems()) {
      if (!item) continue;
      for (const value of collectMetadataValues(item.dies, key)) distinct.add(value);
    }
    // Re-sorted after the union: each item's list is ordered within itself, but
    // concatenating ordered lists does not give an ordered list.
    return { key, values: [...distinct].sort(compareNatural) };
  }

  /** Recomputes that order and pushes it to every live card, via
   *  `pushSharedOption` — which is what keeps "outside metadata mode there is
   *  nothing to push" from costing a `rebuildView()` + redraw on every card on
   *  every toolbar change and every resolved item, while still writing in the
   *  one case that must: LEAVING metadata mode, where the stale order has to be
   *  cleared. Paired with `syncSharedValueRange` — same trigger points, same
   *  shape. */
  function syncSharedMetadataOrder(): void {
    pushSharedOption('metadataValueOrder', sharedMetadataValueOrder(),
      (a, b) => a.key === b.key && arrayEqual(a.values, b.values));
  }

  /**
   * Recomputes the shared value-mode range and pushes it to every live card.
   * Called whenever the active test, colour-range mode, pass/fail display, or
   * the underlying item data (new/resolved items) changes. A no-op outside
   * plain `value` mode — stacked modes own `sharedOpts.valueRange` themselves
   * via `stackedSharedOpts`, and bin/metadata modes don't read it at all.
   */
  function syncSharedValueRange(): void {
    if ((sharedOpts.plotMode ?? 'hardBin') !== 'value') return;
    const { testNumber, td } = activeTestDefShared();
    const range = sharedDataValueRange(testNumber, td);
    const next: WaferViewOptions['valueRange'] = range ? { test: testNumber, range } : undefined;
    // A bare [lo, hi] is never produced here, but the option type allows it, so
    // the comparison handles both forms rather than assuming this one.
    pushSharedOption('valueRange', next, (a, b) => {
      const parts = (v: NonNullable<WaferViewOptions['valueRange']>) =>
        Array.isArray(v) ? { test: undefined as number | undefined, range: v } : { test: v.test, range: v.range };
      const pa = parts(a), pb = parts(b);
      return pa.test === pb.test && arrayEqual(pa.range, pb.range);
    });
  }

  // Coalesced variant for the incremental-load path. Each resolving factory used
  // to call `syncSharedValueRange` directly, and that rescans every die of every
  // wafer AND re-renders every card — so a gallery loading n wafers did O(n²)
  // work, all of it discarded except the last pass. Factories typically resolve
  // in bursts within a frame, so one sync per frame gives the same result.
  let sharedRangeSyncPending = false;
  function scheduleSharedValueRangeSync(): void {
    if (sharedRangeSyncPending) return;
    sharedRangeSyncPending = true;
    const raf = container.ownerDocument.defaultView?.requestAnimationFrame
      ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
    raf(() => { sharedRangeSyncPending = false; syncSharedValueRange(); syncSharedMetadataOrder(); syncSharedBinColors(); syncSharedCompactMap(); });
  }

  /**
   * Coalesced `rebuildLegend()`, for the same reason as the value-range sync
   * above: it tallies the legend population across every die of every resolved
   * item (`countLegendPopulation`), so one call per resolving factory costs
   * k x dies-per-item on the kth card. One rebuild per frame gives the identical
   * result — the legend describes whatever is resolved when it runs.
   *
   * Keep it, but do not credit it with more than it does. Two corrections from
   * the profile that found the real quadratics (`pushSharedOption` above, and
   * the summary panel's settle in `resolveNext`):
   *
   * - The cost this coalescing avoids is small. Measured in Chrome on 50 wafers
   *   x 8,000 dies x 50 tests, `rebuildLegend` totals ~200 ms over the whole
   *   load. An earlier comment here attributed ~3 s per card and a 6.4 s task to
   *   it; those belonged to the unchanged-`binColors` pushes and the per-
   *   resolution lot-panel render, which were measured separately and fixed.
   * - On the factory path it coalesces nothing anyway. Each resolution owns a
   *   `setTimeout` task longer than a frame, so every one gets its own rAF
   *   flush. That is why adding it "changed nothing measurable" — the same is
   *   true of `scheduleSharedValueRangeSync`. Both still earn their keep for a
   *   burst of resolutions inside one frame (small wafers), which is the case
   *   they were written for.
   */
  let legendRebuildPending = false;
  function scheduleLegendRebuild(): void {
    if (legendRebuildPending) return;
    legendRebuildPending = true;
    const raf = container.ownerDocument.defaultView?.requestAnimationFrame
      ?? ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
    raf(() => { legendRebuildPending = false; rebuildLegend(); });
  }

  /**
   * Bin colours resolved ONCE over every wafer in the gallery — the bin
   * counterpart of `sharedMetadataValueOrder`. Palette colours are keyed by bin
   * number, so they would agree per card anyway; what per-card resolution would
   * lose is the rest of the population: a `BinDef.color` supplied by one item
   * would colour that bin on its own card only, and `shared` (the colour-clash
   * warning) would describe one wafer rather than the gallery on screen. The
   * original items are the population even in a stacked mode: stacked maps are
   * value maps and draw no bin colours.
   *
   * Each wafer's dies are judged by that wafer's OWN pass bins. Hard bins that
   * pass on one wafer and fail on another are recorded in `lotMixedPassBins` for
   * the `pass-bins-mixed` warning — one colour cannot be right for both.
   */
  /** The reader's colour preferences, for the charts the gallery opens (Insights, My charts, a selection's plots). */
  function readerColors(): ReaderColors {
    return { dataColors: drawColors(), reverseValueScheme: sharedOpts.reverseValueScheme, greyscaleValues: sharedOpts.greyscaleValues, onEditBinColor: options.onEditBinColor };
  }
  let lotMixedPassBins: number[] = [];
  function lotBinColors(): BinColors {
    // The same rule binColorsForMaps gives a host, so the colours a host reads
    // for its own surfaces are the ones these cards draw.
    const { colors, mixedHardBins } = resolveBinColorsForMaps(
      activeItems().filter((it): it is WaferMapDisplayItem => it != null),
      { dataColors: drawColors(), useDefinedBinColors: sharedOpts.useDefinedBinColors });
    lotMixedPassBins = mixedHardBins;
    return colors;
  }

  /** The dies every card on screen holds, positioned or not; the population the shared layout is built over. */
  function shownDies(): Die[] {
    return currentItems.filter(it => it != null).flatMap(it => it.dies);
  }

  /** The one compact layout for the wafers shown, or undefined when compact is off. Built over
   *  all of them so the cards share a grid; per-wafer layouts would make them disagree. */
  function lotCompactMap(): CompactMap | undefined {
    return sharedOpts.compact ? buildCompactMap(shownDies()) : undefined;
  }

  const compactMapsEqual = (a: CompactMap, b: CompactMap): boolean =>
    arrayEqual(a.columns, b.columns) && arrayEqual(a.rows, b.rows);

  /** Push the shared layout to every live card, on every change to the item set. */
  function syncSharedCompactMap(): void {
    if (pushSharedOption('compactMap', lotCompactMap(), compactMapsEqual)) refreshCardLayout();
  }

  /** Whether the compact layout applies to what is shown: the wafers together form a repeating
   *  layout, or repeat at the one reticle size every item supplies. */
  function compactOffered(): boolean {
    return compactLayoutOffered(shownDies(), currentItems.filter(it => it != null).map(it => it.reticleConfig));
  }

  /** Re-resolve the gallery-wide bin colours and push them to every live card —
   *  on every change to the item set, same trigger points as the value range. */
  function syncSharedBinColors(): void {
    pushSharedOption('binColors', lotBinColors(), binColorsEqual);
    // lotBinColors() just re-derived which bins are mixed-pass across the loaded
    // wafers; the warning must follow it, not wait for an unrelated refresh.
    // Only ever reached from a frame callback, after the warning UI exists.
    refreshGalleryWarnings();
  }

  const galleryOverlayRows = (): CheckMenuRow[] => overlayMenuRows(
      sharedOpts,
      hasReticleInItems,
      {
        functionalActive: activeTestIsFunctional(),
        hasLimits: activeTestHasLimits() && !activeTestIsFunctional(),
        hasRecorded: activeTestHasRecordedStatus() && !activeTestIsFunctional(),
        binMode: (sharedOpts.plotMode ?? 'hardBin') === 'hardBin'
              || (sharedOpts.plotMode ?? 'hardBin') === 'softBin',
      },
      patch => updateShared(patch),
      { on: !!sharedOpts.compact, offered: compactOffered(), onChange: on => updateShared({ compact: on }),
        onDiagnostics: () => openCompactDiagnostics(shownDies(), currentItems.filter(it => it != null).map(it => it.reticleConfig), { anchor: container, onSaveText: exportHooks.onSaveText }) },
    );

  const galleryLegendRows = (): CheckMenuRow[] => legendStyleRows(
    () => ({ plotMode: sharedOpts.plotMode, legendPosition: currentLegendStyle }),
    (v) => {
      currentLegendStyle = v;
      for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions({ legendPosition: currentLegendStyle });
    },
    {
      get: () => perCardLegend,
      set: (v) => { perCardLegend = v; applyPerCardLegend(); },
      blockedReason: perCardLegendBlockedReason },
  );

  const AGGR_METHOD_ITEMS: Array<{ value: string; label: string }> = [
    { value: 'mean',   label: 'Mean' },
    { value: 'median', label: 'Median' },
    { value: 'stddev', label: 'Std Dev' },
    { value: 'min',    label: 'Min' },
    { value: 'max',    label: 'Max' },
    { value: 'count',  label: 'Count' },
  ];

  const btnAggrMethod = makeDropdown(
    'aggr', 'Aggregation method',
    () => AGGR_METHOD_ITEMS,
    () => sharedOpts.aggregationMethod ?? 'mean',
    v => updateShared({ aggregationMethod: v }),
  );
  setHint(btnAggrMethod, 'Choose how stacked wafer values are combined');
  function syncAggrMethodBtn(): void {
    const isStackedValues = sharedOpts.plotMode === 'stackedValues';
    btnAggrMethod.style.display = isStackedValues ? '' : 'none';
  }
  syncAggrMethodBtn();

  const { btn: btnLogScale, sync: syncLogScaleBtn } = makeLogScaleBtn(
    tbHelpers,
    () => ({ ...sharedOpts, functionalActive: activeTestIsFunctional() }),
    patch => updateShared(patch),
  );
  syncLogScaleBtn();

  // Colour bar range (spec limits ↔ data extents) — value mode only, when the active test has limits
  // and we are not colouring by spec pass/fail (where the bar is irrelevant). Mirrors single-map.
  const btnColorbarRange = makeBtn('specRange', 'Colour bar range: test limits', () => {
    const next = sharedOpts.colorbarRangeMode === 'data' ? 'spec' : 'data';
    updateShared({ colorbarRangeMode: next });
  });
  function syncColorbarRangeBtn(): void {
    // No colorbar exists under a solid pass/fail display or a functional active test.
    const visible = (sharedOpts.plotMode ?? 'hardBin') === 'value' && activeTestHasLimits() &&
      requestedPassFailDisplay(sharedOpts) === 'off' && !activeTestIsFunctional();
    btnColorbarRange.style.display = visible ? '' : 'none';
    const isSpec = (sharedOpts.colorbarRangeMode ?? 'spec') === 'spec';
    setActive(btnColorbarRange, isSpec);
    btnColorbarRange.ariaLabel = isSpec
      ? 'Colour bar range: test limits (click for data range)'
      : 'Colour bar range: data range (click for test limits)';
  }
  syncColorbarRangeBtn();


  /** Shows the lot's tools zone while one of its controls shows (set once the zone exists); hidden while Insights is open. */
  let lotToolsHidden = false;
  let syncLotTools: () => void = () => {};
  // Select the same dies on every wafer — a mode, switched on in the View menu (Selection) and shown in the row only
  // while it is on, with how much is selected, as the way to clear it and then to turn it off; see `selectAcrossWafers`.
  const btnSelectAcross = container.ownerDocument.createElement('button');
  btnSelectAcross.type = 'button';
  btnSelectAcross.dataset.wmapSelectAcross = '1';
  Object.assign(btnSelectAcross.style, {
    display: 'none', border: 'none', background: CLR.bgActive, color: CLR.iconActive, borderRadius: RADIUS.control,
    padding: `${SPACE.xs} ${SPACE.md}`, fontSize: FONT.body, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: '0',
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(btnSelectAcross, 'bare');
  wireTooltip(btnSelectAcross, () => (acrossKeys.size > 0 ? 'Clear the selected dies' : 'Stop selecting the same dies on every wafer'));
  btnSelectAcross.addEventListener('click', () => {
    // With a selection showing, a click clears it (and stays on); another click turns the mode off.
    if (selectAcrossWafers && acrossKeys.size > 0) clearAllCardSelections();
    else setSelectAcrossWafers(false);
  });
  function syncSelectAcrossBtn(): void {
    const n = selectAcrossWafers ? acrossKeys.size : 0;
    btnSelectAcross.style.display = selectAcrossWafers ? '' : 'none';
    btnSelectAcross.textContent = n > 0
      ? `Same dies on all wafers: ${n > 99 ? '99+' : n} ✕`
      : 'Same dies on all wafers ✕';
    btnSelectAcross.ariaLabel = n > 0
      ? `Select the same dies on every wafer: on, ${n.toLocaleString()} die position${n === 1 ? '' : 's'} selected (click to clear the selection)`
      : 'Select the same dies on every wafer: on (click to turn off)';
    btnSelectAcross.setAttribute('aria-pressed', String(selectAcrossWafers));
    syncLotTools();
  }

  // How many wafers are picked (Ctrl/Cmd+click a card header), and the way to clear them.
  const btnPicked = container.ownerDocument.createElement('button');
  btnPicked.type = 'button';
  btnPicked.dataset.wmapPickedWafers = '1';
  Object.assign(btnPicked.style, {
    display: 'none', border: 'none', background: CLR.bgActive, color: CLR.iconActive, borderRadius: RADIUS.control,
    padding: `${SPACE.xs} ${SPACE.md}`, fontSize: FONT.body, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: '0',
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(btnPicked, 'bare');
  wireTooltip(btnPicked, 'Clear the picked wafers');
  btnPicked.addEventListener('click', clearPickedCards);

  /** How many columns the Columns control offers: 1 up to the cards on show (at most 5), and the current count if it is more. */
  const columnChoices = (): number[] => {
    const shown = currentItems.filter(it => it != null && !hiddenItems.has(it)).length;
    const most = Math.min(5, Math.max(1, shown));
    const choices = Array.from({ length: most }, (_, k) => k + 1);
    if (currentColumns != null && !choices.includes(currentColumns)) choices.push(currentColumns);
    return choices;
  };
  // The choices share one line (a group row) rather than taking a row each.
  const galleryColumnRows = (): CheckMenuRow[] => [{ group: [
    { label: 'Columns: Auto', text: 'Auto', active: currentColumns == null, onClick: () => setColumnsState(undefined) },
    // No more columns than there are cards to put in them: a fifth column of three maps is only a smaller map. A count
    // set some other way (the `columns` option, a saved choice) stays in the list so the menu can show it.
    ...columnChoices().map(n => ({
      label: `${n} column${n === 1 ? '' : 's'}`, text: String(n), active: currentColumns === n, onClick: () => setColumnsState(n),
    })),
  ] }];
  // View ▾: how the maps are drawn apart from their colours, and how many to a row (chromeRow.ts).
  const galleryViewChanged = (): boolean => anyOverlayActive(sharedOpts) || isReoriented(sharedOpts);
  const btnView = makeViewBtn(tbHelpers, [
    { title: 'Overlays', rows: galleryOverlayRows },
    { title: 'Legend', rows: galleryLegendRows },
    { title: 'Orientation', rows: () => orientationRows(() => sharedOpts, patch => updateShared(patch)) },
    { title: 'Columns', rows: galleryColumnRows },
    { title: 'Selection', rows: () => [{
      label: 'Select the same dies on every wafer', active: selectAcrossWafers,
      onClick: () => setSelectAcrossWafers(!selectAcrossWafers),
    }] },
  ], galleryViewChanged, 'Change overlays, legends, columns and selection');
  labelChromeButton(btnView, 'View', { menu: true });
  btnView.style.order = '8';
  const syncLegendStyleBtn = (): void => setActive(btnView, galleryViewChanged());

  // Grid-view-specific controls (mode, palette, overlays, columns, download,
  // etc.) — wrapped so they can be hidden as a group while the Insights tab
  // is open, since none of them apply to (or, for download, would silently
  // capture the wrong thing from) the chart suite. Summary/Insights/Help
  // below stay unwrapped directly in barEl since those apply to both views.
  const galleryViewControlsEl = container.ownerDocument.createElement('div');
  Object.assign(galleryViewControlsEl.style, { display: 'inline-flex', alignItems: 'center', gap: '0' });
  barEl.appendChild(galleryViewControlsEl);

  galleryViewControlsEl.appendChild(btnMode);
  // With Insights, the button sits just after Maps | Insights (placed with the switch below), in reach in both views.
  galleryViewControlsEl.appendChild(btnAggrMethod);
  galleryViewControlsEl.appendChild(btnLogScale);
  galleryViewControlsEl.appendChild(btnColorbarRange);
  // The lot's own map tools: select the same dies on every wafer, and the picked-wafers count. With the identity's
  // zone's neighbours, before the colour controls, as a single map's tools are.
  const lotToolsEl = container.ownerDocument.createElement('div');
  Object.assign(lotToolsEl.style, { display: 'flex', alignItems: 'center', gap: '2px', order: '4', flexShrink: '0' } as Partial<CSSStyleDeclaration>);
  lotToolsEl.append(btnSelectAcross, btnPicked);
  // Both controls show only while they have something to say, so the zone (and its dividers) goes with them.
  syncLotTools = (): void => {
    const any = btnSelectAcross.style.display !== 'none' || btnPicked.style.display !== 'none';
    lotToolsEl.style.display = any && !lotToolsHidden ? 'flex' : 'none';
    if (lotToolsEl.parentElement) syncChromeSeparators(lotToolsEl.parentElement);
  };
  syncSelectAcrossBtn();

  // Warning indicator — one per gallery, not one per card. The same geometry
  // advisory legitimately fires on every wafer of a lot; twenty identical
  // badges would bury the one that differs, so collectWarnings de-duplicates
  // and the lot bar states each distinct problem once.
  let btnWarnings: HTMLButtonElement | null = null;
  let btnWarningsSep: HTMLDivElement | null = null;
  let currentWarnings: WaferWarning[] = [];
  let warningsNotified = false;

  function refreshGalleryWarnings(): void {
    const next = collectWarnings({
      lotStatsSummary: lotStats(),
      // Per-item geometry advisories live on the items themselves — each card is
      // a built WaferMapResult, so `warnings` is already on it.
      // Test-def collisions are a property of the POPULATION, not of any one
      // wafer, so they have no per-item `warnings` array to live on — they join
      // here, and collectWarnings de-duplicates and severity-orders them with
      // the geometry advisories exactly as it does everything else.
      result: { warnings: [
        ...activeItems().flatMap(it => it?.warnings ?? []),
        ...mergedTestDefs().warnings,
      ] },
      // Stated once for the whole gallery, from the same assignment every card draws.
      extra: [
        sharedOpts.binColors && binColorWarning(sharedOpts.binColors, sharedOpts.plotMode),
        mixedPassBinsWarning(lotMixedPassBins),
        mixedRingCountWarning(itemRingCounts()),
      ].filter((w): w is WaferWarning => !!w) });
    const changed = next.length !== currentWarnings.length
      || next.some((w, i) => w.code !== currentWarnings[i]?.code || w.message !== currentWarnings[i]?.message);
    currentWarnings = next;
    if (changed || !warningsNotified) {
      warningsNotified = true;
      options.warnings?.onWarning?.(next);
    }
    syncWarningButton();
  }

  function syncWarningButton(): void {
    if (!btnWarnings || !btnWarningsSep) return;
    const count = currentWarnings.length;
    const show  = count > 0;
    btnWarnings.style.display    = show ? 'flex' : 'none';
    btnWarningsSep.style.display = show ? '' : 'none';
    syncSeparators(barEl);
    syncToolbarVisible(barEl, 'inline-flex');
    chromeFit?.refit();
    if (!show) return;
    const worst = severityOf(currentWarnings[0]);
    const label = `${count} data ${count === 1 ? 'warning' : 'warnings'}`;
    btnWarnings.style.color = worst === 'error' ? CLR.errText : CLR.warnText;
    btnWarnings.ariaLabel = worst === 'error'
      ? `${label} — some wafers may be positionally wrong`
      : label;
  }

  if (options.warnings?.display ?? true) {
    btnWarningsSep = makeSep();
    btnWarnings = makeBtn('warning', 'Data warnings', () => {
      const existing = getOpenMenu();
      closeOpenMenu(new MouseEvent('click'));
      if (existing) return;
      const menu = buildWarningsMenuEl(
        btnWarnings!.getBoundingClientRect(), currentWarnings,
        btnWarnings!.ownerDocument.defaultView ?? window,
      );
      menuLayerFor(container).appendChild(menu);
      setOpenMenu(menu);
      wireMenuA11y(menu, btnWarnings!, () => closeOpenMenu(new MouseEvent('click')));
    });
    markMenuTrigger(btnWarnings, false);
    // Before Summary, in the page actions: a fact about the whole lot, as the panel is.
    btnWarnings.style.order = '9';
  }
  refreshGalleryWarnings();

  // Help button — opens the end-user guide in a non-modal window (opt-in).
  // The button's click handler and the controller's own `openUserGuide()`
  // (below) both call this same function — a host can trigger the guide
  // programmatically (e.g. from its own combined help menu) whether or not
  // `showHelpButton` ever rendered a wmap toolbar button at all.
  function openGuideWindow(section?: string): void {
    import('./userGuideHtml.js').then(m => openUserGuideWindow(
      { buildWaferMap, renderWaferMap, renderWaferGallery, analyzeWaferMap },
      m.USER_GUIDE_HTML,
      userGuideExtension,
      container,
      section,
    ));
  }
  // A card's "How to read this" link opens this renderer's guide (its host's extension) while it is mounted.
  const unregisterGuideOpener = registerGuideOpener(section => openGuideWindow(section));
  // Help is a window action, not a lot tool: a small group of its own at the row's trailing edge, after Filter…, as Expand and
  // Help are on a single map, so it does not move between the maps and Insights.
  let windowGroupEl: HTMLDivElement | null = null;
  if (showHelpButton) {
    windowGroupEl = container.ownerDocument.createElement('div');
    windowGroupEl.dataset.wmapToolbar = 'window';
    // No box of its own: the chrome row is the surface.
    Object.assign(windowGroupEl.style, {
      order: '17', flexShrink: '0', display: 'flex', alignItems: 'center', borderRadius: RADIUS.control } as Partial<CSSStyleDeclaration>);
    windowGroupEl.appendChild(makeBtn('help', 'User guide', () => openGuideWindow()));
  }

  // ── Bin legend strip ───────────────────────────────────────────────────────

  // Two independent pieces of content stack as separate lines (metadata, then
  // bin swatches) rather than sharing one wrapped flex row — metadata summaries
  // can themselves be long (several distinct-value lists), and mixing them with
  // bin swatches in one wrap made the whole strip read as a single jumbled line.
  // The metadata pill — lot identity, on the same row as the toolbar.
  //
  // It used to be the first line inside `legendEl`, on its own row below the
  // toolbar. That row was 14px of content in a ~46px strip while the toolbar
  // beside it stood 36px tall with the whole left half of its row empty, so the
  // two together spent two rows saying what fits in one. Measured on the docs
  // gallery the identity content is ~297px and the toolbar ~330px: they share a
  // 700px viewport comfortably, and the pill carries the strip's existing
  // "+N more" collapsing, so it shrinks to whatever width is left rather than
  // forcing the row to wrap.
  const metaPillEl = container.ownerDocument.createElement('div');
  metaPillEl.dataset.wmapGalleryMeta = '1';
  Object.assign(metaPillEl.style, {
    // flex:1 with minWidth:0 — takes the space the toolbar does not need, and
    // is the element that gives way when the row runs short. minWidth:0 is what
    // lets it shrink below its content at all (a flex item's automatic minimum
    // size is its content, which would otherwise push the toolbar off-row).
    flex:          '1',
    minWidth:      '0',
    overflow:      'hidden',
    display:       'flex',
    alignItems:    'center',
    // Borderless — identity is text on the page, not a control surface. This
    // also matches renderWaferMap's identity header, which has never had a
    // border, so the two views state the same thing the same way instead of
    // one of them wrapping it in a box. The toolbar beside it keeps its border
    // because it IS a control surface.
    //
    // Horizontal padding is kept (not zeroed to the gutter) so the text lines
    // up with the bordered bin strip directly below, whose own content is inset
    // by its border plus the same padding — a 1px difference, where aligning to
    // the gutter instead would leave a visible 13px step between two lines of
    // header text.
    padding: `${SPACE.sm} ${SPACE.lg}`,
    // `sub`, not `body` — one tier up, and the size the chips actually render
    // at since `buildMetadataStripRow` sets no size of its own and inherits
    // from here. This is the view's primary identity (which lot, which product,
    // which split), read at a glance, and it was a tier BELOW the wafer labels
    // on the cards beneath it. It now matches renderWaferMap's identity label,
    // so the same fact is the same size in both views.
    fontSize:      FONT.sub,
    lineHeight:    LEADING.none,
    boxSizing:     'border-box' } as Partial<CSSStyleDeclaration>);

  // One row: identity pill (flexible) then toolbar (fixed). The toolbar has
  // priority — it never shrinks, because every control in it must stay hittable
  // at any width, whereas the identity text degrades gracefully to "+N more".
  const chromeRowEl = container.ownerDocument.createElement('div');
  Object.assign(chromeRowEl.style, {
    // The map area's own background, the same rule renderWaferMap's chrome row
    // uses. Left transparent this inherited the host page, which is identical
    // here (both slate) but diverges on a host whose page is white — the two
    // views would then sit on different grounds for no reason anyone could see
    // in this repo's own demos.
    background: CLR.canvasBg,
    display: 'flex',
    // `stretch`, not `center`: two bordered surfaces sitting side by side on one
    // row read as mismatched unless their boxes are the same height, and with
    // `center` the pill took its content height (27px) against the toolbar's
    // 36px. Stretch makes the pill adopt the row's height — derived from the
    // toolbar rather than hardcoded, so it still matches if the toolbar's own
    // padding or icon size ever changes, or if it wraps to a second line. The
    // pill centres its own text inside that taller box (`alignItems: center` on
    // the pill itself), so the identity still sits on the toolbar's midline.
    alignItems: 'stretch',
    gap: SPACE.lg,
    // Padding, not margin — see renderWaferMap's chrome row: the row paints a
    // background, and a margin would fall outside it.
    paddingBottom: SPACE.lg, minWidth: '0' } as Partial<CSSStyleDeclaration>);

  const legendEl = container.ownerDocument.createElement('div');
  // Stable hook for tests/tooling — same convention as barEl's
  // data-wmap-toolbar, added when this element stopped being container's
  // direct, position-fixed child (it moved inside stickyHeaderEl below), which
  // broke every `container.children[1]` lookup that assumed it.
  legendEl.dataset.wmapGalleryLegend = '1';
  Object.assign(legendEl.style, {
    display:       'flex',
    flexDirection: 'column',
    gap: SPACE.sm,
    background:    CLR.menuBg,
    border:        `1px solid ${CLR.menuBorder}`,
    borderRadius:  RADIUS.container,
    padding: `${SPACE.sm} ${SPACE.lg}`,
    marginBottom: SPACE.lg,
    boxShadow:     SHADOW.panel,
    fontSize:      FONT.body,
    lineHeight:    LEADING.none,
    boxSizing:     'border-box',
    width:         '100%',
    minWidth:      '0' });

  // ── Body row (grid + side drawer) ──────────────────────────────────────────

  const bodyEl = container.ownerDocument.createElement('div');
  Object.assign(bodyEl.style, {
    display:   'flex',
    flexDirection: 'row',
    // NO `gap` — deliberately. `gridEl` below carries `EDGE_GUTTER` on BOTH of
    // its horizontal sides, and the summary panel docks directly against one of
    // them, so a gap here would ADD to that padding and open a 24px trench
    // between the cards and the panel while every other edge in the view used
    // 12. Letting the grid's own padding do both jobs — gutter against the
    // window on its free side, separation from the panel on the docked side —
    // is what makes those two cases the same number without a rule that has to
    // know which side the panel is on, or whether it is open at all.
    alignItems: 'flex-start' });

  // ── Insights tab (opt-in) ────────────────────────────────────────────────────
  // Takes over the full body when active — swaps out the grid/summary panel
  // rather than sitting alongside them, since the chart suite wants the room.
  // A shared "Group by" control is computed from each item's wafer.metadata
  // (see stats/facets.ts).
  //
  // Built only when `insightsEnabled` — mirrors `renderWaferMap.ts`'s own
  // gating, so a gallery with the feature off (the default) doesn't pay for
  // the chart suite's DOM/closures or keep a hidden host in the container.
  let insightsTab: InsightsTabHandle | null = null;
  let insightsEl: HTMLElement | null = null;
  /** In flight or resolved — so a double-click can't build two tabs. */
  let insightsLoad: Promise<InsightsTabHandle | null> | null = null;

  /** Load the chart suite and build the tab, once. Resolves to null when
   *  Insights is not enabled, so callers need no separate guard. */
  function ensureInsightsTab(): Promise<InsightsTabHandle | null> {
    if (!insightsEnabled) return Promise.resolve(null);
    if (insightsTab) return Promise.resolve(insightsTab);
    insightsLoad ??= Promise.all([import('./insightsTab.js'), ensurePageFilter()]).then(([{ createInsightsTab }, sharedFilter]) => {
      insightsTab = createInsightsTab({
      pageFilter: sharedFilter, showFilterButton: false,
      // The charts' axis settings are preferences: start from them, and report a reader's change.
      initialAxisPrefs: axisPrefsFromOptions(sharedOpts),
      onAxisPrefsChange: (prefs) => {
        sharedOpts = { ...sharedOpts, ...optionsFromAxisPrefs(prefs) };
        const changed = [...CHART_PREF_KEYS] as (keyof WaferViewOptions)[];
        options.onViewOptionsChange?.(toPublicViewOptions(sharedOpts), changed, classifyChanged(changed));
      },
      attributes: options.attributes,
      getItems: () => originalItems,
      getLotStats: () => currentLotStats,
      getSynthesisSummary: () => lotStats(),
      getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors,
      getRingCount: () => requireRingCount({ ringCount: lotRingCount() }, 'the Insights tab'),
      defaultView: options.insights?.defaultView,
      plotStore, onPickPlotsFile: options.insights?.onPickPlotsFile, report: options.insights?.report,
      showPatMap: () => {
        setInsightsOpen(false);
        updateShared({ plotMode: 'metadata', activeTest: undefined, activeMetadataKey: PAT_MODE_KEY, passFailDisplay: 'off' });
      },
      // A Worth a look card's Show on map: back to the cards, showing the item as its row in the Summary panel does, with
      // the panel open so the row is seen beside them.
      showOnMap: (target, item) => {
        setInsightsOpen(false);
        const lead = item?.chips[0];
        if (target.kind === 'test' && lead?.target.kind === 'test' && lead.waferIndices?.length) {
          // A test that differs between groups: its values, with the group's wafers outlined, as its panel row shows it.
          rememberViewBeforeFinding();
          clearLotFindingHighlight();
          applyLotSelection({ key: `testgroup:${lead.target.testNumber}:${lead.waferIndices.join(',')}`, label: lead.label, test: lead.target.testNumber, waferIndices: lead.waferIndices });
        } else if (target.kind === 'test') {
          rememberViewBeforeFinding();
          clearLotFindingHighlight();
          applyLotTestHighlight(target.testNumber);
        } else if (target.kind === 'finding') {
          const lotNow = lotStats();
          const finding = lotNow ? synthesisSource(lotNow).findings.find(f => f.id === target.id) : undefined;
          if (finding) {
            if (activeLotFindingId !== finding.id) { rememberViewBeforeFinding(); applyLotFindingHighlight(finding); }
          }
        } else if (target.kind === 'group' && target.waferIndices?.length) {
          // A group's wafers, outlined, as its row in the panel does.
          rememberViewBeforeFinding();
          clearLotFindingHighlight();
          // The key its panel row has (one per item: a group's yield and its ring pass rate outline the same wafers).
          applyLotSelection({ key: `${item ? synthesisKey(item) : `group:${target.field}`}:${target.waferIndices.join(',')}`, label: target.field, waferIndices: target.waferIndices });
        }
        setLotSummaryOpen(true);
        renderGallerySummaryPanel();
      },
      // Never. The bar stays visible in Insights and carries Help whenever the
      // host asked for it, so the tab row has nothing to fall back for. The
      // condition here was inverted — it passed the guide through precisely
      // when `showHelpButton` was FALSE, so a host that had switched Help off
      // (tsmap does) got an unwanted Help button the moment Insights opened.
      onOpenGuide: undefined,
      // The gallery's own legend strip (rebuildLegend/legendEl) already shows
      // this metadata, via the same `buildMetadataStripRow` this tab's own
      // strip would use, and stays mounted above the grid/Insights body in
      // both views — this tab's own strip would just be a second, redundant
      // copy of identical content.
      showMetadataStrip: false,
      onSaveImage: exportHooks.onSaveImage,
      onSaveText: exportHooks.onSaveText,
      ownerDocument: container.ownerDocument,
      // Opens one wafer's full map in a modal, from a chart panel bar/row
      // click (yield's leaf rows, boxplot's leaf rows). Reuses
      // `buildDetachedController` (the same per-item render used for a card
      // detached into its own window) rather than a third way to turn a
      // `WaferMapDisplayItem` into a live map, and `openModal` (the same
      // primitive `openChartExpandModal` already uses for chart panels) for
      // the shell — no new overlay mechanism, just composing two that
      // already exist.
      // `testNumber` (from a boxplot leaf-row click) opens the map straight
      // into value mode on that same test, instead of always landing on
      // whatever plot mode the gallery currently shares — see
      // `buildDetachedController`'s own doc comment.
      // A die row in a table: back to the grid, with that die ringed on its card.
      // A die row in a table: its wafer, on the test whose column was clicked, with the die ringed.
      locateDie: (die, waferIndex, testNumber) => {
        const item = waferIndex === undefined ? null : activeItems()[waferIndex];
        if (!item) return;
        openWaferWindow(waferIndex!, `Wafer ${item.label ?? waferIndex! + 1}`, testNumber)?.locateDie(die);
      },
      openWafer: (waferIndex, title, testNumber, view) => { openWaferWindow(waferIndex, title, testNumber, view); } });
      insightsEl = insightsTab.el;
      // Hidden on arrival; setInsightsOpen reveals it once the load resolves.
      insightsEl.style.display = 'none';
      markRoot(insightsEl);
      container.appendChild(insightsEl);
      return insightsTab;
    });
    return insightsLoad;
  }

  // Whether the Insights tab is currently showing — read by `rebuildLegend()`
  // so the shared metadata strip (`legendEl`) stays mounted in the same place
  // across both views instead of being a second, independent strip inside
  // Insights; only the bin-legend row (meaningless once the grid of cards is
  // replaced by the chart suite) is dropped when Insights is open.
  let insightsOpen = false;
  // The step the chrome row was at when Insights opened, held while it is open so the buttons keep the width they had.
  let chromeHeldStep: number | null = null;
  let viewSwitch: ViewSwitch | null = null;

  function setInsightsOpen(open: boolean): void {
    if (!insightsEnabled) return;
    insightsOpen = open;
    viewSwitch?.setInsightsOpen(open);
    // Chrome first, synchronously, so the view responds to the click while the
    // chart suite is still being fetched; only revealing the tab has to wait.
    if (insightsEl) insightsEl.style.display = open ? 'flex' : 'none';
    bodyEl.style.display = open ? 'none' : 'flex';
    // Insights states the filter in its own band; the Filter button stays where it is.
    if (filterBand) filterBand.el.style.display = pageFilter?.get() && !open ? '' : 'none';
    galleryViewControlsEl.style.display = open ? 'none' : 'inline-flex';
    lotToolsHidden = open;
    syncLotTools();
    btnView.style.display = open ? 'none' : 'flex';
    if (!open) modeButtonName?.refit();
    syncSeparators(barEl);
    syncToolbarVisible(barEl, 'inline-flex');
    // The bar STAYS while Insights is showing, holding the Insights toggle and
    // Help once the grid-specific controls above have gone.
    //
    // Hiding it did reclaim real space here — unlike `renderWaferMap`, whose
    // Insights view reserves the toolbar's band whether or not a toolbar is in
    // it, so hiding there saved nothing at all. Measured on the docs gallery,
    // hiding this bar lifts the content by 58px. That is a genuine cost, and it
    // buys back a worse problem: with the bar gone the toggle did not merely
    // move, it CHANGED — from an icon button on the right of the bar into a
    // "‹ Gallery" text tab at the far left of the chart suite. The one control
    // a lost user reaches for swapped shape, position and side at the moment
    // they needed it, and the identity strip jumped 58px up at the same time,
    // so nothing on screen stayed still to anchor the change.
    //
    // 46px of a scrolling chart page is a smaller price than that, and it is
    // the same 46px the grid view already pays, so neither view is the odd one.
    //
    // 'inline-flex', matching how barEl was created — not 'flex'. The bar is a
    // shrink-to-fit pill; restoring it as a block-level flex container stretched
    // it to the full gallery width, so closing Insights left a full-width
    // bordered box where a compact toolbar had been.
    barEl.style.display = 'flex';
    refreshLotSummaryButton();
    chromeHeldStep = open ? (chromeFit?.step() ?? 0) : null;
    chromeFit?.refit();
    rebuildLegend();
    if (!open) return;
    void ensureInsightsTab().then(tab => {
      // Re-read rather than captured: the user can toggle back to the grid
      // while the chunk is downloading.
      if (!tab || !insightsOpen) return;
      tab.el.style.display = 'flex';
      tab.render();
    });
  }

  // Analysis-first mount: see InsightsOptions.defaultOpen. Deferred to a
  // microtask so the rest of this render finishes first — setInsightsOpen
  // touches chrome that is still being constructed above.
  if (insightsEnabled && options.insights?.defaultOpen) queueMicrotask(() => setInsightsOpen(true));

  // ── Grid container ─────────────────────────────────────────────────────────

  const TARGET_DIE_PX = 6;   // smallest die, in CSS px, a card is sized for: readable, and wide enough to aim a pointer at
  const COMPACT_CELL_PX = 4; // smallest cell of the compact layout, which has far fewer cells than the wafer it replaces
  const MIN_CARD_PX   = 240; // absolute floor
  // Bounds for the card size cap. The cap is derived from die pitch rather than fixed, because a single
  // number can't serve both ends of the DPW range: 480px keeps an ordinary
  // wafer compact instead of monopolising a wide screen, but at high DPW it
  // silently starves the TARGET_DIE_PX readability target (a 3mm pitch / ~7.8k
  // DPW wafer needs 692px for 6px dies). So the cap
  // grows with density up to the ceiling, then dies shrink rather than the card
  // growing without bound — past this point the map is a density overview and
  // reading individual dies is the expand/zoom view's job.
  const CARD_CAP_FLOOR_PX   = 480;
  const CARD_CAP_CEILING_PX = 720;
  // A card at the bare MIN floor is legible but cramped. When the container is
  // wide enough, auto packs more columns rather than inflating a few cards past
  // this comfortable width — using the available width instead of wasting it.
  const COMFORTABLE_CARD_FACTOR = 1.25;

  // Derived per-density in refreshCardSizeCap().
  let currentMaxCardPx = CARD_CAP_FLOOR_PX;

  /**
   * Card width (px) at which each die renders at TARGET_DIE_PX, before any
   * clamping — the single source of truth for both the readability floor
   * (computeMinCardPx) and the density-derived cap (refreshCardSizeCap).
   * Returns null when no item has die data to measure.
   *
   * Measures the *densest* wafer, not the first one carrying dies: every card
   * is sized alike, so sizing off an arbitrary item would silently starve a
   * finer-pitch wafer elsewhere in the lot. Lots are usually uniform, but
   * "usually" is not something the library can lean on.
   */
  function cardPxForTargetDieSize(its: (WaferMapDisplayItem | null)[]): number | null {
    // card chrome: cardPadding on each side + bin legend reserve + 2px border
    const chrome = cardPadding * 2 + 110 + 2;
    // The compact layout is far smaller than the wafer it replaces, so its cards need only the
    // width its own cells call for: every wafer shares the one grid, so one answer serves all.
    const compact = compactScreenCells();
    if (compact) return Math.ceil(compact.across * COMPACT_CELL_PX + chrome);
    let needed: number | null = null;
    for (const it of its) {
      if (it == null || !it.dies?.length) continue;
      const diePitchMm = it.dies[0].width;
      if (!(diePitchMm > 0)) continue; // nothing to measure against — never divide by zero
      const minCanvasPx = it.wafer.radius * 2 * (TARGET_DIE_PX / diePitchMm);
      const px = Math.ceil(minCanvasPx + chrome);
      if (needed == null || px > needed) needed = px;
    }
    return needed;
  }

  // Compute the minimum card width (px) so that each die is at least TARGET_DIE_PX wide.
  function computeMinCardPx(its: (WaferMapDisplayItem | null)[]): number {
    const needed = cardPxForTargetDieSize(its);
    if (needed == null) return MIN_CARD_PX;
    return Math.min(currentMaxCardPx, Math.max(MIN_CARD_PX, needed));
  }

  /**
   * Widen the default cap toward what this item's die density needs. Grow-only,
   * mirroring currentMinCardPx: items arrive incrementally (factories resolve
   * one at a time), so the cap must settle on the densest wafer seen rather
   * than whatever resolved last.
   * Returns true when the cap changed, so callers can re-apply it to live cards.
   */
  function refreshCardSizeCap(its: (WaferMapDisplayItem | null)[]): boolean {
    const needed = cardPxForTargetDieSize(its);
    if (needed == null) return false;
    const next = Math.min(CARD_CAP_CEILING_PX, Math.max(CARD_CAP_FLOOR_PX, needed));
    if (next <= currentMaxCardPx) return false;
    currentMaxCardPx = next;
    return true;
  }

  /**
   * The compact layout as it appears on screen: cells across and down after rotation, with the
   * extra margin the XY indicator takes, and the width:height of one cell. Undefined while the
   * layout is off. The single place the gallery asks "how big is the content", for both the
   * width a card needs and the shape it takes.
   */
  function compactScreenCells(): { across: number; down: number; cellAspect: number } | undefined {
    const map = sharedOpts.compact ? sharedOpts.compactMap : undefined;
    const die = currentItems.find(it => it?.dies?.length)?.dies[0];
    if (!map || !die || map.columns.length === 0 || map.rows.length === 0 || !(die.width > 0) || !(die.height > 0)) return undefined;
    const turned = (sharedOpts.rotation ?? 0) % 180 !== 0;
    const margin = sharedOpts.showXYIndicator ? 2.5 : 0;
    return {
      across: (turned ? map.rows.length : map.columns.length) + margin,
      down:   (turned ? map.columns.length : map.rows.length) + margin,
      cellAspect: turned ? die.height / die.width : die.width / die.height,
    };
  }

  /**
   * Give a card the shape of what it shows. A wafer fills a square, so cards stay square (the
   * card's height includes its header, which the map region does not use). A compact layout is
   * as wide as it is wide: the card is as tall as its map needs, with no empty bands above and below.
   */
  function shapeCard(card: HTMLElement, wrapper: HTMLElement): void {
    const compact = compactScreenCells();
    if (!compact) {
      card.style.aspectRatio = '1';
      wrapper.style.flex = '1';
      wrapper.style.width = '';
      wrapper.style.aspectRatio = '';
      return;
    }
    card.style.aspectRatio = 'auto';
    wrapper.style.flex = 'none';
    wrapper.style.width = '100%';
    wrapper.style.aspectRatio = String((compact.across * compact.cellAspect) / compact.down);
  }

  /** Re-shape every card already in the grid. */
  function applyCardShape(): void {
    for (const wrapper of cardContainers) {
      if (wrapper?.parentElement) shapeCard(wrapper.parentElement, wrapper);
    }
  }

  /**
   * Size and shape the cards for what they show now. The size cap and minimum only ever grow (items
   * arrive one at a time), so a change of content (the compact layout on or off, a turn that swaps
   * its width and height) starts them over from what that content needs.
   */
  function refreshCardLayout(): void {
    currentMaxCardPx = CARD_CAP_FLOOR_PX;
    currentMinCardPx = MIN_CARD_PX;
    applyGridColumns(currentItems.map(it => it ?? null));
    applyCardSizeCap();
    applyCardShape();
  }

  /**
   * A card's max width/height as a CSS value — the single rule for whether the
   * density cap applies, read by both the cards and the grid tracks.
   *
   * The cap belongs to auto layout only, where the library chooses the column
   * count and the cap stops a few cards inflating across a wide screen. A column
   * count the user or host picked is an explicit instruction to divide the width
   * that many ways: capping it there left 2 columns at 480px each with the rest
   * of the row empty (0.21.1–0.30.0).
   *
   * Within auto layout the cap applies only while every card fits in one row
   * (`capApplies`). With more cards than columns, the columns fill the row: when
   * the width gained (the Summary panel closing, a wider window) is too little
   * for another column, the cards grow into it rather than leaving it empty. They
   * stay under twice the comfortable width, since one more column did not fit.
   */
  function cardMaxSize(): string {
    return capApplies() ? `${currentMaxCardPx}px` : 'none';
  }

  /** Whether the density cap bounds the cards: auto layout with every card in one row. */
  function capApplies(): boolean {
    return currentColumns == null && !fillRows;
  }
  /** Auto layout put more cards than columns, so its columns share the row. Set by `applyGridTemplate`. */
  let fillRows = false;

  /** Re-apply the current cap to every card already in the grid. */
  function applyCardSizeCap(): void {
    const max = cardMaxSize();
    for (const card of Array.from(gridEl.children) as HTMLElement[]) {
      if (!card.classList.contains('wmap-gallery-card')) continue; // skip factory placeholders
      card.style.maxWidth  = max;
      card.style.maxHeight = max;
    }
  }

  let currentMinCardPx = MIN_CARD_PX;
  let currentItemCount = 0;

  function applyGridColumns(its: (WaferMapDisplayItem | null)[]): void {
    // The size cap is derived from die density alone, so it is refreshed even
    // under a fixed column count (which only overrides the auto column maths
    // below) — and before computeMinCardPx, which clamps to the current cap.
    const capChanged = refreshCardSizeCap(its);
    if (capChanged) applyCardSizeCap();
    // Always written, fixed count or not: this is also the first call after
    // mount, and gating the fixed-count write on `capChanged` meant a
    // `columns` option was never applied — the grid kept its initial one track.
    if (currentColumns == null) {
      const newMin = computeMinCardPx(its);
      if (newMin > currentMinCardPx) currentMinCardPx = newMin;
    }
    applyGridTemplate();
  }

  function setColumnsState(cols: number | undefined): void {
    currentColumns = normalizeColumns(cols);
    applyCardSizeCap(); // switching between auto and fixed changes whether the cap applies
    applyGridTemplate();
  }

  /**
   * Keys 1 to 5 set that many columns and 0 sets Auto, the same choices as the Columns control. Only while the pointer is over this
   * gallery or focus is in it (no click needed first, and a second gallery on the page is left alone), and not in a text box, a menu
   * or a window, and not on the Insights tab, where columns do not apply. A key with Ctrl, Cmd, Alt or Shift is someone else's
   * (Ctrl + 0 resets a map's zoom).
   */
  const galleryReader = trackReader(container);
  const onColumnsKey = (e: KeyboardEvent): void => {
    const n = insightsOpen ? undefined : columnKeyChoice(e);
    if (n === undefined || !galleryReader.at(e) || keyBelongsToWindow(e, container.ownerDocument)) return;
    // The control offers no more columns than there are cards, and the keys follow it.
    if (n !== 0 && !columnChoices().includes(n)) return;
    e.preventDefault();
    setColumnsState(n === 0 ? undefined : n);
  };
  container.ownerDocument.addEventListener('keydown', onColumnsKey);

  // In auto layout, tracks are capped at the current card cap rather than `1fr`:
  // a `1fr` track always takes an equal share of the full container width, so a
  // card clamped by its own max-size sits at the left edge of an oversized track
  // and the leftover shows up as whitespace bands between columns. minmax(0, cap)
  // lets a track shrink below the cap when the container is narrow (grid grows
  // tracks equally until the space runs out) but never exceed it, so columns
  // stay adjacent and the grid packs left via justify-content: start.
  // A fixed column count, or auto layout with more cards than columns, lifts the
  // cap (see cardMaxSize), so its tracks share the full width and no card is
  // clamped inside one.
  function trackTemplate(cols: number): string {
    return `repeat(${cols}, minmax(0, ${capApplies() ? `${currentMaxCardPx}px` : '1fr'}))`;
  }

  /**
   * Write the grid template only when it actually changes. This runs from a
   * ResizeObserver on `gridEl` itself and rewrites that same element's
   * `grid-template-columns`, so an unconditional write re-invalidates the
   * observed element and the browser reports "ResizeObserver loop completed
   * with undelivered notifications" — changing the column count reflows the
   * rows, which changes `gridEl`'s height, which notifies again.
   */
  function setGridTemplate(value: string): void {
    if (gridEl.style.gridTemplateColumns !== value) gridEl.style.gridTemplateColumns = value;
  }

  function applyGridTemplate(): void {
    if (currentColumns != null) {
      setGridTemplate(trackTemplate(currentColumns));
      return;
    }
    const N = Math.max(1, currentItemCount);
    const gap = 12;
    const containerW = gridEl.clientWidth || 0;

    // Pack in as many columns as the container can hold at a *comfortable* card
    // size, falling back to the hard readability floor only when it cannot
    // manage even one column at that size.
    //
    // This used to enforce the hard floor first and treat "comfortable" as a
    // bonus pass that could only ADD columns. That maximised column count
    // subject to the hard floor, which by construction makes cards as small as
    // the floor allows — and produced a genuinely confusing result: widening
    // the window could SHRINK the cards. Measured on a 13-wafer lot, a 900px
    // window gave a 299px canvas (2 columns) and a 1171px window gave 285px
    // (3 columns), so 271px of extra width bought a smaller wafer.
    //
    // Integer column counts mean card width can never be strictly monotonic in
    // container width — crossing into another column always costs some size.
    // What can be guaranteed is the size never drops below `comfortablePx`,
    // which is the guarantee worth having, and it is a far better floor than
    // the bare readability minimum.
    const cardWidthAt = (c: number) => (containerW - gap * (c - 1)) / c;
    let cols = Math.max(1, Math.ceil(Math.sqrt(N)));
    if (containerW > 0) {
      const comfortablePx = Math.min(currentMaxCardPx, currentMinCardPx * COMFORTABLE_CARD_FACTOR);
      const largestColsAtLeast = (px: number): number => {
        let c = 0;
        while (c < N && cardWidthAt(c + 1) >= px) c++;
        return c;
      };
      // Comfortable if it fits at all; otherwise the most columns that still
      // clear the hard floor; otherwise a single column, which the card's own
      // max-size and the container's scrolling handle from there.
      cols = largestColsAtLeast(comfortablePx) || largestColsAtLeast(currentMinCardPx) || 1;
    }
    // Before layout (no width yet) the column count is a guess, not a measured fit: keep the cap.
    const fill = containerW > 0 && cols < N;
    if (fill !== fillRows) {
      fillRows = fill;
      applyCardSizeCap();
    }
    setGridTemplate(trackTemplate(cols));
  }

  const gridEl = container.ownerDocument.createElement('div');
  /** The cards' chrome palette: every card inherits the grid's `--wmap-*` variables, so one read serves a redraw. */
  const gridTheme = sharedCanvasTheme(gridEl);
  Object.assign(gridEl.style, {
    flex:                    '1 1 0',
    minWidth:                '0',
    display:                 'grid',
    gridTemplateColumns:     trackTemplate(1),
    gap: SPACE.xl,
    // Cards were flush against the window edge on both sides — `gap` spaces
    // them from EACH OTHER but says nothing about the container edge. Padding
    // here rather than a margin on the cards: a margin would add to `gap`
    // between neighbours (gap + two margins) while giving only one margin at
    // the outside, making the middle worse to fix the edge. `stickyHeaderEl`
    // is a sibling and stays full-bleed, so the bar still spans the width.
    paddingLeft: EDGE_GUTTER, paddingRight: EDGE_GUTTER,
    justifyContent:          'start',
    alignContent:            'start',
    // `isolation: isolate` — NOT decorative, load-bearing. Each card's own
    // toolbar (renderWaferMap.ts) sets an explicit `zIndex: Z_BASE` on an
    // element whose positioned ancestors (canvasWrap: position:relative, no
    // z-index) never establish a stacking context of their own — per the CSS
    // spec, position:relative WITHOUT an explicit z-index does not isolate
    // anything, so that Z_BASE value bubbles all the way up past gridEl,
    // bodyEl and container to compete as a PEER of stickyHeaderEl below, at
    // whatever the nearest real stacking-context root actually is. Without
    // this line, no zIndex on stickyHeaderEl can ever be simultaneously
    // "above a scrolled-under card" and "below that same bar's own popped-out
    // dropdown menu", because both the card's toolbar AND this bar's menu use
    // the identical Z_BASE value — there is no number that is both greater
    // and less than the same number. Isolating the grid contains every
    // card's Z_BASE locally, so it can no longer leak out and be compared
    // against anything outside gridEl at all.
    isolation:               'isolate' });

  // Build gallery summary panel.
  // Explicit placement: always visible persistent panel.
  // Auto-mount (lotStatsSummary or per-wafer findings, no placement): toggled via toolbar button.
  // defaultOpen: true starts the auto-mounted panel visible.
  {
    if (summaryPanelOpts?.placement) {
      const placement = summaryPanelOpts.placement;
      gallerySummaryPanelEl = createSummaryPanelEl(placement, EDGE_GUTTER, container.ownerDocument, onFindingMenu);
      gallerySummaryPanelEl.style.maxHeight = 'calc(100vh - 80px)';
      gallerySummaryPanelEl.style.position  = 'sticky';
      gallerySummaryPanelEl.style.top       = '8px';
      gallerySummaryPanelEl.style.display   = 'flex';
      gallerySummaryPanelEl.style.flexDirection = 'column';
    } else if (currentLotStats || lotStats() || hasAnyPerWaferFindings()) {
      const openOnMount = !!summaryPanelOpts?.defaultOpen;
      gallerySummaryPanelEl = createSummaryPanelEl('right', EDGE_GUTTER, container.ownerDocument, onFindingMenu);
      gallerySummaryPanelEl.style.maxHeight = 'calc(100vh - 80px)';
      gallerySummaryPanelEl.style.position  = 'sticky';
      gallerySummaryPanelEl.style.top       = '8px';
      gallerySummaryPanelEl.style.flexDirection = 'column';
      gallerySummaryPanelEl.style.display   = openOnMount ? 'flex' : 'none';
      renderGallerySummaryPanel();
    }
  }

  refreshLotSummaryButton();

  const placement = summaryPanelOpts?.placement ?? 'right';
  if (placement === 'left') {
    if (gallerySummaryPanelEl) bodyEl.appendChild(gallerySummaryPanelEl);
    bodyEl.appendChild(gridEl);
  } else {
    bodyEl.appendChild(gridEl);
    if (gallerySummaryPanelEl) bodyEl.appendChild(gallerySummaryPanelEl);
  }

  // Toolbar + legend stick to the top of whatever scrolls this gallery. Both
  // used to scroll away with the grid (position: static, the default) — on
  // any lot long enough to scroll, scrolling down lost the plot-mode control
  // and the bin legend at the exact moment there was more map on screen to
  // make sense of. Wrapped together, rather than each given its own `sticky`,
  // because the toolbar can wrap onto a second line at narrow widths and its
  // height isn't fixed — two independently-stickied siblings would need the
  // second one's `top` computed from the first's live height, which is
  // exactly the kind of thing that quietly breaks on the next toolbar change.
  // One wrapper has one height, whatever it is.
  //
  // `position: sticky` needs a scrolling ancestor to stick within, which this
  // component doesn't itself create (the gallery never sets overflow on
  // `container`) — it works because tsmap gives `#map-container`
  // `overflow-y: auto` when showing a gallery, and sticky finds that ancestor
  // regardless of which element owns the scrollbar.
  const stickyHeaderEl = container.ownerDocument.createElement('div');
  Object.assign(stickyHeaderEl.style, {
    position:   'sticky',
    top:        '0',
    // Column flex: the chrome row (identity pill + toolbar) above the bin
    // legend, both stretched to the full width.
    display:       'flex',
    flexDirection: 'column',
    // Gutter goes on this wrapper, not on `barEl`/`legendEl` themselves: both
    // are bordered, radiused surfaces (same card language as the wafer cards
    // below) and both were flush against the window while the cards under them
    // were inset by EDGE_GUTTER — the mismatch was plainly visible as soon as
    // the cards moved in. Padding the wrapper insets both in one place AND
    // keeps its own background (see `followBackdrop`) full-bleed, which is
    // what actually hides content scrolling underneath a sticky bar.
    paddingLeft:  EDGE_GUTTER,
    paddingRight: EDGE_GUTTER,
    // Top gutter too: this bar is the first thing in the view, so in a host
    // that gives the map area no padding of its own (tsmap's `#map-container`)
    // it butted straight against the host's own toolbar with nothing between
    // two bordered surfaces. Sticky sits at `top: 0`, so this padding is also
    // what keeps a 12px band of this element's own background above the bar
    // once content scrolls under it, rather than cards touching it directly.
    paddingTop:   EDGE_GUTTER,
    // A small EXPLICIT value, deliberately far below Z_BASE — this is not
    // "not high enough yet", raising it is the wrong move if this header ever
    // again looks buried. What actually keeps this above a scrolled-under
    // card is gridEl's `isolation: isolate` above, which contains every
    // card's own Z_BASE toolbar so it can never be compared against this
    // element at all. Once contained, ANY explicit z-index here beats gridEl
    // (unpositioned, stacks as a plain in-flow layer below anything with a
    // real z-index) — see the CSS stacking-context tiers in gridEl's comment.
    //
    // It must stay LOW: this bar's own dropdown menus (Plot mode, Colour
    // scheme, ...) render via `makeDropdown`/`buildCheckMenuEl`, which append
    // to `document.body` at `Z_BASE` — the exact tier gridEl now contains.
    // Using Z_BASE or Z_ABOVE here previously "fixed" cards floating over the
    // header by instead putting the header ABOVE its own popped-out menus,
    // obscuring them. That was the wrong fix for the right symptom: it raised
    // this element's tier instead of containing the one that was leaking.
    zIndex:     '1' } as Partial<CSSStyleDeclaration>);
  // The chrome row (chromeRow.ts): the lot and Maps | Insights; the lot's tools, Hard bin ▾, Colours ▾, View ▾ and
  // Filter…; warnings, Summary and Export ▾; Help. One surface, the same zones and order as a single map.
  styleChromeSurface(chromeRowEl);
  Object.assign(chromeRowEl.style, { marginBottom: SPACE.lg } as Partial<CSSStyleDeclaration>);
  // The lot's name and fields: as wide as they are, giving way to the controls (its trailing fields clip first) down
  // to the lot's own name, which `fitChromeRow` keeps whole.
  Object.assign(metaPillEl.style, { flex: '0 1 auto', order: '0', padding: `0 ${SPACE.xs}` } as Partial<CSSStyleDeclaration>);
  chromeRowEl.appendChild(metaPillEl);
  const chromeSpacerEl = container.ownerDocument.createElement('div');
  chromeSpacerEl.dataset.wmapChromeSpacer = '1';
  Object.assign(chromeSpacerEl.style, { flex: '1 1 0', minWidth: '0', order: '3' } as Partial<CSSStyleDeclaration>);
  chromeRowEl.appendChild(chromeSpacerEl);
  for (const order of [5, 11, 14, 16]) chromeRowEl.appendChild(chromeSeparator(container.ownerDocument, order));
  chromeRowEl.appendChild(lotToolsEl);
  // The plot-mode controls (Hard bin ▾ and its value-mode companions), plain inside the row's surface.
  Object.assign(barEl.style, {
    background: 'transparent', border: 'none', boxShadow: 'none', marginLeft: '0', order: '6', display: 'flex', gap: '2px',
  } as Partial<CSSStyleDeclaration>);
  chromeRowEl.appendChild(barEl);
  modeButtonName = wireModeButtonName(btnMode, () => chromeFit?.refit());
  syncModeButtonName();
  // Summary, Maps | Insights and Filter…: in the same place in both views (only the controls to their left come and go).
  if (insightsEnabled) {
    viewSwitch = createViewSwitch(container.ownerDocument, 'Maps', 'lot', open => setInsightsOpen(open));
    viewSwitch.el.style.order = '12';
    fitViewSwitch(viewSwitch.el);
    chromeRowEl.appendChild(viewSwitch.el);
  }
  // Colours ▾ beside Hard bin ▾: both decide the colours, and it stays in reach in Insights, whose charts use them.
  labelChromeButton(btnPalette, 'Colours', { menu: true });
  btnPalette.style.order = '7';
  chromeRowEl.appendChild(btnPalette);
  chromeRowEl.appendChild(btnView);
  // Filter…: the page filter's editor. Its band appears above the view once a filter exists.
  if (insightsEnabled) {
    filterButtonEl = bandButton(container.ownerDocument, 'Filter…', 'wmapGalleryFilterOpen',
      'Show only the wafers and dies that meet conditions you set, on the maps, the gallery and every Insights tab',
      () => { void ensurePageFilter().then(ctl => ctl.openEditor(filterButtonEl ?? container, originalSources())); });
    filterButtonEl.style.order = '13';
    chromeButtonFrom(filterButtonEl, 'filter', 'Filter…');
    chromeRowEl.appendChild(filterButtonEl);
  }
  if (btnWarnings) chromeRowEl.appendChild(btnWarnings);
  // The Summary button, above the panel it opens. Built always and shown once there is a summary, so findings that
  // arrive with a late item show it.
  lotSummaryToggle = createSummaryToggle(container.ownerDocument, () => setLotSummaryOpen(!lotSummaryOpen()));
  lotSummaryToggle.el.style.order = '10';
  chromeRowEl.appendChild(lotSummaryToggle.el);
  // Export ▾: the lot's Summary report and Data tables, and an image of every wafer.
  const exportBtn = makeExportBtn(tbHelpers, galleryExportActions, 'Summary report, data tables or an image of the gallery');
  syncExportBtn = exportBtn.sync;
  labelChromeButton(exportBtn.btn, 'Reports', { menu: true });
  exportBtn.btn.style.order = '15';
  chromeRowEl.appendChild(exportBtn.btn);
  refreshLotSummaryButton();
  if (windowGroupEl) chromeRowEl.appendChild(windowGroupEl);
  chromeFit = fitChromeRow(chromeRowEl, {
    hold: () => chromeHeldStep,
    // The lot's own name stays whole: the pill may not shrink below it.
    refitIdentity: () => {
      // The strip is a stacked-lot line (when stacked) and then the fields; the lead is that line, else the first
      // field (the lot).
      const metaRow = metaPillEl.firstElementChild;
      const lead = (metaRow && metaRow.children.length > 1 ? metaRow.firstElementChild : metaRow?.firstElementChild?.firstElementChild) as HTMLElement | null | undefined;
      // It never shrinks itself (the fields after it give way), so its box is its full width.
      if (lead) lead.style.flexShrink = '0';
      metaPillEl.style.minWidth = lead ? `${Math.min(240, Math.ceil(lead.getBoundingClientRect().width) + 8)}px` : '0';
      // The room the other controls leave is the strip's: it shows every field that fits, and hides the rest behind
      // "N more fields" only when there is no more room. The pill is then as wide as what the strip shows.
      if (metaRow && metaPillEl.style.display !== 'none') {
        const cs = getComputedStyle(chromeRowEl);
        const gap = parseFloat(cs.columnGap) || 0;
        const inner = chromeRowEl.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        let others = 0;
        let count = 2;   // the pill and the spacer
        for (const k of Array.from(chromeRowEl.children) as HTMLElement[]) {
          if (k === metaPillEl || k.dataset.wmapChromeSpacer || getComputedStyle(k).display === 'none') continue;
          others += k.getBoundingClientRect().width;
          count++;
        }
        const pad = (parseFloat(getComputedStyle(metaPillEl).paddingLeft) || 0) + (parseFloat(getComputedStyle(metaPillEl).paddingRight) || 0);
        const avail = inner - others - gap * (count - 1) - pad - 12;
        const used = fitMetadataStrip(metaRow as HTMLElement, avail);
        if (used > 0) { metaPillEl.style.flex = '0 1 auto'; metaPillEl.style.width = `${Math.ceil(used) + pad + 2}px`; }
      }
    },
  });
  stickyHeaderEl.appendChild(chromeRowEl);
  stickyHeaderEl.appendChild(legendEl);
  markRoot(stickyHeaderEl);
  markRoot(bodyEl);
  container.appendChild(stickyHeaderEl);
  container.appendChild(bodyEl);
  const stopFollowingBackdrop = followBackdrop(stickyHeaderEl, CLR.canvasBg);

  // ── Bin legend ─────────────────────────────────────────────────────────────

  interface LotLegendEntry { key: number | string; color: string; label: string; count: number; percent: number | undefined }
  interface LotLegend {
    mode: PlotMode;
    caption: string;
    /** Passing and judged dies of the whole lot, in the bin modes. */
    yield?: { passing: number; judged: number };
    /** Pass bins first, then failing bins by die count; a field's values in the order the cards colour them. */
    entries: LotLegendEntry[];
  }

  /**
   * The lot's legend: what each colour on the cards means, over every visible wafer. One rule for the strip above the
   * grid and for the saved gallery image. `undefined` in a mode whose cards have no categories, or with none to name.
   */
  function lotLegend(): LotLegend | undefined {
    const mode = sharedOpts.plotMode ?? 'hardBin';
    if (!BIN_LEGEND_MODES.has(mode)) return undefined;
    const resolvedItems = currentItems.filter((it): it is WaferMapDisplayItem => it != null && !hiddenItems.has(it));

    if (mode === 'metadata') {
      const key = sharedOpts.activeMetadataKey;
      if (!key) return undefined;
      const tally = countLegendPopulation(resolvedItems, die => metadataCategoricalValue(die.metadata?.[key]));
      // The SAME ordered list the cards colour from, not a second natural sort of this legend's own tally. A comment used
      // to ask the two orderings to stay in step and nothing made them — they agreed only while every wafer happened to
      // carry every value. Values seen only by an unresolved card can't appear in the tally, so anything the order lists
      // but this legend has no count for is dropped rather than shown as an empty swatch.
      const values = (sharedMetadataValueOrder()?.values ?? [...tally.counts.keys()].sort(compareNatural))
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
            key: value, color: def?.color ?? metadataValueColor(index, drawColors()), label: def?.label ?? value,
            count, percent: tally.total > 0 ? (count / tally.total) * 100 : undefined };
        }) };
    }

    const tally = countLegendPopulation(resolvedItems, die => (mode === 'softBin' ? die.sbin : die.hbin) ?? undefined, passBinsOf);
    // The same gallery-wide assignment every card was given, so each swatch names the colour the dies actually carry.
    const colors = sharedOpts.binColors ?? lotBinColors();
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

  function rebuildLegend(): void {
    legendEl.innerHTML = '';
    // Lot-level metadata — recomputed on every call since the item set can
    // change (e.g. gallery filtered to a subset of a mixed lot). Uses
    // `buildFacetTable`, never `analyzeWaferLot`'s first-wafer-wins
    // `lotIdentity`: a field that varies across wafers must show every
    // distinct value it takes, not just the first wafer's, and never be
    // silently dropped just because it isn't common to every visible wafer.
    const resolvedItems = currentItems.filter((it): it is WaferMapDisplayItem => it != null && !hiddenItems.has(it));
    const stackedItem = resolvedItems.find(it => it.isLotStack);
    // A stacked mode's cards are bins or tests, not wafers: the fields are the stacked wafers'.
    const stripWafers = stackedItem ? activeItems().filter((it): it is WaferMapDisplayItem => it !== null && !hiddenItems.has(it)) : resolvedItems;
    const metaRow = buildMetadataStripRow(
      stripWafers.map(it => ({ metadata: it.wafer.metadata ?? undefined })),
      stackedItem
        ? { lotSize: stackedItem.lotSize ?? resolvedItems.length, aggrMethod: stackedItem.aggrMethod }
        : undefined,
      { curation: options.attributes },
    );

    // Identity goes in the chrome row's pill, beside the toolbar — not into
    // legendEl. The two are now independent: a lot with metadata but no bin
    // legend (Insights open) shows the pill and no strip at all, which is where
    // the row of vertical space is saved.
    metaPillEl.innerHTML = '';
    // One line in the chrome row: fields that do not fit clip at its end rather than wrapping the row taller.
    if (metaRow) Object.assign(metaRow.style, { flexWrap: 'nowrap', overflow: 'hidden', whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
    if (metaRow) metaPillEl.appendChild(metaRow);
    metaPillEl.style.display = metaRow ? 'flex' : 'none';
    chromeFit?.refit();

    // The bin swatches key off the cards on the grid — with Insights open the grid is replaced by the chart suite, so
    // the row has nothing left to key against and is dropped; the metadata row above it stays, so the strip never moves
    // or disappears when switching between gallery and Insights.
    const legend = insightsOpen ? undefined : lotLegend();
    if (!legend) {
      legendEl.style.display = 'none';
      return;
    }
    legendEl.style.display = 'flex';

    const binsRow = container.ownerDocument.createElement('div');
    Object.assign(binsRow.style, {
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: `${SPACE.sm} ${SPACE.xl}`,
      // A lot can carry dozens of bins, and each entry is now wider than a bare
      // swatch+label was — so an unbounded wrapped strip would push the cards
      // off screen on exactly the lots where the legend matters most. Bounded
      // to roughly three rows and scrolled past that; the share bar sits below
      // and stays visible, so the population split never scrolls away.
      maxHeight: '86px', overflowY: 'auto', overflowX: 'hidden' } as Partial<CSSStyleDeclaration>);
    legendEl.appendChild(binsRow);

    // What this row of swatches is keyed on. It matters most here of anywhere: a card draws its own legend with a
    // "Hard bin"/"Soft bin" title from `buildMapTitle`, but that legend is suppressed below BIN_LEGEND_MIN_CANVAS_W/H
    // (toCanvas.ts) — at gallery card sizes this shared strip is frequently the ONLY legend on screen.
    const captionEl = container.ownerDocument.createElement('span');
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
      const yieldEl = container.ownerDocument.createElement('span');
      yieldEl.textContent = yieldText(legend.yield);
      Object.assign(yieldEl.style, {
        fontSize: FONT.body, fontWeight: '700', color: CLR.value,
        whiteSpace: 'nowrap', flexShrink: '0' } as Partial<CSSStyleDeclaration>);
      // The denominator, stated rather than implied — the whole point of the
      // numbers on this strip is that the population is named, not guessed at.
      const ofEl = container.ownerDocument.createElement('span');
      ofEl.textContent = yieldPopulationText(legend.yield);
      Object.assign(ofEl.style, {
        fontSize: FONT.body, color: CLR.label, whiteSpace: 'nowrap', flexShrink: '0' } as Partial<CSSStyleDeclaration>);
      binsRow.appendChild(yieldEl);
      binsRow.appendChild(ofEl);
    }

    if (legend.mode === 'metadata') {
      const activeValues = asList(sharedOpts.highlightMetadataValue);
      for (const entry of legend.entries) {
        const value = entry.key as string;
        renderLegendSwatchRow(binsRow, {
          color: entry.color, isActive: activeValues.includes(value), label: entry.label,
          count: entry.count, percent: entry.percent,
          onClick: (additive) => {
            const next = toggleHighlight(sharedOpts.highlightMetadataValue, value, additive);
            releaseLotFindingForLegend();
            updateShared({ highlightMetadataValue: next });
          } });
      }
      return;
    }

    const activeBins = asList(sharedOpts.highlightBin);
    const kind = legend.mode === 'softBin' ? 'soft' : 'hard';
    for (const entry of legend.entries) {
      const bin = entry.key as number;
      renderLegendSwatchRow(binsRow, {
        color: entry.color, isActive: activeBins.includes(bin), label: entry.label,
        count: entry.count, percent: entry.percent,
        onMenu: (at, anchor) => openBinLegendMenu(kind, bin, at, anchor),
        hint: options.onEditBinColor ? `${entry.label} · right-click to change its colour` : undefined,
        onClick: (additive) => {
          const next = toggleHighlight(sharedOpts.highlightBin, bin, additive);
          releaseLotFindingForLegend();
          updateShared({ highlightBin: next });
        } });
    }

    // One stacked proportional bar, segments in DESCENDING count — the pareto
    // reading, without reordering the swatches above it. A strip of per-bin
    // bars would need a row each and would not fit a horizontal legend; one bar
    // shows the same split in a single row, and reads at a glance in a way a
    // column of percentages does not.
    const counted = legend.entries.reduce((n, e) => n + e.count, 0);
    if (counted > 0 && legend.entries.length > 1) {
      legendEl.appendChild(buildShareBar(
        container.ownerDocument,
        [...legend.entries].sort((a, b) => b.count - a.count).map(({ color, count, label }) => ({ color, count, label })),
        counted,
      ));
    }
  }

  // ── Stacked-mode aggregation helpers ──────────────────────────────────────

  // Build lot-aggregated WaferMapDisplayItems from originalItems for a stacked mode.
  // One card per bin (stackedBins/stackedSoftBins) or per test parameter (stackedValues).
  function buildStackedItems(mode: PlotMode): WaferMapDisplayItem[] {
    const resolvedItems = activeItems().filter((it): it is WaferMapDisplayItem => it !== null && !hiddenItems.has(it));
    if (!resolvedItems.length) return [];
    // Stacking combines wafers' values at "the same physical die" — a
    // position-only concept. Unpositioned dies have no cross-wafer position
    // identity to stack by, so they're excluded from these cards.
    const allDies   = resolvedItems.map(item => item.dies.filter(hasPosition).filter(d => !d.filteredOut));
    const baseWafer = resolvedItems[0].wafer;
    const lotSize   = resolvedItems.length;
    // A stack's rings are the wafers' rings, so wafers built with different ring counts are not stacked.
    const ringCounts = new Set(resolvedItems.map(it => requireRingCount(it, 'renderWaferGallery')));
    if (ringCounts.size !== 1) return [];
    const stackRingCount = [...ringCounts][0];

    // Wafer object for stacked analysis: only the fields every stacked wafer shares (the lot, the product), and never a
    // wafer's own identity, so neither the header nor the Summary panel names one wafer's split, temperature or ID as the
    // stack's.
    const stackedWafer = baseWafer.metadata
      ? { ...baseWafer, metadata: (({ wafer: _w, waferId: _id, ...rest }) => rest)(commonMetadata(resolvedItems.map(it => ({ metadata: it.wafer.metadata ?? undefined }))) as Record<string, unknown>) as typeof baseWafer.metadata }
      : baseWafer;

    // Fails: each wafer judged by its OWN pass bins, so wafers built with different pass bins still stack (a die fails
    // on each or it does not). One card. Analysed on its count, like a bin-count card (see analyzeCountStack below).
    if (mode === 'stackedFails') {
      const stack = stackFails(resolvedItems.map((it, i) => ({ dies: allDies[i], passBins: itemPassBins(it) })));
      const passBins = [...itemPassBins(resolvedItems[0])];
      const summary = analyzeWaferMap({ wafer: stackedWafer, dies: stack.dies, passBins, ringCount: stackRingCount, testDefs: [stack.testDef] }, { testNumbers: [0] });
      return [{
        wafer: stackedWafer, dies: stack.dies, passBins, ringCount: stackRingCount, testDefs: [stack.testDef],
        label: `Wafers failing · ${lotSize} wafers`, isLotStack: true, aggrMethod: 'countBin', lotSize,
        statsSummary: { ...summary, stats: { ...summary.stats, isLotStack: true, aggregationMethod: 'countBin', lotSize } },
      }];
    }

    // The other stacks are judged by the pass bins their wafers share. Wafers built with different pass bins have no one
    // verdict to stack by (bin 1 can pass on one and fail on another), so nothing is stacked rather than judged by a guess.
    const stackPassBins = commonPassBins(resolvedItems.map(it => itemPassBins(it)));
    if (!stackPassBins) return [];

    // Patch isLotStack / aggregationMethod / lotSize onto a summary produced from
    // aggregated dies — analyzeWaferMap can't infer these from the die data alone.
    function asLotStackSummary(
      summary: import('../stats/types.js').StatsSummary,
      aggregationMethod: string,
    ): import('../stats/types.js').StatsSummary {
      return {
        ...summary,
        stats: { ...summary.stats, isLotStack: true, aggregationMethod, lotSize } };
    }

    // A bin-count card is analysed on its count, the scalar the card draws (test 0),
    // not on the bin every die carries so the hover can name it (stackBinsAreData).
    // The card is not a built map, so the analysis rebuilds it and would not know it
    // is a stack: the stamped bins are left out of its input instead. Read as bins,
    // a bin on 5% of the dies would be every die failing, a near-full pattern.
    function analyzeCountStack(dies: Die[], countName: string): import('../stats/types.js').StatsSummary {
      const counted = dies.map(d => ({ ...d, hbin: undefined, sbin: undefined }));
      return analyzeWaferMap(
        { wafer: stackedWafer, dies: counted, passBins: [...stackPassBins!], ringCount: stackRingCount,
          testDefs: [{ testNumber: 0, name: countName }] },
        { testNumbers: [0] });
    }

    if (mode === 'stackedValues') {
      // Collect testDefs from items (now on WaferMapResult, not sharedOpts).
      // Functional tests are excluded: mean/median/σ of a pass/fail outcome is
      // meaningless. (A dedicated stacked functional representation — per-position
      // fail count across the lot, countBin-style — is a deferred enhancement.)
      const itemDefs = lotTestDefs();
      let defs = itemDefs?.filter(isParametricTest);
      // `undefined` (nobody supplied defs) may fall through to discovery below;
      // an empty ARRAY means reconciliation withheld everything, and stacking
      // discovered numbers would pool the very measurements it withheld.
      if (itemDefs !== undefined && defs?.length === 0) return [];

      // If no testDefs on items at all, discover unique test numbers from the actual
      // data (untyped keys default to parametric). Never falls back when defs exist
      // but are all functional — that would resurrect legacy 0/1-encoded functional
      // values as parametric stacks.
      if (!itemDefs?.length) {
        const uniqueNums = getUniqueTestNumbers(resolvedItems.flatMap(it => it.dies));

        defs = uniqueNums.map(tn => ({ testNumber: tn, name: testLabel(undefined, tn) }));
      }
      if (!defs?.length) return [];

      const method = (sharedOpts.aggregationMethod ?? 'mean') as AggregationMethod;
      return defs.map(def => {
        // The stack and the definition its card shows (`stackTestValues`, shared with a presentation's stacked maps).
        const { dies, testDef: cardTestDef } = stackTestValues(allDies, method, def);
        return {
          wafer: stackedWafer,
          dies,
          passBins: [...stackPassBins],
          ringCount: stackRingCount,
          testDefs: [cardTestDef],
          label: `${markedTestLabel(def, def.testNumber)} · ${method}`,
          isLotStack: true,
          aggrMethod: method,
          lotSize,
          statsSummary: asLotStackSummary(
            analyzeWaferMap({ wafer: stackedWafer, dies, passBins: [...stackPassBins], ringCount: stackRingCount, testDefs: [cardTestDef] }, { testNumbers: [0] }),
            method,
          ) };
      });
    }

    if (mode === 'stackedBins') {
      let defs = mergeBinDefs(resolvedItems.map(it => it?.hbinDefs));
      if (!defs || defs.length === 0) {
        const uniqueBins = [...new Set(resolvedItems.flatMap(it =>
          it.dies.map(d => d.hbin).filter((b): b is number => b != null)
        ))].sort((a, b) => a - b);
        defs = uniqueBins.map(b => ({ bin: b, name: `Bin ${b}` }));
      }

      return defs.map(def => {
        const dies = aggregateBinCounts(allDies, def.bin, 'hard') as Die[];
        const itemHbinDefs = [{ bin: def.bin, name: def.name }];
        return {
          wafer: stackedWafer,
          dies,
          passBins: [...stackPassBins],
          ringCount: stackRingCount,
          hbinDefs: itemHbinDefs,
          label: `${def.bin} · ${def.name}`,
          isLotStack: true,
          aggrMethod: 'countBin',
          lotSize,
          statsSummary: asLotStackSummary(analyzeCountStack(dies, `Wafers in hard bin ${def.bin}`), 'countBin') };
      });
    }

    if (mode === 'stackedSoftBins') {
      let defs = mergeBinDefs(resolvedItems.map(it => it?.sbinDefs));
      if (!defs || defs.length === 0) {
        const uniqueBins = [...new Set(resolvedItems.flatMap(it =>
          it.dies.map(d => d.sbin).filter((b): b is number => b != null)
        ))].sort((a, b) => a - b);
        defs = uniqueBins.map(b => ({ bin: b, name: `Bin ${b}` }));
      }

      return defs.map(def => {
        const dies = aggregateBinCounts(allDies, def.bin, 'soft') as Die[];
        const itemSbinDefs = [{ bin: def.bin, name: def.name }];
        return {
          wafer: stackedWafer,
          dies,
          passBins: [...stackPassBins],
          ringCount: stackRingCount,
          sbinDefs: itemSbinDefs,
          label: `${def.bin} · ${def.name}`,
          isLotStack: true,
          aggrMethod: 'countBin',
          lotSize,
          statsSummary: asLotStackSummary(analyzeCountStack(dies, `Wafers in soft bin ${def.bin}`), 'countBin') };
      });
    }

    return resolvedItems;
  }

  // Extra shared options required for stacked modes (colour scale / lot size metadata).
  function stackedSharedOpts(mode: PlotMode): Partial<CardViewOptions> {
    const lotSize = activeItems().length;
    if (mode === 'stackedBins' || mode === 'stackedSoftBins' || mode === 'stackedFails')
      return { valueRange: [0, lotSize] as [number, number], lotSize };
    if (mode === 'stackedValues')
      return { aggregationMethod: (sharedOpts.aggregationMethod ?? 'mean') as AggregationMethod, valueRange: undefined, lotSize: undefined };
    return {};
  }

  // ── Shared option sync ─────────────────────────────────────────────────────

  // Called from toolbar interactions — updates state, handles stacked-mode card rebuilds,
  // propagates to cards, fires callback.
  // fireCallback=true (default) fires onViewOptionsChange — used for toolbar interactions.
  // fireCallback=false is used by the public setOptions API to avoid re-entrant callbacks.
  function updateShared(partial: Partial<CardViewOptions>, { fireCallback = true } = {}): void {
    if ('dataColors' in partial || 'binColorScheme' in partial || 'valueColorScheme' in partial) queueMicrotask(applyDataVars);
    // What the caller asked to change — reported to onViewOptionsChange as-is,
    // before `partial` gains the derived `binColors` below.
    const requested = Object.keys(partial) as (keyof WaferViewOptions)[];
    // The charts' axis settings reach an open Insights tab, and rebuild no card.
    if (requested.length > 0 && requested.every(k => (CHART_PREF_KEYS as readonly string[]).includes(k))) {
      sharedOpts = { ...sharedOpts, ...partial };
      insightsTab?.setAxisPrefs(axisPrefsFromOptions(sharedOpts));
      if (fireCallback) options.onViewOptionsChange?.(toPublicViewOptions(sharedOpts), requested, classifyChanged(requested));
      return;
    }
    if (CHART_PREF_KEYS.some(k => k in partial)) insightsTab?.setAxisPrefs(axisPrefsFromOptions({ ...sharedOpts, ...partial }));
    const prevMode = sharedOpts.plotMode;
    const prevHighlightBin = sharedOpts.highlightBin;
    const wasPat = isPatMode(sharedOpts);
    const prevLegendBlocked = perCardLegendBlockedReason() !== null;
    sharedOpts = { ...sharedOpts, ...partial };
    if ('plotMode' in partial || 'activeTest' in partial || 'activeMetadataKey' in partial) syncModeButtonName();
    const newMode    = sharedOpts.plotMode!;
    const nowStacked = STACKED_MODES.has(newMode);
    const nowPat = isPatMode(sharedOpts);
    const wasStacked = prevMode !== undefined && STACKED_MODES.has(prevMode);
    const hasPendingFactories = pendingFactoryCount > 0;

    // No colour-scheme reset on a mode switch: bin and value colours are
    // separate preferences. A change to the bin palette or the defined-colour
    // toggle re-resolves the gallery-wide assignment here and rides along in the
    // same partial, so each card rebuilds once rather than twice.
    if ('dataColors' in partial || 'binColorScheme' in partial || 'useDefinedBinColors' in partial) {
      const binColors = lotBinColors();
      sharedOpts = { ...sharedOpts, binColors };
      partial = { ...partial, binColors };
    }

    // Turning the layout on or off rides along with the shared grid it needs, so each card
    // rebuilds once and never draws on a layout of its own first.
    if ('compact' in partial) {
      const compactMap = lotCompactMap();
      sharedOpts = { ...sharedOpts, compactMap };
      partial = { ...partial, compactMap };
    }
    // What the cards show changed shape or size: the layout on or off, or a turn that swaps its width and height.
    if ('compact' in partial || (sharedOpts.compact && ('rotation' in partial || 'showXYIndicator' in partial))) refreshCardLayout();

    if (partial.plotMode !== undefined) {
      if (nowStacked) {
        // Switching into a stacked mode — aggregate immediately unless some
        // factory-backed cards are still resolving, in which case keep the raw
        // gallery alive and let the final factory resolve promote it.
        const extra = stackedSharedOpts(newMode);
        sharedOpts = { ...sharedOpts, ...extra };
        if (hasPendingFactories) {
          for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions(partial);
        } else {
          buildCards(buildStackedItems(newMode));
        }
      } else if (wasStacked) {
        // Clear stacked-specific options when leaving stacked mode
        const { valueRange, lotSize, aggregationMethod, ...cleanOpts } = sharedOpts;
        sharedOpts = cleanOpts;
        if (hasPendingFactories) {
          for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions(partial);
        } else {
          buildCards(nowPat ? throughFilter(originalItems.filter((it): it is WaferMapDisplayItem => it !== null))
            : activeItems().filter((it): it is WaferMapDisplayItem => it !== null));
        }
      } else if (wasPat !== nowPat && !hasPendingFactories) {
        // Into or out of the PAT verdict mode: each card is given its dies with (or without) the verdict.
        buildCards(throughFilter(originalItems.filter((it): it is WaferMapDisplayItem => it !== null)));
      } else {
        for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions(partial);
      }
    } else if (partial.aggregationMethod !== undefined && newMode === 'stackedValues') {
      // Aggregation method changed while in stackedValues — re-aggregate.
      if (hasPendingFactories) {
        for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions(partial);
      } else {
        buildCards(buildStackedItems('stackedValues'));
      }
    } else {
      for (const ctrl of cardControllers) if (ctrl) ctrl.setOptions(partial);
    }

    // Whether the per-card-legend toggle can apply is derived from plot mode
    // and colorbar range, so a change to either can silently invert the
    // effective state. Re-push it when the block flips rather than leaving the
    // cards showing what the previous mode implied.
    if ((perCardLegendBlockedReason() !== null) !== prevLegendBlocked) applyPerCardLegend();

    rebuildLegend();
    syncAggrMethodBtn();
    syncLegendStyleBtn();
    syncPaletteBtn();
    const modeChanged = partial.plotMode !== undefined && partial.plotMode !== prevMode;
    // The panel's bin rows are marked by the legend filter.
    if (COLOR_KEYS.some(k => k in partial) || modeChanged || sharedOpts.highlightBin !== prevHighlightBin) renderGallerySummaryPanel();
    // The charts take the reader's colours too, and the Colours menu is in reach while Insights shows: its cards draw again
    // where they stand, so the page does not flash or move.
    if (COLOR_KEYS.some(k => k in partial) && insightsOpen) insightsTab?.repaintColours();
    // The shared-colour advisory depends on the plot mode and the palette.
    refreshGalleryWarnings();
    syncLogScaleBtn();
    syncColorbarRangeBtn();
    // Recompute after everything above has settled sharedOpts (entering/leaving
    // a stacked mode sets/clears its own valueRange) — refreshes the lot-wide
    // 'value'-mode range for whatever just changed (active test, colour-range
    // mode, pass/fail display, or a plotMode switch into 'value').
    syncSharedValueRange();
    syncSharedMetadataOrder();
    if (fireCallback) {
      options.onViewOptionsChange?.(toPublicViewOptions(sharedOpts), requested, classifyChanged(requested));
    }
  }

  // ── Card building ──────────────────────────────────────────────────────────

  /**
   * A wafer's own label already covers identity (typically lot · waferId) —
   * the rest of its metadata (product, testProgram, operator, temperature,
   * etc.) is otherwise only visible via the die hover tooltip. Rather than a
   * floating badge duplicating the label text, the identity label itself
   * becomes the expand affordance: a chevron reveals the full field set as
   * an overlay, only when there's anything to show. Shared by the grid
   * card's own header and the detached-window paths (real popup and in-page
   * floating-window fallback) so all three read identically — `doc` is
   * accepted explicitly since a real popup is a *different* document than
   * the one this function is otherwise called from.
   */
  function buildIdentityHeaderRow(
    doc: Document,
    label: string,
    metadata: import('../core/metadata.js').WaferMetadata | undefined,
  ): { wrap: HTMLDivElement; metaPanel: HTMLDivElement | null } {
    const wrap = doc.createElement('div');
    Object.assign(wrap.style, { display: 'flex', alignItems: 'center', gap: SPACE.xs, flex: '1', minWidth: '0' });
    const labelEl = doc.createElement('span');
    labelEl.textContent = label;
    Object.assign(labelEl.style, {
      fontWeight: '700', fontSize: FONT.sub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
    wrap.appendChild(labelEl);
    const metaPanel = attachExpandableMetadata(doc, wrap, label, metadata, options.attributes);
    return { wrap, metaPanel };
  }

  /**
   * For a wafer opened into a wmap-owned overlay (`openModal`/`openFloatingWindow`,
   * both built on `openOverlay` in toolbar.ts) — that overlay chrome already has
   * its own always-visible title element (`data-wmap-window-title`); augment it
   * in place with the same chevron/expand-panel affordance every other wafer
   * view uses, rather than mounting a second competing header via
   * `buildIdentityHeaderRow`. toolbar.ts's overlay stays wafer-metadata-agnostic
   * (it has no idea what `WaferMetadata` is) — this wiring lives here instead.
   * Shared by the gallery's in-page floating-window detach fallback and the
   * Insights tab's "open this wafer" modal — both are `OverlayHandle`s with an
   * identical title/content-wrap shape, so one function covers both call sites.
   * No-ops if the overlay wasn't given a title, or the wafer has no metadata.
   */
  function augmentOverlayTitleWithMetadata(
    handle: OverlayHandle,
    label: string,
    metadata: import('../core/metadata.js').WaferMetadata | undefined,
  ): void {
    const titleEl = handle.box.querySelector<HTMLElement>('[data-wmap-window-title]');
    if (!titleEl || metadataEntries(metadata ?? {}).length === 0) return;

    const titleParent = titleEl.parentElement;
    const titleWrap = container.ownerDocument.createElement('div');
    Object.assign(titleWrap.style, { display: 'flex', alignItems: 'center', gap: SPACE.xs, flex: '1', minWidth: '0' });
    titleParent?.insertBefore(titleWrap, titleEl);
    titleWrap.appendChild(titleEl);
    const metaPanel = attachExpandableMetadata(container.ownerDocument, titleWrap, label, metadata, options.attributes);
    if (!metaPanel) return;
    handle.contentWrap.style.position = 'relative';
    handle.contentWrap.appendChild(metaPanel);
  }

  function buildCard(item: WaferMapDisplayItem, cardIndex: number, _totalItems: number): { card: HTMLDivElement; ctrl: CardController; canvasWrapper: HTMLDivElement; expandBtn: HTMLButtonElement } {
    const card = container.ownerDocument.createElement('div');
    card.className = 'wmap-gallery-card';
    Object.assign(card.style, {
      background:    CLR.menuBg,
      border:        `1px solid ${CLR.menuBorder}`,
      borderRadius:  RADIUS.container,
      // Cards were the ONLY bounded surface in either view without elevation —
      // the toolbar, the bin legend, the Insights tab band and the summary
      // panel all carry it, so a grid of flat cards read as a different class
      // of object from the bands directly above them.
      boxShadow:     SHADOW.panel,
      overflow:      'hidden',
      display:       'flex',
      flexDirection: 'column',
      position:      'relative',
      aspectRatio:   '1',
      // Grid items default to `stretch`; a max-size smaller than the track
      // clamps the card there and falls back to start (top-left) alignment
      // for the leftover cell space — no justify-items/-self override needed.
      maxWidth:      cardMaxSize(),
      maxHeight:     cardMaxSize() });

    const header = container.ownerDocument.createElement('div');
    Object.assign(header.style, {
      display:        'flex',
      alignItems:     'center',
      padding: `${SPACE.md} ${SPACE.lg} ${SPACE.sm}`,
      borderBottom:   `1px solid ${CLR.menuBorder}`,
      flexShrink:     '0',
      gap: SPACE.sm });
    const { wrap: identityWrap, metaPanel } = buildIdentityHeaderRow(document, waferDisplayLabel(item, cardIndex), item.wafer.metadata ?? undefined);
    header.appendChild(identityWrap);

    // Expand button — toggles between "detach into its own window" and, once
    // detached, "reattach to this grid slot" (see updateExpandBtn).
    const expandBtn = container.ownerDocument.createElement('button');
    expandBtn.dataset.wmapExpandBtn = '1';
    expandBtn.setAttribute('aria-label', 'Open full view');
    setHint(expandBtn, 'Open this wafer in a larger window');
    // Tooltip reads `aria-label` live, so updateExpandBtn's expand ⇄ reattach
    // relabel below is picked up without re-wiring.
    wireTooltip(expandBtn);
    expandBtn.innerHTML = ICONS.expand; // unified expand icon (was an inline polyline SVG)
    Object.assign(expandBtn.style, {
      display:         'flex',
      alignItems:      'center',
      justifyContent:  'center',
      border:          `1px solid ${CLR.menuBorder}`,
      borderRadius:    RADIUS.control,
      background:      CLR.panelBg,
      color:           CLR.label,
      padding: SPACE.xxs,
      cursor:          'pointer',
      flexShrink:      '0',
      width:           '22px',
      height:          '22px' });
    wireControlHover(expandBtn);
    header.appendChild(expandBtn);
    // Ctrl/Cmd+click picks the wafer instead of what a click on the header does (opening its details).
    header.addEventListener('click', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      togglePickedCard(currentItems.indexOf(item));
    }, true);
    card.appendChild(header);

    // Container div for renderWaferMap — the function creates the canvas inside it.
    const canvasWrapper = container.ownerDocument.createElement('div');
    Object.assign(canvasWrapper.style, {
      position:      'relative',
      flex:          '1',
      minHeight:     '0',
      overflow:      'hidden',
      display:       'flex',
      flexDirection: 'column' });
    card.appendChild(canvasWrapper);
    shapeCard(card, canvasWrapper);
    // metaPanel overlays the top of the canvas area (not the header, which
    // stays fixed-height) — an absolute overlay rather than in-flow growth,
    // so expanding it never shrinks canvasWrapper (flex:1) and therefore
    // never shrinks the map, matching the standalone badge's own contract.
    if (metaPanel) canvasWrapper.appendChild(metaPanel);

    // Append to DOM before renderWaferMap so the canvas has a resolved CSS
    // layout size when the initial render() fires — avoids a zero-size first
    // render that the ResizeObserver would otherwise need to correct.
    gridEl.appendChild(card);

    // Drilldown on this whole wafer from anywhere on the card the map did not
    // take for itself — the header, the space around the map. The map's own
    // right-click (a die, the selection, or empty map space) marks the event
    // handled, so only what it declined reaches here. See chartPopulation.ts.
    card.addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      const view = item.viewOptions ? { ...sharedOpts, ...item.viewOptions } : sharedOpts;
      // Snapshotted now, before the lazy import — see chartPopulation.ts.
      // With "same dies on every wafer" on and dies selected, the whole selection, not just this wafer.
      const across = acrossSelectionSource() ?? pickedWafersSource(cardIndex);
      const source = across?.source ?? waferPopulation(item.dies, {
        waferLabel: waferIdentityLabel(item), testDefs: item.testDefs, isLotStack: item.isLotStack,
        activeTest: view.plotMode === 'value' ? view.activeTest : undefined, waferIndex: cardIndex, wafer: item.wafer, passBins: passBinsOf(item), ringCount: requireRingCount(item, 'renderWaferGallery'),
      });
      const at = { x: e.clientX, y: e.clientY };
      void import('./drilldown.js').then(({ openDrilldownMenu }) => {
        // The card's own hook, so the charts are named for its wafer, as on a single map.
        if (card.isConnected) {
          openDrilldownMenu(at, card, source, across
            ? { plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, ...across.ctx }
            : { plots: plotStore, getBinColors: () => sharedOpts.binColors ?? lotBinColors(), getReaderColors: readerColors, attributes: options.attributes, onSaveImage: ctrl.getSaveImageHook(), onSaveText: ctrl.getSaveTextHook(), onLocateDie: (die, _wi, tn) => locateOnCard(cardIndex, die, tn) });
        }
      });
    });

    // Grid cards take the current per-card-legend state at mount, so a card
    // rendered lazily (or after a re-layout) matches the ones already on screen
    // instead of flashing a legend until the next applyPerCardLegend.
    const cardShowLegend = perCardLegend || perCardLegendBlockedReason() !== null;
    const cardBaseOptions = item.viewOptions ? { ...sharedOpts, ...item.viewOptions } : sharedOpts;
    const ctrl = renderWaferMapCard(canvasWrapper, item, {
      viewOptions:    { ...cardBaseOptions, showLegend: cardShowLegend, legendPosition: currentLegendStyle },
      legendInSavedImage: true,
      canvasTheme:    gridTheme,
      showTooltip:     true,
      padding:         cardPadding,
      statsSummary:    item.statsSummary,
      testValueOffer:  findingsNotice,
      onSaveImage:     options.onSaveImage,
      onSaveText:      options.onSaveText,
      downloadFilename: options.downloadFilename,
      onClick:         item.onClick,
      onSelect:        cardOnSelect(item),
      drilldownSourceOverride: () => cardDrilldownScope(cardIndex),
      // The shared plot list only — the card is not an Insights host (`enabled`
      // stays off); it needs the plots to offer them on its selected dies.
      insights:        cardInsights,
      onExpand:        () => openWindowForCard(cardIndex, item),
      // The card's own header already shows item.label (wafer identity), and
      // the gallery's shared legend strip already shows lot-level metadata —
      // the per-map badge would be pure duplication here (worse: on a small
      // card it visually competes with the toolbar for the same corner-ish
      // space). Only the standalone renderWaferMap use case needs the badge.
      showIdentity: false,
      // The CARD already supplies the outer inset, so this map's chrome takes
      // the small one — a second full gutter inside the card stacks two, which
      // is a toolbar standing well off the card's side. The detached-window
      // path below deliberately keeps the default: there the map IS the region.
      chromeInset: MAP_CHROME_INSET,
      // A card is drawn once it is on (or near) the screen. Anything that
      // captures the cards' canvases calls drawAllCards() first.
      drawWhenVisible: true });
    const mapCanvas = canvasWrapper.querySelector('canvas');
    if (mapCanvas) savedImageOf.set(mapCanvas, ctrl.getSavedImage);
    // In-gallery: hide scene controls (gallery bar owns them) and summary button.
    ctrl.setViewControlsVisible(false);
    ctrl.setSummaryVisible(false);
    expandBtn.onclick = () => openWindowForCard(cardIndex, item);

    // A wafer the page filter drops whole has no card; its slot stays so card indexes keep matching the source.
    if (hiddenItems.has(item)) card.style.display = 'none';
    return { card, ctrl, canvasWrapper, expandBtn };
  }

  /** Sync a card's header button to reflect whether its canvas is currently
   * detached into its own window — "expand" when attached, "reattach" when a
   * still-linked window exists for it. A card whose window has been unlinked
   * (see unlinkAllDetachedWindows) has no grid slot to sync, so this is only
   * called for indices that are still live in the current cardControllers array. */
  function updateExpandBtn(cardIndex: number): void {
    const btn = cardExpandBtns[cardIndex];
    if (!btn) return;
    const win = [...detachedWindows.values()].find(w => w.cardIndex === cardIndex);
    if (win) {
      btn.innerHTML = ICONS.minimize;
      btn.setAttribute('aria-label', 'Reattach to gallery');
      setHint(btn, 'Put this wafer back in the gallery');
      btn.onclick = () => reattachOrDiscard(win.id);
    } else {
      btn.innerHTML = ICONS.expand;
      btn.setAttribute('aria-label', 'Open full view');
      setHint(btn, 'Open this wafer in a larger window');
      btn.onclick = () => openWindowForCard(cardIndex, currentItems[cardIndex]);
    }
  }

  function buildCards(newItems: Array<WaferMapDisplayItem | WaferMapDisplayItemFactory>): void {
    // Any card currently detached into its own window can't be assumed to exist
    // at the same index (or at all) once the grid is rebuilt — e.g. a stacked-mode
    // transition can collapse many per-wafer cards into fewer aggregate ones, and
    // WaferMapDisplayItem carries no stable id to remap by. Unlink rather than
    // close: the window's own controller/canvas/toolbar keep working exactly as
    // before, it just loses its "reattachable to a grid slot" relationship.
    unlinkAllDetachedWindows();

    getOpenMenu()?.remove(); setOpenMenu(null);
    clearLotFindingHighlight();
    currentItems = [];
    // Picks and selection sizes belong to the cards just discarded.
    pickedCards.clear();
    cardSelectionCounts.clear();
    btnPicked.style.display = 'none';
    // Detached cards' grid-slot controller is already null (destroyed at detach
    // time — its popup window has its own independent controller instead), so
    // this loop only ever destroys controllers that are actually still live in
    // the grid.
    for (const ctrl of cardControllers) if (ctrl) ctrl.destroy();
    cardControllers = [];
    cardContainers = [];
    cardExpandBtns = [];
    pendingFactoryCount = 0;
    gridEl.innerHTML = '';

    currentItemCount = newItems.length;
    // Size columns from pre-built items; factories will update after resolution.
    applyGridColumns(newItems.map(it => (typeof it === 'function' ? null : it)));

    // Separate pre-built items from factories.
    const factories: Array<{ index: number; factory: WaferMapDisplayItemFactory; placeholder: HTMLDivElement }> = [];

    for (let i = 0; i < newItems.length; i++) {
      const entry = newItems[i];
      if (typeof entry === 'function') {
        // Insert a sized placeholder so the grid layout doesn't collapse.
        const placeholder = container.ownerDocument.createElement('div');
        placeholder.className = 'wmap-gallery-card';
        Object.assign(placeholder.style, {
          background:    CLR.menuBg,
          border:        `1px solid ${CLR.menuBorder}`,
          borderRadius:  RADIUS.container,
          aspectRatio:   '1',
          display:       'flex',
          alignItems:    'center',
          justifyContent:'center' });
        const spinner = container.ownerDocument.createElement('span');
        spinner.textContent = '…';
        Object.assign(spinner.style, { color: CLR.label, fontSize: '18px' });
        placeholder.appendChild(spinner);
        gridEl.appendChild(placeholder);
        currentItems.push(null as unknown as WaferMapDisplayItem); // slot reserved
        cardControllers.push(null as unknown as CardController);
        cardContainers.push(null as unknown as HTMLDivElement);
        cardExpandBtns.push(null as unknown as HTMLButtonElement);
        factories.push({ index: i, factory: entry, placeholder });
        pendingFactoryCount++;
      } else {
        const { ctrl, canvasWrapper, expandBtn } = buildCard(entry, i, newItems.length);
        currentItems.push(entry);
        cardControllers.push(ctrl);
        cardContainers.push(canvasWrapper);
        cardExpandBtns.push(expandBtn);
      }
    }

    // Bin definition colours need no switch here: they are a layer every
    // palette honours (`useDefinedBinColors`), not a scheme to select.
    syncSharedBinColors();

    // All sync items are now in currentItems — legend can be built from them.
    rebuildLegend();
    // Refresh the lot-wide 'value'-mode range now that the item set has changed
    // (buildCards may have just replaced originalItems' dies entirely).
    syncSharedValueRange();
    syncSharedMetadataOrder();
    syncSharedCompactMap();

    // Resolve factories one per task to keep the main thread responsive.
    // Capture the generation at the time buildCards was called — if buildCards runs
    // again (mode switch, destroy) the generation increments and stale callbacks bail out.
    const generation = ++buildGeneration;

    /**
     * Tell the host the gallery is settled — see `GalleryOptions.onItemsResolved`.
     *
     * Always deferred a task, even on the no-factory path where the work is
     * already done: firing synchronously would run the host's callback *inside*
     * `renderWaferGallery`, before it has returned the controller the host would
     * naturally reach for. Generation-guarded like every other deferred callback
     * here, so a gallery rebuilt or destroyed before the turn arrives stays
     * quiet rather than reporting a build that no longer exists.
     */
    const emitItemsResolved = (): void => {
      setTimeout(() => { if (generation === buildGeneration) options.onItemsResolved?.(); }, 0);
    };
    /**
     * Tell the host how far the card build has got — see
     * `GalleryOptions.onItemResolved`. `resolved` is passed by value, not read
     * from a counter at callback time: these are deferred, so a burst of
     * resolutions would otherwise all report the latest count and the host
     * would see the bar jump rather than advance.
     */
    const emitItemResolved = (resolved: number): void => {
      setTimeout(() => {
        if (generation === buildGeneration) options.onItemResolved?.(resolved, newItems.length);
      }, 0);
    };
    // Pre-built items already have their cards by the time we get here. Report
    // them in one call so a fully synchronous mount still produces exactly one
    // `onItemResolved(total, total)` and a host never has to ask which path it
    // took. Nothing to report for an empty gallery.
    let resolvedCount = newItems.length - factories.length;
    if (resolvedCount > 0) emitItemResolved(resolvedCount);
    let fi = 0;
    function resolveNext(): void {
      if (generation !== buildGeneration) return; // stale — gallery was rebuilt or destroyed
      if (fi >= factories.length) {
        if (STACKED_MODES.has(sharedOpts.plotMode!)) {
          const mode = sharedOpts.plotMode!;
          // That rebuild renders the panel and emits for itself, under its own
          // generation — emitting here as well would report the same settle twice.
          buildCards(buildStackedItems(mode));
          return;
        }
        // A filter changed while the lot was still arriving: build the cards from it now the lot is in.
        if (filterDirty) { applyPageFilter(); return; }
        // The lot is in. This is where the summary panel settles — see the
        // comment on its call site below for why it does not follow each
        // resolution.
        //
        // And the host is told AFTER that render finishes, not after it starts.
        // The panel is staged across tasks (`runChunked`), so on a large lot it
        // keeps building for seconds after the last card: measured in Chrome on
        // 50 wafers x 8,000 dies x 50 tests, the cards were in at 3.6 s and the
        // panel finished at 16.8 s. Emitting at the start of it told every host
        // the gallery was settled 13 s early — tsmap tore its progress
        // indicator down there and sat showing an idle topbar over a panel that
        // was still filling in, which is the wait this signal exists to explain.
        panelSettleEmit = emitItemsResolved;
        renderGallerySummaryPanel();
        // No panel to wait for — none configured, or no lot stats to fill it,
        // so no render started and nothing will ever call `onDone`. The test is
        // `lotPanelRun`, NOT the pending emit: a render still staging leaves
        // that flag set too, and emitting on it would reinstate the early
        // signal this branch exists to fix. A panel that finished inside
        // `runChunked`'s synchronous first slice — every ordinary lot — has
        // already emitted through `onDone` and cleared the flag by here.
        if (!lotPanelRun) { panelSettleEmit = null; emitItemsResolved(); }
        return;
      }
      const { index, factory, placeholder } = factories[fi++];
      const raw = factory();
      originalItems[index] = raw;
      const item = viewItem(raw, index);
      if (filterView(raw, index) !== raw) filterNarrowing = true;
      currentItems[index] = item;
      applyGridColumns([item]);
      const { card, ctrl, canvasWrapper, expandBtn } = buildCard(item, index, newItems.length);
      cardControllers[index] = ctrl;
      cardContainers[index] = canvasWrapper;
      cardExpandBtns[index] = expandBtn;
      pendingFactoryCount--;
      placeholder.replaceWith(card);
      emitItemResolved(++resolvedCount);
      // Coalesced, not per resolution — see scheduleLegendRebuild.
      scheduleLegendRebuild();
      // This factory's dies just joined originalItems — refresh the lot-wide
      // 'value'-mode range so cards already on screen widen to include it too.
      // Coalesced: a burst of factories resolving together does one pass.
      scheduleSharedValueRangeSync();
      // If this item introduced per-wafer findings and no panel exists yet, create it now.
      if (!gallerySummaryPanelEl && !summaryPanelOpts?.placement && item.statsSummary?.findings.length) {
        gallerySummaryPanelEl = createSummaryPanelEl('right', EDGE_GUTTER, container.ownerDocument, onFindingMenu);
        gallerySummaryPanelEl.style.maxHeight = 'calc(100vh - 80px)';
        gallerySummaryPanelEl.style.position  = 'sticky';
        gallerySummaryPanelEl.style.top       = '8px';
        gallerySummaryPanelEl.style.flexDirection = 'column';
        gallerySummaryPanelEl.style.display   = 'none';
        const placement = summaryPanelOpts?.placement ?? 'right';
        if (placement === 'left') {
          bodyEl.insertBefore(gallerySummaryPanelEl, gridEl);
        } else {
          bodyEl.appendChild(gallerySummaryPanelEl);
        }
        // Initial render into the hidden panel so content is ready when opened.
        renderGallerySummaryPanel();
        refreshLotSummaryButton();
      }
      // NOT refreshed per resolution, even while open. renderLotSummaryContent
      // pools every die of every resolved item and recomputes the bin, region
      // and per-test sections from that pool, so following each resolution costs
      // k x dies-per-wafer on the kth card — the dominant quadratic on this
      // path. Measured in Chrome on 50 wafers x 8,000 dies x 50 tests: 175 s of
      // panel renders, an 11.3 s task, and only 41 of 50 cards inside three
      // minutes; the same load with the panel settled once is 7.7 s end to end
      // with no task over 500 ms.
      //
      // So the lot panel describes the lot once the lot is in (above), not a
      // growing prefix of it. Nothing is lost while loading: the panel is
      // rendered at mount, the toolbar's own toggle re-renders on open, and a
      // prefix panel was never a figure anyone should act on anyway — its
      // header names the full lot the caller passed while its sections would
      // tally only the wafers resolved so far.
      refreshLotSummaryButton();
      setTimeout(resolveNext, 0);
    }
    if (factories.length > 0) setTimeout(resolveNext, 0);
    else emitItemsResolved(); // nothing to resolve — already settled
  }

  // originalItems is already populated (see its declaration) — factories fill their
  // slots in as they resolve via resolveNext.
  // If the initial plotMode is already a stacked mode, aggregate immediately.
  if (STACKED_MODES.has(sharedOpts.plotMode!) && activeItems().length > 0) {
    const extra = stackedSharedOpts(sharedOpts.plotMode!);
    sharedOpts = { ...sharedOpts, ...extra };
    buildCards(buildStackedItems(sharedOpts.plotMode!));
  } else {
    buildCards(throughFilter(items));
  }
  // A filter the host restored is applied as soon as the filter has loaded.
  if (options.insights?.filter !== undefined) void ensurePageFilter();
  // The first refreshGalleryWarnings ran before buildCards resolved the
  // gallery-wide bin colours, so it could not yet know whether bins share one.
  refreshGalleryWarnings();

  // Recompute column count when the gallery body width changes (window resize,
  // summary panel open/close, etc.). Only active in auto mode (currentColumns == null).
  // Deferred to the next frame for the same reason chartShell's observeResize
  // is (see its comment): the callback writes layout back onto the observed
  // element, which during delivery is what drops notifications.
  let gridResizeQueued = 0;
  const gridResizeObserver = new (container.ownerDocument.defaultView ?? window).ResizeObserver(() => {
    if (gridResizeQueued) return;
    const win = container.ownerDocument.defaultView ?? window;
    gridResizeQueued = win.requestAnimationFrame(() => {
      gridResizeQueued = 0;
      if (currentColumns == null) applyGridTemplate();
    });
  });
  gridResizeObserver.observe(gridEl);

  // Publishes the sticky header's height so a sticky band below it (the Insights tab bar) can stick under the header rather than
  // behind it. The header's height changes as its toolbar wraps. Set synchronously too, since observers report after layout.
  const publishStickyTop = (): void => { container.style.setProperty('--wmap-sticky-top', `${stickyHeaderEl.offsetHeight}px`); };
  publishStickyTop();
  const stickyHeaderObserver = new (container.ownerDocument.defaultView ?? window).ResizeObserver(publishStickyTop);
  stickyHeaderObserver.observe(stickyHeaderEl);

  // Initial gallery summary panel render
  if (gallerySummaryPanelEl) renderGallerySummaryPanel();

  // ── Detached windows ─────────────────────────────────────────────────────────
  // Non-modal: the gallery grid stays fully interactive while any number of
  // cards are detached into their own floating windows (an engineer comparing
  // several wafers at once). See DetachedWindow above and buildCards()'s
  // unlinkAllDetachedWindows() call for what happens when the grid rebuilds.

  /** Replace a grid card's live canvas with a small "detached" placeholder —
   * the card's own controller was destroyed at detach time (its popup window
   * has the only live view of that wafer while detached), so the grid slot
   * needs *something* occupying its layout space until reattach. */
  /**
   * `inOwnWindow` says which path actually ran. The copy used to be the fixed
   * string "Detached — open in its own window", which is accurate for a real
   * popup and wrong for the in-page fallback: with popups blocked the wafer
   * opens in a floating window inside this same page, and the vacated card
   * still described an outcome that had not happened. The caller knows which
   * it got, so it passes that in rather than the card guessing.
   *
   * "Detached" also went — it is implementation vocabulary. The user's model
   * is that the wafer was opened somewhere, not that it was reparented.
   */
  function showDetachedPlaceholder(cardIndex: number, inOwnWindow: boolean): void {
    const wrapper = cardContainers[cardIndex];
    if (!wrapper) return;
    wrapper.innerHTML = '';
    Object.assign(wrapper.style, { alignItems: 'center', justifyContent: 'center' });
    const note = container.ownerDocument.createElement('span');
    note.textContent = inOwnWindow
      ? 'Opened in its own window'
      : 'Opened in the wafer viewer';
    Object.assign(note.style, { color: CLR.label, fontSize: FONT.body, textAlign: 'center', padding: '0 12px' });
    wrapper.appendChild(note);
  }

  function openWindowForCard(cardIndex: number, item: WaferMapDisplayItem): void {
    // This intentionally looks different from renderWaferMap's own "Expand"
    // (a modal with wmap's own drawn chrome) — a real popup's OS/browser
    // title bar can't be suppressed or restyled, only sized. See
    // `openDetachWindow`'s own doc comment (toolbar.ts) for the full
    // rationale and the possible future change (forcing the
    // `openFloatingWindow` fallback branch everywhere) that was deliberately
    // not taken, and why.
    //
    // Guard re-entrancy — other callers (e.g. the findings-index row) could
    // race a double-open on the same card.
    for (const w of detachedWindows.values()) if (w.cardIndex === cardIndex) return;

    const label = waferDisplayLabel(item, cardIndex);
    const id = nextWindowId++;
    // The grid card's own current view state (plot mode, active test, etc.)
    // — read before it's destroyed below, so the detached window opens
    // showing the same thing the card was, not the gallery's shared default.
    const liveOptions = cardControllers[cardIndex]?.getOptions();

    const popupWin = openDetachWindow(label);
    // A real popup: full OS-window behaviour, can be dragged outside the host
    // window's own bounds. Falls back below when unavailable (a blocked
    // popup — e.g. Tauri's WebView, where window.open() silently returns null
    // — and no custom setDetachWindowOpener is registered).
    if (popupWin) {
      const doc = popupWin.document;
      // A window.open('', ...) popup already has a valid, empty document (with
      // <html><head></head><body></body></html>) — document.write() is
      // unnecessary here and, in at least some engines, appears to leave the
      // document in a state where later ResizeObserver callbacks silently stop
      // firing. Building directly via DOM APIs avoids that risk entirely.
      doc.title = label;
      Object.assign(doc.documentElement.style, { height: '100%' });
      // A popup starts as a bare, unstyled document — it never gets the host
      // page's own font/CSS reset, so set the library's own font stack
      // explicitly rather than silently falling back to the browser default.
      // Its ground and text come from the copied tokens below, the map area's own, so the
      // header above the map is never the browser's white on a dark theme.
      Object.assign(doc.body.style, {
        margin: '0', height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column',
        fontFamily: FONT.family, background: CLR.canvasBg, color: CLR.text });
      // The popup's documentElement has none of the host page's --wmap-* theme
      // values (it's an unrelated document) — copy them across, and keep them
      // synced with later host theme changes (see syncWmapPopupTheme's own doc
      // comment). Read from the gallery's own render container, not
      // document.documentElement — getComputedStyle resolves the full cascade
      // *down to* that element, so this also picks up a --wmap-* override set
      // on some nearer ancestor of the container rather than on <html> itself
      // (a host that only themes its own widget wrapper, not the whole page).
      // Reading from documentElement would silently miss that and copy the
      // fallback defaults instead.
      copyWmapThemeTokens(container, doc.documentElement);
      const stopThemeSync = syncWmapPopupTheme(container, doc.documentElement, () => ctrl.setOptions({}));

      // In-content banner: the OS window/tab title is the only "title bar" a real
      // popup has, and some hosts (e.g. a decoration-less Tauri window) may not
      // show it at all — this guarantees the unlinked notice (see
      // unlinkAllDetachedWindows) is visible regardless of OS chrome.
      const banner = doc.createElement('div');
      banner.dataset.wmapWindowBanner = '1';
      banner.textContent = label;
      Object.assign(banner.style, {
        display: 'none', padding: `${SPACE.sm} ${SPACE.xl}`, fontSize: FONT.body, fontWeight: '700',
        background: CLR.warnBg, color: CLR.warnText, borderBottom: `1px solid ${CLR.warnBorder}`, flexShrink: '0' });
      markRoot(banner);
      doc.body.appendChild(banner);

      const popupBody = doc.createElement('div');
      Object.assign(popupBody.style, { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' });
      markRoot(popupBody);
      doc.body.appendChild(popupBody);

      // Persistent identity header — unlike the (conditional, warning-styled)
      // unlink banner above, this is always visible: a real popup otherwise
      // relies solely on the OS window title bar for identity, which some
      // embedded hosts (a decoration-less Tauri window) don't show at all.
      // Same header+chevron pattern as the grid card, in this doc's own
      // document (a popup is a different Document than the page it opened
      // from — every element here must be created via `doc`, not the bare
      // global, or it silently belongs to the wrong document).
      const { wrap: identityWrap, metaPanel } = buildIdentityHeaderRow(doc, label, item.wafer.metadata ?? undefined);
      const headerRow = doc.createElement('div');
      Object.assign(headerRow.style, {
        display: 'flex', alignItems: 'center', padding: `${SPACE.md} ${SPACE.lg} ${SPACE.sm}`,
        borderBottom: `1px solid ${CLR.menuBorder}`, flexShrink: '0', gap: SPACE.sm });
      headerRow.appendChild(identityWrap);
      popupBody.appendChild(headerRow);

      const mapContainer = doc.createElement('div');
      Object.assign(mapContainer.style, {
        position: 'relative', flex: '1', minHeight: '0', overflow: 'hidden', display: 'flex', flexDirection: 'column' });
      if (metaPanel) mapContainer.appendChild(metaPanel);
      popupBody.appendChild(mapContainer);

      // A real window is sized by the operating system, but a script may resize one it opened: widen
      // it by what the Summary panel takes, so the map keeps its size, and narrow it again on close.
      let widened = 0;
      const ctrl = buildDetachedController(mapContainer, item, undefined, liveOptions, (open, px) => {
        const by = open ? px : -widened;
        try { popupWin.resizeBy(by, 0); widened = open ? px : 0; } catch { /* a window that cannot be resized stays as it is */ }
      });

      const closePollId = setInterval(() => { if (popupWin.closed) handlePopupClosed(id); }, 400);
      popupWin.addEventListener('pagehide', () => handlePopupClosed(id));

      detachedWindows.set(id, {
        id, ctrl, cardIndex, label, closePollId, stopThemeSync,
        close: () => { if (!popupWin.closed) popupWin.close(); },
        setTitle: (text) => {
          doc.title = text;
          banner.textContent = text;
          banner.style.display = 'block';
        } });
    } else {
      // Fallback: window.open() is unavailable (blocked popup, or an embedded
      // host like Tauri where it silently returns null) and no host opener is
      // registered. Rather than silently doing nothing, fall back to the
      // in-page non-modal floating window (openFloatingWindow) — the same
      // primitive the user-guide window uses. It can't be dragged outside the
      // host window's own bounds, but the detach feature stays usable instead
      // of being dead in every embedded host with no window.open() support.
      const handle = openFloatingWindow({
        title: label,
        onClose: () => handlePopupClosed(id),
        anchor: container });
      handle.contentWrap.style.flexDirection = 'column';
      augmentOverlayTitleWithMetadata(handle, label, item.wafer.metadata ?? undefined);
      const ctrl = buildDetachedController(handle.contentWrap, item, undefined, liveOptions, roomForPanel(handle));

      detachedWindows.set(id, {
        id, ctrl, cardIndex, label, closePollId: null,
        close: () => handle.close(),
        setTitle: (text) => {
          const titleEl = handle.box.querySelector<HTMLElement>('[data-wmap-window-title]');
          // Native `title` deliberately, and one of the few places it belongs:
          // this heading is `text-overflow: ellipsis`, and the browser showing the
          // full untruncated string on hover is precisely the wanted behaviour —
          // not a themed hint. Mirrors openOverlay's own `titleEl.title`.
          if (titleEl) { titleEl.textContent = text; titleEl.title = text; }
        } });
    }

    // Destroy the grid slot's own controller — the detached window is now the
    // only live view of this wafer. cardContainers[cardIndex] is left in
    // place (it's the card's layout box) but its content becomes a placeholder.
    cardControllers[cardIndex]?.destroy();
    cardControllers[cardIndex] = null;
    showDetachedPlaceholder(cardIndex, popupWin !== null);
    updateExpandBtn(cardIndex);
  }

  /**
   * Build the fresh renderWaferMap instance shared by the real-popup and
   * in-page-fallback detach paths, and the Insights tab's "open this wafer"
   * click. `testNumber`, when given (only from the Insights tab's boxplot
   * leaf-row click), opens straight into value mode on that test — matching
   * what the user was already looking at — instead of the gallery's shared
   * plot mode; omitted (the detach-window paths) leaves plot mode untouched.
   */
  function buildDetachedController(
    container: HTMLElement, item: WaferMapDisplayItem, testNumber?: number,
    /**
     * The source grid card's own live `getOptions()` snapshot — passed by
     * `openWindowForCard` so a card the user had switched to e.g. value mode
     * individually (different from the gallery's shared default) opens its
     * detached window in that same mode, rather than always reverting to
     * `sharedOpts`. Omitted by `openWafer` (findings/boxplot drilldown),
     * which opens an arbitrary lot wafer that may not have a live grid card
     * at all — see its own doc comment for why that one intentionally always
     * uses the gallery's shared mode instead.
     */
    liveOptions?: Partial<CardViewOptions>,
    /** Told when the Summary panel opens or closes, so the box can make room for it. */
    onSummaryPanelChange?: (open: boolean, widthPx: number) => void,
  ): CardController {
    const baseViewOptions = item.viewOptions ? { ...sharedOpts, ...item.viewOptions } : sharedOpts;
    const withLive = liveOptions ? { ...baseViewOptions, ...liveOptions } : baseViewOptions;
    const withMode = testNumber !== undefined
      ? { ...withLive, plotMode: 'value' as const, activeTest: testNumber }
      : withLive;
    // An expanded wafer ALWAYS carries its own legend, whatever the gallery is
    // doing. It is a window or a modal — the lot legend either does not exist
    // there or sits behind a backdrop — so there is nothing to inherit the key
    // from and nothing else offering the bin-highlight control. This overrides
    // `liveOptions`, which is a snapshot of the source card and would otherwise
    // carry the gallery's suppressed state straight into the detached view.
    const viewOptions = { ...withMode, showLegend: true, legendPosition: currentLegendStyle };
    const ctrl = renderWaferMapCard(container, item, {
      viewOptions,
      showTooltip:     true,
      padding:         cardPadding,
      statsSummary:    item.statsSummary,
      testValueOffer:  findingsNotice,
      onSaveImage:     options.onSaveImage,
      onSaveText:      options.onSaveText,
      downloadFilename: options.downloadFilename,
      onClick:         item.onClick,
      onSelect:        cardOnSelect(item, false),
      insights:        cardInsights,
      // This view is already detached into its own window (a real popup or
      // the in-page fallback) — there is nowhere sensible for it to "expand"
      // to, so suppress both the toolbar button and the `E` key entirely
      // rather than relying only on the runtime setExpandVisible(false)
      // below, which hides the button but does not gate the keyboard
      // shortcut (see renderWaferMap.ts's onKeyDown — it checks
      // showExpandButton, not the button's current visibility).
      showExpandButton: false,
      onSummaryPanelChange,
      // Both callers (the real-popup path and the in-page floating-window
      // fallback, see openWindowForCard) now build their own persistent
      // expandable identity header before calling this function — the
      // standalone corner badge would just duplicate it.
      showIdentity: false });
    ctrl.setViewControlsVisible(true);
    ctrl.setSummaryVisible(true);
    ctrl.setExpandVisible(false);
    return ctrl;
  }

  /** Cleanup shared by both the popup's own OS-level close and the card's
   * reattach-button click. If still linked to a live grid slot, rebuilds that
   * slot's card fresh from the item as the host supplied it, so the card
   * rejoins the gallery: its plot mode, palettes and overlays are the gallery's
   * shared options again, as for every other card. If unlinked, there is no
   * slot to rebuild and the popup's controller is simply released.
   *
   * This used to read the window's live options back and store them on the
   * item as its per-card `viewOptions`. Those overrides win over the shared
   * options every time the card is built, so a card reattached in soft-bin mode
   * stayed soft-bin — and in a palette the gallery no longer used — under a
   * gallery bar and legend strip describing hard bins: one card on screen
   * mislabelled. It also replaced any per-card overrides the host had set. */
  function handlePopupClosed(id: number): void {
    const win = detachedWindows.get(id);
    if (!win) return; // already handled — poll/pagehide race, or reattach-button already ran this
    detachedWindows.delete(id);
    if (win.closePollId != null) clearInterval(win.closePollId);
    win.stopThemeSync?.();
    win.ctrl.destroy();

    if (win.cardIndex === null) return; // unlinked — no grid slot to rebuild

    const cardIndex = win.cardIndex;
    const item = currentItems[cardIndex];
    if (!item) return; // defensive — shouldn't happen while linked
    const { card, ctrl, canvasWrapper, expandBtn } = buildCard(item, cardIndex, currentItems.length);
    cardContainers[cardIndex]?.parentElement?.replaceWith(card);
    cardControllers[cardIndex] = ctrl;
    cardContainers[cardIndex] = canvasWrapper;
    cardExpandBtns[cardIndex] = expandBtn;
  }

  /** Reattach-button click: close the detached window/box (which re-enters
   * this module via `handlePopupClosed` through the poll/pagehide/onClose
   * path — but we drive it here directly for an immediate response instead of
   * waiting on the poll, for the real-popup case). */
  function reattachOrDiscard(id: number): void {
    const win = detachedWindows.get(id);
    if (!win) return;
    win.close();
    handlePopupClosed(id);
  }

  /** Mark every currently open window as no longer tied to a grid slot, ahead of
   * a buildCards() rebuild. The window's own canvas/controller/toolbar keep
   * working exactly as before — only its "reattachable" relationship is lost,
   * since the rebuilt grid may no longer have an equivalent slot for it (e.g. a
   * stacked-mode transition collapsing many per-wafer cards into fewer aggregate
   * ones). The title/banner are updated so the user understands why the
   * reattach affordance is gone; the window can still be closed manually. */
  function unlinkAllDetachedWindows(): void {
    for (const win of detachedWindows.values()) {
      if (win.cardIndex === null) continue; // already unlinked
      win.cardIndex = null;
      win.setTitle(`${win.label} — unlinked from gallery`);
    }
  }

  // ── Gallery PNG download ───────────────────────────────────────────────────

  /** Draw every card that skipped drawing while off screen. Anything that
   *  captures the cards' canvases (the PNG below, printing) calls this first,
   *  or it would capture blank cards. */
  function drawAllCards(): void {
    for (const ctrl of cardControllers) ctrl?.drawPendingNow();
  }
  // Printing captures each canvas as it is, so the whole grid is drawn first.
  const printWindow = container.ownerDocument.defaultView ?? window;
  printWindow.addEventListener('beforeprint', drawAllCards);

  function downloadGalleryPng(): void {
    drawAllCards();
    // Cards without a legend of their own get the lot's above the grid, as on screen. Otherwise each card's picture is
    // the one it saves itself, which carries its legend or colour bar even where the card is too small to show it.
    const legend = perCardLegend ? undefined : lotLegend();
    // A wafer the page filter drops has no card on screen, and none in the picture.
    const cards = [...gridEl.querySelectorAll<HTMLCanvasElement>('canvas')]
      .filter(c => c.closest<HTMLElement>('.wmap-gallery-card')?.style.display !== 'none');
    const canvases = cards.map(c => (legend ? undefined : savedImageOf.get(c)?.()) ?? c);
    if (!canvases.length) return;
    const N      = canvases.length;
    const cols   = Math.ceil(Math.sqrt(N));
    const rows   = Math.ceil(N / cols);
    const cellW  = canvases[0].width;
    const cellH  = canvases[0].height;
    const gap    = 8;
    // The CONTAINER's view, not the opener's: this composite export runs for a
    // gallery that may be living in a detached popup on another display, and
    // the opener's ratio would size the sheet for the wrong screen.
    const dpr    = (container.ownerDocument.defaultView ?? window).devicePixelRatio || 1;
    const headerH = Math.round(26 * dpr);
    const fontSize = Math.round(12 * dpr);
    const off   = container.ownerDocument.createElement('canvas');
    off.width   = cols * cellW + (cols - 1) * gap;
    off.height  = rows * (cellH + headerH) + (rows - 1) * gap;
    const ctx   = off.getContext('2d')!;
    // Composite export follows the on-screen theme (resolve once from the grid).
    const gTheme = resolveCanvasTheme(gridEl);
    ctx.fillStyle = gTheme.background;
    ctx.fillRect(0, 0, off.width, off.height);
    canvases.forEach((c, i) => {
      const col   = i % cols;
      const row   = Math.floor(i / cols);
      const x     = col * (cellW + gap);
      const y     = row * (cellH + headerH + gap);
      const label = cards[i].closest('.wmap-gallery-card')?.querySelector<HTMLElement>('span')?.textContent ?? '';
      ctx.fillStyle = gTheme.surface;
      ctx.fillRect(x, y, cellW, headerH);
      ctx.fillStyle = gTheme.text;
      ctx.font      = `700 ${fontSize}px system-ui, sans-serif`;
      ctx.textAlign    = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + Math.round(10 * dpr), y + headerH / 2, cellW - Math.round(20 * dpr));
      ctx.drawImage(c, x, y + headerH);
    });
    // Cards share one plot mode, so any rendered card's title names them all.
    const title = cardControllers.find(c => c != null)?.getExportTitle();
    const save = (image: HTMLCanvasElement): void => {
      image.toBlob(blob => {
        if (blob) saveImageBlob(blob, ['gallery', title].filter(Boolean).join(' '), exportHooks.onSaveImage);
      });
    };
    if (!legend) { save(off); return; }
    off.dataset.wmapPixelRatio = String(dpr);
    save(composeChartPng(off, {
      card: legendEl,
      title: legend.caption,
      decor: {
        ...(legend.yield ? { caption: `${yieldText(legend.yield)} · ${yieldPopulationText(legend.yield)}` } : {}),
        legend: legend.entries.map(e => ({
          color: e.color,
          label: `${e.label}  ${e.count.toLocaleString()}${e.percent === undefined ? '' : ` (${fmtLegendPercent(e.percent)})`}` })) } }));
  }

  // ── Controller ─────────────────────────────────────────────────────────────

  return {
    setItems(newItems: Array<WaferMapDisplayItem | WaferMapDisplayItemFactory>): void {
      // A test-value run in progress analyses the items being replaced.
      cancelTestValueRun();
      originalItems = newItems.map(it => (typeof it === 'function' ? null : it) as WaferMapDisplayItem);
      const mode = sharedOpts.plotMode!;
      if (STACKED_MODES.has(mode)) {
        // If factories are still pending, keep the raw gallery build alive and let
        // the final factory resolution promote the gallery into stacked mode.
        const hasPendingFactories = newItems.some(it => typeof it === 'function');
        if (hasPendingFactories) {
          buildCards(throughFilter(newItems));
        } else {
          // Refresh lotSize and valueRange in case the wafer count changed.
          const extra = stackedSharedOpts(mode);
          sharedOpts = { ...sharedOpts, ...extra };
          buildCards(buildStackedItems(mode));
        }
      } else {
        buildCards(throughFilter(newItems));
      }
      reanalyseFiltered();
    },

    setOptions(partial: Partial<WaferViewOptions>): void {
      updateShared(partial, { fireCallback: false });
    },

    getOptions(): WaferViewOptions {
      return toPublicViewOptions(sharedOpts);
    },

    setFindingsNotice(notice: FindingsNotice | undefined): void {
      hostFindingsNotice = notice;
      renderGallerySummaryPanel();
    },

    setColumns(cols: number | undefined): void {
      setColumnsState(cols);
    },

    getBinColors(): BinColors {
      return sharedOpts.binColors ?? lotBinColors();
    },

    setLotStatsSummary(summary: LotStatsSummary | undefined): void {
      // The host's summary replaces the lot a run in progress would write.
      cancelTestValueRun();
      currentLotStats = summary;
      reanalyseFiltered();
      // Lot analysis raises its own advisories (an option correction, say),
      // so a summary arriving late can introduce warnings the bar has not shown.
      refreshGalleryWarnings();
      if (gallerySummaryPanelEl) renderGallerySummaryPanel();
      refreshLotSummaryButton();
    },

    openUserGuide: () => openGuideWindow(),

    destroy(): void {
      stopWatchingTheme();
      unregisterGuideOpener();
      plotStore.flush();
      cancelTestValueRun();
      buildGeneration++; // cancel any pending factory resolvers
      printWindow.removeEventListener('beforeprint', drawAllCards);
      container.ownerDocument.removeEventListener('keydown', onColumnsKey);
      galleryReader.destroy();
      // Same reason as the queued resize frame below: a staged lot-panel render
      // would otherwise keep waking up and appending to a torn-down panel.
      lotPanelRun?.cancel();
      lotPanelRun = null;
      // A gallery being torn down never settles, so a build still waiting on
      // the panel is dropped rather than reported — the same rule the
      // generation guard applies to every other deferred callback here.
      panelSettleEmit = null;
      // Close every open popup (linked or already-unlinked) and release its
      // controller — unlike a linked grid card, a detached card's own controller
      // was already destroyed at detach time, so there's no grid-side destroy
      // loop that would otherwise reach it.
      for (const win of [...detachedWindows.values()]) {
        if (win.closePollId != null) clearInterval(win.closePollId);
        win.close();
        win.ctrl.destroy();
      }
      detachedWindows.clear();
      for (const ctrl of cardControllers) if (ctrl) ctrl.destroy();
      cardControllers = [];
      getOpenMenu()?.remove();
      gridResizeObserver.disconnect();
      stickyHeaderObserver.disconnect();
      stopFollowingBackdrop();
      // Cancel any frame still queued by that observer, or it fires against a
      // torn-down gallery after destroy().
      if (gridResizeQueued) {
        (container.ownerDocument.defaultView ?? window).cancelAnimationFrame(gridResizeQueued);
        gridResizeQueued = 0;
      }
      container.ownerDocument.removeEventListener('click', closeOpenMenu, true);
      window.removeEventListener('blur', onWindowBlur);
      disposeOverlayZ();
      // Shared singleton — hide, never destroy (other instances may use it).
      hideTooltip();
      // Removes stickyHeaderEl and everything under it — the chrome row (identity
      // pill + toolbar) and the bin legend — so no empty node is left behind in
      // `container`.
      stickyHeaderEl.remove();
      bodyEl.remove();
      gallerySummaryPanelEl?.remove();
      galleryDestroyed = true;
      filterAnalysisRun++;
      clearTimeout(bandTimer);
      filterBand?.el.remove();
      insightsTab?.destroy();
    } };
}
