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
