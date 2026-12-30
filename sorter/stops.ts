// What the glue hands back to the rules for altered text, and what it drops. node --experimental-strip-types stops.ts
import { readFileSync } from 'node:fs';
import { textOf } from './common.ts';
import { items, glue, entriesOf, altered } from './lib.ts';
import { read } from './score.ts';
import { load, sort } from './net.ts';
const model = load(new Uint8Array(readFileSync(new URL('./model.bin', import.meta.url))).buffer);
const L = (p: string) => readFileSync(new URL(`./data/${p}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
for (const f of ['exam-real.jsonl', 'exam-public.jsonl', 'pictures.jsonl', 'examples/test.jsonl']) {
  let blocks = 0, back = 0, bad = 0, badRules = 0, dropping = 0; const ex: string[] = [];
  for (const x of L(f)) {
    const text = textOf(x.lines), list = items(text); blocks++;
    const g = glue(text, list, sort(model, list));
    if (g.altered.length) { back++; if (ex.length < 5) ex.push(`${x.id}: ${g.altered[0]!.slice(0, 110)}`); }
    if (altered(list, entriesOf(g.result)).length) bad++;
    if (altered(list, read(text).entries).length) badRules++;
    if (g.dropped.length) dropping++;
  }
  console.log(f, blocks, 'blocks; handed back', back, '| text not as printed: glue', bad, 'rules', badRules, '| blocks with dropped text', dropping); ex.forEach((e) => console.log('   ', e));
}
