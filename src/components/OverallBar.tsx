import type { Result } from '../lib/types.ts';
import type { Undo } from '../lib/undo.ts';
import { PutBack } from './Fields.tsx';

interface Props {
  result: Result;
  undo: Undo | null;
  onPutBack: () => void;
}

export function OverallBar({ result, undo, onPutBack }: Props) {
  const { final, tier } = result;
  return (
    <div className="overall">
      <span className="overall-lbl">Overall CR</span>
      <b className="overall-cr">{final.row.cr}</b>
      <span className="overall-meta tabular">
        {final.row.xpLabel} XP &nbsp;·&nbsp; Prof +{final.row.prof}
      </span>
      {/* Here even when it is empty: a screen reader only speaks what changes
          in a status it already knows. */}
      <span className="overall-undo" role="status">
        {(undo?.press === 'calculator' || undo?.press === 'check') && <PutBack undo={undo} onPutBack={onPutBack} />}
      </span>
      {!final.inTarget && <span className="flag">Outside {tier.label}</span>}
    </div>
  );
}
