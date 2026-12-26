// FI-7 slice E: the looks of the 2050 powers' helper objects (fieldLook.ts). The Nanite Cloud, Blind, Smoke Line, Contagion and Deep Bore are fields of the engine-generic skin; what each draws
// and when is pure, so this runs on numbers: the bore's lane from its launch, the contagion's infected soldiers and jumps from its damage events, a collapse's plume, the quality governor's
// thinning, and that nothing outlives its object.
import { describe, expect, it } from 'vitest';
import {
  BORE_CHEVRON, BURST_TICKS, FieldTracker, INFECT_HOLD, LANE_EDGE, LANE_PAD, burstSprites, fieldEnvelope, fieldPatch, fieldSpriteBuckets, lanePatch, parseFieldLooks, boreChevronPhase,
} from '../../src/fx/fieldLook';
import type { FieldLooks, FieldSink, FieldSpriteLayer } from '../../src/fx/fieldLook';
import type { LookEvent, LookPose } from '../../src/look/contracts';
import { pose } from '../fixtures/lookA';

const DOC = {
  schema: 'gen.field-looks/0',
  sprites: { flame: 'f.png', smoke: 's.png', spark: 'k.png', glint: 'g.png', mote: 'm.png' },
  fields: [
    { object: 'u2050.DroneCloudSwarm', look: 'cloud', radius: 150, lifetimeTicks: 600 },
    { object: 'u2050.BlindSight', look: 'blind', radius: 200, lifetimeTicks: 300 },
    { object: 'u2050.SmokeLineSegment', look: 'smoke', radius: 30, lifetimeTicks: 750 },
    { object: 'u2050.ContagionSeed', look: 'contagion', radius: 120, lifetimeTicks: 0, spread: 60 },
    { object: 'u2050.DeepBoreTrail', look: 'bore', radius: 50, lifetimeTicks: 0, drillTicks: 90 },
  ],
};
const looks = parseFieldLooks(DOC) as FieldLooks;
const CLOUD = 'u2050.DroneCloudSwarm';
const SEED = 'u2050.ContagionSeed';
const TRAIL = 'u2050.DeepBoreTrail';

const at = (id: number, template: string, x: number, y: number, over: Partial<LookPose> = {}): LookPose => pose(id, { template, owner: 2, x, y, ...over });
const cur = (...ps: LookPose[]): Map<number, LookPose> => new Map(ps.map((p) => [p.id, p]));
const flat = (): number => 0;
const created = (id: number, template: string, tick: number): LookEvent => ({ type: 'objectCreated', tick, id, template, owner: 2 });
const hit = (victim: number, source: number | null, tick: number, damageType = 'unresistable'): LookEvent => ({ type: 'damaged', tick, victim, source, amount: 15, damageType });
const launch = (tick: number, pos: { x: number; y: number }, to: { x: number; y: number }): LookEvent => ({ type: 'specialPowerFired', tick, player: 1, power: 'u2050.Power_DeepBore', source: 9, pos, to });

/** Counts what is pushed, by layer. */
function counter(): { sink: FieldSink; n: Record<FieldSpriteLayer, number> } {
  const n: Record<FieldSpriteLayer, number> = { flame: 0, spark: 0, haze: 0, smoke: 0, glint: 0, mote: 0 };
  return { sink: { push: (layer) => { n[layer]++; } }, n };
}

describe('the power looks in the document', () => {
  it('reads the five power rows; the contagion and the bore have no lifetime of their own and keep their jump range and drill time', () => {
    expect(looks.rows.size).toBe(5);
    expect(looks.rows.get('u2050.contagionseed')).toEqual({ look: 'contagion', radius: 120, lifetimeTicks: 0, spread: 60 });
    expect(looks.rows.get('u2050.deepboretrail')).toEqual({ look: 'bore', radius: 50, lifetimeTicks: 0, drillTicks: 90 });
    expect(looks.sprites.glint).toBe('g.png');
    expect(looks.sprites.mote).toBe('m.png');
  });

  it('still refuses a lifetime of 0 for a look that must have one', () => {
    const bad = parseFieldLooks({ ...DOC, fields: [{ object: 'x.Cloud', look: 'cloud', radius: 150, lifetimeTicks: 0 }, { object: 'x.Fire', look: 'fire', radius: 20, lifetimeTicks: 0 }] });
    expect(bad?.rows.size).toBe(0);
  });

  it('an open-ended look holds at full strength for as long as its object lives', () => {
    expect(fieldEnvelope('bore', 5000, 0).strength).toBe(1);
    expect(fieldEnvelope('contagion', 5000, 0)).toEqual({ strength: 1, spread: 1 });
    // a smoke line thins over its last two seconds, not its last one
    expect(fieldEnvelope('smoke', 750 - 45, 750).strength).toBeLessThan(0.9);
    expect(fieldEnvelope('smoke', 750 - 65, 750).strength).toBeCloseTo(1, 5);
  });
});

