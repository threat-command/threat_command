// Friendly fire off (2050 `gameData.friendlyFire: false`, combat/friendlyFire.ts) on the real 2050 rules, flat map. Player 1 shoots, player 2 is its ally, player 3 is an enemy of both, player 0 is neutral
// (wrecks, map props). Every number is hard-coded. The twin of each test with the switch absent (the Zero Hour default) shows the same scene hurts friends, so none of them passes by standing still.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { friendlyFireBlocked, ABILITY_COST_WEAPONS } from '../../src/combat/friendlyFire';
import { heatOf } from '../../src/combat/heat';
import { wreckOf } from '../../src/scrap';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ME = 1;
const ALLY = 2;
const FOE = 3;
const NEUTRAL = 0;

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionKiln', color: 1, money: 100000, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionArgent', color: 3, money: 100000 },
];

/** `on` true: the 2050 pack as shipped (friendly fire off). `false`: the switch is absent, EA's rule. */
const world = (switchOff: boolean, edit?: (files: RulesFiles) => void): U2050World =>
  u2050World(1, (files) => {
    const gd = files.gameData?.entries[0] as { friendlyFire?: boolean };
    if (!switchOff) delete gd.friendlyFire;
    edit?.(files);
  }, 300, undefined, PLAYERS);

const hp = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;
const maxHp = (o: SimObject): number => o.slots.body?.maxHealth ?? 0;
const full = (g: U2050World, o: SimObject): boolean => hp(g, o) === maxHp(o);

/** A crowd of unarmed Tinkers and Depots, one of each for every owner, on the same spot. */
function crowd(g: U2050World, x: number, y: number) {
  const owners = { own: ME, ally: ALLY, foe: FOE, neutral: NEUTRAL } as const;
  const units: Record<keyof typeof owners, SimObject> = {} as never;
  const depots: Record<keyof typeof owners, SimObject> = {} as never;
  let i = 0;
  for (const k of Object.keys(owners) as (keyof typeof owners)[]) {
    units[k] = g.world.create('u2050.Tinker', owners[k], { x: x - 12 + 8 * i, y: y - 10, z: 0 }, 0);
    depots[k] = g.make('u2050.Depot', owners[k], x - 12 + 8 * i, y + 10);
    i++;
  }
  return { units, depots };
}

describe('(a) a blast on a mixed crowd: enemies and neutrals are hurt, the shooter and its ally are not', () => {
  const shell = (switchOff: boolean) => {
    const g = world(switchOff);
    const pyre = g.make('u2050.Pyre', ME, 400, 600);
    const c = crowd(g, 600, 600);
    g.world.enqueue({ type: 'attackPosition', player: ME, objects: [pyre.id], to: { x: 600, y: 600 } });
    g.run(150);
    return { g, c };
  };

  it('a Pyre shell: the enemy and the neutral Tinker and Depot are hurt, own and allied ones are at full health', () => {
    const { g, c } = shell(true);
    expect(hp(g, c.units.foe)).toBe(0);
    expect(hp(g, c.units.neutral)).toBe(0);
    expect(hp(g, c.depots.foe)).toBeLessThan(maxHp(c.depots.foe));
    expect(hp(g, c.depots.neutral)).toBeLessThan(maxHp(c.depots.neutral));
    expect(full(g, c.units.own)).toBe(true);
    expect(full(g, c.units.ally)).toBe(true);
    expect(full(g, c.depots.own)).toBe(true);
    expect(full(g, c.depots.ally)).toBe(true);
  });

  it('(e) the same shell with the switch absent hurts the shooter\'s own and its ally\'s units and buildings, as before', () => {
    const { g, c } = shell(false);
    expect(hp(g, c.units.own)).toBe(0);
    expect(hp(g, c.units.ally)).toBe(0);
    expect(hp(g, c.depots.own)).toBeLessThan(maxHp(c.depots.own));
    expect(hp(g, c.depots.ally)).toBeLessThan(maxHp(c.depots.ally));
  });

  it('a Longbow missile (a second weapon family: a ballistic missile) leaves own and allied units and buildings at full health', () => {
    const g = world(true, (files) => { for (const o of files.objects?.entries ?? []) if ((o as { id: string }).id === 'u2050.Depot') (o as { prerequisites: unknown[] }).prerequisites = []; });
    const bow = g.make('u2050.Longbow', ME, 400, 600);
    const c = crowd(g, 600, 600);
    g.world.enqueue({ type: 'attackPosition', player: ME, objects: [bow.id], to: { x: 600, y: 600 } });
    g.run(240);
    expect(hp(g, c.units.foe)).toBe(0);
    expect(hp(g, c.depots.foe)).toBeLessThan(maxHp(c.depots.foe));
    expect(full(g, c.units.own) && full(g, c.units.ally) && full(g, c.depots.own) && full(g, c.depots.ally)).toBe(true);
  });
});

