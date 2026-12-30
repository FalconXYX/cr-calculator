import type { ParseResult } from '../parseStatBlock.ts';
import { sorterWins } from './choice.ts';
import { glue, items } from './glue.ts';
import { sort } from './net.ts';
import type { Model } from './net.ts';

/** The model's reading of a block, or null where the rules' should stand. */
export function read(model: Model, text: string, raw: ParseResult): ParseResult | null {
  const list = items(text), preds = sort(model, list), g = glue(text, list, preds, raw);
  return g.result !== raw && sorterWins(g, preds) ? g.result : null;
}
