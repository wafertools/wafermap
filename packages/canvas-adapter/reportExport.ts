// A report of the loaded maps as a slide deck, for a host's "Report…": what it can hold (`reportContents`, for a choice of
// contents), the deck itself as HTML (`renderReportDeck`) and its slides as data for a host's own format
// (`renderReportSlides`). Both load the report builders, writers and drawing on first use, so
// a host that never makes a report never loads them.

import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import type { ReportMetric, ReportSectionId } from '../stats/reportBlocks.js';
import type { ReportChartInfo, ReportScope, ReportSectionInfo } from '../stats/reportContents.js';
import type { ReportProducer, ReportSlide, ReportSlides, SlideCell, SlideColours, SlideItem, SlidePage } from '../stats/reportDeck.js';
import type { GalleryOptions } from './renderWaferGallery.js';

export type { ReportChartInfo, ReportScope, ReportSectionInfo, ReportSectionId, ReportProducer, ReportMetric, ReportSlide, ReportSlides, SlideCell, SlideColours, SlideItem, SlidePage };

/** What a report of these maps can hold. */
export interface ReportContents {
  /** Every section, in the report's own order, and whether this data gives it anything to show (`empty` says why not). */
  sections: Array<ReportSectionInfo & { available: boolean }>;
  /** Every chart a report can include: Insights' built-in charts, then the host's own plots. */
  charts: ReportChartInfo[];
  /** The report's own title for this data ("Lot Summary — L1"), used when no other is given. */
  title: string;
}

export interface ReportDeckRequest {
  /** One map's wafer report, or a lot report of all of them. */
  scope: ReportScope;
  /** The sections, in this order; all, in the report's own order, when absent. */
  sections?: readonly ReportSectionId[];
  /** The charts, by id (`ReportContents.charts`), in this order. */
  charts?: readonly string[];
  title?: string;
  /** A second line under the title (the configuration's name, a meeting). */
  subtitle?: string;
  /** The program that made the report: its name, version, site and mark, on the title page and the last slide. */
  producer?: ReportProducer;
  /** Further lines for the data details slide (the source files). */
  details?: ReportMetric[];
  /** The host's gallery options, so the charts are coloured, named and plotted as in the app (its plots included). */
  gallery?: GalleryOptions;
  /** Told what is being done, in words for a status line ("Drawing charts… 3 of 8"). */
  onProgress?: (message: string) => void;
  /** Stops the report; the promise rejects with an `AbortError`. */
  signal?: AbortSignal;
}

/** What a report of `maps` can hold, for a choice of contents; `plots` are the host's own (My plots). */
export async function reportContents(maps: readonly WaferMapResult[], scope: ReportScope, plots: readonly PlotSpec[] = []): Promise<ReportContents> {
  const run = await import('./reportRun.js');
  return run.contentsOf(maps, scope, plots);
}

/** The report as a self-contained HTML slide deck: present it in a browser, or print it there to a PDF. */
export async function renderReportDeck(maps: readonly WaferMapResult[], request: ReportDeckRequest): Promise<string> {
  const run = await import('./reportRun.js');
  return run.deckOf(maps, request);
}

/**
 * The same report as slides, as data: what each slide holds, in the deck's order and with the deck's breaks, its maps and
 * charts as `data:` URLs. For a host that writes the report in a format of its own (tsmap writes a PowerPoint file).
 */
export async function renderReportSlides(maps: readonly WaferMapResult[], request: ReportDeckRequest): Promise<ReportSlides> {
  const run = await import('./reportRun.js');
  return run.slidesOf(maps, request);
}