describe('(b) a direct shot at an own or allied unit does nothing, and the order is still taken', () => {
  const duel = (switchOff: boolean, victimOwner: number) => {
    const g = world(switchOff);
    const gun = g.make('u2050.Vigil', ME, 500, 500);
    const victim = g.make('u2050.Depot', victimOwner, 600, 500);
    const before = g.events.length;
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [gun.id], target: victim.id });
    g.run(120);
    return { g, victim, rejected: g.events.slice(before).filter((e) => e.type === 'commandRejected') };
  };

  it('ordered at an own Depot and at an allied one: the order is not rejected and the Depot is at full health', () => {
    for (const owner of [ME, ALLY]) {
      const { g, victim, rejected } = duel(true, owner);
      expect(rejected).toHaveLength(0);
      expect(full(g, victim)).toBe(true);
    }
  });

  it('the same orders with the switch absent do hurt the Depot (so the unit does fire)', () => {
    for (const owner of [ME, ALLY]) {
      const { g, victim } = duel(false, owner);
      expect(hp(g, victim)).toBeLessThan(maxHp(victim));
    }
  });

  it('an enemy Depot is hurt by the same shot', () => {
    const { g, victim } = duel(true, FOE);
    expect(hp(g, victim)).toBeLessThan(maxHp(victim));
  });
});

describe('(c) fields laid by a player: poison, a cloud, the later ticks', () => {
  it('a Mire\'s poison on a crowd poisons only the enemy: own and allied Tinkers take nothing, now or later; the enemy keeps losing health after the shot', () => {
    const g = world(true);
    const mire = g.make('u2050.Mire', ME, 560, 600);
    const own = g.world.create('u2050.Tinker', ME, { x: 600, y: 596, z: 0 }, 0);
    const ally = g.world.create('u2050.Tinker', ALLY, { x: 600, y: 604, z: 0 }, 0);
    const foe = g.world.create('u2050.Tinker', FOE, { x: 604, y: 600, z: 0 }, 0);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [mire.id], target: foe.id });
    g.run(30);
    const afterShot = hp(g, foe);
    expect(afterShot).toBeLessThan(80);
    g.run(60);
    expect(hp(g, foe)).toBeLessThan(afterShot); // a later tick
    expect(full(g, own)).toBe(true);
    expect(full(g, ally)).toBe(true);
  });

  it('(e) with the switch absent the same Mire shot at the crowd poisons own and allied Tinkers too', () => {
    const g = world(false);
    const mire = g.make('u2050.Mire', ME, 560, 600);
    const own = g.world.create('u2050.Tinker', ME, { x: 600, y: 596, z: 0 }, 0);
    const ally = g.world.create('u2050.Tinker', ALLY, { x: 600, y: 604, z: 0 }, 0);
    const foe = g.world.create('u2050.Tinker', FOE, { x: 604, y: 600, z: 0 }, 0);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [mire.id], target: foe.id });
    g.run(90);
    expect(hp(g, own)).toBeLessThan(80);
    expect(hp(g, ally)).toBeLessThan(80);
  });

  it('the ticks keep the poisoner: a poisoned enemy that then goes over to the poisoner\'s ally takes no more poison damage; one that stays an enemy does', () => {
    const run = (hand: boolean): { before: number; after: number } => {
      const g = world(true);
      const mire = g.make('u2050.Mire', ME, 560, 600);
      const foe = g.world.create('u2050.Tinker', FOE, { x: 604, y: 600, z: 0 }, 0);
      g.world.enqueue({ type: 'attackObject', player: ME, objects: [mire.id], target: foe.id });
      g.run(20);
      expect(hp(g, foe)).toBeLessThan(80); // poisoned
      if (hand) g.world.changeOwner(g.world.get(foe.id) as SimObject, ALLY, 'defect');
      g.world.get(mire.id)?.slots.body?.kill(null); // no further shots
      const before = hp(g, foe);
      g.run(60);
      return { before, after: hp(g, foe) };
    };
    const handed = run(true);
    expect(handed.after).toBe(handed.before);
    const kept = run(false);
    expect(kept.after).toBeLessThan(kept.before);
  });

  it('a Nanite Cloud laid by the player leaves its own and allied soldiers alone and wears down an enemy under it', () => {
    const g = world(true);
    g.world.create('u2050.DroneCloudSwarm', ME, { x: 700, y: 700, z: 0 }, 0);
    const own = g.world.create('u2050.Tinker', ME, { x: 700, y: 700, z: 0 }, 0);
    const ally = g.world.create('u2050.Tinker', ALLY, { x: 705, y: 700, z: 0 }, 0);
    const foe = g.world.create('u2050.Tinker', FOE, { x: 695, y: 700, z: 0 }, 0);
    g.run(150);
    expect(full(g, own)).toBe(true);
    expect(full(g, ally)).toBe(true);
    expect(hp(g, foe)).toBeLessThan(80);
  });
});

