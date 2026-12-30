// node --experimental-strip-types speed.ts : milliseconds a block (lines, network and glue), warmed over every page, and the largest blocks each first thing in a fresh process.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { textOf } from './common.ts';
import { items, glue } from './lib.ts';
import { load, sort } from '../src/lib/sorter/net.ts';
const texts: string[] = ['examples/validation.jsonl', 'examples/test.jsonl', 'pictures.jsonl', 'exam-real.jsonl', 'exam-public.jsonl']
  .flatMap((f) => readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8').trim().split('\n').map((l) => textOf(JSON.parse(l).lines)));
const model = load(new Uint8Array(readFileSync(new URL('../src/lib/sorter/model.bin', import.meta.url))).buffer);
const time = (text: string) => { const t = performance.now(), list = items(text); glue(text, list, sort(model, list)); return performance.now() - t; };
const show = (name: string, ms: number[]) => { ms.sort((a, b) => a - b); console.log(name, 'blocks', ms.length, 'ms median', ms[ms.length >> 1]!.toFixed(0), 'p95', ms[Math.floor(ms.length * 0.95)]!.toFixed(0), 'max', ms[ms.length - 1]!.toFixed(0)); };
if (process.argv[2]) console.log(time(texts[+process.argv[2]]!));
else {
  const largest = texts.map((t, i) => [t.length, i]).sort((a, b) => b[0]! - a[0]!).slice(0, 8);
  console.log('largest blocks, characters', largest.map((l) => l[0]).join(' '));
  show('unwarmed', largest.map(([, i]) => Number(execFileSync(process.execPath, ['--experimental-strip-types', new URL(import.meta.url).pathname.replace(/%20/g, ' '), `${i}`], { encoding: 'utf8' }))));
  texts.slice(0, 40).forEach(time);
  show('warmed', texts.map(time));
  show('warmed, largest 8 x 5', largest.flatMap(([, i]) => Array.from({ length: 5 }, () => time(texts[i!]!))));
}
