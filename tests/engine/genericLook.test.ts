// The engine-generic look (WP-4D, docs/plans/two-paths.md TP4): a 2050 game must look complete without any Zero Hour art. The committed pack (`content/packs/engine-generic`) is checked three
// ways: it equals what `tools/world/make-generic-look.ts` writes; its documents are valid and every name in them resolves (no missing texture, system, list or template); and played through
// the real dispatcher and particle manager the events of a battle make particles that are drawn with textures the pack has.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import type { DamageFxV0, EnvironmentV0, FxListsV0, ObjectFxV0, ParticlesV0, WaterSettingsV0 } from '@threat-command/packs';
import { validateDamageFx, validateEnvironment, validateFxLists, validateObjectFx, validateParticles, validateWaterSettings } from '@threat-command/packs';
import { createFxDispatcher, createFxManager, createFxPlayer } from '@threat-command/client/fx/index';
import type { FxDocs } from '@threat-command/client/fx/index';
import type { LookEvent, LookPose } from '@threat-command/client/look/contracts';
import { buildGenericLook } from '../../tools/world/make-generic-look';
import { context, pose } from '../../packages/client/tests/fixtures/lookA';

const PACK = join(fileURLToPath(new URL('../../', import.meta.url)), 'content/packs/engine-generic');
/** A PNG compared by its pixels: the generator's level-9 deflate output differs between zlib builds (Windows, Linux, macOS), the pixels do not. Every other file (the sky glb embeds a stored, uncompressed PNG) is compared byte for byte. */
async function canon(path: string, b: Uint8Array): Promise<Buffer> {
  if (!path.endsWith('.png')) return Buffer.from(b);
  const img = await decodePng(new Uint8Array(b));
  return Buffer.concat([Buffer.from(`${img.width}x${img.height}:`), Buffer.from(img.data)]);
}
const read = (p: string): Buffer => readFileSync(join(PACK, p));
const json = <T>(p: string): T => JSON.parse(read(p).toString('utf8')) as T;

const particles = json<ParticlesV0>('fx/particles.json');
const lists = json<FxListsV0>('fx/fxlists.json');
const damage = json<DamageFxV0>('fx/damage.json');
const objects = json<ObjectFxV0>('fx/objects.json');
const env = json<EnvironmentV0>('environment.json');
const water = json<WaterSettingsV0>('water.json');

