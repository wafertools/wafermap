// Insights charts as pictures for a report, by card id (`data-wmap-card-id`, chartShell.ts `setCardId`).
//
// The charts are drawn by the Insights view itself, in a gallery mounted for the purpose in an invisible frame, so a chart
// in a report is the chart in the app: the same data, the same rules, the same title and caption. The frame holds a page
// of its own with none of the host's styles, so every chart draws in the library's light colours, as a slide or a printed
// page wants, whatever theme the app shows. Each picture is the card's Save as PNG picture (`cardPicture`).

import { renderWaferGallery, type GalleryOptions } from './renderWaferGallery.js';
import { cardPicture, chartCanvasOf } from './charts/chartShell.js';
import { catalogueCardId } from '../stats/reportSections.js';
import { REPORT_SET_TEST, type InsightsView } from './insightsTab.js';
import type { TestDef, WaferMapResult } from '../renderer/buildWaferMap.js';
import type { PlotSpec } from '../stats/plotSpec.js';
import type { CardSpec } from '../stats/cardSpec.js';
import { renderPlotCard } from './plotCard.js';
import { toPlotItems } from './plotItems.js';
import { waferDisplayLabel } from '../core/waferLabel.js';

/** A chart's picture: its title and a PNG `data:` URL. */
export interface ReportChartPicture { title: string; src: string; width: number; height: number }

export interface CaptureChartsOptions {
  /** The host's gallery options (colour schemes, attributes, plots), so the charts are coloured and named as in the app. */
  gallery?: GalleryOptions;
  /** How long to wait for one tab's charts, in milliseconds. Default 10 000. */
  tabTimeoutMs?: number;
  /** Told after each chart is taken: how many of those asked for so far. */
  onProgress?: (done: number, total: number) => void;
  /** Stops between tabs; the charts taken so far are returned. */
  signal?: AbortSignal;
}

/** The Insights tabs that hold chart cards, in the order they are visited. */
const TABS: readonly InsightsView[] = ['overview', 'distributions', 'correlation', 'plot'];
/**
 * Width of the frame in CSS pixels: Insights lays its cards out two to a row, each about 470 px wide, so a slide shows a
 * chart enlarged (one to a slide about two and a half times, two about one and a quarter) and its text with it.
 */
const FRAME_WIDTH = 1000;
/** The pixel density charts are drawn at, at least: an enlarged chart stays sharp on a projector and in a PDF. */
const CAPTURE_PIXEL_RATIO = 2.5;
/** The narrowest a chart's picture is taken at: half a card, two to a row, is about 600 px; much less is not laid out yet. */
const MIN_CHART_WIDTH = 200;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * A frame behind the page, the window's width and height, unseen and untouchable, with a page of its own and none of the
 * host's styles: what is drawn in it lays out and draws as on screen, in the library's light colours.
 */
function openCaptureFrame(doc: Document): { frame: HTMLIFrameElement; host: HTMLDivElement } | undefined {
  const frame = doc.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: 'fixed', left: '0', top: '0', width: `${FRAME_WIDTH}px`, height: '100vh', border: '0',
    opacity: '0', pointerEvents: 'none', zIndex: '-1',
  } as Partial<CSSStyleDeclaration>);
  doc.body.appendChild(frame);
  const fdoc = frame.contentDocument;
  if (!fdoc) { frame.remove(); return undefined; }
  // Every chart and map reads the density from its own window: this frame's is raised, so what is drawn here is sharp
  // when a slide shows it larger than on screen.
  const win = frame.contentWindow;
  if (win) {
    const ratio = Math.max(CAPTURE_PIXEL_RATIO, win.devicePixelRatio || 1);
    try { Object.defineProperty(win, 'devicePixelRatio', { configurable: true, get: () => ratio }); } catch { /* read-only here: drawn at the window's own */ }
  }
  fdoc.open();
  fdoc.write('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"></head><body style="margin:0;background:#fff"></body></html>');
  fdoc.close();
  const host = fdoc.createElement('div');
  host.style.width = `${FRAME_WIDTH}px`;
  // Two cards to a row, whatever the frame's width, as on a reader's screen.
  host.style.setProperty('--wmap-insights-cols', '2');
  host.style.setProperty('--wmap-insights-min', '0px');
  fdoc.body.appendChild(host);
  return { frame, host };
}

