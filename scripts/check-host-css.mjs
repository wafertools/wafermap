#!/usr/bin/env node
/**
 * Draws the library's interface twice, on a bare page and under a page stylesheet that styles every element it can, and
 * fails if any box differs. The reset that keeps them the same is packages/canvas-adapter/hostReset.ts.
 *
 * It also fails when an element the library added to the page is outside every root the reset covers, which is how a new
 * menu or dialog would be left to the host's rules.
 *
 * The hostile stylesheet leaves out what stays the host's by design (colour, typeface) and rules on `div`, `span` or `*`.
 *
 * Run:  npm run build && npm run check:host-css
 */
import { chromium } from 'playwright';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, extname, join, resolve } from 'path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The system browser, as for every other browser script here.
const CHROME = process.env.CHROME_PATH ?? '/opt/google/chrome/chrome';

const HOSTILE = `
body { text-align: center; text-transform: uppercase; }
button { width: 100%; min-width: 100px; min-height: 44px; margin: 0 0 8px; padding: 10px 24px; line-height: 2; border-radius: 12px; font-size: 18px; text-transform: uppercase; }
input, textarea, select { appearance: none; box-sizing: border-box; display: block; width: 100%; min-width: 44px; min-height: 44px; margin: 0 0 12px; padding: 10px; border: 1px solid; font-size: 18px; line-height: 2; }
[type='checkbox'], [type='radio'] { position: relative; height: 2rem; width: 2rem; padding: 6px; }
label { display: block; width: 100%; margin: 0 0 8px; padding: 4px 0; font-weight: 700; }
table { display: block; width: 100%; margin: 16px 0; overflow: hidden; border-collapse: separate; border-spacing: 4px; font-size: 18px; }
th, td { padding: 12px 16px; border: 1px solid; line-height: 2; text-align: center; }
th { position: relative; }
canvas { max-width: 100%; height: auto; margin: 8px 0; padding: 20px; border: 8px solid; }
svg { display: block; width: 100%; height: auto; margin: 0 auto; padding: 2px; }
h1, h2, h3, h4 { margin: 1.5em 0; font-size: 2rem; line-height: 2; text-transform: uppercase; }
p { max-width: 10em; margin: 2em 0; }
a { display: inline-block; padding: 8px; }
ul, ol { margin: 1em 0; padding-left: 40px; }
li { margin-bottom: 8px; }
details { margin: 1em 0; padding: 1em; border: 1px solid; }
summary { padding: 12px; font-size: 18px; }
`;

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<style>html,body{margin:0}</style><style id="host"></style>
<script type="importmap">{ "imports": {
  "wafermap": "/dist/index.js", "wafermap/render": "/dist/packages/canvas-adapter/index.js",
  "wafermap/stats": "/dist/packages/stats/index.js", "wafermap/charts": "/dist/packages/experimental/charts.js" } }</script>
