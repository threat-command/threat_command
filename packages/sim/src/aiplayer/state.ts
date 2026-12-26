// Runtime state of one skirmish AI player (the counterpart of EA's `AIPlayer` / `AISkirmishPlayer` members, the script engine's counters and flags, and `TeamInQueue` /
// `WorkOrder`). Plain data: every field is hashed by `AiPlayer.writeHash`, so a replay with the same seed gives the same controller hash. Docs: skirmish-ai.md.

import type { AiScriptDef, HashWriter, ObjectId, ObjectView, Vec2 } from '../contracts';

/** `BuildListInfo::UNLIMITED_REBUILDS`. */
export const UNLIMITED_REBUILDS = -1;

/** One structure of the AI's build list (`BuildListInfo`): where it goes, how often it may be rebuilt, and which object currently fills it. */
export interface BuildEntry {
  template: string;
  pos: Vec2;
  /** Radians (the data's `angleDeg` converted once). EA does not rotate the angle with the base, only the position. */
  yaw: number;
  rebuilds: number;
  automatic: boolean;
  priority: boolean;
  /** True for the entry of the starting command centre, whose object exists from the first tick. */
  initiallyBuilt: boolean;
  /** The object filling this entry, or 0. */
  objectId: ObjectId;
  /** Tick the object was placed or lost (+1), 0 when it never was; the rebuild delay counts from it. */
  timestamp: number;
  underConstruction: boolean;
  /** Supply-centre bookkeeping (`setSupplyBuilding`, desired and current gatherers). */
  supply: boolean;
  desiredGatherers: number;
  currentGatherers: number;
  /** A `build` command was issued for this entry at this tick and the structure has not shown up yet (0 = none). */
  pendingTick: number;
  /** Where that structure was placed (the build-list position, or the legal spot the spiral search found). */
  placed: Vec2;
  /** No placement is attempted before this tick: a spot that could not be found is not searched for again at once (EA has no such pause). */
  retryTick: number;
  /** 2050 only: first tick (+1) the planned footprint was refused for overlap, while it remains blocked. Hashed only while set. */
  footprintBlockedSince?: number;
  /** 2050: the tick a Reactor entry's spot was first seen unsafe (an enemy within the safe radius); cleared when it is safe again. */
  unsafeSince?: number;
  /** 2050 only: the plan asked for this structure with the save-up flag (the Argent Ops Center), so the planner holds the army back for its price while it waits to be placed. Hashed only when set. */
  saveUp?: boolean;
  /** GLA milestone: the rebuild hole the entry's building left; while it is set `objectId` is the hole ("being rebuilt"), until the reconstructed building is adopted. Hashed only when set. */
  viaHole?: ObjectId;
  /** The structure that filled this entry was destroyed or taken, and the entry is not filled again yet (2050 factions: the planner saves for it, base/index.ts). Hashed only when set. */
  lost?: boolean;
  /** 2050 factions: planner passes in a row that found the entry's builder with no ground route to its unfinished structure (base/index.ts `unstick`). Hashed only when set. */
  noRoutePasses?: number;
  /** 2050 factions: where the builder stood at the last planner pass that found it short of its unfinished structure, and the passes in a row it has not moved from there (`unstick`). Hashed only once `stallPasses` is above 0. */
  stallAt?: Vec2;
  stallPasses?: number;
}

/** `WorkOrder`: N units of a template wanted for a queued team. */
export interface WorkOrder {
  template: string;
  /** The factory the unit is queued at, or 0. */
  factory: ObjectId;
  numCompleted: number;
  numRequired: number;
  required: boolean;
  gatherer: boolean;
  /** Tick of the `train` command that set `factory` (0 = none); the order is released when the factory's queue does not show it. */
  issuedTick: number;
}

