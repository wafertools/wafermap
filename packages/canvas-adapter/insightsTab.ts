// Insights — full-takeover chart/stats suite (Overview, Distributions,
// Correlation sub-tabs), extracted from the former analysisTab.ts and
// extended with an Overview sub-tab. Findings are deliberately NOT one of
// these sub-tabs — a finding's entire value is click-to-highlight-on-map,
// which cannot work inside a full takeover of the map; see summaryPanel.ts's
// always-docked Summary panel for that (and for a compact, always-available
// view of the same yield/bin/ring/quadrant/test-value numbers this tab
// charts — both read `buildRegionYieldData`/`StatsSummary.stats.*` directly,
// so the two surfaces can overlap without ever disagreeing).
//
// Grouping ("Group by") naturally disappears for a single-wafer host: with
// one item, `buildFacetTable` never finds a splittable field (every value
// is unique-per-item by definition), so the control just doesn't render —
// no special-casing needed here for single- vs multi-wafer hosts.
//
// Distributions' group scope is shared across capability, boxplot and
// histogram (`activeSectionGroup`/`selectGroupEverywhere`), the same way the
// selected test and the axis toggles already were. Each panel still RENDERS
// the scope in the way that suits it — capability narrows to it, the boxplot
// drills into it, the histogram emphasises it against the others — but the
// three can no longer be describing different populations at once, which they
// were by default, from the first render, whenever "Group by" was set.

import { scrollPageBy, scrollParentOf } from './scrollPlace.js';
import { LotModel } from '../stats/lotModel.js';
import type { Die, PositionedDie } from '../core/dies.js';
import { divergingColor, type ReaderColors } from './charts/divergingScale.js';
import type { Wafer } from '../core/wafer.js';
import type { LotStatsSummary, StatsSummary } from '../stats/types.js';
import { LEVEL_WORD } from '../stats/presentation.js';
import { buildFacetTable, facetValueOf, FACET_NONE_VALUE, DEFAULT_FACET_CURATION, type FacetCuration, type FacetItem } from '../stats/facets.js';
import { mergeTestDefs } from '../stats/mergeTestDefs.js';
import { binFieldOf, isParametricTest, type TestDef } from '../renderer/buildWaferMap.js';
import { dieFailsTest, hasJudgeableTests, testsForPassKind, buildTestPassRateData, type TestPassKind } from '../stats/testPassRate.js';
import { fmt } from '../renderer/fmt.js';
import { testLabel } from '../renderer/testLabel.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';
import { waferPopulation } from './chartPopulation.js';
import { openDrilldownMenu, openPlotOver } from './drilldown.js';
import { plotStoreFor, type PlotStore } from './plotStore.js';
import { type PlotFilter, type PlotSpec } from '../stats/plotSpec.js';
import type { SavedFilter } from '../stats/filterFile.js';
import { createPageFilter, type PageFilterController } from './pageFilter.js';
import { reportAnalysisFailure } from './testValueOffer.js';
import { bandButton as makeBandButton, filterKeepsNothing } from './filterButton.js';
import { passBinsLabel as describePassBins } from '../core/passBins.js';
import type { BinColors } from '../renderer/binColors.js';
import { describeWaferPopulation, populationStat } from '../stats/population.js';
import { LEADING, ALPHA, SPACE, EDGE_GUTTER, FONT, CLR, RADIUS, SHADOW, controlStyle, wireControlHover, wireTooltip, importanceMark, type SaveImageHandler, type SaveTextHandler } from './toolbar.js';
import { ICONS } from './icons.js';
import { renderCapabilityPanel } from './charts/capability.js';
import { renderGroupComparisonPanel } from './charts/groupComparison.js';
import { renderCommonalityPanel } from './charts/commonality.js';
import { rankCommonality } from '../stats/commonality.js';
import { buildCorrelationMatrix, demeanWithinGroups } from '../stats/correlation.js';
import { renderPatCard } from './charts/patCard.js';
import { renderDifferenceMapPanel } from './differenceMapPanel.js';
import type { RenderableWaferMap } from './renderWaferMap.js';
import type { SweepSpec } from '../stats/sweep.js';
import { renderCorrelationPanel } from './charts/correlation.js';
import { createCardColumns } from './charts/cardColumns.js';
import { observeResize, chartSwatchCss, cardFrameStyle, pairCards, setCardReportHook, type CardReportHook, makeChartGridWrap, makeLabeledSelect, makeLinkedGroupSelect, makeLinkedTestSelect, makeWaferSelect, makeTestSelect, isExpandedCard, makeLinkedAxisPrefs, onRepaint, repaintCards, quietOf, makeToggle, limitLines, limitExtent, shouldIncludeLimitsByDefault, hasBothLimitKinds, type AxisPrefs, type WaferContextMenuHandler } from './charts/chartShell.js';
import { maxOf, minOf } from '../core/utils.js';
import { buildYieldData, buildYieldDataCombined } from '../stats/yield.js';
import { buildLotTestSectionSteps, buildLotFunctionalSection, buildMetadataStripBox } from './summaryPanel.js';
import { afterPaint, runChunked } from './chunked.js';
import { buildRegionYieldData, buildRingRegions, buildQuadrantRegions, buildReticlePositionRegions, diesInRegion, type RegionYieldDatum } from '../stats/regions.js';
import { renderDataSection, type DataView } from './dataTab.js';
import type { ColumnFilter } from './virtualTable.js';
import { sourceFromDies, toPlotItems } from './plotItems.js';
import { rankTestsByWaferSpread } from '../stats/testsByWafer.js';
import { binShiftRule, SHIFT_MIN_DIES, SHIFT_MIN_PASSING, testShiftsByBinSteps, type TestShiftsByBin } from '../stats/binShifts.js';
import { binsSentence, ITEM_GROUP, OVERVIEW_GROUP_LABELS, type OverviewGroup, largestCount, siteFailRates, testsBehindBins, testsOutsideLimits, behindBinsRule, outsideLimitsRule, siteRule, type TableDieRule, testsSentence, binShiftSentence, shiftText, whereSentence, whySentence, yieldSentence } from '../stats/overview.js';
import { renderPlotCard, type CardChoice } from './plotCard.js';
import type { SelectInfo } from './charts/plotChart.js';
import { orderFieldValues, axisValues, sentenceTitle, type PlotContext, type PlotItem, type PlotPoint } from '../stats/plotData.js';
import type { CardSpec } from '../stats/cardSpec.js';
import { buildSynthesis, synthesisKey, type SynthesisItem, type SynthesisTarget } from '../stats/synthesis.js';
import { watchTheme } from './themeWatch.js';
import { showPicturesAgain } from './observeResize.js';
import { resolveCanvasTheme } from './canvasTheme.js';
import { followBackdrop } from './backdrop.js';
import { pointedTests, worthItems } from '../stats/worthItems.js';
import { commonPassBins } from '../core/passBins.js';
import { renderRegionYieldDiagram } from './charts/regionYieldDiagram.js';

/** How many tests the Distributions grid draws: the ones whose wafers differ most. */
const TESTS_BY_WAFER = 12;

export type InsightsView = 'overview' | 'distributions' | 'correlation' | 'sweeps' | 'data' | 'plot';

/** Public option shape for `RenderOptions.insights`/`GalleryOptions.insights`. */
/** @internal The event a report sends the Distributions tab to show one test (`reportCharts.ts`). */
/** Between the keys in `data-wmap-worth-keys`: a keys may hold spaces (a wafer field's name), never this. */
const WORTH_KEY_SEPARATOR = '\u001f';

export const REPORT_SET_TEST = 'wmap:report-set-test';

export interface InsightsOptions {
  /**
   * Show an "Insights" tab in the toolbar and a Maps | Insights switch. Selecting it replaces the canvas/
   * grid with wmap's own chart suite across three sub-tabs — Overview
   * (yield, bins, ring/quadrant yield), Distributions
   * (process capability, boxplot, histogram), and Correlation (matrix +
   * scatter) — a Data tab (the scope as tables: statistics, dies, wafers, with CSV
   * export) and a Plot tab, where the reader's own plots and sweeps live. Default true with a toolbar
   * (a gallery always has one); `false` opts out.
   */
  enabled?: boolean;
  /** Which sub-tab is shown first. Default 'overview'. `'sweeps'` opens the My plots tab, where sweeps are drawn. */
  defaultView?: InsightsView;
  /**
   * @deprecated Sweeps are plots now: give them in `plots` as sweep plots, or read a sweeps file with
   * `readPlotsFile`. Each entry here is still drawn, as a sweep plot on the Plot tab (and offered on selected dies),
   * under the same `id`; a plot saved under that id takes precedence. The first use logs a notice.
   *
   * A sweep reads an ordered run of tests as a response curve rather than as independent tests, and measures the
   * PAIR: where the first two series cross, and how far apart they are at given levels. It carries no population:
   * the dies it aggregates are whatever the view is scoped to or the reader selected.
   *
   * ```ts
   * insights: { enabled: true, sweeps: [{
   *   id: 'power', title: 'Power Sweep',
   *   series: [
   *     { label: 'Rising',  tests: [1010, 1011, 1012], xValues: [0, 5, 10] },
   *     { label: 'Falling', tests: [1020, 1021, 1022], xValues: [0, 5, 10] },
   *   ],
   *   separationAt: [1.2, 2.5],
   * }] }
   * ```
   *
   * Range strings in `tests` (`"1010..1030"`) share the derived-test parser, so the syntax is one syntax library-wide.
   */
  sweeps?: SweepSpec[];
  /**
   * @deprecated With `sweeps`. Called with the id of a sweep from `sweeps` that the reader deletes on the Plot tab, so the
   * host stops supplying it (otherwise the next render brings it back). Plots deleted from `plots` arrive through
   * `onPlotsChange` like any other.
   */
  onRemoveSweeps?: (ids: string[]) => void;
  /**
   * The reader's saved plots: the recipes behind the **Plot** tab, in the order the reader keeps them. The
   * library never stores anything itself: hand the list in here (from a file, `localStorage`, a server) and keep
   * it current from `onPlotsChange`. A plot carries no population, so the same list works on any lot; one that
   * needs a test the open lot lacks is kept and shown greyed with the reason, never dropped.
   */
  plots?: PlotSpec[];
  /**
   * Called with the whole list after the reader adds, edits, duplicates, deletes or imports a plot (a burst of
   * typing is one call). Keep it, and pass it back as `plots` next time.
   */
  onPlotsChange?: (plots: PlotSpec[]) => void;
  /**
   * Choose a plots file to import, resolving to its text, or `null` when cancelled. Without it the Plot tab uses
   * the browser's own file input; a desktop host passes its native dialog.
   */
  onPickPlotsFile?: () => Promise<string | null>;
  /**
   * The host's report of charts: given, every chart card's ⋯ menu offers "Add to report" (or "Remove from report"), which
   * calls `toggle` with the chart's id (the one a report asks for it by) and title. Without it the row is not shown.
   */
  report?: CardReportHook;
  /**
   * The page filter to start with: conditions the wafers and dies of the gallery, the map and every Insights tab must
   * meet (one split, the edge ring, a range of a test), with `off` to keep them unapplied. It is one filter for all of
   * them: a wafer condition removes a wafer's card, a die condition draws the dies it drops dimmed on a map. It is view
   * state, like Group by: the reader edits it from the Filter button, it is shown above the view whenever it exists, and
   * it is never written into a plots file. Keep it from `onFilterChange` to restore it.
   */
  filter?: PlotFilter;
  /** Called with the filter after the reader applies, switches, or removes it (`undefined` once removed). */
  onFilterChange?: (filter: PlotFilter | undefined) => void;
  /**
   * Filters the reader has saved under a name, to start with (`SavedFilter`: `id`, `name`, `conditions`). The Filter
   * window lists them to load into the editor, and Export… / Import… move them as a `wafermap-filters` file
   * (`readFiltersFile` / `writeFiltersFile`). Read leniently, like a plots file: one that cannot be read is left out and
   * logged. Keep them from `onSavedFiltersChange`.
   */
  savedFilters?: SavedFilter[];
  /** Called with the whole list after the reader saves, deletes or imports a filter. */
  onSavedFiltersChange?: (filters: SavedFilter[]) => void;
  /**
   * Choose a filters file to import, resolving to its text, or `null` when cancelled. Without it the browser's own file
   * input is used; a desktop host passes its native dialog, as with `onPickPlotsFile`.
   */
  onPickFiltersFile?: () => Promise<string | null>;
  /**
   * Open the Insights view on mount instead of starting on the map/grid.
   * Default false — the tab is offered, the map is what you see first.
   *
   * Set this for an analysis-first surface, where the charts are the point and
   * the map is the secondary view. Symmetric with `summaryPanel.defaultOpen`.
   * The chart suite is a lazily-imported chunk, so opening it on mount also
   * pulls that chunk on load rather than on first click — worth knowing if the
   * page is otherwise weight-sensitive.
   */
  defaultOpen?: boolean;
}

export interface InsightsTabDeps {
  /** The charts' axis settings to start from: the host's `chart*` preferences (see `axisPrefsFromOptions`). */
  initialAxisPrefs?: AxisPrefs;
  /** Called when the reader changes an axis setting, so the renderer can report it as a preference. */
  onAxisPrefsChange?: (prefs: AxisPrefs) => void;
  /** The host's own wafer attributes (`attributes` on the render options): what Group by offers and calls each, the plot fields, the Wafers table's columns and the strip. Over the defaults. */
  attributes?: Record<string, FacetCuration>;
  /** The wafer field the charts are grouped by to begin with, and the reader's change of it: shared with the gallery's Arrange. */
  groupBy?: string;
  onGroupByChange?: (key: string | undefined) => void;
  /** Current gallery/single-wafer items — read fresh each render (a gallery's list can still be building). `null` entries (not-yet-built cards) are skipped. */
  getItems: () => Array<WaferMapDisplayItem | null>;
  /** Precomputed lot-level yield, when the host has one — reused directly instead of recomputing (see stats/yield.ts). Omit when there is no lot (e.g. a single wafer). */
  getLotStats?: () => LotStatsSummary | undefined;
  /**
   * The analysis What stands out beside the map is built from now: the lot's or the wafer's, and while the filter narrows,
   * the one over what it keeps (undefined while that is being worked out). Worth a look draws the same list from it.
   */
  getSynthesisSummary?: () => StatsSummary | LotStatsSummary | undefined;
  /** How the wafers shown are analysed when they have not been. Omitted: the Overview says so and offers nothing. */
  analysis?: {
    /** Whether every wafer is loaded and can be analysed. */
    possible: () => boolean;
    /** The host is analysing already, after a filter change or because the reader asked elsewhere. */
    pending: () => boolean;
    /** Analyses everything loaded. The host keeps the result, and `getSynthesisSummary` gives it from then on. */
    all: (onProgress: (done: number, total: number) => void) => Promise<void>;
    /** Analyses the wafers at these positions only, for a picked group. */
    some?: (positions: readonly number[], onProgress: (done: number, total: number) => void, signal: AbortSignal) => Promise<LotStatsSummary>;
  };
  /**
   * The host map's resolved bin colours (`View.binColors`, or the gallery's
   * gallery-wide assignment) — read fresh each render so a live palette change is
   * picked up, and so a bin is the same colour in a chart as on the map.
   */
  getBinColors: () => BinColors;
  /**
   * The reader's colour preferences (the map's value gradient and Reverse), read fresh each
   * render: a chart of a measured value takes the reader's gradient, as the maps do.
   */
  getReaderColors?: () => ReaderColors;
  /** Read fresh each render — used by the Overview tab's ring/quadrant regional yield cards. Default 4. */
  getRingCount: () => number;
  onSaveImage?: SaveImageHandler;
  /** Optional host hook for the Overview tab's test-values "Export CSV" button — see `saveTextFile` (toolbar.ts). */
  onSaveText?: SaveTextHandler;
  /**
   * Opens one wafer's detail view — omit to disable click-to-open (e.g. a
   * single-wafer host, where the only wafer is already the one on screen).
   * `testNumber`, when given (boxplot leaf-row clicks), asks the host to
   * open the map in test-value mode on that test rather than its default
   * plot mode — so opening from a specific test's boxplot row lands on that
   * same test instead of hard-bin mode.
   */
  openWafer?: (waferIndex: number, label: string, testNumber?: number, view?: 'bins') => void;
  /**
   * Shows `testNumber` on the host's own map, in test-value mode, and leaves
   * Insights — the single-wafer counterpart to `openWafer`.
   *
   * A single-wafer host (`renderWaferMap`) rightly passes no `openWafer`: the
   * only wafer there is to open is the one already on screen, and opening it
   * again in a modal would be two maps of one wafer. But a boxplot leaf click
   * carries a second, independent payload — the selected test — and *that*
   * half is as useful with one wafer as with twenty; without this the click was
   * simply inert, and the only route from "this test looks wrong" to seeing it
   * on the map was to leave Insights and find the test again in the toolbar's
   * plot-mode picker.
   *
   * Ignored when `openWafer` is set (a gallery opens the wafer, which already
   * lands on this test), and only consulted for a leaf row of the sole item.
   */
  focusTest?: (testNumber: number) => void;
  /**
   * A die row clicked in a table (the Data tab, or a table opened from a chart): show that die on its wafer's map, on
   * the test whose column was clicked. Omit where there is no map to go to; the rows are then not clickable.
   */
  locateDie?: (die: Die, waferIndex: number | undefined, testNumber?: number) => void;
  /** Default sub-tab shown on first render. Default 'overview'. */
  defaultView?: InsightsView;
  /** Sweep definitions to render in the Distributions view — see `InsightsOptions.sweeps`. */
  sweeps?: SweepSpec[];
  /** See `InsightsOptions.onRemoveSweeps`. */
  onRemoveSweeps?: (ids: string[]) => void;
  /**
   * The live list of saved plots, shared with the drilldown menu so a plot edited here is the one a right-click
   * opens. Created from `plots`/`onPlotsChange` when omitted.
   */
  plotStore?: PlotStore;
  plots?: PlotSpec[];
  onPlotsChange?: (plots: PlotSpec[]) => void;
  onPickPlotsFile?: () => Promise<string | null>;
  report?: CardReportHook;
  /**
   * Leaves Insights and shows a "What stands out" item on the map, as its row in the Summary panel does: a finding's dies,
   * or a test's value map with the dies it fails. Omitted ⇒ the Worth a look cards offer no Show on map.
   */
  /** Leaves Insights and shows an item on the map, as its row in the Summary panel does (`item` says how, for a test that differs between groups). */
  showOnMap?: (target: SynthesisTarget, item?: SynthesisItem) => void;
  /** The PAT card's Map the verdicts: back to the maps, coloured by PAT verdict. */
  showPatMap?: () => void;
  /** See `InsightsOptions.filter` and `onFilterChange`. */
  filter?: PlotFilter;
  onFilterChange?: (filter: PlotFilter | undefined) => void;
  /** Whether the tab row carries its own Filter button. A host whose chrome already has one (the gallery, the map) turns it off, so the button keeps one place. Default true. */
  showFilterButton?: boolean;
  /** The page filter the maps and the gallery share; created from `filter` and `onFilterChange` when omitted. */
  pageFilter?: PageFilterController;
  /** Opens the user guide. Rendered as an icon at the end of the tab row —
   *  while Insights is showing, the map toolbar is hidden (it held only a
   *  back-to-gallery button, which the back tab already provides, and this
   *  help button), so this is where Help lives in this view. */
  onOpenGuide?: () => void;
  /**
   * Show this tab's own identity strip (lot/wafer/product/etc.), mounted
   * above the Overview/Distributions/Correlation tab bar so it stays in the
   * same place across every sub-tab. Default true — needed by
   * `renderWaferMap.ts`, whose single-wafer identity header is explicitly
   * hidden while Insights is open (see `setInsightsOpen`, to avoid showing
   * the same metadata twice), so this strip is its only identity display there.
   * `renderWaferGallery.ts` sets this false: its own legend strip (built from
   * the same wafer/lot metadata, via the same `buildMetadataStripRow`) stays
   * mounted above the grid/Insights body in both views, so this strip would
   * just be a second, independent copy of the same content — see
   * renderWaferGallery.ts's `rebuildLegend`/`setInsightsOpen`.
   */
  showMetadataStrip?: boolean;
  /**
   * Inset for this tab's own bands and content from the edge of the region it
   * fills. Defaults to `EDGE_GUTTER`, which is right when the tab fills a
   * top-level region (the gallery). `renderWaferMap` passes its own chrome
   * inset instead, so the tab bar lines up with the identity row above it
   * rather than sitting a gutter further in.
   */
  contentInset?: string;
  /** Document to build this tab's DOM into. Default `document` — pass the
   *  render's own `ownerDocument` when the container might live in a
   *  different document (e.g. a gallery card detached into its own popup
   *  window). */
  ownerDocument?: Document;
}

export interface InsightsTabHandle {
  /** Append this wherever the tab's content should live; starts hidden (`display: none`). */
  el: HTMLElement;
  /**
   * (Re)builds the tab's content from the current items. `reopened`: the tab was only hidden, so its charts are kept unless
   * something they read has changed since they were built.
   */
  render: (opts?: { reopened?: boolean }) => void;
  /** Build every chart afresh when the tab is next drawn: the host has been given other wafers. */
  forget: () => void;
  /** Adopt a Group by chosen outside the tab (the gallery's Arrange); drawn the next time the tab is, or now when it is open. */
  setGroupBy: (key: string | undefined) => void;
  /** Tears down every live panel's observers and removes `el`. */
  destroy: () => void;
  /** Adopt axis settings set from outside (the host's `setOptions`), in every chart. */
  setAxisPrefs: (prefs: AxisPrefs) => void;
  /**
   * The reader's data colours changed: draw the cards on screen again with them, where they stand (the page, the sub-tab, the
   * scroll and every card stay), and let the sub-tabs off screen be built afresh when visited.
   */
  repaintColours: () => void;
  /**
   * Opens the Overview at the Worth a look card of the item `key` names (`synthesisKey`), scrolled into view: the Summary
   * panel's Chart link. False when there is no such card (the item has none, or the list is hidden while narrowed).
   */
  showWorthCard: (key: string) => boolean;
}

type Item = FacetItem & {
  dies: Die[]; label: string; waferIndex: number; wafer: Wafer; statsSummary?: StatsSummary;
  /** This wafer's OWN pass bins — a lot can mix wafers built with different ones. */
  passBins: readonly number[];
  /** This wafer's OWN test defs, carried through so a scoped population can be
   *  reconciled (`mergeTestDefs`) over just the wafers in scope. */
  testDefs?: TestDef[];
  /** The wafer's real identity (`waferIdentityLabel`) — never the positional
   *  "Wafer N (no ID)" that `label` falls back to, which in a chart title would
   *  read as an ID. */
  identity?: string;
  /** The wafer's own result as the host handed it in: what a map drawn from this wafer's dies (a difference map) is
   *  rendered on, so it keeps the wafer's geometry and orientation. */
  source?: RenderableWaferMap;
};

