#!/usr/bin/env node
// Self-check of the audit harness's judgement (no browser): a clean synthetic record raises no flag, and each defect injected into it raises the flag that names it. A flag
// that cannot fail would report "all clear" for ever, so this is the harness's own mutation test:  node scripts/audit-2050-selfcheck.mjs
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStatic, analyze, crossSoundFlags, motionStats, fireStats, arenaLeftovers, prereqUpgrades, techStructures } from './audit-2050-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const st = loadStatic(root);
const subj = st.subjects.find((s) => s.id === 'u2050.Sabre');
const series = (dx, turn = 0) => Array.from({ length: 33 }, (_, i) => ({ t: i * 100, tick: i * 3, x: 700 - dx * i, y: 1000, yaw: turn * Math.min(i, 12) }));
const speed = subj.loco.speed;
const good = () => ({
  id: subj.id, name: subj.name, faction: 'argent', category: 'unit', buildable: true, harnessNotes: [], nodes: ['HULL', 'TURRET'], hasTurret: true,
  runs: {
    move: { issued: true, sampleMs: 3300, stats: motionStats(series((speed * 0.1) / 1, (Math.PI / 12) * 0.6)), headingErrDeg: 3, arrived: true, finalDistance: 2, anim: { treadTravel: { left: 0.4 }, wheelPath: {}, animated: [{ name: 'BOGIE', rot: 1 }], clipNames: ['body:idle'], clipFrameSpan: [0, 5], clip: [{ targets: 3 }], nodeCount: 14 } },
    attack: { issued: true, targetTemplate: 'u2050.Depot', distance: 105, windowS: 7, shots: [0, 1, 2, 3].map((i) => ({ tick: 100 + i * (subj.weapons[0].delayMs / 33.333), boneFound: true, distToTip: 0.4, aimErrDeg: 1, turrets: [{ nodeAngleDeg: 0, poseYawDeg: 0 }] })), impact: { ok: true }, fireShot: { ok: true } },
  },
  sound: {
    select: { cues: [{ name: 'ack.select', pool: ['pack:a/Sel_1.ogg'] }], files: ['ack.select pack:a/Sel_1.ogg'] }, move: { cues: [{ name: 'ack.move', pool: ['pack:a/Mov_1.ogg'] }], files: ['ack.move pack:a/Mov_1.ogg'] },
    attack: { cues: [{ name: 'ack.attack', pool: ['pack:a/Atk_1.ogg'] }], files: ['ack.attack pack:a/Atk_1.ogg'] }, fire: { cues: [{ name: 'fire', pool: ['pack:a/Fire_1.ogg'] }], files: ['fire pack:a/Fire_1.ogg'] }, death: { cues: [{ name: 'event', pool: ['pack:a/Die_1.ogg'] }], files: ['event pack:a/Die_1.ogg'] },
  },
  proportions: { default: { modelPx: { w: 51, h: 34 }, barPx: { w: 29 }, ringPx: { w: 49 }, footprintPx: 36 } },
  rangeCircles: { ok: true, ranges: [{ slot: 'primary', range: subj.weapons[0].range }], meshDrawn: true, overlay: { y: 80, spanX: subj.weapons[0].range * 2, spanZ: subj.weapons[0].range * 2 }, groundZ: 76 },
  pixels: { default: { lumMean: 130, lumSd: 60, darkFrac: 0, contrast: 50, pxW: 51, pxH: 34 } },
  models: { idleModel: 'a.glb', damagedModel: 'c.glb', reallyDamagedModel: 'b.glb', damagedReached: true, distinctModels: 2, hasWreck: true, wreckBinding: 'w', wreckArtLoaded: true, wreckArtReadyS: 1 },
  death: { ok: true, wreckSeen: true, wreckExpected: true },
});
const flagsOf = (rec) => analyze(rec, subj, st).filter((f) => f.severity !== 'info');
let failed = 0;
const expect = (name, cond, detail) => { if (!cond) { failed++; console.error(`FAIL ${name}${detail ? `: ${detail}` : ''}`); } else console.log(`ok   ${name}`); };

const clean = flagsOf(good());
expect('a clean record raises no flag', clean.length === 0, clean.map((f) => f.message).join(' | '));
const has = (rec, re) => flagsOf(rec).some((f) => re.test(f.message));
const mut = (name, re, fn) => { const r = good(); fn(r); expect(name, has(r, re), flagsOf(r).map((f) => f.message).join(' | ') || 'no flags'); };

