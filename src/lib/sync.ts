/* What gets synced, and how two copies of it are reconciled.

   Nothing here knows about Google, or about the network at all. It reads and
   writes the same two shelves the app already had — saved calculations and
   saved monsters — and it can merge a second copy of them into the first.
   That keeps the hard part, which is the merging, testable in Node.

   The rule is last write wins, per record rather than per shelf. A snapshot
   is not a backup to be restored over the top of whatever is here: both sides
   have usually been edited since they last spoke, and taking either one whole
   throws away the other's afternoon. So every record carries an id and the
   moment it was saved, every deletion leaves a gravestone, and merging walks
   the union of the two and keeps the later of each.

   Profiles did not used to carry either. Rather than widen CalcState — which
   the engine reads, and which has no business growing fields about storage —
   the times and the ids live in maps beside them. Anything saved before there
   were times reads as time zero, which loses to any real edit on another
   device and beats nothing at all. That is the right way round. */

import type { CalcState } from './types.ts';
import { reviveState } from './calcState.ts';
import { LIBRARY_KEY, monstersToStore, reviveSaved, savedMonsters } from './library.ts';
import type { SavedMonster } from './library.ts';
import {
  freeName, gravestones, ID_KEY, idsToStore, isMadeId, keyOf, madeFirst, mergeTimes, newestFirst,
  newId, noTimes, put, SHELVES, storedIds, sweep, timesWhere, TOMBSTONE_KEY, withGravestone,
} from './records.ts';
import type { Saved, Shelf, Times } from './records.ts';
import { NOT_STORED, readStored, writeAll, writeStored } from '../hooks/usePersistentState.ts';

export const PROFILE_KEY = 'cr-calc-profiles';
const TIME_KEY = 'cr-calc-profile-times';
/** When this browser last finished a sync, in milliseconds. */
export const LAST_KEY = 'cr-calc-google-last-sync';
/** When each record that Drive held then had been saved or deleted. */
export const SENT_KEY = 'cr-calc-sent';
/** What sync last gave another name, and which. */
export const RENAMED_KEY = 'cr-calc-renamed';

/** The keys a local write has to be on for sync to care about it. */
export const SYNCED_KEYS: readonly string[] = [PROFILE_KEY, TOMBSTONE_KEY, LIBRARY_KEY];

export interface SavedProfile extends Saved { state: CalcState }

export interface Snapshot {
  version: 1;
  profiles: SavedProfile[];
  monsters: SavedMonster[];
  forgotten: Times;
}

export const emptySnapshot = (): Snapshot =>
  ({ version: 1, profiles: [], monsters: [], forgotten: noTimes() });

/* ---------------- The local shelves ---------------- */

/** What an object holds, or nothing if it is not one. */
const entriesOf = (raw: unknown): [string, unknown][] =>
  (raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.entries(raw) : []);

const timeOf = (raw: unknown): number => (typeof raw === 'number' && Number.isFinite(raw) ? raw : 0);

/** Every saved calculation, newest first. */
export function savedProfiles(): SavedProfile[] {
  const times = new Map(entriesOf(readStored<unknown>(TIME_KEY, null)));
  const ids = storedIds('profiles');
  return entriesOf(readStored<unknown>(PROFILE_KEY, null))
    .filter(([name]) => name)
    .map(([name, state]) => ({
      id: ids.get(name) ?? name, name, savedAt: timeOf(times.get(name)), state: reviveState(state),
    }))
    .sort(newestFirst);
}

const profilesToStore = (profiles: readonly SavedProfile[]) => ({
  [PROFILE_KEY]: Object.fromEntries(profiles.map((p) => [p.name, p.state])),
  [TIME_KEY]: Object.fromEntries(profiles.map((p) => [p.name, p.savedAt])),
  ...idsToStore('profiles', profiles),
});

/** Save one calculation, over any of the same name. False if the browser refused to store it. */
export const putProfile = (name: string, state: CalcState): boolean =>
  writeAll(profilesToStore(put('profiles', savedProfiles(), { name, state })));

export function dropProfile(id: string): void {
  const shelf = savedProfiles();
  const old = shelf.find((p) => p.id === id);
  if (!old) return;
  writeAll({ ...profilesToStore(shelf.filter((p) => p !== old)), ...withGravestone('profiles', old) });
}

export const localSnapshot = (): Snapshot =>
  ({ version: 1, profiles: savedProfiles(), monsters: savedMonsters(), forgotten: gravestones() });

/* ---------------- The file ---------------- */

/** As it is written. A calculation goes under its name, where a version from before there were ids looks for it. */
export const toFile = ({ profiles, ...rest }: Snapshot) =>
  ({ ...rest, profiles: Object.fromEntries(profiles.map(({ name, ...record }) => [name, record])) });

