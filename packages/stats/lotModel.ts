/**
 * What is true of the wafers of a lot taken together: one place that names each wafer, merges their definitions and says
 * which pass bins and ring count they share. The gallery, the Summary panel, Insights, the reports and the exports all
 * read a lot through this, so they cannot answer the same question differently.
 *
 * Each figure is worked out when it is first read. Make a new model when the wafers change: the gallery fills its list as
 * wafers arrive, so a model kept from before would miss the later ones.
 */
import type { Die } from '../core/dies.js';
import type { Wafer } from '../core/wafer.js';
import { commonPassBins, itemPassBins } from '../core/passBins.js';
import { itemRingCount } from '../core/ringCount.js';
import { waferDisplayLabel, waferIdentityLabel } from '../core/waferLabel.js';
import { mergeBinDefs, resolveBinColorsByWafer, type BinColors } from '../renderer/binColors.js';
import type { BinDef, MetadataFieldDef, TestDef } from '../renderer/buildWaferMap.js';
import { mergeTestDefs, type MergedTestDefs } from './mergeTestDefs.js';

/** A built map, a gallery item or a report map, as far as a lot needs it. */
export interface LotSource {
  label?: string;
  wafer?: Wafer;
  dies?: Die[];
  passBins?: readonly number[];
  ringCount?: number;
  testDefs?: TestDef[];
  hbinDefs?: BinDef[];
  sbinDefs?: BinDef[];
  metadataFields?: MetadataFieldDef[];
}

/** One wafer of the lot. */
export class LotWafer<S extends LotSource = LotSource> {
  constructor(
    readonly source: S,
    /** Its place in the list the lot was given, counting the wafers that are missing from it. */
    readonly index: number,
    private readonly fallback: LotFallback,
  ) {}
  /** Its name on screen, "Wafer 3 (no ID)" when it has none. */
  get label(): string { return waferDisplayLabel(this.source, this.index); }
  /** Its own name, or `undefined`: for places where a position must not read as an ID. */
  get identity(): string | undefined { return waferIdentityLabel(this.source); }
  get wafer(): S['wafer'] { return this.source.wafer; }
  get dies(): Die[] { return this.source.dies ?? []; }
  /** The bins this wafer is judged by; a wafer built with none, and no fallback for it, is refused. */
  get passBins(): readonly number[] { return itemPassBins(this.source, this.fallback.passBins); }
  get ringCount(): number { return itemRingCount(this.source, this.fallback.ringCount); }
}

/** For wafers built without them: the caller's own options, never a built-in default. */
export interface LotFallback { passBins?: readonly number[]; ringCount?: number }

export class LotModel<S extends LotSource = LotSource> {
  /** The wafers present: one still loading, or left out by the filter, is `null` in the list and not here. */
  readonly wafers: ReadonlyArray<LotWafer<S>>;
  private merged?: MergedTestDefs;
  private allDies?: Die[];

  constructor(items: ReadonlyArray<S | null | undefined>, private readonly fallback: LotFallback = {}) {
    this.wafers = items.flatMap((it, i) => (it ? [new LotWafer(it, i, fallback)] : []));
  }

  /** Every wafer's dies, in wafer order. */
  get dies(): Die[] { return this.allDies ??= this.wafers.flatMap(w => w.dies); }

  /** The test definitions, with the numbers left out because the wafers disagree about them. */
  get tests(): MergedTestDefs { return this.merged ??= mergeTestDefs(this.wafers.map(w => w.source)); }

  /**
   * The test definitions, or `undefined` when no wafer has any. An empty list is different: every test was left out
   * because the wafers disagree, and nothing may bring them back by reading test numbers off the dies.
   */
  get testDefs(): TestDef[] | undefined {
    return this.wafers.some(w => w.source.testDefs?.length) ? this.tests.defs : undefined;
  }

  /** The bin definitions, or `undefined` when no wafer has any. */
  get hbinDefs(): BinDef[] | undefined { return someDefs(mergeBinDefs(this.wafers.map(w => w.source.hbinDefs))); }
  get sbinDefs(): BinDef[] | undefined { return someDefs(mergeBinDefs(this.wafers.map(w => w.source.sbinDefs))); }

  /** The pass bins every wafer is judged by, or `undefined` when they differ (or there is no wafer). */
  get passBins(): readonly number[] | undefined { return commonPassBins(this.wafers.map(w => w.passBins)); }

  /** The one ring count of a figure over the lot: the caller's own, else the first wafer's (`ring-count-mixed` names a difference). */
  get ringCount(): number { return this.fallback.ringCount ?? itemRingCount(this.wafers[0]?.source); }

  get metadataFields(): MetadataFieldDef[] | undefined {
    return this.wafers.find(w => w.source.metadataFields?.length)?.source.metadataFields;
  }

  /** The bin colours, each die judged by its own wafer's pass bins. */
  binColors(defs: { hbinDefs?: BinDef[]; sbinDefs?: BinDef[] } = this): BinColors {
    return resolveBinColorsByWafer(this.wafers.map(w => ({ dies: w.dies, passBins: w.passBins })), defs).colors;
  }
}

const someDefs = (defs: BinDef[]): BinDef[] | undefined => (defs.length > 0 ? defs : undefined);
