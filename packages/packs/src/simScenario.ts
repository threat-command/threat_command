// gen.scenario/5: the conformance-suite format (plan section 10.1 of Milestone 4, section 5.8 of Milestone 5, section 6.7 of
// Milestone 6, section 7.1 of Milestone 7, docs/formats/scenario.md). Owner: orchestrator (phase 0 of M6 added v2, phase 0 of M7 v3, phase 0 of M6b v4, phase 0 of the GLA milestone v5).
// Types plus `validateScenario`, which checks every field, resolves every ref and owner, and orders ticks. Pure: type-only imports, plus the overlay schema id.
//
// Compatibility (decisions M5-D8, M6-D3, M7-D2): every `gen.scenario/0`, `/1` and `/2` file is valid unchanged. v1 only added
// optional fields, new command types, new check kinds and the `skirmish` block; v2 adds `ai` players, `roster`, `run.controllers`,
// the `source` of a command, the M6 command types and the checks `victory`, `aiEvent`, `aiState`, `sight`, `cell` and `order`;
// v3 adds the top-level `overlays` (tuning overlays applied before compile) and the `overlay.apply` command (a live apply);
// v4 (Milestone 6b) adds the power, science and owner-change commands (`purchaseScience`, `specialPower`, `specialPowerShortcut`, `combatDrop`, `hackInternet`,
// `battlePlan`), the checks `power`, `science`, `rank`, `owner`, `garrison` and `stealth`, the `name` of a placed object and the `@name` refs of named map objects.
// v5 (the GLA milestone) adds the commands `enterAndCollide`, `specialPowerConstruct` and `specialPowerConstructShortcut` and the checks `contained`, `tunnel`, `disguise`,
// `setFlag`, `rider` and `exists` (docs/formats/scenario-v5.md).
// The one type `ScenarioV2` describes all six documents (`ScenarioV3` is the same type); a document that declares an older schema
// may not use the additions (the validator says which field and why). The aliases `ScenarioV1` and `ScenarioV0` keep the M4 and M5
// imports compiling.

import type { CompiledMission } from './mission.ts';
import type { OverlayV1 } from './overlay.ts';
import { OVERLAY_SCHEMA } from './overlay.ts';
import type { SimMapRecipe, SimMapV0 } from './simMap';

export const SCENARIO_SCHEMA_V0 = 'gen.scenario/0' as const;
export const SCENARIO_SCHEMA_V1 = 'gen.scenario/1' as const;
export const SCENARIO_SCHEMA_V2 = 'gen.scenario/2' as const;
export const SCENARIO_SCHEMA_V3 = 'gen.scenario/3' as const;
export const SCENARIO_SCHEMA_V4 = 'gen.scenario/4' as const;
export const SCENARIO_SCHEMA_V5 = 'gen.scenario/5' as const;
/** gen.scenario/6 (docs/formats/scenario-v6.md): v5 plus the `{ ref, logicHash }` map form. A document that names no such map is valid at v5 unchanged. */
export const SCENARIO_SCHEMA_V6 = 'gen.scenario/6' as const;
/** The schema new files are written with. */
export const SCENARIO_SCHEMA = SCENARIO_SCHEMA_V5;
export type ScenarioSchemaId = typeof SCENARIO_SCHEMA_V0 | typeof SCENARIO_SCHEMA_V1 | typeof SCENARIO_SCHEMA_V2 | typeof SCENARIO_SCHEMA_V3 | typeof SCENARIO_SCHEMA_V4 | typeof SCENARIO_SCHEMA_V5 | typeof SCENARIO_SCHEMA_V6;

export type ScenarioVec2 = readonly [number, number];

export interface ScenarioRuleset {
  /** `zh-rules` (real data, local only) or `fixture:<name>` (a synthetic ruleset built in tests/fixtures: `mini`, `base`). */
  pack: string;
  /** A semver range of the ruleset schema, `^1` (M4 rulesets), `^2` or `^3`. */
  schema: string;
}

/**
 * `stockMap` names a map of the `zh-maps` pack by id (`zh.final-crusade`). The sim does not read packs: whoever runs the
 * scenario (the CLI with `--packs`, the browser with the game data) loads the map and supplies it as a `MapSource`.
 */
export type ScenarioMap = { synthetic: SimMapRecipe } | { simMap: SimMapV0 } | { stockMap: string } | { ref: string; logicHash: string };
/**
 * `{ ref, logicHash }` (gen.scenario/6) names a map of a map library (core, player or imported) by id and by the SHA-256 of its decoded logic content
 * (docs/plans/maps-2050.md section 8). The runner refuses a map whose hash differs, naming both: a replay is never played on "close enough".
 */

export interface ScenarioPlayer {
  id: string;
  faction: string;
  enemies?: readonly string[];
  allies?: readonly string[];
  color?: number;
  // v1
  /** Starting money (default 0). */
  money?: number;
  /** `human` (default) or `computer`; the sim reads it for dock scan distance and the creation of free harvesters. */
  type?: 'human' | 'computer';
  /** Sciences the player owns at tick 0 (ruleset ids). */
  sciences?: readonly string[];
  /** Starting rank level (1..5); sets skill points to the rank's threshold. Default 1. */
  rank?: number;
  /** Completed player upgrades at tick 0 (ruleset ids). */
  upgrades?: readonly string[];
  // v2
  /** A computer player run by a controller (the engine parts' controller factory); implies `type: "computer"`. */
  ai?: ScenarioAi;
}

/** The skirmish AI of one player (decision M6-D1). */
export interface ScenarioAi { difficulty: 'easy' | 'normal' | 'hard' }
export const SCENARIO_AI_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;

/** The core roster filter inline (decision M6-D4): the ruleset ids that may be built and researched. A string names a committed roster file (`content/rosters/zh-core-m6.json`) the runner's caller resolves. */
export interface ScenarioRoster { objects: readonly string[]; upgrades: readonly string[] }

export interface ScenarioObject {
  /** Name used by commands and expectations. */
  ref: string;
  template: string;
  owner: string;
  pos: ScenarioVec2 | readonly [number, number, number];
  yawDeg?: number;
  // v1
  /** Default true. False places the object under construction at `constructionPercent` (default 0), builder-less (a dozer may resume it). */
  complete?: boolean;
  constructionPercent?: number;
  /** Object upgrades owned at tick 0 (ruleset ids); the upgrade modules run once the object exists. */
  upgrades?: readonly string[];
  /** Supply boxes: a truck's load, or a warehouse's stock (overrides `startingBoxes`). */
  boxes?: number;
  // v4
  /** The object's map name (EA `Object::getName`): `@name` refs and the sim's `World.named` find it. First name wins, as on a map. */
  name?: string;
}

/**
 * `skirmish` places each player's start building and starting units the way EA's `GameLogic::startNewGame` does
 * (plan 3.9) and, with `spawnMapObjects`, the map's structures, supply sources and units (plan 6.13). Real maps only:
 * `map` must be the scenario's `stockMap`. The created start objects get the refs `<player id>.start` and
 * `<player id>.unit1` ... `<player id>.unitN` (creation order), so commands and checks can name them. A skirmish
 * scenario may omit `objects`.
 */
export interface ScenarioSkirmish {
  map: string;
  spawnMapObjects: boolean;
  players: readonly { id: string; faction: string; start: number; /** v2 */ ai?: ScenarioAi }[];
}

/** Command types of `gen.scenario/0`. */
export const SCENARIO_COMMAND_TYPES_V0 = [
  'move', 'attackMove', 'attackObject', 'attackPosition', 'guardPosition', 'guardObject', 'stop', 'debug.kill', 'debug.setVeterancy',
] as const;

/** The additions of `gen.scenario/1`: one entry per `Command` of the sim's M5 union (plan 5.5). */
export const SCENARIO_COMMAND_TYPES_M5 = [
  'build', 'resumeBuild', 'repair', 'train', 'upgrade', 'cancel', 'cancelBuild', 'sell', 'setRally', 'dock', 'enter', 'evacuate', 'exit',
  'toggleOvercharge', 'debug.giveMoney', 'debug.addSkillPoints', 'debug.complete', 'debug.setUpgrade',
] as const;

/**
 * The additions of `gen.scenario/2`: the M6 command types of the sim's union (plan 6.2). `ai.giveMoney` and `ai.teleport` are accepted
 * only from `source: "ai"` (a replay of a controller's log); from a player the sim rejects them `aiOnly`.
 */
export const SCENARIO_COMMAND_TYPES_M6 = [
  'hunt', 'guardArea', 'attackArea', 'followPath', 'fireWeapon', 'switchWeapon', 'setAttackPriority', 'ai.giveMoney', 'ai.teleport', 'debug.reveal',
] as const;

/**
 * The addition of `gen.scenario/3` (Milestone 7, plan 7.2): `overlay.apply` carries the whole desired overlay stack (entries are
 * overlay documents, or file paths the caller resolves as it resolves `overlays`); `[]` is Vanilla. It names no objects.
 */
export const SCENARIO_COMMAND_TYPES_M7 = ['overlay.apply'] as const;

/**
 * The additions of `gen.scenario/4` (Milestone 6b): the power, science and owner-side commands of the sim's union. `purchaseScience` {science}; `specialPower` {objects, power, target? | pos?,
 * yawDeg?}; `specialPowerShortcut` {power, target? | pos?, yawDeg?}; `combatDrop` {objects, target? | pos?}; `hackInternet` {objects}; `battlePlan` {objects, plan}; `commandButtonHunt` {objects, button} (the skirmish AI's hunt with a command button, WP-D). `power` is a
 * special-power template id (`zh.SuperweaponParticleUplinkCannon`), `science` a science id, `plan` one of `SCENARIO_BATTLE_PLANS`.
 */
export const SCENARIO_COMMAND_TYPES_M6B = ['purchaseScience', 'specialPower', 'specialPowerShortcut', 'combatDrop', 'hackInternet', 'battlePlan', 'commandButtonHunt'] as const;
export const SCENARIO_BATTLE_PLANS = ['bombardment', 'holdTheLine', 'searchAndDestroy'] as const;

/**
 * The additions of `gen.scenario/5` (the GLA milestone): `enterAndCollide` {objects, target, kind} with `kind` one of `SCENARIO_ENTER_COLLIDE_KINDS`; `specialPowerConstruct` {objects,
 * power, pos, yawDeg? | yawRad?}; `specialPowerConstructShortcut` {power, pos, yawDeg? | yawRad?} (no `objects`: the most ready module's object is the source).
 */
