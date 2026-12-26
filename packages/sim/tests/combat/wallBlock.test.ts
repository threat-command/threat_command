// A standing 2050 `defensiveWall` stops an instant-hit shot (combat/wallBlock.ts, docs/components/wall-block.md), on the real 2050 rules, flat map. Player 1 owns the wall and the unit behind it,
// player 2 is its enemy and shoots, player 3 is a third party. Every number is hard-coded. The wall is a Vigil wall: 60 long (its long side across the line), 8 thick, 20 high, 600 health.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { entryFraction } from '../../src/combat/wallBlock';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const WALL = 'u2050.VigilWall';

/** The Argent Tinker (unarmed, player 1) at (500, 500), a wall of player 1 between it and the shooter, and a shooter of player 2 aimed at the Tinker. */
interface Scene { g: U2050World; shooter: SimObject; target: SimObject; wall: SimObject }

function scene(opts: { shooter?: string; from?: [number, number]; wallAt?: [number, number]; wallOwner?: number; wallYaw?: number; edit?: (f: RulesFiles) => void; shooterZ?: number } = {}): Scene {
  const g = u2050World(3, opts.edit);
  const target = g.make('u2050.Tinker', 1, 500, 500);
  const [wx, wy] = opts.wallAt ?? [530, 500];
  const wall = g.world.create(WALL, opts.wallOwner ?? 1, { x: wx, y: wy, z: 0 }, opts.wallYaw ?? Math.PI / 2);
  g.world.buildComplete(wall);
  const [sx, sy] = opts.from ?? [620, 500];
  const shooter = g.make(opts.shooter ?? 'u2050.Anvil', 2, sx, sy, opts.shooterZ ?? 0);
  g.world.enqueue({ type: 'attackObject', player: 2, objects: [shooter.id], target: target.id });
  return { g, shooter, target, wall };
}

/** What the shooter's shots did to `o` since the world began: the sum of the `damaged` events naming it, from player 2's weapons. */
const lost = (g: U2050World, o: SimObject): number =>
  g.events.filter((e) => e.type === 'damaged' && (e as { victim?: number }).victim === o.id && (e as { source?: number | null }).source !== null).reduce((s, e) => s + ((e as { amount?: number }).amount ?? 0), 0);
const shots = (g: U2050World, who: SimObject): number => g.events.filter((e) => e.type === 'weaponFired' && (e as { source?: number }).source === who.id).length;

describe('(a) an Anvil shooting a Tinker behind a standing wall hits the wall', () => {
  it('the Tinker takes nothing while the wall stands, and the wall loses health', () => {
    const { g, shooter, target, wall } = scene();
    g.run(300);
    expect(shots(g, shooter)).toBeGreaterThanOrEqual(5);
    expect(lost(g, target)).toBe(0);
    expect(g.world.get(target.id)?.slots.body?.health).toBe(target.slots.body?.maxHealth);
    expect(lost(g, wall)).toBeGreaterThan(100);
    expect((g.world.get(wall.id)?.slots.body?.health ?? 0)).toBeLessThan(wall.slots.body?.maxHealth ?? 0);
  });

  it('the shots that landed on the wall detonate on its near face (x about 534), not on the Tinker (x 500)', () => {
    const { g } = scene();
    g.run(120);
    const hits = g.events.filter((e) => e.type === 'weaponDetonated' && (e as { weapon?: string }).weapon === 'u2050.Weapon_TwinCannon') as unknown as { pos: { x: number } }[];
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.pos.x).toBeCloseTo(534, 0);
  });

  it('with the wall under construction it stops nothing (the Tinker is hurt)', () => {
    const g = u2050World(3);
    const target = g.make('u2050.Tinker', 1, 500, 500);
    const wall = g.world.create(WALL, 1, { x: 530, y: 500, z: 0 }, Math.PI / 2, { underConstruction: true });
    const shooter = g.make('u2050.Anvil', 2, 620, 500);
    g.world.enqueue({ type: 'attackObject', player: 2, objects: [shooter.id], target: target.id });
    g.run(200);
    expect(lost(g, wall)).toBe(0);
    expect(lost(g, target)).toBeGreaterThan(0);
  });
});

describe('(b) once the wall is gone the Tinker is hit', () => {
  it('the wall dies at tick 120: the Tinker is untouched before, and hurt after', () => {
    const { g, shooter, target, wall } = scene();
    g.run(120);
    expect(shots(g, shooter)).toBeGreaterThanOrEqual(3);
    expect(lost(g, target)).toBe(0);
    g.world.destroy(wall.id);
    g.run(200);
    expect(lost(g, target)).toBeGreaterThan(0);
  });

  it('the wall goes by its own 450-tick life: the Tinker is untouched to tick 440 and hit by 700', () => {
    const { g, target } = scene();
    g.run(440);
    expect(lost(g, target)).toBe(0);
    g.run(260);
    expect(lost(g, target)).toBeGreaterThan(0);
  });
});

