import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BaseStyles } from '@primer/react';
import { ThemeProvider } from '@primer/react/next';
import { compute, engineInput, tierById } from './lib/engine.ts';
import type { CalcState, TierId } from './lib/types.ts';
import {
  NOT_STORED, usePersistentState, readStored, watchStored, writeStored,
} from './hooks/usePersistentState.ts';
import { DEFAULTS, reviveState } from './lib/calcState.ts';
import {
  PROFILE_KEY, RENAMED_KEY, dropProfile, giveIds, lastRenamed, putProfile, savedProfiles,
} from './lib/sync.ts';
import type { Renamed } from './lib/sync.ts';
import { useGoogleSync } from './hooks/useGoogleSync.ts';
import { PopoverProvider } from './components/Popover.tsx';
import { TitleBar } from './components/TitleBar.tsx';
import { BaselineStrip } from './components/BaselineStrip.tsx';
import { afterPress, followRenames, isStanding } from './lib/undo.ts';
import { savedMonsters, shelfName } from './lib/library.ts';
import { openRecords, renamedSince } from './lib/records.ts';
import type { Open } from './lib/records.ts';
import type { Press, Undo, Work } from './lib/undo.ts';
import { vibeCheck } from './lib/vibeCheck.ts';
import type { VibeReport } from './lib/vibeCheck.ts';
import { StatsPanel } from './components/StatsPanel.tsx';
import { VibeReportPanel } from './components/VibeReport.tsx';
import { TraitsPanel } from './components/TraitsPanel.tsx';
import { MonsterMaker } from './components/MonsterMaker.tsx';
import { MonsterMakerBody } from './components/monster/MonsterMakerBody.tsx';
import { defaultStatBlock, reviveStatBlock } from './lib/statblock.ts';
import type { StatBlock } from './lib/statblock.ts';
import { ReferencePanel } from './components/ReferencePanel.tsx';
import { OverallBar } from './components/OverallBar.tsx';
import { HowToUse } from './components/HowToUse.tsx';

const STATE_KEY = 'cr-calc-state-v3';
const THEME_KEY = 'cr-calc-theme-picked';
/** Where the theme of the first visit was kept, whether or not anybody had picked it. */
const OLD_THEME_KEY = 'cr-calc-theme';
const REF_KEY = 'cr-calc-ref-open';
const MONSTER_KEY = 'cr-calc-monster-open';
const STATBLOCK_KEY = 'cr-calc-statblock-v1';
const GUIDE_KEY = 'cr-calc-guide-seen';
/** In sessionStorage: the saved records this tab's drafts were of when it was last left. */
const OPEN_KEY = 'cr-calc-open';

const shelves = () => ({ profiles: savedProfiles(), monsters: savedMonsters() });

type Theme = 'light' | 'dark';

const darkDevice = window.matchMedia('(prefers-color-scheme: dark)');
const deviceTheme = (): Theme => (darkDevice.matches ? 'dark' : 'light');
const watchDevice = (tell: () => void) => {
  darkDevice.addEventListener('change', tell);
  return () => { darkDevice.removeEventListener('change', tell); };
};

/**
 * The theme somebody picked, or nothing while the page follows the device.
 *
 * A theme kept the old way counts as picked only where the device says
 * otherwise, and is looked at once.
 */
function pickedTheme(): Theme | null {
  const old = readStored<string | null>(OLD_THEME_KEY, null);
  if (old !== null) {
    if (old !== deviceTheme()) writeStored(THEME_KEY, old);
    writeStored(OLD_THEME_KEY, null);
  }
  const picked = readStored<string | null>(THEME_KEY, null);
  return picked === 'light' || picked === 'dark' ? picked : null;
}

/**
 * Whether the guide should open by itself on arrival.
 *
 * Someone who used the calculator before the guide existed already has its
 * state saved in this browser, knows their way round, and is not greeted with
 * instructions. Everyone else sees the guide until they press OK. The answer is
 * settled once and remembered: the calculator saves its state on every visit,
 * so without that a newcomer who closed the tab without pressing OK would look
 * like a regular the next time, and never see it again.
 */
function guideOnArrival(): boolean {
  const seen = readStored<boolean | null>(GUIDE_KEY, null);
  if (seen !== null) return !seen;
  const regular = readStored<unknown>(STATE_KEY, null) !== null;
  writeStored(GUIDE_KEY, regular);
  return !regular;
}

/* Before anything can be saved, which would settle the ids of records from before there were any. */
giveIds();

