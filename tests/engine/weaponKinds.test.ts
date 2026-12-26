// 2050 weapon looks: every weapon of the 2050 ruleset has a kind, the kind has its own fire and impact FX (not the one white line every weapon drew), and a shot leaves the unit's MUZZLE node
// (docs/client/look-generic.md "Weapon looks"). The dispatcher and player here are the real ones; only the model's nodes are a table.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FxListsV0, FxNuggetV0, ObjectFxV0, ParticlesV0 } from '@threat-command/packs';
import { validateFxLists, validateObjectFx } from '@threat-command/packs';
import { createFxDispatcher, createFxManager, createFxPlayer } from '@threat-command/client/fx/index';
import type { FxDocs } from '@threat-command/client/fx/index';
import type { BonePoint, LookEvent, LookPose } from '@threat-command/client/look/contracts';
import { context, pose } from '../../packages/client/tests/fixtures/lookA';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const json = <T>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as T;

const particles = json<ParticlesV0>('content/packs/engine-generic/fx/particles.json');
const lists = json<FxListsV0>('content/packs/engine-generic/fx/fxlists.json');
const objects = json<ObjectFxV0>('content/packs/engine-generic/fx/objects.json');
const kinds = json<{ kinds: string[]; weapons: Record<string, string> }>('content/packs/engine-generic/weapon-kinds.json');
const ruleset = json<{ entries: { id: string }[] }>('content/packs/u2050-rules/rules/weapons.json');

const list = (id: string): FxListsV0['lists'][number] => {
  const l = lists.lists.find((x) => x.id === id);
  if (l === undefined) throw new Error(`no FX list ${id}`);
  return l;
};
const weaponRow = (id: string): ObjectFxV0['weapons'][number] => {
  const w = objects.weapons.find((x) => x.weapon === id);
  if (w === undefined) throw new Error(`no weapon row ${id}`);
  return w;
};
const tracers = (id: string): Extract<FxNuggetV0, { type: 'tracer' }>[] => list(id).nuggets.filter((n): n is Extract<FxNuggetV0, { type: 'tracer' }> => n.type === 'tracer');
const fireOf = (weapon: string): string => weaponRow(weapon).fireFx.regular as string;

describe('the weapon-kind table', () => {
  it('names a kind for every weapon of the 2050 ruleset, and no other weapon', () => {
    const ids = ruleset.entries.map((e) => e.id).sort();
    expect(ids.length).toBeGreaterThanOrEqual(21);
    expect(Object.keys(kinds.weapons).sort()).toEqual(ids);
    for (const kind of Object.values(kinds.weapons)) expect(kinds.kinds).toContain(kind);
    for (const kind of kinds.kinds) expect(Object.values(kinds.weapons), kind).toContain(kind);
  });

  it('gives every weapon its own row, valid documents, and fire and impact lists that exist and name only systems of the pack', () => {
    expect(validateObjectFx(objects).ok).toBe(true);
    expect(validateFxLists(lists).ok).toBe(true);
    const systems = new Set(particles.systems.map((s) => s.id));
    for (const id of Object.keys(kinds.weapons)) {
      const w = weaponRow(id);
      for (const name of [w.fireFx.regular, w.projectileDetonationFx.regular]) {
        const l = list(name as string);
        expect(l.nuggets.length, name as string).toBeGreaterThan(0);
        for (const n of l.nuggets) {
          if (n.type === 'particles') expect(systems.has(n.system), `${name}: ${n.system}`).toBe(true);
          if (n.type === 'tracer' && n.trail) expect(systems.has(n.trail), `${name}: trail ${n.trail}`).toBe(true);
        }
      }
    }
  });
});

