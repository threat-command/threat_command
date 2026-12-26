// The capturable cannon's shell (docs/client/fx.md "Objective structures"; solar.io, 2026-12-14: "It doesn't look like a cannon firing though yet"). The sim lands the damage
// ceil(distance3d(cannon, victim at the shot) / 9) ticks after weaponFired, on the victim wherever it is then (packages/sim/tests/objectives/cannonFlight.test.ts). The client plays the shot at
// weaponFired, flies the shell for exactly those ticks onto the victim as drawn, and plays the blast when weaponDetonated arrives, where it says. These run the real dispatcher, player and manager.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FxListV0, ObjectFxV0 } from '@threat-command/packs';
import type { LookEvent, LookPose, LookSnapshot } from '../../src/look/contracts';
import { createFxDispatcher } from '../../src/fx/dispatch';
import { createFxPlayer } from '../../src/fx/fxList';
import { createFxManager } from '../../src/fx/manager';
import { SIEGE_SHELL, SIEGE_WEAPONS, siegeFlightTicks } from '../../src/fx/siegeShell';
import type { FxDocs, TracerDraw } from '../../src/fx/types';
import { binding, context, docs as mkDocs, fxLists, objectFx, pose } from '../fixtures/lookA';

const WEAPONS_JSON = fileURLToPath(new URL('../../../../content/packs/u2050-rules/rules/weapons.json', import.meta.url));

describe('the drawn shell flies at the rules\' speed', () => {
  it('SIEGE_SHELL.speed is both cannon weapons\' projectileSpeed (a second) over 30 ticks', () => {
    const rules = JSON.parse(readFileSync(WEAPONS_JSON, 'utf8')) as { entries: { id: string; projectileSpeed?: number }[] };
    const speeds = [...SIEGE_WEAPONS].map((id) => rules.entries.find((w) => w.id === id)?.projectileSpeed);
    expect(speeds).toEqual([270, 270]);
    for (const s of speeds) expect(SIEGE_SHELL.speed, 'the drawn shell and the sim\'s blast would part: change SIEGE_SHELL.speed with the rules').toBe((s as number) / 30);
  });

  it('counts the sim\'s ticks: 53 at 470 and 23 at 200 (cannonFlight.test.ts), in 3D, at least one', () => {
    const o = { x: 1500, y: 1500, z: 0 };
    expect(siegeFlightTicks(o, { x: 1970, y: 1500, z: 0 })).toBe(53);
    expect(siegeFlightTicks(o, { x: 1700, y: 1500, z: 0 })).toBe(23);
    expect(siegeFlightTicks(o, { x: 1500, y: 1500, z: 90 })).toBe(10);
    expect(siegeFlightTicks(o, { x: 1509, y: 1500, z: 0 })).toBe(1);
    expect(siegeFlightTicks(o, o)).toBe(1);
  });
});

const CANNON = 25;
const VICTIM = 400;
const WEAPON = 'u2050.Weapon_ObjMisfireShell';
const MUZZLE = { x: 8, y: 0, z: 12 };
const RISE = 6;
const none = { regular: null, veteran: null, elite: null, heroic: null };
const each = (l: string) => ({ regular: l, veteran: l, elite: l, heroic: l });