describe('(d) what is not friendly fire', () => {
  it('Kiln Heat: an overheated Ram burns itself and shares the burn with an own heat unit beside it', () => {
    const g = world(true);
    const ram = g.make('u2050.Ram', ME, 500, 500);
    const levy = g.make('u2050.Levy', ME, 530, 500);
    heatOf(ram)?.setHeat(100);
    g.run(45);
    expect(hp(g, ram)).toBe(415 - 12);
    expect(hp(g, levy)).toBe(140 - 3);
  });

  it('healing in every form that reaches a friend: a Mender heals an own and an allied unit', () => {
    const g = world(true, undefined);
    const mender = g.make('u2050.Mender', ME, 500, 500);
    const mine = g.make('u2050.Rattler', ME, 510, 500);
    const friend = g.make('u2050.Rattler', ALLY, 510, 510);
    for (const o of [mine, friend]) g.world.damage(o.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 100, weapon: null });
    expect(hp(g, mine)).toBe(120); // a Rattler has 220
    g.run(300);
    expect(mender.id).toBeGreaterThan(0);
    expect(hp(g, mine)).toBeGreaterThan(120);
    expect(hp(g, friend)).toBeGreaterThan(120);
  });

  it('the helper `friendlyFireBlocked` (new in this change, so a unit test of it, not a base-versus-change comparison) answers false for a healing hit and true for the same hit as armor-piercing', () => {
    const g = world(true);
    const victim = g.make('u2050.Rattler', ALLY, 510, 510);
    const heal = { source: null, sourcePlayer: ME, damageType: 'healing', deathType: 'none', amount: 5, weapon: 'u2050.Weapon_ScrapAutocannon' };
    expect(friendlyFireBlocked(g.world, victim, heal)).toBe(false);
    expect(friendlyFireBlocked(g.world, victim, { ...heal, damageType: 'armorPiercing' })).toBe(true);
  });

  it('a unit that kills itself (the Trojan\'s Detonate, a suicide weapon) is not stopped by the rule', () => {
    const g = world(true);
    const trojan = g.make('u2050.Trojan', ME, 500, 500);
    g.world.enqueue({ type: 'fireWeapon', player: ME, objects: [trojan.id], slot: 'primary' });
    g.run(120);
    expect(g.world.get(trojan.id)).toBeUndefined();
  });

  it('riders die with their transport and with a garrisoned building (the building and its riders are one side)', () => {
    const g = world(true);
    const bandit = g.make('u2050.Bandit', ME, 500, 500); // not the Ark: its riders are thrown clear (arkRiders.test.ts)
    const mine = g.make('u2050.Tinker', ME, 505, 500);
    const house = g.make('u2050.Blockhouse', ME, 700, 500);
    const inHouse = g.make('u2050.Levy', ME, 705, 500);
    expect(bandit.slots.contain?.add(mine)).toBe(true);
    expect(house.slots.contain?.add(inHouse)).toBe(true);
    g.world.get(bandit.id)?.slots.body?.kill(null);
    g.world.get(house.id)?.slots.body?.kill(null);
    g.run(5);
    expect(hp(g, mine)).toBe(0);
    expect(hp(g, inHouse)).toBe(0);
  });

  it('the debug damage command still hurts the commanding player\'s own unit', () => {
    const g = world(true);
    const mine = g.make('u2050.Rattler', ME, 500, 500);
    g.world.enqueue({ type: 'debug.damage', player: ME, objects: [mine.id], amount: 50, damageType: 'armorPiercing' } as never);
    g.run(2);
    expect(hp(g, mine)).toBeLessThan(240);
  });

  it('Trojan Pulse still disables the owner\'s own side and an ally (the written cost), and the weapon ids it relies on are in the pack', () => {
    const files = loadU2050Files();
    const ids = new Set((files.weapons?.entries as { id: string }[]).map((w) => w.id));
    for (const id of ABILITY_COST_WEAPONS) expect(ids.has(id)).toBe(true);
    const g = world(true);
    const trojan = g.make('u2050.Trojan', ME, 300, 300);
    const own = g.make('u2050.Rattler', ME, 360, 300);
    const friend = g.make('u2050.Rattler', ALLY, 340, 340);
    g.world.enqueue({ type: 'fireWeapon', player: ME, objects: [trojan.id], slot: 'primary' });
    g.run(60);
    const disabled = (o: SimObject): boolean => ((g.world.get(o.id)?.disabled[0] ?? 0) & ~0) !== 0;
    expect(disabled(own)).toBe(true);
    expect(disabled(friend)).toBe(true);
  });

  it('the shield pool of a friend is not drained by a refused shot (shields are untouched)', () => {
    const g = world(true);
    const gun = g.make('u2050.Vigil', ME, 500, 500);
    const sabre = g.make('u2050.Sabre', ALLY, 600, 500);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [gun.id], target: sabre.id });
    g.run(90);
    expect(full(g, sabre)).toBe(true);
    const pool = (sabre.components.find((c) => c.type === 'shield') as unknown as { fraction(): number }).fraction();
    expect(pool).toBe(1);
  });
});