/** One wafer (or the lot's single stand-in) as the Insights views see it. */
export type InsightsItem = Item;

const VIEWS: Array<{ key: InsightsView; label: string }> = [
  { key: 'overview',      label: 'Overview' },
  { key: 'distributions', label: 'Distributions' },
  { key: 'correlation',   label: 'Correlation' },
];

/** After the charts: the same scope as tables, with their exports (dataTab.ts). */
const DATA_VIEW: { key: InsightsView; label: string } = { key: 'data', label: 'Data' };

/** Last: the reader's own plots (plotTab.ts). */
const PLOT_VIEW: { key: InsightsView; label: string } = { key: 'plot', label: 'My charts' };

/** What each tab holds, for the hover hint; the label alone does not say. */
const TAB_TIPS: Partial<Record<InsightsView, string>> = {
  overview: 'Yield, bins and what stands out',
  distributions: 'How each test’s values spread',
  correlation: 'How tests move together',
  data: 'These wafers as tables, with CSV export',
  plot: 'Charts you have built and saved',
};

/** The test a chart's row or category names, by the label the chart shows it with. */
/** The Overview's region charts an item can be about. */
type RegionCard = 'ring' | 'quadrant' | 'reticle' | 'site';

/** Which region chart shows an item: the kind of region its own chart is drawn by (its rows, else its X), if any. */
function regionCardOf(chart: { fields?: { x?: unknown; rows?: unknown } }): RegionCard | undefined {
  const builtinOf = (f: unknown): string | undefined =>
    f && typeof f === 'object' && 'builtin' in f ? String((f as { builtin: unknown }).builtin) : undefined;
  const b = builtinOf(chart.fields?.rows) ?? builtinOf(chart.fields?.x);
  return b === 'ring' ? 'ring' : b === 'quadrant' ? 'quadrant' : b === 'reticleCell' || b === 'reticleShot' ? 'reticle' : b === 'site' ? 'site' : undefined;
}

/** The two tests most correlated die to die once each wafer's means are taken off, by |r|. */
function strongestWithinPair(wafers: ReadonlyArray<ReadonlyArray<Die>>, tests: TestDef[]): [number, number] | undefined {
  const m = buildCorrelationMatrix(demeanWithinGroups(wafers, tests), tests);
  let best: { x: number; y: number; r: number } | undefined;
  for (const c of m.cells) {
    if (c.xIndex >= c.yIndex || c.r === null || !Number.isFinite(c.r)) continue;
    if (!best || Math.abs(c.r) > Math.abs(best.r)) best = { x: m.tests[c.xIndex].testNumber, y: m.tests[c.yIndex].testNumber, r: c.r };
  }
  return best ? [best.x, best.y] : undefined;
}

function testNumberNamed(defs: readonly TestDef[], label: string | undefined): number | undefined {
  if (label === undefined) return undefined;
  return defs.find(d => d.testNumber !== undefined && (d.name === label || testLabel(d, d.testNumber) === label))?.testNumber;
}