/**
 * The id of a record in the file that has none, having been written or passed
 * on by a version from before there were ids: that of the record of its name
 * here, if Drive has had that one, and otherwise its name.
 */
export function idsByName(): (shelf: Shelf, name: string) => string {
  const sent = timesWhere(readStored<unknown>(SENT_KEY, null));
  const local = localSnapshot();
  const had = (shelf: Shelf) => new Map(local[shelf]
    .filter((r) => r.id in sent[shelf])
    .map((r) => [keyOf[shelf](r.name), r.id]));
  const ids = { profiles: had('profiles'), monsters: had('monsters') };
  return (shelf, name) => ids[shelf].get(keyOf[shelf](name)) ?? keyOf[shelf](name);
}

/** Anything at all, turned into a snapshot. It came from a file in a cloud. */
export function reviveSnapshot(
  raw: unknown, idOf = (shelf: Shelf, name: string): string => keyOf[shelf](name),
): Snapshot {
  const file = (raw ?? {}) as Partial<Record<keyof Snapshot, unknown>>;
  const profiles = entriesOf(file.profiles)
    .filter(([name, row]) => name && row && typeof row === 'object')
    .map(([name, row]) => {
      const { id, savedAt, state } = row as Partial<SavedProfile>;
      return {
        id: typeof id === 'string' && id ? id : idOf('profiles', name),
        name, savedAt: timeOf(savedAt), state: reviveState(state),
      };
    });
  const monsters = (Array.isArray(file.monsters) ? file.monsters : []).flatMap((row) => {
    const m = reviveSaved(row);
    if (!m) return [];
    return [(row as Partial<SavedMonster>).id ? m : { ...m, id: idOf('monsters', m.name) }];
  });
  return {
    version: 1,
    profiles: profiles.sort(newestFirst),
    monsters: monsters.sort(newestFirst),
    forgotten: timesWhere(file.forgotten),
  };
}

/* ---------------- The merge ---------------- */

/** Key order is insertion order, which differs between two browsers holding
    identical data. Sorted, so the digest below means what it says. */
