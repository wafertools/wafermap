// What Worth a look holds, and the tests it points at: one list and one rule for the Summary panel, Insights (the
// section a tab opens on, the test Distributions opens on) and a presentation (the tests its charts and maps are of).

import type { Die } from '../core/dies.js';
import { isParametricTest, type TestDef } from '../renderer/buildWaferMap.js';
import { buildCapabilityFigures } from './capability.js';
import { worthOrder } from './presentation.js';
import type { Synthesis, SynthesisItem } from './synthesis.js';
import type { StatsFinding } from './types.js';

/** Every item Worth a look holds (routine ones left out), in its order: High, Medium, Low, each by what it affects. */
export function worthItems(synthesis: Synthesis): SynthesisItem[] {
  return [...synthesis.items, ...(synthesis.also?.items ?? []), ...(synthesis.small ?? [])].filter((it) => !it.routine).sort(worthOrder);
}

/**
 * The tests the analysis points at, at most `n`, from `tests`: the test of each item in Worth a look's order (an item about
 * a test, or about a finding on one), then the parametric tests with the lowest Ppk. Never simply the first by number,
 * which nothing may point at. Insights' Distributions opens on the first; a presentation is about the first few.
 */
export function pointedTests(
  items: readonly SynthesisItem[],
  findings: readonly StatsFinding[],
  tests: readonly TestDef[],
  /** The dies of each wafer, for the Ppk the tests fall back to. */
  diesByWafer: readonly (readonly Die[])[],
  n: number,
): number[] {
  const have = new Set(tests.map((t) => t.testNumber));
  const byId = new Map(findings.map((f) => [f.id, f]));
  const out: number[] = [];
  const add = (t: number | undefined): void => { if (t !== undefined && have.has(t) && !out.includes(t)) out.push(t); };
  for (const it of items) {
    if (out.length >= n) return out;
    const t = it.target;
    const finding = t.kind === 'finding' ? byId.get(t.id) : undefined;
    add(t.kind === 'test' ? t.testNumber : finding?.variable.kind === 'test' ? finding.variable.index : undefined);
  }
  if (out.length < n) {
    const parametric = tests.filter((t) => isParametricTest(t));
    buildCapabilityFigures(diesByWafer.map((dies) => ({ dies: [...dies] })), parametric)
      .filter((c) => c.ppk !== null && c.ppk !== undefined && Number.isFinite(c.ppk))
      .sort((a, b) => (a.ppk as number) - (b.ppk as number))
      .forEach((c) => add(c.testNumber));
  }
  return out.slice(0, n);
}
