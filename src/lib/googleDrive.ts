/* The far end of sync: one JSON file in your own Google Drive.

   No server of ours, and no database. Drive gives every application a hidden
   folder of its own — appDataFolder — which only that application can see and
   which does not appear anywhere in the Drive a person browses. A single file
   lives in it. Signing in on a second device reads that file and folds it
   into what is already there.

   That choice is worth stating, because the alternative was a database. A
   database would mean an account system, somewhere to run it, a row per
   person and a copy of everybody's monsters sitting on a disk we are
   responsible for. This way the data stays the user's: it is in their Drive,
   under their quota, and they can delete it from the Manage apps page of
   their Drive settings. The cost is that it is per-application rather than
   shareable, which for a shelf of private homebrew is not a cost.

   Tokens are kept in memory only, never in storage. An access token in
   localStorage is a bearer credential sitting where any script on the page
   can read it; losing one on a refresh is cheap by comparison. */

import {
  digest, emptySnapshot, giveIds, idsByName, localSnapshot, merge, reviveSnapshot, toFile,
} from './sync.ts';
import type { Snapshot } from './sync.ts';
import { readStored } from '../hooks/usePersistentState.ts';

/* ---------------- Google Identity Services, minimally typed ---------------- */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenRequest {
  prompt?: string;
  /** Whose access it is, which saves them picking the account again. */
  login_hint?: string;
}

interface TokenClient {
  requestAccessToken: (overrides?: TokenRequest) => void;
}

interface Identity {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }) => TokenClient;
    };
  };
}

declare global {
  interface Window { google?: Identity }
}

/* ---------------- Settings ---------------- */

/** Only the one scope. It cannot see, or ask for, anything else in a Drive. */
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const FILENAME = 'cr-calc-sync.json';
const GSI = 'https://accounts.google.com/gsi/client';

/**
 * The OAuth client ID, which is public by design — it identifies the app, it
 * does not authorise anything. Baked in at build time from the environment.
 */
function clientId(): string {
  /* Outside a Vite build, in the tests, there is no `env`. */
  const baked: unknown = import.meta.env?.VITE_GOOGLE_CLIENT_ID;
  return typeof baked === 'string' ? baked.trim() : '';
}

/** False when nobody has configured a client ID, which hides the button. */
export const configured = (): boolean => clientId() !== '';

export interface Account {
  email: string;
  name: string;
}

/** Who connected, so a reload can show the account before Google is asked anything. */
export const ACCOUNT_KEY = 'cr-calc-google-account';

export function storedAccount(): Account {
  const kept = readStored<Partial<Account> | null>(ACCOUNT_KEY, null);
  return {
    email: typeof kept?.email === 'string' ? kept.email : '',
    name: typeof kept?.name === 'string' ? kept.name : '',
  };
}

/* ---------------- Loading the script ---------------- */

let loading: Promise<Identity> | null = null;

function loadIdentity(): Promise<Identity> {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google);
  /* Once. Two sign-in clicks in a row must not inject two script tags. */
  loading ??= new Promise<Identity>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = GSI;
    tag.async = true;
    tag.defer = true;
    tag.onload = () => {
      const api = window.google;
      if (api?.accounts?.oauth2) resolve(api);
      else reject(new Error('Google sign-in loaded but looks unfamiliar.'));
    };
    tag.onerror = () => {
      loading = null;
      reject(new Error('Could not reach Google sign-in.'));
    };
    document.head.appendChild(tag);
  });
  return loading;
}

/* ---------------- The token ---------------- */

interface Held {
  value: string;
  /** Milliseconds, already pulled back from the real expiry. */
  until: number;
}

let held: Held | null = null;
let client: TokenClient | null = null;
let pending: { ok: (token: string) => void; no: (error: Error) => void } | null = null;

/** Lets the caller know whether a token is in hand without asking Google. */
export const signedIn = (): boolean => held !== null && held.until > Date.now();

function settle(response: TokenResponse): void {
  const waiting = pending;
  pending = null;
  if (!waiting) return;
  if (response.access_token) {
    /* A minute off the clock, so a request started just under the wire does
       not arrive just over it. */
    const life = (response.expires_in ?? 3600) * 1000;
    held = { value: response.access_token, until: Date.now() + Math.max(0, life - 60_000) };
    waiting.ok(response.access_token);
    return;
  }
  waiting.no(new Error(response.error_description || 'Google did not give this page access.'));
}

async function tokenClient(): Promise<TokenClient> {
  const api = await loadIdentity();
  client ??= api.accounts.oauth2.initTokenClient({
    client_id: clientId(),
    scope: SCOPE,
    callback: settle,
    error_callback: (error) => {
      settle({
        error: error.type ?? 'unknown',
        error_description: error.type === 'popup_closed'
          ? 'Sign-in was closed before it finished.'
          : error.type === 'popup_failed_to_open'
            ? 'The sign-in window was blocked. Allow pop-ups for this site.'
            : error.message,
      });
    },
  });
  return client;
}

