---
description: "Set how a wafermap map looks and behaves: plot mode, bin and value colour schemes, orientation, legends, the toolbar and interaction options."
---

# Developer Guide — Display and interaction

**Part of the [Developer Guide](../guide.md).**

## Controlling the display

### Initial display options

Pass `viewOptions` to `renderWaferMap` to set the initial state:

```ts
renderWaferMap(container, result, {
  viewOptions: {
    plotMode:                'hardBin',
    dataColors:              'classic',     // every data colour: 'classic' | 'okabe-ito' | 'calm' | 'vivid' | 'night' | your own
    reverseValueScheme:      false,         // flip the measured ramp end-for-end
    showRingBoundaries:      true,
    showQuadrantBoundaries:  false,
    showDieLabels:           false,         // die index labels
    showXYIndicator:         true,
    rotation:                0,             // 0, 90, 180, 270
    flipX:                   false,
    flipY:                   false,
    legendPosition:             'default',     // 'default'|'compact'|'left'|'top'|'bottom'|'floating'
  },
});
```

All of these can also be changed by the user via the toolbar at any time.

### Programmatic control

`renderWaferMap` returns a controller you can call from application code:

```ts
const ctrl = renderWaferMap(container, result, { viewOptions: { plotMode: 'hardBin' } });

// Switch display mode (activeTest is a testNumber, e.g. from testDefs):
ctrl.setOptions({ plotMode: 'value', activeTest: 1050 });

// Replace the result (e.g. after a data reload) — preserves zoom/pan:
ctrl.setResult(newResult);

// Read current state:
const opts = ctrl.getOptions();
console.log(opts.plotMode, opts.dataColors);

// Return to default zoom:
ctrl.resetZoom();

// Clean up when the component unmounts:
ctrl.destroy();
```

### Syncing with external UI controls

Use `onViewOptionsChange` to keep your own UI elements in sync with the toolbar:

```ts
const ctrl = renderWaferMap(container, result, {
  viewOptions: { plotMode: 'hardBin' },
  onViewOptionsChange: (opts) => {
    modeDropdown.value     = opts.plotMode;
    schemeDropdown.value   = opts.dataColors ?? 'classic';
    ringsCheckbox.checked  = opts.showRingBoundaries ?? false;
  },
});

// When your own control changes, push it back:
modeDropdown.addEventListener('change', () => {
  ctrl.setOptions({ plotMode: modeDropdown.value });
});
```

> `onViewOptionsChange` fires only when the toolbar changes options.  Calling
> `ctrl.setOptions()` programmatically does NOT re-fire it, so there is no
> feedback loop.

### Hiding the toolbar

If you want a static display with no toolbar:

```ts
renderWaferMap(container, result, {
  showToolbar: false,
  viewOptions: { plotMode: 'hardBin' },
});
```

To keep your app's own mode controls in step with the toolbar, listen for changes:

```ts
renderWaferMap(container, result, {
  viewOptions: { plotMode: 'value' },
  onViewOptionsChange: (opts) => syncMyModeUI(opts),
});
```
**→ [Demo: Controlling the display](../examples/display-control.html)**


![Display control — rotated map with ring boundaries](../images/guide-display-rotated-rings.png)

### Bin legend position

In `hardBin` and `softBin` modes, the bin legend can be placed in six positions via **View ▾ → Legend** or the `legendPosition` option:

| Value | Behaviour |
| --- | --- |
| `'default'` | Vertical list on the right (full labels + counts). Auto-adapts: switches to `compact` below 280 px canvas width, `floating` below 180 px. |
| `'compact'` | Vertical list on the right (bin numbers only) |
| `'left'` | Vertical list on the left (full labels + counts) |
| `'top'` | Horizontal strip above the wafer (multi-column, auto-fitted) |
| `'bottom'` | Horizontal strip below the wafer (multi-column, auto-fitted) |
| `'floating'` | Draggable overlay, initially bottom-right (full labels + counts) |

Set the initial position via `viewOptions` — the user can change it at any time via the toolbar:

```ts
renderWaferMap(container, result, {
  viewOptions: { plotMode: 'hardBin', legendPosition: 'floating' },
});
```
![The View menu open](../images/guide-display-legend-style-menu.png)


