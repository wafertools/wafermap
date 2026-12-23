---
description: "User guide for wafer map apps built on wafermap: reading the maps, the toolbar, the Summary panel and findings, galleries and Insights charts."
---

# Wafer Map — User Guide

This guide describes the display and analysis features of the wafer map viewer.
It is written for users who may be semiconductor test engineers, device engineers, and yield engineers
or anyone else who may use a wafer map application — not for developers integrating the wafermap library.

Some features depend on what data the application has loaded (bin names, test
definitions, test limits, reticle geometry). Where this applies it is noted.

**Getting oriented.** The wafer map is an interactive viewer. A row of controls is always
present above the map — use it to change what the colours represent,
switch layers on the map, rotate or flip the wafer, zoom, select dies, and open the summary
panel. Hover any die for a tooltip; the panels and tooltips always report the
original die grid coordinates, never the on-screen position after a rotate or flip.

---

## 1. Reading the map

### 1.1 Die grid and coordinates

Each square on the wafer represents one die. The position labels you see — in
tooltips, axis ticks, and selection readouts — are **die grid coordinates**: usually the
X and Y step indices from the prober (integers such as −7, 0, 5). They are not
millimetre values.

These coordinates are always the original grid values. Rotating or flipping the
display does not change the coordinate labels — a die at (3, −2) always reads
(3, −2) regardless of how the wafer is oriented on screen.

### 1.2 Wafer orientation

