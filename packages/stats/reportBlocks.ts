// A report as data: the wafer and lot summary reports are built as sections of blocks, and each output
// format is a writer from these blocks (`renderReportHtml` in reportHtml.ts writes the HTML report). So a
// section's rule lives once, in the builder, whatever the report is written as.
//
// Text in a block is plain text. A writer escapes it for its own format.

import type { PlotSpec } from './plotSpec.js';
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
  | 'value-maps'
  | 'items'
  | 'compared'
  | 'divides'
  | 'bins-by-test'
  | 'sites'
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
      /** Stands out from the rest of its row (a site failing a test far more than the others): drawn as a warning. */
      flag?: true;
    }
  /** A signed difference in yield points, tinted by its step (`shortfallStep`). */
  | { delta: number; step: 0 | 1 | 2 | 3 };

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
  /** Dies to outline, the others faded, as Show on map draws an item's dies (`getDieKey` keys). */
  outline?: readonly string[];
}

/** What a value map is drawn from: a built map, or a stack of the wafers' dies in the first wafer's frame. */
export type ReportValueMapSource = Pick<WaferMapResult, 'wafer' | 'dies' | 'passBins' | 'ringCount'>
  & Partial<Pick<WaferMapResult, 'testDefs' | 'reticles' | 'dataAxisFlip' | 'hbinDefs' | 'sbinDefs'>>;

/**
 * A map drawn by value with its colour bar, in the app's own plot mode: one wafer's test values (`value`), or a stack over
 * the wafers (`stackedValues`, `stackedFails`, test 0) built as the gallery builds its stacked cards (renderer/stacks.ts).
 */
export interface ReportValueMap {
  kind: 'value-map';
  mode: 'value' | 'stackedValues' | 'stackedFails' | 'stackedBins' | 'stackedSoftBins';
  map: ReportValueMapSource;
  /** The test number the map shows (`TestDef.testNumber` in `map.testDefs`). */
  test: number;
  /** For a stack: the wafers in it, and how they were combined (a value stack's method, `countBin` for fails). */
  lotSize?: number;
  aggrMethod?: string;
  /** Dies to outline, the others faded (`getDieKey` keys). */
  outline?: readonly string[];
}

/**
 * A chart made for the report (a Worth a look item's own, `SynthesisItem.chart`; a group comparison's), drawn as the
 * Summary panel's Chart window draws it.
 */
export interface ReportPlot {
  kind: 'plot';
  /** Its name, unique in the report (an item's `synthesisKey`, after its part's scope): the picture's name and the chart's id. */
  key: string;
  spec: Omit<PlotSpec, 'id'>;
  /** The wafers it is drawn over, by their place in the report's maps: a part's own in a load split in several. All when absent. */
  wafers?: number[];
  /** Drawn wide, across a slide (a bar per wafer), rather than half of one. */
  wide?: boolean;
}

/** An Insights chart, by its card id: drawn by the Insights view itself (canvas-adapter/reportCharts.ts). */
export interface ReportChart {
  kind: 'chart';
  cardId: string;
  /** The test a one-test chart shows, when the report names its tests; else the test Insights opens on. */
  test?: number;
}

export type ReportFigure = ReportBinMap | ReportValueMap | ReportChart | ReportPlot;

/** A legend row: a colour and what it stands for. */
export interface ReportSwatch { color: string; label: string }

export interface ReportMetric {
  label: string;
  value: string;
  hint?: string;
}

/**
 * How a table is put on a slide, where it may show only some of its rows (`reportDeck.ts`): the column that ranks them,
 * the worst first, so what is left out matters least; the columns a slide shows; and what the left-out rows are called
 * and which column describes them ("18 more tests: limit yield 99.2%–100.0%"). Rows that carry a warning (a shortfall's
 * tint, a flagged or High cell) always come first. The printed Summary report shows every row and column.
 */
