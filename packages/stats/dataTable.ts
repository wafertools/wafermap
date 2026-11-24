// A table of rows, as the population a plot reads. Wafers are what it was made for; any rows will do.
//
// A host that keeps only summaries (a product, a lot, a wafer, a date and how many dies fell in each bin) has no dies
// to hand to the plot builder. This turns such a table into plot items whose dies are placeholders: one per row and
// outcome, carrying the outcome and the number of items it stands for (`dieWeight`). Every plot then resolves as it
// does over real dies, with every yield and count adding those numbers, so a bar of bin shares per lot or a pooled
// yield per product is the figure the dies themselves would give.
//
// The columns can be anything: a category (a region, a channel, a date) or a number (revenue). The outcome counts are
// optional: a table of orders with a revenue column and no counts charts sums, means and counts of rows. A table that
// has them (orders on time, late, cancelled; dies in each bin) also gets shares and a pass rate. `words` says what the
// rows, their items and the outcome are called, so nothing on screen says wafer where the rows are something else.
//
// The table is column-oriented, the shape a database or a Parquet reader returns, so no row object is built per row.
// Pure, no DOM.

import type { Die } from '../core/dies.js';
import type { WaferMetadata } from '../core/metadata.js';
import type { PlotItem } from './plotData.js';
import { WAFER_WORDS, resolveWords, type PlotWords, type PlotWordsInput } from './plotWords.js';

/** One column of the table: a value per row, missing as `null` or `undefined`. */
export type DataTableColumn = ArrayLike<string | number | Date | null | undefined>;

/**
 * A table of rows, one array per column, for the plots tab over a table.
 * @experimental May change or be removed without notice.
 */
export interface DataTable {
  /**
   * Columns by name: product, lot, wafer, a date, a region, a revenue. Each is a category or a number a plot can use,
   * and all have one value per row. The row's own name is the column given by `labelField`.
   */
  fields: Record<string, DataTableColumn>;
  /** The column that names each row. Absent, or absent from `fields`: "Wafer 1", "Wafer 2"… */
  labelField?: string;
  /**
   * How many items fell in each outcome (dies in each hard bin; orders on time, late, cancelled), one array per
   * outcome with a count per row. The key is the outcome's number. A missing count is none. Optional: without it the
   * table has columns only, and no field offers a yield or a number of items.
   */
  outcomes?: Record<string, ArrayLike<number | bigint | string | null | undefined>>;
  /** The outcomes that count as good (the passing bins). Required with `outcomes`: a table has no default to judge a row by. */
  goodOutcomes?: readonly number[];
  /** What the rows, their items and the outcome are called, over the wafer words. */
  words?: PlotWordsInput;
  /** Names for outcomes by number, in place of "Bin 3": `{ 1: 'On time', 2: 'Late' }`. */
  outcomeNames?: Readonly<Record<string | number, string>>;
}

export interface DataTableResult {
  /** The plot items, one per row, or empty when the table cannot be read. */
  items: PlotItem[];
  /** Why the table cannot be read, each naming the column. Empty when `items` is usable. */
  issues: string[];
  /** The words the plots over this table say their data in: the plain wafer words unless the table says otherwise. */
  words: PlotWords;
}

/** An outcome column's name: its number written plainly (no leading zeros), so the number and the name agree. */
const BIN_KEY = /^(0|[1-9]\d*)$/;

/** The bins of a table in words, in numeric order, for a message. */
const binListText = (bins: readonly string[]): string => {
  const sorted = bins.map(Number).sort((a, b) => a - b);
  return sorted.length > 8 ? `${sorted.slice(0, 8).join(', ')} and ${sorted.length - 8} more` : sorted.join(', ');
};

/**
 * A count as the table gives it: a whole number, or its text or bigint form, which is how a database driver hands back a
 * `count(*)`. `undefined` for anything that is not a whole number of 0 or more.
 */
function countOf(v: number | bigint | string): number | undefined {
  const n = typeof v === 'bigint' ? Number(v) : typeof v === 'string' ? (/^\s*\d+\s*$/.test(v) ? Number(v) : NaN) : v;
  return Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : undefined;
}

/** A table has no die positions, so no ring is ever drawn from it: its rows are one region. */
const NO_RINGS = 1;

/** A table with no outcome counts has no outcome to call good. */
const NO_PASS: readonly number[] = [];

/** The words of a table: its own, over the wafer words; with no outcome counts there are no items to count. */
function wordsOfTable(table: DataTable, hasBins: boolean): PlotWords {
  const given = table.words;
  const names = { ...(given?.outcomeNames ?? {}), ...(table.outcomeNames ?? {}) };
  const noItems = !hasBins && given?.item === undefined;
  if (!given && !table.outcomeNames && hasBins) return WAFER_WORDS;
  return resolveWords({ ...given, ...(noItems ? { item: null } : {}), ...(Object.keys(names).length ? { outcomeNames: names } : {}) });
}

/**
 * The plot items of a table, or the reasons it cannot be read. Validates, never throws: a column of the wrong length, an
 * outcome named by something other than a number, a count that is negative or not a number, two rows with one name, or
 * no good outcome.
 */
