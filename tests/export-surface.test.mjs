import test from 'node:test';
import assert from 'node:assert/strict';
import * as rootApi         from '../dist/index.js';
import * as coreApi         from '../dist/packages/core/index.js';
import * as rendererApi     from '../dist/packages/renderer/index.js';
import * as statsApi        from '../dist/packages/stats/index.js';
import * as canvasApi       from '../dist/packages/canvas-adapter/index.js';
import * as experimentalCharts from '../dist/packages/experimental/charts.js';

// Snapshots of the intended public API surface for each subpath.
// Any addition or removal breaks this test — update deliberately when the surface changes.

const SNAPSHOTS = {
  // 0.31.0 removed the 74 exports deprecated in 0.30.0 and 0.30.3 (API_REMOVALS.md, Part 2).
  '.' : [
    // Added in 0.30.1 as replacements for deprecated exports (API_REMOVALS.md, Part 2).
    'binColorsForMaps', 'renderLotReportHtml', 'renderWaferReportHtml',
    // Added in 0.30.3 so a host marks derived tests in its own UI exactly as the
    // library does (tsmap's test selector).
    'DERIVED_KEY', 'DERIVED_MARK',
    // Added in the next release so a host shows test limits in their stored digits (tsmap's test selector).
    'fmtExact',
    // Added in the next release so a host's derived-test editor checks an expression as the build does (tsmap).
    'checkDerivedExpression',
    'analyzeWaferLot', 'analyzeWaferLotAsync', 'analyzeWaferMap', 'attributeLabel', 'buildFacetTable', 'buildWaferMap',
    'diePassStatus', 'facetValueOf', 'FACET_NONE_VALUE', 'filterFindings',
    'getDieKey', 'getReticleCell', 'getReticleShot', 'getTestPassStatus', 'hasPosition', 'isYieldEligibleDie',
    // Data colour schemes (0.41): a host adds a scheme to match its own theme, and lists the choices.
    'listDataColorSchemes', 'registerDataColorScheme',
    'listBinColorSchemes', 'listValueColorSchemes', 'mergeTestDefs', 'metadataDisplayValue',
    'registerBinColorScheme', 'registerValueColorScheme', 'resolveValueColorFn',
    'setReportOpener', 'visibleFindings',
    // The plot builder's saved recipes: a host keeps them between sessions and needs the one reader and writer.
    'readPlotsFile', 'writePlotsFile',
    // Saved filters and their file: a host keeps the list between sessions and needs the one reader and writer.
    'readFiltersFile', 'writeFiltersFile',
  ],
  './core': [
    'diePassStatus', 'getDieKey', 'getReticleCell', 'getReticleShot', 'hasPosition', 'isYieldEligibleDie',
    'metadataDisplayValue',
  ],
  // findTestDef / generateTextOverlay / getUniqueTestNumbers / resolveTestNumber were
  // removed from the public surface in 0.22.0 — internal view-pipeline helpers with no
  // documented contract. In-repo callers import them from './buildView.js' directly.
  './renderer': [
    // Added in 0.30.1 as replacements for deprecated exports (API_REMOVALS.md, Part 2).
    'binColorsForMaps',
    // Added in 0.30.3 — see the root entry above.
    'DERIVED_KEY', 'DERIVED_MARK',
    'fmtExact',
    'checkDerivedExpression',
    'buildWaferMap', 'getDieKey', 'getTestPassStatus',
    'listDataColorSchemes', 'registerDataColorScheme',
    'listBinColorSchemes', 'listValueColorSchemes', 'registerBinColorScheme', 'registerValueColorScheme',
    'resolveValueColorFn',
  ],
  './stats': [
    // Added in 0.30.1 as replacements for deprecated exports (API_REMOVALS.md, Part 2).
    'renderLotReportHtml', 'renderWaferReportHtml',
    'analyzeWaferLot', 'analyzeWaferLotAsync', 'analyzeWaferMap', 'attributeLabel', 'buildFacetTable', 'facetValueOf', 'FACET_NONE_VALUE',
    'filterFindings', 'mergeTestDefs', 'setReportOpener', 'visibleFindings',
    'readPlotsFile', 'writePlotsFile',
    // Saved filters and their file: a host keeps the list between sessions and needs the one reader and writer.
    'readFiltersFile', 'writeFiltersFile',
  ],
  './render': [
    'renderWaferMap', 'renderWaferGallery', 'setDetachWindowOpener',
    // A host's Report…: what a report of the loaded maps can hold, and the report as a slide deck (tsmap's Report dialog).
    'reportContents', 'renderReportDeck', 'renderReportSlides', 'presentationPresets', 'combinePresets',
    // Which report section a chart belongs to, for a host's Add to report.
    'chartSection',
    // A host's own menus take wmap's menu keyboard behaviour (arrow keys, Home/End, Enter/Space, Escape/Tab).
    'wireMenuA11y',
    // A host's own controls use wmap's tooltip (tsmap).
    'setHint', 'wireTooltip',
    // Which build is actually running, for a host to show in its own About
    // dialog — the numbers previously only reached a console line, which is not
    // an answer you can give a fab engineer asking why a map looks wrong.
    'WMAP_VERSION', 'WMAP_BUILD_TIME',
    // Warning surfacing. `collectWarnings` is public so a host that turns the
    // built-in UI off (`warnings: { display: false }`) can reproduce exactly the
    // set the library would have shown, rather than re-deriving it from two
    // separate sources and getting the de-duplication subtly different.
    'collectWarnings', 'severityOf',
    // Which view options are preferences, so a host keeps exactly those between
    // sessions by wmap's own classification instead of a hand-kept list that
    // drifts (tsmap's kept four colour keys and missed the rest).
    'WAFER_PREFERENCE_KEYS',
    // The tests a reader pinned to the top of the test pickers, which a host keeps between sessions.
    'getPinnedTests', 'setPinnedTests', 'onPinnedTestsChange',
    // The toolbar's own icon set — exposed so a host rendering its own chrome
    // alongside wmap's can match wmap's iconography instead of copy-pasting
    // SVGs that silently drift on the next redesign.
    'ICONS',
    // In-app modal for report HTML — the Summary panel's "Summary report"
    // button now opens through this by default, no setReportOpener wiring
    // required just to view a report.
    'openReportModal',
    // Opens the same guide window WaferMapController/GalleryController's own
    // openUserGuide() opens, but with no live render required — for a host
    // whose help entry point must also work before anything is loaded.
    'openWaferMapGuide',
  ],
};

