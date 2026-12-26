// Superweapon tells and the Rabble crowd (render/tellRules.ts, tells.ts, crowd.ts, instanceBatch.ts): the rules as functions of what the sim publishes, then the layers on a NullEngine scene
// fed fake snapshot rows, checking what they draw (instance counts per batch) and that they cost no per-object GPU object.
import { ArcRotateCamera, Matrix, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UPLINK_STATUSES } from '@threat-command/sim';
import {
  CROWD_FULL, CROWD_MIN, CROWD_RADIUS, NO_END_SIGNAL_MS, PIPS, SAFETY_NET_MS, UPLINK_GRACE_MS, beamWidth, beaconLevel, chargeOf, crowdPose, crowdSize, crowdSlot, laneAlpha, laneFromStriker, laneOf, laneProgress, markerFrame, markerHolds, noPowerPulse, noPowerSignPx, pipLook, ringSpin, tellProfiles,
  uplinkLook, uplinkMarker,
} from '../src/render/tellRules';
import { SuperweaponTells, type TellHost, type TimerRow, type UplinkRow } from '../src/render/tells';
import { CROWD_CAP, RabbleCrowd } from '../src/render/crowd';
import type { InstanceBatch } from '../src/render/instanceBatch';
import type { Pose } from '../src/sim/snapshotStore';

