// node --experimental-strip-types why.ts : what the sorter gets wrong on the 30 real homebrew blocks (read after the final run; nothing was changed from it).
import { readFileSync } from 'node:fs';
import { score, read } from './score.ts';
import { textOf } from './common.ts';
import { items, glue, entriesOf } from './lib.ts';
import { load, sort } from '../src/lib/sorter/net.ts';
const model = load(new Uint8Array(readFileSync(new URL('../src/lib/sorter/model.bin', import.meta.url))).buffer);
for (const x of readFileSync(new URL('./data/exam-real.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l))) {
  const text = textOf(x.lines), list = items(text);
  const s = score(x.truth, entriesOf(glue(text, list, sort(model, list)).result), false, x.optional);
  if (!s.whole) console.log(x.id, score(x.truth, read(text).entries, false, x.optional).whole ? 'BROKEN' : 'already wrong', s.errors.slice(0, 3).map((e) => `${e.kind}: ${e.name} | ${e.detail.slice(0, 90)}`));
}
