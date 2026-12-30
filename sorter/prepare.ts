// node --experimental-strip-types prepare.ts : the validation sets and the real training pictures as items with labels.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { prep } from './lib.ts';
import { maker, noisy, row } from './gen.ts';
const data = (p: string) => new URL(`./data/${p}`, import.meta.url);
const load = (p: string) => readFileSync(data(p), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const val = load('examples/validation.jsonl').map((x) => row(x));
/* The same pages with recognition noise, and fresh pages with held-out prose. */
const held = maker('held');
const extra = Array.from({ length: 800 }, (_, i) => { const x = held(`v${i}`); return row(i % 2 ? { ...x, lines: noisy(x.lines, x.id) } : x); });
writeFileSync(data('gen/val.jsonl'), [...val, ...extra].join('\n') + '\n');
/* pictures.jsonl was read before pictures.ts stopped labelling small-capital headings junk. */
const HEADING = /^\W*(?:(?:bonus|legendary|lair) )?(?:actions?|reactions?|traits?)\W*$/i;
const headed = (x: any) => ({ ...x, lines: x.lines.map((l: any) => (l.label === 'J' && HEADING.test(l.t) ? { ...l, label: 'H' } : l)) });
const named = (x: any) => row(x, x.truth.map((t: any) => t.name));
writeFileSync(data('gen/valpics.jsonl'), load('pictures.jsonl').filter((x) => x.split === 'validation').map(headed).map(named).join('\n') + '\n');
const drawn = ['pictures-train.jsonl', 'pictures-train2.jsonl'].filter((f) => existsSync(data(f))).flatMap(load);
if (drawn.length) writeFileSync(data('gen/pics.jsonl'), drawn.map(named).join('\n') + '\n');
