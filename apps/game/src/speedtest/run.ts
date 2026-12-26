// The speed test's run (`?speedtest`, plan.ts): one Start button, then early frozen, late frozen and late running, each timed twice (frames back to back, and as shown), and a results screen.
// Loaded only on that link. docs/client/speed-test.md.
import type { App } from '../app';
import { contentPending } from '../content/content2050';
import { gpuInfo } from '../render/gpuAudit';
import { waitForArt } from './art';
import { EARLY_TICK, LATE_TICK, resultsText, timing } from './plan';
import type { CaseResult, SpeedTestResults, Timing } from './plan';
import { sendResults, statusText } from './send';
import type { Sent } from './send';

const SAMPLE_MS = 8000;
/** Drawn and thrown away before each sample. */
const WARMUP_MS = 1500;
/** Frames the graphics chip may still be working on when the next is submitted: enough for processor and chip to overlap, as they do on screen. */
const IN_FLIGHT = 2;

const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
/** A new task with no timer clamp. */
const channel = new MessageChannel();
const nextTask = (): Promise<void> => new Promise((r) => { channel.port1.onmessage = () => r(); channel.port2.postMessage(0); });

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, style: string, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.style.cssText = style;
  e.textContent = text;
  return e;
};

const FULL = 'box-sizing:border-box;position:fixed;inset:0;z-index:200000;display:flex;flex-direction:column;align-items:center;gap:18px;padding:4vh 4vw;overflow:auto;background:#0d0e10;color:#eceae4;font:20px/1.45 system-ui,sans-serif;text-align:center';
const BANNER = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:200000;padding:10px 22px;background:#0d0e10;border:2px solid #ff8a1f;color:#eceae4;font:600 20px/1.4 system-ui,sans-serif;text-align:center;white-space:nowrap;pointer-events:none';
const BUTTON = 'font:600 26px system-ui,sans-serif;padding:16px 44px;background:#ff8a1f;color:#0d0e10;border:0;border-radius:4px;cursor:pointer';

/** Keeps the mouse and keys away from the game while it is measured (a pointer at the screen's edge would scroll the camera). Returns the way to stop. */
function shieldInput(): () => void {
  const events = ['pointermove', 'pointerdown', 'pointerup', 'mousemove', 'mousedown', 'mouseup', 'click', 'contextmenu', 'wheel', 'keydown', 'keyup'];
  const stop = (e: Event): void => { e.stopImmediatePropagation(); if (e.type === 'wheel' || e.type === 'contextmenu') e.preventDefault(); };
  for (const t of events) window.addEventListener(t, stop, { capture: true, passive: false });
  return () => { for (const t of events) window.removeEventListener(t, stop, { capture: true }); };
}

/** Counts the times the tab has left the front, so a sample taken across one is taken again. */
let hides = 0;

async function visible(): Promise<void> {
  while (document.visibilityState !== 'visible') await nap(500);
}

async function onScreenFrames(ms: number): Promise<number[]> {
  const out: number[] = [];
  let last = await frame();
  const end = last + ms;
  while (last < end) {
    const now = await frame();
    out.push(now - last);
    last = now;
  }
  return out;
}

