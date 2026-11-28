// The pictures a report asks for (stats/reportBlocks.ts `ReportFigure`), drawn off screen as PNGs for a writer that shows
// them (the slide deck). Drawn with the map's own pipeline (`buildView`, then `toCanvas`), so a map in a report is the map
// in the app: the same orientation, axis flip, pass bins and bin colours. Always light: the canvas is not in the page, so
// it reads none of the host's theme and takes the map's light defaults, on a white ground like a slide's.

import { buildView } from '../renderer/buildView.js';
import type { ReaderColors } from './charts/divergingScale.js';
import { isPositionedDie } from '../core/dies.js';
import { toCanvas, type ViewportTransform } from './toCanvas.js';
import type { ReportBinMap, ReportDocument, ReportFigure, ReportValueMap } from '../stats/reportBlocks.js';
import type { FigureSource } from '../stats/reportDeck.js';
import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import { captureInsightsCharts, capturePlotCharts, chartKey, type CaptureChartsOptions } from './reportCharts.js';
import { drawDieSelection } from './selectionOverlay.js';
import { getDieKey } from '../core/dies.js';
import { mergeTestDefs } from '../stats/mergeTestDefs.js';

/** CSS pixel sizes: a map on a slide of its own, and a map in a grid of wafers. A report writes the legend itself. */
const LARGE = { width: 640, height: 640 };
const CELL = { width: 320, height: 320 };

/**
 * One figure as a PNG `data:` URL, at a size in CSS pixels (drawn at the window's pixel density). A bin map has no legend
 * of its own (the report writes it); a value map carries its colour bar, which is its legend.
 */
export function drawReportFigure(figure: ReportBinMap | ReportValueMap, size: { width: number; height: number }, doc: Document = document, colors: ReaderColors = {}): string | undefined {
  const map = figure.map;
  const dies = map.dies.filter(isPositionedDie);
  if (!dies.length) return undefined;
  const value = figure.kind === 'value-map';
  const view = buildView(map.wafer, dies, {
    plotMode: figure.mode,
    testDefs: map.testDefs,
    passBins: [...map.passBins],
    ringCount: map.ringCount,
    reticles: map.reticles,
    dataAxisFlip: map.dataAxisFlip,
    ...(value
      ? {
        activeTest: figure.test,
        // The reader's gradient and Reverse, so a report's maps are coloured as the app's are.
        dataColors: colors.dataColors, reverseValueScheme: colors.reverseValueScheme, greyscaleValues: colors.greyscaleValues,
        // A stack takes the gallery's stacked-card options: a count's range is 0 to the wafers stacked.
        ...(figure.lotSize !== undefined ? { isLotStack: true, lotSize: figure.lotSize, aggrMethod: figure.aggrMethod } : {}),
        // A count of wafers: 0 to the wafers stacked, as the gallery's stacked count cards.
        ...(figure.mode === 'stackedFails' || figure.mode === 'stackedBins' || figure.mode === 'stackedSoftBins' ? { valueRange: [0, figure.lotSize ?? 0] as [number, number] } : {}),
      }
      : { binColors: figure.binColors }),
  }, { hbinDefs: map.hbinDefs, sbinDefs: map.sbinDefs });
  const canvas = doc.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const outline = figure.outline?.length ? figure.outline : undefined;
  toCanvas(canvas, view, {
    background: '#ffffff',
    padding: size.width >= LARGE.width ? 12 : 4,
    showColorbar: value,
    showTitle: false,
    hbinDefs: map.hbinDefs,
    sbinDefs: map.sbinDefs,
    // An item's dies outlined and the rest faded, as Show on map draws them (the map's own selection drawing).
    ...(outline ? { afterDies: (ctx: CanvasRenderingContext2D, vp: Pick<ViewportTransform, 'originX' | 'originY' | 'ppm'>, colours: { background: string; text: string }) => drawDieSelection(ctx, vp, view, new Map(view.dies.map((d, i) => [getDieKey(d), i])), outline, colours) } : {}),
  });
  return canvas.toDataURL('image/png');
}