describe('the Deep Bore lane', () => {
  it('runs from A to B as the launch said, with the charge where the trail is along it', () => {
    const t = new FieldTracker(looks);
    t.sync(cur(at(50, TRAIL, 800, 700)), [launch(9010, { x: 800, y: 700 }, { x: 1400, y: 700 }), created(50, TRAIL, 9010)]);
    const [f] = t.sync(cur(at(50, TRAIL, 1000, 700)), []);
    expect(f?.line).toEqual({ ax: 800, ay: 700, bx: 1400, by: 700, ux: 1, uy: 0, len: 600, head: 200, known: true });
    expect(f?.drill).toBe(90);
  });

  it('without a launch seen, runs from where the trail was first seen to where it is, and claims nothing ahead', () => {
    const t = new FieldTracker(looks);
    t.sync(cur(at(50, TRAIL, 900, 700, { yaw: 0 })), []);
    const [f] = t.sync(cur(at(50, TRAIL, 960, 700)), []);
    expect(f?.line?.known).toBe(false);
    expect(f?.line?.ax).toBe(900);
    expect(f?.line?.len).toBe(60);
    expect(f?.line?.head).toBe(60);
  });

  it('has arrows whose tips lead toward B, running that way', () => {
    // how far along the lane the arrow that starts near 100 is drawn, so far out from the middle of it, at a moment
    const front = (across: number, time: number): number => { for (let s = 100; s < 100 + BORE_CHEVRON.every; s += 0.05) if (boreChevronPhase(s, across, time) > boreChevronPhase(s + 0.05, across, time)) return s; return NaN; };
    expect(front(0, 0)).toBeCloseTo(108, 0);
    expect(front(0, 0)).toBeGreaterThan(front(10, 0) + 4); // the tip, in the middle, is nearer B than its arms
    expect(front(-10, 0)).toBeCloseTo(front(10, 0));
    expect(front(0, 5)).toBeGreaterThan(front(0, 0) + 5); // and a moment later it has moved on toward B
  });

  it('a launch whose line the trail is not on is not taken for it', () => {
    const t = new FieldTracker(looks);
    const [f] = t.sync(cur(at(50, TRAIL, 800, 1000)), [launch(9010, { x: 800, y: 700 }, { x: 1400, y: 700 })]);
    expect(f?.line?.known).toBe(false);
  });

  it('a building hit by the collapse throws up one plume; a hit far from any bore, or a second one at once, throws up none', () => {
    const t = new FieldTracker(looks);
    const trail = at(50, TRAIL, 1000, 700);
    const depot = at(60, 'u2050.Depot', 1080, 700, { owner: 1 });
    const far = at(61, 'u2050.Depot', 2000, 700, { owner: 1 });
    t.sync(cur(trail, depot, far), [hit(60, 9, 9200), hit(61, 9, 9200), hit(60, 9, 9210)]);
    expect(t.bursts).toEqual([{ x: 1080, y: 700, z: 0, tick: 9200 }]);
    const c = counter();
    burstSprites(t.bursts, 9210, flat, c.sink);
    expect(c.n.smoke).toBeGreaterThan(0);
    expect(c.n.mote).toBeGreaterThan(0);
    // it is drawn out once its time is up
    t.sync(cur(trail, depot), [hit(62, 9, 9200 + BURST_TICKS + 1, 'explosion')]);
    expect(t.bursts).toEqual([]);
  });
});

