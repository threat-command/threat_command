// The container vectors of tests/vectors/contain.json, typed by hand (docs/components/contain.md).
import { describe, expect, it } from 'vitest';
import type { OpenContainSlot, RulesetInput, SimEvent, SimObject } from '../../src';
import vectors from '../vectors/contain.json';
import { baseCRuleset, makeCWorld } from '../fixtures/baseC';

const slot = (o: SimObject): OpenContainSlot => o.slots.contain as OpenContainSlot;

describe('vectors (tests/vectors/contain.json)', () => {
  it('an exit path point is turned by the container yaw and added to its position (GEN-C-C17)', () => {
    expect(vectors.exitPoint.length).toBeGreaterThanOrEqual(6);
    for (const v of vectors.exitPoint) {
      const rs: RulesetInput = baseCRuleset();
      const truck = (rs.objects ?? []).find((o) => o.id === 'fx.C.Truck') as { components: { type: string; config: { exitPaths: { start: { x: number; y: number; z: number } }[] } }[] };
      truck.components.find((c) => c.type === 'container.transport')!.config.exitPaths[0]!.start = { x: v.local[0] as number, y: v.local[1] as number, z: 0 };
      const w = makeCWorld({ ruleset: rs });
      const t = w.make('fx.C.Truck', 1, v.container[0], v.container[1]);
      t.yaw = v.yaw;
      const r = w.make('fx.C.Rider');
      slot(t).add(r);
      slot(t).exitObjectViaDoor(r);
      expect(r.pos.x, `yaw ${v.yaw} local ${v.local.join(',')}`).toBeCloseTo(v.world[0] as number, 9);
      expect(r.pos.y).toBeCloseTo(v.world[1] as number, 9);
    }
  });

  it('the evacuation of three riders releases them at the stated tick offsets (GEN-C-C18)', () => {
    const e = vectors.evacuation;
    const w = makeCWorld();
    const truck = w.make('fx.C.TruckFull', 1, 400, 400);
    expect(slot(truck).passengers()).toHaveLength(e.riders);
    w.world.step();
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [truck.id] });
    const ticks: number[] = [];
    for (let i = 0; i < 20; i++) {
      const res = w.world.step();
      for (const ev of res.events as SimEvent[]) if (ev.type === 'released') ticks.push(res.tick);
    }
    expect(ticks.map((t) => t - (ticks[0] as number))).toEqual(e.releasedTickOffsets);
    expect(e.releasedTickOffsets[1]).toBe(e.exitDelayTicks);
  });

  it('a dead container scatters a rider between 1 and 1.5 times its bounding circle (GEN-C-C19)', () => {
    const ring = vectors.scatterRing;
    expect(Math.sqrt((ring.box[0] as number) ** 2 + (ring.box[1] as number) ** 2)).toBeCloseTo(ring.min, 9);
    expect(ring.min * 1.5).toBeCloseTo(ring.max, 9);
    const seen: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const w = makeCWorld({ seed });
      const t = w.make('fx.C.Truck', 1, 400, 400);
      const r = w.make('fx.C.Rider');
      slot(t).add(r);
      w.world.kill(t.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
      const goal = r.slots.ai!.goal() as { kind: string; to: { x: number; y: number } };
      const d = Math.hypot(goal.to.x - 400, goal.to.y - 400);
      expect(d).toBeGreaterThanOrEqual(ring.min - 1e-9);
      expect(d).toBeLessThanOrEqual(ring.max + 1e-9);
      seen.push(d);
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(2); // the ring is used, not one distance
  });
});
