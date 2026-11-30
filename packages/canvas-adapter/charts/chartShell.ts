// Shared chrome for wmap's own chart panels (Analysis tab). Ported from
// tsmap's charts/chartShell.ts — the first host to build this layer — trimmed
// to what the first panel (capability) needs: a card shell, canvas
// fill-height helpers for a full-height tab layout, and PNG save. Uses
// wmap's own `--wmap-*` theme tokens (`CLR`, canvas-adapter/toolbar.ts) so
// panels match the surrounding chrome for free, in any host's theme.

import type { QuietColors } from './divergingScale.js';
import { ALPHA, SHADOW, LEADING, wireTooltip, wireControlHover, controlStyle, SPACE, RADIUS, fontPx, FONT, CLR, Z_BASE, menuLayerFor, wireListNavigation, MENU_SEARCH_THRESHOLD, makeMenuSearchBox, markMenuTrigger, markNoPrint, openCommandMenu, type CheckMenuRow, saveImageBlob, openReparentedModal, type OverlayHandle, type SaveImageHandler } from '../toolbar.js';
import { ICONS } from '../icons.js';
import type { CardAboutLine } from './cardAbout.js';
import { openGuideAt } from '../guideWindow.js';
import { catalogueCardId } from '../../stats/reportSections.js';
import type { GuideSection } from '../../stats/guideSections.js';
import { minOf, maxOf } from '../../core/utils.js';
import { robustFence } from '../../stats/math.js';
import { fmt, fmtColorbarAxis, nameStatesUnit } from '../../renderer/fmt.js';
import { isTestPinned, toggleTestPinned } from '../pinnedTests.js';
import { markedTestLabel, DERIVED_LANE_PAD } from '../../renderer/testLabel.js';

export type { SaveImageHandler };

// ── Expand modal ─────────────────────────────────────────────────────────────
// Reuses wmap's own `openReparentedModal` (canvas-adapter/toolbar.ts) — the
// same reparent-into-a-modal-and-restore helper renderWaferMap.ts's own
// expand button uses, not something specific to chart cards or wafer-map
// canvases — rather than building a second, parallel version of the same
// dance (and its same two easy-to-get-wrong edge cases; see that helper's
// own header comment). A chart card gets resize/maximize/Esc/focus-trap for
// free this way too, matching the wafer-map popups' own feature set.

/**
 * Opens a card in its own resizable window. While it is there (`data-wmap-expanded`) the card's Expand button is
 * hidden: expanding a card already in its window would reparent it into a second, nested window and leave the first
 * one empty. The flag is on the card, so a card opened straight into a window by something other than its own button
 * (a drilldown) gets the same treatment.
 *
 * `opts.anchor` is for a card that is not on the page yet (see
 * `ReparentModalOptions.anchor`); `opts.onClosed` runs once the modal has
 * closed and the card is back where it came from — the place for a card that
 * existed only for the modal to be destroyed.
 */
export function openChartExpandModal(
  card: HTMLElement,
  title: string,
  opts: { anchor?: Element; onClosed?: () => void } = {},
): OverlayHandle | null {
  // The card is about to be reparented into the modal. Any hover tip currently
  // showing would travel with it and never be dismissed — the control it
  // belongs to is hidden while expanded, so no mouseleave can fire.
  for (const tip of card.querySelectorAll<HTMLElement>('div[style*="position: absolute"]')) {
    if (tip.style.display === 'block' && tip.style.pointerEvents === 'none') tip.style.display = 'none';
  }
  const savedStyle = card.getAttribute('style') ?? '';
  const grow = (card.dataset.wmapChartGrow ?? 'plot') as ChartGrow;
  // `alignSelf: 'stretch'` undoes a grid-only `start` — several panels opt out
  // of the grid's row stretch, and without this they kept grid-card height in
  // a modal several times taller.
  Object.assign(card.style, { flex: '1', minHeight: '0', alignSelf: 'stretch', border: 'none', borderRadius: '0' } as Partial<CSSStyleDeclaration>);
  card.dataset.wmapExpanded = '1';
  // The card's own Expand button (the first, not a panel's inside a grid card).
  const expandBtn = card.querySelector<HTMLElement>(':scope > div > [data-wmap-card-expand]');
  const showExpand = (on: boolean): void => { if (expandBtn) expandBtn.style.display = on ? 'flex' : 'none'; };
  showExpand(false);

  const handle = openReparentedModal([card], {
    title,
    anchor: opts.anchor,
    ownerDocument: card.ownerDocument,
    boxSize: EXPAND_BOX[grow],
    onClosed: () => {
      delete card.dataset.wmapExpanded;
      card.setAttribute('style', savedStyle);
      showExpand(true);
      opts.onClosed?.();
    },
  });
  if (!handle) { delete card.dataset.wmapExpanded; card.setAttribute('style', savedStyle); showExpand(true); return null; } // already expanded — re-entrancy guard

  // A plot taller than the box (a long statement above it, many legend lines) scrolls in the box; the card asks for the
  // height its content needs, and without this the lower part of the chart is cut off.
  if (grow === 'plot') handle.contentWrap.style.overflowY = 'auto';

  // A list of rows opens tall enough to show every row (within the viewport)
  // rather than at a fixed size that is mostly empty for a short list. Its
  // full height is known once the card has drawn — `fitRowsHeight` records it.
  if (grow === 'rows') {
    const fit = (): void => {
      const full = Number(card.dataset.wmapChartFullH);
      if (!full) return;
      const header = handle.box.offsetHeight - handle.contentWrap.clientHeight;
      handle.setNaturalHeight(`min(90vh, ${Math.ceil(header + full)}px)`);
    };
    fit();
    // A card built for the modal (a drilldown) has not drawn yet.
    (card.ownerDocument.defaultView ?? window).requestAnimationFrame(fit);
  }
  return handle;
}

/** Natural box size per growth direction — see `ChartGrow`. */
const EXPAND_BOX: Record<ChartGrow, { width: string; height: string }> = {
  plot:   { width: 'min(94vw, 1100px)', height: 'min(90vh, 760px)' },
  rows:   { width: 'min(94vw, 960px)',  height: 'min(90vh, 700px)' },
  square: { width: 'min(94vw, 820px)',  height: 'min(90vh, 860px)' },
};

// ── Canvas-safe theme colors ─────────────────────────────────────────────────
// `CLR`'s values are `var(--wmap-…, fallback)` strings — correct for DOM
// element `.style` assignments (CSSOM resolves `var()` fine there), but
// canvas 2D contexts do NOT understand `var()` syntax in `fillStyle`/
// `strokeStyle` at all. An invalid value there is silently ignored, leaving
// whatever color was last validly set — which made a hover highlight render
// as a solid block in the previous draw call's leftover fill color instead
// of a subtle tint (found via a real user report). Canvas drawing must use
// *resolved* concrete color strings instead, read from the live computed
// style the same way `canvas-adapter/canvasTheme.ts`'s `resolveCanvasTheme`
// already does for the map canvas — this is that same fix, for chart panels.
export interface ChartCanvasColors {
  text: string;
  textMuted: string;
  border: string;
  bg: string;
  bgHover: string;
  /** Subtle bar/row "track" background (full-extent backdrop behind a value bar) — deliberately much softer than `border`, which reads as a visible grey line/fill, not a backdrop. */
  track: string;
  warnBorder: string;
  /** Selection accent — the "this one is chosen" colour, distinct from
   *  `bgHover`, which is "the pointer is over this one". */
  accent: string;
  /**
   * Spec-limit reference lines and their labels.
   *
   * Deliberately NOT `warnBorder`, which is what these used. That token is the
   * border of a warning banner — designed to sit quietly on a warning
   * background, so every dark theme sets it to a near-black amber (`#3a2a00`,
   * `#4a3f2a`, …). Drawn instead as a line across a chart surface it was barely
   * visible in every theme, light included. `warn-text` is the token in the
   * same family that must be READABLE against a panel, which is exactly what a
   * limit line and its label need.
   */
  limitLine: string;
  /** A point that breaks a rule (a control chart's out-of-control wafer): the theme's error text colour, readable on a panel. */
  alert: string;
  /**
   * Gridlines: `border` at `GRID_ALPHA`. A gridline is a reading aid behind the
   * data; drawn at full `border` strength (the axis colour) it competed with the
   * points and with the limit lines, which in a theme with a strong border were
   * hard to pick out from the grid at all.
   */
  grid: string;
}

/** Opacity of gridlines relative to the border colour. */
export const GRID_ALPHA = 0.4;

/** `color` at `alpha` × its own opacity. Understands the forms a computed
 *  custom property holds — `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()` —
 *  and returns anything else unchanged rather than guessing. */
export function withAlpha(color: string, alpha: number): string {
  const c = color.trim();
  let r: number, g: number, b: number, a = 1;
  const hex = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  const fn = c.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(ch => ch + ch).join('') : hex[1];
    [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
    if (h.length === 8) a = parseInt(h.slice(6, 8), 16) / 255;
  } else if (fn) {
    [r, g, b] = [fn[1], fn[2], fn[3]].map(Number);
    if (fn[4] !== undefined) a = fn[4].endsWith('%') ? parseFloat(fn[4]) / 100 : Number(fn[4]);
  } else {
    return color;
  }
  return `rgba(${r}, ${g}, ${b}, ${+(a * alpha).toFixed(3)})`;
}

const CHART_COLOR_FALLBACKS: Record<Exclude<keyof ChartCanvasColors, 'grid'>, string> = {
  text: '#333',
  textMuted: '#66788a',
  border: 'rgba(0,0,0,0.12)',
  bg: '#fff',
  bgHover: '#edf0f8',
  track: '#fafbfc',
  warnBorder: '#f0c040',
  accent: '#1a66cc',
  // A darker amber than `warnBorder`: this one is read, not merely sensed.
  limitLine: '#b45309',
  alert: '#7a1c1c',
};

const CHART_COLOR_TOKEN: Record<Exclude<keyof ChartCanvasColors, 'grid'>, string> = {
  text: 'text',
  textMuted: 'text-muted',
  border: 'border',
  bg: 'surface',
  bgHover: 'bg-hover',
  track: 'panel-bg',
  warnBorder: 'warn-border',
  accent: 'icon-active',
  limitLine: 'warn-text',
  alert: 'err-text',
};

/** Resolve `--wmap-*` custom properties to concrete color strings for canvas
 *  drawing. Call once per draw (not cached) so a live theme change is picked
 *  up on the next redraw, matching `resolveCanvasTheme`'s own contract. */
export function resolveChartCanvasColors(el: HTMLElement): ChartCanvasColors {
  const cs = getComputedStyle(el);
  const out = {} as ChartCanvasColors;
  for (const key of Object.keys(CHART_COLOR_TOKEN) as Array<keyof typeof CHART_COLOR_TOKEN>) {
    const v = cs.getPropertyValue(`--wmap-${CHART_COLOR_TOKEN[key]}`).trim();
    out[key] = v || CHART_COLOR_FALLBACKS[key];
  }
  out.grid = withAlpha(out.border, GRID_ALPHA);
  return out;
}

/** The card and text colours the theme draws with, which pick the form of a data colour scale. */
export function quietOf(el: HTMLElement): QuietColors {
  const t = resolveChartCanvasColors(el);
  return { card: t.bg, text: t.text };
}

// ── Shared layout constants ─────────────────────────────────────────────────
// Row-based panels (boxplot, histogram, ...) share these so spacing stays
// consistent across panels instead of each redefining its own copy.

export const PADDING = 12;
export const VALUE_WIDTH = 100;

// ── ResizeObserver lifecycle ───────────────────────────────────────────────────
// Per-panel, not a module-global registry: a library component can have many
// concurrent instances on one page (multiple `renderWaferGallery` calls), so
// a shared registry would let one instance's teardown silently disconnect
// another's observers. Each panel owns and disconnects its own.

// A card that draws with the reader's data colours says how to draw again in place, so a change of colour scheme repaints the
// cards on screen without tearing them down: the card, its place on the page and the reader's scroll stay where they are.
// Held in a WeakMap by the card's element, so a card that goes away leaves nothing behind.
const repaints = new WeakMap<Element, () => void>();
const REPAINT_ATTR = 'data-wmap-repaints';

/** Register how `card` draws itself again with the reader's current data colours. */
export function onRepaint(card: HTMLElement, repaint: () => void): void {
  repaints.set(card, repaint);
  card.setAttribute(REPAINT_ATTR, '');
}

/** Repaint every registered card under `root`, in place. Returns how many were repainted. */
export function repaintCards(root: ParentNode): number {
  let n = 0;
  for (const el of Array.from(root.querySelectorAll(`[${REPAINT_ATTR}]`))) {
    const fn = repaints.get(el);
    if (fn) { fn(); n++; }
  }
  return n;
}

export function observeResize(el: HTMLElement, onResize: () => void): { disconnect: () => void } {
  // Coalesced onto the next frame rather than run during delivery. Panel
  // redraws write layout (canvas sizing, and `card.style.minHeight` via
  // growCardToFitContent) back onto the element being observed, which inside
  // the callback is what produces the browser's "ResizeObserver loop
  // completed with undelivered notifications" error and drops notifications.
  // Deferring puts the write in the next frame, where it is an ordinary
  // layout change; several notifications arriving in one frame collapse into
  // a single redraw, which is also what a drag-resize actually wants.
  //
  // Constructed through the element's OWN window: a chart card can live in a
  // detached popup whose DOM was built by JS running in the opener's realm,
  // and an observer from the wrong realm has its delivery tied to the wrong
  // document's frame lifecycle (same bug class as the note in
  // renderWaferMap.ts's own observer).
  const win = el.ownerDocument.defaultView ?? window;
  let queued = 0;
  const ro = new win.ResizeObserver(() => {
    if (queued) return;
    queued = win.requestAnimationFrame(() => { queued = 0; onResize(); });
  });
  ro.observe(el);
  return {
    disconnect: () => {
      if (queued) win.cancelAnimationFrame(queued);
      queued = 0;
      ro.disconnect();
    },
  };
}

// ── Fill-height canvas (tab takes over the full container) ─────────────────────
// The Analysis tab always gives its content the full container height (unlike
// tsmap's original grid-vs-modal duality), so a fill-canvas here just reads
// the card's actual flex-allocated height every draw.

/**
 * Sets `card`'s own min-height so `body` can actually display
 * `contentHeight` px of content without `body`'s own `overflow-y: auto`
 * (see `cardShell`) silently turning any shortfall into a scrollbar.
 * Computed from `card`'s *live* chrome overhead (heading row, hint text,
 * padding) — not a guessed constant passed in from elsewhere, so it can
 * never drift out of sync with what the panel actually needs (a fixed
 * `card.style.minHeight` guessed once by the composer, as `analysisTab.ts`
 * used to do, drifts the moment hint text length or content height changes).
 *
 * Always *sets* the value fresh, never just grows it — `card`'s container
 * isn't always monotonically growing. The chart-expand modal
 * (`openChartExpandModal`) reparents this same card into a *resizable* box
 * (drag-resize, maximize/restore); a "only grow, never shrink" policy would
 * leave a stale, too-large min-height stuck from a bigger prior size after
 * the modal shrinks, forcing the exact overflow this function exists to
 * prevent. The overhead is measured from `card`'s other children
 * (`cardOverhead`), so it is the same whether or not the card is currently
 * stretched, and one call is exact. Ask for the height the content NEEDS,
 * never the height the card was given — the latter can only ever grow.
 *
 * The Analysis tab composes several of these cards into one CSS Grid row
 * per section (`makeChartGridWrap`); nothing about that grid's own row
 * auto-sizing knows a card needs more room unless the card itself asks for
 * it via `min-height` — a `position: absolute` canvas (`applyCanvasFlow`) is
 * out of normal flow and invisible to it, and even an in-flow one won't ask
 * on its own before this runs.
 *
 * Shared by two different content-sizing patterns:
 * - `chartFillHeight` below: canvas fills whatever's left in `body`.
 * - Panels with a fixed row cap and their own deliberate inner scroll area
 *   for the rest (`barPanel.ts`, `boxplot.ts`, `binCluster.ts`) call this
 *   directly with their visible-rows height.
 */
