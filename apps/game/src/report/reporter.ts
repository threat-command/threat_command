// The in-game issue reporter: the shared report package (packages/reporter, vendored from the report-intake project) wired to the game. Cmd+Ctrl+B (macOS) or Ctrl+Alt+B (elsewhere)
// opens the package's dialog over a screenshot of the game; Send seals the report to the app's public key and uploads it to the drop box, or queues it in this browser until the box answers
// (nothing is downloaded). A build without the upload settings (settings.ts) sends nothing and has no reporter: the shortcut does nothing and every key reaches the game.
//
// What stays here, because the package knows nothing of a game: the screenshot of the WebGL view plus the page (domCapture.ts), the pause gate (the sim stops at the keypress and
// resumes when the dialog closes, unless it was paused before), the console and frame-rate taps, the context and the command log, and the key guard (no key reaches the game while the dialog is up).
//
// It is installed once, from main.ts before anything else builds UI, so its capture-phase key listener runs ahead of every game and shell listener and can keep the keys to itself
// (no WASD or bar hotkey fires for the combination).
import { buildBundle, createReporter, IdbOutboxStore, Outbox, sealEnvelope, sendEnvelope, uploadConfig } from '@report-intake/reporter';
import type { Reporter as SharedReporter, ReporterConfig, ReporterDeps as SharedDeps, Screenshot } from '@report-intake/reporter';
import { isMacPlatform, isReportShortcut, shortcutLabel } from '@threat-command/client/report/shortcut';
import { PauseGate } from '@threat-command/client/report/pauseGate';
import type { PauseHost, SimReportState } from '@threat-command/client/report/pauseGate';
import { ConsoleTap, FrameMeter } from '@threat-command/client/report/telemetry';
import type { ConsoleEntry, FpsSummary, PreviousSession, ReportTag } from '@threat-command/client/report/model';
import { buildContext, commandLogOf } from './context';
import type { ReportEnv } from './context';
import type { ReporterApp, ReportFacts } from './facts';
import { canvasPng, startCapture } from './domCapture';
import type { ScreenCapture } from './domCapture';
import { REPORT_APP, REPORT_DISPLAY_NAME, reportSettings } from './settings';
import type { ReportSettings } from './settings';

/** The game's report tags, as the drop box's categories. The first is the default. */
export const REPORT_CATEGORIES: { id: ReportTag; label: string }[] = [
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'ui', label: 'Interface' },
  { id: 'graphics', label: 'Graphics' },
  { id: 'ai', label: 'AI' },
  { id: 'performance', label: 'Performance' },
  { id: 'crash', label: 'Crash or freeze' },
];

export interface ReporterDeps {
  /** The booted App, or null while the front door (which has no App) is up. */
  getApp(): ReporterApp | null;
  win?: Window;
  /** A report was sent, or queued in this browser: the flight recorder (apps/game/src/flight) then counts its record as delivered. */
  onSubmitted?: () => void;
  /** An earlier page's flight record to carry in the report (it ended without a clean close); asked at each report. */
  previousSession?: () => PreviousSession | null;
  /** The build's upload settings; the build-time ones by default. Null: nothing is ever uploaded. */
  settings?: ReportSettings | null;
  /** The shared package's own dependencies (fetch, outbox, document); tests set them. */
  shared?: SharedDeps;
  /** Reads the page; `startCapture` by default. */
  capturePage?: (doc: Document, win: Window) => ScreenCapture;
}

/** The pause host for an app: asks the worker to pause and answer in one step. */
export function pauseHostFor(app: ReporterApp | null): PauseHost {
  return {
    async freeze(): Promise<SimReportState | null> {
      if (app === null) return null;
      const r = await app.client.report(true);
      if (!r.world) return null;
      return { tick: r.tick, hash: r.hash, wasPaused: r.wasPaused, contentHash: r.contentHash, commandLog: r.commandLog };
    },
    resume(): void { app?.client.resume(); },
  };
}

/** What was read at the keypress, for the context and the command log once the dialog is up. */
interface Moment {
  now: Date;
  facts: ReportFacts | null;
  sim: SimReportState | null;
  console: ConsoleEntry[];
  fps: FpsSummary | null;
  capture: { width: number; height: number; webgl: boolean; dom: 'ok' | 'failed' | 'none'; problem: string | null };
}

// The build switch behind `SERVER_INSTALL_ENABLED` (client/data/serverInstall.ts), read here directly: importing that module regrouped the shared chunks and
// put Babylon into what the mod page loads at start (buildBundle.test.ts).
declare const __GEN_SERVER_INSTALL__: boolean | undefined;
const publicBuild = (): boolean => typeof __GEN_SERVER_INSTALL__ !== 'undefined' && !__GEN_SERVER_INSTALL__;

