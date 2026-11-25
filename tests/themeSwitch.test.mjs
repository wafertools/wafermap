// A theme switch on <html> repaints the Insights tab in place: the tab the reader is on, and its view, stay.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLDivElement', 'HTMLButtonElement', 'HTMLInputElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'DOMRect', 'Element']) {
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
  if (p === 'canvas') return { width: 600, height: 400 };
  return noop;
} });
proto.focus = noop; proto.setPointerCapture = noop; proto.releasePointerCapture = noop;
Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return 600; } });
Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 400; } });

const { buildWaferMap } = await import('../dist/index.js');
const { analyzeWaferLot } = await import('../dist/packages/stats/index.js');
const { createInsightsTab } = await import('../dist/packages/canvas-adapter/insightsTab.js');
const { createPlotStore } = await import('../dist/packages/canvas-adapter/plotStore.js');

const DEFS = [
  { testNumber: 1050, name: 'Vth', unit: 'V', limitLow: 0.45, limitHigh: 0.6 },
  { testNumber: 1060, name: 'Idsat', unit: 'A' },
];
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 2000) {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await tick(5); }
}

function lotItems(count = 3, dieCount = 24) {
  const items = Array.from({ length: count }, (_, i) => ({
    ...buildWaferMap({
      results: Array.from({ length: dieCount }, (_, k) => ({
        x: k % 6, y: Math.floor(k / 6), hbin: k % 4 === 0 ? 2 : k % 7 === 0 ? 3 : 1, sbin: k % 4 === 0 ? 12 : 11,
        testValues: { 1050: 0.4 + i / 10 + k / 100, 1060: 0.001 + k / 1e5 },
      })),
      waferConfig: { diameter: 80, metadata: { lot: 'LOT1', wafer: `W${i + 1}`, split: i % 2 ? 'FF' : 'TT' } },
      dieConfig: { width: 10, height: 10 },
      passBins: [1], testDefs: DEFS,
    }),
    label: `W${i + 1}`,
  }));
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  return { items, lot };
}

function mount(view, extra = {}, count = 3) {
  const { items, lot } = lotItems(count);
  const host = document.getElementById('root');
  host.innerHTML = '';
  const opened = [];
  const focused = [];
  const tab = createInsightsTab({ getRingCount: () => 4,
    getItems: () => items, getLotStats: () => lot,
    getBinColors: () => ({ hard: new Map(), soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set() } }),
    defaultView: view, plotStore: createPlotStore([], undefined, 0),
    openWafer: (wi, label, test, view) => opened.push([wi, label, test, view]),
    ...extra,
  });
  host.appendChild(tab.el);
  tab.render();
  return { tab, items, opened, focused };
}


const activeTab = (tab) => tab.el.querySelector('[aria-selected="true"]')?.textContent;

test('watchTheme fires once for a switch of the theme attribute, and not after it is disposed', async () => {
  const { watchTheme } = await import('../dist/packages/canvas-adapter/themeWatch.js');
  let n = 0;
  const stop = watchTheme(document, () => { n++; });
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.setAttribute('class', 'x');
  await tick(60);
  assert.equal(n, 1);
  stop();
  document.documentElement.setAttribute('data-theme', 'light');
  await tick(60);
  assert.equal(n, 1);
});

test('a theme switch repaints the Insights tab and keeps the tab the reader is on', async () => {
  const { tab } = mount('data');
  tab.el.style.display = '';
  const before = activeTab(tab);
  const content = tab.el.lastElementChild.firstElementChild;
  assert.ok(before && content, 'a tab is active with content');
  document.documentElement.setAttribute('data-theme', 'high-contrast');
  await tick(60);
  assert.equal(activeTab(tab), before);
  assert.ok(!content.isConnected, 'the content was redrawn');
  tab.destroy();
});
