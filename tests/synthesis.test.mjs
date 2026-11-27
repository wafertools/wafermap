// The results synthesis: a few sentences saying how a wafer or lot did. It reads the findings
// and recomputes nothing, ranks by dies lost, lists only what is material, and says so plainly
// when nothing is — a good lot must read as a good lot.

import test from 'node:test';
import { overBudgetResults } from './fixtures/overBudget.mjs';
import assert from 'node:assert/strict';
import { buildWaferMap, analyzeWaferMap, analyzeWaferLot } from '../dist/index.js';
import { buildSynthesis, groupColouredChart, synthesisText, synthesisRowShare } from '../dist/packages/stats/synthesis.js';
import { renderLotReportHtml, renderWaferReportHtml } from '../dist/packages/stats/renderSummaryReport.js';
import { findingAnchor } from '../dist/packages/stats/reportHtml.js';

const R = 14;
const BIN_DEFS = [{ bin: 1, name: 'Pass' }, { bin: 2, name: 'Leakage' }, { bin: 3, name: 'Speed' }];

/**
 * A deterministic wafer: a sparse, spatially structureless scatter of bin-3 fails, so it carries no
 * pattern. `region` adds a block of bin-2 fails (a quadrant or the edge ring), `extra` more
 * scattered fails to lower the whole wafer.
 */
function wafer({ region, extra = 0, tag = 0, lot = 'L1' } = {}) {
  const results = [];
  for (let x = -R; x <= R; x++) {
    for (let y = -R; y <= R; y++) {
      const r = Math.hypot(x, y);
      if (r > R) continue;
      let hbin = 1;
      if (((x + 20) * 7 + (y + 20) * 13 + tag) % 37 === 0) hbin = 3;
      else if (extra && ((x + 20) * 11 + (y + 20) * 5 + tag) % Math.round(100 / extra) === 0) hbin = 3;
      if (region === 'quadrant' && x > 0 && y > 0 && ((x * 3 + y * 5 + tag) % 10 < 5)) hbin = 2;
      if (region === 'edge' && r > R * 0.82 && ((x * 3 + y * 5 + tag) % 10 < 4)) hbin = 2;
      results.push({ x, y, hbin, sbin: hbin * 10 + ((x + y) & 1) });
    }
  }
  return buildWaferMap({
    results, waferConfig: { diameter: 300, notch: { type: 'bottom' }, metadata: { lot, wafer: `W${tag}` } },
    hbinDefs: BIN_DEFS, passBins: [1], ringCount: 4 });
}
const lot = (maps) => analyzeWaferLot(maps);
const text = (item) => item.text;

test('a clean lot says nothing stands out, and still gives the yield and what was compared', () => {
  const s = buildSynthesis(lot([1, 2, 3, 4, 5].map(tag => wafer({ tag }))), { passBins: [1] });
  assert.equal(s.items.length, 0, synthesisText(s));
  assert.match(s.nothing, /Nothing stands out/);
  assert.match(synthesisText(s), /^Yield \d+\.\d% \(5 wafers, [\d,]+ dies; pass bin 1\)/);
  assert.match(s.checked, /^Compared: .*regions/);
});

test('a quadrant signature is one item, naming the bin that accounts for it', () => {
  const s = buildSynthesis(lot([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag }))), { passBins: [1] });
  assert.equal(s.nothing, undefined);
  assert.ok(s.items.length >= 1);
  const line = text(s.items[0]);
  assert.match(line, /pass rate [\d.]+ points below the rest of the wafer on 5\/5 wafers/);
  assert.match(line, /hard bin 2 \(Leakage\)/, 'a bin is named in plain words');
  assert.ok(!/HBin|same dies/.test(line), 'no internal bin term');
  assert.ok(!/accounts for ([\d.]+) of those points/.test(line) ||
    Number(/accounts for ([\d.]+)/.exec(line)[1]) <= Number(/rate ([\d.]+) points/.exec(line)[1]), 'a bin never accounts for more than the whole');
  assert.match(line, /About [\d,]+ dies lost/);
});

test('findings standing on the same dies are one item, not one each', () => {
  const s = buildSynthesis(lot([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag }))), { passBins: [1] });
  const ids = s.items.flatMap(i => i.findingIds);
  assert.equal(new Set(ids).size, ids.length, 'no finding is claimed by two items');
  assert.equal(s.items.length, 1, synthesisText(s));
});

test('a repeated pattern leads its item, so it is said once', () => {
  const s = buildSynthesis(lot([1, 2, 3, 4, 5, 6].map(tag => wafer({ region: 'edge', tag }))), { passBins: [1] });
  assert.match(text(s.items[0]), /^Edge-ring pattern on 6\/6 wafers\. Ring 4 \(edge\)/);
});

test('items are ranked by dies lost, capped at three, and none is below the materiality floor', () => {
  const s = buildSynthesis(lot([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', extra: 6, tag }))), { passBins: [1] });
  assert.ok(s.items.length <= 3);
  const lost = s.items.map(i => i.diesLost);
  assert.deepEqual(lost, [...lost].sort((a, b) => b - a));
});

test('an outlier wafer is costed by its own dies, on the fraction scale every yield finding uses', () => {
  const maps = [1, 2, 3, 4, 5].map(tag => wafer({ tag }));
  maps.push(wafer({ extra: 30, tag: 9 }));
  const l = lot(maps);
  const out = l.findings.find(f => f.level === 'inter-wafer');
  assert.ok(out, 'fixture must produce an outlier wafer');
  assert.ok(Math.abs(out.effect.absoluteDelta) < 1, 'a yield difference is a fraction, not percentage points');
  const item = buildSynthesis(l, { passBins: [1] }).items.find(i => i.findingIds.includes(out.id));
  assert.ok(item, 'the outlier wafer is listed');
  const dies = l.perWafer[5].summary.stats.analyzedDies;
  assert.ok(Math.abs(item.diesLost - Math.abs(out.effect.absoluteDelta) * dies) < 1e-9);
  assert.ok(item.diesLost < dies, 'it cannot lose more dies than it has');
});

test('a wafer summary has a headline and the same shape', () => {
  const s = buildSynthesis(analyzeWaferMap(wafer({ region: 'quadrant', tag: 3 })), { passBins: [1] });
  assert.match(s.headline, /^Yield \d+\.\d% \(\d[\d,]* dies; pass bin 1\)\.$/);
  assert.match(s.checked, /^Compared: /);
  assert.ok(s.items.length >= 1);
});

test('every item, and every chip, targets a finding that exists', () => {
  const l = lot([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag })));
  const ids = new Set(l.findings.map(f => f.id));
  for (const item of buildSynthesis(l, { passBins: [1] }).items) {
    for (const t of [item.target, ...item.chips.map(c => c.target)]) {
      assert.equal(t.kind, 'finding');
      assert.ok(ids.has(t.id), `${t.id} is a finding`);
    }
  }
});

test('a lot of one wafer is described from that wafer, not as clean', () => {
  const m = wafer({ region: 'quadrant', tag: 3 });
  const l = lot([m]);
  assert.equal(l.findings.length, 0, 'the lot itself has nothing: a lot finding needs two wafers');
  const s = buildSynthesis(l, { passBins: [1] });
  const own = buildSynthesis(analyzeWaferMap(m), { passBins: [1] });
  assert.equal(s.nothing, undefined);
  assert.deepEqual(s.items.map(i => i.text), own.items.map(i => i.text));
});

// ── In the report ────────────────────────────────────────────────────────────

test('the lot report opens with the synthesis, and each link lands on a finding row', () => {
  const html = renderLotReportHtml([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag })));
  assert.match(html, /<section class="report-section synthesis" id="sec-\d+">\s*<h2>Worth a look<\/h2>/);
  assert.ok(html.indexOf('Worth a look') < html.indexOf('Per-wafer yield'), 'it comes before the detail');
  const order = ['Worth a look', 'Per-wafer yield', 'Ring yield', 'Findings'].map(h => html.indexOf(`<h2>${h}`));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'the panel\'s order: what is worth a look, yield, where, every finding');
  const links = [...html.matchAll(/href="#(finding-[^"]+)"/g)].map(m => m[1]);
  assert.ok(links.length > 0, 'the synthesis links to findings');
  for (const id of links) assert.ok(html.includes(`id="${id}"`), `${id} is a row on the page`);
});

