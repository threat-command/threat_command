// Component config shapes of Milestone 3b (bridges, bridge towers and scaffolds, trains), additive to gen.rules/4 (docs/formats/ruleset.md "Milestone 3b").
//
// A gen.rules/4 pack imported before this milestone names these types with an empty config, so every field here is optional and the sim treats an absent field as the
// EA constructor default: the sim registers the factories only for content that configures them (a pack without the fields keeps its world hashes).
//
// Data classes: BridgeBehavior.cpp (`BridgeBehaviorModuleData`), BridgeTowerBehavior.cpp and BridgeScaffoldBehavior.cpp (no keys), RailroadGuideAIUpdate.cpp/h
// (`RailroadBehaviorModuleData`). FX lists, OCLs on the bridge's death, sounds and bone names stay in the skin's `unmapped`.
//
// Pure: type-only imports.

import type { ComponentConfigValidation, Desc } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';

export const SIM_COMPONENT_TYPES_M3B = ['bridge', 'bridgeTower', 'bridgeScaffold', 'ai.railroad'] as const;
export type SimComponentTypeM3b = (typeof SIM_COMPONENT_TYPES_M3B)[number];

export function isSimComponentTypeM3b(type: string): type is SimComponentTypeM3b {
  return (SIM_COMPONENT_TYPES_M3B as readonly string[]).includes(type);
}

/** `BridgeBehavior`: the scaffold motion speeds in world units per second (`LateralScaffoldSpeed`, `VerticalScaffoldSpeed`; defaults 1 per frame). */
export interface BridgeConfig {
  lateralScaffoldSpeedPerSec?: number;
  verticalScaffoldSpeedPerSec?: number;
}
/** `BridgeTowerBehavior`: one of the four corner objects that carry a bridge's damage and repair (the module has no data). */
export type BridgeTowerConfig = Record<string, never>;
/** `BridgeScaffoldBehavior`: one piece of the scaffold a repair raises over a bridge (the module has no data). */
export type BridgeScaffoldConfig = Record<string, never>;
/**
 * `RailroadBehavior`: a locomotive or carriage that follows the waypoint path through its start position. Speeds are the units per tick of the original (a train at
 * `speedMax` 5 moves 5 world units a tick, 150 a second); `acceleration`, `braking` and `friction` are the per-tick factors.
 */
export interface AiRailroadConfig {
  isLocomotive?: boolean;
  /** `PathPrefixName`: kept for the record; the track is the waypoint chain nearest the locomotive, as in the data class. */
  pathPrefixName?: string | null;
  /** `CrashFXTemplateName`: the object a destroyed train leaves (presentation: `SpecialEffectsTrainCrashObject`). */
  crashObject?: string | null;
  /** `CarriageTemplateName`, in order: the cars a locomotive creates behind itself when no car stands on the track there. */
  carriages?: string[];
  runningGarrisonSpeedMax?: number;
  killSpeedMin?: number;
  speedMax?: number;
  acceleration?: number;
  braking?: number;
  friction?: number;
  waitAtStationMs?: number;
}

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const nstr: Desc = { k: 'nullable', of: str };
const strs: Desc = { k: 'arr', of: str };
const obj = (props: { readonly [key: string]: Desc }, optional: readonly string[] = []): Desc => ({ k: 'obj', props, optional });

export const COMPONENT_CONFIG_DESCRIPTORS_M3B: { readonly [T in SimComponentTypeM3b]: Desc } = {
  'bridge': obj({ lateralScaffoldSpeedPerSec: num, verticalScaffoldSpeedPerSec: num }, ['lateralScaffoldSpeedPerSec', 'verticalScaffoldSpeedPerSec']),
  'bridgeTower': obj({}),
  'bridgeScaffold': obj({}),
  'ai.railroad': obj(
    {
      isLocomotive: bool, pathPrefixName: nstr, crashObject: nstr, carriages: strs, runningGarrisonSpeedMax: num, killSpeedMin: num,
      speedMax: num, acceleration: num, braking: num, friction: num, waitAtStationMs: num,
    },
    ['isLocomotive', 'pathPrefixName', 'crashObject', 'carriages', 'runningGarrisonSpeedMax', 'killSpeedMin', 'speedMax', 'acceleration', 'braking', 'friction', 'waitAtStationMs'],
  ),
};

export function validateComponentConfigM3b(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeM3b(type)) return { ok: false, errors: [{ path: '', message: `not a Milestone 3b component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  return validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_M3B[type], config);
}