export const SCENARIO_COMMAND_TYPES_GLA = ['enterAndCollide', 'specialPowerConstruct', 'specialPowerConstructShortcut'] as const;
/** Also `gen.scenario/5` (the controls fixes, 2026-10-21): `setRetaliation {player, on?}` is the options menu's Retaliation (default on); it names no objects. `guardZone {objects, at, radius}` is the 2050 Guard Area (a circle). */
export const SCENARIO_COMMAND_TYPES_CONTROLS = ['setRetaliation', 'guardZone'] as const;
/** Also `gen.scenario/5` (ways to win, docs/plans/ways-to-win.md): `surrender` {player} is the player giving up. It names no objects. */
export const SCENARIO_COMMAND_TYPES_VICTORY = ['surrender'] as const;
/**
 * Campaign (gen.scenario/6, docs/plans/campaign.md section 6): the director's commands, for a scenario that replays a mission's log with the director off (`run.controllers: "off"`) or that forges one
 * (`source: "player"`, which the sim refuses `missionOnly`). They name no objects and always act for the neutral player the mission stands for; the `player` field is any scenario player id.
 * `mission.spawnTeam` {team, area}; `mission.objective` {id, state}; `mission.end` {result}.
 */
export const SCENARIO_COMMAND_TYPES_MISSION = ['mission.spawnTeam', 'mission.objective', 'mission.end'] as const;
/** Also `gen.scenario/5` (ways to win): the win conditions a document may name in its top-level `victoryMode`. Absent is 'annihilation'. */
export const SCENARIO_VICTORY_MODES = ['annihilation', 'decapitation', 'domination'] as const;
export type ScenarioVictoryMode = (typeof SCENARIO_VICTORY_MODES)[number];
/** Also `gen.scenario/5` (ways to win): the causes a `victory` check may name in `cause`. */
export const SCENARIO_VICTORY_CAUSES = ['annihilation', 'surrender', 'decapitation', 'domination', 'mission'] as const;
export type ScenarioVictoryCause = (typeof SCENARIO_VICTORY_CAUSES)[number];
export const SCENARIO_ENTER_COLLIDE_KINDS = ['hijack', 'carBomb', 'sabotage', 'tap', 'latch'] as const;
/**
 * The 2050 order queue (also under `gen.scenario/5`, as the controls were): `patrol` {objects, points} is an attack-move loop through `points` (1 to 16 pairs);
 * `scatter` {objects} is EA's group scatter. `move`, `attackMove` and `attackObject` take `queue: true` (Shift): the order joins the unit's queue (at most 16 pending).
 */
export const SCENARIO_COMMAND_TYPES_ORDERS = ['patrol', 'scatter', 'gatherScrap', 'fitKit', 'towWreck', 'releaseWreck', 'debug.damage'] as const;
/** The 2050 Scrap commands (also under `gen.scenario/5`): `gatherScrap` {objects, target} sends gatherers to a wreck; `fitKit` {objects, kit} fits each object with the kit (an object upgrade id) for scrap. */
export const SCENARIO_PATROL_POINT_LIMIT = 16;

/** Command types a scenario may schedule. */
export const SCENARIO_COMMAND_TYPES = [...SCENARIO_COMMAND_TYPES_V0, ...SCENARIO_COMMAND_TYPES_M5, ...SCENARIO_COMMAND_TYPES_M6, ...SCENARIO_COMMAND_TYPES_M7, ...SCENARIO_COMMAND_TYPES_M6B, ...SCENARIO_COMMAND_TYPES_GLA, ...SCENARIO_COMMAND_TYPES_CONTROLS, ...SCENARIO_COMMAND_TYPES_VICTORY, ...SCENARIO_COMMAND_TYPES_MISSION, ...SCENARIO_COMMAND_TYPES_ORDERS] as const;

/**
 * A scheduled command. Object and target fields use scenario `ref`s. Mirrors the sim `Command` union. Per type
 * (docs/formats/scenario.md): `build` {objects:[dozer], template, pos, yawDeg?}; `resumeBuild`, `repair`, `dock`, `enter`
 * {objects, target}; `train` {objects:[producer], template, count?, as?}; `upgrade` {objects, upgrade}; `cancel`
 * {objects:[producer], entry}; `cancelBuild`, `sell`, `evacuate`, `toggleOvercharge` {objects}; `setRally` {objects, to: [x,y]
 * or null}; `exit` {objects:[container], passenger}; `debug.giveMoney` and `debug.addSkillPoints` {amount, toPlayer? (player id)};
 * `debug.complete` {objects}; `debug.setUpgrade` {objects, upgrade, on?}. v2: `hunt` {objects}; `guardArea`, `attackArea` {objects, area};
 * `followPath` {objects, path, asGroup?}; `fireWeapon` {objects, slot, target? | pos?}; `switchWeapon` {objects, slot}; `setAttackPriority`
 * {objects, set (string or null)}; `ai.giveMoney` {amount} (the commanding player is the AI player); `ai.teleport` {objects:[ref], to};
 * `debug.reveal` {toPlayer}. v3: `overlay.apply` {stack}. Any command may carry `source` ("player", the default, or "ai"); an object ref may be `#<id>` (an object id,
 * which is how a recorded command log becomes a scenario).
 */
export interface ScenarioCommand {
  tick: number;
  player: string;
  type: string;
  objects?: readonly string[];
  to?: ScenarioVec2 | null;
  at?: ScenarioVec2;
  /** `guardZone`: the Guard Area circle's radius around `at`. */
  radius?: number;
  /** `patrol`: the loop's points, in order (1 to `SCENARIO_PATROL_POINT_LIMIT`). */
  points?: readonly ScenarioVec2[];
  /** `move`, `attackMove`, `attackObject`: Shift, the order joins the unit's queue (2050). */
  queue?: boolean;
  target?: string;
  level?: string;
  // v1
  template?: string;
  upgrade?: string;
  /** `fitKit`: the kit's object upgrade id. */
  kit?: string;
  /** Production entry id (the n-th entry queued on that producer, from 1). */
  entry?: number;
  count?: number;
  yawDeg?: number;
  pos?: ScenarioVec2;
  passenger?: string;
  amount?: number;
  /** `debug.damage` (2050): a named damage type; absent is unresistable (the sim's own default). */
  damageType?: string;
  /** `debug.giveMoney` / `debug.addSkillPoints`: the receiving player id (default the commanding player). */
  toPlayer?: string;
  on?: boolean;
  /** `train` only: the n-th unit produced by this command gets the ref `<as>`, then `<as>2`, `<as>3` ... */
  as?: string;
  // v2
  /** `build` yaw in radians, exact (a replayed command log); overrides `yawDeg`. */
  yawRad?: number;
  area?: string;
  path?: string;
  asGroup?: boolean;
  /** `followPath`: the units attack-move to the path's end instead of walking it (the 2050 AI's armies). */
  attack?: boolean;
  /** `hunt`, `attackArea`: the ordered units pick one victim together (a replayed AI team order). */
  commonTarget?: boolean;
  slot?: string;
  set?: string | null;
  source?: 'player' | 'ai';
  // v3
  /** `overlay.apply`: the whole desired stack, in order. An entry is an overlay document or the path of an overlay file. */
  stack?: readonly (string | OverlayV1)[];
  // v4
  /** `specialPower`, `specialPowerShortcut`: the special-power template id. */
  power?: string;
  /** `purchaseScience`: the science id. */
  science?: string;
  /** `battlePlan`: one of `SCENARIO_BATTLE_PLANS`. */
  plan?: string;
  // v5
  /** `enterAndCollide`: one of `SCENARIO_ENTER_COLLIDE_KINDS`. */
  kind?: string;
  [extra: string]: unknown;
}

export interface ScenarioRun {
  maxTicks: number;
  until?: { anyPlayerHasNoUnits?: boolean; allArrived?: boolean };
  /** v2: `live` (default) runs the AI players' controllers; `off` runs none, so the commands the controllers issued (`source: "ai"`) must be in `commands` (command-replay equivalence, plan 5.1). */
  controllers?: 'live' | 'off';
}

/** Event filter: every listed field of the event must equal the value. A string naming a scenario ref matches that object's id. */
export type ScenarioWhere = Readonly<Record<string, string | number | boolean>>;
export interface ScenarioEventSelector { event: string; where?: ScenarioWhere }

/** Fields a `player` check reads. */
export const SCENARIO_PLAYER_FIELDS = ['energyProduction', 'energyConsumption', 'brownOut', 'radar', 'rank', 'skillPoints', 'brownoutTier', 'scrap'] as const;
/** What `sight` reads: the viewer's `ObjectSight` of a ref. */
export const SCENARIO_SIGHTS = ['visible', 'fogged', 'hidden', 'obscured'] as const;
/** What `cell` reads: the viewer's `CellShroud` of the partition cell containing `pos`. */
export const SCENARIO_CELL_STATES = ['clear', 'fogged', 'shrouded'] as const;
/** What a `rank` check reads (v4). */
export const SCENARIO_RANK_FIELDS = ['level', 'skillPoints', 'purchasePoints'] as const;
/** What a `stealth` check reads (v4): the viewer's perception of a ref. */
export const SCENARIO_STEALTH_STATES = ['visible', 'stealthed', 'detected'] as const;
/** The player a `owner` check names for the neutral player (v4). */
export const SCENARIO_NEUTRAL_OWNER = 'neutral';
/** What a `setFlag` check reads (v5): the weapon-set or the armour-set condition flags of an object. */
export const SCENARIO_FLAG_SETS = ['weapon', 'armor'] as const;
/** The occupant list `contained` names for a player's tunnel network (v5): `in: "tunnels"`. */
export const SCENARIO_TUNNELS = 'tunnels';
/** Fields an `object` check reads. */
// `silenced` and `faraday` (1 or 0) are the Hush pulse's silenced status and the Static's field status (docs/components/silence.md).
export const SCENARIO_OBJECT_FIELDS = ['constructionPercent', 'boxes', 'contained', 'disabled', 'health', 'shield', 'heat', 'silenced', 'faraday'] as const;

