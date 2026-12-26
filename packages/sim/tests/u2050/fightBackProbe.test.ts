// A measured probe, not a fix (solar.io, 2026-12-12: "units that do not fight back" in the 2050 game, reported over two months). Each cell plays one situation on the shipped 2050 rules with the
// real engine parts (flat map, no scenario scripting): an enemy shoots the VICTIM, and 20 s of game time from the first hit are recorded: seconds until the victim fires at anything, until it
// fires at the unit shooting it, the damage taken and dealt, and its AI state every second. A scored cell PASSES when the victim (or each member of its squad) fires at the shooter within 3 s of the first hit; a member that has to walk
// to get into reach is given that walk on top (its distance to reach at the first hit over its top speed), so the bar measures the answer and not the length of the approach.
// A cell where the victim could have hit the shooter (a weapon that can target it, in range or a short approach of at most 60 units away) and did not is a FAIL. KNOWN_FAIL lists the cells that
// fail on this code today, each with the cause; the suite stays green on exactly that list: a cell that starts passing, or one that starts failing, turns the suite red until the list is
// brought level. Rows marked `info` are recorded and never scored (the attacker is out of any reach the victim has, or staying on an ordered target is correct).
// INTENDED cells (a person's own move order on a unit with no turret, Retaliation switched off by the person) are recorded and pinned: they must keep not firing back; they are not faults. RULE_F cells
// (a person's turreted vehicle on a move, the shooter in reach) are pinned the other way: they fire back from the move, which is still on at the first shot.
// `A2_MATRIX_OUT=<file.json>` writes every cell's numbers; `A2_ONLY=<substring of the id>` runs the matching cells only.
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import type { DamageInfo, PlayerSetup, SimEvent, SimObject, Target, World } from '../../src';
import { readAiConfig } from '../../src/ai/machine';
import { weaponsOf } from '../../src/combat/slots';
import { boundingCircleRadius } from '../../src/spatial/geometry';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const TPS = 30;
const WINDOW_TICKS = 20 * TPS; // 20 s of game time from the first hit
const FIRE_BACK_S = 3; // the bar: fires at the shooter within this many seconds of the first hit, plus the walk into reach for a member that is not yet in it (`allowedS`)
const SHORT_APPROACH = 60; // "a short approach": the gap between the victim's reach and the shooter, in units

// ---- the world -------------------------------------------------------------------------------------------------------------------------------------------------------------
type Faction = 'Argent' | 'Kiln' | 'Fray' | 'Null';
/** One owner per faction for the victims, and player 5 for every shooter and scaffold. All are enemies of one another. */
const OWNER: Record<Faction, number> = { Argent: 1, Kiln: 2, Fray: 3, Null: 4 };
const FOE = 5;
const FACTION_ID: Record<Faction, string> = { Argent: 'u2050.FactionArgent', Kiln: 'u2050.FactionKiln', Fray: 'u2050.FactionFray', Null: 'u2050.FactionNullDirective' };
const SETUPS: PlayerSetup[] = [
  { index: 1, faction: FACTION_ID.Argent, color: 1, money: 100000, relations: [2, 3, 4, 5].map((with_) => ({ with: with_, relation: 'enemies' as const })) },
  { index: 2, faction: FACTION_ID.Kiln, color: 2, money: 100000, relations: [3, 4, 5].map((with_) => ({ with: with_, relation: 'enemies' as const })) },
  { index: 3, faction: FACTION_ID.Fray, color: 3, money: 100000, relations: [4, 5].map((with_) => ({ with: with_, relation: 'enemies' as const })) },
  { index: 4, faction: FACTION_ID.Null, color: 4, money: 100000, relations: [{ with: 5, relation: 'enemies' as const }] },
  { index: 5, faction: FACTION_ID.Kiln, color: 5, money: 100000 },
];
const POWER_PLANT: Record<Faction, string> = { Argent: 'u2050.FusionPlant', Kiln: 'u2050.FusionFurnace', Fray: 'u2050.Cache', Null: 'u2050.Reactor' };

/** The common unit of each faction: the main tank and the basic infantry (Warden / Levy / Partisan / Stalker are each faction's cheapest rifle squad). */
const TANK: Record<Faction, string> = { Argent: 'u2050.Sabre', Kiln: 'u2050.Ram', Fray: 'u2050.Magpie', Null: 'u2050.Mandate' };
const INFANTRY: Record<Faction, string> = { Argent: 'u2050.Warden', Kiln: 'u2050.Levy', Fray: 'u2050.Partisan', Null: 'u2050.Stalker' };

type Owner = 'H' | 'Hoff' | 'C'; // a person with Retaliation on (the client's default), a person with it switched off, a skirmish computer player
const OWNER_LABEL: Record<Owner, string> = { H: 'human', Hoff: 'human with Retaliation off', C: 'computer' };

