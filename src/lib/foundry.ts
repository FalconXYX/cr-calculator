/* Writing a stat block out as a Foundry VTT actor, for the D&D 5e system.

   The file is what Foundry's own "Export Data" writes for an NPC, and it goes
   back in the same way: right-click an NPC in the Actors sidebar and choose
   "Import Data". The shape follows the 2024 SRD monsters the dnd5e system
   ships with (release 6.1.2, packs/_source/actors24), so a creature made here
   lands on the sheet the way a published one does.

   Three things decide whether it is worth having rather than a wall of text:

   1. Every entry lands under the right heading. The NPC sheet files an item
      by the activation type of its first activity — action, bonus, reaction,
      legendary, lair — and anything without one under Features. So every
      action carries an activity, even one with nothing to roll.

   2. Attacks and saves roll the numbers the block prints. An attack is
      written with a flat bonus ("+14", not "Strength plus proficiency") and
      its damage as literal dice, so nothing Foundry derives can move them;
      a save is written with a fixed DC. The prose rides along untouched as
      the description, so whatever the reader could not turn into a button
      is still there to read.

   3. One file works on dnd5e 5.x (Foundry v13) and 6.x (Foundry v14). The
      6.0 release moved speeds into `movement.speeds`, senses into
      `senses.ranges` and armour class into `ac.calcs`. Both shapes are
      written: each version reads the one it knows and drops the other, and
      6.x's own migration skips a value it already has in the new place. */

import {
  ABILITIES, CONDITIONS as CONDITION_NAMES, CREATURE_TYPES as TYPE_NAMES,
  DAMAGE_TYPES as DAMAGE_NAMES, PROFICIENCY_MULTIPLIER, SKILLS, TOKEN_SQUARES, damageTypesIn, kindOf, slug,
} from './statblock.ts';
import type { Ability, Derived, Entry, EntrySection, SizeId, StatBlock } from './statblock.ts';
import { CR_TABLE } from './crTable.ts';
import { DICE_TO_ROLL, damageIn, toNumber } from './damageText.ts';

/** The dnd5e release this shape was read from. */
const FOUNDRY_SYSTEM_VERSION = '6.1.2';

/* ---------------- Vocabulary: our words to dnd5e's keys ---------------- */

const SIZE_KEY: Record<SizeId, string> = {
  Tiny: 'tiny', Small: 'sm', Medium: 'med', Large: 'lg', Huge: 'huge', Gargantuan: 'grg',
};

const SKILL_KEY: Record<string, string> = {
  acrobatics: 'acr', animalHandling: 'ani', arcana: 'arc', athletics: 'ath',
  deception: 'dec', history: 'his', insight: 'ins', intimidation: 'itm',
  investigation: 'inv', medicine: 'med', nature: 'nat', perception: 'prc',
  performance: 'prf', persuasion: 'per', religion: 'rel', sleightOfHand: 'slt',
  stealth: 'ste', survival: 'sur',
};

/* dnd5e keys these by the lowercase word, so the app's own lists serve as-is. */
const lower = (list: readonly string[]) => list.map((w) => w.toLowerCase());
const CREATURE_TYPES = new Set(lower(TYPE_NAMES));
const DAMAGE_TYPES = lower(DAMAGE_NAMES);
const CONDITIONS = new Set(lower(CONDITION_NAMES));

/** dnd5e's language keys. Anything not here is written in as custom text. */
const LANGUAGE_KEY: Record<string, string> = {
  common: 'common', draconic: 'draconic', dwarvish: 'dwarvish', elvish: 'elvish',
  giant: 'giant', gnomish: 'gnomish', goblin: 'goblin', halfling: 'halfling', orc: 'orc',
  'common sign language': 'sign', 'sign language': 'sign',
  aarakocra: 'aarakocra', abyssal: 'abyssal', celestial: 'celestial',
  'deep speech': 'deep', druidic: 'druidic', gith: 'gith', gnoll: 'gnoll',
  infernal: 'infernal', primordial: 'primordial', aquan: 'aquan', auran: 'auran',
  ignan: 'ignan', terran: 'terran', sylvan: 'sylvan', undercommon: 'undercommon',
  "thieves' cant": 'cant', 'thieves’ cant': 'cant',
};

