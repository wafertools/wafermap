// Shared by the permutation nulls (the cluster detector's largest failing group, the pattern classifier's
// label): a die layout's identity and a small bounded cache, so a lot's wafers, which share a layout, draw each
// null distribution once.
import type { PositionedDie } from '../core/dies.js';

/**
 * A die layout's identity, independent of the order its dies arrive in: two 32-bit sums of a hash of
 * each die's grid position, with the count. Wafers of one lot share it.
 */
export function layoutKey(dies: readonly PositionedDie[]): string {
  let a = 0, b = 0;
  for (let i = 0; i < dies.length; i++) {
    let h = Math.imul(dies[i].x | 0, 0x9e3779b1) ^ Math.imul(dies[i].y | 0, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    a = (a + (h ^ (h >>> 16))) | 0;
    b = (b + Math.imul(h, 0x27d4eb2f) + 0x165667b1) | 0;
  }
  return `${dies.length}:${a >>> 0}:${b >>> 0}`;
}

/** A value from a bounded cache, made and kept if absent; the oldest entry goes once there are more than `limit`. */
export function remember<T>(cache: Map<string, T>, key: string, limit: number, make: () => T): T {
  let v = cache.get(key);
  if (v === undefined) {
    v = make();
    cache.set(key, v);
    if (cache.size > limit) cache.delete(cache.keys().next().value!);
  }
  return v;
}

/**
 * Fail counts are taken up to the top of a band 5% wide, so the wafers of a lot share a few null
 * distributions instead of drawing one each. For the cluster null rounding up only makes the test stricter
 * (more fails scattered make larger groups by chance); for the pattern classifier's it is a close
 * approximation, since the chance of a shape changes smoothly with the fail rate.
 */
export function failBand(failCount: number, n: number): number {
  if (failCount <= 20) return failCount;
  return Math.min(n, Math.ceil(20 * 1.05 ** Math.ceil(Math.log(failCount / 20) / Math.log(1.05))));
}
