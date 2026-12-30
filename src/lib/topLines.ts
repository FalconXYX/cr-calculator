/* The top of a stat block, from the name down to the Challenge line.

   Every publisher lays these lines out its own way, and so does everybody who
   writes up a monster at home. So the top is found first, and each line in it
   is named by its label. What comes out is one value for each field, whatever
   order they stood in, with flavour text and mentions of a field left out. */

import { ABILITIES, CONDITIONS, CREATURE_TYPES, DAMAGE_TYPES, SIZES, SKILLS } from './statblock.ts';
import { ABILITY_NAME, isTableHead, isTableRow, lettersToFigures, readTable } from './abilityTable.ts';
import type { TableReading } from './abilityTable.ts';
import { CR_TABLE } from './crTable.ts';

/* ---------------- The fields and their labels ---------------- */

export type Field =
  | 'Armor Class' | 'Initiative' | 'Hit Points' | 'Speed' | 'Saving Throws' | 'Skills'
  | 'Damage Vulnerabilities' | 'Damage Resistances' | 'Damage Immunities'
  | 'Condition Immunities' | 'Immunities' | 'Senses' | 'Languages'
  | 'Challenge' | 'Proficiency Bonus';

interface FieldRule {
  field: Field;
  /** Every label it goes by, whoever printed it. */
  labels: string;
  /** What its value starts with, which is what tells a label from a word. */
  value: RegExp;
}

const NUMBER = /^\d+(?![A-Za-z])/;
const BONUS = /^[+\-\u2212\u2013]? ?\d/;
/** What a list starts with. It isn't always a type or a condition: "all but force", "damage from spells". */
const LIST = new RegExp(
  `^(?:${[...DAMAGE_TYPES, ...CONDITIONS].join('|')}`
  + '|(?:all|any|damage from|non-?magical|physical|spells?|weapons?)\\b)', 'i',
);

const FIELD_RULES: readonly FieldRule[] = [
  { field: 'Armor Class', labels: 'Armor(?: Class)?|AC', value: NUMBER },
  { field: 'Initiative', labels: 'Init(?:iative|\\.)?', value: BONUS },
  {
    field: 'Hit Points',
    labels: '(?:Max )?(?:Hit ?Points?|HP)(?: Max(?:imum)?)?|Health',
    value: /^(?:\d[\d,]*(?![A-Za-z])|\d+d\d)/,
  },
  {
    field: 'Speed',
    labels: '(?:Walking )?Speed|Spd|Move(?:ment)?',
    value: /^(?:(?:walk|fly|swim|climb|burrow)(?:ing)? )?\d/i,
  },
  {
    field: 'Saving Throws',
    labels: '(?:Proficient )?Sav(?:es?|ing Throws?)(?: Proficienc(?:y|ies))?',
    value: new RegExp(`^(?:proficient in )?(?:[+\\-\u2212\u2013]?\\d+ )?(?:${ABILITIES.map((ability) =>
      `${ability}|${ABILITY_NAME[ability]}`).join('|')})(?![a-z])`, 'i'),
  },
  {
    field: 'Skills',
    labels: 'Skills?(?: Proficienc(?:y|ies))?',
    value: new RegExp(`^(?:[+\\-\u2212\u2013]?\\d+ |[a-z]+ \\()?(?:${SKILLS.map(({ name }) =>
      name).join('|')})`, 'i'),
  },
  {
    field: 'Damage Vulnerabilities',
    labels: '(?:Damage )?(?:Vulnerabilit(?:y|ies)|Vuln\\.)|Vulnerable(?: to)?',
    value: LIST,
  },
  {
    field: 'Damage Resistances',
    labels: '(?:Damage )?(?:Resistances?|Res\\.)|Resistant(?: to)?',
    value: LIST,
  },
  { field: 'Damage Immunities', labels: 'Damage (?:Immunit(?:y|ies)|Imm\\.)', value: LIST },
  { field: 'Condition Immunities', labels: 'Cond(?:ition|\\.) (?:Immunit(?:y|ies)|Imm\\.)', value: LIST },
  { field: 'Immunities', labels: 'Immunit(?:y|ies)|Immune(?: to)?|Imm\\.', value: LIST },
  { field: 'Senses', labels: 'Senses?', value: /^(?:Darkv|Blinds|Tremors|Trues|Passive)/i },
  { field: 'Languages', labels: 'Languages?', value: /^(?!of\b)[A-Z]/i },
  {
    field: 'Challenge',
    labels: 'Challenge(?: Rating)?|CR',
    /* "any CR 9 foe" is a mention, and "CR 1-2: one ash hound" an encounter. */
    value: /^(?:[\dOIlS|]+(?![\w|]|[-\u2013]\d)|[\u00bc\u00bd\u215b])(?! [a-z])/,
  },
  { field: 'Proficiency Bonus', labels: 'Prof(?:iciency|\\.)?(?: Bonus)?|PB', value: BONUS },
];

