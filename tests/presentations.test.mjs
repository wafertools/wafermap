// The ready-made presentations and what they are made of: the presets and their combination, the Insights Overview's
// tables shared with a presentation (the tests behind the bins), and the item-by-item slides of What stands out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLot } from './fixtures/synthLots.mjs';

const { presentationPresets, combinePresets } = await import('../dist/packages/stats/presentationPresets.js');
const { REPORT_SECTIONS, OVERVIEW_CHARTS, chartSection } = await import('../dist/packages/stats/reportSections.js');
const { reportChartsFor } = await import('../dist/packages/stats/reportContents.js');
const { OVERVIEW_GROUPS, testsBehindBins } = await import('../dist/packages/stats/overview.js');
const { lotReportOf } = await import('../dist/packages/stats/renderSummaryReport.js');
const { layoutReportSlides } = await import('../dist/packages/stats/reportDeck.js');
const { buildWaferMap } = await import('../dist/index.js');

const SCOPES = ['lot', 'wafer'];

test('every ready-made presentation names only sections and charts the library has, and says what it shows', () => {
  for (const scope of SCOPES) {
    const sections = new Set(REPORT_SECTIONS[scope].map((s) => s.id));
    const charts = new Set(reportChartsFor(scope).map((c) => c.id));
    for (const p of presentationPresets(scope)) {
      assert.ok(p.description.length > 20, `${scope} ${p.key}: a description`);
      for (const id of p.sections ?? []) assert.ok(sections.has(id), `${scope} ${p.key}: section ${id}`);
      for (const id of p.charts) {
        assert.ok(charts.has(id), `${scope} ${p.key}: chart ${id}`);
        // A chart is drawn in its section: one whose section is not there would never be seen.
        if (p.sections) assert.ok(p.sections.includes(chartSection(id, scope)), `${scope} ${p.key}: chart ${id} needs ${chartSection(id, scope)}`);
      }
      for (const id of p.needs ?? []) assert.ok(p.sections?.includes(id), `${scope} ${p.key}: needs a section of its own (${id})`);
    }
    for (const g of OVERVIEW_GROUPS) for (const id of OVERVIEW_CHARTS[scope][g] ?? []) assert.ok(charts.has(id), `${scope} Overview ${g}: ${id}`);
  }
});

test('one presentation per Overview group that has sections, between What stands out and Test report, Full report last', () => {
  assert.deepEqual(presentationPresets('lot').map((p) => p.key), ['worth', 'yield', 'bins', 'tests', 'where', 'why', 'test', 'full']);
  // A wafer has nothing that divides wafers.
  assert.ok(!presentationPresets('wafer').some((p) => p.key === 'why'));
  const full = presentationPresets('lot').at(-1);
  assert.equal(full.sections, null, 'Full report is every section');
  assert.deepEqual(presentationPresets('lot').find((p) => p.key === 'where').topics, ['where']);
});

