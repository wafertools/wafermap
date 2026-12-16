// A bin's row in the Summary panel and its legend entry are one control: both filter the map, neither selects dies,
// and each is marked exactly while the other is. Faded dies (outside that filter, or dropped by the page filter) take
// their colour from the theme.
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildWaferMap, analyzeWaferMap, analyzeWaferLot } from '../dist/index.js';
import { renderWaferMap, renderWaferGallery } from '../dist/packages/canvas-adapter/index.js';
import { setupDom, makeCanvasContext, click } from './fixtures/domHarness.mjs';

/** A 21 × 21 wafer: bin 1 passes, bins 2 and 3 each fail a share of it. */
function buildMap(waferId) {
  const results = [];
  for (let x = -10; x <= 10; x++) {
    for (let y = -10; y <= 10; y++) {
      const hbin = x === -10 || x === 10 ? 2 : y === 0 ? 3 : 1;
      results.push({ x, y, hbin, siteNum: x < 0 ? 1 : 2 });
    }
  }
  return buildWaferMap({ results, passBins: [1], metadata: { waferId }, dieConfig: { width: 8, height: 8 }, waferConfig: { diameter: 240 } });
}

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));

const glance = (root, key) => root.querySelector(`[data-wmap-glance="${key}"]`);
const marked = (root, key) => glance(root, key).getAttribute('aria-current') === 'true';
const ctrlClick = (window, el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, ctrlKey: true }));

function mount(window, root) {
  const div = window.document.createElement('div');
  Object.assign(div.style, { height: '900px', width: '1400px' });
  root.appendChild(div);
  return div;
}

test('a map: a bin row filters the map as its legend entry does, and selects nothing', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const map = buildMap('W1');
    const div = mount(window, root);
    const ctrl = renderWaferMap(div, map, { statsSummary: analyzeWaferMap(map), summaryPanel: { placement: 'right' } });
    await tick();

    click(window, glance(div, 'bin:hard:2'));
    await tick();
    assert.equal(ctrl.getOptions().highlightBin, 2);
    assert.equal(ctrl.getSelectedDies().length, 0);
    assert.ok(marked(div, 'bin:hard:2'));

    ctrlClick(window, glance(div, 'bin:hard:3'));
    await tick();
    assert.deepEqual(ctrl.getOptions().highlightBin, [2, 3]);
    assert.ok(marked(div, 'bin:hard:2') && marked(div, 'bin:hard:3'));

    // The filter changed from outside the panel: the rows follow it.
    ctrl.setOptions({ highlightBin: 3 });
    await tick();
    assert.ok(!marked(div, 'bin:hard:2') && marked(div, 'bin:hard:3'));

    click(window, glance(div, 'bin:hard:3'));
    await tick();
    assert.equal(ctrl.getOptions().highlightBin, undefined);
    assert.ok(!marked(div, 'bin:hard:3'));
    ctrl.destroy();
  } finally {
    cleanup();
  }
});

test('a map: a bin row from a value map shows the bin, and a second click puts the value map back', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const map = buildMap('W1');
    const div = mount(window, root);
    const ctrl = renderWaferMap(div, map, {
      statsSummary: analyzeWaferMap(map), summaryPanel: { placement: 'right' }, viewOptions: { plotMode: 'value' },
    });
    await tick();
    click(window, glance(div, 'bin:hard:2'));
    await tick();
    assert.equal(ctrl.getOptions().plotMode, 'hardBin');
    assert.equal(ctrl.getOptions().highlightBin, 2);
    click(window, glance(div, 'bin:hard:2'));
    await tick();
    assert.equal(ctrl.getOptions().plotMode, 'value');
    assert.equal(ctrl.getOptions().highlightBin, undefined);
    ctrl.destroy();
  } finally {
    cleanup();
  }
});

async function mountGallery(window, root, selected = new Map()) {
  const maps = [buildMap('W1'), buildMap('W2')];
  const lot = analyzeWaferLot(maps);
  const div = mount(window, root);
  const items = maps.map((m, i) => ({ ...m, statsSummary: lot.perWafer[i].summary, onSelect: dies => selected.set(i, dies.length) }));
  const ctrl = renderWaferGallery(div, items, { lotStatsSummary: lot, summaryPanel: { placement: 'right' } });
  for (let i = 0; i < 100 && !div.querySelector('[data-wmap-glance="bin:hard:2"]'); i++) await tick();
  const legend = bin => [...div.querySelectorAll('[role="button"]')]
    .find(el => !el.closest('[data-wmap-results]') && !el.closest('.wmap-gallery-card') && [...el.children].some(c => c.textContent === `Bin ${bin}`));
  return { ctrl, div, legend, selected };
}

test('a gallery: the bin rows and the lot legend stay in step, and neither selects dies', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const { ctrl, div, legend, selected } = await mountGallery(window, root);
    const state = () => ({ filter: ctrl.getOptions().highlightBin, row: marked(div, 'bin:hard:2'), selected: [...selected.values()].reduce((n, v) => n + v, 0) });
    const on = { filter: 2, row: true, selected: 0 }, off = { filter: undefined, row: false, selected: 0 };

    click(window, glance(div, 'bin:hard:2'));
    await tick();
    assert.deepEqual(state(), on);
    click(window, legend(2));
    await tick();
    assert.deepEqual(state(), off);
    click(window, legend(2));
    await tick();
    assert.deepEqual(state(), on);
    click(window, glance(div, 'bin:hard:2'));
    await tick();
    assert.deepEqual(state(), off);
    ctrl.destroy();
  } finally {
    cleanup();
  }
});

