// Helpers of the 2050 audit harness (scripts/audit-2050.mjs): the roster and the ruleset numbers read from the committed 2050 content (content/packs/u2050-rules, docs/skins/2050),
// the automatic flags that judge a subject's record, and the writers of findings.md, results.json's summary and index.html. Nothing here reads Zero Hour data.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const FACTIONS = ['argent', 'kiln', 'fray', 'null-directive'];
const FACTION_ID = { argent: 'u2050.FactionArgent', kiln: 'u2050.FactionKiln', fray: 'u2050.FactionFray', 'null-directive': 'u2050.FactionNullDirective' };
export const TICK_S = 1 / 30;

/**
 * The live objects of the harness's two players that are not kept (the kept set is the faction's tech base and start objects, as they stood before the first subject). These are what
 * earlier subjects left in the arena: units, trained units, structures built through the UI, the attackers and targets. `live` is {id, owner, dead, ...} rows; returns those rows.
 */
export function arenaLeftovers(live, keep) {
  return live.filter((o) => !o.dead && (o.owner === 1 || o.owner === 2) && !keep.has(o.id));
}

/**
 * Upgrades the faction's buildable structures name as prerequisites (`prerequisites: [{ upgrade }]` in the ruleset, e.g. the Blackout's Escalation Protocol). The harness grants
 * them to player 1 up front, so every build button has the prerequisites it needs.
 */
export function prereqUpgrades(structures) {
  const out = new Set();
  for (const s of structures) for (const p of s.prerequisites ?? []) if (typeof p.upgrade === 'string') out.add(p.upgrade);
  return [...out].sort();
}

/** The tech base of a faction's roster: its buildable structures, without the walls and barricades (they are placed by hand, not stood up). */
export function techStructures(subjects) {
  return subjects.filter((s) => s.category === 'structure' && s.buildable && !/Wall|Barricade/i.test(s.name));
}

/** The roster and every ruleset number the checks compare against. */
export function loadStatic(root) {
  const rules = join(root, 'content/packs/u2050-rules/rules');
  const objects = readJson(join(rules, 'objects.json')).entries;
  const weapons = new Map(readJson(join(rules, 'weapons.json')).entries.map((w) => [w.id, w]));
  const locos = new Map(readJson(join(rules, 'locomotors.json')).entries.map((l) => [l.id, l]));
  const sets = new Map(readJson(join(rules, 'commandSets.json')).entries.map((s) => [s.id, s]));
  const commands = new Map(readJson(join(rules, 'commands.json')).entries.map((c) => [c.id, c]));
  const kinds = readJson(join(root, 'content/packs/engine-generic/weapon-kinds.json')).weapons;
  const bindings = readJson(join(root, 'content/packs/u2050-rules/unit-bindings.json')).bindings;
  const fxRows = readJson(join(root, 'content/packs/engine-generic/fx/objects.json')).weapons;
  const fxOf = (ref) => { const row = fxRows.find((w) => w.weapon === ref) ?? fxRows.find((w) => w.weapon === '*'); return { fire: row.fireFx.regular, impact: row.projectileDetonationFx.regular, specific: row.weapon !== '*' }; };
  const gameData = readJson(join(rules, 'gameData.json')).entries[0];
  const upgradeLabels = readJson(join(rules, 'upgrades.json')).entries.map((u) => String(u.label ?? u.id).toLowerCase());
  const audioPath = join(root, 'content/packs/u2050-audio/audio/events.json');
  const audioEvents = existsSync(audioPath) ? new Map(readJson(audioPath).events.map((e) => [e.id, e])) : new Map();
  // the abilities the design documents state that the ruleset does not encode (content/packs/u2050-rules/DRAFT.md, "Written in the documents, not encoded")
  const unencoded = new Map();
  const draftPath = join(root, 'content/packs/u2050-rules/DRAFT.md');
  if (existsSync(draftPath)) {
    let inAbilities = false;
    for (const line of readFileSync(draftPath, 'utf8').split('\n')) {
      if (/^### /.test(line)) inAbilities = /^### Abilities/.test(line);
      const m = inAbilities ? /^- (u2050\.[A-Za-z0-9]+): (.*)$/.exec(line) : null;
      if (m) (unencoded.get(m[1]) ?? unencoded.set(m[1], []).get(m[1])).push(m[2]);
    }
  }
  const docs = {};
  for (const f of FACTIONS) docs[f] = readJson(join(root, `docs/skins/2050/${f}.json`));
  const docIndex = (f) => {
    const d = docs[f];
    const m = new Map();
    for (const u of d.units) m.set(u.name.toLowerCase(), { ...u, docKind: 'unit' });
    for (const s of d.structures) m.set(s.name.toLowerCase(), { ...s, docKind: 'structure' });
    return m;
  };
  const docMaps = Object.fromEntries(FACTIONS.map((f) => [f, docIndex(f)]));
  // who builds what: the object a command set belongs to, and the commands in it
  const byCommandSet = new Map();
  for (const o of objects) if (o.commandSet) { const list = byCommandSet.get(o.commandSet) ?? []; list.push(o.id); byCommandSet.set(o.commandSet, list); }
  const builders = new Map(); // structure id -> builder object ids
  const producers = new Map(); // unit id -> producer object ids
  const trains = new Map(); // object id -> [{command, template}]
  const builds = new Map(); // object id -> [{command, template}]
  for (const o of objects) {
    const set = o.commandSet ? sets.get(o.commandSet) : null;
    if (!set) continue;
    for (const slot of set.slots) {
      const c = commands.get(slot.command);
      if (!c) continue;
      if (c.action === 'unitBuild' && c.object) { (producers.get(c.object) ?? producers.set(c.object, []).get(c.object)).push(o.id); (trains.get(o.id) ?? trains.set(o.id, []).get(o.id)).push({ command: c.id, template: c.object }); }
      if (c.action === 'dozerConstruct' && c.object) { (builders.get(c.object) ?? builders.set(c.object, []).get(c.object)).push(o.id); (builds.get(o.id) ?? builds.set(o.id, []).get(o.id)).push({ command: c.id, template: c.object }); }
    }
  }
  const byId = new Map(objects.map((o) => [o.id, o]));
  const startUnit = Object.fromEntries(readJson(join(rules, 'factions.json')).entries.filter((f) => f.playable).map((f) => [String(f.id).replace('u2050.Faction', '').toLowerCase(), f.startingUnits?.[0] ?? null]));
  const subjects = [];
  for (const faction of FACTIONS) {
    const list = objects.filter((o) => o.faction === FACTION_ID[faction] && (o.category === 'unit' || o.category === 'structure'));
    const rank = (o) => (o.category === 'unit' ? 0 : 2) + (o.buildable === 'yes' ? 0 : 1);
    list.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
    for (const o of list) subjects.push(describe(o, faction));
  }
  function describe(o, faction) {
    const body = o.components.find((c) => c.type.startsWith('body'));
    const wset = (o.weaponSets ?? [])[0];
    const ws = (wset?.weapons ?? []).map((w) => {
      const wp = weapons.get(w.ref);
      return { slot: w.slot, ref: w.ref, kind: kinds[w.ref] ?? null, range: wp?.range ?? null, minRange: wp?.minRange ?? 0, delayMs: wp ? wp.delayBetweenShotsMs.min : null, delayMaxMs: wp ? wp.delayBetweenShotsMs.max : null, clipSize: wp?.clipSize ?? 0, clipReloadMs: wp?.clipReloadMs ?? 0, damage: wp?.damage.primary ?? null, radius: wp?.damage.primaryRadius ?? 0, targets: wp?.targets ?? [], projectile: wp?.projectile ?? null, projectileSpeed: wp?.projectileSpeed ?? null, preAttackDelayMs: wp?.preAttackDelayMs ?? 0, fx: fxOf(w.ref) };
    });
    const lref = (o.locomotorSets ?? [])[0]?.refs?.[0] ?? null;
    const l = lref ? locos.get(lref) : null;
    const exit = o.components.find((c) => c.type.startsWith('productionExit'));
    const doc = docMaps[faction].get(String(o.label).toLowerCase()) ?? null;
    return {
      id: o.id, name: o.id.replace(/^u2050\./, ''), label: o.label, faction, category: o.category, buildable: o.buildable === 'yes', kinds: o.kinds, cost: o.cost?.money ?? null, buildTimeSec: o.cost?.buildTimeSec ?? null, hp: body?.config.maxHealth ?? null,
      geometry: o.geometry, prerequisites: o.prerequisites ?? [], buildCompletion: o.buildCompletion, commandSet: o.commandSet, vision: o.vision?.range ?? null,
      weapons: ws, loco: l ? { ref: lref, speed: l.speed, turnRateDegPerSec: l.turnRateDegPerSec, appearance: l.appearance, surfaces: l.surfaces, acceleration: l.acceleration, preferredHeight: l.preferredHeight } : null,
      startUnit: startUnit[faction] ?? null,
      buildCommand: [...commands.values()].find((c) => c.action === 'dozerConstruct' && c.object === o.id)?.id ?? null,
      builders: builders.get(o.id) ?? [], producers: producers.get(o.id) ?? [], trains: trains.get(o.id) ?? [], builds: builds.get(o.id) ?? [],
      exit: exit ? { type: exit.type, create: exit.config.unitCreatePoint ?? null, rally: exit.config.naturalRallyPoint ?? null } : null,
      art: bindings[o.id] ?? null, doc,
      unencoded: unencoded.get(o.id) ?? [],
      transportSlots: o.transportSlots ?? 0, maxSimultaneous: o.maxSimultaneousOfType ?? 0,
      armed: ws.length > 0, mobile: !!l && l.speed > 0 && o.category === 'unit',
      aircraft: o.kinds.includes('aircraft'), infantry: o.kinds.includes('infantry'), vehicle: o.kinds.includes('vehicle'),
    };
  }
  return { subjects, byId, weapons, locos, gameData, audioEvents, bindings, docs, upgradeLabels };
}

// ---- small maths --------------------------------------------------------------------------------------------------------------------------------------------------------
const angDelta = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const deg = (r) => (r * 180) / Math.PI;
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r2 = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);

