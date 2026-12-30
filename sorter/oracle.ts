// node --experimental-strip-types oracle.ts : perfect labels through the glue, so what is lost here is the glue's, not the model's.
import { readFileSync } from 'node:fs';
import { score } from './score.ts';
import { textOf } from './common.ts';
import { items, prep, glue, entriesOf } from './lib.ts';
const show = Number(process.argv[2] ?? 0);
const x = readFileSync(new URL('./data/examples/validation.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
let b = 0, r = 0, n = 0, bad = 0;
for (const e of x) {
  const text = textOf(e.lines), want = prep(e.lines), got = items(text);
  if (want.length !== got.length) { bad++; continue; }
  const s = score(e.truth, entriesOf(glue(text, got, want.map((w) => ({ y: w.y!, end: w.end ?? 0 }))).result));
  b += +s.whole; r += s.right; n += s.total;
  if (!s.whole && bad++ < show) console.log(e.id, s.errors.slice(0, 2));
}
console.log('glue with perfect labels: blocks', (100 * b / x.length).toFixed(1), 'entries', (100 * r / n).toFixed(1));
