---
title: "Interactive wafer maps in JavaScript"
description: "wafermap is an open-source JavaScript library for interactive wafer maps from semiconductor test data: bin and test maps, yield statistics, findings and charts."
hide:
  - navigation
  - toc
---

# wafermap

<img src="images/hero-test-values.png" alt="wafermap demo" style="max-width:min(640px, 100%); height:auto; display:block; margin:8px 0;" />

A JavaScript library for rendering interactive wafer maps from semiconductor test data. Hard bins, soft bins, test values, retest runs, edge exclusion, and test limits are native inputs — no pre-processing required.

```bash
npm install @wafertools/wafermap
```

```ts
import { buildWaferMap } from '@wafertools/wafermap';
import { renderWaferMap } from '@wafertools/wafermap/render';

const result = buildWaferMap({ results });
renderWaferMap(document.getElementById('map'), result);
```

## Which docs are for you?

**Just want to open a wafer map file?** You may not need to build anything. **[tsmap](https://github.com/wafertools/tsmap)** is a finished, free, MIT-licensed application built on this library — it opens STDF, ATDF, CSV, JSON and Parquet (plus `.gz`, `.bz2` and `.zip`), runs on Linux, macOS and Windows, and also runs [in your browser](https://wafertools.github.io/tsmap/app/) with no install and no upload: files are parsed locally and never leave your machine.

It gives you everything on this page's screenshots — plot modes, the findings panel, the Insights chart suite, lot galleries, splits, reports — without writing any code. Build on the library instead when you need wafer maps *inside your own application*, a data source tsmap doesn't read, or behaviour it doesn't offer. Otherwise start with tsmap; you can always integrate later, and its [user guide](user-guide.md) is the same one shipped in-app.

**Building an application with wafermap?** You're a developer integrating the library into a test-data app. Follow this path:

1. [Quick Start](quickstart.md) — a working map in 5 minutes
2. [Developer Guide](guide.md) — walkthroughs from first map to lot gallery with findings
3. [SvelteKit](sveltekit.md) · [React](react.md) · [Vue 3](vue.md) — wiring it into your framework
4. [API Reference](api.md) — every type, option, and return value

**Using an application built on wafermap?** You're a test, device, or yield engineer reading wafer maps in an app someone built with this library — [tsmap](https://github.com/wafertools/tsmap), or one of your own team's. You need exactly one page:

- [Application User Guide](user-guide.md) — reading the map, plot modes, toolbar, findings, Insights tab
- [Glossary](glossary.md) — if a term on screen is unfamiliar

**Evaluating the library?** Judge it quickly:

- [**Download the examples package**](wafermap-examples.zip) — every example plus the bundled library, running on your own machine in about a minute. No npm, no network.
- [Showcase](examples/showcase.html) — all features on one page
- [wafermap vs Plotly.js](examples/comparison.html) — side-by-side timings and features
- [Performance](performance.md) — measured cost by wafer size and option
- [Detection Analysis](detection-analysis.md) — benchmark validation of the pattern-detection systems

## Find a task

| I want to… | Read |
| --- | --- |
| Render my first map | [Quick Start](quickstart.md) |
| Load real CSV data | [Guide: Loading real data from a CSV](guide.md#loading-real-data-from-a-csv) |
| Show bins, yield, and pass/fail colours | [Guide: Working with bins](guide/data.md#working-with-bins) |
| Chart parametric test values against their limits | [Guide: Working with test values](guide/data.md#working-with-test-values) |
| Handle retests | [Guide: Retests and enriching dies after build](guide/data.md#retests-and-enriching-dies-after-build) |
| React to hover, click, and die selection | [Guide: Responding to user interaction](guide/display.md#responding-to-user-interaction) |
| Add statistical findings / pattern detection | [Guide: Adding statistical findings](guide/findings.md#adding-statistical-findings) · [Pattern Detection](pattern-detection.md) |
| Show a whole lot as a gallery | [Guide: Building a lot gallery](guide/galleries.md#building-a-lot-gallery) |
| Add the Insights chart suite | [Guide: The Insights tab](guide/galleries.md#the-insights-tab) |
| Keep the UI responsive on big lots | [Guide: Processing large datasets with a Web Worker](guide/layouts.md#processing-large-datasets-with-a-web-worker) · [Performance](performance.md) |
| Use it in React / Vue / SvelteKit | [React](react.md) · [Vue 3](vue.md) · [SvelteKit](sveltekit.md) |
| Fix a blank map or wrong yield | [Troubleshooting](troubleshooting.md) |
| Understand the package layers | [Architecture](architecture.md) |

## What it covers

**Geometry.** Pass full physical dimensions or raw prober step positions — die pitch, wafer diameter, and coordinate origin are inferred when not supplied. Retest policy (`last`, `first`, `best`, `worst`), edge exclusion, and reticle overlays are supported directly.

**Rendering.** `renderWaferMap` produces an interactive canvas map with toolbar, zoom/pan, tooltips, die selection, and summary panel. `renderWaferGallery` renders a full lot as a responsive card grid with shared controls and click-to-expand.

**Analysis.** `analyzeWaferMap` runs spatial analysis across rings, quadrants, sectors, and reticle positions, and detects contiguous failure clusters and edge arcs. `analyzeWaferLot` adds lot-level trend series and cross-wafer patterns. Results wire directly into the summary panel.

**Integration.** Pure ES modules, no server, no runtime dependencies. Works in React, Svelte, Vue, plain HTML, or a Web Worker.

## Who wrote this, and why

Written by **Paul Robins**, who has spent over 30 years building test data analysis software: wafer map and chart viewers, and the platforms they were built on.

A lot of that work leaned on free software, and it was a good deal. wafermap is some of it going back the other way, prompted by finding out that engineers doing this job today still have no decent free option for wafer test map analysis.

[MIT licensed](https://github.com/wafertools/wafermap/blob/main/LICENSE): free to use, modify and redistribute, including in commercial and closed-source products. The only condition is that the copyright notice travels with it.

wafermap will stay free. If it saves you time, you can support it on [Ko-fi](https://ko-fi.com/wafertools). If your company relies on it, please consider sponsoring it monthly: [how to support wafertools](https://wafertools.github.io/support/). Bug reports and sample files help just as much.

## Community

Questions or ideas? Use [GitHub Discussions](https://github.com/wafertools/.github/discussions).
