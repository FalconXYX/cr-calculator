// Compares rules for when to use the sorter, on the practice sets. node --experimental-strip-types pick.ts [model file]
import { readFileSync } from 'node:fs';
import { textOf } from './common.ts';
import { items, glue, entriesOf, needsHelp } from './lib.ts';
import { score, read } from './score.ts';
import { load, sort } from '../src/lib/sorter/net.ts';
import { sorterWins } from '../src/lib/sorter/choice.ts';
const model = load(new Uint8Array(readFileSync(new URL(process.argv[2] ?? '../src/lib/sorter/model.bin', import.meta.url))).buffer);
const L = (f: string) => readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const key = (e: { name: string }) => e.name.toLowerCase().replace(/[^a-z]/g, '');

const SETS = [['validation text', 'examples/validation.jsonl'], ['test text', 'examples/test.jsonl'], ['pictures', 'pictures.jsonl'], ['real', 'exam-real.jsonl'], ['public', 'exam-public.jsonl']];
const sets = SETS.map(([name, f]) => ({ name: name!, list: L(f!).map((x) => {
  const noisy = f === 'pictures.jsonl', text = textOf(x.lines), li = items(text), preds = sort(model, li), g = glue(text, li, preds);
  const mine = entriesOf(g.result), theirs = read(text).entries;
  const extra = mine.filter((e) => !theirs.some((t) => key(t) === key(e))).length, missing = theirs.filter((e) => !mine.some((t) => key(t) === key(e))).length;
  return { g, preds, help: needsHelp(g.raw) !== null, extra, missing, moved: mine.filter((e) => theirs.some((t) => key(t) === key(e) && t.section !== e.section)).length, shrunk: theirs.some((t) => { const m = mine.find((e) => key(e) === key(t)); return !!m && m.text.length < 0.6 * t.text.length; }), conf: Math.min(1, ...preds.map((p) => p.p)), start: Math.min(1, ...preds.filter((p) => p.y < 6).map((p) => p.p)), rules: score(x.truth, theirs, noisy, x.optional), sorter: score(x.truth, mine, noisy, x.optional) };
}) }));
type R = (typeof sets)[number]['list'][number];
/* Right with today's rule (needsHelp) and wrong with this one. */
const undone = (r: R, use: boolean) => (r.help ? r.sorter : r.rules).whole && !(use ? r.sorter : r.rules).whole;

const CANDIDATES: Record<string, (r: R) => boolean> = { 'rules only': () => false, 'every block': () => true, 'needsHelp': (r) => r.help, 'choice.ts': (r) => sorterWins(r.g, r.preds) };
for (const t of [0, 0.5, 0.8, 0.9, 0.95, 0.99, 0.999]) {
  CANDIDATES[`help, or keeps every rules name and adds one, conf>${t}`] = (r) => r.help || (r.extra > 0 && !r.missing && r.conf > t);
  CANDIDATES[`help, or adds a name and drops none, start conf>${t}`] = (r) => r.help || (r.extra > 0 && !r.missing && r.start > t);
  CANDIDATES[`help, or drops no rules name, conf>${t}`] = (r) => r.help || (!r.missing && r.conf > t);
  CANDIDATES[`help, or drops no more names than it adds, conf>${t}`] = (r) => r.help || (r.extra >= r.missing && r.conf > t);
  CANDIDATES[`help, or drops no rules name, moves none, conf>${t}`] = (r) => r.help || (!r.missing && !r.moved && r.conf > t);
  CANDIDATES[`help, or drops no more than adds, moves none, conf>${t}`] = (r) => r.help || (r.extra >= r.missing && !r.moved && r.conf > t);
  CANDIDATES[`help, or drops no more than adds, moves none, no body shrunk, conf>${t}`] = (r) => r.help || (r.extra >= r.missing && !r.moved && (r.extra > 0 || !r.shrunk) && r.conf > t);
  CANDIDATES[`help, or names differ, start conf>${t}`] = (r) => r.help || (r.extra + r.missing > 0 && r.start > t);
  CANDIDATES[`help, or names differ, conf>${t}`] = (r) => r.help || (r.extra + r.missing > 0 && r.conf > t);
  CANDIDATES[`help, or adds more names than it drops, conf>${t}`] = (r) => r.help || (r.extra > r.missing && r.conf > t);
}
console.log('entries right % (blocks broken/fixed against the rules/right under needsHelp and now wrong)');
console.log(''.padEnd(60) + sets.map((s) => s.name.padEnd(22)).join(''));
for (const [name, use] of Object.entries(CANDIDATES)) console.log(name.padEnd(60) + sets.map((s) => {
  let e = 0, n = 0, broken = 0, fixed = 0, lost = 0;
  for (const r of s.list) { const u = use(r), c = u ? r.sorter : r.rules; lost += +undone(r, u); e += c.right; n += c.total; broken += +(!c.whole && r.rules.whole); fixed += +(c.whole && !r.rules.whole); }
  return `${(100 * e / n).toFixed(1)} (${broken}/${fixed}/${lost})`.padEnd(22);
}).join(''));