test('the wafer report carries it too, and a clean wafer says nothing stands out', () => {
  const clean = wafer({ tag: 1 });
  const html = renderWaferReportHtml(clean, analyzeWaferMap(clean));
  assert.match(html, /<h2>Worth a look<\/h2>/);
  assert.match(html, /Nothing stands out/);
});

test('finding anchors are unique per id and valid in an id attribute', () => {
  const ids = ['lot-region:yield|yield|||quadrant|quadrant:NE', 'lot-repeat:yield|||edge-arc|Edge arc ~ESE|lower', 'a b', 'a_b'];
  const anchors = ids.map(findingAnchor);
  assert.equal(new Set(anchors).size, ids.length);
  for (const a of anchors) assert.match(a, /^[A-Za-z0-9_-]+$/);
});

// ── The cap, the "also" line and the impact tiers, on fabricated findings with exact figures ──

/** A lot of `waferCount` wafers of 100 analysed dies each, with lot-level region findings of given costs. */
function fakeLot(regions) {
  const waferCount = 2;
  const findings = regions.map(({ name, dies, drop, severity = 'unusual' }, i) => ({
    id: `lot-region:yield|yield|||ring|ring:${i}`, level: 'lot', severity,
    variable: { kind: 'yield', label: 'Yield' },
    comparison: { family: 'ring', left: name, right: 'Rest of map' },
    effect: { direction: 'lower', absoluteDelta: -drop },
    stats: { method: 'stouffer-z', sampleSizeLeft: waferCount, sampleSizeRight: 0 },
    summary: '', 
    // disjoint dies per region, so no two findings are one item
    highlight: { kind: 'wafer', waferIndices: [0, 1], dieKeysByWafer: {
      0: Array.from({ length: dies / 2 }, (_, k) => `r${i}:${k}`), 1: Array.from({ length: dies / 2 }, (_, k) => `s${i}:${k}`) } },
  }));
  return {
    level: 'lot', hasNotableFindings: false, findings,
    lotYieldSeries: [{ waferIndex: 0, yieldPercent: 90 }, { waferIndex: 1, yieldPercent: 90 }],
    stats: { waferCount },
    perWafer: [0, 1].map(waferIndex => ({ waferIndex, summary: { stats: { analyzedDies: 5000, totalDies: 5000, testsConsidered: [], hardBinsConsidered: [] } } })),
  };
}

test('a small edge arc on a ring\'s dies does not stand in for the ring\'s loss', () => {
  // Ring 4: hard bin 5 is 25 points higher over 1,000 dies (250 dies lost, 2.5%). An edge arc of 20 of
  // those dies, 60 points below the rest (12 dies), shares them, so the two are one item. The arc is a
  // pass-rate finding, but the ring's loss is what the item costs.
  const ringDies = Array.from({ length: 1000 }, (_, k) => `${k},0`);
  const findings = [
    { id: 'hardBin:5:ring:4', level: 'wafer', severity: 'unusual',
      variable: { kind: 'hardBin', label: 'HBin 5 (Leakage)', bin: 5 },
      comparison: { family: 'ring', left: 'Ring 4 (edge)', right: 'Rest of map' },
      effect: { direction: 'higher', absoluteDelta: 0.25 },
      stats: { method: 'two-proportion-z', pValue: 1e-9, sampleSizeLeft: 1000, sampleSizeRight: 9000 },
      summary: '', highlight: { kind: 'dies', dieKeys: ringDies } },
    { id: 'edge-arc:5,0', level: 'wafer', severity: 'notable',
      variable: { kind: 'yield', label: 'Yield' },
      comparison: { family: 'edge-arc', left: 'Edge arc ~E', right: 'Rest of wafer' },
      effect: { direction: 'lower', absoluteDelta: -0.6 },
      stats: { method: 'permutation', pValue: 0.01, sampleSizeLeft: 20, sampleSizeRight: 9980 },
      summary: '', highlight: { kind: 'dies', dieKeys: ringDies.slice(0, 20) } },
  ];
  const summary = {
    level: 'wafer', hasNotableFindings: true, findings,
    stats: { totalDies: 10000, analyzedDies: 10000, yieldPercent: 90, testsConsidered: [], hardBinsConsidered: [1, 5] },
  };
  const s = buildSynthesis(summary, { passBins: [1] });
  assert.equal(s.items.length, 1, synthesisText(s));
  assert.equal(s.items[0].target.id, 'hardBin:5:ring:4');
  assert.match(s.items[0].text, /^Ring 4 \(edge\): hard bin 5 \(Leakage\) 25\.0 points higher/);
  assert.match(s.items[0].text, /About 250 dies lost/);
});

test('items over the cap go on one "also" line, so nothing material is dropped', () => {
  // 10,000 analysed dies: each region costs drop × dies.  A 400 (4.0%), B 300 (3.0%), C 250 (2.5%), D 150 (1.5%), E 110 (1.1%), F 50 (0.5%, below the floor)
  const s = buildSynthesis(fakeLot([
    { name: 'A', dies: 1000, drop: 0.4 }, { name: 'B', dies: 1000, drop: 0.3 }, { name: 'C', dies: 1000, drop: 0.25 },
    { name: 'D', dies: 1000, drop: 0.15 }, { name: 'E', dies: 1000, drop: 0.11 }, { name: 'F', dies: 1000, drop: 0.05, severity: 'info' },
  ]));
  assert.deepEqual(s.items.map(i => i.brief.split(':')[0]), ['A', 'B', 'C']);
  assert.deepEqual(s.also.items.map(i => i.brief), ['D: pass rate, 150 dies', 'E: pass rate, 110 dies']);
  assert.deepEqual(s.also.items.map(i => synthesisRowShare(i)), ['1.5%', '1.1%']);
  assert.equal(s.also.more, 0);
  assert.ok(!synthesisText(s).includes('F:'), 'a region below the floor is not mentioned');
  assert.match(s.checked, /1 finding of low strength is not listed here/, 'the floor-and-below finding is the only one left');
});

test('every large item is listed: none is left out as "more"', () => {
  const regions = Array.from({ length: 10 }, (_, i) => ({ name: `R${i}`, dies: 1000, drop: 0.2 - i * 0.01 }));
  const s = buildSynthesis(fakeLot(regions));
  assert.equal(s.items.length, 3);
  assert.equal(s.also.items.length, 7);
  assert.equal(s.also.more, 0);
});

