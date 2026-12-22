/** The Summary panel loads its contents when it is first shown, and nothing is drawn into a closed panel. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './fixtures/domHarness.mjs';
import { buildWaferMap } from '../dist/index.js';
import { analyzeWaferLot } from '../dist/packages/stats/index.js';
import { renderWaferGallery, renderWaferMap } from '../dist/packages/canvas-adapter/index.js';
import { summaryContent } from '../dist/packages/canvas-adapter/summaryPanelLoader.js';

const wafer = id => buildWaferMap({
  results: Array.from({ length: 49 }, (_, i) => ({ x: i % 7, y: Math.floor(i / 7), hbin: i % 7 > 4 ? 2 : 1 })),
  waferConfig: { diameter: 80, metadata: { waferId: id } }, dieConfig: { width: 10, height: 10 }, passBins: [1],
});
const until = async cond => { for (let i = 0; i < 200 && !cond(); i++) await new Promise(r => setTimeout(r, 10)); return cond(); };

test('closed: nothing loads and the gallery still settles; opened: the panel is drawn', async () => {
  const { root, cleanup } = setupDom();
  try {
    const maps = [wafer('W01'), wafer('W02')];
    const lotStatsSummary = analyzeWaferLot(maps);
    let settled = 0;
    const g = renderWaferGallery(root, maps.map((m, i) => () => ({ ...m, statsSummary: lotStatsSummary.perWafer[i].summary })), {
      lotStatsSummary, onItemsResolved: () => settled++,
    });
    assert.ok(await until(() => settled > 0));
    assert.equal(summaryContent(), null, 'the contents were not loaded for a closed panel');
    assert.equal(root.querySelector('[data-wmap-results]'), null);

    const button = [...root.querySelectorAll('button')].find(b => /^Summary/.test(b.getAttribute('aria-label') ?? b.textContent));
    assert.ok(button, 'the Summary button is there');
    button.click();
    assert.ok(await until(() => root.querySelector('[data-wmap-results]')), 'opening the panel loads and draws it');
    assert.equal(settled, 1, 'settled once');
    g.destroy();
  } finally { cleanup(); }
});

test('open at mount: the gallery settles once the panel is drawn', async () => {
  const { root, cleanup } = setupDom();
  try {
    const maps = [wafer('W01'), wafer('W02')];
    let drawnWhenSettled;
    const g = renderWaferGallery(root, maps.map(m => () => m), {
      lotStatsSummary: analyzeWaferLot(maps), summaryPanel: { defaultOpen: true },
      onItemsResolved: () => { drawnWhenSettled = !!root.querySelector('[data-wmap-results]'); },
    });
    assert.ok(await until(() => drawnWhenSettled !== undefined));
    assert.equal(drawnWhenSettled, true);
    g.destroy();
  } finally { cleanup(); }
});

test('a map destroyed before the contents arrive draws nothing', async () => {
  const { root, cleanup } = setupDom();
  try {
    const m = wafer('W01');
    const c = renderWaferMap(root, m, { statsSummary: analyzeWaferLot([m]).perWafer[0].summary, summaryPanel: { defaultOpen: true } });
    c.destroy();
    await new Promise(r => setTimeout(r, 50));
    assert.equal(root.querySelector('[data-wmap-results]'), null);
  } finally { cleanup(); }
});
