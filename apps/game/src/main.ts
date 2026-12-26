// Entry: builds the app and starts it from the URL (plan 11.1).
//   (bare URL)    the front door (frontDoor/): two cards; no App, worker, game data or 3D scene exists until one is chosen
//   ?game=2050&editor=new|seed:<n>|core:<slug>|mine:<id>|draft:<uuid>  the map editor (editor/route.ts)
//   ?speedtest    the speed test link: rewritten to its fixed 2050 match, which times itself and shows the results (speedtest/, docs/client/speed-test.md)
//   ?game=zh|2050 skip the door. Every parameter below implies game=zh; `?fixture=skirmish|gla` runs as before with no door
//   (none)        with ?game=zh: fixture ruleset with the sim's stand-in parts and stand-in art
//   ?dev-data=1   Zero Hour data from the dev endpoint: real rules, real art (fixture units borrow the art of the units they imitate)
//   ?fixture=1    with dev-data: keep the fixture ruleset, but draw real art
//   ?scenario=<id> run a scenario file at full speed and show its expectations and hash
//   Look milestone QA: ?bench=look  ?res=WxH  ?lod=low|medium|high  ?look=-id,...  ?freeze=<tick>  ?cam=game|overview|top|startN  ?ui=html|wnd  ?ui-scale=fit|stretch (packages/client/src/look/params.ts)
import { installFlight, flight } from './flight';
import { doorUrl, routeOf, rememberGame } from './frontDoor/route';
import { resizeState } from './debug/qaResize';
import { contextHooks } from './debug/qaContext';
import { perfHooks } from './debug/qaPerf';
import { debugHooks } from './debug/qaDebug';
import { coreDownloadWanted } from './content/coreWanted';
import { loadDownloadChoice } from './content/downloadChoice';
import { loadTermsAccepted } from './termsAccepted';
import { autoReport, installReporter } from './report/reporter';
import { installDevChrome } from './ui/devChrome';
import { installFullscreenKey } from './ui/fullscreen';
import { bootGate } from './boot/bootGate';
import { goOnAnyway, has3d, lacksMouse, wentOnAnyway } from './boot/needs';
import { speedTestRequested, speedTestSearch } from './speedtest/plan';
import type { ReporterApp } from './report/facts';
import type { Route } from './frontDoor/route';

// Asked before the flight recorder watches contexts, on a page that is going to draw in 3D: this one is thrown away at once and is not a loss.
const noGraphics = (speedTestRequested(location.search) || routeOf(location.search).kind === 'game') && !has3d(document);
// The flight recorder (render/flight): first, so it sees every canvas and WebGL context the page makes. The production build carries it.
installFlight();
const root = document.getElementById('app');
if (!root) throw new Error('#app missing');
// before anything reads the address: `?speedtest` alone becomes the match it measures
const speedTest = speedTestRequested(location.search);
if (speedTest) history.replaceState(null, '', speedTestSearch(location.search));
const search = location.search;
const navigate = (url: string): void => location.assign(url);
const route: Route = routeOf(search);
// the page's splash (index.html) holds the shell music until a real screen is drawn; a screen that never comes (a bare `?map=` start) lets go after the game is ready
bootGate.begin();
// a boot that fails must show its failure, not sit behind the splash
for (const ev of ['error', 'unhandledrejection']) window.addEventListener(ev, () => bootGate.shellVisible());
installDevChrome(search);

// The in-game issue reporter (Cmd+Ctrl+B / Ctrl+Alt+B): installed before any UI exists, so its key listener runs first on every screen, the front door included.
let reportedApp: ReporterApp | null = null;
installReporter({ getApp: () => reportedApp, onSubmitted: () => flight()?.reportSent(), previousSession: () => flight()?.attachPrevious() ?? null });
// An earlier page of this browser that ended without a clean close (a tab crash, a killed browser) reports itself from its saved flight record, once this page is up.
// Private builds only (report/reporter.ts `auto`): in a public build the record waits and goes with the next report the player sends.
window.setTimeout(() => {
  const f = flight();
  if (f === null || !f.previousWasRunning || f.pendingPrevious() === null) return;
  void autoReport('Automatic report: the previous page ended without a clean close (a tab crash or a killed browser), or lost its WebGL context and closed before reporting. Its flight record is in previousSession.', ['graphics', 'crash']);
}, 12_000);
// One full-screen key for every page and both games: Alt+Enter (Option+Enter on a Mac). After the reporter, which must see keys first.
installFullscreenKey();

