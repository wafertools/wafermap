// The drawing of a selection on a map: the dies not selected faded towards the ground, the selected ones outlined along
// their outer edge. One drawing for the map's own selection (renderWaferMap) and for a presentation's map of an item.

import type { View } from '../renderer/buildView.js';
import { PATH_SHAPES, type ViewportTransform } from './toCanvas.js';

/** Half the die pitch on screen, measured from grid neighbours (so rotation is covered); the die's half-size when it has none. */
function cellHalfSize(view: View, keyIndex: ReadonlyMap<string, number>, vp: Pick<ViewportTransform, 'ppm'>, hw: number, hh: number): { cw: number; ch: number } {
  const pts = view.hoverPoints;
  const dies = view.dies;
  let cw = 0, ch = 0;
  for (let i = 0; i < dies.length && (!cw || !ch); i++) {
    const d = dies[i];
    if (d.x == null || d.y == null) continue;
    for (const n of [keyIndex.get(`${d.x + 1},${d.y}`), keyIndex.get(`${d.x},${d.y + 1}`)]) {
      if (n === undefined) continue;
      const dx = Math.abs(pts[n].x - pts[i].x) * vp.ppm, dy = Math.abs(pts[n].y - pts[i].y) * vp.ppm;
      if (dx > dy) cw ||= dx / 2;
      else ch ||= dy / 2;
    }
  }
  return { cw: cw || hw, ch: ch || hh };
}

/**
 * Draws a selection over the dies already drawn: every die not in `keys` faded towards `colours.background`, and the
 * selected dies outlined in `colours.text` along their outer edge (an edge two selected cells share is not drawn).
 * `keyIndex` maps a die key (`getDieKey`) to its index in `view.dies`.
 */
export function drawDieSelection(
  ctx: CanvasRenderingContext2D,
  vp: Pick<ViewportTransform, 'originX' | 'originY' | 'ppm'>,
  view: View,
  keyIndex: ReadonlyMap<string, number>,
  keys: Iterable<string>,
  colours: { background: string; text: string },
): void {
  const pts = view.hoverPoints;
  const firstRect = view.rectangles[0];
  const hw = firstRect ? (firstRect.width / 2) * vp.ppm : vp.ppm * 0.5;
  const hh = firstRect ? (firstRect.height / 2) * vp.ppm : vp.ppm * 0.5;

  const selected = new Set<number>();
  for (const key of keys) {
    const idx = keyIndex.get(key);
    if (idx !== undefined) selected.add(idx);
  }
  if (!selected.size) return;

  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = colours.background;
  ctx.globalAlpha = 0.7;
  let inPath = 0;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (selected.has(i)) continue;
    ctx.rect(vp.originX + pts[i].x * vp.ppm - hw, vp.originY - pts[i].y * vp.ppm - hh, hw * 2, hh * 2);
    if (++inPath === PATH_SHAPES) { ctx.fill(); ctx.beginPath(); inPath = 0; }
  }
  if (inPath) ctx.fill();
  ctx.globalAlpha = 1;

  // Outer edge only: an edge two selected cells share is added twice and cancels. Cells are die pitch, not die size, so
  // neighbours' edges meet across the street; keys are rounded so both copies match.
  const { cw, ch } = cellHalfSize(view, keyIndex, vp, hw, hh);
  const edges = new Map<string, [number, number, number, number]>();
  const r = (v: number): number => Math.round(v * 100);
  const toggle = (x1: number, y1: number, x2: number, y2: number): void => {
    const k = `${r(x1)},${r(y1)},${r(x2)},${r(y2)}`;
    if (edges.has(k)) edges.delete(k);
    else edges.set(k, [x1, y1, x2, y2]);
  };
  for (const i of selected) {
    const sx = vp.originX + pts[i].x * vp.ppm, sy = vp.originY - pts[i].y * vp.ppm;
    const x0 = sx - cw, x1 = sx + cw, y0 = sy - ch, y1 = sy + ch;
    toggle(x0, y0, x1, y0); toggle(x0, y1, x1, y1);
    toggle(x0, y0, x0, y1); toggle(x1, y0, x1, y1);
  }
  ctx.strokeStyle = colours.text;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of edges.values()) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
  ctx.stroke();
  ctx.restore();
}
