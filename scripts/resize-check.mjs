#!/usr/bin/env node
// The real-browser check of live resize (decision "Live resize", docs/decisions.md). It does not drive a browser itself (the repo adds no browser dependency; Agent Brave is the
// one browser): `plan` prints the URL to open and `code` prints the Playwright function to run against that tab (Agent Brave: `browser_run_code_unsafe`). The function resizes the
// running game in steps, a rapid burst and a pixel-ratio-only change among them, and asserts after each: the canvas backing size is its CSS size times the pixel ratio, the
// battlefield draws something, the camera's aspect is the window's, the shroud's depth map follows, picking round-trips, and a click on a unit selects it. It returns { ok, failures, steps }.
//
//   node scripts/resize-check.mjs plan <zh|2050|editor|zh-fixed> [--base http://127.0.0.1:7125]
//   node scripts/resize-check.mjs code <zh|2050|editor|zh-fixed>        the function, as one expression
//
// Contexts: zh = a Zero Hour skirmish on the .wnd UI; 2050 = the 2050 game (start the server with GEN_CONTENT_DIR = the canonical packs/2050-dist);
// editor = the map editor on a generated map; zh-fixed = zh at `?res=1280x720`, whose render size must NOT follow the window.
// The URL carries `&qa=resize`: the function refuses to run in a tab without it (the browser is shared).
import { pathToFileURL } from 'node:url';

export const CONTEXTS = {
  zh: { query: 'dev-data=1&bench=look&map=tournament-desert&cam=game&faction=usa&ai=easy&ui=wnd&qa=resize&aq=0', click: true, hud: true, fixed: null },
  'zh-fixed': { query: 'dev-data=1&bench=look&map=tournament-desert&cam=game&faction=usa&ai=easy&ui=wnd&res=1280x720&qa=resize&aq=0', click: true, hud: true, fixed: [1280, 720] },
  2050: { query: 'game=2050&mapseed=3&mapsize=S&qa=resize&aq=0', click: true, hud: false, fixed: null },
  editor: { query: 'game=2050&editor=new&seed=3&mapsize=S&qa=resize&aq=0', click: false, hud: false, fixed: null, inset: true },
};

