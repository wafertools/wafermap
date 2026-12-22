// The Insights "Plot" sub-tab: the reader's own plots, one card each, over the population Insights is scoped to.
//
// A plot is a saved recipe (`PlotSpec`), so this tab is mostly a list: New plot, then per card Edit, Duplicate and
// Delete, with Import and Export for taking the list somewhere else. Editing happens in a window beside a large
// copy of the chart (plotModal.ts). The list itself lives in the shared `PlotStore`, which the host is told about,
// so a plot built here is there tomorrow and on the next lot.
//
// A plot that needs something this lot does not have (a test it lacks) is kept and greyed with the reason, never
// dropped: the plots are the reader's, not the lot's.

import type { Die } from '../core/dies.js';
import type { ReaderColors } from './charts/divergingScale.js';
import { WAFER_WORDS, type PlotWords } from '../stats/plotWords.js';
import type { TestDef } from '../renderer/buildWaferMap.js';
import type { BinColors } from '../renderer/binColors.js';
import type { WaferContextMenuHandler } from './charts/chartShell.js';
import { defaultPlot, describeTitleDrift, exampleGroups, fieldCatalogue, resolvePlot, testsNotInLot, titleDrift, type PlotContext, type PlotItem, type PlotPoint } from '../stats/plotData.js';
import { addPlots, newPlotId, readPlotsFile, writePlotsFile, type PlotFilter, type PlotSpec } from '../stats/plotSpec.js';
import { buildFilterStrip } from './filterEditor.js';
import { isYieldEligibleDie } from '../core/dies.js';
import { requireRingCount } from '../core/ringCount.js';
import { testValue } from '../core/dieTable.js';
import { plotToSweep } from '../stats/plotSpec.js';
import { renderPlotChart, type SelectInfo } from './charts/plotChart.js';
import { renderSweepPanel } from './charts/sweep.js';
import { makeChartGridWrap, makeSegmented } from './charts/chartShell.js';
import { confirmDialog } from './confirmDialog.js';
import { openDrilldownMenu } from './drilldown.js';
import { openTableMenu, tableSelection } from './tableDrilldown.js';
import { openPlotEditor } from './plotModal.js';
import type { FacetCuration } from '../stats/facets.js';
import { sourceFromDies, sourceFromPoints, toPlotItems } from './plotItems.js';
import type { PlotStore } from './plotStore.js';
import type { InsightsItem } from './insightsTab.js';
import { CLR, FONT, LEADING, RADIUS, SPACE, controlStyle, markNoPrint, saveTextFile, wireControlHover, wireTooltip, type SaveImageHandler, type SaveTextHandler } from './toolbar.js';

export interface PlotSectionDeps {
  /** The host's own wafer attributes: which are offered as fields, and what they are called. Over the defaults. */
  attributes?: Record<string, FacetCuration>;
  doc: Document;
  store: PlotStore;
  items: InsightsItem[];
  /** The population's reconciled test list. */
  testDefs: TestDef[];
  /** The population's ring count. Not needed with `prepared` items, which carry their own. */
  ringCount?: number;
  /** The tab's Group by key and its label, which "follow Group by" resolves to. */
  groupBy?: string;
  groupLabel?: string;
  onSaveImage?: SaveImageHandler;
  onSaveText?: SaveTextHandler;
  /** The maps' bin colours: a plot coloured by bin draws each bin in its map colour. */
  getBinColors?: () => BinColors;
  /** The reader's colour preferences (value gradient and Reverse), read when a plot is drawn. */
  getReaderColors?: () => ReaderColors;
  /** Right-click a wafer's own mark: that wafer's menu, by its index in the host's list. */
  waferMenu?: WaferContextMenuHandler;
  /** Click a point: open its wafer, on a test's values when the plot is about one. */
  openWafer?: (waferIndex: number, label: string, testNumber?: number, view?: 'bins') => void;
  /** A single-wafer host's version of the same: show the test on the map that is already there. */
  focusTest?: (testNumber: number) => void;
  locateDie?: (die: Die, waferIndex: number | undefined) => void;
  /** The host's own way to choose a plots file (a native dialog). Without it a file input is used. */
  pickPlotsFile?: () => Promise<string | null>;
  /**
   * @internal Wafers already as plot items (a table of wafers, `stats/dataTable.ts`): used as they are, and `items` is
   * empty. The tab is then worded for a reader who builds charts from a table, with no examples drawn from tests.
   */
  prepared?: PlotItem[];
  /** @internal A control for the end of the button row, for a section drawn on a page of its own. */
  barEnd?: HTMLElement;
  /** @internal The chart types the editor offers; absent = all. */
  charts?: readonly string[];
  /** @internal The words the table says its data in. Default: wafers, dies, bins and yield. */
  words?: PlotWords;
  /** @internal The plot New plot starts from, given the fields the population has; `selection`: from a few rows picked on a chart. Default: the first plot `defaultPlot` suggests. */
  starter?: (catalogue: ReturnType<typeof fieldCatalogue>, id: string, selection?: boolean) => PlotSpec;
  /** @internal A click on a bar, box or point: what it stands for and the wafers behind it. Told before the menu opens. */
  onSelect?: (selection: TableSelection) => void;
  /** @internal The host's own places a selection can go, offered in the menu a click opens. */
  targets?: readonly TableTarget[];
  /** @internal Open the menu on a click (default). `false`: the host's `onSelect` alone. */
  drilldown?: boolean;
}

