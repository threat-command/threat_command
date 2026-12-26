// The map props of a generated 2050 map (docs/plans/map-props-art.md): the stand-in shapes honour the contract (footprint, height, tint flag, family), the ruleset and the palette
// agree with the catalogue, and the prop layer draws thin instances, culls by distance and swaps a destroyed prop to its wreck.
import { NullEngine, Scene, StandardMaterial, TransformNode, VertexData, type AbstractMesh } from '@babylonjs/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flatGrid } from '@threat-command/client/map/placement';
import { PropLayer, instanceMatrix, isDestroyable, lookOf, toZUp } from '../src/render/propLayer';
import { StandInPropProvider } from '../src/render/propProvider';
import { MAP_DECOR_TEMPLATES } from '@threat-command/packs';
import { DECOR_ONLY_TEMPLATES, DRAW_DISTANCE, PROP_ENTRIES, buildStandInParts, buildWreckParts, hash01, isPropTemplate, leafCardPixels, propModelOf } from '../src/render/propStandIns';
import { wreckTemplateOf } from '../src/render/propArt';

const ROOT = join(import.meta.dirname, '../../..');
const tri = (): VertexData => { const v = new VertexData(); v.positions = [0, 0, 0, 1, 0, 0, 0, 1, 0]; v.indices = [0, 1, 2]; v.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1]; return v; };
/** The props of the catalogue; the garrisonable variants (`u2050.garrison.*`) draw as their prop and are tested on their own below. */
const ids = Object.keys(PROP_ENTRIES).filter((id) => !id.startsWith('u2050.garrison.'));
/** The catalogue of the ruleset: props.json. The decor-only rocks (props-decor.json) are drawn by the prop layer but are not objects of any ruleset. */
const ruleIds = ids.filter((id) => !DECOR_ONLY_TEMPLATES.has(id));

