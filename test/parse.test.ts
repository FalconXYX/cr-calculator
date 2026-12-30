/* Reading a stat block out of pasted text. Run with `npm test`.

   Two kinds of check. The first are ordinary: a homebrew block in the shape
   Homebrewery writes it, and the awkward corners of that shape. The second is
   a round trip — every creature in the catalogue written out as text and read
   back in — which is worth more than any fixture, because it is three
   thousand blocks the parser has never been tuned against. */

import { done, is } from './helpers.ts';
import { readFileSync } from 'node:fs';
import * as S from '../src/lib/statblock.ts';
import { ABILITIES } from '../src/lib/statblock.ts';
import type { StatBlock } from '../src/lib/statblock.ts';
import { toMarkdown, toPlainText } from '../src/lib/statblockText.ts';
import {
  diceAverage, looksLikeStatBlock, normalize, parseStatBlock,
} from '../src/lib/parseStatBlock.ts';
import { MONSTER_TEMPLATES } from '../src/data/monsterTemplates.ts';
import { SEALED_TEMPLATES } from '../src/data/monsterTemplatesSealed.ts';
import { open as openVault } from '../src/lib/vault.ts';
import { templateBlock } from '../src/lib/catalog.ts';
import { gutter, gutters, inkOnly, repairMisreads } from '../src/lib/ocr.ts';
import { vibeCheck } from '../src/lib/vibeCheck.ts';
import { compute, engineInput } from '../src/lib/engine.ts';
import { CR_TABLE } from '../src/lib/crTable.ts';
import type { CalcState } from '../src/lib/types.ts';

/* A homebrew block as Homebrewery writes one: blockquote gutter, markdown
   bold, a table for the ability scores, and headings hard against the text. */
const BREW = [
  '> ## Ashen Revenant',
  '> *Medium Undead, Chaotic Evil*',
  '> ___',
  '> - **Armor Class** 16 (natural armor)',
  '> - **Hit Points** 114 (12d8 + 60)',
  '> - **Speed** 30 ft., fly 40 ft. (hover)',
  '> ___',
  '> |STR|DEX|CON|INT|WIS|CHA|',
  '> |:---:|:---:|:---:|:---:|:---:|:---:|',
  '> |18 (+4)|14 (+2)|20 (+5)|9 (-1)|12 (+1)|16 (+3)|',
  '> ___',
  '> - **Saving Throws** Con +8, Wis +4',
  '> - **Skills** Perception +7, Stealth +5',
  '> - **Damage Resistances** Cold, Necrotic',
  '> - **Damage Immunities** Poison',
  '> - **Senses** Darkvision 60 ft., passive Perception 17',
  '> - **Languages** Common, Abyssal',
  '> - **Challenge** 7 (2,900 XP)',
  '> - **Proficiency Bonus** +3',
  '> ___',
  '> ***Regeneration.*** The revenant regains 10 Hit Points at the start of each of its turns.',
  '> ### Actions',
  '> ***Multiattack.*** The revenant makes two Ashen Claw attacks.',
  '>',
  '> ***Ashen Claw.*** *Melee Attack Roll:* +7, reach 10 ft. *Hit:* 14 (2d8 + 5) Slashing damage.',
  '> ### Reactions',
  '> ***Ember Riposte.*** *Trigger:* The revenant is hit. *Response:* The attacker takes 7 (2d6) Fire damage.',
].join('\n');

console.log('--- taking the dressing off ---');
const bare = normalize(BREW);
is('the blockquote gutter goes', bare.includes('>'), false);
is('and the bold markers', bare.includes('**'), false);
is('and the table rules', bare.includes(':---:'), false);
is('and the pipes', bare.includes('|'), false);
is('but the words stay', bare.includes('Ashen Revenant'), true);
is('and so do the numbers', bare.includes('114 (12d8 + 60)'), true);

console.log('\n--- is it even a stat block ---');
is('a stat block is recognised', looksLikeStatBlock(BREW), true);
is('a recipe is not', looksLikeStatBlock('Take two eggs and a cup of flour, then whisk.'), false);
is('nor is an empty paste', looksLikeStatBlock(''), false);
is('one line is not enough on its own', looksLikeStatBlock('Armor Class 15'), false);

console.log('\n--- reading the homebrew block ---');
const brew = parseStatBlock(BREW);
is('the name', brew.block.name, 'Ashen Revenant');
is('the size', brew.block.size, 'Medium');
is('the type', brew.block.type, 'Undead');
is('the alignment', brew.block.alignment, 'Chaotic Evil');
is('armour class, past the bracket after it', brew.block.acValue, 16);
is('hit points', brew.block.hpValue, 114);
is('the walking speed', brew.block.speeds.walk, 30);
is('the flying speed', brew.block.speeds.fly, 40);
is('and that it hovers', brew.block.speeds.hover, true);
/* Each cell holds the score and the modifier it implies — "18 (+4)" — and
   taking every number would read the modifiers as scores. */
is('the ability scores out of a markdown table',
  S.ABILITIES.map((a) => brew.block.abilities[a]).join(' '), '18 14 20 9 12 16');
is('the proficiency bonus', brew.block.proficiencyBonus, 3);
is('the saving throws', brew.block.saves.join(','), 'con,wis');
is('the skills', Object.keys(brew.block.skills).sort().join(','), 'perception,stealth');
is('a skill at plain proficiency', brew.block.skills['stealth'], 'proficient');
is('resistances', brew.block.resistances.join(', '), 'Cold, Necrotic');
is('immunities', brew.block.damageImmunities.join(', '), 'Poison');
is('darkvision', brew.block.senses.darkvision, 60);
is('languages', brew.block.languages.join(', '), 'Common, Abyssal');

console.log('\n--- and the prose under it ---');
is('the trait', brew.block.entries.trait.map((e) => e.name).join(', '), 'Regeneration');
/* Homebrewery puts "### Actions" hard against the trait above it, with no
   blank line, so the heading has to be found inside a paragraph. */
is('the actions, past a heading with no blank line before it',
  brew.block.entries.action.filter((e) => S.kindOf(e) === 'action').map((e) => e.name).join(', '),
  'Multiattack, Ashen Claw');
is('and the reaction, filed as one',
  brew.block.entries.action.filter((e) => S.kindOf(e) === 'reaction').map((e) => e.name).join(', '),
  'Ember Riposte');
is('with its text intact',
  brew.block.entries.action[1]?.text.startsWith('Melee Attack Roll: +7'), true);
is('it says what it read', brew.report.took.some((t) => t.includes('Armor Class 16')), true);
is('including the rating the block claims',
  brew.report.took.some((t) => t.includes('CR 7')), true);

console.log('\n--- what does not add up ---');
is('dice average out', diceAverage('12d8 + 60'), 114);
is('and cope with no modifier', diceAverage('4d8'), 18);
is('and with a negative one', diceAverage('1d4 - 2'), 1);
is('nonsense gives nothing', diceAverage('no dice here'), null);

const wrongHp = parseStatBlock(BREW.replace('114 (12d8 + 60)', '141 (12d8 + 60)'));
is('hit points that disagree with their own dice are flagged',
  wrongHp.report.unsure.some((u) => u.includes('averages 114')), true);

is('hit points with a thousands comma',
  parseStatBlock(BREW.replace('114 (12d8 + 60)', '1,050 (100d10 + 500)')).block.hpValue, 1050);

const wrongHit = parseStatBlock(BREW.replace('+7, reach 10 ft.', '+27, reach 10 ft.'));
is('an attack bonus these scores cannot reach is flagged',
  wrongHit.report.unsure.some((u) => u.includes('does not follow')), true);

const noPb = parseStatBlock(BREW.replace('> - **Proficiency Bonus** +3', ''));
is('a missing proficiency bonus is taken from the rating', noPb.block.proficiencyBonus, 3);
is('and it says it did so', noPb.report.unsure.some((u) => u.includes('CR 7 implies')), true);

const bare2 = parseStatBlock('Thing\nArmor Class 12\nHit Points 9\nSTR 10 DEX 10 CON 10 INT 10 WIS 10 CHA 10\nChallenge 1');
is('what is not there is reported missing',
  bare2.report.missing.some((m) => m.includes('Speed')), true);

console.log('\n--- the ability line, the other way round ---');
const inline = parseStatBlock([
  'Thing', 'Large Beast, Unaligned', 'Armor Class 14', 'Hit Points 50 (6d10 + 17)',
  'STR 19 (+4) DEX 12 (+1) CON 17 (+3) INT 3 (-4) WIS 12 (+1) CHA 7 (-2)',
  'Challenge 3',
].join('\n'));
is('scores beside their names, not above them',
  S.ABILITIES.map((a) => inline.block.abilities[a]).join(' '), '19 12 17 3 12 7');

console.log('\n--- the shape optical recognition gives back ---');
/* One line per line of the picture, no blank lines anywhere, and a sentence
   that ran past the edge continued on the next line. This is verbatim what
   came off a rendered block. */
const OCR = [
  'OWLBEAR',
  'Large Monstrosity, Unaligned',
  'Armor Class 13',
  'Initiative +1 (11)',
  'Hit Points 59 (7d10 + 21)',
  'Speed 40 ft., Climb 40 ft.',
  'STR DEX CON INT wis CHA',
  '20 (+5) 12 (+1) 17(+3) 3(4) 12(+1) 7(2)',
  'Skills Perception +5',
  'Senses Darkvision 60 ft., passive Perception 15',
  'Languages \u2014',
  'Challenge 1 (200 XP)',
  'Proficiency Bonus +2',
  'ACTIONS',
  'Multiattack. The owlbear makes two Rend attacks.',
  'Rend. Melee Attack Roll: +7, reach 5 ft. Hit: 14 (2d8 + 5)',
  'Slashing damage.',
].join('\n');

const ocr = parseStatBlock(OCR);
is('the numbers survive cramped spacing',
  S.ABILITIES.map((a) => ocr.block.abilities[a]).join(' '), '20 12 17 3 12 7');
is('armour class', ocr.block.acValue, 13);
is('hit points', ocr.block.hpValue, 59);
is('both actions are found without a blank line between them',
  ocr.block.entries.action.map((e) => e.name).join(', '), 'Multiattack, Rend');
/* The line that ran past the edge belongs to the action above it, not to one
   of its own. */
is('and a wrapped line is put back on the end of its sentence',
  ocr.block.entries.action[1]?.text.endsWith('Slashing damage.'), true);
is('nothing was filed as a trait', ocr.block.entries.trait.length, 0);

console.log('\n--- ability scores the way pictures give them back ---');
/* A real upload: a Homebrewery 2024 block whose ability table is set in small
   capitals. Recognition glued Constitution to its score — "CoN22" — and the
   label lost its word boundary, so all six scores were thrown away while the
   saves, read off the same rows, came through. */
const lich = parseStatBlock(readFileSync(new URL('./fixtures/lich-king-ocr.txt', import.meta.url), 'utf8'));
is('a label glued to its score is still read',
  S.ABILITIES.map((a) => lich.block.abilities[a]).join(' '), '24 18 22 16 18 20');
is('- and nothing is missing', lich.report.missing.join('; '), '');
is('- the saves still come off the table', lich.block.saves.join(','), 'str,wis,cha');
is('- and the small-capital title reads as a name', lich.block.name, 'Lich King');

const table = (rows: string[]) => parseStatBlock([
  'Thing', 'Medium Beast, Unaligned', 'Armor Class 12', 'Hit Points 20 (3d8 + 6)', ...rows,
  'Challenge 1', 'ACTIONS', 'Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.',
].join('\n'));
const scores = (r: ReturnType<typeof parseStatBlock>) => S.ABILITIES.map((a) => r.block.abilities[a]).join(' ');

/* One unreadable label used to cost the other five. */
const damaged = table(['STR 24 +7 +14 Dex 18 +4 +4 C@N 22 +6 +6', 'INT 16 +3 +3 Wis 18 +4 +11 CHA 20 +5 +12']);
is('five readable scores are kept when one label is not', scores(damaged), '24 18 10 16 18 20');
is('- and only the one that was lost is reported',
  damaged.report.missing.filter((m) => /score/i.test(m)).join('; '), 'Constitution score');
is('a block with no table at all still reports the scores missing',
  table(['Its Strength is legendary.']).report.missing.includes('Ability scores'), true);

/* A two-column crop hands the table back in halves, sometimes twice. */
const halves = table(['STR DEX CON', '', '20 (+5) 10 (+0) 19 (+4)', 'Languages —', 'INT WIS', '2 (4) 12 (+1)', '', 'INT wis CHA', '2 (4)  12(+1) 5-3)']);
is('a table split three and three is read by position', scores(halves), '20 10 19 2 12 5');

/* "20(+5 3(4)": a bracket left open must not swallow the next score. */
is('an unclosed bracket does not take the next score with it',
  scores(table(['STR DEX CON INT wis CHA', '', '22 (+6) 9(1) 20(+5 3(4) 11(+0) 1(5)'])), '22 9 20 3 11 1');
is('- nor does one that lost its minus sign',
  scores(table(['STR DEX CON INT wis CHA', '1(-5) 20(+5 10(+0) 6(2) 12(+1) 6(2)'])), '1 20 10 6 12 6');

/* Scores beside their labels on one line are not a row of labels with the
   scores below: the numbers on the next lines belong to something else. */
is('scores on the label line are not read from the lines under it',
  scores(table(['STR 9 DEX 14 CON 11 INT 17 WIS 12 CHA 11', 'Senses darkvision 60 ft., passive Perception 11 12 13 14 15'])),
  '9 14 11 17 12 11');

/* Small capitals come back with a letter doubled into a lower-case copy of
   itself — every one of these is verbatim from a picture of a Homebrewery
   2024 block — and I, O and S come back as their look-alikes. */
