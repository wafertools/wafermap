import type { Die } from '../core/dies.js';
import type { Wafer } from '../core/wafer.js';
import { waferDisplayLabel } from '../core/waferLabel.js';
import type { WaferMetadata } from '../core/metadata.js';
import { binPassSets, binPassSetsByWafer, mergeBinDefs, resolveBinColors, resolveBinColorsByWafer, type BinColors, type BinPassGroup } from '../renderer/binColors.js';
import { commonPassBins, itemPassBins, passBinsLabel } from '../core/passBins.js';
import { itemRingCount } from '../core/ringCount.js';
import { stackBinsAreData } from '../core/aggregates.js';
import { defaultBinMode, isParametricTest, isBuiltMap, type BinDef, type TestDef, type YieldSummary, type WaferMapResult } from '../renderer/buildWaferMap.js';
import { buildRingRegions, buildQuadrantRegions, buildRegionYieldData } from './regions.js';
import type { StatsFinding, StatsSummary, LotStatsSummary, AnalyzeWaferMapOptions } from './types.js';
import { openHtmlReport } from './renderFindingsReport.js';
import { analyzeWaferLot } from './analyzeWaferLot.js';
import { computeFunctionalYield, analyzeWaferMap } from './analyzeWaferMap.js';
import { mergeTestDefs } from './mergeTestDefs.js';
import { attributeLabel, buildFacetTable, facetValueOf, FACET_NONE_VALUE, type FacetCuration, type FacetItem } from './facets.js';
import { visibleFindings } from './filterFindings.js';
import { buildYieldDataCombined } from './yield.js';
import { describeWaferPopulation, populationLabel } from './population.js';
import { buildTestPassRateData, hasJudgeableTests , poolFunctionalYield } from './testPassRate.js';
import { buildCapabilityData, pooledTestStatsSteps, type CapabilityItem } from './capability.js';
import { buildSynthesis, groupsDiffer, type Synthesis, type SynthesisTarget } from './synthesis.js';
import { worthItems } from './worthItems.js';
import { comparableGrouping } from './groupEffects.js';
import { binsByTestSection, comparedSection, dividesSection, finishSections, itemsSections, sitesSection, synthesisForGroups, type GroupSentenceInputs, type ReportItemsOptions } from './presentationSections.js';
import type { OverviewGroup } from './overview.js';
import { binBreakdownRows, binBreakdownTitle, binCountsFrom, pooledBinCounts, totalOf } from './binRows.js';
import { SEVERITY_MARK, shortfallLegend } from './presentation.js';
import { regionYieldRows, waferYieldRows } from './yieldRows.js';
import { describeValues } from './math.js';
import { fmt } from '../renderer/fmt.js';
import { isYieldEligibleDie, getDieKey, isPositionedDie, diePassStatus } from '../core/dies.js';
import { excludedCounts, testValue } from '../core/dieTable.js';
import { limitSetName } from '../renderer/valueFilter.js';
import { findingAnchor, buildMetadataRows, renderReportHtml } from './reportHtml.js';
import type { ReportBlock, ReportChart, ReportCell, ReportDocument, ReportMetric, ReportPart, ReportPlot, ReportSection, ReportSectionId, ReportSwatch } from './reportBlocks.js';
import { compareTestsByGroup } from './groupCompare.js';
import { ONE_TEST_CHARTS, REPORT_SECTIONS, chartSection, sectionGroup, sectionLabel, type ReportScope } from './reportSections.js';
import { binStackMaps, everyWaferValueMaps, failStackMap, mapOrder, presentationTests, stackedValueMap, valueMapSections, type ReportMapOptions, type ReportValueMapOptions } from './reportMaps.js';
import { drain, listInWords } from '../core/utils.js';

export interface SummaryReportParams {
  wafer:        Wafer;
  dies:         Die[];
  yieldSummary: YieldSummary;
  dataCoverage: { filledDies: number; totalDies: number; edgeExcludedDies: number; ratio: number };
  hbinDefs?:    BinDef[];
  sbinDefs?:    BinDef[];
  testDefs?:    TestDef[];
  statsSummary?: StatsSummary;
  /** The map's own pass bins (`WaferMapResult.passBins`): required, there is no default to judge by instead. */
  passBins:     number[];
  /** The map's own ring count (`WaferMapResult.ringCount`): required, there is no default. */
  ringCount:    number;
  /** @internal The map's own bin colours, so a bar here is the colour of that bin on the map. Resolved with the default palette when omitted. */
  binColors?:   BinColors;
  /** @internal Shown inside the app: a click on a finding's row selects it on the map (see `LIVE_FINDINGS_SCRIPT`). */
  live?:        boolean;
  /** @internal The built map these pieces came from, so a writer that shows pictures can draw it. */
  source?:      WaferMapResult;
  /** @internal The Insights charts to include, by card id, in this order. */
  charts?:      readonly string[];
  /** @internal The sections to include, in this order; all, in the report's order, when absent. */
  sections?:    readonly ReportSectionId[];
}

function pct(n: number, d: number): string {
  return d === 0 ? '—' : `${((n / d) * 100).toFixed(1)}%`;
}

function titleFromMeta(meta?: Record<string, unknown>): string {
  if (!meta) return '';
  const lot   = meta['lot']   ?? meta['lotId'];
  const wafer = meta['wafer'] ?? meta['waferId'];
  const parts = [lot, wafer].filter(Boolean).map(String);
  return parts.length ? ` — ${parts.join(' · ')}` : '';
}

/** A section, or nothing when it has no blocks to show. */
type MaybeSection = ReportSection | undefined;
const present = (sections: Array<MaybeSection | MaybeSection[]>): ReportSection[] =>
  sections.flat().filter((s): s is ReportSection => s !== undefined);

/**
 * The sections asked for, in the order asked; none asked for, every section but a presentation's own (the printed Summary
 * report's contents). A section that splits (hard and soft bins) keeps its parts together, in their own order. The text of
 * Worth a look points to the Findings table only when the report holds it.
 */
const chosen = (sections: ReportSection[], ids: readonly ReportSectionId[] | undefined, scope: ReportScope): ReportSection[] => {
  const own = new Set(REPORT_SECTIONS[scope].filter((x) => x.presentation).map((x) => x.id));
  const picked = ids ? [...new Set(ids)].flatMap((id) => sections.filter((s) => s.id === id)) : sections.filter((s) => !own.has(s.id));
  if (picked.some((s) => s.id === 'findings')) return picked;
  return picked.map((s) => ({ ...s, blocks: s.blocks.map((b) => (b.kind === 'synthesis' ? { ...b, findingsListed: false } : b)) }));
};

// ── Section builders ──────────────────────────────────────────────────────────


/**
 * One bin breakdown table, for a wafer or (with `passing` from every wafer's own pass bins) a lot: the
 * same rows the Summary panel draws as bars, in its order, with the map's colour behind each share.
 */
function binTable(
  counts: ReadonlyMap<number, number>,
  binDefs: BinDef[] | undefined,
  mode: 'hard' | 'soft',
  passing: ReadonlySet<number>,
  colors: ReadonlyMap<number, string> | undefined,
): MaybeSection {
  if (!counts.size) return undefined;
  const rows = binBreakdownRows(counts, binDefs, passing).map((r): ReportCell[] => {
    // Pass bins are written in grey so the fail bins, which are the point, carry the weight.
    const muted = r.passing;
    const cell = (text: string): ReportCell => (muted ? { text, muted } : text);
    return [cell(String(r.bin)), cell(r.name ?? '—'), cell(String(r.count)), { text: `${r.percent.toFixed(1)}%`, muted, bar: { percent: r.percent, color: colors?.get(r.bin) } }];
  });
  // On a slide, in the table's order (pass bins first, then fail bins by count): the bins left out are the smallest.
  return { id: 'bins', title: binBreakdownTitle(mode, totalOf(counts)), blocks: [{ kind: 'table', headers: ['Bin', 'Name', 'Dies', 'Share'], rows, slide: { noun: 'bins', describe: 3 } }] };
}

/** Both bin types when the data has both, as the panel's Hard / Soft selector offers. */
function binSection(
  dies: Die[],
  hbinDefs: BinDef[] | undefined,
  sbinDefs: BinDef[] | undefined,
  /** Precomputed `StatsSummary.stats.{hard,soft}BinCounts`, used directly instead of re-walking `dies` when supplied. */
  precomputed: { hard?: Record<number, number>; soft?: Record<number, number> },
  passBins: number[],
  colors: BinColors,
): MaybeSection[] {
  const passing = binPassSets(dies, passBins);
  return (['hard', 'soft'] as const).map((mode) => binTable(
    binCountsFrom(dies, mode, mode === 'hard' ? precomputed.hard : precomputed.soft),
    mode === 'hard' ? hbinDefs : sbinDefs, mode, passing[mode], colors[mode],
  ));
}

function regionYieldSection(
  title: string,
  regions: Array<{ label: string; dieKeys: string[] }>,
  dies: Die[],
  passBins: readonly number[],
): MaybeSection {
  const passSet  = new Set(passBins);
  const dieByKey = new Map(dies.map(d => [getDieKey(d), d]));
  const hasBins  = dies.some(d => d.hbin != null || d.sbin != null);
  if (!hasBins || !regions.length) return undefined;

  const tallies: Array<{ label: string; pass: number; total: number }> = [];
  for (const region of regions) {
    let pass = 0, total = 0;
    for (const key of region.dieKeys) {
      const d = dieByKey.get(key);
      if (!d || !isYieldEligibleDie(d)) continue;
      const verdict = diePassStatus(d, passSet);
      if (verdict === undefined) continue;
      total++;
      if (verdict) pass++;
    }
    if (!total) continue;
    tallies.push({ label: region.label, pass, total });
  }
  if (!tallies.length) return undefined;
  // The regions partition the wafer, so each is read against the wafer's own yield.
  const { rows: read } = regionYieldRows(tallies.map((r) => ({
    key: r.label, label: r.label, n: r.total, passDies: r.pass, yieldPercent: (r.pass / r.total) * 100,
  })));
  const rows: ReportCell[][] = read.map((r) => [
    r.label, String(r.passDies), String(r.n), { text: pct(r.passDies, r.n), bar: { percent: r.yieldPercent } }, { delta: r.delta },
  ]);
  return { id: 'regions', title, blocks: [
    { kind: 'table', headers: ['Region', 'Pass', 'Total', 'Yield', 'vs wafer'], rows },
    { kind: 'text', style: 'legend', text: shortfallLegend('the wafer') },
  ] };
}

/** What a Test Values row shows. The optional fields are absent where they cannot be had (a lot has no pooled quartiles). */
interface TestRowStats {
  testNumber: number;
  count: number;
  min: number;
  mean: number;
  max: number;
  q1?: number;
  median?: number;
  q3?: number;
  stddev?: number;
}

type SpecYieldRow = { testNumber: number; yieldPercent: number | null };

/** One test's statistics from the dies: the same `describeValues` the Summary panel's table uses. */
function describeTestFromDies(active: Die[], testNumber: number): TestRowStats | undefined {
  const values = new Float64Array(active.length);
  let n = 0;
  for (const d of active) {
    const v = testValue(d, testNumber);
    if (v !== undefined && Number.isFinite(v)) values[n++] = v;
  }
  if (n === 0) return undefined;
  const { count, min, mean, max, q1, median, q3, stddev } = describeValues(values.subarray(0, n));
  return { testNumber, count, min, mean, max, q1, median, q3, stddev };
}