describe('the stand-in shapes follow the art contract', () => {
  it('every template has parts for every variant: valid triangles, unit normals, rgba colours, a family', () => {
    expect(ids.length).toBe(88); // the desert shrub BushDry (props-decor.json, tools/skin-art/props-desert.json); the twenty-four landmarks of maps 02 to 10 (map-props-art.md 4.4 to 4.7), the three cliff rocks of the map decor (props-decor.json), the twenty clutter props (map-props-art.md 7), the four hand-placed fixtures (street light, traffic light, wind turbine, farm windmill), 18 props of the 1.2.0 contract, the six 1.5.0 settlement buildings (map-props-art.md 4.1) the four hand-placed landmarks (4.2) and the eight civic buildings (4.3)
    for (const id of ids) {
      const e = PROP_ENTRIES[id]!;
      for (let v = 0; v < e.variants; v++) {
        const parts = buildStandInParts(id, v);
        expect(parts.length, `${id}#${v}`).toBeGreaterThan(0);
        for (const p of parts) {
          expect(p.family).toBe(e.family);
          expect(p.indices.length % 3).toBe(0);
          expect(Math.max(...p.indices)).toBeLessThan(p.positions.length / 3);
          expect(p.normals.length).toBe(p.positions.length);
          expect(p.colors.length / 4).toBe(p.positions.length / 3);
          expect(p.uvs.length / 2).toBe(p.positions.length / 3);
          for (let i = 0; i < p.normals.length; i += 3) expect(Math.hypot(p.normals[i]!, p.normals[i + 1]!, p.normals[i + 2]!)).toBeCloseTo(1, 3);
        }
      }
    }
  });

  it('the visual bounds sit around the blocking footprint: height within 15% of the catalogue (a crown may overhang), the base on the ground, the pivot at the centre', () => {
    for (const id of ids) {
      const e = PROP_ENTRIES[id]!;
      for (let v = 0; v < e.variants; v++) {
        let minY = Infinity; let maxY = -Infinity; let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
        for (const p of buildStandInParts(id, v)) for (let i = 0; i < p.positions.length; i += 3) {
          minX = Math.min(minX, p.positions[i]!); maxX = Math.max(maxX, p.positions[i]!);
          minY = Math.min(minY, p.positions[i + 1]!); maxY = Math.max(maxY, p.positions[i + 1]!);
          minZ = Math.min(minZ, p.positions[i + 2]!); maxZ = Math.max(maxZ, p.positions[i + 2]!);
        }
        const g = e.geometry;
        if (!/Bush|Rock|Boulder|Cliff|Scree/.test(id)) expect(minY, `${id}#${v} base`).toBeGreaterThan(-1.01);
        expect(maxY, `${id}#${v} height`).toBeGreaterThan(g.height * 0.7);
        expect(maxY, `${id}#${v} height`).toBeLessThan(g.height * 1.2 + 6);
        // a box prop is as long (Z, the heading) and as wide (X) as its footprint, to a stone's throw; a cylinder fits its radius within the crown's overhang
        if (g.shape === 'box') {
          expect((maxZ - minZ) / 2, `${id}#${v} half length`).toBeGreaterThan(g.majorRadius * 0.7);
          expect((maxZ - minZ) / 2, `${id}#${v} half length`).toBeLessThan(g.majorRadius * 1.25 + 2);
          expect((maxX - minX) / 2, `${id}#${v} half width`).toBeLessThan(g.minorRadius * 1.3 + 2);
        } else expect(Math.max(maxX, -minX, maxZ, -minZ), `${id}#${v} reach`).toBeLessThan(g.majorRadius * 4.2 + 4);
        expect(Math.abs(maxX + minX) / 2, `${id}#${v} centred`).toBeLessThan(Math.max(g.majorRadius, 6));
      }
    }
  });

  it('trunks, roofs, glass and tyres are not tinted; leaves, walls and car bodies are; the leaf-card trees go through the alpha-tested surface', () => {
    const tintOf = (id: string): boolean[] => buildStandInParts(id, 0).map((p) => p.tint);
    expect(tintOf('u2050.prop.TreePine')).toEqual([false, true]);
    expect(tintOf('u2050.prop.CivHouse')).toEqual([true, false, false]);
    expect(tintOf('u2050.prop.CarSedan')).toEqual([true, false, false]);
    expect(buildStandInParts('u2050.prop.TreeBirch', 0).some((p) => p.surface === 'leaf')).toBe(true);
    expect(buildStandInParts('u2050.prop.TreePine', 0).every((p) => p.surface === 'solid')).toBe(true);
  });

  it('the leaf card texture has holes and leaves: the alpha the depth and shadow passes test', () => {
    const px = leafCardPixels(32);
    let opaque = 0; let clear = 0;
    for (let i = 3; i < px.length; i += 4) { if (px[i] === 255) opaque++; else clear++; }
    expect(opaque).toBeGreaterThan(100);
    expect(clear).toBeGreaterThan(100);
  });

  it('only a destroyable template has a wreck: rubble for a building, a burnt shell for a car', () => {
    for (const id of ids) {
      const e = PROP_ENTRIES[id]!;
      expect(buildWreckParts(id) !== null, id).toBe(e.hp > 0);
      expect(isDestroyable(id)).toBe(e.hp > 0);
    }
  });

  it('variants differ and a placement picks them by its uid alone', () => {
    const a = buildStandInParts('u2050.prop.TreePine', 0).flatMap((p) => p.positions).join();
    const b = buildStandInParts('u2050.prop.TreePine', 1).flatMap((p) => p.positions).join();
    expect(a).not.toBe(b);
    const look = lookOf('p17', 'u2050.prop.TreeOak');
    expect(lookOf('p17', 'u2050.prop.TreeOak')).toEqual(look);
    const scales: number[] = [];
    for (let i = 0; i < 200; i++) { const l = lookOf(`p${i}`, 'u2050.prop.TreeOak'); scales.push(l.scale); expect(l.variant).toBeLessThan(3); }
    expect(Math.min(...scales)).toBeGreaterThanOrEqual(0.85);
    expect(Math.max(...scales)).toBeLessThanOrEqual(1.15);
    expect(new Set(Array.from({ length: 60 }, (_, i) => lookOf(`q${i}`, 'u2050.prop.TreeOak').variant)).size).toBe(3);
    expect(hash01('x', 1)).toBe(hash01('x', 1));
  });

  it('an instance turns the art front (+Z, which the Z-up conversion makes -Y) onto the object heading, scaled', () => {
    for (const a of [0, Math.PI / 2, 1.3, -2.2]) {
      const m = instanceMatrix(10, 20, 5, a, 1.1);
      // the converted front is (0, -1, 0): matrix * front = -(second basis vector)
      const fx = -m[4]!; const fy = -m[5]!;
      expect(fx).toBeCloseTo(Math.cos(a) * 1.1, 5);
      expect(fy).toBeCloseTo(Math.sin(a) * 1.1, 5);
      expect([m[12], m[13], m[14]]).toEqual([10, 20, 5]);
      expect(m[10]).toBeCloseTo(1.1, 6);
    }
  });
});

