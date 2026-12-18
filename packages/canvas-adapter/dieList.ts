// Reusable die-list table: one row per die (site/index, position, hard/soft
// bin, per-test values, metadata) with CSV export. This is the general "show
// me the raw dies" view — used three ways:
//   1. In place of the map canvas for a wafer with NO positioned dies at all
//      (a wafer-shaped visual would misleadingly imply real spatial data).
//   2. The "+N dies without position data" expandable footer on a mixed
//      wafer's card, scoped to just the unpositioned subset.
//   3. A general per-wafer/lot toggle, for any wafer — exact values are
//      often easier to read as a table than picked off a coloured map.
//
// Deliberately NOT a wafer-shaped visual (no mosaic-of-tiles) even for case 1
// — a colour-coded grid risks being misread as real spatial layout by a user
// skimming quickly, which is the whole reason this exists instead of that.

import { requireRingCount } from '../core/ringCount.js';
import type { Die } from '../core/dies.js';
import { hasPosition, isPositionedDie } from '../core/dies.js';
import { testsPresent, testValue } from '../core/dieTable.js';
import { DIE_REGIONS, DIE_REGION_KEYS } from '../stats/dieRegions.js';
import type { Wafer } from '../core/index.js';
import { isParametricTest, getTestPassStatus, type MetadataFieldDef, type TestDef } from '../renderer/buildWaferMap.js';
import type { WaferMetadata } from '../core/metadata.js';
import { resolveMetadataColumns, type MetadataKeySelection } from '../stats/metadataColumns.js';
import type { FacetCuration } from '../stats/facets.js';
import { LEADING, TRACKING, wireControlHover, controlStyle, SPACE, RADIUS, FONT, CLR, type SaveTextHandler } from './toolbar.js';
import { exportCsv, type CsvCell } from './tableExport.js';
import { fmt as fmtValue } from '../renderer/fmt.js';
import { testLabel, markedTestLabel, derivedFields, derivedKeyText, derivedTestSource, isDerivedTest, DERIVED_KEY } from '../renderer/testLabel.js';

/** A column header: the test's label, then its unit in brackets when it has one. */
const withUnit = (label: string, unit: string | undefined): string => (unit ? `${label} (${unit})` : label);

/** Display preferences for the built-in die-list table. Everything here is a
 *  choice about what to show; the *data* it acts on (wafer metadata, metadata
 *  field definitions) is supplied by the library from its own build result
 *  when reached through `renderWaferMap`'s `RenderOptions.dieList` — never by
 *  the host substituting its own, so an export can't be handed the wrong
 *  identity data by mistake. */
