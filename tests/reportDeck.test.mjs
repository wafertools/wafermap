import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLot } from './fixtures/synthLots.mjs';
import { analyzeWaferMap } from '../dist/packages/stats/analyzeWaferMap.js';
import { buildLotReport, buildWaferReport, lotReportOf } from '../dist/packages/stats/renderSummaryReport.js';
import { renderReportDeckHtml } from '../dist/packages/stats/reportDeck.js';

const OPTS = { now: '18 November 2026', libraryVersion: '9.9.9' };
const PRODUCER = { name: 'tsmap', version: '1.2.3', url: 'https://wafertools.github.io', icon: 'data:image/png;base64,AAAA' };

function lotDoc(spec, metadata = {}) {
  const maps = buildLot(spec).map((m) => ({ ...m, wafer: { ...m.wafer, metadata: { ...m.wafer.metadata, ...metadata } } }));
  return buildLotReport({
    items: maps.map((m) => ({ label: m.wafer.metadata.waferId, wafer: m.wafer, dies: m.dies, passBins: [...m.passBins], source: m })),
    hbinDefs: maps[0].hbinDefs, sbinDefs: maps[0].sbinDefs, testDefs: maps[0].testDefs, ringCount: maps[0].ringCount,
  });
}

/** Each slide's HTML, in order. */
const slidesOf = (html) => html.split(/<section id="slide-\d+" aria-roledescription="slide"/).slice(1);

test('deck — a title slide first and the data details last, every slide numbered', () => {
  const html = renderReportDeckHtml(lotDoc({ name: 'deck:basic', wafers: 4, baseRate: 0.05, tests: 'parametric' }), { ...OPTS, producer: PRODUCER });
  const slides = slidesOf(html);
  assert.ok(slides.length >= 5);
  assert.match(slides[0], /class="slide title-slide"/);
  assert.match(slides[0], /<img class="mark" src="data:image\/png;base64,AAAA"/);
  assert.match(slides[0], /Made with tsmap 1\.2\.3 and wafermap 9\.9\.9/);
  assert.match(slides[0], /wafertools\.github\.io/);
  assert.match(slides.at(-1), /<h2>Data details<\/h2>/);
  slides.forEach((s, i) => assert.ok(s.includes(`aria-label="${i + 1} of ${slides.length}"`), `slide ${i + 1} is numbered`));
});

test('deck — without a producer the title page has no mark and credits the library alone', () => {
  const html = renderReportDeckHtml(lotDoc({ name: 'deck:plain', wafers: 2, baseRate: 0.05 }), OPTS);
  const [title] = slidesOf(html);
  assert.ok(!title.includes('<img'));
  assert.match(title, /Made with wafermap 9\.9\.9/);
});

test('deck — the data details name the pass bins and ring count the maps were built with', () => {
  // Pass bins 3 and 5 (bin 1 is a fail bin here): the details must say so, never assume bin 1.
  const spec = { name: 'deck:passbins', wafers: 3, baseRate: 0.05, gradeB: 0.2, binMap: { 1: 3, 2: 5, 3: 1 } };
  const details = slidesOf(renderReportDeckHtml(lotDoc(spec), OPTS)).at(-1);
  assert.match(details, /<dt>Pass bins<\/dt><dd>bins 3, 5<\/dd>/);
  assert.match(details, /<dt>Ring count<\/dt><dd>4<\/dd>/);
});

test('deck — a long table shows its worst rows on one slide and says what the rest hold', async () => {
  const { fitTable } = await import('../dist/packages/stats/reportDeck.js');
  const slides = slidesOf(renderReportDeckHtml(lotDoc({ name: 'deck:long', wafers: 25, baseRate: 0.05 }), OPTS));
  const yieldSlides = slides.filter((s) => s.includes('<h2>Per-wafer yield'));
  assert.equal(yieldSlides.length, 1, 'never a continued slide');
  assert.equal((yieldSlides[0].match(/<tr><td>W\d\d/g) ?? []).length, 8);
  assert.match(yieldSlides[0], /17 more wafers: yield [\d.]+% to [\d.]+%/, 'the wafers left out described');
  // The lowest first; a marked row (a shortfall) never left out.
  const rows = [['A', '90.0%'], ['B', '50.0%'], ['C', '80.0%'], ['D', '95.0%'], ['E', '70.0%'], ['F', '99.0%'], ['G', '60.0%'], ['H', '85.0%'], ['I', '97.0%'], ['J', '98.0%']]
    .map(([w, y]) => [w, { text: y, numeric: true }, w === 'J' ? { delta: -6, step: 3 } : { delta: 0, step: 0 }]);
  const fit = fitTable({ kind: 'table', headers: ['Wafer', 'Yield', 'vs median'], rows, slide: { rank: { column: 1, worst: 'low' }, noun: 'wafers', describe: 1 } });
  assert.equal(fit.rows.length, 8);
  assert.equal(fit.rows[0][0], 'J', 'the marked row first');
  assert.deepEqual(fit.rows.slice(1, 4).map((r) => r[0]), ['B', 'G', 'E'], 'then the lowest');
  assert.equal(fit.note, '2 more wafers: yield 97.0% to 99.0%, none marked. Every row is in the Summary report.');
  // At most 8 rows: a short table is as it is.
  assert.equal(fitTable({ kind: 'table', headers: ['a'], rows: [['x'], ['y']] }).note, undefined);
});

