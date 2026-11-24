// Every chart card carries a stable id (`data-wmap-card-id`): what a saved choice of cards, such as a report's contents,
// names it by. A plot card's id is its plot's; a built-in card that is not a plot has `cardKindId(kind)`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setupDom, makeCanvasContext } from './fixtures/domHarness.mjs';

setupDom({ canvasSize: { width: 600, height: 400 }, context: () => makeCanvasContext() });
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });

const { buildWaferMap } = await import('../dist/index.js');
const { resolvePlot } = await import('../dist/packages/stats/plotData.js');
const { renderPlotChart } = await import('../dist/packages/canvas-adapter/charts/plotChart.js');
const { cardShell, cardPicture } = await import('../dist/packages/canvas-adapter/charts/chartShell.js');
const { CHART_CATALOGUE, cardKindId } = await import('../dist/packages/stats/chartCatalogue.js');

const SRC = new URL('../packages/canvas-adapter/', import.meta.url).pathname;
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);
/** Code without its comments, so a mention in a comment is not counted as a call. */
const code = (file) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

test('every file that builds a card sets its id', () => {
  let cards = 0;
  for (const file of sources(SRC)) {
    const src = code(file);
    const built = (src.match(/[^.\w]cardShell\(/g) ?? []).length - (src.match(/export function cardShell\(/g) ?? []).length;
    if (!built) continue;
    cards += built;
    const ids = (src.match(/setCardId\(/g) ?? []).length;
    assert.ok(ids >= built, `${file.slice(SRC.length)} builds ${built} card(s) with cardShell and sets ${ids} id(s)`);
  }
  assert.ok(cards >= 9, `found the chart cards (${cards})`);
});

test('the ids of built-in cards that are not charts are unique and never a chart card’s id', () => {
  const kinds = [...new Set(CHART_CATALOGUE.flatMap((e) => (e.card ? [e.card] : [])))];
  const kindIds = kinds.map(cardKindId);
  assert.equal(new Set(kindIds).size, kindIds.length);
  const plotIds = new Set(CHART_CATALOGUE.flatMap((e) => e.cards ?? []));
  for (const id of kindIds) assert.ok(!plotIds.has(id), `${id} is also a chart card's id`);
  assert.equal(cardKindId('capability'), 'card-capability');
});

test('a card states the id it is given', () => {
  const shell = cardShell('Title', undefined, document);
  assert.equal(shell.card.dataset.wmapCardId, undefined);
  shell.setCardId('card-capability');
  assert.equal(shell.card.dataset.wmapCardId, 'card-capability');
});

test('a chart card takes its chart’s id, and a new chart’s when it is given one', () => {
  const DEFS = [{ testNumber: 1, name: 'Vt', unit: 'V' }];
  const r = buildWaferMap({
    results: Array.from({ length: 9 }, (_, k) => ({ x: k % 3, y: Math.floor(k / 3), hbin: 1, testValues: { 1: k / 10 } })),
    waferConfig: { diameter: 50, metadata: { lot: 'L', wafer: 'W1' } }, dieConfig: { width: 10, height: 10 }, passBins: [1], testDefs: DEFS,
  });
  const items = [{ label: 'W1', dies: r.dies, waferIndex: 0, wafer: r.wafer, passBins: [1], ringCount: 4, metadata: r.metadata, testDefs: DEFS }];
  const spec = (id) => ({ id, chart: 'histogram', fields: { x: { test: 1 }, color: { none: true } } });
  const chart = renderPlotChart({ ownerDocument: document, waferLabel: () => 'W1' });
  chart.setPlot(resolvePlot(spec('plot-a'), items, { testDefs: DEFS }));
  assert.equal(chart.card.dataset.wmapCardId, 'plot-a');
  chart.setPlot(resolvePlot(spec('plot-b'), items, { testDefs: DEFS }));
  assert.equal(chart.card.dataset.wmapCardId, 'plot-b');
  chart.destroy();
});

test('a card\u2019s picture is its chart, never the colour key drawn above it', () => {
  // A heatmap card shows a small key strip before its chart; Save as PNG and a report both take the chart.
  const shell = cardShell('Tests by wafer', undefined, document);
  const key = document.createElement('canvas');
  key.dataset.wmapKey = '1';
  key.width = 200; key.height = 10;
  const chart = document.createElement('canvas');
  chart.width = 900; chart.height = 500;
  shell.body.append(key, chart);
  document.body.appendChild(shell.card);
  const picture = cardPicture(shell.card);
  assert.equal(picture.title, 'Tests by wafer');
  assert.equal(picture.canvas.width, 900, 'composed from the chart, at its width');
  shell.card.remove();
});

test('a card with only a colour key has no picture', () => {
  const shell = cardShell('Key only', undefined, document);
  const key = document.createElement('canvas');
  key.dataset.wmapKey = '1';
  shell.body.append(key);
  assert.equal(cardPicture(shell.card), undefined);
});
