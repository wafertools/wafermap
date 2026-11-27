// The lot view's top row: identity, the lot tools, then Summary, Maps | Insights, Colours and Filter…, with Help as a group of
// its own at the trailing edge, so it does not sit mid-row and does not move between the maps and Insights.

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './fixtures/domHarness.mjs';

test('the gallery\'s Help is a group of its own at the end of the row, not a control of the lot tools', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const { buildWaferMap } = await import('../dist/index.js');
    const { renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');
    const wafer = (id) => buildWaferMap({
      results: [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y, hbin: (x + y) % 2 === 0 ? 1 : 2 }))),
      waferConfig: { diameter: 300, metadata: { waferId: id } }, passBins: [1],
    });
    const container = window.document.createElement('div');
    root.appendChild(container);
    const ctrl = renderWaferGallery(container, [wafer('W1'), wafer('W2')], { insights: { enabled: true }, showHelpButton: true });
    const row = container.querySelector('[data-wmap-view-switch]').parentElement;
    const tools = row.querySelector('[data-wmap-toolbar="gallery"]');
    const group = row.querySelector('[data-wmap-toolbar="window"]');
    assert.ok(group && group.querySelector('[aria-label="User guide"]'), 'Help has a group of its own');
    assert.equal(tools.querySelector('[aria-label="User guide"]'), null, 'the lot tools no longer hold it');
    assert.equal(group.style.order, '15', 'ordered last, after the page actions (Summary, Export ▾)');
    const colours = row.querySelector('[data-wmap-colours-button]');
    assert.equal(colours.style.order, '7', 'Colours is right after Hard bin ▾');
    ctrl.destroy();
  } finally {
    cleanup();
  }
});

test('a gallery card has one Expand button, in its header, and a single map keeps its toolbar one', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const { buildWaferMap } = await import('../dist/index.js');
    const { renderWaferGallery, renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');
    const wafer = (id) => buildWaferMap({
      results: [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y, hbin: (x + y) % 2 === 0 ? 1 : 2 }))),
      waferConfig: { diameter: 300, metadata: { waferId: id } }, passBins: [1],
    });
    const gallery = window.document.createElement('div');
    root.appendChild(gallery);
    const g = renderWaferGallery(gallery, [wafer('W1'), wafer('W2')], {});
    const cards = [...gallery.querySelectorAll('[data-wmap-expand-btn]')].map((b) => b.closest('div[style]'));
    assert.ok(cards.length >= 2, 'each card has its header button');
    const toolbarExpands = [...gallery.querySelectorAll('[data-wmap-toolbar="window"] [aria-label^="Expand"]')].filter((b) => b.style.display !== 'none');
    assert.equal(toolbarExpands.length, 0, 'the card toolbars carry no second Expand');
    g.destroy();

    const single = window.document.createElement('div');
    root.appendChild(single);
    const m = renderWaferMap(single, wafer('W3'), {});
    assert.equal([...single.querySelectorAll('[data-wmap-toolbar="window"] [aria-label^="Expand"]')].filter((b) => b.style.display !== 'none').length, 1, 'a single map keeps its Expand');
    m.destroy();
  } finally {
    cleanup();
  }
});