export interface DieListDisplayOptions {
  /**
   * Show a "Data tables" button inside the Summary panel (`renderWaferMap`)
   * / lot Summary panel (`renderWaferGallery`) that opens this wafer's — or,
   * in the gallery, the whole lot's — tables in a modal: Statistics and Dies
   * (and, for a lot, Wafers), each with Export CSV and Copy. The Dies table is
   * virtual, so `maxRows` does not apply to it. Works whether or not Insights
   * is enabled. **Default
   * `true`** — set `enabled: false` to hide it. Requires a Summary panel to
   * be reachable at all (`RenderOptions.summaryPanel` / `GalleryOptions.summaryPanel`),
   * since that panel is this link's only home; irrelevant otherwise.
   *
   * Has no effect on the coordinate-less map replacement or the "+N dies
   * without position" footer, both of which show a die list unconditionally
   * regardless of this flag — those exist because there is literally nothing
   * else to show, not as an opt-in extra. The rest of this options object
   * (column selection, `maxRows`, …) is shared by those two surfaces and the modal's Dies table
   * (which ignores `maxRows`).
   */
  enabled?: boolean;
  /**
   * `die.metadata` keys to show as columns. Default `'auto'` — every key
   * present on any die, deterministically ordered. `'none'` omits them; an
   * explicit array pins both the set and the order.
   *
   * Unlike `metadataFields` (which gates the `'metadata'` PLOT mode, where a
   * key must be categorical enough for a legend), a table column has no
   * cardinality limit — one cell per die, whatever the value — so this
   * defaults to on. An export that silently drops host data is worse than a
   * wide one.
   */
  metadataColumns?: MetadataKeySelection;
  /**
   * Where wafer-level metadata (lot, wafer id, product, …) appears.
   *  - `'csv'` (default): CSV only. It is constant down every row, so on
   *    screen it is pure noise beside the metadata badge that already shows
   *    it — but a CSV travels alone, and per-row identity is what lets
   *    several exports be concatenated and pivoted later.
   *  - `'both'`: also as table columns.
   *  - `'none'`: omitted entirely.
   */
  waferMetadataColumns?: 'csv' | 'both' | 'none';
  /**
   * Cap the number of rows **rendered** in the DOM. Default `50_000`. The CSV
   * export is never capped — it always contains every die — and a footer
   * states the truncation explicitly when it applies, since a silently
   * truncated view is exactly the kind of unlabelled filtered population
   * this library's own display rules forbid.
   *
   * Exists because this table has no virtualisation: each row is real DOM.
   * At lot scale (a quarter-million dies is a realistic STDF batch) an
   * unbounded table is tens of seconds and several hundred MB before any
   * metadata column is added. Set `0` to skip the table entirely and offer
   * only the CSV export.
   */
  maxRows?: number;
  /**
   * Cap the scrolling table at this CSS length instead of letting it fill.
   *
   * Default (omitted) is **fill**: the table grows to consume whatever height
   * its container gives it (`flex: 1; min-height: 0`), which is what every
   * in-library caller wants — a card overlay, a footer panel and a resizable
   * modal all have a definite height, and a fixed cap left a short table
   * floating in a half-empty box. In a container with NO definite height the
   * table simply renders at its natural full length and the host page
   * scrolls; set this if that isn't wanted (e.g. mounting a 10k-row list
   * directly into a long document).
   */
  maxHeight?: string;
}

export interface DieListOptions extends DieListDisplayOptions {
  /** Heading text. Default: `Die list (N)`. */
  title?: string;
  /** The host's own names for wafer attributes, so a wafer-metadata column is headed as Group by and the plots name it. */
  attributes?: Record<string, FacetCuration>;
  /** Optional note shown under the heading, e.g. explaining why this replaced the map. */
  note?: string;
  /** Host hook for "Export CSV" — see `saveTextFile` (toolbar.ts). */
  onSaveText?: SaveTextHandler;
  /**
   * Extra leading column, e.g. a wafer-id label for a lot-level combined
   * list spanning multiple wafers. `get(die)` returning `undefined` renders
   * an empty cell for that row.
   */
  extraColumn?: { label: string; get: (die: Die) => string | undefined };
  /**
   * Each die's part-average-testing verdict (`stats/pat.ts`) and, for an outlier, the tests that put it outside, as
   * two columns after Soft bin. Offered only for whole wafers: PAT limits are set from every die of a wafer.
   */
  patColumns?: { verdict: (die: Die) => string | undefined; tests: (die: Die) => string; anyOutlier: boolean };
  /**
   * Per-die wafer lookup for Ring/Quadrant classification. A single-wafer
   * caller passes a constant `() => wafer`; the lot-pooled combined list
   * (multiple wafers in one export) passes a per-die lookup, since a die
   * carries no wafer identity of its own — see `renderLotSummaryContent`'s
   * `waferByDie`. Omitted or returning `undefined` for a die (unpositioned,
   * or wafer unknown) leaves that die's Ring/Quadrant cells blank. If no die
   * in the export resolves a wafer, the columns are omitted entirely rather
   * than shown empty.
   */
  getWafer?: (die: Die) => Wafer | undefined;
  /** Ring count for classification — must match the value the rest of this
   *  wafer/lot's analysis used (`analyzeWaferMap`/`analyzeWaferLot`'s
   *  `ringCount`), so a die's "Ring 2" here always means the same region a
   *  Ring finding elsewhere names. Default `4`, matching that default. */
  ringCount?: number;
  /** Wafer-level metadata for this population, e.g. `WaferMapResult.metadata`. */
  waferMetadata?: WaferMetadata;
  /** Label/order hints for die metadata columns, e.g. `WaferMapResult.metadataFields`. */
  metadataFields?: MetadataFieldDef[];
  /**
   * Document to build elements and inject the shared `<style>` block into.
   * Default `document`. Pass the anchor's `ownerDocument` when the table may
   * be mounted into a different document than the bare global — e.g. a
   * gallery card detached into its own popup window — otherwise the table's
   * cells build in the wrong document and the injected font-size rule never
   * reaches the document the table actually renders in.
   */
  ownerDocument?: Document;
}

