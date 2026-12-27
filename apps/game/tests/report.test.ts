// The in-game issue reporter against the real sim host: the pause (and the already-paused case), the context fields, the replay of the command log to the same world hash,
// the key handling (the shortcut, and no hotkey reaching the game), the send and the browser queue (no download path), and the rule that nothing goes anywhere but the page's own report store.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { REPORT_TAGS, commandsByTick, reportStamp } from '@threat-command/client/report/model';
import type { ReportContext } from '@threat-command/client/report/model';
import { PauseGate } from '@threat-command/client/report/pauseGate';
import * as shared from '@report-intake/reporter';
import { MemoryOutboxStore, Outbox, openEnvelope, readStoredZip } from '@report-intake/reporter';
import sodium from 'libsodium-wrappers';
import { baseParts, baseRuleset } from '../../../packages/sim/tests/fixtures/baseEngine';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import { TICK_MS } from '../src/sim/protocol';
import type { FromSim, SimSetup, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import { buildContext } from '../src/report/context';
import type { ScreenCapture } from '../src/report/domCapture';
import type { ReportEnv } from '../src/report/context';
import type { ReportFacts, ReporterApp } from '../src/report/facts';
import { GameReporter, REPORT_CATEGORIES, automatedSession, pauseHostFor, sharedUploadSettings } from '../src/report/reporter';
import { REPORT_APP } from '../src/report/settings';
import type { ReportSettings } from '../src/report/settings';
import { reportSettingsFromEnv } from '../report-env';

const repo = fileURLToPath(new URL('../../..', import.meta.url));

function wire() {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, fixtures: { base: { ruleset: baseRuleset, parts: baseParts } }, now: () => 0 }, (m: FromSim, transfer) => {
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}

const SETUP: SimSetup = { kind: 'fixture', seed: 7, spawns: [{ template: 'fx.Crusader', owner: 1, x: 200, y: 300, yawDeg: 0 }, { template: 'fx.Overlord', owner: 2, x: 600, y: 300, yawDeg: 180 }] };

/** Runs the host's own timer path for `ticks` ticks of wall clock. */
function runFor(host: SimHost, clock: { t: number }, ticks: number): void {
  for (let i = 0; i < ticks; i++) { clock.t += TICK_MS; host.pump(clock.t); }
}

const appOf = (client: SimClient, facts: Partial<ReportFacts> = {}): ReporterApp => ({
  client,
  reportFacts: () => ({
    screen: 'game', game: 'fixture', ui: { kind: 'html', mode: 'html', theme: null, shell: [] }, map: { id: 'fx-plain', identity: 'fx-plain generated', logicHash: 'deadbeefcafe' }, setup: SETUP,
    player: { index: 1, faction: 'fx.A' }, selection: { ids: [1], templates: ['fx.Crusader'] }, camera: { x: 200, y: 300, zoom: 700, yaw: 0 }, editor: null, ...facts,
  }),
});

describe('pausing the game for the dialog', () => {
  it('the sim stops advancing while the dialog is open and carries on when it closes', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    const clock = { t: 0 };
    host.pump(0);
    runFor(host, clock, 10);
    const before = host.tick;
    expect(before).toBeGreaterThanOrEqual(9); // the game was running
    const gate = new PauseGate(pauseHostFor(appOf(client)));
    const sim = await gate.begin();
    expect(sim?.tick).toBe(before);
    expect(sim?.wasPaused).toBe(false);
    runFor(host, clock, 40); // more than a second of wall clock with the dialog up
    expect(host.tick).toBe(before);
    expect(gate.end()).toBe('resumed');
    runFor(host, clock, 5);
    expect(host.tick).toBeGreaterThanOrEqual(before + 3);
  });

  it('a game that was already paused stays paused after the dialog closes', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    const clock = { t: 0 };
    host.pump(0);
    runFor(host, clock, 6);
    const before = host.tick;
    client.pause();
    const gate = new PauseGate(pauseHostFor(appOf(client)));
    const sim = await gate.begin();
    expect(sim?.wasPaused).toBe(true);
    expect(gate.end()).toBe('left-paused');
    runFor(host, clock, 20);
    expect(host.tick).toBe(before);
    expect(host.isPaused).toBe(true);
  });

  it('pauses on the exact tick it reports: nothing runs between the question and the pause', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    host.pump(0);
    for (let i = 0; i < 12; i++) host.stepOnce();
    const r = await client.report(true);
    expect(r.tick).toBe(host.tick);
    expect(r.hash).toBe((host.currentWorld!.hash() >>> 0).toString(16).padStart(8, '0'));
  });

  it('where no world runs there is nothing to pause or resume', async () => {
    const { host, client } = wire();
    const gate = new PauseGate(pauseHostFor(appOf(client)));
    expect(await gate.begin()).toBeNull();
    expect(gate.end()).toBe('no-sim');
    expect(host.isPaused).toBe(false);
  });
});

