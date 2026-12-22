// Guards against bundle size regressions and accidental static imports of heavy modules.
// Thresholds are set at ~20% above current baselines — update deliberately when the library grows.
//
// Current baselines (gzipped):
//   wafermap (root):          ~37 KB
//   wafermap/render (initial): ~88 KB  (userGuideHtml deferred — must not appear in initial chunk)
//   2026-07-10: raised from ~62 KB after capability/boxplot gained per-panel
//   grouping UI (restrict dropdown, drill-in-place, back button) — legitimate
//   library growth, not bloat.
//   2026-07-12: raised from ~75 KB after the Analysis tab chart suite, plus
//   the user-guide window and gallery card detach gaining real-window
//   support (window.open with fallback) and live --wmap-* theme resync —
//   legitimate library growth, not bloat.
//   2026-07-28: root raised from 41 KB after the affine display-transform
//   primitives, the shared core/utils helpers, and the wafer-geometry
//   contradiction warning — legitimate library growth, not bloat.
//   2026-08-16: render threshold raised 106 KB -> 130 KB (measured ~106 KB at
//   the time) after the coordinate-less die/wafer support — buildDieListSection,
//   the mapless-summary panel (bin breakdown / histogram), and the map's "no
//   position data" footer — legitimate library growth, not bloat.
//   2026-08-30: root raised 44 KB -> 48 KB (measured ~43 KB at the time) after
//   the stats package gained the wafer-to-wafer trend builder (trend.ts) and the
//   per-test pass-rate-by-group builder (testPassRate.ts), plus the shared
//   pearson helpers correlation.ts now exports — legitimate library growth, not
//   bloat. The chart panels themselves are in /render, not the root.
//   2026-09-02: render BASELINE dropped ~128 KB -> ~104 KB (threshold unchanged
//   at 130 KB) by deferring the Insights chart suite the same way the user guide
//   was already deferred — dynamic import in renderWaferMap/renderWaferGallery's
//   `ensureInsightsTab`. `insights` is opt-in and off by default, so ~25 KB
//   gzipped of chart code was being downloaded by every consumer to render a
//   wafer map they might never chart. This is the first entry here that moves
//   the baseline DOWN; the threshold's headroom went from ~2% to ~25%.
//   Note the measurement had to change with it: this file bundles to one file,
//   so a dynamic import is inlined unless the module is stubbed — `stubInsights`
//   models the split the same way `stubGuide` always has, and
//   'insightsTab is not statically imported' is what actually holds it in place.
//   2026-09-14: root raised 48 KB -> 52 KB (measured 48,208 bytes at the time).
//   The 0.30.0 correctness work had already taken the root to 47,967 — 33 bytes
//   of headroom: pass bins and ring count carried per wafer on the result
//   (core/passBins.ts, resolveBinColorsByWafer, the ring-count validation) and
//   the removed-option warnings. The remaining 241 bytes are the deprecation
//   notices on valueToViridis/valueToGreyscale/getValueColorScheme
//   (renderer/deprecate.ts), which leave again when those names are removed —
//   legitimate library growth, not bloat.
//   2026-09-16: root raised 52 KB -> 56 KB (measured 52,685 bytes at the time).
//   0.30.1 added the supported replacements for exports deprecated in 0.30.0:
//   capability, tester-verdict pass rates and ring/quadrant yield now come back
//   from analyzeWaferMap/analyzeWaferLot (stats/summaryFigures.ts, pulling the
//   capability, pass-rate and region builders into analysis), the result-based
//   report builders, binColorsForMaps and the layout-only buildWaferMap. Much of
//   the chart-builder code was already in the root; what is new is that analysis
//   now reaches it. Legitimate library growth, not bloat.
//   2026-09-24: root raised 62 KB -> 66 KB (measured 62,044 bytes at the time).
//   STDF value rules on input: the `input-values-outside-stdf` checks, retests
//   resolved by `supersedes` and by part ID (with the default-part-ID rule),
//   spec limits kept apart from test limits in capability and the test-def
//   merge, and exclusive limit comparison. Legitimate library growth, not bloat.
//   2026-09-27: render raised 130 KB -> 134 KB (measured 130,268 bytes; 127,182
//   before). Lot regional findings tested on all wafers' data combined (Stouffer
//   Z, with the wafer analysis's gates, collapse and opposite-region re-test,
//   in analyzeWaferLot — which the gallery's lot panel and report already pull
//   in), zero-background and pass-rate effect sizes, the selection fade/outline
//   drawn under the legend, and multi-value legend highlighting. Legitimate
//   library growth, not bloat.
//   2026-09-30: render raised 134 KB -> 138 KB (measured 134,258 bytes; 130,268
//   at the last entry). The lot's spatial pattern decided from the stacked wafers
//   (stats/lotPattern.ts, with the binomial and Benjamini–Hochberg helpers), lot
//   findings that merge adjacent sectors, quadrants and rings, and a sector run
//   and quadrant over the same angles reported once — all in analyzeWaferLot,
//   which the gallery's lot panel and report already pull in. Legitimate library
//   growth, not bloat.
//   2026-10-01: render raised 138 KB -> 143 KB (measured 139,101 bytes; 134,258
//   at the last entry). The results synthesis (stats/synthesis.ts) and the report
//   layer that draws it — severity meters, tinted and barred table cells, the
//   contents line — in the report builders the gallery's lot panel and the Summary
//   panel's report button already pull in. Legitimate library growth, not bloat.
//   2026-10-01 (later): render threshold lowered 143 KB -> 130 KB (measured 124,119
//   bytes; 139,101 at the entry above). The report builders (renderSummaryReport.ts
//   and the markup and stylesheet behind it) are loaded when a report is opened, by
//   a dynamic import in the Summary panel's report button and the gallery's, not
//   with the map. `stubReport` models the split here, and 'the report builders are
//   not statically imported' holds it in place. The root bundle still contains them:
//   `renderWaferReportHtml` and `renderLotReportHtml` are public exports.
//   2026-10-03: render raised 130 KB -> 132 KB (measured 130,250 bytes; ~129.8 KB at the entry above). The
//   Map | Insights switch (viewSwitch.ts), the Summary edge tab (summaryRail.ts) and the compact "What stands
//   out" list. Legitimate library growth, not bloat.
//   2026-10-04: render raised 132 KB -> 134 KB (measured 132,193 bytes; 130,250 at the last entry). The Summary
//   panel's Data tables button and the fitted metadata strip, the card selection override and the gallery's
//   "select the same dies on every wafer" toggle. The tables themselves (dataTab.ts, the virtual table, the CSV
//   writer) are lazy and stubbed here. Legitimate library growth, not bloat.
//   2026-10-18: root raised 227,000 -> 235,000 minified (measured 228,814; 220,247 at the last entry). The plot
//   filters' shared evaluator and condition text, and the results synthesis ranking parametric signals (shifts,
//   drifts, spreads too wide for their limits) with yield loss. Legitimate library growth, not bloat.
//   2026-10-18 (later): root raised 235,000 -> 244,000 minified (measured 236,568; 228,814 at the last entry). The
//   results synthesis finds a split's test shift with the wafer-as-unit group comparison (Welch, Kruskal–Wallis,
//   Benjamini–Hochberg), so the t, F and chi-square tails now ship with the data layer. Legitimate library growth.
//   2026-10-18: render raised 449,000 -> 462,000 minified (measured 449,167; 435,551 at the last entry). The plot
//   filter line on cards, What stands out's signals, charts, Chart links and split shifts (the synthesis rides in the
//   Summary panel, which is first paint). Legitimate library growth.
//   2026-10-27: render raised 462,000 -> 470,000 minified (measured 462,005; 449,167 at the last entry). The PAT verdict mode,
//   the Enter key in a long list's filter box, the gallery's column keys and the 6 px card sizing. Legitimate library growth.
//   Each line above states the THRESHOLD move; the inline comment on each entry
//   states what was actually measured when it was set. Keep both — reading only
//   one of them is how "raised from ~88 KB" ended up next to a 130_000 value.

