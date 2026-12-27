// Main thread <-> sim worker protocol (plan 11.1). Plain structured-cloneable messages; the snapshot buffer is
// transferred. The byte layout of a snapshot is the sim's (`createSnapshotEncoder` / `createSnapshotDecoder`).
import type { AiDebugView, Command, MissionView, CommandRejectReason, CommandSource, Difficulty, DominationView, InspectView, LegalBuildCode, MapPackInput, PlayerAssist, QueueView, Relationship, SimEvent, Vec3, VictoryCause, VictoryMode } from '@threat-command/sim';
import type { AiLevel } from '@threat-command/client/ui/skirmishSetup';
import type { MissionStart, SimMapV0 } from '@threat-command/packs/sim';
import type { OverlayClassification, OverlayIssue, OverlayJson, OverlayTraceStep, OverlayV1 } from '@threat-command/packs';
import type { PlayerStats } from '@threat-command/client/ui/endStats';
import type { PlacementWhy } from '@threat-command/client/ui/placement';
import type { ScenarioResult } from '@threat-command/sim';
import type { ButtonInfo } from '@threat-command/client/ui/controlBarModel';
import type { PanelState } from '@threat-command/client/ui/promotionModel';
import type { ReplayPlayback, ReplaySpeed, ReplayView } from '../replay/port';

/**
 * What the sim runs (a real ruleset may also bring `players`, the factions of a world that is not a skirmish, and `simMap`, an engine-native map document in place of a stock map pack): a synthetic ruleset with the sim's stand-in parts, or a real ruleset (gen.rules/1 files). `map` is a stock
 * map as the pack stores it (the document plus the grey bytes of its height and cliff images); without one the world is a flat
 * 160 x 100 cell plain. The sim builds it with `fromMapPack`, the same adapter the headless CLI uses.
 * Milestone 7: `overlays` is the tuning stack applied to the ruleset files BEFORE the content is compiled (decision M7-D2); absent or
 * empty is Vanilla. A stack that fails `applyOverlays` is an `error` message and the game does not start. A world created with a
 * non-empty or empty stack is always live (it accepts `overlay.apply`).
 */
/** A scenario the page plays to be watched: its file, and the maps and rosters it names (`{ ref, logicHash }` maps are built by the page from the committed map sources). */
export interface ScenarioWatch {
  id: string;
  text: string;
  maps?: Record<string, MapPackInput>;
  refs?: Record<string, ScenarioRefMap>;
  rosters?: Record<string, Roster>;
}

/** A library map for a scenario's `{ ref, logicHash }`: the map input and the logicHash the map tools computed over it. */
export interface ScenarioRefMap { map: MapPackInput; logicHash: string }

export type SimSetup =
  /** `fixture` names the synthetic ruleset: `mini` (default), `base` (Milestone 5) or `skirmish` (Milestone 6: the skirmish AI's plans on the fixture map). */
  | { kind: 'fixture'; fixture?: 'mini' | 'base' | 'skirmish' | 'gla'; seed: number; spawns: SpawnSpec[]; map?: MapPackInput; skirmish?: SkirmishSetup; roster?: Roster; overlays?: OverlayV1[] }
  | { kind: 'rules'; seed: number; files: Record<string, { entries: unknown[] }>; spawns: SpawnSpec[]; map?: MapPackInput; skirmish?: SkirmishSetup; roster?: Roster; overlays?: OverlayV1[]; /** The ruleset pack the files are (`zh-rules`, `u2050-rules`): an overlay made for another pack is refused (`pack-mismatch`). Absent: nothing is checked. */ rulesPack?: string; players?: readonly string[]; simMap?: SimMapV0; /** `?game=2050&scenario=<id>`: the world is a scenario run at full speed and recorded, then played back tick by tick at the game's pace (`ScenarioWatch`); `spawns` stay empty. */ scenario?: ScenarioWatch };

/**
 * The roster filter of the match (Milestone 6 decision M6-D4): ruleset ids that may be built and researched; everything else is `notInRoster`.
 * The game loads `content/rosters/zh-core-m6.json` for a skirmish on real data; absent means no filter.
 */
export interface Roster { objects: readonly string[]; upgrades: readonly string[] }

/**
 * A base-building skirmish (plan 6.13, decision S3): the map's structures, supply sources and units become objects, player 1 (the
 * person at the keyboard) gets its faction's start building and units at start position `start`, and the opponent (player 2) is
 * either absent or an inert enemy base of the same kind at its own start position: a command center and a dozer, no AI.
 */
