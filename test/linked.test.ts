/* Numbers in the entries that follow the monster's stats. Run with `npm test`. */

import { done, is } from './helpers.ts';
import { MONSTER_TEMPLATES } from '../src/data/monsterTemplates.ts';
import { ACTION_PRESETS } from '../src/lib/actionPresets.ts';
import { templateBlock } from '../src/lib/catalog.ts';
import { parseToHit } from '../src/lib/damageText.ts';
import { fill, letFollow, matching, pick, restat, settingsOf, shownPick } from '../src/lib/linked.ts';
import type { Run } from '../src/lib/linked.ts';
import { defaultStatBlock, reviveStatBlock } from '../src/lib/statblock.ts';
import type { Ability, Entry, StatBlock } from '../src/lib/statblock.ts';

/* ---- What the checks are built from ---- */

const load = (name: string): StatBlock =>
  templateBlock(MONSTER_TEMPLATES.find((t) => t.name === name)!);

const entriesOf = (sb: StatBlock): Entry[] => Object.values(sb.entries).flat();
const textsOf = (sb: StatBlock): string => entriesOf(sb).map((e) => e.text).join('\n');
const says = (sb: StatBlock, name: string): string =>
  entriesOf(sb).find((e) => e.name === name)!.text;
const action = (sb: StatBlock, i = 0): string => sb.entries.action[i]!.text;

/** A monster with these scores and these actions. Any score left out is 10. */
function block(
  abilities: Partial<StatBlock['abilities']>, proficiencyBonus: number, ...texts: string[]
): StatBlock {
  const sb = defaultStatBlock();
  return {
    ...sb,
    abilities: { ...sb.abilities, ...abilities },
    proficiencyBonus,
    entries: { ...sb.entries, action: texts.map((text, i) => ({ id: `${i}`, name: `Action ${i}`, text })) },
  };
}

/** One score changed, the way the editor changes it. */
const score = (sb: StatBlock, ability: Ability, value: number): Partial<StatBlock> =>
  ({ abilities: { ...sb.abilities, [ability]: value } });

/** A score typed or stepped through these values, with nothing else edited between them. */
const stepped = (sb: StatBlock, ability: Ability, ...values: number[]): Run => values.reduce(
  (run, value) => restat(run, run.now, score(run.now, ability, value)), restat(null, sb, {}));

/** The same, with something else edited after each one. */
const apart = (sb: StatBlock, ability: Ability, ...values: number[]): StatBlock =>
  values.reduce((last, value) => restat(null, last, score(last, ability, value)).now, sb);

const attacksOn = (ability: Ability, plus = 0): Partial<StatBlock> => ({ attackBasis: { ability, plus } });
const savesOn = (ability: Ability, plus = 0): Partial<StatBlock> => ({ saveDcBasis: { ability, plus } });
const change = (sb: StatBlock, ...changes: Partial<StatBlock>[]): StatBlock =>
  changes.reduce<StatBlock>((last, next) => restat(null, last, next).now, sb);
/** One action put on an ability, or on "typed". */
const put = (sb: StatBlock, on: Ability | 'typed', i = 0): StatBlock =>
  pick(null, sb, sb.entries.action[i]!, on).now;

const CLAW = 'Melee Attack Roll: +6, reach 5 ft. Hit: 8 (1d8 + 4) Slashing damage.';
const BOW = 'Ranged Attack Roll: +5, range 150/600 ft. Hit: 7 (1d8 + 3) Piercing damage.';
const BREATH = 'Constitution Saving Throw: DC 13, each creature in a 15-foot Cone. '
  + 'Failure: 16 (3d8 + 3) Cold damage.';
const SPELLS = 'It casts a spell, using Charisma as the spellcasting ability '
  + '(spell save DC 13, +5 to hit with spell attacks).';

console.log('\n--- one stat, and what follows it ---');

const owl = load('Owlbear');
const strong = stepped(owl, 'str', 2, 26);
is('Strength moves the bonus, the damage and its average', says(strong.now, 'Rend'),
  'Melee Attack Roll: +10, reach 5 ft. Hit: 17 (2d8 + 8) Slashing damage.');
