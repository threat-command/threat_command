// The Hardlight capstone Stand Fast (docs/components/stand-fast.md) on the real 2050 content: for 30 seconds every hard-light wall and dome of the caster has twice its health. The scenario
// `generals/stand-fast` pins the same behaviour on the rules with a checkpoint through it; these tests pin the edges, the owners and the refusals one tick at a time. Hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { DamageInfo, PlayerSetup, SimEvent } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_StandFast';
const SCIENCE = 'u2050.Science_StandFast';
const CASTER = 1;
const ENEMY = 2;
const ALLY = 3;

const setups: PlayerSetup[] = [
  { index: CASTER, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: ENEMY, relation: 'enemies' }, { with: ALLY, relation: 'allies' }] },
  { index: ENEMY, faction: 'u2050.FactionArgent', color: 2, money: 100000 },
  { index: ALLY, faction: 'u2050.FactionArgent', color: 3, money: 100000, relations: [{ with: ENEMY, relation: 'enemies' }] },
];

/** A hit with no weapon (the wall's body takes it whole; no dome asks) of `amount` health points. */
const hit = (amount: number): DamageInfo => ({ source: null, sourcePlayer: ENEMY, damageType: 'unresistable', deathType: 'normal', amount, weapon: null });
/** An enemy weapon hit on a unit: the dome soaks it. */
const shot = (amount: number): DamageInfo => ({ source: null, sourcePlayer: ENEMY, damageType: 'armorPiercing', deathType: 'normal', amount, weapon: 'u2050.Weapon_Test' });

interface Scene { g: U2050World; hub: number; allyHub: number }

function scene(): Scene {
  const g = u2050World(5, undefined, 300, undefined, setups);
  const hub = g.make('u2050.CommandHub', CASTER, 100, 100);
  const allyHub = g.make('u2050.CommandHub', ALLY, 100, 250);
  g.make('u2050.CommandHub', ENEMY, 250, 250);
  g.world.services.economy.addScience(CASTER, SCIENCE);
  g.run(2);
  return { g, hub: hub.id, allyHub: allyHub.id };
}

const body = (g: U2050World, id: number): { health: number; maxHealth: number } => {
  const b = g.world.get(id)!.slots.body!;
  return { health: b.health, maxHealth: b.maxHealth };
};
const press = (g: U2050World, hub: number, player = CASTER): SimEvent[] => {
  g.world.enqueue({ type: 'specialPower', player, objects: [hub], power: POWER } as never);
  return g.run(1);
};
const rejected = (events: readonly SimEvent[]): string[] => events.filter((e) => e.type === 'commandRejected').map((e) => (e as unknown as { reason: string }).reason);
/** Steps until the world's tick is `tick`. */
const runTo = (g: U2050World, tick: number): void => {
  g.run(tick - g.world.tick);
};

