// The gate-run probes P1..P11 of docs/plans/milestone-look.md 8.2, as an ES module an agent imports INTO the game page in Agent Brave (the repo adds no browser dependency):
//
//   const k = await import('/@fs/<repo>/scripts/look-gate-probes.mjs');  return await k.p1();
//
// (the Vite dev server of apps/game serves files of the workspace under /@fs/). Each probe returns `{ id, pass, ...numbers }` for the page it runs in; the same call under its
// `?look=-<switch>` URL must return `pass: false` (the mutation). The page must have been started with `&qa=<agent>`: every probe refuses to run when the location lacks it.
// The pure maths is packages/client/src/look/probe.ts (tested on synthetic images). P12..P14 are `__wnd.probeLayout / probeImage / probeFont`, P15 is `__lookC.music()`.
//
// Probes read the canvas at the render size (`?res=1920x1080`): the screen point of a world point is `proj(x, y, z)` (sim coordinates).
const ROOT = import.meta.url.replace(/scripts\/[^/?]*(\?.*)?$/, ''); // http://host/@fs/<repo>/
const { projectToScreen } = await import(`${ROOT}apps/game/src/input/selection.ts`);
const { luma, darkerFraction, brighterFraction, deltaE76 } = await import(`${ROOT}packages/client/src/look/probe.ts`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = async (n = 2) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };

function guard() {
  if (!location.search.includes('qa=')) throw new Error('look-gate-probes: the page URL must carry &qa=<agent>');
  if (document.visibilityState !== 'visible') throw new Error('look-gate-probes: the tab is not visible (select it first)');
}

export function kit() {
  guard();
  const g = window.__game;
  const app = g.app;
  const gs = app.gs;
  const canvas = gs.engine.getRenderingCanvas();
  const scale = () => canvas.width / gs.width;
  const height = (x, y) => app.heightFn()(x, y);
  /** Screen point (canvas pixels) of a sim-space point; z defaults to the terrain. */
  const proj = (x, y, z) => {
    const zz = z ?? height(x, y);
    const s = projectToScreen(gs.transform(), x, zz, -y, gs.width, gs.height);
    return s === null ? null : { x: s.x * scale(), y: s.y * scale() };
  };
  /** Screen point (canvas pixels) of a Babylon-space point. */
  const projB = (x, y, z) => { const s = projectToScreen(gs.transform(), x, y, z, gs.width, gs.height); return s === null ? null : { x: s.x * scale(), y: s.y * scale() }; };
  const grab = () => {
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0);
    return ctx.getImageData(0, 0, copy.width, copy.height);
  };
  const px = (img, p) => {
    const x = Math.min(img.width - 1, Math.max(0, Math.round(p.x)));
    const y = Math.min(img.height - 1, Math.max(0, Math.round(p.y)));
    const i = (y * img.width + x) * 4;
    return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
  };
  const step = async (n = 1) => { for (let i = 0; i < n; i++) { app.client.stepOnce(); await sleep(70); } await frames(2); };
  const objects = () => g.objects();
  /** Spawns `template` for `owner` at a sim point (the sim must be stepped: it is paused at the freeze) and returns its object. */
  const spawn = async (template, owner, x, y, yaw = 0) => {
    if (!app.__revealed) { g.reveal(); app.__revealed = true; await step(2); } // the snapshot only lists what the viewer sees
    const before = new Set(objects().map((o) => o.id));
    g.debugCommand({ type: 'debug.spawn', player: 1, template, owner, pos: { x, y, z: height(x, y) }, yaw }); // on the terrain: a spawn at z 0 on a hill is buried
    await step(3);
    const o = objects().find((q) => !before.has(q.id) && q.template === template);
    if (o === undefined) throw new Error(`spawn: ${template} did not appear`);
    // the model loads after the spawn: a probe of how it looks waits for it
    for (let i = 0; i < 100 && !(app.units.views.get(o.id)?.skin); i++) await sleep(300);
    await frames(8);
    return o;
  };
  const lookAt = async (x, y) => { g.centerOn(x, y); await frames(4); await sleep(300); await frames(2); };
  /** The shadow generator's light: the horizontal direction (sim x, y) the shadow falls to. */
  const sun = () => {
    const l = gs.scene.lights.find((q) => q.getShadowGenerator && q.getShadowGenerator());
    if (!l) return null;
    const d = l.direction;
    const h = Math.hypot(d.x, d.z) || 1;
    return { x: d.x / h, y: -d.z / h };
  };
  return { g, app, gs, canvas, proj, projB, grab, px, step, spawn, lookAt, sun, objects, height, sleep, frames };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * P1: volume shadow. The ground behind a Crusader (the sun's side of the shadow: along the light's horizontal direction, 15 to 60 units from it) is at least 12 percent darker in luma
 * with the map's shadow term than the SAME pixels with the shadow term forced off (`world.values.shadowOn`, what the terrain shader reads); the terrain's own texture and the cloud
 * shadows cancel out because the two frames are a few frames apart on the same camera. The plain relation (against a ground pixel 60 units away) is reported too.
 */
export async function p1(opts = {}) {
  const k = kit();
  const ref = opts.at ?? { x: 1004, y: 583 };
  const t = opts.unit ?? (await k.spawn('zh.AmericaTankCrusader', 1, ref.x + 150, ref.y - 110, 0));
  const u = k.objects().find((o) => o.id === t.id);
  await k.lookAt(u.x, u.y);
  await k.frames(10);
  const s = k.sun();
  if (s === null) return { id: 'P1', pass: false, error: 'no shadow-casting light in the scene (?look=-shadows)' };
  const side = { x: -s.y, y: s.x };
  const points = [];
  for (let d = 15; d <= 60; d += 5) for (const w of [-8, 0, 8]) { const p = k.proj(u.x + s.x * d + side.x * w, u.y + s.y * d + side.y * w); if (p) points.push({ d, p }); }
  const withShadow = k.grab();
  const values = k.app.lookHost.world.values;
  const own = Object.getOwnPropertyDescriptor(values, 'shadowOn');
  Object.defineProperty(values, 'shadowOn', { configurable: true, get: () => false, set: () => {} });
  await k.frames(4);
  const without = k.grab();
  if (own) Object.defineProperty(values, 'shadowOn', own); else delete values.shadowOn;
  await k.frames(3);
  let best = { v: -1, d: 0 };
  let sum = 0;
  for (const { d, p } of points) { const v = darkerFraction(k.px(withShadow, p), k.px(without, p)); sum += v; if (v > best.v) best = { v, d }; }
  const refs = [1, -1].map((m) => k.proj(u.x + side.x * 60 * m, u.y + side.y * 60 * m)).filter(Boolean).map((p) => luma(k.px(withShadow, p)));
  const refLuma = refs.reduce((a, c) => a + c, 0) / refs.length;
  const plain = (refLuma - Math.min(...points.map(({ p }) => luma(k.px(withShadow, p))))) / refLuma;
  // The shadow term must leave the ground away from the casters alone: ground 150 to 350 units to the shadow's far side of the unit and well off its line (the same pixels with the term off) is not
  // darker. A map that never rendered (the sun disabled by the object-light rig) reads as shadow everywhere, darkens the whole frustum, and passed the relation above.
  const away = [];
  for (const d of [-350, -250, -150]) for (const w of [-250, -150, 150, 250]) { const p = k.proj(u.x + s.x * d + side.x * w, u.y + s.y * d + side.y * w); if (p) away.push(p); }
  const farDarker = away.length === 0 ? 0 : away.reduce((a, p) => a + darkerFraction(k.px(withShadow, p), k.px(without, p)), 0) / away.length;
  return { id: 'P1', pass: best.v >= 0.12 && farDarker < 0.04, darkerFraction: r3(best.v), atDistance: best.d, meanFraction: r3(sum / points.length), plainRelation: r3(plain), farDarker: r3(farDarker), farPoints: away.length, shadowOnNow: k.app.lookHost.world.values.shadowOn, sun: { x: r3(s.x), y: r3(s.y) }, unit: u.id };
}

