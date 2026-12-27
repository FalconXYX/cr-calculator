/* Wiring the shelves to a Google account.

   Three things make a sync happen: connecting, coming back to the tab, and
   editing something. The first two pull; the last pushes, after a pause long
   enough that saving three profiles in a row is one upload rather than three.

   Every one of them goes through the same exchange — read the remote, fold it
   into the local, write back if the fold moved anything — because a push that
   has not read first is how the other device's afternoon disappears. */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ACCOUNT_KEY, configured, connect as openDrive, disconnect as closeDrive,
  exchange, NeedsClick, preload, signedIn, storedAccount, whoAmI,
} from '../lib/googleDrive.ts';
import type { Account } from '../lib/googleDrive.ts';
import {
  land, LAST_KEY, lastRenamed, lastSync as storedLast, RENAMED_KEY, SENT_KEY, SYNCED_KEYS, unsent,
} from '../lib/sync.ts';
import type { Renamed } from '../lib/sync.ts';
import { readStored, watchStored, writeStored } from './usePersistentState.ts';

/** Whether this browser has ever connected, so a reload can pick up quietly. */
const OPT_KEY = 'cr-calc-google-sync';

type SyncPhase =
  /** No client ID is configured, so there is nothing to show. */
  | 'off'
  /** Configured, nobody signed in. */
  | 'out'
  /** Talking to Google. */
  | 'working'
  /** Signed in, and as up to date as `waiting` and `error` say. */
  | 'ready';

export interface GoogleSync {
  available: boolean;
  phase: SyncPhase;
  account: Account | null;
  lastSync: number | null;
  /** Something here is not on Drive yet, and it takes a click to send it. */
  waiting: boolean;
  /** What was given another name because a different record had the same one, until the next Sync now. */
  renamed: Renamed[];
  error: string | null;
  connect: () => void;
  disconnect: () => void;
  syncNow: () => void;
}

/** How long after an edit to send it. */
const SETTLE_MS = 2500;
/** The shortest gap between two pulls triggered by returning to the tab. */
const REFRESH_MS = 60_000;

const reason = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  return text || 'Sync failed.';
};

