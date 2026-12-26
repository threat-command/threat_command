// `body.hive` (docs/components/hive-body.md): the Fire Base's soldiers take the sniper shots meant for the building.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { garrisonOf } from '../../src/contain/garrison';
import { makeDamageInfo } from '../../src/combat/damage';
import { m6bWorld } from '../fixtures/m6bWorld';
import type { M6bWorld } from '../fixtures/m6bWorld';

const health = (o: SimObject): number => o.slots.body?.health ?? 0;
const shot = (w: M6bWorld, shooter: SimObject, victim: SimObject, type: string, amount = 10): void => {
  victim.slots.body!.attemptDamage(makeDamageInfo({ source: shooter.id, sourcePlayer: shooter.owner, damageType: type, amount }));
  void w;
};

function fireBase(w: M6bWorld, type = 'fx.B.FireBase'): { base: SimObject; riders: SimObject[] } {
  const base = w.spawn(type, 1, 500, 500);
  const riders = [0, 1].map((i) => w.spawn('fx.Ranger', 1, 460, 470 + 60 * i));
  w.world.enqueue({ type: 'enter', player: 1, objects: riders.map((r) => r.id), target: base.id });
  for (let i = 0; i < 400 && garrisonOf(base)!.count() < 2; i++) w.step(1);
  return { base, riders };
}

describe('body.hive', () => {
  it('H1 sniper damage goes to the occupant nearest the shooter, not the building; other types hit the building', () => {
    const w = m6bWorld();
    const { base, riders } = fireBase(w);
    expect(garrisonOf(base)!.count()).toBe(2);
    const sniper = w.spawn('fx.B.Enemy', 2, 700, 500); // east: the occupant nearer is the one with the smaller distance to it
    const [a, b] = riders as [SimObject, SimObject];
    const farther = a.pos.x < b.pos.x ? a : b;
    const nearer = farther === a ? b : a;
    // station points: the n-th occupant stands at (20, 10), (-20, 10) from the middle: the first is east of the second
    const east = garrisonOf(base)!.passengers()[0] as number;
    const eastOne = east === a.id ? a : b;
    const before = [health(a), health(b), health(base)];
    shot(w, sniper, base, 'sniper', 10);
    expect(health(base)).toBe(before[2]);
    expect(health(eastOne)).toBeLessThan(eastOne === a ? (before[0] as number) : (before[1] as number));
    expect(health(eastOne === a ? b : a)).toBe(eastOne === a ? before[1] : before[0]);
    shot(w, sniper, base, 'smallArms', 10);
    expect(health(base)).toBe((before[2] as number) - 10);
    void nearer;
  });

  it('H2 with no occupant left the building takes the sniper shot, unless the type is swallowed', () => {
    const w = m6bWorld();
    const plain = fireBase(w);
    const eater = fireBase(w, 'fx.B.FireBaseSwallow');
    const sniper = w.spawn('fx.B.Enemy', 2, 700, 500);
    for (const base of [plain.base, eater.base]) garrisonOf(base)!.evacuate();
    w.step(60);
    expect(garrisonOf(plain.base)!.count()).toBe(0);
    shot(w, sniper, plain.base, 'sniper', 10);
    shot(w, sniper, eater.base, 'sniper', 10);
    expect(health(plain.base)).toBe(990);
    expect(health(eater.base)).toBe(1000);
  });
});