const kindOf = (field: Field): RegExp => FIELD_RULES.find((rule) => rule.field === field)!.value;

/** The two fields that a top ends on. They are done at the end of their line, or stand beside the name. */
const endsTop = (field: Field): boolean => field === 'Challenge' || field === 'Proficiency Bonus';

/** Any label, with "(AC)" after it if that is there. It may be stuck to its number, "AC15" or "CRO". */
const LABEL = new RegExp(
  `(?<![A-Za-z])(?:${FIELD_RULES.map(({ labels }) => `(${labels})`).join('|')})`
  + '(?: \\((?:AC|HP|CR|PB)\\))?(?=[OIlS|]{0,2}(?![A-Za-z]))',
  'gi',
);

/** What follows a label, without the colon, the dots or the dash that lead to it. */
const valueIn = (text: string): string =>
  text.replace(/^[\s:.=]+/, '').replace(/^[-\u2013] (?=\S)/, '').trimEnd();

/** A word that reads as a label, and what stands between it and the next one. */
interface Match { rule: FieldRule; start: number; end: number; value: string }

/* Most lines have none, which a search finds out sooner. */
const labelMatches = (line: string): Match[] => (line.search(LABEL) < 0 ? [] : [...line.matchAll(LABEL)])
  .map((match, i, all) => {
    /* The pattern has one group for each rule, in the same order. */
    const rule = FIELD_RULES[match.slice(1).findIndex((label) => label !== undefined)]!;
    const end = match.index + match[0].length;
    return { rule, start: match.index, end, value: valueIn(line.slice(end, all[i + 1]?.index)) };
  });

/** A field that says the creature has none of whatever this is, with whichever dash the printer uses. */
export const isNothing = (value: string): boolean => /^(?:[-\u2013\u2014]+|none|n\/a)[,;]?$/i.test(value);

/** A value without the label in front of it, if there is one. */
export function withoutLabel(text: string): string {
  const [label] = labelMatches(text.trim());
  return label?.start === 0 ? valueIn(text.trim().slice(label.end)) : text.trim();
}

/* ---------------- Telling a field from a sentence ---------------- */

/** A full stop that ends something, unlike the ones in "Fly 60 ft. (hover)" and "Str. 16". */
export const STOP = '(?<!(?<![A-Za-z])(?:ft|[Ss]tr|STR|[Dd]ex|DEX|[Cc]on|CON|[Ii]nt|INT|[Ww]is|WIS|[Cc]ha|CHA'
  + '|Prof|Cond|Imm|Res|Vuln|Init))\\.';