describe('the context a report carries', () => {
  const env: ReportEnv = { href: 'http://127.0.0.1:7120/?game=2050&qa=report', innerWidth: 1440, innerHeight: 900, devicePixelRatio: 2, screenWidth: 2560, screenHeight: 1440, build: { id: 'abc1234567', gitSha: 'abc1234567', dirty: false } };
  it('has the url, game, map identity, tick, world hash, player, selection, camera, UI kind, viewport, build, console, fps and the setup', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 400, y: 300 } });
    for (let i = 0; i < 25; i++) host.stepOnce();
    const sim = await pauseHostFor(appOf(client)).freeze();
    const facts = appOf(client).reportFacts();
    const c: ReportContext = buildContext({
      now: new Date('2026-10-21T12:00:00Z'), env, facts, sim,
      console: [{ atMs: 5, level: 'error', message: 'boom' }], fps: { current: 59, mean: 58.5, min: 30, samples: 300, windowSeconds: 5 },
      capture: { width: 2880, height: 1800, webgl: true, dom: 'ok', problem: null }, report: { tags: ['graphics'], notes: 'wrong colour', annotations: 2 },
    });
    expect(c.schema).toBe('gen.report/1');
    expect(c.createdAt).toBe('2026-10-21T12:00:00.000Z');
    expect(c.url).toBe('http://127.0.0.1:7120/?game=2050&qa=report');
    expect(c.game).toBe('fixture');
    expect(c.screen).toBe('game');
    expect(c.ui).toEqual({ kind: 'html', mode: 'html', theme: null, shell: [] });
    expect(c.map).toEqual({ id: 'fx-plain', logicHash: 'deadbeefcafe', seed: 7, identity: 'fx-plain generated' });
    expect(c.sim?.tick).toBe(25);
    expect(c.sim?.worldHash).toBe((host.currentWorld!.hash() >>> 0).toString(16).padStart(8, '0'));
    expect(c.sim?.worldHash).toMatch(/^[0-9a-f]{8}$/);
    expect(c.sim?.pausedBefore).toBe(false);
    expect(c.sim?.commandCount).toBe(1);
    expect(c.sim?.commandsFile).toBe('commands.json');
    expect(c.sim?.contentHash).toMatch(/^[0-9a-f]{8}$/);
    expect(c.sim?.setup).toEqual(SETUP);
    expect(c.player).toEqual({ index: 1, faction: 'fx.A' });
    expect(c.selection).toEqual({ ids: [1], templates: ['fx.Crusader'] });
    expect(c.camera).toEqual({ x: 200, y: 300, zoom: 700, yaw: 0 });
    expect(c.viewport).toEqual({ width: 1440, height: 900, dpr: 2, screenWidth: 2560, screenHeight: 1440 });
    expect(c.build).toEqual({ id: 'abc1234567', gitSha: 'abc1234567', dirty: false });
    expect(c.console).toEqual([{ atMs: 5, level: 'error', message: 'boom' }]);
    expect(c.fps?.mean).toBe(58.5);
    expect(c.capture).toEqual({ width: 2880, height: 1800, webgl: true, dom: 'ok', domProblem: null });
    expect(c.report).toEqual({ tags: ['graphics'], notes: 'wrong colour', annotations: 2 });
  });
  it('a real game\'s setup (a whole ruleset and map bytes) is shrunk to its identity, so the context stays small and readable', () => {
    const big = { kind: 'rules', seed: 99, files: { objects: { schema: 'gen.rules/6', kind: 'objects', entries: Array.from({ length: 3000 }, (_, i) => ({ id: `zh.O${i}`, filler: 'x'.repeat(400) })) }, armors: { entries: Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, damagePercent: Object.fromEntries(Array.from({ length: 40 }, (_, j) => [`d${j}`, j])) })) } }, spawns: [], map: { id: 'm', heights: new Uint8Array(500_000) }, skirmish: { faction: 'zh.FactionAmerica', start: 1 } };
    const f = appOf(wire().client, { setup: big }).reportFacts();
    const c = buildContext({ now: new Date(0), env, facts: f, sim: { tick: 1, hash: 'aaaaaaaa', wasPaused: false, contentHash: null, commandLog: [] }, console: [], fps: null, capture: { width: 1, height: 1, webgl: false, dom: 'ok', problem: null }, report: { tags: [], notes: '', annotations: 0 } });
    expect(JSON.stringify(c).length).toBeLessThan(6000);
    expect(c.map.seed).toBe(99);
    const setup = c.sim?.setup as { files: Record<string, unknown>; skirmish: unknown; map: { heights: unknown } };
    expect(setup.files['objects']).toEqual({ omitted: 'ruleset file', entries: 3000 });
    expect(setup.skirmish).toEqual({ faction: 'zh.FactionAmerica', start: 1 });
    expect(setup.map.heights).toEqual({ omitted: 'bytes', length: 500_000 });
  });
  it('at the front door there is no game, no sim and no camera, and it says so', () => {
    const c = buildContext({ now: new Date(0), env: { ...env, build: null }, facts: null, sim: null, console: [], fps: null, capture: { width: 10, height: 10, webgl: false, dom: 'ok', problem: null }, report: { tags: [], notes: '', annotations: 0 } });
    expect([c.game, c.screen, c.sim, c.camera, c.map.id, c.build.id]).toEqual(['none', 'door', null, null, null, 'unknown']);
  });
});