/**
 * Speed, path length and turn rate from a sample series (`series` of {t ms, tick, x, y, yaw}). Time is measured in sim ticks (30 per second) when the series carries them, so a slow
 * frame rate in the browser does not change the answer; speeds and turn rates are taken over windows of at least 0.4 s so the quantisation of a 100 ms sample to whole ticks washes out.
 */
export function motionStats(series) {
  if (!series || series.length < 3) return null;
  const T = (p) => (p.tick !== undefined ? p.tick / 30 : p.t / 1000);
  let path = 0;
  for (let i = 1; i < series.length; i++) path += Math.hypot(series[i].x - series[i - 1].x, series[i].y - series[i - 1].y);
  let maxSpeed = 0, maxTurn = 0;
  for (let i = 0; i < series.length; i++) {
    let j = i + 1;
    while (j < series.length && T(series[j]) - T(series[i]) < 0.4) j++;
    if (j >= series.length) break;
    const dt = T(series[j]) - T(series[i]);
    if (dt <= 0) continue;
    maxSpeed = Math.max(maxSpeed, Math.hypot(series[j].x - series[i].x, series[j].y - series[i].y) / dt);
    maxTurn = Math.max(maxTurn, Math.abs(deg(angDelta(series[i].yaw, series[j].yaw))) / dt);
  }
  const first = series[0], last = series[series.length - 1];
  let turned = 0;
  for (let i = 1; i < series.length; i++) turned += Math.abs(deg(angDelta(series[i - 1].yaw, series[i].yaw)));
  const span = T(last) - T(first);
  return { path: r2(path), displacement: r2(Math.hypot(last.x - first.x, last.y - first.y)), maxSpeed: r2(maxSpeed), meanSpeed: r2(path / span), maxTurnDegPerSec: r2(maxTurn), yawChangeDeg: r2(deg(Math.abs(angDelta(first.yaw, last.yaw)))), turnedDeg: r2(turned), simSeconds: r2(span) };
}

/** Shots per second and the median interval from weaponFired ticks. */
export function fireStats(shots) {
  if (!shots || shots.length < 2) return null;
  const ticks = shots.map((s) => s.tick).sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < ticks.length; i++) gaps.push((ticks[i] - ticks[i - 1]) * (1000 / 30));
  return { shots: shots.length, medianGapMs: r2(median(gaps), 0), minGapMs: r2(Math.min(...gaps), 0), gaps: gaps.map((g) => Math.round(g)) };
}

// ---- flags ----------------------------------------------------------------------------------------------------------------------------------------------------------------
const SEVERITY = { blocker: 4, major: 3, minor: 2, polish: 1, info: 0 };
export const severityRank = (s) => SEVERITY[s] ?? 0;

/**
 * The automatic flags of one subject's record. Each is {severity, check, message, evidence?}; `check` is one of solar.io's seven questions' areas
 * (movement, animation, sound, polish, design, proportions, weapons, construction, harness).
 */