function canon(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canon);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = canon((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** A stable string for a snapshot's contents, or for one record's. */
export const digest = (value: unknown): string => JSON.stringify(canon(value));

/** The later save of a record. Two of one moment are settled by what they hold, so that every device picks the same. */
const later = <T extends Saved>(a: T, b: T): T =>
  (a.savedAt > b.savedAt || (a.savedAt === b.savedAt && digest(a) > digest(b)) ? a : b);

/** What a record holds, apart from which one it is and when it was saved. */
const contentsOf = ({ id: _id, savedAt: _savedAt, ...rest }: Saved): string => digest(rest);

/** A record under a new name, which a monster's block carries too. A moment later, so that the new name wins everywhere. */
const renamedTo = <T extends Saved & { block?: object }>(record: T, name: string): T =>
  ({ ...record, name, savedAt: record.savedAt + 1, ...(record.block && { block: { ...record.block, name } }) });

/**
 * Different records of one name, each with a name of its own.
 *
 * The one made first keeps it, so every device renames the same one. Two that
 * hold the same are only one, which is what becomes of a record that a version
 * from before there were ids has passed on without its own. The other id is
 * laid to rest as it was saved, or a device still holding it would bring the
 * record back after it is deleted. A later save of it lives.
 */
function apart<T extends Saved>(shelf: Shelf, records: readonly T[], gone: Times[Shelf]): T[] {
  const names = new Set(records.map((r) => keyOf[shelf](r.name)));
  const isTaken = (name: string): boolean => names.has(keyOf[shelf](name));
  const out = new Map<string, T>();
  for (const record of [...records].sort(madeFirst)) {
    const key = keyOf[shelf](record.name);
    const namesake = out.get(key);
    if (!namesake) out.set(key, record);
    else if (contentsOf(namesake) !== contentsOf(record)) {
      const name = freeName(record.name, isTaken);
      names.add(keyOf[shelf](name));
      out.set(keyOf[shelf](name), renamedTo(record, name));
    } else {
      const [kept, dropped] = isMadeId(namesake.id) ? [namesake, record] : [record, namesake];
      out.set(key, kept);
      gone[dropped.id] = Math.max(gone[dropped.id] ?? 0, dropped.savedAt);
    }
  }
  return [...out.values()];
}

/** Two snapshots in one. Each record is its later save, unless a deletion was laid after that. */
export function merge(mine: Snapshot, theirs: Snapshot, now: number = Date.now()): Snapshot {
  const forgotten = sweep(mergeTimes(mine.forgotten, theirs.forgotten), now);
  const mergeShelf = <T extends Saved>(shelf: Shelf, records: readonly T[]): T[] => {
    const latest = new Map<string, T>();
    for (const r of records) latest.set(r.id, later(latest.get(r.id) ?? r, r));
    const living = [...latest.values()].filter((r) => !(forgotten[shelf][r.id]! >= r.savedAt));
    return apart(shelf, living, forgotten[shelf]).sort(newestFirst);
  };
  return {
    version: 1,
    profiles: mergeShelf('profiles', [...mine.profiles, ...theirs.profiles]),
    monsters: mergeShelf('monsters', [...mine.monsters, ...theirs.monsters]),
    forgotten,
  };
}

/* ---------------- After the upload ---------------- */

/** When each record on a snapshot was saved or deleted. */
function timesOf({ profiles, monsters, forgotten }: Snapshot): Times {
  const times = timesWhere(forgotten);
  for (const p of profiles) times.profiles[p.id] = p.savedAt;
  for (const m of monsters) times.monsters[m.id] = m.savedAt;
  return times;
}

/** When this browser last finished a sync, or null if it is not synced. */
export const lastSync = (): number | null => {
  const at = readStored<unknown>(LAST_KEY, null);
  return typeof at === 'number' && Number.isFinite(at) ? at : null;
};

/** Whether anything here has not been sent. */
export function unsent(): boolean {
  const last = lastSync();
  if (last === null) return true;
  const raw = readStored<unknown>(SENT_KEY, null);
  const sent = timesWhere(raw);
  const times = timesOf(localSnapshot());
  /* With no note of what was sent, the last sync was by a version that kept none. */
  return SHELVES.some((shelf) => Object.entries(times[shelf])
    .some(([id, at]) => (raw ? sent[shelf][id] !== at : at > last)));
}

/** A record that a sync gave another name. */
export interface Renamed { shelf: Shelf; from: string; to: string }

export const lastRenamed = (): Renamed[] => readStored<Renamed[] | null>(RENAMED_KEY, null) ?? [];

/**
 * Lay what was uploaded over the shelves, without losing anything saved or
 * deleted here while that was in flight.
 *
 * Returns true when such an edit was kept, which means the remote does not
 * hold it yet and another exchange has to send it.
 */
export function land(uploaded: Snapshot): boolean {
  const before = localSnapshot();
  const kept = merge(before, uploaded);
  const renamed = SHELVES.flatMap((shelf) => {
    const names = new Map(before[shelf].map((r) => [r.id, r.name]));
    return kept[shelf]
      .filter((r) => r.name !== (names.get(r.id) ?? r.name))
      .map((r): Renamed => ({ shelf, from: names.get(r.id)!, to: r.name }));
  });
  const isStored = writeAll({
    /* First, so that what is open has its new name before the shelf is read back. */
    ...(renamed.length ? { [RENAMED_KEY]: renamed } : {}),
    ...profilesToStore(kept.profiles),
    ...monstersToStore(kept.monsters),
    [TOMBSTONE_KEY]: kept.forgotten,
    [SENT_KEY]: timesOf(uploaded),
  });
  if (!isStored) throw new Error(NOT_STORED);
  return digest(kept) !== digest(uploaded);
}

/**
 * One exchange, and what it brings back laid over the shelves. Signing out
 * meanwhile leaves everything as it is.
 *
 * `landing` is on while the shelves are written, so that isn't taken for an edit.
 */
export async function syncOnce(
  swap: () => Promise<Snapshot>, stale: () => boolean, landing: { current: boolean },
): Promise<'stale' | 'done' | 'again'> {
  const uploaded = await swap();
  if (stale()) return 'stale';
  landing.current = true;
  try {
    const isKept = land(uploaded);
    writeStored(LAST_KEY, Date.now());
    return isKept ? 'again' : 'done';
  } finally {
    landing.current = false;
  }
}

/* ---------------- Records from before there were ids ---------------- */

/**
 * Writes down an id for every record that has none. Run as the page opens,
 * before anything is saved, and again before each merge.
 *
 * One saved up to the last sync is on other devices too, so its name is its id,
 * which they all work out alike. Any other gets one of its own.
 */
export function giveIds(): void {
  const last = lastSync() ?? -1;
  const local = localSnapshot();
  const isFirst = readStored<unknown>(ID_KEY.profiles, null) === null;
  for (const shelf of SHELVES) {
    const ids = storedIds(shelf);
    for (const { name, savedAt } of local[shelf]) {
      const key = keyOf[shelf](name);
      if (!ids.has(key)) ids.set(key, savedAt > last ? newId(savedAt) : key);
    }
    writeStored(ID_KEY[shelf], Object.fromEntries(ids));
    /* A gravestone from then is under a name, and one laid since the last sync
       may be for a record that no other device ever had. */
    if (isFirst) for (const [id, at] of Object.entries(local.forgotten[shelf])) local.forgotten[shelf][id] = Math.min(at, last);
  }
  if (isFirst) writeStored(TOMBSTONE_KEY, local.forgotten);
}
