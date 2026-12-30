/* The way back from a press that throws work away.

   Clear, Load, Vibe Check CR, Reset, × on an entry and a preset over typed text
   each put something else where somebody's work was. The work is kept, both
   halves of the page together, and offered until something is edited. */

import { DEFAULTS } from './calcState.ts';
import { shelfName } from './library.ts';
import { keyOf } from './records.ts';
import { ENTRY_SECTIONS, defaultStatBlock } from './statblock.ts';
import type { Entry, EntrySection, StatBlock } from './statblock.ts';
import type { Renamed } from './sync.ts';
import type { CalcState } from './types.ts';
import type { VibeReport } from './vibeCheck.ts';

/** What the page holds: the calculator, with the profile and the report that go with it, and the monster. */
export interface Work {
  calc: CalcState;
  profile: string;
  report: VibeReport | null;
  sb: StatBlock;
}

/**
 * What was pressed, which is what the way back is offered beside. A section
 * stands for × or a preset in its list of entries, and `check` for the Vibe
 * Check CR in the Monster Maker, which changes the calculator above it.
 */
export type Press = 'calculator' | 'check' | 'load' | 'clear' | EntrySection;

export interface Undo {
  /** What comes back. */
  work: Work;
  /** What the press put in its place. */
  now: Work;
  press: Press;
  /** What the press did, "Loaded Owlbear." */
  said: string;
  /** What comes back in words, for the button: "Owlbear", or "Rend and the calculator". */
  what: string;
}

/** Whether the page still holds what the press put there. Any edit makes a new object of the half it is in. */
export const isStanding = (undo: Undo | null, page: Work): undo is Undo =>
  undo !== null && undo.now.calc === page.calc && undo.now.sb === page.sb;

/**
 * What to offer after a press, or nothing if no work was lost.
 *
 * Presses made one after another lead back to the work before the first, so a
 * double-click on Clear costs nothing, and neither does the wrong dragon
 * followed by the right one. A change to an entry is an edit of the monster it
 * is in, though, so that only goes on from another: × on a dragon just loaded
 * brings back the entry, not the work the dragon replaced.
 */
export function afterPress(undo: Undo | null, page: Work, now: Work, press: Press, said = ''): Undo | null {
  const goesOn = isStanding(undo, page) && (!isInList(press) || isInList(undo.press));
  const work = goesOn ? undo.work : page;
  const what = whatComesBack(work, now);
  return what ? { work, now, press, said, what } : null;
}

const isInList = (press: Press): boolean => ENTRY_SECTIONS.some((section) => section === press);

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const allEntries = (sb: StatBlock): Entry[] => ENTRY_SECTIONS.flatMap((s) => sb.entries[s]);

/**
 * What is open, and the way back from it, once a sync has given records new
 * names. Under an old one, the next Save would land on another record.
 */
export function followRenames(undo: Undo | null, page: Work, renamed: readonly Renamed[]) {
  const nameOf = (shelf: Renamed['shelf'], name: string): string | undefined =>
    renamed.find((r) => r.shelf === shelf && keyOf[shelf](r.from) === keyOf[shelf](name))?.to;
  const under = (work: Work): Work => {
    const name = nameOf('monsters', shelfName(work.sb));
    return {
      ...work,
      profile: nameOf('profiles', work.profile) ?? work.profile,
      sb: name ? { ...work.sb, name } : work.sb,
    };
  };
  const now = under(page);
  const standing = isStanding(undo, page) ? { ...undo, work: under(undo.work) } : null;
  return { now, undo: standing && afterPress(standing, page, now, standing.press, standing.said) };
}

/** Another monster by its name, and otherwise the entries it lost and the calculator. */
function whatComesBack(work: Work, now: Work): string {
  const isOther = !isSame({ ...work.sb, entries: null }, { ...now.sb, entries: null });
  if (isOther && !isSame(work.sb, defaultStatBlock())) return shelfName(work.sb);

  const isHere = (entry: Entry): boolean => allEntries(now.sb).some((other) => isSame(entry, other));
  const lost = allEntries(work.sb).filter((e) => `${e.name}${e.text}`.trim() && !isHere(e));
  const things = nameThem(lost);
  if (!isSame(work.calc, now.calc) && !isSame(work.calc, DEFAULTS)) things.push('the calculator');
  return new Intl.ListFormat('en-GB').format(things);
}

/** Entries by name. Past three, or where one has no name, a count says it better. */
export function nameThem(entries: readonly Entry[]): string[] {
  const names = entries.map((e) => e.name.trim());
  if (names.length <= 3 && names.every(Boolean)) return names;
  return [`${names.length} ${names.length === 1 ? 'entry' : 'entries'}`];
}