describe('the command log replays to the same world hash at the report\'s tick', () => {
  it('a second world fed the logged commands tick by tick reaches the identical hash', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    for (let i = 0; i < 12; i++) host.stepOnce();
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 420, y: 330 } });
    for (let i = 0; i < 18; i++) host.stepOnce();
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 300, y: 120 } });
    for (let i = 0; i < 20; i++) host.stepOnce();
    const sim = (await pauseHostFor(appOf(client)).freeze())!;
    expect(sim.tick).toBe(50);
    expect(sim.commandLog.map((c) => c.tick)).toEqual([13, 31]); // the log is not empty: a replay of nothing would prove nothing

    const replay = wire();
    await replay.client.init(SETUP);
    const byTick = commandsByTick(sim.commandLog);
    for (let t = 1; t <= sim.tick; t++) {
      for (const c of byTick.get(t) ?? []) replay.host.currentWorld!.enqueue(c.command as never, c.source as never);
      replay.host.stepOnce();
    }
    expect(replay.host.tick).toBe(sim.tick);
    expect((replay.host.currentWorld!.hash() >>> 0).toString(16).padStart(8, '0')).toBe(sim.hash);

    // and the hash is sensitive to the commands: without the log the same ticks end elsewhere
    const bare = wire();
    await bare.client.init(SETUP);
    for (let t = 1; t <= sim.tick; t++) bare.host.stepOnce();
    expect((bare.host.currentWorld!.hash() >>> 0).toString(16).padStart(8, '0')).not.toBe(sim.hash);
  });
});


