// The Summary button: a labelled toggle in the chrome row's page actions (chromeRow.ts), above the
// panel it opens, shown pressed while the panel is open. The
// familiar side-panel toggle (an editor's "toggle side bar", a document's "Comments"): the panel
// leaves nothing behind when closed, and the label makes the way back in findable. It owns no
// open/closed state: the host says what to show and what a click does, so it can never disagree
// with the panel. Shared by renderWaferMap and renderWaferGallery.

import { CLR, FONT, RADIUS, SPACE, wireControlHover, wireTooltip } from './toolbar.js';
import { ICONS } from './icons.js';

export interface SummaryToggle {
  el: HTMLButtonElement;
  /** `visible`: a Summary exists and the view shows it. `notable` tints the icon while the panel is closed. */
  sync(state: { visible: boolean; open: boolean; notable: boolean }): void;
}

export function createSummaryToggle(doc: Document, onToggle: () => void): SummaryToggle {
  const el = doc.createElement('button');
  el.type = 'button';
  el.dataset.wmapSummaryToggle = '1';
  // In the look of the chrome row's other buttons: no box of its own (the row is the surface), its word dropped to the
  // icon alone when the row runs short (`data-wmap-fit-hide`, chromeRow.ts).
  Object.assign(el.style, {
    flexShrink: '0', display: 'none', alignItems: 'center', justifyContent: 'center', gap: SPACE.xs, height: '28px',
    border: 'none', borderRadius: RADIUS.control,
    fontSize: FONT.body, whiteSpace: 'nowrap',
    padding: `0 ${SPACE.sm}`, cursor: 'pointer',
  } as Partial<CSSStyleDeclaration>);
  el.dataset.wmapFitBtn = '1';
  el.setAttribute('aria-label', 'Summary');
  const icon = doc.createElement('span');
  icon.innerHTML = ICONS.findings;
  icon.setAttribute('aria-hidden', 'true');
  Object.assign(icon.style, { display: 'inline-flex' });
  const word = doc.createElement('span');
  word.textContent = 'Summary';
  word.dataset.wmapFitHide = '2';
  el.append(icon, word);

  let open = false;
  wireTooltip(el, () => open
    ? 'Hide the Summary panel'
    : 'Show the Summary panel: what stands out, findings and statistics');
  wireControlHover(el, 'bare');
  el.addEventListener('click', onToggle);

  return {
    el,
    sync(state) {
      open = state.open;
      el.style.display = state.visible ? 'flex' : 'none';
      el.setAttribute('aria-pressed', String(open));
      // `data-on` keeps the pressed background under the pointer (see wireControlHover).
      el.dataset.on = String(open);
      el.style.background = open ? CLR.bgActive : 'transparent';
      el.style.color = open ? CLR.iconActive : CLR.text;
      icon.style.color = !open && state.notable ? CLR.findingIndicator : '';
    },
  };
}