import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { gzipSync } from 'zlib';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');

// Budgets are minified bytes before compression. Gzip output varies with the Node build's zlib (CI's gzips the same
// bundle ~0.5% larger than a developer machine's), so a gzipped budget set close to the measured size passes in one
// place and fails in the other. Minified bytes are the same everywhere. The gzipped size is reported in the failure
// message, since that is what a consumer downloads. Each budget keeps ~3% over the measured size, so ordinary feature
// work does not need a raise; the lazy-import tests below are what catch a heavy module landing in the chunk.
// Gzipped sizes in the history above are the earlier measure.
//   2026-11-05: root raised 244,000 -> 257,000 minified (measured 249,837; 236,568 at the 2026-10-18 entry), render raised
//   470,000 -> 486,000 (measured 472,191; 462,005 at the 2026-10-27 entry). What stands out compares groups of wafers on yield and
//   the weakest ring as well as on tests, reads each set of groups after allowing for the strongest other one (the shared
//   stats/groupEffects module, also used by What divides yield and the example plots), merges fields that group the wafers
//   identically, and lists a possible, not confirmed tier. Together with the work already in the tree (the Insights demo lot's
//   equipment fields and the Chart gallery's new pages). Legitimate library growth.
//   2026-11-11: root raised 257,000 -> 267,000 minified (measured 259,037; 89.7 KB gzipped). What stands out became the one
//   list of what was found: each item holds its evidence (the findings on its dies, its mirror and what it explains), a band of
//   small items holds every strong finding under the floor and each wafer's own defects on a lot, and a repeated lot finding
//   carries its dies; the pattern classifier is tested against chance (permutationNull.ts). Legitimate library growth.
//   2026-11-18: render raised 486,000 -> 511,000 minified (measured 495,996; 472,191 at the 2026-11-05 entry; 167.5 KB
//   gzipped). The Summary panel's lot-at-a-glance sections (the wafer strip, where the dies go, failing tests, test sites,
//   on the wafer), Worth a look ranked by cost, the failing-tests view, the analysis's cost for every item kind and its
//   site items, and the earlier unreleased work (the mode button's name, the importance marks). Legitimate library growth.
//   2026-11-18: root raised 267,000 -> 273,000 minified (measured 267,137; 259,037 before; 92.2 KB gzipped). The report
//   builders write the wafer and lot reports as sections of blocks for any writer (the HTML report, the slide deck), with
//   a title page's facts, the data details and the maps a deck draws, and the same batch's Summary panel work.
//   2026-11-19: root raised 273,000 -> 278,000 minified (measured 274,976; 94.8 KB gzipped). A presentation's map settings
//   (bins, maps to a slide, order), its Stacked fails and test value maps (reportMaps.ts, built by the gallery's own stack
//   builders in renderer/stacks.ts), the tests a presentation names and its group comparison's one-wafer rule. The report
//   builders are in the root entry, so their figures are too. Legitimate library growth.
//   2026-11-20: root raised 278,000 -> 297,000 minified (measured 293,076; 101.1 KB gzipped). The ready-made presentations
//   (presentationPresets.ts) and their own sections (presentationSections.ts: a slide per Worth a look item with its chart and
//   maps, what compared, what divides yield, the tests behind the bins, the test sites), the Overview's figures and sentences
//   they share with Insights (overview.ts) and the item ranking shared with the Summary panel (worthItems.ts). Legitimate
//   library growth.
//   2026-11-20: root raised 297,000 -> 301,000 minified (measured 298,067; 102.7 KB gzipped). A presentation's own layout of
//   the report: a group comparison of charts per wafer field, item labels, per-wafer yield drawn for each part, the slide
//   title's second line. Legitimate library growth.
//   2026-11-20: root raised 301,000 -> 307,000 minified (measured 303,295; 104.5 KB gzipped). The slide contract: a table
//   fitted to a slide with what it leaves out described (fitTable), the findings and items capped and counted, statement
//   slides, Findings by wafer as one table. Legitimate library growth.
//   2026-11-25: root raised 307,000 -> 312,000 minified (measured 308,514; 106.8 KB gzipped). Five data colour schemes
//   (a full set of stops each, with a bin palette of up to 23 colours) replace two registries of one scheme each.
//   2026-11-25: render (initial) raised 511,000 -> 516,000 (measured 511,984; 173.2 KB gzipped): the five schemes' stops and
//   bin palettes, the rating key's breakpoints and ticks, the Data colours menu's swatch strips, and the bin-colour hook
//   (Change colour… on a legend entry or chart chip).
//   2026-11-26: render (initial) raised 516,000 -> 526,000 (measured 521,504; 176.7 KB gzipped; 514,426 before): the
//   chrome row (one surface, its zones and the step-by-step fit), View ▾ and Export ▾, and two icons. No new module
//   reaches the initial chunk; the Summary report and tables stay loaded on demand.
//   2026-11-28: render (initial) raised 526,000 -> 532,000 (measured 526,092; 178.3 KB gzipped): the View menu's one-line choices,
//   the field list card and the strip fitted to the room the row has, Greyscale, the chrome row's held fit step, and bar
//   values turned upward. All in the initial chunk because the top row is.
//   2026-11-30: render (initial) raised 532,000 -> 540,000 (measured 535,300; 181.8 KB gzipped): the gallery image's lot
//   legend (composePng.ts, shared with the chart cards' pictures) and the legend a card's saved picture draws for itself.
//   2026-12-02: render (initial) raised 540,000 -> 546,000 (measured about 540,700): the shared Columns choice
//   (cardColumns.ts), and tooltips that say what a control does, show on keyboard focus, can be hovered and close
//   with Escape. No new heavy module reaches the initial chunk.
//   2026-12-22: root raised 312,000 -> 318,000 (measured 314,367; 109.0 KB gzipped): the analysis's t-distribution tests, the
//   outlier test for larger lots and the comparisons that allow for chance.
//   render (initial) raised 546,000 -> 556,000 (measured 551,400; 187.9 KB gzipped): Arrange (galleryArrange.ts), the small maps
//   and the same analysis changes.
//   2026-12-22 (later): render (initial) lowered 556,000 -> 472,000 (measured 457,744; 551,400 at the entry above): the Summary
//   panel's contents, the synthesis behind them and the chart shell load when first used (summaryPanelLoader.ts,
//   stats/synthesisItems.ts, charts/columnKeys.ts). root raised 318,000 -> 326,000 (measured 316,891): the lot model and the
//   die sets.
const THRESHOLDS = {
  'wafermap (root)':            326_000,  // minified bytes — measured 316,891
  'wafermap/render (initial)':  472_000,  // minified bytes — measured 457,744 (156.8 KB gzipped); plot store, the cards' caption, print support and the chrome row (chromeRow.ts, View ▾, Export ▾) included; guide, Insights, drilldown, data tab, report builders and the Summary panel's contents excluded
};

