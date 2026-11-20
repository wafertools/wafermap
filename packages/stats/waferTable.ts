// A table of wafers, one row each, as the population a plot reads.
//
// A host that keeps only wafer summaries (a product, a lot, a wafer, a date and how many dies fell in each bin) has no
// dies to hand to the plot builder. This turns such a table into plot items whose dies are placeholders: one per wafer
// and bin, carrying the bin and the number of dies it stands for (`dieWeight`). Every plot then resolves as it does over
// real dies, with every yield and count adding those numbers, so a bar of bin shares per lot or a pooled yield per
// product is the figure the dies themselves would give.
//
// The table is column-oriented, the shape a database or a Parquet reader returns, so no row object is built per wafer.
// Pure, no DOM.

import type { Die } from '../core/dies.js';
import type { WaferMetadata } from '../core/metadata.js';
import type { PlotItem } from './plotData.js';

/** One column of the table: a value per wafer, missing as `null` or `undefined`. */
export type WaferTableColumn = ArrayLike<string | number | Date | null | undefined>;

export interface WaferTable {
  /**
   * Wafer columns by name: product, lot, wafer, a date, any attribute. Each is a category or field a plot can use, and
   * all have one value per wafer. The wafer's own name is the column given by `labelField`.
   */
  fields: Record<string, WaferTableColumn>;
  /** The column that names each wafer. Absent, or absent from `fields`: "Wafer 1", "Wafer 2"… */
  labelField?: string;
  /**
   * Dies in each hard bin, one array per bin with a count per wafer. The key is the bin number. A missing count is no
   * dies. Dies are counted once: the counts of a wafer add up to the dies the table says it was tested on.
   */
  hardBins: Record<string, ArrayLike<number | null | undefined>>;
  /** The bins that pass. Required: a table has no default to judge a wafer by. */
  passBins: readonly number[];
}

export interface WaferTableResult {
  /** The plot items, one per wafer, or empty when the table cannot be read. */
  items: PlotItem[];
  /** Why the table cannot be read, each naming the column. Empty when `items` is usable. */
  issues: string[];
}

const BIN_KEY = /^\d+$/;

/** The bins of a table in words, in numeric order, for a message. */
const binListText = (bins: readonly string[]): string => {
  const sorted = bins.map(Number).sort((a, b) => a - b);
  return sorted.length > 8 ? `${sorted.slice(0, 8).join(', ')} and ${sorted.length - 8} more` : sorted.join(', ');
};

/** A table has no die positions, so no ring is ever drawn from it: its wafers are one region. */
const NO_RINGS = 1;

/**
 * The plot items of a wafer table, or the reasons it cannot be read. Validates, never throws: a column of the wrong
 * length, a bin name that is not a number, a count that is negative or not a number, or no pass bins.
 */
export function waferTableItems(table: WaferTable): WaferTableResult {
  const issues: string[] = [];
  const names = Object.keys(table.fields);
  const bins = Object.keys(table.hardBins);
  if (names.length === 0 && bins.length === 0) return { items: [], issues: ['The table has no columns'] };

  // The number of wafers: every column must agree.
  const lengths = new Map<number, string[]>();
  for (const [name, col] of Object.entries(table.fields)) (lengths.get(col.length) ?? lengths.set(col.length, []).get(col.length)!).push(name);
  for (const [bin, col] of Object.entries(table.hardBins)) (lengths.get(col.length) ?? lengths.set(col.length, []).get(col.length)!).push(`bin ${bin}`);
  if (lengths.size > 1) {
    const parts = [...lengths.entries()].map(([n, cols]) => `${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` and ${cols.length - 3} more` : ''} ${n === 1 ? 'has 1 value' : `have ${n} values`}`);
    issues.push(`Every column needs one value per wafer, but ${parts.join('; ')}`);
  }
  const rowCount = [...lengths.keys()][0] ?? 0;

  if (bins.length === 0) issues.push('The table has no bin counts: give the dies in each hard bin');
  for (const bin of bins) if (!BIN_KEY.test(bin)) issues.push(`Bin "${bin}" is not a bin number: name each bin count column by its number (1, 2, 3…)`);
  if (table.passBins.length === 0) issues.push('Say which bins pass: a table has no default pass bin');
  else for (const b of table.passBins) if (!Number.isInteger(b) || b < 0) issues.push(`Pass bin ${b} is not a bin number`);
  if (table.labelField !== undefined && !(table.labelField in table.fields)) issues.push(`The label column "${table.labelField}" is not one of the columns`);
  if (issues.length) return { items: [], issues };

  for (const bin of bins) {
    const col = table.hardBins[bin];
    for (let i = 0; i < rowCount; i++) {
      const v = col[i];
      if (v === null || v === undefined) continue;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || !Number.isInteger(v)) {
        issues.push(`Bin ${bin}, wafer ${i + 1}: ${JSON.stringify(v)} is not a count of dies (a whole number, 0 or more)`);
        break;
      }
    }
  }
  if (issues.length) return { items: [], issues };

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
      issues.push(`Each wafer needs its own name in "${table.labelField}", but ${repeated.slice(0, 3).map(n => `"${n}"`).join(', ')}${repeated.length > 3 ? ` and ${repeated.length - 3} more` : ''} ${repeated.length === 1 ? 'is' : 'are'} used more than once. Name a wafer by its lot and its number together, for example "Lot 3_12"`);
    }
  }
  // Pass bins none of which has a column would make every wafer fail: far more likely a mistake than the data.
  if (!table.passBins.some(b => bins.includes(String(b)))) {
    issues.push(`None of the pass bins (${table.passBins.join(', ')}) has a column of counts, so every wafer would show a yield of 0. The columns are bins ${binListText(bins)}`);
  }
  if (issues.length) return { items: [], issues };

  const labelCol = table.labelField !== undefined ? table.fields[table.labelField] : undefined;
  const binList = bins.map(Number).sort((a, b) => a - b);
  const items: PlotItem[] = [];
  for (let i = 0; i < rowCount; i++) {
    const dies: Die[] = [];
    for (const bin of binList) {
      const n = table.hardBins[String(bin)][i];
      if (!n) continue;
      // A placeholder: no position and no size, only the bin and how many dies it stands for.
      dies.push({ id: `${i}:${bin}`, width: 1, height: 1, hbin: bin, wmapCount: n } as Die);
    }
    const metadata: WaferMetadata = {};
    for (const [name, col] of Object.entries(table.fields)) {
      // The wafer's name is the wafer itself, not one of its attributes.
      if (name === table.labelField) continue;
      const v = col[i];
      // A date is read as its ISO text, which a plot knows as a date (a line's X, a bar's categories in time order).
      if (v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v)) || (v instanceof Date && Number.isNaN(v.getTime()))) continue;
      metadata[name] = v instanceof Date ? v.toISOString() : v;
    }
    const named = labelCol ? labelCol[i] : undefined;
    items.push({
      label: named === null || named === undefined || named === '' ? `Wafer ${i + 1}` : String(named),
      dies, waferIndex: i, metadata, passBins: table.passBins, ringCount: NO_RINGS,
    });
  }
  return { items, issues: [] };
}
