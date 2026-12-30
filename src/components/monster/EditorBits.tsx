import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Button, Checkbox, IconButton, Select, TextInput } from '@primer/react';
import {
  ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronRightIcon, PlusIcon, StarFillIcon,
  TriangleDownIcon, XIcon,
} from '@primer/octicons-react';
import { NumberField, PutBack } from '../Fields.tsx';
import { ROWS_SHOWN, downloadFailed, watchDownloads } from '../../lib/catalog.ts';
import { fill, shownPick } from '../../lib/linked.ts';
import type { Undo } from '../../lib/undo.ts';
import {
  ABILITIES, ABILITY_LABEL, ACTION_KINDS, ACTION_KIND_LABEL, PROFICIENCY_LABEL, kindOf, newEntryId, sign,
} from '../../lib/statblock.ts';
import type {
  Ability, ActionKind, Basis, Entry, ProficiencyTier, StatBlock, UnusualChoice,
} from '../../lib/statblock.ts';
import { ACTION_PRESETS, PRESET_GROUPS, presetById } from '../../lib/actionPresets.ts';

/* ---------------- Accordion ---------------- */

interface SectionProps {
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

export function Section({ title, count, open, onToggle, children }: SectionProps) {
  const ref = useRef<HTMLDivElement>(null);

  /* Open a long section near the foot of the list and its body unfolds below
     the fold of the pane. Nudge the pane — and only the pane, so the page
     does not jump — far enough to put the section header at the top. */
  useEffect(() => {
    if (!open) return;
    const el = ref.current;
    const pane = el?.closest('.mm-editor');
    if (!el || !pane) return;
    const e = el.getBoundingClientRect();
    const p = pane.getBoundingClientRect();
    if (e.top < p.top || e.bottom > p.bottom) pane.scrollTop += e.top - p.top;
    /* On a phone the page scrolls instead, and a long section that shuts above
       this one can take its header off the top of the screen. */
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView();
  }, [open]);

  return (
    <div className={`mm-sec${open ? ' open' : ''}`} ref={ref}>
      <button className="mm-sec-head" type="button" aria-expanded={open} onClick={onToggle}>
        <ChevronRightIcon className="mm-chev" />
        <span className="mm-sec-title">{title}</span>
        {count !== undefined && (
          <span className="mm-count">{count}</span>
        )}
      </button>
      {open && <div className="mm-sec-body">{children}</div>}
    </div>
  );
}

/* ---------------- Fields ---------------- */

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mm-field">
      <span className="mm-label">{label}</span>
      {children}
    </label>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}

