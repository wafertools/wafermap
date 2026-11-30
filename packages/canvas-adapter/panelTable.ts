// ── The Summary panel's one table ─────────────────────────────────────────────
// Every detail view the panel opens (wafers, regions, bins, tests, an item's chart table) is this table, so they read
// and behave alike: each column header sorts (again to reverse, the order marked ▲/▼ and in `aria-sort`), a "how much"
// column carries a bar beside its number, and a row that has dies shows them on the map when clicked.

import { QUANTITY_MIX, quantityColor } from './charts/palette.js';
import { CLR, FONT, LEADING, RADIUS, SPACE, wireControlHover, wireTooltip } from './toolbar.js';

/**
 * The fill of a "how much" bar: the charts' one quantity colour, made pale against the panel so a column of bars reads as
 * a quiet measure, on a light theme and a dark one alike.
 */
export const QUANTITY_BAR = `color-mix(in srgb, var(--wmap-data-quantity, ${quantityColor()}) ${QUANTITY_MIX}%, ${CLR.panelBg})`;

/** The width of a bar's track: room for the bar beside its figure in the panel's narrow column. */
const BAR_TRACK_PX = 56;

export interface PanelTableColumn<R> {
  key: string;
  label: string;
  /** Sorts on this; a number sorts numerically, a string in natural order ("W2" before "W10"). */
  value: (r: R) => number | string | undefined;
  /** As shown; the value as text when omitted. */
  text?: (r: R) => string;
  /** Right-aligned, tabular figures. */
  numeric?: boolean;
  /** Draws the value as a bar (0 to the column's largest value) before the number. `colour` per row, else the quantity colour. */
  bar?: { colour?: (r: R) => string | undefined };
  /** A small colour swatch before the text (a bin's colour). */
  swatch?: (r: R) => string | undefined;
}

export interface PanelTableSort { key: string; dir: 1 | -1 }

export interface PanelTableOptions<R> {
  columns: PanelTableColumn<R>[];
  rows: R[];
  /** The table's sort, kept by the caller across re-renders and changed in place by a header click. */
  sort: PanelTableSort;
  /** A row's stable key, for the selected row. */
  rowKey: (r: R) => string;
  /** The row whose dies the map shows now, or the rows when it can show several. */
  activeKey?: string | ReadonlySet<string> | null;
  /** Shows a row's dies on the map. Omitted, or undefined for a row, ⇒ the row does not act. */
  onRow?: (r: R) => ((e: MouseEvent) => void) | undefined;
  /** A row's tooltip. */
  rowTip?: (r: R) => string | undefined;
  /** A small link at a row's end (Open a wafer), separate from the row's own action. */
  rowLink?: (r: R) => { label: string; ariaLabel: string; onClick: () => void } | undefined;
  /** Redraws the table after a sort change (the caller owns where it sits). */
  rerender: () => void;
  ownerDocument?: Document;
}

const compare = (a: number | string | undefined, b: number | string | undefined): number => {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
};

