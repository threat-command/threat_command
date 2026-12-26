// 2050 structures' footprints are read off their models (tools/content/fit-footprints.ts; solar.io, 2026-10-23: "the green/yellow/red boxes around buildings seem very large").
// Each test names the mechanism it guards; the mutation that breaks it is in docs/decisions.md "2050 footprints fit their models".
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAll } from '../content';
import { evenUp, fitGeometry, halfExtents, isFitted, readFit } from '../fit-footprints';
import type { FootprintFit, Geometry } from '../fit-footprints';
import { readU2050Rules, u2050Content } from '../../../packages/mapkit/cli/u2050Host';
import { REPO, toolchain } from './helpers';
import { layOut } from './layout';

type Rec = Record<string, any>;
const fit = readFit(REPO);
const art = JSON.parse(readFileSync(join(REPO, 'tools/content/art-index.json'), 'utf8')) as { extents: Record<string, [number, number, number]>; hulls: Record<string, [number, number][]> };
const all = toolchain().all;
const objects = (all.built.files['objects']?.entries ?? []) as Rec[];
const bindings = JSON.parse(all.files.get('content/packs/u2050-rules/unit-bindings.json')!) as { bindings: Record<string, { scale: number; turnDeg?: number }> };
const design = JSON.parse(readFileSync(join(REPO, 'tools/content/footprints.json'), 'utf8')) as { objects: Record<string, { geometry: Geometry }> };
/** A decoy wears its real structure's art, so its silhouette is the real one's. */
const artOf = (id: string): string => (bindings.bindings[id] as unknown as { art: string }).art;
const fitted = objects.filter((o) => isFitted(o['id'], o['kinds'], fit) && bindings.bindings[o['id']] !== undefined);

describe('footprints fit the models', () => {
  it('there are structures to check, each with a silhouette in the art index', () => {
    expect(fitted.length).toBeGreaterThan(30); // 31 structures with fitted footprints after the Zero Hour strip (FI-1)
    for (const o of fitted) expect(art.hulls[artOf(o["id"])], o['id']).toBeDefined();
  });

  it('every fitted footprint is within 10 percent (and one even-number step) of the model drawn on it, and never smaller than the model', () => {
    for (const o of fitted) {
      const id = o['id'] as string;
      const g = o['geometry'] as Geometry;
      const b = bindings.bindings[id]!;
      const [hx, hz] = halfExtents(art.hulls[artOf(id)]!, b.turnDeg ?? 0, fit.turnSign);
      const model = [hx * b.scale, hz * b.scale];
      const foot = [g.majorRadius, g.minorRadius];
      for (let k = 0; k < 2; k++) {
        expect(foot[k]!, `${id} axis ${k}: footprint ${foot[k]} must cover the model's ${model[k]!.toFixed(1)}`).toBeGreaterThanOrEqual(model[k]! - 1e-6);
        expect(foot[k]!, `${id} axis ${k}: footprint ${foot[k]} is more than 10% past the model's ${model[k]!.toFixed(1)}`).toBeLessThanOrEqual(model[k]! * 1.1 + 2 + 1e-6);
      }
    }
  });

  it('the model measure is independent of the silhouette: no footprint is wider than the model\'s accessor box plus the margin, nor under 60 percent of it', () => {
    for (const o of fitted) {
      const id = o['id'] as string;
      const g = o['geometry'] as Geometry;
      const b = bindings.bindings[id]!;
      const ext = art.extents[artOf(id)]!;
      const box = [(ext[0] * b.scale) / 2, (ext[2] * b.scale) / 2];
      expect(Math.max(g.majorRadius, g.minorRadius), id).toBeLessThanOrEqual(Math.max(...box) * 1.1 + 2 + 1e-6);
      expect(Math.max(g.majorRadius, g.minorRadius), id).toBeGreaterThanOrEqual(Math.max(...box) * 0.6);
    }
  });

  it('the core buildings are well under Zero Hour\'s boxes: the Command Hub, Foundry, Muster Point and Depot lose a third or more of their area', () => {
    const area = (g: Geometry): number => g.majorRadius * g.minorRadius;
    for (const [id, least] of [['u2050.CommandHub', 0.35], ['u2050.Foundry', 0.35], ['u2050.MusterPoint', 0.35], ['u2050.Depot', 0.12]] as const) {
      const now = objects.find((o) => o['id'] === id)!['geometry'] as Geometry;
      const was = design.objects[id]!.geometry;
      expect(1 - area(now) / area(was), id).toBeGreaterThanOrEqual(least);
    }
  });

  it('the art does not chase the footprint: another margin moves the footprints and leaves every scale where it was', () => {
    const wide: FootprintFit = { ...fit, margin: 30, marginFraction: 0.5 };
    const other = buildAll(REPO, undefined, wide);
    const geo = (o: Outputs2): Rec => Object.fromEntries(((o.built.files['objects']?.entries ?? []) as Rec[]).map((e) => [e['id'], e['geometry']]));
    expect(geo(other)['u2050.Foundry']).not.toEqual(geo(all)['u2050.Foundry']);
    expect(geo(other)['u2050.Foundry'].majorRadius).toBeGreaterThan(geo(all)['u2050.Foundry'].majorRadius);
    expect(other.files.get('content/packs/u2050-rules/unit-bindings.json')).toBe(all.files.get('content/packs/u2050-rules/unit-bindings.json'));
  });

  it('kept objects keep their design footprint: walls and the supply dock (FP-4); units are not touched', () => {
    const geo = (id: string): Geometry => objects.find((o) => o['id'] === id)!['geometry'] as Geometry;
    for (const id of ['u2050.ArgentWall', 'u2050.KilnWall', 'u2050.TankTrap']) expect(geo(id), id).toMatchObject({ majorRadius: design.objects[id]!.geometry.majorRadius, minorRadius: design.objects[id]!.geometry.minorRadius });
    expect(geo('u2050.SupplyDock')).toMatchObject({ majorRadius: 20, minorRadius: 20 });
    const units = objects.filter((x) => !(x['kinds'] as string[]).includes('structure') && design.objects[x['id']] !== undefined);
    expect(units.length).toBeGreaterThan(50);
    for (const o of units) expect(o['geometry'], o['id']).toMatchObject({ majorRadius: design.objects[o['id']]!.geometry.majorRadius, minorRadius: design.objects[o['id']]!.geometry.minorRadius });
  });

  it('the turn the footprint is measured at is the way the client turns the art: with the committed sign every turned structure is no wider than with the other', () => {
    let turned = 0;
    for (const o of fitted) {
      const t = bindings.bindings[o['id']]!.turnDeg ?? 0;
      if (t === 0 || Math.abs(Math.abs(t) - 45) < 2) continue; // near 45 degrees a square model is the same either way
      turned++;
      const here = halfExtents(art.hulls[artOf(o["id"])]!, t, fit.turnSign);
      const there = halfExtents(art.hulls[artOf(o["id"])]!, t, fit.turnSign === 1 ? -1 : 1);
      expect(here[0] * here[1], o['id']).toBeLessThanOrEqual(there[0] * there[1] + 1e-6);
    }
    expect(turned).toBeGreaterThan(8);
  });

  it('evenUp and fitGeometry: a 20.1-unit half-size plus its margin goes up to the next even radius', () => {
    expect(evenUp(22.1)).toBe(24);
    expect(evenUp(24)).toBe(24);
    const g = fitGeometry({ shape: 'box', majorRadius: 99, minorRadius: 99, height: 40 }, [[-10, -5], [10, -5], [10, 5], [-10, 5]], 0, 2, { ...fit, margin: 1, marginFraction: 1 });
    expect(g).toEqual({ shape: 'box', majorRadius: 22, minorRadius: 12, height: 40 });
  });
});
type Outputs2 = ReturnType<typeof buildAll>;

