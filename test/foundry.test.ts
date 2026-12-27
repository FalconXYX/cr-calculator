/* The Foundry VTT export. Run with `npm test`.

   The shapes checked here are the ones the dnd5e system's own 2024 SRD
   monsters use (release 6.1.2, packs/_source/actors24), which is what a
   creature imported through "Import Data" has to look like to land on the
   sheet properly. */

import { done, is } from './helpers.ts';
import * as S from '../src/lib/statblock.ts';
import { CR_TABLE } from '../src/lib/crTable.ts';
import {
  crNumber, damageParts, descriptionHtml, foundryFilename,
  readAttack, readName, readSave, toFoundry, toFoundryJson,
} from '../src/lib/foundry.ts';

type Json = Record<string, any>;
const rowFor = (cr: string) => CR_TABLE.find((r) => r.cr === cr)!;

/* A fixed source of randomness, so ids come out the same every run. */
function seeded(seed = 1): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

console.log('--- reading the numbers out of prose ---');
const rend = readAttack('Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage.')!;
is('a 2024 attack bonus', rend.bonus, 14);
is('is melee', rend.kind, 'melee');
is('with its reach', rend.range, 10);
is('both damage terms', rend.damage.length, 2);
is('the first keeps its modifier', `${rend.damage[0]!.number}d${rend.damage[0]!.denomination}+${rend.damage[0]!.bonus}`, '1d10+8');
is('and its type', rend.damage[0]!.types[0], 'slashing');
is('the second has no modifier', rend.damage[1]!.bonus, '');
is('and is fire', rend.damage[1]!.types[0], 'fire');

const bow = readAttack('Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 6 (1d8 + 2) piercing damage.')!;
is('a 2014 attack bonus', bow.bonus, 5);
is('is ranged', bow.kind, 'ranged');
is('at its normal range', bow.range, 80);
is('lower-case damage words still read', bow.damage[0]!.types[0], 'piercing');

const javelin = readAttack('Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 5 (1d6 + 2) piercing damage.')!;
is('a 2014 melee-or-ranged attack reads', javelin.bonus, 4);
is('and is filed as melee', javelin.kind, 'melee');
is('a 2014 spell attack reads', readAttack('Ranged Spell Attack: +7 to hit, range 120 ft., one target. Hit: 10 (3d6) fire damage.')!.kind, 'ranged');
is('so does a bare "Melee Attack:"', readAttack('Melee Attack: +3 to hit, reach 5 ft., one target. Hit: 1 piercing damage.')!.bonus, 3);
is('negative bonuses survive', readAttack('Melee Attack Roll: -1, reach 5 ft. Hit: 1 Bludgeoning damage.')!.bonus, -1);
const slam = readAttack('MWA: \u22121, reach 5 ft. Hit: 2d6 \u2212 1 slashing damage.')!;
is('homebrew\'s short form reads, with either minus sign and no brackets',
  `${slam.kind} ${slam.bonus}, ${slam.damage[0]!.number}d${slam.damage[0]!.denomination} ${slam.damage[0]!.bonus}`, 'melee -1, 2d6 -1');
is('a flat hit is a custom formula', readAttack('Melee Attack Roll: +2, reach 5 ft. Hit: 1 Bludgeoning damage.')!.damage[0]!.custom.formula, '1');
is('a summon whose bonus is the caster\'s reads as no attack',
  readAttack('Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft.'), null);
is('spellcasting is not an attack',
  readAttack('The mage casts one of the following spells (spell save DC 14, +6 to hit with spell attacks):'), null);

is('"or" replaces rather than adds',
  damageParts('5 (1d6 + 2) Slashing damage, or 6 (1d8 + 2) Slashing damage if used with two hands.').length, 1);
is('healing is not rolled as damage',
  damageParts('7 (2d6) Necrotic damage, and the wisp regains 10 (3d6) Hit Points.').length, 1);
is('a rider in the next sentence is not the hit',
  damageParts('7 (1d8 + 3) Piercing damage. The target must succeed on a DC 13 save or take 7 (2d6) Poison damage.').length, 1);