/** a: inside the victim's range. b: 25 beyond it, the shooter's own range longer. c: a Longbow at its full range, 390 away edge to edge. d: a Pyre 260 away (inside a person's 320 retaliation reach, outside the computer's 200). */
type Geo = 'a' | 'b' | 'c' | 'd';
const GEO_LABEL: Record<Geo, string> = {
  a: 'attacker inside its range',
  b: 'attacker 25 beyond its range, its own range longer',
  c: 'Longbow artillery 390 away',
  d: 'Pyre artillery 260 away',
};
/** The shooter of each geometry. b: the cheapest direct-fire unit whose own reach is at least 30 longer than the victim's (a Sabre, else a Spindle, else a Needle). */
const SHOOTER: Record<Exclude<Geo, 'b'>, string> = { a: 'u2050.Sabre', c: 'u2050.Longbow', d: 'u2050.Pyre' };
const OUTRANGERS = ['u2050.Sabre', 'u2050.Spindle', 'u2050.Needle'];
const GAP_B = 25; // b: the shooter stands this far beyond the victim's reach (a: 60 % of the reach; c and d: a fixed distance edge to edge)
const EDGE_DISTANCE: Record<'c' | 'd', number> = { c: 390, d: 260 };

type Activity =
  | 'idle'
  | 'move'
  | 'attackMove'
  | 'guard'
  | 'farTargetIdle' // 5: already attacking a far structure it picked itself (idle acquisition)
  | 'farTargetAttackMove' // 5: the same, picked while on an attack-move
  | 'orderedTarget' // 6: attacking a structure on an explicit player order (H only)
  | 'squadIdle' // 8: five units, one hit
  | 'squadMove'
  | 'squadAttackMove'
  | 'defence'; // 7
const ACTIVITY_LABEL: Record<Activity, string> = {
  idle: 'idle',
  move: 'on a move order',
  attackMove: 'on an attack-move',
  guard: 'guarding its spot',
  farTargetIdle: 'shooting a far structure it chose (idle)',
  farTargetAttackMove: 'shooting a far structure it chose (attack-move)',
  orderedTarget: 'shooting a structure on a player attack order',
  squadIdle: 'squad of five idle, one hit',
  squadMove: 'squad of five on a move, one hit',
  squadAttackMove: 'squad of five on an attack-move, one hit',
  defence: 'defence',
};

type Decoy = 'none' | 'hero' | 'scout' | 'structure';
type VictimKind = 'tank' | 'infantry' | 'cannotHurt' | 'defence';

interface Cell {
  id: string;
  name: string;
  owner: Owner;
  faction: Faction;
  kind: VictimKind;
  template: string;
  activity: Activity;
  geo: Geo;
  /** defence only */
  decoy?: Decoy;
  garrisoned?: boolean;
  /** defence only: the tanks stand 70 units from it, inside a Rail Battery's minimum range of 120 */
  closeIn?: boolean;
  /** a cell that is recorded and not scored, with the reason */
  info?: string;
}

// ---- measuring ------------------------------------------------------------------------------------------------------------------------------------------------------------
export interface Outcome {
  valid: boolean;
  shooter: string;
  why: string;
  firstHitS: number | null;
  /** seconds from the first hit (negative: before it) */
  firstShotAnyS: number | null;
  firstShotAtShooterS: number | null;
  taken: number;
  dealt: number;
  victimDiedS: number | null;
  shooterDiedS: number | null;
  /** which members of the group could have hit the shooter (a weapon that targets it, within `SHORT_APPROACH` of reach), and how many of them fired at it within the bar */
  eligible: number;
  firedAtShooterInBar: number;
  /** each member's first shot at the shooter, seconds from the first hit (null: none in the window) */
  memberShots: (number | null)[];
  /** each member's allowance, seconds from the first hit (null: not eligible): `FIRE_BACK_S` plus its walk into reach (its distance to reach at the first hit over its top speed; a structure cannot walk and keeps the flat bar) */
  allowedS: (number | null)[];
  eligibleMembers: boolean;
  states: string;
  gapAtHit: number | null;
  pass: boolean | null;
}

const objectOf = (w: U2050World, id: number): SimObject | undefined => w.world.get(id);
const targetOf = (o: SimObject): Target => ({ kind: 'object', id: o.id });

/** Distance between the two objects' edges minus the reach of the victim's weapon that could hit the other (null: none can). Positive: out of reach by that much. */
function reachGap(victim: SimObject, foe: SimObject): number | null {
  const weapons = weaponsOf(victim);
  if (weapons === undefined) return null;
  const slot = weapons.chooseFor(targetOf(foe));
  if (slot === null) return null;
  const dx = foe.pos.x - victim.pos.x;
  const dy = foe.pos.y - victim.pos.y;
  const edge = Math.hypot(dx, dy) - boundingCircleRadius(victim.geometry) - boundingCircleRadius(foe.geometry);
  return edge - weapons.rangeOf(slot);
}

/** The reach of the weapon of `victimTemplate` that would be used against `foeTemplate`, and the two bounding radii, read once from a scratch world. */
let scratch: U2050World | null = null;
const reachCache = new Map<string, { reach: number; rv: number; rf: number } | null>();
function reachOf(victimTemplate: string, foeTemplate: string): { reach: number; rv: number; rf: number } | null {
  const key = `${victimTemplate}|${foeTemplate}`;
  const hit = reachCache.get(key);
  if (hit !== undefined) return hit;
  scratch ??= u2050World(1, undefined, 300, undefined, SETUPS);
  const v = scratch.make(victimTemplate, 1, 500, 500);
  const f = scratch.make(foeTemplate, FOE, 800, 800);
  const weapons = weaponsOf(v);
  const slot = weapons?.chooseFor(targetOf(f)) ?? null;
  const out = slot === null || weapons === undefined ? null : { reach: weapons.rangeOf(slot), rv: boundingCircleRadius(v.geometry), rf: boundingCircleRadius(f.geometry) };
  reachCache.set(key, out);
  return out;
}

