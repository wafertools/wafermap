/** What the gallery shows, apart from drawing it: its wafers under a filter, its stacked cards, and its card sizes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWaferMap } from '../dist/index.js';
import { GalleryItems } from '../dist/packages/canvas-adapter/galleryItems.js';
import { buildStackedItems } from '../dist/packages/canvas-adapter/galleryStacks.js';
import { CARD_CAP_FLOOR_PX, MIN_CARD_PX, autoColumns, cardCapFor, cardPxForTargetDieSize, compactScreenCells, minCardFor } from '../dist/packages/canvas-adapter/gallerySizing.js';

const wafer = (id, bad, o = {}) => buildWaferMap({
  results: Array.from({ length: 9 }, (_, i) => ({ x: i % 3, y: Math.floor(i / 3), hbin: i < bad ? 2 : 1 })),
  waferConfig: { diameter: 60, metadata: { waferId: id } }, dieConfig: { width: 10, height: 10 }, passBins: [1], ...o,
});

/** A filter that drops the wafers named, and every die of bin 2. */
const filterOf = (dropped, state = { on: true }) => ({
  get: () => ({ off: !state.on }),
  mark: ([src]) => {
    const hide = dropped.includes(src.identity);
    const dies = src.dies.map(d => (hide || d.hbin === 2 ? { ...d, filteredOut: true } : d));
    return { narrowing: dies.some(d => d.filteredOut), hidden: new Set(hide ? [src.waferIndex] : []), items: [{ dies }] };
  },
});

test('each reader gets its own copy of the wafers, and the host\'s are never changed', () => {
  const [a, b, c] = [wafer('A', 0), wafer('B', 3), wafer('C', 1)];
  const state = { on: true };
  const items = new GalleryItems([a, b, null, c], () => filterOf(['C'], state), () => false);
  assert.equal(items.drawn(a, 0), a, 'nothing dropped: the same object');
  assert.equal(items.drawn(b, 1).dies.length, 9);
  assert.equal(items.drawn(b, 1).dies.filter(d => d.filteredOut).length, 3);
  assert.equal(items.drawn(b, 1), items.drawn(b, 1), 'made once per filter');
  assert.equal(items.isHidden(items.drawn(c, 3)), true);
  assert.deepEqual(items.active().map(it => it?.dies.length ?? null), [9, 6, null, null]);
  assert.equal(items.shown().length, 2);
  assert.equal(items.narrowing, true);
  assert.equal(b.dies.some(d => d.filteredOut), false);

  state.on = false; items.filterChanged();
  assert.equal(items.narrowing, false);
  assert.equal(items.active(), items.source);
});

test('a wafer that arrives later can make the filter narrow, and a new analysis reaches the drawn copy', () => {
  const a = wafer('A', 0), b = wafer('B', 3);
  const items = new GalleryItems([a, null], () => filterOf([]), () => false);
  assert.equal(items.narrowing, false);
  items.source[1] = b;
  assert.equal(items.narrowing, true);
  const summary = { level: 'wafer' };
  items.setSummaries(new Map([[1, summary]]));
  assert.equal(items.drawn(b, 1).statsSummary, summary);
  items.source = [a, wafer('B2', 3)];
  assert.equal(items.drawn(items.source[1], 1).statsSummary, undefined, 'a replaced wafer does not take the old one\'s analysis');
});

test('stacked cards count wafers, and wafers judged differently stack only as fails', () => {
  const lot = [wafer('A', 1), wafer('B', 3)];
  const [fails] = buildStackedItems('stackedFails', lot, 'mean');
  assert.equal(fails.lotSize, 2);
  assert.deepEqual(buildStackedItems('stackedBins', lot, 'mean').map(c => c.label), ['1 · Bin 1', '2 · Bin 2']);
  const mixed = [lot[0], wafer('C', 3, { passBins: [1, 2] })];
  assert.equal(buildStackedItems('stackedFails', mixed, 'mean').length, 1);
  assert.deepEqual(buildStackedItems('stackedBins', mixed, 'mean'), []);
  assert.deepEqual(buildStackedItems('stackedFails', [], 'mean'), []);
});

test('cards are sized for the wafer with the finest pitch, within limits', () => {
  const at = (width, radius = 150) => ({ dies: [{ width, height: width }], wafer: { radius } });
  assert.equal(cardPxForTargetDieSize([at(10), null, at(5), { dies: [], wafer: { radius: 150 } }]), 300 * 6 / 5 + 124);
  assert.equal(cardPxForTargetDieSize([null]), null);
  assert.equal(minCardFor(null, 480), MIN_CARD_PX);
  assert.equal(minCardFor(2000, 600), 600);
  assert.equal(cardCapFor(100), CARD_CAP_FLOOR_PX);
  assert.equal(cardCapFor(2000), 720);
  const cells = compactScreenCells({ columns: [1, 2, 3], rows: [1] }, [at(10)], { rotation: 90, showXYIndicator: false });
  assert.deepEqual([cells.across, cells.down], [1, 3], 'a quarter turn swaps across and down');
  assert.equal(compactScreenCells(undefined, [at(10)], {}), undefined);
});

test('auto columns prefer a comfortable card, and share the width when the cards take several rows', () => {
  assert.deepEqual(autoColumns(13, 0, 240, 480), { cols: 4, fill: false });
  assert.deepEqual(autoColumns(13, 1236, 240, 480), { cols: 4, fill: true }, 'four cards of 300 px and three gaps');
  assert.deepEqual(autoColumns(13, 1235, 240, 480), { cols: 3, fill: true });
  assert.deepEqual(autoColumns(2, 1212, 240, 480), { cols: 2, fill: false });
  assert.deepEqual(autoColumns(5, 250, 240, 480), { cols: 1, fill: true });
  assert.deepEqual(autoColumns(5, 100, 240, 480), { cols: 1, fill: true });
});