describe('a wall: twice the health from the press, back at the end', () => {
  it('doubles the maximum and the current health at the press, so a hit that destroys a normal wall leaves it standing', () => {
    const { g, hub } = scene();
    const wall = g.make('u2050.HardlineWall', CASTER, 150, 100);
    expect(body(g, wall.id)).toEqual({ health: 600, maxHealth: 600 });
    press(g, hub);
    expect(body(g, wall.id)).toEqual({ health: 1200, maxHealth: 1200 });
    g.world.damage(wall.id, hit(900)); // 600 would have destroyed it
    expect(g.world.get(wall.id)).toBeDefined();
    expect(body(g, wall.id)).toEqual({ health: 300, maxHealth: 1200 });
  });

  it('a Projector wall (the Vigil\'s) doubles the same way', () => {
    const { g, hub } = scene();
    const wall = g.make('u2050.VigilWall', CASTER, 150, 100);
    expect(body(g, wall.id).maxHealth).toBe(600);
    press(g, hub);
    expect(body(g, wall.id)).toEqual({ health: 1200, maxHealth: 1200 });
  });

  it('a wall made during the effect has it from the tick it is made, and gives it back with the rest on the tick the effect ends', () => {
    const { g, hub } = scene();
    press(g, hub);
    const until = g.world.players[CASTER]!.standFastUntil!;
    expect(until).toBe(g.world.tick + 900); // 900 ticks (30 s) from the tick of the press
    runTo(g, until - 400);
    const late = g.make('u2050.HardlineWall', CASTER, 150, 100); // stands 600 ticks: past the end of the effect
    expect(body(g, late.id)).toEqual({ health: 1200, maxHealth: 1200 });
    g.world.damage(late.id, hit(300)); // 900 of 1200
    runTo(g, until - 1);
    expect(body(g, late.id)).toEqual({ health: 900, maxHealth: 1200 }); // one tick before the end: still doubled
    g.run(1);
    expect(g.world.tick).toBe(until);
    expect(body(g, late.id)).toEqual({ health: 450, maxHealth: 600 }); // three quarters of the doubled health is three quarters of the normal
    expect(g.world.players[CASTER]!.standFastUntil).toBeUndefined();
  });

  it('a wall at full doubled health ends at full normal health, and one at half ends at half', () => {
    const { g, hub } = scene();
    press(g, hub);
    const until = g.world.players[CASTER]!.standFastUntil!;
    runTo(g, until - 450); // walls stand 600 ticks: these are still up when the effect ends
    const full = g.make('u2050.HardlineWall', CASTER, 200, 100);
    const half = g.make('u2050.HardlineWall', CASTER, 200, 160);
    g.world.damage(half.id, hit(600));
    expect(body(g, half.id)).toEqual({ health: 600, maxHealth: 1200 });
    runTo(g, until);
    expect(body(g, full.id)).toEqual({ health: 600, maxHealth: 600 });
    expect(body(g, half.id)).toEqual({ health: 300, maxHealth: 600 });
  });

  it('an enemy\'s and an ally\'s walls are not touched', () => {
    const { g, hub } = scene();
    const enemy = g.make('u2050.HardlineWall', ENEMY, 150, 100);
    const ally = g.make('u2050.HardlineWall', ALLY, 150, 160);
    const own = g.make('u2050.HardlineWall', CASTER, 150, 220);
    press(g, hub);
    expect(body(g, own.id).maxHealth).toBe(1200);
    expect(body(g, enemy.id)).toEqual({ health: 600, maxHealth: 600 });
    expect(body(g, ally.id)).toEqual({ health: 600, maxHealth: 600 });
    const made = g.make('u2050.HardlineWall', ENEMY, 200, 100);
    expect(body(g, made.id).maxHealth).toBe(600); // and neither is one they make meanwhile
  });

  it('a wall that changes hands takes the new owner\'s state: doubled when it joins the caster, normal when it leaves', () => {
    const { g, hub } = scene();
    const joins = g.make('u2050.HardlineWall', ENEMY, 150, 100);
    const leaves = g.make('u2050.HardlineWall', CASTER, 150, 160);
    press(g, hub);
    expect(body(g, leaves.id).maxHealth).toBe(1200);
    g.world.changeOwner(joins, CASTER, 'script');
    g.world.changeOwner(leaves, ENEMY, 'script');
    expect(body(g, joins.id)).toEqual({ health: 1200, maxHealth: 1200 });
    expect(body(g, leaves.id)).toEqual({ health: 600, maxHealth: 600 });
  });

  it('a Hardline made during the effect (the real power) is doubled', () => {
    const { g, hub } = scene();
    g.world.services.economy.addScience(CASTER, 'u2050.Science_Hardline');
    press(g, hub);
    g.world.enqueue({ type: 'specialPower', player: CASTER, objects: [hub], power: 'u2050.Power_Hardline', pos: { x: 150, y: 20 }, to: { x: 150, y: 200 } } as never);
    g.run(30);
    const walls = g.world.objects().filter((o) => o.template.id === 'u2050.HardlineWall' && o.owner === CASTER);
    expect(walls.length).toBeGreaterThanOrEqual(3);
    for (const w of walls) expect(body(g, w.id)).toEqual({ health: 1200, maxHealth: 1200 });
  });
});

