---
description: "Render many wafers with renderWaferGallery: one shared control bar, lot-stacked maps, the Insights chart suite and lot reports."
---

# Developer Guide — Galleries, Insights and reports

**Part of the [Developer Guide](../guide.md).**

## Building a lot gallery

`renderWaferGallery` renders multiple wafer maps in a responsive card grid.  All cards share a single control bar —
changing mode, colour, rotate, or flip applies to every card at once.

The gallery container needs a width but **not** a fixed height — the grid grows
to fit its cards automatically.  `width: 100%` is the typical choice:

```html
<div id="gallery" style="width: 100%;"></div>
```

The toolbar and legend are `position: sticky`, so they stay visible while the grid
scrolls. Stickiness needs a scrolling ancestor with a bounded height and
`overflow-y: auto` (or `scroll`) — the container itself, or any parent. Without one,
the toolbar and legend just scroll away with the grid as before; nothing breaks,
they're simply not sticky.

### Basic gallery

```ts
import { buildWaferMap } from '@wafertools/wafermap';
import { renderWaferGallery } from '@wafertools/wafermap/render';

// Build a result per wafer
const waferResults = waferDatasets.map(data =>
  buildWaferMap({
    results:     data.map(r => ({ x: +r.x, y: +r.y, hbin: +r.hbin, sbin: +r.sbin })),
    waferConfig: { diameter: 300, notch: { type: 'bottom' } },
    dieConfig:   { width: 10, height: 10 },
    hbinDefs,
    sbinDefs,
  })
);

// Build gallery items
const items = waferResults.map((r, i) => ({
  ...r,
  label: `Wafer ${i + 1}`,
}));

const ctrl = renderWaferGallery(
  document.getElementById('gallery'),
  items,
  { viewOptions: { plotMode: 'hardBin' } },
);
```

