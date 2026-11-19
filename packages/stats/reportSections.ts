// The sections of a report and the Insights charts each one holds: one table, read by the report builders (a section's
// charts follow its tables), by a host's choice of contents (charts listed under their section) and by a chart card's
// Add to report. Small and data only, so the builders can read it without the chart catalogue.

import type { ReportSectionId } from './reportBlocks.js';

export type ReportScope = 'wafer' | 'lot';

export interface ReportSectionInfo {
  id: ReportSectionId;
  /** Its name in a list of contents, and the heading of its charts in a report. */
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
const CORRELATION = S('correlation', 'Test correlation', 'charts only');
const MY_PLOTS = S('my-plots', 'My plots', 'charts only');
const INFO = S('wafer-info', 'Wafer info', 'the wafers record no fields');
const FINDINGS = S('findings', 'Findings', 'nothing was found');

/** Every section of a report, in the report's own order (the order a report has when none is chosen). */
export const REPORT_SECTIONS: Readonly<Record<ReportScope, readonly ReportSectionInfo[]>> = {
  wafer: [SUMMARY, HIGHLIGHTS, S('wafer-map', 'Wafer map', 'the dies carry no bins'), BINS, TESTS, FUNCTIONAL, CAPABILITY, REGIONS, CORRELATION, MY_PLOTS, INFO, FINDINGS],
  lot: [
    SUMMARY, HIGHLIGHTS, S('wafer-yield', 'Per-wafer yield', 'no wafer has a yield'), S('gallery', 'Wafer maps', 'the dies carry no bins'),
    BINS, TESTS, FUNCTIONAL, CAPABILITY, REGIONS, S('group-comparison', 'Group comparison', 'no wafer field divides the lot'),
    CORRELATION, MY_PLOTS, INFO, FINDINGS, S('findings-by-wafer', 'Findings by wafer', 'no wafer has findings of its own'),
  ],
};

/** Sections that hold only charts: offered whatever the data, as the charts are the host's choice. */
export const CHART_ONLY_SECTIONS: ReadonlySet<ReportSectionId> = new Set(['correlation', 'my-plots']);

/**
 * The catalogue's id for a card on screen: its own, except the pass-rate cards, one per judgement (`card-pass-rate-spec`,
 * `-testFlag`, `-functional`), which the catalogue lists once as `card-pass-rate`.
 */
export const catalogueCardId = (cardId: string): string => (cardId.startsWith('card-pass-rate-') ? 'card-pass-rate' : cardId);

/** The section each built-in Insights chart belongs to, by the catalogue's id for it. */
const CHART_SECTIONS: Readonly<Record<string, ReportSectionId>> = {
  'card-yield': 'wafer-yield', 'card-site': 'wafer-yield', 'card-reprobed': 'wafer-yield',
  'card-bin-pareto': 'bins', 'card-bins-by-wafer': 'bins',
  'card-pass-rate': 'test-values', 'card-tests-wafer': 'test-values', 'card-box': 'test-values', 'card-box-site': 'test-values',
  'card-probability': 'test-values', 'card-histogram': 'test-values', 'card-trend': 'test-values',
  'card-ring-yield': 'regions', 'card-ring-wafer': 'regions', 'card-quadrant-yield': 'regions', 'card-quadrant-wafer': 'regions',
  'card-reticle-yield': 'regions',
  'card-capability': 'capability',
  'card-scatter': 'correlation', 'card-correlation': 'correlation',
};

/** @internal Every chart the table places, for the test that holds it to the catalogue. */
export const CHART_SECTION_IDS: readonly string[] = Object.keys(CHART_SECTIONS);

/**
 * The section a chart belongs to in a report of this kind. A wafer report has no per-wafer yield section, so its yield
 * charts are the summary's; a chart the table does not place (a user's own plot) is under My plots.
 */
export function chartSection(cardId: string, scope: ReportScope): ReportSectionId {
  const section = CHART_SECTIONS[catalogueCardId(cardId)] ?? 'my-plots';
  return section === 'wafer-yield' && scope === 'wafer' ? 'summary' : section;
}

/** A section's name, as a list of contents and a report's charts heading give it. */
export const sectionLabel = (id: ReportSectionId, scope: ReportScope): string =>
  REPORT_SECTIONS[scope].find((s) => s.id === id)?.label ?? id;
