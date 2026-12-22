// The sections a presentation adds to the report's own: What was compared, What divides yield, Tests behind each bin, Test
// sites, and the sentence each Overview group opens with. Each is the Overview's own figures and words (stats/overview.ts,
// stats/commonality.ts), as tables and text for any writer; the Summary report shows them too, as text and tables.

import type { WaferMetadata } from '../core/metadata.js';
import type { Die } from '../core/dies.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import { plainBinTerms } from '../renderer/fmt.js';
import { testLabel } from '../renderer/testLabel.js';
import { buildFacetTable, type FacetCuration } from './facets.js';
import { CONFIDENCE_LABEL, commonalityConfidence, commonalityFieldNames, commonalitySentence, groupCommonalityRows, measureLabel, rankCommonality } from './commonality.js';
import {
  binsSentence, siteFailRates, testsBehindBins, testsSentence, whereSentence, whySentence, yieldSentence,
  type OverviewGroup, type OverviewSentence, type WaferDies,
} from './overview.js';
import type { ReportBadge, ReportBlock, ReportCell, ReportFigure, ReportSection, ReportSwatch } from './reportBlocks.js';
import { findingDiesByWafer } from './filterFindings.js';
import { LEVEL_WORD, itemCostText } from './presentation.js';
import { isShapeItem, synthesisKey } from './synthesis.js';
import { worthItems } from './worthItems.js';
import { slideSentence } from './reportDeck.js';
import type { StatsFinding } from './types.js';
import { ITEM_GROUP } from './overview.js';
import { listInWords } from '../core/utils.js';
import type { Synthesis, SynthesisItem } from './synthesis.js';

/** What the analysis compared, those that found nothing included: the panel's Lot details line, as a section. */
export function comparedSection(synthesis: Synthesis): ReportSection {
  // Alone on its slide, what was compared is the slide's sentence.
  return { id: 'compared', title: 'What was compared', blocks: [{ kind: 'text', style: 'headline', text: plainBinTerms(synthesis.checked) }] };
}

/** What divides yield: the Overview's Why table, a row per field (fields grouping the wafers identically are one row). */
export function dividesSection(
  wafers: ReadonlyArray<{ metadata?: WaferMetadata; dies: readonly Die[]; passBins: readonly number[] }>,
  attributes: Record<string, FacetCuration> | undefined,
): ReportSection | undefined {
  if (wafers.length < 4) return undefined;
  const fields = buildFacetTable(wafers.map((w) => ({ metadata: w.metadata })), { facetableOnly: true, ...(attributes ? { curation: attributes } : {}) })
    .filter((f) => f.splittable).map((f) => ({ key: f.key, label: f.label }));
  if (!fields.length) return undefined;
  const result = rankCommonality(wafers, fields, attributes);
  if (!result.rows.length) return undefined;
  const rows = groupCommonalityRows(result.rows, result.tied).map((f): ReportCell[] => {
    const r = f.primary;
    return [
      commonalityFieldNames(f.fields),
      `${measureLabel(r.measure)}${r.allowedFor ? `, allowing for ${r.allowedFor.map((a) => a.label).join(', ')}` : ''}`,
      commonalitySentence(r),
      CONFIDENCE_LABEL[commonalityConfidence(r.pAdjusted)],
    ];
  });
  return {
    id: 'divides', title: 'What divides yield', blocks: [
      { kind: 'table', headers: ['Field', 'Measure', 'Effect', 'Confidence'], rows, slide: { noun: 'fields' } },
      { kind: 'text', style: 'legend', text: 'Each wafer field, compared for yield and the most common fail bins with each wafer as one value; the clearest first. Confidence is High when q is under 0.05, Medium under 0.2, else Low.' },
    ],
  };
}

/** Tests behind each bin: the Overview's Bins table. */
export function binsByTestSection(wafers: readonly WaferDies[], defs: readonly TestDef[]): ReportSection | undefined {
  const t = testsBehindBins(wafers, defs);
  if (!t) return undefined;
  const bin = t.field === 'sbin' ? 'Soft bin' : 'Bin';
  return {
    id: 'bins-by-test', title: 'Tests behind each bin', blocks: [
      {
        kind: 'table', headers: ['Test', ...t.bins.map((b) => `${bin} ${b}`), 'Dies'],
        rows: t.rows.map((r) => [testLabel(r.test.def, r.test.def.testNumber), ...r.counts.map((n) => ({ text: n ? n.toLocaleString('en-GB') : '·', numeric: true })), { text: r.total.toLocaleString('en-GB'), numeric: true }]),
        slide: { rank: { column: t.bins.length + 1, worst: 'high' }, noun: 'tests', describe: t.bins.length + 1 },
      },
      { kind: 'text', style: 'legend', text: `Dies in each fail bin that fail each test; a die that fails several tests counts under each.${t.more ? ` ${t.more} more tests fail dies.` : ''}` },
    ],
  };
}