/**
 * The Test Values table, with the columns of the Summary panel's full table that the data supports:
 * N, min, quartiles and median, mean, max, σ, and the share of dies inside the test's limits. A column
 * appears only when every row has it, so a table is never half-filled. Functional tests are not here
 * (every column is a parametric statistic) and have their own table.
 */
function testSection(
  dies: Die[],
  testDefs: TestDef[],
  /** Precomputed `StatsSummary.stats.perTestStats` (or its lot pooling); a test it lacks is described from `dies`. */
  precomputed?: readonly TestRowStats[],
  /** `StatsSummary.stats.testSpecYield`: the share of dies inside each test's limits. */
  specYield?: readonly SpecYieldRow[],
  /** Said under the table when the lot's statistics are pooled, so the missing columns are explained. */
  note?: string,
  /** The section's `id`, for the synthesis to link a test to. */
  anchorId?: string,
): MaybeSection {
  if (!testDefs.length) return undefined;
  const active = dies.filter(d => isYieldEligibleDie(d));
  const known = new Map((precomputed ?? []).map(s => [s.testNumber, s]));
  const yields = new Map((specYield ?? []).map(y => [y.testNumber, y.yieldPercent]));

  const rows: Array<{ name: string; unit?: string; stats: TestRowStats; limitYield?: number | null }> = [];
  for (const def of testDefs.filter(isParametricTest)) {
    const stats = known.get(def.testNumber) ?? describeTestFromDies(active, def.testNumber);
    if (!stats) continue;
    rows.push({ name: def.name, unit: def.unit || undefined, stats, limitYield: yields.get(def.testNumber) });
  }
  if (!rows.length) return undefined;

  const all = (field: keyof TestRowStats): boolean => rows.every(r => r.stats[field] !== undefined);
  const hasQuartiles = all('q1') && all('median') && all('q3');
  const hasSigma = all('stddev');
  const hasLimitYield = rows.some(r => r.limitYield !== undefined && r.limitYield !== null);
  const value = (v: number | undefined, unit?: string): string => v === undefined ? '—' : fmt(v, unit);

  // Values the value filter took out are stated, never silent.
  const excl = excludedCounts(active);
  const exclNote = excl
    ? `${[...excl.counts.values()].reduce((x, y) => x + y, 0).toLocaleString('en-GB')} values outside the ${limitSetName(excl.by)} are excluded (not in N): `
      + [...excl.counts].map(([tn, c]) => `${testDefs.find(d => d.testNumber === tn)?.name ?? `test ${tn}`} ${c.toLocaleString('en-GB')}`).join(', ') + '. '
    : '';

  const headers = ['Test', 'N', 'Min', ...(hasQuartiles ? ['Q1', 'Median'] : []), 'Mean', ...(hasQuartiles ? ['Q3'] : []), 'Max',
    ...(hasSigma ? ['StdDev'] : []), ...(hasLimitYield ? ['Limit yield'] : [])];
  const body: ReportCell[][] = rows.map(({ name, unit, stats: s, limitYield }) => [
    name,
    { text: String(s.count), numeric: true },
    value(s.min, unit),
    ...(hasQuartiles ? [value(s.q1, unit), value(s.median, unit)] : []),
    value(s.mean, unit),
    ...(hasQuartiles ? [value(s.q3, unit)] : []),
    value(s.max, unit),
    ...(hasSigma ? [value(s.stddev, unit)] : []),
    ...(hasLimitYield ? [limitYield === undefined || limitYield === null ? '—' : `${limitYield.toFixed(1)}%`] : []),
  ]);
  const legend = `${hasSigma ? 'StdDev is the sample standard deviation (n−1). ' : ''}${exclNote}${note ?? ''}`;
  // On a slide: the lowest limit yield first, and the columns a reader acts on (not N, which is the dies tested, nor the quartiles).
  const keep = ['Test', 'Min', 'Mean', 'Max', 'StdDev', 'Limit yield'].map((h) => headers.indexOf(h)).filter((i) => i >= 0);
  const limitCol = headers.indexOf('Limit yield');
  return { id: 'test-values', title: 'Test values', anchor: anchorId, blocks: [
    { kind: 'table', headers, rows: body, slide: { columns: keep, noun: 'tests', ...(limitCol >= 0 ? { rank: { column: limitCol, worst: 'low' as const }, describe: limitCol } : {}) } },
    ...(legend ? [{ kind: 'text', style: 'legend', text: legend } as const] : []),
  ] };
}

/**
 * "Functional Tests" table — pass/fail counts and pass rate for every
 * functional (`testType: 'F'`) test. `precomputed` accepts
 * `StatsSummary.stats.functionalYield` (or a lot-pooled equivalent); without
 * it the rows come from `computeFunctionalYield` over `dies`.
 */
function functionalSection(
  dies: Die[],
  testDefs: TestDef[],
  precomputed?: NonNullable<StatsSummary['stats']['functionalYield']>,
  /** The section's `id`, for the synthesis to link a test to. */
  anchorId?: string,
): MaybeSection {
  const data = precomputed ?? computeFunctionalYield(dies, testDefs);
  if (!data?.length) return undefined;
  const rows = data.map(r => [
    r.label,
    String(r.totalDies),
    String(r.passDies),
    String(r.failDies),
    r.passRatePercent !== null ? `${r.passRatePercent.toFixed(1)}%` : '—',
  ]);
  return { id: 'functional-tests', title: 'Functional tests', anchor: anchorId, blocks: [{ kind: 'table', headers: ['Test', 'N', 'Pass', 'Fail', 'Pass Rate'], slide: { columns: [0, 3, 4], rank: { column: 4, worst: 'low' }, noun: 'functional tests', describe: 4 }, rows }] };
}

/** Cp/Cpk/Pp/Ppk for every parametric test with recorded values — tests
 *  without both spec limits still get a row (spec/index columns show "—")
 *  since `buildCapabilityData` no longer excludes them. Empty string
 *  (section omitted, matching every other section's convention) only when
 *  there are no parametric tests with data at all. */
function capabilitySection(items: Array<{ dies?: Die[] }>, testDefs: TestDef[], presentation = false): MaybeSection {
  const all = buildCapabilityData(items, testDefs);
  if (!all.length) return undefined;
  // On a slide, a test without limits has no index to show: counted under the table, not given a row of dashes.
  const data = presentation ? all.filter((d) => d.hasSpec) : all;
  const unlimited = all.length - data.length;
  const untold: ReportBlock[] = unlimited ? [{ kind: 'text', style: 'note', text: `${unlimited} test${unlimited === 1 ? '' : 's'} with no limits ${unlimited === 1 ? 'is' : 'are'} not shown: capability needs both limits.` }] : [];
  if (!data.length) return { id: 'capability', title: 'Process capability', blocks: untold };
  const fmtIndex = (v: number | null) => v === null ? '—' : v.toFixed(2);
  const rows = data.map(d => [
    d.label,
    d.hasSpec
      ? (d.limitBasis === 'spec' ? `LSL ${fmt(d.lsl!, d.unit)} – USL ${fmt(d.usl!, d.unit)}` : `Lo limit ${fmt(d.lsl!, d.unit)} – Hi limit ${fmt(d.usl!, d.unit)}`)
      : '—',
    fmt(d.mean, d.unit),
    fmtIndex(d.cp), fmtIndex(d.cpk), fmtIndex(d.pp), fmtIndex(d.ppk),
  ]);
  return { id: 'capability', title: 'Process capability', blocks: [{ kind: 'table', headers: ['Test', 'Limits', 'Mean', 'Cp', 'Cpk', 'Pp', 'Ppk'], rows,
    slide: { columns: [0, 1, 2, 4, 6], rank: { column: 6, worst: 'low' }, noun: 'tests', describe: 6 } }, ...untold] };
}

/** The summary's findings, in the one table whose rows the synthesis links to. */
function findingsSection(allFindings: StatsFinding[], totalWafers?: number, scope = '', live = false): MaybeSection {
  // Absorbed restatements dropped, matching the Summary panel and the findings
  // report. Without this a wafer with 8 merged hard/soft twins printed 16 rows —
  // each merged row immediately followed by the bare row it had just absorbed.
  const findings = visibleFindings(allFindings);
  if (!findings.length) return undefined;
  return { id: 'findings', title: 'Findings', blocks: [{ kind: 'findings', findings, totalWafers, scope, live }] };
}

/** The bins a map is drawn by: the ones asked for when the dies carry them; else the map's own default (`defaultBinMode`). */
const mapMode = (dies: readonly Die[], asked?: 'hard' | 'soft'): 'hardBin' | 'softBin' => {
  if (asked === 'soft' && dies.some((d) => d.sbin != null)) return 'softBin';
  if (asked === 'hard' && dies.some((d) => d.hbin != null)) return 'hardBin';
  return defaultBinMode([dies]);
};

/** The tests a report shows, given the ones chosen: all of them when none are. */
const shownTests = (testDefs: TestDef[], chosen: readonly number[] | undefined): TestDef[] =>
  chosen?.length ? testDefs.filter((d) => chosen.includes(d.testNumber)) : testDefs;

/** The chosen tests that a one-test chart can show: the parametric ones, in the order chosen. */
/** For charts of the whole load (several groups): the chosen parametric tests; none chosen, Insights' own test. */
const chartTests = (testDefs: readonly TestDef[], chosen: readonly number[] | undefined): number[] | undefined =>
  chosen?.filter((n) => isParametricTest(testDefs.find((d) => d.testNumber === n)));

/** A bin map's legend: every bin it shows, in the bin table's order, in the map's colours. */
function binLegend(
  counts: ReadonlyMap<number, number>, binDefs: BinDef[] | undefined, passing: ReadonlySet<number>, colors: ReadonlyMap<number, string> | undefined,
): ReportSwatch[] {
  return binBreakdownRows(counts, binDefs, passing).flatMap((r) => {
    const color = colors?.get(r.bin);
    return color ? [{ color, label: `${r.bin}${r.name ? ` ${r.name}` : ''}${r.passing ? ' (pass)' : ''}` }] : [];
  });
}

/** One wafer's bin map legend: its bins in its colours, judged by its own pass bins. */
function waferMapLegend(
  dies: Die[], mode: 'hardBin' | 'softBin', binDefs: BinDef[] | undefined, statsSummary: StatsSummary | undefined, passBins: number[], colors: BinColors,
): ReportSwatch[] {
  const key = mode === 'hardBin' ? 'hard' : 'soft';
  const counts = binCountsFrom(dies, key, key === 'hard' ? statsSummary?.stats.hardBinCounts : statsSummary?.stats.softBinCounts);
  return binLegend(counts, binDefs, binPassSets(dies, passBins)[key], colors[key]);
}

/**
 * The chosen Insights charts, each under the section it belongs to (`chartSection`): after that section's tables, as a part
 * of the section with its id (so it is in when the section is, and moves with it), or as a section of its own where the
 * section has no tables (Test correlation, My plots), at its place in the report's order. Charts keep the order chosen.
 */
