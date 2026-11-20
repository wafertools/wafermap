// The maps of a presentation beyond one bin map per wafer: a stacked map of where the lot's wafers fail, and maps of a
// test's values (stacked over the wafers, or every wafer's). Each is a `value-map` figure in the app's own plot mode
// (Stacked fails, Stacked test values, Test value), its stack built by the same function as the gallery's stacked cards
// (renderer/stacks.ts), so it reads as it does in the app. Pure, no DOM; canvas-adapter/reportFigures.ts draws it.

import { isPositionedDie, type Die } from '../core/dies.js';
import { aggregateBinCounts, type AggregationMethod, type DieLike } from '../core/aggregates.js';
import { testValue } from '../core/dieTable.js';
import { isParametricTest, type TestDef, type WaferMapResult } from '../renderer/buildWaferMap.js';
import { stackFails, stackTestValues } from '../renderer/stacks.js';
import { nameStatesUnit } from '../renderer/fmt.js';
import type { ReportBlock, ReportSection, ReportValueMap, ReportValueMapSource } from './reportBlocks.js';
import type { SynthesisItem } from './synthesis.js';
import type { StatsFinding } from './types.js';
import { pointedTests } from './worthItems.js';

/** How a presentation shows its wafers' bin maps (`ReportContentOptions.maps`). */
export interface ReportMapOptions {
  /** Hard or soft bins; the data's own (hard when the dies carry them) when absent or when the data has not got them. */
  bins?: 'hard' | 'soft';
  /**
   * Maps to a slide: `'auto'` (as few slides as hold every map at a readable size), or a number, each map as large as that
   * many fit (12 about 180 px, 6 about 230, 2 about 470); 1 is one wafer, large, with its label and the legend.
   */
  perSlide?: 'auto' | 12 | 6 | 2 | 1;
  /** The wafers in the order loaded, or the lowest yield first. */
  order?: 'loaded' | 'lowest';
  /** The Stacked fails map, before the wafers' own maps: at each die position, the wafers on which it fails (a lot only). */
  stacked?: boolean;
  /** The wafers' own maps; off leaves the Stacked fails map alone (a presentation about where on the wafer). Default on. */
  grid?: boolean;
  /** Stacked maps of the largest fail bins, in the Bin breakdown: 0, 3 or 5 (each the app's Stacked hard bins card). */
  binStacks?: 0 | 3 | 5;
}

/** How a presentation shows its test value maps (`ReportContentOptions.valueMaps`). */
export interface ReportValueMapOptions {
  /** One stacked map per test (Stacked test values), or every wafer's map of each test. A wafer has its own map. */
  layout?: 'stacked' | 'every';
  /** How a stacked map combines the wafers: the app's choice (the gallery's aggregation method); mean when absent. */
  method?: AggregationMethod;
}

/** At most this many tests can be named: each adds a slide, or several. */
export const MAX_REPORT_TESTS = 6;

/** A stack's dies as the gallery stacks them: positioned, and not set aside by a filter. */
const stackable = (m: WaferMapResult): Die[] => m.dies.filter((d) => isPositionedDie(d) && !d.filteredOut);

/** The source a stacked map is drawn from: the stack's dies and definition, in the first wafer's frame. */
function stackSource(base: WaferMapResult, dies: Die[], def: TestDef): ReportValueMapSource {
  return {
    wafer: base.wafer, dies, testDefs: [def], passBins: [...base.passBins], ringCount: base.ringCount,
    reticles: base.reticles, dataAxisFlip: base.dataAxisFlip,
  };
}

/** The Stacked fails map of these wafers (`stackFails`), each judged by its own pass bins. */
export function failStackMap(sources: readonly WaferMapResult[]): ReportValueMap | undefined {
  if (sources.length < 2) return undefined;
  const stack = stackFails(sources.map((m) => ({ dies: stackable(m), passBins: m.passBins })));
  if (!stack.dies.some((d) => testValue(d, 0) !== undefined)) return undefined;
  return { kind: 'value-map', mode: 'stackedFails', map: stackSource(sources[0], stack.dies, stack.testDef), test: 0, lotSize: sources.length, aggrMethod: 'countBin' };
}

/** The Stacked test values map of one test (`stackTestValues`), combined as the app combines them. */
export function stackedValueMap(sources: readonly WaferMapResult[], def: TestDef, method: AggregationMethod): ReportValueMap | undefined {
  const stack = stackTestValues(sources.map(stackable), method, def);
  if (!stack.dies.some((d) => testValue(d, 0) !== undefined)) return undefined;
  return { kind: 'value-map', mode: 'stackedValues', map: stackSource(sources[0], stack.dies, stack.testDef), test: 0, lotSize: sources.length, aggrMethod: method };
}

/** Each wafer's Test value map of one test, each with its own colour bar, as the gallery's cards have them. */
export function everyWaferValueMaps(sources: readonly WaferMapResult[], def: TestDef): Array<ReportValueMap | undefined> {
  return sources.map((m) => (m.dies.some((d) => testValue(d, def.testNumber) !== undefined)
    ? { kind: 'value-map', mode: 'value', map: m, test: def.testNumber }
    : undefined));
}

