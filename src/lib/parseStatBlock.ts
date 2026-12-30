/* Reading a stat block out of whatever text someone pasted.

   The text comes from anywhere: Homebrewery, GM Binder, D&D Beyond, a
   screenshot run through OCR. So the first thing that happens is that the
   dressing comes off — blockquote markers, markdown bold, table pipes — and
   what is left is read with patterns loose enough to cope with the rest.

   Nothing here guesses quietly. A number that cannot be found is reported
   missing and a number that fails a cross-check is reported doubtful, because
   the block lands in the editor for correcting and a wrong number that says
   nothing is worse than a gap that does. */

import {
  ABILITIES, ABILITY_SHORT, ALIGNMENTS, CONDITIONS, CREATURE_TYPES, DAMAGE_TYPES,
  SIZES, SKILLS,
  HIT_DIE, abilityMod, defaultStatBlock, hitDice, sign,
} from './statblock.ts';
import type {
  Ability, ActionKind, Entry, EntrySection, SizeId, StatBlock,
} from './statblock.ts';
import { ABILITY_NAME, abilityNamed, isProficientSave } from './abilityTable.ts';
import { STOP, isNothing, proficiencyFor, readTop } from './topLines.ts';
import type { Field } from './topLines.ts';
import { TRAITS } from './traits.ts';

/** The names entries go by most often: the open catalogue's commonest, and the calculator's traits. */
const KNOWN_NAMES: readonly string[] = [
  'Multiattack', 'Bite', 'Rend', 'Spellcasting', 'Magic Resistance', 'Legendary Resistance', 'Amphibious',
  'Claw', 'Pounce', 'Pack Tactics', 'Fire Breath', 'Spider Climb', 'Slam', 'Shape-Shift', 'Gore', 'Hooves',
  'Lightning Breath', 'Cold Breath', 'Water Breathing', 'Acid Breath', 'Tail', 'Parry', 'Diabolical Restoration',
  'Swallow', 'Ram', 'Flyby', 'Swarm', 'Beak', 'Constrict', 'Longbow', 'Divine Aid', 'Hold Breath', 'Sting',
  'Nimble Escape', 'Poison Breath', 'Incorporeal Movement', 'Illumination', 'Leap', 'Sunlight Sensitivity',
  'Web Walker', 'Death Burst', 'Talons', 'Demonic Restoration', 'Invisibility', 'Bites', 'Tentacle',
  'Frightful Presence', 'Sleep Breath', 'Repulsion Breath', 'Guiding Light', 'Slowing Breath', 'Weakening Breath',
  'Paralyzing Breath', 'Ice Walk', 'Shortsword', 'Fire Aura', 'Teleport', 'Scimitar', 'Amorphous', 'Javelin',
  'Scratch', 'Immutable Form', 'Siege Monster', 'Pseudopod', 'Heavy Crossbow', 'Regeneration',
  ...TRAITS.map((t) => t.name),
];
const isKnownName = (name: string): boolean =>
  KNOWN_NAMES.some((known) => known.toLowerCase() === name.toLowerCase());

export interface ParseReport {
  /** Read straight off the text. */
  took: string[];
  /** Read, but something about it does not add up. */
  unsure: string[];
  /** Not found at all, and left at its default. */
  missing: string[];
}

export interface ParseResult {
  block: StatBlock;
  report: ParseReport;
}

/* ---------------- Taking the dressing off ---------------- */

/**
 * Whatever was pasted, reduced to plain lines.
 *
 * Homebrewery wraps everything in blockquotes and markdown; D&D Beyond and
 * most OCR give the words with odd spacing. Both end up here as the same
 * thing, which is what lets one set of patterns read either.
 */