test('impact tiers follow the share of dies lost: under 1.5% low, 1.5–4% medium, 4% and over high', () => {
  const s = buildSynthesis(fakeLot([
    { name: 'A', dies: 1000, drop: 0.4 }, { name: 'B', dies: 1000, drop: 0.28 }, { name: 'C', dies: 1000, drop: 0.11 },
  ]));
  assert.deepEqual(s.items.map(i => i.impact), ['high', 'medium', 'low']);
});

test('impact is the cost, whatever the strength: every finding has passed its significance test, and Low strength means small, not doubtful', () => {
  const lot = fakeLot([{ name: 'A', dies: 1000, drop: 0.4 }]);
  lot.findings[0].severity = 'info';
  const [item] = buildSynthesis(lot).items;
  assert.equal(item.strength, 'low');
  assert.equal(item.impact, 'high', '4% of the dies lost is High, as the cost says');
});

test('the report lists Worth a look as the panel does: each item\'s impact as a dot and a word, then the item and its cost', () => {
  const html = renderLotReportHtml([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag })));
  assert.ok(!/class="badge/.test(html), 'no coloured badge');
  assert.ok(!/synthesis-category/.test(html), 'no categories');
  assert.match(html, /<td class="synthesis-marks"><span class="importance importance-(high|medium|low)" aria-label="Impact: (High|Medium|Low)"><i aria-hidden="true"><\/i>(High|Medium|Low)<\/span><\/td>/);
  // The Findings table keeps its strength marks.
  assert.match(html, /<span class="meter-dots" aria-hidden="true">●●●<\/span><span class="meter-word">Strength: High<\/span>/);
  assert.match(html, /<tr class="tier-(high|medium|low)"/);
  assert.ok(!/>(Info|Minor|Unusual|Notable)</.test(html), 'levels are High, Medium or Low');
});

// ── The layout around it: contents line, bars, tints ─────────────────────────

test('a report with several sections has a contents line whose links land on those sections', () => {
  const html = renderLotReportHtml([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag })));
  const nav = /<nav class="report-toc"[^>]*>(.*?)<\/nav>/s.exec(html);
  assert.ok(nav, 'a contents line');
  const targets = [...nav[1].matchAll(/href="#(sec-\d+)"/g)].map(m => m[1]);
  assert.ok(targets.length >= 4);
  for (const id of targets) assert.ok(html.includes(`<section class="report-section`) && html.includes(`id="${id}"`), `${id} is a section`);
});

test('yields are drawn with the figure beside a bar, and only a shortfall is tinted', () => {
  const html = renderLotReportHtml([1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag })));
  assert.match(html, /<td class="barcell"><span class="cellbar"><span class="cellbar-value">[\d.]+%<\/span><span class="cellbar-track" aria-hidden="true"><i style="width:[\d.]+%"><\/i><\/span><\/span><\/td>/);
  // a region well below the lot is tinted; no cell above it is
  assert.match(html, /<td class="numeric low-[123]">−[\d.]+<\/td>/);
  assert.ok(!/<td class="numeric low-[123]">\+/.test(html), 'a figure above the reference is never tinted');
});

test('a clean lot has no tinted cell at all', () => {
  const html = renderLotReportHtml([1, 2, 3, 4, 5].map(tag => wafer({ tag })));
  assert.ok(!/class="numeric low-[123]"/.test(html), 'nothing to tint on a clean lot');
});

test('two lot groups in one document never share an id', () => {
  const html = renderLotReportHtml([
    ...[1, 2, 3].map(tag => wafer({ region: 'quadrant', tag, lot: 'LA' })),
    ...[4, 5, 6].map(tag => wafer({ region: 'quadrant', tag, lot: 'LB' })),
  ]);
  assert.equal((html.match(/<main class="report">/g) ?? []).length, 2, 'the fixture really splits into two groups');
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.ok(ids.some(id => id.startsWith('finding-g1-')) && ids.some(id => id.startsWith('finding-g2-')), 'each group scopes its anchors');
  assert.equal(new Set(ids).size, ids.length, 'every id on the page is unique');
});

// ── Tests that cost dies ─────────────────────────────────────────────────────

/** `fakeLot` with per-test tallies on its lot stats, over its 10,000 analysed dies. */
const withTests = (spec = [], functional = []) => {
  const l = fakeLot([]);
  l.stats.testSpecYield = spec.map((t, i) => ({ testNumber: i + 1, passDies: t.totalDies - t.failLowDies - t.failHighDies, yieldPercent: 0, ...t }));
  l.stats.functionalYield = functional.map((t, i) => ({ testNumber: 100 + i, passDies: t.totalDies - t.failDies, passRatePercent: 0, ...t }));
  return l;
};

test('a test below its low limit is an item, said in dies and a share, and sized by the dies it accounts for', () => {
  const s = buildSynthesis(withTests([{ label: 'IP3_DBM', failLowDies: 1100, failHighDies: 0, totalDies: 10000 }]));
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].text, 'IP3_DBM is below its low limit on 1,100 of 10,000 dies (11.0%)');
  assert.equal(s.items[0].impact, 'high');
  assert.equal(s.items[0].diesLost, 1100);
});

test('a test above its high limit, or outside both, says which', () => {
  const s = buildSynthesis(withTests([
    { label: 'NF_DB', failLowDies: 0, failHighDies: 500, totalDies: 10000 },
    { label: 'VTH', failLowDies: 120, failHighDies: 180, totalDies: 10000 },
  ]));
  const lines = s.items.map(i => i.text);
  assert.deepEqual(lines, [
    'NF_DB is above its high limit on 500 of 10,000 dies (5.0%)',
    'VTH is outside its limits (120 low, 180 high) on 300 of 10,000 dies (3.0%)',
  ]);
});

test('a functional test that fails is an item', () => {
  const s = buildSynthesis(withTests([], [{ label: 'SCAN', failDies: 300, totalDies: 10000 }]));
  assert.equal(s.items[0].text, 'SCAN fails on 300 of 10,000 dies (3.0%)');
  assert.equal(s.items[0].impact, 'medium');
});

test('a test costing under a yield point is not listed, and a lot of such tests says nothing stands out', () => {
  const s = buildSynthesis(withTests([{ label: 'T', failLowDies: 60, failHighDies: 0, totalDies: 10000 }], [{ label: 'F', failDies: 90, totalDies: 10000 }]));
  assert.equal(s.items.length, 0);
  assert.match(s.nothing, /Nothing stands out/);
});

test('test items rank with region items by the dies they account for', () => {
  const l = withTests([{ label: 'T', failLowDies: 200, failHighDies: 0, totalDies: 10000 }]);
  const region = fakeLot([{ name: 'Ring 4', dies: 1000, drop: 0.3 }]);   // 300 dies
  l.findings = region.findings;
  const s = buildSynthesis(l);
  assert.deepEqual(s.items.map(i => i.diesLost), [300, 200]);
});

test('test items go on the "also" line like any other, with a short form', () => {
  const l = withTests([1, 2, 3, 4].map(i => ({ label: `T${i}`, failLowDies: 600 - i * 50, failHighDies: 0, totalDies: 10000 })));
  const s = buildSynthesis(l);
  assert.equal(s.items.length, 3);
  assert.deepEqual(s.also.items.map(i => i.brief), ['T4: 400 dies outside limits']);
});

