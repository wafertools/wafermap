/**
 * What the lot's Summary panel shows on the gallery's cards: a finding, a test or another row, one at a time. Outlines the
 * wafers it is about, selects its dies, switches the plot mode where it needs one, and puts the reader's view back after.
 */
import type { TestDef } from '../renderer/buildWaferMap.js';
import { getDieKey } from '../core/dies.js';
import { findingDiesByWafer } from '../stats/filterFindings.js';
import { LotModel } from '../stats/lotModel.js';
import type { StatsFinding } from '../stats/types.js';
import { findingBin, findingPlotMode, type CardController, type CardViewOptions } from './renderWaferMap.js';
import type { WaferMapDisplayItem } from './renderWaferGallery.js';
import { binRowFilter, savedView, type DieSelection } from './summaryPanelFrame.js';
import { CLR, MOTION, STACKED_MODES } from './toolbar.js';

/** The cards a finding is about, or `null` when it does not name any (in
 *  which case there is no honest subset to scope a withheld test to). */
export function findingWaferIndices(finding: StatsFinding): number[] | null {
  const h = finding.highlight as { kind?: string; waferIndices?: number[] };
  return h?.kind === 'wafer' && h.waferIndices?.length ? h.waferIndices : null;
}

/** What the highlight needs of the gallery. */
export interface CardHighlightHost {
  cards: () => { items: readonly (WaferMapDisplayItem | null)[]; ctrls: readonly (CardController | null)[]; els: readonly HTMLElement[] };
  shared: () => CardViewOptions;
  /** Change the shared options without telling the host: the panel is showing something, the reader has not chosen a view. */
  update: (change: Partial<CardViewOptions>) => void;
  /** The lot's test definitions, without the tests its wafers disagree about; undefined when none were given. */
  lotTestDefs: () => readonly TestDef[] | undefined;
  /** What is shown has changed: draw the panel again. */
  changed: () => void;
}

/** One thing at a time: a finding by its id, a test by its number, or any other row (a group, a wafer, a region) by its key.
 *  A bin's row is not among them: it is marked while the legend filter holds its bin. */
type Shown = { kind: 'finding'; id: string } | { kind: 'test'; id: number } | { kind: 'row'; id: string };
type IdOf<K extends Shown['kind']> = Extract<Shown, { kind: K }>['id'];

export type CardHighlight = ReturnType<typeof createCardHighlight>;