export function growCardToFitContent(card: HTMLElement, body: HTMLElement, contentHeight: number): void {
  const next = `${cardOverhead(card, body) + contentHeight}px`;
  // Every panel observes `card` and calls this from inside that callback, so an
  // unconditional write re-invalidates the very element being observed and the
  // browser reports "ResizeObserver loop completed with undelivered
  // notifications". Writing only on an actual change lets the loop terminate:
  // the corrective pass this function is designed around still happens, but the
  // pass after it is a no-op instead of another notification.
  if (card.style.minHeight !== next) card.style.minHeight = next;
}

/**
 * Everything in `card` that is not `body`, as a height: the in-flow siblings
 * (heading, controls, hint, footer — margins included) plus, for a border-box
 * card, its own padding and border. `card.style.minHeight = overhead + content`
 * then gives `body` exactly `content`.
 *
 * Measured from the siblings, never as `card.offsetHeight - body.clientHeight`,
 * which it used to be. That difference is only the overhead while the card is
 * exactly as tall as it asked to be: stretch it (a grid row matching a taller
 * neighbour, or the expand modal) and the stretch is counted as overhead, baked
 * into the next min-height, and the card grows on every redraw. Several panels
 * opted out of stretching (`alignSelf: 'start'`) for that reason alone, which
 * left them at grid-card size inside the expand modal.
 */
function cardOverhead(card: HTMLElement, body: HTMLElement): number {
  const view = card.ownerDocument.defaultView ?? window;
  const cs = view.getComputedStyle(card);
  let h = 0;
  for (const child of Array.from(card.children)) {
    if (child === body) continue;
    const el = child as HTMLElement;
    const ccs = view.getComputedStyle(el);
    if (ccs.display === 'none' || ccs.position === 'absolute' || ccs.position === 'fixed') continue;
    h += el.offsetHeight + (parseFloat(ccs.marginTop) || 0) + (parseFloat(ccs.marginBottom) || 0);
  }
  if (cs.boxSizing === 'border-box') {
    h += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  }
  return h;
}

/** Outer height of `body`'s children other than `except` — what sits beside
 *  the element that is being sized. */
function siblingsHeight(body: HTMLElement, except: Element): number {
  const view = body.ownerDocument.defaultView ?? window;
  let h = 0;
  for (const child of Array.from(body.children)) {
    if (child === except) continue;
    const el = child as HTMLElement;
    const cs = view.getComputedStyle(el);
    if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue;
    h += el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  }
  return h;
}

// ── Right-click on a wafer's mark ────────────────────────────────────────────

/**
 * Right-click on one wafer's bar, box or point. The chart hands over the wafer
 * and the test it is showing; the handler owns the event (`preventDefault` to
 * replace the browser's menu) and decides what to offer — Insights opens the
 * drilldown menu on that wafer. Group rows (several wafers pooled) never call it.
 */
export type WaferContextMenuHandler = (waferIndex: number, testNumber: number | undefined, e: MouseEvent) => void;

/** The tooltip line saying a mark has one — one wording on every chart. */
export const WAFER_MENU_HINT = '<br><em>right-click: charts for this wafer</em>';

// ── Population wording ───────────────────────────────────────────────────────

/**
 * How many dies a chart is drawn from, and who they are: "12 dies", "12 dies
 * selected on W03", or "10 of 12 dies selected on W03 (partial and
 * edge-excluded dies left out)" when eligibility dropped some — which a
 * hand-picked selection makes visible in a way a whole wafer does not.
 *
 * `counted` is what the chart actually used; `total` what it was given.
 * `population` omitted = the view's own population, which says so elsewhere.
 */
export function populationPhrase(counted: number, total: number, population?: string): string {
  const n = counted.toLocaleString();
  const unit = counted === 1 ? 'die' : 'dies';
  if (!population) return `${n} ${unit}`;
  if (counted === total) return `${n} ${unit} ${population}`;
  return `${n} of ${total.toLocaleString()} dies ${population} (partial and edge-excluded dies left out)`;
}

// ── Growing inside the expand modal ──────────────────────────────────────────
//
// In the Insights grid a card is the size it asks for. Expanded, it sits in a
// box the user sized (or maximised), and must use that space — in the direction
// that suits the chart, which `openChartExpandModal` reads from
// `data-wmap-chart-grow`:
//
// - `plot` (default) — a continuous plot fills width and height.
// - `rows` — one row per item: the bars take the width, the rows take the
//   height up to all of them, and the box opens sized to fit them. Taller rows
//   would only spread the same few bars apart.
// - `square` — a circle or a matrix of square cells grows to the shorter side.
//
// Growth beyond the grid size happens ONLY while expanded (`isExpandedCard`).
// In the grid a card that drew into whatever height a neighbour stretched its
// row to would change size with its neighbours; the grid layout is deliberate.

export type ChartGrow = 'plot' | 'rows' | 'square';

/** Declare how a card grows when expanded — see the block comment above. */
export function setChartGrow(card: HTMLElement, grow: ChartGrow): void {
  card.dataset.wmapChartGrow = grow;
}

/** True while `card` is in its expand modal. */
export function isExpandedCard(card: HTMLElement): boolean {
  return card.dataset.wmapExpanded === '1';
}

/** Height `body` has for content when it takes all of `card`'s free space,
 *  less `body`'s children other than `except`. */
export function bodyRoom(card: HTMLElement, body: HTMLElement, except?: Element): number {
  const view = card.ownerDocument.defaultView ?? window;
  const cs = view.getComputedStyle(card);
  const inner = card.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
  const border = cs.boxSizing === 'border-box'
    ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)
    : 0;
  // cardOverhead includes padding+border for a border-box card; `inner` has
  // already taken the padding off, so only the siblings are subtracted here.
  return inner - (cardOverhead(card, body) - border) - (except ? siblingsHeight(body, except) : 0);
}

/**
 * Height to show a list of rows at. The card asks for `cappedHeight` (the grid
 * size, rows beyond it scroll); expanded, it shows as many more rows as the
 * modal has room for, up to `fullHeight`. `besideHeight` is whatever else is in
 * `body` above the rows (a legend).
 *
 * The request never includes the extra: a card that asked for the height it had
 * been given would never shrink when the modal is made smaller.
 *
 * Also records the card's full height, for `openChartExpandModal` to open the
 * box at a size that shows every row.
 */
export function fitRowsHeight(
  card: HTMLElement, body: HTMLElement, cappedHeight: number, fullHeight: number, besideHeight = 0,
): number {
  growCardToFitContent(card, body, besideHeight + cappedHeight);
  card.dataset.wmapChartFullH = String(Math.ceil(cardOverhead(card, body) + besideHeight + fullHeight));
  if (!isExpandedCard(card)) return cappedHeight;
  const room = bodyRoom(card, body) - besideHeight;
  return Math.max(cappedHeight, Math.min(fullHeight, Math.floor(room)));
}

/**
 * Canvas height for a "fill the body" chart: siblings already in `body`
 * above the canvas (a stats label, a legend, ...) get their own natural
 * height, and the canvas gets whatever's left — floored at `minHeight` so
 * it never renders squashed below its own readable minimum. See
 * `growCardToFitContent` above for how `card` is kept large enough to
 * actually deliver that floor.
 */
export function chartFillHeight(card: HTMLElement, body: HTMLElement, canvas: HTMLCanvasElement, minHeight: number): number {
  // Outer height, margins included. `offsetHeight` alone under-measures every
  // sibling that has a margin, so the canvas was handed more room than actually
  // remained and overlapped whatever sat above it. This is the third place the
  // same omission appeared — `applyCanvasFlow`'s callers and the histogram's
  // own `siblingH` were the other two — which is why it is fixed here, at the
  // helper every chart shares, rather than a third time at a call site.
  const siblingHeight = siblingsHeight(body, canvas);
  growCardToFitContent(card, body, siblingHeight + minHeight);
  // Re-read after the resize above so a card that just changed size reports
  // its now-correct body height in the same pass, not next redraw.
  return Math.max(minHeight, body.clientHeight - siblingHeight);
}

/**
 * Position a chart canvas to fill its card below whatever sits above it.
 *
 * Pass the ELEMENT above, not a number. Callers passed `el.offsetHeight`, which
 * excludes margins — so the canvas began at that element's content edge and any
 * margin on it became overlap. The scatter legend's chips were drawn over by the
 * plot for exactly this reason, and the overlap grew the moment the legend was
 * given the breathing room it needed. A number is still accepted for a caller
 * that genuinely has only a measurement, but an element is always safer: it
 * cannot omit the part that made this wrong.
 */
/**
 * Device pixel ratio of the window `el` actually lives in.
 *
 * Not `window.devicePixelRatio`. A chart card can be reparented into a detached
 * popup (see `renderWaferGallery`'s detach), and that popup can sit on a
 * different display with a different ratio — reading the opener's global there
 * sizes the backing store for the wrong screen, which shows up as a blurry or
 * mis-scaled plot only on a multi-monitor setup. Eight of the ten charts read
 * the global; `trend` and `testPassRate` had already worked this out
 * separately, which is the usual sign the knowledge wants to live in one place.
 */
export function chartDpr(el: HTMLElement): number {
  return (el.ownerDocument.defaultView ?? window).devicePixelRatio || 1;
}

export interface PreparedCanvas {
  ctx: CanvasRenderingContext2D;
  theme: ChartCanvasColors;
}

/**
 * Size a chart canvas for the display and hand back a cleared, scaled context
 * plus the resolved theme.
 *
 * Every chart opened its draw with the same eight lines — backing store at
 * `cssW * dpr`, CSS size in px, `getContext`, `setTransform(dpr, …)`,
 * `clearRect`, the default font and baseline, then `resolveChartCanvasColors` —
 * and each one was a place to get the DPR from the wrong window (eight of ten
 * did), to forget `setTransform` after resizing, or to clear in device pixels
 * instead of CSS ones. None of that is per-chart knowledge.
 *
 * Returns `null` when the 2D context is unavailable, so a caller's `if (!prep)
 * return;` replaces the `getContext` null check it already had.
 *
 * The font and baseline are the common default, not a policy: a chart that
 * wants something else assigns over them, as several do per text run anyway.
 */
export function prepareCanvas(
  canvas: HTMLCanvasElement,
  card: HTMLElement,
  cssWidth: number,
  cssHeight: number,
): PreparedCanvas | null {
  const dpr = chartDpr(canvas);
  canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
  canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // After the transform, every coordinate below is CSS pixels — which is why
  // `clearRect` uses the CSS size, not the backing-store size.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
  ctx.textBaseline = 'middle';

  return { ctx, theme: resolveChartCanvasColors(card) };
}

export function applyCanvasFlow(canvas: HTMLCanvasElement, above: HTMLElement | number = 0): void {
  let topOffset: number;
  if (typeof above === 'number') {
    topOffset = above;
  } else {
    const cs = (above.ownerDocument.defaultView ?? window).getComputedStyle(above);
    topOffset = above.offsetTop + above.offsetHeight + (parseFloat(cs.marginBottom) || 0);
  }
  canvas.style.position = 'absolute';
  canvas.style.left = '0';
  canvas.style.right = '0';
  canvas.style.top = `${topOffset}px`;
  canvas.style.bottom = '0';
}

// ── Formatting ───────────────────────────────────────────────────────────────

/**
 * Format a bare numeric value (no unit) for chart labels/tooltips —
 * callers append their own unit string separately when they have one. Uses
 * `fmt`'s engineering-notation fallback (fixed decimal for [0.1, 9999],
 * `NEexp` outside that range) rather than a plain `.toFixed(2)`, which
 * silently collapsed small-scale measurements (e.g. a 33.3 pA mean, as
 * `3.33e-11`) to a misleading "0.00".
 */
export function formatValue(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return Number.isInteger(v) ? `${v}` : fmt(v, undefined, 'engineering');
}

/**
 * Shared axis formatter for a numeric chart axis: one SI scale chosen from
 * the largest-magnitude endpoint, applied to every tick, with the scaled
 * unit returned once as the axis label (e.g. ticks "861 · 1040 · 1220"
 * with label "(µA)") — the same `fmtColorbarAxis` contract the map's
 * colorbar uses, so axes never show raw exponent soup like "861E-6" next
 * to a tooltip that says "861 µA". Falls back to `formatValue` ticks and
 * no label when the test has no unit.
 *
 * Pass `step` — the tick spacing from `fitTicks` (`renderer/axisTicks.ts`) —
 * and every label carries exactly the decimals that step needs. `tickWithUnit`
 * is the same label with the scaled unit appended, for an axis with no
 * separate unit label.
 */
/** The bracketed note `axisLabel` carries after `name` ("Idsat_A (×10⁻⁶)" → "×10⁻⁶"), or '' when it is just the name. */
function exponentNote(axisLabel: string, name: string): string {
  const prefix = `${name} (`;
  return axisLabel.startsWith(prefix) && axisLabel.endsWith(')') ? axisLabel.slice(prefix.length, -1) : '';
}

export function makeAxisFormat(
  vRef: number,
  unit: string | undefined,
  step?: number,
  name?: string,
): { tick: (v: number) => string; tickWithUnit: (v: number) => string; unitLabel: string } {
  if (!unit && step === undefined) return { tick: formatValue, tickWithUnit: formatValue, unitLabel: '' };
  // A name that states its own unit keeps it unscaled and is the whole title, so no separate unit label is returned.
  const statesUnit = nameStatesUnit(name, unit);
  const { tickFmt, axisLabel, scaledUnit } = fmtColorbarAxis(vRef, statesUnit ? name : null, unit, 'engineering', step);
  return {
    tick: tickFmt,
    tickWithUnit: scaledUnit ? v => `${tickFmt(v)} ${scaledUnit}` : tickFmt,
    // A name that states its unit is the whole title; only an exponent note ("×10⁻⁶", for very small or large values) follows it.
    // That note is what fmtColorbarAxis added after the name, so it is read off the label past the name: a name that itself
    // ends in a bracketed unit ("Vth (mV)") has nothing after it and must not be mistaken for the note.
    unitLabel: statesUnit ? exponentNote(axisLabel, name!) : axisLabel,
  };
}

/**
 * Clear space between neighbouring labels on a horizontal axis, px. Enough to
 * keep labels visibly separate at the chart label size; any more costs density
 * — at 12 px a 200 px box plot of 0.86–1.56 fell from a 0.1 step to 0.2.
 */
const AXIS_LABEL_GAP_PX = 8;

/** Minimum distance between tick centres on a vertical axis, px — a label line and room around it. */
export const VERTICAL_TICK_SPACING_PX = 28;

/**
 * The spacing a horizontal axis's ticks need at a given step: the widest label
 * that step would draw — measured, in the context's current font — plus a gap.
 * Passed to `fitTicks`, which then picks the finest round step whose labels fit.
 */
export function horizontalTickSpacing(
  ctx: CanvasRenderingContext2D,
  vRef: number,
  unit: string | undefined,
): (step: number, ticks: number[]) => number {
  return (step, ticks) => {
    const fmt = makeAxisFormat(vRef, unit, step).tick;
    return ticks.reduce((w, t) => Math.max(w, ctx.measureText(fmt(t)).width), 0) + AXIS_LABEL_GAP_PX;
  };
}

/** Draw a small "(unit)" label at (x, y), restoring the context's text state afterward. */
export function drawAxisUnit(ctx: CanvasRenderingContext2D, unit: string, x: number, y: number, color: string): void {
  const prev = { textAlign: ctx.textAlign, textBaseline: ctx.textBaseline, fillStyle: ctx.fillStyle, font: ctx.font };
  ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(`(${unit})`, x, y);
  Object.assign(ctx, prev);
}

// ── PNG save ─────────────────────────────────────────────────────────────────
// Reuses toolbar.ts's saveImageBlob — the same save-hook dance renderWaferMap
// and renderWaferGallery already use — rather than a third parallel copy.

