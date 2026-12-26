// The depth map the contact shading reads (render/contactDepth.ts): which meshes it draws, and that it exists only while the slice is on.
import { ArcRotateCamera, MeshBuilder, NullEngine, Scene, TransformNode, Vector3, type AbstractMesh } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContactDepth, isContactMeshName } from '../src/render/contactDepth';

describe('what the contact depth pass draws', () => {
  it('terrain, near props, bridges, building sites and units: not far-LOD props, sky, water, roads, decals or markers', () => {
    expect(isContactMeshName('terrain_7', [])).toBe(true);
    expect(isContactMeshName('prop:u2050.prop.CivHouse#0.BODY0', [])).toBe(true);
    expect(isContactMeshName('prop:u2050.prop.TreeOak#1.TR0', [])).toBe(true);
    expect(isContactMeshName('bridge:u2050.bridge.Span:kit', [])).toBe(true);
    expect(isContactMeshName('site1436Slab', ['site1436'])).toBe(true);
    expect(isContactMeshName('node4', ['HULL', 'node2', '__root__', 'unit:u2050.Mason#143'])).toBe(true);
    // the far level of detail starts 400 units out, where the shade is a pixel wide
    expect(isContactMeshName('prop:u2050.prop.TreeOak#1far.TR0', [])).toBe(false);
    expect(isContactMeshName('prop:u2050.prop.TreePine#2far.CA1', [])).toBe(false);
    for (const n of ['atmos_sky', 'generic_sky', 'water2050', 'roads:u2050.road.Asphalt', 'mapDecals', 'selectionRing']) expect(isContactMeshName(n, ['__root__']), n).toBe(false);
  });
});

describe('the contact depth map', () => {
  let engine: NullEngine; let scene: Scene; let cam: ArcRotateCamera;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); cam = new ArcRotateCamera('cam', 0, 1, 100, Vector3.Zero(), scene); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('is drawn each frame from the camera\'s own meshes that it wants, and freed completely on dispose', () => {
    const terrain = MeshBuilder.CreateBox('terrain_1', { size: 1 }, scene);
    const prop = MeshBuilder.CreateBox('prop:u2050.prop.CivHouse#0.BODY0', { size: 1 }, scene);
    const far = MeshBuilder.CreateBox('prop:u2050.prop.TreeOak#0far.TR0', { size: 1 }, scene);
    const sky = MeshBuilder.CreateBox('atmos_sky', { size: 1 }, scene);
    const unitRoot = new TransformNode('unit:u2050.Mason#1', scene);
    const hull = MeshBuilder.CreateBox('node4', { size: 1 }, scene);
    hull.parent = unitRoot;
    for (const m of [terrain, prop, far, sky, hull]) m.alwaysSelectAsActiveMesh = true;

    const before = scene.customRenderTargets.length;
    const c = new ContactDepth(scene, cam, engine, false, 0.5);
    expect(scene.customRenderTargets).toHaveLength(before + 1);
    scene.render();
    const names = (c.map.renderList as AbstractMesh[]).map((m) => m.name).sort();
    expect(names).toEqual(['node4', 'prop:u2050.prop.CivHouse#0.BODY0', 'terrain_1']);

    const map = c.map;
    c.dispose();
    expect(scene.customRenderTargets).toHaveLength(before);
    expect(scene.textures.includes(map)).toBe(false);   // `DepthRenderer.dispose` alone leaves an unregistered map behind (a leak that grew with every rung change)
  });
});