The Legend choices are left out of the View menu when the map is in `value` or stacked mode, since those modes use a continuous colour bar instead of a bin legend.

For galleries, set it the same way; it applies to all cards:

```ts
renderWaferGallery(container, items, {
  viewOptions: { legendPosition: 'floating' },
});
```

### Toolbar reference

The top row is always shown above a single map, a gallery or the Insights tab. It is one bar, left to right: the name and details, the map tools, **Plot mode**, **Colours**, **View**, **Summary**, **Maps | Insights**, **Filter…**, **Reports**, **Expand**, **Help**. From **Maps | Insights** on the controls are in the same place in every view. Which buttons appear depends on the context and the current data. When the window is narrow the row first drops the details after the name, then the words on its buttons (they keep their icons), and wraps only when nothing is left to drop.

#### Single map toolbar

![Single map toolbar](../images/toolbar-single.png)

| | Button | Condition | What it does |
| --- | --- | --- | --- |
| <img src="../images/icons/download.svg" width="20" height="20"> | Download PNG | Always | Saves the current canvas at current zoom/rotation |
| <img src="../images/icons/zoomMode.svg" width="20" height="20"> | Zoom mode | Always | Drag to zoom into a region |
| <img src="../images/icons/zoomIn.svg" width="20" height="20"> <img src="../images/icons/zoomOut.svg" width="20" height="20"> <img src="../images/icons/reset.svg" width="20" height="20"> | Zoom in / Zoom out / Reset | Always | Step zoom; Reset returns to fitted view |
| <img src="../images/icons/pan.svg" width="20" height="20"> | Pan mode | Always | Drag to pan |
| <img src="../images/icons/boxSelect.svg" width="20" height="20"> | Box select | Always | Drag to select a group of dies; fires `onSelect` when provided |
| <img src="../images/icons/mode.svg" width="20" height="20"> | Plot mode | Always | Opens mode menu: Test value, Hard bin, Soft bin, PAT verdict, and Stacked modes (only when map was built with `lotStack`) |
| <img src="../images/icons/palette.svg" width="20" height="20"> | Colours | Always | Opens the data colour schemes, **Reverse gradient** and **Greyscale** (value modes) and **Use colours from bin definitions** |
| <img src="../images/icons/logScale.svg" width="20" height="20"> | Log scale | Value / stacked-values mode only | Toggles log₁₀ colour normalisation; disabled when min ≤ 0; hidden whenever a solid pass/fail display is active or the active test is functional (log scale has no effect on pass/fail colouring) |
| <img src="../images/icons/specRange.svg" width="20" height="20"> | Colour bar range | Value mode, test has `limitLow` or `limitHigh`, pass/fail display off | Toggles the colour bar's numeric range between the test-limit range (`[limitLow, limitHigh]`) and the data range (actual min/max). Dies outside the limits are flagged with ▽/△ markers in both. |
| <img src="../images/icons/overlays.svg" width="20" height="20"> | View | Always | Menu: **Overlays** (Ring boundaries, Quadrant lines, Die labels, Reticle grid when reticles are present, XY indicator, Axis labels, Limit and Test pass/fail, Mark failing dies, Clear overlays, Compact layout when offered), **Legend** (position: Right, Compact, Left, Top, Bottom, Floating; hard bin, soft bin and metadata modes only) and **Orientation** (rotate, flip horizontal, flip vertical, reset) |
| <img src="../images/icons/filter.svg" width="20" height="20"> | Filter… | Always | Opens the filter window: one filter for the map, the gallery and Insights |
| <img src="../images/icons/findings.svg" width="20" height="20"> | Summary | Only when `statsSummary` is provided | Toggles the Summary panel. The panel has no close button of its own |
| <img src="../images/icons/export.svg" width="20" height="20"> | Reports | Always | Menu: **Summary report** and **Data tables** for the wafer as shown |
| <img src="../images/icons/analysis.svg" width="20" height="20"> | Maps \| Insights | Unless `insights: { enabled: false }` | Swaps the map for this wafer's own chart suite — see [The Insights tab](galleries.md#the-insights-tab) |
| <img src="../images/icons/expand.svg" width="20" height="20"> | Expand | Unless `showExpandButton: false` | Opens the map in an enlarged modal overlay; canvas reparented — no view rebuild. A maximise button in the modal grows it to fill the window (`F`). `E` key shortcut (also disabled when `showExpandButton: false`). Hidden (and `E` disabled) while the Insights tab is open — see below. |
| <img src="../images/icons/help.svg" width="20" height="20"> | User guide | Only when `showHelpButton: true` | Opens the built-in end-user guide — a real, separate window when available, falling back to an in-page non-modal floating window when `window.open` is blocked (some embedded WebViews). Callable directly via `openUserGuide()` regardless of `showHelpButton`. `userGuideExtension` inserts a host app's own documentation into it, see [API reference](../api/render-map.md#511-user-guide-extension) |