export interface SkirmishSetup {
  /** Campaign: the mission this game plays (the compiled `gen.mission/0` and its difficulty). Absent: a plain skirmish, and everything hashes as before. */
  mission?: MissionStart;
  faction: string;
  /** 1-based start position of the local player. */
  start: number;
  opponent: { kind: 'none' } | { kind: 'inert'; faction: string; start: number };
  /** Game setup cash; default the ruleset's `defaultStartingCash`. */
  startingCash?: number;
  /** Game setup "Build queue size": one queue limit for every producer (`SimConfig.queueLimit`); absent is each producer's own `MaxQueueEntries` and the game hashes as before. */
  queueLimit?: number;
  /** Game setup "No rush": AI players start no attack before this tick (`SimConfig.noRushTicks`, 30 ticks a second); absent is no window and the game hashes as before. */
  noRushTicks?: number;
  /** Game setup "Limit Superweapons" (`SimConfig.superweaponRestriction`): how many superweapons a player may hold at once; absent or 0 is no limit and the game hashes as before. */
  superweaponRestriction?: number;
  /** Game setup "Superweapons: None" (`SimConfig.noSuperweapons`): no player may build a superweapon. Absent is off and the game hashes as before. */
  noSuperweapons?: boolean;
  /** Ways to win (docs/plans/ways-to-win.md): the win condition (`SimConfig.victoryMode`). Never written as 'annihilation'; absent is the last alliance standing and the game hashes as before. */
  victoryMode?: VictoryMode;
  /**
   * Game setup handicap (the 2050 game's easier levels, built by `assistFor`): the bonuses of the person at the keyboard (player 1) and the AI players whose attack teams are built at
   * `teamSizePct` percent. The person's bonuses are aimed at the Easy-class AIs that are its enemies: when every enemy AI has one Easy-class level, `human` is that level's bonuses against
   * all of them; in a mixed match its fight factors (`armor`, `damage`) are rows in `human.versus`, one per Easy or Easiest enemy AI, and its income, build time, range and sight are those of the
   * strongest enemy AI (none when any enemy AI is Medium or Hard). `human` is absent when no enemy AI is Easy-class (an Easy ally gives no help; its slot still builds small teams). Absent
   * `assist`: nothing is granted and the game hashes as before. Zero Hour's start path never sets it.
   */
  assist?: { human?: PlayerAssist; smallTeams: readonly number[]; teamSizePct: number };
  /** Game setup (the 2050 game's AI ladder, built by `aiAssistFor`): the handicap of each Easy or Hard AI slot, a bonus or a penalty on the AI itself (`AI_LEVEL_ASSIST`). Absent: none, and the game hashes as before. */
  aiAssist?: readonly { player: number; assist: PlayerAssist }[];
  /**
   * Milestone 6: the slots of the setup screen, the human first (player 1) then the AIs in order (players 2 ...). When present they replace `opponent`:
   * every slot gets its faction's start building and units at its start position, AI slots get a controller of their difficulty (when the engine parts have one).
   */
  slots?: SkirmishSlotSetup[];
  /** The upgrade each mode key grants at tick 0 (the game's `setup.modes`); the slots' `mode` is looked up here. Absent when the game has no modes. */
  modeUpgrades?: Record<string, string>;
  /** The upgrade each general key grants at tick 0 (the game's `setup.generals`); the slots' `general` is looked up here. Absent when no slot has a general (Zero Hour, an old setup). */
  generalUpgrades?: Record<string, string>;
  /** QA, decision M6-D7 (`?autopilot=<difficulty>`): a controller of this difficulty plays player 1 as well. Off by default. */
  autopilot?: Difficulty;
  /**
   * QA (`&autopilotHuman=1`): the autopilot's slot stays a human player in the sim (type 'human', so build legality, the human rules and the slot's assist all apply as they do for a person)
   * while the controller plays it. Without it an autopilot slot is a computer player. Off by default; changes nothing when `autopilot` is absent.
   */
  autopilotHuman?: boolean;
  /**
   * "Start in progress": a controller of this difficulty plays the person's side (slot 1) for `ticks` ticks, with the type of a computer player, and is then taken away and the player made
   * a human one (`SimHost.handOver`, once the step of tick `ticks` is done). Everything before that is an ordinary AI-against-AI game from the same rules, map and AI, so a save or a
   * report of the game replays it by building the same world and stepping across the handover. Absent: no handover, and the game hashes as before.
   */
  prelude?: { ticks: number; difficulty: Difficulty; /** "Quiet opening": the AIs hold their attacks until the handover (a no-rush window of `ticks`, or the setup's own when longer), so the match reaches a later stage with armies built and nothing lost. */ quiet?: boolean };
}

