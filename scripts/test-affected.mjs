#!/usr/bin/env node
// Runs the test files that cover what changed, plus the guard tests that check exported types, generated files and
// snapshots. For work in progress; the full `npm test` stays the check before a release or after a wide change.
//
//   npm run test:affected                 changes against HEAD (staged, unstaged and untracked)
//   npm run test:affected -- --base main  changes since a branch or commit
//   npm run test:affected -- --list       print the files it would run, run nothing
//   npm run test:affected -- --no-build   skip `npm run build` (dist/ is already current)
//   npm run test:affected -- --files a.ts,b.ts   these files instead of git's changes (repo-relative paths)
//
// A test file is chosen when it:
//   1. changed itself;
//   2. imports a changed module from dist/, or a module that imports one directly (not followed for a hub module,
//      one imported by more than HUB_IMPORTERS others, such as core/dies.ts or toolbar.ts: its importers are most of
//      the library, and the guards and rule 3 cover what a hub change usually breaks);
//   3. is named after a changed module (summaryPanel.ts → summaryPanel*.test.mjs);
//   4. is a guard whose trigger matched (see GUARDS);
//   5. contains text that a changed source file no longer has: a string literal removed by the diff (a label, a
//      message), so a test that checks wording is found even when it imports only the package root.
// Tests that import only the package root (dist/index.js) are reached by rules 3 and 4, not 2: following the root
// would select most of the suite for any change.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

/** Guard tests: cheap checks on what a change can break without touching the module a test imports. */
const GUARDS = [
  // Exported types: any change to a public type or export.
  { test: 'api-surface.test.mjs', when: (f) => /^packages\/.*\.ts$|^index\.ts$/.test(f) && touchesExports(f) },
  // The chart catalogue and the pages generated from it.
  { test: 'chartCatalogue.test.mjs', when: (f) => /chartCatalogue\.ts$|^docs\/charts\.md$|plotData\.ts$|plotSpec\.ts$/.test(f) },
  // What the panel and the report say, as a snapshot.
  { test: 'synthesisSuite.test.mjs', when: (f) => /^packages\/stats\//.test(f) || /summaryPanel\.ts$|presentation\.ts$/.test(f) },
  // The panel and the reports showing the same figures the same way.
  { test: 'panelReportConvergence.test.mjs', when: (f) => /^packages\/stats\//.test(f) || /summaryPanel\.ts$|insightsTab\.ts$|dataTab\.ts$/.test(f) },
  // Panel text and CSV labels.
  { test: 'summaryPanel.test.mjs', when: (f) => /^packages\/canvas-adapter\//.test(f) || /presentation\.ts$/.test(f) },
  // Each clickable figure against the dies its click opens. These import the views through fixtures/clickableCounts.mjs.
  ...['', 'Insights', 'SoftBins', 'Filtered', 'Grouped'].map((part) => ({ test: `clickableCounts${part}.test.mjs`,
    when: (f) => /(summaryPanel|insightsTab|plotChart|plotData|plotItems|drilldown|regionYieldDiagram|overview)\.ts$|fixtures\/(clickableCounts|awkwardLot)\.mjs$/.test(f) })),
];

function git(...a) {
  return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
}

function changedFiles() {
  const given = option('--files');
  if (given) return given.split(',').map((f) => f.trim()).filter(Boolean);
  const base = option('--base') ?? 'HEAD';
  const tracked = git('diff', '--name-only', base);
  const untracked = git('ls-files', '--others', '--exclude-standard');
  return [...new Set([...tracked, ...untracked])].filter((f) => existsSync(join(ROOT, f)) || tracked.includes(f));
}

/** True when the diff of a TypeScript file adds or removes an `export` line, or changes an exported interface's body. */
function touchesExports(file) {
  if (option('--files')) return /types\.ts$|index\.ts$/.test(file); // no diff to read: types and indexes count
  const base = option('--base') ?? 'HEAD';
  let diff = '';
  try { diff = execFileSync('git', ['diff', base, '--', file], { cwd: ROOT, encoding: 'utf8' }); } catch { /* untracked */ }
  if (!diff) return true; // new file: assume it exports something
  if (/^[+-]\s*export\b/m.test(diff)) return true;
  // A field added to or removed from an exported interface or type: an indented member line in types.ts or an index.
  return /types\.ts$|index\.ts$/.test(file) && /^[+-]\s+\w+\??:/m.test(diff);
}

/** Words of string literals the diff removes from source files, at least MIN_TEXT characters long. */
const MIN_TEXT = 8;
function removedTexts(files) {
  if (option('--files')) return [];
  const base = option('--base') ?? 'HEAD';
  const out = new Set();
  for (const file of files.filter((f) => /^packages\/.*\.ts$/.test(f))) {
    let diff = '';
    try { diff = execFileSync('git', ['diff', '-U0', base, '--', file], { cwd: ROOT, encoding: 'utf8' }); } catch { continue; }
    const added = diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
    for (const line of diff.split('\n')) {
      if (!line.startsWith('-') || line.startsWith('---')) continue;
      for (const m of line.matchAll(/'([^'\\]{8,})'|`([^`$\\]{8,})`|"([^"\\]{8,})"/g)) {
        // The literal text before any ${…}: what a test can match on.
        const text = (m[1] ?? m[2] ?? m[3]).trim();
        if (text.length >= MIN_TEXT && !added.includes(text) && /[A-Za-z]{3}/.test(text) && !/^[./@]/.test(text)) out.add(text);
      }
    }
  }
  return [...out];
}

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(relative(ROOT, p));
  }
  return out;
}

