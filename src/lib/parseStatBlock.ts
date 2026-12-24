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
  ABILITIES, ABILITY_LABEL, ABILITY_SHORT, ALIGNMENTS, CONDITIONS, CREATURE_TYPES,
  SIZES, SKILLS,
  abilityMod, defaultStatBlock,
} from './statblock.ts';
import type {
  Ability, ActionKind, Entry, EntrySection, SizeId, StatBlock,
} from './statblock.ts';
import { CR_TABLE } from './crTable.ts';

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
    /* The British spelling, so that every AC pattern below need only know
       one. No boundary after it: recognition glues "Armour Class15". */
    .replace(/\bArmour Class/gi, 'Armor Class')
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
    /* Several defences on one line.

       "AC 18 (frozen hide), HP 225 (18d10+126), Spd 40ft. climb 20ft." is one
       line in a good many homebrew templates, and every reader below is
       anchored to the start of a line — so the armour class was read and the
       hit points and speed were simply reported missing. Split where the next
       label begins. The label has to be followed by its number, which is what
       keeps this off a comma in a trait's prose. */
    .replace(/,[ \t]*(?=(?:Armor Class|AC|Hit Points|HP|Speed|Spd|Initiative)\b[ \t]*:?[ \t]*[+\d])/gi, '\n')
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
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}.*$/gm, '')
    .replace(/^[ \t]*_{3,}[ \t]*$/gm, '')
    .replace(/\|/g, '  ')
    /* Bold and italic markers, longest first so *** does not leave a *. */
    .replace(/\*{1,3}/g, '')
    .replace(/(^|\s)_(\S)/g, '$1$2')
    .replace(/(\S)_(\s|$)/g, '$1$2')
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
  const t = normalize(text);
  const signals = [
    /\b(?:Armor Class|AC)(?![a-z])\s*:?\s*\d/i,
    /\b(?:Hit Points|HP)\b\s*:?\s*\d/i,
    /\bSTR\b/i,
    /\b(?:Challenge|CR)\b\s*:?\s*[\d/]/i,
    /\b(?:Speed|Spd)\b\s*:?\s*\d/i,
  ];
  return signals.filter((re) => re.test(t)).length >= 2;
}

/* ---------------- Small readers ---------------- */

const first = (text: string, re: RegExp): string | null => re.exec(text)?.[1] ?? null;

/**
 * A field that says the creature has none of whatever this is.
 *
 * Blocks write it as a dash, and which dash varies by who printed it — so a
 * comparison against one literal character let the other two through, and
 * seven hundred creatures came back from their own round trip speaking a
 * language called "\u2013".
 */
const isNothing = (x: string): boolean => !x || /^(?:[-\u2013\u2014]+|none|n\/a)$/i.test(x);

/**
 * A header line, and whatever wrapped off the end of it.
 *
 * "Skills Animal Handling +5, Arcana +8, Deception +7," with "Perception +5"
 * underneath is one line in the book and two on a screen, and a pattern that
 * stops at the newline silently drops the last skill. Printed blocks wrap
 * Skills, Languages and the damage lists constantly, so this keeps reading
 * until something announces itself: another header, a section heading, or a
 * named entry. A blank line ends it too.
 */
