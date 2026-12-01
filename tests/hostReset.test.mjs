// The host reset covers only what sits inside a root the library marked, so every element a renderer adds to the page
// has to be inside one. What the rules then do to a layout needs a real browser: `npm run check:host-css`.

import test from 'node:test';
import assert from 'node:assert/strict';

import { setupDom } from './fixtures/domHarness.mjs';
import { buildWaferMap } from '../dist/index.js';
import { renderWaferMap, renderWaferGallery } from '../dist/packages/canvas-adapter/index.js';
import { renderChartsTab, renderCharts } from '../dist/packages/experimental/charts.js';

const wafer = (id) => buildWaferMap({
  results: Array.from({ length: 24 }, (_, k) => ({ x: k % 6, y: Math.floor(k / 6), hbin: k % 7 === 0 ? 2 : 1 })),
  waferConfig: { diameter: 80, metadata: { waferId: id } },
  dieConfig: { width: 10, height: 10 },
  passBins: [1],
});

const table = { labelField: 'wafer', fields: { wafer: ['W1', 'W2'], lot: ['A', 'B'] }, outcomes: { 1: [9, 8], 2: [1, 2] }, goodOutcomes: [1] };
const plot = { id: 'a', chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } };

/** The elements the library put on the page that no root covers. `#root` stands for the host's own container. */
const uncovered = (doc) => [...doc.body.querySelectorAll('*')]
  .filter(el => el.id !== 'root' && !el.closest('[data-wmap-root]'))
  .map(el => `${el.tagName.toLowerCase()} ${el.textContent.slice(0, 40)}`);

const draw = {
  'a map': (root) => renderWaferMap(root, wafer('W1'), { showHelpButton: true }),
  'a gallery': (root) => renderWaferGallery(root, [wafer('W1'), wafer('W2')], {}),
  'a tab of charts over a table': (root) => renderChartsTab({ container: root, table, plots: [plot] }),
  'charts over a table': (root) => renderCharts({ container: root, table, plots: [plot, { ...plot, id: 'b' }] }),
  'a table that cannot be read': (root) => renderCharts({ container: root, table: { ...table, fields: { wafer: ['W1'] } }, plots: [plot] }),
};

for (const [what, render] of Object.entries(draw)) {
  test(`${what}: every element it adds is inside a root, and the reset is added once`, () => {
    const dom = setupDom();
    try {
      const handle = render(dom.root);
      assert.deepEqual(uncovered(dom.window.document), []);
      assert.equal(dom.window.document.head.querySelectorAll('style[data-wmap-host-reset]').length, 1);
      assert.equal(dom.root.hasAttribute('data-wmap-root'), false, 'the host\'s container is left as it was');
      handle.destroy();
    } finally {
      dom.cleanup();
    }
  });
}

test('menus and dialogs opened from a map are inside a root', () => {
  const dom = setupDom();
  try {
    const handle = renderWaferMap(dom.root, wafer('W1'), { showHelpButton: true });
    const press = (label) => {
      const button = dom.window.document.querySelector(`button[aria-label="${label}"]`);
      assert.ok(button, `a "${label}" button`);
      button.click();
    };
    press('View');
    assert.deepEqual(uncovered(dom.window.document), []);
    press('Expand (E)');
    assert.ok(dom.window.document.querySelector('.wmap-overlay-box'), 'the map opened in a dialog');
    assert.deepEqual(uncovered(dom.window.document), []);
    handle.destroy();
  } finally {
    dom.cleanup();
  }
});
