/** Loads the page filter (pageFilter.ts) when it is first needed, starting from the host's. One rule for a map and a gallery. */
import type { InsightsOptions } from './insightsTab.js';
import type { PageFilterController } from './pageFilter.js';
import type { WaferAttributeDef } from '../stats/facets.js';

type FilterOptions = Parameters<typeof import('./pageFilter.js').createPageFilter>[0];

/** A function that loads the filter once and resolves with the controller; `ready` runs before anything else sees it. */
export function pageFilterLoader(
  options: { insights?: InsightsOptions; attributes?: Record<string, WaferAttributeDef>; onSaveText?: FilterOptions['onSaveText'] },
  doc: Document, getRingCount: () => number, ready: (ctl: PageFilterController) => void,
): () => Promise<PageFilterController> {
  let load: Promise<PageFilterController> | null = null;
  const { insights } = options;
  return () => load ??= import('./pageFilter.js').then(({ createPageFilter }) => {
    const ctl = createPageFilter({
      doc, getRingCount, initial: insights?.filter, onChange: insights?.onFilterChange,
      savedFilters: insights?.savedFilters, onSavedFiltersChange: insights?.onSavedFiltersChange,
      pickFiltersFile: insights?.onPickFiltersFile, onSaveText: options.onSaveText,  // the file is the reader's, not this lot's: no lot or wafer prefix
      attributes: options.attributes,
    });
    ready(ctl);
    return ctl;
  });
}
