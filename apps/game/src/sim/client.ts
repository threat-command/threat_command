// Main-thread side of the sim worker (plan 11.1): sends commands and controls, decodes each tick's snapshot into the
// store, and collects events, debug data and scenario results for the UI.
import { createSnapshotDecoder } from '@threat-command/sim';
import type { AiDebugView, Command, CommandRejectReason, LegalBuildCode, MapPackInput, ScenarioResult, SimEvent, SnapshotDecoder } from '@threat-command/sim';
import { SnapshotStore } from './snapshotStore';
import type { RelationTable } from './relations';
import type { OverlayV1 } from '@threat-command/packs';
import { LOCAL_PLAYER } from './protocol';
import type { PlacementWhy } from '@threat-command/client/ui/placement';
import type { ReplayControl, ReplayFinish, ReplayInit, ReplayStatus } from './protocol';
import type { DebugFrame, DebugGridMsg, DebugSelection, FromSim, PlacementQueryMsg, PowerTargetQuery, RestorePlan, RestoreResult, Roster, ScenarioRefMap, SimSaveState, SimSetup, SimStats, SkirmishReady, TemplateInfo, ToSim, TuningDescribe, TuningPreview, UiState } from './protocol';

export interface WorkerLike {
  postMessage(message: ToSim, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: { data: FromSim }) => void): void;
  addEventListener(type: 'error', listener: (ev: { message?: string }) => void): void;
  terminate(): void;
}

export interface Ready { catalog: TemplateInfo[]; map: { width: number; height: number }; contentHash: string; skirmish: SkirmishReady | null; usesPower: boolean | undefined; relations: RelationTable }

export class SimClient {
  readonly store = new SnapshotStore();
  catalog = new Map<string, TemplateInfo>();
  ready: Ready | null = null;
  stats: SimStats | null = null;
  lastHash: { tick: number; hash: string } | null = null;
  debugFrame: DebugFrame | null = null;
  debugGrid: DebugGridMsg | null = null;
  /** What the sim last said about the selection (buttons, queues, inspection); null before the first answer. */
  ui: UiState | null = null;
  /** 2050 open map (docs/plans/base-shield.md): the standing base shields as the latest tick told them; null on a map with the fog of war, which is how the client knows the map is open. */
  shields: import('@threat-command/client/render/shieldLook').ShieldMark[] | null = null;
  /** 2050 Canopy (docs/components/dome-shield.md): the damage domes the person may see as the latest tick told them (carrier id, owner, centre and radius in world units, charge 0..1); empty when there are none. */
  domes: readonly import('@threat-command/sim').DomeView[] = [];
  /** 2050 Argent (docs/components/mesh.md): the person's Mesh nodes and anchors as the latest tick told them; null for a side with no Mesh node. */
  mesh: import('@threat-command/client/ui/meshModel').MeshMarks | null = null;
  readonly errors: string[] = [];
  /** Events of ticks not yet drained by the renderer. */
  private pendingEvents: SimEvent[] = [];
  private decoder: SnapshotDecoder = createSnapshotDecoder();
  onReplayFinish: (finish: ReplayFinish) => void = () => undefined;
  onReplayStatus: (state: ReplayStatus) => void = () => undefined;
  onReplayReset: () => void = () => undefined;
  replaying = false;
  private replayClosesPending = 0;
  /** `endWorld` was called: the ticks of the old world are dropped until the next `init`. */
  private worldEnded = false;
  private readyWaiters: { resolve: () => void; reject: (e: Error) => void }[] = [];
  private scenarioWaiters = new Map<string, (r: ScenarioResult) => void>();
  onTick: (tick: number) => void = () => undefined;
  /**
   * The sim's pause as the page knows it: a Pause control it sent (or the reporter's freeze). A paused sim sends no snapshots at all, so the renderer
   * needs this to stop the walk cycles the store's last moving pair would otherwise keep running.
   */
  paused = false;
  /** A pause is on its way: a moving tick still in flight from before it must not clear the pause. */
  private pausePending = false;
  /** A resume is on its way: a paused tick still in flight from before it (a step) must not put the page back to paused. */
  private resumePending = false;
  /** Called with each answer to a placement question. */
  onPlacement: (id: number, code: LegalBuildCode, why: PlacementWhy) => void = () => undefined;
  onUi: (ui: UiState) => void = () => undefined;
  /** Milestone 6b: the answers to `askPowerTarget` (by the id it returned), and the apparent owners of the garrisoned buildings in sight. */
  onPowerTarget: (id: number, verdict: CommandRejectReason | null) => void = () => undefined;
  garrisonOwners = new Map<number, number>();
  /** 2050 objectives O11: the claims running on structures the person sees, by structure id (the worker's `claims` message). */
  claims = new Map<number, { player: number; step: number }>();
  private targetId = 0;
  /** Milestone 6: the game ended (`gameOver`), with every player's numbers. */
  onGameOver: (m: Extract<FromSim, { t: 'gameOver' }>) => void = () => undefined;
  /** Milestone 6: the latest AI debug view per computer player (`?debug=ai`). */
  aiViews = new Map<number, AiDebugView | null>();
  onError: (message: string) => void = () => undefined;
  /** Milestone 7: the answers to `tuningDescribe` and `tuningPreview` (matched by the id those returned). */
  onTuning: (id: number, result: TuningDescribe) => void = () => undefined;
  onTuningPreview: (id: number, result: TuningPreview) => void = () => undefined;
  private tuningId = 0;
  /** Save and load: a load's replay progress (`init` with a restore plan), and the answers to `save`. */
  /** `phase`: `checkpoint` while the worker restores a full-state checkpoint (save/load stage 2), `replay` (or absent) while it replays. */
  onRestoreProgress: (tick: number, of: number, phase?: 'checkpoint' | 'replay') => void = () => undefined;
  private restoreWaiters: { resolve: (r: RestoreResult) => void; reject: (e: Error) => void }[] = [];
  private saveWaiters = new Map<number, (s: SimSaveState) => void>();
  private saveId = 0;

