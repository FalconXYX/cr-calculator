/* Numbers in the entries that follow the monster's stats.

   An attack bonus, a save DC, the modifier on damage and the DC to escape a
   grapple all come from the stats at the top of the block. One that is exactly
   what some ability comes to follows it when a stat changes. Any other was
   written that way on purpose, and stays until somebody says otherwise.

   The text is the only copy of every number. Stored beside it is only what the
   numbers follow: the monster's two settings, and a note on the entry for each
   number that follows some other ability, or nothing. */

import { DICE, SAVE_DC_PATTERNS, TO_HIT_PATTERNS } from './damageText.ts';
import { ABILITIES, ENTRY_SECTIONS, abilityMod, sign } from './statblock.ts';
import type { Ability, Basis, D20Kind, Entry, StatBlock } from './statblock.ts';

/* ---------------- What a number comes to ---------------- */

/** In the order that decides what an entry is about: its attack, else its save, else its grapple. */
const D20_KINDS: readonly D20Kind[] = ['attack', 'saveDc', 'escapeDc'];

/**
 * What a number comes to, which is always a whole one: a proficiency bonus can
 * be typed as 2.5, and only half of a "+7.5" could be read back out of the text.
 */
export function totalOf(kind: D20Kind, sb: StatBlock, basis: Basis): number {
  const modifier = abilityMod(sb.abilities[basis.ability]);
  const bonus = Math.floor(modifier + sb.proficiencyBonus + basis.plus);
  switch (kind) {
    case 'attack': return bonus;
    case 'saveDc': return 8 + bonus;
    case 'escapeDc': return 10 + modifier;
  }
}

/** What a number follows: an ability, or whichever one the monster's setting is on. */
type Source = Ability | 'setting';

/** What a source stands for. The number added to a setting goes on everything on its ability. */
const basisOn = (source: Source, setting: Basis): Basis =>
  (source === 'setting' || source === setting.ability ? setting : { ability: source, plus: 0 });

/** Which ability to believe when several give the same number: the order the monster books use them in. */
const LIKELIEST: Record<D20Kind, readonly Ability[]> = {
  attack: ['str', 'dex', 'cha', 'int', 'wis', 'con'],
  saveDc: ['con', 'cha', 'str', 'wis', 'int', 'dex'],
  escapeDc: ['str'],
};

/* ---------------- Reading the text ---------------- */

/* The vibe check's own patterns, so that any number it finds is one that can move. */
const PATTERNS: Record<D20Kind, readonly RegExp[]> = {
  attack: TO_HIT_PATTERNS,
  saveDc: SAVE_DC_PATTERNS,
  escapeDc: [/\bescape\s+DC\s*(\d+)/gi],
};

/** An en dash or a minus sign is a minus, and Number reads neither. */
const toNumber = (digits: string): number => Number(digits.replace(/[\u2013\u2212]/, '-'));

function firstNumber(text: string, kind: D20Kind): number | undefined {
  const matches = PATTERNS[kind].flatMap((pattern) => [...text.matchAll(pattern)]);
  const [first] = matches.sort((a, b) => a.index - b.index);
  return first && toNumber(first[1]!);
}

/** "(1d8 + 1d4 + 3)", "(1d8 + 4 + 2)" or "(1d8 + STR)": more than the dice pattern can read right. */
const isSum = (dice: string): boolean =>
  /[+\-\u2013\u2212]\s*\d+\s*(?:d\s*\d|[+\-\u2013\u2212])|\+\s*[a-z]/i.test(dice);

/** The 5 in "14 (2d8 + 5)", from the sign and the number the dice pattern found. "9 (2d8)" has none. */
const modifierOf = (plusOrMinus?: string, size?: string): number | undefined =>
  (size === undefined ? undefined : Number(size) * (plusOrMinus === '+' ? 1 : -1));

/** An attack that adds its ability to the dice. One with a spell often adds nothing. */
const isWeaponAttack = (text: string): boolean =>
  firstNumber(text, 'attack') !== undefined && !/\b(?:melee|ranged) spell attack|\b[MR]SA\b/i.test(text);

/** The modifier on the first dice of a text, or "none" on a weapon's dice that say nothing. */
function firstModifier(text: string): number | 'none' | undefined {
  /* The pattern also finds damage with no dice, "Hit: 4 damage". */
  const dice = [...text.matchAll(DICE)].find((match) => match[2] !== undefined);
  if (!dice || isSum(dice[0])) return undefined;
  /* "1 Piercing damage plus 3 (1d6) Poison damage": those dice are not the weapon's own. */
  const isExtra = /\bplus\s+$/i.test(text.slice(0, dice.index));
  return modifierOf(dice[4], dice[5]) ?? (isWeaponAttack(text) && !isExtra ? 'none' : undefined);
}

