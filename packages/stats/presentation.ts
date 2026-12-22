// The rules for how a finding, an item or a yield is drawn, shared by the HTML reports and the
// Summary panel. Each surface draws with its own tools (HTML strings, DOM nodes), but what a tier
// is called, how many dots it fills and when a shortfall is tinted are decided here once: two
// copies of those rules is how the panel and the report come to disagree about the same figure.

import type { StatsSeverity } from './types.js';
import { dataColorsFor, shortfallTint } from '../renderer/dataColors.js';
import type { ImpactTier, Synthesis, SynthesisCategory, SynthesisItem } from './synthesis.js';
import { strengthOf } from './synthesisItems.js';

/** The three steps severity and impact are drawn in. */
export type MeterTier = ImpactTier;

export const METER_DOTS = 3;

/** Dots filled for a tier: high 3, medium 2, low 1. Never zero, so the lowest tier is still marked. */
export const filledDots = (tier: MeterTier): number => (tier === 'high' ? 3 : tier === 'medium' ? 2 : 1);

/**
 * A tier as its marks: a finding's severity as dots (●●○), an item's impact as bars (▮▮▯). Two shapes for two scales, so
 * an Unusual finding and a High-impact item, which say different things, never look alike side by side.
 */
export const meterGlyphs = (tier: MeterTier, scale: 'severity' | 'impact'): string => {
  const [on, off] = scale === 'impact' ? ['▮', '▯'] : ['●', '○'];
  const filled = filledDots(tier);
  return on.repeat(filled) + off.repeat(METER_DOTS - filled);
};

/**
 * The one set of level words: every level a reader sees is High, Medium or Low, said with what it measures ("Impact: High",
 * "Strength: Medium"), never a word whose order the reader has to guess. Many readers use English as a second language.
 */
export const LEVEL_WORD: Readonly<Record<MeterTier, string>> = { high: 'High', medium: 'Medium', low: 'Low' };

/**
 * A finding's severity as the level it is shown by: its strength, how clear and how large it is (unusual is high, notable
 * medium, info low). `word` is the full label, `level` the level alone for a place that already says "Strength".
 */
export const SEVERITY_MARK: Readonly<Record<StatsSeverity, { tier: MeterTier; word: string; level: string }>> = {
  unusual: { tier: strengthOf('unusual'), word: `Strength: ${LEVEL_WORD.high}`, level: LEVEL_WORD.high },
  notable: { tier: strengthOf('notable'), word: `Strength: ${LEVEL_WORD.medium}`, level: LEVEL_WORD.medium },
  info: { tier: strengthOf('info'), word: `Strength: ${LEVEL_WORD.low}`, level: LEVEL_WORD.low },
};

/** An item's impact (the share of the lot it affects) as its label: "Impact: High". */
export const impactWord = (tier: MeterTier): string => `Impact: ${LEVEL_WORD[tier]}`;

/** The level alone, for a compact list row under a heading that already says what it measures. */
export const impactShortWord = (tier: MeterTier): string => LEVEL_WORD[tier];

/**
 * Points below the reference at which a figure is tinted, strongest first, and how many standard deviations of the
 * figure's own chance it must also be. Above the reference nothing is tinted.
 */
const SHORTFALL_STEPS: ReadonlyArray<{ points: number; sigma: number; step: 1 | 2 | 3 }> = [
  { points: 4, sigma: 4, step: 3 }, { points: 2, sigma: 3, step: 2 }, { points: 1, sigma: 2, step: 1 },
];

/**
 * How strongly a yield difference is tinted: 0 for none, 1–3 light to strong. Only a shortfall of a
 * point or more is tinted — a lot with nothing wrong has no tint at all, which is how a good lot is
 * recognised. `points` is signed: yield minus its reference.
 *
 * `of` is what the yield rests on: the reference it is read against and its number of dies. With it, a shortfall that
 * so few dies would show by chance is not tinted: 221 dies at 85% move by 2.4 points (one standard deviation) with
 * nothing wrong, 5,000 dies by 0.5.
 */
export function shortfallStep(points: number, of?: { reference: number; dies: number }): 0 | 1 | 2 | 3 {
  const p = of ? Math.max(0, Math.min(1, of.reference / 100)) : 0;
  const chance = of && of.dies > 0 ? 100 * Math.sqrt((p * (1 - p)) / of.dies) : 0;
  return SHORTFALL_STEPS.find((s) => -points >= Math.max(s.points, s.sigma * chance))?.step ?? 0;
}

/**
 * The tint of a shortfall: three steps of the data colour scheme's rating scale, always from its bad side, as an alpha over
 * whatever the surface is (a translucent wash reads on the report's white and on any panel theme alike). Full ink stays
 * on every step. `dataColors` names the scheme (Classic when unnamed).
 */
export { SHORTFALL_ALPHA } from '../renderer/dataColors.js';

/** The CSS colour for a shortfall step. */
export const shortfallColor = (step: 1 | 2 | 3, dataColors?: string): string => shortfallTint(step, dataColorsFor(dataColors));

/** A signed difference in yield points: `+1.2`, `−1.2` (a true minus sign), `0.0`. */
export function formatPoints(points: number): string {
  return `${points > 0 ? '+' : points < 0 ? '−' : ''}${Math.abs(points).toFixed(1)}`;
}

/** A bar's fill as a percentage of a 0–100 scale, kept in range. */
export const barPercent = (percent: number): number => Math.max(0, Math.min(100, percent));

