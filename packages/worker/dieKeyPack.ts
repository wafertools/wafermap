/**
 * The die keys of an analysis, packed to cross the worker boundary.
 *
 * Every finding lists its dies by key (`"x,y"`). The wafers of a lot share one set of positions, so a lot's findings
 * hold a few thousand different keys, repeated millions of times, and a structured clone costs time for each one
 * (1 to 1.5 s for 266,000 dies in WebKitGTK). Packed, each key is sent once and the lists are numbers, which are moved.
 */
export interface PackedDieKeys {
  /** Every different key, once. */
  keys: string[];
  /** The lists one after another, as positions in `keys`; list `i` runs from `starts[i]` to `starts[i + 1]`. */
  entries: Int32Array;
  starts: Int32Array;
  /** Where each list was: `holders[i][props[i]]` is list `lists[i]`. The clone keeps these the same objects as in the analysis. */
  holders: Array<Record<string, unknown>>;
  props: string[];
  lists: number[];
}

/**
 * Takes every die-key list out of `roots` and returns them packed, with what to transfer. **Changes the analysis in
 * place**: only for one the sender discards once it is posted. `unpackDieKeys` puts the lists back.
 */
export function packDieKeys(roots: unknown): { packed: PackedDieKeys; transfer: ArrayBuffer[] } {
  const keyIndex = new Map<string, number>();
  const listIndex = new Map<string[], number>();
  // The different lists. Findings on one region hold equal lists, on every wafer: found by length and end keys, then compared.
  const lists: string[][] = [];
  const alike = new Map<string, number[]>();
  const indexOf = (list: string[]): number => {
    const ends = `${list.length} ${list[0]} ${list[list.length >> 1]} ${list[list.length - 1]}`;
    const candidates = alike.get(ends);
    const same = candidates?.find(i => lists[i].every((key, j) => key === list[j]));
    if (same !== undefined) return same;
    const i = lists.push(list) - 1;
    if (candidates) candidates.push(i); else alike.set(ends, [i]);
    return i;
  };
  const packed = { holders: [] as PackedDieKeys['holders'], props: [] as string[], lists: [] as number[] };
  const take = (holder: Record<string, unknown>, prop: string): void => {
    const list = holder[prop];
    if (!Array.isArray(list)) return;
    let i = listIndex.get(list);
    if (i === undefined) listIndex.set(list, i = indexOf(list));
    packed.holders.push(holder); packed.props.push(prop); packed.lists.push(i);
    holder[prop] = null;
  };
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { if (typeof value[0] === 'object') value.forEach(visit); return; }
    const holder = value as Record<string, unknown>;
    for (const prop of Object.keys(holder)) {
      if (prop === 'dieKeys') take(holder, prop);
      else if (prop === 'dieKeysByWafer' && holder[prop]) {
        const byWafer = holder[prop] as Record<string, unknown>;
        for (const wafer of Object.keys(byWafer)) take(byWafer, wafer);
      } else visit(holder[prop]);
    }
  };
  visit(roots);

  const starts = new Int32Array(lists.length + 1);
  let total = 0, n = 0;
  for (const list of lists) { total += list.length; starts[++n] = total; }
  const entries = new Int32Array(total);
  let at = 0;
  for (const list of lists) {
    for (const key of list) {
      let k = keyIndex.get(key);
      if (k === undefined) keyIndex.set(key, k = keyIndex.size);
      entries[at++] = k;
    }
  }
  return { packed: { keys: [...keyIndex.keys()], entries, starts, ...packed }, transfer: [entries.buffer, starts.buffer] };
}

/** Puts the lists `packDieKeys` took out back in the analysis they came with. */
export function unpackDieKeys({ keys, entries, starts, holders, props, lists }: PackedDieKeys): void {
  const made: string[][] = [];
  for (let i = 0; i + 1 < starts.length; i++) {
    const list = new Array<string>(starts[i + 1] - starts[i]);
    for (let j = 0; j < list.length; j++) list[j] = keys[entries[starts[i] + j]];
    made.push(list);
  }
  holders.forEach((holder, i) => { holder[props[i]] = made[lists[i]]; });
}