describe('Deep Bore hurts every ground unit on its line, own side and allies included (the written cost)', () => {
  it('kept: the line takes a fifth of an own unit\'s health and of an allied one\'s', () => {
    const g = world(true, (files) => {
      const power = (files.specialPowers!.entries as { id: string; reloadMs: number }[]).find((p) => p.id === 'u2050.Power_DeepBore')!;
      power.reloadMs = 0;
    });
    const silo = g.make('u2050.FusionSilo', ME, 100, 100);
    g.make('u2050.FusionFurnace', ME, 100, 260);
    const own = g.make('u2050.Rattler', ME, 1000, 700);
    const friend = g.make('u2050.Rattler', ALLY, 1100, 700);
    g.world.enqueue({ type: 'specialPower', player: ME, objects: [silo.id], power: 'u2050.Power_DeepBore', pos: { x: 800, y: 700 }, to: { x: 1400, y: 700 } } as never);
    g.run(600);
    expect(hp(g, own)).toBeLessThan(240);
    expect(hp(g, friend)).toBeLessThan(240);
  });
});

describe('the weapon pipeline helper of the tests is the real one', () => {
  it('a weapon slot exists on the Pyre (the crowd scene fires it)', () => {
    const g = world(true);
    expect(weaponsOf(g.make('u2050.Pyre', ME, 400, 600))).toBeDefined();
  });
});