/** Closed set of expectation checks (extendable). Each has a tolerance; none may be derived from a sim run. */
export type ScenarioCheck =
  | { check: 'winner'; is: string }
  | { check: 'count'; owner: string; alive?: boolean; min: number; max: number }
  | { check: 'alive'; ref: string; is?: boolean }
  | { check: 'health'; ref: string; min: number; max: number }
  /** Position of `ref`: within `within` of `near` at some tick <= `byTick` (or at the end of the run when absent). */
  | { check: 'position'; ref: string; near: ScenarioVec2; within: number; byTick?: number }
  | { check: 'endTick'; min: number; max: number }
  /** v1: `where` filters the counted events. */
  | { check: 'event'; type: string; min?: number; max?: number; count?: number; where?: ScenarioWhere; minTick?: number; maxTick?: number }
  /** The trajectory of `ref` enters every listed 10-unit pathfinding cell (cell coordinates). */
  | { check: 'pathVia'; ref: string; cells: readonly ScenarioVec2[] }
  | { check: 'minSeparation'; owner: string; distance: number; fromTick: number }
  /** At the end of the run no unit that was ordered to move rests idle farther than `within` (default 50) from its goal. */
  | { check: 'noIdleStuck'; within?: number }
  /** `ref` is never farther than `atMost` from `from`, at any tick of the run. */
  | { check: 'maxExcursion'; ref: string; from: ScenarioVec2; atMost: number; /** v5: only the ticks from this one on count (a unit that walks in first). */ fromTick?: number }
  /** Height of `ref` above the ground under it stays within [min, max] at every tick from `fromTick` to `toTick` (default the end of the run). */
  | { check: 'altitude'; ref: string; min: number; max: number; fromTick: number; toTick?: number }
  // v1 (M5). `atTick` reads the value after that tick (default the end of the run). `min`/`max`/`is` combine: `is` excludes the other two.
  | { check: 'money'; player: string; min?: number; max?: number; is?: number; atTick?: number }
  | { check: 'player'; player: string; field: (typeof SCENARIO_PLAYER_FIELDS)[number]; min?: number; max?: number; is?: number | boolean; atTick?: number }
  /** Live objects of `owner` with this template id; `complete` true counts finished ones, false those under construction, absent both. */
  | { check: 'templateCount'; owner: string; template: string; complete?: boolean; min: number; max: number; atTick?: number }
  /** Ticks from the first `from` event to the first `to` event at or after it. */
  | { check: 'interval'; from: ScenarioEventSelector; to: ScenarioEventSelector; min: number; max: number }
  | { check: 'object'; ref: string; field: (typeof SCENARIO_OBJECT_FIELDS)[number]; min?: number; max?: number; is?: number | boolean; atTick?: number }
  // v2 (M6, plan 6.7). Player fields name scenario player ids.
  /** `winners`: a `gameOver` event happened with exactly these winners; `defeated`: exactly these players got a `playerDefeated` event. `minTick`/`maxTick` bound the `gameOver` tick (with `winners`) or the latest listed defeat (with `defeated`). */
  /** v5 (ways to win): `cause` names why the game ended (`gameOver.cause`); absent means no cause is checked. */
  | { check: 'victory'; winners?: readonly string[]; defeated?: readonly string[]; minTick?: number; maxTick?: number; cause?: ScenarioVictoryCause }
  /** The `nth` (default 1) event of an `ai*` type for `player`, matching `where`, within `minTick`..`maxTick`. */
  | { check: 'aiEvent'; player: string; type: string; where?: ScenarioWhere; nth?: number; minTick?: number; maxTick?: number }
  /** An AI counter (`is`/`min`/`max`) or flag (`is`) after `atTick`, read from the `aiCounter` / `aiFlag` events (absent = 0 / false). */
  | { check: 'aiState'; player: string; counter?: string; flag?: string; is?: number | boolean; min?: number; max?: number; atTick: number }
  /** What `viewer` sees of `ref` after `atTick` (`VisionService.sightOf`). */
  | { check: 'sight'; viewer: string; ref: string; is: (typeof SCENARIO_SIGHTS)[number]; atTick: number }
  /** The shroud state `viewer` has for the partition cell containing `pos` after `atTick` (`VisionService.cell`). */
  | { check: 'cell'; viewer: string; pos: ScenarioVec2; is: (typeof SCENARIO_CELL_STATES)[number]; atTick: number }
  /** The events occur in this order (each at or after the previous one in the event stream). */
  | { check: 'order'; events: readonly ScenarioEventSelector[] }
  // v4 (M6b, plan 9.4). Player fields name scenario player ids; a ref may be `@name`.
  /**
   * The special power `power` of `player`. Exactly one of: `ready` (some module of the player is ready after `atTick`, default the end of the run), `readyAtTick`
   * (the first RISING EDGE of readiness, strictly after the tick `after` (default: from the start): the purchase tick of a science-gated power, the completion tick plus the reload for a structure; a power that is ready from creation, like a shared-synced one before it is fired, has its edge at tick 0 or none, so use `after` or the `ready` form for those), `fired` (the number
   * of `specialPowerFired` events of the player for this power up to `atTick`).
   */
  | { check: 'power'; player: string; power: string; ready?: boolean; readyAtTick?: number; after?: number; fired?: number; atTick?: number }
  /** `player` owns (`owns` true, the default) or lacks the science after `atTick`. */
  | { check: 'science'; player: string; science: string; owns?: boolean; atTick?: number }
  /** v5: `player` owns (`owns` true, the default) or lacks the completed player upgrade `upgrade` after `atTick` (a mode upgrade granted at the start, for one). */
  | { check: 'upgrade'; player: string; upgrade: string; owns?: boolean; atTick?: number }
  /** The rank `field` of `player` after `atTick`: `level` (1..5, the default), `skillPoints` or `purchasePoints`. `is`, or `min` and/or `max`. */
  | { check: 'rank'; player: string; field?: (typeof SCENARIO_RANK_FIELDS)[number]; is?: number; min?: number; max?: number; atTick?: number }
  /** The owner of `ref` after `atTick`: a scenario player id, or `neutral`. */
  | { check: 'owner'; ref: string; is: string; atTick?: number }
  /** The number of occupants of the garrison `ref` after `atTick`. */
  | { check: 'garrison'; ref: string; count: number; atTick?: number }
  /** What `viewer` perceives of the stealth of `ref` after `atTick`: `visible` (not stealthed, or the viewer's own), `stealthed` (hidden) or `detected` (stealthed and seen). */
  | { check: 'stealth'; viewer: string; ref: string; is: (typeof SCENARIO_STEALTH_STATES)[number]; atTick: number }
  // v5 (GLA milestone, plan 8.5). Each has a failing runner case in tests/scenario/glaChecks.test.ts.
  /** `ref` is (`is` true, the default) or is not inside `in`: another object ref (its container), or `"tunnels"` (the owner's tunnel network) after `atTick`. */
  | { check: 'contained'; ref: string; in: string; is?: boolean; atTick?: number }
  /** The tunnel network of `player` after `atTick`: `count` occupants, or `max` the shared capacity. Exactly one of the two. */
  | { check: 'tunnel'; player: string; count?: number; max?: number; atTick?: number }
  /** What `viewer` perceives `ref` to be after `atTick`: the template id it shows as (a disguised object seen by someone who is not an ally of its owner), or `null` (its true self). */
  | { check: 'disguise'; viewer: string; ref: string; as: string | null; atTick: number }
  /** A weapon-set or armour-set condition flag of `ref` is (`is`) on or off after `atTick`. `flag` is the engine name (`crateUpgradeOne`, `weaponRider2`). */
  | { check: 'setFlag'; ref: string; set: (typeof SCENARIO_FLAG_SETS)[number]; flag: string; is: boolean; atTick?: number }
  /** The template id of `ref`'s rider after `atTick`, or `null` for an empty (or non-rider) container. */
  | { check: 'rider'; ref: string; template: string | null; atTick?: number }
  /** Live objects of `template` owned by `player` after `atTick`: `count`, or `min` and/or `max`. A finished or unfinished object counts. */
  | { check: 'exists'; template: string; player: string; count?: number; min?: number; max?: number; atTick?: number }
  /**
   * Workers face their work: on every tick `ref` is working (its `activelyConstructing` condition: building, resuming or repairing) its heading is within `withinDegrees` of the bearing to `at`,
   * and it worked on at least `minTicks` ticks (a guard against a check that never saw any work).
   */
  | { check: 'facing'; ref: string; at: ScenarioVec2; withinDegrees: number; minTicks: number }
  /** The length of the path `ref` walked between two ticks (default: the whole run) is at least `atLeast`: a patrol moves, a unit that stood still fails. */
  | { check: 'travel'; ref: string; atLeast: number; fromTick?: number; toTick?: number }
  /** The mean distance between every pair of `refs` at `atTick` (default the end) is at least `min`: a squad spread over an area, not stacked. */
  | { check: 'spread'; refs: string[]; min: number; atTick?: number };

export const SCENARIO_CHECK_KINDS_V0 = [
  'winner', 'count', 'alive', 'health', 'position', 'endTick', 'event', 'pathVia', 'minSeparation', 'noIdleStuck', 'maxExcursion', 'altitude',
] as const;
export const SCENARIO_CHECK_KINDS_M5 = ['money', 'player', 'templateCount', 'interval', 'object'] as const;
export const SCENARIO_CHECK_KINDS_M6 = ['victory', 'aiEvent', 'aiState', 'sight', 'cell', 'order'] as const;
export const SCENARIO_CHECK_KINDS_M6B = ['power', 'science', 'rank', 'owner', 'garrison', 'stealth'] as const;
export const SCENARIO_CHECK_KINDS_GLA = ['contained', 'tunnel', 'disguise', 'setFlag', 'rider', 'exists'] as const;
export const SCENARIO_CHECK_KINDS_FACING = ['facing', 'travel', 'spread'] as const;
export const SCENARIO_CHECK_KINDS_UPGRADE = ['upgrade'] as const;
export const SCENARIO_CHECK_KINDS = [...SCENARIO_CHECK_KINDS_V0, ...SCENARIO_CHECK_KINDS_M5, ...SCENARIO_CHECK_KINDS_M6, ...SCENARIO_CHECK_KINDS_M6B, ...SCENARIO_CHECK_KINDS_GLA, ...SCENARIO_CHECK_KINDS_FACING, ...SCENARIO_CHECK_KINDS_UPGRADE] as const;

export interface ScenarioHashes {
  /** Sample every N ticks; `values[i]` is the state hash after tick `(i + 1) * every`, 8 hex digits. */
  every: number;
  values: readonly string[];
  /** v2: the controller hash (`World.controllersHash`) at the same ticks. Absent for a scenario without controllers. */
  controllers?: readonly string[];
}

