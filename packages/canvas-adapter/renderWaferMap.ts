import { isDarkCanvas, resolveCanvasTheme, type CanvasTheme } from './canvasTheme.js';
import { watchTheme } from './themeWatch.js';
import { createViewSwitch, type ViewSwitch } from './viewSwitch.js';
import type { ReaderColors } from './charts/divergingScale.js';
import { createSummaryToggle, type SummaryToggle } from './summaryToggle.js';
import type { View, ViewOptions, PlotMode } from '../renderer/buildView.js';
import { buildView, buildHoverText, findTestDef, resolveTestNumber, buildMapTitle } from '../renderer/buildView.js';
import type { Die } from '../core/dies.js';
import type { Reticle } from '../core/reticle.js';
import { drawDieSelection } from './selectionOverlay.js';
import { drawMapCanvas, BIN_LEGEND_W, BIN_LEGEND_W_COMPACT, BIN_LEGEND_MAP_GAP, BIN_LEGEND_ADAPT_COMPACT, BIN_LEGEND_ADAPT_FLOATING, BIN_LEGEND_MIN_CANVAS_H, BIN_LEGEND_MIN_CANVAS_W, type ToCanvasOptions, type ViewportTransform, type BinLegendRow } from './toCanvas.js';
import { buildWaferMap, computeCoverage, computeYield, defaultBinMode, getTestPassStatus, isParametricTest, isBuiltMap } from '../renderer/buildWaferMap.js';
import type { TestDef, BinDef, MetadataFieldDef, ReticleConfig, WaferMapResult } from '../renderer/buildWaferMap.js';
import type { StatsFinding, StatsSummary } from '../stats/types.js';
import { analyzeWaferMap } from '../stats/analyzeWaferMap.js';
import { setHint, SHADOW, LEADING, wireControlHover, SPACE, EDGE_GUTTER, RADIUS, FONT, CLR, applyOverlayZ, getTooltip, hideTooltip, positionTooltip, createToolbarHelpers, buildModeMenuEl, openReparentedModal, makePaletteBtn, setDataColorVars, makeLogScaleBtn, legendStyleRows, orientationRows, makeViewBtn, makeExportBtn, isReoriented, menuLayerFor, closeWithAnchor, saveImageBlob, markMenuTrigger, wireMenuA11y, wireExpandToggle, nextFrame, requestedPassFailDisplay, overlayMenuRows, anyOverlayActive, openCompactDiagnostics, roomForPanel, logWmapVersionOnce, type ModeEntry, type SaveImageHandler, type SaveTextHandler, type CheckMenuRow, type OverlayHandle , buildDataModeEntries, metadataKeyHasData, metadataModeEntry, plotModeName, wireModeButtonName, type ModeButtonName, type ExportAction } from './toolbar.js';
import { chromeButtonFrom, chromeSeparator, fitChromeRow, fitViewSwitch, labelChromeButton, styleChromeSurface, type ChromeFit } from './chromeRow.js';
import { openUserGuideWindow, registerGuideOpener, type UserGuideExtension } from './guideWindow.js';
import { waferIdentityLabel } from '../core/waferLabel.js';
import { metadataDisplayValue } from '../core/metadata.js';
import { withExportContext } from './exportName.js';
import type { SummaryPanelOptions, FindingsNotice, DieSelection } from './summaryPanelFrame.js';
import type { renderWaferSummaryContentSteps } from './summaryPanel.js';
import { loadSummaryContent, summaryContent } from './summaryPanelLoader.js';
import { reportAnalysisFailure, testValueNotice } from './testValueOffer.js';
import { axisPrefsFromOptions, optionsFromAxisPrefs, CHART_PREF_KEYS } from './chartPrefs.js';
import {
  createSummaryPanelEl, wrapWithSummaryPanel, waferExportActions, exportActionList, binRowFilter, savedView } from './summaryPanelFrame.js';
import { runChunked, type ChunkedRun } from './chunked.js';
import { collectWarnings, buildWarningsMenuEl, severityOf, type WarningsOptions, type WaferWarning } from './warnings.js';
// TYPE-ONLY. A value import here would pull the whole Insights chart suite
// (chartShell, histogram, correlation, boxplot, scatter, capability, trend,
// testPassRate, insightsTab — ~28 KB gzipped) into the initial /render chunk,
// which every consumer pays for even though `insights` is opt-in and off by
// default. It is loaded on first open instead, the same way userGuideHtml is,
// and tests/bundle-size.test.mjs pins both.
import type { InsightsOptions, InsightsTabHandle } from './insightsTab.js';
import type { WaferAttributeDef } from '../stats/facets.js';
// TYPE-ONLY, for the same reason: drilldown opens chart panels, loaded on first use.
import type { DrilldownContext } from './drilldown.js';
import { plotStoreFor, type WithPlotStore } from './plotStore.js';
import { findingPlace, selectionPopulation, waferPopulation, type DrilldownSource } from './chartPopulation.js';
import { sourceFromBins } from './plotItems.js';
import { createIdentityHeader, collapsedLabel, type IdentityHeaderController } from './identityHeader.js';
import { getDieKey, hasPosition, isPositionedDie } from '../core/dies.js';
import { bandButton } from './filterButton.js';
import type { PageFilterController } from './pageFilter.js';
import { buildDieListSection, type DieListDisplayOptions } from './dieList.js';
import { buildMaplessSummary } from './maplessSummary.js';
import { resolveBinColors, binColorWarning, type BinColors } from '../renderer/binColors.js';
import { effectiveDataColors } from '../renderer/dataColors.js';
import { isPassBin, requirePassBins } from '../core/passBins.js';
import { PAT_MODE_FIELD, PAT_MODE_KEY, isPatMode, patModeOffered, withPatField, withPatVerdicts } from './patMode.js';
import { requireRingCount } from '../core/ringCount.js';
import { asList, toggleHighlight } from '../core/utils.js';
import { buildCompactMap, compactLayoutOffered, type CompactMap } from '../core/compact.js';
import { markRoot } from './hostReset.js';

// ── Public types ───────────────────────────────────────────────────────────────

/**
 * Stable display preferences — worth persisting to localStorage or a user profile.
 * These describe how the user wants to view wafer maps in general.
 */
export interface WaferPreferences {
  /**
   * The data colour scheme — a name from `listDataColorSchemes()`. Default `'classic'`. One choice for every colour that
   * stands for data: bin colours, the measured ramp, counts, the signed scale, yield and pass-rate colours, the
   * pass/fail display, categories, and the bars and tints of the charts, tables and reports.
   */
  dataColors?:             string;
  /**
   * A bin palette in place of the data colour scheme's own: a name from `listBinColorSchemes()`, such as one registered
   * with `registerBinColorScheme`. Default `'default'` (the scheme's bins). It holds whichever scheme the reader picks,
   * and the Colours menu lists a host's palettes under their own labels for bin maps. `BinDef.color` still wins over it.
   */
  binColorScheme?:         string;
  /**
   * A value gradient in place of the data colour scheme's measured ramp: a name from `listValueColorSchemes()`, such as
   * one registered with `registerValueColorScheme`. Default `'default'` (the scheme's ramp). It colours measured values
   * and the stacked count maps, holds whichever scheme the reader picks, and the Colours menu lists a host's gradients
   * under their own labels for value maps. Reverse gradient applies to it; Greyscale draws greys in its place.
   */
  valueColorScheme?:       string;
  /**
   * Flip the scheme's measured ramp so high values take its low-end colour. Default false. Offered in the Data colours
   * menu as "Reverse gradient"; applies to the dies, the colorbar and the mapless summary together. Has no effect on the
   * counts, signed and rating scales, whose direction is their meaning.
   */
  reverseValueScheme?:     boolean;
  /**
   * Draw a measured value in greys, whatever the data colour scheme: lightness carries the order, so the map prints in
   * black and white. Offered in the Data colours menu as "Greyscale" beside Reverse gradient, for a map coloured by a
   * measured value only. Default false.
   */
  greyscaleValues?:        boolean;
  /**
   * Honour `BinDef.color` where a bin definition supplies one. Default true.
   * The toolbar offers the toggle only when some definition carries a colour.
   */
  useDefinedBinColors?:    boolean;
  showDieLabels?:          boolean;
  showRingBoundaries?:     boolean;
  showQuadrantBoundaries?: boolean;
  showReticle?:            boolean;
  showXYIndicator?:        boolean;
  /**
   * Draw the axis labels (original die coordinates along the bottom and left edges). Unset, they
   * appear while the map is zoomed and not otherwise; `true` shows them always, `false` never.
   * The Overlays menu's **Axis labels** row sets it. Showing them reserves room for the labels,
   * so the map is a little smaller.
   */
  showAxes?:               boolean;
  /** Legend position for bin modes. Default 'default'. */
  legendPosition?:         'default' | 'compact' | 'bottom' | 'top' | 'left' | 'floating';
  /**
   * Format for unitless values outside the normal display range [0.1, 9999].
   * `'engineering'` (default): multiples-of-3 exponent notation (e.g. `12E-6`).
   * `'si'`: SI prefix with no unit suffix (e.g. `12 µ`).
   * Values with a unit always use SI prefix regardless of this setting.
   * Set it like any other preference — `viewOptions` or `setOptions` — the one
   * place it is set (it used to have four).
   */
  fallbackFormat?:         'si' | 'engineering';
  /**
   * Hatch dies whose bin is not a pass bin, giving pass/fail a channel that is
   * not hue. Default false. Bin modes only — in value mode the spec markers
   * already serve this role.
   */
  markFailingDies?:        boolean;
  /**
   * Controls the default colorbar range when the active testDef has spec limits.
   * `'spec'` (default): colorbar spans [limitLow, limitHigh]; out-of-spec dies show fail colors.
   * `'data'`: colorbar spans actual data min/max; out-of-spec coloring still applies.
   */
  colorbarRangeMode?:      'spec' | 'data';
  /**
   * Insights charts: widen a value axis to take in the test limits. Unset, each chart decides
   * from its own data; the charts' axis menu sets it, and it then holds across tests.
   */
  chartAxisIncludesLimits?: boolean;
  /** Insights charts: leave outliers off a value axis so the bulk of the data fills it. Default false. */
  chartClipOutliers?:      boolean;
  /** Insights charts: which limit lines to draw — test limits, spec limits, both or none. Default `'both'`. */
  chartLimitLines?:        'test' | 'spec' | 'both' | 'none';
}

/**
 * Display state — describes this view of this data, not worth persisting.
 * Changes as the user navigates tests and modes, or depends on the data shown:
 * carried to another lot, it would describe that lot wrongly.
 */
export interface WaferDisplayState {
  plotMode?:     PlotMode;
  /**
   * Interactive rotation in degrees (0 | 90 | 180 | 270), on top of the data's own orientation.
   * State, not a preference: it is relative to this data, and the only sign of it is the lit
   * Orientation button, so carried to another lot it would show that lot's defects on the wrong side.
   */
  rotation?:               0 | 90 | 180 | 270;
  /** Interactive mirroring, with `rotation`. */
  flipX?:                  boolean;
  flipY?:                  boolean;
  /**
   * Draw this map's own legend block — the categorical bin legend, the spec/
   * pass-fail legend, or the value colorbar, whichever the plot mode calls for.
   * Default true.
   *
   * Exists for the gallery, where one lot-level legend can stand in for every
   * card's, so the cards can spend that width on the wafer instead. It is a
   * view option rather than a render-time flag because the gallery toggles it
   * live via `setOptions`.
   *
   * Suppressing a legend also suppresses a *control* — legend rows are click
   * targets that toggle `highlightBin` for this map — so only turn it off where
   * an equivalent control is still reachable, and never where the map's scale
   * is its own (a data-ranged colorbar). `renderWaferGallery` owns that rule.
   * State, not a preference: whether it is safe off depends on the view.
   */
  showLegend?:             boolean;
  /**
   * Draw the dies on a compact grid with the empty rows and columns removed and each group of
   * dies outlined, instead of at their physical positions. Default false. The toolbar offers
   * the toggle when the occupied rows and columns repeat at a regular pitch (a multi-project
   * wafer), or at the supplied `reticleConfig` width and height; setting it here applies it
   * regardless. Only the layout changes: every die is still drawn and counted, and axis labels
   * stay original die coordinates. The wafer outline, rings, quadrants, reticle grid and XY
   * indicator are not drawn in this layout. State, not a preference: it suits a multi-project
   * wafer, and carried to an ordinary one it would drop the outline, rings and quadrants.
   */
  compact?:                boolean;
  /**
   * When true, apply log₁₀ scale to value normalization and the colorbar.
   * Overrides the per-test TestDef.logScale default.
   * Falls back to linear when vMin ≤ 0. Choosing a test resets it to that test's own default,
   * so it is per test, not a preference.
   */
  logScale?:               boolean;

  /**
   * Requested pass/fail display for `value` mode — `'spec'` (spec-limit judgement),
   * `'test'` (the tester's recorded verdict from `die.testPass`), or `'off'` (gradient).
   * The library resolves the effective display from the data; a functional active
   * test always renders as `'test'`. Toggled by the Overlays toolbar menu.
   */
  passFailDisplay?: 'off' | 'spec' | 'test';
  /**
   * Which test number to display in `value` plot mode. Default `0`.
   * Controlled by the mode dropdown when the result has testDefs.
   */
  activeTest?:   number;
  /**
   * Which `die.metadata` key to display in `'metadata'` plot mode. Must match
   * a `key` in the result's `metadataFields`. Controlled by the mode dropdown
   * when the result has `metadataFields`.
   */
  activeMetadataKey?: string;
  highlightBin?: number | number[];
  /** Dim every die except these metadata values in `'metadata'` mode — the analogue of `highlightBin`. */
  highlightMetadataValue?: string | string[];
  /**
   * Explicit value colour normalization range.
   *
   * - Tuple `[min, max]`: applied to whichever test is active (caller owns the
   *   coupling with `activeTest`).
   * - Object `{ test, range }`: applied only when `test` matches the active
   *   test; ignored (auto-scale) on mismatch, so one test's data can never be
   *   coloured against another test's range. Prefer this when the range was
   *   computed for a specific test.
   *
   * When omitted, the range is auto-computed from the die values present.
   */
  valueRange?:   [number, number] | { test: number; range: [number, number] };
  /**
   * Aggregation method for `stackedValues` mode.
   * Drives both the per-die aggregation and the hover tooltip label.
   * Accepted values: `'mean'` | `'median'` | `'stddev'` | `'min'` | `'max'` | `'count'`.
   * Defaults to `'mean'` when not set.
   */
  aggregationMethod?:   string;
}

/**
 * All scene-level options that the toolbar can control.
 * Combines stable {@link WaferPreferences} with transient {@link WaferDisplayState}.
 * The flat shape is unchanged — callers set any field directly.
 * Use the `category` hint in {@link RenderOptions.onViewOptionsChange} to decide
 * whether a change is worth persisting.
 */
export type WaferViewOptions = WaferPreferences & WaferDisplayState;

/**
 * The drawing parameters `renderWaferMap` forwards to the canvas, listed
 * explicitly rather than inherited from `ToCanvasOptions`.
 *
 * `renderWaferMap` sets the rest of `ToCanvasOptions` itself on every draw
 * (`markFailingDies`, `legendPosition` and `fallbackFormat` from `viewOptions`,
 * `viewport` from zoom and pan, the bin definitions from the result), so
 * exposing them here would type and document options that are ignored. Listing the fields also stops a
 * future `ToCanvasOptions` addition arriving on the render API by accident.
 *
 * They stay at the top level of `RenderOptions` rather than under a nested
 * `draw` key: grouping would read better, but would break every caller of the
 * options that work, for tidiness alone.
 */
type ForwardedDrawOptions = Pick<ToCanvasOptions,
  | 'padding'
  | 'background'
  | 'showColorbar'
  | 'colorbarWidth'
  | 'showAxes'
  | 'showTitle'
  | 'legendOffset'
  | 'diePitchMm'
  | 'metadataFields'>;

export interface RenderOptions extends ForwardedDrawOptions {
  /**
   * Lets the reader change one bin's colour from where they see it. Right-click (or the ContextMenu key, Shift+F10) on a
   * bin's legend entry opens a menu with **Change colour…**, which calls this with the bin and its type; the host
   * opens its own bin definitions there. A left click is unchanged (it selects or filters the bin). The menu item and
   * its tooltip hint appear only when this is supplied; a bin's colour itself lives in the host's `BinDef.color`.
   */
  onEditBinColor?: (bin: number, kind: 'hard' | 'soft') => void;
  /** Initial scene display options. All are overridable via the toolbar. */
  viewOptions?: WaferViewOptions;
  /** Called when the user hovers over a die. Null when leaving a die. */
  onHover?: (die: Die | null, event: MouseEvent) => void;
  /** Called when the user clicks a die. */
  onClick?: (die: Die, event: MouseEvent) => void;
  /** Called when the user completes a box-select. */
  onSelect?: (dies: Die[]) => void;
  /**
   * Called whenever the toolbar changes a scene option.
   * `changed` lists the keys that changed.
   * `category` is `'preference'` when all changed keys are {@link WaferPreferences},
   * `'state'` when all are {@link WaferDisplayState}, or `'mixed'` when both.
   * Use `category !== 'state'` to decide whether to persist the new options.
   */
  onViewOptionsChange?: (
    opts:     WaferViewOptions,
    changed:  (keyof WaferViewOptions)[],
    category: 'preference' | 'state' | 'mixed',
  ) => void;
  /** Show built-in floating tooltip on hover. Default true. */
  showTooltip?: boolean;
  /** Show the built-in toolbar. Default true. */
  showToolbar?: boolean;
  /**
   * Show an always-visible identity header row (lot, wafer ID, product, test
   * program, temperature, etc.) above the canvas. Default true. Independent
   * of `showToolbar` and the Insights tab — this exists so basic wafer/lot
   * identity is never hidden behind a mode or toggle. A real layout row, not
   * an overlay, so it can never collide with anything the canvas draws
   * (colorbar, legend, toolbar) regardless of `legendPosition`. Carries identity
   * and nothing else — Expand lives in the toolbar with the other view
   * controls, so turning this off costs only the identity text. Collapsed by
   * default to a single identifying line; click/Enter/Space expands a panel
   * over the top of the canvas to the full field set. Renders nothing when the
   * result has no metadata/lot-stack context.
   */
  showIdentity?: boolean;
  /** Optional precomputed wafer-level stats summary. Enables the summary panel toggle button in the toolbar. */
  statsSummary?: StatsSummary;
  /**
   * Called with the new summary after the map analyses its wafer itself: when the reader asks, from the Findings
   * section, for the test-value analysis the summary records as not run (`stats.testValueAnalysis`), or, from Insights,
   * for the analysis of a map given no stats. The map already
   * shows the new summary; keep it so the host's own copies (a report, a lot view, a log) match.
   */
  onStatsSummaryChange?: (summary: StatsSummary) => void;
  /**
   * A prefix for every file the map saves — PNGs and CSVs alike. The lot,
   * wafer and content follow it (`<prefix>_W05_hard-bin.png`), except any the
   * prefix already names. See docs/api/render-map.md §5.4.5.
   */
  downloadFilename?: string;
  /**
   * Host hook for persisting the rendered PNG. When provided, the toolbar's save
   * action calls `onSaveImage(blob, suggestedName)` instead of triggering a
   * browser `<a download>` — letting embedded hosts (Tauri, Electron, WebView2)
   * route the image through a native save dialog. `suggestedName` includes the
   * `.png` extension and is the generated name (see `downloadFilename`). When omitted, the
   * default browser download behaviour is unchanged.
   */
  onSaveImage?: SaveImageHandler;
  /**
   * Host hook for saving the Summary/Insights test-values table's "Export CSV"
   * button. Mirrors `onSaveImage` — when provided, called with
   * `(text, suggestedName, mimeType)` instead of triggering a browser
   * `<a download>` (a silent no-op in Tauri/Electron/WebView2). When omitted,
   * the default browser download behaviour is unchanged.
   */
  onSaveText?: SaveTextHandler;
  /**
   * The host's own entries in the **Reports** menu, after wmap's: a presentation or an export the host makes. Read each
   * time the menu opens. The menu is then shown even when wmap has nothing of its own to list.
   */
  reportActions?: ReadonlyArray<{ label: string; run: () => void }>;
  /**
   * Options for the always-available Summary panel — a docked panel
   * (metadata, yield, bin breakdown, ring/quadrant yield, test values, and
   * findings with severity/kind/region filters, click-to-highlight on the
   * map) toggled via the toolbar's "Summary" button whenever `statsSummary`
   * is supplied. Independent of `insights` below: this always shows/hides
   * its own toolbar button regardless of whether Insights is open, since
   * Insights has no map for a finding to highlight against.
   */
  summaryPanel?: SummaryPanelOptions;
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
   * Display preferences for every built-in die-list surface: the
   * coordinate-less map replacement, the "+N dies without position data"
   * footer, and the "View die list" link in the Summary panel (§5.4.4) — on
   * by default whenever `summaryPanel` is set; pass `{ enabled: false }` to
   * hide just that link, leaving the other two surfaces unaffected. This
   * option carries preferences only — the wafer metadata and metadata field
   * definitions the table needs are always taken from the current build
   * result, never from this option, so a host cannot substitute the wrong
   * identity data into an export.
   */
  dieList?: DieListDisplayOptions;
  /**
   * Show a help button in the toolbar that opens the built-in end-user guide in a modal.
   * Default false. Enable in applications that want to surface the guide without linking externally.
   */
  showHelpButton?: boolean;
  /**
   * Host-supplied content inserted into the built-in end-user guide window
   * (see `showHelpButton`) — e.g. a host app's own documentation, so the user
   * has one help button instead of two. See `UserGuideExtension`.
   */
  userGuideExtension?: UserGuideExtension;
  /**
   * Show the expand button in the toolbar and enable the E-key shortcut.
   * Default true. Independent of `showIdentity` — expand is a view control,
   * not part of the wafer's identity. Set false when the host already renders
   * the map inside its own expanded/modal context, where wmap's built-in
   * expand modal would be redundant.
   */
  showExpandButton?: boolean;
  /**
   * Intrinsic height for the map. `renderWaferMap` fills its container, which
   * therefore must have a resolved height — in a plain document a bare `<div>`
   * has none and the map collapses to zero. Set this and the library sizes its
   * own wrapper instead, so the map renders with no container CSS required.
   * Accepts a number (px) or any CSS length (e.g. `'600px'`, `'70vh'`).
   * Omit it when the container already has a height (flex/grid child, absolute
   * inset, or an explicit CSS height). Width always comes from the container.
   */
  height?: number | string;
  /**
   * Base `z-index` for wmap's transient overlays — toolbar menus, the die
   * tooltip, the expand modal, and the user-guide modal. wmap layers its own
   * overlays from this value upward (tooltip and the modal box sit one or two
   * above it). Set this when embedding a map inside your own modal/overlay so
   * wmap's menus and tooltips appear above it.
   *
   * Omit it and wmap defaults overlays to a high value (above typical app modal
   * layers), so they appear on top with no configuration. The value is applied
   * for the lifetime of this render and restored on `destroy()`.
   */
  zIndex?: number;
  /**
   * Show an "Insights" tab in the toolbar (see `InsightsOptions`). Selecting
   * it replaces the canvas with wmap's own chart suite, computed over this
   * one wafer's dies (the same suite `renderWaferGallery`'s own `insights`
   * shows for a whole lot, minus grouping — a single wafer has nothing to
   * group by).
   */
  insights?: InsightsOptions;
  /**
   * What the host calls its wafer attributes (lot, product, temperature, your own columns), over the defaults: a label, whether it
   * is a Group by and Compare by choice (`facet: false` keeps a low-value field like a program revision out of those lists, while
   * it still shows on the header strip, in the Wafers table and in reports), and whether it is a date (grouped by day). One entry
   * per metadata key, so the strip, Group by, the plot fields, the Wafers table and the reports all name an attribute the same way.
   */
  attributes?: Record<string, WaferAttributeDef>;
  /**
   * Built-in surfacing of the library's own data warnings (see `WarningsOptions`).
   *
   * Defaults to showing them: the library raises geometry advisories that mean
   * dies may be drawn in the wrong place, and analysis advisories that mean a
   * feature silently produced nothing. It has the information, so telling the
   * user is its responsibility rather than the caller's.
   *
   * Hosts with their own notification system should pass
   * `{ display: false, onWarning }` — the library still collects, de-duplicates
   * and severity-orders, and the host owns only presentation.
   */
  warnings?: WarningsOptions;
}

export interface WaferMapController {
  /** Replace the wafer map result entirely — updates both wafer geometry and die data, preserves zoom/pan. */
  setResult(result: WaferMapResult): void;
  /** Merge scene option overrides — rebuilds scene, preserves zoom/pan. */
  setOptions(opts: Partial<WaferViewOptions>): void;
  /** Return current scene options snapshot. */
  getOptions(): WaferViewOptions;
  /** Programmatically set the selected dies (renders highlight overlay). */
  /**
   * Replace the Findings-section notice (see `FindingsNotice`). Pass `undefined`
   * to clear it, which brings back the built-in offer.
   *
   * @deprecated With `findingsNotice`. See API_REMOVALS.md.
   */
  setFindingsNotice(notice: FindingsNotice | undefined): void;
  setSelection(dies: Die[]): void;
  /** Clear the current selection. */
  clearSelection(): void;
  /** Reset zoom and pan to fitted view. */
  resetZoom(): void;
  /** Replace the current stats summary used by the built-in Summary panel. */
  setStatsSummary(summary: StatsSummary | undefined): void;
  /**
   * Close the Summary panel if it is open; no-op if it is closed or the map has
   * none. For a host that needs the map's full width back — loading a new file,
   * opening its own dialog, moving to a narrower layout. The user reopens it from
   * the toolbar's Summary button.
   */
  closeSummaryPanel(): void;
  /**
   * The bin colours this map draws, with the palette currently chosen — for a
   * host surface of its own (a table swatch, an export). Inside a gallery these
   * are the gallery-wide colours. Hard and soft bins are separate maps.
   */
  getBinColors(): BinColors;
  /**
   * Opens the built-in end-user guide window — the same action the help
   * toolbar button performs, but callable directly. Works regardless of
   * `showHelpButton`, so a host that
   * hides wmap's own help button (e.g. to fold it into its own combined help
   * menu) can still trigger the guide without a DOM query against wmap's
   * internal button markup.
   */
  openUserGuide(): void;
  /** Programmatically open/close the Insights tab. No-op if `insights.enabled` was not set. */
  setInsightsOpen(open: boolean): void;
  /** Remove all event listeners and DOM elements. */
  destroy(): void;
}