test('deck — text from the data is escaped', () => {
  const html = renderReportDeckHtml(lotDoc({ name: 'deck:esc', wafers: 2, baseRate: 0.05 }, { product: 'A&B <x>' }), OPTS);
  assert.ok(html.includes('A&amp;B &lt;x&gt;'));
  assert.ok(!html.includes('<x>'));
});

test('deck — a wafer report has the same sections as slides, and prints one landscape page per slide', () => {
  const [m] = buildLot({ name: 'deck:wafer', wafers: 1, baseRate: 0.05, tests: 'both' });
  const doc = buildWaferReport({
    wafer: m.wafer, dies: m.dies, yieldSummary: m.yield, dataCoverage: m.dataCoverage, hbinDefs: m.hbinDefs, sbinDefs: m.sbinDefs,
    testDefs: m.testDefs, statsSummary: analyzeWaferMap(m), passBins: [...m.passBins], ringCount: m.ringCount,
  });
  const html = renderReportDeckHtml(doc, OPTS);
  const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
  // Each section's name as its heading; what followed a dash in its title is the line under it.
  for (const section of doc.parts[0].sections) assert.ok(headings.includes(section.title.split(' — ')[0].replace(/&/g, '&amp;')), section.title);
  assert.ok(!headings.some((h) => h.includes(' — ')), 'no slide heading is a chain of dashes');
  assert.match(html, /@page \{ size: 13\.333in 7\.5in; margin: 0; \}/);
});

test('deck — one section to a slide: each slide one message, never two sections stacked or side by side', () => {
  const [m] = buildLot({ name: 'deck:pack', wafers: 1, baseRate: 0.05, tests: 'both' });
  const doc = buildWaferReport({
    wafer: m.wafer, dies: m.dies, yieldSummary: m.yield, dataCoverage: m.dataCoverage, hbinDefs: m.hbinDefs, sbinDefs: m.sbinDefs,
    testDefs: m.testDefs, statsSummary: analyzeWaferMap(m), passBins: [...m.passBins], ringCount: m.ringCount,
  });
  const slides = slidesOf(renderReportDeckHtml(doc, OPTS)).filter((s) => !s.includes('<h2>Contents</h2>') && !s.includes('<h2>Data details</h2>') && s.includes('<h2'));
  for (const s of slides) assert.equal((s.match(/<h2/g) ?? []).length, 1, 'one heading to a slide');
  assert.ok(!slides.some((s) => s.includes('class="columns"')));
  const headings = slides.map((s) => /<h2[^>]*>([^<]*)</.exec(s)[1]);
  for (const t of ['Hard bin breakdown', 'Soft bin breakdown', 'Ring yield', 'Quadrant yield']) assert.ok(headings.includes(t), t);
});

