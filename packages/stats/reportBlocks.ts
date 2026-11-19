// A report as data: the wafer and lot summary reports are built as sections of blocks, and each output
// format is a writer from these blocks (`renderReportHtml` in reportHtml.ts writes the HTML report). So a
// section's rule lives once, in the builder, whatever the report is written as.
//
// Text in a block is plain text. A writer escapes it for its own format.

import type { StatsFinding } from './types.js';
import type { Synthesis, SynthesisTarget } from './synthesis.js';
import type { WaferMapResult } from '../renderer/buildWaferMap.js';
import type { BinColors } from '../renderer/binColors.js';

/**
 * Stable ids of the report's sections. A saved choice of sections names them, so an id is never renamed;
 * a section that splits keeps its id on each part (the hard and soft bin tables are both `bins`).
 */
export type ReportSectionId =
  | 'summary'
  | 'highlights'
  | 'wafer-yield'
  | 'wafer-map'
  | 'gallery'
  | 'bins'
  | 'test-values'
  | 'functional-tests'
  | 'capability'
  | 'regions'
  | 'group-comparison'
  | 'correlation'
  | 'my-plots'
  | 'wafer-info'
  | 'findings'
  | 'findings-by-wafer';

/** One cell of a table. A string is plain text. */
export type ReportCell =
  | string
  | {
      text: string;
      /** A right-aligned figure. */
      numeric?: boolean;
      /** Written in grey, so the rows that matter carry the weight (pass bins in a bin table). */
      muted?: boolean;
      /** A bar beside the figure, 0–100, in `color` when given. */
      bar?: { percent: number; color?: string };
    }
  /** A signed difference in yield points, tinted when it is a shortfall. */
  | { delta: number };

/**
 * A picture the report asks for. The report builders (stats, no DOM) only say what to draw; a writer that shows
 * pictures has them drawn (canvas-adapter/reportFigures.ts) and a writer that does not (the HTML report) leaves them out.
 */
export interface ReportBinMap {
  kind: 'bin-map';
  /** The built map, drawn as the app draws it (its own orientation, axis flip and pass bins). */
  map: WaferMapResult;
  mode: 'hardBin' | 'softBin';
  /** The colours every map of the report shares, so a bin is one colour throughout. */
  binColors: BinColors;
}

/** An Insights chart, by its card id: drawn by the Insights view itself (canvas-adapter/reportCharts.ts). */
export interface ReportChart {
  kind: 'chart';
  cardId: string;
}

export type ReportFigure = ReportBinMap | ReportChart;

/** A legend row: a colour and what it stands for. */
export interface ReportSwatch { color: string; label: string }

export interface ReportMetric {
  label: string;
  value: string;
  hint?: string;
}

export type ReportBlock =
  | { kind: 'metrics'; items: ReportMetric[] }
  | { kind: 'definitions'; entries: Array<{ label: string; value: string }> }
  | { kind: 'table'; headers: string[]; rows: ReportCell[][]; emptyMessage?: string }
  /** A line under a table: what a column or a tint means (`legend`), or what was left out (`note`). */
  | { kind: 'text'; text: string; style: 'legend' | 'note' }
  | { kind: 'subheading'; text: string; level: 3 | 4 }
  /**
   * The findings table. `scope` gives each row an anchor for the synthesis to link to, kept apart when one
   * document holds several reports; absent for a table that is not the summary's one table (a per-wafer
   * table would repeat anchors another wafer's table carries). `totalWafers` makes it a lot's table.
   */
  | { kind: 'findings'; findings: StatsFinding[]; totalWafers?: number; scope?: string; live?: boolean }
  /** One picture, large, with its legend beside it. */
  | { kind: 'figure'; figure: ReportFigure; alt: string; legend: ReportSwatch[] }
  /** Many small pictures in a grid, each with a label, and one legend for them all (a lot's wafers). */
  | { kind: 'figures'; figures: Array<{ figure: ReportFigure; label: string }>; legend: ReportSwatch[] }
  /** Charts, in the order chosen, two to a slide where a writer has room; each picture carries its own title. */
  | { kind: 'charts'; charts: ReportChart[] }
  /** What stands out, with each item linked to its evidence where `anchorFor` finds it on the page. */
  | { kind: 'synthesis'; synthesis: Synthesis; anchorFor: (target: SynthesisTarget) => string | undefined };

export interface ReportSection {
  id: ReportSectionId;
  title: string;
  blocks: ReportBlock[];
  /** A fixed anchor, for a section something links to (the synthesis links to the test tables). */
  anchor?: string;
  /** A style hook of the HTML writer. */
  className?: string;
}

/** One report: a wafer, a lot, or one identity group of a load that spans several. */
export interface ReportPart {
  title: string;
  /** Prefix for anchors, so several parts in one document cannot share one. */
  scope: string;
  sections: ReportSection[];
}

export interface ReportDocument {
  title: string;
  parts: ReportPart[];
  /** Said above the parts when a load is split into several (why it is not one report). */
  banner?: string;
  /** Shown inside the app, where a finding's row selects it on the map. */
  live: boolean;
  /** What the report is about, for a title page: lot, product, program, wafers. */
  facts?: ReportMetric[];
  /** The settings that make its figures what they are (pass bins, ring count), so a reader can trace one back. */
  details?: ReportMetric[];
}
