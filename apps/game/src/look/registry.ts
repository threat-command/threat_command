// Owner: P0 (Look milestone phase 0), frozen after it. The list of per-frame look subsystems, one factory each, from the files the work packages own (docs/plans/milestone-look.md 11.1).
// A package fills its factory's body (the stubs return `stubSubsystem(id)`, which does nothing); nobody edits this list or `app.ts`. An id of `LOOK_SUBSYSTEMS` with no entry here is a switch
// read through `LookHostContext.isOn(id)` where the work happens (`scorch`, `cameraShake`, `procedural`, `transitions`, `muzzle`, `sway`, `junctions`).
import type { LookSubsystemId, LookOwner } from '@threat-command/client/look/contracts';
import type { LookSceneFactory } from '@threat-command/client/look/worldLook';
import { createCloudsSubsystem, createLightMapSubsystem } from '@threat-command/client/map/clouds';
import { createSkySubsystem } from '@threat-command/client/map/sky';
import { createSnowSubsystem } from '@threat-command/client/map/snow';
import { createObjectLightSubsystem } from '@threat-command/client/map/timeOfDay';
import { createWaterSubsystem } from '@threat-command/client/map/water';
import { createMusicSubsystem } from '../audio/music';
import { createBeamsSubsystem } from '../render/beams';
import { createDebrisSubsystem } from '../render/debris';
import { createDecalShadowsSubsystem } from '../render/decalShadows';
import { createLightPulsesSubsystem } from '../render/fx/lightPulses';
import { createParticlesSubsystem } from '../render/fx/particleRenderer';
import { createShadowsSubsystem } from '../render/shadows';
import { createTracksSubsystem } from '../render/trackLayer';

export interface LookFactoryEntry { id: LookSubsystemId; owner: LookOwner; create: LookSceneFactory }

/** In call order: the world first (sky, light, clouds, water), then shadows and tracks on it, then the moving things, then particles on top, then music. */
export const LOOK_FACTORIES: readonly LookFactoryEntry[] = [
  { id: 'objectLight', owner: 'C', create: createObjectLightSubsystem },
  { id: 'sky', owner: 'C', create: createSkySubsystem },
  { id: 'clouds', owner: 'C', create: createCloudsSubsystem },
  { id: 'lightMap', owner: 'C', create: createLightMapSubsystem },
  { id: 'water', owner: 'C', create: createWaterSubsystem },
  { id: 'snow', owner: 'C', create: createSnowSubsystem },
  { id: 'shadows', owner: 'B', create: createShadowsSubsystem },
  { id: 'decalShadows', owner: 'B', create: createDecalShadowsSubsystem },
  { id: 'tracks', owner: 'B', create: createTracksSubsystem },
  { id: 'debris', owner: 'B', create: createDebrisSubsystem },
  { id: 'beams', owner: 'B', create: createBeamsSubsystem },
  { id: 'particles', owner: 'A', create: createParticlesSubsystem },
  { id: 'lightPulses', owner: 'A', create: createLightPulsesSubsystem },
  { id: 'music', owner: 'C', create: createMusicSubsystem },
];
