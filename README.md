# CR Calculator

Calculates a D&D 5e monster's challenge rating, builds its stat block, and exports it to a virtual tabletop.

Live at **https://parthjain.ca/cr-calculator/**.

---

## The Idea

Take the challenge rating system from D&D 5e and 5.5 (the 2024 rules) and build a tool around it that calculates a monster's CR, lets you create the monster from those numbers, and exports it to whatever virtual tabletop you use.

---

## Quick Start

**Install and run** (Node 22.6 or later):

```bash
npm install
npm run dev        # the site at http://localhost:5173
npm test           # every test suite, in plain Node
npm run build      # type check, then the production build in dist/
```

**Optional features** are turned on in `.env.local` (copy `.env.example`): `VITE_GOOGLE_CLIENT_ID` for [Google Drive sync](#google-drive-sync) and `VITE_READER_URL` for the [AI reader](#ai-reader).

Every push to `main` runs the tests and publishes the site to GitHub Pages (`.github/workflows/deploy.yml`).

---

## What It Does

1. **Calculates** a monster's CR from its AC, hit points, attack bonus, save DC and damage per round, using the DMG's monster creation method. Traits like Magic Resistance or Pack Tactics change the effective numbers, and each one explains what it does in play and what it does to the CR.
2. **Reads** a stat block pasted as text (from Homebrewery, GM Binder, D&D Beyond or a document) or uploaded as a screenshot, loads it into the Monster Maker and scores it.
3. **Builds** monsters in the Monster Maker, from a blank stat block or a published creature, with a live preview. Published traits can be dropped in, attack bonuses and save DCs can follow the monster's stats, and renaming a creature offers to rename it throughout its text.
4. **Checks** a finished stat block with Vibe Check: it fills in the calculator from the block and lists what it read, the judgement calls it made, and what it left for you.
5. **Exports** to Foundry VTT, Roll20 and 5etools, or as Markdown, plain text, or a PNG in one or two columns.
6. **Saves** calculations and monsters in the browser, or to Google Drive to use them on other devices.

---

## Engineering Highlights

- **Calculation engine** (`src/lib/engine.ts`): pure functions with no React or DOM. Effective AC, HP, attack bonus and damage come from the stats plus every selected trait, with resistance multipliers scaled to the target CR range. Defensive and offensive CR each move by 1 for every 2 points of AC, attack bonus or DC away from the expected value, then are averaged and rounded to a real CR.
- **Stat block reader** (`src/lib/parseStatBlock.ts`, `src/lib/topLines.ts`): strips the formatting from any source and reads the top lines, from the name to the challenge rating, in any layout. Those lines are checked against each other: a score with its modifier and save, HP with its hit dice. Fields it can't find are reported missing, and numbers that don't add up are flagged.
- **Stat block model** (`src/lib/sorter/`): a small neural network that runs in the browser and labels each line of a stat block as a trait, an action, a heading and so on. It checks every reading and takes over when the rules get a layout wrong. It only marks where entries start and end, so the text stays as printed. The scripts that train and score it are in `sorter/`.
- **Screenshot reading** (`src/lib/ocr.ts`): Tesseract.js runs in the browser and is downloaded the first time it's used. Two-column stat blocks are split and read one column at a time.
- **Stat block to calculator** (`src/lib/vibeCheck.ts`, `src/lib/damageText.ts`): works out attack bonus, save DC and damage per round from the action text, following Multiattack routines and putting recharge abilities in the first round.
- **VTT exports** (`src/lib/foundry.ts`, `src/lib/roll20.ts`, `src/lib/fivetools.ts`): each writes the target's own import format. Foundry gets a D&D 5e system actor whose attacks and saves roll at the printed bonus, DC and damage, with recharges, daily uses and legendary actions tracked on the sheet.
- **Stat block images** (`src/lib/statblockImage.ts`, `src/lib/statblockCanvas.ts`): the layout (line wrapping and the column split) is calculated separately from the drawing, so it is tested without a browser.
- **Round-trip tests** (`test/`): every published creature is exported as text, read back in and rescored. 99% get the same CR, and AC and HP always match.

---

## Creature Catalogue

Published creatures and their traits come from [5etools' bestiary data](https://github.com/5etools-mirror-3/5etools-src), converted into the Monster Maker's stat block format by `tools/build-bestiary.mjs`. The list loads when the picker is first opened.

---

## Google Drive Sync

Optional. Saved calculations and monsters sync to a hidden app folder (`appDataFolder`) in the user's own Google Drive, so there is no server or database to run. When two devices have both changed, each record keeps its newest version and deletions carry over (`src/lib/sync.ts`).

**Setup:** a Google Cloud OAuth client ID (Web application) with the Drive API enabled and the `drive.appdata` scope, set as `VITE_GOOGLE_CLIENT_ID`.

---

## AI Reader

Optional. When a pasted stat block still looks wrong after the rules and the in-browser model (missing fields, entries run together), it is sent to Llama 3.3 70B on Cloudflare Workers AI through the Worker in `worker/` (`src/lib/readBlock.ts`). The best reading so far is ready to use while it waits, and stays if there is no sound answer within 10 seconds. The model only copies out header values and the first words of each entry, so every entry's text is cut from the original.

**Setup:** `cd worker && npx wrangler deploy`, then set the URL it prints as `VITE_READER_URL`.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite
- **Stat block images:** HTML5 Canvas
- **OCR:** Tesseract.js
- **Stat block model:** trained in PyTorch, run in plain TypeScript in a Web Worker
- **AI reader:** Cloudflare Workers AI (Llama 3.3 70B)
- **Sync:** Google Drive API
- **Data:** 5etools bestiary, SRD 5.2
- **Hosting:** GitHub Pages

---

## Credit

The calculator's layout follows /u/ItsADnDMonsterNow's original CR calculator; this is an independent rewrite. Creature data from [5etools](https://github.com/5etools-mirror-3/5etools-src). SRD 5.2 content © Wizards of the Coast, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). OCR by [Tesseract](https://tesseract.projectnaptha.com/). Page views counted with [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/), which uses no cookies.