test('presentations ticked together: the union in the presentation’s order, settings merged, Full report alone', () => {
  const both = combinePresets('lot', ['why', 'yield']);
  assert.equal(both.name, 'Yield and Why');
  const order = REPORT_SECTIONS.lot.map((s) => s.id);
  assert.deepEqual(both.sections, [...both.sections].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  for (const id of ['wafer-yield', 'gallery', 'divides', 'group-comparison']) assert.ok(both.sections.includes(id), id);
  assert.deepEqual(both.topics, ['yield', 'why']);
  assert.equal(combinePresets('lot', ['bins', 'yield', 'why']).name, 'Yield, Bins and Why');
  // Where alone leaves the wafers' maps out; with Yield, which is about them, they are back.
  assert.equal(combinePresets('lot', ['where']).maps.grid, false);
  assert.equal(combinePresets('lot', ['where', 'yield']).maps.grid, undefined);
  assert.equal(combinePresets('lot', ['bins', 'where']).maps.binStacks, 3);
  // What stands out is about every group.
  assert.equal(combinePresets('lot', ['worth', 'why']).topics, undefined);
  assert.equal(combinePresets('lot', ['yield', 'full']).key, 'full');
  assert.equal(combinePresets('lot', ['nope']), undefined);
});

test('the tests behind the bins: for each large fail bin, the tests that fail its dies', () => {
  const results = [];
  for (let k = 0; k < 40; k++) {
    const fail = k % 4 === 0;
    // Bin 3 dies fail test 100 above its limit; bin 4 dies fail test 200 below its; the rest pass both.
    const hbin = !fail ? 1 : k % 8 === 0 ? 3 : 4;
    results.push({ x: k % 8, y: Math.floor(k / 8), hbin, testValues: { 100: hbin === 3 ? 9 : 1, 200: hbin === 4 ? -9 : 0 } });
  }
  const map = buildWaferMap({
    results, passBins: [1],
    testDefs: [{ testNumber: 100, name: 'leak', limitLow: 0, limitHigh: 5 }, { testNumber: 200, name: 'vt', limitLow: -1, limitHigh: 1 }],
  });
  const t = testsBehindBins([{ dies: map.dies, passBins: [1] }], map.testDefs);
  assert.equal(t.field, 'hbin');
  assert.deepEqual([...t.bins].sort(), [3, 4]);
  const row = (n) => t.rows.find((r) => r.test.def.testNumber === n);
  assert.equal(row(100).counts[t.bins.indexOf(3)], 5);
  assert.equal(row(100).counts[t.bins.indexOf(4)], 0);
  assert.equal(row(200).counts[t.bins.indexOf(4)], 5);
  assert.equal(t.more, 0);
});

const lot = () => buildLot({ name: 'present:lot', wafers: 8, baseRate: 0.05, tests: 'parametric', signatures: [{ region: 'edge-ring', p: 0.6, bin: 5 }] });
const itemSections = (doc) => doc.parts.flatMap((p) => p.sections.filter((s) => s.id === 'items'));

test('What stands out: a section per item with its headline, its figures and its evidence; the Low ones in one table', () => {
  const maps = lot();
  const doc = lotReportOf(maps, { sections: ['summary', 'items'], items: { count: 10 } });
  const sections = itemSections(doc);
  assert.ok(sections.length >= 1, 'the edge ring is worth a look');
  for (const s of sections.filter((x) => x.title !== 'Also seen')) {
    assert.equal(s.blocks[0].style, 'headline');
    assert.equal(s.blocks[1].kind, 'badges');
    assert.match(s.blocks[1].badges[0].text, /^Importance (High|Medium|Low)/);
    assert.ok(!s.blocks.some((b) => b.kind === 'findings'), 'the findings are the Findings slide\u2019s, not each item\u2019s');
    const ev = s.blocks.find((b) => b.kind === 'evidence');
    assert.ok(ev, `${s.title}: an evidence block`);
    assert.equal(ev.chart.kind, 'plot');
  }
  const omitted = itemSections(lotReportOf(maps, { sections: ['items'], items: { low: 'omit', maps: false } }));
  assert.ok(!omitted.some((s) => s.title === 'Also seen'));
  assert.ok(omitted.every((s) => s.blocks.every((b) => b.kind !== 'evidence' || b.maps.length === 0)), 'maps off: none beside the charts');
  assert.ok(itemSections(lotReportOf(maps, { sections: ['items'], items: { count: 5, low: 'omit' } })).length <= 5);
});

test('a presentation about some groups keeps only their items', () => {
  const maps = lot();
  const all = itemSections(lotReportOf(maps, { sections: ['items'], items: { low: 'omit' } })).length;
  const why = itemSections(lotReportOf(maps, { sections: ['items'], topics: ['why'], items: { low: 'omit' } }));
  assert.ok(all >= 1);
  assert.ok(!why.some((s) => s.blocks.some((b) => b.kind === 'evidence')), 'the edge ring belongs to Where, not Why');
  // Nothing about Why stands out: said, on a slide of its own.
  assert.equal(why.length, 1);
  assert.equal(why[0].blocks[0].text, 'Worth a look lists nothing about what divides yield.');
});

test('the Summary report leaves out the presentation’s own sections unless they are named', () => {
  const ids = (doc) => doc.parts.flatMap((p) => p.sections.map((s) => s.id));
  const own = new Set(REPORT_SECTIONS.lot.filter((s) => s.presentation).map((s) => s.id));
  assert.ok(own.has('items'));
  assert.ok(!ids(lotReportOf(lot())).some((id) => own.has(id)));
});

test('an item’s slide lays its chart and maps out side by side', () => {
  const doc = lotReportOf(lot(), { sections: ['items'], items: { count: 5, low: 'omit' } });
  const slides = layoutReportSlides(doc, { now: 'n', libraryVersion: '9', figureSrc: () => 'data:x' }).slides;
  const ev = slides.flatMap((s) => (s.pages ?? []).flatMap((p) => p.items)).filter((i) => i.kind === 'evidence');
  assert.ok(ev.length >= 1);
  assert.ok(ev.every((e) => e.columns >= 1 && e.size > 0));
});

/** A lot of eight wafers in two splits: test 100 is higher on split B, test 200 is the same on both. */
function splitLot() {
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 8 }, (_, w) => {
    const split = w % 2 ? 'B' : 'A';
    const results = [];
    for (let k = 0; k < 64; k++) {
      results.push({ x: k % 8, y: Math.floor(k / 8), hbin: r() < 0.9 ? 1 : 2, testValues: { 100: (split === 'B' ? 2 : 1) + (r() - 0.5) * 0.2, 200: 5 + (r() - 0.5) } });
    }
    return buildWaferMap({
      results, passBins: [1], ringCount: 4,
      waferConfig: { metadata: { lot: 'present:split', waferId: `W${w + 1}`, split } },
      testDefs: [{ testNumber: 100, name: 'leak', limitLow: 0, limitHigh: 3 }, { testNumber: 200, name: 'vt' }],
    });
  });
}