is('proficiency moves the bonus alone', says(change(owl, { proficiencyBonus: 3 }), 'Rend'),
  'Melee Attack Roll: +8, reach 5 ft. Hit: 14 (2d8 + 5) Slashing damage.');
is('only whole numbers are written', says(change(owl, { proficiencyBonus: 3.5 }), 'Rend'),
  'Melee Attack Roll: +8, reach 5 ft. Hit: 14 (2d8 + 5) Slashing damage.');

/** What "Put them back" leaves. */
const undone = (run: Run): StatBlock => ({ ...run.now, entries: run.back });
is('putting them back restores the text and keeps the score',
  `${textsOf(undone(strong)) === textsOf(owl)}, ${undone(strong).abilities.str}`, 'true, 26');
is('- and the numbers put back stay put', says(apart(undone(strong), 'str', 28, 30), 'Rend'),
  says(owl, 'Rend'));
const synced = { ...owl, name: 'Synced' };
is('- while a block that arrives mid-run is put back to itself',
  restat(strong, synced, { proficiencyBonus: 3 }).original === synced, true);

const tied = block({ str: 12, dex: 16, con: 12, cha: 16 }, 2,
  BOW, 'Wisdom Saving Throw: DC 13, one creature.');
is('two abilities that meet for a while are not mixed up', action(apart(tied, 'dex', 12, 18)),
  'Ranged Attack Roll: +6, range 150/600 ft. Hit: 8 (1d8 + 4) Piercing damage.');
is('- on saves either', action(apart(tied, 'cha', 12, 18), 1), 'Wisdom Saving Throw: DC 14, one creature.');
const both = block({ str: 18, dex: 16 }, 2, CLAW, CLAW, BOW);
is('- nor where one of them is not the setting', action(apart(both, 'dex', 18, 20), 2),
  'Ranged Attack Roll: +7, range 150/600 ft. Hit: 9 (1d8 + 5) Piercing damage.');
/** The abilities a number is believed to be on, each once the ones before it are out of the way. */
function order(text: string): string {
  const scores = { str: 16, dex: 16, con: 16, int: 16, wis: 16, cha: 16 };
  return Object.keys(scores).map(() => {
    const sb = block(scores, 2, text);
    const first = shownPick(sb.entries.action[0]!, sb) as Ability;
    scores[first] = 1;
    return first;
  }).join(' ');
}
is('attacks are tried in the order of the books', order(BOW), 'str dex cha int wis con');
is('- and so are saves', order(BREATH), 'con cha str wis int dex');
const swapped = restat(null, both, attacksOn('dex'));
is('a new setting holds for the rest of the run',
  action(restat(swapped, swapped.now, score(swapped.now, 'str', 20)).now),
  'Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage.');

console.log('\n--- what the text prints ---');

const older = block({ str: 16, con: 12 }, 2,
  'Melee Weapon Attack: +5 to hit, reach 5 ft. Hit: 7 (1d8 + 3) slashing damage, '
  + 'or 8 (1d10 + 3) with two hands. The target is grappled (escape DC 13).',
  'Each creature must make a DC 11 Constitution saving throw or take 9 (2d8) poison damage. '
  + 'A DC 15 Wisdom (Perception) check spots it.');
is('the older wording follows too, two hands and a grapple with it',
  action(change(older, score(older, 'str', 18))),
  'Melee Weapon Attack: +6 to hit, reach 5 ft. Hit: 8 (1d8 + 4) slashing damage, '
  + 'or 9 (1d10 + 4) with two hands. The target is grappled (escape DC 14).');
is('- a number of your own goes on the bonus alone', action(change(older, attacksOn('str', 1))),
  action(older).replace('+5', '+6'));
is('a save moves, and a check beside it does not', action(change(older, score(older, 'con', 14)), 1),
  action(older, 1).replace('DC 11', 'DC 12'));

