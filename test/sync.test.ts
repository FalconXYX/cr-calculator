/* Folding two copies of the shelves into one. Run with `npm test`.

   This is the part of sync worth testing: the network is somebody else's
   code, but deciding which of two edits to keep is ours, and getting it wrong
   silently deletes somebody's work. There is no browser here, so localStorage
   is stood up as a plain object, the same as the library's own test. */

import { done, is, memoryStorage } from './helpers.ts';
import { defaultStatBlock } from '../src/lib/statblock.ts';
import { DEFAULTS } from '../src/lib/calcState.ts';
import type { CalcState } from '../src/lib/types.ts';

const store = memoryStorage();
/* A clock that moves on at every look, so that no two saves share a moment. */
let now = Date.now();
Date.now = () => ++now;

const {
  digest, emptySnapshot, giveIds, idsByName, land, LAST_KEY, lastRenamed, localSnapshot, merge,
  dropProfile, lastSync, putProfile, reviveSnapshot, savedProfiles, syncOnce, toFile, unsent,
} = await import('../src/lib/sync.ts');
const { writeStored } = await import('../src/hooks/usePersistentState.ts');
const { forgetMonster, saveMonster, savedMonsters } = await import('../src/lib/library.ts');
const { gravestones, noTimes } = await import('../src/lib/records.ts');

type Snapshot = ReturnType<typeof emptySnapshot>;

const DAY = 24 * 60 * 60 * 1000;
const T = 1_700_000_000_000;

const state = (hp: number): CalcState => ({ ...DEFAULTS, hp });
const profile = (id: string, name: string, savedAt: number, hp = 10) => ({ id, name, savedAt, state: state(hp) });
const monster = (id: string, name: string, savedAt: number, hp = 10) => {
  const block = defaultStatBlock();
  block.name = name;
  block.hpValue = hp;
  return { id, name, savedAt, block };
};

const snap = (over: Partial<Snapshot> = {}): Snapshot => ({ ...emptySnapshot(), ...over });
const gone = (id: string, at: number) => ({ ...noTimes(), monsters: { [id]: at } });
/** Every record on a snapshot, as words. */
const names = (s: Snapshot): string =>
  [...s.profiles.map((p) => `${p.name} ${p.state.hp}`), ...s.monsters.map((m) => `${m.name} ${m.block.hpValue}`)]
    .sort().join(', ');

console.log('--- one id, one record ---');
{
  const old = snap({ monsters: [monster('#1', 'Wolf', T, 75)] });
  const edited = snap({ monsters: [monster('#1', 'Dire Wolf', T + 10, 99)] });
  is('the later save wins', names(merge(old, edited, T)), 'Dire Wolf 99');
  is('whichever way round', names(merge(edited, old, T)), 'Dire Wolf 99');
  is('an empty side takes the other', names(merge(emptySnapshot(), old, T)), 'Wolf 75');

  const tied = snap({ monsters: [monster('#1', 'Wolf', T, 20)] });
  is('two saves of one moment are settled alike on both devices',
    digest(merge(old, tied, T)) === digest(merge(tied, old, T)), true);
}

console.log('\n--- a deletion is not an absence ---');
{
  const theirs = snap({ monsters: [monster('#1', 'Wolf', T)] });
  const deleted = snap({ forgotten: gone('#1', T + 500) });
  is('a deletion laid after the save removes it', merge(deleted, theirs, T + 1000).monsters.length, 0);
  is('and is carried on', merge(deleted, theirs, T + 1000).forgotten.monsters['#1'], T + 500);
  is('a save after the deletion stands',
    merge(deleted, snap({ monsters: [monster('#1', 'Wolf', T + 900)] }), T + 1000).monsters.length, 1);
  const swept = merge(snap({ forgotten: gone('#1', T) }), theirs, T + 200 * DAY);
  is('a gravestone is swept after half a year', Object.keys(swept.forgotten.monsters).length, 0);
}

console.log('\n--- two records of one name ---');
{
  const first = snap({ monsters: [monster('#1', 'Goblin', T + 50, 21)] });
  const second = snap({ monsters: [monster('#2', 'goblin', T, 60)] });
  const out = merge(first, second, T);
  is('both stay, and the one made later is renamed', names(out), 'Goblin 21, goblin (2) 60');
  const renamed = out.monsters.find((m) => m.id === '#2')!;
  is('a moment later', renamed.savedAt, T + 1);
  is('its block too', renamed.block.name, 'goblin (2)');
  is('the same from either side', digest(merge(second, first, T)) === digest(out), true);

  const taken = snap({ monsters: [...first.monsters, monster('#0', 'Goblin (2)', T, 5)] });
  is('a new name is never one already taken', names(merge(taken, second, T)),
    'Goblin (2) 5, Goblin 21, goblin (3) 60');

  const calc = merge(snap({ profiles: [profile('#1', 'A', T, 1)] }), snap({ profiles: [profile('#2', 'A', T, 2)] }), T);
  is('calculations alike', names(calc), 'A (2) 2, A 1');
  is('two that hold the same are one', merge(
    snap({ profiles: [profile('A', 'A', T, 1)] }), snap({ profiles: [profile('#2', 'A', T + 5, 1)] }), T,
  ).profiles.map((p) => p.id).join(), '#2');
}