export function useGoogleSync(): GoogleSync {
  const available = useMemo(configured, []);
  /* A browser that connected before is shown connected from the first frame.
     Its token did not survive the reload; the next press of Sync now gets a
     fresh one, and until then edits wait. */
  const [phase, setPhase] = useState<SyncPhase>(() =>
    !available ? 'off' : readStored<boolean>(OPT_KEY, false) ? 'ready' : 'out');
  const [account, setAccount] = useState<Account | null>(() =>
    phase === 'ready' ? storedAccount() : null);
  const [lastSync, setLastSync] = useState<number | null>(() =>
    phase === 'ready' ? storedLast() : null);
  const [waiting, setWaiting] = useState(() => phase === 'ready' && unsent());
  const [renamed, setRenamed] = useState<Renamed[]>(() => (phase === 'ready' ? lastRenamed() : []));
  const [error, setError] = useState<string | null>(null);

  /* Writes made by sync itself, which are not edits however much they look
     like them. */
  const landing = useRef(false);
  const busy = useRef(false);
  const again = useRef(false);
  const ranAt = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  /* Bumped by signing out, so a sync still in flight finds out it no longer
     speaks for anyone and leaves the signed-out state alone. */
  const generation = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const runRef = useRef<(interactive: boolean) => Promise<void>>(async () => {});

  const run = useCallback(async (interactive: boolean): Promise<void> => {
    /* One conversation at a time. A second request while the first is in
       flight is remembered, not dropped — it may be carrying the edit that
       arrived a moment after the upload started. */
    if (busy.current) { again.current = true; return; }
    /* Without a token only a click can get one, so anything else leaves the
       edit waiting for the next press of Sync now, and says so. */
    if (!interactive && !signedIn()) { setWaiting(unsent()); return; }
    busy.current = true;
    const gen = generation.current;
    const stale = () => gen !== generation.current;
    const isRenewing = !signedIn();
    ranAt.current = Date.now();
    setPhase('working');
    setError(null);
    if (interactive) { writeStored(RENAMED_KEY, null); setRenamed([]); }

    try {
      const uploaded = await exchange(interactive);
      if (stale()) return;
      landing.current = true;
      try {
        /* The remote holds what was uploaded. An edit kept from during the
           upload is not on it yet, so it goes up in another exchange. */
        if (land(uploaded)) again.current = true;
      } finally {
        landing.current = false;
      }
      const at = Date.now();
      writeStored(LAST_KEY, at);
      setLastSync(at);
      /* The window that renews access lists every account, not only the last one. */
      if (isRenewing) {
        const who = await whoAmI();
        if (stale()) return;
        if (who.email) { writeStored(ACCOUNT_KEY, who); setAccount(who); }
      }
    } catch (caught) {
      if (stale()) return;
      /* The token ran out partway through. Same as above: it waits for a click. */
      if (!(caught instanceof NeedsClick)) setError(reason(caught));
    } finally {
      busy.current = false;
      if (!stale()) { setWaiting(unsent()); setPhase('ready'); }
      if (again.current) {
        again.current = false;
        void runRef.current(false);
      }
    }
  }, []);

  runRef.current = run;

  const schedule = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      /* Another tab's sync writes these keys too, and leaves nothing to send. */
      if (unsent()) void runRef.current(false);
    }, SETTLE_MS);
  }, []);

  /* Nothing local is deleted. Signing out stops the copying; it is not a way
     to throw away your monsters, and somebody who meant that would be very
     surprised to have done it by accident. */
  const leave = useCallback(() => {
    generation.current++;
    window.clearTimeout(timer.current);
    closeDrive();
    setPhase('out');
    setAccount(null);
    setLastSync(null);
    setWaiting(false);
    setRenamed([]);
    setError(null);
  }, []);

  /* ---- An edit means a push ---- */

  useEffect(() => {
    if (phase === 'off') return;
    if (phase === 'out') {
      /* Another tab signed this browser in. */
      return watchStored((key) => {
        if (key !== LAST_KEY || !readStored<boolean>(OPT_KEY, false)) return;
        setPhase('ready');
        setAccount(storedAccount());
        setLastSync(storedLast());
        setWaiting(unsent());
      });
    }
    return watchStored((key) => {
      if (key === RENAMED_KEY) setRenamed((shown) => [...shown, ...lastRenamed()]);
      if (landing.current) return;
      if (SYNCED_KEYS.includes(key)) schedule();
      /* Another tab synced, or signed this browser out. */
      if (key === LAST_KEY) { setLastSync(storedLast()); setWaiting(unsent()); }
      if (key === OPT_KEY && !readStored<boolean>(OPT_KEY, false)) leave();
    });
  }, [phase, schedule, leave]);

  /* ---- Coming back to the tab means a pull ---- */

  useEffect(() => {
    if (phase === 'off' || phase === 'out') return;
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ranAt.current < REFRESH_MS) return;
      void run(false);
    };
    document.addEventListener('visibilitychange', look);
    window.addEventListener('online', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('online', look);
    };
  }, [phase, run]);

  /* ---- Picking up where the last visit left off ---- */

  /* Google's script is loaded now so that the click which renews the token
     can open Google's window at once; a browser blocks one that comes late. */
  useEffect(() => {
    if (available && readStored<boolean>(OPT_KEY, false)) preload();
  }, [available]);

  const connect = useCallback(() => {
    void (async () => {
      setPhase('working');
      setError(null);
      /* Held for the length of the popup. Google will only entertain one
         request at a time, and an edit made while the window is open would
         otherwise schedule a push that arrives to find sign-in half done and
         reports it as a failure. */
      busy.current = true;
      const gen = generation.current;
      try {
        const who = await openDrive();
        if (gen !== generation.current) return;
        setAccount(who);
        writeStored(ACCOUNT_KEY, who);
        writeStored(OPT_KEY, true);
      } catch (caught) {
        again.current = false;
        if (gen !== generation.current) return;
        setError(reason(caught));
        setPhase('out');
        return;
      } finally {
        busy.current = false;
      }
      await runRef.current(true);
    })();
  }, []);

  const disconnect = useCallback(() => {
    writeStored(OPT_KEY, false);
    writeStored(ACCOUNT_KEY, null);
    writeStored(LAST_KEY, null);
    /* What this account holds says nothing about what the next one does. */
    writeStored(SENT_KEY, null);
    leave();
  }, [leave]);

  const syncNow = useCallback(() => { void run(true); }, [run]);

  return {
    available, phase, account, lastSync, waiting, renamed, error, connect, disconnect, syncNow,
  };
}