describe('the committed pack', () => {
  it('equals what the generator writes (rerun `npx tsx tools/world/make-generic-look.ts` after changing it)', async () => {
    const made = buildGenericLook();
    expect(Object.keys(made).length).toBeGreaterThan(20);
    for (const [path, data] of Object.entries(made)) {
      expect(existsSync(join(PACK, path)), path).toBe(true);
      expect(Buffer.compare(await canon(path, read(path)), await canon(path, typeof data === 'string' ? Buffer.from(data) : data)), path).toBe(0);
    }
  });

  it('has valid documents', () => {
    expect(validateParticles(particles).ok).toBe(true);
    expect(validateFxLists(lists).ok).toBe(true);
    expect(validateDamageFx(damage).ok).toBe(true);
    expect(validateObjectFx(objects).ok).toBe(true);
    expect(validateEnvironment(env).ok).toBe(true);
    expect(validateWaterSettings(water).ok).toBe(true);
  });

  it('names nothing it does not have: textures decode, systems, lists and templates exist', async () => {
    const systemIds = new Set(particles.systems.map((s) => s.id.toLowerCase()));
    const listIds = new Set(lists.lists.map((l) => l.id.toLowerCase()));
    const paths = new Set<string>();
    for (const s of particles.systems) {
      expect(s.texture, `${s.id} has a texture`).not.toBeNull();
      paths.add(s.texture as string);
    }
    for (const l of lists.lists) for (const n of l.nuggets) {
      if (n.type === 'particles') expect(systemIds.has(n.system.toLowerCase()), `${l.id} -> ${n.system}`).toBe(true);
      if (n.type === 'fxAtBone') expect(listIds.has(n.fx.toLowerCase()), `${l.id} -> ${n.fx}`).toBe(true);
    }
    const templates = new Set(damage.templates.map((t) => t.id.toLowerCase()));
    const fxNames = (v: Record<string, string | null>): (string | null)[] => Object.values(v);
    for (const w of objects.weapons) {
      for (const n of [...fxNames(w.fireFx), ...fxNames(w.projectileDetonationFx)]) if (n !== null) expect(listIds.has(n.toLowerCase()), `${w.weapon} -> ${n}`).toBe(true);
      for (const n of fxNames(w.projectileExhaust)) if (n !== null) expect(systemIds.has(n.toLowerCase()), `${w.weapon} exhaust -> ${n}`).toBe(true);
    }
    for (const o of objects.objects) {
      const named = [...o.die.map((d) => d.fx), ...o.slowDeath.flatMap((m) => [...m.initial, ...m.midpoint, ...m.final])];
      for (const n of named) expect(listIds.has(n.toLowerCase()), `${o.object} -> ${n}`).toBe(true);
      for (const t of o.transitions) for (const e of t.effects) expect((e.kind === 'particles' ? systemIds : listIds).has(e.name.toLowerCase()), `${o.object} -> ${e.name}`).toBe(true);
      for (const d of o.damageFx) expect(templates.has(d.template.toLowerCase()), `${o.object} -> ${d.template}`).toBe(true);
    }
    for (const t of damage.templates) for (const r of t.rows) for (const n of [r.majorFx, r.minorFx]) if (n !== null) expect(listIds.has(n.toLowerCase()), `${t.id} -> ${n}`).toBe(true);
    for (const p of [env.clouds.texture, env.lightMap.texture, env.water.bubbles, env.water.noise, env.water.alphaEdge, water.sets.morning.waterTexture, 'terrain/macro.png', 'textures/exscorch01.png']) if (p !== null) paths.add(p);
    expect(paths.size).toBeGreaterThan(8);
    for (const p of paths) {
      expect(existsSync(join(PACK, p)), p).toBe(true);
      const img = await decodePng(new Uint8Array(read(p)));
      expect(img.width, p).toBeGreaterThanOrEqual(64);
    }
  });

  it('has the sky model: a glb of four faces (no lid) with its image inside, named by the environment document', () => {
    expect(env.skyBox).toMatchObject({ enabled: true, model: 'models/generic-sky.glb' });
    const glb = read('models/generic-sky.glb');
    expect(glb.readUInt32LE(0)).toBe(0x46546c67);
    expect(glb.readUInt32LE(8)).toBe(glb.length);
    const jsonLen = glb.readUInt32LE(12);
    const doc = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8')) as { accessors: { count: number }[]; images: { bufferView: number }[] };
    expect(doc.accessors[2]?.count).toBe(4 * 6);
    expect(doc.images).toHaveLength(1);
  });

  it('covers every effect a 2050 game needs: muzzle flash, impact, explosions of three sizes, smoke, unit death, building fire and damage, tracer, projectile trail', () => {
    const ids = new Set(lists.lists.map((l) => l.id));
    for (const id of ['gen.fx.MuzzleFlash', 'gen.fx.Impact', 'gen.fx.ExplosionSmall', 'gen.fx.ExplosionMedium', 'gen.fx.ExplosionLarge', 'gen.fx.DeathInfantry', 'gen.fx.Tracer', 'gen.fx.DamageBurst', 'gen.fx.CollapseFinal']) expect(ids.has(id), id).toBe(true);
    const systems = new Set(particles.systems.map((s) => s.id));
    for (const id of ['gen.ExplosionSmallSmoke', 'gen.ExplosionMediumSmoke', 'gen.ExplosionLargeSmoke', 'gen.DamageSmoke', 'gen.FireLoop', 'gen.SmokeTrail']) expect(systems.has(id), id).toBe(true);
    const structure = objects.objects.find((o) => o.object === 'kind:structure');
    expect(structure?.slowDeath).toHaveLength(1);
    expect(structure?.transitions[0]?.effects.some((e) => e.name === 'gen.FireLoop')).toBe(true);
    expect(objects.weapons[0]?.weapon).toBe('*'); // the default for a weapon with no row of its own; the 2050 weapons have theirs (weaponKinds.test.ts)
  });
});

// ---- played through the real runtime ----------------------------------------------------------------------------------------------------------------------------

const kinds: Record<string, string[]> = { 'u.Hq': ['STRUCTURE'], 'u.Tank': ['VEHICLE'], 'u.Rifle': ['INFANTRY'] };
const docs: FxDocs = { particles, fxLists: lists, damage, objects };

