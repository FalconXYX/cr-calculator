/* The ability table, whatever shape it was printed in.

   A name with its numbers beside it, six names over rows of numbers, or a
   column each for scores, modifiers and saves: all of them come down to a cell
   for each ability with up to three numbers in it. Those say the same thing
   three times over, so they are held against each other, and one that was
   misread is put right by the other two. */

import { ABILITIES, ABILITY_LABEL, ABILITY_SHORT, abilityMod, sign } from './statblock.ts';
import type { Ability } from './statblock.ts';

export const ABILITY_NAME: Record<Ability, string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};

/** The ability a word names, short or spelt out. "Into" names none. */
export const abilityNamed = (word: string): Ability | undefined => ABILITIES.find((ability) =>
  new RegExp(`^(?:${ability}|${ABILITY_NAME[ability]})(?![a-z])`, 'i').test(word));

/* ---------------- Recognising a row ---------------- */

/** How each short name comes back from small capitals: "DEXx", "1NT", "Cua". */
const NAME_AS_READ: Record<Ability, string> = {
  str: '[S5$][T7]\\w?R{1,3}',
  dex: 'DE{1,2}X{1,3}',
  con: 'C[O0]{1,2}N{1,3}',
  int: '[I1l|]{1,3}N{1,2}T',
  wis: 'W[I1l|E]{0,3}[S5]',
  cha: 'C\\w{0,2}A',
};

/** Any short name. An l or an i stuck to it is a 1, but "Constitution" and "Challenge" are words. */
const NAMES = new RegExp(
  `(?<![A-Za-z])(?:${Object.values(NAME_AS_READ).join('|')})(?![il]*[a-hj-km-z][a-z]{2})`, 'gi',
);

/** A name with its number right after it. "Cat HB p22" is a title with its page. */
const NAMED_NUMBER = new RegExp(`${NAMES.source}\\W{0,3}[\\dlI|]`, 'i');

/** A number with its name after it: "16 STR, 14 DEX". */
const NUMBER_FIRST = new RegExp(`([^A-Za-z]{0,9}\\d[^A-Za-z]{0,9})(${NAMES.source})`, 'gi');
const isNumberFirst = (row: string): boolean => !/\w/.test(row.replace(NUMBER_FIRST, ''));

const abilityOf = (name: string): Ability =>
  ABILITIES.find((ability) => new RegExp(`^(?:${NAME_AS_READ[ability]})$`, 'i').test(name))!;

const FULL_NAMES = new RegExp(`\\b(?:${Object.values(ABILITY_NAME).join('|')})\\b`, 'gi');

/** The words over a table's columns, or in front of its rows. */
const HEADINGS =
  /\b(?:abilit(?:y|ies)|attributes?|stats?|scores?|mod(?:ifier)?s?|sav(?:es?|ing throws?))\b/gi;