export function analyze(rec, subj, st) {
  const flags = [];
  const add = (severity, check, message, evidence) => flags.push({ severity, check, message, ...(evidence === undefined ? {} : { evidence }) });
  const r = rec.runs ?? {};
  if (rec.error) add('blocker', 'harness', `harness error: ${rec.error}`);
  for (const n of rec.harnessNotes ?? []) add('info', 'harness', n);
  const unit = subj.category === 'unit';

  // 1. movement and animation
  const mv = r.move;
  if (unit && subj.mobile && mv) {
    const ms = mv.stats;
    if (!mv.issued) add('major', 'movement', 'the move order did not get through the UI path (no order registered)');
    else if (ms && ms.displacement < 5) add('blocker', 'movement', `did not move: displacement ${ms.displacement} units in ${mv.sampleMs} ms after a move order${subj.loco ? ` (ruleset speed ${subj.loco.speed})` : ''}`);
    if (mv.headingErrDeg !== null && mv.headingErrDeg !== undefined && mv.headingErrDeg > 60) add('major', 'movement', `moved the wrong way: it travelled ${mv.headingErrDeg} deg off the direction it was ordered${mv.directCommandHeadingErrDeg !== undefined ? (typeof mv.directCommandHeadingErrDeg === 'number' ? `; sent the opposite way with the sim's own move command it went ${mv.directCommandHeadingErrDeg} deg off` : '; the sim\'s own move command then did not move it') : ''} (see the series in results.json)`, { series: (mv.series ?? []).slice(0, 6), target: mv.target });
    // a jet (wings locomotor) cannot stop: since the aircraft locomotor fix it circles its target, so "arrived false" is expected while it holds a circle near it; 150 units short or more is still flagged
    const jetCircles = subj.loco?.appearance === 'wings' && typeof mv.finalDistance === 'number' && mv.finalDistance < 150;
    if (mv.arrived === false && ms && ms.displacement >= 5 && jetCircles) add('info', 'movement', `jet circles its order target (${mv.finalDistance} units off after ${mv.waitedS} s): it cannot stop, so not arriving is expected`);
    else if (mv.arrived === false && ms && ms.displacement >= 5) add('minor', 'movement', `did not reach its order target (${mv.finalDistance} units short after ${mv.waitedS} s)`);
    if (ms && subj.loco && ms.displacement >= 5) {
      const ratio = ms.maxSpeed / subj.loco.speed;
      if (ratio < 0.6) add('minor', 'movement', `slow: measured top speed ${ms.maxSpeed} u/s is ${Math.round(ratio * 100)}% of the ruleset's ${subj.loco.speed}`, { measured: ms.maxSpeed, ruleset: subj.loco.speed });
      if (ratio > 1.25) add('minor', 'movement', `fast: measured top speed ${ms.maxSpeed} u/s is ${Math.round(ratio * 100)}% of the ruleset's ${subj.loco.speed}`, { measured: ms.maxSpeed, ruleset: subj.loco.speed });
    }
    if (ms && subj.loco && ms.turnedDeg > 45) {
      const ratio = ms.maxTurnDegPerSec / subj.loco.turnRateDegPerSec;
      if (ratio < 0.5) add('minor', 'movement', `turns slowly: ${ms.maxTurnDegPerSec} deg/s against the ruleset's ${subj.loco.turnRateDegPerSec}`);
      if (ratio > 1.5) add('minor', 'movement', `turns faster than the ruleset: ${ms.maxTurnDegPerSec} deg/s against ${subj.loco.turnRateDegPerSec}`);
    }
    const an = mv.anim;
    if (an && ms && ms.displacement >= 5) {
      const treadMove = Object.values(an.treadTravel ?? {}).some((v) => v > 0.01);
      const wheelMove = Object.values(an.wheelPath ?? {}).some((v) => v > 0.05);
      const nodeMove = (an.animated ?? []).filter((a) => !/^(turret|barrel|gun|muzzle|hull|armature)/i.test(a.name));
      const rotor = (an.animated ?? []).filter((a) => /rotor|prop|blade|fan/i.test(a.name));
      const hasRotorNode = (rec.nodes ?? []).some((n) => /rotor|prop|blade/i.test(n));
      const clipPlayed = (an.clipNames ?? []).length > 0 && (an.clipFrameSpan && an.clipFrameSpan[1] - an.clipFrameSpan[0] > 0.5);
      const clipChanged = (an.clipNames ?? []).length > 1;
      const anyLoco = treadMove || wheelMove || nodeMove.length > 0 || clipPlayed || clipChanged;
      const jetLike = subj.aircraft && !hasRotorNode; // a jet or a hovering transport has no wheel, leg or rotor to turn
      if (!anyLoco && jetLike) add('info', 'animation', 'aircraft with no rotor or propeller node: no locomotion animation is expected');
      else if (!anyLoco) add('major', 'animation', `no locomotion animation while moving: no tread/wheel motion, no animated node, no animation group frames (moved ${ms.displacement} units)`, { clip: an.clip, nodeCount: an.nodeCount });
      if (hasRotorNode && rotor.length === 0) add('major', 'animation', 'rotor/propeller nodes exist but did not turn while moving');
      if (subj.infantry && !(clipChanged || (an.clipNames ?? []).some((c) => /walk|run|move/i.test(c)))) add('major', 'animation', `infantry never played a walk/run animation group (played: ${(an.clipNames ?? []).join(', ') || 'none'})`);
      if (subj.loco && /track|tread/i.test(subj.loco.ref ?? '') && !treadMove && !nodeMove.length) add('minor', 'animation', 'tracked locomotor but no tread belt or bogie motion');
      if (subj.loco && /wheel/i.test(subj.loco.ref ?? '') && !wheelMove && !nodeMove.length) add('minor', 'animation', 'wheeled locomotor but no wheel rotation');
      if (an.clip && an.clip.length && an.clip.every((c) => c.targets === 0)) add('minor', 'animation', 'the animation group has no targeted animations (an empty stub clip)', { clip: an.clip });
    }
    if (mv.turretIdle === false) add('minor', 'animation', 'turret node did not follow the turret yaw');
  }
  if (unit && !subj.mobile && subj.loco === null && subj.armed === false && mv?.issued) { /* nothing to ask of a unit with no locomotor */ }
  if (unit && !subj.mobile && subj.loco && subj.loco.speed === 0) add('info', 'movement', 'ruleset locomotor speed is 0 (the unit cannot move by design)');

  // weapons
  const wp = r.attack;
  if (subj.armed) {
    if (!wp || !wp.issued) add('major', 'weapons', 'the attack order did not get through the UI path');
    if (wp && wp.issued && (wp.shots ?? []).length === 0) {
      // an aircraft makes attack runs and a flying target flies off: a 12.5 s window cannot settle those, so they are 'major' with the caveat, not 'blocker'
      const hedged = subj.aircraft || wp.targetTemplate === 'u2050.Comet';
      add(hedged ? 'major' : 'blocker', 'weapons', `did not fire: no weaponFired event in ${wp.windowS} s after an attack order on ${wp.targetTemplate} at ${wp.distance} units${hedged ? ' (an aircraft attacker needs an attack run and an aircraft target flies off: this window may be too short to say)' : ''}`, { weapon: subj.weapons[0]?.ref, range: subj.weapons[0]?.range });
    }
    const shots = (wp?.shots ?? []).filter(Boolean);
    if (shots.length) {
      const miss = shots.filter((s) => s.distToTip !== null);
      const worst = miss.length ? Math.max(...miss.map((s) => s.distToTip)) : null;
      const length = rec.proportions?.close?.modelWorld ? Math.max(rec.proportions.close.modelWorld.w, rec.proportions.close.modelWorld.d) : null;
      const limit = Math.max(8, (length ?? 0) * 0.2);
      if (worst !== null && worst > limit) {
        const noBone = shots.every((s) => s.boneFound === false);
        add(noBone ? 'major' : 'minor', 'weapons', `muzzle ${worst} units from the barrel tip (limit ${r2(limit, 1)})${noBone ? `: the model has no MUZZLE bone and the muzzle worked out from its ${shots[0].derived ?? 'centre (nothing)'} is still far from the barrel` : ''}`, { origin: shots[0].origin, tip: shots[0].tip, boneFound: shots[0].boneFound, derived: shots[0].derived ?? null });
      }
      if (shots.length && shots.every((s) => s.boneFound === false)) add('minor', 'weapons', `the model has no MUZZLE bone: the engine works the muzzle out from its ${shots[0].derived ?? 'centre'}; content should add a MUZZLE bone per barrel`, { derived: shots[0].derived ?? null });
      const fs = fireStats(shots);
      const w0 = subj.weapons[0];
      if (fs && w0 && w0.delayMs) {
        const expected = w0.delayMs + (w0.preAttackDelayMs || 0);
        const ratio = fs.medianGapMs / expected;
        if (w0.clipSize === 0 && (ratio > 1.4 || ratio < 0.7)) add('minor', 'weapons', `rate of fire: median gap ${fs.medianGapMs} ms against the ruleset's ${w0.delayMs} ms (${Math.round(ratio * 100)}%)`, { gaps: fs.gaps });
      }
      const aimErrs = shots.map((s) => s.aimErrDeg).filter((v) => v !== null);
      if (aimErrs.length && rec.hasTurret && Math.max(...aimErrs) > 25) add('minor', 'movement', `turret not on target when firing: aim error ${Math.max(...aimErrs)} deg`, { aimErrs });
      if (shots.some((s) => s.turrets && s.turrets.length)) {
        const bad = shots.find((s) => s.turrets.some((t) => t.nodeAngleDeg !== null && Math.abs(t.nodeAngleDeg - Math.abs(t.poseYawDeg + 0)) > 20 && Math.abs(t.nodeAngleDeg - Math.abs(t.poseYawDeg - 360)) > 20 && t.nodeAngleDeg > 5 === false));
        void bad;
      }
    }
    if (wp && wp.issued && shots.length) {
      if (!wp.impact || !wp.impact.ok) add('minor', 'weapons', 'no damage/impact event followed the first shot within the wait');
      if (!wp.fireShot || !wp.fireShot.ok) add('info', 'weapons', 'could not freeze a frame on the first shot');
    }
    if (shots.length && rec.shotSigns) { /* reserved */ }
    if (subj.armed && rec.turretCheck && rec.turretCheck.simTurns && !rec.turretCheck.nodes) add('major', 'animation', `the sim turns the turret (${rec.turretCheck.simTurnDeg} deg) but the model has no turret node bound, so the weapon cannot visibly track`);
  }

  // sound
  const snd = rec.sound ?? {};
  const resolved = (s) => (s?.files ?? []).filter((l) => l && !/stand-in/.test(l));
  const standIn = (s) => (s?.files ?? []).filter((l) => /stand-in/.test(l));
  for (const [kind, label] of [['select', 'select'], ['move', 'move'], ['attack', 'attack']]) {
    const s = snd[kind];
    if (!s) continue;
    if (!(s.cues ?? []).some((c) => c.name === `ack.${kind}`)) { if ((kind === 'select') || (kind === 'move' && subj.mobile) || (kind === 'attack' && subj.armed)) add('minor', 'sound', `no ack.${kind} cue came out of the UI ${label} order`); continue; }
    if (resolved(s).length === 0) add('minor', 'sound', `ack.${kind} cue played no sound file (${(s.files ?? []).join(' | ') || 'nothing resolved'})`);
  }
  if (subj.armed && snd.fire) {
    if (resolved(snd.fire).length === 0) add('minor', 'sound', `weapon fire has no sound of its own${standIn(snd.fire).length ? ' (only the generic stand-in)' : ' (nothing played)'}`);
  }
  if (snd.death) {
    if (resolved(snd.death).length === 0) add('minor', 'sound', `no death sound${standIn(snd.death).length ? ' (only the generic stand-in)' : ''}`);
  }

  // proportions
  const pr = rec.proportions;
  if (pr) {
    for (const [zoom, p] of Object.entries(pr)) {
      if (!p || !p.modelPx) continue;
      const mw = Math.max(p.modelPx.w, p.modelPx.h, 1); // the larger side of the projected box: a standing soldier is taller than wide
      if (p.barPx && p.barPx.w > 1.6 * mw) add('polish', 'proportions', `health bar ${p.barPx.w}px is ${r2(p.barPx.w / mw, 1)}x the model's ${mw}px width (${zoom} zoom)`, { bar: p.barPx.w, model: mw });
      if (p.barPx && p.barPx.w < 0.35 * mw && mw > 20) add('polish', 'proportions', `health bar ${p.barPx.w}px is only ${r2(p.barPx.w / mw, 2)}x the model's ${mw}px width (${zoom} zoom)`);
      if (p.ringPx && p.ringPx.w > 2.4 * mw) add('polish', 'proportions', `selection ring ${p.ringPx.w}px is ${r2(p.ringPx.w / mw, 1)}x the model's ${mw}px width (${zoom} zoom)`);
      // the ring lies flat on the ground, so it is compared with the model's horizontal extent: a standing soldier is 6 px wide and 20 px tall on screen, and its 14 px ring is no smaller than the
      // model (the 2050 audit re-run flagged 26 infantry by comparing the ring with the model's HEIGHT)
      if (p.ringPx && p.ringPx.w < 0.7 * p.modelPx.w) add('polish', 'proportions', `selection ring ${p.ringPx.w}px is smaller than the model's ${p.modelPx.w}px width (${zoom} zoom)`);
      if (p.footprintPx && p.footprintPx > 2.2 * mw) add('polish', 'proportions', `footprint ${p.footprintPx}px against model ${mw}px (${zoom} zoom)`);
    }
  }
  const rg = rec.rangeCircles;
  if (rg && rg.ok && subj.armed) {
    for (const w of subj.weapons) {
      const hit = (rg.ranges ?? []).find((q) => q.slot === w.slot);
      if (hit && w.range && Math.abs(hit.range - w.range) > Math.max(2, w.range * 0.1)) add('minor', 'proportions', `range circle of ${w.slot} is ${hit.range} but the ruleset says ${w.range}`);
    }
    if (!rg.meshDrawn) add('minor', 'proportions', 'the range overlay (F2) drew no circle for this object');
    else if (rg.overlay && rg.groundZ !== null && rg.overlay.y < rg.groundZ - 2) add('major', 'proportions', `the range overlay (F2) is drawn at height ${rg.overlay.y} but the ground under the object is at ${rg.groundZ}: the circle is under the terrain and cannot be seen`, rg.overlay);
    // the overlay is one mesh holding the circle of EVERY armed object in the world: its span is this object's range only when its circle is the only one
    if (rg.overlay && rg.overlay.circles === (rg.ranges?.length ?? 0) && subj.weapons[0]?.range && Math.abs(rg.overlay.spanX / 2 - (rg.ranges?.[0]?.range ?? 0)) > 3) add('minor', 'proportions', `the range overlay is ${rg.overlay.spanX / 2} units in radius but the sim reports ${rg.ranges?.[0]?.range}`);
  } else if (rg && !rg.ok && subj.armed) add('info', 'proportions', `range overlay unavailable: ${rg.why ?? 'no data'}`);

  // polish
  const px = rec.pixels;
  if (px?.default) {
    const d = px.default;
    if (d.pxW < 14 && d.pxH < 14) add('polish', 'polish', `tiny at default zoom: ${d.pxW} x ${d.pxH} px`, d);
    if (d.lumMean < 50 && d.darkFrac > 0.55) add('polish', 'polish', `reads as a dark blob at default zoom: mean luminance ${d.lumMean}, ${Math.round(d.darkFrac * 100)}% of sampled pixels near black`, d);
    else if (d.contrast < 14 && d.lumSd < 12) add('polish', 'polish', `low contrast against the ground at default zoom (contrast ${d.contrast}, spread ${d.lumSd})`, d);
  }
  const models = rec.models;
  if (models) {
    if (models.damagedReached) {
      const atDamaged = models.damagedModel && models.damagedModel !== models.idleModel;
      const atReally = models.reallyDamagedModel && models.reallyDamagedModel !== models.idleModel;
      if (!atDamaged && !atReally && models.reallyDamagedModel) add('minor', 'polish', `model never changes when damaged (still ${models.idleModel} at 66% and 32% health)`);
      else if (!atDamaged && atReally) add('polish', 'polish', `no visible change at the first damage threshold (70%): the damaged art shows only below 35% health`);
    }
    if (models.distinctModels !== undefined && models.distinctModels <= 1) add('minor', 'polish', 'only one model for every visual state (no damaged or really-damaged art)');
    if (models.hasWreck === false && !models.wreckBinding) add('minor', 'polish', 'no wreck art is bound to this subject (unit-bindings.json has no wreck)');
    if (models.wreckBinding && models.wreckArtLoaded === false) add('minor', 'polish', `the wreck art ${models.wreckBinding} did not load within 45 s of the subject's own art`);
    if (models.wreckArtReadyS !== undefined && models.wreckArtReadyS !== null && models.wreckArtReadyS > 12) add('polish', 'polish', `the wreck art took ${models.wreckArtReadyS} s to arrive after the unit's own: a unit killed sooner leaves no wreck`);
  }
  if (rec.death && rec.death.ok === false) add('minor', 'polish', `death: ${rec.death.why}`);
  if (rec.death && rec.death.wreckSeen === false && rec.death.wreckExpected) add('minor', 'polish', 'no wreck appeared after death within 25 s although its wreck art had loaded (intermittent: a clean spawn-and-kill of the same template did leave one, so the cause may be the pause the harness makes at the death tick; unconfirmed)');
  if (rec.errors && (rec.errors.game?.length || rec.errors.skins?.length)) add('major', 'harness', 'game/skin errors during the run', rec.errors);

  const da = rec.damageAttempt;
  if (da && !da.reached.includes('damaged')) {
    if (da.shotsAtSubject === 0) add(subj.aircraft ? 'major' : 'minor', 'design', `could not be damaged: ${da.attackers} ${da.attacker.replace('u2050.', '')} ordered to attack it never fired at it${subj.aircraft ? ' (an aircraft the other side\'s ' + (da.attacker === 'u2050.Lumen' ? 'anti-air tank' : 'guns') + ' could not target)' : ''}`, da);
    else if (da.damageEvents === 0) add('minor', 'design', `${da.shotsAtSubject} shots at it did no damage`, da);
    else add('info', 'harness', `damage stage timed out with ${da.damageTotal} damage dealt`, da);
  }
  // design
  const doc = subj.doc;
  if (!doc) add('info', 'design', 'no entry for this subject in docs/skins/2050/*.json (a general-variant object or an engine extra)');
  else {
    if (doc.cost !== undefined && subj.cost !== null && Number(doc.cost) !== subj.cost) add('minor', 'design', `cost ${subj.cost} in the ruleset but ${doc.cost} in the design document`);
    const role = `${doc.role ?? ''} ${doc.concept ?? ''}`.toLowerCase();
    const w0 = subj.weapons[0];
    if (/anti-air|anti air|aa\b/.test(role) && w0 && !w0.targets.some((t) => /air/i.test(t))) add('major', 'design', `designed as anti-air ("${doc.role}") but its weapon ${w0.ref} cannot target aircraft`, { targets: w0.targets });
    if (/anti-vehicle|anti vehicle|anti-armo|anti-tank/.test(role) && w0 && w0.damage !== null && w0.damage < 15) add('minor', 'design', `designed as anti-vehicle ("${doc.role}") but its weapon deals only ${w0.damage} per shot`);
    if (/artillery|long-range|long range/.test(role) && w0 && w0.range !== null && w0.range < 250) add('minor', 'design', `designed as long-range ("${doc.role}") but its weapon range is ${w0.range}`);
    if (/(fast|scout|light) /.test(String(doc.role ?? '').toLowerCase() + ' ') && subj.loco && subj.loco.speed < 40) add('minor', 'design', `designed as "${doc.role}" but its ruleset speed is ${subj.loco.speed}`);
    if (doc.at && subj.category === 'unit' && subj.producers.length) {
      const want = String(doc.at).toLowerCase();
      const have = subj.producers.map((id) => (st.byId.get(id)?.label ?? id).toLowerCase());
      if (!have.some((h) => want.includes(h) || h.includes(want))) add('minor', 'design', `designed to be built at ${doc.at} but the ruleset builds it at ${subj.producers.map((id) => st.byId.get(id)?.label ?? id).join(', ')}`);
    }
    if (doc.at && subj.category === 'unit' && subj.producers.length === 0 && subj.buildable) add('major', 'design', `designed to be built at ${doc.at} but no command set of the ruleset trains it`);
  }
  if (doc && Array.isArray(doc.abilities)) {
    const trainLabels = subj.trains.map((t) => String(st.byId.get(t.template)?.label ?? t.template).toLowerCase());
    for (const ab of doc.abilities) {
      const text = String(ab);
      const up = /^(.+?) \(upgrade\)/i.exec(text);
      if (up && !st.upgradeLabels.some((l) => l.includes(up[1].toLowerCase()) || up[1].toLowerCase().includes(l))) add('minor', 'design', `the design document lists the upgrade "${up[1]}" but the ruleset has no upgrade by that name`);
      const car = /carries (\d+) infantry/i.exec(text);
      if (car && subj.transportSlots < Number(car[1])) add('major', 'design', `designed to carry ${car[1]} infantry ("${text}") but the ruleset gives it ${subj.transportSlots} transport slots`);
      if (/^unarmed$/i.test(text) && subj.armed) add('minor', 'design', 'the design document says "Unarmed" but the ruleset gives it a weapon');
      if (/limit one per player/i.test(text) && subj.maxSimultaneous !== 1) add('minor', 'design', `designed as "Limit one per player" but the ruleset's limit is ${subj.maxSimultaneous || 'none'}`);
      const bd = /^builds (.+)$/i.exec(text);
      if (bd) for (const n of bd[1].split(/,| and /).map((x) => x.trim().toLowerCase()).filter(Boolean)) if (!trainLabels.some((l) => l === n || l.includes(n)) && !subj.builds.some((b) => String(st.byId.get(b.template)?.label ?? '').toLowerCase().includes(n))) add('minor', 'design', `designed to build ${n} ("${text}") but no command of its command set builds it`);
    }
  }
  if (subj.unencoded.length) add('info', 'design', `${subj.unencoded.length} documented abilit${subj.unencoded.length === 1 ? 'y has' : 'ies have'} no encoding in the ruleset (DRAFT.md): ${subj.unencoded.join('; ')}`, { unencoded: subj.unencoded });
  if (subj.buildable && subj.category === 'structure' && subj.builders.length === 0) add('major', 'design', 'buildable structure but no command set has a build command for it');
  if (subj.category === 'unit' && !subj.armed && subj.weapons.length === 0 && /attack|assault|battle|tank|gun/i.test(`${doc?.role ?? ''}`)) add('minor', 'design', `role "${doc?.role}" suggests an armed unit but the ruleset gives it no weapon`);

  // construction
  const cn = rec.construction;
  if (subj.category === 'structure' && subj.buildable) {
    if (!cn) add('major', 'construction', 'the construction audit did not run');
    else {
      if (!cn.uiButton?.ok) add('major', 'construction', `could not start placement through the UI: ${cn.uiButton?.why ?? 'unknown'}`);
      else if (!cn.placed) add('major', 'construction', `the placement click did not start construction (${cn.placeNote ?? 'no structure appeared'})`);
      if (cn.ghost && cn.ghost.color && cn.ghost.color[0] > 0.7 && cn.ghost.color[1] < 0.4) add('polish', 'construction', `the placement ghost is red at a valid site (answer ${cn.placementAnswer?.code ?? '?'})`, cn.ghost);
      if (cn.placementAnswer && cn.placementAnswer.code && !/^(ok|legal|clear)/i.test(String(cn.placementAnswer.code))) add('minor', 'construction', `the sim called the chosen site "${cn.placementAnswer.code}"`);
      if (cn.stages) {
        const seen = cn.stages.filter((s) => s.ok).length;
        if (seen < 3) add('minor', 'construction', `only ${seen} of ${cn.stages.length} construction stages could be captured`);
        const keys = new Set(cn.stages.filter((s) => s.ok).map((s) => s.shown));
        // art with its own construction pictures changes model state; art without them gets the engine's site, whose visible progress is the reveal line (fraction of the model shown),
        // read from the scene while the sim is paused at each stage. The stages must show the model rising: strictly more of it at each sampled stage, and not all of it before the last.
        const fr = cn.stages.filter((s) => s.ok && s.site && !s.site.finished && typeof s.site.frac === 'number').map((s) => s.site.frac);
        const risen = fr.length >= 3 && fr.every((v, i) => i === 0 || v > fr[i - 1] + 0.02);
        if (fr.length >= 3 && !risen) add('minor', 'construction', 'the model does not show progress across the construction stages (the reveal line does not rise)', { reveal: fr });
        if (keys.size <= 1 && seen >= 3 && !risen) add('polish', 'construction', 'no visual stage change during construction other than the rise out of the ground (one model state throughout)', { shown: [...keys], reveal: fr });
        const prog = cn.stages.filter((s) => s.ok && typeof s.construction === 'number' && s.construction >= 0).map((s) => s.construction);
        if (prog.some((v, i) => i > 0 && v < prog[i - 1])) add('minor', 'construction', 'construction progress went backwards', { prog });
      }
      // builders face their work: at the stages sampled with the sim paused (25 percent and later, when the builder is at the site), its heading must be toward the structure
      const fc = (cn.facing ?? []).filter((f) => f.target >= 25);
      if (fc.length) {
        const worst = Math.max(...fc.map((f) => f.errDeg));
        if (worst > 45) add('minor', 'animation', `the builder did not face its work: heading ${worst} deg off the bearing to the site while building`, { facing: cn.facing });
      } else if (cn.builderId !== null && cn.builderId !== undefined && cn.finished) add('info', 'harness', 'builder facing not sampled (no construction stage captured with the builder alive)');
      if (cn.buildSeconds && subj.buildTimeSec) {
        const ratio = cn.buildSeconds / subj.buildTimeSec;
        if (ratio > 1.6 || ratio < 0.5) add('minor', 'construction', `built in ${cn.buildSeconds} s against the ruleset's ${subj.buildTimeSec} s (${Math.round(ratio * 100)}%)`);
      }
      if (!cn.finished) add('major', 'construction', 'the structure never finished building');
    }
  }
  if (subj.category === 'structure') {
    const pd = rec.production;
    if (subj.trains.length) {
      if (!pd || !pd.ran) add('minor', 'construction', `production not audited${pd?.why ? `: ${pd.why}` : ''}`);
      else {
        if (!pd.unitAppeared) add('major', 'construction', `a unit queued through the UI never came out of the structure (${pd.template})`);
        if (pd.exit && pd.exit.insideFootprint) add('minor', 'construction', `the unit appeared inside the structure's footprint (${pd.exit.local.fwd}, ${pd.exit.local.lat} from its centre)`, pd.exit);
        if (pd.exit && pd.exit.expectedCreate && pd.exit.local) {
          const dx = pd.exit.local.fwd - pd.exit.expectedCreate.x, dy = pd.exit.local.lat - pd.exit.expectedCreate.y;
          if (Math.hypot(dx, dy) > 60) add('minor', 'construction', `unit appeared ${r2(Math.hypot(dx, dy))} units from the ruleset's create point`, pd.exit);
        }
        if (pd.rally && pd.rally.set && !pd.rally.reached) add('minor', 'construction', `the unit did not go to the rally point set through the UI (${pd.rally.finalDistance} units short)`);
        if (pd.rally && !pd.rally.set) add('minor', 'construction', `the rally point could not be set through the UI (${pd.rally.why})`);
      }
    }
  }
  return flags;
}

