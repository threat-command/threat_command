#!/usr/bin/env node
// The real-browser check of WebGL context-loss recovery (docs/client/context-loss.md). Like scripts/resize-check.mjs it does not drive a browser itself (the repo adds no browser
// dependency; Agent Brave is the one browser): `plan` prints the URL to open and `code` prints the Playwright function to run against that tab (Agent Brave: `browser_run_code_unsafe`).
// The function takes the browser's own `WEBGL_lose_context` extension to the running game and plays the sequences that broke it, each followed by the same assertions:
//
//   quick x3            lose, restore, three times a fraction of a second apart (the brief's "repeated quickly 3 times")
//   restore->lose       a loss that lands between the browser's `restored` event and Babylon's own rebuild: the sequence that left the post-process black for good
//   report              the report's order: lost, restored, lost, restored, lost, restored, with the last restore offering no float render targets
//   half float only     restored with 16-bit float render targets only
//   mid-recovery        a loss while the recovery's settle window is open, then a restore with the full capabilities again
//   never restored      one loss and no restore at all: after about 3 s the recovery makes a new canvas and context, the engine rebuilds onto it, input is re-attached
//   hidden page         `visibilitychange` to hidden: no frame is drawn while the sim keeps ticking, and frames resume when it shows again
//
// After each sequence: the recovery finished and the note is gone; the battlefield draws (at least 70 percent of samples not black, and within 0.1 of the share before the loss, which
// catches a shroud that stopped applying as well as a black frame); the frame LOOKS like the one before the loss (8 x 6 tile colours and edge energy: a flat-colour or model-less frame fails;
// `--gates picture|diagnostics` runs one of the two new checks alone); the recovery's own diagnostics are clean (one pass, audit clean, no 'graphics: audit found ...' line, no shader error); picking round-trips; a click on an own unit selects it; the sim tick advanced through the loss; the GL-level
// audit (every texture, buffer, framebuffer and program asked of the context) reports nothing wrong; the shroud's depth pass matches the context's capabilities.
//
//   node scripts/context-loss-check.mjs plan <zh|2050|editor> [--base http://127.0.0.1:7128]
//   node scripts/context-loss-check.mjs code <zh|2050|editor> [--only 'quick x3,restore->lose']   the function, as one expression
//
// A browser tool call may be capped (Agent Brave: 90 s) and a full run is longer: run it in parts with --only (the labels above), the baseline taken by the first call is kept on the page.
//
// Contexts: zh = a Zero Hour skirmish on the .wnd UI; 2050 = the 2050 game (start the server with GEN_CONTENT_DIR = the canonical packs/2050-dist); editor = the map editor on a
// generated map. The URL carries `&aq=0` (the adaptive quality governor must not change the render size mid-run) and `&qa=ctxloss`: the function refuses to run in a tab without it (the browser is shared).
import { pathToFileURL } from 'node:url';

export const CONTEXTS = {
  zh: { query: 'dev-data=1&bench=look&map=tournament-desert&cam=game&faction=usa&ai=easy&ui=wnd&qa=ctxloss&aq=0', click: true, tick: true },
  2050: { query: 'game=2050&mapseed=3&mapsize=S&qa=ctxloss&aq=0', click: true, tick: true },
  editor: { query: 'game=2050&editor=new&seed=3&mapsize=S&qa=ctxloss&aq=0', click: false, tick: false },
};

