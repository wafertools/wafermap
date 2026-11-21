// The words a plot says its data in.
//
// The plots are written for wafers: a row is a wafer, what a row counts is dies, the outcome of a die is its hard bin,
// and a pass share is a yield. A host that charts something else (orders by region, tickets by team) says its own
// words once, and every title, axis, footnote, tooltip, menu and hint in the plots uses them. The defaults are the
// wafer words, so nothing changes for a plot of real wafers.
//
// Pure, no DOM.

/** A thing and its plural: "wafer", "wafers". */
export interface Noun { one: string; many: string }

export interface PlotWords {
  /** What one row of the table is: wafer. */
  row: Noun;
  /**
   * What a row's counts are counts of: die. `null` when the rows have no counts, so nothing is said about how many
   * items they hold and no field offers one.
   */
  item: Noun | null;
  /** The outcome of an item: `field` names it as a field ("Hard bin"), `value` prefixes a number ("Bin 3"). */
  outcome: { field: string; value: string };
  /** The share of items with a good outcome: Yield. */
  rate: string;
  /** Names for outcomes by number, in place of "Bin 3": `{ 1: 'On time', 2: 'Late' }`. */
  outcomeNames?: Readonly<Record<number, string>>;
}

export const WAFER_WORDS: PlotWords = {
  row: { one: 'wafer', many: 'wafers' },
  item: { one: 'die', many: 'dies' },
  outcome: { field: 'Hard bin', value: 'Bin' },
  rate: 'Yield',
};

/**
 * What a host may say: any part, a noun as one word (made plural by adding "s") or as `[one, many]`.
 * @experimental May change or be removed without notice.
 */
export interface PlotWordsInput {
  row?: string | readonly [string, string] | Noun;
  item?: string | readonly [string, string] | Noun | null;
  /** The field's name; or `{ field, value }` to name the prefix of a number as well ("Outcome", "Order"). */
  outcome?: string | { field?: string; value?: string };
  rate?: string;
  outcomeNames?: Readonly<Record<string | number, string>>;
}

const toNoun = (n: string | readonly [string, string] | Noun): Noun =>
  typeof n === 'string' ? { one: n, many: `${n}s` } : Array.isArray(n) ? { one: n[0], many: n[1] } : (n as Noun);

/** The words of a host, over the wafer words where it said nothing. */
export function resolveWords(input?: PlotWordsInput): PlotWords {
  if (!input) return WAFER_WORDS;
  const o = input.outcome;
  const names: Record<number, string> = {};
  for (const [k, v] of Object.entries(input.outcomeNames ?? {})) if (typeof v === 'string' && v.trim() !== '' && /^\d+$/.test(k)) names[Number(k)] = v;
  return {
    row: input.row === undefined ? WAFER_WORDS.row : toNoun(input.row),
    item: input.item === undefined ? WAFER_WORDS.item : input.item === null ? null : toNoun(input.item),
    outcome: typeof o === 'string' ? { field: o, value: WAFER_WORDS.outcome.value }
      : { field: o?.field ?? WAFER_WORDS.outcome.field, value: o?.value ?? WAFER_WORDS.outcome.value },
    rate: input.rate ?? WAFER_WORDS.rate,
    ...(Object.keys(names).length ? { outcomeNames: names } : {}),
  };
}

/** A sentence-initial form: "wafer" as "Wafer". */
export const cap = (s: string): string => (s.length ? s[0].toUpperCase() + s.slice(1) : s);

/** The noun for a count: "1 wafer", "72 wafers". */
export const counted = (n: number, noun: Noun): string => `${n.toLocaleString('en-GB')} ${n === 1 ? noun.one : noun.many}`;

/** An outcome as a category reads: its name where the host gave one, else "Bin 3". */
export const outcomeLabel = (w: PlotWords, bin: number): string => w.outcomeNames?.[bin] ?? `${w.outcome.value} ${bin}`;

/** The number an outcome label stands for, by its name or by "Bin 3"; `undefined` for any other label. */
export function outcomeOfLabel(w: PlotWords, label: string): number | undefined {
  if (w.outcomeNames) for (const [bin, name] of Object.entries(w.outcomeNames)) if (name === label) return Number(bin);
  const prefix = `${w.outcome.value} `;
  if (!label.startsWith(prefix)) return undefined;
  const rest = label.slice(prefix.length);
  return /^-?\d+$/.test(rest) ? Number(rest) : undefined;
}

/** Whether these are the wafer words, for text that must stay exactly as it always was. */
export const isWaferWords = (w: PlotWords): boolean => w === WAFER_WORDS;