export interface ScenarioV2 {
  schema: ScenarioSchemaId;
  id: string;
  description: string;
  ruleset: ScenarioRuleset;
  /** v2: the roster filter (decision M6-D4); absent = every object and upgrade is available. */
  roster?: string | ScenarioRoster;
  /**
   * v3: tuning overlays applied to the ruleset, in order, before the content is compiled (decision M7-D2). An entry is an overlay
   * document (`gen.overlay/1`) or the path of an overlay file, read by the caller relative to the working directory as `roster` paths
   * are. The validator checks the shape of an inline entry only (`schema`); `validateOverlay` and `applyOverlays` do the rest at run time.
   */
  overlays?: readonly (string | OverlayV1)[];
  /**
   * v5, game setup "Build queue size": one queue limit for every producer, replacing each `MaxQueueEntries` (a positive integer). Absent is the ruleset's own limits
   * (stock 9) and the scenario hashes exactly as before. A command log replayed into a scenario carries the game's value here.
   */
  queueLimit?: number;
  /** v5, game setup "No rush": AI players do not attack before this tick (a positive integer, 30 ticks a second). Absent is no window and the scenario hashes exactly as before. */
  noRushTicks?: number;
  /** v5, game setup "Limit Superweapons": how many superweapons a player may hold or have queued at once (a whole number, 0 or more; 0 or absent is no limit and the scenario hashes exactly as before). */
  superweaponRestriction?: number;
  /** v5, ways to win (docs/plans/ways-to-win.md): the win condition. Absent is 'annihilation', and the scenario hashes exactly as before. */
  victoryMode?: ScenarioVictoryMode;
  /**
   * v6, Campaign (docs/plans/campaign.md section 6): the compiled mission (`compileMission`) this scenario plays. The runner makes the world with it, places its start groups after the skirmish
   * block and installs the mission director unless `run.controllers` is "off". Absent: a plain scenario, hashing exactly as before. Scenario players are the mission's slots in order: player
   * index `n` is slot `n`, so a script player is a scenario player with no objects.
   */
  mission?: CompiledMission;
  seed: number;
  map: ScenarioMap;
  players: readonly ScenarioPlayer[];
  objects: readonly ScenarioObject[];
  /** v1 */
  skirmish?: ScenarioSkirmish;
  commands: readonly ScenarioCommand[];
  run: ScenarioRun;
  expect?: readonly ScenarioCheck[];
  hashes?: ScenarioHashes;
}

/** The M7 name for the same type: every document from `gen.scenario/0` to `/3` is a valid `ScenarioV3`. */
export type ScenarioV3 = ScenarioV2;
/** @deprecated The M5 name. Every v0 and v1 document is a valid `ScenarioV2`; use `ScenarioV2`. */
export type ScenarioV1 = ScenarioV2;
/** @deprecated The M4 name. Every v0 document is a valid `ScenarioV2`; use `ScenarioV2`. */
export type ScenarioV0 = ScenarioV2;

export interface ScenarioIssue { path: string; message: string }
export interface ScenarioValidation { ok: boolean; errors: ScenarioIssue[]; value?: ScenarioV2 }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isPair = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && v.every(isNum);

/** Commands whose `objects` list is not required (they name a player, not objects). */
const NO_OBJECT_COMMANDS: readonly string[] = ['debug.giveMoney', 'debug.addSkillPoints', 'ai.giveMoney', 'debug.reveal', 'overlay.apply', 'purchaseScience', 'specialPowerShortcut', 'specialPowerConstructShortcut', 'setRetaliation', 'surrender', ...SCENARIO_COMMAND_TYPES_MISSION];
/** Commands whose `objects` list must hold exactly one ref. */
const SINGLE_OBJECT_COMMANDS: readonly string[] = ['build', 'train', 'cancel', 'exit', 'ai.teleport'];
/** Object ids written as refs: `#37` (a replayed command log names objects by id). */
const ID_REF = /^#[1-9]\d*$/;
/** Named map objects written as refs: `@Player1 Garrison1` (v4). */
const NAME_REF = /^@\S.*$/;

/**
 * Validates a parsed scenario. Checks every field's type, that player ids and object refs are unique, that every
 * owner, ref, enemy and ally resolves, that command ticks are integers >= 1 in non-decreasing order, and that each
 * expectation carries the fields its kind needs. All problems are reported, with the JSON path of each. Refs created
 * while the scenario runs (`train.as` and the skirmish start objects) are accepted wherever a ref is read.
 */