describe('(c) a shot that does not cross the wall still hits', () => {
  it('from the side: the Anvil at (500, 620) shoots the Tinker, the wall (x 526 to 534, y 470 to 530) is off the line', () => {
    const { g, target, wall } = scene({ from: [500, 620] });
    g.run(200);
    expect(lost(g, target)).toBeGreaterThan(0);
    expect(lost(g, wall)).toBe(0);
  });

  it('past the wall\'s end: a line from (620, 560) to (500, 500) passes x = 530 at y = 515, inside the wall (y 470 to 530); from (590, 610) it passes at y = 537, outside it', () => {
    const inside = scene({ from: [620, 560] });
    inside.g.run(200);
    expect(lost(inside.g, inside.target)).toBe(0);
    expect(lost(inside.g, inside.wall)).toBeGreaterThan(0);
    const outside = scene({ from: [590, 610] });
    outside.g.run(200);
    expect(lost(outside.g, outside.target)).toBeGreaterThan(0);
    expect(lost(outside.g, outside.wall)).toBe(0);
  });

  it('the shooter\'s own wall and its ally\'s side: a wall of player 2 itself (the shooter) does not stop its own shots', () => {
    const { g, target, wall } = scene({ wallOwner: 2 });
    g.run(200);
    expect(lost(g, target)).toBeGreaterThan(0);
    expect(lost(g, wall)).toBe(0);
  });

  it('a shot from a helicopter high above comes down past the wall: the line is over its 20 height where it crosses (a Mantis at z 100 over x 600)', () => {
    const { g, shooter, target, wall } = scene({ shooter: 'u2050.Mantis', from: [600, 500], shooterZ: 100 });
    g.run(90); // the Tinker dies at about tick 100; the Mantis then turns on the wall, which is not what is measured here
    expect(shots(g, shooter)).toBeGreaterThan(3);
    expect(lost(g, target)).toBeGreaterThan(50);
    expect(lost(g, wall)).toBe(0);
  });

  it('the height rule on the line itself (the wall spans x 526 to 534 and z 0 to 20): a line at 36 to 40 over it passes; one at 17 where it meets the face is stopped; one coming down onto the top face is stopped there', () => {
    const { wall } = scene();
    expect(entryFraction(wall, { x: 540, y: 500, z: 40 }, { x: 500, y: 500, z: 30 })).toBeNull();
    expect(entryFraction(wall, { x: 540, y: 500, z: 20 }, { x: 500, y: 500, z: 0 })).toBeCloseTo(0.15, 5);
    expect(entryFraction(wall, { x: 540, y: 500, z: 30 }, { x: 500, y: 500, z: 0 })).toBeCloseTo(1 / 3, 5);
    expect(entryFraction(wall, { x: 540, y: 500, z: 20 }, { x: 540, y: 500, z: 0 })).toBeNull(); // never reaches the footprint
    expect(entryFraction(wall, { x: 530, y: 500, z: 10 }, { x: 500, y: 500, z: 10 })).toBeNull(); // starts inside the wall
  });
});

describe('(d) one test per weapon delivery type of the 2050 rules (what a wall does to each, and why)', () => {
  /** A wall at (530, 500) between a shooter at `from` and a Tinker at (500, 500): where the shooter's first shot ends (the x of its first `weaponDetonated`), the wall's x face being 534 and the Tinker 500. */
  function firstImpact(shooter: string, from: [number, number]): { x: number; z: number; shots: number } {
    const s = scene({ shooter, from });
    const hit = (): { pos: { x: number; z: number } } | undefined => s.g.events.find((e) => e.type === 'weaponDetonated' && (e as { source?: number }).source === s.shooter.id) as never;
    expect(s.g.until(() => hit() !== undefined, 400), `${shooter} fires`).toBe(true);
    const h = hit() as { pos: { x: number; z: number } };
    return { x: Math.round(h.pos.x), z: Math.round(h.pos.z), shots: shots(s.g, s.shooter) };
  }

  it('instant hit (no projectile object; it covers the guns, rails and beams: all 51 projectile-less weapons share this path), the Anvil\'s TwinCannon: STOPPED, the shot ends on the wall\'s near face (the new rule)', () => {
    expect(firstImpact('u2050.Anvil', [620, 500])).toMatchObject({ x: 534 });
  });

  it('instant hit by a rail, the Sabre\'s Coilgun: STOPPED the same way', () => {
    expect(firstImpact('u2050.Sabre', [620, 500])).toMatchObject({ x: 534 });
  });

  it('instant hit that pierces, the Needle\'s rifle: the wall takes the shot (it ends on the wall at 534) and the weapon\'s own pierce runs the line on, so the Tinker behind is hurt too', () => {
    const s = scene({ shooter: 'u2050.Needle', from: [680, 500] });
    s.g.run(200);
    expect(lost(s.g, s.wall)).toBeGreaterThan(0);
    expect(lost(s.g, s.target)).toBeGreaterThan(0);
    expect(firstImpact('u2050.Needle', [680, 500])).toMatchObject({ x: 534 });
  });

  it('guided missile, the Lancer\'s SmartMissile: STOPPED by the collide pass that was already there (a flying munition that touches a structure that is not its firer\'s explodes on it), unchanged', () => {
    expect(firstImpact('u2050.Lancer', [620, 500])).toMatchObject({ x: 528, z: 6 });
  });

  it('unguided rocket, the Skitter\'s RocketSalvo: STOPPED by the same collide pass, unchanged', () => {
    expect(firstImpact('u2050.Skitter', [620, 500])).toMatchObject({ x: 530, z: 5 });
  });

  it('lobbed artillery shell, the Ember\'s Artillery: PASSES OVER the wall, unchanged (its arc is above the wall\'s 20 where it crosses) and lands on the Tinker', () => {
    expect(firstImpact('u2050.Ember', [700, 500])).toMatchObject({ x: 508, z: 11 });
  });

  it('ballistic missile, the Longbow\'s MissileArtillery: STOPPED by the collide pass, unchanged (it comes down steeply, inside the wall\'s height, and explodes on it)', () => {
    expect(firstImpact('u2050.Longbow', [800, 500])).toMatchObject({ x: 530, z: 6 });
  });
});
