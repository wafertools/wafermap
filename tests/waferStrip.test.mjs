// The Summary panel's strip of wafers: each bar in the pale quantity colour, and only a wafer a point or more under
// the wafers' mean marked and named as low (the report's shortfall rule), never simply the lowest few.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './fixtures/domHarness.mjs';

setupDom({ canvasSize: { width: 600, height: 400 } });
const { buildWaferMap, analyzeWaferLot } = await import('../dist/index.js');
const { renderLotSummaryContent } = await import('../dist/packages/canvas-adapter/summaryPanel.js');

/** A square of `side` × `side` dies, `pass` percent of them passing. */
const wafer = (id, pass, side = 50) => buildWaferMap({
  results: Array.from({ length: side * side }, (_, k) => ({ x: k % side, y: Math.floor(k / side), hbin: k % 100 < pass ? 1 : 3 })),
  waferConfig: { diameter: side * 6, metadata: { waferId: id } }, dieConfig: { width: 4, height: 4 }, passBins: [1],
});

test('only a wafer a point or more under the mean is marked low; the bars take the quantity colour', () => {
  // 93, 91, 90 and 88 passing: the mean is 90.5, so only W4 (2.5 points under) is low; W3 is half a point under.
  const maps = [wafer('W1', 93), wafer('W2', 91), wafer('W3', 90), wafer('W4', 88)];
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  renderLotSummaryContent(panel, { lotSummary: analyzeWaferLot(maps), items: maps.map((m, i) => ({ ...m, label: `W${i + 1}` })), plotMode: 'hardBin' });
  const strip = panel.querySelector('[data-wmap-wafer-strip]');
  assert.ok(strip);
  const rects = [...strip.querySelectorAll('rect')];
  const bars = rects.filter(r => Number(r.getAttribute('height')) > 3);
  assert.equal(new Set(bars.map(r => r.getAttribute('fill'))).size, 1, 'one colour for every bar');
  assert.match(bars[0].getAttribute('fill'), /^color-mix/, 'the pale quantity colour');
  assert.equal(rects.length - bars.length, 1, 'one low mark');
  assert.match(strip.textContent, /Below the mean:\s*W4 88\.0%/);
  assert.doesNotMatch(strip.textContent, /W3 90/);
  panel.remove();
});

test('on wafers of few dies a shortfall chance would give is not marked, and the strip says so', () => {
  // The same yields on 100 dies: one standard deviation is 3 points, so 2.5 under is nothing.
  const maps = [wafer('W1', 93, 10), wafer('W2', 91, 10), wafer('W3', 90, 10), wafer('W4', 88, 10)];
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  renderLotSummaryContent(panel, { lotSummary: analyzeWaferLot(maps), items: maps.map((m, i) => ({ ...m, label: `W${i + 1}` })), plotMode: 'hardBin' });
  assert.match(panel.querySelector('[data-wmap-wafer-strip]').textContent, /No wafer below the mean by more than chance/);
  panel.remove();
});

test('a lot whose wafers are all within a point of the mean marks none', () => {
  const maps = [wafer('W1', 91), wafer('W2', 90), wafer('W3', 90)];
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  renderLotSummaryContent(panel, { lotSummary: analyzeWaferLot(maps), items: maps.map((m, i) => ({ ...m, label: `W${i + 1}` })), plotMode: 'hardBin' });
  const strip = panel.querySelector('[data-wmap-wafer-strip]');
  assert.match(strip.textContent, /Every wafer within a point of the mean/);
  panel.remove();
});