const DEFAULT_MAX_ROWS = 50_000;

// Tracked per-document, not as a single module-level flag: a gallery card
// detached into its own popup window has its own `document`, and a flag
// keyed only to "have we ever injected this anywhere" would leave that
// popup's <head> without the rule — its table then falls back to the
// browser's default (larger) table font instead of the intended 11px.
const stylesInjectedInto = new WeakSet<Document>();

/** One scoped `<style>` block for die-list cells, shared by every table
 *  instance, instead of an inline style object per `<td>`/`<th>`. At lot
 *  scale (hundreds of thousands of dies) that is the difference between one
 *  style recalculation and one Object.assign per cell — a real cost when the
 *  table already has no virtualisation. CLR's tokens are `var(--wmap-*, …)`
 *  strings, so they resolve identically in a stylesheet rule as inline.
 *  Injected into `doc` specifically — see `stylesInjectedInto`'s comment. The selectors name the table element so that
 *  they outrank the host reset (hostReset.ts). A row is 24px: `line-height` 15px, 4px above and below, a 1px rule. */
export function ensureStylesInjected(doc: Document): void {
  if (stylesInjectedInto.has(doc)) return;
  stylesInjectedInto.add(doc);
  const style = doc.createElement('style');
  style.textContent = `
    table.wmap-dielist-table.wmap-dielist-table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
    table.wmap-dielist-table .wmap-dielist-th {
      text-align: left; padding: 4px 8px; line-height: 15px; position: sticky; top: 0;
      background: ${CLR.panelBg}; color: ${CLR.label}; font-weight: 600;
      border-bottom: 1px solid ${CLR.menuBorder}; white-space: nowrap;
    }
    table.wmap-dielist-table .wmap-dielist-td {
      padding: 4px 8px; line-height: 15px; color: ${CLR.text};
      border-bottom: 1px solid ${CLR.menuBorder}; white-space: nowrap;
    }
  `;
  doc.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  styles?: Partial<CSSStyleDeclaration>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (styles) Object.assign(e.style, styles);
  if (text !== undefined) e.textContent = text;
  return e;
}

// Separate numeric X/Y columns, not a single "(x, y)" cell — a bracketed pair
// is fine to read on screen but is exactly the kind of value that forces an
// extra parsing step (or breaks outright) when the CSV is opened in Excel,
// pandas, or any other tool expecting one number per cell.
function xLabel(die: Die): string {
  return hasPosition(die) ? String(die.x) : '';
}
function yLabel(die: Die): string {
  return hasPosition(die) ? String(die.y) : '';
}
function partIdLabel(die: Die): string {
  return die.partId === undefined ? '' : String(die.partId).trim();
}
function dieNumberLabel(die: Die): string {
  return die.dieNumber === undefined ? '' : String(die.dieNumber);
}

/**
 * Test columns to show: parametric `testDefs` when supplied (functional
 * tests carry no measured value, so they're excluded — same rule
 * `summaryPanel.ts`'s test-value table uses), otherwise every test number
 * discovered across the given dies' `testValues`.
 */
/**
 * Test columns for the die list — parametric AND functional.
 *
 * Functional tests used to be filtered out here, copying the rule that keeps them
 * out of parametric *statistics* (a mean of a pass/fail outcome is meaningless).
 * That rule does not apply to a raw per-die dump: this table is where you go to
 * answer "why did die (3,1) fail?", and the tester's functional verdict is often
 * the answer. The column builder below already knew how to render a verdict — it
 * simply never received a functional test to render.
 */
