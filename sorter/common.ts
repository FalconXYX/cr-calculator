/* Shared by the sorter's example maker: monsters, seeded page layouts, line labels. */
export const APP = '../src';
const { MONSTER_TEMPLATES } = await import(`${APP}/data/monsterTemplates.ts`);
const { templateBlock } = await import(`${APP}/lib/catalog.ts`);
const S = await import(`${APP}/lib/statblock.ts`);
const { statLines } = await import(`${APP}/lib/statblockText.ts`);
const { CR_TABLE } = await import(`${APP}/lib/crTable.ts`);

export type Section = 'trait' | 'action' | 'bonus' | 'reaction' | 'legendary' | 'lair';
export interface Ent { section: Section; name: string; text: string }
export interface Mon { id: string; name: string; meta: string; top: [string, string][]; scores: number[]; mid: [string, string][]; uses: number; entries: Ent[] }
/** label: 'S:<section>' entry starts, 'C' continuation, 'H' heading, 'F' header field, 'J' flavour/junk. */
export interface Line { t: string; label: string; style?: 'title' | 'heading' | 'meta' | 'junk' | 'label'; name?: string; cut?: number }
export interface Flags { width: number; two: boolean; heading: string; dropped: boolean; markdown: boolean; blank: boolean; stop: string; ownLine: boolean; flavour: boolean; footer: boolean; shuffled: boolean; wording: '2014' | '2024' }
export interface Example { id: string; monster: string; flags: Flags; lines: Line[]; truth: Ent[] }

export function rng(seed: string): () => number {
  let a = 2166136261;
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
const shuffle = <T>(r: () => number, l: T[]): T[] => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j]!, l[i]!]; } return l; };

/** Split by monster, never by layout. */
export const splitOf = (name: string): 'train' | 'validation' | 'test' => { const v = rng(`split:${name.toLowerCase()}`)(); return v < 0.7 ? 'train' : v < 0.85 ? 'validation' : 'test'; };

export function openMonsters(): Mon[] {
  return (MONSTER_TEMPLATES as any[]).map((t) => {
    const b = templateBlock(t);
    const row = CR_TABLE.find((x: any) => x.cr === t.cr);
    const d = S.derive(b, row);
    const lines = statLines(b, d);
    const entries: Ent[] = [];
    for (const sec of ['trait', 'action', 'legendary', 'lair']) for (const e of b.entries[sec]) entries.push({ section: (sec === 'action' ? e.kind ?? 'action' : sec) as Section, name: e.name, text: e.text });
    const order = ['trait', 'action', 'bonus', 'reaction', 'legendary', 'lair'];
    entries.sort((x, y) => order.indexOf(x.section) - order.indexOf(y.section));
    const kv = (l: any[]): [string, string][] => l.map((x) => [x.key, x.value]);
    return { id: t.id, name: b.name, meta: S.metaText(b), top: kv(lines.top), mid: kv(lines.mid), scores: S.ABILITIES.map((a: string) => b.abilities[a]), uses: b.legendaryCount, entries };
  });
}

const HEAD: Record<Section, string> = { trait: 'Traits', action: 'Actions', bonus: 'Bonus Actions', reaction: 'Reactions', legendary: 'Legendary Actions', lair: 'Lair Actions' };
const FLAVOUR = [
  '{n}s are rarely met twice by the same traveller.', 'Few who study the {n} agree on where it first appeared.', 'Old hunters say a {n} can be smelled long before it is seen.',
  'A {n} keeps to the places other creatures have abandoned.', 'Scholars have filled whole shelves with rumours about the {n}.', 'Villagers leave offerings at the edge of its territory in the hope of being ignored.',
  'When provoked, it remembers the offence for years.', 'Its lair is usually marked by the bones of the careless.', 'Some cults revere it, though it cares nothing for their devotion.', 'Treasure found near its den is often cursed, or said to be.',
];
const BARE = ['Description', 'Lore', 'Tactics', 'Habitat', 'Treasure'];

