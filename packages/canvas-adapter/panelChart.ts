// The Summary panel's chart view: an item's chart, drawn over the panel's wafers with the plot card Insights uses.
// Its own module so the panel loads the chart code only when a chart view is first opened.

import { renderPlotCard } from './plotCard.js';
import { toPlotItems, type WaferShare } from './plotItems.js';
import type { CardSpec } from '../stats/cardSpec.js';
import type { SynthesisItem } from '../stats/synthesis.js';
import { synthesisKey } from '../stats/synthesis.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import { readDataColors } from './toolbar.js';
import type { FacetCuration } from '../stats/facets.js';

/** Draws `item`'s chart into `holder`; returns its teardown. */
export function drawPanelChart(
  item: SynthesisItem, holder: HTMLElement, wafers: readonly WaferShare[],
  testDefs: TestDef[] | undefined, attributes: Record<string, FacetCuration> | undefined,
): () => void {
  const card = renderPlotCard({
    doc: holder.ownerDocument, items: toPlotItems(wafers),
    ctx: { testDefs: testDefs ?? [], curation: attributes },
    spec: { id: `panel-${synthesisKey(item)}`, ...item.chart } as CardSpec,
    chart: { readerColors: { dataColors: readDataColors(holder) } },
  });
  holder.appendChild(card.card);
  return card.destroy;
}