/** The legend sentence for a column of shortfall tints, naming its reference ("the lot", "the wafer"). */
export const shortfallLegend = (reference: string): string =>
  `Bars run 0–100%. A figure is tinted when it is 1, 2 or 4 or more points below ${reference} and by more than chance gives for its number of dies; nothing above it is.`;

/**
 * The categories items are listed under, in the order every surface lists them (panel, Insights, report): fixed, so a
 * reader learns where to look; how much each matters is its importance, not its place.
 */
export const SYNTHESIS_CATEGORIES: ReadonlyArray<{ id: SynthesisCategory; title: string }> = [
  { id: 'groups', title: 'Groups of wafers' },
  { id: 'tests', title: 'Tests outside limits' },
  { id: 'patterns', title: 'Patterns on the wafer' },
  { id: 'sites', title: 'Test sites' },
  { id: 'wafers', title: 'Wafers' },
];

/** A category's title. */
export const categoryTitle = (id: SynthesisCategory): string => SYNTHESIS_CATEGORIES.find(c => c.id === id)!.title;

/**
 * A category's importance, from the items it holds: High when one has Impact High; Medium when one has Impact Medium, or
 * Strength High (a small but clear defect is not left plain); else none. Shown as a word and as the attention tint.
 */
export function categoryImportance(items: readonly Pick<SynthesisItem, 'impact' | 'strength'>[]): 'high' | 'medium' | undefined {
  if (items.some(i => i.impact === 'high')) return 'high';
  if (items.some(i => i.impact === 'medium' || i.strength === 'high')) return 'medium';
  return undefined;
}

/** "Importance: High". */
export const importanceWord = (level: 'high' | 'medium'): string => `Importance: ${LEVEL_WORD[level]}`;

/**
 * An item's levels as one line: its impact, and its strength only when that is not High (Medium or Low is the caution
 * worth reading; High, and a count against limits, need no word). A group too small to confirm reads "Confidence: Low".
 */
export const itemLevels = (it: Pick<SynthesisItem, 'impact' | 'strength'>, possible = false): string =>
  `${impactWord(it.impact)}${possible ? ` · Confidence: ${LEVEL_WORD.low}` : it.strength && it.strength !== 'high' ? ` · Strength: ${LEVEL_WORD[it.strength]}` : ''}`;

const IMPACT_RANK: Record<MeterTier, number> = { high: 0, medium: 1, low: 2 };

/** One category with its items: by impact (High first, each level in rank order), then groups too small to confirm. */
export interface SynthesisCategoryGroup {
  id: SynthesisCategory;
  title: string;
  importance?: 'high' | 'medium';
  items: Array<{ item: SynthesisItem; band: 'large' | 'possible' | 'small' }>;
}

/** A synthesis as its categories, in order, empty ones left out. */
export function synthesisByCategory(s: Synthesis): SynthesisCategoryGroup[] {
  const all = [
    ...[...s.items, ...(s.also?.items ?? [])].map(item => ({ item, band: 'large' as const })),
    ...(s.possible ?? []).map(item => ({ item, band: 'possible' as const })),
    ...(s.small ?? []).map(item => ({ item, band: 'small' as const })),
  ];
  return SYNTHESIS_CATEGORIES.map(c => {
    // Impact first: an item that moves values and one that costs dies are tiered on their own steps, so rank alone would
    // list the levels out of order. The sort is stable, so each level keeps its rank order.
    const mine = all.filter(x => x.item.category === c.id);
    const items = [
      ...mine.filter(x => x.band !== 'possible').sort((a, b) => IMPACT_RANK[a.item.impact] - IMPACT_RANK[b.item.impact]),
      ...mine.filter(x => x.band === 'possible'),
    ];
    const importance = categoryImportance(items.filter(x => x.band !== 'possible').map(x => x.item));
    return { id: c.id, title: c.title, ...(importance ? { importance } : {}), items };
  }).filter(c => c.items.length > 0);
}

/**
 * What an item costs, as its one line in Worth a look (the Summary panel and the report): dies lost, the shift and the
 * dies it moves, or a shape's own size; nothing when its few words already end with its dies ("Ring 4 (edge): pass
 * rate, 275 dies"). A group too small to confirm says so instead. The one copy, so the panel and the report agree.
 */
export function itemCostText(it: Pick<SynthesisItem, 'kind' | 'measure' | 'affected' | 'diesLost' | 'brief' | 'shape'>, possible = false): string {
  if (possible) return `Confidence: ${LEVEL_WORD.low}: too few wafers to confirm`;
  if (it.shape) return it.measure;
  const extra = it.measure && !/dies?$/.test(it.measure) && !/%$/.test(it.measure) ? it.measure : '';
  if (/\d dies?$/.test(it.brief)) return extra;
  if (it.kind === 'signal') return `${/σ$/.test(it.measure) ? `${it.measure} shift` : it.measure}${it.affected >= 1 ? ` on ≈ ${Math.round(it.affected).toLocaleString('en-GB')} dies` : ''}`;
  return it.diesLost >= 1 ? `≈ ${Math.round(it.diesLost).toLocaleString('en-GB')} dies${extra ? ` · ${extra}` : ''}` : it.measure;
}

/** Worth a look's order: High, then Medium, then Low, each by what it affects. */
export const worthOrder = (a: Pick<SynthesisItem, 'impact' | 'affected'>, b: Pick<SynthesisItem, 'impact' | 'affected'>): number =>
  IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact] || b.affected - a.affected;