// ── Impact is the higher of the share of dies and the share of the lot's loss ─────

test('a small area that is most of a good lot\'s loss is high impact, not low', () => {
  // 10,000 analysed dies at 98.8% yield: 120 dies fail in all. One item accounts for 114 of them (1.14% of
  // the dies, 95% of the loss).
  const l = fakeLot([{ name: 'Ring 1 (core)', dies: 1000, drop: 0.114 }]);
  for (const w of l.perWafer) w.summary.stats.yieldPercent = 98.8;
  const s = buildSynthesis(l);
  assert.equal(s.items[0].diesLost, 114);
  assert.equal(s.items[0].impact, 'high');
});

test('the same item in a lot that fails a lot is still low: it is a small part of a big loss', () => {
  const l = fakeLot([{ name: 'Ring 1 (core)', dies: 1000, drop: 0.114 }]);
  for (const w of l.perWafer) w.summary.stats.yieldPercent = 70;      // 3,000 failing dies; 114 is 3.8%
  assert.equal(buildSynthesis(l).items[0].impact, 'low');
});

test('shares of the loss: 15% is medium and 40% high, whatever the share of dies', () => {
  const l = fakeLot([{ name: 'A', dies: 1000, drop: 0.12 }, { name: 'B', dies: 1000, drop: 0.115 }]);
  for (const w of l.perWafer) w.summary.stats.yieldPercent = 94;      // 600 failing dies
  const tiers = Object.fromEntries(buildSynthesis(l).items.map(i => [i.brief.split(':')[0], i.impact]));
  // A: 120 dies = 20% of the loss, 1.2% of the dies → medium.  B: 115 = 19% → medium.
  assert.deepEqual(tiers, { A: 'medium', B: 'medium' });
});

test('a merged hard/soft twin is named by its hard bin, in both spellings of the label', () => {
  const lead = fakeLot([{ name: 'Ring 1 (core)', dies: 1000, drop: 0.3 }]);
  const bin = (bin, label, drop) => ({
    ...lead.findings[0], id: `lot-region:hardBin|hardBin|${bin}||ring|ring:0`,
    variable: { kind: 'hardBin', bin, label }, effect: { direction: 'higher', absoluteDelta: drop },
  });
  lead.findings.push(bin(2, 'HBin and SBin 2 (Leakage) (same dies)', 0.17), bin(3, 'HBin 3 (Edge Ring) and SBin 32 (Edge - Film)', 0.065));
  const line = buildSynthesis(lead, { passBins: [1] }).items[0].text;
  assert.match(line, /mostly hard bin 2 \(Leakage\) accounts for 17\.0 of those points, hard bin 3 \(Edge Ring\) for 6\.5/);
  assert.ok(!/soft bin|SBin|same dies/.test(line));
});

// ── Targets, chips and the tests that share a region's dies ───────────────────

test('a test item targets its test, so it acts like every other item', () => {
  const s = buildSynthesis(withTests([{ label: 'IP3_DBM', failLowDies: 1100, failHighDies: 0, totalDies: 10000 }]));
  assert.deepEqual(s.items[0].target, { kind: 'test', testNumber: 1 });
  assert.deepEqual(s.items[0].testNumbers, [1]);
});

test('a region item lists its fail bins as chips, a leading bin included', () => {
  const lead = fakeLot([{ name: 'Ring 1 (core)', dies: 1000, drop: 0.3 }]);
  const bin = (b, drop) => ({ ...lead.findings[0], id: `lot-region:hardBin|hardBin|${b}||ring|ring:0`,
    variable: { kind: 'hardBin', bin: b, label: `HBin ${b}` }, effect: { direction: 'higher', absoluteDelta: drop } });
  lead.findings.push(bin(2, 0.2), bin(3, 0.1));
  const item = buildSynthesis(lead, { passBins: [1] }).items[0];
  assert.equal(item.target.id, lead.findings[0].id, 'the row shows the region, whose dies it counts');
  assert.deepEqual(item.chips.map(c => [c.label, c.bin?.bin]), [['Hard bin 2', 2], ['Hard bin 3', 3]]);

  lead.findings.shift();   // no yield finding: the costliest bin leads, and is still a chip
  const byBin = buildSynthesis(lead, { passBins: [1] }).items[0];
  assert.equal(byBin.target.id, 'lot-region:hardBin|hardBin|2||ring|ring:0');
  assert.deepEqual(byBin.chips.map(c => c.bin?.bin), [2, 3]);
});

/** `fakeLot` with one region of `dies` dies on each wafer, and a test failing on `inside` of them and `outside` elsewhere. */
function regionWithTest({ inside, outside, lostShare = 1, regionDies = 1000 }) {
  const l = fakeLot([{ name: 'Ring 4 (edge)', dies: regionDies, drop: 0.3 }]);
  const keys = l.findings[0].highlight.dieKeysByWafer;
  const fail = inside + outside;
  l.stats.testSpecYield = [{ testNumber: 7, label: 'FREQ', failLowDies: fail, failHighDies: 0, totalDies: 10000, passDies: 10000 - fail, yieldPercent: 0 }];
  l.perWafer.forEach((w, i) => {
    const own = keys[i].slice(0, inside / 2);
    const elsewhere = Array.from({ length: outside / 2 }, (_, k) => `x${i}:${k}`);
    const dieKeys = [...own, ...elsewhere];
    w.summary.stats.testFailures = { 7: { dieKeys, lostDies: Math.round(dieKeys.length * lostShare) } };
  });
  return l;
}

test('a test failing mostly on a region\'s dies is said in that region\'s item, not ranked against it', () => {
  // 600 failing dies, 500 of them in a region of 1,000 (10% of the dies): 83% inside, over twice the region's share.
  const s = buildSynthesis(regionWithTest({ inside: 500, outside: 100 }));
  assert.equal(s.items.length, 1, synthesisText(s));
  assert.match(s.items[0].text, /FREQ is below its low limit on 600 dies, 500 of them in Ring 4 \(edge\)$/);
  assert.deepEqual(s.items[0].chips.map(c => c.target), [{ kind: 'test', testNumber: 7 }]);
  assert.deepEqual(s.items[0].testNumbers, [7]);
});

test('a test failing evenly is not claimed by a region it merely overlaps', () => {
  // 600 failing dies, 60% in a region holding half the dies: not twice its share, so it stands alone.
  const s = buildSynthesis(regionWithTest({ inside: 360, outside: 240, regionDies: 5000 }));
  assert.ok(s.items.some(i => i.target.kind === 'test'), synthesisText(s));
});

test('a test is costed by the dies it fails that also fail yield', () => {
  const l = regionWithTest({ inside: 0, outside: 600, lostShare: 0.25 });
  const s = buildSynthesis(l);
  const t = [...s.items, ...(s.also?.items ?? [])].find(i => i.target.kind === 'test');
  assert.equal(t.diesLost, 150);
  assert.match(t.text, /on 600 of 10,000 dies \(6\.0%\); 450 of them are binned as passing, so about 150 dies lost$/);
  assert.equal(s.items[0].target.kind, 'finding', 'the region (300 dies lost) now leads');
  assert.equal(t.brief, 'FREQ: outside limits, 150 dies lost');
});