/** Sound identity across subjects: the same pool of files under the same cue kind. Called with every record. */
export function crossSoundFlags(records) {
  const out = [];
  const kinds = ['select', 'move', 'attack', 'fire', 'death'];
  for (const kind of kinds) {
    const groups = new Map();
    for (const r of records) {
      const pools = soundPools(r, kind);
      for (const p of pools) {
        const key = p.join('|');
        if (!key) continue;
        (groups.get(key) ?? groups.set(key, new Set()).get(key)).add(r.id);
      }
    }
    for (const [key, set] of groups) {
      if (set.size < 2) continue;
      const names = [...set];
      const sev = kind === 'death' ? 'info' : 'minor';
      const pool = key.split('|');
      for (const id of names) out.push({ id, flag: { severity: sev, check: 'sound', message: `${kind} sound is the same file pool as ${names.filter((n) => n !== id).map((n) => n.replace(/^u2050\./, '')).join(', ')} (${pool.length} files, e.g. ${pool[0]})`, evidence: { kind, pool } } });
    }
  }
  return out;
}
export function soundPools(r, kind) {
  const s = r.sound?.[kind];
  if (!s) return [];
  return (s.cues ?? []).filter((c) => c.pool && c.pool.length && !(kind !== 'death' && /^(fx|death|eva)/.test(c.name) && false)).filter((c) => (kind === 'death' ? true : c.name.startsWith(kind === 'fire' ? 'fire' : 'ack.') || c.name === 'event')).map((c) => [...c.pool].sort());
}

