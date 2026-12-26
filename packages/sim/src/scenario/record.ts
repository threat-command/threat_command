// `--record` (plan 10.1): write the sampled hashes into a scenario. Returns new JSON text; the CLI writes the file.
// Re-recording changes golden data, so the commit message of a re-record must say which behaviour changed.

import type { CompiledMission, ScenarioCommand, ScenarioV0 } from '@threat-command/packs/sim';
import type { LoggedCommand, Vec2, VictoryMode, World } from '../contracts';
import type { ScenarioResult } from './run';

/** The scenario with `hashes` replaced by the run's samples. Other fields keep their order and values. */
export function withRecordedHashes(sc: ScenarioV0, result: ScenarioResult): ScenarioV0 {
  // Milestone 6: a scenario with computer players also records the controller hashes (all-zero lists are not written)
  const hasControllers = result.controllerHashes.some((h) => h !== '00000000');
  return { ...sc, hashes: { every: result.hashes.every, values: [...result.hashes.values], ...(hasControllers ? { controllers: [...result.controllerHashes] } : {}) } };
}

/** Stable pretty JSON for scenario files: two-space indent, trailing newline. */
export function scenarioJson(sc: ScenarioV0): string {
  return `${JSON.stringify(sc, null, 2)}\n`;
}

/**
 * A command log (`World.commandLog()`) as scenario commands: objects as `#<id>` refs, players by `playerId(index)`, `build` yaw in exact radians, controller
 * commands with `source: "ai"`. Replaying the result in a scenario whose objects get the same ids (same setup, same seed) gives the same world; with
 * `run.controllers: "off"` it replays a game that had controllers. `debug.spawn` has no scenario form and throws.
 */
export function logToScenarioCommands(log: readonly LoggedCommand[], playerId: (index: number) => string): ScenarioCommand[] {
  const vec = (v: unknown): [number, number] => [(v as { x: number }).x, (v as { y: number }).y];
  return log.map(({ tick, command, source }) => {
    if (command.type === 'debug.spawn') throw new Error('debug.spawn has no scenario form');
    const out: ScenarioCommand = { tick, player: playerId(command.player), type: command.type };
    for (const [key, value] of Object.entries(command)) {
      if (key === 'type' || key === 'player') continue;
      switch (key) {
        case 'objects': out.objects = (value as number[]).map((id) => `#${id}`); break;
        case 'objs': out.objs = (value as number[]).map((id) => `#${id}`); break; // the selection of a selection power (FI-7 A3)
        case 'target':
        case 'passenger': out[key] = `#${value as number}`; break;
        case 'at': if (command.type === 'mission.spawnTeam') out.area = value as string; else out.at = vec(value); break; // the director's spawn names an area by id
        case 'pos': out.pos = vec(value); break;
        case 'points': out.points = (value as Vec2[]).map(vec); break; // the patrol loop (`patrol`)
        case 'to':
          if (typeof value === 'number') out.toPlayer = playerId(value); // debug.giveMoney, debug.addSkillPoints, debug.reveal name a player
          else out.to = value === null ? null : vec(value);
          break;
        case 'yaw': out.yawRad = value as number; break;
        case 'targetPlayer': out.targetPlayer = playerId(value as number); break; // the hack's victim
        default: out[key] = value;
      }
    }
    if (command.type === 'debug.reveal') delete out.amount;
    if (source === 'ai') out.source = 'ai';
    return out;
  });
}

/**
 * The game's start settings a scenario must repeat to replay the world's command log with the same hashes: today the build queue size (`queueLimit`) and the no-rush window (`noRushTicks`), each absent when the game
 * did not set one). Spread into the scenario next to `logToScenarioCommands`' commands.
 */
export function startSettingsOf(world: World): { queueLimit?: number; noRushTicks?: number; superweaponRestriction?: number; victoryMode?: VictoryMode; mission?: CompiledMission } {
  return {
    ...(world.missionSpec === undefined ? {} : { mission: world.missionSpec }), // Campaign: the compiled mission (a replay with the director off still needs its objectives, teams and start groups)
    ...(world.queueLimit === null ? {} : { queueLimit: world.queueLimit }),
    ...(world.noRushTicks === null ? {} : { noRushTicks: world.noRushTicks }),
    ...(world.superweaponRestriction === null || world.superweaponRestriction === 0 ? {} : { superweaponRestriction: world.superweaponRestriction }),
    ...(world.victoryMode === 'annihilation' ? {} : { victoryMode: world.victoryMode }),
  };
}
