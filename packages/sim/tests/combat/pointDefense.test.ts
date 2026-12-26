// pointDefenseLaser (docs/components/point-defense.md). The Avenger's own numbers: scan range 200, scan rate 1,100 ms = 33 ticks, primary targets small and ballistic missiles;
// the fixture laser kills a 10-hit-point missile in one 100-damage shot within its range of 100 and reloads in 200 ms = 6 ticks.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { cWorld } from '../fixtures/m6bCWorld';

const alive = (o: SimObject): boolean => o.slots.body!.health > 0 && ((o.status[0] ?? 0) & 3) === 0;

function missile(w: ReturnType<typeof cWorld>, template: string, owner: number, x: number, y: number): SimObject {
  const m = w.spawn(template, owner, x, y);
  m.layer = 'air';
  return m;
}

describe('pointDefenseLaser', () => {
  it('shoots a small missile of an enemy that is within its range, on its first scan', () => {
    const w = cWorld();
    w.spawn('fxc.Avenger', 1, 400, 400);
    const m = missile(w, 'fxc.SmallMissile', 2, 480, 400);
    const ev = w.step(5);
    expect(alive(m)).toBe(false);
    expect(ev.filter((e) => e.type === 'weaponFired' && e.weapon === 'fxc.PdAir').length).toBe(1);
  });

  it('sees a missile out of range but within the scan range, and shoots it when it flies in (at the next scan)', () => {
    const w = cWorld();
    w.spawn('fxc.Avenger', 1, 400, 400);
    const m = missile(w, 'fxc.SmallMissile', 2, 560, 400); // 160 away: scanned (200), not in laser range (100)
    w.step(5);
    expect(alive(m)).toBe(true);
    m.pos.x = 480;
    w.world.services.partition.update(m);
    w.step(40); // the next scan is 33 ticks after the first
    expect(alive(m)).toBe(false);
  });

  it('ignores a projectile whose kind is not a target type (a bomb), and a missile beyond the scan range', () => {
    const w = cWorld();
    w.spawn('fxc.Avenger', 1, 400, 400);
    const bomb = missile(w, 'fxc.FallingBomb', 2, 450, 400);
    const far = missile(w, 'fxc.SmallMissile', 2, 650, 400);
    w.step(120);
    expect(alive(bomb)).toBe(true);
    expect(alive(far)).toBe(true);
  });

  it('does not shoot a friend\'s missile', () => {
    const w = cWorld();
    w.spawn('fxc.Avenger', 1, 400, 400);
    const m = missile(w, 'fxc.SmallMissile', 3, 450, 400); // player 3 is player 1's ally
    w.step(60);
    expect(alive(m)).toBe(true);
  });

  it('fires again after its reload: two missiles in range are both shot', () => {
    const w = cWorld();
    w.spawn('fxc.Avenger', 1, 400, 400);
    const a = missile(w, 'fxc.SmallMissile', 2, 450, 400);
    const b = missile(w, 'fxc.SmallMissile', 2, 460, 410);
    const shots: number[] = [];
    for (let i = 0; i < 100 && shots.length < 2; i++) {
      const ev = w.step(1);
      for (const e of ev) if (e.type === 'weaponFired' && e.weapon === 'fxc.PdAir') shots.push(w.world.tick);
    }
    expect(shots.length).toBe(2);
    expect((shots[1] as number) - (shots[0] as number)).toBeGreaterThanOrEqual(6);
    expect(alive(a) || alive(b)).toBe(false);
  });

  it('a weapon that also hits the ground takes secondary types (infantry) when there is no primary; an air-only laser never does', () => {
    const w = cWorld();
    w.spawn('fxc.Paladin', 1, 400, 400);
    const man = w.spawn('fxc.Missileer', 2, 460, 400);
    w.step(5);
    expect(alive(man)).toBe(false);
    const w2 = cWorld();
    w2.spawn('fxc.Avenger', 1, 400, 400);
    const man2 = w2.spawn('fxc.Missileer', 2, 460, 400);
    w2.step(100);
    expect(alive(man2)).toBe(true);
  });
});
