// node --experimental-strip-types check-glue.ts : the glue's text rule, with labels set by hand (no model).
import assert from 'node:assert';
import { items, glue, altered, entriesOf, LABELS } from './lib.ts';

/** Each line as [label, text, name as the model would end it]. */
function run(rows: [typeof LABELS[number], string, string?][]) {
  const text = rows.map((r) => r[1]).join('\n'), list = items(text);
  return { list, ...glue(text, list, rows.map(([label, t, name]) => ({ y: LABELS.indexOf(label), end: name ? [...name].length : t.length }))) };
}
const head: [typeof LABELS[number], string][] = [['F', 'Gel'], ['F', 'Large ooze, unaligned'], ['F', 'Armor Class 6'], ['F', 'Hit Points 63 (6d10 + 30)'], ['F', 'Speed 15 ft.'], ['F', 'Challenge 2 (450 XP)'], ['H', 'ACTIONS']];
const body = (r: ReturnType<typeof run>) => entriesOf(r.result).map((e) => [e.name, e.text]);

/* The rule itself: spaces and line breaks are ignored; an added stop, a changed word and a joined-up gap are not. */
const list = items('Bite. The cube holds one Large\ncreature.\nPage 8\nIt then\nPage 9\nsleeps.');
assert.deepEqual(altered(list, [{ name: 'Bite', text: 'The cube holds one Large creature.' }]), []);
assert.deepEqual(altered(list, [{ name: 'Bite', text: 'The cube holds one Large. creature.' }]), ['The cube holds one Large.']);
assert.deepEqual(altered(list, [{ name: 'Bite', text: 'It then sleeps.' }]), ['It then sleeps.']);
assert.deepEqual(altered(list, [{ name: 'Claw', text: '' }]), ['Claw']);

/* A name the model ends too late stops at its full stop, and nothing is cut mid-word. */
const late = run([...head, ['S:action', 'Bite. Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 12 damage.', 'Bite. Melee Wea']]);
assert.deepEqual(body(late), [['Bite', 'Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 12 damage.']]);
assert.deepEqual(late.altered, []);

/* A name wrapped inside its bracket is read as one. */
const wrapped = run([...head, ['S:action', 'Spit Fire (Recharges after a Short or', 'Spit Fire (Recharges after a Short or'], ['C', 'Long Rest). The newt spits fire.']]);
assert.deepEqual(body(wrapped), [['Spit Fire (Recharges after a Short or Long Rest)', 'The newt spits fire.']]);

/* A line of prose labelled as a start stays with the entry above. */
const prose = run([...head, ['S:action', 'Ooze. The cube fills its space.', 'Ooze'], ['S:action', 'Creatures inside the cube have Total Cover, and the cube can hold one Large'], ['C', 'creature at a time.']]);
assert.deepEqual(body(prose), [['Ooze', 'The cube fills its space. Creatures inside the cube have Total Cover, and the cube can hold one Large creature at a time.']]);

/* Junk taken out of the middle of a sentence changes it, so the rules' reading stands. */
const split = run([...head, ['S:action', 'Bite. Hit: 8 piercing', 'Bite'], ['J', 'Page 87'], ['C', 'damage and 28 poison damage.']]);
assert.ok(split.altered.length && split.result === split.raw);

/* What is dropped is reported: junk, but not the header or the headings. */
const junk = run([...head, ['S:action', 'Bite. The newt bites.', 'Bite'], ['J', 'CHAPTER 3 | BESTIARY']]);
assert.deepEqual(junk.dropped, ['CHAPTER 3 BESTIARY']);

/* A lair or legendary start with no such heading above takes the heading it is under. */
const stray = run([...head, ['S:lair', 'Bite. The newt bites.', 'Bite'], ['H', 'LAIR ACTIONS'], ['S:lair', 'Fog. The newt breathes fog.', 'Fog']]);
assert.deepEqual(entriesOf(stray.result).map((e) => [e.section, e.name]), [['action', 'Bite'], ['lair', 'Fog']]);
console.log('glue check: ok');

/* A header line is never an entry, and a trait whose name starts like one still is. */
const header = run([['S:trait', 'Senses darkvision 60 ft., passive Perception 18', 'Senses Darkvision'], ...head, ['S:trait', 'Senses of the Hunt. The newt smells blood.', 'Senses of the Hunt']]);
assert.deepEqual(entriesOf(header.result).map((e) => e.name), ['Senses of the Hunt']);
console.log('header check: ok');

/* A header line that wraps keeps its second half. */
const wrappedHead = run([...head.slice(0, 5), ['F', 'Damage Resistances cold, fire,'], ['C', 'lightning'], ['F', 'Challenge 2 (450 XP)'], ['H', 'ACTIONS'], ['S:action', 'Bite. The newt bites.', 'Bite']]);
assert.deepEqual(wrappedHead.result.block.resistances, wrappedHead.raw.block.resistances);
assert.equal(wrappedHead.result.block.resistances.length, 3);
console.log('wrapped header check: ok');
