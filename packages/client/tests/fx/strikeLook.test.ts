// The looks of the powers aimed at a place (strikeLook.ts): what each draws is a function of the clock and of what the viewer was told, so this runs on numbers with a sink that writes down what
// it is asked to draw. The shaders and the screen are apps/game/src/render/fx/strikeRenderer.ts (seen in the browser).
import { describe, expect, it } from 'vitest';
import {
  BOLT, BOLTON_RADIUS, COOLANT_FRONT, CONTAGION_HOLD, CONTAGION_WAVE, ContagionWeb, FIREBREAK, FIREBREAK_HALF, FIREBREAK_TICKS, FLAME, HEAT_HOLD, HEAT_RADIUS, LOCUST_BURST, LOCUST_GNAT, LOCUST_GUN, RELAY, RELAY_RADIUS, SCRAP_FUSE, SCRAP_RADIUS, SCRAP_WEAPON, SQUARE, STAKE, STAKE_RADIUS, STAKE_TICKS, STOKE_FRONT, STREAK, StrikeTracker, TURN_HOLD, TURN_RADIUS, TURN_REACH, contagionLook,
  type ContagionArc, type FieldSpriteLayer, type Infection, type Outbreaks, type StrikePatchKind, type StrikeSink, type StrikeView,
} from '../../src/fx/index';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LookEvent, LookPose } from '../../src/look/contracts';

export interface Bolt { mode: number; a: [number, number, number]; b: [number, number, number]; width: number; rgb: [number, number, number]; jag: number }
export interface Ring { x: number; y: number; radius: number; inner: number; rgb: [number, number, number] }
export interface Sprite { layer: FieldSpriteLayer; x: number; y: number; z: number; size: number; rgb: [number, number, number]; a: number }
export interface Drawn { bolts: Bolt[]; rings: Ring[]; sprites: Sprite[]; patches: { key: string; kind: StrikePatchKind; radius: number; t: number; strength: number }[]; sink: StrikeSink }
/** A sink that keeps what the look asked for, leaving out what is too dim to be seen (as the renderer does). */
export function recorder(): Drawn {
  const d: Drawn = { bolts: [], rings: [], sprites: [], patches: [], sink: undefined as unknown as StrikeSink };
  d.sink = {
    push: (layer, x, y, z, size, _angle, r, g, b, a) => { if ((r + g + b) * a > 0.02) d.sprites.push({ layer, x, y, z, size, rgb: [r, g, b], a }); },
    bolt: (mode, ax, ay, az, bx, by, bz, width, r, g, b, jag = 0) => { if (r + g + b > 0.02) d.bolts.push({ mode, a: [ax, ay, az], b: [bx, by, bz], width, rgb: [r, g, b], jag }); },
    ring: (x, y, _z, radius, inner, r, g, b) => { if (r + g + b > 0.02) d.rings.push({ x, y, radius, inner, rgb: [r, g, b] }); },
    patch: (key, kind, _x, _y, radius, t, strength) => { d.patches.push({ key, kind, radius, t, strength }); },
  };
  return d;
}
export const pose = (id: number, template: string, x: number, y: number, over: Partial<LookPose> & Record<string, unknown> = {}): LookPose =>
  ({ id, template, owner: 2, x, y, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(8), health: 100, veterancy: 'regular', dead: false, airborne: false, ghost: false, masked: false, contained: false, aflame: false, construction: -1, ...over }) as LookPose;