async function bundleSize(entryPoint, plugins = []) {
  const result = await build({
    entryPoints: [entryPoint],
    bundle: true,
    minify: true,
    format: 'esm',
    write: false,
    plugins,
  });
  const code = result.outputFiles[0].contents;
  return { bytes: code.length, gzipped: gzipSync(code).length };
}

/**
 * The Insights chart suite, modelled as the separate chunk it is.
 *
 * These measurements bundle to ONE file, so a dynamic `import()` is inlined
 * rather than split out — which is exactly why the guide is stubbed below
 * rather than trusted to disappear on its own. The suite is loaded on first
 * open (renderWaferMap/renderWaferGallery's `ensureInsightsTab`), and Insights
 * is opt-in and off by default, so a consumer who never enables it never
 * fetches any of it. `insightsTab is not statically imported` below is what
 * actually holds the deferral in place; this stub only keeps the threshold
 * measuring the chunk consumers really download.
 */
const stubInsights = {
  name: 'stub-insights',
  setup(b) {
    b.onResolve({ filter: /insightsTab/ }, () => ({ path: 'insights', namespace: 'insights' }));
    b.onLoad({ filter: /.*/, namespace: 'insights' }, () => ({
      contents: 'export const createInsightsTab = () => ({});',
      loader: 'js',
    }));
  },
};

