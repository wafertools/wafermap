// A gallery's cards draw with the theme of their container: one palette read per redraw, shared by every card, and
// read afresh on the next redraw, so a host that changes its --wmap-* variables sees the cards follow.

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, makeCanvasContext } from './fixtures/domHarness.mjs';

/** A canvas context that records the fill colour of every filled rectangle. */
function recordingContext() {
  const ctx = makeCanvasContext();
  ctx.fills = [];
  ctx.fillStyle = '';
  ctx.fillRect = function fillRect() { ctx.fills.push(String(ctx.fillStyle)); };
  return ctx;
}

const nextTask = (win) => new Promise((r) => win.setTimeout(r, 0));

test('every gallery card draws its background from the container\'s theme, and follows a change to it', async () => {
  const { window, root, cleanup } = setupDom({ context: recordingContext });
  try {
    const { buildWaferMap } = await import('../dist/index.js');
    const { renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');
    const wafer = (id) => buildWaferMap({
      results: [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y, hbin: (x + y) % 2 === 0 ? 1 : 2 }))),
      waferConfig: { diameter: 300, metadata: { waferId: id } }, passBins: [1],
    });
    const container = window.document.createElement('div');
    container.style.setProperty('--wmap-canvas-bg', 'rgb(1, 2, 3)');
    root.appendChild(container);
    const ctrl = renderWaferGallery(container, [wafer('W1'), wafer('W2'), wafer('W3')]);
    await nextTask(window);

    const canvases = () => [...container.querySelectorAll('.wmap-gallery-card canvas')].filter((c) => c.__ctx);
    assert.ok(canvases().length >= 3, 'every card drew');
    for (const c of canvases()) assert.ok(c.__ctx.fills.includes('rgb(1, 2, 3)'), 'each card fills its background from the theme');

    // The host switches theme in a task of its own, then the cards redraw.
    container.style.setProperty('--wmap-canvas-bg', 'rgb(4, 5, 6)');
    for (const c of canvases()) c.__ctx.fills.length = 0;
    ctrl.setOptions({ plotMode: 'softBin' });
    await nextTask(window);
    for (const c of canvases()) {
      assert.ok(c.__ctx.fills.includes('rgb(4, 5, 6)'), 'the redraw reads the new theme');
      assert.ok(!c.__ctx.fills.includes('rgb(1, 2, 3)'), 'and not the old one');
    }
    ctrl.destroy();
  } finally {
    cleanup();
  }
});