export function buildPanelTable<R>(o: PanelTableOptions<R>): HTMLTableElement {
  const doc = o.ownerDocument ?? document;
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration> = {}, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    Object.assign(e.style, style);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const table = mk('table', { width: '100%', borderCollapse: 'collapse', fontSize: FONT.body, lineHeight: LEADING.base, color: CLR.text });
  const col = o.columns.find(c => c.key === o.sort.key);
  const rows = col ? [...o.rows].sort((a, b) => compare(col.value(a), col.value(b)) * o.sort.dir) : o.rows;
  const max = new Map(o.columns.filter(c => c.bar).map(c => [c.key, Math.max(0, ...o.rows.map(r => Number(c.value(r)) || 0)) || 1]));

  const head = mk('tr');
  for (const c of o.columns) {
    const on = c.key === o.sort.key;
    // A bar column's heading starts over its bar and runs over its figure: it names both.
    const th = mk('th', { textAlign: c.numeric && !c.bar ? 'right' : 'left', fontWeight: '500', color: CLR.label, padding: `${SPACE.xs} ${SPACE.xs}`,
      borderBottom: `1px solid ${CLR.separator}`, whiteSpace: 'nowrap' });
    th.setAttribute('aria-sort', on ? (o.sort.dir > 0 ? 'ascending' : 'descending') : 'none');
    if (c.bar) th.colSpan = 2;
    const b = mk('button', { font: 'inherit', color: 'inherit', background: 'none', border: 'none', padding: '0', cursor: 'pointer' },
      `${c.label}${on ? (o.sort.dir > 0 ? ' ▲' : ' ▼') : ''}`) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.wmapSort = c.key;
    wireTooltip(b, `Sort by ${c.label.toLowerCase()}${on ? ', the other way' : ''}`);
    wireControlHover(b, 'bare');
    b.addEventListener('click', () => {
      if (o.sort.key === c.key) o.sort.dir = o.sort.dir > 0 ? -1 : 1;
      else { o.sort.key = c.key; o.sort.dir = c.numeric ? -1 : 1; }
      o.rerender();
    });
    th.appendChild(b);
    head.appendChild(th);
  }
  if (o.rowLink) head.appendChild(mk('th', { borderBottom: `1px solid ${CLR.separator}` }));
  table.appendChild(head);

  for (const r of rows) {
    const key = o.rowKey(r);
    const act = o.onRow?.(r);
    const active = typeof o.activeKey === 'string' ? o.activeKey === key : !!o.activeKey?.has(key);
    const tr = mk('tr', { background: active ? CLR.bgActive : '', cursor: act ? 'pointer' : 'default' });
    tr.dataset.wmapRow = key;
    o.columns.forEach((c, i) => {
      if (c.bar) {
        const v = Number(c.value(r)) || 0;
        const cell = mk('td', { padding: `${SPACE.xs} 0 ${SPACE.xs} ${SPACE.xs}`, borderBottom: `1px solid ${CLR.separator}` });
        // A fixed-width track: a cell holding only a percentage-wide bar has no width of its own, and a table squeezes it
        // to nothing.
        const track = mk('span', { display: 'block', width: `${BAR_TRACK_PX}px` });
        const bar = mk('span', { display: 'block', height: '8px', borderRadius: RADIUS.control,
          width: `${Math.round(100 * v / max.get(c.key)!)}%`, background: c.bar.colour?.(r) ?? QUANTITY_BAR });
        track.setAttribute('aria-hidden', 'true');
        track.appendChild(bar);
        cell.appendChild(track);
        tr.appendChild(cell);
      }
      const td = mk('td', { padding: `${SPACE.xs} ${SPACE.xs}`, borderBottom: `1px solid ${CLR.separator}`, textAlign: c.numeric ? 'right' : 'left',
        fontVariantNumeric: c.numeric ? 'tabular-nums' : '', whiteSpace: c.numeric ? 'nowrap' : '',
        // A long value wraps inside its cell: the table never grows wider than the panel and pushes its last column out of reach.
        overflowWrap: c.numeric ? '' : 'anywhere' });
      const text = c.text ? c.text(r) : String(c.value(r) ?? '—');
      const colour = c.swatch?.(r);
      const holder: HTMLElement = i === 0 && act ? mk('button', { font: 'inherit', color: 'inherit', background: 'none', border: 'none', padding: '0',
        cursor: 'pointer', textAlign: 'left', display: 'inline-flex', alignItems: 'center', gap: SPACE.xs, fontWeight: active ? '600' : '400' }) : td;
      if (holder !== td) wireControlHover(holder, 'bare');
      if (colour) {
        const sw = mk('span', { display: 'inline-block', width: '10px', height: '10px', borderRadius: RADIUS.control, background: colour, flexShrink: '0',
          marginRight: holder === td ? SPACE.xs : '0', verticalAlign: '-1px' });
        sw.setAttribute('aria-hidden', 'true');
        holder.appendChild(sw);
      }
      holder.appendChild(doc.createTextNode(text));
      if (holder !== td) {
        const btn = holder as HTMLButtonElement;
        btn.type = 'button';
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        const tip = o.rowTip?.(r);
        if (tip) wireTooltip(btn, tip);
        btn.addEventListener('click', e => { e.stopPropagation(); act!(e); });
        td.appendChild(btn);
      }
      tr.appendChild(td);
    });
    if (o.rowLink) {
      const td = mk('td', { padding: `${SPACE.xs} ${SPACE.xs}`, borderBottom: `1px solid ${CLR.separator}`, textAlign: 'right', whiteSpace: 'nowrap' });
      const link = o.rowLink(r);
      if (link) {
        const a = mk('button', { font: 'inherit', fontSize: FONT.body, color: CLR.icon, background: 'none', border: 'none', padding: '0',
          cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: '2px' }, link.label) as HTMLButtonElement;
        a.type = 'button';
        a.setAttribute('aria-label', link.ariaLabel);
        wireControlHover(a, 'bare');
        a.addEventListener('click', e => { e.stopPropagation(); link.onClick(); });
        td.appendChild(a);
      }
      tr.appendChild(td);
    }
    if (act) {
      tr.addEventListener('click', e => act(e));
      tr.addEventListener('mouseenter', () => { if (!active) tr.style.background = CLR.bgHover; });
      tr.addEventListener('mouseleave', () => { tr.style.background = active ? CLR.bgActive : ''; });
    }
    table.appendChild(tr);
  }
  return table;
}
