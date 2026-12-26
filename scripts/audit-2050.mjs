#!/usr/bin/env node
// The 2050 audit harness: one procedure, run for every unit and structure of Argent, Kiln and Fray in a real browser, producing data and screenshots a reviewer can judge.
//
//   node scripts/audit-2050.mjs [--faction argent|kiln|fray|null-directive|all] [--only Sabre,Warden] [--limit N] [--out DIR] [--base URL] [--cdp URL] [--parallel] [--resume] [--redo] [--ranges-only] [--reports-only] [--shot-timeout MS]
//
// It needs a dev server for apps/game (npx vite --port 7122 --strictPort --host 127.0.0.1 from apps/game, with GEN_CONTENT_DIR pointing at the downloaded 2050 art) and a browser reachable
// over CDP (Agent Brave through the tiler at http://127.0.0.1:9225). It opens its own pages, one per faction, and closes them at the end. It drives the game by the dev-only `window.__game`
// hooks (apps/game/src/main.ts) and by the same pointer events a player makes; see scripts/audit-2050.page.js for what it reads. It writes only under --out (default
// /private/tmp/claude-501/tc-audit/harness): results.json, <faction>/<Name>/*.png, a contact sheet per subject, index.html and findings.md. It contains and writes no Zero Hour data.
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { loadStatic, analyze, crossSoundFlags, soundMatrixMarkdown, findingsMarkdown, indexHtml, subjectHtml, motionStats, fireStats, arenaLeftovers, prereqUpgrades, techStructures, FACTIONS } from './audit-2050-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] ?? true) : dflt; };
const has = (name) => args.includes(name);
const OUT = resolve(flag('--out', '/private/tmp/claude-501/tc-audit/harness'));
const BASE = flag('--base', 'http://127.0.0.1:7122');
const CDP = flag('--cdp', 'http://127.0.0.1:9225');
const SEED = flag('--seed', '1');
const only = flag('--only') ? String(flag('--only')).split(',').map((s) => s.trim().toLowerCase()) : null;
const limit = flag('--limit') ? Number(flag('--limit')) : Infinity;
const factionArg = flag('--faction', 'all');
const factions = factionArg === 'all' ? FACTIONS : String(factionArg).split(',');
const RESUME = has('--resume');
const RANGES_ONLY = has('--ranges-only'); // only the range-circle stage, over the armed subjects, updating the saved records
const REDO = has('--redo'); // re-run the selected subjects and replace their records in the saved results, keeping the rest
const started = new Date().toISOString();

const ARENA = { x: 700, y: 1000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v);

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

const st = loadStatic(ROOT);
const pageLib = readFileSync(join(here, 'audit-2050.page.js'), 'utf8');

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
class Runner {
  constructor(ctx, faction) {
    this.ctx = ctx; this.faction = faction; this.page = null; this.log = (...m) => console.log(`[${faction}]`, ...m);
    this.keep = new Set(); // object ids of the faction's start objects and tech base: never removed from the arena (set by prepareFaction, ensureTech adds to it)
    this.upgrades = []; // player upgrades the tech base's prerequisites name, granted by ensureTech
  }

  async open() {
    this.page = await this.ctx.newPage();
    const page = this.page;
    page.on('pageerror', (e) => { (this.pageErrors ??= []).push(String(e).slice(0, 300)); });
    const url = `${BASE}/?game=2050&mapseed=${SEED}&side=${this.faction}&ai=easy&cash=20000&dev=1&qa=harness-${this.faction}`;
    await page.goto(url);
    await page.bringToFront().catch(() => undefined);
    await page.waitForFunction(() => window.__game && window.__game.app, null, { timeout: 90000 });
    await page.evaluate(() => window.__game.ready);
    await page.waitForTimeout(2500);
    await page.evaluate(pageLib);
    this.vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
    // one real left click on empty canvas so the audio context is allowed to start (the harness's own pointer events are not user gestures)
    await page.mouse.click(this.vp.w * 0.5, this.vp.h * 0.25).catch(() => undefined);
    await this.P('setup');
    this.map = await this.E(() => window.__game.app.client.ready.map);
    this.start = await this.E(() => window.__game.app.mapInfo.start1);
  }
  async close() { try { await this.page?.close(); } catch { /* gone */ } }

  /** A real mouse click on a control-bar button (the bar listens to pointer events on its container). */
  async clickButton(command) {
    const r = await this.P('buttonRect', command);
    if (!r.ok) return r;
    await this.page.mouse.move(r.x, r.y);
    await this.page.mouse.click(r.x, r.y, { delay: 40 });
    await sleep(250);
    return { ok: true };
  }
  /** Calls window.__audit[name](...args) in the page. */
  P(name, ...a) { return this.page.evaluate(([n, x]) => window.__audit[n](...x), [name, a]); }
  E(fn, arg) { return this.page.evaluate(fn, arg); }
  async sleep(ms) { await sleep(ms); }

  // ---- screenshots -----------------------------------------------------------------------------------------------------------------------------------------------------
  /** Takes a screenshot into the subject folder; `around` clips to a window about a page point. Returns the file stem. */
  async shot(dir, name, around = null, size = { w: 760, h: 480 }) {
    mkdirSync(dir, { recursive: true });
    const opts = { path: join(dir, `${name}.png`), scale: 'css', timeout: Number(flag('--shot-timeout', 20000)) };
    if (around) {
      const w = Math.min(size.w, this.vp.w), h = Math.min(size.h, this.vp.h);
      const x = Math.max(0, Math.min(this.vp.w - w, around.x - w / 2)), y = Math.max(0, Math.min(this.vp.h - h, around.y - h / 2));
      opts.clip = { x, y, width: w, height: h };
    }
    try { await this.page.screenshot(opts); return name; } catch (e) { this.log(`screenshot ${name} failed: ${String(e).slice(0, 120)}`); return null; }
  }
  /** A screenshot clipped about an object's screen position. */
  async shotAt(dir, name, id, size) { const s = await this.P('screenOf', id); return this.shot(dir, name, s, size); }

