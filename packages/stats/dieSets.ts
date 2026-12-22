/**
 * Sets of dies as bits, for comparing the dies of many findings. A lot's findings name the same few thousand positions
 * again and again, so each position gets a number and a set is one bit per position, a run of bits for each wafer.
 */
import type { StatsFinding } from './types.js';

export interface DieSet {
  size: number;
  /** Bits by wafer index as text; `''` holds dies named without a wafer (a wafer's own findings). */
  bits: Map<string, Uint32Array>;
}

const bitCount = (v: number): number => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};

const countBits = (bits: Uint32Array): number => {
  let n = 0;
  for (let i = 0; i < bits.length; i++) if (bits[i] !== 0) n += bitCount(bits[i]);
  return n;
};

/** How many bits two runs share; a run is only as long as the positions known when it was made. */
const sharedBits = (a: Uint32Array, b: Uint32Array): number => {
  let n = 0;
  for (let i = Math.min(a.length, b.length) - 1; i >= 0; i--) { const v = a[i] & b[i]; if (v !== 0) n += bitCount(v); }
  return n;
};

/** How many dies are in both sets. */
export function sharedDies(a: DieSet, b: DieSet): number {
  const [few, many] = a.bits.size <= b.bits.size ? [a, b] : [b, a];
  let n = 0;
  for (const [wafer, bits] of few.bits) {
    const other = many.bits.get(wafer);
    if (other) n += bits === other ? countBits(bits) : sharedBits(bits, other);
  }
  return n;
}

/** Makes the sets of one synthesis. Sets from different makers number their positions differently: never compare them. */
export class DieSets {
  private readonly positions = new Map<string, number>();
  /** Findings share their lists (a merged twin, a pattern and what it explains), so a list is read once. */
  private readonly byList = new WeakMap<readonly string[], Uint32Array>();
  private readonly byFinding = new WeakMap<StatsFinding, DieSet>();

  private bitsOf(list: readonly string[]): Uint32Array {
    let bits = this.byList.get(list);
    if (bits) return bits;
    const at = new Int32Array(list.length);
    for (let i = 0; i < list.length; i++) {
      let p = this.positions.get(list[i]);
      if (p === undefined) this.positions.set(list[i], p = this.positions.size);
      at[i] = p;
    }
    bits = new Uint32Array((this.positions.size + 31) >>> 5);
    for (let i = 0; i < at.length; i++) bits[at[i] >>> 5] |= 1 << (at[i] & 31);
    this.byList.set(list, bits);
    return bits;
  }

  /** The dies of these lists, each with its wafer (`''` for dies named without one). */
  of(lists: Iterable<readonly [wafer: string, dieKeys: readonly string[]]>): DieSet {
    const bits = new Map<string, Uint32Array>();
    let size = 0;
    for (const [wafer, list] of lists) {
      if (list.length === 0) continue;
      const run = this.bitsOf(list);
      bits.set(wafer, run);
      size += countBits(run);
    }
    return { size, bits };
  }

  /** The finding's dies; a lot finding's by wafer. */
  ofFinding(f: StatsFinding): DieSet {
    let set = this.byFinding.get(f);
    if (set) return set;
    const h = f.highlight ?? { kind: 'none' };
    set = 'dieKeysByWafer' in h && h.dieKeysByWafer ? this.of(Object.entries(h.dieKeysByWafer))
      : 'dieKeys' in h && h.dieKeys ? this.of([['', h.dieKeys]])
      : { size: 0, bits: new Map() };
    this.byFinding.set(f, set);
    return set;
  }

  /** Every die in any of the sets. */
  union(sets: Iterable<DieSet>): DieSet {
    const bits = new Map<string, Uint32Array>();
    for (const set of sets) for (const [wafer, run] of set.bits) {
      const old = bits.get(wafer);
      const all = new Uint32Array(Math.max(old?.length ?? 0, run.length));
      if (old) all.set(old);
      for (let i = 0; i < run.length; i++) all[i] |= run[i];
      bits.set(wafer, all);
    }
    let size = 0;
    for (const run of bits.values()) size += countBits(run);
    return { size, bits };
  }
}