function battle() {
  const bones = new Map([[1, { x: 100, y: 100, z: 0, yaw: 0 }], [2, { x: 300, y: 100, z: 0, yaw: Math.PI }], [3, { x: 200, y: 300, z: 0, yaw: 0 }]]);
  const { ctx, rec } = context({ bones });
  const manager = createFxManager(docs, ctx, { maxParticles: 3000 });
  const player = createFxPlayer(docs, manager, ctx);
  const dispatcher = createFxDispatcher(docs, player, manager, ctx);
  const poses: LookPose[] = [pose(1, { template: 'u.Tank' }), pose(2, { template: 'u.Hq', x: 300 }), pose(3, { template: 'u.Rifle', x: 200, y: 300 })];
  let tick = 0;
  const step = (n: number, events: LookEvent[] = [], ps: LookPose[] = poses): void => {
    for (let i = 0; i < n; i++) {
      tick++;
      const cur = new Map(ps.map((p) => [p.id, p]));
      dispatcher.frame({ tick, snapshot: { tick, cur, prev: cur, kindsOf: (t) => kinds[t] ?? [] }, events: i === 0 ? events : [] });
      manager.step(tick);
      player.step(tick);
    }
  };
  return { rec, manager, player, dispatcher, step, poses, now: () => tick };
}
const drawn = (m: ReturnType<typeof createFxManager>): { texture: string | null; count: number }[] => m.draw(0).map((b) => ({ texture: b.texture, count: b.count }));

describe('played through the dispatcher and the particle manager', () => {
  it('a shot of an unbound weapon makes a muzzle flash and a tracer', () => {
    const b = battle();
    b.step(1);
    b.step(1, [{ type: 'weaponFired', tick: 2, source: 1, slot: 'primary', weapon: 'u.AnyGun', barrel: 0, target: { kind: 'position', pos: { x: 300, y: 100, z: 5 } } }]);
    expect(b.manager.stats.particles).toBeGreaterThan(0);
    expect(b.player.tracers(b.now(), 0).length).toBeGreaterThan(0);
    expect(b.rec.lights.length).toBeGreaterThan(0);
  });

  it('a shell landing makes an impact that is drawn', () => {
    const b = battle();
    b.step(1);
    b.step(1, [{ type: 'weaponDetonated', tick: 2, weapon: 'u.AnyGun', source: 1, pos: { x: 220, y: 120, z: 0 }, veteran: false }]);
    b.step(2);
    expect(drawn(b.manager).reduce((n, d) => n + d.count, 0)).toBeGreaterThan(5);
  });

  it('a structure dying plays its collapse: explosion now, a second at the middle and the big one at the end, with scorch and shake', () => {
    const b = battle();
    b.step(1);
    const before = b.manager.stats.created;
    b.step(1, [{ type: 'objectDied', tick: 2, victim: 2, killer: null, deathType: 'normal' }]);
    expect(b.manager.stats.created - before).toBeGreaterThanOrEqual(8); // flash, fire, smoke, debris and ring systems at once
    b.step(2);
    const live = drawn(b.manager);
    expect(live.length).toBeGreaterThan(2);
    expect(b.rec.decals.counters().scorches).toBeGreaterThan(0);
    const mid = b.manager.stats.created;
    b.step(70);
    expect(b.manager.stats.created).toBeGreaterThan(mid); // the middle phase
    const beforeFinal = b.manager.stats.created;
    b.step(1, [{ type: 'objectDestroyed', tick: b.now() + 1, id: 2 } as LookEvent]);
    expect(b.manager.stats.created - beforeFinal).toBeGreaterThanOrEqual(8); // the final blast
    expect(b.rec.shakes.map((s) => s.kind)).toEqual(['subtle', 'normal']);
  });

  it('a vehicle and a rifleman die with their own sizes of explosion', () => {
    const tank = battle(); tank.step(1);
    tank.step(1, [{ type: 'objectDied', tick: 2, victim: 1, killer: null, deathType: 'normal' }]);
    const rifle = battle(); rifle.step(1);
    rifle.step(1, [{ type: 'objectDied', tick: 2, victim: 3, killer: null, deathType: 'normal' }]);
    expect(tank.manager.stats.created).toBeGreaterThan(rifle.manager.stats.created);
    expect(rifle.manager.stats.created).toBeGreaterThan(0);
  });

  it('a damaged structure smokes and a badly damaged one burns, for as long as the state lasts', () => {
    const b = battle();
    const hq = (cond: string): LookPose => pose(2, { template: 'u.Hq', x: 300, conditions: bitsOf(cond) });
    b.step(1);
    b.step(40, [], [hq('damaged')]);
    const smoke = b.dispatcher.stats.played;
    expect(smoke).toBeGreaterThanOrEqual(0);
    expect(b.manager.stats.systems).toBeGreaterThan(0);
    b.step(40, [], [hq('reallyDamaged')]);
    expect(drawn(b.manager).some((d) => d.texture === 'textures/generic-fire.png' && d.count > 0)).toBe(true);
  });

  it('every bucket drawn has a texture of the pack, and no list or system the events name is unknown', () => {
    const b = battle();
    b.step(1);
    b.step(1, [
      { type: 'weaponFired', tick: 2, source: 1, slot: 'primary', weapon: 'u.AnyGun', barrel: 0, target: { kind: 'object', id: 2 } },
      { type: 'weaponDetonated', tick: 2, weapon: 'u.AnyGun', source: 1, pos: { x: 300, y: 100, z: 0 }, veteran: false },
      { type: 'objectDied', tick: 2, victim: 2, killer: 1, deathType: 'normal' },
      { type: 'objectDied', tick: 2, victim: 3, killer: 1, deathType: 'normal' },
    ]);
    b.step(8);
    const d = drawn(b.manager);
    expect(d.length).toBeGreaterThan(3);
    for (const x of d) { expect(x.texture).not.toBeNull(); expect(existsSync(join(PACK, x.texture as string)), x.texture as string).toBe(true); }
    expect(b.rec.diag).toEqual([]);
  });
});

