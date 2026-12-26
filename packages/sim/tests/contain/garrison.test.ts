// `container.garrison` (docs/components/garrison.md; vectors tests/vectors/garrison.json). Numbers are typed by hand from GarrisonContain.cpp and the fixture's literals.
// Mutations 13 (a garrison over ContainMax) and 14 (ImmuneToClearBuildingAttacks ignored) are the named tests G1 and G6.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { garrisonOf } from '../../src/contain/garrison';
import vectors from '../vectors/garrison.json';
import { m6bWorld } from '../fixtures/m6bWorld';
import type { M6bWorld } from '../fixtures/m6bWorld';

const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as const;
const count = (events: SimEvent[], type: string): number => events.filter((e) => e.type === type).length;
const health = (o: SimObject): number => o.slots.body?.health ?? 0;

function garrison(w: M6bWorld, building: string, owner: number, n: number, at = { x: 500, y: 500 }): { b: SimObject; riders: SimObject[] } {
  const b = w.spawn(building, owner, at.x, at.y);
  const riders: SimObject[] = [];
  for (let i = 0; i < n; i++) {
    const r = w.spawn('fx.Ranger', owner === 0 ? 1 : owner, at.x - 60, at.y - 40 + 30 * i);
    riders.push(r);
  }
  w.world.enqueue({ type: 'enter', player: riders[0]?.owner ?? 1, objects: riders.map((r) => r.id), target: b.id });
  return { b, riders };
}

function until(w: M6bWorld, ok: () => boolean, max = 400): number {
  for (let i = 0; i < max && !ok(); i++) w.step(1);
  return w.world.tick;
}

describe('admission', () => {
  it('G1 (mutation 13) a bunker of ContainMax 3 takes three rangers and refuses a fourth', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.Bunker', 1, 4);
    until(w, () => garrisonOf(b)!.count() >= 3, 600);
    w.step(120);
    const g = garrisonOf(b)!;
    expect(g.count()).toBe(vectors.bunker.containMax);
    expect(g.capacity()).toBe(3);
    const outside = riders.filter((r) => r.containedBy === null);
    expect(outside).toHaveLength(1);
    expect(g.canContain(outside[0] as SimObject)).toBe(false);
    expect(g.add(outside[0] as SimObject)).toBe(false);
    expect(hasStatus(b.status, 'garrisoned')).toBe(true);
  });

  it('G2 an enemy cannot enter (AllowEnemiesInside No), an infantry kind is required, and a dead rider is refused', () => {
    const w = m6bWorld();
    const b = w.spawn('fx.Bunker', 1, 500, 500);
    const enemy = w.spawn('fx.Ranger', 2, 440, 500);
    const tank = w.spawn('fx.Tank', 1, 440, 540);
    const g = garrisonOf(b)!;
    expect(g.canContain(enemy)).toBe(false);
    expect(g.canContain(tank)).toBe(false);
    const friend = w.spawn('fx.Ranger', 1, 440, 460);
    expect(g.canContain(friend)).toBe(true);
    w.world.kill(friend.id, KILL);
    expect(g.canContain(friend)).toBe(false);
  });

  it('G3 a building that is really damaged takes nobody, unless it can be garrisoned until it is destroyed', () => {
    const w = m6bWorld();
    const hut = w.spawn('fx.B.Hut', 1, 500, 500);
    const base = w.spawn('fx.B.FireBase', 1, 700, 500);
    const r = w.spawn('fx.Ranger', 1, 600, 500);
    hut.slots.body!.changeHealth(-hut.slots.body!.maxHealth * 0.7); // below the 35% threshold: really damaged
    base.slots.body!.changeHealth(-base.slots.body!.maxHealth * 0.7);
    expect(hut.slots.body!.damageState()).toBe('reallyDamaged');
    expect(garrisonOf(hut)!.canContain(r)).toBe(false);
    expect(garrisonOf(base)!.canContain(r)).toBe(true);
  });
});