const breath = readSave('Dexterity Saving Throw: DC 21, each creature in a 60-foot Cone. Failure: 59 (17d6) Fire damage. Success: Half damage.')!;
is('a 2024 save ability', breath.ability, 'dex');
is('and DC', breath.dc, 21);
is('half on a success', breath.onSave, 'half');
is('the cone', `${breath.area!.type} ${breath.area!.size}`, 'cone 60');
is('the damage', `${breath.damage[0]!.number}d${breath.damage[0]!.denomination}`, '17d6');

const old = readSave('Each creature in a 30-foot-radius Sphere must make a DC 15 Constitution saving throw, taking 21 (6d6) thunder damage on a failed save, or half as much damage on a successful one.')!;
is('a 2014 save ability', old.ability, 'con');
is('and DC', old.dc, 15);
is('"half as much" is half', old.onSave, 'half');
is('and "half damage on a success"', readSave('DC 12 Strength saving throw or take 11 (2d8 + 2) bludgeoning damage, or half damage on a success.')!.onSave, 'half');
is('but not healing by half the damage dealt', readSave('DC 12 Strength saving throw or take 11 (2d8 + 2) necrotic damage. It regains half the damage dealt.')!.onSave, 'none');
is('a sphere', `${old.area!.type} ${old.area!.size}`, 'sphere 30');
is('its damage', old.damage[0]!.types[0], 'thunder');
is('and so does homebrew\'s', JSON.stringify(readSave('Each creature must make a DC 18 Dex save, taking 45 (10d8) fire damage on a failure or half that on a success.'),
  ['ability', 'dc', 'onSave']), '{"ability":"dex","dc":18,"onSave":"half"}');
is('a save with no damage is none on success',
  readSave('The target must succeed on a DC 13 Wisdom saving throw or have the Frightened condition.')!.onSave, 'none');
is('a line keeps its width',
  readSave('Dexterity Saving Throw: DC 18, each creature in a 90-foot-long, 5-foot-wide Line.')!.area!.width, '5');
is('an emanation is a radius',
  readSave('Constitution Saving Throw: DC 14, each creature in a 10-foot Emanation originating from the ooze.')!.area!.type, 'radius');
is('an escape DC is not a save', readSave('The target has the Grappled condition (escape DC 14).'), null);

console.log('\n--- what the brackets in a name become ---');
is('a recharge comes off the name', readName('Fire Breath (Recharge 5–6)').name, 'Fire Breath');
is('and becomes a recharge', JSON.stringify(readName('Fire Breath (Recharge 5–6)').uses.recovery),
  '[{"period":"recharge","formula":"5","type":"recoverAll"}]');
is('Recharge 6 is a 6', readName('Cold Breath (Recharge 6)').uses.recovery[0]!['formula'], '6');
is('a short rest recharge', readName('Teleport (Recharges after a Short or Long Rest)').uses.recovery[0]!['period'], 'sr');
is('a long rest recharge', readName('Wish (Recharges after a Long Rest)').uses.recovery[0]!['period'], 'lr');
is('three a day', readName('Web (3/Day)').uses.max, '3');
is('recovering daily', readName('Web (3/Day)').uses.recovery[0]!['period'], 'day');
is('the lair variant still reads', readName('Legendary Resistance (3/Day, or 4/Day in Lair)').perDay, 3);
is('a legendary cost', readName('Wing Attack (Costs 2 Actions)').cost, 2);
is('and comes off the name', readName('Wing Attack (Costs 2 Actions)').name, 'Wing Attack');
is('brackets dnd5e has no field for stay', readName('Bite (Wolf Form Only)').name, 'Bite (Wolf Form Only)');
is('an empty name is still a name', readName('').name, 'Unnamed');

console.log('\n--- description HTML ---');
is('paragraphs and italic labels',
  descriptionHtml('Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage.\n\nIt <bites>.'),
  '<p><em>Melee Attack Roll:</em> +5, reach 5 ft. <em>Hit:</em> 7 (1d8 + 3) Piercing damage.</p><p>It &lt;bites&gt;.</p>');
is('"Hit or Miss:" is one label', descriptionHtml('Hit or Miss: It returns.'), '<p><em>Hit or Miss:</em> It returns.</p>');