function resolveTestColumns(dies: Die[], testDefs: TestDef[] | undefined): TestDef[] {
  // `undefined` means nobody described any tests, and discovering bare numbers
  // from the dies is the right fallback. An empty ARRAY means the caller
  // reconciled a multi-file population and kept nothing — the files disagree
  // about every test number — and discovering them back would list a column per
  // withheld test, filled with values from different measurements stacked in
  // one column. Same distinction `buildDataModeEntries` makes.
  if (testDefs !== undefined) {
    return testDefs.filter(d => d.testNumber !== undefined);
  }
  return testsPresent(dies, 'values').map(tn => ({ testNumber: tn, name: testLabel(undefined, tn) }));
}

/**
 * One column per die region the population can place a die in (ring, quadrant, reticle cell, reticle shot), read from the
 * one definition of them (`stats/dieRegions.ts`). A die with no position, or on a wafer that cannot place it, is left blank
 * by the column's own `get`, like every other spatial column. Needs `options.getWafer`: a table with no wafer geometry has
 * no region columns at all.
 */
function resolveRegionColumns(
  dies: Die[],
  getWafer: ((die: Die) => Wafer | undefined) | undefined,
  options: { ringCount?: number },
): DieColumn[] {
  if (!getWafer) return [];
  // Only a table that places dies in rings needs a ring count; one with no wafer geometry has no region column at all.
  const ringCount = requireRingCount(options, 'the die list');
  const columns: DieColumn[] = [];
  for (const key of DIE_REGION_KEYS) {
    const region = DIE_REGIONS[key];
    const ctxOf = (die: Die) => ({ wafer: getWafer(die), ringCount });
    // Judged on the dies themselves: a region with a value for no die is not a column.
    if (!dies.some(d => isPositionedDie(d) && region.valueOf(d, ctxOf(d)) !== undefined)) continue;
    // A value is placed once per die however often the table asks (sorting and drawing both read it).
    const memo = new Map<Die, string>();
    const value = (d: Die) => {
      let v = memo.get(d);
      if (v === undefined) { v = region.valueOf(d, ctxOf(d)) ?? ''; memo.set(d, v); }
      return v;
    };
    columns.push({
      label: region.label,
      // The screen says "Ring 2"; a file carries the bare number a spreadsheet can sort and filter.
      get: value,
      ...(region.rawOf ? { csvGet: (d: Die) => region.rawOf!(d, ctxOf(d)) ?? '' } : {}),
    });
  }
  return columns;
}

export type DieColumn = {
  label: string;
  /** CSV header when it must differ from the on-screen one — a derived test's
   *  column, where the screen shows the † mark and the file, which has no key
   *  to explain a glyph, states what it was derived from. */
  csvLabel?: string;
  get: (die: Die) => string;
  /** CSV rendering when it must differ from the on-screen cell — see the test
   *  columns, where the screen shows `300 mV` and the file a bare `300`. */
  csvGet?: (die: Die) => CsvCell;
  csvOnly?: boolean;
  /** Drawn on screen but left out of the CSV — for a column that has another place in the file (`Die #`). */
  screenOnly?: boolean;
  /** Set on a test's column — what the long-format export (one row per die per test) unpivots. */
  test?: TestDef;
};

/** The columns of a die table — what the screen shows, and (where it differs)
 *  what the file carries — for `dies`. Shared by the die-list modal and the Data
 *  tab's Dies view, so the two cannot describe a die differently. */
