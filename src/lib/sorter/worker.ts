/* Our own model, off the page's thread so that a long block never holds the page up. */
import { parseStatBlock } from '../parseStatBlock.ts';
import { read } from './read.ts';
import { load } from './net.ts';
import type { Model } from './net.ts';

let model: Promise<Model> | null = null;
const fetched = async (): Promise<Model> => {
  const response = await fetch(new URL('./model.bin', import.meta.url));
  if (!response.ok) throw new Error(`model.bin: ${response.status}`);
  return load(await response.arrayBuffer());
};

onmessage = async ({ data: { id, text } }: MessageEvent<{ id: number; text: string }>) => {
  try {
    const m = await (model ??= fetched());
    postMessage({ id, result: text ? read(m, text, parseStatBlock(text)) : null });
  } catch {
    /* Fetched again for the next block. */
    model = null;
    postMessage({ id, result: null });
  }
};
