// The ready-made presentations, derived from the sections' Overview groups (reportSections.ts) rather than listed: What
// stands out; one per Overview group (Yield, Bins, Tests, Where, Why), each its group's sections and the charts its Overview
// section shows; Test report; Full report. And their combination, for a host that lets several be ticked at once.
// Small and data only, so a host can read them before a presentation is made.

import type { ReportSectionId } from './reportBlocks.js';
import { OVERVIEW_GROUP_LABELS, type OverviewGroup } from './overview.js';
import { OVERVIEW_CHARTS, REPORT_SECTIONS, type ReportScope } from './reportSections.js';
import type { ReportMapOptions, ReportValueMapOptions } from './reportMaps.js';
import type { ReportItemsOptions } from './presentationSections.js';
import { listInWords, maxOf, minOf } from '../core/utils.js';

/** A ready-made presentation: its sections and charts, in order, and the settings it brings. */
export interface PresentationPreset {
  /** Stable: `'worth'`, a group (`'yield'` … `'why'`), `'test'` or `'full'`. */
  key: string;
  name: string;
  /** What it shows, in a sentence, for a list of them. */
  description: string;
  /** Every section it holds, in the presentation's order; `null` for every section (Full report). */
  sections: ReportSectionId[] | null;
  charts: string[];
  /** The groups whose Worth a look items it shows; absent for every group. */
  topics?: OverviewGroup[];
  maps?: ReportMapOptions;
  valueMaps?: Pick<ReportValueMapOptions, 'layout'>;
  items?: ReportItemsOptions;
  /** About chosen tests: a host asks for them when none are chosen (Test report). */
  needsTests?: true;
  /** The sections that must have something to show for it to be offered (a group's own); greyed otherwise. */
  needs?: ReportSectionId[];
}

/** The charts every presentation of everything shows (Full report). */
const FULL_CHARTS: Readonly<Record<ReportScope, readonly string[]>> = {
  lot: ['card-yield', 'card-bins-by-wafer', 'card-bin-pareto', 'card-pass-rate', 'card-capability', 'card-ring-wafer'],
  wafer: ['card-bin-pareto', 'card-pass-rate', 'card-capability', 'card-ring-yield', 'card-quadrant-yield'],
};

/** Each group's presentation, in a sentence. */
const GROUP_DESCRIPTIONS = (scope: ReportScope): Readonly<Record<OverviewGroup, string>> => ({
  yield: scope === 'lot' ? 'Yield: the yield of each wafer, and the wafer maps with the lowest yield first.' : 'Yield: the wafer map and its yield.',
  bins: 'Bins: the largest fail bins, the tests that failed in each, and maps of where each bin falls.',
  tests: 'Tests: pass rates, test values, limits and capability, and maps of the test values.',
  where: 'Where on the wafer the dies fail: the Stacked fails map, rings, quadrants and test sites.',
  why: 'Why: the wafer fields (splits, dates, equipment) that divide yield, and the group comparison.',
});

/** What each group's presentation brings besides its sections (the design's table). */
const GROUP_SETTINGS: Readonly<Record<OverviewGroup, Pick<PresentationPreset, 'maps' | 'valueMaps'> & { extra?: ReportSectionId[] }>> = {
  yield: { maps: { stacked: true, perSlide: 12, order: 'lowest' } },
  bins: { maps: { binStacks: 3 } },
  tests: { valueMaps: { layout: 'stacked' } },
  // Where on the wafer: the Stacked fails map alone, from the Yield group's Wafer maps section.
  where: { maps: { stacked: true, grid: false }, extra: ['gallery'] },
  why: {},
};