mut('did not move', /did not move/, (r) => { r.runs.move.stats = motionStats(series(0)); });
mut('moved the wrong way', /wrong way/, (r) => { r.runs.move.headingErrDeg = 150; });
mut('too slow', /slow: measured top speed/, (r) => { r.runs.move.stats = motionStats(series((speed * 0.1) * 0.3, 0.1)); });
mut('did not reach the target', /did not reach its order target/, (r) => { r.runs.move.arrived = false; r.runs.move.finalDistance = 90; });
mut('a ground unit did not reach the target', /did not reach its order target/, (r) => { r.runs.move.arrived = false; r.runs.move.finalDistance = 120; });
{ const jet = st.subjects.find((x) => x.loco?.appearance === 'wings'); const r = good(); r.id = jet.id; r.name = jet.name; r.runs.move.arrived = false; r.runs.move.finalDistance = 92; r.runs.move.stats = motionStats(series((jet.loco.speed * 0.1) / 1, (Math.PI / 12) * 0.6));
  expect('a jet circling 92 units off its target is not flagged', !analyze(r, jet, st).some((f) => f.severity !== 'info' && /order target/.test(f.message)));
  r.runs.move.finalDistance = 400; expect('a jet 400 units short is flagged', analyze(r, jet, st).some((f) => f.severity === 'minor' && /order target/.test(f.message))); }
mut('no locomotion animation', /no locomotion animation/, (r) => { r.runs.move.anim = { treadTravel: {}, wheelPath: {}, animated: [], clipNames: ['body:idle'], clipFrameSpan: [0, 0], clip: [], nodeCount: 14 }; });
mut('did not fire', /did not fire/, (r) => { r.runs.attack.shots = []; });
mut('muzzle far from the barrel tip', /from the barrel tip/, (r) => { r.runs.attack.shots.forEach((s) => { s.distToTip = 17; s.boneFound = false; }); });
mut('rate of fire off', /rate of fire/, (r) => { r.runs.attack.shots.forEach((s, i) => { s.tick = 100 + i * 400; }); });
mut('no select sound', /ack\.select/, (r) => { r.sound.select = { cues: [], files: [] }; });
mut('death sound is only a stand-in', /no death sound/, (r) => { r.sound.death = { cues: [{ name: 'death.unit' }], files: ['death.unit stand-in'] }; });
mut('health bar far wider than the model', /health bar/, (r) => { r.proportions.default.barPx.w = 120; });
mut('selection ring smaller than the model is wide', /smaller than the model/, (r) => { r.proportions.default.ringPx.w = 20; });
expect('a standing soldier (6 x 20 px) with a 13 px ring is not flagged', !analyze((() => { const r = good(); r.proportions.default = { modelPx: { w: 6, h: 20 }, barPx: { w: 8 }, ringPx: { w: 13 }, footprintPx: 14 }; return r; })(), subj, st).some((f) => /selection ring/.test(f.message)));
mut('dark blob', /dark blob/, (r) => { r.pixels.default = { lumMean: 25, lumSd: 8, darkFrac: 0.9, contrast: 30, pxW: 51, pxH: 34 }; });
mut('model never changes when damaged', /never changes when damaged/, (r) => { r.models.damagedModel = 'a.glb'; r.models.reallyDamagedModel = 'a.glb'; });
mut('could not be damaged (attackers never fired at it)', /could not be damaged/, (r) => { r.damageAttempt = { attacker: 'u2050.Lumen', attackers: 3, shotsAtSubject: 0, damageEvents: 0, damageTotal: 0, reached: [] }; });
mut('range overlay drawn under the terrain', /under the terrain/, (r) => { r.rangeCircles.overlay = { y: 1.5, spanX: 295, spanZ: 295 }; r.rangeCircles.groundZ = 76.25; r.rangeCircles.ranges[0].range = 147.5; });
mut('no wreck after death', /no wreck appeared/, (r) => { r.death.wreckSeen = false; });

// builder facing (a structure record): a builder 120 deg off the bearing to its site is flagged, one facing it is not
const depot = st.subjects.find((x) => x.id === 'u2050.Depot');
const bf = (errDeg) => ({ id: depot.id, name: depot.name, faction: 'argent', category: 'structure', buildable: true, harnessNotes: [], construction: { uiButton: { ok: true }, placed: true, finished: true, stages: [], builderId: 7, facing: [{ target: 25, errDeg: 0, dist: 60 }, { target: 50, errDeg, dist: 60 }] } });
expect('a builder facing its work is not flagged', !analyze(bf(5), depot, st).some((f) => /did not face its work/.test(f.message)));
expect('a builder facing away is flagged', analyze(bf(120), depot, st).some((f) => /did not face its work/.test(f.message)));