export function dataTableItems(table: DataTable): DataTableResult {
  const issues: string[] = [];
  const names = Object.keys(table.fields);
  const bins = Object.keys(table.outcomes ?? {});
  const hasBins = bins.length > 0;
  const w = wordsOfTable(table, hasBins);
  const fail = (): DataTableResult => ({ items: [], issues, words: w });
  const outcome = w.outcome.value.toLowerCase();
  const items = w.item?.many ?? 'items';
  if (names.length === 0 && !hasBins) { issues.push('The table has no columns'); return fail(); }

  // The number of rows: every column must agree.
  const lengths = new Map<number, string[]>();
  for (const [name, col] of Object.entries(table.fields)) (lengths.get(col.length) ?? lengths.set(col.length, []).get(col.length)!).push(name);
  for (const [bin, col] of Object.entries(table.outcomes ?? {})) (lengths.get(col.length) ?? lengths.set(col.length, []).get(col.length)!).push(`${outcome} ${bin}`);
  if (lengths.size > 1) {
    const parts = [...lengths.entries()].map(([n, cols]) => `${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` and ${cols.length - 3} more` : ''} ${n === 1 ? 'has 1 value' : `have ${n} values`}`);
    issues.push(`Every column needs one value per ${w.row.one}, but ${parts.join('; ')}`);
  }
  const rowCount = [...lengths.keys()][0] ?? 0;

  const good = table.goodOutcomes ?? NO_PASS;
  if (hasBins) {
    for (const bin of bins) if (!BIN_KEY.test(bin)) issues.push(`${w.outcome.value} "${bin}" is not a ${outcome} number: name each ${outcome} count column by its number (1, 2, 3…, with no leading zeros)`);
    if (good.length === 0) issues.push(`Say which ${outcome}s pass: a table has no default pass ${outcome}`);
    else for (const b of good) if (!Number.isInteger(b) || b < 0) issues.push(`Pass ${outcome} ${b} is not a ${outcome} number`);
  }
  if (table.labelField !== undefined && !(table.labelField in table.fields)) issues.push(`The label column "${table.labelField}" is not one of the columns`);
  if (issues.length) return fail();

  for (const bin of bins) {
    const col = table.outcomes![bin];
    for (let i = 0; i < rowCount; i++) {
      const v = col[i];
      if (v === null || v === undefined) continue;
      if (countOf(v) === undefined) {
        issues.push(`${w.outcome.value} ${bin}, ${w.row.one} ${i + 1}: ${JSON.stringify(v)} is not a count of ${items} (a whole number, 0 or more)`);
        break;
      }
    }
  }
  if (issues.length) return fail();

  // One row per wafer: two rows with one name would be drawn as one bar, their dies added together.
  const labelColumn = table.labelField !== undefined ? table.fields[table.labelField] : undefined;
  if (labelColumn) {
    const seen = new Map<string, number>();
    const repeated: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      const v = labelColumn[i];
      if (v === null || v === undefined || v === '') continue;
      const name = String(v);
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      if (n === 2) repeated.push(name);
    }
    if (repeated.length) {
      issues.push(`Each ${w.row.one} needs its own name in "${table.labelField}", but ${repeated.slice(0, 3).map(n => `"${n}"`).join(', ')}${repeated.length > 3 ? ` and ${repeated.length - 3} more` : ''} ${repeated.length === 1 ? 'is' : 'are'} used more than once. Name each ${w.row.one} by what makes it its own, such as its lot and its number together, for example "Lot 3_12"`);
    }
  }
  // Pass bins none of which has a column would make every row fail: far more likely a mistake than the data.
  if (hasBins && !good.some(b => bins.includes(String(b)))) {
    issues.push(`None of the pass ${outcome}s (${good.join(', ')}) has a column of counts, so every ${w.row.one} would show ${w.rate.toLowerCase()} of 0. The columns are ${outcome}s ${binListText(bins)}`);
  }
  if (issues.length) return fail();

  const labelCol = labelColumn;
  const binList = bins.map(Number).sort((a, b) => a - b);
  const out: PlotItem[] = [];
  for (let i = 0; i < rowCount; i++) {
    const dies: Die[] = [];
    for (const bin of binList) {
      const raw = table.outcomes![String(bin)][i];
      const n = raw === null || raw === undefined ? 0 : countOf(raw) ?? 0;
      if (!n) continue;
      // A placeholder: no position and no size, only the outcome and how many items it stands for.
      dies.push({ id: `${i}:${bin}`, width: 1, height: 1, hbin: bin, wmapCount: n } as Die);
    }
    const metadata: WaferMetadata = {};
    for (const [name, col] of Object.entries(table.fields)) {
      // The row's name is the row itself, not one of its attributes.
      if (name === table.labelField) continue;
      const v = col[i];
      if (v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v)) || (v instanceof Date && Number.isNaN(v.getTime()))) continue;
      // A date is read as its ISO text, which a plot knows as a date (a line's X, a bar's categories in time order).
      metadata[name] = v instanceof Date ? v.toISOString() : v;
    }
    const named = labelCol ? labelCol[i] : undefined;
    out.push({
      label: named === null || named === undefined || named === '' ? `${w.row.one[0].toUpperCase()}${w.row.one.slice(1)} ${i + 1}` : String(named),
      dies, waferIndex: i, metadata, passBins: good, ringCount: NO_RINGS,
    });
  }
  return { items: out, issues: [], words: w };
}