/**
 * Draws every figure a report asks for, once each, and returns the lookup a writer takes (`ReportDeckOptions.figureSrc`).
 * A map on its own is drawn large; a map in a grid small.
 */
export function drawReportFigures(report: ReportDocument, doc: Document = document, colors: ReaderColors = {}): (figure: ReportFigure) => string | undefined {
  // A grid of a few maps to a slide, or one each, has room for them larger.
  const drawn = new Map<ReportFigure, string | undefined>();
  const draw = (figure: ReportFigure, size: { width: number; height: number }): void => {
    if (figure.kind === 'chart' || figure.kind === 'plot') return;
    if (!drawn.has(figure)) drawn.set(figure, drawReportFigure(figure, size, doc, colors));
  };
  for (const part of report.parts) {
    for (const section of part.sections) {
      for (const block of section.blocks) {
        if (block.kind === 'figure') draw(block.figure, LARGE);
        else if (block.kind === 'figures') for (const f of block.figures) draw(f.figure, block.perSlide && block.perSlide <= 6 ? LARGE : CELL);
        // An item's maps: one beside its chart is drawn large, several small.
        else if (block.kind === 'evidence') for (const f of block.maps) draw(f.figure, block.maps.length === 1 ? LARGE : CELL);
      }
    }
  }
  return (figure) => drawn.get(figure);
}

/**
 * Every picture a report asks for: its maps, drawn off screen, and its Insights charts, drawn by Insights for these maps
 * (`captureInsightsCharts`). `figureSrc` is the lookup a slide deck takes (`ReportDeckOptions.figureSrc`), a chart's
 * title its text alternative; `missingCharts` names the charts asked for that this data did not draw.
 */
export async function reportPictures(
  report: ReportDocument,
  maps: readonly WaferMapResult[],
  options: CaptureChartsOptions = {},
  doc: Document = document,
): Promise<{ figureSrc: FigureSource; missingCharts: string[]; missingPlots: string[] }> {
  const view = options.gallery?.viewOptions;
  const binMaps = drawReportFigures(report, doc, { dataColors: view?.dataColors, reverseValueScheme: view?.reverseValueScheme, greyscaleValues: view?.greyscaleValues });
  const ids = [...new Set(report.parts.flatMap((p) => p.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'charts' ? b.charts.map((c) => chartKey(c.cardId, c.test)) : [])))))];
  const charts = await captureInsightsCharts(maps, ids, options, doc);
  // The charts made for the report: the items' own, as the Summary panel draws them, and a group comparison's.
  const placed = report.parts.flatMap((p) => p.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'evidence' && b.chart ? [b.chart] : b.kind === 'plots' ? b.plots : []).map((plot) => ({ plot, where: s.title })))));
  const plots = placed.map((x) => x.plot);
  const testDefs = maps.some((m) => m.testDefs?.length) ? mergeTestDefs([...maps]).defs : [];
  const plotPictures = await capturePlotCharts(maps, plots, { ...options, testDefs }, doc);
  return {
    figureSrc: (figure) => {
      if (figure.kind === 'plot') {
        const p = plotPictures.get(figure.key);
        return p ? { src: p.src, alt: p.title, width: p.width, height: p.height } : undefined;
      }
      if (figure.kind !== 'chart') return binMaps(figure);
      const picture = charts.get(chartKey(figure.cardId, figure.test));
      return picture ? { src: picture.src, alt: picture.title, width: picture.width, height: picture.height } : undefined;
    },
    missingCharts: ids.filter((id) => !charts.has(id)),
    // A chart made for the report that could not be drawn, named by the slide it was for.
    missingPlots: [...new Set(placed.filter((x) => !plotPictures.has(x.plot.key)).map((x) => `the chart of ${x.where.split(' — ')[0]}`))],
  };
}