/** One table of every subject's sound per event kind (the pool of files, or what is missing), so shared and absent sounds can be read at a glance. */
export function soundMatrixMarkdown(records) {
  const base = (f) => String(f).replace(/^pack:/, '').split('/').pop().replace(/_\d+\.ogg$/, '').replace(/\.ogg$/, '');
  const cell = (r, kind) => {
    const s = r.sound?.[kind];
    if (!s) return 'n/a';
    const real = (s.files ?? []).filter((l) => !/stand-in/.test(l));
    const pools = soundPools(r, kind);
    if (real.length === 0) return (s.files ?? []).some((l) => /stand-in/.test(l)) ? 'stand-in only' : (s.cues ?? []).length ? 'cue, no file' : 'none';
    const names = [...new Set(pools.length ? pools.map((p) => base(p[0])) : real.map((l) => base(l.split(' ').slice(1).join(' '))))];
    return names.join(', ');
  };
  const L = ['# 2050 sound matrix', '', 'What each subject plays for each event, through the real UI path (select, move and attack orders) and the sim (fire, death). A pool name is the family of takes the catalog resolved; the same name in two rows is the same sound. "none" means no cue came out; "stand-in only" means the generic synthesised burst played instead of a recorded file.', ''];
  for (const f of FACTIONS) {
    const rs = records.filter((r) => r.faction === f);
    L.push(`## ${f}`, '', '| subject | select | move | attack | fire | death |', '|---|---|---|---|---|---|');
    for (const r of rs) L.push(`| ${r.name} | ${['select', 'move', 'attack', 'fire', 'death'].map((k) => cell(r, k)).join(' | ')} |`);
    L.push('');
  }
  return L.join('\n');
}

