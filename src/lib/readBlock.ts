/* Three readers, each asked only when the one before it was not enough: the
   rules, at once; then our own model, in the browser; then the big model
   behind the Worker. The person reading a block in never has to know which. */

import { needsHelp, readWithAi } from './aiParse.ts';
import type { ParseResult } from './parseStatBlock.ts';

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, (result: ParseResult | null) => void>();

/** Longer than this and the model has not arrived; the block goes on without it. */
const MODEL_WAIT = 5_000;

/** Our own model's reading, or null where the rules' should stand. Never rejects. */
function askModel(text: string): Promise<ParseResult | null> {
  return new Promise((resolve) => {
    const id = ++asked;
    const answer = (result: ParseResult | null) => {
      if (!waiting.delete(id)) return;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => answer(null), MODEL_WAIT);
    waiting.set(id, answer);
    try {
      if (!worker) {
        worker = new Worker(new URL('./sorter/worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<{ id: number; result: ParseResult | null }>) =>
          waiting.get(data.id)?.(data.result);
        worker.onerror = () => {
          worker = null;
          for (const give of [...waiting.values()]) give(null);
        };
      }
      worker.postMessage({ id, text });
    } catch {
      answer(null);
    }
  });
}

/** Fetches the model before there is a block to read. */
export const warmModel = (): void => { void askModel(''); };

export interface ReadOptions {
  /** The text arrived in one piece, so it may use up one of the day's shared reads. */
  whole: boolean;
  signal: AbortSignal;
  /** A better reading than the last one shown. */
  show: (result: ParseResult) => void;
  /** Whether the slow reader is being waited for. */
  wait: (waiting: boolean) => void;
  model?: (text: string) => Promise<ParseResult | null>;
  remote?: typeof readWithAi;
}

/**
 * Takes a block the rules have read, as `raw`, up the steps for as long as its
 * reading looks wrong. Returns the slow reader's reading, if it came to that.
 */
export async function readBlock(
  text: string,
  raw: ParseResult,
  { whole, signal, show, wait, model = askModel, remote = readWithAi }: ReadOptions,
): Promise<ParseResult | null> {
  const own = await model(text);
  if (signal.aborted) return null;
  if (own) show(own);
  const best = own ?? raw;
  if (!whole || needsHelp(best) === null) return null;

  wait(true);
  const far = await remote(text, best, { signal });
  if (signal.aborted) return null;
  wait(false);
  if (far) show(far);
  return far;
}
