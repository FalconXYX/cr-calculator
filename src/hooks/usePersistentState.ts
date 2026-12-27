import { useEffect, useState } from 'react';

/** Told the key, every time anything is written through here or in another tab. */
type Watcher = (key: string) => void;
const watchers = new Set<Watcher>();

/**
 * Listen for writes, in this tab and in every other.
 *
 * One choke point rather than a notification bolted onto each shelf: sync has
 * to notice a saved profile, a saved monster and a deletion alike, and the
 * shelves have no reason to know that sync exists. Returns the unsubscribe.
 */
export function watchStored(fn: Watcher): () => void {
  /* The browser sends this event to the other tabs only, never to the writer. */
  const onStorage = (e: StorageEvent) => { if (e.key) fn(e.key); };
  window.addEventListener('storage', onStorage);
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * State mirrored into localStorage, and into sessionStorage for this tab alone.
 *
 * Every tab writes the same copy in localStorage, so a reload reads this tab's
 * own first. Otherwise it would come back holding whatever another tab did last.
 *
 * Every access is guarded: private windows, cleared site data and browsers
 * set to block storage all throw rather than returning empty, and a thrown
 * read here would take the whole app down on boot.
 */
export function usePersistentState<T>(
  key: string,
  initial: T,
  revive?: (raw: unknown) => T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key) ?? localStorage.getItem(key);
      if (raw === null) return initial;
      const parsed: unknown = JSON.parse(raw);
      return revive ? revive(parsed) : (parsed as T);
    } catch {
      return initial;
    }
  });
  const [keep] = useState(() => keeper(key));
  useEffect(() => { keep(value); }, [keep, value]);

  return [value, setValue];
}

/**
 * Keeps what a tab holds, for itself and for the next tab to open.
 *
 * What it opened on is only kept for itself. Another tab may have made a later
 * draft since, and a reload must not put this one over it.
 */
export function keeper(key: string): (value: unknown) => void {
  let last: string | undefined;
  return (value) => {
    const raw = JSON.stringify(value);
    if (last !== undefined && raw !== last) writeStored(key, value);
    last = raw;
    try { sessionStorage.setItem(key, raw); } catch { /* as in writeAll */ }
  };
}

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/** Why a save did not land, for whoever has to say so. */
export const NOT_STORED =
  'Not saved. This browser has no room left for this site, or blocks it from storing anything.';

/**
 * Writes several keys, or none of them. A shelf takes more than one, and half
 * of one would say that a record holds what another does.
 *
 * Returns whether it landed. Most callers carry on either way; a save has to say.
 */
export function writeAll(values: Record<string, unknown>): boolean {
  /* Only what was written is put back. A key that never changed is left alone,
     since a browser that refuses one write may well refuse the next. */
  const written: [string, string | null][] = [];
  try {
    for (const [key, value] of Object.entries(values)) {
      const before = localStorage.getItem(key);
      localStorage.setItem(key, JSON.stringify(value));
      written.push([key, before]);
    }
  } catch {
    /* Storage is full or unavailable; the app still works, it just will not
       resume. All taken out before any goes back, so that it fits. */
    try {
      for (const [key] of written) localStorage.removeItem(key);
      for (const [key, raw] of written) if (raw !== null) localStorage.setItem(key, raw);
    } catch { /* unavailable */ }
    return false;
  }
  /* Watchers only after a write that landed, and never allowed to take the
     write down with them. */
  for (const key of Object.keys(values)) {
    for (const fn of watchers) {
      try { fn(key); } catch { /* not this caller's problem */ }
    }
  }
  return true;
}

export const writeStored = (key: string, value: unknown): boolean => writeAll({ [key]: value });