function header(text: string, label: string): string | null {
  const lines = text.split('\n');
  const re = new RegExp(`^[ \t]*(?:${label})\\b[ \t]*:?[ \t]*(.*)$`, 'i');
  for (let i = 0; i < lines.length; i++) {
    const found = re.exec(lines[i]!);
    if (!found) continue;
    let value = (found[1] ?? '').trim();
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j]!;
      if (!next.trim()) break;
      /* A label that stood alone on its line. D&D Beyond's copy-paste puts
         "Saving Throws" on one line and "Con +8, Wis +4" on the next, and the
         break below rejects that continuation because it opens with an
         ability abbreviation — which is also a header label. Only where
         nothing at all was read from the label's own line, and only for lines
         that could not be anything but a value. */
      if (!value && /^[ \t]*(?:Str|Dex|Con|Int|Wis|Cha|Darkvision|Blindsight|Tremorsense|Truesight)\b/i.test(next)) {
        value = next.trim();
        continue;
      }
      if (HEADER_LABEL.test(next) || headingFor(next)
        || ENTRY_START.test(next) || BARE_NAME.test(next)) break;
      value += ` ${next.trim()}`;
    }
    return value || null;
  }
  return null;
}
const firstNumber = (text: string, re: RegExp): number | null => {
  const found = first(text, re);
  if (found === null) return null;
  const n = Number(found.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** The average of "19d12 + 133", as the books round it: down. */
export function diceAverage(formula: string): number | null {
  const m = /(\d+)\s*d\s*(\d+)\s*(?:([+\-\u2013\u2212])\s*(\d+))?/i.exec(formula);
  if (!m) return null;
  const count = Number(m[1]);
  const size = Number(m[2]);
  /* An en dash or a true minus sign is a minus too: "(18d10 – 6)". */
  const mod = m[4] ? Number(m[4]) * (m[3] === '+' ? 1 : -1) : 0;
  return Math.max(1, Math.floor((count * (size + 1)) / 2) + mod);
}

/** The long forms, for a block that spells them out. */
const ABILITY_WORD: Record<Ability, string> = {
  str: 'STR|Strength', dex: 'DEX|Dexterity', con: 'CON|Constitution',
  int: 'INT|Intelligence', wis: 'WIS|Wisdom', cha: 'CHA|Charisma',
};

/** What the table gave up: every score that could be read, and the rest. */
interface AbilityReading {
  scores: Partial<Record<Ability, number>>;
  missing: Ability[];
  /** Scores the modifier printed beside them put right, said for the report. */
  corrected: string[];
}

/* Each letter of a label as recognition may give it back. A small capital is
   often read as a second, lower-case copy of the letter before it — "DEXx",
   "WiIs", "COoN" — so every letter may come back up to three times, and I, O
   and S have their usual look-alikes. */
const LOOKALIKE: Record<string, string> = { I: '[Ii1l|!]', O: '[Oo0]', S: '[Ss5$]' };
const fuzzyLabel = (label: string): string =>
  label.split('').map((c) => `${LOOKALIKE[c] ?? c}{1,3}`).join('');

/**
 * The label, short or spelt out, however recognition left it.
 *
 * Small capitals are drawn with almost no gap before the number, so a picture
 * of "CON 22" comes back as "CoN22" — and a word boundary after the label,
 * which a letter-to-digit join does not have, lost the score. What has to
 * follow the label is anything but another letter: that still keeps INT out
 * of INTIMIDATION and CON out of CONE.
 */
const labelPattern = (a: Ability): string =>
  `(?<![A-Za-z0-9])(?:${fuzzyLabel(ABILITY_LABEL[a])}|${ABILITY_WORD[a].split('|')[1]})(?![a-z])`;

/** A modifier as printed: a sign of any of the three dashes, and a number. */
const MOD = '[+\\-−–][^\\S\\n]?\\d{1,2}';

/**
 * A label, the score after it, and the modifier after that if there is one.
 *
 * Between label and score there may be punctuation and the table's own words
 * — "STR MOD 18" — but no other word, which is what keeps prose out:
 * "Strength-based D20 Tests" is not a Strength of 20, and "Clash of Wills
 * (Recharge 5–6)" is not a Wisdom of 5. And the number must not carry a sign:
 * "Dex +6" on a Saving Throws line is a bonus, not a Dexterity of 6.
 */
const scoreAfter = (a: Ability): RegExp =>
  new RegExp(`${labelPattern(a)}(?:[^0-9A-Za-z\\n+\\-\\u2212\\u2013]|MOD|SAVE|Score){0,12}(?<![+\\-\\u2212\\u2013])(\\d{1,2})\\b(?:[^\\S\\n]*\\(?[^\\S\\n]*(${MOD}))?`, 'i');

/** Lines that hold bonuses beside ability names, never the scores themselves. */
const BONUS_LINE = /^[ \t]*(?:Saving Throws|Saves|Skills|Senses)\b.*$/gim;

const signed = (text: string): number => Number(text.replace(/[−–]/g, '-').replace(/\s+/g, ''));

/**
 * A score read against the modifier printed beside it.
 *
 * Recognition drops a digit far more often than it invents one, and the two
 * thin ones in 11 most of all: "INT 1 +0" is an Intelligence of 11 whose
 * second 1 ran into the first. The modifier says which scores were possible —
 * 10 or 11 for +0 — so when the digits read are one of those with a digit
 * lost, that one is the score. Any other disagreement is left as read: a
 * misread modifier is as likely as a misread score.
 */
function checkScore(read: number, modText: string | undefined): number {
  if (!modText) return read;
  const mod = signed(modText);
  if (!Number.isFinite(mod) || abilityMod(read) === mod) return read;
  const digits = String(read);
  const fits = [2 * mod + 10, 2 * mod + 11]
    .filter((c) => c >= 1 && c <= 30)
    .filter((c) => {
      const whole = String(c);
      return whole.length === digits.length + 1
        && [...whole].some((_, k) => whole.slice(0, k) + whole.slice(k + 1) === digits);
    });
  if (!fits.length) return read;
  /* "1" is 10 with its 0 lost or 11 with a 1 lost; the 1 that ran into its
     twin is the likelier of the two. */
  return fits.find((c) => /(\d)\1/.test(String(c))) ?? fits[0]!;
}

/**
 * The abilities a line of labels names, in order, or null if it is not one.
 *
 * Found by reduction rather than by pattern: one stray mark between two
 * labels used to cost all six scores, which then silently became 10 apiece.
 * Two or more labels count, because a narrow column, a two-column crop and
 * the newer two-table layout all hand the table back in halves — "STR DEX
 * CON" over three scores, then "INT WIS CHA" over three more. A line with a
 * digit on it is not a row of labels: "STR 9 DEX 14 …" carries its scores
 * beside the labels and is read label by label, where order cannot slip.
 */
function labelRow(line: string): Ability[] | null {
  if (/\d/.test(line)) return null;
  let rest = line.replace(/[^A-Za-z|!$]/g, '');
  const out: Ability[] = [];
  while (rest) {
    const last = out.length ? ABILITIES.indexOf(out[out.length - 1]!) : -1;
    const next = ABILITIES.slice(last + 1)
      .map((a) => ({ a, m: new RegExp(`^${fuzzyLabel(ABILITY_LABEL[a])}`, 'i').exec(rest) }))
      .find((x) => x.m);
    if (!next?.m) return null;
    rest = rest.slice(next.m[0].length);
    out.push(next.a);
  }
  return out.length >= 2 ? out : null;
}

/**
 * The score in one cell of a table row — "18 (+4)" — however much of the
 * bracket recognition kept. Its "(+" is often read as more digits, so
 * "15(+2)" comes back "1542)": the score is the first two digits when they
 * make a score, else the first one ("81)" is an 8 that lost "(-").
 */
function cellScore(cell: string): { read: number; mod?: string } | null {
  const [before = '', inside] = cell.split('(');
  const run = /\d+/.exec(before)?.[0];
  const read = run ? scoreOf(run) : null;
  if (read === null) return null;
  const mod = inside !== undefined && new RegExp(`^\\s*${MOD}\\s*$`).test(inside) ? inside : undefined;
  return { read, mod };
}

/**
 * The score at the front of a run of digits, or null if there is none. A run
 * of three or four is a score with its bracket read as digits.
 */
function scoreOf(run: string): number | null {
  /* No score starts with a 0. One that seems to is a score that lost its
     first digit, and what is left of it is not worth guessing from. */
  if (run.startsWith('0')) return null;
  const two = Number(run.slice(0, 2));
  const read = run.length === 1 ? Number(run) : two <= 30 ? two : Number(run[0]);
  /* Nothing has a score of 0: that is a modifier's digit, the score lost. */
  return read >= 1 && read <= 30 ? read : null;
}

/**
 * The six ability scores, in either of the two ways they are laid out.
 *
 * Most blocks put the score beside its name, so the first number after STR is
 * the Strength. A table puts the names on one row and the scores on the next,
 * where the first number after STR is the Strength of nothing in particular —
 * so a row of names is read by position instead.
 */
function readAbilities(text: string): AbilityReading {
  const lines = text.split('\n');
  const scores: Partial<Record<Ability, number>> = {};
  const corrected: string[] = [];
  const take = (a: Ability, read: number, mod: string | undefined) => {
    if (scores[a] !== undefined) return;
    const score = checkScore(read, mod);
    const name = ABILITY_WORD[a].split('|')[1];
    if (score !== read) {
      corrected.push(`${name} read as ${read}, but beside ${mod!.replace(/\s+/g, '')} it is ${score}`);
    } else if (mod !== undefined && Number.isFinite(signed(mod)) && abilityMod(score) !== signed(mod)) {
      corrected.push(`${name} reads ${score}, but its modifier is ${mod.replace(/\s+/g, '')}`);
    }
    scores[a] = score;
  };

  lines.forEach((line, at) => {
    const labels = labelRow(line);
    if (!labels) return;
    /* Only the two lines under the labels are read: reaching further for a
       missing number is how a block with a gap in its table ends up wearing
       numbers from the prose below it. */
    const below = lines.slice(at + 1, at + 3);
    const first = below.find((l) => l.trim()) ?? '';
    /* Each cell states the score and then the modifier it implies — "18
       (+4)" — and ends on the bracket. Read cell by cell where the score line
       itself carries every bracket, so a cell recognition could not read
       costs that one score rather than putting every score after it one place
       out. Brackets on the line under it are modifiers wrapped beneath their
       scores, which are read by position. */
    if ((first.match(/\)/g) ?? []).length >= labels.length) {
      first.split(')').slice(0, labels.length).forEach((cell, i) => {
        const found = cellScore(cell);
        if (found) take(labels[i]!, found.read, found.mod);
      });
      return;
    }
    /* Otherwise by position. The bracket goes, and a sign in front rules out
       whatever survived it. A bracket recognition left unclosed — "20(+5
       3(-4)" — must not run on to the next one and take the 3 with it, so a
       bracket never spans another. */
    const under = below.join(' ');
    const numbers = [...under.replace(/\([^()]*\)/g, ' ').matchAll(/(?<![+\-\u2212\u2013\d])(\d{1,4})(?!\d)/g)]
      .map((m) => scoreOf(m[1]!)).filter((n): n is number => n !== null)
      .slice(0, labels.length);
    if (numbers.length < labels.length) return;
    labels.forEach((a, i) => take(a, numbers[i]!, undefined));
  });

  /* One label to a line with its score on the next — the shape a copy from
     D&D Beyond's older blocks takes: "STR", then "27 (+8)". */
  lines.forEach((line, at) => {
    const label = ABILITIES.find((a) => new RegExp(`^[^A-Za-z0-9]*(?:${fuzzyLabel(ABILITY_LABEL[a])})[^A-Za-z0-9]*$`, 'i').test(line));
    if (!label) return;
    const next = lines.slice(at + 1, at + 3).find((l) => l.trim());
    const m = next ? new RegExp(`^[^\\S\\n]*(\\d{1,2})\\b(?:[^\\S\\n]*\\(?[^\\S\\n]*(${MOD}))?`).exec(next) : null;
    if (m) take(label, Number(m[1]), m[2]);
  });

  /* Whatever no row of labels gave is read by its own label instead, which
     is slower to satisfy and impossible to get out of order.

     The gap used to be `[^0-9a-z]`, and the `i` flag applies inside a
     negated class too — so it excluded capitals as well and the gap could
     hold no letters at all. "STR MOD 18" has MOD in the way and returned
     nothing, which silently became a score of 10. The class now excludes
     only digits, which the flag cannot touch, so the flag is free to do
     the one job it was there for: matching a label OCR gave back as
     "wis". */
  const withoutBonuses = text.replace(BONUS_LINE, '');
  const missing: Ability[] = [];
  for (const a of ABILITIES) {
    if (scores[a] !== undefined) continue;
    const m = scoreAfter(a).exec(withoutBonuses);
    if (m) take(a, Number(m[1]), m[2]);
    else missing.push(a);
  }
  return { scores, missing, corrected };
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
  { re: /^(?:traits?|special (?:traits|abilities))$/i, keys: ['trait', 'traits', 'specialtraits', 'specialabilities'], section: 'trait' },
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

/** The line that ends the header block and starts the prose. */
const LAST_HEADER = /^(?:Proficiency Bonus|Challenge|CR)(?![a-z])[^\n]*$/gim;

/* Everything that announces itself at the start of a line in the top half of
   a block. Used to tell a header apart from the tail of the one above it. */
/* Followed by anything but a letter: recognition glues a label to its number
   — "Armor Class15" — and that is still the armour class line, not a name. */
const HEADER_LABEL = /^[ \t]*(?:Armor Class|AC|Initiative|Hit Points|HP|Speed|Spd|Saving Throws|Saves|Skills|Gear|Damage Vulnerabilities|Vulnerabilities|Damage Resistances|Resistances|Damage Immunities|Immunities|Condition Immunities|Senses|Languages|Challenge|CR|Proficiency Bonus|PB|STR|DEX|CON|INT|WIS|CHA)(?![a-z])/i;

/**
 * "Pack Tactics. The wolf has Advantage…" split into its name and its body.
 *
 * The name is short, ends in a full stop or a colon, and does not run past a
 * clause — which is what keeps the first sentence of an unnamed paragraph
 * from being mistaken for one.
 */
const ENTRY = /^([A-Z][^.\n]{0,58}?)\s*[.:]\s+([\s\S]+)$/;

/**
 * A line that starts an entry of its own: a short name, then a full stop.
 *
 * Optical recognition gives one line per line of the picture and no blank
 * lines at all, so a whole action list arrives as a single paragraph. The
 * full stop is what makes this safe — a stat block names its entries
 * "Multiattack." but writes its clauses "Hit:" and "Failure:", so requiring
 * the stop keeps the halves of an attack line from each becoming an action.
 */
const ENTRY_START = /^([A-Z][^.\n]{0,58}?)\.\s+\S/;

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

/** Words that open a clause rather than name an entry. */
const CLAUSE = /^(?:Hit|Miss|Failure|Success|Trigger|Response|Melee|Ranged|At Will|The|If|On|While|When|Each|Whenever)\b/i;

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
  for (const line of lines) {
    const m = ENTRY_START.exec(line) ?? BARE_NAME.exec(line);
    const name = m?.[1] ?? '';
    const starts = Boolean(m) && name.split(/\s+/).length <= 6 && !CLAUSE.test(name) && closed;
    if (starts || !out.length) out.push(line);
    else out[out.length - 1] += ` ${line}`;
    closed = SENTENCE_END.test(line) || deliberate(line);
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
    const m = colonNamed && entries[section].length ? null : found;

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

export function parseStatBlock(input: string): ParseResult {
  const text = normalize(input);
  const block = defaultStatBlock();
  const report: ParseReport = { took: [], unsure: [], missing: [] };

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  /* The creature's name, not whatever happens to be on the first line.
     Recognition puts a speck above the block and the first line comes back as
     "o"; a two-column crop welds the right column's heading onto it and it
     comes back as "Owl ACTIONS". Walk down until something looks like a name.

     The heading strip has to run before the capitals repair, because the
     welded heading is also where the lower case comes from that makes the
     name look like it was deliberately mixed. */
  /* What may be welded onto the end of the name line and is not the name: a
     heading from the next column over, and the challenge rating, which this
     style of block prints in the top right corner beside the title. */
  const HEADING_TAIL = /\s+(?:ACTIONS?|BONUS ACTIONS?|REACTIONS?|LEGENDARY ACTIONS?|TRAITS?|LAIR ACTIONS?|(?:CR|Challenge)[ \t]*[\d/]+(?:[ \t]*\([^)]*\))?)\s*$/i;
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
  const isMeta = (line: string): boolean => SIZES.some((z) => new RegExp(`^${z}\\b`, 'i').test(line));
  /* Two letters or digits, one of them a letter: big quote marks round a name
     come back as a line of their own — 'n" "' — which is not the name, while
     "X01", "K-9" and "Oz" are. */
  const titleish = (line: string): boolean => {
    const text = clean(line);
    return (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2 && /\p{L}/u.test(text)
      && !junkOnly(line)
      && !HEADER_LABEL.test(line)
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
  if (at < 0) report.missing.push('Name');
  let printed = at >= 0 ? clean(lines[at]!) : 'Monster';
  /* A long name wraps in a narrow column — "Booyahg Slave of the Great" over
     "Old One" — and the second line is still the name when the size and type
     come straight after it. Only a line that cannot have ended the name
     continues it: one that stops on "of" or "the", or that ran to the width
     of a column. "Strahd von Zarovich" over "Lord of Barovia" is a name and
     an epithet. */
  const next = at >= 0 ? lines[at + 1] : undefined;
  const after = at >= 0 ? lines[at + 2] : undefined;
  const unfinished = /\b(?:of|the|and|a|an|in|on|to|from|de|du|von|van|der|la|le)$/i.test(printed) || printed.length >= 24;
  if (next && after && isMeta(after) && titleish(next) && !/\d/.test(next)
    && next.trim().split(/\s+/).length <= 4 && unfinished) {
    printed = `${printed} ${clean(next)}`;
  }
  /* Small capitals come back from recognition with their case scrambled:
     "LicH KING", "Drow GUARD", "HAzLIK". None of these is how anyone writes
     a name — a word ending on a capital straight after a small letter, a
     word of capitals with one small letter inside it, or a word of capitals
     beside a word that has small letters — so each means the title was set
     in capitals, and it is read as capitals. A short run of capitals is an
     acronym ("UFO Pilot", "the DM's Darling") and a Roman numeral is
     capitals on purpose; neither decides anything. */
  const nameWords = printed.split(/[\s-]+/)
    .map((w) => w.replace(/['’]s$/i, '').replace(/[^A-Za-z]/g, '')).filter(Boolean);
  const roman = (w: string) => /^[IVXLCDM]+$/.test(w);
  const capitals = (w: string) => w.length >= 4 && !roman(w) && /^[A-Z]+$/.test(w);
  const scrambled = nameWords.some((w) => /[a-z][A-Z]$/.test(w))
    || nameWords.some((w) => w.length >= 3 && /[a-z]/.test(w.slice(1))
      && (w.match(/[A-Z]/g) ?? []).length >= (w.length * 2) / 3)
    || (nameWords.some(capitals) && nameWords.some((w) => /[a-z]/.test(w)));
  if (scrambled) printed = printed.toUpperCase();
  /* Title case, with the small words small — except at the start, which a
     quote mark in front of the name does not move. */
  block.name = /[a-z]/.test(printed) ? printed : printed.toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(Of|The|And|A|An|In|On|To|From)\b/g, (w, _m, at: number, all: string) =>
      (/^[^A-Za-z]*$/.test(all.slice(0, at)) ? w : w.toLowerCase()))
    .replace(/\b(I{1,3}|IV|VI{0,3}|IX|XI{0,3})$/i, (w) => w.toUpperCase());
  report.took.push(`Name: ${block.name}`);

  /* "Huge Dragon, Chaotic Evil" — each part optional, in any of the casings
     the different generators use. */
  /* From the line after the name — or from the top when recognition lost the
     name, as it does with a large decorated title, and the size line is the
     first thing it read. */
  const meta = lines.slice(at >= 0 ? at + 1 : 0, 6).find((l) => SIZES.some((s) => new RegExp(`^${s}\\b`, 'i').test(l)));
  if (meta) {
    const size = SIZES.find((s) => new RegExp(`^${s}\\b`, 'i').test(meta));
    if (size) block.size = size as SizeId;
    const type = CREATURE_TYPES.find((t) => new RegExp(`\\b${t}\\b`, 'i').test(meta));
    if (type) block.type = type;
    const alignment = [...ALIGNMENTS]
      .sort((a, b) => b.length - a.length)
      .find((a) => new RegExp(`\\b${a}\\b`, 'i').test(meta));
    if (alignment) block.alignment = alignment;
    report.took.push(`${block.size} ${block.type}, ${block.alignment}`);
  } else {
    report.missing.push('Size, type and alignment');
  }

  /* `\b` does not sit between a letter and a digit, so a label the recogniser
     ran together with its number — "AC15", "CR5" — matched nothing at all.
     Every label below allows the space to be missing. */
  const ac = firstNumber(text, /^\s*(?:Armor Class|AC)\s*:?\s*(\d+)/im);
  if (ac === null) report.missing.push('Armor Class');
  else {
    block.acValue = ac;
    /* "AC 15 (natural armor)". The bracket has to follow the number with
       nothing in between, or "AC 13 Initiative +0 (10)" would hand over the
       initiative roll as the armour it is wearing. */
    block.acNote = first(text, /^[ \t]*(?:Armor Class|AC)[ \t]*:?[ \t]*\d+[ \t]*\(([^)]+)\)/im) ?? '';
    report.took.push(`Armor Class ${ac}${block.acNote ? ` (${block.acNote})` : ''}`);
  }

  /* With its thousands comma: "Hit Points 1,050" used to be read as 1. */
  const hp = firstNumber(text, /^\s*(?:Hit Points|HP)\s*:?\s*(\d{1,3}(?:,\d{3})+|\d+)/im);
  if (hp === null) report.missing.push('Hit Points');
  else { block.hpValue = hp; report.took.push(`Hit Points ${hp}`); }

  /* The hit dice state the hit points a second time, so the two can be held
     against each other. A mismatch means one of them was misread. */
  const formula = first(text, /^\s*(?:Hit Points|HP)[^\n(]*\(([^)]*d[^)]*)\)/im);
  /* A block printed without hit dice should not come back with hit dice. The
     test is whether anything was in brackets after the hit points, not whether
     it could be read as dice: "HP 142 (19d8 + 57)" comes back off a picture as
     "(1948 + 57)" often enough, and the dice were plainly printed. */
  block.showHitDice = /^[ \t]*(?:Hit Points|HP)[^\n(]*\(/im.test(text);
  if (hp !== null && formula) {
    const average = diceAverage(formula);
    if (average !== null && Math.abs(average - hp) > 2) {
      report.unsure.push(`Hit Points say ${hp} but ${formula.trim()} averages ${average}`);
    }
  }

  /* "Initiative +5 (15)" is a proficiency, not a number the block stores: the
     editor holds whether the creature is proficient, and works the rest out.
     Which it is follows from how far the printed bonus sits above what the
     Dexterity alone would give. */
  /* Not anchored to the start of a line: this style prints "AC 15  Initiative
     +5 (15)" as one line, so the label turns up halfway along it. The sign is
     required, which is what keeps a lair action's "on initiative count 20"
     from being read as a creature with +20 to go first. */
  const initiative = firstNumber(text, /\bInitiative\b[ \t]*:?[ \t]*([+-]\d+)/i);

  /* Through `header`, not a single line: "Spd 40ft. climb" with "20ft."
     underneath is one line in the picture and two on the page, and reading
     only the first of them silently drops every speed but the walk. */
  const speed = header(text, 'Speed|Spd');
  if (speed) {
    block.speeds.walk = firstNumber(speed, /^\s*(\d+)/) ?? 0;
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

  /* One unreadable label used to throw away the five scores that were read.
     Four or more is a table recognition damaged, so what was read is kept
     and only the gap is reported; fewer is no table at all, and whatever
     matched is a number in the prose. */
  const abilities = readAbilities(text);
  const read = ABILITIES.filter((a) => abilities.scores[a] !== undefined);
  if (read.length >= 4) {
    for (const a of read) block.abilities[a] = abilities.scores[a]!;
    report.took.push(`Ability scores ${ABILITIES.map((a) => abilities.scores[a] ?? '?').join(' ')}`);
    for (const a of abilities.missing) report.missing.push(`${ABILITY_WORD[a].split('|')[1]} score`);
    for (const note of abilities.corrected) report.unsure.push(note);
  } else {
    report.missing.push('Ability scores');
  }
  const mods = Object.fromEntries(
    ABILITIES.map((a) => [a, abilityMod(block.abilities[a])]),
  ) as Record<Ability, number>;

  /* Proficiency is stated by most blocks and implied by the rest: the table
     fixes it from the challenge rating. */
  /* "PB +3" is written on its own line in one house style and tucked inside
     the challenge line's brackets — "CR 5 (XP 1,800; PB +3)" — in another. */
  const statedPb = firstNumber(text, /(?:Proficiency Bonus|PB)\s*:?\s*\+?(\d+)/i);
  /* Anchored first, because that is where a challenge rating belongs. Where
     there is none, the top of the block is searched again without the anchor:
     a title bar prints it beside the name, so it is on a line that starts
     with the creature. Only the first few lines, so that "CR" written in the
     middle of a trait cannot be mistaken for the rating. */
  const cr = first(text, /^\s*(?:Challenge|CR)\s*:?\s*([\d/]+)/im)
    ?? first(lines.slice(0, 4).join('\n'), /\b(?:Challenge|CR)\b\s*:?\s*([\d/]+)/i);
  if (statedPb !== null) block.proficiencyBonus = statedPb;
  else if (cr) {
    /* Every fraction has CR 0's bonus, and anything past the table has CR 30's. */
    const value = cr.includes('/') ? 0 : Math.min(Number(cr), 30);
    block.proficiencyBonus = CR_TABLE.find((r) => r.v === value)!.prof;
    report.unsure.push(`Proficiency bonus not stated; CR ${cr} implies +${block.proficiencyBonus}`);
  } else {
    report.missing.push('Proficiency bonus and challenge rating');
  }
  if (cr) report.took.push(`The block says CR ${cr}`);

  const saves = header(text, 'Saving Throws|Saves');
  if (saves) {
    for (const a of ABILITIES) {
      if (new RegExp(`\\b${ABILITY_SHORT[a]}\\w*\\s*[+-]`, 'i').test(saves)) block.saves.push(a);
    }
    if (block.saves.length) report.took.push(`Saving throws ${saves.trim()}`);
  }

  /* Some blocks have no Saving Throws line at all, because the saves are a
     column of the ability table:

         MOD SAVE              MOD SAVE
     STR 19  +4  +4        INT 12  +1  +1
     WIS 16  +3  +6        CHA 17  +3  +6

     A save that is not simply the modifier is a proficient one, so the two
     columns disagreeing is the whole signal. Only consulted when there was no
     Saving Throws line, so a block that has one is left alone. */
  if (!block.saves.length) {
    const found: Ability[] = [];
    for (const a of ABILITIES) {
      const row = new RegExp(`${labelPattern(a)}[^\\S\\n]*\\d{1,2}[^\\S\\n]+(${MOD})[^\\S\\n]+(${MOD})`, 'i').exec(text);
      if (!row) continue;
      const mod = signed(row[1]!);
      const save = signed(row[2]!);
      if (Number.isFinite(mod) && Number.isFinite(save) && save !== mod) found.push(a);
    }
    if (found.length) {
      block.saves = found;
      report.took.push(`Saving throws ${found.map((a) => ABILITY_LABEL[a]).join(', ')}, from the ability table`);
    }
  }

  const skills = header(text, 'Skills');
  if (skills) {
    for (const m of skills.matchAll(/([A-Za-z][A-Za-z ]*?)\s*([+-]\s*\d+)/g)) {
      const def = SKILLS.find((s) => s.name.toLowerCase() === (m[1] ?? '').trim().toLowerCase());
      if (!def) continue;
      const printed = Number((m[2] ?? '').replace(/\s+/g, ''));
      const once = mods[def.ability] + block.proficiencyBonus;
      const twice = mods[def.ability] + block.proficiencyBonus * 2;
      block.skills[def.id] = Math.abs(printed - twice) < Math.abs(printed - once)
        ? 'expertise' : 'proficient';
    }
    if (Object.keys(block.skills).length) report.took.push(`Skills ${skills.trim()}`);
  }

  const words = (label: string): string[] => {
    /* Grouped, or the alternation in a label like "Damage Resistances|
       Resistances" would swallow everything after it. */
    const found = header(text, label);
    return found ? found.split(/[,;]/).map((x) => x.trim()).filter((x) => !isNothing(x)) : [];
  };
  block.vulnerabilities = words('Damage Vulnerabilities|Vulnerabilities');
  block.resistances = words('Damage Resistances|Resistances');
  block.damageImmunities = words('Damage Immunities');
  block.conditionImmunities = words('Condition Immunities');
  /* One line for both, divided by a semicolon: "Immunities Necrotic, Poison;
     Charmed, Frightened, Poisoned". Only consulted when the block did not
     name the two lists separately, so a block that did is left alone. */
  if (!block.damageImmunities.length && !block.conditionImmunities.length) {
    const both = header(text, 'Immunities');
    if (both) {
      const [damage, conditions] = both.split(';');
      const split = (part: string | undefined): string[] => (part ?? '')
        .split(',').map((x) => x.trim()).filter((x) => !isNothing(x));
      /* Without a semicolon it is one list, and which list it is depends on
         what is in it: a condition is a condition wherever it is written. */
      if (conditions === undefined) {
        for (const name of split(damage)) {
          (CONDITIONS.some((c) => c.toLowerCase() === name.toLowerCase())
            ? block.conditionImmunities : block.damageImmunities).push(name);
        }
      } else {
        block.damageImmunities = split(damage);
        block.conditionImmunities = split(conditions);
      }
    }
  }

  const senses = header(text, 'Senses');
  if (senses) {
    for (const kind of ['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const) {
      block.senses[kind] = firstNumber(senses, new RegExp(`${kind}\\s*(\\d+)`, 'i')) ?? 0;
    }
    block.senses.blindBeyond = /blind beyond/i.test(senses);
  }

  const languages = header(text, 'Languages');
  if (languages) {
    block.telepathy = firstNumber(languages, /telepathy\s*(\d+)/i) ?? 0;
    block.languages = languages.split(/[;,]/).map((x) => x.trim())
      .filter((x) => !isNothing(x) && !/telepathy/i.test(x));
  }

  if (initiative !== null) {
    const over = initiative - mods.dex;
    const pb = block.proficiencyBonus;
    const tier = Math.abs(over - pb * 2) <= 1 ? 'expertise'
      : Math.abs(over - pb) <= 1 ? 'proficient'
        : 'none';
    block.initiative = tier;
    if (tier !== 'none') report.took.push(`Initiative +${initiative}, which is ${tier}`);
  }

  /* Everything after the last header line is prose — the LAST one, which is
     why the pattern is global and the loop runs to the end. Challenge and
     Proficiency Bonus are each other's neighbours and the order varies, so
     stopping at the first match left "Proficiency Bonus +5" sitting at the
     top of the body, where it was welded onto the opening trait and produced
     one called "Proficiency Bonus +5 Aura of Emptiness". */
  LAST_HEADER.lastIndex = 0;
  let end: RegExpExecArray | null = null;
  for (let m = LAST_HEADER.exec(text); m; m = LAST_HEADER.exec(text)) end = m;
  let body = end ? text.slice(end.index + end[0].length) : '';

  /* No challenge line at all.

     Plenty of homebrew prints the rating in the title bar beside the name —
     "FROSTFALLEN            CR 15" — and never writes it at the start of a
     line. The rule above then finds nothing, the body is empty, and not one
     trait or action is read: the block comes back with its defences filled
     in and no prose whatsoever, which is a strange enough result to look
     like the reader is broken rather than the cut.

     So fall back to where the prose actually begins: the last header line of
     any kind that still comes before the first line naming an entry. Going
     by the first entry rather than by a count of lines is what keeps a trait
     that happens to open with "Senses" from dragging the cut down past half
     the block. */
  if (!end) {
    let offset = -1;
    let at = 0;
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (trimmed) {
        if (HEADER_LABEL.test(trimmed)) offset = at + line.length;
        else if (ENTRY_START.test(trimmed) || BARE_NAME.test(trimmed)) break;
      }
      at += line.length + 1;
    }
    if (offset >= 0) body = text.slice(offset);
  }
  block.entries = readEntries(body, report);
  if (block.entries.legendary.length) {
    const uses = firstNumber(text, /can take (\d+) legendary action/i)
      ?? firstNumber(text, /Legendary Action Uses:?\s*(\d+)/i);
    if (uses !== null) block.legendaryCount = Math.max(1, Math.min(5, uses));
  }

  const total = Object.values(block.entries).reduce((a, l) => a + l.length, 0);
  if (total) report.took.push(`${total} traits and actions`);
  else report.missing.push('Traits and actions');

  /* An attack bonus far from what the abilities and proficiency allow is the
     surest sign a digit was misread. */
  const best = Math.max(mods.str, mods.dex);
  for (const m of text.matchAll(/(?:Attack Roll:|to hit)\D{0,6}([+-]?\d+)/gi)) {
    const bonus = Number(m[1]);
    if (Math.abs(bonus - (best + block.proficiencyBonus)) > 4) {
      report.unsure.push(`An attack bonus of ${bonus >= 0 ? '+' : ''}${bonus} does not follow from these ability scores and a proficiency of +${block.proficiencyBonus}`);
      break;
    }
  }

  return { block, report };
}
