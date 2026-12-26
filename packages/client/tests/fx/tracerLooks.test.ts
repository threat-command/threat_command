// A tracer carries its look and flies the path the look wants (2050 audit #2): a missile curves, a flame stays joined to the nozzle and widens, a beam is one ribbon that fades, a shell arcs.
import { describe, expect, it } from 'vitest';
import type { FxListV0, FxNuggetV0 } from '@threat-command/packs';
import { createFxManager } from '../../src/fx/manager';
import { createFxPlayer } from '../../src/fx/fxList';
import type { TracerLook } from '../../src/fx/types';
import { context, docs, fxLists, particles } from '../fixtures/lookA';

const tracer = (look: TracerLook | undefined, o: Partial<Extract<FxNuggetV0, { type: 'tracer' }>> = {}): FxNuggetV0 => ({
  type: 'tracer', tracer: 'gen.Tracer', bone: null, speed: 10, decayAt: 1, length: 10, width: 2, color: [255, 200, 100], probability: 1, ...(look !== undefined ? { look } : {}), ...o,
});
const arena = (nuggets: FxNuggetV0[]) => {
  const list: FxListV0 = { id: 'T', nuggets };
  const { ctx } = context();
  const d = docs({ particles: particles(), fxLists: fxLists(list) });
  const manager = createFxManager(d, ctx, { maxParticles: 100 });
  const player = createFxPlayer(d, manager, ctx);
  const shoot = (ordinal = 1, to = { x: 200, y: 0, z: 5 }): void => player.play('T', { x: 0, y: 0, z: 5, tick: 0, sourceId: 7, ordinal, secondary: to });
  return { player, shoot };
};

describe('a tracer says how it is drawn', () => {
  it('an absent look is a bolt, and the look reaches the draw', () => {
    const a = arena([tracer(undefined)]);
    a.shoot();
    expect(a.player.tracers(1, 0)[0]?.look).toBe('bolt');
    for (const look of ['shell', 'missile', 'beam', 'flame', 'pulse'] as const) {
      const b = arena([tracer(look)]);
      b.shoot();
      expect(b.player.tracers(1, 0)[0]?.look, look).toBe(look);
    }
  });

  it('a straight bolt is one segment covering the whole stretch; a flame is six, covering it end to end', () => {
    const a = arena([tracer('bolt')]);
    a.shoot();
    expect(a.player.tracers(3, 0).map((t) => [t.f0, t.f1])).toEqual([[0, 1]]);
    const f = arena([tracer('flame')]);
    f.shoot();
    const segs = f.player.tracers(3, 0);
    expect(segs.length).toBe(6);
    expect(segs[0]?.f0).toBe(0);
    expect(segs[5]?.f1).toBe(1);
    for (let i = 1; i < segs.length; i++) expect(segs[i]?.f0).toBeCloseTo(segs[i - 1]?.f1 as number, 9);
  });
});

