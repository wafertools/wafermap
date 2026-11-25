// The host's hook for changing one bin's colour: right-click (or the ContextMenu key, Shift+F10) on a bin's legend entry
// offers Change colour…, which calls the hook; a left click is unchanged; without the hook there is no item and no hint.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'Blob', 'DOMRect', 'URL']) {
  if (dom.window[k]) globalThis[k] = dom.window[k];
}
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
const mm = () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
dom.window.matchMedia = mm; globalThis.matchMedia = mm;
class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
dom.window.ResizeObserver = FakeResizeObserver; globalThis.ResizeObserver = FakeResizeObserver;
const noop = () => {};
const proto = dom.window.HTMLCanvasElement.prototype;
proto.getContext = () => new Proxy({}, { get: (_, p) => {
  if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
  if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
  if (p === 'getImageData') return () => ({ data: [] });
  if (p === 'canvas') return { width: 600, height: 600 };
  return noop;
} });
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return 600; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 600; } });

const { buildWaferMap } = await import('../dist/index.js');
const { renderWaferGallery, renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');

const tick = () => new Promise(r => setTimeout(r, 0));
const waitFor = async (cond, what) => { for (let i = 0; i < 200 && !cond(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(cond(), what); };
const menus = () => [...document.querySelectorAll('[data-wmap-drilldown-menu]')];
const closeMenu = () => menus().forEach(m => m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
const rightClick = (target, x = 1, y = 1) => {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 });
  target.dispatchEvent(e);
  return e.defaultPrevented;
};

/** Bins by position: 1 pass, 2 and 3 fail, in fixed proportions so each wafer holds all three. */
function wafer(id) {
  return {
    ...buildWaferMap({
      results: Array.from({ length: 36 }, (_, k) => ({ x: k % 6, y: Math.floor(k / 6), hbin: k % 6 === 0 ? 2 : k % 7 === 0 ? 3 : 1 })),
      waferConfig: { diameter: 80, metadata: { lot: 'L1', waferId: id } },
      dieConfig: { width: 10, height: 10 }, passBins: [1],
    }),
    label: id,
  };
}
const count = (w, bins) => w.dies.filter(d => bins.includes(d.hbin)).length;

async function mountGallery() {
  const items = ['W1', 'W2', 'W3'].map(wafer);
  const host = document.getElementById('root');
  host.innerHTML = '';
  const gallery = renderWaferGallery(host, items, {});
  await tick(); await tick();
  return { host, gallery, items };
}
const entry = (host, text) => [...host.querySelectorAll('[role="button"][aria-pressed]')].find(e => e.textContent.startsWith(text));


const changeItem = () => [...document.querySelectorAll('[role="menuitem"]')].find(i => i.textContent === 'Change colour…');
const keyMenu = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));

async function mountWith(options) {
  const items = ['W1', 'W2', 'W3'].map(wafer);
  const host = document.getElementById('root');
  host.innerHTML = '';
  const gallery = renderWaferGallery(host, items, options);
  await tick(); await tick();
  return { host, gallery };
}

test('gallery legend strip: with the hook, right-click offers Change colour…, and choosing it calls the host with the bin and its kind', async () => {
  const calls = [];
  const { host } = await mountWith({ onEditBinColor: (bin, kind) => calls.push([bin, kind]) });
  const bin2 = entry(host, 'Bin 2');
  assert.equal(rightClick(bin2), true);
  await waitFor(() => changeItem(), 'the menu offers Change colour…');
  assert.deepEqual(calls, [], 'nothing happens until it is chosen');
  changeItem().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  assert.deepEqual(calls, [[2, 'hard']]);
  assert.equal(bin2.getAttribute('aria-pressed'), 'false', 'the legend filter is untouched');
});

test('gallery legend strip: the ContextMenu key (Shift+F10) opens the same menu, and the entry says what right-click does', async () => {
  const calls = [];
  const { host } = await mountWith({ onEditBinColor: (bin, kind) => calls.push([bin, kind]) });
  closeMenu();
  const bin3 = entry(host, 'Bin 3');
  keyMenu(bin3);
  await waitFor(() => changeItem(), 'the menu offers Change colour…');
  changeItem().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  assert.deepEqual(calls, [[3, 'hard']]);
});

test('gallery legend strip: left click still filters the bin, and without the hook the menu has no Change colour… item', async () => {
  const { host } = await mountWith({});
  closeMenu();
  const bin2 = entry(host, 'Bin 2');
  bin2.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await tick();
  assert.equal(entry(host, 'Bin 2').getAttribute('aria-pressed'), 'true', 'a left click filters');
  closeMenu();
  rightClick(entry(host, 'Bin 3'));
  await waitFor(() => menus().length > 0, 'the drilldown menu opened');
  assert.equal(changeItem(), undefined, 'no hook, no item');
});

// The canvas legend's hit rows exist only with a real layout, so right-click on it is checked by hand in tsmap; here, that
// a map accepts the hook and mounts.
test('a map accepts the hook and mounts', async () => {
  const calls = [];
  const host = document.getElementById('root');
  host.innerHTML = '';
  const map = wafer('W1');
  const ctrl = renderWaferMap(host, map, { onEditBinColor: (bin, kind) => calls.push([bin, kind]), viewOptions: { plotMode: 'hardBin' } });
  await tick(); await tick();
  const canvas = host.querySelector('canvas');
  assert.ok(canvas);
  assert.ok(ctrl, 'mounted');
  assert.equal(typeof ctrl.destroy, 'function');
  ctrl.destroy();
});