// Drilldown (drilldown.ts) opens chart panels on a map selection and is loaded
// on first use for the same reason — stubbed here so the threshold measures what
// a consumer downloads up front; the static-import test below holds the deferral.
const stubDrilldown = {
  name: 'stub-drilldown',
  setup(b) {
    b.onResolve({ filter: /\/drilldown\.js$/ }, () => ({ path: 'drilldown', namespace: 'drilldown' }));
    b.onLoad({ filter: /.*/, namespace: 'drilldown' }, () => ({
      contents: 'export const openDrilldownMenu = () => () => {};',
      loader: 'js',
    }));
  },
};

// The Summary panel's chart view (panelChart.ts: the plot card) loads when a chart view is first opened.
const stubPanelChart = {
  name: 'stub-panelchart',
  setup(b) {
    b.onResolve({ filter: /\/panelChart\.js$/ }, () => ({ path: 'panelchart', namespace: 'panelchart' }));
    b.onLoad({ filter: /.*/, namespace: 'panelchart' }, () => ({
      contents: 'export const drawPanelChart = () => () => {};',
      loader: 'js',
    }));
  },
};

// The page filter (pageFilter.ts: the conditions' evaluator, its band and its editor window) loads when a filter
// exists or the Filter button is first used. Stubbed so the threshold measures what is downloaded up front.
const stubPageFilter = {
  name: 'stub-pagefilter',
  setup(b) {
    b.onResolve({ filter: /\/pageFilter\.js$/ }, () => ({ path: 'pagefilter', namespace: 'pagefilter' }));
    b.onLoad({ filter: /.*/, namespace: 'pagefilter' }, () => ({
      contents: 'export const createPageFilter = () => ({});',
      loader: 'js',
    }));
  },
};

