// A one-mesh 2050 defence (Rotary Turret, Interceptor, Rail Battery) has no TURRET node, so its gun could not turn toward its target. `splitTurretHead` cuts the head off the base when the
// model loads: the head hangs under a `TURRET` node at the model's vertical axis. These tests build a tiny model in the Rotary Turret's shape (a low base, a high head, W3D-style root
// turned -90 degrees about X so local Z is up) and check the cut, that the pieces stay where they were, and that turning the pivot swings the head and nothing else.
import { AssetContainer, Mesh, NullEngine, Quaternion, Scene, TransformNode, Vector3, VertexData } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partitionByHeight, splitTurretHead, SPLIT_MESH, SPLIT_PIVOT, TURRET_SPLITS } from '../src/render/turretSplit';

describe('partitionByHeight', () => {
  it('puts a triangle in the head when its centroid is above the cut, else in the base', () => {
    const y = [0, 0, 0, 3, 3, 3, 0, 3, 3];
    // triangle 0 (vertices 0,1,2) is flat on the floor; triangle 1 (3,4,5) is high; triangle 2 (6,7,8) has centroid 2 (> 1.5)
    const { head, base } = partitionByHeight([0, 1, 2, 3, 4, 5, 6, 7, 8], (v) => y[v] as number, 1.5);
    expect(base).toEqual([0, 1, 2]);
    expect(head).toEqual([3, 4, 5, 6, 7, 8]);
  });
});

describe('splitTurretHead', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** Two flat triangles in W3D coordinates (x forward, z up under the -90 degree root): one at z = 0.5 (the base), one at z = 2.5 (the head, with its far corner 2 forward of the axis). */
  function model(): { container: AssetContainer; mesh: Mesh } {
    const container = new AssetContainer(scene);
    const rootNode = new TransformNode('__root__', scene);
    const root = new TransformNode('ROTARY-TURRET', scene);
    root.parent = rootNode;
    root.rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), -Math.PI / 2);
    const hull = new TransformNode('HULL', scene);
    hull.parent = root;
    const mesh = new Mesh('body', scene);
    const vd = new VertexData();
    vd.positions = [-1, -1, 0.5, 1, -1, 0.5, 0, 1, 0.5, /* head */ -0.5, -0.5, 2.5, 2, 0, 2.5, -0.5, 0.5, 2.5];
    vd.indices = [0, 1, 2, 3, 4, 5];
    vd.applyToMesh(mesh);
    mesh.parent = hull;
    container.transformNodes.push(rootNode, root, hull);
    container.meshes.push(mesh);
    return { container, mesh };
  }

  /** The scene-space positions of a mesh's vertices. */
  function worldPoints(m: Mesh): Vector3[] {
    m.computeWorldMatrix(true);
    const p = m.getVerticesData('position') as number[];
    const out: Vector3[] = [];
    for (let i = 0; i < p.length; i += 3) out.push(Vector3.TransformCoordinates(new Vector3(p[i], p[i + 1], p[i + 2]), m.getWorldMatrix()));
    return out;
  }

  it('has an entry for each of the three one-mesh defences', () => {
    expect(Object.keys(TURRET_SPLITS).sort()).toEqual(['interceptor', 'rail-battery', 'rotary-turret']);
  });

  it('leaves a model with no entry whole', () => {
    const { container, mesh } = model();
    container.transformNodes.find((n) => n.name === 'ROTARY-TURRET')!.name = 'BLOCKHOUSE';
    expect(splitTurretHead(container, scene)).toBe(false);
    expect(mesh.getIndices()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(container.transformNodes.some((n) => n.name === SPLIT_PIVOT)).toBe(false);
  });

  it('cuts the head onto a TURRET node without moving either piece', () => {
    const { container, mesh } = model();
    const before = worldPoints(mesh);
    expect(splitTurretHead(container, scene)).toBe(true);
    const pivot = container.transformNodes.find((n) => n.name === SPLIT_PIVOT)!;
    const head = container.meshes.find((m) => m.name === SPLIT_MESH) as Mesh;
    expect(pivot.parent?.name).toBe('HULL');
    expect(head.parent).toBe(pivot);
    expect(mesh.getIndices()).toEqual([0, 1, 2]);
    expect(head.getIndices()).toEqual([3, 4, 5]);
    // every vertex is exactly where it was: head vertices 3..5 are the same points of the original buffer
    const after = worldPoints(head);
    for (let i = 0; i < before.length; i++) expect(Vector3.Distance(after[i] as Vector3, before[i] as Vector3), `vertex ${i}`).toBeLessThan(1e-4);
    // the pivot stands on the base's vertical axis (spec pivot [-0.45, 0]): world x -0.45, z 0
    pivot.computeWorldMatrix(true);
    const at = pivot.getAbsolutePosition();
    expect([+at.x.toFixed(3), +at.z.toFixed(3)]).toEqual([-0.45, 0]);
  });

  it('draws the head the same way round as the model, and leaves no loose copy of it in the scene', () => {
    scene.useRightHandedSystem = true; // as in the game, where a new Mesh starts at side 0 but the glTF loader gives a model's meshes side 1
    const { container, mesh } = model();
    mesh.sideOrientation = 1;
    expect(splitTurretHead(container, scene)).toBe(true);
    const head = container.meshes.find((m) => m.name === SPLIT_MESH) as Mesh;
    expect(head.sideOrientation).toBe(1);
    expect(scene.meshes.filter((m) => m.name === SPLIT_MESH)).toHaveLength(0);
    expect(scene.transformNodes.filter((n) => n.name === SPLIT_PIVOT)).toHaveLength(0);
  });

  it('turning the TURRET node by a yaw about the up axis swings the head and leaves the base', () => {
    const { container, mesh } = model();
    expect(splitTurretHead(container, scene)).toBe(true);
    const pivot = container.transformNodes.find((n) => n.name === SPLIT_PIVOT)!;
    const head = container.meshes.find((m) => m.name === SPLIT_MESH) as Mesh;
    const baseBefore = worldPoints(mesh);
    const headBefore = worldPoints(head);
    // the game turns the node about its local Z (skin.ts): in the W3D frame under the -90 degree root, that is the scene's up axis
    pivot.rotationQuaternion = Quaternion.RotationAxis(new Vector3(0, 0, 1), Math.PI / 2);
    const baseAfter = worldPoints(mesh);
    const headAfter = worldPoints(head);
    for (let i = 0; i < baseBefore.length; i++) expect(Vector3.Distance(baseAfter[i] as Vector3, baseBefore[i] as Vector3)).toBeLessThan(1e-5);
    // the head's far corner (vertex 4, 2 forward of the model origin, 2.45 from the pivot along +x) turns a quarter about the pivot: scene height unchanged, still 2.45 from the pivot
    const corner = headAfter[4] as Vector3;
    const axis = new Vector3(-0.45, corner.y, 0);
    expect(Vector3.Distance(corner, axis)).toBeCloseTo(2.45, 3);
    expect(corner.y).toBeCloseTo((headBefore[4] as Vector3).y, 5);
    expect(Vector3.Distance(corner, headBefore[4] as Vector3)).toBeGreaterThan(3); // it really moved: chord of a quarter turn at radius 2.45 is 3.46
  });
});
