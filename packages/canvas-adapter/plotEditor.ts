// The plot editor: the controls that change one `PlotSpec`.
//
// Laid out as a spreadsheet's chart editor is, because that is the one most users have used: a chart type, then
// the series for each role (Setup), then titles and axes (Customise). Every change applies at once; there is no
// Apply button, so the chart beside it is always the plot as it stands. The editor only edits the spec: drawing is
// the chart's job and saving is the host's (`onChange`), so the same editor serves the Plot tab's modal and the
// draft opened from a drilldown.
//
// A field list offers only what a role can use (`fieldsForRole`), grouped Tests · Die · Wafer and filterable by
// name or test number, so there is no choice that can only fail. Titles are automatic until typed in; clearing the
// box brings the automatic one back.

import { WAFER_WORDS, isWaferWords, type PlotWords } from '../stats/plotWords.js';
import { barsAddUp, combinationIssue, defaultSweep, describeTitleDrift, dieCountOf, fieldKey, fieldsForRole, titleDrift, withTestSetNames, type FieldFacts, type FieldOption, type PlotRole } from '../stats/plotData.js';
import { isBinned, isField, isPassRateSet, isStatReference, isTestSet, PLOT_REFERENCES_MAX, PLOTS_FORMAT, PLOTS_VERSION, plotIssue, readPlot, readPlotsFile, syntaxErrorAt, sameField, xFieldsOf, PLOT_BINS_DEFAULT, PLOT_BINS_MAX, PLOT_BINS_MIN, PLOT_X_LEVELS, type PlotAxis, type PlotBinnedField, type PlotField, type PlotLimits, type PlotNormalize, type PlotReference, type PlotSpec, type PlotTestSet } from '../stats/plotSpec.js';
import { formatTestList, parseTestList } from '../stats/sweepText.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import type { FacetCuration } from '../stats/facets.js';
import { ALPHA, CLR, FONT, RADIUS, SPACE, controlStyle, wireControlHover, wireTooltip } from './toolbar.js';
import { inputStyle, makeListSelect, makeSegmented, makeToggle, type ListSelectOption } from './charts/chartShell.js';
export { inputStyle };
import { buildFilterEditor } from './filterEditor.js';
import { attachJsonSuggestions } from './plotJsonSuggest.js';
import { copyText, createTextHistory } from './plotJsonHistory.js';
import { createSweepEditor } from './sweepEditor.js';
import { listValueColorSchemes } from '../renderer/colorSchemes.js';
import type { CompletionSource } from './plotJsonComplete.js';

export interface PlotEditorOptions {
  doc: Document;
  plot: PlotSpec;
  catalogue: readonly FieldOption[];
  /** What "Follow Group by" means right now ("Split", or "a colour per wafer" with no grouping), or undefined for a single colour. */
  followLabel: () => string | undefined;
  /** With no Group by, whether the colour falls back to a colour per wafer (more than one wafer in the plot). */
  followsWafers?: () => boolean;
  /** The automatic title and axis titles, shown as placeholders so the reader sees what clearing a box gives back. */
  autoText: () => { title: string; x?: string; y?: string };
  /** Called with the new spec after every change. */
  onChange: (next: PlotSpec) => void;
  /** The values a category field takes on the population, in order: what a filter condition offers. */
  valuesOf?: (field: PlotField) => string[];
  /** The range a number field spans on the population: where a new range condition starts. */
  extentOf?: (field: PlotField) => [number, number] | undefined;
  /** The population's test definitions, so a condition on a test is stated with its name and unit. */
  testDefs?: readonly TestDef[];
  /** The host's names for wafer attributes, so a condition names a field as the field list does. */
  attributes?: Record<string, FacetCuration>;
  /** @internal The chart types offered, in order; absent = all. A table of wafers has no tests to draw the others from. */
  charts?: readonly string[];
  /**
   * @internal Plain wording for a reader who builds charts from a table of wafers (a product or project manager), not
   * from test data: no dies, rings, reticles or tests in the hints, and no choice of one mark per die or wafer.
   */
  plain?: boolean;
  /** @internal The words the table says its data in, for the hints in plain wording. Default: the wafer words. */
  words?: PlotWords;
}

export interface PlotEditorHandle {
  el: HTMLElement;
  /** The spec changed elsewhere (undo, a rebind): show it. */
  setPlot(plot: PlotSpec): void;
  /** The automatic text changed (the data did): refresh the placeholders. */
  refreshAuto(): void;
}

const FOLLOW = '\0follow';
const NONE = '\0none';

/** The chart types and what each is for, in the words of the data: for wafers, the wafer words. */
const chartOptionsFor = (wd: PlotWords): Array<[string, string, string]> => [
  ['scatter', 'Scatter', `One point per ${wd.item ? `${wd.item.one} or ${wd.row.one}` : wd.row.one}, one value against another`],
  ['histogram', 'Histogram', 'How often each value occurs'],
  ['box', 'Box', 'Quartiles, with whiskers to the minimum and maximum, for each category'],
  ['bar', 'Bar', 'One combined value for each category, or a count'],
  ['line', 'Line', 'One combined value at each X, joined'],
  ['probability', 'Probability', 'The share of values at or below each value, one curve per colour: on the normal-probability axis a normal distribution is a straight line, and its tails are spread out to read'],
  ['control', 'Control', `One value per ${wd.row.one} in order, against limits from its own ${wd.row.one}-to-${wd.row.one} variation, with the points that break a Western Electric rule marked`],
  ['heatmap', 'Heatmap', isWaferWords(wd) ? 'One cell per row and column, coloured by the value combined there: tests by wafer, bins by wafer, rings by split' : `One cell per row and column, coloured by the value combined there, such as ${wd.item ? `${wd.outcome.field.toLowerCase()} by ${wd.row.one}` : `an amount by two groups`}`],
  ['goal', 'Goal', 'Every test with both limits as a point: how far its mean is off centre, and how wide it is, against lines of equal Ppk'],
  ['sweep', 'Sweep', 'Ordered runs of tests read as response curves, with where two curves cross and how far apart they are'],
];
const AUTO = '\0auto';
const COUNT = '\0count';
const SET = '\0set';
/** How many tests a new set starts with: enough to compare, few enough to read. */
const SET_START = 8;

const NORMALIZE_OPTIONS: Array<[string, string, string]> = [
  [AUTO, 'None', 'The values as measured, in their own unit'],
  ['limits', 'To limits', '0 at the low limit and 1 at the high one, each test by its own limits (spec limits where it has both)'],
  ['zscore', 'z-score', 'Standard deviations from the mean of the values in view, each test on its own'],
  ['robust', 'Robust z', 'Like a z-score, from the median and the median absolute deviation, so a few outliers do not set the scale'],
];

const AGGREGATE_LABEL: Record<string, string> = { mean: 'Mean', median: 'Median', min: 'Minimum', max: 'Maximum', sum: 'Sum', count: 'Count', yield: 'Yield (passing dies ÷ tested dies)' };

/** A labelled control with an optional hint beneath it: the one layout every editor field uses. */
export function fieldRow(doc: Document, label: string, control: HTMLElement, hint?: string): HTMLElement {
  const wrap = doc.createElement('div');
  Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xxs, minWidth: '0' } as Partial<CSSStyleDeclaration>);
  const l = doc.createElement('div');
  l.textContent = label;
  Object.assign(l.style, { fontSize: FONT.sub, color: CLR.label, fontWeight: '600' } as Partial<CSSStyleDeclaration>);
  wrap.append(l, control);
  if (hint) {
    const h = doc.createElement('div');
    h.textContent = hint;
    Object.assign(h.style, { fontSize: FONT.sub, color: CLR.label } as Partial<CSSStyleDeclaration>);
    wrap.appendChild(h);
  }
  return wrap;
}

