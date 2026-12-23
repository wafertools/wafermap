// Arrange ▾: the order and the groups of the gallery's cards, and that the view stays when the wafers are replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeCards, arrangeFields } from '../dist/packages/canvas-adapter/galleryArrange.js';

const y = (passDies, totalDies = 100) => ({ passDies, totalDies });
const items = [
  { name: 'W10', metadata: { split: 'B' }, yield: y(90) },
  { name: 'W2', metadata: { split: 'A' }, yield: y(50) },
  { name: 'W1', metadata: { split: 'B' } },
  null,
  { name: 'W3', metadata: {}, yield: y(70, 200) },
];
const order = a => arrangeCards(items, a).flatMap(g => g.indices);

test('cards are ordered by load, yield or name; a wafer with no yield goes last either way', () => {
  assert.deepEqual(order({}), [0, 1, 2, 4]);
  assert.deepEqual(order({ sort: 'yieldLow' }), [4, 1, 0, 2]);
  assert.deepEqual(order({ sort: 'yieldHigh' }), [0, 1, 4, 2]);
  assert.deepEqual(order({ sort: 'name' }), [2, 1, 4, 0]);
});

test('groups keep the sort inside each, and state the yield of their dies together', () => {
  const groups = arrangeCards(items, { groupBy: 'split', sort: 'name' });
  assert.deepEqual(groups.map(g => [g.value, g.indices]), [['(none)', [4]], ['A', [1]], ['B', [2, 0]]].sort((a, b) => (groups.findIndex(g => g.value === a[0]) - groups.findIndex(g => g.value === b[0]))));
  assert.equal(groups.find(g => g.value === '(none)').yieldPercent, 35);
  assert.equal(groups.find(g => g.value === 'B').yieldPercent, 90);
  assert.equal(arrangeCards([{ name: 'a' }], {})[0].yieldPercent, null);
});

test('only fields the wafers differ by can group them', () => {
  assert.deepEqual(arrangeFields(items).map(f => f.key), ['split']);
  assert.deepEqual(arrangeFields([{ name: 'a', metadata: { split: 'A' } }, { name: 'b', metadata: { split: 'A' } }]), []);
});

const { setupDom } = await import('./fixtures/domHarness.mjs');
const settle = (ms = 0) => new Promise(r => setTimeout(r, ms));
/** Waits for `done()`, up to 5 s: how long wafers take to arrive depends on how busy the machine is. The assertion after it states what was expected. */
const until = async (done) => { for (const end = Date.now() + 5000; !done() && Date.now() < end;) await settle(5); };

async function gallery(run) {
  const { window, root, cleanup } = setupDom();
  try {
    const { buildWaferMap } = await import('../dist/index.js');
    const { renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');
    // `fails` of the nine dies fail.
    const wafer = (id, split, fails, passBins = [1]) => buildWaferMap({
      results: [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y, hbin: (x + 1) * 3 + y + 1 < fails ? 2 : 1 }))),
      waferConfig: { diameter: 300, metadata: { waferId: id, split } }, passBins,
    });
    const container = window.document.createElement('div');
    root.appendChild(container);
    await run({ window, container, wafer, renderWaferGallery });
  } finally { cleanup(); }
}
const names = c => [...c.querySelectorAll('.wmap-gallery-card')].map(el => /W\d+/.exec(el.textContent)?.[0]);

test('the cards are moved in the grid, under a heading for each group, and small maps have no controls', async () => {
  await gallery(async ({ container, wafer, renderWaferGallery }) => {
    const lot = [wafer('W1', 'A', 1), wafer('W2', 'B', 5), wafer('W3', 'A', 3)];
    const ctrl = renderWaferGallery(container, lot, { arrangement: { sort: 'yieldLow', groupBy: 'split', small: true } });
    assert.deepEqual(names(container), ['W3', 'W1', 'W2']);
    assert.deepEqual([...container.querySelectorAll('[data-wmap-gallery-group]')].map(h => h.textContent),
      ['Split: A2 wafers · yield 77.8%', 'Split: B1 wafer · yield 44.4%']);
    assert.equal(container.querySelectorAll('[data-wmap-small-card-name]').length, 3);
    assert.equal(container.querySelectorAll('[data-wmap-expand-btn]').length, 0);
    ctrl.destroy();
  });
});

test('a finding\'s wafers are found wherever Arrange has put their cards', async () => {
  await gallery(async ({ container, wafer, renderWaferGallery }) => {
    const ctrl = renderWaferGallery(container, [wafer('W1', 'A', 1), wafer('W2', 'B', 5)], { arrangement: { sort: 'yieldLow' } });
    assert.deepEqual(names(container), ['W2', 'W1']);
    ctrl.setItems([wafer('W1', 'A', 6), wafer('W2', 'B', 0)], { lotStatsSummary: undefined });
    assert.deepEqual(names(container), ['W1', 'W2'], 'the arrangement holds, and follows the new wafers');
    ctrl.destroy();
  });
});

