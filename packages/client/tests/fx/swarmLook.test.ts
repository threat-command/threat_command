// The Nanite Cloud's swarm (fx/swarmLook.ts). `SWARM_MOTION` is the text the graphics card runs; it is also JavaScript, so the rules are checked on that text itself: a mote is never outside the
// damage radius, the swarm comes down out of the sky, falls apart at the end of the cloud's life, and the motes of a target go to it. And what decides the targets: the sim's `damaged` events.
import { describe, expect, it } from 'vitest';
import {
  ARRIVE_TICKS, BITE_CLOSE, BITE_HOLD, BITE_OPEN, DISSOLVE_TICKS, DIVE_SHARE, SPARK_SHARE, SWARM_IN, SWARM_MIN, SWARM_MOTES, SWARM_MOTION, SWARM_SLOTS, SwarmBites, swarmBudget, swarmSeeds,
} from '../../src/fx/swarmLook';
import { FieldTracker, fieldSpriteBuckets, parseFieldLooks } from '../../src/fx/fieldLook';
import type { FieldLooks } from '../../src/fx/fieldLook';
import type { LookEvent, LookPose } from '../../src/look/contracts';
import { pose } from '../fixtures/lookA';

interface Mote { x: number; y: number; z: number; alpha: number; heat: number }
type Rest = Partial<Record<(typeof SWARM_IN)[number], number>>;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const GLSL = {
  sin: Math.sin, cos: Math.cos, sqrt: Math.sqrt, pow: Math.pow, floor: Math.floor, min: Math.min, max: Math.max,
  fract: (v: number): number => v - Math.floor(v), mix: (a: number, b: number, k: number): number => a + (b - a) * k,
  smoothstep: (a: number, b: number, v: number): number => { const k = clamp01((v - a) / (b - a)); return k * k * (3 - 2 * k); },
};
const names = Object.keys(GLSL) as (keyof typeof GLSL)[];
const run = new Function(...names, ...SWARM_IN, `let oX, oY, oZ, oA, oHeat;\n${SWARM_MOTION.replace(/\bfloat /g, 'let ')}\nreturn [oX, oY, oZ, oA, oHeat];`) as (...a: unknown[]) => number[];

const N = 3000;
const { a: A, b: B } = swarmSeeds(N);
/** Mote `i` of a cloud 300 ticks old with 300 to live and nothing under it, but for `over`. */
function mote(i: number, over: Rest): Mote {
  const all: Rest = { t: 300, age: 300, left: 300, seed: 0.37, vx: 0, vy: 0, gx: 0, gy: 0, gz: 0, gr: 0, gh: 0, gs: 0, ...over };
  if (over.t === undefined && over.age !== undefined && over.age >= 0) all.t = over.age;
  const h = [0, 1, 2, 3].map((k) => A[i * 4 + k] as number).concat([0, 1, 2, 3].map((k) => B[i * 4 + k] as number));
  const [x, y, z, alpha, heat] = run(...names.map((n) => GLSL[n]), ...h, ...SWARM_IN.slice(8).map((n) => all[n])) as [number, number, number, number, number];
  return { x, y, z, alpha, heat };
}
const swarm = (over: Rest): Mote[] => Array.from({ length: N }, (_, i) => mote(i, over));
const far = (ms: Mote[]): number => Math.max(...ms.map((m) => Math.hypot(m.x, m.y)));
const h4 = (i: number): number => B[i * 4] as number;
const TARGET = { gx: 0.5, gy: -0.3, gz: 4, gr: 0.13, gh: 46, gs: 1 };

