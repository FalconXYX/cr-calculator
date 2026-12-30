/* Draws 40 validation and test monsters as pages, reads them with the app's own readImage and carries the line labels across.
   Needs: npx vite --config vite.config.mjs (from this folder's vite.config.mjs).
   EXAM2=1 draws round two's picture exam into data/exam-pictures-2.jsonl, same parts and merge.
   node --experimental-strip-types pictures.ts <part 0-3> ; then node --experimental-strip-types pictures.ts merge */
import { writeFileSync, readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { openMonsters, layout, splitOf, flagsFor, rng, textOf, wrap } from './common.ts';
import type { Example, Line } from './common.ts';
import { maker } from './gen.ts';
const { chromium } = await import((process.env.PLAYWRIGHT ?? 'playwright') as string);
const here = (p: string) => new URL(p, import.meta.url);
/* TRAIN=1: 300 pictures of training-monster pages from gen.ts, to learn recognition's habits from. */
const TRAIN = !!process.env.TRAIN;
/* EXAM2=1: round two's 60, 30 held-out monsters the first 120 never drew and the 30 real blocks of exam-real-2.jsonl. */
const EXAM2 = !!process.env.EXAM2;
/* Round one's 300 training pictures stay in pictures-train; round two draws 300 more. */
const NAME = EXAM2 ? 'exam-pictures-2' : TRAIN ? 'pictures-train2' : 'pictures';
const DIR = here(`./data/${NAME}/`); mkdirSync(DIR, { recursive: true });
const PARTS = 4;

/** For each OCR line, which drawn line it came from: a letter-by-letter alignment of the two texts. */
export function align(drawn: Line[], read: string): { lines: Line[]; pairs: [string, string][] } {
  const a = textOf(drawn), b = read;
  /* Small capitals are read as capitals, so letters are matched whatever their case. */
  const low = a.toLowerCase(), lowRead = b.toLowerCase();
  const n = a.length, m = b.length, W = m + 1;
  const cost = new Int32Array((n + 1) * W), step = new Uint8Array((n + 1) * W);
  for (let j = 1; j <= m; j++) { cost[j] = j; step[j] = 2; }
  for (let i = 1; i <= n; i++) {
    cost[i * W] = i; step[i * W] = 1;
    for (let j = 1; j <= m; j++) {
      let best = cost[(i - 1) * W + j - 1]! + (low[i - 1] === lowRead[j - 1] ? 0 : 1), how = 0;
      const del = cost[(i - 1) * W + j]! + 1, ins = cost[i * W + j - 1]! + 1;
      if (del < best) { best = del; how = 1; }
      if (ins < best) { best = ins; how = 2; }
      cost[i * W + j] = best; step[i * W + j] = how;
    }
  }
  const pairs: [string, string][] = [];
  for (let i = n, j = m; i || j;) {
    const how = step[i * W + j]!;
    if (how === 0) pairs.push([a[--i]!, b[--j]!]);
    else if (how === 1) pairs.push([a[--i]!, '']);
    else pairs.push(['', b[--j]!]);
  }
  pairs.reverse();
  const of: number[] = []; drawn.forEach((l, k) => { for (let c = 0; c <= l.t.length; c++) of.push(k); });
  const out = b.split('\n').map((t) => ({ t, from: new Map<number, number>() }));
  let i = 0, line = 0, col = 0;
  const begins: number[] = []; drawn.reduce((at, l, k) => { begins[k] = at; return at + l.t.length + 1; }, 0);
  /* Where each drawn name ends, on the line it was read into. */
  const cuts = out.map(() => new Map<number, number>());
  for (const [x, y] of pairs) {
    const k = x ? of[i]! : -1;
    if (x && y && y !== '\n' && i - begins[k]! < (drawn[k]!.cut ?? 0)) cuts[line]!.set(k, col + 1);
    if (x && y && x !== '\n' && y !== '\n' && (x === y || x !== ' ')) out[line]!.from.set(of[i]!, (out[line]!.from.get(of[i]!) ?? 0) + (x.toLowerCase() === y.toLowerCase() ? 1 : 0.2));
    if (x) i++;
    if (y === '\n') { line++; col = 0; } else if (y) col++;
  }
  const lines = out.map(({ t, from }, n): Line => {
    const real = [...from].filter(([k, c]) => c >= Math.min(3, drawn[k]!.t.length * 0.5)).sort((p, q) => p[0] - q[0]);
    if (!t.trim()) return { t, label: 'J' };
    if (!real.length) return { t, label: 'J' };
    const start = real.find(([k]) => drawn[k]!.label.startsWith('S:'));
    const main = start ?? [...real].sort((p, q) => q[1] - p[1])[0]!;
    const cut = start && cuts[n]!.get(start[0]);
    return { t, label: drawn[main[0]]!.label, ...(cut ? { cut } : {}) };
  });
  return { lines, pairs };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONTS = ['Georgia', 'Palatino', 'Times New Roman', 'Helvetica', 'Gill Sans', 'Baskerville', 'Verdana', 'Charter'];
function page(x: Example, seed: string) {
  const r = rng(`look:${seed}`);
  const font = FONTS[Math.floor(r() * FONTS.length)]!;
  const size = 14 + Math.floor(r() * 3), parchment = r() < 0.35;
  const look = { font, size, parchment, dpr: r() < 0.5 ? 1 : 2, jpeg: r() < 0.5 ? 60 + Math.floor(r() * 30) : 0, leading: 1.2 + Math.floor(r() * 6) / 20 };
  const row = (l: Line) => {
    if (!l.t) return '<div class="gap"></div>';
    if (l.cut) return `<div><b><i>${esc(l.t.slice(0, l.cut))}</i></b>${esc(l.t.slice(l.cut))}</div>`;
    if (l.name && l.t.startsWith(l.name)) return `<div><b><i>${esc(l.name)}</i></b>${esc(l.t.slice(l.name.length))}</div>`;
    if (l.style === 'label') { const m = /^(Damage \w+|Condition Immunities|Saving Throws|Armor Class|Hit Points|Proficiency Bonus|\S+)(.*)$/.exec(l.t)!; return `<div><b>${esc(m[1]!)}</b>${esc(m[2]!)}</div>`; }
    return `<div class="${l.style ?? ''}">${esc(l.t)}</div>`;
  };
  let cols = [x.lines];
  if (x.flags.two) { let at = Math.ceil(x.lines.length / 2); cols = [x.lines.slice(0, at), x.lines.slice(at)]; }
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:${parchment ? '#f3e9d2' : '#fff'};color:#1a1410;font:${size}px/${look.leading} '${font}'}
    #p{display:inline-flex;gap:36px;padding:24px;align-items:flex-start}div div{white-space:pre}.gap{height:.6em}
    .title{font-size:1.7em;font-weight:bold;color:#58180d}.meta{font-style:italic}.heading{font-size:1.3em;color:#58180d;border-bottom:1px solid #9c2b1b;margin:.3em 0;font-variant:small-caps}.junk{font-style:italic}</style>
    <div id="p">${cols.map((c) => `<div>${c.map(row).join('')}</div>`).join('')}</div>`;
  return { html, look };
}

/* A marked real block as page lines: cut where the block ends, long lines wrapped to the page's column. */
function realPage(x: any) {
  const r = rng(`real-page:${x.id}`);
  const two = x.end > 55 || r() < 0.3;
  const width = two ? 38 + Math.floor(r() * 18) : 55 + Math.floor(r() * 35);
  const src: string[] = x.lines.slice(0, x.end - 1).map((l: any) => l.t.trimEnd());
  const lines: Line[] = [];
  let k = 0;
  src.forEach((t, i) => {
    /* truth is in page order, and an entry's first line starts with its name. */
    const e = x.truth[k];
    const bare = t.trim();
    const start = !!e && bare.startsWith(e.name) && /^($|[.:\s])/.test(bare.slice(e.name.length));
    const head = /^((bonus |legendary )?(actions|reactions)|lair actions)$/i.test(bare);
    const label = !bare ? 'J' : head ? 'H' : start ? `S:${e.section}` : k ? 'C' : 'F';
    if (start) k++;
    if (!bare) { if (lines.length && lines[lines.length - 1]!.t) lines.push({ t: '', label }); return; }
    (t.length > width ? wrap(t, width) : [t]).forEach((w, j) => lines.push({ t: w, label: start && j ? 'C' : label, ...(start && !j ? { name: e.name } : {}), ...(head ? { style: 'heading' as const } : i === 0 ? { style: 'title' as const } : {}) }));
  });
  if (k !== x.truth.length) throw new Error(`${x.id}: placed ${k} of ${x.truth.length} entries`);
  return { id: `${x.id}#page`, monster: x.monster, flags: { two, width }, lines, truth: x.truth, optional: x.optional } as unknown as Example;
}

function chosen(): Example[] {
  if (TRAIN) { const make = maker('train'); return Array.from({ length: 300 }, (_, i) => make(`pic2-${i}`, { picture: true }) as unknown as Example); }
  const mons = openMonsters().filter((m) => splitOf(m.name) !== 'train');
  const r = rng('pictures'); for (let i = mons.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [mons[i], mons[j]] = [mons[j]!, mons[i]!]; }
  const draw = (m: (typeof mons)[number], seed: string) => {
    const f = flagsFor(rng(seed));
    return layout(m, seed, { width: f.two ? f.width : f.width > 90 ? 60 + (f.width % 30) : f.width, ...(f.heading === 'markdown' ? { heading: 'upper' } : {}) });
  };
  if (EXAM2) {
    const rest = mons.slice(40), r2 = rng('pictures-exam2');
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [rest[i], rest[j]] = [rest[j]!, rest[i]!]; }
    const real = readFileSync(here('./data/exam-real-2.jsonl'), 'utf8').trim().split('\n').map((l) => realPage(JSON.parse(l)));
    /* Turn and turn about, so each part gets both kinds. */
    return rest.slice(0, 30).flatMap((m, i) => [draw(m, `${m.id}#exam2`), real[i]!]);
  }
  return mons.slice(0, 40).flatMap((m) => [0, 1, 2].map((i) => draw(m, `${m.id}#pic${i}`)));
}

if (process.argv[2] === 'merge') {
  const parts = readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).map((f) => `./data/${NAME}/${f}`);
  const all = (parts.length ? parts : [`./data/${NAME}.jsonl`]).flatMap((p) => readFileSync(here(p), 'utf8').trim().split('\n'));
  writeFileSync(here(`./data/${NAME}.jsonl`), all.join('\n') + '\n');
  const sub = new Map<string, number>(), lost = new Map<string, number>(), added = new Map<string, number>(), seen = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const lines = { drawn: 0, read: 0, merged: 0, split: 0, blankAdded: 0 };
  for (const s of all) {
    const x = JSON.parse(s);
    const { pairs } = align(x.drawn, textOf(x.lines));
    for (const [a, b] of pairs) {
      if (a) bump(seen, a);
      if (a && b) { if (a.toLowerCase() !== b.toLowerCase()) bump(sub, `${a}\u0000${b}`); } else if (a) bump(lost, a); else bump(added, b);
    }
    for (const [a, b] of pairs) { if (a === '\n' && b !== '\n') lines.merged++; if (b === '\n' && a === ' ') lines.split++; if (b === '\n' && !a) lines.blankAdded++; }
    lines.drawn += x.drawn.filter((l: Line) => l.t).length; lines.read += x.lines.filter((l: Line) => l.t).length;
  }
  const top = (m: Map<string, number>) => Object.fromEntries([...m].filter(([, c]) => c > 1).sort((p, q) => q[1] - p[1]));
  if (!TRAIN && !EXAM2) writeFileSync(here('./data/noise.json'), JSON.stringify({ pictures: all.length, lines, seen: top(seen), substituted: [...sub].filter(([, c]) => c > 1).sort((p, q) => q[1] - p[1]).map(([k, c]) => [...k.split('\u0000'), c]), dropped: top(lost), inserted: top(added) }, null, 1));
  console.log(all.length, 'pictures', lines);
} else {
  const part = Number(process.argv[2]);
  const todo = chosen().filter((_, i) => i % PARTS === part);
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext();
  await context.route(/workers\.dev/, (r: any) => r.abort());
  const BASE = 'http://127.0.0.1:5399';
  await context.route(`${BASE}/__h/**`, (r: any) => r.fulfill(r.request().url().endsWith('.js')
    ? { contentType: 'text/javascript', body: `const O = await import('/src/lib/ocr.ts'); window.read = async (b64, mime) => { const bin = atob(b64); const a = Uint8Array.from(bin, (c) => c.charCodeAt(0)); return O.readImage(new Blob([a], { type: mime }), () => {}); }; window.READY = true;` }
    : { contentType: 'text/html', body: '<!doctype html><script type="module" src="/__h/h.js"></script>' }));
  const reader = await context.newPage(); await reader.goto(`${BASE}/__h/page.html`); await reader.waitForFunction(() => (window as any).READY, null, { timeout: 60000 });
  const done: string[] = [];
  const shots: Record<number, any> = {};
  for (const x of todo) {
    const { html, look } = page(x, x.id);
    shots[look.dpr] ??= await browser.newPage({ deviceScaleFactor: look.dpr, viewport: { width: 1600, height: 900 } });
    await shots[look.dpr].setContent(html);
    const buf = await shots[look.dpr].locator('#p').screenshot(look.jpeg ? { type: 'jpeg', quality: look.jpeg } : { type: 'png' });
    const name = `${x.id.replace('#', '-')}.${look.jpeg ? 'jpg' : 'png'}`; writeFileSync(here(`./data/${NAME}/${name}`), buf);
    const text: string = await reader.evaluate(([b, m]: string[]) => (window as any).read(b, m), [buf.toString('base64'), look.jpeg ? 'image/jpeg' : 'image/png']);
    done.push(JSON.stringify({ ...x, split: EXAM2 ? 'exam' : TRAIN ? 'train' : splitOf(x.monster), look, image: name, drawn: x.lines, lines: align(x.lines, text).lines }));
  }
  writeFileSync(here(`./data/${NAME}/part${part}.jsonl`), done.join('\n') + '\n');
  console.log('part', part, done.length);
  await browser.close();
}