/** Icons from Foundry's core library — the ones the SRD monsters use. */
const ICON = {
  trait: 'icons/magic/symbols/runes-carved-stone-green.webp',
  melee: 'icons/skills/melee/strike-weapons-orange.webp',
  ranged: 'icons/weapons/bows/shortbow-leather.webp',
  save: 'icons/magic/sonic/scream-wail-shout-teal.webp',
  action: 'icons/skills/movement/ball-spinning-blue.webp',
  reaction: 'icons/skills/melee/swords-parry-block-blue.webp',
  legendary: 'icons/skills/movement/arrow-upward-yellow.webp',
  legendaryResistance: 'icons/equipment/shield/heater-steel-crystal-red.webp',
} as const;

const STATS = { systemId: 'dnd5e', systemVersion: FOUNDRY_SYSTEM_VERSION };

/* ---------------- Small helpers ---------------- */

/** Foundry ids are sixteen letters and digits. */
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function idMaker(random: () => number): () => string {
  return () => {
    let out = '';
    for (let i = 0; i < 16; i++) out += ID_CHARS.charAt(Math.floor(random() * ID_CHARS.length));
    return out;
  };
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The labels the 2024 books set in italics, set the same way on the sheet. */
const LABEL = new RegExp(
  '\\b((?:Melee or Ranged|Melee|Ranged) Attack Roll:'
  + '|(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:'
  + '|Hit or Miss:|Hit:|Miss:|Failure or Success:|(?:First|Second|Third|Fourth) Failure:'
  + '|Failure:|Success:|Trigger:|Response:)',
  'g');

/** Prose to the HTML a Foundry description holds: paragraphs, labels in italics. */
export function descriptionHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>').replace(LABEL, '<em>$1</em>')}</p>`)
    .join('');
}

/** "1/8" -> 0.125, the number dnd5e stores a rating as. */
export function crNumber(cr: string): number {
  const row = CR_TABLE.find((r) => r.cr === cr);
  if (row) return row.v;
  const [a, b] = cr.split('/').map(Number);
  const n = b ? (a ?? 0) / b : Number(cr);
  return Number.isFinite(n) ? n : 0;
}

/** Known words go in as keys, anything else as custom text. */
function traitList(list: readonly string[], known: (k: string) => string | null) {
  const value: string[] = [];
  const custom: string[] = [];
  for (const raw of list) {
    const word = raw.trim();
    if (!word) continue;
    const key = known(word.toLowerCase());
    if (key) { if (!value.includes(key)) value.push(key); } else custom.push(word);
  }
  return { value, custom: custom.join('; ') };
}

/* "…from nonmagical attacks that aren't silvered", and dnd5e's keys for what gets past that. It has
   none for cold iron and the like, so an exception with any other word in it stays text. */
const NONMAGICAL = new RegExp(
  '(?: damage)? (?:from|that is) non-?magic(?:al)?(?: (?:attack|weapon|source)s?)?'
  + '(?: (?:that|not|made)(?: (?:that|aren[\'\u2019]?t|are|not|made|with|from|of|or|silver(?:ed)?|adamantine|weapons?|attacks?))*)?\\.?$', 'i');
const GETS_PAST = { ada: /non-?magic.*adamant/i, mgc: /non-?magic/i, sil: /non-?magic.*silver/i };
const TYPE_WORDS = new RegExp(`\\b(?:${DAMAGE_TYPES.join('|')}|and|or|damage|non-?magical)\\b|[\\s,/&]+`, 'gi');

/** Damage types go in as keys, and a condition as what gets past them. "All damage except radiant" stays text. */
function damageTraits(list: readonly string[]) {
  const isTypes = (item: string): boolean => !item.replace(NONMAGICAL, '').replace(TYPE_WORDS, '');
  const types = list.filter(isTypes).join(' ');
  return {
    bypasses: Object.entries(GETS_PAST).filter(([, words]) => words.test(types)).map(([key]) => key),
    value: lower(damageTypesIn(types)),
    custom: list.filter((item) => !isTypes(item)).join('; '),
  };
}

