// Which die, which dies and which viewport: the maths behind clicking, dragging and zooming a map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dieAt, diesInBox, inBox, zoomedAt, zoomedToBox } from '../dist/packages/canvas-adapter/mapGeometry.js';

// Nine 8 mm dies on a 10 mm pitch, drawn at 5 px/mm with the centre at (100, 100); y grows upwards on the map.
const at = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => ({ x: x * 10, y: y * 10 })));
const view = { dies: at.map(p => ({ x: p.x / 10, y: p.y / 10 })), hoverPoints: at, rectangles: at.map(p => ({ ...p, width: 8, height: 8 })) };
const vp = { originX: 100, originY: 100, ppm: 5, snapDist: 6 };
const name = d => d && `${d.x},${d.y}`;

test('a point finds its die, the nearest one in a gap, and none far away', () => {
  assert.equal(name(dieAt(view, vp, { x: 100, y: 100 })), '0,0');
  assert.equal(name(dieAt(view, vp, { x: 150, y: 50 })), '1,1', 'up on screen is up on the wafer');
  assert.equal(name(dieAt(view, vp, { x: 123, y: 100 })), '0,0', 'in the gap, nearer the centre die');
  assert.equal(dieAt(view, vp, { x: 300, y: 300 }), null);
  assert.equal(dieAt(view, null, { x: 100, y: 100 }), null);
});

test('a box takes the dies whose centres it holds, whichever way it was dragged', () => {
  const want = ['0,0', '1,0', '0,1', '1,1'].sort();
  assert.deepEqual(diesInBox(view, vp, { x: 90, y: 110 }, { x: 160, y: 40 }).map(name).sort(), want);
  assert.deepEqual(diesInBox(view, vp, { x: 160, y: 40 }, { x: 90, y: 110 }).map(name).sort(), want);
});

test('zooming keeps the point under the pointer, and a die found there stays found', () => {
  const p = { x: 150, y: 50 }, z = zoomedAt(vp, p, 10);
  assert.equal(z.ppm, 10);
  assert.equal(z.snapDist, 3);
  assert.equal(name(dieAt(view, z, p)), '1,1');
});

test('zooming to a box centres it, within the limits; a box too small to mean one does nothing', () => {
  const canvas = { width: 200, height: 200 };
  const z = zoomedToBox(vp, { x: 130, y: 30 }, { x: 170, y: 70 }, canvas, x => x);
  assert.equal(z.ppm, 25);
  assert.equal(name(dieAt(view, z, { x: 100, y: 100 })), '1,1');
  assert.equal(zoomedToBox(vp, { x: 130, y: 30 }, { x: 170, y: 70 }, canvas, () => 10).ppm, 10);
  assert.equal(zoomedToBox(vp, { x: 130, y: 30 }, { x: 132, y: 70 }, canvas, x => x), null);
});

test('a box holds its near edges and not its far ones', () => {
  assert.equal(inBox({ x: 0, y: 0 }, { x: 0, y: 0, w: 10, h: 10 }), true);
  assert.equal(inBox({ x: 10, y: 5 }, { x: 0, y: 0, w: 10, h: 10 }), false);
});