export function validateScenario(v: unknown): ScenarioValidation {
  const errors: ScenarioIssue[] = [];
  const err = (path: string, message: string): void => void errors.push({ path, message });
  if (!isRecord(v)) return { ok: false, errors: [{ path: '', message: 'not an object' }] };

  const isV1 = v.schema === SCENARIO_SCHEMA_V1;
  const isV2 = v.schema === SCENARIO_SCHEMA_V2;
  const isV3 = v.schema === SCENARIO_SCHEMA_V3;
  const isV6 = v.schema === SCENARIO_SCHEMA_V6;
  const isV5 = v.schema === SCENARIO_SCHEMA_V5 || isV6;
  /** The v4 additions are valid in a v4 or a v5 document. */
  const isV4 = v.schema === SCENARIO_SCHEMA_V4 || isV5;
  if (v.schema !== SCENARIO_SCHEMA_V0 && !isV1 && !isV2 && !isV3 && !isV4) {
    err('schema', `expected "${SCENARIO_SCHEMA_V6}", "${SCENARIO_SCHEMA_V5}", "${SCENARIO_SCHEMA_V4}", "${SCENARIO_SCHEMA_V3}", "${SCENARIO_SCHEMA_V2}", "${SCENARIO_SCHEMA_V1}" or "${SCENARIO_SCHEMA_V0}"`);
  }
  /** Reports a field that only `gen.scenario/1` and later documents may use. */
  const v1only = (path: string, what: string): void => {
    if (v.schema === SCENARIO_SCHEMA_V0) err(path, `${what} needs "schema": "${SCENARIO_SCHEMA_V1}"`);
  };
  /** Reports a field that only `gen.scenario/2` and later documents may use. */
  const v2only = (path: string, what: string): void => {
    if (v.schema === SCENARIO_SCHEMA_V0 || isV1) err(path, `${what} needs "schema": "${SCENARIO_SCHEMA_V2}" or later`);
  };
  /** Reports a field that only `gen.scenario/3` and later documents may use. */
  const v3only = (path: string, what: string): void => {
    if (!isV3 && !isV4) err(path, `${what} needs "schema": "${SCENARIO_SCHEMA_V3}" or later`);
  };
  /** Reports a field that only `gen.scenario/4` and later documents may use. */
  const v4only = (path: string, what: string): void => {
    if (!isV4) err(path, `${what} needs "schema": "${SCENARIO_SCHEMA_V4}" or later`);
  };
  /** Reports a field that only `gen.scenario/5` documents may use. */
  const v5only = (path: string, what: string): void => {
    if (!isV5) err(path, `${what} needs "schema": "${SCENARIO_SCHEMA_V5}"`);
  };
  /** An overlay list (the top-level `overlays`, or the `stack` of `overlay.apply`): file paths, or overlay documents carrying `gen.overlay/1`. */
  const checkOverlayList = (list: unknown, path: string): void => {
    if (!Array.isArray(list)) return err(path, 'expected an array of overlay file paths or overlay documents');
    list.forEach((o: unknown, j: number) => {
      if (isStr(o)) return;
      if (!isRecord(o)) return err(`${path}[${j}]`, 'expected an overlay file path or an overlay document');
      if (o.schema !== OVERLAY_SCHEMA) err(`${path}[${j}].schema`, `expected "${OVERLAY_SCHEMA}"`);
    });
  };
  /** `{ difficulty }` of an AI player. */
  const checkAi = (a: unknown, path: string): void => {
    v2only(path, 'ai');
    if (!isRecord(a) || !(SCENARIO_AI_DIFFICULTIES as readonly unknown[]).includes(a.difficulty)) err(path, `expected { difficulty: ${SCENARIO_AI_DIFFICULTIES.join(' | ')} }`);
  };
  if (!isStr(v.id)) err('id', 'expected a non-empty string');
  if (typeof v.description !== 'string') err('description', 'expected a string');
  if (!isRecord(v.ruleset) || !isStr(v.ruleset.pack) || !isStr(v.ruleset.schema)) {
    err('ruleset', 'expected { pack: string, schema: string }');
  }
  if (!isInt(v.seed)) err('seed', 'expected an integer');
  if (v.overlays !== undefined) {
    v3only('overlays', 'overlays');
    checkOverlayList(v.overlays, 'overlays');
  }
  if (v.queueLimit !== undefined) {
    v5only('queueLimit', 'queueLimit');
    if (!isInt(v.queueLimit) || v.queueLimit < 1) err('queueLimit', 'expected a positive integer');
  }
  if (v.noRushTicks !== undefined) {
    v5only('noRushTicks', 'noRushTicks');
    if (!isInt(v.noRushTicks) || v.noRushTicks < 1) err('noRushTicks', 'expected a positive integer');
  }
  if (v.superweaponRestriction !== undefined) {
    v5only('superweaponRestriction', 'superweaponRestriction');
    if (!isInt(v.superweaponRestriction) || v.superweaponRestriction < 0) err('superweaponRestriction', 'expected a whole number, 0 or more');
  }
  if (v.victoryMode !== undefined) {
    v5only('victoryMode', 'victoryMode');
    if (!(SCENARIO_VICTORY_MODES as readonly unknown[]).includes(v.victoryMode)) err('victoryMode', `expected one of ${SCENARIO_VICTORY_MODES.join(', ')}`);
  }
  if (v.mission !== undefined) {
    if (!isV6) err('mission', `a mission needs "schema": "${SCENARIO_SCHEMA_V6}"`);
    const m = v.mission;
    const listed = isRecord(m) && ['players', 'areas', 'units', 'teams', 'objectives', 'triggers'].every((k) => Array.isArray(m[k]));
    if (!isRecord(m) || m.schema !== 'gen.mission/0' || !isStr(m.id) || !isInt(m.hash) || !listed) err('mission', 'expected a compiled mission (`compileMission`: schema "gen.mission/0", id, hash and the player, area, unit, team, objective and trigger lists)');
  }
  if (v.roster !== undefined) {
    v2only('roster', 'roster');
    const r = v.roster;
    const ok = isStr(r) || (isRecord(r) && Array.isArray(r.objects) && r.objects.every(isStr) && Array.isArray(r.upgrades) && r.upgrades.every(isStr));
    if (!ok) err('roster', 'expected a roster file path or { objects: string[], upgrades: string[] }');
  }

  const mapKeys = isRecord(v.map) ? ['synthetic', 'simMap', 'stockMap', 'ref'].filter((k) => k in (v.map as Record<string, unknown>)) : [];
  if (!isRecord(v.map) || mapKeys.length === 0) {
    err('map', 'expected { synthetic }, { simMap }, { stockMap } or { ref, logicHash }');
  } else if (mapKeys.length > 1 && !(mapKeys.length === 2 && 'ref' in v.map && 'logicHash' in v.map)) {
    err('map', 'expected exactly one of synthetic, simMap, stockMap and ref');
  } else if ('ref' in v.map) {
    if (!isV6) err('map.ref', `a map by reference needs "schema": "${SCENARIO_SCHEMA_V6}"`);
    if (!isStr(v.map.ref) || !/^[a-z0-9][a-z0-9._-]*$/.test(v.map.ref as string)) err('map.ref', 'expected a map id such as "u2050.first-light"');
    if (!isStr(v.map.logicHash) || !/^[0-9a-f]{64}$/.test(v.map.logicHash as string)) err('map.logicHash', 'expected the 64 hex digits of the map\'s logicHash');
  } else if ('synthetic' in v.map) {
    if (!isRecord(v.map.synthetic) || !isStr(v.map.synthetic.kind)) err('map.synthetic', 'expected a recipe object with a "kind"');
  } else if ('simMap' in v.map) {
    if (!isRecord(v.map.simMap)) err('map.simMap', 'expected a gen.sim-map/0 object');
  } else if (!isStr(v.map.stockMap) || !/^zh\.[a-z0-9][a-z0-9-]*$/.test(v.map.stockMap as string)) {
    err('map.stockMap', 'expected a map id such as "zh.final-crusade"');
  }

  // Players.
  const playerIds = new Set<string>();
  if (!Array.isArray(v.players)) {
    err('players', 'expected an array');
  } else {
    if (v.players.length === 0) err('players', 'expected at least one player');
    v.players.forEach((p: unknown, i: number) => {
      if (!isRecord(p)) return err(`players[${i}]`, 'not an object');
      if (!isStr(p.id)) err(`players[${i}].id`, 'expected a non-empty string');
      else if (playerIds.has(p.id)) err(`players[${i}].id`, `duplicate player id "${p.id}"`);
      else playerIds.add(p.id);
      if (typeof p.faction !== 'string') err(`players[${i}].faction`, 'expected a string');
      if (p.color !== undefined && !isInt(p.color)) err(`players[${i}].color`, 'expected an integer');
      if (p.money !== undefined) {
        v1only(`players[${i}].money`, 'money');
        if (!isInt(p.money) || p.money < 0) err(`players[${i}].money`, 'expected an integer >= 0');
      }
      if (p.type !== undefined) {
        v1only(`players[${i}].type`, 'type');
        if (p.type !== 'human' && p.type !== 'computer') err(`players[${i}].type`, 'expected "human" or "computer"');
      }
      for (const key of ['sciences', 'upgrades'] as const) {
        if (p[key] === undefined) continue;
        v1only(`players[${i}].${key}`, key);
        if (!Array.isArray(p[key]) || !(p[key] as unknown[]).every(isStr)) err(`players[${i}].${key}`, 'expected an array of ruleset ids');
      }
      if (p.ai !== undefined) {
        checkAi(p.ai, `players[${i}].ai`);
        if (p.type === 'human') err(`players[${i}].type`, 'an ai player is a computer player');
      }
      if (p.rank !== undefined) {
        v1only(`players[${i}].rank`, 'rank');
        if (!isInt(p.rank) || p.rank < 1 || p.rank > 5) err(`players[${i}].rank`, 'expected an integer 1..5');
      }
    });
    v.players.forEach((p: unknown, i: number) => {
      if (!isRecord(p)) return;
      for (const key of ['enemies', 'allies'] as const) {
        const list = p[key];
        if (list === undefined) continue;
        if (!Array.isArray(list)) {
          err(`players[${i}].${key}`, 'expected an array of player ids');
          continue;
        }
        list.forEach((id: unknown, j: number) => {
          if (typeof id !== 'string' || !playerIds.has(id)) err(`players[${i}].${key}[${j}]`, `unknown player "${String(id)}"`);
          else if (id === p.id) err(`players[${i}].${key}[${j}]`, 'a player cannot relate to itself');
        });
      }
    });
  }

  // Skirmish.
  let hasSkirmish = false;
  const skirmishRefs: string[] = [];
  if (v.skirmish !== undefined) {
    v1only('skirmish', 'the skirmish block');
    hasSkirmish = true;
    const s = v.skirmish;
    if (!isRecord(s)) err('skirmish', 'expected { map, spawnMapObjects, players }');
    else {
      if (!isStr(s.map)) err('skirmish.map', 'expected a stock map id');
      else if (!isRecord(v.map) || v.map.stockMap !== s.map) err('skirmish.map', 'must equal the scenario\'s map.stockMap (skirmish runs on real maps only)');
      if (typeof s.spawnMapObjects !== 'boolean') err('skirmish.spawnMapObjects', 'expected a boolean');
      if (!Array.isArray(s.players) || s.players.length === 0) err('skirmish.players', 'expected a non-empty array');
      else {
        const seen = new Set<string>();
        const starts = new Set<number>();
        s.players.forEach((p: unknown, i: number) => {
          if (!isRecord(p)) return err(`skirmish.players[${i}]`, 'not an object');
          if (typeof p.id !== 'string' || !playerIds.has(p.id)) err(`skirmish.players[${i}].id`, `unknown player "${String(p.id)}"`);
          else if (seen.has(p.id)) err(`skirmish.players[${i}].id`, `duplicate player "${p.id}"`);
          else {
            seen.add(p.id);
            skirmishRefs.push(`${p.id}.start`);
          }
          if (!isStr(p.faction)) err(`skirmish.players[${i}].faction`, 'expected a faction id');
          if (p.ai !== undefined) checkAi(p.ai, `skirmish.players[${i}].ai`);
          if (!isInt(p.start) || p.start < 1) err(`skirmish.players[${i}].start`, 'expected a start position number >= 1');
          else if (starts.has(p.start)) err(`skirmish.players[${i}].start`, `start position ${p.start} is taken`);
          else starts.add(p.start);
        });
      }
    }
  }

  // Objects.
  const refs = new Set<string>();
  const rawObjects = v.objects === undefined && hasSkirmish ? [] : v.objects;
  if (!Array.isArray(rawObjects)) {
    err('objects', 'expected an array');
  } else {
    rawObjects.forEach((o: unknown, i: number) => {
      if (!isRecord(o)) return err(`objects[${i}]`, 'not an object');
      if (!isStr(o.ref)) err(`objects[${i}].ref`, 'expected a non-empty string');
      else if (refs.has(o.ref)) err(`objects[${i}].ref`, `duplicate ref "${o.ref}"`);
      else refs.add(o.ref);
      if (!isStr(o.template)) err(`objects[${i}].template`, 'expected a ruleset object id');
      if (typeof o.owner !== 'string' || !playerIds.has(o.owner)) err(`objects[${i}].owner`, `unknown player "${String(o.owner)}"`);
      if (!(Array.isArray(o.pos) && (o.pos.length === 2 || o.pos.length === 3) && o.pos.every(isNum))) err(`objects[${i}].pos`, 'expected [x, y] or [x, y, z]');
      if (o.yawDeg !== undefined && !isNum(o.yawDeg)) err(`objects[${i}].yawDeg`, 'expected a number');
      if (o.complete !== undefined) {
        v1only(`objects[${i}].complete`, 'complete');
        if (typeof o.complete !== 'boolean') err(`objects[${i}].complete`, 'expected a boolean');
      }
      if (o.constructionPercent !== undefined) {
        v1only(`objects[${i}].constructionPercent`, 'constructionPercent');
        if (!isNum(o.constructionPercent) || o.constructionPercent < 0 || o.constructionPercent >= 100) err(`objects[${i}].constructionPercent`, 'expected a number in [0, 100)');
        if (o.complete === undefined || o.complete === true) err(`objects[${i}].constructionPercent`, 'needs "complete": false');
      }
      if (o.upgrades !== undefined) {
        v1only(`objects[${i}].upgrades`, 'upgrades');
        if (!Array.isArray(o.upgrades) || !o.upgrades.every(isStr)) err(`objects[${i}].upgrades`, 'expected an array of ruleset ids');
      }
      if (o.boxes !== undefined) {
        v1only(`objects[${i}].boxes`, 'boxes');
        if (!isInt(o.boxes) || o.boxes < 0) err(`objects[${i}].boxes`, 'expected an integer >= 0');
      }
      if (o.name !== undefined) {
        v4only(`objects[${i}].name`, 'name');
        if (!isStr(o.name) || o.name.startsWith('@')) err(`objects[${i}].name`, 'expected a non-empty name that does not start with "@"');
      }
      if (o.name !== undefined) {
        v4only(`objects[${i}].name`, 'name');
        if (!isStr(o.name) || o.name.startsWith('@')) err(`objects[${i}].name`, 'expected a non-empty name that does not start with "@"');
      }
    });
  }

  // Refs a run creates: `train.as` (as, as2, ...) and the skirmish start objects.
  const dynamicNames = new Set<string>(skirmishRefs);
  const dynamicPrefixes: string[] = hasSkirmish && Array.isArray((v.skirmish as { players?: unknown } | undefined)?.players)
    ? ((v.skirmish as { players: unknown[] }).players.map((p) => (isRecord(p) && typeof p.id === 'string' ? `${p.id}.unit` : '')).filter((s) => s !== ''))
    : [];
  if (Array.isArray(v.commands)) {
    for (const c of v.commands) if (isRecord(c) && c.type === 'train' && isStr(c.as)) dynamicNames.add(c.as);
  }
  const knownRef = (r: unknown): boolean => {
    if (typeof r !== 'string') return false;
    if (ID_REF.test(r)) return v.schema === SCENARIO_SCHEMA_V2 || v.schema === SCENARIO_SCHEMA_V3 || isV4;
    if (NAME_REF.test(r)) return isV4; // a named map object (`@Player1 Garrison1`): the runner asks the world, the validator cannot know the map
    if (refs.has(r) || dynamicNames.has(r)) return true;
    for (const base of dynamicNames) if (r.startsWith(base) && /^\d+$/.test(r.slice(base.length)) && !skirmishRefs.includes(base)) return true;
    for (const prefix of dynamicPrefixes) if (r.startsWith(prefix) && /^\d+$/.test(r.slice(prefix.length))) return true;
    return false;
  };

  // Commands.
  if (!Array.isArray(v.commands)) {
    err('commands', 'expected an array');
  } else {
    let last = 1;
    v.commands.forEach((c: unknown, i: number) => {
      if (!isRecord(c)) return err(`commands[${i}]`, 'not an object');
      if (!isInt(c.tick) || c.tick < 1) err(`commands[${i}].tick`, 'expected an integer >= 1');
      else {
        if (c.tick < last) err(`commands[${i}].tick`, `ticks must not decrease (${c.tick} after ${last})`);
        last = Math.max(last, c.tick);
      }
      if (typeof c.player !== 'string' || !playerIds.has(c.player)) err(`commands[${i}].player`, `unknown player "${String(c.player)}"`);
      if (!isStr(c.type) || !(SCENARIO_COMMAND_TYPES as readonly string[]).includes(c.type)) {
        err(`commands[${i}].type`, `expected one of ${SCENARIO_COMMAND_TYPES.join(', ')}`);
        return;
      }
      if ((SCENARIO_COMMAND_TYPES_M5 as readonly string[]).includes(c.type)) v1only(`commands[${i}].type`, `the "${c.type}" command`);
      if ((SCENARIO_COMMAND_TYPES_M6 as readonly string[]).includes(c.type)) v2only(`commands[${i}].type`, `the "${c.type}" command`);
      if ((SCENARIO_COMMAND_TYPES_M7 as readonly string[]).includes(c.type)) v3only(`commands[${i}].type`, `the "${c.type}" command`);
      if ((SCENARIO_COMMAND_TYPES_M6B as readonly string[]).includes(c.type)) v4only(`commands[${i}].type`, `the "${c.type}" command`);
      if ((SCENARIO_COMMAND_TYPES_GLA as readonly string[]).includes(c.type) || (SCENARIO_COMMAND_TYPES_CONTROLS as readonly string[]).includes(c.type) || (SCENARIO_COMMAND_TYPES_VICTORY as readonly string[]).includes(c.type) || (SCENARIO_COMMAND_TYPES_ORDERS as readonly string[]).includes(c.type)) v5only(`commands[${i}].type`, `the "${c.type}" command`);
      if ((SCENARIO_COMMAND_TYPES_MISSION as readonly string[]).includes(c.type) && !isV6) err(`commands[${i}].type`, `the "${c.type}" command needs "schema": "${SCENARIO_SCHEMA_V6}"`);
      if (c.source !== undefined) {
        v2only(`commands[${i}].source`, 'source');
        if (c.source !== 'player' && c.source !== 'ai') err(`commands[${i}].source`, 'expected "player" or "ai"');
      }
      const at = (f: string): string => `commands[${i}].${f}`;
      if (!NO_OBJECT_COMMANDS.includes(c.type)) {
        if (!Array.isArray(c.objects) || c.objects.length === 0) err(at('objects'), 'expected a non-empty array of object refs');
        else {
          c.objects.forEach((r: unknown, j: number) => { if (!knownRef(r)) err(`commands[${i}].objects[${j}]`, `unknown ref "${String(r)}"`); });
          if (SINGLE_OBJECT_COMMANDS.includes(c.type) && c.objects.length !== 1) err(at('objects'), `"${c.type}" takes exactly one object`);
        }
      }
      const needsTo = c.type === 'move' || c.type === 'attackMove' || c.type === 'attackPosition';
      if (needsTo && !isPair(c.to)) err(at('to'), 'expected [x, y]');
      if ((c.type === 'guardPosition' || c.type === 'guardZone') && !isPair(c.at)) err(at('at'), 'expected [x, y]');
      if (c.type === 'guardZone' && !(isNum(c.radius) && c.radius > 0)) err(at('radius'), 'expected a number > 0');
      if (c.queue !== undefined) {
        v5only(at('queue'), 'the "queue" field');
        if (typeof c.queue !== 'boolean') err(at('queue'), 'expected a boolean');
        else if (!['move', 'attackMove', 'attackObject'].includes(c.type)) err(at('queue'), `"${c.type}" cannot be queued`);
      }
      if (c.type === 'patrol') {
        if (!Array.isArray(c.points) || c.points.length === 0 || c.points.length > SCENARIO_PATROL_POINT_LIMIT || !c.points.every(isPair)) {
          err(at('points'), `expected 1 to ${SCENARIO_PATROL_POINT_LIMIT} points, each [x, y]`);
        }
      }
      const needsTarget = ['attackObject', 'guardObject', 'resumeBuild', 'repair', 'dock', 'enter', 'gatherScrap', 'towWreck'];
      if (c.type === 'fitKit' && (typeof c.kit !== 'string' || c.kit === '')) err(at('kit'), 'expected an object upgrade id');
      if (needsTarget.includes(c.type) && !knownRef(c.target)) err(at('target'), `unknown ref "${String(c.target)}"`);
      if (c.type === 'debug.setVeterancy' && !['regular', 'veteran', 'elite', 'heroic'].includes(c.level as string)) err(at('level'), 'expected regular, veteran, elite or heroic');
      if (c.type === 'build') {
        if (!isStr(c.template)) err(at('template'), 'expected a ruleset object id');
        if (!isPair(c.pos)) err(at('pos'), 'expected [x, y]');
        if (c.yawDeg !== undefined && !isNum(c.yawDeg)) err(at('yawDeg'), 'expected a number');
        if (c.yawRad !== undefined) {
          v2only(at('yawRad'), 'yawRad');
          if (!isNum(c.yawRad)) err(at('yawRad'), 'expected a number');
        }
      }
      if (c.type === 'train') {
        if (!isStr(c.template)) err(at('template'), 'expected a ruleset object id');
        if (c.count !== undefined && (!isInt(c.count) || c.count < 1)) err(at('count'), 'expected an integer >= 1');
        if (c.as !== undefined && !isStr(c.as)) err(at('as'), 'expected a ref name');
        else if (isStr(c.as) && refs.has(c.as)) err(at('as'), `"${c.as}" is already an object ref`);
      }
      if ((c.type === 'upgrade' || c.type === 'debug.setUpgrade') && !isStr(c.upgrade)) err(at('upgrade'), 'expected a ruleset upgrade id');
      if (c.type === 'debug.setUpgrade' && c.on !== undefined && typeof c.on !== 'boolean') err(at('on'), 'expected a boolean');
      if (c.type === 'debug.damage') {
        if (!isNum(c.amount) || c.amount <= 0) err(at('amount'), 'expected a number > 0');
        if (c.damageType !== undefined && !isStr(c.damageType)) err(at('damageType'), 'expected a damage type name');
      }
      if (c.type === 'cancel' && (!isInt(c.entry) || c.entry < 0)) err(at('entry'), 'expected an integer >= 0');
      if (c.type === 'setRally' && !(c.to === null || isPair(c.to))) err(at('to'), 'expected [x, y] or null');
      if (c.type === 'exit' && !knownRef(c.passenger)) err(at('passenger'), `unknown ref "${String(c.passenger)}"`);
      if ((c.type === 'guardArea' || c.type === 'attackArea') && !isStr(c.area)) err(at('area'), 'expected a map area name or token');
      if (c.commonTarget !== undefined && typeof c.commonTarget !== 'boolean') err(at('commonTarget'), 'expected a boolean');
      if (c.type === 'followPath') {
        if (!isStr(c.path)) err(at('path'), 'expected a waypoint path label');
        if (c.asGroup !== undefined && typeof c.asGroup !== 'boolean') err(at('asGroup'), 'expected a boolean');
        if (c.attack !== undefined && typeof c.attack !== 'boolean') err(at('attack'), 'expected a boolean');
      }
      if (c.type === 'fireWeapon' || c.type === 'switchWeapon') {
        if (!['primary', 'secondary', 'tertiary'].includes(c.slot as string)) err(at('slot'), 'expected primary, secondary or tertiary');
      }
      if (c.type === 'fireWeapon') {
        if (c.target !== undefined && c.pos !== undefined) err(at('target'), 'target excludes pos');
        if (c.target !== undefined && !knownRef(c.target)) err(at('target'), `unknown ref "${String(c.target)}"`);
        if (c.pos !== undefined && !isPair(c.pos)) err(at('pos'), 'expected [x, y]');
      }
      if (c.type === 'setAttackPriority' && !(c.set === null || isStr(c.set))) err(at('set'), 'expected an attack priority set name or null');
      if (c.type === 'overlay.apply') {
        if (c.stack === undefined) err(at('stack'), 'expected the whole desired stack: an array (empty for Vanilla) of overlay file paths or overlay documents');
        else checkOverlayList(c.stack, at('stack'));
      }
      if (c.type === 'purchaseScience' && !isStr(c.science)) err(at('science'), 'expected a science id');
      if (c.type === 'specialPower' || c.type === 'specialPowerShortcut' || c.type === 'combatDrop') {
        if (c.type !== 'combatDrop' && !isStr(c.power)) err(at('power'), 'expected a special power id');
        if (c.target !== undefined && c.pos !== undefined) err(at('target'), 'target excludes pos');
        if (c.target !== undefined && !knownRef(c.target)) err(at('target'), `unknown ref "${String(c.target)}"`);
        if (c.pos !== undefined && !isPair(c.pos)) err(at('pos'), 'expected [x, y]');
        if (c.yawDeg !== undefined && !isNum(c.yawDeg)) err(at('yawDeg'), 'expected a number');
        if (c.yawRad !== undefined && !isNum(c.yawRad)) err(at('yawRad'), 'expected a number');
        // 2050 selection target (FI-7 A3): `objs` is a list of known refs (the selected objects)
        if (c['objs'] !== undefined) {
          if (!Array.isArray(c['objs'])) err(at('objs'), 'expected a list of refs');
          else (c['objs'] as unknown[]).forEach((r, i) => { if (!knownRef(r)) err(at(`objs[${i}]`), `unknown ref "${String(r)}"`); });
        }
      }
      if (c.type === 'enterAndCollide') {
        if (!knownRef(c.target)) err(at('target'), `unknown ref "${String(c.target)}"`);
        if (!(SCENARIO_ENTER_COLLIDE_KINDS as readonly unknown[]).includes(c.kind)) err(at('kind'), `expected one of ${SCENARIO_ENTER_COLLIDE_KINDS.join(', ')}`);
      }
      if (c.type === 'specialPowerConstruct' || c.type === 'specialPowerConstructShortcut') {
        if (!isStr(c.power)) err(at('power'), 'expected a special power id');
        if (!isPair(c.pos)) err(at('pos'), 'expected [x, y]');
        if (c.yawDeg !== undefined && !isNum(c.yawDeg)) err(at('yawDeg'), 'expected a number');
        if (c.yawRad !== undefined && !isNum(c.yawRad)) err(at('yawRad'), 'expected a number');
      }
      if (c.type === 'battlePlan' && !(SCENARIO_BATTLE_PLANS as readonly unknown[]).includes(c.plan)) err(at('plan'), `expected one of ${SCENARIO_BATTLE_PLANS.join(', ')}`);
      if (c.type === 'ai.giveMoney' && !isInt(c.amount)) err(at('amount'), 'expected an integer');
      if (c.type === 'ai.teleport' && !isPair(c.to)) err(at('to'), 'expected [x, y]');
      if (c.type === 'debug.reveal' && (typeof c.toPlayer !== 'string' || !playerIds.has(c.toPlayer))) err(at('toPlayer'), `unknown player "${String(c.toPlayer)}"`);
      if (c.type === 'debug.giveMoney' || c.type === 'debug.addSkillPoints') {
        if (!isInt(c.amount)) err(at('amount'), 'expected an integer');
        if (c.toPlayer !== undefined && (typeof c.toPlayer !== 'string' || !playerIds.has(c.toPlayer))) err(at('toPlayer'), `unknown player "${String(c.toPlayer)}"`);
      }
    });
  }

  // Run.
  if (!isRecord(v.run) || !isInt(v.run.maxTicks) || !(v.run.maxTicks > 0)) {
    err('run.maxTicks', 'expected a positive integer');
  } else {
    if (v.run.until !== undefined) {
      if (!isRecord(v.run.until)) err('run.until', 'expected an object');
      else {
        for (const key of Object.keys(v.run.until)) {
          if (key !== 'anyPlayerHasNoUnits' && key !== 'allArrived') err(`run.until.${key}`, 'unknown condition');
          else if (typeof v.run.until[key] !== 'boolean') err(`run.until.${key}`, 'expected a boolean');
        }
      }
    }
    if (v.run.controllers !== undefined) {
      v2only('run.controllers', 'controllers');
      if (v.run.controllers !== 'live' && v.run.controllers !== 'off') err('run.controllers', 'expected "live" or "off"');
    }
  }

  // Expectations.
  if (v.expect !== undefined) {
    if (!Array.isArray(v.expect)) {
      err('expect', 'expected an array');
    } else {
      v.expect.forEach((c: unknown, i: number) => {
        if (!isRecord(c) || !(SCENARIO_CHECK_KINDS as readonly unknown[]).includes(c.check)) {
          return err(`expect[${i}].check`, `expected one of ${SCENARIO_CHECK_KINDS.join(', ')}`);
        }
        if ((SCENARIO_CHECK_KINDS_M5 as readonly unknown[]).includes(c.check)) v1only(`expect[${i}].check`, `the "${String(c.check)}" check`);
        if ((SCENARIO_CHECK_KINDS_M6 as readonly unknown[]).includes(c.check)) v2only(`expect[${i}].check`, `the "${String(c.check)}" check`);
        if ((SCENARIO_CHECK_KINDS_M6B as readonly unknown[]).includes(c.check)) v4only(`expect[${i}].check`, `the "${String(c.check)}" check`);
        if ((SCENARIO_CHECK_KINDS_GLA as readonly unknown[]).includes(c.check)) v5only(`expect[${i}].check`, `the "${String(c.check)}" check`);
        if ((SCENARIO_CHECK_KINDS_FACING as readonly unknown[]).includes(c.check)) v5only(`expect[${i}].check`, `the "${String(c.check)}" check`);
        if ((SCENARIO_CHECK_KINDS_UPGRADE as readonly unknown[]).includes(c.check)) v5only(`expect[${i}].check`, `the "${String(c.check)}" check`);
        const at = (f: string): string => `expect[${i}].${f}`;
        const range = (): void => {
          if (!isNum(c.min)) err(at('min'), 'expected a number');
          if (!isNum(c.max)) err(at('max'), 'expected a number');
          if (isNum(c.min) && isNum(c.max) && c.min > c.max) err(at('min'), 'min is greater than max');
        };
        /** `is`, or `min` and/or `max`; at least one. */
        const bounds = (allowBool: boolean): void => {
          const given = ['is', 'min', 'max'].filter((k) => c[k] !== undefined);
          if (given.length === 0) err(at('is'), 'expected is, or min and/or max');
          if (c.is !== undefined && (c.min !== undefined || c.max !== undefined)) err(at('is'), 'is excludes min and max');
          for (const k of ['min', 'max'] as const) if (c[k] !== undefined && !isNum(c[k])) err(at(k), 'expected a number');
          if (c.is !== undefined && !(isNum(c.is) || (allowBool && typeof c.is === 'boolean'))) err(at('is'), allowBool ? 'expected a number or boolean' : 'expected a number');
          if (isNum(c.min) && isNum(c.max) && c.min > c.max) err(at('min'), 'min is greater than max');
        };
        const atTick = (): void => { if (c.atTick !== undefined && (!isInt(c.atTick) || c.atTick < 1)) err(at('atTick'), 'expected an integer >= 1'); };
        const owner = (): void => { if (typeof c.owner !== 'string' || !playerIds.has(c.owner)) err(at('owner'), `unknown player "${String(c.owner)}"`); };
        const player = (): void => { if (typeof c.player !== 'string' || !playerIds.has(c.player)) err(at('player'), `unknown player "${String(c.player)}"`); };
        const ref = (): void => { if (!knownRef(c.ref)) err(at('ref'), `unknown ref "${String(c.ref)}"`); };
        const where = (value: unknown, path: string): void => {
          if (value === undefined) return;
          v1only(path, 'where');
          if (!isRecord(value) || !Object.values(value).every((x) => typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean')) err(path, 'expected { field: string | number | boolean }');
        };
        const selector = (value: unknown, path: string): void => {
          if (!isRecord(value) || !isStr(value.event)) return err(path, 'expected { event, where? }');
          where(value.where, `${path}.where`);
        };
        switch (c.check) {
          case 'winner':
            if (typeof c.is !== 'string' || !playerIds.has(c.is)) err(at('is'), `unknown player "${String(c.is)}"`);
            break;
          case 'count':
            owner();
            range();
            if (c.alive !== undefined && typeof c.alive !== 'boolean') err(at('alive'), 'expected a boolean');
            break;
          case 'alive':
            ref();
            if (c.is !== undefined && typeof c.is !== 'boolean') err(at('is'), 'expected a boolean');
            break;
          case 'health':
            ref();
            range();
            break;
          case 'position':
            ref();
            if (!isPair(c.near)) err(at('near'), 'expected [x, y]');
            if (!isNum(c.within) || c.within < 0) err(at('within'), 'expected a number >= 0');
            if (c.byTick !== undefined && (!isInt(c.byTick) || c.byTick < 1)) err(at('byTick'), 'expected an integer >= 1');
            break;
          case 'endTick':
            range();
            break;
          case 'event': {
            if (!isStr(c.type)) err(at('type'), 'expected an event type');
            const given = ['min', 'max', 'count'].filter((k) => c[k] !== undefined);
            if (given.length === 0) err(at('count'), 'expected count, or min and/or max');
            for (const k of given) if (!isInt(c[k]) || (c[k] as number) < 0) err(at(k), 'expected an integer >= 0');
            if (c.count !== undefined && (c.min !== undefined || c.max !== undefined)) err(at('count'), 'count excludes min and max');
            where(c.where, at('where'));
            for (const k of ['minTick', 'maxTick']) if (c[k] !== undefined && (!isInt(c[k]) || (c[k] as number) < 0)) err(at(k), 'expected an integer >= 0');
            break;
          }
          case 'pathVia':
            ref();
            if (!Array.isArray(c.cells) || c.cells.length === 0 || !c.cells.every(isPair)) err(at('cells'), 'expected a non-empty array of [x, y] cell coordinates');
            break;
          case 'minSeparation':
            owner();
            if (!isNum(c.distance) || c.distance < 0) err(at('distance'), 'expected a number >= 0');
            if (!isInt(c.fromTick) || c.fromTick < 0) err(at('fromTick'), 'expected an integer >= 0');
            break;
          case 'noIdleStuck':
            if (c.within !== undefined && (!isNum(c.within) || c.within < 0)) err(at('within'), 'expected a number >= 0');
            break;
          case 'facing':
            ref();
            if (!isPair(c.at)) err(at('at'), 'expected [x, y]');
            if (!isNum(c.withinDegrees) || c.withinDegrees <= 0 || c.withinDegrees > 180) err(at('withinDegrees'), 'expected a number in (0, 180]');
            if (!isInt(c.minTicks) || c.minTicks < 1) err(at('minTicks'), 'expected an integer >= 1');
            break;
          case 'travel':
            ref();
            if (!isNum(c.atLeast) || c.atLeast < 0) err(at('atLeast'), 'expected a number >= 0');
            if (c.fromTick !== undefined && (!isInt(c.fromTick) || c.fromTick < 0)) err(at('fromTick'), 'expected an integer >= 0');
            if (c.toTick !== undefined && (!isInt(c.toTick) || c.toTick < 1)) err(at('toTick'), 'expected an integer >= 1');
            break;
          case 'maxExcursion':
            ref();
            if (!isPair(c.from)) err(at('from'), 'expected [x, y]');
            if (!isNum(c.atMost) || c.atMost < 0) err(at('atMost'), 'expected a number >= 0');
            if (c.fromTick !== undefined) {
              v5only(at('fromTick'), 'fromTick on maxExcursion');
              if (!isInt(c.fromTick) || c.fromTick < 0) err(at('fromTick'), 'expected an integer >= 0');
            }
            break;
          case 'spread':
            if (!Array.isArray(c.refs) || c.refs.length < 2) err(at('refs'), 'expected at least two object refs');
            else c.refs.forEach((r: unknown, j: number) => { if (!knownRef(r)) err(`expect[${i}].refs[${j}]`, `unknown ref "${String(r)}"`); });
            if (!isNum(c.min) || c.min < 0) err(at('min'), 'expected a number >= 0');
            if (c.atTick !== undefined && (!isInt(c.atTick) || c.atTick < 0)) err(at('atTick'), 'expected an integer >= 0');
            break;
          case 'altitude':
            ref();
            range();
            if (!isInt(c.fromTick) || c.fromTick < 0) err(at('fromTick'), 'expected an integer >= 0');
            if (c.toTick !== undefined && (!isInt(c.toTick) || c.toTick < 1)) err(at('toTick'), 'expected an integer >= 1');
            break;
          case 'money':
            player();
            bounds(false);
            atTick();
            break;
          case 'player':
            player();
            if (!(SCENARIO_PLAYER_FIELDS as readonly unknown[]).includes(c.field)) err(at('field'), `expected one of ${SCENARIO_PLAYER_FIELDS.join(', ')}`);
            bounds(true);
            atTick();
            break;
          case 'templateCount':
            owner();
            if (!isStr(c.template)) err(at('template'), 'expected a ruleset object id');
            if (c.complete !== undefined && typeof c.complete !== 'boolean') err(at('complete'), 'expected a boolean');
            range();
            atTick();
            break;
          case 'interval':
            selector(c.from, at('from'));
            selector(c.to, at('to'));
            range();
            break;
          case 'object':
            ref();
            if (!(SCENARIO_OBJECT_FIELDS as readonly unknown[]).includes(c.field)) err(at('field'), `expected one of ${SCENARIO_OBJECT_FIELDS.join(', ')}`);
            bounds(true);
            atTick();
            break;
          case 'victory': {
            const ids = (key: 'winners' | 'defeated'): void => {
              const list = c[key];
              if (list === undefined) return;
              if (!Array.isArray(list)) return err(at(key), 'expected an array of player ids');
              list.forEach((id: unknown, j: number) => { if (typeof id !== 'string' || !playerIds.has(id)) err(`expect[${i}].${key}[${j}]`, `unknown player "${String(id)}"`); });
            };
            ids('winners');
            ids('defeated');
            if (c.winners === undefined && c.defeated === undefined) err(at('winners'), 'expected winners and/or defeated');
            for (const k of ['minTick', 'maxTick'] as const) if (c[k] !== undefined && (!isInt(c[k]) || (c[k] as number) < 0)) err(at(k), 'expected an integer >= 0');
            if (isInt(c.minTick) && isInt(c.maxTick) && c.minTick > c.maxTick) err(at('minTick'), 'minTick is greater than maxTick');
            if (c.cause !== undefined) {
              v5only(at('cause'), 'the "cause" field');
              if (!(SCENARIO_VICTORY_CAUSES as readonly unknown[]).includes(c.cause)) err(at('cause'), `expected one of ${SCENARIO_VICTORY_CAUSES.join(', ')}`);
            }
            break;
          }
          case 'aiEvent': {
            player();
            if (!isStr(c.type)) err(at('type'), 'expected an ai event type');
            where(c.where, at('where'));
            if (c.nth !== undefined && (!isInt(c.nth) || c.nth < 1)) err(at('nth'), 'expected an integer >= 1');
            for (const k of ['minTick', 'maxTick'] as const) if (c[k] !== undefined && (!isInt(c[k]) || (c[k] as number) < 0)) err(at(k), 'expected an integer >= 0');
            if (isInt(c.minTick) && isInt(c.maxTick) && c.minTick > c.maxTick) err(at('minTick'), 'minTick is greater than maxTick');
            break;
          }
          case 'aiState': {
            player();
            const named = ['counter', 'flag'].filter((k) => c[k] !== undefined);
            if (named.length !== 1) err(at('counter'), 'expected exactly one of counter and flag');
            for (const k of named) if (!isStr(c[k])) err(at(k), 'expected a name');
            if (c.flag !== undefined) {
              if (typeof c.is !== 'boolean') err(at('is'), 'a flag check needs "is": true or false');
              if (c.min !== undefined || c.max !== undefined) err(at('min'), 'a flag check takes only is');
            } else bounds(false);
            if (!isInt(c.atTick) || c.atTick < 0) err(at('atTick'), 'expected an integer >= 0');
            break;
          }
          case 'sight':
            if (typeof c.viewer !== 'string' || !playerIds.has(c.viewer)) err(at('viewer'), `unknown player "${String(c.viewer)}"`);
            ref();
            if (!(SCENARIO_SIGHTS as readonly unknown[]).includes(c.is)) err(at('is'), `expected one of ${SCENARIO_SIGHTS.join(', ')}`);
            if (!isInt(c.atTick) || c.atTick < 0) err(at('atTick'), 'expected an integer >= 0');
            break;
          case 'cell':
            if (typeof c.viewer !== 'string' || !playerIds.has(c.viewer)) err(at('viewer'), `unknown player "${String(c.viewer)}"`);
            if (!isPair(c.pos)) err(at('pos'), 'expected [x, y]');
            if (!(SCENARIO_CELL_STATES as readonly unknown[]).includes(c.is)) err(at('is'), `expected one of ${SCENARIO_CELL_STATES.join(', ')}`);
            if (!isInt(c.atTick) || c.atTick < 0) err(at('atTick'), 'expected an integer >= 0');
            break;
          case 'order':
            if (!Array.isArray(c.events) || c.events.length < 2) err(at('events'), 'expected at least two { event, where? } selectors');
            else c.events.forEach((e: unknown, j: number) => selector(e, `expect[${i}].events[${j}]`));
            break;
          case 'power': {
            player();
            if (!isStr(c.power)) err(at('power'), 'expected a special power id');
            const given = ['ready', 'readyAtTick', 'fired'].filter((k) => c[k] !== undefined);
            if (given.length !== 1) err(at('ready'), 'expected exactly one of ready, readyAtTick and fired');
            if (c.ready !== undefined && typeof c.ready !== 'boolean') err(at('ready'), 'expected a boolean');
            if (c.readyAtTick !== undefined && (!isInt(c.readyAtTick) || c.readyAtTick < 0)) err(at('readyAtTick'), 'expected an integer >= 0');
            if (c.fired !== undefined && (!isInt(c.fired) || c.fired < 0)) err(at('fired'), 'expected an integer >= 0');
            if (c.readyAtTick !== undefined && c.atTick !== undefined) err(at('atTick'), 'readyAtTick takes no atTick');
            if (c.after !== undefined && (c.readyAtTick === undefined || !isInt(c.after) || c.after < -1)) err(at('after'), c.readyAtTick === undefined ? 'only with readyAtTick' : 'expected an integer >= -1');
            atTick();
            break;
          }
          case 'science':
            player();
            if (!isStr(c.science)) err(at('science'), 'expected a science id');
            if (c.owns !== undefined && typeof c.owns !== 'boolean') err(at('owns'), 'expected a boolean');
            atTick();
            break;
          case 'upgrade':
            player();
            if (!isStr(c.upgrade)) err(at('upgrade'), 'expected a player upgrade id');
            if (c.owns !== undefined && typeof c.owns !== 'boolean') err(at('owns'), 'expected a boolean');
            atTick();
            break;
          case 'rank':
            player();
            if (c.field !== undefined && !(SCENARIO_RANK_FIELDS as readonly unknown[]).includes(c.field)) err(at('field'), `expected one of ${SCENARIO_RANK_FIELDS.join(', ')}`);
            bounds(false);
            atTick();
            break;
          case 'owner':
            ref();
            if (typeof c.is !== 'string' || !(playerIds.has(c.is) || c.is === SCENARIO_NEUTRAL_OWNER)) err(at('is'), `expected a player id or "${SCENARIO_NEUTRAL_OWNER}"`);
            atTick();
            break;
          case 'garrison':
            ref();
            if (!isInt(c.count) || c.count < 0) err(at('count'), 'expected an integer >= 0');
            atTick();
            break;
          case 'stealth':
            if (typeof c.viewer !== 'string' || !playerIds.has(c.viewer)) err(at('viewer'), `unknown player "${String(c.viewer)}"`);
            ref();
            if (!(SCENARIO_STEALTH_STATES as readonly unknown[]).includes(c.is)) err(at('is'), `expected one of ${SCENARIO_STEALTH_STATES.join(', ')}`);
            if (!isInt(c.atTick) || c.atTick < 0) err(at('atTick'), 'expected an integer >= 0');
            break;
          case 'contained':
            ref();
            if (c.in !== SCENARIO_TUNNELS && !knownRef(c.in)) err(at('in'), `expected "${SCENARIO_TUNNELS}" or a known ref, got "${String(c.in)}"`);
            if (c.is !== undefined && typeof c.is !== 'boolean') err(at('is'), 'expected a boolean');
            atTick();
            break;
          case 'tunnel': {
            player();
            const given = ['count', 'max'].filter((k) => c[k] !== undefined);
            if (given.length !== 1) err(at('count'), 'expected exactly one of count and max');
            for (const k of given) if (!isInt(c[k]) || (c[k] as number) < 0) err(at(k), 'expected an integer >= 0');
            atTick();
            break;
          }
          case 'disguise':
            if (typeof c.viewer !== 'string' || !playerIds.has(c.viewer)) err(at('viewer'), `unknown player "${String(c.viewer)}"`);
            ref();
            if (c.as !== null && !isStr(c.as)) err(at('as'), 'expected a template id or null');
            if (!isInt(c.atTick) || c.atTick < 0) err(at('atTick'), 'expected an integer >= 0');
            break;
          case 'setFlag':
            ref();
            if (!(SCENARIO_FLAG_SETS as readonly unknown[]).includes(c.set)) err(at('set'), `expected one of ${SCENARIO_FLAG_SETS.join(', ')}`);
            if (!isStr(c.flag)) err(at('flag'), 'expected a flag name');
            if (typeof c.is !== 'boolean') err(at('is'), 'expected a boolean');
            atTick();
            break;
          case 'rider':
            ref();
            if (c.template !== null && !isStr(c.template)) err(at('template'), 'expected a template id or null');
            atTick();
            break;
          case 'exists': {
            if (!isStr(c.template)) err(at('template'), 'expected a ruleset object id');
            if (c.player !== 'neutral') player(); // `neutral` is the owner of the map's own objects and of 2050 wrecks
            const given = ['count', 'min', 'max'].filter((k) => c[k] !== undefined);
            if (given.length === 0) err(at('count'), 'expected count, or min and/or max');
            for (const k of given) if (!isInt(c[k]) || (c[k] as number) < 0) err(at(k), 'expected an integer >= 0');
            if (c.count !== undefined && (c.min !== undefined || c.max !== undefined)) err(at('count'), 'count excludes min and max');
            if (isInt(c.min) && isInt(c.max) && c.min > c.max) err(at('min'), 'min is greater than max');
            atTick();
            break;
          }
        }
      });
    }
  }

  // Hashes.
  if (v.hashes !== undefined) {
    if (!isRecord(v.hashes)) err('hashes', 'expected { every, values }');
    else {
      if (!isInt(v.hashes.every) || v.hashes.every < 1) err('hashes.every', 'expected an integer >= 1');
      if (!Array.isArray(v.hashes.values)) err('hashes.values', 'expected an array');
      else {
        v.hashes.values.forEach((h: unknown, i: number) => {
          if (typeof h !== 'string' || !/^[0-9a-f]{8}$/.test(h)) err(`hashes.values[${i}]`, 'expected 8 lowercase hex digits');
        });
        if (v.hashes.controllers !== undefined) {
          v2only('hashes.controllers', 'controller hashes');
          if (!Array.isArray(v.hashes.controllers)) err('hashes.controllers', 'expected an array');
          else {
            v.hashes.controllers.forEach((h: unknown, i: number) => {
              if (typeof h !== 'string' || !/^[0-9a-f]{8}$/.test(h)) err(`hashes.controllers[${i}]`, 'expected 8 lowercase hex digits');
            });
            if (Array.isArray(v.hashes.values) && v.hashes.controllers.length !== v.hashes.values.length) err('hashes.controllers', 'expected as many samples as hashes.values');
          }
        }
        if (isInt(v.hashes.every) && isInt(v.run && isRecord(v.run) ? v.run.maxTicks : undefined)) {
          const maxSamples = Math.floor((v.run as { maxTicks: number }).maxTicks / v.hashes.every);
          if (v.hashes.values.length > maxSamples) err('hashes.values', `more samples (${v.hashes.values.length}) than ticks allow (${maxSamples})`);
        }
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  const value = (v.objects === undefined ? { ...v, objects: [] } : v) as unknown as ScenarioV2;
  return { ok: true, errors, value };
}

/**
 * gen.scenario/N -> gen.scenario/5 (decisions M6b-D2 and G-D1). Every earlier document is valid at schema 5 unchanged (the v4 and v5 additions are optional fields, new command
 * types and new check kinds), so the converter only moves the `schema` field; the recorded hashes stay as they were (a world that never uses a power hashes as before,
 * but a re-record of the real-data scenarios is a separate, planned step). Pure.
 */
export function upgradeScenario(doc: ScenarioV2): ScenarioV2 {
  return doc.schema === SCENARIO_SCHEMA_V5 || (doc.schema as string) === SCENARIO_SCHEMA_V6 ? doc : { ...doc, schema: SCENARIO_SCHEMA_V5 };
}