describe('each kind looks like itself', () => {
  it('no 2050 weapon draws the old shared fire list, and the kinds do not share one', () => {
    const fires = Object.keys(kinds.weapons).map(fireOf);
    expect(fires.every((f) => f !== 'gen.fx.Fire')).toBe(true);
    // one list per kind, plus the capturable cannon's own (`gen.fx.Fire.Siege`, `gen.fx.Hit.Siege`: artillery by kind, a landmark's shot by look)
    expect(new Set(fires).size).toBe(kinds.kinds.length + 1);
    const hits = Object.keys(kinds.weapons).map((w) => weaponRow(w).projectileDetonationFx.regular);
    expect(new Set(hits).size).toBe(kinds.kinds.length + 1);
    expect(fireOf('u2050.Weapon_ObjMisfireShell')).toBe('gen.fx.Fire.Siege');
    expect(weaponRow('u2050.Weapon_ObjAccurateShell').projectileDetonationFx.regular).toBe('gen.fx.Hit.Siege');
  });

  it('guns fire tracers; machine guns more than one; a sniper one that is thin and fast', () => {
    for (const w of ['u2050.Weapon_ConscriptRifle', 'u2050.Weapon_NomadCarbine', 'u2050.Weapon_HeroRifle']) expect(tracers(fireOf(w)).length, w).toBe(1);
    expect(tracers(fireOf('u2050.Weapon_DroneGun')).length).toBe(2);
    for (const weapon of ['u2050.Weapon_SpindleRifle', 'u2050.Weapon_SpindleHighDraw']) {
      expect(kinds.weapons[weapon], weapon).toBe('sniper');
      expect(fireOf(weapon), weapon).toBe('gen.fx.Fire.Sniper');
      expect(weaponRow(weapon).projectileDetonationFx.regular, weapon).toBe('gen.fx.Hit.Sniper');
    }
    const sniper = tracers(fireOf('u2050.Weapon_NeedleRifle'))[0] as ReturnType<typeof tracers>[number];
    const rifle = tracers(fireOf('u2050.Weapon_ConscriptRifle'))[0] as ReturnType<typeof tracers>[number];
    expect(sniper.speed).toBeGreaterThan(rifle.speed);
    expect(sniper.length).toBeGreaterThan(rifle.length);
    expect(sniper.width).toBeLessThan(rifle.width);
  });

  it('a cannon shell is fatter and slower than a bullet', () => {
    const shell = tracers(fireOf('u2050.Weapon_CasemateGun'))[0] as ReturnType<typeof tracers>[number];
    const bullet = tracers(fireOf('u2050.Weapon_ConscriptRifle'))[0] as ReturnType<typeof tracers>[number];
    expect(shell.width).toBeGreaterThan(bullet.width * 2);
    expect(shell.speed).toBeLessThan(bullet.speed);
  });

  it('rockets and missiles fly with a smoke trail; guns do not', () => {
    for (const w of ['u2050.Weapon_NestRockets', 'u2050.Weapon_GunshipRocket', 'u2050.Weapon_CapacitorMissile', 'u2050.Weapon_ShrikeMissile', 'u2050.Weapon_AaMissile']) {
      const t = tracers(fireOf(w));
      expect(t.length, w).toBe(1);
      expect(t[0]?.trail, w).toMatch(/^gen\.TrailPuff/);
    }
    for (const w of ['u2050.Weapon_ConscriptRifle', 'u2050.Weapon_CasemateGun', 'u2050.Weapon_Coilgun', 'u2050.Weapon_DroneGun']) for (const t of tracers(fireOf(w))) expect(t.trail ?? null, w).toBeNull();
    expect(tracers(fireOf('u2050.Weapon_NestRockets'))[0]?.trail).not.toBe(tracers(fireOf('u2050.Weapon_CapacitorMissile'))[0]?.trail);
  });

  it('artillery shells arc and trail; nothing else arcs', () => {
    // Both states of the map cannon fire the same long-range explosive shell; only the rules' scatter and cadence differ.
    // K11: the Ember's burning ground and the Siege Gun's shell are artillery too (weapon-kinds.json)
    const ARTILLERY = ['u2050.Weapon_Artillery', 'u2050.Weapon_EmberBurningGround', 'u2050.Weapon_HeavyArtillery', 'u2050.Weapon_ObjAccurateShell', 'u2050.Weapon_ObjMisfireShell', 'u2050.Weapon_SiegeGun', 'u2050.Weapon_SiegeShell', 'u2050.Weapon_TapCannon'];
    expect(Object.keys(kinds.weapons).filter((w) => kinds.weapons[w] === 'artillery').sort()).toEqual(ARTILLERY);
    for (const w of ARTILLERY) {
      const t = tracers(fireOf(w))[0];
      expect(t?.arc ?? 0, w).toBeGreaterThan(0.1);
      expect(t?.trail, w).toBeTruthy();
    }
    for (const w of Object.keys(kinds.weapons)) if (!ARTILLERY.includes(w)) for (const t of tracers(fireOf(w))) expect(t.arc ?? 0, w).toBe(0);
  });

  it('a railgun slug is straight and very fast: no arc, no curve, 100 units a tick, a long thin streak, and a fading line along its path (the Sabre\'s coilgun and the Rail Battery)', () => {
    const rail = Object.keys(kinds.weapons).filter((w) => kinds.weapons[w] === 'rail').sort();
    expect(rail).toEqual(['u2050.Weapon_Coilgun', 'u2050.Weapon_RailBattery']);
    for (const w of rail) {
      const t = tracers(fireOf(w));
      const slug = t.find((x) => x.look === 'bolt') as ReturnType<typeof tracers>[number];
      expect(slug.speed, w).toBeGreaterThanOrEqual(100);
      expect(slug.length, w).toBeGreaterThanOrEqual(50);
      expect(slug.width, w).toBeLessThanOrEqual(2.5);
      for (const x of t) { expect(x.arc ?? 0, w).toBe(0); expect(x.curve ?? 0, w).toBe(0); expect(x.trail ?? null, w).toBeNull(); }
      const line = t.find((x) => x.look === 'beam') as ReturnType<typeof tracers>[number];
      expect(line.decayAt, w).toBeGreaterThan(3);
      expect(line.color[2], w).toBeGreaterThan(line.color[0]);
    }
  });

  it('a laser is a bright beam: two overlapping blue-white ribbons that span the range at once, and a blue impact', () => {
    const t = tracers(fireOf('u2050.Weapon_SentinelLance'));
    expect(t.length).toBe(2);
    for (const r of t) { expect(r.speed).toBeGreaterThanOrEqual(200); expect(r.length).toBeGreaterThanOrEqual(200); expect(r.decayAt).toBeGreaterThan(1); expect(r.color[2]).toBeGreaterThan(r.color[0]); }
    expect(Math.max(...t.map((r) => r.width))).toBeGreaterThan(Math.min(...t.map((r) => r.width)) * 2);
    expect(list(weaponRow('u2050.Weapon_SentinelLance').projectileDetonationFx.regular as string).nuggets.some((n) => n.type === 'particles' && /Blue/.test(n.system))).toBe(true);
  });

  it('flak bursts in the air: a flak flash and smoke at the target', () => {
    const hit = list(weaponRow('u2050.Weapon_AaGun').projectileDetonationFx.regular as string);
    const used = hit.nuggets.flatMap((n) => (n.type === 'particles' ? [n.system] : []));
    expect(used).toEqual(expect.arrayContaining(['gen.FlakFlash', 'gen.FlakSmoke']));
  });

  it('muzzle flashes and impacts are sized to the weapon: a rifle small, a cannon bigger, artillery biggest', () => {
    const size = (name: string): number => (particles.systems.find((s) => s.id === name) as ParticlesV0['systems'][number]).size[1];
    const flash = (w: string): number => {
      const n = list(fireOf(w)).nuggets.find((x) => x.type === 'particles' && /^gen\.MuzzleFlash/.test(x.system));
      return n?.type === 'particles' ? size(n.system) : 0;
    };
    expect(flash('u2050.Weapon_ConscriptRifle')).toBeGreaterThan(0);
    expect(flash('u2050.Weapon_CasemateGun')).toBeGreaterThan(flash('u2050.Weapon_ConscriptRifle') * 1.5);
    expect(flash('u2050.Weapon_Artillery')).toBeGreaterThan(flash('u2050.Weapon_CasemateGun') * 1.5);
    expect(list(weaponRow('u2050.Weapon_NestRockets').projectileDetonationFx.regular as string).nuggets.length).toBeGreaterThan(4);
  });
});

