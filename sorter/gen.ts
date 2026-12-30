/* The training example maker. Only the 226 training monsters (SRD, CC-BY) and public-domain prose.
   Held out of training altogether, to test unseen layouts: "numbered" (1. Name. body) and "caps-dash" (NAME — body); final.ts draws them.
   node --experimental-strip-types gen.ts */
import { readFileSync, writeFileSync } from 'node:fs';
import { openMonsters, splitOf, rng, wrap } from './common.ts';
import type { Mon, Ent, Section, Line } from './common.ts';
import { prep } from './lib.ts';

const data = (p: string) => new URL(`./data/${p}`, import.meta.url);
type R = () => number;
const int = (r: R, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pick = <T>(r: R, l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
const cap = (s: string) => s.replace(/^\w/, (c) => c.toUpperCase());

/* Books are split whole, so held-out prose is never seen in training. */
export const BOOKS = { train: ['1408', '2591', '21', '84', '1998'], held: ['944', '7885', '11339'] };
function sentences(ids: string[]): string[] {
  return ids.flatMap((id) => {
    const all = readFileSync(data(`prose/${id}.txt`), 'utf8').replace(/\r/g, '');
    const body = all.split(/\*\*\* ?START OF[^\n]*\n/)[1]?.split(/\*\*\* ?END OF/)[0] ?? '';
    return body.replace(/\s+/g, ' ').split(/(?<=[.!?]["”’]?) /).map((s) => s.replace(/[_*#|]/g, '').trim()).filter((s) => s.length > 30 && s.length < 240);
  });
}

const POOL = openMonsters().filter((m) => splitOf(m.name) === 'train');
const BY: Record<string, Ent[]> = {};
for (const m of POOL) for (const e of m.entries) (BY[e.section] ??= []).push(e);

export function maker(split: keyof typeof BOOKS) {
  const prose = sentences(BOOKS[split]);
  const words = [...new Set(prose.join(' ').match(/\b[a-z]{3,10}\b/g)!)];
  const word = (r: R) => cap(pick(r, words));
  const say = (r: R, a: number, b: number) => Array.from({ length: int(r, a, b) }, () => pick(r, prose)).join(' ');
  const fantasy = (r: R) => {
    const syl = () => pick(r, ['ka', 'zor', 'vel', 'mor', 'th', 'ra', 'gul', 'ix', 'en', 'dra', 'shi', 'um', 'bel', 'nok', 'ar', 'yth', 'qua', 'fen', 'ol', 'sar']);
    const made = cap(syl() + syl() + (r() < 0.4 ? syl() : ''));
    return pick(r, [made, `${word(r)} ${word(r)}`, `${made} the ${word(r)}`, `${word(r)} ${made}`, `Elder ${made}`, `${word(r)}-${pick(r, words)}`]);
  };
  const entryName = (r: R) => {
    const n = pick(r, [`${word(r)}`, `${word(r)} ${word(r)}`, `${word(r)} ${word(r)}`, `${word(r)} of ${word(r)}`, `${word(r)} of the ${word(r)}`, `${word(r)}'s ${word(r)}`, `${word(r)} ${word(r)} ${word(r)}`, `${word(r)} Form`]);
    const tag = r() < 0.18 ? pick(r, [' (Recharge 5–6)', ' (Recharge 6)', ' (3/Day)', ' (1/Day)', ' (Costs 2 Actions)', ` (${word(r)} Form Only)`, ' (Recharges after a Short or Long Rest)', ` (${int(r, 1, 3)}/Turn)`]) : '';
    return n + tag;
  };
  /* A homebrew body: plain sentences that no rulebook wrote. */
  const freeBody = (r: R, who: string) => {
    const bits = [say(r, 1, 2), `The ${who} ${pick(r, ['can', 'may', 'must', 'has', 'gains'])} ${say(r, 1, 1).toLowerCase()}`];
    if (r() < 0.5) bits.push(`${pick(r, ['Whoever touches it takes', 'Each creature within 10 feet takes', 'The target takes', 'It deals an extra'])} ${int(r, 1, 8)}d${pick(r, [4, 6, 8, 10])} ${pick(r, ['fire', 'cold', 'necrotic', 'force', 'poison'])} damage.`);
    return bits.sort(() => r() - 0.5).slice(0, int(r, 1, 3)).join(' ');
  };
  const LIST = (r: R) => {
    const spells = () => Array.from({ length: int(r, 1, 4) }, () => pick(r, ['Mage Hand', 'Light', 'Fireball', 'Detect Magic', 'Shield', 'Fly', 'Hold Person', 'Invisibility (self only)', 'Wall of Fire', 'Message', 'Fog Cloud'])).join(', ');
    return pick(r, [['At will: ', '3/day each: ', '1/day each: '], ['At Will: ', '2/Day Each: ', '1/Day: '], ['Cantrips (at will): ', '1st level (4 slots): ', '2nd level (3 slots): '], ['• ', '• ', '• '], [`${word(r)}. `, `${word(r)}. `]]).map((l) => l + spells()).slice(0, int(r, 2, 3));
  };

  function monster(r: R): Mon {
    const base = pick(r, POOL);
    const name = r() < 0.65 ? fantasy(r) : base.name;
    const old = base.name.toLowerCase();
    let entries: Ent[] = base.entries;
    if (r() < 0.75) {
      const some = (s: Section, a: number, b: number) => Array.from({ length: int(r, a, b) }, () => ({ ...pick(r, BY[s] ?? BY.trait!), section: s }));
      entries = [
        ...some('trait', 0, r() < 0.2 ? 10 : 4), ...some('action', 1, 6),
        ...(r() < 0.35 ? some('bonus', 1, 2) : []), ...(r() < 0.35 ? some('reaction', 1, 2) : []),
        ...(r() < 0.35 ? some('legendary', 2, 4) : []),
      ];
    }
    /* No open monster prints lair actions, so other entries are set under that heading. */
    if (r() < 0.14) {
      const from = [...BY.trait!, ...BY.action!, ...BY.legendary!];
      entries = [...entries, ...Array.from({ length: int(r, 1, 4) }, () => ({ ...pick(r, from), section: 'lair' as Section }))];
    }
    const renameAll = r() < 0.1;
    entries = entries.map((e) => {
      let text = e.text.split(old).join(name.toLowerCase()).split(base.name).join(name);
      const nm = renameAll || r() < 0.3 ? entryName(r) : e.name;
      const v = r();
      if (v < 0.1) text = freeBody(r, name.toLowerCase());
      else if (v < 0.17) text = `${text} ${say(r, 1, 3)}`;
      else if (v < 0.24) text = `${text}\n${say(r, 1, 2)}`;
      else if (v < 0.29) text = `${text}\n${LIST(r).join('\n')}`;
      if (r() < 0.06) text = text.replace(/[.!?]$/, '');
      return { section: e.section, name: nm, text };
    });
    return { ...base, name, entries };
  }

  const HEADS: Record<Section, string[]> = {
    trait: ['Traits', 'Traits', 'Special Traits', 'Special Abilities', 'Abilities', 'Features', 'Passive Abilities'],
    action: ['Actions', 'Actions', 'Actions', 'Actions', 'Attacks', 'Combat Actions', 'Standard Actions'],
    bonus: ['Bonus Actions', 'Bonus Actions', 'Bonus Action'], reaction: ['Reactions', 'Reactions', 'Reaction'],
    legendary: ['Legendary Actions', 'Legendary Actions', 'Legendary Actions', 'Villain Actions', 'Mythic Actions'],
    lair: ['Lair Actions', 'Lair Actions', 'Lair Action'],
  };
  const SUB = ['Description', 'Lore', 'Tactics', 'Habitat', 'Treasure', 'Ecology', 'Behavior', 'Behaviour', 'Origins', 'Personality', 'Encounters', 'Combat Tactics', 'Roleplaying Notes', 'Regional Effects', 'In the World', 'Variants'];
  const footers = (r: R, who: string): string[] => {
    const n = int(r, 2, 399);
    return pick(r, [[`${n}`], [`Page ${n}`], [`PAGE ${n}`], [`${n} / ${n + int(r, 1, 80)}`], [`CHAPTER ${int(r, 1, 12)} | ${word(r).toUpperCase()}`, `${n}`], [who.toUpperCase(), `${n}`], [`© ${int(r, 2014, 2026)} ${word(r)} ${pick(r, ['Press', 'Games', 'Publishing', 'Studios'])}`],
      [`Art by ${fantasy(r)}`], [`by u/${pick(r, words)}_${pick(r, words)}`], [`${word(r)} Manual, p. ${n}`], [`Source: ${word(r)}'s Guide to ${word(r)}`], [`Homebrew by ${fantasy(r)}`], [`www.${pick(r, words)}${pick(r, words)}.com`], [`PART ${int(r, 1, 4)} | ${word(r).toUpperCase()} AND ${word(r).toUpperCase()}`], [`${n} ${word(r)} Bestiary`], [`Not for resale. ${word(r)} ${n}`]]);
  };

  return function example(seed: string, forced: { picture?: boolean } = {}) {
    const r = rng(seed);
    const m = monster(r);
    const who = m.name.toLowerCase();
    const two = r() < 0.3;
    const width = two ? int(r, 30, 56) : !forced.picture && r() < 0.25 ? 100000 : int(r, 40, forced.picture ? 90 : 105);
    const old = r() < 0.55;
    const headStyle = forced.picture ? pick(r, ['upper', 'title']) : pick(r, ['upper', 'upper', 'upper', 'title', 'title', 'title', 'markdown', 'colon', 'dashed', 'counted']);
    const markdown = headStyle === 'markdown' || (!forced.picture && r() < 0.05);
    const blank = r() < 0.5;
    const stop = markdown ? '.' : (() => { const v = r(); return v < 0.68 ? '.' : v < 0.88 ? '' : ':'; })();
    const ownLine = r() < 0.12, noHeads = r() < 0.08;
    const lines: Line[] = [];
    const push = (t: string, label: string, style?: Line['style']) => lines.push({ t, label, ...(style ? { style } : {}) });
    const wrapped = (s: string, label: string, style?: Line['style']) => wrap(s, width).forEach((t) => push(t, label, style));
    const lore = () => (r() < 0.25 ? say(r, 1, 1).replace(/\b(he|she|it|they)\b/i, `the ${who}`) : say(r, 1, 5));
    const flavour = () => { if (r() < 0.55) push(r() < 0.3 ? word(r) : pick(r, SUB), 'J', 'heading'); wrapped(lore(), 'J', 'junk'); if (r() < 0.3) { push('', 'J'); push(pick(r, SUB), 'J', 'heading'); wrapped(lore(), 'J', 'junk'); } };

    if (r() < 0.12) { flavour(); push('', 'J'); }
    wrapped(r() < 0.2 ? m.name.toUpperCase() : m.name, 'F', 'title');
    wrapped(old ? m.meta.replace(/^(\w+) ([^,]+), (.*)$/, (_, s, t, a) => `${s} ${t.toLowerCase()}, ${a.toLowerCase()}`) : m.meta, 'F', 'meta');
    const label24: Record<string, string> = { 'Armor Class': 'AC', 'Hit Points': 'HP', Challenge: 'CR' };
    const field = ([k, v]: [string, string]) => { const key = old ? k : label24[k] ?? k; wrapped(`${markdown ? `**${key}**` : key}${r() < 0.04 ? ':' : ''} ${v}`, 'F', 'label'); };
    for (const kv of m.top) if (!old || kv[0] !== 'Initiative') field(kv);
    const ab = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
    const mod = (n: number) => { const x = Math.floor((n - 10) / 2); return x < 0 ? `${x}` : `+${x}`; };
    const shape = r();
    if (shape < 0.4) { push(ab.join('  '), 'F'); push(m.scores.map((s) => `${s} (${mod(s)})`).join('  '), 'F'); }
    else if (shape < 0.6) wrapped(ab.map((a, i) => `${a} ${m.scores[i]} (${mod(m.scores[i]!)})`).join('  '), 'F');
    else if (shape < 0.75) ab.forEach((a, i) => { push(a, 'F'); push(`${m.scores[i]} (${mod(m.scores[i]!)})`, 'F'); });
    else if (shape < 0.9) { push('MOD SAVE MOD SAVE', 'F'); ab.forEach((a, i) => push(`${cap(a.toLowerCase())} ${m.scores[i]} ${mod(m.scores[i]!)} ${mod(m.scores[i]!)}`, 'F')); }
    else for (const a of ab) push(`${a} ${int(r, 1, 30)}`, 'F');
    const mid = [...m.mid];
    if (r() < 0.2) mid.splice(int(r, 0, mid.length), 0, [pick(r, ['Damage Resistances', 'Damage Immunities', 'Condition Immunities', 'Gear', 'Habitat', 'Treasure', 'Proficiency Bonus']), r() < 0.5 ? `+${int(r, 2, 9)}` : `${pick(r, words)}, ${pick(r, words)}; see ${entryName(r)} below`]);
    for (const kv of mid) field(kv);

    const order: Section[] = ['trait', 'action', 'bonus', 'reaction', 'legendary', 'lair'];
    let groups = order.map((s) => [s, m.entries.filter((e) => e.section === s)] as const).filter((g) => g[1].length);
    if (r() < 0.12) groups = [...groups].sort(() => r() - 0.5);
    const headText = Object.fromEntries(order.map((s) => [s, pick(r, HEADS[s])]));
    const head = (s: string) => push(headStyle === 'upper' ? s.toUpperCase() : headStyle === 'markdown' ? `### ${s}` : headStyle === 'colon' ? `${s}:` : headStyle === 'dashed' ? pick(r, [`— ${s} —`, `-- ${s.toUpperCase()} --`, `== ${s} ==`, `[${s}]`]) : headStyle === 'counted' ? `${s} (${int(r, 2, 4)} per turn)` : s, 'H', 'heading');
    const truth: Ent[] = [];
    const first = lines.length;
    for (const [section, list] of groups) {
      if (blank) push('', 'J');
      /* A trait heading is rarely printed; others are sometimes lost. */
      if (section === 'trait' ? r() < 0.3 : !(noHeads && r() < 0.7)) head(headText[section]!);
      if (section === 'legendary' && r() < 0.85) wrapped(old
        ? `The ${who} can take ${m.uses} legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The ${who} regains spent legendary actions at the start of its turn.`
        : `Legendary Action Uses: ${m.uses}${r() < 0.3 ? ' (4 in Lair)' : ''}. Immediately after another creature's turn, the ${who} can expend a use to take one of the following actions. It regains all expended uses at the start of each of its turns.`, 'J');
      if (section === 'lair' && r() < 0.85) wrapped(pick(r, [`On initiative count 20 (losing initiative ties), the ${who} takes a lair action to cause one of the following effects; the ${who} can't use the same effect two rounds in a row:`, `When fighting inside its lair, the ${who} can invoke the ambient magic to take lair actions.`, `The ${who} can take the following lair actions on initiative count 20.`]), 'J');
      for (const e of list) {
        if (blank) push('', 'J');
        truth.push({ ...e, section });
        const nm = `${e.name}${stop}`;
        const shown = markdown ? `***${nm}***` : nm;
        const own = ownLine && !markdown;
        const paras = e.text.split(/\n+/);
        const out = own ? [...wrap(shown, width), ...paras.flatMap((p) => wrap(p, width))] : paras.flatMap((p, i) => wrap(i ? p : `${shown} ${p}`, width));
        out.forEach((t, i) => lines.push({ t, label: i ? 'C' : `S:${section}`, ...(i ? {} : { name: nm }) }));
      }
    }
    if (r() < 0.3) {
      /* At the foot, or between two columns where the page breaks. */
      const at = two && r() < 0.6 ? int(r, first, lines.length - 1) : lines.length;
      lines.splice(at, 0, ...footers(r, m.name).map((t): Line => ({ t, label: 'J', style: 'junk' })));
    }
    if (r() < 0.22) { push('', 'J'); flavour(); }
    return { id: seed, monster: m.name, flags: { width, two }, lines, truth };
  };
}

/* What recognition does to a page, measured from data/noise.json: stray blank lines, lost stops and spaces, l/1/I mixed up, lines run together. */
export function noisy(lines: Line[], seed: string): Line[] {
  const r = rng(`noise:${seed}`);
  const blanks = r() < 0.7 ? 0.3 + r() * 0.6 : 0;
  const swap: Record<string, string[]> = { '1': ['|', 'I', 'l'], l: ['1', 'I', 'i'], I: ['l', '|', '1'], i: ['l', 't'], e: ['c', 'o'], o: ['0', 'O'], O: ['0'], '0': ['O', 'o'], a: ['o'], m: ['n', 'rn'], '–': ['-', '—'], "'": ['’'], d: ['4', 'cl'], '.': [','], ',': ['.'] };
  const rate = r() * 0.008;
  const out: Line[] = [];
  for (const l of lines) {
    let t = [...l.t].map((c) => (swap[c] && r() < (c === '–' ? 0.4 : rate) ? pick(r, swap[c]!) : (c === ' ' && r() < 0.012) || (c === '.' && r() < 0.01) ? '' : c)).join('');
    if (r() < 0.004) t = `${pick(r, ['|', '_', '~', 'E', '‘', ')'])} ${t}`;
    if (r() < 0.004) t = `${t} ${pick(r, ['|', '—_', 'Eee', ')'])}`;
    const last = out[out.length - 1];
    if (last && t && last.t && r() < 0.012 && !l.label.startsWith('S:')) { last.t += ` ${t}`; continue; }
    out.push({ ...l, t });
    if (r() < blanks) out.push({ t: '', label: 'J' });
    if (r() < 0.002) out.push({ t: pick(r, ['Eee', '—_', '|', 'o', 'R', 'CT']), label: 'J' });
  }
  return out;
}

export const row = (x: { id: string; lines: Line[] }, names: string[] = []) => JSON.stringify({ id: x.id, items: prep(x.lines, names) });

if (import.meta.url === `file://${encodeURI(process.argv[1]!)}`) {
  const [split = 'train', from = '0', to = '1'] = process.argv.slice(2);
  if (split === 'train') {
    const make = maker('train');
    const out: string[] = [];
    for (let i = Number(from); i < Number(to); i++) {
      const x = make(`t${i}`);
      out.push(row(i % 5 < 2 ? { ...x, lines: noisy(x.lines, x.id) } : x));
    }
    writeFileSync(data(`gen/train-${from}.jsonl`), out.join('\n') + '\n');
  }
}
