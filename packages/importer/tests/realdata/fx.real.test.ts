// The FX documents on solar.io's stock install (Look milestone WP-A acceptance 1): every particle system, FX list and DamageFX imports, every texture the install has converts, every nugget type is known,
// the references between the documents resolve (but for the few EA's own data leaves dangling), and the consumed lines leave the skin leftovers. Local only; reads the install READ ONLY.
import { validateDamageFx, validateFxLists, validateObjectFx, validateParticles } from '@threat-command/packs';
import type { DamageFxV0, FxListsV0, ObjectFxV0, ParticlesV0 } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GameData } from '../../src/contracts';
import { fsDirectory, zlibDeflate } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { ConversionSession } from '../../src/pipeline/session';
import { openGameData } from '../../src/source/openGameData';
import { buildSkinDoc } from '../../src/skin/docs';
import { writeParticleTextures } from '../../src/skin/fx/particles';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: the FX documents', () => {
  let data: GameData;
  let particles: ParticlesV0;
  let lists: FxListsV0;
  let damage: DamageFxV0;
  let objects: ObjectFxV0;

  // close the roots (and their archive handles) explicitly; a GC-closed FileHandle fails the run
  const roots = [fsDirectory(ZH!), fsDirectory(BASE!)];
  afterAll(async () => {
    await Promise.all(roots.map((r) => r.close()));
  });

  beforeAll(async () => {
    data = await openGameData(roots[0]!, roots[1]!, { profile: 'stock' });
    const ctx = { data, session: null, text: null };
    particles = (await buildSkinDoc(ctx, 'particles')) as ParticlesV0;
    lists = (await buildSkinDoc(ctx, 'fxLists')) as FxListsV0;
    damage = (await buildSkinDoc(ctx, 'damageFx')) as DamageFxV0;
    objects = (await buildSkinDoc(ctx, 'objectFx')) as ObjectFxV0;
  }, 120_000);

  it('imports all 1,087 particle systems, the 431 FX list definitions and the 11 DamageFX, and each document validates', () => {
    expect(particles.systems).toHaveLength(1087);
    // FXList.ini defines FX_GattlingExplosionOneFinal and Nuke_WeaponFX_NukeCannon twice; the later definition replaces the earlier (FXListStore::parseFXListDefinition)
    expect(lists.lists).toHaveLength(429);
    expect(damage.templates).toHaveLength(11);
    for (const [v, doc] of [[validateParticles, particles], [validateFxLists, lists], [validateDamageFx, damage], [validateObjectFx, objects]] as const) expect((v as (d: unknown) => { ok: boolean })(doc).ok).toBe(true);
  });

  it('the mix of the stock systems is the inventory\'s', () => {
    const tally = (f: (s: ParticlesV0['systems'][number]) => string): Record<string, number> => {
      const m: Record<string, number> = {};
      for (const s of particles.systems) m[f(s)] = (m[f(s)] ?? 0) + 1;
      return m;
    };
    expect(tally((s) => s.kind)).toEqual({ particle: 1052, streak: 30, volumeParticle: 4, drawable: 1 });
    expect(tally((s) => s.blend)).toEqual({ additive: 589, alpha: 470, alphaTest: 26, multiply: 1, none: 1 });
    expect(tally((s) => s.velocity.kind)).toMatchObject({ outward: 490, ortho: 405, spherical: 81, cylindrical: 60, hemispherical: 50 });
    expect(tally((s) => s.volume.kind)).toMatchObject({ cylinder: 431, point: 264, sphere: 205, line: 171, box: 15 });
    expect(particles.systems.filter((s) => s.slaveSystem !== null)).toHaveLength(60);
    expect(particles.systems.filter((s) => s.wind.motion === 'pingPong')).toHaveLength(8);
    // 119 name a per-particle attached system; one of those systems (ScudMissleLauncherSmoke) is not in the file, which EA treats as none
    expect(particles.systems.filter((s) => s.attachedSystem !== null)).toHaveLength(118);
  });

  it('every nugget is of a known type and the counts follow the inventory (less the redefined lists and the nuggets that name nothing)', () => {
    const n: Record<string, number> = {};
    for (const l of lists.lists) for (const g of l.nuggets) n[g.type] = (n[g.type] ?? 0) + 1;
    expect(n).toEqual({ particles: 860, sound: 312, viewShake: 139, lightPulse: 65, terrainScorch: 46, tracer: 18, fxAtBone: 5 });
  });

  it('references between the documents resolve, but for what EA\'s own data leaves dangling (reported, not hidden)', () => {
    const sys = new Set(particles.systems.map((s) => s.id.toLowerCase()));
    const fx = new Set(lists.lists.map((l) => l.id.toLowerCase()));
    const noSystem: string[] = [];
    const noFx: string[] = [];
    const s = (n: string | null, where: string): void => { if (n !== null && !sys.has(n.toLowerCase())) noSystem.push(`${where}:${n}`); };
    const f = (n: string | null, where: string): void => { if (n !== null && n.toLowerCase() !== 'none' && !fx.has(n.toLowerCase())) noFx.push(`${where}:${n}`); };
    for (const l of lists.lists) for (const g of l.nuggets) { if (g.type === 'particles') s(g.system, 'nugget'); if (g.type === 'fxAtBone') f(g.fx, 'atBone'); }
    for (const t of damage.templates) for (const r of t.rows) { f(r.majorFx, 'damage'); f(r.minorFx, 'damage'); }
    for (const w of objects.weapons) {
      for (const v of Object.values(w.fireFx)) f(v, 'fire');
      for (const v of Object.values(w.projectileDetonationFx)) f(v, 'detonation');
      for (const v of Object.values(w.projectileExhaust)) s(v, 'exhaust');
    }
    for (const o of objects.objects) {
      for (const d of o.die) f(d.fx, 'die');
      for (const t of o.transitions) for (const e of t.effects) { if (e.kind === 'fx') f(e.name, 'transition'); if (e.kind === 'particles') s(e.name, 'transition'); }
      for (const b of o.bones) for (const e of b.effects) { if (e.kind === 'fx') f(e.name, 'boneFx'); if (e.kind === 'particles') s(e.name, 'boneFx'); }
      for (const pd of o.particleDraws) for (const st of pd.states) for (const b of st.bones) s(b.system, 'draw');
      for (const sd of o.slowDeath) for (const k of ['initial', 'midpoint', 'final'] as const) for (const n of sd[k]) f(n, 'slow');
      if (o.laser !== null) { s(o.laser.muzzleSystem, 'laser'); s(o.laser.targetSystem, 'laser'); }
    }
    expect(noSystem.sort()).toEqual([
      'nugget:BattleMasterTransitionDebrisSmall', 'nugget:BattleMasterTransitionDebrisSmall', 'nugget:BlackFireFieldSmall', 'nugget:BuggyTurretExplosion', 'nugget:CraterDebris', 'nugget:FireFieldSmall',
    ]);
    // a sound named where an FX list goes (DieByFireUSA), and `FX = FINAL` of two PatriotMissileEMP death modules that name no list
    expect(noFx.sort()).toEqual(['slow:DieByFireUSA', 'slow:FINAL', 'slow:FINAL']);
  });

  it('carries every module the inventory counts', () => {
    const sum = (f: (o: ObjectFxV0['objects'][number]) => number): number => objects.objects.reduce((n, o) => n + f(o), 0);
    // 1,146 FXListDie modules, one of which starts inactive (StartsActive = No) and is not carried
    expect(sum((o) => o.die.length)).toBe(1145);
    expect(sum((o) => o.transitions.length)).toBe(710);
    expect(sum((o) => o.bones.length)).toBe(10);
    expect(sum((o) => (o.animatedParticleBones ? 1 : 0))).toBe(32);
    expect(sum((o) => (o.sway ? 1 : 0))).toBe(10);
    expect(sum((o) => (o.laser !== null ? 1 : 0))).toBe(24);
    expect(sum((o) => o.slowDeath.length)).toBe(1546);
    expect(sum((o) => o.particleDraws.length)).toBe(838);
    expect(objects.debris.reduce((n, d) => n + d.nuggets.length, 0)).toBe(473);
    // the Crusader: its crush FXListDie, its two SlowDeathBehaviors with their FX lists, its TransitionDamageFX smoke and its armour's DamageFX
    const crusader = objects.objects.find((o) => o.object === 'zh.AmericaTankCrusader')!;
    expect(crusader.die.map((d) => [d.fx, d.deathTypes])).toEqual([['FX_CarCrush', ['crushed', 'splatted']]]);
    expect(crusader.slowDeath.map((d) => [d.initial, d.final])).toEqual([[['FX_GenericTankDeathEffect'], ['FX_GenericTankDeathExplosion']], [['FX_CrusaderCatchFire'], ['FX_GenericTankDeathExplosion']]]);
    expect(crusader.transitions[0]!.effects.map((e) => [e.state, e.kind, e.name])).toEqual([['reallyDamaged', 'particles', 'SmallLightSmokeColumn'], ['reallyDamaged', 'fx', 'FX_BattleMasterDamageTransition']]);
    expect(crusader.damageFx).toEqual([{ conditions: [], template: 'TankDamageFX' }]);
    expect(crusader.fireBones[0]).toEqual({ slot: 'primary', bone: 'turretms' });
    const gun = objects.weapons.find((w) => w.weapon === 'zh.CrusaderTankGun')!;
    expect(gun.fireFx.regular).toBe('WeaponFX_GenericTankGunNoTracer');
    expect(gun.fireFx.heroic).toBe('WeaponFX_HeroicGenericTankGunNoTracer');
    expect(gun.projectileDetonationFx.regular).toBe('WeaponFX_GenericTankShellDetonation');
    expect(gun.projectile).toBe(true);
    // a War Factory going reallyDamaged starts smoke: its transition module names particle systems for that state
    const wf = objects.objects.find((o) => o.object === 'zh.AmericaWarFactory')!;
    const states = wf.particleDraws.flatMap((d) => d.states.filter((st) => st.conditions.some((c) => c.includes('reallyDamaged'))));
    expect(states.flatMap((st) => st.bones).length + wf.transitions.flatMap((t) => t.effects.filter((e) => e.state === 'reallyDamaged' && e.kind === 'particles')).length).toBeGreaterThan(0);
  });

  it('converts the particle textures the install has: 74 of the 80 names (six are in no archive: EA draws them with its missing-texture)', async () => {
    const session = new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false });
    const written = new Set<string>();
    const out: string[] = [];
    const r = await writeParticleTextures(particles, session, written, async (asset, png) => { out.push(asset); expect(png.length).toBeGreaterThan(8); });
    const names = new Set(particles.systems.filter((x) => ['particle', 'streak', 'volumeParticle'].includes(x.kind)).map((x) => x.particleName.toLowerCase()));
    const unresolved = new Set(particles.systems.filter((x) => ['particle', 'streak', 'volumeParticle'].includes(x.kind) && x.texture === null).map((x) => x.particleName.toLowerCase()));
    expect(names.size).toBe(80);
    expect([...unresolved].sort()).toEqual(['exdots.tga', 'exredsmokepuff.tga', 'exsatelitehack1.tga', 'exthunderradar.tga', 'exthunderwave.tga', 'smudge.tga']);
    expect(r).toEqual({ written: 74, missing: 0 });
    expect(new Set(out).size).toBe(74);
    expect(out).toContain('textures/exsmoknew1.png');
  }, 120_000);

  it('the consumed lines leave the skin leftovers', async () => {
    let unmapped: { entries: { kind: string; id: string; entries: unknown[] }[] } | null = null;
    await importPacks(data, {
      profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: {},
      writer: { async write(path, bytes) { if (path === 'zh-skin/unmapped.json') unmapped = JSON.parse(new TextDecoder().decode(bytes)); } },
    });
    expect(unmapped).not.toBeNull();
    const keyed = (l: unknown): string => (typeof l === 'string' ? (l.split(/\s+/)[0] as string).toLowerCase() : '');
    const left = unmapped as unknown as { entries: { kind: string; id: string; entries: unknown[] }[] };
    for (const e of left.entries.filter((x) => x.kind === 'weapons')) for (const l of e.entries) expect(['firefx', 'veterancyfirefx', 'projectiledetonationfx', 'projectileexhaust', 'veterancyprojectileexhaust']).not.toContain(keyed(l));
    for (const e of left.entries.filter((x) => x.kind === 'objectCreationLists')) for (const l of e.entries) if (typeof l !== 'string' && (l as { block: string }).block === 'CreateDebris') for (const x of (l as { entries: unknown[] }).entries) expect(['modelnames', 'mass', 'count', 'disposition']).not.toContain(keyed(x));
    const heads = left.entries.filter((x) => x.kind === 'objects').flatMap((e) => e.entries.filter((l) => typeof l !== 'string').map((l) => (l as { block: string }).block));
    // no FXListDie block keeps its DeathFX, and the transition-state bones (not carried yet) are the ParticleSysBone lines that stay
    expect(heads.filter((h) => h.startsWith('Behavior TransitionDamageFX'))).toEqual([]);
    expect(JSON.stringify(left.entries.filter((x) => x.kind === 'objects')).includes('"DeathFX ')).toBe(false);
    const bone = JSON.stringify(left.entries.filter((x) => x.kind === 'objects')).match(/ParticleSysBone/g)?.length ?? 0;
    expect(bone).toBe(748);
  }, 180_000);
});
