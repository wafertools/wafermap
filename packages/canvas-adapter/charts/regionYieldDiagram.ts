// Ring/quadrant yield diagram — a wafer-shaped circle divided into the same
// regions the ring/quadrant boundary overlays draw on the main map (equal-
// radius bands for rings, a centre cross for quadrants — see
// buildRingOverlays/buildQuadrantOverlays in renderer/buildView.ts), each
// region filled from the fixed yield ramp (divergingScale.ts's `yieldColor`, never the
// map's value gradient) and
// labelled with its own yield % directly in the region — not just on
// hover, so the number is always visible, matching every other stat this
// library shows (a semiconductor engineer reading a report must be able to
// understand what's shown without hovering — see CLAUDE.md's display-
// clarity rule).
//
// Region geometry mirrors core/classify.ts's classifyDie exactly: ring k
// spans normalized radius [(k-1)/ringCount, k/ringCount]; quadrants are
// standard NE/NW/SW/SE quarter-circles split at the wafer centre. Canvas
// angle 0 = East, increasing clockwise (canvas Y is down), so:
//   [0, 90°) = SE, [90°, 180°) = SW, [180°, 270°) = NW, [270°, 360°) = NE.

import type { RegionYieldDatum } from '../../stats/regions.js';
import { parseRegionKey, parseReticleCellKey } from '../../stats/regions.js';
import { yieldColor, type ReaderColors } from './divergingScale.js';
import { fontPx } from '../toolbar.js';
import { escHtml } from '../../core/utils.js';
import { makeTooltip, positionChartTooltip, cardShell, resolveChartCanvasColors, observeDrawing, onRepaint, growCardToFitContent, setChartGrow, isExpandedCard, bodyRoom, renderEmptyState, type SaveImageHandler, type ChartCanvasColors, prepareCanvas } from './chartShell.js';
import { cardAbout, cardKindId } from './cardAbout.js';

export type RegionYieldMode = 'ring' | 'quadrant' | 'reticleCell';

export interface RegionYieldDiagramOptions {
  title?: string;
  mode: RegionYieldMode;
  /** Ring mode: ordered ring 1 (core) → ring N (edge), matching `buildRegionYieldData`'s output for `buildRingRegions`. Quadrant mode: any order — each row's quadrant is read from its `key` (`quadrant:NE` etc.), not position. */
  rows: RegionYieldDatum[];
  /** Reticle-cell mode: the field's size in dies, so cells with no data still take their place. Without it the grid is as large as the cells given. */
  grid?: { width: number; height: number };
  /** Click a region: called with it and the click, so the host can pick out the dies it counts and open a menu there. */
  onSelectRegion?: (row: RegionYieldDatum, e: MouseEvent) => void;
  onSaveImage?: SaveImageHandler;
  /** The reader's colours: the panel draws from their data colour scheme. */
  readerColors?: ReaderColors;
  /** Document to build this panel's DOM into. Default `document` — pass the
   *  host's own `ownerDocument` when the container might live in a
   *  different document (e.g. a gallery card detached into its own popup
   *  window). */
  ownerDocument?: Document;
}

export interface RegionYieldDiagramHandle {
  card: HTMLElement;
  hasData: boolean;
  destroy: () => void;
}

const DIAGRAM_SIZE = 320;
const MIN_SIZE = 220;

// Canvas angle ranges (radians) per quadrant — see header comment for the mapping.
const QUADRANT_ANGLES: Record<string, [number, number]> = {
  SE: [0, Math.PI / 2],
  SW: [Math.PI / 2, Math.PI],
  NW: [Math.PI, 1.5 * Math.PI],
  NE: [1.5 * Math.PI, 2 * Math.PI],
};

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A small opaque label chip (region name + yield %) — opaque background
 *  guarantees the text stays readable regardless of the yield-colour fill
 *  underneath, without needing to compute contrast against an arbitrary
 *  registered colour scheme's output. */
function drawLabelChip(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  line1: string, line2: string, theme: ChartCanvasColors,
): void {
  ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
  const w1 = ctx.measureText(line1).width;
  ctx.font = '700 11px system-ui, sans-serif';
  const w2 = ctx.measureText(line2).width;
  const w = Math.max(w1, w2) + 12;
  const h = 30;

  ctx.fillStyle = theme.bg;
  roundRectPath(ctx, x - w / 2, y - h / 2, w, h, 4);
  ctx.fill();
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.textMuted;
  ctx.font = `${fontPx(-1)}px system-ui, sans-serif`;
  ctx.fillText(line1, x, y - 7);
  ctx.fillStyle = theme.text;
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText(line2, x, y + 7);
}

/** A small opaque chip with one figure, for a cell too small for the two-line chip. */
function drawPercentChip(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, theme: ChartCanvasColors): void {
  ctx.font = '700 11px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 8;
  ctx.fillStyle = theme.bg;
  roundRectPath(ctx, x - w / 2, y - 8, w, 16, 3);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.text;
  ctx.fillText(text, x, y + 0.5);
}