/* Its Strength and Constitution are both 30, and a save is Constitution's in a tie. */
const weaker = says(stepped(load('Tarrasque'), 'con', 28).now, 'Swallow');
is('a second, different DC stays as printed', /DC 26\b/.test(weaker) && /DC 20\b/.test(weaker), true);

/* 2d6 + 2 averages 9, so this block prints 1 too many. */
const odd = block({ str: 14 }, 2, 'Melee Attack Roll: +4, reach 5 ft. Hit: 10 (2d6+2) Slashing damage.');
is('an average comes from the dice', action(change(odd, score(odd, 'str', 16))),
  'Melee Attack Roll: +5, reach 5 ft. Hit: 10 (2d6+3) Slashing damage.');
is('- but only once the modifier moves', action(change(odd, { proficiencyBonus: 3 })),
  'Melee Attack Roll: +5, reach 5 ft. Hit: 10 (2d6+2) Slashing damage.');
const weak = block({ str: 4 }, 2,
  'Melee Weapon Attack: \u20131 to hit, reach 5 ft. Hit: 1 (1d4 \u2212 3) piercing damage.');
is('- and is never under 1. Every kind of minus is read', action(change(weak, score(weak, 'str', 6))),
  'Melee Weapon Attack: +0 to hit, reach 5 ft. Hit: 1 (1d4 - 2) piercing damage.');
is('a bonus can go under 0 and come back', action(apart(older, 'str', 4, 16)), action(older));

const ram = block({ str: 16 }, 2, 'MWA: +5, 5 ft. Hit: 1 piercing damage, or 5 (1d4 + 3) after a charge.');
is('damage without dice is passed over', action(change(ram, score(ram, 'str', 18))),
  'MWA: +6, 5 ft. Hit: 1 piercing damage, or 6 (1d4 + 4) after a charge.');
const sums = block({ str: 16 }, 2, 'MWA: +5, 5 ft. Hit: 10 (1d8 + 1d4 + 3) slashing damage.',
  'MWA: +5, 5 ft. Hit: 9 (1d8 + 3 + 2) slashing damage.');
is('a bracket with two kinds of dice, or two bonuses, is left alone',
  textsOf(change(sums, score(sums, 'str', 20))), textsOf(sums).replaceAll('+5', '+7'));
is('- by a pick as well', textsOf(put(put(sums, 'dex'), 'dex', 1)), textsOf(sums).replaceAll('+5', '+2'));
const spelledOut = block({}, 2, 'MWA: +2, 5 ft. Hit: 4 (1d8 + STR) slashing damage.');
is('- or an ability in letters', action(apart(spelledOut, 'str', 16)),
  action(spelledOut).replace('+2', '+5'));
is('dice added to a roll are no attack bonus', parseToHit('Each ally adds 1d4 to hit rolls it makes.'), null);
is('- while the number after them is, sign and all', parseToHit('1d20-1 to hit'), -1);
for (const [was, now] of [['1d20+6', '1d20+7'], ['+ 6', '+ 7'], ['6', '7'], ['+6', '+7']]) {
  const typed = block({ str: 18 }, 2, `Melee Weapon Attack: ${was} to hit, reach 5 ft.`);
  is(`- and "${was} to hit" keeps its form`, action(apart(typed, 'str', 20)),
    action(typed).replace(was!, now!));
}

console.log('\n--- a modifier of 0 ---');

const there = [15, 14, 13, 12, 11, 10];
const back = [11, 12, 13, 14, 15, 16];
is('a weapon drops a modifier of 0, but only from its first dice',
  action(stepped(older, 'str', ...there).now),
  'Melee Weapon Attack: +2 to hit, reach 5 ft. Hit: 4 (1d8) slashing damage, '
  + 'or 5 (1d10 + 0) with two hands. The target is grappled (escape DC 10).');
