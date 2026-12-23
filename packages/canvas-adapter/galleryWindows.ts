/**
 * Gallery cards opened into windows of their own: a real window where the browser or the host allows one, else a floating
 * window in the page. Holds which windows are open and which card each belongs to; the gallery builds the maps.
 */
import type { WaferMetadata } from '../core/metadata.js';
import { waferDisplayLabel } from '../core/waferLabel.js';
import type { WaferAttributeDef } from '../stats/facets.js';
import { markRoot } from './hostReset.js';
import { attachExpandableMetadata } from './identityHeader.js';
import { metadataEntries } from './summaryPanelFrame.js';
import { CLR, FONT, SPACE, copyWmapThemeTokens, openDetachWindow, openFloatingWindow, roomForPanel, syncWmapPopupTheme, type OverlayHandle } from './toolbar.js';
import type { CardController, CardViewOptions } from './renderWaferMap.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';

/**
 * A wafer's own label already covers identity (typically lot · waferId) —
 * the rest of its metadata (product, testProgram, operator, temperature,
 * etc.) is otherwise only visible via the die hover tooltip. Rather than a
 * floating badge duplicating the label text, the identity label itself
 * becomes the expand affordance: a chevron reveals the full field set as
 * an overlay, only when there's anything to show. Shared by the grid
 * card's own header and the detached-window paths (real popup and in-page
 * floating-window fallback) so all three read identically — `doc` is
 * accepted explicitly since a real popup is a *different* document than
 * the one this function is otherwise called from.
 */
