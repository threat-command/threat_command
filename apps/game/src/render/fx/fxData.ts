// Owner: WP-A (Particles and FX). The skin documents and textures the FX subsystems read, and the light pulses they share.
//
// A look subsystem is built by a factory that gets the scene context only (`LookSceneContext`): the context has no way to the game data. `app.ts` hands the one `GameDataSource` to
// `setFxDataSource` once, in its constructor (the one line WP-A adds to it, documented in docs/client/fx.md), and the FX subsystems read the documents through it when the install is open.
// The light pulses of the FX lists are queued here by the particle subsystem and drawn by the `lightPulses` one: two subsystems, one queue per scene.
import type { LightPulse } from '@threat-command/client/fx/index';
import type { Scene } from '@babylonjs/core';

/** What the FX subsystems use of `GameDataSource` (structurally; the class satisfies it). */
export interface FxDataSource {
  readonly isOpen: boolean;
  skinDoc(doc: 'particles' | 'fxLists' | 'damageFx' | 'objectFx', key?: string): Promise<unknown | null>;
  skinFile(path: string): Promise<Uint8Array | null>;
}

let source: FxDataSource | null = null;
export function setFxDataSource(s: FxDataSource | null): void { source = s; }
export function fxDataSource(): FxDataSource | null { return source; }

/** The pulses queued by the FX lists that the light subsystem has not taken yet. */
export interface FxShared {
  pulses: LightPulse[];
  /** Counters the QA hook reports. */
  pulsesSeen: number;
  /** The particle subsystem has the install's documents and is drawing: the stand-in effects of `EffectStandIns` stand down. */
  live: boolean;
}
const byScene = new WeakMap<Scene, FxShared>();
export function fxShared(scene: Scene): FxShared {
  // a registry test builds a subsystem with no scene at all: that gets a throwaway record rather than a throw
  if (typeof scene !== 'object' || scene === null) return { pulses: [], pulsesSeen: 0, live: false };
  let s = byScene.get(scene);
  if (s === undefined) { s = { pulses: [], pulsesSeen: 0, live: false }; byScene.set(scene, s); }
  return s;
}

/** Whether the real FX are live for this scene (the particle subsystem is ready). */
export function fxLive(scene: Scene): boolean { return typeof scene === 'object' && scene !== null && byScene.get(scene)?.live === true; }
