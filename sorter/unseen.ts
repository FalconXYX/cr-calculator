/* The two layouts no training page has: "bracket" ([Name] body) and "pipe" (Name | body), made from labelled test pages.
   node --experimental-strip-types unseen.ts  checks them. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

export const UNSEEN = ['bracket', 'pipe'] as const;

export function unseen<X extends { lines: { t: string; name?: string }[] }>(x: X, style: typeof UNSEEN[number]): X {
  const lines = x.lines.map((l) => {
    if (!l.name) return l;
    const printed = l.name.replace(/\*/g, ''), t = l.t.replace(/\*/g, '');
    if (!t.startsWith(printed)) return l;
    const bare = printed.replace(/[.:]+$/, ''), rest = t.slice(printed.length).trim();
    const nm = style === 'bracket' ? `[${bare}]` : `${bare} |`;
    return { ...l, t: rest ? `${nm} ${rest}` : nm, name: bare };
  });
  return { ...x, lines };
}

if (import.meta.url === `file://${encodeURI(process.argv[1]!)}`) {
  const test = readFileSync(new URL('./data/examples/test.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const style of UNSEEN) {
    let starts = 0, changed = 0;
    for (const x of test) for (const l of unseen(x, style).lines as any[]) if (l.label.startsWith('S:')) { starts++; changed += +(style === 'bracket' ? l.t.startsWith(`[${l.name}]`) : l.t.startsWith(`${l.name} |`)); }
    assert.ok(changed > starts * 0.95, `${style}: ${changed} of ${starts}`);
    console.log(style, changed, 'of', starts, 'names rewritten');
  }
}