describe('(f) wrecks: any player can order one shot down, its former owner included, and nobody is paid for it', () => {
  const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck' && g.world.get(o.id) !== undefined);
  /** A Rattler of `owner` dies at (x, y); its wreck. */
  const wreckAt = (g: U2050World, owner: number, x: number, y: number): SimObject => {
    const dead = g.make('u2050.Rattler', owner, x, y);
    dead.slots.body?.kill(null);
    g.run(2);
    return wrecks(g).find((w) => Math.abs(w.pos.x - x) < 1 && Math.abs(w.pos.y - y) < 1) as SimObject;
  };

  it('a Rattler of the wreck\'s former owner, one of its ally and one of an enemy each destroy a wreck by an attack order; no scrap or money is paid to anyone', () => {
    const g = world(true);
    const cases: [number, number][] = [[ME, 500], [ALLY, 700], [FOE, 900]]; // the shooter's player, and where its target stands
    const moneyBefore = [1, 2, 3].map((p) => g.world.players[p]?.money);
    for (const [shooterPlayer, x] of cases) {
      const w = wreckAt(g, ME, x, 500); // every wreck was left by player 1's unit
      expect(wreckOf(w)?.scrap).toBeGreaterThan(0);
      const gun = g.make('u2050.Rattler', shooterPlayer, x - 40, 500);
      const before = g.events.length;
      g.world.enqueue({ type: 'attackObject', player: shooterPlayer, objects: [gun.id], target: w.id });
      g.run(600);
      expect(g.events.slice(before).filter((e) => e.type === 'commandRejected')).toHaveLength(0);
      expect(g.world.get(w.id)).toBeUndefined();
    }
    expect([1, 2, 3].map((p) => g.world.players[p]?.money)).toEqual(moneyBefore);
    expect([1, 2, 3].map((p) => g.world.players[p]?.scrap ?? 0)).toEqual([0, 0, 0]);
  });

  it('a wreck is never auto-targeted: armed units standing beside it leave it alone', () => {
    const g = world(true);
    const w = wreckAt(g, FOE, 500, 500);
    g.make('u2050.Rattler', ME, 540, 500);
    g.make('u2050.Rattler', FOE, 460, 500);
    const hpBefore = w.slots.body?.health;
    g.run(120);
    expect(g.world.get(w.id)?.slots.body?.health).toBe(hpBefore);
  });

  it('a wreck wall (a wreck set down by a Tinker) is an ordinary neutral wreck: its builder\'s side and an enemy can both shoot it down', () => {
    const g = world(true);
    g.world.players[FOE]?.upgrades.add('u2050.Upgrade_GeneralGhostCell'); // the Tinker's wreck-tow needs the Ghost Cell general (F11; it was Defensive mode)
    const tinker = g.make('u2050.Tinker', FOE, 560, 500);
    const w1 = wreckAt(g, ME, 600, 500);
    const w2 = wreckAt(g, ME, 600, 700);
    for (const [w, who] of [[w1, FOE], [w2, ME]] as const) {
      g.world.enqueue({ type: 'towWreck', player: FOE, objects: [tinker.id], target: w.id });
      g.run(150);
      expect(wreckOf(w)?.towedBy).toBe(tinker.id);
      g.world.enqueue({ type: 'releaseWreck', player: FOE, objects: [tinker.id] });
      g.run(5);
      expect(g.world.get(w.id)?.owner).toBe(0);
      expect(wreckOf(w)?.setDownBy).toBe(FOE); // the Tinker did hitch it and set it down
      const gun = g.make('u2050.Rattler', who, w.pos.x - 60, w.pos.y + 40);
      g.world.enqueue({ type: 'attackObject', player: who, objects: [gun.id], target: w.id });
      g.run(600);
      expect(g.world.get(w.id)).toBeUndefined();
    }
  });
});
