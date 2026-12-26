// Friendly fire off (gameData `friendlyFire: false`) against every 2050 special power that deals damage or lays a damaging field. The list is derived from the shipped rules (the component that
// implements each power, and what the objects it makes can do), not picked by hand, and the test fails when the derived set and the table of recipes differ, so a power added to the rules must be
// given a recipe or be classified as harmless. Each recipe presses the power on a crowd of one own unit, one own building, one allied unit, one enemy unit and building and one neutral object.
// The science and the reload of every power are removed in the test's rules so each can be pressed at once from a finished host; nothing else about the content changes.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ME = 1;
const ALLY = 2;
const FOE = 3;

// ---- the derivation ---------------------------------------------------------------------------------------------------------------------------------------------------------------------

interface Entry { id: string; [k: string]: unknown }
const files = loadU2050Files();
const entries = (kind: string): Entry[] => (files[kind]?.entries ?? []) as Entry[];
const weapons = new Map(entries('weapons').map((w) => [w.id, w as unknown as { id: string; damage: { primary: number; secondary: number; type: string } }]));
const objects = new Map(entries('objects').map((o) => [o.id, o as unknown as { id: string; weaponSets: unknown[]; components: { type: string; config: unknown }[] }]));
const ocls = new Map(entries('objectCreationLists').map((o) => [o.id, o as unknown as { steps: unknown[] }]));

/** Every string inside a JSON value. */
function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const v of x) strings(v, out);
  else if (x !== null && typeof x === 'object') for (const v of Object.values(x)) strings(v, out);
  return out;
}
const hurts = (weaponId: string): boolean => {
  const w = weapons.get(weaponId);
  return w !== undefined && (w.damage.primary > 0 || w.damage.secondary > 0) && w.damage.type !== 'healing';
};

/** Components that deal damage by themselves when their power is pressed: Deep Bore's charge, the Comet's bomb run, the Brand's purge, the Ram's crush, the Tick's blast, the Razor's thrown Tick. */
const DIRECT = ['bore', 'lineRun', 'power.thermalPurge', 'ramCharge', 'latch', 'launchPassenger'];
/** Components that make objects: the power does damage when what it makes can. */
const CREATORS = ['power.spawn', 'power.lineSpawn', 'power.dropSite', 'power.strikeCorridor'];
/** Components of the other powers: none deals damage when pressed. High-Draw and the Thresher's flak mode only swap the weapon used by later attacks. A type not listed fails the test, to be classified. */
const HARMLESS = ['unpack', 'pack', 'tether', 'exchange', 'override', 'overwatch', 'holdToClaim', 'perch', 'recall', 'jetPack', 'resurrect', 'specialAbility', 'flashover', 'silence', 'projector', 'brace', 'blink', 'poweredWeaponMode', 'weaponMode',
  'auditMark', 'power.blackout', 'power.scrapRepair', 'power.heatSet', 'power.hackPower', 'power.nullCard', 'power.recallUnits', 'death.powerCompletion', 'power.totalNetwork', 'power.standFast', 'eatWreck', 'power.unbroken', 'power.totalMobilisation',
  // generals-fray F12: Turncoat changes an owner; Scrap Detonation's blast is enemies-only (radiusDamageAffects: enemies, combat/scrapDetonation.ts), so neither reaches a friend
  'power.scrapDetonation', 'power.turncoat',
  // generals-null N4: Final Notice only shields the caster's own Decree, it deals no damage
  'power.finalNotice'];
/** Components of a made object that deal damage: a field that fires a weapon, the contagion. */
const HARMING = ['contagion', 'fireWeapon.periodic', 'death.fireWeapon', 'scorchField'];

/** The templates a creator component makes: the objects of its OCL, or its own template. */
function made(cfg: unknown): string[] {
  const out: string[] = [];
  for (const s of strings(cfg)) {
    const o = ocls.get(s);
    if (o !== undefined) out.push(...strings(o.steps).filter((t) => objects.has(t)));
    else if (objects.has(s)) out.push(s);
  }
  return out;
}
function objectDamages(id: string): boolean {
  const o = objects.get(id);
  if (o === undefined) return false;
  if (strings(o.weaponSets).some(hurts)) return true;
  return o.components.some((c) => HARMING.includes(c.type) || strings(c.config).some(hurts));
}