/** The shooter template for a cell: for b the first outranger that reaches the victim from 25 beyond the victim's own reach. */
function shooterTemplate(geo: Geo, victimTemplate: string): string {
  if (geo !== 'b') return SHOOTER[geo];
  const own = OUTRANGERS.map((t) => reachOf(t, victimTemplate)?.reach ?? 0);
  const victimReach = Math.max(...OUTRANGERS.map((t) => reachOf(victimTemplate, t)?.reach ?? 0));
  const i = own.findIndex((r) => r >= victimReach + GAP_B + 5);
  if (i < 0) throw new Error(`no shooter outranges ${victimTemplate} by ${GAP_B}`);
  return OUTRANGERS[i] as string;
}

const FOUNDRY = 'u2050.Foundry'; // 1400 hit points, unarmed, kept at full health by the probe so the victim never runs out of its far target

interface Scene {
  w: U2050World;
  group: SimObject[]; // the victim and whoever fights with it (a squad, a garrison)
  victim: SimObject;
  spawnShooters(): SimObject[];
  tick(): void; // per-tick scaffolding (healing the far structure)
}

const CENTRE = { x: 1000, y: 1000 };

function makeScene(c: Cell): Scene {
  const w = u2050World(1, undefined, 300, undefined, SETUPS);
  const ownerIndex = OWNER[c.faction];
  const player = w.world.players[ownerIndex]!;
  if (c.owner === 'C') player.type = 'computer';
  if (c.owner === 'H') w.world.enqueue({ type: 'setRetaliation', player: ownerIndex, on: true }); // what the 2050 client sends at the start of a game (the option defaults to on)
  const src = c.owner === 'C' ? 'ai' : 'player';
  const order = (cmd: Parameters<World['enqueue']>[0], source: 'ai' | 'player' = src): void => w.world.enqueue(cmd, source);
  const scaffolds: SimObject[] = [];
  const keep = (o: SimObject): SimObject => { scaffolds.push(o); return o; };
  const run = (n: number): void => { for (let i = 0; i < n; i++) { w.run(1); for (const s of scaffolds) s.slots.body?.heal(s.slots.body.maxHealth); } };
  const dest = { x: CENTRE.x, y: CENTRE.y + 700 }; // sideways of the shooter's line, so the first second of walking changes the distance little
  const shooterAt = (victim: SimObject, template: string, geo: Geo): { x: number; y: number } => {
    const r = reachOf(victim.template.id, template);
    const rv = boundingCircleRadius(victim.geometry);
    const rf = boundingCircleRadius(w.make(template, FOE, 50, 50).geometry);
    const reach = r?.reach ?? weaponsOf(victim)?.maxRange() ?? 100; // a victim that cannot target the shooter: its longest reach
    const edge = geo === 'a' ? reach * 0.6 : geo === 'b' ? reach + GAP_B : EDGE_DISTANCE[geo];
    return { x: victim.pos.x + edge + rv + rf, y: victim.pos.y };
  };
  const spawnOne = (template: string, at: { x: number; y: number }): SimObject => w.make(template, FOE, at.x, at.y);
  const shootersAgainst = (victim: SimObject, target: SimObject): SimObject[] => {
    const template = shooterTemplate(c.geo, victim.template.id);
    const s = spawnOne(template, shooterAt(victim, template, c.geo));
    w.world.enqueue({ type: 'attackObject', player: FOE, objects: [s.id], target: target.id });
    return [s];
  };
  const base = { w, tick: () => run(1) };

  if (c.activity === 'defence') {
    const def = w.make(c.template, ownerIndex, 1500, 1000);
    w.make(POWER_PLANT[c.faction], ownerIndex, 300, 300); // the Interceptor, Rail Battery, Sentinel and Veto are powered
    const group: SimObject[] = [def];
    if (c.garrisoned === true) {
      const men = [0, 1, 2, 3, 4].map((i) => w.make('u2050.Levy', ownerIndex, 1500 - 60, 940 + i * 30));
      w.world.enqueue({ type: 'enter', player: ownerIndex, objects: men.map((m) => m.id), target: def.id }, src);
      run(240);
      group.push(...men);
    }
    run(60);
    const defRange = weaponsOf(def)?.maxRange() ?? 200;
    return {
      ...base,
      group,
      victim: def,
      spawnShooters: () => {
        const out: SimObject[] = [];
        const edge = (c.closeIn === true ? 70 : Math.min(defRange + 25, 300)) + boundingCircleRadius(def.geometry) + 19;
        for (let i = 0; i < 2; i++) out.push(spawnOne('u2050.Sabre', { x: def.pos.x + edge, y: def.pos.y - 15 + i * 30 }));
        const near = 0.5 * defRange + boundingCircleRadius(def.geometry);
        if (c.decoy === 'hero') keep(spawnOne('u2050.Vesper', { x: def.pos.x + near, y: def.pos.y + 60 }));
        if (c.decoy === 'scout') keep(spawnOne('u2050.Razor', { x: def.pos.x + near, y: def.pos.y + 60 }));
        if (c.decoy === 'structure') keep(spawnOne(FOUNDRY, { x: def.pos.x + near + 40, y: def.pos.y + 60 }));
        for (const s of out) w.world.enqueue({ type: 'attackObject', player: FOE, objects: [s.id], target: def.id });
        return out;
      },
    };
  }

  if (c.activity === 'squadIdle' || c.activity === 'squadMove' || c.activity === 'squadAttackMove') {
    // Cause 6, diagnosed: the old idle layout put the five 12 units apart, bodies overlapping. The three that reach the range ring first stop on it, and the two between them cannot get through
    // the gaps (their locomotion stays `moving` for 7 s): body crowding on the ring, not a late retaliation (all five were sent at once). Idle squads stand 30 apart here, as a squad stands
    // in play, and all five fire within 1.5 s. The moving squads keep the 12 they were measured at: at any realistic spacing the last member of a squad that is walking behind its neighbours
    // is shut out of the ring the same way (a path-crowding matter in the locomotion, which this change does not touch).
    const spacing = c.activity === 'squadIdle' ? 30 : 12;
    const men = [0, 1, 2, 3, 4].map((i) => w.make(c.template, ownerIndex, CENTRE.x, CENTRE.y + (i - 2) * spacing));
    const hit = men[2]!;
    const ids = men.map((m) => m.id);
    if (c.activity === 'squadMove') order({ type: 'move', player: ownerIndex, objects: ids, to: dest });
    if (c.activity === 'squadAttackMove') order({ type: 'attackMove', player: ownerIndex, objects: ids, to: dest });
    run(c.activity === 'squadIdle' ? 60 : 30);
    return { ...base, group: men, victim: hit, spawnShooters: () => shootersAgainst(hit, hit) };
  }

  const v = w.make(c.template, ownerIndex, CENTRE.x, CENTRE.y);
  if (c.activity === 'idle') run(60);
  if (c.activity === 'move') { order({ type: 'move', player: ownerIndex, objects: [v.id], to: dest }); run(30); }
  if (c.activity === 'attackMove') { order({ type: 'attackMove', player: ownerIndex, objects: [v.id], to: dest }); run(30); }
  if (c.activity === 'guard') { order({ type: 'guardPosition', player: ownerIndex, objects: [v.id], at: { x: v.pos.x, y: v.pos.y } }); run(60); }
  if (c.activity === 'farTargetIdle' || c.activity === 'orderedTarget') {
    const r = reachOf(c.template, FOUNDRY)!;
    const at = { x: v.pos.x - 0.9 * (weaponsOf(v)?.maxRange() ?? r.reach), y: v.pos.y };
    const s = keep(w.make(FOUNDRY, FOE, at.x, at.y));
    if (c.activity === 'orderedTarget') order({ type: 'attackObject', player: ownerIndex, objects: [v.id], target: s.id });
    run(150);
  }
  if (c.activity === 'farTargetAttackMove') {
    const reach = weaponsOf(v)?.maxRange() ?? 100;
    keep(w.make(FOUNDRY, FOE, v.pos.x - reach - 150, v.pos.y));
    order({ type: 'attackMove', player: ownerIndex, objects: [v.id], to: { x: v.pos.x - 900, y: v.pos.y } });
    for (let i = 0; i < 600 && (v.slots.ai?.engagedVictim?.() ?? null) === null; i++) run(1);
    run(30);
  }
  return { ...base, group: [v], victim: v, spawnShooters: () => shootersAgainst(v, v) };
}