describe('a dome: twice the capacity and the charge, the Canopy itself unchanged', () => {
  const canopyScene = () => {
    const s = scene();
    const canopy = s.g.make('u2050.Canopy', CASTER, 100, 150);
    const anvil = s.g.make('u2050.Anvil', CASTER, 160, 150);
    s.g.run(2);
    return { ...s, canopy: canopy.id, anvil: anvil.id };
  };
  const domeOf = (g: U2050World, id: number) => g.world.vision.domes?.().find((d) => d.id === id);
  const pool = (g: U2050World, id: number): number => (domeOf(g, id)?.charge ?? 0) * (domeOf(g, id)?.capacity ?? 600);

  it('a full dome reads 1200 with its share unchanged, a hit that breaks a normal dome leaves it standing, and the Canopy keeps its own health', () => {
    const { g, hub, canopy, anvil } = canopyScene();
    const own = body(g, canopy);
    expect(domeOf(g, canopy)).toMatchObject({ charge: 1 });
    expect(domeOf(g, canopy)!.capacity).toBeUndefined(); // normal: no maximum named
    press(g, hub);
    expect(domeOf(g, canopy)).toMatchObject({ charge: 1, capacity: 1200 });
    expect(body(g, canopy)).toEqual(own);
    const before = g.events.length;
    g.world.damage(anvil, shot(900)); // a normal dome (600) breaks on this
    const told = g.run(1).filter((e) => e.type === 'domeSoaked' || e.type === 'domeBroken');
    expect(told.map((e) => e.type)).toEqual(['domeSoaked']); // soaked, not broken
    expect(before).toBeLessThan(g.events.length);
    const left = pool(g, canopy);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(1200);
    expect(domeOf(g, canopy)!.charge).toBeCloseTo(left / 1200, 9);
    expect(body(g, anvil).health).toBe(1010); // the Anvil under it took nothing
  });

  it('a dome that breaks is told so: past the doubled charge the break and the restore come as for a normal dome', () => {
    const { g, hub, canopy, anvil } = canopyScene();
    press(g, hub);
    g.world.damage(anvil, shot(5000));
    const told = g.run(1).filter((e) => e.type === 'domeSoaked' || e.type === 'domeBroken');
    expect(told.map((e) => e.type)).toEqual(['domeSoaked', 'domeBroken']);
    expect((told[0] as Extract<SimEvent, { type: 'domeSoaked' }>).amount).toBe(1200); // the whole doubled pool, not 600
    expect(domeOf(g, canopy)).toMatchObject({ charge: 0, capacity: 1200 });
  });

  it('at the end the maximum returns and the charge is cut by the same ratio: full ends full, a damaged dome ends at the same share', () => {
    const { g, hub, canopy, anvil } = canopyScene();
    press(g, hub);
    const until = g.world.players[CASTER]!.standFastUntil!;
    runTo(g, until - 10);
    g.world.damage(anvil, shot(500)); // inside the 5 s delay at the end: no refill to blur the numbers
    g.run(1);
    const share = domeOf(g, canopy)!.charge;
    const doubled = pool(g, canopy);
    expect(share).toBeLessThan(1);
    runTo(g, until - 1);
    expect(domeOf(g, canopy)!.capacity).toBe(1200);
    g.run(1);
    expect(g.world.tick).toBe(until);
    const back = domeOf(g, canopy)!;
    expect(back.capacity).toBeUndefined();
    expect(back.charge).toBeCloseTo(share, 12);
    expect(pool(g, canopy)).toBeCloseTo(doubled / 2, 9);
  });

  it('a full dome ends full and stays full', () => {
    const { g, hub, canopy } = canopyScene();
    press(g, hub);
    runTo(g, g.world.players[CASTER]!.standFastUntil!);
    expect(domeOf(g, canopy)).toMatchObject({ charge: 1 });
    expect(domeOf(g, canopy)!.capacity).toBeUndefined();
    g.run(300);
    expect(pool(g, canopy)).toBe(600);
  });

  it('an enemy\'s and an ally\'s domes are not touched', () => {
    const { g, hub } = canopyScene();
    const enemy = g.make('u2050.Canopy', ENEMY, 220, 100);
    const ally = g.make('u2050.Canopy', ALLY, 220, 200);
    press(g, hub);
    g.run(1);
    expect(domeOf(g, enemy.id)!.capacity).toBeUndefined();
    expect(domeOf(g, ally.id)!.capacity).toBeUndefined();
  });

  it('a dome made during the effect has it', () => {
    const { g, hub } = canopyScene();
    press(g, hub);
    const late = g.make('u2050.Canopy', CASTER, 200, 40);
    g.run(1);
    expect(domeOf(g, late.id)).toMatchObject({ charge: 1, capacity: 1200 });
  });
});

describe('the press', () => {
  it('is refused without the science and while it recharges, and spends nothing when refused', () => {
    const { g, hub, allyHub } = scene();
    expect(rejected(press(g, allyHub, ALLY))).toEqual(['noScience']);
    expect(g.world.players[ALLY]!.standFastUntil).toBeUndefined();
    expect(rejected(press(g, hub))).toEqual([]);
    const until = g.world.players[CASTER]!.standFastUntil;
    g.run(40);
    expect(rejected(press(g, hub))).toEqual(['notReady']);
    expect(g.world.players[CASTER]!.standFastUntil).toBe(until);
  });
});