export interface SkirmishSlotSetup {
  kind: 'human' | 'ai';
  /** The slot's own level. `easiest` is played by the sim as `easy` (`SimHost`); the sim has no such level. */
  difficulty: AiLevel | null;
  faction: string;
  /** Index into the client's player colour list (`PLAYER_COLORS`). */
  color: number;
  /** 1-based start position. */
  start: number;
  /** WP-4F (the 2050 setup's Team column): players with the same team number above 0 are allies; absent or 0 is no team (an enemy of every other player, as before). */
  team?: number;
  /**
   * P5 (docs/plans/2050-originality.md): the player's skirmish mode, a key of the game's `setup.modes` (never `random`: the setup drew it). The sim grants the player the mode's upgrade at tick 0
   * (`SkirmishSetup.modeUpgrades`). Hidden from the other players: no view, event or panel built for another player reads it. Absent in a game without modes (Zero Hour): nothing is granted.
   */
  mode?: string;
  /**
   * The player's general (docs/plans/2050-generals-build.md section 5): `standard`, or a key of the game's `setup.generals` for the slot's faction (never `random`: the setup drew it). The sim grants the
   * player the general's upgrade at tick 0 (`SkirmishSetup.generalUpgrades`); Standard grants nothing. A slot has a general or a mode, never both: a faction with generals takes a general and no mode.
   * Absent in a game without generals (Zero Hour) and on a faction without them: nothing is granted.
   */
  general?: string;
  /** An AI slot whose general was drawn at random: the other players are not told which (`publicSlots` drops `general` from such a slot). The sim never reads it. */
  generalHidden?: true;
}

/** The local player is always player 1. */
export const LOCAL_PLAYER = 1;

/** `z` is the terrain height under (x, y); `guard` orders the unit to guard where it stands from the first tick. */
export interface SpawnSpec { template: string; owner: number; x: number; y: number; yawDeg: number; guard?: boolean }

/** Per-template facts the renderer needs before it has seen an object of that template. */
export interface TemplateInfo {
  /** Original manufacturer, not the current owner; 2050 markings only. */
  veteranFaction?: string;
  id: string;
  kinds: string[];
  layer: 'ground' | 'air';
  geometry: { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number };
  /** Milestone 6b: the garrison capacity (`ContainMax` of a `container.garrison`); 0 for a template without one. */
  garrisonMax: number;
  /** 2050: the template has a hacker bay (`container.hackers`), so the click rules send its owner's hackers in on a right-click. Absent for everything else. */
  hackerBay?: true;
  /** The template has a weapon in some weapon set: the click rules need to know whether a selection can attack at all (EA `isAbleToAttack`). Absent counts as armed. */
  armed?: boolean;
  /** Milestone 6b: the template can stealth (it has a `stealth` module), so the unit layer may shimmer it. */
  stealth: boolean;
  /** The template has a weapon set for the car bomb condition, so a Terrorist can turn it into one (`infiltrate.carBomb`); the click rules need it to tell a car-bomb target from any vehicle. */
  carBombable?: true;
  /** 2050: the template carries `scrapGather` (the Tinker), so the click rules send it to salvage a wreck on a right-click. Absent for everything else. */
  scrapGather?: true;
  /** GLA milestone (WP-D): what the client needs to know of a template's GLA modules; absent for a template with none. */
  gla?: GlaFacts;
  /** Supply visuals: the template's part in the supply economy (a carrier, a warehouse or a supply center); absent for everything else. */
  supply?: SupplyFacts;
  /** 2050 Kiln: the template carries `heat` (its tiers, their damage, the burn; sim worker `heatFacts.ts`), for the heat bar. Absent for everything else. */
  heat?: import('@threat-command/client/ui/heatModel').HeatFacts;
  /** 2050 Argent: the template is a Mesh node (its radius, reach and anchors; sim worker `meshFacts.ts`), for the Mesh overlay. Absent for everything else. */
  mesh?: import('@threat-command/client/ui/meshModel').MeshNodeFacts;
  /** 2050 map structures (objectives O11): the template carries `objective`; its role and what it does for a holder (`objectiveFactsOf`), for the info lines, notices and minimap. Absent for everything else. */
  objective?: import('../ui/objectiveModel').ObjectiveFacts;
}