// ── What a card says around its canvas ───────────────────────────────────────────────────────────────────
//
// The title, the test or wafer a selector is set to, the line stating the population, the legend: these are page
// elements around the canvas, so a bare canvas (a saved PNG, a printed page whose controls were hidden) loses all of
// them and is a picture of unlabelled marks. They are read back from the card itself, so a panel states them once, on
// screen, and the saved and printed copies cannot disagree with it.

/** Text for a saved image or a printed page: what a caption says about the chart, without telling the reader to click. */
export function captionText(text: string): string {
  return text
    .split(' · ')
    .map(c => c.replace(/[\s·]+$/, '').trim())
    .filter(c => c && !/\b(click|clicks|drag|hover|right-click)\b/i.test(c) && !/\(.*(click|drag).*\)/i.test(c))
    .join(' · ');
}

const visible = (el: HTMLElement, root: HTMLElement): boolean => {
  for (let n: HTMLElement | null = el; n && n !== root.parentElement; n = n.parentElement) if (n.style.display === 'none') return false;
  return true;
};

const SELECT_CARET = /\s*[▾▼]\s*$/;

export interface CardContext {
  controls: string[];
  captions: string[];
  legend: Array<{ label: string; color: string }>;
}

/** The explicit extras a panel registered with `setPngDecor`, by card, so the print copy can read them too. */
const decorOf = new WeakMap<HTMLElement, () => PngDecor | undefined>();

/**
 * Reads what a card currently says around its canvas: its controls' settings ("Test: vth_n_mV · 1001", "Sort: yield"),
 * its caption elements (marked `data-wmap-caption`, with instructions to click or drag removed), and its legend.
 */
export function describeCard(card: HTMLElement): CardContext {
  const controls: string[] = [];
  const row = card.querySelector<HTMLElement>('[data-wmap-controls]');
  if (row) {
    for (const btn of row.querySelectorAll<HTMLElement>('button[aria-haspopup]')) {
      if (!visible(btn, row)) continue;
      const value = (btn.textContent ?? '').replace(SELECT_CARET, '').trim();
      if (!value) continue;
      const wrap = btn.closest('label');
      const own = wrap ? (wrap.textContent ?? '').replace(btn.textContent ?? '', '').replace(/[:\s]+$/, '').trim() : '';
      const name = own || btn.getAttribute('aria-label') || '';
      controls.push(name && name !== value ? `${name}: ${value}` : value);
    }
    for (const group of row.querySelectorAll<HTMLElement>('[role="radiogroup"]')) {
      if (!visible(group, row)) continue;
      const checked = group.querySelector<HTMLInputElement>('input:checked');
      const text = checked?.closest('label')?.textContent?.trim();
      if (text) controls.push(text);
    }
    for (const box of row.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')) {
      if (!visible(box, row)) continue;
      const text = box.closest('label')?.textContent?.trim();
      if (text) controls.push(text);
    }
  }
  const captions: string[] = [];
  for (const el of card.querySelectorAll<HTMLElement>('[data-wmap-caption]')) {
    if (!visible(el, card)) continue;
    const t = captionText((el.textContent ?? '').replace(/\s+/g, ' ').trim());
    if (t) captions.push(t);
  }
  const legend: CardContext['legend'] = [];
  for (const chip of card.querySelectorAll<HTMLElement>('button[aria-pressed]')) {
    const swatch = chip.querySelector<HTMLElement>('span');
    const color = swatch?.style.backgroundColor || swatch?.style.borderColor;
    const label = (chip.textContent ?? '').trim();
    if (label && color && color !== 'transparent') legend.push({ label, color });
  }
  // Legends that are spans, not buttons (the grouped bar charts'): a swatch and a name.
  for (const item of card.querySelectorAll<HTMLElement>('[data-wmap-legend] > span')) {
    const swatch = item.firstElementChild as HTMLElement | null;
    const color = swatch?.style.backgroundColor || swatch?.style.borderColor;
    const label = (item.textContent ?? '').trim();
    if (label && color && color !== 'transparent') legend.push({ label, color });
  }
  const extra = decorOf.get(card)?.();
  if (extra) {
    if (extra.controls) controls.push(...extra.controls);
    if (extra.caption !== undefined) { captions.length = 0; captions.push(...(typeof extra.caption === 'string' ? [extra.caption] : extra.caption)); }
    if (extra.legend) { legend.length = 0; legend.push(...extra.legend); }
  }
  return { controls, captions, legend };
}

/** A card's context as the extras of a saved image. */
function decorFor(card: HTMLElement): PngDecor {
  const ctx = describeCard(card);
  const extra = decorOf.get(card)?.();
  return {
    controls: ctx.controls, caption: ctx.captions,
    legend: ctx.legend.length ? ctx.legend : undefined,
    colorbar: extra?.colorbar,
  };
}

/**
 * Printed pages lose the interactive controls (they are hidden) and cannot use the on-screen hints (they tell the reader
 * to click). Each card therefore carries a block that is hidden on screen and shown in print, refilled just before
 * printing from the card's own current state.
 */
function refreshPrintBlocks(doc: Document): void {
  for (const card of doc.querySelectorAll<HTMLElement>('[data-wmap-chart-card]')) {
    const block = card.querySelector<HTMLElement>(':scope > [data-wmap-print-only]');
    if (!block) continue;
    const ctx = describeCard(card);
    block.replaceChildren();
    const lines = [ctx.controls.length ? ctx.controls.join(' · ') : '', ...ctx.captions].filter(Boolean);
    for (const line of lines) {
      const div = doc.createElement('div');
      div.textContent = line;
      block.appendChild(div);
    }
    // The on-screen captions say the same with instructions added; on paper the block above replaces them.
    for (const el of card.querySelectorAll<HTMLElement>('[data-wmap-caption]')) el.setAttribute('data-wmap-noprint', '1');
  }
}

const printHooked = new WeakSet<Document>();
function ensurePrintCaptions(doc: Document): void {
  if (printHooked.has(doc)) return;
  printHooked.add(doc);
  const style = doc.createElement('style');
  style.textContent = '@media print{[data-wmap-print-only]{display:block!important}}';
  doc.head.appendChild(style);
  const win = doc.defaultView;
  win?.addEventListener('beforeprint', () => refreshPrintBlocks(doc));
  // Engines that do not fire beforeprint tell us through the print media query instead.
  try { win?.matchMedia?.('print').addEventListener?.('change', e => { if (e.matches) refreshPrintBlocks(doc); }); } catch { /* no matchMedia */ }
}

/** What a saved chart carries besides its canvas: the legend and the statement of what it shows are DOM, not canvas. */
export interface PngDecor {
  /** Which test, wafer, group or sort the card's controls are set to ("Test: vth_n_mV · 1001"): a chart saved without them is unlabelled. */
  controls?: readonly string[];
  /** The population and what was combined or left out, under the title: a line, or several. */
  caption?: string | readonly string[];
  /** The colour key of a chart coloured by category. */
  legend?: ReadonlyArray<{ label: string; color: string }>;
  /** The colour key of a chart coloured on a gradient. */
  colorbar?: { label: string; lo: string; hi: string; mid?: string; /** Captions under the strip, at their place along it (0 to 1). */ ticks?: ReadonlyArray<{ at: number; text: string }>; color: (t: number) => string };
}

export interface PngHeader {
  /** The card the chart lives in: its colours are the saved image's, so a dark theme saves a legible dark image. */
  card: HTMLElement;
  title: string;
  decor?: PngDecor;
}

