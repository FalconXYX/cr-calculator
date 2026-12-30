// node --experimental-strip-types check.ts : the labels rebuild the truth, the scorer passes a perfect reading and fails broken ones.
import assert from 'node:assert';
import { openMonsters, layout } from './common.ts';
import { score } from './score.ts';
const squash = (s: string) => s.replace(/[\s*]/g, '');
let n = 0;
for (const m of openMonsters()) for (let i = 0; i < 3; i++) {
  const x = layout(m, `${m.id}#${i}`);
  const starts = x.lines.flatMap((l, k) => (l.label.startsWith('S:') ? [k] : []));
  assert.equal(starts.length, x.truth.length);
  starts.forEach((k, e) => {
    let text = x.lines[k]!.t;
    for (let j = k + 1; j < x.lines.length; j++) { const l = x.lines[j]!; if (l.label.startsWith('S:') || l.label === 'H') break; if (l.label === 'C') text += l.t; }
    assert.equal(squash(text), squash(x.lines[k]!.name + x.truth[e]!.text), x.id);
    assert.equal(x.lines[k]!.label, `S:${x.truth[e]!.section}`);
  });
  n++;
}
const truth = layout(openMonsters()[0]!, 'a').truth;
assert.ok(score(truth, truth).whole);
assert.equal(score(truth, truth.slice(1)).errors[0]!.kind, 'lost text');
assert.equal(score(truth, [{ ...truth[0]!, text: `${truth[0]!.text} ${truth[1]!.name}. ${truth[1]!.text}` }, ...truth.slice(2)]).errors.some((e) => e.kind === 'merged entry'), true);
assert.equal(score(truth, [...truth, { section: 'trait', name: 'Nope', text: 'zzzz' }]).errors[0]!.kind, 'false split');
console.log('ok', n, 'layouts');