/* ---------------- Reading an entry's mechanics ---------------- */

export interface DamagePart {
  number: number | null;
  denomination: number | null;
  bonus: string;
  types: string[];
  custom: { enabled: boolean; formula: string };
  scaling: { number: number };
}

/**
 * The damage one clause deals, as dnd5e damage parts.
 *
 * Only the first sentence counts, and only up to the first "or": "plus 5 (2d4)
 * Fire damage" adds, but "or 8 (1d10 + 3) if used with two hands" replaces,
 * and a rider in the next sentence ("it must succeed on a DC 11 save or take
 * 7 (2d6) Poison damage") belongs to a save of its own.
 */
export function damageParts(clause: string): DamagePart[] {
  const all = damageIn(clause.split(/\.(?:\s|$)/)[0] ?? '', DICE_TO_ROLL);
  const or = all.findIndex(({ joiner }, i) => i > 0 && /\bor\b/i.test(joiner));
  return all.slice(0, or < 0 ? undefined : or).map(({ dice, average, type }) => ({
    number: dice?.count ?? null,
    denomination: dice?.size ?? null,
    bonus: dice?.plus ? String(dice.plus) : '',
    types: type ? [type] : [],
    custom: { enabled: !dice, formula: dice ? '' : String(average) },
    scaling: { number: 1 },
  }));
}

export interface AttackReading {
  bonus: number;
  kind: 'melee' | 'ranged';
  /** Reach for a melee attack, normal range for a ranged one, in feet. */
  range: number | null;
  damage: DamagePart[];
}

/* "Melee Attack Roll: +14" (2024), "Melee Weapon Attack: +5 to hit" (2014) and homebrew's "MWA: +10". */
const ATTACKS: readonly RegExp[] = [
  /\b(Melee or Ranged|Melee|Ranged) Attack Roll:\s*([+\-\u2013\u2212]?\d+)/i,
  /\b(Melee or Ranged|Melee|Ranged)(?: Weapon| Spell)? Attack:\s*([+\-\u2013\u2212]?\d+) to hit/i,
  /\b([MR])[WS]A:?\s*([+\-\u2013\u2212]\d+)/,
];

export function readAttack(text: string): AttackReading | null {
  const m = ATTACKS.map((pattern) => pattern.exec(text)).find(Boolean);
  if (!m) return null;
  const kind: 'melee' | 'ranged' = /^r/i.test(m[1]!) ? 'ranged' : 'melee';
  const bonus = toNumber(m[2]!);
  const reach = /\breach\s+(\d+)\s*ft/i.exec(text);
  const range = /\brange\s+(\d+)(?:\/\d+)?\s*ft/i.exec(text);
  const hit = /\bHit:\s*/i.exec(text);
  return {
    bonus,
    kind,
    range: Number((kind === 'melee' ? reach : range ?? reach)?.[1] ?? 0) || null,
    damage: hit ? damageParts(text.slice(hit.index + hit[0].length)) : [],
  };
}

interface AreaReading { type: string; size: string; width: string }

const AREA = /\b(\d+)-foot(?:-(?:radius|long))?(?:,?\s+(\d+)-foot-wide)?\s+(Emanation|Cone|Sphere|Line|Cube|Cylinder)\b/i;

export interface SaveReading {
  ability: Ability;
  dc: number;
  onSave: 'half' | 'none';
  area: AreaReading | null;
  damage: DamagePart[];
}

const SAVE_2024 = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC\s*(\d+)/i;
/** "DC 15 Dexterity saving throw", or homebrew's "DC 15 Dex save". */
const SAVE_2014 = /\bDC\s*(\d+)\s+(str|dex|con|int|wis|cha)[a-z]* sav(?:e|ing throw)/i;