test('dies outside a test\'s limits but binned as passing are a signal, naming only those dies', () => {
  const l = regionWithTest({ inside: 0, outside: 600, lostShare: 0 });
  l.stats.testSpecYield[0].failHighDies = 0;
  const s = buildSynthesis(l);
  const all = [...s.items, ...(s.also?.items ?? [])];
  assert.ok(!all.some(i => i.kind === 'loss' && i.target.kind === 'test'), 'it costs no yield, so it is not a loss');
  const signal = all.find(i => i.target.kind === 'test');
  assert.deepEqual([signal.kind, signal.text, signal.target], ['signal', 'FREQ is below its low limit on 600 dies binned as passing', { kind: 'test', testNumber: 7 }]);
  assert.equal(signal.diesLost, 0);
  assert.equal(signal.affected, 600, 'ranked by the dies the limits and the binning disagree about');
});

test('"also seen as" counts a long family instead of naming each', () => {
  const l = fakeLot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.3 }]);
  const keys = l.findings[0].highlight.dieKeysByWafer;
  for (let i = 0; i < 4; i++) {
    l.findings.push({ ...l.findings[0], id: `arc${i}`, comparison: { family: 'edge-arc', left: `Edge arc ~${'NESW'[i]}`, right: 'Rest' },
      effect: { direction: 'lower', absoluteDelta: -0.2 }, highlight: { kind: 'wafer', waferIndices: [0, 1], dieKeysByWafer: { 0: keys[0].slice(0, 100), 1: keys[1].slice(0, 100) } } });
  }
  assert.match(buildSynthesis(l).items[0].text, /\(also seen as 4 edge arcs\)$/);
});

test('in the report a test\'s dies outside its limits are in its test section, not in Worth a look', () => {
  const results = [];
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) {
    if (Math.hypot(x, y) > R) continue;
    const low = ((x + 20) * 7 + (y + 20) * 3) % 9 === 0;
    results.push({ x, y, hbin: low ? 2 : 1, testValues: { 5: low ? 0.5 : 1.5 } });
  }
  const m = buildWaferMap({ results, waferConfig: { diameter: 300, notch: { type: 'bottom' } }, hbinDefs: BIN_DEFS, passBins: [1], ringCount: 4,
    testDefs: [{ testNumber: 5, name: 'GAIN', limitLow: 1 }] });
  const html = renderWaferReportHtml(m, analyzeWaferMap(m));
  assert.doesNotMatch(html.slice(html.indexOf('<h2>Worth a look'), html.indexOf('<h2>', html.indexOf('<h2>Worth a look') + 4)), /GAIN: \d+ dies outside limits/, 'a routine count is not an item');
  assert.match(html, /<section class="report-section" id="report-tests-">\s*<h2>Test values<\/h2>/);
});

// ── Soft bins only, and several pass bins ────────────────────────────────────

/** `fakeLot` judged by soft bins: no hard bin on any wafer, a region whose pass soft bin fell and two fail soft bins rose. */
function softOnlyLot(passBinsDrop = 0.12) {
  const l = fakeLot([]);
  const highlight = { kind: 'wafer', waferIndices: [0, 1], dieKeysByWafer: {
    0: Array.from({ length: 500 }, (_, k) => `r:${k}`), 1: Array.from({ length: 500 }, (_, k) => `s:${k}`) } };
  const bin = (b, direction, delta) => ({
    id: `lot-region:softBin|softBin|${b}||ring|ring:4`, level: 'lot', severity: 'info',
    variable: { kind: 'softBin', bin: b, label: `SBin ${b}` },
    comparison: { family: 'ring', left: 'Ring 4 (edge)', right: 'Rest of map' },
    effect: { direction, absoluteDelta: delta }, stats: { method: 'stouffer-z', sampleSizeLeft: 2, sampleSizeRight: 0 },
    summary: '', highlight,
  });
  l.findings = [bin(1, 'lower', -passBinsDrop), bin(10, 'higher', 0.03), bin(20, 'higher', 0.03), bin(12, 'higher', 0.03)];
  return l;
}

test('with soft bins only, the pass bin that fell is the region\'s pass rate, not one fail bin', () => {
  // 1,000 dies in the ring of 10,000: the pass rate is 12 points down (120 dies, over the floor), each fail bin
  // only 3 (30 dies, under it alone).
  const s = buildSynthesis(softOnlyLot(), { passBins: [1] });
  assert.equal(s.items.length, 1, synthesisText(s));
  assert.equal(s.items[0].diesLost, 120);
  assert.match(s.items[0].text, /^Ring 4 \(edge\): pass rate 12\.0 points below the rest of the wafer on 2\/2 wafers; soft bin \d+ accounts for 3\.0/);
  assert.ok(s.items[0].chips.every(c => c.bin?.bin !== 1), 'the pass bin is the row, not a failing-bin chip');
});

test('with several pass bins, one of them falling is not the whole pass rate', () => {
  const s = buildSynthesis(softOnlyLot(), { passBins: [1, 2] });
  assert.ok(s.items.every(i => i.diesLost < 120), synthesisText(s));
});

test('when nothing costs a yield point but a finding is strong, it is a small item and the sentence does not say nothing stands out', () => {
  const l = fakeLot([{ name: 'A', dies: 1000, drop: 0.05 }]);
  l.findings[0].severity = 'unusual';
  const s = buildSynthesis(l);
  assert.equal(s.items.length, 0);
  assert.equal(s.small?.length, 1, 'the strong finding is listed, not hidden');
  assert.equal(s.small[0].strength, 'high');
  assert.deepEqual(s.small[0].evidenceIds, [l.findings[0].id]);
  assert.doesNotMatch(s.nothing, /Nothing stands out/);
  assert.match(s.nothing, /^No region, fail bin or wafer costs as much as 1\.0 yield points\. 1 smaller item is listed below\.$/);
});

test('over the test-value budget, "Compared" says the tests were checked against their limits only', () => {
  const map = buildWaferMap({ results: overBudgetResults(260), passBins: [1], ringCount: 4 });
  const skipped = buildSynthesis(analyzeWaferMap(map), { passBins: [1] });
  assert.match(skipped.checked, /260 tests \(against their limits only\)/);
  const ran = buildSynthesis(analyzeWaferMap(map, { testNumbers: [1000, 1001] }), { passBins: [1] });
  assert.doesNotMatch(ran.checked, /limits only/);
  // Off: not even the limits were checked, so no tests are claimed.
  const off = buildSynthesis(analyzeWaferMap(map, { enableTestValueAnalysis: false }), { passBins: [1] });
  assert.doesNotMatch(off.checked, /tests/);
});

test('every report keeps its in-page links inside the report, live or not', () => {
  // Shown in an <iframe srcdoc>, a document's base URL is the host page's, so a bare
  // href="#sec-3" loads the host app into the frame. The report scrolls to its own targets.
  const maps = [1, 2, 3, 4, 5].map(tag => wafer({ region: 'quadrant', tag }));
  for (const html of [renderLotReportHtml(maps), renderWaferReportHtml(maps[0], analyzeWaferMap(maps[0])), renderLotReportHtml(maps, undefined, { live: true })]) {
    assert.match(html, /a\[href\^="#"\]/);
    assert.match(html, /report-back/);
  }
});

