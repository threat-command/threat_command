// The Nanite Cloud on the scene (render/fx/fieldRenderer.ts, swarmRenderer.ts), on a NullEngine: one draw call of motes a cloud, as many as the quality allows, in its own player's colour, gone with
// the cloud, and nothing made anew for the next one.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArcRotateCamera, NullEngine, Scene, ShaderMaterial, Vector3 } from '@babylonjs/core';
import type { Mesh } from '@babylonjs/core';
import { parseFieldLooks } from '@threat-command/client/fx/index';
import type { FieldLooks } from '@threat-command/client/fx/index';
import type { LookEvent, LookPose } from '@threat-command/client/look/contracts';
import { FieldRenderer } from '../src/render/fx/fieldRenderer';
import type { TextureCache } from '../src/render/fx/textures';

const CLOUD = 'u2050.DroneCloudSwarm';
const looks = parseFieldLooks({
  schema: 'gen.field-looks/0', sprites: { flame: 'f.png', smoke: 's.png', spark: 'k.png', glint: 'g.png', mote: 'm.png' },
  fields: [{ object: CLOUD, look: 'cloud', radius: 225, lifetimeTicks: 600 }],
}) as FieldLooks;
const at = (id: number, owner: number, x: number): LookPose => ({ id, template: CLOUD, owner, x, y: 500, z: 150, yaw: 0, dead: false }) as unknown as LookPose;
const cur = (...ps: LookPose[]): Map<number, LookPose> => new Map(ps.map((p) => [p.id, p]));
const born = (id: number, tick: number): LookEvent => ({ type: 'objectCreated', tick, id, template: CLOUD, owner: 1 });
const COLORS: Record<number, string> = { 1: '#2f6de0', 2: '#e0382c' };

describe('the Nanite Cloud on the scene', () => {
  let engine: NullEngine;
  let scene: Scene;
  let fields: FieldRenderer;
  const frame = (time: number, poses: Map<number, LookPose>, events: LookEvent[] = []): void => fields.update(time, poses, events, () => 0, { x: 0, y: -1, z: 0 });
  const swarms = (): Mesh[] => (scene.meshes as Mesh[]).filter((m) => m.name === 'fx-swarm');
  const shown = (): Mesh[] => swarms().filter((m) => m.isEnabled());
  const color = (m: Mesh): number[] => ((m.material as ShaderMaterial) as unknown as { _vectors3: Record<string, Vector3> })._vectors3['uOwner']!.asArray().map((v) => Math.round(v * 255));

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
    fields = new FieldRenderer(scene, { get: () => null } as unknown as TextureCache, looks, (o) => COLORS[o] ?? '#888888');
  });
  afterEach(() => { fields.dispose(); scene.dispose(); engine.dispose(); });

  it('is one mesh of motes, as many as the quality allows, never a mesh a mote', () => {
    frame(110, cur(at(90, 1, 1000)), [born(90, 100)]);
    expect(shown().length).toBe(1);
    expect(fields.swarmMotes).toBe(20000);
    const meshes = scene.meshes.length;
    fields.setDensity(0.5);
    frame(111, cur(at(90, 1, 1001)));
    expect(fields.swarmMotes).toBe(10000);
    fields.setDensity(0);
    frame(112, cur(at(90, 1, 1002)));
    expect(fields.swarmMotes).toBe(4000);
    expect(scene.meshes.length).toBe(meshes);
  });

  it('two clouds at once each have their own player\'s colour, motes and edge', () => {
    frame(110, cur(at(90, 2, 1000), at(91, 1, 1600)), [born(90, 100), born(91, 100)]);
    expect(shown().map(color)).toEqual([[224, 56, 44], [47, 109, 224]]);
    const edges = (scene.meshes as Mesh[]).filter((m) => /^fx-field-9[01]$/.test(m.name));
    expect(edges.map(color)).toEqual([[224, 56, 44], [47, 109, 224]]);
  });

  it('the picture goes with the cloud, and the next cloud takes the same mesh and program', () => {
    frame(110, cur(at(90, 1, 1000)), [born(90, 100)]);
    const [first] = shown();
    frame(700, cur());
    expect(shown()).toEqual([]);
    expect(fields.swarmMotes).toBe(0);
    expect(fields.patchCount).toBe(0);
    frame(910, cur(at(95, 2, 400)), [born(95, 900)]);
    expect(shown()).toEqual([first]);
    expect(swarms().length).toBe(1);
    expect(color(first as Mesh)).toEqual([224, 56, 44]);
  });

  it('leaves nothing on the scene when the match is thrown away', () => {
    frame(110, cur(at(90, 2, 1000), at(91, 1, 1600)), [born(90, 100), born(91, 100)]);
    frame(112, cur(at(91, 1, 1600)));
    fields.dispose();
    expect(scene.meshes.length).toBe(0);
  });
});