/** Compact "state@seconds" trace: a run of the same label is one entry `label start-end`. */
function compress(labels: string[]): string {
  const out: string[] = [];
  let start = 0;
  for (let i = 1; i <= labels.length; i++) {
    if (i === labels.length || labels[i] !== labels[start]) {
      out.push(`${labels[start]} ${start}-${i}`);
      start = i;
    }
  }
  return out.join(', ');
}

interface Hit { tick: number; amount: number }
type Armoured = { attemptDamage(info: DamageInfo): void; armorAdjust?(type: string, amount: number): number };
/** Records each hit `from` the given objects on `o`'s body: the tick and the amount after armour (before any shield), without changing what the body does. */
function watch(world: World, o: SimObject, from: Set<number>, into: Hit[]): void {
  const body = o.slots.body as unknown as Armoured | undefined;
  if (body === undefined) return;
  const original = body.attemptDamage.bind(body);
  body.attemptDamage = (info: DamageInfo): void => {
    if (info.source !== null && from.has(info.source) && info.amount > 0) into.push({ tick: world.tick, amount: body.armorAdjust?.(info.damageType, info.amount) ?? info.amount });
    original(info);
  };
}

export function play(c: Cell): Outcome {
  const none: Outcome = { valid: false, shooter: '', why: '', firstHitS: null, firstShotAnyS: null, firstShotAtShooterS: null, taken: 0, dealt: 0, victimDiedS: null, shooterDiedS: null, eligible: 0, firedAtShooterInBar: 0, memberShots: [], allowedS: [], eligibleMembers: false, states: '', gapAtHit: null, pass: null };
  const scene = makeScene(c);
  const { w, group, victim } = scene;
  const groupIds = new Set(group.map((g) => g.id));
  const shooters = scene.spawnShooters();
  const shooterIds = new Set(shooters.map((s) => s.id));
  // Every hit that reaches a body is seen as it arrives (before a shield takes it, so a shield's absorbed hit counts: it wakes the victim's friends all the same).
  const onGroup: Hit[] = [];
  const onShooters: Hit[] = [];
  for (const m of group) watch(w.world, m, shooterIds, onGroup);
  for (const s of shooters) watch(w.world, s, groupIds, onShooters);
  // run until the shooters' first hit on the group (up to 30 s)
  for (let i = 0; i < 30 * TPS && onGroup.length === 0; i++) scene.tick();
  if (onGroup.length === 0) return { ...none, why: 'the shooters never hit the victim in 30 s' };
  const hitAt = (onGroup[0] as Hit).tick;
  // who could have hit the shooter at the first hit: a weapon that targets it, no more than a short approach out of reach
  const live = group.filter((m) => w.world.get(m.id) !== undefined);
  const able = live.filter((m) => shooters.some((s) => { const gap = reachGap(m, s); return gap !== null && gap <= SHORT_APPROACH; }));
  const gap0 = reachGap(victim, shooters[0]!);
  // Read at the first hit, before anyone has moved: a member already in reach (distance to reach 0 or less) keeps the flat bar; one that has to close the distance is given the time to walk it at its top
  // speed (`maxSpeed`, per tick). A structure has no locomotion, cannot walk, and keeps the flat bar whatever its gap.
  const walkS = (m: SimObject): number => {
    const gaps = shooters.map((s) => reachGap(m, s)).filter((g): g is number => g !== null);
    const closing = Math.max(0, Math.min(...gaps));
    const speed = m.slots.locomotion?.maxSpeed?.() ?? 0;
    return closing > 0 && speed > 0 ? closing / (speed * TPS) : 0;
  };
  const allowed = new Map(able.map((m) => [m.id, FIRE_BACK_S + walkS(m)] as const));
  const labels: string[] = [];
  for (let s = 0; s < 20; s++) {
    const ai = victim.slots.ai;
    const dead = w.world.get(victim.id) === undefined || (victim.slots.body?.health ?? 1) <= 0;
    const engaged = ai?.engagedVictim?.() ?? null;
    const tag = engaged === null || engaged.kind !== 'object' ? '' : shooterIds.has(engaged.id) ? '>shooter' : '>other';
    labels.push(dead ? 'dead' : `${ai?.stateName() ?? '?'}${tag}`);
    for (let i = 0; i < TPS; i++) scene.tick();
  }
  const sec = (tick: number): number => (tick - hitAt) / TPS;
  const within = w.events.filter((e) => e.tick <= hitAt + WINDOW_TICKS);
  const fired = within.filter((e): e is Extract<SimEvent, { type: 'weaponFired' }> => e.type === 'weaponFired' && groupIds.has(e.source));
  const atShooter = fired.filter((e) => e.target.kind === 'object' && shooterIds.has(e.target.id));
  const diedAt = (ids: Set<number>): number | null => {
    const d = within.find((e) => e.type === 'objectDied' && ids.has(e.victim) && e.tick >= hitAt);
    return d === undefined ? null : sec(d.tick);
  };
  const firers = new Set(atShooter.filter((e) => sec(e.tick) <= (allowed.get(e.source) ?? FIRE_BACK_S)).map((e) => e.source));
  const ableIds = new Set(able.map((m) => m.id));
  const scored = c.info === undefined && able.length > 0;
  return {
    valid: true,
    shooter: shooters.map((x) => x.template.id.replace('u2050.', '')).join('+'),
    why: '',
    firstHitS: 0,
    firstShotAnyS: fired.length === 0 ? null : Math.min(...fired.map((e) => sec(e.tick))),
    firstShotAtShooterS: atShooter.length === 0 ? null : Math.min(...atShooter.map((e) => sec(e.tick))),
    taken: Math.round(onGroup.filter((h) => h.tick <= hitAt + WINDOW_TICKS).reduce((a, h) => a + h.amount, 0)),
    dealt: Math.round(onShooters.filter((h) => h.tick <= hitAt + WINDOW_TICKS).reduce((a, h) => a + h.amount, 0)),
    victimDiedS: diedAt(new Set([victim.id])),
    shooterDiedS: diedAt(shooterIds),
    eligible: able.length,
    firedAtShooterInBar: [...firers].filter((id) => ableIds.has(id)).length,
    memberShots: group.map((m) => { const t = atShooter.filter((e) => e.source === m.id).map((e) => sec(e.tick)); return t.length === 0 ? null : Math.min(...t); }),
    allowedS: group.map((m) => allowed.get(m.id) ?? null),
    eligibleMembers: able.length === group.length,
    states: compress(labels),
    gapAtHit: gap0 === null ? null : Math.round(gap0),
    pass: scored ? able.every((m) => firers.has(m.id)) : null,
  };
}