export default function App() {
  const [state, setState] = usePersistentState<CalcState>(STATE_KEY, DEFAULTS, reviveState);
  const [search, setSearch] = useState('');
  const [vibeReport, setVibeReport] = useState<VibeReport | null>(null);
  const [showNoEffect, setShowNoEffect] = useState(false);

  /* Chrome preferences live in their own keys, not the calculation state, so
     loading a profile does not yank the theme or the reference panel about. */
  const [picked, setPicked] = useState(pickedTheme);
  const device = useSyncExternalStore(watchDevice, deviceTheme);
  const theme = picked ?? device;
  const [refOpen, setRefOpen] = useState(() => readStored<boolean>(REF_KEY, false));
  const [monsterOpen, setMonsterOpen] = useState(() => readStored<boolean>(MONSTER_KEY, false));
  const [statblock, setStatblock] = usePersistentState<StatBlock>(
    STATBLOCK_KEY, defaultStatBlock(), reviveStatBlock);

  const [profiles, setProfiles] = useState(savedProfiles);
  const [currentProfile, setCurrentProfile] = useState('');

  /* Profiles can now also change because another device or another tab
     changed them, so the shelf is read back whenever anything writes to it.
     What a sync renamed is followed by `follow`, further down. */
  const follow = useRef<(renamed: Renamed[]) => void>(() => {});
  useEffect(() => watchStored((key) => {
    if (key === PROFILE_KEY) {
      const shelf = savedProfiles();
      setProfiles(shelf);
      setCurrentProfile((name) => (shelf.some((p) => p.name === name) ? name : ''));
    }
    if (key === RENAMED_KEY) follow.current(lastRenamed());
  }), []);

  const sync = useGoogleSync();

  /* The guide opens by itself once, for someone new, and after that only from
     the button beside the title. Closing it — OK, Escape or the backdrop — is
     what counts as having read it. */
  const [guideOpen, setGuideOpen] = useState(guideOnArrival);
  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    writeStored(GUIDE_KEY, true);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-color-mode', theme);
    const paper = getComputedStyle(root).getPropertyValue('--chrome-bg').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper);
  }, [theme]);
  const switchTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setPicked(next);
    writeStored(THEME_KEY, next);
  };

  useEffect(() => { writeStored(REF_KEY, refOpen); }, [refOpen]);
  useEffect(() => { writeStored(MONSTER_KEY, monsterOpen); }, [monsterOpen]);

  const set = useCallback(<K extends keyof CalcState>(key: K, value: CalcState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  }, [setState]);

  const setDamage = useCallback((which: 'primary' | 'secondary', index: number, value: number) => {
    setState((prev) => {
      const next = [...prev[which]];
      next[index] = value;
      return { ...prev, [which]: next };
    });
  }, [setState]);

  const addRound = useCallback(() => {
    setState((prev) => ({ ...prev, roundCount: Math.min(6, prev.roundCount + 1) }));
  }, [setState]);

  const removeRound = useCallback(() => {
    setState((prev) => ({ ...prev, roundCount: Math.max(1, prev.roundCount - 1) }));
  }, [setState]);

  const toggleTrait = useCallback((id: string, on: boolean) => {
    setState((prev) => {
      const traits = { ...prev.traits };
      if (on) traits[id] = true;
      else delete traits[id];
      return { ...prev, traits };
    });
  }, [setState]);

  const setTraitValue = useCallback((id: string, value: number) => {
    setState((prev) => ({ ...prev, traitValues: { ...prev.traitValues, [id]: value } }));
  }, [setState]);

  const result = useMemo(() => compute(engineInput(state)), [state]);

  /* ---- The way back ---- */

  const [undo, setUndo] = useState<Undo | null>(null);
  const page: Work = { calc: state, profile: currentProfile, report: vibeReport, sb: statblock };
  const standing = isStanding(undo, page) ? undo : null;

  const show = (work: Work) => {
    setState(work.calc);
    setCurrentProfile(work.profile);
    setVibeReport(work.report);
    setStatblock(work.sb);
  };
  /** Puts something else where there may be work, and offers the way back to it. */
  const replace = (change: Partial<Work>, press: Press, said?: string) => {
    const now = { ...page, ...change };
    setUndo(afterPress(undo, page, now, press, said));
    show(now);
  };
  const putBack = () => {
    if (standing) show(standing.work);
    setUndo(null);
  };

  follow.current = (renamed) => {
    if (!renamed.length) return;
    const next = followRenames(undo, page, renamed);
    setUndo(next.undo);
    show(next.now);
  };

  /* A tab that is left, for another page or unloaded to save memory, hears of
     no rename until it is back. It notes which records it has open as it goes. */
  const leave = useRef(() => {});
  leave.current = () => {
    const open = openRecords({ profiles: currentProfile, monsters: shelfName(statblock) }, shelves());
    try { sessionStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch { /* as in writeAll */ }
  };

  useEffect(() => {
    const comeBack = () => {
      try {
        const open = JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? '[]') as Open[];
        follow.current(renamedSince(open, shelves()));
      } catch { /* blocked, or not what was left there */ }
    };
    const onHide = () => leave.current();
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setProfiles(savedProfiles());
      comeBack();
    };
    comeBack();
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  /* ---- Profiles ---- */

  const saveProfile = useCallback(() => {
    const suggested = currentProfile || `Monster ${profiles.length + 1}`;
    const name = window.prompt('Save this calculation as:', suggested)?.trim();
    if (!name) return;
    /* The suggested name can belong to a profile already on the shelf once an
       earlier one has been deleted, so replacing another profile is asked. */
    const isTaken = profiles.some((p) => p.name === name);
    if (isTaken && name !== currentProfile && !window.confirm(`Replace “${name}”?`)) return;
    if (!putProfile(name, state)) { window.alert(NOT_STORED); return; }
    setCurrentProfile(name);
  }, [currentProfile, profiles, state]);

  const loadProfile = (name: string) => {
    if (!name) { setCurrentProfile(''); return; }
    /* Read from storage, not the in-memory shelf, so a profile another tab
       saved since this one last refreshed is the one that loads. */
    const saved = savedProfiles().find((p) => p.name === name);
    if (!saved) return;
    replace({ calc: saved.state, profile: name }, 'calculator');
    setSearch('');
  };

  const deleteProfile = useCallback(() => {
    const saved = savedProfiles().find((p) => p.name === currentProfile);
    if (!saved) return;
    if (!window.confirm(`Delete the profile “${currentProfile}”?`)) return;
    dropProfile(saved.id);
  }, [currentProfile]);

  /** What the calculator says about a monster, and the report on how it got there. */
  const scored = (sb: StatBlock): Partial<Work> => {
    const { next, report } = vibeCheck(sb, state);
    return { calc: next, report, profile: '' };
  };

  const reset = () => {
    replace({ calc: structuredClone(DEFAULTS), report: null, profile: '' }, 'calculator');
    setSearch('');
  };

  const profileNames = useMemo(
    () => profiles.map((p) => p.name).sort((a, b) => a.localeCompare(b)),
    [profiles]);

  return (
    <ThemeProvider colorMode={theme} dayScheme="light" nightScheme="dark" contextOnly>
      <BaseStyles className="app">
        <PopoverProvider>
          <div className={`page${refOpen ? ' ref-open' : ''}`}>
            <div className="card calc">
              <TitleBar
                tierId={state.tierId}
                onTier={(id: TierId) => set('tierId', id)}
                theme={theme}
                onTheme={switchTheme}
                onReset={reset}
                onVibeCheck={() => replace(scored(statblock), 'calculator')}
                profileNames={profileNames}
                currentProfile={currentProfile}
                onLoadProfile={loadProfile}
                onSaveProfile={saveProfile}
                onDeleteProfile={deleteProfile}
                sync={sync}
                onHelp={() => setGuideOpen(true)}
              />
              <BaselineStrip tier={tierById(state.tierId)} />

              <div className="panes">
                <StatsPanel
                  state={state}
                  result={result}
                  set={set}
                  onSetDamage={setDamage}
                  onAddRound={addRound}
                  onRemoveRound={removeRound}
                />
                <TraitsPanel
                  traits={state.traits}
                  traitValues={state.traitValues}
                  tier={result.tier}
                  search={search}
                  showNoEffect={showNoEffect}
                  onSearch={setSearch}
                  onToggleTrait={toggleTrait}
                  onSetValue={setTraitValue}
                  onToggleNoEffect={() => setShowNoEffect((v) => !v)}
                />
              </div>

              <OverallBar result={result} undo={standing} onPutBack={putBack} />
            </div>

            {vibeReport && (
              <VibeReportPanel report={vibeReport} onDismiss={() => setVibeReport(null)} />
            )}

            <MonsterMaker
              open={monsterOpen}
              onToggle={() => setMonsterOpen((v) => !v)}
            >
              <MonsterMakerBody
                sb={statblock}
                onChange={setStatblock}
                /* Scored on the way in, or the Challenge line would go on printing
                   the last monster's rating. */
                onLoad={(sb, name) => replace({ sb, ...scored(sb) }, 'load', `Loaded ${name}.`)}
                onReplace={(sb, press, said) => replace({ sb }, press, said)}
                onVibeCheck={() => replace(scored(statblock), 'check', 'Calculator filled in.')}
                undo={standing}
                onPutBack={putBack}
                row={result.final.row}
                synced={sync.phase === 'ready' || sync.phase === 'working'}
              />
            </MonsterMaker>

            <ReferencePanel
              open={refOpen}
              onToggle={() => setRefOpen((v) => !v)}
              currentCr={result.final.row.cr}
            />
          </div>
          <HowToUse open={guideOpen} onClose={closeGuide} />
        </PopoverProvider>
      </BaseStyles>
    </ThemeProvider>
  );
}
