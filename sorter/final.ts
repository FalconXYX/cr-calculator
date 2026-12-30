/* node --experimental-strip-types final.ts val   : pick the choice rule on validation (writes data/choice.json)
   node --experimental-strip-types final.ts final : every exam, once, with that rule (writes data/final.json) */
import { readFileSync, writeFileSync } from 'node:fs';
import { score, read, KINDS } from './score.ts';
import { textOf } from './common.ts';
import { items, glue, entriesOf, needsHelp } from './lib.ts';
import { load, sort } from './net.ts';

const data = (p: string) => new URL(`./data/${p}`, import.meta.url);
const rows = (p: string) => readFileSync(data(p), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const model = load(new Uint8Array(readFileSync(new URL('./model.bin', import.meta.url))).buffer);

/* The two layouts no training page ever had, made from the test pages. */
function unseen(x: any, style: 'numbered' | 'caps-dash') {
  let n = 0;
  const lines = x.lines.map((l: any) => {
    if (!l.name) return l;
    const bare = l.name.replace(/\*/g, '').replace(/[.:]+$/, ''), t = l.t.replace(/\*/g, '');
    if (!t.startsWith(l.name.replace(/\*/g, ''))) return l;
    const nm = style === 'numbered' ? `${++n}. ${bare}.` : `${bare.toUpperCase()} —`;
    return { ...l, t: nm + t.slice(l.name.replace(/\*/g, '').length) };
  });
  return { ...x, lines };
}

const flat = (l: { section: string; name: string; text: string }[]) => JSON.stringify(l.map((e) => [e.section, e.name.toLowerCase(), e.text.replace(/\s+/g, '')]));
function readBoth(x: any, noisy: boolean) {
  const text = textOf(x.lines);
  const t0 = performance.now();
  const list = items(text), preds = sort(model, list);
  const g = glue(text, list, preds);
  const ms = performance.now() - t0;
  const rules = read(text), mine = entriesOf(g.result);
  return {
    ms, help: needsHelp(g.raw) !== null, differ: flat(rules.entries) !== flat(mine), conf: Math.min(1, ...preds.map((p) => p.p)),
    rules: score(x.truth, rules.entries, noisy, x.optional), sorter: score(x.truth, mine, noisy, x.optional),
  };
}
type Read = ReturnType<typeof readBoth>;

/* Which reading to show. Every candidate starts from the rules. */
const CHOICES: Record<string, (r: Read) => boolean> = {
  'sorter for every block': () => true,
  'sorter when the rules look wrong': (r) => r.help,
};
for (const t of [0.3, 0.5, 0.7, 0.8, 0.9, 0.95, 0.99]) {
  CHOICES[`rules look wrong, or they disagree and the sorter's least sure line is over ${t}`] = (r) => r.help || (r.differ && r.conf > t);
  CHOICES[`sorter's least sure line is over ${t}`] = (r) => r.conf > t;
}

function tally(list: Read[], use: (r: Read) => boolean) {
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
const line = (n: string, t: ReturnType<typeof tally>) => console.log(`  ${n.padEnd(90)} blocks ${pc(t.right, t.blocks)} entries ${pc(t.entriesRight, t.entries)} fixed ${t.fixed} broken ${t.broken}`);

const pics = rows('pictures.jsonl');
const mode = process.argv[2];
if (mode === 'val') {
  const all = [...rows('examples/validation.jsonl').map((x) => readBoth(x, false)), ...pics.filter((x) => x.split === 'validation').map((x) => readBoth(x, true))];
  const text = all.slice(0, 472), pic = all.slice(472);
  console.log('rules today'); line('text', tally(text, () => false)); line('pictures', tally(pic, () => false));
  let best = '', top = -1e9;
  for (const [name, use] of Object.entries(CHOICES)) {
    const a = tally(text, use), b = tally(pic, use);
    console.log(name); line('text', a); line('pictures', b);
    const s = a.right + b.right - a.broken - b.broken;
    if (name !== 'sorter for every block' && s > top) { top = s; best = name; }
  }
  writeFileSync(data('choice.json'), JSON.stringify(best));
  console.log('chosen:', best);
} else if (mode === 'final') {
  const choice: string = JSON.parse(readFileSync(data('choice.json'), 'utf8'));
  const test = rows('examples/test.jsonl');
  const SETS: [string, any[], boolean][] = [
    ['test text', test, false], ['validation pictures', pics.filter((x) => x.split === 'validation'), true], ['test pictures', pics.filter((x) => x.split === 'test'), true], ['all pictures', pics, true],
    ['exam: real homebrew', rows('exam-real.jsonl'), false], ['exam: public homebrew', rows('exam-public.jsonl'), false],
    ['unseen layout: numbered', test.map((x) => unseen(x, 'numbered')), false], ['unseen layout: caps-dash', test.map((x) => unseen(x, 'caps-dash')), false],
  ];
  const out: any = { choice, sets: {} }, ms: number[] = [];
  for (const [name, list, noisy] of SETS) {
    const reads = list.map((x) => readBoth(x, noisy)); ms.push(...reads.map((r) => r.ms));
    const t = { rules: tally(reads, () => false), sorter: tally(reads, () => true), choice: tally(reads, CHOICES[choice]!) };
    out.sets[name] = t;
    console.log(name); line('rules today', t.rules); line('sorter', t.sorter); line('chosen rule', t.choice);
    console.log('   sorter errors', JSON.stringify(t.sorter.kinds));
  }
  ms.sort((a, b) => a - b);
  out.ms = { median: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)], max: ms[ms.length - 1] };
  console.log('choice', choice, 'ms', out.ms);
  writeFileSync(data('final.json'), JSON.stringify(out, null, 1));
}