/** Waits until the tab's cards stop changing: the same cards, each with its canvas drawn, for a short while. */
async function settled(root: HTMLElement, timeoutMs: number, signal?: AbortSignal): Promise<void> {
  const end = Date.now() + timeoutMs;
  let last = '';
  let stableSince = Date.now();
  while (Date.now() < end) {
    await sleep(150);
    if (signal?.aborted) return;
    const state = [...root.querySelectorAll<HTMLElement>('[data-wmap-card-id]')]
      .map((c) => `${c.dataset.wmapCardId}:${[...c.querySelectorAll('canvas')].map((cv) => `${cv.width}x${cv.height}`).join(',')}`)
      .join('|');
    if (state !== last) { last = state; stableSince = Date.now(); continue; }
    // A tab with no cards has nothing to wait for: it is given a little longer than a drawn one, for cards that come late.
    if (Date.now() - stableSince >= (state ? 600 : 1500)) return;
  }
}

/** The key a chart's picture is filed under: its card id, and for a one-test chart drawn for a named test, `@` and the test. */
export const chartKey = (cardId: string, test?: number): string => (test === undefined ? cardId : `${cardId}@${test}`);

/**
 * The pictures of the Insights charts `cardIds` names, for these maps, keyed by `chartKey`. A key with a test is drawn with
 * Distributions set to that test, as a reader would pick it. A card the data does not produce (a test chart for a
 * bins-only lot) is missing from the result; a caller says so rather than leaving a gap.
 */
export async function captureInsightsCharts(
  maps: readonly WaferMapResult[],
  cardIds: readonly string[],
  options: CaptureChartsOptions = {},
  doc: Document = document,
): Promise<Map<string, ReportChartPicture>> {
  const wanted = new Set(cardIds);
  const out = new Map<string, ReportChartPicture>();
  // The keys for a named test, by test: drawn once Distributions shows it.
  const byTest = new Map<number, Set<string>>();
  for (const key of wanted) {
    const at = key.lastIndexOf('@');
    if (at < 0) continue;
    const test = Number(key.slice(at + 1));
    (byTest.get(test) ?? byTest.set(test, new Set()).get(test)!).add(key.slice(0, at));
  }
  if (!wanted.size || !maps.length) return out;

  const opened = openCaptureFrame(doc);
  if (!opened) return out;
  const { frame, host } = opened;

  /** Takes every card on show that is wanted under the key `keyOf` gives its id (none: not wanted here). */
  const take = (root: HTMLElement, keyOf: (id: string) => string | undefined): void => {
    for (const card of root.querySelectorAll<HTMLElement>('[data-wmap-card-id]')) {
      // Asked for by the card's own id, or by the catalogue's (the pass-rate cards share one).
      const own = card.dataset.wmapCardId!;
      const key = [own, catalogueCardId(own)].map(keyOf).find((k): k is string => k !== undefined && wanted.has(k));
      if (key === undefined || out.has(key)) continue;
      // A chart not laid out (its window hidden, its timers held back) would be a blank picture, and one caught part way
      // through its layout a sliver: leave it out instead, and the presentation names it as not included.
      if ((chartCanvasOf(card)?.clientWidth ?? 0) < MIN_CHART_WIDTH) continue;
      const picture = cardPicture(card);
      if (picture) {
        out.set(key, { title: picture.title, src: picture.canvas.toDataURL('image/png'), width: picture.canvas.width, height: picture.canvas.height });
        options.onProgress?.(out.size, wanted.size);
      }
    }
  };

  const gallery = renderWaferGallery(host, [...maps], {
    ...options.gallery,
    insights: { ...options.gallery?.insights, enabled: true },
  });
  try {
    [...host.querySelectorAll<HTMLElement>('[data-wmap-view-switch] [role="tab"]')].find((b) => /Insights/.test(b.textContent ?? ''))?.click();
    // Insights builds its tabs once it is open, a moment after the switch.
    const timeout = options.tabTimeoutMs ?? 10_000;
    for (const end = Date.now() + timeout; !host.querySelector('[data-wmap-insights-tab]') && Date.now() < end;) await sleep(50);
    for (const tab of TABS) {
      if ([...wanted].every((id) => out.has(id)) || options.signal?.aborted) break;
      const button = host.querySelector<HTMLElement>(`[data-wmap-insights-tab="${tab}"]`);
      if (!button) continue;
      button.click();
      // Charts folded away are not laid out until opened (the Overview's More charts, a folded card): open them all.
      for (const more of host.querySelectorAll<HTMLElement>('[data-wmap-overview-more][aria-expanded="false"]')) more.click();
      for (const fold of host.querySelectorAll('details')) fold.open = true;
      // A card with a View choice (a lot's Ring yield: Heatmap or Diagram) shows one view; both are charts a presentation can
      // ask for, so show both here (this frame is thrown away afterwards).
      for (const pair of host.querySelectorAll<HTMLElement>('[data-wmap-card-pair]')) {
        for (const view of pair.children) (view as HTMLElement).style.display = 'flex';
      }
      await settled(host, timeout, options.signal);
      take(host, (id) => id);
      // Distributions: each named test in turn, for the one-test charts asked for it.
      const distributions = host.querySelector<HTMLElement>('[data-wmap-distributions]');
      if (tab === 'distributions' && distributions) {
        for (const [test, ids] of byTest) {
          if (options.signal?.aborted) break;
          distributions.dispatchEvent(new CustomEvent(REPORT_SET_TEST, { detail: test }));
          await settled(host, timeout, options.signal);
          take(host, (id) => (ids.has(id) ? chartKey(id, test) : undefined));
        }
      }
    }
  } finally {
    gallery.destroy();
    frame.remove();
  }
  return out;
}