/** The real dispatcher, player and manager, with the shot and blast lists of `gen.fx.Fire.Siege` / `gen.fx.Hit.Siege` cut down to a sound each and the shell. */
function rig(state?: (id: number) => 'live' | 'hidden' | 'gone') {
  const fire: FxListV0 = {
    id: 'gen.fx.Fire.Siege',
    nuggets: [
      { type: 'sound', event: 'shot' },
      { type: 'tracer', tracer: 'gen.Tracer', bone: null, speed: SIEGE_SHELL.speed, decayAt: 1, length: SIEGE_SHELL.length, width: SIEGE_SHELL.width, color: [255, 214, 160], probability: 1, arc: SIEGE_SHELL.arc, look: 'shell' },
    ],
  };
  const hit: FxListV0 = { id: 'gen.fx.Hit.Siege', nuggets: [{ type: 'sound', event: 'blast' }] };
  const row: ObjectFxV0['weapons'][number] = { weapon: WEAPON, fireFx: each(fire.id), projectileDetonationFx: each(hit.id), projectileExhaust: none, projectile: true, weaponSpeed: 0, damageRadius: 0 };
  const fx: FxDocs = mkDocs({ fxLists: fxLists(fire, hit), objects: objectFx({ weapons: [row], objects: [binding('u2050.obj.MisfireCannon')] }) });
  const { ctx, rec } = context({ bones: new Map([[CANNON, { ...MUZZLE, yaw: 0 }]]), ...(state !== undefined ? { state } : {}) });
  const manager = createFxManager(fx, ctx, { maxParticles: 100 });
  const player = createFxPlayer(fx, manager, ctx);
  const dispatcher = createFxDispatcher(fx, player, manager, ctx);
  if (state === undefined) ctx.objectState = (id) => dispatcher.objectState(id);
  const cannon = pose(CANNON, { template: 'u2050.obj.MisfireCannon', x: 0, y: 0, z: 0 });
  /** One render frame over the snapshot (victim now at `v`, at `pv` the tick before), as the particle subsystem runs it: the drawn shell segments at `tick + alpha`. */
  const frame = (tick: number, v: LookPose | null, pv: LookPose | null = v, events: LookEvent[] = [], alpha = 0): TracerDraw[] => {
    const s: LookSnapshot = {
      tick, cur: new Map([[CANNON, cannon], ...(v !== null ? [[VICTIM, v] as const] : [])]), prev: new Map([[CANNON, cannon], ...(pv !== null ? [[VICTIM, pv] as const] : [])]), kindsOf: () => [],
    };
    dispatcher.frame({ tick, snapshot: s, events });
    manager.step(tick);
    player.step(tick, s);
    return player.tracers(tick, alpha, s);
  };
  const fired = (tick: number, target: Extract<LookEvent, { type: 'weaponFired' }>['target'] = { kind: 'object', id: VICTIM }): LookEvent =>
    ({ type: 'weaponFired', tick, source: CANNON, slot: 'primary', weapon: WEAPON, barrel: 0, target });
  const detonated = (tick: number, pos: { x: number; y: number; z: number }): LookEvent => ({ type: 'weaponDetonated', tick, weapon: WEAPON, source: CANNON, pos, veteran: false });
  const sounds = (): string[] => rec.sounds.map((s) => `${s.event}@${s.at?.x},${s.at?.y}`);
  return { frame, fired, detonated, sounds, player };
}

const victim = (x: number, y = 0, over: Partial<LookPose> = {}): LookPose => pose(VICTIM, { template: 'u2050.Dart', owner: 2, x, y, z: 0, ...over });
/** The shell's head: the far end of its last segment. */
const head = (d: TracerDraw[]): { x: number; y: number; z: number } => { const l = d[d.length - 1] as TracerDraw; return { x: l.x1, y: l.y1, z: l.z1 }; };

