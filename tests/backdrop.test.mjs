import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backdropOf } from '../dist/packages/canvas-adapter/backdrop.js';

/** A chain of elements, nearest ancestor first, under the element asked about. */
function under(...layers) {
  const doc = { defaultView: { getComputedStyle: n => n.style } };
  let parent = null;
  for (const [backgroundColor, backgroundImage = 'none'] of [...layers].reverse()) {
    parent = { ownerDocument: doc, parentElement: parent, style: { backgroundColor, backgroundImage }, getRootNode: () => ({}) };
  }
  return { ownerDocument: doc, parentElement: parent, getRootNode: () => ({}) };
}

test('the nearest solid ancestor background is the backdrop', () => {
  assert.equal(backdropOf(under(['rgba(0, 0, 0, 0)'], ['rgb(28, 28, 30)'], ['rgb(255, 255, 255)'])), 'rgb(28, 28, 30)');
  assert.equal(backdropOf(under(['color(srgb 0.1 0.1 0.1)'])), 'color(srgb 0.1 0.1 0.1)');
});

test('with nothing painted up to the root, the backdrop is the browser page colour', () => {
  assert.equal(backdropOf(under(['rgba(0, 0, 0, 0)'], ['transparent'])), 'Canvas');
});

test('no single colour behind an image or translucent layer', () => {
  assert.equal(backdropOf(under(['rgb(1, 2, 3)', 'linear-gradient(red, blue)'])), null);
  assert.equal(backdropOf(under(['rgba(0, 0, 0, 0.5)'], ['rgb(1, 2, 3)'])), null);
  assert.equal(backdropOf(under(['oklch(0.5 0.1 200 / 40%)'], ['rgb(1, 2, 3)'])), null);
});
