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
  // Several attributes can change in one switch: repaint once, after them.
  const fire = (): void => {
    if (frame) return;
    if (!win.requestAnimationFrame) { onChange(); return; }
    frame = win.requestAnimationFrame(() => { frame = 0; onChange(); });
  };
  const observer = MO ? new MO(fire) : undefined;
  observer?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  const scheme = win.matchMedia?.('(prefers-color-scheme: dark)');
  scheme?.addEventListener('change', fire);
  return () => {
    observer?.disconnect();
    scheme?.removeEventListener('change', fire);
    if (frame && win.cancelAnimationFrame) win.cancelAnimationFrame(frame);
    frame = 0;
  };
}