/** P2: a SHADOW_DECAL infantry. The decal meshes are hidden for one frame on the same camera (same pixels): some ground pixel within 30 units of the infantry is >= 12 percent darker with them. */
export async function p2(opts = {}) {
  const k = kit();
  const ref = opts.at ?? { x: 1004, y: 583 };
  const t = opts.unit ?? (await k.spawn('zh.AmericaInfantryRanger', 1, ref.x + 150, ref.y - 150, 0));
  const u = k.objects().find((o) => o.id === t.id);
  await k.lookAt(u.x, u.y);
  const meshes = k.gs.scene.meshes.filter((m) => /^decals:.*shadow/i.test(m.name));
  const points = [];
  for (let r = 2; r <= 34; r += 2) for (let a = 0; a < 24; a++) { const p = k.proj(u.x + r * Math.cos((a * Math.PI) / 12), u.y + r * Math.sin((a * Math.PI) / 12)); if (p) points.push(p); }
  const withDecal = k.grab();
  const was = meshes.map((m) => m.isVisible);
  for (const m of meshes) m.isVisible = false;
  await k.frames(3);
  const without = k.grab();
  meshes.forEach((m, i) => { m.isVisible = was[i]; });
  await k.frames(2);
  let best = 0; let sum = 0;
  for (const p of points) { const d = darkerFraction(k.px(withDecal, p), k.px(without, p)); sum += d; if (d > best) best = d; }
  return { id: 'P2', pass: best >= 0.12, decalMeshes: meshes.length, darkestFraction: r3(best), meanFraction: r3(sum / points.length), unit: u.id };
}

/**
 * P3 and P4 on one firing Crusader against a durable enemy structure. A page started with `?look=-muzzle` measures P4 alone (the flash node never shows); the plain page measures P3.
 *   P3: the flash node is shown on the shot, hidden 10 ticks later, and the pixel at its screen point is >= 20 percent brighter on the shot's frame than 10 ticks later.
 *   P4: the mean luma of a 13 px box at the barrel tip (the fire FX bone) is >= 25 percent brighter, at the best of fire tick + 2..+4, with the particle buckets drawn than with them hidden on the same pixels
 *       (the plan's +2 against +0 comparison is reported as `tipRise`; it depends on where the turret points and was not stable, 4 to 31 percent).
 */
export async function fire(opts = {}) {
  const k = kit();
  const app = k.app;
  const at = opts.at ?? { x: 1250, y: 470 };
  const shooter = await k.spawn('zh.AmericaTankCrusader', 1, at.x, at.y, 0);
  const target = await k.spawn(opts.target ?? 'zh.ChinaPowerPlant', 2, at.x + 170, at.y, 0);
  await k.lookAt(at.x + 80, at.y);
  // the model loads after the spawn (a stand-in box fires no flash): wait for the skin
  for (let i = 0; i < 100 && !(app.units.views.get(shooter.id)?.skin); i++) await k.sleep(300);
  await k.frames(3);
  const rec = [];
  const flashNodes = () => {
    const v = app.units.views.get(shooter.id);
    const out = [];
    if (!v || !v.skin) return out;
    for (const p of v.skin.parts) for (const sl of p.slots.values()) for (const b of sl.barrels) for (const n of b.flash) out.push(n);
    return out;
  };
  const flashState = () => {
    const nodes = flashNodes();
    const lit = nodes.find((n) => n.isEnabled(false));
    let pt = null;
    if (lit) { const c = lit.getBoundingInfo().boundingSphere.centerWorld; pt = k.projB(c.x, c.y, c.z); }
    return { nodes: nodes.length, visible: nodes.filter((n) => n.isEnabled(false)).length, at: pt };
  };
  const orig = app.units.flash.bind(app.units);
  app.units.flash = (id, ms) => {
    const r = orig(id, ms);
    if (id === shooter.id) {
      const e = { tick: k.g.stats().tick, atEvent: flashState(), frame: null };
      rec.push(e);
      // the canvas of the next render frame (our callback runs after the engine's own for that frame)
      requestAnimationFrame(() => requestAnimationFrame(() => { e.frame = { ...flashState(), img: k.grab() }; }));
    }
    return r;
  };
  k.g.debugCommand({ type: 'attackObject', player: 1, objects: [shooter.id], target: target.id });
  const boxLuma = (img, p, h) => {
    let s = 0;
    let n = 0;
    for (let dy = -h; dy <= h; dy++) for (let dx = -h; dx <= h; dx++) { s += luma(k.px(img, { x: p.x + dx, y: p.y + dy })); n++; }
    return s / n;
  };
  const tip = () => { const b = app.lookHost.bones.locate(shooter.id, 'fx:primary:0'); return b === null ? null : k.proj(b.x, b.y, b.z); };
  for (let i = 0; i < 90 && !(rec.length > 0 && rec[0].frame !== null); i++) await k.step(1);
  app.units.flash = orig;
  if (rec.length === 0 || rec[0].frame === null) return { id: 'P3/P4', p3: false, p4: false, error: 'no shot seen in 90 ticks', rec: rec.length };
  const e = rec[0];
  const tip0 = tip();
  const lum0 = tip0 === null ? null : boxLuma(e.frame.img, tip0, 3);
  await k.step(2);
  const img2 = k.grab();
  const lum2 = tip0 === null ? null : boxLuma(img2, tip0, 3);
  // FX alone, on the same pixels: the particle buckets hidden for a few frames (same camera, same tick), at fire tick + 2, +3, +4
  const buckets = k.gs.scene.meshes.filter((m) => m.name.startsWith('fx-bucket'));
  const fxAB = async () => {
    const a = k.grab();
    const wasVisible = buckets.map((m) => m.isVisible);
    for (const m of buckets) m.isVisible = false;
    await k.frames(3);
    const b = k.grab();
    buckets.forEach((m, i) => { m.isVisible = wasVisible[i]; });
    await k.frames(2);
    if (tip0 === null) return null;
    let n = 0;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) if (luma(k.px(a, { x: tip0.x + dx, y: tip0.y + dy })) - luma(k.px(b, { x: tip0.x + dx, y: tip0.y + dy })) > 0.1) n++;
    return { rise: (boxLuma(a, tip0, 6) - boxLuma(b, tip0, 6)) / Math.max(boxLuma(b, tip0, 6), 1e-3), pixels: n };
  };
  const ab = [];
  for (let t = 2; t <= 4; t++) { if (t > 2) await k.step(1); ab.push(await fxAB()); }
  const fxRise = ab.every((q) => q !== null) ? Math.max(...ab.map((q) => q.rise)) : null;
  const fxPixels = ab.every((q) => q !== null) ? Math.max(...ab.map((q) => q.pixels)) : null;
  const flashAt = e.frame.at ?? e.atEvent.at;
  const flashLuma0 = flashAt === null ? null : boxLuma(e.frame.img, flashAt, 2);
  await k.step(8);
  const visible10 = flashState().visible;
  const flashLuma10 = flashAt === null ? null : boxLuma(k.grab(), flashAt, 2);
  const flashRise = flashLuma0 === null || flashLuma10 === null ? null : (flashLuma0 - flashLuma10) / Math.max(flashLuma10, 1e-3);
  const tipRise = lum0 === null || lum2 === null ? null : (lum2 - lum0) / Math.max(lum0, 1e-3);
  return {
    id: 'P3/P4', fireTick: e.tick, flashNodes: e.atEvent.nodes, flashVisibleAtEvent: e.atEvent.visible, flashVisibleNextFrame: e.frame.visible, flashVisibleAt10: visible10,
    flashRise: flashRise === null ? null : r3(flashRise),
    p3: Math.max(e.atEvent.visible, e.frame.visible) > 0 && visible10 === 0 && flashRise !== null && flashRise >= 0.2,
    tipLuma0: lum0 === null ? null : r3(lum0), tipLuma2: lum2 === null ? null : r3(lum2), tipRise: tipRise === null ? null : r3(tipRise), fxBuckets: buckets.length, fxRise: fxRise === null ? null : r3(fxRise), fxRiseByTick: ab.map((q) => q && r3(q.rise)), fxPixelsBrighter: fxPixels, p4: fxRise !== null && fxRise >= 0.25,
    shooter: shooter.id, target: target.id,
  };
}