/**
 * What a click on a mark of a plot picked out, for a host whose wafers are rows of a table.
 * @experimental May change or be removed without notice.
 */
export interface TableSelection {
  /** The category the mark stands for (a lot, a bin, a date), and the colour group when the plot has several. */
  category?: string;
  group?: string;
  /** The wafers behind it, as their positions in the table, each once, in order. */
  wafers: number[];
  /** Their names, as the table's label column gave them. */
  labels: string[];
  /** Their columns as the table gave them (the label column excluded: it is `labels`), one object per wafer. */
  rows: Array<Record<string, string | number>>;
  /** Where the click was, in the page. */
  at: { x: number; y: number };
}

/**
 * Somewhere else a selection can go, which the host supplies: its own page for a lot, another tool, a web address.
 * Each is a row in the menu a click on a mark opens, under the library's own "Charts for these wafers".
 * @experimental May change or be removed without notice.
 */
export interface TableTarget {
  id: string;
  label: string;
  /** The heading the row sits under. Default "Open elsewhere". */
  section?: string;
  /** Why this selection cannot go here (it needs one lot, say), or `null` when it can. Absent = always. */
  unavailable?: (selection: TableSelection) => string | null;
  run: (selection: TableSelection) => void;
}

const UNDO_MS = 10_000;

