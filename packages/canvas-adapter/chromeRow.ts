// The chrome row: the one row above a single map, the gallery and Insights. It is one surface (one border, one
// shadow). Left to right: the identity, which takes the free space; the map tools, Hard bin ▾, Colours ▾ and View ▾; then
// Summary, Map | Insights and Filter…, Reports ▾, Expand and Help. Items trail the free space, so those on the right
// of the controls that come and go with the view (the map tools, Hard bin ▾, View ▾, Summary) never move when those
// appear or disappear: Map | Insights and Filter… are in the same place in every view.
// Shared by renderWaferMap and renderWaferGallery, so the order, the surface and the way the row gives up width exist once.
//
// The row never wraps while a step below can still make it fit. Each step drops one kind of part, marked on the part
// itself with `data-wmap-fit-hide="<step>"`:
//   1  the plot-mode button's word (it keeps its icon)
//   2  the words on Colours, View, Filter…, Summary and Export (they keep their icons)
//   3  the ▾ on those buttons
//   4  Map | Insights narrows
// The identity's own metadata line goes first, by the identity's own rule, before any step. Only when every step is
// spent does the row wrap, so no control is ever clipped out of reach.

import { CLR, FONT, LEADING, RADIUS, SHADOW, SPACE } from './toolbar.js';
import { ICONS } from './icons.js';

export const FIT_STEP = { modeName: 1, label: 2, caret: 3, tight: 4 } as const;
const LAST_STEP = 4;

/** The row's own look: one surface, so the controls read as one bar rather than a box per group. */
export function styleChromeSurface(row: HTMLElement): void {
  // Marked so a test or a screenshot can find the whole row, which `data-wmap-toolbar` no longer is (it marks the map tools).
  row.dataset.wmapChromeRow = '1';
  Object.assign(row.style, {
    display: 'flex', alignItems: 'center', flexWrap: 'nowrap', gap: '2px',
    minHeight: '40px', boxSizing: 'border-box', padding: `0 ${SPACE.sm}`,
    background: CLR.menuBg, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.container,
    boxShadow: SHADOW.panel, minWidth: '0',
  } as Partial<CSSStyleDeclaration>);
}

/** A divider between zones. Hidden until `syncChromeSeparators` finds a visible control on each side of it. */
export function chromeSeparator(doc: Document, order: number): HTMLDivElement {
  const sep = doc.createElement('div');
  sep.dataset.wmapChromeSep = '1';
  Object.assign(sep.style, {
    width: '1px', height: '18px', background: CLR.separator, margin: `0 ${SPACE.xs}`, flexShrink: '0',
    order: String(order), display: 'none',
  } as Partial<CSSStyleDeclaration>);
  return sep;
}

/**
 * Give an icon button (from `makeBtn`) a word and, for a menu, a ▾ after its icon. The word and the ▾ carry the steps
 * at which the row drops them, and the button's padding follows whether a word is showing (see `fitChromeRow`).
 */