/** Each source module (packages/x/y.ts) with the modules that import it directly. */
function importersOf() {
  const map = new Map();
  for (const file of walk(join(ROOT, 'packages'))) {
    const src = readFileSync(join(ROOT, file), 'utf8');
    for (const m of src.matchAll(/from\s+'(\.{1,2}\/[^']+)\.js'/g)) {
      const target = relative(ROOT, resolve(ROOT, dirname(file), m[1])) + '.ts';
      if (!map.has(target)) map.set(target, new Set());
      map.get(target).add(file);
    }
  }
  return map;
}

/** A module imported by more than this many others is a hub: its importers are not followed (rule 2). */
const HUB_IMPORTERS = 10;

const toDist = (ts) => 'dist/' + ts.replace(/\.ts$/, '.js');
const isRootIndex = (ts) => ts === 'index.ts' || /^packages\/[^/]+\/index\.ts$/.test(ts);

function select(changed) {
  const testsDir = join(ROOT, 'tests');
  const tests = readdirSync(testsDir).filter((f) => f.endsWith('.test.mjs'));
  const sources = new Map(tests.map((t) => [t, readFileSync(join(testsDir, t), 'utf8')]));
  const importers = importersOf();
  const why = new Map();
  const pick = (t, reason) => { if (!why.has(t)) why.set(t, reason); };

  const changedTs = changed.filter((f) => /^packages\/.*\.ts$/.test(f));
  for (const f of changed) if (/^tests\/[^/]+\.test\.mjs$/.test(f)) pick(basename(f), 'changed');

  for (const ts of changedTs) {
    const direct = importers.get(ts) ?? new Set();
    const modules = [ts, ...(direct.size > HUB_IMPORTERS ? [] : direct)].filter((m) => !isRootIndex(m));
    const dists = modules.map(toDist);
    for (const [t, src] of sources) {
      const hit = dists.find((d) => src.includes(`'../${d}'`));
      if (hit) pick(t, `imports ${hit.replace(/^dist\//, '')}${hit === toDist(ts) ? '' : ` (imports ${basename(ts)})`}`);
    }
    const stem = basename(ts, '.ts');
    for (const t of tests) if (t.startsWith(stem) && /^[A-Z.]/.test(t.slice(stem.length) || '.')) pick(t, `named after ${basename(ts)}`);
  }

  const gone = removedTexts(changed);
  for (const [t, src] of sources) {
    const hit = gone.find((text) => src.includes(text));
    if (hit) pick(t, `checks removed text "${hit.length > 40 ? hit.slice(0, 40) + '…' : hit}"`);
  }

  for (const g of GUARDS) {
    const trigger = changed.find((f) => g.when(f));
    if (trigger) pick(g.test, `guard (${trigger})`);
  }
  return why;
}

const changed = changedFiles();
if (changed.length === 0) { console.log('test-affected: nothing changed against', option('--base') ?? 'HEAD'); process.exit(0); }
const chosen = select(changed);
if (chosen.size === 0) { console.log(`test-affected: ${changed.length} changed files, none covered by a test.`); process.exit(0); }

const width = Math.max(...[...chosen.keys()].map((t) => t.length));
console.log(`test-affected: ${chosen.size} of ${readdirSync(join(ROOT, 'tests')).filter((f) => f.endsWith('.test.mjs')).length} test files for ${changed.length} changed files`);
for (const [t, reason] of [...chosen].sort()) console.log(`  ${t.padEnd(width)}  ${reason}`);
if (flag('--list')) process.exit(0);

if (!flag('--no-build')) {
  const b = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const r = spawnSync(process.execPath, ['--test', '--test-reporter=dot', ...[...chosen.keys()].sort().map((t) => join('tests', t))], { cwd: ROOT, stdio: 'inherit' });
process.exit(r.status ?? 1);