describe('where the motes are', () => {
  it('no mote is ever outside the damage radius: at any age, in flight, with a target on the edge or already behind it', () => {
    const flights: Rest[] = [{}, { vx: 1 / 225, vy: 0 }, { vx: -0.7 / 225, vy: 0.7 / 225 }, { seed: 0.91 }];
    const targets: Rest[] = [{}, TARGET, { ...TARGET, gx: 0.98, gy: 0 }, { ...TARGET, gx: -1.1, gy: 0.4 }];
    for (const age of [0, 5, 12, 20, 30, 77, 200, 431, 555, 580, 599]) for (const f of flights) for (const g of targets) {
      const ms = swarm({ age, left: 600 - age, ...f, ...g });
      expect(ms.every((m) => [m.x, m.y, m.z, m.alpha, m.heat].every(Number.isFinite))).toBe(true);
      expect(far(ms)).toBeLessThan(1);
    }
  }, 60_000);

  it('the body fills the radius: motes on every side out to nine tenths of it, and most of them over the ground they eat', () => {
    const ms = swarm({ age: 240 });
    for (let k = 0; k < 8; k++) {
      const side = ms.filter((m) => Math.floor(((Math.atan2(m.y, m.x) / (2 * Math.PI) + 1) % 1) * 8) === k);
      expect(side.length).toBeGreaterThan(N / 40);
    }
    expect(far(ms)).toBeGreaterThan(0.9);
    expect(ms.filter((m) => m.z > 5 && m.z < 125).length).toBeGreaterThan(N * 0.9);
  });

  it('it moves as one flock: the motes crowd into bands, far from an even spread, and the bands travel', () => {
    const crowd = (age: number): Map<string, number> => {
      const cells = new Map<string, number>();
      for (let i = 0; i < N; i++) if (h4(i) >= DIVE_SHARE + SPARK_SHARE) { const m = mote(i, { age }); const k = `${Math.floor(m.x * 5)},${Math.floor(m.y * 5)}`; cells.set(k, (cells.get(k) ?? 0) + 1); }
      return cells;
    };
    const now = crowd(240);
    const n = [...now.values()].reduce((s, v) => s + v, 0);
    // an even spread over the disc has about n/78 in a cell of a fifth of the radius
    expect(Math.max(...now.values())).toBeGreaterThan((n / 78) * 3);
    const top = [...now].sort((p, q) => q[1] - p[1]).slice(0, 5).map(([k]) => k);
    const then = [...crowd(300)].sort((p, q) => q[1] - p[1]).slice(0, 5).map(([k]) => k);
    expect(then).not.toEqual(top);
  });

  it('it comes down out of the sky on the middle and then opens out to the edge', () => {
    const before = swarm({ age: 0 });
    expect(before.every((m) => m.alpha === 0)).toBe(true);
    const falling = swarm({ age: 5 }).filter((m) => m.alpha > 0.5);
    expect(falling.length).toBeGreaterThan(N / 10);
    expect(Math.max(...falling.map((m) => m.z))).toBeGreaterThan(400);
    expect(far(falling)).toBeLessThan(0.3);
    expect(far(swarm({ age: ARRIVE_TICKS }))).toBeGreaterThan(0.9);
    // seen first part way through its life (no known age), it is simply there
    expect(far(swarm({ age: -1 }))).toBeGreaterThan(0.9);
  });

  it('it falls apart over its last ticks, mote by mote, and at the end of the cloud\'s life none is left', () => {
    const lit = (left: number): number => swarm({ age: 600 - left, left }).filter((m) => m.alpha > 0.05).length;
    const whole = lit(DISSOLVE_TICKS + 5);
    expect(lit(25)).toBeLessThan(whole * 0.8);
    expect(lit(25)).toBeGreaterThan(whole * 0.2);
    expect(lit(0)).toBe(0);
  });
});

describe('what it does to what is under it', () => {
  const divers = Array.from({ length: N }, (_, i) => i).filter((i) => h4(i) < DIVE_SHARE);
  const sparks = Array.from({ length: N }, (_, i) => i).filter((i) => h4(i) >= DIVE_SHARE && h4(i) < DIVE_SHARE + SPARK_SHARE);
  const near = (m: Mote): boolean => Math.hypot(m.x - TARGET.gx, m.y - TARGET.gy) < TARGET.gr * 1.6;

  it('the motes of a target stream down onto it, bite, and climb away glowing; with no target they fly with the body, cold', () => {
    const at = divers.map((i) => mote(i, { age: 240, ...TARGET }));
    expect(at.filter(near).length).toBeGreaterThan(divers.length * 0.9);
    // on it: at its own height; and some are carrying a glowing scrap
    expect(at.filter((m) => m.z <= TARGET.gz + TARGET.gh).length).toBeGreaterThan(divers.length * 0.3);
    expect(at.filter((m) => m.heat > 0.5).length).toBeGreaterThan(divers.length * 0.15);
    const free = divers.map((i) => mote(i, { age: 240 }));
    expect(free.filter(near).length).toBeLessThan(divers.length * 0.25);
    expect(free.every((m) => m.heat === 0)).toBe(true);
  });

  it('sparks fly only where something is bitten', () => {
    expect(sparks.length).toBeGreaterThan(50);
    expect(sparks.every((i) => mote(i, { age: 240 }).alpha === 0)).toBe(true);
    const at = sparks.map((i) => mote(i, { age: 240, ...TARGET }));
    expect(at.some((m) => m.alpha > 0.5)).toBe(true);
    expect(at.every((m) => m.heat === 1 && Math.hypot(m.x - TARGET.gx, m.y - TARGET.gy) < TARGET.gr + 0.12)).toBe(true);
  });
});

describe('how many', () => {
  it('thins with the quality\'s particle share, never under the count that still reads as a swarm', () => {
    expect(swarmBudget(1)).toBe(20000);
    expect(swarmBudget(0.5)).toBe(10000);
    expect(swarmBudget(0.2)).toBe(4000);
    expect(swarmBudget(0)).toBe(4000);
    expect(swarmBudget(7)).toBe(20000);
    expect([SWARM_MOTES, SWARM_MIN]).toEqual([20000, 4000]);
  });

  it('the first motes of the set are a fair sample of it: a thinned cloud keeps its body, its divers and its sparks', () => {
    const few = swarmSeeds(SWARM_MIN).b;
    const share = (lo: number, hi: number): number => { let n = 0; for (let i = 0; i < SWARM_MIN; i++) if ((few[i * 4] as number) >= lo && (few[i * 4] as number) < hi) n++; return n / SWARM_MIN; };
    expect(share(0, DIVE_SHARE)).toBeCloseTo(DIVE_SHARE, 1);
    expect(share(DIVE_SHARE, DIVE_SHARE + SPARK_SHARE)).toBeCloseTo(SPARK_SHARE, 1);
  });
});

