// Keeps a host page's element styles out of the library's own interface.
//
// The library styles its elements inline, and a property it does not set is otherwise the host page's to choose: a forms
// reset gives a hidden radio a size, a table rule stops a sticky heading sticking, a canvas border moves the pointer off
// the die it is over. One stylesheet puts the layout properties of the elements pages commonly style back to the browser's
// own values, inside the library's roots only. Inline styles still win over it.
//
// What stays the host's: colour, typeface, cursor, shadows and the focus ring, so a themed page keeps its look. A host
// rule marked !important, or more specific than (0,2,1), still wins. The `--wmap-*` tokens are the way to style the
// library.

const ROOT_ATTR = 'data-wmap-root';

/** A root and, twice over, its attribute: (0,2,0) before the element, so the reset beats `input[type=radio]`. */
const ROOT = `[${ROOT_ATTR}][${ROOT_ATTR}]`;

const ELEMENTS = 'button,input,textarea,select,label,fieldset,legend,table,caption,colgroup,col,thead,tbody,tfoot,tr,th,td,'
  + 'canvas,h1,h2,h3,h4,h5,h6,p,a,ul,ol,li,details,summary';

/**
 * The user guide has a stylesheet of its own and may carry a host's own HTML, so everything in it but its contents bar is
 * left alone. `:where` gives the exclusion no weight.
 */
const NOT_GUIDE = ':not(:where(.wmap-guide-content>:not(.wmap-guide-toc),.wmap-guide-content>:not(.wmap-guide-toc) *))';

/** The properties that decide a control's size, place and the room its text takes. */
const LAYOUT = [
  'box-sizing', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'margin', 'padding', 'border',
  'border-radius', 'display', 'position', 'float', 'overflow', 'vertical-align', 'transform', 'appearance', 'flex',
  'font-size', 'font-weight', 'line-height', 'letter-spacing', 'word-spacing', 'text-transform', 'text-indent',
  'text-align', 'white-space',
];

/** An SVG keeps its size and drawing in attributes, which `revert` would drop with the host's rules, so it has its own. */
const SVG_BOX = ['box-sizing', 'min-width', 'min-height', 'max-width', 'max-height', 'margin', 'padding', 'border', 'display', 'vertical-align'];

/** The largest icon or strip the library gives a pixel size in an SVG attribute. */
const SVG_MAX_PX = 48;

const revert = (properties: readonly string[]): string => properties.map(p => `${p}:revert`).join(';');

function resetCss(): string {
  const rules = [
    `${ROOT}{text-align:start;text-transform:none}`,
    `${ROOT} :is(${ELEMENTS})${NOT_GUIDE},${ROOT}:is(${ELEMENTS}){${revert(LAYOUT)}}`,
    `${ROOT} svg${NOT_GUIDE}{${revert(SVG_BOX)}}`,
  ];
  // CSS cannot read a length out of an attribute, so each size an SVG can state is said again.
  const sizes = ['100%', ...Array.from({ length: SVG_MAX_PX }, (_, i) => String(i + 1))];
  for (const side of ['width', 'height']) {
    for (const size of sizes) rules.push(`${ROOT} svg[${side}="${size}"]${NOT_GUIDE}{${side}:${size.endsWith('%') ? size : `${size}px`}}`);
  }
  return rules.join('\n');
}

const injected = new WeakSet<Document>();

/** Add the reset to `doc`, once. First in the head, so a host rule of the same weight wins by coming later. */
function ensureHostReset(doc: Document): void {
  if (injected.has(doc) || !doc.head) return;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-wmap-host-reset', '');
  style.textContent = resetCss();
  doc.head.prepend(style);
}

/**
 * Mark `el` as a root of the library's own interface: its contents are kept clear of the host page's element styles. Every
 * element the library adds to a container the host gave it, or to a page body or dialog, goes through this.
 */
export function markRoot(el: Element): void {
  el.setAttribute(ROOT_ATTR, '');
  ensureHostReset(el.ownerDocument);
}
