import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { makeListSelect } from '../dist/packages/canvas-adapter/charts/chartShell.js';
import { openCommandMenu } from '../dist/packages/canvas-adapter/toolbar.js';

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