describe('the AI\'s build lists fit the new footprints', () => {
  const content = u2050Content();
  const LANE = 30; // a factory's exit lane; the pathfinder passes a lane of 26 (footprintLanes.test.ts), so 30 is the least a list may leave
  const palette = JSON.parse(readFileSync(join(REPO, 'content/maps/palettes/u2050.json'), 'utf8')) as { starts: { buildListRadius: number } };

  it('the content under test is the committed ruleset, with thirteen plans (Argent, Kiln and Fray: Standard and three generals each) and fitted footprints', () => {
    expect(content.skirmishAi.size).toBe(16);
    expect(content.template('u2050.CommandHub')!.geometry).toMatchObject({ majorRadius: 46, minorRadius: 46 });
    const rules = readU2050Rules();
    expect(rules['objects']!.entries.length).toBe(258); /* merge: the Writ (+1 on main) */ /* K9: the Stoker (+1), 248 before; */ /* K8: the Crucible (+1), 247 before; */ /* K11: FirebreakSegment (+1), 246 before; */ /* O4: the four capturable map structures, 235 before; O5: the sixteen garrisonable variants of the civic props, 219 before; L4: the Strike Corridor's aircraft; U2: the Canopy; U3: the Rookery; U1: the Talon and the Stratos; */ /* the twenty-four landmarks of maps 02 to 10, the four fixtures, the eight civic props, the four landmark props; */ /* FI-7 R2: the Ghost decoy; FI-7 R1: the Scrap Rain pile; */ // FI-6c-13a: the Caravan; FI-6c-1: the Trojan pulse field; the objects after the Zero Hour strip (FI-1) // merge with the Fray tree (251 on the Kiln track alone)
  });

  for (const angle of [undefined, 0, Math.PI / 2, Math.PI, -Math.PI / 4]) {
    it(`every entry of every plan is legal for the AI (terrain and no overlap, factory exit lanes included), one after the other, with the base turned to ${angle === undefined ? 'the AI\'s own angle' : angle.toFixed(2)}`, () => {
      const plans = layOut(content, undefined, angle);
      expect(plans.map((p) => p.faction).sort()).toEqual(['u2050.FactionArgent', 'u2050.FactionArgent', 'u2050.FactionArgent', 'u2050.FactionArgent', 'u2050.FactionFray', 'u2050.FactionFray', 'u2050.FactionFray', 'u2050.FactionFray', 'u2050.FactionKiln', 'u2050.FactionKiln', 'u2050.FactionKiln', 'u2050.FactionKiln', 'u2050.FactionNullDirective', 'u2050.FactionNullDirective', 'u2050.FactionNullDirective', 'u2050.FactionNullDirective']);
      for (const p of plans) {
        expect(p.entries.length, p.faction).toBeGreaterThanOrEqual(3);
        expect(p.entries.filter((e, k) => k > 0 && e.code !== 'ok').map((e) => `${e.template}: ${e.code}`), p.faction).toEqual([]);
      }
    });
  }

  it('the footprints of a list leave lanes the pathfinder passes: no two are closer than 30 units', () => {
    for (const p of layOut(content)) expect(p.narrowest, p.faction).toBeGreaterThanOrEqual(LANE);
  });

  it('the palette\'s pad radius covers the farthest corner of every list, with no more than 10 units to spare', () => {
    const widest = Math.max(...layOut(content).map((p) => p.widest));
    expect(widest).toBeGreaterThan(150); // the Kiln assembly plant sets it
    expect(palette.starts.buildListRadius).toBeGreaterThanOrEqual(widest);
    expect(palette.starts.buildListRadius).toBeLessThanOrEqual(widest + 10);
  });
});