export function summarizeFlags(all) {
  const bySev = {}, byCheck = {};
  for (const f of all) { bySev[f.severity] = (bySev[f.severity] ?? 0) + 1; byCheck[f.check] = (byCheck[f.check] ?? 0) + 1; }
  return { total: all.length, bySeverity: bySev, byCheck };
}

/** How many subjects each check actually ran for, against how many it applies to: a check that silently did not run must not read as a pass. */
export function coverage(records, subjects) {
  const byId = new Map(subjects.map((s) => [s.id, s]));
  const rows = [];
  const add = (check, applies, ran) => { const a = records.filter((r) => applies(r, byId.get(r.id))); rows.push({ check, applies: a.length, ran: a.filter((r) => ran(r, byId.get(r.id))).length }); };
  const any = () => true;
  add('spawned and audited at all (no harness error)', any, (r) => !r.error);
  add('idle / default / close-up shots', any, (r) => r.shots?.includes('idle') && r.shots?.includes('default'));
  add('select through the UI (sound + selection confirmed)', any, (r) => (r.sound?.select?.cues ?? []).length > 0);
  add('proportions: bar, ring, footprint in pixels (3 views)', any, (r) => !!r.proportions?.close?.modelPx && !!r.proportions?.default?.modelPx && !!r.proportions?.top?.modelPx);
  add('pixel probes (default and close)', any, (r) => !!r.pixels?.default && !!r.pixels?.close);
  add('range circles measured', (r, s) => s.armed, (r) => !!r.rangeCircles?.ok && (r.rangeCircles.px ?? []).length > 0);
  add('move: order issued, 3.3 s animation sample, turning and moving shots', (r, s) => s.category === 'unit' && s.mobile, (r) => !!r.runs?.move?.stats && r.shots?.includes('moving'));
  add('move: reached its target', (r, s) => s.category === 'unit' && s.mobile, (r) => r.runs?.move?.arrived === true);
  add('attack: order through the UI, shots recorded', (r, s) => s.armed, (r) => (r.runs?.attack?.shots ?? []).length > 0);
  add('attack: muzzle against barrel tip measured', (r, s) => s.armed, (r) => (r.runs?.attack?.shots ?? []).some((x) => x.distToTip !== null));
  add('attack: frame frozen on the first shot / on the first impact', (r, s) => s.armed, (r) => r.shots?.includes('firing') && r.shots?.includes('impact'));
  add('sound: move / attack / fire cues', (r, s) => s.armed && s.mobile, (r) => !!r.sound?.move && !!r.sound?.attack && !!r.sound?.fire);
  add('damage: damaged and really-damaged frames', any, (r) => r.shots?.includes('damaged') && r.shots?.includes('really-damaged'));
  add('death: death, dying and wreck frames, death sound recorded', any, (r) => r.shots?.includes('death') && r.shots?.includes('wreck') && !!r.sound?.death);
  add('wreck stood where the subject died', (r, s) => !!s.art?.wreck, (r) => r.death?.wreckSeen === true);
  add('construction through the UI: ghost, placement, 5 stages', (r, s) => s.category === 'structure' && s.buildable, (r) => r.construction?.placed === true && (r.construction?.stages ?? []).filter((x) => x.ok).length >= 4);
  add('production: unit out of the structure, rally point set through the UI', (r, s) => s.category === 'structure' && s.trains.length > 0, (r) => r.production?.unitAppeared === true && r.production?.rally?.set === true);
  return rows;
}

