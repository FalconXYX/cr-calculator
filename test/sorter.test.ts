/* Our own model, and the order the three readers are asked in. Run with `npm test`.

   The rule that no word is changed is checked with labels set by hand; the
   model itself is run on a layout the rules cannot read. */

import { done, is, memoryStorage } from './helpers.ts';
import { readFileSync } from 'node:fs';

memoryStorage();

const { items, glue, altered, entriesOf, LABELS } = await import('../src/lib/sorter/glue.ts');
const { load } = await import('../src/lib/sorter/net.ts');
const { read } = await import('../src/lib/sorter/read.ts');
const { readBlock } = await import('../src/lib/readBlock.ts');
const { needsHelp } = await import('../src/lib/aiParse.ts');
const { parseStatBlock } = await import('../src/lib/parseStatBlock.ts');

const same = (label: string, got: unknown, want: unknown) => is(label, JSON.stringify(got), JSON.stringify(want));

console.log('\n--- no word changed ---');

/** Each line as [label, text, name as the model would end it]. */
function run(rows: [typeof LABELS[number], string, string?][]) {
  const text = rows.map((r) => r[1]).join('\n'), list = items(text);
  return { list, ...glue(text, list, rows.map(([label, t, name]) => ({ y: LABELS.indexOf(label), end: name ? [...name].length : t.length }))) };
}
const head: [typeof LABELS[number], string][] = [['F', 'Gel'], ['F', 'Large ooze, unaligned'], ['F', 'Armor Class 6'], ['F', 'Hit Points 63 (6d10 + 30)'], ['F', 'Speed 15 ft.'], ['F', 'Challenge 2 (450 XP)'], ['H', 'ACTIONS']];
const body = (r: ReturnType<typeof run>) => entriesOf(r.result).map((e) => [e.name, e.text]);

/* The rule itself: spaces and line breaks are ignored; an added stop, a changed word and a joined-up gap are not. */
const list = items('Bite. The cube holds one Large\ncreature.\nPage 8\nIt then\nPage 9\nsleeps.');
same('a line break is no change', altered(list, [{ name: 'Bite', text: 'The cube holds one Large creature.' }]), []);
same('an added stop is', altered(list, [{ name: 'Bite', text: 'The cube holds one Large. creature.' }]), ['The cube holds one Large.']);
same('so is a joined-up gap', altered(list, [{ name: 'Bite', text: 'It then sleeps.' }]), ['It then sleeps.']);
same('and a name that is not there', altered(list, [{ name: 'Claw', text: '' }]), ['Claw']);

/* A name the model ends too late stops at its full stop, and nothing is cut mid-word. */
const late = run([...head, ['S:action', 'Bite. Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 12 damage.', 'Bite. Melee Wea']]);
same('a name stops at its full stop', body(late), [['Bite', 'Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 12 damage.']]);
same('- with nothing changed', late.altered, []);

/* A name printed in square brackets loses both. */
const square = run([...head, ['S:action', '[Bite] The newt bites.', '[Bite]']]);
same('a name in square brackets loses both', body(square), [['Bite', 'The newt bites.']]);

/* A name wrapped inside its bracket is read as one. */
const wrapped = run([...head, ['S:action', 'Spit Fire (Recharges after a Short or', 'Spit Fire (Recharges after a Short or'], ['C', 'Long Rest). The newt spits fire.']]);
same('a name wrapped inside its bracket is one name', body(wrapped), [['Spit Fire (Recharges after a Short or Long Rest)', 'The newt spits fire.']]);

/* A line of prose labelled as a start stays with the entry above. */
const prose = run([...head, ['S:action', 'Ooze. The cube fills its space.', 'Ooze'], ['S:action', 'Creatures inside the cube have Total Cover, and the cube can hold one Large'], ['C', 'creature at a time.']]);
same('a line of prose stays with the entry above', body(prose), [['Ooze', 'The cube fills its space. Creatures inside the cube have Total Cover, and the cube can hold one Large creature at a time.']]);

/* Junk taken out of the middle of a sentence changes it, so the rules' reading stands. */
const split = run([...head, ['S:action', 'Bite. Hit: 8 piercing', 'Bite'], ['J', 'Page 87'], ['C', 'damage and 28 poison damage.']]);
is('a changed sentence gives the block back to the rules', split.result === split.raw, true);

/* A lair or legendary start with no such heading above takes the heading it is under. */
const stray = run([...head, ['S:lair', 'Bite. The newt bites.', 'Bite'], ['H', 'LAIR ACTIONS'], ['S:lair', 'Fog. The newt breathes fog.', 'Fog']]);
same('an entry goes under its printed heading', entriesOf(stray.result).map((e) => [e.section, e.name]), [['action', 'Bite'], ['lair', 'Fog']]);

