// Column filters for a table: what a filter is, how it tests a row, and how it reads in words.
//
// Pure, no DOM. `virtualTable.ts` holds the state and the popup (`columnFilterPopup.ts`) edits it; both go through
// these functions so a filter means the same in the table, in the note above it and in a test.
//
// Two kinds, chosen by the column and not by the reader:
//   range  — a number column: From and To, either optional, both inclusive. A cell with no number is left out unless
//            the filter says to keep blanks.
//   values — any other column: the cell texts that are kept. A blank cell is the value ''.

export type ColumnFilter =
  | { kind: 'range'; min?: number; max?: number; blank: boolean }
  | { kind: 'values'; values: string[] };

/** The most values a checklist lists before it asks the reader to search. */
export const FILTER_LIST_MAX = 200;

/** A number from a table key or a cell's text; NaN when it holds none. */
export function filterNumber(v: number | string | undefined): number {
  if (typeof v === 'number') return v;
  if (v === undefined) return NaN;
  const t = v.trim();
  return t === '' ? NaN : Number(t.replace(/,/g, ''));
}

/** Whether a filter keeps nothing out, so it can be dropped. */
export function isOpenFilter(f: ColumnFilter): boolean {
  return f.kind === 'range' ? f.min === undefined && f.max === undefined && f.blank : false;
}

/** A row test for a range filter, over the number the column sorts by. */
export function rangeTest<R>(f: Extract<ColumnFilter, { kind: 'range' }>, num: (row: R) => number): (row: R) => boolean {
  const { min, max, blank } = f;
  return row => {
    const v = num(row);
    if (!Number.isFinite(v)) return blank;
    return (min === undefined || v >= min) && (max === undefined || v <= max);
  };
}

/** A row test for a values filter, over the cell as shown. */
export function valuesTest<R>(f: Extract<ColumnFilter, { kind: 'values' }>, text: (row: R) => string): (row: R) => boolean {
  const kept = new Set(f.values);
  return row => kept.has(text(row));
}

/** One filter in words: "from 1.2 to 3.4", "from 1.2", "up to 3.4", "1, 2 and 5", "blank cells too". */
export function describeFilter(f: ColumnFilter): string {
  if (f.kind === 'values') {
    const shown = f.values.map(v => (v === '' ? '(blank)' : v));
    if (shown.length === 0) return 'nothing';
    if (shown.length <= 4) return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
    return `${shown.slice(0, 3).join(', ')} and ${shown.length - 3} more`;
  }
  const { min, max } = f;
  const range = min !== undefined && max !== undefined ? `from ${min} to ${max}`
    : min !== undefined ? `from ${min}` : max !== undefined ? `up to ${max}` : 'any number';
  return f.blank ? `${range}, and blank cells` : range;
}

/** Every active filter in words, one per column: "Hard bin: 1 and 2; Site: 3". */
export function describeFilters(active: ReadonlyArray<{ header: string; filter: ColumnFilter }>): string {
  return active.map(a => `${a.header}: ${describeFilter(a.filter)}`).join('; ');
}

/** The distinct cell texts of a column with how often each occurs, most frequent first (ties in natural order). */
export function distinctValues<R>(rows: ArrayLike<R>, text: (row: R) => string): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  for (let i = 0; i < rows.length; i++) {
    const t = text(rows[i]);
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, undefined, { numeric: true }));
}

/** The smallest and largest number a column holds, or undefined when it holds none. */
export function numberExtent<R>(rows: ArrayLike<R>, num: (row: R) => number): { min: number; max: number; blanks: number } | undefined {
  let min = Infinity, max = -Infinity, blanks = 0;
  for (let i = 0; i < rows.length; i++) {
    const v = num(rows[i]);
    if (!Number.isFinite(v)) { blanks++; continue; }
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return min <= max ? { min, max, blanks } : undefined;
}