/** Flavour text: a sentence with a stop at its end, and small words that no list or name would have. */
const SENTENCE = new RegExp(`^\\W?[A-Za-z].*(?:${STOP}|[!?])(?:\\W?$| [A-Z])`);
const isSentence = (line: string): boolean =>
  SENTENCE.test(line) && (line.match(/(?<![\w'\u2019-])[a-z][a-z'\u2019]+/g) ?? []).length > 1;

/** A sentence after a name, as a trait has: "Immune to Fear. The hound can't be frightened." */
const NAME_AND_SENTENCE = new RegExp(`\\w${STOP} .*\\b[a-z]+ [a-z]`);

/** What stands in front of a field that is only mentioned, "the CR 1 death dog" or "like plate (AC 18)", or
    that is another number, "Temp HP 10" or "Touch AC 12". */
const LEADS_TO_MENTION = new RegExp('(?:\\(|\\b(?:an?|the|its?|this|their|your|at|of|to|as|than|with|by|for'
  + '|from|has|have|is|are|temp(?:orary)?|touch)) ?$', 'i');

/** Whether a line opens an entry or a section, which may take the start of the next one to tell. */
type StartsBody = (line: string, next?: string) => boolean;

/** A line, and whether it is a sentence or opens an entry as far as its shape goes. */
interface Line { text: string; isSentence: boolean; isEntry: boolean }

const isInSmallLetters = ({ text }: Line, { start }: Match): boolean => /[a-z]/.test(text[start]!);

const startsWithNumber = (value: string): boolean => /^\W?[\dOIlS|\u00bc\u00bd\u215b]/.test(value);

const hasItsKind = ({ rule, value }: Match): boolean => isNothing(value) || rule.value.test(value);

/** Whether a line opens with a field, and not with a sentence or a trait that has the same word in it. */
function opensField(line: Line, match: Match, { fields, above }: Top): boolean {
  const { value } = match;
  /* "languages it knew in life" goes on with the line above, and so does "languages fewer, and duller." */
  if (isInSmallLetters(line, match) && (fields.get(match.rule.field) || line.isSentence)) return false;
  if (hasItsKind(match)) {
    /* "Speed 40 ft." is a field whatever follows, but "Speed 60. Once a day it runs" is a trait. */
    if (startsWithNumber(value) && !/^\d+\. /.test(value)) return true;
    return !(line.isEntry && NAME_AND_SENTENCE.test(line.text));
  }
  /* The rest is a value of another kind, or words: "Speed is its best weapon", the heading
     "SAVES AND SENSES", or "Save +3 +4 +2" in the ability table. */
  const isPlainLabel = / [A-Z]|[:=]$/.test(line.text.slice(match.start, match.end + 1));
  const isWords = /^(?:and\b|&)/i.test(value) || (!isPlainLabel && /^[a-z]/.test(value));
  return !line.isEntry && !line.isSentence && !isInSmallLetters(line, match)
    && !isWords && !isTableRow(line.text, above === 'table');
}

/** Whether a label further along names a field too. `opening` is the one that the line opens with. */
function isFieldInside(line: Line, match: Match, opening: Match | undefined): boolean {
  if (line.isSentence || (line.isEntry && !opening)) return false;
  /* One at the end of a line has its value on the next, but not in the heading "Saves and Senses". */
  if (!hasItsKind(match) && !(opening && !match.value)) return false;
  if (isInSmallLetters(line, match) && !(opening && isInSmallLetters(line, opening))) return false;
  const before = line.text.slice(Math.max(0, match.start - 8), match.start);
  return match.rule.field === 'Proficiency Bonus' || !LEADS_TO_MENTION.test(before);
}

/** Beside a name or a type. "Ash Hound (CR 3)" has a rating, "The Gear King" and "Speed Demon" are names. */
const isFieldInTitle = (line: Line, match: Match, isOpening: boolean): boolean =>
  !line.isSentence && hasItsKind(match)
    && (startsWithNumber(match.value) || (isOpening && match.rule.field !== 'Languages'));

/** A label that counts, and the value printed after it. */
interface Label { field: Field; start: number; value: string; isItsKind: boolean }

/** The labels on a line that name a field, each with its value. */
function labelsOn(text: string, top: Top, startsBody: StartsBody): Label[] {
  /* Each field once: "Languages The languages it knew in life". */
  const matches = labelMatches(text)
    .filter(({ rule }, i, all) => all.findIndex((other) => other.rule === rule) === i);
  const [first] = matches;
  if (!first) return [];
  const line: Line = { text, isSentence: isSentence(text), isEntry: startsBody(text) };
  const isTitle = TYPE_LINE.test(text) || (!top.title.length && !top.fields.size && !top.table.length);
  const isFirstWord = !/\w/.test(text.slice(0, first.start));
  const opening = isFirstWord && (isTitle || opensField(line, first, top)) ? first : undefined;

  const counted = matches.filter((match) => {
    if (isTitle) return isFieldInTitle(line, match, match === opening);
    return match === first && isFirstWord ? opening : isFieldInside(line, match, opening);
  });
  return counted.map((match, i) => {
    const value = valueIn(text.slice(match.end, counted[i + 1]?.start));
    return { field: match.rule.field, start: match.start, value, isItsKind: match.rule.value.test(value) };
  });
}

/* ---------------- Labels in a row over their values ---------------- */

/** What stands under each label of such a row, in the 5etools pop-up or in a table. */
const CELLS: Partial<Record<Field, string>> = {
  'Armor Class': '\\d+(?: ?\\([^()\\d]*\\))?',
  Initiative: '[+\\-\u2212\u2013]?\\d+(?: ?\\(\\d+\\))?',
  'Hit Points': '\\d[\\d,]*(?: ?\\([^()]*\\))?',
  Speed: '\\d+(?: ?(?:ft\\.?|feet)(?:,? .*?(?:ft\\.?|feet|\\)))?)?',
  Challenge: '[\\d/]+(?: ?\\([^()]*\\))?',
  'Proficiency Bonus': '\\+?\\d+',
};

/** The lines with such a row and its values set out as one line for each field. */
function withoutLabelRow(lines: readonly string[]): readonly string[] {
  for (const [at, line] of lines.entries()) {
    const labels = labelMatches(line);
    const cells = labels.map(({ rule }) => CELLS[rule.field]);
    /* Each of them once, or a line of a thousand labels makes a pattern too long to compile. */
    if (cells.length < 2 || new Set(cells).size < cells.length || cells.includes(undefined)) continue;

    const values = new RegExp(`^\\s*(${cells.join(')\\s+(')})\\s*$`);
    /* The values wrap when a speed is long. */
    for (let end = at + 2; end <= at + 6; end++) {
      const found = values.exec(lines.slice(at + 1, end).join(' '));
      if (!found) continue;
      const fields = labels.map(({ rule }, i) => `${rule.field} ${found[i + 1]}`);
      return [...lines.slice(0, at), line.slice(0, labels[0]!.start), ...fields, ...lines.slice(end)];
    }
  }
  return lines;
}

/* ---------------- Finding the top ---------------- */

/** "Huge giant, lawful evil", from the size on. "Legendary", "Type:" or the name can stand in front of it. */
const TYPE_LINE = new RegExp(
  `^\\W*(?:\\w+:? ){0,2}?((?:${SIZES.join('|')})\\b.*\\b(?:${CREATURE_TYPES.join('|')}).*)`, 'i',
);

const STARTS_WITH_SIZE = new RegExp(`^\\W*(?:${SIZES.join('|')})\\b`, 'i');

/** The top as printed, sorted into its parts. */
interface Top {
  /** The name, the size and the type. */
  title: string[];
  fields: Map<Field, string>;
  /** The rows of the ability table, without its headings. */
  table: string[];
  /** What the line above belongs to, which a line without a label may go on with. */
  above: Field | 'table' | null;
}

/** Whether the title is over. A rating beside the name is still part of it: the type comes after. */
const isPastTitle = ({ fields, table }: Top): boolean =>
  table.length > 0 || [...fields.keys()].some((field) => !endsTop(field));

/** Goes through the lines until the top is over. `end` is the first line under it. */
function findTop(
  lines: readonly string[], startsBody: StartsBody, notes: string[],
): { top: Top; end: number } {
  const top: Top = { title: [], fields: new Map(), table: [], above: null };
  const width = lines.reduce((widest, line) => Math.max(widest, line.length), 0);
  let end = 0;
  let previous = '';
  for (const [at, line] of lines.entries()) {
    /* A picture gives back blank lines between any two, so they say nothing. */
    if (!line) continue;
    const labels = labelsOn(line, top, startsBody);
    const hasBegun = isPastTitle(top) || (top.fields.size > 0 && !top.title.length);
    if (!labels.length && hasBegun && startsBody(line, lines[at + 1]) && !isTableRow(line, false)) {
      /* "Beware the hound. It never sleeps." is no entry when more of the top comes after it. */
      const near = lines.slice(at).filter(Boolean).slice(0, 7);
      const hasMore = near.some((next, i) =>
        i > 0 && !isRestOf(near[i - 1]!, next) && hasNewField(next, top, startsBody));
      if (!hasMore) break;
      const words = line.split(' ').slice(0, 8);
      /* A heading among them is nothing to speak of. */
      if (words.length > 3) notes.push(`Left out from among the first lines: "${words.join(' ')}\u2026"`);
      continue;
    }

    /* What stands in front of a line's first label belongs above it: "+5; Skills Stealth +6". */
    const text = line.slice(0, labels[0]?.start).trim();
    /* A line that wrapped is as long as the column is wide. */
    const isFull = previous.length + 1 + line.split(' ', 1)[0]!.length > width * 0.8;
    if (/[\p{L}\p{N}]/u.test(text) && fileText(top, text, isFull)) end = at + 1;
    for (const { field, value, isItsKind } of labels) {
      /* The first of two lines counts, unless it was only a heading: "Movement". */
      const known = top.fields.get(field);
      top.above = known && (kindOf(field).test(known) || !isItsKind) ? null : field;
      if (!top.above) continue;
      top.fields.set(field, value);
      end = at + 1;
    }
    previous = line;
  }
  return { top, end };
}

/** Whether a line is the rest of a sentence: "immune to any spell" under "Immutable Form. The golem is". */
const isRestOf = (above: string, line: string): boolean =>
  /^[a-z]/.test(line) && !/[.!?]\W?$/.test(above) && above.split(' ').length > 3;

/** Whether a line has a field that is still to come, or is the first row of the ability table. */
const hasNewField = (line: string, top: Top, startsBody: StartsBody): boolean =>
  (!top.table.length && isTableRow(line, false))
    || labelsOn(line, top, startsBody).some(({ field, isItsKind }) => isItsKind && !top.fields.get(field));

/** Files text that has no label with the title, the table or the field above, and says whether it could. */
function fileText(top: Top, text: string, isFull: boolean): boolean {
  const { above, table, title, fields } = top;
  const field = above === 'table' ? null : above;
  const value = (field && fields.get(field)) ?? '';
  /* "Animal" over "Handling +5" is one name. A list of damage goes on with its own kind. */
  const isSplit = isFull && field !== null && !endsTop(field) && kindOf(field) !== LIST;
  const goesOn = field !== null && value.length < LONGEST_VALUE && !isSentence(text)
    && (isUnfinished(field, value, text) || isSplit);
  const isMoreSaves = goesOn && field === 'Saving Throws'
    && (!value || stopsShort(value) || BONUS.test(text));
  const typeLine = TYPE_LINE.exec(text)?.[1];
  top.above = null;
  if (isTableHead(text)) top.above = 'table';
  else if (isTableRow(text, above === 'table') && !isMoreSaves) {
    table.push(text);
    top.above = 'table';
  } else if (!isSentence(text) && (typeLine || !isPastTitle(top))) {
    /* The name can stand in front of the type, but "Type:" is none. */
    if (typeLine && !title.length && !text.includes(':')) title.push(text.slice(0, -typeLine.length));
    title.push(typeLine ?? text);
  } else if (goesOn) {
    fields.set(field, valueIn(`${value} ${text}`));
    top.above = field;
  } else return false;
  return true;
}

/** No list is longer than this, and what goes on past it is something else. */
const LONGEST_VALUE = 600;

/** Whether a value stops in the middle: at a comma, a sign or an "and", or at the 5 of "+4 Dex, +5". */
const STOPS_SHORT = /(?:[,+\-\u2212\u2013]|\band)$|^[+\-\u2212\u2013]?\d+ [a-z].*\d$/i;
const stopsShort = (value: string): boolean => !isNothing(value) && STOPS_SHORT.test(value);

/** Whether a field has more to come: it stops in the middle, or the next line is its own kind of value. */
function isUnfinished(field: Field, value: string, next: string): boolean {
  if (!value || stopsShort(value) || /^[a-z:(+\-\u2212\u2013]/.test(next)) return true;
  /* Any word at all could be a language, so there its kind tells nothing. */
  return field !== 'Languages' && kindOf(field).test(next);
}

/** Where a second block pasted under the first begins, with its name and its type line. */
function secondBlockAt(lines: readonly string[]): number {
  /* A look at its letters rules most lines out, which keeps a long paste fast. */
  const having = (field: Field, letters: RegExp): boolean[] => lines.map((line) => letters.test(line)
    && labelMatches(line).some(({ rule, value }) => rule.field === field && rule.value.test(value)));
  const armor = having('Armor Class', /^\W*A/i);
  const health = having('Hit Points', /H/i);
  const hasHealth = (at: number): boolean => health.slice(at, at + 6).includes(true);
  /* A web or a companion in a trait has "AC 12, HP 10" too, but no scores under it. */
  const hasScores = (at: number): boolean => lines.slice(at, at + 12).some((line) => isTableRow(line, false));

  const first = armor.findIndex((is, at) => is && hasHealth(at));
  const own = health.indexOf(true, first);
  const second = armor.findIndex((is, at) => is && at > own && hasHealth(at) && hasScores(at));
  if (first < 0 || second < 0) return lines.length;
  const typeLine = [1, 2, 3, 4].map((up) => second - up).find((at) => STARTS_WITH_SIZE.test(lines[at]!));
  return typeLine === undefined ? second : lines.slice(0, typeLine).map(Boolean).lastIndexOf(true);
}

/* ---------------- Checking the fields ---------------- */

/** The rating a Challenge line starts with, or '' if it can't be read. */
const ratingIn = (line: string): string =>
  lettersToFigures(/^[\dOIlS|]+(?:\/[\dOIlS|]+)?(?![A-Za-z])/.exec(line)?.[0] ?? '');

/** What the Challenge line says. Experience says it a second time, for when it can't be read. */
function checkRating({ title, fields }: Top, notes: string[]): void {
  const line = (fields.get('Challenge') ?? '')
    .replace('\u00bd', '1/2').replace('\u00bc', '1/4').replace('\u215b', '1/8');
  const printed = ratingIn(line);

  const [, after, before] = /XP ?([\d,]+)|(?<![\d,])([\d,]+) ?XP/i.exec(`${line} ${title.join(' ')}`) ?? [];
  const experience = Number((after ?? before ?? '').replace(/,/g, ''));
  const implied = CR_TABLE.find(({ xp }) => experience > 0 && xp === experience)?.cr;
  if (implied && implied !== printed) {
    notes.push(`${experience.toLocaleString('en-US')} XP is CR ${implied}, `
      + `but Challenge reads ${printed || 'nothing'}`);
  }
  const rating = printed || implied;
  if (rating) fields.set('Challenge', rating);
  else fields.delete('Challenge');
}

/** The bonus to hold the saves against. One that is no bonus is dropped, and the rating gives it. */
function checkProficiency({ fields }: Top): number {
  const printed = /^\+? ?([2-9]|1[0-2])\b/.exec(fields.get('Proficiency Bonus') ?? '')?.[1];
  if (printed) fields.set('Proficiency Bonus', printed);
  else fields.delete('Proficiency Bonus');
  return Number(printed ?? proficiencyFor(fields.get('Challenge') ?? ''));
}

/** A rating's bonus. Every fraction has CR 0's, and anything past the table CR 30's. */
export function proficiencyFor(rating: string): number {
  const value = rating.includes('/') ? 0 : Math.min(Number(rating), 30);
  return CR_TABLE.find(({ v }) => v === value)!.prof;
}

/** "14 + the spell's level": a summon keeps the number that is printed, and the rest is said. */
function checkSummon({ fields }: Top, notes: string[]): void {
  for (const field of ['Armor Class', 'Hit Points'] as const) {
    const [, number, more] = /^(\d+) (\+ .*?)(?= \(|$)/.exec(fields.get(field) ?? '') ?? [];
    if (number) notes.push(`${field} is ${number} ${more}; only the ${number} is kept`);
  }
}

/* ---------------- The whole pass ---------------- */

export interface TopReading extends TableReading {
  title: string[];
  /** The value printed for each field that was found. */
  fields: ReadonlyMap<Field, string>;
  /** Everything under the top, as it came. */
  body: string;
  /** Every value that was changed or worked out, for "Does not add up". */
  notes: string[];
}

/** What the top of a text says, and the rest of it left alone. */
export function readTop(text: string, startsBody: StartsBody): TopReading {
  const all = withoutLabelRow(text.split('\n').map((line) => line.trim()));
  const lines = all.slice(0, secondBlockAt(all));
  const notes: string[] = [];
  if (lines.length < all.length) {
    notes.push('A second stat block starts further down; only the first was read');
  }

  const { top, end } = findTop(lines, startsBody, notes);
  checkRating(top, notes);
  const proficiency = checkProficiency(top);
  checkSummon(top, notes);
  const abilities = readTable(top.table, proficiency, notes);
  return { title: top.title, fields: top.fields, ...abilities, body: lines.slice(end).join('\n'), notes };
}
