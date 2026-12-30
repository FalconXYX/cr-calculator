import { Button, IconButton, Select } from '@primer/react';
import { InfoIcon, MoonIcon, SunIcon, XIcon } from '@primer/octicons-react';
import { InfoButton } from './Popover.tsx';
import { HELP } from '../lib/help.ts';
import { TIERS } from '../lib/crTable.ts';
import type { TierId } from '../lib/types.ts';
import { GoogleSyncButton } from './GoogleSync.tsx';
import type { GoogleSync } from '../hooks/useGoogleSync.ts';

interface Props {
  tierId: TierId;
  onTier: (id: TierId) => void;
  theme: 'light' | 'dark';
  onTheme: () => void;
  onReset: () => void;
  onVibeCheck: () => void;
  profileNames: string[];
  currentProfile: string;
  onLoadProfile: (name: string) => void;
  onSaveProfile: () => void;
  onDeleteProfile: () => void;
  sync: GoogleSync;
  /** Opens the guide to using the calculator. */
  onHelp: () => void;
}

export function TitleBar({
  tierId, onTier, theme, onTheme, onReset, onVibeCheck,
  profileNames, currentProfile, onLoadProfile, onSaveProfile, onDeleteProfile, sync, onHelp,
}: Props) {
  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <h1>CR Calculator</h1>
        <IconButton
          size="small"
          variant="invisible"
          icon={InfoIcon}
          unsafeDisableTooltip
          aria-label="How to use the CR Calculator"
          title="How to use the CR Calculator"
          onClick={onHelp}
        />
      </div>
      <div className="titlebar-right">
        <span className="tb-group">
          <Select
            id="profileSelect"
            size="small"
            aria-label="Saved profiles"
            value={currentProfile}
            onChange={(e) => onLoadProfile(e.target.value)}
          >
            <option value="">{profileNames.length ? 'Load…' : 'No profiles'}</option>
            {profileNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
          <Button size="small" className="ui-btn" onClick={onSaveProfile}>Save</Button>
          <IconButton
            id="profileDelete"
            className="ui-btn"
            size="small"
            icon={XIcon}
            unsafeDisableTooltip
            aria-label="Delete this profile"
            title="Delete this profile"
            disabled={!currentProfile}
            onClick={onDeleteProfile}
          />
        </span>
        <span className="tb-group">
          <label htmlFor="tier">Target CR</label>
          <Select
            id="tier"
            size="small"
            aria-label="Target CR range"
            value={tierId}
            onChange={(e) => onTier(e.target.value as TierId)}
          >
            {TIERS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
          <InfoButton content={HELP.tier!} label="What does the target CR range change?" />
        </span>
        <span className="tb-group">
          <Button size="small" variant="primary" onClick={onVibeCheck}>Vibe Check CR</Button>
          <InfoButton content={HELP.vibe!} label="What does a vibe check do?" />
        </span>
        <Button size="small" className="ui-btn" onClick={onReset}>Reset</Button>
        <GoogleSyncButton sync={sync} />
        <IconButton
          className="ui-btn"
          size="small"
          icon={theme === 'dark' ? SunIcon : MoonIcon}
          unsafeDisableTooltip
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          onClick={onTheme}
        />
      </div>
    </header>
  );
}