/* A header line is never an entry, and a trait whose name starts like one still is. */
const header = run([['S:trait', 'Senses darkvision 60 ft., passive Perception 18', 'Senses Darkvision'], ...head, ['S:trait', 'Senses of the Hunt. The newt smells blood.', 'Senses of the Hunt']]);
same('a header line is never an entry', entriesOf(header.result).map((e) => e.name), ['Senses of the Hunt']);

/* A header line that wraps keeps its second half. */
const wrappedHead = run([...head.slice(0, 5), ['F', 'Damage Resistances cold, fire,'], ['C', 'lightning'], ['F', 'Challenge 2 (450 XP)'], ['H', 'ACTIONS'], ['S:action', 'Bite. The newt bites.', 'Bite']]);
is('a header line that wraps keeps its second half', wrappedHead.result.block.resistances.length, 3);

console.log('\n--- the model ---');
const bytes = readFileSync(new URL('../src/lib/sorter/model.bin', import.meta.url));
const model = load(new Uint8Array(bytes).buffer);
/* Every name on a line of its own and no Actions heading, which leaves the rules with no actions. */
const LOOSE = `Cinder Newt
Small elemental, neutral
Armor Class 13
Hit Points 27 (6d6 + 6)
Speed 30 ft., climb 30 ft.
STR 8 DEX 16 CON 12 INT 5 WIS 11 CHA 7
Senses darkvision 60 ft., passive Perception 10
Languages Ignan
Challenge 1 (200 XP)

Heated Body
A creature that touches the newt or hits it with a melee attack while within 5 feet of it takes 3 (1d6) fire damage.
Ember Step
The newt can move through fire without taking damage, and difficult terrain made of ash costs it no extra movement.
Multiattack
The newt makes two attacks: one with its bite and one with its cinder spit.
Bite
Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage plus 3 (1d6) fire damage.
Cinder Spit
Ranged Weapon Attack: +5 to hit, range 30 ft., one target. Hit: 7 (2d6) fire damage.`;
const rules = parseStatBlock(LOOSE);
is('the rules know they cannot read it', needsHelp(rules) !== null, true);
const own = read(model, LOOSE, rules);
same('the model reads every entry', own && entriesOf(own).map((e) => [e.section, e.name]),
  [['trait', 'Heated Body'], ['trait', 'Ember Step'], ['action', 'Multiattack'], ['action', 'Bite'], ['action', 'Cinder Spit']]);
is('- and its reading looks sound', own && needsHelp(own), null);
/* Copied out as one line, which the model takes for one entry, so it must not be the last word. */
const flat = LOOSE.replace(/\n(?=[A-Z])/g, (_, at: number) => (at > LOOSE.indexOf('Heated Body') ? ' ' : '\n'));
is('a block run into one line is still sent on', needsHelp(read(model, flat, parseStatBlock(flat)) ?? parseStatBlock(flat)) !== null, true);

console.log('\n--- one reader after another ---');
{
  const good = own!, far = structuredClone(own!);
  /** The steps with stand-ins for the two later readers, and what was asked and shown. */
  const steps = async (raw: typeof good, model: typeof good | null, remote: typeof good | null, whole = true, abortAt = '') => {
    const log: string[] = [], cancel = new AbortController();
    const at = (step: string) => { log.push(step); if (step === abortAt) cancel.abort(); };
    await readBlock('text', raw, {
      whole, signal: cancel.signal,
      show: (r) => log.push(r === far ? 'shows remote' : 'shows model'),
      wait: (on) => log.push(on ? 'waits' : 'done'),
      model: async () => { at('model'); return model; },
      remote: async (_text, best) => { at(best === raw ? 'remote' : 'remote, from the model’s'); return remote; },
    });
    return log.join(', ');
  };
  is('a sound reading goes no further than the model’s check', await steps(good, null, far), 'model');
  is('a poor one the model mends stops there', await steps(rules, good, far), 'model, shows model');
  is('one it cannot goes on to the last reader', await steps(rules, null, far), 'model, waits, remote, done, shows remote');
  is('- which starts from the best reading so far', await steps(rules, structuredClone(rules), far), 'model, shows model, waits, remote, from the model’s, done, shows remote');
  is('- and changes nothing when it has no answer', await steps(rules, null, null), 'model, waits, remote, done');
  is('hand-typed text never goes to the last reader', await steps(rules, null, far, false), 'model');
  is('text changed meanwhile shows nothing', await steps(rules, good, far, true, 'model'), 'model');
  is('- nor once the last reader is asked', await steps(rules, null, far, true, 'remote'), 'model, waits, remote');
}

done();
