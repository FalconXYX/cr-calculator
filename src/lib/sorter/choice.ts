/* When the model's reading is shown instead of the rules'. Picked on the practice sets with sorter/pick.ts: no block right under needsHelp() alone is lost. */
import { needsHelp } from '../aiParse.ts';
import type { ParseResult } from '../parseStatBlock.ts';
import { entriesOf } from './glue.ts';

const key = (e: { name: string }) => e.name.toLowerCase().replace(/[^a-z]/g, '');
const SURE = 0.95;

export function sorterWins(g: { raw: ParseResult; result: ParseResult }, preds: { y: number; p: number }[]): boolean {
  if (needsHelp(g.raw) !== null) return true;
  const rules = entriesOf(g.raw).map(key), mine = entriesOf(g.result).map(key);
  if (rules.some((n) => !mine.includes(n))) return false;
  /* Sure of every line, or it adds entries and is sure of every entry start (labels below 6). */
  return preds.every((p) => p.p > SURE) || (mine.some((n) => !rules.includes(n)) && preds.every((p) => p.y >= 6 || p.p > SURE));
}
