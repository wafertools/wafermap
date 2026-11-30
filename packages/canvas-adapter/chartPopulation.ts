// The populations a drilldown chart can be opened on — built in ONE place, so
// the map, the gallery card and the Insights charts describe "this wafer" and
// "these selected dies" identically.
//
// Deliberately not in drilldown.ts: that module is loaded on first use (it
// carries chart panels), while these are built at the moment of the gesture —
// a snapshot, before the lazy import resolves and the selection can change.

import { getDieKey, type Die } from '../core/dies.js';
import type { Wafer } from '../core/wafer.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import type { StatsFinding } from '../stats/types.js';

/** One wafer's share of a population. */
export interface DrilldownItem {
  /** The wafer's display label. */
  label: string;
  dies: Die[];
  waferIndex?: number;
  /** The wafer's geometry and metadata, when the gesture knew it — a table of these dies
   *  uses it for ring/quadrant and for the lot and product columns. */
  wafer?: Wafer;
  /** This wafer's own pass bins (the result's, never a default): every yield a chart or table of these dies states judges by them. */
  passBins: readonly number[];
  /** This wafer's own ring count (the result's, never a default): a ring or quadrant of these dies is the map's ring. */
  ringCount: number;
}

/** A population a chart can be opened on. */
export interface DrilldownSource {
  /** One entry per wafer the population spans. A snapshot: the chart keeps
   *  these dies whatever happens to the selection afterwards. */
  items: DrilldownItem[];
  /** Who the dies are, read after a count — `"selected on W03"`, `"on W03"`. */
  population: string;
  testDefs: TestDef[] | undefined;
  /** The test on screen where the gesture happened — a chart that shows one
   *  test at a time opens on it. */
  activeTest?: number;
  /** Set when the dies are not measured dies (a lot stack's per-position
   *  aggregates): every chart is then unavailable, with this as the reason. */
  notMeasuredReason?: string;
  /**
   * For a selection on one wafer: that wafer's other dies, so the selection can be charted against them. Absent for
   * anything else (a whole wafer, several wafers, a bin). Like `items`, a snapshot.
   */
  rest?: DrilldownItem;
}

export const LOT_STACK_REASON = 'This map stacks a lot: its dies are per-position aggregates, not measured dies';

interface WaferFacts {
  /** The wafer's real identity, if it has one — never a positional stand-in,
   *  which would read as an ID ("Wafer 3 (no ID)") in a chart title. */
  waferLabel: string | undefined;
  testDefs: TestDef[] | undefined;
  isLotStack?: boolean;
  activeTest?: number;
  waferIndex?: number;
  wafer?: Wafer;
  /** The wafer's pass bins, from its built result. */
  passBins: readonly number[];
  /** The wafer's ring count, from its built result. */
  ringCount: number;
}

function make(dies: Die[], population: string, f: WaferFacts): DrilldownSource {
  return {
    items: [{ label: f.waferLabel ?? 'this wafer', dies, waferIndex: f.waferIndex, wafer: f.wafer, passBins: f.passBins, ringCount: f.ringCount }],
    population,
    testDefs: f.testDefs,
    activeTest: f.activeTest,
    notMeasuredReason: f.isLotStack ? LOT_STACK_REASON : undefined,
  };
}

/** Dies the user selected on one wafer's map, with the wafer's other dies (`all` less the selection) as `rest`. */
export function selectionPopulation(selected: Die[], f: WaferFacts, all?: readonly Die[]): DrilldownSource {
  const source = make(selected, f.waferLabel ? `selected on ${f.waferLabel}` : 'selected', f);
  if (!all || f.isLotStack) return source;
  const chosen = new Set(selected.map(d => getDieKey(d)));
  const others = all.filter(d => !chosen.has(getDieKey(d)));
  if (others.length === 0) return source;
  const item = source.items[0];
  return { ...source, rest: { ...item, dies: others } };
}

/** Every die of one wafer. */
export function waferPopulation(dies: Die[], f: WaferFacts): DrilldownSource {
  return make(dies, f.waferLabel ? `on ${f.waferLabel}` : 'on this wafer', f);
}

/** Where a finding is, for a drilldown title: "in Ring 4 (edge)", "in the edge-local pattern". */
export function findingPlace(finding: StatsFinding): string {
  const left = finding.comparison.left;
  return finding.variable.kind === 'spatialPattern' ? `in the ${left.toLowerCase()} pattern` : `in ${left}`;
}
