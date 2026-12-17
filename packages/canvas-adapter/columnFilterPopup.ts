// The popup a table column's filter button opens: a range for a number column, a checklist for any other.
//
// It edits a copy and hands the result back on Apply, so a large table is filtered once, not on every keystroke.
// Escape or a press outside closes it with nothing changed and returns focus to the button that opened it.
// Laid on the shared menu layer (`menuLayerFor`) so a scrolling table cannot clip it and nothing outranks it.

import { CLR, FONT, RADIUS, SPACE, controlStyle, menuLayerFor, closeWithAnchor, wireControlHover } from './toolbar.js';
import { inputStyle } from './charts/chartShell.js';
import { FILTER_LIST_MAX, filterNumber, isOpenFilter, type ColumnFilter } from './tableFilter.js';

export interface FilterPopupOptions {
  anchor: HTMLElement;
  /** The column's heading, for the popup's name. */
  header: string;
  kind: 'range' | 'values';
  /** The filter in force on this column, if any. */
  current?: ColumnFilter;
  /** A number column: its smallest and largest value and how many cells hold none. */
  extent?: { min: number; max: number; blanks: number };
  /** Any other column: every distinct cell text and how often it occurs, most frequent first. */
  values?: ReadonlyArray<{ value: string; count: number }>;
  /** Apply. `null` removes the column's filter. */
  onApply: (filter: ColumnFilter | null) => void;
}

const button = (doc: Document, text: string): HTMLButtonElement => {
  const b = doc.createElement('button');
  b.type = 'button';
  b.textContent = text;
  Object.assign(b.style, { fontSize: FONT.body, padding: '3px 10px', borderRadius: RADIUS.control, ...controlStyle('outlined'), background: CLR.menuBg } as Partial<CSSStyleDeclaration>);
  wireControlHover(b);
  return b;
};