/** The first background colour that is not transparent, up the tree from `el`; white when there is none. */
function opaqueBackground(el: HTMLElement): string {
  const win = el.ownerDocument.defaultView;
  for (let node: HTMLElement | null = el; node && win; node = node.parentElement) {
    const bg = win.getComputedStyle(node).backgroundColor;
    if (bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return '#ffffff';
}

/**
 * The canvas as it is saved: under a header that names the chart, states what it shows, and carries the legend.
 * A bare canvas saved with none of these is a picture of unlabelled marks: the title, the population ("6 wafers · 3,966
 * dies"), and the key to the colours live in the card around the canvas, not in it.
 */
export function composeChartPng(canvas: HTMLCanvasElement, header?: PngHeader): HTMLCanvasElement {
  const doc = canvas.ownerDocument;
  const flat = doc.createElement('canvas');
  // Pixels per CSS pixel: from the canvas on screen, or, for a copy made for the picture (not on screen), as it says.
  const s = Math.max(1, Number(canvas.dataset.wmapPixelRatio) || canvas.width / (canvas.clientWidth || canvas.width));
  const width = canvas.width;
  const probe = doc.createElement('canvas').getContext('2d');
  const pad = 12 * s;
  const font = (px: number, weight = '400') => `${weight} ${px * s}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const measure = (text: string, f: string): number => { if (!probe) return text.length * 7 * s; probe.font = f; return probe.measureText(text).width; };

  // Lay the header out first (its height sets the canvas size), then draw it.
  type Op = { kind: 'text'; text: string; x: number; y: number; font: string; alpha: number }
    | { kind: 'dot'; x: number; y: number; r: number; color: string }
    | { kind: 'strip'; x: number; y: number; w: number; h: number; color: (t: number) => string };
  const ops: Op[] = [];
  let y = 0;
  if (header) {
    y = pad;
    ops.push({ kind: 'text', text: header.title, x: pad, y: y + 14 * s, font: font(16, '600'), alpha: 1 });
    y += 24 * s;
    const decor = header.decor;
    const lines: Array<{ text: string; alpha: number }> = [];
    if (decor?.controls?.length) lines.push({ text: decor.controls.join(' · '), alpha: 1 });
    for (const c of decor?.caption === undefined ? [] : typeof decor.caption === 'string' ? [decor.caption] : decor.caption) lines.push({ text: c, alpha: 0.75 });
    const f = font(12);
    for (const { text, alpha } of lines) {
      let line = '';
      for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && measure(next, f) > width - 2 * pad) { ops.push({ kind: 'text', text: line, x: pad, y: y + 11 * s, font: f, alpha }); y += 17 * s; line = word; }
        else line = next;
      }
      if (line) { ops.push({ kind: 'text', text: line, x: pad, y: y + 11 * s, font: f, alpha }); y += 17 * s; }
    }
    if (decor?.legend?.length) {
      y += 4 * s;
      const f = font(12);
      let x = pad;
      for (const item of decor.legend) {
        const w = 14 * s + measure(item.label, f) + 14 * s;
        if (x > pad && x + w > width - pad) { x = pad; y += 18 * s; }
        ops.push({ kind: 'dot', x: x + 5 * s, y: y + 7 * s, r: 5 * s, color: item.color });
        ops.push({ kind: 'text', text: item.label, x: x + 14 * s, y: y + 11 * s, font: f, alpha: 1 });
        x += w;
      }
      y += 20 * s;
    }
    if (decor?.colorbar) {
      y += 4 * s;
      const f = font(12), cb = decor.colorbar;
      let x = pad;
      ops.push({ kind: 'text', text: cb.label, x, y: y + 10 * s, font: f, alpha: 1 });
      x += measure(cb.label, f) + 10 * s;
      ops.push({ kind: 'text', text: cb.lo, x, y: y + 10 * s, font: f, alpha: 0.75 });
      x += measure(cb.lo, f) + 6 * s;
      ops.push({ kind: 'strip', x, y: y + 1 * s, w: 200 * s, h: 10 * s, color: cb.color });
      // The centre caption sits under the strip; the high label stays beside the strip's end.
      if (cb.mid) ops.push({ kind: 'text', text: cb.mid, x: x + 100 * s - measure(cb.mid, f) / 2, y: y + 22 * s, font: f, alpha: 0.75 });
      if (cb.ticks) for (const tk of cb.ticks) ops.push({ kind: 'text', text: tk.text, x: x + tk.at * 200 * s - measure(tk.text, f) / 2, y: y + 22 * s, font: f, alpha: 0.75 });
      x += 206 * s;
      ops.push({ kind: 'text', text: cb.hi, x, y: y + 10 * s, font: f, alpha: 0.75 });
      y += (cb.mid || cb.ticks ? 32 : 20) * s;
    }
    y += 6 * s;
  }

  flat.width = width;
  flat.height = Math.ceil(canvas.height + y);
  const ctx = flat.getContext('2d')!;
  ctx.fillStyle = header ? opaqueBackground(header.card) : '#ffffff';
  ctx.fillRect(0, 0, flat.width, flat.height);
  if (header) {
    const win = doc.defaultView;
    const ink = win ? win.getComputedStyle(header.card).color || '#222222' : '#222222';
    ctx.textBaseline = 'alphabetic';
    for (const op of ops) {
      if (op.kind === 'text') { ctx.font = op.font; ctx.fillStyle = ink; ctx.globalAlpha = op.alpha; ctx.fillText(op.text, op.x, op.y); ctx.globalAlpha = 1; }
      else if (op.kind === 'dot') { ctx.fillStyle = op.color; ctx.beginPath(); ctx.arc(op.x, op.y, op.r, 0, Math.PI * 2); ctx.fill(); }
      else { for (let i = 0; i < op.w; i++) { ctx.fillStyle = op.color(i / Math.max(1, op.w - 1)); ctx.fillRect(op.x + i, op.y, 1, op.h); } }
    }
  }
  ctx.drawImage(canvas, 0, y);
  return flat;
}

/**
 * A host's report, as Insights cards see it: whether a chart is in it, and a way to add or remove one. Given, every chart
 * card in Insights has "Add to report" (or "Remove from report") in its ⋯ menu.
 */
export interface CardReportHook {
  /** Whether the report has this chart, by the catalogue's id for it (`catalogueCardId`). */
  has(cardId: string): boolean;
  /** Adds the chart, or removes it when the report has it. `title` is the card's heading as it is now. */
  toggle(cardId: string, title: string): void;
}

/** Each Insights view's report hook, by its root element: only cards inside it offer the row. */
const reportHooks = new WeakMap<Element, CardReportHook>();

/** Gives the chart cards inside `root` the host's report row (or takes it away). */
export function setCardReportHook(root: HTMLElement, hook: CardReportHook | undefined): void {
  if (hook) { reportHooks.set(root, hook); root.dataset.wmapReportScope = '1'; }
  else { reportHooks.delete(root); delete root.dataset.wmapReportScope; }
}

/** A card's chart canvas: its first canvas that is not a colour key (a heatmap's key strip comes before its chart). */
export function chartCanvasOf(card: HTMLElement): HTMLCanvasElement | null {
  return card.querySelector<HTMLCanvasElement>('canvas:not([data-wmap-key])');
}

/** A chart card's picture, as its Save as PNG makes it. */
export interface CardPicture { title: string; canvas: HTMLCanvasElement }

const pictureOf = new WeakMap<HTMLElement, () => CardPicture | undefined>();

/**
 * The picture a chart card's Save as PNG saves, made now from the card as it is: for a writer that shows charts (a
 * report). Undefined for a card with nothing to save (a table, a panel saved with its grid).
 */
export function cardPicture(card: HTMLElement): CardPicture | undefined {
  return pictureOf.get(card)?.();
}

export function saveCanvasPng(canvas: HTMLCanvasElement, filenameStem: string, onSaveImage?: SaveImageHandler, header?: PngHeader): void {
  composeChartPng(canvas, header).toBlob(blob => {
    if (blob) saveImageBlob(blob, filenameStem, onSaveImage);
  }, 'image/png');
}

// ── Card shell ───────────────────────────────────────────────────────────────

export interface CardShell {
  card: HTMLElement;
  heading: HTMLElement;
  controlsRow: HTMLElement;
  body: HTMLElement;
  /** What the card's Save as PNG adds under the title, besides the canvas (a caption, a legend). Read at the moment of saving. */
  setPngDecor(read: () => PngDecor | undefined): void;
  /** The canvas Save as PNG saves, made at the moment of saving, for a card that draws more than one (a grid of panels).
   *  Absent = the card's first canvas. */
  setPngCanvas(make: () => HTMLCanvasElement | null): void;
  /** The one line "About this chart" (or "About this table") shows (`cardAbout`). Absent = the menu has no About row. */
  setAbout(line: CardAboutLine | undefined): void;
  /** Rows of the card's own in its ⋯ menu, after Save as PNG (Edit as plot). Read each time the menu opens. */
  setMenuRows(read: () => CardMenuRow[]): void;
  /**
   * The card's stable id (`data-wmap-card-id`): what a saved choice of cards (a report's contents) names it by. A plot card's
   * is its plot's id; a built-in card that is not a plot has `cardKindId(kind)`. Never renamed once released.
   */
  setCardId(id: string): void;
}

/** A row of a card's own in its ⋯ menu: an action, or one greyed with the reason it cannot run now. */
export interface CardMenuRow { label: string; onClick: () => void; disabledHint?: string }

/** Which of a card's own chrome is drawn. Every part is drawn unless it is set to false. */
export interface CardChrome {
  /** The title row's text. */
  title?: boolean;
  /** The ⋯ menu (save as PNG, save or copy data, about this chart). */
  menu?: boolean;
  /** The expand button. */
  expand?: boolean;
  /** The card's own border, background and padding: false leaves the chart on whatever is behind it. */
  frame?: boolean;
}

export interface CardShellOptions {
  /** Default true. False for a card whose image is saved by something else (a panel of a grid, saved with the grid). */
  png?: boolean;
  /** Which of the card's chrome to draw; all of it when absent. */
  chrome?: CardChrome;
}

/**
 * The card frame — background, border, radius, padding, numeral alignment.
 * Shared so a card is a card wherever it is built: `cardShell` (chart panels)
 * and `insightsTab`'s `plainCard` (the test-value and functional tables) both
 * take it from here. They previously restated these values independently and
 * drifted apart.
 */
/** Size of the colour chip that stands for a data series. */
const CHART_SWATCH_SIZE = '10px';

/**
 * THE colour chip that stands for a data series, everywhere in the chart suite.
 *
 * Returned as a CSS string so an `innerHTML` row and a real element can both
 * use it without a second copy.
 *
 * There were three: a 9px rounded square written as an HTML string (histogram
 * tooltip), a 9px circle written as a style object (scatter legend), and an
 * 11px bordered square with a dashed variant (process capability). Each was
 * reasonable alone; together they meant the same idea looked different in every
 * chart a reader moved between.
 *
 * One shape, deliberately — an earlier version made shape a parameter so a bar
 * chart could keep a block and a scatter a dot, on the theory that a chip
 * should mirror its mark. That is a defensible idea and it is not what these
 * are for: they are a colour key, read across charts, and the sameness is worth
 * more than the echo. A pill also matches `sevDot` in the Summary panel, so the
 * app has one idiom rather than one per surface.
 *
 * `outline` is the single real variant: capability needs "no spec limits, no
 * Ppk" to read as absent rather than as another colour, which a hollow dashed
 * chip does and a filled one cannot.
 */
export function chartSwatchCss(color: string, variant: 'solid' | 'outline' = 'solid'): string {
  return [
    'display:inline-block',
    `width:${CHART_SWATCH_SIZE}`,
    `height:${CHART_SWATCH_SIZE}`,
    `border-radius:${RADIUS.pill}`,
    `background:${variant === 'outline' ? 'transparent' : color}`,
    `border:1px ${variant === 'outline' ? 'dashed' : 'solid'} ${color}`,
    'box-sizing:border-box',
    'flex-shrink:0',
  ].join(';');
}

/** Opacity of a series-legend chip that is NOT in the current selection. */
const LEGEND_DIM_OPACITY = '0.35';

export interface SeriesLegendItem {
  el: HTMLButtonElement;
  /** `selected` = this series is picked; `dimmed` = a selection exists elsewhere. */
  setState(state: { selected: boolean; dimmed: boolean }): void;
}

/**
 * THE clickable chip in a chart's series legend.
 *
 * There were two, built independently: the scatter's category filter and the
 * histogram's group emphasis. Same control, same job — click a colour to narrow
 * what the plot shows — and they differed in every particular: pill versus no
 * border, a shared swatch versus a 10px square, `wireControlHover` versus a
 * `filter: brightness(0.94)` that is invisible on a dark theme, and 0.35 versus
 * 0.45 dimming.
 *
 * They also each hit the same trap. Both marked "selected" with a BACKGROUND,
 * which `wireControlHover` owns: it snapshots a resting background on first
 * hover and restores it on leave, so hovering a chip before clicking wiped the
 * selection's look, and hovering a selected one left the look behind after it
 * was deselected — chips displaying a state they were not in. Selection lives
 * on `borderColor` and `fontWeight` here for that reason: neither is a channel
 * hover touches, and weight means the cue is not colour alone.
 */
export function makeSeriesLegendItem(
  label: string,
  color: string,
  ownerDocument: Document = document,
): SeriesLegendItem {
  const el = ownerDocument.createElement('button');
  el.type = 'button';
  Object.assign(el.style, {
    display: 'inline-flex', alignItems: 'center', gap: SPACE.xs,
    padding: `${SPACE.xs} ${SPACE.md}`, borderRadius: RADIUS.pill,
    border: `1px solid ${CLR.menuBorder}`, background: 'none', cursor: 'pointer',
    fontSize: FONT.body, color: CLR.text, whiteSpace: 'nowrap',
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(el, 'bare');

  const dot = ownerDocument.createElement('span');
  dot.style.cssText = chartSwatchCss(color);
  el.append(dot, ownerDocument.createTextNode(label));

  return {
    el,
    setState({ selected, dimmed }) {
      el.style.borderColor = selected ? CLR.iconActive : CLR.menuBorder;
      el.style.fontWeight = selected ? '600' : '400';
      el.style.opacity = dimmed ? LEGEND_DIM_OPACITY : '1';
      el.setAttribute('aria-pressed', selected ? 'true' : 'false');
    },
  };
}

export function cardFrameStyle(): Partial<CSSStyleDeclaration> {
  return {
    background: CLR.menuBg,
    border: `1px solid ${CLR.menuBorder}`,
    borderRadius: RADIUS.container,
    padding: SPACE.xl,
    fontVariantNumeric: 'tabular-nums',
  };
}

/** A card header's square icon button (Expand, ⋯). */
function styleHeaderBtn(btn: HTMLButtonElement): void {
  Object.assign(btn.style, {
    ...controlStyle('outlined'),
    color: CLR.label, padding: '0', width: '22px', height: '22px', lineHeight: LEADING.none, flexShrink: '0',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(btn);
}

/**
 * Two cards that are two views of one idea (a heatmap and a diagram of the same regions) as one place in the grid: a
 * View choice in each card's header shows one and hides the other. Each stays a whole card, so its menu, About line and
 * Expand are its own; the first is shown to begin with.
 */
export function pairCards(views: Array<{ label: string; card: HTMLElement }>, ownerDocument: Document = document): HTMLElement {
  const host = ownerDocument.createElement('div');
  host.dataset.wmapCardPair = '1';
  Object.assign(host.style, { display: 'flex', flexDirection: 'column', minWidth: '0', minHeight: '0', flex: '1 1 0' } as Partial<CSSStyleDeclaration>);
  const shown = views.map(v => v.card.style.display);
  const segs: Array<{ setValue(value: string): void }> = [];
  const show = (index: number): void => {
    views.forEach((v, i) => { v.card.style.display = i === index ? shown[i] : 'none'; });
    // Each card has a control of its own, and each keeps its own checked state: without this a card shown again still reads as
    // the view it was left on, and choosing that view does nothing because it already looks chosen.
    for (const seg of segs) seg.setValue(String(index));
  };
  views.forEach((v, i) => {
    const row = [...v.card.children].find(c => c.querySelector('[data-wmap-card-expand]')) as HTMLElement | undefined;
    const seg = makeSegmented(views.map((w, k) => [String(k), w.label] as [string, string]), String(i), value => { show(Number(value)); }, ownerDocument);
    segs.push(seg);
    seg.dataset.wmapCardView = '1';
    // After the heading, before the header's buttons.
    if (row?.firstElementChild) row.firstElementChild.after(seg);
    host.appendChild(v.card);
  });
  show(0);
  return host;
}

export function cardShell(title: string, onSaveImage?: SaveImageHandler, ownerDocument: Document = document, opts: CardShellOptions = {}): CardShell {
  const card = ownerDocument.createElement('div');
  // Stable test/tooling hooks — this card carries no other id/class, and
  // its heading is a bare div otherwise matched only by user-visible text.
  // Follows the existing data-wmap-* convention
  // (data-wmap-toolbar, data-wmap-finding, …) — not for styling.
  card.dataset.wmapChartCard = '1';
  card.dataset.wmapChartTitle = title;
  Object.assign(card.style, {
    display: 'flex', flexDirection: 'column',
    ...cardFrameStyle(),
    minWidth: '0', minHeight: '0', flex: '1 1 0', position: 'relative',
  } as Partial<CSSStyleDeclaration>);

  const headingRow = card.ownerDocument.createElement('div');
  Object.assign(headingRow.style, { display: 'flex', alignItems: 'center', gap: SPACE.sm,
    paddingBottom: '6px', marginBottom: SPACE.md, borderBottom: `1px solid ${CLR.menuBorder}` } as Partial<CSSStyleDeclaration>);
  const heading = card.ownerDocument.createElement('div');
  heading.textContent = title;
  Object.assign(heading.style, { color: CLR.value, fontSize: FONT.heading, fontWeight: '600', flex: '1' } as Partial<CSSStyleDeclaration>);
  headingRow.appendChild(heading);

  // One themed tooltip for this card's own header controls, replacing the
  // native `title` they used to carry — see attachChartTip and the policy note
  // in toolbar.ts. Panels still make their own tooltip for hover DATA; this one
  // only serves the header, so the two never fight over the same element.
  const headerTip = makeTooltip(card);

  // Expand is a button of its own, as it is used all the time: in a menu it was two clicks for the commonest action.
  // Hidden while the card is in its window (`openChartExpandModal`).
  const expandBtn = card.ownerDocument.createElement('button');
  expandBtn.type = 'button';
  expandBtn.setAttribute('aria-label', 'Expand');
  expandBtn.innerHTML = ICONS.expand;
  expandBtn.dataset.wmapCardExpand = '1';
  styleHeaderBtn(expandBtn);
  attachChartTip(expandBtn, card, headerTip, 'Expand');
  markNoPrint(expandBtn);
  expandBtn.addEventListener('click', () => { if (!isExpandedCard(card)) openChartExpandModal(card, heading.textContent ?? title); });
  headingRow.appendChild(expandBtn);

  // One ⋯ menu for everything else the card offers about itself, rather than an icon each: a header of icons grows with
  // every new action, and the reader had to learn each glyph. Its rows are built when it opens, from what the card holds then.
  const menuBtn = card.ownerDocument.createElement('button');
  menuBtn.type = 'button';
  menuBtn.setAttribute('aria-label', 'Chart actions');
  menuBtn.innerHTML = ICONS.more;
  menuBtn.dataset.wmapCardMenu = '1';
  styleHeaderBtn(menuBtn);
  attachChartTip(menuBtn, card, headerTip, 'Chart actions');
  markMenuTrigger(menuBtn, false);
  markNoPrint(menuBtn);
  headingRow.appendChild(menuBtn);

  // "About this chart": one line under the heading, shown and hidden from the menu.
  const aboutLine = card.ownerDocument.createElement('div');
  aboutLine.dataset.wmapCardAbout = '1';
  aboutLine.setAttribute('role', 'note');
  Object.assign(aboutLine.style, { display: 'none', color: CLR.label, fontSize: FONT.body, marginBottom: SPACE.md } as Partial<CSSStyleDeclaration>);
  markNoPrint(aboutLine);
  let about: CardAboutLine | undefined;
  // The text is in the card only while it shows, so a hidden line is not read as part of the card (its text, a saved image).
  const showAbout = (on: boolean): void => { aboutLine.textContent = on ? about?.text ?? '' : ''; aboutLine.style.display = on ? '' : 'none'; };
  let pngCanvas: (() => HTMLCanvasElement | null) | undefined;
  let extraRows: (() => CardMenuRow[]) | undefined;
  // The card's picture: its canvas with what the card says around it, under the heading as it is now (a plot's title
  // follows its fields). A bare canvas is marks with no name. Save as PNG saves it, and a report shows it.
  const picture = (): CardPicture | undefined => {
    const canvas = pngCanvas ? pngCanvas() : chartCanvasOf(card);
    if (!canvas) return undefined;
    const t = heading.textContent || title;
    return { title: t, canvas: composeChartPng(canvas, { card, title: t, decor: decorFor(card) }) };
  };
  if (opts.png !== false) pictureOf.set(card, picture);
  const savePng = (): void => {
    const p = picture();
    p?.canvas.toBlob(blob => { if (blob) saveImageBlob(blob, p.title, onSaveImage); }, 'image/png');
  };
  const menuRows = (): CheckMenuRow[] => {
    const rows: CheckMenuRow[] = [];
    const act = (label: string, run: () => void, disabledHint?: string): CheckMenuRow =>
      ({ label, active: false, action: true, enabled: !disabledHint, disabledHint, onClick: () => { closeMenu?.(); run(); } });
    // A card that draws no canvas (a table) has no image to save; a panel of a grid is saved with its grid.
    if (opts.png !== false && (pngCanvas || chartCanvasOf(card))) rows.push(act('Save as PNG', savePng));
    for (const r of extraRows?.() ?? []) rows.push(act(r.label, r.onClick, r.disabledHint));
    // The host's report, for a chart card in Insights: the row says what a click will do.
    const scope = card.closest<HTMLElement>('[data-wmap-report-scope]');
    const hook = scope ? reportHooks.get(scope) : undefined;
    const reportId = card.dataset.wmapCardId;
    if (hook && reportId && opts.png !== false && (pngCanvas || chartCanvasOf(card))) {
      const id = catalogueCardId(reportId);
      rows.push(act(hook.has(id) ? 'Remove from report' : 'Add to report', () => hook.toggle(id, heading.textContent || title)));
    }
    if (about) {
      const shown = aboutLine.style.display !== 'none';
      rows.push({ label: `About this ${about.noun}`, active: shown, onClick: () => { closeMenu?.(); showAbout(!shown); } });
    }
    return rows;
  };
  let closeMenu: (() => void) | undefined;
  menuBtn.addEventListener('click', () => {
    if (menuBtn.getAttribute('aria-expanded') === 'true') { closeMenu?.(); return; }
    const rows = menuRows();
    if (rows.length === 0) return;
    closeMenu = openCommandMenu(menuBtn.getBoundingClientRect(), menuBtn, rows, `${heading.textContent || title}: chart actions`, { trigger: menuBtn, hook: 'wmapCardMenuList' });
  });
  // A host that embeds one chart in its own page draws it with as little of the card as it chooses.
  const chrome = opts.chrome;
  if (chrome) {
    const { title: titleOn, expand: expandOn, menu: menuOn, frame: frameOn } = chrome;
    if (titleOn === false) heading.style.display = 'none';
    if (expandOn === false) expandBtn.style.display = 'none';
    if (menuOn === false) menuBtn.style.display = 'none';
    if (titleOn === false && expandOn === false && menuOn === false) headingRow.style.display = 'none';
    else if (titleOn === false) Object.assign(headingRow.style, { justifyContent: 'flex-end', borderBottom: 'none', paddingBottom: '0', marginBottom: SPACE.xs } as Partial<CSSStyleDeclaration>);
    if (frameOn === false) Object.assign(card.style, { background: 'transparent', border: 'none', borderRadius: '0', padding: '0' } as Partial<CSSStyleDeclaration>);
  }
  card.appendChild(headingRow);
  card.appendChild(aboutLine);

  // Hidden on screen, shown in print, filled from the card's state just before printing (see ensurePrintCaptions).
  const printBlock = card.ownerDocument.createElement('div');
  printBlock.dataset.wmapPrintOnly = '1';
  Object.assign(printBlock.style, { display: 'none', color: CLR.label, fontSize: FONT.body, marginBottom: SPACE.sm } as Partial<CSSStyleDeclaration>);
  card.appendChild(printBlock);
  ensurePrintCaptions(card.ownerDocument);

  const controlsRow = card.ownerDocument.createElement('div');
  controlsRow.dataset.wmapControls = '1';
  Object.assign(controlsRow.style, {
    display: 'flex', gap: SPACE.sm, marginBottom: SPACE.md, flexWrap: 'wrap', alignItems: 'center',
  } as Partial<CSSStyleDeclaration>);
  markNoPrint(controlsRow);   // dropdowns and toggles are for the screen; their settings print as text in the block above
  card.appendChild(controlsRow);

  const body = card.ownerDocument.createElement('div');
  // No overflow-y by default. `growCardToFitContent`'s whole contract is
  // "card grows to make body exactly big enough for its content" — a
  // panel that trusts that contract should never need to scroll body at
  // all. Letting body scroll "just in case" is actively harmful: a
  // scrollbar toggling on/off changes body's own width, which can change
  // wrapped content's height (e.g. a flex-wrap legend), which changes the
  // size growCardToFitContent computes next, which can re-toggle the
  // scrollbar — an unbounded resize loop with no natural fixed point.
  // Panels whose content can genuinely outgrow their cap (boxplot's body
  // directly, or barPanel/binCluster's own inner scrollArea) opt back
  // into overflow-y themselves, deliberately, at the one place that needs
  // it — matching toCanvas.ts's own read-only sizing pattern, where a
  // canvas never has any way to influence the size of what's sizing it.
  //
  // overflowX is 'hidden' too, not left at its 'visible' default: per the
  // CSS overflow spec, pairing 'visible' on one axis with a non-'visible'
  // value on the other forces the 'visible' one to compute as 'auto'
  // instead — so leaving x unset here would silently turn it into a real
  // scrollbar axis, defeating the point of hiding y. Panels with
  // deliberate horizontal scroll (capability/correlation, many test
  // columns) override this explicitly, same as the overflow-y opt-ins.
  Object.assign(body.style, { overflowX: 'hidden', overflowY: 'hidden', minHeight: '0', flex: '1', position: 'relative' } as Partial<CSSStyleDeclaration>);
  card.appendChild(body);

  return {
    card, heading, controlsRow, body,
    setPngDecor: read => { decorOf.set(card, read); },
    setPngCanvas: make => { pngCanvas = make; },
    setAbout: line => { about = line; showAbout(!!line && aboutLine.style.display !== 'none'); },
    setCardId: id => { card.dataset.wmapCardId = id; },
    setMenuRows: read => { extraRows = read; },
  };
}

/**
 * "How to read this: *Control charts* in the user guide" (no full stop), the title a link that opens the guide at that
 * section, beside the app (a separate window where the platform allows one, otherwise a floating window over it); an
 * open guide moves there. A saved image or print carries `guideCiteText` instead.
 */
export function guideCite(doc: Document, section: GuideSection, lead = 'How to read this'): HTMLSpanElement {
  const span = doc.createElement('span');
  span.append(`${lead}: `, guideLink(doc, section), ' in the user guide');
  return span;
}

/** A section's title as a link that opens the guide there. */
function guideLink(doc: Document, section: GuideSection): HTMLButtonElement {
  const link = doc.createElement('button');
  link.type = 'button';
  link.textContent = section.title;
  link.dataset.wmapGuideLink = section.id;
  Object.assign(link.style, {
    border: 'none', background: 'none', padding: '0', font: 'inherit', color: CLR.iconActive,
    textDecoration: 'underline', cursor: 'pointer',
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(link);
  link.addEventListener('click', () => openGuideAt(section.id, link));
  return link;
}

/** A footnote's "how to read this: *A* and *B* in the user guide", each title a link (`guideCite`). Nothing for none. */
export function appendGuideCites(el: HTMLElement, sections: readonly GuideSection[]): void {
  if (sections.length === 0) return;
  const doc = el.ownerDocument;
  el.append(' · how to read this: ');
  sections.forEach((s, i) => {
    if (i > 0) el.append(i === sections.length - 1 ? ' and ' : ', ');
    el.append(guideLink(doc, s));
  });
  el.append(' in the user guide');
}

/** A text box's look in an editor: the one style the plot, sweep and filter editors' boxes share. */
export function inputStyle(): Partial<CSSStyleDeclaration> {
  return {
    background: CLR.menuBg, color: CLR.text, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control,
    padding: `${SPACE.xs} ${SPACE.sm}`, fontSize: FONT.body, fontFamily: FONT.family, boxSizing: 'border-box', minWidth: '0',
  };
}

// ── Segmented control ────────────────────────────────────────────────────────
// A self-contained radio group (e.g. yield sort, hard/soft bin toggle) —
// ported from tsmap's charts/chartShell.ts.

export function makeSegmented(
  /** An option's optional third element is its hover hint, for a label that does not explain itself. */
  options: Array<[value: string, label: string, hint?: string]>,
  current: string,
  onChange: (value: string) => void,
  ownerDocument: Document = document,
  /** Smaller type/padding for the summary panel's 260px column, where the
   *  chart-card sizing overflows a section header. Charts keep the default. */
  compact = false,
): HTMLElement & { setValue(value: string): void } {
  const group = ownerDocument.createElement('div');
  group.setAttribute('role', 'radiogroup');
  // Each segment draws its own border and overlaps its neighbours by a pixel
  // (the padding takes the overlap back), so a row too long for its column
  // wraps onto a second line with every edge still drawn.
  Object.assign(group.style, { display: 'inline-flex', flexWrap: 'wrap', maxWidth: '100%', padding: '1px 0 0 1px' } as Partial<CSSStyleDeclaration>);
  const last = options.length - 1;
  const name = `seg-${Math.random().toString(36).slice(2, 9)}`;
  const paints: Array<() => void> = [];
  const radios: HTMLInputElement[] = [];

  options.forEach(([value, text, hint], i) => {
    const label = ownerDocument.createElement('label');
    if (hint) wireTooltip(label, hint);
    Object.assign(label.style, {
      display: 'inline-flex', alignItems: 'center',
      fontSize: FONT.body,
      padding:  compact ? '1px 6px' : '3px 10px',
      cursor: 'pointer', userSelect: 'none',
      border: `1px solid ${CLR.menuBorder}`, margin: '-1px 0 0 -1px',
      borderTopLeftRadius: i === 0 ? RADIUS.control : '0', borderBottomLeftRadius: i === 0 ? RADIUS.control : '0',
      borderTopRightRadius: i === last ? RADIUS.control : '0', borderBottomRightRadius: i === last ? RADIUS.control : '0',
    } as Partial<CSSStyleDeclaration>);

    wireControlHover(label, 'bare');
    const radio = ownerDocument.createElement('input');
    radio.type = 'radio';
    radio.name = name;
    radio.value = value;
    radio.checked = value === current;
    radios.push(radio);
    Object.assign(radio.style, { position: 'absolute', opacity: '0', width: '0', height: '0' } as Partial<CSSStyleDeclaration>);

    const paint = () => {
      label.style.background = radio.checked ? CLR.bgActive : CLR.menuBg;
      label.style.color = radio.checked ? CLR.iconActive : CLR.text;
      // The selected segment opts out of hover (see `wireControlHover`'s
      // data-on guard) — it is already painted as selected, and the shared
      // hover colour would erase the distinction under the pointer.
      label.dataset.on = radio.checked ? 'true' : 'false';
    };
    paints.push(paint);
    paint();

    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      for (const p of paints) p();
      onChange(value);
    });

    label.append(radio, ownerDocument.createTextNode(text));
    group.appendChild(label);
  });

  // Chosen from outside (another control of the same choice moved it): shows `value` without calling `onChange`.
  return Object.assign(group, {
    setValue(value: string): void {
      for (const r of radios) r.checked = r.value === value;
      for (const p of paints) p();
    },
  });
}

// ── First rows, then all of them ─────────────────────────────────────────────

/** The most a listed-in-full table is tall in a card before it scrolls: about twelve rows. */
const ALL_ROWS_MAX_PX = 360;

/**
 * A table that lists its first `first` rows, with a button to list every one and back. Listed in full it scrolls inside
 * `scroller` after `ALL_ROWS_MAX_PX`, so a lot of a hundred wafers is a scrolling table in a card of the usual size,
 * never a card as tall as all its rows (which also stretches every card beside it in the grid). `fill(all)` writes the
 * rows; the button is returned for the caller to place under the table. No button shows when every row fits the first.
 */
export function firstRowsToggle(
  doc: Document,
  o: { total: number; first: number; noun: string; scroller: HTMLElement; fill: (all: boolean) => void },
): HTMLButtonElement {
  let all = false;
  const more = doc.createElement('button');
  more.type = 'button';
  Object.assign(more.style, { ...controlStyle('outlined'), marginTop: SPACE.sm } as Partial<CSSStyleDeclaration>);
  wireControlHover(more);
  const apply = () => {
    o.fill(all);
    Object.assign(o.scroller.style, { maxHeight: all ? `${ALL_ROWS_MAX_PX}px` : '', overflowY: all ? 'auto' : '' } as Partial<CSSStyleDeclaration>);
    more.textContent = all ? `Show the first ${o.noun}` : `Show all ${o.total} ${o.noun}`;
    more.style.display = o.total > o.first ? '' : 'none';
  };
  more.addEventListener('click', () => { all = !all; apply(); });
  apply();
  return more;
}

// ── Drill-down back button ──────────────────────────────────────────────────
// Shared by any panel that drills in place (e.g. boxplot's grouped-overview →
// per-item rows) rather than restricting via a dropdown — ported from
// tsmap's charts/chartShell.ts.

export function makeBackButton(onBack: () => void, ownerDocument: Document = document): HTMLButtonElement {
  const btn = ownerDocument.createElement('button');
  btn.type = 'button';
  btn.textContent = '← Back';
  Object.assign(btn.style, {
    ...controlStyle('outlined'), background: CLR.menuBg, color: CLR.label,
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(btn);
  btn.addEventListener('click', onBack);
  return btn;
}

// ── Empty state ──────────────────────────────────────────────────────────────
// Every panel's "nothing to draw" message (no test selected, no data for the
// current selection, ...) used this exact div/style shape independently —
// factored out once every panel needed one.

export function renderEmptyState(body: HTMLElement, message: string, styleOverrides?: Partial<CSSStyleDeclaration>): void {
  const empty = body.ownerDocument.createElement('div');
  empty.textContent = message;
  Object.assign(empty.style, { color: CLR.label, fontSize: FONT.body, padding: '8px 0' } as Partial<CSSStyleDeclaration>);
  if (styleOverrides) Object.assign(empty.style, styleOverrides);
  body.appendChild(empty);
}

// ── Themed option list ───────────────────────────────────────────────────────
// One picker behind every "choose a value" control in the Insights tab (test,
// wafer, Group by, findings filters).
//
// A native `<select>` is deliberately NOT used. WebKitGTK — the Linux Tauri
// WebView a host like tsmap runs in — paints the closed box with native GTK
// chrome regardless of `CLR.*`, and the OPEN option list is OS-drawn in EVERY
// engine, so no CSS reaches it anywhere. `appearance: none` used to be applied
// here to win back the closed box, but it could never touch the popup, which
// left these pickers as the one part of an embedded map that couldn't follow
// its host's theme (tsmap has sixteen).
//
// Behaviour and styling follow "Option lists and menus: one visual contract"
// in UI_STANDARDS.md, the copy shared with tsmap: `listbox`/`option` roles
// (these are values, not commands), rows on roving `tabIndex = -1` so the
// BROWSER draws the focus ring, and exactly three visual states — selected
// (persistent `CLR.menuActive` tint), hover (transient `CLR.menuHover`), and
// focus (the ring; never hand-drawn here). A host page's own `:focus-visible`
// rule therefore styles these rows too, which is how an embedded map ends up
// matching the host's own controls for free.

export interface ListSelectOption {
  value: string;
  label: string;
  /** A heading shown above the first option of each run with the same group. The list stays one flat, searchable list. */
  group?: string;
  /** Why this option cannot be chosen now. It stays in the list, dimmed, with the reason after it, and does nothing when picked. */
  disabled?: string;
  /** A pin toggle at the end of the row: whether it is pinned, and the reader's pin or unpin. The list is rebuilt after it. */
  pin?: { pinned: boolean; toggle: () => void };
}

/**
 * A themed single-select picker: a trigger button plus an on-demand popup
 * listbox. Past `MENU_SEARCH_THRESHOLD` options a filter box is added (sharing
 * `makeMenuSearchBox` with toolbar.ts's plot-mode cascade, so every long list
 * in the library filters the same way).
 *
 * Exposes a settable `.value` matching `<select>.value` semantics — assigning
 * it moves the selection WITHOUT firing `onChange`, which callers rely on to
 * sync from an external click-through (the correlation matrix picking a cell)
 * without re-entering their own change handler.
 */
export function makeListSelect(
  optionsOrGetter: readonly ListSelectOption[] | (() => readonly ListSelectOption[]),
  selected: string,
  onChange: (value: string) => void,
  opts: {
    maxWidth?: string;
    ownerDocument?: Document;
    ariaLabel?: string;
    emptyText?: string;
    searchPlaceholder?: string;
    hook?: string;
  } = {},
): HTMLElement & { value: string } {
  const {
    maxWidth = '200px', ownerDocument = document, ariaLabel,
    emptyText, searchPlaceholder = 'Filter…', hook,
  } = opts;

  // A getter is read again each time the list opens, so a row's pin can reorder it without rebuilding the control.
  const readOptions = (): readonly ListSelectOption[] => typeof optionsOrGetter === 'function' ? optionsOrGetter() : optionsOrGetter;
  let options = readOptions();
  let current = selected;
  const labelFor = (v: string): string => options.find(o => o.value === v)?.label ?? '';

  const btn = ownerDocument.createElement('button');
  btn.type = 'button';
  // Stable hook for hosts driving this in automation. It stays on the trigger
  // (it used to sit on the `<select>` itself) so `[data-wmap-select="…"]`
  // keeps resolving to the one element you click to open the list.
  if (hook) btn.dataset.wmapSelect = hook;
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  Object.assign(btn.style, {
    fontSize: FONT.body, padding: `${SPACE.xxs} ${SPACE.sm}`, background: CLR.menuBg, color: CLR.text,
    border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control, maxWidth, textAlign: 'left',
    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: SPACE.sm,
    justifyContent: 'space-between',
  } as Partial<CSSStyleDeclaration>);
  wireControlHover(btn);
  markMenuTrigger(btn, false);

  const labelSpan = ownerDocument.createElement('span');
  Object.assign(labelSpan.style, { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
  const caret = ownerDocument.createElement('span');
  caret.textContent = '▾';
  caret.style.flex = '0 0 auto';
  btn.append(labelSpan, caret);

  const syncLabel = (): void => {
    labelSpan.textContent = options.length === 0 ? (emptyText ?? '(none)') : (labelFor(current) || emptyText || '(none)');
  };
  syncLabel();

  // An empty list is inert rather than opening an empty popup — same end state
  // as the `<select>.disabled` + single placeholder option this replaced.
  if (options.length === 0) {
    btn.disabled = true;
    btn.style.opacity = ALPHA.disabled;
    btn.style.cursor = 'default';
    return Object.defineProperty(btn, 'value', {
      get: () => current,
      set: (v: string) => { current = v; syncLabel(); },
    }) as HTMLButtonElement & { value: string };
  }

  let menu: HTMLDivElement | null = null;
  const closeMenu = (): void => {
    if (!menu) return;
    menu.remove();
    menu = null;
    markMenuTrigger(btn, false);
  };
  // Escape and picking an option both mean "I'm done, give focus back"; a
  // generic outside click does not (whatever was clicked should keep focus),
  // so the outside-click path below deliberately doesn't refocus.
  const closeMenuAndRefocus = (): void => { closeMenu(); btn.focus(); };

  function openMenu(): void {
    options = readOptions();
    const rect = btn.getBoundingClientRect();
    const win = ownerDocument.defaultView ?? window;
    const menuMinWidth = Math.max(rect.width, 220);
    const left = Math.min(rect.left, Math.max(4, (win.innerWidth ?? Infinity) - menuMinWidth - 4));
    menu = ownerDocument.createElement('div');
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', ariaLabel ?? 'Options');
    Object.assign(menu.style, {
      position: 'fixed', top: `${rect.bottom + 4}px`, left: `${left}px`,
      background: CLR.menuBg, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control,
      boxShadow: SHADOW.menu, zIndex: Z_BASE, minWidth: `${menuMinWidth}px`,
      maxHeight: '320px', overflowY: 'auto', padding: '4px 0', pointerEvents: 'auto',
    } as Partial<CSSStyleDeclaration>);

    const rows: { row: HTMLDivElement; label: string }[] = [];
    const visibleRows = (): HTMLDivElement[] => rows.filter(r => r.row.style.display !== 'none').map(r => r.row);
    // Group headings follow their rows: a heading with nothing under it after a search is hidden.
    const headings: { el: HTMLDivElement; first: number; last: number }[] = [];
    const syncHeadings = (): void => {
      for (const h of headings) h.el.style.display = rows.slice(h.first, h.last + 1).some(r => r.row.style.display !== 'none') ? '' : 'none';
    };

    if (options.length > MENU_SEARCH_THRESHOLD) {
      // `makeMenuSearchBox` stops all keydown propagation on the input itself
      // (so typing doesn't reach a host menu's key handling), which is why
      // arrow-key row navigation is wired explicitly below rather than relying
      // on bubbling into the delegated listener that mouse/focus events use.
      const searchBox = makeMenuSearchBox(query => {
        for (const r of rows) r.row.style.display = r.label.includes(query) ? '' : 'none';
        syncHeadings();
      }, searchPlaceholder, ownerDocument, visibleRows);
      // Contained: this z-index only has to beat its own siblings (the option
      // rows, which set none) INSIDE `menu`, and `menu` itself lives in
      // `menuLayerFor`'s shared elevated layer, so nothing outside this one
      // dropdown is ever compared against this literal. See UI_STANDARDS.md's
      // "position: sticky or fixed" entry before copying this elsewhere.
      Object.assign(searchBox.style, { position: 'sticky', top: '0', zIndex: '1', background: CLR.menuBg } as Partial<CSSStyleDeclaration>);
      searchBox.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); closeMenuAndRefocus(); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); visibleRows()[0]?.focus(); }
      });
      menu.appendChild(searchBox);
    }

    let lastGroup: string | undefined;
    for (const o of options) {
      if (o.group !== undefined && o.group !== lastGroup) {
        const head = ownerDocument.createElement('div');
        head.textContent = o.group;
        head.setAttribute('role', 'presentation');
        Object.assign(head.style, {
          padding: `${SPACE.sm} ${SPACE.xl} ${SPACE.xxs}`, fontSize: FONT.sub, color: CLR.label, fontWeight: '600',
        } as Partial<CSSStyleDeclaration>);
        menu.appendChild(head);
        headings.push({ el: head, first: rows.length, last: rows.length });
      }
      lastGroup = o.group;
      const isSelected = o.value === current;
      const row = ownerDocument.createElement('div');
      const rowLabel = ownerDocument.createElement('span');
      rowLabel.textContent = o.disabled ? `${o.label} — ${o.disabled}` : o.label;
      row.appendChild(rowLabel);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (o.disabled) row.setAttribute('aria-disabled', 'true');
      row.tabIndex = -1;   // roving tabindex — the ring comes from the browser
      Object.assign(row.style, {
        padding: `${SPACE.sm} ${SPACE.xl}`, fontSize: FONT.body, cursor: o.disabled ? 'default' : 'pointer',
        color: o.disabled ? CLR.label : isSelected ? CLR.iconActive : CLR.text, fontWeight: isSelected ? '700' : '400',
        opacity: o.disabled ? ALPHA.disabled : '',
        background: isSelected ? CLR.menuActive : 'transparent', whiteSpace: 'nowrap',
        ...(o.pin ? { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.xl } : {}),
      } as Partial<CSSStyleDeclaration>);
      if (o.pin) {
        const pin = o.pin;
        row.setAttribute('aria-keyshortcuts', 'P');
        const pinBtn = ownerDocument.createElement('span');
        // A drawn star, not a text glyph: the row's text stays the test's name, for the accessible name and for hosts
        // that find a row by it. The pin is reached by mouse here and by P on the row.
        const svgNs = 'http://www.w3.org/2000/svg';
        const star = ownerDocument.createElementNS(svgNs, 'svg');
        star.setAttribute('viewBox', '0 0 24 24');
        star.setAttribute('width', '14');
        star.setAttribute('height', '14');
        star.setAttribute('aria-hidden', 'true');
        const path = ownerDocument.createElementNS(svgNs, 'path');
        path.setAttribute('d', 'M12 2.5l2.9 6.2 6.8.8-5 4.7 1.3 6.7L12 17.5 6 20.9l1.3-6.7-5-4.7 6.8-.8z');
        path.setAttribute('fill', pin.pinned ? 'currentColor' : 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '2');
        path.setAttribute('stroke-linejoin', 'round');
        star.appendChild(path);
        pinBtn.appendChild(star);
        pinBtn.dataset.wmapPin = pin.pinned ? 'pinned' : 'unpinned';
        pinBtn.setAttribute('role', 'button');
        pinBtn.setAttribute('aria-label', `${pin.pinned ? 'Unpin' : 'Pin'} ${o.label} (or press P on the row)`);
        Object.assign(pinBtn.style, {
          cursor: 'pointer', color: pin.pinned ? CLR.iconActive : CLR.label, flex: '0 0 auto', padding: `0 ${SPACE.xs}`,
          display: 'inline-flex', alignItems: 'center',
        } as Partial<CSSStyleDeclaration>);
        wireControlHover(pinBtn, 'bare');
        wireTooltip(pinBtn, pin.pinned ? 'Unpin this test' : 'Pin this test to the top of every test list');
        const toggle = (e: Event): void => { e.preventDefault(); e.stopPropagation(); closeMenu(); pin.toggle(); openMenu(); };
        pinBtn.addEventListener('click', toggle);
        row.addEventListener('keydown', e => { if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) toggle(e); });
        row.appendChild(pinBtn);
      }
      // Hover only — NOT focus. Focus is the browser's ring; repainting the
      // background on focus too would make the two states indistinguishable
      // and re-invent the hand-drawn indicator the shared contract removes.
      // (`outline: none` used to be set here, which suppressed the ring
      // outright and forced exactly that.)
      row.addEventListener('mouseenter', () => { if (!isSelected && !o.disabled) row.style.background = CLR.menuHover; });
      row.addEventListener('mouseleave', () => { if (!isSelected) row.style.background = 'transparent'; });
      row.addEventListener('click', e => {
        e.stopPropagation();
        if (o.disabled) return;   // the reason is on the row; the list stays open
        current = o.value;
        syncLabel();
        closeMenuAndRefocus();
        onChange(o.value);
      });
      menu.appendChild(row);
      rows.push({ row, label: o.label.toLowerCase() });
      if (headings.length) headings[headings.length - 1].last = rows.length - 1;
    }

    // The shared roving-focus handler, NOT `wireMenuA11y`: that one also
    // focuses the first row on mount, which would steal focus straight back off
    // the search box's own autofocus. `wireListNavigation` is the key handling
    // without that — which is the only thing these two ever disagreed about.
    wireListNavigation(menu, visibleRows, closeMenuAndRefocus);

    // Shared menu layer (toolbar.ts), not straight to body — see menuLayerFor's
    // own doc comment: an Insights card is exactly the "persistent chrome"
    // shape that a bare Z_BASE menu could someday lose a stacking fight
    // against, the way the gallery's sticky header did to its own menus.
    menuLayerFor(btn).appendChild(menu);
    markMenuTrigger(btn, true);
    // Start keyboard navigation on the current selection, as a native select does.
    if (options.length <= MENU_SEARCH_THRESHOLD) {
      const selIdx = options.findIndex(o => o.value === current);
      visibleRows()[selIdx >= 0 ? selIdx : 0]?.focus();
    }
  }

  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (menu) { closeMenu(); return; }
    openMenu();
  });
  // Registered once (not per-open) and harmless while closed (menu is null).
  // Self-unregisters the first time it fires after `btn` has left the document
  // (panel destroyed/rebuilt), rather than holding a live reference to a dead
  // widget for the lifetime of the whole document.
  const onDocClick = (e: MouseEvent): void => {
    if (!btn.isConnected) { ownerDocument.removeEventListener('click', onDocClick); return; }
    if (menu && !menu.contains(e.target as Node) && !btn.contains(e.target as Node)) closeMenu();
  };
  ownerDocument.addEventListener('click', onDocClick);

  return Object.defineProperty(btn, 'value', {
    get: () => current,
    set: (v: string) => { current = v; syncLabel(); },
  }) as HTMLButtonElement & { value: string };
}

// ── Test picker ──────────────────────────────────────────────────────────────
// The "which parametric test" `<select>` (boxplot, histogram, scatter) —
// same styling, same "no tests" disabled fallback, same option-population
// loop in every panel that needed one.

export interface TestSelectItem {
  testNumber: number;
  name?: string;
  /** A derived test — listed as `"† name"`, like everywhere else it is named. */
  derived?: true;
}

/**
 * Picker labels for a list of tests: the derived mark in front of a derived
 * test's name, and — when the list holds any — measured names padded by the
 * mark's width so every name starts at about the same x. A list with no derived
 * test is plain names, unchanged.
 */
export function testOptionLabels(items: readonly TestSelectItem[]): string[] {
  const lane = items.some(t => t.derived);
  return items.map(t => (lane && !t.derived ? DERIVED_LANE_PAD : '') + markedTestLabel(t, t.testNumber));
}

/**
 * Below `MENU_SEARCH_THRESHOLD` tests this is a plain native `<select>`. Past
 * it, a long native dropdown becomes hard to scan, so it's replaced by a
 * button + filterable popup list (`makeSearchableTestCombo` below) — sharing
 * `makeMenuSearchBox` with the plot-mode test-value cascade submenu
 * (toolbar.ts's `buildModeMenuEl`) so both long test lists get the same
 * filter-as-you-type box instead of two independent implementations. Either
 * shape exposes a settable `.value` (string of the testNumber, same as a real
 * `<select>`) so callers (boxplot/histogram/scatter, syncing from an external
 * click-through) don't need to know which one they got.
 */
export function makeTestSelect(
  testOptions: readonly TestSelectItem[],
  selected: number | null,
  onChange: (testNumber: number) => void,
  opts: { maxWidth?: string; emptyText?: string; ownerDocument?: Document } = {},
): HTMLElement & { value: string } {
  const { maxWidth = '200px', emptyText = 'No parametric tests', ownerDocument = document } = opts;

  const labels = testOptionLabels(testOptions);
  // Pinned tests lead, under their own heading, whenever the list holds one; with none pinned it is the plain list.
  const buildOptions = (): ListSelectOption[] => {
    const all = testOptions.map((t, i) => ({ item: t, label: labels[i], pinned: isTestPinned(t.testNumber) }));
    const anyPinned = all.some(o => o.pinned);
    const toOption = (o: typeof all[number], group?: string): ListSelectOption => ({
      value: String(o.item.testNumber), label: o.label, ...(group ? { group } : {}),
      pin: { pinned: o.pinned, toggle: () => toggleTestPinned(o.item.testNumber) },
    });
    return anyPinned
      ? [...all.filter(o => o.pinned).map(o => toOption(o, 'Pinned')), ...all.filter(o => !o.pinned).map(o => toOption(o, 'All tests'))]
      : all.map(o => toOption(o));
  };

  return makeListSelect(
    buildOptions,
    selected !== null ? String(selected) : '',
    v => onChange(Number(v)),
    { maxWidth, ownerDocument, ariaLabel: 'Test', emptyText, searchPlaceholder: 'Filter tests…' },
  );
}

/** The two axis toggles plus the state behind them. */
export interface LinkedAxisPrefs {
  /** Current prefs — read these where the panel used its own locals. */
  get(): { includeLimits: boolean | undefined; clipOutliers: boolean; limits: LimitsShown };
  /**
   * Rebuild the toggles for the state the panel has just RESOLVED.
   *
   * Called from the redraw, because `includeLimits` is a tri-state: undefined
   * means "decide from the data" (`shouldIncludeLimitsByDefault`), and the
   * resolved answer is only known once the data range is. `hasLimits` decides
   * whether the limits toggle is offered at all, and `hasBothKinds` whether the
   * "Limits:" choice between test and spec limits is.
   */
  sync(resolvedIncludeLimits: boolean, hasLimits: boolean, hasBothKinds?: boolean): void;
  /**
   * Adopt prefs chosen elsewhere. Returns false — changing nothing — when they
   * already match. Deliberately does NOT fire `onUserChange`, the same
   * asymmetry `makeLinkedTestSelect` relies on to keep a broadcast from
   * bouncing back.
   */
  set(prefs: AxisPrefs): boolean;
}

/**
 * The linked axis toggles shared by the boxplot, histogram and trend panels.
 *
 * The third copy of one behaviour, and the second to be extracted: these three
 * each held their own `axisIncludesLimits`/`clipOutliers` pair, their own
 * `syncAxisToggles` building the same two `makeToggle`s into a row, their own
 * `onAxisPrefsChange` call in each handler, and a `setAxisPrefs` that was
 * byte-identical across all three.
 *
 * It worked, unlike the test selector it sits beside — but only because these
 * panels happen to rebuild their toggle row on every redraw, so an externally
 * set value is re-rendered as a side effect. The test select was built once and
 * never re-synced, and that is the whole difference between the two. Neither
 * arrangement was a decision; both were where the code happened to land.
 */
export function makeLinkedAxisPrefs(
  row: HTMLElement,
  initial: AxisPrefs | undefined,
  onUserChange: (prefs: AxisPrefs) => void,
  ownerDocument: Document = document,
): LinkedAxisPrefs {
  let includeLimits: boolean | undefined = initial?.includeLimits;
  let clipOutliers = initial?.clipOutliers ?? false;
  let limits: LimitsShown = initial?.limits ?? 'both';

  const fire = () => onUserChange({ includeLimits, clipOutliers, limits });

  return {
    get: () => ({ includeLimits, clipOutliers, limits }),
    sync(resolvedIncludeLimits, hasLimits, hasBothKinds = false) {
      row.innerHTML = '';
      if (hasBothKinds) {
        row.appendChild(makeLimitsSelect(limits, v => { limits = v; fire(); }, ownerDocument));
      }
      if (hasLimits) {
        row.appendChild(makeToggle('Axis includes limits', resolvedIncludeLimits, v => {
          includeLimits = v;
          fire();
        }, ownerDocument, 'Widen the axis to show every limit, even where the data sits well clear of them'));
      }
      row.appendChild(makeToggle('Clip outliers', clipOutliers, v => {
        clipOutliers = v;
        fire();
      }, ownerDocument, 'Narrow the axis so a few extreme values do not flatten the rest. Statistics still use every value'));
    },
    set(prefs) {
      const nextLimits = prefs.limits ?? 'both';
      if (prefs.includeLimits === includeLimits && prefs.clipOutliers === clipOutliers && nextLimits === limits) return false;
      includeLimits = prefs.includeLimits;
      clipOutliers = prefs.clipOutliers;
      limits = nextLimits;
      return true;
    },
  };
}

/** A test selector plus the "which test is active" state behind it. */
export interface LinkedTestSelect {
  /** The control, to append into a panel's `controlsRow`. */
  el: HTMLElement;
  /** Currently selected test, or null when there are none to choose. */
  get(): number | null;
  /**
   * Adopt a test chosen ELSEWHERE, syncing the control to match.
   *
   * Returns false — changing nothing — for an unknown test or one already
   * active. Deliberately does NOT fire `onUserChange`: that asymmetry is what
   * makes a set of panels safe to link to each other, because a broadcast can
   * never bounce back and start a loop.
   */
  set(testNumber: number): boolean;
}

/**
 * The linked test selector shared by the boxplot, histogram and trend panels.
 *
 * These each had their own copy of "an active test, a `makeTestSelect` bound to
 * it, and a `setTest` for a sibling panel to call" — and the copies had drifted
 * apart in exactly the way copies do. Boxplot and histogram guarded against an
 * unknown or unchanged test and assigned `select.value` to keep the control in
 * step; trend did neither, and could not, because it appended its select
 * without keeping a reference. So driving trend from another chart moved its
 * data and left its selector reading the previous test — a control stating
 * something the panel was not showing.
 *
 * Notifying is part of the same behaviour and was missing everywhere: only the
 * capability chart ever told anyone, so picking a test in any of these three
 * silently desynchronised the other two.
 */
export function makeLinkedTestSelect(
  testOptions: readonly TestSelectItem[],
  initial: number | null,
  onUserChange: (testNumber: number) => void,
  opts: { maxWidth?: string; emptyText?: string; ownerDocument?: Document } = {},
): LinkedTestSelect {
  let active = initial;
  const el = makeTestSelect(testOptions, active, n => {
    if (n === active) return;
    active = n;
    onUserChange(n);
  }, opts);

  return {
    el,
    get: () => active,
    set(testNumber) {
      if (active === testNumber) return false;
      if (!testOptions.some(t => t.testNumber === testNumber)) return false;
      active = testNumber;
      (el as HTMLElement & { value: string }).value = String(testNumber);
      return true;
    },
  };
}

// ── Linked group picker ──────────────────────────────────────────────────────
// "Group: [All groups ▾]" — the Distributions section's shared scope control,
// the exact counterpart of `makeLinkedTestSelect` above and deliberately built
// the same way: every panel carries its own copy of the control, `set` never
// fires `onUserChange`, so a broadcast cannot bounce back on itself.
//
// It exists because the three group-aware panels each owned a DIFFERENT group
// interaction with a DIFFERENT default, and nothing tied them together:
// capability silently restricted to `groups[0]`, the boxplot started on a pooled
// overview of every group, and the histogram overlaid them all. Grouped, those
// three cards showed three different populations side by side from the first
// render, and the cross-panel test link broadcast the test WITHOUT the group —
// so clicking a test in capability gave the boxplot the right test against the
// wrong lot, with nothing on screen saying so.
//
// `null` is "all groups", and it is the default. The old
// restrict-to-the-first-group default was worse than the desync it was half of:
// a capability chart showing one lot of six, captioned as though it were the
// lot, is wrong on its own and not merely inconsistent with its neighbours.

export const ALL_GROUPS = '\0all';

export interface LinkedGroupSelect {
  el: HTMLElement;
  get: () => string | null;
  /** Adopt a group broadcast from the section. Returns whether it changed. */
  set: (key: string | null) => boolean;
}

export function makeLinkedGroupSelect(
  groupKeys: readonly string[],
  labelText: string,
  initial: string | null,
  onUserChange: (key: string | null) => void,
  opts: { maxWidth?: string; ownerDocument?: Document; hint?: string } = {},
): LinkedGroupSelect {
  let active = initial;
  const toValue = (k: string | null) => k ?? ALL_GROUPS;
  const fromValue = (v: string) => (v === ALL_GROUPS ? null : v);
  const label = makeLabeledSelect(
    labelText,
    [{ value: ALL_GROUPS, label: 'All groups' }, ...groupKeys.map(k => ({ value: k, label: k }))],
    toValue(active),
    v => {
      const key = fromValue(v);
      if (key === active) return;
      active = key;
      onUserChange(key);
    },
    { ...opts, hook: 'group-scope' },
  );
  // `makeListSelect` puts the hook on its own trigger element (`data-wmap-select`),
  // which is also the element carrying the `value` accessor.
  const select = label.querySelector('[data-wmap-select="group-scope"]') as (HTMLElement & { value: string }) | null;

  return {
    el: label,
    get: () => active,
    set(key) {
      if (active === key) return false;
      if (key !== null && !groupKeys.includes(key)) return false;
      active = key;
      if (select) select.value = toValue(key);
      return true;
    },
  };
}

// ── Wafer picker ─────────────────────────────────────────────────────────────
// "Wafer: [All wafers ▾]" — the ungrouped-scope selector for any panel that
// draws one pooled visual (histogram, correlation matrix, scatter) and so
// can't show every wafer at once the way a bar/box panel can. Defaults to
// pooling every wafer; picking one narrows to just that wafer's dies. Hidden
// by the panel itself (not here) when the Analysis tab's "Group by" is
// active — grouping and single-wafer narrowing are mutually exclusive scope
// controls, only one applies at a time.

export interface WaferSelectItem {
  label?: string;
}

export function makeWaferSelect(
  items: readonly WaferSelectItem[],
  selectedIndex: number | null,
  onChange: (index: number | null) => void,
  opts: { maxWidth?: string; allLabel?: string; ownerDocument?: Document } = {},
): HTMLElement & { value: string } {
  const { maxWidth = '160px', allLabel = 'All wafers', ownerDocument = document } = opts;
  const ALL = '\0all';
  return makeListSelect(
    [{ value: ALL, label: allLabel }, ...items.map((it, i) => ({ value: String(i), label: it.label ?? `#${i}` }))],
    selectedIndex === null ? ALL : String(selectedIndex),
    v => onChange(v === ALL ? null : Number(v)),
    { maxWidth, ownerDocument, ariaLabel: 'Wafer', searchPlaceholder: 'Filter wafers…' },
  );
}

// ── Toggle checkbox ──────────────────────────────────────────────────────────
// A labelled checkbox (boxplot's "Log scale"/"Axis includes limits",
// histogram's "Axis includes limits") — same markup/styling in every panel
// that needed one. Callers are responsible for redrawing on change (via
// `onChange`), matching each panel's own rebuild contract.

export function makeToggle(labelText: string, checked: boolean, onChange: (v: boolean) => void, ownerDocument: Document = document, hint?: string): HTMLLabelElement {
  const label = ownerDocument.createElement('label');
  Object.assign(label.style, { display: 'inline-flex', alignItems: 'center', gap: SPACE.xs, fontSize: FONT.body, color: CLR.label, cursor: 'pointer', userSelect: 'none' } as Partial<CSSStyleDeclaration>);
  wireControlHover(label, 'bare');
  const checkbox = ownerDocument.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.style.cssText = 'margin:0;cursor:pointer;';
  checkbox.addEventListener('change', () => onChange(checkbox.checked));
  label.append(checkbox, ownerDocument.createTextNode(labelText));
  if (hint) wireTooltip(label, hint);
  return label;
}

// ── Labelled dropdown ────────────────────────────────────────────────────────
// A "<label>: <select>" control — capability's and correlation's "Group:
// <value> ▾" restrict-to-one-group dropdown, and the Analysis tab's own
// "Group by:" field selector, all built this same shape independently.

export function makeLabeledSelect(
  labelText: string,
  /** A getter is read each time the list opens (see `makeListSelect`). */
  options: readonly { value: string; label: string }[] | (() => readonly { value: string; label: string }[]),
  selected: string,
  onChange: (value: string) => void,
  /** `hint` is the hover tooltip over the label and its trigger, for a control whose name alone does not say what it does. */
  opts: { maxWidth?: string; hook?: string; ownerDocument?: Document; hint?: string } = {},
): HTMLLabelElement {
  const { maxWidth = '160px', hook, ownerDocument = document, hint } = opts;
  const label = ownerDocument.createElement('label');
  label.textContent = labelText;
  Object.assign(label.style, { color: CLR.label, fontSize: FONT.body, display: 'flex', alignItems: 'center', gap: SPACE.xs } as Partial<CSSStyleDeclaration>);
  // This same helper builds the Analysis tab's "Group by:" field selector
  // AND every per-panel "Group: <value> ▾" restrict-to-one-group dropdown
  // AND the histogram wafer picker, so a bare trigger is ambiguous page-wide —
  // callers that need a stable hook pass one (e.g. 'group-by').
  const select = makeListSelect(options, selected, onChange, {
    maxWidth, ownerDocument, hook, ariaLabel: labelText.replace(/:\s*$/, ''),
  });
  label.appendChild(select);
  if (hint) wireTooltip(label, hint);
  return label;
}

// ── Chart grid wrapper ───────────────────────────────────────────────────────
// The Analysis tab's per-section responsive card grid (yield/bins,
// distributions, correlation) — same wrapper style built independently in
// each section.

/**
 * A grid of chart cards. Its tracks are as many 420 px-or-wider columns as fit, unless an ancestor sets `--wmap-insights-cols` (a
 * count) and `--wmap-insights-min` (`0px`), as the Insights tab does when the reader picks a number of columns.
 */
export function makeChartGridWrap(ownerDocument: Document = document): HTMLDivElement {
  const wrap = ownerDocument.createElement('div');
  wrap.dataset.wmapChartGrid = '1';
  Object.assign(wrap.style, { display: 'grid', gridTemplateColumns: 'repeat(var(--wmap-insights-cols, auto-fit), minmax(var(--wmap-insights-min, 420px), 1fr))', gap: SPACE.lg, flex: '0 0 auto' } as Partial<CSSStyleDeclaration>);
  return wrap;
}

/** Small positioned hover tooltip, matching the pattern each ported panel builds for itself. */
export function makeTooltip(card: HTMLElement): HTMLElement {
  const tooltip = card.ownerDocument.createElement('div');
  Object.assign(tooltip.style, {
    position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: '50',
    // Deliberately the same values as toolbar.ts's `getTooltip`, NOT the CLR
    // surface tokens: a hover tip is a floating label over arbitrary content,
    // and it reads as one at any theme only if it stays dark. The library used
    // to have two tooltip looks — this light one on chart-card controls and the
    // dark one on the toolbar — so the same gesture produced a different tip
    // depending on which control you were over. tsmap's own `tooltip.ts`
    // already mirrors the dark one; this makes all three agree.
    background: 'rgba(30, 32, 40, 0.93)', color: '#f0f0f2',
    border: '1px solid rgba(255,255,255,0.10)', borderRadius: RADIUS.control,
    padding: `${SPACE.sm} ${SPACE.xl}`, fontSize: FONT.sub, fontFamily: FONT.family,
    // Wraps inside its width. This was `nowrap` under the same 280px cap, so any
    // line longer than the cap (a sweep row with its p10–p90 and n, a derived
    // test's expression) ran out past the dark background. `overflowWrap`
    // breaks a single unbroken token — an expression — rather than let it out.
    maxWidth: '320px', whiteSpace: 'normal', overflowWrap: 'break-word', boxShadow: SHADOW.menu,
  } as Partial<CSSStyleDeclaration>);
  card.appendChild(tooltip);
  return tooltip;
}

/**
 * Give a chart-card control the library's themed hover tooltip instead of a
 * native `title`.
 *
 * toolbar.ts states the policy for the map toolbar — `ariaLabel` plus the
 * custom tooltip, deliberately no `title`, because a native tooltip is slow,
 * unthemeable, invisible on touch and unreachable by keyboard. The chart layer
 * never adopted it and kept setting `title` directly, so hints that make an
 * interaction discoverable ("click to filter") were reachable only by hovering
 * with a mouse and knowing to hover in the first place.
 *
 * `ariaLabel` is set only when the element has no text of its own — on a
 * labelled element it would override the visible name for screen readers,
 * which is worse than the tooltip it replaces.
 */
export function attachChartTip(el: HTMLElement, card: HTMLElement, tooltip: HTMLElement, text: string): void {
  el.removeAttribute('title');
  if (!el.textContent?.trim()) el.ariaLabel = text;
  el.addEventListener('mouseenter', (e) => {
    tooltip.textContent   = text;
    tooltip.style.display = 'block';
    positionChartTooltip(tooltip, card, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
  });
  el.addEventListener('mousemove', (e) => {
    if (tooltip.style.display === 'block') positionChartTooltip(tooltip, card, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
  });
  el.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
  // A control that hides itself (the expand button, which is display:none'd
  // while its card is in the modal) never fires mouseleave, so without this the
  // tip stays on screen with nothing under it.
  el.addEventListener('click', () => { tooltip.style.display = 'none'; });
  // Keyboard users get the same hint — the native `title` never gave them one.
  el.addEventListener('focus', () => {
    tooltip.textContent = text;
    tooltip.style.display = 'block';
    const r = el.getBoundingClientRect();
    positionChartTooltip(tooltip, card, r.left + r.width / 2, r.bottom);
  });
  el.addEventListener('blur', () => { tooltip.style.display = 'none'; });
}

/**
 * Position a `makeTooltip` element from a mousemove event, flipping to the
 * opposite side of the cursor when the default placement would overflow
 * `card`'s own bounds (the tooltip is an absolutely-positioned child of
 * `card`, so staying within its rect keeps it on-screen without needing the
 * window's own bounds).
 */
export function positionChartTooltip(tooltip: HTMLElement, card: HTMLElement, clientX: number, clientY: number): void {
  const cardRect = card.getBoundingClientRect();
  const offset = 14;
  const margin = 4;
  tooltip.style.left = '0';
  tooltip.style.top  = '0';
  const tw = tooltip.offsetWidth;
  const th = tooltip.offsetHeight;
  let x = clientX - cardRect.left + offset;
  let y = clientY - cardRect.top + offset;
  if (x + tw + margin > cardRect.width)  x = clientX - cardRect.left - offset - tw;
  if (y + th + margin > cardRect.height) y = clientY - cardRect.top - offset - th;
  x = Math.max(margin, x);
  y = Math.max(margin, y);
  tooltip.style.left = `${x}px`;
  tooltip.style.top  = `${y}px`;
}

/**
 * The two axis toggles, shared across the distribution panels.
 *
 * They were per-panel state, so the same preference had to be set three times
 * (histogram, boxplot, trend) for one test. The panels now exchange this through
 * `insightsTab`, the same way they already share the selected test.
 *
 * `includeLimits: undefined` means "derive from the data" — see
 * `shouldIncludeLimitsByDefault`. A boolean is an explicit user choice and sticks.
 */
export interface AxisPrefs {
  includeLimits?: boolean;
  clipOutliers: boolean;
  /** Which limits the charts draw. Undefined = `'both'`. */
  limits?: LimitsShown;
}

// ── Limit lines ─────────────────────────────────────────────────────────────
//
// The one rule for which limit lines a chart draws and how each is labelled and
// styled. Test limits (what dies are judged pass/fail by) and spec limits (the
// process specification capability is measured against) are different numbers;
// a chart showing both must never let one be read as the other, so each kind has
// its own label and its own dash pattern — never colour alone.

/**
 * `pat`: one wafer's part-average-testing limits (stats/pat.ts), drawn only on a plot of that wafer; `whatif`: proposed limits
 * for a histogram or probability plot; `ref`: a line or band the reader put on the axis.
 */
export type LimitKind = 'test' | 'spec' | 'pat' | 'whatif' | 'ref';
/** The Insights "Limits" choice. */
export type LimitsShown = 'test' | 'spec' | 'both' | 'none';

export interface LimitLine {
  value: number;
  kind: LimitKind;
  /** Which end of its pair: the low limit or the high one. */
  end: 'lo' | 'hi';
  label: string;
  /** A reference band: the other edge, shaded between it and `value`. Set on the band's lower line only. */
  bandTo?: number;
}

export const LIMIT_LABEL: Readonly<Record<LimitKind, { lo: string; hi: string }>> = {
  test: { lo: 'Lo limit', hi: 'Hi limit' },
  spec: { lo: 'LSL', hi: 'USL' },
  pat: { lo: 'PAT lo', hi: 'PAT hi' },
  whatif: { lo: 'What-if lo', hi: 'What-if hi' },
  ref: { lo: '', hi: '' },
};

/** Canvas dash pattern per kind: short dashes for test limits, long for spec, dots for PAT. */
export const LIMIT_DASH: Readonly<Record<LimitKind, number[]>> = {
  test: [3, 3],
  spec: [10, 4],
  pat: [1, 3],
  whatif: [8, 3, 2, 3],
  ref: [6, 2, 1, 2],
};

export const LIMITS_SHOWN_OPTIONS: ReadonlyArray<{ value: LimitsShown; label: string }> = [
  { value: 'both', label: 'Test + spec' },
  { value: 'test', label: 'Test limits' },
  { value: 'spec', label: 'Spec limits (LSL/USL)' },
  { value: 'none', label: 'None' },
];

type LimitSource = { limitLow?: number; limitHigh?: number; specLow?: number; specHigh?: number; patLow?: number; patHigh?: number; whatIfLow?: number; whatIfHigh?: number } | undefined;

function linesOfKind(def: LimitSource, kind: LimitKind): LimitLine[] {
  const [lo, hi] = kind === 'test' ? [def?.limitLow, def?.limitHigh] : kind === 'spec' ? [def?.specLow, def?.specHigh]
    : kind === 'pat' ? [def?.patLow, def?.patHigh] : kind === 'whatif' ? [def?.whatIfLow, def?.whatIfHigh] : [undefined, undefined];
  const out: LimitLine[] = [];
  if (lo !== undefined && Number.isFinite(lo)) out.push({ value: lo, kind, end: 'lo', label: LIMIT_LABEL[kind].lo });
  if (hi !== undefined && Number.isFinite(hi)) out.push({ value: hi, kind, end: 'hi', label: LIMIT_LABEL[kind].hi });
  return out;
}

/** Whether a test has both kinds of limit — the only case with a choice to make. */
export function hasBothLimitKinds(def: LimitSource): boolean {
  return linesOfKind(def, 'test').length > 0 && linesOfKind(def, 'spec').length > 0;
}

/**
 * The limit lines to draw for a test.
 *
 * `'none'` draws nothing. Otherwise the chosen kinds are drawn — and when the
 * test has none of the chosen kind but does have the other, the other is drawn
 * rather than nothing: a test with only test limits must not look unlimited
 * because another test's spec limits were chosen. Each line carries its own
 * label, so which kind is on screen is never in doubt.
 */
export function limitLines(def: LimitSource, shown: LimitsShown = 'both'): LimitLine[] {
  if (shown === 'none') return [];
  const test = linesOfKind(def, 'test');
  const spec = linesOfKind(def, 'spec');
  const chosen = shown === 'test' ? test : shown === 'spec' ? spec : [...test, ...spec];
  // PAT limits are a screen within the test's limits, not a choice between kinds: drawn whenever limits are.
  return [...(chosen.length ? chosen : [...test, ...spec]), ...linesOfKind(def, 'pat'), ...linesOfKind(def, 'whatif')];
}

/** The span the lines cover, for axis-range decisions. */
export function limitExtent(lines: readonly LimitLine[]): { lo?: number; hi?: number } {
  if (!lines.length) return {};
  const values = lines.map(l => l.value);
  return { lo: minOf(values), hi: maxOf(values) };
}

/**
 * Stack labels into rows so none overlaps another in the same row. Each label
 * is an interval along the axis it is placed on; returns a row index per label
 * (0 = the chart's usual label position), in input order. Greedy by position,
 * so it is stable: labels that never collide all stay on row 0.
 */
export interface LabelBox { x0: number; y0: number; x1: number; y1: number }

/**
 * Where a label goes so it does not sit on one already drawn: `box` moved down in whole `step`s until it overlaps none of
 * `taken` (at most `maxSteps`, so a crowded chart gives up rather than pushes a label off the plot). The result is added to
 * `taken`. The x-axis and y-axis limit labels of one chart are placed independently, so a high limit on Y and a low limit on X
 * both want the top-left corner; this is what keeps them apart.
 */
export function placeClearOf(taken: LabelBox[], box: LabelBox, step: number, maxSteps = 6): LabelBox {
  const hits = (b: LabelBox) => taken.some(t => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);
  let b = box;
  for (let n = 0; n < maxSteps && hits(b); n++) b = { x0: b.x0, x1: b.x1, y0: b.y0 + step, y1: b.y1 + step };
  taken.push(b);
  return b;
}

export function stackLabelRows(spans: ReadonlyArray<{ start: number; end: number }>, gap = 4): number[] {
  const order = spans.map((sp, i) => ({ ...sp, i })).sort((a, b) => a.start - b.start);
  const rowEnds: number[] = [];
  const rows = new Array<number>(spans.length).fill(0);
  for (const sp of order) {
    let r = rowEnds.findIndex(end => sp.start >= end + gap);
    if (r === -1) { r = rowEnds.length; rowEnds.push(sp.end); } else rowEnds[r] = sp.end;
    rows[sp.i] = r;
  }
  return rows;
}

/**
 * `fillText` on a backing of `halo` (the panel colour), so a label stays
 * readable where a gridline, a limit line or data runs under it. Uses the
 * current font, alignment and baseline; `halo` undefined draws plain text.
 */
export function fillTextOnHalo(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, halo?: string,
): void {
  if (halo) {
    const m = ctx.measureText(text);
    const pad = 2;
    const saved = ctx.fillStyle;
    ctx.fillStyle = halo;
    ctx.fillRect(
      x - m.actualBoundingBoxLeft - pad, y - m.actualBoundingBoxAscent - pad,
      m.actualBoundingBoxLeft + m.actualBoundingBoxRight + 2 * pad,
      m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 2 * pad,
    );
    ctx.fillStyle = saved;
  }
  ctx.fillText(text, x, y);
}

/** Stroke one limit line in its kind's dash pattern. */
export function strokeLimitLine(
  ctx: CanvasRenderingContext2D, line: LimitLine, color: string,
  x0: number, y0: number, x1: number, y1: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash(LIMIT_DASH[line.kind]);
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}

/** The "Limits:" dropdown, offered only where a test has both kinds. */
export function makeLimitsSelect(
  current: LimitsShown, onChange: (v: LimitsShown) => void, ownerDocument: Document = document,
): HTMLLabelElement {
  return makeLabeledSelect('Limits:', LIMITS_SHOWN_OPTIONS, current, v => onChange(v as LimitsShown),
    { maxWidth: '170px', hook: 'limits-shown', ownerDocument });
}

// ── Value-axis range ────────────────────────────────────────────────────────
//
// Shared by the distribution panels (histogram, boxplot, trend) so their axis
// behaviour — whether spec limits are in view, and whether a wild reading is
// allowed to flatten the plot — is decided in one place rather than three.

// `robustFence` lives in stats/math.ts — the same fence flags outlier wafers.
export { robustFence };

/**
 * Whether a panel should include the spec limits in its axis BY DEFAULT.
 *
 * Neither fixed answer is right. Always-off hides how close a distribution runs
 * to its limit, which is the main thing a spec'd test is read for. Always-on
 * squashes the data into a sliver whenever the limits are generous — and generous
 * limits are what a capable process looks like (Ppk 2.0 means the data occupies
 * about a third of the window), so the "good" case would render worst.
 *
 * So it is derived from the data, as this library derives other defaults: include
 * the limits when doing so leaves the data at least `minDataShare` of the axis.
 */
export function shouldIncludeLimitsByDefault(
  dataMin: number, dataMax: number,
  limitLow: number | undefined, limitHigh: number | undefined,
  minDataShare = 1 / 3,
): boolean {
  if (limitLow === undefined && limitHigh === undefined) return false;
  if (!Number.isFinite(dataMin) || !Number.isFinite(dataMax)) return false;
  const lo = Math.min(dataMin, limitLow ?? dataMin);
  const hi = Math.max(dataMax, limitHigh ?? dataMax);
  const withSpan = hi - lo;
  if (withSpan <= 0) return true;
  const dataSpan = dataMax - dataMin;
  // Zero-variance data occupies no share of any axis; including the limits is
  // then strictly better than an axis with nothing on it.
  if (dataSpan === 0) return true;
  return dataSpan / withSpan >= minDataShare;
}

export interface AxisRange {
  lo: number;
  hi: number;
  /** Limits that fall OUTSIDE [lo, hi] and so cannot be drawn in place — the
   *  caller should mark them at the axis edge instead. Without this a limit that
   *  is merely off-screen is indistinguishable from a test having no limit. */
  offAxis: Array<{ value: number; label: string; side: 'lo' | 'hi' }>;
  /** Values excluded by the robust fence, when clipping is on. */
  clippedCount: number;
}

/**
 * Resolve a value axis from the data, the limits, and the two user toggles.
 *
 * `clipOutliers` clips the AXIS only. No caller may use it to drop values from a
 * statistic: an out-of-spec die is a distribution outlier by construction, so
 * excluding it would delete real spec failures from yield, and capability exists
 * precisely to describe the tails. The count is returned so the panel can say how
 * many points sit outside the view.
 */
export function resolveAxisRange(opts: {
  dataMin: number;
  dataMax: number;
  /** The limit lines the chart draws (`limitLines`). */
  limits?: readonly LimitLine[];
  includeLimits: boolean;
  clipOutliers?: boolean;
  /** Raw values, needed only when `clipOutliers` is set. */
  values?: number[];
}): AxisRange {
  const { dataMin, dataMax, limits = [], includeLimits, clipOutliers, values } = opts;

  let lo = dataMin;
  let hi = dataMax;
  let clippedCount = 0;

  if (clipOutliers && values?.length) {
    const fence = robustFence(values);
    if (fence) {
      const flo = Math.max(lo, fence.lo);
      const fhi = Math.min(hi, fence.hi);
      if (fhi > flo) {
        clippedCount = values.filter(v => Number.isFinite(v) && (v < flo || v > fhi)).length;
        lo = flo;
        hi = fhi;
      }
    }
  }

  if (includeLimits) {
    for (const l of limits) { lo = Math.min(lo, l.value); hi = Math.max(hi, l.value); }
  }
  if (lo === hi) { lo -= 1; hi += 1; }

  const offAxis: AxisRange['offAxis'] = [];
  for (const l of limits) {
    if (l.value < lo) offAxis.push({ value: l.value, label: l.label, side: 'lo' });
    else if (l.value > hi) offAxis.push({ value: l.value, label: l.label, side: 'hi' });
  }

  return { lo, hi, offAxis, clippedCount };
}


/**
 * Draw an edge marker for each limit that falls outside the plotted range.
 *
 * Without this a limit that is merely off-screen renders as nothing at all, so a
 * test whose limits sit beyond the axis is indistinguishable from a test with no
 * limits — the reader cannot tell "comfortably inside spec" from "unspecced".
 *
 * `axis` is the plot rectangle in CSS px; `orient` says which way the value axis
 * runs, so the same helper serves the horizontal-value panels (histogram,
 * boxplot) and the vertical-value one (trend).
 */
/**
 * Which side of its own rule a spec-limit label should sit on.
 *
 * Semantics first: LSL bounds the LOW out-of-spec region so its label belongs
 * to the left of the line, USL to the right. A label on the far side sits in
 * the in-spec region and reads as belonging to the data rather than to the
 * boundary — which is how it looked when this was placed inward to keep it off
 * the plot edge, a layout worry overriding what the mark means.
 *
 * The edge worry is real though, so it is handled rather than designed around:
 * the semantically correct side wins unless the label would not fit there, and
 * only then does it flip. Returns -1 to draw right-aligned left of the line,
 * +1 to draw left-aligned right of it.
 */
export function limitLabelSide(
  x: number,
  textWidth: number,
  plotLeft: number,
  plotRight: number,
  isLowLimit: boolean,
  pad = 3,
): -1 | 1 {
  const preferred: -1 | 1 = isLowLimit ? -1 : 1;
  const fits = preferred < 0
    ? x - pad - textWidth >= plotLeft
    : x + pad + textWidth <= plotRight;
  return fits ? preferred : (-preferred as -1 | 1);
}

/**
 * Text and side for a vertical limit line's label. The label stays on its semantic side (outside the in-spec region)
 * and never runs across another limit's line: when the full text does not fit there it is shortened first
 * ("Hi limit 380 mV" → "Hi 380 mV" → "Hi"), and only when no variant fits on that side does it flip, again
 * preferring the longest variant that clears every line. `otherXs` are the other limit lines' x positions.
 * If nothing clears them, the full text goes on the side `limitLabelSide` picks.
 */
export function limitLabelPlacement(
  x: number,
  variants: readonly string[],
  measure: (text: string) => number,
  plotLeft: number,
  plotRight: number,
  isLowLimit: boolean,
  otherXs: readonly number[] = [],
  pad = 3,
): { text: string; side: -1 | 1 } {
  const preferred: -1 | 1 = isLowLimit ? -1 : 1;
  for (const side of [preferred, -preferred as -1 | 1]) {
    for (const text of variants) {
      const w = measure(text);
      const start = side < 0 ? x - pad - w : x + pad;
      const end = side < 0 ? x - pad : x + pad + w;
      if (start < plotLeft || end > plotRight) continue;
      if (otherXs.some(o => o > start && o < end)) continue;
      return { text, side };
    }
  }
  return { text: variants[0], side: limitLabelSide(x, measure(variants[0]), plotLeft, plotRight, isLowLimit, pad) };
}

export function drawOffAxisLimits(
  ctx: CanvasRenderingContext2D,
  offAxis: AxisRange['offAxis'],
  axis: { left: number; right: number; top: number; bottom: number },
  orient: 'horizontal' | 'vertical',
  color: string,
  format: (v: number) => string,
  /** Panel colour to back each marker with (`fillTextOnHalo`), for charts
   *  where lines can run under the markers. */
  halo?: string,
  /** Labels already on the plot (the other axis's limits): each marker steps inward clear of them, and is added, so a
   *  label placed after it keeps clear of it too. */
  taken?: LabelBox[],
): void {
  if (!offAxis.length) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
  // Two kinds of limit can both lie off one edge; each further marker on the
  // same side goes one text row further in, so none is drawn over another.
  const rowOnSide = { lo: 0, hi: 0 };
  const rowH = fontPx(-1) + 2;
  for (const { value, label, side } of offAxis) {
    const dy = rowOnSide[side]++ * rowH;
    // The arrow points OUT of the plot, toward where the limit actually lies.
    const arrow = orient === 'horizontal' ? (side === 'lo' ? '←' : '→') : (side === 'lo' ? '↓' : '↑');
    const text = side === 'lo' ? `${arrow} ${label} ${format(value)}` : `${label} ${format(value)} ${arrow}`;
    const w = ctx.measureText(text).width;
    if (orient === 'horizontal') {
      // Along the top, from the edge the limit lies beyond.
      const x0 = side === 'lo' ? axis.left + 2 : axis.right - 2 - w;
      const box = { x0, x1: x0 + w, y0: axis.top + 2 + dy, y1: axis.top + 2 + dy + rowH };
      const at = taken ? placeClearOf(taken, box, rowH) : box;
      ctx.textBaseline = 'top';
      ctx.textAlign = side === 'lo' ? 'left' : 'right';
      fillTextOnHalo(ctx, text, side === 'lo' ? axis.left + 2 : axis.right - 2, at.y0, halo);
    } else {
      // At the left, from the edge the limit lies beyond: up from the bottom, down from the top.
      const y0 = side === 'lo' ? axis.bottom - 2 - dy - rowH : axis.top + 2 + dy;
      const box = { x0: axis.left + 4, x1: axis.left + 4 + w, y0, y1: y0 + rowH };
      const at = taken ? placeClearOf(taken, box, side === 'lo' ? -rowH : rowH) : box;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      fillTextOnHalo(ctx, text, axis.left + 4, at.y0, halo);
    }
  }
  ctx.restore();
}