describe('the Contagion', () => {
  const seed = at(70, SEED, 500, 500);
  const s1 = at(81, 'u2050.Lancer', 540, 500, { owner: 1 });
  const s2 = at(82, 'u2050.Lancer', 590, 500, { owner: 1 });

  it('a soldier hit by the seed is infected; one hit later, near an infected soldier, caught it from that soldier, not from the seed', () => {
    const t = new FieldTracker(looks);
    t.sync(cur(seed, s1, s2), [created(70, SEED, 100), hit(81, 70, 101)]);
    expect([...t.infected.keys()]).toEqual([81]);
    expect(t.arcs[0]).toMatchObject({ fx: 500, fy: 500, to: 81 });
    t.sync(cur(seed, s1, s2), [hit(82, 70, 115), hit(81, 70, 115)]);
    expect([...t.infected.keys()].sort()).toEqual([81, 82]);
    expect(t.arcs).toHaveLength(2);
    expect(t.arcs[1]).toMatchObject({ fx: 540, fy: 500, to: 82, tick: 115 });
    // a hit again is not a new infection: no new jump
    expect(t.infected.get(81)).toMatchObject({ since: 101, last: 115 });
  });

  it('damage from anything but a seed infects nobody', () => {
    const t = new FieldTracker(looks);
    t.sync(cur(seed, s1), [hit(81, 99, 101), hit(81, null, 102)]);
    expect(t.infected.size).toBe(0);
  });

  it('an infection ends when its soldier dies or leaves sight, or a while after its last hit', () => {
    const t = new FieldTracker(looks);
    t.sync(cur(seed, s1, s2), [hit(81, 70, 101), hit(82, 70, 101)]);
    t.sync(cur(seed, s1), [hit(81, 70, 102)]);
    expect([...t.infected.keys()]).toEqual([81]);
    t.sync(cur(seed, s1), [hit(99, 1, 102 + INFECT_HOLD + 1, 'explosion')]);
    expect(t.infected.size).toBe(0);
  });
});

describe('the Nanite Cloud (its motes: swarmLook.test.ts)', () => {
  it('is drawn where it is between two snapshots, and its patch keeps one grid wherever it flies', () => {
    const t = new FieldTracker(looks);
    const [f] = t.sync(cur(at(90, CLOUD, 1100, 500, { z: 150 })), [], { prev: cur(at(90, CLOUD, 1000, 500, { z: 150 })), alpha: 0.25 });
    expect(f?.x).toBe(1025);
    const a = fieldPatch({ x: 1000.3, y: 500.7, radius: 150 }, flat, 10, false);
    const b = fieldPatch({ x: 1234.9, y: 777.1, radius: 150 }, flat, 10, false);
    expect(a.count).toBe(b.count);
    const r = (v: number[]) => v.map((n) => Math.round(n * 1e6) / 1e6);
    expect(r(Array.from(a.local))).toEqual(r(Array.from(b.local)));
  });

  it('has at most one sprite for each thing it is biting and one for its arrival: the swarm itself is not sprites', () => {
    const t = new FieldTracker(looks);
    const tanks = Array.from({ length: 40 }, (_, i) => at(100 + i, 'u2050.Tank', 1000 + i * 3, 500, { owner: 1 }));
    const poses = cur(at(90, CLOUD, 1000, 500), ...tanks);
    const live = t.sync(poses, [created(90, CLOUD, 40), ...tanks.map((k) => hit(k.id, 90, 45))]);
    live[0]?.bites?.frame(56, 1000, 500, 150, poses, undefined, 1);
    const total = fieldSpriteBuckets(live, 56, flat, looks.sprites).reduce((n, b) => n + b.count, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(25);
  });

  it('nothing of it is drawn the frame after it is gone', () => {
    const t = new FieldTracker(looks);
    t.sync(cur(at(90, CLOUD, 1000, 500)), []);
    expect(fieldSpriteBuckets(t.sync(cur(), []), 60, flat, looks.sprites)).toEqual([]);
  });
});

describe('the lane patch', () => {
  it('covers A to B and a little past, as wide as the collapse reaches either side, and gives each vertex its place along and across', () => {
    const g = lanePatch({ ax: 800, ay: 700, ux: 1, uy: 0, len: 600 }, 50, flat);
    const s = g.local.filter((_, i) => i % 2 === 0);
    const v = g.local.filter((_, i) => i % 2 === 1);
    expect(Math.min(...s)).toBeCloseTo(-50 * LANE_PAD, 6);
    expect(Math.max(...s)).toBeCloseTo(600 + 50 * LANE_PAD, 6);
    expect(Math.min(...v)).toBeCloseTo(-LANE_EDGE, 6);
    expect(Math.max(...v)).toBeCloseTo(LANE_EDGE, 6);
    // the first vertex is behind A and off to the side the lane's left is
    expect([g.positions[0], g.positions[1]]).toEqual([800 - 50 * LANE_PAD, 700 - 50 * LANE_EDGE]);
  });
});