/** Open the popup under `anchor`; returns its close function. */
export function openFilterPopup(o: FilterPopupOptions): () => void {
  const doc = o.anchor.ownerDocument;
  const win = doc.defaultView ?? window;
  const pop = doc.createElement('div');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `Filter ${o.header}`);
  pop.dataset.wmapColumnFilter = o.header;
  Object.assign(pop.style, {
    position: 'fixed', pointerEvents: 'auto', boxSizing: 'border-box', width: '248px', maxHeight: '70vh', overflowY: 'auto',
    display: 'flex', flexDirection: 'column', gap: SPACE.md, padding: SPACE.lg,
    background: CLR.menuBg, color: CLR.text, border: `1px solid ${CLR.controlBorder}`, borderRadius: RADIUS.control,
    boxShadow: '0 4px 14px rgba(0,0,0,0.18)', fontSize: FONT.body,
  } as Partial<CSSStyleDeclaration>);

  const title = doc.createElement('div');
  title.textContent = o.header;
  Object.assign(title.style, { fontWeight: '600', color: CLR.value, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
  pop.appendChild(title);

  const apply = button(doc, 'Apply');
  const clear = button(doc, 'Clear');
  /** The filter to apply, `null` for none, or `undefined` when the entries are not valid (a message says why). */
  let collect: () => ColumnFilter | null | undefined = () => null;
  let first: HTMLElement | null = null;

  if (o.kind === 'range') {
    const cur = o.current?.kind === 'range' ? o.current : undefined;
    const field = (label: string, value: number | undefined, placeholder: string): HTMLInputElement => {
      const wrap = doc.createElement('label');
      Object.assign(wrap.style, { display: 'flex', alignItems: 'center', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
      const t = doc.createElement('span');
      t.textContent = label;
      Object.assign(t.style, { width: '34px', color: CLR.label } as Partial<CSSStyleDeclaration>);
      const input = doc.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.value = value === undefined ? '' : String(value);
      input.placeholder = placeholder;
      Object.assign(input.style, { ...inputStyle(), flex: '1', minWidth: '0' } as Partial<CSSStyleDeclaration>);
      wrap.append(t, input);
      pop.appendChild(wrap);
      return input;
    };
    const from = field('From', cur?.min, o.extent ? String(o.extent.min) : '');
    const to = field('To', cur?.max, o.extent ? String(o.extent.max) : '');
    first = from;
    let blank: HTMLInputElement | null = null;
    if ((o.extent?.blanks ?? 0) > 0 || cur?.blank) {
      const row = doc.createElement('label');
      Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
      blank = doc.createElement('input');
      blank.type = 'checkbox';
      blank.style.margin = '0';
      blank.checked = cur?.blank ?? false;
      const t = doc.createElement('span');
      t.textContent = `Include blank cells${o.extent ? ` (${o.extent.blanks.toLocaleString()})` : ''}`;
      row.append(blank, t);
      pop.appendChild(row);
    }
    const error = doc.createElement('div');
    error.setAttribute('role', 'alert');
    Object.assign(error.style, { color: CLR.label, minHeight: '0' } as Partial<CSSStyleDeclaration>);
    pop.appendChild(error);
    collect = () => {
      const lo = from.value.trim() === '' ? undefined : filterNumber(from.value);
      const hi = to.value.trim() === '' ? undefined : filterNumber(to.value);
      if ((lo !== undefined && !Number.isFinite(lo)) || (hi !== undefined && !Number.isFinite(hi))) { error.textContent = 'Enter numbers only.'; return undefined; }
      if (lo !== undefined && hi !== undefined && lo > hi) { error.textContent = 'From must not be above To.'; return undefined; }
      error.textContent = '';
      const f: ColumnFilter = { kind: 'range', ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}), blank: blank?.checked ?? false };
      return isOpenFilter(f) ? null : f;
    };
    for (const input of [from, to]) input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply.click(); } });
  } else {
    const all = o.values ?? [];
    const cur = o.current?.kind === 'values' ? o.current : undefined;
    const kept = new Set(cur ? cur.values : all.map(v => v.value));
    const search = doc.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search values';
    search.setAttribute('aria-label', `Search ${o.header} values`);
    Object.assign(search.style, { ...inputStyle(), width: '100%', boxSizing: 'border-box' } as Partial<CSSStyleDeclaration>);
    first = search;
    const bulk = doc.createElement('div');
    Object.assign(bulk.style, { display: 'flex', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
    const selectAll = button(doc, 'Select all');
    const selectNone = button(doc, 'Select none');
    bulk.append(selectAll, selectNone);
    const list = doc.createElement('div');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', `${o.header} values`);
    Object.assign(list.style, { display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '240px', overflowY: 'auto' } as Partial<CSSStyleDeclaration>);
    const note = doc.createElement('div');
    Object.assign(note.style, { color: CLR.label } as Partial<CSSStyleDeclaration>);

    const matching = (): ReadonlyArray<{ value: string; count: number }> => {
      const q = search.value.trim().toLowerCase();
      return q === '' ? all : all.filter(v => (v.value === '' ? '(blank)' : v.value).toLowerCase().includes(q));
    };
    const draw = () => {
      const m = matching();
      const shown = m.slice(0, FILTER_LIST_MAX);
      list.replaceChildren(...shown.map(v => {
        const row = doc.createElement('label');
        Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: SPACE.md, padding: '1px 0' } as Partial<CSSStyleDeclaration>);
        const cb = doc.createElement('input');
        cb.type = 'checkbox';
        cb.style.margin = '0';
        cb.checked = kept.has(v.value);
        cb.addEventListener('change', () => { if (cb.checked) kept.add(v.value); else kept.delete(v.value); });
        const text = doc.createElement('span');
        text.textContent = v.value === '' ? '(blank)' : v.value;
        Object.assign(text.style, { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as Partial<CSSStyleDeclaration>);
        const n = doc.createElement('span');
        n.textContent = v.count.toLocaleString();
        Object.assign(n.style, { color: CLR.label } as Partial<CSSStyleDeclaration>);
        row.append(cb, text, n);
        return row;
      }));
      note.textContent = m.length > shown.length ? `Showing ${shown.length} of ${m.length.toLocaleString()} values; search to find others.` : m.length === 0 ? 'No value matches.' : '';
    };
    search.addEventListener('input', draw);
    selectAll.addEventListener('click', () => { for (const v of matching()) kept.add(v.value); draw(); });
    selectNone.addEventListener('click', () => { for (const v of matching()) kept.delete(v.value); draw(); });
    pop.append(search, bulk, list, note);
    draw();
    collect = () => (all.every(v => kept.has(v.value)) ? null : { kind: 'values', values: all.filter(v => kept.has(v.value)).map(v => v.value) });
  }

  const actions = doc.createElement('div');
  Object.assign(actions.style, { display: 'flex', gap: SPACE.md, justifyContent: 'flex-end' } as Partial<CSSStyleDeclaration>);
  actions.append(clear, apply);
  pop.appendChild(actions);

  let closed = false;
  function close(refocus = true): void {
    if (closed) return;
    closed = true;
    pop.remove();
    doc.removeEventListener('pointerdown', onOutside, true);
    win.removeEventListener('blur', onBlur);
    o.anchor.setAttribute('aria-expanded', 'false');
    if (refocus) o.anchor.focus();
  }
  const onOutside = (e: Event) => { if (!pop.contains(e.target as Node) && !o.anchor.contains(e.target as Node)) close(false); };
  const onBlur = () => close(false);
  apply.addEventListener('click', () => {
    const f = collect();
    if (f === undefined) return;           // a message is showing; keep the popup open
    o.onApply(f);
    close();
  });
  clear.addEventListener('click', () => { o.onApply(null); close(); });
  pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
  doc.addEventListener('pointerdown', onOutside, true);
  win.addEventListener('blur', onBlur);

  menuLayerFor(o.anchor).appendChild(pop);
  o.anchor.setAttribute('aria-expanded', 'true');
  closeWithAnchor(o.anchor, () => !closed, () => close(false));
  const r = o.anchor.getBoundingClientRect();
  const w = pop.getBoundingClientRect().width || 248;
  pop.style.left = `${Math.max(4, Math.min(r.left, win.innerWidth - w - 4))}px`;
  pop.style.top = `${r.bottom + 4}px`;
  const h = pop.getBoundingClientRect().height;
  if (r.bottom + 4 + h > win.innerHeight - 4) pop.style.top = `${Math.max(4, r.top - h - 4)}px`;
  first?.focus();
  return () => close(false);
}