export function wrap(s: string, width: number): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    if (!para.trim()) continue;
    let line = '';
    for (const word of para.trim().split(/\s+/)) {
      if (line && line.length + 1 + word.length > width) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

const to2014 = (s: string): string => s.replace(/(Melee or Ranged|Melee|Ranged) Attack Roll: ([+-]\d+),/g, (_, kind, hit) => `${kind} Weapon Attack: ${hit} to hit,`).replace(/Hit Points/g, 'hit points');

export function flagsFor(r: () => number): Flags {
  const two = r() < 0.3;
  return {
    width: two ? 34 + Math.floor(r() * 22) : r() < 0.25 ? 100000 : 45 + Math.floor(r() * 55),
    two,
    heading: pick(r, [...Array(8).fill('upper'), ...Array(8).fill('title'), 'markdown', 'markdown', 'markdown', 'colon'] as string[]),
    dropped: r() < 0.08,
    markdown: false,
    blank: r() < 0.5,
    stop: r() < 0.82 ? '.' : r() < 0.7 ? '' : ':',
    ownLine: r() < 0.1,
    flavour: r() < 0.15,
    footer: r() < 0.15,
    shuffled: r() < 0.12,
    wording: r() < 0.5 ? '2014' : '2024',
  };
}

export function layout(m: Mon, seed: string, force: Partial<Flags> = {}): Example {
  const r = rng(seed);
  const f: Flags = { ...flagsFor(r), ...force };
  f.markdown = f.heading === 'markdown';
  const old = f.wording === '2014';
  const lines: Line[] = [];
  const push = (t: string, label: string, style?: Line['style']) => lines.push({ t, label, ...(style ? { style } : {}) });
  const wrapped = (s: string, label: string, style?: Line['style']) => wrap(s, f.width).forEach((t) => push(t, label, style));
  const flavour = () => shuffle(r, [...FLAVOUR]).slice(0, 2 + Math.floor(r() * 2)).map((s) => s.replace('{n}', m.name.toLowerCase())).join(' ');

  if (f.flavour && r() < 0.5) { wrapped(flavour(), 'J', 'junk'); push('', 'J'); }
  wrapped(m.name, 'F', 'title');
  wrapped(old ? m.meta.replace(/^(\w+) ([^,]+), (.*)$/, (_, s, t, a) => `${s} ${t.toLowerCase()}, ${a.toLowerCase()}`) : m.meta, 'F', 'meta');
  const field = ([k, v]: [string, string]) => wrapped(`${f.markdown ? `**${k}**` : k} ${v}`, 'F', 'label');
  const label24: Record<string, string> = { 'Armor Class': 'AC', 'Hit Points': 'HP', Challenge: 'CR' };
  const keep = (k: string) => !old || k !== 'Initiative';
  for (const [k, v] of m.top) if (keep(k)) field([old ? k : label24[k] ?? k, v]);
  const ab = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
  const mod = (n: number) => { const x = Math.floor((n - 10) / 2); return x < 0 ? `${x}` : `+${x}`; };
  if (r() < 0.5) { push(ab.join('  '), 'F'); push(m.scores.map((s) => `${s} (${mod(s)})`).join('  '), 'F'); }
  else wrapped(ab.map((a, i) => `${a} ${m.scores[i]} (${mod(m.scores[i]!)})`).join('  '), 'F');
  for (const [k, v] of m.mid) field([old ? k : label24[k] ?? k, v]);

  const groups: [Section, Ent[]][] = [];
  for (const e of m.entries) { const g = groups.find((x) => x[0] === e.section); if (g) g[1].push(e); else groups.push([e.section, [e]]); }
  if (f.shuffled) {
    for (const g of groups) shuffle(r, g[1]);
    /* Traits stay first and legendary last, as on a page; the middle groups move. */
    const mid = groups.filter((g) => g[0] === 'bonus' || g[0] === 'reaction' || g[0] === 'action');
    const moved = shuffle(r, [...mid]); let i = 0;
    groups.forEach((g, at) => { if (mid.includes(g)) groups[at] = moved[i++]!; });
  }
  const head = (s: string) => {
    const t = f.heading === 'upper' ? s.toUpperCase() : f.heading === 'markdown' ? `### ${s}` : f.heading === 'colon' ? `${s}:` : s;
    push(t, 'H', 'heading');
  };
  const truth: Ent[] = [];
  const first = lines.length;
  for (const [section, list] of groups) {
    if (f.blank) push('', 'J');
    /* A trait heading is rarely printed; a heading is sometimes lost altogether. */
    if (section === 'trait' ? r() < 0.25 : !(f.dropped && section === 'action')) head(HEAD[section]);
    if (section === 'legendary') {
      const intro = old
        ? `The ${m.name.toLowerCase()} can take ${m.uses} legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The ${m.name.toLowerCase()} regains spent legendary actions at the start of its turn.`
        : `Legendary Action Uses: ${m.uses}. Immediately after another creature's turn, the ${m.name.toLowerCase()} can expend a use to take one of the following actions. It regains all expended uses at the start of each of its turns.`;
      wrapped(intro, 'J');
    }
    for (const e of list) {
      if (f.blank) push('', 'J');
      const body = old ? to2014(e.text) : e.text;
      truth.push({ section, name: e.name, text: body });
      const stop = f.markdown ? '.' : f.stop;
      const nm = f.markdown ? `***${e.name}${stop}***` : `${e.name}${stop}`;
      const own = f.ownLine && !f.markdown;
      const paras = body.split(/\n+/);
      const out = own ? [...wrap(nm, f.width), ...paras.flatMap((p) => wrap(p, f.width))] : paras.flatMap((p, i) => wrap(i ? p : `${nm} ${p}`, f.width));
      out.forEach((t, i) => lines.push({ t, label: i ? 'C' : `S:${section}`, ...(i ? {} : { name: nm }) }));
    }
  }
  if (f.footer) {
    const junk = pick(r, [[`${10 + Math.floor(r() * 300)}`], [`Page ${2 + Math.floor(r() * 90)}`], ['CHAPTER 3 | BESTIARY', `${40 + Math.floor(r() * 200)}`], [m.name.toUpperCase(), `${40 + Math.floor(r() * 200)}`]]);
    /* At the foot, or between two columns where the page breaks. */
    const at = f.two && r() < 0.6 ? first + Math.floor(r() * (lines.length - first)) : lines.length;
    lines.splice(at, 0, ...junk.map((t): Line => ({ t, label: 'J', style: 'junk' })));
  }
  if (f.flavour && lines[0]!.label !== 'J') {
    push('', 'J');
    if (r() < 0.6) push(pick(r, BARE), 'J', 'heading');
    wrapped(flavour(), 'J', 'junk');
  }
  return { id: seed, monster: m.name, flags: f, lines, truth };
}

export const textOf = (lines: Line[]): string => lines.map((l) => l.t).join('\n');