Cards reflow responsively as the container resizes.  Each card has an expand
button (↗) in its header — clicking it detaches that card into its own real,
separate window (not an in-page overlay), so it can be moved anywhere on
screen, including outside the host app's own window. The gallery grid stays
fully interactive the whole time, and any number of cards can be detached at
once. See [§6.6 Detaching a card into its own window](../api/gallery.md#66-detaching-a-card-into-its-own-window) in the API reference for reattach, multi-window, and embedded-host (Tauri/Electron) details.


### Sharing bin and test definitions across cards

Pass `hbinDefs`, `sbinDefs`, and `testDefs` to `buildWaferMap` — they are stored
on each `WaferMapResult` and flow automatically to the gallery's shared legend and
tooltips:

```ts
const waferResults = waferDatasets.map(data =>
  buildWaferMap({
    results: data.map(r => ({ x: +r.x, y: +r.y, hbin: +r.hbin, sbin: +r.sbin })),
    hbinDefs: [
      { bin: 1, name: 'Pass',  color: '#2ecc71' },
      { bin: 2, name: 'Fail',  color: '#e74c3c' },
    ],
    sbinDefs: [
      { bin: 10, name: 'Vth - Lo' },
      { bin: 11, name: 'Vth - Hi' },
    ],
    testDefs: [
      { testNumber: 1050, name: 'Idsat', unit: 'A' },
      { testNumber: 1060, name: 'Vth',   unit: 'V' },
    ],
  })
);

renderWaferGallery(container, items, { viewOptions: { plotMode: 'hardBin' } });
```

### Per-card overrides

Each `WaferMapDisplayItem` can override any `viewOptions` field.  The per-card value is
merged on top of the shared options.  Use this sparingly — the main purpose is
providing per-card reticle geometry:

```ts
const items = waferResults.map((r, i) => ({
  ...r,
  label: `Wafer ${i + 1}`,
  // r.reticles is already on the item via the spread — the gallery enables
  // the Reticle toolbar button automatically when any item has reticles
}));
```

### Click and select callbacks

```ts
const items = waferResults.map((r, i) => ({
  ...r,
  label: `W${i + 1}`,
  onClick:  (die) => showDieDetail(die, i),
  onSelect: (dies) => showSelectionPanel(i, dies),
}));
```

### Updating the gallery after data changes

```ts
// Rebuild after the user changes wafer selection:
ctrl.setItems(newItems);

// The same wafers built again under another setting (an edge exclusion, say): the view stays as the reader left it.
ctrl.setItems(rebuiltItems, { lotStatsSummary: newLotStats });

// Sync display mode from an external control:
ctrl.setOptions({ plotMode: 'value', activeTest: 1050 });

// Track state changes back to your UI:
renderWaferGallery(container, items, {
  onViewOptionsChange: (opts) => {
    myModeDropdown.value = opts.plotMode;
  },
});
```

### Stacked lot maps

The gallery toolbar includes three stacked modes that aggregate the full lot into a
single view — one card per bin or per test parameter.  Switch mode via the **mode
picker** in the gallery control bar:

| Mode | What each card shows |
| --- | --- |
| **Stacked test values** | Per-die mean (or median, std dev, min, max) across all wafers |
| **Stacked hard bins** | Per-die count of wafers on which that hard bin appeared |
| **Stacked soft bins** | Per-die count of wafers on which that soft bin appeared |

Switching to a stacked mode rebuilds the card set automatically; switching back
restores the original per-wafer cards.

**Aggregation method.** For Stacked test values the default aggregation is `mean`.
Change it with the **Aggregation method** button (Σ) in the top row (shown only in this mode),
or programmatically:

```ts
ctrl.setOptions({ aggregationMethod: 'median' });  // re-aggregates immediately
```

**Zero-config discovery.** Even without `testDefs` or `binDefs`, the gallery scans
the lot data to discover unique tests and bins when entering a stacked mode, and
generates default labels (e.g. "Test 1050", "Bin 2") automatically.

**Spatial findings.** Each stacked card automatically gets a spatial analysis
summary — detach the card into its own window and click its Summary button to
see ring, quadrant, sector, and cluster findings on the aggregated map.  No extra
code is required.

### Arranging the cards

**Arrange**, in the top row beside **View**, lets the reader sort the maps by yield or name, group them by a wafer
attribute, and show them as **small maps**, so a 25-wafer lot fits on one screen. It is there whenever the gallery holds two wafers or more.
Pass `arrangement` to choose how the gallery opens:

```ts
renderWaferGallery(container, items, {
  lotStatsSummary: lot,
  arrangement: { sort: 'yieldLow', groupBy: 'processSplit', small: true },
});
```

`groupBy` is a key of the wafer's metadata, and is the same setting as **Group by** in Insights.

**→ [Demo: A whole lot on one screen](../examples/whole-lot.html)**

### Replacing the data

When the data changes, call `setItems` on the controller instead of building the gallery again. The view stays as the
reader left it: the plot mode, the arrangement, the filter and the open tab. Pass the new analysis with the items:

```ts
const gallery = renderWaferGallery(container, items, { lotStatsSummary: lot });
// later, when more wafers are ready:
gallery.setItems(newItems, { lotStatsSummary: analyzeWaferLot(newItems) });
```

**→ [Demo: Adding wafers as they arrive](../examples/live-update.html)**

### Summary panel in a gallery

For a gallery, call `analyzeWaferLot` and pass the result as `lotStatsSummary` — that's all you need. `analyzeWaferLot` runs per-wafer analysis internally, so the result contains complete findings for every wafer. **Summary** in the top row opens and closes one panel for the lot, read in the order an engineer checks a lot:

- its title names the population, then the yield and one line on the fail bins
- the lot at a glance: a strip of every wafer's yield with the three lowest named and **All wafers ▸**, **Where the dies go** (the largest fail bins), **Failing tests** and, with several test sites, **Test sites**; each heading opens its full table in the panel's place
- **Worth a look**: what was found that costs dies or forms a shape on the wafer, costliest first, each with its importance (High, Medium or Low) and a **Chart** button
- **Lot details**, with **What was compared**

The **Summary report** and **Data tables** are in the **Reports** menu (a panel drawn without a toolbar keeps its own buttons for them). Opening a wafer from the panel shows its card in its own window with its own summary.

See [Lot-level statistical findings](#lot-level-statistical-findings) for the full example.

If you are building a gallery *without* lot-level analysis — for example, a set of unrelated wafers — you can attach `statsSummary` to each item individually:

```ts
const items = waferResults.map((r, i) => ({
  ...r,
  label:        `Wafer ${i + 1}`,
  statsSummary: analyzeWaferMap(r),
}));

renderWaferGallery(container, items);
// → the Summary button appears above the gallery, its panel listing the wafers with findings
// → Each card's own window shows its own per-wafer summary
```

**→ [Demo: Building a lot gallery](../examples/lot.html#lot-gallery)**  
See also: [Demo: Lot-level findings with stacked modes](../examples/lot.html#lot-findings)

![Gallery in Stacked hard bins mode — one card per bin aggregated across the lot](../images/guide-gallery-stacked-bins.png)

![Gallery in per-wafer Hard bin mode — one card per wafer](../images/guide-gallery-per-wafer.png)


## Lot-level statistical findings

`analyzeWaferLot` detects cross-wafer patterns across a lot:

- **Regional patterns across the lot** — a yield, bin, functional pass rate, limit-fail rate
  or test value that differs in a ring, quadrant, sector, reticle position or test site. Each
  comparison is tested on every wafer's data together (Stouffer's Z over each wafer's own
  test, weighted by die count), so a pattern too faint on some wafers to be reported alone is
  still found. When the wafers disagree by more than their dies explain (each leaning its own way), the
  test allows for it, so only a difference the wafers share is reported for the lot; a strong one on a
  few wafers is listed by its wafer. A lot reports a region whose rate differs from the rest by 5 points or more,
  when the difference is significant and goes the same way on at least 60% of the wafers (a
  single wafer needs 20 points or a doubled fail rate). The finding reads, for example,
  "Ring 4 (edge) has HBin 2 occurrence 11.2 percentage points higher than the rest of the
  wafer, all wafers' data combined; higher on 8/8 wafers": the figure is the lot's, and *N/M*
  counts the wafers whose region differs in that direction.
- **Repeated patterns** — clusters, edge arcs and spatial-pattern labels reported on ≥ 2
  wafers, and on more of the lot's wafers than chance would give for findings of that
  certainty, counted by the wafers that report them. A finding of strength High on a single
  wafer is listed for the lot by its wafer ("W03: Cluster at (−1, 1)"), unless the lot already
  has a finding of the same kind there.
- **Inter-wafer yield outliers** — wafers whose yield stands apart from the rest, reported
  against the median of the wafers analysed. 3–7 wafers: Dixon's Q test on the lowest and
  highest wafer (95%: notable; 99%: unusual). 8 or more: the generalised ESD test
  (Grubbs' test repeated, for up to a quarter of the wafers; 5%: notable, 1%: unusual). Either way the wafer must also
  be at least 3 yield points from the median. The finding calls it the "lot median" only when every wafer records the
  same lot ID; a set combining several lots, or with no lot IDs, reads "median of all wafers".

It runs per-wafer analysis internally, so a single call gives you everything — no separate `analyzeWaferMap` per item is needed.

```ts
import { analyzeWaferLot } from '@wafertools/wafermap/stats';

const lotSummary = analyzeWaferLot(waferResults);

const items = waferResults.map((r, i) => ({
  ...r,
  label: `Wafer ${i + 1}`,
}));

renderWaferGallery(container, items, {
  viewOptions:     { plotMode: 'hardBin' },
  lotStatsSummary: lotSummary,
});
```

Pass `computePerTestStats: true` to also populate `lotSummary.perWaferTestStats` — a per-wafer × per-test five-number summary (min/Q1/median/Q3/max plus mean/stddev/count) ready for box-plot rendering. Each entry corresponds to one wafer and has a `tests` array with the same shape as `StatsSummary.stats.perTestStats`. (`enableTestValueAnalysis: true` populates it too, but also runs the much more expensive regional Welch findings pass — prefer `computePerTestStats` when you only need distribution stats for box plots.)

**Summary** in the top row opens the lot's panel (see [Summary panel in a gallery](#summary-panel-in-a-gallery)).
Its title names the population: `Lot LOT123 · 13 wafers` when every wafer records one lot ID, otherwise
`26 wafers from 2 lots` (or `13 wafers` with no lot IDs).


### What highlighting looks like

- **Regional pattern finding**: the counted wafer cards are outlined and the region is
  highlighted on each, from the finding's `highlight.dieKeysByWafer`
- **Repeated pattern finding**: the affected wafer cards are outlined; the matching die
  zone is highlighted on each card using that wafer's own finding
- **Yield outlier** (single wafer): the outlier card is outlined
- Clicking the active finding again clears all highlights

### Updating the lot summary at runtime

```ts
const ctrl = renderWaferGallery(container, items, { lotStatsSummary });

// After data changes:
const newLotSummary = analyzeWaferLot(newResults);
ctrl.setLotStatsSummary(newLotSummary);
```

**→ [Demo: Lot-level statistical findings](../examples/lot.html#lot-findings)**


![Lot findings gallery with panel open](../images/guide-lot-findings-gallery.png)

## The Insights tab

`renderWaferMap` and `renderWaferGallery` both include an **Insights** tab, on by default — a chart suite covering per-test pass rates, process capability, value distributions, wafer-to-wafer drift, and test correlation, computed from the same dies already on screen. Turn it off with `insights: { enabled: false }`; there's no per-chart wiring and no host-computed grouping to set up. The examples below name the option explicitly.

```ts
renderWaferMap(container, result, { insights: { enabled: true } });
```

```ts
renderWaferGallery(container, items, { insights: { enabled: true } });
```

Either way, a **Maps | Insights** switch appears in the toolbar row, between **Summary** and **Filter…**, and stays there in both views. Choosing **Insights** swaps the map (or gallery grid) for the chart suite; choosing **Maps** — the toolbar stays visible and usable throughout — returns to the map. Pass `defaultOpen: true` to land on the charts instead of the map, for a surface where the analysis is the point rather than an option — the [Insights example](../examples/insights.html) does exactly that. Panels read parametric test values, so pass `testDefs` to `buildWaferMap` if you want the pass-rate chart, capability, box plots, histograms, the trend chart, correlation, and scatter to have data; yield and bin pareto only need `die.hbin`/`die.sbin`.

The top row keeps its place while Insights is open: **Colours**, **Maps | Insights**, **Filter…**, **Reports**, **Expand** and
**Help** stay where they were, and only the controls that act on the map itself (the map tools, **Plot mode**, **View** and
**Summary**) are hidden. Each chart inside Insights has its own Expand, in its ⋯ menu, for enlarging just that chart.

The tab has three chart sub-tabs, then **Data** and **My charts**. Sweeps are cards on the My charts tab (see [Derived tests and sweeps](#derived-tests-and-sweeps)):

- **Overview** — how the lot yielded and why. Headline tiles name the population (wafers, the yield with its pass bins,
  dies analysed). Its five sections are **Yield**, **Bins**, **Tests**, **Where** and **Why**; each opens
  with one sentence from Worth a look, then its charts (yield and bins by wafer, the bin pareto, tests outside their limits
  and pass rate by test, the yield by site and by ring, and what divides yield). Where also shows the chart of any
  region its items are about (quadrants, reticle cells, test sites), first; the other region charts are under **More charts**.
- **Distributions** — **Test by test** (a histogram, a box plot by wafer, the values by test site when there are two sites
  or more, a probability plot and the **wafer-to-wafer trend**, all for one test) and **All tests** (process capability and
  tests by wafer). The trend is always in wafer order and has no sort control by design: drift only reads in the
  population's own sequence.
- **Correlation** — a matrix of how the tests move together (**Values**, Pearson r, or **Fails together**), read **Within
  wafers** by default (each wafer's mean taken off first), with **Between wafers** and **All dies together** as choices, and
  a die-level X/Y scatter that prints `r` and `n` for the pair it is showing.

A line of section links sits under the sub-tabs, in the band that stays on screen while the charts scroll: on Overview its
five sections, on Distributions **Test by test** and **All tests**. It marks the section in view, and its first link goes
back to the top.

Clicking a capability box selects that test for the charts of Test by test; clicking a correlation-matrix cell sets the
scatter's X and Y.

### Grouping (gallery only)

With more than one wafer, a **Group by** control appears above the panels whenever wafer metadata actually varies on a groupable field (`lot`, `product`, `testProgram`, `temperature`, `split`, or a custom key) — nothing to configure, it's derived from `wafer.metadata` the same way `renderWaferGallery` already reads it elsewhere:

```ts
renderWaferGallery(container, items, {
  insights: { enabled: true },
  lotStatsSummary: analyzeWaferLot(items),
});
```

The **Data** sub-tab shows the same scope as tables — per-test statistics, every die, and one row per wafer — with **Export CSV** and **Copy** on each, and the Dies table can be written wide (a column per test) or long (a row per die per test). The export hook is the one you already pass: `onSaveText` receives a string, or a `Blob` for a table of a million cells or more, so write `blob.stream()` for that case. Details in the [API reference](../api/render-map.md#59-insights-tab).

Passing `lotStatsSummary` (see [Lot-level statistical findings](#lot-level-statistical-findings)) also makes the yield panel reuse each wafer's already-computed yield instead of recomputing it — so the Insights tab's numbers always agree with the gallery's own Summary panel and any exported report. Each panel consumes an active grouping in whatever way suits that chart type: yield/bin-pareto/box-plot draw one row per group with click-to-drill; histogram overlays one series per group; capability and correlation restrict to one group at a time via their own "Group:" dropdown (combining groups in either would mislead); scatter never restricts, colouring every group's points instead. Full behaviour for each panel is in the [API reference](../api/gallery.md#610-insights-tab).

For a single wafer, or a gallery where nothing varies, there's simply no "Group by" control to show — every panel already displays that population directly.

### Narrowing to one wafer

The histogram, the correlation matrix and the scatter each draw one shared chart rather than one per wafer (the matrix reads within wafers unless you choose otherwise). A "Wafer: `All wafers ▾`" picker on those panels lets you narrow to a single wafer instead — useful when correlation or scatter's "Mixed `<field>`" warning appears (comparing wafers that differ on a groupable field can be misleading, the same Simpson's-paradox concern grouping addresses at the lot level).

### Opening a wafer from a chart

Clicking a leaf row in the yield bar or the box plot — or a point on the trend chart — opens that wafer in a modal. A box-plot click is context-aware: it opens the wafer already in **test-value mode on the test you were looking at**, not the toolbar's default plot mode — so drilling from "Idsat" in the box plot lands you on the Idsat colour map, not a hard-bin view you'd have to switch away from.

**→ [Demo: Your first wafer map](../examples/first-map.html)** and **[Demo: Building a lot gallery](../examples/lot.html#lot-gallery)** both have the Insights tab enabled — choose **Insights** in the **Maps | Insights** switch in either to try it. **[Demo: Chart gallery](../examples/insights.html)** opens on it and lists every chart and table the tab holds.

### Saved charts: the My charts tab, kept by the host

The **My charts** tab is a chart builder: **+ New chart** opens a scatter, histogram, box, bar or line over any parametric test, a die's position,
ring, quadrant, bin, site, reticle cell or shot, a pass/fail test (under **Verdicts**), or a wafer or lot attribute, and the **Sweep** chart type draws a
response curve. The library stores nothing itself. A chart is a recipe with no lot in it (`PlotSpec`), so you keep the list wherever you keep settings
and hand it back on the next render:

```ts
import { readPlotsFile, writePlotsFile } from '@wafertools/wafermap';

renderWaferGallery(container, items, {
  insights: {
    enabled: true,
    plots: JSON.parse(localStorage.getItem('plots') ?? '[]'),          // the reader's saved charts
    onPlotsChange: plots => localStorage.setItem('plots', JSON.stringify(plots)),   // the whole list, after every change
  },
});
```

`onPlotsChange` is called once for a burst of typing. A chart that needs a test the open lot lacks is kept, greyed with the reason, and draws again on a lot that has
it; a test is matched by number and checked by name, so a chart saved against another test program is reported instead of being drawn against the wrong measurement.
**Export charts…** and **Import charts…** move a set of charts between machines as a `wafermap-plots` file (`writePlotsFile` / `readPlotsFile`; a desktop host passes
its native dialog as `onPickPlotsFile`). The reader is lenient: it keeps every readable chart, names each setting it dropped, and keeps settings a newer version wrote.

### The filter

**Filter…**, beside the **Maps | Insights** switch on a map, in the gallery and in Insights, narrows
the gallery, a single map and every Insights tab to the wafers and dies that meet conditions the reader sets. It is one
filter, shown above whichever view is open while it exists: setting it in one view sets it in the others. A condition on a
wafer field (split, yield) removes that wafer's card; one on a die field (bin, ring, a test) draws the dies it drops faded
on the maps and counts them nowhere. The analysis is run again over the wafers and dies kept, so the legend, the yield, the
Summary panel and its findings, each wafer's own summary, the report and the tables all describe what is shown; removing the
filter (or switching it off) brings back the analysis you passed in (`lotStatsSummary`, `statsSummary`). Only an analysis
you passed in is run again: with none, there is no Summary panel to follow the filter. It is view state, like Group by: it is
never written into a charts file. Keep it if you want it
restored (`insights.filter` starts it on a gallery or a map alike):

```js
renderWaferGallery(el, items, {
  insights: {
    filter: JSON.parse(localStorage.getItem('insightsFilter') ?? 'null') ?? undefined,
    onFilterChange: f => localStorage.setItem('insightsFilter', JSON.stringify(f ?? null)),   // undefined once removed
  },
});
```

![A gallery filtered to the Hi-dose wafers, with the line that states the filter above the cards](../images/guide-filter-gallery.png)

![The Filter window with a condition, what it would keep, and the saved filters](../images/guide-filter-editor.png)

A filter is `{ conditions, off? }`, the same shape as a chart's own `where`: each condition names a `field` and either
`values` to keep (a category) or `min`/`max` (a number, either end open), with `not: true` to keep the rest.

#### Saved filters

The Filter window keeps **Saved filters**: type a name and **Save** to keep the conditions in the editor under it (saving
a name already used updates that filter), **Load** to put a saved filter's conditions in the editor (nothing is applied
until **Apply**), **Delete** to remove it. A saved filter naming a field the open lot lacks says so beside its name. The
host keeps the list, as it keeps charts:

```js
import { readFiltersFile, writeFiltersFile } from '@wafertools/wafermap';

renderWaferGallery(el, items, {
  insights: {
    savedFilters: JSON.parse(localStorage.getItem('savedFilters') ?? '[]'),
    onSavedFiltersChange: list => localStorage.setItem('savedFilters', JSON.stringify(list)),
    onPickFiltersFile: () => pickFileText(),   // optional: a desktop host's own dialog; the browser's file input is used without it
  },
});
```

**Export…** and **Import…** move the list between machines as a `wafermap-filters` file (`writeFiltersFile` /
`readFiltersFile`). It is JSON, meant to be written by hand or by a host as much as exported:

```json
{
  "format": "wafermap-filters",
  "version": 1,
  "filters": [
    { "id": "ne-fails", "name": "Bin 2 in the north-east quadrant",
      "conditions": [
        { "field": { "builtin": "hbin" }, "values": ["Bin 2"] },
        { "field": { "builtin": "quadrant" }, "values": ["NE"] }
      ] }
  ]
}
```

A filter is `id`, `name` and `conditions` (the conditions above; `off` belongs to the filter in force and is not kept). The
reader is lenient, like the charts file's: it keeps every filter it can read and names each condition it dropped, accepts a
bare list of filters, reads a condition written without its list as a list of one, gives a missing `id` or `name` a
value, and keeps settings a newer version wrote. An import never replaces: a filter whose `id` is already saved is added
as a copy.

**→ [Demo: Filtering wafers and dies](../examples/filters.html)**: a wafer filter and a die filter to start from, filters saved by name, and a hand-written filters file read by **Import…**.

`insights.sweeps` and `onRemoveSweeps` are deprecated: give sweeps in `plots` as `chart: 'sweep'` charts.

The chart editor refuses a combination that cannot be drawn, with the reason: in the field lists such a field is dimmed ("Yield is per wafer: use a bar or line
chart"). A chart of a test that has limits draws them as dashed lines (`limits`: `both`, `test`, `spec` or `none`), and every chart states its wafers and dies, how
values were combined, and how many dies were left out for a missing value. **→ [Demo: Charts, tables and attributes](../examples/insights-plots.html)**

### The Data tab and drilldown

The **Data** tab is the scope as tables: **Statistics**, **Dies** (one row per die, sortable, drawn virtually so hundreds of thousands of dies scroll smoothly) and
**Wafers**. Open it first with `insights: { defaultView: 'data' }`. Each column of the Dies and Wafers tables has a filter, and
**Export CSV** and **Copy** hold the filtered rows or every row (**Rows: Filtered | All**). The Dies export is **Wide** or **Long**.
A die row shows that die on its map. **Data tables** in the **Reports** menu opens the same tables in a window even with Insights off.
The Dies table carries the wafer fields that put the wafers into groups (from the wafers' `metadata`, named through `attributes`)
as columns after Wafer, so the dies can be filtered and plotted by them; a field the same on every wafer is named once behind a
link above the table, and every export holds it.

Right-clicking a map, a gallery card, a finding, a bin in a legend or a chart mark opens the **drilldown** menu on exactly the dies it counts: the charts, the saved charts
and **Dies**, **Test statistics** and, over several wafers, **Wafers**. In a gallery, Ctrl/Cmd+click a card's header to pick whole wafers, or turn on the toolbar's
**Select the same dies on every wafer** (View menu, Selection) to apply a box or click made on one card at the same die positions on all of them, so a region (the edge ring, a scratch zone, a reticle
corner) is read lot-wide. Neither needs any wiring; every table's **Export CSV** goes through `onSaveText`.

### Naming wafer attributes

Group by, the chart fields, the header strip, the Wafers table and the reports all name a wafer attribute through one table. Extend it with `attributes`, one entry per
metadata key:

```ts
renderWaferGallery(container, items, {
  attributes: {
    processSplit: { label: 'Process split' },                  // a Group by and Compare by choice, called this everywhere
    progRev:      { label: 'Program revision', facet: false }, // on the strip and in the Wafers table, not offered to group by
    testDate:     { label: 'Test date', date: true },          // an ISO datetime, grouped by day
  },
});
```

`attributeLabel(key, curation?)` is the function they all call, if your own UI should name an attribute the same way. A field that is unique to every wafer is not offered
to group by.

## Derived tests and sweeps

Two features for test data that means more together than test by test. A **derived test** computes a new per-die value from the tests already on the die — a shift, a ratio, a margin — and from the build onwards behaves as an ordinary test. A **sweep** reads an ordered run of tests as one response curve and measures the pair of curves against each other. They pair naturally: a sweep shows you the population's curve, and the per-die view of the same thing is a derived scalar plotted on the map, where position is visible.

**→ [Demo: Derived tests](../examples/derived-tests.html)**

### Computing a test from other tests

Pass `derivedTests` to `buildWaferMap` alongside your measured `testDefs`. Each entry is a normal `TestDef` — `unit`, `limitLow`/`limitHigh`, `logScale` all mean what they usually mean — plus an `expression`:

```ts
const result = buildWaferMap({
  results, testDefs, waferConfig, dieConfig,
  derivedTests: [
    { testNumber: 900001, name: 'Leakage Shift', unit: 'uA',
      expression: 'abs(t[1020] - t[1010])', limitHigh: 5 },
  ],
});
```

That is all the wiring there is. Test 900001 now appears in the test-value plot modes, the colour bar, tooltips, `analyzeWaferMap`, the Insights panels and the report, with its `limitHigh` driving limit marks and Cpk exactly as a measured limit would.

Three accessors read the die, and the distinction between the last two matters: `t[1020]` is the measured value, `testPass[1020]` is the verdict the *tester* recorded, and `specPass[1020]` is the verdict *the limits* imply. Those two genuinely disagree in the field — guard bands and dynamic limits routinely cause it — so they are separate accessors rather than one conflated "did it pass". `diePass()` gives the die's bin verdict under the map's `passBins`.

A die's own fields are accessors too: `dieX()` and `dieY()` give its position, `hbin()` and `sbin()` its bins and `site()` its probe site, so a derived test can be cut by bin (`hbin() == 5`) or position (`if(dieX() < 5, t[1010], 0 - 1)`). A field the die lacks is no value, not zero, and the call is written with its parentheses: `hbin` alone is refused with the call to use.

A range accessor reads a block of test numbers and must be reduced to a scalar:

```ts
{ testNumber: 900002, name: 'Sweep All Pass', testType: 'F',
  expression: 'all(testPass[1010..1025])' }
```

Note `testType: 'F'`. A boolean expression is a *verdict* and has to be declared functional, so it lands in `die.testPass` rather than as a 1/0 in `die.testValues` — a 1/0 there would walk straight into the correlation matrix and the Cpk table as if it were a measurement. Declaring a type the expression does not produce is rejected rather than coerced.

Two behaviours worth designing around:

- **Missing input means missing output, never a zero.** If any test the expression needs is absent on a die, the derived value is absent for that die: no-data grey on the map, excluded from every statistic. A non-finite result (`0/0`, `ln(-1)`) is treated the same way. Reducers are the deliberate exception — they skip unknown elements and reduce what is there, which is why `countKnown` exists to let you state the denominator.
- **They are computed on raw probe records** — before lot stacking and before retest resolution — so every derived value comes from one real touchdown. Deriving after a stack would subtract one aggregate from another; deriving after a retest collapse could pair a value from one touchdown with a verdict from another.

A derived test may read another (`t[900001]`), and evaluation follows dependency order rather than declaration order, so you can list them either way round. Anything the library can check statically it checks at build: a parse or type error, a `testNumber` colliding with measured data, `t[n]` on a functional test, an undeclared test number, a cycle. The offending test is **dropped whole** with a `derived-test-invalid` warning naming the character position — never half-applied, because a half-working expression charts wrong numbers rather than no numbers. Read `result.warnings`; the toolbar's advisory indicator surfaces it too.

There is no `eval` and no expression engine behind this — the string is tokenised and walked as a typed tree, with no member access and no way to name a host object, so a set of derived tests is safe to share between teams as plain JSON.

### Reading an ordered run of tests as a curve

A test program that measures one quantity at a series of drive levels records it as a block of consecutive test numbers — often one block sweeping up and another sweeping down. Read as individual tests that is two dozen unrelated distributions. Declare it as a sweep and it becomes a pair of curves, which is the form the actual question takes: where do they cross, and how far apart are they at a given level?

```ts
renderWaferGallery(container, items, {
  insights: {
    enabled: true,
    plots: [{
      id: 'power',
      title: 'Power Sweep — rise vs fall',
      chart: 'sweep',
      sweep: {
        series: [
          { label: 'Rising',  tests: [1200, 1201, 1202], xValues: [0, 3, 6] },
          { label: 'Falling', tests: [1210, 1211, 1212], xValues: [0, 3, 6] },
        ],
        separationAt: [0.45, 0.60],
        xLabel: 'Drive level (dBm)',
      },
    }],
  },
});
```

A sweep is a chart with `chart: 'sweep'`, so it is a card on the **My charts** sub-tab, kept and shared like any other chart (`plots`, `onPlotsChange`, Export and Import) — on a single map or a gallery alike. **+ New chart** with the chart type **Sweep** starts one in the app and **Edit** opens a sweep editor beside the curve; pass `defaultView: 'plot'` to open on the tab. `insights.sweeps` still works but is deprecated: each entry is drawn as a sweep chart under its own `id`, and `readPlotsFile` reads a `tsmap-sweeps` file.

**→ [Example: Sweeps](../examples/sweeps.html)** — six characterisation sweeps: a SET and RESET threshold, temperature inversion, DIBL, data retention, output drive, and a resistance distribution read from test names on a log axis.

**Give the swept quantity whenever you know it.** Without it the x axis is the ordinal position in the sequence, because test numbers are identifiers — nothing guarantees they are evenly spaced or even ascending, and interpolating a crossing point along them would assume a scale the data never claimed. With it, the crossing is reported in dBm rather than "somewhere between the third and fourth test". There are two ways to give it:

- **`xValues`** — one number per test, in order. Right when the program's documentation gives you the levels.
- **`xFromName`** — read each test's value out of its name, for programs that write the swept quantity only into the test text. See *Swept values in test names* below.

**Name the tests with a range.** `tests` takes numbers and range strings in the derived-test syntax — `'1200..1230'` is every test **declared** in `testDefs` from 1200 to 1230, ascending, so a program numbered in steps of two needs no step syntax. Entries expand in the order written, and order is the x axis: it is never sorted.

```ts
series: [
  { label: 'Rising',  tests: ['1200..1230'], xValues: RISE_DBM },
  // Recorded from the top level down: the test numbers still ascend, and the
  // levels say which way the sweep went.
  { label: 'Falling', tests: ['1240..1270'], xValues: FALL_DBM },
]
```

A range is checked, not trusted: if one test inside it is missing from this lot, the range comes up one short of `xValues`, the card lists the tests it did match, and the crossing and widths are **not measured** — pairing the remaining values with the remaining tests would slide every later x onto the wrong test and report a plausible, wrong crossing.

**A curve that spans decades.** Two different axes, two different tools:

- **Along y** (a transfer curve's current, from 1 nA to 1 mA) — sweep a derived test per step, `log10(t[n])`. The width at a constant log-current is then the constant-current threshold shift: DIBL, for two drain biases.
- **Along x** (thresholds of 1k, 2k, 5k … 1M) — set `xScale: 'log'`. The steps get equal room, the crossing is interpolated along log x, and a width is reported as a **ratio** with both ends, `×2.49 (15.9 kΩ → 39.7 kΩ)`, because on a log axis the same shift is the same multiple anywhere along it. `xUnit` makes the axis and those values read in SI units.

**Swept values in test names.** Some programs record the swept value only in the test text — a resistance CDF with one test per threshold, named `Cum_share= LEVEL_12K / Total_n= …`. `xFromName` reads it from there with a placeholder pattern:

```ts
sweeps: [{
  id: 'level-cdf',
  title: 'Level CDF — before vs after bake',
  xLabel: 'Level threshold', xUnit: 'Ω', xScale: 'log',   // thresholds grow by multiples
  yLabel: 'Fraction of cells below',
  separationAt: [0.5],                                   // the median resistance shift
  crossing: false,                                       // two CDFs of one cell population do not meet
  series: [
    // "LEVEL_{x}" finds the number after LEVEL_ anywhere in the name,
    // with its SI prefix: 12K → 12,000 Ω.
    { label: 'Before bake', tests: ['41200..41230'], xFromName: 'LEVEL_{x}' },
    { label: 'After bake',  tests: ['41300..41330'], xFromName: 'LEVEL_{x}' },
  ],
}]
```

- `{x}` reads a number, `*` matches any text, `?` matches exactly one character, and everything else must appear in the name — in any case, because test text changes case between programs. The pattern is found anywhere in the name, so it needs only enough text around `{x}` to be unambiguous.
- `{x}` reads an SI prefix with the number, case-sensitively: `m` is milli, `M` mega, and `K` is accepted as kilo. A letter is a prefix only when it stands alone or comes before a unit (`12K`, `12kΩ`, `5us`), so `12Kangaroos` reads 12. In a name written all in capitals the case is gone, so a prefix before a unit is read in any case — except `M`, which could be milli or mega and is reported rather than guessed (`2MV`). Put the letter in the pattern (`'V_{x}MV'`) and the unit in `xLabel` to read those.
- Worked examples (the sweep editor shows the same list under **Pattern examples**, and the preview under the pattern box shows what it reads from the names in your data as you type):

  | Test name | Pattern | Reads | Why |
  | --- | --- | --- | --- |
  | `Fmax @ 0.55 V` | `@ {x}` | 0.55 | the text before the number picks it out; the unit after it is ignored |
  | `1234-5` | `-{x}` | 5 | the number after the dash |
  | `1234-5` | `{x}` | 1234 | with nothing around it, `{x}` takes the first number |
  | `A-1-5` | `A-1-{x}` | 5 | a pattern fits the first place it can, so add more of the name |
  | `VDD=1.2V_IDS` | `VDD={x}` | 1.2 | |
  | `Idsat Vg=0.8 Vd=1.0` | `Vd={x}` | 1 | the second of two levels |
  | `Tj-40C_Vth` | `Tj{x}C` | −40 | a minus sign belongs to the number |
  | `Step 03 of 12` | `Step {x}` | 3 | |
  | `PAT_7_RUN2` | `PAT_{x}_` | 7 | text after `{x}` must follow it, so `RUN2` is not read |
  | `LEVEL_12K` | `LEVEL_{x}` | 12,000 | `{x}` reads the `K` as kilo |
  | `LEVEL_12K` | `LEVEL_{x}K` | 12 | write the `K` in the pattern to keep the number as the name shows it |
  | `Fmax_25C_0.55V` | `C_{x}` | 0.55 | the text just before the number, here the end of the temperature |
  | `VCC_1.8V_TEMP_125` | `TEMP_{x}` | 125 | other numbers in the name are ignored |
  | `RUN3_LEVEL_12K` | `RUN*LEVEL_{x}` | 12,000 | `*` skips any length of text between the two parts |
  | `fmax @ 0.55 v` | `FMAX @ {x}` | 0.55 | text matches in any case |
  | `Vth @ 50mV` | `@ {x}` | 0.05 | the `m` of `mV` is read as milli, so 50 mV is 0.05 |
  | `Delay 5ns @ 25C` | `Delay {x}` | 5 × 10⁻⁹ | a unit with a prefix is scaled to its base unit |
  | `Leak I=1e-6A` | `I={x}` | 10⁻⁶ | exponent notation is read |
  | `12314` | `123?{x}` | 4 | `?` is any one character, so names of one shape can be read by position: here the digit after `123` and one more |
  | `12336` | `123?{x}` | 6 | the same pattern on the next name |

  **What a pattern cannot do:** take part of a number, so reading the last digit of `12314` needs the characters before it spelled out or skipped with `?` (`123?{x}`), which suits names of one length. It cannot count back from the end of a name. For names of uneven length, give the X values directly with `xValues`.

- It is **not a regular expression**, deliberately. Sweep definitions are shared, and JavaScript cannot interrupt a runaway regex; this matcher's cost is bounded whatever the pattern says.
- Each value stays attached to its own test, so a missing test costs one point instead of shifting the rest. A name the pattern does not fit is named in the card footer, and nothing is measured.

Each line is the population **median with a p10–p90 band**, never one trace per die — a production lot is thousands of dies and the spaghetti would carry nothing. `crossing` and `separationAt` measure the **first two series**; any further series are drawn for context but not measured, so a single-series sweep is the degenerate case rather than the normal one.

A sweep carries **no population scope of its own**. It names which tests form the curve and nothing about which dies, so one definition stays valid for any lot and portable between hosts — the dies it aggregates are whatever the Insights view is currently scoped to, including the group or wafer picked in the panel above it.

The same charts reach **drilldown**: a user who selects dies on a map, or right-clicks a wafer, gets a menu drawn from just that population — a value histogram, process capability, each saved chart and sweep, and two tables (**Dies** and **Test statistics**, the Data tab's views over those dies; their Export CSV goes through `onSaveText`) — opened in a modal that states how many dies it charts and from which wafer. There is nothing to wire; a single map offers the saved charts and sweeps even with `insights.enabled` off. The menu is always offered, because there are always dies to list: a bins-only map gets **Dies**, with the charts and **Test statistics** greyed and explained. A host that needs its own context menu on a map must handle it before it reaches the canvas. The user guide (§4.4) describes it from the user's side.

The card is explicit about what it cannot measure rather than quietly rounding it off: a crossing that happens more than once says so instead of presenting the first as the only one, a separation level that either curve never reaches reads "not measurable" and names which series rather than reporting `0`, and tests missing from `testDefs`, functional tests inside a sweep, and series carrying different units are all listed in the card footer.

## Exporting reports

The library generates standalone printable HTML reports, which can be shown in wmap's own modal, opened in a browser tab, saved as a file or printed to PDF. They need no DOM, so they also run in Node — a nightly lot report, an archive of each wafer's report.

**Wafer summary report** — everything shown in a single wafer's Summary panel (yield, bins, ring/quadrant yield, test stats, capability, findings). Pass the built map; it carries the pass bins and ring count the report must use:

```ts
import { analyzeWaferMap, renderWaferReportHtml } from '@wafertools/wafermap/stats';
import { openReportModal } from '@wafertools/wafermap/render';

const summary = analyzeWaferMap(result);
openReportModal(renderWaferReportHtml(result, summary));   // summary is optional — omitted, it is computed
```

**Lot summary report** — the lot-level equivalent: per-wafer yield table, bin breakdown, ring/quadrant yield, lot test stats and lot findings. Pass the built maps; bin and test definitions are merged across them, and a load spanning more than one lot, product, program or temperature is split into separate labelled sections rather than combined:

```ts
import { renderLotReportHtml } from '@wafertools/wafermap/stats';

const html = renderLotReportHtml(waferMapResults);   // each may carry a label and a precomputed statsSummary
fs.writeFileSync('lot-report.html', html);           // or openReportModal(html) in a page
```

**Summary report**, in the **Reports** menu of `renderWaferMap` and `renderWaferGallery`, uses the same builders — you only need to call them yourself for a custom export flow. `reportActions: [{ label, run }]` adds your own entries to that menu.

**→ [Demo: Reports from your own code](../examples/reports.html)**

**Embedded hosts (Tauri, Electron, WebView2).** The report modal's "Open as full page" link uses `window.open`. In hosts where that is blocked, register a custom opener once at startup:

```ts
import { setReportOpener } from '@wafertools/wafermap/stats';

setReportOpener(html => {
  // route to a host-managed window, IPC call, etc.
  myApp.showReport(html);
});
```

That link then routes through your opener.

![Wafer summary report](../images/report-wafer-summary.png)

![Lot summary report](../images/report-lot-summary.png)

### Names of saved files

Every image and CSV the library saves is named for its data — the lot, then the wafer or wafer
count, then the content:

```text
LOT123_W05_hard-bin.png                a map
LOT123_W05_die-list.csv                the die list
LOT123_25-wafers_yield-by-wafer.png    an Insights chart from a gallery
```

A part the data doesn't have is left out, never invented. Your `onSaveImage` and `onSaveText`
hooks receive this name as `suggestedName`. Set `downloadFilename` to put your own prefix in front
of every saved file — see the [API reference](../api/render-map.md#545-saved-file-names).