export function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    /* Every space that is not a space. A non-breaking space is what you get
       from a PDF, from Google Docs, from Word and from most HTML, and the
       patterns below are written with a literal ' ' between a label and its
       number — so "Armor Class\u00a015" matched nothing at all and the
       armour class and hit points of practically every pasted block were
       lost. Zero-width characters are deliberately not in this list: folding
       one to a space would insert a word break that was never there. */
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    /* The British spelling, so that the label need only be known in one. */
    .replace(/\b(armo)ur(?= ?(?:class|[:=]? ?\d))/gi, '$1r')
    /* Old-style figures draw a zero as a small round o, and recognition reads
       it as the letter: "6o-foot cone", "range 200/o", "Challenge o (10 XP)".
       Only where it touches a number standing on its own, or stands where a
       rating goes, is an o a zero: a word never ends on a digit and an o, and
       "H2O" is a word. */
    .replace(/(?<=(?:^|[^A-Za-z0-9])\d+\/?)[oO]+(?![A-Za-z])/gm, (o) => '0'.repeat(o.length))
    .replace(/\b(Challenge|CR)([ \t]+)[oO](?=[\s(]|$)/g, '$1$20')
    /* An HTML tag becomes a line break rather than nothing, so that
       "</h4><p>" leaves the label and its value on separate lines where they
       can still be paired. The required letter after "<" is what keeps this
       off a stray bracket and off "< 5 ft.". */
    .replace(/<\/?(?:[a-z][a-z0-9]*)(?:\s[^<>]*)?\/?>/gi, '\n')
    /* Homebrewery's blockquote gutter, and markdown headings. */
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '')
    /* A rule drawn in characters at the head of a line. Homebrew templates
       open the defence line with a dash or an underscore, and recognition
       returns the frame around a card as one too — "_ AC 18 (frozen hide)"
       matched no pattern at all, because every one of them is anchored to
       the start of a line and `\s` does not cover an underscore. A dash
       sitting alone on its line is left alone: that is a field saying the
       creature has none of whatever it is. */
    .replace(/^[ \t]*[_\u2013\u2014\u2022\u00b7]+[ \t]+(?=\S)/gm, '')
    /* Homebrewery v3's own dressing: column breaks, and the brace tokens that
       open and close a styled block. The TOKENS go, not the lines they sit
       on — wrapping one action in a note is ordinary practice, and dropping
       the line would take the action with it. */
    .replace(/^[ \t]*:{3,}[ \t]*$/gm, '')
    .replace(/^[ \t]*\\column[ \t]*$/gm, '')
    .replace(/\{\{[a-zA-Z0-9,:#_-]*[ \t]?/g, '')
    .replace(/\}\}/g, '')
    .replace(/[ \t]*::[ \t]*/g, ' ')
    /* A markdown table's separator row carries no words. */
    .replace(/^[ \t]*\|?[ \t]*(?::?-{2,}|:-:).*$/gm, '')
    .replace(/^[ \t]*_{3,}[ \t]*$/gm, '')
    .replace(/\|/g, '  ')
    /* Bold and italic markers, longest first so *** does not leave a *. */
    .replace(/\*{1,3}/g, '')
    .replace(/(^|\s)_(\S)/g, '$1$2')
    .replace(/(\S)_(?=[\s,;)]|$)/g, '$1')
    /* A letter standing in for a digit. Recognition reads 0 as o or O, 1 as
       l or I and 5 as S, so "Speed 4o ft." loses its speed silently — the
       parser reports that it read everything and the number is simply wrong,
       which is worse than reporting nothing at all. Only inside a short
       token holding nothing but these letters and digits, and only where a
       digit is already there, so an ordinary word is never touched. */
    .replace(/\b[0-9oOlIS]{1,4}\b/g, (tok) => (/[0-9]/.test(tok) && /[oOlIS]/.test(tok)
      ? tok.replace(/[oO]/g, '0').replace(/[lI]/g, '1').replace(/S/g, '5')
      : tok))
    .replace(/[–—]/g, '–')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Does this look like a stat block at all, or did somebody paste a recipe? */
export function looksLikeStatBlock(text: string): boolean {
  const { fields, scores } = readTop(normalize(text), startsBody);
  const signals = (['Armor Class', 'Hit Points', 'Speed', 'Challenge'] as const)
    .map((field) => /^\d/.test(fields.get(field) ?? ''));
  return [...signals, Object.keys(scores).length > 0].filter(Boolean).length >= 2;
}

/* ---------------- Small readers ---------------- */

const first = (text: string, re: RegExp): string | null => re.exec(text)?.[1] ?? null;

const firstNumber = (text: string, re: RegExp): number | null => {
  const found = first(text, re);
  if (found === null) return null;
  const n = Number(found.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** A bonus as printed. An en dash or a true minus sign is a minus too. */
const signed = (text: string): number => Number(text.replace(/[\u2212\u2013]/g, '-').replace(/\s+/g, ''));

/** "19d12 + 133", taken apart. */
function diceIn(formula: string): { count: number; die: number; bonus: number } | null {
  const [, count, die, bonus = '0'] =
    /(\d+)\s*d\s*(\d+)\s*([+\-\u2013\u2212]\s*\d+)?/i.exec(formula) ?? [];
  return count === undefined ? null : { count: Number(count), die: Number(die), bonus: signed(bonus) };
}

/** The average of "19d12 + 133", as the books round it: down. */
export function diceAverage(formula: string): number | null {
  const dice = diceIn(formula);
  return dice && Math.max(1, Math.floor((dice.count * (dice.die + 1)) / 2) + dice.bonus);
}

/** One name on a Saving Throws or Skills line. The bonus is null where only names are listed. */
interface Listed { name: string; bonus: number | null; isPlusProficiency: boolean }

/** The names on such a line, however it sets them: "Dex +4", "Dex: 4", "Dex (+4)", "+4 Dex" or "Dex". */
function listedIn(line: string): Listed[] {
  const bonus = '(?<bonus>[+\\-\u2212\u2013]? ?\\d+)';
  const item = /^[+\-\u2212\u2013]?\d/.test(line)
    ? new RegExp(`${bonus} (?<name>[A-Z][A-Z ]*)`, 'gi')
    : new RegExp(`(?<name>[A-Z][A-Z ]*?)(?:[\\s:(]*${bonus}(?<plus> ?plus)?|(?=[,;.&/]| and |$))`, 'gi');
  return [...line.matchAll(item)].map(({ groups }) => ({
    name: groups!.name!.replace(/^ ?(?:(?:and|proficient in) )*/i, '').trim(),
    bonus: groups!.bonus === undefined ? null : signed(groups!.bonus),
    isPlusProficiency: groups!.plus !== undefined,
  }));
}

/* ---------------- Entries ---------------- */

interface Heading {
  re: RegExp;
  /** The same words with everything but letters taken out, for a near match. */
  keys: string[];
  section: EntrySection;
  kind?: ActionKind;
}

const HEADINGS: Heading[] = [
  { re: /^legendary actions?$/i, keys: ['legendaryaction', 'legendaryactions'], section: 'legendary' },
  { re: /^lair actions?$/i, keys: ['lairaction', 'lairactions'], section: 'lair' },
  { re: /^bonus actions?$/i, keys: ['bonusaction', 'bonusactions'], section: 'action', kind: 'bonus' },
  { re: /^reactions?$/i, keys: ['reaction', 'reactions'], section: 'action', kind: 'reaction' },
  { re: /^actions?$/i, keys: ['action', 'actions'], section: 'action', kind: 'action' },
  {
    re: /^(?:traits?|features?|abilities|special (?:traits|abilities))$/i,
    keys: ['trait', 'traits', 'features', 'abilities', 'specialtraits', 'specialabilities'],
    section: 'trait',
  },
];

/** Whether two words differ by at most one letter added, dropped or changed. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let slips = 0;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i++; j++; continue; }
    if (++slips > 1) return false;
    if (short.length === long.length) i++;
    j++;
  }
  return slips + (long.length - j) + (short.length - i) <= 1;
}

/** Whether two words differ only in one place, where both have a letter drawn as a single stroke: l, i, 1, | or !. */
function strokeSlip(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let slips = 0;
  for (let k = 0; k < a.length; k++) {
    if (a[k] === b[k]) continue;
    if (!'li1|!'.includes(a[k]!) || !'li1|!'.includes(b[k]!) || ++slips > 1) return false;
  }
  return slips === 1;
}

/** How many letters added, dropped or changed it takes to turn one word into another. */
function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

const ALIGNMENT_WORDS = ['Lawful', 'Chaotic', 'Neutral', 'Unaligned'];
const META_WORDS = [...SIZES, ...CREATURE_TYPES, ...ALIGNMENT_WORDS, 'Swarm'];

/** A size, type or alignment word a letter out, or two for the alignment words, which are few and unlike each other. */
function metaWord(word: string): string {
  const low = word.toLowerCase();
  if (META_WORDS.some((w) => w.toLowerCase() === low)) return word;
  return META_WORDS.find((w) => w.length >= 5 && near(low, w.toLowerCase()))
    ?? ALIGNMENT_WORDS.find((w) => edits(low, w.toLowerCase()) <= 2)
    ?? word;
}

/**
 * Which section a line announces, if it announces one.
 *
 * Headings are printed in small capitals, and small capitals are what optical
 * recognition is worst at: "BONUS ACTIONS" came back as "Bonus AcTioNns".
 * Miss it and every bonus action is filed as an action. One wrong letter is
 * still plainly the heading — two would be a guess, so one is all that is
 * allowed, and only on a line short enough to be a heading in the first place.
 */
function headingFor(line: string): Heading | null {
  const trimmed = line.trim();
  const exact = HEADINGS.find((h) => h.re.test(trimmed));
  if (exact) return exact;
  const key = trimmed.toLowerCase().replace(/[^a-z]/g, '');
  if (!key || key.length > 20 || trimmed.length > 24) return null;
  return HEADINGS.find((h) => h.keys.some((k) => near(key, k))) ?? null;
}

/**
 * "Pack Tactics. The wolf has Advantage…" split into its name and its body.
 *
 * The name is short, ends in a full stop or a colon, and does not run past a
 * clause — which is what keeps the first sentence of an unnamed paragraph
 * from being mistaken for one.
 */
const ENTRY = new RegExp(`^([A-Z][^.\\n]{0,58}?)\\s*(?:${STOP}|:)\\s+([\\s\\S]+)$`);

/**
 * A line that starts an entry of its own: a short name, then a full stop.
 *
 * Optical recognition gives one line per line of the picture and no blank
 * lines at all, so a whole action list arrives as a single paragraph. The
 * full stop is what makes this safe — a stat block names its entries
 * "Multiattack." but writes its clauses "Hit:" and "Failure:", so requiring
 * the stop keeps the halves of an attack line from each becoming an action.
 */
const ENTRY_START = new RegExp(`^([A-Z][^.\\n]{0,58}?)${STOP}\\s+\\S`);

/**
 * How short a line has to be, against the longest in its block, to have
 * ended on purpose rather than because it ran out of column.
 *
 * Three quarters. A wrapped line gives up its last word when the next one
 * will not fit, so the ragged edge of a justified-left column sits a word
 * short of the longest line — call it a tenth, and more for a column of long
 * words. A heading or a closing line is usually far shorter than that.
 */
const SHORT_LINE = 0.75;

/**
 * An entry whose name has no full stop after it.
 *
 * A great many homebrew templates set the name in bold and let the sentence
 * run straight on from it — "Deathly Grip The Frostfallen can grapple…" —
 * and bold is the first thing lost to a screenshot or a plain-text copy. With
 * no stop to find, every entry in such a block went unread: not mangled,
 * absent.
 *
 * What marks the join instead is the word after it. The body of an entry
 * opens the way a sentence opens, and the openers are a short list. So the
 * name is the longest run of name-shaped words that still leaves one of them
 * standing next — longest, because the quantifier is greedy and gives ground
 * only where the word after will not do, which is what stops "Aura of Bitter
 * Cold" from swallowing the "The" that follows it.
 *
 * Deliberately case-sensitive. A body begins a sentence, so its first word is
 * capitalised; matching lower case too would let a line wrapping mid-phrase
 * — "…Frightened of the / Death Warden until the end of its next turn" —
 * name an entry Death Warden.
 */
const SMALL_WORD = "of|the|and|or|a|an|in|on|to|from|with|for";
const NAME_WORD = `(?:[A-Z][A-Za-z'’-]*|${SMALL_WORD})`;
const OPENER = [
  'The', 'A', 'An', 'It', 'Its', 'This', 'That', 'These', 'Those',
  'Each', 'Every', 'Any', 'All', 'Both', 'One',
  'When', 'Whenever', 'While', 'If', 'Once', 'As', 'At', 'On', 'After', 'Before', 'Until',
  'Melee', 'Ranged', 'MWA', 'RWA', 'MSA', 'RSA',
  'Trigger', 'Response', 'Hit', 'Miss', 'Failure', 'Success',
  'Make', 'Roll', 'Attack', 'Creature', 'Creatures',
  'Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma',
].join('|');
const BARE_NAME = new RegExp(
  `^([A-Z][A-Za-z'’-]*(?:[ \\t]+${NAME_WORD}){0,4}(?:[ \\t]*\\([^)]{1,30}\\))?)`
  + `[ \\t]+(?=(?:${OPENER})\\b)`,
);

/**
 * A word that opens the body, picked up as the tail of the name in front.
 *
 * "Claw MWA: +10, 10 ft." is an attack called Claw, and "Desperate Clutch
 * Trigger: A creature…" a reaction called Desperate Clutch — in both the
 * colon belongs to the body's first word rather than to the name.
 *
 * Kept to this short list of words no entry is ever called. The general form
 * of this rule — prefer whatever a bare reading made of the same line —
 * renamed some two hundred entries across the catalogue that were already
 * right, and "Response" alone costs two more, so it is not here either.
 *
 * Case-blind, because the AI reader strips the same words from names a model
 * hands back, and a model writes names in capitals as readily as not.
 */
export const BODY_TAIL = /\s+(?:MWA|RWA|MSA|RSA|Trigger)$/i;

/**
 * An entry that is an action, in a block that never said so.
 *
 * Some templates separate the traits from the actions with a drawn rule and
 * no heading at all, which leaves a creature's whole attack routine filed as
 * traits — and a trait deals no damage, so the offensive half of the rating
 * comes out at nothing. The giveaway is a Multiattack, or a body that opens
 * the way an attack opens.
 */
const ACTIONISH = /^(?:Multiattack|Multi-attack)$/i;
const ATTACK_BODY = /^(?:MWA|RWA|MSA|RSA)\b|^(?:Melee|Ranged)\s+(?:Weapon\s+|Spell\s+)?Attack\b|\bAttack Roll:/i;

/** A line that finished what it was saying. */
const SENTENCE_END = /[.!?:][)"'\u201d\u2019]?\s*$/;

/** Words that open a clause rather than name an entry: "Hit: 7 (1d8 + 3)", though "Hit and Run" is a name. */
const CLAUSE = new RegExp(
  '^(?:(?:Hit|Miss|Failure|Success|Trigger|Response)\\b[^.]*:'
  + '|(?:Melee|Ranged|At Will|Roll(?: an?)? \\d*d\\d+|The|If|On|While|When|Each|Whenever)\\b)', 'i',
);

/** What opens a sentence, before a small letter: "It never sleeps." is one, "A Thousand Cuts." a name. */
const SENTENCE_START = /^(?:It|Its|An?|This|These|Those|They) [a-z]/;

/** Whether it can be a name: six words at most, without the limit in "Legendary Resistance (3/Day)". */
const isName = (text: string): boolean =>
  !SENTENCE_START.test(text) && text.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).length <= 6;

/** The name a line opens an entry with, or null if it opens none. */
function entryName(line: string): string | null {
  const name = (ENTRY_START.exec(line) ?? BARE_NAME.exec(line))?.[1];
  return name && isName(name) && !CLAUSE.test(line) ? name : null;
}

const endsInBracket = (line: string): boolean => /\([^()]*$/.test(line);

/** A line, with the next one if it stops in a bracket: "Legendary Resistance (3/Day, or 4/Day in". */
const withBracket = (line: string, next = ''): string => (endsInBracket(line) ? `${line} ${next}` : line);

/** A heading, or a line that opens an entry, even with a colon after its name. The top is over there. */
function startsBody(line: string, next?: string): boolean {
  const start = withBracket(line, next);
  return headingFor(line) !== null
    || entryName(start) !== null || entryName(start.replace(/ ?:/, '')) !== null;
}

/** A line that opens an entry so plainly that it starts one whatever the line above ended on. */
const NAME_AND_STOP =
  `^[A-Z][A-Za-z'’-]*(?:[ \\t]+${NAME_WORD}){0,4}(?:[ \\t]*\\([^)]{1,40}\\))?\\.[ \\t]+`;
const ATTACK = `Melee|Ranged|Trigger|(?:${Object.values(ABILITY_NAME).join('|')})[ \\t]+Saving[ \\t]+Throw`;
const STRONG_START = new RegExp(`${NAME_AND_STOP}(?:${ATTACK}|While|The|If|When|Each)\\b`);
/* After a comma only an attack, a save or a well-known name will do: "Prone. The target…" goes on. */
const ATTACK_START = new RegExp(`${NAME_AND_STOP}(?:${ATTACK})\\b`);

/**
 * One paragraph split at whatever lines inside it begin a new entry.
 *
 * Lines that do not begin one are joined onto the entry above, which is what
 * puts a wrapped sentence back together.
 */
function splitEntries(block: string): string[] {
  const lines: string[] = [];
  for (const raw of block.split('\n')) {
    const line = raw.trim();
    if (line) lines.push(line);
  }

  /* How wide this block runs.

     A line that wrapped stops at the column edge, so it is about as long as
     every other wrapped line around it. A line that stops well short of that
     edge stopped because it was meant to: it is a heading, or the last line
     of a paragraph. With no blank lines to go on — and optical recognition
     never gives any — the width is the only thing left that still says where
     one paragraph ended and the next began. */
  let widest = 0;
  for (const line of lines) widest = Math.max(widest, line.length);
  const deliberate = (line: string): boolean => line.length < widest * SHORT_LINE;

  const out: string[] = [];
  /* Whether the line before this one finished what it was saying.
     A name only begins an entry where the line above it came to a stop.
     Without that, a sentence that wrapped mid-phrase started one of its own:
     "…within 10ft of the Death / Warden. Hit: 12 (2d8+3)…" put an action
     called Warden into the list, and "…from the Material / Plane or vice
     versa. If doing so…" added one called Plane or vice versa. Both read as a
     capitalised name followed by a full stop, because that is exactly what
     they are — the difference is entirely in what came before them. */
  let closed = true;
  let previous = '';
  for (const [at, line] of lines.entries()) {
    const name = entryName(withBracket(line, lines[at + 1]));
    /* A full stop read as a comma, or a spell list that never had one, still ends before "Slam. Melee…". */
    const after = (/\)$/.test(previous) && STRONG_START.test(line))
      || (/,$/.test(previous) && (ATTACK_START.test(line) || isKnownName(name ?? '')));
    const starts = name !== null && (closed || after);
    if (starts || !out.length) out.push(line);
    else out[out.length - 1] += ` ${line}`;
    closed = !endsInBracket(line) && (SENTENCE_END.test(line) || deliberate(line));
    previous = line;
  }
  return out;
}

/** One pattern matching any heading, for finding them mid-paragraph. */
const HEADING_LINE = new RegExp(
  `^[ \t]*(${HEADINGS.map((h) => h.re.source.replace(/^\^|\$$/g, '')).join('|')})[ \t]*$`,
  'gim',
);

function readEntries(body: string, report: ParseReport): Record<EntrySection, Entry[]> {
  /* A heading does not always get a blank line to itself — Homebrewery puts
     "### Actions" hard against the trait above it — so one is given here.
     Without it the heading is swallowed into the trait's text and everything
     below stays filed as a trait. */
  const spaced = body.replace(HEADING_LINE, '\n\n$1\n\n');
  const entries: Record<EntrySection, Entry[]> = {
    trait: [], action: [], legendary: [], lair: [],
  };
  let section: EntrySection = 'trait';
  let kind: ActionKind = 'action';
  /* Whether a heading has said which section we are in. Until one has, an
     attack is allowed to say so for itself. */
  let told = false;
  let id = 0;
  let unnamed = 0;

  for (const raw of spaced.split(/\n{2,}/)) {
    const block = raw.trim();
    if (!block) continue;

    const heading = headingFor(block);
    if (heading) {
      section = heading.section;
      kind = heading.kind ?? 'action';
      told = true;
      continue;
    }
    /* A heading can share a line with what follows it when the blank line
       between them was lost, which OCR does constantly. */
    const firstLine = block.split('\n')[0]?.trim() ?? '';
    const lead = headingFor(firstLine);
    if (lead) {
      section = lead.section;
      kind = lead.kind ?? 'action';
      told = true;
      const rest = block.slice(firstLine.length).trim();
      if (!rest) continue;
      for (const piece of splitEntries(rest)) pushEntry(piece);
      continue;
    }
    for (const piece of splitEntries(block)) pushEntry(piece);
  }

  function pushEntry(block: string): void {
    const flat = block.replace(/\n/g, ' ');
    const found = ENTRY.exec(flat);
    /* A colon is not a full stop. "At Will: Detect Magic, Disguise Self" is
       the second half of a Spellcasting entry, not an action called At Will;
       so is a spell list's level heading, and so is "Failure:". Where the
       section already holds something, a colon-named paragraph belongs to it.
       A full stop still names an entry, because that is how a stat block
       announces one. */
    const colonNamed = Boolean(found) && /^[A-Z][^.\n]{0,58}?:/.test(flat);
    const m = !found || !isName(found[1]!) || (colonNamed && entries[section].length) ? null : found;

    let name = m?.[1];
    let body = m?.[2];
    /* Nothing with a stop or a colon in front of it — but the name may still
       be there, with the sentence running straight on from it. */
    if (name === undefined) {
      const bare = BARE_NAME.exec(flat);
      if (bare) {
        name = bare[1];
        body = flat.slice(bare[0].length);
      }
    }

    if (name === undefined || body === undefined) {
      /* Prose with no name in front of it — a legendary action preamble, or a
         paragraph that belongs to whatever came before. */
      const list = entries[section];
      const previous = list[list.length - 1];
      if (previous) previous.text = `${previous.text}\n\n${block.trim()}`;
      /* The sentence that opens a legendary section — "The empty swarm can
         take 2 legendary actions, choosing from the options below" — is the
         one paragraph that is meant to have no name. It belongs to the block
         rather than to any entry, and the count has already been read out of
         it, so it is neither filed nor complained about. */
      else if (!(section === 'legendary' && /legendary action/i.test(block))) unnamed += 1;
      return;
    }
    /* "Spelicasting" is an l read as an i, and Vibe Check finds a routine only by its name; any other near miss is a real name like Bounce. */
    const base = name.replace(/\s*\([^)]*\)/g, '').trim();
    const lower = base.toLowerCase();
    const known = base.length >= 6 && !isKnownName(base)
      ? KNOWN_NAMES.find((k) => strokeSlip(lower, k.toLowerCase())) : undefined;
    if (known) name = name.replace(base, known);
    if (!told && section === 'trait' && (ACTIONISH.test(name.trim()) || ATTACK_BODY.test(body.trim()))) {
      section = 'action';
      kind = 'action';
    }

    entries[section].push({
      id: `p${id++}`,
      /* "Claw MWA: +10, 10 ft." names the attack Claw; the abbreviation is
         the opening of its body, which happens to carry the colon. */
      name: name.trim().replace(BODY_TAIL, ''),
      text: body.trim(),
      ...(section === 'action' ? { kind } : {}),
    });
  }

  if (unnamed) report.unsure.push(`${unnamed} paragraph${unnamed === 1 ? '' : 's'} had no name in front and could not be filed`);
  return entries;
}

/* ---------------- The whole thing ---------------- */

/** The names on a Saving Throws line whose save is a proficient one. */
function listedSaves(
  line: string, mods: Record<Ability, number>, proficiency: number, notes: string[],
): Ability[] {
  const listed = listedIn(line).filter(({ name }) => abilityNamed(name));
  if (line && !listed.length && !isNothing(line)) notes.push(`Could not read the saves in "${line}"`);
  const hasBonuses = listed.some(({ bonus }) => bonus !== null);
  return ABILITIES.filter((ability) => {
    const save = listed.find(({ name }) => abilityNamed(name) === ability);
    if (!save) return false;
    const short = ABILITY_SHORT[ability];
    if (save.bonus === null) {
      /* A line of names alone says it in so many words. On one with bonuses, this name lost its own. */
      if (hasBonuses) notes.push(`Could not read the ${short} save; counted as not proficient`);
      return !hasBonuses;
    }
    if (save.isPlusProficiency) return true;
    /* Some sheets list all six, so a bonus has to beat the modifier. */
    if (save.bonus === mods[ability] && listed.length < ABILITIES.length) {
      notes.push(`${short} save ${sign(save.bonus)} is no more than its modifier; counted as not proficient`);
    }
    return isProficientSave(ability, save.bonus, mods[ability], proficiency, notes);
  });
}

const ABILITY_FIRST = new RegExp(`(?:${Object.values(ABILITY_NAME).join('|')}) \\(([a-z ]+)\\)`, 'gi');

/** Two damage types or conditions with nothing between them lost their comma, or a bar: "poison | prone". */
const LISTED = [...DAMAGE_TYPES, ...CONDITIONS].join('|');
const TWO_IN_A_ROW = new RegExp(`\\b(${LISTED})(?= (?:${LISTED})\\b)`, 'gi');

/**
 * The hit points, held against their dice, which say them a second time.
 *
 * Hit points with a digit missing are put back from their dice, when the dice
 * are the size's own with one Constitution modifier for each.
 */
function hitPointsIn(line: string, size: SizeId, con: number, report: ParseReport): number | null {
  /* "7d8 + 14 (45)" is the same thing the other way round. */
  const printed = line.replace(/^(\d+ ?d[^()]*?) ?\((\d+)\)/, '$2 ($1)');
  const hp = firstNumber(printed, /^(\d{1,3}(?:,\d{3})+|\d+)/);
  const inside = first(printed, /^[^(]*\(([^)]{0,60})/) ?? '';
  const fits = (formula: string): boolean => {
    const read = diceIn(formula);
    return read !== null && read.die === HIT_DIE[size] && read.bonus === read.count * con;
  };
  /* "(848 + 16)" is 8d8 + 16 with its d read as a 4. */
  const dice = /d/.test(inside) ? inside : [...inside]
    .map((figure, at) => (figure === '4' ? `${inside.slice(0, at)}d${inside.slice(at + 1)}` : ''))
    .find((formula) => formula && fits(formula));
  const average = dice ? diceAverage(dice) : null;
  if (average === null || average === hp) return hp;

  const lostADigit = hp !== null && String(hp).length < String(average).length
    && near(String(hp), String(average)) && hitDice(hp, size, con).count !== diceIn(dice!)!.count;
  if (fits(dice!) && (hp === null || lostADigit)) {
    report.unsure.push(
      `Hit Points read as ${hp ?? 'nothing'}, but the hit dice ${dice!.trim()} give ${average}`,
    );
    return average;
  }
  if (hp !== null && Math.abs(average - hp) > 2) {
    report.unsure.push(`Hit Points say ${hp} but ${dice!.trim()} averages ${average}`);
  }
  return hp;
}

/** Whether a line starts with a size, as the one with the type and the alignment does. */
const isMeta = (line: string): boolean => SIZES.some((z) => new RegExp(`^${z}\\b`, 'i').test(line));

/** The creature's name, and which line of the title has it: -1 when none does. */
function nameIn(lines: readonly string[]): { name: string; at: number } {
  /* The creature's name, not whatever happens to be on the first line.
     Recognition puts a speck above the block and the first line comes back as
     "o"; a two-column crop welds the right column's heading onto it and it
     comes back as "Owl ACTIONS". Walk down until something looks like a name.

     The heading strip has to run before the capitals repair, because the
     welded heading is also where the lower case comes from that makes the
     name look like it was deliberately mixed. */
  /* What may be welded onto the end of the name line and is not the name: a
     heading from the next column over, and the book and page. */
  const HEADING_TAIL =
    /\s+(?:(?:BONUS |LEGENDARY |LAIR )?ACTIONS?|REACTIONS?|TRAITS?|\w{2,10} p\.? ?\d+)\s*$/i;
  /* And what recognition reads off the frame itself, at either end of the
     title: a run of capital E's from a rule ("EE", "Eee"), dashes and
     underscores, sometimes ending on a letter or two — "EEEEEEE–E–E–_–_mms".
     A junk word is capital E's and rule marks only, or has a rule mark in
     it, so "Eel" and "Eerie" are still words. */
  const JUNK_WORD = /^(?:[E_\-–—=~|.]{2,}|(?=\S*[_\-–—=~|])[Ee_\-–—=~|.]{2,}[a-z]{0,3}|[eE]{2,})$/;
  const markOnly = (w: string): boolean => /^[^\p{L}\p{N}]{1,3}$/u.test(w);
  const tokens = (line: string): string[] => line.replace(HEADING_TAIL, '').trim().split(/\s+/).filter(Boolean);
  const clean = (line: string): string => {
    const list = tokens(line);
    while (list.length > 1 && JUNK_WORD.test(list[0]!)) list.shift();
    while (list.length > 1 && (JUNK_WORD.test(list[list.length - 1]!) || markOnly(list[list.length - 1]!))) list.pop();
    return list.join(' ');
  };
  const junkOnly = (line: string): boolean => tokens(line).every((w) => JUNK_WORD.test(w) || markOnly(w));
  /* Two letters or digits, one of them a letter: big quote marks round a name
     come back as a line of their own — 'n" "' — which is not the name, while
     "X01", "K-9" and "Oz" are. Nor is an encounter, "CR 1-2: one ash hound". */
  const titleish = (line: string): boolean => {
    const text = clean(line);
    return (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2 && /\p{L}/u.test(text)
      && !junkOnly(line)
      && !/^CR \d/i.test(text)
      && !headingFor(line)
      && !isMeta(line);
  };
  /* Nor is one short word in small letters when a title follows it: "ssa",
     "sss" and "eee]" over "ALYXIAN THE CALLOUS" are a decorated border read as
     writing. Typed in on its own, "imp" is still a name. */
  const speck = (line: string): boolean => {
    const ws = clean(line).split(/\s+/);
    return ws.every((w) => /^[^A-Za-z]*[a-z]{1,4}[^A-Za-z]*$/.test(w)) && ws.join('').replace(/[^a-z]/g, '').length <= 8;
  };
  /* A name of one or two characters — "Oz", "K-9" — is taken only straight
     over the size and type. Two characters anywhere else are far more often
     a frame read as writing: "Xe", "Ep" and "Of" above the real title. */
  const short = (line: string): boolean => (clean(line).match(/[\p{L}\p{N}]/gu) ?? []).length < 3;
  const at = lines.slice(0, 4).findIndex((line, k) =>
    titleish(line)
    && !(speck(line) && lines[k + 1] !== undefined && titleish(lines[k + 1]!) && !speck(lines[k + 1]!))
    && (!short(line) || (lines[k + 1] !== undefined && isMeta(lines[k + 1]!))));
  let name = at >= 0 ? clean(lines[at]!) : 'Monster';
  /* A long name wraps in a narrow column — "Booyahg Slave of the Great" over
     "Old One" — and the second line is still the name when the size and type
     come straight after it. Only a line that cannot have ended the name
     continues it: one that stops on "of" or "the", or that ran to the width
     of a column. "Strahd von Zarovich" over "Lord of Barovia" is a name and
     an epithet. */
  const next = at >= 0 ? lines[at + 1] : undefined;
  const after = at >= 0 ? lines[at + 2] : undefined;
  const unfinished = name.length >= 24
    || /\b(?:of|the|and|a|an|in|on|to|from|de|du|von|van|der|la|le)$/i.test(name);
  if (next && after && isMeta(after) && titleish(next) && !/\d/.test(next)
    && next.trim().split(/\s+/).length <= 4 && unfinished) {
    name = `${name} ${clean(next)}`;
  }
  /* Small capitals come back from recognition with their case scrambled:
     "LicH KING", "Drow GUARD", "HAzLIK". None of these is how anyone writes
     a name — a word ending on a capital straight after a small letter, a
     word of capitals with one small letter inside it, or a word of capitals
     beside a word that has small letters — so each means the title was set
     in capitals, and it is read as capitals. A short run of capitals is an
     acronym ("UFO Pilot", "the DM's Darling") and a Roman numeral is
     capitals on purpose; neither decides anything. */
  const nameWords = name.split(/[\s-]+/)
    .map((w) => w.replace(/['’]s$/i, '').replace(/[^A-Za-z]/g, '')).filter(Boolean);
  const roman = (w: string) => /^[IVXLCDM]+$/.test(w);
  const capitals = (w: string) => w.length >= 4 && !roman(w) && /^[A-Z]+$/.test(w);
  const scrambled = nameWords.some((w) => /[a-z][A-Z]$/.test(w))
    || nameWords.some((w) => w.length >= 3 && /[a-z]/.test(w.slice(1))
      && (w.match(/[A-Z]/g) ?? []).length >= (w.length * 2) / 3)
    || (nameWords.some(capitals) && nameWords.some((w) => /[a-z]/.test(w)));
  if (scrambled) name = name.toUpperCase();
  /* Title case, with the small words small — except at the start, which a
     quote mark in front of the name does not move. */
  if (/[A-Z]/.test(name) && !/[a-z]/.test(name)) name = name.toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(Of|The|And|A|An|In|On|To|From)\b/g, (w, _m, at: number, all: string) =>
      (/^[^A-Za-z]*$/.test(all.slice(0, at)) ? w : w.toLowerCase()))
    .replace(/\b(I{1,3}|IV|VI{0,3}|IX|XI{0,3})$/i, (w) => w.toUpperCase());
  return { name, at };
}

export function parseStatBlock(input: string): ParseResult {
  const top = readTop(normalize(input), startsBody);
  const printed = (field: Field): string => top.fields.get(field) ?? '';
  const block = defaultStatBlock();
  const report: ParseReport = { took: [], unsure: [...top.notes], missing: [] };

  const { name, at } = nameIn(top.title);
  if (at < 0) report.missing.push('Name');
  block.name = name;
  report.took.push(`Name: ${block.name}`);

  /* "Huge Dragon, Chaotic Evil" — each part optional, in any of the casings
     the different generators use. From the line after the name, or from the
     top when recognition lost the name, as it does with a large decorated
     title. "Medlum Beast, Unalgned" comes from closed lists. */
  const under = top.title.slice(at + 1, 6).map((line) =>
    line.replace(/^[^A-Za-z]+/, '').replace(/(?<=^|[\s,])[A-Za-z]{4,}(?=[\s,]|$)/g, metaWord));
  const typeIn = (line: string): string | undefined =>
    CREATURE_TYPES.find((t) => new RegExp(`\\b${t}\\b`, 'i').test(line));
  /* "Larger than any wolf, it hunts" opens with a size too, near enough. */
  const meta = under.find((line) => isMeta(line) && typeIn(line)) ?? under.find(isMeta);
  if (meta) {
    const size = SIZES.find((s) => new RegExp(`^${s}\\b`, 'i').test(meta));
    if (size) block.size = size as SizeId;
    const type = typeIn(meta);
    /* "Humanoid (Goblinoid)" keeps its tag, which every export has a place for. */
    const [, tag = ''] = /^[^,(]*?( \([^()]+\))/.exec(meta) ?? [];
    if (type) block.type = type + tag;
    if (/\bswarm of\b/i.test(meta)) report.unsure.push(`The swarm is kept as ${block.type}, its creature type`);
    const alignmentIn = (line: string): string | undefined => [...ALIGNMENTS]
      .sort((a, b) => b.length - a.length)
      .find((a) => new RegExp(`\\b${a}\\b`, 'i').test(line));
    /* "Large aberration, lawful" over "evil" is one line in a narrow column. */
    const [, printed = ''] = /^[^,(]*(?:\([^()]*\)[^,]*)?, *(.+)/.exec(meta) ?? [];
    const alignment = alignmentIn(meta) ?? alignmentIn(`${meta} ${under[under.indexOf(meta) + 1] ?? ''}`)
      /* What the 2024 books call True Neutral. "Any neutral alignment" is something else. */
      ?? (/\bneutral$/i.test(printed) ? 'True Neutral' : undefined);
    if (alignment) block.alignment = alignment;
    else if (printed) report.unsure.push(`"${printed}" isn't an alignment the editor has, so it's set to ${block.alignment}`);
    report.took.push(`${block.size} ${block.type}${alignment ? `, ${alignment}` : ''}`);
  } else {
    report.missing.push('Size, type and alignment');
  }

  /* One unreadable cell costs its own score. Fewer than four is no table at all. */
  const read = ABILITIES.filter((a) => top.scores[a] !== undefined);
  if (read.length >= 4) for (const a of read) block.abilities[a] = top.scores[a]!;
  const mods = Object.fromEntries(
    ABILITIES.map((a) => [a, abilityMod(block.abilities[a])]),
  ) as Record<Ability, number>;

  const ac = firstNumber(printed('Armor Class'), /^(\d+)/);
  if (ac === null) report.missing.push('Armor Class');
  else {
    block.acValue = ac;
    /* "AC 15 (natural armor)", and not the roll in "AC 13 Initiative +0 (10)". */
    block.acNote = first(printed('Armor Class'), /^\d+ ?\(((?:[^()]|\([^()]*\))+)\)/) ?? '';
    report.took.push(`Armor Class ${ac}${block.acNote ? ` (${block.acNote})` : ''}`);
  }

  const hp = hitPointsIn(printed('Hit Points'), block.size, mods.con, report);
  if (hp === null) report.missing.push('Hit Points');
  else { block.hpValue = hp; report.took.push(`Hit Points ${hp}`); }
  /* A block printed without hit dice should not come back with hit dice. The
     test is whether anything was in brackets after the hit points, not whether
     it could be read as dice: "HP 142 (19d8 + 57)" comes back off a picture as
     "(1948 + 57)" often enough, and the dice were plainly printed. */
  block.showHitDice = printed('Hit Points').includes('(');

  const speed = printed('Speed');
  if (/\d|\bo\b/i.test(speed)) {
    block.speeds.walk = firstNumber(speed, /^(?:walk(?:ing)? )?(\d+)/i) ?? 0;
    for (const kind of ['burrow', 'climb', 'fly', 'swim'] as const) {
      block.speeds[kind] = firstNumber(speed, new RegExp(`${kind}\\s*:?\\s*(\\d+)`, 'i')) ?? 0;
    }
    block.speeds.hover = /hover/i.test(speed);
    /* Speeds come in fives and nothing in the game moves 400 feet. A number
       that is neither is a misread digit the repair in normalize did not
       catch, and saying so is the difference between a wrong answer and a
       flagged one. */
    for (const [kind, v] of ([['walk', block.speeds.walk], ['burrow', block.speeds.burrow],
      ['climb', block.speeds.climb], ['fly', block.speeds.fly],
      ['swim', block.speeds.swim]] as const)) {
      if (v > 0 && (v % 5 !== 0 || v > 120)) {
        report.unsure.push(`A ${kind} speed of ${v} ft. is not a speed the game uses`);
      }
    }
    report.took.push(`Speed ${speed.trim()}`);
  } else {
    report.missing.push('Speed');
  }

  if (read.length >= 4) {
    report.took.push(`Ability scores ${ABILITIES.map((a) => top.scores[a] ?? '?').join(' ')}`);
    const unread = ABILITIES.filter((a) => top.scores[a] === undefined);
    report.missing.push(...unread.map((a) => `${ABILITY_NAME[a]} score`));
  } else {
    report.missing.push('Ability scores');
  }

  /* Proficiency is stated by most blocks and implied by the rest. */
  const cr = printed('Challenge');
  if (printed('Proficiency Bonus')) block.proficiencyBonus = Number(printed('Proficiency Bonus'));
  else if (cr) {
    block.proficiencyBonus = proficiencyFor(cr);
    report.unsure.push(`Proficiency bonus not stated; CR ${cr} implies +${block.proficiencyBonus}`);
  } else {
    report.missing.push('Proficiency bonus and challenge rating');
  }
  if (cr) report.took.push(`The block says CR ${cr}`);

  block.saves = listedSaves(printed('Saving Throws'), mods, block.proficiencyBonus, report.unsure);
  if (block.saves.length) report.took.push(`Saving throws ${printed('Saving Throws')}`);
  else if (top.saves.length) {
    block.saves = top.saves;
    const names = top.saves.map((a) => ABILITY_SHORT[a]).join(', ');
    report.took.push(`Saving throws ${names}, from the ability table`);
  }

  /* "Wisdom (Perception) +5" names the ability first. */
  const skills = listedIn(printed('Skills').replace(ABILITY_FIRST, '$1'));
  for (const { name, bonus } of skills) {
    const def = SKILLS.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!def) continue;
    if (bonus === null) {
      if (skills.every((skill) => skill.bonus === null)) block.skills[def.id] = 'proficient';
      continue;
    }
    const once = mods[def.ability] + block.proficiencyBonus;
    const twice = once + block.proficiencyBonus;
    block.skills[def.id] = Math.abs(bonus - twice) < Math.abs(bonus - once) ? 'expertise' : 'proficient';
  }
  if (Object.keys(block.skills).length) report.took.push(`Skills ${printed('Skills')}`);

  const itemsIn = (list: string): string[] =>
    list.replace(TWO_IN_A_ROW, '$1,').split(/[,;]/).map((x) => x.trim()).filter((x) => x && !isNothing(x));
  block.vulnerabilities = itemsIn(printed('Damage Vulnerabilities'));
  block.resistances = itemsIn(printed('Damage Resistances'));
  /* One line for both: "Immunities Necrotic, Poison; Charmed, Frightened". With
     nothing dividing them, a condition is a condition wherever it is written. */
  const [either = '', conditions = ''] = printed('Immunities').split(';');
  const isCondition = (x: string): boolean =>
    CONDITIONS.some((c) => x.toLowerCase().startsWith(c.toLowerCase()));
  block.damageImmunities = [
    ...itemsIn(printed('Damage Immunities')),
    ...itemsIn(either).filter((x) => !isCondition(x)),
  ];
  block.conditionImmunities = [
    ...itemsIn(printed('Condition Immunities')),
    ...itemsIn(either).filter(isCondition),
    ...itemsIn(conditions),
  ];

  const senses = printed('Senses');
  if (senses) {
    for (const kind of ['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const) {
      block.senses[kind] = firstNumber(senses, new RegExp(`${kind}\\s*(\\d+)`, 'i')) ?? 0;
    }
    block.senses.blindBeyond = /blind beyond/i.test(senses);
  }

  const languages = printed('Languages');
  if (languages) {
    block.telepathy = firstNumber(languages, /telepathy\s*(\d+)/i) ?? 0;
    block.languages = languages.split(/[;,](?![^()]*\))/).map((x) => x.trim())
      .filter((x) => x && !isNothing(x) && !/telepathy/i.test(x));
  }

  /* "Initiative +5 (15)" is a proficiency, not a number the block stores: the
     editor holds whether the creature is proficient, and works the rest out.
     Which it is follows from how far the printed bonus sits above what the
     Dexterity alone would give. */
  const [, bonus, roll] = /^([+\-\u2212\u2013]? ?\d+)(?: ?\((\d+)\))?/.exec(printed('Initiative')) ?? [];
  if (bonus !== undefined) {
    /* A roll under ten has a minus, even if "1 (9)" lost it. */
    const initiative = Number(roll) < 10 ? -Math.abs(signed(bonus)) : signed(bonus);
    const over = initiative - mods.dex;
    const pb = block.proficiencyBonus;
    const tier = Math.abs(over - pb * 2) <= 1 ? 'expertise'
      : Math.abs(over - pb) <= 1 ? 'proficient'
        : 'none';
    block.initiative = tier;
    if (tier !== 'none') report.took.push(`Initiative ${sign(initiative)}, which is ${tier}`);
  }

  block.entries = readEntries(top.body, report);
  if (block.entries.legendary.length) {
    const uses = firstNumber(top.body, /can take (\d+) legendary action/i)
      ?? firstNumber(top.body, /Legendary Action Uses:?\s*(\d+)/i);
    if (uses !== null) block.legendaryCount = Math.max(1, Math.min(5, uses));
  }

  const total = Object.values(block.entries).reduce((a, l) => a + l.length, 0);
  if (total) report.took.push(total === 1 ? '1 trait or action' : `${total} traits and actions`);
  else report.missing.push('Traits and actions');

  /* An attack bonus far from what the abilities and proficiency allow is the
     surest sign a digit was misread. */
  const best = Math.max(mods.str, mods.dex);
  for (const m of top.body.matchAll(/(?:Attack Roll:|to hit)\D{0,6}([+-]\d+)/gi)) {
    const bonus = Number(m[1]);
    if (Math.abs(bonus - (best + block.proficiencyBonus)) > 4) {
      report.unsure.push(`An attack bonus of ${bonus >= 0 ? '+' : ''}${bonus} does not follow from these ability scores and a proficiency of +${block.proficiencyBonus}`);
      break;
    }
  }

  return { block, report };
}
