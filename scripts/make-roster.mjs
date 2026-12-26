#!/usr/bin/env node
// Generates the committed roster files (decisions M6b-D5 and G-D7): the ids of everything a set of sides can build, research, buy and fire, read from an imported ruleset pack.
// IDS ONLY, never a value (the repo never commits EA data).
//
//   node scripts/make-roster.mjs --packs <dir holding zh-rules> [--sides usa-china|all] [--out <file>] [--check]
//
//   --sides usa-china (default)  the eight USA and China sides  -> content/rosters/zh-usa-china-m6b.json   (the roster of the M6b scenarios)
//   --sides all                  the twelve sides the game plays -> content/rosters/zh-all-sides.json       (the game's default roster, GLA milestone)
//
// Method (plan 3.1): for each side start from its start building and start units, and follow the command sets of every object reached:
//   - a `unitBuild` or `dozerConstruct` button adds its object (and visits it);
//   - a `playerUpgrade` or `objectUpgrade` button adds its upgrade;
//   - a `specialPower` or `specialPowerFromShortcut` button adds its power template;
//   - a `specialPowerConstruct` or `specialPowerConstructFromShortcut` button adds its power template AND its object (the Sneak Attack tunnel network) (GLA milestone: the script
//     used to miss these, and with them the Sneak Attack);
//   - the side's science-purchase command sets (`PurchaseScienceCommandSetRank1/3/8`) add the science of each `purchaseScience` button;
//   - the side's `SpecialPowerShortcutCommandSet` adds the powers of its buttons;
//   - a PASSIVE power, one a `power.*` module of a reached object names and no button fires (the three `CashBountyPower` modules of the GLA command centre, gated by
//     `SCIENCE_CashBounty1..3`), adds its power template (GLA milestone: the script used to miss Cash Bounty);
//   - an object with build variations (the Technical's three chassis) adds each variation, so the filter accepts the object the factory makes (GLA milestone).
// A gen.rules/4 pack carries the purchase and shortcut sets as native fields of the faction; a gen.rules/3 pack keeps them in the faction's `unmapped` lines. A passive power's template is the
// `specialPower` of a gen.rules/5 config, or the `SpecialPowerTemplate` line in the leftovers of a gen.rules/4 pack's empty-config module.
// `--check` compares the generated lists with the file on disk and exits 1 on a difference (the roster test uses it).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The eight sides of the Milestone 6b gate: USA and its three generals, China and its three generals. */
export const EIGHT_SIDES = [
  'zh.FactionAmerica', 'zh.FactionAmericaAirForceGeneral', 'zh.FactionAmericaLaserGeneral', 'zh.FactionAmericaSuperWeaponGeneral',
  'zh.FactionChina', 'zh.FactionChinaInfantryGeneral', 'zh.FactionChinaNukeGeneral', 'zh.FactionChinaTankGeneral',
];
/** The four GLA sides: GLA and its Demolition, Stealth and Toxin generals. The Boss general stays out: EA hides it from the skirmish list as a locked challenge general (GUIUtil.cpp:262-269). */
export const GLA_SIDES = ['zh.FactionGLA', 'zh.FactionGLADemolitionGeneral', 'zh.FactionGLAStealthGeneral', 'zh.FactionGLAToxinGeneral'];
/** The twelve sides the game plays. */
export const ALL_SIDES = [...EIGHT_SIDES, ...GLA_SIDES];

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? fallback : process.argv[i + 1];
};

const packs = arg('--packs', process.env.GEN_PACKS);
const sidesMode = arg('--sides', 'usa-china');
if (sidesMode !== 'usa-china' && sidesMode !== 'all') {
  console.error(`make-roster: --sides must be usa-china or all, not "${sidesMode}"`);
  process.exit(2);
}
const SIDES = sidesMode === 'all' ? ALL_SIDES : EIGHT_SIDES;
const out = resolve(arg('--out', sidesMode === 'all' ? 'content/rosters/zh-all-sides.json' : 'content/rosters/zh-usa-china-m6b.json'));
const check = process.argv.includes('--check');
if (!packs) {
  console.error('make-roster: --packs <dir> (or GEN_PACKS) is required');
  process.exit(2);
}
const rulesDir = join(packs, 'zh-rules', 'rules');
const read = (kind) => {
  const file = join(rulesDir, `${kind}.json`);
  if (!existsSync(file)) {
    console.error(`make-roster: ${file} not found (import with \`npm run gen -- import --profile stock\`)`);
    process.exit(2);
  }
  return JSON.parse(readFileSync(file, 'utf8')).entries;
};

const objects = new Map(read('objects').map((o) => [o.id, o]));
const commands = new Map(read('commands').map((c) => [c.id, c]));
const commandSets = new Map(read('commandSets').map((s) => [s.id, s]));
const factions = new Map(read('factions').map((f) => [f.id, f]));
const specialPowers = new Set(read('specialPowers').map((p) => p.id));

/** A command-set name written bare in a v3 faction's `unmapped` line (`SCIENCE_AMERICA_CommandSetRank1`) as the ruleset id. */
const asId = (name) => `zh.${name}`;

/** The purchase sets (`{ rank, commandSet }`) and shortcut set of a faction, from a v4 pack's native fields or a v3 pack's unmapped lines. */
function setsOf(f) {
  if (Array.isArray(f.purchaseScienceSets)) return { purchase: f.purchaseScienceSets.map((s) => s.commandSet), shortcut: f.powerShortcutSet ?? null };
  const lines = (f.unmapped ?? []).filter((l) => typeof l === 'string');
  const pick = (key) => lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
  const purchase = ['PurchaseScienceCommandSetRank1', 'PurchaseScienceCommandSetRank3', 'PurchaseScienceCommandSetRank8'].map(pick).filter(Boolean).map(asId);
  const shortcut = pick('SpecialPowerShortcutCommandSet');
  return { purchase, shortcut: shortcut === undefined ? null : asId(shortcut) };
}

