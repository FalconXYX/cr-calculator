// Compares when to use the sorter, with and without the name clamp. node --experimental-strip-types pick.ts <set>
import { readFileSync } from 'node:fs';
import { textOf } from './common.ts';
import { items, glue, entriesOf, needsHelp } from './lib2.ts';
import { read, score } from './score.ts';
import { load, sort } from './net.ts';
const model = load(new Uint8Array(readFileSync(new URL('./model.bin', import.meta.url))).buffer);
const f = process.argv[2]!, noisy = f === 'pictures.jsonl';
const list = readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const sq = (s: string) => s.replace(/[\s*_]/g, '').toLowerCase();
const R: any = {};
const add = (k: string, s: any, r: any) => { const t = (R[k] ??= { b: 0, e: 0, n: 0, fixed: 0, broken: 0 }); t.b += +s.whole; t.e += s.right; t.n += s.total; t.fixed += +(s.whole && !r.whole); t.broken += +(!s.whole && r.whole); };
const alt = [0, 0];
for (const x of list) {
  const text = textOf(x.lines), li = items(text), p = sort(model, li), src = sq(li.map((i) => i.t).join(''));
  const rules = score(x.truth, read(text).entries, noisy, x.optional); add('rules', rules, rules);
  for (const [i, c] of [false, true].entries()) {
    const g = glue(text, li, p, c), es = entriesOf(g.result), s = score(x.truth, es, noisy, x.optional);
    if (es.some((e) => e.text.split(/(?<=[.!?])\s+|\n/).some((q) => q.length > 12 && !src.includes(sq(q))))) alt[i]++;
    add(`sorter always${c ? ' + stop fix' : ''}`, s, rules);
    add(`only when rules look wrong${c ? ' + stop fix' : ''}`, needsHelp(g.raw) !== null ? s : rules, rules);
  }
}
console.log(`${f} ${list.length} blocks, text altered: ${alt[0]} -> ${alt[1]} with the fix`);
for (const [k, t] of Object.entries<any>(R)) console.log(`   ${k.padEnd(40)} blocks ${(100 * t.b / list.length).toFixed(1)}% entries ${(100 * t.e / t.n).toFixed(1)}% fixed ${t.fixed} broken ${t.broken}`);