test('a jump inside an embedded report can be undone with Back or Alt+Left', async () => {
  const { JSDOM } = await import('jsdom');
  const m = wafer({ region: 'quadrant', tag: 1 });
  const html = renderWaferReportHtml(m, analyzeWaferMap(m));
  let scrollY = 0;
  const dom = new JSDOM(html, {
    url: 'about:srcdoc',
    runScripts: 'dangerously',
    beforeParse(window) {
      Object.defineProperty(window, 'scrollY', { get: () => scrollY });
      window.scrollTo = (_x, y) => { scrollY = y; };
      window.Element.prototype.scrollIntoView = function () { scrollY = 900; };
    },
  });
  const { document } = dom.window;
  const back = document.querySelector('.report-back');
  const link = document.querySelector('a[href^="#"]');
  assert.ok(back && link);
  assert.equal(back.hidden, true, 'no Back before a jump');

  scrollY = 120;
  link.click();
  assert.equal(scrollY, 900);
  assert.equal(dom.window.location.href, 'about:srcdoc', 'the frame stays on the report');
  assert.equal(back.hidden, false);
  assert.ok(document.querySelector('.report-jumped'), 'the target is marked');

  back.click();
  assert.equal(scrollY, 120, 'Back returns to where the reader was');
  assert.equal(back.hidden, true);
  assert.equal(document.activeElement, link, 'focus returns to the link');

  link.click();
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }));
  assert.equal(scrollY, 120, 'Alt+Left does the same');
  dom.window.close();
});

test('a bar of wafers takes the group colours, with the wafers under their group, only when Group by is on', () => {
  const bars = { chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { passRate: 7 }, color: { none: true } }, valueLabels: true };
  const grouped = groupColouredChart(bars, true);
  assert.deepEqual(grouped.fields.x, [{ slot: 'groupBy' }, { builtin: 'wafer' }], 'wafers on a second level, under their group');
  assert.deepEqual(grouped.fields.color, { follow: 'groupBy' }, 'coloured by the group');
  assert.equal(grouped.valueLabels, true, 'the rest of the chart is as specified');
  assert.equal(groupColouredChart(bars, false), bars, 'no grouping: as specified');
  // Only a bar of wafers with no colour of its own.
  const histogram = { chart: 'histogram', fields: { y: { test: 1 }, color: { none: true } } };
  assert.equal(groupColouredChart(histogram, true), histogram);
  const byRing = { chart: 'bar', fields: { x: { builtin: 'ring' }, y: { passRate: 7 }, color: { none: true } } };
  assert.equal(groupColouredChart(byRing, true), byRing);
  const coloured = { chart: 'bar', fields: { x: { builtin: 'wafer' }, y: { passRate: 7 }, color: { builtin: 'hbin' } } };
  assert.equal(groupColouredChart(coloured, true), coloured, 'a colour the item chose is kept');
});

test('a failing test\'s item charts its pass rate by wafer across a lot, however it is judged', () => {
  const l = regionWithTest({ inside: 0, outside: 600, lostShare: 1 });
  const lot = { ...l, stats: { ...l.stats, testSpecYield: [], functionalYield: [{ testNumber: 9, label: 'SCAN', failDies: 600, totalDies: l.stats.testSpecYield[0].totalDies }] } };
  const it = [...buildSynthesis(lot).items, ...(buildSynthesis(lot).also?.items ?? [])].find(i => i.target.kind === 'test');
  assert.ok(it, 'the failing pass/fail test is an item');
  assert.equal(it.chart.chart, 'bar');
  assert.deepEqual(it.chart.fields.y, { passRate: 9 });
  assert.equal(it.chart.valueLabels, true, 'each bar says its rate');
  assert.deepEqual(it.chart.axes.y.references, [{ stat: 'median' }], 'against the median of the bars');
  const measured = [...buildSynthesis(l).items, ...(buildSynthesis(l).also?.items ?? [])].find(i => i.target.kind === 'test');
  assert.deepEqual([measured.chart.chart, measured.chart.fields.x, measured.chart.fields.y], ['bar', { builtin: 'wafer' }, { passRate: 7 }], 'which wafers it fails on, which a limits histogram cannot say');
});

test('a region\'s loss across a lot charts its yield wafer by wafer, as a grid of region by wafer', () => {
  const l = regionWithTest({ inside: 0, outside: 600, lostShare: 1 });
  const region = buildSynthesis(l).items.find(i => i.kind === 'loss' && i.target.kind === 'finding' && i.chart.fields.y?.builtin === 'yield');
  assert.ok(region, 'a region item charted as yield');
  assert.equal(region.chart.chart, 'heatmap');
  assert.deepEqual([region.chart.fields.x, region.chart.fields.rows], [{ builtin: 'wafer' }, { builtin: 'ring' }]);
});

// ── Group shifts: a wafer field whose groups differ in tests ──────────────────────

function splitLot({ shift = 1.5, split = ['A', 'A', 'A', 'B', 'B', 'B'], more = 0 } = {}) {
  // Vth: within-wafer σ 0.01 V, wafer means 0.50 V (± a little) on split A and 0.50 + shift × 0.01 V on split B.
  // Idd: the same on both splits. `more` adds tests 3, 4, … that also move on split B, each a little less than the last.
  const wobble = [0.0004, -0.0003, 0.0001, -0.0002, 0.0003, -0.0001];
  const perWafer = split.map((g, i) => ({
    waferIndex: i,
    summary: {
      level: 'wafer', hasNotableFindings: false, findings: [],
      wafer: { lot: 'L1', waferId: `W${i + 1}`, split: g },
      stats: {
        totalDies: 1000, analyzedDies: 1000, yieldPercent: 95, testsConsidered: [1, 2, ...Array.from({ length: more }, (_, k) => 3 + k)], hardBinsConsidered: [],
        perTestStats: [
          { testNumber: 1, label: 'Vth', count: 1000, mean: 0.5 + wobble[i] + (g === 'B' ? shift * 0.01 : 0), stddev: 0.01, min: 0, max: 1, median: 0.5, q1: 0.49, q3: 0.51 },
          { testNumber: 2, label: 'Idd', count: 1000, mean: 2 + wobble[i], stddev: 0.05, min: 0, max: 3, median: 2, q1: 1.9, q3: 2.1 },
          ...Array.from({ length: more }, (_, k) => ({ testNumber: 3 + k, label: `T${3 + k}`, count: 1000, mean: 1 + wobble[i] + (g === 'B' ? (1.4 - 0.1 * k) * 0.01 : 0), stddev: 0.01, min: 0, max: 2, median: 1, q1: 0.99, q3: 1.01 })),
        ],
      },
    },
  }));
  return { level: 'lot', hasNotableFindings: false, findings: [], stats: { waferCount: split.length }, lotYieldSeries: perWafer.map(w => ({ waferIndex: w.waferIndex, yieldPercent: 95 })), perWafer };
}