/** `carrier`: a truck, worker or Chinook (`max` = its full load in boxes). `stock`: a warehouse (`max` = its starting stock). `center`: where carriers unload. */
export interface SupplyFacts { role: 'carrier' | 'stock' | 'center'; max: number }

/** `tunnel`: a tunnel network entrance. `hole`: a rebuild hole, with the delay before its worker is made. `rider`: a rider-change container (the Combat Bike). `undead`: a body with a second life (the Battle Bus). */
export interface GlaFacts { tunnel?: true; hole?: { respawnDelayMs: number }; rider?: true; undead?: true }

export interface DebugSelection { paths: boolean; ranges: boolean; grid: boolean }

/**
 * A placement-ghost question (plan 6.12 step 4): the sim's build assistant answers; the client holds no placement rule. GLA milestone: for the Sneak Attack's ghost `dozer` is the
 * source object of the power (0: the shortcut twin, the host picks one of the player's structures); the build assistant checks the site the same way.
 */
export interface PlacementQueryMsg { id: number; dozer: number; template: string; x: number; y: number; yawDeg: number }

// ── Milestone 7: the tuning messages (plan 7.4, 8, 9). Answered by `tuningHost.ts` against the worker's own base ruleset; neither mutates the sim. ──

/**
 * One tunable field of one template as the panel shows it (plan 8): the trace of the field the template RESOLVES to after the stack.
 * A weapon field of a Crusader is the trace of the weapon its weapon set names, with the "via" line.
 */
export interface TuningFieldView {
  /** The catalogue row id (`TUNABLE_FIELDS` of `@threat-command/client/tuning/catalog`). */
  row: string;
  /** Where the value lives after resolving references (`weapons`, `ov.CrusaderTankGun_MOD_AmericaTankCrusader`, `damage.primary`). */
  kind: string;
  entry: string;
  /** Canonical path (`formatPath`). */
  path: string;
  /** `weaponSets[key=].weapons[slot=primary] -> ov.CrusaderTankGun_MOD_AmericaTankCrusader`; null for a field of the template itself. */
  via: string | null;
  base: OverlayJson | undefined;
  /** For a clone's field: the id it was cloned from. */
  clonedFrom: string | null;
  /** Every overlay's change, in stack order. */
  steps: OverlayTraceStep[];
  result: OverlayJson | undefined;
  live: 'live' | 'newObjects';
  /** The ruleset ids of the objects that use the shared definition this field lives in (from the reference index); empty for a field of the template itself. */
  users: string[];
}

export type TuningDescribe =
  | { ok: true; template: string; label: string | null; fields: TuningFieldView[] }
  | { ok: false; message: string };

/** `ok: true`: the stack applies; `classification` lists every changed leaf by liveness, `templates` the field views of the requested templates. */
export type TuningPreview =
  | { ok: true; stackHash: string; classification: OverlayClassification; warnings: OverlayIssue[]; templates: Record<string, TuningFieldView[]> }
  | { ok: false; issues: OverlayIssue[] };

/** Save and load (docs/plans/save-load.md): one command as the world logged it (the tick it was applied on, and who issued it). */
export interface SavedCommand { tick: number; command: Command; source: CommandSource }

/** The world hash is recorded every this many ticks while a game runs (and checked at the same ticks while a save loads). */
export const CHECKPOINT_EVERY = 300;

/**
 * A load (docs/plans/save-load.md section 4): with `init`, the worker builds the world of `setup`, then replays `log` with the AI controllers running (their `ai` commands are
 * issued again by the controllers, so the logged ones are skipped), checks every recorded checkpoint on the way, and stops paused at `tick`, where `hash` and `controllersHash`
 * must match. `pending` are the commands that were queued for the tick after the save; they are queued again at the end. `contentHash` must be the compiled content's.
 */
