// node --experimental-strip-types baseline.ts [set] : today's reader on every held-out set; with a set name, prints its failures to read.
import { readFileSync, writeFileSync } from 'node:fs';
import { score, read, KINDS } from './score.ts';
import { textOf, rng } from './common.ts';
const here = (p: string) => new URL(`./data/${p}`, import.meta.url);
const load = (p: string) => readFileSync(here(p), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const pics = load('pictures.jsonl');
const SETS: [string, any[], boolean][] = [
  ['validation text', load('examples/validation.jsonl'), false], ['test text', load('examples/test.jsonl'), false],
  ['pictures', pics, true], ['exam: real homebrew', load('exam-real.jsonl'), false], ['exam: public homebrew', load('exam-public.jsonl'), false],
];
const show = process.argv[2];
const table: any[] = [];
for (const [name, list, noisy] of SETS) {
  const t = { name, blocks: list.length, whole: 0, entries: 0, right: 0, kinds: Object.fromEntries(KINDS.map((k) => [k, 0])), wrong: 0, caught: 0, falseFlag: 0, onlyExtra: 0, intro: 0, falseSplits: 0 };
  const bad: any[] = [];
  for (const x of list) {
    const got = read(textOf(x.lines));
    const s = score(x.truth, got.entries, noisy, x.optional);
    t.entries += s.total; t.right += s.right;
    for (const e of s.errors) { t.kinds[e.kind]!++; if (e.kind === 'false split' && /^Legendary Action Uses/.test(e.name)) t.intro++; }
    if (!s.whole && s.errors.every((e) => e.kind === 'extra text')) t.onlyExtra++;
    if (s.whole) { t.whole++; if (got.flagged) t.falseFlag++; } else { t.wrong++; if (got.flagged) t.caught++; bad.push({ x, s, flagged: got.flagged }); }
  }
  table.push(t);
  if (show === name) {
    const r = rng(name); for (let i = bad.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [bad[i], bad[j]] = [bad[j], bad[i]]; }
    for (const b of bad.slice(0, Number(process.argv[3] ?? 15))) {
      const f = b.x.flags ?? {};
      console.log(`--- ${b.x.id} ${f.width ?? ''}${f.two ? ' 2col' : ''} ${f.heading ?? ''}${f.dropped ? ' DROPPED' : ''}${f.blank ? ' blank' : ''}${f.ownLine ? ' ownline' : ''}${f.stop === '.' ? '' : ` stop'${f.stop}'`}${f.flavour ? ' flavour' : ''}${f.footer ? ' footer' : ''}${f.shuffled ? ' shuffled' : ''}`);
      for (const e of b.s.errors.slice(0, 3)) console.log(`   ${e.kind}: ${e.name} | ${e.detail.slice(0, 150)}`);
    }
  }
  /* Which page features the failures go with. */
  if (name === 'test text' || name === 'validation text') {
    const by: Record<string, [number, number]> = {};
    for (const x of list) {
      const f = x.flags; const whole = !bad.some((b) => b.x === x);
      for (const [k, v] of Object.entries({ 'all': true, 'no odd features': !(f.dropped || f.ownLine || f.stop !== '.' || f.flavour || f.footer || f.shuffled), 'action heading lost': f.dropped, 'name on its own line': f.ownLine, 'no full stop or a colon': f.stop !== '.' && !f.markdown, 'flavour paragraph': f.flavour, 'page footer': f.footer, 'unusual order': f.shuffled, 'two columns': f.two, 'no blank lines': !f.blank, 'blank lines': f.blank })) {
        if (!v) continue; const c = (by[k] ??= [0, 0]); c[0]++; if (whole) c[1]++;
      }
    }
    (t as any).by = by;
  }
}
writeFileSync(here('baseline.json'), JSON.stringify(table, null, 1));
if (!show) for (const t of table) {
  const pc = (a: number, b: number) => `${(100 * a / b).toFixed(1)}%`;
  console.log(`${t.name.padEnd(24)} blocks ${t.blocks} right ${pc(t.whole, t.blocks)} | entries ${t.entries} right ${pc(t.right, t.entries)} | ${Object.entries(t.kinds).map(([k, v]) => `${k} ${v}`).join(', ')} | wrong ${t.wrong} flagged ${t.caught} (${pc(t.caught, t.wrong)}) | right flagged ${t.falseFlag} of ${t.blocks - t.wrong} | only extra text ${t.onlyExtra} | legendary intro as entry ${t.intro}`);
  if (t.by) console.log('   ', Object.entries<any>(t.by).map(([k, [n, w]]) => `${k} ${pc(w, n)} of ${n}`).join('; '));
}