// ---- the table ------------------------------------------------------------------------------------------------------------------------------------------------------------
const cells: Cell[] = [];
const FACTIONS: Faction[] = ['Argent', 'Kiln', 'Fray', 'Null'];
const unitName = (f: Faction, k: 'tank' | 'infantry'): string => `${f} ${(k === 'tank' ? TANK[f] : INFANTRY[f]).replace('u2050.', '')}`;

function add(c: Omit<Cell, 'id' | 'name'>): void {
  const subject = c.kind === 'defence' ? `${c.template.replace('u2050.', '')}${c.garrisoned === true ? ' with five Levies inside' : ''}` : c.kind === 'cannotHurt' ? `${c.faction} ${c.template.replace('u2050.', '')} (weapon cannot hit a tank)` : unitName(c.faction, c.kind);
  const decoy = c.decoy === undefined || c.decoy === 'none' ? '' : `, ${c.decoy === 'hero' ? 'an infantry hero' : c.decoy === 'scout' ? 'a scout bike' : 'a structure'} already in range and closer than the tanks`;
  const shooter = c.kind === 'defence' ? (c.closeIn === true ? 'two enemy tanks stand 70 away, inside its minimum range' : 'two enemy tanks drive in and shoot it') : GEO_LABEL[c.geo];
  const bar = c.activity === 'orderedTarget' ? 'stays on the ordered target (right) and is not scored' : `fires back within ${FIRE_BACK_S} s`;
  const id = [c.owner, c.faction, c.template.replace('u2050.', ''), c.activity, c.geo, c.decoy ?? '', c.garrisoned === true ? 'garrison' : '', c.closeIn === true ? 'closeIn' : ''].filter((p) => p !== '').join('/');
  const name = `${OWNER_LABEL[c.owner]} ${subject} ${ACTIVITY_LABEL[c.activity]}${decoy}, ${shooter}: ${bar}`;
  const only = process.env.A2_ONLY;
  if (only !== undefined && !id.includes(only)) return;
  cells.push({ ...c, id, name });
}