console.log('\n--- ratings ---');
is('1/8 is a number', crNumber('1/8'), 0.125);
is('17 is 17', crNumber('17'), 17);

console.log('\n--- the actor ---');
const brew = S.defaultStatBlock();
brew.name = 'Brew Beast';
brew.size = 'Huge';
brew.type = 'Dragon';
brew.alignment = 'Chaotic Evil';
brew.acValue = 18;
brew.acNote = 'Natural Armor';
brew.hpValue = 200;
brew.abilities = { str: 22, dex: 10, con: 20, int: 12, wis: 14, cha: 16 };
brew.saves = ['dex', 'con'];
brew.skills = { perception: 'expertise', stealth: 'proficient' };
brew.initiative = 'proficient';
brew.proficiencyBonus = 5;
brew.speeds = { walk: 40, burrow: 0, climb: 20, fly: 80, swim: 0, hover: true };
brew.resistances = ['Fire', 'Bludgeoning from nonmagical attacks that aren\'t adamantine or silvered',
  'Slashing from nonmagical attacks not made with cold iron'];
brew.damageImmunities = ['Fire'];
brew.conditionImmunities = ['Frightened'];
brew.senses = { darkvision: 120, blindsight: 60, tremorsense: 0, truesight: 0, blindBeyond: true };
brew.languages = ['Common', 'Draconic', 'Deep Speech', 'Bog Tongue'];
brew.telepathy = 120;
brew.entries.trait = [
  { id: 't', name: 'Amphibious', text: 'It breathes air and water.' },
  { id: 'lr', name: 'Legendary Resistance (3/Day, or 4/Day in Lair)', text: 'If it fails a saving throw, it can choose to succeed instead.' },
];
brew.entries.action = [
  { id: 'm', name: 'Multiattack', text: 'It makes two Bite attacks.' },
  { id: 'a', name: 'Bite', text: 'Melee Attack Roll: +11, reach 10 ft. Hit: 17 (2d10 + 6) Piercing damage.' },
  { id: 'f', name: 'Fire Breath (Recharge 5–6)', text: 'Dexterity Saving Throw: DC 18, each creature in a 60-foot Cone. Failure: 55 (16d6) Fire damage. Success: Half damage.' },
  { id: 'b', name: 'Leap', text: 'It jumps 30 feet.', kind: 'bonus' },
  { id: 'r', name: 'Parry', text: 'Trigger: It is hit. Response: It adds 3 to its AC.', kind: 'reaction' },
];
brew.entries.legendary = [
  { id: 'l', name: 'Pounce', text: 'It makes one Bite attack.' },
  { id: 'w', name: 'Wing Attack (Costs 2 Actions)', text: 'Dexterity Saving Throw: DC 18, each creature within 10 feet. Failure: 13 (2d6 + 6) Bludgeoning damage.' },
];
brew.entries.lair = [{ id: 'x', name: 'Grasping Roots', text: 'Roots erupt from the ground.' }];
brew.legendaryCount = 2;

/* CR 13 is +5, which agrees with the block. */
const bd = S.derive(brew, rowFor('13'));
const actor = toFoundry(brew, bd, { random: seeded() }) as Json;
const sys = actor['system'];

is('it is an NPC', actor['type'], 'npc');
is('named', actor['name'], 'Brew Beast');
is('stamped for dnd5e', actor['_stats'].systemId, 'dnd5e');
is('the rating is a number', sys.details.cr, 13);
is('the type is dnd5e\'s key', sys.details.type.value, 'dragon');
is('the alignment as written', sys.details.alignment, 'Chaotic Evil');
is('Huge is huge', sys.traits.size, 'huge');
is('and three squares of token', actor['prototypeToken'].width, 3);
is('the token is hostile', actor['prototypeToken'].disposition, -1);
is('and named after the creature', actor['prototypeToken'].name, 'Brew Beast');

is('abilities carry their scores', sys.abilities.str.value, 22);
is('a proficient save is marked', sys.abilities.dex.proficient, 1);
is('an unproficient one is not', sys.abilities.str.proficient, 0);
is('every skill is present', Object.keys(sys.skills).length, 18);
is('expertise is 2', sys.skills.prc.value, 2);
is('proficiency is 1', sys.skills.ste.value, 1);
is('the rest are 0', sys.skills.arc.value, 0);
is('each knows its ability', sys.skills.ath.ability, 'str');
is('no correction when the bonus agrees', sys.abilities.dex.bonuses.save, '');
is('initiative proficiency is the proficiency bonus', sys.attributes.init.bonus, '@prof');