test('a gallery: a legend click releases the row that selected dies on the cards', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const { ctrl, div, legend, selected } = await mountGallery(window, root);
    click(window, glance(div, 'site:1'));
    await tick();
    assert.ok(marked(div, 'site:1'));
    // A card reports its selection being cleared (a row selecting dies is not reported as the user's own).
    selected.clear();
    click(window, legend(2));
    await tick();
    assert.deepEqual([...selected], [[0, 0], [1, 0]], 'every card\'s selection is cleared');
    assert.ok(!marked(div, 'site:1'));
    assert.equal(ctrl.getOptions().highlightBin, 2);
    ctrl.destroy();
  } finally {
    cleanup();
  }
});

test('faded dies are drawn in the theme\'s text colour, faintly, over the wafer', async () => {
  /** Every fill, with the colour and alpha it was painted with. */
  const fills = [];
  const context = () => ({ ...makeCanvasContext(), globalAlpha: 1, fillStyle: '', fill() { fills.push({ colour: this.fillStyle, alpha: this.globalAlpha }); } });
  const { window, root, cleanup } = setupDom({ context, canvasSize: 600 });
  try {
    for (const [ground, text, alpha, filterAlpha] of [['#202124', '#e8eaed', 0.16, 0.24], ['#ffffff', '#222222', 0.07, 0.13]]) {
      const div = mount(window, root);
      div.style.setProperty('--wmap-canvas-bg', ground);
      div.style.setProperty('--wmap-text', text);
      fills.length = 0;
      const ctrl = renderWaferMap(div, buildMap('W1'), { showToolbar: false, viewOptions: { highlightBin: 2 } });
      await tick();
      assert.ok(fills.some(f => f.colour === text && f.alpha === alpha), `${ground}: a faded batch`);
      assert.ok(!fills.some(f => f.colour === '#e8e9ea'), `${ground}: no fixed faded colour`);
      ctrl.destroy();

      // Dies the page filter drops: a step stronger, from the same theme colour.
      fills.length = 0;
      const map = buildMap('W1');
      const dropped = renderWaferMap(div, { ...map, dies: map.dies.map(d => (d.x < 0 ? { ...d, filteredOut: true } : d)) }, { showToolbar: false });
      await tick();
      assert.ok(fills.some(f => f.colour === text && f.alpha === filterAlpha), `${ground}: a dropped batch`);
      assert.ok(!fills.some(f => f.colour === '#d9dcdf'), `${ground}: no fixed dropped colour`);
      dropped.destroy();
      div.remove();
    }
  } finally {
    cleanup();
  }
});

for (const [name, render] of [['map', (div, map) => renderWaferMap(div, map, { statsSummary: analyzeWaferMap(map), summaryPanel: { placement: 'right' }, viewOptions: { plotMode: 'softBin' } })],
  ['gallery', (div, map) => {
    const lot = analyzeWaferLot([map, map]);
    return renderWaferGallery(div, lot.perWafer.map(w => ({ ...map, statsSummary: w.summary })),
      { lotStatsSummary: lot, summaryPanel: { placement: 'right' }, viewOptions: { plotMode: 'softBin' } });
  }]]) {
  test(`a ${name}: a plot mode chosen while a panel row shows is kept when the row is cleared`, async () => {
    const { window, root, cleanup } = setupDom();
    try {
      const map = buildWaferMap({
        results: buildMap('W1').dies.map(d => ({ x: d.x, y: d.y, hbin: d.hbin, sbin: d.hbin })),
        passBins: [1], dieConfig: { width: 8, height: 8 }, waferConfig: { diameter: 240 },
      });
      const div = mount(window, root);
      const ctrl = render(div, map);
      const row = () => div.querySelector('button[data-wmap-finding]');
      for (let i = 0; i < 100 && !row(); i++) await tick();
      click(window, row());
      await tick();
      click(window, [...div.querySelectorAll('button')].find(b => b.ariaLabel?.startsWith('Plot mode')));
      click(window, [...window.document.querySelectorAll('[role="menuitemradio"]')].find(r => r.textContent === 'Hard bin'));
      await tick();
      click(window, row());
      await tick();
      assert.equal(ctrl.getOptions().plotMode, 'hardBin');
      ctrl.destroy();
    } finally {
      cleanup();
    }
  });
}

test('a map: the view put back is the one the reader had when the filter last began', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const map = buildMap('W1');
    const div = mount(window, root);
    const ctrl = renderWaferMap(div, map, {
      statsSummary: analyzeWaferMap(map), summaryPanel: { placement: 'right' }, viewOptions: { plotMode: 'value' },
    });
    await tick();
    click(window, glance(div, 'bin:hard:2'));
    await tick();
    // The reader drops the filter and changes the view themselves; a later filter starts from that view.
    ctrl.setOptions({ plotMode: 'stackedBins', highlightBin: undefined });
    await tick();
    click(window, glance(div, 'bin:hard:2'));
    await tick();
    click(window, glance(div, 'bin:hard:2'));
    await tick();
    assert.equal(ctrl.getOptions().plotMode, 'stackedBins');
    assert.equal(ctrl.getOptions().highlightBin, undefined);
    ctrl.destroy();
  } finally {
    cleanup();
  }
});