/** The classification of every special power of the rules. */
function classify(): { damaging: string[]; unclassified: string[] } {
  const damaging: string[] = [];
  const unclassified: string[] = [];
  for (const p of entries('specialPowers')) {
    const impl: { type: string; config: unknown }[] = [];
    for (const o of objects.values()) for (const c of o.components) if (c.type !== 'power.ability' && JSON.stringify(c.config).includes(`"${p.id}"`)) impl.push(c);
    let bad = false;
    for (const c of impl) {
      if (!DIRECT.includes(c.type) && !CREATORS.includes(c.type) && !HARMLESS.includes(c.type)) unclassified.push(`${p.id}: ${c.type}`);
      if (DIRECT.includes(c.type)) bad = true;
      if (CREATORS.includes(c.type) && made(c.config).some(objectDamages)) bad = true;
    }
    if (impl.length === 0) unclassified.push(`${p.id}: no component`);
    if (bad) damaging.push(p.id);
  }
  return { damaging: damaging.sort(), unclassified };
}

// ---- the scene --------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const world = (faction: string, enemyFaction: string, switchOff = true): U2050World => {
  const players: PlayerSetup[] = [
    { index: 1, faction, color: 1, money: 100000, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction, color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: enemyFaction, color: 3, money: 100000 },
  ];
  return u2050World(1, (f: RulesFiles) => {
    for (const p of f.specialPowers!.entries as { reloadMs: number; requiredScience: string | null }[]) { p.reloadMs = 0; p.requiredScience = null; }
    if (!switchOff) delete (f.gameData!.entries[0] as { friendlyFire?: boolean }).friendlyFire;
  }, 400, undefined, players);
};

interface Crowd { own: SimObject; ownBuilding: SimObject; ally: SimObject; foe: SimObject; foeBuilding: SimObject; neutral: SimObject }
/** The six objects around (x, y): the four soldiers in a row at y - 10, the two Depots at y + 24. `unit` is the template of the soldiers. */
function crowd(g: U2050World, x: number, y: number, unit = 'u2050.Tinker', gap = 14, depotDy = 24): Crowd {
  const s = gap / 14;
  const mk = (t: string, owner: number, dx: number, dy: number): SimObject => (t.includes('Depot') ? g.make(t, owner, x + dx * s, y + dy) : g.world.create(t, owner, { x: x + dx * s, y: y + dy, z: 0 }, 0));
  return {
    own: mk(unit, ME, -14, -10), ownBuilding: mk('u2050.Depot', ME, -14, depotDy), ally: mk(unit, ALLY, 0, -10), foe: mk(unit, FOE, 14, -10), foeBuilding: mk('u2050.Depot', FOE, 14, depotDy), neutral: mk(unit, 0, 28, -10),
  };
}
const hp = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;
const full = (g: U2050World, o: SimObject): boolean => hp(g, o) === (o.slots.body?.maxHealth ?? -1);

interface Recipe {
  /** Faction of players 1 and 2 (the host's), and of player 3. */
  faction: string;
  enemyFaction: string;
  /** Builds what the power needs, presses it and returns the crowd. */
  press: (g: U2050World) => Crowd;
  ticks: number;
  /** A written cost: the owner's side is hit as before (Deep Bore hurts every unit on its line). */
  exempt?: boolean;
  /** With the switch absent the power does hurt a friend in this scene (so the pairing is not vacuous). */
  hurtsFriendsOnBase: boolean;
}

const cmd = (g: U2050World, host: SimObject, power: string, extra: Record<string, unknown> = {}): void => {
  g.world.enqueue({ type: 'specialPower', player: ME, objects: [host.id], power, ...extra } as never);
};