is('small-capital labels doubled by recognition are still labels',
  scores(table(['STR10 +0 +0 DEXx15 +2 +2 COoN 11 +0 +0', 'INT 13 +1 +1 WiIs15 +2 +2 CHA14 +2 +2'])), '10 15 11 13 15 14');
is('- and a three-times I as well',
  scores(table(['STR 10 +0 +0 DEX 15 +2 +2 CON16 +3 +3', 'INT 15 +2 +5 WIiIs20 +5 +8 CHA 12 +1 +4'])), '10 15 16 15 20 12');
is('look-alikes for I, O and S',
  scores(table(['5TR 10 +0 +0 DEX 15 +2 +2 C0N 16 +3 +3', '1NT 15 +2 +2 Wl5 20 +5 +5 CHA 12 +1 +1'])), '10 15 16 15 20 12');
is('a lower-case label is still a label', scores(table(['str 8 dex 14 con 11 int 5 wis 12 cha 6'])), '8 14 11 5 12 6');

/* The modifier printed beside a score is a check digit. Recognition reads
   the two thin 1s of 11 as one; the +0 beside it says it was 10 or 11. */
const eleven = table(['STR 10 +0 +0 DEX 16 +3 +3 CON 10 +0 +0', 'INT 1 +0 +0 WIS 10 +0 +2 CHA 16 +3 +5']);
is('a score that lost a digit is put back by its modifier', scores(eleven), '10 16 10 11 10 16');
is('- and the correction is reported', eleven.report.unsure.some((u) => /Intelligence read as 1, but beside \+0 it is 11/.test(u)), true);
is('a score that agrees with its modifier is left alone',
  scores(table(['STR 1 -5 -5 DEX 20 +5 +5 CON 10 +0 +0', 'INT 6 -2 -2 WIS 12 +1 +1 CHA 6 -2 -2'])), '1 20 10 6 12 6');
is('a score that its modifier and its save both contradict is outvoted',
  scores(table(['STR 18 +8 +8 DEX 15 +2 +2 CON 10 +0 +0', 'INT 6 -2 -2 WIS 12 +1 +1 CHA 6 -2 -2'])), '26 15 10 6 12 6');

/* Small screenshots: the bracket after a score is read as more digits, and
   a cell can be lost outright. Each cell ends on its bracket, so one that
   cannot be read costs that score and no other. */
is('a bracket read as digits still gives the score',
  scores(table(['STR DEX CON INT WIS CHA', '23(+6) 18(+4) 21(+s) 1542) 16(+3)  20(+5)'])), '23 18 21 15 16 20');
is('an 8 that lost "(-" is not an 81', scores(table(['STR DEX CON INT wis CHA', '21 (+5) 81) 17(+3) 6(2) 10 (+0) 8(1)'])), '21 8 17 6 10 8');
const lostCell = table(['STR DEX CON INT WIS CHA', '16(4+3) 1542) 15(+2) 91) n@#o)  14(+2)']);
is('an unreadable cell costs only its own score', scores(lostCell), '16 15 15 9 10 14');
is('- which is reported by name', lostCell.report.missing.filter((m) => /score/i.test(m)).join('; '), 'Wisdom score');
is('a cell read as 0 is a lost score, not a score of 0',
  scores(table(['STR DEX CON INT WIS CHA', '10(+0) 15(+2) M0) 13(+1) 15(+2) 14(+2)'])).split(' ')[2], '10');
is('nor is one whose digits start with a 0',
  table(['STR DEX CON', '10 (+0) 10(+0) 10 (+0)', 'INT wis CHA', '060) 1040) 1060)']).block.abilities.int, 10);

/* Old-style figures draw a zero as an o. */
is('an o beside digits is a zero', normalize('unleashes frost in a 6o-foot cone, range 200/o ft.'),
  'unleashes frost in a 60-foot cone, range 200/0 ft.');
is('- and an o where a rating goes', normalize('Challenge o (10 XP)'), 'Challenge 0 (10 XP)');
is('- but not one inside a word', normalize('the 1on1 duel, Go 5 squares'), 'the 1on1 duel, Go 5 squares');

console.log('\n--- what is not an ability score ---');
/* Found by an adversarial review of the reader. Each of these used to come
   back as an ability score with nothing said about it. */
const vertical = table([
  'STR', '27 (+8)', 'DEX', '10 (+0)', 'CON', '25 (+7)', 'INT', '16 (+3)', 'WIS', '13 (+1)', 'CHA', '21 (+5)',
  'Saving Throws DEX +6, CON +13, WIS +7, CHA +11',
]);
is('one label to a line, the score under it, is read (a D&D Beyond copy)', scores(vertical), '27 10 25 16 13 21');
const lostWithSaves = table(['STR DEX CON INT WIS CHA', '9(-1) 14(+2) 11(+0) 17(+3) n@#o) 11(+0)', 'Saving Throws Int +6, Wis +4']);
is('a lost cell is not filled from the Saving Throws line', scores(lostWithSaves), '9 14 11 17 10 11');
is('- it is reported missing instead',
  lostWithSaves.report.missing.filter((m) => /score/i.test(m)).join('; '), 'Wisdom score');
is('nor from a Skills line', table(['STR DEX CON INT WIS CHA', '9(-1) 14(+2) ME) 17(+3) 12(+1) 11(+0)', 'Skills Con +4']).block.abilities.con, 10);
is('a score that is gone comes back from its modifier: "WIS +1 +3"',
  table(['STR 10 +0 +0 DEX 12 +1 +1 CON 14 +2 +2', 'INT 10 +0 +0 WIS +1 +3 CHA 14 +2 +4']).block.abilities.wis, 12);
const prose = table(['STR DEX CON INT WIS CHA', '18(+4) 12(+1) 14(+2) ME) ME) 11(+0)',
  'Clash of Wills (Recharge 5–6). Intelligence-based checks against it take a 2 penalty.']);
is('prose naming an ability is not its score', scores(prose), '18 12 14 10 10 11');
is('- the two unread scores are reported',
  prose.report.missing.filter((m) => /score/i.test(m)).join('; '), 'Intelligence score; Wisdom score');
is('modifiers wrapped onto the line under the scores',
  scores(table(['STR DEX CON INT WIS CHA', '20 12 17 3 12 7', '(+5) (+1) (+3) (-4) (+1) (-2)'])), '20 12 17 3 12 7');
const contradicts = table(['STR 16 +4 +6 DEX 12 +1 +1 CON 14 +2 +2', 'INT 10 +0 +0 WIS 12 +1 +1 CHA 8 -1 -1']);
is('- and it is reported',
  contradicts.report.unsure[0], 'Strength read as 16, but beside +4 it is 18');

console.log('\n--- names the way pictures give them back ---');
const named = (top: string[]) => parseStatBlock([...top, 'Large Construct, Unaligned', 'Armor Class 17',
  'Hit Points 102 (10d10 + 50)', 'STR 22 DEX 9 CON 20 INT 3 WIS 11 CHA 1', 'Challenge 4'].join('\n')).block.name;
is('quote marks on a line of their own are not the name', named(['n" "', 'THE DEMOGORGON']), 'The Demogorgon');
is('a mark read off the frame is not part of the name', named(['DIRT-UNDER-NAILS ee']), 'Dirt-Under-Nails');
is('a name that wraps onto a second line is put back together',
  named(['Booyahg Slave of the Great', 'Old One']), 'Booyahg Slave of the Great Old One');
is('a name in mixed case on purpose is left alone', named(['MacLeod the Bold']), 'MacLeod the Bold');
is('small capitals read as a capital word beside a title-case one', named(['Drow GUARD']), 'Drow Guard');
is('- and as a capital word with one small letter in it', named(['HAzLIK']), 'Hazlik');
is('- and the same, hyphenated', named(['DIrT-UNDER-NAILS']), 'Dirt-Under-Nails');
is('a Roman numeral is not small capitals', named(['Gnoll Pack Lord II']), 'Gnoll Pack Lord II');
is('- and keeps its capitals in a title set in capitals', named(['GNOLL PACK LORD II']), 'Gnoll Pack Lord II');
is('a decorated border read as a short word is not the name', named(['ssa', 'ALYXIAN THE CALLOUS']), 'Alyxian the Callous');
is('- nor is one with a bracket on it', named(['eee]', 'COMMONER']), 'Commoner');
const noTitle = parseStatBlock(['Huge Beast, Unaligned', 'Armor Class15', 'Hit Points 68 (8d12 + 16)', 'Speed 30 ft.',
  'STR DEX CON INT WIS CHA', '19 (+4) 11 (+0) 15 (+2) 2(-4) 12 (+1) 5(-3)'].join('\n'));
is('an armour class glued to its number is not taken for the name', noTitle.block.name, 'Monster');
is('- the name is reported missing instead', noTitle.report.missing.includes('Name'), true);
is('- and the armour class is still read', noTitle.block.acValue, 15);
is('- and so is the size line, when it is the first line there is', `${noTitle.block.size} ${noTitle.block.type}`, 'Huge Beast');
is('a short code name is a name', named(['X01']), 'X01');
is('two letters read off the frame above the title are not the name', named(['Xe', 'BEARDED DEVIL']), 'Bearded Devil');
is('- nor is a stray "Of", which would have been joined on', named(['of', 'Kettlesteam the Kenku']), 'Kettlesteam the Kenku');
is('- nor a few short words in small letters', named(['mm, mee', 'SCREAMING DEVILKIN']), 'Screaming Devilkin');
is('- and so is one with a hyphen', named(['K-9']), 'K-9');
is('- and a two-letter one in quotes', named(['"Oz"']), '"Oz"');
is('a first word beginning "Ee" is a word', named(['Eel Swarm']), 'Eel Swarm');
is('an epithet under the name is not part of it', named(['Strahd von Zarovich', 'Lord of Barovia']), 'Strahd von Zarovich');
is('a rule read as a line of E’s under the name is not part of it', named(['Lich King', 'Eee']), 'Lich King');
is('an acronym is not small capitals', named(['UFO Pilot']), 'UFO Pilot');
is('- nor is a possessive one', named(["The DM's Darling"]), "The DM's Darling");
is('a short name typed in small letters is still a name', named(['imp']), 'imp');
is('a letter outside the Latin alphabet is not a mark', named(['Project Ω']), 'Project Ω');
is('an o inside a word is not a zero', normalize('H2O Elemental'), 'H2O Elemental');
is('a rule read in front of the title is not part of it',
  named(['EE EEEEEEE–E–E–_–_–_mms "THE DEMOGORGON"']), '"The Demogorgon"');

/* "Hit:" and "Failure:" open clauses. Requiring a full stop after the name is
   what stops half an attack line becoming an action of its own. */
const clauses = parseStatBlock([
  'Thing', 'Medium Beast, Unaligned', 'Armor Class 12', 'Hit Points 20 (3d8 + 6)',
  'STR 10 DEX 10 CON 10 INT 10 WIS 10 CHA 10', 'Challenge 1', 'ACTIONS',
  'Bite. Melee Attack Roll: +4, reach 5 ft.',
  'Hit: 5 (1d6 + 2) Piercing damage.',
  'Breath. Dexterity Saving Throw: DC 12.',
  'Failure: 7 (2d6) Fire damage.',
  'Success: Half damage.',
].join('\n'));
is('a clause does not become an action of its own',
  clauses.block.entries.action.map((e) => e.name).join(', '), 'Bite, Breath');
is('it stays with the action it belongs to',
  clauses.block.entries.action[0]?.text.includes('Hit: 5 (1d6 + 2)'), true);

console.log('\n--- finding the gutter between two columns ---');
/* The failure this exists for: a two-column block read as one page comes back
   with every line welded to the line beside it — "Armor Class 16 Arcane
   Lance. Ranged Attack Roll: +8" — and nothing downstream can unpick that. */
const WIDTH = 400;
const HEIGHT = 100;
/* Text, not solid blocks: a row through a line of writing catches letter
   strokes and misses the gaps between them, which is what tells it apart from
   a ruled line, and the lines have space between them. `rules` draws those
   ruled lines, right across the page. */
const page = (
  bands: readonly (readonly [number, number])[], rules: readonly number[] = [],
): { width: number; height: number; data: number[] } => {
  const data = new Array<number>(WIDTH * HEIGHT * 4).fill(255);
  const mark = (x: number, y: number): void => {
    const i = (y * WIDTH + x) * 4;
    data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 255;
  };
  for (const [from, to] of bands) {
    for (let y = 0; y < HEIGHT; y++) if (y % 10 < 6) for (let x = from; x < to; x += 3) mark(x, y);
  }
  for (const y of rules) for (let x = 0; x < WIDTH; x++) mark(x, y);
  return { width: WIDTH, height: HEIGHT, data };
};

const twoCols = gutter(page([[20, 180], [220, 380]]));
is('two columns are found', Boolean(twoCols), true);
is('and the cut lands between them',
  twoCols ? twoCols.start >= 180 && twoCols.end <= 220 : false, true);

/* The one that broke the Death Warden. A single rule under the title spans
   both columns, and counted as ink it leaves no empty band anywhere. */
const ruled = gutter(page([[20, 180], [220, 380]], [0, 4, 8]));
is('a rule drawn across both columns does not hide the gutter', Boolean(ruled), true);
is('and the cut is in the same place',
  ruled ? ruled.start >= 180 && ruled.end <= 220 : false, true);

is('one column is left alone', gutter(page([[20, 380]])), null);
is('a page with a wide margin is still one column', gutter(page([[120, 280]])), null);
/* A word-width gap is not a gutter. Without a minimum width every space
   between two words would be a column boundary. */