export interface RestorePlan {
  tick: number;
  log: SavedCommand[];
  pending: SavedCommand[];
  /** `[tick, World.hash() as 8 hex digits]`, every `CHECKPOINT_EVERY` ticks. */
  checkpoints: [number, string][];
  hash: string;
  controllersHash: string;
  contentHash: string;
  /**
   * Save/load stage 2 (gen.save/2): the save's full-state checkpoints, unpacked to their JSON text, ascending tick (the last one is normally at `tick`). The worker restores
   * the latest one its build can take (the same `simVersion`, a matching hash) and replays only what follows it; when none can be taken it replays the whole log, as a
   * gen.save/1 load does, and says why (`RestoreResult.fallback`).
   */
  state?: { simVersion: string; format: number; checkpoints: { tick: number; json: string }[] };
  /**
   * "Start in progress": not a save but a new game's fast-forward to the handover tick (`SkirmishSetup.prelude`). Nothing is fed (the controllers play), nothing is checked against a
   * save (`hash`, `controllersHash` and `contentHash` are empty), and the fast-forward ends with `wiped` when the person's side is defeated, or the game decided, before the tick.
   */
  fresh?: true;
  /** With `fresh`: end with `unarmed` when the person's side reaches the tick with no armed unit. */
  needArmy?: boolean;
}

/** What a checkpoint holds besides the world (save/load stage 2): the worker host's own state at the save tick. */
export interface HostCheckpoint {
  /** The end-screen numbers so far (`StatsTracker.snapshot`). */
  stats: ReturnType<import('@threat-command/client/ui/endStats').StatsTracker['snapshot']> | null;
  localDefeatSent: boolean;
  /** Ways to win: why the local player fell, while `localDefeatSent` (absent: annihilation, or a save from before causes were kept). */
  localDefeatCause?: VictoryCause;
}

/** What a save takes from the worker: everything `RestorePlan` needs, read in one step between two ticks. `world` false: no game is running. */
export interface SimSaveState {
  world: boolean;
  tick: number;
  hash: string;
  controllersHash: string;
  contentHash: string | null;
  log: SavedCommand[];
  pending: SavedCommand[];
  checkpoints: [number, string][];
  paused: boolean;
  speed: number;
  /**
   * Save/load stage 2: the full-state checkpoint at `tick` as JSON text (`{ world, host }`: the sim's `WorldCheckpoint`, without the command log, and `HostCheckpoint`), the sim build it
   * belongs to, and why there is none (null when there is one). A save without a checkpoint still loads, by replay.
   */
  checkpoint: string | null;
  checkpointError: string | null;
  simVersion: string;
  /** Milliseconds the checkpoint took to make (the world walk and the JSON). */
  checkpointMs: number;
}

export type RestoreResult =
  /**
   * `via`: how the world reached the save tick (save/load stage 2): restored from the checkpoint at `from` (and replayed from there, when it is earlier), or replayed from the start.
   * `fallback`: why a checkpoint the save carried was not used (another build, a hash that differed after the restore), or absent.
   */
  | { ok: true; tick: number; hash: string; controllersHash: string; ms: number; via: 'checkpoint' | 'replay'; from: number; fallback?: string }
  /** `diverged`: a checkpoint on the way differed (the build plays this game differently from the one that saved it); `final`: the hashes at the save tick differed. */
  | { ok: false; code: 'diverged' | 'final'; tick: number; expected: string; got: string; message: string }
  /**
   * A start in progress that cannot be handed over. `wiped`: the fast-forward ended before the handover tick, the person's side defeated (or the game decided) at `tick`. `unarmed`
   * (only with `RestorePlan.needArmy`): it reached the handover tick with no armed unit on that side.
   */
  | { ok: false; code: 'wiped' | 'unarmed'; tick: number; expected: ''; got: ''; message: string };

/** The log of a terminal match, not a save: no pending orders or full-state checkpoint. */
export interface ReplayTape extends Omit<RestorePlan, 'pending' | 'fresh' | 'needArmy' | 'state'> { simVersion: string; mapHash: string }
export type ReplaySetup = Pick<SimSetup, 'seed' | 'roster' | 'overlays'> & { skirmish: SkirmishSetup; rulesPack?: string };
export interface ReplayFinish {
  matchId: string;
  setup: ReplaySetup;
  tape: ReplayTape;
  winners: number[];
  stats: { player: number; stats: PlayerStats }[];
  /** Ways to win: how the match ended; absent means 'annihilation'. */
  cause?: VictoryCause;
}
export type ReplayStatus = Pick<ReplayPlayback, 'tick' | 'paused' | 'speed' | 'viewer' | 'message'> & { phase: Exclude<ReplayPlayback['phase'], 'opening'>; verified?: { hash: string; controllersHash: string } };
export type ReplayControl =
  | { t: 'replay.pause'; paused: boolean }
  | { t: 'replay.speed'; speed: ReplaySpeed }
  | { t: 'replay.seek'; tick: number }
  | { t: 'replay.viewer'; viewer: ReplayView }
  | { t: 'replay.exit' };