/** The check. Self-contained (it is printed as source): everything it needs comes through `page` and `opts`. */
export async function contextLossCheck(page, opts) {
  if (!page.url().includes('qa=ctxloss')) return { ok: false, failures: ['wrong tab: the URL has no qa=ctxloss'], steps: [] };
  const failures = [];
  const steps = [];
  const sleep = (ms) => page.waitForTimeout(ms);
  await page.waitForFunction(() => window.__game?.app?.client?.store?.tick >= 0 || window.__game?.resizeState, null, { timeout: 120000 });
  if (opts.click) await page.waitForFunction(() => window.__game.objects().some((o) => o.owner === 1), null, { timeout: 120000 });
  else await page.waitForFunction(() => window.__game.resizeState().battlefield.nonBlack > 0, null, { timeout: 120000 });
  // the boot splash covers the page (and takes the clicks) until the game has started, and a frame drawn before the sim ticked is not the battlefield: wait for both
  await page.waitForFunction((tick) => document.getElementById('boot-splash')?.classList.contains('boot-done') !== false && (!tick || window.__game.app.client.store.tick > 30), opts.tick, { timeout: 120000 });
  await sleep(1500);

  const share = (s) => s.battlefield.nonBlack / s.battlefield.samples;
  // the first call takes the baseline and keeps it on the page, so a later call (each tool call is capped at 90 s, a full run is longer) judges against the same picture
  const baseline = await page.evaluate(() => (window.__ctxBase ??= { s: window.__game.resizeState(), tick: window.__game.app.client.store.tick, mem: window.__game.ctx.memory(), audit: window.__game.ctx.audit() }));
  // thresholds of the picture check (measurements in the comment where they are used)
  const PIC = opts.pic ?? { medTile: 10, changed: 0.25, edgeLow: 0.75, edgeHigh: 1.33, flatTiles: 3 };
  const gate = (n) => !opts.gates || opts.gates.includes(n); // --gates picture|diagnostics runs one of the two new checks alone (to show each can fail on its own)
  const consoleLines = [];
  const onConsole = (m) => { if (m.type() === 'error' || m.type() === 'warning' || m.type() === 'log') consoleLines.push(m.text().slice(0, 300)); };
  page.on('console', onConsole);
  const want = (n) => !opts.only || opts.only.includes(n);
  const base = share(baseline.s);
  if (base < 0.7) failures.push(`baseline: only ${(base * 100).toFixed(0)}% of the battlefield draws before any loss`);
  if (!baseline.audit.ok) failures.push(`baseline audit: ${JSON.stringify(baseline.audit.problems)}`);
  if (baseline.audit.checked.textures === 0 || baseline.audit.checked.buffers === 0) failures.push(`baseline audit checked nothing: ${JSON.stringify(baseline.audit.checked)}`);


  // The picture: a 128 x 72 reduction of the canvas as 8 x 6 tiles of mean colour plus the edge energy (mean luma gradient) of the whole picture and of each tile, read in the task that draws the frame.
  // The share of non-black samples above cannot tell a flat green terrain with no models from the real battlefield; this can.
  const grab = () => page.evaluate(() => {
    window.__game.app.renderNow();
    const c = window.__game.app.gs.canvas;
    const W = 128, H = 72, TX = 8, TY = 6;
    const small = document.createElement('canvas');
    small.width = W; small.height = H;
    const g = small.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const luma = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) luma[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const tiles = [], tileEdge = [];
    let edgeSum = 0, edgeN = 0;
    for (let ty = 0; ty < TY; ty++) for (let tx = 0; tx < TX; tx++) {
      let r = 0, gg = 0, b = 0, n = 0, e = 0, en = 0;
      for (let y = ty * (H / TY); y < (ty + 1) * (H / TY); y++) for (let x = tx * (W / TX); x < (tx + 1) * (W / TX); x++) {
        const i = y * W + x;
        r += d[i * 4]; gg += d[i * 4 + 1]; b += d[i * 4 + 2]; n++;
        if (x < W - 1 && y < H - 1) { e += Math.abs(luma[i + 1] - luma[i]) + Math.abs(luma[i + W] - luma[i]); en++; }
      }
      tiles.push([r / n, gg / n, b / n]);
      tileEdge.push(e / Math.max(1, en));
      edgeSum += e; edgeN += en;
    }
    return { tiles, tileEdge, edge: edgeSum / Math.max(1, edgeN) };
  });
  /** How far two pictures of the same view are apart: the mean, median and worst tile-colour distance (RGB, 0 to 441), the share of tiles that changed by more than 40, and the edge energy of the second against the first. */
  const compare = (a, b) => {
    const dist = a.tiles.map((t, i) => Math.hypot(t[0] - b.tiles[i][0], t[1] - b.tiles[i][1], t[2] - b.tiles[i][2]));
    const flat = a.tileEdge.filter((e, i) => e > 3 && b.tileEdge[i] < e * 0.25).length; // detailed tiles before that lost most of their detail
    const detailed = a.tileEdge.filter((e) => e > 3).length;
    const sorted = [...dist].sort((x, y) => x - y);
    return { meanTile: dist.reduce((x, y) => x + y, 0) / dist.length, medTile: (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2, maxTile: Math.max(...dist), changed: dist.filter((x) => x > 40).length / dist.length, edgeRatio: b.edge / Math.max(0.01, a.edge), flatTiles: flat, detailedTiles: detailed };
  };

  /** Runs one sequence in the page, waits for the recovery, asserts. `run` is the page function that plays the losses and restores. */
  const scenario = async (label, run, expect = {}) => {
    const f0 = failures.length;
    const t0 = Date.now();
    const t = (n) => `${label}: ${n}`;
    const before = await page.evaluate(() => ({ tick: window.__game.app.client.store.tick, rec: window.__game.ctx.state().recovery.recoveries, repl: window.__game.ctx.state().recovery.replacements }));
    const pre = await grab();
    consoleLines.length = 0;
    const diagFrom = await page.evaluate(() => window.__game.ctx.diagnostics().length);
    const events = await page.evaluate(run);
    // while it recovers the note is up (sampled once it has started)
    const sawNote = await page.evaluate(() => window.__game.ctx.state().noteVisible || window.__game.ctx.recovering());
    await page.waitForFunction((rec) => { const s = window.__game.ctx.state(); return s.recovery.state === 'ok' && !s.contextLost && s.recovery.recoveries > rec; }, before.rec, { timeout: 45000 }).catch(() => {});
    await sleep(1200);
    // copies of textures whose loads were still finishing are freed by purges every 2 s for 30 s after the recovery: the check waits for them (up to 30 s) before it judges
    await page.waitForFunction(async () => (await window.__game.ctx.orphans()).orphans === 0, null, { timeout: 30000, polling: 500 }).catch(() => {});
    const after = await page.evaluate(async () => ({ s: window.__game.resizeState(), state: window.__game.ctx.state(), audit: window.__game.ctx.audit(), tick: window.__game.app.client.store.tick, orphans: await window.__game.ctx.orphans() }));
    const post = await grab();
    const diagLines = (await page.evaluate((n) => window.__game.ctx.diagnostics().slice(n), diagFrom)).filter((l) => l.startsWith('graphics:'));
    if (after.orphans.orphans > 0) failures.push(t(`${after.orphans.orphans} orphaned textures on the GPU (${after.orphans.sample.join(', ')}): a second copy of what a rebuild re-uploaded; first ones: ${JSON.stringify((after.orphans.detail ?? []).slice(0, 6))}`));
    if (after.state.recovery.state !== 'ok') failures.push(t(`the recovery is still '${after.state.recovery.state}'`));
    if (after.state.recovery.recoveries <= before.rec) failures.push(t('the recovery never completed'));
    if (after.state.noteVisible) failures.push(t('the "Restoring graphics" note is still showing'));
    if (!sawNote) failures.push(t('the "Restoring graphics" note never showed'));
    if (share(after.s) < 0.7) failures.push(t(`only ${after.s.battlefield.nonBlack} of ${after.s.battlefield.samples} samples drew something, centre ${after.s.battlefield.center}`));
    if (Math.abs(share(after.s) - base) > 0.1) failures.push(t(`the battlefield draws ${(share(after.s) * 100).toFixed(0)}% against ${(base * 100).toFixed(0)}% before the loss (the shroud is not applied as before)`));
    if (after.s.roundTrip === null) failures.push(t('picking: no ground under the screen centre'));
    else if (Math.abs(after.s.roundTrip.dx) > 1.5 || Math.abs(after.s.roundTrip.dy) > 1.5) failures.push(t(`picking round trip off by ${after.s.roundTrip.dx}, ${after.s.roundTrip.dy}`));
    if (opts.tick && !(after.tick > before.tick)) failures.push(t(`the sim tick did not advance (${before.tick} to ${after.tick})`));
    if (!after.audit.ok) failures.push(t(`GL audit: ${JSON.stringify(after.audit.problems)}`));
    if (expect.replaced === true && after.state.recovery.replacements <= before.repl) failures.push(t('no new canvas and context was made for a context that never came back'));
    if (expect.replaced !== true && after.state.recovery.replacements !== before.repl) failures.push(t('a new context was made although the browser restored the old one'));
    if (!after.state.canvasId) failures.push(t('the page canvas #scene is not the engine\'s canvas'));
    if (expect.floatRender !== undefined && after.state.caps.floatRender !== expect.floatRender) failures.push(t(`caps.floatRender ${after.state.caps.floatRender}, wanted ${expect.floatRender}`));
    if (after.state.shroud !== null && expect.packedDepth !== undefined && after.state.shroud.packedDepth !== expect.packedDepth) failures.push(t(`shroud packedDepth ${after.state.shroud.packedDepth}, wanted ${expect.packedDepth}`));
    if (after.state.shroud !== null && after.state.shroud.depth.width !== Math.ceil(after.s.render.width * 0.5)) failures.push(t(`shroud depth map ${after.state.shroud.depth.width} wide for a ${after.s.render.width} render`));
    let clicked = null;
    if (opts.click) {
      // a real mouse click on an own unit must select it. A unit can sit under something that takes the click (a Zero Hour .wnd widget, a flying unit drawn off its ground point), and the first own
      // object may be a structure, so the view is centred on up to five own objects in turn and up to four units on screen are clicked at each; the check fails only when none of them selects
      await page.bringToFront(); // the browser is shared: a tab another agent opened takes the focus, and a hidden tab drops real clicks without an error
      const tried = [];
      let seen = 0;
      for (let attempt = 0; attempt < 5 && clicked === null; attempt++) {
        await page.evaluate((n) => { const g = window.__game; const own = g.objects().filter((x) => x.owner === 1 && !x.dead); const o = own[n % Math.max(1, own.length)]; if (o !== undefined) g.centerOn(o.x, o.y); }, attempt);
        await sleep(300);
        const candidates = await page.evaluate(() => {
          const app = window.__game.app;
          const c = app.gs.canvas;
          return app.pickables().filter((p) => p.owner === 1 && !p.structure && p.sx > 40 && p.sx < c.clientWidth - 80 && p.sy > 60 && p.sy < c.clientHeight - 280).slice(0, 4).map((p) => ({ id: p.id, sx: p.sx, sy: p.sy }));
        });
        seen += candidates.length;
        for (const u of candidates) {
          await page.evaluate(() => window.__game.selectIds([]));
          await page.mouse.click(u.sx, u.sy);
          await sleep(150);
          const sel = await page.evaluate(() => window.__game.selected());
          tried.push(`${u.id} at ${Math.round(u.sx)},${Math.round(u.sy)} selected [${sel}]`);
          if (sel.includes(u.id)) { clicked = { id: u.id, selected: sel, tried: tried.length }; break; }
        }
      }
      if (seen === 0) failures.push(t('click: no own unit on screen to click'));
      else if (clicked === null) failures.push(t(`click: none of ${seen} own units was selected by a click (${tried.slice(0, 6).join('; ')})`));
    }
    const rc = after.state.recovery;
    // the picture against the one before the loss (taken before the click above moves the camera)
    const pic = compare(pre, post);
    // the recovery's own diagnostics: an audit that still reports problems, a shader that failed to compile, more passes than the sequence needs
    const shaderErrors = consoleLines.filter((l) => /SHADER ERROR|shader.*(fail|error)|compil.*(fail|error)|Unable to compile/i.test(l));
    shaderErrors.push(...diagLines.filter((l) => /SHADER ERROR|Unable to compile|compil/i.test(l)));
    // 1. the picture: the same view as before the loss (same camera; the sim keeps running, so units and helicopters move a little). Thresholds from measurements, docs/client/context-loss.md "Proof":
    //    healthy recoveries, 2050: median tile colour distance 0.4 to 1.0 (mean 0.7 to 1.5, worst tile 6.7), no tile changed by more than 40, edge energy 0.998 to 1.005 of before; Zero Hour (moving
    //    units): median 3.4 to 5.2, mean 4.4 to 8.8, worst tile 11 to 49, at most 4% of tiles changed, edge 0.95 to 1.05; editor (still picture): 0. The broken recovery (disposed effects re-prepared,
    //    2050): median 61, mean 72, 75% of tiles changed, edge energy 0.18 to 0.36 of before, 28 of 44 detailed tiles flat. The median (not the mean) is gated, so a few moving tiles cannot fail it.
    if (gate('picture') && pic.medTile > PIC.medTile) failures.push(t(`picture: the frame differs from the one before the loss (median tile colour distance ${pic.medTile.toFixed(1)}, limit ${PIC.medTile}; mean ${pic.meanTile.toFixed(1)}; ${(pic.changed * 100).toFixed(0)}% of tiles changed by more than 40)`));
    else if (gate('picture') && pic.changed > PIC.changed) failures.push(t(`picture: ${(pic.changed * 100).toFixed(0)}% of the tiles changed colour by more than 40 against the frame before the loss (limit ${PIC.changed * 100}%)`));
    if (gate('picture') && (pic.edgeRatio < PIC.edgeLow || pic.edgeRatio > PIC.edgeHigh)) failures.push(t(`picture: detail (edge energy) is ${pic.edgeRatio.toFixed(2)} of the frame before the loss (allowed ${PIC.edgeLow} to ${PIC.edgeHigh}): flat terrain or missing models`));
    if (gate('picture') && pic.flatTiles > PIC.flatTiles) failures.push(t(`picture: ${pic.flatTiles} of ${pic.detailedTiles} detailed tiles lost their detail`));
    // 2. the recovery's own diagnostics: every healthy sequence recovers in one pass with the audit clean and no shader error
    if (gate('diagnostics') && rc.attempts > (expect.passes ?? 1)) failures.push(t(`diagnostics: the recovery needed ${rc.attempts} passes (allowed ${expect.passes ?? 1})`));
    if (gate('diagnostics') && rc.lastAudit !== null && rc.lastAudit.ok === false) failures.push(t(`diagnostics: the recovery finished with the audit still reporting problems: ${JSON.stringify(rc.lastAudit.problems).slice(0, 200)}`));
    if (gate('diagnostics') && shaderErrors.length > 0) failures.push(t(`diagnostics: shader compile error: ${shaderErrors[0].slice(0, 160)}`));
    const auditLines = diagLines.filter((l) => /audit found|audit still|repainting/.test(l));
    if (gate('diagnostics') && !expect.injected && auditLines.length > 0) failures.push(t(`diagnostics: ${auditLines.length} recovery line(s) reported a problem: ${auditLines[0].slice(0, 200)}`));
    steps.push({ label, ms: Math.round(Date.now() - t0), diag: diagLines.slice(0, 3).map((l) => l.slice(0, 160)), picture: Object.fromEntries(Object.entries(pic).map(([k, v]) => [k, +v.toFixed(3)])), edge: [+pre.edge.toFixed(2), +post.edge.toFixed(2)], shaderErrors: shaderErrors.length, attempts: rc.attempts, auditProblems: rc.lastAudit === null ? null : rc.lastAudit.problems.length, events, nonBlack: `${after.s.battlefield.nonBlack}/${after.s.battlefield.samples}`, tick: `${before.tick}->${after.tick}`, recovery: { losses: rc.losses, restores: rc.restores, recoveries: rc.recoveries, attempts: rc.attempts, restarts: rc.restarts, failures: rc.failures, ms: rc.lastMs }, caps: after.state.caps, shroud: after.state.shroud, shadows: after.state.shadows, audit: { ok: after.audit.ok, checked: after.audit.checked }, textures: after.orphans.cache, clicked, failed: failures.length - f0 });
  };

  // helpers shared by the page functions below, as source (the page functions are serialised on their own)
  const quick = async () => {
    const g = window.__game.ctx;
    const log = [];
    const c = window.__game.app.gs.canvas;
    const on = (n) => () => log.push(n);
    c.addEventListener('webglcontextlost', on('lost'));
    c.addEventListener('webglcontextrestored', on('restored'));
    const w = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 3; i++) { g.lose(); await w(150); g.restore(); await w(200); }
    return log;
  };
  if (want('quick x3')) await scenario('quick x3', quick, { floatRender: true, packedDepth: false });

  const restoreThenLose = async () => {
    const g = window.__game.ctx;
    const c = window.__game.app.gs.canvas;
    const log = [];
    c.addEventListener('webglcontextlost', () => log.push('lost'));
    c.addEventListener('webglcontextrestored', () => log.push('restored'));
    const w = (ms) => new Promise((r) => setTimeout(r, ms));
    let n = 0;
    // runs right after Babylon's listener, before its setTimeout(0) rebuild: the context goes again under the rebuild
    const h = () => { if (n++ < 1) g.lose(); };
    c.addEventListener('webglcontextrestored', h);
    g.lose(); await w(100); g.restore(); await w(300); g.restore(); await w(100);
    c.removeEventListener('webglcontextrestored', h);
    return log;
  };
  if (want('restore->lose')) await scenario('restore->lose', restoreThenLose, { floatRender: true, packedDepth: false });

  const reportSequence = async () => {
    const g = window.__game.ctx;
    const c = window.__game.app.gs.canvas;
    const log = [];
    c.addEventListener('webglcontextlost', () => log.push('lost'));
    c.addEventListener('webglcontextrestored', () => log.push('restored'));
    const w = (ms) => new Promise((r) => setTimeout(r, ms));
    g.lose(); await w(200); g.restore(); await w(150);
    g.lose(); await w(120); g.restore(); await w(60);
    g.lose(); await w(80);
    g.hideExtensions(['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'WEBGL_color_buffer_float']); // the last context offers no float render target
    g.restore(); await w(100);
    return log;
  };
  if (want('report (no float render)')) await scenario('report (no float render)', reportSequence, { floatRender: false, packedDepth: true });

  const halfOnly = async () => {
    const g = window.__game.ctx;
    const log = [];
    const c = window.__game.app.gs.canvas;
    const eng = window.__game.app.gs.engine;
    // WebGL2 offers 32-bit and 16-bit float render targets together (one extension), so a 16-bit-only context cannot be had by withholding extensions: the capabilities Babylon read on
    // restore are changed instead, after its own rebuild (setTimeout 0) and before the recovery's settle window ends
    c.addEventListener('webglcontextrestored', () => { log.push('restored'); setTimeout(() => { eng._caps.textureFloatRender = false; eng._caps.textureHalfFloatRender = true; log.push('32-bit float render withdrawn, 16-bit kept'); }, 60); }, { once: true });
    const w = (ms) => new Promise((r) => setTimeout(r, ms));
    g.hideExtensions([]);
    g.lose(); await w(150); g.restore(); await w(150);
    return log;
  };
  if (want('half float only')) await scenario('half float only', halfOnly, { floatRender: false, packedDepth: false });

  const midRecovery = async () => {
    const g = window.__game.ctx;
    const log = [];
    const w = (ms) => new Promise((r) => setTimeout(r, ms));
    g.hideExtensions([]); // everything is back
    g.lose(); await w(120); g.restore();
    // wait for the recovery to be in its settle window (state 'settling'), then take the context away under it
    for (let i = 0; i < 100 && window.__game.ctx.state().recovery.state !== 'settling'; i++) await w(5);
    log.push(`state before the second loss: ${window.__game.ctx.state().recovery.state}`);
    g.lose(); await w(150); g.restore(); await w(100);
    return log;
  };
  if (want('mid-recovery (full caps again)')) await scenario('mid-recovery (full caps again)', midRecovery, { floatRender: true, packedDepth: false });

  const neverRestored = async () => {
    const g = window.__game.ctx;
    g.hideExtensions([]);
    g.lose(); // and nothing restores it
    return ['never restored'];
  };
  if (want('never restored')) await scenario('never restored', neverRestored, { floatRender: true, packedDepth: false, replaced: true });

  // an audit that keeps finding problems (injected: the first three audits (the three passes) report an unrepairable fault, as a context in a bad way would): the recovery must not settle for 'ok' with a broken engine,
  // it asks for a new canvas and context and the recovery on that one is judged by a clean audit (report 20261028-174630: 'recovered, 6 passes, audit still reports problems', then a dark view)
  const auditEscalation = async () => {
    const g = window.__game.ctx;
    g.hideExtensions([]);
    g.failAudits(3);
    g.lose(); await new Promise((r) => setTimeout(r, 150)); g.restore();
    return ['three audits report a fault'];
  };
  if (want('audit escalation')) await scenario('audit escalation', auditEscalation, { floatRender: true, packedDepth: false, replaced: true, injected: true });

  // a hidden page draws no frame; the sim keeps going; frames come back when it shows again
  if (want('hidden page')) {
    const f0 = failures.length;
    const hidden = await page.evaluate(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      const eng = window.__game.app.gs.scene; // scene.getFrameId() counts scene.render() calls (the engine's frameId counts loop ticks, drawn or not)
      const tick0 = window.__game.app.client.store.tick;
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      await w(100);
      const f1 = eng.getFrameId();
      const skipped1 = window.__game.ctx.state().gate.skipped;
      await w(1500);
      const f2 = eng.getFrameId();
      const skipped2 = window.__game.ctx.state().gate.skipped;
      const tick2 = window.__game.app.client.store.tick;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
      await w(600);
      const f3 = eng.getFrameId();
      return { rendered: f2 - f1, skipped: skipped2 - skipped1, ticked: tick2 - tick0, resumed: f3 - f2, hiddenFlag: window.__game.ctx.state().gate.hidden };
    });
    if (hidden.rendered !== 0) failures.push(`hidden page: ${hidden.rendered} frames were drawn while hidden`);
    if (hidden.skipped < 10) failures.push(`hidden page: the loop skipped only ${hidden.skipped} frames`);
    if (opts.tick && hidden.ticked < 5) failures.push(`hidden page: the sim ticked only ${hidden.ticked} times while hidden`);
    if (hidden.resumed < 10) failures.push(`hidden page: only ${hidden.resumed} frames after it showed again`);
    if (hidden.hiddenFlag) failures.push('hidden page: the gate still says hidden after it showed');
    steps.push({ label: 'hidden page', ...hidden, failed: failures.length - f0 });
  }

  // The texture stress (docs/client/context-loss.md "Texture leak stress"). Opt-in: name it in --only. A wide set of distinct unit types is spawned so many KTX2 textures are resident, then
  // `cycles` (default 20) forced losses of four patterns in turn run, each followed by: recovery finished, the picture like the one before (the blank 3D view of report 20261028-174630 fails
  // it), and a reading of the texture cache. The run fails when the cache, the compressed-texture count or MB, the scene's textures or the orphans grow past a small bound over the cycles.
  let stressStage = 'start';
  const stressRows = [];
  const textureStress = async () => {
    const f0 = failures.length;
    const t0 = Date.now();
    const cycles = opts.cycles ?? 20;
    const BOUND = { cache: 12, compressedCount: 10, compressedMb: 80, scene: 80, orphans: 2, cachePeakRatio: 6, ...(opts.bound ?? {}) };
    const metrics = () => page.evaluate(async () => {
      const g = window.__game;
      const cache = g.app.gs.engine.getLoadedTexturesCache();
      const mem = g.ctx.memory();
      const row = mem.rows.find((r) => r.what.startsWith('compressed'));
      const o = await g.ctx.orphans();
      const rc = g.ctx.state().recovery;
      return { cache: cache.length, pending: cache.filter((t) => t.isReady === false).length, scene: g.app.gs.scene.textures.length, cN: row?.count ?? 0, cMb: row?.mb ?? 0, totalMb: mem.totalMb, top: mem.rows.slice(0, 6).map((r) => `${r.what.slice(0, 18)} ${r.count} ${r.mb}`), orphans: o.orphans, rec: { state: rc.state, recoveries: rc.recoveries, attempts: rc.attempts, restarts: rc.restarts, ms: rc.lastMs, audit: rc.lastAudit === null ? null : rc.lastAudit.ok } };
    });
    stressStage = 'spawn';
    const spawned = await page.evaluate((max) => {
      const g = window.__game, app = g.app, cam = app.cam;
      const cat = app.client.catalog;
      const names = [...cat.keys()].filter((k) => k.startsWith('u2050.') && (cat.get(k).kinds ?? []).some((x) => x === 'vehicle' || x === 'infantry' || x === 'aircraft') && !(cat.get(k).kinds ?? []).includes('structure')).slice(0, max);
      names.forEach((t, i) => app.client.command({ type: 'debug.spawn', player: 1, template: t, owner: 1, pos: { x: cam.x - 60 + (i % 10) * 12, y: cam.y - 40 + Math.floor(i / 10) * 12, z: 0 }, yaw: 0 }));
      return names.length;
    }, opts.units ?? 80);
    // the textures of what was spawned decode for a while (seconds at 4K): wait for the cache to stop growing and nothing to be pending
    stressStage = 'waiting for the spawned units to load';
    let last = -1, still = 0;
    for (let i = 0; i < 120 && still < 4; i++) {
      await sleep(1000);
      const m = await metrics();
      still = m.pending === 0 && m.cache === last ? still + 1 : 0;
      last = m.cache;
    }
    // the world is held still for the run (the AIs would otherwise build new unit types, whose textures are a growth that is not the recovery's): every reading is of the same set of units
    await page.evaluate(() => window.__game.app.client.pause());
    await sleep(1500);
    stressStage = 'first reading';
    const start = await metrics();
    const rows = stressRows;
    const lose = {
      single: async () => { const g = window.__game.ctx; const w = (ms) => new Promise((r) => setTimeout(r, ms)); g.hideExtensions([]); g.lose(); await w(150); g.restore(); await w(100); return {}; },
      'double 1ms': async () => {
        const g = window.__game.ctx; const c = window.__game.app.gs.canvas; const w = (ms) => new Promise((r) => setTimeout(r, ms));
        g.hideExtensions([]);
        g.lose(); await w(1); c.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        await w(150); g.restore(); await w(1); c.dispatchEvent(new Event('webglcontextrestored'));
        await w(100); return {};
      },
      'loss in settle': async () => {
        const g = window.__game.ctx; const w = (ms) => new Promise((r) => setTimeout(r, ms));
        g.hideExtensions([]); g.lose(); await w(120); g.restore();
        for (let i = 0; i < 100 && g.state().recovery.state !== 'settling'; i++) await w(5);
        g.lose(); await w(150); g.restore(); await w(100); return {};
      },
      'loss mid-rebuild': async () => {
        const g = window.__game.ctx; const eng = window.__game.app.gs.engine; const w = (ms) => new Promise((r) => setTimeout(r, ms));
        g.hideExtensions([]); g.lose(); await w(120); g.restore();
        for (let i = 0; i < 400 && g.state().recovery.state !== 'rebuilding'; i++) await w(5);
        await w(60);
        const pendingAtLoss = eng.getLoadedTexturesCache().filter((t) => t.isReady === false).length;
        g.lose(); await w(150); g.restore(); await w(100); return { pendingAtLoss };
      },
    };
    lose['storm x6'] = async () => {
      // the report's minute: a loss and a restore, then the next one as soon as the recovery has begun its rebuild, six times, with the loads of each still in flight
      const g = window.__game.ctx; const w = (ms) => new Promise((r) => setTimeout(r, ms));
      g.hideExtensions([]);
      for (let i = 0; i < 6; i++) { g.lose(); await w(100); g.restore(); await w(i % 2 === 0 ? 450 : 120); }
      return {};
    };
    const names = Object.keys(lose);
    // the largest the engine's texture cache gets while a cycle runs (Babylon's rebuild puts a proxy in it for every texture it re-requests, and a second restore rebuilds the proxies too)
    await page.evaluate(() => { const eng = window.__game.app.gs.engine; window.__cp = { max: 0 }; if (window.__cpTimer) clearInterval(window.__cpTimer); window.__cpTimer = setInterval(() => { const n = eng.getLoadedTexturesCache().length; if (n > window.__cp.max) window.__cp.max = n; }, 20); });
    const firstPic = await grab();
    let stuck = null; // a page that stops answering (the cache of thousands of proxies, a main thread that never frees) is a failure with the rows so far, not a crash
    try {
    for (let i = 0; i < cycles; i++) {
      const pat = names[i % names.length];
      stressStage = `cycle ${i + 1} (${pat})`;
      const pre = await grab();
      const rec0 = (await metrics()).rec.recoveries;
      await page.evaluate(() => { window.__cp.max = 0; });
      const extra = await page.evaluate(lose[pat]);
      const t1 = Date.now();
      const done = await page.waitForFunction((r) => { const s = window.__game.ctx.state(); return s.recovery.state === 'ok' && !s.contextLost && s.recovery.recoveries > r; }, rec0, { timeout: 60000 }).then(() => true, () => false);
      const recoveryMs = Date.now() - t1;
      // loads still in flight are waited for (20 s), as the check of the sequences does: the reading is of a settled engine
      // the peak of orphans over the wait is kept: the purge of `textureLeaks.ts` frees copies every 2 s, which hides a leak from a reading taken at the end
      let orphPeak = 0;
      if (!opts.rapid) {
        for (let k = 0; k < 40; k++) { const mm = await metrics(); orphPeak = Math.max(orphPeak, mm.orphans); if (mm.pending === 0 && k > 0) break; await sleep(500); }
        await sleep(600);
      } else { await sleep(1200); orphPeak = (await metrics()).orphans; } // rapid: no wait for the loads, but a second for the shaders to compile (a frame drawn the instant the recovery says ok still lacks half its detail)
      const m = await metrics();
      orphPeak = Math.max(orphPeak, m.orphans);
      const cachePeak = await page.evaluate(() => window.__cp.max);
      const post = await grab();
      const pic = compare(pre, post);
      const sh = await page.evaluate(() => window.__game.resizeState().battlefield);
      rows.push({ i: i + 1, pat, done, recoveryMs, cache: m.cache, cN: m.cN, cMb: m.cMb, scene: m.scene, orphans: m.orphans, orphPeak, cachePeak, totalMb: m.totalMb, pending: m.pending, attempts: m.rec.attempts, restarts: m.rec.restarts, auditOk: m.rec.audit, medTile: +pic.medTile.toFixed(1), edge: +pic.edgeRatio.toFixed(2), flat: pic.flatTiles, nonBlack: +(sh.nonBlack / sh.samples).toFixed(2), ...extra });
      const r = rows[rows.length - 1];
      const t = (n) => `texture stress cycle ${r.i} (${pat}): ${n}`;
      if (!done) failures.push(t('the recovery did not complete in 60 s'));
      if (done && m.rec.audit === false) failures.push(t('the recovery reports ok but its audit still reports problems (the view can be broken: the report of 20261028-174630)'));
      if (gate('picture')) {
        if (pic.medTile > PIC.medTile) failures.push(t(`picture: median tile colour distance ${pic.medTile.toFixed(1)} from the frame before the loss (limit ${PIC.medTile})`));
        if (pic.edgeRatio < PIC.edgeLow || pic.edgeRatio > PIC.edgeHigh) failures.push(t(`picture: detail is ${pic.edgeRatio.toFixed(2)} of the frame before the loss`));
        if (sh.nonBlack / sh.samples < 0.7) failures.push(t(`picture: only ${sh.nonBlack} of ${sh.samples} samples drew something`));
      }
      if (!done) break;
    }
    } catch (err) { stuck = err instanceof Error ? err.message : String(err); failures.push(`texture stress: ${stuck} (after ${rows.length} cycles)`); }
    // growth over the cycles against the settled reading before the first loss. (Judged from the first cycle's reading instead, a leak that happens in cycle 2 would hide in the baseline.)
    let fin = start;
    if (stuck === null) {
      try { for (let k = 0; k < 60 && (await metrics()).pending > 0; k++) await sleep(500); fin = await metrics(); } catch (err) { failures.push(`texture stress: ${err instanceof Error ? err.message : String(err)} (final reading)`); }
    } else fin = rows.length > 0 ? { ...start, cache: rows[rows.length - 1].cache, cN: rows[rows.length - 1].cN, cMb: rows[rows.length - 1].cMb, scene: rows[rows.length - 1].scene, orphans: rows[rows.length - 1].orphans } : start;
    const z = rows.length === 0 ? null : { ...rows[rows.length - 1], cache: fin.cache, cN: fin.cN, cMb: fin.cMb, scene: fin.scene, orphans: fin.orphans };
    if (z) {
      const cpk = Math.max(...rows.map((r) => r.cachePeak));
      if (cpk > BOUND.cachePeakRatio * start.cache) failures.push(`texture stress: the texture cache reached ${cpk} entries (${(cpk / start.cache).toFixed(1)}x the ${start.cache} before the first loss, limit ${BOUND.cachePeakRatio}x): rebuild proxies compounding; per cycle ${rows.map((x) => x.cachePeak).join(' ')}`);
      const peak = Math.max(...rows.map((r) => r.orphPeak));
      if (peak > BOUND.orphans) failures.push(`texture stress: up to ${peak} orphaned textures at once (limit ${BOUND.orphans}), per cycle: ${rows.map((x) => x.orphPeak).join(' ')}`);
      const grew = (name, v, limit, list) => { if (v > limit) failures.push(`texture stress: ${name} grew by ${+v.toFixed(1)} over ${rows.length} cycles (limit ${limit}): ${start[list]} then ${rows.map((x) => x[list]).join(' ')}, final ${fin[list]}`); };
      grew('texture cache', z.cache - start.cache, BOUND.cache, 'cache');
      grew('compressed textures', z.cN - start.cN, BOUND.compressedCount, 'cN');
      grew('compressed MB', z.cMb - start.cMb, BOUND.compressedMb, 'cMb');
      grew('scene textures', z.scene - start.scene, BOUND.scene, 'scene');
      grew('orphaned textures', z.orphans - start.orphans, BOUND.orphans, 'orphans');
    }
    await page.evaluate(() => { clearInterval(window.__cpTimer); window.__game.app.client.resume(); }).catch(() => {});
    if (opts.rapid && stuck === null && gate('picture')) {
      const last = compare(firstPic, await grab());
      if (last.medTile > PIC.medTile || last.edgeRatio < PIC.edgeLow || last.edgeRatio > PIC.edgeHigh) failures.push(`texture stress: after the last cycle and the loads the picture differs from the one before the first loss (median tile colour distance ${last.medTile.toFixed(1)}, detail ${last.edgeRatio.toFixed(2)})`);
    }
    steps.push({ label: 'texture stress', ms: Date.now() - t0, spawned, start, rows, failed: failures.length - f0 });
    };
  if (opts.only?.includes('texture stress')) {
    try { await textureStress(); } catch (err) { failures.push(`texture stress: ${err instanceof Error ? err.message : String(err)} at: ${stressStage}; cycles done: ${stressRows.map((r) => `${r.i}:${r.pat}:cache ${r.cache}`).join(', ')}`); steps.push({ label: 'texture stress', stage: stressStage, rows: stressRows }); } // a page that stops answering is a result, not a crash of the check
  }

  page.off('console', onConsole);
  const final = await page.evaluate(() => ({ audit: window.__game.ctx.audit(), mem: window.__game.ctx.memory() })).catch((err) => { failures.push(`the page stopped answering before the final reading: ${err instanceof Error ? err.message : String(err)}`); return { audit: null, mem: { totalMb: null } }; });
  return { ok: failures.length === 0, failures, base: +base.toFixed(3), memoryMb: { before: baseline.mem.totalMb, after: final.mem.totalMb }, steps };
}

const [cmd, ctx] = process.argv.slice(2);
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const c = CONTEXTS[ctx];
  const flag = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
  const optsOf = () => {
    const only = flag('--only');
    const num = (n) => (flag(n) === null ? undefined : Number(flag(n)));
    return { click: c.click, tick: c.tick, only: only === null ? null : only.split(','), gates: flag('--gates') === null ? null : flag('--gates').split(','), cycles: num('--cycles'), rapid: process.argv.includes('--rapid'), units: num('--units'), bound: flag('--bound') === null ? undefined : JSON.parse(flag('--bound')) };
  };
  if (cmd === 'plan' && c) {
    console.log(`# 1. browser_tabs new (then select) with:\n${flag('--base') ?? 'http://127.0.0.1:7128'}/?${c.query}\n# 2. browser_run_code_unsafe with:  node scripts/context-loss-check.mjs code ${ctx}`);
  } else if (cmd === 'code' && c) {
    console.log(`async (page) => (${contextLossCheck.toString()})(page, ${JSON.stringify(optsOf())})`);
  } else if (cmd === 'run' && c) {
    // the VM browser (docs/qa/vm-browser.md): CDP_URL from `vm-browser.sh up`, no Playwright needed. node scripts/context-loss-check.mjs run 2050 --base http://127.0.0.1:7121 --only 'texture stress' [--cycles 20] [--units 80] [--res 1600x1000]
    const { openPage } = await import('./qa/vm-browser/cdp-page.mjs');
    const cdp = process.env.CDP_URL;
    if (!cdp) { console.error('CDP_URL is not set (vm-browser.sh up prints it)'); process.exit(2); }
    const res = (flag('--res') ?? '1600x1000').split('x').map(Number);
    const extra = (flag('--extra') ?? '');
    const page = await openPage(cdp, `${flag('--base') ?? 'http://127.0.0.1:7128'}/?${c.query}${extra}`, { width: res[0], height: res[1], dpr: Number(flag('--dpr') ?? 1) });
    try {
      const out = await contextLossCheck(page, optsOf());
      console.log(JSON.stringify(out, null, 1));
      process.exitCode = out.ok ? 0 : 1;
    } catch (err) {
      console.log(JSON.stringify({ ok: false, failures: [`the check stopped: ${err instanceof Error ? err.message : String(err)}`], steps: [] }, null, 1));
      process.exitCode = 1;
    } finally { await page.close().catch(() => {}); }
  } else {
    console.error('usage: context-loss-check.mjs plan|code|run <zh|2050|editor> [--base url] [--only labels] [--cycles N] [--units N]');
    process.exit(2);
  }
}