  constructor(private readonly worker: WorkerLike, private readonly now: () => number = () => performance.now()) {
    worker.addEventListener('message', (ev) => this.onMessage(ev.data));
    worker.addEventListener('error', (ev) => this.fail(ev.message ?? 'sim worker crashed'));
  }

  private fail(message: string): void {
    this.errors.push(message);
    // a failed `init` must not leave its caller waiting for a `ready` that will never come
    for (const w of this.readyWaiters.splice(0)) w.reject(new Error(message));
    for (const w of this.restoreWaiters.splice(0)) w.reject(new Error(message));
    this.onError(message);
  }

  onMessage(m: FromSim): void {
    if (m.t === 'replay.closed') {
      this.replayClosesPending = Math.max(0, this.replayClosesPending - 1);
      return;
    }
    // The close ACK follows the old world's frames and precedes the next world's ready.
    // Let correlated replies through: their caller is still waiting, and they cannot alter the new frame.
    if (this.replayClosesPending > 0 && !('id' in m)) return;
    switch (m.t) {
      case 'ready':
        this.ready = { catalog: m.catalog, map: m.map, contentHash: m.contentHash, skirmish: m.skirmish ?? null, usesPower: m.usesPower, relations: m.relations ?? null };
        this.ui = null;
        this.catalog = new Map(m.catalog.map((c) => [c.id, c]));
        if (!this.replaying) for (const w of this.readyWaiters.splice(0)) w.resolve();
        break;
      case 'tick':
        if (this.worldEnded) break;
        this.store.ingest(this.decoder.decode(m.buffer), this.now());
        this.pendingEvents.push(...m.events);
        this.stats = m.stats;
        // a load, a freeze or a step stops the worker with this tick: pause holds until the page resumes. A tick from before the page's own Pause or
        // Resume command is ignored, so a message in flight cannot undo the control.
        if (m.stats.paused) { this.pausePending = false; if (!this.resumePending) this.paused = true; }
        else if (!this.pausePending) { this.paused = false; this.resumePending = false; }
        this.shields = m.shields ?? null;
        this.domes = m.domes ?? [];
        this.mesh = m.mesh ?? null;
        if (m.hash !== null) this.lastHash = { tick: m.tick, hash: m.hash };
        this.onTick(m.tick);
        break;
      case 'ui': this.ui = m.ui; this.onUi(m.ui); break;
      case 'report': this.reportWaiters.get(m.id)?.(m); this.reportWaiters.delete(m.id); break;
      case 'placement': this.onPlacement(m.id, m.code, m.why); break;
      case 'powerTarget': this.onPowerTarget(m.id, m.verdict); break;
      case 'garrison': this.garrisonOwners = new Map(m.owners); break;
      case 'claims': this.claims = new Map(m.claims.map(([id, player, step]) => [id, { player, step }])); break;
      case 'debug': this.debugFrame = m.frame; break;
      case 'debugGrid': this.debugGrid = m.grid; break;
      case 'aiDebug': this.aiViews.set(m.player, m.view); break;
      case 'gameOver': if (!this.replaying) this.onGameOver(m); break;
      case 'replay.finished': if (!this.replaying) this.onReplayFinish(m.finish); break;
      case 'replay.reset': if (this.replaying) this.resetReplayFrame(); break;
      case 'replay.status':
        if (this.replaying) {
          this.paused = m.state.paused;
          this.onReplayStatus(m.state);
          for (const w of this.readyWaiters.splice(0)) w.resolve();
        }
        break;
      case 'tuning': this.onTuning(m.id, m.result); break;
      case 'tuningPreview': this.onTuningPreview(m.id, m.result); break;
      case 'save': this.saveWaiters.get(m.id)?.(m.state); this.saveWaiters.delete(m.id); break;
      case 'restoreProgress': this.onRestoreProgress(m.tick, m.of, m.phase); break;
      case 'restored': for (const w of this.restoreWaiters.splice(0)) w.resolve(m.result); break;
      case 'scenarioResult': this.scenarioWaiters.get(m.id)?.(m.result); this.scenarioWaiters.delete(m.id); break;
      case 'error': this.fail(m.tick !== undefined ? `tick ${m.tick}: ${m.message}` : m.message); break;
    }
  }