export function renderRegionYieldDiagram(options: RegionYieldDiagramOptions): RegionYieldDiagramHandle {
  const { mode, rows, onSaveImage } = options;
  const title = options.title ?? (mode === 'ring' ? 'Ring yield' : mode === 'quadrant' ? 'Quadrant yield' : 'Reticle cell yield');
  const { card, body, setAbout, setCardId } = cardShell(title, onSaveImage, options.ownerDocument);
  const kind = mode === 'ring' ? 'ring-yield' : mode === 'quadrant' ? 'quadrant-yield' : 'reticle-yield';
  setCardId(cardKindId(kind));
  setAbout(cardAbout(kind));
  setChartGrow(card, 'square');

  const hasData = rows.length > 0;
  if (!hasData) {
    renderEmptyState(body, 'No bin data available for regional yield.');
    return { card, hasData, destroy: () => {} };
  }

  Object.assign(body.style, { display: 'flex', justifyContent: 'center', alignItems: 'center' } as Partial<CSSStyleDeclaration>);

  const canvas = card.ownerDocument.createElement('canvas');
  // Pinned to its own intrinsic size, not stretched by `body`'s flex layout
  // (a flex row's default free-space distribution would otherwise grow the
  // canvas to fill the card's full width, turning the circle into an
  // ellipse) — this diagram wants a fixed square regardless of how wide the
  // surrounding grid card happens to be.
  Object.assign(canvas.style, { display: 'block', flex: 'none' } as Partial<CSSStyleDeclaration>);
  body.appendChild(canvas);


  // Where the circle was last drawn, for hit-testing a click.
  let geo = { cx: 0, cy: 0, R: 0 };

  // Reticle-cell mode: the field is a grid of cells, row 0 at the bottom (+Y is up, the reticle's own convention),
  // each placed by the cell the row's key names.
  const cellOf = new Map<string, RegionYieldDatum>();
  let gridCols = 0, gridRows = 0;
  if (mode === 'reticleCell') {
    for (const row of rows) {
      const cell = parseReticleCellKey(row.key);
      if (!cell) continue;
      cellOf.set(`${cell.column},${cell.row}`, row);
      gridCols = Math.max(gridCols, cell.column + 1);
      gridRows = Math.max(gridRows, cell.row + 1);
    }
    gridCols = Math.max(gridCols, options.grid?.width ?? 0);
    gridRows = Math.max(gridRows, options.grid?.height ?? 0);
  }
  // Where the grid was last drawn: its top-left corner and a cell's side.
  let cells = { x0: 0, y0: 0, side: 0 };
  const tooltip = makeTooltip(card);

  /** One cell per position in the field, filled from the fixed yield ramp and labelled when it is large enough to read. */
  function drawCells(ctx: CanvasRenderingContext2D, size: number, theme: ChartCanvasColors, fillFor: (y: number) => string): void {
    const margin = 20;
    const side = Math.max(4, Math.floor(Math.min((size - 2 * margin) / gridCols, (size - 2 * margin) / gridRows)));
    const x0 = Math.round((size - side * gridCols) / 2);
    const y0 = Math.round((size - side * gridRows) / 2);
    cells = { x0, y0, side };
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const x = x0 + c * side;
        const y = y0 + (gridRows - 1 - r) * side;   // row 0 is the bottom row
        const datum = cellOf.get(`${c},${r}`);
        ctx.fillStyle = datum ? fillFor(datum.yieldPercent) : theme.bg;
        ctx.fillRect(x, y, side, side);
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, side - 1, side - 1);
        if (!datum || side < 30) continue;
        // An opaque chip keeps the figure readable on any yield colour; a big cell also says which cell it is.
        if (side >= 54) drawLabelChip(ctx, x + side / 2, y + side / 2, `(${c}, ${r})`, `${datum.yieldPercent.toFixed(1)}%`, theme);
        else drawPercentChip(ctx, x + side / 2, y + side / 2, `${datum.yieldPercent.toFixed(0)}%`, theme);
      }
    }
    ctx.strokeStyle = theme.text;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, side * gridCols - 1, side * gridRows - 1);
  }

  function draw(): void {
    // The grid size is what the card asks for; expanded, the circle grows to
    // the shorter side of the space it is given.
    const base = Math.max(MIN_SIZE, Math.min(body.clientWidth || DIAGRAM_SIZE, DIAGRAM_SIZE));
    growCardToFitContent(card, body, base);
    const size = isExpandedCard(card)
      ? Math.max(base, Math.floor(Math.min(body.clientWidth, bodyRoom(card, body, canvas))))
      : base;

    const prep = prepareCanvas(canvas, card, size, size);
    if (!prep) return;
    const { ctx } = prep;

    const theme = resolveChartCanvasColors(card);
    // The fixed yield scale (divergingScale.ts), the one every yield heatmap uses, not the map's value scheme:
    // same yield ⇒ same colour, everywhere, always.
    const fillFor = (y: number): string => yieldColor(y, { card: theme.bg, text: theme.text }, options.readerColors?.dataColors);

    if (mode === 'reticleCell') { drawCells(ctx, size, theme, fillFor); return; }

    const cx = size / 2, cy = size / 2;
    const margin = 34; // room for label chips near the outer edge
    const R = size / 2 - margin;
    geo = { cx, cy, R };

    if (mode === 'ring') {
      const n = rows.length;
      for (let i = 0; i < n; i++) {
        const rInner = (i / n) * R;
        const rOuter = ((i + 1) / n) * R;
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, 0, 2 * Math.PI);
        ctx.arc(cx, cy, rInner, 0, 2 * Math.PI, true);
        ctx.closePath();
        ctx.fillStyle = fillFor(rows[i].yieldPercent);
        ctx.fill();
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 2 * Math.PI);
      ctx.strokeStyle = theme.text;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // One label per ring, spread around a different angle per ring
      // (starting at 12 o'clock, going clockwise) as well as each band's own
      // mid-radius — stacking every label straight up from centre crowded
      // them into an illegible pile for any ringCount above 2, since
      // adjacent bands are typically closer together than one label chip is
      // tall. Distributing by angle too keeps them apart regardless of
      // ringCount.
      for (let i = 0; i < n; i++) {
        const rMid = ((i + 0.5) / n) * R;
        const angle = -Math.PI / 2 + (i / n) * 2 * Math.PI;
        const lx = cx + Math.cos(angle) * rMid;
        const ly = cy + Math.sin(angle) * rMid;
        drawLabelChip(ctx, lx, ly, rows[i].label, `${rows[i].yieldPercent.toFixed(1)}%`, theme);
      }
    } else {
      for (const row of rows) {
        const quad = parseRegionKey(row.key).quadrant;
        const angles = quad ? QUADRANT_ANGLES[quad] : undefined;
        if (!angles) continue;
        const [a0, a1] = angles;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, a0, a1);
        ctx.closePath();
        ctx.fillStyle = fillFor(row.yieldPercent);
        ctx.fill();
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        const mid = (a0 + a1) / 2;
        const labelX = cx + Math.cos(mid) * R * 0.6;
        const labelY = cy + Math.sin(mid) * R * 0.6;
        drawLabelChip(ctx, labelX, labelY, row.label, `${row.yieldPercent.toFixed(1)}%`, theme);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 2 * Math.PI);
      ctx.strokeStyle = theme.text;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  /** The region under a point of the canvas: a ring by its distance from the centre, a quadrant by its angle, a cell by its place in the grid. */
  function regionAt(x: number, y: number): RegionYieldDatum | null {
    if (mode === 'reticleCell') {
      const c = Math.floor((x - cells.x0) / cells.side);
      const rowFromTop = Math.floor((y - cells.y0) / cells.side);
      if (cells.side <= 0 || c < 0 || c >= gridCols || rowFromTop < 0 || rowFromTop >= gridRows) return null;
      return cellOf.get(`${c},${gridRows - 1 - rowFromTop}`) ?? null;
    }
    const dx = x - geo.cx, dy = y - geo.cy;
    const d = Math.hypot(dx, dy);
    if (!(d <= geo.R)) return null;
    if (mode === 'ring') return rows[Math.min(rows.length - 1, Math.floor((d / geo.R) * rows.length))] ?? null;
    const angle = (Math.atan2(dy, dx) + 2 * Math.PI) % (2 * Math.PI);
    return rows.find(r => {
      const a = QUADRANT_ANGLES[parseRegionKey(r.key).quadrant ?? ''];
      return !!a && angle >= a[0] && angle < a[1];
    }) ?? null;
  }
  // Hover: a cell says which it is, its yield and how many dies it counts, since a small cell has no room for any of it.
  canvas.addEventListener('mousemove', e => {
    const rect = canvas.getBoundingClientRect();
    const row = regionAt(e.clientX - rect.left, e.clientY - rect.top);
    if (!row) { tooltip.style.display = 'none'; return; }
    tooltip.innerHTML = `<strong>${escHtml(row.label)}</strong><br>${row.yieldPercent.toFixed(1)}% yield (${row.passDies} of ${row.n} dies)`
      + (options.onSelectRegion ? '<br><em>click to chart or tabulate these dies</em>' : '');
    tooltip.style.display = 'block';
    positionChartTooltip(tooltip, card, e.clientX, e.clientY);
  });
  canvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
  if (options.onSelectRegion) {
    canvas.style.cursor = 'pointer';
    // A click and a right-click open the same menu on the dies in the region.
    const select = (e: MouseEvent): boolean => {
      const rect = canvas.getBoundingClientRect();
      const row = regionAt(e.clientX - rect.left, e.clientY - rect.top);
      if (!row) return false;
      options.onSelectRegion!(row, e);
      return true;
    };
    canvas.addEventListener('click', e => { select(e); });
    canvas.addEventListener('contextmenu', e => { if (select(e)) e.preventDefault(); });
  }

  const resizeHandle = observeDrawing(card, () => draw());
  onRepaint(card, () => draw());
  draw();
  return { card, hasData, destroy: () => resizeHandle.disconnect() };
}