function withCharts(
  sections: ReportSection[], ids: readonly string[] | undefined, scope: ReportScope,
  /** The report's chosen tests: a chart that shows one test is drawn once for each. */
  tests?: readonly number[],
): ReportSection[] {
  if (!ids?.length) return sections;
  const order = REPORT_SECTIONS[scope].map((x) => x.id);
  const groups = new Map<ReportSectionId, string[]>();
  for (const id of new Set(ids)) {
    const section = chartSection(id, scope);
    (groups.get(section) ?? groups.set(section, []).get(section)!).push(id);
  }
  const out = [...sections];
  for (const id of order) {
    const charts = groups.get(id);
    if (!charts) continue;
    const own = out.some((x) => x.id === id);
    const section: ReportSection = {
      id, title: own ? `${sectionLabel(id, scope)}: charts` : sectionLabel(id, scope),
      blocks: [{ kind: 'charts', charts: charts.flatMap((cardId): ReportChart[] => (tests?.length && ONE_TEST_CHARTS.has(cardId)
        ? tests.map((test) => ({ kind: 'chart', cardId, test }))
        : [{ kind: 'chart', cardId }])) }],
    };
    // After the section's own parts; else after the last section the report's order puts before it.
    let at = -1;
    out.forEach((x, i) => { if (own ? x.id === id : order.indexOf(x.id) < order.indexOf(id)) at = i; });
    out.splice(at + 1, 0, section);
  }
  return out;
}

/** The fields a title page names, in this order, when the wafers record them. */
const TITLE_FIELDS = ['lot', 'waferId', 'product', 'testProgram', 'temperature', 'testDate'] as const;

/**
 * What a report is about, for a title page: each title field the wafers record, with every value it takes
 * when there are a few, and the wafer count of a lot instead of its wafer ids.
 */
function titleFacts(items: FacetItem[], attributes?: Record<string, FacetCuration>): ReportMetric[] {
  const fields = new Map(buildFacetTable(items, { facetableOnly: false, ...(attributes ? { curation: attributes } : {}) }).map((f) => [f.key, f]));
  const out: ReportMetric[] = [];
  for (const key of TITLE_FIELDS) {
    const field = fields.get(key);
    if (!field?.values.length) continue;
    if (key === 'waferId' && items.length > 1) continue;
    const values = field.values.map((v) => v.value);
    out.push({ label: attributeLabel(key, attributes), value: values.length <= 3 ? values.join(', ') : `${values.length} values` });
  }
  if (items.length > 1) out.push({ label: 'Wafers', value: String(items.length) });
  return out;
}

/** The wafer fields of a wafer or a lot, as the Summary panel lists them. */
function waferInfoSection(items: FacetItem[]): MaybeSection {
  const entries = buildMetadataRows(items);
  return entries.length ? { id: 'wafer-info', title: 'Wafer information', blocks: [{ kind: 'definitions', entries }] } : undefined;
}

/** Section ids a test can be linked to, scoped like the finding anchors. */
const testsAnchor = (scope: string): string => `report-tests-${scope}`;
const functionalAnchor = (scope: string): string => `report-functional-${scope}`;

/**
 * The synthesis, linked to its evidence on the same page: a finding to its row in the table
 * `findingsSection` anchors, a test to the Test Values or Functional Tests section it is in.
 */
function synthesisSection(
  summary: StatsSummary | LotStatsSummary, synthesis: Synthesis, scope: string,
  /** Each test's section, for the tests whose section is on the page. */
  testSections: ReadonlyMap<number, string>,
): ReportSection {
  const anchorIds = new Set(visibleFindings(summary.findings).map((f) => f.id));
  const anchorFor = (t: SynthesisTarget): string | undefined => t.kind === 'finding'
    ? (anchorIds.has(t.id) ? findingAnchor(t.id, scope) : undefined)
    : t.kind === 'test' ? testSections.get(t.testNumber) : undefined;
  return { id: 'highlights', title: 'Worth a look', className: 'synthesis', blocks: [{ kind: 'synthesis', synthesis, anchorFor }] };
}

/** Which section each test is in, given which of the two sections were rendered. */
function testSectionMap(testDefs: readonly TestDef[], scope: string, hasTests: boolean, hasFunctional: boolean): Map<number, string> {
  const out = new Map<number, string>();
  for (const d of testDefs) {
    if (isParametricTest(d) ? hasTests : hasFunctional) out.set(d.testNumber, isParametricTest(d) ? testsAnchor(scope) : functionalAnchor(scope));
  }
  return out;
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Generate a full wafer summary as a standalone HTML string suitable for `openHtmlReport()`. */
export function renderSummaryReportHtml(
  params: SummaryReportParams,
  options: { title?: string } = {},
): string {
  return renderReportHtml(buildWaferReport(params, options), new Date().toLocaleString());
}

/** The wafer summary report as a document of sections, for any writer. */
export function buildWaferReport(
  params: SummaryReportParams,
  options: { title?: string } & ReportLayout = {},
): ReportDocument {
  const {
    wafer, dies, yieldSummary, dataCoverage,
    hbinDefs, sbinDefs, testDefs: allTestDefs = [],
    statsSummary,
    passBins,
    ringCount } = params;
  // The map's own colours when the caller has them; the default palette otherwise.
  const binColorsFor = params.binColors ?? resolveBinColors(dies, { passBins, hbinDefs, sbinDefs });

  const meta   = wafer.metadata as Record<string, unknown> | undefined;
  const suffix = titleFromMeta(meta);
  const title  = options.title ?? `Wafer Summary${suffix}`;

  // physX/physY are always set alongside x/y by construction.
  const positionedDies = dies.filter(isPositionedDie);
  const ringRegions     = buildRingRegions(positionedDies, wafer, ringCount);
  const quadrantRegions = buildQuadrantRegions(positionedDies, wafer, ringCount);

  // Pass/fail counts and fill coverage included, matching what the LOT report
  // has always shown (Good dies / Bad dies / Edge excluded / Partial). The wafer
  // report carried only Total dies and Yield — a reader could see 91.8% but not
  // how many dies failed, nor how much of the map had data at all, and the two
  // reports disagreed about what a summary is. `yieldSection` below built exactly
  // this grid and was left unreferenced when the slimmer version replaced it.
  //
  // yieldSummary.totalDies, not dataCoverage.totalDies: yield is deliberately
  // non-spatial and already includes coordinate-less dies with bin data, while
  // dataCoverage.totalDies is scoped to positioned dies only — which is the right
  // denominator for "Filled dies" and the wrong one for everything else.
  // A value stack's dies carry one wafer's bins, not the stack's (stackBinsAreData): it has no yield,
  // pass/fail counts, bin breakdown or region yield, only its dies and their values.
  const binsAreData = stackBinsAreData(statsSummary?.stats.isLotStack, statsSummary?.stats.aggregationMethod);
  const summaryMetrics: ReportMetric[] = !binsAreData ? [
    { label: 'Dies', value: String(dies.length) },
    { label: 'Filled dies', value: String(dataCoverage.filledDies), hint: `${pct(dataCoverage.filledDies, dataCoverage.totalDies)} fill` },
  ] : [
    { label: 'Total dies', value: String(yieldSummary.totalDies) },
    { label: 'Filled dies', value: String(dataCoverage.filledDies), hint: `${pct(dataCoverage.filledDies, dataCoverage.totalDies)} fill` },
    { label: 'Pass dies', value: String(yieldSummary.passDies) },
    { label: 'Fail dies', value: String(yieldSummary.failDies) },
    ...(yieldSummary.partialDies > 0 ? [{ label: 'Partial', value: String(yieldSummary.partialDies) }] : []),
    ...(yieldSummary.yieldPercent !== null ? [{ label: `Yield (pass: ${passBinsLabel([passBins])})`, value: `${yieldSummary.yieldPercent.toFixed(1)}%` }] : []),
    ...(yieldSummary.edgeExcludedDies > 0 ? [{ label: 'Edge excluded (outer zone)', value: String(yieldSummary.edgeExcludedDies) }] : []),
  ];

  const testDefs = shownTests(allTestDefs, options.tests);
  const synthesis = statsSummary ? buildSynthesis(statsSummary, { passBins: [...passBins] }) : undefined;
  const mode = mapMode(dies, options.maps?.bins);
  // The tests the presentation is about: chosen, else the ones the analysis points at (one rule with Insights).
  // Only a presentation (maps to draw, charts asked for) needs the tests it is about: the printed report skips the work.
  const valueTests = params.source || params.charts?.length ? presentationTests(allTestDefs, options.tests, synthesis ? worthItems(synthesis) : [], statsSummary?.findings ?? [], [dies]) : [];
  const valueSections = params.source && valueTests.length ? valueMapSections([params.source], [title.replace(/^Wafer Summary — /, '')], valueTests, options.valueMaps ?? {}) : [];
  const tests = testSection(dies, testDefs, statsSummary?.stats.perTestStats, statsSummary?.stats.testSpecYield, undefined, testsAnchor(''));
  const functional = functionalSection(dies, testDefs, statsSummary?.stats.functionalYield, functionalAnchor(''));
  // The panel's order for one wafer: the figures, what is worth a look, bins, tests, then where on the wafer; the
  // wafer's details and every finding last.
  const shownSynthesis = synthesis ? synthesisForGroups(synthesis, options.topics) : undefined;
  const waferDies = [{ dies, passBins }];
  const sections = present([
    summaryMetrics.length ? { id: 'summary', title: 'Summary', blocks: [
      ...(synthesis ? [{ kind: 'text' as const, style: 'headline' as const, text: synthesis.headline }] : []),
      { kind: 'metrics', items: summaryMetrics }] } : undefined,
    statsSummary && shownSynthesis ? synthesisSection(statsSummary, shownSynthesis, '', testSectionMap(testDefs, '', !!tests, !!functional)) : undefined,
    ...(statsSummary && shownSynthesis && binsAreData ? itemsSections(shownSynthesis, statsSummary.findings, undefined, {
      maps: [params.source], labels: [''], yields: [yieldSummary.yieldPercent],
      waferFindings: () => statsSummary.findings,
      binMap: (_i, outline) => (params.source ? { kind: 'bin-map', map: params.source, mode, binColors: binColorsFor, outline } : undefined),
      valueMap: (test) => (params.source ? everyWaferValueMaps([params.source], allTestDefs.find((d) => d.testNumber === test) ?? { testNumber: test, name: String(test) })[0] : undefined),
      legend: waferMapLegend(dies, mode, mode === 'hardBin' ? hbinDefs : sbinDefs, statsSummary, passBins, binColorsFor),
    }, options.items ?? {}, '') : []),
    // The map after what stands out on it, so a reader looks for what was just named.
    binsAreData && params.source && dies.some((d) => d.hbin != null || d.sbin != null) ? {
      id: 'wafer-map', title: 'Wafer map',
      blocks: [{
        kind: 'figure', alt: `Bin map of ${title.replace(/^Wafer Summary — /, '')}`,
        figure: { kind: 'bin-map', map: params.source, mode, binColors: binColorsFor },
        legend: waferMapLegend(dies, mode, mode === 'hardBin' ? hbinDefs : sbinDefs, statsSummary, passBins, binColorsFor),
      }],
    } : undefined,
    binsAreData ? binSection(dies, hbinDefs, sbinDefs, { hard: statsSummary?.stats.hardBinCounts, soft: statsSummary?.stats.softBinCounts }, passBins, binColorsFor) : undefined,
    binsAreData ? binsByTestSection(waferDies, testDefs) : undefined,
    tests,
    ...valueSections,
    functional,
    capabilitySection([{ dies }], testDefs, !!options.presentation),
    binsAreData ? regionYieldSection('Ring yield', ringRegions, dies, passBins) : undefined,
    binsAreData ? regionYieldSection('Quadrant yield', quadrantRegions, dies, passBins) : undefined,
    binsAreData ? sitesSection(waferDies, testDefs) : undefined,
    synthesis ? comparedSection(synthesis) : undefined,
    waferInfoSection([{ metadata: wafer.metadata }]),
    statsSummary ? findingsSection(statsSummary.findings, undefined, '', params.live) : undefined,
  ]);

  return {
    title, live: !!params.live, parts: [{ title, scope: '', sections: finishSections(
      chosen(withCharts(sections, params.charts, 'wafer', valueTests.map((d) => d.testNumber)), params.sections, 'wafer'),
      (s) => sectionGroup(s.id, 'wafer'),
      { items: shownSynthesis ? worthItems(shownSynthesis) : [], wafers: waferDies, specYield: statsSummary?.stats.testSpecYield },
    ) }],
    facts: titleFacts([{ metadata: wafer.metadata }]),
    details: [
      { label: 'Pass bins', value: passBinsLabel([passBins]) },
      { label: 'Ring count', value: String(ringCount) },
      { label: 'Dies', value: String(dies.length) },
      ...(yieldSummary.edgeExcludedDies > 0 ? [{ label: 'Edge excluded (outer zone)', value: String(yieldSummary.edgeExcludedDies) }] : []),
    ],
  };
}

// ── Lot summary report ────────────────────────────────────────────────────────

export interface LotSummaryReportParams {
  /** One entry per wafer/item — grouping, per-group analysis (`analyzeWaferLot`),
   *  and rendering all happen internally; callers never pre-compute a lotSummary
   *  or pre-partition by lot identity themselves. */
  items:      Array<{
    label: string;
    wafer?: Wafer;
    dies?: Die[];
    /** This wafer's own pass bins (`WaferMapResult.passBins`). Omitted ⇒ the top-level `passBins`. */
    passBins?: number[];
    /** This wafer's own ring count (`WaferMapResult.ringCount`). Omitted ⇒ the top-level `ringCount`. */
    ringCount?: number;
    /** Reused directly as `analyzeWaferLot`'s `perWaferSummaries` — the expensive
     *  per-wafer pass (`analyzeWaferMap`) is never re-run here. */
    statsSummary?: StatsSummary;
    /**
     * @internal The built map these pieces came from, analysed in place of them.
     * The pieces alone are not an analysable map: `analyzeWaferLot` took them for
     * a fresh input with no results and analysed an EMPTY wafer, so a report for
     * wafers without a precomputed summary had no findings, no yields and lost
     * its lot title. `renderLotReportHtml` always sets it.
     */
    source?: WaferMapResult;
  }>;
  hbinDefs?:  BinDef[];
  sbinDefs?:  BinDef[];
  testDefs?:  TestDef[];
  /** For items that carry no `passBins` of their own (a hand-built map). No default: an item with neither is refused. */
  passBins?:  number[];
  /** For items that carry no `ringCount` of their own (a hand-built map); none ⇒ the first item's. No default. */
  ringCount?: number;
  /** Passthrough to the internal per-group `analyzeWaferLot` call, e.g. `{ enableTestValueAnalysis: true }`. */
  analyzeOptions?: AnalyzeWaferMapOptions;
  /** @internal The gallery's bin colours, so a bar here is the colour of that bin on the cards. Resolved per group with the default palette when omitted. */
  binColors?: BinColors;
  /** @internal Shown inside the app: a click on a finding's row selects it on the map. */
  live?: boolean;
  /** @internal The host's wafer attributes, so the report names a field as the panel does. */
  attributes?: Record<string, FacetCuration>;
  /** @internal The Insights charts to include, by card id, in this order. */
  charts?: readonly string[];
  /** @internal The sections to include, in this order; all, in the report's order, when absent. */
  sections?: readonly ReportSectionId[];
}

function lotWaferYieldSection(lotSummary: LotStatsSummary, items: LotSummaryReportParams['items'], chartInstead = false, presentation = false): ReportSection {
  const yielded = lotSummary.perWafer.flatMap((pw) => {
    const y = pw.summary.stats.yieldPercent;
    return y === null ? [] : [{ waferIndex: pw.waferIndex, yieldPercent: y }];
  });
  const readBy = new Map(waferYieldRows(yielded).rows.map((r) => [r.waferIndex, r]));
  const rows = lotSummary.perWafer.map((pw): ReportCell[] => {
    const label = waferDisplayLabel(items[pw.waferIndex], pw.waferIndex);
    const r = readBy.get(pw.waferIndex);
    return r
      ? [r.outlier ? `${label} · ${r.outlier} outlier` : label, { text: `${r.yieldPercent.toFixed(1)}%`, bar: { percent: r.yieldPercent } }, { delta: r.delta }]
      : [label, 'N/A', ''];
  });
  // On a slide, a chart shows every wafer and the outliers are named: Insights' Yield by wafer chart when the presentation
  // has it (`chartInstead`), else one drawn for the section over its own wafers. The table is the Summary report's.
  if (chartInstead || presentation) {
    const reads = [...readBy.values()].filter((r) => r.outlier);
    const name = (r: { waferIndex: number; yieldPercent: number; outlier?: string }): string => `${waferDisplayLabel(items[r.waferIndex], r.waferIndex)} (${r.yieldPercent.toFixed(1)}%)`;
    const low = reads.filter((r) => r.outlier === 'low'), high = reads.filter((r) => r.outlier === 'high');
    const text = [
      low.length ? `Low outliers: ${listInWords(low.map(name))}.` : '',
      high.length ? `High outliers: ${listInWords(high.map(name))}.` : '',
    ].filter(Boolean).join(' ') || 'No wafer is an outlier.';
    const chart: ReportBlock[] = chartInstead ? [] : [{ kind: 'plots', plots: [{ kind: 'plot', key: 'wafer-yield', wide: true, spec: {
      chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { builtin: 'yield' }, color: { none: true } }, valueLabels: true, axes: { y: { references: [{ stat: 'median' }] } },
    } }] }];
    return { id: 'wafer-yield', title: 'Per-wafer yield', blocks: [...chart, { kind: 'text', style: 'note', text }] };
  }
  return { id: 'wafer-yield', title: 'Per-wafer yield', blocks: [
    { kind: 'table', headers: ['Wafer', 'Yield', 'vs lot median'], rows, slide: { rank: { column: 1, worst: 'low' }, noun: 'wafers', describe: 1 } },
    { kind: 'text', style: 'legend', text: shortfallLegend('the lot median') },
  ] };
}

