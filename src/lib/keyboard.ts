// Keeps phone keyboards off the field being typed in.

/** how long to wait for the keyboard's resize before scrolling anyway */
const KEYBOARD_WAIT_MS = 300;

const TEXT_FIELD =
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="reset"], [type="file"], [type="color"], [type="hidden"]), textarea, [contenteditable=""], [contenteditable="true"]';

/** Scrolls a focused field clear of the on-screen keyboard. */
export function initKeyboardSafety(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const coarse = window.matchMedia("(pointer: coarse)");
  document.addEventListener("focusin", (e) => {
    const field = e.target;
    if (!coarse.matches || !(field instanceof HTMLElement) || !field.matches(TEXT_FIELD)) return;
    const reveal = () => {
      vv.removeEventListener("resize", reveal);
      window.clearTimeout(timer);
      if (document.activeElement !== field) return;
      field.scrollIntoView({ block: "nearest" });
    };
    vv.addEventListener("resize", reveal);
    const timer = window.setTimeout(reveal, KEYBOARD_WAIT_MS);
  });
}