/** The door is a plain DOM screen: the App bundle (Babylon, workers, data) is imported only on a game route, so none of it exists while the door is up. */
async function bootGame(host: HTMLElement, r: Extract<Route, { kind: 'game' }>) {
  const preview = r.game === '2050';
  bootGate.progress('Loading the engine');
  // a player who chose to download everything (content/downloadChoice.ts) has the rest coming in the background from here on (content/coreDownload.ts). Anyone else is asked on the menu, once
  // the terms are accepted. Not on the editor or a direct match start, which are not the player sitting down to play from the menu.
  if (preview && coreDownloadWanted(search, { choice: loadDownloadChoice(), terms: loadTermsAccepted() })) void import('./content/coreBoot').then((m) => m.startCoreDownload()).catch((e) => console.warn('the core download did not start', e));
  // one wave of requests: the game chunk (with Babylon) and the change-game hook do not depend on each other
  const [{ App }, { installChangeGame }] = await Promise.all([import('./app'), import('./frontDoor/changeGame')]);
  bootGate.progress(preview ? 'Preparing the menu' : 'Starting');
  // the 2050 preview never asks the Zero Hour data endpoint anything, not even the "is dev data here" probe
  let app: InstanceType<typeof App>;
  try { app = new App(host, { probeDev: !preview }); } catch (e) {
    // the browser said it had 3D graphics and then would not give the game any (a blocked graphics driver, too many 3D pages open)
    if (e instanceof Error && /webgl/i.test(e.message)) { console.error(e); await stopPage('graphics'); return null; }
    throw e;
  }
  reportedApp = app;
  installChangeGame({ search, navigate, always: preview });
  const params = new URLSearchParams(search);
  const ready = (params.has('editor') ? import('./editor/route').then((m) => m.startEditor(app, params)) : preview ? import('./games/placeholder2050').then((m) => m.start2050(app, params)) : app.start(params)).catch((e) => { console.error(e); bootGate.shellVisible(); });
  // load timing for QA: performance.getEntriesByName('gen:ready')[0].startTime is milliseconds from navigation start to a started game
  void ready.then(() => performance.mark('gen:ready'));
  // a page reloaded because its WebGL context kept being lost puts the saved game back (save/contextResume.ts)
  void ready.then(() => import('./save/contextResume').then((m) => m.resumeAfterReload(app))).catch((e) => console.error(e));
  // a start with no shell screen (`?map=`, scenarios) never says "a screen is up": the splash and the music hold end a moment after the game is ready
  void ready.then(() => setTimeout(() => bootGate.shellVisible(), 2000));
  return { app, ready };
}

/** Says why the game cannot be played here, in its place. Resolves only if the player goes on anyway, which is offered for a missing mouse; the splash is still under the page then. */
async function stopPage(why: 'graphics' | 'mouse'): Promise<void> {
  const { showStop } = await import('./boot/stopPage');
  if (why === 'graphics') bootGate.shellVisible();
  await showStop(document.body, why, { back: () => navigate(doorUrl(search)), reload: () => location.reload() });
}

if (route.kind === 'door') {
  const { mountFrontDoor } = await import('./frontDoor/frontDoor');
  mountFrontDoor(root, { search, navigate });
  bootGate.shellVisible();
}
// an explicit ?game= link is a choice too: it is what "Continue" offers next time (old QA links imply a game but do not change the remembered one)
if (!speedTest && route.kind === 'game' && route.explicit && route.game !== 'fixture') rememberGame(route.game);
// the game needs 3D graphics, and a mouse and keyboard: said before any of it is fetched. The mouse is not asked for by the speed test (it plays itself) or on a `qa=` page
if (noGraphics) await stopPage('graphics');
else if (route.kind === 'game' && !speedTest && !new URLSearchParams(search).has('qa') && lacksMouse(window) && !wentOnAnyway()) { await stopPage('mouse'); goOnAnyway(); }
// the speed test boots the game only after its Start click
const speedTestUi = speedTest ? await import('./speedtest/run') : null;
const speedTestScreen = await speedTestUi?.startScreen();
const booted = route.kind === 'game' ? await bootGame(root, route) : null;
if (speedTestUi !== null && speedTestScreen !== undefined && booted !== null) void speedTestUi.runSpeedTest(speedTestScreen, booted.app, booted.ready);

