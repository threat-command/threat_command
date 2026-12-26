// The component mappers of Milestone 3b (bridges, towers, scaffolds, trains): module block to the typed config of `packages/packs/src/simComponentsM3b.ts`.
// Field lists and defaults are the module data classes of EA's source: BridgeBehavior.cpp (`BridgeBehaviorModuleData`), BridgeTowerBehavior.cpp and
// BridgeScaffoldBehavior.cpp (no data), RailroadGuideAIUpdate.cpp/h (`RailroadBehaviorModuleData`). Every key a mapper reads leaves the component's `unmapped`;
// FX lists, the bridge's death OCLs, sounds and bone names stay there.
import type { AiRailroadConfig, BridgeConfig, BridgeScaffoldConfig, BridgeTowerConfig } from '@threat-command/packs/sim';
import { ref } from '../refs';
import { isNone } from '../tokens';
import { framesToMs } from './shared';
import type { Scope } from './scope';

/** `LateralScaffoldSpeed` and `VerticalScaffoldSpeed` are `parseVelocityReal`: units per second in the INI; the constructor default is 1 per frame (30 a second). */
export function mapBridge(s: Scope): BridgeConfig {
  return {
    lateralScaffoldSpeedPerSec: s.r.real('LateralScaffoldSpeed', 30),
    verticalScaffoldSpeedPerSec: s.r.real('VerticalScaffoldSpeed', 30),
  };
}

export const mapBridgeTower = (_s: Scope): BridgeTowerConfig => ({});
export const mapBridgeScaffold = (_s: Scope): BridgeScaffoldConfig => ({});

/**
 * `RailroadBehaviorModuleData` (RailroadGuideAIUpdate.cpp:86): the constructor defaults are speedMax 4, acceleration 1.01, braking 0.99, friction 0.97,
 * runningGarrisonSpeedMax and killSpeedMin 1, wait at station 150 frames. `WaitAtStationTime` is `parseDurationUnsignedInt` (milliseconds in the INI).
 */
export function mapAiRailroad(s: Scope): AiRailroadConfig {
  const r = s.r;
  const carriages: string[] = [];
  for (const f of s.cur.takeAll('CarriageTemplateName')) {
    const name = f.values[0];
    if (name === undefined || isNone(name)) continue;
    const id = ref('object', name, s.ctx, s.w, 'carriages');
    if (id !== null) carriages.push(id);
  }
  const prefix = r.word('PathPrefixName');
  const crash = r.word('CrashFXTemplateName');
  return {
    isLocomotive: r.bool('IsLocomotive', false),
    pathPrefixName: prefix === undefined || isNone(prefix) ? null : prefix,
    crashObject: crash === undefined || isNone(crash) ? null : ref('object', crash, s.ctx, s.w, 'crashObject'),
    carriages,
    runningGarrisonSpeedMax: r.real('RunningGarrisonSpeedMax', 1),
    killSpeedMin: r.real('KillSpeedMin', 1),
    speedMax: r.real('SpeedMax', 4),
    acceleration: r.real('Acceleration', 1.01),
    braking: r.real('Braking', 0.99),
    friction: r.real('Friction', 0.97),
    waitAtStationMs: r.uint('WaitAtStationTime', framesToMs(150)),
  };
}

/** The mapper of each Milestone 3b component type, keyed by engine type name: exactly `SIM_COMPONENT_TYPES_M3B`. */
export const COMPONENT_MAPPERS_M3B = {
  'bridge': mapBridge,
  'bridgeTower': mapBridgeTower,
  'bridgeScaffold': mapBridgeScaffold,
  'ai.railroad': mapAiRailroad,
} as const;