// ---- the shot starts at the muzzle ----------------------------------------------------------------------------------------------------------------------------

const docs: FxDocs = { particles, fxLists: lists, damage: null, objects };

/** A model's nodes by name, located the way the unit layer does it: the name, else the name with 01; `found` says whether a node was there. */
function arena(nodes: Record<number, Record<string, { x: number; y: number; z: number; yaw?: number }>>, origins: Record<number, BonePoint>, derive?: (id: number, bone: string, aim: number | undefined) => { x: number; y: number; z: number } | null) {
  const { ctx, rec } = context();
  ctx.bones = {
    locate(id, bone, out, aim) {
      const o = origins[id];
      if (o === undefined) return null;
      const r = out ?? { x: 0, y: 0, z: 0, yaw: 0 };
      r.x = o.x; r.y = o.y; r.z = o.z; r.yaw = o.yaw;
      if (bone === null) { delete r.found; return r; }
      const table = nodes[id] ?? {};
      const node = table[bone] ?? table[`${bone}01`];
      r.found = node !== undefined;
      if (node !== undefined) { r.x = node.x; r.y = node.y; r.z = node.z; r.yaw = node.yaw ?? o.yaw; }
      else if (derive !== undefined) { const d = derive(id, bone, aim); if (d !== null) { r.x = d.x; r.y = d.y; r.z = d.z; r.derived = 'hull'; } }
      return r;
    },
  };
  const manager = createFxManager(docs, ctx, { maxParticles: 3000 });
  const player = createFxPlayer(docs, manager, ctx);
  const dispatcher = createFxDispatcher(docs, player, manager, ctx);
  const poses: LookPose[] = Object.keys(origins).map((k) => pose(Number(k), { template: 'u2050.Unit', x: (origins[Number(k)] as BonePoint).x, y: (origins[Number(k)] as BonePoint).y }));
  let tick = 0;
  const step = (events: LookEvent[] = []): void => {
    tick++;
    const cur = new Map(poses.map((p) => [p.id, p]));
    dispatcher.frame({ tick, snapshot: { tick, cur, prev: cur, kindsOf: () => ['VEHICLE'] }, events });
    manager.step(tick);
    player.step(tick);
  };
  const fire = (source: number, weapon: string, barrel: number, to = { x: 400, y: 100, z: 5 }): void => {
    step([{ type: 'weaponFired', tick: tick + 1, source, slot: 'primary', weapon, barrel, target: { kind: 'position', pos: to } }]);
  };
  return { rec, manager, player, step, fire, now: () => tick };
}