const INFO_FAR = 'the shooter is beyond anything the victim reaches or could reach with a short approach; the question is only whether it is chased across the map (it should be let go)';
for (const owner of ['H', 'C'] as const) {
  for (const faction of FACTIONS) {
    for (const kind of ['tank', 'infantry'] as const) {
      const template = kind === 'tank' ? TANK[faction] : INFANTRY[faction];
      // 1 to 4: idle, a move, an attack-move, a guard; each against a shooter inside the victim's range and one 25 beyond it
      for (const activity of ['idle', 'move', 'attackMove', 'guard'] as const) {
        for (const geo of ['a', 'b'] as const) add({ owner, faction, kind, template, activity, geo });
      }
      // 5: already shooting a far structure it chose itself
      for (const activity of ['farTargetIdle', 'farTargetAttackMove'] as const) {
        for (const geo of ['a', 'b'] as const) add({ owner, faction, kind, template, activity, geo });
      }
      // 6: on a player's attack order (people only): staying on the target is right
      if (owner === 'H') for (const geo of ['a', 'b'] as const) add({ owner, faction, kind, template, activity: 'orderedTarget', geo, info: 'staying on an ordered target is correct' });
      // 8: a squad of five, one hit (infantry only)
      if (kind === 'infantry') {
        for (const activity of ['squadIdle', 'squadMove', 'squadAttackMove'] as const) {
          for (const geo of ['a', 'b'] as const) add({ owner, faction, kind, template, activity, geo });
        }
      }
    }
  }
  // artillery from far (recorded, not scored), Argent only: nothing in the code differs by faction here
  for (const kind of ['tank', 'infantry'] as const) {
    const template = kind === 'tank' ? TANK.Argent : INFANTRY.Argent;
    for (const activity of ['idle', 'move', 'attackMove', 'guard'] as const) {
      for (const geo of ['c', 'd'] as const) add({ owner, faction: 'Argent', kind, template, activity, geo, info: INFO_FAR });
    }
  }
  // a unit whose weapon cannot hit the shooter (anti-air only): it can only stand; recorded
  for (const [faction, template] of [['Argent', 'u2050.Lumen'], ['Null', 'u2050.Packet']] as const) {
    for (const activity of ['idle', 'move', 'attackMove', 'guard'] as const) add({ owner, faction, kind: 'cannotHurt', template, activity, geo: 'a', info: 'the weapon cannot target a tank: nothing to fire' });
  }
}
// 7: base defences with two enemy tanks, then with something harmless and nearer
const DEFENCES: [Faction, string][] = [['Argent', 'u2050.Interceptor'], ['Argent', 'u2050.RailBattery'], ['Kiln', 'u2050.RotaryTurret'], ['Null', 'u2050.Sentinel'], ['Fray', 'u2050.FlakNest'], ['Kiln', 'u2050.Blockhouse'], ['Null', 'u2050.Veto']];
for (const owner of ['H', 'C'] as const) {
  for (const [faction, template] of DEFENCES) {
    for (const decoy of ['none', 'hero', 'scout', 'structure'] as const) {
      add({ owner, faction, kind: 'defence', template, activity: 'defence', geo: 'a', decoy });
      if (template === 'u2050.Blockhouse') add({ owner, faction, kind: 'defence', template, activity: 'defence', geo: 'a', decoy, garrisoned: true });
    }
  }
}
// a Rail Battery cannot fire at anything nearer than its minimum range of 120: recorded
for (const owner of ['H', 'C'] as const) add({ owner, faction: 'Argent', kind: 'defence', template: 'u2050.RailBattery', activity: 'defence', geo: 'a', decoy: 'none', closeIn: true, info: 'inside the weapon\'s minimum range of 120: it cannot fire at the tanks at all' });
// Retaliation switched off by a person (an option in the menu): the Argent pair only
for (const kind of ['tank', 'infantry'] as const) {
  const template = kind === 'tank' ? TANK.Argent : INFANTRY.Argent;
  for (const activity of ['idle', 'move', 'attackMove', 'guard'] as const) for (const geo of ['a', 'b'] as const) add({ owner: 'Hoff', faction: 'Argent', kind, template, activity, geo });
}

