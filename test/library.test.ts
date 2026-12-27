/* The shelf of saved monsters. Run with `npm test`.

   There is no browser here, so localStorage is stood up as a plain object.
   That is the whole dependency: the library reads and writes through the same
   two guarded helpers the rest of the app uses. */

import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { done, is, memoryStorage } from './helpers.ts';
import { defaultStatBlock } from '../src/lib/statblock.ts';

const store = memoryStorage();
/* A clock that moves on at every look, so that no two saves share a moment. */
let now = Date.now();
Date.now = () => ++now;

const { forgetMonster, saveMonster, savedMonsters } = await import('../src/lib/library.ts');
const { openRecords, renamedSince } = await import('../src/lib/records.ts');
const { keeper, usePersistentState, watchStored } = await import('../src/hooks/usePersistentState.ts');

const named = (name: string, hp = 10) => {
  const b = defaultStatBlock();
  b.name = name;
  b.hpValue = hp;
  return b;
};

console.log('--- keeping a monster ---');
is('the shelf starts empty', savedMonsters().length, 0);
saveMonster(named('Winter Wolf', 75));
is('one goes on', savedMonsters().length, 1);
is('under its own name', savedMonsters()[0]?.name, 'Winter Wolf');
is('and comes back whole', savedMonsters()[0]?.block.hpValue, 75);

saveMonster(named('Fire Wolf', 80));
is('a second sits beside it', savedMonsters().length, 2);
is('newest first', savedMonsters()[0]?.name, 'Fire Wolf');

console.log('\n--- a name is a name ---');
const { id } = savedMonsters().find((m) => m.name === 'Winter Wolf')!;
saveMonster(named('Winter Wolf', 99));
is('and keeping its id', savedMonsters().find((m) => m.name === 'Winter Wolf')?.id, id);
is('saving over one replaces it rather than doubling it', savedMonsters().length, 2);
is('with the newer block', savedMonsters().find((m) => m.name === 'Winter Wolf')?.block.hpValue, 99);
saveMonster(named('winter WOLF', 120));
is('and case does not make a second shelf space', savedMonsters().length, 2);
is('- the name saved is the one typed',
  savedMonsters().some((m) => m.name === 'winter WOLF'), true);

console.log('\n--- an unnamed creature still has to go somewhere ---');
saveMonster(named(''));
is('a blank name becomes Monster', savedMonsters().some((m) => m.name === 'Monster'), true);
saveMonster(named('   '));
is('and so does a name of spaces', savedMonsters().filter((m) => m.name === 'Monster').length, 1);

console.log('\n--- forgetting ---');
const idOf = (name: string): string => savedMonsters().find((m) => m.name === name)!.id;
forgetMonster(idOf('Fire Wolf'));
is('one comes off', savedMonsters().some((m) => m.name === 'Fire Wolf'), false);
is('leaving the rest', savedMonsters().length, 2);
forgetMonster('#nothing');
is('forgetting what was never there changes nothing', savedMonsters().length, 2);

console.log('\n--- what storage hands back cannot be trusted ---');
store.set('cr-calc-monster-library', '{"not":"an array"}');
is('an object where a list belongs reads as empty', savedMonsters().length, 0);
store.set('cr-calc-monster-library', 'not json at all');
is('and so does nonsense', savedMonsters().length, 0);
store.set('cr-calc-monster-library', JSON.stringify([
  { name: 'Half A Monster' }, { savedAt: 1, block: {} }, null, 'x',
]));
const salvaged = savedMonsters();
is('a row with a name is salvaged, the rest dropped', salvaged.length, 1);
is('and the missing block is filled in from the defaults',
  salvaged[0]?.block.acValue, defaultStatBlock().acValue);

console.log('\n--- a browser that will not store it ---');
{
  store.clear();
  is('a save that landed says so', saveMonster(named('Winter Wolf')), true);
  const { setItem } = localStorage;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  is('and one that did not says that', saveMonster(named('Ash Hound')), false);
  localStorage.setItem = setItem;
  is('leaving the shelf as it was', savedMonsters().map((m) => m.name).join(), 'Winter Wolf');
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  is('a refused Forget says so', forgetMonster(savedMonsters()[0]!.id), false);
  localStorage.setItem = setItem;
  is('and forgets nothing', savedMonsters().length, 1);
}

console.log('\n--- a tab that was away ---');
{
  const was = { id: '#1', name: 'Goblin', savedAt: 1 };
  const open = openRecords({ profiles: '', monsters: 'goblin' }, { profiles: [], monsters: [was] });
  const now = { profiles: [], monsters: [{ ...was, name: 'Goblin (2)' }, { id: '#2', name: 'Goblin', savedAt: 2 }] };
  is('learns the name its record has by now', renamedSince(open, now).map((r) => `${r.from} → ${r.to}`).join(), 'Goblin → Goblin (2)');
}

console.log('\n--- two tabs ---');
{
  const own = new Map<string, string>();
  (globalThis as { window?: unknown }).window = new EventTarget();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => own.get(k) ?? null };

  const heard: string[] = [];
  watchStored((key) => heard.push(key));
  window.dispatchEvent(Object.assign(new Event('storage'), { key: 'cr-calc-monster-library' }));
  is('a save in the other tab is heard in this one', heard.join(), 'cr-calc-monster-library');

  const opened = (): string => {
    let draft = '';
    renderToString(createElement(() => { [draft] = usePersistentState('draft', 'blank'); return null; }));
    return draft;
  };
  store.set('draft', '"a goblin, from the other tab"');
  is('a new tab opens on the last draft of any', opened(), 'a goblin, from the other tab');
  own.set('draft', '"a lich, from this one"');
  is('a reload comes back to its own', opened(), 'a lich, from this one');

  Object.assign(sessionStorage, { setItem: (k: string, v: string) => { own.set(k, v); } });
  const keep = keeper('draft');
  keep('a lich, from this one');
  is('what a tab opens on is not written over the latest draft', store.get('draft'), '"a goblin, from the other tab"');
  keep('a lich, edited');
  is('an edit is', store.get('draft'), '"a lich, edited"');
  is('and kept for the tab', own.get('draft'), '"a lich, edited"');
}

done();
