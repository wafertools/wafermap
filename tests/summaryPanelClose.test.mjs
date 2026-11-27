// The Summary panel opens and closes from the labelled Summary button in the chrome row above it,
// pressed while it is open; a closed panel leaves nothing behind. Its Summary report and Data tables
// are in Export ▾. A panel drawn without a toolbar keeps its own report buttons.

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWaferMap, analyzeWaferLot } from '../dist/index.js';
import { buildLot } from './fixtures/synthLots.mjs';
import { setupDom, click } from './fixtures/domHarness.mjs';

const quiet = console.warn;
console.warn = () => {};
const maps = buildLot({ name: 'edge-ring', wafers: 3, signatures: [{ region: 'edge-ring', p: 0.5, bin: 5 }] });
console.warn = quiet;
const per = maps.map(m => analyzeWaferMap(m));
const lot = analyzeWaferLot(maps, { perWaferSummaries: per });

async function until(ready, what) {
  for (let i = 0; i < 400; i++) {
    const v = ready();
    if (v) return v;
    await new Promise(r => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** The panel and the Summary button in the chrome row above it. */
function parts(container) {
  // Not a gallery card's own (hidden) panel.
  const panel = [...container.querySelectorAll('[data-wmap-placement]')].find(el => !el.closest('.wmap-gallery-card'));
  const toggle = container.querySelector('[data-wmap-summary-toggle]');
  return { panel, toggle };
}

async function togglesFromTheRow(window, container) {
  const { panel, toggle } = await until(() => {
    const p = parts(container);
    return p.panel && p.panel.textContent.length > 0 && p.toggle ? p : null;
  }, 'the panel and its Summary button');
  const open = () => panel.style.display !== 'none';
  assert.ok(open());
  assert.equal(toggle.textContent, 'Summary', 'the button is labelled');
  assert.equal(toggle.getAttribute('aria-pressed'), 'true', 'pressed while the panel is open');
  assert.equal(container.querySelector('[data-wmap-summary-close]'), null, 'the panel draws no close button of its own');
  assert.ok(![...panel.querySelectorAll('button')].some(b => b.textContent === 'Summary report' || b.textContent === 'Data tables'),
    'nor report buttons: Export ▾ holds them');

  click(window, toggle);
  assert.ok(!open(), 'the Summary button closes it');
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.notEqual(toggle.style.display, 'none', 'and offers it back');
  assert.equal(container.querySelector('[data-wmap-summary-rail]'), null, 'no edge tab: a closed panel leaves no column');

  click(window, toggle);
  assert.ok(open(), 'the Summary button opens it again');
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');

  // Export ▾ lists the panel's report and tables, whether the panel is open or not.
  click(window, toggle);
  click(window, [...container.querySelectorAll('[data-wmap-export-button]')].find(b => b.style.display !== 'none'));
  const rows = [...window.document.querySelectorAll('[role="menuitem"]')].map(r => r.textContent);
  assert.ok(rows.includes('Summary report') && rows.includes('Data tables'), `Export ▾ lists them: ${rows.join(', ')}`);
}

async function mounted(mount, check) {
  const { window, root, cleanup } = setupDom();
  try {
    const container = window.document.createElement('div');
    root.appendChild(container);
    const ctrl = mount(container);
    await check(window, container);
    ctrl.destroy();
  } finally {
    cleanup();
  }
}

test('a single map\'s Summary panel opens and closes from its labelled Summary button, and Export ▾ holds its report', async () => {
  const { renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');
  await mounted(c => renderWaferMap(c, maps[0], { statsSummary: per[0], summaryPanel: { defaultOpen: true } }), togglesFromTheRow);
});

test('a gallery\'s Summary panel opens and closes from its labelled Summary button, and Export ▾ holds its report', async () => {
  const { renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');
  await mounted(c => renderWaferGallery(c, maps.map((m, i) => ({ ...m, statsSummary: per[i] })), { lotStatsSummary: lot, summaryPanel: { defaultOpen: true } }), togglesFromTheRow);
});

test('a map without a toolbar draws its panel alone, with its own report buttons and no close button', async () => {
  const { renderWaferMap } = await import('../dist/packages/canvas-adapter/index.js');
  await mounted(c => renderWaferMap(c, maps[0], { statsSummary: per[0], showToolbar: false }), async (_window, container) => {
    const panel = await until(() => {
      const p = container.querySelector('[data-wmap-placement]');
      return p?.textContent.includes('Wafer Summary') ? p : null;
    }, 'the panel');
    assert.equal(container.querySelector('[data-wmap-summary-close]'), null);
    assert.ok([...panel.querySelectorAll('button')].some(b => b.textContent === 'Summary report'), 'the panel keeps its Summary report button');
  });
});
