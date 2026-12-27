// Save and load for the page (docs/plans/save-load.md): makes a save from the running game (the worker's log and hashes, the viewer's state, a thumbnail), keeps it in the save
// library, and loads one by starting its game again through the game's own launcher with the worker replaying the log. Autosave every 5 game-minutes (three slots), quicksave F5 and
// quickload Shift+F9 (F9 alone is 2050's camera view 4). The screens (the `.wnd` save/load popup, the 2050 screen, the plain dialog) call this; none of them knows the format. Nothing here is sent anywhere.
import { SAVE_SCHEMA, SaveFormatError, defaultTitle, parseSave } from '@threat-command/client/save/format';
import { packCheckpoint, unpackCheckpoint } from '@threat-command/client/save/pack';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import type { SaveKind, SavePlayerV1, SaveV1 } from '@threat-command/client/save/format';
import { AUTOSAVE_EVERY_TICKS, SaveLibrary, SaveLibraryError, autosaveDue } from '@threat-command/client/save/library';
import type { SaveEntry } from '@threat-command/client/save/library';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { CHECKPOINT_EVERY } from '../sim/protocol';
import type { RestorePlan, RestoreResult, SimSaveState } from '../sim/protocol';
import type { SaveStart, SaveView } from './types';
import { markCanvas } from '../flight/canvasRegistry';
import { offerDownload } from './download';

/** What the service needs of the App (app.ts implements it; tests give a stand-in). */
export interface SaveHost {
  readonly content: { readonly id: string };
  readonly client: {
    saveState(): Promise<SimSaveState>;
    restored: Promise<RestoreResult> | null;
    readonly ready: { readonly skirmish: { readonly players: readonly { player: number; kind?: 'human' | 'ai'; difficulty?: string | null; faction?: string; color?: number; start?: number }[] } | null } | null;
    readonly stats: { readonly tick: number; readonly paused: boolean } | null;
    onRestoreProgress: (tick: number, of: number, phase?: 'checkpoint' | 'replay') => void;
    setSpeed(speed: number): void;
    resume(): void;
    pause(): void;
  };
  gameStart: SaveStart | null;
  pendingRestore: RestorePlan | null;
  readonly skirmishLive: boolean;
  readonly lastOutcome: 'victory' | 'defeat' | null;
  saveView(): SaveView;
  loadView(v: SaveView): void;
  leaveGame(): void;
  /** The 3D view's canvas, for the thumbnail; null without one. */
  sceneCanvas(): HTMLCanvasElement | null;
  /** Draws a frame now, so the canvas holds the picture when it is read (a WebGL canvas reads blank outside a frame); a host that needs nothing leaves it out. */
  renderForThumbnail?(): void;
  say(text: string, ms?: number): void;
  /** The label of the mod that changes the game the page starts now; null with none. Named in a load refused for different content. */
  modOn?(): string | null;
}

/** Starts a saved game's game again (the restore plan is already on the App): resolves when the replay reached the save tick, throws with the reason it was refused. */
export type Launcher = (save: SaveV1) => Promise<void>;

type SaveRefusalReason = 'map-identity' | 'other';

export class SaveRefusedError extends Error {
  /** `advice`: what the player is told (the message is the detail, for the log). */
  constructor(message: string, readonly reason: SaveRefusalReason = 'other', readonly advice?: string) { super(message); this.name = 'SaveRefusedError'; }
}

const NOT_NOW = 'This game cannot be saved right now.';
const OTHER_VERSION = 'This version of the game plays it differently, so it cannot be continued. Reload the page to update, or load another save.';

/**
 * The worker's refusal of a save whose content hash differs (sim/simHost.ts): a game update, or mods switched or edited since the save. The save keeps only the hash, so which
 * of the two it was, and which mod it was made with, cannot be told; the mod that is on now (`modOn`; undefined: not known) can. Most players have never used a mod, so
 * with none on the update is said first.
 */