</head><body><div id="root"></div>
<script type="module">
import { buildWaferMap } from 'wafermap';
import { renderWaferMap, renderWaferGallery } from 'wafermap/render';
import { analyzeWaferMap, analyzeWaferLot } from 'wafermap/stats';
import { renderChartsTab } from 'wafermap/charts';
import { makeResults, makeWaferConfig, DIE_CONFIG, TEST_DEFS, HBIN_DEFS, SBIN_DEFS } from '/docs/examples/data.js';
function item(i) {
  const waferConfig = makeWaferConfig(i, { equipment: true });
  const result = buildWaferMap({ results: makeResults({ seed: 31 + i, waferIndex: i, quadrant: true }), waferConfig,
    dieConfig: DIE_CONFIG, testDefs: TEST_DEFS, hbinDefs: HBIN_DEFS, sbinDefs: SBIN_DEFS });
  return { ...result, label: waferConfig.metadata.waferId };
}
const MAP_PLOTS = [{ id: 'box', chart: 'box', fields: { x: { meta: 'processSplit' }, y: { test: 1060, name: 'Vth' } } }];
const TABLE_PLOTS = [{ id: 'bar', chart: 'bar', fields: { x: { meta: 'lot' }, y: { builtin: 'yield' }, color: { none: true } } }];
window.mount = async (surface, view) => {
  const root = document.getElementById('root');
  if (surface === 'map') {
    root.style.height = '100vh';
    const r = item(0);
    renderWaferMap(root, r, { statsSummary: analyzeWaferMap(r, { testDefs: TEST_DEFS }), summaryPanel: { placement: 'right' }, showHelpButton: true });
  } else if (surface === 'gallery') {
    const items = [0, 1, 2, 3].map(item);
    renderWaferGallery(root, items, { lotStatsSummary: analyzeWaferLot(items, { testDefs: TEST_DEFS, computePerTestStats: true }),
      insights: { enabled: true, plots: MAP_PLOTS, defaultOpen: !!view, defaultView: view }, summaryPanel: { placement: 'right' } });
  } else {
    const table = await (await fetch('/docs/examples/data/chart-wafers.json')).json();
    renderChartsTab({ container: root, table: { ...table, goodOutcomes: [1] }, plots: TABLE_PLOTS });
  }
};
window.ready = true;
</script></body></html>`;

const button = name => page => page.getByRole('button', { name, exact: true }).first().click();
const tab = name => page => page.getByRole('tab', { name, exact: true }).first().click();
const text = value => page => page.getByText(value, { exact: true }).first().click();
const scrollTable = page => page.evaluate(() => {
  const table = [...document.querySelectorAll('table.wmap-dielist-table')].find(t => t.getBoundingClientRect().height);
  table.parentElement.scrollTop = 2000;
});

/** name, surface, the view it opens on, and the steps from there. */
const STATES = [
  ['map', 'map', null, []],
  ['map: View menu', 'map', null, [button('View')]],
  ['map: filter', 'map', null, [button('Filter…'), button('+ Add a condition')]],
  ['map: data tables', 'map', null, [button('Reports'), page => page.getByRole('menuitem', { name: /Data tables/ }).click()]],
  ['map: insights', 'map', null, [tab('Insights')]],
  ['gallery', 'gallery', null, []],
  ['overview', 'gallery', 'overview', []],
  ['distributions', 'gallery', 'overview', [tab('Distributions')]],
  ['correlation', 'gallery', 'overview', [tab('Correlation')]],
  ['die table, scrolled', 'gallery', 'data', [text('Dies'), scrollTable]],
  ['column filter', 'gallery', 'data', [text('Dies'), page => page.locator('[data-wmap-column-filter-button="Wafer"]').first().click()]],
  ['plot columns', 'gallery', 'data', [text('Dies'), button('Plot columns')]],
  ['chart editor', 'gallery', 'plot', [button('Edit')]],
  ['chart editor: customise', 'gallery', 'plot', [button('Edit'), tab('Customise')]],
  ['charts over a table: editor', 'table', null, [button('Edit')]],
];

const TYPES = { '.js': 'text/javascript', '.json': 'application/json' };

async function open(browser, [, surface, view, steps], css) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', async route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== 'host.test') return route.abort();
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE.replace('<style id="host"></style>', `<style id="host">${css}</style>`) });
    try { return await route.fulfill({ contentType: TYPES[extname(pathname)] ?? 'text/plain', body: await readFile(join(ROOT, pathname)) }); }
    catch { return route.fulfill({ status: 404, body: '' }); }
  });
  await page.goto('http://host.test/');
  await page.waitForFunction('window.ready');
  await page.evaluate(([s, v]) => window.mount(s, v), [surface, view]);
  await page.waitForTimeout(900);
  for (const step of steps) { await step(page); await page.waitForTimeout(500); }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  return { page, context, errors };
}

/** Every element's box by its path, and the elements outside every root. */
const measure = page => page.evaluate(() => {
  const boxes = {}, unmarked = [];
  const path = el => {
    const parts = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      parts.unshift(`${e.tagName.toLowerCase()}:${[...e.parentElement.children].filter(c => c.tagName === e.tagName).indexOf(e)}`);
    }
    return parts.join('>');
  };
  const name = el => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}"`;
  for (const el of document.body.querySelectorAll('*')) {
    if (el.tagName === 'SCRIPT' || el.id === 'root' || el.parentElement.closest('svg')) continue;
    if (!el.closest('[data-wmap-root]')) unmarked.push(name(el));
    const r = el.getBoundingClientRect();
    if (r.width || r.height) boxes[path(el)] = { name: name(el), box: [r.x, r.y, r.width, r.height].map(Math.round) };
  }
  return { boxes, unmarked };
});

function differences(bare, hosted) {
  const out = [];
  for (const key of new Set([...Object.keys(bare), ...Object.keys(hosted)])) {
    const a = bare[key], b = hosted[key];
    if (!a || !b) out.push(`${(a ?? b).name}: drawn only ${a ? 'on the bare page' : 'under host CSS'}`);
    else if (a.box.some((v, i) => Math.abs(v - b.box[i]) > 1)) out.push(`${a.name}: ${a.box.join(',')} -> ${b.box.join(',')}`);
  }
  return out;
}

const failures = [];
const browser = await chromium.launch({ executablePath: CHROME });
try {
  for (const state of STATES) {
    const [name] = state;
    try {
      const bare = await open(browser, state, '');
      const expected = await measure(bare.page);
      await bare.context.close();
      const hosted = await open(browser, state, HOSTILE);
      const actual = await measure(hosted.page);
      await hosted.context.close();
      const diff = differences(expected.boxes, actual.boxes);
      if (diff.length) failures.push(`${name}: ${diff.length} boxes differ under host CSS\n    ${diff.slice(0, 6).join('\n    ')}`);
      if (actual.unmarked.length) failures.push(`${name}: ${actual.unmarked.length} elements outside every root\n    ${actual.unmarked.slice(0, 6).join('\n    ')}`);
      const errors = [...bare.errors, ...hosted.errors];
      if (errors.length) failures.push(`${name}: ${errors[0]}`);
      console.log(`${diff.length || actual.unmarked.length || errors.length ? '✗' : '✓'} ${name} (${Object.keys(expected.boxes).length} boxes)`);
    } catch (e) {
      failures.push(`${name}: ${e.message.split('\n')[0]}`);
      console.log(`✗ ${name}`);
    }
  }

  // A line height the page sets is inherited, and the scrolling die table counts on rows of 24px.
  const tableState = STATES.find(([name]) => name === 'die table, scrolled');
  const { page, context } = await open(browser, tableState, 'body { line-height: 1.8; font-family: serif; }');
  const rows = await page.evaluate(() => [...new Set([...document.querySelectorAll('table.wmap-dielist-table tbody tr[aria-rowindex]')]
    .map(tr => tr.getBoundingClientRect().height).filter(Boolean))]);
  if (rows.length !== 1 || rows[0] !== 24) failures.push(`die table under a page line height: row heights ${rows.join(', ')}, not 24`);
  console.log(`${rows.length === 1 && rows[0] === 24 ? '✓' : '✗'} die table row height`);
  await context.close();
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\ncheck-host-css: ${failures.length} failure(s)\n\n${failures.join('\n')}`);
  process.exit(1);
}
console.log('check-host-css: the interface is the same with and without host CSS');