is('- and takes one again', action(stepped(older, 'str', ...there, ...back).now), action(older));
is('- after another edit as well', action(apart(older, 'str', 10, 16)), action(older));
const saves = block({ con: 16 }, 2, BREATH);
is('a save keeps its place at 0', action(apart(saves, 'con', 10)),
  'Constitution Saving Throw: DC 10, each creature in a 15-foot Cone. Failure: 13 (3d8 + 0) Cold damage.');
is('- and comes back', action(apart(saves, 'con', 10, 16)), BREATH);
is('- through the pick too', action(put(put(saves, 'wis'), 'con')), BREATH);
const gas = block({}, 2, 'Constitution Saving Throw: DC 10, one creature. Failure: 9 (2d8) Poison damage.');
is('- while one that prints none there gets none', action(apart(gas, 'con', 16)),
  action(gas).replace('DC 10', 'DC 13'));
const ray = block({ cha: 16 }, 2, 'Ranged Attack Roll: +5, range 60 ft. Hit: 10 (3d6) Cold damage.');
is('a spell without a modifier never gets one', action(apart(ray, 'cha', 10, 16)), action(ray));
is('- through the pick either', action(put(put(ray, 'dex'), 'cha')), action(ray));
const marked = apart(ray, 'cha', 18, 16);
marked.entries.action[0]!.text = action(ray).replace('10 (3d6)', '13 (3d6 + 3)');
is('- until somebody types one in', action(apart(marked, 'cha', 10, 16)), action(marked));
const spell = block({}, 2, 'Ranged Spell Attack: +2 to hit, range 60 ft. Hit: 10 (3d6) cold damage.');
is('- nor one that says it is a spell, from 0', action(apart(spell, 'str', 16)),
  action(spell).replace('+2', '+5'));
const short = block({}, 2, 'MSA: +2, reach 5 ft. Hit: 10 (3d6) cold damage.');
is('- in short either', action(apart(short, 'str', 16)), action(short).replace('+2', '+5'));
const club = block({ dex: 16 }, 2, 'Melee Attack Roll: +2, reach 5 ft. Hit: 2 (1d4) Bludgeoning damage.');
const swung = 'Melee Attack Roll: +5, reach 5 ft. Hit: 5 (1d4 + 3) Bludgeoning damage.';
is('a weapon at 0 gets one with its ability', action(put(club, 'dex')), swung);
is('- after "typed" as well', action(put(put(club, 'typed'), 'dex')), swung);
const sting = load('Scorpion');
is('- but not on the dice of a poison it adds', says(apart(sting, 'dex', 16), 'Sting'),
  says(sting, 'Sting').replace('+2', '+5'));

console.log('\n--- a number that does not match stays as written ---');

const armed = block({ str: 20 }, 2,
  'Melee Attack Roll: +8, reach 5 ft. Hit: 15 (2d8 + 6) Slashing damage.',
  'Melee Attack Roll: +7, reach 5 ft. Hit: 8 (1d6 + 5) Piercing damage.');
is('a +1 sword is left alone when 1 is added to the setting, and the bite beside it is not',
  textsOf(change(armed, attacksOn('str', 1))), textsOf(armed).replace('+7', '+8'));
is('- nor does it follow after STR 22, where it matches, and another edit',
  action(apart(armed, 'str', 22, 20)), action(armed));
is('- nor after 1 more on Attacks and back', action(change(armed, attacksOn('str', 1), attacksOn('str'))),
  action(armed));

const flame = block({ str: 20 }, 2, 'Melee Attack Roll: +7, reach 5 ft. Hit: 15 (2d8 + 6) Fire damage, '
  + 'and the target must make a DC 15 Strength saving throw.');
is('damage that does not match holds its whole entry back', action(apart(flame, 'str', 24)), action(flame));

const claw = 'MWA: +10, 10 ft. Hit: 15 (2d8 + 6) slashing damage, plus 5 (1d10) cold damage.';
const frostfallen = apart(block({ str: 22 }, 5, claw), 'str', 24);
is('a bonus 1 under its formula stays, on no ability',
  `${shownPick(frostfallen.entries.action[0]!, frostfallen)} ${action(frostfallen)}`, `left ${claw}`);