function otherContent(modOn: string | null | undefined): string {
  if (modOn === undefined || modOn === null) return 'The game has been updated since you saved, so this save cannot be continued. Start a new game, or load another save. (If you saved with a mod on, turn it back on in Options, Mod Units, then load it again.)';
  return `It was made with different mods or game content. The mod “${modOn}” is on now. In Options, Mod Units, set the mods back to how they were when you saved (on, off or changed), then load it again. If your mods are the same, the game has been updated since and this save cannot be continued.`;
}

/** What the player can do about a failed save, load or file, in plain words. */
export function adviceFor(e: unknown, modOn?: string | null): string {
  const name = typeof e === 'object' && e !== null ? (e as { name?: unknown }).name : undefined;
  const text = message(e);
  if (e instanceof SaveRefusedError) {
    if (e.advice !== undefined) return e.advice;
    if (e.reason === 'map-identity') return 'Its map has changed since it was saved, so this version cannot open it. Start a new game on that map, or load another save.';
  }
  if (text.includes('made with different game content')) return otherContent(modOn);
  if (name === 'QuotaExceededError') return 'Browser storage is full. Delete old saves or free some disk space, then try again.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The browser is blocking storage. Allow this page to store data (private windows often block it), then try again.';
  if (e instanceof SaveLibraryError) {
    if (text.includes('another window')) return 'Another tab is using your saves. Close it, or wait a moment, then try again.';
    if (text.includes('read-only')) return 'The folder that holds your saves is read-only. Choose a folder the browser may write to, then try again.';
    if (text.includes('library.json')) return 'The list of saves is damaged. Keep your save files, and report this with the log from Options.';
    if (text.includes('there is no save')) return 'That save is gone. Pick another one.';
    if (text.includes('needs a title')) return 'Type a name for the save first.';
  }
  if (e instanceof SaveFormatError) {
    if (text.includes('newer build')) return 'It was made by a newer version of the game. Reload the page to update, then try again.';
    return 'The file is damaged or is not a Threat Command save. Use another save, or a copy you exported.';
  }
  // offline, a load stops at the first file the browser does not hold ("Failed to fetch"): say that, so the player does not take the save for broken
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'You are offline, and this needs files from the game’s server. Reconnect, then try again.';
  return 'Try again. If it keeps happening, reload the page; Options keeps a log to send with a report.';
}

/** The line a player sees for a failure (`what` happened, then what to do); the raw detail goes to the log. */
export function saveProblem(what: string, e: unknown, modOn?: string | null): string {
  console.warn(`[save] ${what}: ${message(e)}`);
  return `${what}. ${adviceFor(e, modOn)}`;
}

const THUMB_W = 320;
const THUMB_H = 180;

export function planOf(save: SaveV1): RestorePlan {
  return {
    tick: save.sim.tick, log: save.sim.log as RestorePlan['log'], pending: save.sim.pending as RestorePlan['pending'], checkpoints: save.sim.checkpoints,
    hash: save.sim.hash, controllersHash: save.sim.controllersHash, contentHash: save.sim.contentHash,
  };
}

/**
 * Save/load stage 2: the restore plan with the save's checkpoints unpacked (gzip + base64 to JSON text), for the worker to restore instead of replaying. A checkpoint that
 * does not unpack is left out (the load replays instead); `skipped` says which.
 */
export async function restorePlanOf(save: SaveV1): Promise<{ plan: RestorePlan; skipped: string[] }> {
  const plan = planOf(save);
  const st = save.sim.state;
  if (st === undefined || st.checkpoints.length === 0) return { plan, skipped: [] };
  const checkpoints: { tick: number; json: string }[] = [];
  const skipped: string[] = [];
  for (const c of st.checkpoints) {
    try { checkpoints.push({ tick: c.tick, json: await unpackCheckpoint(c.data) }); } catch (e) { skipped.push(`tick ${c.tick}: ${message(e)}`); }
  }
  return { plan: checkpoints.length === 0 ? plan : { ...plan, state: { simVersion: st.simVersion, format: st.format, checkpoints } }, skipped };
}

