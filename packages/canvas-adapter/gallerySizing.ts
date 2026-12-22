/** How large the gallery's cards are and how many go in a row: arithmetic only, the gallery writes the answers to the page. */
import type { CompactMap } from '../core/compact.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';

const TARGET_DIE_PX = 6;   // smallest die, in CSS px, a card is sized for: readable, and wide enough to aim a pointer at
const COMPACT_CELL_PX = 4; // smallest cell of the compact layout, which has far fewer cells than the wafer it replaces
/** CSS px inside each card canvas. */
export const CARD_PADDING = 6;
/** The narrowest card, whatever its dies. */
export const MIN_CARD_PX = 240;
/**
 * Bounds of the card size cap, which follows the die pitch between them. One number cannot serve both ends: 480 px keeps
 * an ordinary wafer from filling a wide screen, but a wafer of 7,800 dies needs 692 px for 6 px dies. Past the ceiling
 * the dies shrink instead: the map is then an overview of density, and single dies are read in the enlarged view.
 */
export const CARD_CAP_FLOOR_PX = 480;
const CARD_CAP_CEILING_PX = 720;
/** A card at the bare minimum is legible but cramped, so auto layout aims for this much wider. */
const COMFORTABLE_CARD_FACTOR = 1.25;
/** Between two cards. */
const GAP_PX = 12;

export interface CompactCells { across: number; down: number; cellAspect: number }

/**
 * The compact layout as it appears on screen: cells across and down after rotation, with the margin the XY indicator
 * takes, and the width:height of one cell. Undefined while the layout is off. Both the width a card needs and the shape
 * it takes come from here.
 */
export function compactScreenCells(
  map: CompactMap | undefined, its: readonly (WaferMapDisplayItem | null)[], view: { rotation?: number; showXYIndicator?: boolean },
): CompactCells | undefined {
  const die = its.find(it => it?.dies?.length)?.dies[0];
  if (!map || !die || map.columns.length === 0 || map.rows.length === 0 || !(die.width > 0) || !(die.height > 0)) return undefined;
  const turned = (view.rotation ?? 0) % 180 !== 0;
  const margin = view.showXYIndicator ? 2.5 : 0;
  return {
    across: (turned ? map.rows.length : map.columns.length) + margin,
    down:   (turned ? map.columns.length : map.rows.length) + margin,
    cellAspect: turned ? die.height / die.width : die.width / die.height,
  };
}

/**
 * The card width at which each die is drawn at `TARGET_DIE_PX`, before any limit; null when no item has dies to measure.
 * Measures the wafer with the finest pitch: every card is sized alike, so sizing by another would make its dies too small.
 */
export function cardPxForTargetDieSize(its: readonly (WaferMapDisplayItem | null)[], compact: CompactCells | undefined): number | null {
  // Around the map: padding on each side, room for the bin legend, and the border.
  const chrome = CARD_PADDING * 2 + 110 + 2;
  // Every wafer shares the one compact grid, so one answer serves all.
  if (compact) return Math.ceil(compact.across * COMPACT_CELL_PX + chrome);
  let needed: number | null = null;
  for (const it of its) {
    if (it == null || !it.dies?.length) continue;
    const diePitchMm = it.dies[0].width;
    if (!(diePitchMm > 0)) continue;
    const px = Math.ceil(it.wafer.radius * 2 * (TARGET_DIE_PX / diePitchMm) + chrome);
    if (needed == null || px > needed) needed = px;
  }
  return needed;
}

/** The size cap a card needing `needed` px asks for. */
export const cardCapFor = (needed: number): number => Math.min(CARD_CAP_CEILING_PX, Math.max(CARD_CAP_FLOOR_PX, needed));

/** The least width of a card needing `needed` px, within the cap in force. */
export const minCardFor = (needed: number | null, capPx: number): number =>
  (needed == null ? MIN_CARD_PX : Math.min(capPx, Math.max(MIN_CARD_PX, needed)));

/**
 * How many columns auto layout uses: as many as fit at a comfortable card size, else as many as fit at the minimum, else
 * one. Comfortable comes first because packing by the minimum makes cards as small as it allows, and widening the window
 * could then shrink them. `fill` says the cards take more than one row, so the columns share the whole width.
 */
export function autoColumns(cards: number, widthPx: number, minCardPx: number, capPx: number): { cols: number; fill: boolean } {
  const n = Math.max(1, cards);
  // Before layout there is no width: a guess, not a measured fit, so the cap stays.
  if (!(widthPx > 0)) return { cols: Math.max(1, Math.ceil(Math.sqrt(n))), fill: false };
  const largestColsAtLeast = (px: number): number => {
    let c = 0;
    while (c < n && (widthPx - GAP_PX * c) / (c + 1) >= px) c++;
    return c;
  };
  const cols = largestColsAtLeast(Math.min(capPx, minCardPx * COMFORTABLE_CARD_FACTOR)) || largestColsAtLeast(minCardPx) || 1;
  return { cols, fill: cols < n };
}