/** The check. Self-contained (it is printed as source): everything it needs comes through `page` and `opts`. */
export async function resizeCheck(page, opts) {
  if (!page.url().includes('qa=resize')) return { ok: false, failures: ['wrong tab: the URL has no qa=resize'], steps: [] };
  const failures = [];
  const steps = [];
  const cdp = await page.context().newCDPSession(page);
  const sleep = (ms) => page.waitForTimeout(ms);
  await page.waitForFunction(() => window.__game?.app?.client?.store?.tick >= 0 || window.__game?.resizeState, null, { timeout: 120000 });
  if (opts.click) await page.waitForFunction(() => window.__game.objects().some((o) => o.owner === 1), null, { timeout: 120000 });
  else await page.waitForFunction(() => window.__game.resizeState().battlefield.nonBlack > 0, null, { timeout: 120000 });
  const set = (w, h, dpr) => cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
  const expectNear = (name, got, want, tol) => { if (!(Math.abs(got - want) <= tol)) failures.push(`${name}: got ${got}, wanted ${want} (+-${tol})`); };
  let baseFovX = null;
  let baseFovY = null;

  const assertStep = async (label, w, h, dpr) => {
    const state = await page.evaluate(() => window.__game.resizeState());
    const f0 = failures.length;
    const t = (n) => `${label} ${n}`;
    // the editor's canvas is the space between its panels, so its CSS size is the window's minus them; every other game's canvas is the window
    if (opts.inset) { if (!(state.css.width > 100 && state.css.width <= w && state.css.height > 100 && state.css.height <= h)) failures.push(`${label} canvas ${state.css.width}x${state.css.height} is not inside the ${w}x${h} window`); }
    else { expectNear(t('css width'), state.css.width, w, 1); expectNear(t('css height'), state.css.height, h, 1); }
    const cssW = state.css.width;
    const cssH = state.css.height;
    expectNear(t('devicePixelRatio'), state.dpr, dpr, 0.001);
    if (opts.fixed === null) {
      const scale = Math.min(2, Math.max(1, dpr));
      // css x dpr (dpr capped at 2), shrunk only to keep a side within 8192 and the whole within 25 million pixels
      const level = Math.max(1 / scale, Math.max(cssW, cssH) / 8192, Math.sqrt((cssW * cssH) / 25e6));
      expectNear(t('backing width = css x dpr'), state.backing.width, Math.floor(cssW / level), 1);
      expectNear(t('backing height = css x dpr'), state.backing.height, Math.floor(cssH / level), 1);
    } else {
      expectNear(t('fixed render width'), state.backing.width, opts.fixed[0], 1);
    }
    expectNear(t('render = backing width'), state.render.width, state.backing.width, 0);
    expectNear(t('render = backing height'), state.render.height, state.backing.height, 0);
    expectNear(t('camera aspect'), state.cameraAspect, cssW / cssH, opts.fixed === null ? 0.01 : 0.2);
    // the camera is in one of two modes: a held horizontal field of view (`?cam=game`, Zero Hour's 50 degrees) or a held vertical one (the 2050 game since 0e67c31c: a wider window sees more
    // to the sides); a resize must keep whichever the camera was in
    if (Math.abs(state.fovY - 0.7) > 1e-6) {
      baseFovX ??= state.fovXDeg;
      baseFovY ??= state.fovY;
      if (!(Math.abs(state.fovXDeg - baseFovX) <= 0.5) && !(Math.abs(state.fovY - baseFovY) <= 1e-6)) failures.push(`${t('field of view')}: horizontal ${state.fovXDeg} (was ${baseFovX}) and vertical ${state.fovY} (was ${baseFovY}), neither held`);
    }
    // the shroud's depth map is half the render size each way (DEPTH_SCALE, rounded up)
    if (state.depth !== null) { expectNear(t('depth map width'), state.depth.width, Math.ceil(state.render.width * 0.5), 0); expectNear(t('depth map height'), state.depth.height, Math.ceil(state.render.height * 0.5), 0); }
    if (state.battlefield.nonBlack / state.battlefield.samples < 0.7) failures.push(`${t('battlefield')}: only ${state.battlefield.nonBlack} of ${state.battlefield.samples} samples drew something, centre ${state.battlefield.center}`);
    if (state.roundTrip === null) failures.push(t('picking: no ground under the screen centre'));
    else { expectNear(t('picking round trip x'), state.roundTrip.dx, 0, 1.5); expectNear(t('picking round trip y'), state.roundTrip.dy, 0, 1.5); }
    let clicked = null;
    if (opts.click) {
      // a unit in view: centre the camera on an own object, click empty ground to clear, then click the unit with the real mouse
      let fresh = null;
      for (let attempt = 0; attempt < 5 && fresh === null; attempt++) {
        await page.evaluate((n) => {
          const g = window.__game;
          const own = g.objects().filter((x) => x.owner === 1 && !x.dead);
          const o = own[n % Math.max(1, own.length)];
          if (o !== undefined) g.centerOn(o.x, o.y);
        }, attempt);
        await sleep(300);
        fresh = await page.evaluate(() => window.__game.resizeState().unit);
      }
      if (fresh === null) failures.push(t('click: no own unit on screen to click'));
      else {
        await page.evaluate(() => window.__game.selectIds([]));
        await page.mouse.click(fresh.sx, fresh.sy);
        await sleep(120);
        const sel = await page.evaluate(() => window.__game.selected());
        clicked = { id: fresh.id, at: [Math.round(fresh.sx), Math.round(fresh.sy)], selected: sel };
        if (!sel.includes(fresh.id)) failures.push(`${t('click')}: clicking unit ${fresh.id} at ${clicked.at} selected [${sel}]`);
      }
    }
    steps.push({ label, css: [w, h], dpr, backing: [state.backing.width, state.backing.height], aspect: +state.cameraAspect.toFixed(3), depth: state.depth, nonBlack: `${state.battlefield.nonBlack}/${state.battlefield.samples}`, centre: state.battlefield.center, roundTrip: state.roundTrip, clicked, resizeCount: state.resizeCount, pass: failures.length === f0 });
  };

  const sequence = [
    ['1280x720@1', 1280, 720, 1],
    ['1920x1080@1', 1920, 1080, 1],
    ['3840x2160@1', 3840, 2160, 1],
    ['1440x810@1', 1440, 810, 1],
    ['1440x810@2 (ratio only)', 1440, 810, 2],
    ['1024x768@1 (4:3)', 1024, 768, 1],
    ['1920x1080@2', 1920, 1080, 2],
    ['3840x2160@2', 3840, 2160, 2],
    ['1440x810@1 (back down)', 1440, 810, 1],
  ];
  for (const [label, w, h, dpr] of sequence) {
    await set(w, h, dpr);
    await sleep(900);
    await assertStep(label, w, h, dpr);
  }
  // a dragged edge: eight sizes 15 ms apart; only the last one counts, and it must be applied
  const before = await page.evaluate(() => window.__game.resizeState().resizeCount);
  for (let i = 0; i < 8; i++) { await set(1100 + i * 90, 700 + i * 30, 1); await sleep(15); }
  await sleep(900);
  await assertStep('burst end 1730x910@1', 1730, 910, 1);
  const after = await page.evaluate(() => window.__game.resizeState().resizeCount);
  if (after - before > 6) failures.push(`burst: ${after - before} applies for 8 resizes 15 ms apart (not throttled)`);
  await set(1280, 720, 1);
  await sleep(900);
  await assertStep('1280x720@1 (end)', 1280, 720, 1);
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  return { ok: failures.length === 0, failures, steps };
}

const [cmd, ctx] = process.argv.slice(2);
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const c = CONTEXTS[ctx];
  const flag = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
  if (cmd === 'plan' && c) {
    console.log(`# 1. browser_tabs new (then select) with:\n${flag('--base') ?? 'http://127.0.0.1:7125'}/?${c.query}\n# 2. browser_run_code_unsafe with:  node scripts/resize-check.mjs code ${ctx}`);
  } else if (cmd === 'code' && c) {
    console.log(`async (page) => (${resizeCheck.toString()})(page, ${JSON.stringify({ click: c.click, fixed: c.fixed, inset: c.inset === true })})`);
  } else {
    console.error('usage: resize-check.mjs plan|code <zh|2050|editor|zh-fixed> [--base url]');
    process.exit(2);
  }
}