/**
 * The keys of {@link WaferPreferences}: the view options that describe how the reader likes to see
 * maps in general, and so are safe to carry from one lot to the next. `onViewOptionsChange` classifies
 * by this list; a host that keeps preferences between sessions saves these keys and no others, so a
 * setting that describes the data on screen (orientation, the compact layout, log scale) never
 * follows the reader to a lot it does not fit.
 */
// A record over every key of the type, so the list below cannot leave one out.
const PREFERENCE_KEY_SET: Record<keyof WaferPreferences, true> = {
  dataColors: true, binColorScheme: true, valueColorScheme: true, reverseValueScheme: true, greyscaleValues: true, useDefinedBinColors: true,
  showDieLabels: true, showRingBoundaries: true, showQuadrantBoundaries: true, showReticle: true, showXYIndicator: true,
  showAxes: true, legendPosition: true, colorbarRangeMode: true, markFailingDies: true, fallbackFormat: true,
  chartAxisIncludesLimits: true, chartClipOutliers: true, chartLimitLines: true,
};
export const WAFER_PREFERENCE_KEYS = Object.keys(PREFERENCE_KEY_SET) as readonly (keyof WaferPreferences)[];
const PREFERENCE_KEYS = new Set<keyof WaferViewOptions>(WAFER_PREFERENCE_KEYS);

/** Options that change die colours without changing what the view contains —
 *  any of them means every colour-bearing surface (panels, footer) redraws. */
export const COLOR_KEYS: readonly (keyof CardViewOptions)[] = [
  'dataColors', 'binColorScheme', 'valueColorScheme', 'reverseValueScheme', 'greyscaleValues', 'useDefinedBinColors', 'binColors',
];

