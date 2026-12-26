// smartBombTargetHoming (EA SmartBombTargetHomingUpdate.cpp, the MOAB) and bunkerBuster (EA BunkerBusterBehavior.cpp). Docs: docs/components/deliver-payload.md.
import { describe, expect, it } from 'vitest';
import type { ObjectId, SimObject, Vec3 } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

describe('smartBombTargetHoming', () => {
  it('slides x and y toward the target by 1 - CourseCorrectionScalar of the way every tick while it is high above the ground, keeping its height', () => {
    const w = m6bAWorld();
    const bomb = w.world.create('fxa.Moab', 1, { x: 800, y: 800, z: 200 }, 0);
    w.world.buildComplete(bomb);
    const home = bomb.components.find((c) => c.type === 'smartBombTargetHoming') as unknown as { setTargetPosition(p: Vec3): void };
    // before it is told where to go it falls straight down
    w.step(3);
    expect(bomb.pos.x).toBe(800);
    expect(bomb.pos.y).toBe(800);
    home.setTargetPosition({ x: 1000, y: 1000, z: 0 });
    const t0 = w.world.tick;
    // x_k = 1000 - 200 x 0.9^k
    for (const k of [1, 10, 25]) {
      w.step(t0 + k - w.world.tick);
      expect(bomb.pos.x).toBeCloseTo(1000 - 200 * 0.9 ** k, 6);
      expect(bomb.pos.y).toBeCloseTo(1000 - 200 * 0.9 ** k, 6);
    }
    expect(bomb.pos.z).toBeLessThan(200); // it fell the while
  });

  it('a zero position is ignored (EA asserts and returns)', () => {
    const w = m6bAWorld();
    const bomb = w.world.create('fxa.Moab', 1, { x: 800, y: 800, z: 200 }, 0);
    w.world.buildComplete(bomb);
    (bomb.components.find((c) => c.type === 'smartBombTargetHoming') as unknown as { setTargetPosition(p: Vec3): void }).setTargetPosition({ x: 0, y: 0, z: 0 });
    w.step(10);
    expect(bomb.pos.x).toBe(800);
  });
});

describe('bunkerBuster', () => {
  /** A building with a stand-in garrison (WP-B's real one is a different package) holding two enemy Rangers, a bomb aimed at it, a second building 60 away. */
  function busting(upgrades: string[]) {
    const players = [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, upgrades, relations: [{ with: 2, relation: 'enemies' as const }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000 },
    ];
    const w = m6bAWorld({ players });
    const bunker = w.spawn('fxa.Bank', 2, 1000, 1000);
    const neighbour = w.spawn('fxa.Target', 2, 1060, 1000);
    const inside = [w.spawn('fxa.Ranger', 2, 1000, 1000), w.spawn('fxa.Ranger', 2, 1000, 1000)];
    const ids: ObjectId[] = inside.map((r) => r.id);
    bunker.slots.garrison = {
      passengers: () => ids,
      remove: () => {},
      count: () => ids.length,
      apparentOwner: () => 2,
    } as unknown as NonNullable<SimObject['slots']['garrison']>;
    const bomb = w.world.create('fxa.BusterBomb', 1, { x: 1000, y: 1000, z: 40 }, 0);
    w.world.buildComplete(bomb);
    bomb.slots.projectile = { launcher: null, weapon: 'x', aimPoint: { x: 1000, y: 1000, z: 0 }, launch() {} } as unknown as NonNullable<SimObject['slots']['projectile']>;
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [bomb.id] });
    w.step(2);
    return { w, bunker, neighbour, inside };
  }
  it('with the upgrade: the occupants of the building it was aimed at die and the shockwave (50, radius 80) hurts the building and its neighbour', () => {
    const { w, bunker, neighbour, inside } = busting(['fxa.UpgradeBuster']);
    for (const r of inside) expect(w.world.get(r.id)?.slots.body?.health ?? 0).toBe(0);
    expect(w.world.get(bunker.id)!.slots.body!.health).toBe(700 - 50);
    expect(w.world.get(neighbour.id)!.slots.body!.health).toBe(100000 - 50); // its armour takes explosion at 100 %; it is inside the radius (60 from the centre less its own 35)
  });
  it('without the upgrade it is an ordinary bomb that does nothing of the kind', () => {
    const { w, bunker, neighbour, inside } = busting([]);
    for (const r of inside) expect(w.world.get(r.id)!.slots.body!.health).toBe(100);
    expect(w.world.get(bunker.id)!.slots.body!.health).toBe(700);
    expect(w.world.get(neighbour.id)!.slots.body!.health).toBe(100000);
  });
});