test('a presentation’s group comparison: per field, a sentence and charts of the yield and the tests that differ, no tables', () => {
  const maps = splitLot();
  const section = lotReportOf(maps, { sections: ['group-comparison'], presentation: true }).parts[0].sections.find((s) => s.id === 'group-comparison');
  assert.ok(section, 'the split is compared');
  assert.equal(section.title, 'Group comparison — Split', 'a slide of its own per field');
  assert.ok(!section.blocks.some((b) => b.kind === 'table'), 'no tables on a slide');
  // After the Why group's own sentence, the field's.
  const sentence = section.blocks.find((b) => b.kind === 'text' && b.style === 'headline' && /differ by/.test(b.text));
  assert.match(sentence.text, /^1 of 2 tests differ by Split/);
  assert.match(sentence.text, /leak/);
  const plots = section.blocks.find((b) => b.kind === 'plots').plots;
  assert.equal(plots.length, 1, 'the tests that differ, across the slide');
  assert.equal(plots[0].spec.chart, 'box', 'one test: its box plot by group');
  assert.match(section.blocks.find((b) => b.kind === 'text' && /^Yield by Split/.test(b.text)).text, /^Yield by Split: [AB] [\d.]+%, [AB] [\d.]+%\.$/);
  // The printed Summary report keeps its tables.
  const printed = lotReportOf(maps, { sections: ['group-comparison'] }).parts[0].sections.find((s) => s.id === 'group-comparison');
  assert.ok(printed.blocks.some((b) => b.kind === 'table'));
});

test('a presentation leaves out rows that say nothing and counts them, and lets the yield chart stand for the yield table', () => {
  const maps = splitLot();
  const cap = lotReportOf(maps, { sections: ['capability'], presentation: true }).parts[0].sections.find((s) => s.id === 'capability');
  assert.equal(cap.blocks[0].rows.length, 1, 'only the test with limits');
  assert.match(cap.blocks.at(-1).text, /^1 test without both limits is not shown/);
  const printed = lotReportOf(maps, { sections: ['capability'] }).parts[0].sections.find((s) => s.id === 'capability');
  assert.deepEqual(printed.blocks, cap.blocks, 'the Summary report shows the same rows and note');
  const yieldSection = (o) => lotReportOf(maps, { sections: ['wafer-yield'], ...o }).parts[0].sections.find((s) => s.id === 'wafer-yield');
  assert.ok(!yieldSection({ presentation: true, charts: ['card-yield'] }).blocks.some((b) => b.kind === 'table'));
  const own = yieldSection({ presentation: true });
  assert.ok(!own.blocks.some((b) => b.kind === 'table') && own.blocks.some((b) => b.kind === 'plots'), 'without Insights\u2019 chart, one drawn for the section');
  assert.ok(yieldSection({}).blocks.some((b) => b.kind === 'table'), 'the Summary report keeps the table');
});