export function createCardHighlight(host: CardHighlightHost) {
  let shown: Shown | null = null;
  const is = <K extends Shown['kind']>(kind: K, id: IdOf<K>): boolean => shown?.kind === kind && shown.id === id;

  // The shared plot mode and test before a row first changed them, put back when that row is clicked again. Dropped when
  // the reader changes the view themselves.
  const view = savedView(
    () => ({ plotMode: host.shared().plotMode, activeTest: host.shared().activeTest }),
    () => shown !== null || host.shared().highlightBin !== undefined);
  function restoreView(): void {
    const before = view.take();
    if (before) host.update({ ...before });
  }

  function outlineCards(indices: number[]): void {
    const { els } = host.cards();
    const outlined = new Set(indices);
    let firstHighlighted: HTMLElement | undefined;
    // While some cards are outlined, the others are dimmed, so the outlined ones are what the eye finds.
    const some = outlined.size > 0;
    els.forEach((card, i) => {
      const active = outlined.has(i);
      card.style.outline       = active ? `3px solid ${CLR.findingHighlight}` : '';
      card.style.outlineOffset = active ? '-3px' : '';
      card.style.opacity       = some && !active ? '0.35' : '';
      card.style.transition    = `opacity ${MOTION.base}`;
      if (active && firstHighlighted === undefined) firstHighlighted = card;
    });
    firstHighlighted?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }

  /**
   * The one rule for the cards when the panel shows something: when it concerns some of the wafers, those cards are
   * outlined and the others dimmed; when it concerns every wafer (or none), no card is singled out. Every panel row, and
   * Insights' Show on map, comes through here, so a finding, a test, a bin, a region, a group and a wafer all behave alike.
   */
  function markWafers(indices: readonly number[]): void {
    const unique = [...new Set(indices)];
    if (unique.length > 0 && unique.length < host.cards().els.length) outlineCards(unique);
    else outlineCards([]);
  }

  // True while the gallery itself sets card selections for a lot finding, so
  // the cards' selection callbacks are not mistaken for the user's.
  let selecting = false;

  /** Clears every card's selection, but for the card the user has just selected on (`keep`). */
  function deselectDies(keep?: CardController | null): void {
    selecting = true;
    for (const ctrl of host.cards().ctrls) if (ctrl && ctrl !== keep) ctrl.clearSelection();
    selecting = false;
  }

  /** Cards a finding put into value mode on a test the lot disagrees about, so it can be
   *  taken back off it. See `showFinding`. */
  let findingScopedCards: number[] = [];

  /** Return any finding-scoped cards to whatever the gallery as a whole is
   *  showing. Reads `host.shared()` rather than a saved snapshot: the shared mode
   *  is what every other card is on, so this can never leave one card behind. */
  function restoreFindingScopedCards(): void {
    if (findingScopedCards.length === 0) return;
    for (const i of findingScopedCards) {
      host.cards().ctrls[i]?.setOptions({
        plotMode: host.shared().plotMode, activeTest: host.shared().activeTest,
      });
    }
    findingScopedCards = [];
  }

  /**
   * Plot `testNumber` on the cards: the whole gallery when the lot agrees about the test, otherwise only
   * `wafers` (the ones the caller has reason to think it means the same thing on). A finding about a test
   * and a row about a test both come here, so the two can never disagree about it.
   */
  function showTestOnCards(testNumber: number, wafers: number[] | null): void {
    // A finding comes from one wafer's own test definitions, so its test number means the same thing on the wafers it
    // names and not necessarily on others: two lots can use one number for different quantities. So the whole gallery
    // switches only when its wafers agree about the test; otherwise only the wafers named do. No definitions at all is
    // agreement: there is nothing to contradict.
    const reconciled = host.lotTestDefs();
    const agreed = reconciled === undefined || reconciled.some(d => d.testNumber === testNumber);
    if (agreed) {
      host.update({ plotMode: 'value', activeTest: testNumber, highlightBin: undefined });
    } else {
      host.update({ highlightBin: undefined });
      // With no wafers named, or in a stacked mode, whose cards are not wafers, there is no card the test can be shown
      // on truthfully, so the plot mode stays as it is.
      const stacked = STACKED_MODES.has(host.shared().plotMode ?? 'hardBin');
      const scopeTo = stacked ? null : wafers;
      if (scopeTo) {
        for (const i of scopeTo) {
          host.cards().ctrls[i]?.setOptions({ plotMode: 'value', activeTest: testNumber });
        }
        findingScopedCards = [...scopeTo];
      }
    }
  }

  /** Select these dies on the cards named, or on every card. */
  function selectDies(dieKeys: readonly string[], cardIndices?: number[]): void {
    const keySet = new Set(dieKeys);
    const { items, ctrls } = host.cards();
    const targets = cardIndices ?? ctrls.map((_, i) => i);
    for (const ci of targets) {
      const item = items[ci];
      const ctrl = ctrls[ci];
      if (!item || !ctrl) continue;
      const matched = item.dies.filter(d => keySet.has(getDieKey(d)));
      ctrl.setSelection(matched);
    }
  }

  /** Takes what is shown off the cards, leaving the legend filter as it is. */
  function release(keep?: CardController | null): void {
    shown = null;
    outlineCards([]);
    deselectDies(keep);
    restoreFindingScopedCards();
  }
  // True while the same wafers' cards are being built again, which changes nothing about what is shown.
  let holding = false;
  function clear(keep?: CardController | null): void {
    if (holding) return;
    release(keep);
    // Changing nothing would still redraw every card.
    if (host.shared().highlightBin !== undefined) host.update({ highlightBin: undefined });
  }

  /** A test: plot it, and ring the dies it fails on each card. Scoped, when the lot disagrees about the test, to the
   *  wafers that report failures on it. */
  function applyTest(testNumber: number): void {
    // Read again after the test is shown: leaving a stacked mode puts the wafers' own cards back.
    const failing = (ci: number): string[] | undefined => host.cards().items[ci]?.statsSummary?.stats.testFailures?.[testNumber]?.dieKeys;
    const failingWafers = (): number[] => host.cards().items.map((_, ci) => ci).filter(ci => failing(ci)?.length);
    const named = failingWafers();
    showTestOnCards(testNumber, named.length ? named : null);
    const wafers = failingWafers();
    markWafers(wafers);
    if (STACKED_MODES.has(host.shared().plotMode ?? 'hardBin')) return;
    for (const ci of wafers) selectDies(failing(ci)!, [ci]);
  }

  /** A row that is not a finding, a test or a bin: outline its wafers and ring its dies on each card. */
  function applyRow(sel: DieSelection): void {
    // A test that differs between groups: its values on the cards, the group's wafers outlined, no dies picked out.
    if (sel.test !== undefined) showTestOnCards(sel.test, sel.waferIndices ?? null);
    const byWafer = Object.entries(sel.dieKeysByWafer ?? {}).filter(([, keys]) => keys.length);
    markWafers(sel.waferIndices ?? byWafer.map(([ci]) => Number(ci)));
    if (STACKED_MODES.has(host.shared().plotMode ?? 'hardBin')) return;
    for (const [ci, keys] of byWafer) selectDies(keys, [Number(ci)]);
  }

  function applyFinding(finding: StatsFinding): void {
    // Switch to the mode that makes this finding's data visible, with the legend filtered to the finding's own bin (none
    // for a yield or test finding), so the legend never names a different bin from the finding.
    const { kind, index } = finding.variable;
    if (kind === 'test') {
      showTestOnCards(index ?? 0, findingWaferIndices(finding));
    } else {
      const { items } = host.cards();
      const hasHardBins = items.some(it => it?.dies?.some(d => d.hbin != null));
      const passBins = new LotModel(items).passBins;
      host.update({ plotMode: findingPlotMode(finding, host.shared().plotMode, hasHardBins), highlightBin: findingBin(finding, passBins, hasHardBins) });
    }
    // The finding's dies on each card (`findingDiesByWafer`, the rule a presentation's maps of an item follow): some
    // wafers outlined, each with its own dies; or the same dies on every card.
    const covered = findingDiesByWafer(finding, ci => host.cards().items[ci]?.statsSummary?.findings);
    if (covered.allWafers) {
      const dieKeys = covered.byWafer.get(-1);
      if (dieKeys?.length) selectDies(dieKeys);
      return;
    }
    markWafers([...covered.byWafer.keys()]);
    for (const [ci, dieKeys] of covered.byWafer) if (dieKeys.length) selectDies(dieKeys, [ci]);
  }

  /**
   * Build the same wafers' cards again (at another size) with everything on them as it was: each card's selected dies, its
   * outline or dimming, a test shown on some cards only, and the legend's bins. `rebuild` leaves the wafers and their order alone.
   */
  function keepThrough(rebuild: () => void): void {
    const { ctrls, els } = host.cards();
    const kept = els.map((el, i) => ({
      dies: ctrls[i]?.getSelectedDies() ?? [],
      style: { outline: el.style.outline, outlineOffset: el.style.outlineOffset, opacity: el.style.opacity },
    }));
    const scoped = findingScopedCards.map(i => ({ i, options: ctrls[i]?.getOptions() }));
    holding = true;
    try { rebuild(); } finally { holding = false; }
    const now = host.cards();
    for (const { i, options } of scoped) if (options) now.ctrls[i]?.setOptions({ plotMode: options.plotMode, activeTest: options.activeTest });
    kept.forEach(({ dies, style }, i) => {
      if (dies.length > 0) now.ctrls[i]?.setSelection(dies);
      if (now.els[i]) Object.assign(now.els[i].style, style);
    });
  }

  /** Show one thing in place of whatever is shown. */
  function show(next: Shown, apply: () => void): void {
    view.remember();
    clear();
    shown = next;
    apply();
  }
  /** A click on a row: show it, or, when it is the one shown, clear it and put the reader's view back. */
  function toggle(next: Shown, showIt: () => void): void {
    if (is(next.kind, next.id)) { clear(); restoreView(); } else showIt();
    host.changed();
  }

  const showFinding = (finding: StatsFinding): void => show({ kind: 'finding', id: finding.id }, () => applyFinding(finding));
  const showTest = (testNumber: number): void => show({ kind: 'test', id: testNumber }, () => applyTest(testNumber));
  const showRow = (sel: DieSelection): void => show({ kind: 'row', id: sel.key }, () => applyRow(sel));

  /** A bin's row: the lot legend's toggle, releasing whatever row selected dies. Taking the last bin out puts back the
   *  view the panel changed from. */
  function toggleBin(bin: NonNullable<DieSelection['bin']>, additive: boolean): void {
    const next = binRowFilter(bin, additive, { plotMode: host.shared().plotMode ?? 'hardBin', highlightBin: host.shared().highlightBin });
    if (next.highlightBin !== undefined) view.remember();
    if (shown) { release(); host.changed(); }
    host.update(next.highlightBin !== undefined ? next : { highlightBin: undefined });
    if (next.highlightBin === undefined) restoreView();
  }

  return {
    is, clear, keepThrough, showFinding, showTest, showRow,
    active: (): boolean => shown !== null,
    /** The finding, test or row shown, when what is shown is of that kind. */
    id: <K extends Shown['kind']>(kind: K): IdOf<K> | null => (shown?.kind === kind ? shown.id : null) as IdOf<K> | null,
    /** True while the cards' selections are being set here, so their callbacks are not mistaken for the reader's. */
    selecting: (): boolean => selecting,
    /** The reader has chosen a view: nothing saved is put back over it. */
    forgetView: (): void => view.forget(),
    toggleFinding: (finding: StatsFinding, row?: HTMLElement): void => {
      if (row && !is('finding', finding.id)) Object.assign(row.style, { background: CLR.bgActive, fontWeight: '600' });
      toggle({ kind: 'finding', id: finding.id }, () => showFinding(finding));
    },
    toggleTest: (testNumber: number): void => toggle({ kind: 'test', id: testNumber }, () => showTest(testNumber)),
    toggleRow: (sel: DieSelection): void => (sel.bin ? toggleBin(sel.bin, !!sel.additive) : toggle({ kind: 'row', id: sel.key }, () => showRow(sel))),
    /** A legend click is the reader's own view: what is shown no longer describes the cards. */
    releaseForLegend: (): void => {
      view.forget();
      if (!shown) return;
      clear();
      host.changed();
    },
  };
}