/** Save/load stage 2: `sim.state` of a save from the worker's checkpoint (null when the worker could not make one: the save loads by replay). */
export async function stateOf(state: SimSaveState): Promise<NonNullable<SaveV1['sim']['state']> | null> {
  if (typeof state.checkpoint !== 'string' || typeof state.simVersion !== 'string') return null;
  const p = await packCheckpoint(state.checkpoint);
  return { simVersion: state.simVersion, format: CHECKPOINT_FORMAT, encoding: 'json+gzip+base64', checkpoints: [{ tick: state.tick, hash: state.hash, controllersHash: state.controllersHash, bytes: p.bytes, packed: p.packed, data: p.data }] };
}

/** A save document from the worker's state, the App's start descriptor and view, and the metadata. Pure. */
export function saveOf(opts: {
  state: SimSaveState; start: SaveStart; view: SaveView; game: string; kind: SaveKind; title?: string; players: SavePlayerV1[]; now: Date; build: string | null;
}): SaveV1 {
  const { state, start } = opts;
  if (!state.world || state.contentHash === null) throw new SaveRefusedError('there is no game to save', 'other', NOT_NOW);
  const plain = JSON.parse(JSON.stringify(start)) as SaveStart; // the launcher's own data, as JSON (no class instances, nothing shared with the live game)
  return {
    schema: SAVE_SCHEMA,
    meta: {
      title: opts.title?.trim() || defaultTitle(start.map.label, state.tick, opts.kind), kind: opts.kind, game: opts.game, map: { ...start.map }, players: opts.players,
      tick: state.tick, savedAt: opts.now.toISOString(), build: opts.build, ...(start['guided'] === true ? { guided: true as const } : {}),
    },
    start: plain,
    sim: {
      tick: state.tick, contentHash: state.contentHash, hash: state.hash, controllersHash: state.controllersHash, checkpointEvery: CHECKPOINT_EVERY, checkpoints: state.checkpoints,
      log: state.log as SaveV1['sim']['log'], pending: state.pending as SaveV1['sim']['pending'],
    },
    client: { ...opts.view, speed: state.speed },
  };
}

export class SaveService {
  private libraryP: Promise<SaveLibrary> | null = null;
  private readonly launchers = new Map<string, Launcher>();
  /** The tick of the last autosave, the start, or the load: the next autosave is 5 game-minutes after it. */
  private autosaveFrom = 0;
  private busy = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  /**
   * QA and the browser proof: what the last load reached (the worker's own hashes at the save tick) and what the save said; how (stage 2: `checkpoint` from tick `from`, or
   * `replay`), why a checkpoint was not used, and the page's own time from the click to the running game (`totalMs`).
   */
  lastLoad: { id: string | null; tick: number; hash: string; controllersHash: string; savedHash: string; ms: number; via: 'checkpoint' | 'replay'; from: number; fallback: string | null; totalMs: number } | null = null;
  /** QA: the sizes and times of the last save's checkpoint (null: none, `error` says why). */
  lastCheckpoint: { tick: number; bytes: number; packed: number; workerMs: number; packMs: number } | { error: string } | null = null;
  lastSave: SaveEntry | null = null;
  /** Why the last `loadSave` returned false (the words the player was shown), or null after a load that worked. */
  lastRefusal: string | null = null;
  /** Machine-readable reason for callers that can recover from some refusals. */
  lastRefusalReason: SaveRefusalReason | null = null;
  /** The load screen's line while a replay runs ("Replaying 3:10 of 10:00"), or (`phase` `checkpoint`, save/load stage 2) while a checkpoint is restored. */
  onProgress: (tick: number, of: number, phase?: 'checkpoint' | 'replay') => void = () => undefined;
  /** Called with the line of a load that failed, for a screen that covers the HUD (the 2050 menu), where `say` cannot be seen. */
  onLoadFailed: (line: string) => boolean = () => false;
  /** Called after every write or delete, so an open list can refresh. */
  onChanged: () => void = () => undefined;
  autosaveEvery = AUTOSAVE_EVERY_TICKS;

