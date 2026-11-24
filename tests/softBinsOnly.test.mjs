// A lot recorded with soft bins only: every bin chart, table and count reads the soft bins, in the map's colours for
// them, rather than drawing hard bins that no die has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './fixtures/domHarness.mjs';

setupDom({ canvasSize: { width: 600, height: 400 } });
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });
window.HTMLElement.prototype.scrollIntoView = function () {};

const { analyzeWaferLot } = await import('../dist/index.js');
const { createInsightsTab } = await import('../dist/packages/canvas-adapter/insightsTab.js');
const { renderLotSummaryContent } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
const { exampleGroups, fieldCatalogue } = await import('../dist/packages/stats/plotData.js');
const { binFieldOf } = await import('../dist/packages/renderer/buildWaferMap.js');
const { buildLot, passBinsOf } = await import('./fixtures/synthLots.mjs');

const SPEC = { name: 'soft-only', wafers: 4, tests: 'both', binScheme: 'soft', signatures: [{ region: 'edge-ring', p: 0.35, bin: 5 }] };
const maps = buildLot(SPEC);
const lot = analyzeWaferLot(maps);
const items = maps.map((m, i) => ({ ...m, label: `W${i + 1}`, waferIndex: i }));
const soft = new Map([[1, '#2a9d2a'], [5, '#c03030']]);
const binColors = () => ({ hard: new Map(), soft, shared: { hard: [], soft: [] }, pass: { hard: new Set(), soft: new Set([1]) } });

test('the fixture carries soft bins only, and the one rule says so', () => {
  assert.ok(maps.every(m => m.dies.every(d => d.hbin === undefined)));
  assert.equal(binFieldOf(maps.map(m => m.dies)), 'sbin');
});

test('the Overview\'s bin charts and tables are of soft bins', () => {
  const root = document.getElementById('root');
  root.innerHTML = '';
  const tab = createInsightsTab({ getRingCount: () => 4, getItems: () => items, getLotStats: () => lot, getBinColors: binColors });
  root.appendChild(tab.el);
  tab.el.style.display = 'flex';
  tab.render();
  const titles = [...tab.el.querySelectorAll('[data-wmap-chart-title]')].map(c => c.dataset.wmapChartTitle);
  assert.ok(titles.includes('Soft bin pareto'), titles.join(' | '));
  assert.ok(!titles.some(t => /^Hard bin/.test(t)), 'no hard-bin chart');
  const text = tab.el.textContent;
  assert.doesNotMatch(text, /Hard bin \d+ holds/);
  const behind = tab.el.querySelector('[data-wmap-chart-title="Tests behind each bin"]');
  // The card is drawn only when the lot has tests to put behind its bins.
  if (behind) assert.ok([...behind.querySelectorAll('th')].some(th => /^Soft bin \d/.test(th.textContent)), 'its columns are soft bins');
  tab.destroy?.();
});

test('the Summary panel\'s Where the dies go lists the soft bins', () => {
  const panel = document.createElement('div');
  document.body.appendChild(panel);
  renderLotSummaryContent(panel, { lotSummary: lot, items: items.map(it => ({ ...it, statsSummary: undefined })), plotMode: 'softBin' });
  const where = panel.querySelector('[data-wmap-glance-section="bins"]');
  assert.ok(where, 'Where the dies go is there');
  assert.match(where.textContent, /5/);
  panel.remove();
});

test('the Examples draw soft bins, each bar in its bin\'s colour', () => {
  const ctx = { testDefs: maps[0].testDefs, passBins: passBinsOf(SPEC) };
  const plotItems = items.map(m => ({ label: m.label, dies: m.dies, passBins: m.passBins, ringCount: m.ringCount, metadata: m.metadata, wafer: m.wafer }));
  const specs = exampleGroups(fieldCatalogue(plotItems, ctx), items.length, () => 'x', { items: plotItems, ctx }).flatMap(g => g.examples.map(e => e.spec));
  const bins = specs.filter(p => JSON.stringify(p.fields).includes('bin'));
  assert.ok(bins.length >= 1, 'a bin example');
  for (const p of bins) assert.ok(!JSON.stringify(p.fields).includes('"hbin"'), p.title);
  const pareto = specs.find(p => p.cumulative);
  assert.deepEqual(pareto.fields.color, { builtin: 'sbin' }, 'the pareto is coloured by its bins');
  assert.match(pareto.title, /^Soft bins/);
});
