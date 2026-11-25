import { resolveCanvasTheme } from './canvasTheme.js';

/**
 * Call `onChange` when the page's theme changes under it: the host switches a theme attribute, class or inline token
 * on `<html>`, or the system flips light/dark. Canvas drawing resolves its colours from the tokens when it draws, so
 * a surface repaints here rather than being rebuilt by the host. Returns the disposer.
 */
export function watchTheme(doc: Document, onChange: () => void): () => void {
  const win = doc.defaultView;
  if (!win) return () => {};
  const MO = win.MutationObserver;
  let frame = 0;
  // What the canvas would resolve now: a host setting some other style on <html> leaves it as it was and repaints nothing.
  const look = (): string => JSON.stringify([resolveCanvasTheme(doc.documentElement), win.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false]);
  let seen = look();
  // Several attributes can change in one switch: repaint once, after them, and only if the colours changed.
  // A theme attribute or class is a theme switch whatever it resolves to; a bare `style` change is one only if the colours did.
  let forced = false;
  const settle = (): void => { const now = look(); if (forced || now !== seen) { seen = now; onChange(); } forced = false; };
  const fire = (): void => {
    if (frame) return;
    if (!win.requestAnimationFrame) { settle(); return; }
    frame = win.requestAnimationFrame(() => { frame = 0; settle(); });
  };
  const observer = MO ? new MO(records => { if (records.some(r => r.attributeName !== 'style')) forced = true; fire(); }) : undefined;
  observer?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  const scheme = win.matchMedia?.('(prefers-color-scheme: dark)');
  const onScheme = (): void => { forced = true; fire(); };
  scheme?.addEventListener('change', onScheme);
  return () => {
    observer?.disconnect();
    scheme?.removeEventListener('change', onScheme);
    if (frame && win.cancelAnimationFrame) win.cancelAnimationFrame(frame);
    frame = 0;
  };
}