  constructor(private readonly host: SaveHost, private readonly openStore: () => Promise<ContentStore>, private readonly build: string | null = null) {}

  library(): Promise<SaveLibrary> {
    this.libraryP ??= this.openStore().then((store) => new SaveLibrary(store, { owner: 'saves' }));
    return this.libraryP;
  }

  /** A game kind's launcher (app.ts registers `setup.skirmish` and `fixture.skirmish`, the 2050 shell `2050.skirmish`). */
  register(kind: string, launcher: Launcher): void { this.launchers.set(kind, launcher); }

  /** Whether the running game can be saved now: a game started by a path that can start it again, live, and not over. */
  canSave(): boolean {
    const h = this.host;
    return h.gameStart !== null && h.skirmishLive && h.lastOutcome === null && this.launchers.has(h.gameStart.kind);
  }

  canLoad(kind: string): boolean { return this.launchers.has(kind); }

  /** A default name for a new save of the running game: its map and game time. */
  suggestTitle(): string {
    const start = this.host.gameStart;
    return defaultTitle(start?.map.label ?? 'Skirmish', this.host.client.stats?.tick ?? 0);
  }

  /** The thumbnail: the 3D view now, scaled to 320 x 180 (cover), as JPEG. Drawn synchronously, encoded after. */
  private thumbnail(): Promise<Uint8Array | null> {
    const scene = this.host.sceneCanvas();
    if (scene === null || typeof document === 'undefined') return Promise.resolve(null);
    this.host.renderForThumbnail?.();
    const c = markCanvas(document.createElement('canvas'), 'save-thumbnail');
    c.width = THUMB_W;
    c.height = THUMB_H;
    const ctx = c.getContext('2d');
    if (ctx === null) return Promise.resolve(null);
    const s = Math.max(THUMB_W / Math.max(1, scene.width), THUMB_H / Math.max(1, scene.height));
    const w = scene.width * s, hh = scene.height * s;
    try { ctx.drawImage(scene, (THUMB_W - w) / 2, (THUMB_H - hh) / 2, w, hh); } catch { return Promise.resolve(null); }
    return new Promise((resolve) => c.toBlob((b) => { if (b === null) resolve(null); else void b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), () => resolve(null)); }, 'image/jpeg', 0.8));
  }

  /** A save of the running game (not written). */
  async capture(kind: SaveKind, title?: string, picture = true): Promise<{ save: SaveV1; thumb: Uint8Array | null }> {
    const start = this.host.gameStart;
    if (start === null || !this.canSave()) throw new SaveRefusedError('this game cannot be saved', 'other', NOT_NOW);
    const thumbP = picture ? this.thumbnail() : Promise.resolve(null);
    const state = await this.host.client.saveState();
    const players: SavePlayerV1[] = (this.host.client.ready?.skirmish?.players ?? []).map((p) => ({
      player: p.player, kind: p.kind ?? 'human', difficulty: p.difficulty ?? null, faction: p.faction ?? '', color: p.color ?? 0, start: p.start ?? 0,
    }));
    const save = saveOf({ state, start, view: this.host.saveView(), game: this.host.content.id, kind, ...(title === undefined ? {} : { title }), players, now: new Date(), build: this.build });
    // save/load stage 2: the checkpoint, packed; a save without one (the worker could not make it) still loads, by replay
    const t0 = performance.now();
    const st = await stateOf(state).catch(() => null);
    if (st !== null) {
      save.sim.state = st;
      const c = st.checkpoints[0] as NonNullable<typeof st.checkpoints[0]>;
      this.lastCheckpoint = { tick: c.tick, bytes: c.bytes, packed: c.packed, workerMs: Math.round(state.checkpointMs), packMs: Math.round(performance.now() - t0) };
    } else this.lastCheckpoint = { error: state.checkpointError ?? 'the checkpoint could not be packed' };
    return { save, thumb: await thumbP };
  }

  /** Saves the running game as a new manual save, or over `id`. */
  async save(title?: string, id?: string): Promise<SaveEntry> {
    return this.guard(async () => {
      const { save, thumb } = await this.capture('manual', title);
      const entry = await (await this.library()).write(save, thumb, id);
      this.lastSave = entry;
      this.onChanged();
      return entry;
    });
  }

  async quicksave(): Promise<SaveEntry | null> {
    if (!this.canSave()) { this.host.say('This game cannot be saved.', 2500); return null; }
    try {
      const entry = await this.guard(async () => {
        const { save, thumb } = await this.capture('quicksave');
        return (await this.library()).quicksave(save, thumb);
      });
      this.lastSave = entry;
      this.onChanged();
      this.host.say('Quicksaved.', 1500);
      return entry;
    } catch (e) { this.host.say(saveProblem('Quicksave failed', e), 8000); return null; }
  }

  async quickload(): Promise<boolean> {
    let save: SaveV1 | null;
    try { save = await (await this.library()).quicksaveOf(this.host.content.id); } catch (e) { this.host.say(saveProblem('Quickload failed', e), 8000); return false; }
    if (save === null) { this.host.say('There is no quicksave yet (F5 saves one).', 2500); return false; }
    return this.loadSave(save, `${this.host.content.id}-quicksave`);
  }

  /**
   * The save a page reload resumes from (save/contextResume.ts): the running game, taken now, into the library under its own id (`<game>-recovery`, listed as "Graphics recovery"),
   * so the player's quicksave and autosaves stay as they were. A save already being written is waited for (a few tries); the thumbnail is skipped, the 3D view is what has failed.
   */
  async saveForReload(): Promise<{ id: string; tick: number }> {
    const id = `${this.host.content.id}-recovery`;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.guard(async () => {
          const { save } = await this.capture('autosave', 'Graphics recovery');
          await (await this.library()).write(save, null, id);
          this.onChanged();
          return { id, tick: save.sim.tick };
        });
      } catch (e) {
        if (attempt >= 4 || !(e instanceof SaveRefusedError) || !this.busy) throw e;
        await new Promise<void>((r) => setTimeout(r, 1000));
      }
    }
  }

  /** The autosave check (every second from `start`): writes one when 5 game-minutes passed since the last, the game's start, or its load. */
  async autosaveTick(): Promise<SaveEntry | null> {
    const tick = this.host.client.stats?.tick ?? 0;
    if (this.busy || !this.canSave() || !autosaveDue(this.autosaveFrom, tick, this.autosaveEvery)) return null;
    try {
      const entry = await this.guard(async () => {
        const { save, thumb } = await this.capture('autosave');
        // the page's tick can still be the last game's for a moment after a new one starts: the worker's tick decides
        if (!autosaveDue(this.autosaveFrom, save.sim.tick, this.autosaveEvery)) return null;
        return (await this.library()).autosave(save, thumb);
      });
      if (entry === null) return null;
      this.autosaveFrom = entry.tick;
      this.onChanged();
      return entry;
    } catch (e) {
      this.autosaveFrom = tick; // a failing store is not retried every second
      this.host.say(saveProblem('Autosave failed', e), 8000);
      return null;
    }
  }

  /** A new game started (not a load): autosaves count from its first tick. */
  gameStarted(tick = 0): void { this.autosaveFrom = tick; }

  async list(): Promise<SaveEntry[]> { return (await this.library()).list(this.host.content.id); }
  async remove(id: string): Promise<void> { await (await this.library()).remove(id); this.onChanged(); }
  async rename(id: string, title: string): Promise<SaveEntry> { const e = await (await this.library()).rename(id, title); this.onChanged(); return e; }
  async thumbnailOf(id: string): Promise<Uint8Array | null> { return (await this.library()).thumbnail(id); }

  /** Loads a save of the library by id. Resolves true when the game is running at the save tick; false (with the reason said on screen) when it was refused. */
  async load(id: string): Promise<boolean> {
    let save: SaveV1 | null;
    try { save = await (await this.library()).read(id); } catch (e) { this.host.say(saveProblem('This save cannot be read', e), 8000); return false; }
    if (save === null) { this.host.say('That save is gone. Pick another one.', 4000); return false; }
    return this.loadSave(save, id);
  }

  /** The refusals a load can see before it starts anything: another game's save, a start this build cannot make. */
  check(save: SaveV1): string | null {
    if (save.meta.game !== this.host.content.id) return `This save is a ${save.meta.game} game; this page plays ${this.host.content.id}. Open the ${save.meta.game} game to load it.`;
    if (!this.launchers.has(save.start.kind)) { console.warn(`[save] no launcher for a "${save.start.kind}" game`); return 'This version of the game cannot open this kind of save. Reload the page to update, then try again.'; }
    if (save.sim.checkpointEvery !== CHECKPOINT_EVERY) { console.warn(`[save] the save checks every ${save.sim.checkpointEvery} ticks; this build every ${CHECKPOINT_EVERY}`); return 'This save was made by a different version of the game, so it cannot be continued here. Load another save.'; }
    return null;
  }

  async loadSave(save: SaveV1, id: string | null = null): Promise<boolean> {
    this.lastRefusal = null;
    this.lastRefusalReason = null;
    const refused = this.check(save);
    if (refused !== null) { this.lastRefusal = refused; this.lastRefusalReason = 'other'; this.host.say(refused, 8000); return false; }
    const h = this.host;
    this.busy = true;
    const t0 = performance.now();
    const autosaveFrom = this.autosaveFrom;
    // a load has to leave the running game to start the saved one, so keep the running one in memory to go back to
    let running: SaveV1 | null = null;
    try {
      if (this.canSave()) running = (await this.capture('autosave', 'Before a failed load', false).catch((e: unknown) => { console.warn(`[save] the running game could not be kept: ${message(e)}`); return null; }))?.save ?? null;
      const { r, skipped } = await this.restore(save);
      const fallback = r.fallback ?? (skipped.length > 0 ? `the save's checkpoint could not be read (${skipped.join('; ')})` : null);
      this.lastLoad = { id, tick: r.tick, hash: r.hash, controllersHash: r.controllersHash, savedHash: save.sim.hash, ms: r.ms, via: r.via, from: r.from, fallback, totalMs: Math.round(performance.now() - t0) };
      // a save that carried a checkpoint this build did not take was replayed instead: say so (the game is the same, the load was slower)
      if (save.sim.state !== undefined && r.via === 'replay' && fallback !== null) { console.warn(`[save] loaded by replay: ${fallback}`); h.say('Loaded by replaying the saved game, which takes longer. Save again to make it quick next time.', 8000); }
      h.client.resume();
      return true;
    } catch (e) {
      this.lastRefusal = message(e);
      this.lastRefusalReason = e instanceof SaveRefusedError ? e.reason : 'other';
      const line = saveProblem('The save could not be loaded', e, h.modOn?.());
      const told = running === null ? line : `${line} ${await this.backTo(running, autosaveFrom)}`;
      // one box: the screen that shows it itself takes down the HUD's message (the failed start's own included)
      if (this.onLoadFailed(told)) h.say('', 0); else h.say(told, 10000);
      return false;
    } finally {
      h.pendingRestore = null;
      h.client.onRestoreProgress = () => undefined;
      this.busy = false;
    }
  }

  /** Leaves the game on screen and starts `save`'s, up to the running game with its view. Throws when it cannot. */
  private async restore(save: SaveV1): Promise<{ r: Extract<RestoreResult, { ok: true }>; skipped: string[] }> {
    const h = this.host;
    const launch = this.launchers.get(save.start.kind) as Launcher;
    h.leaveGame();
    const { plan, skipped } = await restorePlanOf(save);
    h.pendingRestore = plan;
    h.client.restored = null;
    h.client.onRestoreProgress = (t, of, phase) => this.onProgress(t, of, phase);
    await launch(save);
    const restored = h.client.restored as Promise<RestoreResult> | null;
    if (restored === null) throw new SaveRefusedError('the game did not start');
    const r = await restored;
    if (!r.ok) throw new SaveRefusedError(r.message, 'other', OTHER_VERSION);
    h.loadView(save.client);
    h.client.setSpeed(save.client.speed);
    this.autosaveFrom = r.tick;
    return { r, skipped };
  }

  /** After a failed load: the game that was running is started again, or else written to the library. Says which. */
  private async backTo(running: SaveV1, autosaveFrom: number): Promise<string> {
    try {
      await this.restore(running);
      this.autosaveFrom = autosaveFrom;
      this.host.client.resume();
      return 'Your game is where you left it.';
    } catch (e) {
      console.warn(`[save] the running game could not be started again: ${message(e)}`);
      try {
        await (await this.library()).write(running, null, `${this.host.content.id}-recovery`);
        this.onChanged();
        return `The game you were playing is in your saves as “${running.meta.title}”.`;
      } catch (w) {
        console.warn(`[save] nor could it be saved: ${message(w)}`);
        return 'The game you were playing could not be restored; load your latest autosave.';
      }
    }
  }

  /** The `.tcsave` file of a save, offered as a download. */
  async exportFile(id: string, title: string): Promise<void> {
    const bytes = await (await this.library()).exportFile(id);
    offerDownload(`${title.replace(/[^\w .-]+/g, '_').trim() || 'save'}.tcsave`, bytes);
  }

  /** Every save of this game as one backup file, offered as a download. `skipped`: saves too damaged to put in it. */
  async exportAll(): Promise<{ saved: number; skipped: number }> {
    const { bytes, saved, skipped } = await (await this.library()).backup(this.host.content.id);
    offerDownload(`threat-command-saves-${this.host.content.id}.tcsaves`, bytes);
    for (const s of skipped) console.warn(`[save] left out of the backup: ${s}`);
    return { saved, skipped: skipped.length };
  }

  /** A `.tcsave` file, or a backup of many, into the library as new manual saves. Returns how many. */
  async importFile(file: Blob): Promise<number> {
    const entries = await (await this.library()).importAll(new Uint8Array(await file.arrayBuffer()));
    this.onChanged();
    return entries.length;
  }

  /** Runs one save at a time (a second F5 while a save is being written is ignored, not queued). */
  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    if (this.busy) throw new SaveRefusedError('a save is already being written', 'other', 'Another save is still being written. Wait a moment, then try again.');
    this.busy = true;
    try { return await fn(); } finally { this.busy = false; }
  }

  /** The autosave timer and the F5 / Shift+F9 keys. Idempotent. */
  start(win: Window = window): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => { void this.autosaveTick(); }, 1000);
    win.addEventListener('keydown', (e) => {
      // F9 and Ctrl+F9 are camera view 4 (`input/keymap.ts`): only Shift+F9 loads
      if (e.key !== 'F5' && !isQuickloadKey(e)) return;
      const t = e.target as HTMLElement | null;
      if (t !== null && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      // F5 in a game never reloads the page; out of one it stays the browser's
      if (e.key === 'F5' && this.host.gameStart === null) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.key === 'F5') void this.quicksave(); else void this.quickload();
    });
  }
}

/** Shift+F9 and nothing else: a camera key must never load a game. */
export const isQuickloadKey = (e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean =>
  e.key === 'F9' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;

export function message(e: unknown): string {
  return e instanceof SaveFormatError || e instanceof Error ? e.message : String(e);
}

export { parseSave };
