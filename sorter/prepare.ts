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
const named = (x: any) => row(x, x.truth.map((t: any) => t.name));
writeFileSync(data('gen/valpics.jsonl'), load('pictures.jsonl').filter((x) => x.split === 'validation').map(named).join('\n') + '\n');
if (existsSync(data('pictures-train.jsonl'))) writeFileSync(data('gen/pics.jsonl'), load('pictures-train.jsonl').map(named).join('\n') + '\n');