export function classifyChanged(keys: (keyof WaferViewOptions)[]): 'preference' | 'state' | 'mixed' {
  const hasPref  = keys.some(k => PREFERENCE_KEYS.has(k));
  const hasState = keys.some(k => !PREFERENCE_KEYS.has(k));
  if (hasPref && hasState) return 'mixed';
  return hasPref ? 'preference' : 'state';
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * What `renderWaferMap` actually needs: a wafer and its dies, plus anything
 * else `buildWaferMap` would have produced *if* the caller went through it.
 *
 * A `WaferMapResult` satisfies this, so nothing changes for the ordinary
 * `buildWaferMap` → `renderWaferMap` path. The reason it isn't simply
 * `WaferMapResult` is `renderWaferGallery`: it renders every card through this
 * same function, but a card is a `WaferMapDisplayItem` — a hand-built or
 * gallery-synthesised shape carrying no `dataCoverage`, `viewport`,
 * `legendBox`, `binLegendRows` or `reticleConfig`. Those cards used to arrive
 * as `item as WaferMapResult`, which told the type checker the fields were
 * there when at runtime they were simply absent; reading one unguarded threw,
 * and each such read had to be found the hard way. Declaring them optional
 * hands that job back to the compiler.
 */
// ── Gallery → card plumbing (internal) ──────────────────────────────────────
// renderWaferGallery drives its cards and detached windows through these. None
// of it is re-exported from an index file: a host rendering one map has no use
// for a lot-wide colour assignment or a card's inset, and exposing them made
// the public options look as though a host must set them to get a valid map.

/** @internal State a gallery shares with every card so one lot reads as one lot. */
export interface CardSharedState {
  /**
   * The full, ordered list of metadata values to assign colours from in
   * `metadata` plot mode — applied only when `key` matches `activeMetadataKey`.
   * Set by a host rendering several wafers together (`renderWaferGallery` does
   * it for you) so every map indexes into ONE list; without it each map derives
   * the order from its own dies, and a wafer missing a value the others have
   * paints every later value in the next map's colour. See `ViewOptions`.
   */
  metadataValueOrder?: { key: string; values: string[] };
  /**
   * Bin colours resolved over the whole population being shown together —
   * set by `renderWaferGallery` so a bin is one colour on every card. A lone
   * map leaves it unset and resolves over its own dies. See `ViewOptions.binColors`.
   */
  binColors?: BinColors;
  /**
   * Total number of wafers in the lot — the percentage denominator in
   * `stackedBins`/`stackedSoftBins` hover tooltips.
   */
  lotSize?: number;
  /**
   * The compact layout to draw when `compact` is on, built over every die the gallery shows,
   * so all cards share one grid and stay comparable. A lone map builds its own from its dies.
   */
  compactMap?: CompactMap;
  /** The map shows a signed quantity (the difference map): the signed gradient, whatever the reader chose. */
  signedValues?: boolean;
}

/** @internal */
export type CardViewOptions = WaferViewOptions & CardSharedState;

/** @internal Options only renderWaferGallery passes. */
export interface CardRenderOptions extends Omit<RenderOptions, 'viewOptions'> {
  viewOptions?: CardViewOptions;
  /**
   * Inset for this map's own chrome row (identity + toolbar) and for a Summary
   * panel docked inside the map area, from the edge of the map area.
   *
   * Defaults to `EDGE_GUTTER` — correct for a standalone map, where the map
   * area IS the region and its chrome is a bounded surface against that edge.
   * Pass the smaller `MAP_CHROME_INSET` when the map is embedded in a surface
   * that already provides its own inset (this is what `renderWaferGallery`
   * passes for its cards); a second full gutter inside one stacks two, which
   * reads as a toolbar standing well off the side of the card.
   */
  chromeInset?: string;
  /** The chrome palette for this map's canvas, shared with the other cards of a gallery (`sharedCanvasTheme`). */
  canvasTheme?: () => CanvasTheme;
  /** Replaces the expand action for both the expand button and the E key. */
  onExpand?: () => void;
  /**
   * The offer of the test-value analysis, in place of this map's own: the gallery's, which runs it for the whole
   * lot (one decision for every wafer), where the map's own would run this wafer alone.
   */
  testValueOffer?: () => FindingsNotice | undefined;
  /**
   * A host that owns a wider selection than this map's (the gallery, selecting the same die positions
   * on every wafer) supplies the drilldown population and context here. Returns `undefined` to fall back
   * to this map's own selection or wafer.
   */
  drilldownSourceOverride?: () => { source: DrilldownSource; ctx?: Partial<DrilldownContext>; narrowable?: boolean } | undefined;
  /**
   * Draw the canvas only while it is on screen (or near it). An off-screen card
   * keeps its view up to date and is drawn when it scrolls into view, or by
   * `drawPendingNow()` — which anything capturing the canvas (the gallery PNG,
   * printing) must call first. For gallery grid cards: a large lot's gallery
   * spent most of a mode switch drawing cards nobody could see.
   */
  drawWhenVisible?: boolean;
  /**
   * Save image draws the legend even while the map on screen has none. For gallery grid cards, whose legend the gallery
   * shows once above the grid: a card's own picture would otherwise name no colour.
   */
  legendInSavedImage?: boolean;
  /**
   * Told when the Summary panel opens or closes beside the map, with the width it took from the
   * map when it opened. For a host that owns the box this map sits in and can widen it by that
   * much, so the map keeps its size (`renderWaferGallery` does this for its detached windows).
   * Without it a map expanded by its own Expand button does the same for its own modal.
   */
  onSummaryPanelChange?: (open: boolean, widthPx: number) => void;
}

/** @internal */
export interface CardController extends WaferMapController {
  setOptions(opts: Partial<CardViewOptions>): void;
  getOptions(): CardViewOptions;
  /** Show or hide the Summary toolbar button without affecting the panel's content. */
  setSummaryVisible(visible: boolean): void;
  /** The dies selected on this map now. */
  getSelectedDies(): Die[];
  /** Show or hide the view-control toolbar buttons (mode, orientation, etc). */
  setViewControlsVisible(visible: boolean): void;
  /** Show or hide the expand toolbar button. */
  setExpandVisible(visible: boolean): void;
  /** The map's title as a file-name content part — the gallery names its composite PNG by it. */
  getExportTitle(): string;
  /** This map's save hook, naming files for its own wafer — for a save the gallery starts on a card's behalf. */
  getSaveImageHook(): SaveImageHandler;
  /** The same for CSV: names files for this map's own wafer. */
  getSaveTextHook(): SaveTextHandler;
  /** Draw now if a `drawWhenVisible` card skipped drawing while off screen. */
  drawPendingNow(): void;
  /** Draw again on the next frame. For a host that moves the map's element: WebKitGTK shows a moved canvas blank until it is drawn on again. */
  redraw(): void;
  /** The picture Save image saves: the canvas, or a copy with the legend beside it when the card shows none. */
  getSavedImage(): HTMLCanvasElement;
  /** Ring one die — a row clicked in a table — and bring it into view; `null` removes the ring. */
  locateDie(die: Die | null): void;
}

/** @internal The public view of a card's options: everything but the gallery's shared state. */
/** The bin a finding is about — what the legend filter shows while the finding
 *  is active — or `undefined` for a yield, test or functional finding. */
/**
 * The bin a finding highlights on the map, or `undefined` for none. A pass bin that fell in a region is that
 * region's pass rate, so it is shown as a yield finding is, as the region's dies: highlighting the passing
 * dies would point at the dies the finding is not about. `passBins` are the population's own; without one set
 * for it (wafers judged differently) no bin is taken for a pass bin.
 */
export function findingBin(finding: StatsFinding, passBins: readonly number[] | undefined, hasHardBins: boolean): number | undefined {
  const { kind, bin } = finding.variable;
  if ((kind !== 'hardBin' && kind !== 'softBin') || bin === undefined) return undefined;
  return passBins && isPassBin(kind, bin, passBins, hasHardBins) ? undefined : bin;
}

/**
 * The bin mode a finding is shown in. A bin finding takes its own bin type. Any other (a yield region,
 * a spatial pattern) is about which dies, not which bin, so the map keeps the bin mode it is in, and
 * from another mode takes a bin type the dies carry: a soft-bin-only lot switched to hard bins draws
 * every die as no data. One rule for the single map and the gallery.
 */
export function findingPlotMode(finding: StatsFinding, current: PlotMode | undefined, hasHardBins: boolean): PlotMode {
  const { kind } = finding.variable;
  if (kind === 'hardBin' || kind === 'softBin') return kind;
  if (current === 'hardBin' || current === 'softBin') return current;
  return hasHardBins ? 'hardBin' : 'softBin';
}

export function toPublicViewOptions(opts: CardViewOptions): WaferViewOptions {
  const { metadataValueOrder: _order, binColors: _colors, lotSize: _lotSize, compactMap: _compactMap, signedValues: _signed, ...rest } = opts;
  return rest;
}

export type RenderableWaferMap =
  Pick<WaferMapResult, 'wafer' | 'dies'> & Partial<Omit<WaferMapResult, 'wafer' | 'dies'>>;


export function renderWaferMap(
  container: HTMLElement,
  result: RenderableWaferMap,
  options: RenderOptions = {},
): WaferMapController {
  return renderWaferMapCard(container, result, options);
}

/** @internal renderWaferMap plus the gallery-only options and controller methods. */
export function renderWaferMapCard(
  container: HTMLElement,
  result: RenderableWaferMap,
  options: CardRenderOptions = {},
): CardController {
  logWmapVersionOnce();
  // Derive the window/document this container actually belongs to, rather than
  // assuming the bare global `window`/`document` — needed so a container
  // mounted in a different document (e.g. a gallery card detached into its own
  // popup window) binds its blur/DPR/scheme listeners, and its tooltip, to ITS
  // OWN window/document, not whichever ones happened to be in lexical scope
  // when this module was first evaluated.
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;

  // Every file this map saves — its PNG, the Summary panel's and die list's
  // CSVs, the Insights charts — goes through these, which name it for the lot
  // and wafer on screen at save time (see exportName.ts). Pass these, never
  // options.onSaveImage/onSaveText, to anything inside this map. The state they
  // read is declared further down; it is only read when a save happens.
  /** The label the host gave this result, if any. */
  const hostLabel = (): string | undefined => (currentResult as { label?: string }).label;
  /** The wafer's real identity — the host's label, else its wafer ID, never a
   *  positional stand-in. ONE rule for file names, Insights and drilldown. */
  const mapIdentity = (): string | undefined => waferIdentityLabel({ label: hostLabel(), wafer });
  const exportHooks = withExportContext(() => {
    const lot = metadataDisplayValue(wafer.metadata?.lot);
    return {
      prefix: options.downloadFilename,
      lots:   lot !== undefined ? [lot] : [],
      ...(currentResult.isLotStack
        ? { stackedWafers: currentView?.lotSize ?? true }
        : { wafer: mapIdentity() }),
    };
  }, options.onSaveImage, options.onSaveText);

  /**
   * The map's title as drawn beside its legend (`buildMapTitle`) — the content
   * part of the PNG's name. A stacked map's "stacked (N wafers)" line is left
   * out: the export context already says so.
   */
  function mapExportTitle(): string {
    const binDefs = currentView.plotMode === 'softBin' || currentView.plotMode === 'stackedSoftBins' ? sbinDefs : hbinDefs;
    const { primary, secondary } = buildMapTitle(currentView, viewOpts.fallbackFormat, binDefs);
    return [primary, currentResult.isLotStack ? '' : secondary].filter(Boolean).join(' ') || 'wafer-map';
  }
  if (ownerWindow.getComputedStyle(container).position === 'static') container.style.position = 'relative';
  // Container height as the host laid it out, before we touch anything. A flex/grid
  // child whose ancestors never resolve a height reports 0 here — the case where the
  // fill-parent canvas can't get a height and the map silently collapses or oscillates.
  const containerHeightBefore = container.clientHeight;
  // Intrinsic height: when provided, the library sizes the container itself so
  // the fill-parent canvas has a resolved height with no host CSS required.
  if (options.height != null) {
    container.style.height = typeof options.height === 'number' ? `${options.height}px` : options.height;
  }
  // True for a wafer with zero positioned dies — no map is ever drawn (see
  // the coordinate-less overlay below), so the toolbar's spatial tool groups
  // (zoom/pan/select/download, orientation, overlays, legend style, log
  // scale, colorbar range) are gated off further down. Declared this early
  // (result is a plain function parameter, available immediately — no
  // ordering hazard) so both the overlay block and the toolbar-construction
  // block below can share one definition.
  // `result.dataCoverage` is populated by buildWaferMap(), but this function is
  // also called per-card by renderWaferGallery with a WaferMapDisplayItem — a
  // shape that never carries dataCoverage, which is why RenderableWaferMap
  // declares it optional. Count result.dies directly when it's absent; that
  // matches computeCoverage's own definition, where totalDies is the positioned
  // dies and unpositionedDies is the remainder.
  const unpositionedDieCount = result.dataCoverage
    ? result.dataCoverage.unpositionedDies
    : result.dies.filter((d) => !hasPosition(d)).length;
  const positionedDieCount = result.dataCoverage
    ? result.dataCoverage.totalDies
    : result.dies.length - unpositionedDieCount;
  const isMapless = positionedDieCount === 0 && unpositionedDieCount > 0;

  // outerFrame stacks the metadata header (when shown) above mapBox in normal
  // flow — a flex column, not an overlay, so the header can never collide
  // with anything mapBox draws/positions internally (colorbar, legend,
  // toolbar), regardless of legendPosition. mapBox itself is otherwise
  // unchanged: everything anchored to it (toolbar, Insights overlay) keeps
  // treating it as its own self-contained box, just with less height to work
  // with when a header is present.
  const outerFrame = ownerDocument.createElement('div');
  Object.assign(outerFrame.style, { display: 'flex', flexDirection: 'column', width: '100%', height: '100%' });
  markRoot(outerFrame);
  container.appendChild(outerFrame);

  // mapBox is the actual sizing/positioning box for everything the map owns
  // (canvas, toolbar, Insights overlay) — `container` itself is host-owned and
  // may be arbitrarily large, so it can't be capped directly without fighting
  // the host's own layout. mapBox fills the remaining height in outerFrame
  // (below the header, if any). `position: relative`
  // is unconditional: toolbar and the Insights overlay are absolutely
  // positioned against their nearest positioned ancestor, which must be
  // mapBox (so they track the capped box), not container or outerFrame.
  const mapBox = ownerDocument.createElement('div');
  Object.assign(mapBox.style, { position: 'relative', width: '100%', flex: '1 1 auto', minHeight: '0' });
  // Resolved here rather than in the options destructuring further down: the
  // chrome row is built immediately below, before that runs.
  const chromeInset = options.chromeInset ?? EDGE_GUTTER;

  // ── Chrome row ─────────────────────────────────────────────────────────────
  // One row above the map holding the identity (left, flexible) and the toolbar
  // (right, fixed) — the same arrangement renderWaferGallery uses, so the two
  // views frame the same Insights suite identically instead of each inventing
  // its own header.
  //
  // The toolbar used to float over the canvas (`position: absolute`, top-right).
  // That cost no layout row, but every full-bleed overlay then had to reserve a
  // 38px band so it would not render underneath — the Insights suite, the
  // mapless empty state, and a top- or right-docked summary panel each carried
  // their own copy of that reservation. A real row removes all three: nothing
  // overlaps, so nothing has to reserve. The map loses no usable area either,
  // since the identity row already existed above it; the toolbar simply joins
  // it rather than adding a row of its own.
  //
  // `alignItems: stretch` so the identity and the toolbar share one height
  // (see renderWaferGallery's chrome row for the same reasoning); the row
  // collapses to nothing when it holds neither.
  const chromeRowEl = ownerDocument.createElement('div');
  Object.assign(chromeRowEl.style, {
    display: 'flex', alignItems: 'stretch', gap: SPACE.sm,
    // The map area's background, not the host surface's. Inside a gallery card
    // this row sits directly above the canvas, and inheriting the card's white
    // left a pale band across the top of every card where the canvas below it
    // paints a light slate. Matching the canvas makes the row read as part of
    // the map area rather than as a strip of card showing through.
    background: CLR.canvasBg,
    // Breathing room between the chrome and whatever the map area puts at its
    // own top — most visibly a right-docked summary panel, which otherwise
    // began flush against the toolbar and read as joined to it. Same property
    // and value as renderWaferGallery's chrome row: this gap was a 6px padding
    // here against a 10px margin there, two mechanisms and two values for one
    // job.
    //
    // PADDING, not margin. This row paints the map area's background, and a
    // margin falls OUTSIDE that paint — inside a gallery card it showed 10px of
    // the card's white between the slate chrome row and the slate canvas, which
    // is the pale band this background was introduced to remove.
    paddingBottom: SPACE.lg,
    // Inset from the map region's edge on three sides, and the same value is
    // handed to the Insights view for its tab bar and content, so identity and
    // tab labels start on one column instead of stepping on every switch.
    // The TOP matters as much as the sides: a host that gives the map area no
    // padding of its own (tsmap's `#map-container`) had this row butting
    // straight against its own toolbar, two bordered surfaces touching.
    // The CANVAS stays full-bleed deliberately: map area is the priority and a
    // wafer is round, so its corners waste the inset anyway.
    paddingTop: chromeInset, paddingLeft: chromeInset, paddingRight: chromeInset,
    flexShrink: '0', minWidth: '0' } as Partial<CSSStyleDeclaration>);
  outerFrame.appendChild(chromeRowEl);
  outerFrame.appendChild(mapBox);
  // Takes the row's free space, so Colours, Reports, Maps | Insights, Filter… and Expand keep the trailing edge in both views,
  // even when the map tools are hidden (in Insights) and nothing else would push them there. The identity (first) and the
  // map tools (after it) are ordered either side of it.
  const chromeSpacerEl = ownerDocument.createElement('div');
  chromeSpacerEl.dataset.wmapChromeSpacer = '1';
  Object.assign(chromeSpacerEl.style, { flex: '1 1 0', minWidth: '0', order: '3' } as Partial<CSSStyleDeclaration>);
  chromeRowEl.appendChild(chromeSpacerEl);
  // The dividers between the row's zones (chromeRow.ts): after the map tools, after the controls that come and go, before
  // Maps | Insights and before Expand and Help. Each shows only between visible controls, and only in a chrome row.
  const chromeSeps = [5, 11, 14, 16].map(order => chromeRowEl.appendChild(chromeSeparator(ownerDocument, order)));

  /**
   * Hide the chrome row outright when it holds nothing visible.
   *
   * The row is built unconditionally and filled later — identity on the left,
   * toolbar on the right — and its comment says it "collapses to nothing when it
   * holds neither". It didn't: with `showToolbar: false` and no identity to show
   * it still painted `chromeInset` of padding on three sides plus
   * `paddingBottom: SPACE.lg` in the canvas background, i.e. a ~34px band of
   * empty colour above every such map. The expand-modal path already tested
   * `childElementCount > 0` before reparenting the row; the page path never did.
   *
   * Hidden CHILDREN count as absent too, since an identity can be hidden in place
   * rather than removed.
   */
  function syncChromeRowVisibility(): void {
    const hasVisibleChild = [...chromeRowEl.children]
      .some(child => (child as HTMLElement).style.display !== 'none' && !(child as HTMLElement).dataset.wmapChromeSpacer
        && !(child as HTMLElement).dataset.wmapChromeSep);
    chromeRowEl.style.display = hasVisibleChild ? 'flex' : 'none';
  }
  // The map column: the map tools' own row (used when the chrome row has no room for them, see `placeMapTools`) above
  // the canvas. The Summary panel docks beside this column, not beside the canvas alone, so the tools always sit over
  // the map they act on and never over the panel.
  const mapColEl = ownerDocument.createElement('div');
  Object.assign(mapColEl.style, {
    position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minWidth: '0', minHeight: '0',
  } as Partial<CSSStyleDeclaration>);
  const toolRowEl = ownerDocument.createElement('div');
  toolRowEl.dataset.wmapMapToolsRow = '1';
  Object.assign(toolRowEl.style, {
    display: 'none', justifyContent: 'flex-end', flexShrink: '0', padding: `0 ${chromeInset} ${SPACE.sm}`,
  } as Partial<CSSStyleDeclaration>);
  const canvasWrap = ownerDocument.createElement('div');
  Object.assign(canvasWrap.style, { position: 'relative', width: '100%', flex: '1 1 auto', minHeight: '0' });
  const canvas = ownerDocument.createElement('canvas');
  Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block' });
  canvasWrap.appendChild(canvas);
  mapColEl.append(toolRowEl, canvasWrap);
  mapBox.appendChild(mapColEl);

  // ── Coordinate-less dies: no wafer-shaped visual, ever ──────────────────
  // A fully coordinate-less wafer gets a compact summary *instead of* the map
  // (an opaque overlay — the canvas/toolbar/insights machinery underneath
  // still runs harmlessly on an empty draw list, this just covers it, so
  // nothing else in this function needs to branch). A mixed wafer keeps its
  // normal map and gets a small expandable footer for the unpositioned
  // subset instead. Both default to buildMaplessSummary (a bin breakdown or
  // mini histogram matching the current plot mode, reusing the map's own
  // colour scheme) rather than the dense buildDieListSection table — a
  // "View die list" toggle still reaches the table for CSV export / per-die
  // inspection.
  let refreshMaplessPanel: (() => void) | null = null;
  if (unpositionedDieCount > 0) {
    const unpositionedDies = result.dies.filter((d) => !hasPosition(d));
    let showingTable = false;

    function buildPanelContent(): HTMLElement {
      if (showingTable) {
        const table = buildDieListSection(unpositionedDies, result.testDefs, {
          ...options.dieList,
          onSaveText:     exportHooks.onSaveText,
          waferMetadata:  wafer.metadata, // live local, not result.metadata which goes stale after setResult()
          metadataFields, // live local (setResult-reassigned), not result.metadataFields which goes stale
          attributes:     options.attributes,
          ownerDocument });
        if (table) return table;
      }
      // Effective log scale: same resolution buildView.ts uses internally
      // (explicit toggle, falling back to the test's own default; never on
      // for a functional/pass-fail test, which has no continuous value axis).
      const activeTestDef = findTestDef(result.testDefs, resolveTestNumber(viewOpts.activeTest ?? 0, result.testDefs).testNumber);
      const effectiveLogScale = isParametricTest(activeTestDef)
        ? (viewOpts.logScale ?? activeTestDef?.logScale ?? false)
        : false;
      return buildMaplessSummary(unpositionedDies, result.testDefs, {
        plotMode: viewOpts.plotMode ?? 'hardBin',
        activeTest: viewOpts.activeTest,
        hbinDefs,
        sbinDefs,
        binColors: currentView.binColors,
        // The view's resolved gradient, so the summary's bars and the map's dies cannot differ.
        dataColors: currentView.dataColors,
        reverseValueScheme: currentView.reverseValueScheme,
        greyscaleValues: currentView.greyscaleValues,
        logScale: effectiveLogScale,
        colorbarRangeMode: viewOpts.colorbarRangeMode,
        // Full population (positioned + unpositioned), not just
        // unpositionedDies — keeps this histogram's colour range consistent
        // with whatever the wafer's own visible map is using for the same
        // test, when there is one (a mixed wafer's footer).
        valueRangeDies: result.dies });
    }

    function buildToggleBtn(onToggle: () => void): HTMLButtonElement {
      const btn = ownerDocument.createElement('button');
      btn.type = 'button';
      wireControlHover(btn);
      Object.assign(btn.style, {
        fontSize: FONT.body, padding: `${SPACE.xxs} ${SPACE.sm}`, borderRadius: RADIUS.control, flexShrink: '0',
        border: `1px solid ${CLR.menuBorder}`, background: CLR.menuBg, color: CLR.text, cursor: 'pointer' });
      btn.textContent = showingTable ? 'View chart' : 'View die list';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        showingTable = !showingTable;
        btn.textContent = showingTable ? 'View chart' : 'View die list';
        onToggle();
      });
      return btn;
    }

    if (isMapless) {
      const overlay = ownerDocument.createElement('div');
      Object.assign(overlay.style, {
        position: 'absolute', inset: '0', background: CLR.panelBg,
        // Even padding all round: with the toolbar now in a row above mapBox
        // rather than floating over its top-right corner, this overlay has
        // nothing to clear.
        padding: SPACE.xl,
        boxSizing: 'border-box', overflow: 'hidden', display: 'flex',
        flexDirection: 'column', gap: SPACE.md, zIndex: '1' });
      const noteRow = ownerDocument.createElement('div');
      Object.assign(noteRow.style, {
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: SPACE.md });
      const noteText = ownerDocument.createElement('span');
      Object.assign(noteText.style, { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base });
      noteText.textContent = 'No die position data for this wafer.';
      noteRow.appendChild(noteText);
      const contentMount = ownerDocument.createElement('div');
      // display:flex + flexDirection:column so buildPanelContent()'s own
      // root (which sets flex:1;minHeight:0 on itself) can actually stretch
      // to fill this space — without a flex parent here, a block child just
      // sizes to its own content, leaving the histogram/bin-breakdown far
      // smaller than the card actually has room for.
      Object.assign(contentMount.style, { flex: '1', minHeight: '0', overflow: 'auto', display: 'flex', flexDirection: 'column' });
      noteRow.appendChild(buildToggleBtn(() => contentMount.replaceChildren(buildPanelContent())));
      overlay.appendChild(noteRow);
      overlay.appendChild(contentMount);
      canvasWrap.appendChild(overlay);
      // Deferred, not called inline here: buildPanelContent() reads viewOpts,
      // which this block runs before (viewOpts is declared later in this
      // function). refreshMaplessPanel is invoked once after the initial
      // render() call below, once viewOpts actually exists.
      refreshMaplessPanel = () => { if (!showingTable) contentMount.replaceChildren(buildPanelContent()); };
    } else {
      const footer = ownerDocument.createElement('div');
      Object.assign(footer.style, {
        // zIndex 3, above the expanded panel's 2 below — the footer (and its
        // collapse chevron) must stay visible and clickable once expanded,
        // not buried under the panel it opened.
        position: 'absolute', left: '0', right: '0', bottom: '0', zIndex: '3',
        background: CLR.panelBg, borderTop: `1px solid ${CLR.menuBorder}`,
        fontSize: FONT.body, color: CLR.text, cursor: 'pointer', padding: `${SPACE.xs} ${SPACE.md}`,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md });
      // The whole footer is the click target, so it has to look like one.
      wireControlHover(footer, 'bare');
      const label = ownerDocument.createElement('span');
      label.textContent = `+${unpositionedDies.length} ${unpositionedDies.length === 1 ? 'die' : 'dies'} without position data`;
      footer.appendChild(label);
      const chevron = ownerDocument.createElement('span');
      chevron.textContent = '▾';
      Object.assign(chevron.style, { fontSize: FONT.body, lineHeight: LEADING.none, color: CLR.label, flexShrink: '0' });
      footer.appendChild(chevron);
      footer.setAttribute('aria-expanded', 'false');
      footer.setAttribute('aria-label', `${unpositionedDies.length} dies without position data. Click to view.`);

      let expanded: HTMLDivElement | null = null;
      let contentMount: HTMLDivElement | null = null;
      wireExpandToggle(footer, (open) => {
        chevron.textContent = open ? '▴' : '▾';
        footer.setAttribute('aria-expanded', String(open));
        if (open) {
          expanded = ownerDocument.createElement('div');
          // bottom: footer's own measured height (not 0) — otherwise this
          // panel draws directly over the footer strip, hiding the very
          // chevron/label the user would click to close it again. footer
          // already has real layout at this point (appended well before
          // this callback can fire), so getBoundingClientRect() is safe.
          const footerHeight = footer.getBoundingClientRect().height || 28;
          Object.assign(expanded.style, {
            position: 'absolute', left: '0', right: '0', bottom: `${footerHeight}px`, top: '20%', zIndex: '2',
            background: CLR.panelBg, borderTop: `1px solid ${CLR.menuBorder}`,
            padding: SPACE.md, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: SPACE.md });
          // wireExpandToggle closes on the next click anywhere in the
          // document — without this, that includes every click *inside*
          // this panel (it's a sibling of footer, not a descendant), so
          // scrolling the table or hovering a histogram bar would instantly
          // close it. Swallow clicks here; footer's own chevron and the
          // toggle button below remain the only ways to act on this panel.
          expanded.addEventListener('click', (e) => e.stopPropagation());
          const headerRow = ownerDocument.createElement('div');
          Object.assign(headerRow.style, { display: 'flex', justifyContent: 'flex-end' });
          headerRow.appendChild(buildToggleBtn(() => {
            if (contentMount) contentMount.replaceChildren(buildPanelContent());
          }));
          expanded.appendChild(headerRow);
          contentMount = ownerDocument.createElement('div');
          Object.assign(contentMount.style, { flex: '1', minHeight: '0', overflow: 'auto', display: 'flex', flexDirection: 'column' });
          contentMount.appendChild(buildPanelContent());
          expanded.appendChild(contentMount);
          canvasWrap.appendChild(expanded);
        } else if (expanded) {
          expanded.remove();
          expanded = null;
          contentMount = null;
        }
      });
      canvasWrap.appendChild(footer);
      refreshMaplessPanel = () => { if (contentMount && !showingTable) contentMount.replaceChildren(buildPanelContent()); };
    }
  }

  const {
    onHover,
    onClick,
    onSelect,
    onViewOptionsChange,
    showTooltip          = true,
    showToolbar          = true,
    showIdentity   = true,
    summaryPanel:        summaryPanelOpts,
    showHelpButton       = false,
    userGuideExtension,
    onExpand,
    showExpandButton     = true,
    zIndex,
    insights:            insightsOpts,
    warnings:            warningsOpts,
    viewOptions: initialViewOptions = {},
    ...drawOptions
  } = options;
  // On by default wherever there is a toolbar to carry it; a chromeless embed (`showToolbar: false`)
  // stays a plain map unless the host asks. `enabled: false` opts out.
  const insightsEnabled = insightsOpts?.enabled ?? showToolbar;

  // Map | Insights, straight after the identity and in the same place in both views. Present whenever
  // Insights is, with or without the toolbar: it is how a user finds Insights and how they leave it.
  let viewSwitch: ViewSwitch | null = null;
  let filterButtonEl: HTMLButtonElement | null = null;
  if (insightsEnabled) {
    viewSwitch = createViewSwitch(ownerDocument, 'Map', 'wafer', open => setInsightsOpen(open));
    viewSwitch.el.style.order = '12';
    if (showToolbar) fitViewSwitch(viewSwitch.el);
    // Alone (no toolbar), it takes the row's right edge itself.
    if (!showToolbar) viewSwitch.el.style.marginLeft = 'auto';
    chromeRowEl.appendChild(viewSwitch.el);
  }
  // Filter: the page filter's editor, last of the drawing controls (chromeRow.ts), in one place on the map, in the gallery
  // and in Insights alike. Its band appears above the map once a filter exists.
  if (insightsEnabled) {
    filterButtonEl = bandButton(ownerDocument, 'Filter…', 'wmapMapFilterOpen',
      'Show only the wafers and dies that meet conditions you set, on the maps, the gallery and every Insights tab',
      () => { void ensurePageFilter().then(ctl => ctl.openEditor(filterButtonEl ?? container, [filterSource()])); });
    filterButtonEl.style.order = '13';
    if (showToolbar) chromeButtonFrom(filterButtonEl, 'filter', 'Filter…');
    chromeRowEl.appendChild(filterButtonEl);
  }
  // Zoom bounds, relative to the fitted view.
  const minZoom = 0.4;
  const maxZoom = 20;

  // Pass bins come from the map itself — the ones `result.yield` was computed
  // with. A map not built by buildWaferMap states them as `passBins` on the map
  // object. There is deliberately no render option: a second place to set them
  // is how every surface ended up judging pass/fail by `[1]`.
  const passBins: number[] = [...requirePassBins(result, 'renderWaferMap')];

  // Warnings default to ON. The library knows the map may mislead; telling the
  // user is its job, not the caller's. Hosts with their own notification UI opt
  // out via `warnings: { display: false }` and read `onWarning` instead.
  const warningsDisplay = warningsOpts?.display ?? true;

  // Host-supplied overlay stacking (no-op when zIndex is undefined; safe high
  // default applies). Restored on destroy() via the returned disposer.
  const disposeOverlayZ = applyOverlayZ(zIndex);

  let currentStatsSummary = options.statsSummary;
  /** Whether the filter drops anything here: the precomputed yield, coverage and summary then describe dies not shown. */
  let filterNarrowing = false;
  /** The analysis of the dies the filter keeps, run again whenever the filter or the data changes; unset when none is shown. */
  let filteredSummary: StatsSummary | undefined;
  /** What the Summary panel, the findings and the warnings describe: the host's analysis, or while the filter narrows, its rerun over what is kept. */
  const statsNow = (): StatsSummary | undefined => (filterNarrowing ? filteredSummary : currentStatsSummary);

  // Collected once from every source the library has — geometry advisories on
  // the result AND analysis advisories on the summary. Recomputed whenever the
  // stats summary changes so the indicator, the panel banner and `onWarning`
  // can never drift apart.
  let currentWarnings: WaferWarning[] = [];
  let warningsNotified = false;
  // Set by rebuildView: whether bins on the map now on screen share a colour.
  // A property of the VIEW (plot mode, palette, bin population), not of the
  // result or the analysis, so it is carried here and joined in below.
  let binColorAdvisory: WaferWarning | null = null;
  // False until the toolbar's warning-button variables exist. rebuildView runs
  // once during setup, BEFORE they are declared, and calling
  // syncWarningButton then is a temporal-dead-zone ReferenceError that aborts
  // the whole mount — exactly on the lots with enough bins to share colours.
  // The toolbar syncs the button itself when it builds it.
  let warningUiReady = false;
  function refreshWarnings(): void {
    const next = collectWarnings({
      result, statsSummary: statsNow(),
      extra: binColorAdvisory ? [binColorAdvisory] : [] });
    const changed = next.length !== currentWarnings.length
      || next.some((w, i) => w.code !== currentWarnings[i]?.code || w.message !== currentWarnings[i]?.message);
    currentWarnings = next;
    // Always fire once on mount, even with an empty list, so a host can clear
    // its own display without having to special-case "never called".
    if (changed || !warningsNotified) {
      warningsNotified = true;
      warningsOpts?.onWarning?.(next);
    }
  }
  // Before anything that reads currentWarnings — the summary panel can mount
  // ahead of the toolbar when `summaryPanel.placement` is set.
  refreshWarnings();
  let currentResult = result;

  // ── Mutable state ──────────────────────────────────────────────────────────
  let wafer           = result.wafer;
  /** The dies as the host gave them; `currentDies` is what the page filter leaves of them, the dropped ones flagged. */
  let sourceDies      = result.dies;
  let currentDies     = result.dies;

  // ── Page filter ───────────────────────────────────────────────────────────
  // The same filter the gallery and Insights use (pageFilter.ts), loaded when first needed. Here it can only drop dies,
  // or this one wafer whole: a map draws what it drops dimmed, and the band says what the filter kept.
  let pageFilter: PageFilterController | null = null;
  let pageFilterLoad: Promise<PageFilterController> | null = null;
  let filterBand: ReturnType<PageFilterController['createBand']> | null = null;
  const filterSource = () => ({
    dies: sourceDies, wafer, label: hostLabel() ?? 'Wafer', identity: mapIdentity(), waferIndex: 0,
    passBins, testDefs, statsSummary: currentStatsSummary,
  });
  function deriveDies(): Die[] {
    const f = pageFilter?.get();
    filteredSummary = undefined;
    if (!pageFilter || !f || f.off) { filterNarrowing = false; return sourceDies; }
    const m = pageFilter.mark([filterSource()]);
    filterNarrowing = m.narrowing;
    const dies = m.items[0].dies;
    // The analysis is rerun over the dies kept, with the options the host's own ran with, so the findings, stats and
    // warnings all describe what is shown. Only where there was an analysis to begin with and the map is a built one.
    if (filterNarrowing && currentStatsSummary && isBuiltMap(currentResult)) {
      filteredSummary = analyseKept(dies, currentStatsSummary.analysisOptions);
    }
    return dies;
  }
  /** The analysis over the dies the filter keeps; undefined when it keeps none. */
  function analyseKept(dies: Die[], analysisOptions?: StatsSummary['analysisOptions']): StatsSummary | undefined {
    const kept = dies.filter(d => !d.filteredOut);
    if (kept.length === 0) return undefined;
    try {
      return analyzeWaferMap({
        ...(currentResult as WaferMapResult), dies: kept,
        yield: computeYield(dies, passBins, currentResult.yield?.yieldPercentGross != null ? 'denominator-only' : 'exclude'),
        dataCoverage: computeCoverage(kept),
      }, analysisOptions);
    } catch { return undefined; }
  }
  /** The report's analysis when the map was given no stats: made when a report is opened, as a gallery's is. */
  function analyseForReport(): StatsSummary | undefined {
    if (!isBuiltMap(currentResult)) return undefined;
    return filterNarrowing ? analyseKept(currentDies) : analyzeWaferMap(currentResult);
  }
  function refreshFilterBand(): void {
    if (!pageFilter || !filterBand) return;
    const sources = [filterSource()];
    filterBand.refresh(pageFilter.keep(sources).result, sources);
    filterBand.el.style.display = pageFilter.get() && !insightsOpen ? '' : 'none';
  }
  /** The filter changed (or just loaded): derive the dies again and redraw. */
  function applyPageFilter(): void {
    currentDies = deriveDies();
    refreshFilterBand();
    rebuildView();
    render();
    // The analysis was rerun over the dies kept (or the host's is back): findings, warnings, panel and button follow it.
    applyStatsSummary(currentStatsSummary);
  }
  /** Load the filter (once), starting from the host's: resolves with the controller Insights shares. */
  function ensurePageFilter(): Promise<PageFilterController> {
    pageFilterLoad ??= import('./pageFilter.js').then(({ createPageFilter }) => {
      const ctl = createPageFilter({
        doc: ownerDocument, initial: insightsOpts?.filter, onChange: insightsOpts?.onFilterChange,
        savedFilters: insightsOpts?.savedFilters, onSavedFiltersChange: insightsOpts?.onSavedFiltersChange,
        pickFiltersFile: insightsOpts?.onPickFiltersFile, onSaveText: options.onSaveText,  // the file is the reader's, not this lot's: no lot or wafer prefix
        attributes: options.attributes, getRingCount: () => requireRingCount(currentResult, 'renderWaferMap'),
      });
      pageFilter = ctl;
      filterBand = ctl.createBand(() => [filterSource()], { marginLeft: chromeInset, marginRight: chromeInset, marginBottom: SPACE.lg });
      outerFrame.insertBefore(filterBand.el, mapBox);
      ctl.subscribe(() => { if (!destroyed) applyPageFilter(); });
      if (ctl.get() && !destroyed) applyPageFilter();
      return ctl;
    });
    return pageFilterLoad;
  }
  // Selected die keys ("i,j") — key-based so references survive scene rebuilds.
  let selectedKeys    = new Set<string>();
  /** The die a table row asked to show (see `locateDie`); ringed until the next click or Esc. */
  let locatedKey: string | null = null;
  // Drilldown: a chart opened on the selected dies, or on the whole wafer.
  // Offered only when there is a chart to open (`drilldownOffered`) — with
  // none, right-click stays the browser's (or host's).
  // The reader's saved plots, one list for the Plot tab and for the drilldown menu.
  const plotStore = (insightsOpts as WithPlotStore | undefined)?.plotStore ?? plotStoreFor(insightsOpts);
  /** The reader's colour preferences, for the charts this map opens (Insights, My charts, a selection's plots). */
  const readerColors = (): ReaderColors => ({ dataColors: effectiveDataColors(viewOpts.dataColors, viewOpts.binColorScheme, viewOpts.valueColorScheme), reverseValueScheme: viewOpts.reverseValueScheme, greyscaleValues: viewOpts.greyscaleValues, onEditBinColor: options.onEditBinColor });
  const drilldownCtx: DrilldownContext = { plots: plotStore, getBinColors: () => currentView.binColors, getReaderColors: readerColors, attributes: options.attributes, onSaveImage: exportHooks.onSaveImage, onSaveText: exportHooks.onSaveText, onLocateDie: (die, _wi, tn) => locateDieOnTest(die, tn) };
  /** Read live: `testDefs` changes with `setData`. */
  const drilldownOffered = (): boolean => !isMapless;
  let closeDrilldownMenu: (() => void) | null = null;
  let btnDrilldown: HTMLButtonElement | null = null;
  /** Set by the ContextMenu key / Shift+F10, so the `contextmenu` event that
   *  follows is read as keyboard-opened: its coordinates are then not a
   *  pointer position and must not pick a die. */
  let keyboardMenuPending = false;
  /** A lazily-loaded menu resolving after teardown must not open. */
  let destroyed = false;
  // Data-derived state from the result — callers no longer pass these via viewOptions.
  let hbinDefs: BinDef[]    | undefined = result.hbinDefs;
  let sbinDefs: BinDef[]    | undefined = result.sbinDefs;
  let testDefs: TestDef[]   | undefined = result.testDefs;
  // The Plot mode button's name for the mode (wireModeButtonName); set once the toolbar is built, read by every rebuild.
  let modeButtonName: ModeButtonName | null = null;
  let metadataFields: MetadataFieldDef[] | undefined = result.metadataFields;
  let reticles: Reticle[]   | undefined = result.reticles?.length ? result.reticles : undefined;
  let reticleConfig: ReticleConfig | undefined = result.reticleConfig;
  // The data's own flip, NOT a view's axisFlip: axisFlip is data XOR interactive, and this
  // value is fed straight back into buildView as `dataAxisFlip` on every rebuild —
  // reading the XOR'd form would double-count any interactive flip already applied.
  let dataAxisFlip: { x: boolean; y: boolean } | undefined = result.dataAxisFlip;
  // Lot-stack context is the library's own derived truth — sourced from the result, never the
  // caller's viewOptions. Drives the stacked-mode availability and the map title's stack qualifier.
  // `?? false`: absent on a WaferMapDisplayItem that isn't a stacked card,
  // which is the common case for a gallery card.
  let resultIsLotStack: boolean        = result.isLotStack ?? false;
  let resultAggrMethod: string | undefined = result.aggrMethod;
  let resultLotSize:    number | undefined = result.lotSize;

  // ── Metadata header (opt-out) ────────────────────────────────────────────────
  // headerBar is mounted as a sibling of mapBox in outerFrame, above it in
  // flow (not gated by showToolbar) so basic wafer/lot identity is always
  // visible, including when the toolbar is hidden — this is the whole point
  // of the feature. As a real layout row rather than a corner overlay, it can
  // never be missed or collide with anything mapBox draws. setInsightsOpen
  // still hides it while Insights is open, purely because the Insights tab
  // already shows this wafer's metadata in its own strip, so showing it twice
  // would be redundant.

  let metadataBadge: IdentityHeaderController | null = null;
  let headerBar: HTMLDivElement | null = null;
  // Assigned by the toolbar build below, not here. Expand used to live in
  // headerBar, which forced that bar to mount for a wafer with no metadata at
  // all just to give the button a home. Expand is a VIEW control ("give this
  // more room"), not an identity one, so it belongs with the other view
  // controls; headerBar is now free to mount only when there is metadata to
  // show, which is the one job it was added for.
  let btnExpand: HTMLButtonElement | null = null;
  // Expand is shown when it is wanted AND the view controls are: a gallery card switches them off
  // (`setViewControlsVisible(false)`) because its own header carries the Expand button.
  let expandWanted = true;
  let viewControlsShown = true;
  /** Shows or hides Expand, and tidies the separators beside it: hiding it alone left two side by side. */
  function paintExpand(): void {
    if (!btnExpand) return;
    btnExpand.style.display = expandWanted && viewControlsShown ? 'flex' : 'none';
    syncSceneSeparators?.();
  }
  function setExpandShown(shown: boolean): void {
    expandWanted = shown;
    paintExpand();
  }
  if (showIdentity) {
    metadataBadge = createIdentityHeader(
      collapsedLabel(wafer.metadata ?? {}, lotStackBadgeContext()) ?? '',
      wafer.metadata,
      { lotStack: lotStackBadgeContext(), ownerDocument, attributes: options.attributes },
    );
    // metaPanel overlays the top of the canvas area (not headerBar, which
    // stays fixed height) — same contract renderWaferGallery's card headers
    // use, and canvasWrap is already `position: relative`.
    mapColEl.appendChild(metadataBadge.metaPanel);
    // Explicitly `visible`, overriding the `visibility: hidden` setInsightsOpen
    // puts on canvasWrap. The identity row that opens this panel stays up in
    // BOTH views, so its details must open in both too — inheriting the hidden
    // state made the chevron toggle nothing while Insights was showing. The
    // panel's own open/closed state is `display`, so this never shows it early.
    metadataBadge.metaPanel.style.visibility = 'visible';
    if (!metadataBadge.isEmpty()) {
      headerBar = buildHeaderBar(metadataBadge.wrap);
      // First in the row — the toolbar is appended after it and pins itself
      // right, so order here is header then toolbar.
      chromeRowEl.insertBefore(headerBar, chromeRowEl.firstChild);
      syncChromeRowVisibility();
    }
  }
  // Identity only — a line of text above the map, not a card header. It carries
  // no controls and draws no bottom rule: a single map is not a gallery card,
  // and the borrowed card chrome was what made it read as one. The gallery's
  // card header has a rule because it separates a header from a card body
  // inside a bordered tile; there is no tile here to divide.
  function buildHeaderBar(identityWrap: HTMLDivElement): HTMLDivElement {
    const bar = ownerDocument.createElement('div');
    Object.assign(bar.style, {
      // Symmetric vertical padding. It was 8px top against 6px bottom, a
      // leftover from when this was a standalone header row rather than one
      // half of a row shared with the toolbar — the asymmetry pushed the
      // identity off the toolbar's midline beside it.
      display: 'flex', alignItems: 'center', padding: `${SPACE.sm} ${SPACE.lg}`,
      // Yields width to the toolbar beside it. This carried `flexShrink: '0'`
      // from when it was a full-width row in a COLUMN, where that meant "keep
      // your height"; as a row item it meant "never give up width", and the two
      // together overran their row — in a 700px expand modal a 261px identity
      // and a 472px toolbar came to 733px, so the toolbar overflowed 39px past
      // the modal's edge and was clipped, losing the Help button off-screen and
      // shifting every control beside it. The identity is the half that should
      // give: it already truncates (ellipsis, and the inline fields collapse to
      // the chevron), whereas a clipped toolbar silently loses controls.
      // Not growing: the spacer after Map | Insights takes the free width, so the switch sits right after the name.
      // The identity re-judges its metadata line whenever the row is fitted (`refitIdentity`).
      flex: showToolbar ? '0 1 auto' : '1 1 auto', minWidth: '0', overflow: 'hidden', order: '0',
      ...(showToolbar ? { padding: `0 ${SPACE.xs}` } : {}),
      gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
    Object.assign(identityWrap.style, { flex: '1', minWidth: '0' });
    bar.appendChild(identityWrap);
    return bar;
  }
  function lotStackBadgeContext(): { lotSize: number; aggrMethod?: string } | undefined {
    return resultIsLotStack ? { lotSize: resultLotSize ?? 1, aggrMethod: resultAggrMethod } : undefined;
  }
  function refreshMetadataBadge(): void {
    if (!metadataBadge) return;
    metadataBadge.update(collapsedLabel(wafer.metadata ?? {}, lotStackBadgeContext()) ?? '', wafer.metadata, lotStackBadgeContext());
    const inDom = headerBar?.isConnected ?? false;
    const shouldMount = !metadataBadge.isEmpty();
    if (!shouldMount && inDom) { headerBar!.remove(); headerBar = null; }
    else if (shouldMount && !inDom) {
      headerBar = buildHeaderBar(metadataBadge.wrap);
      // A `setResult` that introduces metadata remounts the bar; it is shown.
      headerBar.style.display = '';
      // Before the toolbar, not appended — a remount after `setResult` would
      // otherwise land the identity to the RIGHT of the toolbar.
      chromeRowEl.insertBefore(headerBar, chromeRowEl.firstChild);
      syncChromeRowVisibility();
    }
  }

  const hasDefinedBinColors = [...(hbinDefs ?? []), ...(sbinDefs ?? [])].some(d => d.color);

  let viewOpts: CardViewOptions = {
    plotMode:               defaultBinMode([result.dies]),
    showDieLabels:               false,
    showRingBoundaries:     false,
    showQuadrantBoundaries: false,
    showReticle:            false,
    showXYIndicator:        false,
    compact:                false,
    rotation:               0,
    flipX:                  false,
    flipY:                  false,
    legendPosition:         'default',
    ...initialViewOptions };

  // ── Insights tab (opt-in) ────────────────────────────────────────────────────
  // Same shared chart suite `renderWaferGallery`'s own `insights` shows for a
  // whole lot (`insightsTab.ts`), given a single-item population — no "Group
  // by" ever appears (nothing is splittable with one item), and there is no
  // click-to-open-wafer (the only wafer is already the one on screen).
  let insightsTab: InsightsTabHandle | null = null;
  let insightsOpen = false;
  // The step the chrome row was at when Insights opened, held while it is open so the buttons keep the width they had (see `ChromeFitOptions.hold`).
  let chromeHeldStep: number | null = null;
  let chromeStepNow: () => number = () => 0;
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
      // The charts' axis settings are preferences: start from them, and report a reader's change
      // without redrawing the map (nothing on it depends on them).
      initialAxisPrefs: axisPrefsFromOptions(viewOpts),
      onAxisPrefsChange: (prefs) => {
        viewOpts = { ...viewOpts, ...optionsFromAxisPrefs(prefs) };
        const changed = [...CHART_PREF_KEYS] as (keyof WaferViewOptions)[];
        onViewOptionsChange?.(viewOpts, changed, classifyChanged(changed));
      },
      attributes: options.attributes,
      getItems: () => [{
        wafer, dies: sourceDies, hbinDefs, sbinDefs, testDefs,
        // The host's own label, raw — Insights derives its display label and
        // the identity from it. A display label here ("Wafer 1 (no ID)")
        // would reach chart titles as though it were an ID.
        label: hostLabel(),
        passBins,
        // The item stands for this map wherever Insights draws a map of its own from it (the PAT verdict maps), so it
        // carries the map's ring count as a built result does.
        ringCount: requireRingCount(currentResult, 'renderWaferMap'),
        statsSummary: currentStatsSummary }],
      getSynthesisSummary: () => statsNow(),
      analysis: {
        possible: () => isBuiltMap(currentResult),
        pending: () => analysingTestValues,
        all: () => analyseWafer(),
      },
      getBinColors: () => currentView.binColors,
      getReaderColors: readerColors,
      getRingCount: () => requireRingCount(currentResult, 'renderWaferMap'),
      onSaveImage: exportHooks.onSaveImage,
      onSaveText: exportHooks.onSaveText,
      defaultView: insightsOpts?.defaultView,
      plotStore, onPickPlotsFile: insightsOpts?.onPickPlotsFile, report: insightsOpts?.report,
      // A Worth a look card's Show on map: back to the map, showing the item as its row in the panel does, with the panel
      // open so the row is seen beside it.
      showPatMap: () => {
        setInsightsOpen(false);
        panelView.forget();
        applyOpts({ plotMode: 'metadata', activeTest: undefined, activeMetadataKey: PAT_MODE_KEY, passFailDisplay: 'off' });
      },
      showOnMap: (target) => {
        setInsightsOpen(false);
        if (target.kind === 'test') showTestOnMap(target.testNumber);
        else if (target.kind === 'finding') {
          const finding = statsNow()?.findings.find(f => f.id === target.id);
          if (finding) showFindingOnMap(finding);
        }
        if (statsNow()) setSummaryPanelOpen(true);
      },
      // Both of these are FALLBACKS, passed only when the toolbar cannot carry
      // them. The toolbar now stays visible while Insights is open, so its own
      // toggle and Help are permanently reachable in a fixed corner; passing
      // these unconditionally put a second way back and a second Help in the
      // tab row, which is the duplication that hiding the toolbar was meant to
      // avoid in the first place. A host with no toolbar (or a `view-only` one)
      // has no other way out of Insights, so it still gets the back tab.
      // The frame's own identity header stays visible in Insights, so the tab
      // rendering its own strip would show this wafer's metadata twice, one
      // above the other. Same contract renderWaferGallery uses.
      showMetadataStrip: false,
      // Same inset the chrome row above uses, so the tab bar and the identity
      // start on one column. The gallery passes its own (larger) region gutter.
      contentInset: chromeInset,
      // Only when Help is WANTED but the toolbar cannot show it. The condition
      // was inverted: with `showHelpButton: false` it passed the guide through,
      // so a host that had deliberately switched Help off got one anyway the
      // moment Insights opened — the option silently reversed itself.
      onOpenGuide: (showHelpButton && !showToolbar) ? () => openGuideWindow() : undefined,
      // No openWafer — this map already IS the only wafer there is to open, so
      // a click-to-open would put a second map of the same wafer in a modal.
      // But a boxplot leaf click carries the selected TEST as well, and that
      // half is worth just as much here: show it on the map that is already
      // behind the tab, and leave Insights. Without this the click was inert
      // (correctly hiding its own affordances, so it read as a broken feature
      // to anyone arriving from a gallery, where the same box is clickable).
      // The round trip keeps its context: the tab is hidden, never destroyed,
      // and its sub-tab/group/test selection live above the rebuild, so the
      // Insights button lands back on this same boxplot for this same test.
      focusTest: (testNumber) => {
        applyOpts({ plotMode: 'value', activeTest: testNumber, highlightBin: undefined });
        setInsightsOpen(false);
      },
      // A die row in a table: back to the map, on the test whose column was clicked, with that die ringed.
      locateDie: (die, _waferIndex, testNumber) => { setInsightsOpen(false); locateDieOnTest(die, testNumber); },
      ownerDocument });
    // Positioned sibling of canvasWrap covering the same area, `z-index: auto`.
    // That does NOT put it above canvasWrap's own z-indexed overlays (mapless
    // summary, unpositioned-dies footer, metaPanel) — setInsightsOpen hides
    // canvasWrap outright for that reason. Needs an opaque background since
    // the insights grid has gaps between cards that would otherwise let the
    // map area show through.
    // overflowY:auto lives HERE, not on insightsTab.el itself — this
    // wrapper has a genuinely definite height (inset:0 against
    // `mapBox`), so it's the right
    // place to bound/scroll long content; insightsTab.el's own root stays
    // auto-height so it also works correctly for hosts
    // (renderWaferGallery.ts) that mount it as a plain block child with no
    // such bound, where forcing an internal scroll region would just clip
    // content at an arbitrary floor height instead of letting the page grow
    // to show it.
    Object.assign(insightsTab.el.style, {
      // The MAP AREA's background, not the panel surface. It has to be opaque —
      // this covers the canvas — but `panelBg` resolves white in the default
      // theme against the canvas's light slate, so opening Insights changed the
      // page's whole background colour. `canvasBg` is the same value the canvas
      // itself paints, so the two views now sit on one ground and only their
      // content changes. It also matches renderWaferGallery, whose Insights
      // root is transparent over the same background.
      position: 'absolute', inset: '0', background: CLR.canvasBg, overflowY: 'auto',
      // No top reservation. This used to hold a 38px band so the floating
      // toolbar — an absolutely-positioned sibling on the same mapBox corner —
      // would not render over the tab's own content. The toolbar is now a row
      // above mapBox and overlaps nothing, exactly as the gallery's has always
      // been, so it needs the same reservation the gallery needed: none.
      paddingTop: '0' } as Partial<CSSStyleDeclaration>);
      // This element is itself the scroller and the identity header sits outside it, so the tab bar sticks at its top edge. Pinned to 0 so a
      // `--wmap-sticky-top` inherited from a gallery sharing the container cannot push the bar down.
      insightsTab.el.style.setProperty('--wmap-sticky-top', '0px');
      // Hidden on arrival: the tab is only ever built because someone is
      // opening it, and setInsightsOpen reveals it once the load resolves.
      insightsTab.el.style.display = 'none';
      mapBox.appendChild(insightsTab.el);
      return insightsTab;
    });
    return insightsLoad;
  }

  /** Scroll offset of the Insights view as the user last left it — see setInsightsOpen. */
  let insightsScrollTop = 0;
  /** Gestures that mean the reader is scrolling this view themselves. */
  const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

  /**
   * Put the Insights view back where the user left it after a rebuild.
   *
   * Not a single assignment. The cards size themselves from their own measured
   * content (growCardToFitContent, driven by a ResizeObserver) over the frames
   * FOLLOWING the rebuild, so the container is shorter than its final height at
   * first and the browser clamps the restore to what fits at that instant —
   * measured at 212px of a requested 300px — and the layout pass can then reset
   * it to 0 again. So it re-applies over a short window.
   *
   * The retries stop the moment the user touches the view, and that is detected
   * from their INPUT (wheel, touch, pointer, keys), not from the scroll position
   * moving. Position is not evidence of intent here: the browser's own clamping
   * and the post-rebuild reset both move it, which is why an earlier version that
   * read any change as "the user has taken over" gave up on its own first clamped
   * write and never restored anything. Reading only a position PAST the target as
   * a takeover then fixed that and broke the opposite case — scrolling UP inside
   * the window was snapped back three or four times.
   */
  function restoreInsightsScroll(el: HTMLElement, target: number): void {
    if (target <= 0) return;
    let userTookOver = false;
    const timers: number[] = [];
    const stop = () => {
      userTookOver = true;
      for (const t of timers) ownerWindow.clearTimeout(t);
      timers.length = 0;
      for (const ev of USER_SCROLL_EVENTS) el.removeEventListener(ev, stop);
    };
    const attempt = (): boolean => {
      if (userTookOver || !insightsOpen) return true;
      el.scrollTop = target;
      return el.scrollTop >= target;
    };
    if (attempt()) return;
    // Passive: these only observe, and a non-passive wheel listener on a scroll
    // container is a scroll-performance footgun.
    for (const ev of USER_SCROLL_EVENTS) el.addEventListener(ev, stop, { passive: true, once: true });
    for (const delay of [0, 50, 150, 300, 600]) {
      timers.push(ownerWindow.setTimeout(() => { attempt(); }, delay) as unknown as number);
    }
    // Whatever happens, stop listening once the window is over.
    timers.push(ownerWindow.setTimeout(() => {
      for (const ev of USER_SCROLL_EVENTS) el.removeEventListener(ev, stop);
    }, 700) as unknown as number);
  }

  /**
   * The docked Summary panel is hidden while Insights is open, for the same reason
   * canvasWrap is: it is canvasWrap's sibling, not its child, so the rule above does
   * not reach it, and its sticky title row (`z-index: 1`) would paint over the chart
   * suite while the rest of the panel sat beneath it. Called again wherever a panel
   * is created, since one can mount while Insights is already open.
   */
  function syncPanelsBehindInsights(): void {
    for (const p of [summaryPanelEl, autoSummaryPanelEl]) {
      if (p) p.style.visibility = insightsOpen ? 'hidden' : '';
    }
  }

  function setInsightsOpen(open: boolean): void {
    if (!insightsEnabled) return;
    const wasOpen = insightsOpen;
    insightsOpen = open;
    viewSwitch?.setInsightsOpen(open);
    // Insights states the filter in its own band; the Filter button stays where it is.
    if (filterBand) filterBand.el.style.display = pageFilter?.get() && !open ? '' : 'none';
    // Chrome first, and synchronously: every toggle below acts on toolbar
    // elements that already exist, so the view responds to the click even
    // while the chart suite is still being fetched. Only revealing the tab
    // itself has to wait.
    // Remember where the user was before hiding: reopening runs `tab.render()`,
    // which empties the body, and an emptied scroll container resets to 0 — so
    // every close/reopen silently threw them back to the top of the chart page.
    //
    // Only on a real open → closed TRANSITION. `setInsightsOpen(false)` is public
    // and idempotent, so a host calling it while already closed would otherwise
    // read `scrollTop` off a `display: none` element — 0 — and wipe the position
    // it is meant to be preserving.
    if (insightsTab && !open && wasOpen) insightsScrollTop = insightsTab.el.scrollTop;
    if (insightsTab) insightsTab.el.style.display = open ? 'flex' : 'none';
    // Insights REPLACES the map view, so the map view is hidden — not merely
    // painted over. canvasWrap is `position: relative` with no z-index, so it
    // forms no stacking context: every explicit z-index inside it (the mapless
    // summary overlay, the unpositioned-dies footer and its expanded panel, the
    // identity metaPanel) competes directly with insightsTab.el, which is
    // `z-index: auto`, and wins. A coordinate-less wafer's "No die position
    // data" panel therefore sat on top of the chart suite (tsmap,
    // NO-WAFER-ALL-COORDLESS-01.csv). One rule for the whole subtree rather than
    // a z-index fix per overlay, which is how each of these got missed in turn.
    // `visibility`, not `display`: the canvas keeps its measured size, so
    // closing Insights triggers no resize/redraw, and hidden controls leave the
    // tab order and the accessibility tree.
    canvasWrap.style.visibility = open ? 'hidden' : '';
    syncPanelsBehindInsights();
    // Map-specific toolbar controls (zoom/pan/select, mode/palette/overlays/etc.)
    // have no effect on the chart suite — hide them as a group while it's open.
    // Summary is hidden too (refreshSummaryButton checks insightsOpen) since
    // its panel sits behind the Insights overlay with no visible effect.
    // Expand/Insights/Help live in sceneControlsEl (unwrapped, not part of this
    // group) and all three stay reachable while Insights is open — the band
    // itself stays, in space the Insights view was already reserving for it.
    // isMapless: this group (download/zoom/pan/select) has nothing to act on
    // with no map drawn — stays hidden regardless of Insights state.
    chromeHeldStep = open ? chromeStepNow() : null;
    if (mapToolsEl) mapToolsEl.style.display = (open || isMapless) ? 'none' : 'flex';
    if (mapViewControlsEl) mapViewControlsEl.style.display = open ? 'none' : 'flex';
    if (btnView) btnView.style.display = (open || isMapless) ? 'none' : 'flex';
    if (!open) modeButtonName?.refit();
    // Expand stays available in Insights. It is a view-level control — "give
    // this more room" — and the chart suite is the view that most wants it,
    // since the charts on a page interact and reading them side by side in a
    // small frame is the case the modal exists for. It was hidden here only
    // because the old reparent target could not carry the Insights view; that
    // is fixed in openExpandModal (it moves mapBox, which owns both views).
    // …but not while the expand modal is already open. Toggling views inside it
    // ran this and put Expand back, offering to expand a view that is already
    // expanded — and, because it reappeared only in one of the two views, it
    // shifted the Insights toggle beside it along the bar on every switch.
    setExpandShown(!modalHandle);
    // The toolbar STAYS. It lives in the chrome row above the map, which does
    // not belong to either view, so leaving it up costs no height at all and
    // fixes the real complaint: the way back out of Insights stopped moving
    // between the
    // toolbar's right edge and a tab at the left of the chart suite.
    if (toolbar) toolbar.style.display = 'flex';
    // The header STAYS while Insights is open, and it is load-bearing that it
    // does. It is an in-flow sibling ABOVE mapBox, and the toolbar is absolutely
    // positioned INSIDE mapBox — so hiding the header let mapBox rise by the
    // header's height and carried the toolbar up with it, out of the map and
    // into the reserved band at the top of the Insights view. The toggle
    // therefore jumped a row on every switch and landed in an otherwise empty
    // full-width strip, which is exactly the "the control moves" complaint that
    // keeping the toolbar visible was meant to fix.
    //
    // Keeping it also fixes the second half of that complaint: this wafer's
    // identity now sits in one place in both views instead of moving from a
    // header row to the chart suite's own strip. That strip is switched off for
    // this host (`showMetadataStrip: false`) so the two never both render —
    // the same arrangement renderWaferGallery already uses, for the same
    // reason: the frame owns identity, so the tab must not repeat it.
    if (headerBar) headerBar.style.display = '';
    syncChromeRowVisibility();
    syncSceneSeparators?.();
    // metaPanel is a separate sibling in canvasWrap with its own explicit
    // Z_ABOVE z-index (see its mount comment above) — it paints above
    // insightsTab.el (auto z-index) regardless of DOM order, so an expanded
    // panel must be force-collapsed here or it floats over the chart suite
    // when Insights is opened without collapsing it first.
    if (metadataBadge && open) metadataBadge.collapse();
    refreshSummaryButton();
    if (!open) return;
    void ensureInsightsTab().then(tab => {
      // `insightsOpen` is re-read rather than captured: the user can toggle
      // back to the map while the chunk is still downloading, and revealing
      // the tab then would override a decision they already made.
      if (!tab || !insightsOpen) return;
      tab.el.style.display = 'flex';
      tab.render();
      // After render(), not before: the content it just rebuilt is what gives
      // the container a scrollable height to restore into.
      restoreInsightsScroll(tab.el, insightsScrollTop);
    });
  }

  // Analysis-first mount: see InsightsOptions.defaultOpen. Deferred to a
  // microtask so the rest of this render finishes first — setInsightsOpen
  // touches chrome that is still being constructed above.
  if (insightsEnabled && insightsOpts?.defaultOpen) queueMicrotask(() => setInsightsOpen(true));

  let currentView:   View;
  /** Die key → index into `currentView.dies`, for the selection overlay. Built
   *  on first use after each rebuild: a key per die is real work on a large
   *  gallery, and nothing needs it until dies are selected. */
  let dieKeyIndex:    Map<string, number> | undefined;
  let fittedViewport: ViewportTransform | null = null;
  let viewport:       ViewportTransform | null = null;
  let binLegendRows:  BinLegendRow[] = [];

  /** Bin legend row currently under the pointer — canvas-drawn, so hover is a
   *  redraw rather than a CSS state. `undefined` when the pointer is off the
   *  legend. */
  let hoveredLegendBin: number | string | undefined;
  function setHoveredLegendBin(bin: number | string | undefined): void {
    if (hoveredLegendBin === bin) return;
    hoveredLegendBin = bin;
    render();
  }
  let legendBoxRect:  { x: number; y: number; w: number; h: number } | null = null;
  let legendOffset = drawOptions.legendOffset ?? { x: 0, y: 0 };
  let draggingLegend = false;
  let legendDragPending = false;  // pointerdown inside legend box, not yet confirmed as drag
  let legendDragStart = { x: 0, y: 0 };
  let legendOffsetStart = { x: 0, y: 0 };
  let isPanning       = false;
  let isBoxSelecting  = false;
  // Interaction mode: 'pan' | 'zoom' | 'select'
  // 'pan'    — drag pans; plain scroll pans; Ctrl+scroll zooms
  // 'zoom'   — drag draws a zoom-box; plain scroll pans; Ctrl+scroll zooms
  // 'select' — drag draws a selection box (the default; Space+drag still pans)
  let interactMode: 'pan' | 'zoom' | 'select' = 'select';
  let panStart        = { x: 0, y: 0 };
  let panOrigin       = { x: 0, y: 0 };
  let boxStart        = { x: 0, y: 0 };
  let boxEnd          = { x: 0, y: 0 };
  let spaceHeld       = false;
  let spacePanActive  = false;

  /** The fields the map names and colours metadata by: the host's, and the PAT verdict while that mode is on. */
  const drawnMetadataFields = (): MetadataFieldDef[] | undefined => (isPatMode(viewOpts) ? withPatField(metadataFields) : metadataFields);

  // ── View rebuild ──────────────────────────────────────────────────────────
  /** Whether the map is drawn on a dark ground: the gallery's shared theme, else the one its own container resolves. */
  function mapIsDark(): boolean {
    return isDarkCanvas((options.canvasTheme?.() ?? resolveCanvasTheme(container)).background);
  }

  function rebuildView(): void {
    const so = viewOpts;
    const drawColors = effectiveDataColors(so.dataColors, so.binColorScheme, so.valueColorScheme);
    setDataColorVars(container, drawColors, mapIsDark());
    // The canvas draw list only ever shows positioned dies — an unpositioned
    // die is never placed on the map, only surfaced via the die-list.
    // The PAT verdict mode draws copies of the dies carrying their verdict, judged over the dies the filter keeps.
    const patMode = isPatMode(so);
    const shownDies = patMode ? withPatVerdicts(currentDies, testDefs, passBins) : currentDies;
    const positioned = shownDies.filter(isPositionedDie);
    currentView = buildView(wafer, positioned, {
      compact:                viewOpts.compact ? (viewOpts.compactMap ?? buildCompactMap(positioned)) : undefined,
      plotMode:               so.plotMode,
      dataColors:             drawColors,
      signedValues:           so.signedValues,
      darkTheme:              mapIsDark(),
      reverseValueScheme:     so.reverseValueScheme,
      greyscaleValues:        so.greyscaleValues,
      useDefinedBinColors:    so.useDefinedBinColors,
      // Resolved over EVERY die, positioned or not — the draw list below gets
      // only positioned dies, but the mapless footer and the Insights charts
      // show the rest, and they must colour a bin exactly as the map does. A
      // gallery supplies its gallery-wide assignment instead.
      binColors: so.binColors ?? resolveBinColors(currentDies, {
        passBins, dataColors: drawColors, hbinDefs, sbinDefs,
        useDefinedBinColors: so.useDefinedBinColors }),
      // Sets ViewRect.binFail and picks pass vs fail colours against the
      // caller's own pass/fail definition, so neither can disagree with the
      // yield figure beside it.
      passBins,
      showDieLabels:               so.showDieLabels,
      showRingBoundaries:     so.showRingBoundaries,
      showQuadrantBoundaries: so.showQuadrantBoundaries,
      showReticle:            so.showReticle,
      showXYIndicator:        so.showXYIndicator,
      reticles,
      ringCount:              requireRingCount(currentResult, 'renderWaferMap'),
      highlightBin:           so.highlightBin,
      highlightMetadataValue: so.highlightMetadataValue,
      activeTest:              so.activeTest,
      activeMetadataKey:       so.activeMetadataKey,
      testDefs,
      valueRange:             so.valueRange,
      metadataValueOrder:     so.metadataValueOrder,
      logScale:               so.logScale,
      isLotStack:             resultIsLotStack,
      aggregationMethod:      resultAggrMethod ?? so.aggregationMethod,
      lotSize:                resultLotSize ?? so.lotSize,
      dataAxisFlip,
      colorbarRangeMode:      so.colorbarRangeMode,
      passFailDisplay:        so.passFailDisplay,
      fallbackFormat:         so.fallbackFormat,
      interactiveTransform: {
        rotation: so.rotation ?? 0,
        flipX:    so.flipX   ?? false,
        flipY:    so.flipY   ?? false } } satisfies ViewOptions, { hbinDefs, sbinDefs, metadataFields: drawnMetadataFields() });
    dieKeyIndex = undefined;
    // Only for colours this map resolved itself. Supplied colours belong to a
    // wider population (a gallery), whose owner states the advisory once —
    // repeating it on every card would bury it, and name bins a card lacks.
    const nextBinWarning = so.binColors ? null : binColorWarning(currentView.binColors, currentView.plotMode);
    if (nextBinWarning?.message !== binColorAdvisory?.message) {
      binColorAdvisory = nextBinWarning;
      refreshWarnings();
      if (warningUiReady) syncWarningButton();
    }
    syncModeButtonName();
  }
  /** The Plot mode button names what the map is now coloured by (see wireModeButtonName). */
  function syncModeButtonName(): void {
    modeButtonName?.update(plotModeName(viewOpts, testDefs, drawnMetadataFields()));
  }

  rebuildView();

  /** Whether the axis labels are showing: the explicit choice, else the host's, else whether the map is zoomed. */
  function effectiveShowAxes(): boolean {
    return viewOpts.showAxes ?? drawOptions.showAxes ?? (viewport !== null);
  }

  /** Whether the compact layout applies: a repeating multi-project layout, or one repeating at the reticle size the host supplied. */
  function compactOffered(): boolean {
    return compactLayoutOffered(currentDies, [reticleConfig]);
  }

  // ── Summary panel ──────────────────────────────────────────────────────────
  let summaryPanelEl: HTMLDivElement | null = null;
  let summaryPanelWrapper: HTMLDivElement | null = null;
  let summaryActiveFindingId: string | null = null;
  // The test a "What stands out" row is showing (its values, its failing dies selected), or null.
  // Released with the active finding: it describes the map the same way.
  let summaryActiveTest: number | null = null;
  // The panel row (a region, a functional test) whose dies the map shows, by its key, or null. A bin row holds no state
  // of its own: it is marked while the legend filter holds its bin.
  let summaryActiveSelection: string | null = null;
  // The plot mode and test in use before a panel row first changed them, put back when that row is
  // clicked again. Dropped when the user changes the view themselves.
  const panelView = savedView<Pick<CardViewOptions, 'plotMode' | 'activeTest'>>(
    () => ({ plotMode: viewOpts.plotMode, activeTest: viewOpts.activeTest }),
    () => summaryRowActive() || viewOpts.highlightBin !== undefined);
  /** Whether a finding, a test or a die row of the panel is the one the map shows. */
  const summaryRowActive = (): boolean =>
    summaryActiveFindingId !== null || summaryActiveTest !== null || summaryActiveSelection !== null;
  function forgetSummaryRow(): void {
    summaryActiveFindingId = null;
    summaryActiveTest = null;
    summaryActiveSelection = null;
  }
  function restoreViewBeforeFinding(): void {
    applyOpts({ ...(panelView.take() ?? {}), highlightBin: undefined });
  }
  // Host-supplied row at the top of the Findings section. Set at render time
  // via `options.findingsNotice` and replaceable through the controller, since
  // what it says (and whether it is needed) changes once the host runs the
  // analysis it is offering.
  /** Show `summary` everywhere the map shows its analysis: warnings, the Summary panel (mounting it if late). */
  function applyStatsSummary(summary: StatsSummary | undefined): void {
    const changed = summary !== currentStatsSummary;
    currentStatsSummary = summary;
    // A new analysis while the filter narrows: the one shown is rerun over the dies kept.
    if (changed && filterNarrowing) { currentDies = deriveDies(); rebuildView(); render(); }
    // Analysis raises its own advisories (an option correction, say), so a
    // summary arriving late can introduce warnings that were not present when
    // the toolbar was built. Rebuild it rather than leaving them unreachable.
    refreshWarnings();
    syncWarningButton();
    if (summaryPanelEl) {
      renderSummaryPanel();
    } else if (autoSummaryPanelEl) {
      renderAutoSummaryPanel();
    } else if (summary && !summaryPanelOpts?.placement) {
      // Late-mount: statsSummary provided after initial render with no placement option.
      const openOnMount = summaryPanelOpts?.defaultOpen ?? !showToolbar;
      autoSummaryPanelEl = createSummaryPanelEl('right', chromeInset, ownerDocument, onFindingMenu);
      autoSummaryPanelEl.style.display = openOnMount ? 'block' : 'none';
      const parent = mapColEl.parentElement;
      const next = mapColEl.nextSibling;
      autoSummaryPanelWrapper = wrapWithSummaryPanel(mapColEl, autoSummaryPanelEl, 'right');
      parent?.insertBefore(autoSummaryPanelWrapper, next);
      renderAutoSummaryPanel();
      syncPanelsBehindInsights();
    }
    refreshSummaryButton();
  }

  /** Re-render whichever Summary panel this map owns. */
  function refreshSummaryPanels(): void {
    if (summaryPanelEl) renderSummaryPanel();
    else if (autoSummaryPanelEl) renderAutoSummaryPanel();
  }

  let hostFindingsNotice: FindingsNotice | undefined = options.findingsNotice;
  // The Findings section's own offer of a test-value analysis that did not run
  // (`testValueNotice`). A notice the host still passes (deprecated) takes its place.
  let analysingTestValues = false;
  // Only a built map can be analysed again; a hand-built one gets no offer.
  const findingsNotice = (): FindingsNotice | undefined => hostFindingsNotice
    ?? (options.testValueOffer ? options.testValueOffer() : undefined)
    ?? (!options.testValueOffer && isBuiltMap(currentResult) ? testValueNotice(statsNow()?.stats.testValueAnalysis, 1, analysingTestValues, analyseTestValues) : undefined);
  function analyseTestValues(): void {
    if (currentStatsSummary) analyseWafer().catch(reportAnalysisFailure);
  }
  /**
   * Analyses the wafer and shows the result everywhere: for the skipped test values, or for a map given no stats.
   * The reader asked, so test values are read whatever the size.
   */
  function analyseWafer(): Promise<void> {
    const summary = currentStatsSummary;
    const built = currentResult;
    if (analysingTestValues || !isBuiltMap(built)) return Promise.resolve();
    analysingTestValues = true;
    refreshSummaryPanels();
    // Two frames, so the message that it is analysing is painted before the work blocks,
    // or a short timer, whichever comes first: a hidden or covered window runs no
    // frames, and the work must not wait for it to be shown again.
    const frame = ownerDocument.defaultView?.requestAnimationFrame?.bind(ownerDocument.defaultView)
      ?? ((cb: () => void) => setTimeout(cb, 16));
    return new Promise<void>(resolve => { frame(() => frame(() => resolve())); setTimeout(resolve, 120); }).then(() => {
      if (destroyed) return;
      let next: StatsSummary;
      try {
        next = analyzeWaferMap(built, { ...summary?.analysisOptions, enableTestValueAnalysis: true });
      } catch (err) {
        // A failed run puts the offer back, so it can be tried again.
        analysingTestValues = false;
        refreshSummaryPanels();
        throw err;
      }
      analysingTestValues = false;
      // The host replaced the data or its summary while this ran: the result describes neither.
      if (currentResult !== built || currentStatsSummary !== summary) { refreshSummaryPanels(); return; }
      applyStatsSummary(next);
      options.onStatsSummaryChange?.(next);
    });
  }
  // Auto-mounted panel: created when statsSummary is provided but no explicit summaryPanel option.
  let autoSummaryPanelEl: HTMLDivElement | null = null;
  let autoSummaryPanelWrapper: HTMLDivElement | null = null;

  function applyFindingHighlightFromPanel(finding: StatsFinding): void {
    const { kind, index } = finding.variable;
    if (kind === 'test') {
      applyOpts({ plotMode: 'value', activeTest: index ?? 0, highlightBin: undefined });
    } else {
      const hasHardBins = currentDies.some(d => d.hbin != null);
      applyOpts({ plotMode: findingPlotMode(finding, viewOpts.plotMode, hasHardBins), highlightBin: findingBin(finding, passBins, hasHardBins) });
    }

    const h = finding.highlight;
    if (h.kind === 'bin' || h.kind === 'region' || h.kind === 'dies') selectionFromKeys(h.dieKeys);
  }

  // One in-flight staged render per panel element, cancelled before the next
  // starts and on destroy. A staged render that keeps appending to a panel a
  // newer render has already cleared is the failure this guards against; the
  // gallery's lot panel is wired the same way. At most two entries — the two
  // panel elements this controller owns — so the map never grows.
  const panelRuns = new Map<HTMLDivElement, ChunkedRun>();

  // A hidden panel is not rendered, only marked out of date, and is rendered when
  // it is opened (`setSummaryPanelOpen`). Every gallery card carries a hidden
  // panel, and rendering all of them — per-test statistics pooled over each
  // wafer's dies, again on every plot-mode change — was most of the gallery's
  // mount time on a large lot.
  const stalePanels = new WeakSet<HTMLDivElement>();

  function renderSummaryPanelInto(el: HTMLDivElement): void {
    panelRuns.get(el)?.cancel();
    panelRuns.delete(el);
    if (el.style.display === 'none') { stalePanels.add(el); return; }
    const content = summaryContent();
    if (!content) {
      stalePanels.add(el);
      void loadSummaryContent().then(() => { if (!destroyed && stalePanels.has(el)) renderSummaryPanelInto(el); });
      return;
    }
    stalePanels.delete(el);
    const run = runChunked(content.renderWaferSummaryContentSteps(el, waferPanelParams()));
    // Small wafers finish inside `runChunked`'s first slice and never stage, so
    // there is nothing to hold on to or cancel.
    if (!run.done) panelRuns.set(el, run);
  }

  /** What the Summary panel shows and acts on; Export ▾ reads the same, so the two cannot describe different dies. */
  function waferPanelParams(): Parameters<typeof renderWaferSummaryContentSteps>[1] {
    return {
      wafer, dies: currentDies,
      yieldSummary: filterNarrowing
        ? computeYield(currentDies, passBins, currentResult.yield?.yieldPercentGross != null ? 'denominator-only' : 'exclude')
        : currentResult.yield,
      dataCoverage: filterNarrowing ? computeCoverage(currentDies.filter(d => !d.filteredOut)) : currentResult.dataCoverage,
      hbinDefs, sbinDefs, testDefs,
      statsSummary: statsNow(),
      // Same collected set the toolbar indicator shows — including the geometry
      // advisories, which no UI surfaced before.
      warnings: warningsDisplay ? currentWarnings : [],
      passBins,
      ringCount: requireRingCount(currentResult, 'renderWaferMap'),
      binColors: currentView.binColors,
      // Drives which bin type the panel's bin breakdown opens on, so a soft-bin
      // map is never described by a hard-bin breakdown.
      plotMode: viewOpts.plotMode ?? 'hardBin',
      highlightBin: viewOpts.highlightBin,
      // The identity header already renders this wafer's metadata (its expandable
      // panel is built from the same helpers), so the panel must not print it a
      // second time. When the host suppresses that header the panel is the only
      // place the metadata appears, and the section comes back.
      metadataShownElsewhere: showIdentity,
      fallbackFormat: viewOpts.fallbackFormat,
      activeFindingId: summaryActiveFindingId,
      findingsNotice: findingsNotice(),
      onSaveText: exportHooks.onSaveText,
      metadataFields,
      dieListOptions: options.dieList,
      onLocateDie: (die, _wi, tn) => locateDieOnTest(die, tn),
      attributes: options.attributes,
      // With a toolbar, the Summary button opens and closes the panel and Export ▾ holds its report and
      // tables, so the panel draws neither a close button nor those buttons. Without one, it is drawn alone
      // and keeps its report buttons.
      onExportActions: showToolbar ? () => { /* listed by Export ▾ */ } : undefined,
      activeTest: summaryActiveTest,
      onTestClick: (testNumber) => {
        if (summaryActiveTest === testNumber) {
          summaryActiveTest = null;
          selectionFromKeys([]);
          restoreViewBeforeFinding();
          renderSummaryPanel();
        } else showTestOnMap(testNumber);
      },
      activeSelection: summaryActiveSelection,
      // A bin: the map filtered to it, as its legend entry does. A region, a functional test: its dies selected on the
      // map; again to clear.
      onShowDies: (sel) => {
        if (sel.bin) {
          filterToBinRow(sel.bin, !!sel.additive);
          return;
        }
        if (summaryActiveSelection === sel.key) {
          summaryActiveSelection = null;
          selectionFromKeys([]);
          restoreViewBeforeFinding();
        } else {
          panelView.remember();
          summaryActiveFindingId = null;
          summaryActiveTest = null;
          summaryActiveSelection = sel.key;
          selectionFromKeys(sel.dieKeysByWafer?.[0] ?? []);
        }
        renderSummaryPanel();
      },
      onFindingClick: (finding, _row) => {
        if (summaryActiveFindingId === finding.id) {
          summaryActiveFindingId = null;
          selectionFromKeys([]);
          restoreViewBeforeFinding();
          renderSummaryPanel();
        } else showFindingOnMap(finding);
      },
      // An item's Chart link: its Worth a look card in Insights' Overview.
      onShowChart: insightsEnabled ? (key) => {
        setInsightsOpen(true);
        void ensureInsightsTab().then(tab => tab?.showWorthCard(key));
      } : undefined };
  }

  /** Shows a test on the map with the dies it fails, as a "What stands out" row or a Worth a look card asks. */
  function showTestOnMap(testNumber: number): void {
    panelView.remember();
    summaryActiveFindingId = null;
    summaryActiveSelection = null;
    summaryActiveTest = testNumber;
    applyOpts({ plotMode: 'value', activeTest: testNumber, highlightBin: undefined });
    selectionFromKeys(statsNow()?.stats.testFailures?.[testNumber]?.dieKeys);
    renderSummaryPanel();
  }

  /** A click on a bin's row: the legend's toggle, releasing whatever row selected dies. Taking the last bin out puts back
   *  the view the panel changed from. */
  function filterToBinRow(bin: NonNullable<DieSelection['bin']>, additive: boolean): void {
    const next = binRowFilter(bin, additive, { plotMode: viewOpts.plotMode ?? 'hardBin', highlightBin: viewOpts.highlightBin });
    if (next.highlightBin !== undefined) panelView.remember();
    if (summaryRowActive()) {
      forgetSummaryRow();
      selectionFromKeys([]);
    }
    if (next.highlightBin === undefined) restoreViewBeforeFinding();
    else applyOpts(next);
  }

  /** Shows a finding's dies on the map, as its row in the panel does. */
  function showFindingOnMap(finding: StatsFinding): void {
    panelView.remember();
    summaryActiveTest = null;
    summaryActiveSelection = null;
    summaryActiveFindingId = finding.id;
    applyFindingHighlightFromPanel(finding);
    renderSummaryPanel();
  }

  /** Re-renders the panel this map has: the placed one, or the auto-mounted one (only one exists). Every
   *  panel interaction (a finding, a row, a filter) goes through here, so both kinds show its result. */
  function renderSummaryPanel(): void {
    if (summaryPanelEl) renderSummaryPanelInto(summaryPanelEl);
    else if (autoSummaryPanelEl) renderSummaryPanelInto(autoSummaryPanelEl);
  }

  function renderAutoSummaryPanel(): void {
    if (autoSummaryPanelEl) renderSummaryPanelInto(autoSummaryPanelEl);
  }



  if (summaryPanelOpts?.placement) {
    const placement = summaryPanelOpts.placement;
    summaryPanelEl = createSummaryPanelEl(placement, chromeInset, ownerDocument, onFindingMenu);

    const parent = mapColEl.parentElement;
    const next = mapColEl.nextSibling;
    summaryPanelWrapper = wrapWithSummaryPanel(mapColEl, summaryPanelEl, placement);
    parent?.insertBefore(summaryPanelWrapper, next);
    renderSummaryPanel();
  } else if (statsNow()) {
    // Auto-mount a persistent Summary panel when statsSummary is provided without an
    // explicit placement. Mounted independently of the toolbar so a chromeless map
    // (showToolbar: false) can still render a persistent panel beside it; the toolbar
    // only owns the toggle button. defaultOpen: true starts the panel visible.
    const openOnMount = summaryPanelOpts?.defaultOpen ?? !showToolbar;
    autoSummaryPanelEl = createSummaryPanelEl('right', chromeInset, ownerDocument, onFindingMenu);

    autoSummaryPanelEl.style.display = openOnMount ? 'block' : 'none';
    const parent = mapColEl.parentElement;
    const next = mapColEl.nextSibling;
    autoSummaryPanelWrapper = wrapWithSummaryPanel(mapColEl, autoSummaryPanelEl, 'right');
    parent?.insertBefore(autoSummaryPanelWrapper, next);
    renderAutoSummaryPanel();
  }
  syncPanelsBehindInsights();

  // ── Tooltip ────────────────────────────────────────────────────────────────
  // One shared tooltip element for the whole document (see toolbar.ts). `tooltip`
  // is the local handle used by die-hover code; null when this instance has
  // tooltips disabled, so die hover never shows one. The toolbar still uses the
  // singleton regardless.
  const tooltip: HTMLDivElement | null = showTooltip ? getTooltip(ownerDocument) : null;

  // ── Toolbar ────────────────────────────────────────────────────────────────
  let toolbar:          HTMLDivElement    | null = null;
  let sceneControlsEl:  HTMLDivElement    | null = null;
  /** Expand and Help: window actions, a small group of their own at the row's trailing edge, the same in every view. */
  let windowGroupEl:    HTMLDivElement    | null = null;
  /** Hides scene-bar separators with no visible control on one side; set once the toolbar is built. */
  let syncSceneSeparators: (() => void) | null = null;
  // Map-specific controls (zoom/pan/select, mode/palette/overlays/etc.) — hidden
  // while the Insights tab is open, since none of them apply to the chart suite.
  // Insights/Help stay in sceneControlsEl directly, unwrapped, since those
  // apply to both views. Summary/Expand also live there but are hidden while
  // Insights is open instead (refreshSummaryButton / setInsightsOpen) — Summary's
  // panel has no visible effect behind the Insights overlay, and Expand has no
  // sensible target once Insights owns the whole view (see setInsightsOpen).
  let mapToolsEl:       HTMLDivElement    | null = null;
  let mapViewControlsEl: HTMLDivElement   | null = null;
  let btnBoxSelect:     HTMLButtonElement | null = null;
  let summaryToggle:   SummaryToggle | null = null;
  /** False while the host hides the Summary button (`setSummaryVisible`). */
  let summaryToggleAllowed = true;
  let btnHelp:          HTMLButtonElement | null = null;
  let btnWarnings:   HTMLButtonElement | null = null;
  let btnWarningsSep: HTMLDivElement | null = null;
  warningUiReady = true;

  /** Reflect `currentWarnings` onto the toolbar indicator (hidden when empty). */
  function syncWarningButton(): void {
    if (!btnWarnings || !btnWarningsSep) return;
    const count = currentWarnings.length;
    const show  = count > 0;
    btnWarnings.style.display    = show ? 'flex' : 'none';
    btnWarningsSep.style.display = show ? '' : 'none';
    syncSceneSeparators?.();
    if (!show) return;

    const worst = severityOf(currentWarnings[0]);
    const label = `${count} data ${count === 1 ? 'warning' : 'warnings'}`;
    // Colour carries severity, but never colour ALONE — the accessible name
    // says it too (UI_STANDARDS.md / WCAG 1.4.1 Use of Color).
    btnWarnings.style.color = worst === 'error' ? CLR.errText : CLR.warnText;
    btnWarnings.ariaLabel = worst === 'error'
      ? `${label} — the map may be positionally wrong`
      : label;
  }


  // Set when toolbar is created — used by destroy() regardless of showToolbar.
  let tbCloseOpenMenu: ((e: MouseEvent) => void) | null = null;
  let tbGetOpenMenu:   (() => HTMLDivElement | null) | null = null;
  // Called after every option change to keep the legend style button in sync.
  let syncLegendStyleBtnFn: (() => void) | null = null;
  let syncPaletteBtnFn: (() => void) | null = null;
  /** The Colours button in the chrome row, so `setViewControlsVisible` reaches it. */
  let paletteInChromeRow: HTMLButtonElement | null = null;
  // Called after every option change to keep the log scale button in sync.
  let syncLogScaleBtnFn: (() => void) | null = null;
  /** View ▾ and Export ▾ in the chrome row (chromeRow.ts). */
  let btnView: HTMLButtonElement | null = null;
  let btnExport: HTMLButtonElement | null = null;
  let syncExportBtn: (() => void) | null = null;
  /** Fits the chrome row to its width, step by step (chromeRow.ts). */
  let chromeFit: ChromeFit | null = null;
  /**
   * True while the row above the map is a chrome row: the map's own page, an expanded card, a detached window. False
   * on a gallery card (`setViewControlsVisible(false)`), whose row holds only the boxed map tools, as before.
   */
  let chromePage = false;

  /** What Export ▾ lists: the Summary report and the Data tables of the wafer as it is shown. */
  function exportActions(): ExportAction[] {
    if (!showToolbar) return [];
    return [...exportActionList(waferExportActions(summaryPanelEl ?? autoSummaryPanelEl ?? canvasWrap, waferPanelParams(), analyseForReport)), ...(options.reportActions ?? [])];
  }

  /** The map tools' box: boxed as a card's when it stands alone, plain inside the chrome row's surface. */
  function boxMapTools(boxed: boolean): void {
    if (!toolbar) return;
    Object.assign(toolbar.style, boxed
      ? { background: CLR.menuBg, border: `1px solid ${CLR.menuBorder}`, boxShadow: SHADOW.panel, marginLeft: 'auto' }
      : { background: 'transparent', border: '1px solid transparent', boxShadow: 'none', marginLeft: '0' });
  }

  /**
   * Where the map tools go (`fitChromeRow`'s `arrange`): in the chrome row, before Hard bin ▾, while the row holds them
   * with every word but the mode's; otherwise in their own row at the top of the map column, as on a gallery card.
   * Their own row costs the map its height, so it is used only when the chrome row has no room.
   */
  function placeMapTools(inRow: boolean): void {
    if (!toolbar) return;
    const toolsShown = !!mapToolsEl && mapToolsEl.style.display !== 'none';
    const inChrome = !chromePage || inRow || !toolsShown;
    const home = inChrome ? chromeRowEl : toolRowEl;
    if (toolbar.parentElement !== home) home.appendChild(toolbar);
    boxMapTools(!chromePage || !inChrome);
    toolRowEl.style.display = inChrome ? 'none' : 'flex';
  }

  /** Switch the row above the map between a chrome row (the map's own page) and a card's tools row. */
  function applyChromeMode(): void {
    chromePage = showToolbar && viewControlsShown;
    if (chromePage) {
      styleChromeSurface(chromeRowEl);
      Object.assign(chromeRowEl.style, { margin: `${chromeInset} ${chromeInset} ${SPACE.lg}` } as Partial<CSSStyleDeclaration>);
    } else {
      Object.assign(chromeRowEl.style, {
        display: 'flex', alignItems: 'stretch', flexWrap: 'nowrap', gap: SPACE.sm, minHeight: '0', margin: '0',
        background: CLR.canvasBg, border: 'none', borderRadius: '0', boxShadow: 'none',
        padding: `${chromeInset} ${chromeInset} ${SPACE.lg}`,
      } as Partial<CSSStyleDeclaration>);
      for (const sep of chromeSeps) sep.style.display = 'none';
    }
    placeMapTools(true);
    syncChromeRowVisibility();
    if (chromePage) chromeFit?.refit();
  }
  // Called after every option change to keep the colorbar range mode button in sync.
  let syncColorbarRangeBtnFn: (() => void) | null = null;

  /** The user changed the selection or the legend filter themselves, so a
   *  finding the panel shows as active no longer describes the map: release it,
   *  and the half of its view the user did not just replace. */
  function releaseActiveFinding(changed: 'selection' | 'legend' = 'selection'): void {
    // A legend click is the user's own view: nothing is put back over it later.
    if (changed === 'legend') panelView.forget();
    if (!summaryRowActive()) return;
    forgetSummaryRow();
    panelView.forget();
    if (changed === 'selection') applyOpts({ highlightBin: undefined });
    else { selectedKeys = new Set(); onSelect?.([]); }
    renderSummaryPanel();
  }

  function selectionFromKeys(keys: string[] | undefined): void {
    selectedKeys = new Set(keys ?? []);
    if (onSelect) onSelect(selectionAsDies());
    render();
  }

  function refreshSummaryButton(): void {
    if (viewControlsShown) syncExportBtn?.();
    if (!summaryToggle) return;
    syncSceneSeparators?.();
    const panelEl = summaryPanelEl ?? autoSummaryPanelEl;
    summaryToggle.sync({
      visible: summaryToggleAllowed && !!statsNow() && !!panelEl && !insightsOpen,
      open: !!panelEl && panelEl.style.display !== 'none',
      notable: !!statsNow()?.hasNotableFindings,
    });
    // The Summary and Export buttons come and go with the summary: fit the row to what it now holds.
    chromeFit?.refit();
  }


  /**
   * Open or close the Summary panel — the one path for the toolbar button and
   * `closeSummaryPanel`, so the button's active state and its findings
   * indicator colour (owned by refreshSummaryButton) can't be set two ways.
   */
  function setSummaryPanelOpen(open: boolean): void {
    const panelEl = summaryPanelEl ?? autoSummaryPanelEl;
    if (!panelEl) return;
    // The room the panel takes is what the map loses, so it is read off the map: before and after.
    const wasOpen = panelEl.style.display !== 'none';
    const mapWidthBefore = canvasWrap.getBoundingClientRect().width;
    panelEl.style.display = open ? 'block' : 'none';
    if (open !== wasOpen) {
      const taken = mapWidthBefore - canvasWrap.getBoundingClientRect().width;
      (options.onSummaryPanelChange ?? modalRoom)?.(open, open ? taken : 0);
    }
    if (open && stalePanels.has(panelEl)) renderSummaryPanelInto(panelEl);
    refreshSummaryButton();
  }

  if (showToolbar) {
    {
      toolbar = ownerDocument.createElement('div');
      toolbar.dataset.wmapToolbar = 'single';
      Object.assign(toolbar.style, {
        // The map tools only (see `placeMapTools`): in the chrome row before Hard bin ▾ when it has room, else in their
        // own row over the map, boxed as a gallery card's are.
        order:         '4',
        // In flow, in the chrome row — not floating over the canvas. Pinned to
        // the row's trailing edge by `marginLeft: auto`, which holds even when
        // the identity beside it is absent (`showIdentity: false`) and there is
        // no flexible sibling to push it there.
        marginLeft:    'auto',
        // Never gives way: every control must stay hittable at any width, while
        // the identity text beside it degrades gracefully.
        flexShrink:    '0',
        display:       'flex',
        flexDirection: 'row',
        alignItems:    'center',
        // Wrapping rather than scrolling or hiding: every control stays visible
        // and reachable, no scrollbar appears inside a 28px-tall bar, and
        // nothing has to decide which buttons are "less important" — a call this
        // library is badly placed to make, since the warning indicator is the
        // one most worth keeping and the least used.
        // wrap-REVERSE, not wrap. The toolbar's direct children are the two
        // control groups (map tools, then view controls), so it already breaks
        // on a group boundary rather than mid-group. But plain `wrap` puts the
        // FIRST group on top, which pushes Expand — always the top-right control
        // — down to a second row. wrap-reverse stacks the lines the other way, so
        // the trailing group stays on top and Expand keeps its corner.
        //
        // Rows stay right-aligned (flex-end) to match the toolbar's own
        // trailing edge; the slack falls on the left of the lower row.
        flexWrap:       'wrap-reverse',
        justifyContent: 'flex-end',
        // Still bounded, now against the chrome row rather than the map box.
        // `flexShrink: 0` means this takes its max-content width and would run
        // straight out of a narrow container — it has always been wider than a
        // ~300px one — so the cap is what turns overflow into the wrap above.
        // It is the identity beside it that yields the space.
        maxWidth:       '100%',
        background:    CLR.menuBg,
        border:        `1px solid ${CLR.menuBorder}`,
        borderRadius:  RADIUS.control,
        boxShadow:     SHADOW.panel,
        // Full strength, always. It used to sit at 0.35 and fade in on hover —
        // right for something painted ON the wafer, where a permanently solid
        // bar would compete with the data underneath it. In its own row it
        // covers nothing, so ghosting it only made the controls hard to read
        // and hid, until hover, that they were there at all.
        pointerEvents: 'auto' });

      // ── Toolbar helpers ──────────────────────────────────────────────────
      // The toolbar uses the shared singleton tooltip — the same node die hover
      // uses when enabled, so the one-tooltip invariant holds across both.
      const tbTooltip = getTooltip(ownerDocument);
      const tbHelpers = createToolbarHelpers(tbTooltip);
      const { makeBtn, setActive, makeSep, syncSeparators, syncToolbarVisible, makeMenuRow, makeMenuSection, closeOpenMenu, getOpenMenu, setOpenMenu } = tbHelpers;
      syncSceneSeparators = () => {
        if (windowGroupEl) { syncSeparators(windowGroupEl); syncToolbarVisible(windowGroupEl, 'flex'); }
        if (sceneControlsEl) syncSeparators(sceneControlsEl);
        if (toolbar) syncToolbarVisible(toolbar, 'flex');
        syncChromeRowVisibility();
        chromeFit?.refit();
      };
      tbCloseOpenMenu = closeOpenMenu;
      tbGetOpenMenu   = getOpenMenu;
      // Single persistent listener — closes any open dropdown on outside click.
      // Must be ownerDocument, not the bare global: a gallery card detached
      // into a real popup window (renderWaferGallery.ts's openWindowForCard)
      // renders this toolbar into an entirely separate document, and a
      // listener on the wrong one never sees clicks made inside the popup —
      // dropdowns opened there would never close on an outside click.
      ownerDocument.addEventListener('click', closeOpenMenu, true);

      // ── Wire up toolbar buttons ──────────────────────────────────────────

      // Interaction mode: zoom-region | pan | select — mutually exclusive
      function setInteractMode(mode: 'pan' | 'zoom' | 'select'): void {
        interactMode = mode;
        setActive(btnZoomMode, mode === 'zoom');
        setActive(btnPanMode,  mode === 'pan');
        if (btnBoxSelect) setActive(btnBoxSelect, mode === 'select');
        canvas.style.cursor = mode === 'pan' ? 'grab' : 'crosshair';
      }

      // Base map tools (camera/zoom/pan/select) — wrapped so they can be hidden
      // as a group while the Insights tab is open (see mapToolsEl declaration).
      mapToolsEl = ownerDocument.createElement('div');
      // flexWrap here is a last resort, not the normal path: the toolbar wraps
      // between groups first. It only engages when a SINGLE group is wider than
      // the container (~230px), where splitting the group is still better than
      // spilling across neighbouring content.
      Object.assign(mapToolsEl.style, {
        display: isMapless ? 'none' : 'flex', alignItems: 'center', gap: '0', flexWrap: 'wrap', justifyContent: 'flex-end' });
      toolbar.appendChild(mapToolsEl);

      // Camera first — leftmost
      const btnDownload = makeBtn('download', 'Download PNG', downloadPng);
      setHint(btnDownload, 'Save this map as a PNG image');
      mapToolsEl.appendChild(btnDownload);
      mapToolsEl.appendChild(makeSep());

      // Zoom group: zoom-region mode + zoom in/out + reset
      const btnZoomMode = makeBtn('zoomMode', 'Zoom (drag to zoom region)', () => setInteractMode('zoom'));
      const btnZoomIn   = makeBtn('zoomIn',   'Zoom in',                    () => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.20));
      const btnZoomOut  = makeBtn('zoomOut',  'Zoom out',                   () => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1 / 1.20));
      const btnReset    = makeBtn('reset',    'Reset zoom (double-click)',   () => resetZoom());
      mapToolsEl.appendChild(btnZoomMode);
      mapToolsEl.appendChild(btnZoomIn);
      mapToolsEl.appendChild(btnZoomOut);
      mapToolsEl.appendChild(btnReset);
      mapToolsEl.appendChild(makeSep());

      // Interaction mode group: pan | box-select
      const btnPanMode = makeBtn('pan', 'Pan (drag to move)', () => setInteractMode('pan'));
      mapToolsEl.appendChild(btnPanMode);
      btnBoxSelect = makeBtn('boxSelect', 'Select (drag to select dies)', () => setInteractMode('select'));
      mapToolsEl.appendChild(btnBoxSelect);

      // The visible way into drilldown — right-click is only an accelerator,
      // and touch devices without a long-press menu have no other path. Same
      // rule as right-click: the selection when there is one, else the wafer.
      // Visibility and label are kept current by `syncDrilldownBtn`.
      {
        const btn = makeBtn('drilldown', 'Charts for this wafer', () => {
          const r = btn.getBoundingClientRect();
          openDrilldown({ x: r.left, y: r.bottom + 4 }, btn);
        });
        btn.setAttribute('aria-haspopup', 'menu');
        btnDrilldown = btn;
        syncDrilldownBtn();
        mapToolsEl.appendChild(btn);
      }

      setInteractMode(interactMode);

      // View controls, wrapped in sceneControlsEl so setViewControlsVisible() can
      // hide/show the whole group at once (a gallery card hides them: the gallery
      // bar owns them; reparenting a card into the expand modal shows them).
      {
        sceneControlsEl = ownerDocument.createElement('div');
        Object.assign(sceneControlsEl.style, { display: 'flex', alignItems: 'center', gap: '2px', order: '6', flexShrink: '0' });
        chromeRowEl.appendChild(sceneControlsEl);

        // Map-view-specific controls (mode, palette, overlays, legend, orientation)
        // — wrapped so they can be hidden as a group while the Insights tab is
        // open, unlike Summary/Expand/Insights/Help below, which stay unwrapped
        // directly in sceneControlsEl (individually hidden/shown as needed —
        // see setInsightsOpen — rather than as part of this group).
        mapViewControlsEl = ownerDocument.createElement('div');
        Object.assign(mapViewControlsEl.style, { display: 'flex', alignItems: 'center', gap: '0' });
        sceneControlsEl.appendChild(mapViewControlsEl);

        // Mode dropdown: when testDefs are defined, show one entry per named test
        // plus the bin modes. Selecting a named test sets plotMode:'value' + activeTest.
        // Selecting a bin mode sets plotMode to that mode and clears activeTest.
        function isCurrentEntry(e: ModeEntry): boolean {
          if (e.plotMode !== (viewOpts.plotMode ?? 'hardBin')) return false;
          if (e.plotMode === 'value') return (viewOpts.activeTest ?? 0) === (e.activeTest ?? 0);
          if (e.plotMode === 'metadata') return viewOpts.activeMetadataKey === e.activeMetadataKey;
          return true;
        }

        function pickEntry(entry: ModeEntry, menu: HTMLElement): void {
          // The reader's own choice of view: nothing saved is put back over it.
          panelView.forget();
          if (entry.activeTest !== undefined) {
            // Apply test's logScale default when switching tests.
            applyOpts({ plotMode: entry.plotMode, activeTest: entry.activeTest, activeMetadataKey: undefined, logScale: entry.logScale });
          } else if (entry.activeMetadataKey !== undefined) {
            applyOpts({ plotMode: entry.plotMode, activeTest: undefined, activeMetadataKey: entry.activeMetadataKey, passFailDisplay: 'off' });
          } else {
            // Switching to a bin/stacked mode — clear the pass/fail display (only valid in value mode).
            applyOpts({ plotMode: entry.plotMode, activeTest: undefined, activeMetadataKey: undefined, passFailDisplay: 'off' });
          }
          menu.remove();
          setOpenMenu(null);
          markMenuTrigger(btnMode, false);
        }

        const closeModeMenu = (): void => {
          const m = getOpenMenu();
          if (m) { m.remove(); setOpenMenu(null); }
          markMenuTrigger(btnMode, false);
        };
        const btnMode = makeBtn('mode', 'Plot mode', () => {
          if (getOpenMenu()) { closeModeMenu(); return; }

          // Only include modes for which data is actually present. currentDies
          // (the full, unfiltered die set), not currentView.dies — the view is
          // built from currentDies.filter(isPositionedDie) (see rebuildView), so
          // for a fully coordinate-less wafer currentView.dies is always [],
          // which silently emptied this menu entirely (no bin/value entries
          // ever appeared, even though the dies have hbin/sbin/test data —
          // exactly the non-spatial data this menu is supposed to offer modes
          // for).
          const dies     = currentDies;
          const testDefs = currentView.testDefs;
          // Value mode is available for any per-test data — numeric values or recorded
          // pass/fail verdicts (functional tests). Stacked values need numeric values.
          // Stacked modes are only valid for lot-aggregated data — the view knows via isLotStack.
          const { testEntries, binEntries, stackedEntries } =
            buildDataModeEntries(dies, testDefs, { includeStacked: currentView.isLotStack });

          // One entry per configured metadataFields[].key actually present in the
          // dies (opt-in, never auto-detected — see MetadataFieldDef).
          const metadataEntries: ModeEntry[] = (metadataFields ?? [])
            .filter(f => metadataKeyHasData(dies, f.key))
            .map(metadataModeEntry);
          // The PAT verdict: offered where a test has both limits and the wafer has the dies to set PAT limits from.
          if (patModeOffered([{ dies, testDefs }])) metadataEntries.push(metadataModeEntry(PAT_MODE_FIELD));

          const menu = buildModeMenuEl(
            btnMode.getBoundingClientRect(),
            testEntries, binEntries, stackedEntries,
            isCurrentEntry, pickEntry,
            { makeMenuRow, makeMenuSection },
            viewOpts.plotMode ?? 'hardBin',
            btnMode.ownerDocument.defaultView ?? window,
            metadataEntries,
          );
          menuLayerFor(btnMode).appendChild(menu);
          setOpenMenu(menu);
          markMenuTrigger(btnMode, true);
          wireMenuA11y(menu, btnMode, closeModeMenu);
          closeWithAnchor(btnMode, () => menu.isConnected, closeModeMenu);
        });
        markMenuTrigger(btnMode, false);
        const { btn: btnPalette, sync: syncPalette } = makePaletteBtn(
          tbHelpers,
          () => ({ ...viewOpts, plotMode: viewOpts.plotMode ?? 'hardBin', insightsOpen }),
          () => hasDefinedBinColors,
          applyOpts,
        );
        syncPaletteBtnFn = syncPalette;
        syncPaletteBtnFn();
        const overlayRows = (): CheckMenuRow[] => {
            const hasReticleNow = !!currentView!.hasReticle;
            const isValueMode   = (viewOpts.plotMode ?? 'hardBin') === 'value';
            const { testNumber: resolvedTest } = resolveTestNumber(viewOpts.activeTest ?? 0, currentView.testDefs);
            const activeTestDef = findTestDef(currentView.testDefs, resolvedTest);
            const functionalActive = isValueMode && activeTestDef !== undefined && !isParametricTest(activeTestDef);
            const hasLimits     = isValueMode && !functionalActive &&
              (activeTestDef?.limitLow !== undefined || activeTestDef?.limitHigh !== undefined);
            const hasRecorded   = isValueMode && !functionalActive &&
              currentView.dies.some(d => getTestPassStatus(d, resolvedTest, activeTestDef) !== undefined);
            return overlayMenuRows(
              { ...viewOpts, showAxes: effectiveShowAxes() },
              hasReticleNow,
              { functionalActive, hasLimits, hasRecorded,
                binMode: (viewOpts.plotMode ?? 'hardBin') === 'hardBin'
                      || (viewOpts.plotMode ?? 'hardBin') === 'softBin' },
              patch => applyOpts(patch),
              { on: !!viewOpts.compact, offered: compactOffered(), onChange: on => applyOpts({ compact: on }),
                onDiagnostics: () => openCompactDiagnostics(currentDies, [reticleConfig], { anchor: canvas, onSaveText: exportHooks.onSaveText }) },
            );
        };
        // View ▾: how the map is drawn apart from its colours, one labelled menu (chromeRow.ts).
        const viewChanged = (): boolean => anyOverlayActive(viewOpts) || isReoriented(viewOpts);
        btnView = makeViewBtn(tbHelpers, [
          { title: 'Overlays', rows: overlayRows },
          { title: 'Legend', rows: () => legendStyleRows(() => viewOpts, v => applyOpts({ legendPosition: v })) },
          { title: 'Orientation', rows: () => orientationRows(() => viewOpts, patch => applyOpts(patch)) },
        ], viewChanged, 'Change overlays, legend position and orientation');
        labelChromeButton(btnView, 'View', { menu: true });
        btnView.style.order = '8';
        if (isMapless) btnView.style.display = 'none';
        const viewBtn = btnView;
        syncLegendStyleBtnFn = () => setActive(viewBtn, viewChanged());

        const activeTestIsFunctional = () => {
          const { testNumber: resolvedTest } = resolveTestNumber(viewOpts.activeTest ?? 0, testDefs);
          const td = findTestDef(testDefs, resolvedTest);
          return td !== undefined && !isParametricTest(td);
        };
        const { btn: btnLogScale, sync: syncLogScale } = makeLogScaleBtn(
          tbHelpers,
          () => ({ ...viewOpts, functionalActive: activeTestIsFunctional() }),
          patch => applyOpts(patch),
        );
        syncLogScaleBtnFn = syncLogScale;
        syncLogScaleBtnFn();

        const activeTestDefHasLimits = () => {
          const { testNumber: resolvedTest } = resolveTestNumber(viewOpts.activeTest ?? 0, testDefs);
          const td = findTestDef(testDefs, resolvedTest);
          return td !== undefined && (td.limitLow !== undefined || td.limitHigh !== undefined);
        };
        const btnColorbarRange = makeBtn('specRange', 'Colour bar range: test limits', () => {
          const next = viewOpts.colorbarRangeMode === 'data' ? 'spec' : 'data';
          applyOpts({ colorbarRangeMode: next });
        });
        syncColorbarRangeBtnFn = () => {
          // No colorbar exists under a solid pass/fail display or a functional active test.
          const visible = viewOpts.plotMode === 'value' && activeTestDefHasLimits() &&
            requestedPassFailDisplay(viewOpts) === 'off' && !activeTestIsFunctional();
          btnColorbarRange.style.display = visible ? '' : 'none';
          const isSpec = (viewOpts.colorbarRangeMode ?? 'spec') === 'spec';
          setActive(btnColorbarRange, isSpec);
          btnColorbarRange.ariaLabel = isSpec
            ? 'Colour bar range: test limits (click for data range)'
            : 'Colour bar range: data range (click for test limits)';
        };
        syncColorbarRangeBtnFn();

        mapViewControlsEl!.appendChild(btnMode);
        modeButtonName = wireModeButtonName(btnMode, () => chromeFit?.refit());
        syncModeButtonName();
        // btnPalette stays even when isMapless: it drives the bin/value colour schemes,
        // which buildMaplessSummary's bin breakdown reads too (see
        // refreshMaplessPanel's syncOpts hook) — genuinely functional here,
        // unlike the spatial-only controls skipped below (nothing to zoom,
        // pan, select, orient, overlay, or legend-position when there's no
        // map drawn at all). btnLogScale/btnColorbarRange stay too:
        // buildMaplessSummary's histogram resolves its own value→colour
        // range/log-scale the same way the canvas colorbar does (see
        // resolveValueNormalize, maplessSummary.ts), so both remain
        // functional controls here, not canvas-only ones — their own
        // sync functions (syncLogScaleBtnFn/syncColorbarRangeBtnFn) already
        // gate visibility by plot mode/limits regardless of isMapless.
        // Colours ▾ just after Hard bin ▾: both decide the colours. In the chrome row itself, not in the map's view
        // controls, so it stays in reach in Insights, whose charts use the same colours.
        mapViewControlsEl!.appendChild(btnLogScale);
        mapViewControlsEl!.appendChild(btnColorbarRange);
        labelChromeButton(btnPalette, 'Colours', { menu: true });
        btnPalette.style.order = '7';
        chromeRowEl.appendChild(btnPalette);
        paletteInChromeRow = btnPalette;
        chromeRowEl.appendChild(btnView);

        // The Summary button: labelled, in the chrome row's page actions, above the
        // panel it opens. Built with every toolbar and shown once there is a summary, so a summary
        // given later (`setStatsSummary`) has its button too.
        summaryToggle = createSummaryToggle(ownerDocument, () => {
          const panelEl = summaryPanelEl ?? autoSummaryPanelEl;
          if (panelEl) setSummaryPanelOpen(panelEl.style.display === 'none');
        });
        summaryToggle.el.style.order = '10';
        chromeRowEl.appendChild(summaryToggle.el);

        // Export ▾: the Summary report and the Data tables, what a reader takes away from the whole wafer.
        const exportBtn = makeExportBtn(tbHelpers, exportActions, 'Open the summary report or data tables');
        btnExport = exportBtn.btn;
        syncExportBtn = exportBtn.sync;
        labelChromeButton(btnExport, 'Reports', { menu: true });
        btnExport.style.order = '15';
        chromeRowEl.appendChild(btnExport);
        refreshSummaryButton();

        // Warning indicator. Deliberately NOT a toast: these are persistent
        // conditions about whether the map can be trusted, and a message that
        // dismisses itself leaves the map still wrong with no way back to the
        // explanation. It is also hidden entirely when there is nothing to say,
        // so an unremarkable map carries no extra chrome.
        //
        // Created unconditionally (when enabled) and shown/hidden by
        // syncWarningButton: analysis raises its own advisories, so a
        // statsSummary arriving after mount can introduce warnings that did not
        // exist when this ran. Toggling visibility avoids rebuilding a toolbar
        // that holds a lot of live button state.
        if (warningsDisplay) {
          btnWarningsSep = makeSep();
          btnWarnings = makeBtn('warning', 'Data warnings', () => {
            const existing = getOpenMenu();
            closeOpenMenu(new MouseEvent('click'));
            if (existing) return;
            const menu = buildWarningsMenuEl(btnWarnings!.getBoundingClientRect(), currentWarnings, ownerWindow);
            menuLayerFor(mapBox).appendChild(menu);
            setOpenMenu(menu);
            wireMenuA11y(menu, btnWarnings!, () => closeOpenMenu(new MouseEvent('click')));
            closeWithAnchor(btnWarnings!, () => menu.isConnected, () => closeOpenMenu(new MouseEvent('click')));
          });
          markMenuTrigger(btnWarnings, false);
          // Before Summary: a fact about the whole wafer, as the panel is. Its own divider is not drawn: the row's
          // dividers separate the zones.
          btnWarnings.style.order = '9';
          chromeRowEl.appendChild(btnWarnings);
          syncWarningButton();
        }

        // Order from here to the end of the bar: Expand, Help. Insights is the Maps | Insights
        // switch after the bar, not a button in it. Expand and Help act on the frame itself
        // rather than on the data, so they hold the outer edge of the bar.

        // Expand — a view control, so it sits with the other persistent ones
        // rather than in the metadata header it was briefly moved to. It was
        // only ever put there because the header existed and could be made to
        // resemble a gallery card; nothing about the action needed it.
        // They are window actions, not map tools: a small group of their own after Filter…, at the row's trailing edge, so
        // they do not move when the map tools give way to Insights, and sit where the gallery's Help sits.
        windowGroupEl = ownerDocument.createElement('div');
        windowGroupEl.dataset.wmapToolbar = 'window';
        // No box of its own: the chrome row is the surface.
        Object.assign(windowGroupEl.style, {
          order: '17', flexShrink: '0', display: 'flex', alignItems: 'center', borderRadius: RADIUS.control, pointerEvents: 'auto' } as Partial<CSSStyleDeclaration>);
        if (showExpandButton) {
          btnExpand = makeBtn('expand', 'Expand (E)', onExpand ?? openExpandModal);
          setHint(btnExpand, 'Open the map in a larger window (E)');
          windowGroupEl.appendChild(btnExpand);
        }

        // Help button — opens the end-user guide in a non-modal window (opt-in).
        // The button's click handler and the controller's own `openUserGuide()`
        // (below) both call this same function — a host can trigger the guide
        // programmatically (e.g. from its own combined help menu) whether or
        // not `showHelpButton` ever rendered a wmap toolbar button at all.
        if (showHelpButton) {
          btnHelp = makeBtn('help', 'User guide', () => openGuideWindow());
          windowGroupEl.appendChild(btnHelp);
        }
        syncSceneSeparators?.();
      }

      // Anchored to `mapBox`, not `canvasWrap` — canvasWrap shrinks to
      // share width with a docked summary panel (wrapWithSummaryPanel wraps
      // it in a flex row), and the Insights overlay covers the *full*
      chromeRowEl.appendChild(toolbar);
      chromeRowEl.appendChild(windowGroupEl);
      chromeFit = fitChromeRow(chromeRowEl, {
        active: () => chromePage,
        labelCut: () => metadataBadge?.nameCut() ?? false,
        refitIdentity: () => metadataBadge?.refit(),
        arrange: rich => placeMapTools(rich),
        hold: () => chromeHeldStep,
      });
      chromeStepNow = () => chromeFit?.step() ?? 0;
      applyChromeMode();

      // No hover show/hide. The bar used to sit at 0.35 opacity and fade in
      // when the pointer entered the canvas, with a 600ms linger so a click on
      // a fading bar still registered — all of which existed because the bar
      // was painted ON the wafer, where a permanently solid strip competes with
      // the data under it. In its own row it covers nothing, so the ghosting
      // bought nothing and cost plenty: controls that were hard to read, and a
      // toolbar whose existence was not apparent until the pointer happened to
      // cross the map. Deleted rather than pinned at opacity 1, so there is no
      // dormant timer or listener left to explain.
    }
  }

  // ── Expand modal ──────────────────────────────────────────────────────────
  let modalHandle: OverlayHandle | null = null;
  /** Widens this map's own Expand modal for the Summary panel; null while not expanded. */
  let modalRoom: ((open: boolean, widthPx: number) => void) | null = null;

  function openExpandModal(): void {
    if (modalHandle) { modalHandle.close(); modalHandle = null; }

    // Reparent `mapBox` — the whole view box, whichever view is showing.
    //
    // This used to reparent the canvas (or the canvas+panel wrapper) and the
    // toolbar as two separate roots, which is why Expand had to be hidden the
    // moment Insights opened: `insightsTab.el` is a sibling of canvasWrap
    // inside mapBox, so moving canvasWrap out took the map but left the chart
    // suite behind, and moving the suite instead left the modal blank as soon
    // as you switched back to the wafer view inside it. Neither half owned the
    // view. mapBox does: it already contains canvasWrap, the summary-panel
    // wrapper, the toolbar AND insightsTab.el, so moving it moves whatever is
    // currently showing and both views keep working inside the modal.
    //
    // It also removes the special-casing the old shape needed. mapBox is
    // already `position: relative`, so the toolbar's `position: absolute`
    // corner resolves against it exactly as it does outside the modal — no
    // `contentWrap.style.position` fix-up, and no pairing of two roots for the
    // shared helper's stale-reference guard to reason about.
    const reparentRoot: HTMLElement = mapBox;

    reparentRoot.style.flex      = '1';
    reparentRoot.style.minWidth  = '0';
    reparentRoot.style.minHeight = '0';
    // toolbar lives in `mapBox` (a sibling of reparentRoot), not inside
    // reparentRoot itself, so openReparentedModal must move it in too —
    // otherwise it stays behind in the now-empty mapBox and the expanded view
    // has no toolbar at all. Reparented
    // alongside reparentRoot,
    // not as a separate call, so the shared helper's own stale-reference
    // guard sees both moves as one unit — see its own header comment in
    // toolbar.ts for why that matters (this pairing is exactly the case that
    // used to throw NotFoundError on close).
    //
    // The metadata header IS reparented, above mapBox. It used to be left
    // behind, on the grounds that the toolbar's absolute top-right corner
    // would collide with a header sharing its positioning context — but that
    // reasoning belonged to the old shape, where the toolbar was reparented as
    // its own root and resolved against `contentWrap`. It now travels inside
    // mapBox and resolves against mapBox, so a header sibling above it shares
    // no positioning context with it and cannot collide.
    //
    // Leaving it behind was in fact a bug, not just a missed nicety:
    // `metaPanel` is mounted inside canvasWrap, so it travelled into the modal
    // while its toggle stayed on the page under the backdrop. The control and
    // the panel it opens ended up in different places, which is why expanded
    // metadata was reachable in the map and Insights views but not in the
    // modal. Moving both keeps them together.
    //
    // ownerDocument is passed explicitly so the modal builds into the SAME
    // document as reparentRoot (e.g. a gallery card detached into its own
    // popup window) rather than silently building in whatever document
    // happened to be the bare global — that would move reparentRoot out of
    // the popup and pop the modal up on the wrong page.
    // The chrome row first, so it lands above mapBox in contentWrap exactly as
    // on the page — and as ONE root, since it now carries the identity and the
    // toolbar together. No `title`: the reparented row already states this
    // wafer's identity, and the modal's own title chrome would print the same
    // string a second line above it. The accessible name is set from the same
    // label below, so dropping the visible title costs nothing there.
    const identityLabel = collapsedLabel(wafer.metadata ?? {}, lotStackBadgeContext());
    const roots = chromeRowEl.childElementCount > 0
      ? [chromeRowEl, reparentRoot]
      : [reparentRoot];
    const handle = openReparentedModal(roots, {
      ownerDocument,
      // A wafer is circular, so the default 700px square is the right shape for
      // the map. The Insights suite is not: it lays out ~1330px wide in a normal
      // page, so opening it in that square made Expand produce a view SMALLER
      // than the one it expanded from — the charts reflowing into a narrower
      // column, which is the opposite of what the control promises. Sized wide
      // here instead, which is also the point of expanding the suite at all:
      // these charts interact, and reading them side by side is the case a
      // small frame cannot serve.
      boxSize: insightsOpen
        ? { width: 'min(96vw, 1600px)', height: 'min(92vh, 1000px)' }
        : undefined,
      onClosed: () => {
        modalHandle = null;
        modalRoom = null;
        // Unconditional: Expand is valid in both views now that the modal can
        // carry the Insights suite, so restoring it must not depend on which
        // view happens to be showing when the modal closes.
        setExpandShown(true);
        // Only the canvas can take focus, and only when it is the visible
        // view — focusing it under an open Insights suite would scroll the
        // charts back to a map nobody is looking at.
        if (!insightsOpen) canvas.focus({ preventScroll: true });
        // Fit will recompute via ResizeObserver firing on reparent.
      } });
    if (!handle) return; // re-entrancy guard — shouldn't trip, modalHandle.close() above already cleared it

    // Names the dialog for assistive tech. Set here rather than via `title`
    // (which would also RENDER it) — `handle.box` is part of the returned
    // handle for exactly this kind of adjustment.
    handle.box.setAttribute('aria-label', identityLabel ?? 'Expanded wafer map');

    // contentWrap is a flex ROW by default, which is invisible while it holds a
    // single child and wrong the moment it holds two: the header has
    // `flexShrink: 0`, so as a row item it took its natural WIDTH and stretched
    // to full height — a 134px full-height column of identity text down the
    // left of the map, instead of a row above it. Column direction restores the
    // page's own stacking, header above map, with mapBox's `flex: 1` taking the
    // rest of the height.
    if (roots.length > 1) handle.contentWrap.style.flexDirection = 'column';

    modalHandle = handle;
    modalRoom = roomForPanel(handle);
    // Expanded with the panel already open: the map is already sharing the box with it, so widen
    // the box by the panel and the gap beside it.
    const openPanel = summaryPanelEl ?? autoSummaryPanelEl;
    const openWrapper = summaryPanelWrapper ?? autoSummaryPanelWrapper;
    if (openPanel && openWrapper && openPanel.style.display !== 'none') {
      const gap = parseFloat(ownerDocument.defaultView?.getComputedStyle(openWrapper).columnGap ?? '') || 0;
      const taken = openPanel.getBoundingClientRect().width + gap;
      if (taken > 0) modalRoom(true, taken);
    }
    setExpandShown(false);
  }

  // ── Apply scene option changes ─────────────────────────────────────────────

  // Rebuild and redraw without firing the external callback.
  // Used by ctrl.setOptions() so programmatic updates don't re-fire the callback
  // (consistent with renderWaferGallery behaviour and documented API contract).
  function syncOpts(partial: Partial<CardViewOptions>): void {
    // A gallery supplies a resolved population-wide bin map to each card, so
    // cards initially agree even when one item carries a definition another
    // lacks. A detached card has its own palette control, though: choosing a
    // bin palette there is an explicit request to resolve colours locally.
    // Without clearing the inherited map, rebuildView deliberately prefers it
    // over the chosen colours and the menu appears to do nothing. The gallery's
    // own update path always supplies its freshly resolved binColors in the
    // same patch, so preserve that authoritative assignment.
    if (('dataColors' in partial || 'binColorScheme' in partial || 'useDefinedBinColors' in partial)
        && !('binColors' in partial) && viewOpts.binColors !== undefined) {
      partial = { ...partial, binColors: undefined };
    }
    const prevMode = viewOpts.plotMode;
    const prevHighlightBin = viewOpts.highlightBin;
    viewOpts = { ...viewOpts, ...partial };
    // The charts' axis settings reach an open Insights tab, and redraw no map.
    if (CHART_PREF_KEYS.some(k => k in partial)) insightsTab?.setAxisPrefs(axisPrefsFromOptions(viewOpts));
    const keys = Object.keys(partial);
    if (keys.length > 0 && keys.every(k => (CHART_PREF_KEYS as readonly string[]).includes(k))) return;
    // The layout's extent is nothing like the wafer's, so a zoom made on one means nothing on the other.
    if ('compact' in partial || 'compactMap' in partial) { fittedViewport = null; viewport = null; }
    if (partial.plotMode !== undefined && partial.plotMode !== prevMode) {
      // No fittedViewport invalidation here: a plot-mode change shifts the
      // auto-fit originX (colorbar vs bin-legend width), but so do half a dozen
      // other options, and render() now re-reads the fit on every fitted draw.
      // Nulling it here would also strand it null while zoomed.
      // No colour-scheme reset: bin and value colours are separate
      // preferences, so no mode can inherit a scheme it cannot draw.
    }
    // These only affect how the canvas is drawn, not what the scene contains, so
    // the scene rebuild can be skipped. markFailingDies qualifies because
    // ViewRect.binFail is set on every build regardless of the flag — the flag
    // only decides whether toCanvas draws the hatch.
    const onlyLegendStyle = Object.keys(partial).every(
      k => k === 'legendPosition' || k === 'showLegend' || k === 'markFailingDies' || k === 'showAxes');
    if (!onlyLegendStyle) rebuildView();
    syncLegendStyleBtnFn?.();
    syncPaletteBtnFn?.();
    syncLogScaleBtnFn?.();
    syncColorbarRangeBtnFn?.();
    render();
    const modeChanged = partial.plotMode !== undefined && partial.plotMode !== prevMode;
    const colorsChanged = COLOR_KEYS.some(k => k in partial);
    // The panel's bin rows are marked by the legend filter.
    if (colorsChanged || modeChanged || viewOpts.highlightBin !== prevHighlightBin) renderSummaryPanel();
    // The charts take the reader's colours too, and the Colours menu is in reach while Insights shows: its cards draw again
    // where they stand, so the page does not flash or move.
    if (colorsChanged && insightsOpen) insightsTab?.repaintColours();
    // logScale/colorbarRangeMode: buildMaplessSummary's histogram resolves
    // its own colour range the same way the map's colorbar does (see
    // resolveValueNormalize, maplessSummary.ts) — a change here needs the
    // same refresh as a colour-scheme or mode change, or the histogram's
    // bars silently keep whatever colours they had at the last refresh.
    if (colorsChanged || modeChanged || partial.activeTest !== undefined ||
        partial.logScale !== undefined || partial.colorbarRangeMode !== undefined) {
      refreshMaplessPanel?.();
    }
  }

  // Rebuild, redraw, and fire onViewOptionsChange.
  // Used by all toolbar interactions.
  function applyOpts(partial: Partial<CardViewOptions>): void {
    syncOpts(partial);
    const changed = Object.keys(partial) as (keyof WaferViewOptions)[];
    onViewOptionsChange?.(viewOpts, changed, classifyChanged(changed));
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  let rafPending = false;

  // `drawWhenVisible`: until the observer's first report the card counts as off
  // screen, so a card below the fold is never drawn at mount. Without an
  // IntersectionObserver (a test DOM, an old engine) every card draws as before.
  const visibilityObserver = options.drawWhenVisible && ownerWindow.IntersectionObserver
    ? new ownerWindow.IntersectionObserver(entries => {
      onScreen = entries[entries.length - 1].isIntersecting;
      if (onScreen && drawPending) render();
    }, { rootMargin: '25%' })
    : null;
  let onScreen = visibilityObserver === null;
  let drawPending = false;
  visibilityObserver?.observe(canvas);

  function scheduleRender(): void {
    if (rafPending) return;
    rafPending = true;
    nextFrame(() => { rafPending = false; render(); }, ownerWindow);
  }

  /** What the map is drawn with, at a canvas `cssW` wide: on screen, and in a saved image. */
  function canvasOptions(cssW: number, showLegend: boolean, legendPos: NonNullable<CardViewOptions['legendPosition']>): Parameters<typeof drawMapCanvas>[2] {
    // Derive die pitch from the first die so axis labels show die grid indices.
    const firstDie = currentView.dies[0];
    const diePitchMm = firstDie
      ? { x: firstDie.width, y: firstDie.height }
      : drawOptions.diePitchMm;

    // Hold the right-side reserve constant across mode switches so the wafer
    // doesn't resize when toggling between value and bin modes.
    const hasBinData = !!(hbinDefs?.length || sbinDefs?.length ||
      currentView.dies.some(d => d.hbin != null || d.sbin != null));
    const isRightLegend = legendPos === 'default' || legendPos === 'compact';
    const colorbarReserve = (drawOptions.colorbarWidth ?? 16) + 28;
    const stableRight = hasBinData && isRightLegend
      ? legendPos !== 'default'
        ? Math.max(BIN_LEGEND_W + BIN_LEGEND_MAP_GAP, colorbarReserve)
        : cssW < BIN_LEGEND_ADAPT_FLOATING
          ? 0
          : cssW < BIN_LEGEND_ADAPT_COMPACT
            ? Math.max(BIN_LEGEND_W_COMPACT + BIN_LEGEND_MAP_GAP, colorbarReserve)
            : Math.max(BIN_LEGEND_W + BIN_LEGEND_MAP_GAP, colorbarReserve)
      : undefined;

    return {
      ...drawOptions,
      ...(options.canvasTheme ? { theme: options.canvasTheme() } : {}),
      minRightReserve: showLegend ? stableRight : 0,
      // toCanvas calls this showColorbar, but it gates the whole legend block
      // (colorbar, bin legend, spec legend) — see WaferViewOptions.showLegend.
      showColorbar:    showLegend && (drawOptions.showColorbar ?? true),
      markFailingDies: viewOpts.markFailingDies ?? false,
      legendPosition:  legendPos,
      legendOffset,
      diePitchMm,
      fallbackFormat: viewOpts.fallbackFormat,
      showAxes:  effectiveShowAxes(),
      viewport: viewport ?? undefined,
      activeBin: viewOpts.plotMode === 'metadata' ? viewOpts.highlightMetadataValue : viewOpts.highlightBin,
      afterDies: selectedKeys.size > 0 || locatedKey !== null ? drawAfterDies : undefined,
      hbinDefs,
      sbinDefs,
      metadataFields: drawnMetadataFields() };
  }

  function render(): void {
    if (!onScreen) { drawPending = true; return; }
    drawPending = false;
    const result = drawMapCanvas(canvas, currentView, {
      ...canvasOptions(Math.floor(canvas.clientWidth || canvas.width), viewOpts.showLegend ?? true, viewOpts.legendPosition ?? 'default'),
      hoverBin: hoveredLegendBin });

    binLegendRows = result.binLegendRows;
    legendBoxRect = result.legendBox ?? null;

    // Track the auto-fit viewport on EVERY fitted draw, not just the first.
    // `fittedViewport` is the geometry hit-testing, hover and box select all
    // read back (`currentViewport()`), while the drawn map uses the
    // viewport toCanvas just computed. Those two must never diverge. The fit
    // origin/ppm depend on the colorbar/bin-legend reserve, legend position,
    // axis gutter and legend row count — none of which resize the canvas, so
    // the ResizeObserver cannot be relied on to invalidate this. Caching the
    // first fit forever meant any such change left the selection highlight and
    // the click target drawn tens of px away from the dies they belong to.
    // Only assign on a fitted draw: when `viewport` is set the map is zoomed
    // and `result.viewport` is that zoom, not a fit — writing it here would
    // clobber the zoom clamp's baseline (clampedPpm).
    if (viewport === null) fittedViewport = result.viewport;

    if (isBoxSelecting) drawBoxOverlay();
    syncDrilldownBtn();
  }

  /** The selection fade and outline, then the located die's ring over them. */
  function drawAfterDies(
    ctx: CanvasRenderingContext2D,
    vp: Pick<ViewportTransform, 'originX' | 'originY' | 'ppm'>,
    colours: { background: string; text: string },
  ): void {
    if (selectedKeys.size > 0) drawSelectionOverlay(ctx, vp, colours);
    if (locatedKey !== null) drawLocateRing(ctx, vp, colours);
  }

  // ── Located die ────────────────────────────────────────────────────────────
  // A table row's die, ringed twice (a halo in the background colour under a heavier
  // ring) so it reads on any die colour. Not a selection: nothing else fades.
  function drawLocateRing(
    ctx: CanvasRenderingContext2D,
    vp: Pick<ViewportTransform, 'originX' | 'originY' | 'ppm'>,
    colours: { background: string; text: string },
  ): void {
    dieKeyIndex ??= new Map(currentView.dies.map((d, i) => [getDieKey(d), i]));
    const idx = locatedKey === null ? undefined : dieKeyIndex.get(locatedKey);
    if (idx === undefined) return;
    const pt = currentView.hoverPoints[idx];
    const firstRect = currentView.rectangles[0];
    const hw = firstRect ? (firstRect.width  / 2) * vp.ppm : vp.ppm * 0.5;
    const hh = firstRect ? (firstRect.height / 2) * vp.ppm : vp.ppm * 0.5;
    const cx = vp.originX + pt.x * vp.ppm, cy = vp.originY - pt.y * vp.ppm;
    const r = Math.max(hw, hh) * 1.25 + 5;
    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = colours.background; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = colours.text;       ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  }

  /** Ring `die` and make sure it can be seen: a zoomed-in map returns to the fitted view. */
  /** Ring `die`, on `testNumber` when given (a Dies table row clicked in that test's column). */
  function locateDieOnTest(die: Die, testNumber: number | undefined): void {
    if (testNumber !== undefined) applyOpts({ plotMode: 'value', activeTest: testNumber, highlightBin: undefined });
    locateDie(die);
  }
  function locateDie(die: Die | null): void {
    locatedKey = die === null ? null : getDieKey(die);
    if (die !== null && viewport !== null) { resetZoom(); return; }
    render();
  }
  function clearLocated(): void {
    if (locatedKey === null) return;
    locatedKey = null;
    render();
  }

  // ── Selection highlight overlay ────────────────────────────────────────────
  // Fades the unselected dies towards the map background, so the selected dies
  // (a click, a box, or a finding's region) are the only ones in full colour,
  // then outlines the outer edge of the selection. Selections and findings are
  // drawn the same way.
  function drawSelectionOverlay(
    ctx: CanvasRenderingContext2D,
    vp: Pick<ViewportTransform, 'originX' | 'originY' | 'ppm'>,
    colours: { background: string; text: string },
  ): void {
    dieKeyIndex ??= new Map(currentView.dies.map((d, i) => [getDieKey(d), i]));
    // The one drawing of a selection (selectionOverlay.ts), which a presentation's maps of an item use too.
    drawDieSelection(ctx, vp, currentView, dieKeyIndex, selectedKeys, colours);
  }

  // ── Box select overlay ─────────────────────────────────────────────────────
  function drawBoxOverlay(): void {
    const ctx = canvas.getContext('2d')!;
    const x   = Math.min(boxStart.x, boxEnd.x);
    const y   = Math.min(boxStart.y, boxEnd.y);
    const w   = Math.abs(boxEnd.x - boxStart.x);
    const h   = Math.abs(boxEnd.y - boxStart.y);
    ctx.save();
    // Neutral dark tint, not a hue-based one — same reasoning as
    // drawSelectionOverlay above: a fixed hue (previously blue) washes out
    // against any colour scheme sharing that hue range (viridis, jet,
    // plasma/inferno's dark end).
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, w, h);
    // White-halo + black-core dashed "marching ants" stroke — white and black
    // sit at opposite luminance extremes, so at least one always contrasts
    // against any die fill regardless of the active colour scheme's hue.
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth   = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth   = 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  /** Draw now if this card skipped drawing while off screen (`drawWhenVisible`). */
  function drawPendingNow(): void {
    if (!drawPending) return;
    const wasOnScreen = onScreen;
    onScreen = true;
    render();
    onScreen = wasOnScreen;
  }

  // ── Download PNG ───────────────────────────────────────────────────────────
  /**
   * A copy of the map with its legend beside it, for a map shown without one: the canvas on screen, widened by the
   * legend's column, so the wafer is the size it is on screen and the legend covers none of it.
   */
  function canvasWithLegend(): HTMLCanvasElement {
    const cssW = Math.floor(canvas.clientWidth || canvas.width);
    const copy = ownerDocument.createElement('canvas');
    // Never narrower than the full legend needs: below that width the legend shortens its labels to bare numbers.
    copy.width = Math.max(cssW + BIN_LEGEND_W + BIN_LEGEND_MAP_GAP, BIN_LEGEND_ADAPT_COMPACT);
    copy.height = Math.max(Math.floor(canvas.clientHeight || canvas.height), BIN_LEGEND_MIN_CANVAS_H);
    drawMapCanvas(copy, currentView, {
      ...canvasOptions(copy.width, true, 'default'),
      // The copy is in no page, so it takes the colours of the map it copies.
      theme: options.canvasTheme?.() ?? resolveCanvasTheme(canvas.parentElement ?? canvas),
      legendOffset: undefined });
    return copy;
  }

  function savedImage(): HTMLCanvasElement {
    drawPendingNow();
    if (!options.legendInSavedImage) return canvas;
    // Hidden because the gallery shows one for all cards, or left off by a card too small to hold it.
    const cssW = canvas.clientWidth || canvas.width, cssH = canvas.clientHeight || canvas.height;
    const shown = (viewOpts.showLegend ?? true) && cssW >= BIN_LEGEND_MIN_CANVAS_W && cssH >= BIN_LEGEND_MIN_CANVAS_H;
    return shown ? canvas : canvasWithLegend();
  }

  function downloadPng(): void {
    savedImage().toBlob(blob => {
      if (!blob) return;
      saveImageBlob(blob, mapExportTitle(), exportHooks.onSaveImage);
    });
  }

  // ── Zoom helpers ───────────────────────────────────────────────────────────
  function clampedPpm(newPpm: number): number {
    if (!fittedViewport) return newPpm;
    return Math.max(fittedViewport.ppm * minZoom, Math.min(fittedViewport.ppm * maxZoom, newPpm));
  }

  function zoomAt(cssPx: number, cssPy: number, factor: number): void {
    const vp = viewport ?? fittedViewport;
    if (!vp) return;
    const newPpm     = clampedPpm(vp.ppm * factor);
    const scale      = newPpm / vp.ppm;
    const newOriginX = cssPx - (cssPx - vp.originX) * scale;
    const newOriginY = cssPy - (cssPy - vp.originY) * scale;
    const snapDist   = (fittedViewport?.snapDist ?? 1) / (newPpm / (fittedViewport?.ppm ?? newPpm));
    viewport = { originX: newOriginX, originY: newOriginY, ppm: newPpm, snapDist };
    render();
  }

  function currentViewport(): ViewportTransform | null {
    return viewport ?? fittedViewport;
  }

  // ── Pointer events ─────────────────────────────────────────────────────────
  function onWheel(e: WheelEvent): void {
    if (e.ctrlKey || e.metaKey) {
      // Ctrl/Cmd+scroll or trackpad pinch → zoom toward cursor
      e.preventDefault();
      const rect   = canvas.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    } else if (viewport !== null) {
      // Plain two-finger scroll → pan, but only when already zoomed in.
      // At fit-to-screen (viewport === null) let the event pass through so the
      // page can scroll normally.
      e.preventDefault();
      const vp = currentViewport()!;
      const snapDist = viewport.snapDist;
      viewport = { originX: vp.originX - e.deltaX, originY: vp.originY - e.deltaY, ppm: vp.ppm, snapDist };
      render();
    }
  }

  function pointInRect(px: number, py: number, rect: { x: number; y: number; w: number; h: number }): boolean {
    return px >= rect.x && px < rect.x + rect.w && py >= rect.y && py < rect.y + rect.h;
  }

  function onPointerDown(e: PointerEvent): void {
    keyboardMenuPending = false;
    if (e.button !== 0) return;
    clearLocated();
    if (!currentViewport()) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const px   = e.clientX - rect.left;
    const py   = e.clientY - rect.top;

    if (legendBoxRect && viewOpts.legendPosition === 'floating' && pointInRect(px, py, legendBoxRect)) {
      legendDragPending = true;
      legendDragStart = { x: px, y: py };
      legendOffsetStart = { ...legendOffset };
      return;
    }

    if (spaceHeld && interactMode !== 'pan') {
      spacePanActive = true;
      isPanning  = true;
      panStart   = { x: px, y: py };
      panOrigin  = { x: currentViewport()!.originX, y: currentViewport()!.originY };
      canvas.style.cursor = 'grabbing';
      return;
    }

    if (interactMode === 'zoom' || interactMode === 'select') {
      isBoxSelecting = true;
      boxStart = boxEnd = { x: px, y: py };
      return;
    }
    isPanning = true;
    panStart  = { x: px, y: py };
    panOrigin = { x: currentViewport()!.originX, y: currentViewport()!.originY };
    canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(e: PointerEvent): void {
    const rect  = canvas.getBoundingClientRect();
    const cssPx = e.clientX - rect.left;
    const cssPy = e.clientY - rect.top;

    if (isBoxSelecting) {
      boxEnd = { x: cssPx, y: cssPy };
      scheduleRender();
      return;
    }

    if (legendDragPending) {
      const dx = cssPx - legendDragStart.x;
      const dy = cssPy - legendDragStart.y;
      if (dx * dx + dy * dy > 16) {
        legendDragPending = false;
        draggingLegend = true;
        canvas.style.cursor = 'grabbing';
      }
    }

    if (draggingLegend) {
      legendOffset = {
        x: legendOffsetStart.x + (cssPx - legendDragStart.x),
        y: legendOffsetStart.y + (cssPy - legendDragStart.y) };
      scheduleRender();
      return;
    }

    if (isPanning) {
      const vp       = currentViewport()!;
      const snapDist = viewport?.snapDist ?? fittedViewport?.snapDist ?? 1;
      viewport = {
        originX: panOrigin.x + (cssPx - panStart.x),
        originY: panOrigin.y + (cssPy - panStart.y),
        ppm:     vp.ppm,
        snapDist };
      scheduleRender();
      return;
    }

    const vp = currentViewport();
    if (!vp) return;
    const mx  = (cssPx - vp.originX) / vp.ppm;
    const my  = (vp.originY - cssPy) / vp.ppm;
    const hit = hitTest(mx, my, vp.snapDist);
    const die = hit?.die ?? null;

    const legendRow = binLegendRows.find(row =>
      cssPx >= row.x && cssPx < row.x + row.w && cssPy >= row.y && cssPy < row.y + row.h,
    );
    // Redraw only when the hovered ROW changes, never per mousemove: the whole
    // canvas is repainted, which on a large wafer is far too much work to do
    // for every pointer sample across a legend row.
    setHoveredLegendBin(legendRow ? legendRow.bin : undefined);
    if (legendRow) {
      canvas.style.cursor = 'pointer';
      if (tooltip) {
        const hint = options.onEditBinColor && typeof legendRow.bin === 'number' && (viewOpts.plotMode === undefined || viewOpts.plotMode === 'hardBin' || viewOpts.plotMode === 'softBin') ? ' · right-click to change its colour' : '';
        tooltip.textContent   = (legendRow.label ?? `Bin ${legendRow.bin}`) + hint; // bin names come from input files: text, never HTML
        tooltip.style.display = 'block';
        positionTooltip(tooltip, canvas, e.clientX, e.clientY, { followPointer: true });
      }
      onHover?.(null, e);
      return;
    }

    if (interactMode === 'pan') canvas.style.cursor = die ? 'crosshair' : 'grab';

    if (tooltip) {
      if (die) {
        tooltip.innerHTML = buildHoverText(die, currentView.plotMode, {
          testDefs,
          hbinDefs,
          sbinDefs,
          fallbackFormat: viewOpts.fallbackFormat,
          // Read aggregation context from the built View, not viewOpts: a
          // buildWaferMap({ lotStack }) result carries these on the result
          // (→ currentView.aggrMethod/lotSize), and the caller need not repeat
          // them in viewOptions. Using viewOpts here showed the wrong/missing
          // aggregation method on stacked-map tooltips.
          aggrMethod: currentView.aggrMethod,
          lotSize: currentView.lotSize,
          metadataFields: drawnMetadataFields(),
          // Active test from the built View (authoritative, like plotMode above):
          // in value mode the tooltip leads with it; ignored in bin modes.
          activeTest: currentView.activeTest,
          reticleConfig });
        tooltip.style.display = 'block';
        positionTooltip(tooltip, canvas, e.clientX, e.clientY, { followPointer: true });
      } else {
        tooltip.style.display = 'none';
      }
    }

    onHover?.(die, e);
  }

  function onPointerUp(e: PointerEvent): void {
    const rect  = canvas.getBoundingClientRect();
    const cssPx = e.clientX - rect.left;
    const cssPy = e.clientY - rect.top;
    const multi = e.ctrlKey || e.metaKey;

    // pointer capture suppresses pointerleave while the button is held, so
    // hide the tooltip explicitly if the pointer was released outside the canvas.
    if (tooltip && (cssPx < 0 || cssPy < 0 || cssPx > rect.width || cssPy > rect.height)) {
      tooltip.style.display = 'none';
    }

    if (isBoxSelecting) {
      isBoxSelecting = false;
      boxEnd = { x: cssPx, y: cssPy };
      const dx = cssPx - boxStart.x;
      const dy = cssPy - boxStart.y;
      const vp = currentViewport();

      if (interactMode === 'zoom') {
        // Zoom mode drag: zoom into the drawn box region.
        if (dx * dx + dy * dy < 25) {
          // Tiny drag — treat as step zoom-in at click point.
          zoomAt(cssPx, cssPy, 2);
        } else if (vp) {
          const x1css = Math.min(boxStart.x, boxEnd.x);
          const x2css = Math.max(boxStart.x, boxEnd.x);
          const y1css = Math.min(boxStart.y, boxEnd.y);
          const y2css = Math.max(boxStart.y, boxEnd.y);
          const boxW  = x2css - x1css;
          const boxH  = y2css - y1css;
          if (boxW > 4 && boxH > 4) {
            const canvasW = canvas.clientWidth;
            const canvasH = canvas.clientHeight;
            const scaleX  = canvasW / boxW;
            const scaleY  = canvasH / boxH;
            const scale   = Math.min(scaleX, scaleY);
            const newPpm  = clampedPpm(vp.ppm * scale);
            const actualScale = newPpm / vp.ppm;
            const cx    = (x1css + x2css) / 2;
            const cy    = (y1css + y2css) / 2;
            viewport = {
              originX: canvasW / 2 - (cx - vp.originX) * actualScale,
              originY: canvasH / 2 - (cy - vp.originY) * actualScale,
              ppm:     newPpm,
              snapDist: vp.snapDist / actualScale };
          }
        }
        render();
        canvas.style.cursor = 'crosshair';
        return;
      }

      // Select mode drag.
      if (dx * dx + dy * dy < 25) {
        handleClick(cssPx, cssPy, multi, e);
      } else if (vp) {
        const x1mm = (Math.min(boxStart.x, boxEnd.x) - vp.originX) / vp.ppm;
        const x2mm = (Math.max(boxStart.x, boxEnd.x) - vp.originX) / vp.ppm;
        const y1mm = (vp.originY - Math.max(boxStart.y, boxEnd.y)) / vp.ppm;
        const y2mm = (vp.originY - Math.min(boxStart.y, boxEnd.y)) / vp.ppm;
        const pts = currentView.hoverPoints;
        const boxDies: Die[] = [];
        for (let i = 0; i < pts.length; i++) {
          if (pts[i].x >= x1mm && pts[i].x <= x2mm &&
              pts[i].y >= y1mm && pts[i].y <= y2mm) {
            const d = currentView.dies[i];
            if (d) boxDies.push(d);
          }
        }
        if (multi) {
          for (const d of boxDies) {
            const key = getDieKey(d);
            if (selectedKeys.has(key)) selectedKeys.delete(key);
            else selectedKeys.add(key);
          }
        } else {
          selectedKeys = new Set(boxDies.map(d => getDieKey(d)));
        }
        releaseActiveFinding();
        onSelect?.(selectionAsDies());
      }
      render();
      canvas.style.cursor = 'crosshair';
      return;
    }

    if (legendDragPending) {
      legendDragPending = false;
      handleClick(cssPx, cssPy, multi, e);
      return;
    }

    if (draggingLegend) {
      draggingLegend = false;
      canvas.style.cursor = 'grab';
      return;
    }

    if (!isPanning) return;
    isPanning = false;
    if (spacePanActive) {
      spacePanActive = false;
      canvas.style.cursor = spaceHeld ? 'grab' : (interactMode === 'pan' ? 'grab' : 'crosshair');
      return;
    }
    canvas.style.cursor = interactMode === 'pan' ? 'grab' : 'crosshair';
    const dx = cssPx - panStart.x;
    const dy = cssPy - panStart.y;
    if (dx * dx + dy * dy < 25) {
      handleClick(cssPx, cssPy, multi, e);
    }
  }

  function handleClick(cssPx: number, cssPy: number, multi: boolean, e: PointerEvent): void {
    // Check bin legend hit first — legend rows take priority over die clicks.
    // hardBin/softBin rows toggle the numeric highlightBin; metadata rows
    // (string key) toggle its string analogue, highlightMetadataValue.
    for (const row of binLegendRows) {
      if (cssPx >= row.x && cssPx < row.x + row.w && cssPy >= row.y && cssPy < row.y + row.h) {
        releaseActiveFinding('legend');
        if (typeof row.bin === 'number') {
          applyOpts({ highlightBin: toggleHighlight(viewOpts.highlightBin, row.bin, multi) });
        } else {
          applyOpts({ highlightMetadataValue: toggleHighlight(viewOpts.highlightMetadataValue, row.bin, multi) });
        }
        return;
      }
    }

    if (legendBoxRect && pointInRect(cssPx, cssPy, legendBoxRect)) {
      return;
    }

    const vp = currentViewport();
    if (!vp) return;
    const hit = hitTest((cssPx - vp.originX) / vp.ppm, (vp.originY - cssPy) / vp.ppm, vp.snapDist);
    const die = hit?.die ?? null;

    if (die) {
      onClick?.(die, e);
      const key = getDieKey(die);
      if (multi) {
        // Toggle this die.
        if (selectedKeys.has(key)) selectedKeys.delete(key);
        else selectedKeys.add(key);
      } else if (selectedKeys.size === 1 && selectedKeys.has(key)) {
        // Clicking the only selected die again clears the selection.
        selectedKeys = new Set();
      } else {
        // Replace selection with just this die.
        selectedKeys = new Set([key]);
      }
      releaseActiveFinding();
      onSelect?.(selectionAsDies());
      render();
    } else if (!multi) {
      // Click on empty space clears selection.
      selectedKeys = new Set();
      releaseActiveFinding();
      onSelect?.([]);
      render();
    }
  }

  function selectionAsDies(): Die[] {
    const result: Die[] = [];
    const pts = currentView.hoverPoints;
    for (let i = 0; i < pts.length; i++) {
      const d = currentView.dies[i];
      if (d && selectedKeys.has(getDieKey(d))) result.push(d);
    }
    return result;
  }

  // ── Drilldown ──────────────────────────────────────────────────────────────
  function syncDrilldownBtn(): void {
    if (!btnDrilldown) return;
    btnDrilldown.style.display = drilldownOffered() ? 'flex' : 'none';
    btnDrilldown.ariaLabel = selectedKeys.size > 0 ? 'Charts and tables for the selected dies (or right-click)' : 'Charts and tables for this wafer (or right-click)';
  }

  /** What a drilldown opened now would chart: the selection if there is one,
   *  else the whole wafer — snapshotted, see DrilldownSource. */
  function drilldownSource(): DrilldownSource {
    const facts = {
      waferLabel: mapIdentity(),
      testDefs,
      isLotStack: currentResult.isLotStack,
      wafer: currentResult.wafer,
      passBins,
      ringCount: requireRingCount(currentResult, 'renderWaferMap'),
      activeTest: viewOpts.plotMode === 'value' ? viewOpts.activeTest : undefined,
    };
    return selectedKeys.size > 0
      ? selectionPopulation(selectionAsDies(), facts, currentDies)
      : waferPopulation(currentDies, facts);
  }

  /** Right-click on a finding in the Summary panel: show it on the map if it is not shown, then open the drilldown menu on its dies. */
  function onFindingMenu(id: string, row: HTMLElement, at: { x: number; y: number }): void {
    if (summaryActiveFindingId !== id) row.click();
    const finding = statsNow()?.findings.find(f => f.id === id);
    const keys: readonly string[] | undefined = finding && 'dieKeys' in finding.highlight ? finding.highlight.dieKeys : undefined;
    const same = !!keys && keys.length === selectedKeys.size && keys.every(k => selectedKeys.has(k));
    openDrilldown(at, summaryPanelEl ?? autoSummaryPanelEl ?? canvas, same && finding ? findingPlace(finding) : undefined);
  }

  /**
   * Right-click on a bin's legend entry. Opens on that bin's dies on this wafer; when several bins are filtered in and
   * this is one of them, on all of them, with a row to narrow to this bin. Nothing is selected: the legend filters
   * what is shown, a drilldown is a snapshot of dies.
   */
  function openBinLegendMenu(bin: number, at: { x: number; y: number }): void {
    const kind = viewOpts.plotMode === 'softBin' ? 'soft' : 'hard';
    const edit = options.onEditBinColor;
    const changeColour = edit ? () => edit(bin, kind) : undefined;
    if (!drilldownOffered()) {
      // No chart or table to offer: the legend entry's own menu is just Change colour…, where the host supports it.
      if (changeColour) void import('./drilldown.js').then(({ openChangeColourMenu }) => { if (!destroyed) closeDrilldownMenu = openChangeColourMenu(at, canvas, changeColour); });
      return;
    }
    const lit = asList(viewOpts.highlightBin);
    const bins = lit.length > 1 && lit.includes(bin) ? [...lit] : [bin];
    const share = [{ label: mapIdentity() ?? 'this wafer', dies: currentDies, wafer: currentResult.wafer, passBins, ringCount: requireRingCount(currentResult, 'renderWaferMap') }];
    const source = sourceFromBins(share, kind, bins, testDefs);
    if (!source) return;
    const ctx: DrilldownContext = { ...drilldownCtx, changeColour };
    const own = bins.length > 1 ? sourceFromBins(share, kind, [bin], testDefs) : null;
    if (own) ctx.narrower = { label: `Only ${kind} bin ${bin}`, backLabel: 'All filtered bins', source: own, ctx: drilldownCtx };
    const anchor = canvas;
    void import('./drilldown.js').then(({ openDrilldownMenu }) => {
      if (destroyed) return;
      closeDrilldownMenu = openDrilldownMenu(at, anchor, source, ctx);
    });
  }

  /** Select the dies that are not selected, and deselect those that are. */
  function invertSelection(): void {
    const next = new Set<string>();
    for (const d of currentView.dies) {
      const key = getDieKey(d);
      if (!selectedKeys.has(key)) next.add(key);
    }
    selectedKeys = next;
    releaseActiveFinding();
    onSelect?.(selectionAsDies());
    render();
  }

  function openDrilldown(at: { x: number; y: number }, anchor: HTMLElement, named?: string): void {
    if (!drilldownOffered()) return;
    const over = (options as CardRenderOptions).drilldownSourceOverride?.();
    const own0 = drilldownSource();
    // Named for what was clicked (a finding's region) when that is what the selection holds.
    const label = mapIdentity();
    const source = over?.source ?? (named ? { ...own0, population: label ? `${named} on ${label}` : named } : own0);
    const ctx: DrilldownContext = { ...drilldownCtx, ...over?.ctx };
    if (!over && selectedKeys.size > 0) ctx.onInvertSelection = invertSelection;
    // The override covers dies selected on several wafers; this wafer's own selection is one row away.
    if (over?.narrowable) {
      const own = drilldownSource();
      const n = own.items.reduce((sum, it) => sum + it.dies.length, 0);
      ctx.narrower = { label: `Only this wafer — ${n.toLocaleString()} die${n === 1 ? '' : 's'}`, source: own, ctx: drilldownCtx };
    }
    void import('./drilldown.js').then(({ openDrilldownMenu }) => {
      if (destroyed) return;
      closeDrilldownMenu = openDrilldownMenu(at, anchor, source, ctx);
    });
  }

  /**
   * Right-click (and the ContextMenu key / Shift+F10, and a touch long-press
   * where the platform maps it to `contextmenu`). File-manager convention: on
   * a die outside the selection it selects just that die first; on a selected
   * die or empty space it keeps the selection. With nothing selected, empty
   * space charts the whole wafer. When no chart could exist for this data
   * (`drilldownOffered`), the event is left alone for the browser or host.
   */
  function onContextMenu(e: MouseEvent): void {
    // The canvas owns right-click on itself, like its clicks (see
    // onCanvasClick). When it declines — the legend, a mapless map — the
    // browser's menu is the answer; bubbling on reached a gallery card's
    // handler, which opened the wafer's charts where a single map opens nothing.
    e.stopPropagation();
    const fromKeyboard = keyboardMenuPending;
    keyboardMenuPending = false;
    // A bin's legend entry offers Change colour… whenever the host supports it, even where no chart could be opened.
    const binMode = viewOpts.plotMode === undefined || viewOpts.plotMode === 'hardBin' || viewOpts.plotMode === 'softBin';
    if (!fromKeyboard && options.onEditBinColor && !insightsOpen && binMode && !currentResult.isLotStack) {
      const box = canvas.getBoundingClientRect();
      const lx = e.clientX - box.left, ly = e.clientY - box.top;
      const row = binLegendRows.find(r => lx >= r.x && lx < r.x + r.w && ly >= r.y && ly < r.y + r.h);
      if (row && typeof row.bin === 'number') { e.preventDefault(); openBinLegendMenu(row.bin, { x: e.clientX, y: e.clientY }); return; }
    }
    if (!drilldownOffered() || insightsOpen) return;
    const rect = canvas.getBoundingClientRect();
    if (!fromKeyboard) {
      const cssPx = e.clientX - rect.left;
      const cssPy = e.clientY - rect.top;
      // A bin's legend entry: charts and tables for that bin's dies, no selection involved.
      const legendRow = binLegendRows.find(r => cssPx >= r.x && cssPx < r.x + r.w && cssPy >= r.y && cssPy < r.y + r.h);
      if (legendRow && typeof legendRow.bin === 'number' && !currentResult.isLotStack
          && (viewOpts.plotMode === undefined || viewOpts.plotMode === 'hardBin' || viewOpts.plotMode === 'softBin')) {
        e.preventDefault();
        openBinLegendMenu(legendRow.bin, { x: e.clientX, y: e.clientY });
        return;
      }
      if (legendBoxRect && pointInRect(cssPx, cssPy, legendBoxRect)) return;
      const vp = currentViewport();
      const die = vp ? hitTest((cssPx - vp.originX) / vp.ppm, (vp.originY - cssPy) / vp.ppm, vp.snapDist)?.die : undefined;
      if (die && !selectedKeys.has(getDieKey(die))) {
        selectedKeys = new Set([getDieKey(die)]);
        releaseActiveFinding();
        onSelect?.(selectionAsDies());
        render();
      }
    }
    e.preventDefault();
    const at = fromKeyboard
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: e.clientX, y: e.clientY };
    openDrilldown(at, canvas);
  }

  function onPointerLeave(): void {
    // Otherwise a legend row stays lit after the pointer has left the canvas —
    // the mousemove handler is the only other thing that clears it, and it
    // stops firing at the boundary.
    setHoveredLegendBin(undefined);
    if (tooltip) hideTooltip(ownerDocument);
    onHover?.(null, new MouseEvent('mouseleave'));
    canvas.style.cursor = interactMode === 'pan' ? 'grab' : 'crosshair';
  }

  // The shared singleton tooltip (toolbar.ts) makes a frozen tooltip structurally
  // impossible across instances, but a captured pointer still needs an explicit
  // out: while a pointer is captured (set in onPointerDown) the browser suppresses
  // pointerleave, so a gesture interrupted without a pointerup — pointercancel from
  // the OS/WebView on focus loss, a context menu, a touch gesture — must also reset
  // gesture state (pan/box-select), which the tooltip singleton alone does not do.
  function onPointerCancel(): void {
    isPanning         = false;
    spacePanActive    = false;
    isBoxSelecting    = false;
    legendDragPending = false;
    draggingLegend    = false;
    if (tooltip) hideTooltip(ownerDocument);
    onHover?.(null, new MouseEvent('mouseleave'));
    canvas.style.cursor = interactMode === 'pan' ? 'grab' : 'crosshair';
    render();
  }

  // ── Hit testing ────────────────────────────────────────────────────────────
  function hitTest(mx: number, my: number, snapDist: number): { die: Die; index: number } | null {
    const pts  = currentView.hoverPoints;
    const rcts = currentView.rectangles;

    // First pass: exact rectangle containment — handles partial dies whose
    // centres lie outside the wafer and would otherwise snap to a neighbour.
    for (let i = 0; i < rcts.length; i++) {
      const r = rcts[i];
      if (Math.abs(mx - r.x) <= r.width / 2 && Math.abs(my - r.y) <= r.height / 2) {
        const die = currentView.dies[i];
        return die ? { die, index: i } : null;
      }
    }

    // Second pass: nearest-centre fallback for clicks in the kerf gap.
    let bestDie: Die | null = null;
    let bestIndex = -1;
    let bestDist = snapDist * snapDist;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - mx, dy = pts[i].y - my;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist) { bestDist = d2; bestDie = currentView.dies[i] ?? null; bestIndex = i; }
    }
    return bestDie ? { die: bestDie, index: bestIndex } : null;
  }

  // ── ResizeObserver ─────────────────────────────────────────────────────────
  // Constructed via the OWNER window's ResizeObserver class, not the bare
  // global — same bug class as the rAF/matchMedia fixes above. A gallery card
  // detached into its own popup window has its DOM built by JS running in the
  // OPENER's realm, so an unqualified `new ResizeObserver(...)` resolves to
  // the opener's constructor — and observations made through it appear to
  // stay tied to the opener's rendering/delivery lifecycle rather than the
  // popup's, so notifications for layout changes IN the popup only get
  // delivered once something in the OPENER's document triggers a frame (e.g.
  // the user moving the mouse there). Constructing through the popup's own
  // `ownerWindow.ResizeObserver` ties delivery to the popup's own lifecycle.
  const resizeObserver = new ownerWindow.ResizeObserver(() => {
    fittedViewport = null;
    viewport = null;
    render();
  });
  resizeObserver.observe(canvas);

  // ── Unrenderable-container guard ───────────────────────────────────────────
  // The canvas fills its container, so the container must have a resolved height.
  // The acute failure is a flex/grid child whose ancestors never resolve a height:
  // the container stays 0-tall, the canvas can't get a height from it, and the map
  // is invisible or oscillates — the commonest embedding mistake. We own validity
  // here, so we warn with the fix. We only warn when the caller did NOT pass an
  // intrinsic `height` (that path is self-resolving) and the container both started
  // at zero height and is still flat after layout settles (a bare block-flow div is
  // fine — it grows to the canvas — so pre-layout zero alone is not enough).
  if (options.height == null && containerHeightBefore <= 0) {
    nextFrame(() => nextFrame(() => {
      if (container.clientHeight > 0) return; // resolved after layout — all good
      console.warn(
        '[wafermap] The map container has zero height, so the map cannot render. ' +
        'renderWaferMap fills its container — give the container a resolved height: ' +
        'an explicit CSS `height` (e.g. 600px), a height-resolved flex/grid parent, ' +
        'or `position:absolute; inset:0`. Alternatively pass `{ height: 600 }` in the ' +
        'render options and the library will size it for you.',
      );
    }));
  }

  // ── DPR change listener (browser zoom / display change) ────────────────────
  // ResizeObserver does not fire when devicePixelRatio changes without a layout
  // size change. Re-register on each change to catch successive zoom steps.
  let dprMediaQuery = ownerWindow.matchMedia(`(resolution: ${ownerWindow.devicePixelRatio}dppx)`);
  const onDprChange = () => {
    dprMediaQuery.removeEventListener('change', onDprChange);
    dprMediaQuery = ownerWindow.matchMedia(`(resolution: ${ownerWindow.devicePixelRatio}dppx)`);
    dprMediaQuery.addEventListener('change', onDprChange);
    render();
  };
  dprMediaQuery.addEventListener('change', onDprChange);

  // ── Colour-scheme change listener (OS light/dark flip) ─────────────────────
  // Canvas chrome colours are resolved from --wmap-* at draw time (canvasTheme.ts
  // / toCanvas). A host that maps those tokens to OS-driven theme variables
  // changes them on a light/dark flip, but nothing re-runs the draw — so
  // re-render to re-resolve the palette. Cheap: one redraw only when the OS
  // scheme actually changes, never per frame.
  const schemeMediaQuery = ownerWindow.matchMedia('(prefers-color-scheme: dark)');
  // The dark form of a gradient is chosen when the view is built, so a flip of the theme rebuilds it when the ground changed.
  const onSchemeChange = () => { if (currentView && currentView.darkTheme !== mapIsDark()) rebuildView(); render(); };
  schemeMediaQuery.addEventListener('change', onSchemeChange);
  // A host that switches its theme by an attribute on <html> changes the same tokens with no OS flip.
  const stopWatchingTheme = watchTheme(ownerDocument, onSchemeChange);

  // ── Window focus loss ──────────────────────────────────────────────────────
  // Alt-tab / app switch (notably in a Tauri WebView) moves the pointer out of
  // the window without firing pointerleave or pointercancel. The shared tooltip
  // would otherwise linger visibly until the next hover reclaims it; hide it now.
  const onWindowBlur = () => { if (tooltip) hideTooltip(ownerDocument); };
  ownerWindow.addEventListener('blur', onWindowBlur);

  // ── Wire canvas events ─────────────────────────────────────────────────────
  function onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) keyboardMenuPending = true;
    if (e.key === 'Escape') clearLocated();
    if (e.key === 'Escape' && selectedKeys.size > 0) {
      selectedKeys = new Set();
      releaseActiveFinding();
      onSelect?.([]);
      render();
    }
    if ((e.key === 'e' || e.key === 'E') && showExpandButton) {
      e.stopPropagation();
      (onExpand ?? openExpandModal)();
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.20);
      } else if (e.key === '-') {
        e.preventDefault();
        zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1 / 1.20);
      } else if (e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    }
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const PAN_STEP = 20;
      const vp = currentViewport();
      if (vp) {
        const snapDist = viewport?.snapDist ?? fittedViewport?.snapDist ?? 1;
        let dx = 0, dy = 0;
        if (e.key === 'ArrowLeft')  { dx =  PAN_STEP; e.preventDefault(); }
        if (e.key === 'ArrowRight') { dx = -PAN_STEP; e.preventDefault(); }
        if (e.key === 'ArrowUp')    { dy =  PAN_STEP; e.preventDefault(); }
        if (e.key === 'ArrowDown')  { dy = -PAN_STEP; e.preventDefault(); }
        if (dx || dy) {
          viewport = { originX: vp.originX + dx, originY: vp.originY + dy, ppm: vp.ppm, snapDist };
          render();
        }
      }
      if (e.key === ' ' && !spaceHeld) {
        e.preventDefault();
        spaceHeld = true;
        if (interactMode !== 'pan') canvas.style.cursor = 'grab';
      }
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (e.key === ' ') {
      spaceHeld = false;
      if (spacePanActive) {
        isPanning = false;
        spacePanActive = false;
      }
      canvas.style.cursor = interactMode === 'pan' ? 'grab' : 'crosshair';
    }
  }

  canvas.style.cursor = 'crosshair';
  canvas.setAttribute('tabindex', '0'); // make canvas focusable for key events
  canvas.addEventListener('wheel',        onWheel,       { passive: false });
  canvas.addEventListener('pointerdown',  onPointerDown);
  canvas.addEventListener('pointermove',  onPointerMove);
  canvas.addEventListener('pointerup',    onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointercancel', onPointerCancel);
  const onDblClick = () => resetZoom();
  canvas.addEventListener('dblclick',     onDblClick);
  canvas.addEventListener('keydown',      onKeyDown);
  canvas.addEventListener('keyup',        onKeyUp);
  canvas.addEventListener('contextmenu',  onContextMenu);
  // Always stop propagation — prevents canvas interactions (bin legend clicks,
  // die clicks, pan gestures) from bubbling to parent containers such as a
  // gallery card's click-to-modal handler.
  const onCanvasClick = (e: MouseEvent) => { e.stopPropagation(); };
  canvas.addEventListener('click', onCanvasClick);

  // ── Initial render ─────────────────────────────────────────────────────────
  // Reading clientWidth forces a synchronous layout flush, giving us the real
  // size immediately even if the canvas was just appended. This avoids the
  // async ResizeObserver round-trip (which would delay first paint by 1+ frames).
  void canvas.clientWidth;
  render();
  refreshMaplessPanel?.();

  // ── Controller ─────────────────────────────────────────────────────────────
  function resetZoom(): void {
    fittedViewport = null;
    viewport = null;
    render();
  }

  function openGuideWindow(section?: string): void {
    import('./userGuideHtml.js').then(m => openUserGuideWindow(
      { buildWaferMap, renderWaferMap, renderWaferGallery: undefined, analyzeWaferMap },
      m.USER_GUIDE_HTML,
      userGuideExtension,
      container,
      section,
    ));
  }
  // A card's "How to read this" link opens this renderer's guide (its host's extension) while it is mounted.
  const unregisterGuideOpener = registerGuideOpener(section => openGuideWindow(section));

  // Once, after every optional piece of chrome has had its chance to mount:
  // with neither a toolbar nor an identity, none of the call sites above ever
  // runs, and the row would keep its default `flex` — which is exactly the
  // empty-band case this is here to prevent.
  syncChromeRowVisibility();
  // A filter the host restored is applied as soon as the filter has loaded.
  if (insightsEnabled && insightsOpts?.filter !== undefined) void ensurePageFilter();

  return {
    setResult(newResult: WaferMapResult): void {
      currentResult = newResult;
      wafer         = newResult.wafer;
      // In place: the drilldown and Insights hold this list.
      passBins.splice(0, passBins.length, ...requirePassBins(newResult, 'setResult'));
      sourceDies    = newResult.dies;
      currentDies   = deriveDies();
      hbinDefs      = newResult.hbinDefs;
      sbinDefs      = newResult.sbinDefs;
      testDefs      = newResult.testDefs;
      metadataFields = newResult.metadataFields;
      reticles      = newResult.reticles?.length ? newResult.reticles : undefined;
      reticleConfig = newResult.reticleConfig;
      dataAxisFlip  = newResult.dataAxisFlip;
      resultIsLotStack = newResult.isLotStack;
      resultAggrMethod = newResult.aggrMethod;
      resultLotSize    = newResult.lotSize;
      refreshMetadataBadge();
      rebuildView();
      render();
      refreshFilterBand();
      if (summaryPanelEl) renderSummaryPanel();
      if (insightsOpen) insightsTab?.render();
    },

    setOptions(partial: Partial<CardViewOptions>): void {
      syncOpts(partial);
    },

    getOptions(): CardViewOptions {
      return { ...viewOpts };
    },

    resetZoom,

    setSelection(dies: Die[]): void {
      selectedKeys = new Set(dies.map(d => getDieKey(d)));
      render();
    },

    getSelectedDies: () => selectionAsDies(),

    clearSelection(): void {
      selectedKeys = new Set();
      releaseActiveFinding();
      onSelect?.([]);
      render();
    },

    setFindingsNotice(notice: FindingsNotice | undefined): void {
      hostFindingsNotice = notice;
      refreshSummaryPanels();
    },

    setStatsSummary(summary: StatsSummary | undefined): void {
      applyStatsSummary(summary);
    },


    closeSummaryPanel(): void {
      setSummaryPanelOpen(false);
    },

    getExportTitle(): string {
      return mapExportTitle();
    },

    getSaveImageHook(): SaveImageHandler {
      return exportHooks.onSaveImage;
    },

    locateDie,

    getSaveTextHook(): SaveTextHandler {
      return exportHooks.onSaveText;
    },

    drawPendingNow,
    redraw: scheduleRender,
    getSavedImage: savedImage,

    getBinColors(): BinColors {
      return currentView.binColors;
    },

    setSummaryVisible(visible: boolean): void {
      summaryToggleAllowed = visible;
      refreshSummaryButton();
    },

    setViewControlsVisible(visible: boolean): void {
      if (sceneControlsEl) sceneControlsEl.style.display = visible ? 'flex' : 'none';
      if (paletteInChromeRow) paletteInChromeRow.style.display = visible ? 'flex' : 'none';
      if (btnView) btnView.style.display = visible && !insightsOpen && !isMapless ? 'flex' : 'none';
      if (btnExport) btnExport.style.display = 'none';
      viewControlsShown = visible;
      if (visible) syncExportBtn?.();
      paintExpand();
      applyChromeMode();
    },

    setExpandVisible(visible: boolean): void {
      setExpandShown(visible);
    },

    openUserGuide: () => openGuideWindow(),

    setInsightsOpen(open: boolean): void {
      setInsightsOpen(open);
    },

    destroy(): void {
      destroyed = true;
      unregisterGuideOpener();
      plotStore.flush();
      for (const run of panelRuns.values()) run.cancel();
      panelRuns.clear();
      modalHandle?.close();
      tbGetOpenMenu?.()?.remove();
      if (tbCloseOpenMenu) ownerDocument.removeEventListener('click', tbCloseOpenMenu, true);

      canvas.removeEventListener('wheel',        onWheel);
      canvas.removeEventListener('pointerdown',  onPointerDown);
      canvas.removeEventListener('pointermove',  onPointerMove);
      canvas.removeEventListener('pointerup',    onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('dblclick',     onDblClick);
      canvas.removeEventListener('keydown',      onKeyDown);
      canvas.removeEventListener('keyup',        onKeyUp);
      canvas.removeEventListener('contextmenu',  onContextMenu);
      closeDrilldownMenu?.();
      canvas.removeEventListener('click',        onCanvasClick);
      resizeObserver.disconnect();
      visibilityObserver?.disconnect();
      dprMediaQuery.removeEventListener('change', onDprChange);
      schemeMediaQuery.removeEventListener('change', onSchemeChange);
      stopWatchingTheme();
      ownerWindow.removeEventListener('blur', onWindowBlur);
      disposeOverlayZ();
      // The tooltip is the shared document-level singleton — never destroy it
      // (other instances may still use it). Just hide it; if this instance had
      // moved it into a modal, openOverlay's close() already re-homed it to
      // <body> before this destroy() runs.
      if (tooltip) hideTooltip(ownerDocument);
      toolbar?.remove();
      if (summaryPanelWrapper) {
        summaryPanelWrapper.parentElement?.insertBefore(mapColEl, summaryPanelWrapper);
        summaryPanelWrapper.remove();
      }
      if (autoSummaryPanelWrapper) {
        autoSummaryPanelWrapper.parentElement?.insertBefore(mapColEl, autoSummaryPanelWrapper);
        autoSummaryPanelWrapper.remove();
      }
      mapColEl.remove();
      canvas.style.cursor = '';
      insightsTab?.destroy();
      metadataBadge?.destroy();
      outerFrame.remove();
    } };
}
