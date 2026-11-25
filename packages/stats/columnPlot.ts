// A plot from the columns a reader ticked in a table: which chart the columns suggest, as a `PlotSpec` the plot builder
// opens and the reader can change. Only a starting point: every setting stays editable there.
//
// Pure, no DOM. The table says which plot field each column stands for (a test, a built-in such as the die's X or the
// wafer's yield, a lot attribute); this decides the chart.
//
//   one number                   histogram
//   one category                 bar of counts
//   one number, one category     box of the number by the category
//   two numbers                  scatter, the first on X
//   two numbers, one category    scatter coloured by the category
//   two categories               bar of counts by the first, stacked by the second (bins by ring)
//   a number, two categories     the number by the first, coloured by the second
//   three or more tests          box of the tests as one series, one box per test
//
// Anything else is refused with the reason, so a reader is told what to change rather than shown a chart that is not
// what they ticked.

import type { PlotCondition, PlotField, PlotSpec } from './plotSpec.js';
import { WAFER_WORDS, outcomeLabel } from './plotWords.js';

/** One ticked column: the plot field it stands for and its heading, for the reason when it cannot be drawn. */
export interface PlotColumn { field: PlotField; label: string }

/** Built-ins that hold a number (the rest are categories: a bin, a site, a ring). */
const NUMERIC_BUILTINS = new Set(['x', 'y', 'radius', 'yield', 'dieCount', 'waferOrder']);

/** Whether the field's values are numbers to plot, rather than categories to divide by. */
export function isNumericField(f: PlotField): boolean {
  if ('test' in f) return true;
  if ('passRate' in f) return true;
  if ('builtin' in f) return NUMERIC_BUILTINS.has(f.builtin);
  return false;
}

export type ColumnPlot = { plot: PlotSpec } | { problem: string };

/**
 * The plot the columns suggest. `level` is the table's: a table of wafers plots one mark per wafer (a test's value is its
 * wafer mean), a table of dies one mark per die.
 */
export function plotForColumns(columns: readonly PlotColumn[], level: 'die' | 'wafer', id: string): ColumnPlot {
  if (columns.length === 0) return { problem: 'Tick one or more columns to plot.' };
  const numbers = columns.filter(c => isNumericField(c.field));
  const categories = columns.filter(c => !isNumericField(c.field));
  const withLevel = (plot: PlotSpec): { plot: PlotSpec } => ({ plot: level === 'wafer' ? { ...plot, level } : plot });
  // A histogram, bar or box of what was ticked is one picture of it. Left to follow the wafers it would be a colour (and,
  // at wafer level, a bar or a bin) for every wafer, so the distribution or the comparison would not show. A colour the
  // reader ticked is used; otherwise none, and the reader can add one.
  const plain = (plot: PlotSpec): { plot: PlotSpec } => withLevel({ ...plot, fields: { ...plot.fields, color: plot.fields?.color ?? { none: true } } });

  if (numbers.length === 1 && categories.length === 0) return plain({ id, chart: 'histogram', fields: { y: numbers[0].field } });
  if (numbers.length === 0 && categories.length === 1) return plain({ id, chart: 'bar', fields: { x: categories[0].field } });
  if (numbers.length === 1 && categories.length === 1) {
    // One value per wafer in each category: a bar of their means says it, where a box of one-value boxes would not.
    return plain({ id, chart: level === 'wafer' ? 'bar' : 'box', fields: { x: categories[0].field, y: numbers[0].field } });
  }
  if (numbers.length === 0 && categories.length === 2) {
    // Counts of one category split by another, in the order the columns stand: a bar per ring, stacked by bin.
    return withLevel({ id, chart: 'bar', stack: 'stack', fields: { x: categories[0].field, color: categories[1].field } });
  }
  if (numbers.length === 1 && categories.length === 2) {
    return withLevel({ id, chart: level === 'wafer' ? 'bar' : 'box', fields: { x: categories[0].field, y: numbers[0].field, color: categories[1].field } });
  }
  if (numbers.length === 2 && categories.length === 0) return withLevel({ id, chart: 'scatter', fields: { x: numbers[0].field, y: numbers[1].field } });
  if (numbers.length === 2 && categories.length === 1) {
    return withLevel({ id, chart: 'scatter', fields: { x: numbers[0].field, y: numbers[1].field, color: categories[0].field } });
  }
  if (numbers.length >= 3 && categories.length === 0) {
    const tests = numbers.map(c => c.field).filter((f): f is Extract<PlotField, { test: number }> => 'test' in f);
    if (tests.length === numbers.length) {
      const names: Record<string, string> = {};
      for (const t of tests) if (t.name) names[String(t.test)] = t.name;
      return plain({
        id, chart: 'box',
        fields: { x: { builtin: 'test' }, y: { tests: tests.map(t => t.test), ...(Object.keys(names).length ? { names } : {}) } },
      });
    }
    return { problem: 'Three or more number columns plot together only when each is a test. Untick the others, or tick two.' };
  }
  return { problem: 'These columns do not make one chart. Try two category columns, one number with one or two categories, two numbers, or three or more tests.' };
}

/** A column filter as a table holds it (the shape of `ColumnFilter` in the canvas adapter). */
export type TableFilter =
  | { kind: 'range'; min?: number; max?: number; blank: boolean }
  | { kind: 'values'; values: string[] };

/**
 * The condition of a plot that keeps what a column filter keeps, or the reason it cannot be one. A condition keeps the
 * units whose value for the field is in range or listed, and a unit with no value meets none, so a filter that keeps
 * blank cells, a list of values on a number, or a range on a category has no equal. The text a table shows is turned into
 * the value the plot's field takes (a bin shows "2", the plot says "Bin 2"; a site shows "3", the plot "Site 3").
 */
export function conditionForFilter(field: PlotField, filter: TableFilter): PlotCondition | { reason: string } {
  const numeric = isNumericField(field);
  if (filter.kind === 'range') {
    if (!numeric) return { reason: 'a range on a column that holds categories' };
    if (filter.blank) return { reason: 'it keeps cells with no value, which a chart filter cannot' };
    return { field, ...(filter.min !== undefined ? { min: filter.min } : {}), ...(filter.max !== undefined ? { max: filter.max } : {}) };
  }
  if (numeric) return { reason: 'a list of values on a column that holds numbers' };
  if (filter.values.includes('')) return { reason: 'it keeps cells with no value, which a chart filter cannot' };
  const asPlotValue = (text: string): string => {
    if ('builtin' in field && (field.builtin === 'hbin' || field.builtin === 'sbin')) {
      const n = Number(text);
      return Number.isInteger(n) ? outcomeLabel(WAFER_WORDS, n) : text;
    }
    if ('builtin' in field && field.builtin === 'site') return `Site ${text}`;
    return text;
  };
  return { field, values: filter.values.map(asPlotValue) };
}