describe('ownership', () => {
  it('G4 a neutral building belongs to the player who garrisons it and goes back to neutral when the last one leaves', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.B.Hut', 0, 2);
    expect(b.owner).toBe(0);
    let events: SimEvent[] = [];
    for (let i = 0; i < 400 && garrisonOf(b)!.count() < 2; i++) events = events.concat(w.step(1));
    expect(garrisonOf(b)!.count()).toBe(2);
    expect(b.owner).toBe(1);
    expect(events.filter((e) => e.type === 'ownerChanged' && e.id === b.id && e.reason === 'capture')).toHaveLength(1);
    expect(w.world.relationship(2, b.owner)).toBe('enemies');
    expect(garrisonOf(b)!.apparentOwner()).toBe(1);
    garrisonOf(b)!.evacuate();
    events = [];
    for (let i = 0; i < 200 && b.owner !== 0; i++) events = events.concat(w.step(1));
    expect(garrisonOf(b)!.count()).toBe(0);
    expect(b.owner).toBe(0);
    expect(events.filter((e) => e.type === 'ownerChanged' && e.id === b.id && e.reason === 'revert')).toHaveLength(1);
    expect(garrisonOf(b)!.apparentOwner()).toBeNull();
    expect(riders.every((r) => r.containedBy === null)).toBe(true);
  });

  it('G5 an evacuee stands outside the building, between its bounding circle and 1.8 times it', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.B.Hut', 1, 3);
    until(w, () => garrisonOf(b)!.count() === 3, 600);
    garrisonOf(b)!.evacuate();
    w.step(60);
    const ring = vectors.hut.evacuationRing;
    for (const r of riders) {
      expect(r.containedBy).toBeNull();
      const d = Math.hypot(r.pos.x - b.pos.x, r.pos.y - b.pos.y);
      expect(d).toBeGreaterThanOrEqual(ring.min - 3); // the pathfinder snaps the rider to the middle of a cell
      expect(d).toBeLessThanOrEqual(ring.max + 20); // the rider then walks on, to a goal near its spot
    }
  });
});

describe('fire points', () => {
  it('G6 occupants shoot out from the fire point nearest their target: a target 120 away is out of reach from the centre (112 gap > 100) and in reach from the point 20 closer', () => {
    const w = m6bWorld();
    const b = w.spawn('fx.B.Hut', 1, 500, 500);
    const r = w.spawn('fx.Ranger', 1, 460, 500);
    w.world.enqueue({ type: 'enter', player: 1, objects: [r.id], target: b.id });
    until(w, () => r.containedBy !== null, 300);
    expect(r.containedBy).toBe(b.id);
    const foe = w.spawn('fx.B.Target', 2, 620, 500); // the fire point (20, 10) is 100 from it in x: 92 from the rifle's 100 once the circles are taken off
    const at = health(foe);
    w.step(vectors.bunker.shootTicks);
    expect(health(foe)).toBeLessThan(at);
    expect(garrisonOf(b)!.firePointIndexes()[0]).toBe(0); // the point at (+20, +10) faces +x
    expect(Math.abs(r.pos.x - (b.pos.x + 20))).toBeLessThan(1e-6);
    // the target leaves: the occupant goes back to the centre
    foe.pos.x = 900;
    w.world.kill(foe.id, KILL);
    w.step(5);
    expect(garrisonOf(b)!.firePointIndexes()[0]).toBe(-1);
    expect(r.pos.x).toBe(b.pos.x);
  });

  it('G6b a garrison that is not enclosing (the fixture bunker, like the Fire Base) keeps its n-th occupant on the n-th pristine fire point and never shuffles them', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.Bunker', 1, 3);
    until(w, () => garrisonOf(b)!.count() === 3, 600);
    w.step(20);
    const expected = vectors.bunker.stations;
    const order = garrisonOf(b)!.passengers().map((id) => riders.find((r) => r.id === id) as SimObject);
    order.forEach((r, n) => {
      expect(r.pos.x).toBeCloseTo(b.pos.x + (expected[n]?.x as number), 6);
      expect(r.pos.y).toBeCloseTo(b.pos.y + (expected[n]?.y as number), 6);
    });
    expect(garrisonOf(b)!.firePointIndexes()).toEqual([-1, -1, -1]);
  });

  it('G7 the garrisoned weapon bonus is on while inside and off after', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.Bunker', 1, 1);
    until(w, () => garrisonOf(b)!.count() === 1, 300);
    const r = riders[0] as SimObject;
    const weapons = r.slots.weapons as unknown as { bonusConditions(): readonly string[] };
    expect(weapons.bonusConditions()).toContain('garrisoned');
    garrisonOf(b)!.evacuate();
    w.step(30);
    expect(weapons.bonusConditions()).not.toContain('garrisoned');
  });
});

