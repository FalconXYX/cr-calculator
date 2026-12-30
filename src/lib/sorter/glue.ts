/* The model's labels, one a line, turned into a reading like the rules'. Training splits lines with the same code (sorter/). */
import { combine, layOut } from '../aiParse.ts';
import type { AiEntry, AiExtraction, AiSection } from '../aiSchema.ts';
import { normalize, parseStatBlock } from '../parseStatBlock.ts';
import type { ParseReport, ParseResult } from '../parseStatBlock.ts';

export const LABELS = ['S:trait', 'S:action', 'S:bonus', 'S:reaction', 'S:legendary', 'S:lair', 'C', 'H', 'F', 'J'] as const;
export interface Item { t: string; blank: number; y?: number; end?: number }

export function items(text: string): Item[] {
  const out: Item[] = [];
  let blank = 1;
  for (const raw of normalize(text).split('\n')) {
    const t = raw.trim();
    if (!t) { blank = 1; continue; }
    out.push({ t, blank }); blank = 0;
  }
  return out;
}

export interface Pred { y: number; end: number }

export function entriesOf(result: ParseResult) {
  const out: { section: string; name: string; text: string }[] = [];
  for (const sec of ['trait', 'action', 'legendary', 'lair'] as const) for (const e of result.block.entries[sec]) out.push({ section: sec === 'action' ? e.kind ?? 'action' : sec, name: e.name, text: e.text });
  return out;
}

const LIST = /^(?:at will|constant|cantrips|level \d|\d+(?:st|nd|rd|th)[ -]level|\d+\/(?:day|rest))\b/i;
const cleanName = (s: string) => {
  const n = s.replace(/^[^A-Za-z0-9(]*(?:\d{1,2}[.)]\s+)?/, '').replace(/[\]\s.:;,–—-]+$/, '');
  return /[a-z]/.test(n) ? n : n.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
};

/* A name stops at its first full stop or colon outside brackets, and never inside a bracket or a word, whatever the model says. */
const STOPPED = /^(?:[^.:(]|\([^)]*\))+?(?=[.:](?:\s|$))/;
function nameEnd(t: string, end: number): number {
  let n = [...t].slice(0, end).join('').length;
  const stop = STOPPED.exec(t)?.[0].length ?? 0;
  if (stop >= 2 && n > stop) return stop;
  const open = t.lastIndexOf('(', n - 1);
  if (open >= 0 && t.lastIndexOf(')', n - 1) < open) n = t.indexOf(')', n) + 1 || n;
  return n + /^(?:(?<=[\p{L}\p{N}])[\p{L}\p{N}'’-]+)?/u.exec(t.slice(n))![0].length;
}
/* No entry's name runs this long without a bracket, so anything longer is a line of prose. */
const LONGEST_NAME = 45;
/* A printed section heading, as in "### ACTIONS" or "Bonus Actions:". */
const SECTION = /^\W*(traits?|actions?|bonus actions?|reactions?|legendary actions?|mythic actions?|lair actions?)\W*$/i;
const sectionOf = (h: string) => `S:${/^(bonus|reaction|legendary|mythic|lair|trait)/i.exec(h)?.[1]!.toLowerCase().replace('mythic', 'legendary') ?? 'action'}`;
/* A header value the model takes for a name, as in "Senses darkvision 60 ft." or a wrapped "Perception 14". */
const HEADER = /^\W*(?:senses (?:darkvision|blindsight|truesight|tremorsense|passive)\b|(?:damage (?:resistances|immunities|vulnerabilities)|condition immunities) (?![^\s.]*\.)|(?:passive )?perception \d|languages [^.]*(?:,|$))/i;
const openBracket = (t: string) => t.lastIndexOf('(') > t.lastIndexOf(')');

/** The model's labels made safe: a name wrapped inside its bracket is one line again, and a name ends where a name can. */
function tidy(list: Item[], preds: Pred[]) {
  const lines: Item[] = [], out: Pred[] = [];
  let under = '';
  for (let i = 0; i < list.length; i++) {
    let it = list[i]!, p = preds[i]!;
    const heading = SECTION.exec(it.t)?.[1];
    if (heading) under = sectionOf(heading);
    /* Lair and legendary entries are printed under their own heading, and the model guesses them without one. */
    if ((LABELS[p.y] === 'S:lair' || LABELS[p.y] === 'S:legendary') && under !== LABELS[p.y]) p = { ...p, y: LABELS.indexOf((under || 'S:trait') as typeof LABELS[number]) };
    if (LABELS[p.y]!.startsWith('S:') && HEADER.test(it.t)) p = { y: LABELS.indexOf('F'), end: 0 };
    if (LABELS[p.y]!.startsWith('S:')) {
      for (let more = 0; more < 2 && openBracket(it.t) && LABELS[preds[i + 1]?.y ?? -1] === 'C'; more++) it = { ...it, t: `${it.t} ${list[++i]!.t}` };
      let n = nameEnd(it.t, p.end);
      const long = it.t.slice(0, n).replace(/\([^)]*\)?/g, '').trim().length > LONGEST_NAME;
      /* "Name (3/Day) and then the sentence": the bracket still marks where the name ends. */
      if (long) n = /^[^(]{1,45}\([^)]*\)/.exec(it.t)?.[0].length ?? 0;
      p = n ? { y: p.y, end: [...it.t.slice(0, n)].length } : { y: LABELS.indexOf('C'), end: 0 };
    }
    lines.push(it); out.push(p);
  }
  return { lines, preds: out };
}

const squash = (s: string) => s.replace(/[\s*_]/g, '').toLowerCase();
const bare = (name: string) => squash(name).replace(/[.:]/g, '');
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n\s*\n/).filter((s) => squash(s));