is('- until one is picked', action(put(frostfallen, 'str')),
  'MWA: +12, 10 ft. Hit: 16 (2d8 + 7) slashing damage, plus 5 (1d10) cold damage.');
const zeros = block({ str: 18 }, 3, 'MWA: +0, 10 ft. Hit: 5 (1d10 + 0) slashing damage.');
is('- which also fills in zeros typed to hold the place', action(put(zeros, 'str')),
  'MWA: +7, 10 ft. Hit: 9 (1d10 + 4) slashing damage.');

const venom = 'reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage, and a DC 15 Constitution saving throw.';
const viper = block({ str: 16, con: 20 }, 2, `Melee Attack Roll: +5, ${venom}`);
is('a save inside an attack is on an ability of its own', action(change(viper, score(viper, 'con', 22))),
  action(viper).replace('DC 15', 'DC 16'));
is('- a pick leaves it alone', action(put(viper, 'dex')),
  action(viper).replace('+5', '+2').replace('7 (1d8 + 3)', '4 (1d8)'));
is('- and on that ability', action(change(put(viper, 'dex'), score(viper, 'con', 22))),
  action(put(viper, 'dex')).replace('DC 15', 'DC 16'));
const tail = block({ str: 18, con: 14 }, 2,
  'Melee Attack Roll: +6, reach 5 ft. Hit: the target must make a DC 14 Strength saving throw.',
  'Each creature must make a DC 12 Constitution saving throw.', 'It makes a DC 12 Wisdom saving throw.');
is('- and keeps its ability when another comes to the same',
  action(apart(tail, 'con', 18, 20)), action(tail));

console.log('\n--- letting them follow ---');

const misread = { ...owl, abilities: { ...owl.abilities, str: 2 } };
const corrected = stepped(misread, 'str', 2, 20);
is('a misread score put right changes nothing, and offers its entry',
  `${corrected.changed} ${matching(corrected.now).length}`, '0 1');
is('- which then follows', says(apart(letFollow(corrected, corrected.now).now, 'str', 24), 'Rend'),
  'Melee Attack Roll: +9, reach 5 ft. Hit: 16 (2d8 + 7) Slashing damage.');
is('- and otherwise stays', says(apart(corrected.now, 'str', 24), 'Rend'), says(owl, 'Rend'));
is('- and nothing is offered that matched all along',
  matching(stepped(owl, 'str', 24, 20).now).length, 0);

const sword = 'Melee Weapon Attack: +7 to hit, reach 5 ft. Hit: 11 (2d6 + 4) slashing damage.';
const reloaded = (sb: StatBlock): StatBlock => reviveStatBlock(JSON.parse(JSON.stringify(sb)));
const caughtUp = change(reloaded(apart(block({}, 2, sword), 'str', 18)), { proficiencyBonus: 3 });
is('a number typed first is offered whatever was edited since, and after a reload',
  matching(reloaded(caughtUp)).length, 1);
is('- and so is a save inside an attack that follows',
  matching(stepped({ ...viper, abilities: { ...viper.abilities, con: 10 } }, 'con', 20).now).length, 1);

const both22 = stepped(armed, 'str', 22);
is('a +1 sword and a bite put back both stay put', textsOf(apart(undone(both22), 'str', 24, 26)),
  textsOf(armed));
is('- with the sword still on offer', matching(undone(both22)).map((e) => e.name).join(), 'Action 0');
const cone = block({ con: 16, wis: 14 }, 2, 'Dexterity Saving Throw: DC 13, each creature in a Cone.');
const coneBack = undone(restat(null, cone, { proficiencyBonus: 3 }));
is('- even where another ability gives the number put back',
  action(change(coneBack, { proficiencyBonus: 4 })), action(cone));
const onlySave = undone(stepped(viper, 'con', 22));
is('- while an attack goes on when only the save in it was put back',
  action(apart(onlySave, 'str', 18)), action(apart(viper, 'str', 18)));