test('in the panel, an item whose tests differ by group lists each test with its group, and shows the test with that group outlined', async () => {
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const prev = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, HTMLDivElement: globalThis.HTMLDivElement, Node: globalThis.Node };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLDivElement: dom.window.HTMLDivElement, Node: dom.window.Node });
  try {
    const { buildSynthesisSection } = await import('../dist/packages/canvas-adapter/summaryPanel.js');
    const shown = [];
    const section = buildSynthesisSection(splitLot({ more: 6 }), [1], { onFindingClick: () => {}, onTestClick: () => { throw new Error('not a failing-dies view'); }, onShowDies: sel => shown.push(sel) });
    const cat = [...section.querySelectorAll('[data-wmap-worth] > [role="listitem"], [data-wmap-more="worth"] + div > [role="listitem"]')].find(h => /tests differ/.test(h.textContent));
    assert.ok(cat, 'it is an item of Worth a look');
    assert.match(cat.textContent, /Split: 7 tests differ; largest Vth, higher on B/);
    const toggle = cat.querySelector('button[data-wmap-tests]');
    assert.equal(toggle.textContent, '▸ 7 tests');
    const rows = [...toggle.nextElementSibling.querySelectorAll('button[data-wmap-test-group]')];
    assert.equal(rows.length, 7);
    assert.match(rows[0].textContent, /^Vth higher on B, 1\.5σ/);
    cat.querySelector('[data-wmap-item] , button[data-wmap-test-group]').click();
    rows[2].click();
    assert.deepEqual(shown.map(x => [x.test, x.waferIndices]), [[1, [3, 4, 5]], [4, [3, 4, 5]]], 'the test, with its group\'s wafers');
  } finally {
    Object.assign(globalThis, prev);
  }
});

test('a one-wafer item from a shift in a test\'s values costs no dies: its difference is in the test\'s units', () => {
  const dieKeys = Array.from({ length: 30 }, (_, k) => `${k},0`);
  const wafer = {
    level: 'wafer', hasNotableFindings: true,
    stats: { totalDies: 1000, analyzedDies: 1000, yieldPercent: 99, testsConsidered: [7], hardBinsConsidered: [] },
    findings: [{
      id: 'region:mean|test||7|quadrant|quadrant:SW', level: 'wafer', severity: 'unusual',
      variable: { kind: 'test', measure: 'mean', index: 7, label: 'fmax' },
      comparison: { family: 'quadrant', left: 'SW', right: 'Rest of wafer' },
      effect: { direction: 'lower', absoluteDelta: -50, effectSize: -1.2 },
      stats: { method: 'welch', pValue: 1e-6, sampleSizeLeft: 30, sampleSizeRight: 970 },
      summary: 'SW quadrant fmax is 50 MHz lower than the rest of the wafer',
      highlight: { kind: 'region', regionFamily: 'quadrant', regionKeys: ['quadrant:SW'], dieKeys },
    }],
  };
  // One wafer of a lot: the lot has no finding for it, so it is a small item that opens the wafer (as on HY-LOT-04).
  const clean = { level: 'wafer', hasNotableFindings: false, findings: [], stats: { ...wafer.stats } };
  const lot = { level: 'lot', hasNotableFindings: false, findings: [], stats: { waferCount: 2 },
    lotYieldSeries: [{ waferIndex: 0, yieldPercent: 99 }, { waferIndex: 1, yieldPercent: 99 }],
    perWafer: [{ waferIndex: 0, summary: wafer }, { waferIndex: 1, summary: clean }] };
  const s = buildSynthesis(lot, { passBins: [1] });
  const it = s.small?.find(i => i.target.kind === 'wafer');
  assert.ok(it, synthesisText(s));
  assert.equal(it.impact, 'low', `50 MHz is not 50 × 30 dies lost: ${it.diesLost}`);
  assert.equal(it.diesLost, 0);
  assert.equal(it.strength, 'high');
});

test('a split that moves a test is an item, each wafer one value, sized in within-wafer σ on the split\'s dies', () => {
  const s = buildSynthesis(splitLot(), { passBins: [1] });
  const all = [...s.items, ...(s.also?.items ?? [])];
  const it = all.find(i => i.testNumbers[0] === 1);
  assert.ok(it, `Vth's split is an item: ${synthesisText(s)}`);
  assert.equal(it.kind, 'signal');
  assert.match(it.text, /^Vth is higher on Split B than on Split A \(3 and 3 wafers\): a shift of 1\.5σ, more than wafer-to-wafer variation explains \(q [^)]+\)$/);
  assert.equal(it.measure, '1.5σ');
  assert.deepEqual(it.target, { kind: 'test', testNumber: 1 });
  assert.deepEqual(it.chart.fields.x, { meta: 'split' });
  assert.equal(it.chart.level, 'wafer', 'the box draws each wafer once, as the comparison counts it');
  // 3,000 dies of 6,000, weighted by (1.5 / 2)².
  assert.ok(Math.abs(it.affected / 3000 - (1.5 / 2) ** 2) < 0.02, `about ${3000 * 0.5625} dies: ${it.affected}`);
  assert.ok(!all.some(i => i.testNumbers[0] === 2), 'Idd does not move between the splits');
  assert.match(s.checked, /the tests between the groups of Split \(each wafer one value\)/);
});

test('a split shift is tiered on the dies it moves, not on the die-loss steps: half the lot moved is not high by itself', () => {
  // Half of the 6,000 dies, weighted by (d / 2)²: 1.5σ is 28% (high), 1σ 12.5% (medium), 0.8σ 8% (low).
  const tierOf = (shift) => {
    const s = buildSynthesis(splitLot({ shift }), { passBins: [1] });
    return [...s.items, ...(s.also?.items ?? [])].find(i => i.testNumbers[0] === 1)?.impact;
  };
  assert.equal(tierOf(1.5), 'high');
  assert.equal(tierOf(1.0), 'medium');
  assert.equal(tierOf(0.8), 'low');
});

test('a small split shift is not listed, and the host names the field', () => {
  assert.ok(![...buildSynthesis(splitLot({ shift: 0.3 })).items].some(i => i.testNumbers[0] === 1), 'under half a σ');
  const named = buildSynthesis(splitLot(), { attributes: { split: { label: 'Process split' } } });
  assert.match(named.items.find(i => i.testNumbers[0] === 1).text, /on Process split B/);
});

test('a field that names every wafer, or holds one value, is not a split', () => {
  const each = splitLot({ split: ['A', 'B', 'C', 'D', 'E', 'F'] });
  assert.ok(!buildSynthesis(each).items.some(i => i.testNumbers[0] === 1));
  const one = splitLot({ split: ['A', 'A', 'A', 'A', 'A', 'A'] });
  assert.ok(!buildSynthesis(one).items.some(i => i.testNumbers[0] === 1));
});

test('with three splits, the one furthest from the other wafers is named against them', () => {
  const lot = splitLot({ split: ['A', 'A', 'C', 'C', 'B', 'B'] });   // only split B is shifted
  const it = buildSynthesis(lot).items.find(i => i.testNumbers[0] === 1);
  assert.match(it.text, /^Vth is higher on Split B \(2 of 6 wafers\) than on the other wafers/);
});