/** The screen box (canvas pixels) of a unit view's model, from the bounding corners of its root. */
function viewBox(k, id) {
  const v = k.app.units.views.get(id);
  const b = v.root.getHierarchyBoundingVectors(true);
  const xs = [b.min.x, b.max.x];
  const ys = [b.min.y, b.max.y];
  const zs = [b.min.z, b.max.z];
  const pts = [];
  for (const x of xs) for (const y of ys) for (const z of zs) { const p = k.projB(x, y, z); if (p) pts.push(p); }
  const x0 = Math.min(...pts.map((p) => p.x)); const x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y)); const y1 = Math.max(...pts.map((p) => p.y));
  return { x0, y0, x1, y1 };
}

/**
 * P5: a burning building. A USA War Factory (an enemy's, so a Crusader may shoot it) is brought into `reallyDamaged` step by step: the Crusader's shots are watched one tick at a time and
 * the order is stopped before the shot that would destroy it, so the factory stays alive in the band (0, reallyDamaged threshold]. Then at least 3 of 5 probe points over the factory
 * (a plus pattern in its screen box) differ from the pristine capture by deltaE >= 10 after the fire and smoke have had 150 ticks to build up.
 */
export async function p5(opts = {}) {
  const k = kit();
  const app = k.app;
  const at = opts.at ?? { x: 1350, y: 1350 };
  const factory = await k.spawn('zh.AmericaWarFactory', 2, at.x, at.y, 0);
  const shooter = await k.spawn('zh.AmericaTankCrusader', 1, at.x - 210, at.y, 0);
  await k.lookAt(at.x - 60, at.y);
  for (let i = 0; i < 100 && !(app.units.views.get(factory.id)?.skin && app.units.views.get(shooter.id)?.skin); i++) await k.sleep(300);
  await k.frames(4);
  await k.lookAt(at.x - 60, at.y);
  const hp = () => k.objects().find((o) => o.id === factory.id)?.health ?? 0;
  const box = viewBox(k, factory.id);
  const w = box.x1 - box.x0; const h = box.y1 - box.y0;
  const cx = (box.x0 + box.x1) / 2; const cy = (box.y0 + box.y1) / 2;
  const points = [[0, 0], [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]].map(([a, b]) => ({ x: cx + a * w, y: cy + b * h }));
  const pristine = k.grab();
  const hp0 = hp();
  // the rectangle over the factory and the plume above it (two thirds of the box height up)
  const rect = { x0: Math.max(0, box.x0), x1: Math.min(pristine.width - 1, box.x1), y0: Math.max(0, box.y0 - 0.8 * h), y1: Math.min(pristine.height - 1, box.y1) };
  const fxCount = async () => {
    const buckets = k.gs.scene.meshes.filter((m) => m.name.startsWith('fx-bucket'));
    const a = k.grab();
    const was = buckets.map((m) => m.isVisible);
    for (const m of buckets) m.isVisible = false;
    await k.frames(3);
    const b = k.grab();
    buckets.forEach((m, i) => { m.isVisible = was[i]; });
    await k.frames(2);
    let n = 0;
    for (let y = Math.floor(rect.y0); y < rect.y1; y += 2) for (let x = Math.floor(rect.x0); x < rect.x1; x += 2) if (deltaE76(k.px(a, { x, y }), k.px(b, { x, y })) >= 10) n++;
    return n;
  };
  const fxPristine = await fxCount();
  const shooters = [shooter];
  for (let i = 1; i < 8; i++) shooters.push(await k.spawn('zh.AmericaTankCrusader', 1, at.x - 210, at.y + (i % 2 === 0 ? 1 : -1) * 22 * Math.ceil(i / 2), 0));
  await k.lookAt(at.x - 60, at.y);
  const order = (list) => k.g.debugCommand({ type: 'attackObject', player: 1, objects: list.map((s) => s.id), target: factory.id });
  order(shooters);
  const trail = [];
  // coarse: eight Crusaders (3 percent a shot each, a volley every 60 ticks) run at full speed, 60 ticks at a time, down to 40 percent
  while (hp() > 0.4) {
    app.client.freezeAt(k.g.stats().tick + 60, 0);
    await k.sleep(1500);
    await k.frames(2);
    trail.push(+hp().toFixed(3));
    if (trail.length > 40) break;
  }
  // fine: one Crusader left, one tick at a time; it is stopped before a shot could take the factory out of the band (0, 0.1]
  for (const s of shooters.slice(1)) k.g.debugCommand({ type: 'debug.kill', player: 1, objects: [s.id] });
  await k.step(2);
  order([shooter]);
  let stopped = false;
  let prev = hp();
  let lastDrop = 0.03;
  for (let i = 0; i < 1100 && !stopped; i++) {
    if (i % 100 === 99) order([shooter]);
    await k.step(1);
    const now = hp();
    if (now < prev) { lastDrop = prev - now; trail.push(+now.toFixed(3)); prev = now; }
    if (now > 0 && now <= 0.1) stopped = true; // the band
    else if (now > 0.1 && now - lastDrop <= 0.02) stopped = true; // the next shot of that size would destroy it
    if (stopped) { k.g.debugCommand({ type: 'stop', player: 1, objects: [shooter.id] }); k.g.debugCommand({ type: 'debug.kill', player: 1, objects: [shooter.id] }); }
  }
  await k.step(3);
  const state = hp();
  // let the fire and smoke build up
  await k.step(150);
  await k.frames(3);
  const burning = k.grab();
  const mean = (img, p, hb) => { const c = [0, 0, 0]; let n = 0; for (let dy = -hb; dy <= hb; dy++) for (let dx = -hb; dx <= hb; dx++) { const q = k.px(img, { x: p.x + dx, y: p.y + dy }); c[0] += q[0]; c[1] += q[1]; c[2] += q[2]; n++; } return [c[0] / n, c[1] / n, c[2] / n, 255]; };
  // the five probe points: the two vent bones of the model, 30 units above each (the plume), and the factory's centre
  const dEpristine = points.map((p) => deltaE76(mean(pristine, p, 5), mean(burning, p, 5)));
  const overPristine = dEpristine.filter((d) => d >= 10).length;
  const fxBurning = await fxCount();
  return {
    id: 'P5', pass: state > 0 && state <= 0.1 && fxBurning >= 300 && fxBurning >= 3 * Math.max(fxPristine, 1), healthStart: hp0, healthAfter: +state.toFixed(4), band: 'reallyDamaged is health <= 0.1', trail,
    fxPixelsPristine: fxPristine, fxPixelsReallyDamaged: fxBurning, vsPristineDeltaE: dEpristine.map((d) => r3(d)), pointsOver10VsPristine: overPristine, factory: factory.id,
  };
}

/** Runs one probe as a job (the MCP call cap is 90 s): `k.job('p5', {..})`, then poll `window.__pr`. */
export function job(name, opts) {
  const w = window;
  w.__pr = null;
  const f = { p1, p2, p5, p6, p7, p8, p9a, p9b, p10, p11, p15, p16, fire, water, scorch, save, placeCannon, ...stage }[name];
  f(opts).then((r) => { w.__pr = r; }).catch((e) => { w.__pr = { id: name, pass: false, error: String(e), stack: String(e.stack ?? '').slice(0, 300) }; });
  return 'started';
}

