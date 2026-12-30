import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { MouseEvent } from "react";
import { Button } from "@primer/react";
import {
  ABILITIES,
  ABILITY_LABEL,
  ALIGNMENTS,
  CONDITIONS,
  CREATURE_TYPES,
  DAMAGE_TYPES,
  NEXT_TIER,
  LANGUAGES,
  SIZES,
  SKILLS,
  UNUSUAL_CONDITION_IMMUNITIES,
  UNUSUAL_DAMAGE_IMMUNITIES,
  UNUSUAL_RESISTANCES,
  abilityMod,
  defaultStatBlock,
  derive,
  sign,
  unusualPicks,
} from "../../lib/statblock.ts";
import type {
  Ability,
  EntrySection,
  Entry,
  ProficiencyTier,
  SizeId,
  StatBlock,
} from "../../lib/statblock.ts";
import type { CrRow } from "../../lib/types.ts";
import {
  letFollow,
  matching,
  pick,
  restat,
  settingsOf,
  totalOf,
} from "../../lib/linked.ts";
import type { Run } from "../../lib/linked.ts";
import { nameThem } from "../../lib/undo.ts";
import type { Press, Undo } from "../../lib/undo.ts";
import { toMarkdown, toPlainText } from "../../lib/statblockText.ts";
import { roll20Filename, toRoll20Json } from "../../lib/roll20.ts";
import { drawStatBlock, paletteFromPage } from "../../lib/statblockCanvas.ts";
import { imageFilename } from "../../lib/statblockImage.ts";
import { fiveToolsFilename, toFiveToolsJson } from "../../lib/fivetools.ts";
import { foundryFilename, toFoundryJson } from "../../lib/foundry.ts";
import {
  findSelfName,
  renameThroughout,
  selfNameFor,
} from "../../lib/rename.ts";
import {
  looksLikeStatBlock,
  parseStatBlock,
} from "../../lib/parseStatBlock.ts";
import type { ParseReport } from "../../lib/parseStatBlock.ts";
import { imageFrom, readImage, warmUp } from "../../lib/ocr.ts";
import { needsHelp, readerUrl, readWithAi, spentToday } from "../../lib/aiParse.ts";
import type { Outcome } from "../../lib/aiParse.ts";
import { AI_MAX_INPUT } from "../../lib/aiSchema.ts";
import {
  LIBRARY_KEY,
  forgetMonster,
  putBackMonster,
  saveMonster,
  savedMonsters,
  shelfKey,
  shelfName,
} from "../../lib/library.ts";
import type { SavedMonster } from "../../lib/library.ts";
import { NOT_STORED, watchStored } from "../../hooks/usePersistentState.ts";
import { PutBack } from "../Fields.tsx";
import { StatBlockPreview } from "./StatBlockPreview.tsx";
import {
  BasisField,
  CatalogPicker,
  CheckField,
  ChipPicker,
  EntryList,
  MenuButton,
  NumField,
  Progress,
  Section,
  SelectField,
  TextField,
  TierPicker,
  Warnings,
} from "./EditorBits.tsx";
import type { CatalogOption, EntryCatalog, TierRow } from "./EditorBits.tsx";
import {
  fromMonsterBook,
  loadTemplates,
  loadTraits,
  searchTemplates,
  searchTraits,
  templateBlock,
} from "../../lib/catalog.ts";
import type { CatalogTrait, MonsterTemplate } from "../../lib/catalog.ts";
import {
  openedTemplates,
  subscribe,
  unlockGeneration,
} from "../../lib/vault.ts";

/** Initiative shares the skills list, so it needs an id that no skill uses. */
const INITIATIVE_ID = "@initiative";

/**
 * The creature catalogue, fetched the first time anyone wants it.
 *
 * Five hundred stat blocks is most of a megabyte, and it has no business in
 * the first load of a calculator that most people never scroll past. It is
 * built as a chunk of its own, and this pulls it in when the section that
 * needs it opens. The second value is whether more are still on their way.
 */
function useTemplates(wanted: boolean): [readonly MonsterTemplate[] | null, boolean] {
  const [list, setList] = useState<readonly MonsterTemplate[] | null>(null);
  useEffect(() => {
    if (!wanted || list) return;
    let live = true;
    void loadTemplates().then((l) => {
      if (live) setList(l);
    });
    return () => {
      live = false;
    };
  }, [wanted, list]);

  /* The password is a door somebody can walk through while this list is on
     screen, so the vault is watched rather than read once. */
  const generation = useSyncExternalStore(
    subscribe,
    unlockGeneration,
    unlockGeneration,
  );
  const [opened, setOpened] = useState<readonly MonsterTemplate[] | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void openedTemplates().then((l) => {
      if (live) setOpened(l);
    });
    return () => {
      live = false;
    };
  }, [wanted, generation]);

  const all = useMemo(() => {
    if (!list || !opened?.length) return list;
    return [...list, ...opened].sort((a, b) => a.name.localeCompare(b.name));
  }, [list, opened]);
  return [all, opened === null];
}

/** Near-identical wordings need the creature's name to tell them apart. */
const traitOption = (t: CatalogTrait): CatalogOption => ({
  id: t.id,
  name: t.name,
  note: t.count > 1 ? `${t.example} and ${t.count - 1} more` : t.example,
  text: t.text,
});

/* Which book, not just which page. Three thousand creatures come from a
   hundred of them, and the book is what tells two near-namesakes apart. */
const templateOption = (t: MonsterTemplate): CatalogOption => ({
  id: t.id,
  name: t.name,
  note: `CR ${t.cr} · ${[t.source, t.page || null].filter(Boolean).join(" ")}`,
  text: "",
});