// The Data tables (dataTab.ts: the Statistics, Dies and Wafers tables, the virtual table under them
// and the CSV writer) open from the Summary panel's "Data tables" button and from drilldown, and
// load on first use. Stubbed so the threshold measures what is downloaded up front.
const stubDataTab = {
  name: 'stub-datatab',
  setup(b) {
    b.onResolve({ filter: /\/dataTab\.js$/ }, () => ({ path: 'datatab', namespace: 'datatab' }));
    b.onLoad({ filter: /.*/, namespace: 'datatab' }, () => ({
      contents: 'export const renderDataTables = () => ({ el: document.createElement("div"), destroy() {} }); export const renderSelectionTables = renderDataTables;',
      loader: 'js',
    }));
  },
};

// The report builders (renderSummaryReport.ts) are loaded when a report is opened, from the Summary
// panel's report button and the gallery's. Stubbed so the threshold measures the map a consumer
// downloads up front; the static-import test below holds the deferral.
const stubReport = {
  name: 'stub-report',
  setup(b) {
    b.onResolve({ filter: /\/renderSummaryReport\.js$/ }, () => ({ path: 'report', namespace: 'report' }));
    b.onLoad({ filter: /.*/, namespace: 'report' }, () => ({
      contents: 'export const renderWaferReportHtml = () => ""; export const renderLotReportHtml = () => "";',
      loader: 'js',
    }));
    // A host's Report… (reportExport.ts) loads the deck, its pictures and the builders behind it on first use.
    b.onResolve({ filter: /\/reportRun\.js$/ }, () => ({ path: 'run', namespace: 'report-run' }));
    b.onLoad({ filter: /.*/, namespace: 'report-run' }, () => ({
      contents: 'export const contentsOf = () => ({}); export const deckOf = async () => "";',
      loader: 'js',
    }));
  },
};

// The lot analysis the gallery loads when the reader asks for the test-value
// analysis (`import()` in renderWaferGallery). Stubbed for that dynamic import
// only: a static import of it would be a real initial cost and must still count.
const stubLotAnalysisOnDemand = {
  name: 'stub-lot-analysis-on-demand',
  setup(b) {
    b.onResolve({ filter: /\/analyzeWaferLot\.js$/ }, (args) =>
      args.kind === 'dynamic-import' ? { path: 'lot', namespace: 'lot' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'lot' }, () => ({
      contents: 'export const analyzeWaferLotAsync = async () => undefined;',
      loader: 'js',
    }));
  },
};