test('deck — figures are drawn where the writer is given them, and left out where it is not', () => {
  const [m] = buildLot({ name: 'deck:figure', wafers: 1, baseRate: 0.05 });
  const doc = buildWaferReport({
    wafer: m.wafer, dies: m.dies, yieldSummary: m.yield, dataCoverage: m.dataCoverage, hbinDefs: m.hbinDefs, sbinDefs: m.sbinDefs,
    statsSummary: analyzeWaferMap(m), passBins: [...m.passBins], ringCount: m.ringCount, source: m,
  });
  const map = doc.parts[0].sections.find((s) => s.id === 'wafer-map');
  assert.ok(map, 'a wafer report built from a map asks for its picture');
  const [block] = map.blocks;
  assert.equal(block.figure.map, m, 'drawn from the built map itself, so its orientation and pass bins are the app\u2019s');
  assert.ok(block.legend.some((l) => l.label === '1 Pass (pass)'), 'with a legend that marks the pass bin');
  const drawn = renderReportDeckHtml(doc, { ...OPTS, figureSrc: () => 'data:image/png;base64,MAP' });
  assert.match(drawn, /<h2[^>]*>Wafer map<\/h2>/);
  assert.match(drawn, /<img src="data:image\/png;base64,MAP" alt="Bin map of /);
  const without = renderReportDeckHtml(doc, OPTS);
  assert.ok(!/>Wafer map</.test(without), 'without a picture the section is left out, not shown empty');
});

test('deck — a lot\u2019s maps share slides evenly, each slide with the legend', () => {
  const doc = lotDoc({ name: 'deck:grid', wafers: 30, baseRate: 0.05 });
  const html = renderReportDeckHtml(doc, { ...OPTS, figureSrc: () => 'data:image/png;base64,M' });
  const grids = slidesOf(html).filter((s) => s.includes('class="grid"'));
  assert.equal(grids.length, 2, '30 maps take two slides');
  const counts = grids.map((s) => (s.match(/<figure>/g) ?? []).length);
  assert.deepEqual(counts, [15, 15], 'spread evenly, not 27 and 3');
  for (const s of grids) assert.match(s, /class="swatches"/);
});

test('deck — charts go two to a slide in the order chosen; a wide one has a slide to itself; a missing one is left out', () => {
  const [m] = buildLot({ name: 'deck:charts', wafers: 1, baseRate: 0.05, tests: 'parametric' });
  const doc = buildWaferReport({
    wafer: m.wafer, dies: m.dies, yieldSummary: m.yield, dataCoverage: m.dataCoverage, hbinDefs: m.hbinDefs, sbinDefs: m.sbinDefs,
    testDefs: m.testDefs, statsSummary: analyzeWaferMap(m), passBins: [...m.passBins], ringCount: m.ringCount,
    charts: ['card-a', 'card-b', 'card-wide', 'card-missing', 'card-c'],
  });
  const pictures = { 'card-a': [700, 560], 'card-b': [700, 560], 'card-wide': [1500, 500], 'card-c': [700, 560] };
  const html = renderReportDeckHtml(doc, { ...OPTS, figureSrc: (f) => {
    if (f.kind !== 'chart' || !pictures[f.cardId]) return undefined;
    const [width, height] = pictures[f.cardId];
    return { src: `data:image/png;base64,${f.cardId}`, alt: `Title of ${f.cardId}`, width, height };
  } });
  const chartSlides = slidesOf(html).filter((s) => s.includes('class="charts'));
  const alts = chartSlides.map((s) => [...s.matchAll(/alt="Title of (card-[a-z]+)"/g)].map((x) => x[1]));
  assert.deepEqual(alts, [['card-a', 'card-b'], ['card-wide'], ['card-c']]);
  assert.match(chartSlides[1], /class="charts one"/, 'the wide chart has the slide\u2019s width');
  assert.ok(!html.includes('card-missing'));
  // The HTML report has no pictures, and no empty Charts section.
  // Charts the catalogue does not place are the user's own, under My plots.
  assert.ok(!doc.parts[0].sections.find((s) => s.id === 'my-plots').blocks.some((b) => b.kind !== 'charts'));
});

test('deck — a contents slide after the title page links each section to the slide it starts on', () => {
  const html = renderReportDeckHtml(lotDoc({ name: 'deck:toc', wafers: 25, baseRate: 0.05, tests: 'parametric' }), OPTS);
  const slides = slidesOf(html);
  assert.match(slides[1], /<h2>Contents<\/h2>/);
  const links = [...slides[1].matchAll(/<a href="#slide-(\d+)"><span>([^<]*)<\/span><span class="toc-n">(\d+)<\/span>/g)];
  assert.ok(links.length >= 5);
  for (const [, n, title, shown] of links) {
    assert.equal(n, shown, 'the number shown is the slide linked');
    const target = slides[Number(n) - 1];
    assert.ok(html.includes(`<section id="slide-${n}" `), `slide ${n} exists`);
    assert.ok(target.includes(`>${title}</h`), `slide ${n} starts "${title}"`);
  }
  assert.ok(!links.some(([, , title]) => title.endsWith('(continued)')), 'a further slide of a section is not listed');
  assert.equal(links.at(-1)[2], 'Data details');
});

test('deck — a short report has no contents slide', () => {
  const doc = lotDoc({ name: 'deck:short', wafers: 2, baseRate: 0.05 });
  doc.parts[0].sections = doc.parts[0].sections.slice(0, 2);
  assert.ok(!renderReportDeckHtml(doc, OPTS).includes('<h2>Contents</h2>'));
});

test('deck — a part with nothing drawn has no divider slide and no contents entry', () => {
  const a = buildLot({ name: 'deck:partA', wafers: 2, baseRate: 0.05 });
  const b = buildLot({ name: 'deck:partB', wafers: 2, baseRate: 0.05 });
  const maps = [...a, ...b];
  const doc = lotReportOf(maps, { charts: ['card-bin-pareto'] });
  assert.match(doc.parts[0].title, /all 4 wafers/);
  // No picture for the chart: its part has nothing to show.
  const html = renderReportDeckHtml(doc, OPTS);
  assert.ok(!html.includes('All 4 wafers'), 'no divider and no contents entry for the empty part');
  assert.match(html, /<h1>Temperature|<h1>Lot deck:part/, 'the dividers name what sets each part apart');
  const drawn = renderReportDeckHtml(doc, { ...OPTS, figureSrc: () => 'data:image/png;base64,C' });
  assert.ok(drawn.includes('All 4 wafers'));
  assert.match(drawn, /Part 1 of 3/);
});

test('slides as data — the same slides as the deck, with typed cells a host can write in its own format', async () => {
  const { layoutReportSlides } = await import('../dist/packages/stats/reportDeck.js');
  const doc = lotDoc({ name: 'deck:layout', wafers: 12, baseRate: 0.05, tests: 'parametric', signatures: [{ region: 'edge-ring', p: 0.6, bin: 5 }] });
  const laid = layoutReportSlides(doc, { ...OPTS, producer: PRODUCER });
  const html = renderReportDeckHtml(doc, { ...OPTS, producer: PRODUCER });
  assert.equal(laid.slides.length, slidesOf(html).length, 'one slide of data per slide of the deck');
  assert.equal(laid.slides[0].kind, 'title');
  assert.equal(laid.slides.at(-1).kind, 'details');
  assert.equal(laid.generator, 'tsmap 1.2.3 and wafermap 9.9.9');
  // The contents slide gives each entry the slide it starts on, as the deck numbers them.
  const contents = laid.slides.find((s) => s.kind === 'contents');
  if (contents) for (const e of contents.entries) {
    const at = laid.slides[e.slide - 1];
    assert.ok(at.kind === 'divider' ? at.title === e.title : at.kind === 'details' ? e.title === 'Data details' : at.pages.some((p) => p.title === e.title), `${e.title} is on slide ${e.slide}`);
  }
  const items = laid.slides.flatMap((s) => (s.kind === 'sections' ? s.pages.flatMap((p) => p.items) : []));
  const tables = items.filter((i) => i.kind === 'table');
  assert.ok(tables.length > 0);
  for (const t of tables) for (const r of t.rows) assert.equal(r.length, t.headers.length, 'every row has a cell per column');
  // A strength is a word with a tone, never a colour a writer must know.
  const strengths = tables.filter((t) => t.headers[0] === 'Strength').flatMap((t) => t.rows.map((r) => r[0]));
  assert.ok(strengths.some((c) => c.tone === 'high' || c.tone === 'medium'));
  assert.ok(strengths.every((c) => !c.tone || ['high', 'medium'].includes(c.tone)));
});

test('deck — a table too wide for a slide is shown in blocks of columns, each with its rows named', async () => {
  const { layoutReportSlides } = await import('../dist/packages/stats/reportDeck.js');
  // A grouping field with a value per wafer: a column per wafer.
  const headers = ['Test', ...Array.from({ length: 25 }, (_, i) => `W${String(i + 1).padStart(2, '0')}`), 'All'];
  const rows = ['t1', 't2', 't3'].map((t) => [t, ...headers.slice(1).map((_, i) => ({ text: `${90 + (i % 10)}.0%`, numeric: true }))]);
  const doc = { title: 'Wide', live: false, parts: [{ title: 'Wide', sections: [{ id: 'group-comparison', title: 'Group comparison', blocks: [{ kind: 'table', headers, rows }] }] }] };
  const tables = layoutReportSlides(doc, OPTS).slides.flatMap((s) => (s.kind === 'sections' ? s.pages.flatMap((p) => p.items) : [])).filter((i) => i.kind === 'table');
  assert.equal(tables.length, 4, '26 columns after the first, in 4 blocks of at most 8');
  for (const t of tables) {
    assert.ok(t.headers.length <= 9);
    assert.equal(t.headers[0], 'Test');
    assert.deepEqual(t.rows.map((r) => r[0].text), ['t1', 't2', 't3']);
  }
  assert.deepEqual(tables.flatMap((t) => t.headers.slice(1)), headers.slice(1), 'every column once, in order');
});
