import { CR_TABLE } from '../lib/crTable.ts';
import type { Tier } from '../lib/types.ts';

/** The statistics the DMG expects across the whole target band. */
export function BaselineStrip({ tier }: { tier: Tier }) {
  const band = CR_TABLE.filter((r) => r.v >= tier.min && r.v <= tier.max);
  const first = band[0];
  const last = band[band.length - 1];
  if (!first || !last) return <div className="baseline" />;

  const span = (a: number, b: number, prefix = '') =>
    a === b ? `${prefix}${a}` : `${prefix}${a}–${prefix}${b}`;

  return (
    <div className="baseline">
      <ul className="meta-line">
        <li>Baseline for {tier.label}</li>
        <li>AC <b>{span(first.ac, last.ac)}</b></li>
        <li>HP <b>{`${first.hpMin}–${last.hpMax}`}</b></li>
        <li>Attack <b>{span(first.atk, last.atk, '+')}</b></li>
        <li>Damage <b>{`${first.dmgMin}–${last.dmgMax}`}</b></li>
        <li>DC <b>{span(first.dc, last.dc)}</b></li>
      </ul>
    </div>
  );
}
