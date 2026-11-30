// Clickable text and headings are never below the body size. The 11px "meta" tier (and anything smaller) is for text that is
// only read: a note, a count, a caption. A link in it is easy to miss and hard to hit, which is how the Insights section
// links went unnoticed. UI_STANDARDS.md, "Type scale".

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWaferMap, analyzeWaferLot } from '../dist/index.js';
import { buildLot } from './fixtures/synthLots.mjs';
import { setupDom } from './fixtures/domHarness.mjs';

const quiet = console.warn;
console.warn = () => {};
const maps = buildLot({ name: 'edge-ring', wafers: 4, signatures: [{ region: 'edge-ring', p: 0.5, bin: 5 }] });
console.warn = quiet;
const per = maps.map(m => analyzeWaferMap(m));
const lot = analyzeWaferLot(maps, { perWaferSummaries: per });

const INTERACTIVE = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], select, summary';
const HEADINGS = '[role="heading"], th, h1, h2, h3, h4';

/** The size set inline on the element or the nearest ancestor that sets one (the library sets sizes inline). */
function inlineSize(el, root) {
  for (let e = el; e && e !== root.parentElement; e = e.parentElement) if (e.style && e.style.fontSize) return e.style.fontSize;
  return '';
}
/** Below the body size: a calc() that takes pixels off the base, or a pixel size under 12. */
const belowBody = (size) => /^calc\(.*\)\s*-\s*\d+px\)$/.test(size) || (/^\d+(\.\d+)?px$/.test(size) && parseFloat(size) < 12);

async function until(ready, what) {
  for (let i = 0; i < 600; i++) { const v = ready(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  assert.fail(`timed out waiting for ${what}`);
}

function offenders(container) {
  const out = [];
  for (const el of container.querySelectorAll(`${INTERACTIVE}, ${HEADINGS}`)) {
    const text = (el.textContent ?? '').trim();
    if (!text || el.closest('[aria-hidden="true"]')) continue;
    const size = inlineSize(el, container);
    if (belowBody(size)) out.push(`${text.slice(0, 40)} [${size}]`);
  }
  return out;
}

test('the Summary panel and the Insights tabs have no clickable text or heading below the body size', async () => {
  const { renderWaferGallery } = await import('../dist/packages/canvas-adapter/index.js');
  const { window, root, cleanup } = setupDom();
  try {
    const container = window.document.createElement('div');
    root.appendChild(container);
    const ctrl = renderWaferGallery(container, maps.map((m, i) => ({ ...m, statsSummary: per[i] })), {
      lotStatsSummary: lot, summaryPanel: { defaultOpen: true }, insights: { enabled: true },
    });
    await until(() => [...container.querySelectorAll('[data-wmap-placement]')].find(el => !el.closest('.wmap-gallery-card') && el.textContent.length > 0), 'the Summary panel');
    const found = offenders(container);
    assert.deepEqual(found, [], `below the body size: ${found.join(' | ')}`);
    // Insights, every tab it has.
    const sw = container.querySelector('[data-wmap-view-switch]');
    const insightsBtn = [...sw.querySelectorAll('button')].find(b => /Insights/.test(b.textContent));
    insightsBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await until(() => container.querySelector('[role="tab"]'), 'the Insights tabs');
    for (const tab of [...container.querySelectorAll('[role="tab"]')]) {
      tab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      await new Promise(r => setTimeout(r, 60));
      const f = offenders(container);
      assert.deepEqual(f, [], `${tab.textContent.trim()} tab, below the body size: ${f.join(' | ')}`);
    }
    ctrl.destroy();
  } finally {
    cleanup();
  }
});

test('the check itself fires: a link in the meta tier, or a heading under 12px, is reported', async () => {
  const { window, root, cleanup } = setupDom();
  try {
    const box = window.document.createElement('div');
    const mk = (tag, text, size) => { const e = window.document.createElement(tag); e.textContent = text; e.style.fontSize = size; box.appendChild(e); };
    mk('button', 'Yield', 'calc(var(--wmap-font-size, 12px) - 1px)');
    mk('h3', 'Heading', '10px');
    mk('button', 'Fine', 'var(--wmap-font-size, 12px)');
    root.appendChild(box);
    assert.deepEqual(offenders(box).map(s => s.split(' [')[0]), ['Yield', 'Heading']);
  } finally {
    cleanup();
  }
});
