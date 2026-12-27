/* Monsters you have kept.

   The editor holds one creature at a time and remembers it between visits,
   which is enough until you have made a second one. This is the shelf you put
   the first on while you work on the next.

   Stored whole rather than pruned against the defaults, the way the shipped
   catalogue is. The catalogue is a megabyte of creatures that has to travel
   down a wire; this is a handful, and a plain copy is one less thing that can
   go subtly wrong years from now when the defaults have moved underneath it.

   Whole also happens to be exactly what sync wants to send. */

import { reviveStatBlock } from './statblock.ts';
import type { StatBlock } from './statblock.ts';
import { freeName, idsToStore, keyOf, newestFirst, put, storedIds, withGravestone } from './records.ts';
import type { Saved } from './records.ts';
import { readStored, writeAll } from '../hooks/usePersistentState.ts';

export const LIBRARY_KEY = 'cr-calc-monster-library';

export interface SavedMonster extends Saved { block: StatBlock }

/** The shelf keys on the name, case ignored, so two Winter Wolves cannot sit side by side. */
export const shelfKey = keyOf.monsters;

/** What a block goes on the shelf as. */
export const shelfName = (block: StatBlock): string => block.name.trim() || 'Monster';

/** One row out of storage or off the wire, or null if it is not one. */
export function reviveSaved(row: unknown): SavedMonster | null {
  if (!row || typeof row !== 'object') return null;
  const { id, name, savedAt, block } = row as Partial<SavedMonster>;
  if (typeof name !== 'string' || !name) return null;
  /* Revived rather than trusted: this came out of storage, where it may
     have been written by a version of the app that did not have half of
     these fields. */
  return {
    id: typeof id === 'string' && id ? id : shelfKey(name),
    name,
    savedAt: typeof savedAt === 'number' && Number.isFinite(savedAt) ? savedAt : 0,
    block: reviveStatBlock(block),
  };
}

/** Everything on the shelf, newest first. */
export function savedMonsters(): SavedMonster[] {
  const raw = readStored<unknown>(LIBRARY_KEY, []);
  if (!Array.isArray(raw)) return [];
  const ids = storedIds('monsters');
  return raw
    .map(reviveSaved)
    .filter((m): m is SavedMonster => m !== null)
    .map((m) => ({ ...m, id: ids.get(shelfKey(m.name)) ?? m.id }))
    .sort(newestFirst);
}

export const monstersToStore = (monsters: readonly SavedMonster[]) => ({
  [LIBRARY_KEY]: monsters.map(({ name, savedAt, block }) => ({ name, savedAt, block })),
  ...idsToStore('monsters', monsters),
});

/**
 * Put one away, replacing anything of the same name. False if the browser
 * refused to store it.
 *
 * The name is the key, because that is how somebody looking at the shelf will
 * tell two creatures apart. Saving a second Winter Wolf is almost always
 * meant to replace the first rather than to sit beside it, and a shelf with
 * two identically named things on it is worse than either outcome.
 */
export function saveMonster(block: StatBlock): boolean {
  const name = shelfName(block);
  return writeAll(monstersToStore(put('monsters', savedMonsters(), { name, block: { ...block, name } })));
}

/** Take one off the shelf. False if the browser refused to store that. */
export function forgetMonster(id: string): boolean {
  const shelf = savedMonsters();
  const old = shelf.find((m) => m.id === id);
  if (!old) return true;
  return writeAll({ ...monstersToStore(shelf.filter((m) => m !== old)), ...withGravestone('monsters', old) });
}

/** Put back one that was taken off, beside any other that has its name by now. False if the browser refused. */
export function putBackMonster({ name, block }: SavedMonster): boolean {
  const names = new Set(savedMonsters().map((m) => shelfKey(m.name)));
  const isTaken = (n: string): boolean => names.has(shelfKey(n));
  return saveMonster({ ...block, name: isTaken(name) ? freeName(name, isTaken) : name });
}