// EXPERIMENTAL entries, each on a subpath of its own and in no other: not public API, so not in SNAPSHOTS above and not
// something the docs list (scripts/check-api-claims.mjs reads only SNAPSHOTS). They are pinned here all the same, so a name
// cannot join or leave one without a deliberate edit. Plots over a table of rows (a wafer summary, orders by region): the
// plots tab over it, or chosen charts alone (packages/experimental/charts.ts); it may change or go.
const EXPERIMENTAL_SNAPSHOTS = {
  './experimental/charts': ['renderChartsTab', 'renderCharts'],
};

const MODULES = {
  '.'          : rootApi,
  './core'     : coreApi,
  './renderer' : rendererApi,
  './stats'    : statsApi,
  './render'   : canvasApi,
  './experimental/charts': experimentalCharts,
};

for (const [subpath, expected] of Object.entries({ ...SNAPSHOTS, ...EXPERIMENTAL_SNAPSHOTS })) {
  const sorted = [...expected].sort();
  test(`${subpath} export surface is stable`, () => {
    const actual  = Object.keys(MODULES[subpath]).sort();
    const added   = actual.filter((n) => !sorted.includes(n));
    const removed = sorted.filter((n) => !actual.includes(n));
    assert.deepEqual(
      { added, removed },
      { added: [], removed: [] },
      `${subpath} API surface changed.\n  Added:   ${added.join(', ') || 'none'}\n  Removed: ${removed.join(', ') || 'none'}`,
    );
  });
}