The notch (shown as a V-notch or flat edge) marks the physical reference edge of
the wafer as configured. Use **Orientation** in the **View** menu to rotate or flip
the display to match your convention; die coordinates are unaffected. The first rotate
or flip also switches on the **XY indicator** (the +X/+Y arrows, in the View menu's Overlays), so
you can see which way the die coordinates now run. It stays on until you switch it off
there; **Reset orientation** leaves it as it is.

<div data-wmap-demo="bin-map" class="wmap-demo"></div>

*An example wafer bin map above and below the same wafer rotated 90°. The notch has moved, but die coordinates — shown in tooltips — remain their original grid/prober values.*

<div data-wmap-demo="orientation" class="wmap-demo"></div>


### 1.3 Die appearance

| Appearance              | Meaning                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Solid colour            | Active chart value — bin category or test measurement                               |
| Neutral grey (interior) | No data — die has no bin or test result in the loaded dataset                      |
| Dimmed fill (interior)  | Edge-excluded die — falls within the edge exclusion band configured for this wafer |
| Faded grey              | Die the **Filter…** drops — it does not meet the filter's conditions (see [Filtering wafers and dies](#filtering-wafers-and-dies)) |

A no-data die is not a fail; it simply has no result recorded. Edge-excluded dies are shown dimmed and are
not counted in yield calculations. Dies the filter drops are drawn faded and are counted nowhere: not in the legend, the
yield, the Summary panel or the findings.

The wafer disc has a ground of its own, a shade between the page and the text, under the dies and in the gaps
between them. A die whose colour is close to the page (a dark bin colour on a dark theme, a pale one on a light
theme) still reads as part of the wafer.

### 1.4 Legend and colour bar

**Bin modes** show a discrete colour legend: one swatch per bin, with bin number
and name if the application has supplied bin names. Passing bins are listed first,
then failing bins from the most dies to the fewest — the same order as the Summary
panel and reports.

**Value mode** shows a continuous colour bar: the colour scale runs from the minimum
to maximum value, with units when available. The colour bar is informational only —
clicking it has no effect. To switch to a pass/fail view, use the **Limit pass/fail**
or **Test pass/fail** option in the View menu (available when test limits are
defined, or a recorded verdict exists, for the active test).

**Limit pass/fail mode** replaces the colour bar with a small legend: Pass,
Fail high, and Fail low swatches (only the categories that apply to the test's
limits) with a die count beside each. This judges dies against the test's lower
and upper test limits.

**Test pass/fail mode** replaces the colour bar with a **Pass / Fail legend** and die
counts, coloured by the tester's own **recorded** verdict for that test — not a
limit judgement. A test with no measured value (a functional, go/no-go test)
always displays this way; selecting it switches the map into Test pass/fail
automatically, since there is nothing to plot on a gradient.

Every map also shows a short **title** by the colour bar or legend naming what is
displayed — the test name (and number, in limit pass/fail mode), the bin type, or the stacked
wafer count.

Clicking a bin swatch in the legend filters the display to that bin: every other bin is
faded towards the background. **Ctrl / Cmd + click** adds or removes further bins, so several can be shown
together. Clicking the only bin shown again clears the filter. A bin's row in the Summary panel is the same
control: it filters the map in the same way, is marked while its bin is filtered in, and selects no dies
(see [Highlight bin](#3-toolbar-controls)).

### 1.5 Wafers and dies with no position data

Not every die necessarily has a reported grid position — some data sources supply bin or test
results with no X/Y coordinates at all, for some or every die on a wafer.

**A fully positionless wafer** never renders as a map or gallery card — showing dies at
fabricated positions would risk being misread as real spatial layout. Instead the card shows a
compact summary matching the active plot mode: a **bin breakdown** (coloured the same as a
positioned card's own bin legend) for hard/soft-bin modes, or a **histogram** for value mode —
coloured through the same colour scheme, log-scale, and limit/data-range settings the map itself
uses, so switching those in the toolbar updates the chart the same way it would a real map. A
**View die list** toggle switches to the full per-die table (part ID, position/site, hard bin, soft bin,
every test value) with its own CSV export; **View chart** switches back.

**A mixed wafer** — some dies positioned, some not — renders its normal map for the positioned
dies, plus an expandable **"+N dies without position data"** footer beneath the card. Expanding
it (click the footer or its chevron) shows the same chart/die-list toggle, scoped to just the
unpositioned subset.

The spatial-only controls (zoom, pan, box select, save image, and the View menu) are hidden on a fully positionless card, since there's no map for them to act
on. Plot mode and colour scheme stay available — both still drive what the summary shows.

Findings that depend on physical layout — edge ring, quadrants, sectors, reticle position,
cluster and pattern detection — only ever consider positioned dies, so a positionless wafer
contributes none of these. Everything else — yield, bin counts, per-test statistics, and the
Insights tab's histograms/correlation/scatter — still includes every die, positioned or not.

---

## 2. Plot modes

The active plot mode determines what the colour of each die represents. Use the
**Plot mode** toolbar dropdown to switch. Available modes depend on what data the
application has loaded.

| Mode                    | Colour represents                                            | Typical use                                    |
| ----------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| **Hard bin**            | Physical sort result (hard bin number)                       | Yield categorisation, pass/fail map            |
| **Soft bin**            | Test-program failure category (soft bin number)              | Failure mode breakdown                         |
| **Test value**          | A single numeric measurement                                 | Parametric heatmap — leakage, Idsat, Vth, etc. |
| **PAT verdict**         | Part average testing verdict of the die (within, outlier, fails) | Where the PAT outliers are, wafer by wafer  |
| **Stacked hard bins**   | Hard bin occurrence counts aggregated across multiple wafers | Lot-level yield patterns                       |
| **Stacked soft bins**   | Soft bin occurrence counts aggregated across multiple wafers | Lot-level failure mode patterns                |
| **Stacked test values** | Aggregated test values across multiple wafers                | Lot-level parametric trends                    |

Stacked modes are only available on lot-stack maps (multiple wafers combined into
one display). The panel identifies how many wafers were stacked and which
aggregation method is active.

### Test value mode — colour bar range and test limits

When test limits are defined for the active test, two additional display options
become available:

- **Colour bar range — Data / Limits**: switches the colour bar scale between the
  actual data extent and the test limits. This affects only the colour bar's
  range, never how failing dies are shown. In **both** ranges every die is
  coloured by the gradient so you can read the value distribution, and dies
  outside the test limits are marked with a triangle — pointing **down (▽) for below the low limit**, **up (△)
  for above the high limit** — so they stand out without leaving the distribution. The
  triangle is drawn black or white per die for contrast against its own colour, so
  it stays visible under any colour scheme, and its shape (not colour) carries the
  below/above-limit meaning. On dies too small to carry one (under 5 pixels, as on a dense
  wafer zoomed out) the triangles are left off and the colour bar says **▽△ limit marks: zoom
  in**; zoom in and they appear.
- **Limit pass/fail**: when active, dies within the test limits are shown in
  a pass colour and dies outside them are highlighted — **blue for below the
  low limit**, **red for above the high limit**. Both flags apply
  independently; a die can be flagged on either or both limits. A Pass/Fail legend
  replaces the colour bar, listing each applicable category with its die count.

Some tests have no measured value at all — a continuity check or any other
go/no-go test, where the only result is a recorded pass or fail. Selecting one
of these **functional tests** as the active test switches the map into
**Test pass/fail** automatically: a Pass/Fail legend by die count, coloured by
the tester's own recorded verdict rather than a limit judgement (there is
no gradient to fall back to). **Test pass/fail** is also available as an
option in the View menu on an ordinary parametric test when it carries recorded
verdicts, as an alternative to limit judgement.

### Values outside a limit set

A tester that runs out of range records its rail instead of a reading: a current held at the compliance clamp, a voltage at the supply, an
open-circuit value. A test can carry **validity limits**, the range a real measurement lies in, and a value outside them is not a reading. It
is **missing** for that test on that die: grey on the map, and left out of the statistics and every chart, so one clamp cannot stretch the colour
scale or move the mean, σ and Cpk. Which limit set a value must lie inside is the host's choice. The usual one is the validity limits, which only
affect tests that have them; a host can instead keep only values inside the specification limits or the test limits, or filter nothing.

Nothing is hidden. Hover a grey die and the tooltip names the excluded value and the limit set. The Summary panel's Test values table shows the
total beside **N** and an **Excl.** column, and the same count appears in the histogram and box plot captions, the capability tooltip and caption,
the My charts tab's footnote, the report and the CSV exports. The build also lists it among the data warnings. The bin map and each die's pass/fail are
the tester's own and do not change, so yield is the same with the filter on or off.

<div data-wmap-demo="value-heatmap" class="wmap-demo"></div>

<div data-wmap-demo="spec-passfail" class="wmap-demo"></div>

---

### Derived tests (†)

A test name marked **†** in front is a *derived* test: its value was calculated
from other tests on the same die — a difference, a ratio, a margin — rather
than measured by the tester. It behaves like any other test: you can map it,
chart it and find patterns in it.

The dagger appears wherever the test is named — the map title, tooltips, the
plot-mode test list, Insights charts and their test pickers, findings, the
Summary panel, the die list and reports — always in front of the name, so in a
list the derived tests line up in a column down the left edge. The words
**† Derived, not measured** always appear nearby. Hovering over a derived
value, or reading the key line under a table or findings list, shows the
expression it was computed from, e.g. `t[1020] - t[1010]`. The numbers in
square brackets are the test numbers it reads. In a CSV export the expression
appears in a **Derived from** column instead.

## 3. Toolbar controls

The top row sits above the map and is always visible. It is one bar, the same on a single map, on a gallery and on Insights. It holds the wafer or lot name, what
you can change about how it is drawn (**Plot mode**, **Colours**, **View**), and the controls for the page as a whole (**Summary**, **Maps | Insights**,
**Filter…**, **Reports**, **Expand** and **Help**). **Maps | Insights** and **Filter…** are in the same place in every view: only the controls to their left
(the map tools, **Plot mode**, **View** and **Summary**) come and go. Each card in a gallery also has a small row of map tools of its own. The wafer or lot details beside the name show the fields that fit; **N more fields** opens a card listing every field with all its values, and a card's own name opens the same kind of list for that wafer.
Controls that do not apply to the current mode are hidden, and a control that applies but cannot be used just now (a greyed, faded one) says why when you
hover it. (Hovering the map
shows die tooltips — a separate thing from the toolbar, which is always present.)

![Single-map toolbar](images/toolbar-single.png)

### Single map

The top row reads, left to right: the wafer's name (with its details, which you can open), the map tools, **Plot mode**, **Colours**, **View**, **Summary**, **Maps | Insights**, **Filter…**, **Reports**, and last **Expand** and **Help** at the right edge. The gallery's top row has the same order, without the map tools, which sit on each card. When you switch to Insights, **Plot mode**, **View**, **Summary** and the map tools go, and everything from **Maps | Insights** on stays exactly where it was.

When the window is narrow the row makes room in steps, so no control is cut off, and it keeps the same words on its buttons in Insights as it had on the map: the metadata after the wafer's name goes first, then the word on **Plot mode**, then the words on the other buttons (they keep their icons), then the ▾, and last **Maps | Insights** gets narrower. Only when all of that is spent does the row wrap onto a second line. On a map with room, the map tools sit in the row; when they do not fit with all the words showing, they move to a row of their own at the top right of the map, beside the Summary panel and never over it. When there is no room for the Summary panel beside the maps, as on a phone, it sits below them at full width.

|                                                               | Control            | Description                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| <img src="images/icons/mode.svg" width="20" height="20">      | Plot mode          | Switches the active plot mode (see [Plot modes](#2-plot-modes)). When the toolbar has room on one row, the button also names the current mode (**Hard bin ▾**, or the test's name); otherwise it is the icon alone, and its tooltip says **Plot mode:** and the mode. When multiple tests are available, a test selector appears alongside it.                                                                                                                                                               |
| <img src="images/icons/overlays.svg" width="20" height="20">  | View               | Menu of how the map is drawn, apart from its colours. **Overlays**: optional display layers (see [The View menu](#the-view-menu)). **Legend**: where the bin legend sits, in the bin modes. **Orientation**: rotate and flip the wafer, in four small buttons. The button shows as pressed while anything in the menu differs from the map as it was built. |
| <img src="images/icons/palette.svg" width="20" height="20">   | Colours            | Beside **Plot mode**, so you can reach it from both **Maps** and **Insights**. It lists the **data colour schemes** (Classic, Okabe-Ito, Calm, Vivid and Night), each with a strip of its colours. One choice sets every colour that stands for data, on every map, chart, table tint, panel bar and report (see [Data colours](#data-colours)). When the map shows a measured value it also offers **Reverse gradient** and **Greyscale**. |
| <img src="images/icons/logScale.svg" width="20" height="20">  | Log scale          | Test value and Stacked test values modes only. Applies a log₁₀ scale to the colour mapping. Only active when all displayed values are positive. Hidden whenever a pass/fail display is active or the active test is functional.                                                                       |
| <img src="images/icons/specRange.svg" width="20" height="20"> | Colour bar range     | Test value mode with test limits only. Toggles the colour bar between the **limit range** (default — the colours mean the same thing on every wafer, so maps are comparable) and the **data range** (stretches the scale to the values actually present, which shows more contrast but is not comparable between wafers). |
| <img src="images/icons/zoomMode.svg" width="20" height="20">  | Zoom mode          | Click and drag to draw a zoom region.                                                                                                                                                                                                                                                                  |
| <img src="images/icons/zoomIn.svg" width="20" height="20">    | Zoom in            | Zooms in one step.                                                                                                                                                                                                                                                                                     |
| <img src="images/icons/zoomOut.svg" width="20" height="20">   | Zoom out           | Zooms out one step.                                                                                                                                                                                                                                                                                    |
| <img src="images/icons/reset.svg" width="20" height="20">     | Reset zoom         | Returns the map to the default fitted view.                                                                                                                                                                                                                                                            |
| <img src="images/icons/pan.svg" width="20" height="20">       | Pan mode           | Click and drag to pan the map.                                                                                                                                                                                                                                                                         |
| <img src="images/icons/boxSelect.svg" width="20" height="20"> | Box select         | Click and drag to select a rectangular group of dies (see [Box select](#43-box-select)). This is the mode a map opens in.                                                                                                                                                                             |
| <img src="images/icons/drilldown.svg" width="20" height="20"> | Chart | Opens a menu of charts drawn from the selected dies, or from the whole wafer when nothing is selected (see [Charting dies and wafers](#44-charting-dies-and-wafers)). Only shown when there is something to chart. |
| Summary                                                       | Summary            | Opens and closes the [Summary panel](#6-summary-panel) beside the map. The panel has no close button of its own: use this one. While Insights is open the button is hidden, since there is no map for the panel to highlight. |
| Filter…                                                       | Filter…            | Narrows the map, the gallery and every Insights tab to the wafers and dies that meet conditions you set (see [Filtering wafers and dies](#filtering-wafers-and-dies)). It does not move between the map, the gallery and Insights. |
| <img src="images/icons/export.svg" width="20" height="20">    | Reports            | Menu of what you can take away from the whole wafer: **Summary report** (a printable full-detail report) and **Data tables** (the interactive, filterable tables, with CSV export and Copy). Saving the map as a picture is the camera in the map tools. |
| <img src="images/icons/expand.svg" width="20" height="20">    | Expand             | Opens the map in an enlarged modal overlay. Opening the Summary panel in it widens the modal by the panel's width, so the map keeps its size. A maximise button in the modal grows it to fill the window (or press **F**). Press **Esc** or click outside to close. Useful for detailed inspection without changing the main view. Works in the Insights view too, where it opens the whole chart suite in a wide modal — useful because those charts interact and are best read side by side. Each chart can also be expanded on its own, with the expand button beside its ⋯. |
| <img src="images/icons/download.svg" width="20" height="20">  | Save image         | Downloads the current map view as a PNG. Captures the canvas as displayed, including all active overlays and the legend.                                                                                                                                                                               |
| <img src="images/icons/warning.svg" width="20" height="20">   | Data warnings      | Appears **only when there is something to report** about the data behind the map. Click it for the details. A red ⛔ means the map may be positionally wrong — usually that wafer geometry was guessed rather than supplied, so dies may not sit where they appear to. An amber ⚠ means something expected is missing or was skipped, but what is drawn is correct. |
| <img src="images/icons/help.svg" width="20" height="20">      | User guide         | Opens this guide.                                                                                                                                                                                                                                                                                      |


**This guide's own window** (and a gallery card detached into its own window,
see [Section 3 — Gallery](#gallery) below) is a floating window, not a modal —
its header shows collapse, maximize, and close buttons, and it can be dragged
and resized by its corner grip. Collapse shrinks it to a small title strip
without closing it; click the same button (now **Show contents**) to restore it.
While the window is maximized only restore and close are shown.

**Highlight bin** — in bin modes, click any bin swatch in the legend, or a bin's row in the Summary panel, to
highlight that bin and fade all others. Click again to clear. Useful for isolating a specific
failure category across the wafer.

<div data-wmap-demo="bin-highlight" class="wmap-demo"></div>

*Bin 2 (Fail) highlighted — all other bins are dimmed.*

**Bin colours** — a bin's colour tells you whether it passed before you read the legend:
passing bins take the scheme's pass colours (shades of green, or of teal or cyan in some schemes) and failing bins never do, whichever bin numbers
your test program uses. Each bin number keeps its colour: bin 7 is the same colour in every
lot, every gallery and every screenshot, however many dies it holds, so you can learn your
program's colours. Hard and soft bins are coloured separately, so hard bin 3 and soft bin 3
are different colours. A scheme has a limited number of bin colours, so bins far enough
apart in number repeat one — when two of them are on screen together a **Data warnings**
entry names them, and you can tell them apart with the legend, the tooltip, or by
highlighting one bin at a time.

### Data colours

**Colours ▾**, a button in the top row beside **Maps | Insights**, chooses the colours that stand for data. One choice reaches every map, chart, table tint, panel bar and report, so a colour means the same thing everywhere. Five sets are built in: **Classic** (the first), **Okabe-Ito** (made for colour-blind readers), **Calm** (soft colours), **Vivid** (strong colours for a bright room) and **Night** (made for dark themes). Each row shows a strip of its colours. An application can add sets of its own.

- **Reverse gradient** appears when the map shows a measured value (a test value, or stacked test values). It flips the value colours, so high values take the colour low values had. It does not change yields, counts or differences, whose colours have a fixed meaning.
- **Greyscale** appears beside Reverse gradient. It draws the value colours in greys, dark for low and light for high, so the map still reads in a black-and-white print or without colour. It changes the measured values only: bins, categories and the other scales keep their colours. Use it with **Reverse gradient** for "more ink means more".
- **Use colours from bin definitions** appears when a bin definition carries a colour. Tick it to draw those bins in the colours the definitions give, and untick it to draw every bin in the set's own colours.
- **Bin colours** and **Value colours** appear when the application has bin colours or value colours of its own. They are listed by name, and they stay when you pick another set above. **Scheme colours** draws the set's own bin colours or value colours instead.
- **Change colour…** is on a bin's own menu, where the application supports it: right-click a bin in the legend (or press the Menu key or **Shift + F10** on it), or a bin's chip in a chart's key, and choose **Change colour…**. The application then opens its bin definitions at that bin.

In every set a pass bin has its own colours, apart from the colours of the fail bins. A yield or pass rate runs on one fixed scale, from 0% to 100%, and 100% is a colour of its own. A count of zero is the quiet colour of the card, so a bin with no dies never looks like a problem.

### The View menu

**View** holds how the map is drawn, apart from its colours, in sections. The button shows as pressed while anything in the menu differs from the map as it was built. The menu scrolls inside itself if the window is short.

**Overlays** switch optional display layers on and off:

- **Axis labels** — the die coordinates along the bottom and left edges. They appear when you zoom; this row shows
  them all the time, or hides them. **Clear overlays** returns to showing them on zoom. Labels run across the dies
  and no further, and sit clear of the legend wherever it is placed
- **XY indicator** — arrows showing which way the X and Y die coordinates run
- **Ring boundaries** — concentric ring divisions that match the spatial analysis zones
- **Quadrant lines** — divides the wafer into NE, NW, SE and SW quadrants
- **Die labels** — draws the (x, y) grid position inside each die (useful at high zoom)
- **Reticle grid** — stepper field grid (only shown when reticle geometry is configured)
- **Limit pass/fail** — pass/fail colouring for Test value mode, judged against the test limits, when the active test defines them
- **Test pass/fail** — pass/fail colouring for Test value mode, coloured by the tester's recorded verdict; always on for a functional (no measured value) active test
- **Mark failing dies** — a hatch on dies that did not pass, so pass and fail stay readable without colour
- **Compact layout** — on a multi-project wafer only (see [Compact layout](#compact-layout))

**Legend** (bin modes) sets where the bin legend sits: **Right**, **Compact**, **Left**, **Top**, **Bottom** or **Floating**, as one line of choices. In a gallery, **Legend on each map** comes first: off (the default) the legend above the grid stands in for every card's, and the position choices are greyed until you turn it on.

**Orientation** is four small buttons in one line: **Rotate 90° clockwise** (applies cumulatively), **Flip horizontal**, **Flip vertical** and **Reset orientation**. These change only how the wafer is drawn — die coordinates in tooltips and labels are always the original values, whatever the orientation. Reset is worth knowing about: rotation and mirroring do not combine in the order you applied them, so undoing a few clicks by clicking again does not reliably get you back. Reset does, and is greyed when you are already there.

In a gallery the menu also has **Columns** (**Auto**, or 1 to 5 columns of cards) and **Selection** (see [Select on every wafer](#gallery)).

<div data-wmap-demo="overlays" class="wmap-demo"></div>

*Ring boundaries, quadrant lines, and XY indicator all active.*

### Compact layout

On a multi-project wafer, each reticle holds only a few of your dies, so the map is mostly empty and the dies you care
about are small. When the occupied columns and rows repeat at a regular pitch, the View menu offers
**Compact layout**. Switch it on and the empty rows and columns disappear, so your dies are drawn as one grid at a
much larger size, with each group of dies outlined so you can still see the reticles they came from.

![A multi-project wafer in the wafer view](images/guide-compact-wafer.png)

![The same wafer in the compact layout](images/guide-compact-layout.png)

*The same synthetic wafer in the wafer view and in the compact layout.*

- **Nothing is left out.** Only the arrangement changes. Every die is still drawn and counted, so the legend, yield
  and statistics are the same as in the wafer view. A die that has no bin (for example one that carries metadata only)
  keeps its place, shown in the no-data grey.
- **Coordinates stay original.** Hovering a die and the axis labels give its real die coordinates, not its position
  in the compact grid.
- **Orientation.** The notch marker shows the wafer orientation and follows rotation and flips. The **XY indicator**
  works as it does on the wafer view, drawn in a margin beside the grid.
- **No wafer outline.** The wafer circle, ring boundaries, quadrant lines and reticle grid describe the physical
  wafer, which the compact grid no longer follows, so those rows are greyed out while the layout is on.
- **Galleries.** All cards share one layout, built from every wafer shown, so wafers can be compared cell for cell.
  Each card is as tall as its map needs, so more of them fit on screen; a quarter turn swaps a card's width and height.
- **Axis labels.** With the Axis labels row on, the first column of each group of dies is labelled with its real die
  coordinate, which marks the reticle boundaries; zoom in far enough and every die is labelled.
- **When it is offered.** The layout is offered when the occupied columns and rows repeat. If you supply
  `reticleConfig`, it is offered when they repeat at the reticle width and height or a multiple of it (a product on every second reticle repeats at twice the width). Random missing dies do not repeat, so
  a wafer that merely has holes is not offered it. Developers can switch it on regardless with
  `viewOptions: { compact: true }`.

**Layout diagnostics** appears in the View menu while Compact layout is on. It shows what the detector saw as counts and scores only: it holds no
die positions, bins, test values or wafer names. If the compact layout does not look the way you expect, copy the text or save
it as a file and send it to whoever supports this software.

### Keyboard shortcuts

| Key                      | Action                                                  |
| ------------------------ | ------------------------------------------------------- |
| **E**                    | Open the map in an enlarged modal overlay               |
| **F**                    | Maximise / restore the modal (when expanded)            |
| **Esc**                  | Close the expanded modal, or clear the die selection    |
| **Ctrl / Cmd + click**   | Add a die to the current selection                      |
| **Right-click**, **Menu key** or **Shift + F10** | Chart the selected dies, or the whole wafer (see [Charting dies and wafers](#44-charting-dies-and-wafers)) |
| **Mouse wheel / scroll** | Zoom in and out at the cursor                           |
| **Ctrl / Cmd + `+`** / **`-`** | Zoom in / zoom out                                |
| **Ctrl / Cmd + `0`**     | Reset zoom to the fitted view                           |
| **Arrow keys**           | Pan the map                                             |
| **Space (hold) + drag**  | Temporarily pan without leaving the current tool        |
| **1** to **5**, **0**    | Over a gallery (or with focus in it) or on the Insights tab: set that many columns of cards; over a chart of panels: that chart's columns. **0** is Auto (same as the Columns control) |
| **S**                    | Over a gallery (or with focus in it): turn **Small maps** on or off (same as in the Arrange menu) |

![The View menu open](images/guide-display-legend-style-menu.png)

### Gallery

The gallery control bar applies to all cards simultaneously.

|                                                              | Control       | Description                                                                                                                                                                        |
| ------------------------------------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="images/icons/mode.svg" width="20" height="20">     | Plot mode     | Switches the plot mode for all cards. Names the current mode beside the icon when the toolbar has room on one row.                                                                                                                                              |
| <img src="images/icons/palette.svg" width="20" height="20"> | Colours       | Beside **Plot mode**. The data colour schemes for all cards and charts, with **Reverse gradient** and **Greyscale** when the cards show a measured value. |
| <img src="images/icons/overlays.svg" width="20" height="20"> | View          | Menu for all cards at once. **Overlays**: the display layers. **Legend**: **Legend on each map** adds a legend to every card as well as the shared one above the grid (off by default); while it is on, in bin modes, you also choose where that legend sits on each card. **Orientation**: rotate and flip. **Columns**: **Auto**, or 1 to 5 (or press **1** to **5**, or **0** for Auto, while the pointer is over the gallery or focus is in it; it offers no more columns than there are cards). **Selection**: **Select the same dies on every wafer**. |
| <img src="images/icons/arrange.svg" width="20" height="20"> | Arrange       | Menu for the order and size of the maps. **Sort by**: load order, yield (lowest or highest first) or name. **Group by**: a wafer attribute, such as split or tester, the same choice as **Group by** in Insights. **Maps**: **Small maps**. See [Arranging the maps](#arranging-the-maps). |
| <img src="images/icons/export.svg" width="20" height="20"> | Reports       | **Summary report** and **Data tables** for the whole lot, and **Gallery image**, which saves the full grid of maps as a single PNG, with the lot legend above it. |
| <img src="images/icons/aggr.svg" width="20" height="20"> | Aggregation method | Stacked modes only. Selects how values from multiple wafers are combined per die position: Mean, Median, Std Dev, Min, Max, or Count. |
| <img src="images/icons/logScale.svg" width="20" height="20"> | Log scale     | Test value and Stacked test values modes only. Applies a log₁₀ scale to the colour mapping for all cards. |
| <img src="images/icons/specRange.svg" width="20" height="20"> | Colour bar range | Test value mode with test limits only. Toggles all cards between the limit range and the data range. Leave it on the test limits when comparing wafers — the data range rescales per view. |
| <img src="images/icons/warning.svg" width="20" height="20"> | Data warnings | Appears only when something is worth reporting about the wafers shown. Collected across every wafer and de-duplicated, so a problem affecting all of them is stated once rather than repeated per card. |
| <img src="images/icons/help.svg" width="20" height="20"> | User guide    | Opens this guide. |

**Filter…** and **Summary** sit in the row as on a single map, and **Expand** and **Help** at the right edge. Each card has its own map tools (zoom, pan, select, the camera and the chart menu).

**Select the same dies on every wafer** (in the View menu, under **Selection**) is a mode. Off (the default), each card selects on its own. On, a box, a click or a clear on any card applies to every card at the same die positions, and a small pill in the row, **Same dies on all wafers**, shows it is on and counts the selected die positions. Clicking the pill while something is selected clears the selection and keeps the mode on; clicking it again turns the mode off, which also clears the selection.

Right-click a card anywhere outside its map for **Charts for this wafer**: a
histogram, process capability or a sweep (see
[Charting dies and wafers](#44-charting-dies-and-wafers)).

Click a card's expand button to detach it into its own separate window with the
complete single-map toolbar (falls back to a floating window inside the page if
separate windows aren't available in your environment). The vacated grid card
becomes a placeholder whose own button reattaches it; closing the detached
window does the same.

<div data-wmap-demo="gallery" class="wmap-demo"></div>

#### Arranging the maps

**Arrange**, in the top row beside **View**, sets the order of the maps. It is shown when the gallery holds two wafers or more.

- **Sort by** puts the lowest or the highest yield first, or sorts by name. A wafer with no yield goes last. **Load order** is the order the wafers came in.
- **Group by** puts the wafers with the same value together, under a heading with the value, the number of wafers and their yield. The sort is used
  inside each group. It is the same setting as **Group by** in Insights: when you change one, the other changes too.
- **Small maps** shows the lot as small maps, each with its name and yield, so you can compare 25 wafers without scrolling. A small map has no
  tools of its own and leaves out rings, quadrant lines, labels and axes. You can still point at a die, select dies and right-click for charts. Click the
  wafer's name to open it in a larger window. Press **S** to switch between small maps and full cards: the wafers you were looking at stay in view.

The stacked modes show one map for each bin or test, not for each wafer, so **Arrange** is hidden there.

### Filtering wafers and dies

**Filter…** keeps only the wafers and dies that meet conditions you set. It is one filter for everything you are looking
at: the cards of a gallery, a single map and every Insights tab, so setting it in one view sets it in the others.

It opens a window where you add conditions. Each is on one field and all of them must hold:

- a **category** field (a split, a lot, a bin, a ring, a pass/fail verdict) keeps the values you tick;
- a **number** field (a test, a wafer's yield) keeps a range, either end left open, started at the data's own range so
  adding it changes nothing until you narrow it;
- **is not** / **outside** turns a condition round, to keep everything else.

The window says as you edit how many wafers and dies the conditions would keep (*Keeps 2 of 3 wafers · 48 of 72 dies*).
**Apply** filters; **Cancel** leaves things as they were.

![The Filter window with one condition, what it would keep, and the saved filters](images/guide-filter-editor.png)

*The Filter window: a condition on the process split, what it would keep (3 of 6 wafers), and below it the saved filters.*

**What each kind of condition does.** A condition on a *wafer* field (split, lot, yield) keeps whole wafers: the others'
cards leave the gallery. A condition on a *die* field (bin, ring, a test) keeps those dies inside the wafers kept: on every
map the dies it drops are drawn dimmed, so the wafer's outline and where they were stay readable. A die with no value for
a condition's field meets no condition, negated or not. A wafer condition is judged on the whole wafer, before die
conditions narrow it, so *yield below 90 %* means the wafer's yield.

![A gallery filtered to the Hi-dose wafers, with the line that states the filter above the cards](images/guide-filter-gallery.png)

*A wafer filter: only the Hi-dose wafers' cards remain, the line above them states the filter and what it kept, and the Summary panel describes those three wafers.*

![Maps with a die filter on: the dies the filter drops are drawn faded](images/guide-filter-dies.png)

*A die filter (bin 1 in the east quadrants): every wafer stays, and the dies it drops are drawn faded.*

**Everything is analysed again over what is kept.** The legend, the yield, the **Summary** panel and its button, What
stands out, the findings and warnings, each wafer's own summary, the report and the tables all describe the wafers
and dies that remain, on a map and in the gallery alike, not the whole lot. Removing the filter, or switching it off, brings
back the analysis you started with. In a stacked view, the wafers dropped are not stacked.

**Filtering is never hidden.** While a filter exists, a line above the view states it, with what it keeps
(*Filter on: Split is A — 2 of 3 wafers · 48 of 72 dies*), **Edit…** and **Remove**. Its switch turns the filter off without
losing it, and the line stays, saying the filter is off, until you remove it. A filter that names a field these wafers do
not have (a test this lot lacks) filters nothing, and the line says so.

The filter is view state, like **Group by**: it is not part of any chart or charts file, and a host application can remember
it for the next lot.

#### Filter as JSON

The Filter window has a **Conditions | JSON** switch. JSON shows the same filter as text, which you can edit, paste into or
copy out of. The text is read as you type: the preview follows it, and **Apply** is held, with the reason under the text,
while it cannot be read. Suggestions list the filter's keys, the lot's own wafer fields and tests, and the values a field
takes (**Suggest** or Ctrl/Cmd+Space opens them by hand), and Ctrl/Cmd+Z steps back through the text. Pasting a saved
filters file with several filters offers each to choose from; anything the reader leaves out is named under the text.
Switching back to **Conditions** drops text that could not be read.

#### Saved filters

Conditions you use again can be saved. In the Filter window, type a name and press **Save** to keep the conditions you
have set; saving under a name already used updates that filter. **Load** puts a saved filter's conditions in the window
without applying them, so you see what they keep first, and **Delete** removes it. A saved filter that names a field this
lot lacks says so beside its name, and can still be loaded.

**Export…** writes all your saved filters to a file, to share or keep a copy, and **Import…** adds the filters from a file
written that way. An import never replaces: a filter whose id is already saved is added as a copy.

![Loading a saved filter into the Filter window: its conditions replace the ones in the editor, and nothing is applied until Apply](images/guide-filter-saved.png)

The file is JSON, so it can be written or edited by hand, and a host application can generate one:

```json
{
  "format": "wafermap-filters",
  "version": 1,
  "filters": [
    {
      "id": "ne-fails",
      "name": "Bin 2 in the north-east quadrant",
      "conditions": [
        { "field": { "builtin": "hbin" }, "values": ["Bin 2"] },
        { "field": { "builtin": "quadrant" }, "values": ["NE"] }
      ]
    },
    {
      "id": "good-vth",
      "name": "Vth between 0.2 and 0.8 V",
      "conditions": [ { "field": { "test": 1001 }, "min": 0.2, "max": 0.8 } ]
    }
  ]
}
```

Each filter has an `id` (any text, unique in the file), a `name` and its `conditions`. A condition names its `field` and
either `values` to keep (a category) or `min` / `max` (a number), with `"not": true` to keep the rest. A field is one of:
`{ "builtin": "hbin" }` (also `sbin`, `ring`, `quadrant`, `yield` and the other built-in die and wafer fields),
`{ "test": 1001 }` (a test, by number) or `{ "meta": "split" }` (a wafer attribute, by the name it has in the data).
A value is written as the Filter window lists it: a bin as `"Bin 2"`, a ring as `"Ring 1"`, a quadrant as `"NE"`. The reader is forgiving: it keeps every filter it can read and
tells you which condition it left out, takes a plain list of filters, takes a lone condition written without its list, and
makes up a missing `id` or `name`.

---

## 4. Interacting with dies

### 4.1 Hover

Hovering over a die shows a compact tooltip. It always includes the die grid
coordinates (x, y), and a retest count if the die was probed more than once.
The rest depends on the active plot mode:

- **Bin modes** — the die's bin verdict (number and name, if named), plus a
  note of how many test values are recorded for the die
- **Test value mode** — the active test's value in bold, flagged when it is
  outside the test limits, with the remaining tests summarised as "+N more tests"
- **Stacked modes** — the single aggregated value or count at that position

### 4.2 Zoom and pan

Scroll to zoom in and out. To pan, hold **Space** and drag, use the arrow keys,
or choose Pan mode in the toolbar so that a plain drag pans. The toolbar also
provides dedicated **Zoom mode** (drag to draw a zoom region), **Zoom in**,
**Zoom out**, and **Reset zoom** buttons. Tooltips and die selection remain
accurate at all zoom levels.

### 4.3 Box select

Click and drag on the map to draw a selection rectangle — Box select is the mode
a map opens in. Click a die to select just that die, and click it again to clear
it. The application may display statistics or details for the selected dies.
This is useful for comparing a sub-region against the full wafer.

Selected dies keep their full colour and every other die is faded, with an
outline round the selection, so it is clear which dies are selected whatever
their shape — a block, a ring or scattered dies. A finding highlighted from the
Summary panel is shown the same way.

Use **Ctrl / Cmd + click** to add or remove individual dies. Press **Esc**, or
click outside the wafer, to clear the selection.

**In a gallery**, each card selects on its own unless you turn on **Select the same dies on every
wafer** (View menu, under **Selection**). Then a selection made on one card is made at the same die
positions on every card — draw a box round the edge ring, a scratch zone or a
reticle corner once, and see that region on all the wafers. Right-click (or use
the **Chart** menu) and the charts and tables open on those dies across the whole
lot: **Dies**, **Test statistics** and a **Wafers** table with one row per wafer,
each stating "selected at the same die positions on N wafers".

**Pick whole wafers instead** with **Ctrl / Cmd + click** on a card's header: the card is
outlined and the toolbar counts "N wafers picked ✕" (click it to clear). Right-click
one of the picked cards and the charts and tables open on every die of every picked
wafer, with a **Wafers** table. Dies selected on a map take precedence over a pick.

The button shows how many die positions are selected. **Clear it** by clicking an
empty part of any map, pressing **Esc**, or clicking the button itself (it clears
the selection and stays on); a second click turns the mode off. Turning it off
always clears the selection on every card.

<div data-wmap-demo="box-select" class="wmap-demo"></div>

*A block of dies near the centre is shown pre-selected. Drag on the map to make
your own selection, or Ctrl/Cmd + click individual dies.*

### 4.4 Charting dies and wafers

**Right-click** a population to open a menu of charts and tables drawn from just
those dies. Picking one opens it in a window over the map. This is how you look at a
cluster, a scratch or an edge region on its own, or at one wafer out of a lot.

What you right-click decides the population:

- **Selected dies** — select some dies, then right-click on the map. Right-
  clicking a die that is **not** selected selects that die alone first;
  right-clicking a selected die, or empty space, keeps the selection. On a single map the menu's first row, **Invert
  selection**, selects the dies that were not selected and deselects those that were. Below the charts of the selection,
  **Selection vs the rest of the wafer** offers a **Value histogram** (one colour for each side, overlaid) and a **Box plot**
  of the selected dies against the wafer's other dies, each side labelled with its die count. Partial and edge-excluded dies are
  left out of both, and with fewer than 10 dies on a side the window says to read the spread rather than small differences.
- **Dies selected on several wafers of a gallery** — by clicking a finding, or by selecting on more than one card.
  Right-click a selected die on any of those cards and the menu opens on every selected die, with a first row,
  **Only this wafer**, that narrows it to the dies selected on the card you clicked (and **All selected** to go back).
- **A bin in the legend** — right-click its entry, on a map's legend or the gallery's lot legend. The menu opens on that
  bin's dies (on this wafer, or on every wafer for the lot legend), and nothing is selected: the legend only filters what
  is drawn. With several bins filtered in, right-clicking one of them opens on all of them, with an **Only bin N** row to
  narrow it (and **All filtered bins** to go back). On the lot legend the Menu key or Shift + F10 works on a focused entry.
- **Charts and sweeps you have saved** — they open in their editor over just those dies, so you can change one there; the
  change is saved to the chart.
- **A finding** — right-click it in the Summary panel. If it is not already shown, its dies are selected first, then
  the menu opens on them: on all the wafers of a gallery that the finding selects dies on. A finding that is about
  whole wafers and selects no dies (a wafer's yield) opens the menu on those wafers.
- **A whole wafer** — right-click empty map space with nothing selected, a
  gallery card anywhere outside its map (its header, the space around the map),
  or one wafer's bar, box or point in an Insights chart (*Yield by wafer*,
  *Test value distribution*, *Test value by wafer order* — their tooltips say
  "right-click: charts for this wafer").
- **Dies dragged out of the Correlation scatter** — across any number of wafers.
  The menu then also offers a **Wafers** table, one row per wafer the dies fall on.

On the map you can also press the **Menu** key or **Shift + F10**, or use the
**Chart** toolbar button, which charts the selection when there is one and the
wafer otherwise.

The menu offers:

- **Value histogram** — one test's distribution, opening on the test the map
  is showing. **Edit as chart** in its ⋯ menu closes it and
  opens the same test as a draft chart over the same dies, to change its axes, colour or limits and keep it if you want.
- **Process capability** — every test normalised to its spec limits, or its
  test limits when it has none, with its
  Ppk. Tests beyond the card's width scroll sideways, with the scrollbar under their names or a sideways wheel. Below 30 dies the chart says each Ppk is a rough estimate: a Ppk from a
  handful of dies can be far from the process's real capability.
- **Charts** you have saved, sweeps included (see [Charts](#charts) and [Sweep cards](#sweep-cards)), and **New chart…** (a sweep is one of its chart types). A saved chart whose tests are all from another test program is listed greyed, with the reason as its hint, in this menu, under My charts and on a sweep's card: it draws again on a lot that has its tests.
- **Dies** and **Test statistics** — the same tables as Insights' Data tab (see
  [Data tables](#data-tables)), over just these dies: every die as a row, or the
  Test values and Functional tests tables. Each view has Copy and Export CSV, and a
  saved file carries the population ("selected on W03") in its name and in a
  Wafer column, so it cannot be mistaken for the whole lot.

What every chart opened this way does:

- It states its population — how many dies and which wafer they came from — in
  its title and above the chart, so it cannot be mistaken for a chart of the
  whole lot. Partial and edge-excluded dies are left out, as they are
  everywhere else, and the chart says how many that was.
- It is a **snapshot**: changing the selection afterwards does not change a
  chart that is already open.
- A chart that cannot be drawn from the population stays in the menu, greyed,
  with the reason — for instance when none of the dies has values for its tests,
  or when the map is a lot stack, whose dies are averages across wafers rather
  than measured dies.

A map with only bin data has no charts to draw, but its menu still opens with
**Dies**: the selected dies, or the whole wafer, as a table.

---

## 5. Findings

When spatial analysis has been run, the analysis finds patterns on the wafer: a region whose yield or
values differ, a cluster of failing dies, a shape such as an edge ring. Each of these is a **finding**.
The findings are listed under the items of **Worth a look**, in the Summary panel (open it with the
toolbar's **Summary** button): each under the item it belongs to, in the "▸ N findings" line under that
item. The full report lists every finding in one table.

Each finding shows:

- **Strength** — High, Medium or Low: how clear and how large the difference is
- **Description** — plain-language summary of what was detected and where
- **Click to highlight** — clicking a finding fades the rest of the wafer and outlines the
  affected dies. A finding about a bin also filters the legend to that bin, so the legend
  always names what the finding describes; a finding about yield or a test clears the
  filter. Changing the selection or the legend filter yourself releases the finding.

**Strength** says how clear and how large the difference is. *High* means a very low adjusted
p-value and a large effect: the difference is clear and big enough to matter. *Medium* means it
is statistically significant with a meaningful effect, but smaller. *Low* means it passes the
significance test but is small or weak. Strength is not the same as impact: a small defect on a
few dies can have high strength and low impact.

**Test-value findings** (a region reading high or low on a test) take the longest to compute, so
they are included automatically only when the data is small enough to take about a second. On
more data the panel says they are not included, with the number of tests and dies and roughly
how long they would take, and an **Analyse** button that adds them. For a lot, one click analyses
every wafer. Findings about tests failing their limits are included either way.

<div data-wmap-demo="findings" class="wmap-demo"></div>

*An edge-ring pattern in Worth a look. Click any row to highlight the affected dies on the map.*

![Cluster finding highlighted on map](images/guide-findings-cluster-highlight.png)

*A failure cluster finding: the rest of the wafer is faded, so the affected dies stand out, with an outline round them.*

Clusters are looked for in the failing dies together and in each failing hard bin on its own, so a spot of one bin
next to other failures (a spot touching a failing edge, say) is still reported as that bin's cluster.

### Finding types

| Type                 | What it indicates                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| **Ring**             | Yield or value difference between radial bands — e.g. centre vs edge gradient                       |
| **Quadrant**         | Yield or value difference between NE, NW, SE or SW quadrants                                           |
| **Sector**           | Asymmetry across finer angular slices — rotational bias or directional process variation            |
| **Test-site**        | Yield or value difference between parallel probe sites on the same wafer                            |
| **Reticle position** | Yield signature repeating at specific stepper field grid positions                                  |
| **Cluster**          | Contiguous group of failing dies denser than the background failure rate                            |
| **Edge arc**         | Localised arc of failures near the wafer perimeter                                                  |
| **Spatial pattern**  | Classification of an identified cluster shape — e.g. Donut, Scratch, Centre, Edge-localised, Random |

Which finding types are active depends on the application's analysis
configuration.

When a spatial pattern is found together with regional findings on the same dies (ring,
quadrant, sector), they are one item in Worth a look, led by the pattern: the pattern names the
shape, and the regional findings are listed under it. A cluster of one bin does the same for that
bin: the rise in the bin in the quadrant, sector or ring around it is listed under the cluster,
which says where the failures are.

---

## 6. Summary panel

The Summary panel docks next to the map and gives you the wafer or lot at a
glance, with findings sitting directly under the headline numbers so a clicked
finding can highlight the affected dies right there. The **Summary** button in the top
row opens and closes it, and shows as pressed while it is open. The panel has no close button of its own. While a **Filter…** is on, the panel describes the wafers and dies the filter
keeps, analysed again over them, not the whole lot (see [Filtering wafers and dies](#filtering-wafers-and-dies)).

<div data-wmap-demo="summary-panel" class="wmap-demo"></div>

*The Summary panel open alongside a single wafer. Click any finding to
highlight the affected dies.*

The panel reads in the order you would check a lot, top to bottom:

- **The title and the yield.** The title names the population: **Lot LOT123 · 13 wafers** when every
  wafer comes from that one lot, otherwise **26 wafers from 2 lots** (or just **13 wafers** when the data
  records no lot). The panel only says "lot" when it really is one lot. Under it is the yield and one line
  on how it was counted ("25 wafers, 5,525 dies; pass bin 1; wafers 23.5–91.4%"). For several wafers the
  yield is the passing dies over the tested dies of every wafer together, the same figure the Insights
  Overview, the reports and **Bin definitions…** give; the line ends with the lowest and highest wafer's
  own yield.
- **The wafers at a glance** (several wafers only). A strip with a bar for each wafer's yield, in the
  wafer's own colour (the same colour it has in every chart). A wafer a point or more under the mean is
  marked under its bar, and the three lowest are named under the strip ("Below the mean: W04 66.4%, …");
  when every wafer is within a point of the mean, the line says so. **All wafers ▸** opens the table of
  every wafer's yield.
- **Summary report** and **Data tables** are in the **Reports** menu in the top row, not in the panel (see below).
- **Where the dies go** — the bins, each with its dies and its share of the lot, pass bins first and then
  the failing bins largest first, so the main failure is near the top. The five largest are shown; **N
  more bins ▸** opens the rest.
- **Failing tests** — the five tests with the most failing dies, parametric and functional together,
  with their failing dies and their share of the lot. Click a test to show it on the map with the dies it
  fails.
- **On the wafer** (a single wafer) — the yield of each ring, from the core to the edge.
- **Test sites** — each test site's yield, when there are several sites with at least 150 dies each. A
  site that a finding names is marked, with one sentence on what it does ("Site 2 fails cont_open_short
  more often than the other sites").

A heading with **▸** opens its full table in the panel's place, with **Back to summary** to return. Click
a column heading to sort by it, and again to reverse the order. A bar beside a figure is scaled to the
largest value in its column; a bin's bar is in the bin's colour. Click a row (a wafer, a bin, a test, a
ring or quadrant, a site) to show it on the map. A bin's row filters the map to that bin, as its legend
entry does, with **Ctrl / Cmd + click** for several bins. The tables are:

- **All wafers** — each wafer's own yield, lowest first, with a field that tells the wafers apart (a
  split, a tester) and **Open**, which opens the wafer.
- **Where the dies go** — each bin's dies and share of all the dies. Hard bins and soft bins are each a
  table when the data carries both.
- **Failing tests** — per test: the dies outside its limits (or failing, for a functional test) and its
  yield against its limits. The full statistics (min, quartiles, median, max, σ, both limits) and Ppk
  are in **Data tables**.
- **On the wafer** — the yield of each ring and each quadrant (and of each **reticle cell**, the position
  in the stepper field, when a reticle is set).

**Worth a look** comes next: what the analysis found that costs dies or forms a shape on the wafer, the
costliest first. Each row is one item:

- its **importance**, as a dot and a word: **High**, **Medium** or **Low**;
- its few words ("Ring 4 (edge): hard bin 3 (Leakage), 229 dies");
- what it costs: about how many dies ("≈ 120 dies"), or for a shape on the wafer, the shape ("a line
  26 dies long and about 1 wide");
- **Chart**, which opens the item in a window over the map: its sentence, what it costs and how strong
  it is, its chart, **Show on map**, **Open in Insights** (with Insights on) and the findings it rests on.

Rows of Low importance fold under **N more, all Low**; click it to open them. **all in Insights ▸**
opens the Insights Overview, where each section starts with the item that matters most for it.

An item's **importance** is its impact: how much of the lot it affects. An item that costs dies is
**Medium** from 1.5% of all the dies and **High** from 4%, or from 15% and 40% of the dies that fail,
so a small area that is most of a good lot's loss still reads as High. An item that moves values
instead of costing dies (a test that differs between groups of wafers, a shift in a region, a test's
trend) is Medium from 10% of the dies it moves and High from 25%, weighted by the size of the shift,
so a half-sigma shift across half the lot reads as Low. A wafer 10 points or more below the lot's
median yield, by more than chance would give, is Medium at least, so that one bad wafer of a large lot
is not folded away. **Strength** is how clear and how large the
difference is, also High, Medium or Low; the **Chart** window gives it.

What an item costs, and so where it is listed:

- **A region** (a ring, a quadrant, an area) costs the dies of its shortfall, with the failing bins
  that make it up.
- **A low wafer** costs its shortfall from the lot's yield times its dies.
- **A test site** is one item per site, costed by the dies it fails beyond the other sites' rate
  ("Site 3 fails io_loopback and bist_mem more often"); only a site that does worse is listed.
- **A shape on the wafer** (a cluster, a scratch, an edge arc, a pattern) of strength Medium or High is
  listed whatever it costs; its cost line is the shape. A lot-wide shape is listed when the lot shows the
  same shape.
- **A test that differs between groups of wafers** (a process split, a tool, a test program) is judged
  with each wafer as one value, as Insights compares groups, and adjusted for every field and test
  compared. A field is one item however many tests it moves ("20 tests differ by Split; largest …"),
  with the tests listed under it, and ends with what its q means ("more than wafer-to-wafer variation
  explains (q 0.002)"). The same comparison is made on the wafers' yield and on the pass rate of the
  lot's weakest ring, each read after allowing for the strongest other field. Fields that group the
  wafers identically are one item that names them together.
- **A defect on one wafer** of strength High that the lot has no finding for is listed by its wafer
  ("W03: Cluster at (−1, 1)"); its row opens that wafer.

Counts of dies outside a test's limits, and Ppk values, are routine: they are in the test tables and the
report, not in Worth a look. A test whose failures lie mostly in a region, or whose values shift on a
region's dies, is part of that region's item rather than listed again beside it.

An item that rests on findings has a line under it, "▸ 3 findings", that opens the findings it holds:
the ones it was built from, the others on the same dies (the same bin seen by a ring and by a quadrant,
or a soft bin under its hard bin) and the other side of the same difference (where a bin rises in one
ring it reads lower in the others). An item about tests that differ between groups has "▸ 6 tests",
one row a test.

**Every row shows its dies or wafers on the map.** Click an item, a finding under it or a test to show
it; click again to clear. In a gallery, when the row concerns some of the wafers their cards are
outlined and the others dimmed; when it concerns every wafer, no card is singled out. A test that
differs between groups shows the test's values with that group's wafers outlined. A wafer or lot with
nothing worth listing says so.

**Lot details** (or **Wafer details**) ends the panel: the wafer and die counts, the fields every wafer
shares (part type, program, tester) and, under **What was compared**, every comparison the analysis
made, including those that found nothing. A note from the host program, and the offer of a test-value
analysis that was skipped, appear in **Worth a look**.

The panel remembers which table is open, and each table's sort, as it re-renders.

**Summary report**, in the **Reports** menu, opens a printable full-detail report, which you can save as a PDF from your browser's
print dialog. It follows the panel: the summary, **Worth a look** (one table: importance, item and what
it costs), the wafer yield, the bins, the parametric and functional tests, capability (Cp, Cpk, Pp and
Ppk), the rings and quadrants, the group comparison and the details, then the findings. A wafer report is
in the same order. Each item links to its evidence: a finding to its row in the Findings table, a test
to its row in the test tables. In the Findings table strength is drawn as three dots and a word, so it
reads in a black-and-white print; yields carry a bar, and a wafer or region is tinted only when it is at
least a point below the rest, and by more than chance would give for its number of dies. In a report opened from the panel, clicking a finding's row shows it on
the map.

![Wafer summary report](images/report-wafer-summary.png)

**Data tables**, beside it in the **Reports** menu, opens the same tables as Insights' Data tab ([Data tables](#data-tables)) over this wafer, or over the whole lot in a gallery: Statistics, every die, and, for a lot, one row per wafer — each with Export CSV and Copy. It does not need Insights to be switched on.

### Why some findings name two bins

A finding may read **"hard bin and soft bin 3 (Fail) (same dies)"**. That is one
group of dies counted in two bin spaces, not two separate groups added together.
(When the two bins carry different names, both are spelled out in full.)
Hard and soft bins are independent numbering systems, so this wording appears
only when the two happen to cover exactly the same dies — reporting it twice
would look like two independent problems.

For the same reason, when a single pass bin is configured you will see the
**yield** finding for a region but not a separate finding for the pass bin
itself: "pass-bin occurrence is 22 points lower" and "yield is 22 points lower"
are the same sentence.

Nothing is discarded — an application reading the findings programmatically
still receives every one of them.

For **lot-level views** (gallery), the panel shows lot-level findings, and the
strip under the yield has a bar for every wafer. **All wafers ▸** opens the
table of every wafer's yield, lowest first, including the wafers with no
findings, so you can see a low-yielding wafer that nothing flagged. **Open** in
a row opens that wafer.

![Lot summary report](images/report-lot-summary.png)

---

## 7. Lot-stack maps

A lot-stack map combines multiple individual wafer results into a single
composite view. The display clearly identifies this: the number of wafers
included and the aggregation method in use are shown in the panel header
(for example, "3 wafers · mean") so you know you are not viewing a single
wafer's data.

Individual die coordinates are preserved. For each die grid position, results
from all wafers are aggregated into a single value or bin count according to
the selected aggregation method.

### Stacked plot modes

Switching to a stacked mode changes what each die's colour represents:

| Mode                    | What the colour shows                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| **Stacked fails**       | For each die position, the count of wafers on which the die fails, whatever its fail bin — one map. Each wafer is judged by its own pass bins, as yield is; a die with no bin, or outside the yield area, is not counted. It is every fail bin's stacked count added together, so it shows where the lot loses dies before you look at which bin |
| **Stacked hard bins**   | For each die position, the count of wafers on which that bin appeared — one card per bin category |
| **Stacked soft bins**   | Same as above, for soft bin categories                                                            |
| **Stacked test values** | For each die position, an aggregate of the test measurement across all wafers                     |

### Aggregation method

In **Stacked test values** mode, use the **Aggregation method** toolbar button (Σ)
to choose how values from each wafer are combined at each die position:

| Method      | Result                                                           |
| ----------- | ---------------------------------------------------------------- |
| **Mean**    | Average value across all wafers                                  |
| **Median**  | Middle value — less sensitive to outliers than mean              |
| **Std Dev** | Standard deviation — shows where values vary most across the lot |
| **Min**     | Lowest value seen at that position                               |
| **Max**     | Highest value seen at that position                              |
| **Count**   | Number of wafers with data at that position                      |

### Gallery stacked modes

In a gallery, stacked modes are always available in the control bar. Switching to
a stacked mode shows one card per bin category or per test parameter, aggregated
across all wafers in the gallery; **Stacked fails** shows one card for all the fail bins
together. Stacked fails is offered only in a gallery, where each wafer's own dies and pass
bins are at hand.

<div data-wmap-demo="lot-stack" class="wmap-demo"></div>

*Stacked hard bins mode: each die position is coloured by how many wafers had
bin 1 (Pass) or bin 2 (Fail) at that location.*

---

## 8. Insights tab

The **Insights** side of the **Maps | Insights** switch (in the top row, between **Summary** and **Filter…**, on a single map
or a gallery) swaps the wafer view for a chart suite computed from the same die data — without leaving the
toolbar. Choose **Maps** to return to the map; the switch stays where it is. While Insights is open the
buttons that act on the map, the **Summary** button among them, are hidden, since there is no map for the
[Summary panel](#6-summary-panel) to highlight; **Maps** brings them back.

The [Chart reference](https://wafertools.github.io/wafermap/charts/) describes every chart, chart and table: what it
shows, how to read it, when to reach for it and where to find it. This section covers how the tab works.

The **Columns** control beside **Group by** and **Show**, or the keys **1** to **5** (and **0** for Auto), sets how many columns of
cards every section of the tab uses. **Auto** fits as many as the width holds at 420 px or more; a number is the most columns a section uses, dividing the width that many ways,
and the choice stays while you move between the tabs. A tab uses the smaller of that number and the cards in its fullest section, so a tab
of two cards is two columns even with 4 chosen. The Data tab holds tables, not cards, so it has no **Columns**.

When a tab has several sections, buttons at the end of the same row (or under it, when the window is narrow) go to each one.

Any chart mark that stands for one wafer — a bar in *Yield by wafer*, a box in
*Test value distribution*, a point in *Test value by wafer order* — can be
right-clicked for charts of that wafer on its own (see
[Charting dies and wafers](#44-charting-dies-and-wafers)); its tooltip says so.

Insights is organised into three chart sub-tabs, a **Data** sub-tab holding the
same numbers as tables (see *Data tables* below), and a **My charts** sub-tab for your
own charts and sweeps (see *Charts* and *Sweep cards* below):

- **Overview** — how the lot yielded and why. Headline tiles state the population (wafers, the yield with
  its pass bins, dies analysed). The tab has five sections, **Yield**, **Bins**, **Tests**, **Where** and **Why**,
  and the buttons in the row with the tabs go to each (on a line of their own when the window is narrow). They stay on
  screen while you scroll and mark the section you are reading, and the first takes you back to the top. Each section opens with one sentence: the largest item
  [Worth a look](#6-summary-panel) holds for it, with its importance as a tag (High, Medium or Low), or the
  plain figures when it holds none ("Hard bin 4 holds 59.9% of the 1,824 failing dies"). Its charts follow:
    - **Yield** — [Yield by wafer](https://wafertools.github.io/wafermap/charts/#yield-by-wafer) and [Bins by wafer](https://wafertools.github.io/wafermap/charts/#bins-by-wafer), each
      wafer's dies by bin as a share of its dies.
    - **Bins** — the [Bin pareto](https://wafertools.github.io/wafermap/charts/#bin-pareto) and **Tests behind each bin**, a table of the dies in each
      fail bin that fail each test (a die that fails several tests counts under each).
    - **Tests** — **Parametric tests outside limits** (the dies below the low limit and above the high limit,
      and each test's Ppk against the same limits) and [Pass rate by test](https://wafertools.github.io/wafermap/charts/#pass-rate-by-test).
      When there is nothing to judge a test by (no limits, no pass/fail flag from the tester and no pass/fail
      test), the section shows **Test shifts in each fail bin** and [Tests by wafer](https://wafertools.github.io/wafermap/charts/#tests-by-wafer)
      instead (see *Tests without limits* below).
    - **Where** — on the tester and on the wafer: **Test fail rate by site**, for a lot tested on several
      sites (the share of each site's dies that fail each test, a cell shaded where a site fails a test at
      more than 2.5 times the other sites' rate), and the yield by ring ([Ring yield by wafer](https://wafertools.github.io/wafermap/charts/#ring-yield-by-wafer),
      a heatmap or a [diagram](https://wafertools.github.io/wafermap/charts/#ring-yield) of the rings; on a single wafer, the diagram). When an item
      in the section is about quadrants, reticle cells or test sites, that chart is shown as well, first, so it
      matches the section's sentence. The other region charts are folded under **More charts**: [Quadrant yield by wafer](https://wafertools.github.io/wafermap/charts/#quadrant-yield-by-wafer),
      [Reticle cell yield](https://wafertools.github.io/wafermap/charts/#reticle-cell-yield) with a reticle set, [Yield by site](https://wafertools.github.io/wafermap/charts/#yield-by-site) and
      [Re-probed dies](https://wafertools.github.io/wafermap/charts/#re-probed-dies) when there are retests.
    - **Why** — [What divides yield](https://wafertools.github.io/wafermap/charts/#what-divides-yield), with four or more wafers and wafer fields to
      compare: it ranks the fields by how clearly their groups differ, and **Group by** on its row groups the
      whole tab by that field.

  [Part average testing](https://wafertools.github.io/wafermap/charts/#part-average-testing-pat), at the foot of the tab, is one line that opens its card.

  **Tests without limits.** Bins still say which dies failed, so **Test shifts in each fail bin** compares the
  test values of each fail bin's dies with those of the passing dies on the same wafer.

    - **A cell** is how far the middle value (median) of the bin's dies is from that of the passing dies, in
      standard deviations (σ) of the passing dies. +2.0σ reads high, −2.0σ reads low. σ is worked out from the
      middle half of the passing values (interquartile range ÷ 1.35), so a few extreme readings do not change it;
      where that half is all one value, it is the ordinary standard deviation.
    - **A shaded, bold cell** is a clear difference: 1σ or more, and more than chance would give for the number
      of cells compared.
    - **What is compared:** up to six of the largest fail bins and the ten tests that differ most. A cell needs 10
      dies with a value and shows · with fewer. A wafer needs 10 passing dies with a value, or it is left out of
      that test.
    - **Click a cell** (or press Enter on it) for charts and tables of its dies. The section's opening sentence
      names the largest clear difference.
    - **A difference is not a cause.** It shows that the values differ, not why the dies failed. For example, a
      test that changes from the centre of the wafer to its edge can differ for a bin whose dies are at the edge.

  **Tests by wafer** beside it shows which tests change from wafer to wafer, for two wafers or more. With no fail
  bin of 10 dies or more, it is shown alone. On a large lot the two cards appear a moment after the rest of the
  Overview.

  With Group by on, the yield bar and the pareto draw a bar per group (click a group's bar to see its wafers,
  **Back** to return). The pass-rate card offers up to three ways of judging, whichever the data supports:
  **Test limits**, **Tester flag** and **Functional**; when the first two disagree it says how many dies they
  judged differently. More tests than fit the card scroll; with nothing to judge it is left out. The
  Summary panel's **Chart** link and **all in Insights ▸** open the section that holds the item. Under a
  filter the sections describe what the filter keeps.

  If the wafers shown have not been analysed for regions, patterns and test sites, **Where** says so and has an
  **Analyse** button. This happens when you pick one group under **Show**: the analysis then covers that group's
  wafers alone, and the Summary panel still describes the whole lot.
- **Distributions** — how values spread, in two parts. **Test by test** comes first and shows one test,
  the one the analysis points at when the tab opens (the test of the costliest item Worth a look lists,
  else the test with the lowest Ppk): the [value histogram](https://wafertools.github.io/wafermap/charts/#value-histogram) (all wafers, one wafer, or
  one series per group), the [box plot by wafer](https://wafertools.github.io/wafermap/charts/#test-value-distribution) (one box per wafer, or with
  Group by on one per group: click a group's box to see its wafers, **Back** to return),
  [Test value by site](https://wafertools.github.io/wafermap/charts/#test-value-by-site) (a box per test site, when there are two sites or more),
  [Probability plot of a test](https://wafertools.github.io/wafermap/charts/#probability-plot-of-a-test) (a line per group, or per site) and
  [Test value by wafer order](https://wafertools.github.io/wafermap/charts/#test-value-by-wafer-order), whose axis names the wafers and whose points are
  coloured by Group by, or by the field that divides yield most clearly. **All tests** follows:
  [Process capability](https://wafertools.github.io/wafermap/charts/#process-capability), with the dies below and above each test's limits under its box
  (▽ and △, as the map marks them), and [Tests by wafer](https://wafertools.github.io/wafermap/charts/#tests-by-wafer), a column per wafer with the
  wafers of a group side by side.

  Test value by wafer order is always in wafer order, deliberately: drift across a cassette only reads in the
  physical sequence, so there is no sort control to destroy it, and it needs at least two wafers; drag across it
  to pick a run of wafers. The histogram, the box plot and the wafer-order chart are charts: each has the test
  picker and the axis settings (*Axis includes limits*, *Clip outliers*, and which limits to draw), and a change
  in one reaches the others. Clicking a capability box drives them onto that same test. In a lot with hundreds
  of tests, click the ☆ at the end of a row in any test picker (or press **P** on the focused row) to **pin**
  that test: pinned tests are listed first, under a "Pinned" heading, in every picker.

  With **Group by** on (a split, a lot), the cards that compare the groups follow under a heading of their own:
  the [Comparison by](https://wafertools.github.io/wafermap/charts/#comparison-by-group) table and the [difference map](https://wafertools.github.io/wafermap/charts/#difference-map) (pick the two
  groups and a test or *Yield*; it follows the test the other charts show until you pick one). In the table,
  choose a **Control** and each other group's cell adds its difference from it; click a test to show it in the
  charts above; **Comparison CSV** saves the table. Narrowing **Show** to one group leaves nothing to compare,
  so the table is not shown. [Comparing groups of wafers](#102-comparing-groups-of-wafers) explains each figure.

  The box plot, histogram, trend and the Correlation tab's scatter draw the
  test's limits as dashed lines. A test can have two kinds: **test limits**
  (labelled *Lo limit* / *Hi limit*, short dashes) — what each die was judged
  pass/fail by — and **spec limits** (labelled *LSL* / *USL*, long dashes) —
  the process specification that capability is measured against. When a test
  has both, a **Limits** choice appears — *Test + spec* (the default), *Test
  limits*, *Spec limits* or *None* — and it applies to all four charts at
  once. A test that lacks the kind you chose shows the kind it has, so it
  never looks as if it had no limits; a limit that falls outside the plotted
  range is marked at the edge of the chart with an arrow.

  The box plot, histogram and wafer-order chart share one row of axis controls, kept in
  sync across all three so switching between them never re-reads the same
  data on a different scale: **Axis includes limits** widens the axis to cover
  every limit shown even where the data sits well clear of them (on by default only when
  doing so still leaves the data at least a third of the axis — otherwise a
  generous limit window would squash a perfectly capable distribution into a
  sliver), and **Clip outliers** narrows the axis to a robust range (the
  Tukey fence, 1.5× IQR beyond Q1/Q3) so a handful of extreme values don't
  stretch the axis until the rest of the distribution reads as a flat line.
  Clipping affects the AXIS only — every reported statistic (mean, σ, Cpk,
  the box's own five-number summary) is computed from every value; nothing is
  excluded from the numbers, and the panel states how many points sit outside
  the visible range when some do. The box plot additionally has its own
  **Log scale** toggle, independent of the shared pair above (available once
  every plotted value is positive) — the histogram and the wafer-order chart do not
  offer one.
- **Correlation** — the [test correlation matrix](https://wafertools.github.io/wafermap/charts/#test-correlation-matrix) and a die-level [scatter](https://wafertools.github.io/wafermap/charts/#test-scatter), both
  stating the sample size the coefficients are computed over. On a lot the matrix reads **Within wafers** by default (each
  wafer's mean taken off every test, so a difference between wafers or splits is not read as a relationship); **Between
  wafers** (from five wafers) and **All dies together** are the other two choices. **Max tests** (5 to 100, 20 by default) sets how many tests the
  matrix shows, and **Correlation CSV** saves it as a table. Clicking a matrix cell drives the scatter onto that pair. Hover a
  point to see which wafer and die it is; **click** it to open that wafer on the X test. **Drag** a rectangle over the chart to
  select the dies inside it — across as many wafers as they fall on — and a menu opens with charts and tables of just those dies
  (see [Charting dies and wafers](#44-charting-dies-and-wafers)). The selection stays ringed until you change the X or Y test or
  click empty space.

**A wafer is a category like any other.** When a chart's colour is the wafer, each wafer takes a colour from one
palette, by its place in the wafers loaded, so you can follow it from chart to chart, and its chip above the chart shows
or hides it, even when the wafers are also on the axis. A chart with no colour uses the plain quantity colour, and so
does the Summary panel's strip of wafers. A split keeps the same colour in every chart and on the map.

A heatmap's cells and tooltip carry the unit of their value ("71.4%"), as its colour key does. A yield or
pass-rate heatmap's scale is linear from 0% to 100%, so every yield has its own colour, equal distances on the key
are equal differences in yield, and the key names 25, 50 and 75% between its ends.

In a gallery with more than one wafer, a **Group by** control appears whenever
a *wafer attribute* (lot, product, test program, temperature, split, or a custom
field) actually varies across the loaded wafers — grouping combines or restricts
each panel differently depending on what makes sense for that chart type. Group by
separates whole wafers; to separate the dies within each wafer, a chart's own
**Compare by** choices (see [Charts](#charts)) take die regions, bins, sites and
pass/fail tests as well.
The **Filter…** button, in the top row, narrows every Insights tab at once, the maps and the gallery with
them (see [Filtering wafers and dies](#filtering-wafers-and-dies)). The line that states the filter sits above the tabs,
with what it keeps (*2 of 3 wafers · 48 of 72 dies*), **Edit…** and **Remove**. Group by and **Show** then work on what the
filter kept.

Histogram, correlation, and scatter also offer a **Wafer** picker to narrow
from "all wafers together" down to one wafer at a time. Clicking a yield bar or
box-plot row for one wafer opens that wafer's own map — a box-plot click opens
directly on the test you were looking at.

<div data-wmap-demo="analysis" class="wmap-demo"></div>

*Insights tab open on a single wafer, Overview sub-tab: its sections of yield, bins,
tests and regions — all computed from this wafer's own dies. The Distributions sub-tab has process capability, a test-value box
chart and histogram; Correlation has a correlation matrix with scatter plot.
In a gallery, Overview also gains a "Group by" control and per-wafer
yield/box-plot rows.*

![Gallery Insights — Overview sub-tab](images/guide-insights-overview.png)

*Gallery Insights, Overview sub-tab: the section links under the headline tiles, then
Yield (yield by wafer, click a bar to open that wafer's map, and bins by wafer) and
Bins. The **Maps | Insights** switch at the top left (it does not move between the two views) returns to the card grid.*

![Gallery Insights — Distributions sub-tab](images/guide-insights-distributions.png)

*Distributions sub-tab: **Test by test** first (the value histogram, the box
chart by wafer, by site when there are several sites, the probability plot and
Test value by wafer order, all on one test, which opens on the test the analysis
points at), then **All tests**: process capability (coloured by Ppk — blue
capable the usual bar colour, marginal and poor two steps of the scheme's warning colour; tests without limits are muted and dashed)
and the tests by wafer. Clicking a capability box drives the charts above onto
that test.*

![Gallery Insights — Correlation sub-tab](images/guide-insights-correlation.png)

*Correlation sub-tab: test-to-test Pearson correlation matrix (one colour =
positive, another = negative, those of the scheme's signed scale; intensity = strength) and a die-level scatter
chart coloured by hard bin. Clicking a matrix cell drives the scatter plot
onto that pair.*

### What a click does

Every mark on an Insights chart stands for something, and a click opens it. A **right-click** on any mark opens the menu on what it counts, so on a mark that stands for dies a click and a right-click do the same; on a wafer's own mark, a click opens the wafer's map and a right-click its menu. The tooltip says which. A wafer
opens on what was clicked, wherever it was clicked from: a test (a chart of the test, a test's column in a table) opens
it on that test, a yield or bin (a yield bar, the Yield % column) on its bins, and anything else in the mode the maps
are in.

| Click | Opens |
| --- | --- |
| A wafer's bar, box or point (Yield by wafer, the box plot, Test value by wafer order, the scatter, a chart on the My charts tab) | that wafer's map, on the test the chart is about (the bins, for Yield by wafer) |
| A **bin** in the bin pareto (with Group by on, one group's bar in it) | the right-click menu on the dies in that bin |
| A **test** in a pass-rate chart | the menu on the dies that fail that test, judged as the card is |
| A bar of the **value histogram** (with Group by on, a column of it) | the menu on the dies whose values fall in that bar, across the groups, or in the one group **Show** has narrowed to (or the one a legend click has left showing) |
| A level of a **sweep** curve | the menu on the dies measured at that level |
| A **drag** across **Test value by wafer order** | the menu on the dies of the wafers whose points the drag crossed (a click on a point still opens that wafer) |
| A **ring** or **quadrant** of the yield diagrams | the menu on the dies it counts |
| A cell of a **heatmap** (yield by ring or quadrant and wafer, re-probed dies, tests by wafer), or a bar of **Yield by site** | the menu on the dies the cell or bar counts (on every die of the wafer, for a cell of tests by wafer) |
| A chart in an Overview section | as the same chart anywhere else in Insights |
| A cell of the correlation matrix | that pair in the scatter |
| A test in the process-capability chart | that test in the other distribution charts |
| A row of the **Wafers** table | that wafer's map, on the test whose mean column you clicked, or on its bins from its yield |
| A row of the **Dies** table | that die's wafer in a window of its own, the die ringed, on the test whose column you clicked (from the Maps view's tables, the die is ringed on its card) |

The menu offers the charts and tables for just those dies (and your own charts), and its heading names
them, for example "412 dies in hard bin 3, across 13 wafers". A mark that has no dies behind it does nothing.
Right-click on any wafer's bar, box or point opens the same menu for the whole wafer. The exceptions only move within Insights and have no menu: a test in the process-capability chart and a cell of the correlation matrix.

### Data tables

![Gallery Insights — Data sub-tab](images/guide-insights-data.png)

*Data sub-tab, Statistics view: the Test values and Functional tests tables for the lot, with **Copy** and **Export CSV** above them; **Dies** and **Wafers** are one click away.*

The **Data** sub-tab shows the wafers Insights is scoped to as tables, one at a
time, chosen with the **Statistics | Wafers | Dies** control. It follows the
same "Group by" and "Show" scope as the charts.

Above each table, the first line says how many wafers or dies it holds and which column filters are on. In
Wafers and Dies, **N fields are the same on every wafer ▸** opens those fields as a list (the lot, the part
type and the like): they are not columns, because every row would repeat them, but every export holds them.
**How to read this ▸** opens what a cell means, what a click on a row does and what a file holds.
**Copy** and **Export CSV** are at the right; in Statistics, when it shows more than one table, each asks
which table you want.

- **Statistics** — the **Test values** table (count, min, quartiles, mean, std dev,
  Ppk, limits, the limit yield, and **Below lo** and **Above hi**, the dies outside
  each limit, for each test, with its N stated) and the **Functional tests**
  pass-rate table. A test's figures share one unit, the one the map's colour bar
  gives it ("1760 MHz" beside "127 MHz"). **By** compares the statistics across
  groups: the lot (or Group by's groups), each wafer, each test site, or any wafer
  field, as one table with a row per test and group.
- **Dies** — one row per die: the wafer, then the wafer fields that put the wafers into groups (a split,
  a temperature, a program, a tester; the field Group by is set to comes first), X, Y, ring, quadrant (and
  reticle cell and shot when a reticle is set), site, bins and a column for each test. Each die shows its own
  wafer's value, so you can filter, sort and plot the dies by those fields. A field with a value of its own on
  nearly every wafer (a serial number, a time) is in the Wafers table instead. Only the rows in view are drawn, so a
  lot of hundreds of thousands of dies scrolls smoothly. Click a column heading
  to sort by it (again to reverse; a die with no value sorts last).
- **Wafers** — one row per wafer: the wafer, the field Group by divides it by, the die
  counts, the yield (the same figure as the yield chart), a column for each hard bin (the
  wafer's dies in it and their share of its tested dies, pass bins first; the eight largest
  are shown, and every bin is in the export), the mean of each test (the first 50), then the
  other attributes that differ between wafers. **Yield-eligible dies** is shown only when it
  differs from **Dies**. Attributes the same on every wafer (lot, part type, tester…) are behind
  the link above the table, and a field that repeats the wafer's label is left out; both are
  kept in the export.

**Filtering a table.** Each column heading of the Dies and Wafers tables (and of **Statistics** when it is compared **By** groups) has a small filter button, three short lines like the one in a spreadsheet. A number column opens a **From** and **To** range; either can be left empty, and **Include blank cells** appears when some cells hold no number. Any other column opens a checklist of its values with how often each occurs, a search box, **Select all** and **Select none**; only the first 200 values are listed, and the search finds the rest. Choose **Apply** to filter, or **Clear** to remove that column's filter. Filters on different columns all apply, so the table keeps the rows that meet every one. A filtered column's heading is tinted, the note above the table says "412 of 5,000 dies shown" and names the filters, and **Clear filters** removes them all. A column filter only narrows the table: the maps, the charts and the page filter are not changed. Each table keeps its filters while you look at another view. The **Data tables** window that the Summary panel opens has the same filters and exports; **Plot columns** is on the Insights Data tab only.

![The Dies table filtered to one quadrant: the note, Rows: Filtered | All and Clear filters](images/guide-data-filter.png)

**Plotting columns.** **Plot columns**, beside Copy and Export CSV on the Dies and Wafers tables, puts a tick under each heading that can be plotted: a test, the die's X, Y, site, bin, ring or quadrant, a wafer's yield, its die count or one of its attributes. Tick the columns, then press **Plot**; **Cancel** leaves the choice. The plot builder opens on a chart the columns suggest, which you can change before keeping it: one number is a histogram; one category is a bar of counts; a number and a category is a box plot (a bar of the wafers' means in the Wafers table); two numbers are a scatter; two categories are a bar of counts by the first, stacked by the second; and three or more tests are one box for each. If the ticked columns do not make one chart, the note says what to change. The chart is drawn over the rows left after the column filters. A range on a number, or a list of categories, goes into the chart's own filter, so a chart you keep still has it; a filter that a chart cannot say (cells with no value kept, a list on a number column) is not kept, and the chart's note says "not saved with the chart".

![Hard bin and Ring ticked in the Dies table, with the Plot button](images/guide-data-plot-columns.png)

**Shading.** Where a table compares values, a pale colour sits behind the number and the number is always
printed: a group's or wafer's mean is one colour below the average of its peers and another above (the signed scale's two colours, as in the
correlation matrix), a yield (or a share inside limits) is tinted in the scheme's warning colour only when it falls a point or more short of its reference, and by more than chance would give for its number of dies, as in the
summary report: a wafer short of the lot's median wafer yield, a group short of the best group's share inside limits, and
nothing at all on a lot with nothing wrong. A Ppk is tinted lighter when marginal and stronger when poor (nothing when capable), and in the Dies table a reading outside its
test's limits is tinted from the bad side of the good-to-bad scale, the same tint as a short yield, so it is never a colour a pass could be mistaken for. The **Comparison by**
table in Distributions shades each group's mean among the groups the same way.

In the Dies table, **click a row** to show that die on its map: the table steps
aside (or Insights closes) and the die is ringed, on its own card in a gallery. The
ring goes with the next click on the map, or Esc.

**Export CSV** saves the table as shown, in the order shown. While a filter is on, **Rows: Filtered | All** appears beside it: **Filtered** (the default) saves only the rows that pass the filters, **All** saves every row of the table, and the note above the table says which. A file of filtered rows has `-filtered` in its name, so it is never mistaken for the whole table. Numbers are written
in full, as plain numbers, not as the formatted text on screen (`0.5123457`, not
`512 mV`), with the unit in the column heading. **Copy** puts the table on the
clipboard as tab-separated text, ready to paste into a spreadsheet; it is offered
for tables up to about 200,000 cells. For the Dies table, **Export format** (Wide | Long) chooses
the layout of the file: wide has a column per test, long has a row per die per
test (a die with no result for a test has no row), the shape statistics tools
prefer. The note under the buttons says how many rows the file will have, and
warns when that is more than a spreadsheet can open (1,048,576).

The Dies table and the die list start with a **Part ID** column (after Wafer, where there is one) when the data carries part IDs. When a listed die has no position, a **Die #** column follows it: the record's place in the wafer's input, counting from 1, so that die can be found in the file (a part ID can repeat). The exported file always has the Part ID and Die # columns, whatever the data, with Die # after the fixed columns. When no die in them has a position, the empty X and Y columns are left off the screen; the exported file still has them.

### Charts

The **My charts** sub-tab is where you build your own charts. **+ New chart** starts one,
already filled in with the first two tests of the lot, and opens it beside a large
copy of the chart. **Edit as chart**, in the ⋯ menu of an Insights chart, opens that chart as a chart of your own (see
*A chart's buttons* below). The **My charts | Examples** switch above the list shows one or the other, never both: **Examples** shows charts to start from, or to see what each chart and
setting is for, each marked as an example; none is saved until you add it. They are chosen from the lot in view: the *lead* test is the one that varies most from wafer to
wafer (for a single wafer, the one that follows distance from the centre most), its partner the test that tracks it
best, and the split is the lot field that best explains the lead test. The examples are about a dozen starter charts,
grouped by the question each answers: **Yield and bins** (bin share by the split, the hard bins largest first),
**Limits and capability** (where each test sits in its limits by the split, what wider limits of the most-failing test
would pass, and how close each test runs to its limits), **On the wafer** (the lead test from the centre to the edge, and
in each ring), **Tester** (bin share and each test's pass rate by test site, when there are several sites),
**Relationships** (the lead test against its partner, and across ranges of it) and **Sweep** (only when the program has
a run of tests in one unit whose names differ only in the swept value). Each has a plain title and one line on what it is
for, and none repeats a chart the Overview or Distributions already draws. Each example has **Add to my charts**, and **Add all** adds the ones you do not have yet and shows My charts, with an **Undo**; edit a chart to see how it is set. Every change you make there is drawn at once; there is no Apply
button, and the chart is kept as you go.

![The My charts tab: example charts, one card each](images/guide-plot-tab.png)

*The My charts tab after the examples are added: each card is a chart, with Edit, Duplicate and Delete.*

![The chart editor: the chart beside its Setup tab](images/guide-plot-editor.png)

*Edit opens the chart large, beside its settings. Every change is drawn at once.*

In **Setup**, choose the **chart type**, then the field for each role:

| Chart type | What it shows | Fields |
| --- | --- | --- |
| **Scatter** | one point per die (or per wafer) | X and Y, both numbers |
| **Histogram** | how often each value occurs | the values |
| **Box** | quartiles, with whiskers to the minimum and maximum, for each category | categories (wafer by default), values |
| **Bar** | one aggregated value for each category (or a count) | categories, values (optional), how to combine them |
| **Line** | one aggregated value at each X, joined | X, Y, how to combine them |
| **Probability** | the share of values at or below each value, one curve per colour | the values |
| **Control** | one value per wafer in order, against control limits, with the points that break a rule marked | along (X), the values |
| **Heatmap** | one cell per row and column, coloured by the value combined there | columns, rows, values (optional: a count) |
| **Goal** | every test with both limits as a point: how far off centre and how wide | the tests (all by default) |
| **Sweep** | a run of tests read as one response curve, and the pair of curves measured against each other (see [Sweep cards](#sweep-cards)) | the series of tests and where each one's X comes from |

- **X axis** and **Y axis** (a histogram has one **Values** field; a box or bar has
  **Categories** instead of a numeric X). Any measured test, a die's X or Y position,
  a wafer's yield, die count, **Passing dies** or **Failing dies**, or a lot field with numbers in it (slot,
  temperature). **Passing dies** and **Failing dies** are counts by each wafer's own pass bins, the rule the yield
  uses: the wafers of a bar are added up, so X **Split** and Y **Failing dies** is the failing dies of each split, and
  with **Order: Largest first** and **Cumulative line** it is a pareto of them. With a ring, bin, Pass / fail or other
  per-die field as the categories or the colour, each bar, line point or heatmap cell is the number of those dies there.
  The list is grouped Tests · Die · Wafer and filters by name or test number, so with
  a few hundred tests you type `1050` or `vth` rather than scrolling. A field the chart
  type cannot use is not offered; switching type keeps your fields where they still
  apply and brings back the ones that did not when you switch back.
- **Pass / fail** is each die's verdict by its own wafer's pass bins, the rule the yield uses, so the share of Pass is
  the yield; a die the yield leaves out (no bin, edge-excluded) is blank. With **Values (Y axis)** left empty a bar
  counts dies, so X **Split** with **Split and colour by** Pass / fail shows each split's passing and failing dies
  side by side or stacked. The Dies table has the same column.
- **Compare by.** Two controls pick what a chart compares: **Split and colour by** and, on a bar or box, **Categories**. Either takes a
  **wafer attribute** (lot, split, temperature: it separates whole wafers) or a **die region or field** (ring, quadrant, reticle
  cell, reticle shot, bin, **Pass / fail**, site: it separates the dies within each wafer). **Group by**, above the charts, is the other way to
  separate wafers: it groups whole wafers by a wafer attribute for every chart on the tab, and a chart's Colour can follow it. A
  die region is never a Group by choice, because a wafer is in one lot but a die is in a ring and a reticle cell at once.
  A **pass/fail test** (a functional test, or a derived one that gives a verdict) is a category too, listed under **Verdicts** as
  `Scan Chain (pass/fail)`: it separates the dies that passed from those that failed, for Colour and Categories and for splitting
  yield. It has no value, so it is never an axis. A die with no recorded outcome is in neither group.
- **Split and colour by**: each value gets a colour and a legend chip; click a chip to show or hide that value. A category such as wafer, split, hard bin, site, ring or, with a reticle set, reticle cell or reticle shot, or, on a
  scatter, a measured value or wafer figure drawn on a gradient (a colour bar under
  the title states its range). **Follow Group by** (the default) takes the colours from
  the Group by control above, so changing it recolours every chart that follows it;
  The Setup tab groups its controls under Data, Split and colour, Filter and Layout, with the less common ones (Combine values by, One mark per, What-if limits) under a closed **Advanced** heading that names what is set in it. A control that cannot apply because of another setting stays, greyed, with the reason. With no Group by set, the first choice reads **Wafer** (a colour per wafer, when the chart holds several) or **Single colour**; **None** draws one colour.
- **Several tests** (box, bar, line and histogram): choose **Several tests…** at the top of the values list, then type
  the tests in the **Tests** box beneath it, as numbers or ranges (`1050, 1060..1080`, a range taking the tests declared
  between its ends). A box or bar puts one box per test along X; with wafer, split or ring as the categories instead,
  the colour tells the tests apart. This is how the Process capability chart's view, every test side by side, is made
  for your own choice of tests, by split or by wafer. Tests in different units cannot share an axis as measured, so the
  chart asks you to rescale them. On a bar or line, **Read as → Pass rates** draws each test's pass rate instead of its
  values: the Overview's pass-rate card is this chart, horizontal and smallest first.
- **Judged by** (a pass rate, one test's or several): *Test limits* judges a parametric test's value against its
  limits, *Tester flag* reads the pass or fail the tester recorded. A functional test is judged by its verdict either
  way.
- **Probability** charts each group's values in order against the share of the group at or below them, at
  (rank − ½) / n, so 50% is the median. On the default **normal-probability** axis a normal distribution is a
  straight line and the tails are spread out: a shifted split is a curve moved sideways, a wider one a flatter curve,
  and outliers or a second population show as a bend or a kink at the ends. Choose **Linear** under Customise ›
  **Share axis** for a plain 0 to 100% axis. Limits are drawn on the values axis. Hover a point for its die, its rank in
  its group and where that rank is plotted; click it to open its wafer; drag a box to take every die inside it to the drilldown menu (a curve of many
  dies draws a sample of its middle, but all of both tails, and a drag still takes every die).
- **Heatmap**: a grid with one row per value of one field and one column per value of another, each cell coloured by
  the value combined over its dies (with no values, a count of them): hard bins by wafer, rings by split, and with
  several tests as the values Test as the rows, so tests by wafer, rescaled to compare. The colour bar above it spans
  the cells; a cell shows its value when it has room, and a click charts or tabulates its dies. It is a bar chart of
  the two fields nested, laid out as a grid, so the same rules apply: yield, pass rates, *Filter*.
- **Control** charts each wafer's value (a test's wafer mean, or as *Combine values by* says; a yield or a pass rate as
  the wafer's own) in wafer order, or along another wafer field with a number per wafer such as slot or date. It is an
  individuals chart: the centre is the mean, the control limits ±3σ with σ taken from the average moving range (÷ 1.128),
  which measures wafer-to-wafer noise so a slow drift does not widen the limits it is judged against. Faint lines mark
  ±1σ and ±2σ. A point that breaks a Western Electric rule is drawn in red with the rule's number: **1** beyond 3σ,
  **2** two of three beyond 2σ on one side, **3** four of five beyond 1σ on one side, **4** eight in a row on one side
  of the centre; the line under the chart names the rules broken. **Limits from the first** sets the centre and σ from
  the first wafers only (a baseline), so later wafers are judged against them; a dotted line marks where it ends. Hover
  a point for its wafer and how many σ it is from the centre; click it to open the wafer.
- **Goal** (capability goal plot) places each test that has both limits by its mean's offset from the centre of its
  limit window (left and right) and its standard deviation (up), both as shares of the window, using spec limits
  where a test has both kinds. Every point on a triangle has the same Ppk: the dashed one is Ppk 1, the solid one
  1.33, so a test outside the solid triangle is short of 1.33, and whether it sits to the side (off centre) or high
  (too wide) says what would fix it. Tests below Ppk 1 are named; hover a point for any other. Colour by a split to see each test move between
  splits; *Tests* narrows it to a set.
- **Fit line** (scatter): one line per colour, *Least squares* (Y on X, the usual regression) or *Orthogonal* (the line
  closest to the points at right angles, for two measurements of the same quantity, such as one test on two testers,
  where least squares would tilt the line towards flat). Each line's equation, R² and number of points are written
  above the chart. **y = x line** draws the line of agreement, when X and Y are in the same unit.
- **Bars as** (histogram): *Counts*, or *Shares*: each colour's bars as a percentage of its own values, so a split of
  three wafers and one of thirty can be compared by shape. **Normal curve** overlays each colour's normal distribution
  at its mean and standard deviation, scaled to its bars (not on a log axis).
- **What-if limits** (histogram or probability plot of one test, not rescaled): a proposed low and high limit in the
  test's own unit, drawn as their own lines (*What-if lo* / *What-if hi*). The line under the chart gives the test's
  pass rate over the dies it judges by its current test limits and with the proposed ones, and how many dies change.
  It is the test's pass rate, not the yield: a die's bin depends on every test.
- **Pass rates**, listed under *Pass rates* in the values list: a test's pass rate, each die 100 when it passes and 0
  when it fails, judged as the Overview's test pass-rate card judges (a parametric test by its test limits, a
  functional one by its recorded outcome). A bar or line of it is the share of tested dies that pass, over the
  dies in each bar; with one mark per wafer it is each wafer's own rate, which a box or scatter can then show. A
  single die's 0 or 100 drawn as a point says nothing, so a box, scatter or histogram of it per die is refused.
- **In ranges**: on the categories of a box or bar, the colour, a heatmap's rows and the panels, a measured test,
  Radial position, Die X or Y and Yield are listed as *"… in ranges"*. The values are cut into 2 to 20 ranges (5 to
  begin with), either holding about the same number of values (*Equal counts*: quartiles, deciles) or spanning the
  same width (*Equal widths*), and each range is a category named by its limits in the field's unit (*7.16 pA to 19.4 pA*), lowest first. Vth by Idsat decile is
  a box with Idsat in ranges on the X axis. The edges are set over every die plotted, so panels and colours share
  them.
- **Filter**: keep only the dies that meet every condition you add. **+ Add a condition** asks for a field; a category
  (bin, ring, site, split, a pass/fail test) then lists its values to tick, and a number (a measured test, Radial
  position, Die X or Y, Yield) a range, either end left open, that starts at the range the data spans. **is not** or
  **outside** keeps everything else instead. A condition on a wafer field (split, lot, yield) keeps whole wafers and
  is judged on the whole wafer, so *Yield at most 70%* means the wafer's own yield; the die conditions then keep dies
  inside those wafers. A die with no value for a condition's field (no bin, no reading) meets no condition. The filter
  applies before everything else, panels included. Its line on the card states each condition, and its switch turns
  the filter off and back on without losing it; the line under the chart says what was kept while it is on. PAT limits
  stay the whole wafer's.
- **Band** (line): round a line of means or medians, *±1 SD* (the standard deviation of the values combined at each
  X), *95% CI* (the mean's confidence interval, with Student's t for the number of dies or wafers there), *Quartiles*
  or *Range*, as a pale band in each line's colour. A pass rate has no spread of values to show, so it takes no band.
- **Radial position**, a die field: a die's distance from the wafer centre as a percentage of the radius, 0 at the
  centre and 100 at the edge. The rings are bands of it (with four rings, ring 4 is 75–100%), so a scatter of a test
  against radial position shows an edge roll-off the ring chart only buckets.
- **Order** and **Show the first** (box and bar, one category field): *Largest first* sorts the categories by value (a
  box by its median), *Smallest first* the other way (the worst pass rate at the top); with colours, a category is
  ordered by all its colours together. *Show the first* keeps that many and counts the rest in a note.
- **Colours** (bar): *Share of each colour's total* keeps the colours side by side, each adding up to 100% across the bars, so groups
  of different sizes compare (it shows where a colour's values are, not what a bar is made of); *Stacked* puts a category's colours one on another, *100%* shows each as its share of
  the category. Shares and stacking add values, so they need a count or a sum; a mean or a yield is refused with the
  reason.
- **Cumulative line** (a bar sorted largest first, of counts or sums): each category's running share of the whole, on
  its own 0–100% axis at the right. A bar of hard bins with it is a bin pareto; with Show the first, the line still
  counts every category.
- **Axis includes limits** and **Clip outliers** (Customise, per value axis): the first widens the axis to every limit
  drawn on it (or, unticked, never), where by default it does so only when the data keeps a third of the axis; the
  second narrows the axis to a robust range (the quartiles ± 1.5 × their spread) so a few extreme values do not flatten
  the rest. Clipping changes only the axis: the footnote counts the values outside, and every statistic still uses them.
- **Orientation** (box, bar): *Horizontal* puts the categories down the left and the values along the bottom, for many
  categories or long names (tests, wafers); the card grows so each category keeps room.
- **Values on the bars** (bar): each bar's value printed at its end. Shown only when every value fits its bar's width,
  so a crowded chart never labels some bars and not others.
- **PAT** (part average testing), a die field: each die's verdict under dynamic PAT, per wafer. For every test with both
  a low and a high limit, the wafer's PAT limits are the median ± 6 robust standard deviations ((Q3 − Q1) / 1.35) of
  its passing dies' values, never wider than the test's own limits (spec limits where it has both). A die is
  **Within PAT limits**, a **PAT outlier** (it passes every limit but is outside PAT limits on at least one test: the
  dies PAT would reject), or **Fails (bin or limits)** (already rejected, so not counted as a PAT outlier). A test with
  fewer than 30 passing values on a wafer, or no spread, does not judge that wafer's dies. Use it as the colour, the
  categories (a bar counts outliers per wafer) or the panels. A chart of one wafer, a panel per wafer included, also
  draws that wafer's PAT limits as dotted lines labelled *PAT lo* / *PAT hi*; a chart of several wafers has several sets
  and draws none. The limits are always the whole wafer's, even in a panel of one ring.
  [Part average testing (PAT)](#1012-part-average-testing-pat) explains how the limits are set and what this does and does not cover.
  The Overview shows the same verdicts as a **Part average testing (PAT)** card: for each wafer, the dies within the PAT
  limits, the outliers and the rate, the dies that fail anyway, and which tests the outliers are outside on. The Dies
  table (Data tab) has a **PAT** column, and **PAT tests** where there are outliers, in the CSV too; a selection that
  is only part of a wafer has neither, since the limits belong to the whole wafer. **Map the verdicts** on the card goes back to the
  maps coloured by PAT verdict, which is also the **PAT verdict** entry of the **Plot mode** menu on a map and on a
  gallery (offered when a test has both limits and a wafer has enough dies to set PAT limits from): within the limits
  in blue, outlier in amber, fails anyway in red, so the legend and value toggles show where the outliers are on each
  wafer. The dies keep their bins and measurements, so the tooltip shows them beside the verdict. With a filter on, the
  verdicts are judged over the dies the filter keeps, as on the card.
- **Split into charts by** (Panels): one small chart per value of a category field, laid out like the gallery's cards, on shared axes and
  colours with one legend and one statement above them. A wafer field (split, lot) gives each panel its whole wafers; a
  die field (ring, site, bin) the dies with that value from every wafer; **Test**, with several tests as the values,
  one test a panel. So "one scatter per split" or "a histogram per ring" is one chart. Rescaled values are measured over
  the whole population, so a panel is not re-centred on itself and panels compare. Each panel has its own expand button, and
  the chart's Save as PNG saves the whole grid. At most 24 panels; a field on the X axis or the colour cannot also make
  the panels. The **Columns** control above the panels, or the keys **1** to **5** (and **0** for Auto) while the pointer is
  over the chart, sets how many panels sit side by side; Auto fits as many as the width holds at 260 px or more.
- **Wafer-level comparison** (box and bar of one measured test): when the categories or the colour are a wafer field
  such as split or lot, the line under the chart adds the comparison of those groups with each wafer as one value, as
  the Distributions table does: the wafers in each group, Welch p and rank p.
- **Nested categories** (box and bar): **+ Add a level** under Categories divides each category by another field, so
  Test then Ring gives one box per ring within each test, and the colour is still free for split. The first level is
  the outer groups, labelled in a row beneath the axis with a line between groups; the last level's values are at the
  ticks. Move a level out or in with its **↑** and **↓** buttons, or remove it with **×**. Up to three levels.
- **Rescale values** (box, bar, line and histogram of measured tests), each test on its own: **To limits** puts the low
  limit at 0 and the high one at 1 (spec limits where a test has both, its test limits otherwise, as in Process
  capability), so a value near 0 or 1 is near a limit whatever the test measures; **z-score** counts standard deviations
  from the mean of the values in view; **Robust z** does the same from the median, with the spread taken from the median
  absolute deviation, so a few outliers do not set the scale. A test that cannot be rescaled (no limits, or every value
  the same) is left out and named under the chart. The footnote says how the values were rescaled.
- **Combine values by** (bar and line, and any chart with one mark per wafer): mean,
  median, minimum, maximum, sum or count. **Yield (passing dies ÷ tested dies)** is offered for Yield: it is
  the passing dies over the tested dies of all the wafers in a bar, not an average of
  their percentages (the plain mean of Yield is the mean of per-wafer yields, and is
  labelled so).
- **One mark per**: Automatic uses the finest level the fields allow. **Wafer** makes
  every mark a wafer, combining its dies' values as chosen above, which is how "mean
  Idsat per wafer against slot" is drawn. Yield can be split by a per-die field
  (ring, quadrant, bin, die position) in a **bar** (yield per ring) or a **line**, which take the pass verdict of each die; a box,
  scatter or histogram of yield cannot, and says why.

When fields do not go together, the list says so before you choose: a field that would leave a chart that cannot be
drawn is dimmed in the **X**, **Y** and **Split and colour by** lists with the reason after it, and does nothing when picked. A chart
that cannot be drawn says in words what is wrong and what to use instead.

The **JSON** tab shows the chart as text, in the format of a saved charts file, for when a chart is easier to copy, share or
paste in than to rebuild with the controls. Edit the text and choose **Apply**; the chart changes only then, and the tab says
beforehand if a setting would be left out or the text is not a chart. Suggestions appear as you type inside a key or a string and after a comma, brace, colon or bracket, or on demand from the **Suggest** button or **Ctrl/Cmd+Space**: the chart's settings, the words a setting can take, your lot's test numbers and wafer fields. Use **Up** and **Down**, then **Tab** or **Enter** to accept, or **Esc** to close the list. A list that opened by itself leaves **Enter** as a new line until you type a letter or use the arrow keys; **Tab** always accepts. **Discard edits** drops text not yet applied;
**Ctrl/Cmd+Z** (and **Shift+Ctrl/Cmd+Z**) step back and forward through the text you have typed, accepted or discarded and then through what you have applied, and the window's **Reset** and **Cancel** go back to the chart as it was when the window opened. **Copy** puts the text on the clipboard. The id is not part of the text, and a charts file can be pasted too, and when it holds several charts the tab lists them to choose one.

A heatmap, a scatter coloured by a number, or a bar chart coloured by its value also has **Colours** in Customise. **Automatic** picks by what the value is, from your data colour scheme: a yield or pass rate runs from its worst colour at 50% or less to its best at 100%, on a key that names its breakpoints; a count is quiet at none and stronger with more; a value rescaled around zero (a z-score) runs from one colour below to another above; any other value takes the scheme's value colours, with the Reverse gradient setting. You can choose a gradient for this chart instead (Viridis, Cividis, Greyscale, Plasma, Inferno, Mako, Traffic, Jet, and any the application adds), with **Reverse colours** to flip the direction. The automatic scales stay distinguishable for the common kinds of colour blindness; Traffic and Jet do not, so they are labelled so and never automatic.

A bar chart also has **Colour bars**: **By their value** colours each bar on a colour key, as a heatmap cell; **Short of the overall yield**, for a yield or pass rate, keeps the bars their colour and turns a bar to the scheme's warning colour when it is 1, 2, or 4 or more points below the yield of all the bars together, stronger the further below. A bar of few dies needs to be further below, because its yield varies more by chance. Where the chart draws a median or mean line, the bars are measured from that line instead. The built-in **Yield by wafer** chart does this, so a low wafer stands out. A gradient is stretched over the chart's own lowest and highest values, so it says "relative to this chart", not "above a target".

In **Customise**, the **title** and each **axis title** are written for you until
you type your own (the box shows what it would say, and clearing it brings that
back). If you type a title and later change the fields, the chart says when the title
still names a test it no longer shows, or names only one of the two it does, with a
button to go back to the automatic title; a title that names none of the fields ("Process
check") is yours and is left alone. Each axis can have a **minimum**, a **maximum**, a **log scale** (offered
whatever the values, but it stays linear, and says so, if any value is zero or
negative) and **reverse direction**. A histogram also has a number of **bins**. A category axis has a title only.

A value axis can also carry **reference lines and bands** of your own: a target, a guard band, a customer's limit. Add
them in *Reference lines* in Customise with **Add line** (a value) or **Add band** (two values, a shaded band), each with an
optional name, in the axis's own unit (rescaled values for a rescaled chart). **Add median** or **Add mean** draws a line at
that statistic of what the chart shows along the axis (the bars' heights, the points, the values in the boxes), worked out
over the whole chart so every panel shares it. In the JSON tab the same lines are written as `references`. They are
drawn dash-dot, labelled with their name and value, and widen the axis in the way test limits do.

When a plotted test has limits they are drawn as dashed lines on the axis that measures it (a histogram's values, a scatter's X or
Y, a box, bar or line's values when they are measured values or their mean, median, minimum or maximum): short dashes for the
test's own limits, long for its specification limits, dots for a single wafer's PAT limits, each labelled with its value. The axis widens to include them when that
leaves the data at least a third of it, as in Insights, and a limit off the edge is marked there instead of vanishing. Choose
which are drawn under **Limits** in Customise. Where the wafers in view disagree about a test's limits none are drawn, as in
Insights: the reconciled test list drops conflicting limits.

Under every chart is a line stating what it shows: the wafers and dies, how values
were combined ("median of Vth per wafer"), and how many dies were left out for
having no value ("12 dies without Idsat not plotted"). Like every Insights chart, a chart
reads only the dies a yield judges: partial dies and dies inside the edge exclusion are
left out, and the line counts them ("12 edge-excluded dies left out"). A chart never drops
a die without saying so. A chart coloured by hard or soft bin uses the map's bin colours.

**Hover** a point, bar, box or line to see its values and how many dies or wafers it
stands for. **Click** a point (or a wafer's bar or box) to open that wafer, on the chart's own
test, so its map shows the values the chart is about and not the bins (a chart of yield or bins with no test in it,
like yield against wafer order, opens the bins, as a yield bar does everywhere). Click any other bar, box, histogram bar or
line point to open the right-click menu on the dies it counts, and **drag** a rectangle over a
scatter to select the dies (or wafers) inside it. The selection opens the same
right-click menu as on a map, so a few dies from a chart can be charted and tabulated
in turn.

**Keeping your charts.** A chart is a recipe, not a picture: it says which fields go
where, and nothing about which wafers. It is therefore kept by your application
between sessions and drawn again on the next lot. If you open a lot that lacks a
test a chart needs, the chart stays in the list, dimmed, with the reason ("Needs test
3001 (Leak), which is not in these dies"); it is not removed. **Export charts…**
writes them all to a file, and **Import charts…** adds the charts of such a file to
yours, as copies where a chart with the same identity already exists, never
replacing one. Each card has **Edit**, **Duplicate** and **Delete**; a deleted chart
can be restored with **Undo** for ten seconds. **Delete all charts…** removes every
chart, sweeps included, after asking you to confirm (the question says how many, and
that **Export charts…** first keeps a copy); **Undo** restores the whole list for ten
seconds. It is dimmed while there are no charts.

**Three different ways to divide the data, kept apart.** A chart divides data in
three places, and they do different jobs, so neighbouring charts can ask different
questions:

| What it decides | Where | Kept with the chart? |
| --- | --- | --- |
| The categories on an axis | the chart's own **X** field | yes |
| The colour series within it | the chart's own **Split and colour by** field | yes |
| Which wafers are in view | the **Show** control above | no, it is the scope |

**Charts in the right-click menu.** Every saved chart is also a row in the menu that
opens on a selection or a wafer (**Charts** section), drawn over just those dies and
captioned with them.

![The right-click menu on a selection, with the Charts section](images/guide-plot-drilldown.png)

**New chart…** in the same menu starts a draft on the selection (choose **Sweep** as its chart type for a sweep);
a draft is kept only if you press **Add to my charts**.

Every change is kept as you make it. If you make a mistake, **Reset** (under the settings) puts the chart back as it was
when you opened the editor, and **Cancel** does the same and closes it. Closing the window with its own button keeps what
you changed.

### Sweep cards

A **sweep** is a card on the **My charts** sub-tab, beside your other charts. **+ New
sweep** starts one on the first tests of the lot, and **Edit** opens it beside a
live copy of the curve. A sweep is kept, duplicated, deleted, exported and
imported like any chart, and is offered in the right-click menu's **Charts**
section. It exists for a test program that measures the same quantity at a
series of drive levels and records each level as its own test number — often one
block sweeping up and another sweeping down. Read one test at a time that is a
row of unrelated distributions; read as a sweep it is a pair of response curves,
and the card measures the pair.

**Each line is the population median, with a shaded p10–p90 band** — not one
trace per die. A lot is thousands of dies, so per-die traces would be a solid
block of ink. The band is the spread across the dies currently in scope, so a
band that widens at one end of the sweep is telling you the population disagrees
most at that level.

**The dies behind it are whatever Insights is scoped to.** A sweep names tests,
not dies — so the group or wafer selected in the panels above it decides the
population, and the card's die count states what that came to. To sweep a
hand-picked set of dies instead, select them on a map and right-click (see
[Charting dies and wafers](#44-charting-dies-and-wafers)).

Two measurements are drawn on the chart and restated underneath:

- **Crossing** — where the first two curves meet. If they cross more than once
  the card says so rather than reporting the first as though it were the only
  one.
- **Separation** — the horizontal distance between the two curves at the levels
  the application asked about. With one curve rising and one falling the pair
  traces a V, and this is the width of that V. A level that one of the curves
  never reaches reads **not measurable**, naming the curve — never `0`, which
  would read as "they meet here".

Only the **first two** curves are measured. Any further ones are drawn for
context.

![The sweep editor: the curve beside the series, test list and axis settings](images/guide-sweep-editor.png)

**Editing a sweep.** The editor has a title, one block per series, and the axis
and measurement settings. For each series, type its **tests in sweep order**:
test numbers and ranges, such as `1010, 1011, 1020..1030` (a range means the
tests declared between its ends). Then choose where each test's X comes from:
**Test order** (the position in the run, labelled by test), **Values** (one
number per test, in the same order) or **From test name** (a pattern such as
`LEVEL_{x}`, for programs that record the swept value only in the test
text). The editor lists the first few test names with what your pattern reads
from each as you type, and **Pattern examples** shows worked ones: `@ {x}`
reads 0.55 from `Fmax @ 0.55 V`, and `-{x}` reads 5 from `1234-5`). Text that is not a test number or a range is flagged under the box,
naming the word, and is not applied, so the curve beside it never shows
something you did not mean. **+ Add series** adds a curve and **Remove** drops
one; the crossing and widths appear once there are two.

**A sweep remembers what its tests were called.** The editor records each test's name
alongside its number. Open the sweep on a lot where a number now carries a different name (a test program that
reuses numbers for other measurements) and that test is not drawn: the card names it, and the crossing and widths
are not measured, rather than presenting another quantity as the original curve. Renaming a test in the selector
has the same effect. A sweep written by hand, or imported from a file without names, is not checked.

**The x axis is the sweep, not the lot** — that is what distinguishes this card
from Test value by wafer order, which walks one test across wafers. If the
application supplied the real swept quantity, the axis is in those units (dBm,
volts, °C) and the crossing is reported in them. If it did not, the axis is the
position in the sequence, labelled by test, because test numbers are identifiers
— treating them as a scale would invent spacing the data never claimed.

Some sweeps step by multiples — thresholds of 1k, 2k, 5k … 1M — and are drawn
on a **logarithmic** x axis, so each step gets the same room. There the crossing
is found along the log axis, and a width is given as a **ratio** between the two
curves, with the level each reaches: *×2.49 (15.9 kΩ → 39.7 kΩ)*. On a log axis
the same shift is the same multiple anywhere along it, which a difference in Ω
would hide.

The card footer reports anything that limits what you are seeing: tests in the
sweep that have no definition, functional (pass/fail) tests inside a sweep,
which have no value to plot, and series whose tests carry different units.

If the swept values no longer line up with the tests — usually because a test in
the sweep is missing from this data — the footer lists the tests it did find, and
the card is drawn in test order with **the crossing and widths not measured**.
Pairing the remaining values with the remaining tests would put every later point
at the wrong level, which gives a plausible curve and a wrong crossing.

### A chart's buttons

Every chart card has two buttons at the right of its title. **Expand** (the toolbar's expand icon) opens the chart on its own in a large window; a chart already in its window does not show it. The **⋯**
button opens a menu of what else the card offers about itself:

- **Save as PNG** saves the chart (see *Exporting a chart* below). A table has no image to save and offers its CSV
  instead.
- **Edit as chart**, on the Insights charts drawn as charts (yield, bin pareto, pass rate, box plot, histogram, trend,
  scatter, and the value histogram of a selection), opens the chart as a draft chart of your own, drawn over the same
  wafers: the test and Group by it shows now are filled in as its own fields, so it draws the same thing on the next lot
  and follows nothing. It is kept only when you press **Add to my charts**. Greyed, with the reason, when the chart has
  nothing to draw yet (no test chosen).
- **About this chart** (**About this table** on a table) shows one line under the title saying what it shows and how
  to read it; choose it again to hide the line.
- **Add to report** appears when the program showing the maps makes reports of its own (tsmap's **Presentation…**): it
  adds the chart to that report, and **Remove from report** takes it out again.

Use the arrow keys to move through the menu, **Enter** to choose, **Esc** to close it.

**How to read this.** A chart whose statistics this guide explains ends its note with **How to read this** and the
section's title: PAT, What divides yield, the Comparison by table, process capability, the difference map, and the
probability, control, goal and heatmap charts. A chart also names a section while it uses what that section explains: a fit
line or the y = x line, a band, rescaled values, ranges of a number, panels, what-if limits, or groups compared wafer by
wafer. A plain chart names none, as its **About this chart** says all there is. Each title is a link: it opens this guide at that section, beside the app, so you can read it with the chart in view. If the
guide is already open, it moves to the section and comes to the front rather than opening again. A saved image or a
printed page names the section instead.

### Zooming and scrolling a chart

A scatter, line, control, histogram or probability chart zooms: hold **Ctrl** (**Cmd** on a Mac) and turn the wheel, or pinch on a trackpad, to zoom about the pointer, or hold **Shift** and drag a box to zoom to it. A scatter zooms along both axes, the others along X. Once zoomed, swipe or turn the wheel sideways to move along the chart. **Reset zoom** (at the chart's top right, shown only while zoomed), a double click or **Esc** goes back to the whole chart. From the keyboard, give the chart focus, then **+** and **-** zoom, the arrow keys move and **0** resets. A zoom is only a closer look: the chart's data and table do not change.

A vertical bar or box chart with more categories than fit shows a window of them, with a scroll bar under it and a note of which are in view ("21–40 of 120"). Save as PNG holds every category.

### Exporting a chart

**Save as PNG** in a chart's ⋯ menu saves the current view as a PNG at the displayed resolution. To get a clean
full-resolution render, press **Expand** first to open it in the large window, then choose **Save as PNG**.

The saved image is the chart as shown, under a header that says what it is: its **title**,
what its controls are set to (**Test: vth_n_mV · 1001**, **Wafer: W03**, **Sort: yield**), the
lines the chart states about itself (the population and N, how values were combined, what
the box and whiskers mean, how the bars are normalised), and its colour key (the legend, or
the colour bar's name and range). The instructions that only make sense on screen ("click a
point to open this wafer") are left out. A chart on the **My charts** tab carries the line stating
its wafers and dies in the same place. The image takes the card's own background, so a dark
theme saves a dark chart. The file name identifies the lot, wafers and chart (see below).

**Printing.** The dropdowns, toggles and buttons (Expand, the ⋯ menu button and, on the My charts tab, New
chart, Examples, Import, Export, Delete all, Edit, Duplicate and Delete) are left off the printed page.
In their place each chart prints a small block under its title giving the same settings and
lines as the saved image, so a printed histogram says which test it is of.

### Names of saved files

Every image and CSV you save is named for what it shows: the lot, then the wafer (or how many
wafers), then the content. For example, `LOT123_W05_hard-bin.png`, `LOT123_W05_die-list.csv` or
`LOT123_25-wafers_yield-by-wafer.png`. Saving the same export from different wafers gives
different names, so files don't overwrite each other or need renaming. A part is left out when
the data doesn't have it, for example a wafer with no ID. Your application may choose its own
name for map images instead.

---

## 9. Reticle overlay

When reticle (stepper field) geometry is configured, the **Reticle grid** overlay
draws the stepper field boundaries on the wafer. Each rectangle represents one
exposure field from the lithography stepper — the group of dies exposed in a
single step. This lets you correlate failure patterns with specific reticle
positions — useful for identifying stepper field signatures, alignment drift, or
mask defects.

<div data-wmap-demo="reticle" class="wmap-demo"></div>

Reticle-position findings in the Summary panel highlight the specific field
positions that show elevated failure rates. Hovering any die also shows its
**Reticle (column, row)** position — its location within its own stepper
field — just below the die's coordinate in the tooltip.

## 10. The statistics, explained

This section is for reading the statistics in Insights and the My charts tab for the first time. Each entry says what
question the figure answers, how it is worked out in plain terms, how to read it, and what it cannot tell you. None
of these figures is a verdict: they say how surprising a difference is, and the decision stays with you.

### 10.1 Why wafers are counted, not dies

Dies on one wafer went through the same processing, so they are not independent samples of anything. If a split of
three wafers is compared die by die, thousands of dies make a tiny offset between two wafers look certain. Wherever
the question is "do these groups differ?" (the **Comparison by** table, **What divides yield**, the note under a box
or bar divided by a wafer field), **each wafer is one value**, the mean of its dies, and **n is the number of
wafers**. With two or three wafers in a group many real differences come out inconclusive. That is the true state of
the evidence, not a fault; more wafers are what settle it.

### 10.2 Comparing groups of wafers

- **Welch p** answers: *if the groups had the same true mean, how often would wafer means differ at least this much by
  chance?* It is Welch's t-test for two groups and Welch's ANOVA for more, or the Brown–Forsythe test when there are
  three groups or more and one has fewer than five wafers, which are too few to weigh a group by its own spread. None of them assumes the groups have equal
  spreads, which is safer for splits. A small p (conventionally below 0.05) says the difference is unlikely to be
  chance; it does not say the difference matters.
- **Rank p** asks the same on the ranks of the wafer values (Kruskal–Wallis, with a correction for tied values), so one
  odd wafer cannot drive it. With fewer than five wafers in a group it is approximate, and is marked so.
- **q** corrects p for looking at many tests at once. Check 100 tests at 5% and about five will "differ" by chance
  alone. q is Welch p adjusted by the Benjamini–Hochberg method so that, among the rows with q under 0.05, about 5% are
  expected to be false alarms. The table is sorted by q. Read q, not p, when scanning many tests.
- **Against a control**: choose the process of record and each other group's cell adds its difference from it, with a
  p adjusted by Holm's method for the number of groups compared, so that comparing several groups with one control
  does not multiply the chance of a false alarm.
- **Largest shift** is how far apart the group means are, in wafer-to-wafer standard deviations of the test and, where
  it has both limits, as a share of the limit window. This is the size of the effect. A tiny p with a tiny shift is a
  real but unimportant difference; a large shift with a poor p needs more wafers.
- **Cautions.** A group with fewer than two wafers is left out and named. The tests assume the wafer means are roughly
  symmetric; the rank p is the check. Nothing here says *why* groups differ.

### 10.3 What divides yield

The **What divides yield** card makes the comparison [Comparing groups of wafers](#102-comparing-groups-of-wafers) describes for every wafer field at once, for yield and for each of the five most
common fail bins (a bin's value is its share of a wafer's tested dies). It has one row per field, showing its yield,
or a fail bin when that differs more clearly. The **Effect** column draws the worst and the best group as two bars on a
scale of 0 to 100%, each with its mean, with a sentence giving the gap in percentage points; hover a bar for the group's median,
spread and wafer count. **Confidence** is **High** (q under 0.05),
**Medium** (under 0.2) or **Low**, so the fields at the top separate the wafers more clearly than wafer-to-wafer
noise would; hover it for q, Welch's p and the rank p. A button on a field opens its other measures. The **Group by**
button regroups every chart by that field. Each field is read after allowing for the strongest other field that explains the same measure (and does not contain it): a probe card on wafers that also differ by recipe is ranked by what the recipe leaves, and its row says "allowing for" that field, with the degrees of freedom the removed means used charged to the p. A field is compared when at least two of its groups have two wafers or more and it has no more groups than half the
wafers (two, with fewer than six); Worth a look and the example charts compare the same fields. Two limits are stated on the card itself: a field that gives every wafer its own value cannot be tested, and
fields that change together (a lot and its start date, or a tester and the handler docked to it) cannot be told apart by the wafers; the card names each set of them, and names fields that nearly match (most wafers in matching groups) with how many wafers agree. A low q points to where
to look; it is not a cause. Tool, chamber and probe-card fields appear only when the host supplies them as wafer
attributes.

### 10.4 The cumulative probability plot

Each group's values are sorted, and the k-th smallest of n is drawn at height (k + ½) / n (Hazen's plotting position),
so the curve is the cumulative share of dies at or below each value. On the default **normal** axis the vertical scale
is stretched by the normal distribution, so values that follow a bell curve fall on a straight line: the middle of the
line is the median, its steepness the spread. Read it by comparison: a curve shifted sideways is a shift in the mean, a
flatter one a wider spread, a bend or a step a second population, and points off the ends of the line outliers or heavy
tails. It needs no choice of bin width, and many groups overlay legibly. Choose **linear** for the plain 0–100% cumulative
share. Large groups are drawn from a sample of 1,500 points with both tails kept in full.

### 10.5 Fit lines, R² and y = x

- **Least squares** is the usual regression of Y on X: the line that minimises the vertical distance to the points.
  Use it when X is the cause or the controlled quantity.
- **Orthogonal** (Deming regression with equal errors) minimises the distance at right angles to the line. Use it when X and Y
  are two measurements of the same quantity (one test on two testers, two insertions), where least squares tilts the
  line towards flat.
- **R²** is the square of the correlation of the points: the share of Y's variation a straight line in X accounts for. It
  says nothing about whether a line is the right shape; look at the points. **y = x** draws the line of perfect
  agreement, offered only when X and Y share a unit.

### 10.6 Bands on a line

A band round a line of means shows the spread of the values combined at each X: **±1 SD** (mean plus and minus one
standard deviation: about two thirds of normally distributed values), **95% CI** (the range that would contain the true
mean 95% of the time, from Student's t, so it narrows with more dies and says nothing about how spread out the dies
are), **Quartiles** (the middle half of the values, Q1 to Q3) or **Range** (smallest to largest). Use SD or quartiles to
see how much the values vary, CI to see how well the mean is pinned down.

### 10.7 Control charts

The **Control** chart is an individuals (I) chart: one value per wafer in order, with the centre at the mean and
control limits at ±3σ. σ is estimated from the average **moving range** (the difference between each value and the one
before) divided by 1.128, so it measures wafer-to-wafer noise and a slow drift does not widen the limits it is
judged against. The control limits are worked out from the wafers on the chart: they say what this run normally does,
not what any limit your team sets for the test allows, and so answer a different question. Points are flagged by four Western Electric rules, each at the point that completes it: **1** one point beyond 3σ,
**2** two of three beyond 2σ on the same side, **3** four of five beyond 1σ on the same side, **4** eight in a row on one
side of the centre. A flag means the point is unlikely to be chance if the process were stable; with many points a
few false flags are expected. **Limits from the first** sets the centre and σ from a baseline of earlier wafers and
judges the later ones against it. It needs at least three points.

### 10.8 Capability, Ppk and the goal plot

**Ppk** compares a test's spread with its limit window, penalising an off-centre mean: with mean μ, standard deviation
σ and limits LSL and USL, Ppk = min(USL − μ, μ − LSL) / 3σ. A test with only one limit has the distance to that limit over 3σ. A Ppk of 1 means the nearest limit is three σ from the
mean; 1.33 is a common target, though yours may differ. The σ here is the plain standard deviation over every die
(Cp and Cpk, in the tables, use the within-wafer σ from all wafers). The **goal plot** puts each test at (offset of its mean from
the centre of the window, σ), both as shares of the window, so points on one triangle share one Ppk. A test short of
the target is either to one side (off centre: shift the process) or high (too wide: reduce the variation). Spec limits are
used where a test has both kinds, otherwise the test limits, and the chart says which. Below 30 dies a Ppk is a rough
estimate. Capability indices assume roughly normal values; check the distribution before quoting them.

### 10.9 Rescaling values

Tests in different units can share one axis once rescaled, each on its own: **To limits** (0 at the low limit, 1 at the
high one), **z-score** (standard deviations from the mean of the values in view), or **Robust z** (the same from the
median, with spread taken from the median absolute deviation × 1.4826, so outliers do not set the scale). A z-score is
relative to the population in view, so it changes when you narrow the wafers; rescaling to limits does not.

### 10.10 Ranges, panels and what-if limits

- **In ranges** cuts a measured value into 2–20 ranges. **Equal counts** gives each range about the same number of
  values (quartiles, deciles), so every box has a similar n; **Equal widths** gives each the same span of values. The edges
  are set over every die plotted, so panels and colours share them.
- **Split into charts by** repeats the chart per value of a field on shared axes and colours, so panels can be compared by eye.
- **What-if limits** (histogram and probability plot of one test) draw proposed limits and state the test's pass rate
  now and under them, and how many dies change. It is the pass rate of that test over the dies it judges, not the
  yield, which depends on every test and bin. Treat it as a screening aid for a limit discussion.

### 10.11 Heatmaps and the difference map

A **heatmap** colours each row-and-column cell by the value combined over its dies (a count when there is no value),
on a colour scale that spans the cells. Its colour is the same combination a bar would show, so the same rules apply.
The **difference map** (Distributions, with Group by on) shows, at each die position, one group's mean minus another's:
coloured on the value gradient, symmetric about zero so that the middle is no difference, drawn on the first wafer's geometry. A position is shown only where both groups have a
value. A pattern on it (an edge ring, a centre spot) says where on the wafer the two processes differ, not whether the
difference is significant.

### 10.12 Part average testing (PAT)

**What it is for.** A die can pass every test limit and still sit far from its neighbours' distribution on a test. Such a
die is statistically unusual and, in automotive and other high-reliability work, is the kind of part PAT screens out.

**How the limits are set here.** Per wafer, and for every parametric test with both a low and a high limit:

1. Take the values of the dies that pass their bin and lie inside the test's limits (spec limits where the test has both
   kinds).
2. The **robust mean** is their median; the **robust σ** is (Q3 − Q1) ÷ 1.35, the interquartile range scaled to a
   standard deviation. Both resist outliers, so an outlier cannot widen the limits that are meant to catch it.
3. The **PAT limits** are the median ± 6 robust σ, never wider than the specification limits (the test's limits where it has
   no specification limits): AEC-Q001 requires that PAT limits do not exceed the device specification limits.
4. A wafer needs 30 or more such values on a test, and some spread, before it has PAT limits for it.

**Verdicts.** Each die is **Within PAT limits**, a **PAT outlier** (it passes its bin and every test limit but is outside
the PAT limits of at least one test), or **Fails (bin or limits)** (already rejected, so not an outlier). The Overview
card counts them per wafer and names the tests the outliers are outside on; the Dies table (and its CSV) has a **PAT**
column and, where there are outliers, **PAT tests**; the chart builder takes **PAT** as a colour, category or panel
field and draws a wafer's PAT limits as dotted lines.

![A wafer coloured by PAT verdict: dies within the limits in blue, outliers in amber, dies that fail anyway in red](images/guide-pat-verdict-map.png)

*A wafer in the **PAT verdict** plot mode: the outliers (amber) gather in the middle, which the bin and test limits alone do not show.*

**What this is and is not.** The limits follow the robust-statistics method of AEC-Q001 Rev D (section 2.4: the median as
the robust mean, (Q3 − Q1) ÷ 1.35 as the robust sigma; section 3.1.2: dynamic limits of ± 6 robust sigma from the lot's or
wafer's own passing parts), here per wafer. That guideline applies PAT while parts are tested: parts that pass the
static limits are held until the dynamic limits are known, and those outside them are rejected. Here the data is already
collected, so this shows which dies PAT would have flagged; it is not the screening itself, which belongs in the test
programme under a documented procedure. The guideline says no claim of conformance may be made unless all its
requirements are met, so nothing here claims it. The differences:

- **No static limits.** The guideline bases dynamic limits on static ones, set from at least six lots with at least 30
  parts each (at least 5 die in different areas of each wafer, 30 per lot) and reviewed during the first six months
  of production and twice a year after. Here the dies that pass their bin and the test limits stand in for the parts that
  passed the static limits.
- **Only a warning for values that are not roughly normal.** The guideline accepts other methods for data that clearly
  deviates from normal, with statistical justification. Here every test gets the same symmetric limits, so a lopsided test
  has limits that are too tight on one side and too loose on the other. The Overview card lists the tests whose middle
  half of values is lopsided (a quartile skewness of 0.2 or more either way, (Q3 + Q1 − 2 × median) ÷ (Q3 − Q1)) and on how many
  wafers; it does not change their limits, and it sees the body of the distribution, not a few heavy tails or two humps.
- **The dies counted in the yield are the ones judged.** Partial and edge-excluded dies neither set the limits nor get a
  verdict.
- **Every test with both limits is judged.** The guideline considers PAT for tests whose distribution is suitable for
  outlier analysis, and lists tests that shall use PAT limits at test (pin leakage, standby supply current, IDDQ, output
  levels, propagation delays and others, in its Appendix 2). Nothing here checks a test's distribution or matches tests
  to that list.
- **A floor of 30 passing values per wafer.** That floor is this library's own choice. The guideline's 1.35 is inexact for under 20 values,
  and sets sample sizes only for static limits.
- **Quartiles** are found by interpolation between the ranked values, which the guideline does not specify.

Neighbourhood screens (good die in a bad neighbourhood) are not part of AEC-Q001 and are not in this card.
Treat the counts as a way to find out where PAT would matter and which tests drive it.

### 10.13 Example charts

**Examples** chooses its tests from the data in view rather than the order they are listed in. The **lead test**
is the one with the largest share of its variation lying between wafers (for a single wafer, the one most tied to
distance from the centre); its **partner** is the test that follows it most closely over a sample of dies (correlation
above 0.3); the **split** is the lot field whose groups explain most of the lead test's variation between wafers,
when they explain more than 5% of it. It reads at most 4,000 dies and 60 tests, so it is quick on a large lot. These are
starting points for exploration, chosen by simple rules, and are not findings.
