/* The training example maker. Only the 226 training monsters (SRD, CC-BY) and public-domain prose.
   Held out of training altogether, to test unseen layouts: "bracket" ([Name] body) and "pipe" (Name | body); unseen.ts draws them.
   node --experimental-strip-types gen.ts */
import assert from 'node:assert';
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
  const TAGS = [' [Recharge 6]', ' [1/Day]', ' (Recharge 4-6)', ' (Concentration)', ' (Mythic Trait)', ' (Costs 3 Actions)', ' (2/Day Each)', ' (Bloodied Only)', ' (Once per Turn)'];
  const entryName = (r: R) => {
    const n = pick(r, [`${word(r)}`, `${word(r)} ${word(r)}`, `${word(r)} ${word(r)}`, `${word(r)} of ${word(r)}`, `${word(r)} of the ${word(r)}`, `${word(r)}'s ${word(r)}`, `${word(r)} ${word(r)} ${word(r)}`, `${word(r)} Form`]);
    const tag = r() < 0.18 ? pick(r, [' (Recharge 5–6)', ' (Recharge 6)', ' (3/Day)', ' (1/Day)', ' (Costs 2 Actions)', ` (${word(r)} Form Only)`, ' (Recharges after a Short or Long Rest)', ` (${int(r, 1, 3)}/Turn)`, ...TAGS]) : '';
    return n + tag;
  };
  /* A homebrew body: plain sentences that no rulebook wrote. */
  const freeBody = (r: R, who: string) => {
    const bits = [say(r, 1, 2), `The ${who} ${pick(r, ['can', 'may', 'must', 'has', 'gains'])} ${say(r, 1, 1).toLowerCase()}`];
    if (r() < 0.5) bits.push(`${pick(r, ['Whoever touches it takes', 'Each creature within 10 feet takes', 'The target takes', 'It deals an extra'])} ${int(r, 1, 8)}d${pick(r, [4, 6, 8, 10])} ${pick(r, ['fire', 'cold', 'necrotic', 'force', 'poison'])} damage.`);
    return bits.sort(() => r() - 0.5).slice(0, int(r, 1, 3)).join(' ');
  };
  const LIST = (r: R) => {
    const spells = () => Array.from({ length: int(r, 1, 5) }, () => pick(r, ['mage hand', 'light', 'fireball', 'detect magic', 'shield', 'fly', 'hold person', 'invisibility (self only)', 'wall of fire', 'message', 'fog cloud', 'Mage Hand', 'Fireball', 'Misty Step', 'Counterspell*'])).join(', ');
    return pick(r, [['At will: ', '3/day each: ', '1/day each: '], ['At Will: ', '2/Day Each: ', '1/Day: '], ['Cantrips (at will): ', '1st level (4 slots): ', '2nd level (3 slots): ', '3rd level (2 slots): '], ['• ', '• ', '• '], [`${word(r)}. `, `${word(r)}. `],
      ['Cantrips (at will): ', '1-5th level (3 5th-level slots): '], ['At will: ', '3/day each: ', '1/day: '], ['• At will: ', '• 1/day each: '], ['Constant: ', 'At will: ', '1/day each: ']]).map((l) => l + spells()).slice(0, int(r, 2, 4));
  };
  const hurt = (r: R) => `${int(r, 3, 40)} (${int(r, 1, 9)}d${pick(r, [4, 6, 8, 10, 12])}) ${pick(r, ['fire', 'cold', 'necrotic', 'force', 'poison', 'psychic'])} damage`;
  /* Lines inside a body that look like the start of something: outcomes, triggers, and numbered options. */
  const OUTCOMES = (r: R, who: string) => pick(r, [
    [`Failure: ${hurt(r)}.`, 'Success: Half damage.'], [`Failure: The target is ${pick(r, ['Prone', 'Restrained', 'Stunned', 'Frightened'])}. ${say(r, 1, 1)}`, `Success: ${say(r, 1, 1)}`, 'Failure or Success: The target is immune for 24 hours.'],
    [`First Failure: ${say(r, 1, 1)}`, `Second Failure: ${hurt(r)}.`], [`Trigger: A creature the ${who} can see hits it with an attack.`, `Response: The ${who} ${say(r, 1, 1).toLowerCase()}`], [`Hit: ${hurt(r)}.`, `Miss: ${say(r, 1, 1)}`],
  ]);
  const OPTIONS = (r: R) => Array.from({ length: int(r, 2, 5) }, (_, i) => `${i + 1}. ${word(r)} ${pick(r, ['Ray', 'Gaze', 'Breath', 'Call', word(r)])}. ${say(r, 1, 1)} ${r() < 0.5 ? `The target takes ${hurt(r)}.` : ''}`.trim());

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
    if (r() < 0.2) {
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
      else if (v < 0.31) text = `${text}\n${LIST(r).join('\n')}`;
      else if (v < 0.37) text = `${text}\n${OUTCOMES(r, name.toLowerCase()).join('\n')}`;
      else if (v < 0.39) text = `${text}\n${OPTIONS(r).join('\n')}`;
      if (r() < 0.06) text = text.replace(/[.!?]$/, '');
      return { section: e.section, name: nm.includes('(') || r() >= 0.1 ? nm : nm + pick(r, TAGS), text };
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
    /* Blank lines: before every entry, before none, or here and there. */
    const gaps = pick(r, [1, 1, 0, 0, 0.4]);
    const blank = () => r() < gaps;
    /* What goes in front of a name, how it is written, and what parts it from the body. */
    const lead = pick(r, ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'num', 'num', 'paren', 'bullet', 'bullet']);
    const bullet = pick(r, ['•', '•', '-', '*', '◆', '»', '▪', '–']);
    const caps = !markdown && r() < 0.14;
    const stop = markdown ? '.' : (() => {
      const v = r();
      if (caps) return v < 0.35 ? pick(r, [' —', ' –', ' -', '—']) : v < 0.65 ? ':' : v < 0.9 ? '.' : '';
      return v < 0.56 ? '.' : v < 0.76 ? '' : v < 0.87 ? ':' : pick(r, [' —', ' –', ' -', '—']);
    })();
    const ownLine = r() < 0.14, noHeads = r() < 0.08;
    const subHeads = r() < 0.15, spaced = r() < 0.25;
    const wraps = pick(r, ['even', 'even', 'even', 'even', 'even', 'ragged', 'sentences', forced.picture ? 'ragged' : 'mixed']);
    const flow = (s: string): string[] => wraps === 'sentences' ? s.split(/(?<=[.!?]) (?=[A-Z])/).flatMap((x) => wrap(x, Math.max(width, 70)))
      : wraps === 'mixed' ? wrap(s, r() < 0.5 ? 100000 : Math.min(width, 90))
      : wraps === 'ragged' ? wrap(s, Math.max(24, Math.min(width, 100) + int(r, -14, 14))) : wrap(s, width);
    const lines: Line[] = [];
    const push = (t: string, label: string, style?: Line['style']) => lines.push({ t, label, ...(style ? { style } : {}) });
    const wrapped = (s: string, label: string, style?: Line['style']) => wrap(s, width).forEach((t) => push(t, label, style));
    const lore = () => (r() < 0.25 ? say(r, 1, 1).replace(/\b(he|she|it|they)\b/i, `the ${who}`) : say(r, 1, 5));
    const flavour = () => { if (r() < 0.55) push(r() < 0.3 ? word(r) : pick(r, SUB), 'J', 'heading'); wrapped(lore(), 'J', 'junk'); if (r() < 0.3) { push('', 'J'); push(pick(r, SUB), 'J', 'heading'); wrapped(lore(), 'J', 'junk'); } };

    if (r() < 0.12) { flavour(); push('', 'J'); }
    wrapped(r() < 0.2 ? m.name.toUpperCase() : m.name, 'F', 'title');
    const gap = () => { if (spaced && r() < 0.8) push('', 'J'); };
    gap();
    wrapped(old ? m.meta.replace(/^(\w+) ([^,]+), (.*)$/, (_, s, t, a) => `${s} ${t.toLowerCase()}, ${a.toLowerCase()}`) : m.meta, 'F', 'meta');
    const label24: Record<string, string> = { 'Armor Class': 'AC', 'Hit Points': 'HP', Challenge: 'CR' };
    const field = ([k, v]: [string, string]) => { const key = old ? k : label24[k] ?? k; wrapped(`${markdown ? `**${key}**` : key}${r() < 0.04 ? ':' : ''} ${v}`, 'F', 'label'); };
    gap();
    /* Some pages print the rating first, or run the proficiency bonus into it. */
    const early = r() < 0.12 ? m.mid.find((kv) => kv[0] === 'Challenge') : undefined;
    if (early) field(early);
    for (const kv of m.top) if (!old || kv[0] !== 'Initiative') field(kv);
    gap();
    const ab = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
    const mod = (n: number) => { const x = Math.floor((n - 10) / 2); return x < 0 ? `${x}` : `+${x}`; };
    const shape = r();
    if (shape < 0.4) { push(ab.join('  '), 'F'); push(m.scores.map((s) => `${s} (${mod(s)})`).join('  '), 'F'); }
    else if (shape < 0.48) { for (const part of [[0, 1, 2], [3, 4, 5]]) push(part.map((i) => `${ab[i]} ${m.scores[i]} (${mod(m.scores[i]!)})`).join(', ') + (r() < 0.5 ? ',' : ''), 'F'); }
    else if (shape < 0.54) { for (const part of [[0, 1, 2], [3, 4, 5]]) push(part.map((i) => `${ab[i]} ${m.scores[i]} (${mod(m.scores[i]!)})`).join(pick(r, [' • ', ' | ', '  '])), 'F'); }
    else if (shape < 0.6) wrapped(ab.map((a, i) => `${a} ${m.scores[i]} (${mod(m.scores[i]!)})`).join('  '), 'F');
    else if (shape < 0.75) ab.forEach((a, i) => { push(a, 'F'); push(`${m.scores[i]} (${mod(m.scores[i]!)})`, 'F'); });
    else if (shape < 0.9) { push('MOD SAVE MOD SAVE', 'F'); ab.forEach((a, i) => push(`${cap(a.toLowerCase())} ${m.scores[i]} ${mod(m.scores[i]!)} ${mod(m.scores[i]!)}`, 'F')); }
    else for (const a of ab) push(`${a} ${int(r, 1, 30)}`, 'F');
    gap();
    const mid = m.mid.filter((kv) => kv !== early);
    if (r() < 0.08) { const c = mid.findIndex((kv) => kv[0] === 'Challenge'); if (c >= 0) mid[c] = ['Challenge', `${mid[c]![1]}${r() < 0.5 ? '' : ' '}Proficiency Bonus +${int(r, 2, 9)}`]; }
    if (r() < 0.2) mid.splice(int(r, 0, mid.length), 0, [pick(r, ['Damage Resistances', 'Damage Immunities', 'Condition Immunities', 'Gear', 'Habitat', 'Treasure', 'Proficiency Bonus']), r() < 0.5 ? `+${int(r, 2, 9)}` : `${pick(r, words)}, ${pick(r, words)}; see ${entryName(r)} below`]);
    for (const kv of mid) field(kv);
    gap();

    const order: Section[] = ['trait', 'action', 'bonus', 'reaction', 'legendary', 'lair'];
    let groups = order.map((s) => [s, m.entries.filter((e) => e.section === s)] as const).filter((g) => g[1].length);
    if (r() < 0.12) groups = [...groups].sort(() => r() - 0.5);
    const headText = Object.fromEntries(order.map((s) => [s, pick(r, HEADS[s])]));
    const head = (s: string) => push(headStyle === 'upper' ? s.toUpperCase() : headStyle === 'markdown' ? `### ${s}` : headStyle === 'colon' ? `${s}:` : headStyle === 'dashed' ? pick(r, [`— ${s} —`, `-- ${s.toUpperCase()} --`, `== ${s} ==`, `[${s}]`]) : headStyle === 'counted' ? `${s} (${int(r, 2, 4)} per turn)` : s, 'H', 'heading');
    const truth: Ent[] = [];
    const first = lines.length;
    const SUBHEADS = () => pick(r, ['Spellcasting', 'Offensive Traits', 'Defensive Traits', 'Passive', 'Innate Powers', 'Combat Features', 'Attack Options', 'Movement', 'At Range', 'In Melee', `${word(r)} Powers`, `${word(r)} Abilities`, `${word(r)} Form`, `While ${word(r)}`]);
    let number = 0;
    for (const [section, list] of groups) {
      if (blank()) push('', 'J');
      /* A trait heading is rarely printed; others are sometimes lost. */
      if (section === 'trait' ? r() < 0.3 : !(noHeads && r() < 0.7)) head(headText[section]!);
      if (section === 'legendary' && r() < 0.85) for (const t of flow(old
        ? `The ${who} can take ${m.uses} legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The ${who} regains spent legendary actions at the start of its turn.`
        : `Legendary Action Uses: ${m.uses}${r() < 0.3 ? ' (4 in Lair)' : ''}. Immediately after another creature's turn, the ${who} can expend a use to take one of the following actions. It regains all expended uses at the start of each of its turns.`)) push(t, 'J');
      if (section === 'lair' && r() < 0.85) for (const t of flow(pick(r, [`On initiative count 20 (losing initiative ties), the ${who} takes a lair action to cause one of the following effects; the ${who} can't use the same effect two rounds in a row:`, `When fighting inside its lair, the ${who} can invoke the ambient magic to take lair actions.`, `The ${who} can take the following lair actions on initiative count 20.`,
        `While in its lair, the ${who} can use one of these on initiative count 20:`, `The lair of the ${who} answers its will. ${say(r, 1, 2)}`]))) push(t, 'J');
      if (lead === 'num' || lead === 'paren') number = r() < 0.7 ? 0 : number;
      const dot = section === 'lair' && !lead && r() < 0.4;
      for (const [k, e] of list.entries()) {
        if (blank()) push('', 'J');
        if (subHeads && k && r() < 0.3) head(SUBHEADS());
        truth.push({ ...e, section });
        number++;
        const pre = lead === 'num' ? `${number}. ` : lead === 'paren' ? `${number}) ` : lead === 'bullet' || dot ? `${bullet} ` : '';
        const name = caps ? e.name.toUpperCase() : e.name;
        const attack = /^(?:Melee|Ranged)\b/.test(e.text);
        const end = stop === '.' && !markdown && r() < (attack ? 0.2 : 0.04) ? '' : stop;
        const shown = markdown ? `${pre}***${name}${end}***` : `${pre}${name}${end}`;
        const own = ownLine && !markdown;
        /* Options numbered inside a body would read as names on a page that numbers its names. */
        const paras = e.text.split(/\n+/).map((p) => (lead === 'num' || lead === 'paren' ? p.replace(/^\d+\. /, '') : p));
        const out = own ? [...wrap(shown, width), ...paras.flatMap(flow)] : paras.flatMap((p, i) => flow(i ? p : `${shown} ${p}`));
        /* The app's normalize drops the three opening asterisks. */
        const cut = pre.length + (markdown ? 3 : 0) + name.length;
        /* A number or bullet never sits on a line without its name. */
        if (pre && out.length > 1 && out[0]!.length <= pre.length) out.splice(0, 2, `${out[0]} ${out[1]}`);
        out.forEach((t, i) => lines.push({ t, label: i ? 'C' : `S:${section}`, ...(i ? {} : { name, cut: Math.min(t.length, cut) }) }));
      }
    }
    /* What a page prints after the block: none of it is an entry. */
    const titled = () => Array.from({ length: int(r, 1, 3) }, () => word(r)).join(' ');
    const junk = (s: string) => flow(s).forEach((t) => push(t, 'J', 'junk'));
    if (r() < 0.12) {
      if (r() < 0.6) push('', 'J');
      if (r() < 0.4) push(pick(r, ['Notes', 'Encounter Notes', 'Running the Encounter', `${word(r)} Table`, ...SUB]), 'J', 'heading');
      let n = int(r, 1, 40);
      for (let k = int(r, 2, 7); k; k--) {
        junk(`${n}. ${r() < 0.3 ? `The ${who} ${say(r, 1, 1).toLowerCase()}` : say(r, 1, 3)}${r() < 0.25 ? ` It takes a DC ${int(r, 10, 25)} check to notice.` : ''}`);
        if (r() < 0.25) junk(say(r, 1, 2));
        if (r() < 0.3) push('', 'J');
        n += r() < 0.8 ? 1 : int(r, 2, 4);
      }
    }
    if (r() < 0.12) {
      if (r() < 0.6) push('', 'J');
      push(pick(r, ['Variants', `Variant: ${titled()}`, `${word(r)} Variant`, `Variant ${m.name}`, 'Tactics', 'Combat Tactics', `${titled()} Tactics`, 'Optional Rules']), 'J', 'heading');
      for (let k = int(r, 1, 4); k; k--) {
        const v = r();
        junk(v < 0.3 ? `${titled()}: ${say(r, 1, 3)}` : v < 0.55 ? `${titled()}. ${say(r, 1, 3)}` : v < 0.7 ? `${titled()} Challenge Rating: ${int(r, 1, 20)} (${int(r, 1, 90) * 100} XP). ${say(r, 1, 2)}` : say(r, 1, 4));
      }
    }
    if (r() < 0.025) { push(pick(r, ['Spell Level Spells', `${word(r)} Spell List`]), 'J', 'heading'); for (let k = 0; k < int(r, 3, 9); k++) junk(`${k || 'Cantrips'} ${Array.from({ length: int(r, 2, 6) }, () => pick(r, words)).join(', ')}`); }
    if (r() < 0.04) junk(pick(r, [`*The ${who} casts these spells on itself before combat.`, `* ${say(r, 1, 1)}`, `† ${say(r, 1, 1)}`]));
    if (r() < 0.3) {
      /* At the foot, or between two columns where the page breaks. */
      const at = two && r() < 0.6 ? int(r, first, lines.length - 1) : lines.length;
      lines.splice(at, 0, ...footers(r, m.name).map((t): Line => ({ t, label: 'J', style: 'junk' })));
    }
    if (r() < 0.22) { push('', 'J'); flavour(); }
    if (r() < 0.14) {
      if (r() < 0.5) push('', 'J');
      junk(pick(r, [`Created by ${fantasy(r)}`, `Art: ${fantasy(r)}`, `Converted by u/${pick(r, words)}${int(r, 1, 99)}`, `Design: ${fantasy(r)} | Art: ${fantasy(r)}`, `Illustration by ${fantasy(r)}`, `Version ${int(r, 1, 3)}.${int(r, 0, 9)}`, `Credit: ${word(r)} ${word(r)}`, `${word(r)} ${word(r)} appears courtesy of ${fantasy(r)}.`]));
    }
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
    let kept = 0, at = 0;
    const bend = (c: string) => (swap[c] && r() < (c === '–' ? 0.4 : rate) ? pick(r, swap[c]!) : (c === ' ' && r() < 0.012) || (c === '.' && r() < 0.01) ? '' : c);
    let t = [...l.t].map((c) => { const out = bend(c); if (at < (l.cut ?? 0)) kept += out.length; at += c.length; return out; }).join('');
    if (r() < 0.004) { t = `${pick(r, ['|', '_', '~', 'E', '‘', ')'])} ${t}`; kept += 2; }
    if (r() < 0.004) t = `${t} ${pick(r, ['|', '—_', 'Eee', ')'])}`;
    const last = out[out.length - 1];
    if (last && t && last.t && r() < 0.012 && !l.label.startsWith('S:')) { last.t += ` ${t}`; continue; }
    out.push({ ...l, t, ...(l.cut ? { cut: kept } : {}) });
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
      const line = row(i % 5 < 2 ? { ...x, lines: noisy(x.lines, x.id) } : x);
      for (const it of JSON.parse(line).items) if (it.y < 6) assert.ok(it.end >= 2 && it.end <= [...it.t].length, `${x.id}: no name end in "${it.t}"`);
      out.push(line);
    }
    writeFileSync(data(`gen/train-${from}.jsonl`), out.join('\n') + '\n');
  }
}