const KINDS: Record<string, string[]> = { Tank: ['vehicle'], Man: ['infantry'], Plant: ['structure'], Gnat: ['vehicle', 'aircraft'] };
export const view = (time: number, poses: LookPose[], over: Partial<StrikeView> = {}): StrikeView => ({
  time, cur: new Map(poses.map((p) => [p.id, p])), prev: undefined, alpha: 1, ground: () => 0, density: 1, kindsOf: (t) => KINDS[t] ?? [], side: (o) => (o === 1 ? [0, 0, 1] : [1, 0, 0]), ...over,
});
/** What the tracker draws at `time`, after the events of the ticks before it. */
const NONE: Outbreaks = { seeds: [], infected: new Map(), arcs: [] };
export function run(events: LookEvent[], times: number[], poses: (t: number) => LookPose[] = () => []): Drawn[] {
  const t = new StrikeTracker();
  return times.map((time, i) => { const d = recorder(); t.frame(i === 0 ? events : [], NONE, view(time, poses(time)), d.sink); return d; });
}
const cast = (power: string, tick: number, x = 1000, y = 1000, player = 1): LookEvent => ({ type: 'specialPowerFired', tick, player, power: `u2050.Power_${power}`, source: 5, pos: { x, y } }) as LookEvent;
const rulesOf = <T>(kind: string): T[] => (JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../content/packs/u2050-rules/rules/${kind}.json`, import.meta.url)), 'utf8')) as { entries: T[] }).entries;
const radiusOf = (power: string): number | undefined => rulesOf<{ id: string; radiusCursorRadius?: number }>('specialPowers').find((p) => p.id === `u2050.Power_${power}`)?.radiusCursorRadius;
const green = (c: readonly number[]): boolean => (c[1] as number) > 1.5 * (c[0] as number) && (c[1] as number) > 2 * (c[2] as number);

describe('Contagion', () => {
  const seedAt = (age: number): Outbreaks['seeds'][number] => ({ id: 70, x: 500, y: 500, radius: 120, age });
  const inf = (since: number, last: number, x: number): Infection => ({ since, last, x, y: 500, z: 0 });
  const arc = (to: number, fx: number, tx: number, tick: number): ContagionArc => ({ fx, fy: 500, fz: 0, to, tx, ty: 500, tz: 0, tick });

  it('goes off: a green strike, a wave that runs out to the radius it infects, and pixels thrown up all over it', () => {
    const at = (age: number): Drawn => { const d = recorder(); contagionLook({ seeds: [seedAt(age)], infected: new Map(), arcs: [] }, new ContagionWeb(), view(100 + age, []), d.sink); return d; };
    const early = at(4), wave = at(CONTAGION_WAVE);
    expect(early.bolts.some((b) => b.mode === BOLT && b.a[2] > 400 && green(b.rgb))).toBe(true); // out of the sky
    expect((early.rings[0] as Ring).radius).toBeLessThan(80);
    expect((wave.rings[0] as Ring).radius).toBeCloseTo(120);
    expect(at(12).bolts.filter((b) => b.mode === SQUARE).length).toBeGreaterThan(20);
    expect(at(12).patches).toEqual([{ key: 'contagion:70', kind: 'contagion', radius: 120, t: 12, strength: 1 }]);
    expect(at(2000).patches).toEqual([]); // the ground is not marked for the rest of the game
  });

  it('puts lightning round everything it has, more of it round a building than a tank, flaring with each bite', () => {
    const infected = new Map([[81, inf(100, 160, 540)], [82, inf(100, 160, 700)]]);
    const draw = (time: number): Drawn => { const d = recorder(); contagionLook({ seeds: [], infected, arcs: [] }, new ContagionWeb(), view(time, [pose(81, 'Tank', 540, 500), pose(82, 'Plant', 700, 500)]), d.sink); return d; };
    const d = draw(161);
    const near = (x: number): Bolt[] => d.bolts.filter((b) => b.mode === BOLT && Math.abs(b.a[0] - x) < 50);
    expect(near(540).length).toBeGreaterThanOrEqual(3);
    expect(near(700).length).toBeGreaterThan(near(540).length);
    expect(near(540).every((b) => b.jag > 0 && green(b.rgb))).toBe(true);
    expect((draw(161).rings[0] as Ring).rgb[1]).toBeGreaterThan((draw(180).rings[0] as Ring).rgb[1]);
    expect(draw(160 + CONTAGION_HOLD + 1).bolts).toEqual([]); // cured, or its time is up
  });

  it('keeps a live bolt from each infector to each victim for as long as the victim has it, and it follows them', () => {
    const web = new ContagionWeb();
    const infected = new Map([[81, inf(130, 190, 540)], [82, inf(160, 190, 600)]]);
    const o: Outbreaks = { seeds: [], infected, arcs: [arc(82, 540, 600, 160)] };
    web.sync(o, 161);
    expect(web.links.get(82)).toMatchObject({ from: 81, to: 82 });
    // the arc of the field tracker is long gone (it lasts under a second), the link is not
    web.sync({ ...o, arcs: [] }, 200);
    const d = recorder();
    contagionLook({ ...o, arcs: [] }, web, view(200, [pose(81, 'Tank', 520, 530), pose(82, 'Tank', 640, 500)]), d.sink);
    const link = d.bolts.find((b) => b.mode === BOLT && b.a[0] === 520 && b.a[1] === 530 && b.b[0] === 640);
    expect(link?.width).toBeGreaterThanOrEqual(9);
    expect(d.bolts.some((b) => b.mode === STREAK)).toBe(true); // something runs down it
    web.sync({ ...o, arcs: [] }, 190 + CONTAGION_HOLD + 1);
    expect(web.links.size).toBe(0);
  });

  it('shows nothing of a victim the viewer cannot see now beyond where it was last hit', () => {
    const infected = new Map([[81, inf(100, 160, 540)]]);
    const d = recorder();
    contagionLook({ seeds: [], infected, arcs: [] }, new ContagionWeb(), view(161, [pose(81, 'Tank', 900, 900, { masked: true })]), d.sink);
    expect(d.rings.every((r) => r.x === 540 && r.y === 500)).toBe(true);
  });
});

describe('Scrap Detonation', () => {
  const wreck = (x: number, y: number): LookEvent => ({ type: 'weaponDetonated', tick: 70, weapon: SCRAP_WEAPON, source: 5, pos: { x, y, z: 0 }, veteran: false }) as LookEvent;
  const events = [wreck(1030, 1000), wreck(1230, 1000), cast('ScrapDetonation', 70)];
  const flames = (d: Drawn, x: number): number => d.sprites.filter((q) => q.layer === 'flame' && Math.abs(q.x - x) < 60).length;

  it('reaches as far as the power does', () => { expect(SCRAP_RADIUS).toBe(radiusOf('ScrapDetonation')); });

  it('every wreck goes up in a fireball with a shock ring, hot plates and smoke, though the game\'s own effects know no such weapon', () => {
    const [d] = run(events, [70 + SCRAP_FUSE + 2]) as [Drawn];
    for (const x of [1030, 1230]) {
      expect(flames(d, x), `${x}`).toBeGreaterThan(10);
      expect(d.rings.some((r) => r.x === x && r.inner > 0 && r.radius > 25), `${x}`).toBe(true);
      expect(d.bolts.filter((b) => b.mode === STREAK && Math.hypot(b.a[0] - x, b.a[1] - 1000) < 90).length, `${x}`).toBeGreaterThan(8);
    }
    expect(run(events, [70 + 40])[0]?.sprites.some((q) => q.layer === 'smoke' && q.rgb[0] < 0.25)).toBe(true);
  });

  it('they go off outward: the near one first, the far one when the fuse has run to it', () => {
    const [soon, later] = run(events, [73, 81]) as [Drawn, Drawn];
    expect(flames(soon, 1030)).toBeGreaterThan(5);
    expect(flames(soon, 1230)).toBe(0);
    expect(soon.bolts.some((b) => b.mode === STREAK && b.b[0] > 1040)).toBe(true); // a spark on its way
    expect(flames(later, 1230)).toBeGreaterThan(5);
  });

  it('another weapon, and a blast long over, draw nothing', () => {
    const other = { ...(wreck(1030, 1000) as object), weapon: 'u2050.Weapon_Cannon' } as LookEvent;
    expect(run([other], [75])[0]?.sprites).toEqual([]);
    const [late] = run(events, [400]) as [Drawn];
    expect([late.sprites.length, late.bolts.length, late.rings.length]).toEqual([0, 0, 0]);
  });
});

describe('Turncoat', () => {
  const flip = (id: number, reason = 'capture'): LookEvent => ({ type: 'ownerChanged', tick: 70, id, from: 2, to: 1, reason }) as LookEvent;
  const tanks = (): LookPose[] => [pose(11, 'Tank', 1060, 1000, { owner: 1 }), pose(12, 'Tank', 1000, 1090, { owner: 1 }), pose(13, 'Tank', 940, 1000)];
  const events = [flip(11), flip(12), cast('Turncoat', 70)];
  const blue = (c: readonly number[]): boolean => (c[2] as number) > 1.4 * (c[0] as number);
  const red = (c: readonly number[]): boolean => (c[0] as number) > 1.4 * (c[2] as number);

  it('reaches as far as the power does', () => { expect(TURN_RADIUS).toBe(radiusOf('Turncoat')); });

  it('a beam in the new owner\'s colour runs from the middle to each vehicle that turned, and to no other', () => {
    const [d] = run(events, [70 + TURN_REACH + 1], tanks) as [Drawn];
    const beams = d.bolts.filter((b) => b.mode === BOLT);
    expect(beams.map((b) => [b.b[0], b.b[1]])).toEqual([[1060, 1000], [1000, 1090]]);
    expect(beams.every((b) => b.a[0] === 1000 && b.a[1] === 1000 && blue(b.rgb))).toBe(true);
  });

  it('the old colour breaks off it, the new one snaps on and beats at its feet for three seconds', () => {
    const [turn, hold, over] = run(events, [70 + TURN_REACH + 4, 70 + 90, 70 + TURN_HOLD + 1], tanks) as [Drawn, Drawn, Drawn];
    expect(turn.bolts.filter((b) => b.mode === SQUARE && red(b.rgb)).length).toBeGreaterThan(20);
    for (const x of [1060, 1000]) expect(hold.rings.some((r) => r.x === x && blue(r.rgb)), `${x}`).toBe(true);
    expect(hold.rings.some((r) => r.x === 940)).toBe(false);
    expect(TURN_HOLD).toBeGreaterThanOrEqual(90);
    expect(over.rings).toEqual([]);
  });

  it('an engineer\'s capture is not a Turncoat', () => {
    const [d] = run([flip(11)], [75], tanks) as [Drawn];
    expect(d.rings).toEqual([]);
  });
});

describe('Locust Run', () => {
  const gnat = (t: number): LookPose[] => [pose(20, LOCUST_GNAT, 500 + t, 1000, { z: 100, yaw: 0, owner: 1 })];
  const shot = { type: 'weaponFired', tick: 100, source: 20, slot: 'primary', weapon: LOCUST_GUN, barrel: 0, target: { kind: 'position', pos: { x: 640, y: 1000, z: 0 } } } as LookEvent;

  it('knows the run\'s aircraft and gun', () => {
    const o = rulesOf<{ id: string; weaponSets?: { weapons: { ref: string }[] }[] }>('objects').find((x) => x.id === LOCUST_GNAT);
    expect(o?.weaponSets?.[0]?.weapons[0]?.ref).toBe(LOCUST_GUN);
  });
  it('each Gnat trails green light behind it while it flies', () => {
    const [d] = run([], [90], gnat) as [Drawn];
    const trails = d.bolts.filter((b) => b.mode === STREAK);
    expect(trails).toHaveLength(2);
    expect(trails.every((b) => b.b[0] - b.a[0] > 80 && green(b.rgb))).toBe(true); // the bright end is at the wing
  });
  it('its fire rakes the lane: tracers from the gun to the ground, then dirt thrown up where they land', () => {
    const [firing, dust, over] = run([shot], [102, 112, 100 + LOCUST_BURST + 1], (t) => (t < 105 ? gnat(t) : [])) as [Drawn, Drawn, Drawn];
    const tracers = firing.bolts.filter((b) => b.mode === STREAK && b.b[2] < 90); // the trails are level
    expect(tracers.length).toBeGreaterThan(0);
    expect(tracers.every((b) => b.b[2] < b.a[2])).toBe(true);
    const dirt = dust.sprites.filter((q) => q.layer === 'smoke');
    expect(dirt).toHaveLength(5);
    expect(dirt.every((q) => Math.hypot(q.x - 640, q.y - 1000) < 40)).toBe(true);
    expect(over.sprites).toEqual([]);
  });
});

const cold = (c: readonly number[]): boolean => (c[2] as number) > (c[0] as number) * 1.2;
const hot = (c: readonly number[]): boolean => (c[0] as number) > (c[2] as number) * 2.5;

describe('Coolant Burst and Stoke', () => {
  const tanks = (): LookPose[] => [pose(31, 'Tank', 1060, 1000, { owner: 1, heat: 0.9 }), pose(32, 'Tank', 1300, 1000, { owner: 1, heat: 0.9 }), pose(33, 'Tank', 940, 1000, { owner: 2, heat: 0.9 }), pose(34, 'Tank', 1000, 1050, { owner: 1 })];
  const ages = [2, 6, 11, 25, 60];
  const both = (power: string): Drawn[] => run([cast(power, 100)], ages.map((a) => 100 + a), tanks);
  const front = (d: Drawn): number => (d.rings.find((r) => r.x === 1000 && r.y === 1000) as Ring).radius;

  it('are opposites: one all cold colours, bursting out; the other all hot ones, drawing in', () => {
    const c = both('CoolantBurst'), s = both('Stoke');
    for (const d of c) { expect(d.rings.length + d.sprites.length).toBeGreaterThan(0); for (const x of [...d.rings, ...d.sprites.filter((q) => q.layer !== 'smoke')]) expect(cold(x.rgb)).toBe(true); }
    for (const d of s) { expect(d.rings.length + d.sprites.length).toBeGreaterThan(0); for (const x of [...d.rings, ...d.sprites]) expect(hot(x.rgb)).toBe(true); }
    expect(front(c[1] as Drawn)).toBeGreaterThan(front(c[0] as Drawn));
    expect(front(s[1] as Drawn)).toBeLessThan(front(s[0] as Drawn));
    expect(c.every((d) => d.patches[0]?.kind === 'frost' && !d.sprites.some((q) => q.layer === 'flame'))).toBe(true);
    expect(s.every((d) => d.patches[0]?.kind === 'stoke' && !d.sprites.some((q) => q.layer === 'smoke'))).toBe(true);
  });

  it("mark the caster's own hot machines in reach and nothing else, each as the front gets to it", () => {
    for (const [power, first] of [['CoolantBurst', 6.4], ['Stoke', 8.4]] as const) { // 60 of 150 out from the middle: 0.4 of 16 ticks; the rest of the way in for Stoke: 0.6 of 14
      const on = (age: number, x: number): boolean => { const d = run([cast(power, 100)], [100, 100 + age], tanks)[1] as Drawn; return d.rings.some((r) => r.x === x && r.radius < 100); };
      expect(on(first - 1, 1060)).toBe(false);
      expect(on(first + 1, 1060)).toBe(true);
      for (const x of [1300, 940]) expect(on(30, x)).toBe(false); // out of reach; the enemy's
      const cool = run([cast(power, 100)], [130], tanks)[0] as Drawn; expect(cool.rings.some((r) => r.x === 1000 && r.y === 1050)).toBe(false); // it has no heat to change
    }
  });

  it('reach as far as the rules say and are over in under five seconds', () => {
    expect([radiusOf('CoolantBurst'), radiusOf('Stoke')]).toEqual([HEAT_RADIUS, HEAT_RADIUS]);
    expect([COOLANT_FRONT, STOKE_FRONT, HEAT_HOLD]).toEqual([16, 14, 135]);
    const d = run([cast('Stoke', 100), cast('CoolantBurst', 100)], [100, 236], tanks)[1] as Drawn;
    expect([d.rings, d.sprites, d.patches, d.bolts]).toEqual([[], [], [], []]);
  });
});

describe('Bolt-on', () => {
  // 41 is hurt and mends for 60 ticks; 42 is whole; 43 is hurt but gets no scrap; 44 is the enemy's
  const fleet = (t: number): LookPose[] => [pose(41, 'Tank', 1050, 1000, { owner: 1, health: Math.min(0.9, 0.5 + (t - 100) / 150) }), pose(42, 'Tank', 950, 1000, { owner: 1, health: 1 }), pose(43, 'Tank', 1000, 1090, { owner: 1, health: 0.5 }), pose(44, 'Tank', 1000, 920, { owner: 2, health: 0.4 })];
  const times = Array.from({ length: 130 }, (_, i) => 100 + i);
  const all = run([cast('BoltOn', 100)], times, fleet);
  const near = (d: Drawn, x: number, y: number): boolean => d.sprites.some((q) => Math.hypot(q.x - x, q.y - y) < 40 && cold(q.rgb));

  it('throws plates of scrap at every hurt vehicle of the caster in reach', () => {
    const plates = (all[14] as Drawn).bolts.filter((b) => b.mode === SQUARE);
    expect(plates.length).toBeGreaterThanOrEqual(4);
    const closest = (d: Drawn, x: number, y: number): number => Math.min(...d.bolts.filter((b) => b.mode === SQUARE).map((b) => Math.hypot(b.a[0] - x, b.a[1] - y)));
    expect(all.slice(0, 50).some((d) => closest(d, 1050, 1000) < 25)).toBe(true);
    expect(all.slice(0, 50).some((d) => closest(d, 1000, 1090) < 25)).toBe(true);
    expect(radiusOf('BoltOn')).toBe(BOLTON_RADIUS);
  });

  it('welds, blue-white in a rain of orange sparks, for as long as the health goes up and no longer', () => {
    const lit = (from: number, to: number, x: number, y: number): number => all.slice(from, to).filter((d) => near(d, x, y)).length;
    expect(lit(5, 55, 1050, 1000)).toBeGreaterThan(25);
    expect(lit(75, 130, 1050, 1000)).toBe(0); // mended at 160
    expect(lit(12, 130, 1000, 1090)).toBe(0); // the scrap never got to it
    expect(lit(0, 130, 950, 1000) + lit(0, 130, 1000, 920)).toBe(0);
    expect((all[40] as Drawn).bolts.filter((b) => b.mode === STREAK && hot(b.rgb)).length).toBeGreaterThan(5);
  });
});

describe('Sensor Stake', () => {
  const made = { type: 'objectCreated', tick: 100, id: 61, template: STAKE, owner: 1, reason: 'spawn' } as unknown as LookEvent;
  const stake = (t: number): LookPose[] => (t < 700 ? [pose(61, STAKE, 1000, 1000, { owner: 1 })] : []);
  const [a, b, c, gone] = run([made], [101, 130, 400, 705], stake) as [Drawn, Drawn, Drawn, Drawn];

  it('drops out of the sky and stands there sweeping what it sees, for as long as it is there', () => {
    expect(a.bolts.some((q) => q.mode === STREAK && q.a[2] > 300)).toBe(true);
    for (const d of [b, c]) expect(d.patches).toEqual([expect.objectContaining({ kind: 'sweep', radius: 150 })]);
    expect((c.patches[0] as { t: number }).t).toBeGreaterThan((b.patches[0] as { t: number }).t);
    expect(c.bolts.length + c.sprites.length).toBeGreaterThan(0); // its light
    expect([gone.patches, gone.bolts, gone.sprites, gone.rings]).toEqual([[], [], [], []]);
  });

  it('is only drawn for one who sees the stake', () => {
    const d = run([made], [101, 130], () => []);
    expect(d.every((q) => q.patches.length + q.bolts.length + q.sprites.length === 0)).toBe(true);
    const row = rulesOf<{ id: string; vision: { range: number }; components?: unknown }>('objects').find((o) => o.id === STAKE);
    expect(JSON.stringify(row)).toContain(String(STAKE_RADIUS));
    expect(STAKE_TICKS).toBe(600);
  });
});

describe('Relay Drop', () => {
  const made = (id: number, template: string): LookEvent => ({ type: 'objectCreated', tick: 100, id, template, owner: 1, reason: 'spawn' }) as unknown as LookEvent;
  const there = (): LookPose[] => [pose(71, RELAY, 1000, 1000, { owner: 1 }), pose(72, 'Tank', 1030, 1010, { owner: 1 })];
  const drop = run([cast('RelayDrop', 100), made(71, RELAY), made(72, 'Tank')], [101, 106, 122, 180], there) as [Drawn, Drawn, Drawn, Drawn];

  it('comes down as streaks from the sky, hits with a flash and a ring of dust, and then its Mesh runs out to its reach', () => {
    expect(drop[0].bolts.filter((q) => q.mode === STREAK && q.a[2] > 300).length).toBeGreaterThanOrEqual(2);
    expect(drop[1].sprites.some((q) => q.layer === 'glint' && q.size > 100)).toBe(true);
    expect(drop[1].sprites.filter((q) => q.layer === 'smoke').length).toBeGreaterThan(15);
    expect(Math.max(...drop[2].rings.map((r) => r.radius))).toBeGreaterThan(100);
    expect(Math.max(...drop.flatMap((d) => d.rings.map((r) => r.radius)))).toBeLessThanOrEqual(RELAY_RADIUS);
    expect([drop[3].bolts, drop[3].sprites, drop[3].rings]).toEqual([[], [], []]);
  });

  it('a pylon that was built, or a tank from a factory, falls from nowhere', () => {
    const d = run([made(71, RELAY), made(72, 'Tank')], [101, 106], there);
    expect(d.every((q) => q.bolts.length + q.sprites.length + q.rings.length === 0)).toBe(true);
  });
});

describe('Firebreak', () => {
  const wall = (n: number) => (): LookPose[] => Array.from({ length: n }, (_, i) => pose(90 + i, FIREBREAK, 1000 + 40 * i, 1000, { owner: 1, yaw: 0 }));
  const made = (n: number): LookEvent[] => Array.from({ length: n }, (_, i) => ({ type: 'objectCreated', tick: 100, id: 90 + i, template: FIREBREAK, owner: 1, reason: 'spawn' }) as unknown as LookEvent);
  const tongues = (d: Drawn): Bolt[] => d.bolts.filter((b) => b.mode === FLAME);

  it('is one curtain of flame, end to end: tongues wider than the space between them and taller than any tank', () => {
    const d = run(made(6), [100, 200, 260], wall(6))[1] as Drawn;
    const t = [...tongues(d)].sort((a, b) => a.a[0] - b.a[0]);
    expect((t[0] as Bolt).a[0]).toBeLessThan(985);
    expect((t.at(-1) as Bolt).a[0]).toBeGreaterThan(1215);
    for (let i = 1; i < t.length; i++) expect((t[i] as Bolt).a[0] - (t[i - 1] as Bolt).a[0]).toBeLessThan((t[i] as Bolt).width / 2);
    expect(t.every((b) => b.b[2] - b.a[2] > 28 && hot(b.rgb))).toBe(true);
    expect(d.sprites.some((q) => q.layer === 'smoke' && q.z > 50)).toBe(true);
  });

  it('stands on its line whichever way that runs, as closely on low quality', () => {
    const up = (): LookPose[] => [0, 1, 2].map((i) => pose(90 + i, FIREBREAK, 1000, 1000 + 40 * i, { owner: 1, yaw: Math.PI / 2 }));
    const t = new StrikeTracker(); const d = recorder(); t.frame(made(3), NONE, view(200, up(), { density: 0.35 }), d.sink);
    expect(tongues(d).every((b) => Math.abs(b.a[0] - 1000) < 8)).toBe(true);
    const ys = tongues(d).map((b) => b.a[1]).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect((ys[i] as number) - (ys[i - 1] as number)).toBeLessThan(12);
  });

  it('rises where it was just laid and dies down as its time runs out', () => {
    const tall = (time: number): number => Math.max(0, ...tongues(run(made(1), [100, time], wall(1))[1] as Drawn).map((b) => b.b[2]));
    expect(tall(103)).toBeLessThan(tall(118));
    expect(tall(100 + FIREBREAK_TICKS - 15)).toBeLessThan(0.7 * tall(500));
    expect([FIREBREAK_HALF * 2, FIREBREAK_TICKS]).toEqual([40, 900]);
    const bunker = JSON.stringify(rulesOf<{ id: string }>('objects').find((o) => o.id === 'u2050.CommandBunker'));
    expect(bunker).toContain('"template":"u2050.FirebreakSegment","spacing":40');
  });
});