/** Thrown instead of asking Google for a token when no click is behind the request. */
export class NeedsClick extends Error {}

/** Opens Google's window, so only ever from a click. */
async function ask(overrides: TokenRequest): Promise<string> {
  const c = await tokenClient();
  if (pending) throw new Error('Already waiting on Google sign-in.');
  return new Promise<string>((ok, no) => {
    pending = { ok, no };
    try {
      c.requestAccessToken(overrides);
    } catch (error) {
      pending = null;
      no(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/**
 * A usable token.
 *
 * `interactive` means a click is behind the request. Google's token client
 * always opens a window, and a browser blocks any window that does not come
 * from a click, so without one an expired or missing token waits for the next
 * press rather than being asked for. With one, an existing grant only flashes
 * the window and closes it.
 */
async function token(interactive: boolean): Promise<string> {
  if (held && held.until > Date.now()) return held.value;
  if (!interactive) throw new NeedsClick('Waiting for a click to reach Google.');
  return ask({ prompt: '', login_hint: storedAccount().email || undefined });
}

/* ---------------- Talking to Drive ---------------- */

/** One request, retried once on a rejected token. */
async function call(path: string, init: RequestInit = {}, interactive = false): Promise<Response> {
  let bearer = await token(interactive);
  const send = () => fetch(path, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${bearer}` },
  }).catch(() => { throw new Error('Could not reach Google Drive. Check the connection and try again.'); });

  let response = await send();
  if (response.status === 401) {
    /* The token we were holding has been revoked or has aged out early. Drop
       it and ask once more; a second refusal is a real one. */
    held = null;
    bearer = await token(interactive);
    response = await send();
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    const why = body?.error?.message;
    throw new Error(why ? `Google Drive says: ${why}` : `Google Drive answered with error ${response.status}.`);
  }
  return response;
}

/** An answer in full. One that breaks off is an error: read as empty, it would be written over. */
const read = <T>(response: Response): Promise<T> => response.json().catch(() => {
  throw new Error('The connection to Google Drive broke off halfway. Try again.');
}) as Promise<T>;

const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

/** The id of our one file, or null if there is none. Asked every time, since it can be deleted from Drive. */
async function find(interactive: boolean): Promise<string | null> {
  const query = encodeURIComponent(`name = '${FILENAME}' and trashed = false`);
  const response = await call(
    `${DRIVE}/files?spaces=appDataFolder&q=${query}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`,
    {}, interactive,
  );
  const { files } = await read<{ files?: { id?: string }[] }>(response);
  return files?.[0]?.id ?? null;
}

/**
 * Who is signed in.
 *
 * Asked of Drive rather than of an identity scope, so sync does not have to
 * request the right to read a profile just to put an address in a menu. A
 * failure here is cosmetic and swallowed.
 */
export async function whoAmI(): Promise<Account> {
  try {
    const response = await call(`${DRIVE}/about?fields=user(emailAddress,displayName)`);
    const body = await response.json() as { user?: { emailAddress?: string; displayName?: string } };
    return { email: body.user?.emailAddress ?? '', name: body.user?.displayName ?? '' };
  } catch {
    return { email: '', name: '' };
  }
}

/** Ask for access. Pops Google's window. */
export async function connect(): Promise<Account> {
  await ask({});
  return whoAmI();
}

/** Loads Google's script ahead of time, so a later click can open its window at once. */
export function preload(): void {
  tokenClient().catch(() => { /* the click that needs it will report the failure */ });
}

/**
 * Lets go of the token, which is nowhere but here. The permission behind it
 * stays with Google, because taking that back would sign out every device.
 */
export function disconnect(): void {
  held = null;
  settle({ error_description: 'Signed out.' });
}

const pull = async (file: string): Promise<Snapshot> =>
  reviveSnapshot(await read<unknown>(await call(`${DRIVE}/files/${file}?alt=media`)), idsByName());

/** Writes the file, making it if there is none. */
async function push(file: string | null, snap: Snapshot): Promise<void> {
  const body = JSON.stringify(toFile(snap));

  if (file) {
    await call(`${UPLOAD}/files/${file}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    return;
  }

  /* First write. Metadata and contents go up together, which also places the
     file in the hidden folder — `parents` cannot be set by a later patch. */
  const boundary = 'crcalc-sync-boundary';
  const metadata = JSON.stringify({ name: FILENAME, parents: ['appDataFolder'] });
  const multipart = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    body,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
}

/**
 * One round trip: read, merge, write back if the merge changed anything.
 *
 * Pull before every push rather than only on connect. Two devices left open
 * both push, and a push that has not looked first is how one of them loses an
 * afternoon.
 *
 * Only the first request may open Google's window. The token it leaves behind
 * is gone by the next one only if somebody signed out in between.
 */
export async function exchange(interactive = false): Promise<Snapshot> {
  const file = await find(interactive);
  giveIds();
  const theirs = file ? await pull(file) : emptySnapshot();
  const merged = merge(localSnapshot(), theirs);
  if (digest(merged) !== digest(theirs)) await push(file, merged);
  return merged;
}