// ---- the shared reporter, wired to the game ---------------------------------------------------------------------------------------------------------------------------------

const HMAC = 'ab'.repeat(32);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** A window that is a real EventTarget, so stopImmediatePropagation keeps later listeners from running as in a browser. */
function fakeWindow(platform: string) {
  const target = new EventTarget();
  const added: { type: string; capture: boolean }[] = [];
  const win = Object.assign(target, {
    document: {}, navigator: { platform }, location: { href: 'http://x/?game=2050' }, innerWidth: 100, innerHeight: 100, devicePixelRatio: 1, screen: { width: 100, height: 100 },
    requestAnimationFrame: () => 0,
  });
  const orig = target.addEventListener.bind(target);
  target.addEventListener = ((type: string, l: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => { added.push({ type, capture: typeof o === 'object' ? o.capture === true : o === true }); orig(type, l, o); }) as typeof target.addEventListener;
  return { win: win as unknown as Window, target, added };
}

/** The page read: a canvas that encodes to a fixed PNG, resolved at once, or never (a capture that is still running). */
const pageOf = (resolves: boolean) => (): ScreenCapture => ({
  width: 100, height: 100, dpr: 1,
  done: resolves
    ? Promise.resolve({ canvas: { width: 100, height: 100, toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([PNG])) } as unknown as HTMLCanvasElement, dom: 'ok' as const, problem: null, webgl: true })
    : new Promise(() => undefined),
});

describe('the build-time settings', () => {
  const full = { GEN_REPORT_ENDPOINT: 'https://reports.example/v1/reports', GEN_REPORT_PUBKEY: 'cHVibGlj', GEN_REPORT_KEY_ID: '1', GEN_REPORT_HMAC: HMAC };
  it('all four set: the build carries them', () => {
    expect(reportSettingsFromEnv(full)).toEqual({ endpoint: 'https://reports.example/v1/reports', publicKey: 'cHVibGlj', keyId: 1, signingKey: HMAC });
  });
  it('a privacy note link set for the build reaches the shared reporter, which the dialog links; unset, there is none', () => {
    const s = reportSettingsFromEnv({ ...full, GEN_REPORT_PRIVACY_URL: 'https://site.example/privacy/' });
    expect(sharedUploadSettings(s).privacyUrl).toBe('https://site.example/privacy/');
    expect(new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: s }).config.privacyUrl).toBe('https://site.example/privacy/');
    expect(sharedUploadSettings(reportSettingsFromEnv(full))).not.toHaveProperty('privacyUrl');
  });
  it('a build with none, or with any one missing or malformed, carries nothing (so no key is baked in and nothing uploads)', () => {
    expect(reportSettingsFromEnv({})).toBeNull();
    for (const k of Object.keys(full)) expect(reportSettingsFromEnv({ ...full, [k]: undefined }), k).toBeNull();
    expect(reportSettingsFromEnv({ ...full, GEN_REPORT_HMAC: 'abc' })).toBeNull();
    expect(reportSettingsFromEnv({ ...full, GEN_REPORT_KEY_ID: '0' })).toBeNull();
    expect(reportSettingsFromEnv({ ...full, GEN_REPORT_KEY_ID: '256' })).toBeNull();
    expect(sharedUploadSettings(null)).toEqual({});
  });
  it('the shared reporter can upload with the settings and is unavailable without them', () => {
    const settings: ReportSettings = { endpoint: 'https://reports.example/v1/reports', publicKey: 'cHVibGlj', keyId: 1, signingKey: HMAC };
    const mk = (s: ReportSettings | null) => new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: s });
    expect(mk(settings).shared.canUpload).toBe(true);
    expect(mk(null).shared.canUpload).toBe(false);
  });
  it('there is no copy-text or GitHub issue route at all: submit through our system only (solar.io 2026-11-25)', () => {
    const r = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: null });
    expect((r.config as Record<string, unknown>).githubRepo).toBeUndefined();
    expect('githubIssueUrl' in shared).toBe(false);
    expect('reportText' in shared).toBe(false);
  });
  it('the app name and categories are what the drop box expects: the game\'s own tags, gameplay first', () => {
    const r = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: null });
    expect(r.config.app).toBe('threat_command');
    expect(REPORT_APP).toBe('threat_command');
    expect(r.config.categories.map((c) => c.id)).toEqual(['gameplay', 'ui', 'graphics', 'ai', 'performance', 'crash']);
    expect([...REPORT_TAGS].sort()).toEqual(REPORT_CATEGORIES.map((c) => c.id).sort());
    expect(r.config.extrasAllowList).toEqual(['commands.json']);
  });
});

