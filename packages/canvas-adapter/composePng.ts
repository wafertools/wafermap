// A canvas saved with what names it: the title, what it shows and the key to its colours. Chart cards and the gallery
// image both save through this. Kept free of the chart modules, so a gallery's Save image does not load them.

/** What a saved chart carries besides its canvas: the legend and the statement of what it shows are DOM, not canvas. */
export interface PngDecor {
  /** Which test, wafer, group or sort the card's controls are set to ("Test: vth_n_mV · 1001"): a chart saved without them is unlabelled. */
  controls?: readonly string[];
  /** The population and what was combined or left out, under the title: a line, or several. */
  caption?: string | readonly string[];
  /** The colour key of a chart coloured by category. */
  legend?: ReadonlyArray<{ label: string; color: string }>;
  /** The colour key of a chart coloured on a gradient. */
  colorbar?: { label: string; lo: string; hi: string; mid?: string; /** Captions under the strip, at their place along it (0 to 1). */ ticks?: ReadonlyArray<{ at: number; text: string }>; color: (t: number) => string };
}

export interface PngHeader {
  /** The card the chart lives in: its colours are the saved image's, so a dark theme saves a legible dark image. */
  card: HTMLElement;
  title: string;
  decor?: PngDecor;
}

/** The first background colour that is not transparent, up the tree from `el`; white when there is none. */
function opaqueBackground(el: HTMLElement): string {
  const win = el.ownerDocument.defaultView;
  for (let node: HTMLElement | null = el; node && win; node = node.parentElement) {
    const bg = win.getComputedStyle(node).backgroundColor;
    if (bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return '#ffffff';
}

/**
 * The canvas as it is saved: under a header that names the chart, states what it shows, and carries the legend.
 * A bare canvas saved with none of these is a picture of unlabelled marks: the title, the population ("6 wafers · 3,966
 * dies"), and the key to the colours live in the card around the canvas, not in it.
 */
export function composeChartPng(canvas: HTMLCanvasElement, header?: PngHeader): HTMLCanvasElement {
  const doc = canvas.ownerDocument;
  const flat = doc.createElement('canvas');
  // Pixels per CSS pixel: from the canvas on screen, or, for a copy made for the picture (not on screen), as it says.
  const s = Math.max(1, Number(canvas.dataset.wmapPixelRatio) || canvas.width / (canvas.clientWidth || canvas.width));
  const width = canvas.width;
  const probe = doc.createElement('canvas').getContext('2d');
  const pad = 12 * s;
  const font = (px: number, weight = '400') => `${weight} ${px * s}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const measure = (text: string, f: string): number => { if (!probe) return text.length * 7 * s; probe.font = f; return probe.measureText(text).width; };

  // Lay the header out first (its height sets the canvas size), then draw it.
  type Op = { kind: 'text'; text: string; x: number; y: number; font: string; alpha: number }
    | { kind: 'dot'; x: number; y: number; r: number; color: string }
    | { kind: 'strip'; x: number; y: number; w: number; h: number; color: (t: number) => string };
  const ops: Op[] = [];
  let y = 0;
  if (header) {
    y = pad;
    ops.push({ kind: 'text', text: header.title, x: pad, y: y + 14 * s, font: font(16, '600'), alpha: 1 });
    y += 24 * s;
    const decor = header.decor;
    const lines: Array<{ text: string; alpha: number }> = [];
    if (decor?.controls?.length) lines.push({ text: decor.controls.join(' · '), alpha: 1 });
    for (const c of decor?.caption === undefined ? [] : typeof decor.caption === 'string' ? [decor.caption] : decor.caption) lines.push({ text: c, alpha: 0.75 });
    const f = font(12);
    for (const { text, alpha } of lines) {
      let line = '';
      for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && measure(next, f) > width - 2 * pad) { ops.push({ kind: 'text', text: line, x: pad, y: y + 11 * s, font: f, alpha }); y += 17 * s; line = word; }
        else line = next;
      }
      if (line) { ops.push({ kind: 'text', text: line, x: pad, y: y + 11 * s, font: f, alpha }); y += 17 * s; }
    }
    if (decor?.legend?.length) {
      y += 4 * s;
      const f = font(12);
      let x = pad;
      for (const item of decor.legend) {
        const w = 14 * s + measure(item.label, f) + 14 * s;
        if (x > pad && x + w > width - pad) { x = pad; y += 18 * s; }
        ops.push({ kind: 'dot', x: x + 5 * s, y: y + 7 * s, r: 5 * s, color: item.color });
        ops.push({ kind: 'text', text: item.label, x: x + 14 * s, y: y + 11 * s, font: f, alpha: 1 });
        x += w;
      }
      y += 20 * s;
    }
    if (decor?.colorbar) {
      y += 4 * s;
      const f = font(12), cb = decor.colorbar;
      let x = pad;
      ops.push({ kind: 'text', text: cb.label, x, y: y + 10 * s, font: f, alpha: 1 });
      x += measure(cb.label, f) + 10 * s;
      ops.push({ kind: 'text', text: cb.lo, x, y: y + 10 * s, font: f, alpha: 0.75 });
      x += measure(cb.lo, f) + 6 * s;
      ops.push({ kind: 'strip', x, y: y + 1 * s, w: 200 * s, h: 10 * s, color: cb.color });
      // The centre caption sits under the strip; the high label stays beside the strip's end.
      if (cb.mid) ops.push({ kind: 'text', text: cb.mid, x: x + 100 * s - measure(cb.mid, f) / 2, y: y + 22 * s, font: f, alpha: 0.75 });
      if (cb.ticks) for (const tk of cb.ticks) ops.push({ kind: 'text', text: tk.text, x: x + tk.at * 200 * s - measure(tk.text, f) / 2, y: y + 22 * s, font: f, alpha: 0.75 });
      x += 206 * s;
      ops.push({ kind: 'text', text: cb.hi, x, y: y + 10 * s, font: f, alpha: 0.75 });
      y += (cb.mid || cb.ticks ? 32 : 20) * s;
    }
    y += 6 * s;
  }

  flat.width = width;
  flat.height = Math.ceil(canvas.height + y);
  const ctx = flat.getContext('2d')!;
  ctx.fillStyle = header ? opaqueBackground(header.card) : '#ffffff';
  ctx.fillRect(0, 0, flat.width, flat.height);
  if (header) {
    const win = doc.defaultView;
    const ink = win ? win.getComputedStyle(header.card).color || '#222222' : '#222222';
    ctx.textBaseline = 'alphabetic';
    for (const op of ops) {
      if (op.kind === 'text') { ctx.font = op.font; ctx.fillStyle = ink; ctx.globalAlpha = op.alpha; ctx.fillText(op.text, op.x, op.y); ctx.globalAlpha = 1; }
      else if (op.kind === 'dot') { ctx.fillStyle = op.color; ctx.beginPath(); ctx.arc(op.x, op.y, op.r, 0, Math.PI * 2); ctx.fill(); }
      else { for (let i = 0; i < op.w; i++) { ctx.fillStyle = op.color(i / Math.max(1, op.w - 1)); ctx.fillRect(op.x + i, op.y, 1, op.h); } }
    }
  }
  ctx.drawImage(canvas, 0, y);
  return flat;
}
