/* Which saved record is which, and when it was last touched.

   A name does not say which. Every device suggests "Monster 1", and two of
   them can be two different monsters. So a record is given an id when it is
   first saved, and keeps it through every later save and every new name.

   Nor does a record's absence say what became of it. With two browsers
   holding the same shelf, "this one is missing from over there" is ambiguous:
   it either has not arrived yet or it has been thrown away. Merging without
   knowing which resurrects every deletion the moment the other device next
   connects. So a deletion leaves a gravestone under the record's id, and a
   merge drops a record older than its own. They are kept for half a year,
   which is far longer than it takes a second device to come back, and then
   swept up so the file does not grow without bound. */

import { readStored } from '../hooks/usePersistentState.ts';

export type Shelf = 'profiles' | 'monsters';
export const SHELVES: readonly Shelf[] = ['profiles', 'monsters'];

export interface Saved {
  id: string;
  /** What it was saved as, which no two on a shelf share. */
  name: string;
  /** Milliseconds, so the shelf can be shown newest first. */
  savedAt: number;
}

/** What makes two names the same one. Case does not, for a monster. */
export const keyOf: Record<Shelf, (name: string) => string> = {
  profiles: (name) => name,
  monsters: (name) => name.trim().toLowerCase(),
};

/** Newest first, and in one order on every device. */
export const newestFirst = (a: Saved, b: Saved): number =>
  b.savedAt - a.savedAt || (a.id > b.id ? -1 : 1);

/* ---------------- Ids ---------------- */

/** When it was made, so that ids sort by that, and a random part, since two devices can share a moment. */
export const newId = (madeAt: number = Date.now()): string =>
  `#${madeAt.toString(36).padStart(8, '0')}${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`;

/** Not the name of a record from before there were ids, which stands in for one. See `giveIds`. */
export const isMadeId = (id: string): boolean => id.startsWith('#');

/** The one made first comes first. Those from before there were ids are the oldest. */
export const madeFirst = (a: Saved, b: Saved): number =>
  Number(isMadeId(a.id)) - Number(isMadeId(b.id)) || (a.id < b.id ? -1 : 1);

/** Kept beside the shelves, by name, so that a page still open from before there were ids cannot drop them. */
export const ID_KEY: Record<Shelf, string> = {
  profiles: 'cr-calc-profile-ids',
  monsters: 'cr-calc-monster-ids',
};

export const storedIds = (shelf: Shelf): Map<string, string> =>
  new Map(Object.entries(readStored<Record<string, string> | null>(ID_KEY[shelf], null) ?? {}));

export const idsToStore = (shelf: Shelf, records: readonly Saved[]) =>
  ({ [ID_KEY[shelf]]: Object.fromEntries(records.map((r) => [keyOf[shelf](r.name), r.id])) });

/* ---------------- Saving ---------------- */

/**
 * The time to put on a save or a deletion: now, or just after what it is of.
 *
 * That may have come from a device whose clock is ahead of this one, and the
 * later time wins. A tenth of a second, because a sync that gives a record a
 * new name moves its time on too, by 1 ms, and must not win over somebody.
 */
const timeAfter = (savedAt: number): number => Math.max(Date.now(), savedAt + 100);

/** Puts something on a shelf, over whatever has its name there, and first. */
export function put<T extends Saved>(
  shelf: Shelf, records: readonly T[], added: Omit<T, 'id' | 'savedAt'>,
): T[] {
  const isNamesake = (r: T): boolean => keyOf[shelf](r.name) === keyOf[shelf](added.name);
  const old = records.find(isNamesake);
  const saved = { ...added, id: old?.id ?? newId(), savedAt: timeAfter(old?.savedAt ?? 0) } as T;
  return [saved, ...records.filter((r) => !isNamesake(r))];
}

/** "Monster 1 (2)", or the first number after that which is free. */
export function freeName(name: string, isTaken: (name: string) => boolean): string {
  const [, base, number] = /^(.*?)(?: \((\d{1,6})\))?$/s.exec(name)!;
  let n = Number(number ?? 1) + 1;
  while (isTaken(`${base} (${n})`)) n += 1;
  return `${base} (${n})`;
}

/* ---------------- While a tab is away ---------------- */

/** The saved record that an open draft has the name of. */
export interface Open { shelf: Shelf; id: string; name: string }

type Shelves = Record<Shelf, readonly Saved[]>;

export const openRecords = (drafts: Record<Shelf, string>, shelves: Shelves): Open[] =>
  SHELVES.flatMap((shelf) => {
    const record = shelves[shelf].find((r) => keyOf[shelf](r.name) === keyOf[shelf](drafts[shelf]));
    return record ? [{ shelf, id: record.id, name: record.name }] : [];
  });

/** Which of them have another name by now, which a tab that was away did not hear of. */
export const renamedSince = (open: readonly Open[], shelves: Shelves) =>
  open.flatMap(({ shelf, id, name }) => {
    const to = shelves[shelf].find((r) => r.id === id)?.name;
    return to && to !== name ? [{ shelf, from: name, to }] : [];
  });

/* ---------------- Deleting ---------------- */

export const TOMBSTONE_KEY = 'cr-calc-forgotten';

/** How long a gravestone is honoured. */
const KEEP_MS = 180 * 24 * 60 * 60 * 1000;

/** Id to when it happened, for each shelf. */
export type Times = Record<Shelf, Record<string, number>>;

/** Maps from ids. A plain {} already answers to "constructor", which a monster from before there were ids may be called. */
export const noTimes = (): Times =>
  ({ profiles: Object.create(null) as Record<string, number>, monsters: Object.create(null) as Record<string, number> });

/** The times that a test lets through, whatever they came in. */
export function timesWhere(raw: unknown, test: (at: number) => boolean = () => true): Times {
  const out = noTimes();
  for (const shelf of SHELVES) {
    const given: unknown = (raw as Partial<Times> | null)?.[shelf];
    if (!given || typeof given !== 'object') continue;
    for (const [id, at] of Object.entries(given)) {
      if (typeof at === 'number' && Number.isFinite(at) && test(at)) out[shelf][id] = at;
    }
  }
  return out;
}

/** The later of each across two sets. */
export function mergeTimes(a: Times, b: Times): Times {
  const out = timesWhere(a);
  for (const shelf of SHELVES) {
    for (const [id, at] of Object.entries(b[shelf])) {
      out[shelf][id] = Math.max(out[shelf][id] ?? at, at);
    }
  }
  return out;
}

export const gravestones = (): Times => timesWhere(readStored<unknown>(TOMBSTONE_KEY, null));

/** The gravestones with one more, for a record that is being deleted. */
export function withGravestone(shelf: Shelf, { id, savedAt }: Saved) {
  const stones = gravestones();
  stones[shelf][id] = timeAfter(savedAt);
  return { [TOMBSTONE_KEY]: sweep(stones) };
}

/** Drops gravestones old enough that no device can still be carrying the body. */
export const sweep = (stones: Times, now: number = Date.now()): Times =>
  timesWhere(stones, (at) => now - at < KEEP_MS);