A gallery card's detached window shows the full toolbar. In the gallery, cards show only the navigation controls
(save image, zoom, pan, select, chart) — the view controls (mode, View, and so on) live in the
shared gallery bar.

**While the Insights tab is open**, the buttons that act on the map (the map tools, Plot mode, View, Summary) are
hidden; Maps | Insights, Colours, Filter…, Reports, Expand and Help stay. Each chart panel inside
Insights has its own Expand, in its ⋯ menu, for enlarging that one chart instead.

#### Gallery control bar

![Gallery control bar](../images/toolbar-gallery.png)

The gallery control bar is always visible above the card grid.

| | Button | Condition | What it does |
| --- | --- | --- | --- |
| <img src="../images/icons/mode.svg" width="20" height="20"> | Plot mode | Always | Same mode menu as single map; stacked modes always available in the gallery |
| <img src="../images/icons/palette.svg" width="20" height="20"> | Colours | Always | The same menu, in the top row; applies to all cards and charts |
| <img src="../images/icons/aggr.svg" width="20" height="20"> | Aggregation method | Stacked test values mode only | Selects mean, median, std dev, min, max, or count; re-aggregates all cards immediately |
| <img src="../images/icons/logScale.svg" width="20" height="20"> | Log scale | Value / stacked-values mode only | Toggles log₁₀ colour normalisation; disabled when min ≤ 0; hidden whenever a solid pass/fail display is active or the active test is functional (log scale has no effect on pass/fail colouring) |
| <img src="../images/icons/specRange.svg" width="20" height="20"> | Colour bar range | Value mode, test has `limitLow` or `limitHigh`, pass/fail display off | Toggles the colour bar's numeric range between the test-limit range (`[limitLow, limitHigh]`) and the data range (actual min/max). Dies outside the limits are flagged with ▽/△ markers in both. |
| <img src="../images/icons/overlays.svg" width="20" height="20"> | View | Always | Menu for all cards: **Overlays** (as on a single map; Reticle grid when any card has reticles), **Legend** (**Legend on each map** toggle, off by default — the lot legend strip stands in for it — then the per-card legend position, available only when it is on), **Orientation**, **Columns** (**Auto**, or 1–5; Auto sizes columns from die pitch) and **Selection** (**Select the same dies on every wafer**) |
| <img src="../images/icons/filter.svg" width="20" height="20"> | Filter… | Always | The same filter as on a single map |
| <img src="../images/icons/findings.svg" width="20" height="20"> | Summary | Only when `lotStatsSummary` is provided | Toggles the Summary panel for every wafer in the gallery |
| <img src="../images/icons/export.svg" width="20" height="20"> | Reports | Always | Menu: **Summary report** and **Data tables** for the lot, and **Gallery image** (all cards as a single tiled PNG; not offered while Insights is open) |
| <img src="../images/icons/analysis.svg" width="20" height="20"> | Maps \| Insights | Unless `insights: { enabled: false }` | Swaps the card grid for the lot's chart suite — see [The Insights tab](galleries.md#the-insights-tab) |
| <img src="../images/icons/help.svg" width="20" height="20"> | User guide | Only when `showHelpButton: true` | Opens the built-in end-user guide — a real, separate window when available, falling back to an in-page non-modal floating window when `window.open` is blocked (some embedded WebViews). Callable directly via `openUserGuide()` regardless of `showHelpButton`. `userGuideExtension` inserts a host app's own documentation into it, see [API reference](../api/render-map.md#511-user-guide-extension) |


### Theming the chrome

