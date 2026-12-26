// Explosion debris must not read as holes: the chunk is lit, in the colour of the object that died (EA draws a debris piece from the dead object's own model and house colour).
import { NullEngine, Scene, StandardMaterial } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LookBus } from '@threat-command/client/look/bus';
import type { FxDebrisNuggetV0 } from '@threat-command/packs';
import { createDebrisSubsystem } from '../src/render/debris';
import { debrisColors, hexToRgb, luma } from '../src/render/debrisTint';
import { lookLink } from '../src/render/lookLink';

describe('debris colours (pure)', () => {
  it('are never dark, whatever the owner colour (black included) or the variant', () => {
    for (const hex of [null, '#000000', '#101030', '#ff0000', '#3366ff', '#ffffff']) for (let v = 0; v < 8; v++) {
      const c = debrisColors(hex, v);
      const lit = c.diffuse.map((d, i) => d + (c.emissive[i] as number)) as [number, number, number];
      expect(luma(lit), `${hex} ${v}`).toBeGreaterThanOrEqual(0.25);
    }
  });
  it('take the owner colour: a red owner gives redder chunks than a blue one', () => {
    const r = debrisColors('#ff2020', 0).diffuse;
    const b = debrisColors('#2040ff', 0).diffuse;
    expect(r[0]).toBeGreaterThan(b[0]);
    expect(b[2]).toBeGreaterThan(r[2]);
  });
  it('reads hex colours and rejects the rest', () => {
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(hexToRgb('nope')).toBeNull();
    expect(hexToRgb(null)).toBeNull();
  });
});

describe('the debris subsystem', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { lookLink.debrisSource = null; lookLink.units = null; scene.dispose(); engine.dispose(); });

  it('draws chunks that are lit and tinted by the owner of the object that died, not black', () => {
    const bus = new LookBus();
    createDebrisSubsystem({ scene, isOn: () => true, bus, world: {} } as never);
    const nugget = { models: ['x'], count: 6, mass: 1, disposition: ['sendItOut'], dispositionIntensity: 1, offset: [0, 0, 0], minForceMagnitude: 0, maxForceMagnitude: 0, minForcePitch: 0, maxForcePitch: 0, spinRate: -1, yawRate: 0, rollRate: 0, pitchRate: 0, minLifetime: 30, maxLifetime: 60, fadeIn: false, fadeOut: true, fadeTicks: 10, bounciness: 0.3, friction: 0.5, particleSystem: null, finalFx: null, bounceSound: null } as unknown as FxDebrisNuggetV0;
    lookLink.debrisSource = () => [nugget];
    lookLink.units = { procedural: true, ownerHexOf: (id: number) => (id === 7 ? '#ff2020' : '#2040ff') } as never;
    bus.emit({ type: 'oclRequested', ocl: 'X', pos: { x: 0, y: 0, z: 0 }, source: 7, tick: 1 } as never);
    bus.emit({ type: 'oclRequested', ocl: 'X', pos: { x: 50, y: 0, z: 0 }, source: 8, tick: 1 } as never);
    const chunks = scene.meshes.filter((m) => m.name.startsWith('debris'));
    expect(chunks.length).toBeGreaterThanOrEqual(12);
    const red: number[] = [], blue: number[] = [];
    for (const m of chunks) {
      const mat = m.material as StandardMaterial;
      const lit = luma({ 0: mat.diffuseColor.r + mat.emissiveColor.r, 1: mat.diffuseColor.g + mat.emissiveColor.g, 2: mat.diffuseColor.b + mat.emissiveColor.b, length: 3 } as unknown as [number, number, number]);
      expect(lit, m.name).toBeGreaterThanOrEqual(0.25);
      (mat.diffuseColor.r > mat.diffuseColor.b ? red : blue).push(lit);
    }
    expect(red.length).toBeGreaterThan(0);
    expect(blue.length).toBeGreaterThan(0);
  });

  it('draws no box debris in Zero Hour (the engine looks are off), even when a debris source exists', () => {
    const bus = new LookBus();
    createDebrisSubsystem({ scene, isOn: () => true, bus, world: {} } as never);
    const nugget = { models: ['x'], count: 6, mass: 1, disposition: ['sendItOut'], dispositionIntensity: 1, offset: [0, 0, 0], minForceMagnitude: 0, maxForceMagnitude: 0, minForcePitch: 0, maxForcePitch: 0, spinRate: -1, yawRate: 0, rollRate: 0, pitchRate: 0, minLifetime: 30, maxLifetime: 60, fadeIn: false, fadeOut: true, fadeTicks: 10, bounciness: 0.3, friction: 0.5, particleSystem: null, finalFx: null, bounceSound: null } as unknown as FxDebrisNuggetV0;
    lookLink.debrisSource = () => [nugget];
    lookLink.units = { procedural: false, ownerHexOf: () => '#ff2020' } as never;
    bus.emit({ type: 'oclRequested', ocl: 'X', pos: { x: 0, y: 0, z: 0 }, source: 7, tick: 1 } as never);
    expect(scene.meshes.filter((m) => m.name.startsWith('debris')).length).toBe(0);
    lookLink.units = null; // no unit layer at all: nothing either
    bus.emit({ type: 'oclRequested', ocl: 'X', pos: { x: 0, y: 0, z: 0 }, source: 7, tick: 1 } as never);
    expect(scene.meshes.filter((m) => m.name.startsWith('debris')).length).toBe(0);
  });
});
