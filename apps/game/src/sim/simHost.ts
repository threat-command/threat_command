// The sim worker's brain, free of `self` and timers so tests drive it directly (plan 11.1): builds a world from a setup,
// runs it on a fixed-step accumulator, answers commands, and posts one message per tick with the encoded snapshot.
// The timer that calls `pump` lives in simWorker.ts, never in @threat-command/sim.
import {
  aiDebug, explainPlacementAt, commandButtons, compileContent, enterCollideVerdict, createReadonlyView, playerBattlePlan, playerPanel, powerTargetVerdict, createSim, createSnapshotEncoder, defaultMapBuilder, eventsForViewer, formatOverlayIssues, fromMapPack, inspect,
  overlayRuleset, parseScenario, queues, realParts, refMapBuilder, rulesetFromFiles, rulesetInputToDocs, runScenario, skirmishPlayerSetups, spawnMapObjects, startSkirmish, stockMapBuilder, stockMapsOf, TICKS_PER_SECOND,
} from '@threat-command/sim';
import type { SimObject, CommandButtonView, Controller, EnginePartsProvider, LibraryMap, MapPackInput, RunOptions, ScenarioResult, PlayerSetup, MapSource, PlayerIndex, RulesetInput, SimContent, SnapshotEncoder, World } from '@threat-command/sim';
import type { ButtonInfo } from '@threat-command/client/ui/controlBarModel';
import { scrapCostText } from '@threat-command/client/ui/controlBarModel';
import { StatsTracker } from '@threat-command/client/ui/endStats';
import type { PlayerStats } from '@threat-command/client/ui/endStats';
import { sideEnergyObjects, weaponSwitchLit } from '@threat-command/client/ui/glaModel';
import { planButtonState } from '@threat-command/client/ui/battlePlanModel';
import { battlePlanOf } from '@threat-command/client/ui/powerModel';
import { ranksOf } from '@threat-command/client/ui/promotionModel';
import type { PanelState } from '@threat-command/client/ui/promotionModel';
import type { OverlayV1, RulesDocs } from '@threat-command/packs';
import { CHECKPOINT_EVERY, LOCAL_PLAYER, planSteps } from './protocol';
import type { ScenarioRefMap, ScenarioWatch } from './protocol';
import { CHECKPOINT_FORMAT, CheckpointRefused, hackConfigOf, hackersInside, hasStatus, rankTableOf, silenceSecondsLeft, silencesOf, startsUnitAbility } from '@threat-command/sim';
import { silenceReason } from '@threat-command/client/ui/silenceModel';
import type { MissionDirector, VictoryCause, WorldCheckpoint } from '@threat-command/sim';
import type { MissionStart } from '@threat-command/packs/sim';
// Campaign: the director's entry points. A relative import until the sim's index exports them (WU A); the same module either way.
import { createMissionDirector, objectiveHolders, placeMission } from '@threat-command/sim';
import { simLevel } from './inProgress';
import { supplyFactsOf } from './supplyFacts';
import { sideTaps, tapFactsOf, type SideTaps } from './tapFacts';
import { heatFactsOf, heatSelectionOf } from './heatFacts';
import { meshMarksOf, meshNodeFactsOf, meshSelectionOf } from './meshFacts';
import { fieldFactsOf, towMarksOf, towVerdict } from './fieldFacts';
import { domeMarksOf, shieldMarksOf } from './shieldFacts';
import type { FieldFacts, TowMark } from '@threat-command/client/ui/fieldOrders';
import { TOW_ACTION } from '@threat-command/client/ui/fieldOrders';
import { inspectFor } from './foreignInspect';
import { missionTargets } from './missionTargets';
import { objectiveFactsOf } from '../ui/objectiveModel';
import { claimFactsOf, claimsInSight } from './claimFacts';
import { TuningHost } from './tuningHost';
import type { DebugFrame, DebugGridMsg, DebugSelection, FromSim, GlaFacts, HostCheckpoint, RestorePlan, RestoreResult, Roster, SavedCommand, SimSaveState, SupplyFacts, TapFacts, PlacementQueryMsg, PowerTargetQuery, SimSetup, SkirmishReady, SkirmishSlotSetup, TemplateInfo, ToSim, UiState } from './protocol';

