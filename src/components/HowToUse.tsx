import { Button } from '@primer/react';
import { InfoIcon } from '@primer/octicons-react';
import { useEffect, useRef } from 'react';

/* The guide to using the calculator: opened from the button beside the title,
   and by itself for someone new until they press OK.

   A native <dialog> rather than a positioned box. Opened as a modal it sits
   above everything — the calculator's `overflow: clip` included — keeps the
   keyboard inside it, closes on Escape and gives focus back to whatever had
   it. */

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Hold back clicks for a moment after the guide closes.
 *
 * A double-click on OK, or a double tap, closes the guide with the first click
 * and lands the second on whatever was underneath it: a trait's box, which
 * changes the CR, or Reset, which wipes the calculator. Nothing anyone means
 * to do happens a third of a second after closing a dialog.
 */
function holdClicks(ms = 400): void {
  const kinds = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend'];
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  for (const k of kinds) document.addEventListener(k, stop, { capture: true, passive: false });
  setTimeout(() => {
    for (const k of kinds) document.removeEventListener(k, stop, { capture: true });
  }, ms);
}

export function HowToUse({ open, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /* Where the press started. A click counts as one on the backdrop only if it
     both started and ended there: a selection dragged out of the text, or the
     second click of a double-click on the button that opened the guide, is
     not someone asking to close it. */
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      /* The width of the page's scrollbar, zero where it overlays the page,
         for the stylesheet to hold while the guide hides it. */
      const root = document.documentElement;
      root.style.setProperty('--guide-scrollbar', `${window.innerWidth - root.clientWidth}px`);
      dialog.showModal();
      /* The text, not OK: the arrow, Page and End keys then scroll the guide
         rather than the page behind it, and Tab still reaches OK. */
      body.current?.scrollTo(0, 0);
      body.current?.focus({ preventScroll: true });
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const close = () => {
    holdClicks();
    onClose();
  };

  return (
    <dialog
      ref={ref}
      className="guide"
      aria-labelledby="guide-title"
      onClose={onClose}
      onPointerDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        /* A click on the backdrop lands on the dialog element itself. */
        if (e.target === e.currentTarget && pressedBackdrop.current && e.detail <= 1) close();
      }}
    >
      <div className="guide-head">
        <h2 id="guide-title">How to use the CR Calculator</h2>
      </div>
      <div className="guide-body" ref={body} tabIndex={0}>
        <p>
          You are working out your monster&rsquo;s reasonable worst-case damage over three
          rounds, and how hard it is to bring down. Fill in its numbers, tick its traits,
          and the challenge rating shows at the bottom.
        </p>

        <ol className="guide-steps">
          <li>
            <h3>Target CR</h3>
            <p>
              Pick the range you are aiming for in the top bar first. Resistance and
              immunity multipliers and several traits are worth more against a low-level
              party, so this changes what the other numbers mean.
            </p>
          </li>

          <li>
            <h3>Armor class</h3>
            <p>
              Enter the <b>Actual AC</b>: the AC it is likely to have across the three
              rounds, after any spell it would cast first, such as <i>Mage Armor</i>.
            </p>
            <p>If it can cast <i>Shield</i>, add to the Actual AC:</p>
            <ul>
              <li>one casting: <b>+2</b> (+5 for one round in three)</li>
              <li>two castings: <b>+3</b></li>
              <li>three or more: <b>+5</b></li>
            </ul>
          </li>

          <li>
            <h3>Hit points</h3>
            <p>
              Enter the <b>Actual HP</b>. If the monster resists three or more damage
              types, tick <b>Damage Resistance(s)</b> at the top of the traits; if it is
              immune to three or more, tick <b>Damage Immunity(ies)</b>. Either scales its
              effective HP. One or two don&rsquo;t need it.
            </p>
          </li>

          <li>
            <h3>Attack bonus and save DC</h3>
            <p>
              Enter the <b>Actual attack bonus</b>: proficiency bonus plus the ability
              modifier of its attacks, and the <b>Actual save DC</b> of its abilities that
              force saving throws. The calculator uses whichever of the two gives the
              higher CR, so if the monster forces no saves, set the save DC to 1.
            </p>
          </li>

          <li>
            <h3>Damage per round</h3>
            <p>
              Use its strongest attacks. If every round is the same, one round is enough;
              if the damage changes from round to round, add rounds up to three with{' '}
              <b>+ Round</b>.
            </p>
            <p>
              Enter each round&rsquo;s average damage. <b>Primary</b> and{' '}
              <b>Secondary</b> split a round into two parts: its main attacks, and an extra
              attack or effect on the same turn. Damage it deals outside its own turn,
              such as legendary actions, reactions and auras, goes in{' '}
              <b>Off-turn damage</b>.
            </p>
            <ul>
              <li>
                <b>Area effects:</b> average the damage dice and count two characters who
                fail the save. A 3rd-level <i>Fireball</i> (8d6, average 28) counts as{' '}
                <b>56</b>.
              </li>
              <li>
                <b><i>Chromatic Orb</i>:</b> count one target at 2nd level or lower, so 4d8
                is <b>18</b> at 2nd. From 3rd level, count two: 5d8 &times; 2 is <b>45</b> at
                3rd.
              </li>
            </ul>
          </li>

          <li>
            <h3>Traits</h3>
            <p>
              Hover over or tap the{' '}
              <span className="info-btn static" role="img" aria-label="info button"><InfoIcon /></span>{' '}
              beside a trait to see what it does and how it changes the CR, and tick the
              ones that apply. The traits under <b>No effect on CR</b> don&rsquo;t change it.
            </p>
            <p>
              Some traits add damage for you, such as <b>Breath Weapon</b>, <b>Brute</b>{' '}
              and <b>Martial Advantage</b>. Count that damage once: either tick the trait
              and leave its damage out of the rounds, or put it in the rounds and leave the
              trait unticked.
            </p>
          </li>
        </ol>

        <p className="guide-tip">
          Already have a stat block? Paste it, or drop in a screenshot, in the{' '}
          <b>Monster Maker</b> below and press its <b>Use</b> button: it fills this
          calculator in for you, Target CR included, so check the range after.
        </p>
      </div>
      <div className="guide-foot">
        <Button className="ui-btn-key guide-ok" onClick={close}>
          OK
        </Button>
      </div>
    </dialog>
  );
}
