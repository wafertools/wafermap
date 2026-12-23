// What a report can hold, for a host's choice of contents (a dialog of sections and charts): every section with its
// name and, for the data at hand, why it has nothing to show; and every Insights chart a report can take a picture of.
// Pure data; the report builders (renderSummaryReport.ts) make the sections, the deck writer lays them out.

import { CHART_CATALOGUE, cardKindId, type CatalogueTab } from './chartCatalogue.js';
import type { ReportDocument, ReportSectionId } from './reportBlocks.js';
import { CHART_ONLY_SECTIONS, REPORT_SECTIONS, chartSection, type ReportScope, type ReportSectionInfo } from './reportSections.js';

export { REPORT_SECTIONS, type ReportScope, type ReportSectionInfo };

/** An Insights chart a report can include, by the id its card carries. */
export interface ReportChartInfo {
  id: string;
  title: string;
  /** The Insights tab that draws it. */
  tab: CatalogueTab;
  /** The report section it belongs to: in a report it follows that section's tables, and it is in only when the section is. */
  section: ReportSectionId;
}

/** The built-in Insights charts a report of this kind can include, in Insights' order: the catalogue's charts on the Overview, Distributions and Correlation tabs. */
export function reportChartsFor(scope: ReportScope): ReportChartInfo[] {
  return (['overview', 'distributions', 'correlation'] as const).flatMap((tab) =>
    CHART_CATALOGUE.flatMap((e) => {
      if (e.kind !== 'chart' || e.tab !== tab) return [];
      const id = e.cards?.[0] ?? (e.card ? cardKindId(e.card) : undefined);
      return id ? [{ id, title: e.title, tab, section: chartSection(id, scope) }] : [];
    }));
}

/** The built-in charts of a lot report (`reportChartsFor('lot')`). */
export const REPORT_CHARTS: readonly ReportChartInfo[] = reportChartsFor('lot');

/** Each section of the report, and whether this report (built with every section) has it. */
export function reportSectionsOf(report: ReportDocument, scope: ReportScope): Array<ReportSectionInfo & { available: boolean }> {
  const has = new Set(report.parts.flatMap((p) => p.sections.map((s) => s.id)));
  // A section of charts only is the host's choice, not the data's: always offered.
  // What was compared is Worth a look's closing line in a report that has both (`finishSections`), so it is there when Worth a look is.
  if (has.has('highlights')) has.add('compared');
  return REPORT_SECTIONS[scope].map((info) => ({ ...info, available: CHART_ONLY_SECTIONS.has(info.id) || has.has(info.id) }));
}