export function createPlotSection(d: PlotSectionDeps): { card: HTMLElement; destroy: () => void } {
  const { doc, store } = d;
  const table = d.prepared !== undefined;
  const items = d.prepared ?? toPlotItems(d.items.map(it => ({ label: it.identity ?? it.label, dies: it.dies, waferIndex: it.waferIndex, wafer: it.wafer, passBins: it.passBins, ringCount: requireRingCount(d, 'the My charts tab') })));
  const ctx: PlotContext = { testDefs: d.testDefs, groupBy: d.groupBy, curation: d.attributes, ...(table ? { plain: true } : {}), ...(d.words ? { words: d.words } : {}) };
  const resolve = (p: PlotSpec) => resolvePlot(p, items, ctx);
  const catalogue = fieldCatalogue(items, ctx);

  const root = doc.createElement('div');
  root.dataset.wmapPlotTab = '1';
  Object.assign(root.style, { display: 'flex', flexDirection: 'column', gap: SPACE.lg, width: '100%' } as Partial<CSSStyleDeclaration>);

  // ── toolbar ──
  const bar = doc.createElement('div');
  Object.assign(bar.style, { display: 'flex', flexWrap: 'wrap', gap: SPACE.md, alignItems: 'center' } as Partial<CSSStyleDeclaration>);
  const button = (text: string, hook: string, hint: string, onClick: () => void): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.dataset[hook] = '1';
    Object.assign(b.style, { ...controlStyle('outlined'), fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
    wireControlHover(b);
    wireTooltip(b, hint);
    b.addEventListener('click', onClick);
    return b;
  };
  const deleteAllBtn = button('Delete all charts…', 'wmapPlotDeleteAll', 'Remove every saved chart, sweeps included. You are asked first, and Undo brings them back for ten seconds', () => { void deleteAll(); });
  // One grid at a time: the reader's own plots, or examples drawn from this lot. Examples are not saved, so they are never
  // mixed into the list; adding one puts it in My plots.
  let view: 'plots' | 'examples' = 'plots';
  const switcher = makeSegmented(
    [['plots', 'My charts', 'Your own charts, kept for the next lot'], ['examples', 'Examples', 'Starter charts drawn from this lot’s own tests, grouped by question. They are not your charts until you add them']],
    view, v => showView(v as 'plots' | 'examples'), doc,
  );
  switcher.dataset.wmapPlotViews = '1';
  switcher.setAttribute('aria-label', 'Charts shown');
  for (const label of Array.from(switcher.querySelectorAll('label'))) {
    if (label.querySelector('input')?.value === 'examples') label.dataset.wmapPlotExamples = '1';
  }
  bar.append(
    ...(table ? [] : [switcher]),
    button('+ New chart', 'wmapPlotNew', table ? 'Start a chart of your own: choose its type, what goes on each axis and how it is coloured' : 'Start a chart of your own: choose its type (a sweep reads runs of tests as response curves), what goes on each axis and how it is coloured', () => newPlot()),
    button('Import charts…', 'wmapPlotImport', 'Add the charts from a file written by Export charts…', () => { void importPlots(); }),
    button('Export charts…', 'wmapPlotExport', 'Save all your charts to a file, to share or to keep a copy', () => exportPlots()),
    deleteAllBtn,
  );
  if (d.barEnd) { d.barEnd.style.marginLeft = 'auto'; bar.appendChild(d.barEnd); }
  markNoPrint(bar);   // New, Import, Export and Delete all mean nothing on paper
  root.appendChild(bar);

  // ── notices (undo, import results) ──
  const notice = doc.createElement('div');
  notice.setAttribute('role', 'status');
  Object.assign(notice.style, { display: 'none', flexWrap: 'wrap', gap: SPACE.md, alignItems: 'center', padding: `${SPACE.sm} ${SPACE.md}`,
    background: CLR.menuBg, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.container, color: CLR.text, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
  markNoPrint(notice);
  root.appendChild(notice);
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string, action?: { label: string; run: () => void }, lines: string[] = []): void {
    if (noticeTimer !== undefined) clearTimeout(noticeTimer);
    notice.replaceChildren();
    const t = doc.createElement('span');
    t.textContent = text;
    notice.appendChild(t);
    if (action) {
      const b = button(action.label, 'wmapPlotNoticeAction', action.label === 'Undo' ? 'Put back what was just removed' : action.label, () => { action.run(); hideNotice(); });
      notice.appendChild(b);
    }
    for (const l of lines) {
      const li = doc.createElement('div');
      li.textContent = l;
      Object.assign(li.style, { flexBasis: '100%', color: CLR.label } as Partial<CSSStyleDeclaration>);
      notice.appendChild(li);
    }
    notice.style.display = 'flex';
    noticeTimer = setTimeout(hideNotice, action ? UNDO_MS : UNDO_MS * 2);
  }
  function hideNotice(): void {
    if (noticeTimer !== undefined) { clearTimeout(noticeTimer); noticeTimer = undefined; }
    notice.style.display = 'none';
    notice.replaceChildren();
  }

  // ── examples: a read-only gallery, so looking at them does not fill the reader's own list ──
  const gallery = doc.createElement('div');
  gallery.dataset.wmapPlotGallery = '1';
  Object.assign(gallery.style, { display: 'none', flexDirection: 'column', gap: SPACE.md, padding: SPACE.md, border: `1px solid ${CLR.menuBorder}`, borderRadius: RADIUS.container } as Partial<CSSStyleDeclaration>);
  markNoPrint(gallery);
  root.appendChild(gallery);
  let galleryCards: Array<{ card: HTMLElement; destroy: () => void }> = [];
  const closeGallery = (): void => {
    for (const c of galleryCards) c.destroy();
    galleryCards = [];
    gallery.replaceChildren();
    gallery.style.display = 'none';
  };

  // ── the list ──
  const empty = doc.createElement('div');
  empty.textContent = table ? 'No charts yet. New chart starts a chart of your own: choose its type, what goes on each axis and how it is coloured. It is kept for next time.' : 'No charts yet. A chart is any measured value against another, or a distribution, that you choose: New chart starts one, and it is kept for the next lot. Examples has starter charts from this lot, grouped by question (yield and bins, limits, on the wafer, tester, relationships), to look at and to add the ones you want.';
  Object.assign(empty.style, { color: CLR.label, fontSize: FONT.body, padding: `${SPACE.lg} 0` } as Partial<CSSStyleDeclaration>);
  const grid = makeChartGridWrap(doc);
  root.append(empty, grid);

  /** What the list keeps for a card: a plot's chart, or a sweep's curve panel. Both are cards with a row of buttons. */
  interface Entry { sweep: boolean; card: HTMLElement; actions: HTMLElement; json: string; driftNote?: HTMLElement; update: (plot: PlotSpec) => void; destroy: () => void }
  const entries = new Map<string, Entry>();

  const chartHooks = (over: readonly PlotItem[] = items) => ({
    onSaveImage: d.onSaveImage,
    onSaveText: d.onSaveText,
    binColors: d.getBinColors?.(), getBinColors: d.getBinColors,
    readerColors: d.getReaderColors?.(),
    onWaferMenu: d.waferMenu ? (i: number, testNumber: number | undefined, e: MouseEvent) => d.waferMenu!(over[i].waferIndex ?? i, testNumber, e) : undefined,
    // The wafer opens on the plot's own test, so its map shows the values the plot is about and not the bins. A
    // single-wafer host has no wafer to open: it shows the test on its own map.
    onOpenWafer: d.openWafer
      ? (i: number, testNumber?: number, view?: 'bins') => d.openWafer!(over[i].waferIndex ?? i, over[i].label, testNumber, view)
      : d.focusTest && items.length === 1
        ? (_i: number, testNumber?: number) => { if (testNumber !== undefined) d.focusTest!(testNumber); }
        : undefined,
    openActionLabel: !d.openWafer && d.focusTest && items.length === 1 ? 'show this test on the map' : undefined,
    onSelectPoints: (points: PlotPoint[], at: { x: number; y: number }, anchor: HTMLElement, info?: SelectInfo) => selectPoints(points, at, anchor, info, over),
    // What a click does is said in the reader's words: the wafers behind a mark, not dies to chart or tabulate.
    ...(table ? { selectActionLabel: `choose what to do with those ${(d.words ?? WAFER_WORDS).row.many}`, selectRangeLabel: (d.words ?? WAFER_WORDS).row.many, openActionLabel: `choose what to do with this ${(d.words ?? WAFER_WORDS).row.one}` } : {}),
  });

  const menuContext = () => ({ plots: store, getBinColors: d.getBinColors, getReaderColors: d.getReaderColors, onSaveImage: d.onSaveImage, onSaveText: d.onSaveText, onLocateDie: d.locateDie });

  function selectPoints(points: PlotPoint[], at: { x: number; y: number }, anchor: HTMLElement, info?: SelectInfo, over: readonly PlotItem[] = items): void {
    if (table) {
      const selection = tableSelection(points, info, over, items, at);
      if (!selection) return;
      d.onSelect?.(selection);
      if (d.drilldown !== false) {
        openTableMenu({
          at, anchor, selection, targets: d.targets ?? [], items, ctx, words: d.words ?? WAFER_WORDS,
          charts: {
            plots: store.get(),
            newPlot: () => (d.starter ? d.starter(catalogue, newPlotId()) : firstPlot()),
            newPlotOf: () => (d.starter ? d.starter(catalogue, newPlotId(), true) : firstPlot()),
            openChart: (plot, subset, population, draft) => openPlotEditor({ doc, anchor: root, store, plot, draft, items: subset, ctx, groupLabel: d.groupLabel, chart: chartHooks(subset), onSelectLevel: selectLevel, charts: d.charts, plain: true, words: d.words, population }),
          },
        });
      }
      return;
    }
    const source = sourceFromPoints(points, items, d.testDefs, info);
    if (!source) return;
    openDrilldownMenu(at, anchor, source, menuContext());
  }

  function edit(plot: PlotSpec, draft = false): void {
    openPlotEditor({ doc, anchor: root, store, plot, draft, items, ctx, groupLabel: d.groupLabel, chart: chartHooks(), onSelectLevel: selectLevel, charts: d.charts, plain: table, words: d.words });
  }

  /** A level of a sweep's curve: the dies measured there, as a menu of what to open on them. */
  function selectLevel(sel: { testNumbers: number[]; label: string }, e: MouseEvent): void {
    const measured = (die: Die) => sel.testNumbers.some(n => { const v = testValue(die, n); return v !== undefined && Number.isFinite(v); });
    const source = sourceFromDies(items, `measured at ${sel.label}`, die => isYieldEligibleDie(die) && measured(die), d.testDefs, sel.testNumbers[0]);
    if (source) openDrilldownMenu({ x: e.clientX, y: e.clientY }, e.target as HTMLElement, source, menuContext());
  }
  const firstPlot = (): PlotSpec => defaultPlot(catalogue, newPlotId(), { wafers: items.length, groupBy: ctx.groupBy });
  function newPlot(): void {
    setView('plots');
    const plot = d.starter ? d.starter(catalogue, newPlotId()) : firstPlot();
    store.upsert(plot);
    edit(plot);
  }

  /** What defines an example (a fitted line, a rescaling, a band) is part of its identity, so a plain plot of the same fields does not hide it. */
  const exampleKey = (p: PlotSpec) => JSON.stringify([p.chart, p.fields, p.aggregate ?? null, p.sweep ?? null, p.fit ?? null, p.normalCurve ?? null, p.spread ?? null, p.normalize ?? null, p.sort ?? null, p.cumulative ?? null, p.stack ?? null]);

  /** Switch the segmented control itself, so it and the grid shown never disagree (its change handler does the rest). */
  function setView(next: 'plots' | 'examples'): void {
    const radio = switcher.querySelector<HTMLInputElement>(`input[value="${next}"]`);
    if (!radio || radio.checked) return;
    radio.checked = true;
    // Built in the document's own window: a chart tab can live in a detached popup, whose events are not this realm's.
    radio.dispatchEvent(new (doc.defaultView ?? window).Event('change'));
  }

  /** Which grid is on screen: the list (and its empty-state line), or the examples. */
  function applyView(): void {
    grid.style.display = view === 'plots' ? 'grid' : 'none';
    empty.style.display = view === 'plots' && store.get().length === 0 ? '' : 'none';
    gallery.style.display = view === 'examples' ? 'flex' : 'none';
  }

  function showView(next: 'plots' | 'examples'): void {
    if (next === view) return;
    view = next;
    if (next === 'examples') {
      if (!showExamples()) { setView('plots'); return; }
    } else {
      closeGallery();
    }
    applyView();
  }

  /** Draw the examples: drawn from this lot's own tests and fields, most telling first, none of them saved. False when there are none. */
  function showExamples(): boolean {
    const grouped = exampleGroups(catalogue, items.length, newPlotId, { items, ctx });
    const examples = grouped.flatMap(g => g.examples.map(e => e.spec));
    const purposeOf = new Map(grouped.flatMap(g => g.examples.map(e => [e.spec, e.purpose] as const)));
    const firstOf = new Map(grouped.map(g => [g.examples[0].spec, g.group] as const));
    if (examples.length === 0) {
      say(catalogue.some(f => f.group === 'Tests') ? 'There are no examples this lot can draw.' : 'There are no measured values in this lot to draw examples from.');
      return false;
    }
    const head = doc.createElement('div');
    Object.assign(head.style, { display: 'flex', flexWrap: 'wrap', gap: SPACE.md, alignItems: 'center' } as Partial<CSSStyleDeclaration>);
    const title = doc.createElement('div');
    Object.assign(title.style, { color: CLR.text, fontSize: FONT.body, flex: '1 1 auto' } as Partial<CSSStyleDeclaration>);
    const addButtons: Array<{ example: PlotSpec; add: () => string | undefined }> = [];
    const addAll = button('Add all', 'wmapPlotExamplesAddAll', 'Add every example you do not have yet to My charts', () => {
      const added = addButtons.map(b => b.add()).filter((id): id is string => id !== undefined);
      if (added.length === 0) return;
      setView('plots');
      say(`Added ${added.length} chart${added.length === 1 ? '' : 's'} to My charts.`, { label: 'Undo', run: () => {
        const gone = new Set(added);
        store.replaceAll(store.get().filter(p => !gone.has(p.id)));
      } });
    });
    head.append(title, addAll);
    const grid2 = makeChartGridWrap(doc);
    gallery.append(head, grid2);
    const syncAll: Array<() => void> = [];
    const retitle = (): void => {
      const have = addButtons.filter(b => store.get().some(p => exampleKey(p) === exampleKey(b.example))).length;
      title.textContent = `${examples.length} starter charts from this lot, by question. They are not your charts until you add them${have ? ` (${have} added)` : ''}; edit them under My charts.`;
      addAll.disabled = have === examples.length;
      addAll.style.opacity = have === examples.length ? '0.6' : '1';
    };
    for (const example of examples) {
      // Each group of questions under its own heading, across the grid.
      const group = firstOf.get(example);
      if (group) {
        const h = doc.createElement('h3');
        h.textContent = group;
        h.dataset.wmapExampleGroup = group;
        Object.assign(h.style, { gridColumn: '1 / -1', margin: `${SPACE.md} 0 0`, color: CLR.value, fontSize: FONT.heading, fontWeight: '600' } as Partial<CSSStyleDeclaration>);
        grid2.appendChild(h);
      }
      let card: { card: HTMLElement; actions: HTMLElement; destroy: () => void };
      if (example.chart === 'sweep') {
        const panel = renderSweepPanel({ spec: plotToSweep(example)!, dies: items.flatMap(it => it.dies), testDefs: d.testDefs, onSaveImage: d.onSaveImage, ownerDocument: doc, onSelectPoint: selectLevel, readerColors: d.getReaderColors?.() });
        card = panel;
      } else {
        const chart = renderPlotChart({ ownerDocument: doc, waferLabel: i => items[i]?.label ?? '', ...chartHooks() });
        chart.setPlot(resolve(example));
        card = chart;
      }
      card.card.dataset.wmapPlotExample = example.chart;
      // What the example is for, in one line, under its title.
      const purpose = purposeOf.get(example);
      if (purpose) {
        const line = doc.createElement('div');
        line.textContent = purpose;
        line.dataset.wmapExamplePurpose = '1';
        Object.assign(line.style, { fontSize: FONT.body, color: CLR.label, lineHeight: LEADING.base } as Partial<CSSStyleDeclaration>);
        // Under the title row: the card's child that holds its title, else its first.
        const title = card.card.dataset.wmapChartTitle;
        const kids = [...card.card.children];
        const head = kids.find(k => !!title && k.textContent?.trim() === title) ?? kids[0];
        if (head?.nextSibling) card.card.insertBefore(line, head.nextSibling); else card.card.appendChild(line);
      }
      const badge = doc.createElement('span');
      badge.textContent = 'Example';
      badge.dataset.wmapPlotExampleBadge = '1';
      Object.assign(badge.style, { fontSize: FONT.sub, color: CLR.label, border: `1px dashed ${CLR.menuBorder}`, borderRadius: RADIUS.control, padding: `0 ${SPACE.sm}` } as Partial<CSSStyleDeclaration>);
      const addBtn = button('Add to my charts', 'wmapPlotExampleAdd', 'Add this example to My charts, where you can edit it', () => {});
      const have = (): boolean => store.get().some(p => exampleKey(p) === exampleKey(example));
      const sync2 = (): void => {
        const there = have();
        addBtn.textContent = there ? 'In your charts' : 'Add to my charts';
        addBtn.disabled = there;
        addBtn.style.opacity = there ? '0.6' : '1';
      };
      const add = (): string | undefined => {
        if (have()) return undefined;
        const id = newPlotId();
        store.upsert({ ...example, id });
        return id;
      };
      addBtn.addEventListener('click', () => { add(); });
      addButtons.push({ example, add });
      syncAll.push(sync2);
      card.actions.append(badge, addBtn);
      grid2.appendChild(card.card);
      galleryCards.push(card);
    }
    // Added from here or deleted under My plots, the buttons and the heading follow the list.
    const follow = store.subscribe(() => { for (const f of syncAll) f(); retitle(); });
    galleryCards.push({ card: head, destroy: follow });
    for (const f of syncAll) f();
    retitle();
    return true;
  }

  /** Edit, Duplicate and Delete on a card's button row: the same three for every kind of plot. */
  function addActions(actions: HTMLElement, plot: PlotSpec): void {
    const act = (text: string, hook: string, hint: string, run: () => void) => actions.appendChild(button(text, hook, hint, run));
    act('Edit', 'wmapPlotEdit', 'Change this chart’s type, fields, titles, limits and axes', () => { const p = store.get().find(x => x.id === plot.id); if (p) edit(p); });
    act('Duplicate', 'wmapPlotDuplicate', 'Make a copy of this chart to vary', () => { store.duplicate(plot.id); });
    act('Delete', 'wmapPlotDelete', 'Remove this chart. Undo brings it back for ten seconds', () => {
      const gone = store.remove(plot.id);
      if (gone) say(`Deleted “${gone.plot.title ?? 'chart'}”.`, { label: 'Undo', run: () => store.insertAt(gone.index, gone.plot) });
    });
  }

  function makeEntry(plot: PlotSpec): Entry {
    return plot.chart === 'sweep' ? makeSweepEntry(plot) : makePlotEntry(plot);
  }

  function makePlotEntry(plot: PlotSpec): Entry {
    const chart = renderPlotChart({ ownerDocument: doc, waferLabel: i => items[i]?.label ?? '', ...chartHooks() });
    chart.card.dataset.wmapPlotId = plot.id;
    markNoPrint(chart.actions);   // Edit, Duplicate, Delete and the title warning are for the screen
    addActions(chart.actions, plot);
    const driftNote = doc.createElement('div');
    driftNote.dataset.wmapPlotTitleDrift = '1';
    Object.assign(driftNote.style, { display: 'none', flexWrap: 'wrap', gap: SPACE.md, alignItems: 'center', flexBasis: '100%', padding: `${SPACE.xs} ${SPACE.md}`,
      background: CLR.warnBg, border: `1px solid ${CLR.warnBorder}`, borderRadius: RADIUS.control, color: CLR.warnText, fontSize: FONT.body } as Partial<CSSStyleDeclaration>);
    // The plot's filter, shown on the card whenever it has one, on or off: filtering is never hidden.
    const filterLine = doc.createElement('div');
    filterLine.style.flexBasis = '100%';
    chart.actions.append(filterLine, driftNote);
    const entry: Entry = {
      sweep: false, card: chart.card, actions: chart.actions, json: '', driftNote, destroy: () => chart.destroy(),
      update: p => {
        const r = resolve(p);
        chart.setPlot(r);
        showFilter(filterLine, p);
        // A plot this lot cannot draw is kept, and looks it.
        chart.card.style.opacity = r.issues.length ? '0.7' : '1';
        showDrift(driftNote, p);
      },
    };
    entries.set(plot.id, entry);
    return entry;
  }

  /**
   * A sweep is a card of its own kind over the same population: the sweep panel draws it, and a level of the curve
   * opens the menu on the dies measured there. One whose tests are not in this lot is kept and greyed, with the way out.
   */
  function makeSweepEntry(plot: PlotSpec): Entry {
    const first = plotToSweep(plot)!;
    const dies = items.flatMap(it => it.dies);
    const panel = renderSweepPanel({
      spec: first, dies, testDefs: d.testDefs, onSaveImage: d.onSaveImage, ownerDocument: doc,
      onSelectPoint: selectLevel, readerColors: d.getReaderColors?.(),
    });
    panel.card.dataset.wmapPlotId = plot.id;
    panel.card.dataset.wmapSweepPlot = '1';
    markNoPrint(panel.actions);
    addActions(panel.actions, plot);
    const entry: Entry = {
      sweep: true, card: panel.card, actions: panel.actions, json: '', destroy: () => panel.destroy(),
      update: p => {
        const spec = plotToSweep(p)!;
        panel.setSpec(spec);
        panel.card.style.opacity = testsNotInLot(p, d.testDefs ?? []) ? '0.7' : '1';
      },
    };
    entries.set(plot.id, entry);
    return entry;
  }

  /** The card's filter line, with its switch writing `off` back to the saved plot. */
  function showFilter(el: HTMLElement, plot: PlotSpec): void {
    const f = plot.where;
    el.replaceChildren();
    if (!f) return;
    el.appendChild(buildFilterStrip({
      doc, filter: f, testDefs: d.testDefs, attributes: d.attributes, label: 'Filter', words: d.words,
      onToggle: on => {
        const cur = store.get().find(x => x.id === plot.id);
        const cf = cur?.where;
        if (!cur || !cf) return;
        const next: PlotFilter = { ...cf };
        if (on) delete next.off; else next.off = true;
        store.upsert({ ...cur, where: next });
      },
    }));
  }

  /** A title the reader typed that no longer describes its plot: say so on the card, and offer the automatic one. */
  function showDrift(el: HTMLElement, plot: PlotSpec): void {
    // A reader of a table titles a chart in their own words; the field names it leaves out are not a mistake.
    const text = table ? null : describeTitleDrift(titleDrift(plot, catalogue));
    el.replaceChildren();
    el.style.display = text ? 'flex' : 'none';
    if (!text) return;
    const t = doc.createElement('span');
    t.textContent = text;
    el.append(t, button('Use the automatic title', 'wmapPlotAutoTitle', 'Replace the title you typed with the one written from the chart’s settings', () => {
      const cur = store.get().find(x => x.id === plot.id);
      if (!cur) return;
      const next = { ...cur };
      delete next.title;
      store.upsert(next);
    }));
  }

  function sync(): void {
    const plots = store.get();
    for (const [id, e] of entries) {
      if (plots.some(p => p.id === id)) continue;
      e.destroy(); e.card.remove(); entries.delete(id);
    }
    plots.forEach((p, i) => {
      let e = entries.get(p.id);
      // A plot whose chart type changed to or from Sweep is drawn by the other kind of card.
      if (e && e.sweep !== (p.chart === 'sweep')) { e.destroy(); e.card.remove(); entries.delete(p.id); e = undefined; }
      e ??= makeEntry(p);
      const json = JSON.stringify(p);
      if (e.json !== json) {
        e.json = json;
        e.update(p);
      }
      if (grid.children[i] !== e.card) grid.insertBefore(e.card, grid.children[i] ?? null);
    });
    empty.style.display = view === 'plots' && plots.length === 0 ? '' : 'none';
    // Nothing to delete is not an action: the button says so rather than opening a dialog about zero plots.
    deleteAllBtn.disabled = plots.length === 0;
    deleteAllBtn.style.opacity = plots.length === 0 ? '0.5' : '1';
    deleteAllBtn.style.cursor = plots.length === 0 ? 'default' : 'pointer';
  }
  const unsubscribe = store.subscribe(sync);
  sync();

  /**
   * Every saved plot, after a question. The list is the reader's own work kept across lots, so this asks first, says how
   * many and that they are saved on this computer, and points at Export as the way to keep a copy. After it, Undo puts the
   * whole list back (as a single delete's Undo does for one plot).
   */
  async function deleteAll(): Promise<void> {
    const had = store.get().slice();
    if (had.length === 0) return;
    const n = had.length;
    const sure = await confirmDialog({
      doc, anchor: root,
      title: 'Delete all charts',
      message: table
        ? (n === 1 ? 'Delete your 1 saved chart? Export charts… first to keep a copy.' : `Delete all ${n} saved charts? Export charts… first to keep a copy.`)
        : n === 1
        ? 'Delete your 1 saved chart? It is kept on this computer for the next lot, so it will not be there for the next file either. Export charts… first to keep a copy.'
        : `Delete all ${n} saved charts, sweeps included? They are kept on this computer for the next lot, so they will not be there for the next file either. Export charts… first to keep a copy.`,
      confirmLabel: n === 1 ? 'Delete 1 chart' : `Delete ${n} charts`,
    });
    if (!sure) return;
    // The list may have changed while the question was open; delete what is there now, and Undo restores exactly that.
    const removed = store.get().slice();
    if (removed.length === 0) return;
    store.replaceAll([]);
    say(`Deleted ${removed.length === 1 ? '1 chart' : `all ${removed.length} charts`}.`, { label: 'Undo', run: () => store.replaceAll(removed) });
  }

  // ── files ──
  function exportPlots(): void {
    const plots = store.get();
    if (plots.length === 0) { say('There are no charts to export yet.'); return; }
    saveTextFile(writePlotsFile(plots), 'wafermap-plots.json', 'application/json', d.onSaveText);
  }

  async function chooseFile(): Promise<string | null> {
    if (d.pickPlotsFile) return d.pickPlotsFile();
    return new Promise(resolveText => {
      const input = doc.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        if (!f) { resolveText(null); return; }
        void f.text().then(resolveText, () => resolveText(null));
      });
      input.addEventListener('cancel', () => resolveText(null));
      input.click();
    });
  }

  async function importPlots(): Promise<void> {
    const text = await chooseFile();
    if (text === null) return;
    const read = readPlotsFile(text);
    if (read.error) { say(`Could not import: ${read.error}`); return; }
    const { plots, copies } = addPlots(store.get(), read.plots);
    store.replaceAll(plots);
    setView('plots');
    const lines = [...read.warnings, ...(copies.length ? [`Kept as copies, since a chart with the same id already existed: ${copies.join(', ')}`] : [])];
    say(`Imported ${read.plots.length} chart${read.plots.length === 1 ? '' : 's'}.`, undefined, lines);
  }

  return {
    card: root,
    destroy: () => {
      unsubscribe();
      if (noticeTimer !== undefined) clearTimeout(noticeTimer);
      closeGallery();
      for (const e of entries.values()) e.destroy();
      entries.clear();
      store.flush();
    },
  };
}
