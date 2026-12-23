// An open Summary panel sits beside the map while there is room for both, and below it when there is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { stackPanelWhenNarrow } from '../dist/packages/canvas-adapter/panelLayout.js';

const tick = () => new Promise(r => setTimeout(r, 40));

function layout(width, flow) {
  const { window } = new JSDOM('<!doctype html><body><div id="row"><div id="map"></div><div id="panel"></div></div>', { pretendToBeVisual: true });
  const state = { width, watching: 0 };
  let changed = () => {};
  window.ResizeObserver = class { constructor(cb) { changed = cb; } observe() { state.watching++; } disconnect() { state.watching--; } };
  const [row, map, panel] = ['row', 'map', 'panel'].map(id => window.document.getElementById(id));
  Object.defineProperty(row, 'clientWidth', { get: () => state.width });
  Object.assign(row.style, { display: 'flex', flexDirection: 'row', alignItems: 'stretch' });
  Object.assign(map.style, { flex: '1 1 0' });
  Object.assign(panel.style, { width: '300px', marginRight: '12px', maxHeight: '100%', flexShrink: '0' });
  const before = [row, map, panel].map(e => e.style.cssText);
  const handle = stackPanelWhenNarrow(row, map, panel, flow);
  return { row, map, panel, handle, state, before, resize: async w => { state.width = w; changed(); await tick(); }, now: () => [row, map, panel].map(e => e.style.cssText) };
}

for (const flow of ['bounded', 'page']) {
  test(`${flow}: beside when wide, below at full width when narrow, and back`, async () => {
    const l = layout(1000, flow);
    assert.deepEqual(l.now(), l.before, 'a wide row is left alone');
    await l.resize(375);
    assert.equal(l.row.style.flexDirection, 'column');
    assert.equal(l.panel.style.width, 'auto');
    assert.equal(l.panel.style.marginLeft, '12px');
    assert.equal(l.panel.dataset.wmapStacked, 'true');
    await l.resize(0);
    assert.equal(l.row.style.flexDirection, 'column', 'a hidden row keeps its layout');
    await l.resize(1000);
    assert.equal(l.row.style.flexDirection, 'row');
    assert.equal(l.panel.style.width, '300px');
    assert.equal(l.panel.style.maxHeight, '100%');
    assert.equal(l.panel.style.marginLeft, '');
    l.handle.disconnect();
    assert.equal(l.state.watching, 0);
  });
}

test('narrow from the start: stacked at once, before any resize', () => {
  assert.equal(layout(375, 'bounded').row.style.flexDirection, 'column');
});