/** Frames drawn one after another without waiting for the display: the loop is held, and the next frame is submitted as soon as fewer than IN_FLIGHT are unfinished. */
async function uncappedFrames(app: App, ms: number): Promise<number[]> {
  const engine = app.gs.engine;
  const gl = (engine as unknown as { _gl: WebGL2RenderingContext })._gl;
  const fences: WebGLSync[] = [];
  const out: number[] = [];
  app.gate.hold = true;
  try {
    let last = 0;
    const end = performance.now() + ms;
    while (performance.now() < end) {
      await nextTask();
      if (gl.isContextLost() || document.visibilityState !== 'visible') break;
      while (fences.length > 0 && gl.getSyncParameter(fences[0] as WebGLSync, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(fences.shift() as WebGLSync);
      if (fences.length >= IN_FLIGHT) continue;
      engine.beginFrame();
      app.gs.scene.render();
      engine.endFrame();
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence !== null) fences.push(fence);
      gl.flush();
      const now = performance.now();
      if (last !== 0) out.push(now - last);
      last = now;
    }
  } finally {
    for (const f of fences) gl.deleteSync(f);
    app.gate.hold = false;
  }
  return out;
}

async function sample(take: () => Promise<number[]>): Promise<Timing> {
  for (let tries = 0; ; tries++) {
    await visible();
    const before = hides;
    const t = timing(await take());
    if ((hides === before && t.frames > 0) || tries >= 4) return t;
  }
}

const costOf = (app: App): { cpuMs: number; drawCalls: number } => (app as unknown as { frameCost: { snapshot(): { cpuMs: number; drawCalls: number } } }).frameCost.snapshot();
const tickOf = (app: App): number => app.client.store.tick;

/** Waits until nothing has been fetched for a while (art arrives after the match does): at least `min`, at most 60 s. */
async function settle(min: number): Promise<void> {
  let lastFetch = performance.now();
  const watch = new PerformanceObserver(() => { lastFetch = performance.now(); });
  watch.observe({ type: 'resource' });
  const start = performance.now();
  while (performance.now() - start < min || (performance.now() - lastFetch < 5000 && performance.now() - start < 60_000)) await nap(500);
  watch.disconnect();
}

async function freeze(app: App, tick: number, say: (s: string) => void): Promise<void> {
  app.client.freezeAt(tick);
  let seen = tickOf(app);
  let moved = performance.now();
  while (tickOf(app) < tick) {
    await nap(500);
    say(`playing the match forward, ${Math.min(99, Math.floor((100 * tickOf(app)) / tick))}%`);
    if (tickOf(app) !== seen) { seen = tickOf(app); moved = performance.now(); }
    // the ticks before the last few send no snapshots, so only a long silence is a stall
    if (performance.now() - moved > 240_000) throw new Error(`the match stopped at tick ${tickOf(app)}`);
  }
}

async function measure(app: App, label: string, say: (s: string) => void): Promise<CaseResult> {
  say(`timing: ${label}`);
  const fromTick = tickOf(app);
  await sample(() => onScreenFrames(WARMUP_MS));
  const onScreen = await sample(() => onScreenFrames(SAMPLE_MS));
  await sample(() => uncappedFrames(app, WARMUP_MS));
  const uncapped = await sample(() => uncappedFrames(app, SAMPLE_MS));
  const cost = costOf(app);
  return { label, fromTick, toTick: tickOf(app), uncapped, onScreen, cpuMs: Math.round(cost.cpuMs * 10) / 10, drawCalls: Math.round(cost.drawCalls) };
}

async function browserName(): Promise<{ browser: string; os: string }> {
  const data = (navigator as Navigator & { userAgentData?: { platform: string; getHighEntropyValues(h: string[]): Promise<{ platformVersion?: string; fullVersionList?: { brand: string; version: string }[] }> } }).userAgentData;
  if (data === undefined) return { browser: navigator.userAgent, os: navigator.platform };
  const high = await data.getHighEntropyValues(['platformVersion', 'fullVersionList']);
  const brands = (high.fullVersionList ?? []).filter((b) => !/not.?a.?brand/i.test(b.brand));
  return { browser: brands.map((b) => `${b.brand} ${b.version}`).join(', ') || navigator.userAgent, os: `${data.platform} ${high.platformVersion ?? ''}`.trim() };
}

async function run(app: App, say: (s: string) => void): Promise<SpeedTestResults> {
  const warnings: string[] = [];
  const agentCheck = new URLSearchParams(location.search).get('speedtest') === 'check';
  const gl = (app.gs.engine as unknown as { _gl: WebGL2RenderingContext })._gl;
  const cases: CaseResult[] = [];
  say('playing the match forward');
  await freeze(app, EARLY_TICK, say);
  const art = async (): Promise<void> => {
    if (!(await waitForArt(contentPending, say, nap))) warnings.push('the art was still downloading during the test, so the figures may be low');
  };
  say('loading art');
  await settle(12_000);
  await art();
  cases.push(await measure(app, 'Early match, frozen', say));
  await freeze(app, LATE_TICK, say);
  say('loading art');
  await settle(20_000);
  await art();
  cases.push(await measure(app, 'Late match, frozen', say));
  app.client.resume();
  await nap(2000);
  cases.push(await measure(app, 'Late match, running', say));
  app.client.pause();

  if (hides > 0) warnings.push('the tab left the front during the test; the sample it interrupted was taken again');
  if (gl.isContextLost()) warnings.push('the graphics context was lost during the test');
  // the display's refresh: frame intervals with nothing being drawn. The hold stays on behind the results screen, so the machine is left idle.
  app.gate.hold = true;
  const idle = await sample(() => onScreenFrames(1500));
  const q = app.quality.current;
  return {
    agentCheck,
    build: (typeof __GEN_BUILD__ === 'undefined' ? null : __GEN_BUILD__)?.id ?? 'unknown',
    gpu: gpuInfo(app.gs.engine as never).renderer,
    ...(await browserName()),
    window: { width: innerWidth, height: innerHeight },
    screen: { width: screen.width, height: screen.height },
    devicePixelRatio: Math.round(devicePixelRatio * 100) / 100,
    fullScreen: document.fullscreenElement !== null,
    refreshHz: idle.medianMs > 0 ? Math.round(1000 / idle.medianMs) : 0,
    render: { width: app.gs.engine.getRenderWidth(), height: app.gs.engine.getRenderHeight() },
    quality: { name: q.name, renderScale: q.renderScale, samples: q.samples, shadows: q.shadows && app.lookHost.currentLod.useShadowVolumes, contactShading: q.post.contact },
    cases,
    warnings,
  };
}

function resultsScreen(screen_: HTMLElement, r: SpeedTestResults): HTMLElement {
  screen_.style.cssText = FULL;
  const table = el('table', 'border-collapse:collapse;font-size:clamp(18px,2.2vw,30px)');
  const cell = 'border:1px solid #3a3d44;padding:10px 18px';
  const row = (tag: 'th' | 'td', values: string[]): void => {
    const tr = el('tr', '');
    values.forEach((v, i) => tr.append(el(tag, `${cell};text-align:${i === 0 ? 'left' : 'right'}`, v)));
    table.append(tr);
  };
  row('th', ['', 'Speed (compare this)', 'As shown on your screen']);
  for (const c of r.cases) row('td', [c.label, `${c.uncapped.meanMs} ms · ${c.uncapped.fps} fps`, `${c.onScreen.meanMs} ms · ${c.onScreen.fps} fps`]);
  const note = el('p', 'max-width:60em;margin:0;color:#b6b2a9',
    `"Speed" draws frames as fast as this machine can, without waiting for the display. "As shown" is what you see: the browser keeps step with the ${r.refreshHz} Hz display, so a frame that just misses a refresh can wait for the next one and this figure can be worse than Speed. ms is per frame: lower is better. On the reference laptop, Speed was about 37 ms (late, frozen) and 38 ms (late, running).`);
  const status = el('p', 'margin:0;font-weight:600;color:#ff8a1f', statusText(null));
  status.dataset.speedtest = 'status';
  const text = el('textarea', 'box-sizing:border-box;width:min(100%,70em);height:16em;flex:none;background:#16181c;color:#eceae4;border:1px solid #3a3d44;font:14px/1.5 ui-monospace,monospace;padding:10px');
  text.readOnly = true;
  text.value = resultsText(r);
  const copy = el('button', BUTTON, 'Copy results');
  copy.title = 'Copy the results as text';
  copy.addEventListener('click', () => {
    void navigator.clipboard.writeText(text.value).then(() => { copy.textContent = 'Copied'; }, () => { text.select(); copy.textContent = 'Press Ctrl+C to copy'; });
  });
  screen_.replaceChildren(el('h1', 'margin:0;font-size:34px', 'Speed test done'), table, status, copy, note, text);
  return status;
}

/** The Start screen, before anything of the game is loaded: the click takes the page full screen, so the match opens (camera, canvas) at the size it is measured at, whenever the click comes. */
export async function startScreen(): Promise<HTMLElement> {
  const overlay = el('div', FULL);
  overlay.id = 'speedtest';
  const start = el('button', BUTTON, 'Start speed test');
  start.title = 'Go full screen and run the speed test';
  overlay.append(
    el('h1', 'margin:8vh 0 0;font-size:40px', 'Speed test'),
    el('p', 'margin:0;max-width:34em', 'Takes about 3 minutes and needs one click. It goes full screen and plays a match by itself. Keep this tab in front and do not use the computer for anything else until the results appear.'),
    start,
  );
  document.body.append(overlay);
  await new Promise<void>((resolve) => start.addEventListener('click', () => resolve(), { once: true }));
  await document.documentElement.requestFullscreen().catch(() => undefined);
  overlay.style.cssText = BANNER;
  overlay.textContent = 'Speed test running: keep this tab in front. Now loading the game.';
  return overlay;
}

/** Runs the test on the booted game, under the banner `startScreen` left up. */
export async function runSpeedTest(overlay: HTMLElement, app: App, ready: Promise<unknown>): Promise<void> {
  // a test match must not leave an autosave among the player's saves
  app.saves.autosaveEvery = Number.POSITIVE_INFINITY;
  const unshield = shieldInput();
  const say = (s: string): void => { overlay.textContent = `Speed test running: keep this tab in front. Now ${s}.`; };
  const hidden = (): void => { if (document.visibilityState !== 'visible') hides++; };
  document.addEventListener('visibilitychange', hidden);
  let lock: { release(): Promise<void> } | null = null;
  try {
    // the screen must not sleep half way
    lock = await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').catch(() => null) ?? null;
    await ready;
    const results = await run(app, say);
    unshield();
    const status = resultsScreen(overlay, results);
    const sent = await sendResults(results).catch((e): Sent => { console.error(e); return { kind: 'failed' }; });
    status.textContent = statusText(sent);
    if (document.fullscreenElement !== null) await document.exitFullscreen().catch(() => undefined);
  } catch (e) {
    console.error(e);
    unshield();
    overlay.style.cssText = FULL;
    overlay.replaceChildren(el('h1', 'margin:8vh 0 0', 'The speed test stopped'), el('p', 'margin:0', `${e instanceof Error ? e.message : String(e)}. Reload the page to try again.`));
  } finally {
    document.removeEventListener('visibilitychange', hidden);
    void lock?.release();
  }
}