is('natural armour is natural', sys.attributes.ac.calc, 'natural');
is('at its value', sys.attributes.ac.flat, 18);
is('for 6.x too', JSON.stringify(sys.attributes.ac.calcs), '["natural"]');
is('hit points', sys.attributes.hp.max, 200);
is('with their dice', sys.attributes.hp.formula, '17d12 + 85');

is('speeds for 6.x are strings', sys.attributes.movement.speeds.fly, '80');
is('a speed of zero is blank', sys.attributes.movement.speeds.swim, '');
is('speeds for 5.x are numbers', sys.attributes.movement.fly, 80);
is('and a zero there is null', sys.attributes.movement.swim, null);
is('hover', sys.attributes.movement.hover, true);
is('senses for 6.x', sys.attributes.senses.ranges.darkvision, 120);
is('senses for 5.x', sys.attributes.senses.blindsight, 60);
is('an absent sense is null', sys.attributes.senses.ranges.truesight, null);
is('blind beyond is said', sys.attributes.senses.special, 'Blind beyond blindsight radius');

is('damage types are keys', JSON.stringify(sys.traits.dr.value), '["bludgeoning","fire"]');
is('and so is what gets past them', JSON.stringify(sys.traits.dr.bypasses), '["ada","mgc","sil"]');
is('an exception it has no key for is custom text',
  sys.traits.dr.custom, 'Slashing from nonmagical attacks not made with cold iron');
is('immunities', JSON.stringify(sys.traits.di.value), '["fire"]');
is('conditions', JSON.stringify(sys.traits.ci.value), '["frightened"]');
is('languages are keys', JSON.stringify(sys.traits.languages.value), '["common","draconic","deep"]');
is('an unknown one is custom', sys.traits.languages.custom, 'Bog Tongue');
is('telepathy', sys.traits.languages.communication.telepathy.value, 120);

is('legendary actions', sys.resources.legact.max, 2);
is('legendary resistances from the trait', sys.resources.legres.max, 3);
is('a lair', sys.resources.lair.value, true);

const items = actor['items'] as Json[];
const byName = (n: string) => items.find((i) => i['name'] === n)!;
const first = (i: Json) => Object.values(i['system'].activities)[0] as Json;

is('one item per entry', items.length, 10);
is('in block order', items.map((i) => i['name']).join(','),
  'Amphibious,Legendary Resistance,Multiattack,Bite,Fire Breath,Leap,Parry,Pounce,Wing Attack,Grasping Roots');
is('every item is a feat', items.every((i) => i['type'] === 'feat'), true);
is('a monster feature', byName('Bite')['system'].type.value, 'monster');
is('ids are sixteen characters', items.every((i) => /^[A-Za-z0-9]{16}$/.test(i['_id'])), true);
const allIds = items.flatMap((i) => [i['_id'], ...Object.keys(i['system'].activities)]);
is('and never repeat', new Set(allIds).size, allIds.length);
is('an activity is keyed by its own id',
  items.every((i) => Object.entries(i['system'].activities).every(([k, a]) => (a as Json)['_id'] === k)), true);

is('a trait is a trait', JSON.stringify(byName('Amphibious')['system'].properties), '["trait"]');
is('and has nothing to press', Object.keys(byName('Amphibious')['system'].activities).length, 0);
is('legendary resistance spends the actor\'s pool',
  first(byName('Legendary Resistance'))['consumption'].targets[0].target, 'resources.legres.value');
is('the description is HTML', byName('Amphibious')['system'].description.value, '<p>It breathes air and water.</p>');

is('Multiattack sits under actions', first(byName('Multiattack'))['activation'].type, 'action');
is('as a button with nothing to roll', first(byName('Multiattack'))['type'], 'utility');