export type ReplayInit = { tape: ReplayTape; mapHash: string };

export type ToSim =
  | { t: 'init'; setup: SimSetup; restore?: RestorePlan; recording?: { id: string; mapHash: string }; replay?: ReplayInit }
  | ReplayControl
  /** Save and load: the world's state for a save, answered by `save` with the same `id`. */
  | { t: 'save'; id: number }
  | { t: 'command'; command: Command }
  /** The ids the control bar shows (selection changes); the worker answers with `ui` now and after each tick when the answer changed. */
  | { t: 'select'; ids: number[] }
  | { t: 'placement'; query: PlacementQueryMsg }
  | { t: 'control'; action: 'pause' | 'resume' | 'step' | 'speed'; speed?: number }
  /**
   * Look milestone QA (`?freeze=<tick>`, docs/plans/milestone-look.md 8): run the sim as fast as the worker can to `tick`, then pause it. The ticks before `tick - warm` run without snapshots or
   * events (one silent snapshot closes that phase), the last `warm` ticks run as normal steps so the effects of that stretch are alive in the frame. Deterministic: the same game reaches the same tick.
   */
  | { t: 'control'; action: 'freeze'; tick: number; warm?: number }
  | { t: 'debug'; channels: DebugSelection }
  /**
   * The issue reporter (apps/game/src/report): the world's state at this instant, answered by `report` with the same `id`. With `pause` the sim is paused in the same step as the
   * answer is made, so the tick, hash and command log are those of the tick the game stops on, and `wasPaused` says whether it already was (the dialog then leaves it paused).
   */
  | { t: 'report'; id: number; pause: boolean }
  | { t: 'runScenario'; id: string; text: string; files?: Record<string, { entries: unknown[] }>; maps?: Record<string, MapPackInput>; /** The roster files a scenario names, by the path it names them with (content/rosters/*.json). */ rosters?: Record<string, Roster>; /** Library maps of `{ ref, logicHash }` scenarios, by ref. */ refs?: Record<string, ScenarioRefMap> }
  /** Milestone 6: the AI debug overlay asks for one AI player's view; also turns the `ai*` events on for the client while the overlay is up. */
  | { t: 'aiDebug'; player: number | null }
  /** QA hook: `debug.*` commands are on in the worker; this asks for a kill list and reveal in one message (the end screen walkthrough). */
  | { t: 'qa'; action: 'killStructures'; player: number }
  /** Milestone 6b: would a power button accept this target? Answered by `powerTarget` with the sim's `powerTargetVerdict` (the targeting cursor's red or green). */
  | { t: 'powerTarget'; query: PowerTargetQuery }
  /** Milestone 7: the tunable fields of one template with base, steps and result. `stack` defaults to the stack in force in the running world (the start stack, then the last applied). Answered by `tuning`. */
  | { t: 'tuning.describe'; id: number; template: string; stack?: OverlayV1[] }
  /** Milestone 7: what a stack would do, without touching the sim (apply, classify, trace). `templates` are the ones whose field views to return. Answered by `tuningPreview`. */
  | { t: 'tuning.preview'; id: number; stack: OverlayV1[]; templates?: string[] };

/** A targeting-cursor question: the power button (command id) and what it hovers, an object id or a ground point. */
/** GLA milestone: `actor` is the unit an enter-type button (hijack, car bomb, sabotage) would send; the verdict is the sim's `enterCollideVerdict` for it and the hovered object. */
/** `action`: set for a field button that is in no command set (FI-5f: `towWreck`), which the worker answers by its action instead of the ruleset's command. */
export interface PowerTargetQuery { id: number; command: string; obj?: number; x?: number; y?: number; actor?: number; action?: string }

export interface DebugFrame {
  tick: number;
  /** Smoothed path nodes per object: [x, y, z, x, y, z, ...]. */
  paths: { id: number; nodes: number[] }[];
  /** Weapon ranges per object and slot. */
  ranges: { id: number; slot: string; range: number }[];
}

export interface DebugGridMsg { cols: number; rows: number; cellSize: number; origin: { x: number; y: number }; cells: Uint8Array }

export interface SimStats {
  tickMs: number; objects: number; tick: number; paused: boolean; speed: number;
  /** Milestone 7: how long the last accepted `overlay.apply` took in the worker (ms), absent before the first one (plan 12, observability). */
  applyMs?: number;
}

