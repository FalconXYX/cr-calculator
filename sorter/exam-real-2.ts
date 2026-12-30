/* Round two: 30 more hand-checked real homebrew blocks (none of the first 30, see data/exam-real-2-files.txt). Never used for training.
   Same rows as exam-real.ts.
   node --experimental-strip-types exam-real-2.ts */
import { readFileSync, writeFileSync } from 'node:fs';
const ROWS = `
dw-wyrm-001 t23 t25 t27 t29 a33 a35 a37 a39 a41 l50 l51 l52 l53 -59
en-a5e-001 t16 t17 a20 a21 a22 r25 -27
en-maure-004 t17 t19 t21 a25 a27 a29 a37 -39
en-maure-008 t18 t20 t22 a26 a28 b34 -36
en-maure-015 t18 a22 a24 -26
en-maure-022 t20 t22 a26 a28 a30
gmb-badooga-005 t15 t17 t19 t21 a25 a27 a29 a31
gmb-badooga-013 t17 t19 a23 a25 a27 a29 a31 a33 a35 a37 l43 l44 l45 l46
gmb-badooga-017 t19 t21 t23 t25 t31 t33 t35 a39 a41 a43 a45 r49 l55 l56 l57 l58
gmb-badooga-032 t16 t18 t20 a30 a32 a34 r38
gmb-badooga-034 t16 t18 t20 t22 a26 a28 a30 r34 r36
gmb-badooga-036 t16 t18 t20 a24 a26 a28 r32
gmb-elder-005 t17 t19 t21 t23 t25 t27 a31 a33 l39 l40 l41 -42 ?Damage_Resistances ?Condition_Immunities ?Evasion ?Magic_Resistance ?Sturdy_Bones ?Turn_Resistance ?Damage_Resistances_and_Immunities ?Turn_Immunity
gmb-elder-007 t18 t20 t22 t24 a28 a30 a32 a34 l40 l41
gmb-elder-010 t17 t19 t21 a25 a27 a29 a31
gmb-elder-013 t19 t21 t23 t25 t27 t29 t35 t37 t39 t41 t43 t45 t47 a51 a53 a55 a57 a59 a61 l67 l68 l69 -70 ?Soul_Chill ?Brood_Fever ?Type ?Alignment ?Armor_Class ?Hit_Dice ?Speed ?Ability_Score_Adjustment ?Damage_Vulnerabilities,_Resistances,_and_Immunities ?Condition_Immunities ?Senses ?Traits,_Actions,_and_Proficiencies
gmb-elder-016 t17 t19 t21 t23 a27 a29 a31 a33
gmb-elder-019 t19 t21 t23 t31 t33 t35 t37 t39 a48 a50 a52
gmb-elder-020 t19 t21 t27 t29 t31 t33 t35 t37 a41 a43 a45 a47 -49 ?Dark_Visiting
gmb-elder-023 t18 t20 t22 t24 t31 t33 t35 t37 t39 t41 t43 a47 a49 a51 a53 a55 l61 l62 l63 l64 -65 ?Dark_Visiting
gmb-elder-031 t15 t17 t19 t21 t23 a27 a29 a31 -33
gmb-elder-033 t18 t20 t22 t24 t26 t28 t30 t32 a36 a38 a40 a42 a44 a46 l54 l55 l56
gmb-elder-038 t18 t20 t22 t24 t26 a30 a32 a34 a36
gmb-elder-039 t15 t17 t19 t21 a25 a27 a29 a31 a33
gmb-elder-048 t18 t20 t22 t24 t26 a30 a32 a34
gmb-elder-056 t19 t21 t23 t25 t27 a31 a33 a35 a37 r41
gmb-elder-059 t18 t20 t22 t24 a28 a30 -32
gmb-elder-068 t17 t19 t21 t23 a35 a37 r41
gmb-elder-076 t18 t20 t22 a26 a28
gmb-elder-089 t16 t18 t23 t25 a32 a34
`;
const SEC: Record<string, string> = { t: 'trait', a: 'action', b: 'bonus', r: 'reaction', l: 'legendary' };
const out: string[] = [];
for (const row of ROWS.trim().split('\n')) {
  const [file, ...marks] = row.split(' ');
  const lines = readFileSync(new URL(`./data/real/${file}.txt`, import.meta.url), 'utf8').split('\n');
  let end = 0;
  const starts = new Map<number, { section: string; name: string }>(), stops = new Set<number>(), optional: string[] = [];
  lines.forEach((l, i) => { if (/^(bonus |legendary )?(actions|reactions)$|^lair actions$/i.test(l.trim())) stops.add(i + 1); });
  for (const m of marks) {
    if (m.startsWith('?')) optional.push(m.slice(1).replace(/_/g, ' '));
    else if (m.startsWith('-')) { end = Number(m.slice(1)); stops.add(end); }
    else {
      const [, s, n, given] = /^(\w)(\d+)(?:=(.+))?$/.exec(m)!;
      const name = given?.replace(/_/g, ' ') ?? /^((?:[^.(]|\([^)]*\))+)\./.exec(lines[Number(n) - 1]!)?.[1];
      if (!name || !lines[Number(n) - 1]!.startsWith(name)) throw new Error(`${file} ${m}: no name`);
      starts.set(Number(n), { section: SEC[s!]!, name });
    }
  }
  const truth = [...starts].sort((a, b) => a[0] - b[0]).map(([n, e]) => {
    const body = [lines[n - 1]!.slice(e.name.length).replace(/^[.:\s]+/, '')];
    for (let k = n + 1; k <= lines.length && !starts.has(k) && !stops.has(k); k++) body.push(lines[k - 1]!);
    return { ...e, text: body.join('\n').trim() };
  });
  out.push(JSON.stringify({ id: file, monster: file, optional, lines: lines.map((t) => ({ t })), end: end || lines.length + 1, truth }));
}
writeFileSync(new URL('./data/exam-real-2.jsonl', import.meta.url), out.join('\n') + '\n');
console.log(out.length, 'blocks,', out.reduce((a, l) => a + JSON.parse(l).truth.length, 0), 'entries');
