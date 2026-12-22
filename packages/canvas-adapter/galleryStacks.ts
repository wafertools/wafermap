/**
 * The cards of a stacked plot mode: the lot's wafers laid over one another, one card per bin or per test. Works out
 * what the cards hold; the gallery draws them as it draws any other card.
 */
import { aggregateBinCounts } from '../core/aggregates.js';
import type { AggregationMethod } from '../core/aggregates.js';
import { hasPosition } from '../core/dies.js';
import type { Die } from '../core/dies.js';
import { itemPassBins } from '../core/passBins.js';
import { requireRingCount } from '../core/ringCount.js';
import { getUniqueTestNumbers } from '../renderer/buildView.js';
import type { PlotMode } from '../renderer/buildView.js';
import { isParametricTest } from '../renderer/buildWaferMap.js';
import { stackFails, stackTestValues } from '../renderer/stacks.js';
import { markedTestLabel, testLabel } from '../renderer/testLabel.js';
import { analyzeWaferMap } from '../stats/analyzeWaferMap.js';
import { commonMetadata } from '../stats/facets.js';
import { LotModel } from '../stats/lotModel.js';
import type { StatsSummary } from '../stats/types.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';

/**
 * One card per bin (`stackedBins`, `stackedSoftBins`) or test (`stackedValues`), or one for the wafers that fail at each
 * position (`stackedFails`). Empty when these wafers cannot be stacked: no wafer, or different ring counts or pass bins.
 */