const stubGuide = {
  name: 'stub-guide',
  setup(b) {
    b.onResolve({ filter: /userGuideHtml/ }, () => ({ path: 'stub', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export const USER_GUIDE_HTML = "";',
      loader: 'js',
    }));
  },
};

// The Summary panel's contents (summaryPanel.ts, with the synthesis behind them) load when a panel is first shown.
const stubSummaryPanel = {
  name: 'stub-summarypanel',
  setup(b) {
    b.onResolve({ filter: /\/summaryPanel\.js$/ }, () => ({ path: 'summarypanel', namespace: 'summarypanel' }));
    b.onLoad({ filter: /.*/, namespace: 'summarypanel' }, () => ({
      contents: 'export function* renderWaferSummaryContentSteps() {} export function* renderLotSummaryContentSteps() {}',
      loader: 'js',
    }));
  },
};

test('wafermap (root) bundle size is within threshold', async () => {
  const { bytes, gzipped } = await bundleSize(resolve(dist, 'index.js'));
  assert.ok(
    bytes <= THRESHOLDS['wafermap (root)'],
    `wafermap root bundle too large: ${bytes} minified bytes, ${gzipped} gzipped (threshold ${THRESHOLDS['wafermap (root)']} minified). Update threshold deliberately if the library has grown.`,
  );
});

test('wafermap/render initial chunk size is within threshold', async () => {
  const { bytes, gzipped } = await bundleSize(resolve(dist, 'packages/canvas-adapter/index.js'), [stubGuide, stubInsights, stubDrilldown, stubDataTab, stubReport, stubPageFilter, stubLotAnalysisOnDemand, stubPanelChart, stubSummaryPanel]);
  assert.ok(
    bytes <= THRESHOLDS['wafermap/render (initial)'],
    `wafermap/render initial chunk too large: ${bytes} minified bytes, ${gzipped} gzipped (threshold ${THRESHOLDS['wafermap/render (initial)']} minified). Check for new static imports of heavy modules.`,
  );
});

test('what loads later is not reached by a static import, through any module', async () => {
  const result = await build({
    entryPoints: [resolve(dist, 'packages/canvas-adapter/index.js')], bundle: true, format: 'esm', write: false, metafile: true, splitting: true, outdir: 'out',
  });
  const inputs = result.metafile.inputs;
  const from = new Map([[Object.keys(inputs).find(k => k.endsWith('dist/packages/canvas-adapter/index.js')), null]]);
  for (const k of from.keys()) for (const i of inputs[k].imports) if (i.kind === 'import-statement' && !from.has(i.path)) from.set(i.path, k);
  for (const late of ['canvas-adapter/summaryPanel.js', 'canvas-adapter/charts/chartShell.js', 'canvas-adapter/insightsTab.js']) {
    const hit = [...from.keys()].find(k => k.endsWith(late));
    assert.ok(!hit, `${late} is imported by ${from.get(hit)}, which loads with every map.`);
  }
  // The synthesis is also behind the public report builders; what a map or a gallery loads must not reach it.
  for (const f of ['renderWaferMap', 'renderWaferGallery']) {
    const seen = new Set([Object.keys(inputs).find(k => k.endsWith(`canvas-adapter/${f}.js`))]);
    for (const k of seen) for (const i of inputs[k].imports) if (i.kind === 'import-statement') seen.add(i.path);
    assert.ok(![...seen].some(k => k.endsWith('stats/synthesis.js')), `${f}.js reaches the synthesis, which loads with the Summary panel.`);
  }
});

test('insightsTab is not statically imported by renderWaferMap or renderWaferGallery', async () => {
  // The chart suite (chartShell, histogram, correlation, boxplot, scatter,
  // capability, trend, testPassRate + insightsTab) is ~28 KB gzipped — 22% of
  // the initial chunk — and `insights` is opt-in, off by default. A static
  // import would make every consumer pay for a feature most never turn on.
  const { readFile } = await import('fs/promises');
  const [mapSrc, gallerySrc] = await Promise.all([
    readFile(resolve(dist, 'packages/canvas-adapter/renderWaferMap.js'), 'utf8'),
    readFile(resolve(dist, 'packages/canvas-adapter/renderWaferGallery.js'), 'utf8'),
  ]);
  const staticImportRe = /^import\s+.*insightsTab/m;
  assert.ok(
    !staticImportRe.test(mapSrc),
    'renderWaferMap.js has a static import of insightsTab — must use dynamic import() instead.',
  );
  assert.ok(
    !staticImportRe.test(gallerySrc),
    'renderWaferGallery.js has a static import of insightsTab — must use dynamic import() instead.',
  );
});