test('a slide’s title is a name, its detail on a line under it; a part’s divider names only what sets it apart', async () => {
  const { splitTitle } = await import('../dist/packages/stats/reportDeck.js');
  assert.deepEqual(splitTitle('Hard bin breakdown — share of 4,199 dies'), { title: 'Hard bin breakdown', subtitle: 'Share of 4,199 dies' });
  assert.deepEqual(splitTitle('Test sites'), { title: 'Test sites' });
  assert.deepEqual(splitTitle('Test report — iddq_uA, Lot L1'), { title: 'Test report', subtitle: 'iddq_uA, Lot L1' }, 'a name keeps its case');
  assert.deepEqual(splitTitle('Test value map — vth'), { title: 'Test value map', subtitle: 'vth' });
  const maps = buildLot({ name: 'present:temps', wafers: 4, baseRate: 0.05 })
    .map((m, i) => ({ ...m, wafer: { ...m.wafer, metadata: { ...m.wafer.metadata, temperature: i < 2 ? 25 : 85 } } }));
  const slides = layoutReportSlides(lotReportOf(maps, { title: 'What stands out — Lot X' }), { now: 'n', libraryVersion: '9' }).slides;
  assert.deepEqual(slides.filter((s) => s.kind === 'divider').map((s) => [s.title, s.subtitle]), [
    ['Temperature 25', 'Part 1 of 2 · 2 wafers · Lot present:temps'], ['Temperature 85', 'Part 2 of 2 · 2 wafers · Lot present:temps'],
  ]);
  const title = slides[0];
  assert.equal(title.title, 'What stands out');
  assert.equal(title.subtitle, 'Lot X');
});

test('in a load split in several, a chart made for a part is drawn over that part’s wafers, under a name of its own', () => {
  const maps = splitLot().map((m, i) => ({ ...m, wafer: { ...m.wafer, metadata: { ...m.wafer.metadata, temperature: i < 4 ? 25 : 85 } } }));
  const doc = lotReportOf(maps, { sections: ['group-comparison'], presentation: true });
  const plots = doc.parts.flatMap((p) => p.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'plots' ? b.plots : []))));
  assert.ok(plots.length >= 2);
  assert.equal(new Set(plots.map((p) => p.key)).size, plots.length, 'every chart its own name');
  assert.deepEqual([...new Set(plots.map((p) => p.wafers.join(',')))].sort(), ['0,1,2,3', '4,5,6,7']);
});

// ── The slide contract, over every ready-made presentation ─────────────────────
// The rules that need no browser: at most 8 table rows on a slide, a slide's sentence at most two lines, no slide of
// notes alone, no table continued onto another slide, and what a slide leaves out described. The pixel rules (nothing
// past the foot, charts at their drawn size) are measured in a browser by the presentation scan.
test('every slide of every ready-made presentation keeps the slide contract', async () => {
  const { slideSentence } = await import('../dist/packages/stats/reportDeck.js');
  const lots = [
    buildLot({ name: 'contract:edge', wafers: 25, baseRate: 0.05, tests: 'both', signatures: [{ region: 'edge-ring', p: 0.6, bin: 5 }] }),
    splitLot(),
  ];
  for (const maps of lots) {
    for (const p of presentationPresets('lot')) {
      const doc = lotReportOf(maps, { ...(p.sections ? { sections: p.sections } : {}), charts: p.charts, maps: p.maps, topics: p.topics, items: p.items, presentation: true });
      const slides = layoutReportSlides(doc, { now: 'n', libraryVersion: '9', figureSrc: () => ({ src: 'data:x', width: 1100, height: 900 }) }).slides;
      for (const [i, s] of slides.entries()) {
        if (s.kind !== 'sections') continue;
        const where = `${maps[0].wafer.metadata.lot} ${p.key} slide ${i + 1}`;
        for (const pg of s.pages) {
          const items = pg.items;
          const rows = items.filter((it) => it.kind === 'table').reduce((n, t) => n + t.rows.length, 0);
          assert.ok(rows <= 8, `${where} ${pg.title}: ${rows} rows`);
          for (const it of items) if (it.kind === 'definitions') assert.ok(it.entries.length <= 16 && it.entries.every((e) => e.value.length <= 80), `${where} ${pg.title}: too many or too long fields`);
          assert.ok(!items.length || !items.every((it) => it.kind === 'text' && it.style !== 'headline'), `${where} ${pg.title}: notes alone`);
          for (const it of items) if (it.kind === 'text' && it.style === 'headline') assert.equal(slideSentence(it.text), it.text, `${where}: a sentence over two lines`);
          if (pg.title.endsWith('(continued)')) assert.ok(!items.some((it) => it.kind === 'table'), `${where} ${pg.title}: a table continued`);
        }
      }
    }
  }
});