// ---- the munitions' ground fields (docs/plans/2050-projectiles.md decision 3.6) -------------------------------------------------------------------------------------

describe('the field looks', () => {
  const ARCH = join(fileURLToPath(new URL('../../', import.meta.url)), 'tools/content/archetypes');
  const munitions = (JSON.parse(readFileSync(join(ARCH, 'munitions.json'), 'utf8')) as { entries: Record<string, { role?: string; weapon?: string; lifetimeMs?: number }> }).entries;
  const weapons = (JSON.parse(readFileSync(join(ARCH, 'weapons.json'), 'utf8')) as { entries: Record<string, { radius?: number }> }).entries;
  const fields = json<{ schema: string; sprites: Record<string, string>; fields: { object: string; look: string; radius: number; lifetimeTicks: number }[] }>('fx/fields.json');
  const POWERS = ['cloud', 'blind', 'smoke', 'contagion', 'bore'];

  it('has a row for every field of the munitions: its ruleset id, the radius its weapon burns and its lifetime in ticks', () => {
    const keys = Object.entries(munitions).filter(([, m]) => m.role === 'field').map(([k]) => k);
    expect(keys.length).toBe(9); // K11: the Kiln's fire field and burn field (Firebreak), 7 before
    expect(fields.schema).toBe('gen.field-looks/0');
    const munitionRows = fields.fields.filter((f) => !POWERS.includes(f.look) && f.object !== 'u2050.FirebreakSegment'); // K11: the Firebreak is a power's wall (look 'wall' like the munition's), not a munition
    expect(munitionRows.map((f) => f.object).sort()).toEqual(keys.map(fieldIdOf).sort());
    expect(fields.fields.find((f) => f.object === 'u2050.Field_FireField')).toEqual({ object: 'u2050.Field_FireField', look: 'fire', radius: 25, lifetimeTicks: 105 });
    expect(fields.fields.find((f) => f.object === 'u2050.Field_CorrosivePool')).toEqual({ object: 'u2050.Field_CorrosivePool', look: 'corrosive', radius: 50, lifetimeTicks: 300 });
    expect(fields.fields.find((f) => f.object === 'u2050.Field_Slag')?.look).toBe('heat');
    expect(fields.fields.find((f) => f.object === 'u2050.Field_FireWallSegment')?.look).toBe('wall');
    for (const [k, m] of Object.entries(munitions)) {
      if (m.role !== 'field') continue;
      const row = fields.fields.find((f) => f.object === fieldIdOf(k));
      expect(row?.radius, k).toBe(weapons[m.weapon as string]?.radius);
      // Kiln burning ground comes only from Firestorm, whose fire lasts twice as long (firebreak.headless.test.ts measures it in the sim)
      expect(row?.lifetimeTicks, k).toBe((k === 'kilnBurnField' ? 2 : 1) * msToTicks(m.lifetimeMs as number));
    }
    for (const p of Object.values(fields.sprites)) expect(existsSync(join(PACK, p)), p).toBe(true);
  });

  it('has a row for each FI-7 power field, read from the 2050 rules: its area, its lifetime, and the contagion spread / bore drill time', () => {
    const rows = fields.fields.filter((f) => POWERS.includes(f.look));
    expect(rows.map((f) => [f.object, f.look]).sort()).toEqual([
      ['u2050.BlindSight', 'blind'], ['u2050.ContagionSeed', 'contagion'], ['u2050.DeepBoreTrail', 'bore'], ['u2050.DroneCloudSwarm', 'cloud'], ['u2050.SmokeLineSegment', 'smoke'],
    ]);
    expect(rows.find((f) => f.object === 'u2050.DroneCloudSwarm')).toEqual({ object: 'u2050.DroneCloudSwarm', look: 'cloud', radius: 225, lifetimeTicks: 600 });
    expect(rows.find((f) => f.object === 'u2050.BlindSight')).toEqual({ object: 'u2050.BlindSight', look: 'blind', radius: 200, lifetimeTicks: 300 });
    expect(rows.find((f) => f.object === 'u2050.SmokeLineSegment')).toEqual({ object: 'u2050.SmokeLineSegment', look: 'smoke', radius: 30, lifetimeTicks: 750 });
    expect(rows.find((f) => f.object === 'u2050.ContagionSeed')).toEqual({ object: 'u2050.ContagionSeed', look: 'contagion', radius: 120, lifetimeTicks: 0, spread: 80 }); // 60 before Contagion became the computer virus (superweapons v2)
    expect(rows.find((f) => f.object === 'u2050.DeepBoreTrail')).toEqual({ object: 'u2050.DeepBoreTrail', look: 'bore', radius: 50, lifetimeTicks: 0, drillTicks: 90 });
    expect(fields.sprites).toMatchObject({ glint: 'textures/generic-flash.png', mote: 'textures/generic-debris.png' });
  });

  it('a field that burns out plays no death: its own object row has none, where the `*` row would explode', () => {
    for (const f of fields.fields) {
      const row = objects.objects.find((o) => o.object === f.object);
      expect(row, f.object).toBeDefined();
      expect(row?.die, f.object).toEqual([]);
    }
    const run = (template: string): { created: number; sounds: number } => {
      const bones = new Map([[9, { x: 150, y: 150, z: 0, yaw: 0 }]]);
      const { ctx, rec } = context({ bones });
      const manager = createFxManager(docs, ctx, { maxParticles: 3000 });
      const player = createFxPlayer(docs, manager, ctx);
      const dispatcher = createFxDispatcher(docs, player, manager, ctx);
      const p = pose(9, { template, x: 150, y: 150 });
      const frame = (tick: number, events: LookEvent[], ps: LookPose[]): void => {
        const cur = new Map(ps.map((q) => [q.id, q]));
        dispatcher.frame({ tick, snapshot: { tick, cur, prev: cur, kindsOf: () => [] }, events });
        manager.step(tick);
      };
      frame(1, [], [p]);
      const before = manager.stats.created;
      frame(2, [{ type: 'objectDied', tick: 2, victim: 9, killer: null, deathType: 'normal' }, { type: 'objectDestroyed', tick: 2, id: 9 } as LookEvent], []);
      frame(3, [], []);
      return { created: manager.stats.created - before, sounds: rec.sounds.length };
    };
    expect(run('u2050.Something_Else').created).toBeGreaterThan(0); // the control: under `*` a death explodes
    for (const f of fields.fields) expect(run(f.object), f.object).toEqual({ created: 0, sounds: 0 });
  });
});

import { conditionBit, CONDITION_WORDS } from '@threat-command/packs/sim';
import { fieldIdOf } from '../../tools/content/build-munitions';
import { msToTicks } from '../../packages/sim/src/content/units';
function bitsOf(...names: string[]): Uint32Array {
  const w = new Uint32Array(CONDITION_WORDS);
  for (const n of names) { const bit = conditionBit(n); w[bit >> 5] = ((w[bit >> 5] as number) | (1 << (bit & 31))) >>> 0; }
  return w;
}