export function findingsMarkdown(records, meta, subjects = []) {
  const all = records.flatMap((r) => (r.flags ?? []).map((f) => ({ ...f, id: r.id, faction: r.faction, name: r.name })));
  const sum = summarizeFlags(all);
  const L = [];
  L.push('# 2050 audit findings', '');
  L.push(`Run ${meta.started} on ${meta.base}, ${records.length} subjects (${meta.counts}). Every flag below was raised by \`scripts/audit-2050.mjs\` from the measurements in results.json; open \`index.html\` for the shots behind them. A flag is a lead for a reviewer, not a verdict.`, '');
  L.push('## Totals', '', `${sum.total} flags.`, '', '| severity | count |', '|---|---|');
  for (const s of ['blocker', 'major', 'minor', 'polish', 'info']) L.push(`| ${s} | ${sum.bySeverity[s] ?? 0} |`);
  L.push('', '| area | count |', '|---|---|');
  for (const [k, v] of Object.entries(sum.byCheck).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${v} |`);
  if (subjects.length) {
    L.push('', '## Coverage', '', 'How many subjects each check ran for, of how many it applies to. A gap here is a check that did not run, not a pass.', '', '| check | ran | applies |', '|---|---|---|');
    for (const c of coverage(records, subjects)) L.push(`| ${c.check} | ${c.ran} | ${c.applies} |`);
  }
  const gaps = records.map((r) => ({ r, f: (r.flags ?? []).find((x) => x.check === 'design' && x.evidence?.unencoded) })).filter((x) => x.f);
  if (gaps.length) {
    L.push('', '## Designed but not encoded', '', 'Abilities the faction documents state that `content/packs/u2050-rules` does not encode (`DRAFT.md`, "Written in the documents, not encoded"): the design says the subject does this, the game cannot yet.', '', '| subject | documented, not in the ruleset |', '|---|---|');
    for (const { r, f } of gaps) L.push(`| ${r.faction} / ${r.name} | ${f.evidence.unencoded.join('; ')} |`);
  }
  // grouped by message class so a repeated cause reads once
  const classOf = (f) => f.message.replace(/\d+(\.\d+)?/g, 'N').replace(/\(.*?\)/g, '').replace(/same file pool as .*$/, 'same file pool as others').replace(/\bu2050\.\w+/g, 'X').slice(0, 90);
  const groups = new Map();
  for (const f of all) {
    const key = `${f.severity}|${f.check}|${classOf(f)}`;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(f);
  }
  const ordered = [...groups.entries()].sort((a, b) => severityRank(b[0].split('|')[0]) - severityRank(a[0].split('|')[0]) || b[1].length - a[1].length);
  L.push('', '## By pattern', '', 'The same cause across subjects, worst first.', '');
  for (const [key, list] of ordered) {
    const [sev, check] = key.split('|');
    if (list.length < 2) continue;
    L.push(`### [${sev}] ${check}: ${list[0].message.slice(0, 140)}${list.length > 1 ? ' ...' : ''} (${list.length} subjects)`, '', list.map((f) => `${f.name} (${f.faction})`).join(', '), '');
  }
  L.push('## By subject', '');
  for (const r of records) {
    const fl = (r.flags ?? []).filter((f) => f.severity !== 'info');
    const info = (r.flags ?? []).filter((f) => f.severity === 'info');
    L.push(`### ${r.faction} / ${r.name} (${r.category}${r.buildable ? '' : ', not player-buildable'})`, '');
    if (!fl.length && !info.length) L.push('No flags.', '');
    for (const f of [...fl].sort((a, b) => severityRank(b.severity) - severityRank(a.severity))) L.push(`- **${f.severity}** [${f.check}] ${f.message}`);
    for (const f of info) L.push(`- info [${f.check}] ${f.message}`);
    L.push('');
  }
  return L.join('\n');
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function indexHtml(records, meta) {
  const rows = [];
  for (const f of FACTIONS) {
    const rs = records.filter((r) => r.faction === f);
    rows.push(`<h2>${f[0].toUpperCase() + f.slice(1)} <small>${rs.length} subjects</small></h2><div class="grid">`);
    for (const r of rs) {
      const flags = r.flags ?? [];
      const worst = flags.reduce((m, x) => Math.max(m, severityRank(x.severity)), 0);
      const sev = ['info', 'polish', 'minor', 'major', 'blocker'][worst];
      const counts = ['blocker', 'major', 'minor', 'polish'].map((s) => [s, flags.filter((x) => x.severity === s).length]).filter(([, n]) => n);
      const s = r.summary ?? {};
      rows.push(`<a class="card ${sev}" href="${f}/${r.name}/contact.html"><img loading="lazy" src="${f}/${r.name}/contact.png" alt="${esc(r.name)}"><div class="meta"><b>${esc(r.name)}</b> <span>${r.category}${r.buildable ? '' : ' / not buildable'}</span><div class="chips">${counts.map(([k, n]) => `<i class="${k}">${n} ${k}</i>`).join('') || '<i class="ok">no flags</i>'}</div><div class="sum">${esc([s.speed, s.turn, s.fire, s.built, s.sound].filter(Boolean).join(' · '))}</div></div></a>`);
    }
    rows.push('</div>');
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>2050 audit</title><style>
:root{--bg:#0e1116;--fg:#e6e9ee;--mut:#8b94a3;--card:#161b22;--line:#2a313c;--blocker:#ff5d5d;--major:#ff9f43;--minor:#e8d44d;--polish:#6cc4ff;--ok:#5fd38d}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif;padding:16px}
h1{margin:0 0 4px}h2{margin:28px 0 10px;border-bottom:1px solid var(--line);padding-bottom:4px}small{color:var(--mut);font-weight:400}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.card{display:block;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--line);border-radius:6px;overflow:hidden;color:inherit;text-decoration:none}
.card.blocker{border-left-color:var(--blocker)}.card.major{border-left-color:var(--major)}.card.minor{border-left-color:var(--minor)}.card.polish{border-left-color:var(--polish)}
.card img{width:100%;display:block;background:#000;aspect-ratio:16/10;object-fit:cover}.meta{padding:8px 10px}.meta span{color:var(--mut);font-size:12px}
.chips i{font-style:normal;font-size:11px;padding:1px 6px;border-radius:9px;margin-right:4px;background:#222a35}.chips .blocker{color:var(--blocker)}.chips .major{color:var(--major)}.chips .minor{color:var(--minor)}.chips .polish{color:var(--polish)}.chips .ok{color:var(--ok)}
.sum{color:var(--mut);font-size:12px;margin-top:4px}a.top{color:var(--polish)}
</style></head><body><h1>2050 audit</h1><p>${esc(meta.started)} · ${records.length} subjects · <a class="top" href="findings.md">findings.md</a> · <a class="top" href="results.json">results.json</a></p>${rows.join('')}</body></html>`;
}

export function subjectHtml(rec, subj, shotNames) {
  const flags = (rec.flags ?? []).map((f) => `<li class="${f.severity}"><b>${f.severity}</b> [${f.check}] ${esc(f.message)}</li>`).join('');
  const doc = subj.doc;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(rec.name)} audit</title><style>
:root{--bg:#0e1116;--fg:#e6e9ee;--mut:#8b94a3;--line:#2a313c}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif;padding:16px;max-width:1400px}
a{color:#6cc4ff}ul{padding-left:18px}li.blocker b{color:#ff5d5d}li.major b{color:#ff9f43}li.minor b{color:#e8d44d}li.polish b{color:#6cc4ff}li.info{color:var(--mut)}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:10px}.shots figure{margin:0}.shots img{width:100%;border:1px solid var(--line)}figcaption{color:var(--mut);font-size:12px}
pre{background:#161b22;padding:10px;overflow:auto;font-size:12px;border:1px solid var(--line)}</style></head><body>
<p><a href="../../index.html">&larr; index</a></p><h1>${esc(rec.faction)} / ${esc(rec.name)}</h1>
<p>${rec.category}${rec.buildable ? '' : ', not player-buildable'} · hp ${subj.hp} · cost ${subj.cost} · ${subj.weapons.map((w) => `${w.ref.replace('u2050.Weapon_', '')} (${w.kind}, range ${w.range}, ${w.damage} dmg, ${w.delayMs} ms)`).join('; ') || 'unarmed'} · ${subj.loco ? `${subj.loco.ref.replace('u2050.Loco_', '')} speed ${subj.loco.speed}, turn ${subj.loco.turnRateDegPerSec}/s` : 'no locomotor'}</p>
${doc ? `<p><b>Design:</b> ${esc(doc.role ?? '')}. ${esc(doc.concept ?? doc.look ?? '')}</p>` : ''}
<h3>Flags</h3><ul>${flags || '<li class="info">none</li>'}</ul>
<h3>Shots</h3><div class="shots">${shotNames.map((n) => `<figure><a href="${n}.png"><img loading="lazy" src="${n}.png"></a><figcaption>${n}</figcaption></figure>`).join('')}</div>
<h3>Data</h3><pre>${esc(JSON.stringify({ summary: rec.summary, runs: rec.runs && { move: rec.runs.move && { ...rec.runs.move, anim: undefined, stats: rec.runs.move.stats }, attack: rec.runs.attack && { ...rec.runs.attack, shots: (rec.runs.attack.shots ?? []).slice(0, 3) } }, sound: rec.sound, proportions: rec.proportions, rangeCircles: rec.rangeCircles, pixels: rec.pixels, models: rec.models, construction: rec.construction, production: rec.production, death: rec.death }, null, 1))}</pre>
</body></html>`;
}