/** The ready-made presentations of a kind, in the order a host lists them. */
export function presentationPresets(scope: ReportScope): PresentationPreset[] {
  const all = REPORT_SECTIONS[scope];
  const order = (ids: ReportSectionId[]): ReportSectionId[] => all.map((s) => s.id).filter((id) => ids.includes(id));
  // A group's presentation: its items' own slides are its list of what stands out; What stands out has the list too.
  const lead: ReportSectionId[] = ['summary', 'items'];
  const groups = [...new Set(all.flatMap((s) => (s.group ? [s.group] : [])))];
  return [
    {
      key: 'worth', name: 'What stands out',
      description: `What stands out: the ${scope} at a glance, then a slide for each thing Insights lists as worth a look, with its chart and maps.`,
      sections: order(['summary', 'highlights', 'items', 'compared']), charts: [],
      items: { count: 10, low: 'table', maps: true },
    },
    ...groups.map((g): PresentationPreset => {
      const own = all.filter((s) => s.group === g).map((s) => s.id);
      const settings = GROUP_SETTINGS[g];
      return {
        key: g, name: OVERVIEW_GROUP_LABELS[g], description: GROUP_DESCRIPTIONS(scope)[g], sections: order([...lead, ...own, ...(settings.extra ?? [])]),
        charts: [...OVERVIEW_CHARTS[scope][g]], topics: [g],
        ...(settings.maps ? { maps: { ...settings.maps } } : {}), ...(settings.valueMaps ? { valueMaps: { ...settings.valueMaps } } : {}),
        needs: own,
      };
    }),
    {
      key: 'test', name: 'Test report', description: 'Test report: up to six tests you choose, with their values, maps and charts.', sections: order(['summary', 'test-values', 'value-maps', 'capability', 'correlation', 'sites']),
      charts: scope === 'lot'
        ? ['card-box', 'card-histogram', 'card-trend', 'card-box-site', 'card-probability', 'card-scatter']
        : ['card-histogram', 'card-box-site', 'card-probability', 'card-scatter'],
      valueMaps: { layout: 'stacked' }, needsTests: true, needs: ['test-values'],
    },
    {
      key: 'full', name: 'Full report', description: 'Full report: every section, with the main charts. It cannot be combined with the others.', sections: null, charts: [...FULL_CHARTS[scope]],
      maps: scope === 'lot' ? { stacked: true, binStacks: 3 } : {},
    },
  ];
}

/**
 * Several ready-made presentations as one: the union of their sections (in the presentation's order) and charts (in the
 * order first met), and their settings merged: Stacked fails if any has it, the most stacked fail-bin maps, the fewest
 * maps per slide (the largest maps), lowest yield first if any, the wafers' maps unless every one leaves them out; their
 * groups' items (every group's when one is What stands out). Full report is everything, alone.
 */
export function combinePresets(scope: ReportScope, keys: readonly string[]): PresentationPreset | undefined {
  const all = presentationPresets(scope);
  const picked = all.filter((p) => keys.includes(p.key));
  if (!picked.length) return undefined;
  if (picked.length === 1) return picked[0];
  const full = picked.find((p) => p.key === 'full');
  if (full) return full;
  const sectionIds = REPORT_SECTIONS[scope].map((s) => s.id).filter((id) => picked.some((p) => p.sections?.includes(id)));
  const charts = [...new Set(picked.flatMap((p) => p.charts))];
  const withMaps = picked.filter((p) => p.maps);
  const perSlides = withMaps.map((p) => p.maps?.perSlide).filter((v): v is 12 | 6 | 2 | 1 => typeof v === 'number');
  const binStacks = maxOf(withMaps.map((p) => p.maps?.binStacks ?? 0)) as 0 | 3 | 5;
  const maps: ReportMapOptions = {
    ...(withMaps.some((p) => p.maps?.stacked) ? { stacked: true } : {}),
    ...(perSlides.length ? { perSlide: minOf(perSlides) as 12 | 6 | 2 | 1 } : {}),
    ...(withMaps.some((p) => p.maps?.order === 'lowest') ? { order: 'lowest' as const } : {}),
    ...(withMaps.length && withMaps.every((p) => p.maps?.grid === false) && !picked.some((p) => p.sections?.includes('wafer-yield')) ? { grid: false } : {}),
    ...(binStacks ? { binStacks } : {}),
  };
  const everyTopic = picked.some((p) => !p.topics && p.key === 'worth');
  const topics = everyTopic ? undefined : [...new Set(picked.flatMap((p) => p.topics ?? []))];
  const items = picked.find((p) => p.items)?.items;
  return {
    key: picked.map((p) => p.key).join('+'),
    name: listInWords(picked.map((p) => p.name)),
    description: picked.map((p) => p.description).join(' '),
    sections: sectionIds, charts,
    ...(topics && topics.length ? { topics } : {}),
    ...(Object.keys(maps).length ? { maps } : {}),
    ...(picked.some((p) => p.valueMaps) ? { valueMaps: { layout: 'stacked' as const } } : {}),
    ...(items ? { items: { ...items } } : { items: { count: 10, low: 'table', maps: true } }),
    ...(picked.some((p) => p.needsTests) ? { needsTests: true as const } : {}),
  };
}
