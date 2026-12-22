---
description: "Live interactive wafermap demos: findings, galleries, Insights charts, filters and integration examples, each a standalone page in your browser."
---

# Examples

Live interactive demos. Each opens a standalone page rendered in the browser.

**Deciding whether wafermap fits?** Start with *Start here* and *Reading a wafer and a lot*: what an engineer gets from a map built with it, most of which needs no code beyond the render call. **Building with it?** *Start here* also holds the two smallest examples, and *Your data* and *Display and interaction* each demonstrate live what the matching [Developer Guide](../guide.md) section explains: the guide is the narrative, these are the working code.

**Just want to open your own files?** [tsmap](https://wafertools.github.io/tsmap/) is a finished application built on this library, and it [runs in your browser](https://wafertools.github.io/tsmap/app/) with nothing uploaded.

**Run these on your own machine.** Every example on this page ships in the [downloadable examples package](https://wafertools.github.io/wafermap/wafermap-examples.zip) — unzip it, start the bundled server, and edit them locally. The library is included, so almost all of them work offline with nothing to install; the two that fetch another package (Opening an STDF file, and the Plotly.js comparison) say so.

The examples import the library as `wafermap`, a short name set at the top of each page. In your own project, install and import `@wafertools/wafermap`.

Some pages cover several related topics; those links point at the relevant section of the page.

## Start here

- [Showcase — four lots, start to finish](showcase.html) — four lots, each with a problem in it, and the steps an engineer takes from the headline to the dies behind it: findings, selection across wafers, charts of a selection, Insights and reports — start here if you are deciding whether wafermap fits your problem
- [Your first wafer map](first-map.html) — minimal two-call example, no CSV · [Guide: Your first wafer map](../guide.md#your-first-wafer-map)
- [Loading CSV data](csv-data.html) — parse and map real columnar data · [Guide: Loading real data from a CSV](../guide.md#loading-real-data-from-a-csv)
- [Opening an STDF file](open-stdf.html) — read an STDF or ATDF file in the browser with `@wafertools/testdata-parser` and draw its wafers (needs an internet connection) · [Guide: Loading real data from a CSV](../guide.md#loading-real-data-from-a-csv)

## Reading a wafer and a lot

- [Summary panel](statistics.html#summary-panel) — persistent metadata and stats sidebar docked beside the map · [Guide: Summary panel](../guide/findings.md#summary-panel)
- [Statistical findings](statistics.html#findings) — ring, quadrant, cluster, edge-arc analysis on a single wafer · [Guide: Adding statistical findings](../guide/findings.md#adding-statistical-findings)
- [Lot gallery](lot.html#lot-gallery) — card grid of multiple wafers with shared controls and stacked modes · [Guide: Building a lot gallery](../guide/galleries.md#building-a-lot-gallery)
- [Lot-level findings](lot.html#lot-findings) — cross-wafer trend detection with `analyzeWaferLot` · [Guide: Lot-level statistical findings](../guide/galleries.md#lot-level-statistical-findings)
- [Lot-stack spatial analysis](lot.html#lot-stack) — mean/median/stddev maps aggregated across a lot · [Guide: Recipes](../guide/recipes.md#recipes)
- [A whole lot on one screen](whole-lot.html) — 25 wafers as small maps, sorted by yield or grouped by split with Arrange · [Guide: Arranging the cards](../guide/galleries.md#arranging-the-cards)
- [Chart gallery](insights.html) — every chart and table the library draws, live on one lot, with no charting library to add: the built-in charts on the Insights tabs, one of each chart type in My charts, and the tables behind them · [Guide: The Insights tab](../guide/galleries.md#the-insights-tab)
- [Charts, tables and attributes](insights-plots.html) — the My charts tab kept by the host with `insights.plots` and `onPlotsChange`, the Data tab, drilldown, and your own names for wafer attributes with `attributes` · [Guide: Saved charts, the Data tab and attribute names](../guide/galleries.md#saved-charts-the-my-charts-tab-kept-by-the-host)
- [Charting a selection](drilldown.html) — right-click a cluster, a finding, a bin, a wafer or a chart mark for charts and tables of just those dies, on one wafer or across a lot, with nothing to wire · [User guide: Charting dies and wafers](../user-guide.md#44-charting-dies-and-wafers)
- [Filtering wafers and dies](filters.html) — one filter for the gallery, a single map and Insights, kept by the host with `insights.filter` and `onFilterChange`; filters saved by name with `savedFilters`, and a hand-written `wafermap-filters` file read by Import… · [Guide: The filter](../guide/galleries.md#the-filter)
- [Reports from your own code](reports.html) — make, open and save a wafer or lot report, and add entries to the Reports menu with `reportActions` · [Guide: Exporting reports](../guide/galleries.md#exporting-reports)

## Your data

- [Geometry inference](geometry.html#inference) — omit die size and let the library infer it · [Guide: Adding die size and wafer geometry](../guide.md#adding-die-size-and-wafer-geometry)
- [Partial data and centre anchoring](geometry.html#centre-anchoring) — anchoring the wafer centre for partial coverage, and why sparse data doesn't need it · [Guide: Adding die size and wafer geometry](../guide.md#adding-die-size-and-wafer-geometry)
- [Warnings the library surfaces](geometry.html#warnings) — the built-in ⚠ indicator, warning severity, and the `onWarning` opt-out for hosts with their own notification UI · [Guide: Adding die size and wafer geometry](../guide.md#adding-die-size-and-wafer-geometry)
- [Bins and yield](named-bins.html) — named hard bins, pass/fail colours, yield label · [Guide: Working with bins](../guide/data.md#working-with-bins)
- [Test values](test-values.html) — parametric measurements, spec limits, colour bar · [Guide: Working with test values](../guide/data.md#working-with-test-values)
- [Validity limits](validity-limits.html) — tester clamps and open-circuit readings kept out of the map and statistics with `validLow`/`validHigh` and `valueFilter`, with the excluded values counted · [Guide: Validity limits](../guide/data.md#validity-limits-values-that-are-not-measurements)
- [Bin colours across a full program](bin-colours.html) — a four-wafer lot with 15 hard bins and 32 soft bins — how every bin keeps its colour, two pass grades, and what happens when soft bins outnumber the palette · [Guide: How bin colours are assigned](../guide/data.md#how-bin-colours-are-assigned)
- [Retests](retests.html) — multi-touch probe sequences and retest policy · [Guide: Retests and enriching dies after build](../guide/data.md#retests-and-enriching-dies-after-build)
- [Metadata / layout mode](metadata-mode.html) — generic categorical colouring from `die.metadata`, coexists with test/bin data · [Guide: Metadata / layout plot mode](../guide/data.md#metadata-layout-plot-mode)

## Display and interaction

- [Display control](display-control.html) — rotation, flip, plot mode, colour scheme · [Guide: Controlling the display](../guide/display.md#controlling-the-display)
- [Custom colour schemes](display-control.html#custom-schemes) — your own bin palette and value gradient (`registerBinColorScheme`, `registerValueColorScheme`), or a complete data colour scheme (`registerDataColorScheme`) · [Guide: Custom colour schemes](../guide/display.md#custom-colour-schemes)
- [Theming](theming.html) — theme the chrome and canvas with `--wmap-*` custom properties (light, dark, Nord, Solarized, brand green) · [Guide: Controlling the display](../guide/display.md#controlling-the-display)
- [Interaction API](interaction.html) — hover, click, box-select, controller methods · [Guide: Responding to user interaction](../guide/display.md#responding-to-user-interaction)
- [Adding wafers as they arrive](live-update.html) — give an open gallery new wafers with `setItems` and keep the view the reader chose · [Guide: Replacing the data](../guide/galleries.md#replacing-the-data)

## Wafer layouts

- [Reticle overlays](reticle.html) — photolithography field grid and reticle-position findings · [Guide: Reticle overlays](../guide/layouts.md#reticle-overlays)
- [Multi-project wafers](multi-project-wafer.html) — compact layout for sparse reticles, with original coordinates, axis labels and layout diagnostics · [Guide: Compact layout for multi-project wafers](../guide/layouts.md#compact-layout-for-multi-project-wafers)
- [Multi-site parallel testing](test-sites.html) — site-based analysis across a multi-site prober card

## Advanced analysis

- [Derived tests](derived-tests.html) — tests computed per die from an expression: differences, ratios, ranges and pass/fail verdicts, each an ordinary test from then on · [Guide: Derived tests and sweeps](../guide/galleries.md#derived-tests-and-sweeps)
- [Sweeps](sweeps.html) — six characterisation sweeps on the My charts tab — a SET and RESET threshold, temperature inversion, DIBL on a log scale via derived tests, data retention, output drive, and a resistance distribution whose thresholds are read from the test names onto a log axis — each read as a pair of curves with the crossing and width measured · [Guide: Derived tests and sweeps](../guide/galleries.md#derived-tests-and-sweeps)

## Scale and real data

- [A large lot in a web worker](worker.html) — analyse a large lot in the background with a progress bar, beside the same work done on the page · [Guide: Processing large datasets with a Web Worker](../guide/layouts.md#processing-large-datasets-with-a-web-worker)
- [wafermap vs Plotly.js](comparison.html) — side-by-side render timings and feature comparison · [Performance](../performance.md)
- [Real wafer maps](real-data.html) — maps from two open datasets, WM-811K and MixedWM38, with what wafermap finds beside the label people gave them · [Guide: Adding statistical findings](../guide/findings.md#adding-statistical-findings)

## Experimental: charts from your own data

- [Charts only](own-data-charts-only.html) — experimental: charts you choose, drawn from your own data with `renderCharts` and no builder around them, with each part of a chart's chrome to switch on and the rows a click stands for · [Guide: Charts from your own data](../guide/charts-from-your-own-data.md#a-page-of-charts-you-choose)
- [Build your own](own-data-build-your-own.html) — experimental: the chart builder over your own data with `renderChartsTab`, the page keeping its readers' charts with `onPlotsChange`, a click menu with the page's own places, and a table of 3,000 wafers · [Guide: A builder for your readers](../guide/charts-from-your-own-data.md#a-builder-for-your-readers)
- [Rows that are not wafers](own-data-other-rows.html) — experimental: the same charts over a table of orders, with `words` and `outcomeNames` so every title, axis and menu uses the page's own words · [Guide: Rows that are not wafers](../guide/charts-from-your-own-data.md#rows-that-are-not-wafers)

---

[**Quick Start — live**](quickstart-live.html) — the minimal inline-generated example linked from the Quick Start page
