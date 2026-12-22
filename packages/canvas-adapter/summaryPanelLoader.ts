/** Loads the Summary panel's contents the first time a panel is shown: about a third of the code a map page would load. */
type SummaryContent = typeof import('./summaryPanel.js');

let content: SummaryContent | null = null;
let loading: Promise<SummaryContent> | null = null;

/** The contents, or `null` until they have loaded. */
export const summaryContent = (): SummaryContent | null => content;

/** A load that fails is forgotten, so showing the panel again tries again. */
export function loadSummaryContent(): Promise<SummaryContent> {
  return loading ??= import('./summaryPanel.js').then(m => (content = m), (err: unknown) => { loading = null; throw err; });
}