/** Test sites: each site's yield and each test's fail rate there, a site far above the others flagged (the Overview's Where table). */
export function sitesSection(wafers: readonly WaferDies[], defs: readonly TestDef[]): ReportSection | undefined {
  const r = siteFailRates(wafers, defs);
  if (!r) return undefined;
  const pct = (v: number): string => `${v.toFixed(1)}%`;
  return {
    id: 'sites', title: 'Test sites', blocks: [
      {
        kind: 'table', headers: ['Test', ...r.sites.map((s) => `Site ${s}`)],
        rows: [
          ['Yield', ...r.yields.map((y) => ({ text: pct(y), numeric: true }))],
          ...r.rows.map((row) => [testLabel(row.test.def, row.test.def.testNumber), ...row.rates.map((v, k) => ({ text: pct(v), numeric: true, ...(row.flagged[k] ? { flag: true as const } : {}) }))]),
        ],
        // In the table's order (Yield first, then the tests failing most), every flagged test kept.
        slide: { noun: 'tests' },
      },
      { kind: 'text', style: 'legend', text: 'The share of each site’s dies that fail each test. A marked rate is more than 2.5 times the other sites’ and at least 2 points above it.' },
    ],
  };
}

/** What each group's opening sentence is worked out from. */
export interface GroupSentenceInputs {
  /** Worth a look's items; undefined when there is no analysis. */
  items: readonly SynthesisItem[] | undefined;
  wafers: readonly WaferDies[];
  /** Each wafer's label and yield (a lot only). */
  yields?: ReadonlyArray<{ label: string; yieldPercent: number }>;
  specYield?: ReadonlyArray<{ label: string; failLowDies: number; failHighDies: number; totalDies: number }>;
}

/** The sentence each Overview group opens with, as the Overview says it. */
export function groupSentence(group: OverviewGroup, input: GroupSentenceInputs): OverviewSentence | null {
  switch (group) {
    case 'yield': return yieldSentence(input.items ?? [], input.yields ?? []);
    case 'bins': return binsSentence(input.wafers);
    case 'tests': return testsSentence(input.specYield);
    case 'where': return whereSentence(input.items, true);
    case 'why': return whySentence(input.items);
  }
}

/**
 * The sections with each group's sentence at the start of its first section, as the Overview opens each group: the
 * reader meets the group's point before its tables.
 */
export function withGroupSentences(
  sections: ReportSection[], groupOf: (s: ReportSection) => OverviewGroup | undefined, input: GroupSentenceInputs,
): ReportSection[] {
  const seen = new Set<OverviewGroup>();
  return sections.map((s) => {
    const g = groupOf(s);
    if (!g || seen.has(g)) return s;
    seen.add(g);
    const sentence = groupSentence(g, input);
    return sentence ? { ...s, blocks: [{ kind: 'text', style: 'headline', text: sentence.text }, ...s.blocks] } : s;
  });
}

/** Worth a look with only the items of these groups (a presentation about some of them); all of them when `groups` is absent. */
/**
 * What a presentation about some Overview groups says when Worth a look has nothing of them: exactly that, and no more,
 * so it never contradicts a slide that shows a weaker signal ("Worth a look lists nothing about the bins.").
 */
const TOPIC_WORDS: Readonly<Record<OverviewGroup, string>> = {
  yield: 'the yield', bins: 'the bins', tests: 'the tests', where: 'where on the wafer dies fail', why: 'what divides yield',
};

export function synthesisForGroups(synthesis: Synthesis, groups: readonly OverviewGroup[] | undefined): Synthesis {
  if (!groups) return synthesis;
  const keep = (it: SynthesisItem): boolean => groups.includes(ITEM_GROUP[it.category]);
  const items = synthesis.items.filter(keep);
  const any = items.length || synthesis.also?.items.some(keep) || synthesis.small?.some(keep);
  // Nothing of these groups stands out: said, as Worth a look says it when nothing at all does.
  const nothing = any ? synthesis.nothing : `Worth a look lists nothing about ${listInWords(groups.map((g) => TOPIC_WORDS[g]))}.`;
  return {
    ...synthesis, items, ...(nothing ? { nothing } : {}),
    ...(synthesis.also ? { also: { ...synthesis.also, items: synthesis.also.items.filter(keep) } } : {}),
    ...(synthesis.small ? { small: synthesis.small.filter(keep) } : {}),
    ...(synthesis.possible ? { possible: synthesis.possible.filter(keep) } : {}),
  };
}

/**
 * The sections in their chosen order, finished: Worth a look leaves its headline to the lot at a glance and its "what was
 * compared" line to What was compared when those are in the report, so neither is said twice; each Overview group opens
 * with its sentence.
 */