console.log('\n--- twins ---');
{
  const twins = merge(snap({ monsters: [monster('#1', 'Goblin', T)] }), snap({ monsters: [monster('#2', 'Goblin', T + 5)] }), T + 9);
  is('the one dropped is laid to rest', `${twins.monsters.length} ${twins.forgotten.monsters['#2']}`, `1 ${T + 5}`);
  const forgot = snap({ forgotten: { ...twins.forgotten, monsters: { ...twins.forgotten.monsters, '#1': T + 200 } } });
  is('so the device still holding it does not bring it back',
    merge(forgot, snap({ monsters: [monster('#2', 'Goblin', T + 5)] }), T + 300).monsters.length, 0);
  is('unless it has saved it since',
    merge(forgot, snap({ monsters: [monster('#2', 'Goblin', T + 100, 3)] }), T + 300).monsters.length, 1);
}

console.log('\n--- the file ---');
{
  const mine = snap({
    profiles: [profile('#1', 'Gorgon', T, 114)],
    monsters: [monster('#2', 'Winter Wolf', T, 75)],
    forgotten: gone('#3', T),
  });
  const file = JSON.parse(JSON.stringify(toFile(mine)));
  is('a snapshot survives the trip', digest(reviveSnapshot(file)) === digest(mine), true);
  is('with calculations under their names, for the version before ids', file.profiles.Gorgon.state.hp, 114);
  is('junk off the wire reads as empty',
    digest(reviveSnapshot({ profiles: 'no', monsters: 7, forgotten: null })) === digest(emptySnapshot()), true);
  is('a record with no id gets its name',
    reviveSnapshot({ monsters: [{ name: 'Winter Wolf', savedAt: T }] }).monsters[0]?.id, 'winter wolf');
}

/* ---------------- Devices and a file between them ---------------- */

const disks = new Map<string, Map<string, string>>();
let drive: string | null = null;
let device = '';
/** What a browser holds. */
const use = (name: string) => {
  if (device) disks.set(device, new Map(store));
  device = name;
  store.clear();
  for (const [key, value] of disks.get(name) ?? []) store.set(key, value);
};
/** An exchange, as `googleDrive.ts` makes one, up to the upload. */
const upload = () => {
  giveIds();
  const merged = merge(localSnapshot(), drive ? reviveSnapshot(JSON.parse(drive), idsByName()) : emptySnapshot());
  drive = JSON.stringify(toFile(merged));
  return merged;
};
const sync = () => {
  land(upload());
  writeStored(LAST_KEY, Date.now());
  return names(localSnapshot());
};
const fresh = () => { disks.clear(); store.clear(); device = ''; drive = null; };
const hp = (name: string, value: number) => saveMonster(monster('', name, 0, value).block);
const idOf = (name: string) => savedMonsters().find((m) => m.name === name)!.id;
/** A file as the version before ids leaves it. */
const stripIds = () => {
  const file = JSON.parse(drive!);
  for (const row of [...file.monsters, ...Object.values<{ id?: string }>(file.profiles)]) delete (row as { id?: string }).id;
  drive = JSON.stringify(file);
};

console.log('\n--- two syncs at once ---');
{
  fresh();
  use('laptop'); hp('Monster 1', 45);
  const first = upload();
  /* The phone read the file before the laptop's upload, so that one replaces it. */
  const read = drive; drive = null;
  use('phone'); hp('Monster 1', 300); sync();
  drive = read ?? drive;
  use('laptop'); drive = JSON.stringify(toFile(first)); land(first);
  is('the upload that landed last did not take the other record', sync(), 'Monster 1 45');
  use('phone'); sync();
  use('laptop');
  is('which comes back with the next sync', sync(), 'Monster 1 (2) 300, Monster 1 45');
  is('and is named', lastRenamed().length === 0 && savedMonsters().length === 2, true);
}