// ---- the cells that are not scored as a fault, and the ones that still fail ----------------------------------------------------------------------------------------------
/**
 * Intended behaviour, recorded and not scored as a failure (solar.io, 2026-11-07: "units under attack fight back unless on a player's move order", so a retreat retreats; the Retaliation option is the
 * person's to switch off). Each cell is still played, and the suite fails if one starts firing back: that would be a change to what a person asked for.
 */
const INTENDED_BY_REASON: Record<string, readonly string[]> = {
  "A person's own plain move order is obeyed under fire, and a unit with no turret on it does not retaliate [1]: `mayFightBackBusy` turns a human owner's moveTo away (ai/retaliate.ts), and rule F (ai/states/moveFire.ts) shoots with a traversing turret only, so the rifle squads, the Warden and the Null Mandate (none of the 12 turreted vehicles) hold fire": [
    "H/Argent/Warden/move/a",
    "H/Argent/Warden/move/b",
    "H/Argent/Warden/squadMove/a",
    "H/Argent/Warden/squadMove/b",
    "H/Fray/Partisan/move/a",
    "H/Fray/Partisan/move/b",
    "H/Fray/Partisan/squadMove/a",
    "H/Fray/Partisan/squadMove/b",
    "H/Kiln/Levy/move/a",
    "H/Kiln/Levy/move/b",
    "H/Kiln/Levy/squadMove/a",
    "H/Kiln/Levy/squadMove/b",
    "H/Null/Mandate/move/a",
    "H/Null/Mandate/move/b",
    "H/Null/Stalker/move/a",
    "H/Null/Stalker/move/b",
    "H/Null/Stalker/squadMove/a",
    "H/Null/Stalker/squadMove/b",
  ],
  "A person's turreted vehicle (Sabre, Ram, Magpie) on a plain move with the shooter 25 beyond its reach [1b]: rule F shoots only what is in reach, the hull is never turned or sent after the shooter, and a person's move is still obeyed (the cell fires at 15 to 19 s, once the move is over)": [
    "H/Argent/Sabre/move/b",
    "H/Fray/Magpie/move/b",
    "H/Kiln/Ram/move/b",
  ],
  "Retaliation switched off by the person, on a plain move [4a]: rule F needs the option on (`mayFire` in ai/states/moveFire.ts) and a move is obeyed, so the unit drives on and holds fire, turret or not": [
    "Hoff/Argent/Sabre/move/a",
    "Hoff/Argent/Sabre/move/b",
    "Hoff/Argent/Warden/move/a",
    "Hoff/Argent/Warden/move/b",
  ],
  "Retaliation switched off by the person: `retaliate` returns at once, so only the idle check works and it only looks inside weapon range (ai/retaliate.ts, ai/states/idle.ts) [4]": [
    "Hoff/Argent/Sabre/attackMove/b",
    "Hoff/Argent/Sabre/idle/b",
    "Hoff/Argent/Warden/attackMove/b",
    "Hoff/Argent/Warden/idle/b",
  ],
};
const INTENDED = new Set(Object.values(INTENDED_BY_REASON).flat());

/**
 * Rule F (docs/decisions.md, "2050 units fight back"; solar.io: "Units walk away under fire"): a person's turreted vehicle (Retaliation on) on a plain move with the shooter in reach fires back with
 * its turret and does not stop. These cells must pass, and the move must still be on when the first shot goes; a change that makes it stop, or hold fire, turns the suite red.
 */
const RULE_F = new Set(['H/Argent/Sabre/move/a', 'H/Kiln/Ram/move/a', 'H/Fray/Magpie/move/a']);

/**
 * The cells that still fail on this code, each with the cause. A cell id is `owner/faction/template/activity/geometry[/decoy][/garrison][/closeIn]`. The suite stays green on exactly this
 * list: a cell that starts passing, or one that starts failing, turns it red until the list is brought level.
 */
const KNOWN_FAIL_BY_CAUSE: Record<string, readonly string[]> = {
  // Empty since rule B turns a unit on a tier 0 shooter whose target has not hit it for 90 ticks: the 18 cells where a defence held an armed decoy (a scout bike or a hero) while two tanks shot
  // it now fire back. A cell that fails again goes here with its cause.
};
const KNOWN_FAIL = new Set(Object.values(KNOWN_FAIL_BY_CAUSE).flat());

const matrix: Record<string, Outcome & { name: string }> = {};
afterAll(() => {
  const out = process.env.A2_MATRIX_OUT;
  if (out !== undefined) writeFileSync(out, JSON.stringify(matrix, null, 1));
});