/** One row per item with a `wafer.metadata.split` assigned; items with no split are omitted. */
/**
 * Per-wafer findings, one block per wafer that has any.
 *
 * Distinct from `findingsSection` above, which lists the LOT-level findings —
 * cross-wafer patterns from `analyzeWaferLot`. Both belong in one report: they
 * answer different questions ("what is wrong with this lot" vs "what is wrong
 * with W07"), and until now the per-wafer half was only reachable through a
 * separate "Findings report" button that existed on some panel paths and not
 * others. Folding it in here is what let that button go away.
 */
/**
 * Findings by wafer on a slide: one table, a row per wafer with findings, how many of each strength and its strongest
 * (region and measure), the wafers with the most High findings first. The Summary report has each wafer's own table.
 */
function perWaferFindingsTable(lotSummary: LotStatsSummary): MaybeSection {
  const tierOf = (f: StatsFinding): string => SEVERITY_MARK[f.severity].tier;
  const rows: ReportCell[][] = [];
  for (const pw of lotSummary.perWafer) {
    const findings = visibleFindings(pw.summary.findings);
    if (!findings.length) continue;
    const count = (t: string): ReportCell => ({ text: String(findings.filter((f) => tierOf(f) === t).length), numeric: true });
    const strongest = [...findings].sort((a, b) => ['high', 'medium', 'low'].indexOf(tierOf(a)) - ['high', 'medium', 'low'].indexOf(tierOf(b)))[0];
    const label = waferDisplayLabel({ wafer: { metadata: pw.summary.wafer as WaferMetadata | undefined } }, pw.waferIndex);
    rows.push([label, count('high'), count('medium'), count('low'), `${strongest.comparison.left}: ${strongest.variable.label}`]);
  }
  if (!rows.length) return undefined;
  const total = lotSummary.perWafer.length;
  return { id: 'findings-by-wafer', title: 'Findings by wafer', blocks: [
    { kind: 'text', style: 'note', text: `${rows.length} of ${total} wafer${total === 1 ? '' : 's'} have per-wafer findings; the rest had none.` },
    { kind: 'table', headers: ['Wafer', 'High', 'Medium', 'Low', 'Strongest'], rows, slide: { rank: { column: 1, worst: 'high' }, noun: 'wafers with findings', describe: 1 } },
  ] };
}

function perWaferFindingsSection(lotSummary: LotStatsSummary, presentation = false): MaybeSection {
  if (presentation) return perWaferFindingsTable(lotSummary);
  const blocks: ReportBlock[] = [];
  let withFindings = 0;
  for (const pw of lotSummary.perWafer) {
    const findings = visibleFindings(pw.summary.findings);
    if (!findings.length) continue;
    withFindings++;
    const label = waferDisplayLabel({ wafer: { metadata: pw.summary.wafer as WaferMetadata | undefined } }, pw.waferIndex);
    blocks.push({ kind: 'subheading', level: 3, text: label }, { kind: 'findings', findings });
  }
  if (!withFindings) return undefined;
  // State the denominator: this section lists only wafers that HAVE findings, and
  // without saying so the absent ones read as "not analysed" rather than "clean".
  const total = lotSummary.perWafer.length;
  const note = `${withFindings} of ${total} wafer${total === 1 ? '' : 's'} have per-wafer findings; the rest had none.`;
  return { id: 'findings-by-wafer', title: 'Findings by wafer', blocks: [{ kind: 'text', style: 'note', text: note }, ...blocks] };
}

/** How many groupable facets get their own comparison before the report stops.
 *  A load can carry many incidental facets (operator, tester, test date); past a
 *  few the report becomes a cross-product nobody reads. */
const MAX_SPLIT_FACETS = 3;

/**
 * Group comparison: the lot's wafers compared by each wafer field.
 *
 * Facets are discovered with `buildFacetTable`, the same function the Insights
 * tab's "Group by" uses, so the report offers the comparisons the app offers
 * (a process split, whatever its key is called, as well as lot or program).
 *
 * For each groupable facet: which wafers are in which arm, the yield per arm,
 * and per-test pass rates per arm for every judgement the data supports. That is
 * what a split experiment is run to read.
 */