/** The trait catalogue, fetched the first time a trait section is opened. */
function useTraits(wanted: boolean): readonly CatalogTrait[] | null {
  const [list, setList] = useState<readonly CatalogTrait[] | null>(null);
  useEffect(() => {
    if (!wanted || list) return;
    let live = true;
    void loadTraits().then((l) => {
      if (live) setList(l);
    });
    return () => {
      live = false;
    };
  }, [wanted, list]);
  return list;
}

/** What the reader made of some pasted text, laid out for reading. */
function ParseSummary({ report }: { report: ParseReport }) {
  const column = (title: string, lines: string[], tone?: string) =>
    (lines.length ? (
      <div className={`mm-parse-col${tone ? ` ${tone}` : ""}`}>
        <h4>{title}</h4>
        <ul>
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    ) : null);

  return (
    <div className="mm-parse">
      {column("Read", report.took)}
      {column("Does not add up", report.unsure, "unsure")}
      {column("Not found", report.missing, "missing")}
    </div>
  );
}

interface Props {
  sb: StatBlock;
  onChange: (next: StatBlock) => void;
  /** Puts a monster in the editor, and scores it. */
  onLoad: (block: StatBlock, name: string) => void;
  /** A change that throws work away, what was pressed for it, and what to say about it. */
  onReplace: (next: StatBlock, press: Press, said: string) => void;
  /** Fills the calculator in from the monster, as the title bar's button does. */
  onVibeCheck: () => void;
  /** The way back from the last press that threw work away, while it stands. */
  undo: Undo | null;
  onPutBack: () => void;
  row: CrRow;
  /** The shelf is being copied to a Google account, so the note can say so. */
  synced: boolean;
}

/** "Rend and Bite now match these stats." */
function whichMatch(entries: Entry[]): string {
  const who = new Intl.ListFormat("en-GB").format(nameThem(entries));
  return `${who} now ${entries.length === 1 ? "matches" : "match"} these stats.`;
}