const rulesDoc = (kind: string): { entries: unknown[] } => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../content/packs/u2050-rules/rules/${kind}.json`, import.meta.url)), 'utf8')) as { entries: unknown[] };
const rules = { specialPowers: rulesDoc('specialPowers'), objects: rulesDoc('objects'), commands: rulesDoc('commands'), objectCreationLists: rulesDoc('objectCreationLists') };

describe('chargeOf (the state of a superweapon structure, from the sim\'s timer row)', () => {
  const row = (over: Partial<{ readyTick: number; paused: boolean; unpowered: boolean; percent: number }> = {}) => ({ readyTick: 1000, paused: false, unpowered: false, percent: 40, ...over });
  it('charging follows the sim\'s percent', () => {
    expect(chargeOf(row(), 500)).toEqual({ state: 'charging', fraction: 0.4 });
  });
  it('ready from the tick it is ready', () => {
    expect(chargeOf(row(), 1000)).toEqual({ state: 'ready', fraction: 1 });
    expect(chargeOf(row(), 999).state).toBe('charging');
  });
  it('unpowered and disabled are told apart, each keeping the sim\'s frozen percent, even past the ready tick', () => {
    expect(chargeOf(row({ paused: true, unpowered: true, percent: 62 }), 500)).toEqual({ state: 'unpowered', fraction: 0.62 });
    expect(chargeOf(row({ paused: true, unpowered: false, percent: 62 }), 500)).toEqual({ state: 'disabled', fraction: 0.62 });
    expect(chargeOf(row({ paused: true, unpowered: true }), 5000).state).toBe('unpowered');
    expect(chargeOf(row({ paused: true }), 5000).state).toBe('disabled');
  });
});

describe('uplinkLook (the Orbital Lance\'s structure look from its EA PUCStatus)', () => {
  it('has a look for every status the sim can send', () => {
    expect(UPLINK_STATUSES).toHaveLength(9);
    for (const s of UPLINK_STATUSES) expect(uplinkLook(s)).toBeDefined();
  });
  it('charging, preparing and almost ready fill the ring in steps; ready to fire lights it all; the nodes open from preparing', () => {
    const f = (s: (typeof UPLINK_STATUSES)[number]) => uplinkLook(s).charge;
    expect(f('charging')).toEqual({ state: 'charging', fraction: 0.25 });
    expect(f('preparing')).toEqual({ state: 'charging', fraction: 0.5 });
    expect(f('almostReady')).toEqual({ state: 'charging', fraction: 0.75 });
    expect(f('readyToFire')).toEqual({ state: 'ready', fraction: 1 });
    expect(UPLINK_STATUSES.filter((s) => uplinkLook(s).raising)).toEqual(['preparing', 'almostReady']);
  });
  it('prefire, firing and postfire run the fast ring; idle and packing leave the look to the timer row', () => {
    expect(UPLINK_STATUSES.filter((s) => uplinkLook(s).firing)).toEqual(['prefire', 'firing', 'postfire']);
    for (const s of ['idle', 'packing'] as const) expect(uplinkLook(s)).toEqual({ charge: null, firing: false, raising: false });
  });
});

describe('uplinkMarker (the Lance marker\'s life follows its uplink status)', () => {
  it('follows the live point from prefire to postfire, holds while arming, and ends when the status leaves firing/postfire', () => {
    for (const s of ['prefire', 'firing', 'postfire'] as const) expect(uplinkMarker(s, true, 5000)).toBe('follow');
    for (const s of ['charging', 'preparing', 'almostReady', 'readyToFire'] as const) expect(uplinkMarker(s, true, 5000)).toBe('hold');
    expect(uplinkMarker('packing', true, 15000)).toBe('end');
    expect(uplinkMarker('idle', true, 15000)).toBe('end');
    expect(uplinkMarker(undefined, true, 100)).toBe('end');
  });
  it('an order that has not shown a busy status yet is held for the grace time, then given up', () => {
    expect(uplinkMarker('idle', false, UPLINK_GRACE_MS)).toBe('hold');
    expect(uplinkMarker('idle', false, UPLINK_GRACE_MS + 1)).toBe('end');
    // `packing` lasts ~100 s after the shot: the marker must not outlive the burn because of it
    expect(uplinkMarker('packing', true, 1000)).toBe('end');
  });
});

describe('the pip ring', () => {
  const lit = (c: ReturnType<typeof chargeOf>, ms = 0, firing = false): number => Array.from({ length: PIPS }, (_, i) => pipLook(i, c, ms, firing)).filter((p) => p.level > 0.4).length;
  it('charging lights as many pips as the charge says, in order from the top', () => {
    expect(lit({ state: 'charging', fraction: 0.5 })).toBe(12);
    expect(lit({ state: 'charging', fraction: 0.25 })).toBe(6);
    expect(pipLook(0, { state: 'charging', fraction: 0.25 }, 0, false).level).toBeGreaterThan(pipLook(7, { state: 'charging', fraction: 0.25 }, 0, false).level);
    expect(lit({ state: 'charging', fraction: 0.01 })).toBe(0);
  });
  it('ready lights every pip, firing lights every pip brighter', () => {
    expect(lit({ state: 'ready', fraction: 1 })).toBe(PIPS);
    expect(lit({ state: 'charging', fraction: 0.5 }, 0, true)).toBe(PIPS);
  });
  it('an unpowered structure lights no pip at any charge: loose lit pips round a dark building read as a drawing fault', () => {
    for (const fraction of [0, 0.5, 1]) for (const ms of [0, 1000, 2000]) for (let i = 0; i < PIPS; i++) expect(pipLook(i, { state: 'unpowered', fraction }, ms, false)).toEqual({ level: 0, glitch: false });
  });
  it('the no-power look swells but is never near dark, and its sign keeps in step with the structure between 26 and 44 px', () => {
    const seen = Array.from({ length: 200 }, (_, k) => noPowerPulse(k * 25));
    expect(Math.min(...seen)).toBeGreaterThan(0.6);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.3);
    expect(noPowerSignPx(30)).toBe(26);
    expect(noPowerSignPx(95)).toBeCloseTo(39.9); // the silo's ring from the highest camera at 2560 x 1297
    expect(noPowerSignPx(400)).toBe(44);
  });
  it('a disabled structure keeps its frozen fill but flickers cold; the flicker changes with time', () => {
    const c = { state: 'disabled' as const, fraction: 0.5 };
    const at = (ms: number) => Array.from({ length: PIPS }, (_, i) => pipLook(i, c, ms, false));
    const a = at(0);
    expect(a.every((p) => p.glitch)).toBe(true);
    expect(a.slice(13).every((p) => p.level === 0)).toBe(true);
    expect(a.slice(0, 12).some((p) => p.level > 0.5)).toBe(true);
    expect(a.slice(0, 12).some((p) => p.level < 0.1)).toBe(true);
    expect(at(90).map((p) => p.level)).not.toEqual(a.map((p) => p.level));
  });
  it('the ready ring chases: brightness differs round the ring and moves with time', () => {
    const c = { state: 'ready' as const, fraction: 1 };
    const a = Array.from({ length: PIPS }, (_, i) => pipLook(i, c, 0, false).level);
    const b = Array.from({ length: PIPS }, (_, i) => pipLook(i, c, 300, false).level);
    expect(new Set(a.map((v) => v.toFixed(3))).size).toBeGreaterThan(4);
    expect(b).not.toEqual(a);
  });
  it('spin and beacon: still and faint while charging, alive when ready, strongest firing', () => {
    const charging = { state: 'charging' as const, fraction: 0.5 };
    const ready = { state: 'ready' as const, fraction: 1 };
    expect(ringSpin(charging, false, false)).toBe(0);
    expect(ringSpin(ready, false, false)).toBeGreaterThan(0);
    expect(ringSpin(charging, false, true)).toBeGreaterThan(ringSpin(ready, false, false));
    expect(ringSpin(ready, true, false)).toBeGreaterThan(ringSpin(charging, false, true));
    expect(beaconLevel({ state: 'unpowered', fraction: 0.5 }, 0, false)).toBe(0);
    expect(beaconLevel({ state: 'disabled', fraction: 0.5 }, 0, false)).toBe(0);
    expect(beaconLevel(charging, 0, false)).toBeLessThan(0.2);
    expect(beaconLevel(ready, 0, false)).toBeGreaterThan(0.4);
    expect(beaconLevel(ready, 0, true)).toBe(1);
  });
});

describe('tellProfiles (the real 2050 ruleset)', () => {
  const profiles = tellProfiles(rules);
  it('radius is the power\'s own cursor radius', () => {
    expect(profiles.get('u2050.Power_DroneCloud')?.radius).toBe(225);
    expect(profiles.get('u2050.Power_DeepBore')?.radius).toBe(100); // a line power has no cursor radius (radiusCursorRadius 0), so the tell takes the default
    expect(profiles.get('u2050.Power_Contagion')?.radius).toBe(120);
  });
  it('no 2050 power is an orbital beam any more (the Orbital Lance now launches the Drone Cloud, which has no uplink module); there is no fixed duration for any power', () => {
    const cloud = profiles.get('u2050.Power_DroneCloud');
    expect(cloud?.orbital).toBe(false);
    expect(cloud?.growMs).toBe(0);
    expect(profiles.get('u2050.Power_DeepBore')?.orbital).toBe(false);
    expect([...profiles].filter(([, p]) => p.orbital).map(([id]) => id)).toEqual([]);
    expect(Object.keys(cloud ?? {}).sort()).toEqual(['completes', 'growMs', 'orbital', 'radius']);
  });
  it('only a strike still on its way holds its marker: the two line strikes, with the aircraft they send; every other 2050 power flashes', () => {
    expect([...profiles].filter(([, p]) => markerHolds(p)).map(([id]) => id).sort()).toEqual(['u2050.Power_LocustRun', 'u2050.Power_StrikeCorridor']);
    expect(profiles.get('u2050.Power_StrikeCorridor')?.strike).toEqual({ template: 'u2050.StrikeCorridorStriker', count: 3, stepTicks: 24, maxLength: 600 });
    expect(profiles.get('u2050.Power_LocustRun')?.strike).toEqual({ template: 'u2050.LocustGnat', count: 10, stepTicks: 15, maxLength: 600 });
  });
  it('only Ghost Army and Project make decoys', () => {
    expect([...profiles].filter(([, p]) => p.decoy === true).map(([id]) => id).sort()).toEqual(['u2050.Power_GhostArmy', 'u2050.Power_Project']);
  });
  it('a power the sim announces the end of (an object of it has a death.powerCompletion module) is told apart from a field power', () => {
    for (const id of ['Contagion', 'DroneCloud']) expect(profiles.get(`u2050.Power_${id}`)?.completes, id).toBe(true); // Overwatch and the Recon Drone are cut (FI-1)
  });
});

describe('only a power with a strike area gets a target marker', () => {
  const profiles = tellProfiles(rules);
  const marked = (id: string): boolean => profiles.get(`u2050.${id}`)?.unmarked !== true;
  it('no unit ability has one: not on itself, not at a target, not at a point (a Ripper\'s leap drew superweapon rings in mission 3.1)', () => {
    for (const id of ['Ability_SpindleHighDraw', 'Ability_WardenBrace', 'Ability_BreakerHarpoon', 'Ability_LevyCapture', 'Ability_RipperPounce', 'Ability_WraithBlink', 'Ability_VesperGrapple']) expect(marked(id), id).toBe(false);
    const abilities = [...profiles.keys()].filter((id) => id.startsWith('u2050.Ability_'));
    expect(abilities.length).toBeGreaterThan(40);
    expect(abilities.filter((id) => profiles.get(id)?.unmarked !== true)).toEqual([]);
  });
  it('a line of smoke, fire or wall has none: a ring at its first point marks the wrong place', () => {
    for (const id of ['SmokeLine', 'Firebreak', 'Hardline']) expect(marked(`Power_${id}`), id).toBe(false);
  });
  it('the strikes keep theirs', () => {
    for (const id of ['DroneCloud', 'Contagion', 'ScrapDetonation', 'ScrapRain', 'Turncoat', 'Blind', 'Stoke', 'CoolantBurst']) expect(marked(`Power_${id}`), id).toBe(true);
  });
});

describe('the target marker', () => {
  it('a held one runs until it is told to end, then fades in under half a second', () => {
    expect(markerFrame(0, null).alpha).toBe(0);
    expect(markerFrame(60000, null).alpha).toBe(1);
    expect(markerFrame(5000, 5000).alpha).toBe(1);
    expect(markerFrame(5210, 5000).alpha).toBeCloseTo(0.5);
    expect(markerFrame(5420, 5000).alpha).toBe(0);
    const seen = [0, 300, 700, 1200, 1299, 1300].map((t) => markerFrame(t, null).converge);
    for (let i = 1; i < 5; i++) expect(seen[i] as number).toBeLessThan(seen[i - 1] as number);
    expect(seen[5]).toBeCloseTo(1.7); // and closes again
  });
  it('a flash closes on the radius once, fast at first, and never opens again', () => {
    expect(markerFrame(0, null, false).converge).toBeCloseTo(1.7);
    expect(markerFrame(150, null, false).converge).toBeLessThan(1.3);
    for (const t of [450, 700, 1300, 1400]) expect(markerFrame(t, null, false).converge).toBeCloseTo(1);
  });
  it('an orbital beam widens from the moment the sim says it is down, holds, and narrows from postfire', () => {
    expect(beamWidth(0, null, 2000)).toBe(0);
    expect(beamWidth(1000, null, 2000)).toBeCloseTo(0.5);
    expect(beamWidth(8000, null, 2000)).toBe(1);
    expect(beamWidth(8000, 0, 2000)).toBe(1);
    expect(beamWidth(10000, 500, 2000)).toBeCloseTo(0.75);
    expect(beamWidth(12000, 2000, 2000)).toBe(0);
  });
});

describe('the lane of a line strike', () => {
  it('the caster knows A and B; anyone else reads only the direction off an aircraft whose track runs through A', () => {
    expect(laneOf({ x: 100, y: 100 }, { x: 100, y: 400 })).toEqual({ x: 100, y: 100, dx: 0, dy: 1, length: 300, known: true });
    const seen = laneFromStriker({ x: 100, y: 100 }, { x: 105, y: -900, yaw: Math.PI / 2 }, 600);
    expect(seen).toMatchObject({ x: 100, y: 100, length: 600, known: false });
    expect(seen?.dy).toBeCloseTo(1);
    expect(laneFromStriker({ x: 100, y: 100 }, { x: 160, y: -900, yaw: Math.PI / 2 }, 600)).toBeNull(); // another strike's aircraft
  });
  it('an aircraft\'s progress is negative while it is coming in; the lane is gone behind the last one and stands ahead of it', () => {
    const l = laneOf({ x: 0, y: 0 }, { x: 400, y: 0 })!;
    expect(laneProgress(l, { x: -500, y: 3, yaw: 0 })).toBe(-500);
    expect(laneProgress(l, { x: 100, y: 80, yaw: 0 })).toBeNull();
    expect(laneAlpha(l, 300, -Infinity)).toBe(1);
    expect(laneAlpha(l, 100, 200)).toBe(0);
    expect(laneAlpha(l, 300, 200)).toBe(1);
    // with no B told, it thins out toward the longest it could be
    const guess = laneFromStriker({ x: 0, y: 0 }, { x: -500, y: 0, yaw: 0 }, 600)!;
    expect(laneAlpha(guess, 60, -Infinity)).toBeGreaterThan(0.9);
    expect(laneAlpha(guess, 540, -Infinity)).toBeLessThan(0.25);
  });
});

describe('the crowd rules', () => {
  it('the mob thins with its health but never below a handful', () => {
    expect(crowdSize(1)).toBe(CROWD_FULL);
    expect(crowdSize(0.5)).toBeLessThan(CROWD_FULL);
    expect(crowdSize(0.5)).toBeGreaterThan(crowdSize(0.2));
    expect(crowdSize(0)).toBe(CROWD_MIN);
  });
  it('slots are deterministic in the seed, spread over the radius, and differ between figures and between mobs', () => {
    expect(crowdSlot(77, 3)).toEqual(crowdSlot(77, 3));
    const slots = Array.from({ length: CROWD_FULL }, (_, i) => crowdSlot(77, i));
    for (const s of slots) expect(Math.hypot(s.dx, s.dy)).toBeLessThan(CROWD_RADIUS * 1.2);
    expect(new Set(slots.map((s) => `${s.dx.toFixed(2)},${s.dy.toFixed(2)}`)).size).toBe(CROWD_FULL);
    expect(crowdSlot(78, 3)).not.toEqual(crowdSlot(77, 3));
    // spread: figures sit at many distances, not one ring
    expect(new Set(slots.map((s) => Math.round(Math.hypot(s.dx, s.dy) / 4))).size).toBeGreaterThan(3);
  });
  it('a figure mills about: its pose moves with time, hops off the ground, and stays within a few units of its slot', () => {
    const s = crowdSlot(5, 2);
    const poses = Array.from({ length: 40 }, (_, k) => crowdPose(s, k * 170, 0, 0));
    expect(new Set(poses.map((p) => p.dx.toFixed(2))).size).toBeGreaterThan(20);
    expect(Math.max(...poses.map((p) => p.lift))).toBeGreaterThan(0.5);
    expect(Math.min(...poses.map((p) => p.lift))).toBeGreaterThanOrEqual(0);
    for (const p of poses) { expect(Math.abs(p.dx - s.dx)).toBeLessThanOrEqual(s.waver + 1e-9); expect(p.armUp).toBeGreaterThanOrEqual(0); expect(p.armUp).toBeLessThanOrEqual(1); }
    expect(poses.some((p) => p.armUp > 0.5)).toBe(true);
  });
  it('a marching mob hops faster and faces the way it goes', () => {
    const s = crowdSlot(5, 2);
    const hops = (moving: number): number => { let n = 0; let prev = 0; for (let k = 0; k < 600; k++) { const l = crowdPose(s, k * 10, moving, 1.2).lift; if (prev > 0.3 && l <= 0.3) n++; prev = l; } return n; };
    expect(hops(1)).toBeGreaterThan(hops(0));
    expect(crowdPose(s, 0, 1, 1.2).yaw).toBeCloseTo(1.2 + s.phase);
  });
});

// ---- the layers on a scene -------------------------------------------------------------------------------------------------------------------------------------------------------------

const pose = (id: number, template: string, owner: number, over: Partial<Pose> = {}): Pose => ({
  id, template, owner, x: id * 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(8), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
} as Pose);

describe('SuperweaponTells on a scene', () => {
  let engine: NullEngine;
  let scene: Scene;
  let tells: SuperweaponTells;
  const profiles = tellProfiles(rules);
  // no 2050 power is an orbital beam since the Orbital Lance launches the Drone Cloud (FI-7 S1), but the beam path is the stock Particle Cannon's too: this power id keeps the orbital profile the Lance had (radius 60, widening over 2 s)
  const BEAM_PROFILE = { radius: 60, orbital: true, completes: false, growMs: 2000 };
  const host: TellHost = { heightAt: () => () => 10, ownerHex: () => '#cc3333', radiusOf: () => 40, topOf: (id) => (id === 77 ? null : { y: 60, wpp: 0.5 }), profileOf: (p) => (p === 'u2050.Power_OrbitalLance' ? BEAM_PROFILE : profiles.get(p)), local: 1 };
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    tells = new SuperweaponTells(scene, host);
  });
  afterEach(() => { tells.dispose(); scene.dispose(); engine.dispose(); });

  it('High Draw switched on puts no target rings on the unit; a general\'s power does', () => {
    tells.fired({ source: 7, power: 'u2050.Ability_SpindleHighDraw', pos: { x: 100, y: 100 } }, 2, 0);
    expect(tells.firing(7)).toBe(false);
    tells.fired({ source: 8, power: 'u2050.Power_DroneCloud', pos: { x: 100, y: 100 } }, 2, 0);
    expect(tells.firing(8)).toBe(true);
  });

  const timer = (source: number, over: Partial<TimerRow> = {}): TimerRow => ({ power: 'u2050.Power_OrbitalLance', source, readyTick: 4000, paused: false, unpowered: false, percent: 50, ...over });
  const uplink = (source: number, status: UplinkRow['status'], over: Partial<UplinkRow> = {}): UplinkRow => ({ source, status, x: 0, y: 0, beam: false, ...over });
  const players = (rows: TimerRow[] = [], uplinks: UplinkRow[] = []) => [{ publicTimers: [], uplinks: [] }, { publicTimers: rows, uplinks }];
  const cur = (...ps: Pose[]): Map<number, Pose> => new Map(ps.map((p) => [p.id, p]));
  const lance = pose(1, 'u2050.OrbitalLance', 1);
  const LANCE = 'u2050.Power_OrbitalLance';

  it('a charging structure draws its pip ring and one ring; an unseen one draws nothing', () => {
    const rows = players([timer(1)]);
    tells.update(1000, 100, rows, cur(lance));
    expect(tells.last).toMatchObject({ structures: 1, charging: 1, ready: 0 });
    expect(tells.stats().pips).toBe(12 + 1); // 12 filled and the next one faint, none beyond
    expect(tells.stats().rings).toBe(1);
    tells.update(1100, 101, rows, cur());
    expect(tells.last.structures).toBe(0);
    expect(tells.stats().pips).toBe(0);
  });

  it('a ready structure lights the whole ring and raises the beacon column; the enemy sees the same', () => {
    tells.update(1000, 100, players([timer(1, { readyTick: 50, percent: 100 })]), cur({ ...lance, owner: 2 }));
    expect(tells.last).toMatchObject({ structures: 1, ready: 1 });
    expect(tells.last.litPips).toBe(PIPS);
    expect(tells.stats().columns).toBe(1);
  });

  /** The private batches, for what was really put in the buffers. */
  const batch = (name: 'pips' | 'rings' | 'broken' | 'signs') => (tells as unknown as Record<string, InstanceBatch>)[name] as InstanceBatch;
  /** The world middle of an instance: its mesh's vertices averaged, through the instance's own matrix. */
  const middle = (b: InstanceBatch, i: number): number[] => {
    const v = b.mesh.getVerticesData('position') as ArrayLike<number>;
    const m = Matrix.FromArray((b as unknown as { matrices: Float32Array }).matrices, i * 16);
    const sum = Vector3.Zero();
    for (let k = 0; k < v.length; k += 3) sum.addInPlace(Vector3.TransformCoordinates(new Vector3(v[k], v[k + 1], v[k + 2]), m));
    return sum.scale(3 / v.length).asArray().map((n) => Math.round(n));
  };

  it('the pips are pieces of the ring, the first at the top of the screen and on clockwise, and lie clear of the ground cover', () => {
    tells.update(1000, 100, players([timer(1, { readyTick: 50, percent: 100 })]), cur({ ...lance, x: 100, y: 50 }));
    expect(batch('pips').count).toBe(PIPS);
    // ring radius 40 x 1.25 = 50 round (100, -50) in the world, turned by the ready ring's first frame of spin (none yet); ground at 10
    const [x0, y0, z0] = middle(batch('pips'), 0) as [number, number, number];
    expect([x0, z0]).toEqual([100, -99]);
    expect(y0 - 10).toBeGreaterThanOrEqual(5);
    expect(middle(batch('pips'), 6).filter((_, k) => k !== 1)).toEqual([149, -50]);
    expect(batch('rings').translation(0)[1] - 10).toBeGreaterThan(5);
  });

  it('an unpowered row breaks the ring and puts the no-power sign on the structure\'s body: no pips, no whole ring, no column', () => {
    const rows = players([timer(1, { paused: true, unpowered: true, percent: 50 })]);
    tells.update(1000, 100, rows, cur(lance));
    expect(tells.last).toMatchObject({ structures: 1, unpowered: 1, disabled: 0, charging: 0, litPips: 0 });
    expect(tells.stats()).toMatchObject({ broken: 1, signs: 1, pips: 0, rings: 0, columns: 0 });
    // the top of the model is at 60 over ground at 10: 0.6 of the way up, over the structure's own middle
    expect(batch('signs').translation(0)).toEqual([100, 40, -50]);
    // 100 px of ring radius makes a 42 px sign: 21 px of half-extent at 0.5 units a pixel, on every axis of a rotation
    const m = (batch('signs') as unknown as { matrices: Float32Array }).matrices;
    for (const row of [0, 4, 8]) expect(Math.hypot(m[row] as number, m[row + 1] as number, m[row + 2] as number)).toBeCloseTo(10.5, 3);
    // it stands facing the camera: its own z is the way the camera looks
    const look = scene.activeCamera!.getForwardRay().direction;
    expect(Math.abs(Vector3.Dot(new Vector3(m[8], m[9], m[10]).normalize(), look))).toBeCloseTo(1, 3);
    // an enemy's is the same, and power back brings the charging ring with its fill
    tells.update(1100, 101, rows, cur({ ...lance, owner: 2 }));
    expect(tells.stats()).toMatchObject({ broken: 1, signs: 1 });
    tells.update(1200, 102, players([timer(1)]), cur(lance));
    expect(tells.stats()).toMatchObject({ broken: 0, signs: 0, pips: 12 + 1, rings: 1, columns: 1 });
  });

  it('a structure whose model is not drawn keeps the broken ring and wears no sign', () => {
    tells.update(1000, 100, players([timer(77, { paused: true, unpowered: true })]), cur(pose(77, 'u2050.OrbitalLance', 1)));
    expect(tells.stats()).toMatchObject({ broken: 1, signs: 0 });
  });

  it('a disabled row (EMP, hack, subdue) is told apart from unpowered: its frozen fill flickers cold on a whole ring, with no sign', () => {
    tells.update(1000, 100, players([timer(1, { paused: true, unpowered: false, percent: 50 })]), cur(lance));
    expect(tells.last).toMatchObject({ structures: 1, unpowered: 0, disabled: 1 });
    expect(tells.stats()).toMatchObject({ pips: 12, rings: 1, broken: 0, signs: 0, columns: 0 }); // the flicker dims a pip to 8%, never to nothing, so the 12 filled are all pushed
  });

  it('no timer row and no uplink means no timer yet (or it is gone): nothing is drawn, whatever the structure\'s own power flag says', () => {
    tells.update(1000, 100, players(), cur({ ...lance, underpowered: true }, pose(9, 'u2050.Hauler', 1)));
    expect(tells.last.structures).toBe(0);
    expect(tells.stats().pips).toBe(0);
  });

  it('a structure under construction, a ghost and a dead one are not drawn', () => {
    const rows = players([timer(1, { readyTick: 50, percent: 100 })]);
    for (const over of [{ construction: 40 }, { ghost: true }, { dead: true }, { masked: true }]) {
      tells.update(1000, 100, rows, cur({ ...lance, ...over }));
      expect(tells.last.structures).toBe(0);
    }
  });

  describe('the Orbital Lance structure follows its uplink status', () => {
    const look = (status: UplinkRow['status'], row: TimerRow | null = timer(1, { percent: 10 })) => {
      tells.update(1000, 100, players(row === null ? [] : [row], [uplink(1, status)]), cur(lance));
      return { ...tells.last, pips: tells.stats().pips, columns: tells.stats().columns };
    };
    it('charging, preparing and almost ready fill the ring in steps whatever the timer row says', () => {
      expect(look('charging')).toMatchObject({ charging: 1, pips: 6 + 1 });
      expect(look('preparing')).toMatchObject({ charging: 1, pips: 12 + 1 });
      expect(look('almostReady')).toMatchObject({ charging: 1, pips: 18 + 1 });
    });
    it('ready to fire lights every pip under the beacon; prefire, firing and postfire run the fast ring', () => {
      expect(look('readyToFire')).toMatchObject({ ready: 1, litPips: PIPS, columns: 1 });
      for (const s of ['prefire', 'firing', 'postfire'] as const) expect(look(s)).toMatchObject({ litPips: PIPS, columns: 1 });
    });
    it('idle and packing leave the look to the timer row (packing lasts ~100 s: the recharge shows), and a lone uplink with no row still draws', () => {
      expect(look('packing', timer(1, { percent: 50 }))).toMatchObject({ charging: 1, pips: 12 + 1, columns: 1 });
      expect(look('idle', timer(1, { readyTick: 50, percent: 100 }))).toMatchObject({ ready: 1, litPips: PIPS });
      expect(look('preparing', null)).toMatchObject({ structures: 1, charging: 1 });
    });
    it('a paused module keeps its paused look while the cannon arms (power lost mid-order)', () => {
      expect(look('almostReady', timer(1, { paused: true, unpowered: true, percent: 50 }))).toMatchObject({ unpowered: 1, charging: 0 });
    });
  });

  describe('markers', () => {
    it('a launch flashes for a second and is gone, so the power\'s own look is not covered; the structure keeps its firing light until the sim says the power is done', () => {
      for (const power of ['u2050.Power_Contagion', 'u2050.Power_DroneCloud', 'u2050.Power_Turncoat', 'u2050.Power_Stoke']) {
        tells.fired({ source: 2, power, pos: { x: 10, y: 10 } }, 2, 0);
        tells.update(400, 1, players(), cur());
        expect(tells.last.markers, power).toBe(1);
        expect(tells.stats(), power).toMatchObject({ markerRings: 3, chevrons: 4, markerColumns: 1 });
        tells.update(1000, 2, players(), cur()); // it used to stay for 20 s, or until the power was over
        expect(tells.last.markers, power).toBe(0);
        expect(tells.stats(), power).toMatchObject({ markerRings: 0, chevrons: 0, markerColumns: 0 });
        expect(tells.firing(2), power).toBe(true);
        tells.completed(2, power, 5000);
        expect(tells.firing(2), power).toBe(false);
        tells.update(6000, 3, players(), cur());
      }
    });

    it('a completion for another structure or power leaves the firing light alone', () => {
      tells.fired({ source: 2, power: 'u2050.Power_Contagion', pos: { x: 10, y: 10 } }, 2, 0);
      tells.completed(3, 'u2050.Power_Contagion', 1000);
      tells.completed(2, 'u2050.Power_Blackout', 1000);
      tells.update(5000, 1, players(), cur());
      expect(tells.firing(2)).toBe(true);
    });

    it('the firing light of a power with no end event stops after 20 s, and an end that never came is caught by the safety net', () => {
      tells.fired({ source: 2, power: 'u2050.Power_Stoke', pos: { x: 10, y: 10 } }, 2, 0);
      tells.fired({ source: 3, power: 'u2050.Power_Contagion', pos: { x: 10, y: 10 } }, 2, 0);
      tells.update(NO_END_SIGNAL_MS - 1, 1, players(), cur());
      expect([tells.firing(2), tells.firing(3)]).toEqual([true, true]);
      tells.update(NO_END_SIGNAL_MS, 2, players(), cur());
      expect([tells.firing(2), tells.firing(3)]).toEqual([false, true]);
      tells.update(SAFETY_NET_MS, 3, players(), cur());
      expect(tells.firing(3)).toBe(false);
    });

    it('decoys are never marked for the players they are meant to fool, only for the caster\'s side', () => {
      const army = { source: 2, power: 'u2050.Power_GhostArmy', pos: { x: 10, y: 10 } };
      tells.fired(army, 2, 0); // the viewer is player 1
      tells.update(300, 1, players(), cur());
      expect(tells.last.markerAt).toEqual([]);
      expect(tells.stats()).toMatchObject({ markerRings: 0, chevrons: 0, markerColumns: 0 });
      tells.fired(army, 1, 1000);
      tells.update(1300, 2, players(), cur());
      expect(tells.last.markers).toBe(1);
    });

    describe('a line strike', () => {
      const comet = (id: number, x: number, over: Partial<Pose> = {}): Pose => ({ ...pose(id, 'u2050.StrikeCorridorStriker', 2), x, y: 0, yaw: 0, ...over });
      const press = { source: 2, power: 'u2050.Power_StrikeCorridor', pos: { x: 0, y: 0 } };
      it('its caster sees the strip from the press; it clears behind the last aircraft and ends when that one is past B', () => {
        tells.fired({ ...press, to: { x: 300, y: 0 } }, 2, 0, 100);
        tells.update(1000, 130, players(), cur(comet(5, -2000)));
        const full = tells.stats().lanes;
        expect(full).toBe(30); // ten steps, a floor and two rails each
        expect(tells.stats()).toMatchObject({ markerColumns: 0, markerRings: 2 });
        tells.update(9000, 370, players(), cur(comet(5, 250), comet(6, 200), comet(7, 150))); // three have set off: behind the last is over
        expect(tells.stats().lanes).toBe(18); // the six steps from 135 on
        tells.update(10000, 400, players(), cur(comet(5, 500), comet(6, 400), comet(7, 310)));
        tells.update(10600, 418, players(), cur(comet(5, 700)));
        expect(tells.last.markers).toBe(0);
        expect(tells.stats().lanes).toBe(0);
      });
      it('an enemy sees the ring at A, and the lane only once an aircraft on that track is in view', () => {
        tells.fired(press, 2, 0, 100);
        tells.update(1000, 130, players(), cur());
        expect(tells.stats()).toMatchObject({ lanes: 0, markerRings: 3 });
        tells.update(1100, 133, players(), cur(comet(5, -800, { y: 300 }))); // a strike somewhere else
        expect(tells.stats().lanes).toBe(0);
        tells.update(1200, 136, players(), cur(comet(5, -800, { masked: true })));
        expect(tells.stats().lanes).toBe(0);
        tells.update(1300, 139, players(), cur(comet(5, -800)));
        expect(tells.stats().lanes).toBeGreaterThan(30);
        expect(tells.stats().markerRings).toBe(1); // where it ends is not told
        tells.update(8000, 340, players(), cur()); // they were seen, and are gone
        tells.update(8600, 358, players(), cur());
        expect(tells.last.markers).toBe(0);
      });
    });

    it('the Lance marker holds the fired point while arming, follows the live beam point, and ends when the status leaves firing/postfire', () => {
      tells.fired({ source: 1, power: LANCE, pos: { x: 400, y: 300 } }, 1, 0);
      tells.update(500, 1, players([], [uplink(1, 'charging', { x: 7, y: 7 })]), cur(lance));
      expect(tells.last.markerAt).toEqual([{ source: 1, x: 400, y: 300 }]);
      tells.update(9000, 2, players([], [uplink(1, 'readyToFire', { x: 7, y: 7 })]), cur(lance));
      expect(tells.last.markerAt).toEqual([{ source: 1, x: 400, y: 300 }]);
      tells.update(10000, 3, players([], [uplink(1, 'firing', { x: 450, y: 320, beam: true })]), cur(lance));
      expect(tells.last.markerAt).toEqual([{ source: 1, x: 450, y: 320 }]);
      tells.update(25000, 4, players([], [uplink(1, 'firing', { x: 520, y: 340, beam: true })]), cur(lance)); // well past the old fixed 12.5 s
      expect(tells.last.markerAt).toEqual([{ source: 1, x: 520, y: 340 }]);
      tells.update(26000, 5, players([], [uplink(1, 'postfire', { x: 530, y: 345, beam: true })]), cur(lance));
      expect(tells.last.markerAt).toEqual([{ source: 1, x: 530, y: 345 }]);
      tells.update(27000, 6, players([], [uplink(1, 'packing', { x: 530, y: 345 })]), cur(lance));
      expect(tells.last.markers).toBe(1); // fading
      tells.update(27350, 7, players([], [uplink(1, 'packing', { x: 530, y: 345 })]), cur(lance));
      expect(tells.last.markers).toBe(1);
      tells.update(27600, 8, players([], [uplink(1, 'packing', { x: 530, y: 345 })]), cur(lance));
      expect(tells.last.markers).toBe(0);
      expect(tells.firing(1)).toBe(false);
    });

    it('the Lance marker is gone when its cannon is gone, and an order that never starts is given up after the grace time', () => {
      tells.fired({ source: 1, power: LANCE, pos: { x: 400, y: 300 } }, 1, 0);
      tells.update(1000, 1, players([], [uplink(1, 'charging')]), cur(lance));
      tells.update(2000, 2, players(), cur());
      tells.update(2700, 3, players(), cur());
      expect(tells.last.markers).toBe(0);
      tells.fired({ source: 1, power: LANCE, pos: { x: 400, y: 300 } }, 1, 10000);
      tells.update(10000 + UPLINK_GRACE_MS, 4, players([], [uplink(1, 'idle')]), cur(lance));
      expect(tells.last.markers).toBe(1);
      tells.update(10000 + UPLINK_GRACE_MS + 1, 5, players([], [uplink(1, 'idle')]), cur(lance));
      tells.update(10000 + UPLINK_GRACE_MS + 800, 6, players([], [uplink(1, 'idle')]), cur(lance));
      expect(tells.last.markers).toBe(0);
    });
  });

  describe('the Orbital Lance beam', () => {
    it('is drawn at the live point and only while the sim says the beam is down, not on the status', () => {
      // firing with the beam still travelling: no beam. packing with the beam flag still up (the last frames): a beam.
      tells.update(1000, 1, players([timer(1)], [uplink(1, 'firing', { x: 100, y: 200, beam: false })]), cur(lance));
      expect(tells.last.beams).toBe(0);
      tells.update(1100, 2, players([timer(1)], [uplink(1, 'packing', { x: 100, y: 200, beam: true })]), cur(lance));
      tells.update(3200, 3, players([timer(1)], [uplink(1, 'packing', { x: 100, y: 200, beam: true })]), cur(lance));
      expect(tells.last.beams).toBe(1);
      expect(tells.last.beamAt).toEqual([{ source: 1, x: 100, y: 200 }]);
      // ... and with the beam gone it is gone, however long the status says packing
      tells.update(3300, 4, players([timer(1)], [uplink(1, 'packing', { x: 100, y: 200, beam: false })]), cur(lance));
      expect(tells.last.beams).toBe(0);
    });

    it('follows the beam point as the sim moves it, and an enemy\'s beam is drawn the same', () => {
      const block = (x: number, y: number) => players([timer(1)], [uplink(1, 'firing', { x, y, beam: true })]);
      tells.update(1000, 1, block(100, 200), cur({ ...lance, owner: 2 }));
      tells.update(4000, 2, block(100, 200), cur({ ...lance, owner: 2 }));
      expect(tells.last.beamAt).toEqual([{ source: 1, x: 100, y: 200 }]);
      tells.update(4100, 3, block(160, 260), cur({ ...lance, owner: 2 }));
      expect(tells.last.beamAt).toEqual([{ source: 1, x: 160, y: 260 }]);
      expect(tells.stats().markerColumns).toBe(1);
      // the drawn column itself (world x, -sim y), not just the bookkeeping
      const col = (tells as unknown as { markerColumns: { translation(i: number): ArrayLike<number> } }).markerColumns.translation(0);
      expect([col[0], col[2]]).toEqual([160, -260]);
    });

    it('widens over the module\'s time from when it comes down, and narrows through postfire', () => {
      const at = (ms: number, status: UplinkRow['status']) => { tells.update(ms, ms, players([timer(1)], [uplink(1, status, { x: 5, y: 5, beam: true })]), cur(lance)); return tells.last.beamWidth; };
      expect(at(1000, 'firing')).toBe(0);
      expect(at(2000, 'firing')).toBeCloseTo(0.5);
      expect(at(6000, 'firing')).toBe(1);
      expect(at(6000, 'postfire')).toBe(1);
      expect(at(7000, 'postfire')).toBeCloseTo(0.5);
      expect(at(8000, 'postfire')).toBe(0);
      expect(tells.last.beams).toBe(0);
      // the status moves on to packing while the beam flag is still up: it stays narrowed, it does not widen again
      expect(at(8100, 'packing')).toBe(0);
      expect(tells.last.beams).toBe(0);
      // a new shot (the beam went down in between) widens from nothing again
      tells.update(9000, 9000, players([timer(1)], [uplink(1, 'readyToFire', { x: 5, y: 5, beam: false })]), cur(lance));
      expect(at(9500, 'firing')).toBe(0);
      expect(at(10500, 'firing')).toBeCloseTo(0.5);
    });
  });

  it('costs no per-object GPU objects: a fixed set of meshes and materials however many structures and markers', () => {
    const meshes = scene.meshes.length;
    const mats = scene.materials.length;
    const rows = players([1, 2, 3, 4, 5, 6].map((id) => timer(id, { readyTick: 50, percent: 100 })), [1, 2, 3].map((id) => uplink(id, 'firing', { x: id * 10, y: 10, beam: true })));
    for (let k = 0; k < 5; k++) tells.fired({ source: k + 10, power: 'u2050.Power_DroneCloud', pos: { x: k * 10, y: 0 } }, 1, 0);
    tells.update(100, 100, rows, cur(...[1, 2, 3, 4, 5, 6].map((id) => pose(id, 'u2050.OrbitalLance', 1))));
    tells.update(4000, 101, rows, cur(...[1, 2, 3, 4, 5, 6].map((id) => pose(id, 'u2050.OrbitalLance', 1))));
    expect(tells.last.structures).toBe(6);
    expect(tells.last.beams).toBe(3);
    expect(scene.meshes.length).toBe(meshes);
    expect(scene.materials.length).toBe(mats);
    expect(scene.textures.length).toBe(0);
  });
});

describe('RabbleCrowd on a scene', () => {
  let engine: NullEngine;
  let scene: Scene;
  let hidden: number[];
  let crowd: RabbleCrowd;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    hidden = [];
    crowd = new RabbleCrowd(scene, { heightAt: () => () => 0, ownerHex: () => '#3366ff', isMob: (t) => t === 'u2050.Rabble', hideBody: (id) => hidden.push(id) });
  });
  afterEach(() => { crowd.dispose(); scene.dispose(); engine.dispose(); });
  const mob = (id: number, over: Partial<Pose> = {}): Pose => pose(id, 'u2050.Rabble', 1, over);
  const cur = (...ps: Pose[]): Map<number, Pose> => new Map(ps.map((p) => [p.id, p]));

  it('a mob draws a crowd of figures in place of its own body; other units draw none', () => {
    crowd.update(0, cur(mob(1), pose(2, 'u2050.Hauler', 1)));
    expect(crowd.last).toMatchObject({ mobs: 1, figures: CROWD_FULL });
    expect(hidden).toEqual([1]);
    const mesh = scene.getMeshByName('crowd-figures');
    expect(mesh?.thinInstanceCount).toBe(CROWD_FULL);
  });

  it('a wounded mob draws fewer figures; a dead, ghost or masked one none', () => {
    crowd.update(0, cur(mob(1, { health: 0.2 })));
    expect(crowd.last.figures).toBe(crowdSize(0.2));
    expect(crowd.last.figures).toBeLessThan(CROWD_FULL);
    for (const over of [{ dead: true }, { ghost: true }, { masked: true }]) { crowd.update(0, cur(mob(1, over))); expect(crowd.last.figures).toBe(0); }
  });

  it('the figures move between frames (the milling is in the instance buffer, not frozen)', () => {
    const xs = (): number[] => Array.from({ length: crowd.figures.count }, (_, i) => crowd.figures.translation(i)[0]);
    crowd.update(0, cur(mob(1)));
    const first = xs();
    crowd.update(400, cur(mob(1)));
    const second = xs();
    expect(first.length).toBe(CROWD_FULL);
    expect(second).not.toEqual(first);
  });

  it('the whole scene is capped, and the cost is two meshes and one material however many mobs', () => {
    const meshes = scene.meshes.length;
    const mats = scene.materials.length;
    crowd.update(0, cur(...Array.from({ length: 80 }, (_, i) => mob(i + 1))));
    expect(crowd.last.figures).toBeLessThanOrEqual(CROWD_CAP);
    expect(scene.meshes.length).toBe(meshes);
    expect(scene.materials.length).toBe(mats);
    expect(scene.textures.length).toBe(0);
  });
});
