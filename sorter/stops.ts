// Where the sorter's reading differs from every character printed. node --experimental-strip-types stops.ts
import { readFileSync } from 'node:fs';
import { textOf } from './common.ts';
import { items, glue, entriesOf, LABELS } from './lib.ts';
import { read } from './score.ts';
import { load, sort } from './net.ts';
const model = load(new Uint8Array(readFileSync(new URL('./model.bin', import.meta.url))).buffer);
const L = (p: string) => readFileSync(new URL(`./data/${p}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const sq = (s: string) => s.replace(/[\s*_]/g, '').toLowerCase();
for (const f of ['exam-real.jsonl', 'exam-public.jsonl', 'pictures.jsonl', 'examples/test.jsonl']) {
  let blocks = 0, bad = 0, badRules = 0; const ex: string[] = [];
  for (const x of L(f)) {
    const text = textOf(x.lines), list = items(text), src = sq(list.map((i) => i.t).join('')); blocks++;
    const preds = sort(model, list);
    const off = (es: any[]) => es.flatMap((e) => e.text.split(/(?<=[.!?])\s+|\n/)).filter((s: string) => s.length > 12 && !src.includes(sq(s)));
    const a = off(entriesOf(glue(text, list, preds).result)); if (a.length) { bad++; if (ex.length < 5) ex.push(`${x.id}: ${a[0]!.slice(0, 110)}`); }
    if (off(read(text).entries).length) badRules++;
  }
  console.log(f, blocks, 'blocks; text not as printed: sorter', bad, 'rules', badRules); ex.forEach((e) => console.log('   ', e));
}
const x = L('exam-real.jsonl').find((x) => x.id === 'en-maure-005'); const li = items(textOf(x.lines)); const p = sort(model, li);
li.forEach((it, i) => { if (i > 14 && i < 30) console.log(LABELS[p[i]!.y], p[i]!.end, it.t.slice(0, 130)); });
