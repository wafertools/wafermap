/**
 * Where things are on a drawn map: which die or legend row is at a point, which dies a box holds, and the viewport after
 * a zoom. Points are in CSS pixels from the canvas's corner. Pure: the map keeps the viewport and the selection.
 */
import type { Die } from '../core/dies.js';
import type { View } from '../renderer/buildView.js';
import type { ViewportTransform } from './toCanvas.js';

export interface Point { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

export const inBox = (p: Point, b: Box): boolean => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;

/** The point in the map's millimetres. */
const toMap = (p: Point, vp: ViewportTransform): Point => ({ x: (p.x - vp.originX) / vp.ppm, y: (vp.originY - p.y) / vp.ppm });

/** The die drawn at `p`: the one whose rectangle holds it, else the nearest centre within the viewport's snap distance. */
export function dieAt(view: View, vp: ViewportTransform | null, p: Point): Die | null {
  if (!vp) return null;
  const at = toMap(p, vp);
  // Exact rectangle first: a partial die's centre lies outside the wafer and would otherwise snap to a neighbour.
  const inside = view.rectangles.findIndex(r => Math.abs(at.x - r.x) <= r.width / 2 && Math.abs(at.y - r.y) <= r.height / 2);
  if (inside >= 0) return view.dies[inside] ?? null;
  // Nearest centre, for a click in the gap between dies.
  let best: Die | null = null, bestDist = vp.snapDist * vp.snapDist;
  view.hoverPoints.forEach((pt, i) => {
    const d2 = (pt.x - at.x) ** 2 + (pt.y - at.y) ** 2;
    if (d2 < bestDist) { bestDist = d2; best = view.dies[i] ?? null; }
  });
  return best;
}

/** The dies whose centres lie in the box dragged from `a` to `b`. */
export function diesInBox(view: View, vp: ViewportTransform, a: Point, b: Point): Die[] {
  const p = toMap(a, vp), q = toMap(b, vp);
  const x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x), y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y);
  return view.hoverPoints.flatMap((pt, i) => (pt.x >= x1 && pt.x <= x2 && pt.y >= y1 && pt.y <= y2 && view.dies[i] ? [view.dies[i]] : []));
}

/** `vp` scaled to `ppm` with the point `p` kept where it is. */
export function zoomedAt(vp: ViewportTransform, p: Point, ppm: number): ViewportTransform {
  const scale = ppm / vp.ppm;
  return { originX: p.x - (p.x - vp.originX) * scale, originY: p.y - (p.y - vp.originY) * scale, ppm, snapDist: vp.snapDist / scale };
}

/** `vp` with the box dragged from `a` to `b` centred in the canvas and as large as fits, within `clampPpm`. */
export function zoomedToBox(vp: ViewportTransform, a: Point, b: Point, canvas: { width: number; height: number }, clampPpm: (ppm: number) => number): ViewportTransform | null {
  const w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
  if (w <= 4 || h <= 4) return null;
  const ppm = clampPpm(vp.ppm * Math.min(canvas.width / w, canvas.height / h));
  const scale = ppm / vp.ppm, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
  return { originX: canvas.width / 2 - (cx - vp.originX) * scale, originY: canvas.height / 2 - (cy - vp.originY) * scale, ppm, snapDist: vp.snapDist / scale };
}