export function createInsightsTab(deps: InsightsTabDeps): InsightsTabHandle {
  const { getItems, getLotStats, getBinColors, getRingCount, onSaveImage, onSaveText, openWafer, focusTest, locateDie } = deps;
  // The reader's colours as they are NOW: every card holds this one object and reads a field when it draws, so a change of
  // colour scheme reaches the cards on screen, and `repaintColours` has them draw again where they stand.
  const liveReaderColors: ReaderColors = {
    get dataColors() { return deps.getReaderColors?.().dataColors; },
    get reverseValueScheme() { return deps.getReaderColors?.().reverseValueScheme; },
    get greyscaleValues() { return deps.getReaderColors?.().greyscaleValues; },
    get onEditBinColor() { return deps.getReaderColors?.().onEditBinColor; },
  };
  const getReaderColors = (): ReaderColors => liveReaderColors;
  // Every wafer attribute this tab lists, labels or reads is judged by the host's curation over the defaults.
  const curation: Record<string, FacetCuration> = { ...DEFAULT_FACET_CURATION, ...deps.attributes };
  const showMetadataStrip = deps.showMetadataStrip ?? true;
  const contentInset = deps.contentInset ?? EDGE_GUTTER;
  const doc = deps.ownerDocument ?? document;

  // Deliberately auto-height, normal block/flex flow — no forced minHeight,
  // no flex-grow, no own overflow-y. `flex:1 1 0; min-height:0` (the usual
  // "scroll me within my parent" pattern) only behaves correctly when the
  // parent already has a *definite* bounding height to distribute; here the
  // parent varies by host (renderWaferGallery.ts mounts this as a plain
  // block child with no bound at all — `flex:1 1 0` is simply ignored by a
  // non-flex parent, so this element would sit at exactly its own
  // min-height floor and silently clip the rest via overflow, which is
  // exactly the "large empty grey band, content cut off" bug this replaced.
  // Any host that DOES want a bounded/scrollable Insights view (e.g.
  // renderWaferMap.ts's position:absolute;inset:0 overlay, which has a real
  // bound from its own container) should apply overflow-y:auto on ITS OWN
  // wrapper instead, not rely on this element doing it internally.
  const rootEl = doc.createElement('div');
  setCardReportHook(rootEl, deps.report);
  Object.assign(rootEl.style, {
    display: 'none',
    flexDirection: 'column',
    // NO uniform `gap`. It was `SPACE.lg` for every child, which spaced the
    // identity strip, the tab bar and the content identically and so said
    // nothing about which of them belong together — the view read as three
    // unrelated bands, and the tabs in particular stopped looking attached to
    // the content they switch. The strip and the tabs are one header block and
    // are now tight to each other (`SPACE.xs`); the gap from that block down to
    // the content is four times larger. The CONTRAST is what carries the
    // grouping — equal spacing everywhere cannot express hierarchy at any value.
    width: '100%',
    // No top gutter. It existed because the identity strip was the first thing
    // in this view and butted against whatever the host put above it. Neither
    // half of that still holds: this tab renders no identity strip for either
    // host now (both show it in their own chrome row), and that row provides
    // the separation itself. Left in place it pushed the tab row 12px below the
    // line the gallery's legend strip occupies, so switching to Insights
    // visibly dropped the row rather than swapping one band for another.
    paddingTop: '0',
  } as Partial<CSSStyleDeclaration>);

  // Identity strip (lot/wafer/product/etc.) — mounted above the tab bar so
  // it stays in the same place across every sub-tab, instead of living
  // inside the Overview tab's own content and disappearing on
  // Distributions/Correlation. Rebuilt on every `render()` alongside the
  // active sub-tab's content; only mounted when `showMetadataStrip`.
  // Every band in this view (metadata strip, tab bar, controls row) lines up on
  // one left inset. It used to come only from the tab buttons' own padding, so
  // the tabs looked inset and the strip and Group-by row did not — they were
  // flush against the edge with no gutter at all.
  //
  // It is `EDGE_GUTTER` so the bands share one edge with the CARDS in `bodyEl`
  // below, which take the same value. They were 10 and 0 respectively: the
  // identity strip sat 10px in while every chart card was flush against the
  // window, so the Lot line was visibly indented relative to the cards under
  // it. One constant for both is what stops that recurring.
  const BAND_INSET = EDGE_GUTTER;

  const metaStripEl = doc.createElement('div');
  // No marginBottom here — `renderMetadataStrip` owns it, because it depends on
  // whether the strip actually has content. See there.
  Object.assign(metaStripEl.style, { paddingLeft: BAND_INSET } as Partial<CSSStyleDeclaration>);

  const tabBar = doc.createElement('div');
  // `margin`, not `padding`, on the horizontal axis: the rule is this element's
  // own `borderBottom`, so it spans exactly as wide as the element does. Padding
  // would inset the tabs while the rule still ran the full width — which was the
  // reported defect: content sat inside the gutter and the line ran straight
  // past it to both edges. Margin shortens the rule itself, landing its ends on
  // the same column as the card borders above and below.
  //
  // The tab LABELS then sit at gutter + the buttons' own EDGE_GUTTER padding,
  // which is the same place a card's text sits (gutter + card padding) — so the
  // view reads as two consistent columns: structural edges (card borders, this
  // rule, the panel) on the outer one, text on the inner one.
  Object.assign(tabBar.style, { display: 'flex', gap: SPACE.xs, alignItems: 'center',
    background: CLR.menuBg,
    border: `1px solid ${CLR.menuBorder}`,
    borderRadius: RADIUS.container,
    boxShadow: SHADOW.panel,
    padding: `0 ${SPACE.lg}`,
    // The gap below this band is owned here, and matches the gallery legend
    // strip's own `marginBottom` — the two occupy the same line in their
    // respective views, so the space between band and content must be the same
    // or switching views visibly reflows the content by the difference (it was
    // 18px here against the legend's 10px).
    margin: '0' } as Partial<CSSStyleDeclaration>);
  tabBar.setAttribute('role', 'tablist');

  // Keeps the tab bar on screen while the charts scroll under it, as the gallery's legend stays with the maps. The gutters and the
  // gap below are this wrapper's padding, not the bar's margin, so its own background covers the full width and hides the cards
  // passing beneath. `top` follows the host's sticky header when it publishes `--wmap-sticky-top` (the gallery does), else 0.
  // The z-index is deliberately low, and what contains the chart cards' own toolbars (explicit Z_BASE) is `isolation: isolate` on
  // `bodyEl` below; the bar's dropdowns render on `document.body`, above it.
  const tabStickyEl = doc.createElement('div');
  Object.assign(tabStickyEl.style, {
    position: 'sticky', top: 'var(--wmap-sticky-top, 0px)', zIndex: '1',
    paddingLeft: contentInset, paddingRight: contentInset, paddingBottom: SPACE.lg } as Partial<CSSStyleDeclaration>);
  tabStickyEl.appendChild(tabBar);

  // The sections of the open tab, as one line of links under the tabs. In the sticky band, so it is in reach wherever the
  // reader has scrolled, and every section (the first one too) is one click away, which is the way back up. The section in
  // view is marked as the reader scrolls. One line that scrolls sideways when narrow, so the band never grows taller.
  const sectionNavEl = doc.createElement('nav');
  sectionNavEl.setAttribute('aria-label', 'Sections');
  sectionNavEl.dataset.wmapSectionNav = '1';
  Object.assign(sectionNavEl.style, {
    display: 'none', flexWrap: 'nowrap', alignItems: 'center', gap: SPACE.sm, overflowX: 'auto', scrollbarWidth: 'thin',
    paddingTop: SPACE.sm, fontSize: FONT.body, whiteSpace: 'nowrap',
  } as Partial<CSSStyleDeclaration>);
  tabStickyEl.appendChild(sectionNavEl);
  let stopSectionSpy: (() => void) | null = null;
  /** Room left between the band and a section scrolled to it, in pixels (the SPACE tokens are CSS lengths, not numbers). */
  const SECTION_GAP_PX = 8;

  /** The bottom edge of the sticky band, where a section scrolled to should start. */
  function stickyBottom(): number {
    return tabStickyEl.getBoundingClientRect().bottom;
  }

  /** The section links on the tab row's free end when they fit there, so the band is one row; else on their own line under it. */
  function placeSectionNav(): void {
    tabStickyEl.appendChild(sectionNavEl);
    Object.assign(sectionNavEl.style, { paddingTop: SPACE.sm, marginLeft: '0' } as Partial<CSSStyleDeclaration>);
    if (sectionNavEl.style.display === 'none') return;
    const last = tabBar.lastElementChild, links = sectionNavEl.children;
    if (!last || links.length === 0) return;
    const need = links[links.length - 1].getBoundingClientRect().right - links[0].getBoundingClientRect().left;
    // The guide's button sits at the far end already; its own place is not free.
    const free = [...tabBar.children].reduce((room, c) => room - c.getBoundingClientRect().width, tabBar.clientWidth);
    // Room for the row's own padding and gaps, and a clear space before the links.
    if (need === 0 || free < need + 96) return;
    Object.assign(sectionNavEl.style, { paddingTop: '0', marginLeft: 'auto' } as Partial<CSSStyleDeclaration>);
    tabBar.insertBefore(sectionNavEl, tabBar.querySelector(':scope > [aria-label="User guide"]'));
  }
  let navWidth = 0;
  const stopNavResize = observeResize(tabStickyEl, () => {
    const w = tabStickyEl.clientWidth;
    // Its own height changes with where the links are; only a new width can change what fits.
    if (w === navWidth || w === 0) return;
    navWidth = w;
    placeSectionNav();
  });

  /**
   * Fills the section line from the open tab's sections (`data-wmap-nav-section`, its label), or hides it when the tab
   * has fewer than two. Marks the section in view while the reader scrolls: the last one whose top has reached the band.
   */
  function updateSectionNav(): void {
    stopSectionSpy?.();
    stopSectionSpy = null;
    sectionNavEl.innerHTML = '';
    const targets = [...bodyEl.querySelectorAll<HTMLElement>('[data-wmap-nav-section]')];
    if (targets.length < 2) { sectionNavEl.style.display = 'none'; placeSectionNav(); return; }
    sectionNavEl.style.display = 'flex';
    const buttons = targets.map(target => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = target.dataset.wmapNavSection ?? '';
      b.dataset.wmapSectionLink = target.dataset.wmapNavSection ?? '';
      Object.assign(b.style, { ...controlStyle('outlined'), color: CLR.iconActive, flex: '0 0 auto' } as Partial<CSSStyleDeclaration>);
      wireControlHover(b, 'outlined');
      wireTooltip(b, 'Jump to this section');
      b.addEventListener('click', () => {
        // Land below the band, not under it.
        const offset = target.getBoundingClientRect().top - stickyBottom() - SECTION_GAP_PX;
        scrollPageBy(target, offset);
        mark(targets.indexOf(target));
      });
      sectionNavEl.appendChild(b);
      return b;
    });
    placeSectionNav();
    let current = -1;
    function mark(i: number): void {
      if (i === current) return;
      current = i;
      buttons.forEach((b, j) => {
        const on = j === i;
        b.dataset.on = String(on);
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
        b.style.background = on ? CLR.menuActive : 'none';
        b.style.fontWeight = on ? '600' : '';
      });
      // Keep the marked link in sight on a narrow line.
      const b = buttons[i];
      if (b && (b.offsetLeft < sectionNavEl.scrollLeft || b.offsetLeft + b.offsetWidth > sectionNavEl.scrollLeft + sectionNavEl.clientWidth)) {
        sectionNavEl.scrollLeft = b.offsetLeft - SECTION_GAP_PX;
      }
    }
    const scroller = scrollParentOf(targets[0]);
    function atBottom(): boolean {
      if (scroller) return scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const view = doc.defaultView;
      return !!view && view.scrollY + view.innerHeight >= doc.documentElement.scrollHeight - 2;
    }
    function spy(): void {
      const edge = stickyBottom() + SECTION_GAP_PX * 2;
      let i = 0;
      targets.forEach((t, j) => { if (t.getBoundingClientRect().top <= edge) i = j; });
      // A last section too short to reach the band is the one in view once the page can scroll no further.
      if (atBottom()) {
        const view = doc.defaultView;
        const viewBottom = scroller ? scroller.getBoundingClientRect().bottom : view?.innerHeight ?? 0;
        targets.forEach((t, j) => { if (t.getBoundingClientRect().top < viewBottom) i = Math.max(i, j); });
      }
      mark(i);
    }
    // A scroll anywhere (the host's page, its own scrolling box, a gallery body) may move the sections.
    const onScroll = (): void => spy();
    doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
    stopSectionSpy = () => doc.removeEventListener('scroll', onScroll, { capture: true });
    spy();
  }

  // Registered once, not per-`render()` — `tabBar` itself persists across
  // sub-tab switches (only its children are torn down and rebuilt), so this
  // would otherwise accumulate a duplicate listener on every switch. Left/
  // Right roving focus per the APG Tabs pattern; only targets `[role="tab"]`
  // children.
  tabBar.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = Array.from(tabBar.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const idx = tabs.indexOf(doc.activeElement as HTMLButtonElement);
    if (idx === -1) return;
    e.preventDefault();
    const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });

  // Same reasoning as rootEl above — auto-height, no flex-grow/min-height:0
  // "fill and scroll" pattern, since there's no guaranteed bounded ancestor
  // to grow into across every host.
  const bodyEl = doc.createElement('div');
  // The gutter belongs HERE, not on the Overview grid inside it: `bodyEl` holds
  // whichever sub-tab is active, so one padding covers Overview, Distributions
  // and Correlation alike. It also must not go on `rootEl`/the host's scroller,
  // because `tabBar`'s `borderBottom` is a full-width divider — padding an
  // ancestor would pull that rule in from both edges, which looks worse than
  // the flush cards it set out to fix. Bands full-bleed, band CONTENT and cards
  // inset: the standard way to keep a divider edge-to-edge.
  Object.assign(bodyEl.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg,
    // No top margin: the gap below the tab bar is the tab bar's own
    // `marginBottom`, in one place, matching the gallery legend strip. This
    // used to add 16px on top of that, which is how the Insights content ended
    // up 8px further from its band than the grid's cards are from theirs. The
    // "tab bar belongs to the content below it" grouping that margin was for is
    // now carried by the band being a bounded surface rather than by spacing.
    marginTop: '0',
    // Contains the chart cards' own z-indexed toolbars so they cannot rise above the sticky tab bar.
    isolation: 'isolate',
    paddingLeft: contentInset, paddingRight: contentInset } as Partial<CSSStyleDeclaration>);

  // The page filter, between the tabs and what they show: present on every tab whenever a filter exists, on or off.
  const pageFilter = deps.pageFilter ?? createPageFilter({ doc, initial: deps.filter, onChange: deps.onFilterChange, attributes: deps.attributes, getRingCount: deps.getRingCount });
  const filterBand = pageFilter.createBand(() => facetItems(), { marginLeft: contentInset, marginRight: contentInset, marginBottom: SPACE.lg });
  const filterBandEl = filterBand.el;

  // Columns of cards, one choice for every tab (see `createCardColumns`), carried on the tab's own element.
  /** Whether the open tab lays out cards in grids, which Columns sets; the Data tab is tables. */
  const viewHasCards = (): boolean => activeView !== 'data';
  const cardColumns = createCardColumns({
    doc, root: rootEl,
    ownsKey: () => rootEl.isConnected && rootEl.style.display !== 'none' && viewHasCards(),
  });
  // A theme switch repaints the cards in place, as a change of data colours does: the cards, the tab, its sub-view, the
  // filters and the scroll all stay where they are. Canvas cards read the theme when they draw, and the DOM follows the
  // `--wmap-*` tokens by itself.
  const stopWatchingTheme = watchTheme(doc, () => {
    if (rootEl.isConnected) repaintInPlace();
  });

  rootEl.appendChild(metaStripEl);
  rootEl.appendChild(tabStickyEl);
  rootEl.appendChild(filterBandEl);
  rootEl.appendChild(bodyEl);
  const stopFollowingBackdrop = followBackdrop(tabStickyEl, CLR.canvasBg);

  const views = [...VIEWS, DATA_VIEW, PLOT_VIEW];
  const plotStore = deps.plotStore ?? plotStoreFor(deps);
  // Edit as plot (a card's ⋯ menu): the card as the reader's own plot, opened as a draft over the card's population. It
  // joins My plots only when the reader adds it.
  const editAsPlot = (plot: PlotSpec, over: { items: readonly PlotItem[]; ctx: PlotContext }): void => {
    void import('./plotModal.js').then(({ openPlotEditor }) => openPlotEditor({
      doc, anchor: rootEl, store: plotStore, plot, draft: true, items: [...over.items], ctx: over.ctx,
      title: plot.title ? `New chart from “${plot.title}”` : 'New chart',
      chart: { onSaveImage, binColors: getBinColors(), getBinColors, readerColors: getReaderColors() },
    }));
  };
  // Sweeps are plots now: the old Sweeps tab opens the Plot tab, where they are.
  let activeView: InsightsView = deps.defaultView === 'sweeps' ? 'plot' : deps.defaultView ?? 'overview';
  let analysisGroupKey: string | undefined = deps.groupBy;
  /** The reader's choice of Group by, made here: the gallery's cards follow it. */
  const setGroupKey = (key: string | undefined): void => {
    if (key === analysisGroupKey) return;
    analysisGroupKey = key;
    activeSectionGroup = null;
    deps.onGroupByChange?.(key);
  };
  /** Whether the filter is narrowing what the tabs show right now: the host's lot stats describe every die, so not then. */
  let filtering = false;
  pageFilter.subscribe(() => render());
  // The Data tab's own choices live here for the same reason as the shared test
  // below: `render()` rebuilds the section, and the choice must outlive that.
  let dataView: DataView = 'statistics';
  let diesLayout: 'wide' | 'long' = 'wide';
  /** Column filters of the Data tab's tables, by view, kept for as long as this tab lives. */
  const dataFilters: Partial<Record<DataView, Record<string, ColumnFilter>>> = {};

  // Distributions' shared selected test and group scope live HERE, not inside
  // `renderDistributionsSection`, because changing the scope now rebuilds the
  // section: the reconciled test list is a function of the scope (see
  // `scopedTestDefs` in `render`), so a scope change has to re-derive it, and
  // section-local state would be discarded on every such change.
  let activeSectionTest: number | null = null;
  /** The Data tab's Statistics By choice (see `DataSectionDeps.statsBy`), kept across rebuilds. */
  let dataStatsBy: string | undefined;
  /** The group comparison's control group, kept at tab level so a rebuild or a tab switch keeps the choice. */
  let compareControl: string | null = null;
  /** The wafer fields that divide the wafers, as the Group by list offers them: what the commonality card compares. */
  let dividingFields: Array<{ key: string; label: string }> = [];
  /** The Worth a look items drawn in What divides yield rather than as cards: where the Summary panel's Chart link lands for them. */
  let groupYieldKeys = new Set<string>();
  let activeSectionGroup: string | null = null;
  /** What is in view, as a key: every wafer, or one group of the Group by field. */
  const scopeKey = (): string => (activeSectionGroup === null ? '' : `${analysisGroupKey}\0${activeSectionGroup}`);
  /** The analyses the reader asked for, by scope: those running, and each group's result. Both go when the dies do. */
  const analysisRuns = new Map<string, { done: number; total: number; stop: AbortController }>();
  const groupAnalyses = new Map<string, LotStatsSummary>();
  let analysedDies: readonly unknown[] = [];
  const dropAnalyses = (): void => {
    for (const run of analysisRuns.values()) run.stop.abort();
    analysisRuns.clear();
    groupAnalyses.clear();
  };
  // The shared axis toggles, here for the same reason: `render()` rebuilds every
  // panel, so section-local state is discarded by a scope change — and, less
  // obviously, by the host merely closing and reopening Insights, which silently
  // reverted the user's "clip outliers"/"axis includes limits" choices.
  //
  // `includeLimits: undefined` is not "off" — it means each panel derives the
  // default from its own data (shouldIncludeLimitsByDefault). It only becomes a
  // boolean once the user actually picks, and then it sticks across tests.
  let axisPrefs: AxisPrefs = deps.initialAxisPrefs ?? { includeLimits: undefined, clipOutliers: false, limits: 'both' };
  // Every panel that follows `axisPrefs`, by section — the distribution panels
  // and the correlation section's scatter both draw limit lines, and the
  // "Limits:" choice made in either must reach the other. A section registers
  // its panels when it is built, replacing any earlier ones.
  type AxisPrefsPanel = { setAxisPrefs: (p: AxisPrefs) => void };
  /** A plot card whose chart saves its data through the host's text handler, like every other export here. */
  const renderCardWithSave = (o: Parameters<typeof renderPlotCard>[0]): ReturnType<typeof renderPlotCard> =>
    renderPlotCard({ ...o, chart: { onSaveText, readerColors: getReaderColors(), ...o.chart } });
  /** The axis choices every value-axis card shares, as the spec fields they set; `log` draws that axis on a log scale. */
  const axisSpec = (role: 'x' | 'y', p: AxisPrefs, log: boolean): Pick<CardSpec, 'limits' | 'axes'> => ({
    limits: p.limits ?? 'both',
    axes: { [role]: { ...(p.includeLimits !== undefined ? { includeLimits: p.includeLimits } : {}), ...(p.clipOutliers ? { clip: true } : {}), ...(log ? { scale: 'log' as const } : {}) } },
  });
  const axisPrefsPanels = new Map<string, ReadonlyArray<AxisPrefsPanel>>();
  /** Adopt `prefs` everywhere except `from`, which has already applied the
   *  change and rebuilt — re-entering its own rebuild would discard the
   *  interaction in progress. */
  const broadcastAxisPrefs = (prefs: AxisPrefs, from: AxisPrefsPanel | null, fromHost = false) => {
    axisPrefs = prefs;
    for (const panels of axisPrefsPanels.values()) for (const p of panels) if (p !== from) p.setAxisPrefs(prefs);
    // A reader's change is a preference the host may keep; one the host set is not reported back.
    if (!fromHost) deps.onAxisPrefsChange?.(prefs);
  };

  /**
   * Narrow every view to one group, or back to all of them.
   *
   * Re-renders rather than broadcasting: the reconciled test list is a function
   * of the scope (see `scopeItems` in `render`), so narrowing can bring back
   * tests the whole-population merge had to withhold, and no in-place update can
   * express that. The selected test and scope live at tab level precisely so
   * they survive the rebuild.
   */
  const selectGroupEverywhere = (key: string | null): void => {
    if (activeSectionGroup === key) return;
    activeSectionGroup = key;
    render();
  };
  /**
   * The active view's built section, kept per view so returning to a tab the user
   * has already opened is instant.
   *
   * Rebuilding it was costing seconds on a large lot: switching away from
   * Distributions and back re-ran capability, boxplot, histogram and trend from
   * scratch — about 5 s at 400k dies — for a panel that was already built and
   * unchanged.
   *
   * Reuse happens **only on a pure tab switch** (`render({ keepSections: true })`,
   * which only the tab buttons pass). Every other path into `render()` — new data,
   * Group by, scope, axis preferences — invalidates the whole cache. That is exact
   * rather than a guess: there is no signature of "what the section depends on" to
   * get subtly wrong, and no way for a stale panel to survive a change.
   */
  let sectionCache = new Map<InsightsView, { card: HTMLElement; destroy: () => void }>();

  function dropSectionCache(): void {
    for (const cached of sectionCache.values()) cached.destroy();
    sectionCache = new Map();
  }

  /**
   * Everything a chart is built from that a host can change while the tab is hidden, by identity: each wafer's dies,
   * summary, tests and fields, the lot's figures, the grouping, whether an analysis is still to come, and the page's look.
   */
  let chartsRead: readonly unknown[] = [];
  function whatChartsRead(): readonly unknown[] {
    const wafers = facetItems().flatMap(it => [it.dies, it.wafer, it.metadata, it.statsSummary, it.testDefs, it.label, String(it.passBins)]);
    return [
      pageFilter.get(), deps.getLotStats?.(), deps.getSynthesisSummary?.(), deps.getRingCount?.(), analysisGroupKey, activeSectionGroup,
      deps.analysis?.possible(), deps.analysis?.pending(),
      // How a canvas is drawn: the theme, the text size and the screen's pixel ratio.
      JSON.stringify(resolveCanvasTheme(rootEl)), doc.defaultView?.getComputedStyle(rootEl).getPropertyValue('--wmap-font-size'), doc.defaultView?.devicePixelRatio,
      ...wafers,
    ];
  }

  /** One view's cached section only; the other tabs are unchanged. */
  function dropSection(view: InsightsView): void {
    sectionCache.get(view)?.destroy();
    sectionCache.delete(view);
  }

  /**
   * Draw the cards on screen again where they stand (a change of colours or of theme), and let the sub-tabs off screen be
   * built afresh when opened: their cards were drawn with what has just changed.
   */
  function repaintInPlace(): void {
    // Hidden behind the maps: nothing to repaint, and what is kept there was drawn with the colours before.
    if (rootEl.style.display === 'none') { dropSectionCache(); return; }
    for (const [v, cached] of [...sectionCache]) if (!cached.card.isConnected) { cached.destroy(); sectionCache.delete(v); }
    repaintCards(bodyEl);
  }

  function openWaferDetailModal(waferIndex: number, title: string, testNumber?: number, view?: 'bins'): void {
    openWafer?.(waferIndex, title, testNumber, view);
  }

  /**
   * What a leaf-row click carrying a test resolves to, for the host at hand —
   * one branch, so a panel never has to know which kind of host it is in.
   * `openWafer` wins where it exists (the gallery: open that wafer, already on
   * this test). `focusTest` is the single-wafer fallback, and only when the row
   * IS the sole item — with more than one wafer on screen, "show this test on
   * the map" would silently show it for a different wafer than the one clicked.
   * `null` means no leaf action, which is what the panels key their click
   * affordances off.
   */
  /**
   * Right-click on one wafer's bar, box or point → the drilldown menu for that
   * whole wafer. Resolved by `waferIndex` against the items the chart was
   * built from, never by label (two wafers can share a fallback label).
   * Always offered: there are always dies to tabulate, even where nothing
   * could be charted.
   */
  function waferContextMenu(items: Item[]): WaferContextMenuHandler | undefined {
    return (waferIndex, testNumber, e) => {
      const it = items.find(i => i.waferIndex === waferIndex);
      if (!it) return;
      e.preventDefault();
      const source = waferPopulation(it.dies, {
        waferLabel: it.identity, testDefs: it.testDefs,
        activeTest: testNumber ?? activeSectionTest ?? undefined, waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount(),
      });
      openDrilldownMenu({ x: e.clientX, y: e.clientY }, e.target as HTMLElement, source, { plots: plotStore, getBinColors, getReaderColors, onSaveImage, onSaveText, onLocateDie: locateDie });
    };
  }

  /**
   * Opens the drilldown menu on the dies of `items` that `keep` accepts, wherever the click was: one population for
   * everything a chart mark counts (a bin, a histogram bucket, a ring). Per wafer, so the tables name each die's wafer
   * and a chart opened on it is of exactly those dies. Nothing happens when no die qualifies.
   */
  function openDiesMenu(e: MouseEvent, items: Item[], what: string, keep: (d: Die) => boolean, activeTest?: number): void {
    openDiesMenuAt({ x: e.clientX, y: e.clientY }, e.target as HTMLElement, items, what, keep, activeTest);
  }

  /**
   * `onSelectPoints` for a card whose marks count dies of the lot (a heatmap cell, a bar of sites): the menu on exactly the
   * dies the mark counts, per wafer. A mark counting whole wafers (a z-score cell) takes every die of those wafers.
   */
  function marksMenu(plotItems: ReadonlyArray<{ waferIndex?: number }>, items: Item[],
    name: (info: SelectInfo | undefined, oneWafer: boolean) => string, testOf?: (info: SelectInfo | undefined) => number | undefined):
    (points: PlotPoint[], at: { x: number; y: number }, anchor: HTMLElement, info?: SelectInfo) => void {
    return (points, at, anchor, info) => {
      // The dies the marks counted: a die mark's die, a whole-wafer mark's dies its value is made from (`PlotPoint.dies`).
      const dies = new Set<Die>();
      let wholeWafers = false;
      for (const p of points) {
        if (p.die) dies.add(p.die);
        else if (p.dies) for (const d of p.dies) dies.add(d);
        else wholeWafers = true;
      }
      const whose = new Set(points.map(p => plotItems[p.item]?.waferIndex));
      const among = items.filter(it => whose.has(it.waferIndex));
      // One wafer's menu already says "on W04"; a cell's column would name it twice.
      openDiesMenuAt(at, anchor, among, name(info, among.length === 1), wholeWafers ? () => true : d => dies.has(d), testOf?.(info));
    };
  }

  /** The dies behind chart marks: a die mark's die, a whole-wafer mark's dies its value is made from. */
  function pointDies(points: readonly PlotPoint[]): Set<Die> {
    const dies = new Set<Die>();
    for (const p of points) { if (p.die) dies.add(p.die); else if (p.dies) for (const d of p.dies) dies.add(d); }
    return dies;
  }

  /** What a mark's row and column say, for a menu's title: both when the column is a group, the row alone when it is the one wafer the menu names. */
  function cellName(info: SelectInfo | undefined, oneWafer: boolean, fallback: string): string {
    if (info?.cell) return `in ${info.cell.row}${oneWafer ? '' : `, ${info.cell.column}`}`;
    if (info?.category !== undefined) return `in ${info.category}${info.group !== undefined && info.group !== info.category ? `, ${info.group}` : ''}`;
    return fallback;
  }

  /** `openDiesMenu` on the dies a table cell counts: its rule, each die judged under its own wafer's pass bins. */
  function openRuleMenu(e: MouseEvent, items: Item[], what: string, rule: TableDieRule, activeTest?: number): void {
    const counted = new Set<Die>();
    for (const it of items) { const pass = new Set(it.passBins); for (const d of it.dies) if (rule(d, pass)) counted.add(d); }
    openDiesMenu(e, items, what, d => counted.has(d), activeTest);
  }

  /** `openDiesMenu` for a gesture that reports where it ended rather than handing over its event (a drag). */
  function openDiesMenuAt(at: { x: number; y: number }, anchor: HTMLElement, items: Item[], what: string, keep: (d: Die) => boolean, activeTest?: number): void {
    const source = sourceFromDies(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() })),
      what, keep, mergeTestDefs(items).defs, activeTest);
    if (!source) return;
    openDrilldownMenu(at, anchor, source, { plots: plotStore, getBinColors, getReaderColors, onSaveImage, onSaveText, onLocateDie: locateDie });
  }

  function testLeafAction(items: Item[]): { open: (waferIndex: number, testNumber: number) => void; label?: string } | null {
    if (openWafer) {
      return { open: (waferIndex, testNumber) => openWaferDetailModal(
        waferIndex, `Wafer ${items.find(it => it.waferIndex === waferIndex)?.label ?? waferIndex}`, testNumber) };
    }
    if (focusTest && items.length === 1) {
      return { open: (_waferIndex, testNumber) => focusTest(testNumber), label: 'show this test on the map' };
    }
    return null;
  }

  /** A wafer field's values over the whole loaded lot, before any filter, in the order every surface lists them. */
  const lotValues = (key: string): string[] => orderFieldValues([...new Set(facetItems().map(it => facetValueOf(it.metadata, key, deps.attributes) ?? FACET_NONE_VALUE))]);

  /** A colour the host defined for a value of a wafer field, which wins over the palette in charts as on the map. */
  const valueColor = (key: string, value: string): string | undefined => {
    for (const it of getItems()) { const c = it?.metadataFields?.find(f => f.key === key)?.values?.find(v => v.value === value)?.color; if (c) return c; }
    return undefined;
  };

  function facetItems(): Item[] {
    // The model's index counts the wafers still missing, so it is the one a host's `lotYieldSeries` was computed against.
    return new LotModel(getItems()).wafers.map(w => ({
      metadata: w.source.wafer.metadata ?? undefined, dies: w.dies, wafer: w.source.wafer,
      label: w.label, identity: w.identity, waferIndex: w.index, passBins: w.passBins,
      statsSummary: w.source.statsSummary, testDefs: w.source.testDefs, source: w.source,
    }));
  }

  function styleTabButton(btn: HTMLButtonElement, isActive: boolean): void {
    Object.assign(btn.style, {
      background:   'none',
      border:       'none',
      borderBottom: isActive ? `2px solid ${CLR.iconActive}` : '2px solid transparent',
      color:        isActive ? CLR.iconActive : CLR.label,
      fontWeight:   isActive ? '700' : '500',
      fontSize:     FONT.body,
      // Horizontal padding is EDGE_GUTTER, not a free choice: the FIRST tab's
      // left padding is what insets its label, so any other value puts the tab
      // row on a different edge from the strip above and the cards below.
      padding: `${SPACE.sm} ${EDGE_GUTTER} ${SPACE.md}`,
      cursor:       'pointer',
      // No negative margin: the bar is a bordered box, and a button overlapping its bottom border lets the hover tint
      // paint over the outline. (`wireControlHover` sets the `background` shorthand, which would reset a clip.)
    } as Partial<CSSStyleDeclaration>);
  }

  function makeTabButton(view: InsightsView, label: string): HTMLButtonElement {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    const isActive = view === activeView;
    styleTabButton(btn, isActive);
    // Hover wired HERE, once per element, not in `styleTabButton` — that runs on
    // every render, which would stack a fresh pair of listeners each time.
    // `data-on` marks the active tab so hover leaves it alone: it already
    // carries the selected colour and underline, and repainting it with the
    // shared hover colour would make active and merely-pointed-at look alike.
    btn.dataset.on = isActive ? 'true' : 'false';
    wireControlHover(btn, 'bare');
    btn.dataset.wmapInsightsTab = view;
    const tip = TAB_TIPS[view];
    if (tip) wireTooltip(btn, tip);
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    // Roving tabindex (APG Tabs pattern): only the active tab sits in the
    // page's Tab order; Left/Right (wired on tabBar above) moves among the
    // rest without adding every tab to it.
    btn.tabIndex = isActive ? 0 : -1;
    // `keepSections`: a tab switch changes nothing the sections were built from,
    // so reuse whichever views have already been built (see `sectionCache`).
    btn.addEventListener('click', () => { if (activeView !== view) { activeView = view; render({ keepSections: true }); } });
    return btn;
  }

  /** Yield-by-wafer + bin pareto together, both drawn as plots (plotCard.ts): yield pooled per wafer or per group, with
   *  in-place drill-down when grouped; the bin pareto one bar per group within each bin when grouped. Both belong
   *  to Overview: they're the chart form of the same yield/bin numbers the Overview details card shows below them. */
  function renderYieldBinsSection(
    items: Item[],
    groups: { key: string; items: Item[] }[] | undefined,
    groupLabelText: string | undefined,
    /** False for a single-wafer host — a one-bar "Yield by wafer" chart with
     *  sort controls that can never reorder anything is noise; the caller
     *  renders stat tiles instead (see renderSingleWaferTiles). */
    includeYieldPanel = true,
  ): { card: HTMLElement; yieldCard?: HTMLElement; binCard: HTMLElement; destroy: () => void } {
    const wrap = makeChartGridWrap(doc);

    const binColors = getBinColors();
    const label = groupLabelText ?? 'group';
    // CLAUDE.md: "yield label must name the actual pass bins in use, not
    // assume bin 1" — mirrors renderSummaryReportHtml's summary-metric label.
    const passBinsLabel = describePassBins(items.map(it => it.passBins));
    // The plot cards' population. A host card label can carry the yield itself ("W01 · 92.7%"); the chart prints its own.
    const plotItems = toPlotItems(items.map(it => ({
      label: it.identity ?? it.label.replace(/\s*·\s*\d+(\.\d+)?%$/, ''), dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount(),
    })));
    const plotDefs = mergeTestDefs(items).defs;
    const groupBy = groups ? analysisGroupKey : undefined;
    const plotCtx = { testDefs: plotDefs, groupBy, curation: deps.attributes, lotValues, valueColor };

    // Yield as a plot (plotCard.ts): pooled passing over judged dies per bar, the same rule every yield figure uses, with
    // each value at its bar's end and the median of the bars drawn as a line (three bars or more: a median of two is not
    // a reference). Grouped, a group's bar drills into its wafers in place; a wafer's bar opens that wafer.
    const yieldSpec = (sort: boolean, bars: number, nested = false): CardSpec => ({
      id: 'card-yield', title: groups ? sentenceTitle(`Yield by ${label} (pass: ${passBinsLabel})`, []) : `Yield by wafer (pass: ${passBinsLabel})`, chart: 'bar',
      // Nested, each group's wafers sit inside it: the spread between groups and within them in one view (no sort: the order is the nesting).
      // Ungrouped, every bar takes the quantity colour (the wafer is on the axis); grouped, the group's colour.
      fields: { x: nested ? [{ slot: 'groupBy' }, { builtin: 'wafer' }] : { slot: 'groupBy' }, y: { builtin: 'yield' }, color: groups ? { follow: 'groupBy' } : { none: true } },
      ...(nested ? {} : { valueLabels: true }), ...(sort && !nested ? { sort: 'value' as const } : {}),
      // Ungrouped, a wafer short of the lot's yield stands out: the tables' and the report's shortfall rule, on its bar.
      ...(groups ? {} : { colorBars: 'shortfall' as const }),
      ...(bars >= 3 ? { axes: { y: { references: [{ stat: 'median' as const }] } } } : {}),
    });
    const barCount = groups ? groups.length : items.length;
    let yieldPanel: ReturnType<typeof renderPlotCard> | null = null;
    let yieldNested = false;
    if (includeYieldPanel) {
      yieldPanel = renderCardWithSave({
        doc, editAsPlot, items: plotItems, ctx: plotCtx,
        spec: {
          choices: [{ current: 'natural', options: drilledIn => [['value', 'Sort: yield', 'Order the bars by yield'], ['natural', groups && !drilledIn ? `Sort: ${label}` : 'Sort: wafer', `Order the bars by ${groups && !drilledIn ? label : 'wafer'}`], ...(groups && !drilledIn ? [['nested', `${label}, then wafer`, `Each ${label} with its wafers inside it`] as [string, string, string]] : [])] }],
          build: ([sort]) => { yieldNested = sort === 'nested'; return yieldSpec(sort === 'value', barCount, yieldNested); },
        },
        drill: groups && groupBy ? points => {
          if (yieldNested) return null;
          const value = facetValueOf(plotItems[points[0]?.item]?.metadata, groupBy, deps.attributes);
          if (value === undefined) return null;
          const n = groups.find(g => g.key === value)?.items.length ?? 0;
          return spec => ({
            ...spec, title: `Yield by wafer — ${label}: ${value} (pass: ${passBinsLabel})`,
            fields: { ...spec.fields, x: { builtin: 'wafer' } },
            where: { conditions: [{ field: { meta: groupBy }, values: [value] }] },
            axes: n >= 3 ? { y: { references: [{ stat: 'median' }] } } : undefined,
          });
        } : undefined,
        // Nested, a click is on a wafer, not a group: the chart's own hint says it opens that wafer.
        drillLabel: () => (yieldNested ? undefined : 'see its wafers'),
        chart: {
          onSaveImage,
          // A yield bar opens the wafer's bins, whatever the gallery is showing: it is the map that says where the yield went.
          onOpenWafer: openWafer ? (i, tn, view) => openWaferDetailModal(plotItems[i].waferIndex ?? i, `Wafer ${plotItems[i].label}`, tn, view) : undefined,
          onWaferMenu: waferContextMenu(items),
        },
      });
      yieldPanel.card.style.minHeight = '360px';
      wrap.appendChild(yieldPanel.card);
    }

    // The pareto is a plot (plotCard.ts): bars by bin, largest first. Alone, each bar in its bin's map colour with the
    // cumulative share; with Group by on, one bar per group within each bin, as counts or as each group's share of its
    // own dies, so splits of different sizes compare. A bar is a bin (in one group): click it for its dies.
    // Soft bins only when the dies carry no hard bin: then they are the only choice.
    const binField = binFieldOf(items.map(it => it.dies));
    const binChoice: CardChoice = binField === 'sbin'
      ? { current: 'sbin', options: [['sbin', 'Soft bins', 'The test program’s failure category; these dies have no hard bin']] }
      : { current: 'hbin', options: [['hbin', 'Hard bins', 'The physical sort result: where the part goes on the handler'], ['sbin', 'Soft bins', 'The test program’s failure category: many soft bins can map to one hard bin']] };
    // Grouped, each group's share by default: groups of different sizes then compare bin for bin; counts are a click away.
    const shareChoice: CardChoice = { current: 'share', options: [['count', 'Counts'], ['share', `Share of ${label}`, `Each ${label}’s dies in a bin as a share of all its dies, so ${label} values of different sizes compare`], ['mix', 'Bin mix', `Each ${label} as one bar split into its bins, as shares of its own dies`]] };
    const BIN_PARETO_TOP = 15;
    const paretoOf = (bin: string, share: string | undefined): CardSpec => groups && share === 'mix' ? ({
      // The other way round: a bar per group, split into its bins, so a group's makeup reads whole (the pareto's order does not apply).
      id: 'card-bin-pareto', title: sentenceTitle(`${bin === 'sbin' ? 'Soft' : 'Hard'} bin mix by ${label}`, []), chart: 'bar', stack: 'percent',
      fields: { x: { slot: 'groupBy' }, color: { builtin: bin === 'sbin' ? 'sbin' : 'hbin' } },
    }) : ({
      id: 'card-bin-pareto', title: `${bin === 'sbin' ? 'Soft' : 'Hard'} bin pareto`, chart: 'bar', sort: 'value',
      fields: { x: { builtin: bin === 'sbin' ? 'sbin' : 'hbin' }, color: groups ? { follow: 'groupBy' } : { builtin: bin === 'sbin' ? 'sbin' : 'hbin' } },
      // Soft bins can number in the hundreds: the largest are kept, and the plot's note says how many were left out.
      ...(bin === 'sbin' ? { top: BIN_PARETO_TOP } : {}),
      ...(groups ? (share === 'share' ? { barNorm: 'percent' as const } : {}) : { cumulative: true, valueLabels: true }),
    });
    const binPanel = renderCardWithSave({
      doc, editAsPlot, items: plotItems, ctx: plotCtx,
      spec: groups ? { choices: [binChoice, shareChoice], build: ([bin, share]) => paretoOf(bin, share) } : { choices: [binChoice], build: ([bin]) => paretoOf(bin, undefined) },
      chart: {
        onSaveImage, binColors, getBinColors, readerColors: getReaderColors(),
        // Named for its bin and group ("in hard bin 3 of POR"), and exactly the dies the bar counts (no partial or
        // edge-excluded ones).
        onSelectPoints: (points, at, anchor, info) => {
          const fields = binPanel.current().fields;
          const x = fields.x, c = fields.color;
          // The bin is the category on the pareto and the colour on the bin mix.
          const isSbin = (f: unknown) => !!f && !Array.isArray(f) && typeof f === 'object' && 'builtin' in f && (f as { builtin: string }).builtin === 'sbin';
          const type = isSbin(x) || isSbin(c) ? 'sbin' : 'hbin';
          const bins = new Set(points.map(p => (type === 'hbin' ? p.die?.hbin : p.die?.sbin)));
          if (bins.size !== 1) return;
          const bin = [...bins][0];
          // The dies the bar (or a bin's part of one group's bar) counted, wherever they are. The colour is the group only
          // with Group by on and the bin on X; alone, it is the bin itself.
          const group = x && !Array.isArray(x) && 'slot' in x ? info?.category : groups ? info?.group : undefined;
          const picked = pointDies(points);
          const whose = new Set(points.map(p => plotItems[p.item]?.waferIndex));
          // The bin mix has a part for the dies with no bin.
          const kind = type === 'hbin' ? 'hard' : 'soft';
          openDiesMenuAt(at, anchor, items.filter(it => whose.has(it.waferIndex)), `${bin === undefined ? `with no ${kind} bin` : `in ${kind} bin ${bin}`}${group !== undefined ? ` of ${group}` : ''}`,
            d => picked.has(d));
        },
      },
    });
    binPanel.card.style.minHeight = '360px';
    wrap.appendChild(binPanel.card);
    return { card: wrap, yieldCard: yieldPanel?.card, binCard: binPanel.card, destroy: () => { yieldPanel?.destroy(); binPanel.destroy(); } };
  }

  /** A plain (non-canvas) content card matching the chart panels' own
   *  visual language (chartShell.ts's cardShell) — same border/background/
   *  radius/padding — but without the save-image/expand chrome, since there's
   *  no canvas here. Sized as a normal grid item so it wraps responsively at
   *  the same width as every other card in this suite, instead of stretching
   *  to the full container width. */
  function plainCard(): HTMLDivElement {
    const card = doc.createElement('div');
    // Same structural role as chartShell.ts's cardShell() in the Overview
    // grid, just without a chart title to attach — mark it so tooling
    // doesn't have to special-case "a card with no data-wmap-chart-title".
    card.dataset.wmapChartCard = '1';
    // Frame values come from ONE place. This used to restate cardShell's
    // border/background/radius/padding by hand, and the two drifted the moment
    // cardShell gained a header rule — the tables below the charts stopped
    // looking like the cards above them. `cardFrameStyle` is that shared block.
    Object.assign(card.style, {
      ...cardFrameStyle(),
      display: 'flex', flexDirection: 'column', gap: SPACE.lg, minWidth: '0',
    } as Partial<CSSStyleDeclaration>);
    return card;
  }

  /** Rebuilds `metaStripEl` from the current items — via `buildMetadataStripBox`,
   *  the same facet-based builder the gallery legend strip uses, so a
   *  varying field (e.g. a lot with mixed `split` values) always shows every
   *  distinct value it takes instead of collapsing to one wafer's value
   *  (`analyzeWaferLot`'s `lot` field is first-wafer-wins and deliberately
   *  NOT used here for that reason). Mounted above the tab bar, outside
   *  `bodyEl`, so it never disappears when switching sub-tabs. */
  function renderMetadataStrip(items: Item[]): void {
    metaStripEl.innerHTML = '';
    // The margin is what holds the strip tight to the tab bar as one header
    // block — but only when there IS a strip. This element is appended
    // unconditionally and stays empty for the gallery host (which passes
    // `showMetadataStrip: false` and renders its own strip), where a margin on
    // a zero-height div is just unaccounted space above the tabs. Set per
    // render rather than at construction, since `showMetadataStrip` is not the
    // only way this comes back empty — `buildMetadataStripBox` also returns
    // nothing when there is no metadata to show.
    metaStripEl.style.marginBottom = '0';
    if (!showMetadataStrip) return;
    // `facetableOnly: false` keeps `waferId` in the strip — safe here because
    // this tab only ever renders `showMetadataStrip: true` for
    // `renderWaferMap.ts`'s single-wafer host (`renderWaferGallery.ts` passes
    // `false` and shows its own strip instead), so `items` never has more
    // than one entry and there's no risk of a distinct-wafer-ID list
    // cluttering the strip the way it would for a multi-wafer population.
    const box = buildMetadataStripBox(items.map(it => ({ metadata: it.metadata })), undefined, { facetableOnly: false });
    if (box) {
      box.style.marginBottom = '0';
      metaStripEl.appendChild(box);
      metaStripEl.style.marginBottom = SPACE.xs;
    }
  }

  /** Ring/quadrant regional yield, as a wafer-shaped diagram (see
   *  charts/regionYieldDiagram.ts) — each region filled by the registered
   *  colour scheme's value ramp and labelled with its own yield % directly
   *  in the region, plus per-test min/mean/max/spec-yield. The same numbers
   *  the docked Summary panel shows as compact bar-list rows
   *  (`buildRegionYieldPanelSection` in summaryPanel.ts, one section with a
   *  Ring/Quadrant selector) — both
   *  read `buildRegionYieldData` (stats/regions.ts) directly, so this chart
   *  view and the panel's compact rows can never disagree. Ring and
   *  quadrant diagrams get their own card in the shared grid (matching the
   *  yield/bin pareto cards above); Test Values is a table and is returned
   *  separately so the caller can place it full-width instead of squeezed
   *  into a grid cell. */
  function renderOverviewDetailsCards(
    items: Item[],
    testDefs: TestDef[],
    /** UNFILTERED defs — the functional-tests card and the pass-rate chart need the
     *  `testType: 'F'` entries that `render()` strips from `testDefs` for every
     *  parametric panel. */
    allTestDefs: TestDef[],
    /** Active grouping, when any — the pass-rate chart is the one card here that
     *  splits by group (a per-test pass rate per split is exactly what a split
     *  experiment is run to compare). Ring/quadrant and the test tables stay
     *  pooled, as before. */
    groupsForPassRate?: { key: string; items: Item[] }[],
    /** What the Group by field is called, for the cards that name it in their title. */
    groupLabelText?: string,
  ): { elements: HTMLElement[]; named: Partial<Record<'passRate' | 'ring' | 'quadrant' | 'reticle' | 'site' | 'reprobed', HTMLElement>>; destroy: () => void } {
    const named: Partial<Record<'passRate' | 'ring' | 'quadrant' | 'reticle' | 'site' | 'reprobed', HTMLElement>> = {};
    if (!items.length) return { elements: [], named, destroy: () => {} };
    const allWafers = items.map(it => it.wafer);
    const diesByWafer = items.map(it => it.dies);
    const ringCount = getRingCount();

    const elements: HTMLElement[] = [];
    const destroyFns: Array<() => void> = [];

    // Per-test pass rate, split by group when grouping is active. The suite could
    // previously answer "which BIN is failing" (bin pareto) and "which group
    // yields worse" (yield chart), but not "which TEST is failing, and does it
    // fail more in one split than another" — the question a split experiment is
    // usually run to answer. Covers parametric (spec-limit judgement) and
    // functional (recorded verdict) tests behind one selector; see
    // stats/testPassRate.ts for why they share a builder.
    // A plot (plotCard.ts): one horizontal bar per test, worst first, on a fixed 0–100% axis, one per group when grouped.
    // Three judgements, offered as the data supports them: a parametric test's value against its limits, the tester's
    // own recorded flag, and a functional test's verdict (stats/testPassRate.ts says why they are separate). The two
    // parametric ones can disagree, and the card says on how many dies rather than picking one.
    const passRateGroups = groupsForPassRate ?? [{ key: '', items }];
    const allDies = items.flatMap(it => it.dies);
    const kinds = (['spec', 'testFlag', 'functional'] as const).filter(k => hasJudgeableTests(allTestDefs, k, allDies));
    if (kinds.length) {
      const KIND = {
        spec: { label: 'Test limits', hint: 'Judged from each die’s measured value against the test’s limits', title: 'Parametric pass rate · test limits' },
        testFlag: { label: 'Tester flag', hint: 'The pass or fail the tester recorded for each die', title: 'Parametric pass rate · tester flag' },
        functional: { label: 'Functional', hint: 'Tests that only pass or fail and have no measured value', title: 'Functional test pass rate' },
      } as const;
      const grouped = !!groupsForPassRate;
      const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount })));
      // Past this many tests the bars are a wall; the worst are kept, the plot's own note says how many were left out.
      const PASS_RATE_TOP = 25;
      const kindTests = (kind: TestPassKind): number[] => testsForPassKind(allTestDefs, kind).map(d => d.testNumber);
      const rated = (kind: TestPassKind): number[] => buildTestPassRateData(passRateGroups.map(g => ({ key: g.key, items: g.items.map(it => ({ dies: it.dies })) })), allTestDefs, kind).rows.map(r => r.testNumber);
      const judge = (kind: TestPassKind) => (kind === 'testFlag' ? { judge: 'flag' as const } : {});
      const specOf = (kind: TestPassKind, view = 'bars', count = 'worst'): CardSpec => {
        // Grouped, the worst tests as a grid of test by group: which test moved in which group, at a glance.
        if (grouped && view === 'grid') {
          return {
            id: `card-pass-rate-${kind}`, title: KIND[kind].title, chart: 'heatmap', aggregate: 'mean',
            fields: { x: { slot: 'groupBy' }, y: { tests: rated(kind).slice(0, PASS_RATE_TOP), passRate: true, ...judge(kind) } },
          };
        }
        return {
          id: `card-pass-rate-${kind}`, title: KIND[kind].title, chart: 'bar', orientation: 'horizontal', sort: 'ascending',
          ...(kindTests(kind).length > PASS_RATE_TOP && count === 'worst' ? { top: PASS_RATE_TOP } : {}),
          fields: {
            x: { builtin: 'test' },
            y: { tests: kindTests(kind), passRate: true, ...judge(kind) },
            color: grouped ? { follow: 'groupBy' } : { none: true },
          },
          ...(grouped ? {} : { valueLabels: true }),
          // A fixed axis: a 99% and a 98% test must not both draw a full bar.
          axes: { y: { min: 0, max: 100 } },
        };
      };
      const kindOf = (spec: CardSpec): TestPassKind => spec.id.slice('card-pass-rate-'.length) as TestPassKind;
      const passRate = renderCardWithSave({
        doc, editAsPlot, items: plotItems, ctx: { testDefs: allTestDefs, groupBy: grouped ? analysisGroupKey : undefined, curation: deps.attributes, lotValues, valueColor },
        spec: (() => {
          const manyTests = kinds.some(k => kindTests(k).length > PASS_RATE_TOP);
          const choices: CardChoice[] = [];
          if (kinds.length > 1) choices.push({ current: kinds[0], options: kinds.map(k => [k, KIND[k].label, KIND[k].hint] as [string, string, string]) });
          if (grouped) choices.push({ current: 'bars', options: [['bars', 'Bars'], ['grid', 'Grid', `The worst ${PASS_RATE_TOP} tests as a grid of test by group`]] });
          if (manyTests) choices.push({ current: 'worst', options: [['worst', `Worst ${PASS_RATE_TOP}`], ['all', 'All tests']] });
          if (!choices.length) return specOf(kinds[0]);
          return { choices, build: (values: readonly string[]) => {
            let i = 0;
            const kind = (kinds.length > 1 ? values[i++] : kinds[0]) as TestPassKind;
            const view = grouped ? values[i++] : 'bars';
            const count = manyTests ? values[i++] : 'worst';
            return specOf(kind, view, count);
          } };
        })(),
        // Surfaced, not resolved: a spec/flag disagreement is expected under guard bands or dynamic limits, but it is
        // also how a limits/data mismatch shows itself, and the reader is the one who can tell those apart.
        notes: spec => {
          const kind = kindOf(spec);
          if (kind === 'functional') return [];
          const n = buildTestPassRateData(passRateGroups.map(g => ({ key: g.key, items: g.items.map(it => ({ dies: it.dies })) })), allTestDefs, kind).disagreementDies;
          return n ? [`${n.toLocaleString('en-GB')} die${n === 1 ? '' : 's'} judged differently by test limits and the tester flag`] : [];
        },
        chart: {
          onSaveImage,
          selectActionLabel: 'chart or tabulate the dies that fail its test',
          // A bar, or a cell of the grid, is a test (in one group): the dies that fail it, judged as the card is showing.
          onSelectPoints: (_points, at, anchor, info) => {
            const test = info?.cell ? testNumberNamed(allTestDefs, info.cell.row) : info?.test;
            const def = allTestDefs.find(d => d.testNumber === test);
            if (!def) return;
            const kind = kindOf(passRate.current());
            const group = info?.cell ? info.cell.column : info?.group;
            const among = group !== undefined ? passRateGroups.find(g => g.key === group)?.items ?? items : items;
            openDiesMenuAt(at, anchor, among, `failing ${testLabel(def, def.testNumber)}${group !== undefined ? ` in ${group}` : ''}`,
              d => dieFailsTest(d, def, kind) === true, isParametricTest(def) ? def.testNumber : undefined);
          },
        },
      });
      passRate.card.style.minHeight = '300px';
      elements.push(passRate.card);
      named.passRate = passRate.card;
      destroyFns.push(passRate.destroy);
    }

    // A region of the yield diagram is a ring or a quadrant: click it for the dies it counts, across the wafers in view.
    const regionClick = (builder: typeof buildRingRegions) => (row: RegionYieldDatum, e: MouseEvent): void => {
      const inRegion = new Set<Die>();
      for (const it of items) for (const d of diesInRegion(it.dies, it.wafer, ringCount, row.key, builder)) inRegion.add(d);
      openDiesMenu(e, items, `in ${row.label}`, d => inRegion.has(d));
    };

    // Each wafer judged by its own pass bins — index-aligned with allWafers above.
    const ringRows = buildRegionYieldData(diesByWafer, allWafers, ringCount, wi => items[wi].passBins, buildRingRegions);
    const ring = ringRows.length
      ? renderRegionYieldDiagram({ title: 'Ring yield', mode: 'ring', rows: ringRows, onSelectRegion: regionClick(buildRingRegions), onSaveImage, ownerDocument: doc, readerColors: getReaderColors() })
      : undefined;
    if (ring) destroyFns.push(ring.destroy);
    // The same regions wafer by wafer (or group by group): whether a pattern is on every wafer or on one. A plot
    // (plotCard.ts), so Edit as plot works; the diagrams pool the wafers.
    // With two wafers or more both are drawn, as one card with a View choice: the heatmap first, the pooled diagram beside it.
    const regionByWafer = (id: string, region: 'ring' | 'quadrant', noun: string, diagram: { card: HTMLElement } | undefined): void => {
      const grouped = !!groupsForPassRate;
      const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount })));
      const card = renderCardWithSave({
        doc, editAsPlot, items: plotItems, ctx: { testDefs: allTestDefs, groupBy: grouped ? analysisGroupKey : undefined, curation: deps.attributes, lotValues, valueColor },
        spec: { id, title: sentenceTitle(`${noun} yield by ${grouped ? groupLabelText ?? 'group' : 'wafer'}`, []), chart: 'heatmap', fields: { x: { slot: 'groupBy' }, rows: { builtin: region }, y: { builtin: 'yield' } } },
        chart: { onSaveImage, onSelectPoints: marksMenu(plotItems, items, (info, one) => cellName(info, one, `in a ${noun.toLowerCase()}`)) },
      });
      card.card.style.minHeight = '300px';
      const el = diagram ? pairCards([{ label: 'Heatmap', card: card.card, hint: 'Show the yields as a grid of colours' }, { label: 'Diagram', card: diagram.card, hint: 'Show the yields on a drawing of the wafer' }], doc) : card.card;
      elements.push(el);
      named[region] = el;
      destroyFns.push(card.destroy);
    };
    if (ringRows.length && items.length >= 2) regionByWafer('card-ring-wafer', 'ring', 'Ring', ring);
    else if (ring) { elements.push(ring.card); named.ring = ring.card; }
    const quadrantRows = buildRegionYieldData(diesByWafer, allWafers, ringCount, wi => items[wi].passBins, buildQuadrantRegions);
    if (quadrantRows.length) {
      const quadrant = renderRegionYieldDiagram({ title: 'Quadrant yield', mode: 'quadrant', rows: quadrantRows, onSelectRegion: regionClick(buildQuadrantRegions), onSaveImage, ownerDocument: doc, readerColors: getReaderColors() });
      destroyFns.push(quadrant.destroy);
      if (items.length >= 2) regionByWafer('card-quadrant-wafer', 'quadrant', 'Quadrant', quadrant);
      else { elements.push(quadrant.card); named.quadrant = quadrant.card; }
    }

    // Reticle cell yield: the field as a grid, one cell per position in it, pooled over every field on every wafer. Only when
    // the wafers carry a stepper field; a cell that is bad in all of them points at the mask, not at the wafer.
    const reticle = allWafers.find(w => w.reticle !== undefined)?.reticle;
    if (reticle) {
      const cellBuilder = (dies: PositionedDie[], wafer: Wafer) => buildReticlePositionRegions(dies, wafer.reticle);
      const cellRows = buildRegionYieldData(diesByWafer, allWafers, ringCount, wi => items[wi].passBins, cellBuilder);
      if (cellRows.length) {
        const cells = renderRegionYieldDiagram({
          title: 'Reticle cell yield', mode: 'reticleCell', rows: cellRows, grid: { width: Math.max(1, Math.floor(reticle.width)), height: Math.max(1, Math.floor(reticle.height)) },
          onSelectRegion: regionClick(cellBuilder), onSaveImage, ownerDocument: doc, readerColors: getReaderColors(),
        });
        elements.push(cells.card);
        named.reticle = cells.card;
        destroyFns.push(cells.destroy);
      }
    }

    // Yield by site: which of the parallel test sites (probe positions) tested each die. Only when the dies come from two
    // sites or more; a site that is low on every wafer points at its probe card or contact, not at the wafers.
    const sites = new Set<number>();
    for (const it of items) for (const d of it.dies) if (d.siteNum !== undefined) sites.add(d.siteNum);
    if (sites.size >= 2) {
      const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount })));
      const card = renderCardWithSave({
        doc, editAsPlot, items: plotItems, ctx: { testDefs: allTestDefs, curation: deps.attributes, lotValues, valueColor },
        spec: {
          id: 'card-site', title: 'Yield by site', chart: 'bar', fields: { x: { builtin: 'site' }, y: { builtin: 'yield' }, color: { none: true } }, valueLabels: true,
          ...(sites.size >= 3 ? { axes: { y: { references: [{ stat: 'median' as const }] } } } : {}),
        },
        chart: { onSaveImage, onSelectPoints: marksMenu(plotItems, items, info => `at ${info?.category ?? 'a test site'}`) },
      });
      elements.push(card.card);
      named.site = card.card;
      destroyFns.push(card.destroy);
    }

    // Re-probed dies: the share of dies probed more than once, ring by wafer (or group), so a hotspot of retests (a contact
    // problem at the edge, one wafer that needed it all) shows. Only when the lot has re-probes at all.
    if (items.some(it => it.dies.some(d => d.retestCount !== undefined))) {
      const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount })));
      const grouped = !!groupsForPassRate;
      const card = renderCardWithSave({
        doc, editAsPlot, items: plotItems, ctx: { testDefs: allTestDefs, groupBy: grouped ? analysisGroupKey : undefined, curation: deps.attributes, lotValues, valueColor },
        spec: { id: 'card-reprobed', title: sentenceTitle(`Re-probed dies by ring and ${grouped ? groupLabelText ?? 'group' : 'wafer'}`, []), chart: 'heatmap', aggregate: 'mean', fields: { x: { slot: 'groupBy' }, rows: { builtin: 'ring' }, y: { builtin: 'reprobed' } } },
        chart: { onSaveImage, onSelectPoints: marksMenu(plotItems, items, (info, one) => cellName(info, one, 'in a ring')) },
      });
      card.card.style.minHeight = '300px';
      elements.push(card.card);
      named.reprobed = card.card;
      destroyFns.push(card.destroy);
    }

    return { elements, named, destroy: () => { for (const d of destroyFns) d(); } };
  }

  /**
   * The test-values and functional-tests tables for `items` (the Data tab's
   * Statistics view). They were Overview cards; the computation is unchanged.
   */
  function buildStatisticsCards(
    items: Item[],
    testDefs: TestDef[],
    /** UNFILTERED defs: the functional table needs the `testType: 'F'` entries. */
    allTestDefs: TestDef[],
  ): { cards: HTMLElement[]; destroy: () => void } {
    if (!items.length) return { cards: [], destroy: () => {} };
    const diesByWafer = items.map(it => it.dies);
    const allDies = items.flatMap(it => it.dies);
    const summaries = items.map(it => it.statsSummary);
    const perWaferSummaries = summaries.every((s): s is StatsSummary => s !== undefined) ? summaries : undefined;
    const destroyFns: Array<() => void> = [];

    // Rendered as a table (one row per test, columns per stat) — reads far
    // better than a stacked kv-block per test, and a table with several
    // stat columns needs real width, so it's promoted to a full-width
    // sibling of the grid (like the metadata card) rather than a squeezed
    // grid item.
    const cards: HTMLElement[] = [];
    let testValuesCard: HTMLElement | null = null;
    if (testDefs.length) {
      // Full column set and a Ppk column: this card is a full-width sibling of
      // the grid, not the 260px docked panel, so it carries the descriptive
      // statistics the panel's compact variant leaves to the report/CSV.
      //
      // Built in slices, like the panel's own copy: on a large lot the pooled
      // statistics behind it are seconds of work when Insights opens before the
      // panel has finished them. It then joins the panel's pass (see
      // `pooledTestStatsSteps`) rather than repeating it, and the rest of the
      // Overview is usable meanwhile. Already computed, it is built in the
      // first slice, before this function returns, with no placeholder.
      const card = plainCard();
      let built: HTMLElement | null = null;
      const run = runChunked(buildLotTestSectionSteps(
        allDies, testDefs, undefined, perWaferSummaries, onSaveText,
        diesByWafer.map(d => ({ dies: d })), undefined, 'full',
      ), {
        onDone: section => {
          built = section;
          card.removeAttribute('aria-busy');
          if (section) card.replaceChildren(section);
          else card.remove();
        },
      });
      if (run.done) {
        if (built) testValuesCard = card;
      } else {
        const note = doc.createElement('div');
        note.textContent = 'Computing test statistics…';
        Object.assign(note.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
        card.setAttribute('aria-busy', 'true');
        card.appendChild(note);
        testValuesCard = card;
        destroyFns.push(() => run.cancel());
      }
    }
    // Functional tests get their own pass-rate card — they are excluded from the
    // parametric test-values table above (mean/σ of a pass/fail outcome is
    // meaningless), not silently dropped from Insights.
    let functionalCard: HTMLElement | null = null;
    if (allTestDefs.length) {
      const functional = buildLotFunctionalSection(allDies, allTestDefs, perWaferSummaries, onSaveText);
      if (functional) { const c = plainCard(); c.appendChild(functional); functionalCard = c; }
    }
    if (testValuesCard) cards.push(testValuesCard);
    if (functionalCard) cards.push(functionalCard);
    return { cards, destroy: () => { for (const d of destroyFns) d(); } };
  }

  /**
   * The Overview's headline tiles.
   *
   * For a single wafer these replace the "Yield by wafer" bar chart — a one-bar
   * chart with sort controls that can never reorder anything communicates nothing
   * a stat tile doesn't.
   *
   * For a lot they are additive, and were missing entirely: a lot's Overview
   * opened straight into the yield chart, stating no wafer count, no die count and
   * no exclusions — the population every chart below it is computed over went
   * unnamed. That is the same gap the docked lot Summary panel had, and the same
   * rule in CLAUDE.md applies: an aggregated population must be identified.
   *
   * Yield is the wafers' passing dies over their tested dies, the same figure as
   * the Summary panel's lot yield (`LotStatsSummary.stats.yield`).
   */
  function renderOverviewTiles(items: Item[]): HTMLElement {
    const passBinsLabel = describePassBins(items.map(it => it.passBins));
    const single = items.length === 1;
    const item = items[0];

    const card = plainCard();
    Object.assign(card.style, { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md } as Partial<CSSStyleDeclaration>);

    /** The rule belongs BETWEEN items — the last one has nothing to separate it
     *  from, and a trailing divider reads as an unfinished row. */
    const dropTrailingDivider = (row: HTMLElement): HTMLElement => {
      const last = row.lastElementChild as HTMLElement | null;
      if (last) Object.assign(last.style, { borderRight: 'none', paddingRight: '0', marginRight: '0' });
      return row;
    };

    // A stat READOUT, not a card. These were three bordered boxes with 20px
    // figures, taking a full band with most of the row empty, to carry three
    // facts. The numbers still need emphasis — they name the population every
    // chart below is computed over — but the box chrome around each one was
    // paying for itself in vertical space and giving nothing back. Value and
    // label sit on one baseline; a rule between them does the separating a
    // border used to.
    function tile(value: string, label: string, sublabel?: string): HTMLDivElement {
      const t = doc.createElement('div');
      Object.assign(t.style, {
        display: 'flex', alignItems: 'baseline', gap: SPACE.sm,
        paddingRight: SPACE.xxl, marginRight: SPACE.md,
        borderRight: `1px solid ${CLR.menuBorder}`,
      } as Partial<CSSStyleDeclaration>);
      const v = doc.createElement('div');
      v.textContent = value;
      Object.assign(v.style, { fontSize: FONT.heading, fontWeight: '700', color: CLR.value, lineHeight: LEADING.tight } as Partial<CSSStyleDeclaration>);
      const l = doc.createElement('div');
      l.textContent = label;
      Object.assign(l.style, { fontSize: FONT.body, color: CLR.label } as Partial<CSSStyleDeclaration>);
      t.append(v, l);
      if (sublabel) {
        const sub = doc.createElement('div');
        sub.textContent = sublabel;
        Object.assign(sub.style, { fontSize: FONT.meta, color: CLR.label, opacity: ALPHA.muted } as Partial<CSSStyleDeclaration>);
        t.appendChild(sub);
      }
      return t;
    }

    if (single) {
      const yieldPct = buildYieldData([{ ...item, key: item.waferIndex }])[0]?.percent;
      if (yieldPct !== undefined) card.appendChild(tile(`${yieldPct.toFixed(1)}%`, `Yield · pass: ${passBinsLabel}`));
      card.appendChild(tile(String(item.dies.length), 'Total dies'));
      return dropTrailingDivider(card) as HTMLDivElement;
    }

    card.appendChild(tile(String(items.length), 'Wafers'));

    // The yield of the wafers in view: passing dies over tested dies, summed over them (`buildYieldDataCombined`,
    // the rule `LotStatsSummary.stats.yield` follows), so the tile reads as the Summary panel's lot yield.
    const combined = buildYieldDataCombined(
      [{ key: 'all', items: items.map(it => ({ ...it, key: it.waferIndex })) }],
    )[0];
    const anyYield = buildYieldData(items.map(it => ({ ...it, key: it.waferIndex }))).some(d => Number.isFinite(d.percent));
    if (combined && anyYield) {
      card.appendChild(tile(`${combined.percent.toFixed(1)}%`, `Yield · pass: ${passBinsLabel}`));
    }

    // Analysed/excluded from the per-wafer StatsSummary where every wafer has
    // one; otherwise the raw die total, which is all this tab can honestly claim.
    const summaries = items.map(it => it.statsSummary);
    if (summaries.every((s): s is StatsSummary => s !== undefined)) {
      const analysed = summaries.reduce((a, s) => a + s.stats.analyzedDies, 0);
      const excluded = summaries.reduce((a, s) => a + s.stats.excludedDies, 0);
      card.appendChild(tile(analysed.toLocaleString(), 'Dies analysed',
        excluded ? `${excluded.toLocaleString()} excluded` : undefined));
    } else {
      card.appendChild(tile(items.reduce((a, it) => a + it.dies.length, 0).toLocaleString(), 'Total dies'));
    }
    return dropTrailingDivider(card) as HTMLDivElement;
  }

  // ── The Overview's tables (v3): plain cards framed as the charts are ──────────────────────────────────────────────

  /** A table card: its title, an optional note on what it counts, and the body to fill. */
  function tableCard(title: string, note?: string): { card: HTMLDivElement; body: HTMLElement } {
    const card = plainCard();
    card.style.gap = SPACE.sm;
    card.dataset.wmapChartTitle = title;
    const h = doc.createElement('div');
    h.textContent = title;
    Object.assign(h.style, { fontSize: FONT.heading, fontWeight: '600', color: CLR.value, paddingBottom: '6px', borderBottom: `1px solid ${CLR.menuBorder}` } as Partial<CSSStyleDeclaration>);
    card.appendChild(h);
    if (note) {
      const n = doc.createElement('div');
      n.textContent = note;
      Object.assign(n.style, { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base } as Partial<CSSStyleDeclaration>);
      card.appendChild(n);
    }
    const body = doc.createElement('div');
    body.style.overflowX = 'auto';
    card.appendChild(body);
    return { card, body };
  }

  /** A compact table: header cells, then rows of cells (text, or an element); `numeric` columns align right. */
  function miniTable(head: Array<{ label: string; numeric?: boolean; swatch?: string }>, rows: Array<Array<string | HTMLElement>>, onCell?: (r: number, c: number, e: MouseEvent) => void,
    opens: (r: number, c: number) => boolean = () => true): HTMLTableElement {
    const t = doc.createElement('table');
    Object.assign(t.style, { width: '100%', borderCollapse: 'collapse', fontSize: FONT.body, color: CLR.text, fontVariantNumeric: 'tabular-nums' } as Partial<CSSStyleDeclaration>);
    const tr0 = doc.createElement('tr');
    for (const h of head) {
      const th = doc.createElement('th');
      th.textContent = h.label;
      th.scope = 'col';
      // A bin's column carries the bin's map colour as a swatch: the key to the colours in its cells.
      if (h.swatch) {
        const sw = doc.createElement('span');
        sw.setAttribute('aria-hidden', 'true');
        sw.style.cssText = `${chartSwatchCss(h.swatch)};margin-right:${SPACE.xs};vertical-align:baseline`;
        th.prepend(sw);
      }
      Object.assign(th.style, { textAlign: h.numeric ? 'right' : 'left', fontWeight: '500', color: CLR.label, fontSize: FONT.body, padding: `${SPACE.xs} ${SPACE.sm}`, borderBottom: `1px solid ${CLR.menuBorder}`, whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
      tr0.appendChild(th);
    }
    const thead = doc.createElement('thead'); thead.appendChild(tr0); t.appendChild(thead);
    const tbody = doc.createElement('tbody');
    rows.forEach((row, ri) => {
      const tr = doc.createElement('tr');
      row.forEach((cell, ci) => {
        const td = doc.createElement('td');
        if (typeof cell === 'string') td.textContent = cell; else td.appendChild(cell);
        Object.assign(td.style, { padding: `${SPACE.xxs} ${SPACE.sm}`, borderBottom: `1px solid ${CLR.separator}`, textAlign: head[ci]?.numeric ? 'right' : 'left', whiteSpace: ci === 0 ? 'nowrap' : '' } as Partial<CSSStyleDeclaration>);
        if (onCell && ci > 0 && opens(ri, ci)) {
          td.style.cursor = 'pointer';
          td.addEventListener('click', e => onCell(ri, ci, e));
          // The same drill-down from the keyboard: the cell takes focus, and Enter or Space opens it where it stands.
          td.tabIndex = 0;
          td.addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            const box = td.getBoundingClientRect();
            // Dispatched on the cell, so the menu has it as its anchor and gets the focus back to it.
            td.dispatchEvent(new (doc.defaultView ?? window).MouseEvent('click', { clientX: box.left + box.width / 2, clientY: box.bottom, bubbles: true }));
          });
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    t.appendChild(tbody);
    return t;
  }

  /**
   * Tests behind each bin: for each fail bin, how many of its dies fail each test. A die that fails several tests counts
   * under each, and the card says so. A cell opens its dies.
   */
  function testsBehindBinsCard(items: Item[], allTestDefs: TestDef[]): HTMLElement | null {
    // The figures are the shared ones (stats/overview.ts), as a presentation's table counts them.
    const behind = testsBehindBins(items, allTestDefs);
    if (!behind) return null;
    const { field, bins } = behind;
    let colours = field === 'sbin' ? getBinColors().soft : getBinColors().hard;
    const shown = behind.rows.map(r => ({ ...r.test, total: r.total, counts: r.counts }));
    const max = largestCount(behind.rows);
    const { card, body } = tableCard('Tests behind each bin', 'Dies in each fail bin that fail each test. A die that fails several tests counts under each. Click a count for its dies.');
    const cell = (n: number, bin: number): HTMLElement => {
      const span = doc.createElement('span');
      span.textContent = n ? n.toLocaleString('en-GB') : '·';
      const c = colours.get(bin) ?? CLR.separator;
      Object.assign(span.style, { display: 'block', textAlign: 'right', padding: '0 4px', borderRadius: RADIUS.control,
        background: n ? `color-mix(in srgb, ${c} ${Math.round(12 + 50 * n / max)}%, transparent)` : 'transparent' } as Partial<CSSStyleDeclaration>);
      return span;
    };
    // Drawn again where it stands when the reader's colours change: the bins' colours are read each time it is filled.
    const fill = (): void => {
      colours = field === 'sbin' ? getBinColors().soft : getBinColors().hard;
      body.replaceChildren();
      body.appendChild(miniTable(
      [{ label: 'Test' }, ...bins.map(b => ({ label: `${field === 'sbin' ? 'Soft bin' : 'Bin'} ${b}`, numeric: true, swatch: colours.get(b) })), { label: 'Dies', numeric: true }],
      shown.map(t => [testLabel(t.def, t.def.testNumber), ...bins.map((b, k) => cell(t.counts[k], b)), t.total.toLocaleString('en-GB')]),
      (r, c, e) => {
        const t = shown[r];
        const bin = bins[c - 1];
        openRuleMenu(e, items, `failing ${testLabel(t.def, t.def.testNumber)}${bin !== undefined ? ` in ${field === 'sbin' ? 'soft' : 'hard'} bin ${bin}` : ' in a fail bin'}`,
          behindBinsRule(field, { def: t.def, kind: t.kind }, bin), isParametricTest(t.def) ? t.def.testNumber : undefined);
      }));
    };
    fill();
    onRepaint(card, fill);
    if (behind.more > 0) {
      const more = doc.createElement('div');
      more.textContent = `${behind.more} more tests fail dies: see the Data tab.`;
      Object.assign(more.style, { fontSize: FONT.body, color: CLR.label } as Partial<CSSStyleDeclaration>);
      card.appendChild(more);
    }
    return card;
  }

  /**
   * Test shifts in each fail bin: for each fail bin, how far its dies read from the passing dies on each test
   * (stats/binShifts.ts). A cell opens its dies.
   */
  function testShiftsCard(items: Item[], shifts: TestShiftsByBin): HTMLElement {
    const { field, bins, rows } = shifts;
    const binWord = field === 'sbin' ? 'Soft bin' : 'Bin';
    const { card, body } = tableCard('Test shifts in each fail bin',
      'How far each fail bin’s middle value is from that of the passing dies on the same wafer, in standard deviations (σ) of the passing dies. '
      + 'A shaded, bold cell is a clear difference: 1σ or more, and more than chance would give. It does not show why the dies failed. Click a cell for its dies.');
    const cell = (r: number, k: number): HTMLElement => {
      const c = rows[r].cells[k];
      const span = doc.createElement('span');
      span.textContent = c ? shiftText(c.shift) : '·';
      // The end of the reader's signed scale on the cell's side, deeper for a larger shift, up to 3σ.
      const end = c?.clear ? divergingColor(c.shift > 0 ? 1 : 0, getReaderColors().dataColors, quietOf(rootEl)) : '';
      Object.assign(span.style, { display: 'block', textAlign: 'right', padding: '0 4px', borderRadius: RADIUS.control, fontWeight: c?.clear ? '600' : '',
        color: c?.clear ? CLR.value : '',
        background: c?.clear ? `color-mix(in srgb, ${end} ${Math.round(12 * Math.min(3, Math.abs(c.shift)))}%, transparent)` : 'transparent' } as Partial<CSSStyleDeclaration>);
      return span;
    };
    // Drawn again where it stands when the reader's colours change: the bins' and the scale's colours are read each time.
    const fill = (): void => {
      const colours = field === 'sbin' ? getBinColors().soft : getBinColors().hard;
      const table = miniTable(
        [{ label: 'Test' }, ...bins.map(b => ({ label: `${binWord} ${b.bin} (${b.dies.toLocaleString('en-GB')})`, numeric: true, swatch: colours.get(b.bin) }))],
        rows.map((row, r) => [testLabel(row.def, row.def.testNumber), ...bins.map((_b, k) => cell(r, k))]),
        (r, c, e) => {
          const { def } = rows[r];
          const { bin } = bins[c - 1];
          openRuleMenu(e, items, `in ${binWord === 'Bin' ? 'hard bin' : 'soft bin'} ${bin} with a value for ${testLabel(def, def.testNumber)}`,
            binShiftRule(items, field, def.testNumber, bin), def.testNumber);
        },
        (r, c) => !!rows[r].cells[c - 1]);
      // On the table cell, which takes the keyboard focus: how many dies the figure is of, and whether it is clear.
      table.querySelectorAll('tbody tr').forEach((tr, r) => rows[r].cells.forEach((c, k) => wireTooltip(tr.children[k + 1] as HTMLElement,
        c ? `${c.n.toLocaleString('en-GB')} dies with a value${c.clear ? ' · a clear difference' : ''}` : `Fewer than ${SHIFT_MIN_DIES} dies with a value`)));
      body.replaceChildren(table);
    };
    fill();
    onRepaint(card, fill);
    const notes = [
      ...(shifts.more ? [`Showing the ${rows.length} tests that differ most, of ${rows.length + shifts.more}.`] : []),
      ...(rows.some(r => r.cells.some(c => !c)) ? [`· means fewer than ${SHIFT_MIN_DIES} dies with a value.`] : []),
      ...(shifts.leftOut ? [`A wafer with fewer than ${SHIFT_MIN_PASSING} passing dies for a test is left out of that test.`] : []),
    ];
    if (notes.length) {
      const note = doc.createElement('div');
      note.textContent = notes.join(' ');
      Object.assign(note.style, { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base } as Partial<CSSStyleDeclaration>);
      card.appendChild(note);
    }
    return card;
  }

  /**
   * Tests by wafer (z-scores): the tests whose wafers differ most, as a grid. On Distributions, and on the Overview when
   * no test can be judged. Needs two wafers and two tests that differ between them.
   */
  function testsByWaferCard(items: Item[], plotItems: ReturnType<typeof toPlotItems>, ctx: Parameters<typeof renderCardWithSave>[0]['ctx'], testDefs: TestDef[]): ReturnType<typeof renderCardWithSave> | undefined {
    const gridTests = items.length >= 2
      ? rankTestsByWaferSpread(items.map(it => ({ dies: it.dies })), testDefs.filter(t => t.testNumber !== undefined && isParametricTest(t)).map(t => t.testNumber!), TESTS_BY_WAFER)
      : [];
    if (gridTests.length < 2) return undefined;
    const handle = renderCardWithSave({
      doc, editAsPlot, items: plotItems, ctx,
      spec: { id: 'card-tests-wafer', title: 'Tests by wafer (z-scores)', chart: 'heatmap', level: 'wafer', aggregate: 'mean', normalize: 'zscore',
        fields: { x: { builtin: 'wafer' }, y: { tests: gridTests } } },
      chart: { onSaveImage, onSelectPoints: marksMenu(plotItems, items, (info, one) => `${one ? '' : `in ${info?.cell?.column ?? 'the group'}, `}for ${info?.cell?.row ?? 'a test'}`, info => testNumberNamed(testDefs, info?.cell?.row)) },
    });
    handle.card.style.minHeight = '300px';
    return handle;
  }

  /** Parametric tests outside their limits: below and above, as two shades of one bar, with Ppk from the capability figures. */
  function limitsCard(items: Item[], testDefs: TestDef[]): HTMLElement | null {
    // The shared counts (stats/overview.ts): each value judged against its limits as the analysis judges it.
    const rows = testsOutsideLimits(items, testDefs).map(r => ({ def: r.def, lo: r.low, hi: r.high, ppk: r.ppk }));
    if (!rows.length) return null;
    const max = rows[0].lo + rows[0].hi;
    const { card, body } = tableCard('Parametric tests outside limits', 'Dies below the low limit (light) and above the high limit (dark). Ppk against the same limits. Click a row for its dies.');
    const bar = (lo: number, hi: number): HTMLElement => {
      const track = doc.createElement('span');
      Object.assign(track.style, { display: 'flex', width: '160px', height: '9px', borderRadius: RADIUS.pill, background: CLR.separator, overflow: 'hidden' } as Partial<CSSStyleDeclaration>);
      const seg = (n: number, mix: number) => { const e = doc.createElement('span'); Object.assign(e.style, { width: `${100 * n / max}%`, background: `color-mix(in srgb, ${CLR.barFill} ${mix}%, ${CLR.panelBg})` } as Partial<CSSStyleDeclaration>); return e; };
      track.append(seg(lo, 45), seg(hi, 100));
      track.setAttribute('aria-hidden', 'true');
      return track;
    };
    const ppkCell = (v: number | undefined): HTMLElement => {
      const e = doc.createElement('span');
      e.textContent = v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(2);
      if (v !== undefined && v < 1) Object.assign(e.style, { color: CLR.warnText, fontWeight: '600' } as Partial<CSSStyleDeclaration>);
      return e;
    };
    body.appendChild(miniTable(
      [{ label: 'Test' }, { label: '' }, { label: 'Dies', numeric: true }, { label: 'Low / high', numeric: true }, { label: 'Ppk', numeric: true }],
      rows.map(r => [testLabel(r.def, r.def.testNumber), bar(r.lo, r.hi), (r.lo + r.hi).toLocaleString('en-GB'), `${r.lo} / ${r.hi}`, ppkCell(r.ppk)]),
      (ri, _c, e) => { const r = rows[ri]; openRuleMenu(e, items, `outside the limits of ${testLabel(r.def, r.def.testNumber)}`, outsideLimitsRule(r.def), r.def.testNumber); }));
    return card;
  }

  /**
   * Test fail rate by site: each test's fail rate on each test site, with the yield on top. A cell is shaded when its rate
   * is more than 2.5 times the median of the other sites and at least 2 points above it: a site's probe or channel.
   */
  function siteFailCard(items: Item[], allTestDefs: TestDef[]): { card: HTMLElement; flagged: boolean } | null {
    // The shared rates and flags (stats/overview.ts).
    const rates = siteFailRates(items, allTestDefs);
    if (!rates) return null;
    const { sites } = rates;
    const ranked = rates.rows.map(r => ({ ...r.test, rates: r.rates, flags: r.flagged, flagged: r.flagged.some(Boolean) }));
    const { card, body } = tableCard('Test fail rate by site', 'The share of each site’s dies that fail each test. A shaded cell is a site failing a test at more than 2.5 times the other sites’ rate. Click a cell for its dies.');
    const pctCell = (v: number, on: boolean): HTMLElement => {
      const e = doc.createElement('span');
      e.textContent = `${v.toFixed(1)}%`;
      if (on) Object.assign(e.style, { display: 'block', padding: '0 4px', borderRadius: RADIUS.control, color: CLR.warnText, fontWeight: '600', background: CLR.warnBg } as Partial<CSSStyleDeclaration>);
      return e;
    };
    const yieldRow = ['Yield', ...rates.yields.map(y => `${y.toFixed(1)}%`)];
    body.appendChild(miniTable(
      [{ label: 'Test' }, ...sites.map(s => ({ label: `Site ${s}`, numeric: true }))],
      [yieldRow, ...ranked.map(t => [testLabel(t.def, t.def.testNumber), ...sites.map((_s, k) => pctCell(t.rates[k], t.flags[k]))])],
      (r, c, e) => {
        const site = sites[c - 1];
        if (r === 0) { openRuleMenu(e, items, `at site ${site}`, siteRule(site)); return; }
        const t = ranked[r - 1];
        openRuleMenu(e, items, `failing ${testLabel(t.def, t.def.testNumber)} at site ${site}`, siteRule(site, { def: t.def, kind: t.kind }),
          isParametricTest(t.def) ? t.def.testNumber : undefined);
      }));
    return { card, flagged: ranked.some(t => t.flagged) };
  }

  function renderOverviewSection(
    items: Item[],
    testDefs: TestDef[],
    allTestDefs: TestDef[],
    groups: { key: string; items: Item[] }[] | undefined,
    groupLabelText: string | undefined,
  ): { card: HTMLElement; destroy: () => void } {
    const outer = doc.createElement('div');
    Object.assign(outer.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg } as Partial<CSSStyleDeclaration>);
    const destroys: Array<() => void> = [];
    const single = items.length === 1 && !groups;

    // The lot line: what every chart below counts. Not while grouped (the line is lot-wide, the charts are by group).
    const tiles = items.length && !groups ? renderOverviewTiles(items) : null;
    if (tiles) outer.appendChild(tiles);

    // What the analysis says, placed in the section it is about. A filter narrows the charts to a population the analysis
    // was not made from, so then the sentences are the sections' own figures only.
    const { summary, listed } = analysisOf(items);
    // In Worth a look's order already (`worthItems`); each item in its group (`ITEM_GROUP`, shared with a presentation).
    const itemsOf = (section: string) => listed.filter(it => ITEM_GROUP[it.category] === section);
    groupYieldKeys = new Set();

    /** A section's one sentence, with its level when it is an item's. */
    const sentenceLine = (id: OverviewGroup, sentence: { text: string; level?: 'high' | 'medium' | 'low' }): HTMLElement => {
      const p = doc.createElement('div');
      p.dataset.wmapOverviewSentence = id;
      Object.assign(p.style, { display: 'flex', alignItems: 'baseline', gap: SPACE.sm, fontSize: FONT.body, color: CLR.text, lineHeight: LEADING.base,
        borderLeft: `3px solid ${sentence.level === 'high' ? CLR.warnText : CLR.controlBorder}`, padding: `${SPACE.xxs} 0 ${SPACE.xxs} ${SPACE.md}` } as Partial<CSSStyleDeclaration>);
      if (sentence.level) p.appendChild(importanceMark(doc, sentence.level, LEVEL_WORD[sentence.level], `Impact: ${LEVEL_WORD[sentence.level]}`));
      const t = doc.createElement('span');
      t.textContent = sentence.text;
      p.appendChild(t);
      return p;
    };

    /** One section: a heading, one sentence (its top item with its level, else its own figures), then its cards. */
    const section = (id: OverviewGroup, sentence: { text: string; level?: 'high' | 'medium' | 'low' } | null, cards: HTMLElement[], full = false): HTMLElement | null => {
      if (!cards.length) return null;
      const box = doc.createElement('section');
      box.dataset.wmapOverviewSection = id;
      box.dataset.wmapNavSection = OVERVIEW_GROUP_LABELS[id];
      Object.assign(box.style, { display: 'flex', flexDirection: 'column', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
      const h = doc.createElement('h3');
      h.textContent = OVERVIEW_GROUP_LABELS[id];
      Object.assign(h.style, { margin: `${SPACE.sm} 0 0`, fontSize: FONT.heading, fontWeight: '600', color: CLR.value } as Partial<CSSStyleDeclaration>);
      box.appendChild(h);
      const keys = itemsOf(id).map(synthesisKey);
      if (keys.length) box.dataset.wmapWorthKeys = keys.join(WORTH_KEY_SEPARATOR);
      if (sentence) box.appendChild(sentenceLine(id, sentence));
      if (full) for (const c of cards) box.appendChild(c);
      else { const grid = makeChartGridWrap(doc); for (const c of cards) grid.appendChild(c); box.appendChild(grid); }
      return box;
    };

    const yieldBins = renderYieldBinsSection(items, groups, groupLabelText, !single);
    const details = renderOverviewDetailsCards(items, testDefs, allTestDefs, groups, groupLabelText);
    destroys.push(yieldBins.destroy, details.destroy);
    const sections: Array<HTMLElement | null> = [];

    // 1. Yield: the yield chart and each wafer's bins.
    if (!single) {
      const ys = buildYieldData(items.map(it => ({ ...it, key: it.waferIndex })));
      // The sentences are the shared ones (stats/overview.ts), as a presentation's groups open with them.
      const facts = yieldSentence(listed, ys.map((y, i) => ({ yieldPercent: y.percent, label: items[i].identity ?? items[i].label.replace(/\s*·\s*\d+(\.\d+)?%$/, '') })));
      const binsByWafer = renderCardWithSave({
        doc, editAsPlot, ctx: { testDefs: allTestDefs, groupBy: groups ? analysisGroupKey : undefined, curation: deps.attributes, lotValues, valueColor },
        items: toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() }))),
        spec: { id: 'card-bins-by-wafer', title: 'Bins by wafer', chart: 'bar', stack: 'percent',
          fields: { x: groups ? [{ slot: 'groupBy' }, { builtin: 'wafer' }] : { builtin: 'wafer' }, color: { builtin: binFieldOf(items.map(it => it.dies)) } } } as CardSpec,
        chart: { onSaveImage, binColors: getBinColors(), getBinColors, readerColors: getReaderColors(), onWaferMenu: waferContextMenu(items),
          onOpenWafer: openWafer ? (i, tn, view) => openWaferDetailModal(items[i]?.waferIndex ?? i, `Wafer ${items[i]?.label}`, tn, view) : undefined },
      });
      binsByWafer.card.style.minHeight = '320px';
      destroys.push(binsByWafer.destroy);
      sections.push(section('yield', facts, [...(yieldBins.yieldCard ? [yieldBins.yieldCard] : []), binsByWafer.card]));
    }

    // 2. Bins: the pareto, and the tests behind each bin.
    {
      const facts = binsSentence(items);
      const behind = testsBehindBinsCard(items, allTestDefs);
      sections.push(section('bins', facts, [yieldBins.binCard, ...(behind ? [behind] : [])]));
    }

    // 3. Tests: outside limits with Ppk, and every test's pass rate. With no test that can be judged (no limits, tester
    // flags or functional tests): how the tests differ in each fail bin, and between wafers.
    {
      const limits = limitsCard(items, testDefs);
      if (limits || details.named.passRate) {
        const facts = testsSentence((summary?.stats as { testSpecYield?: Array<{ label: string; failLowDies: number; failHighDies: number; totalDies: number }> } | undefined)?.testSpecYield);
        sections.push(section('tests', facts, [...(limits ? [limits] : []), ...(details.named.passRate ? [details.named.passRate] : [])]));
      } else sections.push(unjudgedTestsSection());
    }

    /**
     * Tests when none can be judged. Neither card holds up the rest of the Overview: on a large lot the shifts take
     * seconds and are worked out in slices, and the grid is drawn once the Overview is on screen.
     */
    function unjudgedTestsSection(): HTMLElement | null {
      const parametric = testDefs.filter(isParametricTest).length;
      if (!parametric) return null;
      const wantsGrid = items.length >= 2 && parametric >= 2;
      const busy = (text: string): HTMLElement => {
        const card = plainCard();
        card.textContent = text;
        Object.assign(card.style, { color: CLR.label, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
        card.setAttribute('aria-busy', 'true');
        return card;
      };
      let box: HTMLElement | null = null;
      /** Puts a finished card in its slot, or takes the slot away; a section left with no card goes too. */
      const settle = (slot: HTMLElement, card: HTMLElement | null): void => {
        if (card) { slot.replaceWith(card); return; }
        slot.remove();
        if (box && !box.querySelector('[data-wmap-chart-title], [aria-busy]')) { box.remove(); updateSectionNav(); }
      };

      const shiftsSlot = busy('Comparing the fail bins’ test values…');
      const placeShifts = (shifts: TestShiftsByBin | null): void => {
        settle(shiftsSlot, shifts ? testShiftsCard(items, shifts) : null);
        if (shifts) box?.querySelector('h3')?.after(sentenceLine('tests', binShiftSentence(shifts)));
      };
      let early: { shifts: TestShiftsByBin | null } | null = null;
      // A short first slice: a small lot's shifts are there at once, a large lot's barely delay the Overview.
      const run = runChunked(testShiftsByBinSteps(items, testDefs), {
        firstSliceMs: 30,
        onDone: shifts => { if (box) placeShifts(shifts); else early = { shifts }; },
      });
      destroys.push(() => run.cancel());
      const ready = early as { shifts: TestShiftsByBin | null } | null;
      if (ready && !ready.shifts && !wantsGrid) return null;

      const gridSlot = wantsGrid ? busy('Drawing Tests by wafer…') : null;
      box = section('tests', null, [shiftsSlot, ...(gridSlot ? [gridSlot] : [])]);
      if (ready) placeShifts(ready.shifts);
      if (gridSlot) {
        destroys.push(afterPaint(() => {
          const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() })));
          const grid = testsByWaferCard(items, plotItems,
            { testDefs, groupBy: groups ? analysisGroupKey : strongestField(items), curation: deps.attributes, lotValues, valueColor }, testDefs);
          if (grid) destroys.push(grid.destroy);
          settle(gridSlot, grid?.card ?? null);
        }, doc));
      }
      return box;
    }

    // 4. Where: on the tester (sites) and on the wafer (rings); the other region charts behind "More charts".
    {
      const sites = siteFailCard(items, allTestDefs);
      // The kinds of region the section's items are about, from the chart each item is drawn as: such a region's chart is
      // shown with the ring and site charts, not folded under More charts, so the sentence and the charts tell one story.
      const whereItems = itemsOf('where');
      const namedKinds = new Set(whereItems.map(it => regionCardOf(it.chart)).filter((k): k is RegionCard => !!k));
      // Each region's card carries the keys of the items about it, so an item's Chart link lands on that card.
      for (const k of namedKinds) {
        const card = details.named[k];
        const keys = whereItems.filter(it => regionCardOf(it.chart) === k).map(synthesisKey);
        if (card && keys.length) card.dataset.wmapWorthKeys = keys.join(WORTH_KEY_SEPARATOR);
      }
      // The region the leading item is about first, as the sentence names it; then the others named; then the charts shown
      // always (the test sites, the rings).
      const named = [...namedKinds].map(k => details.named[k]).filter((c): c is HTMLElement => !!c);
      const where = [...new Set([...named, ...(sites ? [sites.card] : []), ...(details.named.ring ? [details.named.ring] : [])])];
      const more = (['quadrant', 'reticle', 'site', 'reprobed'] as const).filter(k => !namedKinds.has(k as RegionCard)).flatMap(k => (details.named[k] ? [details.named[k]!] : []));
      // With nothing of its own to show, the section shows the other region charts directly rather than dropping them.
      const shown = where.length ? where : more;
      const rest = where.length ? more : [];
      const facts = whereSentence(summary && listed, shown.length > 0);
      const sec = section('where', facts, shown);
      const line = summary ? null : sec?.querySelector<HTMLElement>('[data-wmap-overview-sentence]');
      if (line) offerAnalysis(line, items);
      if (sec && rest.length) {
        const grid = makeChartGridWrap(doc);
        for (const c of rest) grid.appendChild(c);
        grid.style.display = 'none';
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = `▸ More charts (${rest.length})`;
        btn.dataset.wmapOverviewMore = 'where';
        btn.setAttribute('aria-expanded', 'false');
        Object.assign(btn.style, { alignSelf: 'flex-start', border: 'none', background: 'none', padding: '0', cursor: 'pointer', font: 'inherit', fontSize: FONT.body, color: CLR.iconActive } as Partial<CSSStyleDeclaration>);
        wireControlHover(btn, 'bare');
        btn.addEventListener('click', () => {
          const open = grid.style.display === 'none';
          grid.style.display = open ? '' : 'none';
          btn.textContent = `${open ? '▾' : '▸'} More charts (${rest.length})`;
          btn.setAttribute('aria-expanded', String(open));
        });
        sec.append(btn, grid);
      }
      sections.push(sec);
    }

    // 5. Why: which wafer field divides yield.
    if (items.length >= 4 && dividingFields.length) {
      const commonality = renderCommonalityPanel({
        wafers: items, fields: dividingFields, curation, groupedBy: analysisGroupKey,
        onGroupBy: key => { setGroupKey(key); render(); },
        ownerDocument: doc,
      });
      for (const it of itemsOf('why')) groupYieldKeys.add(synthesisKey(it));
      sections.push(section('why', whySentence(summary && listed), [commonality.card], true));
    }

    // The sections are linked from the line under the tabs (`updateSectionNav`), which stays in reach while they scroll.
    const present = sections.filter((x): x is HTMLElement => !!x);
    for (const sec of present) outer.appendChild(sec);

    // Part average testing: one line that opens its card in place.
    const pat = renderPatCard({ items: items.map(it => ({ ...it, ringCount: getRingCount() })), testDefs: allTestDefs, ownerDocument: doc, showMap: deps.showPatMap });
    if (pat) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.dataset.wmapOverviewMore = 'pat';
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = '▸ Part average testing';
      Object.assign(btn.style, { alignSelf: 'flex-start', border: 'none', background: 'none', padding: '0', cursor: 'pointer', font: 'inherit', fontSize: FONT.body, fontWeight: '600', color: CLR.value } as Partial<CSSStyleDeclaration>);
      wireControlHover(btn, 'bare');
      pat.card.style.display = 'none';
      btn.addEventListener('click', () => {
        const open = pat.card.style.display === 'none';
        pat.card.style.display = open ? '' : 'none';
        btn.textContent = `${open ? '▾' : '▸'} Part average testing`;
        btn.setAttribute('aria-expanded', String(open));
      });
      outer.append(btn, pat.card);
    }

    outer.appendChild(dataTabLink());
    return { card: outer, destroy: () => { for (const d of destroys) d(); } };
  }

  /** The Overview's pointer to the tables that used to sit at its foot. */
  function dataTabLink(): HTMLElement {
    const row = doc.createElement('div');
    Object.assign(row.style, { fontSize: FONT.body, color: CLR.label } as Partial<CSSStyleDeclaration>);
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Data tab';
    btn.dataset.wmapOpenDataTab = '1';
    Object.assign(btn.style, {
      border: 'none', background: 'none', padding: '0', cursor: 'pointer', font: 'inherit',
      color: CLR.iconActive, textDecoration: 'underline',
    } as Partial<CSSStyleDeclaration>);
    wireControlHover(btn, 'bare');
    btn.addEventListener('click', () => { activeView = 'data'; render({ keepSections: true }); });
    row.append('Test statistics, every die and every wafer as tables, with CSV export: see the ', btn, '.');
    return row;
  }

  /**
   * The Plot tab's section. Loaded on first use, like the drilldown's editor: the chart, the editor and the
   * file handling are not part of what opening Insights downloads, and most readers never open this tab.
   */
  function renderPlotBlock(
    items: Item[],
    allTestDefs: TestDef[],
    groupBy: string | undefined,
    groupLabel: string | undefined,
  ): { card: HTMLElement; destroy: () => void } {
    const host = doc.createElement('div');
    host.style.width = '100%';
    let inner: { destroy: () => void } | undefined;
    let gone = false;
    void import('./plotTab.js').then(({ createPlotSection }) => {
      if (gone) return;
      const section = createPlotSection({
        doc, store: plotStore, items, testDefs: allTestDefs, ringCount: getRingCount(), attributes: deps.attributes,
        groupBy, groupLabel, onSaveImage, onSaveText, getBinColors, getReaderColors, waferMenu: waferContextMenu(items),
        openWafer: openWafer ? (wi, label, test, view) => openWafer(wi, label, test, view) : undefined,
        focusTest, locateDie, pickPlotsFile: deps.onPickPlotsFile,
      });
      host.appendChild(section.card);
      inner = section;
    });
    return { card: host, destroy: () => { gone = true; inner?.destroy(); } };
  }

  /** The Data tab's section for the current scope. Its table choice and the Dies layout
   *  are held above (`dataView`, `diesLayout`) so a rebuild keeps them. */
  function renderDataBlock(
    items: Item[],
    testDefs: TestDef[],
    allTestDefs: TestDef[],
    groups: { key: string; items: Item[] }[] | undefined,
    groupLabelText: string | undefined,
  ): { card: HTMLElement; destroy: () => void } {
    const lotStats = filtering ? undefined : getLotStats?.();
    const rebuild = () => {
      dropSection('data');
      render({ keepSections: true });
    };
    return renderDataSection({
      doc, items, testDefs, allTestDefs, groups, groupLabelText,
      ringCount: getRingCount(), attributes: deps.attributes,
      yieldByWaferIndex: new Map(lotStats?.lotYieldSeries.map(y => [y.waferIndex, y.yieldPercent])),
      onSaveText, onLocateDie: locateDie,
      onOpenWafer: openWafer ? (wi, label, testNumber, view) => openWafer(wi, label, testNumber, view) : undefined,
      // These are this tab's own items, handed back by the section.
      buildStatistics: its => buildStatisticsCards(its as Item[], testDefs, allTestDefs),
      view: dataView,
      onViewChange: v => { dataView = v; rebuild(); },
      byFields: dividingFields,
      statsBy: dataStatsBy,
      onStatsByChange: by => { dataStatsBy = by; rebuild(); },
      diesLayout,
      // Remembered only: the Dies table switches its export layout in place, keeping its sort.
      onDiesLayoutChange: l => { diesLayout = l; },
      // Each table keeps its column filters while the reader looks at another view; a new lot starts with none.
      tableFilters: dataFilters,
      onTableFiltersChange: (view, filters) => { dataFilters[view] = filters; },
      // Plot the ticked columns over the rows that pass the filters, in the plot builder.
      onPlotColumns: (request, anchor) => openPlotOver({
        items: request.items.map(it => ({ label: it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() })),
        population: request.population,
        testDefs: allTestDefs,
      }, { plots: plotStore, getBinColors, getReaderColors, onSaveImage, onSaveText, onLocateDie: locateDie }, anchor, request.plot),
    });
  }

  /** Capability + boxplot + histogram + trend together, sharing ONE selected
   *  test, ONE set of axis toggles, and — since the group desync fix — ONE
   *  group scope. Each panel still renders the scope in the way that suits it
   *  (capability narrows, boxplot drills, histogram emphasises), but they can
   *  no longer be describing different populations at the same time. */
  /** A heading across a tab's grid of cards, naming the block of cards under it. */
  function rowHeading(text: string, hook: string): HTMLElement {
    const el = doc.createElement('h3');
    el.textContent = text;
    el.dataset.wmapRowHeading = hook;
    el.dataset.wmapNavSection = text;
    Object.assign(el.style, { gridColumn: '1 / -1', margin: `${SPACE.md} 0 0`, color: CLR.value, fontSize: FONT.heading, fontWeight: '600' } as Partial<CSSStyleDeclaration>);
    return el;
  }

  /**
   * What the analysis says about the population in view: its summary and the items Worth a look lists, costliest first.
   * A filter narrows the population to one the analysis was not made from: then there is none, unless the host gives one.
   * A picked group has the one the reader asked for (`offerAnalysis`), if any.
   */
  function analysisOf(items: Item[]): { summary?: StatsSummary | LotStatsSummary; listed: SynthesisItem[] } {
    const summary = activeSectionGroup !== null ? groupAnalyses.get(scopeKey())
      : deps.getSynthesisSummary?.() ?? (filtering ? undefined : getLotStats?.() ?? (items.length === 1 ? items[0].statsSummary : undefined));
    const synthesis = summary ? buildSynthesis(summary, { passBins: commonPassBins(items.map(it => it.passBins)), attributes: deps.attributes }) : undefined;
    return { summary, listed: synthesis ? worthItems(synthesis) : [] };
  }

  /** Puts an Analyse button beside the sentence that says these wafers have not been analysed, or how far a run has got. */
  function offerAnalysis(line: HTMLElement, items: Item[]): void {
    const { analysis } = deps;
    if (!analysis) return;
    const key = scopeKey();
    const group = activeSectionGroup !== null;
    const text = line.lastElementChild as HTMLElement;
    const showRunning = (): void => {
      line.setAttribute('role', 'status');
      line.dataset.wmapAnalysing = '1';
      const run = analysisRuns.get(key);
      text.textContent = `Analysing regions, patterns and test sites…${run && run.total > 1 ? ` ${run.done} of ${run.total} wafers` : ''}`;
    };
    if (analysisRuns.has(key) || (!group && analysis.pending())) { showRunning(); return; }
    if (!analysis.possible() || (group && !analysis.some)) return;
    const btn = bandButton('Analyse', 'wmapOverviewAnalyse',
      group ? 'Look for regions, patterns and test sites that stand out in this group’s wafers' : 'Look for regions, patterns and test sites that stand out', () => {
        const run = { done: 0, total: items.length, stop: new AbortController() };
        analysisRuns.set(key, run);
        btn.remove();
        showRunning();
        // The button had the focus: its line keeps the reader's place.
        line.tabIndex = -1;
        line.focus({ preventScroll: true });
        const onProgress = (done: number, total: number): void => {
          Object.assign(run, { done, total });
          const now = bodyEl.querySelector<HTMLElement>('[data-wmap-analysing]')?.lastElementChild;
          if (now && scopeKey() === key && analysisRuns.get(key) === run && total > 1) now.textContent = `Analysing regions, patterns and test sites… ${done} of ${total} wafers`;
        };
        const work = group
          ? analysis.some!(items.map(it => it.waferIndex), onProgress, run.stop.signal).then(lot => { if (analysisRuns.get(key) === run) groupAnalyses.set(key, lot); })
          : analysis.all(onProgress);
        const finish = (): void => {
          if (analysisRuns.get(key) !== run) return;
          analysisRuns.delete(key);
          if (scopeKey() !== key) return;
          // Behind the maps or on another tab, the Overview is drawn again when it is next opened.
          if (!rootEl.isConnected || rootEl.style.display === 'none' || activeView !== 'overview') { dropSection('overview'); return; }
          const focused = bodyEl.contains(doc.activeElement) || doc.activeElement === doc.body;
          render();
          if (!focused) return;
          const next = bodyEl.querySelector<HTMLElement>('[data-wmap-overview-sentence="where"]');
          if (next) { next.tabIndex = -1; next.focus(); }
        };
        void work.then(finish, (err: unknown) => { if (!run.stop.signal.aborted) reportAnalysisFailure(err); finish(); });
      });
    line.style.alignItems = 'center';
    line.appendChild(btn);
  }

  /** The wafer field that divides yield most clearly (q below 0.05), for a chart to colour its wafers by. */
  function strongestField(items: Item[]): string | undefined {
    if (items.length < 4 || !dividingFields.length) return undefined;
    const rows = rankCommonality(items, dividingFields, deps.attributes).rows
      .filter(r => r.measure.kind === 'yield' && r.pAdjusted < 0.05)
      .sort((a, b) => a.pAdjusted - b.pAdjusted);
    return rows[0]?.field.key;
  }

  /**
   * The test a tab opens on: the test of the costliest item the analysis lists, else the parametric test with the lowest
   * Ppk, else the first. Never simply the first by number, which nothing may point at.
   */
  function pointedTest(items: Item[], tests: readonly TestDef[]): number | undefined {
    const { summary, listed } = analysisOf(items);
    return pointedTests(listed, summary?.findings ?? [], tests, items.map(it => it.dies), 1)[0] ?? tests[0]?.testNumber;
  }

  function renderDistributionsSection(
    items: Item[],
    testDefs: TestDef[],
    groups: { key: string; items: Item[] }[] | undefined,
    groupLabelText: string | undefined,
  ): { card: HTMLElement; destroy: () => void } {
    const wrap = makeChartGridWrap(doc);
    const leafAction = testLeafAction(items);
    // The tab opens on the test the analysis points at, and keeps the reader's choice after that.
    if (activeSectionTest === null) activeSectionTest = pointedTest(items, testDefs.filter(isParametricTest)) ?? null;

    // The axis toggles are shared across the three distribution panels, the same
    // way the selected test already is (they were per-panel, so setting "axis
    // includes limits" for one test meant setting it three times) — and they
    // live at tab level, so they also survive a rebuild. See `axisPrefs` there.

    // The section's current group scope, `null` for all groups. Held here for
    // the same reason the selected test and the axis toggles are, and it is the
    // fix for a real correctness bug rather than a tidy-up.
    //
    // The three group-aware panels each owned a private group state with a
    // DIFFERENT default: capability silently restricted to `groups[0]`, the
    // boxplot opened on a pooled overview of every group, and the histogram
    // overlaid them all. Grouping a six-lot load therefore produced three cards
    // showing three different populations, side by side, from the first render
    // — and because `selectTestEverywhere` broadcast the test while nothing
    // broadcast the group, clicking a test in capability handed the boxplot the
    // right test against the wrong lot, with nothing on screen saying so.
    //
    // Trend is deliberately excluded, as it already is from `groups` entirely:
    // its x axis is the population's own slot order, and restricting it would
    // remove the drift signal that is the whole point of the chart.

    // The plot cards of this section (plotCard.ts) share its test and its axis settings the way the panels do: each
    // has the test picker and the axis toggles, and a change in one reaches the rest (selectTestEverywhere,
    // broadcastAxisPrefs). `valueRole` is the axis the test's values run along, which the toggles are about.
    const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() })));
    const sectionTests = testDefs.filter((d): d is TestDef & { testNumber: number } => d.testNumber !== undefined);
    const grouped = !!groups && !!analysisGroupKey;
    const narrowed = grouped && activeSectionGroup !== null;
    const plotCtx = { testDefs, groupBy: grouped ? analysisGroupKey : undefined, curation: deps.attributes, lotValues, valueColor };
    /** The settings of a value axis as a plot states them. */
    /** With two tests or more the section has one Test picker of its own; a card shows its own only while it is expanded. */
    const hasSharedPicker = sectionTests.length > 1;
    let sectionSel: ReturnType<typeof makeLinkedTestSelect> | undefined;
    const observers: MutationObserver[] = [];
    function distributionCard(o: {
      valueRole: 'x' | 'y';
      build: (p: AxisPrefs, log: boolean, choices: readonly string[]) => CardSpec;
      /** Choices of the card's own (a segmented control each), given to `build` in order. */
      choices?: CardChoice[];
      logToggle?: boolean;
      /** Controls of the card's own, after the shared ones (a wafer picker). */
      extras?: HTMLElement[];
      card?: Partial<Parameters<typeof renderPlotCard>[0]>;
      chart: Parameters<typeof renderPlotCard>[0]['chart'];
    }): { card: HTMLElement; setTest: (n: number) => void; setAxisPrefs: (p: AxisPrefs) => void; refresh: () => void; destroy: () => void } {
      let prefs = axisPrefs;
      let log = false;
      let handle: ReturnType<typeof renderPlotCard> | undefined;
      // The picker has already moved to the test the reader chose: draw it here, then the siblings follow.
      const testSel = makeLinkedTestSelect(sectionTests, activeSectionTest ?? sectionTests[0]?.testNumber ?? null, n => { handle?.refresh(); selectTestEverywhere(n); }, { ownerDocument: doc });
      const axisRow = doc.createElement('span');
      Object.assign(axisRow.style, { display: 'inline-flex', flexWrap: 'wrap', gap: SPACE.sm, alignItems: 'center' } as Partial<CSSStyleDeclaration>);
      const self = { setAxisPrefs: (p: AxisPrefs) => { if (axisCtl.set(p)) { prefs = p; handle?.refresh(); } } };
      const axisCtl = makeLinkedAxisPrefs(axisRow, prefs, p => { prefs = p; handle?.refresh(); broadcastAxisPrefs(p, self); }, doc);
      const extras: HTMLElement[] = [testSel.el, axisRow];
      if (o.logToggle) extras.push(makeToggle('Log scale', log, v => { log = v; handle?.refresh(); }, doc, 'Draw the value axis on a logarithmic scale'));
      extras.push(...(o.extras ?? []));
      handle = renderCardWithSave({
        doc, editAsPlot, items: plotItems, ctx: plotCtx, ...o.card,
        spec: { choices: o.choices ?? [], build: values => o.build(prefs, log, values) },
        slots: () => ({ test: testSel.get() ?? undefined }),
        extras,
        // The "Axis includes limits" toggle shows what the axis does now, the automatic choice included.
        onResolved: r => {
          const def = testDefs.find(d => d.testNumber === testSel.get());
          const lines = limitLines(def, prefs.limits);
          const values = axisValues(r, o.valueRole);
          const { lo, hi } = limitExtent(lines);
          const auto = values.length > 0 && lines.length > 0 && shouldIncludeLimitsByDefault(minOf(values), maxOf(values), lo, hi);
          axisCtl.sync(prefs.includeLimits ?? auto, limitLines(def).length > 0, hasBothLimitKinds(def));
        },
        chart: o.chart,
      });
      const h = handle;
      if (hasSharedPicker) {
        const showOwn = (): void => { testSel.el.style.display = isExpandedCard(h.card) ? '' : 'none'; };
        showOwn();
        const MO = doc.defaultView?.MutationObserver;
        if (MO) { const mo = new MO(showOwn); mo.observe(h.card, { attributes: true, attributeFilter: ['data-wmap-expanded'] }); observers.push(mo); }
      }
      return {
        card: h.card,
        setTest: n => { if (testSel.set(n)) h.refresh(); },
      refresh: () => h.refresh(),
        setAxisPrefs: self.setAxisPrefs,
        destroy: () => h.destroy(),
      };
    }
    const openOnTest = leafAction ? (i: number, testNumber?: number) => leafAction.open(plotItems[i]?.waferIndex ?? i, testNumber ?? activeSectionTest ?? sectionTests[0]?.testNumber ?? 0) : undefined;

    // Test value distribution: a box per wafer, or with Group by on one pooled box per group, whose click drills this card
    // into that group's wafers (and Back), as on Yield by group. Only Show narrows the whole tab.
    // Grouped, a second view nests each group's wafers inside it: the spread between groups and within them together.
    // A third view is the radial profile: a box per ring, centre to edge, over every die in view.
    let boxNested = false, boxRadial = false;
    const boxplot = distributionCard({
      valueRole: 'y', logToggle: true,
      choices: [{
        current: grouped && !narrowed ? 'groups' : 'wafers',
        options: [
          ...(grouped && !narrowed ? [['groups', `By ${groupLabelText ?? 'group'}`], ['nested', `${groupLabelText ?? 'Group'}, then wafer`, 'Each group with its wafers inside it']] as Array<[string, string, string?]> : [['wafers', 'By wafer', 'A box for each wafer'] as [string, string, string]]),
          ['radius', 'By radius', 'A box for each ring, from the centre to the edge: whether the test changes across the wafer'],
        ],
      }],
      build: (p, log, [view]) => {
        boxNested = grouped && !narrowed && view === 'nested';
        boxRadial = view === 'radius';
        return ({
        id: 'card-box', title: boxRadial ? 'Test value by radius' : 'Test value distribution', chart: 'box', orientation: 'horizontal',
        fields: { x: boxRadial ? { builtin: 'ring' } : boxNested ? [{ slot: 'groupBy' }, { builtin: 'wafer' }] : grouped && !narrowed ? { slot: 'groupBy' } : { builtin: 'wafer' }, y: { slot: 'test' }, color: boxNested ? { follow: 'groupBy' } : { none: true } },
        ...(narrowed ? { where: { conditions: [{ field: { meta: analysisGroupKey! }, values: [activeSectionGroup!] }] } } : {}),
        ...axisSpec('y', p, log),
        });
      },
      card: {
        ...(grouped && !narrowed ? {
          drill: (points: readonly PlotPoint[]) => {
            if (boxNested || boxRadial) return null;
            const v = facetValueOf(plotItems[points[0]?.item]?.metadata, analysisGroupKey!, deps.attributes);
            if (v === undefined) return null;
            return spec => ({
              ...spec,
              fields: { ...spec.fields, x: { builtin: 'wafer' } },
              where: { conditions: [{ field: { meta: analysisGroupKey! }, values: [v] }] },
            });
          },
          drillLabel: () => (boxNested || boxRadial ? undefined : 'see its wafers'),
        } : {}),
        // A group in force (picked here or under Show) arrives as its own wafers: Back widens to every group again.
        ...(activeSectionGroup !== null ? { externalBack: { shown: () => activeSectionGroup !== null, onBack: () => selectGroupEverywhere(null) } } : {}),
      },
      chart: { onSaveImage, onOpenWafer: openOnTest, openActionLabel: leafAction?.label, onWaferMenu: waferContextMenu(items) },
    });
    // Value histogram: the whole population, one wafer of it (the picker, ungrouped), or one overlaid series per group.
    // A bar is a range of the test's values: click it for the dies in it.
    let histWafer: number | null = null;
    const histExtras = grouped ? [] : [makeWaferSelect(plotItems.map(it => ({ label: it.label })), null, i => { histWafer = i; histogram.refresh(); }, { ownerDocument: doc })];
    const histogram = distributionCard({
      valueRole: 'x', logToggle: true, extras: histExtras,
      // Overlaid groups differ in size: each as a share of its own dies lets their shapes compare; counts are a click away.
      // Cumulative is the same values as a curve (the probability plot): where a group sits and how wide it is read off the
      // curve, and curves overlap more readably than bars.
      choices: [
        ...(grouped ? [{ current: 'percent', options: [['percent', `Share of ${groupLabelText ?? 'group'}`, 'Each group’s bars as a share of its own dies, so groups of different sizes compare'], ['count', 'Counts']] as Array<[string, string, string?]> }] : []),
      ],
      // Narrowed to a group (from the box plot or Show): Back shows every group again, as on the box plot. A legend click only filters this plot, as on every other.
      card: activeSectionGroup !== null ? { externalBack: { shown: () => activeSectionGroup !== null, onBack: () => selectGroupEverywhere(null) } } : {},
      build: (p, log, [norm]) => ({
        id: 'card-histogram', title: 'Value histogram', chart: 'histogram',
        fields: { y: { slot: 'test' }, color: grouped ? { follow: 'groupBy' } : { none: true } },
        ...(grouped && norm !== 'count' ? { histNorm: 'percent' as const } : {}),
        ...(histWafer !== null ? { where: { conditions: [{ field: { builtin: 'wafer' }, values: [plotItems[histWafer].label] }] } } : {}),
        ...axisSpec('x', p, log),
      }),
      chart: {
        onSaveImage,
        onSelectPoints: (points, at, anchor, info) => {
          const def = testDefs.find(d => d.testNumber === (activeSectionTest ?? sectionTests[0]?.testNumber));
          const picked = new Set(points.map(pt => pt.die).filter((d): d is Die => !!d));
          const whose = new Set(points.map(pt => plotItems[pt.item]?.waferIndex));
          const range = info?.range;
          const what = def && range
            ? `with ${testLabel(def, def.testNumber)} from ${fmt(range.lo, def.unit, 'engineering')} to ${fmt(range.hi, def.unit, 'engineering')}${info?.group ? ` in ${info.group}` : ''}`
            : 'selected in the histogram';
          openDiesMenuAt(at, anchor, items.filter(it => whose.has(it.waferIndex)), what, d => picked.has(d), def?.testNumber);
        },
      },
    });
    // By site: a box per test site over every die it tested. A site's offset is a test engineer's first suspect, and a
    // site that fails a functional test more often is confirmed or cleared on the parametric values here.
    const siteCount = new Set(items.flatMap(it => it.dies.map(d => d.siteNum)).filter(n => n !== undefined)).size;
    const bySite = siteCount >= 2 ? distributionCard({
      valueRole: 'y', logToggle: true,
      build: (p, log) => ({
        id: 'card-box-site', title: 'Test value by site', chart: 'box', orientation: 'horizontal',
        fields: { x: { builtin: 'site' }, y: { slot: 'test' }, color: { none: true } },
        ...(narrowed ? { where: { conditions: [{ field: { meta: analysisGroupKey! }, values: [activeSectionGroup!] }] } } : {}),
        ...axisSpec('y', p, log),
      }),
      chart: { onSaveImage },
    }) : undefined;
    // Probability plot: each group's (or site's) values against a normal scale. A straight line is one normal population;
    // a bend or a step is a second population or a tail, and lines apart are groups apart.
    const probability = distributionCard({
      valueRole: 'x', logToggle: true,
      choices: grouped && siteCount >= 2 ? [{ current: 'group', options: [['group', `By ${groupLabelText ?? 'group'}`], ['site', 'By site']] }] : [],
      build: (p, log, [by]) => ({
        id: 'card-probability', title: 'Probability plot', chart: 'probability',
        fields: { y: { slot: 'test' }, color: grouped && by !== 'site' ? { follow: 'groupBy' } : siteCount >= 2 ? { builtin: 'site' } : { none: true } },
        ...(narrowed ? { where: { conditions: [{ field: { meta: analysisGroupKey! }, values: [activeSectionGroup!] }] } } : {}),
        ...axisSpec('x', p, log),
      }),
      chart: { onSaveImage },
    });
    // The field the wafers of the tests-by-wafer grid are ordered by: Group by when it is set, else the field that divides
    // yield most clearly. 
    const trendColour = grouped ? undefined : strongestField(items);
    // Wafer-to-wafer trend joins the cross-panel test link below, so picking a
    // test in capability drives boxplot, histogram AND this — all four then answer
    // the same question about the same test, rather than each starting from
    // testDefs[0].
    //
    // Deliberately NOT group-aware like its siblings: this chart's x axis is the
    // population's own slot order, and restricting or splitting by group would
    // break the sequence that is the entire signal. It always shows every wafer.
    // Wafer-to-wafer trend: each wafer's mean of the test, in the population's own order, with ± one standard deviation
    // and the mean of the wafers as the centre line. Deliberately never divided by group: the order is the signal.
    // A point is one wafer: click it to open that wafer.
    const trend = distributionCard({
      valueRole: 'y', logToggle: true,
      // The same wafers in the same order, read two ways: the spread of dies within each wafer, or the wafer means against control limits.
      choices: items.length >= 3 ? [{ current: 'trend', options: [['trend', 'Trend', 'Each wafer’s mean with a band of one standard deviation'], ['control', 'Control chart', 'One value per wafer against control limits, with the points that break a Western Electric rule marked']] }] : [],
      build: (p, log, [view]) => view === 'control' ? ({
        id: 'card-trend', title: 'Control chart by wafer', chart: 'control', aggregate: 'mean',
        fields: { x: { builtin: 'waferOrder' }, y: { slot: 'test' }, color: grouped ? { follow: 'groupBy' } : { none: true } },
        ...axisSpec('y', p, log),
      }) : ({
        id: 'card-trend', title: 'Test value by wafer order', chart: 'line', aggregate: 'mean', spread: 'sd',
        fields: { x: { builtin: 'waferOrder' }, y: { slot: 'test' }, color: grouped ? { follow: 'groupBy' } : { none: true } },
        ...axisSpec('y', p, log),
        axes: { ...axisSpec('y', p, log).axes, y: { ...axisSpec('y', p, log).axes!.y, references: [{ stat: 'mean', label: populationStat(describeWaferPopulation(items.map(it => it.wafer.metadata)), 'mean') }] } },
      }),
      card: { ctx: plotCtx, ...(items.length < 2 ? { unavailable: 'A trend needs at least two wafers' } : {}) },
      chart: {
        onSaveImage,
        onWaferMenu: waferContextMenu(items),
        selectActionLabel: openOnTest ? 'open that wafer' : 'chart or tabulate its dies',
        selectRangeLabel: 'wafers',
        onSelectPoints: (points, at, anchor) => {
          const wafers = new Set(points.map(pt => pt.item));
          if (wafers.size === 1 && openOnTest) { openOnTest([...wafers][0]); return; }
          // A point is a wafer's mean: the dies it averages (`PlotPoint.dies`).
          const picked = pointDies(points);
          const whose = new Set(points.map(pt => plotItems[pt.item]?.waferIndex));
          openDiesMenuAt(at, anchor, items.filter(it => whose.has(it.waferIndex)), 'selected in the trend', d => picked.has(d), activeSectionTest ?? undefined);
        },
      },
    });
    // One test across the section: pick it anywhere and the others follow.
    //
    // Previously only the capability chart broadcast — clicking a column drove
    // the other three — while choosing a test in the boxplot, histogram or
    // trend told nobody, so the four panels silently disagreed about what they
    // were showing. `setTest` never fires the panels' own `onTestChange`
    // (see `makeLinkedTestSelect`), so this cannot bounce back on itself, and
    // each panel's own guard makes a redundant call free.
    const selectTestEverywhere = (testNumber: number): void => {
      activeSectionTest = testNumber;
      sectionSel?.set(testNumber);
      boxplot.setTest(testNumber);
      histogram.setTest(testNumber);
      trend.setTest(testNumber);
      bySite?.setTest(testNumber);
      probability.setTest(testNumber);
      // Capability included: it is the fourth chart on this page, and it used
      // to broadcast a selection while never showing one — the only panel here
      // that could not say which test its siblings were displaying.
      capability.setTest(testNumber);
      compare?.setTest(testNumber);
      difference?.setTest(testNumber);
    };
    // A report draws a one-test chart for each test it names (reportCharts.ts): it sets the section's test this way, as a
    // reader would with the picker. Internal: not an event a host listens for or sends.
    wrap.dataset.wmapDistributions = '1';
    wrap.addEventListener(REPORT_SET_TEST, (e) => {
      const n = (e as CustomEvent<number>).detail;
      if (sectionTests.some((t) => t.testNumber === n)) selectTestEverywhere(n);
    });

    // With Group by on, the comparison of every test across the groups, wafer by wafer: first, since it says which
    // test to look at in the panels below. Choosing a control rebuilds only this panel.
    const makeCompare = () => renderGroupComparisonPanel({
      groups: groups!, testDefs, groupLabelText, control: compareControl,
      onControlChange: (c) => {
        compareControl = c;
        const next = makeCompare();
        compare!.card.replaceWith(next.card);
        compare = next;
      },
      selectedTestNumber: activeSectionTest ?? undefined,
      onSelectTest: (n) => selectTestEverywhere(n),
      onSaveText,
      ownerDocument: doc,
    });
    let compare = groups && groups.length >= 2 ? makeCompare() : undefined;
    // With Group by on, one group minus another at each die position, as a map.
    const difference = groups && groups.length >= 2
      ? renderDifferenceMapPanel({ groups, testDefs, groupLabelText, selectedTestNumber: activeSectionTest ?? undefined, onSaveImage, ownerDocument: doc, readerColors: liveReaderColors })
      : undefined;

    axisPrefsPanels.set('distribution', [boxplot, histogram, trend, probability, ...(bySite ? [bySite] : [])]);

    const capability = renderCapabilityPanel({
      title: 'Process capability',
      items, testDefs, onSaveImage,
      selectedTestNumber: activeSectionTest ?? undefined,
      onSelectTest: (testNumber) => selectTestEverywhere(testNumber),
      ownerDocument: doc, readerColors: getReaderColors(),
    });
    // No manual card.style.minHeight here — capability/histogram grow their
    // own card via ensureCardFits (chartShell.ts) once they have real
    // content to draw, measured from their own live chrome overhead rather
    // than a guessed constant. Capability's empty state (no test data at
    // all) never calls that, so it stays sized to its compact message
    // instead of forcing a large dead box next to functional siblings.
    // Every test at once: the tests whose wafers (or groups) differ most, as a grid of z-scores, first since it says which
    // test to look at in the panels below. One test per row, rescaled so a ppm shift and a volt shift share the colours.
    // A column per wafer, the wafers of a group side by side: by Group by when it is set, else by the field that divides
    // yield most clearly, so a pattern that belongs to a split reads as a block of columns rather than stripes.
    const testsGrid = testsByWaferCard(items, plotItems, grouped ? plotCtx : { ...plotCtx, groupBy: trendColour }, testDefs);
    // Test by test first: an engineer usually arrives with a test in mind. The test is chosen once for all of these cards
    // (a card keeps its own picker for when it is expanded).
    if (hasSharedPicker) {
      sectionSel = makeLinkedTestSelect(sectionTests, activeSectionTest ?? sectionTests[0]?.testNumber ?? null, n => selectTestEverywhere(n), { ownerDocument: doc });
      const row = doc.createElement('div');
      row.dataset.wmapSectionTest = '1';
      Object.assign(row.style, { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: SPACE.lg, flexWrap: 'wrap' } as Partial<CSSStyleDeclaration>);
      const heading = rowHeading('Test by test', 'tests');
      heading.style.margin = '0';
      const label = doc.createElement('label');
      Object.assign(label.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.xs, fontSize: FONT.body, color: CLR.label } as Partial<CSSStyleDeclaration>);
      const text = doc.createElement('span'); text.textContent = 'Test';
      label.append(text, sectionSel.el);
      row.append(heading, label);
      wrap.append(row);
    } else {
      wrap.append(rowHeading('Test by test', 'tests'));
    }
    wrap.append(histogram.card, boxplot.card, ...(bySite ? [bySite.card] : []), probability.card, trend.card);
    // Then every test at once: capability, the program's one-look summary, and the tests whose wafers differ most.
    wrap.append(rowHeading('All tests', 'all-tests'));
    wrap.append(capability.card);
    if (testsGrid) wrap.append(testsGrid.card);
    // With Group by on, the cards that compare the groups test by test, together under their own heading.
    if (compare || difference) {
      wrap.append(rowHeading(`Comparing ${groupLabelText ?? 'groups'}`, 'comparing'));
      if (compare) wrap.append(compare.card);
      if (difference) wrap.append(difference.card);
    }

    return {
      card: wrap,
      destroy: () => {
        for (const mo of observers) mo.disconnect();
        capability.destroy(); boxplot.destroy(); histogram.destroy(); trend.destroy(); bySite?.destroy(); probability.destroy(); compare?.destroy(); difference?.destroy(); testsGrid?.destroy();
      },
    };
  }

  /** Correlation matrix + scatter together, wired so clicking a matrix cell
   *  drives the scatter panel's X/Y in place. Correlation restricts to one
   *  group at a time via its own "Group:" dropdown (matching capability's
   *  pattern); scatter never restricts — it colours every group's points
   *  together with a click-to-filter legend. */
  function renderCorrelationSection(
    items: Item[],
    testDefs: TestDef[],
    groups: { key: string; items: Item[] }[] | undefined,
    groupLabelText?: string,
  ): { card: HTMLElement; destroy: () => void } {
    const wrap = makeChartGridWrap(doc);

    // Test scatter as a plot (plotCard.ts): two tests die by die, coloured by hard bin in the map's colours or, with Group
    // by on, by group; a matrix cell sets its pair. Ungrouped, the wafer picker narrows it to one wafer. The plot states
    // r and n, and warns when the points pool several splits or lots.
    const leaf = testLeafAction(items);
    const plotItems = toPlotItems(items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() })));
    const scTests = testDefs.filter((d): d is TestDef & { testNumber: number } => d.testNumber !== undefined && isParametricTest(d));
    // The scatter opens on the pair that moves together most die to die, within wafers, as the matrix's default reads it.
    const strongest = items.length >= 2 && scTests.length >= 2 ? strongestWithinPair(items.map(it => it.dies), scTests) : undefined;
    let sx = strongest?.[0] ?? scTests[0]?.testNumber, sy = strongest?.[1] ?? scTests[1]?.testNumber ?? sx;
    let scWafer: number | null = null;
    let scPrefs: AxisPrefs = axisPrefs;
    const grouped = !!groups && !!analysisGroupKey;
    const labelled = (text: string, el: HTMLElement): HTMLElement => {
      const wrap = doc.createElement('label');
      Object.assign(wrap.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.xs, fontSize: FONT.body, color: CLR.label } as Partial<CSSStyleDeclaration>);
      const t = doc.createElement('span'); t.textContent = text;
      wrap.append(t, el);
      return wrap;
    };
    const xSel = makeTestSelect(scTests, sx ?? null, n => { sx = n; scatterCard.refresh(); }, { maxWidth: '180px', emptyText: 'No tests', ownerDocument: doc });
    const ySel = makeTestSelect(scTests, sy ?? null, n => { sy = n; scatterCard.refresh(); }, { maxWidth: '180px', emptyText: 'No tests', ownerDocument: doc });
    // The axis choices the section's other cards share (which limits, widen to limits, clip outliers), taken over both axes,
    // and a log scale for each axis.
    const axisRow = doc.createElement('span');
    Object.assign(axisRow.style, { display: 'inline-flex', flexWrap: 'wrap', gap: SPACE.sm, alignItems: 'center' } as Partial<CSSStyleDeclaration>);
    let logX = false, logY = false;
    const scatter = {
      setXY: (x: number, y: number) => { sx = x; sy = y; xSel.value = String(x); ySel.value = String(y); scatterCard.refresh(); },
      setAxisPrefs: (p: AxisPrefs) => { if (axisCtl.set(p)) { scPrefs = p; scatterCard.refresh(); } },
      destroy: () => scatterCard.destroy(),
    };
    const axisCtl = makeLinkedAxisPrefs(axisRow, scPrefs, p => { scPrefs = p; scatterCard.refresh(); broadcastAxisPrefs(p, scatter); }, doc);
    const named = (n: number | undefined) => { const d = testDefs.find(t => t.testNumber === n); return d?.name ? { test: n ?? 0, name: d.name } : { test: n ?? 0 }; };
    const scExtras: HTMLElement[] = [labelled('X:', xSel), labelled('Y:', ySel), axisRow,
      makeToggle('Log X', logX, v => { logX = v; scatterCard.refresh(); }, doc, 'Draw the X axis on a logarithmic scale'),
      makeToggle('Log Y', logY, v => { logY = v; scatterCard.refresh(); }, doc, 'Draw the Y axis on a logarithmic scale')];
    if (!grouped && items.length > 1) scExtras.push(makeWaferSelect(plotItems.map(it => ({ label: it.label })), null, i => { scWafer = i; scatterCard.refresh(); }, { ownerDocument: doc }));
    const scatterCard = renderCardWithSave({
      doc, editAsPlot, items: plotItems, ctx: { testDefs, groupBy: grouped ? analysisGroupKey : undefined, curation: deps.attributes, lotValues, valueColor },
      extras: scExtras,
      // The "Axis includes limits" switch shows what the axes do now, the automatic choice included.
      onResolved: r => {
        const defs = [sx, sy].map(n => testDefs.find(d => d.testNumber === n));
        const auto = (['x', 'y'] as const).some((role, i) => {
          const lines = limitLines(defs[i], scPrefs.limits);
          const values = axisValues(r, role);
          const { lo, hi } = limitExtent(lines);
          return values.length > 0 && lines.length > 0 && shouldIncludeLimitsByDefault(minOf(values), maxOf(values), lo, hi);
        });
        axisCtl.sync(scPrefs.includeLimits ?? auto, defs.some(d => limitLines(d).length > 0), defs.some(hasBothLimitKinds));
      },
      spec: { choices: [], build: () => ({
        id: 'card-scatter', title: 'Test scatter', chart: 'scatter', limits: scPrefs.limits ?? 'both',
        axes: { ...axisSpec('x', scPrefs, logX).axes, ...axisSpec('y', scPrefs, logY).axes },
        fields: { x: named(sx), y: named(sy), color: grouped ? { follow: 'groupBy' } : { builtin: binFieldOf(items.map(it => it.dies)) } },
        // A line per group shows whether the relationship is the same in each; ungrouped the colour is the bin, where a line per bin would not read.
        ...(grouped ? { fit: 'linear' as const } : {}),
        ...(scWafer !== null ? { where: { conditions: [{ field: { builtin: 'wafer' }, values: [plotItems[scWafer].label] }] } } : {}),
      }) },
      ...(sx === undefined ? { unavailable: 'No parametric test has values to plot' } : {}),
      chart: {
        onSaveImage, binColors: getBinColors(), getBinColors, readerColors: getReaderColors(),
        // A point is a die: click opens its wafer on the X test, as the box plot and trend do.
        onOpenWafer: leaf ? (i, tn) => leaf.open(plotItems[i]?.waferIndex ?? i, tn ?? sx ?? 0) : undefined,
        openActionLabel: leaf?.label,
        // The dragged-out dies, per wafer, as a drilldown population: charts and tables of just these.
        onSelectPoints: (pts, at, anchor) => {
          const byWafer = new Map<number, Die[]>();
          for (const p of pts) {
            const waferIndex = plotItems[p.item]?.waferIndex;
            if (waferIndex === undefined || !p.die) continue;
            const list = byWafer.get(waferIndex);
            if (list) list.push(p.die); else byWafer.set(waferIndex, [p.die]);
          }
          const picked = [...byWafer].flatMap(([waferIndex, dies]) => {
            const it = items.find(i => i.waferIndex === waferIndex);
            return it ? [{ label: it.identity ?? it.label, dies, waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: getRingCount() }] : [];
          });
          if (picked.length === 0) return;
          const population = picked.length === 1
            ? `selected on ${picked[0].label} in the scatter`
            : `selected in the scatter, across ${picked.length} wafers`;
          openDrilldownMenu(at, anchor, { items: picked, population, testDefs, activeTest: sx },
            { plots: plotStore, getBinColors, getReaderColors, onSaveImage, onSaveText, onLocateDie: locateDie });
        },
      },
    });
    axisPrefsPanels.set('correlation', [scatter]);
    const correlation = renderCorrelationPanel({
      title: 'Test correlation matrix',
      items, testDefs, onSaveImage, onSaveText,
      attributes: deps.attributes,
      onSelectPair: (x, y) => scatter.setXY(x, y),
      ownerDocument: doc, readerColors: getReaderColors(),
    });
    // No manual card.style.minHeight here — scatter grows its own card via
    // ensureCardFits (chartShell.ts); correlation sizes compactly to its
    // matrix and stretches to match scatter's row height via the grid's
    // default align-items: stretch, same as any other CSS Grid row.
    wrap.append(correlation.card, scatterCard.card);

    return { card: wrap, destroy: () => { correlation.destroy(); scatter.destroy(); } };
  }

  const bandButton = (text: string, hook: string, hint: string, onClick: () => void): HTMLButtonElement => makeBandButton(doc, text, hook, hint, onClick);
  const openFilterModal = (): void => pageFilter.openEditor(rootEl, facetItems());

  function render(opts?: { keepSections?: boolean; reopened?: boolean }): void {
    const reads = whatChartsRead();
    const sameReads = reads.length === chartsRead.length && reads.every((v, i) => Object.is(v, chartsRead[i]));
    chartsRead = reads;
    // Reopened: the charts drawn from the wafers alone are kept. The reader's own charts and the tables follow what can be
    // added to them from the maps, so they are built again.
    const keep = opts?.reopened ? sameReads : opts?.keepSections;
    if (!keep) dropSectionCache();
    else if (opts?.reopened) { dropSection('plot'); dropSection('data'); }
    // Clearing bodyEl detaches the cached cards without destroying them — the
    // elements, their listeners and their canvas contents all survive, so
    // re-appending shows the panel exactly as the user left it.
    bodyEl.innerHTML = '';
    tabBar.innerHTML = '';

    for (const v of views) tabBar.appendChild(makeTabButton(v.key, v.label));

    const loadedItems = facetItems();
    const dies = [pageFilter.get(), ...loadedItems.map(it => it.dies)];
    if (dies.length !== analysedDies.length || dies.some((d, i) => d !== analysedDies[i])) { dropAnalyses(); analysedDies = dies; }
    const filtered = pageFilter.keep(loadedItems);
    const allItems = filtered.items;
    filtering = filtered.narrowing;
    filterBand.refresh(filtered.result, loadedItems);
    renderMetadataStrip(allItems);
    const facetTable = buildFacetTable(allItems, { facetableOnly: true, curation }).filter(f => f.splittable);
    dividingFields = facetTable.map(f => ({ key: f.key, label: f.label }));

    const controlsRow = doc.createElement('div');
    // Rides on the tab bar's row, right-aligned: it is the only control here and
    // the row is mostly empty, so giving it a band of its own cost a full row of
    // vertical space above every chart for one dropdown.
    Object.assign(controlsRow.style, {
      display: 'flex', gap: SPACE.md, alignItems: 'center',
      marginLeft: SPACE.xxl, paddingBottom: SPACE.xs,
    } as Partial<CSSStyleDeclaration>);
    if (deps.showFilterButton !== false) {
      controlsRow.appendChild(bandButton('Filter…', 'wmapInsightsFilterOpen',
        'Show only the wafers and dies that meet conditions you set, on the maps, the gallery and every Insights tab', () => openFilterModal()));
    }
    let groupLabelText: string | undefined;
    if (facetTable.length > 0) {
      controlsRow.appendChild(makeLabeledSelect(
        'Group by:',
        [{ value: '', label: 'None' }, ...facetTable.map(f => ({ value: f.key, label: `${f.label} (${f.values.length})` }))],
        analysisGroupKey ?? '',
        v => { setGroupKey(v || undefined); render(); },
        { hook: 'group-by', ownerDocument: doc, hint: 'Split every chart by a wafer attribute, such as lot or tester' },
      ));
      groupLabelText = facetTable.find(f => f.key === analysisGroupKey)?.label;
    } else {
      analysisGroupKey = undefined;
    }

    let groups: { key: string; items: Item[] }[] | undefined;
    if (analysisGroupKey) {
      const byKey = new Map<string, Item[]>();
      const order: string[] = [];
      for (const it of allItems) {
        const key = facetValueOf(it.metadata, analysisGroupKey, curation) ?? FACET_NONE_VALUE;
        if (!byKey.has(key)) { byKey.set(key, []); order.push(key); }
        byKey.get(key)!.push(it);
      }
      // Listed in the order plots use for a field's values, so a group has one colour on every card, plot or not.
      groups = orderFieldValues(order).map(key => ({ key, items: byKey.get(key)! }));
    }
    // A scope that no longer exists (the "Group by" field changed under it)
    // cannot narrow anything.
    if (activeSectionGroup !== null && !groups?.some(g => g.key === activeSectionGroup)) {
      activeSectionGroup = null;
    }

    // ONE scope control for the whole tab, beside "Group by" — not one per
    // panel.
    //
    // The panels used to own this individually and disagree about it: capability
    // and the correlation matrix each silently restricted to `groups[0]`, the
    // boxplot pooled every group, the histogram and scatter overlaid them. Three
    // views, five private group states, no default in common. Giving each panel
    // its own copy of a shared control was the first fix, and it was still four
    // copies of one idea. This is the single-dimension version: "Group by" says
    // what the axis is, "Show" says how much of it you are looking at, and every
    // panel in every view just receives the population that names.
    if (groups && groups.length > 0) {
      controlsRow.appendChild(makeLinkedGroupSelect(
        groups.map(g => g.key),
        'Show:',
        activeSectionGroup,
        key => selectGroupEverywhere(key),
        { ownerDocument: doc, hint: 'Show every group, or analyse just one' },
      ).el);
    }

    // Columns of cards, beside Group by and Show; the keys 1 to 5 and 0 do the same. Only on a tab of cards: the Data tab is
    // tables, where it would do nothing.
    if (viewHasCards()) controlsRow.appendChild(cardColumns.control('insights-columns', 'The most cards that sit side by side (a tab with fewer cards uses fewer); the keys 1 to 5 set it and 0 returns to Auto'));

    let helpBtn: HTMLButtonElement | null = null;
    if (deps.onOpenGuide) {
      const help = doc.createElement('button');
      help.type = 'button';
      help.innerHTML = ICONS.help;
      help.setAttribute('aria-label', 'User guide');
      Object.assign(help.style, {
        ...controlStyle('bare'),
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: '24px', height: '24px', flexShrink: '0',
      } as Partial<CSSStyleDeclaration>);
      wireControlHover(help, 'bare');
      wireTooltip(help, 'User guide');
      help.addEventListener('click', () => deps.onOpenGuide!());
      // `marginLeft: auto` only — NO marginRight. This used to carry
      // `BAND_INSET` itself, back when `tabBar` was flush to the container and
      // the button was the only thing holding the right-hand gutter. `tabBar`
      // now takes the gutter as its own margin, so repeating it here put this
      // button 24px from the edge while every card and the tab rule sat at 12.
      Object.assign(help.style, { marginLeft: 'auto' } as Partial<CSSStyleDeclaration>);
      helpBtn = help;
    }
    tabBar.appendChild(controlsRow);   // same row as the tabs, not a band below
    if (helpBtn) tabBar.appendChild(helpBtn);   // far right — a rare action, not scope

    // Functional (pass/fail) tests are excluded from every parametric Insights
    // panel — boxplot/histogram/capability/correlation/scatter and the
    // test-values table all present parametric statistics, which are
    // meaningless for a binary outcome. They get their own pass-rate card in
    // the Overview view instead (renderOverviewDetailsCards receives the
    // unfiltered defs) and remain visible on the wafer map itself.
    // ONE test namespace for the population — see `stats/mergeTestDefs.ts`.
    // This used to be `getItems().find(it => it?.testDefs?.length)?.testDefs`:
    // one arbitrary wafer's list, applied to every wafer's values. Test numbers
    // identify a test within a test program, so a multi-program load pooled
    // unrelated measurements under one number and normalised them against
    // whichever limits happened to arrive first. `mergeTestDefs` unions the
    // numbers (tests present only in the later wafers used to be invisible here)
    // and withholds any number that describes different measurements in
    // different wafers. The gallery reports the collisions through its own
    // warning indicator, so nothing to surface from this side.
    // SCOPE-AWARE RECONCILIATION.
    //
    // Withholding a colliding test number is right, but only over the
    // population actually being compared. Applied to the whole load it punishes
    // agreement: given six lots where four use test 1001 identically and two
    // disagree, reconciling over all six withholds 1001 from everyone — so the
    // four perfectly comparable lots lose their shared tests, and the only tests
    // left are those unique to a single lot, which is the one thing that cannot
    // be compared with anything. That is what shipped first, and it made
    // Insights emptier the more data you loaded.
    //
    // Narrowing the scope to one group removes the collision entirely: within a
    // lot a test number does identify one test, so every test returns with its
    // own file's name, unit and limits. "All groups" still withholds, because
    // pooling one lot's `vth_n_mV` with another's `leakage` under one number
    // genuinely is meaningless.
    //
    // Every view, not just Distributions — the scope is a property of the tab.
    //
    // Narrowing collapses grouping entirely: `scopeGroups` is `undefined` under
    // a scope because there is only one group left, and a panel's
    // compare-the-groups machinery (pooled overview rows, clustered bars,
    // overlaid series, a restrict-to-one dropdown) has nothing to compare. Each
    // panel simply renders its ordinary ungrouped view over that group's wafers,
    // which is what "show me this lot" should mean and removes a whole tier of
    // conditional behaviour rather than adding one.
    const scoped_ = activeSectionGroup !== null
      ? groups?.find(g => g.key === activeSectionGroup)
      : undefined;
    const scopeItems = scoped_?.items ?? allItems;
    const scopeGroups = scoped_ ? undefined : groups;
    const scoped = mergeTestDefs(scopeItems);
    const scopedAllDefs = scoped.defs;
    const scopedTestDefs = scopedAllDefs.filter(isParametricTest);
    // A test the previous scope was showing may not exist in this one.
    if (activeSectionTest !== null && !scopedTestDefs.some(d => d.testNumber === activeSectionTest)) {
      activeSectionTest = null;
    }

    if (allItems.length === 0) {
      // The filter kept nothing: say so where the charts would be, rather than draw every chart empty.
      bodyEl.appendChild(filterKeepsNothing(doc, 'wmapInsightsFilterEmpty'));
      updateSectionNav();
      return;
    }
    const cached = keep ? sectionCache.get(activeView) : undefined;
    const section = cached ?? (
      activeView === 'overview'      ? renderOverviewSection(scopeItems, scopedTestDefs, scopedAllDefs, scopeGroups, groupLabelText) :
      activeView === 'distributions' ? renderDistributionsSection(scopeItems, scopedTestDefs, scopeGroups, groupLabelText) :
      activeView === 'data'          ? renderDataBlock(scopeItems, scopedTestDefs, scopedAllDefs, scopeGroups, groupLabelText) :
      activeView === 'plot'          ? renderPlotBlock(scopeItems, scopedAllDefs,
        // The Group by in force: a narrowed scope has collapsed it, so plots follow nothing then.
        scoped_ ? undefined : analysisGroupKey, scoped_ ? undefined : groupLabelText) :
      renderCorrelationSection(scopeItems, scopedTestDefs, scopeGroups, groupLabelText));
    if (cached) showPicturesAgain(cached.card); else sectionCache.set(activeView, section);
    // Say why the test list is short, and how to get the rest back — above
    // whichever view is active, because all three reconcile over the scope and
    // any of them can be withholding. Without it the reader sees a handful of
    // tests, no explanation, and a Findings panel beside it happily reporting on
    // tests that are missing here.
    const withheld = scoped.conflicts.filter(c => c.excluded);
    if (withheld.length > 0) {
      const note = doc.createElement('div');
      Object.assign(note.style, {
        color: CLR.label, fontSize: FONT.body, padding: `0 ${contentInset} ${SPACE.sm}`,
      } as Partial<CSSStyleDeclaration>);
      const numbers = withheld.slice(0, 6).map(c => c.testNumber).join(', ');
      const more = withheld.length > 6 ? `, and ${withheld.length - 6} more` : '';
      const them = withheld.length === 1 ? 'it' : 'them';
      note.textContent =
        `${withheld.length} test ${withheld.length === 1 ? 'number is' : 'numbers are'} hidden `
        + `(${numbers}${more}) — the wafers in view describe ${them} differently, so their values `
        + 'cannot be combined. '
        + (groups && groups.length > 0
            ? `Pick one ${groupLabelText ?? 'group'} under "Show:" to analyse ${them}.`
            : 'Load one test program at a time to analyse them.');
      note.dataset.wmapWithheldTests = String(withheld.length);
      bodyEl.appendChild(note);
    }

    bodyEl.appendChild(section.card);
    cardColumns.apply();
    updateSectionNav();
  }

  return {
    el: rootEl,
    render,
    destroy: () => {
      cardColumns.destroy();
      stopFollowingBackdrop();
      stopNavResize.disconnect();
      stopSectionSpy?.();
      stopWatchingTheme();
      dropAnalyses();
      dropSectionCache();
      plotStore.flush();
      rootEl.remove();
    },
    setGroupBy: (key) => {
      if (key === analysisGroupKey) return;
      analysisGroupKey = key;
      activeSectionGroup = null;
      if (rootEl.isConnected && rootEl.style.display !== 'none') render();
    },
    setAxisPrefs: (prefs) => {
      // Hidden: the charts take them when they are next built, which is when the tab is opened.
      if (rootEl.style.display === 'none') { axisPrefs = prefs; dropSectionCache(); }
      else broadcastAxisPrefs(prefs, null, true);
    },
    forget: dropSectionCache,
    repaintColours: repaintInPlace,
    showWorthCard: (key) => {
      if (activeView !== 'overview') { activeView = 'overview'; render({ keepSections: true }); }
      // An item about the yield of groups of wafers is drawn in What divides yield.
      // The innermost element that carries the key: a region's own chart before the section that holds it.
      const card = [...bodyEl.querySelectorAll<HTMLElement>('[data-wmap-worth-key], [data-wmap-worth-keys]')].filter(c => c.dataset.wmapWorthKey === key || !!c.dataset.wmapWorthKeys?.split(WORTH_KEY_SEPARATOR).includes(key)).pop()
        ?? (groupYieldKeys.has(key) ? bodyEl.querySelector<HTMLElement>('[data-wmap-commonality]') ?? undefined : undefined);
      if (!card) return false;
      // A chart folded under More charts is opened first, or there is nothing to scroll to.
      const folded = card.parentElement?.style.display === 'none' ? card.parentElement : null;
      const opener = folded?.previousElementSibling as HTMLElement | null;
      if (opener?.dataset.wmapOverviewMore && opener.getAttribute('aria-expanded') === 'false') opener.click();
      // After the frames in which opening Insights restores its own scroll position, which would otherwise undo this.
      const view = doc.defaultView;
      const reveal = () => card.scrollIntoView({ block: 'center' });
      if (view?.requestAnimationFrame) view.requestAnimationFrame(() => view.requestAnimationFrame(reveal)); else reveal();
      // A short outline says which card the link meant, then goes.
      card.style.outline = `2px solid ${CLR.iconActive}`;
      card.style.outlineOffset = '2px';
      setTimeout(() => { card.style.outline = ''; card.style.outlineOffset = ''; }, 1600);
      return true;
    },
  };
}