describe('a curving flight (a missile)', () => {
  const missile = (curve: number | undefined): ReturnType<typeof arena> => arena([tracer('missile', { speed: 20, length: 12, ...(curve !== undefined ? { curve } : {}) })]);
  /** The segments of a flight from (0, 0) to (200, 0), the whole of it visible. */
  const flight = (a: ReturnType<typeof arena>, tick: number) => a.player.tracers(tick, 0);

  it('leaves the straight line mid-flight and comes back onto the target', () => {
    const a = missile(0.1);
    a.shoot();
    // 200 units at 20 a tick: the head is at 100 units at tick 5; its path point is off the line by up to 0.1 * 200 = 20 units
    const mid = flight(a, 5);
    const head = mid[mid.length - 1] as (typeof mid)[number];
    expect(Math.abs(head.y1)).toBeGreaterThan(15);
    expect(Math.abs(head.y1)).toBeLessThanOrEqual(20.01);
    // at the end of the flight it is on the target
    const end = flight(a, 10);
    const tip = end[end.length - 1] as (typeof end)[number];
    expect(tip.x1).toBeCloseTo(200, 6);
    expect(tip.y1).toBeCloseTo(0, 6);
  });

  it('a missile with no curve flies dead straight', () => {
    const a = missile(undefined);
    a.shoot();
    for (const t of flight(a, 5)) { expect(t.y0).toBeCloseTo(0, 9); expect(t.y1).toBeCloseTo(0, 9); }
  });

  it('draws the flight as a run of segments that join up, so the body follows the curve', () => {
    const a = missile(0.1);
    a.shoot();
    const segs = flight(a, 5);
    expect(segs.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < segs.length; i++) {
      expect(segs[i]?.x0).toBeCloseTo(segs[i - 1]?.x1 as number, 9);
      expect(segs[i]?.y0).toBeCloseTo(segs[i - 1]?.y1 as number, 9);
    }
  });

  it('bends to either side, picked per shot, and the same shot always bends the same way', () => {
    const side = (ordinal: number): number => {
      const a = missile(0.1);
      a.shoot(ordinal);
      const segs = flight(a, 5);
      return Math.sign((segs[segs.length - 1] as (typeof segs)[number]).y1);
    };
    const sides = new Set<number>();
    for (let i = 1; i <= 24; i++) sides.add(side(i));
    expect(sides).toEqual(new Set([-1, 1]));
    expect(side(3)).toBe(side(3));
  });
});

describe('a flame jet', () => {
  it('stays joined to the nozzle while it reaches the target, holds, then expires', () => {
    const a = arena([tracer('flame', { speed: 10, length: 40, width: 3 })]);
    a.shoot(1, { x: 100, y: 0, z: 5 });
    // 100 units at 10 a tick: the head arrives at tick 10, holds 8 ticks more
    for (const tick of [1, 4, 8, 10, 14]) {
      const segs = a.player.tracers(tick, 0);
      expect(segs.length, `tick ${tick}`).toBeGreaterThan(0);
      expect(segs[0]?.x0, `tick ${tick}`).toBeCloseTo(0, 6); // the tail never leaves the muzzle
    }
    const last = a.player.tracers(10, 0);
    expect((last[last.length - 1] as (typeof last)[number]).x1).toBeCloseTo(100, 6);
    expect(a.player.tracers(5, 0).at(-1)?.x1).toBeCloseTo(50, 6); // growing out at 10 a tick
    a.player.step(30);
    expect(a.player.tracers(30, 0)).toEqual([]);
  });

  it('its life runs from 0 to 1 over the time it is there', () => {
    const a = arena([tracer('flame', { speed: 10, length: 40 })]);
    a.shoot(1, { x: 100, y: 0, z: 5 });
    const l = (tick: number): number => a.player.tracers(tick, 0)[0]?.life as number;
    expect(l(0)).toBe(0);
    expect(l(9)).toBeGreaterThan(l(3));
    expect(l(17)).toBeGreaterThan(0.9);
  });
});

describe('a beam', () => {
  it('is a single ribbon across the whole range at once, and fades over its few ticks', () => {
    const a = arena([tracer('beam', { speed: 400, length: 400, decayAt: 5, width: 3.6 })]);
    a.shoot(1, { x: 140, y: 0, z: 5 });
    const first = a.player.tracers(1, 0);
    expect(first.length).toBe(1);
    expect(first[0]?.x0).toBeCloseTo(0, 6);
    expect(first[0]?.x1).toBeCloseTo(140, 6);
    expect(first[0]?.life).toBeCloseTo(1 / 5, 6);
    const later = a.player.tracers(3, 0)[0];
    expect(later?.life).toBeCloseTo(3 / 5, 6);
  });
});

describe('an arcing shell is still lifted, with or without a curve', () => {
  it('lifts at mid flight', () => {
    const a = arena([tracer('shell', { speed: 10, length: 10, arc: 0.3 })]);
    a.shoot(1, { x: 200, y: 0, z: 5 });
    const segs = a.player.tracers(10, 0);
    expect(Math.max(...segs.map((s) => s.z1))).toBeGreaterThan(5 + 30);
  });
});
