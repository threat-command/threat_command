#!/usr/bin/env node
// The supply-gathering check for the 2050 audit (docs/components/supply-visuals.md, docs/qa-audit-2050.md): one Ferry, one Hauler and one Tinker work the supply dock nearest the first start
// while a Depot takes the loads, and the script records, for each stage of the work, what the unit layer is drawing and a screenshot of it.
//
//   node scripts/audit-supply.mjs [--base http://127.0.0.1:7126] [--cdp http://127.0.0.1:9225] [--out /private/tmp/claude-501/tc-audit/supply]
//
// Needs the dev server for apps/game (`npx vite --port 7126 --strictPort --host 127.0.0.1` in apps/game, GEN_CONTENT_DIR = the downloaded 2050 art) and Agent Brave over CDP. It opens one page
// (`qa=supply-audit`), closes it at the end, and writes only under --out: supply-audit.json and the PNGs. It judges nothing by eye: each stage has a numeric condition on the rig
// (`UnitLayer.supplyProbe`) that must hold, and the process exits 1 when one does not.
import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const BASE = flag('--base', 'http://127.0.0.1:7126');
const CDP = flag('--cdp', 'http://127.0.0.1:9225');
const OUT = flag('--out', '/private/tmp/claude-501/tc-audit/supply');

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE, 'playwright-core'].filter(Boolean);
  // PLAYWRIGHT_PROJECTS_DIR: a folder of checkouts to look in for a playwright-core install (unset: only PLAYWRIGHT_CORE and the module path)
  const projects = process.env.PLAYWRIGHT_PROJECTS_DIR ?? '';
  if (projects !== '' && existsSync(projects)) for (const d of readdirSync(projects)) candidates.push(join(projects, d, 'node_modules/playwright-core/index.mjs'));
  for (const c of candidates) {
    try { const m = await import(c.endsWith('.mjs') || c.startsWith('playwright') ? c : join(c, 'index.mjs')); return (m.default ?? m).chromium; } catch { /* next */ }
  }
  throw new Error('playwright-core not found: set PLAYWRIGHT_CORE to its directory or index.mjs');
}

