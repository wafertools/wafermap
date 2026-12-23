/**
 * Where an open Summary panel sits: beside the map or the cards while there is room for both, below them at full width
 * when there is not. One rule for the map and the gallery.
 */
import { observeResize } from './observeResize.js';

/** Narrower than this, a 300px panel would leave the map less room than it takes itself. */
const STACK_BELOW = 580;

/**
 * Keep `panel` beside or below `content`, both children of the flex row `row`, as the row's width changes. `flow` is
 * `bounded` for a map, which shares the row's height with the panel, and `page` for a gallery, whose cards scroll with the
 * page: there the panel stays in view at the foot of the window while the cards scroll above it.
 */
export function stackPanelWhenNarrow(row: HTMLElement, content: HTMLElement, panel: HTMLElement, flow: 'bounded' | 'page'): { disconnect: () => void } {
  const inset = panel.style.marginRight || panel.style.marginLeft;
  const below: Partial<CSSStyleDeclaration> = {
    width: 'auto', order: '1', marginLeft: inset, marginRight: inset,
    ...(flow === 'bounded'
      ? { flex: '1 1 0', minHeight: '0', maxHeight: 'none' }
      : { top: 'auto', bottom: '8px', maxHeight: '45vh', zIndex: '1' }),
  };
  const contentBelow: Partial<CSSStyleDeclaration> = flow === 'bounded' ? { flex: '1.25 1 0' } : { flex: '0 0 auto' };
  const pick = (el: HTMLElement, keys: object): Partial<CSSStyleDeclaration> =>
    Object.fromEntries(Object.keys(keys).map(k => [k, el.style[k as 'width']]));
  const beside = pick(panel, below), contentBeside = pick(content, contentBelow), rowBeside = pick(row, { flexDirection: '', alignItems: '' });
  let stacked = false;
  const apply = (): void => {
    const width = row.clientWidth;
    if (width === 0 || width < STACK_BELOW === stacked) return;   // 0: hidden behind Insights, or not in the page yet
    stacked = !stacked;
    Object.assign(row.style, stacked ? { flexDirection: 'column', alignItems: 'stretch' } : rowBeside);
    Object.assign(content.style, stacked ? contentBelow : contentBeside);
    Object.assign(panel.style, stacked ? below : beside);
    panel.dataset.wmapStacked = String(stacked);
  };
  apply();
  // A test DOM has no observer: the panel stays where the width at mount put it.
  if (!(row.ownerDocument.defaultView ?? window).ResizeObserver) return { disconnect: () => {} };
  return observeResize(row, apply);
}