test('a field that moves many tests is one item: its largest shift leads and is named in its brief, and every test is listed with its group', () => {
  const s = buildSynthesis(splitLot({ more: 6 }), { passBins: [1] });
  const all = [...s.items, ...(s.also?.items ?? [])];
  const of = all.filter(i => i.testNumbers.includes(1));
  assert.equal(of.length, 1, `one item for the field: ${synthesisText(s)}`);
  const it = of[0];
  assert.equal(all.filter(i => i.subject === 'Split').length, 1, 'no other item for Split');
  assert.deepEqual([...it.testNumbers].sort((a, b) => a - b), [1, 3, 4, 5, 6, 7, 8], 'every test that moved, Idd not among them');
  assert.match(it.text, /^7 tests differ by Split\. Largest: Vth is higher on Split B than on Split A \(3 and 3 wafers\): a shift of 1\.5σ, more than wafer-to-wafer variation explains \(q [^)]+\); next: T3 higher on B \(1\.4σ\), T4 higher on B \(1\.3σ\), and 4 more$/);
  assert.equal(it.brief, 'Split: 7 tests differ; largest Vth, higher on B');
  // Several tests differ: a grid of the field's values by those tests, rescaled to share one colour key.
  assert.equal(it.chart.chart, 'heatmap');
  assert.equal(it.chart.normalize, 'zscore');
  assert.equal(it.chart.level, 'wafer');
  assert.equal(it.chart.aggregate, 'mean');
  assert.equal(typeof it.chart.fields.x.meta, 'string', 'the field is the columns');
  assert.deepEqual([...it.chart.fields.y.tests].sort((x, y) => x - y), [1, 3, 4, 5, 6, 7, 8], 'the tests that moved are the rows');
  assert.equal('color' in it.chart.fields, false, 'the colour is the cell, not a series');
  assert.match(it.reason, /^7 tests differ by Split\. Largest: Vth is higher/);
  assert.ok(it.text.startsWith(it.reason), 'the card\'s reason is the start of the panel\'s sentence');
  assert.deepEqual(it.target, { kind: 'test', testNumber: 1 });
  assert.deepEqual(it.chips.map(c => c.target.testNumber), [1, 3, 4, 5, 6, 7, 8], 'every test, largest shift first');
  assert.equal(it.moreTests, undefined, 'none left out');
  assert.match(it.chips[0].label, /^Vth higher on B, 1\.5σ$/, 'each says its group and its shift');
  for (const c of it.chips) assert.ok(c.waferIndices?.length === 3, `${c.label}: the wafers of its group`);
});

test('a field\'s tests are led by the largest shift, though the weight is the same from 2σ', () => {
  // Vth 2.5σ; T3 3.0σ: both count in full, so only the size of the shift can say which is the largest.
  const lot = splitLot({ shift: 2.5, more: 1 });
  for (const w of lot.perWafer) {
    const t3 = w.summary.stats.perTestStats.find(t => t.testNumber === 3);
    if (w.summary.wafer.split === 'B') t3.mean += 0.016;   // 1.4σ + 1.6σ
  }
  const it = buildSynthesis(lot).items.find(i => i.testNumbers.includes(1));
  assert.match(it.text, /^2 tests differ by Split\. Largest: T3 is higher on Split B than on Split A \(3 and 3 wafers\): a shift of 3\.0σ/);
  assert.deepEqual(it.target, { kind: 'test', testNumber: 3 });
});

test('a synthesis already built for a summary and options is returned again, not rebuilt', () => {
  const l = fakeLot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.3 }]);
  const first = buildSynthesis(l, { passBins: [1] });
  assert.equal(buildSynthesis(l, { passBins: [1] }), first, 'the same summary and pass bins give the one result');
  assert.equal(buildSynthesis(l, { passBins: [1] }), first, 'and a fresh array of the same bins is the same options');
});

test('a different pass bin, attributes or summary builds its own synthesis', () => {
  const l = fakeLot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.3 }]);
  const base = buildSynthesis(l, { passBins: [1] });
  assert.notEqual(buildSynthesis(l, { passBins: [1, 2] }), base);
  assert.notEqual(buildSynthesis(l, {}), base);
  assert.notEqual(buildSynthesis(l, { passBins: [1], attributes: { split: { label: 'Corner' } } }), base);
  assert.notEqual(buildSynthesis(fakeLot([{ name: 'Ring 4 (edge)', dies: 1000, drop: 0.3 }]), { passBins: [1] }), base);
});

test('a summary whose findings change is built again, and the shared result cannot be edited', () => {
  const l = fakeLot([{ name: 'Ring 1 (core)', dies: 1000, drop: 0.3 }]);
  const before = buildSynthesis(l, { passBins: [1] });
  l.findings.shift();
  assert.notEqual(buildSynthesis(l, { passBins: [1] }), before, 'removing a finding invalidates the entry');
  assert.throws(() => { 'use strict'; before.items.push({}); }, TypeError, 'the items are frozen');
  assert.throws(() => { 'use strict'; before.headline = 'x'; }, TypeError, 'the result is frozen');
});

// A shape (a scratch, a cluster) is known by the finding's family, never by how its summary happens to be worded:
// it is a defect signature, listed in Worth a look whatever it costs.
function scratchWafer(tag) {
  const results = [];
  let seed = 7 + tag;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let x = -14; x <= 14; x++) for (let y = -14; y <= 14; y++) {
    if (Math.hypot(x, y) > R) continue;
    const onLine = Math.abs(y - 0.8 * x - 2) < 0.6 && x >= -10 && x <= 8;
    results.push({ x, y, hbin: onLine || rnd() < 0.03 ? 4 : 1 });
  }
  return buildWaferMap({ results, waferConfig: { diameter: 210 }, dieConfig: { width: 6, height: 6 }, passBins: [1] });
}

test('a scratch on a wafer is a shape item and is not folded as Low', async () => {
  const { isShapeItem } = await import('../dist/packages/stats/synthesis.js');
  const summary = analyzeWaferMap(scratchWafer(0));
  const finding = summary.findings.find(f => f.id === 'spatial-pattern:scratch');
  assert.ok(finding && finding.severity !== 'info', 'the fixture must carry a scratch finding of medium or high strength');
  const syn = buildSynthesis(summary);
  const item = [...(syn.small ?? []), ...(syn.large ?? [])].find(it => it.findingIds.includes(finding.id));
  assert.ok(item, 'the scratch is an item');
  assert.equal(item.shape, true);
  assert.equal(isShapeItem(item), true, 'a medium or high strength shape is listed, not folded under Low');
});

test('a scratch on one wafer of a lot is listed in the lot synthesis as a shape', async () => {
  const { isShapeItem } = await import('../dist/packages/stats/synthesis.js');
  const clean = (tag) => { const results = []; let s = 99 + tag; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let x = -14; x <= 14; x++) for (let y = -14; y <= 14; y++) if (Math.hypot(x, y) <= R) results.push({ x, y, hbin: r() < 0.03 ? 4 : 1 });
    return buildWaferMap({ results, waferConfig: { diameter: 210 }, dieConfig: { width: 6, height: 6 }, passBins: [1] }); };
  const lot = analyzeWaferLot([clean(1), clean(2), scratchWafer(3), clean(4)]);
  const syn = buildSynthesis(lot);
  const item = (syn.small ?? []).find(it => it.shape && /scratch/i.test(it.text));
  assert.ok(item, 'the lot lists the scratch');
  assert.equal(isShapeItem(item), true);
});

test('a wafer pattern finding carries its size and shape as `detail`, and the item states it', () => {
  const summary = analyzeWaferMap(scratchWafer(0));
  const finding = summary.findings.find(f => f.id === 'spatial-pattern:scratch');
  assert.match(finding.detail, /^a line \d+ dies long and about \d+ wide$/);
  assert.ok(finding.summary.includes(finding.detail), 'the sentence says the same');
  const syn = buildSynthesis(summary);
  const item = [...(syn.small ?? []), ...(syn.large ?? [])].find(it => it.findingIds.includes(finding.id));
  assert.equal(item.measure, finding.detail);
  assert.equal(summary.findings.filter(f => f.detail !== undefined).every(f => f.comparison.family === 'spatial-pattern'), true);
});