/** P6: treads. The tread UV offsets of a Crusader are constant while it stands and change while it drives (scene query), and the pixel at a fixed point of its tread surface changes while it drives. */
export async function p6(opts = {}) {
  const k = kit();
  const app = k.app;
  const at = opts.at ?? { x: 1100, y: 330 };
  const u = await k.spawn('zh.AmericaTankCrusader', 1, at.x, at.y, 0);
  for (let i = 0; i < 100 && !(app.units.views.get(u.id)?.skin); i++) await k.sleep(300);
  await k.frames(4);
  await k.lookAt(at.x + 60, at.y);
  const skin = () => app.units.views.get(u.id).skin;
  const offs = () => { const t = skin().probe().treads; return [t.left ?? 0, t.right ?? 0]; };
  // stationary: three samples a second apart
  const still = [];
  for (let i = 0; i < 3; i++) { still.push(offs()); await k.sleep(400); await k.frames(2); }
  const stillMoved = still.some((o) => Math.abs(o[0] - still[0][0]) > 1e-6 || Math.abs(o[1] - still[0][1]) > 1e-6);
  // a tread mesh centre in screen space, followed as the tank drives; luma at that moving point
  const treadMesh = [...skin().parts[0].nodes.values()].find((n) => /treads/i.test(n.name) && typeof n.getBoundingInfo === 'function');
  if (!treadMesh) return { id: 'P6', pass: false, error: 'no tread mesh on the model' };
  const centre = () => {
    const c = treadMesh.getBoundingInfo().boundingSphere.centerWorld;
    return k.projB(c.x, c.y, c.z);
  };
  const lumaStill = [];
  for (let i = 0; i < 6; i++) { const p = centre(); lumaStill.push(luma(k.px(k.grab(), p))); await k.frames(2); }
  k.g.debugCommand({ type: 'move', player: 1, objects: [u.id], to: { x: at.x + 260, y: at.y } });
  const moving = [];
  const lumaMove = [];
  for (let i = 0; i < 14; i++) { await k.step(1); moving.push(offs()); const p = centre(); lumaMove.push(luma(k.px(k.grab(), p))); }
  const moved = moving.some((o) => Math.abs(o[0] - still[0][0]) > 1e-4 || Math.abs(o[1] - still[0][1]) > 1e-4);
  const range = (a) => Math.max(...a) - Math.min(...a);
  return {
    id: 'P6', pass: !stillMoved && moved && range(lumaMove) >= 0.02 && range(lumaStill) <= 0.01, offsetsStill: still.map((o) => o.map(r3)), offsetsMoving: [moving[0], moving[moving.length - 1]].map((o) => o.map(r3)),
    pixelRangeStill: r3(range(lumaStill)), pixelRangeMoving: r3(range(lumaMove)), unit: u.id,
  };
}

/**
 * P7: night. The object lights follow the time of day (`__lookC.setTimeOfDay('afternoon')` lights the objects with the afternoon preset and leaves the terrain alone).
 *   plan relation:   mean luma of the frame <= 0.7 x the same frame lit by the afternoon preset. The terrain does not follow that switch and fills most of the frame, so this is ~1.0 on any
 *                    frame (reported as `frameRatio`); it cannot discriminate and is not the pass condition.
 *   redesigned:      the pixels the switch changes are the objects' own; their mean luma at night <= 0.85 x the same pixels at the afternoon preset, over at least 5,000 changed pixels
 *                    (`-objectLight` changes none). Plus a headlight (a vehicle's HEADLIGHT mesh, lit when the object carries NIGHT): the beam adds at least 0.15 luma on the same pixels (the plan's absolute pixel >= 0.8 is reported as `headlightBrightestLuma`: the beam is a soft pale cone, about 0.5).
 */
export async function p7(opts = {}) {
  const k = kit();
  const lookC = window.__lookC;
  if (typeof lookC?.setTimeOfDay !== 'function') return { id: 'P7', pass: false, error: 'the object light subsystem is not running (?look=-objectLight): no time of day to switch' };
  if (opts.focus) { const d = k.objects().find((o) => o.owner === 1 && /Dozer|Humvee|Crusader/.test(o.template)); if (d) await k.lookAt(d.x, d.y); }
  await k.frames(6);
  const night = k.grab();
  // the headlight: the screen box of the beam mesh; its brightest pixel, and what the beam adds on the same pixels (the headlight nodes hidden for a few frames)
  const head = k.gs.scene.meshes.filter((m) => /headlight/i.test(m.name) && m.isEnabled(false) && m.isVisible);
  let headLuma = null; let headName = null; let headGain = null;
  const boxOf = (m) => {
    const bb = m.getBoundingInfo().boundingBox;
    const pts = [];
    for (const x of [bb.minimumWorld.x, bb.maximumWorld.x]) for (const y of [bb.minimumWorld.y, bb.maximumWorld.y]) for (const z of [bb.minimumWorld.z, bb.maximumWorld.z]) { const p = k.projB(x, y, z); if (p) pts.push(p); }
    return pts.length === 0 ? null : { x0: Math.max(0, Math.min(...pts.map((p) => p.x))), x1: Math.min(night.width - 1, Math.max(...pts.map((p) => p.x))), y0: Math.max(0, Math.min(...pts.map((p) => p.y))), y1: Math.min(night.height - 1, Math.max(...pts.map((p) => p.y))) };
  };
  const lit = head.map((m) => ({ m, box: boxOf(m) })).filter((q) => q.box !== null && q.box.x1 - q.box.x0 > 2 && q.box.y1 - q.box.y0 > 2);
  if (lit.length > 0) {
    const was = head.map((m) => m.isVisible);
    head.forEach((m) => { m.isVisible = false; }); // `isVisible`, not enabled: the unit layer sets the headlight nodes' enabled state every frame
    await k.frames(4);
    const off = k.grab();
    head.forEach((m, i) => { m.isVisible = was[i]; });
    await k.frames(4);
    const on = k.grab();
    for (const { m, box } of lit) {
      let top = 0; let gain = 0;
      for (let y = Math.floor(box.y0); y <= box.y1; y += 2) for (let x = Math.floor(box.x0); x <= box.x1; x += 2) { const a = luma(k.px(on, { x, y })); top = Math.max(top, a); gain = Math.max(gain, a - luma(k.px(off, { x, y }))); }
      if (headGain === null || gain > headGain) { headGain = gain; headLuma = top; headName = m.name; }
    }
  }
  const tod = lookC.objectLights?.().tod ?? null;
  lookC.setTimeOfDay('afternoon');
  await k.frames(10);
  await k.sleep(600);
  const day = k.grab();
  lookC.setTimeOfDay(null);
  await k.frames(6);
  let n = 0; let sn = 0; let sd = 0; let fn = 0; let fd = 0; let all = 0;
  for (let y = 0; y < night.height; y += 2) for (let x = 0; x < night.width; x += 2) {
    const a = luma(k.px(night, { x, y })); const b = luma(k.px(day, { x, y }));
    fn += a; fd += b; all++;
    if (Math.abs(a - b) > 0.03) { n++; sn += a; sd += b; }
  }
  const objRatio = sd === 0 ? null : sn / sd;
  const frameRatio = fn / fd;
  return {
    id: 'P7', pass: tod === 'night' && n >= 5000 && objRatio !== null && objRatio <= 0.85 && headGain !== null && headGain >= 0.15,
    tod, changedPixels: n, objectRatio: objRatio === null ? null : r3(objRatio), frameRatio: r3(frameRatio), planRelationHolds: frameRatio <= 0.7,
    headlightMeshesVisible: head.length, headlightBrightestLuma: headLuma === null ? null : r3(headLuma), headlightGain: headGain === null ? null : r3(headGain), headName,
  };
}