export function resolveDieColumns(
  dies: Die[],
  testDefs: TestDef[] | undefined,
  options: DieListOptions = {},
): { columns: DieColumn[]; visibleColumns: DieColumn[]; testColumns: TestDef[]; truncatedKeys: string[] } {
  const testColumns = resolveTestColumns(dies, testDefs);
  const regionColumns = resolveRegionColumns(dies, options.getWafer, options);
  // applyEdgeExclusion (buildWaferMap.ts) only ever stamps `edgeExcluded: true`
  // on the dies it excludes — an included die is left untouched, never set to
  // `false` — so "no die here is true" is the only signal available and is
  // treated as "the column has nothing to add" (whether the feature was never
  // configured, or was configured but nothing on this population tripped it).
  const hasEdgeExcluded = dies.some(d => d.edgeExcluded === true);
  // The part ID names a row where the file gave one. With no die positioned, X and Y are empty down the whole table: the
  // screen leaves them out, and the file keeps them so its layout does not depend on the data.
  const hasPartId = dies.some(d => partIdLabel(d) !== '');
  const noPositions = !dies.some(hasPosition);
  // A die with no position is named by its number in the input, drawn beside the part ID, which can repeat. The screen shows
  // the column only when such a die is listed; the file always has it, after the fixed columns, so its layout does not depend
  // on the data (a script that reads by header or by place meets the same columns every time).
  const hasUnpositioned = dies.some(d => !hasPosition(d));

  // Built-in labels a metadata key must not silently collide with. Test
  // columns are resolved before this, so their names are already known.
  // Ring/Quadrant/Edge excluded are reserved unconditionally (not just when
  // shown this run) so a metadata key with one of these names always gets
  // disambiguated the same way, instead of column-naming depending on
  // whether this particular export happens to populate them.
  const reservedLabels = [
    ...(options.extraColumn ? [options.extraColumn.label] : []),
    'Part ID', 'Die #', 'X', 'Y', ...DIE_REGION_KEYS.map(k => DIE_REGIONS[k].label), 'Edge excluded', 'Site', 'Hard bin', 'Soft bin', 'PAT', 'PAT tests',
    ...testColumns.map(td => withUnit(testLabel(td, td.testNumber), td.unit)),
  ];

  const { columns: metaColumns, truncatedKeys } = resolveMetadataColumns({
    dies,
    waferMetadata: options.waferMetadata,
    metadataFields: options.metadataFields,
    dieKeys: options.metadataColumns,
    waferKeys: options.waferMetadataColumns === 'none' ? 'none' : undefined,
    waferPlacement: options.waferMetadataColumns ?? 'csv',
    reservedLabels,
    curation: options.attributes,
  });


  const columns: DieColumn[] = [
    ...(options.extraColumn ? [{ label: options.extraColumn.label, get: (d: Die) => options.extraColumn!.get(d) ?? '' }] : []),
    { label: 'Part ID', get: partIdLabel, csvOnly: !hasPartId },
    ...(hasUnpositioned ? [{ label: 'Die #', get: dieNumberLabel, screenOnly: true }] : []),
    { label: 'X', get: xLabel, csvOnly: noPositions },
    { label: 'Y', get: yLabel, csvOnly: noPositions },
    ...regionColumns,
    ...(hasEdgeExcluded ? [{ label: 'Edge excluded', get: (d: Die) => d.edgeExcluded ? 'Yes' : 'No' }] : []),
    { label: 'Site', get: (d) => d.siteNum !== undefined ? String(d.siteNum) : '' },
    { label: 'Hard bin', get: (d) => d.hbin !== undefined ? String(d.hbin) : '' },
    { label: 'Soft bin', get: (d) => d.sbin !== undefined ? String(d.sbin) : '' },
    ...(options.patColumns ? [
      { label: 'PAT', get: (d: Die) => options.patColumns!.verdict(d) ?? '' },
      ...(options.patColumns.anyOutlier ? [{ label: 'PAT tests', get: (d: Die) => options.patColumns!.tests(d) }] : []),
    ] : []),
    { label: 'Die #', get: dieNumberLabel, csvOnly: true },
    ...testColumns.map((td) => {
      const functional = !isParametricTest(td);
      return {
        test: td,
        // Unit in the HEADER, not repeated in every cell of the CSV. The
        // on-screen cell keeps its SI-formatted value (`300 mV`), which reads
        // well; the CSV emits the bare stored number, because a column of
        // "300 mV" strings is text to a spreadsheet and cannot be summed,
        // plotted or filtered — and per-value SI scaling can even put "300 mV"
        // and "1.2 V" in the same column.
        label: withUnit(markedTestLabel(td, td.testNumber), td.unit),
        ...(isDerivedTest(td) ? {
          csvLabel: `${withUnit(testLabel(td, td.testNumber), td.unit)} [derived from ${derivedTestSource(td) ?? DERIVED_KEY}]`,
        } : {}),
        get: (d: Die) => {
          // A functional test has no measured value; its verdict is the result.
          // getTestPassStatus is the only sanctioned read path — it owns the
          // legacy 0/1-in-testValues form, which a raw `testPass` lookup would
          // have printed as a bare "1".
          if (functional) {
            const p = getTestPassStatus(d, td.testNumber, td);
            return p === undefined ? '' : (p ? 'PASS' : 'FAIL');
          }
          const v = testValue(d, td.testNumber);
          if (v !== undefined) return fmtValue(v, td.unit);
          const p = getTestPassStatus(d, td.testNumber, td);
          return p === undefined ? '' : (p ? 'PASS' : 'FAIL');
        },
        csvGet: (d: Die) => {
          if (functional) {
            const p = getTestPassStatus(d, td.testNumber, td);
            return p === undefined ? '' : (p ? 'PASS' : 'FAIL');
          }
          const v = testValue(d, td.testNumber);
          // The stored number itself, at full precision (core/tableCsv.ts) — not
          // the screen's four-figure formatting.
          if (v !== undefined) return v;
          const p = getTestPassStatus(d, td.testNumber, td);
          return p === undefined ? '' : (p ? 'PASS' : 'FAIL');
        },
      };
    }),
    ...metaColumns.map((c) => ({ label: c.label, get: c.get, csvOnly: c.csvOnly })),
  ];
  // `columns` is the file's order; the screen's differs only where a column has a place of its own in each.
  const visibleColumns = columns.filter((c) => !c.csvOnly);
  return { columns: columns.filter((c) => !c.screenOnly), visibleColumns, testColumns, truncatedKeys };
}