  /**
   * Starts a world. With `restore` (a load, docs/plans/save-load.md) the worker then replays the save; `restored` is the promise of how that ended (the world is paused at the
   * save tick when it succeeded).
   */
  init(setup: SimSetup, restore?: RestorePlan, replay?: ReplayInit, recording?: NonNullable<Extract<ToSim, { t: 'init' }>['recording']>): Promise<Ready> {
    this.ready = null;
    this.worldEnded = false;
    this.replaying = replay !== undefined;
    this.paused = this.replaying; // a new world runs; a load pauses when it reaches the save tick
    this.pausePending = false;
    this.resumePending = false;
    this.aiViews.clear();
    const p = new Promise<void>((resolve, reject) => this.readyWaiters.push({ resolve, reject }));
    this.restored = restore === undefined ? null : new Promise<RestoreResult>((resolve, reject) => this.restoreWaiters.push({ resolve, reject }));
    this.restored?.catch(() => undefined); // a failed init rejects both; the caller awaits `ready` first
    this.worker.postMessage({ t: 'init', setup, ...(restore === undefined ? {} : { restore }), ...(replay === undefined ? {} : { replay }), ...(recording === undefined ? {} : { recording }) });
    return p.then(() => this.ready as Ready);
  }

  replayControl(control: ReplayControl): void {
    if (control.t === 'replay.exit') {
      if (!this.replaying) return;
      this.replaying = false;
      this.replayClosesPending++;
      this.ready = null;
      for (const w of this.readyWaiters.splice(0)) w.reject(new Error('Replay opening was cancelled.'));
      this.resetReplayFrame();
    } else if (!this.replaying) return;
    this.worker.postMessage(control);
  }

  private resetReplayFrame(): void {
    this.resetFrame();
    this.onReplayReset();
  }

  /** The world's map is leaving the screen: forgets what the world told, so none of its objects is drawn on the next map. The next `init` starts a new one. */
  endWorld(): void {
    this.worldEnded = true;
    this.resetFrame();
  }

  private resetFrame(): void {
    this.decoder = createSnapshotDecoder();
    this.store.reset();
    this.pendingEvents.length = 0;
    this.shields = null;
    this.domes = [];
    this.mesh = null;
    this.garrisonOwners.clear();
    this.lastHash = null;
  }

  /** How the last `init` with a restore plan ended; null when the last init was a new game. */
  restored: Promise<RestoreResult> | null = null;

  /** Save and load: the world's state for a save, read by the worker between two ticks. */
  saveState(): Promise<SimSaveState> {
    const id = ++this.saveId;
    const p = new Promise<SimSaveState>((resolve) => this.saveWaiters.set(id, resolve));
    this.worker.postMessage({ t: 'save', id });
    return p;
  }