export function readSave(text: string): SaveReading | null {
  let ability: string;
  let dc: number;
  let from: number;
  const modern = SAVE_2024.exec(text);
  const older = SAVE_2014.exec(text);
  if (modern && (!older || modern.index <= older.index)) {
    ability = modern[1]!;
    dc = parseInt(modern[2]!, 10);
    from = modern.index;
  } else if (older) {
    ability = older[2]!;
    dc = parseInt(older[1]!, 10);
    from = older.index;
  } else {
    return null;
  }
  const rest = text.slice(from);
  /* 2024 puts the damage after "Failure:"; 2014 runs it on from the DC. */
  const failure = /\bFailure:\s*/i.exec(rest);
  const clause = failure ? rest.slice(failure.index + failure[0].length) : rest;
  /* 2014 names the area before the DC ("Each creature in a 30-foot-radius
     Sphere must make a DC 15…"), so the whole entry is searched for it. */
  const area = AREA.exec(text);
  const areaType: Record<string, string> = {
    emanation: 'radius', cone: 'cone', sphere: 'sphere', line: 'line', cube: 'cube', cylinder: 'cylinder',
  };
  return {
    ability: ability.slice(0, 3).toLowerCase() as Ability,
    dc,
    onSave: /\bSuccess:\s*Half\b|\bhalf (?:as much|that on a success|(?:the )?damage(?! (?:dealt|done|from)))\b/i.test(rest) ? 'half' : 'none',
    area: area ? { type: areaType[area[3]!.toLowerCase()]!, size: area[1]!, width: area[2] ?? '' } : null,
    damage: damageParts(clause),
  };
}

/* ---------------- Names: what the brackets say ---------------- */

interface NameReading {
  name: string;
  /** Item uses, in dnd5e's shape. */
  uses: { max: string; spent: number; recovery: Record<string, string>[] };
  /** Legendary action cost. */
  cost: number;
  /** "3/Day" on a Legendary Resistance, which is the actor's pool. */
  perDay: number;
}

/**
 * Pull the limits written in brackets off a name and into dnd5e's fields.
 *
 * Only the brackets dnd5e has a field for are taken off. "(Humanoid Form
 * Only)" stays in the name, where the sheet will show it.
 */
export function readName(raw: string): NameReading {
  let name = raw.trim() || 'Unnamed';
  const out: NameReading = { name, uses: { max: '', spent: 0, recovery: [] }, cost: 1, perDay: 0 };

  const recharge = /\s*\(Recharge (\d)(?:\s*[–-]\s*6)?\)/i.exec(name);
  const rest = /\s*\(Recharges after a (Short or )?Long Rest\)/i.exec(name);
  const day = /\s*\((\d+)\/Day(?:,? or \d+\/Day in (?:Lair|Domain))?\)/i.exec(name);
  const cost = /\s*\(Costs (\d+) Actions\)/i.exec(name);

  if (recharge) {
    out.uses = { max: '1', spent: 0, recovery: [{ period: 'recharge', formula: recharge[1]!, type: 'recoverAll' }] };
    name = name.replace(recharge[0], '');
  } else if (rest) {
    out.uses = { max: '1', spent: 0, recovery: [{ period: rest[1] ? 'sr' : 'lr', type: 'recoverAll' }] };
    name = name.replace(rest[0], '');
  } else if (day) {
    out.perDay = parseInt(day[1]!, 10);
    out.uses = { max: day[1]!, spent: 0, recovery: [{ period: 'day', type: 'recoverAll' }] };
    name = name.replace(day[0], '');
  }
  if (cost) {
    out.cost = parseInt(cost[1]!, 10);
    name = name.replace(cost[0], '');
  }
  out.name = name.trim() || 'Unnamed';
  return out;
}

/* ---------------- Activities and items ---------------- */

type Json = Record<string, unknown>;

interface Activation { type: string; value: number | null }

function baseActivity(id: string, type: string, activation: Activation): Json {
  return {
    _id: id,
    type,
    name: '',
    img: null,
    sort: 0,
    activation: { type: activation.type, value: activation.value, condition: '', override: false },
    consumption: { targets: [], scaling: { allowed: false, max: '' }, spellSlot: true },
    description: { chatFlavor: '' },
    duration: { concentration: false, value: '', units: 'inst', special: '', override: false },
    effects: [],
    range: { units: 'self', special: '', override: false },
    target: {
      template: { count: '', contiguous: false, type: '', size: '', width: '', height: '', units: 'ft' },
      affects: { count: '', type: '', choice: false, special: '' },
      prompt: true,
      override: false,
    },
    uses: { spent: 0, recovery: [], max: '' },
    flags: {},
    visibility: { level: {}, requireAttunement: false, requireIdentification: false, requireMagic: false },
  };
}