const followed = letFollow(both22, both22.now);
is('letting them follow can still be put back',
  `${followed.changed} ${textsOf(undone(followed)) === textsOf(armed)}`, '1 true');
is('- and holds for the next change',
  action(restat(followed, followed.now, score(followed.now, 'str', 24)).now),
  'Melee Attack Roll: +9, reach 5 ft. Hit: 16 (2d8 + 7) Slashing damage.');

console.log('\n--- picks, and one ability for several numbers ---');

const wrong = pick(null, armed, armed.entries.action[0]!, 'dex');
const frozen = pick(wrong, wrong.now, wrong.now.entries.action[0]!, 'typed');
is('a pick can be put back, with the one after it',
  `${wrong.changed} ${frozen.changed} ${action(frozen.original)}`, `1 1 ${action(armed)}`);
is('- but not with a change to a stat before it',
  pick(strong, strong.now, strong.now.entries.action[1]!, 'dex').original === strong.now, true);
is('- and a change to a stat goes on from it',
  action(restat(wrong, wrong.now, score(wrong.now, 'dex', 14)).now),
  'Melee Attack Roll: +4, reach 5 ft. Hit: 11 (2d8 + 2) Slashing damage.');
const frost = put(owl, 'typed', 1);
is('"typed" freezes numbers that match', says(apart(frost, 'str', 30, 20, 24), 'Rend'), says(owl, 'Rend'));
is('- and they are never offered', matching(stepped(frost, 'str', 30, 20).now).length, 0);
is("picking the setting's own ability goes where it goes, from another one too",
  action(change(put(put(both, 'dex'), 'str'), attacksOn('dex'))),
  'Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage.');

is('a number added to Attacks reaches an action put on the same ability',
  action(change(put(both, 'dex', 2), attacksOn('dex', 1)), 2), BOW.replace('+5', '+6'));
is('- and leaves it with the setting', action(change(both, attacksOn('dex', 1), attacksOn('str')), 2), BOW);
is('the setting for save DCs moves what is on it', action(change(tail, savesOn('str', 1)), 1),
  'Each creature must make a DC 15 Constitution saving throw.');

const caster = block({ con: 16, int: 18, cha: 16 }, 2, SPELLS, SPELLS, BREATH);
is('a spell list follows the ability it names', action(change(caster, score(caster, 'cha', 18))),
  SPELLS.replace('13', '14').replace('+5', '+6'));
is('- and no other', action(change(caster, score(caster, 'con', 18))), SPELLS);
is('- and gets the number added to save DCs on that one', action(change(caster, savesOn('cha', 1))),
  SPELLS.replace('13', '14'));
is('- until another is picked, for both its numbers', action(apart(put(caster, 'int'), 'int', 20)),
  SPELLS.replace('13', '15').replace('+5', '+7'));
const cleric = block({ con: 14, cha: 16 }, 2, SPELLS, SPELLS, 'It makes a DC 12 Constitution saving throw.');
is('- and it does not count towards the setting', settingsOf(cleric).saveDc.ability, 'con');
for (const words of [
  'Its spellcasting ability is Charisma', 'It uses Charisma as its spellcasting ability',
]) {
  const mage = block({ str: 16, con: 16, cha: 16 }, 2, `${words} (spell save DC 13, +5 to hit).`);
  is(`- "${words}" is read`, shownPick(mage.entries.action[0]!, mage), 'cha');
}

const started = performance.now();
settingsOf(block({}, 2, 'x'.repeat(100_000)));
is('- and a word 100,000 letters long holds nothing up', performance.now() - started < 1000, true);

console.log('\n--- filling numbers in ---');

const preset = (id: string, sb: StatBlock): Entry =>
  fill({ ...ACTION_PRESETS.find((p) => p.id === id)!, follows: { attack: 'cha', saveDc: 'typed' } }, sb);