export interface SlideTable {
  /** The column whose figure ranks the rows, and which end is the bad news: `low` (a yield, a Ppk) or `high` (a count). */
  rank?: { column: number; worst: 'low' | 'high' };
  /** The columns a slide shows, by index, in order; all when absent. */
  columns?: number[];
  /** What a row is, in the plural ("tests", "bins", "wafers"). */
  noun: string;
  /** The column whose range describes the rows left out (its header names it). */
  describe?: number;
}

export type ReportBlock =
  | { kind: 'metrics'; items: ReportMetric[] }
  | { kind: 'definitions'; entries: Array<{ label: string; value: string }> }
  | { kind: 'table'; headers: string[]; rows: ReportCell[][]; emptyMessage?: string; slide?: SlideTable }
  /** A line under a table: what a column or a tint means (`legend`), or what was left out (`note`). */
  /** `headline`: the sentence a group opens with (the Overview's), above its tables. */
  | { kind: 'text'; text: string; style: 'legend' | 'note' | 'headline' }
  | { kind: 'subheading'; text: string; level: 3 | 4 }
  /**
   * The findings table. `scope` gives each row an anchor for the synthesis to link to, kept apart when one
   * document holds several reports; absent for a table that is not the summary's one table (a per-wafer
   * table would repeat anchors another wafer's table carries). `totalWafers` makes it a lot's table.
   */
  | { kind: 'findings'; findings: StatsFinding[]; totalWafers?: number; scope?: string; live?: boolean }
  /** One picture, large, with its legend beside it. */
  | { kind: 'figure'; figure: ReportFigure; alt: string; legend: ReportSwatch[];
      /** A name under the picture, for a picture that is one of several kinds in its section (the Stacked fails map). */
      caption?: string }
  /** Many small pictures in a grid, each with a label, and one legend for them all (a lot's wafers). */
  | { kind: 'figures'; figures: Array<{ figure: ReportFigure; label: string }>; legend: ReportSwatch[];
      /** Pictures to a slide, for a writer with slides; as many as fit at a readable size when absent. 1: each large, alone. */
      perSlide?: number }
  /** Charts, in the order chosen, two to a slide where a writer has room; each picture carries its own title. */
  | { kind: 'charts'; charts: ReportChart[] }
  /** An item's evidence, side by side: its chart, and the maps that show its dies (up to six, each labelled). */
  | { kind: 'evidence'; chart?: ReportPlot; maps: Array<{ figure: ReportFigure; label: string }>; legend: ReportSwatch[] }
  /** Charts made for the report (`ReportPlot`), side by side: a presentation's own, as a group comparison's. */
  | { kind: 'plots'; plots: ReportPlot[] }
  /** Short labels in a row, each in its level's colour: an item's importance, strength and reach. */
  | { kind: 'badges'; badges: ReportBadge[] }
  /** What stands out, with each item linked to its evidence where `anchorFor` finds it on the page. */
  | { kind: 'synthesis'; synthesis: Synthesis; anchorFor: (target: SynthesisTarget) => string | undefined;
      /** false when the report has the lot at a glance, which says the headline, and What was compared, which says what was checked. */
      headline?: boolean; checked?: boolean;
      /** Each item by its short name alone, not its sentence (on a slide, when each has its own slide, or the Low ones). */
      brief?: boolean;
      /** false when the report has no Findings section: the text then does not point to a table that is not there. */
      findingsListed?: boolean };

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
/** A short label: its text, and the level its colour says (none: plain). */
export interface ReportBadge { text: string; tone?: 'high' | 'medium' | 'low' }

export interface ReportPart {
  title: string;
  /** What sets the part apart, alone ("Temperature 25"): a presentation's divider slide shows it, and `note` under it. */
  heading?: string;
  /** A line under the heading ("19 wafers · Lot PVT-LOT-05"). */
  note?: string;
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
  /** The data colour scheme its tints and bars are drawn in (Classic when unnamed). */
  dataColors?: string;
}