function attackActivity(id: string, activation: Activation, a: AttackReading): Json {
  return {
    ...baseActivity(id, 'attack', activation),
    range: a.range
      ? { value: String(a.range), units: 'ft', special: '', override: false }
      : { units: 'ft', special: '', override: false },
    target: {
      template: { count: '', contiguous: false, type: '', size: '', width: '', height: '', units: 'ft' },
      affects: { count: '1', type: 'creature', choice: false, special: '' },
      prompt: false,
      override: false,
    },
    attack: {
      ability: '',
      bonus: String(a.bonus),
      critical: { threshold: null },
      /* Flat: roll exactly this bonus, not an ability and proficiency. */
      flat: true,
      type: { value: a.kind, classification: 'weapon' },
    },
    damage: { critical: { bonus: '' }, includeBase: true, parts: a.damage },
  };
}

function saveActivity(id: string, activation: Activation, s: SaveReading): Json {
  const base = baseActivity(id, 'save', activation);
  return {
    ...base,
    target: s.area
      ? {
        template: {
          count: '', contiguous: false, type: s.area.type, size: s.area.size,
          width: s.area.width, height: '', units: 'ft',
        },
        affects: { count: '', type: 'creature', choice: false, special: '' },
        prompt: true,
        override: false,
      }
      : base['target'],
    damage: { onSave: s.onSave, parts: s.damage },
    /* An empty calculation is dnd5e for "use the formula as it stands". */
    save: { ability: [s.ability], dc: { calculation: '', formula: String(s.dc) } },
  };
}

interface ItemContext {
  id: () => string;
  section: EntrySection;
  sort: number;
}

/** What spending the entry costs, by where it sits in the block. */
function activationOf(e: Entry, section: EntrySection, cost: number): Activation {
  if (section === 'legendary') return { type: 'legendary', value: cost };
  if (section === 'lair') return { type: 'lair', value: null };
  const kind = kindOf(e);
  return { type: kind === 'bonus' ? 'bonus' : kind === 'reaction' ? 'reaction' : 'action', value: null };
}

/**
 * One stat block entry as a dnd5e feat.
 *
 * Every entry is a feat rather than some of them weapons: a weapon item adds
 * the creature's ability modifier to its damage on its own, which would count
 * the "+ 8" in "1d10 + 8" twice. A feat rolls what it is given.
 */
