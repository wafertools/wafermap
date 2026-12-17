import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { makeListSelect } from '../dist/packages/canvas-adapter/charts/chartShell.js';
import { openCommandMenu, wireTooltip } from '../dist/packages/canvas-adapter/toolbar.js';

// Popups live in a shared layer, not beside their control, so each one has to
// leave with it: a view rebuilt under an open popup must not strand it.
async function withPage(fn) {
  const dom = new JSDOM('<!doctype html><html><body><div id="view"></div></body></html>', { pretendToBeVisual: true });
  const previous = { document: globalThis.document, window: globalThis.window };
  Object.assign(globalThis, { document: dom.window.document, window: dom.window });
  try {
    await fn(dom.window.document, dom.window);
  } finally {
    Object.assign(globalThis, previous);
  }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];

function openList(doc) {
  const view = doc.getElementById('view');
  const select = makeListSelect(options, 'a', () => {}, { ownerDocument: doc });
  view.append(select);
  select.click();
  assert.ok(doc.querySelector('[role="listbox"]'), 'the list opens');
  return view;
}

test('an open list closes when its control leaves the page', () => withPage(async doc => {
  openList(doc).replaceChildren();
  await tick();
  assert.equal(doc.querySelector('[role="listbox"]'), null);
}));

test('an open list closes on a click outside, even one that is stopped', () => withPage(async (doc, win) => {
  openList(doc);
  const other = doc.createElement('button');
  other.addEventListener('click', e => e.stopPropagation());
  doc.body.append(other);
  other.click();
  assert.equal(doc.querySelector('[role="listbox"]'), null);
}));

test('an open list closes when the window loses focus', () => withPage(async (doc, win) => {
  openList(doc);
  win.dispatchEvent(new win.Event('blur'));
  assert.equal(doc.querySelector('[role="listbox"]'), null);
}));

test('a command menu closes when its control leaves the page', () => withPage(async doc => {
  const view = doc.getElementById('view');
  const anchor = doc.createElement('button');
  view.append(anchor);
  openCommandMenu(anchor.getBoundingClientRect(), anchor, [{ label: 'Do', onClick: () => {} }], 'Actions', { trigger: anchor });
  assert.ok(doc.querySelector('[role="menu"]'));
  view.replaceChildren();
  await tick();
  assert.equal(doc.querySelector('[role="menu"]'), null);
}));

test('a clicked control shows no tip again until the pointer has left it', () => withPage(async (doc, win) => {
  const button = doc.createElement('button');
  doc.body.append(button);
  wireTooltip(button, 'What this does');
  const move = type => button.dispatchEvent(new win.MouseEvent(type, { bubbles: true }));
  const shown = () => [...doc.querySelectorAll('div')].some(d => d.textContent === 'What this does' && d.style.display === 'block');
  move('mouseenter');
  assert.ok(shown());
  move('pointerdown');
  move('mousemove');
  assert.ok(!shown(), 'nothing over what the click opened');
  move('mouseleave');
  move('mouseenter');
  assert.ok(shown());
}));

test('a control rebuilt by its own click shows no tip under a resting pointer', () => withPage(async (doc, win) => {
  const make = () => { const b = doc.createElement('button'); doc.body.append(b); wireTooltip(b, 'What this does'); return b; };
  const at = (el, type, x) => el.dispatchEvent(new win.MouseEvent(type, { bubbles: true, clientX: x, clientY: 5 }));
  const shown = () => [...doc.querySelectorAll('div')].some(d => d.textContent === 'What this does' && d.style.display === 'block');
  const first = make();
  at(first, 'pointerdown', 10);
  first.remove();
  const second = make();
  at(second, 'mouseenter', 10);
  assert.ok(!shown());
  at(second, 'mousemove', 14);
  assert.ok(shown(), 'moving the pointer brings the tip back');
}));

test('focus moved after a pointer press shows no tip; after a key it does', () => withPage(async (doc, win) => {
  const opener = doc.createElement('button');
  const row = doc.createElement('button');
  doc.body.append(opener, row);
  wireTooltip(row, 'What this does');
  const shown = () => [...doc.querySelectorAll('div')].some(d => d.textContent === 'What this does' && d.style.display === 'block');
  opener.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
  row.focus();
  assert.ok(!shown(), 'a menu opened with the mouse keeps its rows clear');
  row.blur();
  opener.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  row.focus();
  assert.ok(shown());
}));
