// The metadata fields strip (buildFacetSummaryChips): it fills the width it has and
// overflows behind "N more fields" only when it must. jsdom has no layout, so widths
// are stubbed: a text measures 7px a character, and the strip's width is set by the test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
dom.window.HTMLElement.prototype.getBoundingClientRect = function () { return { width: this.textContent.length * 7, height: 10, top: 0, left: 0, right: 0, bottom: 0 }; };

const observers = [];
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() {} };

const { buildFacetSummaryChips } = await import('../dist/packages/canvas-adapter/summaryPanel.js');

const v = (...xs) => xs.map(value => ({ value }));
const TABLE = [
  { key: 'node', values: v('N1') },
  { key: 'lot', values: v('LOT-A') },
  { key: 'product', values: v('DEV-1') },
  { key: 'split', values: v('TT', 'FF', 'SS', 'FS', 'SF') },
  { key: 'tester', values: v('T1') },
];

/** A strip `px` wide. 0 is "not laid out yet". */
function strip(px, table = TABLE) {
  const before = observers.length;
  const row = buildFacetSummaryChips(table);
  Object.defineProperty(row, 'clientWidth', { configurable: true, get: () => px });
  observers.slice(before).forEach(o => o.cb());          // the observer's first delivery
  return row;
}
const chips = (row) => [...row.children].filter(c => c.tagName === 'SPAN' && c.style.visibility !== 'hidden' && c.style.position !== 'absolute');
const shown = (row) => chips(row).filter(c => c.style.display !== 'none').map(c => c.textContent);
const toggle = (row) => row.querySelector('button');
const toggleText = (row) => toggle(row).style.display === 'none' ? null : toggle(row).textContent;

test('with no width yet, the primary fields show with three values and the rest wait behind the button', () => {
  const row = strip(0);
  assert.deepEqual(shown(row), ['Lot: LOT-A', 'Product: DEV-1', 'Split (5): TT, FF, SS, …']);
  assert.equal(toggleText(row), '2 more fields');
});

test('with room for everything, every field shows and there is no button', () => {
  const row = strip(2000);
  assert.deepEqual(shown(row), ['Lot: LOT-A', 'Product: DEV-1', 'Split: TT, FF, SS, FS, SF', 'Node: N1', 'Tester: T1']);
  assert.equal(toggleText(row), null);
});

test('fields are taken in priority order: lot, product, program, split, then the rest', () => {
  const row = strip(2000);
  assert.deepEqual(shown(row).map(s => s.split(':')[0]), ['Lot', 'Product', 'Split', 'Node', 'Tester']);
});

test('a narrower strip drops the last fields first and counts them on the button', () => {
  // Lot (70px) + Product (98) + the "N more fields" button (91) fit in 270; a Split with even one value does not.
  const row = strip(270);
  assert.deepEqual(shown(row).slice(0, 2), ['Lot: LOT-A', 'Product: DEV-1']);
  const n = TABLE.length - shown(row).length;
  assert.equal(toggleText(row), `${n} more field${n === 1 ? '' : 's'}`);
  assert.ok(n >= 1);
});

test('a field lists fewer values before it gives way, and says how many there are', () => {
  // Lot (70) + Product (98) + the button (91) leave 161px: room for two of Split's five values, not three.
  const row = strip(420);
  const split = shown(row).find(s => s.startsWith('Split'));
  assert.ok(split, shown(row).join(' | '));
  assert.match(split, /^Split \(5\): .+, …$/);
  assert.equal(split, 'Split (5): TT, FF, …');
});

test('every value lists when there is room, with no count or ellipsis', () => {
  const row = strip(2000);
  assert.ok(shown(row).includes('Split: TT, FF, SS, FS, SF'));
});

test('the first field always shows, clipped if it must, rather than an empty strip', () => {
  const row = strip(30);
  assert.equal(shown(row).length, 1);
  assert.ok(shown(row)[0].startsWith('Lot'));
  assert.equal(toggleText(row), `${TABLE.length - 1} more fields`);
});

test('the button opens a card listing every field with all its values, and closes it again; the strip itself never grows', () => {
  const row = strip(200);
  const cardOf = () => [...document.querySelectorAll('[role="dialog"][aria-label="All fields"]')];
  const before = shown(row).slice();
  toggle(row).click();
  assert.equal(toggle(row).getAttribute('aria-expanded'), 'true');
  assert.equal(cardOf().length, 1);
  const text = cardOf()[0].textContent;
  for (const f of ['Lot', 'Product', 'Split', 'Node', 'Tester']) assert.ok(text.includes(f), `${f} is listed`);
  assert.ok(text.includes('TT, FF, SS, FS, SF'), 'every value of Split, not a shortened list');
  assert.deepEqual(shown(row), before, 'the strip is as it was');
  assert.equal(row.style.flexWrap, 'nowrap');
  toggle(row).click();
  assert.equal(cardOf().length, 0);
  assert.equal(toggle(row).getAttribute('aria-expanded'), 'false');
});

test('Escape and a click outside close the card; Escape returns focus to the button', () => {
  const row = strip(200);
  document.body.appendChild(row);
  const cards = () => document.querySelectorAll('[role="dialog"][aria-label="All fields"]').length;
  toggle(row).click();
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(cards(), 0);
  assert.equal(document.activeElement, toggle(row));
  toggle(row).click();
  document.body.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
  assert.equal(cards(), 0);
  row.remove();
});

test('widening the strip gives fields back, and narrowing it takes them away', () => {
  const row = strip(2000);
  assert.equal(toggleText(row), null);
  Object.defineProperty(row, 'clientWidth', { configurable: true, get: () => 170 });
  observers.at(-1).cb();
  assert.ok(toggleText(row));
  Object.defineProperty(row, 'clientWidth', { configurable: true, get: () => 2000 });
  observers.at(-1).cb();
  assert.equal(toggleText(row), null);
});

test('an empty table builds no strip', () => {
  assert.equal(buildFacetSummaryChips([]), null);
});

test('a field is never squeezed to nothing beside its neighbours, where its text would draw over theirs', () => {
  const row = strip(0);
  const spans = chips(row);
  assert.ok(spans.length >= 3);
  assert.ok(spans.every(c => c.style.flexShrink === '0'), 'every field keeps its width (the first, when it is the one that is cut, may shrink)');
});

test('a strip moved into another window is watched by that window\'s own ResizeObserver', async () => {
  const other = new JSDOM('<!doctype html><html><body></body></html>');
  const made = [];
  other.window.ResizeObserver = class { constructor(cb) { this.cb = cb; made.push(this); } observe() {} disconnect() {} };
  const row = strip(300);
  const before = observers.length;
  other.window.document.body.appendChild(row);          // adopted into the other document
  await new Promise(r => setTimeout(r, 700));
  assert.ok(made.length >= 1, 'an observer made by the window the strip is in');
  assert.ok(observers.length >= before);
});
