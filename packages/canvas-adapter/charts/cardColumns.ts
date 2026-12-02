// Columns of cards: the one place the Columns choice and its number keys live. Auto fits as many columns as the width holds;
// a count (1 to 5) is the most columns a grid uses. Shared by the Insights tab and the charts drawn over a table; the wafer
// gallery and a plot of panels lay out their own grids and share the key rules.

import { makeLabeledSelect } from './chartShell.js';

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

export interface CardColumnsOptions {
  doc: Document;
  /** Carries the choice, as two CSS variables every chart grid in it reads (`makeChartGridWrap`), so a change needs no redraw. */
  root: HTMLElement;
  /** The count to start from; absent = Auto. */
  initial?: number;
  /** Told when the reader changes the choice, by the control or a key. */
  onChange?: (columns: number | undefined) => void;
  /** Whether a number key is for these cards. Absent = no keys. */
  ownsKey?: (e: KeyboardEvent) => boolean;
}

export interface CardColumns {
  /** A new Columns control showing the choice; the latest one made follows it. */
  control(hook: string, hint: string): HTMLLabelElement;
  set(columns: number | undefined): void;
  /** Work the count out again against the cards now on screen. */
  apply(): void;
  destroy(): void;
}

/**
 * One Columns choice over every chart grid under `root`. The grids use the smaller of the choice and the cards in the fullest
 * of them, so two cards are two columns, not two cards in four slots, and one count means one card width in every grid.
 */
export function createCardColumns(o: CardColumnsOptions): CardColumns {
  const { doc, root } = o;
  let pref = columnCount(o.initial);
  let select: (HTMLElement & { value: string }) | null = null;

  /** The most cards in any grid on screen; 0 where nothing can be measured (not drawn yet). */
  const fullestGrid = (): number => {
    let fullest = 0;
    const grids = Array.from(root.querySelectorAll<HTMLElement>('[data-wmap-chart-grid]'));
    if (root.dataset.wmapChartGrid) grids.push(root);
    for (const g of grids) {
      if (g.offsetParent === null) continue;
      fullest = Math.max(fullest, Array.from(g.children).filter(c => (c as HTMLElement).offsetParent !== null).length);
    }
    return fullest;
  };
  const apply = (): void => {
    if (pref === undefined) { root.style.removeProperty('--wmap-insights-cols'); root.style.removeProperty('--wmap-insights-min'); return; }
    const fullest = fullestGrid();
    const used = fullest > 0 ? Math.min(pref, fullest) : pref;
    if (root.style.getPropertyValue('--wmap-insights-cols') !== String(used)) root.style.setProperty('--wmap-insights-cols', String(used));
    root.style.setProperty('--wmap-insights-min', '0px');
  };
  const set = (n: number | undefined): void => {
    pref = columnCount(n);
    apply();
    if (select) select.value = pref === undefined ? 'auto' : String(pref);
  };
  const pick = (n: number | undefined): void => { set(n); o.onChange?.(pref); };

  // Cards come and go (a tab opened, a chart added, a section loading late): the count is worked out again then.
  const win = doc.defaultView;
  let frame = 0;
  const observer = win?.MutationObserver ? new win.MutationObserver(() => {
    if (frame || pref === undefined) return;
    frame = win.requestAnimationFrame(() => { frame = 0; apply(); });
  }) : undefined;
  observer?.observe(root, { childList: true, subtree: true });

  const onKey = (e: KeyboardEvent): void => {
    const n = columnKeyChoice(e);
    if (n === undefined || !o.ownsKey!(e)) return;
    // The pointer is over a plot of panels, or a window is open: the keys are not these cards'.
    if (doc.querySelector('[data-wmap-panels-hover]') || keyBelongsToWindow(e, doc)) return;
    e.preventDefault();
    pick(n === 0 ? undefined : n);
  };
  if (o.ownsKey) doc.addEventListener('keydown', onKey);
  apply();
  // The cards may not be in the page yet; measure them once they are.
  if (pref !== undefined && win) frame = win.requestAnimationFrame(() => { frame = 0; apply(); });

  return {
    control(hook, hint) {
      const label = makeLabeledSelect('Columns:', COLUMN_OPTIONS, pref === undefined ? 'auto' : String(pref),
        v => pick(v === 'auto' ? undefined : Number(v)), { hook, maxWidth: '90px', ownerDocument: doc, hint });
      select = label.querySelector('button') as (HTMLElement & { value: string }) | null;
      return label;
    },
    set,
    apply,
    destroy() {
      doc.removeEventListener('keydown', onKey);
      observer?.disconnect();
      if (frame) win?.cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
