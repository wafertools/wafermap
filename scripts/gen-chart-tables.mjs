#!/usr/bin/env node
// Writes the made-up sample tables the "charts from your own data" examples draw (docs/examples/data/):
//   chart-wafers.json        a small table of wafers: device, lot, wafer, test week, tester, and how many dies fell in each bin
//   chart-wafers-large.json  the same shape with hundreds of wafers, to see many categories scroll
//   chart-orders.json        rows that are not wafers: a month of orders for each region, with on-time, late and cancelled counts
// Nothing here comes from real data. A fixed seed makes every run write the same files.
//
// Run:  node scripts/gen-chart-tables.mjs

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/examples/data');

let seed = 20261124;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** One row per wafer; bin 1 passes, bins 2 to 6 are the ways a die can fail. */
function wafers({ devices, lotsPerDevice, wafersPerLot, diesPerWafer }) {
  const BINS = [1, 2, 3, 4, 5, 6];
  const out = { labelField: 'wafer', fields: { wafer: [], device: [], lot: [], tested: [], tester: [] }, outcomes: Object.fromEntries(BINS.map((b) => [b, []])), goodOutcomes: [1] };
  let lotNo = 0;
  devices.forEach((device, di) => {
    const base = 0.86 - 0.06 * di + rnd() * 0.03;
    const weak = [pick(BINS.slice(1)), pick(BINS.slice(1))];
    for (let l = 0; l < lotsPerDevice; l++) {
      lotNo++;
      const lot = `L${pad(lotNo)}`;
      const lotShift = (rnd() - 0.5) * 0.14;
      const day = new Date(Date.UTC(2026, 0, 5 + 7 * (lotNo - 1)));
      const tester = pick(['T1', 'T2', 'T3']);
      for (let w = 0; w < wafersPerLot; w++) {
        const y = Math.min(0.97, Math.max(0.2, base + lotShift + (rnd() - 0.5) * 0.1 - (rnd() < 0.05 ? 0.3 : 0)));
        const pass = Math.round(y * diesPerWafer);
        const fails = diesPerWafer - pass;
        const share = BINS.slice(1).map((b) => (weak.includes(b) ? 3 : 1) * (0.5 + rnd()));
        const sum = share.reduce((a, b) => a + b, 0);
        const counts = share.map((s) => Math.floor((s / sum) * fails));
        counts[0] += fails - counts.reduce((a, b) => a + b, 0);
        out.fields.wafer.push(`${lot}-${pad(w + 1)}`);
        out.fields.device.push(device);
        out.fields.lot.push(lot);
        out.fields.tested.push(isoDay(day));
        out.fields.tester.push(tester);
        out.outcomes[1].push(pass);
        BINS.slice(1).forEach((b, i) => out.outcomes[b].push(counts[i]));
      }
    }
  });
  return out;
}

/** Rows that are not wafers: a region and a month, with how many orders arrived on time, late or cancelled, and their revenue. */
function orders() {
  const regions = ['North', 'South', 'East', 'West'];
  const channels = { North: 'Online', South: 'Stores', East: 'Online', West: 'Stores' };
  const out = { labelField: 'row', fields: { row: [], region: [], channel: [], month: [], revenue: [] }, outcomes: { 1: [], 2: [], 3: [] }, goodOutcomes: [1] };
  for (let m = 0; m < 12; m++) {
    const month = isoDay(new Date(Date.UTC(2026, m, 1)));
    for (const [ri, region] of regions.entries()) {
      const total = Math.round(900 + ri * 160 + m * 25 + rnd() * 200);
      const late = Math.round(total * (0.05 + rnd() * 0.1 + (region === 'West' ? 0.06 : 0)));
      const cancelled = Math.round(total * (0.02 + rnd() * 0.03));
      out.fields.row.push(`${region} ${month.slice(0, 7)}`);
      out.fields.region.push(region);
      out.fields.channel.push(channels[region]);
      out.fields.month.push(month);
      out.fields.revenue.push(Math.round(total * (38 + rnd() * 12)));
      out.outcomes[1].push(total - late - cancelled);
      out.outcomes[2].push(late);
      out.outcomes[3].push(cancelled);
    }
  }
  return out;
}

const write = (name, table) => { writeFileSync(resolve(OUT, name), JSON.stringify(table) + '\n'); console.log('wrote', name); };
write('chart-wafers.json', wafers({ devices: ['Alpha', 'Bravo', 'Charlie'], lotsPerDevice: 4, wafersPerLot: 6, diesPerWafer: 1200 }));
write('chart-wafers-large.json', wafers({ devices: ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'], lotsPerDevice: 24, wafersPerLot: 25, diesPerWafer: 1200 }));
write('chart-orders.json', orders());