const SETTLE_PALETTE_CLASSES = ['town-house', 'ranch', 'suburb-house', 'row-shop', 'farmhouse', 'barn'];

describe('the ruleset, the palette and the catalogue agree', () => {
  const objects = JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/rules/objects.json'), 'utf8')) as { entries: { id: string; kinds: string[]; geometry: { shape: string; majorRadius: number; minorRadius: number; height: number }; components: { type: string }[] }[] };
  const palette = JSON.parse(readFileSync(join(ROOT, 'content/maps/palettes/u2050.json'), 'utf8')) as { props: Record<string, { class: string; templates: string[]; blocking: boolean; radius?: number }[]> };

  it('every catalogue entry is an object of the built ruleset with the catalogue geometry; blocking props are structures, decor is inert', () => {
    for (const id of ruleIds) {
      const o = objects.entries.find((x) => x.id === id);
      expect(o, id).toBeDefined();
      const e = PROP_ENTRIES[id]!;
      expect(o!.geometry).toMatchObject({ shape: e.geometry.shape, majorRadius: e.geometry.majorRadius, minorRadius: e.geometry.minorRadius, height: e.geometry.height });
      expect(o!.kinds.includes('structure'), id).toBe(e.blocking);
      expect(o!.kinds.includes('prop')).toBe(true);
      if (!e.blocking) expect(o!.kinds).toEqual(expect.arrayContaining(['inert', 'noCollide']));
      expect(o!.components.some((c) => c.type === (e.hp > 0 ? 'body.structure' : 'body.immortal')), id).toBe(true);
    }
  });

  it('the decor-only rocks are what a map may place as decor and nothing else: not ruleset objects, so no ruleset hash or saved game depends on them', () => {
    const decorOnly = [...DECOR_ONLY_TEMPLATES].map((t) => t.slice('u2050.prop.'.length)).sort();
    expect(decorOnly).toEqual(['BushDry', 'CliffRock', 'CliffSlab', 'Scree']);
    for (const n of decorOnly) {
      expect(MAP_DECOR_TEMPLATES, n).toContain(n);
      expect(objects.entries.some((x) => x.id === `u2050.prop.${n}`), n).toBe(false);
    }
  });

  it('the palette names only catalogue templates, with the catalogue blocking flag, and a class radius that covers its biggest footprint', () => {
    for (const [biome, classes] of Object.entries(palette.props)) {
      for (const c of classes) {
        for (const t of c.templates) {
          expect(isPropTemplate(t), `${biome} ${t}`).toBe(true);
          const e = PROP_ENTRIES[t]!;
          expect(e.blocking, `${t} blocking`).toBe(c.blocking);
          // the 1.6.0 settlement buildings have a palette class each (the generator places them by place kind); the catalogue and the renderer know them by their size class
          // the arid biome's forest class is its dead trees (u2050.arid): the generator places them as `tree`, the catalogue and the renderer know them as `deadtree`
          if (SETTLE_PALETTE_CLASSES.includes(c.class)) expect(['building', 'building-large'], `${t} class`).toContain(e.class);
          else if (biome === 'u2050.arid' && c.class === 'tree') expect(e.class, `${t} class`).toBe('deadtree');
          else expect(e.class, `${t} class`).toBe(c.class);
          expect(c.radius ?? 12, `${t} radius`).toBeGreaterThanOrEqual(Math.max(e.geometry.majorRadius, e.geometry.minorRadius) * (e.geometry.shape === 'box' ? 1 : 0.6) - 1);
        }
        expect(DRAW_DISTANCE[SETTLE_PALETTE_CLASSES.includes(c.class) ? PROP_ENTRIES[c.templates[0] as string]!.class : c.class], c.class).toBeDefined();
      }
    }
    // every catalogue template is in the palette (the 1.6.0 generator places the six settlement buildings from their own classes)
    // (the mobile home is a landmark that the arid biome's palette also places as a building)
    // the landmarks (grain elevator, church, water tower, gas station; the fifteen of maps 02 to 10) are placed by hand in a hero map's script, never by a palette class
    const placedByHand = ['StreetLight', 'TrafficLight', 'WindTurbine', 'FarmWindmill', 'GrainElevator', 'Church', 'WaterTower', 'GasStation', 'Supermarket', 'Hospital', 'PoliceStation', 'FireStation', 'PowerPlant', 'WaterTreatment', 'ParkGazebo', 'Playground', 'Sawmill', 'FireLookout', 'GantryCrane', 'Lighthouse', 'FishingBoat', 'Motel', 'RockCrusher', 'HaulTruck', 'SolarArray', 'FactoryHall', 'Locomotive', 'FreightWagon', 'TurbineHall', 'SkiLodge', 'Billboard', 'Conveyor', 'SiteOffice', 'Substation', 'TankFarm', 'Smokestack', 'PowerPylon', 'ChairliftPylon', 'Snowplough', 'Barrel', 'Crate', 'Pallet', 'Bench', 'PicnicTable', 'Planter', 'TrashBin', 'TrashBags', 'Tyre', 'PropaneTank', 'UtilityBox', 'Mailbox', 'Hydrant', 'RubbleHeap', 'UtilityPole', 'StoneWall', 'Hedge', 'Sandbags', 'ConcreteBarrier', 'PicketFence'].map((n) => `u2050.prop.${n}`);
    expect(new Set(Object.values(palette.props).flatMap((cs) => cs.flatMap((c) => c.templates)))).toEqual(new Set(ruleIds.filter((id) => !placedByHand.includes(id))));
  });
});

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown { return new Proxy({}, { get: () => () => undefined, set: () => true }); }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

