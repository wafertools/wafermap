// Insights charts as pictures for a report, by card id (`data-wmap-card-id`, chartShell.ts `setCardId`).
//
// The charts are drawn by the Insights view itself, in a gallery mounted for the purpose in an invisible frame, so a chart
// in a report is the chart in the app: the same data, the same rules, the same title and caption. The frame holds a page
// of its own with none of the host's styles, so every chart draws in the library's light colours, as a slide or a printed
// page wants, whatever theme the app shows. Each picture is the card's Save as PNG picture (`cardPicture`).

import { renderWaferGallery, type GalleryOptions } from './renderWaferGallery.js';
import { cardPicture, chartCanvasOf } from './charts/chartShell.js';
import { catalogueCardId } from '../stats/reportSections.js';
import type { InsightsView } from './insightsTab.js';
import type { WaferMapResult } from '../renderer/buildWaferMap.js';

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
/** Width of the frame in CSS pixels: the width Insights lays its cards out at, two to a row. */
const FRAME_WIDTH = 1280;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Waits until the tab's cards stop changing: the same cards, each with its canvas drawn, for a short while. */
async function settled(root: HTMLElement, timeoutMs: number): Promise<void> {
  const end = Date.now() + timeoutMs;
  let last = '';
  let stableSince = Date.now();
  while (Date.now() < end) {
    await sleep(150);
    const state = [...root.querySelectorAll<HTMLElement>('[data-wmap-card-id]')]
      .map((c) => `${c.dataset.wmapCardId}:${[...c.querySelectorAll('canvas')].map((cv) => `${cv.width}x${cv.height}`).join(',')}`)
      .join('|');
    if (state !== last) { last = state; stableSince = Date.now(); continue; }
    if (state && Date.now() - stableSince >= 600) return;
  }
}

/**
 * The pictures of the Insights charts `cardIds` names, for these maps, keyed by card id. A card the data does not
 * produce (a test chart for a bins-only lot) is missing from the result; a caller says so rather than leaving a gap.
 */
export async function captureInsightsCharts(
  maps: readonly WaferMapResult[],
  cardIds: readonly string[],
  options: CaptureChartsOptions = {},
  doc: Document = document,
): Promise<Map<string, ReportChartPicture>> {
  const wanted = new Set(cardIds);
  const out = new Map<string, ReportChartPicture>();
  if (!wanted.size || !maps.length) return out;

  // Behind the page, the size of the window, unseen and untouchable: the charts lay out and draw as on screen.
  const frame = doc.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: 'fixed', left: '0', top: '0', width: `${FRAME_WIDTH}px`, height: '100vh', border: '0',
    opacity: '0', pointerEvents: 'none', zIndex: '-1',
  } as Partial<CSSStyleDeclaration>);
  doc.body.appendChild(frame);
  const fdoc = frame.contentDocument;
  if (!fdoc) { frame.remove(); return out; }
  fdoc.open();
  fdoc.write('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"></head><body style="margin:0;background:#fff"></body></html>');
  fdoc.close();
  const host = fdoc.createElement('div');
  host.style.width = `${FRAME_WIDTH}px`;
  fdoc.body.appendChild(host);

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
      await settled(host, timeout);
      for (const card of host.querySelectorAll<HTMLElement>('[data-wmap-card-id]')) {
        // Asked for by the card's own id, or by the catalogue's (the pass-rate cards share one).
        const own = card.dataset.wmapCardId!;
        const id = wanted.has(own) ? own : catalogueCardId(own);
        if (!wanted.has(id) || out.has(id)) continue;
        // A chart not laid out (its window hidden, its timers held back) would be a blank picture: leave it out instead.
        if (!chartCanvasOf(card)?.clientWidth) continue;
        const picture = cardPicture(card);
        if (picture) {
          out.set(id, { title: picture.title, src: picture.canvas.toDataURL('image/png'), width: picture.canvas.width, height: picture.canvas.height });
          options.onProgress?.(out.size, wanted.size);
        }
      }
    }
  } finally {
    gallery.destroy();
    frame.remove();
  }
  return out;
}
