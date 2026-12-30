// node --experimental-strip-types parity.ts : the TypeScript forward pass gives the same label and name end as PyTorch, line for line.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { load, sort } from '../src/lib/sorter/net.ts';
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const model = load(new Uint8Array(readFileSync(new URL('../src/lib/sorter/model.bin', import.meta.url))).buffer);
const py = new Map(read('./data/py-preds.jsonl').map((p) => [p.id, p]));
let lines = 0, diff = 0, blocks = 0;
const want = [...read('./data/gen/val.jsonl'), ...read('./data/gen/valpics.jsonl')];
for (const x of want) {
  if (blocks === Number(process.argv[2] ?? 300)) break;
  const out = sort(model, x.items), p: any = py.get(x.id);
  assert.equal(out.length, p.y.length, x.id);
  out.forEach((o, i) => { lines++; if (o.y !== p.y[i] || o.end !== p.end[i]) diff++; });
  blocks++;
}
console.log(`parity: ${blocks} blocks, ${lines} lines, ${diff} differ`);
assert.ok(diff <= lines * 0.001);