  /** The last line this page ordered of each line power (A to B): the launch event says only where a strike starts, so its caster's own picture remembers where it ends. */
  readonly orderedLines = new Map<string, { a: { x: number; y: number }; b: { x: number; y: number } }>();
  command(command: Command): void {
    if ((command.type === 'specialPower' || command.type === 'specialPowerShortcut') && command.pos !== undefined && command.to !== undefined) this.orderedLines.set(command.power, { a: { x: command.pos.x, y: command.pos.y }, b: { x: command.to.x, y: command.to.y } });
    this.worker.postMessage({ t: 'command', command });
  }
  /** Tells the sim which objects the control bar shows. */
  select(ids: readonly number[]): void { this.worker.postMessage({ t: 'select', ids: [...ids] }); }
  askPlacement(query: PlacementQueryMsg): void { this.worker.postMessage({ t: 'placement', query }); }
  /** Milestone 6b: would the power button `command` accept this hover? Returns the id the `onPowerTarget` answer carries. */
  askPowerTarget(query: Omit<PowerTargetQuery, 'id'>): number {
    const id = ++this.targetId;
    this.worker.postMessage({ t: 'powerTarget', query: { ...query, id } });
    return id;
  }
  commands(list: readonly Command[]): void { for (const c of list) this.command(c); }
  private reportWaiters = new Map<number, (m: Extract<FromSim, { t: 'report' }>) => void>();
  private reportId = 0;
  /** The issue reporter's question (see `ToSim` `report`): with `pause`, stops the sim and resolves with the tick it stopped on, its hash and command log. */
  report(pause: boolean): Promise<Extract<FromSim, { t: 'report' }>> {
    const id = ++this.reportId;
    const p = new Promise<Extract<FromSim, { t: 'report' }>>((resolve) => this.reportWaiters.set(id, resolve));
    if (pause) { this.paused = true; this.pausePending = true; this.resumePending = false; }
    this.worker.postMessage({ t: 'report', id, pause });
    return p;
  }
  pause(): void { if (this.replaying) return; this.paused = true; this.pausePending = true; this.resumePending = false; this.worker.postMessage({ t: 'control', action: 'pause' }); }
  resume(): void { if (this.replaying) return; this.paused = false; this.pausePending = false; this.resumePending = true; this.worker.postMessage({ t: 'control', action: 'resume' }); }
  stepOnce(): void { this.worker.postMessage({ t: 'control', action: 'step' }); }
  setSpeed(speed: number): void { this.worker.postMessage({ t: 'control', action: 'speed', speed }); }
  /** Look QA: run to `tick` at full speed, then pause (see `ToSim`). `warm` is how many of the last ticks run as normal steps (default 150, five seconds). */
  freezeAt(tick: number, warm?: number): void { if (this.replaying) return; this.paused = false; this.pausePending = false; this.resumePending = true; this.worker.postMessage({ t: 'control', action: 'freeze', tick, ...(warm === undefined ? {} : { warm }) }); }
  /** Asks for one computer player's decisions (and turns the `ai*` events on); `null` turns them off. */
  askAiDebug(player: number | null): void { this.worker.postMessage({ t: 'aiDebug', player }); }
  /** Milestone 7: asks for the tunable fields of a template; returns the id the `onTuning` answer carries. `stack` defaults to the stack in force. */
  tuningDescribe(template: string, stack?: readonly OverlayV1[]): number {
    const id = ++this.tuningId;
    this.worker.postMessage({ t: 'tuning.describe', id, template, ...(stack ? { stack: [...stack] } : {}) });
    return id;
  }
  /** Milestone 7: asks what a stack would do, without touching the sim; returns the id the `onTuningPreview` answer carries. */
  tuningPreview(stack: readonly OverlayV1[], templates?: readonly string[]): number {
    const id = ++this.tuningId;
    this.worker.postMessage({ t: 'tuning.preview', id, stack: [...stack], ...(templates ? { templates: [...templates] } : {}) });
    return id;
  }
  /** Milestone 7: sends `overlay.apply` for the local player with the whole desired stack (`[]` is Vanilla); it applies on the next tick, also while paused (resume or step). */
  applyOverlayStack(stack: readonly OverlayV1[]): void { this.command({ type: 'overlay.apply', player: LOCAL_PLAYER, stack: [...stack] }); }
  /** QA: kills every structure a player owns. */
  qaKillStructures(player: number): void { this.worker.postMessage({ t: 'qa', action: 'killStructures', player }); }
  setDebug(channels: DebugSelection): void {
    if (!channels.paths && !channels.ranges) this.debugFrame = null;
    this.worker.postMessage({ t: 'debug', channels });
  }

  runScenario(id: string, text: string, files?: Record<string, { entries: unknown[] }>, maps?: Record<string, MapPackInput>, rosters?: Record<string, Roster>, refs?: Record<string, ScenarioRefMap>): Promise<ScenarioResult> {
    return new Promise((resolve) => {
      this.scenarioWaiters.set(id, resolve);
      this.worker.postMessage({ t: 'runScenario', id, text, ...(files ? { files } : {}), ...(maps ? { maps } : {}), ...(rosters ? { rosters } : {}), ...(refs ? { refs } : {}) });
    });
  }

  /** The result of a scenario started with `init` (a setup carrying `scenario`): it comes when the last recorded tick has been played. */
  scenarioDone(id: string): Promise<ScenarioResult> {
    return new Promise((resolve) => { this.scenarioWaiters.set(id, resolve); });
  }

  drainEvents(): SimEvent[] { return this.pendingEvents.splice(0); }
  dispose(): void { this.worker.terminate(); }
}
