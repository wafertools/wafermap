// The work behind reportExport.ts, loaded on first use: builds the report document, draws its pictures and writes the
// slides.

import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import { binColorsForMaps } from '../renderer/binColors.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import { analyzeWaferMap } from '../stats/analyzeWaferMap.js';
import { lotReportOf, waferReportOf } from '../stats/renderSummaryReport.js';
import { REPORT_CHARTS, REPORT_SECTIONS, reportChartsFor, reportSectionsOf, type ReportScope } from '../stats/reportContents.js';
import { layoutReportSlides, slidesHtml, type ReportSlides } from '../stats/reportDeck.js';
import type { ReportDocument } from '../stats/reportBlocks.js';
import { MAX_REPORT_TESTS, testHeading } from '../stats/reportMaps.js';
import { mergeTestDefs } from '../stats/mergeTestDefs.js';
import { OVERVIEW_GROUPS, OVERVIEW_GROUP_LABELS } from '../stats/overview.js';
import { isParametricTest } from '../renderer/buildWaferMap.js';
import { reportPictures } from './reportFigures.js';
import { WMAP_VERSION } from './version.js';
import type { ReportContents, ReportDeckRequest } from './reportExport.js';

function reportOf(maps: readonly WaferMapResult[], scope: ReportScope, request: Pick<ReportDeckRequest, 'sections' | 'charts' | 'title' | 'gallery' | 'maps' | 'tests' | 'valueMaps' | 'topics' | 'items'>): ReportDocument {
  if (!maps.length) throw new Error('A report needs at least one map.');
  // The bin maps in the app's palette: the reader's named one.
  const view = request.gallery?.viewOptions;
  const binColors = binColorsForMaps([...maps], { dataColors: view?.dataColors, useDefinedBinColors: view?.useDefinedBinColors });
  if (scope === 'wafer') {
    if (maps.length !== 1) throw new Error('A wafer report is of one map; pass the lot’s maps with scope "lot".');
    return waferReportOf(maps[0], analyzeWaferMap(maps[0]), { ...request, presentation: true, binColors, dataColors: view?.dataColors });
  }
  // The value maps combine the wafers as the app's stacked maps do (the gallery's aggregation method).
  const asked = request.gallery?.viewOptions?.aggregationMethod;
  const method = (['mean', 'median', 'stddev', 'min', 'max', 'count'] as const).find((m) => m === asked);
  // Made for slides (`ReportLayout.presentation`): the printed Summary report is written by renderLotSummaryReportHtml.
  return lotReportOf(maps, { ...request, presentation: true, binColors, dataColors: view?.dataColors, attributes: request.gallery?.attributes, valueMaps: { ...request.valueMaps, ...(method ? { method } : {}) } });
}

function abortIf(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('The report was cancelled.', 'AbortError');
}

export function contentsOf(maps: readonly WaferMapResult[], scope: ReportScope, plots: readonly PlotSpec[]): ReportContents {
  // Every section, so each can say whether this data gives it anything to show.
  const report = reportOf(maps, scope, { sections: REPORT_SECTIONS[scope].map((s) => s.id) });
  return {
    title: report.title,
    sections: reportSectionsOf(report, scope),
    tests: (maps.some((m) => m.testDefs?.length) ? mergeTestDefs([...maps]).defs : [])
      .map((d) => ({ testNumber: d.testNumber, name: d.name, label: testHeading(d), ...(d.unit ? { unit: d.unit } : {}), functional: !isParametricTest(d) }))
      .sort((a, b) => a.testNumber - b.testNumber),
    maxTests: MAX_REPORT_TESTS,
    groups: OVERVIEW_GROUPS.map((id) => ({ id, label: OVERVIEW_GROUP_LABELS[id] })),
    charts: [...reportChartsFor(scope), ...plots.map((p) => ({ id: p.id, title: p.title?.trim() || 'Untitled chart', tab: 'plots' as const, section: 'my-plots' as const }))],
  };
}

export async function slidesOf(maps: readonly WaferMapResult[], asked: ReportDeckRequest): Promise<ReportSlides> {
  // A presentation with no choice of sections has every one, its own included (the printed Summary report leaves those out).
  const request = asked.sections ? asked : { ...asked, sections: REPORT_SECTIONS[asked.scope].map((s) => s.id) };
  const say = request.onProgress ?? (() => {});
  say('Analysing the data…');
  await new Promise((done) => setTimeout(done, 0));
  const report = reportOf(maps, request.scope, request);
  abortIf(request.signal);
  say('Drawing maps…');
  const charts = request.charts?.length ?? 0;
  // A window out of view draws nothing (its browser holds back the drawing), so charts would come out blank: wait for it.
  const doc = request.document ?? document;
  if (doc.visibilityState === 'hidden') {
    say('Waiting for this window to be in view: charts are drawn only while it is…');
    await new Promise<void>((done) => {
      const check = (): void => {
        if (doc.visibilityState !== 'hidden' || request.signal?.aborted) {
          doc.removeEventListener('visibilitychange', check);
          request.signal?.removeEventListener('abort', check);
          done();
        }
      };
      doc.addEventListener('visibilitychange', check);
      request.signal?.addEventListener('abort', check);
      // A signal already aborted never fires again: stop waiting at once.
      check();
    });
    abortIf(request.signal);
    say('Drawing maps…');
  }
  const { figureSrc, missingCharts, missingPlots } = await reportPictures(report, maps, {
    gallery: request.gallery,
    signal: request.signal,
    onProgress: (done, total) => say(`Drawing charts… ${done} of ${total}`),
  }, doc);
  abortIf(request.signal);
  if (charts) say('Writing the slides…');
  const titles = new Map([...REPORT_CHARTS.map((c) => [c.id, c.title] as const), ...(request.gallery?.insights?.plots ?? []).map((p) => [p.id, p.title?.trim() || 'Untitled chart'] as const)]);
  return layoutReportSlides(report, {
    now: new Date().toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }),
    libraryVersion: WMAP_VERSION,
    producer: request.producer,
    subtitle: request.subtitle,
    details: [
      ...(request.details ?? []),
      // A chart this data does not draw is named, so a reader knows it was asked for and left out.
      ...(missingCharts.length || missingPlots.length ? [{ label: 'Not included', value: [...missingCharts.map((key) => {
        // A one-test chart drawn for a named test is filed as `card@test`: named with its test.
        const [id, test] = key.split('@');
        const testName = test === undefined ? undefined : maps.flatMap((m) => m.testDefs ?? []).find((d) => d.testNumber === Number(test))?.name ?? `test ${test}`;
        return `${titles.get(id) ?? id}${testName ? ` (${testName})` : ''}`;
      }), ...missingPlots].join(', ') }] : []),
    ],
    figureSrc,
  });
}

export async function deckOf(maps: readonly WaferMapResult[], request: ReportDeckRequest): Promise<string> {
  return slidesHtml(await slidesOf(maps, request));
}