/** The special power template a `power.*` module names: the native `specialPower` of a gen.rules/5 config, else the `SpecialPowerTemplate` line of the module's leftovers. */
function powerOf(c) {
  if (typeof c.config?.specialPower === 'string') return c.config.specialPower;
  const find = (entries) => {
    for (const e of entries ?? []) {
      if (typeof e === 'string') {
        const m = /^SpecialPowerTemplate\s+(\S+)$/.exec(e);
        if (m) return asId(m[1]);
      } else {
        const inner = find(e.entries);
        if (inner !== undefined) return inner;
      }
    }
    return undefined;
  };
  return find(c.unmapped);
}

const built = new Set();
const upgrades = new Set();
const sciences = new Set();
const powers = new Set();

function walkSet(setId, visit) {
  const set = commandSets.get(setId);
  if (set === undefined) return;
  for (const { command } of set.slots) {
    const c = commands.get(command);
    if (c === undefined) continue;
    switch (c.action) {
      case 'unitBuild':
      case 'dozerConstruct':
        if (c.object !== null) visit(c.object);
        break;
      case 'playerUpgrade':
      case 'objectUpgrade':
        if (c.upgrade !== null) upgrades.add(c.upgrade);
        break;
      case 'specialPower':
      case 'specialPowerFromShortcut':
        if (c.specialPower !== null) powers.add(c.specialPower);
        break;
      // the Sneak Attack: a power AND the object the player places
      case 'specialPowerConstruct':
      case 'specialPowerConstructFromShortcut':
        if (c.specialPower !== null) powers.add(c.specialPower);
        if (c.object !== null) visit(c.object);
        break;
      case 'purchaseScience':
        for (const s of c.sciences) sciences.add(s);
        break;
      default:
        break;
    }
  }
}

for (const id of SIDES) {
  const f = factions.get(id);
  if (f === undefined) {
    console.error(`make-roster: faction ${id} is not in the pack`);
    process.exit(2);
  }
  const queue = [...(f.startingBuilding === null ? [] : [f.startingBuilding]), ...f.startingUnits];
  const visit = (obj) => {
    if (built.has(obj)) return;
    built.add(obj);
    queue.push(obj);
  };
  for (const o of queue) built.add(o);
  for (let i = 0; i < queue.length; i++) {
    const o = objects.get(queue[i]);
    if (o?.commandSet != null) walkSet(o.commandSet, visit);
    // an object with build variations (the Technical): the factory makes a chassis, so the chassis are in the roster too, and they are visited (their command sets are the parent's)
    for (const v of o?.buildVariations ?? []) visit(v);
    for (const c of o?.components ?? []) {
      // `upgrade.commandSet` swaps the object's command set when an upgrade is owned (the command centre after a general's upgrade, the Chinook after a veteran upgrade): those sets hold buttons too
      if (c.type === 'upgrade.commandSet') {
        for (const key of ['commandSet', 'commandSetAlt']) if (typeof c.config[key] === 'string') walkSet(c.config[key], visit);
      }
      // a passive power: a `power.*` module whose template no button names (Cash Bounty)
      // (only in --sides all: the M6b file keeps the roster its scenarios were recorded with; two USA and China passive powers, the Laser Guided Howitzer and the crate drop, would join it)
      if (sidesMode === 'all' && c.type.startsWith('power.')) {
        const p = powerOf(c);
        if (p !== undefined && specialPowers.has(p)) powers.add(p);
      }
    }
  }
  // the side's intrinsic sciences (`SCIENCE_AMERICA`) are the prerequisite of every purchase and belong to the roster
  for (const s of f.intrinsicSciences ?? []) sciences.add(s);
  const { purchase, shortcut } = setsOf(f);
  for (const s of purchase) walkSet(s, visit);
  if (shortcut !== null) walkSet(shortcut, visit);
}

const sorted = (set) => [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const roster = sidesMode === 'all'
  ? {
    schema: 'gen.roster/1',
    id: 'zh-all-sides',
    description: 'The GLA milestone: everything the twelve sides the game plays (USA, Air Force, Laser and Superweapon generals; China, Infantry, Nuke and Tank generals; GLA, Demolition, Stealth and Toxin generals) can build, research, buy and fire. Ids only. Generated by scripts/make-roster.mjs --sides all from a stock import; the Boss general and the observer are out.',
    objects: sorted(built),
    upgrades: sorted(upgrades),
    sciences: sorted(sciences),
    powers: sorted(powers),
  }
  : {
    schema: 'gen.roster/1',
    id: 'zh-usa-china-m6b',
    description: 'Milestone 6b: everything the eight USA and China sides (USA, Air Force, Laser and Superweapon generals; China, Infantry, Nuke and Tank generals) can build, research, buy and fire. Ids only. Generated by scripts/make-roster.mjs from a stock import; GLA, the Boss general and the observer are out.',
    objects: sorted(built),
    upgrades: sorted(upgrades),
    sciences: sorted(sciences),
    powers: sorted(powers),
  };
const text = `${JSON.stringify(roster, null, 2)}\n`;
console.log(`roster: ${roster.objects.length} objects, ${roster.upgrades.length} upgrades, ${roster.sciences.length} sciences, ${roster.powers.length} powers`);
if (check) {
  if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
    console.error(`make-roster --check: ${out} differs from the generated roster`);
    process.exit(1);
  }
  console.log(`make-roster --check: ${out} is current`);
} else {
  writeFileSync(out, text);
  console.log(`wrote ${out}`);
}