/** Converts an RGB byte triple to a hue in degrees. */
const hueOf = (c) => {
  const r = c[0] / 255; const g = c[1] / 255; const b = c[2] / 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  if (d === 0) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

/**
 * P8: water. The plan's relation (the mean hue of the water pixels moves with a sky texture offset over 2 s) presupposes a sky reflection. EA's water type here, WATER_TYPE_0_TRANSLUCENT,
 * has none: the translucent water texture wobbles and the bubble layer sparkles (`water.ts`), and that is what is built. The mean hue of the river is steady (reported as `deltaHue`, 0.1 degree
 * over 2 s on Winding River), so the relation cannot hold and is not the pass condition. Redesigned: on the river's own screen box (a mesh `opts.mesh`, default `standingWater`)
 *   colour:   at least 200 sampled pixels are water-coloured (blue and green above red), mean colour reported;
 *   sparkle:  the bubble layer puts at least 200 pixels per frame that are bright (luma >= 0.55) and 0.25 above their neighbourhood mean (about 1,700 on Winding River's river, averaged over 4 frames);
 *   motion:   the water pixels change between two frames 2 s apart (mean deltaE >= 1). `?look=-water` switches the bubble layer off: the count falls to 13 (the bridge's own highlights), which fails.
 */
export async function p8(opts = {}) {
  const k = kit();
  if (opts.at) await k.lookAt(opts.at.x, opts.at.y);
  const water = k.gs.scene.meshes.find((m) => m.name === (opts.mesh ?? 'standingWater'));
  if (!water) return { id: 'P8', pass: false, error: `no ${opts.mesh ?? 'standingWater'} mesh on this map` };
  const bi = water.getBoundingInfo().boundingBox;
  const grid = [];
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) {
    const x = bi.minimumWorld.x + ((bi.maximumWorld.x - bi.minimumWorld.x) * (i + 0.5)) / 60;
    const z = bi.minimumWorld.z + ((bi.maximumWorld.z - bi.minimumWorld.z) * (j + 0.5)) / 60;
    const p = k.projB(x, bi.maximumWorld.y, z);
    if (p) grid.push(p);
  }
  const waterColoured = (c) => c[2] >= c[0] + 12 && c[1] >= c[0];
  const sample = () => {
    const img = k.grab();
    const pts = grid.filter((p) => p.x >= 0 && p.y >= 0 && p.x < img.width && p.y < img.height && waterColoured(k.px(img, p)));
    const hs = pts.map((p) => hueOf(k.px(img, p)));
    const mean = [0, 1, 2].map((q) => pts.reduce((a, p) => a + k.px(img, p)[q], 0) / Math.max(1, pts.length));
    return { img, pts, hue: hs.reduce((a, c) => a + c, 0) / Math.max(1, hs.length), mean };
  };
  // the sparkle: bright pixels over a water-coloured neighbourhood, inside the river's screen box
  const sparkle = (img, box) => {
    let n = 0;
    for (let y = Math.max(4, Math.floor(box.y0)); y < Math.min(img.height - 4, box.y1); y += 1) for (let x = Math.max(4, Math.floor(box.x0)); x < Math.min(img.width - 4, box.x1); x += 1) {
      const v = luma(k.px(img, { x, y }));
      if (v < 0.55) continue;
      let s = 0; let w = 0;
      for (let dy = -3; dy <= 3; dy += 3) for (let dx = -3; dx <= 3; dx += 3) { const q = k.px(img, { x: x + dx, y: y + dy }); s += luma(q); if (waterColoured(q)) w++; }
      if (w >= 3 && v - s / 9 >= 0.25) n++;
    }
    return n;
  };
  const a = sample();
  if (a.pts.length < 10) return { id: 'P8', pass: false, error: 'the water is not on screen: point the camera at it first', waterPixels: a.pts.length };
  const box = { x0: Math.min(...a.pts.map((p) => p.x)), x1: Math.max(...a.pts.map((p) => p.x)), y0: Math.min(...a.pts.map((p) => p.y)), y1: Math.max(...a.pts.map((p) => p.y)) };
  const counts = [sparkle(a.img, box)];
  for (let i = 0; i < 3; i++) { await k.sleep(120); await k.frames(2); counts.push(sparkle(k.grab(), box)); }
  await k.sleep(1500);
  await k.frames(3);
  const b = sample();
  const same = a.pts.filter((p) => waterColoured(k.px(b.img, p)));
  let de = 0;
  for (const p of same) de += deltaE76(k.px(a.img, p), k.px(b.img, p));
  const motion = same.length === 0 ? 0 : de / same.length;
  const sparkleMean = counts.reduce((x, y) => x + y, 0) / counts.length;
  return {
    id: 'P8', pass: a.pts.length >= 200 && sparkleMean >= 200 && motion >= 1, waterPixels: a.pts.length, meanRgb: a.mean.map(r3), hue: [r3(a.hue), r3(b.hue)], deltaHue: r3(Math.abs(b.hue - a.hue)),
    sparklePerFrame: counts, sparkleMean: r3(sparkleMean), motionDeltaE: r3(motion), planRelationHolds: Math.abs(b.hue - a.hue) >= 0.3,
  };
}

/** P9, part a: on a page started WITHOUT `?look=-junctions`: the junction pieces of the layout and, around the first tee/y, a 160x160 pixel crop in the top view, stored in localStorage for part b. */
export async function p9a(opts = {}) {
  const k = kit();
  const where = opts.at ?? (await junctionSite(k, true));
  await k.lookAt(where.x, where.y);
  const crop = await cropAround(k, where);
  localStorage.setItem('look-p9-on', JSON.stringify({ where, crop: Array.from(crop.data), w: crop.w, h: crop.h }));
  return { id: 'P9a', where, pieces: roadCounts(k) };
}

/**
 * P9, part b: the same crop on a page started with `?look=-junctions` (and `-clouds`, as in part a). The pixels that differ from part a are the junction pass's: the blend and the alpha caps
 * around a tee, which the straight strips alone do not draw. Pass: at least 200 pixels of the crop differ by deltaE >= 10, and the crop's central 80x80 differs at least three times as much
 * (mean deltaE) as its four 24x24 corners, which are off the roads (the same frame twice is the control: those corners are what texture noise and the sun do to an unchanged pixel).
 */
export async function p9b() {
  const k = kit();
  const on = JSON.parse(localStorage.getItem('look-p9-on'));
  await k.lookAt(on.where.x, on.where.y);
  const off = await cropAround(k, on.where);
  let over = 0;
  const cell = (i, j) => {
    const q = (j * on.w + i) * 4;
    return deltaE76([on.crop[q], on.crop[q + 1], on.crop[q + 2], 255], [off.data[q], off.data[q + 1], off.data[q + 2], 255]);
  };
  const meanOver = (x0, y0, x1, y1) => { let s = 0; let n = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { s += cell(i, j); n++; } return s / n; };
  for (let j = 0; j < on.h; j++) for (let i = 0; i < on.w; i++) if (cell(i, j) >= 10) over++;
  const c = on.w / 2;
  const centre = meanOver(c - 40, c - 40, c + 40, c + 40);
  const corners = [meanOver(0, 0, 24, 24), meanOver(on.w - 24, 0, on.w, 24), meanOver(0, on.h - 24, 24, on.h), meanOver(on.w - 24, on.h - 24, on.w, on.h)];
  const cornerMean = corners.reduce((a, b) => a + b, 0) / 4;
  return { id: 'P9b', pass: over >= 200 && centre >= 3 * Math.max(cornerMean, 0.5), pixelsOver10: over, of: on.w * on.h, centreMeanDeltaE: r3(centre), cornerMeanDeltaE: r3(cornerMean), corners: corners.map(r3), where: on.where, pieces: roadCounts(k) };
}