const RECIPES: Record<string, Recipe> = {
  'u2050.Ability_BrandThermalPurge': {
    faction: 'u2050.FactionKiln', enemyFaction: 'u2050.FactionArgent', ticks: 1, hurtsFriendsOnBase: false,
    press(g) {
      const brand = g.make('u2050.Brand', ME, 1200, 800);
      const c = crowd(g, 1200, 800);
      brand.slots.ai!.stop('player'); // isolate the purge from the ordinary flamer
      heatOf(brand)!.setHeat(100);
      cmd(g, brand, 'u2050.Ability_BrandThermalPurge');
      return c;
    },
  },
  'u2050.Ability_CometLineRun': {
    faction: 'u2050.FactionArgent', enemyFaction: 'u2050.FactionKiln', ticks: 900, hurtsFriendsOnBase: true,
    press(g) {
      const comet = g.make('u2050.Comet', ME, 300, 800);
      const c = crowd(g, 1200, 800);
      cmd(g, comet, 'u2050.Ability_CometLineRun', { pos: { x: 1000, y: 800 }, to: { x: 1400, y: 800 } });
      return c;
    },
  },
  'u2050.Ability_CinderLineRun': {
    faction: 'u2050.FactionKiln', enemyFaction: 'u2050.FactionArgent', ticks: 900, hurtsFriendsOnBase: false,
    press(g) {
      const cinder = g.make('u2050.Cinder', ME, 300, 800);
      const c = crowd(g, 1200, 800);
      cmd(g, cinder, 'u2050.Ability_CinderLineRun', { pos: { x: 1000, y: 800 }, to: { x: 1400, y: 800 } });
      return c;
    },
  },
  'u2050.Ability_RamCharge': {
    faction: 'u2050.FactionKiln', enemyFaction: 'u2050.FactionArgent', ticks: 400, hurtsFriendsOnBase: false,
    press(g) {
      const c = crowd(g, 850, 810, 'u2050.Hauler', 30, 300); // the four Haulers stand in a row at y 800 (own, ally, enemy, neutral), the Ram's lane; the Depots are off the lane
      const ram = g.make('u2050.Ram', ME, 600, 800);
      g.world.enqueue({ type: 'move', player: ME, objects: [ram.id], to: { x: 1100, y: 800 } });
      g.run(3);
      cmd(g, ram, 'u2050.Ability_RamCharge');
      return c;
    },
  },
  'u2050.Ability_TickLatch': {
    faction: 'u2050.FactionFray', enemyFaction: 'u2050.FactionKiln', ticks: 200, hurtsFriendsOnBase: false,
    press(g) {
      const c = crowd(g, 1200, 800, 'u2050.Hauler');
      const tick = g.make('u2050.Tick', ME, 1100, 800);
      g.world.enqueue({ type: 'enterAndCollide', player: ME, objects: [tick.id], target: c.foe.id, kind: 'latch' } as never);
      g.run(150);
      cmd(g, tick, 'u2050.Ability_TickLatch');
      return c;
    },
  },
  'u2050.Ability_RazorLaunch': {
    faction: 'u2050.FactionFray', enemyFaction: 'u2050.FactionKiln', ticks: 700, hurtsFriendsOnBase: false,
    press(g) {
      const c = crowd(g, 1200, 800, 'u2050.Hauler');
      const razor = g.make('u2050.Razor', ME, 1050, 800);
      const tick = g.make('u2050.Tick', ME, 1060, 800);
      g.world.enqueue({ type: 'enter', player: ME, objects: [tick.id], target: razor.id });
      g.run(60);
      cmd(g, razor, 'u2050.Ability_RazorLaunch', { pos: { x: c.foe.pos.x, y: c.foe.pos.y } });
      return c;
    },
  },
  'u2050.Power_Conscription': {
    faction: 'u2050.FactionKiln', enemyFaction: 'u2050.FactionArgent', ticks: 400, hurtsFriendsOnBase: false,
    press(g) {
      const bunker = g.make('u2050.CommandBunker', ME, 300, 300);
      const yard = g.make('u2050.DrillYard', ME, 1000, 800);
      const c = crowd(g, 1060, 800);
      cmd(g, bunker, 'u2050.Power_Conscription', { target: yard.id });
      return c;
    },
  },
  'u2050.Power_Contagion': {
    // the virus never takes the owner's side or its allies' (docs/components/contagion.md), so it hurts no friend with the switch absent either
    faction: 'u2050.FactionFray', enemyFaction: 'u2050.FactionKiln', ticks: 500, hurtsFriendsOnBase: false,
    press(g) {
      const hail = g.make('u2050.Hailstorm', ME, 300, 300);
      const c = crowd(g, 1200, 800, 'u2050.Hauler'); // the virus hits machines, not people
      cmd(g, hail, 'u2050.Power_Contagion', { pos: { x: 1200, y: 800 } });
      return c;
    },
  },
  'u2050.Power_DeepBore': {
    faction: 'u2050.FactionKiln', enemyFaction: 'u2050.FactionArgent', ticks: 600, exempt: true, hurtsFriendsOnBase: true,
    press(g) {
      const silo = g.make('u2050.FusionSilo', ME, 100, 100);
      g.make('u2050.FusionFurnace', ME, 100, 260);
      const c = crowd(g, 1100, 710); // the units stand on the line y 700
      cmd(g, silo, 'u2050.Power_DeepBore', { pos: { x: 800, y: 700 }, to: { x: 1400, y: 700 } });
      return c;
    },
  },
  'u2050.Power_DroneCloud': {
    faction: 'u2050.FactionArgent', enemyFaction: 'u2050.FactionKiln', ticks: 200, hurtsFriendsOnBase: false,
    press(g) {
      const lance = g.make('u2050.OrbitalLance', ME, 300, 300);
      g.make('u2050.FusionPlant', ME, 300, 460); // the Lance is offline without power
      const c = crowd(g, 1200, 800);
      cmd(g, lance, 'u2050.Power_DroneCloud', { pos: { x: 1200, y: 800 } });
      return c;
    },
  },
  'u2050.Power_StrikeCorridor': {
    faction: 'u2050.FactionArgent', enemyFaction: 'u2050.FactionKiln', ticks: 600, hurtsFriendsOnBase: true,
    press(g) {
      const hub = g.make('u2050.CommandHub', ME, 300, 300);
      const c = crowd(g, 1200, 800);
      cmd(g, hub, 'u2050.Power_StrikeCorridor', { pos: { x: 1000, y: 800 }, to: { x: 1400, y: 800 } });
      return c;
    },
  },
  'u2050.Power_Firebreak': {
    // the wall's segments burn enemies only (fieldWallBurn); under Firestorm they heat the owner's own units instead, which the kilnFire tests hold
    faction: 'u2050.FactionKiln', enemyFaction: 'u2050.FactionArgent', ticks: 300, hurtsFriendsOnBase: false,
    press(g) {
      const bunker = g.make('u2050.CommandBunker', ME, 300, 300);
      const c = crowd(g, 1100, 810); // the units stand on the line y 800
      cmd(g, bunker, 'u2050.Power_Firebreak', { pos: { x: 800, y: 800 }, to: { x: 1400, y: 800 } });
      return c;
    },
  },
  'u2050.Power_LocustRun': {
    faction: 'u2050.FactionFray', enemyFaction: 'u2050.FactionKiln', ticks: 600, hurtsFriendsOnBase: true, // F9: ten Gnats fire their guns along the line
    press(g) {
      const hideout = g.make('u2050.Hideout', ME, 300, 300);
      const c = crowd(g, 1200, 800);
      cmd(g, hideout, 'u2050.Power_LocustRun', { pos: { x: 1000, y: 800 }, to: { x: 1400, y: 800 } });
      return c;
    },
  },
  'u2050.Ability_BuzzardLaunch': {
    faction: 'u2050.FactionFray', enemyFaction: 'u2050.FactionKiln', ticks: 700, hurtsFriendsOnBase: false, // F9: the Buzzard is built carrying three Ticks
    press(g) {
      const c = crowd(g, 1200, 800, 'u2050.Hauler');
      const buzzard = g.make('u2050.Buzzard', ME, 1050, 800);
      g.run(60);
      cmd(g, buzzard, 'u2050.Ability_BuzzardLaunch', { pos: { x: c.foe.pos.x, y: c.foe.pos.y } });
      return c;
    },
  },
  'u2050.Power_RelayDrop': {
    faction: 'u2050.FactionArgent', enemyFaction: 'u2050.FactionKiln', ticks: 500, hurtsFriendsOnBase: false,
    press(g) {
      const hub = g.make('u2050.CommandHub', ME, 300, 300);
      const c = crowd(g, 1200, 800);
      g.world.players[ME]?.upgrades.add('u2050.Upgrade_GeneralHardlight'); // the dropped pylon fires its Live Mesh weapon only for a Hardlight commander (it was Defensive mode before the generals)
      cmd(g, hub, 'u2050.Power_RelayDrop', { pos: { x: 1100, y: 800 } });
      return c;
    },
  },
};