/** A team instance (`Team`): the members and the script hooks. Index `proto` into `SkirmishAiDef.teams`. */
export interface TeamInstance {
  proto: number;
  /** Per-prototype counter, the `instance` of the `aiTeam*` events. */
  id: number;
  members: ObjectId[];
  /** `Team::setActive`: false while the team is still being built. */
  active: boolean;
  /** Set on activation; the next team-state pass runs the on-create script and clears it. */
  created: boolean;
  /** `m_shouldAttemptGenericScript` per hook. */
  hookArmed: boolean[];
  /** `Team::setRecruitable`: null = use the prototype's flag. */
  recruitable: boolean | null;
  /** `TEAM_EXECUTE_SEQUENTIAL_SCRIPT` queue (the running script first). */
  sequential: SequentialRun[];
  /** Tick of the last order given to the team: its members still look idle until the commands are applied, so the team counts as busy for the rest of that tick. */
  ordersTick: number;
  /** `Team::m_curUnits` / `m_destroyThreshold`: the live count and the count at or below which `teamOnDestroyedScript` runs (-1 once it has). Only teams whose template has that script use them. */
  curUnits: number;
  destroyThreshold: number;
  /** `Team::m_wasIdle`: the team was idle at the previous team-state pass (`teamOnIdleScript` needs two in a row). */
  wasIdle: boolean;
  /** `Team::m_seeEnemy`: a member saw an enemy at the previous pass (`teamEnemySightedScript` / `teamAllClearScript` fire on the change). */
  seeEnemy: boolean;
  /** `TEAM_SET_ATTITUDE`'s mood (Milestone 6b). Absent until a script sets it; hashed only then, so teams that never set one hash as before. */
  attitude?: number;
  /** 2050 weighted targets: the enemy this team's wave is aimed at, drawn at its first order at an enemy (enemy.ts `waveTarget`). Hashed and saved only when set. */
  waveTarget?: number;
  /** 2050 wave switch: the wave `waveTarget` was drawn for. `launch` is the build cost of the members at the draw, `roster` the cost of each (so a death can be priced), `lost` the cost and the number of members lost to each killing player, `switched` that the wave changed target once. Set with `waveTarget`, hashed and saved only then. */
  wave?: WaveRecord;
  /** 2050 objectives (O10c): the approach lane this team was ordered along for `target` (the enemy's start index plus one) when the script named `role`, and the tick of its last order along it (behaviours `approachLabel`). Absent on a map with no objective structure; hashed only when set. */
  lane?: { target: number; role: string; label: string; tick: number };
  /** `teamGuardInTunnelNetwork` (GLA milestone): the team guards the player's tunnel network. Absent until a script orders it; hashed only then. */
  tunnelGuard?: { nemesis: ObjectId; nextScan: number };
}

/** The losses of one attack wave, kept so a heavy loss to a player other than the drawn target moves the wave to that player (enemy.ts `noteEvents`). */
export interface WaveRecord {
  launch: number;
  roster: [ObjectId, number][];
  /** [player, cost lost to them, members they killed] */
  lost: [number, number, number][];
  switched: boolean;
}

export interface SequentialRun {
  script: string;
  /** -1 before the first action. */
  instruction: number;
  /** Remaining repeats (-1 forever). */
  loops: number;
  /** Re-run the current instruction next time instead of advancing (a wait that has not been met). */
  hold: boolean;
}

/** `TeamInQueue`. `team` is null for the dozer and supply-truck orders, which belong to the player's default team. */
export interface QueuedTeam {
  team: TeamInstance | null;
  orders: WorkOrder[];
  frameStarted: number;
  priorityBuild: boolean;
  reinforcement: boolean;
  reinforcementId: ObjectId;
  sentToStart: boolean;
}

export interface ScriptRt {
  def: AiScriptDef;
  index: number;
  active: boolean;
  frameToEvaluate: number;
  /** `Script::getConditionTeamName`: the team the conditions iterate over. */
  conditionTeamName: string | null;
}

export interface CounterRt {
  value: number;
  countdown: boolean;
}

export function hashVec(h: HashWriter, v: Vec2): void {
  h.f64(v.x);
  h.f64(v.y);
}

/** True for the objects that are neither destroyed nor dying. */
export type Alive = (o: ObjectView) => boolean;