describe('the cannon\'s shot, shell and blast follow the sim\'s events', () => {
  it('plays the shot at weaponFired (no hold), flies the shell for exactly ceil(470 / 9) = 53 ticks onto the victim, and blasts on weaponDetonated at t + 53 where it says', () => {
    const r = rig();
    const t = 100;
    const v = victim(470);
    // the shot's tick: the muzzle's list has played and the shell is in the air
    const d0 = r.frame(t, v, v, [r.fired(t)], 0.5);
    expect(r.sounds()).toEqual(['shot@8,0']);
    expect(r.player.stats.tracers).toBe(1);
    expect(head(d0).x).toBeGreaterThan(MUZZLE.x);
    // high in the middle of the flight: a lobbed shell, not a straight tracer
    const mid = head(r.frame(t + 26, v, v, [], 0.5));
    expect(mid.x).toBeCloseTo(MUZZLE.x + (470 - MUZZLE.x) * 0.5, 6);
    expect(mid.z).toBeGreaterThan(100);
    // still short of the victim one tick before it lands, at it at the end of that tick
    for (let k = 27; k < 52; k++) r.frame(t + k, v);
    const late = head(r.frame(t + 52, v, v, [], 0));
    expect(470 - late.x).toBeGreaterThan(5);
    const at = head(r.frame(t + 52, v, v, [], 0.999));
    expect(at.x).toBeCloseTo(470, 0);
    expect(at.z).toBeCloseTo(RISE, 0);
    expect(r.sounds()).toEqual(['shot@8,0']); // no blast before the sim's
    // the sim's blast: it plays there and then, and the shell is gone
    const after = r.frame(t + 53, v, v, [r.detonated(t + 53, { x: 470, y: 0, z: 0 })], 0.2);
    expect(r.sounds()).toEqual(['shot@8,0', 'blast@470,0']);
    expect(after).toEqual([]);
    expect(r.player.stats.tracers).toBe(1);
  });

  it('a victim that drives on: the shell\'s landing point is the victim as drawn all the way, and the blast is at the event\'s point', () => {
    const r = rig();
    const t = 10;
    const n = siegeFlightTicks({ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: 0 });
    expect(n).toBe(45);
    r.frame(t, victim(400), victim(400), [r.fired(t)]);
    // it drives 3 a tick across the line of fire
    let d: TracerDraw[] = [];
    for (let k = 1; k <= n - 1; k++) d = r.frame(t + k, victim(400, 3 * k), victim(400, 3 * (k - 1)), [], 0.999);
    const h = head(d);
    // at the end of tick t + n - 1 the head is on the victim's drawn pose: interpolated between its last two snapshots
    expect(h.x).toBeCloseTo(400, 1);
    expect(h.y).toBeCloseTo(3 * (n - 2) + 3 * 0.999, 1);
    expect(h.z).toBeCloseTo(RISE, 1);
    // halfway, the head is already bent toward where the victim is then, not where it stood at the shot
    const r2 = rig();
    r2.frame(t, victim(400), victim(400), [r2.fired(t)]);
    let half: TracerDraw[] = [];
    for (let k = 1; k <= 22; k++) half = r2.frame(t + k, victim(400, 3 * k), victim(400, 3 * (k - 1)), [], 0.5);
    expect(head(half).y).toBeGreaterThan(20);
    // the sim says the damage landed where the victim is now: the blast is there
    const yEnd = 3 * n;
    expect(r.frame(t + n, victim(400, yEnd), victim(400, yEnd - 3), [r.detonated(t + n, { x: 400, y: yEnd, z: 0 })])).toEqual([]);
    expect(r.sounds()).toEqual(['shot@8,0', `blast@400,${yEnd}`]);
  });

  it('a victim that dies in flight: the landing point swings back onto where it stood at the shot, where the sim\'s event puts the blast', () => {
    const r = rig();
    const t = 0;
    r.frame(t, victim(300), victim(300), [r.fired(t)]);
    const n = siegeFlightTicks({ x: 0, y: 0, z: 0 }, { x: 300, y: 0, z: 0 });
    expect(n).toBe(34);
    // it drives off 4 a tick, and dies at tick 20 at y = 80
    for (let k = 1; k < 20; k++) r.frame(t + k, victim(300, 4 * k), victim(300, 4 * (k - 1)));
    r.frame(t + 20, victim(300, 80, { dead: true }), victim(300, 76));
    const d = r.frame(t + n - 1, victim(300, 80, { dead: true }), victim(300, 80, { dead: true }), [], 0.999);
    expect(head(d).x).toBeCloseTo(300, 0);
    expect(head(d).y).toBeCloseTo(0, 0);
    expect(r.frame(t + n, null, null, [r.detonated(t + n, { x: 300, y: 0, z: 0 })])).toEqual([]);
    expect(r.sounds()).toEqual(['shot@8,0', 'blast@300,0']);
  });

  it('a victim that goes out of sight: the shell flies on to the last point the viewer saw', () => {
    const r = rig();
    r.frame(0, victim(300), victim(300), [r.fired(0)]);
    for (let k = 1; k <= 10; k++) r.frame(k, victim(300, 5 * k), victim(300, 5 * (k - 1)));
    // out of the snapshot (fog, stealth) from tick 11
    let d: TracerDraw[] = [];
    for (let k = 11; k <= 33; k++) d = r.frame(k, null, null, [], 0.999);
    expect(head(d).x).toBeCloseTo(300, 0);
    expect(head(d).y).toBeCloseTo(50, 0);
  });

  it('weaponDetonated with no shot seen (the cannon out of sight, or a load in between): the blast plays at once where it says, and nothing else', () => {
    const r = rig();
    expect(r.frame(500, victim(300), victim(300), [r.detonated(500, { x: 300, y: 0, z: 0 })])).toEqual([]);
    expect(r.sounds()).toEqual(['blast@300,0']);
    expect(r.player.land(CANNON, 500)).toBe(false);
  });

  it('weaponFired with no blast told (it landed where the viewer cannot see): the shell flies its time and is gone, and no blast is made up', () => {
    const r = rig();
    const v = victim(470);
    r.frame(100, v, v, [r.fired(100)]);
    expect(r.frame(153, v, v, [], 0.5).length).toBeGreaterThan(0);
    expect(r.frame(154, v, v, [], 0)).toEqual([]);
    expect(r.sounds()).toEqual(['shot@8,0']);
  });

  it('a ground target: the flight is timed to that point and the shell lands on it', () => {
    const r = rig();
    const ground = { x: 0, y: 200, z: 0 };
    r.frame(0, null, null, [r.fired(0, { kind: 'position', pos: ground })]);
    const n = siegeFlightTicks({ x: 0, y: 0, z: 0 }, ground);
    expect(n).toBe(23);
    const d = r.frame(n - 1, null, null, [], 0.999);
    expect(head(d).y).toBeCloseTo(200, 0);
    expect(head(d).z).toBeCloseTo(0, 0);
    expect(r.frame(n, null, null, [r.detonated(n, ground)])).toEqual([]);
    expect(r.sounds()).toEqual(['shot@8,0', 'blast@0,200']);
  });
});
