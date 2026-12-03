import { watchTheme } from './themeWatch.js';

/** Alpha of a computed colour: `rgb()`/`rgba()`, or a colour function with an optional `/ alpha`. */
function alphaOf(colour: string): number {
  if (!colour || colour === 'transparent') return 0;
  const m = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+%?)\s*\)$/.exec(colour) ?? /\/\s*([\d.]+%?)\s*\)$/.exec(colour);
  if (!m) return 1;
  return m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
}

/**
 * The solid colour showing behind `el`: the background of its nearest ancestor that paints one, or the browser's own
 * page colour (`Canvas`) where nothing is painted up to the root. `null` where there is no single such colour (an image
 * or translucent layer comes first).
 */
export function backdropOf(el: Element): string | null {
  const win = el.ownerDocument.defaultView;
  if (!win) return null;
  const above = (n: Element): Element | null => n.parentElement ?? (n.getRootNode() as ShadowRoot).host ?? null;
  for (let node = above(el); node; node = above(node)) {
    const style = win.getComputedStyle(node);
    if (style.backgroundImage && style.backgroundImage !== 'none') return null;
    const alpha = alphaOf(style.backgroundColor);
    if (alpha >= 1) return style.backgroundColor;
    if (alpha > 0) return null;
  }
  return 'Canvas';
}

/**
 * Fill a sticky band with the colour behind it, so it reads as part of the page and still covers what scrolls under it.
 * `fallback` fills it where `backdropOf` finds no colour. Read again when the band changes size (which includes first
 * being shown) and when the theme changes. Returns the disposer.
 */
export function followBackdrop(el: HTMLElement, fallback: string): () => void {
  const paint = (): void => { el.style.background = backdropOf(el) ?? fallback; };
  paint();
  const Observer = el.ownerDocument.defaultView?.ResizeObserver;
  const resize = Observer ? new Observer(paint) : undefined;
  resize?.observe(el);
  const stopWatchingTheme = watchTheme(el.ownerDocument, paint);
  return () => { resize?.disconnect(); stopWatchingTheme(); };
}