// Hooks for browser QA (dev server only).
if (import.meta.env.DEV && booted !== null) {
  const { app, ready } = booted;
  (window as unknown as { __game: unknown }).__game = {
    app,
    ready,
    selected: () => [...app.selected],
    screenOf: (id: number) => app.pickables().find((p) => p.id === id) ?? null,
    objects: () => [...app.client.store.cur.values()].map((p) => ({ id: p.id, owner: p.owner, template: p.template, x: p.x, y: p.y, health: p.health, dead: p.dead })),
    stats: () => ({ tick: app.client.store.tick, ...app.client.stats }),
    errors: () => [...app.client.errors],
    // Milestone 6 QA hooks
    players: () => app.client.store.players,
    shroud: () => app.client.store.shroud === null ? null : { cellsX: app.client.store.shroud.cellsX, cellsY: app.client.store.shroud.cellsY, rev: app.client.store.shroudRev },
    unitLayer: () => (app as unknown as { units: { stats(): unknown } | null }).units?.stats() ?? null,
    minimapMarks: () => app.minimap.lastMarks,
    cues: () => [...app.cueLog],
    audio: () => ({ ...app.audio.report(), muted: app.audio.muted, log: [...app.audio.log] }),
    music: () => app.audio.musicReport(),
    outcome: () => app.lastOutcome,
    /** Money, health and `debug.damage` for tests that need to read or change the match (AGENTS.md, Dev QA surface). */
    debug: debugHooks(app),
    killStructures: (player: number) => app.client.qaKillStructures(player),
    reveal: () => app.client.command({ type: 'debug.reveal', player: 1, to: 1 }),
    debugCommand: (c: unknown) => app.client.command(c as never),
    selectIds: (ids: number[]) => { app.selected.clear(); for (const id of ids) app.selected.add(id); },
    centerOn: (x: number, y: number) => app.centerCamera(x, y),
    /** The opacity of an enemy dome's surface (render/shieldStyle.ts DOME_OPACITY), set like domeSeeThrough. */
    domeOpacity: (v?: number) => {
      const layer = (app as unknown as { shroud: { domeOpacity: number } | null }).shroud;
      if (layer !== null && v !== undefined) layer.domeOpacity = Math.max(0, Math.min(1, v));
      return layer?.domeOpacity ?? null;
    },
    /** How much of the ground shows through an enemy's dome (render/shieldStyle.ts DOME_SEE_THROUGH), set in place so strengths compare on one frozen frame; returns the value now drawn. */
    domeSeeThrough: (v?: number) => {
      const layer = (app as unknown as { shroud: { domeSeeThrough: number } | null }).shroud;
      if (layer !== null && v !== undefined) layer.domeSeeThrough = Math.max(0, Math.min(1, v));
      return layer?.domeSeeThrough ?? null;
    },
    /** Pauses (true) or resumes (false) the sim, for look comparisons on a still world. */
    simPause: (on: boolean) => (on ? app.client.pause() : app.client.resume()),
    recallGroup: (n: number) => app.recallGroup(n),
    // Milestone 6b QA hooks
    powerUi: () => ({ shortcuts: app.powerUiState().shortcuts, promotion: app.powerUiState().promotion, timers: app.powerUiState().timers, ring: app.powerUiState().ring }),
    armPower: (command: string, power: string, radius: number, selection: number[]) => app.armPower(command, power, radius, selection),
    groups: () => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, [...app.groups.members(n)]]),
    // GLA milestone QA hooks
    gla: () => app.glaState(),
    // FI-5f UI: Fray's field orders (Tow, Set down, kits) and the tags over wrecks in tow
    field: () => app.fieldState(),
    // Look milestone QA hooks (docs/plans/milestone-look.md 7 and 8): pixel probes, frame capture, the look report and the bench
    probe: (points: { x: number; y: number }[]) => app.qa.probe(points),
    capture: () => app.qa.capture(),
    look: () => app.qa.look(),
    /** `?bench=look` returns the run it started; otherwise it measures the scene as it is (30 s by default). */
    bench: (opts?: { seconds?: number; warmupSeconds?: number }) => (app.benchResult !== null && opts === undefined ? app.benchResult : app.qa.bench(opts)),
    /** Runs the sim to a tick at full speed and pauses there (the `?freeze=` mechanism, callable after the game has started). */
    freezeAt: (tick: number, warm?: number) => app.client.freezeAt(tick, warm),
    /** Live-resize QA (scripts/resize-check.mjs): the measurements asserted after each window step. */
    resizeState: () => resizeState(app),
    uiHost: () => app.uiHost.report(),
    shellEvent: (name: string) => app.uiHost.shellEvent(name),
    /** WebGL context-loss QA (scripts/context-loss-check.mjs). */
    ctx: contextHooks(app),
    /** Frame cost QA (a heavy battle, the knobs of the costly parts, the measurement). */
    perf: perfHooks(app),
    /** 2050 Argent (docs/components/mesh.md): the Mesh the worker told, what the ground overlay and the minimap draw of it, and how many health bars wear the Mesh mark. */
    mesh: () => ({
      marks: app.client.mesh,
      ground: (app as unknown as { meshOverlay: { shown: unknown } }).meshOverlay.shown,
      minimap: app.minimap.lastMesh,
      barMarks: (app as unknown as { units: { stats(): { meshMarks: number } } | null }).units?.stats().meshMarks ?? null,
    }),
    /** 2050 open map (docs/plans/base-shield.md): the shields the worker told, the obscured objects, what the shroud pass and the minimap draw of them, and the label at the pointer. */
    shields: () => {
      const shroud = (app as unknown as { shroud: { openMap: boolean; openShields: number } | null }).shroud;
      const cursor = document.getElementById('gla-cursor');
      return {
        marks: app.client.shields,
        obscured: [...app.client.store.cur.values()].filter((p) => p.obscured === true).map((p) => ({ id: p.id, owner: p.owner, template: p.template, x: p.x, y: p.y })),
        pass: shroud === null ? null : { open: shroud.openMap, rims: shroud.openShields },
        minimapRims: app.minimap.lastShields,
        cursor: cursor === null || cursor.hidden ? null : cursor.textContent,
      };
    },
  };
}
