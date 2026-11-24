// The sections of a report and the Insights charts each one holds: one table, read by the report builders (a section's
// charts follow its tables), by a host's choice of contents (charts listed under their section) and by a chart card's
// Add to report. Small and data only, so the builders can read it without the chart catalogue.

import type { ReportSectionId } from './reportBlocks.js';
import type { OverviewGroup } from './overview.js';

export type ReportScope = 'wafer' | 'lot';

export interface ReportSectionInfo {
  id: ReportSectionId;
  /** Its name in a list of contents, and the heading of its charts in a report. */
  label: string;
  /** Why a report of this data has none of it: said beside it, greyed, in a list of contents. */
  empty: string;
  /**
   * The Insights Overview group it belongs to (Yield, Bins, Tests, Where, Why), as the Overview places what it shows; none
   * for the sections every presentation shares (at a glance, Worth a look) and the details at the end.
   */
  group?: OverviewGroup;
  /** A presentation's only: the printed Summary report leaves it out unless it is asked for by name. */
  presentation?: true;
}

const S = (id: ReportSectionId, label: string, empty: string, group?: OverviewGroup): ReportSectionInfo => ({ id, label, empty, ...(group ? { group } : {}) });
/** A section only a presentation has (its slides: an item each, the Overview's tables). */
const P = (info: ReportSectionInfo): ReportSectionInfo => ({ ...info, presentation: true });
const SUMMARY = S('summary', 'The lot at a glance', 'nothing to summarise');
const WAFER_SUMMARY = S('summary', 'The wafer at a glance', 'nothing to summarise');
const HIGHLIGHTS = S('highlights', 'Worth a look', 'the data was not analysed');
const ITEMS = P(S('items', 'Worth a look, item by item', 'nothing is worth a look'));
const BINS = S('bins', 'Bin breakdown', 'the dies carry no bins', 'bins');
const BINS_BY_TEST = P(S('bins-by-test', 'Tests behind each bin', 'no failing die fails a judged test', 'bins'));
const TESTS = S('test-values', 'Test values', 'no parametric test has values', 'tests');
const VALUE_MAPS = S('value-maps', 'Test value maps', 'no parametric test has values', 'tests');
const FUNCTIONAL = S('functional-tests', 'Functional tests', 'no functional tests', 'tests');
const CAPABILITY = S('capability', 'Process capability', 'no parametric test has values', 'tests');
const CORRELATION = S('correlation', 'Test correlation', 'charts only', 'tests');
const REGIONS = S('regions', 'Ring and quadrant yield', 'the dies carry no bins', 'where');
const SITES = P(S('sites', 'Test sites', 'one test site', 'where'));
const COMPARED = P(S('compared', 'What was compared', 'the data was not analysed'));
const MY_PLOTS = S('my-plots', 'My charts', 'charts only');
const INFO = S('wafer-info', 'Wafer info', 'the wafers record no fields');
const FINDINGS = S('findings', 'Findings', 'nothing was found');

/**
 * Every section of a report, in the report's own order (the order a report has when none is chosen): the lot at a glance
 * and Worth a look; then the Overview's groups, Yield, Bins, Tests, Where and Why, in its order; then the details.
 */
export const REPORT_SECTIONS: Readonly<Record<ReportScope, readonly ReportSectionInfo[]>> = {
  wafer: [
    WAFER_SUMMARY, HIGHLIGHTS, ITEMS,
    S('wafer-map', 'Wafer map', 'the dies carry no bins', 'yield'),
    BINS, BINS_BY_TEST,
    TESTS, VALUE_MAPS, FUNCTIONAL, CAPABILITY, CORRELATION,
    REGIONS, SITES,
    COMPARED, MY_PLOTS, INFO, FINDINGS,
  ],
  lot: [
    SUMMARY, HIGHLIGHTS, ITEMS,
    S('wafer-yield', 'Per-wafer yield', 'no wafer has a yield', 'yield'), S('gallery', 'Wafer maps', 'the dies carry no bins', 'yield'),
    BINS, BINS_BY_TEST,
    TESTS, VALUE_MAPS, FUNCTIONAL, CAPABILITY, CORRELATION,
    REGIONS, SITES,
    P(S('divides', 'What divides yield', 'no wafer field can be compared', 'why')), S('group-comparison', 'Group comparison', 'no wafer field divides the lot', 'why'),
    COMPARED, MY_PLOTS, INFO, FINDINGS, S('findings-by-wafer', 'Findings by wafer', 'no wafer has findings of its own'),
  ],
};

