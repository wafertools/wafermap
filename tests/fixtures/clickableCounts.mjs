// Every figure the reader can click, against the dies its click opens.
//
// This drives the real views. Each Insights card is swept with the pointer and every mark that opens a drilldown menu is
// clicked; every cell of the Overview's tables is clicked; and every row of the Summary panel, its reference tables and
// the gallery's bin legend. For each, the dies that the figure stands for are worked out here from the lot, by rules
// written in this file (`oracle` below), and three things must agree: the figure shown, the dies the click opens, and
// the dies worked out here. The lot is the awkward one (fixtures/awkwardLot.mjs), as it is, with soft bins only, and
// with a page filter.
//
// A NEW CLICKABLE FIGURE GETS A CLAIM HERE. A card that opens a menu and has no entry in `CARDS` fails, and so does a
// Summary panel row of a kind that `panelClaim` does not know.
//
// The tests are run by tests/clickableCounts*.test.mjs, one file for each lot, so they run side by side.

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom } from './domHarness.mjs';

setupDom({ canvasSize: { width: 600, height: 400 } });
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 600; } });
window.HTMLElement.prototype.scrollIntoView = function () {};
// Nothing here reads a style the page works out, and jsdom's cascade is most of the time of a sweep that redraws a chart
// at every step: every computed style is empty.
const noStyle = new Proxy({}, { get: (_, p) => (p === 'getPropertyValue' ? () => '' : '') });
window.getComputedStyle = globalThis.getComputedStyle = () => noStyle;

const { analyzeWaferLot, analyzeWaferMap, binColorsForMaps } = await import('../../dist/index.js');
const { createInsightsTab } = await import('../../dist/packages/canvas-adapter/insightsTab.js');
const { createPlotStore } = await import('../../dist/packages/canvas-adapter/plotStore.js');
const { renderWaferGallery, renderWaferMap } = await import('../../dist/packages/canvas-adapter/index.js');
const { classifyDie } = await import('../../dist/packages/core/classify.js');
const { getReticleCell } = await import('../../dist/packages/core/reticle.js');
const { awkwardLot, DEFS } = await import('./awkwardLot.mjs');

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await tick(5); }
}

// ── The oracle: which dies a figure stands for, said plainly ────────────────────────────────────────────────

const num = (s) => Number(String(s).replace(/,/g, ''));
/**
 * Dies a figure may include: whole, inside the exclusion zone, and kept by the page filter. A yield and a bin count leave
 * the others out everywhere, and so does every Insights card, whose footnote says how many.
 */
const eligible = (d) => !d.partial && !d.edgeExcluded && !d.filteredOut;
const binOf = (d) => d.hbin ?? d.sbin;
/** Eligible and binned: the dies a yield is out of. */
const judged = (d) => eligible(d) && binOf(d) !== undefined;
const passes = (d, it) => it.passBins.includes(binOf(d));
const value = (d, tn) => { const v = d.testValues?.[tn]; return typeof v === 'number' && Number.isFinite(v) ? v : undefined; };
const defNamed = (name) => DEFS.find(d => d.name === name) ?? assert.fail(`no test named ${name}`);
const outside = (d, def) => {
  const v = value(d, def.testNumber);
  return v !== undefined && ((def.limitLow !== undefined && v < def.limitLow) || (def.limitHigh !== undefined && v > def.limitHigh));
};
const failsTest = (d, def) => (def.testType === 'F' ? d.testPass?.[def.testNumber] === false : outside(d, def));
/** Whether a die has a verdict for a test: its recorded one, or a reading to hold against the limits. */
const hasVerdict = (d, def) => (def.testType === 'F' ? d.testPass?.[def.testNumber] !== undefined : value(d, def.testNumber) !== undefined);
const count = (items, pick) => items.reduce((n, it) => n + it.dies.filter(d => pick(d, it)).length, 0);

/**
 * Whether a die lies in the region a mark names: "Ring 2" or "Ring 4 (edge)", "NE", "Reticle cell (0, 2)". Where a die
 * lies is the library's geometry; which of the dies there a figure counts is this file's business.
 */
