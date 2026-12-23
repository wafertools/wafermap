/** Scrolling the page a gallery or a chart tab sits in, which may be the page itself or a box of the host's. */

/** The nearest ancestor that scrolls vertically now, or null for the page itself. */
export function scrollParentOf(el: HTMLElement): HTMLElement | null {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  for (let p = el.parentElement; p && p !== doc.body && p !== doc.documentElement; p = p.parentElement) {
    const oy = view?.getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** Scroll whatever `el` scrolls in by `px`, at once. */
export function scrollPageBy(el: HTMLElement, px: number): void {
  if (Math.abs(px) < 1) return;
  const scroller = scrollParentOf(el);
  if (scroller) scroller.scrollTop += px;
  else el.ownerDocument.defaultView?.scrollBy(0, px);
}

/** The card a reader is at: the first, in screen order, with its middle below `topEdge`, and how far below that edge its top is. */
interface Place { index: number; offset: number }

/**
 * Keeps the reader's place among cards that are built again at another size: the first card in view stays at the top. All the
 * small cards may fit on the screen, where the first is always the lot's first, so the place that was left is kept and
 * returned to, unless the reader has scrolled since.
 */
export function createCardPlace(cards: () => readonly HTMLElement[], topEdge: () => number): { keep: (rebuild: () => void) => void; forget: () => void } {
  let left: { place: Place; firstTop: number } | null = null;
  const shown = (): Array<{ index: number; rect: DOMRect }> => cards()
    .map((el, index) => ({ index, rect: el.getBoundingClientRect() }))
    .filter(c => c.rect.height > 0)
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  return {
    keep(rebuild) {
      const edge = topEdge();
      const before = shown();
      const stayed = left !== null && before.length > 0 && Math.abs(before[0].rect.top - left.firstTop) < 1;
      const first = before.find(c => (c.rect.top + c.rect.bottom) / 2 > edge);
      const place = stayed ? left!.place : first ? { index: first.index, offset: first.rect.top - edge } : null;
      rebuild();
      const el = place ? cards()[place.index] : undefined;
      if (!place || !el) { left = null; return; }
      scrollPageBy(el, el.getBoundingClientRect().top - topEdge() - place.offset);
      const after = shown();
      left = after.length > 0 ? { place, firstTop: after[0].rect.top } : null;
    },
    forget() { left = null; },
  };
}
