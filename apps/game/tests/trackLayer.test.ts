// The tread marks (WP-B, apps/game/src/render/trackLayer.ts): a tracked unit that drives leaves a ring buffer of edges that is drawn as terrain-hugging geometry, and the edges are also
// handed to the decal layer's books. The decal layer WP-C built (`terrainDecals.ts`) keeps edges and draws none, so the marks must be drawn here whatever decal layer is installed:
// they once were not drawn at all once a non-counting decal layer existed (solar.io: "there are no tracks when vehicles move").
import { NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LookFrame } from '@threat-command/client/look/contracts';
import { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import { createTracksSubsystem } from '../src/render/trackLayer';
import { lookLink } from '../src/render/lookLink';

let engine: NullEngine;
let scene: Scene;
let root: TransformNode;
let ctx: LookSceneContext;
let forwarded: number;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function frame(nowMs: number, id: 'low' | 'medium' | 'high' = 'high'): LookFrame {
  const camera = { x: 0, y: 0, yaw: 0, zoom: 300, width: 1920, height: 1080, heightAt: () => 0, groundAt: () => ({ x: 0, y: 0 }) };
  return {
    dt: 0.033, nowMs, tick: Math.floor(nowMs / 33), alpha: 0, camera, snapshot: { tick: 1, cur: new Map(), prev: new Map(), kindsOf: () => [] }, eventsOfTick: [], viewer: 1, map: null,
    lod: { id, maxTankTrackEdges: 100, maxTankTrackOpaqueEdges: 25, maxTankTrackFadeTicks: 900, useShadowVolumes: true, useTreeSway: true } as never,
  } as unknown as LookFrame;
}

function fakeUnits(): never {
  const template = {
    unit: { visualStates: { parts: [{ trackMarks: { asset: 'tracks/EXTrackMarks.png' } }] } },
    textureBlob: (): Promise<string | null> => Promise.resolve(PNG),
  };
  const skin = { boneNode: () => null };
  return { forEachSkinned: (cb: (id: number, skin: unknown, template: unknown, root: TransformNode, ghost: boolean) => void) => cb(7, skin, template, root, false) } as never;
}

beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  root = new TransformNode('tank', scene);
  forwarded = 0;
  // a decal layer that is NOT the counting stand-in, like WP-C's real one
  const decals = { addTrackEdge: () => { forwarded++; }, addScorch: () => undefined, trackEdges: () => [], clear: () => undefined, counters: () => ({ scorches: 0, trackEdges: forwarded }) };
  ctx = { scene, engine, world: new WorldLookUniforms(), isOn: () => true, decals, poseOf: () => ({ masked: false, contained: false, dead: false, airborne: false }) } as unknown as LookSceneContext;
  lookLink.reset();
});
afterEach(() => { lookLink.reset(); scene.dispose(); engine.dispose(); });

/** Drives the tank along +x for `steps` frames of 12 units and returns the subsystem. */
async function drive(steps: number, id: 'low' | 'medium' | 'high' = 'high') {
  const sub = createTracksSubsystem(ctx)!;
  lookLink.units = fakeUnits();
  let t = 0;
  // the first frame starts the texture load; let it land before the tank drives
  root.position.set(0, 0, 0);
  sub.update(frame(t, id));
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 1; i <= steps; i++) {
    t += 33;
    root.position.set(12 * i, 0, 0);
    sub.update(frame(t, id));
  }
  return sub;
}

describe('the tread marks of a driving tank', () => {
  it('are drawn as geometry even when the decal layer is not the counting stand-in, and the edges also reach the decal layer', async () => {
    const sub = await drive(8);
    const c = sub.counters!();
    expect(c.tracked).toBe(1);
    expect(c.edges).toBeGreaterThanOrEqual(6);
    expect(c.drawnEdges).toBeGreaterThanOrEqual(6);
    expect(c.layers).toBe(1);
    expect(forwarded).toBe(c.edges);
    const mesh = scene.getMeshByName('tracks:tracks/EXTrackMarks.png')!;
    expect(mesh.isEnabled()).toBe(true);
    expect(mesh.getTotalVertices()).toBeGreaterThan(0);
  });

  it('are not left when the tank stands still, and not at Low detail (MaxTankTrackEdges 0)', async () => {
    const still = await drive(0);
    expect(still.counters!().drawnEdges).toBe(0);
    const low = await drive(8, 'low');
    expect(low.counters!().edges).toBe(0);
  });
});