const fresh = block({}, 2, sword);
fresh.entries.action.push(preset('bite', fresh));
const built = change(fresh, score(fresh, 'str', 18), { proficiencyBonus: 3 });
is('a sword typed before the scores ends as typed', action(built), sword);
is('- and a preset beside it gets the same numbers', action(built, 1),
  'Melee Attack Roll: +7, reach 5 ft. Hit: 11 (2d6 + 4) Piercing damage.');
const coven = fill({ id: 'x', name: 'Coven Magic', text: SPELLS }, block({ str: 18, cha: 20 }, 3));
is('- with nothing left of what was noted for the old text', fresh.entries.action[1]!.follows, undefined);
is('- and every kind of number in it', preset('tentacle', block({ str: 18 }, 3)).text,
  'Melee Attack Roll: +7, reach 15 ft. Hit: 11 (2d6 + 4) Bludgeoning damage, '
  + 'and the target has the Grappled condition (escape DC 14).');
const breath = preset('fireBreath', block({ con: 18 }, 4)).text;
is('- a save on its own setting', /DC \d+/.exec(breath)![0], 'DC 16');
is('a trait that names its ability is filled from that one', coven.text,
  SPELLS.replace('13', '16').replace('+5', '+8'));

const nimble = apart(block({}, 2), 'dex', 18);
const archer = { ...nimble, entries: block({}, 2, 'Ranged Attack Roll: +6, range 80/320 ft.').entries };
is('a setting nobody touched is the ability of what is written', settingsOf(archer).attack.ability, 'dex');
archer.entries.action[0]!.follows = { attack: 'dex' };
is('- apart from what has an ability of its own', settingsOf(archer).attack.ability, 'str');

console.log('\n--- out of storage ---');

const damaged = reviveStatBlock({
  attackBasis: { ability: 'luck', plus: 1 },
  saveDcBasis: { ability: 'cha', plus: 1e21 },
  proficiencyBonus: 'three',
  abilities: { str: 'strong', dex: null, con: '16' },
  entries: {
    trait: [null, { name: 'No text' }], action: [{ text: CLAW, follows: { attack: 'luck' } }], lair: {},
  },
});
is('damaged settings, entries, notes, scores and a proficiency bonus are dropped', JSON.stringify([
  damaged.attackBasis, damaged.saveDcBasis, damaged.entries.trait, damaged.entries.action[0]!.follows,
  damaged.proficiencyBonus, Object.values(damaged.abilities),
]), '[null,null,[],null,2,[10,10,16,10,10,10]]');
const whole = reviveStatBlock({ saveDcBasis: { ability: 'cha', plus: 1 }, proficiencyBonus: '5' });
is('- and whole ones are kept', `${settingsOf(whole).saveDc.ability} ${whole.proficiencyBonus}`, 'cha 5');

console.log('\n--- the whole open catalogue ---');

/** A text with 1 more on every attack bonus and save DC in it. */
const oneMore = (text: string): string => text
  .replace(/(?<=Attack Roll: )\+\d+|\+\d+(?= to hit)/g, (n) => `+${Number(n) + 1}`)
  .replace(/(?<=(?:Saving Throw:|spell save) DC )\d+/g, (n) => `${Number(n) + 1}`);
const strays = MONSTER_TEMPLATES.flatMap((t) => {
  const sb = templateBlock(t);
  const up = entriesOf(change(sb, { proficiencyBonus: sb.proficiencyBonus + 1 }));
  return entriesOf(sb).filter((e, i) => up[i]!.text !== oneMore(e.text)).map((e) => `${t.name} ${e.name}`);
});
/* Those match no ability, but for the Kraken's: its second DC is the same as its first. */
is('proficiency puts 1 on every attack bonus and save DC in the books, and changes nothing else',
  strays.join(', '), 'Adult Bronze Dragon Spellcasting, Adult Bronze Dragon Thunderclap, '
  + 'Ancient White Dragon Freezing Burst, Giant Frog Bite, Horned Devil Infernal Tail, Kraken Swallow, '
  + 'Sphinx of Valor Weight of Years, Swarm of Ravens Cacophony (Recharge 6), Wight Life Drain');

done();