function groupComparisonSection(
  items: LotSummaryReportParams['items'],
  testDefs: TestDef[],
  passBins: readonly number[] | undefined,
  /** The host's wafer attributes, so a field is named here as the app names it. */
  attributes?: Record<string, FacetCuration>,
): MaybeSection {
  const facetItems = items.map(it => ({ metadata: it.wafer?.metadata }));
  const curation = attributes;
  const splittable = buildFacetTable(facetItems, { facetableOnly: true, ...(attributes ? { curation: attributes } : {}) }).filter(f => f.splittable);
  // Compared only when its groups can be (`comparableGrouping`, the rule Worth a look's groups use): at least two groups
  // of two wafers or more, and not too many. A value of its own on every wafer (a timestamp, a serial) never is.
  // Judged on the groups the comparison shows, wafers without the field in a group of their own.
  const singles = splittable.filter(f => !comparableGrouping(items.map(it => facetValueOf(it.wafer?.metadata, f.key, curation) ?? FACET_NONE_VALUE)));
  const facets = splittable.filter(f => !singles.includes(f));
  if (!facets.length) return undefined;

  const shown = facets.slice(0, MAX_SPLIT_FACETS);
  const blocks: ReportBlock[] = [];

  for (const facet of shown) {
    const byValue = new Map<string, number[]>();
    items.forEach((it, i) => {
      // Grouped as the field list groups them (a date field by its day), so the groups are the values listed.
      const key = facetValueOf(it.wafer?.metadata, facet.key, curation) ?? FACET_NONE_VALUE;
      (byValue.get(key) ?? byValue.set(key, []).get(key)!).push(i);
    });
    const groups = [...byValue.entries()].map(([key, idx]) => ({ key, items: idx.map(i => items[i]) }));
    if (groups.length < 2) continue;

    // Roster: which wafer sits in which arm. Kept from the old section — a
    // comparison of arms is unreadable without knowing what is in them.
    const roster = groups.map(g => [g.key, g.items.map(it => it.label).join(', ')]);

    // Yield per arm, die-weighted within each arm (buildYieldDataCombined) — the
    // same computation the Insights yield chart uses when grouping is active.
    const yieldRows = buildYieldDataCombined(
      groups.map(g => ({ key: g.key, items: g.items.map(it => ({ label: it.label, dies: it.dies, passBins: itemPassBins(it, passBins) })) })),
    ).map(d => [d.label, String(d.itemCount), `${d.percent.toFixed(1)}%`]);

    const tables: ReportBlock[] = [
      { kind: 'table', headers: [facet.label, 'Wafers'], rows: roster },
      { kind: 'table', headers: [facet.label, 'Wafers', 'Yield'], rows: yieldRows },
    ];

    // Per-test pass rate per arm, one table per judgement the data supports. The
    // spec and tester-flag views are separate questions (see stats/testPassRate.ts)
    // and a split can look acceptable on one and marginal on the other, so
    // collapsing them here would hide the case worth exporting.
    const allDies = items.flatMap(it => it.dies ?? []);
    let disagreementDies = 0;
    for (const kind of ['spec', 'testFlag', 'functional'] as const) {
      if (!hasJudgeableTests(testDefs, kind, allDies)) continue;
      const data = buildTestPassRateData(
        groups.map(g => ({
          key: g.key,
          items: g.items.map(it => ({
            dies: it.dies,
            testSpecYield: it.statsSummary?.stats.testSpecYield,
            functionalYield: it.statsSummary?.stats.functionalYield })) })),
        testDefs, kind,
      );
      if (!data.rows.length) continue;
      const rows = data.rows.map(r => [
        r.label,
        ...r.byGroup.map(v => v.passRatePercent === null ? '—' : `${v.passRatePercent.toFixed(1)}%`),
        r.overall.passRatePercent === null ? '—' : `${r.overall.passRatePercent.toFixed(1)}%`,
      ]);
      const heading = kind === 'spec' ? 'Pass rate · test limits'
        : kind === 'testFlag' ? 'Pass rate · tester flag'
        : 'Pass rate · functional';
      // The disagreement count is a property of the facet's population, not of
      // either table, so it is emitted once below rather than repeated under both
      // parametric views.
      if (data.disagreementDies) disagreementDies = data.disagreementDies;
      tables.push({ kind: 'subheading', level: 4, text: heading }, { kind: 'table', headers: ['Test', ...data.groups, 'All'], rows });
    }
    if (disagreementDies) {
      tables.push({ kind: 'text', style: 'note', text: `${disagreementDies.toLocaleString()} dies judged differently by limits and tester flag.` });
    }

    blocks.push({ kind: 'subheading', level: 3, text: facet.label }, ...tables);
  }

  if (!blocks.length) return undefined;
  if (facets.length > shown.length) blocks.push({ kind: 'text', style: 'note', text: `${facets.length - shown.length} further wafer field(s) not shown.` });
  if (singles.length) {
    blocks.push({ kind: 'text', style: 'note', text: `Not compared: ${singles.map(f => f.label).join(', ')}. ${singles.length === 1 ? 'Its groups are' : 'Their groups are'} too small or too many to compare: it takes two groups of at least two wafers each.` });
  }
  return { id: 'group-comparison', title: 'Group comparison', blocks };
}

/** The most tests a group comparison's heatmap rows hold. */
const COMPARE_TESTS_SHOWN = 6;

/**
 * The group comparison for slides: for each wafer field whose groups can be compared, a section of its own ("Group
 * comparison — Split", a slide) with a sentence, each group's yield, and a chart of the tests that differ
 * by the field more than wafer-to-wafer variation explains (q < 0.05; a box plot of one, else a heatmap of each group's
 * mean, each test on its own scale). Fields where no test differs are named in one line. The Summary report's tables
 * (`groupComparisonSection`) have every test and group.
 */
function groupComparisonSlides(
  items: LotSummaryReportParams['items'],
  testDefs: TestDef[],
  passBins: readonly number[] | undefined,
  attributes?: Record<string, FacetCuration>,
): ReportSection[] {
  const facetItems = items.map(it => ({ metadata: it.wafer?.metadata }));
  const facets = buildFacetTable(facetItems, { facetableOnly: true, ...(attributes ? { curation: attributes } : {}) })
    .filter(f => f.splittable && comparableGrouping(items.map(it => facetValueOf(it.wafer?.metadata, f.key, attributes) ?? FACET_NONE_VALUE)))
    .slice(0, MAX_SPLIT_FACETS);
  if (!facets.length) return [];
  const sections: ReportSection[] = [];
  const quiet: string[] = [];
  for (const facet of facets) {
    const wafers = items.map(it => ({ dies: it.dies ?? [], group: facetValueOf(it.wafer?.metadata, facet.key, attributes) ?? FACET_NONE_VALUE }));
    const compared = compareTestsByGroup(wafers, testDefs);
    // The tests that differ, by Worth a look's rule, the largest shift first.
    const differ = compared.filter(c => groupsDiffer(c.pAdjusted, c.effect)).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
    if (!differ.length) { quiet.push(facet.label); continue; }
    // Each group's yield, highest first, as Insights' grouped yield chart works it out (passing dies over tested dies).
    const byGroup = new Map<string, LotSummaryReportParams['items']>();
    items.forEach((it, i) => { const g = wafers[i].group; (byGroup.get(g) ?? byGroup.set(g, []).get(g)!).push(it); });
    const yields = buildYieldDataCombined([...byGroup].map(([key, its]) => ({ key, items: its.map(it => ({ label: it.label, dies: it.dies, passBins: itemPassBins(it, passBins) })) })))
      .sort((a, b) => b.percent - a.percent).map(d => `${d.label} ${d.percent.toFixed(1)}%`);
    const shown = differ.slice(0, COMPARE_TESTS_SHOWN);
    const names = shown.slice(0, 3).map(c => c.test.name);
    const sentence = `${differ.length} of ${compared.length} test${compared.length === 1 ? '' : 's'} differ by ${facet.label} more than wafer-to-wafer variation explains (q < 0.05)`
      + (differ.length === 1 ? `: ${names[0]}.` : `. The largest shifts: ${listInWords(names)}.`);
    const testsPlot = differ.length === 1
      ? { chart: 'box', level: 'wafer', aggregate: 'mean', fields: { x: { meta: facet.key }, y: { test: shown[0].test.testNumber }, color: { meta: facet.key } } }
      : { chart: 'heatmap', level: 'wafer', aggregate: 'mean', normalize: 'zscore', fields: { x: { meta: facet.key }, y: { tests: shown.map(c => c.test.testNumber) } } };
    const blocks: ReportBlock[] = [
      { kind: 'text', style: 'headline', text: sentence },
      { kind: 'text', style: 'note', text: `Yield by ${facet.label}: ${yields.join(', ')}.` },
      // A row per test, a column per group, as large as the rest of the slide allows (drawn wider, a heatmap only grows taller).
      { kind: 'plots', plots: [{ kind: 'plot', key: `compare-tests-${facet.key}`, spec: testsPlot as ReportPlot['spec'] }] },
    ];
    if (differ.length > shown.length) blocks.push({ kind: 'text', style: 'note', text: `The ${shown.length} with the largest shifts are shown; ${differ.length - shown.length} more differ.` });
    sections.push({ id: 'group-comparison', title: `Group comparison — ${facet.label}`, blocks });
  }
  const none: ReportBlock[] = quiet.length ? [{ kind: 'text', style: 'note', text: `No test differs by ${listInWords(quiet)} more than wafer-to-wafer variation explains.` }] : [];
  if (!sections.length) return none.length ? [{ id: 'group-comparison', title: 'Group comparison', blocks: none }] : [];
  const last = sections[sections.length - 1];
  sections[sections.length - 1] = { ...last, blocks: [...last.blocks, ...none] };
  return sections;
}

/**
 * When every wafer's `StatsSummary.stats.{hard,soft}BinCounts` is available
 * (`perWaferSummaries`), sums those directly instead of re-walking `allDies`.
 */
/** The lot's bin breakdowns, hard and soft where the data has both, each wafer judged by its own pass bins. */
function lotBinSections(
  allDies: Die[],
  hbinDefs: BinDef[] | undefined,
  sbinDefs: BinDef[] | undefined,
  perWaferSummaries: StatsSummary[] | undefined,
  /** Each wafer's dies with its own pass bins — a lot can mix programs. */
  passGroups: BinPassGroup[],
  colors: BinColors,
): MaybeSection[] {
  const passing = binPassSetsByWafer(passGroups);
  return (['hard', 'soft'] as const).map((mode) => binTable(
    pooledBinCounts(perWaferSummaries, allDies, mode),
    mode === 'hard' ? hbinDefs : sbinDefs, mode, passing[mode], colors[mode],
  ));
}

/**
 * Stacked maps of the lot's largest fail bins (as many as `count`), in the bins the maps show, the largest first as Where
 * the dies go ranks them: a section of the Bin breakdown after its tables.
 */
function binStacksSection(
  sources: readonly WaferMapResult[], allDies: Die[], perWaferSummaries: StatsSummary[] | undefined,
  passGroups: BinPassGroup[], binDefs: { hard?: BinDef[]; soft?: BinDef[] }, space: 'hard' | 'soft', count: number,
): MaybeSection {
  if (!count || sources.length < 2) return undefined;
  const passing = binPassSetsByWafer(passGroups)[space];
  const defs = new Map((binDefs[space] ?? []).map((d) => [d.bin, d.name]));
  const fails = [...pooledBinCounts(perWaferSummaries, allDies, space)].filter(([b, n]) => n > 0 && !passing.has(b))
    .sort((a, b) => b[1] - a[1]).slice(0, count).map(([bin]) => ({ bin, name: defs.get(bin) }));
  const figures = binStackMaps(sources, fails, space);
  if (!figures.length) return undefined;
  return { id: 'bins', title: 'Largest fail bins — stacked maps', blocks: [
    { kind: 'figures', figures, legend: [], perSlide: figures.length },
    { kind: 'text', style: 'legend', text: `Each die position is coloured by the number of the ${sources.length} wafers that had the bin there.` },
  ] };
}