is('a hairline gap is not a gutter', gutter(page([[20, 199], [201, 380]])), null);
/* Nearly all the ink on one side means the quiet strip is white space inside
   one column, not a division into two. */
is('a thin strip beside a block of text is not a second column',
  gutter(page([[20, 270], [285, 295]])), null);
is('a blank page has no gutter', gutter(page([])), null);

/* This app's own two-column export is lopsided on purpose: the name, the
   defences, the ability table and the traits are all pinned into the left
   column, so a small creature leaves the right one thin. A plain even-ink
   test refused to split one export in six. */
/* Text down the full height on the left, a few lines on the right — which
   is what a small creature's export looks like once the name, the defences,
   the ability table and the traits are all in column one. */
const uneven = (): { width: number; height: number; data: number[] } => {
  const data = new Array<number>(WIDTH * HEIGHT * 4).fill(255);
  const mark = (x: number, y: number): void => {
    const i = (y * WIDTH + x) * 4;
    data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 255;
  };
  for (let y = 0; y < HEIGHT; y++) for (let x = 20; x < 180; x += 3) mark(x, y);
  for (let y = 0; y < HEIGHT / 8; y++) for (let x = 220; x < 380; x += 3) mark(x, y);
  return { width: WIDTH, height: HEIGHT, data };
};
const lopsided = gutter(uneven());
is('a thin but real second column is split', Boolean(lopsided), true);
is('- and the cut is between them',
  lopsided ? lopsided.start >= 180 && lopsided.end <= 220 : false, true);
/* The floor that stops that becoming a licence. A scrollbar, a page-number
   rail or a margin note is not a column. */
is('a hairline strip is still not a column',
  gutter(page([[20, 270], [285, 295]])), null);

console.log('\n--- more than two columns ---');
is('one cut where there is one', gutters(page([[20, 180], [220, 380]])).length, 1);
is('two cuts where there are three columns',
  gutters(page([[10, 120], [150, 250], [280, 390]])).length, 2);
is('and none at all on a single column', gutters(page([[20, 380]])).length, 0);
/* A second cut found to the LEFT of the first. The edges used to be taken in
   the order the cuts were found, so the left strip was searched again and the
   same cut came back twice — and the page between them was read twice, once
   as a column of negative width. */
const leftward = gutters(page([[10, 120], [150, 255], [290, 390]]));
is('a cut found left of the first is not found twice', leftward.length, 2);
is('- and the cuts come back in order across the page',
  leftward.every((c, i) => i === 0 || c.start > leftward[i - 1]!.end), true);
/* The first cut is still found by the old rule, in the middle of the page,
   so nothing that reads as one column today starts being split in two. */
is('a wide margin is still not a column', gutters(page([[120, 280]])).length, 0);

/* Two lines on the right whose word gap lines up: a gap, not a third column. */
const shortRight = page([[10, 190]]);
for (let y = 0; y < 16; y++) {
  if (y % 10 >= 6) continue;
  for (let x = 210; x < 390; x += 3) {
    if (x >= 290 && x < 302) continue;
    const i = (y * WIDTH + x) * 4;
    shortRight.data[i] = 0; shortRight.data[i + 1] = 0; shortRight.data[i + 2] = 0;
  }
}
is('a short column is not cut at a word gap', gutters(shortRight).length, 1);

console.log('\n--- the picture cleaned before it is read ---');
const paperOf = (rgb: readonly [number, number, number]) => {
  const p = page([[20, 180], [220, 380]]);
  for (let i = 0; i < p.data.length; i += 4) {
    if (p.data[i] === 255) { p.data[i] = rgb[0]; p.data[i + 1] = rgb[1]; p.data[i + 2] = rgb[2]; }
  }
  return p;
};
const ruledPage = paperOf([255, 255, 255]);
for (let y = 46; y < 49; y++) for (let x = 20; x < 180; x++) ruledPage.data[(y * WIDTH + x) * 4] = 0;
inkOnly(ruledPage);
is('a rule between sections is erased', ruledPage.data[(47 * WIDTH + 100) * 4], 255);
is('- and the writing beside it stays', ruledPage.data[(42 * WIDTH + 20) * 4]! < 160, true);
const greyPaper = paperOf([150, 150, 150]);
is('grey paper hides the gutter from a fixed grey', gutter(greyPaper), null);
inkOnly(greyPaper);
is('- and measured against the paper it is found', Boolean(gutter(greyPaper)), true);

/* A title bar is rows of ink, as a divider is, with the writing on it. */
const barred = paperOf([255, 255, 255]);
for (let y = 0; y < 30; y++) {
  for (let x = 20; x < 380; x++) {
    const isWriting = y >= 10 && y < 16 && x % 3 === 0;
    barred.data.fill(isWriting ? 255 : 60, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
  }
}
inkOnly(barred);
is('white writing on a dark bar comes back as ink', barred.data[(12 * WIDTH + 201) * 4]! < 160, true);
is('- and the bar itself as paper', barred.data[(12 * WIDTH + 200) * 4]! > 200, true);

/* A page with some rows of pixels filled in, and what is left on it once it is cleaned. */
type Patch = readonly [
  left: number, right: number, top: number, bottom: number, shade: number, blue?: number,
];
const cleaned = (writing: boolean, ...patches: Patch[]) => {
  const p = page(writing ? [[20, 380]] : []);
  for (const [left, right, top, bottom, shade, blue = shade] of patches) {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) p.data.splice((y * WIDTH + x) * 4, 4, shade, shade, blue, 255);
    }
  }
  return inkOf(p);
};
const inkOf = (p: ReturnType<typeof page>) => {
  inkOnly(p);
  return (x: number, y: number): 'ink' | 'paper' => (p.data[(y * WIDTH + x) * 4]! < 160 ? 'ink' : 'paper');
};
/* Every other row of a table is shaded, and so are the title bars over single lines. */
const striped = cleaned(true, [20, 380, 0, 17, 200], [20, 380, 30, 47, 200]);
is('writing between two shaded bars stays', `${striped(20, 23)}, ${striped(22, 23)}`, 'ink, paper');
const touching = cleaned(false, [20, 380, 10, 34, 60], [20, 380, 34, 58, 190], [200, 240, 42, 48, 0]);
is('writing on the second of two bars that touch stays', `${touching(210, 45)}, ${touching(100, 45)}`, 'ink, paper');
const framed = cleaned(true, [20, 200, 0, 30, 60], [20, 26, 0, 92, 60], [20, 200, 62, 92, 60]);
is('so does writing in a frame with heavy bars', `${framed(110, 43)}, ${framed(111, 43)}`, 'ink, paper');
const art = cleaned(false, ...Array.from({ length: 360 }, (_, i): Patch => [20 + i, 21 + i, 20, 50, (i % 4) * 40]));
is('a patch of many colours is erased, not read', [22, 23, 24, 25].map((x) => art(x, 35)).join(),
  'paper,paper,paper,paper');
is('bold letters that touch are no bar', cleaned(false, [100, 160, 40, 51, 0])(130, 45), 'ink');
is('nor is a long word a divider in a small picture', cleaned(false, [100, 200, 40, 47, 0])(150, 43), 'ink');
const marked = cleaned(false, [100, 130, 40, 52, 255, 0], [110, 112, 44, 48, 20]);
is('a yellow highlighter stays light around its writing',
  `${marked(111, 46)}, ${marked(105, 46)}`, 'ink, paper');
is('- which a yellow speck does not', cleaned(false, [100, 101, 40, 52, 255, 0])(100, 46), 'ink');
/* Three columns of pixels in five have a shade of their own, as in small letters. */
const small = (right: number, shade: number, blue: number, ...others: number[]) =>
  cleaned(false, [100, right, 36, 60, shade, blue], ...Array.from({ length: (right - 100) / 5 }, (_, i) =>
    others.map((other, at): Patch => [100 + i * 5 + at, 101 + i * 5 + at, 36, 60, other])).flat());
const long = small(300, 255, 0, 20, 70, 120);
is('- also a long one with little of it showing', `${long(200, 46)}, ${long(204, 46)}`, 'ink, paper');
is('dark letters that touch are no bar', small(180, 20, 20, 70, 110, 150)(104, 46), 'ink');
/* The right side of a photograph is two fifths darker. */
const photo = page([[20, 380]]);
photo.data.forEach((value, i) => {
  if (i % 4 < 3) photo.data[i] = value * (1 - (0.4 * ((i >> 2) % WIDTH)) / WIDTH);
});
const lit = inkOf(photo);
is('writing in the shadow on a photograph stays', `${lit(377, 43)}, ${lit(378, 43)}`, 'ink, paper');
const panel = cleaned(false, [240, 400, 0, 100, 150], [300, 303, 40, 48, 255]);
is('a grey panel is no shadow, and its white writing stays',
  `${panel(301, 44)}, ${panel(320, 44)}`, 'ink, paper');
const tall = { width: WIDTH, height: 800, data: new Array<number>(WIDTH * 800 * 4).fill(255) };
tall.data.fill(200, 0, WIDTH * 60 * 4);
tall.data.fill(255, (30 * WIDTH + 200) * 4, (30 * WIDTH + 203) * 4);
inkOnly(tall);
is('nor is a title band on a tall page', tall.data[(30 * WIDTH + 201) * 4]! < 220, true);

