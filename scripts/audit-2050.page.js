// The page half of the 2050 audit harness (scripts/audit-2050.mjs injects this file into the running game page, dev server only). It reads the game through the
// dev-only `window.__game` hooks and the runtime objects behind them (the App, its UnitLayer, the skin instances); it changes nothing in the game except through the
// sim's own commands and the pointer events a player would make. It installs `window.__audit`.
(() => {
  if (window.__audit) return;
  const g = window.__game;
  const app = g.app;
  const scene = app.gs.scene;
  const canvas = document.getElementById('scene');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frames = (n = 1) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const A = (window.__audit = { events: [], cues: [], notes: [], catalog: [], mine: new Set(), arm: null, installedAt: performance.now() });
  const TICK_MS = 1000 / 30;
  const cam = () => scene.activeCamera;
  const V3 = () => cam().position.constructor;
  const round = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);
  const angDelta = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const poseOf = (id) => app.client.store.cur.get(id) ?? null;
  const viewOf = (id) => app.units.views.get(id) ?? null;
  const skinInfo = (id) => app.units.skinOf(id);
  const heightAt = (x, y) => app.mapInfo.heightAt(x, y);

  // ---- hooks: sim events, cues, resolved sound files ------------------------------------------------------------------------------------------------------------------
  const FIRE_FRONT = 5;
  const FIRE_UP = 6;
  A.install = () => {
    if (A.installed) return true;
    A.installed = true;
    const origEvent = app.onEvent.bind(app);
    app.onEvent = (e, nowMs) => {
      const rec = { ...e, _t: Math.round(performance.now() - A.installedAt) };
      if (rec.type === 'weaponFired') { try { rec.shot = A.shotDetail(e); } catch (err) { rec.shotError = String(err); } }
      if (A.events.length < 20000 && rec.type !== 'boxGained' && rec.type !== 'docked') A.events.push(rec);
      origEvent(e, nowMs);
      const arm = A.arm;
      if (arm && !arm.done && rec.type === arm.type && (arm.match === undefined || arm.match(rec))) {
        arm.done = true;
        arm.rec = rec;
        setTimeout(() => { if (arm.pause) app.client.pause(); arm.paused = true; arm.tick = app.client.store.tick; arm.flash = A.flashState(arm.id); }, arm.delay ?? 30);
      }
    };
    const origSound = app.sound.bind(app);
    app.sound = (cues) => { for (const c of cues) A.cues.push({ ...c, _t: Math.round(performance.now() - A.installedAt) }); origSound(cues); };
    const origNote = app.audio.note.bind(app.audio);
    app.audio.note = (line) => { A.notes.push({ line, _t: Math.round(performance.now() - A.installedAt) }); origNote(line); };
    const cat = app.audio.catalog;
    if (cat && typeof cat.find === 'function') {
      const f0 = cat.find.bind(cat);
      cat.find = (n, v, b) => { const h = f0(n, v, b); A.catalog.push({ name: n, variant: v ?? null, by: b ?? null, files: h ? h.files.slice(0, 16) : null, _t: Math.round(performance.now() - A.installedAt) }); return h; };
      if (typeof cat.event === 'function') {
        const e0 = cat.event.bind(cat);
        cat.event = (id) => { const h = e0(id); A.catalog.push({ name: 'event', variant: id, by: null, files: h ? h.files.slice(0, 16) : null, _t: Math.round(performance.now() - A.installedAt) }); return h; };
      }
    }
    return true;
  };
  /** Empties the logs (a long run would hit the cap and silently stop recording events); marks taken after this are valid. */
  A.resetLogs = () => { A.events.length = 0; A.cues.length = 0; A.notes.length = 0; A.catalog.length = 0; A.arm = null; return true; };
  A.mark = () => ({ ev: A.events.length, cue: A.cues.length, note: A.notes.length, cat: A.catalog.length, t: Math.round(performance.now() - A.installedAt), tick: app.client.store.tick });
  A.since = (m) => ({ events: A.events.slice(m.ev), cues: A.cues.slice(m.cue), notes: A.notes.slice(m.note), catalog: A.catalog.slice(m.cat) });
  A.sound = (m) => {
    const s = A.since(m);
    const catalogOf = (c) => s.catalog.find((k) => (c.name === 'event' ? k.name === 'event' && k.variant === c.variant : k.name === c.name && k.variant === (c.variant ?? null) && k.by === (c.by ?? null)));
    return {
      cues: s.cues.map((c) => { const k = catalogOf(c); return { name: c.name, variant: c.variant ?? null, by: c.by ?? null, pool: k ? k.files : null }; }),
      files: s.notes.map((n) => n.line),
    };
  };

  // ---- lifecycle ---------------------------------------------------------------------------------------------------------------------------------------------------------
  A.spawn = async (template, owner, x, y, yaw = 0, track = true) => {
    const before = new Set(g.objects().map((o) => o.id));
    g.debugCommand({ type: 'debug.spawn', player: 1, template, owner, pos: { x, y, z: heightAt(x, y) }, yaw });
    for (let i = 0; i < 80; i++) {
      await sleep(50);
      const o = g.objects().find((o) => !before.has(o.id) && o.template === template && o.owner === owner);
      if (o) { if (track) A.mine.add(o.id); return o.id; }
    }
    return null;
  };
  A.waitSkin = async (id, ms = 25000) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const s = skinInfo(id);
      if (s && s.skin.parts.every((p) => p.root !== null && !p.pending)) { await frames(3); return true; }
      await sleep(150);
    }
    return false;
  };
  A.kill = (ids) => { const live = ids.filter((i) => { const o = poseOf(i); return o && !o.dead; }); if (live.length) g.debugCommand({ type: 'debug.kill', player: 1, objects: live }); };
  // every object the match holds that is not dead: the arena check (scripts/audit-2050.mjs reset) compares these with the kept set
  A.liveObjects = () => g.objects().filter((o) => !o.dead).map((o) => ({ id: o.id, owner: o.owner, template: o.template, x: round(o.x), y: round(o.y) }));
  // player upgrades the tech base's prerequisites name (the Blackout needs Escalation Protocol), granted by the sim's own debug.setUpgrade to player 1 through any object of theirs
  A.grantUpgrades = (upgrades) => {
    const own = g.objects().find((o) => o.owner === 1 && !o.dead);
    if (!own) return 0;
    for (const upgrade of upgrades) g.debugCommand({ type: 'debug.setUpgrade', player: 1, objects: [own.id], upgrade, on: true });
    return upgrades.length;
  };
  // wrecks, bodies and rubble from the previous subject would sit in this one's shots (the 2050 audit photographed 13 subjects inside an earlier wreck)
  A.clearWrecks = () => { app.units.clearWrecks(); };
  /** Kills the computer player's mobile units wandering near the arena (not the ones this harness made), and zeroes its cash so it cannot rebuild a wave. */
  A.sweep = (cx, cy, radius) => {
    const ids = g.objects().filter((o) => o.owner === 2 && !A.mine.has(o.id) && Math.hypot(o.x - cx, o.y - cy) < radius && app.client.catalog.get(o.template)?.kinds.some((k) => ['infantry', 'vehicle', 'aircraft'].includes(k))).map((o) => o.id);
    if (ids.length) A.kill(ids);
    const p2 = g.players()[2];
    if (p2 && p2.money > 0) g.debugCommand({ type: 'debug.giveMoney', player: 1, to: 2, amount: -p2.money });
    return ids.length;
  };
  A.setup = async () => {
    A.install();
    g.reveal();
    g.debugCommand({ type: 'debug.giveMoney', player: 1, to: 1, amount: 200000 });
    app.client.setSpeed(1);
    app.client.resume();
    return { tick: app.client.store.tick, players: g.players().length };
  };
  A.cam = async (x, y, zoom, pitchDeg, yaw = 0) => { app.setCameraPose(x === null ? null : { x, y, zoom, yaw, ...(pitchDeg === undefined || pitchDeg === null ? {} : { pitchDeg }) }); await frames(4); return true; };
  A.pause = () => app.client.pause();
  A.resume = () => { app.client.resume(); return true; };
  A.speed = (s) => app.client.setSpeed(s);
  A.clearSelection = () => { app.selected.clear(); };

  // ---- projection and pointer input ---------------------------------------------------------------------------------------------------------------------------------
  const rect = () => canvas.getBoundingClientRect();
  /** A scene point to CSS pixels of the page. */
  const project = (px, py, pz) => {
    const r = rect();
    const V = V3();
    const eng = scene.getEngine();
    const p = V.Project(new V(px, py, pz), cam().getWorldMatrix().constructor.Identity(), scene.getTransformMatrix(), { x: 0, y: 0, width: eng.getRenderWidth(), height: eng.getRenderHeight() });
    const k = r.width / eng.getRenderWidth();
    return { x: r.left + p.x * k, y: r.top + p.y * k, z: p.z };
  };
  /** A sim point (x, y on the ground, z up) to CSS pixels of the page. */
  A.screen = (x, y, z) => { const p = project(x, z ?? heightAt(x, y), -y); return { x: round(p.x, 1), y: round(p.y, 1) }; };
  A.screenOf = (id) => { const p = app.pickables().find((q) => q.id === id); if (!p) return null; const r = rect(); return { x: round(r.left + p.sx, 1), y: round(r.top + p.sy, 1) }; };
  const fire = (type, x, y, button, buttons) => {
    const r = rect();
    canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    void r;
  };
  A.uiSelect = async (id) => {
    const s = A.screenOf(id);
    if (!s) return { ok: false, why: 'not pickable' };
    const m = A.mark();
    fire('pointermove', s.x, s.y, 0, 0); fire('pointerdown', s.x, s.y, 0, 1); fire('pointerup', s.x, s.y, 0, 0);
    await sleep(500);
    return { ok: app.selected.has(id), selected: [...app.selected], sound: A.sound(m) };
  };
  A.uiRightClickGround = async (x, y) => {
    const s = A.screen(x, y);
    const m = A.mark();
    fire('pointermove', s.x, s.y, 0, 0); fire('pointerdown', s.x, s.y, 2, 2); fire('contextmenu', s.x, s.y, 2, 2); fire('pointerup', s.x, s.y, 2, 0);
    await sleep(400);
    return { screen: s, sound: A.sound(m) };
  };
  A.uiRightClickObject = async (id) => {
    const s = A.screenOf(id);
    if (!s) return { ok: false, why: 'not pickable' };
    const m = A.mark();
    fire('pointermove', s.x, s.y, 0, 0); fire('pointerdown', s.x, s.y, 2, 2); fire('contextmenu', s.x, s.y, 2, 2); fire('pointerup', s.x, s.y, 2, 0);
    await sleep(400);
    return { ok: true, screen: s, sound: A.sound(m) };
  };
  A.uiLeftClickGround = async (x, y, hold = 0) => {
    const s = A.screen(x, y);
    fire('pointermove', s.x, s.y, 0, 0);
    await frames(2);
    fire('pointerdown', s.x, s.y, 0, 1);
    if (hold) await sleep(hold);
    fire('pointerup', s.x, s.y, 0, 0);
    await sleep(300);
    return s;
  };
  A.uiHover = async (x, y) => { const s = A.screen(x, y); fire('pointermove', s.x, s.y, 0, 0); await frames(3); return s; };
  A.buttons = () => [...document.querySelectorAll('.cb-btn')].map((b) => ({ command: b.dataset.command, slot: b.dataset.slot, text: b.textContent.trim(), cls: b.className }));
  A.uiButton = (command) => {
    const b = document.querySelector(`.cb-btn[data-command="${command}"]`);
    if (!b) return { ok: false, why: 'no such button' };
    if (/restricted|disabled/.test(b.className)) return { ok: false, why: `button state: ${b.className}` };
    b.click();
    return { ok: true };
  };
  /** Where a control-bar button is on the page (the control bar takes its clicks from pointerdown/pointerup on its container, so a real mouse click on this point is the player's click). */
  A.buttonRect = (command) => {
    const b = document.querySelector(`.cb-btn[data-command="${command}"]`);
    if (!b) return { ok: false, why: 'no such button' };
    if (/restricted|disabled/.test(b.className)) return { ok: false, why: `button state: ${b.className}` };
    const r = b.getBoundingClientRect();
    return { ok: true, x: round(r.left + r.width / 2, 1), y: round(r.top + r.height / 2, 1), cls: b.className };
  };
  A.placementState = () => { const p = app.placement; return p ? { template: p.template, answer: p.answer ?? null, pos: p.pos ?? null, anchor: p.anchor ?? null } : null; };
  A.ghostInfo = () => {
    const gh = app.ghost;
    if (!gh) return null;
    const mat = gh.mat;
    const meshes = gh.root ? gh.root.getChildMeshes(false).filter((m) => m.isEnabled()).length : 0;
    return { color: mat ? [round(mat.diffuseColor?.r), round(mat.diffuseColor?.g), round(mat.diffuseColor?.b)] : null, emissive: mat ? [round(mat.emissiveColor?.r), round(mat.emissiveColor?.g), round(mat.emissiveColor?.b)] : null, alpha: mat ? round(mat.alpha) : null, enabledMeshes: meshes };
  };
  A.key = (code) => { window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); };

  // ---- reading a unit --------------------------------------------------------------------------------------------------------------------------------------------------
  A.state = (id) => {
    const p = poseOf(id);
    if (!p) return null;
    const o = g.objects().find((q) => q.id === id);
    return { x: round(p.x), y: round(p.y), z: round(p.z), yaw: round(p.yaw, 4), tYaw: round(p.turretYaw[0], 4), tPitch: round(p.turretPitch[0], 4), health: round(p.health, 4), dead: p.dead, construction: p.construction, airborne: p.airborne, owner: p.owner, flags: o ? undefined : undefined };
  };
  A.catalogInfo = (template) => app.client.catalog.get(template) ?? null;
  A.flashState = (id) => { const s = skinInfo(id); if (!s) return null; const pr = s.skin.probe(); return { flashNodes: pr.flashNodes, flashVisible: pr.flashVisible, slots: pr.slots }; };

  const nodeTransformSig = (n) => {
    let q = n.rotationQuaternion ? [n.rotationQuaternion.x, n.rotationQuaternion.y, n.rotationQuaternion.z, n.rotationQuaternion.w] : null;
    if (!q) { // a node turned by Euler angles: the half-angle quaternion to first order (enough to see that it moved)
      const e = [n.rotation.x / 2, n.rotation.y / 2, n.rotation.z / 2, 1];
      const l = Math.hypot(...e);
      q = e.map((v) => v / l);
    }
    return [q[0], q[1], q[2], q[3], n.position.x, n.position.y, n.position.z, n.scaling.x, n.scaling.y, n.scaling.z];
  };
  const quatAngle = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); };
  const modelNodes = (id) => {
    const s = skinInfo(id);
    if (!s) return [];
    const out = [];
    for (const p of s.skin.parts) for (const [name, node] of p.nodes) out.push({ name, node });
    return out;
  };
  const clipOf = (id) => {
    const s = skinInfo(id);
    if (!s) return null;
    const out = [];
    for (const p of s.skin.parts) {
      const c = p.clip;
      if (!c) continue;
      const an = c.animatables?.[0];
      out.push({ name: c.name, playing: c.isPlaying, speed: round(c.speedRatio, 3), frame: an ? round(an.masterFrame, 2) : null, from: c.from, to: c.to, targets: c.targetedAnimations?.length ?? 0, loop: c.loopAnimation });
    }
    return out;
  };

  /**
   * Samples a unit's motion for `ms` milliseconds every `stepMs`: its pose, every model node's local transform (so a leg, a rotor, a wheel or a tread bogie that moves is seen as a
   * node that moved), the tread belts' texture offsets, the wheel angles, the animation group (name, frame, speed) and the turret node against the turret yaw the sim reports.
   */
  A.sample = async (id, ms, stepMs = 100) => {
    const s0 = skinInfo(id);
    const nodes = modelNodes(id);
    const sigs0 = nodes.map((n) => nodeTransformSig(n.node));
    let prevSigs = sigs0;
    const path = nodes.map(() => ({ rot: 0, pos: 0, maxRot: 0 }));
    const series = [];
    const clipNames = new Set();
    let clipFrames = [];
    const treads0 = s0 ? s0.skin.probe().treads : {};
    let treadsLast = { ...treads0 };
    let treadsTravel = {};
    const wheels0 = s0 ? s0.skin.probe().wheels.map((w) => ({ ...w })) : [];
    let wheelPath = {};
    let prevWheels = wheels0;
    const t0 = performance.now();
    let n = 0;
    while (performance.now() - t0 < ms) {
      const p = poseOf(id);
      if (!p) break;
      const now = performance.now() - t0;
      const pr = skinInfo(id)?.skin.probe();
      const sigs = nodes.map((nd) => nodeTransformSig(nd.node));
      sigs.forEach((sg, i) => {
        const a = quatAngle(prevSigs[i], sg);
        const dp = Math.hypot(sg[4] - prevSigs[i][4], sg[5] - prevSigs[i][5], sg[6] - prevSigs[i][6]);
        path[i].rot += Number.isFinite(a) ? a : 0; path[i].pos += dp;
        const tot = quatAngle(sigs0[i], sg);
        if (Number.isFinite(tot)) path[i].maxRot = Math.max(path[i].maxRot, tot);
      });
      prevSigs = sigs;
      if (pr) {
        for (const k of Object.keys(pr.treads)) { treadsTravel[k] = (treadsTravel[k] ?? 0) + Math.abs(pr.treads[k] - (treadsLast[k] ?? 0)); }
        treadsLast = { ...pr.treads };
        pr.wheels.forEach((w, i) => { for (const k of Object.keys(w)) { const d = Math.abs(w[k] - (prevWheels[i]?.[k] ?? 0)); if (Number.isFinite(d)) wheelPath[k] = (wheelPath[k] ?? 0) + d; } });
        prevWheels = pr.wheels.map((w) => ({ ...w }));
      }
      const clips = clipOf(id) ?? [];
      clips.forEach((c) => { clipNames.add(c.name.replace(/#\d+$/, '')); });
      clipFrames.push(clips.map((c) => c.frame));
      series.push({ t: Math.round(now), tick: app.client.store.tick, x: round(p.x, 2), y: round(p.y, 2), z: round(p.z, 2), yaw: round(p.yaw, 4), tYaw: round(p.turretYaw[0], 4), tPitch: round(p.turretPitch[0], 4), airborne: p.airborne, h: round(p.health, 3) });
      n++;
      await sleep(stepMs);
    }
    const animated = nodes.map((nd, i) => ({ name: nd.name, rot: round(path[i].rot, 3), maxRot: round(path[i].maxRot, 3), pos: round(path[i].pos, 3) })).filter((a) => a.rot > 0.02 || a.pos > 0.05).sort((a, b) => b.rot - a.rot);
    const frameSpan = (() => { const flat = clipFrames.map((f) => f[0]).filter((v) => v !== null && v !== undefined); return flat.length ? [Math.min(...flat), Math.max(...flat)] : null; })();
    return {
      n, series, animated: animated.slice(0, 24), animatedCount: animated.length, nodeCount: nodes.length,
      treadTravel: Object.fromEntries(Object.entries(treadsTravel).map(([k, v]) => [k, round(v, 4)])), wheelPath: Object.fromEntries(Object.entries(wheelPath).map(([k, v]) => [k, round(v, 4)])),
      clipNames: [...clipNames], clipFrameSpan: frameSpan, clip: clipOf(id), probe: (() => { const q = skinInfo(id)?.skin.probe(); return q ? { tires: q.tires, treadMeshes: q.treadMeshes, slots: q.slots, shown: q.shown, tilt: q.tilt } : null; })(),
    };
  };

  /** Turret facts: how many turret nodes the model has, where each is turned to against the turret yaw the sim reports. */
  A.turrets = (id) => {
    const s = skinInfo(id);
    const p = poseOf(id);
    if (!s || !p) return null;
    const out = [];
    for (const part of s.skin.parts) {
      for (const t of part.turrets) {
        const q = t.node.rotationQuaternion;
        const rel = q ? q.multiply(t.base.conjugate()) : null;
        out.push({ node: t.node.name, slot: t.slot, artYaw: round(t.artYaw, 3), nodeAngleDeg: rel ? round((2 * Math.acos(Math.min(1, Math.abs(rel.w))) * 180) / Math.PI, 1) : null, poseYawDeg: round((p.turretYaw[t.slot] * 180) / Math.PI, 1), hasPitch: !!t.pitchNode });
      }
    }
    return out;
  };

  // ---- geometry: model bounds, the muzzle the game uses against the barrel tip ----------------------------------------------------------------------------------------
  const meshesOf = (id, turretOnly) => {
    const s = skinInfo(id);
    if (!s) return [];
    const out = [];
    const turretNodes = turretOnly ? s.skin.parts.flatMap((p) => p.turrets.map((t) => t.node)) : [];
    const roots = turretOnly && turretNodes.length ? turretNodes : s.skin.parts.map((p) => p.root).filter(Boolean);
    for (const r of roots) for (const m of [r, ...r.getChildMeshes(false)]) if (m.getTotalVertices && m.getTotalVertices() > 0 && m.isEnabled() && !/flash|muzzleflash/i.test(m.name)) out.push(m);
    return out;
  };
  const cornersOf = (m) => { m.computeWorldMatrix(true); const bb = m.getBoundingInfo().boundingBox; return bb.vectorsWorld; };
  /** The world box (scene coords) of the drawn model. */
  A.modelBox = (id) => {
    const ms = meshesOf(id, false);
    if (!ms.length) return null;
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const m of ms) for (const c of cornersOf(m)) { mn = [Math.min(mn[0], c.x), Math.min(mn[1], c.y), Math.min(mn[2], c.z)]; mx = [Math.max(mx[0], c.x), Math.max(mx[1], c.y), Math.max(mx[2], c.z)]; }
    return { mn, mx };
  };
  const rectOfCorners = (pts) => { const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); return { x0: round(Math.min(...xs), 1), y0: round(Math.min(...ys), 1), x1: round(Math.max(...xs), 1), y1: round(Math.max(...ys), 1), w: round(Math.max(...xs) - Math.min(...xs), 1), h: round(Math.max(...ys) - Math.min(...ys), 1) }; };
  const boxCorners = (b) => { const o = []; for (const x of [b.mn[0], b.mx[0]]) for (const y of [b.mn[1], b.mx[1]]) for (const z of [b.mn[2], b.mx[2]]) o.push(project(x, y, z)); return o; };

  /** Proportions in screen pixels: the model's projected box, the health bar, the selection ring, the footprint on the ground. */
  A.proportions = (id) => {
    const v = viewOf(id);
    const b = A.modelBox(id);
    const p = poseOf(id);
    if (!v || !p) return null;
    const out = { radius: round(v.radius), height: round(v.height), modelWorld: b ? { w: round(b.mx[0] - b.mn[0]), d: round(b.mx[2] - b.mn[2]), h: round(b.mx[1] - b.mn[1]) } : null };
    if (b) out.modelPx = rectOfCorners(boxCorners(b));
    const meshRect = (mesh) => { if (!mesh || !mesh.isEnabled()) return null; mesh.computeWorldMatrix(true); return rectOfCorners(mesh.getBoundingInfo().boundingBox.vectorsWorld.map((c) => project(c.x, c.y, c.z))); };
    out.barPx = v.bars ? meshRect(v.bars.bar) : null;
    out.barFillPx = v.bars ? meshRect(v.bars.fill) : null;
    out.ringPx = meshRect(v.ring);
    // the footprint circle on the ground (the pick radius of the unit): project its left and right extremes
    const gz = p.z;
    const l = project(p.x - v.radius, gz, -p.y), r = project(p.x + v.radius, gz, -p.y);
    out.footprintPx = round(Math.hypot(r.x - l.x, r.y - l.y), 1);
    out.centerPx = (() => { const c = project(p.x, gz, -p.y); return { x: round(c.x, 1), y: round(c.y, 1) }; })();
    return out;
  };

  /**
   * The point a shot starts from, as the game computes it (packages/client/src/fx/dispatch.ts onFired: the MUZZLE bone of the generic binding, else the front of the model),
   * and the geometric tip of the barrel (the farthest point of the turret's, or the whole model's, meshes along the way the weapon points). Sim coordinates (x, y ground, z up).
   */
  A.shotDetail = (e) => {
    const id = e.source;
    const p = poseOf(id);
    const s = skinInfo(id);
    if (!p || !s) return null;
    const bl = app.units.boneLocator;
    // the way the weapon points, as the dispatcher hands it to the locator: the bearing from the shooter to its target
    const tgt = e.target?.kind === 'object' ? poseOf(e.target.id) : e.target?.kind === 'position' ? { x: e.target.pos.x, y: e.target.pos.y } : null;
    const aimTo = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : undefined;
    const numbered = e.barrel > 0 ? `MUZZLE${String(e.barrel + 1).padStart(2, '0')}` : 'MUZZLE';
    let pt = bl.locate(id, numbered, { x: 0, y: 0, z: 0, yaw: 0 }, aimTo);
    if (pt && pt.found === false && numbered !== 'MUZZLE') pt = bl.locate(id, 'MUZZLE', { x: 0, y: 0, z: 0, yaw: 0 }, aimTo);
    if (!pt) return null;
    const found = pt.found !== false;
    // a model with no MUZZLE bone: the locator works the muzzle out from the model (`derived`); only a locator that cannot leaves the fixed step the dispatcher adds
    const origin = found || pt.derived ? { x: pt.x, y: pt.y, z: pt.z } : { x: pt.x + Math.cos(pt.yaw) * FIRE_FRONT, y: pt.y + Math.sin(pt.yaw) * FIRE_FRONT, z: pt.z + FIRE_UP };
    const slot = e.slot === 'secondary' ? 1 : 0;
    const aimYaw = p.yaw + (s.skin.parts.some((q) => q.turrets.length) ? p.turretYaw[slot] ?? 0 : 0);
    const f = [Math.cos(aimYaw), Math.sin(aimYaw)];
    const turretMeshes = meshesOf(id, true);
    const ms = turretMeshes.length ? turretMeshes : meshesOf(id, false);
    let best = null;
    for (const m of ms) {
      const cs = cornersOf(m).map((c) => ({ x: c.x, y: -c.z, z: c.y }));
      let mxF = -Infinity;
      for (const c of cs) mxF = Math.max(mxF, c.x * f[0] + c.y * f[1]);
      if (!best || mxF > best.f) {
        const lat = [-f[1], f[0]];
        const lm = cs.reduce((a, c) => a + (c.x * lat[0] + c.y * lat[1]), 0) / cs.length;
        const zm = cs.reduce((a, c) => a + c.z, 0) / cs.length;
        best = { f: mxF, lat: lm, z: zm, name: m.name, lat0: lat };
      }
    }
    const tip = best ? { x: best.f * f[0] + best.lat * best.lat0[0], y: best.f * f[1] + best.lat * best.lat0[1], z: best.z } : null;
    const dist = tip ? Math.hypot(tip.x - origin.x, tip.y - origin.y, tip.z - origin.z) : null;
    const fwdOff = tip ? (origin.x - tip.x) * f[0] + (origin.y - tip.y) * f[1] : null;
    const t = tgt;
    const bearing = t ? Math.atan2(t.y - p.y, t.x - p.x) : null;
    return {
      weapon: e.weapon, slot: e.slot, barrel: e.barrel, tick: e.tick, boneFound: found, derived: pt.derived ?? null, origin: { x: round(origin.x), y: round(origin.y), z: round(origin.z) }, tip: tip ? { x: round(tip.x), y: round(tip.y), z: round(tip.z), mesh: best.name } : null,
      distToTip: dist === null ? null : round(dist), forwardOffsetFromTip: fwdOff === null ? null : round(fwdOff), pose: { x: round(p.x), y: round(p.y), yaw: round(p.yaw, 3), tYaw: round(p.turretYaw[slot], 3) },
      bearingDeg: bearing === null ? null : round((bearing * 180) / Math.PI, 1), aimErrDeg: bearing === null ? null : round((Math.abs(angDelta(aimYaw, bearing)) * 180) / Math.PI, 1),
      turrets: A.turrets(id), flash: A.flashState(id),
    };
  };

  // ---- ranges, pixels, models -------------------------------------------------------------------------------------------------------------------------------------------
  A.ranges = async (id, on) => {
    const cb = document.getElementById('dbg-ranges');
    if (!cb) return { ok: false, why: 'no ranges checkbox' };
    if (cb.checked !== on) app.hud.toggleDebug('ranges');
    if (!on) return { ok: true };
    let frame = null;
    for (let i = 0; i < 40; i++) { await sleep(100); frame = app.client.debugFrame; if (frame && frame.ranges.some((r) => r.id === id)) break; }
    const rs = frame ? frame.ranges.filter((r) => r.id === id) : [];
    const p = poseOf(id);
    const px = p ? rs.map((r) => { const c = project(p.x, p.z + 1.5, -p.y), e = project(p.x + r.range, p.z + 1.5, -p.y); return { slot: r.slot, range: r.range, radiusPx: round(Math.hypot(e.x - c.x, e.y - c.y), 1) }; }) : [];
    const mesh = scene.getMeshByName('ranges');
    // where the overlay really is: its height against the ground under the object (a ring under the terrain cannot be seen) and the size it was drawn at
    let overlay = null;
    if (mesh) { mesh.computeWorldMatrix(true); const bb = mesh.getBoundingInfo().boundingBox; overlay = { circles: frame ? frame.ranges.length : null, y: round(bb.maximumWorld.y, 2), spanX: round(bb.maximumWorld.x - bb.minimumWorld.x, 1), spanZ: round(bb.maximumWorld.z - bb.minimumWorld.z, 1) }; }
    return { ok: true, ranges: rs, px, meshDrawn: !!mesh, overlay, groundZ: p ? round(heightAt(p.x, p.y), 2) : null }; // the terrain under the object: an aircraft's own z includes its altitude, which is not where the circle belongs
  };
  /** Mean luminance, contrast and darkness of the model's pixels against the ground around it (render pixels), from the live canvas. */
  A.pixels = (id) => {
    const b = A.modelBox(id);
    if (!b) return null;
    const eng = scene.getEngine();
    const r = rect();
    const k = eng.getRenderWidth() / r.width;
    const cs = boxCorners(b);
    const x0 = Math.min(...cs.map((c) => c.x)) - r.left, x1 = Math.max(...cs.map((c) => c.x)) - r.left, y0 = Math.min(...cs.map((c) => c.y)) - r.top, y1 = Math.max(...cs.map((c) => c.y)) - r.top;
    const pts = [];
    const N = 9;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) pts.push({ x: (x0 + ((x1 - x0) * (i + 0.5)) / N) * k, y: (y0 + ((y1 - y0) * (j + 0.5)) / N) * k });
    const pad = Math.max(8, (x1 - x0) * 0.5);
    const ring = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ring.push({ x: ((x0 + x1) / 2 + Math.cos(a) * ((x1 - x0) / 2 + pad)) * k, y: ((y0 + y1) / 2 + Math.sin(a) * ((y1 - y0) / 2 + pad)) * k }); }
    const res = g.probe([...pts, ...ring]);
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const inner = res.pixels.slice(0, pts.length).map(lum), outer = res.pixels.slice(pts.length).map(lum);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
    return { lumMean: round(mean(inner), 1), lumSd: round(sd(inner), 1), darkFrac: round(inner.filter((v) => v < 40).length / inner.length, 2), groundLum: round(mean(outer), 1), contrast: round(Math.abs(mean(inner) - mean(outer)), 1), pxW: round(x1 - x0, 1), pxH: round(y1 - y0, 1) };
  };
  /** Which model each visual state of the object uses, and the one shown now (to see that damaged and wreck art exist and are used). */
  A.models = (id) => {
    const s = skinInfo(id);
    if (!s) return null;
    return s.skin.parts.map((p) => ({ renderer: p.def.renderer, states: p.def.states.map((st, i) => ({ i, model: st.model, conditions: st.conditions })), transitions: p.def.transitions?.length ?? 0, entered: p.enteredKey, shownModel: (() => { const m = /^s(\d+)$/.exec(p.enteredKey); return m ? p.def.states[Number(m[1])]?.model ?? null : null; })() }));
  };
  /** The construction site as drawn now: how much of the model the reveal line shows (a fraction of its height) and whether the working deck is up. */
  A.site = (id) => { const s = app.units.siteOf(id); return s ? { reveal: round(s.reveal, 2), top: round(s.top, 2), frac: s.top > 0 ? round(s.reveal / s.top, 3) : null, deck: s.deck, finished: s.finished } : null; };
  A.wreckInfo = (template) => {
    const t = app.units.skinTemplate(`wreck:${template}`);
    return { hasWreckSkin: !!t, wrecksNow: app.units.wreckCount() };
  };
  A.wrecksNow = () => app.units.deathLayer.corpses.map((w) => ({ x: round(w.last.x), y: round(w.last.y), template: w.last.template, style: w.style, ageMs: round(performance.now() - w.bornMs) }));
  A.unitStats = () => app.units.stats();
  A.nodes = (id) => modelNodes(id).map((n) => n.name);
  A.objectsNear = (x, y, r) => g.objects().filter((o) => Math.hypot(o.x - x, o.y - y) < r).map((o) => ({ ...o, x: round(o.x), y: round(o.y), health: round(o.health, 3) }));
  A.errors = () => ({ game: g.errors(), skins: (() => { const out = []; for (const [id, v] of app.units.views) if (v.skin && v.skin.errors.length) out.push({ id, errors: v.skin.errors.slice(0, 3) }); return out; })() });

  // ---- waiting and pausing ---------------------------------------------------------------------------------------------------------------------------------------------
  /** Resolves when `pred()` is true (polled every frame) or after `ms`. */
  A.waitUntil = async (src, ms) => { const pred = new Function('A', 'g', 'app', `return (${src})`); const t0 = performance.now(); while (performance.now() - t0 < ms) { if (pred(A, g, app)) return true; await frames(1); } return false; };
  /** Arms a pause on the next event of `type` that passes `matchSrc` (a function body over `e`), `delay` ms after it; resolves with what happened. */
  A.pauseOn = async (type, matchSrc, delay, ms, id) => {
    const match = matchSrc ? new Function('e', `return (${matchSrc})`) : undefined;
    const arm = (A.arm = { type, match, delay, pause: true, done: false, paused: false, id });
    const t0 = performance.now();
    while (performance.now() - t0 < ms && !arm.paused) await sleep(15);
    return { ok: arm.paused, tick: arm.tick ?? null, rec: arm.rec ? { type: arm.rec.type, tick: arm.rec.tick, shot: arm.rec.shot ?? null, pos: arm.rec.pos ?? null, amount: arm.rec.amount ?? null } : null, flash: arm.flash ?? null };
  };
  A.waitHealth = async (id, below, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { const p = poseOf(id); if (!p || p.dead) return { ok: false, dead: true }; if (p.health <= below) { app.client.pause(); await sleep(60); return { ok: true, health: round(poseOf(id)?.health, 3) }; } await sleep(30); } return { ok: false, health: round(poseOf(id)?.health, 3) }; };
  /** Resolves when the structure's construction reaches `atLeast` percent (pausing the sim there unless it is 100), is done, stalls for 15 s, or `ms` pass. */
  A.waitConstruction = async (id, atLeast, ms) => {
    const t0 = performance.now();
    let last = null, lastAt = performance.now();
    while (performance.now() - t0 < ms) {
      const p = poseOf(id);
      if (!p) return { ok: false, gone: true };
      if (p.construction !== last) { last = p.construction; lastAt = performance.now(); }
      if (p.construction === -1 || p.construction >= atLeast) {
        if (atLeast < 100 && p.construction !== -1) app.client.pause();
        await sleep(60);
        return { ok: true, construction: poseOf(id)?.construction ?? null };
      }
      if (performance.now() - lastAt > 15000) return { ok: false, stalled: true, construction: p.construction };
      await sleep(25);
    }
    return { ok: false, construction: poseOf(id)?.construction ?? null };
  };
  A.sleep = (ms) => sleep(ms);
  A.tick = () => app.client.store.tick;
  A.sinceMark = (m) => A.since(m);
  /** Waits for the wreck art of a template (it streams in after the unit's own art) and says how long it took. */
  A.wreckReady = async (template, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (app.units.skinTemplate(`wreck:${template}`)) return { ok: true, s: round((performance.now() - t0) / 1000, 1) }; await sleep(250); } return { ok: false, s: round((performance.now() - t0) / 1000, 1) }; };
  A.track = (id) => { A.mine.add(id); return true; };
  A.version = 1;
  return true;
})();