/** What the sim says about the current selection (decision M5-D1: availability is the sim's, the client only draws it). */
export interface UiState {
  tick: number;
  selection: number[];
  buttons: ButtonInfo[];
  queues: QueueView[];
  inspect: (InspectView & { /** Own single 2050 unit only. */ kills?: number })[];
  /** Milestone 6b: the general's promotion panel and the power shortcut bar (player level, independent of the selection). */
  panel: PanelState;
  /** 2050 Taps (FI-5d, docs/components/tap.md): the person's own Taps and the marked enemy Taps in the person's structures. Absent for a side with no hacker (every Zero Hour side). */
  taps?: TapFacts;
  /** Fray's field orders (FI-5f UI, sim worker `fieldFacts.ts`): the selection's tow and kit facts. Absent when the selection holds no own unit that tows or takes kits. */
  field?: import('@threat-command/client/ui/fieldOrders').FieldFacts;
  /** Every wreck the person's Tinkers have in tow, and whether it could be set down where it hangs. Absent when none is. */
  towMarks?: import('@threat-command/client/ui/fieldOrders').TowMark[];
  /** 2050 Kiln (sim worker `heatFacts.ts`): whether the person owns Coolant, while the selection holds one of the person's heat units. Absent otherwise. */
  heat?: { coolant: boolean };
  /** 2050 Argent (sim worker `meshFacts.ts`): the selection's own armed units the Mesh reaches and its own nodes that are joined. Absent for a side with no Mesh or a selection with neither. */
  mesh?: import('@threat-command/client/ui/meshModel').MeshSelection;
  /** Ways to win (sim worker, `VictoryService.domination`): the running domination hold, present only while one runs. */
  domination?: DominationView;
  /** Ways to win, a Domination match: the living objectives, and how many the local player's side owns; absent in every other mode and on a map with none. */
  objectives?: { held: number; total: number };
  /** Campaign (sim worker, `World.mission()`): the objectives' states and how the mission ended; present only in a mission game. */
  mission?: MissionView;
  /** Campaign (sim worker, `missionTargets.ts`): the last buildings an open destroy-all objective needs, to mark on the ground and the radar; absent while there are many. */
  missionTargets?: readonly import('./missionTargets').MissionTarget[];
  /** 2050 objectives (sim worker `claimFacts.ts`): the hold-to-claim in progress on the one selected structure, when there is one the person can see. Absent otherwise. */
  claim?: import('./claimFacts').ClaimFacts;
}

/** What a side's Tap does (the `tap` component's `effect`): Argent's Hub shells it, Kiln siphons money, Fray disables it, the Null Directive takes power. */
export type TapEffect = 'shell' | 'siphon' | 'disable' | 'power';

/**
 * The person's Taps (sim worker `tapFacts.ts`). `mine`: the enemy structures the person holds a Tap in. `marked`: the person's own structures holding an enemy Tap that a detector of the
 * person found; an enemy Tap no detector found is in nothing the client is sent. `count` of `limit` Taps; `effect` is what the person's Tap does. Clearing a Tap needs no upgrade, so there is no flush fact.
 */
export interface TapFacts { mine: number[]; marked: number[]; count: number; limit: number; effect: TapEffect }

/** A skirmish as started: who got which building and units, and where the camera should look. */
export interface SkirmishReady {
  focus: { x: number; y: number };
  /** The world's no-rush window (`World.noRushTicks`): the HUD counts it down. Absent for a game with none. */
  noRushTicks?: number;
  players: { player: number; building: number | null; units: number[]; kind?: 'human' | 'ai'; difficulty?: AiLevel | null; faction?: string; color?: number; start?: number; controller?: boolean }[];
  /** Counts from `spawnMapObjects`. */
  mapObjects: { created: number; byKind: Record<string, number>; skipped: Record<string, number> };
}