console.log('\n--- renaming, deleting, saving again ---');
{
  fresh();
  use('laptop'); hp('Goblin', 21); putProfile('Calc', state(1)); sync();
  use('phone'); hp('Goblin', 60); sync();
  is('what was renamed is said', lastRenamed().map((r) => `${r.from} → ${r.to}`).join(), 'Goblin → Goblin (2)');
  forgetMonster(idOf('Goblin (2)')); forgetMonster(idOf('Goblin')); hp('Goblin', 7); dropProfile(savedProfiles()[0]!.id); sync();
  use('laptop');
  is('a record saved where one was deleted is not a second', sync(), 'Goblin 7');
}

console.log('\n--- an edit or deletion during the upload ---');
{
  fresh();
  use('laptop'); hp('Winter Wolf', 75);
  const sent = upload();
  hp('Empty Swarm', 22); forgetMonster(idOf('Winter Wolf'));
  is('the remote is known to be behind', land(sent), true);
  is('both are kept', names(localSnapshot()), 'Empty Swarm 22');
  is('and are not yet sent', unsent(), true);
}

console.log('\n--- what has not been sent ---');
{
  fresh();
  use('laptop');
  is('never synced counts as waiting', unsent(), true);
  putProfile('Gorgon', state(1)); sync();
  is('nothing, after a sync', unsent(), false);
  putProfile('Gorgon', state(2));
  is('an edit', unsent(), true);
  sync();
  dropProfile(savedProfiles()[0]!.id);
  is('a deletion', unsent(), true);
}

console.log('\n--- a lost answer ---');
{
  fresh();
  use('laptop'); hp('Old', 1); sync(); putProfile('Monster 2', state(45)); upload();
  putProfile('Monster 2', state(46));
  is('is not taken for a second device', sync(), 'Monster 2 46, Old 1');
}

console.log('\n--- a version from before there were ids ---');
{
  fresh();
  use('laptop'); hp('Goblin', 1); sync();
  for (const value of [2, 3, 4]) {
    stripIds();
    drive = drive!.replace(/"hpValue":\d+/, `"hpValue":${value}`).replace(/"savedAt":\d+/, `"savedAt":${Date.now() + value}`);
    sync();
  }
  is('its edits land on the record, not beside it', names(localSnapshot()), 'Goblin 4');

  fresh();
  use('phone'); hp('Goblin', 9);
  drive = JSON.stringify({ monsters: [{ name: 'Goblin', savedAt: T, block: monster('', 'Goblin', 0, 5).block }] });
  is('but never on one that Drive has not had', sync(), 'Goblin (2) 9, Goblin 5');
}

console.log('\n--- records from before there were ids ---');
{
  const block = monster('', 'Wolf', 0).block;
  const before = (lastSync: number | null) => {
    fresh();
    writeStored(LAST_KEY, lastSync);
    store.set('cr-calc-monster-library', JSON.stringify([
      { name: 'Wolf', savedAt: T, block }, { name: 'Bear', savedAt: T + 100, block },
    ]));
    store.set('cr-calc-forgotten', JSON.stringify({ profiles: {}, monsters: { lynx: Date.now() } }));
    giveIds();
    return savedMonsters().map((m) => (m.id.startsWith('#') ? 'fresh' : m.id)).join();
  };
  is('saved up to the last sync, the name; later, one of its own', before(T + 50), 'fresh,wolf');
  is('a later deletion is put back to the last sync', gravestones().monsters.lynx, T + 50);
  is('never synced, all their own', before(null), 'fresh,fresh');
}

console.log('\n--- a clock that runs slow ---');
{
  fresh();
  const ahead = Date.now() + 5 * 60_000;
  store.set('cr-calc-monster-library', JSON.stringify([monster('', 'Wolf', ahead, 75)]));
  store.set('cr-calc-profiles', JSON.stringify({ Calc: state(1) }));
  store.set('cr-calc-profile-times', JSON.stringify({ Calc: ahead }));
  giveIds();
  const theirs = localSnapshot();
  hp('Wolf', 200); putProfile('Calc', state(2));
  is('an edit outlives the copy it replaced', names(merge(localSnapshot(), theirs)), 'Calc 2, Wolf 200');
  forgetMonster(idOf('Wolf')); dropProfile(savedProfiles()[0]!.id);
  is('and so does a deletion', names(merge(localSnapshot(), theirs)), '');
}