/** The tests a presentation is about when none are chosen: the first few the analysis points at. */
export const POINTED_TESTS = 3;

/**
 * The tests a presentation's one-test charts and value maps are of: the parametric ones chosen; else the tests the
 * analysis points at (`pointedTests`, the rule Insights' Distributions opens on), at most `POINTED_TESTS`.
 */
export function presentationTests(
  testDefs: readonly TestDef[],
  chosen: readonly number[] | undefined,
  items: readonly SynthesisItem[],
  findings: readonly StatsFinding[],
  diesByWafer: readonly (readonly Die[])[],
): TestDef[] {
  const parametric = testDefs.filter(isParametricTest);
  const byNumber = new Map(parametric.map((d) => [d.testNumber, d]));
  const numbers = chosen?.length
    ? chosen.filter((n) => byNumber.has(n)).slice(0, MAX_REPORT_TESTS)
    : pointedTests(items, findings, parametric, diesByWafer, POINTED_TESTS);
  return numbers.map((n) => byNumber.get(n)!);
}

/** A test's name as a heading: its name, and its unit unless the name states it (`nameStatesUnit`: iddq_uA). */
export const testHeading = (def: Pick<TestDef, 'name' | 'unit'>): string => (def.unit && !nameStatesUnit(def.name, def.unit) ? `${def.name} (${def.unit})` : def.name);

/**
 * The test value map sections, one per test, so each test's heading is on its slide: a lot's Stacked test values map (or
 * every wafer's map in a grid labelled by wafer), a wafer's own map.
 */
export function valueMapSections(
  sources: readonly WaferMapResult[],
  labels: readonly string[],
  tests: readonly TestDef[],
  options: ReportValueMapOptions,
): ReportSection[] {
  const lot = sources.length > 1;
  const method = options.method ?? 'mean';
  const legend: ReportBlock = { kind: 'text', style: 'legend', text: lot && options.layout !== 'every'
    ? `Each die position shows the ${method} of its values over the ${sources.length} wafers, as the Stacked test values mode shows it.`
    : 'Each map has its own colour bar: the test\u2019s limits when it has both, else that wafer\u2019s values. ▽ and △ mark values below and above a limit.' };
  return tests.flatMap((def): ReportSection[] => {
    const title = `Test value map — ${testHeading(def)}`;
    if (lot && options.layout === 'every') {
      const figures = everyWaferValueMaps(sources, def).flatMap((figure, i) => (figure ? [{ figure, label: labels[i] }] : []));
      return figures.length ? [{ id: 'value-maps', title, blocks: [{ kind: 'figures', figures, legend: [] }, legend] }] : [];
    }
    const figure = lot ? stackedValueMap(sources, def, method) : everyWaferValueMaps(sources, def)[0];
    if (!figure) return [];
    const what = lot ? `${method} of ${def.name} at each die position over ${sources.length} wafers` : `${def.name} at each die`;
    return [{ id: 'value-maps', title, blocks: [{ kind: 'figure', figure, alt: `Map of the ${what}`, legend: [] }, legend] }];
  });
}

/** The wafers' order for their maps: as loaded, or the lowest yield first (a wafer with no yield last). */
export function mapOrder<T>(entries: readonly T[], yieldOf: (e: T) => number | null, order: ReportMapOptions['order']): T[] {
  if (order !== 'lowest') return [...entries];
  return entries.map((e, i) => ({ e, i, y: yieldOf(e) }))
    .sort((a, b) => (a.y ?? Infinity) - (b.y ?? Infinity) || a.i - b.i).map((x) => x.e);
}

/**
 * Stacked maps of a lot's largest fail bins, each the app's Stacked hard (or soft) bins card for that bin: at each die
 * position, the wafers that had the bin there. `bins` are the fail bins, largest first.
 */
export function binStackMaps(
  sources: readonly WaferMapResult[], bins: ReadonlyArray<{ bin: number; name?: string }>, space: 'hard' | 'soft',
): Array<{ figure: ReportValueMap; label: string }> {
  if (sources.length < 2) return [];
  return bins.map(({ bin, name }) => {
    const dies = aggregateBinCounts(sources.map(stackable) as unknown as DieLike[][], bin, space) as Die[];
    const label = `${space === 'soft' ? 'Soft bin' : 'Hard bin'} ${bin}${name ? ` · ${name}` : ''}`;
    const def: TestDef = { testNumber: 0, name: `Wafers in ${label} (of ${sources.length})` };
    const map = { ...stackSource(sources[0], dies, def), ...(space === 'soft' ? { sbinDefs: [{ bin, name: name ?? '' }] } : { hbinDefs: [{ bin, name: name ?? '' }] }) };
    return { figure: { kind: 'value-map' as const, mode: space === 'soft' ? 'stackedSoftBins' as const : 'stackedBins' as const, map, test: 0, lotSize: sources.length, aggrMethod: 'countBin' }, label };
  });
}