const bite = first(byName('Bite'));
is('Bite is an attack', bite['type'], 'attack');
is('with a flat bonus', bite['attack'].flat, true);
is('of +11', bite['attack'].bonus, '11');
is('melee', bite['attack'].type.value, 'melee');
is('at its reach', bite['range'].value, '10');
is('rolling the printed dice', `${bite['damage'].parts[0].number}d${bite['damage'].parts[0].denomination} + ${bite['damage'].parts[0].bonus}`, '2d10 + 6');

const fire = byName('Fire Breath');
const breathAct = first(fire);
is('the recharge is off the name', fire['name'], 'Fire Breath');
is('and on the item', fire['system'].uses.recovery[0].formula, '5');
is('which the breath spends', breathAct['consumption'].targets[0].type, 'itemUses');
is('breath is a save', breathAct['type'], 'save');
is('against Dexterity', JSON.stringify(breathAct['save'].ability), '["dex"]');
is('at a fixed DC', `${breathAct['save'].dc.calculation}|${breathAct['save'].dc.formula}`, '|18');
is('half on a success', breathAct['damage'].onSave, 'half');
is('in a cone', breathAct['target'].template.type, 'cone');

is('a bonus action sits under bonus actions', first(byName('Leap'))['activation'].type, 'bonus');
is('a reaction under reactions', first(byName('Parry'))['activation'].type, 'reaction');
is('a legendary action under legendary', first(byName('Pounce'))['activation'].type, 'legendary');
is('costing one', first(byName('Pounce'))['activation'].value, 1);
is('from the legendary pool', first(byName('Pounce'))['consumption'].targets[0].target, 'resources.legact.value');
is('a dearer one costs more', first(byName('Wing Attack'))['activation'].value, 2);
is('and spends that many', first(byName('Wing Attack'))['consumption'].targets[0].value, '2');
is('a lair action under lair', first(byName('Grasping Roots'))['activation'].type, 'lair');

console.log('\n--- a block whose proficiency bonus disagrees with its rating ---');
/* Rated CR 1 (+2) but written with +4: dnd5e would show +2 everywhere. */
const off = S.derive(brew, rowFor('1'));
const offSys = (toFoundry(brew, off, { random: seeded() }) as Json)['system'];
is('so a proficient save carries the +3 difference', offSys.abilities.dex.bonuses.save, '3');
is('an unproficient save carries nothing', offSys.abilities.str.bonuses.save, '');
is('expertise carries it twice', offSys.skills.prc.bonuses.check, '6');
is('proficiency once', offSys.skills.ste.bonuses.check, '3');
is('and initiative is written out', offSys.attributes.init.bonus, '5');

console.log('\n--- the defaults ---');
const plain = S.defaultStatBlock();
const plainActor = toFoundry(plain, S.derive(plain, rowFor('1')), { random: seeded() }) as Json;
is('no initiative proficiency is no bonus', plainActor['system'].attributes.init.bonus, '');
is('no note is a flat AC', plainActor['system'].attributes.ac.calc, 'flat');
is('with an override for 6.x', plainActor['system'].attributes.ac.override, 13);
is('True Neutral is printed Neutral', plainActor['system'].details.alignment, 'Neutral');
is('no legendary actions', plainActor['system'].resources.legact.max, 0);
is('no lair', plainActor['system'].resources.lair.value, false);
is('no items', plainActor['items'].length, 0);
const swarm = toFoundry({ ...plain, type: 'Swarm of Tiny Beasts' }, S.derive(plain, rowFor('1'))) as Json;
is('an unlisted type is custom', swarm['system'].details.type.custom, 'Swarm of Tiny Beasts');
const goblin = toFoundry({ ...plain, type: 'Fey (Goblinoid)' }, S.derive(plain, rowFor('1'))) as Json;
is('a subtype in brackets is a subtype', `${goblin['system'].details.type.value}/${goblin['system'].details.type.subtype}`, 'fey/Goblinoid');

console.log('\n--- the file ---');
is('it is JSON', typeof JSON.parse(toFoundryJson(brew, bd)), 'object');
is('named the way Foundry names exports', foundryFilename(brew), 'fvtt-Actor-brew-beast.json');
is('an empty name still makes a file', foundryFilename({ ...brew, name: '' }), 'fvtt-Actor-monster.json');

done();