/** "using Charisma as the spellcasting ability", or the older "spellcasting ability is Charisma". */
const SPELLCASTING_ABILITY =
  /(\w{3})\w* as (?:the |its )?spellcasting ability|spellcasting ability is (\w{3})/i;

function spellcastingAbilityIn(text: string): Ability | undefined {
  const match = SPELLCASTING_ABILITY.exec(text);
  const name = (match?.[1] ?? match?.[2])?.toLowerCase();
  return ABILITIES.find((ability) => ability === name);
}

/** The numbers in a spell list, which go together on the ability it names. */
const SPELL_KINDS: readonly D20Kind[] = ['attack', 'saveDc'];

/* ---------------- What each number is on ---------------- */

/** What each kind of number is on where nothing is noted for it. */
type Settings = Record<D20Kind, Basis>;

export function settingsOf(sb: StatBlock): Settings {
  return {
    attack: sb.attackBasis ?? { ability: commonestAbility('attack', sb), plus: 0 },
    saveDc: sb.saveDcBasis ?? { ability: commonestAbility('saveDc', sb), plus: 0 },
    escapeDc: { ability: 'str', plus: 0 },
  };
}

const allEntries = (sb: StatBlock): Entry[] => ENTRY_SECTIONS.flatMap((s) => sb.entries[s]);

/** The ability that explains the most of a monster's numbers of one kind. */
function commonestAbility(kind: D20Kind, sb: StatBlock): Ability {
  const printed = allEntries(sb)
    .filter((entry) => !entry.follows?.[kind] && !spellcastingAbilityIn(entry.text))
    .map((entry) => firstNumber(entry.text, kind));
  const explained = (ability: Ability): number =>
    printed.filter((number) => number === totalOf(kind, sb, { ability, plus: 0 })).length;
  return LIKELIEST[kind].reduce((best, ability) =>
    (explained(ability) > explained(best) ? ability : best));
}

/** What a number is on, or that it stays as written: "typed" by somebody, or "left" by restat. */
type On = Source | 'typed' | 'left';
const stays = (on: On): on is 'typed' | 'left' => on === 'typed' || on === 'left';

/** A number in an entry: what it says, and what it is on. */
interface Reading {
  kind: D20Kind;
  printed: number;
  on: On;
  /** The modifier on the dice that go with it, or "none" for dice that never get one. */
  modifier?: number | 'none';
}

/** What a number may be on: what is noted for it, or else the likeliest first. */
function sourcesFor(kind: D20Kind, text: string, note?: On): readonly Source[] {
  if (note) return stays(note) ? [] : [note];
  const named = spellcastingAbilityIn(text);
  return named ? [named] : ['setting', ...LIKELIEST[kind]];
}

/** One number of an entry. The damage is judged with the number the entry is about. */
function readNumber(
  { text, follows }: Entry, kind: D20Kind, isMain: boolean, sb: StatBlock, settings: Settings,
): Reading {
  const printed = firstNumber(text, kind)!;
  const modifier = isMain ? firstModifier(text) : undefined;
  const damageOn = (source: Source): number =>
    abilityMod(sb.abilities[basisOn(source, settings[kind]).ability]);
  const matches = (source: Source): boolean => {
    const isDamageRight = typeof modifier !== 'number' || modifier === damageOn(source);
    return isDamageRight && printed === totalOf(kind, sb, basisOn(source, settings[kind]));
  };
  const note = follows?.[kind];
  const on = sourcesFor(kind, text, note).find(matches) ?? (note === 'typed' ? 'typed' : 'left');
  if (modifier !== 'none') return { kind, printed, on, modifier };

  /* The books print a modifier of 0 as nothing at all. On an ability that gives
     more than that, dice with none never had one, and they never get one. A
     number that stays is judged by what it would be on if it did not. */
  const source = stays(on) ? sourcesFor(kind, text).find(matches) : on;
  if (!source) return { kind, printed, on };
  const isUnseen = !follows?.damage && damageOn(source) === 0;
  return { kind, printed, on, modifier: isUnseen ? 0 : 'none' };
}

/** The numbers in an entry, the one it is about first. If that one stays as written, everything does. */
function read(entry: Entry, sb: StatBlock, settings: Settings): Reading[] {
  const kinds = D20_KINDS.filter((kind) => firstNumber(entry.text, kind) !== undefined);
  const readings = kinds.map((kind, i) => readNumber(entry, kind, i === 0, sb, settings));
  return readings[0] && stays(readings[0].on) ? readings.slice(0, 1) : readings;
}