test('the report builders are not statically imported by the Summary panel or the gallery', async () => {
  // renderSummaryReport.ts, with the report markup and stylesheet behind it, is ~17 KB gzipped — 12% of the
  // initial chunk — and is needed only when someone opens a report. A static import would make every
  // consumer pay for it; the panel's report button and the gallery's load it with dynamic import().
  const { readFile } = await import('fs/promises');
  const staticImportRe = /^import\s+(?!type\b).*(renderSummaryReport|reportHtml)\.js/m;
  for (const file of ['summaryPanel', 'renderWaferGallery', 'renderWaferMap', 'toolbar', 'maplessSummary']) {
    const src = await readFile(resolve(dist, `packages/canvas-adapter/${file}.js`), 'utf8');
    assert.ok(!staticImportRe.test(src), `${file}.js has a static import of the report builders — must use dynamic import() instead.`);
  }
  // The report deck behind a host's Report… likewise.
  const exportSrc = await readFile(resolve(dist, 'packages/canvas-adapter/reportExport.js'), 'utf8');
  assert.ok(!/^import\s+(?!type\b).*reportRun\.js/m.test(exportSrc), 'reportExport.js has a static import of reportRun — must use dynamic import() instead.');
});

test('userGuideHtml is not statically imported by renderWaferMap or renderWaferGallery', async () => {
  // Checks source files directly — a static import() would add ~26 KB gzipped to the initial chunk.
  // The import must remain dynamic (import('./userGuideHtml.js')) so it is deferred until help-click.
  const { readFile } = await import('fs/promises');
  const [mapSrc, gallerySrc] = await Promise.all([
    readFile(resolve(dist, 'packages/canvas-adapter/renderWaferMap.js'), 'utf8'),
    readFile(resolve(dist, 'packages/canvas-adapter/renderWaferGallery.js'), 'utf8'),
  ]);
  const staticImportRe = /^import\s+.*userGuideHtml/m;
  assert.ok(
    !staticImportRe.test(mapSrc),
    'renderWaferMap.js has a static import of userGuideHtml — must use dynamic import() instead.',
  );
  assert.ok(
    !staticImportRe.test(gallerySrc),
    'renderWaferGallery.js has a static import of userGuideHtml — must use dynamic import() instead.',
  );
});

test('dataTab is not statically imported by the Summary panel or drilldown', async () => {
  const { readFile } = await import('fs/promises');
  const staticImportRe = /^import\s+(?!type\b).*dataTab/m;
  for (const f of ['summaryPanel.js', 'drilldown.js', 'renderWaferMap.js', 'renderWaferGallery.js']) {
    const src = await readFile(resolve(dist, 'packages/canvas-adapter', f), 'utf8');
    assert.ok(!staticImportRe.test(src), `${f} has a static import of dataTab — must use dynamic import() instead.`);
  }
});

test('drilldown is not statically imported by renderWaferMap or renderWaferGallery', async () => {
  const { readFile } = await import('fs/promises');
  const [mapSrc, gallerySrc] = await Promise.all([
    readFile(resolve(dist, 'packages/canvas-adapter/renderWaferMap.js'), 'utf8'),
    readFile(resolve(dist, 'packages/canvas-adapter/renderWaferGallery.js'), 'utf8'),
  ]);
  const staticImportRe = /^import\s+.*drilldown/m;
  assert.ok(!staticImportRe.test(mapSrc), 'renderWaferMap.js has a static import of drilldown — must use dynamic import() instead.');
  assert.ok(!staticImportRe.test(gallerySrc), 'renderWaferGallery.js has a static import of drilldown — must use dynamic import() instead.');
});