function itemFor(e: Entry, ctx: ItemContext): { item: Json; perDay: number; legendaryResistance: boolean } {
  const n = readName(e.name);
  const text = e.text ?? '';
  const isTrait = ctx.section === 'trait';
  const legendaryResistance = isTrait && /^Legendary Resistance\b/i.test(n.name);

  const activities: Json[] = [];
  let img: string = ICON.trait;

  if (legendaryResistance) {
    const act = baseActivity(ctx.id(), 'utility', { type: 'special', value: null });
    act['consumption'] = {
      targets: [{ type: 'attribute', value: '1', target: 'resources.legres.value', scaling: {} }],
      scaling: { allowed: false, max: '' },
      spellSlot: true,
    };
    act['activation'] = { type: 'special', value: null, condition: 'fails a saving throw', override: false };
    act['name'] = 'Expend Use';
    activities.push(act);
    img = ICON.legendaryResistance;
  } else if (!isTrait) {
    const activation = activationOf(e, ctx.section, n.cost);
    const attack = readAttack(text);
    /* A save that comes with the hit — poison on a bite — is a second button.
       Only what follows "Hit:" is searched, and the save reads its damage
       from its own DC onwards, so the bite's damage is not counted twice. */
    const save = readSave(attack ? text.slice(/\bHit:/i.exec(text)?.index ?? 0) : text);

    if (attack) activities.push(attackActivity(ctx.id(), activation, attack));
    if (save) activities.push(saveActivity(ctx.id(), activation, save));
    if (!activities.length) activities.push(baseActivity(ctx.id(), 'utility', activation));

    const limited = Boolean(n.uses.max);
    for (const act of activities) {
      const targets: Json[] = [];
      if (limited) targets.push({ type: 'itemUses', value: '1', target: '', scaling: {} });
      if (ctx.section === 'legendary') {
        targets.push({ type: 'attribute', value: String(n.cost), target: 'resources.legact.value', scaling: {} });
      }
      act['consumption'] = { targets, scaling: { allowed: false, max: '' }, spellSlot: true };
    }

    img = ctx.section === 'legendary' ? ICON.legendary
      : attack ? (attack.kind === 'ranged' ? ICON.ranged : ICON.melee)
        : save ? ICON.save
          : kindOf(e) === 'reaction' ? ICON.reaction
            : ICON.action;
  }

  const item: Json = {
    _id: ctx.id(),
    name: n.name,
    type: 'feat',
    img,
    system: {
      description: { value: descriptionHtml(text), chat: '' },
      identifier: slug(n.name) || 'feature',
      source: { custom: '', rules: '2024', revision: 1, book: '', license: '' },
      type: { value: 'monster', subtype: '' },
      /* The pool for Legendary Resistance is the actor's, not the item's. */
      uses: legendaryResistance ? { max: '', spent: 0, recovery: [] } : n.uses,
      activities: Object.fromEntries(activities.map((a) => [a['_id'] as string, a])),
      properties: isTrait ? ['trait'] : [],
      requirements: '',
    },
    effects: [],
    flags: {},
    sort: ctx.sort,
    _stats: STATS,
  };
  return { item, perDay: n.perDay, legendaryResistance };
}

/* ---------------- The actor ---------------- */

export interface FoundryOptions {
  /** Ids are random; a test hands in its own source so the file is stable. */
  random?: () => number;
}

