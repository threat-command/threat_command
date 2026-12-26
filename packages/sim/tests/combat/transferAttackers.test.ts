// `combat.transferAttackers` (GLA milestone phase 0, decision G-D2; EA `AIUpdateInterface::transferAttack`, called for every object by `RebuildHoleExposeDie::onDie`):
// "if we are attacking `from`, stop that and attack `to` instead" - the engagement, the goal object and a guard's nemesis all follow; units attacking something else are left alone.
import { describe, expect, it } from 'vitest';
import { glaWorld } from '../fixtures/glaWorld';

function setup() {
  const g = glaWorld();
  const barracks = g.spawn('fxg.Barracks', 1, 400, 300);
  const hole = g.spawn('fxg.HoleBarracks', 1, 700, 700); // stands for the hole made where the barracks was; placed apart so the attack on the barracks is not disturbed
  const t1 = g.spawn('fx.Tank', 2, 300, 300);
  const t2 = g.spawn('fx.Tank', 2, 300, 340);
  const other = g.spawn('fxg.Radio', 1, 400, 500);
  const t3 = g.spawn('fx.Tank', 2, 300, 500);
  for (const t of [t1, t2]) g.world.enqueue({ type: 'attackObject', player: 2, objects: [t.id], target: barracks.id });
  g.world.enqueue({ type: 'attackObject', player: 2, objects: [t3.id], target: other.id });
  g.step(5);
  return { g, barracks, hole, t1, t2, t3, other };
}

describe('transferAttackers', () => {
  it('every unit that attacks the dead building attacks the hole instead: goal, engagement and the return value', () => {
    const { g, barracks, hole, t1, t2, t3, other } = setup();
    for (const t of [t1, t2]) {
      expect(t.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: barracks.id });
      expect(t.slots.ai!.currentVictim!()).toEqual({ kind: 'object', id: barracks.id });
    }
    const moved = g.world.services.combat.transferAttackers(barracks.id, hole.id);
    expect(moved).toBe(2);
    for (const t of [t1, t2]) {
      expect(t.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: hole.id });
      expect(t.slots.ai!.currentVictim!()).toEqual({ kind: 'object', id: hole.id });
      expect(t.slots.ai!.stateName()).toBe('attackObject');
    }
    // the unit that was attacking something else is untouched
    expect(t3.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: other.id });
    expect(t3.slots.ai!.currentVictim!()).toEqual({ kind: 'object', id: other.id });
  });

  it('the units keep fighting at the new target: they walk to the hole and shoot it', () => {
    const { g, barracks, hole, t1 } = setup();
    g.world.services.combat.transferAttackers(barracks.id, hole.id);
    g.world.destroy(barracks.id); // the building is gone, as after a RebuildHoleExposeDie
    const events = g.step(400);
    expect(events.some((e) => e.type === 'damaged' && (e as { victim: number }).victim === hole.id)).toBe(true);
    expect(t1.slots.ai!.goal().kind === 'attackObject' || g.world.get(hole.id) === undefined).toBe(true); // still at it, or the hole is already dead
  });

  it('without the transfer the units give up when the building is gone', () => {
    const { g, barracks, t1 } = setup();
    g.world.destroy(barracks.id);
    g.step(10);
    expect(t1.slots.ai!.goal()).toEqual({ kind: 'idle' });
  });

  it('a guard\'s object goal follows too, and a transfer nobody needs returns 0', () => {
    const g = glaWorld();
    const a = g.spawn('fxg.Barracks', 1, 400, 300);
    const b = g.spawn('fxg.HoleBarracks', 1, 600, 300);
    const guard = g.spawn('fx.Tank', 1, 350, 300);
    g.world.enqueue({ type: 'guardObject', player: 1, objects: [guard.id], target: a.id });
    g.step(3);
    expect(guard.slots.ai!.goal()).toEqual({ kind: 'guardObject', target: a.id });
    expect(g.world.services.combat.transferAttackers(a.id, b.id)).toBe(1);
    expect(guard.slots.ai!.goal()).toEqual({ kind: 'guardObject', target: b.id });
    expect(g.world.services.combat.transferAttackers(a.id, b.id)).toBe(0);
  });
});