/** The GLA modules of a template the client draws from (a tunnel, a hole with its respawn delay, a rider-change container, an undead body), or undefined for none. */
function glaFactsOf(components: readonly { type: string; config: unknown }[]): GlaFacts | undefined {
  const out: GlaFacts = {};
  for (const c of components) {
    if (c.type === 'container.tunnel' || c.type === 'fxg.tunnel') out.tunnel = true; // fxg.tunnel: fixture:gla's stand-in of the module
    else if (c.type === 'rebuildHole') out.hole = { respawnDelayMs: Math.round(((c.config as { workerRespawnDelayTicks?: number }).workerRespawnDelayTicks ?? 0) * 1000 / 30) };
    else if (c.type === 'container.riderChange') out.rider = true;
    else if (c.type === 'body.undead') out.undead = true;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The enter-type button actions to the `enterAndCollide` kind (the sim's `ENTER_COLLIDE_ACTIONS`, the other way round). */
const ENTER_KINDS: Readonly<Record<string, import('@threat-command/sim').EnterCollideKind>> = { hijackVehicle: 'hijack', convertToCarBomb: 'carBomb', sabotageBuilding: 'sabotage', latchOnto: 'latch' };

/** `ContainMax` of a template's `container.garrison`, 0 without one. */
/** A 2050 hacker in a Tap: hidden as the Hijacker (`masked`), and a masked object is left out of every other player's snapshot (events.ts names it to nobody else either). */
function insideEnemyTap(o: SimObject): boolean {
  return hasStatus(o.status, 'masked') && o.components.some((c) => c.type === 'tap');
}

function garrisonMaxOf(components: readonly { type: string; config: unknown }[]): number {
  const g = components.find((c) => c.type === 'container.garrison');
  const max = g === undefined ? 0 : (g.config as { containMax?: number }).containMax;
  return typeof max === 'number' ? max : 0;
}

/** A synthetic ruleset with its stand-in engine parts (the sim's `fixture:mini`). */
export interface FixtureKit {
  ruleset(): RulesetInput;
  parts: EnginePartsProvider;
  /** The synthetic map this ruleset's world is played on (start waypoints and approach paths the skirmish AI needs); absent, a flat 160 x 100 cell plain. */
  map?(): MapSource;
  /** The players of the world when it is not a skirmish (default: `fx.A` against `fx.B`); the Milestone 6b fixture names its own factions and starting rank. */
  players?(): PlayerSetup[];
}

export interface HostDeps {
  fixture?: FixtureKit;
  /** Other synthetic rulesets by name (`base` for `fixture:base`); `fixture` above is `mini`. */
  fixtures?: Readonly<Record<string, FixtureKit>>;
  /** Engine parts for a real ruleset; default `realParts` from @threat-command/sim (combat, physics, locomotion, pathfinder): the same assembly the CLI uses. */
  realParts?: EnginePartsProvider;
  /**
   * Accept `debug.*` commands (QA: spawn, kill, upgrades, money). Off unless a trusted build-time value turns it on: the worker passes
   * `import.meta.env.DEV`, true on the dev server and false in a production build (simWorker.ts). Tests and local tools that need the seam
   * pass `true` themselves. It is never read from the page, the URL or a save (AGENTS.md, Dev QA surface).
   */
  debugCommands?: boolean;
  now(): number;
  /**
   * Save/load stage 2: this build's sim version (a hash of the sim's sources, `virtual:gen-sim-version` in the worker). A checkpoint is taken only by the build that made it;
   * any other build replays the save's log instead. Default `unversioned`, which takes no checkpoint it did not make itself.
   */
  simVersion?: string;
  /** Campaign: the mission director's entry points (default: the sim's). A test injects a stand-in director here. */
  mission?: { createDirector(world: World): MissionDirector; place(world: World): void };
}

type Post = (message: FromSim, transfer?: Transferable[]) => void;

type ReplayInit = NonNullable<Extract<ToSim, { t: 'init' }>['replay']>;
type Recording = NonNullable<Extract<ToSim, { t: 'init' }>['recording']>;
type ReplayFinish = Extract<FromSim, { t: 'replay.finished' }>['finish'];
type ReplayStatus = Extract<FromSim, { t: 'replay.status' }>['state'];
type ReplayControl = import('./protocol').ReplayControl;
type ReplayView = import('../replay/port').ReplayView;
interface Feed { feed: SavedCommand[]; next: number }
interface MatchReplay extends Feed {
  setup: SimSetup;
  tape: ReplayInit['tape'];
  checkpoints: Map<number, string>;
  phase: ReplayStatus['phase'];
  viewer: ReplayView;
  speed: ReplayStatus['speed'];
  target: number | null;
  message: string | null;
  verified?: NonNullable<ReplayStatus['verified']>;
}
export const REPLAY_SEEK_MAX_TICKS = 120;
const REPLAY_SEEK_MS = 12;

/** `freeze`: how many of the last ticks run as normal steps, and how long one `pump` may spend fast-forwarding before it yields to the worker's message loop. */
export const FREEZE_WARM_TICKS = 150;
const FREEZE_BUDGET_MS = 20;
/** A load's replay: how long one `pump` may spend before it yields to the worker's message loop, and how often (in ticks) it tells the page how far it got. */
const RESTORE_BUDGET_MS = 40;
const RESTORE_PROGRESS_TICKS = 900;

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

/** A load in progress (`init` with `restore`): the commands to feed (the logged `ai` ones are left to the controllers), the next one, and what the replay saw. */
interface Restoring {
  plan: RestorePlan;
  /** The setup the world was built from (a refused checkpoint leaves the world unusable: a second one is built from it). */
  setup: SimSetup;
  feed: SavedCommand[];
  next: number;
  checkpoints: Map<number, string>;
  started: number;
  lastProgress: number;
  defeated: boolean;
  /** Ways to win: why the local player fell, when the replayed events said (absent: annihilation, or a checkpoint from before causes were kept). */
  defeatCause?: VictoryCause;
  over: { winners: number[]; cause?: VictoryCause } | null;
  /** Save/load stage 2: the save's checkpoints, until the first pump tries them (then null); the tick the world was restored at (0: replayed from the start); why none was used. */
  state: NonNullable<RestorePlan['state']> | null;
  from: number;
  fallback: string | null;
}

/**
 * The two players of a world that is not a skirmish: player 1 is the person at the keyboard, player 2 the opponent. The setup names their factions (`players`); without them the
 * synthetic ruleset's `fx.A` and `fx.B`, or the first two playable factions of a real ruleset.
 */
const playersFor = (fixture: boolean, content: SimContent, named?: readonly string[]): { index: number; faction: string; color: number; relations?: { with: number; relation: 'enemies' }[] }[] => {
  const playable = [...content.factions.values()].filter((f) => f.playable).map((f) => f.id);
  const [a, b] = named !== undefined && named.length >= 2 ? named : fixture ? ['fx.A', 'fx.B'] : playable;
  return [
    { index: 1, faction: a ?? '', color: 2, relations: [{ with: 2, relation: 'enemies' as const }] }, // blue
    { index: 2, faction: b ?? '', color: 1 }, // red
  ];
};

/**
 * WP-4F (the 2050 setup's Team column): players whose slots share a team number above 0 are allies, every other pair enemies. Slots without a team keep
 * `skirmishPlayerSetups`' relations untouched, so a game that sets no team builds the same players (and hashes the same) as before.
 */
export function withTeams(players: readonly PlayerSetup[], slots: readonly Pick<SkirmishSlotSetup, 'team'>[]): PlayerSetup[] {
  const team = (i: number): number => slots[i]?.team ?? 0;
  if (!slots.some((_, i) => team(i) > 0)) return [...players];
  return players.map((ps, i) => ({
    ...ps,
    relations: players.filter((o) => o.index !== ps.index).map((o) => {
      const j = players.indexOf(o);
      return { with: o.index, relation: team(i) > 0 && team(i) === team(j) ? ('allies' as const) : ('enemies' as const) };
    }),
  }));
}

/** A mission file names a faction by its short key (`null-directive`, docs/formats/mission.md) or by its ruleset id (`u2050.FactionNullDirective`); the sim knows only the id. A short key left as it was gave a script player no faction at all (no brownout tiers or upkeep, rank table or intrinsic sciences). */
export function missionFactionId(f: string): string {
  if (f.includes('.')) return f;
  return `u2050.Faction${f.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')}`;
}

/**
 * Campaign: the players of a mission game. The slot players keep what `skirmishPlayerSetups` made; the mission's script players follow in file order, computer players with no money,
 * no difficulty and no controller (only the director orders their units), wearing the colour of `colorOf` (a slot player's) or their own `color` (a palette index). Relations come from the mission's teams: players of one team above 0 are allies,
 * every other pair enemies. The mission's team numbers decide, not the slots' (the two agree for a mission the shell built).
 */
export function missionPlayers(base: readonly PlayerSetup[], mission: MissionStart['mission']): PlayerSetup[] {
  const slotCount = mission.players.filter((p) => p.kind !== 'script').length;
  if (base.length !== slotCount) throw new Error(`mission ${mission.id}: ${slotCount} slot players, but the setup has ${base.length} slots`);
  const all: PlayerSetup[] = [...base];
  for (const p of mission.players) {
    if (p.kind !== 'script') continue;
    let color: number;
    if (p.color !== undefined) color = p.color;
    else if (p.colorOf !== undefined) {
      const wear = all[p.colorOf - 1];
      if (wear === undefined || p.colorOf > slotCount) throw new Error(`mission ${mission.id}: script player colorOf ${p.colorOf} is not a slot player`);
      color = wear.color;
    } else throw new Error(`mission ${mission.id}: script player has neither colorOf nor color`);
    all.push({ index: all.length + 1, faction: missionFactionId(p.faction), color, type: 'computer', money: 0 });
  }
  return all.map((ps, i) => {
    const mine = mission.players[i]?.team ?? 0;
    return { ...ps, relations: all.filter((o) => o.index !== ps.index).map((o) => ({ with: o.index, relation: mine > 0 && mine === (mission.players[o.index - 1]?.team ?? 0) ? ('allies' as const) : ('enemies' as const) })) };
  });
}

/** Campaign: the end-screen numbers of the slot players only (a mission game's script players come after them); `null` slots is a game without a mission, whose numbers are all of them. */
export function slotStatsOf<T extends { player: number }>(all: readonly T[], slots: number | null): T[] {
  return slots === null ? [...all] : all.filter((r) => r.player <= slots);
}

/**
 * P5: the player upgrades a slot's mode or general grants at tick 0 (`SkirmishSlot.upgrades`), looked up in the game's mode table and general table. A slot with neither, or a setup with no tables (Zero Hour),
 * grants nothing, so those games build the same players and hash as before; the general `standard` is the absence of a general upgrade and grants nothing. A mode or general the table does not have is an
 * error: a save or report naming one the game no longer offers must not start as another game. A slot has a mode or a general, never both: a descriptor with both is refused, not half played.
 */
export function modeGrant(sl: Pick<SkirmishSlotSetup, 'mode' | 'general'>, table: Readonly<Record<string, string>> | undefined, generals?: Readonly<Record<string, string>>): { upgrades?: string[] } {
  if (sl.mode !== undefined && sl.general !== undefined) throw new Error(`the slot has the mode "${sl.mode}" and the general "${sl.general}": a slot has one or the other, never both`);
  if (sl.general !== undefined) {
    if (sl.general === 'standard') return {};
    const upgrade = generals?.[sl.general];
    if (upgrade === undefined) throw new Error(`the slot's general "${sl.general}" is not one of the game's generals (${Object.keys(generals ?? {}).join(', ') || 'none'})`);
    return { upgrades: [upgrade] };
  }
  if (sl.mode === undefined) return {};
  const upgrade = table?.[sl.mode];
  if (upgrade === undefined) throw new Error(`the slot's mode "${sl.mode}" is not one of the game's modes (${Object.keys(table ?? {}).join(', ') || 'none'})`);
  return { upgrades: [upgrade] };
}

/** The slots a skirmish setup describes: the new list, or the old one-opponent form turned into one. */
export function slotsOf(sk: NonNullable<SimSetup['skirmish']>): SkirmishSlotSetup[] {
  if (sk.slots !== undefined) return sk.slots;
  return [
    { kind: 'human', difficulty: null, faction: sk.faction, color: 2, start: sk.start },
    ...(sk.opponent.kind === 'inert' ? [{ kind: 'ai' as const, difficulty: null, faction: sk.opponent.faction, color: 1, start: sk.opponent.start }] : []),
  ];
}

// Display metadata lives on the source objects, not the compiled simulation templates. A save replay
// can supply these same rules without a pack id. Other games keep the original aggregate tracker.
function statsFor(world: World, ruleset: RulesetInput): StatsTracker {
  const objects: readonly { id: string; label?: string }[] = ruleset.objects;
  const labels = objects.some((o) => o.id.startsWith('u2050.'))
    ? new Map(objects.map((o) => [o.id, o.label ?? o.id.slice(6)])) : undefined;
  return new StatsTracker((t) => world.content.template(t)?.kinds ?? [], (a, b) => world.relationship(a, b), labels);
}

export class SimHost {
  private world: World | null = null;
  private encoder: SnapshotEncoder | null = null;
  private paused = false;
  private speed = 1;
  /** Look QA: run to `tick` as fast as possible, quietly until `tick - warm`, then pause (`control` `freeze`). */
  private freeze: { tick: number; warm: number; quiet: boolean } | null = null;
  private acc = 0;
  private lastPump: number | null = null;
  private debug: DebugSelection = { paths: false, ranges: false, grid: false };
  private gridSent = false;
  private tickMs = 0;
  /** The ids the control bar shows, and the last `ui` answer posted for them (compared without its tick). */
  private selection: number[] = [];
  private lastUi = '';
  /** 2050 Taps: the person's side's Tap facts, read once per world from the ruleset. */
  private sideTapsOf: { world: World; side: SideTaps | undefined } | null = null;
  private lastGarrisons = '';
  /** The claims last posted (`sendClaims`), as their JSON. */
  private lastClaims = '[]';
  /** Milestone 6: the `ai*` events and the AI's view are for the debug overlay only. */
  private debugAi: number | null = null;
  private stats: StatsTracker | null = null;
  private gameOverSent = false;
  /** Campaign: how many slot players the mission game has (the script players come after them), or null without a mission; the end-screen numbers cover the slot players only. */
  private missionSlots: number | null = null;
  /** Campaign: the mission being played, for the buildings its objectives still need (`missionTargets`). */
  private missionStart: MissionStart | null = null;
  /** A scenario recorded for watching (`SimSetup.scenario`): the ticks still to be posted, in order, and the result to post after the last. */
  private playback: { id: string; frames: ScenarioFrame[]; next: number; result: ScenarioResult } | null = null;
  /** The running world's content hash, for the issue reporter. */
  private contentHash: string | null = null;
  private localDefeatSent = false;
  /** Ways to win: why the local player fell (the `playerDefeated` event's cause), while `localDefeatSent`. */
  private localDefeatCause: VictoryCause | undefined = undefined;
  /** The ids the client was last sent (live objects it sees, ghosts), so an event about a vanished object is told only when the client knew it. */
  private sentIds: Set<number> = new Set();
  private controllerPlayers: PlayerIndex[] = [];
  /** "Start in progress" (`SkirmishSetup.prelude`): the tick the person's side is handed over at, and whether it has been. Null without one. */
  private prelude: { ticks: number; handed: boolean } | null = null;
  /** Save and load: the world hash every `CHECKPOINT_EVERY` ticks (`[tick, hex]`), the commands queued for the next tick and not yet applied, and a load's replay while it runs. */
  private checkpoints: [number, string][] = [];
  private inFlight: SavedCommand[] = [];
  private restoring: Restoring | null = null;
  private recording: (Recording & { setup: ReplayFinish['setup'] }) | null = null;
  private matchReplay: MatchReplay | null = null;
  /** Milestone 7: answers `tuning.describe` / `tuning.preview` (plan 7.4). */
  private readonly tuning = new TuningHost((m) => this.post(m));

  constructor(private readonly deps: HostDeps, private readonly post: Post) {}

  get tick(): number { return this.world?.tick ?? 0; }
  /** A load's replay is running (`init` with `restore`); commands from the page are dropped until it ends. */
  get isRestoring(): boolean { return this.restoring !== null; }
  get isPaused(): boolean { return this.paused; }
  /** The running world (tests and tools). */
  get currentWorld(): World | null { return this.world; }

  handle(msg: ToSim): void {
    try {
      // A replay world responds only to replay controls, even if a dev hook tries to issue an order.
      if (this.matchReplay !== null) {
        switch (msg.t) {
          case 'replay.pause': case 'replay.speed': case 'replay.seek': case 'replay.viewer': case 'replay.exit': this.controlReplay(msg); break;
          case 'save': this.post({ t: 'save', id: msg.id, state: this.saveState() }); break;
          case 'report': this.post({ t: 'report', id: msg.id, world: false, tick: 0, hash: '', wasPaused: true, contentHash: null, commandLog: [] }); break;
        }
        return;
      }
      switch (msg.t) {
        case 'init': this.init(msg.setup, msg.restore, msg.recording, msg.replay); break;
        case 'replay.exit': this.post({ t: 'replay.closed' }); break;
        case 'command': this.command(msg.command); break;
        case 'save': this.post({ t: 'save', id: msg.id, state: this.saveState() }); break;
        case 'select': this.selection = [...msg.ids]; this.sendUi(true); break;
        case 'placement': this.answerPlacement(msg.query); break;
        case 'control':
          if (msg.action === 'pause') this.paused = true;
          else if (msg.action === 'resume') { this.paused = false; this.lastPump = null; }
          else if (msg.action === 'speed') this.speed = Math.min(4, Math.max(0.25, msg.speed ?? 1));
          else if (msg.action === 'freeze') {
            const warm = Math.max(0, Math.floor(msg.warm ?? FREEZE_WARM_TICKS));
            this.freeze = { tick: Math.max(0, Math.floor(msg.tick)), warm, quiet: true };
            this.paused = false;
            this.lastPump = null;
          }
          else if (this.world) this.stepOnce();
          break;
        case 'debug':
          this.debug = msg.channels;
          if (!msg.channels.grid) this.gridSent = false;
          this.sendDebug();
          break;
        case 'runScenario': this.runScenario(msg.id, msg.text, msg.files, msg.maps, msg.rosters, msg.refs); break;
        case 'aiDebug': this.answerAiDebug(msg.player); break;
        case 'qa': this.qa(msg.action, msg.player); break;
        case 'report': this.answerReport(msg.id, msg.pause); break;
        case 'powerTarget': this.answerPowerTarget(msg.query); break;
        case 'tuning.describe': this.tuning.describe(msg); break;
        case 'tuning.preview': this.tuning.preview(msg); break;
      }
    } catch (e) {
      if (this.matchReplay !== null && msg.t !== 'init') this.failReplay(e); else this.fail(e);
    }
  }

  /** A command from the page: queued for the next tick and remembered until it is applied (a save made before then carries it). Dropped while a load replays. */
  private command(command: import('@threat-command/sim').Command): void {
    const world = this.world;
    if (world === null || this.restoring !== null) return;
    world.enqueue(command);
    this.inFlight.push({ tick: world.tick + 1, command, source: 'player' });
    this.tuning.noteCommand(command);
  }

  /** Save and load: what a save needs, read in one step between two ticks (docs/plans/save-load.md section 4). */
  saveState(): SimSaveState {
    const world = this.world;
    const simVersion = this.simVersion;
    if (world === null || this.restoring !== null || this.matchReplay !== null) {
      return { world: false, tick: 0, hash: '', controllersHash: '', contentHash: null, log: [], pending: [], checkpoints: [], paused: this.paused, speed: this.speed, checkpoint: null, checkpointError: this.matchReplay === null ? 'no game' : 'a replay is read-only', simVersion, checkpointMs: 0 };
    }
    // save/load stage 2: the full state as well, so a load restores it instead of replaying (the replay half stays: the oracle, and the fallback)
    const t0 = this.deps.now();
    let checkpoint: string | null = null;
    let checkpointError: string | null = null;
    try {
      const host: HostCheckpoint = { stats: this.stats?.snapshot() ?? null, localDefeatSent: this.localDefeatSent, ...(this.localDefeatCause === undefined ? {} : { localDefeatCause: this.localDefeatCause }) };
      checkpoint = JSON.stringify({ world: world.checkpoint({ withLog: false }), host });
    } catch (e) {
      checkpointError = e instanceof Error ? e.message : String(e);
    }
    const checkpointMs = this.deps.now() - t0;
    return {
      world: true, tick: world.tick, hash: hex8(world.hash()), controllersHash: hex8(world.controllersHash()), contentHash: this.contentHash,
      log: world.commandLog().map((c) => ({ tick: c.tick, command: c.command, source: c.source })),
      pending: this.inFlight.filter((c) => c.tick > world.tick).map((c) => ({ ...c })),
      checkpoints: this.checkpoints.map(([t, h]) => [t, h] as [number, string]),
      paused: this.paused, speed: this.speed,
      checkpoint, checkpointError, simVersion, checkpointMs,
    };
  }

  /** This build's sim version (`HostDeps.simVersion`). */
  get simVersion(): string { return this.deps.simVersion ?? 'unversioned'; }

  /** The issue reporter's question: pause (when asked) and say, in one step, which tick the game stopped on, its state hash and every command applied so far. */
  private answerReport(id: number, pause: boolean): void {
    const world = this.world;
    const wasPaused = this.paused;
    if (pause && world !== null) this.paused = true;
    if (world === null) { this.post({ t: 'report', id, world: false, tick: 0, hash: '', wasPaused, contentHash: null, commandLog: [] }); return; }
    this.post({
      t: 'report', id, world: true, tick: world.tick, hash: (world.hash() >>> 0).toString(16).padStart(8, '0'), wasPaused, contentHash: this.contentHash,
      commandLog: world.commandLog().map((c) => ({ tick: c.tick, command: c.command, source: c.source })),
    });
  }

  private fail(e: unknown): void {
    this.paused = true;
    this.post({ t: 'error', message: e instanceof Error ? e.message : String(e), tick: this.world?.tick ?? 0 });
  }

  /** The synthetic kit a fixture setup names: `mini` (default), `base` (Milestone 5) or `skirmish` (Milestone 6, the skirmish AI's own plans). */
  private kitFor(setup: SimSetup): FixtureKit | undefined {
    if (setup.kind !== 'fixture') return undefined;
    const name = setup.fixture ?? 'mini';
    return this.deps.fixtures?.[name] ?? (name === 'mini' ? this.deps.fixture : undefined);
  }

  /**
   * The compiled content of a setup. Milestone 7: the setup's overlays are applied to the ruleset BEFORE the compile (plan 7.1; an empty or absent stack is today's path,
   * the input itself), and a stack that does not apply is an error (the game does not start on a half-applied preset). The content is this world's own compile (a live
   * `overlay.apply` updates it in place); `ruleset` is the stock input (before the overlays) and `stack` the overlays the content was compiled with: together they are the
   * world's `LiveConfig` (the stacks of later `overlay.apply` commands are full stacks over `ruleset`).
   */
  private contentFor(setup: SimSetup): { content: SimContent; parts: EnginePartsProvider; ruleset: RulesetInput; stack: OverlayV1[] } {
    const stack = setup.overlays ?? [];
    let ruleset: RulesetInput;
    let parts: EnginePartsProvider;
    if (setup.kind === 'fixture') {
      const kit = this.kitFor(setup);
      if (!kit) throw new Error(`the synthetic ruleset ${setup.fixture ?? 'mini'} is not available in this build`);
      ruleset = { ...kit.ruleset(), ...(setup.roster === undefined ? {} : { roster: setup.roster }) };
      parts = kit.parts;
    } else {
      ruleset = rulesetFromFiles(setup.files, setup.roster);
      parts = this.deps.realParts ?? realParts;
    }
    const started = overlayRuleset(ruleset, stack, setup.kind === 'rules' ? setup.rulesPack : undefined);
    if (!started.ok) throw new Error(`the overlays do not apply:\n${formatOverlayIssues(started.errors)}`);
    return { content: compileContent(started.input), parts, ruleset, stack };
  }

  /**
   * The world of a setup at tick 0: content (with the start overlays), map, engine parts, players, controllers, the map's objects and each player's start. A load builds it
   * the same way, then replays the log or (save/load stage 2) restores a checkpoint into it; a checkpoint the world refuses leaves it unusable, and a second one is built.
   */
  private buildWorld(setup: SimSetup, restore?: RestorePlan): { world: World; content: SimContent; ruleset: RulesetInput; stack: OverlayV1[]; map: MapSource; skirmish: SkirmishReady | undefined } {
    this.playback = null;
    this.missionSlots = null;
    this.missionStart = null;
    if (setup.kind === 'rules' && setup.scenario !== undefined) return this.recordScenario(setup.scenario, setup.files);
    const { content, parts, ruleset, stack } = this.contentFor(setup);
    // a load needs the same compiled content as the save (the ruleset, the importer and the start overlays): refused before the first tick, with both hashes
    if (this.matchReplay !== null && this.matchReplay.tape.contentHash !== content.contentHash) {
      throw new Error('This replay was recorded with different game rules or overlays and cannot be played.');
    }
    if (restore !== undefined && restore.fresh !== true && restore.contentHash !== content.contentHash) {
      throw new Error(`This save was made with different game content (content hash ${restore.contentHash}; this build has ${content.contentHash}). The ruleset, the importer or the start overlays changed since.`);
    }
    // a stock map goes through the pack adapter (what the CLI uses); without one, 160 x 100 cells of flat ground from the scenarios' builder
    const map = setup.map ? fromMapPack(setup.map)
      : setup.kind === 'rules' && setup.simMap !== undefined ? defaultMapBuilder({ simMap: setup.simMap })
      : this.kitFor(setup)?.map?.() ?? defaultMapBuilder({ synthetic: { kind: 'flat', cells: [160, 100], height: 0 } });
    const p = parts(map, content);
    const sk = setup.skirmish;
    const slots = sk === undefined ? null : slotsOf(sk);
    // "Start in progress": a controller plays slot 1 up to the handover tick (an autopilot game plays it for good, so it has no handover)
    const prelude = sk?.prelude !== undefined && sk.autopilot === undefined && slots !== null ? sk.prelude : null;
    this.prelude = prelude === null ? null : { ticks: prelude.ticks, handed: false };
    // a quiet opening holds every AI attack until the handover: the no-rush window runs to the handover tick, or to the setup's own end when that is later
    const noRushTicks = Math.max(sk?.noRushTicks ?? 0, prelude?.quiet === true ? prelude.ticks : 0);
    const basePlayers = slots === null ? (setup.kind === 'fixture' ? this.kitFor(setup)?.players?.() : undefined) ?? playersFor(setup.kind === 'fixture', content, setup.kind === 'rules' ? setup.players : undefined) : withTeams(skirmishPlayerSetups(content, slots.map((sl, i) => ({ index: i + 1, faction: sl.faction, color: sl.color, type: sl.kind === 'ai' || (sk?.autopilot !== undefined && sk.autopilotHuman !== true) || (i === 0 && prelude !== null) ? 'computer' as const : 'human' as const, ...modeGrant(sl, sk?.modeUpgrades, sk?.generalUpgrades) })), sk?.startingCash), slots)
      .map((ps, i) => { const d = simLevel((slots[i] as SkirmishSlotSetup).difficulty) ?? (slots[i]?.kind === 'ai' ? null : sk?.autopilot ?? (i === 0 ? prelude?.difficulty ?? null : null)); return d === null ? ps : { ...ps, difficulty: d }; })
      .map((ps) => (ps.index === 1 && sk?.assist?.human !== undefined ? { ...ps, assist: { ...sk.assist.human } } : ps))
      .map((ps) => { const a = sk?.aiAssist?.find((x) => x.player === ps.index); return a === undefined ? ps : { ...ps, assist: { ...a.assist } }; });
    const world = createSim({
      seed: setup.seed, content: p.content ?? content, map,
      players: sk?.mission === undefined ? basePlayers : missionPlayers(basePlayers, sk.mission.mission),
      factories: p.factories, services: p.services, debugCommands: this.deps.debugCommands === true,
      ...(sk?.queueLimit === undefined ? {} : { queueLimit: sk.queueLimit }),
      ...(noRushTicks === 0 ? {} : { noRushTicks }),
      ...(sk?.mission === undefined ? {} : { mission: sk.mission.mission }),
      ...(sk?.superweaponRestriction === undefined || sk.superweaponRestriction === 0 ? {} : { superweaponRestriction: sk.superweaponRestriction }),
      ...(sk?.noSuperweapons === true ? { noSuperweapons: true } : {}),
      // ways to win: the setup's win condition; annihilation is the default and is never passed, so such a game hashes as before
      ...(sk?.victoryMode === undefined || sk.victoryMode === 'annihilation' ? {} : { victoryMode: sk.victoryMode }),
      // Milestone 7: every game accepts `overlay.apply` (a world with no overlay applied hashes exactly as one without `live`)
      live: { ruleset, startStack: stack, prepare: p.prepare ?? ((c: SimContent) => c) },
    });
    p.bind?.(world);
    // Milestone 6: a controller for every AI slot, and for the human slot under `?autopilot=` (decision M6-D7). A world whose engine parts have no controller for
    // the faction leaves the slot idle and says so in the `ready` message.
    this.controllerPlayers = [];
    if (slots !== null) {
      slots.forEach((sl, i) => {
        const difficulty = sl.kind === 'ai' ? simLevel(sl.difficulty) : sk?.autopilot ?? (i === 0 ? prelude?.difficulty ?? null : null);
        if (difficulty === null) return;
        const small = sl.kind === 'ai' && sk?.assist?.smallTeams.includes(i + 1) === true;
        const c: Controller | null = p.controllers?.(i + 1, small && sk?.assist !== undefined ? { difficulty, teamSizePct: sk.assist.teamSizePct } : { difficulty }, world) ?? null;
        if (c !== null) { world.addController(c); this.controllerPlayers.push(i + 1); }
      });
    }
    let skirmish: SkirmishReady | undefined;
    if (sk !== undefined && slots !== null) {
      // plan 6.13: the map's own objects first, then each player's start building and units
      const objects = spawnMapObjects(world, map);
      // a human with `base: "none"` (a commando mission) gets nothing placed; the mission's own units are its force
      const bare = (i: number): boolean => i === 0 && sk.mission?.mission.players[0]?.kind === 'human' && sk.mission.mission.players[0].base === 'none';
      const specs = slots.map((sl, i) => ({ player: i + 1, faction: sl.faction, start: sl.start, ...(bare(i) ? { bare: true as const } : {}) }));
      const started = startSkirmish(world, specs);
      if (sk.mission !== undefined) {
        // campaign: the mission's own units, then its director (a load rebuilds both here, then restores into them)
        (this.deps.mission?.place ?? placeMission)(world);
        const director = (this.deps.mission?.createDirector ?? createMissionDirector)(world);
        if (world.setDirector === undefined) throw new Error('This build of the simulation cannot play missions.');
        world.setDirector(director);
        this.missionSlots = slots.length;
        this.missionStart = sk.mission;
      } else this.missionSlots = null;
      const own = world.get(started[0]?.building ?? -1);
      // a bare player has no building: the camera starts on the area of slot 1's first placed group
      const spec1 = sk.mission?.mission;
      const groupArea = own === undefined && spec1 !== undefined ? spec1.areas.find((a) => a.id === spec1.units.find((g) => g.owner === 1)?.at) : undefined;
      skirmish = {
        focus: { x: own?.pos.x ?? groupArea?.x ?? 0, y: own?.pos.y ?? groupArea?.y ?? 0 },
        ...(world.noRushTicks === null ? {} : { noRushTicks: world.noRushTicks }),
        ...(world.superweaponRestriction === null || world.superweaponRestriction === 0 ? {} : { superweaponRestriction: world.superweaponRestriction }),
        players: started.map((st, i) => {
          const sl = slots[i] as SkirmishSlotSetup;
          return { player: st.player, building: st.building, units: st.units, kind: sl.kind, difficulty: sl.difficulty, faction: sl.faction, color: sl.color, start: sl.start, controller: this.controllerPlayers.includes(st.player) };
        }),
        mapObjects: { created: objects.created.length, byKind: { ...objects.byKind }, skipped: { ...objects.skipped } },
      };
    }
    for (const s of setup.spawns) {
      const o = world.create(s.template, s.owner, { x: s.x, y: s.y, z: world.services.terrain.heightAt(s.x, s.y) }, (s.yawDeg * Math.PI) / 180);
      // the GLA fixture's stand-in modules (the disguise's timer, the tunnel) start on `buildComplete`, as the scenario runner and the fixture's own world do
      if (setup.kind === 'fixture' && setup.fixture === 'gla') world.buildComplete(o);
      // a load replays these from the log, so they are not issued twice
      if (s.guard && restore === undefined && this.matchReplay === null) world.enqueue({ type: 'guardPosition', player: s.owner, objects: [o.id], at: { x: s.x, y: s.y } });
    }
    return { world, content, ruleset, stack, map, skirmish };
  }

  private init(setup: SimSetup, restore?: RestorePlan, recording?: Recording, replay?: ReplayInit): void {
    this.restoring = null;
    this.recording = null;
    if (replay !== undefined) {
      this.world = null;
      this.freeze = null;
      if (replay.tape.simVersion !== this.simVersion) throw new Error('This replay was recorded with a different version of the simulation and cannot be played.');
      if (replay.tape.mapHash !== replay.mapHash) throw new Error('The map of this replay has changed and cannot be played.');
      if (setup.skirmish === undefined || (setup.kind === 'rules' && setup.scenario !== undefined)) throw new Error('A replay must start from a skirmish.');
      if (!this.deps.debugCommands && replay.tape.log.some((c) => c.source === 'player' && c.command.type.startsWith('debug.'))) {
        throw new Error('This replay used developer orders that this build does not support.');
      }
      restore = undefined;
      this.matchReplay = { setup, tape: replay.tape, feed: replay.tape.log.filter((c) => c.source !== 'ai'), next: 0,
        checkpoints: new Map(replay.tape.checkpoints), phase: 'ready', target: null, viewer: LOCAL_PLAYER, speed: 1, message: null };
    }
    const { world, content, ruleset, stack, map, skirmish } = this.buildWorld(setup, restore);
    if (recording !== undefined && replay === undefined && skirmish !== undefined && setup.skirmish !== undefined && this.playback === null) {
      const rulesPack = setup.kind === 'rules' ? setup.rulesPack : undefined;
      this.recording = { ...recording, setup: { seed: setup.seed, skirmish: setup.skirmish,
        ...(setup.roster === undefined ? {} : { roster: setup.roster }), ...(setup.overlays === undefined ? {} : { overlays: setup.overlays }),
        ...(rulesPack === undefined ? {} : { rulesPack }) } };
    }
    this.world = world;
    this.contentHash = content.contentHash;
    // M7 WP-B: the tuning host plans stacks over the same stock docs the world's live content uses (made on the first tuning question)
    let stockDocs: RulesDocs | null = null;
    this.tuning.bind({ get base() { return (stockDocs ??= rulesetInputToDocs(ruleset)); }, startStack: stack, world: () => this.world });
    this.encoder = createSnapshotEncoder();
    this.paused = replay !== undefined;
    if (replay !== undefined) this.speed = 1;
    this.acc = 0;
    this.lastPump = null;
    this.gridSent = false;
    this.selection = [];
    this.lastUi = '';
    this.lastGarrisons = '';
    this.lastClaims = '';
    this.gameOverSent = false;
    this.localDefeatSent = false;
    this.localDefeatCause = undefined;
    this.debugAi = null;
    this.checkpoints = [];
    this.inFlight = [];
    if (restore !== undefined) {
      this.restoring = {
        plan: restore, setup, feed: restore.log.filter((c) => c.source !== 'ai'), next: 0, checkpoints: new Map(restore.checkpoints), started: this.deps.now(), lastProgress: 0, defeated: false, over: null,
        state: restore.state?.checkpoints.length ? restore.state : null, from: 0, fallback: null,
      };
    }
    this.stats = statsFor(world, ruleset);
    const objects: readonly { id: string; faction?: string }[] = ruleset.objects;
    const markings = new Map<string, string>();
    if (this.stats.tracksUnits) for (const o of objects) if (o.faction && o.id.startsWith('u2050.')) markings.set(o.id, o.faction);
    const catalog: TemplateInfo[] = content.templates.map((t) => ({
      ...(markings.has(t.id) ? { veteranFaction: markings.get(t.id)! } : {}),
      id: t.id, kinds: [...t.kinds], layer: t.layer,
      geometry: { shape: t.geometry.shape, majorRadius: t.geometry.majorRadius, minorRadius: t.geometry.minorRadius, height: t.geometry.height },
      garrisonMax: garrisonMaxOf(t.components), ...(t.components.some((c) => c.type === 'container.hackers') ? { hackerBay: true as const } : {}), armed: (t.weaponSets ?? []).some((w) => w.weapons.length > 0) || t.components.some((c) => c.type === 'weapons'), stealth: t.components.some((c) => c.type === 'stealth'),
      ...((t.weaponSets ?? []).some((w) => w.conditions.includes('carBomb')) ? { carBombable: true as const } : {}),
      ...(t.components.some((c) => c.type === 'scrapGather') ? { scrapGather: true as const } : {}),
      ...(glaFactsOf(t.components) === undefined ? {} : { gla: glaFactsOf(t.components) as GlaFacts }),
      ...(supplyFactsOf(t.components) === undefined ? {} : { supply: supplyFactsOf(t.components) as SupplyFacts }),
      ...(objectiveFactsOf(t.components) === undefined ? {} : { objective: objectiveFactsOf(t.components) }),
      ...this.signatureFacts(t.components, content.gameData.weaponBonuses),
    }));
    this.post({
      t: 'ready', catalog, contentHash: content.contentHash, unported: [],
      map: { width: (map.extent.hi.x - map.extent.lo.x), height: (map.extent.hi.y - map.extent.lo.y) },
      ...(skirmish ? { skirmish } : {}),
      // the control bar draws a power meter only for a side that has an energy object (GLA has none)
      usesPower: sideEnergyObjects(world.content, world.players[LOCAL_PLAYER]?.faction ?? ''),
      relations: world.players.map((_, a) => world.players.map((__, b) => world.relationship(a, b))),
    });
    this.sentIds = this.visibleIds(world);
    if (replay !== undefined) this.replayFrame();
    else if (this.playback === null) this.sendSnapshot(null, []); // a recorded scenario's ticks come from the pump
  }

  private visibleIds(world: World, viewer: ReplayView = LOCAL_PLAYER): Set<number> {
    const ids = new Set<number>();
    // a hacker inside an enemy's structure (a 2050 Tap, `masked`) is not in the person's snapshot, so the person never knew it (packages/sim/src/ui/events.ts)
    for (const o of world.objects()) if (viewer === null || o.owner === viewer || (world.vision.sightOf(viewer, o) === 'visible' && !insideEnemyTap(o))) ids.add(o.id);
    if (viewer !== null) for (const g of world.vision.ghosts(viewer)) ids.add(g.id);
    return ids;
  }

  /** Advance by wall-clock time (called by the worker's timer). */
  pump(nowMs: number): void {
    if (!this.world) return;
    if (this.matchReplay !== null && this.matchReplay.target !== null) { this.seekSlice(this.matchReplay); return; }
    if (this.restoring !== null) { this.replay(); return; }
    if (this.freeze !== null) { this.fastForward(); return; }
    const dt = this.lastPump === null ? 0 : nowMs - this.lastPump;
    this.lastPump = nowMs;
    const plan = planSteps(this.acc, dt, this.speed, this.paused);
    this.acc = plan.accMs;
    for (let i = 0; i < plan.steps && !this.paused; i++) {
      if (this.matchReplay !== null) this.stepReplay(this.matchReplay, false);
      else this.stepOnce();
    }
  }

  /**
   * `freeze` (Look QA): steps as many ticks as fit in a time budget per call, quietly while more than `warm` ticks remain, then normally, and pauses at the target. The first call after
   * the quiet phase sends one silent snapshot so the client's two latest snapshots are the state at the start of the warm stretch.
   */
  private fastForward(): void {
    const world = this.world as World;
    const f = this.freeze as NonNullable<SimHost['freeze']>;
    const t0 = this.deps.now();
    while (world.tick < f.tick && !this.paused) {
      if (f.quiet && world.tick >= f.tick - f.warm) {
        f.quiet = false;
        this.sendSnapshot(null, []);
        this.sentIds = this.visibleIds(world);
      }
      this.stepOnce(f.quiet);
      if (this.deps.now() - t0 >= FREEZE_BUDGET_MS) return;
    }
    this.freeze = null;
    this.paused = true;
    this.lastPump = null;
    // the target was reached while still quiet (no warm stretch): the client still needs the state at the freeze tick
    if (f.quiet) { this.sendSnapshot(null, []); this.sentIds = this.visibleIds(world); this.sendUi(true); }
  }

  /** One tick. `quiet` (freeze fast-forward only) skips the snapshot, the UI answers and the debug channels; the end-screen numbers and the game-over message still run. */
  stepOnce(quiet = false): void {
    const world = this.world;
    if (!world || this.matchReplay !== null) return;
    if (this.playback !== null) { this.playStep(this.playback); return; }
    const t0 = this.deps.now();
    try {
      const r = world.step({ hash: (!quiet && (world.tick + 1) % 30 === 0) || (world.tick + 1) % CHECKPOINT_EVERY === 0 });
      this.tickMs = this.deps.now() - t0;
      // the handover changes the world's hash (the player's type), and a checkpoint tick records the hash of the world as it is left
      const handed = this.maybeHandOver(world);
      this.afterStep(world, handed && r.hash !== null ? world.hash() : r.hash);
      // the whole stream feeds the end-screen numbers; the client is told only what the local player may know (plan 9: fairness)
      this.stats?.ingest(r.events);
      const terminal = r.events.find((e) => e.type === 'gameOver');
      if (terminal?.type === 'gameOver') this.captureFinish(world, terminal.winners, terminal.cause);
      if (quiet) {
        const lostQuiet = r.events.find((e) => e.type === 'playerDefeated' && e.player === LOCAL_PLAYER);
        const overQuiet = r.events.find((e) => e.type === 'gameOver');
        if (lostQuiet !== undefined || overQuiet !== undefined) { this.freeze = null; this.paused = true; this.sendSnapshot(null, []); }
        return;
      }
      const told = eventsForViewer(world, LOCAL_PLAYER, r.events, { includeAi: this.debugAi !== null, known: this.sentIds });
      this.sendSnapshot(r.hash, told);
      this.sentIds = this.visibleIds(world);
      const over = r.events.find((e) => e.type === 'gameOver');
      const lost = r.events.find((e) => e.type === 'playerDefeated' && e.player === LOCAL_PLAYER);
      // ways to win: the game's cause when it is over, the local player's own cause while it goes on without them
      const overCause = over?.type === 'gameOver' ? over.cause : undefined;
      const lostCause = lost?.type === 'playerDefeated' ? lost.cause : undefined;
      if (lost !== undefined) this.localDefeatCause = lostCause;
      if (!this.gameOverSent && (over !== undefined || lost !== undefined)) {
        this.gameOverSent = true;
        const cause = over !== undefined ? overCause : lostCause;
        this.post({ t: 'gameOver', tick: world.tick, winners: over !== undefined && over.type === 'gameOver' ? [...over.winners] : [], over: over !== undefined, stats: this.statsResult(), ...(cause === undefined ? {} : { cause }) });
      } else if (over !== undefined && over.type === 'gameOver' && this.localDefeatSent) {
        // the game ended after the local player's defeat was reported: tell the screen who won
        this.post({ t: 'gameOver', tick: world.tick, winners: [...over.winners], over: true, stats: this.statsResult(), ...(overCause === undefined ? {} : { cause: overCause }) });
      }
      if (lost !== undefined && over === undefined) this.localDefeatSent = true;
      this.sendUi(false);
      this.sendGarrisons(world);
      this.sendClaims(world);
      this.sendDebug();
    } catch (e) {
      this.fail(e);
    }
  }

  /**
   * "Start in progress": once the step of the handover tick is done the controller that played the person's side is taken away and the player made a human one. Done in the same place
   * (after the step, before anything reads the world) by the live loop, a load's replay and a restore of a checkpoint made after the tick, so the three describe one world. Returns whether
   * it happened now.
   */
  private maybeHandOver(world: World): boolean {
    const p = this.prelude;
    if (p === null || p.handed || world.tick < p.ticks) return false;
    this.handOver(world);
    return true;
  }

  private handOver(world: World): void {
    const p = this.prelude;
    if (p === null || p.handed) return;
    p.handed = true;
    world.removeController(LOCAL_PLAYER);
    const me = world.players[LOCAL_PLAYER];
    if (me !== undefined) { me.type = 'human'; me.difficulty = null; }
    this.controllerPlayers = this.controllerPlayers.filter((c) => c !== LOCAL_PLAYER);
  }

  /** After every tick: the commands now applied leave `inFlight`, and a checkpoint tick records its hash. */
  private afterStep(world: World, hash: number | null): void {
    if (this.inFlight.length > 0) this.inFlight = this.inFlight.filter((c) => c.tick > world.tick);
    if (hash !== null && world.tick % CHECKPOINT_EVERY === 0) this.checkpoints.push([world.tick, hex8(hash)]);
  }

  /**
   * A load's replay (docs/plans/save-load.md section 4): as many ticks as fit in a time budget per call. Before each tick the commands logged for it are queued with their
   * source; the controllers issue their own. Every checkpoint tick is checked against the save's; the save tick's world and controller hashes end it. Quiet: no snapshots, no UI
   * answers; the end-screen numbers still count. On success the world is paused at the save tick and the page gets its snapshot.
   */
  private replay(): void {
    const r0 = this.restoring as Restoring;
    if (r0.state !== null) this.restoreCheckpoint(r0);
    if (this.restoring === null) return; // the checkpoint ended the load
    const world = this.world as World;
    const r = this.restoring;
    const { plan } = r;
    const t0 = this.deps.now();
    while (world.tick < plan.tick) {
      const next = world.tick + 1;
      let step;
      try { step = this.feedStep(world, r, next % CHECKPOINT_EVERY === 0); } catch (e) { this.restoring = null; this.fail(e); return; }
      const stepHash = step.hash;
      this.stats?.ingest(step.events);
      for (const e of step.events) {
        if (e.type === 'playerDefeated' && e.player === LOCAL_PLAYER) { r.defeated = true; if (e.cause === undefined) delete r.defeatCause; else r.defeatCause = e.cause; }
        if (e.type === 'gameOver') r.over = { winners: [...e.winners], ...(e.cause === undefined ? {} : { cause: e.cause }) };
      }
      // a start in progress is only worth handing over while the person's side stands and the game is undecided
      if (plan.fresh === true && (r.defeated || r.over !== null)) {
        this.endRestore({ ok: false, code: 'wiped', tick: next, expected: '', got: '', message: r.defeated ? `The person's side was defeated at ${Math.floor(next / 1800)}:${String(Math.floor((next % 1800) / 30)).padStart(2, '0')} of the opening.` : `The game was decided at ${Math.floor(next / 1800)}:${String(Math.floor((next % 1800) / 30)).padStart(2, '0')} of the opening.` });
        return;
      }
      if (stepHash !== null && next % CHECKPOINT_EVERY === 0) {
        const got = hex8(stepHash);
        const expected = r.checkpoints.get(next);
        if (expected !== undefined && expected !== got) { this.endRestore({ ok: false, code: 'diverged', tick: next, expected, got, message: `This build plays the saved game differently: the world diverged by tick ${next} (hash ${got}, the save has ${expected}).` }); return; }
        this.checkpoints.push([next, got]);
      }
      if (next - r.lastProgress >= RESTORE_PROGRESS_TICKS) { r.lastProgress = next; this.post({ t: 'restoreProgress', tick: next, of: plan.tick }); }
      if (this.deps.now() - t0 >= RESTORE_BUDGET_MS) return;
    }
    if (plan.fresh === true && plan.needArmy === true && !world.objects().some((o) => o.owner === LOCAL_PLAYER && !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack'))) {
      this.endRestore({ ok: false, code: 'unarmed', tick: world.tick, expected: '', got: '', message: `The person's side has no armed units at the handover.` });
      return;
    }
    const hash = hex8(world.hash());
    const controllersHash = hex8(world.controllersHash());
    if (plan.fresh !== true && hash !== plan.hash) { this.endRestore({ ok: false, code: 'final', tick: world.tick, expected: plan.hash, got: hash, message: `The loaded game is not the saved one: at tick ${world.tick} the world hash is ${hash}, the save has ${plan.hash}.` }); return; }
    if (plan.fresh !== true && controllersHash !== plan.controllersHash) { this.endRestore({ ok: false, code: 'final', tick: world.tick, expected: plan.controllersHash, got: controllersHash, message: `The loaded game is not the saved one: at tick ${world.tick} the AI controllers hash ${controllersHash}, the save has ${plan.controllersHash}.` }); return; }
    // the commands that were on their way at the save apply on the next tick, as they would have
    for (const c of plan.pending) { world.enqueue(c.command, c.source); this.inFlight.push({ ...c, tick: world.tick + 1 }); }
    this.endRestore({ ok: true, tick: world.tick, hash, controllersHash, ms: Math.round(this.deps.now() - r.started), via: r.from > 0 ? 'checkpoint' : 'replay', from: r.from, ...(r.fallback === null ? {} : { fallback: r.fallback }) });
  }

  /**
   * Save/load stage 2 (docs/plans/save-load.md section 10): the first pump of a load with checkpoints restores the latest one this build can take into the fresh world, and the
   * replay goes on from its tick (normally the save tick, so nothing is left to replay). A checkpoint is refused when another build made it (its sim version), when its format
   * is not this build's, or when the restored world's hashes are not the checkpoint's; then the next older one is tried, and when none is left a fresh world is built and the
   * whole log replayed, as a gen.save/1 load does. The reason goes into the result (`fallback`).
   */
  private restoreCheckpoint(r: Restoring): void {
    const state = r.state as NonNullable<Restoring['state']>;
    r.state = null;
    const { plan } = r;
    const reasons: string[] = [];
    if (state.simVersion !== this.simVersion) {
      r.fallback = `the save's checkpoint was made by another build (sim ${state.simVersion}; this build is ${this.simVersion})`;
      return;
    }
    if (state.format !== CHECKPOINT_FORMAT) {
      r.fallback = `the save's checkpoint is format ${state.format}; this build reads ${CHECKPOINT_FORMAT}`;
      return;
    }
    const candidates = state.checkpoints.filter((c) => c.tick <= plan.tick && c.tick > 0).sort((a, b) => b.tick - a.tick);
    for (const [i, cp] of candidates.entries()) {
      this.post({ t: 'restoreProgress', tick: 0, of: plan.tick, phase: 'checkpoint' });
      const world = i === 0 ? (this.world as World) : this.rebuild(r);
      try {
        const doc = JSON.parse(cp.json) as { world: WorldCheckpoint; host: HostCheckpoint };
        if (this.stats?.tracksUnits && !Array.isArray(doc.host.stats?.credits)) throw new CheckpointRefused('missing unit kill records', 'shape');
        if (doc.world.tick !== cp.tick) throw new CheckpointRefused(`the checkpoint says tick ${doc.world.tick}, the save ${cp.tick}`, 'shape');
        // a checkpoint before the save tick is checked against the save's own hash list on the way, as the replay checks it
        const recorded = r.checkpoints.get(cp.tick);
        if (recorded !== undefined && recorded !== doc.world.hash) throw new CheckpointRefused(`the checkpoint hashes ${doc.world.hash}, the save's log ${recorded} at tick ${cp.tick}`, 'hash');
        if (cp.tick === plan.tick && (doc.world.hash !== plan.hash || doc.world.controllersHash !== plan.controllersHash)) throw new CheckpointRefused('the checkpoint is not the save tick\'s state (its hashes differ from the save\'s)', 'hash');
        // the commands queued at the checkpoint come again from the log (or, at the save tick, the save's pending list): the restored queue keeps none of them
        // a checkpoint made after the handover holds a world with no controller for the person's side and a human player: this fresh world is made so first
        if (this.prelude !== null && cp.tick >= this.prelude.ticks) this.handOver(world);
        world.restore(doc.world, { log: plan.log.filter((c) => c.tick <= cp.tick).map((c) => ({ tick: c.tick, command: c.command, source: c.source })), dropQueuedCommands: true });
        // the host's own state at that tick: the hash list so far, the end-screen numbers, and the feed position after the checkpoint
        this.checkpoints = plan.checkpoints.filter(([t]) => t <= cp.tick).map(([t, h]) => [t, h] as [number, string]);
        if (doc.host.stats !== null) this.stats?.restore(doc.host.stats);
        this.localDefeatSent = doc.host.localDefeatSent;
        r.defeated = doc.host.localDefeatSent;
        this.localDefeatCause = doc.host.localDefeatCause;
        if (doc.host.localDefeatCause === undefined) delete r.defeatCause; else r.defeatCause = doc.host.localDefeatCause;
        r.next = r.feed.findIndex((c) => c.tick > cp.tick);
        if (r.next < 0) r.next = r.feed.length;
        r.lastProgress = cp.tick;
        r.from = cp.tick;
        r.fallback = null;
        return;
      } catch (e) {
        reasons.push(`tick ${cp.tick}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // nothing taken: a fresh world (the last attempt may have left it half restored) and the whole replay
    if (candidates.length > 0) this.rebuild(r);
    r.fallback = reasons.length > 0 ? `the save's checkpoint was refused (${reasons.join('; ')})` : 'the save has no checkpoint at or before its tick';
  }

  /** A fresh world of the load's setup, in place of one a refused checkpoint left unusable (the page already has the first world's `ready`; this one is identical). */
  private rebuild(r: Restoring): World {
    const { world, ruleset } = this.buildWorld(r.setup, r.plan);
    this.world = world;
    this.stats = statsFor(world, ruleset);
    this.checkpoints = [];
    this.localDefeatSent = false;
    this.localDefeatCause = undefined;
    r.next = 0;
    r.lastProgress = 0;
    r.from = 0;
    return world;
  }

  private endRestore(result: RestoreResult): void {
    const world = this.world as World;
    const r = this.restoring as Restoring;
    this.restoring = null;
    this.paused = true;
    this.lastPump = null;
    this.acc = 0;
    if (!result.ok) { this.post({ t: 'restored', result }); return; }
    this.sentIds = this.visibleIds(world);
    this.sendSnapshot(null, []);
    this.sendUi(true);
    this.post({ t: 'restored', result });
    // the end screen of a game that was already decided at the save (or the local player out of it) comes back as it was
    if (r.over !== null || r.defeated) {
      this.gameOverSent = true;
      if (r.over === null) this.localDefeatSent = true;
      if (r.defeated) this.localDefeatCause = r.defeatCause;
      const cause = r.over !== null ? r.over.cause : r.defeatCause;
      this.post({ t: 'gameOver', tick: world.tick, winners: r.over?.winners ?? [], over: r.over !== null, stats: this.statsResult(), ...(cause === undefined ? {} : { cause }) });
    }
  }

  /** The end-screen numbers: every player that appeared, but only the slot players in a mission game (its script players are not a side of the match). */
  private statsResult(): { player: number; stats: PlayerStats }[] {
    return slotStatsOf(this.stats?.result() ?? [], this.missionSlots);
  }

  private captureFinish(world: World, winners: readonly number[], cause?: VictoryCause): void {
    const capture = this.recording;
    if (capture === null || this.matchReplay !== null || this.contentHash === null) return;
    this.recording = null;
    this.post({ t: 'replay.finished', finish: {
      matchId: capture.id, setup: capture.setup, winners: [...winners], stats: this.statsResult(), ...(cause === undefined ? {} : { cause }),
      tape: { tick: world.tick, hash: hex8(world.hash()), controllersHash: hex8(world.controllersHash()), contentHash: this.contentHash,
        simVersion: this.simVersion, mapHash: capture.mapHash,
        log: world.commandLog().map(({ tick, command, source }) => ({ tick, command, source })), checkpoints: [...this.checkpoints] },
    } });
  }

  /** Both ordinary save restore and replay use the same input ordering and prelude handover. */
  private feedStep(world: World, feed: Feed, hash: boolean): ReturnType<World['step']> {
    while (feed.next < feed.feed.length) {
      const c = feed.feed[feed.next] as SavedCommand;
      if (c.tick > world.tick + 1) break;
      world.enqueue(c.command, c.source);
      feed.next++;
    }
    const step = world.step({ hash });
    const handed = this.maybeHandOver(world);
    return handed && step.hash !== null ? { ...step, hash: world.hash() } : step;
  }

  private controlReplay(msg: ReplayControl): void {
    if (msg.t === 'replay.exit') {
      this.world = null;
      this.matchReplay = null;
      this.encoder = null;
      this.paused = true;
      this.speed = 1;
      this.post({ t: 'replay.closed' });
      return;
    }
    const r = this.matchReplay;
    const world = this.world;
    if (r === null || world === null || r.phase === 'error') return;
    switch (msg.t) {
      case 'replay.pause':
        if (r.target !== null || r.phase === 'ended') return;
        this.paused = msg.paused;
        this.lastPump = null;
        this.acc = 0;
        this.replayStatus(r);
        break;
      case 'replay.speed':
        if (msg.speed !== 0.5 && msg.speed !== 1 && msg.speed !== 2 && msg.speed !== 4) return;
        r.speed = this.speed = msg.speed;
        this.replayStatus(r);
        break;
      case 'replay.viewer':
        if (msg.viewer !== null && (msg.viewer < 1 || !world.players.some((p) => p.index === msg.viewer))) return;
        if (msg.viewer === r.viewer) return;
        r.viewer = msg.viewer;
        if (r.target === null) this.replayFrame(); else this.replayStatus(r);
        break;
      case 'replay.seek': {
        if (!Number.isFinite(msg.tick)) return;
        const target = Math.max(0, Math.min(r.tape.tick, Math.round(msg.tick)));
        if (target === world.tick && r.target === null) return;
        this.paused = true;
        this.acc = 0;
        this.lastPump = null;
        if (target < world.tick) {
          this.world = this.buildWorld(r.setup).world;
          r.next = 0;
          delete r.verified;
        }
        r.target = target;
        r.phase = 'seeking';
        this.replayStatus(r);
        break;
      }
    }
  }

  private seekSlice(r: MatchReplay): void {
    const start = this.deps.now();
    const target = r.target as number;
    for (let i = 0; i < REPLAY_SEEK_MAX_TICKS && this.tick < target; i++) {
      if (!this.stepReplay(r, true)) return;
      if (this.deps.now() - start >= REPLAY_SEEK_MS) break;
    }
    if (this.tick === target) {
      r.target = null;
      r.phase = target === r.tape.tick ? 'ended' : 'ready';
      this.replayFrame();
    } else this.replayStatus(r);
  }

  private stepReplay(r: MatchReplay, quiet: boolean): boolean {
    const world = this.world as World;
    try {
      const expected = r.checkpoints.get(world.tick + 1);
      const step = this.feedStep(world, r, expected !== undefined);
      if (expected !== undefined && step.hash !== null && hex8(step.hash) !== expected) throw new Error(`Replay verification failed at tick ${world.tick}: world checkpoint differs.`);
      const terminal = step.events.some((event) => event.type === 'gameOver');
      if (terminal !== (world.tick === r.tape.tick)) throw new Error(`Replay verification failed at tick ${world.tick}: the match ended at a different tick.`);
      if (terminal) {
        const hash = hex8(world.hash());
        const controllersHash = hex8(world.controllersHash());
        if (hash !== r.tape.hash) throw new Error(`Replay verification failed at tick ${world.tick}: final world hash differs.`);
        if (controllersHash !== r.tape.controllersHash) throw new Error(`Replay verification failed at tick ${world.tick}: final AI controller hash differs.`);
        r.verified = { hash, controllersHash };
        r.phase = 'ended';
        this.paused = true;
      }
      if (!quiet) {
        // Playback has its own terminal UI and never invokes the live match's outcome cues.
        const visual = step.events.filter((e) => e.type !== 'gameOver' && e.type !== 'playerDefeated');
        const events = r.viewer === null ? visual.filter((e) => !e.type.startsWith('ai')) : eventsForViewer(world, r.viewer, visual, { known: this.sentIds });
        this.sendSnapshot(step.hash, events, r.viewer);
        this.sentIds = this.visibleIds(world, r.viewer);
        this.sendGarrisons(world, r.viewer);
        this.replayStatus(r);
      }
      return true;
    } catch (e) { this.failReplay(e); return false; }
  }

  private failReplay(error: unknown): void {
    const r = this.matchReplay;
    if (r === null) return;
    r.phase = 'error';
    r.target = null;
    this.paused = true;
    r.message = error instanceof Error ? error.message : String(error);
    this.replayStatus(r);
  }

  private replayStatus(r: MatchReplay): void {
    this.post({ t: 'replay.status', state: { phase: r.phase, tick: this.tick, paused: this.paused, speed: r.speed, viewer: r.viewer, message: r.message,
      ...(r.verified === undefined ? {} : { verified: r.verified }) } });
  }

  private replayFrame(): void {
    const r = this.matchReplay as MatchReplay;
    const world = this.world as World;
    this.encoder = createSnapshotEncoder();
    this.sentIds = this.visibleIds(world, r.viewer);
    this.lastGarrisons = '';
    this.post({ t: 'replay.reset' });
    this.sendSnapshot(null, [], r.viewer);
    this.sendGarrisons(world, r.viewer);
    this.replayStatus(r);
  }

  private sendSnapshot(hash: number | null, events: import('@threat-command/sim').SimEvent[], viewer: ReplayView = LOCAL_PLAYER): void {
    const world = this.world as World;
    const buffer = (this.encoder as SnapshotEncoder).encode(world, viewer ?? undefined);
    const shields = shieldMarksOf(world, viewer ?? undefined);
    const domes = domeMarksOf(world, viewer ?? undefined);
    const mesh = meshMarksOf(world, viewer ?? undefined);
    this.post({
      t: 'tick', tick: world.tick, buffer, events, hash: hash === null ? null : (hash >>> 0).toString(16).padStart(8, '0'),
      stats: { tickMs: this.tickMs, objects: world.objects().length, tick: world.tick, paused: this.paused, speed: this.speed },
      ...(shields === undefined ? {} : { shields }),
      ...(domes === undefined ? {} : { domes }),
      ...(mesh === undefined ? {} : { mesh }),
    }, [buffer]);
  }

  // ── UI queries (plan 5.7): pure functions of the world, answered for the current selection ───────────────────────────────

  private uiState(): UiState {
    const world = this.world as World;
    const ids = this.selection.filter((id) => world.get(id) !== undefined);
    const economy = world.services.economy;
    const seconds = (frames: number): number => Math.round((frames / TICKS_PER_SECOND) * 10) / 10;
    const buttons: ButtonInfo[] = commandButtons(world, LOCAL_PLAYER, ids).map((v) => this.infoOf(world, v, economy, seconds));
    return {
      tick: world.tick, selection: ids, buttons, queues: queues(world, LOCAL_PLAYER, ids),
      inspect: ids.flatMap((id) => {
        const v = inspect(world, id);
        if (!v) return [];
        const owner = world.get(id)?.owner ?? LOCAL_PLAYER;
        const kills = ids.length === 1 && owner === LOCAL_PLAYER ? this.stats?.unitKills(owner, id) : undefined;
        return [kills === undefined ? inspectFor(v, owner, LOCAL_PLAYER) : { ...v, kills }];
      }),
      panel: this.panelState(world, economy, seconds),
      ...this.tapFacts(world),
      ...this.fieldFacts(world, ids),
      ...this.signatureSelection(world, ids),
      ...this.claimSelection(world, ids),
      ...this.dominationFact(world),
      ...this.objectiveTally(world),
      ...this.missionFact(world),
    };
  }

  /** Campaign: the mission's objectives, started timers and end, present only in a mission game, so a game without one sends the same `ui` as before. */
  private missionFact(world: World): Pick<UiState, 'mission' | 'missionTargets'> {
    const m = world.mission?.() ?? null;
    const targets = m === null || this.missionStart === null ? [] : missionTargets(this.missionStart.mission, world);
    return m === null ? {} : { ...(targets.length === 0 ? {} : { missionTargets: targets }), mission: { id: m.id, objectives: m.objectives.map((o) => ({ id: o.id, state: o.state, ...(o.tally === undefined ? {} : { tally: { done: o.tally.done, need: o.tally.need } }) })), ended: m.ended, ...(m.timers === undefined ? {} : { timers: m.timers.map((t) => ({ id: t.id, end: t.end })) }) } };
  }

  /** Ways to win, Domination: how far along the person's side is, said from the start and not only once a side holds everything. */
  private objectiveTally(world: World): Pick<UiState, 'objectives'> {
    if (this.playback !== null || world.victoryMode !== 'domination') return {};
    const owners = objectiveHolders(world).map((h) => h.owner);
    const held = owners.filter((p) => p === LOCAL_PLAYER || (p > 0 && world.relationship(LOCAL_PLAYER, p) === 'allies')).length;
    return owners.length === 0 ? {} : { objectives: { held, total: owners.length } };
  }

  /** Ways to win: the running domination hold (`VictoryService.domination`), present only while one runs, so a game without one sends the same `ui` as before. */
  private dominationFact(world: World): Pick<UiState, 'domination'> {
    // a watched scenario's world is its LAST one: the hold the page sees is the one of the frame being played, recorded with it
    const d = this.playback !== null ? this.playback.frames[Math.max(0, this.playback.next - 1)]?.domination ?? null : world.services.victory.domination?.() ?? null;
    return d === null ? {} : { domination: { holder: d.holder, side: [...d.side], since: d.since, endsAt: d.endsAt } };
  }

  /** The claim on the one selected structure (objectives O11): nothing for any other selection, so every other `ui` message is unchanged. */
  private claimSelection(world: World, ids: readonly number[]): Pick<UiState, 'claim'> {
    if (ids.length !== 1) return {};
    const claim = claimFactsOf(world, LOCAL_PLAYER, ids[0] as number);
    return claim === undefined ? {} : { claim };
  }

  /** 2050 Kiln's heat and Argent's Mesh, per template (`TemplateInfo.heat`, `.mesh`): nothing for a template with neither, so a Zero Hour catalog is unchanged. */
  private signatureFacts(components: readonly { type: string; config: unknown }[], bonuses: readonly { condition: string; field: string; multiplier: number }[]): Pick<TemplateInfo, 'heat' | 'mesh'> {
    const heat = heatFactsOf(components, bonuses);
    const mesh = meshNodeFactsOf(components);
    return { ...(heat === undefined ? {} : { heat }), ...(mesh === undefined ? {} : { mesh }) };
  }

  /** The selection's heat (the person's Coolant) and Mesh facts; nothing for a selection or a side without them, so every other `ui` message is unchanged. */
  private signatureSelection(world: World, ids: readonly number[]): Pick<UiState, 'heat' | 'mesh'> {
    const heat = heatSelectionOf(world, LOCAL_PLAYER, ids);
    // a watched scenario's world is its last one: the Mesh the player sees is the marks of the tick on show
    const mesh = meshSelectionOf(world, LOCAL_PLAYER, ids, this.playback !== null ? this.playback.frames[Math.max(0, this.playback.next - 1)]?.mesh : meshMarksOf(world, LOCAL_PLAYER));
    return { ...(heat === undefined ? {} : { heat }), ...(mesh === undefined ? {} : { mesh }) };
  }

  /** Fray's field orders (FI-5f UI): the selection's tow and kit facts and the wrecks in tow; nothing for a selection or a side without them, so every other `ui` message is unchanged. */
  private fieldFacts(world: World, ids: readonly number[]): { field?: FieldFacts; towMarks?: TowMark[] } {
    const field = fieldFactsOf(world, LOCAL_PLAYER, ids);
    const towMarks = towMarksOf(world, LOCAL_PLAYER);
    return { ...(field === undefined ? {} : { field }), ...(towMarks.length === 0 ? {} : { towMarks }) };
  }

  /** 2050 Taps (FI-5d): the person's Taps and the marked enemy Taps in the person's structures; nothing for a side with no hacker, so a Zero Hour `ui` message is unchanged. */
  private tapFacts(world: World): { taps?: TapFacts } {
    if (this.sideTapsOf?.world !== world) this.sideTapsOf = { world, side: sideTaps(world.content, world.players[LOCAL_PLAYER]?.faction ?? '') };
    const taps = tapFactsOf(world, LOCAL_PLAYER, this.sideTapsOf.side);
    return taps === undefined ? {} : { taps };
  }

  /** A button as the control bar draws it: the sim's view plus the object or upgrade it builds, its cost, and (Milestone 6b) the facts of a power or science button. */
  private infoOf(world: World, v: CommandButtonView, economy: World['services']['economy'], seconds: (frames: number) => number): ButtonInfo {
    const def = world.content.commands.get(v.command);
    const object = def?.object ?? null;
    const upgrade = def?.upgrade ?? null;
    const template = object === null ? undefined : world.content.template(object);
    const isPowerOf = def !== undefined && (def.action === 'specialPower' || def.action === 'specialPowerFromShortcut' || def.action === 'specialPowerConstruct' || def.action === 'specialPowerConstructFromShortcut');
    // a power gated by an upgrade (`needUpgrade`) names that upgrade for the greying, not for a price: the upgrade's own button shows its cost
    const up = upgrade === null || isPowerOf ? undefined : world.content.upgrades.get(upgrade);
    const power = def?.specialPower == null ? undefined : world.content.specialPowers.get(def.specialPower);
    const scienceId = def?.action === 'purchaseScience' ? def.sciences[0] : undefined;
    const isPowerAction = isPowerOf;
    const science = scienceId === undefined ? undefined : world.content.sciences.get(scienceId);
    return {
      ...v, object, upgrade,
      cost: template !== undefined ? economy.calcCostToBuild(LOCAL_PLAYER, template) : up !== undefined ? up.cost.money : null,
      timeSec: template !== undefined ? seconds(economy.calcTimeToBuild(LOCAL_PLAYER, template)) : up !== undefined ? seconds(economy.calcTimeToBuild(LOCAL_PLAYER, up)) : null,
      ...(isPowerAction ? { power: { power: def.specialPower, options: [...def.options], radius: power?.radiusCursorRadius ?? 0, mode: power?.power ?? null, science: power?.requiredScience ?? null, ...this.hackFacts(world, def.specialPower) } } : {}),
      // GLA milestone: the slot and options of a weapon / enter button, and a toggle lit by the object's weapon lock
      ...(def !== undefined && def.weaponSlot !== null ? { weaponSlot: def.weaponSlot } : {}),
      ...(def !== undefined ? { options: [...def.options] } : {}),
      // a superweapon's button in a "Superweapons: None" match: the sim refuses it as `maxSimultaneous` ("as many as you may"), which would read as a count; say the setting
      ...(world.noSuperweapons && template?.maxSimultaneousBySuperweaponRule === true && v.reason === 'maxSimultaneous' ? { why: 'Superweapons are turned off in this match' } : {}),
      // the Hush's pulse: a unit ability the sim refuses `sourceDisabled` because its unit is silenced says so, with the seconds left ("Silenced: 4 s left")
      ...(v.reason === 'sourceDisabled' && def !== undefined && startsUnitAbility(def) ? this.silencedWhy(world) : {}),
      ...(def !== undefined && def.action === 'switchWeapon' && weaponSwitchLit(def.weaponSlot, def.options, this.lockOf(world)) ? { lit: true } : {}),
      // a doctrine (battle plan) button: lit while its plan is active, pending while it is chosen and unpacking. Read from the modules; the sim emits no event for it
      ...(isPowerOf && def !== undefined && def.action !== 'specialPowerConstruct' && battlePlanOf(def.options) !== null ? this.planLit(world, battlePlanOf(def.options)) : {}),
      // a 2050 promotion card names its rival (`excludes`), so the panel can say "you took X" on the card the sim refuses `excluded`; Zero Hour sciences have none and carry no field
      ...(scienceId !== undefined ? { science: { id: scienceId, cost: science?.purchaseCost ?? 0, prerequisites: [...(science?.prerequisites ?? [])], ...(science !== undefined && science.excludes.length > 0 ? { excludes: [...science.excludes] } : {}) } } : {}),
      ...scrapCostText(template),
    };
  }

  /** The silenced reason of a greyed unit ability: the shortest silence left among the selected objects that are silenced (the button wakes when the first of them is free); nothing when none is. */
  private silencedWhy(world: World): { why?: string } {
    const until = silencesOf(world)?.untilByTarget();
    if (until === undefined || until.size === 0) return {};
    let least = Infinity;
    for (const id of this.selection) {
      const s = silenceSecondsLeft(until.get(id), world.tick);
      if (s > 0 && s < least) least = s;
    }
    return least === Infinity ? {} : { why: silenceReason(least) };
  }

  private planLit(world: World, plan: import('@threat-command/sim').BattlePlanKind | null): { lit?: true; pending?: true } {
    const s = planButtonState(plan, playerBattlePlan(world, LOCAL_PLAYER));
    return { ...(s.lit ? { lit: true as const } : {}), ...(s.pending ? { pending: true as const } : {}) };
  }

  /** Null Directive pilot P4: what the hack picker needs, read from the first selected object that hosts the hack power (its hackers right now) and from the players still in the game. */
  private hackFacts(world: World, power: string | null): { hack?: import('@threat-command/client/ui/powerModel').HackFacts } {
    if (power === null) return {};
    for (const id of this.selection) {
      const o = world.get(id);
      const cfg = o === undefined ? undefined : hackConfigOf(o);
      if (o === undefined || cfg === undefined || cfg.specialPower !== power) continue;
      const enemies = world.players.filter((p) => p.index !== LOCAL_PLAYER && p.index !== 0 && !world.services.victory.isDefeated(p.index) && world.relationship(LOCAL_PLAYER, p.index) === 'enemies').map((p) => p.index);
      return { hack: { categories: cfg.categories.map((c) => c.id), secondsPerHacker: cfg.secondsPerHacker, maxSeconds: cfg.maxSeconds, cashBasisPointsPerSecond: cfg.cashBasisPointsPerSecond, hackers: hackersInside(o), enemies } };
    }
    return {};
  }

  /** The weapon slot the first selected object's weapon set is locked to (EA `WeaponLockType`), or null with no lock; the toggle buttons of the bar are lit by it. */
  private lockOf(world: World): import('@threat-command/sim').WeaponSlot | null {
    const first = world.get(this.selection[0] ?? -1);
    const weapons = first?.slots.weapons as { lockState?(): { slot: import('@threat-command/sim').WeaponSlot } | null } | undefined;
    return weapons?.lockState?.()?.slot ?? null;
  }

  /** The promotion panel's three sets, the shortcut bar and the rank thresholds, from the sim's `playerPanel` (verdicts included). */
  private panelState(world: World, economy: World['services']['economy'], seconds: (frames: number) => number): PanelState {
    const p = playerPanel(world, LOCAL_PLAYER);
    return {
      purchase: p.purchase.map((set) => ({ rank: set.rank, commandSet: set.commandSet, buttons: set.buttons.map((b) => this.infoOf(world, b, economy, seconds)) })),
      shortcuts: p.shortcuts.map((b) => this.infoOf(world, b, economy, seconds)),
      ranks: ranksOf(rankTableOf(world.content, world.players[LOCAL_PLAYER]?.faction ?? '')), // the local player's faction's own table
      battlePlan: p.battlePlan,
    };
  }

  /** The targeting cursor's question: the sim's own target verdict for the button (decision M5-D1). */
  private answerPowerTarget(q: PowerTargetQuery): void {
    const world = this.world;
    if (!world) return;
    // Fray's Tow (FI-5f UI): the field button is in no command set, so its query names the action; the verdict is `towWreck`'s for the Tinker that would go and the object under the cursor
    if (q.action === TOW_ACTION) {
      this.post({ t: 'powerTarget', id: q.id, verdict: towVerdict(world, world.get(q.actor ?? this.selection[0] ?? -1), q.obj === undefined ? undefined : world.get(q.obj)) });
      return;
    }
    const cmd = world.content.commands.get(q.command);
    // GLA milestone: an enter-type button (hijack, car bomb, sabotage) asks the enter seam's verdict for the unit that would walk in and the object under the cursor
    const enterKind = cmd === undefined ? undefined : ENTER_KINDS[cmd.action];
    if (cmd !== undefined && enterKind !== undefined) {
      const actor = world.get(q.actor ?? this.selection[0] ?? -1);
      const target = q.obj === undefined ? undefined : world.get(q.obj);
      this.post({ t: 'powerTarget', id: q.id, verdict: actor === undefined || target === undefined ? 'invalidTarget' : enterCollideVerdict(world, LOCAL_PLAYER, actor, target, enterKind, cmd) });
      return;
    }
    const verdict = cmd === undefined ? 'invalidTarget' : powerTargetVerdict(world, LOCAL_PLAYER, cmd, { ...(q.obj !== undefined ? { obj: q.obj } : {}), ...(q.x !== undefined && q.y !== undefined ? { pos: { x: q.x, y: q.y } } : {}) });
    this.post({ t: 'powerTarget', id: q.id, verdict });
  }

  /** `[building id, apparent owner]` of the garrisoned buildings the local player sees; posted when the list changed. */
  private sendGarrisons(world: World, viewer: ReplayView = LOCAL_PLAYER): void {
    const owners: [number, number][] = [];
    for (const o of world.objects()) {
      const g = o.slots.garrison;
      if (g === undefined || g.count() === 0) continue;
      if (viewer !== null && o.owner !== viewer && world.vision.sightOf(viewer, o) !== 'visible') continue;
      owners.push([o.id, g.apparentOwner() ?? o.owner]);
    }
    const key = JSON.stringify(owners);
    if (key === this.lastGarrisons) return;
    this.lastGarrisons = key;
    this.post({ t: 'garrison', owners });
  }

  /** The claims running on structures the local player sees (objectives O11, the structure badges' arcs): posted when one starts, ends or moves a step. Read only. */
  private sendClaims(world: World): void {
    const claims = claimsInSight(world, LOCAL_PLAYER);
    const key = JSON.stringify(claims);
    if (key === this.lastClaims) return;
    this.lastClaims = key;
    this.post({ t: 'claims', claims });
  }

  /** Posts the answers for the selection when they changed (or `force`d: the selection itself changed). */
  private sendUi(force: boolean): void {
    if (!this.world) return;
    const ui = this.uiState();
    const key = JSON.stringify({ ...ui, tick: 0 });
    if (!force && key === this.lastUi) return;
    this.lastUi = key;
    this.post({ t: 'ui', ui });
  }

  /** The placement ghost's colour: the build assistant's answer, nothing more (plan 6.12 step 4). */
  private answerPlacement(q: PlacementQueryMsg): void {
    if (!this.world) return;
    // the Sneak Attack's shortcut ghost has no source object: any structure of the player stands for the builder (the build assistant checks the site, not the builder)
    const source = q.dozer !== 0 ? q.dozer : this.world.objects().find((o) => o.owner === LOCAL_PLAYER && o.template.kinds.includes('structure'))?.id ?? q.dozer;
    const why = explainPlacementAt(this.world, LOCAL_PLAYER, source, q.template, { x: q.x, y: q.y }, (q.yawDeg * Math.PI) / 180);
    const world = this.world;
    const blockers = why.blockers.flatMap((b) => {
      const o = world.get(b.id);
      return o === undefined ? [] : [{ id: b.id, kind: b.kind, template: o.template.id, x: o.pos.x, y: o.pos.y, yaw: o.yaw, ...(b.lane === undefined ? {} : { lane: b.lane }) }];
    });
    this.post({ t: 'placement', id: q.id, code: why.code, why: { blockers, ownLane: why.ownLane } });
  }

  private sendDebug(): void {
    const world = this.world;
    if (!world) return;
    if (this.debug.grid && !this.gridSent) {
      try {
        const g = world.services.pathfinder.debugGrid();
        const grid: DebugGridMsg = { cols: g.cols, rows: g.rows, cellSize: g.cellSize, origin: { ...g.origin }, cells: g.cells };
        this.gridSent = true;
        this.post({ t: 'debugGrid', grid });
      } catch { /* no pathfinder in this world */ }
    }
    if (!this.debug.paths && !this.debug.ranges) return;
    const frame: DebugFrame = { tick: world.tick, paths: [], ranges: [] };
    for (const o of world.objects()) {
      if (this.debug.paths && o.slots.locomotion) {
        const nodes: number[] = [];
        for (const n of o.slots.locomotion.path()) nodes.push(n.x, n.y, n.z);
        if (nodes.length > 0) frame.paths.push({ id: o.id, nodes });
      }
      if (this.debug.ranges && o.slots.weapons) {
        for (const slot of ['primary', 'secondary', 'tertiary'] as const) {
          const range = o.slots.weapons.rangeOf(slot);
          if (range > 0) frame.ranges.push({ id: o.id, slot, range });
        }
      }
    }
    this.post({ t: 'debug', frame });
  }

  /** One computer player's decisions (Milestone 6 `aiDebug`); asking turns the `ai*` events on for the client, asking for `null` turns them off. */
  private answerAiDebug(player: number | null): void {
    this.debugAi = player;
    if (!this.world || player === null) return;
    const view = aiDebug(createReadonlyView(this.world), player);
    this.post({ t: 'aiDebug', player, view });
  }

  /** QA: kills every structure a player owns (the walkthrough's way to reach the end screen without a long fight). */
  private qa(action: 'killStructures', player: number): void {
    const world = this.world;
    if (!world || action !== 'killStructures') return;
    const ids = world.objects().filter((o) => o.owner === player && o.template.kinds.includes('structure')).map((o) => o.id);
    if (ids.length > 0) world.enqueue({ type: 'debug.kill', player, objects: ids });
  }

  /** What a scenario run needs besides the scenario: its ruleset's content and engine parts, and a builder for every map form it can name. */
  private scenarioOptions(id: string, text: string, files?: Record<string, { entries: unknown[] }>, maps?: Record<string, MapPackInput>, rosters?: Record<string, Roster>, refs?: Record<string, ScenarioRefMap>): { sc: NonNullable<ReturnType<typeof parseScenario>['scenario']>; opts: RunOptions } {
    const loaded = parseScenario(text);
    if (!loaded.scenario) throw new Error(`scenario ${id} is invalid: ${loaded.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`);
    const sc = loaded.scenario;
    const fixture = sc.ruleset.pack.startsWith('fixture:');
    const fixtureName = fixture ? sc.ruleset.pack.slice('fixture:'.length) : '';
    const kit = fixture ? (this.deps.fixtures?.[fixtureName] ?? (fixtureName === 'mini' ? this.deps.fixture : undefined)) : undefined;
    if (fixture && !kit) throw new Error(`the synthetic ruleset fixture:${fixtureName} is not available in this build`);
    if (!fixture && !files) throw new Error('this scenario needs the Zero Hour ruleset; open the game data first');
    const ruleset = kit ? kit.ruleset() : rulesetFromFiles(files as Record<string, { entries: unknown[] }>);
    const content = compileContent(ruleset);
    const parts = kit ? kit.parts : (this.deps.realParts ?? realParts);
    const stock = new Map<string, MapSource>();
    for (const mapId of stockMapsOf(sc.map)) {
      const input = maps?.[mapId];
      if (input === undefined) throw new Error(`scenario ${id} needs the stock map ${mapId}; open the game data first`);
      stock.set(mapId, fromMapPack(input));
    }
    // gen.scenario/6: a map named by `{ ref, logicHash }` is one the page built from the committed map source; the builder refuses a hash that differs
    const library = new Map<string, LibraryMap>();
    for (const [ref, r] of Object.entries(refs ?? {})) library.set(ref, { source: fromMapPack(r.map), logicHash: r.logicHash });
    // Milestone 7: a scenario with overlays or an `overlay.apply` runs on a private compile of `ruleset` (inline overlay documents only: the worker reads no files)
    return { sc, opts: { content, ruleset, parts, mapBuilder: refMapBuilder(library, stockMapBuilder(stock)), ...(rosters ? { rosters } : {}) } };
  }

  private runScenario(id: string, text: string, files?: Record<string, { entries: unknown[] }>, maps?: Record<string, MapPackInput>, rosters?: Record<string, Roster>, refs?: Record<string, ScenarioRefMap>): void {
    const { sc, opts } = this.scenarioOptions(id, text, files, maps, rosters, refs);
    this.post({ t: 'scenarioResult', id, result: runScenario(sc, opts) });
  }

  /**
   * `?game=2050&scenario=<id>`: runs the scenario at full speed, keeping every tick the way `stepOnce` would have sent it (the encoded snapshot, the events the local player may know,
   * the shield and Mesh marks), and leaves them to be posted one by one by the pump, so the page plays them at the game's pace with its own art and HUD. The result is posted after the
   * last tick. The world returned is the scenario's last one: the page's `ready` message (catalog, players, relations, map size) is made from it.
   */
  private recordScenario(watch: ScenarioWatch, files: Record<string, { entries: unknown[] }>): { world: World; content: SimContent; ruleset: RulesetInput; stack: OverlayV1[]; map: MapSource; skirmish: SkirmishReady } {
    const { sc, opts } = this.scenarioOptions(watch.id, watch.text, files, watch.maps, watch.rosters, watch.refs);
    const encoder = createSnapshotEncoder();
    const frames: ScenarioFrame[] = [];
    let known = new Set<number>();
    let events: readonly import('@threat-command/sim').SimEvent[] = [];
    let last: World | null = null;
    const result = runScenario(sc, {
      ...opts,
      onEvents: (e) => { events = e; },
      onTick: (tick, world) => {
        last = world;
        const told = eventsForViewer(world, LOCAL_PLAYER, events, { includeAi: false, known });
        known = this.visibleIds(world);
        const shields = shieldMarksOf(world, LOCAL_PLAYER);
        const domes = domeMarksOf(world, LOCAL_PLAYER);
        const mesh = meshMarksOf(world, LOCAL_PLAYER);
        frames.push({ tick, buffer: encoder.encode(world, LOCAL_PLAYER), events: told, objects: world.objects().length, domination: world.services.victory.domination?.() ?? null, ...(shields === undefined ? {} : { shields }), ...(domes === undefined ? {} : { domes }), ...(mesh === undefined ? {} : { mesh }) });
      },
    });
    if (last === null) throw new Error(`scenario ${watch.id} ran no tick`);
    this.playback = { id: watch.id, frames, next: 0, result };
    const world = last as World;
    const at = sc.objects.length === 0 ? { x: 0, y: 0 } : { x: sc.objects.reduce((a, o) => a + o.pos[0], 0) / sc.objects.length, y: sc.objects.reduce((a, o) => a + o.pos[1], 0) / sc.objects.length };
    // the page names each side by its faction (the art, the sounds, the colours); nobody is an AI to the page, so no AI overlay is asked for
    const skirmish: SkirmishReady = { focus: at, players: sc.players.map((p, i) => ({ player: i + 1, building: null, units: [], faction: p.faction, color: p.color ?? i + 1, start: i + 1 })), mapObjects: { created: 0, byKind: {}, skipped: {} } };
    return { world, content: world.content, ruleset: opts.ruleset as RulesetInput, stack: [], map: (opts.mapBuilder as NonNullable<RunOptions['mapBuilder']>)(sc.map), skirmish };
  }

  /** One recorded tick of a watched scenario, posted as `sendSnapshot` posts a live one; after the last the scenario's result is posted. */
  private playStep(pb: NonNullable<SimHost['playback']>): void {
    const f = pb.frames[pb.next];
    if (f === undefined) return;
    pb.next++;
    this.post({
      t: 'tick', tick: f.tick, buffer: f.buffer, events: [...f.events], hash: null,
      stats: { tickMs: 0, objects: f.objects, tick: f.tick, paused: this.paused, speed: this.speed },
      ...(f.shields === undefined ? {} : { shields: f.shields }),
      ...(f.domes === undefined ? {} : { domes: f.domes }),
      ...(f.mesh === undefined ? {} : { mesh: f.mesh }),
    }, [f.buffer]);
    // the panels (Taps, heat, Mesh, buttons) are answered as a live tick answers them: the first tick and whenever the answer changed
    this.sendUi(pb.next === 1);
    if (pb.next >= pb.frames.length) this.post({ t: 'scenarioResult', id: pb.id, result: pb.result });
  }
}

/** One tick of a recorded scenario, as the `tick` message carries it. */
interface ScenarioFrame {
  tick: number;
  buffer: ArrayBuffer;
  events: readonly import('@threat-command/sim').SimEvent[];
  objects: number;
  /** The domination hold as the world had it after this tick (`VictoryService.domination`): the HUD's countdown follows the frame, not the recording's last world. */
  domination: import('@threat-command/sim').DominationView | null;
  shields?: ReturnType<typeof shieldMarksOf>;
  domes?: ReturnType<typeof domeMarksOf>;
  mesh?: ReturnType<typeof meshMarksOf>;
}