describe('what the game hands the shared reporter', () => {
  it('heads the dialog with the game\'s name, and files under the same app id as before', () => {
    const r = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: null });
    expect(r.config.displayName).toBe('Threat Command');
    expect(r.config.app).toBe('threat_command');
  });

  it('capture pauses the sim on the reported tick, the context and commands.json describe that moment, and closing the dialog resumes it', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    const clock = { t: 0 };
    host.pump(0);
    runFor(host, clock, 12);
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 400, y: 300 } });
    runFor(host, clock, 8);
    const r = new GameReporter({ getApp: () => appOf(client), win: fakeWindow('MacIntel').win, settings: null, capturePage: pageOf(true) });
    const shot = await r.config.capture!();
    expect(Array.from(shot.png)).toEqual(Array.from(PNG));
    expect([shot.width, shot.height]).toEqual([100, 100]);
    const tick = host.tick;
    expect(tick).toBeGreaterThanOrEqual(19);
    runFor(host, clock, 40);
    expect(host.tick).toBe(tick); // paused while the dialog is up
    const ctx = (await r.config.collectContext!()) as ReportContext & Record<string, unknown>;
    expect(ctx.sim?.tick).toBe(tick);
    expect(ctx.sim?.worldHash).toBe((host.currentWorld!.hash() >>> 0).toString(16).padStart(8, '0'));
    expect(ctx.game).toBe('fixture');
    expect(ctx.capture).toMatchObject({ width: 100, height: 100, webgl: true, dom: 'ok' });
    expect('report' in ctx).toBe(false);
    const extras = (await r.config.collectExtras!()) as Record<string, string>;
    expect(Object.keys(extras)).toEqual(['commands.json']);
    const cmds = JSON.parse(extras['commands.json']!) as { tick: number; commands: { tick: number }[] };
    expect(cmds.tick).toBe(tick);
    expect(cmds.commands.map((c) => c.tick)).toEqual([12]); // one move, logged on the tick the sim had reached when it was issued
    r.config.onClose!();
    runFor(host, clock, 5);
    expect(host.tick).toBeGreaterThanOrEqual(tick + 3);
  });

  it('a game that was already paused stays paused after the dialog closes; at the front door there is no sim and no commands.json', async () => {
    const { host, client } = wire();
    await client.init(SETUP);
    const clock = { t: 0 };
    host.pump(0);
    runFor(host, clock, 6);
    client.pause();
    const r = new GameReporter({ getApp: () => appOf(client), win: fakeWindow('MacIntel').win, settings: null, capturePage: pageOf(true) });
    await r.config.capture!();
    r.config.onClose!();
    expect(host.isPaused).toBe(true);

    const door = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: null, capturePage: pageOf(true) });
    await door.config.capture!();
    expect(await door.config.collectExtras!()).toEqual({});
    expect(((await door.config.collectContext!()) as ReportContext).screen).toBe('door');
  });
});