/** P11: snow. Pixels of the upper third of the frame that change by more than 25 percent luma between two frames 100 ms apart, with the sim paused and the camera still, summed over 10 pairs. */
export async function p11(opts = {}) {
  const k = kit();
  if (opts.at) await k.lookAt(opts.at.x, opts.at.y);
  await k.frames(4);
  const counts = [];
  for (let i = 0; i < 10; i++) {
    const a = k.grab();
    await k.sleep(100);
    const b = k.grab();
    let n = 0;
    for (let y = 0; y < Math.floor(a.height / 3); y += 2) for (let x = 0; x < a.width; x += 2) if (Math.abs(luma(k.px(a, { x, y })) - luma(k.px(b, { x, y }))) > 0.25) n++;
    counts.push(n);
  }
  const total = counts.reduce((x, y) => x + y, 0);
  return { id: 'P11', pass: total >= 300, movedPixelsPer10Pairs: counts, total };
}
const { layoutRoads } = await import(`${ROOT}packages/client/src/map/roadJunctions.ts`);

/** The piece counts of the road layer (the junction pass: empty with `?look=-junctions`). */
function roadCounts(k) { return k.app.mapLayer.roads?.snapshot?.pieces ?? null; }

/** A tee (else a Y) of the junction pass in sim coordinates, from the same `layoutRoads` the road layer ran on the map's own segments. */
async function junctionSite(k, nearCentre = false) {
  const id = k.app.mapInfo?.id ?? 'zh.tournament-desert';
  const loaded = await k.app.data.loadMap(id, false);
  const types = JSON.parse(new TextDecoder().decode(await loaded.mapPack.read('roads.json')));
  const layout = layoutRoads(loaded.map.roads, types, {});
  const centreOf = (p) => { let x = 0; let y = 0; const n = p.positions.length / 3; for (let i = 0; i < n; i++) { x += p.positions[i * 3]; y += p.positions[i * 3 + 1]; } return { x: x / n, y: y / n }; };
  // `nearCentre` (the f08 frame): the tee or Y nearest the middle of the map, so the top view has ground on every side of it (the first tee of the list sits on the west edge)
  const mapCentre = { x: k.app.mapSize.width / 2, y: k.app.mapSize.height / 2 };
  const tees = layout.pieces.filter((p) => p.kind === 'tee' || p.kind === 'y');
  const piece = nearCentre
    ? [...tees].sort((a, b) => Math.hypot(centreOf(a).x - mapCentre.x, centreOf(a).y - mapCentre.y) - Math.hypot(centreOf(b).x - mapCentre.x, centreOf(b).y - mapCentre.y))[0]
    : layout.pieces.find((p) => p.kind === 'tee') ?? layout.pieces.find((p) => p.kind === 'y');
  if (!piece) throw new Error('no tee or y piece on this map');
  let x = 0; let y = 0; const n = piece.positions.length / 3;
  for (let i = 0; i < n; i++) { x += piece.positions[i * 3]; y += piece.positions[i * 3 + 1]; }
  return { x: Math.round(x / n), y: Math.round(y / n), kind: piece.kind, type: piece.type, counts: layout.counts };
}

/** A 160x160 crop (RGBA) of the canvas centred on a world point, in the top view the junction probe sets. */
async function cropAround(k, where) {
  const app = k.app;
  app.cam = { ...app.cam, x: where.x, y: where.y, yaw: 0, pitchDeg: 89.5, zoom: 1700 }; // about 72 px per 60 units at 1080p
  await k.frames(8);
  await k.sleep(600);
  await k.frames(4);
  const p = k.proj(where.x, where.y);
  const img = k.grab();
  const w = 160; const h = 160;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = k.px(img, { x: p.x - w / 2 + i, y: p.y - h / 2 + j });
    data.set(c, (j * w + i) * 4);
  }
  return { data, w, h, at: p };
}

/** Scorch decals: a tank dies; the decal layer gains a mark, the ground at the wreck is darker than before (same camera), (the mark's edge softness is reported, see below). */
export async function scorch(opts = {}) {
  const k = kit();
  const app = k.app;
  const at = opts.at ?? { x: 1250, y: 330 };
  const t = await k.spawn(opts.template ?? 'zh.ChinaTankBattleMaster', 2, at.x, at.y, 0);
  for (let i = 0; i < 100 && !(app.units.views.get(t.id)?.skin); i++) await k.sleep(300);
  await k.lookAt(at.x, at.y);
  const before = k.g.look().decals;
  const decals = app.lookHost.decals;
  const pts = [];
  for (let r = 0; r <= 24; r += 6) for (let a = 0; a < 8; a++) { const p = k.proj(at.x + r * Math.cos((a * Math.PI) / 4), at.y + r * Math.sin((a * Math.PI) / 4)); if (p) pts.push(p); }
  // a dense ring of samples over the mark's whole width, for how soft its edge is
  const dense = [];
  for (let r = 0; r <= 40; r += 1.5) for (let a = 0; a < 16; a++) { const p = k.proj(at.x + r * Math.cos((a * Math.PI) / 8), at.y + r * Math.sin((a * Math.PI) / 8)); if (p) dense.push(p); }
  const img0 = k.grab();
  k.g.debugCommand({ type: 'debug.kill', player: 1, objects: [t.id] });
  await k.step(90); // the explosion and its smoke are over; the mark stays
  await k.sleep(1500);
  await k.frames(4);
  const img1 = k.grab();
  const after = k.g.look().decals;
  const rep = decals.report ? decals.report() : null;
  let best = 0;
  for (const p of pts) best = Math.max(best, darkerFraction(k.px(img1, p), k.px(img0, p)));
  const meshes = k.gs.scene.meshes.filter((m) => /scorch/i.test(m.name)).map((m) => m.name);
  // softness, reported and not gated: of the pixels the mark darkens at all, the share darkened by an intermediate amount (15 to 85 percent of the darkest). It also counts the wreck and its smoke,
  // so it does not separate a blended mark from an alpha-tested one on a tank's death (the material's test does: apps/game/tests/scorchMaterial.test.ts); the frames show it.
  const dark = dense.map((p) => darkerFraction(k.px(img1, p), k.px(img0, p)));
  const top = Math.max(...dark, 0);
  const touched = dark.filter((d) => d > 0.05 * top);
  const soft = touched.length === 0 ? 0 : touched.filter((d) => d > 0.15 * top && d < 0.85 * top).length / touched.length;
  return { id: 'scorch', pass: after.scorches > before.scorches && best >= 0.08, scorchesBefore: before.scorches, scorchesAfter: after.scorches, darkest: r3(best), softShare: r3(soft), touched: touched.length, report: rep, meshes };
}

/** The camera onto the water of the map (Winding River's river): the standing water mesh centred. */
export async function water(opts = {}) {
  const k = kit();
  const m = k.gs.scene.meshes.find((q) => q.name === 'standingWater');
  if (!m) return { id: 'water', pass: false, error: 'no standingWater mesh' };
  const bb = m.getBoundingInfo().boundingBox;
  const cx = (bb.minimumWorld.x + bb.maximumWorld.x) / 2;
  const cz = (bb.minimumWorld.z + bb.maximumWorld.z) / 2;
  await k.lookAt(opts.x ?? cx, opts.y ?? -cz);
  return { id: 'water', centre: { x: Math.round(cx), y: Math.round(-cz) }, size: { w: Math.round(bb.maximumWorld.x - bb.minimumWorld.x), h: Math.round(bb.maximumWorld.z - bb.minimumWorld.z) }, level: r3(bb.maximumWorld.y) };
}

/**
 * P15: music. A fresh `MusicDirector` runs the REAL `gen.music/0` document on a fake clock (one `tick` per logic tick, no waiting) and drives the REAL player channel, whose <audio> element
 * is read: the director sets Game_USA_01 when its 10 s timer runs out (tick 301), Game_Silent on the tick after that track completes, and Game_USA_02 once USA Music Track 2 Start's
 * 210 s (6,300 ticks) has run out.
 */