export type FromSim =
  | { t: 'ready'; catalog: TemplateInfo[]; map: { width: number; height: number }; contentHash: string; unported: string[]; skirmish?: SkirmishReady; usesPower?: boolean; /** `World.relationship(a, b)` for every pair of players (allies come from the setup's teams); the page's friend test reads it. */ relations?: Relationship[][] }
  | { t: 'replay.finished'; finish: ReplayFinish }
  | { t: 'replay.status'; state: ReplayStatus }
  | { t: 'replay.reset' }
  | { t: 'replay.closed' }
  | { t: 'ui'; ui: UiState }
  /** The answer to `report`: no world yet (`world: false`, the rest empty), or its tick, `World.hash()` (8 hex digits), the sim's command log so far and the content hash. */
  | { t: 'report'; id: number; world: boolean; tick: number; hash: string; wasPaused: boolean; contentHash: string | null; commandLog: { tick: number; command: unknown; source: string }[] }
  /** Milestone 6b: the answer to `powerTarget` with the same `id`; `verdict` null: the target fits. */
  | { t: 'powerTarget'; id: number; verdict: CommandRejectReason | null }
  /** Milestone 6b: the apparent owner of every garrisoned building the local player can see (`[object id, player]`), posted when it changed. */
  | { t: 'garrison'; owners: [number, number][] }
  /** 2050 objectives O11: `[structure id, claimer, step 1..CLAIM_STEPS]` of every hold-to-claim running on a structure the local player sees (`claimsInSight`); posted when it changes. */
  | { t: 'claims'; claims: [number, number, number][] }
  | { t: 'placement'; id: number; code: LegalBuildCode; why: PlacementWhy }
  /**
   * `shields`: on a 2050 open map (docs/plans/base-shield.md), every standing base shield and how it relates to the person (sim worker `shieldFacts.ts`), every tick; absent on a map with the
   * fog of war (Zero Hour, the 2050 game while the open map is switched off), so those messages are unchanged.
   */
  | { t: 'tick'; tick: number; buffer: ArrayBuffer; events: SimEvent[]; hash: string | null; stats: SimStats; shields?: import('@threat-command/client/render/shieldLook').ShieldMark[]; /** 2050 Canopy domes the person may be told of (sim worker `shieldFacts.ts` `domeMarksOf`), every tick; absent when there is none. */ domes?: import('@threat-command/sim').DomeView[]; mesh?: import('@threat-command/client/ui/meshModel').MeshMarks }
  | { t: 'debug'; frame: DebugFrame }
  /** Milestone 6: a computer player's decisions (`aiDebug`), null when it has no controller. */
  | { t: 'aiDebug'; player: number; view: AiDebugView | null }
  /**
   * Milestone 6: the end screen's cue, with the numbers of every player counted from the unfiltered event stream. Posted when the game is over (`over`, with
   * the winners) and, once, when the local player is defeated while the others play on (`over` false, no winners yet).
   */
  | { t: 'gameOver'; tick: number; winners: number[]; over: boolean; stats: { player: number; stats: PlayerStats }[]; /** Ways to win: the game's cause when `over`, the local player's defeat cause otherwise; absent means 'annihilation'. */ cause?: VictoryCause }
  | { t: 'debugGrid'; grid: DebugGridMsg }
  | { t: 'scenarioResult'; id: string; result: ScenarioResult }
  /** Milestone 7: the answer to `tuning.describe` / `tuning.preview` with the same `id`. */
  | { t: 'tuning'; id: number; result: TuningDescribe }
  | { t: 'tuningPreview'; id: number; result: TuningPreview }
  /** Save and load: the answer to `save`. */
  | { t: 'save'; id: number; state: SimSaveState }
  /** A load's replay (`init` with `restore`) has reached `tick` of `of`. */
  /** `phase`: `checkpoint` while the worker restores a full-state checkpoint (save/load stage 2), `replay` while it replays the log. */
  | { t: 'restoreProgress'; tick: number; of: number; phase?: 'checkpoint' | 'replay' }
  /** A load's replay ended: paused at the save tick with matching hashes, or refused. */
  | { t: 'restored'; result: RestoreResult }
  | { t: 'error'; message: string; tick?: number };

export const TICK_MS = 1000 / 30;
export const MAX_CATCH_UP = 5;

/**
 * The fixed-step plan (plan 11.1): how many ticks to run now and the accumulator left over. Real elapsed time is
 * scaled by `speed`; at most `MAX_CATCH_UP` ticks run per call, and the surplus beyond that is dropped so a stalled tab
 * does not spiral.
 */
export function planSteps(accMs: number, dtMs: number, speed: number, paused: boolean): { steps: number; accMs: number } {
  if (paused) return { steps: 0, accMs: 0 };
  let acc = accMs + Math.max(0, dtMs) * speed;
  let steps = Math.floor(acc / TICK_MS);
  acc -= steps * TICK_MS;
  if (steps > MAX_CATCH_UP) { steps = MAX_CATCH_UP; acc = 0; }
  return { steps, accMs: acc };
}

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