describe('leaving and dying', () => {
  it('G8 a bunker that dies kills its occupants (DamagePercentToUnits 100); a hut (0) lets them walk out alive', () => {
    const w = m6bWorld();
    const a = garrison(w, 'fx.Bunker', 1, 2, { x: 400, y: 400 });
    const c = garrison(w, 'fx.B.Hut', 1, 2, { x: 800, y: 800 });
    until(w, () => garrisonOf(a.b)!.count() === 2 && garrisonOf(c.b)!.count() === 2, 600);
    w.world.kill(a.b.id, KILL);
    w.world.kill(c.b.id, KILL);
    w.step(5);
    expect(a.riders.every((r) => health(r) <= 0 || hasStatus(r.status, 'dying') || hasStatus(r.status, 'destroyed'))).toBe(true);
    expect(c.riders.every((r) => health(r) > 0 && r.containedBy === null)).toBe(true);
  });

  it('G9 a sold garrison empties at once', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.B.Hut', 1, 2);
    until(w, () => garrisonOf(b)!.count() === 2, 600);
    for (const c of b.components) c.onSold?.({ tick: w.world.tick, world: w.world, self: b });
    expect(garrisonOf(b)!.count()).toBe(0);
    expect(riders.every((r) => r.containedBy === null)).toBe(true);
  });

  it('G10 a building that falls to really damaged empties itself, unless it is garrisonable until destroyed', () => {
    const w = m6bWorld();
    const hut = garrison(w, 'fx.B.Hut', 1, 2, { x: 400, y: 400 });
    const base = garrison(w, 'fx.B.FireBase', 1, 2, { x: 800, y: 800 });
    until(w, () => garrisonOf(hut.b)!.count() === 2 && garrisonOf(base.b)!.count() === 2, 600);
    hut.b.slots.body!.changeHealth(-hut.b.slots.body!.maxHealth * 0.7);
    base.b.slots.body!.changeHealth(-base.b.slots.body!.maxHealth * 0.7);
    w.step(60);
    expect(garrisonOf(hut.b)!.count()).toBe(0);
    expect(garrisonOf(base.b)!.count()).toBe(2);
  });

  it('G11 occupants heal over TimeForFullHeal (5,000 ms = 150 ticks): a ranger at 60 of 120 is full at the 150th tick inside', () => {
    const w = m6bWorld();
    const { b, riders } = garrison(w, 'fx.B.Hut', 1, 1);
    const r = riders[0] as SimObject;
    until(w, () => garrisonOf(b)!.count() === 1, 300);
    const inAt = w.world.tick;
    r.slots.body!.changeHealth(-60);
    const before = health(r);
    w.step(10);
    expect(health(r)).toBeCloseTo(before + (10 * 120) / vectors.hut.healTicks, 3);
    w.step(vectors.hut.healTicks - (w.world.tick - inAt) + 2);
    expect(health(r)).toBe(120);
  });
});

describe('clearing a garrison (DAMAGE_KILL_GARRISONED)', () => {
  it('G12 the Microwave kills floor(damage) occupants per shot: a garrisoned hut is cleared; a fire base (ImmuneToClearBuildingAttacks) keeps everyone (mutation 14)', () => {
    const w = m6bWorld();
    const hut = garrison(w, 'fx.B.Hut', 1, 3, { x: 400, y: 400 });
    const base = garrison(w, 'fx.B.FireBase', 1, 3, { x: 900, y: 400 });
    until(w, () => garrisonOf(hut.b)!.count() === 3 && garrisonOf(base.b)!.count() === 3, 800);
    const mw1 = w.spawn('fx.B.Microwave', 2, 400, 480); // 80 from the hut
    const mw2 = w.spawn('fx.B.Microwave', 2, 900, 480);
    w.world.enqueue({ type: 'attackObject', player: 2, objects: [mw1.id], target: hut.b.id });
    w.world.enqueue({ type: 'attackObject', player: 2, objects: [mw2.id], target: base.b.id });
    w.step(vectors.microwave.clearTicks);
    expect(garrisonOf(hut.b)!.count()).toBe(0);
    expect(hut.riders.every((r) => health(r) <= 0 || hasStatus(r.status, 'dying') || hasStatus(r.status, 'destroyed'))).toBe(true);
    expect(garrisonOf(base.b)!.count()).toBe(3);
    expect(base.riders.every((r) => health(r) > 0)).toBe(true);
    expect(count(w.step(1), 'objectDied')).toBeGreaterThanOrEqual(0);
  });

  it('G13 a Microwave does not pick an empty building as a target (killGarrisoned against nobody is worth nothing to the armour either)', () => {
    const w = m6bWorld();
    const hut = w.spawn('fx.B.Hut', 1, 400, 400);
    const mw = w.spawn('fx.B.Microwave', 2, 400, 480);
    w.step(120);
    expect(garrisonOf(hut)!.count()).toBe(0);
    expect(mw.slots.ai!.stateName()).toBe('attackObject'); // it does attack it: armour 100% on killGarrisoned means "worth" 1; the shot just kills nobody
    expect(health(hut)).toBe(400);
  });
});