export function createPlotEditor(o: PlotEditorOptions): PlotEditorHandle {
  const { doc } = o;
  /** A plot of any field-based chart always has `fields` here (a sweep, which may lack them, is not edited by this editor). */
  const withFields = (p: PlotSpec): PlotSpec => (p.fields || p.chart === 'sweep' ? p : { ...p, fields: {} });
  let plot = withFields(o.plot);
  type EditorTab = 'setup' | 'customise' | 'json';
  const TABS: ReadonlyArray<readonly [EditorTab, string, string]> = [
    ['setup', 'Setup', 'Which fields to plot and how they are combined'],
    ['customise', 'Customise', 'Titles, axis limits, scale and direction'],
    ['json', 'JSON', 'The chart as text: copy it, paste one in, or edit it directly'],
  ];
  /** A sweep's title and axes are in its Setup form, so it has no Customise tab. */
  const tabsFor = (): typeof TABS => (plot.chart === 'sweep' ? TABS.filter(t => t[0] !== 'customise') : TABS);
  let tab: EditorTab = 'setup';
  /** What a plot keeps while it is a sweep, and what a sweep keeps while it is another chart: the way back is not lost. */
  let plotStash: Partial<PlotSpec> | undefined;
  let sweepStash: PlotSpec['sweep'] | undefined;
  /** What the JSON tab said about its last Apply, kept across the rebuild that follows it. */
  let jsonNote = '';
  /** The plots the JSON tab has applied or reset away from, for Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Y). */
  let jsonUndo: PlotSpec[] = [];
  let jsonRedo: PlotSpec[] = [];
  const root = doc.createElement('div');
  root.dataset.wmapPlotEditor = '1';
  Object.assign(root.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg, minWidth: '0' } as Partial<CSSStyleDeclaration>);

  /** Text typed on the JSON tab and not applied yet: kept while the reader looks at another tab. */
  let jsonDraft: string | undefined;
  const emit = (next: PlotSpec): void => {
    // A setting changed on another tab makes the draft describe a chart that no longer exists.
    if (tab !== 'json' && jsonDraft !== undefined) { jsonDraft = undefined; jsonNote = 'Your unapplied edits were dropped because the chart changed.'; markJsonTab(false); }
    plot = next; o.onChange(next);
  };
  const edit = (fn: (draft: PlotSpec) => void): void => {
    const draft = JSON.parse(JSON.stringify(plot)) as PlotSpec;
    fn(draft);
    emit(draft);
  };

  const row = (label: string, control: HTMLElement, hint?: string): HTMLElement => fieldRow(doc, label, control, hint);

  /** Draws the form again, with focus back on the list `hook` names: the control the reader just used. */
  const rebuildAt = (hook: string): void => {
    build();
    root.querySelector<HTMLElement>(`[data-wmap-select="${hook}"]`)?.focus();
  };
  /**
   * An edit that chooses a field or how values combine. Other controls depend on it (the fields each list greys, the
   * bar layouts offered, the sections shown), so the form is drawn again.
   */
  const choose = (hook: string, fn: (draft: PlotSpec) => void): void => { edit(fn); rebuildAt(hook); };
  /** Whether the bars have one colour whatever the data holds, so there is nothing to stack or compare. */
  const oneColour = (): boolean => {
    const c = plot.fields?.color;
    if (c && 'none' in c) return true;
    return (c === undefined || 'follow' in c) && o.followLabel() === undefined && !o.followsWafers?.();
  };

  /** The facts the cross-field rules need of one field of the catalogue. */
  const factsOf = (f: PlotField | undefined): FieldFacts | undefined => {
    // A set of tests is not one entry of the catalogue: it is measured values, one per die and test.
    if (isTestSet(f)) return { label: 'Tests', level: 'die', kind: 'numeric', yield: false };
    const opt = f && o.catalogue.find(c => sameField(c.field, isBinned(f) ? f.binned : f));
    // Put into ranges, a measured value or a number is a category of its own level.
    return opt ? { label: opt.name, level: opt.level, kind: f && isBinned(f) ? 'categorical' : opt.kind, yield: !(f && isBinned(f)) && 'builtin' in opt.field && opt.field.builtin === 'yield',
      dieCount: !(f && isBinned(f)) && opt.level === 'wafer' && !!dieCountOf(opt.field) } : undefined;
  };
  /** The X field or levels of `p`, outer first: a copy, so trying a field at a level never edits the plot itself. */
  const xLevels = (p: PlotSpec = plot): PlotField[] => [...xFieldsOf(p.fields?.x)];
  /** One level is written as the field itself, the shape every chart reads; several as a list; none as no X. */
  const setXLevels = (d: PlotSpec, levels: PlotField[]): void => {
    if (levels.length === 0) delete d.fields!.x; else d.fields!.x = levels.length === 1 ? levels[0] : levels;
  };
  /** Of nested levels, the finest decides what the plot's marks are, so it is the one the cross-field rules see. */
  const finestFacts = (levels: readonly PlotField[]): FieldFacts | undefined => {
    const facts = levels.map(factsOf).filter((x): x is FieldFacts => !!x);
    return facts.find(x => x.level === 'die') ?? facts[0];
  };
  /**
   * Why choosing `candidate` for `role` would leave a plot that cannot be drawn, given the other fields now chosen. For
   * X, `at` is the level it would take (the first, or one past the last for a new level).
   */
  function conflictFor(role: PlotRole, candidate: FieldOption, at = 0): string | undefined {
    const f = plot.fields ?? {};
    const colorField = f.color && !('follow' in f.color) && !('none' in f.color) ? f.color : undefined;
    const levels = xLevels();
    if (role === 'x') { levels[at] = candidate.field; }
    const chosen = { x: finestFacts(levels), y: factsOf(f.y), color: factsOf(colorField) };
    if (role !== 'x') chosen[role] = factsOf(candidate.field);
    const continuousColor = plot.chart === 'scatter' && chosen.color?.kind === 'numeric' && !!colorField && !('meta' in colorField);
    return combinationIssue(plot.chart, chosen, { aggregate: plot.aggregate, level: plot.level, continuousColor, words: o.words })?.short;
  }
  /** The parametric tests of the lot, as the definitions a set's ranges and names are read against. */
  const lotTests = (): TestDef[] => o.catalogue.flatMap(f => (f.group === 'Tests' && 'test' in f.field ? [{ testNumber: f.field.test, name: f.field.name ?? '' }] : []));
  const ySet = (): PlotTestSet | undefined => (isTestSet(plot.fields?.y) ? plot.fields!.y as PlotTestSet : undefined);
  const isTestField = (f: PlotField | undefined) => !!f && 'builtin' in f && f.builtin === 'test';
  /** The fields a role can take, the ones that would break the plot greyed with why. For X, `at` is the level. */
  const fieldOptions = (role: PlotRole, at = 0): ListSelectOption[] => {
    const raw = role === 'x' ? xLevels()[at] : plot.fields?.[role];
    const current = raw && !('follow' in raw) && !('none' in raw) ? raw : undefined;
    // A field already at another level of the categories is not offered again.
    const others = role === 'x' ? xLevels().filter((_, i) => i !== at) : [];
    // Test divides a set of tests, and means nothing without one.
    const plain = fieldsForRole(o.catalogue, plot.chart, role).filter(f => (ySet() || !isTestField(f.field)) && !others.some(x => sameField(x, f.field))).map(f => {
      // The field already in place stays pickable: it is what the reader is looking at.
      const why = current && sameField(f.field, current) ? undefined : conflictFor(role, f, at);
      return { value: fieldKey(f.field), label: f.label, group: f.groupLabel ?? f.group, ...(why ? { disabled: why } : {}) };
    });
    return role === 'y' ? plain : [...plain, ...rangeEntries(role, at)];
  };

  /**
   * A measured value or a number put into ranges, for a role that takes categories: listed beside the fields that are
   * categories already, as "Idsat in ranges". Not on a scatter's colour, which has a gradient for a number.
   */
  const rangeEntries = (role: 'x' | 'color' | 'rows' | 'facet', at = 0): ListSelectOption[] => {
    if (role === 'x' && !(plot.chart === 'box' || plot.chart === 'bar' || plot.chart === 'heatmap')) return [];
    if (role === 'color' && plot.chart === 'scatter') return [];
    const used = [...(role === 'x' ? xLevels().filter((_, i) => i !== at) : xLevels()), ...(plot.fields?.color && isField(plot.fields.color) ? [plot.fields.color] : [])];
    return o.catalogue.filter(f => f.kind === 'numeric' && !f.categorical && f.group !== 'Pass rates' && !isTestSet(f.field) && !used.some(u => sameField(u, f.field))).map(f => {
      const field: PlotField = { binned: f.field };
      const why = role === 'facet' && f.level === 'die' && plot.level === 'wafer' ? `${f.name} is per ${(wd.item ?? WAFER_WORDS.item!).one}: this chart has one mark per ${wd.row.one}`
        : role === 'x' || role === 'color' ? conflictFor(role, { ...f, field, kind: 'categorical', categorical: true }, at) : undefined;
      return { value: fieldKey(field), label: `${f.label} in ranges`, group: f.groupLabel ?? f.group, ...(why ? { disabled: why } : {}) };
    });
  };

  const fieldByKey = (key: string): PlotField | undefined => {
    const hit = o.catalogue.find(f => fieldKey(f.field) === key)?.field;
    if (hit || !key.startsWith('binned:')) return hit;
    const inner = o.catalogue.find(f => fieldKey({ binned: f.field }) === key)?.field;
    return inner ? { binned: inner } : undefined;
  };

  /**
   * `select` with, beneath it when the field is in ranges, how many ranges and whether each holds about the same
   * number of values or spans the same width. `edit` changes the binned field wherever it sits in the plot.
   */
  function withRanges(select: HTMLElement, field: PlotField | undefined, hook: string, change: (d: PlotSpec, fn: (b: PlotBinnedField) => void) => void): HTMLElement {
    if (!field || !isBinned(field)) return select;
    const wrap = doc.createElement('div');
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xs, minWidth: '0' } as Partial<CSSStyleDeclaration>);
    const line = doc.createElement('div');
    Object.assign(line.style, { display: 'flex', gap: SPACE.sm, alignItems: 'center', minWidth: '0' } as Partial<CSSStyleDeclaration>);
    const count = numberBox(field.bins ?? PLOT_BINS_DEFAULT, 'Number of ranges', v => {
      const n = v === undefined ? PLOT_BINS_DEFAULT : Math.round(v);
      edit(d => change(d, b => { if (n === PLOT_BINS_DEFAULT) delete b.bins; else b.bins = Math.min(PLOT_BINS_MAX, Math.max(PLOT_BINS_MIN, n)); }));
      build();
    });
    count.dataset.wmapPlotBins = hook;
    count.style.width = '64px';
    const label = doc.createElement('span');
    label.textContent = 'ranges';
    Object.assign(label.style, { fontSize: FONT.sub, color: CLR.label } as Partial<CSSStyleDeclaration>);
    const how = makeSegmented([['count', 'Equal counts', 'Each range holds about the same number of values (quartiles, deciles)'], ['width', 'Equal widths', 'Each range spans the same width of values']],
      field.by ?? 'count', v => edit(d => change(d, b => { if (v === 'count') delete b.by; else b.by = 'width'; })), doc);
    line.append(count, label, how);
    wrap.append(select, line);
    return wrap;
  }

  /** A select for an X or Y role. A saved field the lot lacks, or one this chart type cannot use, stays selectable so the plot can be read. */
  function fieldSelect(role: 'x' | 'y', ariaLabel: string, opts: { optional?: string; at?: number } = {}): HTMLElement {
    const at = opts.at ?? 0;
    const current = role === 'x' ? xLevels()[at] : plot.fields!.y;
    const options = fieldOptions(role, at);
    if (opts.optional) options.unshift({ value: COUNT, label: opts.optional, group: 'Count' });
    // Several tests at once: the values of any chart but a scatter, which needs one value for each axis.
    const sets = role === 'y' && plot.chart !== 'scatter' && lotTests().length >= 2;
    if (sets) options.unshift({ value: SET, label: 'Several tests…', group: 'Several tests' });
    if (current && !isTestSet(current) && !options.some(p => p.value === fieldKey(current))) {
      const inLot = o.catalogue.some(f => sameField(f.field, current));
      const name = 'test' in current ? (current.name ?? `Test ${current.test}`) : 'meta' in current ? current.meta : 'builtin' in current ? current.builtin : '';
      options.unshift({ value: fieldKey(current), label: `${name} (${inLot ? 'not usable here' : 'not in this lot'})`, group: 'Saved' });
    }
    const value = current ? (isTestSet(current) ? SET : fieldKey(current)) : opts.optional ? COUNT : '';
    const hook = role === 'x' && at > 0 ? `plot-x-${at + 1}` : `plot-${role}`;
    const sel = makeListSelect(options, value, key => {
      if (key === COUNT) { choose(hook, d => { delete d.fields![role]; }); return; }
      if (key === SET) { if (!ySet()) { chooseSet(); rebuildAt(hook); } return; }
      const f = fieldByKey(key) ?? current;
      if (!f) return;
      const leavingSet = role === 'y' && !!ySet();
      choose(hook, d => {
        if (role === 'x') { const levels = xLevels(d); levels[at] = f; setXLevels(d, levels); } else d.fields!.y = f;
        if (!leavingSet) return;
        // One test again: the field that divided the set has nothing left to divide.
        const levels = xLevels(d), kept = levels.filter(l => !isTestField(l));
        if (kept.length !== levels.length) setXLevels(d, kept.length || !(d.chart === 'box' || d.chart === 'bar') ? kept : [{ builtin: 'wafer' }]);
        if (isTestField(d.fields!.color as PlotField | undefined)) delete d.fields!.color;
      });
    }, { maxWidth: '100%', ownerDocument: doc, ariaLabel, emptyText: 'Choose a field…', searchPlaceholder: 'Filter fields…', hook });
    sel.style.width = '100%';
    return sel;
  }

  /** Y becomes a set of the lot's first tests, divided by test along X for a box or bar (by colour otherwise). */
  function chooseSet(): void {
    const defs = lotTests();
    const set = withTestSetNames({ tests: defs.slice(0, SET_START).map(d => d.testNumber) }, defs);
    edit(d => {
      d.fields!.y = set;
      const levels = xLevels(d);
      if ((d.chart === 'box' || d.chart === 'bar') && (levels.length === 0 || (levels.length === 1 && sameField(levels[0], { builtin: 'wafer' })))) d.fields!.x = { builtin: 'test' };
    });
  }

  /** The tests of a set, typed as a sweep's are: numbers, or ranges of the declared tests between two numbers. */
  function testSetBox(set: PlotTestSet): HTMLElement {
    const wrap = doc.createElement('div');
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xxs } as Partial<CSSStyleDeclaration>);
    const input = doc.createElement('input');
    input.type = 'text';
    input.value = formatTestList(set.tests);
    input.placeholder = '1010, 1011, 1020..1030';
    input.setAttribute('aria-label', 'Tests');
    input.dataset.wmapPlotTests = '1';
    Object.assign(input.style, inputStyle(), { width: '100%', fontVariantNumeric: 'tabular-nums' } as Partial<CSSStyleDeclaration>);
    const error = doc.createElement('div');
    error.setAttribute('role', 'alert');
    Object.assign(error.style, { fontSize: FONT.sub, color: CLR.errText } as Partial<CSSStyleDeclaration>);
    input.addEventListener('input', () => {
      const r = parseTestList(input.value);
      const problem = !r.ok ? r.error : r.value.length === 0 ? 'Name at least one test' : undefined;
      error.textContent = problem ?? '';
      input.setAttribute('aria-invalid', String(!!problem));
      input.style.borderColor = problem ? CLR.errText : CLR.menuBorder;
      if (problem || !r.ok) return;
      const tests = r.value;
      edit(d => { d.fields!.y = withTestSetNames({ tests }, lotTests()); });
    });
    input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); input.blur(); } });
    wrap.append(input, error);
    return wrap;
  }

  /**
   * The categories of a box or bar: one field, or several nested, outer first. Each level has its field list and, once
   * there are two, buttons to move it out or in a level and to remove it; Add a level appends the next. The order is the
   * nesting: the first level's values are the groups, the last level's are the boxes within them.
   */
  function categoriesBlock(): HTMLElement {
    const levels = xLevels();
    const wrap = doc.createElement('div');
    wrap.dataset.wmapPlotLevels = '1';
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xs, minWidth: '0' } as Partial<CSSStyleDeclaration>);
    const nameAt = (i: number) => { const f = levels[i]; return (f && o.catalogue.find(c => sameField(c.field, f))?.name) ?? `level ${i + 1}`; };
    const levelButton = (text: string, label: string, hook: string, disabled: boolean, act: () => void): HTMLButtonElement => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.dataset.wmapPlotLevel = hook;
      b.disabled = disabled;
      wireTooltip(b, label);
      Object.assign(b.style, controlStyle('outlined'), { minWidth: '28px', opacity: disabled ? ALPHA.disabled : '1' } as Partial<CSSStyleDeclaration>);
      wireControlHover(b);
      b.addEventListener('click', act);
      return b;
    };
    /**
     * Rebuilds and puts focus back on the level that moved, so a keyboard reader can keep moving it: on the same button
     * when it can still be used, else the first of `hooks` that can (a level moved to the top cannot move further out).
     */
    const refocus = (...hooks: string[]) => {
      build();
      for (const h of hooks) { const b = root.querySelector<HTMLButtonElement>(`[data-wmap-plot-level="${h}"]`); if (b && !b.disabled) { b.focus(); return; } }
    };
    const move = (i: number, by: -1 | 1) => {
      edit(d => { const l = xLevels(d); [l[i], l[i + by]] = [l[i + by], l[i]]; setXLevels(d, l); });
      const at = i + by;
      refocus(`${by < 0 ? 'out' : 'in'}:${at}`, `${by < 0 ? 'in' : 'out'}:${at}`);
    };
    const count = Math.max(1, levels.length);
    for (let i = 0; i < count; i++) {
      const line = doc.createElement('div');
      Object.assign(line.style, { display: 'flex', gap: SPACE.xs, alignItems: 'center', minWidth: '0' } as Partial<CSSStyleDeclaration>);
      const sel = withRanges(fieldSelect('x', count > 1 ? `Categories, level ${i + 1} of ${count}` : 'Categories', { at: i }), levels[i], `x-${i + 1}`, (d, fn) => {
        const l = xLevels(d), b = l[i];
        if (b && isBinned(b)) { fn(b); setXLevels(d, l); }
      });
      Object.assign(sel.style, { flex: '1', minWidth: '0' } as Partial<CSSStyleDeclaration>);
      line.appendChild(sel);
      if (levels.length > 1) {
        line.append(
          levelButton('↑', `Move ${nameAt(i)} out a level`, `out:${i}`, i === 0, () => move(i, -1)),
          levelButton('↓', `Move ${nameAt(i)} in a level`, `in:${i}`, i === levels.length - 1, () => move(i, 1)),
          levelButton('×', `Remove ${nameAt(i)} from the categories`, `remove:${i}`, false, () => {
            edit(d => { const l = xLevels(d); l.splice(i, 1); setXLevels(d, l); });
            // One level left has no buttons: focus goes to its field list.
            refocus(`remove:${Math.min(i, levels.length - 2)}`);
            if (levels.length - 1 < 2) root.querySelector<HTMLElement>('[data-wmap-select="plot-x"]')?.focus();
          }),
        );
      }
      wrap.appendChild(line);
    }
    // The next level: the first field the plot can take there, so the reader changes it rather than starting blank.
    const next = levels.length < PLOT_X_LEVELS && levels.length > 0 ? fieldOptions('x', levels.length).find(f => !f.disabled) : undefined;
    const add = doc.createElement('button');
    add.type = 'button';
    add.textContent = '+ Add a level';
    add.dataset.wmapPlotLevelAdd = '1';
    add.disabled = !next;
    const why = levels.length >= PLOT_X_LEVELS ? `At most ${PLOT_X_LEVELS} levels` : !next ? 'No other field can divide these categories' : 'Divide each category by another field, nested inside it';
    wireTooltip(add, why);
    Object.assign(add.style, controlStyle('outlined'), { alignSelf: 'flex-start', opacity: add.disabled ? ALPHA.disabled : '1' } as Partial<CSSStyleDeclaration>);
    wireControlHover(add);
    add.addEventListener('click', () => {
      const f = next && fieldByKey(next.value);
      if (!f) return;
      edit(d => { setXLevels(d, [...xLevels(d), f]); });
      build();
      root.querySelector<HTMLElement>(`[data-wmap-select="plot-x-${levels.length + 1}"]`)?.focus();
    });
    wrap.appendChild(add);
    return wrap;
  }

  /** Remembers a field a chart type could not use, so flipping back restores it rather than losing it. */
  const stash: Partial<Record<'x' | 'y', PlotField | PlotField[]>> = {};
  /** Fields chosen for the reader when a type needed one, as against fields the reader picked: only the latter are worth keeping. */
  const supplied: Partial<Record<'x' | 'y', PlotField>> = {};

  /** A hint in the words of the reader: `plain` for a table of wafers. */
  const W = (normal: string, plain: string): string => (o.plain ? plain : normal);
  const wd = o.words ?? WAFER_WORDS;
  const wafersLike = isWaferWords(wd);
  const itemMany = wd.item?.many ?? 'items';
  const rateLow = wd.rate.toLowerCase();
  const chartOptions = chartOptionsFor(wd);
  const chartChoices = o.charts ? o.charts.flatMap(c => chartOptions.filter(x => x[0] === c)) : chartOptions;
  const chartRow = (): HTMLElement => row('Chart type', makeSegmented(chartChoices, plot.chart, v => changeChart(v as PlotSpec['chart']), doc, true));

  function changeChart(next: PlotSpec['chart']): void {
    const wasSweep = plot.chart === 'sweep';
    if (next === 'sweep') {
      if (wasSweep) return;
      const { id, title, chart: _chart, ...rest } = plot;
      plotStash = rest;
      emit({ id, ...(title ? { title } : {}), chart: 'sweep', sweep: sweepStash ?? defaultSweep(o.testDefs ?? [], id).sweep });
      build();
      return;
    }
    if (wasSweep) {
      // Back to a chart of fields: what the plot had before it was a sweep, or empty fields the choices below fill in.
      const { id, title, sweep } = plot;
      sweepStash = sweep;
      emit({ id, ...(title ? { title } : {}), ...(plotStash ?? {}), chart: next, fields: plotStash?.fields ?? {} });
    }
    edit(d => {
      d.chart = next;
      for (const role of ['x', 'y'] as const) {
        const options = fieldsForRole(o.catalogue, next, role);
        const one = (f: PlotField | undefined) => !!f && (isTestSet(f) ? role === 'y' && next !== 'scatter' : isBinned(f) ? role === 'x' && (next === 'box' || next === 'bar' || next === 'heatmap') : options.some(p => sameField(p.field, f)));
        // Nested categories belong to a box or bar; any other chart keeps them aside for the way back.
        const usable = (f: PlotField | PlotField[] | undefined) => (Array.isArray(f) ? (next === 'box' || next === 'bar') && f.every(one) : one(f));
        const current = d.fields![role];
        if (current && !usable(current)) {
          if (Array.isArray(current) || !sameField(current, supplied[role])) stash[role] = current;
          delete d.fields![role];
        }
        if (d.fields![role] || (role === 'y' && (next === 'bar' || next === 'goal' || next === 'heatmap'))) continue;
        const back = stash[role];
        if (usable(back)) {
          if (role === 'x') d.fields!.x = back; else d.fields!.y = back as PlotField;
          delete stash[role]; delete supplied[role]; continue;
        }
        const pick = role === 'x' && (next === 'box' || next === 'bar' || next === 'heatmap') ? { builtin: 'wafer' } as PlotField
          : role === 'x' && (next === 'line' || next === 'control') ? (options.find(p => p.group === 'Wafer')?.field ?? options[0]?.field)
          : options[0]?.field;
        if (pick && !(role === 'x' && (next === 'histogram' || next === 'probability' || next === 'goal'))) { d.fields![role] = pick; supplied[role] = pick; }
      }
    });
    build();
  }

  /** A heatmap's cells, or a scatter coloured by a number: the plots whose colour is a gradient, so there is one to choose. */
  function hasContinuousColour(): boolean {
    if (plot.chart === 'heatmap') return true;
    if (plot.chart === 'bar' && plot.colorBars === 'value') return true;
    const c = plot.fields?.color;
    return plot.chart === 'scatter' && !!c && isField(c) && factsOf(c)?.kind === 'numeric';
  }

  /** Whether a bar chart's bars take a colour of their own: by their value, or a yield's shortfall from all of them. */
  function barColoursBlock(): HTMLElement {
    const options: ListSelectOption[] = [
      { value: AUTO, label: 'None' },
      { value: 'value', label: 'By their value' },
      { value: 'shortfall', label: 'Short of the overall yield' },
    ];
    const sel = makeListSelect(options, plot.colorBars ?? AUTO, key => choose('plot-color-bars', d => { if (key === AUTO) delete d.colorBars; else d.colorBars = key as 'value' | 'shortfall'; }),
      { maxWidth: '100%', ownerDocument: doc, ariaLabel: 'Colour bars', hook: 'plot-color-bars' });
    sel.style.width = '100%';
    return row('Colour bars', sel, 'By their value: each bar coloured on a key, as a heatmap cell is (a yield or count is quiet when nothing is wrong and warmer the further from it). Short of the overall yield, for a yield or pass rate: bars keep their colour, and a bar 1, 2, or 4 or more points below the yield of all the bars together (or below the median or mean line, where the chart draws one) turns orange, stronger the further below.');
  }

  /** The gradient of that colour and which way it runs. */
  function coloursBlock(): HTMLElement {
    const wrap = doc.createElement('div');
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
    const options: ListSelectOption[] = [
      { value: AUTO, label: 'Automatic' },
      ...listValueColorSchemes().map(g => ({ value: g.name, label: g.label })),
    ];
    // A saved name that is no longer a choice (a fixed-meaning scale, a retired gradient) draws as Automatic, so it shows so.
    const chosen = plot.colorGradient && options.some(o => o.value === plot.colorGradient) ? plot.colorGradient : AUTO;
    const sel = makeListSelect(options, chosen, key => edit(d => { if (key === AUTO) delete d.colorGradient; else d.colorGradient = key; }),
      { maxWidth: '100%', ownerDocument: doc, ariaLabel: 'Colours', hook: 'plot-colours' });
    sel.style.width = '100%';
    wrap.appendChild(row('Colour scale', sel, 'Automatic: a yield, pass rate or count is quiet when nothing is wrong and warmer the further from it; values rescaled around zero run blue to orange; any other value takes your value colours from the Colour scheme menu. Cividis is made for colour-blind readers.'));
    wrap.appendChild(makeToggle('Reverse colours', !!plot.colorReverse, v => edit(d => { if (v) d.colorReverse = true; else delete d.colorReverse; }), doc));
    return wrap;
  }

  function aggregateSelect(): HTMLElement {
    const yIsYield = !!plot.fields!.y && 'builtin' in plot.fields!.y && plot.fields!.y.builtin === 'yield';
    // On the Yield field the mean is an average of the wafers' yields, each wafer once: named so beside the yield itself.
    const options: ListSelectOption[] = [{ value: AUTO, label: 'Automatic' }, ...(['mean', 'median', 'min', 'max', 'sum', 'count'] as const).map(k => ({ value: k, label: yIsYield && k === 'mean' ? `Average of ${wd.row.one} ${rateLow}s` : AGGREGATE_LABEL[k] }))];
    if (yIsYield) options.push({ value: 'yield', label: o.plain ? `${wd.rate} of all the ${itemMany} together` : AGGREGATE_LABEL.yield });
    const sel = makeListSelect(options, plot.aggregate ?? AUTO, key => {
      // The reader is in Advanced: it stays open, even where Automatic leaves its button with nothing to say.
      advancedOpen = true;
      choose('plot-aggregate', d => { if (key === AUTO) delete d.aggregate; else d.aggregate = key as PlotSpec['aggregate']; });
    }, { maxWidth: '100%', ownerDocument: doc, ariaLabel: 'Combine values by', hook: 'plot-aggregate' });
    sel.style.width = '100%';
    return sel;
  }

  function colourSelect(): HTMLElement {
    const c = plot.fields!.color;
    const follow = o.followLabel();
    const opts: ListSelectOption[] = [
      { value: FOLLOW, label: follow ? `Follow Group by (${follow})` : o.followsWafers?.() ? 'Wafer (no Group by is set)' : 'Single colour (no Group by is set)', group: 'Colour' },
      { value: NONE, label: 'None: one colour, no legend', group: 'Colour' },
      ...fieldOptions('color'),
    ];
    const value = c === undefined || 'follow' in c ? FOLLOW : 'none' in c ? NONE : fieldKey(c);
    const sel = makeListSelect(opts, value, key => {
      choose('plot-color', d => {
        if (key === FOLLOW) delete d.fields!.color;
        else if (key === NONE) d.fields!.color = { none: true };
        else { const f = fieldByKey(key); if (f) d.fields!.color = f; }
      });
    }, { maxWidth: '100%', ownerDocument: doc, ariaLabel: 'Colour', searchPlaceholder: 'Filter fields…', hook: 'plot-color' });
    sel.style.width = '100%';
    return withRanges(sel, c && isField(c) ? c : undefined, 'color', (d, fn) => { const b = d.fields!.color; if (b && isField(b) && isBinned(b)) fn(b); });
  }

  /** A heatmap's rows: a category other than the columns; Test only with a set of tests as the values. */
  function rowsSelect(): HTMLElement {
    const current = plot.fields!.rows;
    const options: ListSelectOption[] = o.catalogue
      .filter(f => f.categorical && !xLevels().some(x => sameField(x, f.field)) && (!isTestField(f.field) || ySet()))
      .map(f => ({ value: fieldKey(f.field), label: f.label, group: f.groupLabel ?? f.group }));
    options.push(...rangeEntries('rows'));
    const value = current ? fieldKey(current) : ySet() ? fieldKey({ builtin: 'test' }) : '';
    const sel = makeListSelect(options, value, key => {
      const f = fieldByKey(key);
      if (!f) return;
      choose('plot-rows', d => { d.fields!.rows = f; });
    }, { maxWidth: '100%', ownerDocument: doc, ariaLabel: 'Rows', emptyText: 'Choose a field…', searchPlaceholder: 'Filter fields…', hook: 'plot-rows' });
    sel.style.width = '100%';
    return withRanges(sel, current, 'rows', (d, fn) => { const b = d.fields!.rows; if (b && isBinned(b)) fn(b); });
  }

  /**
   * Panels: one per value of a category field. Offered: any category the plot does not already use on X or the colour
   * (Test only when the values are a set of tests); a per-die field is greyed while the plot has one mark per wafer.
   */
  function panelsSelect(): HTMLElement {
    const current = plot.fields!.facet;
    const used = [...xLevels(), ...(plot.fields!.color && isField(plot.fields!.color) ? [plot.fields!.color] : [])];
    const options: ListSelectOption[] = [{ value: NONE, label: 'None', group: 'Panels' }];
    for (const f of o.catalogue) {
      if (!f.categorical || used.some(u => sameField(u, f.field))) continue;
      if (isTestField(f.field) && !ySet()) continue;
      const why = f.level === 'die' && plot.level === 'wafer' ? `${f.name} is per ${(wd.item ?? WAFER_WORDS.item!).one}: this chart has one mark per ${wd.row.one}` : undefined;
      options.push({ value: fieldKey(f.field), label: f.label, group: f.groupLabel ?? f.group, ...(why ? { disabled: why } : {}) });
    }
    options.push(...rangeEntries('facet'));
    const was = current ? fieldKey(current) : NONE;
    const sel = makeListSelect(options, was, key => {
      choose('plot-facet', d => {
        if (key === NONE) delete d.fields!.facet;
        else { const f = fieldByKey(key); if (f) d.fields!.facet = f; }
      });
    }, { maxWidth: '100%', ownerDocument: doc, ariaLabel: 'Panels', searchPlaceholder: 'Filter fields…', hook: 'plot-facet' });
    sel.style.width = '100%';
    return withRanges(sel, current, 'facet', (d, fn) => { const b = d.fields!.facet; if (b && isBinned(b)) fn(b); });
  }

  /** The plot's filter: conditions that must all hold, edited by the one filter editor (filterEditor.ts). */
  function whereBlock(): HTMLElement {
    const ed = buildFilterEditor({
      words: o.words,
      doc, catalogue: o.catalogue, filter: plot.where, testDefs: o.testDefs, attributes: o.attributes, switchLabel: 'Filter this chart',
      valuesOf: f => o.valuesOf?.(f) ?? [], extentOf: f => o.extentOf?.(f),
      onChange: f => edit(d => { if (f) d.where = f; else delete d.where; }),
    });
    ed.el.dataset.wmapPlotWhere = '1';
    return ed.el;
  }

  function textBox(value: string, placeholder: string, label: string, commit: (v: string) => void): HTMLInputElement {
    const input = doc.createElement('input');
    input.type = 'text';
    input.value = value;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', label);
    Object.assign(input.style, inputStyle(), { width: '100%' } as Partial<CSSStyleDeclaration>);
    input.addEventListener('input', () => commit(input.value));
    input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); input.blur(); } });
    return input;
  }

  function numberBox(value: number | undefined, label: string, commit: (v: number | undefined) => void): HTMLInputElement {
    const input = doc.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = value === undefined ? '' : String(value);
    input.placeholder = 'auto';
    input.setAttribute('aria-label', label);
    Object.assign(input.style, inputStyle(), { width: '100%', fontVariantNumeric: 'tabular-nums' } as Partial<CSSStyleDeclaration>);
    const apply = () => {
      const t = input.value.trim();
      if (t === '') { commit(undefined); return; }
      const n = Number(t);
      if (Number.isFinite(n)) commit(n); else input.value = value === undefined ? '' : String(value);
    };
    input.addEventListener('change', apply);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') apply();
      if (e.key === 'Escape') { e.stopPropagation(); input.value = value === undefined ? '' : String(value); input.blur(); }
    });
    return input;
  }

  function axisBlock(role: 'x' | 'y', title: string, autoLabel: string | undefined, opts: { scale: boolean; limits?: boolean; references?: boolean }): HTMLElement {
    const ax: PlotAxis = plot.axes?.[role] ?? {};
    const setAxis = (fn: (a: PlotAxis) => void) => edit(d => {
      d.axes = d.axes ?? {};
      const a = (d.axes[role] = d.axes[role] ?? {});
      fn(a);
      for (const k of Object.keys(a) as Array<keyof PlotAxis>) if (a[k] === undefined || a[k] === '' || (k === 'reverse' && a[k] === false)) delete a[k];
      if (Object.keys(a).length === 0) delete d.axes![role];
      if (Object.keys(d.axes).length === 0) delete d.axes;
    });
    const wrap = doc.createElement('div');
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.md, padding: SPACE.lg, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.control } as Partial<CSSStyleDeclaration>);
    const head = doc.createElement('div');
    head.textContent = role === 'x' ? 'Horizontal axis' : 'Vertical axis';
    Object.assign(head.style, { fontSize: FONT.body, fontWeight: '600', color: CLR.value } as Partial<CSSStyleDeclaration>);
    wrap.appendChild(head);
    // What this axis shows on this chart: the same block everywhere, its role said on the second line.
    const roleLine = doc.createElement('div');
    roleLine.textContent = title.replace(/ axis$/, '');
    Object.assign(roleLine.style, { fontSize: FONT.sub, color: CLR.label, marginTop: `-${SPACE.sm}` } as Partial<CSSStyleDeclaration>);
    wrap.appendChild(roleLine);
    const titleBox = textBox(ax.label ?? '', autoLabel ?? '', `${title} title`, v => setAxis(a => { a.label = v.trim() === '' ? undefined : v; }));
    titleBox.dataset.wmapPlotAxisTitle = role;
    wrap.appendChild(row('Title', titleBox));
    // A category axis has a title only: its slots are the categories, so there is nothing to limit or reverse.
    if (opts.limits === false) return wrap;
    const limits = doc.createElement('div');
    Object.assign(limits.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
    limits.append(
      row('Minimum', numberBox(ax.min, `${title} minimum`, v => setAxis(a => { a.min = v; }))),
      row('Maximum', numberBox(ax.max, `${title} maximum`, v => setAxis(a => { a.max = v; }))),
    );
    wrap.appendChild(limits);
    if (opts.scale) {
      wrap.appendChild(row('Scale', makeSegmented([['linear', 'Linear'], ['log', 'Log']], ax.scale ?? 'linear', v => setAxis(a => { a.scale = v === 'log' ? 'log' : undefined; }), doc)));
    }
    wrap.appendChild(makeToggle('Reverse direction', !!ax.reverse, v => setAxis(a => { a.reverse = v; }), doc));
    // Lines and bands the reader adds: `0.45 Target, 0.3..0.5 Window`, in the axis's own unit. Only on an axis the chart draws them on.
    if (opts.references === false) return wrap;
    // Reference lines, bands and statistic lines, one row each: a list the reader adds to and removes from.
    const list = doc.createElement('div');
    list.dataset.wmapPlotRefs = role;
    Object.assign(list.style, { display: 'flex', flexDirection: 'column', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
    let refs: PlotReference[] = [...(ax.references ?? [])];
    const save = (): void => setAxis(a => { a.references = refs.length ? refs.map(r => ({ ...r })) : undefined; });
    const small = (label: string, tip: string, on: () => void): HTMLButtonElement => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      wireTooltip(b, tip);
      Object.assign(b.style, controlStyle('outlined'));
      wireControlHover(b);
      b.addEventListener('click', on);
      return b;
    };
    const paint = (): void => {
      list.replaceChildren();
      refs.forEach((r, i) => {
        const line = doc.createElement('div');
        line.dataset.wmapPlotRef = String(i);
        Object.assign(line.style, { display: 'flex', gap: SPACE.sm, alignItems: 'center' } as Partial<CSSStyleDeclaration>);
        const kind = doc.createElement('span');
        kind.textContent = isStatReference(r) ? (r.stat === 'median' ? 'Median' : 'Mean') : r.to !== undefined ? 'Band' : 'Line';
        Object.assign(kind.style, { fontSize: FONT.sub, color: CLR.label, minWidth: '4.5em' } as Partial<CSSStyleDeclaration>);
        line.appendChild(kind);
        const name = i + 1;
        if (!isStatReference(r)) {
          const at = numberBox(r.at, `${title} reference ${name} ${r.to !== undefined ? 'from' : 'value'}`, v => {
            if (v === undefined) return;
            const cur = refs[i] as { at: number; to?: number; label?: string };
            refs[i] = cur.to !== undefined ? { ...cur, at: Math.min(v, cur.to), to: Math.max(v, cur.to) } : { ...cur, at: v };
            save();
          });
          at.placeholder = '';
          line.appendChild(at);
          if (r.to !== undefined) {
            const to = numberBox(r.to, `${title} reference ${name} to`, v => {
              if (v === undefined) return;
              const cur = refs[i] as { at: number; to: number; label?: string };
              if (v === cur.at) return;
              refs[i] = { ...cur, at: Math.min(cur.at, v), to: Math.max(cur.at, v) };
              save();
            });
            to.placeholder = '';
            line.appendChild(to);
          }
        }
        const label = textBox(r.label ?? '', 'Name (optional)', `${title} reference ${name} name`, v => {
          const { label: _l, ...rest } = refs[i] as PlotReference & { label?: string };
          refs[i] = (v.trim() === '' ? rest : { ...rest, label: v }) as PlotReference;
          save();
        });
        line.appendChild(label);
        line.appendChild(small('×', `Remove ${kind.textContent!.toLowerCase()} ${name}`, () => { refs = refs.filter((_, k) => k !== i); save(); paint(); }));
        (line.lastElementChild as HTMLElement).setAttribute('aria-label', `Remove reference ${name}`);
        list.appendChild(line);
      });
      const add = doc.createElement('div');
      Object.assign(add.style, { display: 'flex', gap: SPACE.sm, flexWrap: 'wrap' } as Partial<CSSStyleDeclaration>);
      const full = refs.length >= PLOT_REFERENCES_MAX;
      const addBtns: Array<[string, string, PlotReference]> = [
        ['Add line', 'A line at a value', { at: 0 }], ['Add band', 'A shaded band between two values', { at: 0, to: 1 }],
        ['Add median', 'A line at the median of what the plot draws', { stat: 'median' }], ['Add mean', 'A line at the mean of what the plot draws', { stat: 'mean' }],
      ];
      for (const [text, tip, ref] of addBtns) {
        const b = small(text, tip, () => { refs = [...refs, { ...ref }]; save(); paint(); });
        if (full) { b.disabled = true; b.style.opacity = ALPHA.disabled; }
        add.appendChild(b);
      }
      list.appendChild(add);
      if (full) list.appendChild(Object.assign(doc.createElement('div'), { textContent: `At most ${PLOT_REFERENCES_MAX} lines or bands on an axis.` }));
    };
    paint();
    wrap.appendChild(row('Reference lines', list, 'Lines and shaded bands at values, in the axis’s own unit, and lines at the median or mean of what the plot draws.'));
    return wrap;
  }

  /** A dot on the JSON tab while its text holds edits that are not applied, so leaving it does not hide them. */
  const markJsonTab = (edited: boolean): void => {
    const b = root.querySelector<HTMLElement>('[role="tab"][data-tab="json"]');
    if (!b) return;
    b.textContent = edited ? 'JSON •' : 'JSON';
    if (edited) b.setAttribute('aria-label', 'JSON, edits not applied'); else b.removeAttribute('aria-label');
  };
  const tabButton = (key: EditorTab): HTMLElement | null => root.querySelector(`[role="tab"][data-tab="${key}"]`);
  let titleBoxEl: HTMLInputElement | undefined;
  let driftEl: HTMLElement | undefined;
  const axisBoxes = new Map<string, HTMLInputElement>();

  /** A typed title that no longer describes its plot: say so, and offer the automatic one. */
  function syncDrift(): void {
    if (!driftEl) return;
    const text = describeTitleDrift(titleDrift(plot, o.catalogue));
    driftEl.replaceChildren();
    driftEl.style.display = text ? 'flex' : 'none';
    if (!text) return;
    const t = doc.createElement('span');
    t.textContent = text;
    const use = doc.createElement('button');
    use.type = 'button';
    use.textContent = 'Use the automatic title';
    use.dataset.wmapPlotAutoTitle = '1';
    Object.assign(use.style, controlStyle('outlined'));
    wireControlHover(use);
    use.addEventListener('click', () => { edit(d => { delete d.title; }); build(); });
    driftEl.append(t, use);
  }

  /**
   * The plot as JSON, applied on a button rather than as it is typed (half-typed text is invalid most of the time).
   * The text goes through `readPlot`, the reader a plots file goes through, so a setting that is wrong is dropped and
   * named here as it is on import. The plot's id is not editable: it is what the saved plot is known by.
   */
  function jsonPanel(): HTMLElement {
    const wrap = doc.createElement('div');
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
    const area = doc.createElement('textarea');
    area.dataset.wmapPlotJson = '1';
    /** The plot as text, without its id: that is not editable, so it is not offered as if it were. */
    const textOf = (p: PlotSpec): string => { const { id: _id, ...rest } = p; return JSON.stringify(rest, null, 2); };
    area.value = jsonDraft ?? textOf(plot);
    area.spellcheck = false;
    area.rows = 18;
    area.setAttribute('aria-label', 'Chart as JSON');
    Object.assign(area.style, {
      ...inputStyle(), fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: FONT.sub,
      width: '100%', boxSizing: 'border-box', resize: 'vertical', whiteSpace: 'pre', overflow: 'auto',
    } as Partial<CSSStyleDeclaration>);
    /** What the suggestions know of the lot: its tests and wafer fields, and a line for each word a setting can take. */
    const suggestSource = (): CompletionSource => ({
      tests: o.testDefs?.map(d => ({ number: d.testNumber, name: d.name })),
      gradients: listValueColorSchemes(),
      metaKeys: o.catalogue.flatMap(f => ('meta' in f.field ? [{ key: f.field.meta, label: f.name }] : [])),
      describe: (setting, value) => {
        if (setting === 'chart') return chartOptions.find(c => c[0] === value)?.[2];
        if (setting === 'aggregate') return AGGREGATE_LABEL[value];
        if (setting === 'normalize') return NORMALIZE_OPTIONS.find(n => n[0] === value)?.[2];
        if (setting === 'builtin') return o.catalogue.find(f => 'builtin' in f.field && f.field.builtin === value)?.name;
        if (setting === 'level') return value === 'die' ? 'One mark per die' : 'One mark per wafer';
        return undefined;
      },
    });
    const suggest = attachJsonSuggestions({ doc, area, source: suggestSource });
    /** Every change to the text, typed or not, can be undone: the editor keeps the history, not the browser. */
    const history = createTextHistory(area);
    /**
     * Put `text` in the box as an edit the browser can undo: setting the value would wipe its undo history, so Ctrl+Z
     * after choosing a plot from a pasted file, or after Discard edits, would find nothing to go back to.
     */
    const setText = (text: string): void => {
      area.focus();
      area.select();
      if (!doc.execCommand?.('insertText', false, text)) { area.value = text; area.dispatchEvent(new Event('input', { bubbles: true })); }
      area.setSelectionRange(0, 0);
    };
    const textAndSuggestions = doc.createElement('div');
    textAndSuggestions.append(area, suggest.el);
    const choicesEl = doc.createElement('div');
    Object.assign(choicesEl.style, { display: 'flex', flexDirection: 'column', gap: SPACE.xs, alignItems: 'flex-start' } as Partial<CSSStyleDeclaration>);
    const status = doc.createElement('div');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    Object.assign(status.style, { fontSize: FONT.sub, minHeight: '1.4em', whiteSpace: 'pre-wrap' } as Partial<CSSStyleDeclaration>);
    const button = (label: string, tip: string): HTMLButtonElement => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      wireTooltip(b, tip);
      Object.assign(b.style, controlStyle('outlined'));
      wireControlHover(b);
      return b;
    };
    const apply = button('Apply', 'Use this text as the chart');
    apply.dataset.wmapPlotJsonApply = '1';
    const copy = button('Copy', 'Copy the text to the clipboard');
    // Not "Cancel" or "Reset": the window's own buttons under the settings use those words for the whole plot.
    const suggestBtn = button('Suggest', 'Show what can be written at the cursor (also Ctrl/Cmd+Space)');
    suggestBtn.dataset.wmapPlotJsonSuggest = '1';
    suggestBtn.addEventListener('click', () => {
      if (!suggest.show()) { status.style.color = CLR.label; status.textContent = 'Nothing to suggest at the cursor'; }
    });
    const discard = button('Discard edits', 'Put the text back as the chart stands, dropping what is not applied');
    discard.dataset.wmapPlotJsonDiscard = '1';

    /** The plot the text describes, or what is wrong with it. */
    const read = (): { plot?: PlotSpec; problem?: string; dropped: string[]; issue?: string; choices?: PlotSpec[] } => {
      let raw: unknown;
      try { raw = JSON.parse(area.value); } catch (e) { return { problem: `Not valid JSON: ${syntaxErrorAt(area.value, e instanceof Error ? e.message : String(e))}`, dropped: [] }; }
      const dropped: string[] = [];
      let next: PlotSpec | null;
      // A plots file (or a list of plots) is read by the one reader a plots file goes through, so each plot in it is named
      // when it cannot be read. A file of several plots offers the choice: the editor holds one plot.
      const isFile = Array.isArray(raw) || (typeof raw === 'object' && raw !== null && !('chart' in raw) && ('plots' in raw || 'sweeps' in raw || 'format' in raw));
      if (isFile) {
        const file = readPlotsFile(Array.isArray(raw) ? JSON.stringify({ format: PLOTS_FORMAT, version: PLOTS_VERSION, plots: raw }) : area.value);
        if (file.error) return { problem: [file.error, ...file.warnings].join('\n'), dropped: [] };
        if (file.plots.length > 1) return { choices: file.plots, dropped: file.warnings };
        dropped.push(...file.warnings);
        next = file.plots[0] ?? null;
        if (!next) return { problem: dropped.join('\n') || 'The file holds no charts', dropped: [] };
      } else {
        next = readPlot(raw, 'chart', dropped);
        if (!next) return { problem: dropped.map(w => w.replace(/, skipped$/, '')).join('\n') || 'Not a chart', dropped: [] };
      }
      // A test's number edited with its old name left beside it would be refused as another test's name: the name is left out.
      const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
      const unnamed = (before: unknown, after: unknown, where: string): unknown => {
        if (!isObj(before) || !isObj(after) || !('name' in after) || after.name !== before.name) return after;
        for (const k of ['test', 'passRate']) {
          if (k in before && k in after && before[k] !== after[k]) {
            dropped.push(`${where}.name: the test number changed, so its old name "${String(after.name)}" is left out`);
            const { name: _name, ...rest } = after;
            return rest;
          }
        }
        return after;
      };
      const fields: Record<string, unknown> = { ...(next.fields ?? {}) };
      const was = (plot.fields ?? {}) as Record<string, unknown>;
      for (const role of ['x', 'y', 'color', 'rows', 'facet']) {
        const after = fields[role], before = was[role];
        if (Array.isArray(after)) fields[role] = after.map((f, i) => unnamed(Array.isArray(before) ? before[i] : undefined, f, `fields.${role} ${i + 1}`));
        else if (after !== undefined) fields[role] = unnamed(before, after, `fields.${role}`);
      }
      next.fields = fields as PlotSpec['fields'];
      const result = withFields({ ...next, id: plot.id });
      return { plot: result, dropped: dropped.filter(w => !/no id, given a new one/.test(w)), issue: plotIssue(result) };
    };
    const show = (): void => {
      const r = read();
      const edited = area.value !== textOf(plot);
      jsonDraft = edited ? area.value : undefined;
      markJsonTab(edited);
      apply.disabled = !r.plot || !edited;
      apply.style.opacity = apply.disabled ? '0.5' : '';
      apply.style.fontWeight = apply.disabled ? '' : '700';
      choicesEl.replaceChildren();
      if (r.choices) {
        status.style.color = CLR.label;
        status.textContent = [`This is a charts file with ${r.choices.length} charts, and this editor holds one chart. Choose the one to use:`, ...r.dropped].join('\n');
        r.choices.forEach((c, i) => {
          const b = button(`${i + 1}. ${c.title || `${c.chart[0].toUpperCase()}${c.chart.slice(1)} chart`}`, 'Use this chart from the file');
          b.dataset.wmapPlotJsonChoice = String(i);
          b.addEventListener('click', () => setText(textOf(c)));
          choicesEl.appendChild(b);
        });
        return;
      }
      if (!r.plot) { status.style.color = CLR.errText; status.textContent = r.problem ?? ''; return; }
      const same = !edited;
      const notes = [...(r.dropped.length ? [`Applying would leave out or ignore:\n${r.dropped.join('\n')}`] : []), ...(r.issue ? [`It could not be drawn: ${r.issue}`] : [])];
      status.style.color = notes.length ? CLR.errText : CLR.label;
      status.textContent = notes.length ? notes.join('\n') : same ? (jsonNote || 'The chart as it stands') : 'Edited: not applied yet. Press Apply to use it.';
    };
    area.addEventListener('input', () => { jsonNote = ''; show(); });
    /** Make `next` the plot, remembering the one it replaces so Ctrl/Cmd+Z can bring it back. */
    const commit = (next: PlotSpec, note: string): void => {
      jsonUndo.push(JSON.parse(JSON.stringify(plot)) as PlotSpec);
      jsonRedo = [];
      move(next, note);
    };
    const move = (next: PlotSpec, note: string): void => {
      jsonNote = note;
      jsonDraft = undefined;
      emit(next);
      build();
      root.querySelector<HTMLTextAreaElement>('[data-wmap-plot-json]')?.focus();
    };
    apply.addEventListener('click', () => {
      const r = read();
      if (!r.plot) return;
      commit(r.plot, r.dropped.length ? `Applied. Left out:\n${r.dropped.join('\n')}` : 'Applied');
    });
    // The key steps back through the text first (typing, an accepted suggestion, a chosen plot); with nothing left to undo
    // there, and the text as the plot stands, it steps back through the plots that were applied.
    area.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const undo = k === 'z' && !e.shiftKey, redo = (k === 'z' && e.shiftKey) || k === 'y';
      if (!undo && !redo) return;
      if (undo ? history.canUndo : history.canRedo) { e.preventDefault(); if (undo) history.undo(); else history.redo(); return; }
      if (area.value !== textOf(plot)) return;
      const from = undo ? jsonUndo : jsonRedo;
      if (!from.length) return;
      e.preventDefault();
      (undo ? jsonRedo : jsonUndo).push(JSON.parse(JSON.stringify(plot)) as PlotSpec);
      move({ ...from.pop()!, id: plot.id }, undo ? 'Undone' : 'Redone');
    });
    discard.addEventListener('click', () => { jsonNote = ''; setText(textOf(plot)); });
    copy.addEventListener('click', () => {
      const done = (ok: boolean): void => { status.style.color = ok ? CLR.label : CLR.errText; status.textContent = ok ? 'Copied' : 'The text could not be copied: select it and copy by hand'; };
      copyText(doc, area.value, done);
    });
    const buttons = doc.createElement('div');
    Object.assign(buttons.style, { display: 'flex', gap: SPACE.sm } as Partial<CSSStyleDeclaration>);
    buttons.append(apply, discard, suggestBtn, copy);
    const intro = doc.createElement('div');
    intro.textContent = 'The whole chart as text. Settings take effect when you press Apply.';
    Object.assign(intro.style, { fontSize: FONT.sub, color: CLR.label } as Partial<CSSStyleDeclaration>);
    wrap.append(
      intro,
      row('Chart as JSON', textAndSuggestions, 'Suggestions open as you type, after a comma or brace, or with the Suggest button or Ctrl/Cmd+Space. The format of a saved charts file, for one chart; a charts file can be pasted too, and offers a choice when it holds several charts. Ctrl/Cmd+Z undoes an Apply. The id is not part of the text.'),
      buttons, status, choicesEl,
    );
    show();
    return wrap;
  }

  /**
   * Show a control that applies to this chart but is blocked by another setting: greyed, with one line saying what to
   * change. `only` limits it to the options with those values (a segmented control). Nothing is hidden that could apply.
   */
  function lock<T extends HTMLElement>(el: T, reason: string, only?: string[]): T {
    const inputs = [...el.querySelectorAll<HTMLInputElement>('input, button')].filter(i => !only || only.includes(i.value));
    for (const i of inputs) {
      i.disabled = true;
      i.setAttribute('aria-disabled', 'true');
      const wrap = i.closest('label') ?? i;
      (wrap as HTMLElement).style.opacity = ALPHA.disabled;
      (wrap as HTMLElement).style.cursor = 'not-allowed';
    }
    const why = doc.createElement('div');
    why.dataset.wmapPlotWhyDisabled = '1';
    why.textContent = reason;
    Object.assign(why.style, { fontSize: FONT.sub, color: CLR.label } as Partial<CSSStyleDeclaration>);
    el.appendChild(why);
    return el;
  }

  /** A note under the colour control when the choice adds nothing or is hard to read: the colour repeats the X axis, or has many values. */
  function colourNote(): string | undefined {
    const c = plot.fields?.color;
    if (c && 'none' in c) return undefined;
    const effective: PlotField | undefined = c === undefined || 'follow' in c
      ? (o.followLabel() === undefined && o.followsWafers?.() ? { builtin: 'wafer' } : undefined)
      : c;
    if (!effective || !isField(effective)) return undefined;
    const levels = xLevels();
    if (levels.length === 1 && sameField(levels[0], effective)) return 'The colour repeats the X axis: each value keeps its colour, and its chip above the chart shows or hides it. Choose None for one colour.';
    const values = o.valuesOf?.(effective);
    if (values && values.length > 25) return 'Many colours are hard to tell apart. The legend scrolls.';
    return undefined;
  }
  function noteEl(text: string): HTMLElement {
    const n = doc.createElement('div');
    n.dataset.wmapPlotColourNote = '1';
    n.textContent = text;
    Object.assign(n.style, { fontSize: FONT.sub, color: CLR.warnText, background: CLR.warnBg, border: `1px solid ${CLR.warnBorder}`, borderRadius: RADIUS.control, padding: `${SPACE.sm} ${SPACE.md}` } as Partial<CSSStyleDeclaration>);
    return n;
  }

  /** Whether the Advanced section is open: undefined until the reader chooses, then it follows them. */
  let advancedOpen: boolean | undefined;
  /** What Advanced holds that is not the default, in words: shown on its button so a closed section hides nothing. */
  function advancedSummary(): string {
    const parts: string[] = [];
    if (plot.aggregate) parts.push(`combine by ${(AGGREGATE_LABEL[plot.aggregate] ?? plot.aggregate).toLowerCase()}`);
    if (plot.level) parts.push(`one mark per ${plot.level}`);
    if (plot.whatIf) parts.push('what-if limits');
    return parts.join(', ');
  }
  /** A headed group of controls: the Setup tab's sections, so what is plotted, what splits it and how it is laid out read apart. */
  function sectionEl(title: string, hook: string, children: HTMLElement[]): HTMLElement {
    const wrap = doc.createElement('div');
    wrap.setAttribute('role', 'group');
    wrap.dataset.wmapPlotSection = hook;
    Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg } as Partial<CSSStyleDeclaration>);
    const head = doc.createElement('div');
    head.id = `wmap-plot-section-${hook}-${Math.random().toString(36).slice(2, 8)}`;
    head.textContent = title;
    Object.assign(head.style, { fontSize: FONT.body, fontWeight: '700', color: CLR.value, borderBottom: `1px solid ${CLR.menuBorder}`, paddingBottom: SPACE.xs } as Partial<CSSStyleDeclaration>);
    wrap.setAttribute('aria-labelledby', head.id);
    wrap.append(head, ...children);
    return wrap;
  }
  function appendSections(panel: HTMLElement, sections: Record<'data' | 'split' | 'filter' | 'layout' | 'advanced', HTMLElement[]>): void {
    if (sections.data.length) panel.appendChild(sectionEl('Data', 'data', sections.data));
    if (sections.split.length) panel.appendChild(sectionEl('Split and colour', 'split', sections.split));
    if (sections.filter.length) panel.appendChild(sectionEl('Filter', 'filter', sections.filter));
    if (sections.layout.length) panel.appendChild(sectionEl('Layout', 'layout', sections.layout));
    if (sections.advanced.length) {
      const summary = advancedSummary();
      const open = advancedOpen ?? summary !== '';
      const wrap = doc.createElement('div');
      wrap.dataset.wmapPlotSection = 'advanced';
      Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg } as Partial<CSSStyleDeclaration>);
      const body = doc.createElement('div');
      body.setAttribute('role', 'group');
      Object.assign(body.style, { display: open ? 'flex' : 'none', flexDirection: 'column', gap: SPACE.lg } as Partial<CSSStyleDeclaration>);
      body.append(...sections.advanced);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.dataset.wmapPlotAdvanced = '1';
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = `${open ? '▾' : '▸'} Advanced${summary ? `: ${summary}` : ''}`;
      Object.assign(btn.style, { ...controlStyle('bare'), textAlign: 'left', fontWeight: '700', color: CLR.value, borderBottom: `1px solid ${CLR.menuBorder}`, borderRadius: '0', paddingLeft: '0' } as Partial<CSSStyleDeclaration>);
      wireControlHover(btn, 'bare');
      btn.addEventListener('click', () => { advancedOpen = !open; build(); });
      wrap.append(btn, body);
      panel.appendChild(wrap);
    }
  }

  function build(): void {
    root.replaceChildren();
    if (plot.chart === 'sweep' && tab === 'customise') tab = 'setup';
    if (tab !== 'json') { jsonUndo = []; jsonRedo = []; }
    axisBoxes.clear();
    const tabs = doc.createElement('div');
    tabs.setAttribute('role', 'tablist');
    Object.assign(tabs.style, { display: 'flex', gap: SPACE.sm, borderBottom: `1px solid ${CLR.menuBorder}` } as Partial<CSSStyleDeclaration>);
    const tabList = tabsFor();
    for (const [key, label, hint] of tabList) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = key === 'json' && jsonDraft !== undefined ? 'JSON •' : label;
      if (key === 'json' && jsonDraft !== undefined) b.setAttribute('aria-label', 'JSON, edits not applied');
      wireTooltip(b, hint);
      b.setAttribute('role', 'tab');
      b.dataset.tab = key;
      b.setAttribute('aria-selected', String(tab === key));
      Object.assign(b.style, {
        ...controlStyle('bare'), padding: `${SPACE.sm} ${SPACE.lg}`, fontSize: FONT.body,
        borderBottom: `2px solid ${tab === key ? CLR.iconActive : 'transparent'}`, borderRadius: '0',
        color: tab === key ? CLR.iconActive : CLR.text, fontWeight: tab === key ? '600' : '400',
      } as Partial<CSSStyleDeclaration>);
      wireControlHover(b, 'bare');
      b.tabIndex = tab === key ? 0 : -1;
      b.addEventListener('click', () => { tab = key; build(); });
      // Arrow keys move between the tabs, the way a tab list is operated.
      b.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const at = tabList.findIndex(t => t[0] === key);
        tab = tabList[(at + (e.key === 'ArrowRight' ? 1 : tabList.length - 1)) % tabList.length][0];
        build();
        tabButton(tab)?.focus();
      });
      tabs.appendChild(b);
    }
    root.appendChild(tabs);

    const panel = doc.createElement('div');
    panel.setAttribute('role', 'tabpanel');
    Object.assign(panel.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg } as Partial<CSSStyleDeclaration>);

    if (tab === 'json') {
      panel.appendChild(jsonPanel());
    } else if (tab === 'setup' && plot.chart === 'sweep') {
      panel.appendChild(chartRow());
      panel.appendChild(createSweepEditor({ doc, plot, testDefs: o.testDefs, onChange: next => emit(next) }).el);
    } else if (tab === 'setup') {
      panel.appendChild(chartRow());
      const sections: Record<'data' | 'split' | 'filter' | 'layout' | 'advanced', HTMLElement[]> = { data: [], split: [], filter: [], layout: [], advanced: [] };
      const add = (k: keyof typeof sections, el: HTMLElement): void => { sections[k].push(el); };
      const noun = plot.level === 'wafer' ? wd.row.many : (wd.item ?? WAFER_WORDS.item!).many;
      switch (plot.chart) {
        case 'scatter':
          add('data', row('X axis', fieldSelect('x', 'X axis')));
          add('data', row('Y axis', fieldSelect('y', 'Y axis')));
          break;
        case 'histogram':
          add('data', row('Values', fieldSelect('y', 'Values')));
          break;
        case 'control':
          add('data', row('Along (X axis)', fieldSelect('x', 'Along'), `A ${wd.row.one} field with a number per ${wd.row.one}: ${wd.row.one} order, slot, a date.`));
          add('data', row('Values (Y axis)', fieldSelect('y', 'Values'), W('One value per wafer: a test’s wafer mean (or as Combine values by says), a yield or a pass rate.', wd.item ? `One value per ${wd.row.one}, such as its ${rateLow} or the number of ${itemMany} counted.` : `One value per ${wd.row.one}, from one of the columns (a count or an amount).`)));
          add('data', row('Limits from the first', numberBox(plot.baseline, 'Wafers the limits are set from', v => edit(d => {
            if (v === undefined || !Number.isInteger(v) || v < 3) delete d.baseline; else d.baseline = v;
          })), `${wd.row.many[0].toUpperCase()}${wd.row.many.slice(1)}, at least 3. Empty sets the limits from every ${wd.row.one}.`));
          break;
        case 'heatmap':
          add('data', row('Columns (X axis)', fieldSelect('x', 'Columns'), `One column per value: ${wd.row.one}, split, site…`));
          add('data', row('Rows', rowsSelect(), 'One row per value. With several tests as the values, Test gives a row per test.'));
          add('data', row('Values (colour)', fieldSelect('y', 'Values', { optional: `Count of ${noun}` }), `What each cell’s colour shows, combined over its ${(wd.item ?? WAFER_WORDS.item!).many} or ${wd.row.many}.`));
          break;
        case 'goal':
          add('data', row('Tests', fieldSelect('y', 'Tests', { optional: 'Every test with both limits' }), 'Each test with both a low and a high limit is a point. Colour by a split to see it move.'));
          break;
        case 'probability':
          add('data', row('Values (X axis)', fieldSelect('y', 'Values'), 'One curve per colour, each value at its share of its group: a shift is a curve moved sideways, a wider spread a flatter one, a second population a bend.'));
          break;
        case 'box':
          add('data', row('Categories (X axis)', categoriesBlock(), W('Compare by this field: one box per value, whether it is a wafer attribute (lot, split) or a die region (ring, reticle cell). Add a level to nest another inside it: the first level is the outer groups.', `Compare by this field: one box per value, such as ${wafersLike ? 'a product, a lot or a date' : 'a group or a date'}. Add a level to nest another inside it: the first level is the outer group.`)));
          add('data', row('Values (Y axis)', fieldSelect('y', 'Values')));
          break;
        case 'bar':
          add('data', row('Categories (X axis)', categoriesBlock(), W('Compare by this field: one bar per value, whether it is a wafer attribute (lot, split) or a die region (ring, reticle cell). Add a level to nest another inside it: the first level is the outer groups.', `Compare by this field: one bar per value, such as ${wafersLike ? 'a product, a lot or a date' : 'a group or a date'}. Add a level to nest another inside it: the first level is the outer group.`)));
          add('data', row('Values (Y axis)', fieldSelect('y', 'Values', { optional: `Count of ${noun}` })));
          break;
        case 'line':
          add('data', row('X axis', fieldSelect('x', 'X axis'), 'A line joins the value at each X.'));
          add('data', row('Y axis', fieldSelect('y', 'Y axis')));
          break;
      }
      const set = ySet();
      if (set && plot.chart !== 'scatter') {
        add('data', row('Which tests', testSetBox(set), 'Test numbers, or a range such as 1010..1030 for the tests declared between them. Put Test on the X axis or the colour to tell them apart.'));
        if (plot.chart === 'bar' || plot.chart === 'line') {
          add('data', row('Read as', makeSegmented([[AUTO, 'Values', 'Each test’s measured values'], ['passRate', 'Pass rates', 'Each test’s share of judged dies that pass it']],
            set.passRate ? 'passRate' : AUTO, v => { edit(d => {
              const y = d.fields!.y;
              if (!isTestSet(y)) return;
              const next: PlotTestSet = { ...y };
              if (v === AUTO) { delete next.passRate; delete next.judge; } else { next.passRate = true; delete d.normalize; }
              d.fields!.y = next;
            }); build(); }, doc)));
        }
      }
      // A pass rate (one test's or a set's) is judged by the test limits or by the tester's recorded flag.
      const judged = plot.fields!.y;
      if (judged && (isPassRateSet(judged) || (!isTestSet(judged) && 'passRate' in judged))) {
        add('data', row('Judged by', makeSegmented([[AUTO, 'Test limits', 'A parametric test’s measured value against its test limits'], ['flag', 'Tester flag', 'The pass or fail the tester recorded for each die']],
          (judged as { judge?: string }).judge ?? AUTO, v => edit(d => {
            const y = { ...(d.fields!.y as Record<string, unknown>) };
            if (v === AUTO) delete y.judge; else y.judge = 'flag';
            d.fields!.y = y as unknown as PlotField;
          }), doc), 'A functional test is judged by its recorded verdict either way.'));
      }
      add('split', row('Split and colour by', colourSelect(), W('Each value gets its own colour and a legend chip: click a chip to show or hide that value. Follow Group by takes it from the Group by control.', `Each value gets its own colour and a legend chip: click a chip to show or hide that value, such as ${wafersLike ? 'a bin, a lot or a product' : `a group${wd.item ? ` or ${wd.outcome.field.toLowerCase()}` : ''}`}.`)));
      const note = colourNote();
      if (note) add('split', noteEl(note));
      add('filter', row('Filter', whereBlock(), W('Keep only the dies that meet every condition: bin 1, the edge ring, a range of a test. A condition on a wafer field (split, yield) keeps whole wafers.', wafersLike ? 'Keep only what meets every condition: one product, wafers with yield below 90%, or only the dies in some bins. A condition on a wafer column (product, lot, yield) keeps whole wafers.' : `Keep only what meets every condition: one group, or ${wd.row.many} above or below a value${wd.item ? `, or only the ${itemMany} with some ${wd.outcome.field.toLowerCase()}` : ''}. A condition on a column keeps whole ${wd.row.many}.`)));
      if (plot.chart === 'line') {
        add('layout', row('Band', makeSegmented([[AUTO, 'None'], ['sd', '±1 SD', 'Mean ± one standard deviation of the values at each X'], ['ci95', '95% CI', 'The mean’s 95% confidence interval (Student’s t)'], ['iqr', 'Quartiles'], ['minmax', 'Range']],
          plot.spread ?? AUTO, v => edit(d => { if (v === AUTO) delete d.spread; else d.spread = v as PlotSpec['spread']; }), doc), 'Round a line of means or medians.'));
      }
      add('split', row('Split into charts by', panelsSelect(), W('One panel per value of this field, on shared axes and colours: split or lot takes whole wafers, ring or site the dies in it.', wafersLike ? 'One chart for each value of this field, side by side on the same scale: a product or a lot, for example.' : 'One chart for each value of this field, side by side on the same scale.')));
      // A scatter's fitted lines and y = x; a histogram's bars as shares, and its normal curves.
      if (plot.chart === 'scatter') {
        add('layout', row('Fit line', makeSegmented([[AUTO, 'None'], ['linear', 'Least squares', 'Y on X: the usual regression line'], ['orthogonal', 'Orthogonal', 'Closest to the points at right angles: for two measurements of one quantity (two testers, two insertions)']],
          plot.fit ?? AUTO, v => edit(d => { if (v === AUTO) delete d.fit; else d.fit = v as 'linear' | 'orthogonal'; }), doc), 'One line per colour, with its equation, R² and n above the chart.'));
        add('layout', makeToggle('y = x line', !!plot.identity, v => edit(d => { if (v) d.identity = true; else delete d.identity; }), doc, 'Draw the line where Y equals X'));
      }
      if (plot.chart === 'histogram') {
        add('layout', row('Bars as', makeSegmented([[AUTO, 'Counts'], ['percent', 'Shares', 'Each colour’s bars as a share of its own values, so groups of different size compare']],
          plot.histNorm === 'percent' ? 'percent' : AUTO, v => edit(d => { if (v === AUTO) delete d.histNorm; else d.histNorm = 'percent'; }), doc)));
        add('layout', makeToggle('Normal curve', !!plot.normalCurve, v => edit(d => { if (v) d.normalCurve = true; else delete d.normalCurve; }), doc));
      }
      // What-if limits: proposed limits for the plotted test, in its own unit.
      const yv = plot.fields!.y;
      if ((plot.chart === 'histogram' || plot.chart === 'probability') && yv && 'test' in yv && !plot.normalize) {
        const limits = doc.createElement('div');
        Object.assign(limits.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: SPACE.md } as Partial<CSSStyleDeclaration>);
        const setWhatIf = (k: 'lo' | 'hi') => (v: number | undefined) => edit(d => {
          const w = { ...(d.whatIf ?? {}) };
          if (v === undefined) delete w[k]; else w[k] = v;
          if (w.lo === undefined && w.hi === undefined) delete d.whatIf; else d.whatIf = w;
        });
        limits.append(row('Low', numberBox(plot.whatIf?.lo, 'What-if low limit', setWhatIf('lo'))), row('High', numberBox(plot.whatIf?.hi, 'What-if high limit', setWhatIf('hi'))));
        add('advanced', row('What-if limits', limits, 'In the test’s own unit (V, A…). The line under the chart gives the test’s pass rate now and with these, and the dies that change.'));
      }
      // How a box or bar lays out its categories: order, how many, a bar's colours stacked, a pareto line.
      if (plot.chart === 'box' || plot.chart === 'bar') {
        add('layout', row('Orientation', makeSegmented([[AUTO, 'Vertical', 'Categories along the bottom'], ['horizontal', 'Horizontal', 'Categories down the left: for many categories or long names']],
          plot.orientation === 'horizontal' ? 'horizontal' : AUTO, v => edit(d => { if (v === AUTO) delete d.orientation; else d.orientation = 'horizontal'; }), doc)));
        const single = xLevels().length <= 1;
        const orderRow = row('Order', makeSegmented([[AUTO, 'Field order', `The field’s own order: ${wd.row.many} as loaded, numbers by value, names naturally`], ['value', 'Largest first', plot.chart === 'box' ? 'By median, largest first' : 'By value, largest first (a pareto)'],
          ['ascending', 'Smallest first', plot.chart === 'box' ? 'By median, smallest first' : 'By value, smallest first (the worst pass rate at the top)']],
          plot.sort ?? AUTO, v => { edit(d => { if (v === AUTO) { delete d.sort; delete d.cumulative; } else { d.sort = v as 'value' | 'ascending'; if (v === 'ascending') delete d.cumulative; } }); build(); }, doc));
        const topRow = row('Show the first (number of categories)', numberBox(plot.top, 'Categories shown', v => edit(d => {
          if (v === undefined || !Number.isInteger(v) || v < 1) delete d.top; else d.top = v;
        })), 'Leave empty for every category; the rest are counted in a note.');
        add('layout', single ? orderRow : lock(orderRow, 'Not available with nested levels.'));
        add('layout', single ? topRow : lock(topRow, 'Not available with nested levels.'));
        if (plot.chart === 'bar') {
          const barsRow = row('Bars', makeSegmented([[AUTO, 'Side by side'], ['share', 'Share of each colour\u2019s total', 'Side by side, each colour adding up to 100% across the bars, so groups of different sizes compare. It shows where a colour\u2019s values are, not what each bar is made of'],
            ['stack', 'Stacked', 'One bar per category, its colours one on another'], ['percent', '100%', 'What each bar is made of: its colours add up to 100%']],
            plot.stack ?? (plot.barNorm === 'percent' ? 'share' : AUTO), v => edit(d => {
              delete d.stack; delete d.barNorm;
              if (v === 'share') d.barNorm = 'percent'; else if (v !== AUTO) d.stack = v as 'stack' | 'percent';
            }), doc), W('Shares and stacking add values, so they need a count or a sum.', `Stacked and 100% add the colours up, so they work for a count of ${itemMany}, not for ${rateLow}.`));
          // Stacking adds the colours' values: not meaningful for an average, minimum or the like; a share needs colours to compare.
          const colour = plot.fields?.color;
          const splitByDie = [finestFacts(xLevels()), colour && isField(colour) ? factsOf(colour) : undefined].some(f => f?.level === 'die');
          const addsUp = barsAddUp(plot.aggregate, plot.fields?.y && !Array.isArray(plot.fields.y) ? plot.fields.y as PlotField : undefined, splitByDie);
          if (!addsUp) lock(barsRow, 'Stacked and 100% add values up, so they need a count or a sum. Change Combine values by (Advanced).', ['stack', 'percent']);
          if (oneColour()) lock(barsRow, 'Choose a colour to split the bars first.', ['share', 'stack', 'percent']);
          add('layout', barsRow);
          if (single) {
            const cum = makeToggle('Cumulative line (pareto)', !!plot.cumulative, v => edit(d => { if (v) d.cumulative = true; else delete d.cumulative; }), doc);
            // Greyed, with the reason, when it cannot be drawn: on a rate the bars do not add up, whatever the order. One already
            // on (a chart saved so, or a combine changed after) stays clickable, so it can be turned off.
            add('layout', !addsUp && !plot.cumulative ? lock(cum, 'A cumulative line adds the bars up, so it needs a count or a sum. Change Combine values by (Advanced).')
              : plot.sort === 'value' ? cum : lock(cum, 'Needs Order: Largest first.'));
          }
          add('layout', makeToggle('Values on the bars', !!plot.valueLabels, v => edit(d => { if (v) d.valueLabels = true; else delete d.valueLabels; }), doc,
            'Each bar’s value at its end. Shown only when every value fits its bar, so none is left unlabelled.'));
        }
      }
      const y = plot.fields!.y;
      if (plot.chart !== 'scatter' && y && (isTestSet(y) || 'test' in y)) {
        add('data', row('Rescale values', makeSegmented(NORMALIZE_OPTIONS, plot.normalize ?? AUTO, v => {
          edit(d => { if (v === AUTO) delete d.normalize; else d.normalize = v as PlotNormalize; });
        }, doc), set ? 'Tests in different units share one axis only once they are rescaled.' : undefined));
      }
      // How values become marks. Hidden where it cannot matter, so the common plot has no extra controls.
      if (plot.chart === 'bar' || plot.chart === 'line' || plot.chart === 'control' || plot.chart === 'heatmap' || plot.level === 'wafer') add('advanced', row('Combine values by', aggregateSelect()));
      if (!o.plain) add('advanced', row('One mark per', makeSegmented([[AUTO, 'Automatic'], ['die', 'Die'], ['wafer', 'Wafer']], plot.level ?? AUTO, v => {
        edit(d => { if (v === AUTO) delete d.level; else d.level = v as 'die' | 'wafer'; });
        build();
      }, doc, true), plot.level === 'wafer' ? 'Die-level values are combined per wafer.' : 'Automatic uses the finest level the chosen fields allow.'));
      appendSections(panel, sections);
    } else {
      titleBoxEl = textBox(plot.title ?? '', o.autoText().title, 'Chart title', v => { edit(d => { if (v.trim() === '') delete d.title; else Object.assign(d, { title: v }); }); syncDrift(); });
      titleBoxEl.dataset.wmapPlotTitle = '1';
      driftEl = doc.createElement('div');
      driftEl.dataset.wmapPlotTitleDrift = '1';
      Object.assign(driftEl.style, { display: 'none', flexDirection: 'column', gap: SPACE.sm, alignItems: 'flex-start', padding: `${SPACE.sm} ${SPACE.md}`,
        background: CLR.warnBg, border: `1px solid ${CLR.warnBorder}`, borderRadius: RADIUS.control, color: CLR.warnText, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
      const parts = { title: [] as HTMLElement[], axes: [] as HTMLElement[], limits: [] as HTMLElement[], scale: [] as HTMLElement[], details: [] as HTMLElement[] };
      parts.title.push(row('Title', titleBoxEl), driftEl);
      syncDrift();
      if (plot.chart === 'bar' && (!plot.stack || oneColour())) parts.scale.push(barColoursBlock());
      if (hasContinuousColour()) parts.scale.push(coloursBlock());
      const auto = o.autoText();
      const categorical = plot.chart === 'box' || plot.chart === 'bar';
      const probability = plot.chart === 'probability';
      // Reference lines are drawn on a values axis: both of a scatter or line, the values of a histogram, probability plot,
      // box or bar, and a control chart's Y. A count, share, category or Ppk axis has none.
      const drawsReferences = (r: 'x' | 'y'): boolean => {
        switch (plot.chart) {
          case 'scatter': case 'line': return true;
          case 'histogram': case 'probability': return r === 'x';
          case 'box': case 'bar': case 'control': return r === 'y';
          default: return false;
        }
      };
      parts.axes.push(axisBlock('x', plot.chart === 'histogram' || probability ? 'Values axis' : categorical ? 'Categories axis' : 'X axis', auto.x,
        { scale: !categorical, limits: !categorical, references: drawsReferences('x') }));
      // A probability plot's vertical axis is shares, fixed at 0 to 100%: a title, and how the shares are spaced.
      parts.axes.push(axisBlock('y', plot.chart === 'histogram' ? 'Count axis' : probability ? 'Cumulative share axis' : categorical || plot.chart === 'line' ? 'Values axis' : 'Y axis', auto.y,
        { scale: plot.chart !== 'histogram' && !probability, limits: !probability, references: drawsReferences('y') }));
      if (probability) {
        parts.details.push(row('Share axis', makeSegmented([['normal', 'Normal probability', 'Shares spaced by the normal quantile: a normal distribution is a straight line'], ['linear', 'Linear', 'Shares spaced evenly, 0 to 100%']],
          plot.probabilityAxis ?? 'normal', v => edit(d => { if (v === 'normal') delete d.probabilityAxis; else d.probabilityAxis = 'linear'; }), doc),
          'Normal probability spreads out the tails, where outliers and a second population show.'));
      }
      if (plot.chart === 'histogram') {
        parts.details.push(row('Bins', numberBox(plot.bins, 'Number of bins', v => edit(d => {
          if (v === undefined || !Number.isInteger(v) || v < 1) delete d.bins; else d.bins = Math.min(v, 200);
        })), 'Automatic is 16 equal bins.'));
      }
      // The limits of a measured test are drawn on the axis that measures it; the choice appears where there is one.
      const f = plot.fields ?? {};
      if ((f.x && 'test' in f.x) || (f.y && ('test' in f.y || isTestSet(f.y)))) {
        parts.limits.push(row('Limits', makeSegmented([['both', 'Test + spec'], ['test', 'Test'], ['spec', 'Spec'], ['none', 'None']], plot.limits ?? 'both',
          v => edit(d => { if (v === 'both') delete d.limits; else d.limits = v as PlotLimits; }), doc),
          'Drawn as dashed lines on the axis of a test that has them: short dashes for test limits, long for spec limits.'));
      }
      if (parts.title.length) panel.appendChild(sectionEl('Title', 'title', parts.title));
      if (parts.axes.length) panel.appendChild(sectionEl('Axes', 'axes', parts.axes));
      if (parts.limits.length) panel.appendChild(sectionEl('Limits', 'limits', parts.limits));
      if (parts.scale.length) panel.appendChild(sectionEl('Colour scale', 'scale', parts.scale));
      if (parts.details.length) panel.appendChild(sectionEl('Chart details', 'details', parts.details));

      for (const input of panel.querySelectorAll<HTMLInputElement>('[data-wmap-plot-axis-title]')) axisBoxes.set(input.dataset.wmapPlotAxisTitle!, input);
    }
    root.appendChild(panel);
  }
  build();

  return {
    el: root,
    setPlot(next) {
      const incoming = withFields(next);
      if (JSON.stringify(incoming) === JSON.stringify(plot)) return;
      plot = incoming;
      build();
    },
    refreshAuto() {
      const auto = o.autoText();
      if (titleBoxEl) titleBoxEl.placeholder = auto.title;
      syncDrift();
      for (const [role, input] of axisBoxes) input.placeholder = (role === 'x' ? auto.x : auto.y) ?? '';
    },
  };
}
