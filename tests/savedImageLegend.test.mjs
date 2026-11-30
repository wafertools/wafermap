// A saved picture of a map names its colours. Gallery cards in the bin modes draw no legend of their own (the gallery
// shows one above the grid), so a card's Save image draws one beside the wafer, and the Gallery image carries the lot's.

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
dom.window.devicePixelRatio = 1;

// An IntersectionObserver the test drives: nothing is reported until `show`.
const observers = [];
class FakeIntersectionObserver {
  constructor(cb) { this.cb = cb; this.els = []; observers.push(this); }
  observe(el) { this.els.push(el); }
  unobserve() {}
  disconnect() { this.els = []; }
}
dom.window.IntersectionObserver = FakeIntersectionObserver;
const show = (el) => { for (const o of observers) if (o.els.includes(el)) o.cb([{ target: el, isIntersecting: true }]); };

// Canvas stub counting die fills and recording the text drawn, per canvas.
const fills = new WeakMap();
const texts = new WeakMap();
const saved = [];
const noop = () => {};
const proto = dom.window.HTMLCanvasElement.prototype;
/** The size every canvas on the page is laid out at. */
let cardSide = 400;
proto.getContext = function () {
  const canvas = this;
  return new Proxy({}, { get: (_, p) => {
    if (p === 'fill') return () => fills.set(canvas, (fills.get(canvas) ?? 0) + 1);
    if (p === 'measureText') return (t) => ({ width: String(t).length * 6 });
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
    if (p === 'getImageData') return () => ({ data: [] });
    if (p === 'canvas') return canvas;
    if (p === 'fillText') return (t) => texts.set(canvas, [...(texts.get(canvas) ?? []), String(t)]);
    if (p === 'drawImage') return (img) => texts.set(canvas, [...(texts.get(canvas) ?? []), ...(texts.get(img) ?? [])]);
    return noop;
  } });
};
proto.toBlob = function (callback) { saved.push(this); callback(new dom.window.Blob(['png'], { type: 'image/png' })); };
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return this.isConnected ? cardSide : 0; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return this.isConnected ? cardSide : 0; } });

const { buildWaferMap } = await import('../dist/index.js');
const { renderWaferGallery, renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');

function wafer(label) {
  const results = [];
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) results.push({ x, y, hbin: (x + y) & 1 ? 1 : 2 });
  return { ...buildWaferMap({ results, waferConfig: { diameter: 100 }, dieConfig: { width: 10, height: 10 } }), label };
}

const root = () => dom.window.document.getElementById('root');
const cardCanvases = () => [...root().querySelectorAll('.wmap-gallery-card canvas')];
const drawn = (c) => (fills.get(c) ?? 0) > 0;

