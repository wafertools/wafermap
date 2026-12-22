// The Columns choice and its number keys: Auto fits as many columns as the width holds, a count (1 to 5) is the most a grid
// uses. Shared by the Insights tab, the charts drawn over a table, a plot of panels and the wafer gallery.

export const COLUMN_OPTIONS: readonly { value: string; label: string }[] =
  [{ value: 'auto', label: 'Auto' }, ...[1, 2, 3, 4, 5].map(n => ({ value: String(n), label: String(n) }))];

/** A count the Columns choice offers, else `undefined` (Auto). */
export function columnCount(n: unknown): number | undefined {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined;
}

/**
 * The column choice a key press asks for: 1 to 5, or 0 for Auto. `undefined` when the key is not ours: another key, one with
 * Ctrl, Cmd, Alt or Shift, one already handled, or one typed in a text box or a menu.
 */
export function columnKeyChoice(e: KeyboardEvent): number | undefined {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented || !/^[0-5]$/.test(e.key)) return undefined;
  const target = e.target as { closest?: (selector: string) => Element | null } | null;
  if (typeof target?.closest === 'function' && target.closest('input, textarea, select, [contenteditable="true"], [role="menu"]')) return undefined;
  return Number(e.key);
}

/** True for a key press when a window is open over the page, or the press came from inside one. */
export function keyBelongsToWindow(e: KeyboardEvent, doc: Document): boolean {
  const target = e.target as { closest?: (selector: string) => Element | null } | null;
  if (doc.querySelector('[role="dialog"]')) return true;
  return typeof target?.closest === 'function' && !!target.closest('[role="dialog"]');
}

/**
 * Whether the reader is at `el`: the pointer over it, or focus in it, so no click is needed first and a second one on the page
 * is left alone.
 */
export function trackReader(el: HTMLElement): { at: (e: Event) => boolean; destroy: () => void } {
  // `pointerenter` alone is not enough: a pointer already resting over the element when it is drawn (the usual case) never
  // crosses its edge, so no event says it is there. Moving over it also counts, and so does the browser's own `:hover`.
  let over = false;
  const enter = (): void => { over = true; };
  const leave = (): void => { over = false; };
  el.addEventListener('pointerenter', enter);
  el.addEventListener('pointermove', enter);
  el.addEventListener('pointerleave', leave);
  return {
    at: e => {
      if (over || el.contains(e.target as Node | null)) return true;
      try { return el.matches(':hover'); } catch { return false; }
    },
    destroy: () => {
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointermove', enter);
      el.removeEventListener('pointerleave', leave);
    },
  };
}
