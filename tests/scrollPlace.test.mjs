// The reader's place in the lot when the cards change size: the first card in view stays at the top, and going back returns there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCardPlace } from '../dist/packages/canvas-adapter/scrollPlace.js';

/** Ten cards in a column in a scrolling box 400 high; `size` is a card's height. The box scrolls no further than its content. */
function box() {
  const b = { size: 300, top: 0 };
  const max = () => Math.max(0, b.size * 10 - 400);
  const scroller = { get scrollTop() { return Math.min(b.top, max()); }, set scrollTop(v) { b.top = Math.max(0, Math.min(v, max())); }, get scrollHeight() { return b.size * 10; }, clientHeight: 400, parentElement: null };
  const ownerDocument = { body: {}, documentElement: {}, defaultView: { getComputedStyle: () => ({ overflowY: 'auto' }), scrollBy() {} } };
  const cards = Array.from({ length: 10 }, (_, i) => ({ parentElement: scroller, ownerDocument, getBoundingClientRect: () => { const top = i * b.size - scroller.scrollTop; return { top, bottom: top + b.size, left: 0, height: b.size }; } }));
  const place = createCardPlace(() => cards, () => 0);
  return { scroller, cards, place, resize: size => place.keep(() => { b.size = size; scroller.scrollTop = b.top; }), top: i => cards[i].getBoundingClientRect().top };
}

test('the first card in view stays where it was', () => {
  const b = box();
  b.scroller.scrollTop = 1500;
  b.resize(100);
  assert.equal(b.top(5), 0);
});

test('when every small card fits, going back returns to the card that was left', () => {
  const b = box();
  b.scroller.scrollTop = 1520;
  b.resize(30);
  assert.equal(b.scroller.scrollTop, 0);
  b.resize(300);
  assert.equal(b.top(5), -20);
});

test('a scroll since, or a new order, makes the place the one now in view', () => {
  const b = box();
  b.scroller.scrollTop = 1500;
  b.resize(100);
  b.scroller.scrollTop = 200;
  b.resize(300);
  assert.equal(b.top(2), 0);
  b.resize(30);
  b.place.forget();
  b.resize(300);
  assert.equal(b.scroller.scrollTop, 0);
});