export function labelChromeButton(btn: HTMLButtonElement, label: string, opts: { menu?: boolean } = {}): void {
  const doc = btn.ownerDocument;
  const word = doc.createElement('span');
  word.textContent = label;
  word.dataset.wmapFitHide = String(FIT_STEP.label);
  word.dataset.wmapChromeLabel = '1';
  Object.assign(word.style, { whiteSpace: 'nowrap', fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
  btn.appendChild(word);
  if (opts.menu) btn.appendChild(chromeCaret(doc, FIT_STEP.caret));
  btn.dataset.wmapFitBtn = '1';
  Object.assign(btn.style, { color: CLR.text } as Partial<CSSStyleDeclaration>);
  paintFitButton(btn);
}

/**
 * Turn a text button made elsewhere (Filter…, built before the toolbar's helpers exist) into a chrome-row button: its
 * icon, then its word, in the look of the row's other buttons. Its click and tooltip are kept.
 */
export function chromeButtonFrom(btn: HTMLButtonElement, iconKey: string, label: string, opts: { menu?: boolean } = {}): void {
  btn.textContent = '';
  const icon = btn.ownerDocument.createElement('span');
  icon.innerHTML = ICONS[iconKey] ?? '';
  icon.setAttribute('aria-hidden', 'true');
  Object.assign(icon.style, { display: 'inline-flex' } as Partial<CSSStyleDeclaration>);
  btn.appendChild(icon);
  // The word goes when the row runs short; the accessible name stays.
  btn.setAttribute('aria-label', label);
  // Its pointer cursor and hover feedback stay those its maker gave it (`bandButton`: `controlStyle` and
  // `wireControlHover`); only its box changes.
  Object.assign(btn.style, {
    display: 'flex', alignItems: 'center', justifyContent: 'center', height: '28px', border: 'none',
    background: 'transparent', borderRadius: RADIUS.control, flexShrink: '0',
  } as Partial<CSSStyleDeclaration>);
  labelChromeButton(btn, label, opts);
}

/** The ▾ after a menu button's word. */
export function chromeCaret(doc: Document, hideAt: number): HTMLSpanElement {
  const caret = doc.createElement('span');
  caret.textContent = '▾';
  caret.setAttribute('aria-hidden', 'true');
  caret.dataset.wmapFitHide = String(hideAt);
  Object.assign(caret.style, { fontSize: FONT.meta, color: CLR.label, lineHeight: LEADING.none } as Partial<CSSStyleDeclaration>);
  return caret;
}

/** A button with a word showing is as wide as its content; with only its icon, the 28px square of every toolbar icon. */
function paintFitButton(btn: HTMLElement): void {
  const parts = [...btn.querySelectorAll<HTMLElement>('[data-wmap-fit-hide]')];
  const worded = parts.some(p => p.style.display !== 'none' && p.dataset.wmapChromeEmpty !== '1');
  Object.assign(btn.style, worded
    ? { width: 'auto', padding: `0 ${SPACE.sm}`, gap: SPACE.xs }
    : { width: '28px', padding: '0', gap: '0' });
}

function applyStep(row: HTMLElement, step: number): void {
  for (const el of row.querySelectorAll<HTMLElement>('[data-wmap-fit-hide]')) {
    const hidden = el.dataset.wmapChromeEmpty === '1' || step >= Number(el.dataset.wmapFitHide);
    el.style.display = hidden ? 'none' : '';
  }
  for (const el of row.querySelectorAll<HTMLElement>('[data-wmap-fit-tight]')) {
    el.dataset.wmapTight = String(step >= Number(el.dataset.wmapFitTight));
    el.dispatchEvent(new Event('wmap-fit-tight'));
  }
  for (const btn of row.querySelectorAll<HTMLElement>('[data-wmap-fit-btn]')) paintFitButton(btn);
  syncChromeSeparators(row);
}

/**
 * Hide every divider that has nothing visible on one side of it, or another divider right before it, so hiding a
 * control (a mode with no log scale, Insights with no map tools) never leaves two dividers together or one at an edge.
 */
export function syncChromeSeparators(row: HTMLElement): void {
  const kids = [...row.children] as HTMLElement[];
  const ordered = kids
    .map((el, i) => ({ el, i, order: Number(el.style.order || 0) }))
    .sort((a, b) => a.order - b.order || a.i - b.i)
    .map(x => x.el);
  // Tab follows the document order, not the CSS `order` the row is laid out by, so put the two in step: otherwise Tab
  // would jump about the row. Left alone while focus is inside, so a control being used keeps it.
  if (ordered.some((el, i) => el !== kids[i]) && !row.contains(row.ownerDocument.activeElement)) {
    for (const el of ordered) row.appendChild(el);
  }
  const isSep = (el: HTMLElement): boolean => el.dataset.wmapChromeSep === '1';
  // A divider shows once a visible control follows it and one came before it since the spacer (or the row's start).
  let visibleBefore = false;
  let pending: HTMLElement | null = null;
  for (const el of ordered) {
    if (el.dataset.wmapChromeSpacer) {
      pending = null;
      visibleBefore = false;
      continue;
    }
    if (isSep(el)) {
      el.style.display = 'none';
      pending = visibleBefore ? el : null;
      continue;
    }
    if (el.style.display !== 'none') {
      if (pending) { pending.style.display = ''; pending = null; }
      visibleBefore = true;
    }
  }
}

export interface ChromeFit {
  /** Fit the row again now, after its contents changed. */
  refit(): void;
  /** The step the row needed last time, 0 when everything shows. */
  step(): number;
  destroy(): void;
}

export interface ChromeFitOptions {
  /** True when the identity's own name is cut: the row does not fit while it is. */
  labelCut?: () => boolean;
  /** Let the identity decide again whether its metadata line fits, before the row is measured. */
  refitIdentity?: () => void;
  /**
   * A second arrangement for a view with more to show than the row may hold: `arrange(true)` puts the extra controls
   * in the row, `arrange(false)` puts them elsewhere. The rich arrangement is kept while the row fits it with every
   * word but the mode's (steps 0 and 1).
   */
  arrange?: (rich: boolean) => void;
  /** False while the row is not a chrome row (a gallery card's map, whose row holds only its tools): nothing is fitted. */
  active?: () => boolean;
  /**
   * A step the row may not go below, or null. The row's controls change between the views (Insights hides several), so
   * left alone each view would fit its own way and the words on the buttons would come and go as the reader switches,
   * moving the controls that are meant to stay put. The host holds the step the map view needed while Insights is open.
   */
  hold?: () => number | null;
}

/** Fit a chrome row by the steps above, now and whenever its width changes. */
export function fitChromeRow(row: HTMLElement, opts: ChromeFitOptions = {}): ChromeFit {
  let last = 0;
  let lastWidth = -1;
  let fitting = false;
  const fits = (): boolean => row.scrollWidth <= row.clientWidth + 1 && !(opts.labelCut?.() ?? false);
  const tryStep = (s: number): boolean => {
    applyStep(row, s);
    opts.refitIdentity?.();
    return fits();
  };
  function refit(): void {
    if (opts.active && !opts.active()) return;
    if (fitting || !row.isConnected || row.clientWidth === 0 || row.style.display === 'none') return;
    fitting = true;
    try {
      row.style.flexWrap = 'nowrap';
      lastWidth = row.clientWidth;
      const held = Math.min(LAST_STEP, Math.max(0, opts.hold?.() ?? 0));
      if (opts.arrange) {
        opts.arrange(true);
        if (held === 0 && tryStep(0)) { last = 0; return; }
        if (held <= FIT_STEP.modeName && tryStep(FIT_STEP.modeName)) { last = FIT_STEP.modeName; return; }
        opts.arrange(false);
      }
      let s = held;
      while (!tryStep(s) && s < LAST_STEP) s++;
      last = s;
      // Every step spent: wrap rather than clip a control out of reach.
      if (!fits()) row.style.flexWrap = 'wrap';
    } finally {
      fitting = false;
    }
  }
  const View = row.ownerDocument.defaultView;
  const obs = View && 'ResizeObserver' in View
    ? new View.ResizeObserver(() => { if (row.clientWidth !== lastWidth) refit(); })
    : null;
  obs?.observe(row);
  return { refit, step: () => last, destroy: () => obs?.disconnect() };
}

/**
 * Restyle the Map | Insights switch for the row: no box or shadow of its own (the row is the surface), and narrower
 * at the last step. Its buttons keep their own selected look.
 */
export function fitViewSwitch(el: HTMLElement): void {
  Object.assign(el.style, { boxShadow: 'none', background: 'transparent' } as Partial<CSSStyleDeclaration>);
  el.dataset.wmapFitTight = String(FIT_STEP.tight);
  el.addEventListener('wmap-fit-tight', () => {
    const tight = el.dataset.wmapTight === 'true';
    for (const b of el.querySelectorAll<HTMLElement>('button')) {
      // The padding the switch gave it, kept whole to put back. Its sides cannot be read on their own: a shorthand
      // set with var() reads back as '' for each side, and writing that back would clear it.
      b.dataset.wmapPad ??= b.style.padding;
      b.style.padding = tight ? SPACE.sm : b.dataset.wmapPad;
    }
  });
}

/** The Export menu's icon, for a host or test that looks for it by name. */
export const EXPORT_ICON = ICONS.export;