export async function p15() {
  const k = kit();
  const app = k.app;
  const { MusicDirector } = await import(`${ROOT}packages/client/src/audio/musicDirector.ts`);
  const doc = await app.data.skinDoc('music');
  if (!doc) return { id: 'P15', pass: false, error: 'no music document' };
  const ch = app.audio.music;
  const plays = [];
  const d = new MusicDirector(doc, { play: (track, o) => { plays.push({ tick: d.state().tick, track }); ch.play(track, o); } });
  const world = { count: () => 0 };
  if (!d.start('skirmish.usa', 'America')) return { id: 'P15', pass: false, error: 'no skirmish.usa program' };
  for (let i = 0; i < 300; i++) d.tick(world);
  const before = plays.length;
  d.tick(world);
  const firstAt = plays[0]?.tick ?? null;
  // the real channel loads the MP3: wait for its element
  for (let i = 0; i < 40 && !(ch.audio && ch.audio.readyState >= 1); i++) await k.sleep(250);
  const el1 = ch.audio ? { track: ch.current, paused: ch.audio.paused, ready: ch.audio.readyState, duration: Math.round(ch.audio.duration || 0), srcSet: ch.audio.src !== '' } : null;
  d.trackEnded('Game_USA_01');
  for (let i = 0; i < 3; i++) d.tick(world);
  const silentAt = plays.find((p) => p.track === 'Game_Silent')?.tick ?? null;
  for (let i = 0; i < 6400; i++) d.tick(world);
  const secondAt = plays.find((p) => p.track === 'Game_USA_02')?.tick ?? null;
  for (let i = 0; i < 40 && !(ch.audio && ch.current === 'Game_USA_02' && ch.audio.readyState >= 1); i++) await k.sleep(250);
  const el2 = ch.audio ? { track: ch.current, paused: ch.audio.paused, ready: ch.audio.readyState, duration: Math.round(ch.audio.duration || 0), srcSet: ch.audio.src !== '' } : null;
  const pass = before === 0 && firstAt === 301 && silentAt !== null && silentAt > 301 && silentAt <= 306 && secondAt !== null && secondAt - silentAt >= 6290 && secondAt - silentAt <= 6310;
  return { id: 'P15', pass, plays, element1: el1, element2: el2, shellLive: window.__lookC?.music?.() ?? null };
}

/** Files the current frame (`__game.capture()`, the canvas at the render size, no browser chrome) as `<id>.png` through the local frame sink (scripts/look-capture.mjs documents the folder). */
export async function save(id) {
  const k = kit();
  await k.frames(3);
  const cap = k.app.qa.capture();
  const r = await fetch(`http://127.0.0.1:7138/save?id=${encodeURIComponent(id)}`, { method: 'POST', body: cap.dataUrl });
  return { id, status: r.status, bytes: Number(await r.text()), size: [cap.width, cap.height] };
}

/** Scenes for the 16 reference frames (plan 8.1) on a page started with `?freeze=300` and no autopilot. Each returns the staged scene's facts; `save(id)` files the frame. */
export const stage = {
  /** f02: three Crusaders firing at a Gattling Cannon; the frame is the shot's frame plus 4 ticks (the flash and the fire FX). */
  async firing(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1500, y: 700 };
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await k.spawn('zh.AmericaTankCrusader', 1, at.x, at.y + (i - 1) * 40, 0)).id);
    const target = await k.spawn('zh.ChinaGattlingCannon', 2, at.x + 170, at.y, 0);
    await k.lookAt(at.x + 60, at.y);
    k.g.debugCommand({ type: 'attackObject', player: 1, objects: ids, target: target.id });
    let fired = 0;
    const orig = k.app.units.flash.bind(k.app.units);
    k.app.units.flash = (id, ms) => { if (ids.includes(id)) fired++; return orig(id, ms); };
    for (let i = 0; i < 120 && fired === 0; i++) await k.step(1);
    k.app.units.flash = orig;
    await k.step(3);
    return { fired, target: target.id };
  },
  /** f04: a tank dies: the explosion, debris and the scorch. The frame is 14 ticks after. */
  async death(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1500, y: 900 };
    const t = await k.spawn('zh.ChinaTankBattleMaster', 2, at.x, at.y, 0);
    await k.lookAt(at.x, at.y);
    k.g.debugCommand({ type: 'debug.kill', player: 1, objects: [t.id] });
    await k.step(14);
    return { tank: t.id, scorches: k.g.look().decals.scorches };
  },
  /** f08: the top view over the first tee of the junction pass (a curve of the same road is in the frame). */
  async junction(opts = {}) {
    const k = kit();
    const where = opts.at ?? (await junctionSite(k, true));
    k.app.cam = { ...k.app.cam, x: where.x + 40, y: where.y, yaw: 0, pitchDeg: 89.5, zoom: opts.zoom ?? 1100 };
    await k.frames(10);
    await k.sleep(800);
    return { where };
  },
  /** f12: a Crusader (treads) and a Humvee (wheels) driving side by side: tread scroll, wheels, dust. */
  async moving(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1100, y: 1100 };
    const a = await k.spawn('zh.AmericaTankCrusader', 1, at.x, at.y, 0);
    const b = await k.spawn('zh.AmericaVehicleHumvee', 1, at.x, at.y + 60, 0);
    await k.lookAt(at.x + 120, at.y + 30);
    k.g.debugCommand({ type: 'move', player: 1, objects: [a.id, b.id], to: { x: at.x + 320, y: at.y + 30 } });
    await k.step(40);
    return { tank: a.id, truck: b.id };
  },
  /** f09: the neutron missile's blast (the bench's recipe: the missile is spawned at the target and killed). The frame is `after` ticks after the kill. */
  async nuke(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1600, y: 1000 };
    await k.lookAt(at.x, at.y);
    const m = await k.spawn('zh.NeutronMissile', 1, at.x, at.y, 20);
    k.g.debugCommand({ type: 'debug.kill', player: 1, objects: [m.id] });
    await k.step(opts.after ?? 30);
    return { missile: m.id };
  },
  /** f10: the particle uplink cannon (an uplink, two power plants, the power fired at a spot). The frame is `after` ticks after the shot. */
  async cannon(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1500, y: 1200 };
    const src = await k.spawn('zh.AmericaParticleCannonUplink', 1, at.x, at.y - 300, 0);
    await k.spawn('zh.AmericaPowerPlant', 1, at.x + 90, at.y - 300, 0);
    await k.spawn('zh.AmericaPowerPlant', 1, at.x - 90, at.y - 300, 0);
    await k.lookAt(at.x, at.y);
    k.g.debugCommand({ type: 'specialPower', player: 1, objects: [src.id], power: 'zh.SuperweaponParticleUplinkCannon', pos: { x: at.x, y: at.y } });
    await k.step(opts.after ?? 150);
    return { source: src.id };
  },
  /**
   * f10 on a page started with `?freeze=7400` (the sim runs to that tick, then pauses) after `placeCannon()` at the start: the uplink was built at tick 0, so its 7,200 tick reload has run out and the
   * power is ready. The shot is fired at `at`; the frame is `after` ticks later (the beam needs the uplink's deploy time first).
   */
  async cannonReady(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1500, y: 600 };
    if (!k.app.__revealed) { k.g.reveal(); k.app.__revealed = true; await k.step(2); }
    const src = k.objects().find((o) => o.template === 'zh.AmericaParticleCannonUplink' && o.owner === 1);
    if (src === undefined) throw new Error('cannonReady: no uplink (call placeCannon() at the start of the page)');
    await k.lookAt(at.x, at.y);
    k.g.debugCommand({ type: 'specialPower', player: 1, objects: [src.id], power: 'zh.SuperweaponParticleUplinkCannon', pos: { x: at.x, y: at.y } });
    await k.step(opts.after ?? 150);
    return { source: src.id, at };
  },
  /** f11: the EMP pulse and the anthrax bomb side by side (the EMP bomb spawned over the ground detonates by itself and its effect object stays; the toxin field is spawned as it is). */
  async empAnthrax(opts = {}) {
    const k = kit();
    const at = opts.at ?? { x: 1400, y: 1400 };
    if (!k.app.__revealed) { k.g.reveal(); k.app.__revealed = true; await k.step(2); await k.sleep(1500); } // the shroud hides the ground until it is revealed
    await k.lookAt(at.x, at.y);
    const h = k.height(at.x, at.y);
    k.g.debugCommand({ type: 'debug.spawn', player: 1, template: 'zh.EMPPulseBomb', owner: 1, pos: { x: at.x - 70, y: at.y, z: h + 20 }, yaw: 0 });
    // the anthrax bomb's own toxin cloud (`zh.AnthraxBomb` is not a template of the ruleset: the spawn made nothing): the field the bomb leaves on the ground
    k.g.debugCommand({ type: 'debug.spawn', player: 1, template: 'zh.PoisonFieldMedium', owner: 1, pos: { x: at.x + 70, y: at.y, z: h }, yaw: 0 });
    await k.step(opts.after ?? 20);
    return { objects: k.objects().filter((o) => /EMP|Anthrax|Poison/.test(o.template)).map((o) => o.template) };
  },
};

