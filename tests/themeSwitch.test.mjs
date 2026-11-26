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

test('a theme switch repaints the Insights cards where they stand and keeps the tab the reader is on', async () => {
  const { tab } = mount('overview');
  tab.el.style.display = '';
  await tick(80);
  const before = activeTab(tab);
  const content = tab.el.lastElementChild.firstElementChild;
  const cards = [...tab.el.querySelectorAll('[data-wmap-repaints]')];
  assert.ok(before && content && cards.length > 0, 'a tab is active with cards that can repaint');
  document.documentElement.setAttribute('data-theme', 'high-contrast');
  await tick(80);
  assert.equal(activeTab(tab), before);
  assert.equal(tab.el.lastElementChild.firstElementChild, content, 'the sub-tab content is the one the reader was on');
  assert.deepEqual([...tab.el.querySelectorAll('[data-wmap-repaints]')], cards, 'every card is still the same element: none was torn down');
  tab.destroy();
});

test('watchTheme ignores a style change on <html> that leaves the theme colours as they were', async () => {
  const { watchTheme } = await import('../dist/packages/canvas-adapter/themeWatch.js');
  let n = 0;
  const stop = watchTheme(document, () => { n++; });
  document.documentElement.style.setProperty('--host-scroll-offset', '12px');
  await tick(60);
  assert.equal(n, 0, 'an unrelated inline style repaints nothing');
  document.documentElement.style.setProperty('--wmap-canvas-bg', '#101010');
  await tick(60);
  assert.equal(n, 1, 'a wafermap token that changed does');
  stop();
  document.documentElement.style.removeProperty('--host-scroll-offset');
  document.documentElement.style.removeProperty('--wmap-canvas-bg');
});

test('a change of data colours repaints the cards on screen where they stand: the same cards, none torn down', async () => {
  const colours = { dataColors: 'classic' };
  const { tab } = mount('overview', { getReaderColors: () => colours });
  tab.el.style.display = '';
  await tick(80);
  const before = [...tab.el.querySelectorAll('[data-wmap-repaints]')];
  assert.ok(before.length > 0, 'the Overview has cards that can repaint');
  const first = tab.el.lastElementChild.firstElementChild;
  colours.dataColors = 'night';
  tab.repaintColours();
  await tick(80);
  const after = [...tab.el.querySelectorAll('[data-wmap-repaints]')];
  assert.deepEqual(after, before, 'every card is still the same element');
  assert.ok(before.every(el => el.isConnected), 'none was removed');
  assert.equal(tab.el.lastElementChild.firstElementChild, first, 'the sub-tab content is the one the reader was on');
  tab.destroy();
});

test('a card draws with the reader\'s colours as they are when it draws, not as they were when it was built', async () => {
  const { renderRegionYieldDiagram } = await import('../dist/packages/canvas-adapter/charts/regionYieldDiagram.js');
  const { repaintCards } = await import('../dist/packages/canvas-adapter/charts/chartShell.js');
  const colours = { dataColors: 'classic' };
  const seen = [];
  const rows = [{ ring: 1, label: 'Ring 1', yieldPercent: 90, dies: 10, wafers: 1 }];
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function () {
    return new Proxy({}, { get: (_, p) => (p === 'measureText' ? (t) => ({ width: String(t).length * 6 }) : p === 'canvas' ? { width: 600, height: 400 } : () => {}), set: (_, p, v) => { if (p === 'fillStyle') seen.push(String(v)); return true; } });
  };
  try {
    const d = renderRegionYieldDiagram({ title: 'Ring yield', mode: 'ring', rows, onSelectRegion: () => {}, ownerDocument: document, readerColors: colours });
    document.getElementById('root').appendChild(d.card);
    await tick(40);
    const classic = seen.slice();
    seen.length = 0;
    colours.dataColors = 'night';
    assert.ok(repaintCards(d.card.parentElement) >= 1, 'the diagram repaints');
    assert.notDeepEqual(seen.filter(c => c.startsWith('rgb')), classic.filter(c => c.startsWith('rgb')), 'with the colours chosen since');
    d.destroy();
  } finally { HTMLCanvasElement.prototype.getContext = real; }
});

test('a table card that colours by bin ("Tests behind each bin") takes the bin colours chosen since, where it stands', async () => {
  const hard = new Map([[2, '#ff0000'], [3, '#00ff00'], [1, '#0000ff']]);
  const bins = { hard, soft: new Map(), shared: { hard: [], soft: [] }, pass: { hard: new Set([1]), soft: new Set() } };
  // lotItems fails dies in bins 2 and 3 on tests that have limits; give it a failing test so the card is offered.
  const { tab } = mount('overview', { getBinColors: () => bins });
  tab.el.style.display = '';
  await tick(80);
  const card = [...tab.el.querySelectorAll('[data-wmap-repaints]')].find(el => /Tests behind each bin/.test(el.textContent));
  assert.ok(card, 'the Overview offers the card');
  const shades = () => [...card.querySelectorAll('span')].map(s => s.style.background).filter(b => b.includes('color-mix')).join('|');
  const before = shades();
  hard.set(2, '#aa00aa'); hard.set(3, '#00aaaa');
  tab.repaintColours();
  assert.ok(card.isConnected, 'the card is the one on screen');
  assert.notEqual(shades(), before, 'it now shows the new bin colours');
  tab.destroy();
});
