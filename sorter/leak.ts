// Do exam monsters' own sentences appear in the training pages? node --experimental-strip-types leak.ts
import { readFileSync, readdirSync } from 'node:fs';
import { openMonsters, splitOf } from './common.ts';
const raw = (p: string) => readFileSync(new URL(`./data/${p}`, import.meta.url), 'utf8');
const L = (p: string) => raw(p).trim().split('\n').map((l) => JSON.parse(l));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const mons = openMonsters(); const by = new Map(mons.map((m) => [m.name.toLowerCase(), m]));
const out = [...L('pictures-train.jsonl'), ...L('pictures-train2.jsonl')].filter((x) => splitOf(x.monster) !== 'train');
console.log('outside-group names:', out.length, 'of which real held-out monsters:', out.filter((x) => by.has(x.monster.toLowerCase())).length, out.slice(0, 8).map((x) => x.monster));
const held = mons.filter((m) => splitOf(m.name) !== 'train'), train = mons.filter((m) => splitOf(m.name) === 'train');
const T = norm(train.map((m) => m.entries.map((e) => e.text).join(' ')).join(' '));
// sentences only a held-out monster has
const only = new Set<string>(); for (const m of held) for (const e of m.entries) { const k = norm(e.text); for (let i = 0; i + 40 <= k.length; i += 40) if (!T.includes(k.slice(i, i + 40))) only.add(k.slice(i, i + 40)); }
let pages = 0, hit = 0; const pool: string[] = [];
for (const f of readdirSync(new URL('./data/gen/', import.meta.url)).filter((f) => f === 'pics.jsonl' || f.startsWith('train-'))) for (const l of raw(`gen/${f}`).trim().split('\n')) { pages++; if (pages % 10 === 0 || f === 'pics.jsonl') pool.push(norm(JSON.stringify(JSON.parse(l), (k, v) => typeof v === 'number' ? undefined : v).replace(/"t":|"blank":null|\\"/g, ''))); }
const big = pool.join('|'); for (const k of only) if (big.includes(k.slice(0, 40))) hit++;
console.log('training pages', pages, 'sampled', pool.length, '| held-out-only entries', only.size, 'found in training', hit);