/* The gap inside an ability table, on a picture of nothing but the top. */
const topOnly = page([[20, 240]]);
for (let y = 60; y < 90; y++) {
  if (y % 10 >= 6) continue;
  for (let x = 260; x < 380; x += 3) {
    topOnly.data.fill(0, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
  }
}
is('a table is not cut in two at its own gap', gutters(topOnly).length, 0);
/* Five lines on the right that stand level with none on the left, under a title that is on the left alone. */
const shortColumn = page([[20, 180]]);
for (let y = 34; y < 84; y++) {
  for (let x = 220; x < 380 && y % 10 >= 4; x += 3) {
    shortColumn.data.fill(0, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
  }
}
is('a short column beside a long one is cut from it', gutters(shortColumn).length, 1);

console.log('\n--- what recognition gets wrong, put right ---');
is('a one drawn as a stroke', repairMisreads('Armor Class |7\nHit Points [50 (20d10 + 40)'),
  'Armor Class 17\nHit Points 150 (20d10 + 40)');
is('a six read as é in dice', repairMisreads('Hit: 5 (1dé + 2) Bludgeoning damage.'), 'Hit: 5 (1d6 + 2) Bludgeoning damage.');
is('ones as strokes in the ability row', repairMisreads('9 (-1) 14 (+2) Il (+0) 17 (+3)'), '9 (-1) 14 (+2) 11 (+0) 17 (+3)');
is('- and in one with saves', repairMisreads('Str 16 +3 +| Dex 1| +0 =|'), 'Str 16 +3 +1 Dex 11 +0 =1');
is('a frame bar beside words stays', repairMisreads('| Damage Vulnerabilities Fire |'), '| Damage Vulnerabilities Fire |');
is('a plus read as a four', repairMisreads('Melee Attack Roll: 49, reach 15 ft.\nSkills Perception 46'),
  'Melee Attack Roll: +9, reach 15 ft.\nSkills Perception +6');
is('- but forty feet are left alone', repairMisreads('within 30 feet (40 ft. if flying)'), 'within 30 feet (40 ft. if flying)');
is('a full stop read as a comma after a name', repairMisreads('Dreadful Glare, Wisdom Saving Throw: DC 17'),
  'Dreadful Glare. Wisdom Saving Throw: DC 17');

console.log('\n--- and what the reader puts right itself ---');
const slips = parseStatBlock([
  'Lich', 'Medlum Undead, Lawfi Evil', 'Armor Class 20', 'Hit Points 315 (42d8 + 126)', 'Speed 30 ft.',
  'STR DEX CON INT WIS CHA', '11 (+0) 16 (+3) 16 (+3) 21 (+5) 14 (+2) 16 (+3)', 'Challenge 21 (33,000 XP)',
  'Spider Climb. The lich can climb difficult surfaces, including along ceilings.',
  'Legendary Resistance (3/Day, or 4/Day in Lair). If the lich fails a saving throw, it can choose',
  'to succeed instead.',
  'ACTIONS',
  'Muitiattack. The lich makes three Paralyzing Touch attacks against one or two creatures,',
  'Paralyzing Touch. Melee Attack Roll: +12, reach 5 ft. Hit: 15 (3d6 + 5) Cold damage.',
].join('\n')).block;
is('an entry after a full stop read as a comma', slips.entries.action[1]?.name, 'Paralyzing Touch');
const kept = parseStatBlock([
  'Mind Flayer', 'Medium Aberration, Lawful Evil', 'Armor Class 15', 'Hit Points 71 (13d8 + 13)', 'Speed 30 ft.',
  'STR DEX CON INT WIS CHA', '11 (+0) 12 (+1) 12 (+1) 19 (+4) 17 (+3) 17 (+3)', 'Challenge 7 (2,900 XP)',
  'Degeneration. Each creature that starts its turn within 10 feet of the flayer loses 5 hit points.',
  'Bounce. The flayer leaps 20 feet.',
  'Spelicasting. The flayer casts Detect Thoughts.',
  'ACTIONS',
  'Muitiattack. The flayer makes two Tentacles attacks.',
  'Tentacles. Melee Attack Roll: +7, reach 5 ft. Hit: 15 (2d10 + 4) Psychic damage.',
  'Ice Wall. The flayer raises a wall of ice.',
].join('\n')).block;
is('an l read as an i is put back, and a real name a letter from a common one stays',
  [...kept.entries.trait, ...kept.entries.action].map((e) => e.name).join(', '),
  'Degeneration, Bounce, Spellcasting, Multiattack, Tentacles, Ice Wall');
is('a name with a long bracket is still a name',
  slips.entries.trait.map((e) => e.name).join(', '), 'Spider Climb, Legendary Resistance (3/Day, or 4/Day in Lair)');
is('size, type and alignment a letter or two out', S.metaText(slips), 'Medium Undead, Lawful Evil');
is('hit points that lost a digit come back from their dice',
  parseStatBlock(BREW.replace('114 (12d8 + 60)', '14 (12d8 + 60)')).block.hpValue, 114);
is('- and a typed total that disagrees is only flagged', wrongHp.block.hpValue, 141);


console.log('\n--- the terser house style, as recognition gives it back ---');
/* A real block that read as almost nothing. Every line below is a different
   thing the parser had never met: labels run together with their numbers,
   saves living in the ability table, damage and condition immunities sharing
   one line, a heading mangled by small capitals, and sentences wrapping
   mid-phrase onto lines that look exactly like new entries. */
const terse = parseStatBlock([
  'DEATH WARDEN',
  '',
  'Medium Humanoid, Lawful Good',
  '',
  'AC15 Initiative +5 (15)',
  '',
  'HP 142 (19d8 + 57)',
  '',
  'Speed 30 ft.',
  '',
  'MOD SAVE MOD SAVE',
  '',
  'STR 19 +4 +4 INT 12 +1 +1',
  'DEX 14 +2 +2 wis 16 +3 +6',
  'CON 16 +3 +3 CHA 17 +3 +6',
  '',
  'Skills Perception +9, Persuasion +6',
  '',
  'Resistances Psychic',
  '',
  'Immunities Necrotic, Poison; Charmed, Frightened, Poisoned',
  '',
  'Senses Truesight 60ft; Passive Perception 19',
  '',
  'Languages Common',
  '',
  'CR5 (XP 1,800; PB +3)',
  '',
  'TRAITS',
  '',
  "Warden's Duty. If a creature is killed with the Death Warden's Baleful Scythe, they",
  'cannot be revived via either Revivify or Raise Dead.',
  '',
  'ACTIONS',
  '',
  'Baleful Scythe. Melee Weapon Attack: +7 to hit, Each Creature within 10ft of the Death',
  'Warden. Hit: 12 (2d8+3) Slashing damage and 3 (1d6) Psychic damage.',
  '',
  'Bonus AcTioNns',
  '',
  'Ethereal Stride. The Death Warden teleports to the Ethereal Plane from the Material',
  'Plane or vice versa. If doing so moves into the space of another creature then the',
  'Death Warden is moved to the nearest unoccupied space.',
].join('\n'));
const tb = terse.block;
is('AC15, with no space to find it by', tb.acValue, 15);
is('HP', tb.hpValue, 142);
is('PB out of the challenge line brackets', tb.proficiencyBonus, 3);
is('the ability table reads across two halves',
  ABILITIES.map((a) => tb.abilities[a]).join(' '), '19 14 16 12 16 17');
/* No Saving Throws line anywhere: a save that is not simply the modifier is
   the only thing saying which ones are proficient. */
is('the saves come out of the table', tb.saves.join(','), 'wis,cha');
is('and the ones that match their modifier are left out',
  tb.saves.includes('str'), false);
is('damage immunities take the first half of the line',
  tb.damageImmunities.join(','), 'Necrotic,Poison');
is('and conditions the second', tb.conditionImmunities.join(','), 'Charmed,Frightened,Poisoned');
is('resistances without the word Damage in front', tb.resistances.join(','), 'Psychic');
is('truesight', tb.senses.truesight, 60);
/* "…within 10ft of the Death / Warden. Hit: 12…" is a capitalised word and a
   full stop, and is not an action. */
is('a sentence wrapping mid-phrase does not start an entry',
  tb.entries.action.map((e) => e.name).join(' | '), 'Baleful Scythe | Ethereal Stride');
is('nor does the second one', tb.entries.action.some((e) => /^Plane/.test(e.name)), false);
is('the trait survived its own wrap', tb.entries.trait.map((e) => e.name).join(','), "Warden's Duty");
/* "BONUS ACTIONS" in small capitals came back as "Bonus AcTioNns". */
is('a heading one letter wrong is still the heading',
  tb.entries.action.find((e) => e.name === 'Ethereal Stride')?.kind, 'bonus');
is('nothing was missing', terse.report.missing.join('; ') || '-', '-');

console.log('\n--- copying a block across, not just the parts that score ---');
/* The point of pasting is that what comes out matches what went in. These are
   the fields that score nothing and were therefore never read. */
const copied = parseStatBlock([
  'JAWSY JESTER',
  'Medium Aberration, Chaotic Evil',
  'AC 17 (natural armor) Initiative +6 (16)',
  'HP 90 (12d8 + 36)',
  'Speed 30 ft.',
  'STR 17 DEX 15 CON 16 INT 8 WIS 12 CHA 16',
  'CR 3 (XP 700; PB +2)',
  '',
  'Bite. Melee Attack Roll: +5 to hit, reach 5 ft. Hit: 12 (2d8+3) Piercing damage.',
  '',
  'LEGENDARY ACTIONS',
  '',
  'The jester can take 2 legendary actions, choosing from the options below.',
  '',
  'Caper. The jester moves up to its speed.',
].join('\n')).block;
/* Recognition hands back a printed name SHOUTING, because it is set in small
   capitals. */
is('a name in capitals is put back into its own case', copied.name, 'Jawsy Jester');
is('the note in brackets after the armour class comes too', copied.acNote, 'natural armor');
/* +6 with Dexterity 15 is four above the +2 the ability alone gives, which
   is a proficiency of +2 counted twice. */
is('initiative is read as the proficiency it implies', copied.initiative, 'expertise');
is('and the hit dice are known to have been printed', copied.showHitDice, true);
is('how many legendary actions a round', copied.legendaryCount, 2);

/* The bracket has to follow the number directly, or the initiative roll would
   be read as the armour the creature is wearing. */
const noNote = parseStatBlock([
  'Goblin', 'Small Humanoid, Neutral Evil', 'AC 13 Initiative +2 (12)', 'HP 7',
  'Speed 30 ft.', 'STR 8 DEX 15 CON 10 INT 10 WIS 8 CHA 8', 'CR 1/4 (XP 50; PB +2)',
  '', 'Scimitar. Melee Attack Roll: +4 to hit. Hit: 5 (1d6 + 2) Slashing damage.',
].join('\n')).block;
is('an initiative roll is not mistaken for an armour note', noNote.acNote, '');
is('and hit points with no dice printed do not grow any', noNote.showHitDice, false);
is('a plain initiative is no proficiency at all', noNote.initiative, 'none');

console.log('\n--- the formats a stat block actually arrives in ---');
const PLAIN = [
  'Goblin Boss', 'Small Humanoid, Neutral Evil',
  'Armor Class 17', 'Hit Points 21 (6d6)', 'Speed 30 ft.',
  'STR 10 DEX 14 CON 10 INT 10 WIS 8 CHA 10',
  'Damage Resistances \u2014',
  'Languages Common, Goblin', 'Challenge 1 (200 XP)', 'Proficiency Bonus +2', '',
  'Scimitar. Melee Attack Roll: +4 to hit. Hit: 5 (1d6 + 2) Slashing damage.',
].join('\n');

/* A non-breaking space is what a PDF, Google Docs, Word and most HTML put
   between a label and its number. The patterns are written with a literal
   space, so every one of them matched nothing. */
const nbsp = parseStatBlock(PLAIN.replace(/ /g, '\u00a0')).block;
is('a block pasted with non-breaking spaces still has an armour class', nbsp.acValue, 17);
is('- and hit points', nbsp.hpValue, 21);
is('- and ability scores',
  ABILITIES.map((a) => nbsp.abilities[a]).join(' '), '10 14 10 10 8 10');

/* Pasted out of a rendered page: every line wrapped in a tag. */
const html = parseStatBlock(PLAIN.split('\n').map((l) => (l ? `<p>${l}</p>` : '')).join('\n')).block;
is('an HTML paste survives its tags', `${html.acValue}/${html.hpValue}`, '17/21');

/* Homebrewery v3 wraps the block in brace tokens and a blockquote gutter.
   The tokens come off, not the lines they sit on — wrapping one action in a
   note is ordinary practice and dropping the line would take the action. */
const brewed = parseStatBlock([
  '{{monster,frame',
  ...PLAIN.split('\n').map((l) => (l ? `> ${l}` : '>')),
  '{{note ***Second Wind.*** The boss regains 7 hit points.}}',
  '}}',
].join('\n'));
is('a Homebrewery paste reads as a stat block', looksLikeStatBlock(brewed.block.name ? PLAIN : ''), true);
is('- with its armour class', brewed.block.acValue, 17);
is('- and the action inside a note is not lost',
  brewed.block.entries.trait.concat(brewed.block.entries.action).some((e) => e.name === 'Second Wind'), true);

/* A dash means the creature has none of whatever this is. Which dash varies
   by who printed it, and comparing against one of the three let the others
   through as a value. */
is('an em dash is an empty field, not a resistance', nbsp.resistances.length, 0);
for (const dash of ['-', '\u2013', '\u2014', 'None']) {
  is(`- and so is "${dash}"`,
    parseStatBlock(PLAIN.replace('Damage Resistances \u2014', `Damage Resistances ${dash}`)).block.resistances.length, 0);
}

/* D&D Beyond puts a label on one line and its value on the next. */
const wrapped2 = parseStatBlock([
  'Mage', 'Medium Humanoid, Neutral', 'Armor Class 15', 'Hit Points 40 (9d8)',
  'Speed 30 ft.', 'STR 9 DEX 14 CON 11 INT 17 WIS 12 CHA 11',
  'Saving Throws', 'Int +6, Wis +4',
  'Challenge 6 (2,300 XP)', 'Proficiency Bonus +3', '',
  'Dagger. Melee Attack Roll: +5 to hit. Hit: 4 (1d4 + 2) Piercing damage.',
].join('\n'));
is('a label alone on its line still finds its value', wrapped2.block.saves.join(','), 'int,wis');
is('"Neutral" alone is True Neutral, and nothing to report',
  `${wrapped2.block.alignment}, ${wrapped2.report.unsure.length}`, 'True Neutral, 0');

/* The picture path: the image exporter lays each paragraph of an entry out
   separately, so a screenshot returns them with no name in front of the
   second — and "At Will:" became an action called At Will. */
const spellList = parseStatBlock([
  'Archmage', 'Medium Humanoid, Neutral', 'Armor Class 12', 'Hit Points 99 (18d8 + 18)',
  'Speed 30 ft.', 'STR 10 DEX 14 CON 12 INT 20 WIS 15 CHA 16',
  'Challenge 12 (8,400 XP)', 'Proficiency Bonus +4', '',
  'ACTIONS', '',
  'Spellcasting. The archmage casts one of the following spells.', '',
  'At Will: Detect Magic, Mage Armor, Light', '',
  '3rd Level (3 slots): Counterspell, Fly', '',
  'Dagger. Melee Attack Roll: +6 to hit. Hit: 4 (1d4 + 2) Piercing damage.',
].join('\n')).block;
is('a spell list does not become two actions of its own',
  spellList.entries.action.map((e) => e.name).join(','), 'Spellcasting,Dagger');
is('- it stays inside the entry it belongs to',
  /At Will/.test(spellList.entries.action[0]?.text ?? ''), true);

/* A line can stop short of the column edge because its author meant it to.

   Homebrew does this constantly: a bare sub-heading over a group of traits
   ("6 Candles"), and an entry whose last line ends on a bracket rather than a
   full stop ("…4 (1d6) Fire damage (included in attack)"). Neither closes a
   sentence, and requiring one swallowed whatever came next — the Candela lost
   Candle Abilities into a heading and Candle of Rebirth into Candle of fury.
   What tells them apart from a wrapped line is width: a wrap stops at the
   column edge, these stop well short of it. */
const candela = parseStatBlock([
  'Candela', 'Medium Undead, Lawful Evil', 'AC 17 Natural armor', 'HP 168 (16d8 + 96)',
  'Speed 30 ft.', 'STR 18 DEX 14 CON 22 INT 12 WIS 16 CHA 18',
  'CR 11 (XP 7,200; PB +4)',
  'Traits',
  '6 Candles',
  'Candle Abilities. The candela begins the battle with 6 burning candles',
  "attached to it. Each candle represents parts of it's supernatural ability.",
  'Candle of pain. While burning, creatures that hit it with melee attacks',
  'take 5 fire damage.',
  'Candle of fury. Attacks the Candela make deal an additional 4 (1d6)',
  'Fire damage (included in attack)',
  'Candle of Rebirth. When the Candela would be reduced to 0 HP, it',
  'instead drops to 1 HP. unless all six candles are extinguish.',
].join('\n')).block;
is('a bare sub-heading does not swallow the trait under it',
  candela.entries.trait.map((e) => e.name).join(', '),
  'Candle Abilities, Candle of pain, Candle of fury, Candle of Rebirth');
is('- and the swallowed one kept its own text',
  /reduced to 0 HP/.test(candela.entries.trait[3]?.text ?? ''), true);
is('- without dragging the next trait in with it',
  /Rebirth/.test(candela.entries.trait[2]?.text ?? ''), false);

/* The guard this replaced was there for a reason: a sentence that wraps
   mid-phrase must not start an entry of its own. A wrapped line runs to the
   column edge, so it still does not. */
const wrapped3 = parseStatBlock([
  'Death Warden', 'Medium Undead, Neutral Evil', 'Armor Class 15', 'Hit Points 90 (12d8 + 36)',
  'Speed 30 ft.', 'STR 16 DEX 12 CON 16 INT 10 WIS 14 CHA 11',
  'Challenge 5 (1,800 XP)', 'Proficiency Bonus +3',
  'ACTIONS',
  'Grave Touch. Melee Attack Roll: +6, reach 5 ft., to a creature within 10ft of the Death',
  'Warden. Hit: 12 (2d8 + 3) Necrotic damage and the target is Frightened of the',
  'Death Warden until the end of its next turn.',
].join('\n')).block;
is('a sentence wrapping onto the creature\u2019s own name starts nothing',
  wrapped3.entries.action.map((e) => e.name).join(', '), 'Grave Touch');

/* A homebrew card: the rating in the title bar, three defences on one line,
   "Spd" for Speed, a drawn rule where the Actions heading should be, and
   every entry name set in bold with the sentence running straight on from it.
   Bold is the first thing a screenshot loses, so there is no full stop to
   find anywhere — this block used to come back with its defences and not one
   trait or action. */
const card = parseStatBlock([
  'FROSTFALLEN CR 15',
  'Large Undead 13,000xp',
  '_ AC 18 (frozen hide), HP 225 (18d10+126), Spd 40ft. climb 20ft.',
  'STR DEX CON INT WIS CHA',
  '22 (+6) 14 (+2) 24 (+7) 5 (-3) 14 (+2) 8 (-1)',
  'Damage Vulnerabilities Fire, Radiant',
  'Languages That which it knew in life.',
  '',
  'Aura of Bitter Cold The Frostfallen radiates a supernatural cold emanation.',
  '',
  'Frozen Flesh The Frostfallen ignores difficult terrain caused by ice or snow.',
  '',
  'Multiattack The Frostfallen makes two Claw attacks and one Bite attack.',
  '',
  'Claw MWA: +10, 10 ft. Hit: 15 (2d8 + 6) slashing damage, plus 5 (1d10) cold damage.',
  '',
  'REACTIONS',
  '',
  'Desperate Clutch Trigger: A creature the Frostfallen can see moves away from it.',
].join('\n')).block;
is('the rating beside the title is not part of the name', card.name, 'Frostfallen');
is('three defences on one line are all three read',
  `${card.acValue}/${card.hpValue}/${card.speeds.walk}`, '18/225/40');
is('- including the one behind the leading rule', card.acNote, 'frozen hide');
is('- and a speed that wrapped onto the next word', card.speeds.climb, 20);
is('a rating in the title bar still sets the proficiency bonus',
  card.proficiencyBonus, 5);
is('a name with no full stop after it still names its entry',
  card.entries.trait.map((e) => e.name).join(', '),
  'Aura of Bitter Cold, Frozen Flesh');
is('attacks under a drawn rule are actions, not traits',
  card.entries.action.map((e) => e.name).join(', '),
  'Multiattack, Claw, Desperate Clutch');
is('- and the attack keeps its damage', /2d8 \+ 6/.test(card.entries.action[1]?.text ?? ''), true);
is('- and the reaction is filed as one',
  card.entries.action.find((e) => e.name === 'Desperate Clutch')?.kind, 'reaction');

console.log('\n--- a block this app printed itself, read back in ---');
/* The strictest case there is: the Monster Maker's own two-column export,
   through the recogniser and back. Nothing here should be lost. */
const own = parseStatBlock([
  'EMPTY SWARM',
  'Large Aberration, Chaotic Evil',
  'Armor Class 15',
  'Initiative +6 (16)',
  'Hit Points 218 (23d10 + 92)',
  'Speed 40 ft.',
  'STR DEX CON INT wis CHA',
  '',
  '20(5) 12+)  18(+4) 18(+4) 14(+2)  6(2)',
  'Saving Throws Con +9, Int +9',
  'Damage Resistances Bludgeoning, Piercing, Slashing, Psychic',
  'Damage Immunities Poison',
  'Condition Immunities Charmed, Frightened, Grappled,',
  'Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned',
  'Senses Blindsight 60 ft., Darkvision 60 ft., passive Perception 12',
  'Languages Telepathy 60 ft.',
  'Challenge 15 (13,000 XP)',
  'Proficiency Bonus +5',
  '',
  'Aura of Emptiness. Constitution Saving Throw: DC 17, any creature that starts its turn nearby.',
  '',
  'Swarm. The swarm can occupy another creature\u2019s space and vice versa.',
  '',
  'ACTIONS',
  '',
  'Multiattack. The swarm makes three Engulfing Grasp or Mind Melting Ray attacks.',
  '',
  'Engulfing Grasp. Melee Attack Roll: +10, reach 5 ft. Hit: 18 (3d8 + 5) Bludgeoning damage.',
  '',
  'LEGENDARY ACTIONS',
  '',
  'The empty swarm can take 2 legendary actions, choosing from the options below.',
  '',
  'Charging Grasp. The swarm can move up to its speed and make an Engulfing Grasp attack.',
].join('\n')).block;
const ownReport = parseStatBlock([
  'Challenge 15 (13,000 XP)', 'Proficiency Bonus +5', '',
  'Aura of Emptiness. Constitution Saving Throw: DC 17.',
].join('\n')).report;

is('the name comes back out of capitals', own.name, 'Empty Swarm');
is('armour class and hit points', `${own.acValue}/${own.hpValue}`, '15/218');
/* Recognition mangles the brackets around the modifiers — "20 (+5)" arrives
   as "20(5)" and "6 (-2)" as "6(2)" — and the scores still have to survive. */
is('the ability scores survive mangled brackets',
  ABILITIES.map((a) => own.abilities[a]).join(' '), '20 12 18 18 14 6');
is('initiative is the proficiency it implies', own.initiative, 'proficient');
is('saves', own.saves.join(','), 'con,int');
is('four resistances', own.resistances.length, 4);
is('and nine condition immunities across a wrapped line',
  own.conditionImmunities.length, 9);
is('both kinds of sight', `${own.senses.blindsight}/${own.senses.darkvision}`, '60/60');
is('telepathy out of the languages line', own.telepathy, 60);
/* Challenge and Proficiency Bonus are neighbours and the order varies, so
   stopping at the first of them left the other at the head of the prose. */
is('the proficiency line does not become part of the first trait',
  own.entries.trait[0]?.name, 'Aura of Emptiness');
is('- and the trait list is otherwise whole',
  own.entries.trait.map((e) => e.name).join(','), 'Aura of Emptiness,Swarm');
is('actions', own.entries.action.map((e) => e.name).join(','), 'Multiattack,Engulfing Grasp');
is('legendary actions, and how many a round',
  `${own.entries.legendary.map((e) => e.name).join(',')} x${own.legendaryCount}`,
  'Charging Grasp x2');
/* The sentence opening a legendary section is the one paragraph meant to have
   no name, so it is not reported as something that could not be filed. */
is('the legendary preamble is not complained about',
  own.entries.legendary.length > 0
  && !parseStatBlock('x').report.unsure.some((u) => /no name in front/.test(u)), true);
is('a block with nothing after its headers still reports cleanly',
  ownReport.missing.includes('Traits and actions'), false);

console.log('\n--- one Immunities line, however it is filled ---');
/* The label the calculator used to want was "Damage Immunities" or "Condition
   Immunities" spelled out. A block that writes one "Immunities" line matched
   neither, and both lists came back empty — so a creature immune to being
   charmed and frightened arrived with nothing in either box. */
const immunities = (line: string) => parseStatBlock([
  'Jawsy Jester', 'Medium Aberration, Chaotic Evil',
  'AC 13', 'HP 90 (12d8 + 36)', 'Speed 30 ft.',
  'STR 17 DEX 11 CON 16 INT 8 WIS 12 CHA 16',
  line,
  'CR 3 (XP 700; PB +2)', '',
  'Bite. Melee Attack Roll: +5 to hit, reach 5 ft. Hit: 12 (2d8+3) Piercing damage.',
].join('\n')).block;

const conditionsOnly = immunities('Immunities Charmed, Frightened');
is('conditions on a bare Immunities line are filed as conditions',
  conditionsOnly.conditionImmunities.join(','), 'Charmed,Frightened');
is('and nothing lands in damage immunities',
  conditionsOnly.damageImmunities.length, 0);

const damageOnly = immunities('Immunities Necrotic, Poison');
is('damage types on the same line go the other way',
  damageOnly.damageImmunities.join(','), 'Necrotic,Poison');
is('and leave the conditions empty', damageOnly.conditionImmunities.length, 0);

const mixed = immunities('Immunities Necrotic, Poison; Charmed, Frightened');
is('a semicolon divides the two', mixed.damageImmunities.join(','), 'Necrotic,Poison');
is('- the second half being the conditions',
  mixed.conditionImmunities.join(','), 'Charmed,Frightened');

/* A block that does name them separately must not be touched by any of it. */
const spelled = parseStatBlock([
  'Lich', 'Medium Undead, Lawful Evil', 'AC 17', 'HP 135 (18d8 + 54)', 'Speed 30 ft.',
  'STR 11 DEX 16 CON 16 INT 20 WIS 14 CHA 16',
  'Damage Immunities Poison',
  'Condition Immunities Charmed, Exhaustion, Frightened, Paralyzed, Poisoned',
  'Challenge 21 (33,000 XP)', '',
  'Paralyzing Touch. Melee Attack Roll: +12 to hit. Hit: 10 (3d6) Cold damage.',
].join('\n')).block;
is('a block that spells both out is left alone',
  `${spelled.damageImmunities.join(',')} / ${spelled.conditionImmunities.length}`, 'Poison / 5');

console.log('\n--- a header line that wrapped ---');
/* Printed blocks wrap Skills, Languages and the damage lists constantly, and
   a pattern that stopped at the newline dropped whatever came after. */
const wrapped = parseStatBlock([
  'Zhentarim Skymage',
  'Medium Humanoid, Lawful Evil',
  'Armor Class 16',
  'Hit Points 153 (18d8 + 72)',
  'Speed 30 ft.',
  'STR DEX CON INT WIS CHA',
  '9 (-1) 16 (+3) 18 (+4) 18 (+4) 12 (+1) 16 (+3)',
  'Saving Throws Int +8, Wis +5',
  'Skills Animal Handling +5, Arcana +8, Deception +7,',
  'Perception +5',
  'Damage Resistances Cold, Fire,',
  'Lightning',
  'Languages Common, Draconic, Tharian, Zhentarim Argot, one',
  'other language',
  'Challenge 10 (5,900 XP)',
  'Proficiency Bonus +4',
  '',
  'Bonded Mount. The skymage has a magical bond with a mount.',
].join('\n'));
is('the skill that wrapped is not lost',
  'perception' in wrapped.block.skills, true);
is('and neither is the one above it', 'deception' in wrapped.block.skills, true);
is('the wrapped language comes through',
  wrapped.block.languages.includes('one other language'), true);
is('and the wrapped resistance', wrapped.block.resistances.join(','), 'Cold,Fire,Lightning');
/* Which matters twice over: three resistances is where the calculator starts
   counting them, so dropping the third changes the rating. */
is('- which is three, so the vibe check counts them',
  Boolean(vibeCheck(wrapped.block, {
    tierId: '0-4', ac: 13, hp: 75, attackBonus: 4, saveDC: 12, extraDamage: 0,
    roundCount: 1, primary: [0, 0, 0, 0, 0, 0], secondary: [0, 0, 0, 0, 0, 0],
    traits: {}, traitValues: {},
  }).next.traits['damageResistance']), true);
is('the entry under the headers is still an entry, not a continuation',
  wrapped.block.entries.trait[0]?.name, 'Bonded Mount');

console.log('\n--- one creature, in every layout people share ---');
const hound = (top: readonly string[], under: readonly string[] = []) => parseStatBlock([
  ...top, ...under, 'Keen Smell. The hound has advantage on checks that rely on smell.', 'ACTIONS',
  'Bite. Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage.',
].join('\n'));
type Reading = ReturnType<typeof hound>;
const scoresOf = ({ block }: Reading): string => ABILITIES.map((a) => block.abilities[a]).join(' ');
const crOf = ({ report }: Reading): string | undefined =>
  report.took.find((line) => line.startsWith('The block says CR'))?.slice(15);
const traitsOf = ({ block }: Reading): string => block.entries.trait.map(({ name }) => name).join(', ');
/* Everything that was read, and what was said about it. */
const seen = (r: Reading): string => {
  const { block: b } = r;
  const { walk, burrow, climb, fly, swim, hover } = b.speeds;
  return [
    b.name, S.metaText(b), `AC ${b.acValue}`, `HP ${b.hpValue}`,
    `${[walk, burrow, climb, fly, swim].join('/')}${hover ? ' hover' : ''}`, scoresOf(r), b.saves,
    Object.entries(b.skills), b.initiative, b.vulnerabilities, b.resistances, b.damageImmunities,
    b.conditionImmunities, Object.values(b.senses), b.languages, crOf(r), `+${b.proficiencyBonus}`,
    traitsOf(r), b.entries.action.map(({ name }) => name), r.report.unsure,
  ].join(' | ').toLowerCase();
};
const HOUND = 'ash hound | medium fiend, neutral evil | ac 15 | hp 45 | 40/0/0/60/0 hover | 16 14 15 6 12 8 '
  + '| dex | perception,proficient | none | cold | necrotic | fire,poison | charmed,poisoned '
  + '| 60,0,0,0,false | infernal | cr 3 | +2 | keen smell | bite | ';

const TITLE = ['Ash Hound', 'Medium Fiend, Neutral Evil'];
const MODERN = [...TITLE, 'AC 15 Initiative +2 (12)', 'HP 45 (7d8 + 14)', 'Speed 40 ft., Fly 60 ft. (hover)'];
const GRID = [
  'STR 16 +3 +3 DEX 14 +2 +4 CON 15 +2 +2',
  'INT 6 \u22122 \u22122 WIS 12 +1 +1 CHA 8 \u22121 \u22121',
];
const LISTS = [
  'Skills Perception +3', 'Vulnerabilities Cold', 'Resistances Necrotic',
  'Immunities Fire, Poison; Charmed, Poisoned', 'Senses Darkvision 60 ft.; Passive Perception 13',
  'Languages Infernal',
];
const RATED = [...LISTS, 'CR 3 (XP 700; PB +2)'];
const CLASSIC = [
  ...TITLE, 'Armor Class 15 (natural armor)', 'Hit Points 45 (7d8 + 14)', 'Speed 40 ft., fly 60 ft. (hover)',
];
const NAMES = 'STR DEX CON INT WIS CHA';
const BRACKETS = [NAMES, '16 (+3) 14 (+2) 15 (+2) 6 (\u22122) 12 (+1) 8 (\u22121)'];
const DEFENCES = [
  'Skills Perception +3', 'Damage Vulnerabilities cold', 'Damage Resistances necrotic',
  'Damage Immunities fire, poison', 'Condition Immunities charmed, poisoned',
  'Senses darkvision 60 ft., passive Perception 13', 'Languages Infernal',
];
const OLD_RATING = ['Challenge 3 (700 XP)', 'Proficiency Bonus +2'];
const REST = ['Saving Throws Dex +4', ...DEFENCES, ...OLD_RATING];

for (const [layout, top] of Object.entries({
  'the 2024 grid': [...MODERN, 'MOD SAVE MOD SAVE MOD SAVE', ...GRID, ...RATED],
  'two tables side by side': [
    ...MODERN, 'MOD SAVE MOD SAVE', 'STR 16 +3 +3 INT 6 -2 -2', 'DEX 14 +2 +4 WIS 12 +1 +1',
    'CON 15 +2 +2 CHA 8 -1 -1', ...RATED,
  ],
  'a table copied with nothing between its cells': [
    ...MODERN, 'Str16+3+3Dex14+2+4Con15+2+2', 'Int6-2-2Wis12+1+1Cha8-1-1', ...RATED,
  ],
  'a table read down its columns': [
    ...MODERN, 'STR', 'INT', '16', '6', '+3', '-2', '+3', '-2', 'DEX', 'WIS', '14', '12', '+2', '+1',
    '+4', '+1', 'CON', 'CHA', '15', '8', '+2', '-1', '+2', '-1', ...RATED,
  ],
  'the 5etools pop-up': [
    ...TITLE, 'Armor Class Hit Points Speed Challenge PB', '15 (natural armor) 45 (7d8 + 14) 40 ft., fly 60',
    'ft. (hover) 3 (700 XP) +2', ...BRACKETS, 'Saving Throws Dex +4', 'Skills Perception +3',
    'Damage Vuln. cold', 'Damage Res. necrotic', 'Damage Imm. fire, poison',
    'Condition Imm. charmed, poisoned', 'Senses darkvision 60 ft., passive Perception 13', 'Languages Infernal',
  ],
  'the newer pop-up, with its bonus inside the rating': [
    ...TITLE, 'AC Init. HP Speed CR', '15 +2 (12) 45 (7d8 + 14) 40 ft., fly 60', 'ft. (hover) 3 (XP 700; PB +2)',
    ...GRID, 'Skills Perception +3', 'Vuln. Cold', 'Res. Necrotic', 'Imm. Fire, Poison; Charmed, Poisoned',
    'Senses Darkvision 60 ft.', 'Languages Infernal',
  ],
  'Roll20, which lists all six saves': [
    ...CLASSIC, ...BRACKETS, 'Saving Throws Str +3, Dex +4, Con +2, Int -2, Wis +1, Cha -1', ...DEFENCES,
    ...OLD_RATING,
  ],
  'Flee, Mortals!': [
    'Ash Hound CR 3 Brute', 'Medium Fiend, Neutral Evil 700 XP', ...CLASSIC.slice(2), ...BRACKETS,
    'Saving Throws Dex +4', ...DEFENCES, 'Proficiency Bonus +2',
  ],
  'Level Up, a rating in the title and a word before the size': [
    'ASH HOUND CHALLENGE 3', 'LEGENDARY MEDIUM FIEND, NEUTRAL EVIL 700 XP', 'AC 15',
    'HP 45 (7d8+14; bloodied 22)', 'Speed 40 ft., fly 60 ft. (hover)', ...BRACKETS,
    'Proficiency +2; Maneuver DC 13', 'Saving Throws Dex +4', ...DEFENCES,
  ],
  'a chat answer': [
    ...TITLE, 'Armor Class: 15', 'Hit Points: 45 (7d8 + 14)', 'Speed: 40 ft., fly 60 ft. (hover)',
    ...BRACKETS, ...['Saving Throw Proficiencies Dexterity', ...DEFENCES].map((line) =>
      line.replace(/^(.*?(?:s|ies)) (?=[a-zDPI])/, '$1: ')), 'Challenge Rating: 3 (700 XP)', 'PB: +2',
  ],
})) is(layout, seen(hound(top)), HOUND);

console.log('\n--- and in shapes that homebrew has ---');
/* The classic block with its table, or the lines that start with some word, printed another way. */
const withTable = (...table: string[]) => hound([...CLASSIC, ...table, ...REST]);
const change = (from: string, ...to: string[]) =>
  hound([...CLASSIC, ...BRACKETS, ...REST].flatMap((line) => (line.startsWith(from) ? to : [line])));
for (const [shape, reading] of Object.entries({
  'a row each for scores, modifiers and saves': withTable(
    '| | STR | DEX | CON | INT | WIS | CHA |', '|:-:|:-:|:-:|:-:|:-:|:-:|:-:|',
    '| Score | 16 | 14 | 15 | 6 | 12 | 8 |', '| Modifier | +3 | +2 | +2 | -2 | +1 | -1 |',
    '| Save | +3 | +4 | +2 | -2 | +1 | -1 |',
  ),
  'a column each, with full names': withTable(
    'Ability Score Mod Save', 'Strength 16 +3 +3', 'Dexterity 14 +2 +4', 'Constitution 15 +2 +2',
    'Intelligence 6 -2 -2', 'Wisdom 12 +1 +1', 'Charisma 8 -1 -1',
  ),
  'colons, and no brackets': withTable('STR: 16 +3 DEX: 14 +2 CON: 15 +2', 'INT: 6 -2 WIS: 12 +1 CHA: 8 -1'),
  slashes: withTable('STR 16/+3 DEX 14/+2 CON 15/+2 INT 6/-2 WIS 12/+1 CHA 8/-1'),
  'slashes between the names too': withTable(NAMES.replace(/ /g, '/'), '16/14/15/6/12/8'),
  'square brackets': withTable(NAMES, '16 [+3] 14 [+2] 15 [+2] 6 [-2] 12 [+1] 8 [-1]'),
  'full names over the scores': withTable(
    'Strength Dexterity Constitution Intelligence Wisdom Charisma', BRACKETS[1]!),
  'a word in front': withTable('Abilities: STR 16, DEX 14, CON 15, INT 6, WIS 12, CHA 8'),
  'an equals sign': withTable('STR = 16 DEX = 14 CON = 15 INT = 6 WIS = 12 CHA = 8'),
  'short names with full stops': withTable('Str. 16 (+3) Dex. 14 (+2) Con. 15 (+2)',
    'Int. 6 (-2) Wis. 12 (+1) Cha. 8 (-1)'),
  'the modifier first': withTable('STR +3 (16) DEX +2 (14) CON +2 (15) INT -2 (6) WIS +1 (12) CHA -1 (8)'),
  '- with a cell that wrapped': withTable('STR +3 (16) DEX +2 (14) CON +2',
    '(15) INT -2 (6) WIS +1 (12) CHA -1 (8)'),
  'the number first': withTable('16 STR, 14 DEX, 15 CON, 6 INT, 12 WIS, 8 CHA'),
  '- with a cell that wrapped, too': withTable('16 (+3) STR, 14 (+2) DEX, 15 (+2) CON, 6',
    '(-2) INT, 12 (+1) WIS, 8 (-1) CHA'),
  'a row that wrapped inside a cell': withTable(NAMES, '16 (+3) 14 (+2) 15', '(+2) 6 (-2) 12 (+1) 8 (-1)'),
  'a name that wrapped off its number': withTable('STR 16 (+3), DEX 14 (+2), CON:',
    '15 (+2), INT 6 (-2), WIS 12 (+1), CHA 8 (-1)'),
  'the saves above the table': hound([...CLASSIC, 'Saving Throws Dex +4', ...BRACKETS, ...REST.slice(1)]),
  'the table straight under the type': hound([...TITLE, ...GRID, ...MODERN.slice(2), ...RATED]),
  '- one to a line': withTable('16 STR', '14 DEX', '15 CON', '6 INT', '12 WIS', '8 CHA'),
  'labels over their values': hound([...TITLE, '| Speed | HP | AC |', '|:-:|:-:|:-:|',
    '| 40 ft., fly 60 ft. (hover) | 45 | 15 |', ...BRACKETS, ...REST]),
  '- on the line of the type': hound(['Ash Hound', `${TITLE[1]} AC HP Speed`, '15 45 40 ft., fly 60 ft. (hover)',
    ...BRACKETS, ...REST]),
  'AC = 15': change('Armor', 'AC = 15'),
  'Armor Class (AC) - 15': change('Armor', 'Armor Class (AC) - 15'),
  'another armor class under it': change('Armor', CLASSIC[2]!, 'Armor Class 18 while it burrows'),
  Health: change('Hit', 'Health 45'),
  'Health with a colon': change('Hit', 'Health: 45'),
  Hitpoints: change('Hit', 'Hitpoints 45'),
  'the dice first': change('Hit', 'HP: 7d8 + 14 (45)'),
  Movement: change('Speed', 'Movement 40 ft., fly 60 ft. (hover)'),
  Spd: change('Speed', 'Spd 40 ft., fly 60 ft. (hover)'),
  'a speed on a line of its own': change('Speed', 'Speed 40 ft.', 'Fly 60 ft. (hover)'),
  'a save with a colon': change('Saving', 'Saves: Dex: +4'),
  'a save in brackets': change('Saving', 'Saving Throws Dex (+4)'),
  'a save after its number': change('Saving', 'Saving Throws +4 Dex'),
  'a save without its plus': change('Saving', 'Saving Throws Dex 4'),
  'a save without its number': change('Saving', 'Saving Throws Dexterity'),
  'a save with the bonus in words': change('Saving', 'Saving Throws Dex +2 plus PB'),
  'a skill, in the singular': change('Skills', 'Skill: Perception (+3)'),
  'a skill without its number': change('Skills', 'Skills Perception'),
  'a skill behind its ability': change('Skills', 'Skills: Wisdom (Perception) +3'),
  'a vulnerability': change('Damage V', 'Damage Vulnerability cold'),
  'a resistance': change('Damage R', 'Damage Resistance necrotic'),
  'resistant to': change('Damage R', 'Resistant to necrotic'),
  'an immunity': change('Damage I', 'Damage Immunity fire, poison'),
  'a condition immunity': change('Condition', 'Cond. Immunity charmed, poisoned'),
  'a language': change('Languages', 'Language: Infernal'),
  'senses in another order': change('Senses', 'Senses passive Perception 13, darkvision 60 ft.'),
  'everything in small letters': hound([...CLASSIC, 'Abilities', ...BRACKETS, ...REST]
    .map((line) => line.toLowerCase())),
  'the rating under the name': hound(['Ash Hound', 'CR 3', TITLE[1]!, ...CLASSIC.slice(2), ...BRACKETS, ...REST]),
  'the rating beside the type': hound(['Ash Hound', `${TITLE[1]} (CR 3)`, ...CLASSIC.slice(2), ...BRACKETS,
    ...REST.filter((line) => line !== OLD_RATING[0])]),
  '- in italics': hound(['Ash Hound', `_${TITLE[1]}_, CR 3`, ...CLASSIC.slice(2), ...BRACKETS,
    ...REST.filter((line) => line !== OLD_RATING[0])]),
  'everything in the title': hound(['Ash Hound CR 3 (XP 700; PB +2)', ...CLASSIC.slice(1), ...BRACKETS,
    ...REST.slice(0, -2)]),
  'a label in front of the type': hound(['Ash Hound', `Type: Legendary ${TITLE[1]}`, ...CLASSIC.slice(2),
    ...BRACKETS, ...REST]),
  'the name in front of the type': hound([TITLE.join(' '), ...CLASSIC.slice(2), ...BRACKETS, ...REST]),
  'a heading over the traits': hound([...CLASSIC, ...BRACKETS, ...REST], ['Features']),
  'the type under the armor class': hound(['Ash Hound', CLASSIC[2]!, TITLE[1]!, ...CLASSIC.slice(3),
    ...BRACKETS, ...REST]),
})) is(shape, seen(reading), HOUND);

/* The same, with one thing in it read another way. */
const but = (from: string, to: string): string => HOUND.replace(from, to.toLowerCase());
const SAVED = '| dex |';
for (const [shape, reading, expected] of [
  ['a list that says there are none', change('Damage V', 'Vulnerabilities none'), but('cold', '')],
  ['resistances in words', change('Damage R', 'Resistances damage from spells; nonmagical slashing'),
    but('necrotic', 'damage from spells,nonmagical slashing')],
  ['- in others, and wrapped', change('Damage R', 'Damage Resistances silvered weapons and slashing',
    'from nonmagical attacks'), but('necrotic', 'silvered weapons and slashing from nonmagical attacks')],
  ['a list that lost its comma', change('Languages', 'Languages Common,', 'Infernal'),
    but('infernal', 'common,infernal')],
  ['a list where a bar stood', change('Condition', 'Condition Immunities charmed | prone'),
    but('charmed,poisoned', 'charmed,prone')],
  ['a dash, and a line after it', change('Languages', 'Languages \u2013', 'Nobody knows what it hears'),
    but('infernal', '')],
  ['two saves by name, wrapped after the "and"', change('Saving', 'Saving Throws Con and', 'Dex'),
    but(SAVED, '| dex,con |')],
  ['three saves, wrapped before a number', change('Saving', 'Saving Throws Str +5, Dex', '+4, Con +4'),
    but(SAVED, '| str,dex,con |')],
  ['two saves, wrapped after a number', change('Saving', 'Saving Throws +4 Dex, +5', 'Str'),
    but(SAVED, '| str,dex |')],
  ['a list of saves beside a table that has them', hound([...MODERN, ...GRID, 'Saving Throws Con +4', ...RATED]),
    but(SAVED, '| con |')],
  ['modifiers alone, for the lower score', withTable(NAMES, '+3 +2 +2 -2 +1 -5'),
    but('16 14 15 6 12 8', '16 14 14 6 12 1') + 'the scores come from their modifiers, as the lower of the two '
    + 'that fit: str 16, dex 14, con 14, int 6, wis 12, cha 1'],
  ['a label in front of the type, and no name', hound([`Type: ${TITLE[1]}`, ...CLASSIC.slice(2), ...BRACKETS,
    ...REST]), but('ash hound', 'monster')],
  ['a type of its own, under a rating', hound(['Ash Hound CR 3', 'Medium spirit, neutral evil',
    ...CLASSIC.slice(2), ...BRACKETS, ...REST]), but('fiend', 'humanoid')],
  ['a bonus that is no bonus', change('Proficiency', 'Proficiency Bonus +43'),
    `${HOUND}proficiency bonus not stated; cr 3 implies +2`],
] as const) is(shape, seen(reading), expected);
for (const [when, ...table] of [
  ['when its modifier says so', 'STR 34 +12 DEX 14 +2 CON 15 +2', 'INT 6 -2 WIS 12 +1 CHA 8 -1'],
  ['in a table without modifiers', 'STR 34 DEX 14 CON 15 INT 6 WIS 12 CHA 8'],
  ['under its name there, too', NAMES, '34 14 15 6 12 8'],
]) is(`a Strength of 34 stands ${when}`, scoresOf(withTable(...table)), '34 14 15 6 12 8');
const mighty = hound([...MODERN, 'STR 16 +3 +3 DEX 14 +2 +12 CON 15 +2 +2', GRID[1]!, 'CR 33 (XP 215,000; PB +10)']);
is('and so does a proficiency of +10, past CR 30',
  `${crOf(mighty)}, +${mighty.block.proficiencyBonus}, ${mighty.block.saves}`, 'CR 33, +10, dex');
is('a row that is a score short is not dealt out',
  scoresOf(withTable(NAMES, '16 14 6 12 8', '+3 +2 +2 -2 +1 -1')), '16 14 14 6 12 8');
is('a name that lost its number does not take the next', scoresOf(withTable('STR DEX 14 CON 15',
  'INT 6 WIS 12 CHA 8')), '10 14 15 6 12 8');

console.log('\n--- what is not a field ---');
const among = (at: number, ...lines: string[]) => hound([...MODERN, ...GRID, ...RATED].flatMap((line, i) =>
  (i === at ? [...lines, line] : [line])));
for (const [what, reading] of Object.entries({
  'a rating in a sentence under the name': among(1, 'A stronger version of the CR 1 death dog.'),
  'an armor class in one': among(1, 'Its hide turns blades like plate (AC 18).'),
  'three in one that wrapped': among(1, 'Old hands say its hide is as good as plate (AC 18), that', 'no blade finds '
    + 'armor class 18 easy, and that it is', 'a match for any CR 9 foe that comes down', 'the road at night.'),
  'a size in one': among(1, 'Larger than any wolf, it hunts', 'alone.', 'A fiendish beast as big as a large horse.'),
  'a sentence that wrapped onto a label': among(2, 'A hound of living cinders, and a worthy',
    'challenge to any party.'),
  'one that has a list\u2019s label in it': among(1, 'Its bite is quick, its', 'languages fewer, and duller.'),
  'a sentence that opens with one': among(4, 'Speed is its best weapon.'),
  'an encounter over the name': among(0, 'CR 1-2: one ash hound'),
  'an encounter under it': among(1, 'CR 1\u20132: one ash hound', 'CR 3-4: two ash hounds and a handler.'),
  'temporary hit points': change('Hit', 'Temp HP 10', CLASSIC[3]!),
  'a touch armor class': change('Armor', 'Touch AC 12', CLASSIC[2]!),
  'a rating mentioned in another field': change('Languages', 'Languages Infernal',
    'Its allies have CR 9 or more.'),
  'a heading of two labels': change('Saving', 'SAVES AND SENSES', 'Saving Throws Dex +4'),
  '- with neither under it': among(12, 'SAVES AND SENSES'),
  'a heading of one, with another under it': change('Speed', 'MOVEMENT', 'General',
    'Speed 40 ft., fly 60 ft. (hover)'),
  'a heading among the lines': among(5, 'ABILITIES'),
})) is(what, seen(reading), HOUND);
is('one shaped like a trait is left out, and that is said', seen(among(9, 'Beware the hound. It never sleeps.')),
  `${HOUND}left out from among the first lines: "beware the hound. it never sleeps.\u2026"`);
for (const sentence of ['It never sleeps. It never stops.',
  'Miners who saw it once never went back. They sealed the mine.']) {
  is(`"${sentence}" is no trait below them either`, seen(hound([...MODERN, ...GRID, ...RATED], [sentence])),
    `${HOUND}1 paragraph had no name in front and could not be filed`);
}
is('one right above the table is left out too', scoresOf(hound([...CLASSIC, 'Beware the hound. It never sleeps.',
  ...BRACKETS])), '16 14 15 6 12 8');
for (const attack of ['Jab +5 (1d6+3)', 'Charge +5, Constrict +5']) {
  is(`"${attack}" right under the table is no row of it`, hound([...CLASSIC, ...BRACKETS], [attack])
    .report.unsure[0], '1 paragraph had no name in front and could not be filed');
}
is('nor is a line that belongs to nothing part of the rating', parseStatBlock([...CLASSIC, ...BRACKETS,
  'Challenge 3 (700 XP) Proficiency Bonus +2', 'Damage Threshold 10', 'Keen Smell. The hound smells well.',
].join('\n')).report.unsure[0], '1 paragraph had no name in front and could not be filed');
is('a sentence after a long list is not part of it', hound([...CLASSIC, ...BRACKETS,
  'Condition Immunities blinded, charmed, deafened, frightened, poisoned',
  'Nobody agrees on its armor class, its challenge rating', 'or its hide, but everybody runs.'])
  .block.conditionImmunities.join(), 'blinded,charmed,deafened,frightened,poisoned');
is('a list of none ends where the next label starts',
  change('Condition', 'Condition Immunities: none; Senses: tremorsense 30 ft.').block.senses.tremorsense, 30);
for (const [first, ...more] of [['Languages The languages it knew'], ['languages one other language'],
  ['Languages The', 'languages it knew']]) {
  is(`"${[first, ...more].join(' / ')}" has one label`, change('Languages', first!, ...more).block.languages.join(),
    [first, ...more].join(' ').slice(10));
}
for (const next of ['ABILITY SCORES', 'Vulnerabilities none']) {
  is(`"${next}" is no language, under a long line of them`, hound([...CLASSIC, 'Languages Common, Draconic, '
    + 'Infernal, all of the tongues of the dead', next, ...BRACKETS]).block.languages.at(-1),
  'all of the tongues of the dead');
}
is('a name split at the end of a long line is one name', Object.keys(change('Skills', 'Skills Acrobatics +5, '
  + 'Athletics +6, Perception +3, Stealth +5, Animal', 'Handling +3').block.skills).at(-1), 'animalHandling');
is('nor does a line of ten thousand labels do harm',
  seen(hound([...CLASSIC, 'AC HP '.repeat(10_000), ...BRACKETS, ...REST])), HOUND);
for (const name of ['The Gear King', 'Speed Demon', 'Challenge Seeker']) {
  is(`${name} is a name`, hound([name, ...MODERN.slice(1), ...GRID, ...RATED]).block.name, name);
}
is('a title\u2019s book and page are no part of it',
  hound(['Cat HB p22', ...MODERN.slice(1), ...GRID, ...RATED]).block.name, 'Cat');

/* A trait straight under the languages, which take any word, in a block with no lists of its own. */
const TERSE = ['Ash Hound CR 3 (XP 700; PB +2)', TITLE[1]!, 'AC 15', 'HP 45 (7d8 + 14)', ...GRID];
const plainly = seen(hound([...TERSE, 'Languages Infernal']));
for (const trait of [
  'Immune to Fear. The hound can\'t be frightened.', 'Resistant to Fire. The hound takes half of it.',
  'Speed Burst. The hound doubles its speed.', 'Speed 60. Once a day the hound runs that fast.',
  'Proficiency Surge. The hound adds 2 to its next check.', 'Skills of the Pack. The hound learns fast.',
  'Languages of the Dead. The hound knows them all.', 'Hit and Run. The hound moves after a hit.',
  'Strength of Stone. The hound can\'t be moved.', 'Roll with the Punches. The hound takes half.',
  'Cinder Coat: The hound sheds light for 10 feet.', 'A Thousand Cuts. The hound cuts twice.',
]) {
  const name = trait.slice(0, trait.search(/[.:]/));
  is(`${name} is a trait`, seen(hound([...TERSE, 'Languages Infernal'], [trait])),
    plainly.replace('keen smell', `${name}, keen smell`.toLowerCase()));
}
for (const next of [
  'Keen Smell. The hound smells well.', 'Deathly Grip The hound holds what', 'Cinder Coat: The hound sheds',
  'TRAITS',
]) {
  is(`"${next}" is no language, even after a comma`,
    hound([...TERSE, 'Languages Infernal,'], [next]).block.languages.join(), 'Infernal');
}
is('nor is a paragraph under them',
  hound([...TERSE, 'Languages Infernal'], ['', 'Hounds like it hunt in packs', '']).block.languages.join(), 'Infernal');
const LAIR = ['Legendary Resistance (3/Day, or 4/Day in', 'Lair). If the hound fails a save, it can',
  'succeed instead.'];
for (const [where, reading, traits] of [
  ['under the bonus', parseStatBlock([...TITLE, 'AC 15', ...BRACKETS,
    'Challenge 3 (700 XP) Proficiency Bonus +2', ...LAIR].join('\n')), ''],
  ['under the languages', hound([...TERSE, 'Languages Infernal,'], LAIR), ', Keen Smell'],
  ['under another trait', hound([...TERSE, 'Languages Infernal', 'Ash Step. The hound walks on ash.'], LAIR),
    ', Keen Smell'],
] as const) {
  is(`a name that wrapped inside its bracket ${where} is whole`, traitsOf(reading).replace('Ash Step, ', ''),
    `Legendary Resistance (3/Day, or 4/Day in Lair)${traits}`);
}
is('after a comma a name that is well known opens a trait, and "Prone." does not', traitsOf(hound(
  [...MODERN, ...GRID, ...RATED], ['Trample. If the target is hit it is pushed away, and it is then,',
    'Prone. The target can stand up on its turn if nothing holds it down by then,',
    'Magic Resistance. The hound has advantage on saves.'],
)), 'Trample, Magic Resistance, Keen Smell');

const two = parseStatBlock([
  ...MODERN, ...GRID, 'CR 3 (XP 700; PB +2)', 'Shield. It adds 2 to its', 'AC by 2 until its next turn.',
  'Ember Wolf', '', 'Large Beast, Unaligned', 'Armor Class 13', 'Hit Points 60 (8d10 + 16)', 'Speed 50 ft.',
  'STR 18 DEX 12 CON 15 INT 3 WIS 12 CHA 7', 'Saving Throws Con +5', 'Damage Immunities acid', 'Challenge 5',
].join('\n'));
is('a second block under the first is not read',
  [scoresOf(two), two.block.saves, two.block.damageImmunities, two.block.entries.trait[0]?.text].join(' | '),
  '16 14 15 6 12 8 | dex |  | It adds 2 to its AC by 2 until its next turn.');
is('- and it says so', two.report.unsure[0],
  'A second stat block starts further down; only the first was read');
is('- also of one with a type of its own', parseStatBlock([...MODERN, ...GRID, ...RATED, 'Ember Wisp',
  'Tiny spirit, unaligned', 'AC 11, HP 4, Speed 20 ft.', 'STR 2 DEX 18 CON 10 INT 3 WIS 12 CHA 7'].join('\n'))
  .report.unsure.join(), 'A second stat block starts further down; only the first was read');
for (const [name, ...text] of [
  ['Webs', 'The hound spins a web between two walls. It has', 'AC 10, HP 5, and it burns.'],
  ['Call of Ash', 'The hound calls a pup with these numbers:', 'AC 12, HP 10, Speed 30 ft.',
    'It obeys the hound.'],
]) {
  is(`${name} in a trait is no second block`, traitsOf(hound([...MODERN, ...GRID, ...RATED],
    [`${name}. ${text[0]}`, ...text.slice(1)])), `${name}, Keen Smell`);
}
is('a trait with two abilities and a bonus in it is no row of the table', traitsOf(hound(
  [...MODERN, ...GRID, ...RATED],
  ['Deep Roots. The hound adds its Strength and its Constitution, +5, to checks against being moved.'],
)), 'Deep Roots, Keen Smell');
is('nor is one that goes on with a label part of the top', traitsOf(hound(TERSE, [
  'Set Form. The hound is', 'immune to any spell or effect that would', 'change it.',
  'Roll a d6. On a 1 it changes.',
])), 'Set Form, Keen Smell');

is('two of its lines make it a stat block', looksLikeStatBlock('**Armor Class** 15\n**Hit Points** 45'), true);

console.log('\n--- what a picture does to the top, and what is said about it ---');
is('ones as strokes, a plus read twice, a name told by its place, a 1 as a bracket', seen(hound([
  ...MODERN, 'S/R 16 +3 +43 DEXx (4 +2 +4 ConI5 +2 +2', '1NT 6 -2 =2 Wisl2 +] +I CUa 8 -1 -1', ...RATED,
])), HOUND);
is('strokes in a row of nothing but bonuses', seen(hound([...MODERN, NAMES, '16 14 15 6 12 8',
  '+3 +2 +2 -2 +l -l', '+3 +4 +2 -2 +l -l', ...RATED])), HOUND);
is('a save that is far too big is not a proficient one', hound([...MODERN, GRID[0]!,
  'INT 6 -2 22 WIS 12 +1 +1 CHA 8 -1 -1', ...RATED]).block.saves.join(), 'dex');
is('a roll under ten is for a bonus that lost its minus', hound([...TITLE, 'AC 15 Initiative 1 (9)',
  ...MODERN.slice(3), 'STR 16 +3 +3 DEX 8 -1 -1 CON 15 +2 +2', GRID[1]!, ...RATED]).block.initiative, 'none');
is('a picture that starts among the lists', hound(REST).block.saves.join(), 'dex');
is('bonuses read as a word cost no score', scoresOf(hound([
  ...MODERN, 'STR 16 +3 +3 INT 6 -2 -2', 'DEX 14 tami WIS 12 +1 +1', 'CON 15 +2 +2 CHA 8 -1 -1', ...RATED,
])), '16 14 15 6 12 8');
is('lines cut short by a narrow column', seen(hound([
  'Ash Hound', 'Medium Fiend, Neutral', 'Evil', 'AC 15 Initiative', '+2 (12)', 'HP 45 (7d8 +', '14)',
  'Speed 40 ft., Fly 60', 'ft. (hover)', ...GRID, 'Skills Perception', '+3', 'Vulnerabilities', 'Cold',
  'Resistances Necrotic', 'Immunities Fire, Poison;', 'Charmed, Poisoned', 'Senses Darkvision 60',
  'ft.; Passive', 'Perception 13', 'Languages Infernal', 'CR 3 (XP 700; PB', '+2)',
])), HOUND);
/* What is said first of a block whose Strength reads like this. */
const said = (strength: string, rated = RATED): string | undefined => hound([
  ...MODERN, `STR ${strength} DEX 14 +2 +2 CON 15 +2 +2`, GRID[1]!, ...rated,
]).report.unsure[0];
const RATED_14 = [...LISTS, 'CR 14 (XP 11,500; PB +5)'];
const RATED_17 = [...LISTS, 'CR 17 (XP 18,000; PB +6)'];
for (const [what, message, strength, rated] of [
  ['two that agree outvote the third', 'Strength read as 18, but beside +3 it is 16', '18 +3 +3'],
  ['whichever that is', undefined, '16 +8 +3'],
  ['with no save to settle it the score stands', 'Strength reads 18, but its modifier is +3', '18 +3 ='],
  ['a score that lost its 1', 'Strength read as 8, but beside +4 it is 18', '8 +4 +4', RATED_14],
  ['- with no save to go by', 'Strength read as 8, but beside +4 it is 18', '8 +4 ='],
  ['a 1 whose twin ran into it', 'Strength read as 1, but beside +0 it is 11', '1 +0 +0'],
  ['a stroke too many', undefined, '116 +3 +3'],
  ['fives as letters', undefined, '20 +S +S'],
  ['pluses as marks, and the score gone', 'Strength read as nothing, but beside +3 it is 16', '#3 *3'],
  ['minuses as marks, and the score gone', 'Strength read as nothing, but beside -2 it is 6', '=2 =2'],
  ['a save that lost a digit', 'Str save read as +0, but beside +4 and a proficiency of +6 it is +10',
    '18 +4 +0', RATED_17],
  ['a save that fits neither value', 'Str save +9 is neither +3 nor +5; counted as proficient', '16 +3 +9'],
  ['a save that could not be read', 'Could not read the save of STR; counted as not proficient', '16 +3 S20'],
  ['a save with the rating\u2019s own bonus', 'Proficiency bonus not stated; CR 9 implies +4', '16 +3 +7',
    [...LISTS, 'CR 9']],
  ['experience that says another rating', '700 XP is CR 3, but Challenge reads 5', '16 +3 +3',
    ['CR 5 (XP 700; PB +2)']],
  ['experience for a rating that is gone', '700 XP is CR 3, but Challenge reads nothing', '16 +3 +3',
    ['CR ? (XP 700; PB +2)']],
  ['nothing at all, when nothing is wrong', undefined, '16 +3 +3'],
] as [string, string | undefined, string, string[]?][]) is(what, said(strength, rated), message);
is('experience beside the type, for a rating that is not there',
  crOf(hound(['Ash Hound', 'Medium Fiend, Neutral Evil 700 XP', ...MODERN.slice(2), ...GRID])), 'CR 3');
is('the printed rating wins over its experience',
  crOf(hound([...MODERN, ...GRID, 'CR 5 (XP 700; PB +2)'])), 'CR 5');
is('a rating with a letter in it, a half, and one past the table', ['CR l/2', 'CR \u00bd', 'CRO', 'Challenge 35']
  .map((line) => crOf(hound([...MODERN, ...GRID, line]))).join(', '), 'CR 1/2, CR 1/2, CR 0, CR 35');
for (const [line, saves, message] of [
  ['Dex +4, Con +2', '| dex |', 'Con save +2 is no more than its modifier; counted as not proficient'],
  ['Dex +9', '| dex |', 'Dex save +9 is neither +2 nor +4; counted as proficient'],
  ['Str +5, Cha', '| str |', 'Could not read the Cha save; counted as not proficient'],
  ['Fortitude +5', '|  |', 'Could not read the saves in "Fortitude +5"'],
] as const) {
  is(`"Saving Throws ${line}" is not passed over`, seen(change('Saving', `Saving Throws ${line}`)),
    but(SAVED, saves) + message.toLowerCase());
}
for (const [what, line, hp, message] of [
  ['hit points that are gone come from their dice', '(7d8 + 14)', 45,
    'hit points read as nothing, but the hit dice 7d8 + 14 give 45'],
  ['one a figure off is only questioned', '55 (7d8 + 14)', 55, 'hit points say 55 but 7d8 + 14 averages 45'],
  ['so is one whose dice are another size\u2019s', '5 (7d10 + 14)', 5,
    'hit points say 5 but 7d10 + 14 averages 52'],
  ['or have another Constitution', '3 (7d8 + 7)', 3, 'hit points say 3 but 7d8 + 7 averages 38'],
] as const) is(what, seen(change('Hit', `Hit Points ${line}`)), but('hp 45', `hp ${hp}`) + message);
is('a speed that can\u2019t be read is missing', change('Speed', 'Speed EEE').report.missing.join(), 'Speed');
is('a range is no attack bonus', hound([...MODERN, ...GRID, ...RATED],
  ['Spit. Ranged Weapon Attack: +5 to hit (80/320), one target.']).report.unsure.length, 0);
is('a summon keeps its numbers and says the rest', hound([
  ...TITLE, 'AC 11 + the spell\u2019s level', 'HP 45 + 10 per level', ...GRID, 'CR None (XP 0; PB +2)',
]).report.unsure.slice(0, 2).join('; '), 'Armor Class is 11 + the spell\u2019s level; only the 11 is kept; '
  + 'Hit Points is 45 + 10 per level; only the 45 is kept');
const cutOff = hound([
  ...MODERN, 'STR 16 +3 +3 INT', 'DEX 14 +2 +4 WIS 12 +1 +1', 'CON 15 +2 +2 CHA 8 -1 -1', ...RATED,
]);
is('a name whose numbers are gone costs its own score and no other',
  `${scoresOf(cutOff)} ${cutOff.report.missing}`, '16 14 15 10 12 8 Intelligence score');

console.log('\n--- three thousand blocks, out and back ---');
const password = process.env['BESTIARY_PASSWORD'];
const unsealed = password ? await openVault(password, SEALED_TEMPLATES) : null;
const ALL = unsealed ? [...MONSTER_TEMPLATES, ...unsealed] : MONSTER_TEMPLATES;
console.log(unsealed
  ? `(the vault is open, so all ${ALL.length} are under test)`
  : `(no BESTIARY_PASSWORD, so only the ${ALL.length} open ones are)`);

const blank: CalcState = {
  tierId: '0-4', ac: 10, hp: 10, attackBonus: 0, saveDC: 10, extraDamage: 0,
  roundCount: 3, primary: [0, 0, 0, 0, 0, 0], secondary: [0, 0, 0, 0, 0, 0],
  traits: {}, traitValues: {},
};
/* engineInput carries resistances, immunities, save proficiencies and flying,
   so a parse that loses one of them changes the rating and shows up here. */
const ratingOf = (sb: StatBlock): number =>
  compute(engineInput(vibeCheck(sb, blank).next)).final.index;

for (const [label, render] of [['plain text', toPlainText], ['markdown', toMarkdown]] as const) {
  let same = 0;
  let acHp = 0;
  for (const t of ALL) {
    const original = templateBlock(t);
    const { block } = parseStatBlock(render(original, S.derive(original, CR_TABLE[0]!)));
    if (ratingOf(original) === ratingOf(block)) same++;
    if (block.acValue === original.acValue && block.hpValue === original.hpValue) acHp++;
  }
  const share = Math.round((same / ALL.length) * 100);
  is(`${label}: armour and hit points come back exactly`, acHp, ALL.length);
  is(`${label}: the rating survives the trip for at least 19 in 20 (${share}%)`, share >= 95, true);
}

console.log('\n--- a type with a tag, and an alignment with no word for it ---');
const kobold = parseStatBlock(['Kobold Scout', 'Small Humanoid (Kobold), any non-lawful alignment', 'Armor Class 12',
  'Hit Points 5 (2d6 \u2013 2)', 'Speed 30 ft.',
  'STR 7 (-2) DEX 15 (+2) CON 9 (-1) INT 8 (-1) WIS 7 (-2) CHA 8 (-1)', 'Challenge 1/8',
  'Actions', 'Dagger. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.',
].join('\n'));
is('the tag is kept', kobold.block.type, 'Humanoid (Kobold)');
is('the alignment is reported', kobold.report.unsure[0],
  '"any non-lawful alignment" isn\'t an alignment the editor has, so it\'s set to True Neutral');
is('and one entry is one entry', kobold.report.took.at(-1), '1 trait or action');
const typed = (line: string) => parseStatBlock(`Werewolf\n${line}\nArmor Class 11\nHit Points 58\nSpeed 30 ft.`);
is('a tag with a comma in it is not an alignment', typed('Medium humanoid (human, shapechanger)').report.unsure.join(), '');
const started = performance.now();
typed(`Medium beast ${'a'.repeat(100_000)}`);
is('and a type 100,000 letters long holds nothing up', performance.now() - started < 2000, true);

console.log('\n--- what the vibe check reads off a block ---');
const githzerai = parseStatBlock(['Githzerai', 'Medium Humanoid, Lawful Neutral', 'Armor Class 14',
  'Hit Points 38 (7d8 + 7)', 'Speed 30 ft.',
  'STR 12 (+1) DEX 14 (+2) CON 12 (+1) INT 13 (+1) WIS 14 (+2) CHA 10 (+0)', 'Challenge 2',
  'Psychic Defense. While the githzerai is wearing no armor and wielding no shield, its AC includes its Wisdom modifier.',
  'Actions',
  'Unarmed Strike. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) bludgeoning damage.',
].join('\n')).block;
is('a printed AC that already holds Psychic Defense is not raised again',
  compute(engineInput(vibeCheck(githzerai, blank).next)).effective.ac, 14);

/* Older homebrew abbreviates the attack kind to MWA, and a Multiattack that
   asks for melee attacks has to find it. */
const brute = parseStatBlock(['Brute', 'Large Giant, Chaotic Evil', 'Armor Class 13',
  'Hit Points 59 (7d10 + 21)', 'Speed 40 ft.',
  'STR 18 (+4) DEX 8 (-1) CON 16 (+3) INT 5 (-3) WIS 7 (-2) CHA 7 (-2)', 'Challenge 2',
  'Actions',
  'Multiattack. The brute makes two melee attacks.',
  'Slam. MWA: +6 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) bludgeoning damage.',
].join('\n')).block;
is('a Multiattack of melee attacks finds one written as MWA',
  vibeCheck(brute, blank).next.primary[0], 22);

{
  const named = (name: string, meta = 'Medium beast, unaligned') => parseStatBlock(
    `${name}\n${meta}\nArmor Class 13 (studded leather (+1))\nHit Points 9\nLanguages Common, Primordial (Auran, Terran)`);
  is('a name in another alphabet is a name', ['Дракон', '赤い竜'].map((n) => named(n).block.name).join(), 'Дракон,赤い竜');
  const { block, report } = named('Bats', 'Large swarm of Tiny beasts, unaligned');
  is('a language keeps its bracketed list', block.languages.join(' | '), 'Common | Primordial (Auran, Terran)');
  is('and armor its inner brackets', block.acNote, 'studded leather (+1)');
  is('a swarm says what it is kept as', report.unsure.filter((u) => /swarm/.test(u)).join(), 'The swarm is kept as Beast, its creature type');
}

done();