console.log('\n--- a browser with no room left ---');
{
  fresh();
  putProfile('Gorgon', state(114));
  const before = digest(localSnapshot());
  const merged = { ...localSnapshot(), monsters: [monster('#9', 'Drake', T)] };
  const { setItem } = localStorage;
  localStorage.setItem = (key, value) => {
    if (key === 'cr-calc-profile-times') throw new Error('QuotaExceededError');
    setItem(key, value);
  };
  is('a save it refused says so', putProfile('Gorgon', state(200)), false);
  let failed = false;
  try { land(merged); } catch { failed = true; }
  localStorage.setItem = setItem;
  is('a sync it refused does not count', failed, true);
  is('and neither changes anything', digest(localSnapshot()) === before && store.get('cr-calc-sent') === undefined, true);
}

console.log('\n--- talking to Drive ---');
{
  /* Google's window is blocked unless a click opens it, so a sync started by
     a timer or a page load must wait rather than ask. Google and the network
     are both stood in for here, and neither is ever reached. */
  let asked = 0;
  const hints: unknown[] = [];
  (globalThis as { window?: unknown }).window = { google: { accounts: { oauth2: {
    initTokenClient: ({ callback }: { callback: (r: unknown) => void }) => ({
      requestAccessToken: (o: { login_hint?: string }) => {
        asked++;
        hints.push(o.login_hint);
        callback({ access_token: 'token', expires_in: 3600 });
      },
    }),
  } } } };
  const uploads: string[] = [];
  let download = () => Response.json(toFile(snap({ monsters: [monster('#d', 'Glass Drake', T, 180)] })));
  let upload = () => Response.json({ id: 'file' });
  let requests = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    requests++;
    if (init.method) { uploads.push(String(init.body)); return upload(); }
    if (url.includes('/about')) return Response.json({ user: { emailAddress: 'dm@example.com' } });
    return url.includes('alt=media') ? download() : Response.json({ files: [{ id: 'file' }] });
  }) as typeof fetch;

  const { ACCOUNT_KEY, connect, disconnect, exchange, NeedsClick } = await import('../src/lib/googleDrive.ts');
  const outcome = (interactive = false) =>
    exchange(interactive).then(() => 'synced', (e: Error) => (e instanceof NeedsClick ? 'waits' : e.message));
  is('a sync with no token and no click waits for one', await outcome(), 'waits');
  is('without opening Google\'s window', asked, 0);
  is('or reaching Drive', requests, 0);

  store.clear();
  hp('New Goblin', 7);
  writeStored(ACCOUNT_KEY, await connect());
  const whole = download;
  download = () => new Response(new ReadableStream({
    start(body) {
      body.enqueue(new TextEncoder().encode('{"version":1,"monst'));
      body.error(new TypeError('terminated'));
    },
  }));
  is('a download that breaks off says so', await outcome(), 'The connection to Google Drive broke off halfway. Try again.');
  is('and nothing is uploaded over the file', uploads.length, 0);
  download = whole;
  await outcome();
  is('the next one sends both monsters',
    reviveSnapshot(JSON.parse(uploads[0]!)).monsters.map((m) => m.name).sort().join(), 'Glass Drake,New Goblin');

  upload = () => Response.json({ error: { message: 'The storage quota has been exceeded.' } }, { status: 403 });
  is('a full Drive is an error, in Google\'s words', await outcome(), 'Google Drive says: The storage quota has been exceeded.');
  disconnect();
  is('signed out, it waits for a click again', await outcome(), 'waits');
  await outcome(true);
  is('and renewing names the account it was', hints.at(-1), 'dm@example.com');
}

console.log('\n--- one sync, from the upload to the shelves ---');
{
  const landing = { current: false };
  const swap = (during: () => void) => async () => {
    const sent = localSnapshot();
    during();
    return { ...sent, monsters: [...sent.monsters, monster('#far', 'From Far Away', T)] };
  };
  const has = (name: string): boolean => savedMonsters().some((m) => m.name === name);
  writeStored(LAST_KEY, T);
  is('signed out during the upload', await syncOnce(swap(() => {}), () => true, landing), 'stale');
  is('- nothing lands and it does not count as a sync', `${has('From Far Away')} ${lastSync()}`, `false ${T}`);

  is('an edit during the upload asks for another',
    await syncOnce(swap(() => hp('Edited Meanwhile', 5)), () => false, landing), 'again');
  is('- and is kept beside what came back', has('Edited Meanwhile') && has('From Far Away'), true);
  is('the next one has nothing left to send', await syncOnce(async () => localSnapshot(), () => false, landing), 'done');

  const before = lastSync();
  const write = store.set;
  store.set = () => { throw new Error('full'); };
  const failed = await syncOnce(swap(() => {}), () => false, landing).then(() => 'landed', () => 'failed');
  store.set = write;
  is('a full browser is an error, not a sync', `${failed} ${lastSync() === before} ${landing.current}`, 'failed true false');
}

done();