/** The settings the shared package takes: all four upload settings or none, with the privacy note's link when the build has one. */
export function sharedUploadSettings(s: ReportSettings | null): Pick<ReporterConfig, 'endpoint' | 'publicKey' | 'keyId' | 'signingKey' | 'privacyUrl'> {
  return s === null ? {} : { endpoint: s.endpoint, publicKey: s.publicKey, keyId: s.keyId, signingKey: s.signingKey, ...(s.privacyUrl ? { privacyUrl: s.privacyUrl } : {}) };
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** A page driven by an agent or a test harness, not a player: a WebDriver/CDP-automated browser, a loopback origin (players reach the game through the tailnet front door; agent QA serves 127.0.0.1), or `?qa` in the URL.
 * Its automatic reports are test noise (crash cluster threat_command-37..41 was agent QA tabs closed without pagehide), so it files none; a manual report still goes. */
export function automatedSession(win: Window): boolean {
  if ((win.navigator as Navigator & { webdriver?: boolean }).webdriver === true) return true;
  try {
    const u = new URL(win.location.href);
    return LOOPBACK.has(u.hostname) || u.searchParams.has('qa');
  } catch { return false; }
}

export class GameReporter {
  readonly console = new ConsoleTap();
  readonly frames = new FrameMeter();
  readonly win: Window;
  readonly shared: SharedReporter;
  private readonly doc: Document;
  private readonly mac: boolean;
  /** From the keypress until the dialog has closed: keys belong to the reporter. */
  private busy = false;
  private gate: PauseGate | null = null;
  private moment: Moment | null = null;
  /** What the shared package was given: its capture, context and extras hooks are what a test drives. */
  readonly config: ReporterConfig;
  private readonly outbox: Outbox;

  constructor(private readonly deps: ReporterDeps) {
    this.win = deps.win ?? window;
    this.doc = this.win.document;
    const nav = this.win.navigator as Navigator & { userAgentData?: { platform?: string } };
    this.mac = isMacPlatform(nav.userAgentData?.platform ?? nav.platform);
    const b = typeof __GEN_BUILD__ === 'undefined' ? null : __GEN_BUILD__;
    const settings = deps.settings === undefined ? reportSettings() : deps.settings;
    this.outbox = deps.shared?.outbox ?? new Outbox(new IdbOutboxStore(undefined, `report-intake-outbox-${REPORT_APP}`));
    this.config = {
      app: REPORT_APP,
      displayName: REPORT_DISPLAY_NAME,
      appVersion: b?.id ?? 'unknown',
      commit: b?.gitSha ?? 'unknown',
      categories: REPORT_CATEGORIES,
      ...sharedUploadSettings(settings),
      capture: () => this.capture(),
      collectContext: () => this.context(),
      collectExtras: () => this.extras(),
      extrasAllowList: ['commands.json'],
      onClose: () => this.closed(),
      onSent: () => this.submitted(),
    };
    this.shared = createReporter(this.config, { win: this.win, doc: this.doc, ...deps.shared, outbox: this.outbox });
  }

  get isOpen(): boolean { return this.busy; }
  get shortcut(): string { return shortcutLabel(this.mac); }

  install(): () => void {
    this.console.install(console, this.win);
    const loop = (t: number): void => { this.frames.frame(t); this.win.requestAnimationFrame(loop); };
    this.win.requestAnimationFrame(loop);
    // capture phase, registered first: it runs before the game's, the shells' and the editor's own listeners
    this.win.addEventListener('keydown', (e) => {
      if (!this.busy) return; // the package's own shortcut listener (below) takes the combination when none is open
      // while the dialog is up no key reaches the game: its handlers would act on W, A, S, D, space, escape. The browser still types into the notes box.
      this.shared.handleKey(e);
      e.stopImmediatePropagation();
    }, { capture: true });
    // the combination's other events are the reporter's too (a game that listened to keypress would see the B)
    this.win.addEventListener('keypress', (e) => { if (this.busy || (this.shared.canUpload && isReportShortcut(e, this.mac))) e.stopImmediatePropagation(); }, { capture: true });
    // the package's listener: the shortcut, and sending the queue at start-up and when the browser is back online. Registered after ours, before every game listener.
    return this.shared.installShortcut();
  }

  private env(): ReportEnv {
    const w = this.win;
    const b = typeof __GEN_BUILD__ === 'undefined' ? null : __GEN_BUILD__;
    return {
      href: w.location.href, innerWidth: w.innerWidth, innerHeight: w.innerHeight, devicePixelRatio: w.devicePixelRatio || 1,
      screenWidth: w.screen.width, screenHeight: w.screen.height,
      build: b === null ? null : { id: b.id, gitSha: b.gitSha, dirty: b.dirty },
    };
  }

  /**
   * The package's capture hook, called in the key event: everything that reads the live game happens here, before the first await. The 3D frame is drawn and read, the page is copied,
   * the facts, console and frame rate are noted, and the sim is paused on the tick it reports.
   */
  private async capture(): Promise<Screenshot> {
    this.busy = true;
    const now = new Date();
    const app = this.deps.getApp();
    let facts: ReportFacts | null = null;
    try { facts = app?.reportFacts() ?? null; } catch (e) { this.console.record('error', `issue reporter facts: ${e instanceof Error ? e.message : String(e)}`); }
    try { app?.renderNow?.(); } catch { /* a view that cannot draw now (context lost) is captured as it is */ }
    const cap = (this.deps.capturePage ?? startCapture)(this.doc, this.win);
    const consoleEntries = this.console.entries;
    const fps = this.frames.summary(performance.now());
    const gate = new PauseGate(pauseHostFor(app));
    this.gate = gate;
    let sim: SimReportState | null;
    let shot;
    try {
      [sim, shot] = await Promise.all([gate.begin(), cap.done]);
    } catch (e) {
      gate.end();
      this.gate = null;
      throw e;
    }
    this.moment = { now, facts, sim, console: consoleEntries, fps, capture: { width: cap.width, height: cap.height, webgl: shot.webgl, dom: shot.dom, problem: shot.problem } };
    return { png: await canvasPng(shot.canvas), width: shot.canvas.width, height: shot.canvas.height };
  }

  /** context.json: the same moment as the screenshot. The report's kind, category and notes are in report.json and notes.md, so the old `report` block is not repeated here. */
  private context(): Record<string, unknown> {
    const m = this.moment ?? { now: new Date(), facts: null, sim: null, console: this.console.entries, fps: this.frames.summary(performance.now()), capture: { width: 0, height: 0, webgl: false, dom: 'none' as const, problem: 'no capture' } };
    const full = buildContext({
      now: m.now, env: this.env(), facts: m.facts, sim: m.sim, console: m.console, fps: m.fps, capture: m.capture,
      report: { tags: [], notes: '', annotations: 0 }, previousSession: this.deps.previousSession?.() ?? null,
    });
    const { report: _report, ...rest } = full;
    return rest;
  }

  /** commands.json: the sim's command log, present exactly when a sim ran. It replays to the world hash the context names. */
  private extras(): Record<string, string> {
    const log = commandLogOf(this.moment?.sim ?? null);
    return log === null ? {} : { 'commands.json': JSON.stringify({ schema: 'gen.report-commands/1', tick: this.moment?.sim?.tick ?? null, commands: log }) };
  }

  /**
   * A report the game files itself (the WebGL context was lost, the last page ended badly): the same bundle with no dialog, and the game is paused only for as long as its state
   * takes to read. Only a private build does this: a public build sends nothing the player did not choose to send
   * (content/help/u2050/about.md, "Privacy"). A build without upload settings files nothing either. Sent, or queued when the drop box does not answer. Never throws.
   */
  async auto(notes: string, tags: readonly ReportTag[]): Promise<boolean> {
    const up = uploadConfig(this.config);
    if (publicBuild() || up === null || this.busy || automatedSession(this.win)) return false;
    try {
      const shot = await this.capture();
      this.gate?.end();
      this.gate = null;
      const category = tags.includes('crash') ? 'crash' : (tags[0] ?? REPORT_CATEGORIES[0]!.id);
      const { zip } = buildBundle({ config: this.config, submission: { kind: 'bug', category, notes, email: '', screenshot: shot.png, annotated: null }, context: this.context(), extras: this.extras() });
      const envelope = await sealEnvelope(zip, up.publicKey, up.keyId);
      const r = await sendEnvelope(up, envelope, this.deps.shared ?? {});
      if (r.kind === 'retry') await this.outbox.enqueue(envelope, r.message, r.retryAfterSec);
      const taken = r.kind === 'sent' || r.kind === 'retry';
      if (taken) this.submitted();
      return taken;
    } catch (e) {
      this.console.record('error', `automatic report: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      this.closed();
    }
  }

  /** The dialog has closed: the game resumes, unless it was paused before. */
  private closed(): void {
    this.gate?.end();
    this.gate = null;
    this.moment = null;
    this.busy = false;
  }

  private submitted(): void {
    try { this.deps.onSubmitted?.(); } catch { /* a recorder that cannot note it does not fail the report */ }
  }
}

let installed: GameReporter | null = null;

/** Files a report with no dialog, where the reporter is installed (nowhere in a test of the App). */
export const autoReport = (notes: string, tags: readonly ReportTag[]): Promise<boolean> => installed?.auto(notes, tags) ?? Promise.resolve(false);

/** The console errors and warnings kept since the page started. Kept in every build, with or without upload settings; nothing is sent by reading them. */
export const appLog = (): ConsoleEntry[] => installed?.console.entries ?? [];

/** Installs the reporter once. `getApp` is asked at each report, so it may start returning an App after the door. */
export function installReporter(deps: ReporterDeps): GameReporter {
  if (installed !== null) return installed;
  installed = new GameReporter(deps);
  installed.install();
  return installed;
}
