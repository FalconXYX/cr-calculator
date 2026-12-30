/* The sorter's glue: the same line splitting for training and reading, and labels turned into the app's own reading. */
const { normalize, parseStatBlock } = await import('../src/lib/parseStatBlock.ts');
const { layOut, combine, needsHelp } = await import('../src/lib/aiParse.ts');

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

const dash = (s: string) => s.toLowerCase().replace(/[-–—]/g, '-');
/** Labelled lines (common.ts's shape) into items with y and, on a start line, where the name ends. */
export function prep(lines: { t: string; label: string; name?: string }[], names: string[] = []): Item[] {
  const out: Item[] = [];
  let blank = 1;
  for (const l of lines) {
    const t = normalize(l.t).trim();
    if (!t) { blank = 1; continue; }
    const it: Item = { t, blank, y: LABELS.indexOf(l.label as any) };
    blank = 0;
    if (l.label.startsWith('S:')) {
      const tries = l.name ? [normalize(l.name).trim().replace(/\s*[.:–-]+$/, '')] : names.map((n) => normalize(n).trim());
      let end = -1;
      for (const n of tries) { const i = dash(t).indexOf(dash(n)); if (i >= 0 && i < 12) { end = i + n.length; break; } }
      if (end < 0 && l.name && dash(tries[0]!).startsWith(dash(t).slice(0, 8))) end = t.length;
      if (end < 0) { const m = /^[^.:]{2,80}(?=[.:])/.exec(t); end = m ? m[0].length : -1; }
      if (end >= 0) it.end = [...t.slice(0, end)].length;
    }
    out.push(it);
  }
  return out;
}

export interface Pred { y: number; end: number }

export function entriesOf(result: any) {
  const out: { section: any; name: string; text: string }[] = [];
  for (const sec of ['trait', 'action', 'legendary', 'lair'] as const) for (const e of result.block.entries[sec]) out.push({ section: sec === 'action' ? e.kind ?? 'action' : sec, name: e.name, text: e.text });
  return out;
}

const LIST = /^(?:at will|constant|cantrips|level \d|\d+(?:st|nd|rd|th)[ -]level|\d+\/(?:day|rest))\b/i;
const cleanName = (s: string) => {
  const n = s.replace(/^[^A-Za-z0-9(]*(?:\d{1,2}[.)]\s+)?/, '').replace(/[\s.:;,–—-]+$/, '');
  return /[a-z]/.test(n) ? n : n.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
};

/** Labels -> AiExtraction -> layOut + parseStatBlock + combine, as readWithAi does. The model writes no text. */
export function glue(text: string, list: Item[], given: Pred[], clamp = false) {
  const preds = !clamp ? given : given.map((p, i) => {
    /* A name stops at its first full stop outside brackets, whatever the model says. */
    const m = /^(?:[^.(]|\([^)]*\))+?(?=[.:]\s)/.exec(list[i]!.t); const n = m ? [...m[0]].length : 0;
    return n >= 2 && p.end > n ? { ...p, end: n } : p;
  });
  const raw = parseStatBlock(text);
  const entries: any[] = [], keep: string[] = [], head: string[] = [];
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
    if (shown) entries.push({ section: label.slice(2), name: shown, opening: rest.replace(/^[\s.:;,–—-]+/, '').split(/\s+/).slice(0, 6).join(' ') });
  });
  const x = { name: '', sizeTypeAlignment: '', armorClass: '', hitPoints: '', speed: '', initiative: '', str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0, savingThrows: '', skills: '', damageVulnerabilities: '', damageResistances: '', damageImmunities: '', conditionImmunities: '', senses: '', languages: '', challenge: '', proficiencyBonus: '', legendaryActionsPerRound: raw.block.legendaryCount, entries };
  const layout = layOut(x, keep.join('\n'));
  /* x carries no header values (they stay with the rules), so the printed header lines go on top for the app's reader to read. */
  return { raw, layout, result: combine(parseStatBlock(`${head.join('\n')}\n\n${layout.text}`), raw, layout) };
}
export { needsHelp, parseStatBlock, normalize };
