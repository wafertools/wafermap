// What a report can hold, for a host's choice of contents (a dialog of sections and charts): every section with its
// name and, for the data at hand, why it has nothing to show; and every Insights chart a report can take a picture of.
// Pure data; the report builders (renderSummaryReport.ts) make the sections, the deck writer lays them out.

import { CHART_CATALOGUE, cardKindId, type CatalogueTab } from './chartCatalogue.js';
import type { ReportDocument, ReportSectionId } from './reportBlocks.js';

export type ReportScope = 'wafer' | 'lot';

export interface ReportSectionInfo {
  id: ReportSectionId;
  /** Its name in a list of contents (the section's own title can say more, such as which bins). */
  label: string;
  /** Why a report of this data has none of it: said beside it, greyed, in a list of contents. */
  empty: string;
}

const S = (id: ReportSectionId, label: string, empty: string): ReportSectionInfo => ({ id, label, empty });
const SUMMARY = S('summary', 'Summary', 'nothing to summarise');
const HIGHLIGHTS = S('highlights', 'Worth a look', 'the data was not analysed');
const BINS = S('bins', 'Bin breakdown', 'the dies carry no bins');
const TESTS = S('test-values', 'Test values', 'no parametric test has values');
const FUNCTIONAL = S('functional-tests', 'Functional tests', 'no functional tests');
const CAPABILITY = S('capability', 'Process capability', 'no parametric test has values');
const REGIONS = S('regions', 'Ring and quadrant yield', 'the dies carry no bins');
const INFO = S('wafer-info', 'Wafer info', 'the wafers record no fields');
const CHARTS = S('charts', 'Charts', 'no chart is chosen');
const FINDINGS = S('findings', 'Findings', 'nothing was found');

/** Every section of a report, in the report's own order (the order a report has when none is chosen). */
export const REPORT_SECTIONS: Readonly<Record<ReportScope, readonly ReportSectionInfo[]>> = {
  wafer: [SUMMARY, HIGHLIGHTS, S('wafer-map', 'Wafer map', 'the dies carry no bins'), BINS, TESTS, FUNCTIONAL, CAPABILITY, REGIONS, INFO, CHARTS, FINDINGS],
  lot: [
    SUMMARY, HIGHLIGHTS, S('wafer-yield', 'Per-wafer yield', 'no wafer has a yield'), S('gallery', 'Wafer maps', 'the dies carry no bins'),
    BINS, TESTS, FUNCTIONAL, CAPABILITY, REGIONS, S('group-comparison', 'Group comparison', 'no wafer field divides the lot'),
    INFO, CHARTS, FINDINGS, S('findings-by-wafer', 'Findings by wafer', 'no wafer has findings of its own'),
  ],
};

/** An Insights chart a report can include, by the id its card carries. */
export interface ReportChartInfo {
  id: string;
  title: string;
  /** The Insights tab that draws it. */
  tab: CatalogueTab;
}

/** The built-in Insights charts a report can include, in Insights' order: the catalogue's charts on the Overview, Distributions and Correlation tabs. */
export const REPORT_CHARTS: readonly ReportChartInfo[] = (['overview', 'distributions', 'correlation'] as const).flatMap((tab) =>
  CHART_CATALOGUE.flatMap((e) => {
    if (e.kind !== 'chart' || e.tab !== tab) return [];
    const id = e.cards?.[0] ?? (e.card ? cardKindId(e.card) : undefined);
    return id ? [{ id, title: e.title, tab }] : [];
  }));

/** Each section of the report, and whether this report (built with every section) has it. */
export function reportSectionsOf(report: ReportDocument, scope: ReportScope): Array<ReportSectionInfo & { available: boolean }> {
  const has = new Set(report.parts.flatMap((p) => p.sections.map((s) => s.id)));
  // Charts are the host's choice, not the data's: always offered.
  return REPORT_SECTIONS[scope].map((info) => ({ ...info, available: info.id === 'charts' || has.has(info.id) }));
}