export function buildStackedItems(
  mode: PlotMode, resolvedItems: readonly WaferMapDisplayItem[], method: AggregationMethod,
): WaferMapDisplayItem[] {
  if (!resolvedItems.length) return [];
  // Stacking combines wafers' values at "the same physical die" — a
  // position-only concept. Unpositioned dies have no cross-wafer position
  // identity to stack by, so they're excluded from these cards.
  const allDies   = resolvedItems.map(item => item.dies.filter(hasPosition).filter(d => !d.filteredOut));
  const baseWafer = resolvedItems[0].wafer;
  const lotSize   = resolvedItems.length;
  const stackLot  = new LotModel(resolvedItems);
  // A stack's rings are the wafers' rings, so wafers built with different ring counts are not stacked.
  const ringCounts = new Set(resolvedItems.map(it => requireRingCount(it, 'renderWaferGallery')));
  if (ringCounts.size !== 1) return [];
  const stackRingCount = [...ringCounts][0];

  // Wafer object for stacked analysis: only the fields every stacked wafer shares (the lot, the product), and never a
  // wafer's own identity, so neither the header nor the Summary panel names one wafer's split, temperature or ID as the
  // stack's.
  const stackedWafer = baseWafer.metadata
    ? { ...baseWafer, metadata: (({ wafer: _w, waferId: _id, ...rest }) => rest)(commonMetadata(resolvedItems.map(it => ({ metadata: it.wafer.metadata ?? undefined }))) as Record<string, unknown>) as typeof baseWafer.metadata }
    : baseWafer;

  // Fails: each wafer judged by its OWN pass bins, so wafers built with different pass bins still stack (a die fails
  // on each or it does not). One card. Analysed on its count, like a bin-count card (see analyzeCountStack below).
  if (mode === 'stackedFails') {
    const stack = stackFails(resolvedItems.map((it, i) => ({ dies: allDies[i], passBins: itemPassBins(it) })));
    const passBins = [...itemPassBins(resolvedItems[0])];
    const summary = analyzeWaferMap({ wafer: stackedWafer, dies: stack.dies, passBins, ringCount: stackRingCount, testDefs: [stack.testDef] }, { testNumbers: [0] });
    return [{
      wafer: stackedWafer, dies: stack.dies, passBins, ringCount: stackRingCount, testDefs: [stack.testDef],
      label: `Wafers failing · ${lotSize} wafers`, isLotStack: true, aggrMethod: 'countBin', lotSize,
      statsSummary: { ...summary, stats: { ...summary.stats, isLotStack: true, aggregationMethod: 'countBin', lotSize } },
    }];
  }

  // The other stacks are judged by the pass bins their wafers share. Wafers built with different pass bins have no one
  // verdict to stack by (bin 1 can pass on one and fail on another), so nothing is stacked rather than judged by a guess.
  const stackPassBins = stackLot.passBins;
  if (!stackPassBins) return [];

  // Patch isLotStack / aggregationMethod / lotSize onto a summary produced from
  // aggregated dies — analyzeWaferMap can't infer these from the die data alone.
  function asLotStackSummary(
    summary: StatsSummary,
    aggregationMethod: string,
  ): StatsSummary {
    return {
      ...summary,
      stats: { ...summary.stats, isLotStack: true, aggregationMethod, lotSize } };
  }

  // A bin-count card is analysed on its count, the scalar the card draws (test 0),
  // not on the bin every die carries so the hover can name it (stackBinsAreData).
  // The card is not a built map, so the analysis rebuilds it and would not know it
  // is a stack: the stamped bins are left out of its input instead. Read as bins,
  // a bin on 5% of the dies would be every die failing, a near-full pattern.
  function analyzeCountStack(dies: Die[], countName: string): StatsSummary {
    const counted = dies.map(d => ({ ...d, hbin: undefined, sbin: undefined }));
    return analyzeWaferMap(
      { wafer: stackedWafer, dies: counted, passBins: [...stackPassBins!], ringCount: stackRingCount,
        testDefs: [{ testNumber: 0, name: countName }] },
      { testNumbers: [0] });
  }

  if (mode === 'stackedValues') {
    // Collect testDefs from items (now on WaferMapResult, not sharedOpts).
    // Functional tests are excluded: mean/median/σ of a pass/fail outcome is
    // meaningless. (A dedicated stacked functional representation — per-position
    // fail count across the lot, countBin-style — is a deferred enhancement.)
    const itemDefs = stackLot.testDefs;
    let defs = itemDefs?.filter(isParametricTest);
    // `undefined` (nobody supplied defs) may fall through to discovery below;
    // an empty ARRAY means reconciliation withheld everything, and stacking
    // discovered numbers would pool the very measurements it withheld.
    if (itemDefs !== undefined && defs?.length === 0) return [];

    // If no testDefs on items at all, discover unique test numbers from the actual
    // data (untyped keys default to parametric). Never falls back when defs exist
    // but are all functional — that would resurrect legacy 0/1-encoded functional
    // values as parametric stacks.
    if (!itemDefs?.length) {
      const uniqueNums = getUniqueTestNumbers(stackLot.dies);

      defs = uniqueNums.map(tn => ({ testNumber: tn, name: testLabel(undefined, tn) }));
    }
    if (!defs?.length) return [];

        return defs.map(def => {
      // The stack and the definition its card shows (`stackTestValues`, shared with a presentation's stacked maps).
      const { dies, testDef: cardTestDef } = stackTestValues(allDies, method, def);
      return {
        wafer: stackedWafer,
        dies,
        passBins: [...stackPassBins],
        ringCount: stackRingCount,
        testDefs: [cardTestDef],
        label: `${markedTestLabel(def, def.testNumber)} · ${method}`,
        isLotStack: true,
        aggrMethod: method,
        lotSize,
        statsSummary: asLotStackSummary(
          analyzeWaferMap({ wafer: stackedWafer, dies, passBins: [...stackPassBins], ringCount: stackRingCount, testDefs: [cardTestDef] }, { testNumbers: [0] }),
          method,
        ) };
    });
  }

  if (mode === 'stackedBins') {
    let defs = stackLot.hbinDefs;
    if (!defs) {
      const uniqueBins = [...new Set(resolvedItems.flatMap(it =>
        it.dies.map(d => d.hbin).filter((b): b is number => b != null)
      ))].sort((a, b) => a - b);
      defs = uniqueBins.map(b => ({ bin: b, name: `Bin ${b}` }));
    }

    return defs.map(def => {
      const dies = aggregateBinCounts(allDies, def.bin, 'hard') as Die[];
      const itemHbinDefs = [{ bin: def.bin, name: def.name }];
      return {
        wafer: stackedWafer,
        dies,
        passBins: [...stackPassBins],
        ringCount: stackRingCount,
        hbinDefs: itemHbinDefs,
        label: `${def.bin} · ${def.name}`,
        isLotStack: true,
        aggrMethod: 'countBin',
        lotSize,
        statsSummary: asLotStackSummary(analyzeCountStack(dies, `Wafers in hard bin ${def.bin}`), 'countBin') };
    });
  }

  if (mode === 'stackedSoftBins') {
    let defs = stackLot.sbinDefs;
    if (!defs) {
      const uniqueBins = [...new Set(resolvedItems.flatMap(it =>
        it.dies.map(d => d.sbin).filter((b): b is number => b != null)
      ))].sort((a, b) => a - b);
      defs = uniqueBins.map(b => ({ bin: b, name: `Bin ${b}` }));
    }

    return defs.map(def => {
      const dies = aggregateBinCounts(allDies, def.bin, 'soft') as Die[];
      const itemSbinDefs = [{ bin: def.bin, name: def.name }];
      return {
        wafer: stackedWafer,
        dies,
        passBins: [...stackPassBins],
        ringCount: stackRingCount,
        sbinDefs: itemSbinDefs,
        label: `${def.bin} · ${def.name}`,
        isLotStack: true,
        aggrMethod: 'countBin',
        lotSize,
        statsSummary: asLotStackSummary(analyzeCountStack(dies, `Wafers in soft bin ${def.bin}`), 'countBin') };
    });
  }

  return [];
}
