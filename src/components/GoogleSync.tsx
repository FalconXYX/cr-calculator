/* The sync button: a Google mark in the title bar, and the panel behind it.

   Deliberately quiet. Most people who open a challenge rating calculator want
   to rate a challenge, not to think about accounts, and the thing works
   perfectly well without ever being pressed. So it is one small button
   beside the theme switch, and it does not appear at all unless a client ID
   has been configured.

   The panel is portalled to the body rather than positioned inside the title
   bar. The panel it would otherwise sit in is `overflow: clip`, which clips
   absolutely positioned children just as happily as it clips anything else —
   the dropdown would be sliced off at the first row of the calculator. */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton } from '@primer/react';
import type { GoogleSync as Sync } from '../hooks/useGoogleSync.ts';
import { preload } from '../lib/googleDrive.ts';
import { placeNear } from './Popover.tsx';

/** Google's mark, which their branding terms ask to be used unaltered. */
function GoogleMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.4673-.806 5.9564-2.1818l-2.9087-2.2581c-.8059.54-1.8368.859-3.0477.859-2.344 0-4.3282-1.5831-5.036-3.7104H.9574v2.3318C2.4382 16.0455 5.4818 18 9 18z" />
      <path fill="#FBBC05" d="M3.9641 10.71c-.18-.54-.2822-1.1168-.2822-1.71s.1023-1.17.2822-1.71V4.9582H.9573C.3477 6.1731 0 7.5477 0 9s.3477 2.8268.9573 4.0418L3.9641 10.71z" />
      <path fill="#EA4335" d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 1.9545.9573 4.9582L3.9641 7.29C4.6718 5.1627 6.656 3.5795 9 3.5795z" />
    </svg>
  );
}

const SyncIcon = () => <GoogleMark size={16} />;

/** "just now", or how long ago in the largest unit that is still honest. */
function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

const UNSENT = 'Changes not sent yet. Press Sync now.';

export function GoogleSyncButton({ sync }: { sync: Sync }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);

  /* Re-rendered on a timer only while open, so "3 minutes ago" is not stale
     the moment somebody reads it, and nothing ticks when nobody is looking. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(id);
  }, [open, sync.lastSync]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = button.current;
      const box = panel.current;
      if (anchor && box) placeNear(box, anchor.getBoundingClientRect(), 'end');
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, sync.phase, sync.error, sync.account, sync.waiting, sync.renamed]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  /* The panel hangs off the end of the page, a long way from the button for a
     keyboard, so it takes the focus. When it opens, and again when whatever
     had the focus is gone, as the sign-in button is once it has worked. */
  useEffect(() => {
    const at = document.activeElement;
    if (open && (at === button.current || at === document.body)) panel.current?.focus();
  }, [open, sync.phase]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onClick = (e: MouseEvent) => {
      /* Where the click landed, not where its target is now: the sign-in
         button has already left the panel by the time this runs. */
      const path = e.composedPath();
      if ([panel.current, button.current].some((el) => el && path.includes(el))) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [open]);

  /* So the press that signs in can open Google's window at once: a browser blocks one that comes late. */
  useEffect(() => { if (open) preload(); }, [open]);

  if (!sync.available) return null;

  const working = sync.phase === 'working';
  const on = sync.phase === 'ready';
  const waiting = on && sync.waiting;
  const state = sync.error ? 'bad' : working || waiting ? 'busy' : on ? 'good' : 'idle';
  const label = sync.error ? sync.error
    : waiting ? UNSENT
      : on ? `Synced to Google${sync.account?.email ? ` as ${sync.account.email}` : ''}`
        : working ? 'Syncing with Google…' : 'Sync with your Google account';

  return (
    <>
      <IconButton
        ref={button}
        size="small"
        icon={SyncIcon}
        unsafeDisableTooltip
        className={`gsync gsync-${state}${open ? ' open' : ''}`}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      />

      {open && createPortal(
        <div className="app gsync-panel" ref={panel} role="dialog" aria-label="Google sync" tabIndex={-1}>
          {on || working ? (
            <>
              <div className="gsync-head">
                <GoogleMark size={15} />
                <div className="gsync-who">
                  <b>{sync.account?.name || sync.account?.email || 'Signed in'}</b>
                  {sync.account?.email && sync.account.name
                    ? <span>{sync.account.email}</span>
                    : null}
                </div>
              </div>
              <p className="gsync-note">
                Saved calculations and saved monsters are kept in a private
                folder in your Drive, so they follow you to any browser you
                sign in from. Nothing else in your Drive is visible to this
                page.
              </p>
              {sync.renamed.length > 0 && (
                <p className="gsync-note">
                  Two of your saves had the same name, so both were kept. The newer is now called{' '}
                  <b>{new Intl.ListFormat('en-GB').format(sync.renamed.map((r) => r.to))}</b>.
                </p>
              )}
              <div className="gsync-state">
                {working ? 'Syncing…'
                  : waiting ? UNSENT
                    : sync.lastSync ? `Last synced ${ago(sync.lastSync, now)}` : 'Not synced yet'}
              </div>
              {sync.error && <div className="gsync-error" role="status">{sync.error}</div>}
              <div className="gsync-actions">
                <Button size="small" className="ui-btn-key" disabled={working} onClick={sync.syncNow}>
                  Sync now
                </Button>
                <Button size="small" className="ui-btn" onClick={() => { sync.disconnect(); close(); }}>
                  Sign out
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="gsync-title">Sync across devices</div>
              <p className="gsync-note">
                Your saved calculations and saved monsters live in this browser
                only. Sign in to keep a copy in your own Google Drive, in a
                private folder only this page can see, and they will be here on
                your other devices too.
              </p>
              {sync.error && <div className="gsync-error" role="status">{sync.error}</div>}
              <Button block leadingVisual={SyncIcon} onClick={sync.connect}>
                Sign in with Google
              </Button>
              <p className="gsync-fine">
                Nothing you save is sent anywhere until you do. There is no
                account here and no server of ours in the middle. To delete the
                copy, open Manage apps in your Google Drive settings, find this
                app and choose Delete hidden app data.
              </p>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