wmap's chrome — the toolbar, gallery cards, summary panel, menus, tooltip — and the wafer **canvas** (background, axis labels, grid) are themed through `--wmap-*` CSS custom properties. Set them on any ancestor of the render container and everything wmap draws follows. Every token has a light default, so you override only what differs; a host that sets nothing gets the default light appearance.

![Four-wafer gallery with the summary panel open, rendered in the Nord theme via --wmap-* tokens](../images/guide-theming.png)

```css
/* The Nord theme shown above — set on a wrapper around the render container */
.my-nord-wrap {
  --wmap-canvas-bg:   #2e3440;   /* the wafer canvas */
  --wmap-surface:     #323846;   /* cards, menus, toolbar */
  --wmap-panel-bg:    #2b303b;   /* summary panel */
  --wmap-border:      #434c5e;
  --wmap-text:        #e5e9f0;
  --wmap-text-muted:  #a6adbb;
  --wmap-icon:        #d8dee9;
  --wmap-icon-hover:  #88c0d0;   /* accent — hover/active affordances */
  --wmap-icon-active: #88c0d0;
  --wmap-selected:    #88c0d0;   /* finding-drilldown card outline */
  /* …see the full token table in the API reference… */
}
```

To follow the OS preference, put the light values on `:root` and override in a `@media (prefers-color-scheme: dark)` block. Canvas colours are re-resolved on a theme change or light/dark flip, so the wafer repaints to match.

