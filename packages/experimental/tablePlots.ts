// EXPERIMENTAL: plots over a table of rows (`@wafertools/wafermap/experimental/table-plots`).
//
// A host with a table (one row per wafer with its bin counts, or one row per anything with category and number columns)
// draws the plots tab over it (`renderTablePlots`), and its readers build, edit and keep their own charts from the table's
// columns; or draws chosen charts on its own page with none of the tab around them (`renderTableCharts`). The
// library keeps nothing: the saved plots come in through `plots` and out through `onPlotsChange`.
//
// This entry point may change or be removed without notice, and is not part of the stable API. It is deliberately not
// exported from the main entry or any other subpath. Everything it names is listed here, and nothing else is.

export { renderTablePlots, renderTableCharts } from '../canvas-adapter/tablePlots.js';
export type {
  TablePlotsOptions, TablePlotsHandle, TableChartsOptions, TableChartsHandle, TableChartChrome,
  DataTable, TableSelection, TableTarget, PlotWordsInput,
} from '../canvas-adapter/tablePlots.js';
export type { PlotSpec } from '../stats/plotSpec.js';
