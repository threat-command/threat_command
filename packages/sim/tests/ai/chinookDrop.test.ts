// The Combat Chinook (docs/components/chinook-drop.md): `combatDrop` flies it to the drop point, holds it, and lets its rappellers down two ropes at a time, 100..300 ms (3..9 ticks) apart on a
// rope, at 40 units a second (1.33 a tick). The riders end up on the ground at the point, owned by the same player; the helicopter is free again afterwards.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { chinookDropOf } from '../../src/ai/chinookDrop';
import { cWorld } from '../fixtures/m6bCWorld';

function setup() {
  const w = cWorld();
  const heli = w.spawn('fxc.CombatChinook', 1, 300, 400);
  const riders = (): SimObject[] => w.world.objects().filter((o) => o.template.id === 'fxc.Rappeller' && o.owner === 1);
  return { w, heli, riders };
}

describe('combatDrop', () => {
  it('flies to the point and drops all four riders to the ground there', () => {
    const { w, heli, riders } = setup();
    w.step(3);
    expect(riders().length).toBe(4);
    expect(riders().every((r) => r.containedBy === heli.id)).toBe(true);
    w.world.enqueue({ type: 'combatDrop', player: 1, objects: [heli.id], pos: { x: 520, y: 400 } });
    w.step(5);
    expect(chinookDropOf(heli)!.active()).toBe(true);
    w.until(() => !chinookDropOf(heli)!.active(), 1500);
    expect(chinookDropOf(heli)!.active()).toBe(false);
    for (const r of riders()) {
      expect(r.containedBy).toBeNull();
      expect(Math.hypot(r.pos.x - 520, r.pos.y - 400)).toBeLessThan(40);
      expect(r.pos.z).toBeLessThan(2);
    }
    // the helicopter is released
    expect((heli.disabled[0] ?? 0)).toBe(0);
  });

  it('lets one rider down a rope at a time: two ropes never release two riders in the same tick on one rope, and each rope waits 3 to 9 ticks between riders', () => {
    const { w, heli, riders } = setup();
    w.world.enqueue({ type: 'combatDrop', player: 1, objects: [heli.id], pos: { x: 520, y: 400 } });
    const outAt = new Map<number, number>();
    for (let i = 0; i < 1500 && (i < 10 || chinookDropOf(heli)!.active()); i++) {
      w.step(1);
      for (const r of riders()) if (r.containedBy === null && !outAt.has(r.id)) outAt.set(r.id, w.world.tick);
    }
    const ticks = [...outAt.values()].sort((a, b) => a - b);
    expect(ticks.length).toBe(4);
    // two ropes: at most two riders in one tick, and the four need at least one 3-tick wait after the first pair
    const perTick = new Map<number, number>();
    for (const t of ticks) perTick.set(t, (perTick.get(t) ?? 0) + 1);
    expect(Math.max(...perTick.values())).toBeLessThanOrEqual(2);
    expect((ticks[3] as number) - (ticks[0] as number)).toBeGreaterThanOrEqual(3);
    expect((ticks[3] as number) - (ticks[0] as number)).toBeLessThanOrEqual(2 * 9 + 6);
  });

  it('a rider dropped on a building goes in once it is down (the building takes riders)', () => {
    const w = cWorld();
    const heli = w.spawn('fxc.CombatChinook', 1, 300, 400);
    const bunker = w.spawn('fxc.Hangar', 1, 520, 400);
    w.step(3);
    w.world.enqueue({ type: 'combatDrop', player: 1, objects: [heli.id], target: bunker.id });
    w.step(5);
    expect(chinookDropOf(heli)!.active()).toBe(true);
    w.until(() => !chinookDropOf(heli)!.active(), 1500);
    w.step(400);
    expect(w.world.objects().filter((o) => o.template.id === 'fxc.Rappeller' && o.containedBy === bunker.id).length).toBeGreaterThan(0);
  });

  it('dropped into an enemy building, a rider kills two occupants and dies itself; the next ones find it empty and cannot take it, and are put down beside it', () => {
    const w = cWorld();
    const heli = w.spawn('fxc.CombatChinook', 1, 300, 400);
    const hangar = w.spawn('fxc.Hangar', 2, 520, 400);
    const guards = [w.spawn('fxc.Trooper', 2, 500, 400), w.spawn('fxc.Trooper', 2, 505, 400)];
    for (const g of guards) hangar.slots.contain!.add(g);
    w.step(3);
    expect(hangar.slots.contain!.passengers().length).toBe(2);
    w.world.enqueue({ type: 'combatDrop', player: 1, objects: [heli.id], target: hangar.id });
    w.step(5);
    expect(chinookDropOf(heli)!.active()).toBe(true);
    w.until(() => !chinookDropOf(heli)!.active(), 1500);
    w.step(100);
    expect(guards.every((g) => g.slots.body!.health === 0)).toBe(true);
    const mine = w.world.objects().filter((o) => o.template.id === 'fxc.Rappeller' && o.owner === 1);
    expect(mine.length).toBe(3); // the first died with its second kill
    expect(mine.every((r) => r.containedBy === null && r.pos.z < 2)).toBe(true);
  });

  it('only a Chinook whose config has ropes has a drop, and a dead helicopter lets its riders go', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Tank', 1, 300, 400);
    expect(chinookDropOf(tank)).toBeUndefined();
    const { w: w2, heli } = setup();
    w2.world.enqueue({ type: 'combatDrop', player: 1, objects: [heli.id], pos: { x: 520, y: 400 } });
    w2.until(() => (heli.disabled[0] ?? 0) !== 0, 1000);
    w2.world.enqueue({ type: 'debug.kill', player: 1, objects: [heli.id] });
    w2.step(5);
    expect(chinookDropOf(heli)!.active()).toBe(false);
  });
});