The **data colours** (the colours of the dies, charts and tints) are separate: they are controlled by `dataColors` (see [Data colours](#data-colours)), not these tokens, and do not follow the chrome accent. The wafer itself is drawn on the canvas colour, so it follows the theme.

**→ [Demo: Theming with `--wmap-*` tokens](../examples/theming.html)** · full token reference in the [API docs](../api/render-map.md#541-theming-wmap-custom-properties)


### Data colours

One choice, `dataColors`, sets every colour that stands for data, on every map, chart, table tint, panel bar and report.
Each colour has one job, decided by what it means, and a scheme supplies a colour set for each:

| Role | Used for | Rule |
| --- | --- | --- |
| Measured | Test value maps, stacked value maps, charts coloured by a measurement | A ramp from low to high; Reverse flips it |
| Good to bad | Yield, pass rate, Ppk class, yield shortfall tints | Lightness changes one way only, worst strongest, with no pale neutral middle; 100% is a colour of its own; the key is linear from 0% to 100%, so equal distances on it are equal differences in yield |
| Signed | Difference maps, z-scores, correlation | One hue below, another above, a light neutral between |
| Counts | Stacked count maps, count heatmaps | Quiet when none, stronger with more |
| Categories | A split, a lot, a wafer, a metadata value | A short list of clearly different colours; it wraps |
| Bins | Hard and soft bin colours, the pass/fail display of a value map | Pass colours and fail colours, by bin number |

Five schemes are built in: **Classic** (the default), **Okabe-Ito** (colour-blind safe for bins and for pass against
fail), **Calm** (muted, for low-glare themes), **Vivid** (strong colours for bright rooms) and **Night** (made for dark
themes). Every ramp carries its order in lightness, so it reads under the common kinds of colour blindness and in
greyscale, and no bin colour is black or near-black. `listDataColorSchemes()` lists them.

- **`dataColors`** — the scheme's name. A change reaches every map, chart and table at once.
- **`reverseValueScheme`** — flips the measured ramp, offered in the menu as **Reverse gradient** when a map shows a
  measured value. The counts, signed and good-to-bad scales are never reversed: their direction is their meaning.
- **`greyscaleValues`** — draws the measured ramp in greys, dark for low and light for high, whatever the scheme; offered
  as **Greyscale** beside Reverse gradient. It applies to the dies, the colour bar, the mapless summary, the charts that
  use the measured ramp and the reports. Bins, categories and every other scale keep their colours. Combine it with
  `reverseValueScheme` for "more ink means more".

The **Colours** button is a text button beside Plot mode, so it is in reach from both views. Its menu lists the
schemes, each with a strip of its colours, then **Reverse gradient** and **Greyscale** when they apply, then **Use colours from bin
definitions** when a definition carries a colour. When you register a bin palette or value gradient of your own (below),
the menu adds **Bin colours** (on bin maps and in Insights) or **Value colours** (on value and stacked maps), listing yours
under their labels after **Scheme colours**. A stacked count map uses the scheme's counts scale, so a count of zero stays
quiet, unless a value gradient of your own is chosen.

All of these are `WaferPreferences` keys (`dataColors`, `binColorScheme`, `valueColorScheme`, `reverseValueScheme`,
`greyscaleValues`, `useDefinedBinColors`), so `onViewOptionsChange` reports a change with category `'preference'`: save
them there and pass them back in `viewOptions` to remember a reader's choice.

#### Custom colour schemes

There are three ways to bring your own colours, from the smallest to the largest:

| You want | Use | What it changes |
| --- | --- | --- |
| A standard colour for particular bins (a site's bin colour sheet) | `BinDef.color` on `hbinDefs` / `sbinDefs` | Those bins only; the reader can turn it off with **Use colours from bin definitions** |
| Your own bin palette, or your own gradient for test values | `registerBinColorScheme` / `registerValueColorScheme`, chosen with `binColorScheme` / `valueColorScheme` | The bin colours, or the value colours, whichever data colour scheme the reader picks |
| A complete set to match your application's theme | `registerDataColorScheme`, chosen with `dataColors` | Every colour that stands for data |

Register once at startup, before any `renderWaferMap` call; a registration is global for the life of the page and appears
in the Colours menu with no further wiring.

**A bin palette or value gradient.** A bin palette is two lists: `pass` colours, taken from bin 1, and `fail` colours,
taken from bin 2, each by bin number ([How bin colours are assigned](data.md#how-bin-colours-are-assigned)). A value
gradient is a function from `t` (0 for the lowest value, 1 for the highest) to a CSS colour.

```ts
import { registerBinColorScheme, registerValueColorScheme } from '@wafertools/wafermap';

registerBinColorScheme('site-bins', {
  label: 'Site bins',                        // shown in the Colours menu under Bin colours
  pass: ['#1a9850', '#91cf60'],              // bin 1, bin 2 if it passes, …
  fail: ['#d73027', '#4575b4', '#fdae61'],   // the first failing bin from bin 2, …
});
registerValueColorScheme('site-thermal', {
  label: 'Site thermal',                     // shown under Value colours
  forValue: (t) => `rgb(${Math.round(40 + 200 * t)}, 60, ${Math.round(220 - 180 * t)})`,
});

renderWaferMap(container, result, {
  viewOptions: { binColorScheme: 'site-bins', valueColorScheme: 'site-thermal' },
});
```

The reader can still pick any data colour scheme: your palette and gradient stay in place, and **Scheme colours** goes
back to the scheme's own. **Reverse gradient** applies to your gradient; **Greyscale** draws greys in its place.
`listBinColorSchemes()` and `listValueColorSchemes()` list what is registered, `'default'` in either option means the
scheme's own, and `'accessible'` is the Okabe-Ito scheme's colour-blind safe bins. `binColorsForMaps(results, {
binColorScheme })` gives the colours your palette draws, for a table or export of your own.

**Change colour… on one bin.** Pass `onEditBinColor(bin, kind)` (`kind` is `'hard'` or `'soft'`) and a reader can right-click a
bin's legend entry on a map or in the gallery strip, or a bin's chip in a chart's key (or press the Menu key or
Shift + F10 on it), and choose **Change colour…**, which calls your function. Open your own bin definitions there; a
bin's colour itself lives in `BinDef.color`. A left click still selects the bin, and the menu item and its tooltip
hint appear only when the function is supplied.

**A complete data colour scheme.** A scheme is a colour set for each role. Start from a built-in one and change what you need. Give `rating` (a yield or pass rate, 0% to 100%) a lightness that changes one way only: the worst yields the strongest, so on a light card they are the darkest and the best the palest, and on a dark card they are the brightest and the best the deepest. A yield has no neutral middle, and a pale middle makes 50% and 100% look alike in greyscale. Every colour is written `#rrggbb`.

```ts
import { registerDataColorScheme, listDataColorSchemes } from '@wafertools/wafermap';

registerDataColorScheme('my-brand', {
  label: 'My Brand',
  measured:   ['#1b2a49', '#2f6690', '#3a7ca5', '#81c3d7', '#f2f7f2'],                 // low to high
  rating:     { light: ['#7a1414', '#d4552a', '#e8a33a', '#c9d98a', '#a9dcf2'],         // worst to best, darkest to palest
                dark:  ['#ff9a80', '#e0883a', '#9a8a2c', '#2a8a8a', '#1c4a90'] },       // worst to best, brightest to deepest
  signed:     { light: ['#6a3d9a', '#c2a5cf', '#f7f7f7', '#acd39e', '#1b7837'],         // below to above
                dark:  ['#c2a5cf', '#5a4a6a', '#3e3e42', '#4a6a4a', '#acd39e'] },
  counts:     { light: ['#e3e3e3', '#fdd49e', '#fc8d59', '#d7301f', '#7f0000'],         // none to the most
                dark:  ['#3a3a3d', '#843016', '#c0441f', '#f07a45', '#fdc497'] },
  categories: ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#7B6FC4', '#8C6D31'],
  bins:       { pass: ['#1b7f3b', '#7cc68a'],                                           // from bin 1
                fail: ['#c62828', '#1565c0', '#ef6c00', '#6a1b9a'] },                   // from bin 2, no greens
  passFail:   { pass: '#1b7f3b', failLow: '#1565c0', failHigh: '#c62828' },
  quantity:   '#4e79a7',
});

// It now appears in the Colours menu automatically. Apply it programmatically:
ctrl.setOptions({ dataColors: 'my-brand' });
```

Register your schemes once, before any `renderWaferMap` call; they are global for the lifetime of the page. A scheme that is
incomplete is refused with an error, so a missing colour never draws a blank die. Choose colours the way the built-in ones
were chosen: order carried by lightness, nothing black or near-black, fail colours that are not greens.

**→ [Demo: Custom colour schemes](../examples/display-control.html#custom-schemes)**


![The Colours menu open on a three-wafer layout](../images/guide-color-schemes.png)


## Responding to user interaction

### Click and hover callbacks

```ts
renderWaferMap(container, result, {
  onClick: (die, event) => {
    console.log(`Clicked die (${die.x}, ${die.y})`);
    console.log('Hard bin:', die.hbin);
    console.log('Test values:', die.testValues);
    showDetailPanel(die);
  },
  onHover: (die, event) => {
    if (die) updateStatusBar(`(${die.x}, ${die.y})`);
    else     clearStatusBar();
  },
});
```

`onClick` and `onHover` receive the full `Die` object — `die.x`, `die.y`, `die.testValues`,
`die.hbin`, `die.sbin`, and any metadata you attached.  `onHover` receives `null` when the cursor
leaves a die.

### Box selection

The box-select button is always in the toolbar.  Provide `onSelect` to receive the selected dies when the user finishes a drag selection:

```ts
renderWaferMap(container, result, {
  onSelect: (selectedDies) => {
    console.log(`${selectedDies.length} dies selected`);
    const passing = selectedDies.filter(d => d.hbin === 1).length;
    showSelectionStats({ count: selectedDies.length, passing });
  },
});
```

Users can also click individual dies, Ctrl/Cmd+click to add to the selection, and
press Esc to clear.

### Programmatic selection

```ts
// Highlight a specific set of dies (e.g. from a table click):
const failingDies = result.dies.filter(d => d.hbin === 2);
ctrl.setSelection(failingDies);

// Clear:
ctrl.clearSelection();
```
**→ [Demo: Responding to user interaction](../examples/interaction.html)**


![Box-select drag with dies highlighted](../images/guide-interaction-box-select.png)

### Bin legend filter

In `hardBin` and `softBin` modes, clicking any row in the bin legend dims all dies that do not belong to that bin — making it easy to isolate a single failure category across the wafer. Click the same row again to clear the filter.

```ts
// Equivalent programmatic control:
ctrl.setOptions({ highlightBin: 2 });   // isolate bin 2
ctrl.setOptions({ highlightBin: undefined }); // clear
```

The filter also works in gallery view — clicking a legend row in the gallery toolbar highlights that bin across every card simultaneously.

![Bin legend filter — bin 2 selected, all other bins dimmed](../images/guide-bins-legend-filter.png)