export function finishSections(
  sections: ReportSection[], groupOf: (s: ReportSection) => OverviewGroup | undefined, inputs: GroupSentenceInputs | undefined,
): ReportSection[] {
  const ids = new Set(sections.map((s) => s.id));
  // With Worth a look in, what was compared is its closing line, and the Low items are in its list.
  const out = sections.filter((s) => !(ids.has('highlights') && (s.className === ALSO_SEEN || s.id === 'compared'))).map((s) => (s.id !== 'highlights' ? s : {
    // With the items' own slides, Worth a look lists them by name: each item's sentence is on its slide.
    ...s, blocks: s.blocks.map((b) => (b.kind === 'synthesis' ? { ...b, headline: !ids.has('summary'), checked: true, ...(ids.has('items') ? { brief: true } : {}) } : b)),
  }));
  return inputs ? withGroupSentences(out, groupOf, inputs) : out;
}

// ── Worth a look, item by item ──────────────────────────────────────────────────

/** How the item-by-item section shows Worth a look (`ReportContentOptions.items`). */
export interface ReportItemsOptions {
  /** The items with a slide each, the costliest first: 5, 10 or every one. Default 10. */
  count?: 5 | 10 | 'all';
  /** The items of Low importance: in one table after the others ("Also seen"), or left out. Default the table. */
  low?: 'table' | 'omit';
  /** Maps of the dies each item is about, beside its chart. Default on. */
  maps?: boolean;
}

/** Marks the section of the Low items listed together: left out when Worth a look, which lists them, is in too. */
const ALSO_SEEN = 'also-seen';

/** An item's sentence for its slide: its short one (`reason`); the slide deck keeps any sentence to two lines. */
const itemSentence = (item: SynthesisItem): string => (item.reason.length <= item.text.length ? item.reason : item.text);

/** The most maps beside an item's chart. */
const ITEM_MAPS = 6;

/** What the item-by-item section draws its maps from: the lot's wafers as the report knows them, index-aligned. */
export interface ItemMapSources<M> {
  /** Each wafer's built map, by wafer index (absent where the report has none). */
  maps: ReadonlyArray<M | undefined>;
  labels: readonly string[];
  /** Each wafer's yield, for putting the worst first. */
  yields: ReadonlyArray<number | null>;
  /** Each wafer's own findings. */
  waferFindings: (waferIndex: number) => readonly StatsFinding[] | undefined;
  /** A bin map of wafer `i`, its `outline` dies outlined. */
  binMap: (i: number, outline: readonly string[]) => ReportFigure | undefined;
  /** The Stacked fails map of the lot, `outline` outlined (a lot only). */
  stackedFails?: (outline: readonly string[]) => ReportFigure | undefined;
  /** The value map of a test: stacked over a lot, a wafer's own. */
  valueMap?: (testNumber: number) => ReportFigure | undefined;
  legend: ReportSwatch[];
}

/** The maps that show an item's dies: the wafers it is on, worst first, its dies outlined; or one map for the lot. */
function itemMaps<M>(item: SynthesisItem, findings: ReadonlyMap<string, StatsFinding>, src: ItemMapSources<M>): Array<{ figure: ReportFigure; label: string }> {
  const lot = src.maps.length > 1;
  const t = item.target;
  const finding = t.kind === 'finding' ? findings.get(t.id) : t.kind === 'wafer' ? src.waferFindings(t.waferIndex)?.find((f) => f.id === t.findingId) : undefined;
  // An item about a test: the test's values, where the item is about values rather than dies.
  if (!finding || finding.variable.kind === 'test') {
    const test = item.testNumbers[0] ?? (t.kind === 'test' ? t.testNumber : undefined);
    const fig = test !== undefined ? src.valueMap?.(test) : undefined;
    return fig ? [{ figure: fig, label: '' }] : [];
  }
  if (t.kind === 'wafer') {
    const keys = (finding.highlight as { dieKeys?: string[] }).dieKeys ?? [];
    const fig = src.binMap(t.waferIndex, keys);
    return fig ? [{ figure: fig, label: src.labels[t.waferIndex] ?? '' }] : [];
  }
  const covered = findingDiesByWafer(finding, src.waferFindings);
  if (!lot) {
    const keys = covered.byWafer.get(-1) ?? covered.byWafer.get(0) ?? [];
    const fig = src.binMap(0, keys);
    return fig ? [{ figure: fig, label: '' }] : [];
  }
  const onWafers = covered.allWafers ? src.maps.length : covered.byWafer.size;
  // On (nearly) every wafer: one map of the lot, its dies outlined.
  if (onWafers >= 0.8 * src.maps.length && src.stackedFails) {
    const keys = covered.byWafer.get(-1) ?? [...covered.byWafer.values()][0] ?? [];
    const fig = src.stackedFails(keys);
    if (fig) return [{ figure: fig, label: `Stacked fails · ${src.maps.length} wafers` }];
  }
  const wafers = [...covered.byWafer.keys()].filter((i) => i >= 0)
    .sort((a, b) => (src.yields[a] ?? Infinity) - (src.yields[b] ?? Infinity)).slice(0, ITEM_MAPS);
  return wafers.flatMap((i) => {
    const fig = src.binMap(i, covered.byWafer.get(i) ?? []);
    const y = src.yields[i];
    return fig ? [{ figure: fig, label: `${src.labels[i] ?? ''}${y === null || y === undefined ? '' : ` · ${y.toFixed(1)}%`}` }] : [];
  });
}