mkdirSync(OUT, { recursive: true });
const chromium = await loadPlaywright();
const browser = await chromium.connectOverCDP(CDP);
const ctx = browser.contexts()[0];
const page = await ctx.newPage();
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${JSON.stringify(detail)}`); };
try {
  await page.goto(`${BASE}/?game=2050&mapseed=1&side=argent&ai=easy&cash=20000&qa=supply-audit`);
  await page.bringToFront();
  await page.waitForFunction(() => window.__game && window.__game.app, null, { timeout: 90000 });
  await page.evaluate(() => window.__game.ready);
  await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    const g = window.__game, app = g.app, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = app.mapInfo.start1, h = (x, y) => app.mapInfo.heightAt(x, y);
    g.reveal();
    g.debugCommand({ type: 'debug.giveMoney', player: 1, to: 1, amount: 200000 });
    const d = g.objects().filter((o) => o.template === 'u2050.SupplyDock').sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
    const spawn = async (template, x, y) => {
      const before = new Set(g.objects().map((o) => o.id));
      g.debugCommand({ type: 'debug.spawn', player: 1, template, owner: 1, pos: { x, y, z: h(x, y) }, yaw: 0 });
      for (let i = 0; i < 80; i++) { await sleep(50); const o = g.objects().find((o) => !before.has(o.id) && o.template === template); if (o) return o.id; }
      return null;
    };
    const q = (window.__qa = { dock: d.id, dockPos: [d.x, d.y] });
    q.depot = await spawn('u2050.Depot', d.x - 200, d.y + 60);
    q.ferry = await spawn('u2050.Ferry', d.x - 120, d.y + 140);
    q.hauler = await spawn('u2050.Hauler', d.x - 90, d.y + 40);
    q.tinker = await spawn('u2050.Tinker', d.x - 70, d.y + 90);
    app.client.command({ type: 'dock', player: 1, objects: [q.ferry, q.hauler, q.tinker], target: q.dock });
  });

  /** Stages of the Ferry: the first sample that satisfies `when` is photographed and checked. */
  const stages = [
    ['approach', (s) => s.h > 90 && s.mode === null && s.sup === 0, (s) => s.rig.clawLine === 0],
    ['line-down', (s) => s.mode === 'gather' && s.p > 0.2 && s.p < 0.3, (s) => s.rig.clawLine > 3],
    ['claw-grab', (s) => s.mode === 'gather' && s.p > 0.4 && s.p < 0.46, (s) => s.rig.clawLine > 15 && s.rig.held],
    ['lift', (s) => s.mode === 'gather' && s.p > 0.62 && s.p < 0.72, (s) => s.rig.held && s.rig.clawLine > 0 && s.rig.clawLine < 25],
    ['carry', (s) => s.mode === null && s.sup >= 4 && s.h > 80, (s) => s.rig.bundleCrates === s.sup && !s.rig.grounded],
    // taken at the first sample where the sling is down, or at p 0.44 (still before the release at 0.5) if it never was: sampling at the first sample past 0.2 caught the start of the lowering, which is not a defect
    // the sling's extension below its stowed length is what lowers the bundle: it must be several units, with the bundle's own height already accounted for in the rig's reach
    ['deliver-lowering', (s) => s.mode === 'deliver' && s.p > 0.2 && s.p < 0.5 && (s.rig.slingExtra > 3.5 || s.p > 0.44), (s) => s.rig.slingExtra > 3.5],
    ['deliver-released', (s) => s.mode === 'deliver' && s.p > 0.5 && s.p < 0.58, (s) => s.rig.grounded],
    ['deliver-taken', (s) => s.mode === 'deliver' && s.p > 0.93, (s) => s.rig.grounded],
  ];
  const taken = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 240000 && taken.size < stages.length) {
    const s = await page.evaluate(() => {
      const a = window.__game.app, q = window.__qa, p = a.client.store.cur.get(q.ferry);
      if (!p) return null;
      // follow the Ferry: the camera looks at the ground point its view ray through the aircraft meets, which is `height / tan(pitch)` beyond it along the view (yaw 0 looks toward +y). A
      // fixed offset from the ground position framed empty ground whenever the Ferry was up at 80-90 units (the approach and carry shots).
      const pitch = 38;
      const above = p.z - a.mapInfo.heightAt(p.x, p.y);
      // ...and stands 140 units back along that ray from the aircraft, so a Ferry at 90 up is not on top of the lens (the camera sits `zoom * sin(pitch)` above the ground point)
      const rad = (pitch * Math.PI) / 180;
      a.setCameraPose({ x: p.x, y: p.y + Math.max(0, above) / Math.tan(rad), zoom: 140 + Math.max(0, above) / Math.sin(rad), yaw: 0, pitchDeg: pitch });
      const probe = a.units.supplyProbe(q.ferry).rig;
      return { h: above, mode: p.gatherMode, p: p.gatherProgress, sup: p.supply, rig: probe, screen: a.pickables().find((k) => k.id === q.ferry) ?? null, view: { w: a.gs.width, h: a.gs.height } };
    });
    if (s === null) { check('the Ferry stays alive', false, {}); break; }
    for (const [name, when, ok] of stages) {
      if (taken.has(name) || s.rig === null || !when(s)) continue;
      taken.add(name);
      await page.screenshot({ path: join(OUT, `ferry-${name}.png`) });
      // the shot must frame the Ferry: on screen, in the middle of the view above the control bar (the bottom fifth of the page)
      const framed = s.screen !== null && s.screen.sx > s.view.w * 0.2 && s.screen.sx < s.view.w * 0.8 && s.screen.sy > s.view.h * 0.1 && s.screen.sy < s.view.h * 0.62;
      check(`ferry ${name}`, ok(s) && framed, { height: Math.round(s.h * 10) / 10, mode: s.mode, progress: Math.round(s.p * 100) / 100, supply: s.sup, framed, screen: s.screen ? { sx: Math.round(s.screen.sx), sy: Math.round(s.screen.sy) } : null, rig: s.rig });
    }
    await page.waitForTimeout(40);
  }
  for (const [name] of stages) if (!taken.has(name)) check(`ferry ${name}`, false, { reason: 'never reached' });

  // the ground gatherers: a crate per box while loaded, none when empty
  const ground = await page.evaluate(async () => {
    const a = window.__game.app, q = window.__qa, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const seen = { haulerMax: 0, haulerEmptyAfter: false, tinkerMax: 0 };
    for (let i = 0; i < 1400; i++) {
      const hp = a.client.store.cur.get(q.hauler), tp = a.client.store.cur.get(q.tinker);
      const hb = a.units.supplyProbe(q.hauler).bedCrates, tb = a.units.supplyProbe(q.tinker).bedCrates;
      if (hp.supply !== hb) return { mismatch: ['hauler', hp.supply, hb], seen };
      if (tp.supply !== tb) return { mismatch: ['tinker', tp.supply, tb], seen };
      seen.haulerMax = Math.max(seen.haulerMax, hb);
      seen.tinkerMax = Math.max(seen.tinkerMax, tb);
      if (seen.haulerMax >= 4 && hb === 0) seen.haulerEmptyAfter = true;
      if (seen.haulerEmptyAfter && seen.tinkerMax >= 1) break;
      await sleep(100);
    }
    return { seen };
  });
  check('hauler and tinker show a crate per box carried, never more or fewer', ground.mismatch === undefined, ground.mismatch ?? ground.seen);
  check('the Hauler loaded to 4 and showed none after the drop-off', ground.seen.haulerMax === 4 && ground.seen.haulerEmptyAfter, ground.seen);
  check('the Tinker showed its crate', ground.seen.tinkerMax === 1, ground.seen);
} finally {
  await page.close().catch(() => undefined);
  await browser.close().catch(() => undefined); // disconnects only: the shared browser stays up
  writeFileSync(join(OUT, 'supply-audit.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