/**
 * Build a scrollable die-list table + "Export CSV" button. Returns `null`
 * when `dies` is empty (nothing to show).
 */
export function buildDieListSection(
  dies: Die[],
  testDefs: TestDef[] | undefined,
  options: DieListOptions = {},
): HTMLDivElement | null {
  if (!dies.length) return null;
  const doc = options.ownerDocument ?? document;
  ensureStylesInjected(doc);

  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const truncatedRowCount = Math.max(0, dies.length - maxRows);
  const visibleDies = truncatedRowCount > 0 ? dies.slice(0, maxRows) : dies;

  // flex:1;minHeight:0 (never height:100% — see the cross-platform CSS rules
  // in tsmap's CLAUDE.md; WebView2 is strict where WebKitGTK is lenient) so
  // this stretches when its parent is a definite-height flex column, and
  // falls back to natural height otherwise.
  // minWidth:0 alongside minHeight:0 — BOTH are required. A flex item's default
  // `min-width: auto` refuses to shrink below its content's intrinsic minimum,
  // and every cell here is `white-space: nowrap`, so with many/long test-name
  // columns that minimum is the table's full width. Without this the section
  // stretches past the modal (clipped by its overflow:hidden), which drags the
  // scroll container's own vertical scrollbar off the right-hand edge — the
  // table then looks unscrollable, showing only a stray horizontal scrollbar.
  const outer = el(doc, 'div', {
    display: 'flex', flexDirection: 'column', gap: SPACE.md,
    flex: '1', minHeight: '0', minWidth: '0',
  });

  // flexShrink:0 on the fixed-height rows around the table, so the table is
  // the only thing that absorbs (or gives up) space when the box resizes.
  const headerRow = el(doc, 'div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: '0' });
  headerRow.appendChild(el(doc, 'div', {
    fontSize: FONT.body, fontWeight: '600', letterSpacing: TRACKING, textTransform: 'uppercase', color: CLR.label,
  }, options.title ?? `Die list (${dies.length})`));

  const exportBtn = el(doc, 'button', {
    fontSize: FONT.body, padding: '3px 8px', borderRadius: RADIUS.control,
    ...controlStyle('outlined'), background: CLR.menuBg,
  }, 'Export CSV');
  exportBtn.type = 'button';
  wireControlHover(exportBtn);
  headerRow.appendChild(exportBtn);
  outer.appendChild(headerRow);

  if (options.note) {
    outer.appendChild(el(doc, 'div', { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base, flexShrink: '0' }, options.note));
  }

  const { columns, visibleColumns, testColumns, truncatedKeys } = resolveDieColumns(dies, testDefs, options);

  // The key for the † on any derived test column, with each one's expression.
  const derivedKey = derivedKeyText(testColumns.map(td => ({ label: markedTestLabel(td, td.testNumber), ...derivedFields(td) })));
  if (derivedKey) {
    outer.appendChild(el(doc, 'div', { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base, flexShrink: '0' }, derivedKey));
  }

  const scrollWrap = el(doc, 'div', {
    // minWidth:0 for the same reason as `outer` above — this is the element
    // that must actually stay modal-width so its own scrollbars stay reachable.
    overflow: 'auto', flex: '1', minHeight: '0', minWidth: '0',
    border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control,
    ...(options.maxHeight ? { maxHeight: options.maxHeight } : {}),
  });
  const table = doc.createElement('table');
  table.className = 'wmap-dielist-table';
  table.setAttribute('aria-label', options.title ?? `Die list (${dies.length} dies)`);

  const thead = el(doc, 'thead');
  const headRow = el(doc, 'tr');
  for (const col of visibleColumns) {
    const th = doc.createElement('th');
    th.className = 'wmap-dielist-th';
    th.scope = 'col';
    th.textContent = col.label;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el(doc, 'tbody');
  for (const die of visibleDies) {
    const row = el(doc, 'tr');
    for (const col of visibleColumns) {
      const td = doc.createElement('td');
      td.className = 'wmap-dielist-td';
      td.textContent = col.get(die);
      row.appendChild(td);
    }
    tbody.appendChild(row);
  }
  table.appendChild(tbody);
  scrollWrap.appendChild(table);
  outer.appendChild(scrollWrap);

  // A rendered-but-truncated population, or metadata keys dropped by the
  // discovery cap, must be stated — an unlabelled partial view is exactly
  // what this library's own display rules forbid elsewhere (e.g. lot-stack
  // labelling, warning banners).
  if (truncatedRowCount > 0 || truncatedKeys.length > 0) {
    const parts: string[] = [];
    if (truncatedRowCount > 0) {
      parts.push(
        `Showing the first ${maxRows.toLocaleString()} of ${dies.length.toLocaleString()} dies. ` +
        `The CSV export contains all ${dies.length.toLocaleString()}.`,
      );
    }
    if (truncatedKeys.length > 0) {
      parts.push(`${truncatedKeys.length} further metadata field${truncatedKeys.length === 1 ? '' : 's'} not shown.`);
    }
    outer.appendChild(el(
      doc,
      'div',
      { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base, flexShrink: '0' },
      parts.join(' '),
    ));
  }

  exportBtn.addEventListener('click', () => {
    if (exportBtn.disabled) return;
    const idleText = exportBtn.textContent;
    const pending = exportCsv(
      columns.map((c) => ({ header: c.csvLabel ?? c.label, get: c.csvGet ?? c.get })),
      dies, 'die-list.csv', options.onSaveText,
      {
        // A big lot takes seconds: say so on the button, and refuse a second click.
        onProgress: (written, total) => {
          exportBtn.textContent = total ? `Exporting ${Math.floor((100 * written) / total)}%` : `Exporting ${written.toLocaleString()} rows`;
        },
      },
    );
    if (!pending) return;
    exportBtn.disabled = true;
    exportBtn.setAttribute('aria-busy', 'true');
    void pending.catch(() => { /* the host reports a failed save; the button just comes back */ }).finally(() => {
      exportBtn.disabled = false;
      exportBtn.removeAttribute('aria-busy');
      exportBtn.textContent = idleText;
    });
  });

  return outer;
}