/** What the pick on an entry says. Nothing, where the entry has no number that counts. */
export function shownPick(entry: Entry, sb: StatBlock): Ability | 'typed' | 'left' | undefined {
  const settings = settingsOf(sb);
  const [main] = read(entry, sb, settings);
  return main?.on === 'setting' ? settings[main.kind].ability : main?.on;
}

/* ---------------- Writing new numbers ---------------- */

/** An entry with its numbers set to what they come to on a block, and what each is on noted down. */
function write(entry: Entry, readings: readonly Reading[], sb: StatBlock, settings: Settings): Entry {
  let { text } = entry;
  const follows = { ...entry.follows };
  for (const { kind, printed, on, modifier } of readings) {
    if (on === 'setting') delete follows[kind];
    else follows[kind] = on;
    if (stays(on)) continue;
    const target = basisOn(on, settings[kind]);
    text = replaceNumber(text, kind, printed, totalOf(kind, sb, target));
    if (modifier === 'none') follows.damage = 'none';
    if (typeof modifier !== 'number') continue;
    delete follows.damage;
    text = replaceModifier(text, modifier, abilityMod(sb.abilities[target.ability]));
  }
  return { ...entry, text, follows: Object.keys(follows).length ? follows : undefined };
}

/**
 * A different number of the same kind is left alone. The second DC in a
 * Swallow is one the monster rolls against itself, and it follows no stat.
 */
function replaceNumber(text: string, kind: D20Kind, from: number, to: number): string {
  if (from === to) return text;
  /* "7 to hit" and "1d20 + 7 to hit" keep to a number without a sign of its own. */
  const written = (digits: string): string =>
    (kind === 'attack' && !/^\d/.test(digits) ? sign(to) : String(to));
  let out = text;
  for (const pattern of PATTERNS[kind]) {
    out = out.replace(pattern, (match, digits: string) =>
      (toNumber(digits) === from ? match.replace(digits, written(digits)) : match));
  }
  return out;
}

/**
 * The modifier on the first dice, and on any others that print the same one:
 * those are the same blow told another way, "or 9 (1d10 + 4) with two hands".
 * Dice with some other modifier, or with none, are extra damage of their own.
 */
function replaceModifier(text: string, from: number, to: number): string {
  if (from === to) return text;
  let isFirst = true;
  return text.replace(DICE, (dice, _average, count, faces, plusOrMinus, size) => {
    if (count === undefined) return dice;
    const isMain = isFirst;
    isFirst = false;
    if (isSum(dice) || !(isMain || modifierOf(plusOrMinus, size) === from)) return dice;
    /* Rounded down and never under 1, the way the books print it. */
    const average = Math.max(1, Math.floor((Number(count) * (Number(faces) + 1)) / 2) + to);
    return withModifier(dice, average, to, isMain && isWeaponAttack(text));
  });
}

/** "14 (2d8 + 5)" with another average and modifier. Only a weapon's first dice hide a modifier of 0. */
function withModifier(dice: string, average: number, modifier: number, hidesZero: boolean): string {
  return dice
    .replace(/^\d+/, String(average))
    .replace(/(d\s*\d+)(\s*[+\-\u2013\u2212]\s*\d+)?/i, (_, die: string, old?: string) => {
      if (modifier === 0 && hidesZero) return die;
      /* " + 5", or "+5" in a block that sets it tight. */
      const space = old && !/\s/.test(old) ? '' : ' ';
      return `${die}${space}${modifier < 0 ? '-' : '+'}${space}${Math.abs(modifier)}`;
    });
}

/** An entry with some of its numbers set to what a source comes to, whatever they say now. */
function putOn(entry: Entry, sb: StatBlock, kinds: readonly D20Kind[], on: Source): Entry {
  const settings = settingsOf(sb);
  const modifier = read(entry, sb, settings)[0]?.modifier;
  const readings = kinds.flatMap((kind): Reading[] => {
    const printed = firstNumber(entry.text, kind);
    return printed === undefined ? [] : [{ kind, printed, on }];
  });
  /* The damage goes with the first of them. */
  return write(entry, readings.map((r, i) => (i === 0 ? { ...r, modifier } : r)), sb, settings);
}

/** A preset or a catalogue trait, with its numbers made this monster's. */
export function fill(entry: Entry, sb: StatBlock): Entry {
  const named = spellcastingAbilityIn(entry.text);
  return putOn({ ...entry, follows: undefined }, sb, named ? SPELL_KINDS : D20_KINDS, named ?? 'setting');
}

