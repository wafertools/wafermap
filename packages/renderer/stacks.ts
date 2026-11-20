// A lot's stacked maps: one map that combines every wafer at each die position. The one place a stack's dies and its test
// definition are built, for the gallery's stacked plot modes and for a presentation's stacked maps alike, so a stacked map
// reads the same in both. Internal.

import { aggregateFailCounts, aggregateValues, type AggregationMethod, type DieLike } from '../core/aggregates.js';
import type { Die } from '../core/dies.js';
import type { TestDef } from './buildWaferMap.js';
import { derivedFields } from './testLabel.js';

/**
 * One test stacked over the wafers by `method`, at each die position: the dies, with the stacked value at test 0, and the
 * definition a stacked map shows (the test's name, unit and derived marker; its limits are left off, as a stack is not a
 * measurement of one die).
 */
export function stackTestValues(diesByWafer: readonly (readonly Die[])[], method: AggregationMethod, def: TestDef): { dies: Die[]; testDef: TestDef } {
  return {
    dies: aggregateValues(diesByWafer as unknown as DieLike[][], method, def.testNumber) as Die[],
    testDef: { testNumber: 0, name: def.name, unit: def.unit, ...derivedFields(def) },
  };
}

/** The wafers failing at each die position (`aggregateFailCounts`), and the definition its map shows. */
export function stackFails(wafers: ReadonlyArray<{ dies: readonly Die[]; passBins: readonly number[] }>): { dies: Die[]; testDef: TestDef } {
  return {
    dies: aggregateFailCounts(wafers),
    testDef: { testNumber: 0, name: `Wafers failing (of ${wafers.length})` },
  };
}