/** Waits for the picture the next save makes: the gallery's legend writer is loaded on first use. */
async function savedBy(act) {
  const before = saved.length;
  act();
  for (let i = 0; i < 200 && saved.length === before; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(saved.length, before + 1, 'one picture is saved');
  return saved.at(-1);
}
const written = (c) => (texts.get(c) ?? []).join(' | ');
const buttonNamed = (scope, name) => [...scope.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === name || b.textContent.trim() === name);
function galleryImage() {
  buttonNamed(root(), 'Reports').click();
  [...dom.window.document.querySelectorAll('[role^="menuitem"]')].find(e => e.textContent.includes('Gallery image')).click();
}

function gallery(options = {}) {
  root().innerHTML = '';
  texts.delete(root());
  const ctrl = renderWaferGallery(root(), [wafer('W1'), wafer('W2')], { onSaveImage: () => {}, ...options });
  cardCanvases().forEach(show);
  return ctrl;
}

test('the gallery image carries the lot legend its cards do not draw', async () => {
  const ctrl = gallery();
  const image = await savedBy(galleryImage);
  const text = written(image);
  assert.match(text, /Hard bin/);
  assert.match(text, /Yield \d+(\.\d)?%/);
  assert.match(text, /Bin 1 {2}48 \(/, 'each bin with the count over every wafer');
  assert.match(text, /Bin 2 {2}50 \(/);
  ctrl.destroy();
});

test('with a legend on each map the gallery image adds none of its own', async () => {
  const ctrl = gallery({ perCardLegend: true });
  const image = await savedBy(galleryImage);
  assert.doesNotMatch(written(image), /Yield/);
  assert.match(written(image), /Bin 1/, 'the cards carry theirs');
  ctrl.destroy();
});

test("a card's saved image has a legend beside the wafer; the card on screen is unchanged", async () => {
  const ctrl = gallery();
  const card = root().querySelector('.wmap-gallery-card');
  const onScreen = card.querySelector('canvas');
  assert.doesNotMatch(written(onScreen), /Bin 1/, 'the card shows no legend');
  const width = onScreen.width;
  const image = await savedBy(() => buttonNamed(card, 'Download PNG').click());
  assert.notEqual(image, onScreen);
  assert.ok(image.width > width, 'wider by the legend column');
  assert.match(written(image), /Bin 1/);
  assert.equal(onScreen.width, width);
  assert.doesNotMatch(written(onScreen), /Bin 1/);
  ctrl.destroy();
});

test('a single map saves the canvas on screen, and a host that hides its legend keeps it hidden', async () => {
  for (const viewOptions of [undefined, { showLegend: false }]) {
    root().innerHTML = '';
    const ctrl = renderWaferMap(root(), wafer('W1'), { onSaveImage: () => {}, viewOptions });
    const canvas = root().querySelector('canvas');
    show(canvas);
    assert.equal(await savedBy(() => buttonNamed(root(), 'Download PNG').click()), canvas);
    ctrl.destroy();
  }
});

/** Every plot mode of a gallery, with something its legend writes. */
const MODES = [
  [{ plotMode: 'hardBin' }, /Bin 1/],
  [{ plotMode: 'softBin' }, /Bin 11/],
  [{ plotMode: 'metadata', activeMetadataKey: 'lane' }, /east/],
  [{ plotMode: 'value', activeTest: 10 }, /vth/],
  [{ plotMode: 'value', activeTest: 10, colorbarRangeMode: 'data' }, /vth/],
  [{ plotMode: 'value', activeTest: 10, passFailDisplay: 'spec' }, /Fail high/],
  [{ plotMode: 'value', activeTest: 10, passFailDisplay: 'test' }, /Pass/],
  [{ plotMode: 'value', activeTest: 20 }, /Fail/],
  [{ plotMode: 'stackedValues' }, /vth/],
  [{ plotMode: 'stackedBins' }, /Bin/],
  [{ plotMode: 'stackedSoftBins' }, /Bin/],
  [{ plotMode: 'stackedFails' }, /fail/i],
];

function testedWafer(label) {
  const results = [];
  for (let x = -3; x <= 3; x++) {
    for (let y = -3; y <= 3; y++) {
      const hbin = (x + y) & 1 ? 1 : 2;
      results.push({ x, y, hbin, sbin: hbin + 10, testValues: { 10: x + y }, testPass: { 10: hbin === 1, 20: hbin === 1 }, metadata: { lane: x < 0 ? 'west' : 'east' } });
    }
  }
  const testDefs = [{ testNumber: 10, name: 'vth', unit: 'V', limitLow: -2, limitHigh: 2 }, { testNumber: 20, name: 'cont', testType: 'F' }];
  return { ...buildWaferMap({ results, testDefs, waferConfig: { diameter: 100 }, dieConfig: { width: 10, height: 10 } }), label };
}

for (const side of [400, 100]) {
  for (const [viewOptions, legendText] of MODES) {
    test(`${side}px cards, ${Object.values(viewOptions).join(' ')}: both saved pictures carry a legend`, async () => {
      cardSide = side;
      root().innerHTML = '';
      const ctrl = renderWaferGallery(root(), [testedWafer('W1'), testedWafer('W2')], { onSaveImage: () => {}, viewOptions });
      cardCanvases().forEach(show);
      assert.match(written(await savedBy(galleryImage)), legendText, 'the gallery image');
      const card = root().querySelector('.wmap-gallery-card');
      assert.match(written(await savedBy(() => buttonNamed(card, 'Download PNG').click())), legendText, "a card's image");
      ctrl.destroy();
      cardSide = 400;
    });
  }
}