describe('2050 fight-back probe: what the victim does while an enemy shoots it', () => {
  for (const c of cells) {
    it(c.name, () => {
      const r = play(c);
      matrix[c.id] = { ...r, name: c.name };
      expect(r.valid, r.why).toBe(true);
      if (r.pass === null) return; // recorded only
      if (RULE_F.has(c.id)) {
        expect(r.pass, `${c.id} does not fire back within ${FIRE_BACK_S} s: rule F, a person's turreted vehicle shoots from its move (first shot at the shooter: ${r.firstShotAtShooterS}): ${r.states}`).toBe(true);
        const moveEnds = Number(/^moveTo 0-(\d+)/.exec(r.states)?.[1] ?? 0); // the first state run: the move, in whole seconds
        expect(r.firstShotAtShooterS! < moveEnds, `${c.id}: the first shot (${r.firstShotAtShooterS} s) went after the move was over or stopped: ${r.states}`).toBe(true);
        return;
      }
      if (INTENDED.has(c.id)) {
        expect(r.pass, `${c.id} fires back within ${FIRE_BACK_S} s: a person's own move order, or a person's choice to switch Retaliation off, was meant to be obeyed (INTENDED_BY_REASON)`).toBe(false);
        return;
      }
      const expectedFail = KNOWN_FAIL.has(c.id);
      expect(r.pass, expectedFail ? `${c.id} now fires back within ${FIRE_BACK_S} s: remove it from KNOWN_FAIL` : `${c.id} does not fire back within ${FIRE_BACK_S} s (first shot at the shooter: ${r.firstShotAtShooterS}): ${r.states}`).toBe(!expectedFail);
    }, 180_000);
  }
});

// ---- three facts of the code, measured on the shipped 2050 data -------------------------------------------------------------------------------------------------------------
describe('2050 fight-back probe: how often a unit looks, how long it waits, and whom it picks', () => {
  it('the shipped data give an idle check every 30 ticks (the 1000 ms the 2050 units carry; Zero Hour keeps its 60), a first check 30 ticks after going idle, a guard and attack-move scan every 15, a guard return scan every 30', () => {
    const w = u2050World(1, undefined, 300, undefined, SETUPS);
    const objects = loadU2050Files().objects!.entries as { id: string; components: { key: string; config: unknown }[] }[];
    const aiConfig = objects.find((o) => o.id === 'u2050.Sabre')!.components.find((c) => c.key === 'ai')!.config as { moodCheckRateMs: number };
    expect(aiConfig.moodCheckRateMs).toBe(1000); // what the rules say: 1 s = 30 ticks
    expect(readAiConfig(aiConfig, w.world.gameData, false, false, true).moodCheckTicks).toBe(30); // a 2050 unit honours it
    expect(readAiConfig(aiConfig, w.world.gameData, false).moodCheckTicks).toBe(60); // any other ruleset keeps the fallback it has always read (`moodCheckRateTicks`, which no unit carries): recorded hashes depend on it
    expect(readAiConfig(aiConfig, w.world.gameData, false, false, true).forceIdleTicks).toBe(30);
    expect(w.world.gameData.guardEnemyScanTicks).toBe(15);
    expect(w.world.gameData.guardEnemyReturnScanTicks).toBe(30);
    expect(w.world.gameData.guardChaseTicks).toBe(300);
  });

  it('an idle 2050 Sabre with nothing to shoot looks for a target every 30 ticks, not every 60', () => {
    const w = u2050World(1, undefined, 300, undefined, SETUPS);
    const me = w.make('u2050.Sabre', 1, 1000, 1000);
    const targeting = w.world.services.combat.targeting;
    const original = targeting.findRanked.bind(targeting);
    let looks = 0;
    targeting.findRanked = (obj, range, query) => { if (obj === me) looks++; return original(obj, range, query); };
    w.run(330);
    expect(looks).toBeGreaterThanOrEqual(9); // 330 ticks: the first check at 30, then every 30 (60 would give 5)
    expect(looks).toBeLessThanOrEqual(11);
  });

  it.each([['u2050.Sabre'], ['u2050.RotaryTurret']])('a %s that finishes one target goes idle and looks again exactly 30 ticks later', (template) => {
    const w = u2050World(1, undefined, 300, undefined, SETUPS);
    const me = w.make(template, 1, 1000, 1000);
    if (template === 'u2050.RotaryTurret') w.make(POWER_PLANT.Argent, 1, 300, 300); // the turret draws 1 power: unpowered, it is browned out and never looks
    w.make('u2050.Partisan', FOE, 1060, 1000); // dies first (nearest)
    w.make('u2050.Partisan', FOE, 1070, 1040); // already in range, waiting
    let wentIdle = -1;
    let looked = -1;
    let before = false;
    for (let i = 0; i < 900 && looked < 0; i++) {
      w.run(1);
      const name = me.slots.ai!.stateName();
      if (name === 'attackObject') { if (wentIdle >= 0) looked = w.world.tick; else before = true; }
      else if (name === 'idle' && before && wentIdle < 0) wentIdle = w.world.tick;
    }
    expect(before).toBe(true);
    expect(wentIdle).toBeGreaterThan(0);
    expect(looked - wentIdle).toBe(30);
  });

  it('the pick is by threat, then distance: an idle Sabre takes an armed Sabre 140 away that is shooting it over an unarmed Foundry 100 away', () => {
    const w = u2050World(1, undefined, 300, undefined, SETUPS);
    const me = w.make('u2050.Sabre', 1, 1000, 1000);
    w.make(FOUNDRY, FOE, 1100, 1000);
    const foe = w.make('u2050.Sabre', FOE, 1000, 1140);
    w.world.enqueue({ type: 'attackObject', player: FOE, objects: [foe.id], target: me.id });
    w.run(100);
    expect(me.slots.ai!.engagedVictim?.() ?? null).toEqual({ kind: 'object', id: foe.id });
  });
});