export function MonsterMakerBody({
  sb,
  onChange,
  onLoad,
  onReplace,
  onVibeCheck,
  undo,
  onPutBack,
  row,
  synced,
}: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (id: string) => setOpen((cur) => (cur === id ? null : id));

  const d = useMemo(() => derive(sb, row), [sb, row]);

  /* Pasting is the common way in for a homebrew block: it is read, shown, and
     only put into the editor once somebody has looked at what was read. */
  const [pasted, setPasted] = useState("");
  /* The last text that arrived in one piece (a paste, a drop, a picture's
     words, the clipboard button) rather than a key at a time. Only that is
     sent to the AI reader without being asked. */
  const [whole, setWhole] = useState<string | null>(null);
  const arrive = useCallback((text: string) => {
    setWhole(text);
    setPasted(text);
  }, []);
  /* Whether the paste about to land replaces everything in the box, taken
     before it lands, since afterwards the old text is gone. */
  const pastesOverAll = useRef(false);

  /* A picture goes the same way, once the words are off it. How far along it
     is, and separately whether it went wrong — a failure is worth words, a
     bar in flight is not. */
  const [reading, setReading] = useState<number | null>(null);
  const [readFailed, setReadFailed] = useState<string | null>(null);
  /* Reads finish in the order of how long they take, not of when they were
     asked for: a second picture chosen while a large first one is still being
     read can come back first, and the first then landed on top of it. The
     newest choice is the one that counts, so an older read that finishes late
     is dropped, and so is its progress. */
  const pictureRun = useRef(0);
  const readPicture = useCallback((file: Blob | null) => {
    if (!file) return;
    const run = ++pictureRun.current;
    const current = () => run === pictureRun.current;
    setReadFailed(null);
    setReading(0);
    void readImage(file, (f) => { if (current()) setReading(f); })
      .then((text) => { if (current()) arrive(text); })
      .catch((e: unknown) => {
        if (current()) {
          setReadFailed(
            e instanceof Error ? e.message : "The picture could not be read.",
          );
        }
      })
      .finally(() => { if (current()) setReading(null); });
  }, [arrive]);
  /* Text put in the box, or taken out of it, is newer than a picture still being read. */
  const dropRead = useCallback(() => {
    pictureRun.current++;
    setReading(null);
  }, []);
  /* Straight off the clipboard, without the detour through the box.
     Pasting into a textarea to get at what you already copied is a step that
     only makes sense once you know the box is there, and the picture case is
     worse — there is nothing about a text box that says you may drop an image
     on it. One button takes whichever of the two is on the clipboard.

     Reading the clipboard is a privilege the browser may refuse, so the
     failure has to be a real sentence: it is the one case where somebody has
     to be told to do it the other way. */
  const pasteFromClipboard = useCallback(async () => {
    setReadFailed(null);
    try {
      const items = await navigator.clipboard.read();
      const find = async (kind: string): Promise<Blob | undefined> => {
        for (const item of items) {
          const type = item.types.find((t) => t.startsWith(kind));
          if (type) return item.getType(type);
        }
      };
      /* A picture is often copied with its address or file name beside it, and
         the picture is the thing that was meant. Word does the opposite: it
         puts a picture of the words beside them, and then the words are. */
      const text = (await (await find("text/plain"))?.text()) ?? "";
      const image = await find("image/");
      if (image && !looksLikeStatBlock(text)) readPicture(image);
      else if (text.trim()) { dropRead(); arrive(text); }
      else setReadFailed("There is nothing on the clipboard to read.");
    } catch {
      setReadFailed(
        "This browser will not let the page read your clipboard. Paste into the box above instead.",
      );
    }
  }, [readPicture, arrive, dropRead]);

  /* The built-in reader, at once and on every keystroke. */
  const raw = useMemo(
    () => (looksLikeStatBlock(pasted) ? parseStatBlock(pasted) : null),
    [pasted],
  );

  /* The AI reader, for text that arrived whole. It is a request to a free
     Worker whose daily allowance every visitor shares, so typed text is never
     sent on its own: each pause in typing a goblin by hand would spend a read
     on half a goblin. "Try the AI reader" sends it when somebody wants that.
     An answer is kept for the exact text it was about, so going back to that
     text costs nothing. Whatever it does not manage — no Worker, allowance
     spent, too slow, a bad answer — leaves the built-in reader's result
     standing, and that can be used at any time without waiting for it. */
  const [ai, setAi] = useState<{ text: string; outcome: Outcome } | null>(null);
  const [thinking, setThinking] = useState(false);
  /* The text somebody asked the AI reader about by hand, overriding the
     judgement that the built-in reading was good enough. A new object each
     time, so that asking again about the same text sends it again. */
  const [forced, setForced] = useState<{ text: string } | null>(null);
  const answered = useRef(new Map<string, Outcome>());
  /* Decided here as well as in readWithAi, so that a block that does not
     need the AI never shows the bar at all. Worked out while rendering rather
     than set from the effect below: a state update there on every keystroke
     queues a render behind each key, and keys that arrive fast enough pile
     those up until React stops them as an infinite loop. */
  const isForced = forced?.text === pasted;
  const skipped = !!raw && !!readerUrl() && !isForced &&
    (whole !== pasted || needsHelp(raw) === null);
  useEffect(() => {
    const known = raw ? answered.current.get(pasted) : undefined;
    if (known) setAi({ text: pasted, outcome: known });
    if (!raw || !readerUrl() || known || skipped) {
      /* Only when it is on: even an update to the same value queues a render.
         Read from this render on purpose; as a dependency, the request
         switching it on would cancel itself. */
      if (thinking) setThinking(false);
      return;
    }
    const cancel = new AbortController();
    const settle = window.setTimeout(() => {
      setThinking(true);
      void readWithAi(pasted, raw, { signal: cancel.signal, force: isForced }).then((outcome) => {
        if (cancel.signal.aborted) return;
        if (outcome.via === "ai") answered.current.set(pasted, outcome);
        setAi({ text: pasted, outcome });
        setThinking(false);
      });
    }, 600);
    return () => {
      window.clearTimeout(settle);
      cancel.abort();
    };
  }, [pasted, raw, forced, whole]);

  /* A kept answer first, then the skip, then whatever the last request for
     this text came back with. */
  const outcome: Outcome | null =
    ai?.text === pasted && (ai.outcome.via === "ai" || !skipped) ? ai.outcome
      : skipped ? { via: "skipped" } : null;
  const parsed = outcome?.via === "ai" ? outcome.result : raw;

  const [templates, isWaiting] = useTemplates(open === "template");
  const traits = useTraits(open === "traits");
  const traitCatalog: EntryCatalog = useMemo(
    () => ({
      buttonLabel: "Browse traits",
      placeholder: "Search traits\u2026",
      note: traits
        ? `${traits.length} traits to start from. Picking one fills the entry you are on.`
        : "",
      search: traits
        ? (query) => searchTraits(traits, query).map(traitOption)
        : null,
    }),
    [traits],
  );
  /* Adventures are two thirds of the catalogue and the worse two thirds to
     search: their bestiaries are largely renamed stock monsters and one-off
     NPCs. Off unless asked for, and the switch says how many are behind it so
     nobody has to wonder whether the list is broken. */
  const [adventures, setAdventures] = useState(false);
  const [pool, hidden] = useMemo(() => {
    if (!templates) return [null, 0] as const;
    const books = templates.filter(fromMonsterBook);
    return [adventures ? templates : books, templates.length - books.length] as const;
  }, [templates, adventures]);

  /* The shelf. Held in state rather than read on every render; the library
     itself is the record, and is read back whenever anything writes to it:
     this tab, another one, or a creature saved on a phone an hour ago. */
  const [library, setLibrary] = useState<SavedMonster[]>(() => savedMonsters());
  /* What came of the last Save, for as long as the editor and the shelf both
     hold what they held then. */
  const [kept, setKept] = useState<{ sb: StatBlock; stored: boolean } | null>(null);
  useEffect(() => watchStored((key) => {
    if (key !== LIBRARY_KEY) return;
    setLibrary(savedMonsters());
    setKept(null);
  }), []);
  /* A page that comes back from the back/forward cache heard of no changes. */
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) setLibrary(savedMonsters()); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  /* Forgetting reaches every synced device, so it holds on to what it took
     off the shelf, on the same terms as Clear's undo: the offer stands until
     the editor changes or something else is saved, and the last one forgotten
     goes back first. Saving it again lifts the deletion everywhere. */
  const [forgotten, setForgotten] = useState<{
    sb: StatBlock;
    monsters: SavedMonster[];
  } | null>(null);
  /* A sync that renames the open monster has not edited it. */
  const isSameDraft = (was: StatBlock) =>
    (Object.keys(sb) as (keyof StatBlock)[]).every((k) => k === "name" || was[k] === sb[k]);
  const undoable = forgotten && isSameDraft(forgotten.sb) ? forgotten.monsters : [];
  const lastForgotten = undoable.at(-1);
  const keep = () => {
    setForgotten(null);
    setKept({ sb, stored: saveMonster(sb) });
  };
  const forget = (m: SavedMonster) => {
    if (forgetMonster(m.id)) setForgotten({ sb, monsters: [...undoable, m] });
    else setKept({ sb, stored: false });
  };
  const unforget = (m: SavedMonster) => {
    if (putBackMonster(m)) setForgotten({ sb, monsters: undoable.slice(0, -1) });
    else setKept({ sb, stored: false });
  };
  const savedAs = shelfName(sb);
  const isKept = kept?.sb === sb && kept.stored;
  const already = useMemo(
    () => library.some((m) => shelfKey(m.name) === shelfKey(savedAs)),
    [library, savedAs],
  );

  /* The rating a creature was published at, for as long as it is in the
     editor as published. */
  const [published, setPublished] = useState<{ sb: StatBlock; name: string; cr: string } | null>(null);
  const pickTemplate = (option: CatalogOption) => {
    const t = pool?.find((x) => x.id === option.id);
    if (!t) return;
    const block = templateBlock(t);
    setPublished({ sb: block, name: t.name, cr: t.cr });
    onLoad(block, t.name);
  };

  /* "Copied" is a transient label on the button that pressed it. The timer is
     held in a ref so a second press restarts it instead of stacking. */
  const [copied, setCopied] = useState<"md" | "txt" | "png" | "cr" | "fail" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Put the label back to normal once it has been read. */
  const clearLater = useCallback(() => {
    timer.current = setTimeout(() => setCopied(null), 1600);
  }, []);

  const copy = useCallback(
    (which: "md" | "txt") => {
      const text = which === "md" ? toMarkdown(sb, d) : toPlainText(sb, d);
      clearTimeout(timer.current);
      void navigator.clipboard
        .writeText(text)
        .then(() => setCopied(which))
        .catch(() => setCopied("fail"))
        .finally(() => clearLater());
    },
    [sb, d, clearLater],
  );

  /* The report opens above this pane and pushes it down, so the page is
     scrolled by as much and the button stays under the pointer. */
  const vibeCheck = (e: MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget;
    const { top } = button.getBoundingClientRect();
    clearTimeout(timer.current);
    flushSync(() => {
      onVibeCheck();
      setCopied("cr");
    });
    window.scrollBy({ top: button.getBoundingClientRect().top - top, behavior: "instant" });
    clearLater();
  };

  /** Hand the browser a file. Roll20 imports one, and so does a picture. */
  const download = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, []);

  /* 5etools reads a homebrew file, which is one creature inside a wrapper
     that names where it came from. */
  const downloadFiveTools = useCallback(() => {
    download(
      new Blob([toFiveToolsJson(sb, d, { cr: d.cr })], { type: "application/json" }),
      fiveToolsFilename(sb),
    );
  }, [sb, d, download]);

  /* Foundry takes an actor file through "Import Data" on an NPC. */
  const downloadFoundry = useCallback(() => {
    download(
      new Blob([toFoundryJson(sb, d)], { type: "application/json" }),
      foundryFilename(sb),
    );
  }, [sb, d, download]);

  const downloadRoll20 = useCallback(() => {
    download(
      new Blob([toRoll20Json(sb, d)], { type: "application/json" }),
      roll20Filename(sb),
    );
  }, [sb, d, download]);

  /* One column or two, the same choice the preview is showing. Drawn at
     twice the size so it is still sharp when somebody zooms in on it. */
  const [columns, setColumns] = useState<1 | 2>(1);

  /* The prose calls the creature something — "the wolf" — and renaming the
     block does not rename that. Finding every one by hand across the traits
     and the actions is the tedious half of making a published monster yours. */
  const spoken = useMemo(() => findSelfName(sb), [sb]);
  const wanted = selfNameFor(sb.name);
  const renamable =
    spoken && wanted && spoken.noun !== wanted ? { ...spoken, wanted } : null;

  const applyRename = useCallback(() => {
    if (!renamable) return;
    onChange(renameThroughout(sb, renamable.noun, renamable.wanted).next);
  }, [sb, renamable, onChange]);

  const pngBlob = useCallback((): Promise<Blob> => {
    const host = document.querySelector(".sb") ?? document.documentElement;
    const canvas = document.createElement("canvas");
    drawStatBlock(canvas, sb, d, { columns }, paletteFromPage(host), 2);
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("the canvas gave no image")),
        "image/png",
      );
    });
  }, [sb, d, columns]);

  const copyImage = useCallback(() => {
    clearTimeout(timer.current);
    /* The picture goes over as a promise rather than being awaited first.
       Safari only takes a clipboard write that is still inside the click that
       asked for it, and awaiting the canvas would let that click end. */
    void navigator.clipboard
      .write([new ClipboardItem({ "image/png": pngBlob() })])
      .then(() => setCopied("png"))
      .catch(() => setCopied("fail"))
      .finally(() => clearLater());
  }, [pngBlob, clearLater]);

  const downloadImage = useCallback(() => {
    void pngBlob().then((blob) => download(blob, imageFilename(sb, columns)));
  }, [pngBlob, sb, columns, download]);

  const set = <K extends keyof StatBlock>(key: K, value: StatBlock[K]) => {
    onChange({ ...sb, [key]: value });
  };

  /* The scores, the proficiency bonus, the two settings and the pick on an
     entry all rewrite numbers in the entries. Rewriting somebody's text calls
     for a way back, offered on Clear's terms: until anything else is edited. */
  const [run, setRun] = useState<Run | null>(null);
  const apply = (next: Run) => {
    setRun(next);
    onChange(next.now);
  };
  const setStats = (change: Partial<StatBlock>) =>
    apply(restat(run, sb, change));
  const pickBasis = (entry: Entry, on: Ability | "typed") =>
    apply(pick(run, sb, entry, on));
  const settings = useMemo(() => settingsOf(sb), [sb]);
  const matches = useMemo(() => matching(sb), [sb]);

  /** What the four lists of entries have in common. */
  const entryList = (section: EntrySection) => {
    const withEntries = (list: Entry[]): StatBlock => ({
      ...sb,
      entries: { ...sb.entries, [section]: list },
    });
    return {
      sb,
      entries: sb.entries[section],
      onChange: (list: Entry[]) => onChange(withEntries(list)),
      onReplace: (list: Entry[], said: string) => onReplace(withEntries(list), section, said),
      undo: undo?.press === section ? undo : null,
      onPutBack,
      onPick: pickBasis,
    };
  };
  /* Initiative rides with the skills: it is the same kind of d20 check, and
     a creature can be proficient or expert at it the same way. */
  const checkRows: TierRow[] = [
    {
      id: INITIATIVE_ID,
      name: "Initiative (Dex)",
      tier: sb.initiative,
      bonus: d.initiativeBonus,
    },
    ...SKILLS.map((skill) => ({
      id: skill.id,
      name: skill.name,
      tier: sb.skills[skill.id] ?? ("none" as ProficiencyTier),
      bonus: d.skillBonus[skill.id] ?? d.mods[skill.ability],
    })),
  ];

  const trainedCount = checkRows.filter((r) => r.tier !== "none").length;

  const cycleCheck = (id: string) => {
    if (id === INITIATIVE_ID) {
      set("initiative", NEXT_TIER[sb.initiative]);
      return;
    }
    const next = NEXT_TIER[sb.skills[id] ?? "none"];
    const skills = { ...sb.skills };
    if (next === "none") delete skills[id];
    else skills[id] = next;
    set("skills", skills);
  };

  const sec = (id: string, title: string, count?: number) => ({
    title,
    count,
    open: open === id,
    onToggle: () => toggle(id),
  });

  /* The hit dice are chosen to land as close to the hit points as they can,
     but the dice are integers, so an exact match is not always available. */
  const diceGap = d.hitDice.average - d.hp;

  return (
    <div className="mm-panes">
      <div className="mm-editor">
        {/* On a phone the one above the preview is a long way down. */}
        {undo?.press === "load" && (
          <p className="mm-note mm-undo">
            {undo.said} <PutBack undo={undo} onPutBack={onPutBack} />
          </p>
        )}
        <Section {...sec("paste", "Paste a stat block")}>
          <p className="mm-note">
            From Homebrewery, D&amp;D Beyond, a document, a screenshot —
            anywhere. Copy it and press <b>Paste stat block</b>, or use the box
            below. It is read into the editor and scored in the calculator
            above.
          </p>
          <textarea
            className="field mm-textarea"
            rows={5}
            value={pasted}
            placeholder="Paste a stat block here, or drop a screenshot of one…"
            aria-label="Stat block text"
            onChange={(e) => {
              dropRead();
              /* Whole only when nothing typed survives it: a paste over the
                 entire box, or a drop into an empty one. A word pasted into a
                 hand-typed block is still typing. */
              const how = (e.nativeEvent as InputEvent).inputType;
              if (
                (how === "insertFromPaste" && pastesOverAll.current) ||
                (how === "insertFromDrop" && !pasted)
              ) {
                arrive(e.target.value);
              } else {
                setPasted(e.target.value);
              }
            }}
            onPaste={(e) => {
              const box = e.currentTarget;
              pastesOverAll.current =
                box.selectionStart === 0 && box.selectionEnd === box.value.length;
              const image = imageFrom(e.clipboardData);
              if (image && !looksLikeStatBlock(e.clipboardData.getData("text/plain"))) {
                e.preventDefault();
                readPicture(image);
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              /* Fetch the recogniser while the file is still in the air. It
                 is several megabytes and the drop is the first moment we
                 know it will be wanted. */
              warmUp();
            }}
            onDrop={(e) => {
              const image = imageFrom(e.dataTransfer);
              if (image) {
                e.preventDefault();
                readPicture(image);
              }
            }}
          />
          <div className="mm-tools">
            <Button
              size="small" className="ui-btn"
              onClick={() => void pasteFromClipboard()}
            >
              Paste stat block
            </Button>
            <Button as="label" size="small" className="ui-btn mm-pick" onPointerDown={warmUp}>
              Upload stat block image
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  readPicture(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </Button>
            {reading !== null && (
              <Progress value={reading} label="Reading the picture" />
            )}
            {reading === null && thinking && (
              <Progress label="Reading the stat block" />
            )}
          </div>
          {readFailed && <p className="mm-note">{readFailed}</p>}
          {pasted.trim() && !parsed && (
            <p className="mm-note">
              That does not read like a stat block. It wants at least an armour
              class, hit points or an ability line to go on.
            </p>
          )}
          {parsed && (
            <>
              <ParseSummary report={parsed.report} />
              {outcome?.via === "failed" && (
                <p className="mm-note" role="alert">
                  Read by the built-in reader. The AI reader did not answer.
                </p>
              )}
              {outcome?.via === "spent" && (
                <p className="mm-note">
                  Read by the built-in reader. Today&rsquo;s free AI reads are
                  used up; they come back at midnight UTC.
                </p>
              )}
              <div className="mm-tools">
                <Button
                  size="small" className="ui-btn" labelWrap
                  onClick={() => onLoad(parsed.block, parsed.block.name || "Monster")}
                >
                  Use {parsed.block.name || "it"}
                </Button>
                <Button
                  size="small" className="ui-btn"
                  onClick={() => { dropRead(); setPasted(""); }}
                >
                  Clear
                </Button>
                {(outcome?.via === "skipped" || outcome?.via === "failed") && !spentToday() &&
                  pasted.length <= AI_MAX_INPUT && (
                    <Button
                      size="small" className="ui-btn"
                      title="Typed text, and blocks the built-in reader is confident about, are not sent on their own. Send it if something above is wrong."
                      onClick={() => {
                        setAi(null);
                        setForced({ text: pasted });
                      }}
                    >
                      Try the AI reader
                    </Button>
                )}
              </div>
            </>
          )}
        </Section>

        <Section {...sec("template", "Start from a monster")}>
          <p className="mm-note">
            Loading a creature replaces what is in the editor, so this is
            somewhere to start rather than somewhere to look things up.
          </p>

          {published?.sb === sb && (
            <p className="mm-note">
              Loaded <b>{published.name}</b>, published at CR {published.cr}. The
              Challenge line below is what this calculator makes of it, not
              what the book says — the two are allowed to disagree.
            </p>
          )}
          <CatalogPicker
            placeholder="Search creatures…"
            note={
              pool
                ? `${pool.length} creatures from the monster books, the core rules and the setting books.`
                : ""
            }
            toggle={{
              label: `Include adventures (${hidden} more)`,
              on: adventures,
              onChange: setAdventures,
            }}
            search={
              pool ? (q) => searchTemplates(pool, q).map(templateOption) : null
            }
            isWaiting={isWaiting}
            onPick={pickTemplate}
          />
        </Section>

        <Section {...sec("saved", "Saved monsters", library.length)}>
          <p className="mm-note">
            {synced
              ? "Kept in this browser, and copied to your Google Drive and other devices each time it syncs."
              : "Kept in this browser, not on a server."}{" "}
            Saving under a name that is already here replaces it, so a second
            pass at the same creature does not leave two of them on the shelf.
          </p>
          <Button size="small" className="ui-btn mm-add" labelWrap onClick={keep}>
            {isKept ? "Saved" : already ? "Replace" : "Save"} {savedAs}
          </Button>
          {kept?.sb === sb && !kept.stored && (
            <p className="mm-note" role="alert">{NOT_STORED}</p>
          )}
          {lastForgotten && (
            <p className="mm-note" role="status">
              Forgotten.{" "}
              <Button
                size="small" className="ui-btn" labelWrap
                onClick={() => unforget(lastForgotten)}
              >
                Put back {lastForgotten.name}
              </Button>
            </p>
          )}
          {library.length > 0 && (
            <div className="mm-entries">
              {library.map((m) => (
                <div className="mm-saved" key={m.id}>
                  <button
                    type="button"
                    className="mm-saved-name"
                    title={`Load ${m.name} into the editor`}
                    onClick={() => onLoad(m.block, m.name)}
                  >
                    {m.name}
                  </button>
                  <Button
                    size="small" className="ui-btn"
                    onClick={() => forget(m)}
                  >
                    Forget
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section {...sec("description", "Description")}>
          <TextField
            label="Name"
            value={sb.name}
            onChange={(v) => set("name", v)}
            placeholder="Monster"
          />
          {renamable && (
            <p className="mm-note">
              The traits and actions call it <b>the {renamable.noun}</b>,{" "}
              {renamable.count} time{renamable.count === 1 ? "" : "s"}.{" "}
              <Button size="small" className="ui-btn" labelWrap onClick={applyRename}>
                Call it the {renamable.wanted}
              </Button>
            </p>
          )}
          <SelectField
            label="Size"
            value={sb.size}
            options={SIZES}
            onChange={(v) => set("size", v as SizeId)}
          />
          <SelectField
            label="Type"
            value={sb.type}
            options={CREATURE_TYPES}
            onChange={(v) => set("type", v)}
          />
          <SelectField
            label="Alignment"
            value={sb.alignment}
            options={ALIGNMENTS}
            onChange={(v) => set("alignment", v)}
          />
        </Section>

        <Section {...sec("armor", "Armor")}>
          <NumField
            label="Armor class"
            value={sb.acValue}
            min={0}
            max={40}
            onChange={(n) => set("acValue", n)}
          />
          <TextField
            label="Note"
            value={sb.acNote}
            onChange={(v) => set("acNote", v)}
            placeholder="Natural Armor"
          />
        </Section>

        <Section {...sec("hp", "Hit points")}>
          <NumField
            label="Hit points"
            value={sb.hpValue}
            min={1}
            max={2000}
            onChange={(n) => set("hpValue", n)}
          />
          <CheckField
            label="Show hit dice"
            checked={sb.showHitDice}
            onChange={(b) => set("showHitDice", b)}
          />
          {sb.showHitDice && (
            <p className="mm-note">
              <b>{d.hitDice.text}</b> — {d.hitDice.count}{" "}
              {sb.size.toLowerCase()} dice at Constitution {sign(d.mods.con)}.
              {diceGap !== 0 && (
                <>
                  {" "}
                  These average <b>{d.hitDice.average}</b>, {Math.abs(diceGap)}{" "}
                  {diceGap > 0 ? "above" : "below"} the stated hit points.
                </>
              )}
            </p>
          )}
        </Section>

        <Section {...sec("speed", "Speed")}>
          <NumField
            label="Walk"
            value={sb.speeds.walk}
            min={0}
            max={200}
            suffix="ft."
            onChange={(n) => set("speeds", { ...sb.speeds, walk: n })}
          />
          <NumField
            label="Burrow"
            value={sb.speeds.burrow}
            min={0}
            max={200}
            suffix="ft."
            onChange={(n) => set("speeds", { ...sb.speeds, burrow: n })}
          />
          <NumField
            label="Climb"
            value={sb.speeds.climb}
            min={0}
            max={200}
            suffix="ft."
            onChange={(n) => set("speeds", { ...sb.speeds, climb: n })}
          />
          <NumField
            label="Fly"
            value={sb.speeds.fly}
            min={0}
            max={200}
            suffix="ft."
            onChange={(n) => set("speeds", { ...sb.speeds, fly: n })}
          />
          <NumField
            label="Swim"
            value={sb.speeds.swim}
            min={0}
            max={200}
            suffix="ft."
            onChange={(n) => set("speeds", { ...sb.speeds, swim: n })}
          />
          <CheckField
            label="Can hover"
            checked={sb.speeds.hover}
            onChange={(b) => set("speeds", { ...sb.speeds, hover: b })}
          />
        </Section>

        <Section {...sec("abilities", "Ability scores")}>
          <div className="mm-ability-grid">
            {ABILITIES.map((a) => (
              <div className="mm-ability" key={a}>
                <NumField
                  label={ABILITY_LABEL[a]}
                  value={sb.abilities[a]}
                  min={1}
                  max={30}
                  onChange={(n) =>
                    setStats({ abilities: { ...sb.abilities, [a]: n } })
                  }
                />
                <span className="mm-mod">
                  {sign(abilityMod(sb.abilities[a]))}
                </span>
              </div>
            ))}
          </div>
          <BasisField
            label="Attacks"
            sets="attack bonuses"
            basis={settings.attack}
            fixed={`+ ${d.pb} prof.`}
            total={sign(totalOf("attack", sb, settings.attack))}
            onChange={(attackBasis) => setStats({ attackBasis })}
          />
          <BasisField
            label="Save DCs"
            sets="save DCs"
            basis={settings.saveDc}
            fixed={`+ 8 + ${d.pb} prof.`}
            total={String(totalOf("saveDc", sb, settings.saveDc))}
            onChange={(saveDcBasis) => setStats({ saveDcBasis })}
          />
          <p className="mm-note">
            Attack bonuses, save DCs and damage that match these stats follow
            them. Any other number stays as written until you pick its ability.
            The box adds a number of your own.
          </p>
        </Section>

        <Section {...sec("saves", "Saving throws", sb.saves.length)}>
          <p className="mm-note">
            Proficient saves add the proficiency bonus of {sign(d.pb)}.
          </p>
          <ChipPicker
            options={ABILITIES.map((a) => ABILITY_LABEL[a])}
            selected={sb.saves.map((a) => ABILITY_LABEL[a])}
            onChange={(labels) =>
              set(
                "saves",
                ABILITIES.filter((a) =>
                  labels.includes(ABILITY_LABEL[a]),
                ) as Ability[],
              )
            }
          />
        </Section>

        <Section {...sec("skills", "Skills & initiative", trainedCount)}>
          <p className="mm-note">
            Click once for proficiency, again for expertise. Each check adds the
            proficiency bonus of {sign(sb.proficiencyBonus)} to its own ability
            — twice over, for expertise.
          </p>
          <TierPicker rows={checkRows} onCycle={cycleCheck} />
        </Section>

        <Section {...sec("vuln", "Vulnerabilities", sb.vulnerabilities.length)}>
          <ChipPicker
            options={DAMAGE_TYPES}
            selected={sb.vulnerabilities}
            custom
            onChange={(v) => set("vulnerabilities", v)}
          />
        </Section>

        <Section {...sec("resist", "Resistances", sb.resistances.length)}>
          <ChipPicker
            options={DAMAGE_TYPES}
            selected={sb.resistances}
            custom
            onChange={(v) => set("resistances", v)}
          />
          <Warnings picks={unusualPicks(sb.resistances, UNUSUAL_RESISTANCES)} />
        </Section>

        <Section
          {...sec("dmgImm", "Immunities (damage)", sb.damageImmunities.length)}
        >
          <ChipPicker
            options={DAMAGE_TYPES}
            selected={sb.damageImmunities}
            custom
            onChange={(v) => set("damageImmunities", v)}
          />
          <Warnings
            picks={unusualPicks(sb.damageImmunities, UNUSUAL_DAMAGE_IMMUNITIES)}
          />
        </Section>

        <Section
          {...sec(
            "condImm",
            "Immunities (conditions)",
            sb.conditionImmunities.length,
          )}
        >
          <ChipPicker
            options={CONDITIONS}
            selected={sb.conditionImmunities}
            custom
            onChange={(v) => set("conditionImmunities", v)}
          />
          <Warnings
            picks={unusualPicks(
              sb.conditionImmunities,
              UNUSUAL_CONDITION_IMMUNITIES,
            )}
          />
        </Section>

        <Section {...sec("senses", "Senses")}>
          <NumField
            label="Darkvision"
            value={sb.senses.darkvision}
            min={0}
            max={500}
            suffix="ft."
            onChange={(n) => set("senses", { ...sb.senses, darkvision: n })}
          />
          <NumField
            label="Blindsight"
            value={sb.senses.blindsight}
            min={0}
            max={500}
            suffix="ft."
            onChange={(n) => set("senses", { ...sb.senses, blindsight: n })}
          />
          {sb.senses.blindsight > 0 && (
            <CheckField
              label="Blind beyond this radius"
              checked={sb.senses.blindBeyond}
              onChange={(b) => set("senses", { ...sb.senses, blindBeyond: b })}
            />
          )}
          <NumField
            label="Tremorsense"
            value={sb.senses.tremorsense}
            min={0}
            max={500}
            suffix="ft."
            onChange={(n) => set("senses", { ...sb.senses, tremorsense: n })}
          />
          <NumField
            label="Truesight"
            value={sb.senses.truesight}
            min={0}
            max={500}
            suffix="ft."
            onChange={(n) => set("senses", { ...sb.senses, truesight: n })}
          />
          <p className="mm-note">
            Passive Perception <b>{d.passivePerception}</b> — 10 + Wisdom{" "}
            {sign(d.mods.wis)}
            {sb.skills["perception"] && (
              <>, with Perception {sb.skills["perception"]}</>
            )}
            .
          </p>
        </Section>

        <Section {...sec("languages", "Languages", sb.languages.length)}>
          <ChipPicker
            options={LANGUAGES}
            selected={sb.languages}
            custom
            onChange={(v) => set("languages", v)}
          />
          <NumField
            label="Telepathy"
            value={sb.telepathy}
            min={0}
            max={500}
            suffix="ft."
            onChange={(n) => set("telepathy", n)}
          />
        </Section>

        <Section {...sec("challenge", "Challenge")}>
          <NumField
            label="Proficiency"
            value={sb.proficiencyBonus}
            min={2}
            max={9}
            onChange={(n) => setStats({ proficiencyBonus: n })}
          />
          <p className="mm-note">
            The block's own bonus, used for its saves, skills, attack bonuses
            and save DCs.
            {d.crPb !== d.pb && (
              <>
                {" "}
                The calculator's CR of {d.cr} would imply {sign(d.crPb)}.{" "}
                <Button
                  size="small" className="ui-btn"
                  onClick={() => setStats({ proficiencyBonus: d.crPb })}
                >
                  Use {sign(d.crPb)}
                </Button>
              </>
            )}
          </p>
          <div className="mm-readout">
            <span>Calculator says</span>
            <b className="mm-cr">CR {d.cr}</b>
            <span>XP</span>
            <b>{d.xp}</b>
          </div>
          <p className="mm-note">
            Build the monster here, then press <b>Vibe Check CR</b> up in the
            calculator to score it.
          </p>
        </Section>

        <Section {...sec("traits", "Traits", sb.entries.trait.length)}>
          <p className="mm-note">
            “Browse traits” searches the catalogue and fills the entry you are
            on, to edit from there.
          </p>
          <EntryList
            {...entryList("trait")}
            catalog={traitCatalog}
            addLabel="Add trait"
            namePlaceholder="Pack Tactics"
            textPlaceholder="What the trait does at the table."
          />
        </Section>

        <Section {...sec("actions", "Actions", sb.entries.action.length)}>
          <p className="mm-note">
            Mark each one as an action, a bonus action or a reaction. The block
            files them under the right heading. “Load a preset” fills the entry
            you are working on, to edit from there.
          </p>
          <EntryList
            {...entryList("action")}
            kinded
            addLabel="Add action"
            namePlaceholder="Greatsword"
            textPlaceholder="Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage."
          />
        </Section>

        <Section
          {...sec(
            "legendary",
            "Legendary actions",
            sb.entries.legendary.length,
          )}
        >
          <NumField
            label="Actions per round"
            value={sb.legendaryCount}
            min={1}
            max={5}
            onChange={(n) => set("legendaryCount", n)}
          />
          <p className="mm-note">
            The standard preamble is written for you in the block.
          </p>
          <EntryList
            {...entryList("legendary")}
            addLabel="Add legendary action"
            namePlaceholder="Detect"
            textPlaceholder="The creature makes a Wisdom (Perception) check."
          />
        </Section>

        <Section {...sec("lair", "Lair actions", sb.entries.lair.length)}>
          <EntryList
            {...entryList("lair")}
            addLabel="Add lair action"
            namePlaceholder="Grasping Roots"
            textPlaceholder="What happens on initiative count 20."
          />
        </Section>
      </div>

      <div className="mm-preview">
        <div className="mm-tools">
          <Button size="small" className="ui-btn-key" onClick={vibeCheck}>
            {copied === "cr" ? `CR ${row.cr}` : "Vibe Check CR"}
          </Button>
          <Button size="small" className="ui-btn" onClick={() => copy("md")}>
            {copied === "md" ? "Copied" : "Copy Markdown"}
          </Button>
          <Button size="small" className="ui-btn" onClick={() => copy("txt")}>
            {copied === "txt" ? "Copied" : "Copy Text"}
          </Button>
          <Button size="small" className="ui-btn" onClick={copyImage}>
            {copied === "png" ? "Copied" : "Copy PNG"}
          </Button>
          <Button size="small" className="ui-btn" onClick={downloadImage}>
            Save PNG
          </Button>
          <MenuButton
            label="Export"
            choices={[
              { label: "Foundry VTT", onPick: downloadFoundry },
              { label: "Roll20", onPick: downloadRoll20 },
              { label: "5eTools", onPick: downloadFiveTools },
            ]}
          />
          <div className="mm-cols" role="group" aria-label="Columns">
            {([1, 2] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={columns === n}
                onClick={() => setColumns(n)}
              >
                {n} column{n === 1 ? "" : "s"}
              </button>
            ))}
          </div>
          <Button
            size="small" className="ui-btn"
            onClick={() => onReplace(defaultStatBlock(), "clear", "Cleared.")}
          >
            Clear
          </Button>
          {/* Here even when it is empty: a screen reader only speaks what
              changes in a status it already knows. */}
          <span className="mm-note" role="status">
            {(undo?.press === "load" || undo?.press === "clear" || undo?.press === "check") && (
              <span>
                {undo.said} <PutBack undo={undo} onPutBack={onPutBack} />
              </span>
            )}
            {run && sb === run.now && run.changed > 0 && (
              <span>
                Numbers changed in {run.changed}{" "}
                {run.changed === 1 ? "entry" : "entries"}.{" "}
                <Button
                  size="small" className="ui-btn"
                  onClick={() => onChange({ ...sb, entries: run.back })}
                >
                  Put them back
                </Button>
              </span>
            )}
            {matches.length > 0 && (
              <span>
                {whichMatch(matches)}{" "}
                <Button
                  size="small" className="ui-btn"
                  onClick={() => apply(letFollow(run, sb))}
                >
                  Let them follow
                </Button>
              </span>
            )}
          </span>
          {copied === "fail" && (
            <span className="mm-note">Clipboard blocked by the browser.</span>
          )}
        </div>
        <StatBlockPreview sb={sb} d={d} columns={columns} />
      </div>
    </div>
  );
}