export function buildIdentityHeaderRow(
  doc: Document,
  label: string,
  metadata: WaferMetadata | undefined,
  attributes: Record<string, WaferAttributeDef> | undefined,
): { wrap: HTMLDivElement; metaPanel: HTMLDivElement | null } {
  const wrap = doc.createElement('div');
  Object.assign(wrap.style, { display: 'flex', alignItems: 'center', gap: SPACE.xs, flex: '1', minWidth: '0' });
  const labelEl = doc.createElement('span');
  labelEl.textContent = label;
  Object.assign(labelEl.style, {
    fontWeight: '700', fontSize: FONT.sub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
  wrap.appendChild(labelEl);
  const metaPanel = attachExpandableMetadata(doc, wrap, label, metadata, attributes);
  return { wrap, metaPanel };
}

/**
 * For a wafer opened into a wmap-owned overlay (`openModal`/`openFloatingWindow`,
 * both built on `openOverlay` in toolbar.ts) — that overlay chrome already has
 * its own always-visible title element (`data-wmap-window-title`); augment it
 * in place with the same chevron/expand-panel affordance every other wafer
 * view uses, rather than mounting a second competing header via
 * `buildIdentityHeaderRow`. toolbar.ts's overlay stays wafer-metadata-agnostic
 * (it has no idea what `WaferMetadata` is) — this wiring lives here instead.
 * Shared by the gallery's in-page floating-window detach fallback and the
 * Insights tab's "open this wafer" modal — both are `OverlayHandle`s with an
 * identical title/content-wrap shape, so one function covers both call sites.
 * No-ops if the overlay wasn't given a title, or the wafer has no metadata.
 */
export function addWaferDetails(
  handle: OverlayHandle,
  label: string,
  metadata: WaferMetadata | undefined,
  attributes: Record<string, WaferAttributeDef> | undefined,
): void {
  const titleEl = handle.box.querySelector<HTMLElement>('[data-wmap-window-title]');
  const doc = handle.box.ownerDocument;
  if (!titleEl || metadataEntries(metadata ?? {}).length === 0) return;

  const titleParent = titleEl.parentElement;
  const titleWrap = doc.createElement('div');
  Object.assign(titleWrap.style, { display: 'flex', alignItems: 'center', gap: SPACE.xs, flex: '1', minWidth: '0' });
  titleParent?.insertBefore(titleWrap, titleEl);
  titleWrap.appendChild(titleEl);
  const metaPanel = attachExpandableMetadata(doc, titleWrap, label, metadata, attributes);
  if (!metaPanel) return;
  handle.contentWrap.style.position = 'relative';
  handle.contentWrap.appendChild(metaPanel);
}

// A card can be detached into its own real OS window (via window.open, or a
// host-registered opener — see setDetachWindowOpener) rather than an in-page
// div, so it can be dragged outside the host browser/Tauri window's own
// bounds. Several may be open at once, so state is keyed by a generated
// window id rather than by card index (indices shift whenever buildCards()
// rebuilds the grid, e.g. on a stacked-mode transition). The popup's
// controller is a FRESH renderWaferMap() instance (not the grid card's
// original one) — the grid slot's own controller is destroyed at detach time
// and only rebuilt on reattach, so exactly one live controller ever exists
// for a given wafer at a time.
interface DetachedWindow {
  id: number;
  ctrl: CardController;      // live controller rendered inside the detached document
  close: () => void;            // tears down the window/floating box and calls handlePopupClosed
  closePollId: ReturnType<typeof setInterval> | null; // real popup only — null for the in-page fallback
  setTitle: (text: string) => void; // updates whatever "title" this detach target has (OS title, or an in-page header)
  // null once buildCards() can no longer place this window's card in the
  // rebuilt grid ("unlinked") — this is the single source of truth for that
  // state; there is deliberately no separate boolean flag, since one would
  // only ever duplicate what cardIndex's null-ness already says.
  cardIndex: number | null;
  label: string;
  // Real popup only (separate document, one-time theme-token copy) — tears
  // down the observer/listener that keep it in sync with later host theme
  // changes. Undefined for the in-page floating-window fallback, which
  // shares the host's own document and so inherits --wmap-* changes live.
  stopThemeSync?: () => void;
}

/** What the windows need of the gallery's grid. Cards are named by their place in it. */
export interface CardWindowsHost {
  container: HTMLElement;
  attributes: Record<string, WaferAttributeDef> | undefined;
  /** Draw `item` in a window, in the view its card had (`live`). */
  build: (into: HTMLElement, item: WaferMapDisplayItem, live: Partial<CardViewOptions> | undefined, onSummaryPanelChange?: (open: boolean, widthPx: number) => void) => CardController;
  card: (index: number) => { item: WaferMapDisplayItem | null | undefined; ctrl: CardController | null | undefined; box: HTMLElement | undefined };
  /** Release the card's own map: its wafer is in a window now. */
  vacate: (index: number) => void;
  /** Build the card again from its item: its window has closed. */
  restore: (index: number, item: WaferMapDisplayItem) => void;
  /** The card has gone into a window: its button now puts it back. */
  changed: (index: number) => void;
}

export interface CardWindows {
  open: (cardIndex: number, item: WaferMapDisplayItem) => void;
  /** The window card `cardIndex` is in, if any. */
  of: (cardIndex: number) => number | undefined;
  reattach: (id: number) => void;
  /** The grid is about to be rebuilt: the windows stay open, no longer tied to a card. */
  unlinkAll: () => void;
  closeAll: () => void;
}

export function createCardWindows(host: CardWindowsHost): CardWindows {
  const { container, attributes, build } = host;
  const windows = new Map<number, DetachedWindow>();
  let nextWindowId = 0;

  /** Replace a grid card's live canvas with a small "detached" placeholder —
   * the card's own controller was destroyed at detach time (its popup window
   * has the only live view of that wafer while detached), so the grid slot
   * needs *something* occupying its layout space until reattach. */
  /**
   * `inOwnWindow` says which path actually ran. The copy used to be the fixed
   * string "Detached — open in its own window", which is accurate for a real
   * popup and wrong for the in-page fallback: with popups blocked the wafer
   * opens in a floating window inside this same page, and the vacated card
   * still described an outcome that had not happened. The caller knows which
   * it got, so it passes that in rather than the card guessing.
   *
   * "Detached" also went — it is implementation vocabulary. The user's model
   * is that the wafer was opened somewhere, not that it was reparented.
   */
  function showDetachedPlaceholder(cardIndex: number, inOwnWindow: boolean): void {
    const wrapper = host.card(cardIndex).box;
    if (!wrapper) return;
    wrapper.innerHTML = '';
    Object.assign(wrapper.style, { alignItems: 'center', justifyContent: 'center' });
    const note = container.ownerDocument.createElement('span');
    note.textContent = inOwnWindow
      ? 'Opened in its own window'
      : 'Opened in the wafer viewer';
    Object.assign(note.style, { color: CLR.label, fontSize: FONT.body, textAlign: 'center', padding: '0 12px' });
    wrapper.appendChild(note);
  }

  function open(cardIndex: number, item: WaferMapDisplayItem): void {
    // This intentionally looks different from renderWaferMap's own "Expand"
    // (a modal with wmap's own drawn chrome) — a real popup's OS/browser
    // title bar can't be suppressed or restyled, only sized. See
    // `openDetachWindow`'s own doc comment (toolbar.ts) for the full
    // rationale and the possible future change (forcing the
    // `openFloatingWindow` fallback branch everywhere) that was deliberately
    // not taken, and why.
    //
    // Guard re-entrancy — other callers (e.g. the findings-index row) could
    // race a double-open on the same card.
    for (const w of windows.values()) if (w.cardIndex === cardIndex) return;

    const label = waferDisplayLabel(item, cardIndex);
    const id = nextWindowId++;
    // The grid card's own current view state (plot mode, active test, etc.)
    // — read before it's destroyed below, so the detached window opens
    // showing the same thing the card was, not the gallery's shared default.
    const liveOptions = host.card(cardIndex).ctrl?.getOptions();

    const popupWin = openDetachWindow(label);
    // A real popup: full OS-window behaviour, can be dragged outside the host
    // window's own bounds. Falls back below when unavailable (a blocked
    // popup — e.g. Tauri's WebView, where window.open() silently returns null
    // — and no custom setDetachWindowOpener is registered).
    if (popupWin) {
      const doc = popupWin.document;
      // A window.open('', ...) popup already has a valid, empty document (with
      // <html><head></head><body></body></html>) — document.write() is
      // unnecessary here and, in at least some engines, appears to leave the
      // document in a state where later ResizeObserver callbacks silently stop
      // firing. Building directly via DOM APIs avoids that risk entirely.
      doc.title = label;
      Object.assign(doc.documentElement.style, { height: '100%' });
      // A popup starts as a bare, unstyled document — it never gets the host
      // page's own font/CSS reset, so set the library's own font stack
      // explicitly rather than silently falling back to the browser default.
      // Its ground and text come from the copied tokens below, the map area's own, so the
      // header above the map is never the browser's white on a dark theme.
      Object.assign(doc.body.style, {
        margin: '0', height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column',
        fontFamily: FONT.family, background: CLR.canvasBg, color: CLR.text });
      // The popup's documentElement has none of the host page's --wmap-* theme
      // values (it's an unrelated document) — copy them across, and keep them
      // synced with later host theme changes (see syncWmapPopupTheme's own doc
      // comment). Read from the gallery's own render container, not
      // document.documentElement — getComputedStyle resolves the full cascade
      // *down to* that element, so this also picks up a --wmap-* override set
      // on some nearer ancestor of the container rather than on <html> itself
      // (a host that only themes its own widget wrapper, not the whole page).
      // Reading from documentElement would silently miss that and copy the
      // fallback defaults instead.
      copyWmapThemeTokens(container, doc.documentElement);
      const stopThemeSync = syncWmapPopupTheme(container, doc.documentElement, () => ctrl.setOptions({}));

      // In-content banner: the OS window/tab title is the only "title bar" a real
      // popup has, and some hosts (e.g. a decoration-less Tauri window) may not
      // show it at all — this guarantees the unlinked notice (see
      // unlinkAll) is visible regardless of OS chrome.
      const banner = doc.createElement('div');
      banner.dataset.wmapWindowBanner = '1';
      banner.textContent = label;
      Object.assign(banner.style, {
        display: 'none', padding: `${SPACE.sm} ${SPACE.xl}`, fontSize: FONT.body, fontWeight: '700',
        background: CLR.warnBg, color: CLR.warnText, borderBottom: `1px solid ${CLR.warnBorder}`, flexShrink: '0' });
      markRoot(banner);
      doc.body.appendChild(banner);

      const popupBody = doc.createElement('div');
      Object.assign(popupBody.style, { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' });
      markRoot(popupBody);
      doc.body.appendChild(popupBody);

      // Persistent identity header — unlike the (conditional, warning-styled)
      // unlink banner above, this is always visible: a real popup otherwise
      // relies solely on the OS window title bar for identity, which some
      // embedded hosts (a decoration-less Tauri window) don't show at all.
      // Same header+chevron pattern as the grid card, in this doc's own
      // document (a popup is a different Document than the page it opened
      // from — every element here must be created via `doc`, not the bare
      // global, or it silently belongs to the wrong document).
      const { wrap: identityWrap, metaPanel } = buildIdentityHeaderRow(doc, label, item.wafer.metadata ?? undefined, attributes);
      const headerRow = doc.createElement('div');
      Object.assign(headerRow.style, {
        display: 'flex', alignItems: 'center', padding: `${SPACE.md} ${SPACE.lg} ${SPACE.sm}`,
        borderBottom: `1px solid ${CLR.menuBorder}`, flexShrink: '0', gap: SPACE.sm });
      headerRow.appendChild(identityWrap);
      popupBody.appendChild(headerRow);

      const mapContainer = doc.createElement('div');
      Object.assign(mapContainer.style, {
        position: 'relative', flex: '1', minHeight: '0', overflow: 'hidden', display: 'flex', flexDirection: 'column' });
      if (metaPanel) mapContainer.appendChild(metaPanel);
      popupBody.appendChild(mapContainer);

      // A real window is sized by the operating system, but a script may resize one it opened: widen
      // it by what the Summary panel takes, so the map keeps its size, and narrow it again on close.
      let widened = 0;
      const ctrl = build(mapContainer, item, liveOptions, (open, px) => {
        const by = open ? px : -widened;
        try { popupWin.resizeBy(by, 0); widened = open ? px : 0; } catch { /* a window that cannot be resized stays as it is */ }
      });

      const closePollId = setInterval(() => { if (popupWin.closed) handlePopupClosed(id); }, 400);
      popupWin.addEventListener('pagehide', () => handlePopupClosed(id));

      windows.set(id, {
        id, ctrl, cardIndex, label, closePollId, stopThemeSync,
        close: () => { if (!popupWin.closed) popupWin.close(); },
        setTitle: (text) => {
          doc.title = text;
          banner.textContent = text;
          banner.style.display = 'block';
        } });
    } else {
      // Fallback: window.open() is unavailable (blocked popup, or an embedded
      // host like Tauri where it silently returns null) and no host opener is
      // registered. Rather than silently doing nothing, fall back to the
      // in-page non-modal floating window (openFloatingWindow) — the same
      // primitive the user-guide window uses. It can't be dragged outside the
      // host window's own bounds, but the detach feature stays usable instead
      // of being dead in every embedded host with no window.open() support.
      const handle = openFloatingWindow({
        title: label,
        onClose: () => handlePopupClosed(id),
        anchor: container });
      handle.contentWrap.style.flexDirection = 'column';
      addWaferDetails(handle, label, item.wafer.metadata ?? undefined, attributes);
      const ctrl = build(handle.contentWrap, item, liveOptions, roomForPanel(handle));

      windows.set(id, {
        id, ctrl, cardIndex, label, closePollId: null,
        close: () => handle.close(),
        setTitle: (text) => {
          const titleEl = handle.box.querySelector<HTMLElement>('[data-wmap-window-title]');
          // Native `title` deliberately, and one of the few places it belongs:
          // this heading is `text-overflow: ellipsis`, and the browser showing the
          // full untruncated string on hover is precisely the wanted behaviour —
          // not a themed hint. Mirrors openOverlay's own `titleEl.title`.
          if (titleEl) { titleEl.textContent = text; titleEl.title = text; }
        } });
    }

    // Destroy the grid slot's own controller — the detached window is now the
    // only live view of this wafer. The card's layout box is left in
    // place but its content becomes a placeholder.
    host.vacate(cardIndex);
    showDetachedPlaceholder(cardIndex, popupWin !== null);
    host.changed(cardIndex);
  }

  /** Cleanup shared by both the popup's own OS-level close and the card's
   * reattach-button click. If still linked to a live grid slot, rebuilds that
   * slot's card fresh from the item as the host supplied it, so the card
   * rejoins the gallery: its plot mode, palettes and overlays are the gallery's
   * shared options again, as for every other card. If unlinked, there is no
   * slot to rebuild and the popup's controller is simply released.
   *
   * This used to read the window's live options back and store them on the
   * item as its per-card `viewOptions`. Those overrides win over the shared
   * options every time the card is built, so a card reattached in soft-bin mode
   * stayed soft-bin — and in a palette the gallery no longer used — under a
   * gallery bar and legend strip describing hard bins: one card on screen
   * mislabelled. It also replaced any per-card overrides the host had set. */
  function handlePopupClosed(id: number): void {
    const win = windows.get(id);
    if (!win) return; // already handled — poll/pagehide race, or reattach-button already ran this
    windows.delete(id);
    if (win.closePollId != null) clearInterval(win.closePollId);
    win.stopThemeSync?.();
    win.ctrl.destroy();

    if (win.cardIndex === null) return; // unlinked — no grid slot to rebuild

    const { item } = host.card(win.cardIndex);
    if (item) host.restore(win.cardIndex, item);
  }

  /** Reattach-button click: close the detached window/box (which re-enters
   * this module via `handlePopupClosed` through the poll/pagehide/onClose
   * path — but we drive it here directly for an immediate response instead of
   * waiting on the poll, for the real-popup case). */
  function reattach(id: number): void {
    const win = windows.get(id);
    if (!win) return;
    win.close();
    handlePopupClosed(id);
  }

  /** Mark every currently open window as no longer tied to a grid slot, ahead of
   * a buildCards() rebuild. The window's own canvas/controller/toolbar keep
   * working exactly as before — only its "reattachable" relationship is lost,
   * since the rebuilt grid may no longer have an equivalent slot for it (e.g. a
   * stacked-mode transition collapsing many per-wafer cards into fewer aggregate
   * ones). The title/banner are updated so the user understands why the
   * reattach affordance is gone; the window can still be closed manually. */
  function unlinkAll(): void {
    for (const win of windows.values()) {
      if (win.cardIndex === null) continue; // already unlinked
      win.cardIndex = null;
      win.setTitle(`${win.label} — unlinked from gallery`);
    }
  }

  function closeAll(): void {
    for (const win of [...windows.values()]) {
      if (win.closePollId != null) clearInterval(win.closePollId);
      win.close();
      win.ctrl.destroy();
    }
    windows.clear();
  }

  return {
    open, reattach, unlinkAll, closeAll,
    of: cardIndex => [...windows.values()].find(w => w.cardIndex === cardIndex)?.id,
  };
}