function lies(d, it, region) {
  const ring = /^Ring (\d+)/.exec(region);
  if (ring) return classifyDie(d, it.wafer, { ringCount: 4 }).ring === Number(ring[1]);
  const cell = /^Reticle cell \((\d+), (\d+)\)/.exec(region);
  if (cell) { const at = getReticleCell(d, it.wafer.reticle); return at.column === Number(cell[1]) && at.row === Number(cell[2]); }
  assert.match(region, /^(NE|NW|SW|SE)$/, 'a region this file knows');
  return classifyDie(d, it.wafer, { ringCount: 4 }).quadrant === region;
}
const regionCount = (items, region, pick) => count(items, (d, it) => lies(d, it, region) && pick(d, it));

// ── The lots ────────────────────────────────────────────────────────────────────────────────────────────────

/** Insights is given what the page filter keeps, so the filtered lot drops the dies the maps would dim. */
const kept = (items) => items.map(it => ({ ...it, dies: it.dies.filter(d => !d.filteredOut) }));
const LOTS = [
  { name: 'hard and soft bins', build: () => awkwardLot() },
  { name: 'soft bins only', build: () => awkwardLot({ bins: 'soft' }) },
  { name: 'with a page filter', build: () => kept(awkwardLot({ filtered: true })) },
  { name: 'grouped by split', build: () => awkwardLot(), groupBy: 'Split' },
];
/** The wafers a column of a card stands for: the wafer of that name, or every wafer of that split. */
const among = (items, column) => items.filter(it => it.label === column || it.wafer.metadata.split === column);

export function lotHasTheCases() { test('the lot has the cases a counting rule can miss', () => {
  const lot = awkwardLot({ filtered: true });
  const dies = lot.flatMap(it => it.dies);
  const has = (what, pick) => assert.ok(dies.some(pick), what);
  has('binned dies in the exclusion zone', d => d.edgeExcluded && binOf(d) !== undefined);
  has('partial dies', d => d.partial);
  has('filtered-out dies', d => d.filteredOut);
  has('eligible dies with no bin', d => eligible(d) && binOf(d) === undefined);
  has('eligible dies with no reading', d => eligible(d) && value(d, 1) === undefined);
  has('re-probed dies', d => d.retestCount > 1);
  has('functional failures', d => d.testPass?.[3] === false);
  assert.ok(new Set(lot.map(it => it.passBins.join())).size > 1, 'wafers with different pass bins');
  assert.ok(awkwardLot({ bins: 'soft' }).every(it => it.dies.every(d => d.hbin === undefined)), 'a lot with soft bins only');
}); }

// ── Insights ────────────────────────────────────────────────────────────────────────────────────────────────

const menuEl = () => document.querySelector('[data-wmap-drilldown-menu]');
const closeMenus = () => document.querySelectorAll('[data-wmap-drilldown-menu]').forEach(m => m.remove());
/** What the open menu says it holds: how many dies, and its whole title. */
function menuHolds() {
  const label = menuEl()?.getAttribute('aria-label');
  if (!label) return undefined;
  const m = /of ([\d,]+) dies?\b/.exec(label) ?? assert.fail(`a menu title with no die count: ${label}`);
  return { n: num(m[1]), title: label };
}

/**
 * Sweeps a canvas, `step` pixels apart, and clicks each mark the first time its tooltip shows: `{ parts, text, held }`
 * for each. Every move redraws a chart, so the step is as wide as still lands on every mark.
 */
function sweep(card, canvas, step) {
  const hits = new Map();
  let tipEl;
  const showing = (d) => d.style.display === 'block' && d.style.position && /<(strong|br|em)/.test(d.innerHTML);
  for (let y = 4; y < 400; y += step) {
    for (let x = 4; x < 600; x += step) {
      canvas.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
      if (tipEl && !showing(tipEl)) { if (tipEl.style.display !== 'block') continue; tipEl = undefined; }
      tipEl ??= [...card.querySelectorAll('div')].find(showing);
      if (!tipEl || hits.has(tipEl.innerHTML)) continue;
      const parts = tipEl.innerHTML.split(/<[^>]+>/).map(s => s.trim()).filter(Boolean);
      closeMenus();
      canvas.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
      hits.set(tipEl.innerHTML, { parts, text: parts.join(' | '), held: menuHolds() });
    }
  }
  closeMenus();
  return [...hits.values()];
}