/** A row with short names, round brackets, plain signs, and none of the table's headings. */
const plainRow = (line: string): string => line
  .replace(FULL_NAMES, (name) => name.slice(0, 3))
  .replace(HEADINGS, ' ')
  .replace(/\[([^[\]]*)\]/g, '($1)')
  .replace(/(?<=\d) ?\//g, ' ')
  /* A minus can come back as "=", though "STR = 16" is no minus, and the 1 after a sign as a stroke. */
  .replace(/=(?=[1-5lIi|\][!](?!\d))/g, '-').replace(/=/g, ' ')
  .replace(/[\u2212\u2013\u2014]/g, '-').replace(/[#*](?=[\dlI|])/g, '+')
  .replace(/(?<=[+-]) ?[lIi|\][!]/g, '1')
  .trim();

/** The headings of the table, "MOD SAVE" over each column, and nothing else. */
export const isTableHead = (line: string): boolean =>
  /\w/.test(line) && !/\w/.test(line.replace(HEADINGS, ''));

/** A row of the table: names, names with numbers, or the numbers under them. */
export function isTableRow(line: string, isUnderTable: boolean): boolean {
  const row = plainRow(line);
  const names = row.match(NAMES)?.length ?? 0;
  const rest = row.replace(NAMES, ' ');
  const words = rest.match(/[A-Za-z]{2,}/g)?.length ?? 0;
  /* Names and bonuses, and no more than the odd cell that came back as letters. A trait has more words. */
  if (names > 1 && words <= names && /[+-]\d/.test(rest)) return true;
  /* "Jab +5 (1d6+3)" is an attack. */
  if (/[A-Za-z]{4}|\dd\d/.test(rest)) return false;
  if (!/\d/.test(rest)) return names > 0 && !/[A-Za-z]/.test(rest);
  if (names > 1 || NAMED_NUMBER.test(row) || isNumberFirst(row)) return true;
  return !names && isUnderTable && words * 2 <= rest.match(/\d+/g)!.length;
}

/* ---------------- From rows to cells ---------------- */

/** Names that stand together, and the text under them. A name with its numbers beside it stands alone. */
interface Group { names: Ability[]; rows: string[] }

const namesIn = (row: string): Ability[] => (row.match(NAMES) ?? []).map(abilityOf);

function groupsOf(rows: readonly string[]): Group[] {
  const groups: Group[] = [];
  const named = new Set(rows.flatMap(namesIn));
  for (const row of rows) {
    const last = groups.at(-1);
    const names = namesIn(row);
    if (!names.length) last?.rows.push(row);
    else if (/\d/.test(row.replace(NAMES, ''))) {
      fileLead(row, lostBefore(names[0]!, named), groups);
      groups.push(...besideNames(row));
    } else if (last && !last.rows.length) {
      /* One name to a line, with the numbers after all of them. */
      last.names = [...new Set([...last.names, ...names])];
    } else groups.push({ names, rows: [] });
  }
  return groups;
}

/** The ability before this one, if its name came back unreadable: "S/R 19" in front of DEX is STR. */
function lostBefore(name: Ability, named: ReadonlySet<Ability>): Ability | undefined {
  const before = ABILITIES[ABILITIES.indexOf(name) - 1];
  return before && !named.has(before) ? before : undefined;
}

/** Files the numbers in front of a row's first name with the name that was lost there, or with the one
    that ended the row above: "… WIS" over "12 (+1) CHA …". */
function fileLead(row: string, lost: Ability | undefined, groups: Group[]): void {
  const lead = row.slice(0, row.search(NAMES)).replace(/^\W*[A-Za-z]\S*/, '');
  const last = groups.at(-1);
  const isWaiting = last !== undefined && !/\w/.test(last.rows.join(''));
  if (last && (isWaiting || !lost)) last.rows.push(lead);
  else if (lost && /\d/.test(lead)) groups.push({ names: [lost], rows: [lead] });
}

/** The names in a row, each with what comes after it, up to the next one. */
function besideNames(row: string): Group[] {
  const names = [...row.matchAll(NAMES)];
  const groups: Group[] = [];
  let run: Ability[] = [];
  for (const [i, name] of names.entries()) {
    const text = row.slice(name.index + name[0].length, names[i + 1]?.index);
    run.push(abilityOf(name[0]));
    if (!/\w/.test(text) && i < names.length - 1) continue;
    /* Names in a run share what comes after them, if there is some for each: "STR DEX CON 16 14 15". */
    const isShared = (cellsOf(text, run.length) ?? numbersOf(text)).length >= run.length;
    groups.push({ names: isShared ? run : run.slice(-1), rows: [text] });
    run = [];
  }
  return groups;
}

/** The cells of a row in which every one ends on its bracket, so that one which can't be read costs no
    other its place. Nothing when there are fewer of them than names. */
function cellsOf(row: string, width: number): string[] | undefined {
  const cells = row.split(')');
  return cells.length > width ? cells.slice(0, width) : undefined;
}

/** A number with the bracket after it, or a bracket alone. One that was left open ends at the next space. */
const NUMBER = /[^\s()]*\d[^\s()]*(?:\s*\(\s?[^\s()]*\)?)?|\([^\s()]*\)?/g;
const numbersOf = (row: string): string[] => row.match(NUMBER) ?? [];

/** The rows under some names, dealt out to them. */
function dealOut({ names, rows }: Group): string[] {
  const width = names.length;
  if (width === 1) return [rows.join(' ')];
  const unitsOf = (row: string): string[] => cellsOf(row, width) ?? numbersOf(row);
  const isWhole = (units: string[]): boolean => units.length % width === 0;
  const whole = rows.map(unitsOf).filter(isWhole);
  const joined = unitsOf(rows.join(' '));
  /* A row can wrap in the middle of a cell. One that is a number short is left
     out, for there is no telling whose it was. */
  const units = whole.length < rows.length && isWhole(joined) ? joined : whole.flat();
  const isSigned = (unit: string): boolean => /^\(?[+-]/.test(unit);
  /* "16 +3 14 +2" goes to one name after another. "16 14" over "+3 +2" goes to all of them in turn. */
  const isInTurn = units.slice(0, width).every((unit) => isSigned(unit) === isSigned(units[0]!));
  const size = units.length / width;
  return names.map((_, i) =>
    units.filter((_unit, at) => (isInTurn ? at % width : Math.floor(at / size)) === i).join(' '));
}

/* ---------------- Reading a cell ---------------- */

/** A cell's three numbers. NaN is one that is not there, or could not be read. */
interface Cell { ability: Ability; score: number; modifier: number; save: number }

/** The figures that letters came back for: a stroke is a 1, an O is a 0 and an S is a 5. */
export const lettersToFigures = (text: string): string =>
  text.replace(/[lIi|\][!]/g, '1').replace(/[Oo]/g, '0').replace(/[Ss]/g, '5');

/** Whether a number is another one with a digit gone: +0 is what is left of +10. */
function isShortOf(read: number, whole: number): boolean {
  const [short, long] = [String(Math.abs(read)), String(Math.abs(whole))];
  return long.length === short.length + 1
    && [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
}

/**
 * The score at the front of a cell. A figure too many is the last stroke of
 * the name, "Conl13", or a bracket, "1542)". The modifier tells which.
 */
function scoreIn(text: string, bonuses: readonly number[], most: number): number {
  const digits = lettersToFigures(text).replace(/\D/g, '');
  /* No score starts with a 0. What is left of one that lost its first digit is not worth guessing from. */
  if (!digits || digits.startsWith('0')) return NaN;
  if (Number(digits) <= most) return Number(digits);
  /* Past 30 when its modifier says so too: homebrew has a Strength of 34. */
  const shorter = [...digits].map((_, i) => digits.slice(0, i) + digits.slice(i + 1));
  const agreed = [digits, ...shorter].find((score) => bonuses.includes(abilityMod(Number(score))));
  const front = Number(digits.slice(0, 2));
  return Number(agreed ?? (front <= most ? front : digits[0]));
}

function cellOf(ability: Ability, text: string, proficiency: number, most: number): Cell {
  /* A 1 can come back as a bracket: "(4 +2 +4". */
  const plain = text.replace(/^[\s:.,]*/, '').replace(/^\((?=\d\s)/, '1');
  const [, front, rest] = /^([^\s+\-(]*)([^]*)$/.exec(plain)!;
  const bonuses = [...lettersToFigures(rest!).matchAll(/([+-]) ?(\d{0,2})|\b\d{1,2}\b(?![+-])/g)];
  const [first, second] = bonuses.map(([whole, plusOrMinus, digits = whole]) => {
    /* No bonus reaches thirty, so the 4 in "+42" is the plus read a second time. */
    const size = digits ? Number(Number(digits) >= 30 ? digits.slice(1) : digits) : NaN;
    return { size, signed: plusOrMinus ? Number(`${plusOrMinus}${size}`) : undefined };
  });
  /* "+3 (16)" has them the other way round. */
  if (!front && first?.signed === abilityMod(second?.size ?? NaN)) {
    return { ability, score: second!.size, modifier: first!.signed!, save: NaN };
  }
  const score = scoreIn(front!, [first?.signed ?? NaN, second?.signed ?? NaN], most);
  /* One that lost its sign is what it should be, whichever that is. */
  const fit = (bonus: typeof first, expected: readonly number[], otherwise: number): number =>
    bonus?.signed ?? expected.find((value) => Math.abs(value) === bonus?.size) ?? otherwise;
  const modifier = fit(first, [abilityMod(score)], NaN);
  const base = Number.isNaN(modifier) ? abilityMod(score) : modifier;
  const save = fit(second, [base, base + proficiency], (second?.size ?? NaN) * (base < 0 ? -1 : 1));
  return { ability, score, modifier, save };
}

/* ---------------- Holding the numbers against each other ---------------- */

/**
 * The score a cell comes to, or null if there is no telling.
 *
 * Two numbers that agree outvote the third. With no save to settle it, a
 * score that lost a digit is rebuilt, and any other is kept.
 */
function settleScore(
  { ability, score, modifier, save }: Cell, proficiency: number, notes: string[],
): number | null {
  const saveFits = (candidate: number): boolean => save === candidate || save === candidate + proficiency;
  /* The two scores that give this modifier, and which of them the one read is with a digit gone. */
  const possible = [2 * modifier + 10, 2 * modifier + 11].filter((candidate) => candidate >= 1);
  const longer = possible.filter((candidate) => isShortOf(score, candidate));
  /* "8 +4 +4" is an 18 that lost its 1, though 8 with a bonus of +5 gives that save too. */
  const isCutShort = longer.length > 0 && save === modifier;
  const isSettled = abilityMod(score) === modifier || (saveFits(abilityMod(score)) && !isCutShort);
  if (Number.isNaN(score) && !possible.length) return null;
  if (!possible.length || isSettled) return score;

  if (Number.isNaN(score) || longer.length || saveFits(modifier)) {
    /* "1" beside +0 is sooner an 11 whose ones ran together than a 10. */
    const rebuilt = longer.find((candidate) => candidate % 11 === 0) ?? longer[0] ?? possible[0]!;
    notes.push(`${ABILITY_NAME[ability]} read as ${Number.isNaN(score) ? 'nothing' : score}, `
      + `but beside ${sign(modifier)} it is ${rebuilt}`);
    return rebuilt;
  }
  notes.push(`${ABILITY_NAME[ability]} reads ${score}, but its modifier is ${sign(modifier)}`);
  return score;
}

/** Whether a save in the table is proficient. One that can't be read is not. */
function settleSave(
  { ability, save }: Cell, modifier: number, proficiency: number, notes: string[],
): boolean {
  const proficient = modifier + proficiency;
  if (save < modifier && isShortOf(save, proficient)) {
    notes.push(`${ABILITY_SHORT[ability]} save read as ${sign(save)}, but beside ${sign(modifier)} `
      + `and a proficiency of +${proficiency} it is ${sign(proficient)}`);
    return true;
  }
  return !Number.isNaN(save) && isProficientSave(ability, save, modifier, proficiency, notes);
}

/** A save is proficient when it beats its modifier. One that fits neither value is said. */
export function isProficientSave(
  ability: Ability, save: number, modifier: number, proficiency: number, notes: string[],
): boolean {
  if (save !== modifier && save !== modifier + proficiency) {
    notes.push(`${ABILITY_SHORT[ability]} save ${sign(save)} is neither ${sign(modifier)} nor `
      + `${sign(modifier + proficiency)}; counted as ${save > modifier ? '' : 'not '}proficient`);
  }
  return save > modifier;
}

export interface TableReading {
  scores: Partial<Record<Ability, number>>;
  /** The abilities whose save is a proficient one, if the table has saves at all. */
  saves: Ability[];
}

/** Everything the table's rows say, with whatever was changed or worked out added to the notes. */
export function readTable(rows: readonly string[], proficiency: number, notes: string[]): TableReading {
  const plain = rows.map(plainRow);
  const whole = plain.join(' ');
  const inOrder = isNumberFirst(whole) ? [whole.replace(NUMBER_FIRST, '$2 $1 ')] : plain;
  /* In a table without one modifier 34 is a Strength of 34. In any other it is "3 (-4)" run together. */
  const most = /[+\-(]|\d{3}/.test(whole) ? 30 : 99;
  const cells: Cell[] = [];
  for (const group of groupsOf(inOrder)) {
    dealOut(group).forEach((text, i) => {
      const cell = cellOf(group.names[i]!, text, proficiency, most);
      const isRead = !Number.isNaN(cell.score) || !Number.isNaN(cell.modifier);
      if (isRead && !cells.some(({ ability }) => ability === cell.ability)) cells.push(cell);
    });
  }

  const reading: TableReading = { scores: {}, saves: [] };
  if (cells.length && cells.every(({ score, save }) => Number.isNaN(score) && Number.isNaN(save))) {
    for (const { ability, modifier } of cells) reading.scores[ability] = Math.max(1, 2 * modifier + 10);
    const scores = cells.map(({ ability }) => `${ABILITY_LABEL[ability]} ${reading.scores[ability]}`);
    notes.push('The scores come from their modifiers, as the lower of the two that fit: '
      + scores.join(', '));
    return reading;
  }

  for (const cell of cells) {
    const score = settleScore(cell, proficiency, notes);
    if (score === null) continue;
    reading.scores[cell.ability] = score;
    if (settleSave(cell, abilityMod(score), proficiency, notes)) reading.saves.push(cell.ability);
  }
  const unread = cells.filter(({ save }) => Number.isNaN(save));
  if (unread.length && unread.length < cells.length) {
    const names = unread.map(({ ability }) => ABILITY_LABEL[ability]).join(', ');
    notes.push(`Could not read the save of ${names}; counted as not proficient`);
  }
  return reading;
}