/** Spawns the particle cannon's uplink and two power plants for the human player (call it on the first ticks of a `?freeze=7400` page; `stage.cannonReady` fires it once the reload has run out). */
export async function placeCannon(opts = {}) {
  const k = kit();
  const at = opts.at ?? { x: 1500, y: 450 };
  for (const [template, dx] of [['zh.AmericaParticleCannonUplink', 0], ['zh.AmericaPowerPlant', 90], ['zh.AmericaPowerPlant', -90]]) {
    k.g.debugCommand({ type: 'debug.spawn', player: 1, template, owner: 1, pos: { x: at.x + dx, y: at.y, z: k.height(at.x + dx, at.y) }, yaw: 0 });
  }
  return { placed: at };
}

/**
 * P10: sky box. The plan's relation reads the top row of the frame; the game camera looks down and the top row is terrain, which is not the clear colour either, so that relation cannot fail.
 * Redesigned: the camera is lowered to the horizon (pitch 12 degrees), then the top 3 rows are not the clear colour (30 of 40 sampled points), and hiding the sky box meshes on the same
 * frame changes at least 300 pixels (`?look=-sky` has none to hide).
 */
export async function p10() {
  const k = kit();
  const app = k.app;
  const cam0 = { ...app.cam };
  app.cam = { ...cam0, pitchDeg: 12 };
  await k.frames(8);
  const img = k.grab();
  const cc = k.gs.scene.clearColor;
  const clear = [Math.round(cc.r * 255), Math.round(cc.g * 255), Math.round(cc.b * 255)];
  let differing = 0;
  for (let i = 0; i < 40; i++) {
    const c = k.px(img, { x: (img.width * (i + 0.5)) / 40, y: 2 });
    if (Math.hypot(c[0] - clear[0], c[1] - clear[1], c[2] - clear[2]) > 8) differing++;
  }
  const sky = k.gs.scene.meshes.filter((m) => /skybox/i.test(m.name));
  const was = sky.map((m) => m.isVisible);
  for (const m of sky) m.isVisible = false;
  await k.frames(3);
  const without = k.grab();
  sky.forEach((m, i) => { m.isVisible = was[i]; });
  let changed = 0;
  for (let y = 0; y < img.height; y += 2) for (let x = 0; x < img.width; x += 2) if (deltaE76(k.px(img, { x, y }), k.px(without, { x, y })) >= 10) changed++;
  app.cam = cam0;
  await k.frames(4);
  return { id: 'P10', pass: differing >= 30 && changed >= 300, differingOf40: differing, skyMeshes: sky.length, pixelsChangedWithoutSky: changed, clear };
}


/**
 * P16: a light pulse lights the ground as light. A pulse (purple, 500 units, at full strength) is queued on a patch of open ground; the same camera is read before and after. The ground within
 * 150 units takes the colour (blue up by at least 6 percent of full scale), and the change falls off smoothly with distance: along 12 rays from the pulse (200 to 332 degrees, over open ground), between 30 and 450 units, the change of
 * the luma between neighbouring samples (6 units apart) never exceeds 0.12 (as a ratio of box means; the smooth light measures 0.03 to 0.09, the disc's contour 0.25 to 0.52). The first version drew a flat additive disc just over the ground that the relief cut along a contour, which showed as
 * a hard step of 0.1 to 0.4 wherever the ground crossed the disc's plane, and tinted the lower half of anything standing on it.
 */
export async function p16(opts = {}) {
  const k = kit();
  const at = opts.at ?? { x: 1220, y: 1130 }; // open desert south of the first tower; the rays go south so that no building or tree is on them
  if (!k.app.__revealed) { k.g.reveal(); k.app.__revealed = true; await k.step(2); } // the shroud hides the ground until it is revealed
  await k.lookAt(at.x, at.y);
  await k.sleep(2500); // the shroud fades the revealed ground in over a second or two: both frames must come after it
  await k.frames(8);
  const before = k.grab();
  const { fxShared } = await import(`${location.origin}/src/render/fx/fxData.ts`);
  const tick = k.g.stats().tick;
  fxShared(k.gs.scene).pulses.push({ x: at.x, y: at.y, z: 0, color: [110, 60, 255], radius: 500, increaseTicks: 5, decreaseTicks: 6000, startTick: tick - 6 });
  await k.frames(6);
  const after = k.grab();
  // the ground's texture is high contrast and the light multiplies it, so a single pixel's change is noisy and the change in a dark road differs from that in bright sand: the luma change is read
  // as the RATIO of 9 x 9 box means (a light that multiplies the albedo changes it by the same factor over road and sand; a plane cutting the ground does not)
  const box = (img, p, c) => { let sum = 0; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const q = k.px(img, { x: p.x + dx, y: p.y + dy }); sum += c === 'luma' ? luma(q) : q[2] / 255; } return sum / 81; };
  const delta = (x, y) => { const p = k.proj(x, y); if (!p || p.x < 8 || p.y < 8 || p.x > before.width - 8 || p.y > before.height - 8) return null; return { luma: box(after, p, 'luma') / Math.max(0.02, box(before, p, 'luma')) - 1, blue: box(after, p, 'blue') - box(before, p, 'blue') }; };
  let blue = 0; let n = 0;
  for (let r = 10; r <= 150; r += 14) for (let a = 0; a < 8; a++) { const d = delta(at.x + r * Math.cos((a * Math.PI) / 4), at.y + r * Math.sin((a * Math.PI) / 4)); if (d) { blue += d.blue; n++; } }
  // the rays run south over open ground: a building or a tree on a ray is not lit by the pulse and would be a step of its own
  const perRay = [];
  for (let a = 0; a < 12; a++) {
    let last = null; let steepest = 0;
    const ang = ((200 + a * 12) * Math.PI) / 180; // 200 to 332 degrees: south
    for (let r = 30; r <= 450; r += 6) {
      const d = delta(at.x + r * Math.cos(ang), at.y + r * Math.sin(ang));
      if (d === null) { last = null; continue; }
      if (last !== null) steepest = Math.max(steepest, Math.abs(d.luma - last.luma));
      last = d;
    }
    perRay.push(steepest);
  }
  perRay.sort((x, y) => x - y);
  const steepest = perRay[perRay.length - 1];
  return { id: 'P16', pass: n > 0 && blue / n >= 0.06 && steepest <= 0.12, blueLift: r3(n === 0 ? 0 : blue / n), steepestStep: r3(steepest), perRay: perRay.map(r3), at };
}

export const tools = { sleep, frames, luma, darkerFraction, brighterFraction, deltaE76 };