export function TextField({ label, value, onChange, placeholder }: TextFieldProps) {
  return (
    <Field label={label}>
      <TextInput
        type="text"
        size="small"
        className="field-select ui-field mm-text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

interface SelectFieldProps {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}

/**
 * A real dropdown over a fixed vocabulary.
 *
 * A value that is not in the list — typed in an older build, or carried over
 * from somewhere else — is kept as an extra option rather than silently
 * snapping to whatever happens to be first.
 */
export function SelectField({ label, value, options, onChange }: SelectFieldProps) {
  const known = options.includes(value);
  return (
    <Field label={label}>
      <Select size="small" className="field-select mm-text" value={value} onChange={(e) => onChange(e.target.value)}>
        {!known && <option value={value}>{value || '—'}</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    </Field>
  );
}

interface NumFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  suffix?: string;
}

export function NumField({ label, value, min, max, onChange, suffix }: NumFieldProps) {
  return (
    <div className="mm-field">
      <span className="mm-label">{label}</span>
      <NumberField
        value={value}
        min={min}
        max={max}
        onCommit={onChange}
        ariaLabel={label}
        className="field mm-num"
      />
      {suffix && <span className="mm-suffix">{suffix}</span>}
    </div>
  );
}

export function CheckField({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (b: boolean) => void;
}) {
  return (
    <label className="mm-check">
      <Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/* ---------------- What the numbers follow ---------------- */

const ABILITY_OPTIONS = ABILITIES.map((a) => (
  <option key={a} value={a}>{ABILITY_LABEL[a]}</option>
));

interface BasisFieldProps {
  label: string;
  /** What the two controls set, for a screen reader: "attack bonuses". */
  sets: string;
  basis: Basis;
  /** The part of the sum that is not set here: "+ 8 + 3 prof." */
  fixed: string;
  total: string;
  onChange: (next: Basis) => void;
}

/** What a kind of number is built on, laid out as the sum it is: "Attacks [STR] + 3 prof. + [0] = +7". */
export function BasisField({ label, sets, basis, fixed, total, onChange }: BasisFieldProps) {
  return (
    <div className="mm-field mm-basis">
      <span className="mm-label">{label}</span>
      <Select
        size="small"
        className="field-select"
        value={basis.ability}
        aria-label={`Ability for ${sets}`}
        onChange={(e) => onChange({ ...basis, ability: e.target.value as Ability })}
      >
        {ABILITY_OPTIONS}
      </Select>
      <span className="mm-suffix">{fixed} +</span>
      <NumberField
        value={basis.plus}
        min={-10}
        max={10}
        onCommit={(plus) => onChange({ ...basis, plus })}
        ariaLabel={`Added to ${sets}`}
        className="field mm-num"
      />
      <span className="mm-mod">= {total}</span>
    </div>
  );
}

/**
 * Which ability an entry's numbers follow, and the way to put them on another.
 *
 * "Typed" is numbers that stay as written, whether somebody chose that or they
 * matched no ability. An entry with no number that comes from the stats has
 * nothing to pick.
 */
function BasisPick({ entry, sb, onPick }: {
  entry: Entry; sb: StatBlock; onPick: (entry: Entry, on: Ability | 'typed') => void;
}) {
  const shown = shownPick(entry, sb);
  if (!shown) return null;
  return (
    <Select
      size="small"
      className="field-select mm-basis-pick"
      value={shown}
      aria-label="Ability for these numbers"
      onChange={(e) => onPick(entry, e.target.value as Ability | 'typed')}
    >
      {ABILITY_OPTIONS}
      <option value="typed">Typed</option>
      {/* Reads the same, and leaves the one above free to be chosen for good. */}
      {shown === 'left' && <option value="left" hidden disabled>Typed</option>}
    </Select>
  );
}

/* ---------------- Chip picker ---------------- */

interface ChipPickerProps {
  options: readonly string[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** Adds a free-text box for anything the preset list does not cover. */
  custom?: boolean;
}

/**
 * Toggle chips for the standard vocabulary, plus anything typed in.
 *
 * The preset list is never exhaustive — "damage from nonmagical attacks" and
 * homebrew conditions have to be expressible — so a custom entry is kept in
 * the same array and rendered as a removable chip.
 */
export function ChipPicker({ options, selected, onChange, custom }: ChipPickerProps) {
  const [draft, setDraft] = useState('');
  const extras = selected.filter((s) => !options.includes(s));

  const toggle = (opt: string) => {
    onChange(selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt]);
  };

  const add = () => {
    const v = draft.trim();
    if (!v || selected.includes(v)) { setDraft(''); return; }
    onChange([...selected, v]);
    setDraft('');
  };

  return (
    <div className="mm-chips">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          className={`chip${selected.includes(o) ? ' on' : ''}`}
          aria-pressed={selected.includes(o)}
          onClick={() => toggle(o)}
        >
          {o}
        </button>
      ))}
      {extras.map((o) => (
        <button
          key={o}
          type="button"
          className="chip on custom"
          onClick={() => toggle(o)}
          title="Remove"
        >
          {o} <XIcon size={12} />
        </button>
      ))}
      {custom && (
        <span className="mm-chip-add">
          <TextInput
            type="text"
            size="small"
            className="field-select ui-field mm-text"
            aria-label="Add"
            value={draft}
            placeholder="Add…"
            onChange={(e) => setDraft(e.target.value)}
            /* Text left in the box is added, as if by the button. */
            onBlur={add}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          />
          <Button size="small" className="ui-btn" onClick={add} disabled={!draft.trim()}>Add</Button>
        </span>
      )}
    </div>
  );
}

/** A note, not a block — the choice stands, you are just told what it costs. */
export function Warnings({ picks }: { picks: UnusualChoice[] }) {
  if (!picks.length) return null;
  return (
    <div className="mm-warn" role="note">
      {picks.map((p) => (
        <p key={p.value}>
          <b>{p.value} is unusual for a monster.</b> {p.why}
        </p>
      ))}
    </div>
  );
}

/* ---------------- Tiered picker ---------------- */

export interface TierRow {
  id: string;
  name: string;
  tier: ProficiencyTier;
  /** What the check totals at the current tier. */
  bonus: number;
}

/**
 * Chips that cycle none to proficient to expertise.
 *
 * One control rather than a checkbox plus a separate expertise toggle: a
 * skill is at exactly one of three levels, and cycling keeps the list dense
 * enough to show all nineteen checks at once.
 */
export function TierPicker({ rows, onCycle }: { rows: TierRow[]; onCycle: (id: string) => void }) {
  return (
    <div className="mm-chips">
      {rows.map((r) => (
        <button
          key={r.id}
          type="button"
          className={`chip tier-${r.tier}`}
          title={`${r.name}: ${PROFICIENCY_LABEL[r.tier]}`}
          aria-label={`${r.name}, ${PROFICIENCY_LABEL[r.tier]}`}
          onClick={() => onCycle(r.id)}
        >
          {r.tier === 'proficient' && <CheckIcon size={12} />}
          {r.tier === 'expertise' && <StarFillIcon size={12} />}
          {r.name}{r.tier !== 'none' && ` ${sign(r.bonus)}`}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Catalogue ---------------- */

/** One thing that can be picked out of a catalogue. */
export interface CatalogOption {
  id: string;
  name: string;
  /** Shown in grey beside the name — the creature it came from, its rating. */
  note?: string;
  text: string;
  kind?: ActionKind;
}

interface CatalogPickerProps {
  placeholder: string;
  /** Null while the catalogue is still on its way. */
  search: ((query: string) => CatalogOption[]) | null;
  onPick: (option: CatalogOption) => void;
  /** Left out where the picker is the whole point of the section it is in. */
  onClose?: () => void;
  note?: string;
  /** An optional switch above the list, for widening what it searches. */
  toggle?: { label: string; on: boolean; onChange: (on: boolean) => void };
  /** The list is not all here yet. */
  isWaiting?: boolean;
}

/**
 * Search a catalogue and pick from it.
 *
 * A dropdown was fine for twenty hand-written presets. A catalogue of
 * hundreds is past the point where scrolling a select is any use at all, so
 * this is a box you type in and a list of what matched.
 */
export function CatalogPicker({
  placeholder, search, onPick, onClose, note, toggle, isWaiting,
}: CatalogPickerProps) {
  const [query, setQuery] = useState('');
  const results = search ? search(query) : [];

  return (
    <div className="mm-catalog">
      <div className="mm-catalog-top">
        <TextInput
          type="search"
          size="small"
          className="field-select ui-field mm-text"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
        {onClose && <Button size="small" className="ui-btn" onClick={onClose}>Close</Button>}
      </div>
      {note && <p className="mm-note">{note}</p>}
      {toggle && (
        <label className="mm-check mm-catalog-toggle">
          <Checkbox
            checked={toggle.on}
            onChange={(e) => toggle.onChange(e.target.checked)}
          />
          {toggle.label}
        </label>
      )}
      {(!search || isWaiting) && <Fetching what={search ? 'The other creatures' : 'The list'} />}
      {search && !results.length && (
        <p className="mm-note">Nothing matches “{query}”.</p>
      )}
      <div className="mm-catalog-list">
        {results.slice(0, ROWS_SHOWN).map((o) => (
          <button
            key={o.id}
            type="button"
            className="mm-catalog-row"
            onClick={() => onPick(o)}
          >
            <span className="mm-catalog-name">{o.name}</span>
            {o.note && <span className="mm-catalog-note">{o.note}</span>}
          </button>
        ))}
        {results.length > ROWS_SHOWN && (
          <p className="mm-note">
            Only the first {ROWS_SHOWN} are listed. Type more of a name to find the rest.
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------------- Progress ---------------- */

/**
 * A bar, and nothing else.
 *
 * What a task is doing at each moment is the task's business. "Loading
 * language traineddata 42%" tells somebody waiting for their stat block
 * nothing they can act on, and reads as the machine talking about itself.
 * How far along it is, they can act on: they know whether to wait.
 *
 * Leave `value` out for work whose length is not known, and the bar paces
 * instead of filling.
 */
export function Progress({ value, label }: { value?: number; label: string }) {
  const known = typeof value === 'number';
  return (
    <div
      className="mm-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(value * 100) : undefined}
    >
      <div
        className={`mm-progress-fill${known ? '' : ' waiting'}`}
        style={known ? { width: `${Math.round(value * 100)}%` } : undefined}
      />
    </div>
  );
}

/**
 * A new page asks for the lists again, and after an update of the site it asks for the new ones.
 * Without a connection it would be the browser's error page, so the site has to answer first.
 */
const tryAgain = (): void => {
  fetch(location.href, { cache: 'no-store' })
    .then((page) => { if (page.ok) location.reload(); }, () => {});
};

/** Stands in for a catalogue: a bar while it is on its way, and a way to ask again if it could not be fetched. */
export function Fetching({ what = 'The list' }: { what?: string }) {
  const hasFailed = useSyncExternalStore(watchDownloads, downloadFailed);
  if (!hasFailed) return <Progress label="Fetching the catalogue" />;
  return (
    <p className="mm-note" role="alert">
      {what} could not be fetched. Check your connection.{' '}
      <Button size="small" className="ui-btn" onClick={tryAgain}>Try again</Button>
    </p>
  );
}

/* ---------------- Entry list ---------------- */

/** Where an entry list gets its browse button from. */
export interface EntryCatalog {
  buttonLabel: string;
  placeholder: string;
  note?: string;
  /** Null until the catalogue has arrived. */
  search: ((query: string) => CatalogOption[]) | null;
}

interface EntryListProps {
  /** The monster the entries belong to, whose stats their numbers follow. */
  sb: StatBlock;
  entries: Entry[];
  onChange: (next: Entry[]) => void;
  /** A change that throws an entry or its text away, and what to say about it. */
  onReplace: (next: Entry[], said: string) => void;
  /** The way back from the last of those, while it stands. */
  undo: Undo | null;
  onPutBack: () => void;
  /** An entry's numbers put on another ability, or on none. */
  onPick: (entry: Entry, on: Ability | 'typed') => void;
  addLabel: string;
  namePlaceholder: string;
  textPlaceholder: string;
  /** Shows the action / bonus action / reaction selector on each entry. */
  kinded?: boolean;
  /** Lets each entry be filled from a catalogue. */
  catalog?: EntryCatalog;
}

export function EntryList({
  sb, entries, onChange, onReplace, undo, onPutBack, onPick,
  addLabel, namePlaceholder, textPlaceholder, kinded, catalog,
}: EntryListProps) {
  /* Which entry has the catalogue open under it, by id. One at a time: two
     open search boxes in a narrow column is a list you cannot read. */
  const [browsing, setBrowsing] = useState<string | null>(null);
  const patch = (i: number, part: Partial<Entry>) => {
    onChange(entries.map((e, j) => (i === j ? { ...e, ...part } : e)));
  };
  /* What comes out of a list was written for some other monster, so its
     numbers are made this one's, and any ability picked for the old text goes. */
  const replace = (i: number, entry: Entry) => {
    const next = entries.map((e, j) => (i === j ? fill(entry, sb) : e));
    onReplace(next, `Replaced ${entries[i]!.name.trim() || 'what was typed'}.`);
  };

  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= entries.length) return;
    const next = [...entries];
    const a = next[i]!;
    next[i] = next[j]!;
    next[j] = a;
    onChange(next);
  };

  return (
    <div className="mm-entries">
      {/* Here even when it is empty, like the one above the preview. */}
      <p className="mm-note" role="status">
        {undo && <>{undo.said} <PutBack undo={undo} onPutBack={onPutBack} /></>}
      </p>
      {entries.map((e, i) => (
        <div className="mm-entry" key={e.id}>
          <div className="mm-entry-top">
            <TextInput
              type="text"
              size="small"
              className="field-select ui-field mm-text mm-entry-name"
              value={e.name}
              placeholder={namePlaceholder}
              aria-label="Name"
              onChange={(ev) => patch(i, { name: ev.target.value })}
            />
            <IconButton
              size="small" className="ui-btn" icon={ArrowUpIcon} aria-label="Move up"
              disabled={i === 0} onClick={() => move(i, -1)}
            />
            <IconButton
              size="small" className="ui-btn" icon={ArrowDownIcon} aria-label="Move down"
              disabled={i === entries.length - 1} onClick={() => move(i, 1)}
            />
            <IconButton
              size="small" className="ui-btn" icon={XIcon} aria-label="Delete"
              onClick={() => onReplace(entries.filter((_, j) => j !== i), `Deleted ${e.name.trim() || 'an entry'}.`)}
            />
          </div>
          {(kinded || catalog) && (
            <div className="mm-entry-controls">
              {kinded && (
                <Select
                  size="small"
                  className="field-select"
                  value={kindOf(e)}
                  aria-label="Kind"
                  onChange={(ev) => patch(i, { kind: ev.target.value as ActionKind })}
                >
                  {ACTION_KINDS.map((k) => (
                    <option key={k} value={k}>{ACTION_KIND_LABEL[k]}</option>
                  ))}
                </Select>
              )}
              {catalog && (
                <Button
                  size="small"
                  className="ui-btn"
                  aria-expanded={browsing === e.id}
                  onClick={() => setBrowsing(browsing === e.id ? null : e.id)}
                >
                  {catalog.buttonLabel}
                </Button>
              )}
              {kinded && (
              <>
              {/* Loads into THIS entry rather than making another one, so a
                  preset is a starting point for what you are writing. */}
              <Select
                size="small"
                className="field-select"
                value=""
                aria-label="Load a preset into this action"
                onChange={(ev) => {
                  const p = presetById(ev.target.value);
                  if (p) replace(i, { ...e, name: p.name, text: p.text, kind: p.kind });
                }}
              >
                <option value="">Load a preset…</option>
                {PRESET_GROUPS.map((g) => (
                  <optgroup key={g} label={g}>
                    {ACTION_PRESETS.filter((x) => x.group === g).map((x) => (
                      <option key={x.id} value={x.id}>{x.label}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
              </>
              )}
              <BasisPick entry={e} sb={sb} onPick={onPick} />
            </div>
          )}
          {catalog && browsing === e.id && (
            <CatalogPicker
              placeholder={catalog.placeholder}
              {...(catalog.note ? { note: catalog.note } : {})}
              search={catalog.search}
              onClose={() => setBrowsing(null)}
              onPick={(o) => {
                /* Into the entry being written, the same as the presets: a
                   catalogue trait is a starting point, not a finished one. */
                replace(i, { ...e, name: o.name, text: o.text, ...(o.kind ? { kind: o.kind } : {}) });
                setBrowsing(null);
              }}
            />
          )}
          <textarea
            className="field mm-textarea"
            rows={3}
            value={e.text}
            placeholder={textPlaceholder}
            aria-label="Description"
            onChange={(ev) => patch(i, { text: ev.target.value })}
          />
          {/* With no row above, it goes below: it appears as a number is typed,
              and above it would push the box being typed in down. */}
          {!(kinded || catalog) && <BasisPick entry={e} sb={sb} onPick={onPick} />}
        </div>
      ))}
      <Button
        size="small"
        className="ui-btn mm-add"
        leadingVisual={PlusIcon}
        onClick={() => onChange([...entries,
          { id: newEntryId(), name: '', text: '', ...(kinded ? { kind: 'action' as ActionKind } : {}) }])}
      >
        {addLabel}
      </Button>
    </div>
  );
}

export interface MenuChoice { label: string; onPick: () => void }

/**
 * A button that opens a short list of choices.
 *
 * The export formats share one of these rather than a button each: the
 * toolbar holds a single line on a normal window, and every format added as
 * its own button pushed the last one onto a second line, which comes out of
 * the height the preview has to show the block in.
 */
export function MenuButton({ label, choices }: { label: string; choices: MenuChoice[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (ref.current?.contains(document.activeElement)) ref.current.querySelector('button')?.focus();
      setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="mm-menu" ref={ref}>
      <Button
        size="small"
        className="ui-btn"
        trailingVisual={TriangleDownIcon}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </Button>
      {open && (
        <div className="mm-menu-list" role="menu">
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              role="menuitem"
              className="mm-menu-item"
              onClick={() => { setOpen(false); c.onPick(); }}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