/** Every wafer of the lot as a small bin map, labelled with its yield, under one legend in the lot's colours. */
function lotMapsSection(
  lotSummary: LotStatsSummary,
  items: LotSummaryReportParams['items'],
  allDies: Die[],
  hbinDefs: BinDef[] | undefined,
  sbinDefs: BinDef[] | undefined,
  perWaferSummaries: StatsSummary[],
  passGroups: BinPassGroup[],
  colors: BinColors,
  options: ReportMapOptions,
): MaybeSection {
  const mode = mapMode(allDies, options.bins);
  const key = mode === 'hardBin' ? 'hard' : 'soft';
  const wafers = mapOrder(lotSummary.perWafer, (pw) => pw.summary.stats.yieldPercent, options.order);
  const figures = wafers.flatMap((pw) => {
    const item = items[pw.waferIndex];
    if (!item?.source) return [];
    const y = pw.summary.stats.yieldPercent;
    const label = `${waferDisplayLabel(item, pw.waferIndex)}${y === null ? '' : ` · ${y.toFixed(1)}%`}`;
    return [{ label, figure: { kind: 'bin-map' as const, map: item.source, mode, binColors: colors } }];
  });
  if (!figures.length) return undefined;
  const legend = binLegend(pooledBinCounts(perWaferSummaries, allDies, key), key === 'hard' ? hbinDefs : sbinDefs, binPassSetsByWafer(passGroups)[key], colors[key]);
  const blocks: ReportBlock[] = [];
  const stacked = options.stacked ? failStackMap(items.flatMap((it) => (it.source ? [it.source] : []))) : undefined;
  if (stacked) {
    blocks.push(
      { kind: 'figure', figure: stacked, alt: `The wafers failing at each die position, of ${stacked.lotSize}`, legend: [], caption: `Stacked fails · ${stacked.lotSize} wafers` },
      { kind: 'text', style: 'legend', text: `Each die position is coloured by the number of the ${stacked.lotSize} wafers on which it fails, whatever the fail bin, each wafer judged by its own pass bins.` },
    );
  }
  // The wafers' own maps, unless the presentation asks for the stacked map alone.
  if (options.grid !== false || !stacked) {
    blocks.push({ kind: 'figures', figures, legend, ...(options.perSlide && options.perSlide !== 'auto' ? { perSlide: options.perSlide } : {}) });
  }
  return { id: 'gallery', title: 'Wafer maps', blocks };
}

function lotRegionYieldTable(
  title: string,
  regionFn: typeof buildRingRegions,
  diesByWafer: Die[][],
  allWafers: Wafer[],
  ringCount: number,
  /** Index-aligned with `allWafers`: each wafer's own pass bins. */
  passBinsByWafer: readonly (readonly number[])[],
): MaybeSection {
  // The shared computation (stats/regions.ts), not a copy of it: this table
  // used to re-implement the same per-region pass/total tally, with its own
  // `hbin ?? sbin` verdict and one lot-wide pass-bin list.
  const data = buildRegionYieldData(diesByWafer, allWafers, ringCount, (wi) => passBinsByWafer[wi], regionFn);
  if (!data.length) return undefined;
  // The regions partition the lot's wafers, so each is read against the lot's own yield.
  const rows = regionYieldRows(data).rows.map((d): ReportCell[] => [
    d.label, { text: `${d.yieldPercent.toFixed(1)}%`, bar: { percent: d.yieldPercent } }, { delta: d.delta },
  ]);
  return { id: 'regions', title, blocks: [
    { kind: 'table', headers: ['Region', 'Yield', 'vs lot'], rows },
    { kind: 'text', style: 'legend', text: shortfallLegend('the lot') },
  ] };
}

/**
 * When every wafer's `StatsSummary.stats.perTestStats` is available
 * (`perWaferSummaries`), pools mean (n-weighted)/min/max directly from those
 * instead of re-walking `allDies` — see `testSection`'s doc comment.
 */
function lotTestTable(
  items: CapabilityItem[],
  allDies: Die[],
  testDefs: TestDef[],
  perWaferSummaries?: StatsSummary[],
  /** `LotStatsSummary.stats.testSpecYield`. */
  specYield?: readonly SpecYieldRow[],
  anchorId?: string,
): MaybeSection {
  let pooled: TestRowStats[] | undefined;
  if (perWaferSummaries?.length && perWaferSummaries.every(s => s.stats.perTestStats !== undefined)) {
    // Count, min, max and mean combine exactly across wafers, and so does the population variance
    // (the sum of each wafer's own variance and its mean's distance from the pooled mean). Quartiles
    // do not combine from per-wafer quartiles, so a lot has none.
    const byTest = new Map<number, { n: number; sum: number; min: number; max: number; parts: Array<{ n: number; mean: number; sd?: number }> }>();
    for (const s of perWaferSummaries) {
      for (const t of s.stats.perTestStats ?? []) {
        const acc = byTest.get(t.testNumber) ?? { n: 0, sum: 0, min: Infinity, max: -Infinity, parts: [] };
        acc.n += t.count;
        acc.sum += t.mean * t.count;
        acc.min = Math.min(acc.min, t.min);
        acc.max = Math.max(acc.max, t.max);
        acc.parts.push({ n: t.count, mean: t.mean, sd: t.stddev });
        byTest.set(t.testNumber, acc);
      }
    }
    pooled = [...byTest.entries()].map(([testNumber, acc]) => {
      const mean = acc.sum / acc.n;
      const exact = acc.parts.every(p => p.sd !== undefined);
      // Exact sample variance of the pooled values from each wafer's (n, mean, sample σ).
      const variance = exact && acc.n > 1
        ? acc.parts.reduce((v, p) => v + Math.max(0, p.n - 1) * p.sd! ** 2 + p.n * (p.mean - mean) ** 2, 0) / (acc.n - 1)
        : exact ? 0 : undefined;
      return { testNumber, count: acc.n, min: acc.min, max: acc.max, mean, ...(variance !== undefined ? { stddev: Math.sqrt(variance) } : {}) };
    });
  }
  // Without every wafer's statistics (a program past the analysis test cap), the lot's own come from the
  // pooled pass the Summary panel and Insights already ran over these wafers — cached, so not a second walk
  // of every die and test — rather than from one value read per die per test here.
  const fromPool = pooled ? undefined
    : [...drain(pooledTestStatsSteps(items, testDefs)).stats].map(([testNumber, d]): TestRowStats => ({ testNumber, ...d }));
  return testSection(allDies, testDefs, pooled ?? fromPool, specYield,
    pooled ? 'Quartiles are not shown for a lot: they cannot be combined from each wafer\u2019s own.' : undefined, anchorId);
}

/**
 * Lot-pooled "Functional Tests" table: sums pass/fail/verdict counts across
 * per-wafer `StatsSummary.stats.functionalYield` when every wafer has one
 * (counts pool losslessly); otherwise recomputes from the pooled dies.
 */
function lotFunctionalTable(allDies: Die[], testDefs: TestDef[], perWaferSummaries?: StatsSummary[], anchorId?: string): MaybeSection {
  const pooled = poolFunctionalYield(perWaferSummaries);
  return functionalSection(allDies, testDefs, pooled, anchorId);
}

// Identity fields that must never be silently pooled across a lot report —
// distinct from buildFacetTable's general "groupable dimension" curation
// (used by the Analysis tab's interactive "Group by", which deliberately
// includes `split`): a report explodes into one section per DISTINCT value
// of these fields, but must never explode just because wafers have
// different splits — comparing splits *within* one report is the point of
// that feature, not a reason to separate them into different documents.
const IDENTITY_FIELDS = ['lot', 'product', 'testProgram', 'temperature'] as const;

/** Partition items by whichever identity fields actually vary across them.
 *  Single group with an empty label when nothing varies — the common case,
 *  byte-identical output to a plain single-lot report. `varying` is returned
 *  alongside each group so a multi-group title can tell whether `lot` was
 *  already folded into `label` or needs adding separately (see
 *  `renderLotSummaryReportHtml` — a group split on `temperature` alone must
 *  still show its lot number, not just the bare temperature value). */
function groupByIdentity(
  items: LotSummaryReportParams['items'],
): Array<{ label: string; items: LotSummaryReportParams['items']; varying: readonly string[] }> {
  // Single pass collecting every field's distinct-value set together, rather
  // than one full pass over `items` per field — cheap either way at
  // wafer-count scale, but there's no reason to walk the list four times
  // for four independent field lookups.
  const valuesByField = new Map<string, Set<string>>(IDENTITY_FIELDS.map((f) => [f, new Set<string>()]));
  for (const item of items) {
    for (const field of IDENTITY_FIELDS) {
      const v = item.wafer?.metadata?.[field];
      if (v !== undefined && v !== null && v !== '') valuesByField.get(field)!.add(String(v));
    }
  }
  const varying = IDENTITY_FIELDS.filter((field) => valuesByField.get(field)!.size > 1);
  if (varying.length === 0) return [{ label: '', items, varying }];

  const map = new Map<string, LotSummaryReportParams['items']>();
  const order: string[] = [];
  for (const item of items) {
    // Each value named by its field ("Temperature 85", "Lot L2"): a bare value says nothing about what divides the groups.
    const key = varying.map((f) => `${attributeLabel(f)} ${String(item.wafer?.metadata?.[f] ?? '(none)')}`).join(' · ');
    if (!map.has(key)) { map.set(key, []); order.push(key); }
    map.get(key)!.push(item);
  }
  return order.map((key) => ({ label: key, items: map.get(key)!, varying }));
}

/** Renders one identity-homogeneous group's sections (everything that goes
 *  inside a `<main class="report">` block) plus the `LotStatsSummary` it
 *  computed, so the caller can derive a title from `lotSummary.lot` for the
 *  common single-group case without a second, redundant analysis pass. */