/** A tooltip figure matched by `re`, as a number. */
const said = (hit, re) => num((re.exec(hit.text) ?? assert.fail(`the tooltip "${hit.text}" has no ${re}`))[1]);
/** Three figures that must be one: shown, opened and worked out here. */
function agree(wrong, where, { shown, held, expected }) {
  if (held !== expected || (shown !== undefined && shown !== expected)) {
    wrong.push(`${where}: shows ${shown ?? '—'}, opens ${held ?? 'nothing'}, the lot holds ${expected}`);
  }
}
/** A percentage shown to one decimal place against the two counts behind it. */
function agreeRate(wrong, where, shownText, part, whole) {
  const shown = num(shownText.replace('%', ''));
  if (Math.abs(shown - 100 * part / whole) > 0.051) wrong.push(`${where}: shows ${shownText}, ${part} of ${whole} is ${(100 * part / whole).toFixed(2)}%`);
}

/** A yield heatmap of regions by wafer: each cell is the judged dies of one region on one wafer. */
const regionCell = (hit, items) => {
  const [region, wafer] = hit.parts[0].split(' · ');
  return { shown: said(hit, /([\d,]+) dies/), expected: regionCount(among(items, wafer), region, judged) };
};
/** A diagram of regions over the lot: "p of n dies". */
const regionOverLot = (hit, items) => {
  const region = hit.parts[0];
  const passing = said(hit, /\(([\d,]+) of/), expected = regionCount(items, region, judged);
  const pass = regionCount(items, region, (d, it) => judged(d) && passes(d, it));
  assert.equal(passing, pass, `${region}: the passing dies the diagram states`);
  return { shown: said(hit, /of ([\d,]+) dies/), expected };
};
// A bar of a bin, or of a bin in one split ("Bin 3 · A"), or, in the bin mix, of a split's bin ("A · Bin 3"). The mix has
// a part for a split's dies with no bin ("A · (none)").
const bar = (field) => (hit, items) => {
  const names = hit.parts[0].split(' · ');
  const none = names.includes('(none)');
  const bin = names.find(n => n.startsWith('Bin ') || n === '(none)') ?? assert.fail(`a bin mark said as "${hit.text}"`);
  const group = names.find(n => n !== bin);
  const pick = none ? d => eligible(d) && d[field] === undefined : d => judged(d) && d[field] === num(bin.replace('Bin ', ''));
  assert.doesNotMatch(hit.held.title, /undefined/, 'a menu title');
  return { shown: said(hit, /([\d,]+) dies/), expected: count(group ? among(items, group) : items, pick) };
};
// A bar of the card, or a cell of its grid: both open the dies that fail the test.
const passRate = (kind) => (hit, all) => {
  const [name, group] = hit.parts[0].split(' · ');
  const def = defNamed(name), items = group ? among(all, group) : all;
  const fails = (d) => eligible(d) && (kind === 'spec' ? outside(d, def) : d.testPass?.[def.testNumber] === false);
  const expected = count(items, fails);
  if (!hit.text.includes('Mean Pass rate')) return { shown: said(hit, /([\d,]+) fail\b/), expected };
  // A cell states the dies judged and the share of them that pass.
  const judgedDies = count(items, d => eligible(d) && hasVerdict(d, def));
  assert.equal(said(hit, /([\d,]+) dies/), judgedDies, `${hit.parts[0]}: the dies judged`);
  assert.ok(Math.abs(said(hit, /: ([\d.]+)%/) - 100 * (judgedDies - expected) / judgedDies) < 0.06, `${hit.parts[0]}: the pass rate`);
  return { expected };
};

/**
 * The cards whose marks open dies: for a mark, the figure its tooltip shows (where it is a count) and the dies of the
 * lot it stands for.
 */
const reprobed = (hit, items) => {
  const [region, column] = hit.parts[0].split(' · ');
  const expected = regionCount(among(items, column), region, eligible);
  const again = regionCount(among(items, column), region, d => eligible(d) && d.retestCount > 1);
  const share = said(hit, /: ([\d.]+)%/);
  assert.ok(Math.abs(share - 100 * again / expected) < 0.06, `${region} on ${column}: ${share}% is ${again} of ${expected}`);
  assert.doesNotMatch(hit.held?.title ?? '', /re-probed/i, 'the menu holds every die of the ring, so it is not titled as the re-probed ones');
  return { shown: said(hit, /([\d,]+) dies/), expected };
};
const CARDS = {
  'Hard bin pareto': bar('hbin'),
  'Soft bin pareto': bar('sbin'),
  'Hard bin mix by split': bar('hbin'),
  'Parametric pass rate · test limits': passRate('spec'),
  'Functional test pass rate': passRate('functional'),
  'Yield by site': (hit, items) => {
    const site = num(hit.parts[0].replace('Site ', ''));
    const at = (d) => judged(d) && d.siteNum === site;
    assert.equal(said(hit, /([\d,]+) pass\b/), count(items, (d, it) => at(d) && passes(d, it)), `site ${site}: the passing dies`);
    return { shown: said(hit, /n = ([\d,]+)/), expected: count(items, at) };
  },
  'Ring yield by wafer': regionCell,
  'Quadrant yield by wafer': regionCell,
  'Ring yield': regionOverLot,
  'Quadrant yield': regionOverLot,
  'Reticle cell yield': regionOverLot,
  // A cell is a share of its ring's dies on its wafer, binned or not: a re-probe is about the die, not its yield.
  'Re-probed dies by ring and wafer': reprobed,
  'Ring yield by split': regionCell,
  'Quadrant yield by split': regionCell,
  'Re-probed dies by ring and split': reprobed,
  // A bar's range is said in rounded figures, so its dies are checked all together: every die with a value, once. Split
  // into groups, the tooltip counts each, and they add up to what opens.
  'Value histogram': (hit, items) => {
    const shown = [...hit.text.matchAll(/([\d,]+) dies?\b/g)].reduce((n, m) => n + num(m[1]), 0);
    return { shown, expected: shown, bucket: true, total: count(items, d => eligible(d) && value(d, 1) !== undefined) };
  },
  'Tests by wafer (z-scores)': (hit, items) => {
    const [test, wafer] = hit.parts[0].split(' · ');
    return { expected: count(items.filter(it => it.label === wafer), d => eligible(d) && value(d, defNamed(test).testNumber) !== undefined) };
  },
};

/**
 * The cards that must open dies in a view, with the number of marks where the lot fixes it, so a sweep that steps over
 * one fails.
 */
function expectedMarks(soft, groupBy) {
  const columns = groupBy ? 3 : 6, by = groupBy ? 'split' : 'wafer';
  return {
    // Bins 1 to 4; grouped, each bin once per split, as shares, again as counts, and again as each split's mix.
    [soft ? 'Soft bin pareto' : 'Hard bin pareto']: groupBy ? 24 : 4,
    ...(groupBy ? { 'Hard bin mix by split': undefined } : {}),
    [`Ring yield by ${by}`]: 4 * columns, [`Quadrant yield by ${by}`]: 4 * columns, [`Re-probed dies by ring and ${by}`]: 4 * columns,
    'Ring yield': 4, 'Quadrant yield': 4, 'Reticle cell yield': 9, 'Yield by site': 4, 'Tests by wafer (z-scores)': 12,
    // Grouped, as bars and again as a grid.
    'Parametric pass rate · test limits': groupBy ? 12 : 2, 'Functional test pass rate': groupBy ? 3 : 1, 'Value histogram': undefined,
  };
}

function mountInsights(items, view, groupBy) {
  const lot = analyzeWaferLot(items, { computePerTestStats: true });
  items.forEach((it, i) => { it.statsSummary = lot.perWafer[i].summary; });
  const root = document.getElementById('root');
  root.innerHTML = '';
  const tab = createInsightsTab({
    getRingCount: () => 4, getItems: () => items, getLotStats: () => lot, getBinColors: () => binColorsForMaps(items),
    defaultView: view, plotStore: createPlotStore([], undefined, 0), openWafer: () => {},
  });
  root.appendChild(tab.el);
  tab.el.style.display = 'flex';
  tab.render();
  if (groupBy) {
    tab.el.querySelector('[data-wmap-select="group-by"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    [...document.querySelectorAll('[role="option"]')].find(r => r.textContent.startsWith(groupBy)).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  }
  return tab;
}
const cardsOf = (tab) => [...tab.el.querySelectorAll('[data-wmap-chart-card]')].filter(c => c.dataset.wmapChartTitle);
const check = (radio) => { radio.checked = true; radio.dispatchEvent(new window.Event('change', { bubbles: true })); };

/** The Insights tests of one of `LOTS`, by its name. */
export function insightsCounts(name) {
  const lotCase = LOTS.find(l => l.name === name) ?? assert.fail(`no lot "${name}"`);
  test(`Insights, ${lotCase.name}: every mark that opens dies opens the ones its figure counts`, async () => {
    const items = lotCase.build();
    const soft = items[0].dies.every(d => d.hbin === undefined);
    const wrong = [], seen = new Map();
    for (const view of ['overview', 'distributions', 'correlation']) {
      const tab = mountInsights(items, view, lotCase.groupBy);
      await until(() => cardsOf(tab).some(c => c.querySelector('canvas')), `the ${view} cards`);
      await tick(50);
      const sweepCard = (card) => {
        const title = card.dataset.wmapChartTitle;
        const claim = CARDS[title];
        // A card with no claim is only asked whether it opens dies at all, so it is swept coarsely.
        const hits = [...card.querySelectorAll('canvas')].flatMap(canvas => sweep(card, canvas, claim ? 11 : 31)).filter(h => h.held);
        if (!hits.length) return;
        if (!claim) { wrong.push(`"${title}" opens dies (${hits[0].held.title}) and has no claim in CARDS`); return; }
        let total = 0, bucketTotal;
        for (const hit of hits) {
          const c = claim(hit, items);
          agree(wrong, `${title} · ${hit.parts[0]}`, { shown: c.shown, held: hit.held.n, expected: c.expected });
          if (c.bucket) { total += hit.held.n; bucketTotal = c.total; }
        }
        if (bucketTotal !== undefined && total !== bucketTotal) wrong.push(`${title}: its bars open ${total} dies in all, ${bucketTotal} have a value`);
        seen.set(title, (seen.get(title) ?? 0) + hits.length);
      };
      for (const card of cardsOf(tab)) sweepCard(card);
      // The same card redrawn for another of its choices. Grouped, the pass rate has a grid and the pareto counts and a
      // mix; the soft bins and the functional tests are choices either way.
      const redraws = lotCase.groupBy ? [
        ['Parametric pass rate · test limits', 'grid', 'Parametric pass rate · test limits'],
        ['Parametric pass rate · test limits', 'functional', 'Functional test pass rate'],
        ['Hard bin pareto', 'count', 'Hard bin pareto'],
        ['Hard bin pareto', 'mix', 'Hard bin mix by split'],
      ] : [
        ['Hard bin pareto', 'sbin', 'Soft bin pareto'],
        ['Parametric pass rate · test limits', 'functional', 'Functional test pass rate'],
      ];
      for (const [title, choice, redrawn] of redraws) {
        const radio = [...(cardsOf(tab).find(c => c.dataset.wmapChartTitle === title)?.querySelectorAll('input[type="radio"]') ?? [])].find(r => r.value === choice);
        if (!radio) continue;
        check(radio);
        await tick(50);
        sweepCard(await until(() => cardsOf(tab).find(c => c.dataset.wmapChartTitle === redrawn), redrawn));
      }
      tab.destroy?.();
    }
    for (const [title, marks] of Object.entries(expectedMarks(soft, lotCase.groupBy))) {
      assert.ok(seen.get(title), `"${title}" opened no dies; cards that did: ${[...seen.keys()].join(' | ')}`);
      if (marks !== undefined && !(title === 'Soft bin pareto' && !soft)) assert.equal(seen.get(title), marks, `marks clicked on "${title}"`);
    }
    assert.deepEqual(wrong, [], `${wrong.length} figures that are not the dies their click opens:\n${wrong.slice(0, 20).join('\n')}`);
  });

  // The Overview's tables count the lot as a whole, grouped or not.
  if (!lotCase.groupBy) test(`Insights, ${lotCase.name}: every table cell opens the dies its figure counts`, async () => {
    const items = lotCase.build();
    const soft = items[0].dies.every(d => d.hbin === undefined);
    const field = soft ? 'sbin' : 'hbin';
    const tab = mountInsights(items, 'overview');
    const table = async (title) => {
      const card = await until(() => cardsOf(tab).find(c => c.dataset.wmapChartTitle === title), title);
      const rows = [...card.querySelectorAll('tr')].map(tr => [...tr.children]);
      return { head: rows[0].map(c => c.textContent), body: rows.slice(1) };
    };
    const clicked = (cell) => {
      closeMenus();
      cell.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
      const held = menuHolds();
      closeMenus();
      return held?.n;
    };
    const wrong = [];
    let checked = 0;

    const behind = await table('Tests behind each bin');
    for (const row of behind.body) {
      const def = defNamed(row[0].textContent);
      behind.head.slice(1).forEach((head, k) => {
        const cell = row[k + 1];
        const bin = head === 'Dies' ? undefined : num(/(\d+)$/.exec(head)[1]);
        const expected = count(items, (d, it) => judged(d) && !passes(d, it) && (bin === undefined || d[field] === bin) && failsTest(d, def));
        const text = cell.textContent.trim();
        if (text === '·') { assert.equal(expected, 0, `${def.name} bin ${bin} shows none`); return; }
        checked++;
        agree(wrong, `Tests behind each bin · ${def.name} · ${head}`, { shown: num(text), held: clicked(cell), expected });
      });
    }

    const limits = await table('Parametric tests outside limits');
    for (const row of limits.body) {
      const def = defNamed(row[0].textContent);
      const low = count(items, d => eligible(d) && outside(d, def) && value(d, def.testNumber) < def.limitLow);
      const expected = count(items, d => eligible(d) && outside(d, def));
      assert.equal(row[3].textContent, `${low} / ${expected - low}`, `${def.name}: below and above`);
      checked++;
      agree(wrong, `Tests outside limits · ${def.name}`, { shown: num(row[2].textContent), held: clicked(row[2]), expected });
    }

    const sites = await table('Test fail rate by site');
    sites.head.slice(1).forEach((head, k) => {
      const site = num(head.replace('Site ', ''));
      const at = (d) => judged(d) && d.siteNum === site;
      const whole = count(items, at);
      const [yieldRow, ...testRows] = sites.body;
      checked++;
      agree(wrong, `Fail rate by site · yield · ${head}`, { held: clicked(yieldRow[k + 1]), expected: whole });
      agreeRate(wrong, `Yield at ${head}`, yieldRow[k + 1].textContent, count(items, (d, it) => at(d) && passes(d, it)), whole);
      for (const row of testRows) {
        const def = defNamed(row[0].textContent);
        const part = count(items, d => at(d) && failsTest(d, def));
        if (!part) continue;
        checked++;
        agree(wrong, `Fail rate by site · ${def.name} · ${head}`, { held: clicked(row[k + 1]), expected: part });
        agreeRate(wrong, `${def.name} at ${head}`, row[k + 1].textContent, part, whole);
      }
    });
    tab.destroy?.();
    assert.ok(checked > 15, `checked ${checked} cells`);
    assert.deepEqual(wrong, [], `${wrong.length} cells that are not the dies their click opens:\n${wrong.join('\n')}`);
  });
}

// ── The Summary panel and the bin legend ────────────────────────────────────────────────────────────────────

/**
 * What a Summary panel row stands for, by its key: the dies a click shows, and a check of the figures printed on it.
 * `items` is the wafer or lot the panel describes.
 */
function panelClaim(key, cells, items) {
  const [kind, a, b] = key.split(':');
  if (kind === 'bin') {
    const field = a === 'hard' ? 'hbin' : 'sbin';
    const pick = (d) => eligible(d) && d[field] === num(b);
    const expected = count(items, pick);
    return { pick, shown: cells.find(c => c === expected.toLocaleString('en-GB')) !== undefined ? expected : NaN };
  }
  if (kind === 'test') {
    const def = DEFS.find(d => d.testNumber === num(a));
    const pick = (d) => eligible(d) && failsTest(d, def);
    const expected = count(items, pick);
    return { pick, shown: cells.includes(expected.toLocaleString('en-GB')) ? expected : NaN };
  }
  // A yield: passing dies over judged dies, and the click shows the judged ones.
  if (kind === 'site') {
    const pick = (d) => judged(d) && d.siteNum === num(a);
    return { pick, rate: [count(items, (d, it) => pick(d) && passes(d, it)), count(items, pick)] };
  }
  if (kind === 'region') {
    const region = a === 'ring' ? `Ring ${b}` : b;
    const pick = (d, it) => judged(d) && lies(d, it, region);
    return { pick, rate: [count(items, (d, it) => pick(d, it) && passes(d, it)), count(items, pick)] };
  }
  return assert.fail(`a Summary panel row "${key}" has no claim in panelClaim`);
}

const PANEL_ROWS = '[data-wmap-glance], tr[data-wmap-row]';
const rowKey = (el) => el.dataset.wmapGlance ?? el.dataset.wmapRow;
/** The tables behind the panel's headings, whose rows show dies. */
const DIE_VIEWS = ['ref:bins', 'ref:tests', 'ref:functional', 'ref:failing', 'ref:regions'];

/**
 * Clicks every row of the panel and of its tables. `shownDies` reads what the click put on the map or maps; the second
 * click takes it off again. A bin row selects nothing: it filters the map, read from `options` (the controller's).
 */
async function clickPanel(panel, items, where, shownDies, options) {
  /** The dies the legend filter leaves lit. */
  const filtered = () => {
    const { plotMode, highlightBin } = options();
    const lit = [highlightBin ?? []].flat();
    const field = plotMode === 'softBin' ? 'sbin' : 'hbin';
    return count(items, d => eligible(d) && lit.includes(d[field]));
  };
  const wrong = [], kinds = new Set();
  const rows = () => [...panel().querySelectorAll(PANEL_ROWS)].filter(r => !r.closest('[style*="display: none"]'));
  const visit = async (viewName) => {
    for (const key of rows().map(rowKey)) {
      const find = () => rows().find(r => rowKey(r) === key);
      // A wafer's row opens or outlines a wafer: no die figure.
      if (key.startsWith('wafer:')) continue;
      const row = find();
      const cells = [...row.querySelectorAll('span, td, button')].map(c => c.textContent.trim());
      const claim = panelClaim(key, cells, items);
      row.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      await tick(20);
      const held = key.startsWith('bin:') ? filtered() : await shownDies();
      const expected = count(items, claim.pick);
      const name = `${where} · ${viewName} · ${key}`;
      agree(wrong, name, { shown: claim.shown, held, expected });
      if (claim.rate) {
        const pct = cells.find(c => /^[\d.]+%$/.test(c)) ?? assert.fail(`${name} shows no percentage: ${cells}`);
        agreeRate(wrong, name, pct, ...claim.rate);
      }
      kinds.add(key.split(':')[0]);
      find()?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      await tick(20);
    }
  };
  await visit('glance');
  for (const view of DIE_VIEWS) {
    const link = panel().querySelector(`[data-wmap-reference="${view}"]`);
    if (!link) continue;
    link.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(20);
    await visit(view);
    const back = [...panel().querySelectorAll('button')].find(b => /Back|Summary/.test(b.textContent) && b.offsetParent !== null);
    (panel().querySelector('[data-wmap-back]') ?? back)?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(20);
  }
  return { wrong, kinds };
}

function mountHost() {
  const root = document.getElementById('root');
  root.innerHTML = '';
  const div = document.createElement('div');
  Object.assign(div.style, { height: '900px', width: '1400px' });
  root.appendChild(div);
  return div;
}

/** The Summary panel of a map and of a gallery, and the gallery's bin legend. */
export function panelCounts() { for (const lotCase of LOTS.filter(l => l.name === 'hard and soft bins' || l.name === 'soft bins only')) {
  // W3 passes bins 1 and 2; W2 has the edge pattern.
  for (const w of [1, 2]) {
    test(`a map's Summary panel, ${lotCase.name}, W${w + 1}: every row shows the dies its figure counts`, async () => {
      const map = lotCase.build()[w];
      const div = mountHost();
      let selected = [];
      const ctrl = renderWaferMap(div, map, { statsSummary: analyzeWaferMap(map, { computePerTestStats: true }), onSelect: d => { selected = d; }, summaryPanel: { placement: 'right' } });
      const panel = () => div.querySelector('[data-wmap-results]')?.parentElement ?? div;
      await until(() => div.querySelector('[data-wmap-glance]'), 'the panel');
      const { wrong, kinds } = await clickPanel(panel, [map], map.label, async () => selected.length, () => ctrl.getOptions());
      ctrl.destroy();
      for (const k of ['bin', 'test', 'region']) assert.ok(kinds.has(k), `a ${k} row was clicked: ${[...kinds]}`);
      assert.deepEqual(wrong, [], wrong.join('\n'));
    });
  }

  test(`a gallery's Summary panel, ${lotCase.name}: every row shows the dies its figure counts`, async () => {
    const items = lotCase.build();
    const lot = analyzeWaferLot(items, { computePerTestStats: true });
    const div = mountHost();
    const ctrl = renderWaferGallery(div, items.map((it, i) => ({ ...it, statsSummary: lot.perWafer[i].summary })), { lotStatsSummary: lot, summaryPanel: { placement: 'right' } });
    const panel = () => div.querySelector('[data-wmap-results]')?.parentElement ?? div;
    await until(() => div.querySelector('[data-wmap-glance]') && div.querySelectorAll('.wmap-gallery-card canvas').length === items.length, 'the panel and cards');
    // What a right-click on a card's empty space opens: the dies selected across the cards.
    const shown = async () => {
      for (const canvas of div.querySelectorAll('.wmap-gallery-card canvas')) {
        closeMenus();
        canvas.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }));
        await until(menuEl, 'a card menu');
        const held = menuHolds();
        closeMenus();
        if (/selected on \d+ wafers/.test(held.title)) return held.n;
      }
      return undefined;
    };
    const { wrong, kinds } = await clickPanel(panel, items, 'lot', shown, () => ctrl.getOptions());

    // The bin legend above the maps: each entry's menu opens the dies its count states.
    const field = items[0].dies.every(d => d.hbin === undefined) ? 'sbin' : 'hbin';
    let entries = 0;
    for (const bin of [1, 2, 3, 4, 12, 13, 14]) {
      const label = [...div.querySelectorAll('span')].find(s => s.textContent === `Bin ${bin}` && !s.closest('[data-wmap-results]') && !s.closest('.wmap-gallery-card'));
      if (!label) continue;
      closeMenus();
      label.parentElement.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }));
      await until(menuEl, `the legend menu of bin ${bin}`);
      entries++;
      const expected = count(items, d => eligible(d) && binOf(d) === bin);
      const stated = [...label.parentElement.children].map(c => c.textContent).includes(expected.toLocaleString()) ? expected : NaN;
      agree(wrong, `legend · ${field} ${bin}`, { shown: stated, held: menuHolds().n, expected });
      closeMenus();
    }
    ctrl.destroy();
    assert.ok(entries >= 3, `legend entries clicked: ${entries}`);
    for (const k of ['bin', 'test', 'site']) assert.ok(kinds.has(k), `a ${k} row was clicked: ${[...kinds]}`);
    assert.deepEqual(wrong, [], wrong.join('\n'));
  });
} }
