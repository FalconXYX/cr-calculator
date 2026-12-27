/* Published material, as something to build from.

   tools/build-bestiary.mjs writes two catalogues into src/data: one row per
   named trait, and the creatures as stat blocks ready to be edited. Each is over
   a third of a megabyte, so neither ships with the app: they arrive on demand,
   the first time someone opens a list of them. */

import { reviveStatBlock } from './statblock.ts';
import type { SavedStatBlock, StatBlock } from './statblock.ts';

/** One named feature, in the wording most creatures share. */
export interface CatalogTrait {
  id: string;
  name: string;
  text: string;
  /**
   * A creature that has it.
   *
   * Names repeat with different numbers in them — Regeneration is 10 hit
   * points on a troll and 20 on a vampire — so the list needs something
   * besides the name to tell two entries apart.
   */
  example: string;
  /** How many published creatures have this trait. */
  count: number;
}

/** A published monster, ready to be loaded into the maker and changed. */
export interface MonsterTemplate {
  id: string;
  name: string;
  cr: string;
  /** Which book it was printed in, as 5etools abbreviates them. */
  source: string;
  /** Page in the book it was printed in, for looking it up. */
  page: number;
  /** Also in the System Reference Document 5.2, which is openly licensed. */
  srd: boolean;
  /**
   * Stored with every default-valued field left out, which is a third off
   * the download. reviveStatBlock puts them all back.
   */
  block: SavedStatBlock;
}

/**
 * The books whose job is creatures, as 5etools abbreviates them.
 *
 * Everything else in the catalogue is an adventure, and an adventure's
 * bestiary is a different kind of thing: mostly one-off NPCs, variants and
 * renamed stock monsters. Infernal Machine Rebuild has an ettin in it called
 * "The Demogorgon", whose every action still reads "the ettin" — useful if
 * you are running that adventure, noise if you are building a monster.
 *
 * Two thirds of the catalogue is adventures, so they start hidden.
 *
 * Setting books count as monster books. Ravnica and Theros and Eberron are
 * not telling a story; their creatures are meant to be reused, which is the
 * distinction that matters here. Strixhaven is an adventure and is not on the
 * list, despite reading like a setting book.
 *
 * Anything unrecognised counts as an adventure. The list only ever grows, and
 * a creature wrongly hidden is one toggle away, while one wrongly shown is a
 * puzzle.
 */
export const MONSTER_BOOKS: ReadonlySet<string> = new Set([
  /* Bestiaries */
  'XMM', 'MM', 'MPMM', 'MTF', 'VGM', 'MFF', 'FTD', 'BGG', 'BAM', 'MPP',
  'MaBJoV', 'BMT', 'MCV1SC', 'MCV2DC', 'MCV3MC', 'MCV4EC',
  /* Rulebooks */
  'XPHB', 'XDMG', 'PHB', 'DMG', 'XGE', 'TCE',
  /* Setting books */
  'ERLW', 'EGW', 'MOT', 'GGR', 'VRGR', 'AAG', 'SatO', 'TDCSR',
]);

/** Whether a creature came from a book of monsters rather than a story. */
export const fromMonsterBook = (t: MonsterTemplate): boolean =>
  MONSTER_BOOKS.has(t.source);

export const templateBlock = (t: MonsterTemplate): StatBlock => reviveStatBlock(t.block);

/* ---------------- Searching ---------------- */

/** How many rows a list shows. A search hands back one more, so that the list can tell it is not all of them. */
export const ROWS_SHOWN = 80;

/**
 * How well one name answers a query, higher being better, 0 being no match.
 *
 * A name that starts with what was typed comes first, then a word inside it
 * that does, then anything that merely contains it: typing "gob" should
 * reach Goblin before Hobgoblin Captain, and reach it before anything whose
 * description happens to mention goblins.
 */
function score(name: string, query: string): number {
  const n = name.toLowerCase();
  if (n === query) return 4;
  if (n.startsWith(query)) return 3;
  if (n.includes(` ${query}`) || n.includes(`(${query}`)) return 2;
  if (n.includes(query)) return 1;
  return 0;
}

function rank<T>(list: readonly T[], query: string, name: (t: T) => string, limit: number): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return list.slice(0, limit);
  const hits: { item: T; s: number }[] = [];
  for (const item of list) {
    const s = score(name(item), q);
    if (s) hits.push({ item, s });
  }
  /* Stable underneath the score, so an unsearched list and a searched one
     put the same names in the same order. */
  hits.sort((a, b) => b.s - a.s);
  return hits.slice(0, limit).map((h) => h.item);
}

export function searchTraits(
  list: readonly CatalogTrait[], query: string, limit = ROWS_SHOWN + 1,
): CatalogTrait[] {
  return rank(list, query, (t) => t.name, limit);
}

export function searchTemplates(
  list: readonly MonsterTemplate[], query: string, limit = ROWS_SHOWN + 1,
): MonsterTemplate[] {
  return rank(list, query, (t) => t.name, limit);
}

/**
 * The trait's name without the bracket that qualifies it.
 *
 * The book writes "Legendary Resistance (3/Day, or 4/Day in Lair)", and the
 * calculator calls the same feature "Legendary Resistance". Comparing them
 * needs the brackets gone or every one of them reads as a new trait.
 */
export const plainName = (name: string): string =>
  name.replace(/\s*\([^)]*\)\s*$/, '').trim();

/* ---------------- Loading ---------------- */

let hasFailed = false;
const watchers = new Set<() => void>();

/** Whether a list could not be fetched. Safari and Firefox remember that, so only a new page asks again. */
export const downloadFailed = (): boolean => hasFailed;

/** Told when that happens, so whatever shows the wait can redraw. */
export function watchDownloads(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}

/** A list that is fetched the first time it is asked for, and kept. Asking never fails: it goes on waiting. */
export function fetchedOnce<T>(download: () => Promise<T>): () => Promise<T> {
  let list: Promise<T> | null = null;
  return () => {
    list ??= new Promise<T>((arrive) => {
      download().then(arrive, () => {
        hasFailed = true;
        for (const watcher of watchers) watcher();
      });
    });
    return list;
  };
}

/** The creature catalogue. */
export const loadTemplates = fetchedOnce<readonly MonsterTemplate[]>(
  () => import('../data/monsterTemplates.ts').then((m) => m.MONSTER_TEMPLATES));

/**
 * The trait catalogue, which is also fetched rather than bundled.
 *
 * Twelve hundred traits is a third of a megabyte, and it used to ride in the
 * first load because there were only a hundred and thirty of them. It is open
 * to everyone, unlike the creatures, but that is no reason to make everyone
 * wait for it before the calculator appears.
 */
export const loadTraits = fetchedOnce<readonly CatalogTrait[]>(
  () => import('../data/monsterTraits.ts').then((m) => m.MONSTER_TRAITS));