/** The names and sentences that are not in the printed lines, ignoring spaces and line breaks. */
export function altered(list: Item[], entries: { name: string; text: string }[]): string[] {
  const src = squash(list.map((i) => i.t).join(''));
  const names = bare(src);
  return entries.flatMap((e) => [
    ...(names.includes(bare(e.name)) ? [] : [e.name]),
    ...sentences(e.text).filter((s) => !src.includes(squash(s))),
  ]);
}

/* The report's lines that are about the entries; the rest are about what stands above them. */
const ABOUT_ENTRIES = /no name in front|attack bonus|could not be found|trait(?:s and actions| or action)$/i;

/** Labels into an AiExtraction, then layOut, parseStatBlock and combine, as readWithAi does. The model writes no text. */
export function glue(text: string, printed: Item[], given: Pred[], raw: ParseResult = parseStatBlock(text)) {
  const { lines: list, preds } = tidy(printed, given);
  const entries: AiEntry[] = [], keep: string[] = [], head: string[] = [];
  let begun = false;
  list.forEach((it, i) => {
    const label = LABELS[preds[i]!.y]!;
    /* layOut runs a body on to the next entry or heading, so junk has to be gone before it sees the text. */
    if (label === 'J' || (label === 'F' && begun)) return;
    if (label === 'H') { keep.push('TRAITS'); return; }
    /* A body's wrapped lines are joined, or the app's reader starts a new entry at a line like "Failure: …". Spell lists keep their lines. */
    if (label === 'C' && begun && keep.length && keep[keep.length - 1] !== 'TRAITS' && !LIST.test(it.t)) keep[keep.length - 1] += ` ${it.t}`;
    else keep.push(it.t);
    if (label === 'F') head.push(it.t);
    if (!label.startsWith('S:')) return;
    begun = true;
    const chars = [...it.t];
    const name = chars.slice(0, preds[i]!.end).join('');
    let rest = chars.slice(preds[i]!.end).join('');
    for (let k = i + 1; k < list.length && rest.split(/\s+/).length < 8 && LABELS[preds[k]!.y] === 'C'; k++) rest += ` ${list[k]!.t}`;
    const shown = cleanName(name);
    if (shown) entries.push({ section: label.slice(2) as AiSection, name: shown, opening: rest.replace(/^[\s.:;,–—-]+/, '').split(/\s+/).slice(0, 6).join(' ') });
  });
  const x: AiExtraction = { name: '', sizeTypeAlignment: '', armorClass: '', hitPoints: '', speed: '', initiative: '', str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0, savingThrows: '', skills: '', damageVulnerabilities: '', damageResistances: '', damageImmunities: '', conditionImmunities: '', senses: '', languages: '', challenge: '', proficiencyBonus: '', legendaryActionsPerRound: raw.block.legendaryCount, entries };
  const layout = layOut(x, keep.join('\n'));
  /* x carries no header values, so the printed header lines go on top for the app's reader to find its way by. */
  const both = combine(parseStatBlock(`${head.join('\n')}\n\n${layout.text}`), raw, layout);
  /* What stands above the entries stays as the rules read it: a wrapped line of resistances is a continuation to the model, and its second half was lost. */
  const report = (k: keyof ParseReport) =>
    [...raw.report[k].filter((l) => !ABOUT_ENTRIES.test(l)), ...both.report[k].filter((l) => ABOUT_ENTRIES.test(l))];
  const read: ParseResult = {
    block: { ...raw.block, entries: both.block.entries },
    report: { took: report('took'), unsure: report('unsure'), missing: report('missing') },
  };
  /* A reading with any name or sentence that was not printed goes back to the rules. */
  const wrong = altered(printed, entriesOf(read));
  return { raw, result: wrong.length ? raw : read, altered: wrong };
}
