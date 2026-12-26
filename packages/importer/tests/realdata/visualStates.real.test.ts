// Real-data test of the gen.visual-states/1 builder (WP-B). Local only: reads solar.io's Zero Hour install READ ONLY. Asserts counts and structure, never values taken from the install.
// The models are not converted here (that is `import.real`'s job): the builder runs with no model lookup, so hidden nodes are empty and `missing-model` warnings are expected; everything
// this test pins comes from the INI.
import { validateVisualStatesV1 } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildUnits } from '../../src/catalog/buildUnits';
import { fsDirectory } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { openGameData } from '../../src/source/openGameData';
import { ConversionSession } from '../../src/pipeline/session';
import { objectNameOfUnitId, unitDrawModules, unitExtras } from '../../src/pipeline/convertUnit';
import { buildVisualStatesV1 } from '../../src/skin/visualStates';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: visual states v1', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  const docs: VisualStatesV1[] = [];
  const tally = (f: (d: VisualStatesV1) => string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const d of docs) for (const k of f(d)) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  };

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const gd = await openGameData(zh, base, { profile: 'stock' });
    const session = new ConversionSession(gd, { retainBytes: false });
    const catalog = await session.catalog();
    const units = buildUnits(catalog).file.units;
    for (const u of units) {
      const modules = unitDrawModules(catalog, objectNameOfUnitId(u.id)!) ?? [];
      const { extras, objectFields } = await unitExtras(session, u.id);
      docs.push(buildVisualStatesV1({ id: u.id, modules, models: () => undefined, clips: () => undefined, extras, ...(objectFields === undefined ? {} : { objectFields }) }));
    }
  }, 300_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  it('writes v1 for every object, and every document validates', () => {
    expect(docs.length).toBeGreaterThan(2000);
    const bad = docs.filter((d) => !validateVisualStatesV1(d).ok).map((d) => d.id);
    expect(bad).toEqual([]);
  });

  it('no part is unsupported any more: laser, stream, tracer, rope and debris are renderers (the 35 of plan 3.1)', () => {
    const r = tally((d) => d.parts.map((p) => p.renderer));
    expect(r.get('unsupported') ?? 0).toBe(0);
    expect(r.get('laser')).toBe(25);
    expect(r.get('stream')).toBe(7);
    expect(r.get('tracer')).toBe(1);
    expect(r.get('rope')).toBe(1);
    expect(r.get('debris')).toBe(1);
  });

  it('the shadow of every object resolves: 1,314 volume, 310 decal-family, 490 none (plan 3.1)', () => {
    const s = tally((d) => [d.shadow.type]);
    expect(s.get('volume')).toBe(1314);
    const decals = (s.get('decal') ?? 0) + (s.get('alphaDecal') ?? 0) + (s.get('additiveDecal') ?? 0) + (s.get('dynamicDecal') ?? 0) + (s.get('projection') ?? 0);
    expect(decals).toBe(310);
    expect(s.get('none')).toBe(490);
  });

  it('procedural motion is carried by the tank, truck and tank-truck draws, and the track marks by 192 modules', () => {
    const p = tally((d) => d.parts.map((x) => (x.procedural === null ? 'none' : x.procedural.kind)));
    expect(p.get('tank')).toBeGreaterThanOrEqual(75);
    expect(p.get('truck')).toBeGreaterThanOrEqual(118);
    expect(p.get('tankTruck')).toBe(7);
    expect(p.get('supply')).toBe(5);
    expect(p.get('policeCar')).toBe(3);
    const marks = docs.reduce((n, d) => n + d.parts.filter((x) => x.trackMarks !== null).length, 0);
    expect(marks).toBe(192);
    // every tank has a tread rate; the stock Crusader scrolls
    const crusader = docs.find((d) => d.id === 'zh.AmericaTankCrusader')!;
    const tank = crusader.parts.find((x) => x.procedural?.kind === 'tank')!.procedural as { treadRate: number };
    expect(tank.treadRate).toBeGreaterThan(0);
  });

  it('weapon bones and particle bones reach the states: the Crusader has fire bones and a recoil, the War Factory has smoke bones', () => {
    const crusader = docs.find((d) => d.id === 'zh.AmericaTankCrusader')!;
    const states = crusader.parts.flatMap((p) => p.states);
    expect(states.some((s) => s.fireBones.some((f) => f.slot === 'primary' && f.fxBone !== null))).toBe(true);
    expect(crusader.parts.some((p) => p.recoil !== null)).toBe(true);
    const bones = docs.reduce((n, d) => n + d.parts.reduce((m, p) => m + p.states.reduce((k, s) => k + s.particles.length, 0), 0), 0);
    expect(bones).toBeGreaterThan(10000);
  });

  it('a chassis note carries the locomotor of a vehicle, and the laser looks reach the units whose weapons draw one', () => {
    const crusader = docs.find((d) => d.id === 'zh.AmericaTankCrusader')!;
    const note = JSON.parse(crusader.parts.find((p) => p.note !== undefined)!.note!);
    expect(note.loco.speed).toBeGreaterThan(0);
    expect(note.loco.pitchStiffness).toBeGreaterThan(0);
    const lasers = docs.filter((d) => d.parts.some((p) => p.note?.includes('"weaponLasers"')));
    expect(lasers.length).toBeGreaterThan(5);
  });
});