function renderLotGroupSections(
  items: LotSummaryReportParams['items'],
  hbinDefs: BinDef[] | undefined,
  sbinDefs: BinDef[] | undefined,
  testDefs: TestDef[],
  /** For items that carry no pass bins of their own; none ⇒ such an item is refused. */
  passBins: readonly number[] | undefined,
  ringCount: number | undefined,
  analyzeOptions: AnalyzeWaferMapOptions | undefined,
  /** The map's own bin colours, when the caller has them; resolved over this group's wafers otherwise. */
  binColors: BinColors | undefined,
  /** Prefix for ids, so several groups in one document cannot share one. */
  scope = '',
  live = false,
  attributes?: Record<string, FacetCuration>,
  /** The Insights charts to include, by card id, and how the maps and tests are shown. */
  layout: ReportLayout & { charts?: readonly string[] } = {},
): { lotSummary: LotStatsSummary; sections: ReportSection[]; sentences: GroupSentenceInputs } {
  const allTestDefs = testDefs;
  testDefs = shownTests(allTestDefs, layout.tests);
  const lotSummary = analyzeWaferLot(items.map((it) => it.source ?? (it as unknown as WaferMapResult)), {
    // Index-aligned; analyzeWaferLot falls back to computing analyzeWaferMap
    // per-index when an entry is missing (its own `perWaferSummaries?.[i] ??
    // analyzeWaferMap(...)` logic), so a partial or absent array is safe —
    // the cast just satisfies the declared StatsSummary[] element type.
    perWaferSummaries: items.map((i) => i.statsSummary) as StatsSummary[],
    ...analyzeOptions });

  // diesByWafer keeps each wafer's dies in a parallel array — aligned by index with
  // allWafers — instead of tagging caller-owned Die objects with a hidden field.
  // Stats must be side-effect-free; mutating input dies violated that. (The old
  // tag also indexed by item position while the region table indexed by wafer
  // position, so the two diverged whenever an item had dies but no wafer.)
  const allWafers: Wafer[] = [];
  const allDies: Die[] = [];
  const diesByWafer: Die[][] = [];
  // Aligned with allWafers/diesByWafer: each wafer's own pass bins.
  const passBinsByWafer: (readonly number[])[] = [];
  for (const item of items) {
    const wDies = item.dies ?? [];
    if (item.wafer) {
      allWafers.push(item.wafer);
      diesByWafer.push(wDies);
      passBinsByWafer.push(itemPassBins(item, passBins));
    }
    // A loop, not `allDies.push(...wDies)`: the spread passes one argument per
    // die, and V8 throws RangeError above ~131k of them — so this failed on a
    // single wafer with more dies than that, while any lot of ordinary wafers
    // passed.
    for (const d of wDies) allDies.push(d);
  }
  // Every item's dies with its own pass bins, including items without a wafer.
  const passGroups: BinPassGroup[] = items.map((it) => ({ dies: it.dies ?? [], passBins: itemPassBins(it, passBins) }));
  const binColorsFor = binColors ?? resolveBinColorsByWafer(passGroups, { hbinDefs, sbinDefs }).colors;

  const hasHbin = allDies.some((die) => die.hbin != null);
  const hasSbin = allDies.some((die) => die.sbin != null);
  const hasBins = hasHbin || hasSbin;


  // Lot-wide die counts (the yield itself is `lotSummary.stats.yield`) — same
  // partial/edgeExcluded exclusion and hbin??sbin fallback used by
  // regionYieldSection/lotRegionYieldTable below, just walked once over every
  // die instead of per-region. Small-lot/characterization workflows need the
  // exact good/bad part counts, not just a percentage.
  // Each wafer's dies judged by that wafer's OWN pass bins, through
  // diePassStatus (the rule yield uses) — one lot-wide list would call a
  // wafer's good dies bad whenever the lot mixes test programs.
  let totalDies = 0, analyzedDies = 0, goodDies = 0, edgeExcludedDies = 0, partialDies = 0;
  for (const group of passGroups) {
    const passSet = new Set(group.passBins);
    for (const d of group.dies) {
      totalDies++;
      if (d.edgeExcluded) edgeExcludedDies++;
      if (d.partial) partialDies++;
      if (!isYieldEligibleDie(d)) continue;
      const verdict = diePassStatus(d, passSet);
      if (verdict === undefined) continue;
      analyzedDies++;
      if (verdict) goodDies++;
    }
  }
  const badDies = analyzedDies - goodDies;

  const overviewMetrics: ReportMetric[] = [
    { label: 'Wafers', value: String(lotSummary.stats.waferCount) },
    { label: 'Total dies', value: String(totalDies) },
    ...(hasBins ? [
      { label: 'Good dies', value: String(goodDies) },
      { label: 'Bad dies', value: String(badDies) },
    ] : []),
    ...(edgeExcludedDies > 0 ? [{ label: 'Edge excluded', value: String(edgeExcludedDies) }] : []),
    ...(partialDies > 0 ? [{ label: 'Partial dies', value: String(partialDies) }] : []),
    ...(lotSummary.stats.yield ? [{ label: 'Yield', value: `${lotSummary.stats.yield.yieldPercent.toFixed(1)}%` }] : []),
  ];

  const population = describeWaferPopulation(lotSummary.perWafer.map((pw) => pw.summary.wafer));
  // The lot-level ring tables use one ring count: the caller's own, else the first wafer's (mixed counts are named elsewhere).
  const lotRing = ringCount ?? itemRingCount(items[0]);
  const perWaferSummaries = lotSummary.perWafer.map((pw) => pw.summary);
  const tests = testDefs.length ? lotTestTable(items, allDies, testDefs, perWaferSummaries, lotSummary.stats.testSpecYield, testsAnchor(scope)) : undefined;
  const functional = testDefs.length ? lotFunctionalTable(allDies, testDefs, perWaferSummaries, functionalAnchor(scope)) : undefined;
  const regions = hasBins && allWafers.length;
  const synthesis = buildSynthesis(lotSummary, { passBins: commonPassBins(passGroups.map((g) => g.passBins)) ?? undefined, ...(attributes ? { attributes } : {}) });
  const sources = items.flatMap((it) => (it.source ? [it.source] : []));
  const labels = items.flatMap((it) => (it.source ? [it.label] : []));
  const valueTests = sources.length || layout.charts?.length ? presentationTests(allTestDefs, layout.tests, worthItems(synthesis), lotSummary.findings, diesByWafer) : [];
  const valueSections = sources.length && valueTests.length ? valueMapSections(sources, labels, valueTests, layout.valueMaps ?? {}) : [];

  // The panel's and Insights' order: the figures, what is worth a look, then yield, bins, tests, where on the wafer, why
  // (groups of wafers), and the lot's details and every finding last.
  const shownSynthesis = synthesisForGroups(synthesis, layout.topics);
  // Each wafer's dies and its own pass bins, as the Overview's tables count them.
  const waferDies = items.map((it) => ({ dies: it.dies ?? [], passBins: itemPassBins(it, passBins) }));
  // The bins the maps show, and their legend, for the item maps (the Wafer maps section draws the same).
  const lotMode = mapMode(allDies, layout.maps?.bins);
  const lotKey = lotMode === 'hardBin' ? 'hard' : 'soft';
  const lotLegend = binLegend(pooledBinCounts(perWaferSummaries, allDies, lotKey), lotKey === 'hard' ? hbinDefs : sbinDefs, binPassSetsByWafer(passGroups)[lotKey], binColorsFor[lotKey]);
  const sections = present([
    { id: 'summary', title: population.lotId !== undefined ? 'Lot summary' : 'Summary', blocks: [
      { kind: 'text', style: 'headline', text: synthesis.headline }, { kind: 'metrics', items: overviewMetrics }] },
    synthesisSection(lotSummary, shownSynthesis, scope, testSectionMap(testDefs, scope, !!tests, !!functional)),
    ...(hasBins ? itemsSections(shownSynthesis, lotSummary.findings, lotSummary.stats.waferCount, {
      maps: items.map((it) => it.source), labels: items.map((it, i) => waferDisplayLabel(it, i)),
      yields: items.map((_it, i) => lotSummary.perWafer.find((pw) => pw.waferIndex === i)?.summary.stats.yieldPercent ?? null),
      waferFindings: (i) => lotSummary.perWafer.find((pw) => pw.waferIndex === i)?.summary.findings,
      binMap: (i, outline) => { const m = items[i]?.source; return m ? { kind: 'bin-map', map: m, mode: lotMode, binColors: binColorsFor, outline } : undefined; },
      stackedFails: (outline) => { const f = failStackMap(sources); return f ? { ...f, outline } : undefined; },
      valueMap: (test) => { const def = allTestDefs.find((d) => d.testNumber === test); return def ? stackedValueMap(sources, def, layout.valueMaps?.method ?? 'mean') : undefined; },
      legend: lotLegend,
    }, layout.items ?? {}, scope) : []),
    lotWaferYieldSection(lotSummary, items, !!layout.presentation && !!layout.charts?.includes('card-yield'), !!layout.presentation),
    hasBins ? lotMapsSection(lotSummary, items, allDies, hbinDefs, sbinDefs, perWaferSummaries, passGroups, binColorsFor, layout.maps ?? {}) : undefined,
    hasBins ? lotBinSections(allDies, hbinDefs, sbinDefs, perWaferSummaries, passGroups, binColorsFor) : undefined,
    hasBins ? binStacksSection(sources, allDies, perWaferSummaries, passGroups, { hard: hbinDefs, soft: sbinDefs }, lotMode === 'softBin' ? 'soft' : 'hard', layout.maps?.binStacks ?? 0) : undefined,
    hasBins ? binsByTestSection(waferDies, testDefs) : undefined,
    tests,
    ...valueSections,
    functional,
    testDefs.length ? capabilitySection(items, testDefs, !!layout.presentation) : undefined,
    regions ? lotRegionYieldTable('Ring yield — all wafers', buildRingRegions, diesByWafer, allWafers, lotRing, passBinsByWafer) : undefined,
    regions ? lotRegionYieldTable('Quadrant yield — all wafers', buildQuadrantRegions, diesByWafer, allWafers, lotRing, passBinsByWafer) : undefined,
    hasBins ? sitesSection(waferDies, testDefs) : undefined,
    dividesSection(items.flatMap((it) => (it.dies ? [{ metadata: it.wafer?.metadata, dies: it.dies, passBins: itemPassBins(it, passBins) }] : [])), attributes),
    ...(layout.presentation ? groupComparisonSlides(items, testDefs, passBins, attributes) : [groupComparisonSection(items, testDefs, passBins, attributes)]),
    comparedSection(synthesis),
    waferInfoSection(items.map((it) => ({ metadata: it.wafer?.metadata }))),
    lotSummary.findings.length ? findingsSection(lotSummary.findings, lotSummary.stats.waferCount, scope, live) : undefined,
    perWaferFindingsSection(lotSummary, !!layout.presentation),
  ]);

  const sentences: GroupSentenceInputs = {
    items: worthItems(shownSynthesis), wafers: waferDies, specYield: lotSummary.stats.testSpecYield,
    yields: lotSummary.perWafer.flatMap((pw) => (pw.summary.stats.yieldPercent === null ? [] : [{ label: waferDisplayLabel(items[pw.waferIndex] ?? {}, pw.waferIndex), yieldPercent: pw.summary.stats.yieldPercent }])),
  };
  return { lotSummary, sections: scopePlots(withCharts(sections, layout.charts, 'lot', valueTests.map((d) => d.testNumber)), scope, layout.wafers), sentences };
}

/**
 * Generate a full lot summary as a standalone HTML string suitable for
 * `openHtmlReport()`. Grouping, per-group analysis, and rendering all
 * happen internally — see `groupByIdentity` — so a caller never needs to
 * pre-partition a multi-lot/multi-product/multi-temperature load itself:
 * a single call always returns one complete document, whether that's one
 * `<main>` (the common case) or several side by side with a banner
 * explaining the split.
 */
export function renderLotSummaryReportHtml(
  params: LotSummaryReportParams,
  options: { title?: string } = {},
): string {
  return renderReportHtml(buildLotReport(params, options), new Date().toLocaleString());
}

