// node --experimental-strip-types speed.ts : milliseconds a block, network and glue, on validation pages.
import { readFileSync } from 'node:fs';
import { textOf } from './common.ts';
import { items, glue } from './lib.ts';
import { load, sort } from './net.ts';
const model = load(new Uint8Array(readFileSync(new URL('./model.bin', import.meta.url))).buffer);
const x = readFileSync(new URL('./data/examples/validation.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const ms = x.filter((_, i) => i % 8 === 0).map((e) => { const text = textOf(e.lines), t = performance.now(), list = items(text); glue(text, list, sort(model, list)); return performance.now() - t; }).sort((a, b) => a - b);
console.log('ms median', ms[ms.length >> 1]!.toFixed(0), 'p95', ms[Math.floor(ms.length * 0.95)]!.toFixed(0), 'max', ms[ms.length - 1]!.toFixed(0));
