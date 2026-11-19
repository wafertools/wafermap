// The work behind reportExport.ts, loaded on first use: builds the report document, draws its pictures and writes the
// slides.

import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import { analyzeWaferMap } from '../stats/analyzeWaferMap.js';
import { lotReportOf, waferReportOf } from '../stats/renderSummaryReport.js';
import { REPORT_CHARTS, reportChartsFor, reportSectionsOf, type ReportScope } from '../stats/reportContents.js';
import { layoutReportSlides, slidesHtml, type ReportSlides } from '../stats/reportDeck.js';
import type { ReportDocument } from '../stats/reportBlocks.js';
import { reportPictures } from './reportFigures.js';
import { WMAP_VERSION } from './version.js';
import type { ReportContents, ReportDeckRequest } from './reportExport.js';

function reportOf(maps: readonly WaferMapResult[], scope: ReportScope, request: Pick<ReportDeckRequest, 'sections' | 'charts' | 'title' | 'gallery'>): ReportDocument {
  if (!maps.length) throw new Error('A report needs at least one map.');
  if (scope === 'wafer') {
    if (maps.length !== 1) throw new Error('A wafer report is of one map; pass the lot’s maps with scope "lot".');
    return waferReportOf(maps[0], analyzeWaferMap(maps[0]), request);
  }
  return lotReportOf(maps, { ...request, attributes: request.gallery?.attributes });
}

function abortIf(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('The report was cancelled.', 'AbortError');
}

export function contentsOf(maps: readonly WaferMapResult[], scope: ReportScope, plots: readonly PlotSpec[]): ReportContents {
  // Every section, so each can say whether this data gives it anything to show.
  const report = reportOf(maps, scope, {});
  return {
    title: report.title,
    sections: reportSectionsOf(report, scope),
    charts: [...reportChartsFor(scope), ...plots.map((p) => ({ id: p.id, title: p.title?.trim() || 'Untitled plot', tab: 'plots' as const, section: 'my-plots' as const }))],
  };
}

export async function slidesOf(maps: readonly WaferMapResult[], request: ReportDeckRequest): Promise<ReportSlides> {
  const say = request.onProgress ?? (() => {});
  say('Analysing the data…');
  await new Promise((done) => setTimeout(done, 0));
  const report = reportOf(maps, request.scope, request);
  abortIf(request.signal);
  say('Drawing maps…');
  const charts = request.charts?.length ?? 0;
  const { figureSrc, missingCharts } = await reportPictures(report, maps, {
    gallery: request.gallery,
    signal: request.signal,
    onProgress: (done, total) => say(`Drawing charts… ${done} of ${total}`),
  });
  abortIf(request.signal);
  if (charts) say('Writing the slides…');
  const titles = new Map([...REPORT_CHARTS.map((c) => [c.id, c.title] as const), ...(request.gallery?.insights?.plots ?? []).map((p) => [p.id, p.title?.trim() || 'Untitled plot'] as const)]);
  return layoutReportSlides(report, {
    now: new Date().toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }),
    libraryVersion: WMAP_VERSION,
    producer: request.producer,
    subtitle: request.subtitle,
    details: [
      ...(request.details ?? []),
      // A chart this data does not draw is named, so a reader knows it was asked for and left out.
      ...(missingCharts.length ? [{ label: 'Not included', value: missingCharts.map((id) => titles.get(id) ?? id).join(', ') }] : []),
    ],
    figureSrc,
  });
}

export async function deckOf(maps: readonly WaferMapResult[], request: ReportDeckRequest): Promise<string> {
  return slidesHtml(await slidesOf(maps, request));
}
