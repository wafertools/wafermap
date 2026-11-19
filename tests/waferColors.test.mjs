// The wafer identity palette: light, distinct, and never two near-alike colours on wafers side by side (two magentas
// once sat at W16 and W17). Measured in CIELAB with normal vision; the picker (notes/tools/wafer-colours/pick.py) also
// weighs deuteranopia and protanopia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WAFER_COLORS } from '../dist/packages/renderer/waferColors.js';

const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function lab(hex) {
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dist = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

test('at least 25 distinct light colours', () => {
  assert.ok(WAFER_COLORS.length >= 25);
  assert.equal(new Set(WAFER_COLORS).size, WAFER_COLORS.length);
  for (const c of WAFER_COLORS) assert.ok(lab(c)[0] >= 60, `${c} is light`);
});

test('wafers within three places of each other have clearly different colours', () => {
  const n = WAFER_COLORS.length;
  for (let i = 0; i < n; i++) for (let k = 1; k <= 3; k++) {
    const a = WAFER_COLORS[i], b = WAFER_COLORS[(i + k) % n];
    assert.ok(dist(a, b) >= 15, `W${i + 1} ${a} and W${((i + k) % n) + 1} ${b}: ${dist(a, b).toFixed(1)}`);
  }
});