/** The size a chart made for a slide (an item's, a group comparison's) is drawn at; the slide shows it enlarged. */
const ITEM_CHART_WIDTH = 440;
const ITEM_CHART_HEIGHT = 310;
/** A wide one (`ReportPlot.wide`, a bar per wafer): across a slide. */
const WIDE_CHART_WIDTH = 780;
const WIDE_CHART_HEIGHT = 320;

/**
 * Pictures of Worth a look items' own charts (`SynthesisItem.chart`), drawn with the plot card Insights and the Summary
 * panel's Chart window use, over these maps, keyed by the item's key. A chart the data cannot draw is missing.
 */
export async function capturePlotCharts(
  maps: readonly WaferMapResult[],
  plots: ReadonlyArray<{ key: string; spec: Omit<PlotSpec, 'id'>; wafers?: readonly number[]; wide?: boolean }>,
  options: CaptureChartsOptions & { testDefs?: TestDef[] } = {},
  doc: Document = document,
): Promise<Map<string, ReportChartPicture>> {
  const out = new Map<string, ReportChartPicture>();
  if (!plots.length || !maps.length) return out;
  const opened = openCaptureFrame(doc);
  if (!opened) return out;
  const { frame, host } = opened;
  const all = toPlotItems(maps.map((m, i) => ({
    label: waferDisplayLabel(m, i), dies: m.dies, wafer: m.wafer, waferIndex: i, passBins: m.passBins, ringCount: m.ringCount,
  })));
  // A chart of a part is drawn over its own wafers.
  const itemsOf = (wafers: readonly number[] | undefined) => (wafers ? wafers.flatMap((i) => (all[i] ? [all[i]] : [])) : all);
  const cards: Array<{ key: string; card: HTMLElement; destroy: () => void }> = [];
  try {
    for (const p of plots) {
      const box = host.ownerDocument.createElement('div');
      Object.assign(box.style, {
        width: `${p.wide ? WIDE_CHART_WIDTH : ITEM_CHART_WIDTH}px`, height: `${p.wide ? WIDE_CHART_HEIGHT : ITEM_CHART_HEIGHT}px`, display: 'flex', flexDirection: 'column',
      } as Partial<CSSStyleDeclaration>);
      host.appendChild(box);
      const card = renderPlotCard({
        doc: host.ownerDocument, items: itemsOf(p.wafers), ctx: { testDefs: options.testDefs ?? [], curation: options.gallery?.attributes },
        spec: { id: `item-${p.key}`, ...p.spec } as CardSpec,
        chart: { readerColors: { dataColors: options.gallery?.viewOptions?.dataColors, reverseValueScheme: options.gallery?.viewOptions?.reverseValueScheme, greyscaleValues: options.gallery?.viewOptions?.greyscaleValues } },
      });
      box.appendChild(card.card);
      cards.push({ key: p.key, card: card.card, destroy: card.destroy });
    }
    await settled(host, options.tabTimeoutMs ?? 10_000, options.signal);
    for (const c of cards) {
      if ((chartCanvasOf(c.card)?.clientWidth ?? 0) < MIN_CHART_WIDTH) continue;
      const picture = cardPicture(c.card);
      if (picture) out.set(c.key, { title: picture.title, src: picture.canvas.toDataURL('image/png'), width: picture.canvas.width, height: picture.canvas.height });
    }
  } finally {
    for (const c of cards) c.destroy();
    frame.remove();
  }
  return out;
}
