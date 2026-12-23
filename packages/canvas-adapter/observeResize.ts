/** Watch an element's size, calling back on the next frame. Used by the charts, the map and the gallery. */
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

/**
 * Show a canvas's picture again after it was hidden or moved. WebKitGTK keeps the picture but shows the canvas blank until
 * something is drawn on it, so one clear pixel is: it changes nothing, and costs nothing beside drawing the picture again.
 */
export function showPictureAgain(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = 'rgba(0, 0, 0, 0)';
  ctx.fillRect(0, 0, 1, 1);
  ctx.restore();
}

/**
 * The same for every canvas in `root`, once the page has been laid out. For a view that has just been shown or put back: a
 * switch there and back within one frame leaves every size as it was, so no observer reports it.
 */
export function showPicturesAgain(root: HTMLElement): void {
  (root.ownerDocument.defaultView ?? window).requestAnimationFrame(() => root.querySelectorAll('canvas').forEach(showPictureAgain));
}

/** Canvases last drawn while they had no size on screen: they are drawn again when shown, whatever their size. */
const drawnUnseen = new WeakSet<Element>();

/** The size its card had when each canvas was last drawn. */
const drawnAt = new WeakMap<Element, { card: Element; width: number; height: number }>();

/** Say, as a card's canvas is drawn, whether it has a place on screen and the size of its card (see `observeDrawing`). */
export function noteDrawn(canvas: HTMLCanvasElement, card: HTMLElement): void {
  if (canvas.getClientRects().length > 0) drawnUnseen.delete(canvas);
  else drawnUnseen.add(canvas);
  const { width, height } = card.getBoundingClientRect();
  drawnAt.set(canvas, { card, width, height });
}

/**
 * Watch the size of a card whose canvases `draw` fills. Not drawn while the card is hidden, nor when it has the size it was
 * last drawn at (a new chart's first notification, or being shown again), unless one of its canvases was drawn while hidden:
 * a canvas keeps its picture.
 */
export function observeDrawing(card: HTMLElement, draw: () => void): { disconnect: () => void } {
  let width = -1, height = -1;
  return observeResize(card, () => {
    const box = card.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return;
    const same = box.width === width && box.height === height;
    width = box.width; height = box.height;
    const canvases = [...card.querySelectorAll('canvas')];
    const own = canvases.map(c => drawnAt.get(c)).filter(d => d?.card === card);
    const drawnAsIs = own.length > 0 && own.every(d => d!.width === box.width && d!.height === box.height);
    if ((same || drawnAsIs) && !canvases.some(c => drawnUnseen.has(c))) { canvases.forEach(showPictureAgain); return; }
    draw();
  });
}