// construction stages: the reveal line must rise across the sampled stages; a site stuck at one height, or an art with one model state and no site, is flagged
const stg = (fracs, withSite = true) => ({ id: depot.id, name: depot.name, faction: 'argent', category: 'structure', buildable: true, harnessNotes: [], construction: { uiButton: { ok: true }, placed: true, finished: true, builderId: null, stages: fracs.map((f, i) => ({ target: [25, 50, 75, 100][i], ok: true, construction: [25, 50, 75, 100][i], shown: 's0', site: withSite && i < 3 ? { frac: f, finished: false, deck: true } : null })) } });
expect('a reveal line rising across the stages is not flagged', !analyze(stg([0.33, 0.5, 0.66, 1]), depot, st).some((f) => /stage change|show progress/.test(f.message)));
expect('a reveal line stuck at one height is flagged', analyze(stg([0.5, 0.5, 0.5, 1]), depot, st).some((f) => /show progress/.test(f.message)));
expect('one model state and no site is flagged', analyze(stg([0, 0, 0, 0], false), depot, st).some((f) => /no visual stage change/.test(f.message)));

const a = good(), b = good(), c = good();
b.id = 'u2050.Other'; b.name = 'Other';
c.id = 'u2050.Third'; c.name = 'Third'; c.sound.select = { cues: [{ name: 'ack.select', pool: ['pack:a/Unique_1.ogg'] }], files: ['ack.select pack:a/Unique_1.ogg'] };
const cross = crossSoundFlags([a, b, c]);
expect('identical select pools across subjects are flagged', cross.some((x) => x.id === 'u2050.Sabre' && /select sound is the same file pool as Other/.test(x.flag.message)));
expect('a different pool is not flagged', !cross.some((x) => x.id === 'u2050.Third' && /select/.test(x.flag.message)));
expect('fireStats of two shots 467 ms apart', fireStats([{ tick: 0 }, { tick: 14 }]).medianGapMs === 467);

// arena between subjects: what an earlier subject left (tracked or not) is a leftover; the kept base, the other player's start objects and the dead are not. A leftover still
// live after the kill is reported, so the harness's "confirmed gone" check can fail.
{
  const keep = new Set([1, 2, 3]);
  const live = [{ id: 1, owner: 1, template: 'base' }, { id: 2, owner: 2, template: 'ai.base' }, { id: 3, owner: 1, template: 'tech' }, { id: 10, owner: 1, template: 'u2050.Lumen' },
    { id: 11, owner: 2, template: 'u2050.Comet' }, { id: 12, owner: 0, template: 'neutral' }, { id: 13, owner: 1, template: 'u2050.Depot', dead: true }];
  expect('the earlier subject\'s units are the arena leftovers, the kept base and the dead are not', JSON.stringify(arenaLeftovers(live, keep).map((o) => o.id)) === '[10,11]', JSON.stringify(arenaLeftovers(live, keep).map((o) => o.id)));
  expect('a leftover still live after the kill is reported', arenaLeftovers([{ id: 10, owner: 1, template: 'u2050.Lumen', dead: false }], keep).length === 1);
  expect('a leftover killed and gone is not reported', arenaLeftovers([{ id: 10, owner: 1, template: 'u2050.Lumen', dead: true }], keep).length === 0);
}
// the tech base's prerequisite upgrades, read from the roster: the Blackout (null-directive) names Escalation Protocol and the harness grants it up front
{
  const blackout = st.subjects.find((s) => s.id === 'u2050.Blackout');
  expect('the Blackout is in the roster with an upgrade prerequisite', blackout?.prerequisites?.some((p) => typeof p.upgrade === 'string'), JSON.stringify(blackout?.prerequisites));
  const nd = prereqUpgrades(techStructures(st.subjects.filter((s) => s.faction === 'null-directive')));
  expect('the null-directive tech base grants the Blackout\'s prerequisite upgrade', nd.includes('u2050.Upgrade_EscalationProtocol'), nd.join(', '));
  const every = st.subjects.filter((s) => s.buildable && s.category === 'structure' && s.prerequisites?.some((p) => typeof p.upgrade === 'string'));
  for (const f of ['argent', 'kiln', 'fray', 'null-directive']) {
    const want = [...new Set(every.filter((s) => s.faction === f).flatMap((s) => s.prerequisites.filter((p) => typeof p.upgrade === 'string').map((p) => p.upgrade)))];
    const got = prereqUpgrades(techStructures(st.subjects.filter((s) => s.faction === f)));
    expect(`${f}: every upgrade a buildable structure names is granted up front`, want.every((u) => got.includes(u)), want.filter((u) => !got.includes(u)).join(', '));
  }
}

if (failed) { console.error(`${failed} self-check(s) failed`); process.exit(1); }
console.log('audit-2050 selfcheck: all passed');
