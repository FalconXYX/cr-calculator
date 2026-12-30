/* The 30 hand-checked real homebrew blocks (seed 30 out of 164, see data/exam-real-files.txt). Never used for training.
   One row per block: <file> then the line each entry starts on (t trait, a action, b bonus, r reaction, l legendary), '-n' for a line where
   the block stops, and ?Name for entries of a variant printed after it, which a reader may take or leave.
   node --experimental-strip-types exam-real.ts */
import { readFileSync, writeFileSync } from 'node:fs';
const ROWS = `
dw-elemental-001 t23 t25=Fire_Form t27=Water_Form t29=Air_Form t31=Earth_Form t33 a37 a39 a41 a43 a45 a47 a49 a51 a52 a53 a54 b58 l64 l65 l66 -72 t74
en-a5e-003 t18 t19 t20 t21 a24 -27
en-a5e-004 t18 t19 t20 t21 t22 t23 t24 a27 a28 a29 b32 -34 ?Sneak_Attack ?Infested
en-maure-005 t19 t21 t23 t25 t27 t29 a33 a35 a37 b41 -43
en-maure-010 t19 a23 a25
en-maure-011 t19 a23 a25 a27 a29
en-maure-013 t19 t21 a25 a27 a29 a31
en-maure-017 t18 a22 a24 -26
gmb-badooga-002 t15 t17 t19 a23
gmb-badooga-008 t15 t17 t19 a23 a25 a27
gmb-badooga-021 t15 a19 a21 a23 a25
gmb-badooga-030 t19 t21 t23 a27 a29 a31
gmb-badooga-031 t16 t22 t24 a31 a33 r37
gmb-badooga-033 t16 a24 a26 r30
gmb-badooga-039 t16 t18 t20 t22 a26 a28 a30 r34
gmb-elder-002 t19 t21 t23 a27 a29
gmb-elder-017 t19 t21 t27 t29 t31 a35 a37 a39 a41 a43
gmb-elder-024 t17 t19 t29 a33 a35 a37 a39
gmb-elder-029 t16 t18 t20 t22 a26 a28 a30 a32
gmb-elder-030 t16 t18 t20 t22 a26 a28 a30 a32 r36
gmb-elder-037 t16 t18 a22 a24 a26
gmb-elder-046 t18 t20 t22 t24 t26 t28 t34 t36 t38 t40 a44 a46 a48 a50 r54
gmb-elder-061 t19 t21 t23 t25 t27 t29 t35 t37 t51 a55 a57 a59 a61 a63
gmb-elder-063 t18 t20 t22 t26 t28 t30 a34 a36 a38 a40 a42 r46
gmb-elder-065 t18 t20 t22 t24 t26 t31 t33 a37 a39 a41
gmb-elder-066 t18 t20 a24 a26 -28 ?Ability_Score_Adjustment ?Challenge_Rating ?Class_Features ?Disciple_of_Sertrous ?Spellcasting ?Spells
gmb-elder-071 t19 t21 t26 t28 t30 a34 a36 a38
gmb-elder-075 t15 t17 a21 a23 a26
gmb-elder-084 t19 t21 t23 t25 t27 t29 t31 t33 a37 a39 a41 a43 a45 r49
gmb-elder-087 t17 t19 t21 t23 t25 t27 t29 a33 a35 a37 a39 a41
`;
const SEC: Record<string, string> = { t: 'trait', a: 'action', b: 'bonus', r: 'reaction', l: 'legendary' };
const out: string[] = [];
for (const row of ROWS.trim().split('\n')) {
  const [file, ...marks] = row.split(' ');
  const lines = readFileSync(new URL(`./data/real/${file}.txt`, import.meta.url), 'utf8').split('\n');
  const starts = new Map<number, { section: string; name: string }>(), stops = new Set<number>(), optional: string[] = [];
  lines.forEach((l, i) => { if (/^(bonus |legendary )?(actions|reactions)$/i.test(l.trim())) stops.add(i + 1); });
  for (const m of marks) {
    if (m.startsWith('?')) optional.push(m.slice(1).replace(/_/g, ' '));
    else if (m.startsWith('-')) stops.add(Number(m.slice(1)));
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
  out.push(JSON.stringify({ id: file, monster: file, optional, lines: lines.map((t) => ({ t })), truth }));
}
writeFileSync(new URL('./data/exam-real.jsonl', import.meta.url), out.join('\n') + '\n');
console.log(out.length, 'blocks,', out.reduce((a, l) => a + JSON.parse(l).truth.length, 0), 'entries');
