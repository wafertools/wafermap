// One awkward lot for the tests that check a figure against the dies behind it. It holds, at once, every case a
// counting rule can miss, so a rule that is right only on tidy data fails here:
//
//   - dies in the edge exclusion zone (binned, measured, and left out of yield)
//   - partial dies, as a host that supplies them marks them (left out of yield)
//   - dies with no bin, and dies with no reading of a test
//   - wafers with different pass bins (W3 passes bins 1 and 2, the others bin 1 only)
//   - hard and soft bins with different numbers, or soft bins alone
//   - a parametric test with both limits, one with a high limit only, and a functional test
//   - four test sites, one of them failing the functional test more often
//   - re-probed dies, a stepper field, and wafer attributes that divide the lot
//   - optionally, dies the page filter drops
//
// The data is generic and invented, and deterministic: the same call builds the same dies.

import { buildWaferMap } from '../../dist/index.js';

export const DEFS = [
  { testNumber: 1, name: 'Vth', unit: 'V', limitLow: 0.2, limitHigh: 0.8 },
  { testNumber: 2, name: 'Ioff', unit: 'A', limitHigh: 0.9 },
  { testNumber: 3, name: 'Scan', testType: 'F' },
];

/** Grid radius in dies; at a 10 mm pitch the 200 mm wafer holds every die whole, the outer ones in the exclusion zone. */
const RADIUS = 8.6;

/** A fixed pseudo-random value in [0, 1) for a die, a wafer and a purpose. */
function noise(x, y, w, salt) {
  let h = Math.imul(x + 101, 73856093) ^ Math.imul(y + 103, 19349663) ^ Math.imul(w + 107, 83492791) ^ Math.imul(salt + 109, 2654435761);
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

/**
 * @param {object} [options]
 * @param {number} [options.wafers]
 * @param {'hard+soft' | 'soft'} [options.bins]  `'soft'`: the dies carry soft bins only
 * @param {boolean} [options.filtered]           the page filter drops every die of site 4 on W2, and a patch of every wafer
 * @returns the built maps, each with `label` and `waferIndex`
 */
export function awkwardLot({ wafers = 6, bins = 'hard+soft', filtered = false } = {}) {
  return Array.from({ length: wafers }, (_, w) => {
    const results = [];
    for (let y = -8; y <= 8; y++) {
      for (let x = -8; x <= 8; x++) {
        const r = Math.hypot(x, y);
        if (r > RADIUS) continue;
        const n = (salt) => noise(x, y, w, salt);
        const site = (((x % 2) + 2) % 2) + 2 * (((y % 2) + 2) % 2) + 1;
        // Even wafers fail round the edge; every wafer has scattered fails.
        const edgeFail = w % 2 === 1 && r > 6 && n(1) < 0.55;
        const roll = n(2);
        const bin = edgeFail ? 3 : roll < 0.09 ? 2 : roll < 0.15 ? 3 : roll < 0.19 ? 4 : 1;
        const noBin = n(3) < 0.04;
        const noValue = n(4) < 0.05;
        // Fail bins read further out, so the tests behind each bin differ bin by bin; some passing dies sit outside too.
        const vth = bin === 3 ? 0.55 + 0.4 * n(5) : 0.1 + 0.78 * n(5);
        const ioff = bin === 4 ? 0.6 + 0.4 * n(6) : 0.95 * n(6);
        const scan = n(7) >= (site === 3 ? 0.3 : bin === 1 ? 0.01 : 0.2);
        const die = {
          x, y, siteNum: site,
          ...(noBin ? {} : bins === 'soft' ? { sbin: bin === 1 ? 1 : 10 + bin } : { hbin: bin, sbin: bin === 1 ? 101 : 100 + bin * 10 + (n(8) < 0.5 ? 0 : 1) }),
          testValues: noValue ? {} : { 1: vth, 2: ioff },
          ...(n(9) < 0.03 ? {} : { testPass: { 3: scan } }),
        };
        // A re-probe: an earlier record of the same die, which the last one replaces.
        if (n(10) < 0.06) results.push({ ...die, ...(noBin ? {} : bins === 'soft' ? { sbin: 14 } : { hbin: 4, sbin: 140 }) });
        results.push(die);
      }
    }
    const passBins = w === 2 ? [1, 2] : [1];
    const map = buildWaferMap({
      results,
      waferConfig: { diameter: 200, edgeExclusion: 20, metadata: { lot: 'LOT1', wafer: `W${w + 1}`, split: ['A', 'B', 'C'][w % 3] } },
      dieConfig: { width: 10, height: 10 },
      reticleConfig: { width: 3, height: 3 },
      passBins, testDefs: DEFS,
    });
    for (const d of map.dies) {
      // A partial die is a host's own claim (a prober never reports one): a few on the rim of each wafer.
      if (Math.hypot(d.x, d.y) > 7 && noise(d.x, d.y, w, 11) < 0.15) d.partial = true;
      if (filtered && ((w === 1 && d.siteNum === 4) || (d.x >= 2 && d.x <= 3 && d.y >= 0 && d.y <= 2))) d.filteredOut = true;
    }
    return Object.assign(map, { label: `W${w + 1}`, waferIndex: w });
  });
}
