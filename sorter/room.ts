// How much of today's error is a missing rule, misread letters, or neither. node --experimental-strip-types room.ts
import { readFileSync } from 'node:fs';
import { score, read } from './score.ts';
import { textOf } from './common.ts';
const load = (p: string) => readFileSync(new URL(`./data/${p}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const PAGE = /^\s*(?:page\s+)?\d{1,3}\s*$|^\s*chapter\s+\d+\s*\|.*$/i;
const strip = (t: string) => t.split('\n').filter((l, i) => i < 3 || !PAGE.test(l)).join('\n');
const odd = (f: any) => !!f && (f.dropped || f.ownLine || f.stop !== '.' || f.flavour || f.footer || f.shuffled);
const run = (name: string, list: any[], noisy: boolean, text: (x: any) => string, dropUses = false) => {
  let b = 0, r = 0, n = 0;
  for (const x of list) {
    let g = read(text(x)).entries;
    if (dropUses) g = g.filter((e) => !/^Legendary Action Uses/i.test(e.name));
    const s = score(x.truth, g, noisy, x.optional); if (s.whole) b++; r += s.right; n += s.total;
  }
  console.log(`${name.padEnd(44)} blocks ${b}/${list.length} ${(100 * b / list.length).toFixed(1)}%  entries ${(100 * r / n).toFixed(1)}%`);
};
const pics = load('pictures.jsonl');
const clean = new Map([...load('examples/validation.jsonl'), ...load('examples/test.jsonl')].map((x) => [x.id, x]));
console.log('pictures matched to clean text:', pics.filter((p) => clean.has(p.id)).length);
for (const [n, l, z] of [['test', load('examples/test.jsonl'), false], ['pictures', pics, true], ['real', load('exam-real.jsonl'), false], ['public', load('exam-public.jsonl'), false]] as [string, any[], boolean][]) {
  run(`${n}: today`, l, z, (x) => textOf(x.lines));
  run(`${n}: two simple rules`, l, z, (x) => strip(textOf(x.lines)), true);
  if (l[0].flags) { run(`${n}: ordinary layout only`, l.filter((x) => !odd(x.flags)), z, (x) => textOf(x.lines)); run(`${n}: ordinary, two simple rules`, l.filter((x) => !odd(x.flags)), z, (x) => strip(textOf(x.lines)), true); }
}
