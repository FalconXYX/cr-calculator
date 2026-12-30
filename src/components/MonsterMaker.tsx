import type { ReactNode } from 'react';
import { ChevronRightIcon } from '@primer/octicons-react';

interface Props {
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}

/**
 * Stat block creator.
 *
 * Collapsed by default, like the reference table: the page is a calculator
 * first, and a second tool unfolding under it should be something you ask
 * for rather than something you have to scroll past.
 */
export function MonsterMaker({ open, onToggle, children }: Props) {
  return (
    <section className={`panel monster${open ? ' open' : ''}`}>
      <button
        className="mm-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="monsterBody"
        onClick={onToggle}
      >
        <ChevronRightIcon className="mm-chev" />
        <span>Monster Maker</span>
      </button>
      <div className="mm-body" id="monsterBody" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
