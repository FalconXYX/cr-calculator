// node --experimental-strip-types public.ts : 500 random public homebrew creatures (5etools JSON) drawn as text, answers from the JSON. Never used for training.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { layout, rng } from './common.ts';
import type { Ent, Mon, Section } from './common.ts';
const DIR = process.argv[2] ?? '/tmp/cr-review-read/dl/homebrew';
/* SECOND=1: round two's exam, 500 other creatures, none with the name or id of one in the first 500. */
const SECOND = !!process.env.SECOND;
const AB: Record<string, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const ATK: Record<string, string> = { mw: 'Melee Weapon Attack:', rw: 'Ranged Weapon Attack:', 'mw,rw': 'Melee or Ranged Weapon Attack:', ms: 'Melee Spell Attack:', rs: 'Ranged Spell Attack:', 'ms,rs': 'Melee or Ranged Spell Attack:', m: 'Melee Attack Roll:', r: 'Ranged Attack Roll:', 'm,r': 'Melee or Ranged Attack Roll:' };
const cap = (s: string) => s.replace(/^\w/, (c) => c.toUpperCase());

function detag(s: string): string {
  let out = s, before = '';
  while (out !== before) {
    before = out;
    out = out.replace(/\{@(\w+)(?: ([^{}]*))?\}/g, (_, tag: string, body = '') => {
      const p = String(body).split('|');
      if (tag === 'atk' || tag === 'atkr') return ATK[p[0]!] ?? 'Attack:';
      if (tag === 'hit') return p[0]!.startsWith('-') ? p[0]! : `+${p[0]}`;
      if (tag === 'h') return 'Hit: ';
      if (tag === 'hom') return 'Hit or Miss: ';
      if (tag === 'm') return 'Miss: ';
      if (tag === 'dc') return `DC ${p[0]}`;
      if (tag === 'recharge') return p[0] && p[0] !== '6' ? `(Recharge ${p[0]}\u20136)` : '(Recharge 6)';
      if (tag === 'actSave') return `${AB[p[0]!] ?? p[0]} Saving Throw:`;
      if (tag === 'actSaveFail') return 'Failure:';
      if (tag === 'actSaveSuccess') return 'Success:';
      if (tag === 'actSaveSuccessOrFail') return 'Failure or Success:';
      if (tag === 'actTrigger') return 'Trigger:';
      if (tag === 'actResponse') return 'Response:';
      if (tag === 'chance') return `${p[0]} percent`;
      if (['damage', 'dice', 'd'].includes(tag)) return p[1] ?? p[0]!;
      return (p.length > 2 && p[p.length - 1]) || p[0]!;
    });
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Paragraphs of an entry's body, or null for a shape a stat block text cannot carry faithfully (tables and the like). */
function paras(list: any[]): string[] | null {
  const out: string[] = [];
  for (const e of list ?? []) {
    if (typeof e === 'string') out.push(detag(e));
    else if (e?.type === 'list') for (const it of e.items) {
      if (typeof it === 'string') out.push(detag(it));
      else { const b = paras(it.entries ?? [it.entry]); if (!b) return null; out.push(`${it.name ? `${detag(it.name)} ` : ''}${b.join(' ')}`); }
    } else if (e?.type === 'entries' || e?.type === 'inset') {
      const b = paras(e.entries); if (!b) return null;
      if (e.name) b[0] = `${detag(e.name)}. ${b[0]}`;
      out.push(...b);
    } else return null;
  }
  return out;
}

function spellcasting(c: any): Ent | null {
  const out = paras(c.headerEntries ?? []); if (!out) return null;
  const hidden: string[] = c.hidden ?? [];
  const names = (l: any[]) => l.map((s) => detag(typeof s === 'string' ? s : s.entry ?? '')).join(', ');
  const add = (label: string, l: any) => out.push(`${label}: ${names(l)}`);
  for (const k of ['constant', 'will', 'ritual']) if (c[k] && !hidden.includes(k)) add(k === 'will' ? 'At will' : cap(k), c[k]);
  for (const k of ['rest', 'daily', 'weekly']) for (const [n, l] of Object.entries(c[k] ?? {})) add(`${parseInt(n, 10)}/${k === 'daily' ? 'day' : k}${n.endsWith('e') ? ' each' : ''}`, l);
  for (const [lvl, v] of Object.entries<any>(c.spells ?? {})) add(lvl === '0' ? 'Cantrips (at will)' : `Level ${lvl}${v.slots ? ` (${v.slots} slots)` : ''}`, v.spells);
  const foot = paras(c.footerEntries ?? []); if (!foot) return null;
  const sec = ({ action: 'action', bonus: 'bonus', reaction: 'reaction' } as Record<string, Section>)[c.displayAs] ?? 'trait';
  return { section: sec, name: detag(c.name), text: [...out, ...foot].join('\n') };
}

export function monster(c: any, id: string): Mon | null {
  if (c._copy || c.mythic || typeof c.str !== 'number' || !c.hp || !c.ac || !c.speed || !c.cr || !c.size || !c.name) return null;
  const entries: Ent[] = [];
  for (const [key, sec] of [['trait', 'trait'], ['action', 'action'], ['bonus', 'bonus'], ['reaction', 'reaction'], ['legendary', 'legendary']] as const) {
    for (const s of (c.spellcasting ?? []).filter((x: any) => (x.displayAs ?? 'trait') === key)) { const e = spellcasting(s); if (!e) return null; entries.push(e); }
    for (const e of c[key] ?? []) {
      if (!e.name) return null;
      const body = paras(e.entries);
      if (!body?.length) return null;
      entries.push({ section: sec, name: detag(e.name), text: body.join('\n') });
    }
  }
  if (!entries.length) return null;
  const type = typeof c.type === 'string' ? c.type : typeof c.type?.type === 'string' ? c.type.type : 'monstrosity';
  const sizes: Record<string, string> = { T: 'Tiny', S: 'Small', M: 'Medium', L: 'Large', H: 'Huge', G: 'Gargantuan' };
  const al: Record<string, string> = { L: 'lawful', N: 'neutral', C: 'chaotic', G: 'good', E: 'evil', U: 'unaligned', A: 'any alignment' };
  const align = (c.alignment ?? []).filter((x: any) => typeof x === 'string').map((x: string) => al[x] ?? x).join(' ') || 'unaligned';
  const ac = c.ac[0]; const acText = typeof ac === 'number' ? `${ac}` : `${ac.ac ?? ac.special}${ac.from ? ` (${ac.from.map(detag).join(', ')})` : ''}`;
  const speed = Object.entries<any>(c.speed).filter(([, v]) => typeof v === 'number' || v?.number).map(([k, v]) => `${k === 'walk' ? '' : `${k} `}${typeof v === 'number' ? v : v.number} ft.`).join(', ');
  const list = (l: any[]): string => (l ?? []).map((x) => (typeof x === 'string' ? x : x.special ?? [list(x.immune ?? x.resist ?? x.vulnerable ?? x.conditionImmune), x.note].filter(Boolean).join(' '))).join(', ');
  const bonuses = (o: any) => Object.entries<any>(o ?? {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${cap(k)} ${v}`).join(', ');
  const mid: [string, string][] = ([
    ['Saving Throws', bonuses(c.save)], ['Skills', bonuses(c.skill)], ['Damage Vulnerabilities', list(c.vulnerable)], ['Damage Resistances', list(c.resist)],
    ['Damage Immunities', list(c.immune)], ['Condition Immunities', list(c.conditionImmune)],
    ['Senses', [...(c.senses ?? []), `passive Perception ${c.passive ?? 10}`].join(', ')], ['Languages', (c.languages ?? []).map(detag).join(', ') || '\u2014'],
    ['Challenge', String(typeof c.cr === 'string' ? c.cr : c.cr.cr)],
  ] as [string, string][]).filter(([, v]) => v);
  return {
    id, name: c.name, meta: `${sizes[c.size[0]] ?? 'Medium'} ${type}, ${align}`,
    top: [['Armor Class', acText], ['Hit Points', c.hp.average ? `${c.hp.average} (${c.hp.formula})` : String(c.hp.special)], ['Speed', speed]],
    scores: [c.str, c.dex, c.con, c.int, c.wis, c.cha], mid, uses: c.legendaryActions ?? 3, entries,
  };
}

const all: Mon[] = [];
let total = 0;
for (const f of readdirSync(DIR).sort()) {
  const d = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'));
  for (const c of d.monster ?? []) { total++; try { const m = monster(c, `${f}:${all.length}`); if (m) all.push(m); } catch { /* a shape this does not print */ } }
}
const r = rng(SECOND ? 'public500-round2' : 'public500');
for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
let drawn = all;
if (SECOND) {
  const first = readFileSync(new URL('./data/exam-public.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const seen = new Set(first.flatMap((x) => [x.id, x.monster.toLowerCase()]));
  drawn = all.filter((m) => { const n = m.name.toLowerCase(); if (seen.has(m.id) || seen.has(n)) return false; seen.add(n); return true; });
}
writeFileSync(new URL(`./data/exam-public${SECOND ? '-2' : ''}.jsonl`, import.meta.url), drawn.slice(0, 500).map((m) => JSON.stringify(layout(m, m.id))).join('\n') + '\n');
console.log('public', total, 'creatures,', all.length, 'usable,', Math.min(500, drawn.length), 'drawn');
