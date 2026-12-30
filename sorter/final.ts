/* round-2.md's table, with the rule in src/lib/sorter/choice.ts.
   node --experimental-strip-types final.ts practice : validation and round one's exams (writes data/practice.json)
   node --experimental-strip-types final.ts final    : round two's exams and the two unseen layouts, once, at the end (writes data/final.json) */
import assert from 'node:assert';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { score, read, KINDS } from './score.ts';
import { textOf } from './common.ts';
import { items, glue, entriesOf, altered } from './lib.ts';
import { load, sort } from '../src/lib/sorter/net.ts';
import { sorterWins } from '../src/lib/sorter/choice.ts';
import { unseen, UNSEEN } from './unseen.ts';

const data = (p: string) => new URL(`./data/${p}`, import.meta.url);
const rows = (p: string) => readFileSync(data(p), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const bin = new URL('../src/lib/sorter/model.bin', import.meta.url);
const model = load(new Uint8Array(readFileSync(bin)).buffer);

function readBoth(x: any, noisy: boolean) {
  const text = textOf(x.lines), list = items(text), preds = sort(model, list), g = glue(text, list, preds);
  const rules = read(text).entries, mine = entriesOf(g.result), use = sorterWins(g, preds);
  return {
    use, back: g.altered.length > 0, changed: altered(list, use ? mine : rules).length > 0,
    rules: score(x.truth, rules, noisy, x.optional), sorter: score(x.truth, mine, noisy, x.optional),
  };
}

function tally(list: ReturnType<typeof readBoth>[], use: (r: ReturnType<typeof readBoth>) => boolean) {
  const t = { blocks: list.length, right: 0, entries: 0, entriesRight: 0, fixed: 0, broken: 0, kinds: Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<string, number> };
  for (const r of list) {
    const s = use(r) ? r.sorter : r.rules;
    t.right += +s.whole; t.entries += s.total; t.entriesRight += s.right;
    t.fixed += +(s.whole && !r.rules.whole); t.broken += +(!s.whole && r.rules.whole);
    for (const e of s.errors) t.kinds[e.kind]!++;
  }
  return t;
}
const pc = (a: number, b: number) => `${(100 * a / b).toFixed(1)}%`;
const line = (n: string, t: ReturnType<typeof tally>) => console.log(`  ${n.padEnd(14)} blocks ${pc(t.right, t.blocks)} of ${t.blocks}, entries ${pc(t.entriesRight, t.entries)}, fixed ${t.fixed}, broken ${t.broken}`);

const mode = process.argv[2];
assert.ok(mode === 'practice' || mode === 'final', 'practice or final');
let SETS: [string, any[], boolean][];
if (mode === 'practice') {
  const pics = rows('pictures.jsonl');
  SETS = [['real homebrew', rows('exam-real.jsonl'), false], ['pictures', pics, true], ['public homebrew', rows('exam-public.jsonl'), false],
    ['validation text', rows('examples/validation.jsonl'), false], ['validation pictures', pics.filter((x) => x.split === 'validation'), true], ['test text', rows('examples/test.jsonl'), false]];
} else {
  const test = rows('examples/test.jsonl');
  SETS = [['real homebrew', rows('exam-real-2.jsonl'), false], ['pictures', rows('exam-pictures-2.jsonl'), true], ['public homebrew', rows('exam-public-2.jsonl'), false],
    ...UNSEEN.map((u): [string, any[], boolean] => [`unseen layout: ${u}`, test.map((x) => unseen(x, u)), false])];
}
const out: any = { sets: {}, bytes: statSync(bin).size };
let changed = 0;
for (const [name, list, noisy] of SETS) {
  const reads = list.map((x) => readBoth(x, noisy));
  const t = { rules: tally(reads, () => false), sorter: tally(reads, () => true), choice: tally(reads, (r) => r.use), flagged: reads.filter((r) => r.use).length, changed: reads.filter((r) => r.changed).length, handedBack: reads.filter((r) => r.back).length };
  changed += t.changed;
  out.sets[name] = t;
  console.log(name); line('rules', t.rules); line('every block', t.sorter); line('chosen rule', t.choice);
  console.log(`   sorter shown on ${t.flagged}, blocks with altered text ${t.changed}, handed back to the rules ${t.handedBack}`);
}
out.changed = changed;
console.log(`blocks with altered text ${changed}, model ${(out.bytes / 1e6).toFixed(2)} MB; time a block: speed.ts`);
writeFileSync(data(`${mode}.json`), JSON.stringify(out, null, 1));
