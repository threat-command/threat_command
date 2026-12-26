// A map object that cannot be built (no visual states in the pack, a missing model, a throw) must not stand on the map as a magenta wireframe cube in the game: EA draws nothing for an
// object it cannot draw. The failure is counted in the layer's diagnostics (`placeholders`, `skipped.failed`, `problems`). The viewer, a QA tool, still asks for the stand-in.
import { NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ObjectLayer } from '../../src/map/objectLayer';

let engine: NullEngine;
let scene: Scene;

beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
afterEach(() => { scene.dispose(); engine.dispose(); });

/** A skin pack that has nothing at all: every object's visual states are missing. */
const emptyPack = { has: () => Promise.resolve(false), read: () => Promise.reject(new Error('empty')), list: () => Promise.resolve([]) } as never;

const object = (name: string, x: number) => ({ object: name, position: [x, 10, 0], angle: 0, team: null, snowModels: false, nightModels: false });
const map = { objects: [object('RockA', 10), object('RockA', 20), object('RockA', 30), object('RockB', 40)], teams: [], weather: 'normal' } as never;
const look = { playerColors: {}, timeOfDay: 'morning' } as never;
const grid = { samplesX: 8, samplesY: 8, border: 0, heights: new Uint8Array(64) };

const standIns = (): number => scene.meshes.filter((m) => m.name.endsWith(':placeholder')).length;

describe('map objects that cannot be built', () => {
  it('draw nothing in the game and are counted in the diagnostics', async () => {
    const layer = new ObjectLayer(scene, new TransformNode('root', scene), emptyPack);
    const snap = await layer.build(map, look, grid);
    expect(standIns()).toBe(0);
    expect(snap.instances).toBe(0);
    expect(snap.placeholders).toBe(2); // two prototypes failed
    expect(snap.skipped['failed']).toBe(4); // four placements
    expect(snap.problems.map((p) => p.object).sort()).toEqual(['RockA', 'RockB']);
    expect(snap.problems[0]?.note).toBe('no visual states in the pack');
  });

  it('draw the magenta stand-in when the caller asks for it (the viewer)', async () => {
    const layer = new ObjectLayer(scene, new TransformNode('root', scene), emptyPack, true);
    const snap = await layer.build(map, look, grid);
    expect(standIns()).toBe(2);
    expect(snap.instances).toBe(4);
    expect(snap.placeholders).toBe(2);
    expect(snap.skipped['failed']).toBeUndefined();
  });
});
