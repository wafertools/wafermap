// A host's own bin palettes and value gradients (`registerBinColorScheme`, `registerValueColorScheme`, chosen with
// `binColorScheme` and `valueColorScheme`) keep working as they did in 0.40.1: no deprecation notice, the dies drawn in the
// host's colours whatever data colour scheme the reader picks, and the Colours menu listing them under their own labels.
// The code below is written against the 0.40.1 API; it must keep passing unchanged.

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

// 0.40.1 imports, unchanged.
const {
  buildWaferMap, registerBinColorScheme, registerValueColorScheme, listBinColorSchemes, listValueColorSchemes,
  resolveValueColorFn, binColorsForMaps, listDataColorSchemes,
} = await import('../dist/index.js');
const { renderWaferMap, renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');
const { effectiveDataColors, valueColorFn } = await import('../dist/packages/renderer/dataColors.js');
const { WAFER_PREFERENCE_KEYS } = await import('../dist/packages/canvas-adapter/renderWaferMap.js');

const tick = () => new Promise(r => setTimeout(r, 0));

// Any colour notice (a deprecation, an ignored option) fails the test: a supported API says nothing.
const notices = [];
for (const k of ['warn', 'info', 'log']) {
  const orig = console[k];
  console[k] = (...a) => { const text = a.join(' '); if (/deprecat|ColorScheme|colour scheme|removed in/i.test(text)) notices.push(text); orig.apply(console, a); };
}

const HOUSE_BINS = { label: 'House bins', pass: ['#11aa22', '#33cc44'], fail: ['#dd1133', '#2244ee', '#ee9900'] };
const houseGradient = (t) => `rgb(${Math.round(255 * t)}, 40, ${Math.round(255 * (1 - t))})`;
registerBinColorScheme('house-bins', HOUSE_BINS);
registerValueColorScheme('house-gradient', { label: 'House gradient', forValue: houseGradient });

function wafer(id = 'W1') {
  return {
    ...buildWaferMap({
      results: Array.from({ length: 36 }, (_, k) => ({ x: k % 6, y: Math.floor(k / 6), hbin: k % 6 === 0 ? 2 : k % 7 === 0 ? 3 : 1, testValues: { 100: k } })),
      waferConfig: { diameter: 80, metadata: { lot: 'L1', waferId: id } },
      dieConfig: { width: 10, height: 10 }, passBins: [1],
    }),
    label: id,
  };
}

test('registering, listing and resolving work as in 0.40.1, with no notice', () => {
  assert.ok(listBinColorSchemes().some(s => s.name === 'house-bins' && s.label === 'House bins'));
  assert.ok(listBinColorSchemes().some(s => s.name === 'default') && listBinColorSchemes().some(s => s.name === 'accessible'));
  assert.ok(listValueColorSchemes().some(s => s.name === 'house-gradient' && s.label === 'House gradient'));
  for (const name of ['default', 'cividis', 'greyscale', 'plasma', 'inferno', 'mako', 'traffic', 'jet']) {
    assert.ok(listValueColorSchemes().some(s => s.name === name), `built-in gradient ${name} is listed`);
  }
  assert.equal(resolveValueColorFn('house-gradient')(0.25), houseGradient(0.25));
  assert.equal(resolveValueColorFn('house-gradient', true)(0.25), houseGradient(0.75));
  assert.deepEqual(notices, []);
});

test('the two options are saved preferences', () => {
  assert.ok(WAFER_PREFERENCE_KEYS.includes('binColorScheme'));
  assert.ok(WAFER_PREFERENCE_KEYS.includes('valueColorScheme'));
});

test('a value map and a stacked count map draw the host gradient exactly, under every data colour scheme', () => {
  for (const { name } of listDataColorSchemes()) {
    const scheme = effectiveDataColors(name, undefined, 'house-gradient');
    for (const t of [0, 0.2, 0.5, 0.9, 1]) {
      assert.equal(valueColorFn(scheme, 'measured', false, false)(t), houseGradient(t), `${name}: measured at ${t}`);
      assert.equal(valueColorFn(scheme, 'measured', true, false)(t), houseGradient(1 - t), `${name}: reversed at ${t}`);
      assert.equal(valueColorFn(scheme, 'counts', false, false)(t), houseGradient(t), `${name}: counts at ${t}`);
    }
  }
});

test('bins take the host palette under every data colour scheme; BinDef.color still wins', () => {
  const w = wafer();
  for (const { name } of listDataColorSchemes()) {
    const colors = binColorsForMaps([w], { dataColors: name, binColorScheme: 'house-bins' });
    assert.equal(colors.hard.get(1), HOUSE_BINS.pass[0], `${name}: pass bin`);
    assert.equal(colors.hard.get(2), HOUSE_BINS.fail[0], `${name}: first fail bin`);
  }
  const defined = { ...w, hbinDefs: [{ bin: 2, name: 'Open', color: '#123456' }] };
  assert.equal(binColorsForMaps([defined], { binColorScheme: 'house-bins' }).hard.get(2), '#123456');
});

test('a map keeps the host colours when the reader picks a data colour scheme, and the menu lists them by label', async () => {
  const host = document.getElementById('root');
  host.innerHTML = '';
  const ctrl = renderWaferMap(host, wafer(), { height: 600, viewOptions: { plotMode: 'hardBin', binColorScheme: 'house-bins', valueColorScheme: 'house-gradient' } });
  await tick(); await tick();
  assert.equal(ctrl.getBinColors().hard.get(2), HOUSE_BINS.fail[0]);

  ctrl.setOptions({ dataColors: 'night' });
  await tick();
  assert.equal(ctrl.getBinColors().hard.get(2), HOUSE_BINS.fail[0], 'a scheme choice keeps the host bin palette');
  assert.equal(ctrl.getOptions().binColorScheme, 'house-bins');

  host.querySelector('[data-wmap-colours-button]').click();
  await tick();
  const labels = [...document.querySelectorAll('[role="menuitemcheckbox"],[role="menuitemradio"],[role="menuitem"]')].map(e => e.textContent.trim());
  assert.ok(labels.some(l => l.includes('House bins')), `the menu lists the host palette: ${labels.join(' | ')}`);
  assert.ok(labels.some(l => l.includes('Scheme colours')), 'and a way back to the scheme’s own');

  ctrl.setOptions({ binColorScheme: 'default' });
  await tick();
  assert.notEqual(ctrl.getBinColors().hard.get(2), HOUSE_BINS.fail[0], 'Scheme colours goes back to the scheme’s bins');
  ctrl.destroy?.();
  assert.deepEqual(notices, []);
});

test('a gallery draws the host bin palette and keeps it across a scheme choice', async () => {
  const host = document.getElementById('root');
  host.innerHTML = '';
  const gallery = renderWaferGallery(host, ['W1', 'W2'].map(wafer), { viewOptions: { plotMode: 'hardBin', binColorScheme: 'house-bins' } });
  await tick(); await tick();
  assert.equal(gallery.getBinColors().hard.get(2), HOUSE_BINS.fail[0]);
  gallery.setOptions({ dataColors: 'calm' });
  await tick();
  assert.equal(gallery.getBinColors().hard.get(2), HOUSE_BINS.fail[0]);
  gallery.destroy?.();
});

test("naming 'default' or nothing changes nothing, and an unknown name falls back to the scheme", () => {
  assert.equal(effectiveDataColors('classic', 'default', 'default'), 'classic');
  assert.equal(effectiveDataColors('classic', undefined, undefined), 'classic');
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(effectiveDataColors('calm', 'no-such-palette', 'no-such-gradient'), 'calm'); }
  finally { console.warn = warn; }
});