  // ---- arena -------------------------------------------------------------------------------------------------------------------------------------------------------------
  /** A clean arena for the next subject: the match's tracked and untracked leftovers removed and confirmed gone, the wrecks cleared, the other player's stragglers swept. Returns what was removed. */
  async reset() {
    await this.P('resetLogs');
    await this.P('resume');
    await this.P('speed', 1);
    const arena = await this.clearArena();
    await this.P('clearWrecks');
    await this.P('clearSelection');
    await this.P('ranges', 0, false);
    await this.P('sweep', ARENA.x, ARENA.y, 900);
    await this.P('cam', null);
    return arena;
  }
  /** Kills every live object of the two players that is not kept (the faction's start objects and tech base), then waits until the game confirms none is left. Throws if one is. */
  async clearArena() {
    const leftover = arenaLeftovers(await this.P('liveObjects'), this.keep);
    if (leftover.length) await this.P('kill', leftover.map((o) => o.id));
    let remaining = leftover;
    for (let i = 0; i < 60 && remaining.length > 0; i++) {
      await sleep(100);
      remaining = arenaLeftovers(await this.P('liveObjects'), this.keep);
    }
    if (remaining.length > 0) throw new Error(`arena not clean: ${remaining.map((o) => `${o.template}#${o.id} (owner ${o.owner})`).join(', ')} still live after the kill`);
    return { removed: leftover.map((o) => o.template) };
  }
  async spawnReady(template, owner, x, y, yaw, notes) {
    const id = await this.P('spawn', template, owner, x, y, yaw);
    if (id === null) { notes.push(`could not spawn ${template}`); return null; }
    const ok = await this.P('waitSkin', id, 30000);
    if (!ok) notes.push(`${template} art did not finish loading in 30 s`);
    return id;
  }
  /** Target for the attack stage: a sturdy structure for ground weapons, an aircraft when the weapon can only hit the air. */
  targetFor(subj) {
    const w = subj.weapons[0];
    const t = w?.targets ?? [];
    const groundOk = t.length === 0 || t.includes('ground'); // the target classes are `ground` and `airborneVehicle`: only the first is a thing on the ground
    return groundOk ? 'u2050.Depot' : 'u2050.Comet';
  }
  zoomFor(subj) { const g = subj.geometry ?? {}; const r = Math.max(g.majorRadius ?? 10, g.minorRadius ?? 10); return Math.max(200, Math.min(520, 200 + (r - 12) * 3)); }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** The audit of one subject. `rec` is filled as it goes and returned whatever happens. */
async function auditSubject(R, subj, dir) {
  const rec = { id: subj.id, name: subj.name, label: subj.label, faction: subj.faction, category: subj.category, buildable: subj.buildable, harnessNotes: [], runs: {}, sound: {}, shots: [], startedAt: new Date().toISOString() };
  const notes = rec.harnessNotes;
  const shot = async (name, around, size) => { const s = await R.shot(dir, name, around, size); if (s) rec.shots.push(s); return s; };
  const t0 = Date.now();
  const unit = subj.category === 'unit';
  const zoomClose = R.zoomFor(subj);
  const C = ARENA;
  let id = null;
  try {
    rec.arena = await R.reset();
    await ensureTech(R, subj.category === 'structure' && subj.buildable ? subj.id : null);
    await R.P('cam', C.x, C.y, 700, 35);
    if (unit || !subj.buildable) {
      id = await R.spawnReady(subj.id, 1, C.x, C.y, 0, notes);
    } else {
      const built = await constructStructure(R, subj, dir, rec, shot);
      id = built.id;
    }
    if (id === null) { rec.error = 'subject could not be placed in the arena'; return rec; }
    rec.meta = { arena: C, zoomClose };
    rec.nodes = await R.P('nodes', id);
    rec.models = { ...(await modelsStage(R, id, subj)) };
    const pose0 = await R.P('state', id);
    const at = { x: pose0.x, y: pose0.y };

    // idle, default zoom and close-up, with the pixel probes
    await camFor(R, subj, id, at, 821);
    await R.sleep(900);
    await shot('default', null);
    rec.pixels = { default: await R.P('pixels', id) };
    await camFor(R, subj, id, at, zoomClose, 30);
    await R.sleep(900);
    await shot('idle', await R.P('screenOf', id), { w: 760, h: 480 });
    rec.pixels.close = await R.P('pixels', id);

    // select through the UI: the select sound and, with the unit selected, the health bar, ring and footprint against the model
    const sel = await R.P('uiSelect', id);
    rec.sound.select = sel.sound;
    if (!sel.ok) notes.push('UI left-click did not select the subject');
    await R.sleep(500);
    rec.proportions = { close: await R.P('proportions', id) };
    await shot('selected', await R.P('screenOf', id), { w: 760, h: 480 });
    await camFor(R, subj, id, at, 821);
    await R.sleep(700);
    rec.proportions.default = await R.P('proportions', id);
    await shot('default-selected', await R.P('screenOf', id), { w: 520, h: 340 });
    await camFor(R, subj, id, at, zoomClose + 60, 82);
    await R.sleep(800);
    await shot('top-ring', await R.P('screenOf', id), { w: 760, h: 480 });
    rec.proportions.top = await R.P('proportions', id);

    // range circles (F2 overlay), top-down at a zoom that fits the largest range
    const maxRange = Math.max(0, ...subj.weapons.map((w) => w.range ?? 0));
    if (subj.armed) {
      await R.P('cam', at.x, at.y, Math.max(360, Math.min(2600, maxRange * 4.3)), 70);
      rec.rangeCircles = await R.P('ranges', id, true);
      await R.sleep(500);
      await shot('ranges', null);
      await R.P('ranges', id, false);
    }

    // movement: a move order by right-click, sampled while it turns and drives
    if (unit && subj.mobile) await moveStage(R, subj, id, rec, shot, dir);
    else if (unit) notes.push('no locomotor speed in the ruleset: the move stage was skipped');

    // weapon: an attack order by right-click on an enemy, a frame on the first shot and on the first impact
    if (subj.armed) await attackStage(R, subj, id, rec, shot, dir);

    // production (structures)
    if (!unit) rec.production = await productionStage(R, subj, id, dir, rec, shot);

    // damage, then death. A unit that has flown or driven away from the arena (aircraft that leave the map, a long move) is replaced by a fresh one at the arena first:
    // the other player's guns are spawned beside it and a spawn point near the map's edge can be off the map. The replacement is made the way the first one was.
    let target = id;
    if (unit) {
      const pNow = await R.P('state', id);
      if (!pNow || subj.aircraft || Math.hypot(pNow.x - C.x, pNow.y - C.y) > 260) {
        await R.P('kill', [id]);
        await R.P('cam', C.x, C.y, 700, 35);
        const again = await R.spawnReady(subj.id, 1, C.x, C.y, 0, notes);
        if (again !== null) { target = again; notes.push('the damage and death stages ran on a fresh copy spawned at the arena (the first one had left it)'); await R.sleep(800); }
      }
    }
    await damageStage(R, subj, target, rec, shot, dir);
    await deathStage(R, subj, target, rec, shot, dir);
    rec.errors = await R.P('errors');
  } catch (e) {
    rec.error = String(e?.stack ?? e).slice(0, 600);
  } finally {
    rec.elapsedS = Math.round((Date.now() - t0) / 1000);
    try { await R.reset(); } catch { /* the page may be gone */ }
  }
  return rec;
}

async function modelsStage(R, id, subj) {
  const parts = await R.P('models', id);
  const states = (parts ?? []).flatMap((p) => p.states.map((s) => s.model).filter(Boolean));
  const wreck = await R.P('wreckInfo', subj.id);
  return { parts: (parts ?? []).map((p) => ({ renderer: p.renderer, states: p.states.length, models: [...new Set(p.states.map((s) => s.model).filter(Boolean))] })), idleModel: parts?.[0]?.shownModel ?? null, distinctModels: new Set(states).size, hasWreck: wreck.hasWreckSkin, wreckBinding: subj.art?.wreck ?? null };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
async function moveStage(R, subj, id, rec, shot, dir) {
  const notes = rec.harnessNotes;
  const speed = subj.loco?.speed || 30;
  const L = 230;
  const p0 = await R.P('state', id);
  const target = { x: p0.x - L, y: p0.y + (subj.aircraft ? 0 : 0) };
  await R.P('cam', p0.x - L / 2, p0.y, 430, 38);
  await R.sleep(500);
  const sel = await R.P('uiSelect', id);
  if (!sel.ok) notes.push('move stage: could not select the unit again');
  const m0 = await R.P('state', id);
  const sampleMs = 3300;
  const sampling = R.P('sample', id, sampleMs, 100);
  const order = await R.P('uiRightClickGround', target.x, target.y);
  rec.sound.move = order.sound;
  // a frame while it turns (yaw changing) and one while it drives
  const turning = await R.P('waitUntil', `(() => { const p = app.client.store.cur.get(${id}); return !!p && Math.abs(Math.atan2(Math.sin(p.yaw - ${m0.yaw}), Math.cos(p.yaw - ${m0.yaw}))) > 0.25; })()`, 2200);
  await shot('turning', await R.P('screenOf', id), { w: 760, h: 480 });
  await R.sleep(700);
  await shot('moving', await R.P('screenOf', id), { w: 760, h: 480 });
  const anim = await sampling;
  const stats = motionStats(anim.series);
  // wait for arrival
  const tW = Date.now();
  let arrived = false, final = null, stall = 0, lastPos = null;
  const maxWait = Math.min(30000, (L / speed) * 1500 + 5000);
  while (Date.now() - tW < maxWait) {
    const s = await R.P('state', id);
    if (!s) break;
    final = Math.hypot(s.x - target.x, s.y - target.y);
    if (final < 14) { arrived = true; break; }
    if (lastPos && Math.hypot(s.x - lastPos.x, s.y - lastPos.y) < 0.2) { if (++stall > 8) break; } else stall = 0;
    lastPos = s;
    await R.sleep(250);
  }
  const issued = !!stats && (stats.displacement > 1 || order.sound.cues.length > 0);
  // which way it went against which way it was sent (a unit that flies off the wrong way is not "slow")
  const first = anim.series[0], last = anim.series[anim.series.length - 1];
  let headingErrDeg = null;
  if (first && last && Math.hypot(last.x - first.x, last.y - first.y) > 10) {
    const went = Math.atan2(last.y - first.y, last.x - first.x), want = Math.atan2(target.y - first.y, target.x - first.x);
    headingErrDeg = r1(Math.abs((((went - want) * 180) / Math.PI + 540) % 360 - 180));
  }
  rec.runs.move = { headingErrDeg, issued, sampleMs, target, stats, anim: { ...anim, series: undefined }, series: anim.series.filter((_, i) => i % 3 === 0), arrived, finalDistance: r1(final), waitedS: r1((Date.now() - tW) / 1000), turnWait: turning };
  // a unit that went the wrong way: is it the UI path or the sim? Send it to the opposite side with the sim's own move command and see where it goes
  if (headingErrDeg !== null && headingErrDeg > 60) {
    const a = await R.P('state', id);
    // the other way from where it was heading, so a unit that simply keeps its heading is caught
    const heading = Math.atan2(last.y - first.y, last.x - first.x);
    const t2 = { x: a.x - Math.cos(heading) * 260, y: a.y - Math.sin(heading) * 260 };
    await R.E(([i, x, y]) => window.__game.debugCommand({ type: 'move', player: 1, objects: [i], to: { x, y } }), [id, t2.x, t2.y]);
    await R.sleep(2600);
    const b = await R.P('state', id);
    if (Math.hypot(b.x - a.x, b.y - a.y) > 8) {
      const went = Math.atan2(b.y - a.y, b.x - a.x), want = Math.atan2(t2.y - a.y, t2.x - a.x);
      rec.runs.move.directCommandHeadingErrDeg = r1(Math.abs((((went - want) * 180) / Math.PI + 540) % 360 - 180));
    } else rec.runs.move.directCommandHeadingErrDeg = 'did not move';
  }
  // the turret node against the yaw the sim reports
  rec.hasTurret = (await R.P('turrets', id))?.length > 0;
  const tr = await R.P('turrets', id);
  rec.turretCheck = { nodes: tr ? tr.length : 0, simTurns: false };
  await R.P('clearSelection');
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
async function attackStage(R, subj, id, rec, shot, dir) {
  const notes = rec.harnessNotes;
  const w = subj.weapons[0];
  const p0 = await R.P('state', id);
  const D = Math.max(60, Math.min(300, Math.max((w.minRange ?? 0) * 1.4, (w.range ?? 160) * 0.7)));
  const tTemplate = R.targetFor(subj);
  const air = tTemplate === 'u2050.Comet';
  const tPos = { x: p0.x + D, y: p0.y };
  const target = await R.spawnReady(tTemplate, 2, tPos.x, tPos.y, Math.PI, notes);
  if (target === null) { rec.runs.attack = { issued: false }; return; }
  void air;
  await R.P('cam', p0.x + D / 2, p0.y, Math.max(240, Math.min(560, D * 1.7 + 120)), 33);
  await R.sleep(700);
  await R.P('uiSelect', id);
  const before = await R.P('mark');
  const arrivedFire = R.P('pauseOn', 'weaponFired', `e.source === ${id}`, 40, 9000, id);
  const order = await R.P('uiRightClickObject', target);
  rec.sound.attack = order.sound;
  const fireShot = await arrivedFire;
  const firePoint = await R.P('screenOf', id);
  await shot('firing', firePoint, { w: 900, h: 520 });
  rec.sound.fire = null;
  await R.P('resume');
  const impactArm = R.P('pauseOn', 'damaged', `e.victim === ${target}`, 30, 7000, id);
  const impact = await impactArm;
  const tp = await R.P('screenOf', target);
  await shot('impact', tp ?? firePoint, { w: 760, h: 480 });
  await R.P('resume');
  await R.sleep(3500);
  const since = await R.P('sinceMark', before);
  const shots = since.events.filter((e) => e.type === 'weaponFired' && e.source === id);
  const dmg = since.events.filter((e) => e.type === 'damaged' && e.victim === target);
  const det = since.events.filter((e) => e.type === 'weaponDetonated' && e.source === id);
  const launched = since.events.filter((e) => e.type === 'projectileLaunched' && e.source === id);
  // the fire sound: cues since the order that came from the shots
  rec.sound.fire = { cues: since.cues.filter((c) => c.name === 'fire' || c.name === 'event').map((c) => ({ name: c.name, variant: c.variant ?? null, by: c.by ?? null, pool: lookupPool(since.catalog, c) })), files: since.notes.map((n) => n.line).filter((l) => /^(fire|event)/.test(l)).slice(0, 12) };
  const turretYaws = shots.map((s) => s.shot?.pose?.tYaw).filter((v) => typeof v === 'number');
  rec.turretCheck = { ...(rec.turretCheck ?? {}), nodes: (shots[0]?.shot?.turrets ?? []).length, simTurns: turretYaws.some((v) => Math.abs(v) > 0.17), simTurnDeg: turretYaws.length ? r1(Math.max(...turretYaws.map((v) => Math.abs(v) * 57.3))) : 0 };
  rec.hasTurret = rec.hasTurret || (shots[0]?.shot?.turrets ?? []).length > 0;
  rec.runs.attack = {
    issued: shots.length > 0 || order.ok === true, targetTemplate: tTemplate, distance: D, targetPos: tPos, detonationOffset: det[0]?.pos ? r1(Math.hypot(det[0].pos.x - tPos.x, det[0].pos.y - tPos.y)) : null, windowS: r1((fireShot.ok ? 3.5 : 9) + 3.5), orderSound: order.sound.cues.map((c) => c.name),
    shots: shots.map((s) => s.shot).filter(Boolean), shotCount: shots.length, damageEvents: dmg.length, detonations: det.map((d) => ({ tick: d.tick, pos: d.pos })).slice(0, 4), launched: launched.length,
    firstShotTick: shots[0]?.tick ?? null, firstDamageTick: dmg[0]?.tick ?? null, flightTicks: shots[0] && dmg[0] ? dmg[0].tick - shots[0].tick : null,
    fireShot: { ok: fireShot.ok, flash: fireShot.flash }, impact: { ok: impact.ok }, fireStats: fireStats(shots.map((s) => ({ tick: s.tick }))),
  };
  await R.P('kill', [target]);
  await R.P('clearSelection');
}

function lookupPool(catalog, cue) {
  const k = catalog.find((q) => (cue.name === 'event' ? q.name === 'event' && q.variant === cue.variant : q.name === cue.name && q.variant === (cue.variant ?? null) && q.by === (cue.by ?? null)));
  return k ? k.files : null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** Damages the subject with the other player's guns to the sim's damaged and really-damaged thresholds (0.7 and 0.35 of health), a frame at each. */
async function damageStage(R, subj, id, rec, shot, dir) {
  const notes = rec.harnessNotes;
  const p = await R.P('state', id);
  if (!p || p.dead) { notes.push('damage stage: the subject was already dead'); return; }
  const hp = subj.hp ?? 300;
  // aircraft need guns that reach the air (the AA tank's flak also hits the ground); everything else takes the cheapest gun that is strong enough to get there in a few seconds
  const attackerT = subj.aircraft ? 'u2050.Lumen' : hp <= 200 ? 'u2050.Hush' : hp <= 800 ? 'u2050.Sabre' : 'u2050.Vigil';
  const attackers = [];
  const first = await R.spawnReady(attackerT, 2, p.x - 110, p.y + 40, 0, notes);
  if (first !== null) attackers.push(first);
  await R.P('cam', p.x - 40, p.y, R.zoomFor(subj) + 80, 32);
  const fireAt = (aid) => R.E(([a, t]) => window.__game.debugCommand({ type: 'attackObject', player: 2, objects: [a], target: t }), [aid, id]);
  if (first !== null) await fireAt(first);
  const m = await R.P('mark');
  const thresholds = [0.66, 0.32];
  const names = ['damaged', 'really-damaged'];
  const damaged = {};
  const tStart = Date.now();
  for (let i = 0; i < thresholds.length; i++) {
    let got = null, lastH = 1, lastChange = Date.now();
    while (Date.now() - tStart < 70000) {
      const slice = R.P('waitHealth', id, thresholds[i], 4000);
      got = await slice;
      if (got.ok || got.dead) break;
      const h = got.health ?? lastH;
      if (h < lastH - 0.01) { lastH = h; lastChange = Date.now(); }
      if (Date.now() - lastChange > 6000 && attackers.length < 5) {
        const more = await R.spawnReady(attackerT, 2, p.x - 110 - attackers.length * 10, p.y + 40 - attackers.length * 14, 0, notes);
        if (more !== null) { attackers.push(more); await fireAt(more); lastChange = Date.now(); }
      }
      for (const a of attackers) await fireAt(a);
    }
    if (got?.ok) {
      await R.sleep(500);
      const sh = await R.shotAt(dir, names[i], id, { w: 760, h: 480 });
      if (sh) rec.shots.push(sh);
      const mod = await R.P('models', id);
      damaged[names[i]] = { health: got.health, shownModel: mod?.[0]?.shownModel ?? null, entered: mod?.[0]?.entered ?? null };
      await R.P('resume');
      await R.sleep(200);
    } else { notes.push(`damage stage: ${names[i]} not reached (${got?.dead ? 'subject died' : 'timeout'}, health ${got?.health ?? '?'})`); break; }
  }
  // what the attackers did: shots at the subject and damage it took (an order the attacker cannot carry out is ignored without a word)
  const evs = (await R.P('sinceMark', m)).events;
  const atSubject = evs.filter((e) => e.type === 'weaponFired' && attackers.includes(e.source) && e.target?.kind === 'object' && e.target.id === id).length;
  const hits = evs.filter((e) => e.type === 'damaged' && e.victim === id);
  rec.damageAttempt = { attacker: attackerT, attackers: attackers.length, shotsAtSubject: atSubject, damageEvents: hits.length, damageTotal: r1(hits.reduce((a, e) => a + e.amount, 0)), reached: Object.keys(damaged) };
  await R.P('kill', attackers);
  await R.P('resume');
  rec.models = { ...rec.models, damaged, damagedModel: damaged.damaged?.shownModel ?? null, damagedReached: !!damaged.damaged, reallyDamagedModel: damaged['really-damaged']?.shownModel ?? null };
  rec.damageSeconds = r1((Date.now() - tStart) / 1000);
  void m;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
async function deathStage(R, subj, id, rec, shot, dir) {
  const p = await R.P('state', id);
  if (!p || p.dead) { rec.death = { ok: false, why: 'dead before the death stage' }; return; }
  await R.P('cam', p.x, p.y, R.zoomFor(subj) + 40, 32);
  // the wreck art streams in after the unit's own art: wait for it, or the unit would leave no wreck and the audit would blame the wreck
  const wreckReady = subj.art?.wreck ? await R.P('wreckReady', subj.id, 45000) : null;
  rec.models = { ...rec.models, wreckArtReadyS: wreckReady?.s ?? null, wreckArtLoaded: wreckReady?.ok ?? false };
  await R.sleep(300);
  const before = await R.P('mark');
  const at = await R.P('screenOf', id);
  const arm = R.P('pauseOn', 'objectDied', `e.victim === ${id}`, 0, 6000, id);
  await R.P('kill', [id]);
  const died = await arm;
  await shot('death', at ?? { x: R.vp.w / 2, y: R.vp.h / 2 }, { w: 760, h: 480 });
  const snap0 = await R.P('wrecksNow');
  await R.P('resume');
  await R.sleep(350);
  await shot('dying', at ?? { x: R.vp.w / 2, y: R.vp.h / 2 }, { w: 760, h: 480 });
  await R.sleep(900);
  await shot('dying2', at ?? { x: R.vp.w / 2, y: R.vp.h / 2 }, { w: 760, h: 480 });
  let wrecks = [];
  for (let i = 0; i < 70; i++) { // up to ~25 s: a busy browser (three games at once) runs the sim, and so the removal of the dead object, slower than real time
    await R.sleep(350);
    wrecks = await R.P('wrecksNow');
    if (wrecks.some((w) => Math.hypot(w.x - p.x, w.y - p.y) < 40)) break;
  }
  await R.sleep(700);
  await shot('wreck', at ?? { x: R.vp.w / 2, y: R.vp.h / 2 }, { w: 760, h: 480 });
  const since = await R.P('sinceMark', before);
  rec.sound.death = { cues: since.cues.map((c) => ({ name: c.name, variant: c.variant ?? null, by: c.by ?? null, pool: lookupPool(since.catalog, c) })), files: since.notes.map((n) => n.line) };
  const near = wrecks.filter((w) => Math.hypot(w.x - p.x, w.y - p.y) < 40);
  rec.death = { ok: died.ok, why: died.ok ? null : 'no objectDied event after debug.kill', deathEvent: since.events.find((e) => e.type === 'objectDied' && e.victim === id) ?? null, wreckSeen: near.length > 0, wreckExpected: rec.models?.wreckArtLoaded === true, wrecksBefore: snap0.length, wrecksAfter: wrecks.length, wreck: near[0] ?? null, diedAt: { x: r1(p.x), y: r1(p.y) }, closestWrecks: wrecks.map((w) => ({ template: w.template, x: w.x, y: w.y, dist: r1(Math.hypot(w.x - p.x, w.y - p.y)), ageMs: w.ageMs })).sort((a, b) => a.dist - b.dist).slice(0, 3), fxCues: since.cues.map((c) => c.name) };
}

/** Camera for the idle, selected and top-down shots. An aircraft flies at cruise altitude, so a shallow close-up aimed at the ground under it frames empty ground: its close-up is steepened to 82 degrees (the top-down pitch) at least, where the altitude shifts it little. */
async function camFor(R, subj, id, at, zoom, pitch) {
  const steep = subj.aircraft && pitch !== undefined && pitch !== null ? Math.max(pitch, 82) : pitch;
  await R.P('cam', at.x, at.y, zoom, steep);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** A structure through the UI: the builder, the button, the placement ghost, the click, the stages of construction, the finished building. Returns its id. */
async function constructStructure(R, subj, dir, rec, shot) {
  const notes = rec.harnessNotes;
  const cn = (rec.construction = { stages: [], uiButton: null, placed: false });
  // the faction's own starting builder when it can build this, else the first object whose command set can
  const builderT = (subj.startUnit && subj.builders.includes(subj.startUnit) ? subj.startUnit : subj.builders[0]) ?? null;
  const site = { x: R.start.x + 250, y: R.start.y - 150 };
  const cmd = subj.buildCommand ?? `u2050.Cmd_Build${subj.name}`;
  // the builder: the unit the game started with, or one made for the purpose
  let builder = await R.E((t) => { const o = window.__game.objects().find((q) => q.owner === 1 && q.template === t); return o ? o.id : null; }, builderT);
  if (builder === null && builderT) builder = await R.spawnReady(builderT, 1, site.x - 60, site.y, 0, notes);
  cn.builderId = builder;
  if (builder === null) { notes.push(`no builder for ${subj.id}`); cn.uiButton = { ok: false, why: 'no builder object' }; return { id: await R.spawnReady(subj.id, 1, ARENA.x, ARENA.y, 0, notes) }; }
  // a structure of this kind already standing would hide the new one: remove those the harness made earlier, then stand the builder next to the site
  // (ensureTech kills them, waits for the kill to land and, when the subject is the faction's power plant, stands the extra plants again so the base keeps its power while it is built)
  await ensureTech(R, subj.id);
  await R.E(([b, x, y]) => window.__game.debugCommand({ type: 'move', player: 1, objects: [b], to: { x, y } }), [builder, site.x - 70, site.y]);
  await R.P('cam', site.x - 35, site.y, Math.min(600, R.zoomFor(subj) + 160), 36);
  await R.sleep(3500);
  await R.P('speed', 1);
  let sel = await R.P('uiSelect', builder);
  if (!sel.ok) { await R.sleep(800); sel = await R.P('uiSelect', builder); }
  if (!sel.ok) {
    notes.push('construction: the builder could not be selected by clicking it; selected through __game.selectIds instead');
    await R.E(([b]) => window.__game.selectIds([b]), [builder]);
    await R.sleep(600);
  }
  rec.sound.builderSelect = sel.sound;
  const buttons = await R.P('buttons');
  cn.buttonState = buttons.find((b) => b.command === cmd) ?? null;
  const click = await R.clickButton(cmd);
  cn.uiButton = click;
  if (!click.ok) {
    notes.push(`construction: the build button is ${click.why}; falling back to the sim's build command`);
    const buildId = await sneakBuild(R, builder, subj, site, notes);
    cn.fallback = true;
    if (buildId === null) return { id: await R.spawnReady(subj.id, 1, ARENA.x, ARENA.y, 0, notes) };
    return finishConstruction(R, subj, dir, rec, shot, buildId, site);
  }
  await R.P('cam', site.x, site.y, Math.min(560, R.zoomFor(subj) + 120), 36);
  await R.sleep(500);
  // find a legal site near the base: the sim answers each hover
  // rings of candidate sites around the first one, nearest first (a big footprint on uneven ground needs a few tries)
  const candidates = [[0, 0]];
  for (const r of [70, 140, 210, 280, 350]) for (let k = 0; k < 8; k++) candidates.push([Math.round(Math.cos((k * Math.PI) / 4) * r), Math.round(Math.sin((k * Math.PI) / 4) * r)]);
  let chosen = null;
  for (const [dx, dy] of candidates) {
    if (Math.hypot(dx, dy) > 140) await R.P('cam', site.x + dx * 0.5, site.y + dy * 0.5, Math.min(700, R.zoomFor(subj) + 260), 40);
    await R.P('uiHover', site.x + dx, site.y + dy);
    await R.sleep(450);
    const ps = await R.P('placementState');
    if (ps?.answer && ps.answer.code === 'ok' && Math.abs(ps.answer.x - (site.x + dx)) < 40) { chosen = { x: site.x + dx, y: site.y + dy, answer: ps.answer }; break; }
    cn.placementAnswer ??= ps?.answer ?? null;
  }
  const spot = chosen ?? { x: site.x, y: site.y, answer: cn.placementAnswer };
  cn.placementAnswer = chosen ? chosen.answer : cn.placementAnswer;
  if (!chosen) notes.push(`construction: no legal site found among ${candidates.length} tried; last answer ${JSON.stringify(cn.placementAnswer)}`);
  await R.P('uiHover', spot.x, spot.y);
  await R.sleep(600);
  cn.ghost = await R.P('ghostInfo');
  cn.ghostState = await R.P('placementState');
  const gs = await R.shot(dir, 'ghost', await R.P('screen', spot.x, spot.y), { w: 760, h: 480 });
  if (gs) rec.shots.push(gs);
  const before = await R.E(([t]) => window.__game.objects().filter((o) => o.template === t && o.owner === 1).map((o) => o.id), [subj.id]);
  const m = await R.P('mark');
  await R.P('speed', 2);
  await R.P('uiLeftClickGround', spot.x, spot.y, 60);
  let newId = null;
  for (let i = 0; i < 80 && newId === null; i++) {
    await R.sleep(150);
    newId = await R.E(([t, b]) => { const o = window.__game.objects().find((q) => q.template === t && q.owner === 1 && !b.includes(q.id)); return o ? o.id : null; }, [subj.id, before]);
  }
  cn.placed = newId !== null;
  cn.placeSound = (await R.P('sinceMark', m)).cues.map((c) => c.name);
  if (newId === null) {
    cn.placeNote = 'no new structure within 12 s of the placement click';
    notes.push('construction: ' + cn.placeNote + "; trying the sim's own build command");
    newId = await sneakBuild(R, builder, subj, spot, notes);
    cn.fallback = true;
    if (newId === null) { await R.P('speed', 1); return { id: await R.spawnReady(subj.id, 1, ARENA.x, ARENA.y, 0, notes) }; }
  }
  return finishConstruction(R, subj, dir, rec, shot, newId, spot);
}

async function sneakBuild(R, builder, subj, site, notes) {
  const before = await R.E(([t]) => window.__game.objects().filter((o) => o.template === t && o.owner === 1).map((o) => o.id), [subj.id]);
  await R.E(([b, t, x, y]) => window.__game.debugCommand({ type: 'build', player: 1, objects: [b], template: t, pos: { x, y }, yaw: 0 }), [builder, subj.id, site.x, site.y]);
  for (let i = 0; i < 60; i++) {
    await R.sleep(200);
    const n = await R.E(([t, b]) => { const o = window.__game.objects().find((q) => q.template === t && q.owner === 1 && !b.includes(q.id)); return o ? o.id : null; }, [subj.id, before]);
    if (n !== null) return n;
  }
  notes.push('construction: the sim refused even the direct build command');
  return null;
}

async function finishConstruction(R, subj, dir, rec, shot, newId, spot) {
  const cn = rec.construction;
  await R.P('speed', 2);
  const t0 = Date.now();
  const startTick = await R.P('tick');
  const stages = [3, 25, 50, 75];
  for (const target of stages) {
    const got = await R.P('waitConstruction', newId, target, 90000);
    if (got.ok && target === 3 && got.construction !== -1) { cn.tick3 = await R.P('tick'); cn.percentAtTick3 = got.construction; }
    const mod = await R.P('models', newId);
    const st = { target, ok: !!got.ok, construction: got.construction ?? null, shown: mod?.[0]?.entered ?? null, model: mod?.[0]?.shownModel ?? null, site: await R.P('site', newId), power: await R.E(() => { const p = window.__game.players()[1]; return p ? { production: p.energyProduction, consumption: p.energyConsumption } : null; }) };
    // builder facing (fix batch 7): with the sim paused at this stage, the builder's heading against the bearing to the site
    if (got.ok && got.construction !== -1 && cn.builderId !== null && cn.builderId !== undefined) {
      const bs = await R.P('state', cn.builderId), ss = await R.P('state', newId);
      if (bs && ss && !bs.dead) {
        const bearing = Math.atan2(ss.y - bs.y, ss.x - bs.x);
        const errDeg = r1(Math.abs((((bs.yaw - bearing) * 180) / Math.PI + 540) % 360 - 180));
        (cn.facing ??= []).push({ target, errDeg, dist: r1(Math.hypot(ss.x - bs.x, ss.y - bs.y)) });
      }
    }
    if (got.ok && got.construction !== -1) {
      await R.sleep(450);
      const sh = await R.shotAt(dir, `build-${String(target).padStart(3, '0')}`, newId, { w: 760, h: 480 });
      if (sh) rec.shots.push(sh);
      st.shot = sh;
      await R.P('resume');
    }
    cn.stages.push(st);
    if (got.construction === -1 || got.stalled || got.gone) { if (got.stalled) cn.stalled = true; break; }
  }
  let done = cn.stalled ? { ok: false, stalled: true } : await R.P('waitConstruction', newId, 100, 120000);
  if (!done.ok) {
    rec.harnessNotes.push(`construction: ${done.stalled ? 'stalled for 15 s' : 'did not finish in 120 s'} at ${done.construction ?? '?'}%; finished with debug.complete so the later stages could run`);
    await R.E(([i]) => window.__game.debugCommand({ type: 'debug.complete', player: 1, objects: [i] }), [newId]);
    await R.P('resume');
    await R.sleep(1500);
  }
  const endTick = await R.P('tick');
  cn.finished = !!done.ok;
  // the walk of the builder to the site is not construction: the time is measured from the moment progress passed 3 percent, scaled to the whole
  cn.placeToDoneSeconds = r1((endTick - startTick) / 30);
  cn.buildSeconds = cn.tick3 !== undefined && cn.percentAtTick3 < 50 ? r1(((endTick - cn.tick3) / 30) * (100 / (100 - cn.percentAtTick3))) : cn.placeToDoneSeconds;
  cn.wallS = r1((Date.now() - t0) / 1000);
  await R.P('speed', 1);
  await R.P('resume');
  await R.sleep(1200);
  const sh = await R.shotAt(dir, 'build-100', newId, { w: 760, h: 480 });
  if (sh) rec.shots.push(sh);
  cn.stages.push({ target: 100, ok: !!done.ok, construction: done.construction ?? null, shown: (await R.P('models', newId))?.[0]?.entered ?? null, site: await R.P('site', newId), shot: sh });
  // the sim object may be at the chosen spot, not in the arena: the later stages use its real position
  await R.P('track', newId);
  return { id: newId, spot };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** Production: train the cheapest enabled unit through the UI, see where it appears and (with a rally point set through the UI) where it goes. */
async function productionStage(R, subj, id, dir, rec, shot) {
  const out = { ran: false };
  if (!subj.trains.length) return out;
  const notes = rec.harnessNotes;
  try {
    const pose = await R.P('state', id);
    await R.P('cam', pose.x, pose.y, Math.min(620, R.zoomFor(subj) + 160), 38);
    await R.P('speed', 3);
    const trains = subj.trains.map((t) => ({ ...t, cost: st.byId.get(t.template)?.cost?.money ?? 1e9 })).sort((a, b) => a.cost - b.cost);
    const sel = await R.P('uiSelect', id);
    if (!sel.ok) { out.why = 'could not select the structure'; await R.P('speed', 1); return out; }
    const btns = await R.P('buttons');
    const pick = trains.find((t) => { const b = btns.find((x) => x.command === t.command); return b && !/restricted|disabled/.test(b.cls); });
    if (!pick) { out.why = `no enabled train button (${btns.filter((b) => /Train/.test(b.command ?? '')).map((b) => `${b.command}:${b.cls}`).join(', ') || 'no train buttons shown'})`; await R.P('speed', 1); return out; }
    out.ran = true;
    out.template = pick.template;
    const known = await R.E(([t]) => window.__game.objects().filter((o) => o.template === t && o.owner === 1).map((o) => o.id), [pick.template]);
    const m = await R.P('mark');
    const click = await R.clickButton(pick.command);
    out.click = click;
    let uid = null;
    for (let i = 0; i < 160 && uid === null; i++) {
      await R.sleep(250);
      uid = await R.E(([t, k]) => { const o = window.__game.objects().find((q) => q.template === t && q.owner === 1 && !k.includes(q.id)); return o ? o.id : null; }, [pick.template, known]);
    }
    out.unitAppeared = uid !== null;
    out.trainSound = (await R.P('sinceMark', m)).cues.map((c) => c.name);
    if (uid !== null) {
      const u = await R.P('state', uid);
      const dx = u.x - pose.x, dy = u.y - pose.y;
      const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
      const local = { fwd: r1(dx * c + dy * s), lat: r1(-dx * s + dy * c) };
      const g = subj.geometry ?? {};
      const inside = Math.abs(local.fwd) < (g.majorRadius ?? 0) * 0.8 && Math.abs(local.lat) < (g.minorRadius ?? 0) * 0.8;
      out.exit = { world: { x: r1(u.x), y: r1(u.y) }, local, expectedCreate: subj.exit?.create ?? null, expectedRally: subj.exit?.rally ?? null, insideFootprint: inside };
      await R.P('cam', pose.x, pose.y, Math.min(620, R.zoomFor(subj) + 160), 38);
      const sh = await R.shotAt(dir, 'production-exit', uid, { w: 760, h: 480 });
      if (sh) rec.shots.push(sh);
      // a rally point through the UI, then another unit
      await R.P('uiSelect', id);
      const rb = await R.clickButton('u2050.Cmd_Rally');
      const R0 = { x: pose.x + 40, y: pose.y + 190 };
      if (!rb.ok) out.rally = { set: false, why: rb.why };
      else {
        await R.sleep(300);
        await R.P('uiLeftClickGround', R0.x, R0.y, 40);
        await R.sleep(400);
        const known2 = await R.E(() => window.__game.objects().filter((o) => o.owner === 1).map((o) => o.id));
        await R.P('uiSelect', id);
        await R.clickButton(pick.command);
        let u2 = null;
        for (let i = 0; i < 160 && u2 === null; i++) {
          await R.sleep(250);
          u2 = await R.E(([t, k]) => { const o = window.__game.objects().find((q) => q.template === t && q.owner === 1 && !k.includes(q.id)); return o ? o.id : null; }, [pick.template, known2]);
        }
        let reached = false, dist = null;
        if (u2 !== null) {
          for (let i = 0; i < 120; i++) {
            const s2 = await R.P('state', u2);
            dist = s2 ? Math.hypot(s2.x - R0.x, s2.y - R0.y) : null;
            if (dist !== null && dist < 60) { reached = true; break; }
            await R.sleep(250);
          }
          await R.P('cam', pose.x + 20, pose.y + 90, 520, 40);
          const sh2 = await R.shotAt(dir, 'production-rally', u2, { w: 760, h: 480 });
          if (sh2) rec.shots.push(sh2);
        }
        out.rally = { set: true, target: R0, unitAppeared: u2 !== null, reached, finalDistance: dist === null ? null : r1(dist), why: u2 === null ? 'the second unit never appeared' : null };
        await R.P('kill', [u2].filter((x) => x !== null));
      }
      await R.P('kill', [uid]);
    }
  } catch (e) { out.why = `production stage failed: ${String(e).slice(0, 160)}`; notes.push(out.why); }
  await R.P('speed', 1);
  await R.P('clearSelection');
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
/** The range-circle stage alone (F2 overlay): the sim's range per slot, the radius in pixels, where the overlay is drawn against the ground, and a top-down frame. */
async function rangesPass(R, subj, dir, rec) {
  const C = ARENA;
  await R.reset();
  const id = await R.spawnReady(subj.id, 1, C.x, C.y, 0, rec.harnessNotes);
  if (id === null) return null;
  const maxRange = Math.max(0, ...subj.weapons.map((w) => w.range ?? 0));
  await R.P('cam', C.x, C.y, Math.max(360, Math.min(2600, maxRange * 4.3)), 70);
  await R.sleep(600);
  await R.P('uiSelect', id);
  const out = await R.P('ranges', id, true);
  await R.sleep(500);
  const sh = await R.shot(dir, 'ranges', null);
  await R.P('ranges', id, false);
  if (sh && !rec.shots.includes('ranges')) rec.shots.push('ranges');
  await R.reset();
  return out;
}

async function prepareFaction(R, subjects) {
  // the faction's whole tech base, so every build button has its prerequisites; far from the arena
  const bs = techStructures(subjects);
  R.tech = bs.map((s, i) => ({ id: s.id, x: R.start.x - 60 + (i % 5) * 150, y: R.start.y + 330 + Math.floor(i / 5) * 150 }));
  // the whole tech base draws more than one power plant gives: below full power EA builds at 0.5 to 0.8 of the speed (calcTimeToBuild), which doubled every measured build time in the
  // 2026-10-22 audit. Extra plants of the faction's own kind keep the base at full power so the build time measured is the ruleset's.
  const plant = bs.find((s) => /\.Fusion(Plant|Furnace)$/.test(s.id));
  R.extraPower = plant ? [0, 1, 2].map((k) => ({ id: plant.id, x: R.start.x - 60 + k * 150, y: R.start.y + 330 + 4 * 150 })) : [];
  // the upgrades those structures name as prerequisites (the Blackout's Escalation Protocol), read from the same roster rows
  R.upgrades = prereqUpgrades(bs);
  R.keep = new Set();
  await ensureTech(R, null);
  await R.P('setup');
  // the faction's start objects stand from here on; with the tech base above they are what the arena keeps between subjects
  for (const o of await R.P('liveObjects')) if (o.owner === 1 || o.owner === 2) R.keep.add(o.id);
}
/** Every tech-base structure stands (except `skip`, the one about to be built through the UI, which must not stand twice). */
async function ensureTech(R, skip) {
  if (skip) await R.E(([t]) => { const ids = window.__game.objects().filter((o) => o.owner === 1 && o.template === t).map((o) => o.id); if (ids.length) window.__game.debugCommand({ type: 'debug.kill', player: 1, objects: ids }); }, [skip]);
  // when the subject IS the faction's power plant, the kill above took the extra plants with it (same template); the sim marks them dead a few ticks later, and counting them before
  // that spawned no replacements, so the base ran with no power while the plant was built and the measured time was twice the ruleset's (2050 audit re-run, FusionPlant and FusionFurnace)
  if (skip && R.extraPower?.some((e) => e.id === skip)) {
    for (let i = 0; i < 40; i++) {
      const left = await R.E(([t]) => window.__game.objects().filter((o) => o.owner === 1 && o.template === t && !o.dead).length, [skip]);
      if (!left) break;
      await R.sleep(100);
    }
  }
  // the prerequisite upgrades are granted whether or not `skip` is built here: the Blackout's button needs Escalation Protocol before it can be clicked
  if (R.upgrades?.length) await R.P('grantUpgrades', R.upgrades);
  const live = await R.E(() => window.__game.objects().filter((o) => o.owner === 1 && !o.dead).map((o) => o.template));
  let spawned = 0;
  for (const t of R.tech ?? []) {
    if (t.id === skip || live.includes(t.id)) continue;
    const id = await R.P('spawn', t.id, 1, t.x, t.y, 0, false);
    if (id !== null) R.keep.add(id);
    spawned++;
  }
  if (R.extraPower?.length) {
    const have = (await R.E((id) => window.__game.objects().filter((o) => o.owner === 1 && o.template === id && !o.dead).length, R.extraPower[0].id)) ?? 0;
    const want = 1 + R.extraPower.length;
    for (let k = 0; k < want - have && k < R.extraPower.length; k++) {
      const id = await R.P('spawn', R.extraPower[k].id, 1, R.extraPower[k].x, R.extraPower[k].y, 0, false);
      if (id !== null) R.keep.add(id);
      spawned++;
    }
  }
  if (spawned) await R.sleep(1200);
}

function summaryOf(rec, subj) {
  const mv = rec.runs.move?.stats;
  const at = rec.runs.attack;
  const cn = rec.construction;
  return {
    speed: mv ? `${mv.maxSpeed} u/s (rs ${subj.loco?.speed})` : null, turn: mv && mv.turnedDeg > 20 ? `turn ${mv.maxTurnDegPerSec}°/s (rs ${subj.loco?.turnRateDegPerSec})` : null,
    fire: at?.fireStats ? `fires every ${at.fireStats.medianGapMs} ms (rs ${subj.weapons[0]?.delayMs})` : at ? `${at.shotCount ?? 0} shots` : null, built: cn?.buildSeconds ? `built in ${cn.buildSeconds} s (rs ${subj.buildTimeSec})` : null,
    sound: rec.sound.select ? `select: ${(rec.sound.select.files ?? []).map((f) => f.split('/').pop()).join(', ') || 'none'}` : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
async function makeSheets(sheetPage, records, subjects) {
  for (const rec of records) {
    const dir = join(OUT, rec.faction, rec.name);
    const subj = subjects.find((s) => s.id === rec.id);
    const names = ['default', 'idle', 'selected', 'default-selected', 'top-ring', 'ranges', 'turning', 'moving', 'firing', 'impact', 'damaged', 'really-damaged', 'death', 'dying', 'dying2', 'wreck', 'ghost', 'build-003', 'build-025', 'build-050', 'build-075', 'build-100', 'production-exit', 'production-rally']
      .filter((n) => existsSync(join(dir, `${n}.png`)));
    rec.shots = names;
    const cells = names.map((n) => `<figure><img src="data:image/png;base64,${readFileSync(join(dir, `${n}.png`)).toString('base64')}"><figcaption>${n}</figcaption></figure>`).join('');
    const flagsTxt = (rec.flags ?? []).filter((f) => f.severity !== 'info').slice(0, 6).map((f) => `<li class="${f.severity}">${f.severity}: ${f.message.slice(0, 110)}</li>`).join('');
    const html = `<html><body style="margin:0;background:#0e1116;color:#e6e9ee;font:13px system-ui"><div style="padding:8px 12px;font-size:16px"><b>${rec.faction} / ${rec.name}</b> <span style="color:#8b94a3">${rec.category}${rec.buildable ? '' : ' (not buildable)'} - hp ${subj.hp}</span><ul style="margin:4px 0 0;padding-left:18px;font-size:12px;color:#ffb36b">${flagsTxt}</ul></div><div style="display:grid;grid-template-columns:repeat(4,360px);gap:6px;padding:6px 8px 10px">${cells}</div><style>figure{margin:0}img{width:360px;height:230px;object-fit:cover;display:block;border:1px solid #2a313c}figcaption{color:#8b94a3;font-size:11px;padding:1px 2px}li.blocker{color:#ff5d5d}li.major{color:#ff9f43}li.minor{color:#e8d44d}li.polish{color:#6cc4ff}</style></body></html>`;
    await sheetPage.setViewportSize({ width: 1500, height: 900 }).catch(() => undefined);
    await sheetPage.setContent(html, { waitUntil: 'load' });
    await sheetPage.screenshot({ path: join(dir, 'contact.png'), fullPage: true });
    writeFileSync(join(dir, 'contact.html'), subjectHtml(rec, subj, names));
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
async function main() {
  mkdirSync(OUT, { recursive: true });
  let subjects = st.subjects.filter((s) => factions.includes(s.faction));
  if (only) subjects = subjects.filter((s) => only.includes(s.name.toLowerCase()) || only.includes(s.id.toLowerCase()));
  if (Number.isFinite(limit)) { const per = new Map(); subjects = subjects.filter((s) => { const n = per.get(s.faction) ?? 0; per.set(s.faction, n + 1); return n < limit; }); }
  console.log(`audit-2050: ${subjects.length} subjects in ${[...new Set(subjects.map((s) => s.faction))].join(', ')} -> ${OUT}`);
  const resultsPath = (f) => join(OUT, `results-${f}.json`);
  const loadPrev = (f) => ((RESUME || REDO) && existsSync(resultsPath(f)) ? JSON.parse(readFileSync(resultsPath(f), 'utf8')) : []);

  let records = [];
  if (!has('--reports-only')) {
    const chromium = await loadPlaywright();
    const browser = await chromium.connectOverCDP(CDP);
    const ctx = browser.contexts()[0];
    const runFaction = async (faction) => {
      const subs = subjects.filter((s) => s.faction === faction);
      const done = loadPrev(faction);
      const out = REDO ? done.filter((d) => !subs.some((s) => s.id === d.id)) : [...done];
      const R = new Runner(ctx, faction);
      try {
        await R.open();
        if (RANGES_ONLY) {
          const all = loadPrev2(faction);
          for (const subj of subs.filter((x) => x.armed)) {
            const rec = all.find((r) => r.id === subj.id);
            if (!rec) continue;
            R.log(`ranges ${subj.name}`);
            const out = await rangesPass(R, subj, join(OUT, faction, subj.name), rec);
            if (out) rec.rangeCircles = out;
            writeFileSync(resultsPath(faction), JSON.stringify(all, null, 1));
          }
          return all;
        }
        await prepareFaction(R, st.subjects.filter((s) => s.faction === faction));
        for (const subj of subs) {
          if (!REDO && done.some((d) => d.id === subj.id)) { R.log(`skip ${subj.name} (resumed)`); continue; }
          const dir = join(OUT, faction, subj.name);
          mkdirSync(dir, { recursive: true });
          R.log(`${subj.category} ${subj.name} ...`);
          let rec = await auditSubject(R, subj, dir);
          if (rec.error && /Target (page|closed)|has been closed|crashed/i.test(rec.error)) {
            R.log(`page lost (${rec.error.slice(0, 80)}); reopening`);
            await R.close();
            await R.open();
            await prepareFaction(R, st.subjects.filter((s) => s.faction === faction));
            rec = await auditSubject(R, subj, dir);
          }
          rec.summary = summaryOf(rec, subj);
          out.push(rec);
          writeFileSync(resultsPath(faction), JSON.stringify(out, null, 1));
          R.log(`  done in ${rec.elapsedS}s${rec.error ? ` ERROR ${rec.error.slice(0, 100)}` : ''}; shots ${rec.shots.length}`);
        }
      } finally {
        await R.close();
      }
      return out;
    };
    try {
      if (has('--parallel')) records = (await Promise.all(factions.map(runFaction))).flat();
      else for (const f of factions) records.push(...(await runFaction(f)));
    } finally {
      // the browser belongs to everyone: disconnect only
      await browser.close().catch(() => undefined);
    }
  } else {
    for (const f of factions) records.push(...loadPrev2(f));
  }
  await report(records, subjects);
}

function loadPrev2(f) { const p = join(OUT, `results-${f}.json`); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : []; }

async function report(records, subjects) {
  const chromium = await loadPlaywright();
  const byId = new Map(st.subjects.map((s) => [s.id, s]));
  for (const rec of records) { const subj = byId.get(rec.id); rec.flags = analyze(rec, subj, st); }
  for (const { id, flag } of crossSoundFlags(records)) records.find((r) => r.id === id)?.flags.push(flag);
  const counts = FACTIONS.map((f) => `${f} ${records.filter((r) => r.faction === f).length}`).join(', ');
  const meta = { started, base: BASE, counts };
  // contact sheets: a throwaway page in the same browser
  const browser = await chromium.connectOverCDP(CDP);
  try {
    const sheet = await browser.contexts()[0].newPage();
    try { await makeSheets(sheet, records, st.subjects); } finally { await sheet.close().catch(() => undefined); }
  } finally { await browser.close().catch(() => undefined); }
  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ schema: 'audit-2050/1', meta, subjects: records.map((r) => ({ ...r })) }, null, 1));
  writeFileSync(join(OUT, 'findings.md'), findingsMarkdown(records, meta, st.subjects));
  writeFileSync(join(OUT, 'sounds.md'), soundMatrixMarkdown(records));
  writeFileSync(join(OUT, 'index.html'), indexHtml(records, meta));
  console.log(`wrote ${join(OUT, 'results.json')}, findings.md, index.html (${records.length} records)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