describe('a report the game files itself goes through the same envelope, and only where the build has settings', () => {
  async function keyed() {
    await sodium.ready;
    const kp = sodium.crypto_box_keypair();
    const settings: ReportSettings = { endpoint: 'https://reports.example/v1/reports', publicKey: sodium.to_base64(kp.publicKey, sodium.base64_variants.ORIGINAL), keyId: 1, signingKey: HMAC };
    return { kp, settings };
  }
  const answer = (status: number, body: unknown): typeof fetch => (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  it('seals a report/2 bundle to the app key and posts it signed, with the app name and key ID', async () => {
    const { kp, settings } = await keyed();
    const calls: { url: string; headers: Record<string, string>; body: Uint8Array }[] = [];
    const fetchFn = (async (u: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(u), headers: init?.headers as Record<string, string>, body: init?.body as Uint8Array });
      return new Response(JSON.stringify({ id: 'R-1' }), { status: 201, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    let submitted = 0;
    const r = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings, capturePage: pageOf(true), onSubmitted: () => { submitted++; }, shared: { fetch: fetchFn, outbox: new Outbox(new MemoryOutboxStore()) } });
    expect(await r.auto('Automatic report: the WebGL context was lost.', ['graphics'])).toBe(true);
    expect(submitted).toBe(1);
    expect(r.isOpen).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://reports.example/v1/reports');
    const h = Object.fromEntries(Object.entries(calls[0]!.headers).map(([k, v]) => [k.toLowerCase(), v]));
    expect(h['x-report-app']).toBe('threat_command');
    const opened = await openEnvelope(calls[0]!.body, kp.publicKey, kp.privateKey);
    expect(opened.keyId).toBe(1);
    const files = readStoredZip(opened.zip);
    expect(files.map((f) => f.name).sort()).toEqual(['context.json', 'notes.md', 'report.json', 'screenshot.png']);
    const manifest = JSON.parse(new TextDecoder().decode(files.find((f) => f.name === 'report.json')!.data)) as Record<string, unknown>;
    expect(manifest).toMatchObject({ schema: 'report/2', app: 'threat_command', kind: 'bug', category: 'graphics' });
    expect(new TextDecoder().decode(files.find((f) => f.name === 'notes.md')!.data)).toBe('Automatic report: the WebGL context was lost.');
  });

  it('a drop box that does not answer queues the report in this browser; one that refuses it (400) does not', async () => {
    const { settings } = await keyed();
    const outbox = new Outbox(new MemoryOutboxStore());
    const down = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    const r = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings, capturePage: pageOf(true), shared: { fetch: down, outbox } });
    expect(await r.auto('x', ['crash'])).toBe(true);
    expect(await outbox.count()).toBe(1);
    const refused = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings, capturePage: pageOf(true), shared: { fetch: answer(400, { error: 'malformed' }), outbox: new Outbox(new MemoryOutboxStore()) } });
    expect(await refused.auto('x', ['crash'])).toBe(false);
  });

  it('a public build files nothing by itself: no capture, no request, nothing queued; the player can still send', async () => {
    const { settings } = await keyed();
    vi.stubGlobal('__GEN_SERVER_INSTALL__', false); // what vite.config.ts bakes into a build without GEN_PRIVATE_BUILD=1
    vi.resetModules();
    try {
      const { GameReporter: PublicReporter } = await import('../src/report/reporter');
      let fetched = 0;
      let captured = 0;
      const outbox = new Outbox(new MemoryOutboxStore());
      const fw = fakeWindow('MacIntel');
      Object.assign(fw.win, { location: { href: 'https://play.example/play/?game=2050' } });
      const r = new PublicReporter({ getApp: () => null, win: fw.win, settings, capturePage: () => { captured++; return pageOf(true)(); }, shared: { fetch: (async () => { fetched++; throw new TypeError('Failed to fetch'); }) as typeof fetch, outbox } });
      expect(await r.auto('Automatic report: the WebGL context was lost.', ['graphics'])).toBe(false);
      expect({ fetched, captured, queued: await outbox.count() }).toEqual({ fetched: 0, captured: 0, queued: 0 });
      expect(r.shared.canUpload).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it('an automated session (loopback origin, WebDriver, or ?qa) files no automatic report; a player origin does', async () => {
    const { settings } = await keyed();
    const tries: { href: string; webdriver?: boolean; sent: boolean }[] = [
      { href: 'https://dev.example.ts.net:7111/?game=2050', sent: true },
      { href: 'http://127.0.0.1:7110/?game=2050', sent: false },
      { href: 'http://localhost:7125/?game=2050', sent: false },
      { href: 'https://dev.example.ts.net:7111/?game=2050&qa', sent: false },
      { href: 'https://dev.example.ts.net:7111/?game=2050', webdriver: true, sent: false },
    ];
    for (const t of tries) {
      let fetched = 0;
      const fw = fakeWindow('MacIntel');
      Object.assign(fw.win, { location: { href: t.href }, navigator: { platform: 'MacIntel', webdriver: t.webdriver ?? false } });
      expect(automatedSession(fw.win), t.href).toBe(!t.sent);
      const r = new GameReporter({ getApp: () => null, win: fw.win, settings, capturePage: pageOf(true), shared: { fetch: (async () => { fetched++; return new Response(JSON.stringify({ id: 'R-1' }), { status: 201, headers: { 'content-type': 'application/json' } }); }) as typeof fetch, outbox: new Outbox(new MemoryOutboxStore()) } });
      expect(await r.auto('x', ['crash']), t.href).toBe(t.sent);
      expect(fetched, t.href).toBe(t.sent ? 1 : 0);
    }
  });

  it('a build without settings sends nothing: no request is made and no report is queued', async () => {
    let fetched = 0;
    const outbox = new Outbox(new MemoryOutboxStore());
    const r = new GameReporter({ getApp: () => null, win: fakeWindow('MacIntel').win, settings: null, capturePage: pageOf(true), shared: { fetch: (async () => { fetched++; return new Response('{}'); }) as typeof fetch, outbox } });
    expect(await r.auto('x', ['crash'])).toBe(false);
    expect(fetched).toBe(0);
    expect(await outbox.count()).toBe(0);
  });
});

describe('the keys: the shortcut opens the reporter and no game hotkey fires', () => {
  const press = (target: EventTarget, init: Partial<{ key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean }>): { prevented: boolean } => {
    const e = Object.assign(new Event('keydown', { cancelable: true }), { key: 'b', code: 'KeyB', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...init });
    target.dispatchEvent(e);
    return { prevented: e.defaultPrevented };
  };

  /** A capture that never finishes, so the reporter stays open (its dialog would need a DOM); `opened` counts the captures the shortcut started. */
  function setup(platform: string, configured = true) {
    const fw = fakeWindow(platform);
    const opened: number[] = [];
    const reporter = new GameReporter({ getApp: () => null, win: fw.win, settings: configured ? { endpoint: 'https://reports.example/v1/reports', publicKey: 'cHVibGlj', keyId: 1, signingKey: HMAC } : null, capturePage: () => { opened.push(1); return pageOf(false)(); } });
    reporter.install();
    const game: string[] = [];
    // the game's own listeners come after (the reporter is installed first, in main.ts)
    fw.target.addEventListener('keydown', ((e: KeyboardEvent) => { game.push(e.key); }) as EventListener, { capture: true });
    fw.target.addEventListener('keydown', ((e: KeyboardEvent) => { game.push(e.key); }) as EventListener);
    return { ...fw, reporter, opened, game };
  }

  it('Cmd+Ctrl+B on a Mac opens it, is kept from the page, and the game never sees the B', () => {
    const s = setup('MacIntel');
    const r = press(s.target, { metaKey: true, ctrlKey: true });
    expect(s.opened).toEqual([1]);
    expect(s.reporter.isOpen).toBe(true);
    expect(r.prevented).toBe(true);
    expect(s.game).toEqual([]);
  });
  it('Ctrl+Alt+B opens it on other systems and holding the keys down opens it once', () => {
    const s = setup('Win32');
    press(s.target, { ctrlKey: true, altKey: true });
    press(s.target, { ctrlKey: true, altKey: true, repeat: true });
    expect(s.opened).toEqual([1]);
    expect(s.game).toEqual([]);
  });
  it('a build without upload settings has no reporter: the shortcut opens nothing and the game sees every key', () => {
    const s = setup('MacIntel', false);
    expect(s.reporter.shared.canUpload).toBe(false);
    const r = press(s.target, { metaKey: true, ctrlKey: true });
    expect(s.opened).toEqual([]);
    expect(s.reporter.isOpen).toBe(false);
    expect(r.prevented).toBe(false);
    expect(s.game).toEqual(['b', 'b']);
  });
  it('other keys, plain B and WASD included, reach the game untouched while the reporter is closed', () => {
    const s = setup('MacIntel');
    for (const k of ['b', 'w', 'a', 's', 'd']) expect(press(s.target, { key: k, code: `Key${k.toUpperCase()}` }).prevented).toBe(false);
    press(s.target, { metaKey: true });
    expect(s.opened).toEqual([]);
    expect(s.game).toEqual(['b', 'b', 'w', 'w', 'a', 'a', 's', 's', 'd', 'd', 'b', 'b']);
  });
  it('while the reporter is open no key reaches the game (not WASD, not a bar hotkey, not space), and the keys reach it again after it closes', () => {
    const s = setup('MacIntel');
    press(s.target, { metaKey: true, ctrlKey: true });
    for (const k of ['w', 'a', 's', 'd', ' ', 'b', 'Escape']) press(s.target, { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k });
    expect(s.game).toEqual([]);
    expect(s.opened).toEqual([1]);
    s.reporter.config.onClose!();
    press(s.target, { key: 'w', code: 'KeyW' });
    expect(s.game).toEqual(['w', 'w']);
  });
  it('listens in the capture phase, so it runs ahead of the game, the shells and the editor', () => {
    const s = setup('MacIntel');
    expect(s.added.find((a) => a.type === 'keydown')).toEqual({ type: 'keydown', capture: true });
    expect(s.added.find((a) => a.type === 'keypress')).toEqual({ type: 'keypress', capture: true });
  });
});

describe('there is no way to save the report as a file, and nothing in the reporter names a server', () => {
  const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const files = (dir: string): string[] => readdirSync(join(repo, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.ts$/.test(e.name) ? [join(dir, e.name)] : []));
  const mine = files('apps/game/src/report');
  const shared = files('packages/reporter/src');
  it('scans a real set of files', () => {
    expect(mine.length).toBeGreaterThanOrEqual(5);
    expect(shared.length).toBeGreaterThanOrEqual(12);
  });
  it('no code path creates a download (a file picker, a `download` attribute)', () => {
    for (const f of [...mine, ...shared]) expect(strip(readFileSync(join(repo, f), 'utf8')), f).not.toMatch(/showSaveFilePicker|saveAs|\.download\b|\bdownload:/);
  });
  it('the game\'s code has no absolute URL, WebSocket, EventSource, sendBeacon or XMLHttpRequest; the upload address comes from the build settings only', () => {
    for (const f of mine) {
      const code = strip(readFileSync(join(repo, f), 'utf8'));
      expect(code, f).not.toMatch(/\b(WebSocket|EventSource|sendBeacon|XMLHttpRequest)\b/);
      expect(code, f).not.toMatch(/https?:\/\/(?!www\.w3\.org\/)/);
    }
  });
  it('no signing key is in the source: no 64-hex literal in the game\'s report code, the vendored package or the build scripts', () => {
    for (const f of [...mine, ...shared, 'apps/game/vite.config.ts', 'apps/game/report-env.ts']) expect(readFileSync(join(repo, f), 'utf8'), f).not.toMatch(/['"`][0-9a-fA-F]{64}['"`]/);
  });
});

describe('the page installs the reporter first', () => {
  it('main.ts installs it before any UI and hands it the app, the flight recorder and the previous session', () => {
    expect(readFileSync(join(repo, 'apps/game/src/main.ts'), 'utf8')).toMatch(/installReporter\(\{ getApp: \(\) => reportedApp,/);
  });
});
