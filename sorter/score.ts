/* Scores today's reader against an example's true entries. */
import type { Ent, Section } from './common.ts';
const { parseStatBlock, normalize } = await import('../src/lib/parseStatBlock.ts');
const { needsHelp } = await import('../src/lib/aiParse.ts');

const flat = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/[*_#\s]/g, '');
const key = (name: string) => name.toLowerCase().replace(/\([^)]*\)?/g, '').replace(/[^a-z]/g, '');

export function lev(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}
const sim = (a: string, b: string) => (a === b ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length, 1));
const sameName = (a: string, b: string) => sim(key(a), key(b)) >= 0.8;
/** Is `part` (the opening of a body) somewhere inside `whole`, allowing for misread letters? */
function inside(part: string, whole: string): boolean {
  const p = part.slice(0, 30);
  if (p.length < 8) return false;
  if (whole.includes(p)) return true;
  for (let i = 0; i + p.length <= whole.length + 3; i += 4) if (sim(p, whole.slice(i, i + p.length)) >= 0.8) return true;
  return false;
}

export interface Got { section: Section; name: string; text: string }
export function read(text: string): { entries: Got[]; flagged: string | null } {
  const res = parseStatBlock(text);
  const entries: Got[] = [];
  for (const sec of ['trait', 'action', 'legendary', 'lair'] as const) for (const e of res.block.entries[sec]) entries.push({ section: (sec === 'action' ? e.kind ?? 'action' : sec) as Section, name: e.name, text: e.text });
  return { entries, flagged: needsHelp(res) };
}

export const KINDS = ['merged entry', 'false split', 'missed name', 'wrong section', 'lost text', 'extra text'] as const;
export type Kind = typeof KINDS[number];
export interface Scored { right: number; total: number; whole: boolean; errors: { kind: Kind; name: string; detail: string }[] }

/** noisy: the words themselves may be misread, so a body is held to its two ends and its length. */
export function score(truth: Ent[], got: Got[], noisy = false, optional: string[] = []): Scored {
  const errors: Scored['errors'] = [];
  const used = new Set<number>();
  const pairs: (number | undefined)[] = truth.map((t) => {
    let best: number | undefined, top = 0;
    got.forEach((g, i) => {
      if (used.has(i) || !sameName(t.name, g.name)) return;
      const s = sim(flat(t.text).slice(0, 60), flat(g.text).slice(0, 60)) + 0.001;
      if (s > top) { top = s; best = i; }
    });
    if (best !== undefined) used.add(best);
    return best;
  });
  let right = 0;
  truth.forEach((t, i) => {
    const want = flat(normalize(t.text));
    const at = pairs[i];
    if (at === undefined) {
      const spare = got.findIndex((g, j) => !used.has(j) && sim(flat(g.text).slice(0, 40), want.slice(0, 40)) >= 0.7);
      if (spare >= 0) { used.add(spare); errors.push({ kind: 'missed name', name: t.name, detail: `read as "${got[spare]!.name}"` }); return; }
      const host = got.find((g) => inside(want, flat(`${g.name} ${g.text}`)));
      errors.push({ kind: host ? 'merged entry' : 'lost text', name: t.name, detail: host ? `inside "${host.name}"` : 'not in any entry' });
      return;
    }
    const g = got[at]!;
    const have = flat(g.text);
    const n = Math.min(10, want.length);
    const end = sim(want.slice(-n), have.slice(-n));
    const start = sim(want.slice(0, n), have.slice(0, n));
    const ok = noisy ? end >= 0.6 && start >= 0.6 && Math.abs(have.length - want.length) <= Math.max(5, want.length * 0.05) : have === want;
    let good = true;
    if (!ok) {
      good = false;
      /* Text another entry should have had is that entry's "merged"; here it is only extra. */
      errors.push({ kind: have.length > want.length ? 'extra text' : 'lost text', name: t.name, detail: `ends "…${g.text.slice(-60)}" want "…${t.text.slice(-60)}"` });
    }
    if (g.section !== t.section) { good = false; errors.push({ kind: 'wrong section', name: t.name, detail: `${g.section}, want ${t.section}` }); }
    if (good) right += 1;
  });
  got.forEach((g, i) => { if (!used.has(i) && !optional.some((o) => sameName(o, g.name))) errors.push({ kind: 'false split', name: g.name, detail: g.text.slice(0, 60) }); });
  return { right, total: truth.length, whole: errors.length === 0, errors };
}