/** The wafers an item is on, for its line ("10 of 25 wafers"): its finding's, or its group's. */
function wafersOf(item: SynthesisItem, findings: ReadonlyMap<string, StatsFinding>): number | undefined {
  const t = item.target;
  if (t.kind === 'group') return t.waferIndices?.length;
  if (t.kind === 'wafer') return 1;
  const f = t.kind === 'finding' ? findings.get(t.id) : undefined;
  return f?.highlight.kind === 'wafer' ? f.highlight.waferIndices.length : undefined;
}

/**
 * Worth a look, item by item: a section per item (its sentence, its levels and cost, its chart beside the maps of its dies,
 * the findings it rests on), High and Medium and every shape on the wafer, the costliest first; then the Low ones in one
 * table. `synthesis` is the report's Worth a look (only the groups the presentation is about).
 */
export function itemsSections<M>(
  synthesis: Synthesis, findings: readonly StatsFinding[], totalWafers: number | undefined,
  src: ItemMapSources<M>, options: ReportItemsOptions, scope: string,
): ReportSection[] {
  const all = worthItems(synthesis);
  const shownAll = all.filter((it) => it.impact !== 'low' || isShapeItem(it));
  const shown = options.count === 'all' ? shownAll : shownAll.slice(0, options.count ?? 10);
  const rest = all.filter((it) => !shown.includes(it));
  // Nothing of the presentation's topics stands out: that is its message, on a slide of its own.
  if (!all.length) return synthesis.nothing ? [{ id: 'items', title: 'Worth a look', blocks: [{ kind: 'text', style: 'headline', text: synthesis.nothing }] }] : [];
  const byId = new Map(findings.map((f) => [f.id, f]));
  const sections: ReportSection[] = shown.map((item) => {
    const n = wafersOf(item, byId);
    const cost = itemCostText(item);
    // Its levels and reach as labels, each level in its colour; the cost too unless the sentence already says it (a
    // pattern's shape). The findings it rests on are the Findings slide's, and the Summary report's, not a slide of each item's.
    const badges: ReportBadge[] = [
      { text: `Importance ${LEVEL_WORD[item.impact]}`, tone: item.impact },
      ...(item.strength ? [{ text: `Strength ${LEVEL_WORD[item.strength]}`, tone: item.strength }] : []),
      ...(n !== undefined && totalWafers ? [{ text: `${n} of ${totalWafers} wafers` }] : []),
      ...(cost && !itemSentence(item).includes(cost) ? [{ text: cost }] : []),
    ];
    const maps = options.maps === false ? [] : itemMaps(item, byId, src);
    const blocks: ReportBlock[] = [
      // Its short sentence (`reason`): the slide's chart and maps say the rest, which the Summary report has in full.
      { kind: 'text', style: 'headline', text: plainBinTerms(itemSentence(item)) },
      { kind: 'badges', badges },
      { kind: 'evidence', chart: { kind: 'plot', key: synthesisKey(item), spec: item.chart }, maps, legend: maps.some((m) => m.figure.kind === 'bin-map') ? src.legend : [] },
    ];
    return { id: 'items', title: plainBinTerms(item.brief), blocks };
  });
  // One or two Low items: named in one sentence, the slide's message, when it fits two lines; else listed.
  // Only when every one is Low is the sentence about Low items: those left out by a count may be High or Medium.
  const named = `Also seen${rest.every((it) => it.impact === 'low') ? ', of Low importance' : ''}: ${rest.map((it) => plainBinTerms(it.brief)).join('; ')}.`;
  if (rest.length && rest.length <= 2 && options.low !== 'omit' && slideSentence(named) === named) {
    sections.push({ id: 'items', title: 'Also seen', className: ALSO_SEEN, blocks: [{ kind: 'text', style: 'headline', text: named }] });
  } else if (rest.length && options.low !== 'omit') {
    const low: Synthesis = { ...synthesis, items: rest, also: undefined, small: undefined, possible: undefined, nothing: undefined };
    sections.push({ id: 'items', title: 'Also seen', className: ALSO_SEEN, blocks: [{ kind: 'synthesis', synthesis: low, anchorFor: () => undefined, headline: false, checked: false, brief: true }] });
  }
  return sections;
}