/** The lot summary report as a document of sections, for any writer: one part per identity group. */
export function buildLotReport(
  params: LotSummaryReportParams,
  options: { title?: string } & ReportLayout = {},
): ReportDocument {
  const layout: ReportLayout = { maps: options.maps, tests: options.tests, valueMaps: options.valueMaps, topics: options.topics, items: options.items, presentation: options.presentation };
  const {
    items,
    hbinDefs,
    sbinDefs,
    testDefs = [],
    passBins,
    ringCount,
    analyzeOptions } = params;
  const live = !!params.live;
  const facts = titleFacts(items.map((it) => ({ metadata: it.wafer?.metadata })), params.attributes);
  const details: ReportMetric[] = [
    { label: 'Pass bins', value: passBinsLabel(items.map((it) => itemPassBins(it, passBins))) },
    { label: 'Ring count', value: String(ringCount ?? itemRingCount(items[0])) },
    { label: 'Wafers', value: String(items.length) },
  ];

  const groups = groupByIdentity(items);

  if (groups.length === 1) {
    const { lotSummary, sections, sentences } = renderLotGroupSections(groups[0].items, hbinDefs, sbinDefs, testDefs, passBins, ringCount, analyzeOptions, params.binColors, '', live, params.attributes, { ...layout, charts: params.charts });
    // "Lot summary — LOT123" only when every wafer records that lot; otherwise
    // the title names the wafers, so a pooled or unlabelled set never reads as
    // one lot. (`lotSummary.lot` is not enough: it keeps a key that the wafers
    // carrying it agree on, even when other wafers carry none.)
    const population = describeWaferPopulation(lotSummary.perWafer.map((pw) => pw.summary.wafer));
    const title = options.title ?? (population.lotId !== undefined
      ? `Lot summary — ${population.lotId}`
      : `Summary — ${populationLabel(population)}`);
    return { title, live, parts: [{ title, scope: '', sections: finishSections(chosen(sections, params.sections, 'lot'), (s) => sectionGroup(s.id, 'lot'), sentences) }], facts, details };
  }

  // Several groups: the set as a whole is not one lot, so the base title does
  // not claim to be; each group's heading names its own lot where it has one.
  const baseTitle = options.title ?? 'Summary';
  const parts = groups.map((g, gi): ReportPart => {
    const scope = `g${gi + 1}-`;
    // The charts are Insights', of the whole load: not repeated in each group, but a part of their own below.
    const { lotSummary, sections, sentences } = renderLotGroupSections(g.items, hbinDefs, sbinDefs, testDefs, passBins, ringCount, analyzeOptions, params.binColors, scope, live, params.attributes, { ...layout, charts: undefined, wafers: g.items.map((it) => items.indexOf(it)) });
    // `label` already names every field that varies BETWEEN groups (e.g.
    // "85" when only temperature splits them) — but if `lot` itself doesn't
    // vary, it's constant across every group and would otherwise never
    // appear anywhere in a multi-group report. Add it explicitly so a
    // header is never just a bare non-lot field value with no lot number
    // visible anywhere in that group's section.
    const lotTag = !g.varying.includes('lot') ? (lotSummary.lot?.['lot'] ?? lotSummary.lot?.['lotId']) : undefined;
    const heading = lotTag ? `${g.label} · Lot ${String(lotTag)}` : g.label;
    const note = [`${g.items.length} wafer${g.items.length === 1 ? '' : 's'}`, ...(lotTag ? [`Lot ${String(lotTag)}`] : [])].join(' · ');
    return { title: `${baseTitle} — ${heading}`, heading: g.label, note, scope, sections: finishSections(chosen(sections, params.sections, 'lot'), (s) => sectionGroup(s.id, 'lot'), sentences) };
  });
  const charts = chosen(withCharts([], params.charts, 'lot', chartTests(testDefs, layout.tests)), params.sections, 'lot');
  // The charts are of every wafer, so they come first: the whole load before each group's detail.
  if (charts.length) parts.unshift({ title: `${baseTitle} — all ${items.length} wafers`, heading: `All ${items.length} wafers`, note: 'The charts, drawn over every wafer', scope: 'all-', sections: charts });
  // The document's title names the lot when every wafer records the same one, as a single group's does.
  const lots = new Set(items.map((it) => it.wafer?.metadata?.['lot'] ?? it.wafer?.metadata?.['lotId']));
  const onlyLot = lots.size === 1 ? [...lots][0] : undefined;
  return {
    title: options.title ?? (onlyLot ? `Lot summary — ${String(onlyLot)}` : baseTitle), live, parts, facts, details,
    banner: `This load spans ${groups.length} groups by identity — shown separately below so stats are never combined across them.`,
  };
}

export { openHtmlReport };

// ── Report builders from built maps ───────────────────────────────────────────
// The supported way to produce a report without the UI — a nightly lot report,
// an archive of each wafer's, an email. They take built maps, which always carry
// their own pass bins and ring count, so a report cannot silently judge by bin 1
// or draw four rings for a map built with six. The library's own report buttons
// use these too.

/** A built map as the report builders read it. A `WaferMapResult` is one. */
export type ReportMap = Pick<WaferMapResult, 'wafer' | 'dies' | 'passBins' | 'ringCount'>
  & Partial<Pick<WaferMapResult, 'hbinDefs' | 'sbinDefs' | 'testDefs'>>
  & {
    /** The name to show for this wafer; defaults to its wafer ID. */
    label?: string;
    /** This wafer's analysis, when already run — reused, never recomputed. */
    statsSummary?: StatsSummary;
  };

/** What the report builders take besides the maps: which sections and charts, in which order, and a title. */
export interface ReportContentOptions extends ReportLayout {
  title?: string;
  /** The sections to include, in this order; all, in the report's order, when absent. */
  sections?: readonly ReportSectionId[];
  /** The Insights charts to include, by card id, in this order. */
  charts?: readonly string[];
}

/** How a report shows its maps and which tests it is about. */
export interface ReportLayout {
  /** The wafers' bin maps: which bins, how many to a slide, in which order, and a stacked map of where they fail. */
  maps?: ReportMapOptions;
  /**
   * The tests the report is about, by test number: its test tables, test value maps and group comparison cover only these,
   * and a chart that shows one test is drawn once for each. All tests when absent.
   */
  tests?: readonly number[];
  /** The test value maps (section `value-maps`): stacked over the wafers, or every wafer's. */
  valueMaps?: ReportValueMapOptions;
  /** The Overview groups a presentation is about: Worth a look, and its items, keep only theirs. All when absent. */
  topics?: readonly OverviewGroup[];
  /** Worth a look, item by item (section `items`): how many items, the Low ones, the maps of each item's dies. */
  items?: ReportItemsOptions;
  /**
   * Made for slides: a table a chart says better gives way to it (the per-wafer yield when the Yield by wafer chart is in),
   * rows that say nothing are left out and counted, and the group comparison is a chart per wafer field, not tables.
   */
  presentation?: boolean;
  /** @internal The wafers of a part, by their place in the report's maps: the charts made for it are drawn over these. */
  wafers?: number[];
}

/** The charts made for a part (`ReportPlot`), named within it and drawn over its own wafers. */
function scopePlots(sections: ReportSection[], scope: string, wafers: number[] | undefined): ReportSection[] {
  if (!scope && !wafers) return sections;
  const own = (p: ReportPlot): ReportPlot => ({ ...p, key: `${scope}${p.key}`, ...(wafers ? { wafers } : {}) });
  return sections.map((s) => ({ ...s, blocks: s.blocks.map((b): ReportBlock => (b.kind === 'evidence' && b.chart ? { ...b, chart: own(b.chart) }
    : b.kind === 'plots' ? { ...b, plots: b.plots.map(own) } : b)) }));
}

/** The wafer report of one built map, as a document of sections for any writer (`renderWaferReportHtml` writes it as HTML). */
export function waferReportOf(
  map: ReportMap & { yield: YieldSummary; dataCoverage: SummaryReportParams['dataCoverage'] },
  summary?: StatsSummary,
  options: ReportContentOptions & { /** @internal */ binColors?: BinColors; /** @internal */ live?: boolean; /** @internal */ presentation?: boolean; /** @internal */ dataColors?: string } = {},
): ReportDocument {
  return { ...buildWaferReport({
    wafer:        map.wafer,
    dies:         map.dies,
    yieldSummary: map.yield,
    dataCoverage: map.dataCoverage,
    hbinDefs:     map.hbinDefs,
    sbinDefs:     map.sbinDefs,
    testDefs:     map.testDefs,
    statsSummary: summary ?? map.statsSummary ?? (isBuiltMap(map) ? analyzeWaferMap(map) : undefined),
    passBins:     [...map.passBins],
    ringCount:    map.ringCount,
    binColors:    options.binColors,
    live:         options.live,
    source:       isBuiltMap(map) ? map : undefined,
    sections:     options.sections,
    charts:       options.charts,
  }, { title: options.title, maps: options.maps, tests: options.tests, valueMaps: options.valueMaps, topics: options.topics, items: options.items, presentation: options.presentation }), dataColors: options.dataColors };
}

/**
 * The wafer summary report for one built map, as a standalone HTML document.
 * Analyses the map with `analyzeWaferMap` when `summary` is not given and the
 * map is a built `WaferMapResult`; a map assembled from pieces is not analysable
 * (the analysis would take it for a fresh input with no results), so its report
 * has no findings section rather than findings of an empty wafer.
 */
export function renderWaferReportHtml(
  map: ReportMap & { yield: YieldSummary; dataCoverage: SummaryReportParams['dataCoverage'] },
  summary?: StatsSummary,
  options: { title?: string; /** @internal */ binColors?: BinColors; /** @internal */ live?: boolean; /** @internal */ dataColors?: string } = {},
): string {
  return renderReportHtml(waferReportOf(map, summary, options), new Date().toLocaleString());
}


/** The lot report of several built maps, as a document of sections for any writer (`renderLotReportHtml` writes it as HTML). */
export function lotReportOf(
  maps: readonly ReportMap[],
  options: ReportContentOptions & { analyzeOptions?: AnalyzeWaferMapOptions; /** @internal */ binColors?: BinColors; /** @internal */ live?: boolean; /** @internal */ attributes?: Record<string, FacetCuration>; /** @internal */ presentation?: boolean; /** @internal */ dataColors?: string } = {},
): ReportDocument {
  const hbinDefs = mergeBinDefs(maps.map(m => m.hbinDefs));
  const sbinDefs = mergeBinDefs(maps.map(m => m.sbinDefs));
  const testDefs = maps.some(m => m.testDefs?.length) ? mergeTestDefs([...maps]).defs : undefined;
  return { ...buildLotReport({
    items: maps.map((m, i) => ({
      label:        waferDisplayLabel(m, i),
      wafer:        m.wafer,
      dies:         m.dies,
      passBins:     [...m.passBins],
      statsSummary: m.statsSummary,
      // A hand-assembled ReportMap is analysed from its pieces.
      source:       isBuiltMap(m) ? m : undefined,
    })),
    hbinDefs: hbinDefs.length ? hbinDefs : undefined,
    sbinDefs: sbinDefs.length ? sbinDefs : undefined,
    testDefs,
    ringCount: maps[0]?.ringCount,
    analyzeOptions: options.analyzeOptions,
    binColors: options.binColors,
    live: options.live,
    attributes: options.attributes,
    sections: options.sections,
    charts: options.charts,
  }, { title: options.title, maps: options.maps, tests: options.tests, valueMaps: options.valueMaps, topics: options.topics, items: options.items, presentation: options.presentation }), dataColors: options.dataColors };
}

/**
 * The lot summary report for several built maps, as a standalone HTML document.
 * Wafers are grouped by lot identity inside; bin and test definitions are merged
 * across the maps; each wafer is judged by its own pass bins. Lot-level ring
 * figures use the first map's ring count, as the gallery does.
 */
export function renderLotReportHtml(
  maps: readonly ReportMap[],
  options: { title?: string; analyzeOptions?: AnalyzeWaferMapOptions; /** @internal */ binColors?: BinColors; /** @internal */ live?: boolean; /** @internal */ attributes?: Record<string, FacetCuration>; /** @internal */ dataColors?: string } = {},
): string {
  return renderReportHtml(lotReportOf(maps, options), new Date().toLocaleString());
}