const play = (id: string, switchOff: boolean) => {
  const r = RECIPES[id] as Recipe;
  const g = world(r.faction, r.enemyFaction, switchOff);
  const c = r.press(g);
  const rejected = g.events.filter((e) => e.type === 'commandRejected');
  g.run(r.ticks);
  rejected.push(...g.events.filter((e) => e.type === 'commandRejected').slice(rejected.length));
  return { g, c, rejected };
};

describe('the derivation', () => {
  it('every special power of the rules is classified (a new component type must be put in a list)', () => {
    expect(classify().unclassified).toEqual([]);
  });

  it('the powers that deal damage or lay a damaging field are exactly the ones with a recipe below', () => {
    expect(classify().damaging).toEqual(Object.keys(RECIPES).sort());
  });
});

describe('each damaging power, pressed on a crowd (own unit and building, allied unit, enemy unit and building, neutral unit)', () => {
  for (const id of Object.keys(RECIPES)) {
    const exempt = RECIPES[id]!.exempt === true;
    it(`${id}: the enemy is hurt; ${exempt ? 'the owner\'s side is hit as before (a written cost)' : 'own and allied units and buildings take nothing'}`, () => {
      const { g, c, rejected } = play(id, true);
      expect(rejected).toEqual([]);
      expect(full(g, c.foe) && full(g, c.foeBuilding)).toBe(false);
      if (exempt) {
        expect(full(g, c.own)).toBe(false);
        expect(full(g, c.ally)).toBe(false);
      } else {
        for (const o of [c.own, c.ownBuilding, c.ally]) expect(full(g, o)).toBe(true);
      }
    });

    if (RECIPES[id]!.hurtsFriendsOnBase) {
      it(`${id}: with the switch absent the same press does hurt the owner's side`, () => {
        const { g, c } = play(id, false);
        expect(full(g, c.own) && full(g, c.ownBuilding) && full(g, c.ally)).toBe(false);
      });
    }
  }
});