export function toFoundry(sb: StatBlock, d: Derived, options: FoundryOptions = {}): Json {
  const id = idMaker(options.random ?? Math.random);
  const cr = crNumber(d.cr);

  /* dnd5e works the proficiency bonus out from the rating. When the block's
     own disagrees, the difference rides on each proficient save and skill so
     the sheet still shows the numbers the block prints. */
  const drift = d.pb - d.crPb;
  const extra = (n: number): string => (n === 0 ? '' : String(n));

  const abilities = Object.fromEntries(ABILITIES.map((a) => {
    const proficient = sb.saves.includes(a);
    return [a, {
      value: sb.abilities[a],
      proficient: proficient ? 1 : 0,
      max: null,
      bonuses: { check: '', save: proficient ? extra(drift) : '' },
    }];
  }));

  const skills = Object.fromEntries(SKILLS.map((s) => {
    const tier = sb.skills[s.id] ?? 'none';
    const mult = PROFICIENCY_MULTIPLIER[tier];
    return [SKILL_KEY[s.id]!, {
      ability: s.ability,
      value: mult,
      bonuses: { check: extra(drift * mult), passive: '' },
    }];
  }));

  const initMult = PROFICIENCY_MULTIPLIER[sb.initiative];
  const initBonus = initMult === 0 ? ''
    : drift !== 0 ? String(d.pb * initMult)
      : initMult === 2 ? '@prof * 2' : '@prof';

  const speed = (n: number): string => (n > 0 ? String(n) : '');
  const flatSpeed = (n: number): number | null => (n > 0 ? n : null);
  const range = (n: number): number | null => (n > 0 ? n : null);
  const ranges = {
    darkvision: range(sb.senses.darkvision),
    blindsight: range(sb.senses.blindsight),
    tremorsense: range(sb.senses.tremorsense),
    truesight: range(sb.senses.truesight),
  };

  const natural = /natural/i.test(sb.acNote);

  const typeMatch = /^\s*([A-Za-z]+)\s*\(([^)]+)\)\s*$/.exec(sb.type);
  const baseType = (typeMatch?.[1] ?? sb.type).trim().toLowerCase();
  const knownType = CREATURE_TYPES.has(baseType);

  const languages = traitList(sb.languages, (k) => LANGUAGE_KEY[k] ?? null);

  /* Items, in block order, and what they say about the actor's pools. */
  const items: Json[] = [];
  let legres = 0;
  let sort = 100000;
  for (const section of ['trait', 'action', 'legendary', 'lair'] as const) {
    for (const e of sb.entries[section]) {
      const made = itemFor(e, { id, section, sort });
      sort += 100000;
      if (made.legendaryResistance) legres = Math.max(legres, made.perDay || 3);
      items.push(made.item);
    }
  }

  const name = sb.name || 'Unnamed';
  const squares = TOKEN_SQUARES[sb.size] ?? 1;

  return {
    name,
    type: 'npc',
    system: {
      abilities,
      skills,
      attributes: {
        init: { ability: '', bonus: initBonus },
        movement: {
          /* 6.x */
          speeds: {
            walk: speed(sb.speeds.walk), burrow: speed(sb.speeds.burrow),
            climb: speed(sb.speeds.climb), fly: speed(sb.speeds.fly), swim: speed(sb.speeds.swim),
          },
          /* 5.x */
          walk: flatSpeed(sb.speeds.walk), burrow: flatSpeed(sb.speeds.burrow),
          climb: flatSpeed(sb.speeds.climb), fly: flatSpeed(sb.speeds.fly), swim: flatSpeed(sb.speeds.swim),
          units: 'ft',
          hover: sb.speeds.hover,
          ignoredDifficultTerrain: [],
        },
        senses: {
          ranges,
          ...ranges,
          units: 'ft',
          special: sb.senses.blindsight && sb.senses.blindBeyond ? 'Blind beyond blindsight radius' : '',
        },
        spellcasting: '',
        ac: natural
          ? { flat: sb.acValue, calc: 'natural', calcs: ['natural'] }
          : { flat: sb.acValue, calc: 'flat', override: sb.acValue },
        hp: {
          value: sb.hpValue,
          max: sb.hpValue,
          temp: null,
          tempmax: null,
          formula: sb.showHitDice ? d.hitDice.text : '',
        },
      },
      details: {
        biography: { value: '', public: '' },
        alignment: sb.alignment === 'True Neutral' ? 'Neutral' : sb.alignment,
        type: knownType
          ? { value: baseType, subtype: typeMatch?.[2]?.trim() ?? '', swarm: '', custom: '' }
          : { value: 'custom', subtype: '', swarm: '', custom: sb.type },
        cr,
        habitat: { value: [], custom: '' },
        treasure: { value: [] },
      },
      resources: {
        legact: { max: sb.entries.legendary.length ? sb.legendaryCount : 0, spent: 0 },
        legres: { max: legres, spent: 0 },
        lair: { value: sb.entries.lair.length > 0, initiative: sb.entries.lair.length ? 20 : null, inside: false },
      },
      source: { custom: '', rules: '2024', revision: 1, book: '', license: '' },
      traits: {
        size: SIZE_KEY[sb.size] ?? 'med',
        di: damageTraits(sb.damageImmunities),
        dr: damageTraits(sb.resistances),
        dv: damageTraits(sb.vulnerabilities),
        dm: { amount: {}, bypasses: [] },
        ci: traitList(sb.conditionImmunities, (k) => (CONDITIONS.has(k) ? k : null)),
        languages: {
          ...languages,
          communication: sb.telepathy ? { telepathy: { value: sb.telepathy, units: 'ft' } } : {},
        },
        important: false,
      },
    },
    prototypeToken: {
      name,
      displayName: 20,
      actorLink: false,
      disposition: -1,
      displayBars: 20,
      bar1: { attribute: 'attributes.hp' },
      bar2: { attribute: null },
      width: squares,
      height: squares,
      texture: { src: 'icons/svg/mystery-man.svg' },
    },
    items,
    effects: [],
    flags: {},
    _stats: STATS,
  };
}

export const toFoundryJson = (sb: StatBlock, d: Derived, options?: FoundryOptions): string =>
  `${JSON.stringify(toFoundry(sb, d, options), null, 2)}\n`;

/** Named the way Foundry names its own exports. */
export const foundryFilename = (sb: StatBlock): string =>
  `fvtt-Actor-${slug(sb.name || 'monster') || 'monster'}.json`;