test('replacing the wafers keeps the plot mode, and wafers that arrive one at a time are arranged once they are in', async () => {
  await gallery(async ({ container, wafer, renderWaferGallery }) => {
    const ctrl = renderWaferGallery(container, [wafer('W1', 'A', 1), wafer('W2', 'B', 5)], { arrangement: { sort: 'yieldLow' }, viewOptions: { plotMode: 'hardBin' } });
    ctrl.setOptions({ plotMode: 'passFail' });
    ctrl.setItems([() => wafer('W1', 'A', 2), () => wafer('W2', 'B', 7)], { lotStatsSummary: undefined });
    await until(() => names(container).join() === 'W2,W1');
    assert.equal(ctrl.getOptions().plotMode, 'passFail');
    assert.deepEqual(names(container), ['W2', 'W1']);
    ctrl.destroy();
  });
});

test('the View menu lists Reticle grid once wafers with a reticle arrive', async () => {
  await gallery(async ({ window, container, wafer, renderWaferGallery }) => {
    const { buildWaferMap } = await import('../dist/index.js');
    const withReticle = id => buildWaferMap({
      results: [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ x, y, hbin: 1 }))),
      waferConfig: { diameter: 300, metadata: { waferId: id } }, passBins: [1], reticleConfig: { width: 2, height: 2 },
    });
    const listed = () => {
      const button = [...container.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('View'));
      button.click();
      const rows = [...window.document.querySelectorAll('[role^="menuitem"]')].filter(r => r.textContent.includes('Reticle grid'));
      button.click();
      return rows.length > 0;
    };
    const ctrl = renderWaferGallery(container, [wafer('W1', 'A', 1)], {});
    assert.equal(listed(), false);
    ctrl.setItems([withReticle('W1')], { lotStatsSummary: undefined });
    assert.equal(listed(), true, 'after setItems');
    ctrl.setItems([wafer('W1', 'A', 1)], { lotStatsSummary: undefined });
    assert.equal(listed(), false, 'and not once they are gone');
    ctrl.setItems([() => withReticle('W1')], { lotStatsSummary: undefined });
    await until(listed);
    assert.equal(listed(), true, 'after a wafer that arrives later');
    ctrl.destroy();
  });
});

test('a host\'s report actions are listed in the Reports menu after the library\'s', async () => {
  await gallery(async ({ window, container, wafer, renderWaferGallery }) => {
    let ran = 0;
    const ctrl = renderWaferGallery(container, [wafer('W1', 'A', 1), wafer('W2', 'B', 5)], { reportActions: [{ label: 'Presentation…', run: () => { ran++; } }] });
    container.querySelector('[data-wmap-export-button]').click();
    const rows = [...window.document.querySelectorAll('[role="menuitem"]')];
    assert.equal(rows.at(-1).textContent.trim(), 'Presentation…');
    rows.at(-1).click();
    assert.equal(ran, 1);
    ctrl.destroy();
  });
});

test('a map given a new result uses that result\'s pass bins', async () => {
  await gallery(async ({ container, wafer }) => {
    const { renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');
    const ctrl = renderWaferMap(container, wafer('W1', 'A', 3), { viewOptions: { plotMode: 'hardBin' } });
    const before = ctrl.getBinColors().hard.get(2);
    ctrl.setResult(wafer('W1', 'A', 3, [1, 2]));
    assert.notEqual(ctrl.getBinColors().hard.get(2), before, 'bin 2 now passes, so it is no longer a failing colour');
    ctrl.destroy();
  });
});

test('every map is drawn again after the cards move, and none when the order stays', async () => {
  await gallery(async ({ window, container, wafer, renderWaferGallery }) => {
    const lot = [wafer('W1', 'A', 1), wafer('W2', 'B', 5), wafer('W3', 'A', 3)];
    renderWaferGallery(container, lot, {});
    await settle(50);
    const drawn = new Set();
    const proto = window.HTMLCanvasElement.prototype;
    const width = Object.getOwnPropertyDescriptor(proto, 'width');
    Object.defineProperty(proto, 'width', { ...width, set(v) { drawn.add(this); width.set.call(this, v); } });
    try {
      const choose = async (label) => {
        drawn.clear();
        container.querySelector('[data-wmap-arrange-button]').click();
        [...window.document.querySelectorAll('[role="menuitemcheckbox"]')].filter(e => e.textContent.includes(label)).at(-1).click();
        await settle(50);
        return [...container.querySelectorAll('.wmap-gallery-card canvas')].filter(c => drawn.has(c)).length;
      };
      assert.equal(await choose('Name'), 0, 'already in this order');
      assert.equal(await choose('Split'), 3);
    } finally { Object.defineProperty(proto, 'width', width); }
  });
});