/**
 * The charts each Insights Overview group shows (as its section draws them), for the ready-made presentation of that group.
 * Charts the Overview shows only when the data has them (Reticle cell yield, Yield by site, Re-probed dies) are left out: a
 * ready-made presentation never lists as "not included" a chart its data cannot draw. tests/presentationPresets.test.mjs
 * holds this to the Overview.
 */
export const OVERVIEW_CHARTS: Readonly<Record<ReportScope, Readonly<Record<OverviewGroup, readonly string[]>>>> = {
  lot: {
    yield: ['card-yield', 'card-bins-by-wafer'], bins: ['card-bin-pareto'], tests: ['card-pass-rate'],
    where: ['card-ring-wafer', 'card-ring-yield', 'card-quadrant-wafer', 'card-quadrant-yield'], why: [],
  },
  wafer: { yield: [], bins: ['card-bin-pareto'], tests: ['card-pass-rate'], where: ['card-ring-yield', 'card-quadrant-yield'], why: [] },
};

/** A section's Overview group, when it has one. */
export const sectionGroup = (id: ReportSectionId, scope: ReportScope): OverviewGroup | undefined =>
  REPORT_SECTIONS[scope].find((s) => s.id === id)?.group;

/** Sections that hold only charts: offered whatever the data, as the charts are the host's choice. */
export const CHART_ONLY_SECTIONS: ReadonlySet<ReportSectionId> = new Set(['correlation', 'my-plots']);

/**
 * The catalogue's id for a card on screen: its own, except the pass-rate cards, one per judgement (`card-pass-rate-spec`,
 * `-testFlag`, `-functional`), which the catalogue lists once as `card-pass-rate`.
 */
export const catalogueCardId = (cardId: string): string => (cardId.startsWith('card-pass-rate-') ? 'card-pass-rate' : cardId);

/** The section each built-in Insights chart belongs to, by the catalogue's id for it. */
const CHART_SECTIONS: Readonly<Record<string, ReportSectionId>> = {
  // As the Overview places them: Bins by wafer in Yield; Yield by site and Re-probed dies in Where.
  'card-yield': 'wafer-yield', 'card-bins-by-wafer': 'wafer-yield', 'card-site': 'sites', 'card-reprobed': 'sites',
  'card-bin-pareto': 'bins',
  'card-pass-rate': 'test-values', 'card-tests-wafer': 'test-values', 'card-box': 'test-values', 'card-box-site': 'sites',
  'card-probability': 'test-values', 'card-histogram': 'test-values', 'card-trend': 'test-values',
  'card-ring-yield': 'regions', 'card-ring-wafer': 'regions', 'card-quadrant-yield': 'regions', 'card-quadrant-wafer': 'regions',
  'card-reticle-yield': 'regions',
  'card-capability': 'capability',
  'card-scatter': 'correlation', 'card-correlation': 'correlation',
};

/**
 * The charts that show one test at a time (the test Insights' Distributions opens on, or the one picked there): a
 * presentation draws one of each per test it is about. A presentation's fact, kept here beside the sections and not in the
 * chart catalogue, which the report builders (in the root entry) do not load; tests/reportContents.test.mjs holds both
 * tables to the catalogue.
 */
export const ONE_TEST_CHARTS: ReadonlySet<string> = new Set(['card-histogram', 'card-box', 'card-box-site', 'card-probability', 'card-trend']);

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
