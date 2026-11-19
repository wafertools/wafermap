// The pictures a report asks for (stats/reportBlocks.ts `ReportFigure`), drawn off screen as PNGs for a writer that shows
// them (the slide deck). Drawn with the map's own pipeline (`buildView`, then `toCanvas`), so a map in a report is the map
// in the app: the same orientation, axis flip, pass bins and bin colours. Always light: the canvas is not in the page, so
// it reads none of the host's theme and takes the map's light defaults, on a white ground like a slide's.

import { buildView } from '../renderer/buildView.js';
import { isPositionedDie } from '../core/dies.js';
import { toCanvas } from './toCanvas.js';
import type { ReportBinMap, ReportDocument, ReportFigure } from '../stats/reportBlocks.js';
import type { FigureSource } from '../stats/reportDeck.js';
import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import { captureInsightsCharts, type CaptureChartsOptions } from './reportCharts.js';

/** CSS pixel sizes: a map on a slide of its own, and a map in a grid of wafers. A report writes the legend itself. */
const LARGE = { width: 640, height: 640 };
const CELL = { width: 320, height: 320 };

/** One figure as a PNG `data:` URL, at a size in CSS pixels (drawn at the window's pixel density). */
export function drawReportFigure(figure: ReportBinMap, size: { width: number; height: number }, doc: Document = document): string | undefined {
  const map = figure.map;
  const dies = map.dies.filter(isPositionedDie);
  if (!dies.length) return undefined;
  const view = buildView(map.wafer, dies, {
    plotMode: figure.mode,
    testDefs: map.testDefs,
    passBins: [...map.passBins],
    ringCount: map.ringCount,
    reticles: map.reticles,
    dataAxisFlip: map.dataAxisFlip,
    binColors: figure.binColors,
  }, { hbinDefs: map.hbinDefs, sbinDefs: map.sbinDefs });
  const canvas = doc.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  toCanvas(canvas, view, {
    background: '#ffffff',
    padding: size.width >= LARGE.width ? 12 : 4,
    showColorbar: false,
    showTitle: false,
    hbinDefs: map.hbinDefs,
    sbinDefs: map.sbinDefs,
  });
  return canvas.toDataURL('image/png');
}

/**
 * Draws every figure a report asks for, once each, and returns the lookup a writer takes (`ReportDeckOptions.figureSrc`).
 * A map on its own is drawn large; a map in a grid small.
 */
export function drawReportFigures(report: ReportDocument, doc: Document = document): (figure: ReportFigure) => string | undefined {
  const drawn = new Map<ReportFigure, string | undefined>();
  const draw = (figure: ReportFigure, size: { width: number; height: number }): void => {
    if (figure.kind !== 'bin-map') return;
    if (!drawn.has(figure)) drawn.set(figure, drawReportFigure(figure, size, doc));
  };
  for (const part of report.parts) {
    for (const section of part.sections) {
      for (const block of section.blocks) {
        if (block.kind === 'figure') draw(block.figure, LARGE);
        else if (block.kind === 'figures') for (const f of block.figures) draw(f.figure, CELL);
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
): Promise<{ figureSrc: FigureSource; missingCharts: string[] }> {
  const binMaps = drawReportFigures(report, doc);
  const ids = [...new Set(report.parts.flatMap((p) => p.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'charts' ? b.charts.map((c) => c.cardId) : [])))))];
  const charts = await captureInsightsCharts(maps, ids, options, doc);
  return {
    figureSrc: (figure) => {
      if (figure.kind !== 'chart') return binMaps(figure);
      const picture = charts.get(figure.cardId);
      return picture ? { src: picture.src, alt: picture.title, width: picture.width, height: picture.height } : undefined;
    },
    missingCharts: ids.filter((id) => !charts.has(id)),
  };
}