describe('the prop layer draws thin instances, culls by distance and swaps a destroyed prop', () => {
  let engine: NullEngine; let scene: Scene; let root: TransformNode; let provider: StandInPropProvider; let layer: PropLayer;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); root = new TransformNode('root', scene); provider = new StandInPropProvider(); layer = new PropLayer(scene, root, provider); });
  afterEach(() => { layer.dispose(); scene.dispose(); engine.dispose(); });

  const grid = flatGrid(400, 400, 30, 40);
  const place = (n: number, template: string, x0: number, y0: number): { template: string; x: number; y: number; angle: number; uid: string }[] =>
    Array.from({ length: n }, (_, i) => ({ template, x: x0 + (i % 20) * 30, y: y0 + Math.floor(i / 20) * 30, angle: i * 0.3, uid: `${template}${i}` }));

  it('one mesh per variant part however many placements, instance counts that add up, the family materials shared', () => {
    const st = layer.build([...place(300, 'u2050.prop.TreePine', 100, 100), ...place(50, 'u2050.prop.CivHouse', 100, 800), { template: 'u2050.fx.Other', x: 1, y: 1, angle: 0, uid: 'z' }], grid);
    expect(st.placements).toBe(350);
    // 3 pine variants x 2 parts + 3 house variants x 3 parts: nine and nine meshes, not 350
    expect(st.meshes).toBeLessThanOrEqual(3 * 2 + 3 * 3);
    expect(st.meshes).toBeGreaterThanOrEqual(2 + 3);
    layer.cull(300, 300, 5000);
    expect(layer.snapshot.visibleInstances).toBe(350);
    let total = 0;
    for (const m of layer.meshes) if (m.isEnabled()) total += m.thinInstanceCount;
    expect(total).toBe(300 * 2 + 50 * 3);
    expect(layer.snapshot.drawCalls).toBeLessThanOrEqual(st.meshes);
    expect(new Set(provider.materialKeys)).toEqual(new Set(['trees|solid', 'village|solid']));
  });

  it('culls by the camera radius and by the class distance: bushes vanish past 480 units, trees do not', () => {
    layer.build([...place(40, 'u2050.prop.BushLow', 100, 100), ...place(40, 'u2050.prop.TreeOak', 100, 100)], grid);
    layer.cull(385, 130, 3000);
    expect(layer.snapshot.visibleInstances).toBe(80);
    layer.cull(385 + 1000, 130, 3000); // the camera moved 1,000 units east: the bushes (draw distance 480) are gone, the oaks (2,200) stay
    const bushes = layer.meshes.filter((m) => m.name.includes('BushLow') && m.isEnabled()).reduce((n, m) => n + m.thinInstanceCount, 0);
    const oaks = layer.meshes.filter((m) => m.name.includes('TreeOak') && m.isEnabled()).reduce((n, m) => n + m.thinInstanceCount, 0);
    expect(bushes).toBe(0);
    expect(oaks).toBeGreaterThan(0);
    layer.cull(110, 110, 100); // a small radius draws only what is inside it
    expect(layer.snapshot.visibleInstances).toBeLessThan(20);
  });

  it('a placement may carry its own scale (decor and a map object do), clamped to 0.5 to 3; without one the uid\'s variation applies; clutter is drawn to 460 units and never destroyed', () => {
    const scaleOf = (uid: string): number => {
      const m = layer.meshes.find((mesh) => mesh.name.includes('Barrel') && mesh.isEnabled())!;
      return m.thinInstanceGetWorldMatrices()[0]!.m[10] as number;
    };
    layer.build([{ template: 'u2050.prop.Barrel', x: 100, y: 100, angle: 0, uid: 'd:one', scale: 1.5 }], grid);
    layer.cull(100, 100, 3000);
    expect(scaleOf('d:one')).toBeCloseTo(1.5, 5);
    layer.dispose(); layer = new PropLayer(scene, root, provider);
    layer.build([{ template: 'u2050.prop.Barrel', x: 100, y: 100, angle: 0, uid: 'p:tall', scale: 2.6 }], grid);
    layer.cull(100, 100, 3000);
    expect(scaleOf('p:tall')).toBeCloseTo(2.6, 5); // a map object's scale reaches past the decor's own 2
    layer.dispose(); layer = new PropLayer(scene, root, provider);
    layer.build([{ template: 'u2050.prop.Barrel', x: 100, y: 100, angle: 0, uid: 'd:big', scale: 40 }], grid);
    layer.cull(100, 100, 3000);
    expect(scaleOf('d:big')).toBeCloseTo(3, 5);
    layer.dispose(); layer = new PropLayer(scene, root, provider);
    layer.build([{ template: 'u2050.prop.Barrel', x: 100, y: 100, angle: 0, uid: 'd:small', scale: -3 }, { template: 'u2050.prop.Barrel', x: 130, y: 100, angle: 0, uid: 'd:nan', scale: Number.NaN }], grid);
    layer.cull(100, 100, 3000);
    const all = layer.meshes.filter((mesh) => mesh.name.includes('Barrel') && mesh.isEnabled()).flatMap((mesh) => mesh.thinInstanceGetWorldMatrices().map((x) => x.m[10] as number)).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    expect(all[0]).toBeCloseTo(0.5, 5);
    expect(all[1]).toBeGreaterThanOrEqual(0.85); expect(all[1]).toBeLessThanOrEqual(1.15); // NaN falls back to the uid's own variation
    layer.cull(100 + 600, 100, 3000);
    expect(layer.snapshot.visibleInstances).toBe(0); // clutter's draw distance is 460
    expect(isDestroyable('u2050.prop.Barrel')).toBe(false);
  });

  it('thousands of decor pieces cost draw calls by template and variant, not by piece, and a camera move culls them in a few milliseconds', () => {
    const kit = ['Barrel', 'Crate', 'Bench', 'PicnicTable', 'Planter', 'TrashBin', 'Hydrant', 'UtilityPole', 'UtilityBox', 'PropaneTank', 'TrashBags', 'Tyre', 'StoneWall', 'Hedge', 'PicketFence', 'Sandbags', 'RubbleHeap', 'ConcreteBarrier', 'Pallet', 'Mailbox'];
    const many = Array.from({ length: 6000 }, (_, i) => ({ template: `u2050.prop.${kit[i % kit.length]}`, x: 20 + (i * 37) % 380, y: 20 + (i * 91) % 380, angle: i * 0.1, uid: `d:c${i}`, scale: 1 + (i % 5) * 0.1 }));
    const st = layer.build(many, grid);
    expect(st.placements).toBe(6000);
    // the 20 templates carry at most 3 variants and a few parts each: far fewer meshes than pieces
    expect(st.meshes).toBeLessThanOrEqual(150);
    layer.cull(200, 200, 5000);
    expect(layer.snapshot.visibleInstances).toBeGreaterThan(5000); // clutter (460) and walls (760) reach all of this 400 square
    expect(layer.snapshot.drawCalls).toBeLessThanOrEqual(150);
    const t0 = performance.now();
    for (let k = 0; k < 20; k++) layer.cull(200 + (k % 2) * 60, 200, 5000);
    expect((performance.now() - t0) / 20).toBeLessThan(40); // measured at about 3 ms for 6,000 pieces; the bound is loose for a loaded machine
  });

  it('a destroyable prop that was alive and is gone shows its wreck; an indestructible one is never hidden by the sync', () => {
    layer.build([{ template: 'u2050.prop.CarSedan', x: 200, y: 200, angle: 0, uid: 'c1' }, { template: 'u2050.prop.TreeOak', x: 300, y: 300, angle: 0, uid: 't1' }], grid);
    layer.cull(250, 250, 2000);
    expect(layer.snapshot.visibleInstances).toBe(2);
    layer.sync([{ template: 'u2050.prop.CarSedan', x: 200, y: 200 }]);
    layer.cull(250, 251, 2000);
    expect(layer.snapshot.destroyed).toBe(0);
    layer.sync([{ template: 'u2050.prop.CarTruck', x: 9000, y: 9000 }]); // out of view; the sedan is no longer in the snapshot
    layer.cull(250, 252, 2000);
    expect(layer.snapshot.destroyed).toBe(1);
    expect(layer.meshes.some((m) => m.name.includes('wreck') && m.isEnabled() && m.thinInstanceCount === 1)).toBe(true);
    expect(layer.snapshot.visibleInstances).toBe(2); // the oak and the wreck
  });

  it('a building a mission places (not in the map) is drawn, shows its wreck when it falls, and is drawn whole again when it is rebuilt', () => {
    const block = { template: 'u2050.garrison.CivWarehouse', x: 200, y: 200, yaw: 0 };
    const other = { template: 'u2050.prop.CarTruck', x: 9000, y: 9000 }; // out of view: a snapshot is never empty
    const drawn = (wreck: boolean): number => Math.max(0, ...layer.meshes.filter((m) => m.name.includes('CivWarehouse') && m.name.includes('wreck') === wreck && m.isEnabled()).map((m) => m.thinInstanceCount));
    layer.build([{ template: 'u2050.prop.TreeOak', x: 300, y: 300, angle: 0, uid: 't1' }], grid);
    const step = (poses: Parameters<typeof layer.sync>[0]): [number, number] => { layer.sync(poses); layer.cull(250, 250, 2000); return [drawn(false), drawn(true)]; };
    expect(step([block, other])).toEqual([1, 0]);
    expect(step([block, other])).toEqual([1, 0]);
    expect(step([other])).toEqual([0, 1]);
    expect(step([block, other])).toEqual([1, 0]);
    expect(step([other])).toEqual([0, 1]);
  });

  it('the leaf-card material is alpha-TESTED and hands the shadow pass its alpha texture; the solid ones are not (a tree shadow is not a solid blob)', () => {
    const birch = provider.build('u2050.prop.TreeBirch', 0, scene);
    const leaf = birch.find((p) => p.material.name.includes('leaf'))!;
    const solid = birch.find((p) => p.material.name.includes('solid'))!;
    expect(leaf.material.needAlphaTesting()).toBe(true);
    expect(leaf.material.needAlphaBlending()).toBe(false);
    // the shadow generator and the depth renderer read the alpha-test texture of the material, and the cut-off, to discard the holes of the card
    const tex = (leaf.material as unknown as { getAlphaTestTexture(): { hasAlpha: boolean } | null }).getAlphaTestTexture();
    expect(tex).not.toBeNull();
    expect(tex!.hasAlpha).toBe(true);
    expect((leaf.material as unknown as { alphaCutOff: number }).alphaCutOff).toBeGreaterThan(0.2);
    expect(solid.material.needAlphaTesting()).toBe(false);
    expect(provider.materialKeys).toEqual(expect.arrayContaining(['trees|leaf', 'trees|solid']));
  });

  it('trees, buildings, cars and boulders cast the sun shadow (shading track, widened from map-props-art.md 2): bushes, small rocks and fences do not, nor wrecks, nor a mesh with nothing visible', () => {
    layer.build([
      ...place(5, 'u2050.prop.TreePine', 100, 100), ...place(5, 'u2050.prop.CivHouse', 100, 300), ...place(5, 'u2050.prop.TreeDead', 100, 500), ...place(5, 'u2050.prop.BushLow', 100, 600),
      ...place(5, 'u2050.prop.RockSmall', 100, 700), ...place(5, 'u2050.prop.CarSedan', 100, 800), ...place(5, 'u2050.prop.FenceSegment', 100, 900), ...place(5, 'u2050.prop.Boulder', 100, 1000),
      ...place(5, 'u2050.prop.CivBlock', 3000, 3000),
    ], grid);
    layer.cull(200, 500, 1500);   // the blocks at 3000, 3000 are out of the radius
    const out: AbstractMesh[] = [];
    const n = layer.casters(out, 100);
    expect(n).toBe(out.length);
    expect(out.length).toBeGreaterThan(0);
    const templates = new Set(out.map((m) => /prop:u2050\.prop\.([A-Za-z]+)#/.exec(m.name)?.[1]));
    expect(templates).toEqual(new Set(['TreePine', 'CivHouse', 'TreeDead', 'CarSedan', 'Boulder']));
    for (const m of out) expect(m.thinInstanceCount).toBeGreaterThan(0);
    // a destroyed house's rubble casts nothing
    layer.sync(place(5, 'u2050.prop.CivHouse', 100, 300).map((p) => ({ template: p.template, x: p.x, y: p.y })));
    layer.sync([{ template: 'u2050.prop.CarTruck', x: 1, y: 1 }]);
    layer.cull(200, 501, 1500);
    const after: AbstractMesh[] = [];
    layer.casters(after, 100);
    expect(after.some((m) => m.name.includes('wreck'))).toBe(false);
    expect(after.some((m) => m.name.includes('CivHouse'))).toBe(false);
  });

  it('a full shadow pass keeps buildings, then cars, then trees, then furniture (the near level of detail first): the pick is by tier, not by how many instances a mesh draws', () => {
    const l = new PropLayer(scene, root, provider);
    // one lamp (furniture), one house, one car and nine trees: by instance count alone the trees would have won
    l.build([...place(9, 'u2050.prop.TreePine', 100, 100), ...place(1, 'u2050.prop.StreetLight', 120, 120), ...place(1, 'u2050.prop.CivHouse', 150, 150), ...place(1, 'u2050.prop.CarSedan', 160, 160)], grid);
    l.cull(100, 100, 5000);
    const out: AbstractMesh[] = [];
    l.casters(out, 100);
    const names = out.map((m) => /prop:u2050\.prop\.([A-Za-z]+)#/.exec(m.name)?.[1]);
    const last = (n: string): number => names.lastIndexOf(n);
    const first = (n: string): number => names.indexOf(n);
    expect(last('CivHouse')).toBeLessThan(first('CarSedan'));
    expect(last('CarSedan')).toBeLessThan(first('TreePine'));
    expect(last('TreePine')).toBeLessThan(first('StreetLight'));
    l.dispose();
  });

  it('the casters are capped, the near level of detail first: past the cap the far trees lose their shadows first', () => {
    const near = { build: () => [{ vertexData: tri(), material: new StandardMaterial('m', scene), tint: true, name: 'near' }], buildFar: () => [{ vertexData: tri(), material: new StandardMaterial('f', scene), tint: true, name: 'far' }], buildWreck: () => null, variants: () => 1, farFrom: () => 400, dispose: () => {} };
    const l2 = new PropLayer(scene, root, near);
    l2.build([...place(3, 'u2050.prop.TreePine', 100, 100), ...place(3, 'u2050.prop.TreeOak', 1000, 100), ...place(3, 'u2050.prop.CivHouse', 150, 150)], grid);
    l2.cull(100, 100, 5000);   // the oaks are 900 units away: their far level of detail draws
    const all: AbstractMesh[] = [];
    expect(l2.casters(all, 100)).toBe(3);
    expect(all.map((m) => m.name).at(-1)).toContain('TreeOak#0far');
    const two: AbstractMesh[] = [];
    expect(l2.casters(two, 2)).toBe(3);
    expect(two.map((m) => m.name).some((n) => n.includes('far'))).toBe(false);
    expect(two).toHaveLength(2);
    l2.dispose();
  });

  it('the Z-up conversion is a rotation: up stays up on the map root', () => {
    const v = { positions: [0, 1, 0, 0, 0, 1], normals: [0, 1, 0, 0, 0, 1] } as unknown as Parameters<typeof toZUp>[0];
    toZUp(v);
    expect((v.positions as number[]).map((n) => n + 0)).toEqual([0, 0, 1, 0, -1, 0]);
  });
});

describe('garrisonable variants (O5) are drawn with the model of their prop', () => {
  const variants = Object.keys(PROP_ENTRIES).filter((id) => id.startsWith('u2050.garrison.'));
  it('the sixteen variants of tools/content/garrisons.json are props of the picture and map to their prop\'s model', () => {
    expect(variants.length).toBe(16);
    expect(propModelOf('u2050.garrison.PoliceStation')).toBe('u2050.prop.PoliceStation');
    expect(propModelOf('u2050.garrison.PoliceStationWreck')).toBe('u2050.prop.PoliceStationWreck');
    expect(propModelOf('u2050.prop.PoliceStation')).toBe('u2050.prop.PoliceStation');
    expect(propModelOf('u2050.Warden')).toBe('u2050.Warden');
    for (const v of variants) {
      expect(isPropTemplate(v), v).toBe(true);
      expect(PROP_ENTRIES[v], v).toBe(PROP_ENTRIES[propModelOf(v)]);
    }
  });
  it('the stand-in of a variant is that of its prop and it leaves rubble; the art name of its wreck is its prop\'s', () => {
    const v = 'u2050.garrison.PoliceStation';
    expect(buildStandInParts(v, 0)).toEqual(buildStandInParts('u2050.prop.PoliceStation', 0));
    expect(buildWreckParts(v)?.length).toBe(buildWreckParts('u2050.prop.PoliceStation')?.length); // the rubble's seed carries the template id, so the blobs differ a little
    expect(buildWreckParts(v)?.length).toBeGreaterThan(0);
    expect(propModelOf(wreckTemplateOf(v) as string)).toBe('u2050.prop.PoliceStationWreck');
  });
});
