// The Summary panel's strip of wafers: each bar in its wafer's identity colour, and only a wafer a point or more under
// the wafers' mean marked and named as low (the report's shortfall rule), never simply the lowest few.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './fixtures/domHarness.mjs';

setupDom({ canvasSize: { width: 600, height: 400 } });
const { buildWaferMap, analyzeWaferLot } = await import('../dist/index.js');
const { renderLotSummaryContent } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
const { waferColor } = await import('../dist/packages/renderer/waferColors.js');

const wafer = (id, pass) => buildWaferMap({
  results: Array.from({ length: 100 }, (_, k) => ({ x: k % 10, y: Math.floor(k / 10), hbin: k < pass ? 1 : 3 })),
  waferConfig: { diameter: 60, metadata: { waferId: id } }, dieConfig: { width: 4, height: 4 }, passBins: [1],
});

test('only a wafer a point or more under the mean is marked low; the bars take the wafers\' colours', () => {
  // 93, 91, 90 and 88 passing: the mean is 90.5, so only W4 (2.5 points under) is low; W3 is half a point under.
  const maps = [wafer('W1', 93), wafer('W2', 91), wafer('W3', 90), wafer('W4', 88)];
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  renderLotSummaryContent(panel, { lotSummary: analyzeWaferLot(maps), items: maps.map((m, i) => ({ ...m, label: `W${i + 1}` })), plotMode: 'hardBin' });
  const strip = panel.querySelector('[data-wmap-wafer-strip]');
  assert.ok(strip);
  const rects = [...strip.querySelectorAll('rect')];
  const bars = rects.filter(r => Number(r.getAttribute('height')) > 3);
  assert.deepEqual(bars.map(r => r.getAttribute('fill')), [0, 1, 2, 3].map(waferColor));
  assert.equal(rects.length - bars.length, 1, 'one low mark');
  assert.match(strip.textContent, /Below the mean:\s*W4 88\.0%/);
  assert.doesNotMatch(strip.textContent, /W3 90/);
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