const CLOUD = 'u2050.DroneCloudSwarm';
const looks = parseFieldLooks({
  schema: 'gen.field-looks/0', sprites: { flame: 'f.png', smoke: 's.png', spark: 'k.png', glint: 'g.png', mote: 'm.png' },
  fields: [{ object: CLOUD, look: 'cloud', radius: 225, lifetimeTicks: 600 }],
}) as FieldLooks;
const at = (id: number, template: string, x: number, y: number, over: Partial<LookPose> = {}): LookPose => pose(id, { template, owner: 2, x, y, ...over });
const cur = (...ps: LookPose[]): Map<number, LookPose> => new Map(ps.map((p) => [p.id, p]));
const hit = (victim: number, source: number | null, tick: number): LookEvent => ({ type: 'damaged', tick, victim, source, amount: 38, damageType: 'unresistable' });
const kindsOf = (t: string): readonly string[] => (t === 'u2050.Depot' ? ['structure'] : ['vehicle']);

describe('what the cloud is feeding on', () => {
  const cloud = at(90, CLOUD, 1000, 500, { z: 150 });
  const depot = at(60, 'u2050.Depot', 1090, 455, { owner: 1, z: 7 });
  const tank = at(61, 'u2050.Tank', 1000, 590, { owner: 1 });

  it('takes its targets from the damage the sim reports, not from who stands in the ring, and gives each a slot of its own', () => {
    const t = new FieldTracker(looks);
    const [f] = t.sync(cur(cloud, depot, tank), [hit(60, 90, 100)], { kindsOf });
    const bites = f?.bites as SwarmBites;
    bites.frame(100 + BITE_OPEN, 1000, 500, 225, cur(cloud, depot, tank), undefined, 1);
    expect(bites.active).toBe(1);
    expect(Array.from(bites.at.slice(0, 4))).toEqual([Math.fround(0.4), Math.fround(-0.2), 7, 1]);
    t.sync(cur(cloud, depot, tank), [hit(61, 90, 115), hit(60, 90, 115)], { kindsOf });
    bites.frame(115 + BITE_OPEN, 1000, 500, 225, cur(cloud, depot, tank), undefined, 1);
    expect(bites.active).toBe(2);
    expect(bites.at[4 + 1]).toBeCloseTo(0.4, 6);
    // a building is a bigger meal than a tank
    expect(bites.size[1]).toBeGreaterThan(bites.size[4 + 1] as number);
  });

  it('damage from anything else is none of its business', () => {
    const t = new FieldTracker(looks);
    const [f] = t.sync(cur(cloud, depot, tank), [hit(60, 61, 100), hit(61, null, 100)], { kindsOf });
    f?.bites?.frame(110, 1000, 500, 225, cur(cloud, depot, tank), undefined, 1);
    expect(f?.bites?.active).toBe(0);
  });

  it('a stream holds between hits (every 15 ticks), and closes when the hits stop or the target dies', () => {
    const b = new SwarmBites();
    b.hit(depot, 100, ['structure']);
    b.hit(depot, 115, ['structure']);
    const strength = (time: number, ...ps: LookPose[]): number => { b.frame(time, 1000, 500, 225, cur(...ps), undefined, 1); return b.at[3] as number; };
    expect(strength(129.9, depot)).toBe(1);
    expect(strength(115 + BITE_HOLD + BITE_CLOSE / 2, depot)).toBeCloseTo(0.5, 5);
    expect(strength(115 + BITE_HOLD + BITE_CLOSE + 1, depot)).toBe(0);
    expect(b.active).toBe(0);
    b.hit(depot, 200, ['structure']);
    b.hit(depot, 215, ['structure']);
    expect(strength(216)).toBeGreaterThan(0.9); // gone from the picture: it starts to close from here, where it stood
    expect(strength(216 + BITE_CLOSE)).toBe(0);
  });

  it('more targets than slots: the extra ones get no stream, and nothing breaks', () => {
    const b = new SwarmBites();
    const many = Array.from({ length: SWARM_SLOTS + 9 }, (_, i) => at(200 + i, 'u2050.Tank', 1000 + i, 500, { owner: 1 }));
    for (const m of many) b.hit(m, 100, ['vehicle']);
    b.frame(112, 1000, 500, 225, cur(...many), undefined, 1);
    expect(b.active).toBe(SWARM_SLOTS);
  });

  it('the cloud draws no blobs of its own: no dark flecks and no smoke, only the light of its bites', () => {
    const t = new FieldTracker(looks);
    const live = t.sync(cur(cloud, depot), [hit(60, 90, 100)], { kindsOf });
    live[0]?.bites?.frame(110, 1000, 500, 225, cur(cloud, depot), undefined, 1);
    const layers = new Set<string>();
    for (const time of [90, 110, 130, 300]) for (const b of fieldSpriteBuckets(live, time, () => 0, looks.sprites)) if (b.count > 0) layers.add(b.texture);
    expect([...layers]).toEqual(['g.png']);
  });
});
