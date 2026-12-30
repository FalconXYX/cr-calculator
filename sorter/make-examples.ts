// node --experimental-strip-types make-examples.ts  (seeded: the same files every run)
import { writeFileSync, mkdirSync } from 'node:fs';
import { openMonsters, layout, splitOf } from './common.ts';
const OUT = new URL('./data/examples/', import.meta.url); mkdirSync(OUT, { recursive: true });
const PER = { train: 30, validation: 8, test: 8 };
const files: Record<string, string[]> = { train: [], validation: [], test: [] };
for (const m of openMonsters()) {
  const s = splitOf(m.name);
  for (let i = 0; i < PER[s]; i++) files[s]!.push(JSON.stringify(layout(m, `${m.id}#${i}`)));
}
for (const [k, v] of Object.entries(files)) { writeFileSync(new URL(`${k}.jsonl`, OUT), v.join('\n') + '\n'); console.log(k, v.length, 'examples', new Set(v.map((l) => JSON.parse(l).monster)).size, 'monsters'); }
