/* What the training scripts share with the app, and the labelling only they need. */
import { LABELS } from '../src/lib/sorter/glue.ts';
import type { Item } from '../src/lib/sorter/glue.ts';
import { normalize } from '../src/lib/parseStatBlock.ts';
export * from '../src/lib/sorter/glue.ts';
export { needsHelp } from '../src/lib/aiParse.ts';
export { parseStatBlock } from '../src/lib/parseStatBlock.ts';
export { normalize };

const dash = (s: string) => s.toLowerCase().replace(/[-–—]/g, '-');
/** Labelled lines (common.ts's shape) into items with y and, on a start line, where the name ends. */
export function prep(lines: { t: string; label: string; name?: string; cut?: number }[], names: string[] = []): Item[] {
  const out: Item[] = [];
  let blank = 1;
  for (const l of lines) {
    const t = normalize(l.t).trim();
    if (!t) { blank = 1; continue; }
    const it: Item = { t, blank, y: LABELS.indexOf(l.label as any) };
    blank = 0;
    /* cut: where the maker knows the name ends, counted on the line as written. */
    if (l.label.startsWith('S:') && l.cut) it.end = [...normalize(l.t.slice(0, l.cut)).trim()].length;
    else if (l.label.startsWith('S:')) {
      const tries = l.name ? [normalize(l.name).trim().replace(/\s*[.:–-]+$/, '')] : names.map((n) => normalize(n).trim());
      let end = -1;
      for (const n of tries) { const i = dash(t).indexOf(dash(n)); if (i >= 0 && i < 12) { end = i + n.length; break; } }
      if (end < 0 && l.name && dash(tries[0]!).startsWith(dash(t).slice(0, 8))) end = t.length;
      if (end < 0) { const m = /^[^.:]{2,80}(?=[.:])/.exec(t); end = m ? m[0].length : -1; }
      if (end >= 0) it.end = [...t.slice(0, end)].length;
    }
    out.push(it);
  }
  return out;
}