describe('a shot starts at the unit muzzle', () => {
  const origin = { x: 100, y: 100, z: 0, yaw: 0 };

  it('from the MUZZLE01 node of the model, not the centre of the unit', () => {
    const a = arena({ 1: { MUZZLE01: { x: 117, y: 103, z: 9 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_Coilgun', 0);
    const t = a.player.tracers(a.now(), 0);
    expect(t.length).toBeGreaterThan(0);
    expect(t[0]).toMatchObject({ x0: 117, y0: 103, z0: 9 });
  });

  it('the second barrel fires from MUZZLE02', () => {
    const a = arena({ 1: { MUZZLE01: { x: 117, y: 103, z: 9 }, MUZZLE02: { x: 117, y: 97, z: 9 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_VigilCannon', 1);
    expect(a.player.tracers(a.now(), 0)[0]).toMatchObject({ x0: 117, y0: 97, z0: 9 });
  });

  it('a model with one muzzle and a second barrel in the sim fires from its only muzzle', () => {
    const a = arena({ 1: { MUZZLE01: { x: 117, y: 103, z: 9 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_VigilCannon', 1);
    expect(a.player.tracers(a.now(), 0)[0]).toMatchObject({ x0: 117, y0: 103, z0: 9 });
  });

  it('a turret-mounted muzzle follows the turret: the node the locator returns is where the shot starts, whichever way it points', () => {
    const a = arena({ 1: { MUZZLE01: { x: 100, y: 118, z: 9, yaw: Math.PI / 2 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_ConscriptRifle', 0, { x: 100, y: 300, z: 5 });
    expect(a.player.tracers(a.now(), 0)[0]).toMatchObject({ x0: 100, y0: 118, z0: 9 });
  });

  it('a model with no muzzle node fires from its front, not its centre', () => {
    const a = arena({}, { 1: { x: 100, y: 100, z: 0, yaw: Math.PI / 2 } });
    a.step();
    a.fire(1, 'u2050.Weapon_ConscriptRifle', 0, { x: 100, y: 300, z: 5 });
    const t = a.player.tracers(a.now(), 0)[0] as { x0: number; y0: number; z0: number };
    expect(t.x0).toBeCloseTo(100, 5);
    expect(t.y0).toBeGreaterThan(103); // ahead (the heading is +y)
    expect(t.z0).toBeGreaterThan(2);
  });

  it('a model with no muzzle node whose locator works one out from its geometry fires from that point, with no fixed step added (2050 audit #12)', () => {
    const aims: (number | undefined)[] = [];
    const a = arena({}, { 1: { x: 100, y: 100, z: 0, yaw: 0 } }, (_id, _bone, aim) => { aims.push(aim); return { x: 168, y: 100, z: 9 }; });
    a.step();
    a.fire(1, 'u2050.Weapon_ConscriptRifle', 0, { x: 400, y: 100, z: 5 });
    expect(a.player.tracers(a.now(), 0)[0]).toMatchObject({ x0: 168, y0: 100, z0: 9 }); // not 168 + 5 forward, 9 + 6 up
    // the locator was told the weapon points at its target: the bearing from the shooter, here due east
    expect(aims.length).toBeGreaterThan(0);
    expect(aims[0]).toBeCloseTo(0, 6);
  });

  it('the aim handed to the locator is the bearing to the target, whichever way it lies', () => {
    const aims: (number | undefined)[] = [];
    const a = arena({}, { 1: { x: 100, y: 100, z: 0, yaw: 0 } }, (_id, _bone, aim) => { aims.push(aim); return { x: 100, y: 130, z: 9 }; });
    a.step();
    a.fire(1, 'u2050.Weapon_ConscriptRifle', 0, { x: 100, y: 400, z: 5 });
    expect(aims[0]).toBeCloseTo(Math.PI / 2, 6);
  });

  it('the muzzle flash and the back-blast are made at the muzzle too', () => {
    const a = arena({ 1: { MUZZLE01: { x: 140, y: 100, z: 9 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_NestRockets', 0);
    expect(a.manager.stats.created).toBeGreaterThanOrEqual(2);
    expect(a.rec.lights[0]).toMatchObject({ x: 140, y: 100, z: 9 });
  });
});

describe('what flies', () => {
  const origin = { x: 100, y: 100, z: 0, yaw: 0 };

  it('a rocket leaves a puff of smoke at its head every tick until it lands', () => {
    const a = arena({ 1: { MUZZLE01: { x: 110, y: 100, z: 8 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_NestRockets', 0, { x: 310, y: 100, z: 5 });
    const made = a.manager.stats.created;
    a.step(); a.step(); a.step();
    expect(a.manager.stats.created - made).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 60; i++) a.step();
    const landed = a.manager.stats.created;
    a.step(); a.step();
    expect(a.manager.stats.created).toBe(landed);
  });

  it('a bullet leaves no trail', () => {
    const a = arena({ 1: { MUZZLE01: { x: 110, y: 100, z: 8 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_ConscriptRifle', 0, { x: 190, y: 100, z: 5 });
    const made = a.manager.stats.created;
    a.step(); a.step(); a.step();
    expect(a.manager.stats.created).toBe(made);
  });

  it('an artillery shell climbs and comes down: the middle of its flight is higher than either end', () => {
    const a = arena({ 1: { MUZZLE01: { x: 110, y: 100, z: 8 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_Artillery', 0, { x: 410, y: 100, z: 0 });
    // the flight is 300 units at 7 a tick; at tick 21 the head is at 147 units, about half way
    let highest = 0;
    for (let i = 0; i < 45; i++) {
      a.step();
      for (const seg of a.player.tracers(a.now(), 0)) highest = Math.max(highest, seg.z1);
    }
    expect(highest).toBeGreaterThan(8 + 40);
    // and it ends on the ground at the target
    const last = a.player.tracers(a.now(), 0);
    if (last.length > 0) expect(Math.min(...last.map((s) => s.z1))).toBeLessThan(40);
  });

  it('a laser beam is one long straight ribbon from the muzzle to the target within a tick or two', () => {
    const a = arena({ 1: { MUZZLE01: { x: 110, y: 100, z: 8 } } }, { 1: origin });
    a.step();
    a.fire(1, 'u2050.Weapon_SentinelLance', 0, { x: 250, y: 100, z: 8 });
    a.step();
    const t = a.player.tracers(a.now(), 0);
    expect(t.length).toBe(2);
    for (const r of t) { expect(r.x0).toBeCloseTo(110, 3); expect(r.x1).toBeCloseTo(250, 3); }
  });

  it('a weapon the table does not know still draws the generic fire list', () => {
    const a = arena({ 1: { MUZZLE01: { x: 110, y: 100, z: 8 } } }, { 1: origin });
    a.step();
    a.fire(1, 'zh.SomeGun', 0);
    expect(a.player.tracers(a.now(), 0).length).toBe(1);
  });
});
