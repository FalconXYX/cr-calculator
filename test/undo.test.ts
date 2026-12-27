/* The way back from a press that throws work away. Run with `npm test`. */

import { done, is } from './helpers.ts';
import { DEFAULTS } from '../src/lib/calcState.ts';
import { defaultStatBlock } from '../src/lib/statblock.ts';
import type { StatBlock } from '../src/lib/statblock.ts';
import { afterPress, followRenames, isStanding } from '../src/lib/undo.ts';
import type { Work } from '../src/lib/undo.ts';

const monster = (name: string, ...actions: string[]): StatBlock => ({
  ...defaultStatBlock(),
  name,
  entries: {
    ...defaultStatBlock().entries,
    action: actions.map((action) => ({ id: action, name: action, text: `${action} hits.` })),
  },
});
const blank: Work = { calc: DEFAULTS, profile: '', report: null, sb: defaultStatBlock() };
const work: Work = { ...blank, calc: { ...DEFAULTS, ac: 19 }, sb: monster('Afternoon of Work', 'Rend', 'Bite') };
const load = (name: string): Work => ({ ...work, calc: { ...DEFAULTS, ac: 13 }, sb: monster(name, 'Claw', 'Tail') });
const without = (page: Work, action: string): Work => ({
  ...page,
  sb: { ...page.sb, entries: { ...page.sb.entries, action: page.sb.entries.action.filter((e) => e.name !== action) } },
});

const wrong = load('Wrong Dragon');
const right = load('Right Dragon');
const first = afterPress(null, work, wrong, 'load')!;
const second = afterPress(first, wrong, right, 'load')!;
is('a second press still leads to the work before the first', `${second.what} ${second.work === work}`,
  'Afternoon of Work true');

const edited: Work = { ...wrong, sb: { ...wrong.sb, hpValue: 1 } };
is('until something is edited', isStanding(first, wrong) && !isStanding(first, edited), true);
is('which is then the work', afterPress(first, edited, right, 'load')!.work === edited, true);

const deleted = without(wrong, 'Claw');
is('an entry of a monster just loaded comes back to that monster',
  `${afterPress(first, wrong, deleted, 'action')!.what} ${afterPress(first, wrong, deleted, 'action')!.work === wrong}`,
  'Claw true');

const less = without(work, 'Rend');
const lost = afterPress(null, work, less, 'action')!;
const checked: Work = { ...less, calc: { ...DEFAULTS, ac: 15 } };
is('and still does after a check, with the calculator', afterPress(lost, less, checked, 'calculator')!.what,
  'Rend and the calculator');

is('a blank page has nothing to bring back', afterPress(null, blank, right, 'load'), null);
is('and neither has a press that changed nothing', afterPress(null, work, { ...work }, 'calculator'), null);

const mine: Work = { ...work, profile: 'Monster 1', sb: monster('Goblin') };
const reset = afterPress(null, mine, blank, 'calculator')!;
const followed = followRenames(reset, blank, [
  { shelf: 'profiles', from: 'Monster 1', to: 'Monster 1 (2)' },
  { shelf: 'monsters', from: 'goblin', to: 'Goblin (2)' },
  { shelf: 'monsters', from: 'Monster', to: 'Monster (2)' },
]);
is('a rename reaches what can be put back', `${followed.undo?.work.profile}, ${followed.undo?.work.sb.name}`,
  'Monster 1 (2), Goblin (2)');
is('and what is open, with the way back still standing',
  `${followed.now.sb.name} ${isStanding(followed.undo, followed.now)}`, 'Monster (2) true');

done();