/** An entry put on an ability, which sets its numbers, or on "typed", which freezes them as they are. */
function choose(entry: Entry, sb: StatBlock, on: Ability | 'typed'): Entry {
  const settings = settingsOf(sb);
  const [main] = read(entry, sb, settings);
  if (!main) return entry;
  if (on === 'typed') return write(entry, [{ ...main, on }], sb, settings);
  if (spellcastingAbilityIn(entry.text)) return putOn(entry, sb, SPELL_KINDS, on);
  /* The setting's own ability means going wherever the setting goes. */
  return putOn(entry, sb, [main.kind], on === settings[main.kind].ability ? 'setting' : on);
}

/* ---------------- Changes, and the way back ---------------- */

/** Changes made one after another, which "Put them back" undoes as one. */
export interface Run {
  /** The block as it was before the first of them. */
  original: StatBlock;
  /** The block as it is now. */
  now: StatBlock;
  /** What "Put them back" restores: the old texts, in which a number that moved is left as written. */
  back: StatBlock['entries'];
  /** Whether they said what numbers follow. A change to the stats then starts a run of its own. */
  isPicks: boolean;
  /** How many entries no longer read as they did. */
  changed: number;
}

function mapEntries(sb: StatBlock, change: (entry: Entry) => Entry): StatBlock['entries'] {
  const entries = {} as StatBlock['entries'];
  for (const section of ENTRY_SECTIONS) entries[section] = sb.entries[section].map(change);
  return entries;
}

function countChanged(original: StatBlock, now: StatBlock): number {
  const were = allEntries(original);
  return allEntries(now).filter((entry, i) => entry.text !== were[i]!.text).length;
}

/** A change to the stats or the settings, and to every number that follows them. */
export function restat(run: Run | null, sb: StatBlock, change: Partial<StatBlock>): Run {
  /* From how everything read before the run, not from the last step, so that a
     score stepped there and back leaves the text exactly as it was typed. */
  const original = run?.now === sb && !run.isPicks ? run.original : sb;
  const next: StatBlock = { ...sb, ...change };
  const before = settingsOf(original);
  const after = settingsOf({ ...original, attackBasis: next.attackBasis, saveDcBasis: next.saveDcBasis });
  const readings = new Map(allEntries(original).map((entry) => [entry, read(entry, original, before)]));

  /* A setting nobody chose is noted once a number is on it, so that two
     abilities which later come to the same number are not mixed up. */
  const isInUse = (kind: D20Kind): boolean =>
    [...readings.values()].flat().some((reading) => reading.kind === kind && reading.on === 'setting');
  if (isInUse('attack')) next.attackBasis = after.attack;
  if (isInUse('saveDc')) next.saveDcBasis = after.saveDc;

  const entries = mapEntries(original, (entry) => write(entry, readings.get(entry)!, next, after));
  const back = mapEntries(original, (entry) => {
    const moves = (reading: Reading): boolean => write(entry, [reading], next, after).text !== entry.text;
    const stay = readings.get(entry)!.map((r): Reading => (moves(r) ? { ...r, on: 'left' } : r));
    return write(entry, stay, next, after);
  });
  const now = { ...next, entries };
  return { original, now, back, isPicks: false, changed: countChanged(original, now) };
}

/** An entry's pick changed, in a run of its own or one of picks alone. */
export function pick(run: Run | null, sb: StatBlock, entry: Entry, on: Ability | 'typed'): Run {
  const { original, back } = run?.now === sb && run.isPicks ? run : { original: sb, back: sb.entries };
  const now = { ...sb, entries: mapEntries(sb, (e) => (e === entry ? choose(e, sb, on) : e)) };
  return { original, now, back, isPicks: true, changed: countChanged(original, now) };
}

/** An entry with nothing noted as left, so that the next change judges those numbers afresh. */
function reopened(entry: Entry): Entry {
  const kept = Object.entries(entry.follows ?? {}).filter(([, on]) => on !== 'left');
  return { ...entry, follows: Object.fromEntries(kept) };
}

/** The entries with a number that was left as written and matches the stats by now. */
export function matching(sb: StatBlock): Entry[] {
  const settings = settingsOf(sb);
  return allEntries(sb).filter((entry) => read(reopened(entry), sb, settings)
    .some(({ kind, on }) => entry.follows?.[kind] === 'left' && !stays(on)));
}

/** Those let follow the stats. What was changed just before can still be put back. */
export function letFollow(run: Run | null, sb: StatBlock): Run {
  const matches = matching(sb);
  const last = run?.now === sb ? run : { original: sb, back: sb.entries, changed: 0 };
  const entries = mapEntries(sb, (entry) => (matches.includes(entry) ? reopened(entry) : entry));
  return { ...last, now: { ...sb, entries }, isPicks: true };
}
