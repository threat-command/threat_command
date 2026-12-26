#!/usr/bin/env node
// Mutation runner of the Look milestone (docs/plans/milestone-look.md section 10). Each mutation breaks ONE mechanism in the source, runs the named test files, expects a named test
// to FAIL, and puts the file back. A mutation that no test notices is reported and the script exits 1.
//
//   node scripts/look-mutations.mjs <P0|A|B|C|D|W> [--only <substring of the mutation name>]   (W: the generic 2050 look and world pack, WP-4D and MK-5)
//
// P0 is this phase's own list. Each work package fills the list under its letter (A-1.., B-1.., C-1.., D-1.. of section 10) in its own commit; the runner is frozen.
// Probe mutations (the `?look=-id` switches of the probe table) run in the browser, not here: see packages/client/src/look/probes.ts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SIM = 'packages/sim/src/';
const SIMT = 'packages/sim/tests/';
const LOOK = 'packages/client/src/look/';
const LOOKT = 'packages/client/tests/look/';
const FX = 'packages/client/src/fx/';
const FXT = 'packages/client/tests/fx/';

/** [name, file, from, to, test files, a substring one failing test must contain] */
const LISTS = {
  P0: [
    ['L-D5 the window .bak allow-list is empty (stock reads the hotkey-modded WindowZH.big)', 'packages/importer/src/source/loadOrder.ts', "= ['windowzh.big', 'patchwindow.big']", '= []',
      ['packages/importer/tests/source/loadOrder.test.ts'], 'hotkey-modded WindowZH.big is replaced'],
    ['A-7 the dumb projectile does not emit weaponDetonated', `${SIM}combat/projectiles/dumb.ts`, 'emitWeaponDetonated(this.world, w.id, this.launcher, this.obj.pos);', '', [`${SIMT}combat/detonationEvent.test.ts`], 'a dumb shell'],
    ['the missile does not emit weaponDetonated', `${SIM}combat/projectiles/missile.ts`, 'emitWeaponDetonated(this.world, w.id, this.launcher, this.obj.pos);', '', [`${SIMT}combat/detonationEvent.test.ts`], 'a missile'],
    ['the instant weapon (this tick) does not emit weaponDetonated', `${SIM}combat/weaponSet.ts`, 'emitWeaponDetonated(world, def.id, source.id, victimPos);', '', [`${SIMT}combat/detonationEvent.test.ts`], 'close range'],
    ['the delayed instant weapon does not emit weaponDetonated', `${SIM}combat/runtime.ts`, 'emitWeaponDetonated(world, weapon.id, p.sourceId, p.pos);', '', [`${SIMT}combat/detonationEvent.test.ts`], 'delayed-damage queue'],
    ['weaponDetonated is shown to a viewer who cannot see where it lands', `${SIM}ui/events.ts`, "=== 'clear';\n  }\n  if (event.type === 'clearedForConstruction')", "=== 'clear' || true;\n  }\n  if (event.type === 'clearedForConstruction')", [`${SIMT}combat/detonationEvent.test.ts`], 'in the dark'],
    ['the veteran flag is always false', `${SIM}combat/detonation.ts`, "veterancyOf(src) !== 'regular'", 'false', [`${SIMT}combat/detonationEvent.test.ts`], 'veteran is the firer'],
    ['the bus derives no condition changes', `${LOOK}bus.ts`, 'if (entered.length > 0 || left.length > 0) out.push(', 'if (false as boolean) out.push(', [`${LOOKT}bus.test.ts`], 'condition bit entering or leaving'],
    ['the bus reports a death as a vanish too', `${LOOK}bus.ts`, 'if (cur.has(id) || goneForGood.has(id)) continue;', 'if (cur.has(id)) continue;', [`${LOOKT}bus.test.ts`], 'objectVanished unless a death'],
    ['PROBE HARNESS the darker fraction has its sign flipped', `${LOOK}probe.ts`, 'return lb === 0 ? 0 : (lb - luma(a)) / lb;', 'return lb === 0 ? 0 : (luma(a) - lb) / lb;', [`${LOOKT}probe.test.ts`], 'P1 volume shadow'],
    ['PROBE HARNESS luminance uses equal weights', `${LOOK}probe.ts`, '(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255', '(p[0] + p[1] + p[2]) / 765', [`${LOOKT}probe.test.ts`], 'luma:'],
    ['PROBE HARNESS the probe threshold is ignored (always passes)', `${LOOK}probe.ts`, 'return { ok: measured >= minFraction, measured, expected: `>= ${minFraction} darker` };', 'return { ok: true, measured, expected: `>= ${minFraction} darker` };', [`${LOOKT}probe.test.ts`], 'P1 volume shadow'],
    ['PROBE HARNESS deltaE is not symmetric in Lab (a-channel dropped)', `${LOOK}probe.ts`, 'Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2])', 'Math.hypot(la[0] - lb[0], la[2] - lb[2])', [`${LOOKT}probe.test.ts`], 'deltaE76'],
    ['SSIM ignores the structure term', `${LOOK}compare.ts`, '((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2))', '((2 * ma * mb + C1)) / ((ma * ma + mb * mb + C1))', [`${LOOKT}compare.test.ts`], 'structural change'],
    ['freeze never goes quiet (every step sends a snapshot)', 'apps/game/src/sim/simHost.ts', 'if (quiet) {\n        const lostQuiet', 'if (false as boolean) {\n        const lostQuiet', ['apps/game/tests/freeze.test.ts'], 'warm stretch only'],
    ['B-6 the v0 converter drops hiddenNodes', 'packages/packs/src/validateVisualStatesV1.ts', 'hiddenNodes: [...s.hiddenNodes], turrets', 'hiddenNodes: [], turrets', ['packages/packs/tests/visualStates.test.ts'], 'keeps every v0 field'],
    ['the map-look converter forgets the snow of a v1 document', 'packages/packs/src/validateMaps.ts', "weather: w === null ? null : { ...w } };", 'weather: null };', ['packages/packs/tests/visualStates.test.ts'], 'copies the snow'],
    ['the skin registry does not validate what a builder returns', 'packages/importer/src/skin/docs.ts', 'if (!checked.ok) throw', 'if (false as boolean) throw', ['packages/importer/tests/skin/skinDocs.test.ts'], 'breaks its own schema'],
    ['the camera shake does not damp', 'apps/game/src/input/camera.ts', 'this.intensity *= SHAKE_DAMPING;', '', ['apps/game/tests/camera.test.ts'], 'stiff spring'],
    ['a look subsystem that throws is not switched off', 'apps/game/src/look/host.ts', "e.disabledBy = 'error';", '', ['apps/game/tests/lookHost.test.ts'], 'throws'],
  ],
  A: [
    ['A-1 the particle step runs once per render frame, at the tick it sees, instead of once per logic tick', `${FX}manager.ts`, 'if (tick <= lastTick) return;', 'lastTick = tick - 1;', [`${FXT}determinism.test.ts`], 'particle states at tick N are the same'],
    ['A-2 the alpha keyframe rate interpolates from key 0 always', `${FX}keyframes.ts`, '((values[target] ?? 0) - (values[target - 1] ?? 0)) / time', '((values[target] ?? 0) - (values[0] ?? 0)) / time', [`${FXT}keyframes.test.ts`], 'ramps 0.2 a tick'],
    ['A-3 the cap removes the newest particle of the lowest priority, not the oldest', `${FX}cap.ts`, 'const h = this.head[i];', 'const h = this.tail[i];', [`${FXT}cap.test.ts`], 'removes the lowest priority first'],
    ['A-4 the OUTWARD velocity uses the ORTHO formula', `${FX}velocity.ts`, "    case 'outward': {\n      const speed = draw(velocity.speed, rng);", "    case 'outward': {\n      v = [draw(velocity.speed, rng), draw(velocity.otherSpeed, rng), 0];\n      break;\n      const speed = draw(velocity.speed, rng);", [`${FXT}velocity.test.ts`], 'OUTWARD from a sphere'],
    ['A-5 the FXListDie die mux ignores DeathTypes', `${FX}dispatch.ts`, '(m.deathTypes.length === 0 || m.deathTypes.some((d) => norm(d) === norm(deathType))) && m.veterancyLevels.includes(vet)', 'm.veterancyLevels.includes(vet)', [`${FXT}dispatch.test.ts`], 'a crushed tank plays the crush FX'],
    ['A-6 VeterancyFireFX is never chosen', `${FX}dispatch.ts`, ': string | null => m[v];', ': string | null => m.regular;', [`${FXT}dispatch.test.ts`], 'VeterancyFireFX is chosen'],
    ['A-7 the dumb projectile does not emit weaponDetonated (the detonation FX has nothing to play from)', `${SIM}combat/projectiles/dumb.ts`, 'emitWeaponDetonated(this.world, w.id, this.launcher, this.obj.pos);', '', [`${SIMT}combat/detonationEvent.test.ts`], 'a dumb shell'],
    ['A-8 the client RNG takes its seed from a shared counter, not from the system (one stream, order dependent)', `${FX}rng.ts`, 'export function createFxRng(seed: number): FxRng {\n  let s = seed | 0;', 'let seedCounter = 1;\nexport function createFxRng(seed: number): FxRng {\n  let s = seedCounter++ | 0;', [`${FXT}rng.test.ts`], 'a seed gives the stream'],
    ['a slave particle takes its own size instead of the product of the master\'s and its own', `${FX}manager.ts`, 'p.size *= drawRange(d.size, rng);', 'p.size = drawRange(d.size, rng);', [`${FXT}manager.test.ts`], 'a slave makes one particle'],
    ['gravity is never added to the velocity', `${FX}manager.ts`, 'p.vz += grav;', '', [`${FXT}manager.test.ts`], 'adds gravity to the velocity'],
    ['the damage FX throttle is ignored', `${FX}dispatch.ts`, 'if (s.lastDamageFxType === dt && s.nextDamageFxTick > tick) return;', '', [`${FXT}dispatch.test.ts`], 'throttles the same damage type'],
    ['a transition plays its one-shot FX whenever the state is entered, not only when it gets worse', `${FX}dispatch.ts`, 'const worse = s.damage >= 0 && state > s.damage;', 'const worse = true;', [`${FXT}dispatch.test.ts`], 'first seen already damaged'],
    ['the detonation FX plays for instant weapons too', `${FX}dispatch.ts`, 'if (w === undefined || !w.projectile) return;', 'if (w === undefined) return;', [`${FXT}dispatch.test.ts`], 'an instant hit makes the event'],
    ['durations in ticks are rounded to nearest, not up', 'packages/importer/src/skin/fx/iniFx.ts', 'Math.ceil(Math.fround(Math.fround(ms) * PER_MSEC))', 'Math.round(Math.fround(Math.fround(ms) * PER_MSEC))', ['packages/importer/tests/fx/fxLists.test.ts'], 'round up in 32-bit arithmetic'],
    ['FireFX sets only the regular level', 'packages/importer/src/skin/fx/objectFx.ts', 'else for (const l of VET) target[l] = val;', 'else target.regular = val;', ['packages/importer/tests/fx/objectFx.test.ts'], 'FireFX sets every veterancy level'],
    ['the particle importer reads VelOutward into its own slot (it is VelOrthoX in EA\'s union)', 'packages/importer/src/skin/fx/particles.ts', 'veloutward: 0, veloutwardother: 1', 'veloutward: 1, veloutwardother: 2', ['packages/importer/tests/fx/particles.test.ts'], 'the velocity fields share storage'],
    // ---- light pulses on the ground (look fixes after the gate): EA's dynamic light added to the terrain and road vertex light
    ['the light pulses are not bound to the ground shaders', 'apps/game/src/render/fx/lightPulses.ts', "m.setFloat('lookPulseCount', this.packed.count);", "m.setFloat('lookPulseCount', 0);", ['apps/game/tests/lightPulses.test.ts'], 'bind to every ground material'],
    ['the pulse reach does not shrink with its strength', 'packages/client/src/map/pulseLight.ts', 'range: Math.max(PULSE_INNER_RADIUS, k * reach)', 'range: reach', ['packages/client/tests/map/pulseLight.test.ts'], 'colour and reach both scale'],
    ['a pulse of under two cells is made (EA returns early)', 'packages/client/src/map/pulseLight.ts', 'if (PULSE_INNER_RADIUS + p.radius < MIN_PULSE_REACH) return null;', '', ['packages/client/tests/map/pulseLight.test.ts'], 'is not made at all'],
    ['the pulse adds no ambient term, only the shaded one (the ground below the light\'s height stays dark)', 'packages/client/src/map/pulseLight.ts', 'r += shade * p.color[0] + factor * p.color[0];', 'r += shade * p.color[0];', ['packages/client/tests/map/pulseLight.test.ts'], 'reaches every vertex in range'],
    ['the lit vertex is not clamped to the texture\'s own colour', 'packages/client/src/map/pulseLight.ts', 'return touched ? [clamp01(r), clamp01(g), clamp01(b)]', 'return touched ? [r, g, b]', ['packages/client/tests/map/pulseLight.test.ts'], 'never lights a vertex past'],
    ['the terrain multiplies by the plain vertex light (the pulses never reach it)', 'packages/client/src/map/terrainMaterial.ts', '  col *= lookPulseLight(vColor, vWorld);\n', '  col *= vColor;\n', ['packages/client/tests/map/pulseLight.test.ts'], 'multiplies its texture by the vertex light WITH the pulses'],
    ['the roads are a fixed grey again', 'packages/client/src/map/roadLayer.ts', 'vec3 col = t.rgb * lookPulseLight(vColor, vWorld);', 'vec3 col = t.rgb * 0.86;', ['packages/client/tests/map/pulseLight.test.ts'], 'the roads multiply theirs'],
    ['the GLSL falloff is flat', 'packages/client/src/map/terrainShaderChunks.ts', 'float factor = clamp(1.0 - (dist - inner) / (range - inner), 0.0, 1.0);', 'float factor = 1.0;', ['packages/client/tests/map/pulseLight.test.ts'], 'the GLSL does what the twin does'],
  ],
  B: [
    ['B-1 the tread rate is ignored (a fixed step is used instead)', 'packages/client/src/render/procedural.ts', 'const step = m.treadRate * i.frames;', 'const step = 0.0123 * i.frames;', ['packages/client/tests/render/procedural.test.ts'], 'scrolls every tread by -rate per frame'],
    ['B-1b a tank driving does not scroll its treads', 'packages/client/src/render/procedural.ts', 'if (i.motive && i.speedFraction >= m.treadDriveFraction) return', 'if (false as boolean) return', ['packages/client/tests/render/procedural.test.ts'], 'driving at or above the drive fraction'],
    ['B-2 the transition animation is skipped (the part snaps to the target state)', 'packages/client/src/render/transitions.ts', "if (t !== null) { nextState = wanted; show = { kind: 'transition', index: t }; }", 'if (t !== null) { /* snap */ }', ['packages/client/tests/render/transitions.test.ts'], 'factory door plays its transition'],
    ['B-2b a state that waits for another to finish is not held back', 'packages/client/src/render/transitions.ts', "if (!isCur && want.finishKey !== null && want.finishKey === curKey && !animationComplete) {", "if (false as boolean) {", ['packages/client/tests/render/transitions.test.ts'], 'held back while its animation plays'],
    ['B-3 the muzzle flash is never shown', 'packages/client/src/render/procedural.ts', "export const flashVisible = (s: RecoilState): boolean => s.phase === 'start';", 'export const flashVisible = (_s: RecoilState): boolean => false;', ['packages/client/tests/render/muzzle.test.ts'], 'shown on the fire tick'],
    ['B-3b the show-on-fire line is removed (a shot starts no recoil and shows no flash)', 'packages/client/src/render/muzzle.ts', 'if (b.recoilBone !== null || b.flashBone !== null) fireRecoil(this.recoils[i] as RecoilState, this.recoil);', '', ['packages/client/tests/render/muzzle.test.ts'], 'shown on the fire tick'],
    ['B-4 the shadow caster list is empty', 'apps/game/src/render/shadows.ts', 'rtt.renderList = meshes.slice();', 'rtt.renderList = [];', ['apps/game/tests/shadows.test.ts'], 'meshes of the volume-shadow objects'],
    ['B-4b the shadow is on at Low detail', 'apps/game/src/render/shadows.ts', "frame.lod.id !== 'low' && frame.lod.id !== 'medium'", 'true', ['apps/game/tests/shadows.test.ts'], 'Low and Medium'],
    ['B-4c every mesh of an object casts (no per-object cap)', 'apps/game/src/render/shadows.ts', 'e.skin.meshes(meshes, MESHES_PER_OBJECT);', 'e.skin.meshes(meshes);', ['apps/game/tests/shadows.test.ts'], 'are capped'],
    ['B-5 the junction pass is bypassed (every segment is a straight strip)', 'packages/client/src/map/roadJunctions.ts', '  b.insertTeeIntersections();\n', '', ['packages/client/tests/map/roadJunctions.test.ts'], 'one tee'],
    ['B-5b the cross-type join is bypassed', 'packages/client/src/map/roadJunctions.ts', '  b.insertCrossTypeJoins();\n', '', ['packages/client/tests/map/roadJunctions.test.ts'], 'another type joins'],
    ['B-7 the tread marks are not drawn once a decal layer has been handed edges (the layer keeps edges and draws none)', 'apps/game/src/render/trackLayer.ts', 'if (l === undefined || t.marks.edges.length < 2) continue;\n      t.marks.edges.forEach', 'if (l === undefined || t.marks.edges.length < 2 || this.ctx.decals.counters().trackEdges > 0) continue;\n      t.marks.edges.forEach',
      ['apps/game/tests/trackLayer.test.ts'], 'are drawn as geometry even when the decal layer'],
    ['B-7b the tread edges are not forwarded to the decal layer', 'apps/game/src/render/trackLayer.ts', 'if (t.marks.addEdge(x, y, ground, frame.nowMs)) this.ctx.decals.addTrackEdge(', 'if (t.marks.addEdge(x, y, ground, frame.nowMs) && false) this.ctx.decals.addTrackEdge(',
      ['apps/game/tests/trackLayer.test.ts'], 'are drawn as geometry even when the decal layer'],
    ['B-7c the tread marks are drawn at Low detail', 'apps/game/src/render/trackLayer.ts', "lod.id === 'low' ? 0 :", 'false ? 0 :',
      ['apps/game/tests/trackLayer.test.ts'], 'not at Low detail'],
    ['B-7d the tracks probe passes whatever moved (pixel probe relation)', 'packages/client/src/look/trackProbe.ts', 'ok: n > 0 && share >= minShare', 'ok: true',
      ['packages/client/tests/look/trackProbe.test.ts'], 'fails on the frame without marks'],
    ['B-7e the tracks probe counts points that did not move', 'packages/client/src/look/trackProbe.ts', 'Math.abs(luma(withMarks[i] as Rgba) - luma(withoutMarks[i] as Rgba)) >= minDelta', 'Math.abs(luma(withMarks[i] as Rgba) - luma(withoutMarks[i] as Rgba)) >= 0',
      ['packages/client/tests/look/trackProbe.test.ts'], 'fails on the frame without marks'],
    ['P2 the decal shadow colour is forced to white', 'packages/client/src/render/decalShadow.ts', 'return { rgb: [parseInt(m[2] as string, 16) / 255, parseInt(m[3] as string, 16) / 255, parseInt(m[4] as string, 16) / 255], alpha: a === 0 ? 0.5 : a };', 'return { rgb: [1, 1, 1], alpha: a === 0 ? 0.5 : a };', ['packages/client/tests/render/beamsAndDecals.test.ts'], 'coloured by the map shadow colour'],
    ['the track marks do not fade', 'packages/client/src/render/trackMarks.ts', 'const f = Math.max(0, 1 - (nowMs - e.timeMs) / Math.max(1, this.limits.fadeMs));', 'const f = 1;', ['packages/client/tests/render/trackMarks.test.ts'], 'fades linearly with age'],
    ['debris is not pulled down', 'packages/client/src/render/debris.ts', 'p.vz += gravity;', '', ['packages/client/tests/render/debris.test.ts'], 'gravity pulls it down'],
    ['debris never bounces', 'packages/client/src/render/debris.ts', 'p.vz = Math.abs(fall) * stiff;', 'p.vz = 0;', ['packages/client/tests/render/debris.test.ts'], 'bounces back up'],
    ['the tree sway does not shear by height', 'packages/client/src/render/sway.ts', 'out[at + 4 * i] = m0 + f[0] * m2;', 'out[at + 4 * i] = m0;', ['packages/client/tests/render/sway.test.ts'], 'shears by height'],
    ['the laser never thins as it fades', 'packages/client/src/render/beamMath.ts', 'return Math.max(0, 1 - (ageFrames - look.maxIntensityFrames) / look.fadeFrames);', 'return 1;', ['packages/client/tests/render/beamsAndDecals.test.ts'], 'thinning to nothing'],
    // ---- look fixes after the gate: the shadow map renders, the roads take the terrain light
    ['the shadow map is cast from the scene\'s own sun again (disabled by the object-light rig, so it never renders)', 'apps/game/src/render/shadows.ts', 'const made = createShadowLight(ctx.scene, scenesSun);', "const made = { light: scenesSun, nobody: new Mesh('lookShadowNobody', ctx.scene) };", ['apps/game/tests/shadows.test.ts'], 'casts from a light of its own'],
    ['the shadow casters go back to 48 draws', 'apps/game/src/render/shadows.ts', 'export const MAX_CASTERS = 36;', 'export const MAX_CASTERS = 48;', ['apps/game/tests/shadows.test.ts'], 'caps the shadow casters so that they and the other look draws'],
    ['the road vertices take no terrain light', 'packages/client/src/map/roadLayer.ts', "    out[v * 4] = samples[s] as number;\n    out[v * 4 + 1] = samples[s + 1] as number;\n    out[v * 4 + 2] = samples[s + 2] as number;", '    out[v * 4] = 0.86;\n    out[v * 4 + 1] = 0.86;\n    out[v * 4 + 2] = 0.86;', ['packages/client/tests/map/roadLight.test.ts'], 'darker on a night map'],
    ['the road vertex light is read one sample off (no half cell rounding)', 'packages/client/src/map/roadLayer.ts', "(positions[v * 3] as number) / MAP_XY_FACTOR + 0.5", "(positions[v * 3] as number) / MAP_XY_FACTOR", ['packages/client/tests/map/roadLight.test.ts'], 'at the sample nearest the vertex'],
  ],
  C: [
    // ---- map object stand-ins (EA draws nothing for an object it cannot draw)
    ['C-9 a map object that cannot be built is drawn as the magenta stand-in in the game', 'packages/client/src/map/prototypes.ts', "if (deps.drawStandIns !== true) return { ...base, kind: 'failed'", "if (false as boolean) return { ...base, kind: 'failed'",
      ['packages/client/tests/map/objectStandIns.test.ts'], 'draw nothing in the game'],
    ['C-9b the object layer draws stand-ins by default', 'packages/client/src/map/objectLayer.ts', 'private readonly drawStandIns = false', 'private readonly drawStandIns = true',
      ['packages/client/tests/map/objectStandIns.test.ts'], 'draw nothing in the game'],
    ['C-9c a failed prototype is not counted in the diagnostics', 'packages/client/src/map/objectLayer.ts', "snap.skipped['failed'] = (snap.skipped['failed'] ?? 0) + list.length;", '',
      ['packages/client/tests/map/objectStandIns.test.ts'], 'draw nothing in the game'],
    // ---- the .wnd importer slice
    ['C-4 the .wnd reader drops the CHILD windows (a child is never attached to its parent)', 'packages/formats/src/wnd/parse.ts', 'else this.byOrder.get(parentOrder)?.children.push(w);', 'else void 0;',
      ['packages/formats/tests/wnd/parse.test.ts'], 'builds the tree'],
    ['the .wnd reader leaves a window\'s own END to the enclosing child list (a child with children closes its parent\'s list, as the first version of this reader did)', 'packages/formats/src/wnd/parse.ts', '        this.afterChildren();\n', '',
      ['packages/formats/tests/wnd/parse.test.ts'], 'builds the tree'],
    ['the .wnd reader reads eight draw-data entries instead of nine', 'packages/formats/src/wnd/parse.ts', 'const DRAW_ENTRIES = 9;', 'const DRAW_ENTRIES = 8;', ['packages/formats/tests/wnd/parse.test.ts'], 'reads a window'],
    ['the .wnd reader treats SCROLLIFATEND as required (the optional label is read as AUTOPURGE)', 'packages/formats/src/wnd/parse.ts', "if (label !== undefined && /^scrollifatend$/i.test(label))", "if (label !== undefined && /^never$/i.test(label))",
      ['packages/formats/tests/wnd/parse.test.ts'], 'gadget data blocks'],
    ['the window role map is ignored', 'packages/importer/src/skin/ui/wndRoles.ts', 'return WND_ROLE_MAP[name.toLowerCase()] ?? null;', 'return null;', ['packages/importer/tests/ui/wnd.test.ts'], 'names the engine role'],
    ['the layout keeps the corner, not the size (width and height are the lower-right corner)', 'packages/importer/src/skin/ui/wnd.ts', 'rect: [w.rect[0], w.rect[1], w.rect[2] - w.rect[0], w.rect[3] - w.rect[1]],', 'rect: [w.rect[0], w.rect[1], w.rect[2], w.rect[3]],',
      ['packages/importer/tests/ui/wnd.test.ts'], 'corners into x, y, width, height'],
    ['the header template does not replace the window font', 'packages/importer/src/skin/ui/wnd.ts', "if (t !== undefined && t.face !== '') return", "if (false as boolean) return",
      ['packages/importer/tests/ui/wnd.test.ts'], 'header template'],
    // ---- world look, music and audio links (the probes P7, P8, P10 and P11 run in the browser: docs/client/look-world.md lists their toggles and the measured evidence)
    ['C-1 the map object lights are ignored (the rig takes a fixed ambient instead of light 0\'s)', 'packages/client/src/map/timeOfDay.ts', 'ambient: first === undefined ? [0, 0, 0] : mul(first.ambient),', 'ambient: [1, 1, 1],',
      ['packages/client/tests/map/timeOfDay.test.ts'], 'takes the ambient of light 0 only'],
    ['the object light direction is not converted to scene axes', 'packages/client/src/map/timeOfDay.ts', 'direction: [l.direction[0], l.direction[2], -l.direction[1]] as Rgb', 'direction: [l.direction[0], l.direction[1], l.direction[2]] as Rgb',
      ['packages/client/tests/map/timeOfDay.test.ts'], 'turns EA lightPos'],
    ['infantry are not lit brighter at night', 'packages/client/src/map/timeOfDay.ts', 'return env?.infantryLightScale[tod] ?? 1;', 'return 1;', ['packages/client/tests/map/timeOfDay.test.ts'], 'x2 at evening and night'],
    ['C-2 the cloud map is on at night', 'packages/client/src/map/timeOfDay.ts', 'return !(offAtNight && tod === \'night\');', 'return true;', ['packages/client/tests/map/timeOfDay.test.ts'], 'not at night'],
    ['the cloud slide offset does not wrap', 'packages/client/src/map/clouds.ts', '  while (o > 1) o -= 1;\n  while (o < -1) o += 1;', '  while (o < -1) o += 1;', ['packages/client/tests/map/worldLook.test.ts'], 'wraps the offset'],
    ['the snow falls at no speed (the clock ignores the velocity)', 'packages/client/src/map/snow.ts', 'return time * velocity + fmod(cameraZ, box);', 'return time + fmod(cameraZ, box);', ['packages/client/tests/map/worldLook.test.ts'], 'fall clock'],
    ['the snow box is not centred on the camera', 'packages/client/src/map/snow.ts', 'const half = box / (2 * spacing);', 'const half = 0;', ['packages/client/tests/map/worldLook.test.ts'], 'centred on the camera'],
    ['the sky box is not scaled down for the far plane', 'packages/client/src/map/sky.ts', 'return Math.min(documentScale, limit);', 'return documentScale;', ['packages/client/tests/map/worldLook.test.ts'], 'scaled down'],
    ['the scorch texture coordinates ignore the sheet cell', 'packages/client/src/map/scorchGeometry.ts', '(col * 1.5 + 0.5 + (x - m.x) / (2 * m.radius))', '(0.5 + (x - m.x) / (2 * m.radius))', ['packages/client/tests/map/worldLook.test.ts'], 'texture coordinates centre the mark'],
    ['the map.ini Weather block is not read', 'packages/importer/src/maps/water.ts', 'o.weather = weatherOfIniDoc(doc);', 'o.weather = null;', ['packages/importer/tests/env/env.test.ts'], 'carries the weather'],
    ['the LOD fade delay stays in milliseconds', 'packages/importer/src/skin/env/lod.ts', 'Math.round((num(v(s, \'MaxTankTrackFadeDelay\'), 60000) * 30) / 1000)', 'Math.round(num(v(s, \'MaxTankTrackFadeDelay\'), 60000))', ['packages/importer/tests/env/env.test.ts'], 'ticks at 30 per second'],
    ['C-5 the music timer action is ignored', 'packages/client/src/audio/musicDirector.ts', 'case \'setTimer\': this.timers.set(lower(a.timer), Math.ceil((a.milliseconds * LOGIC_FPS) / 1000)); break;', 'case \'setTimer\': break;',
      ['packages/client/tests/audio/musicDirector.test.ts'], 'MUSIC_TIMER expires'],
    ['the timers never count down', 'packages/client/src/audio/musicDirector.ts', 'for (const [k, v] of this.timers) if (v >= 0) this.timers.set(k, v - 1);', '', ['packages/client/tests/audio/musicDirector.test.ts'], 'MUSIC_TIMER expires'],
    ['PLAYER_LOST_OBJECT_TYPE fires when the count rises', 'packages/client/src/audio/musicDirector.ts', 'return sum < last;', 'return sum > last;', ['packages/client/tests/audio/musicDirector.test.ts'], 'PLAYER_LOST_OBJECT_TYPE fires'],
    ['a completed track counts for any track', 'packages/client/src/audio/musicDirector.ts', 'if (this.track !== null && lower(this.track) === lower(track)) this.completed++;', 'this.completed++;', ['packages/client/tests/audio/musicDirector.test.ts'], 'only for the track that is playing'],
    ['SET_MILLISECOND_TIMER is read as milliseconds (not seconds)', 'packages/importer/src/skin/audio/music.ts', 'Math.round((c.params[1]?.real ?? 0) * 1000)', 'Math.round(c.params[1]?.real ?? 0)', ['packages/importer/tests/audio/music.test.ts'], 'takes seconds'],
    ['the observer program does not also run the USA cycle', 'packages/importer/src/skin/audio/music.ts', '...own, ...(f.id === \'skirmish.observer\' ? usa : []),', '...own,', ['packages/importer/tests/audio/music.test.ts'], 'observer also runs the USA cycle'],
    ['C-6 audio links ignored (convention only)', 'packages/client/src/audio/realCatalog.ts', 'const e = activeAudioLinks().objectCue(template, cue);', 'const e = null as string | null;', ['packages/client/tests/audio/links.test.ts'], 'Crusader death plays its FX sound'],
    ['the weapon FireSound link is ignored', 'packages/client/src/audio/realCatalog.ts', 'const fromLinks = variant === undefined ? null : linkedEvent(activeAudioLinks().weaponFire(variant));', 'const fromLinks = null as ReturnType<typeof linkedEvent>;', ['packages/client/tests/audio/links.test.ts'], 'select, move and fire come from the links first'],
    ['building complete is not the builder\'s voice', 'packages/client/src/audio/realCatalog.ts', 'case \'eva.buildingComplete\': return linked(variant, \'taskComplete\') ?? evaLine(\'BuildingComplete\');', 'case \'eva.buildingComplete\': return evaLine(\'BuildingComplete\');', ['packages/client/tests/audio/links.test.ts'], 'builder\'s VoiceTaskComplete'],
    ['the victory voice is the defeat line', 'packages/client/src/audio/victory.ts', '{ atMs: 4000, kind: \'event\', id: `Eva${word}_Victory` },', '{ atMs: 4000, kind: \'event\', id: `Eva${word}_Defeat` },', ['packages/client/tests/audio/victory.test.ts'], 'victory: End_<Side> at once'],
    ['the object links skip the FX list death sound', 'packages/importer/src/skin/audio/links.ts', 'if (events[0] !== undefined) { n++;', 'if (false as boolean) { n++;', ['packages/importer/tests/audio/links.test.ts'], 'death sound'],
    ['a scheme rectangle ignores its lower-right corner', 'packages/importer/src/skin/ui/schemes.ts', '[a[0], a[1], b[0] - a[0], b[1] - a[1]]', '[a[0], a[1], b[0], b[1]]', ['packages/importer/tests/ui/wnd.test.ts'], 'corner rectangles'],
    // ---- look fixes after the gate
    ['the object-light rig disables the shadow map\'s light too', 'packages/client/src/map/timeOfDay.ts', ' && l.includedOnlyMeshes.length === 0);', ');', ['packages/client/tests/map/objectLightStudio.test.ts'], 'not a light that is restricted to no mesh'],
    ['the scorch material is alpha tested (solid black marks, hard edges)', 'apps/game/src/render/terrainDecals.ts', "samplers: ['scorchTex'], needAlphaBlending: true,", "samplers: ['scorchTex'], needAlphaBlending: false, needAlphaTesting: true,", ['apps/game/tests/scorchMaterial.test.ts'], 'blends the texture'],
  ],
  D: [
    // ---- the original UI (WP-D): plan section 10's D-1..D-4, then the mechanisms the probes P12-P14 rest on. Browser halves: `__wnd.probeLayout/probeImage/probeFont`.
    ['D-1 the layout scale uses the width only', 'packages/client/src/ui/wnd/layout.ts', 'const s = Math.min(screen.width / cw, screen.height / ch);', 'const s = screen.width / cw;',
      ['packages/client/tests/ui/wnd/layout.test.ts', 'packages/client/tests/ui/wnd/probes.test.ts'], 'scales uniformly'],
    ['D-2 the atlas crop is off by one', 'packages/client/src/ui/wnd/images.ts', 'return { atlas: ref.atlas, x, y, width, height, rotated: ref.rotated };', 'return { atlas: ref.atlas, x: x + 1, y, width, height, rotated: ref.rotated };',
      ['packages/client/tests/ui/wnd/images.test.ts'], 'cuts exactly the rectangle'],
    ['D-3 a hotkey dispatches a disabled button', 'packages/client/src/ui/hotkeys.ts', 'if (c === null || !c.enabled) continue;', 'if (c === null) continue;',
      ['packages/client/tests/ui/wnd/controlBarView.test.ts'], 'does not answer its key'],
    ["D-4 the shell's Skirmish button does not raise ShellSkirmishOpened", 'packages/client/src/ui/shellModel.ts',
      "go({ screen: 'skirmishSetup', panel: 'single', overlay: null }, shellEventFor('skirmishSetup')) : same;\n    case 'options'", "go({ screen: 'skirmishSetup', panel: 'single', overlay: null }) : same;\n    case 'options'",
      ['packages/client/tests/ui/shellModel.test.ts'], 'raises ShellSkirmishOpened'],
    ['P14 the font stack of Generals falls back to serif', 'packages/client/src/ui/wnd/fonts.ts', "if (key === 'generals') return ARIAL_STACK;", "if (key === 'generals') return 'serif';",
      ['packages/client/tests/ui/wnd/fonts.test.ts'], 'draws Generals in Arial'],
    ['P14 the point size is not grown with the resolution', 'packages/client/src/ui/wnd/fonts.ts', 'const points = Math.max(1, Math.floor(size * growth));', 'const points = Math.max(1, Math.floor(size));',
      ['packages/client/tests/ui/wnd/fonts.test.ts'], 'floors the grown point size'],
    ['the power meter is linear, not EA log-7', 'packages/client/src/ui/wnd/controlBarView.ts', 'Math.trunc(logN(production, POWER_BAR_BASE) * per)', 'Math.trunc((production / 343) * width)',
      ['packages/client/tests/ui/wnd/controlBarView.test.ts'], 'log-7 scale'],
    ['a pushed three-part button draws its hover art', 'packages/client/src/ui/wnd/gadgets.ts', 'const [l, m, r] = pushed ? [1, 3, 4] : [0, 5, 6];', 'const [l, m, r] = [0, 5, 6];',
      ['packages/client/tests/ui/wnd/gadgets.test.ts'], 'draws three parts'],
    ['the scheme background draws its layers top first', 'packages/client/src/ui/wnd/scheme.ts', 'sort((a, b) => b.layer - a.layer || a.order - b.order)', 'sort((a, b) => a.layer - b.layer || a.order - b.order)',
      ['packages/client/tests/ui/wnd/scheme.test.ts'], 'deepest first'],
    ['a right click on a start position no longer frees it', 'packages/client/src/ui/shellModel.ts', "if (owner < 0) return m;\n    (slots[owner] as SlotChoice).start = 'random';", 'if (owner < 0) return m;',
      ['packages/client/tests/ui/shellModel.test.ts'], 'right frees a taken spot'],
    ['a USER window lights up under the pointer', 'packages/client/src/ui/wnd/gadgets.ts', 'return drawStateOf(HILITE_GADGETS.has(gadget) ? s : { ...s, hover: false, pushed: false });', 'return drawStateOf(s);',
      ['packages/client/tests/ui/wnd/gadgets.test.ts'], 'only gadgets whose input sets WIN_STATE_HILITED'],
    ["a list's columns ignore its scroll bar", 'packages/client/src/ui/wnd/gadgets.ts', 'const total = width - scrollBarWidth;', 'const total = width;',
      ['packages/client/tests/ui/wnd/gadgets.test.ts'], 'sizes columns'],
    ['the map list hides the skirmish title', 'packages/client/src/ui/shellModel.ts', 'TextEntryMapDisplay|ButtonSelectMap|ButtonStart)$/', 'TextEntryMapDisplay|ButtonSelectMap|ButtonStart|StaticTextTitle)$/',
      ['packages/client/tests/ui/shellModel.test.ts'], 'hides the windows SkirmishMapSelectMenu.cpp names'],
    ['the neutral player gets a score row', 'packages/client/src/ui/shellModel.ts', 'rows.filter((r) => r.player >= 1 &&', 'rows.filter((r) => r.player >= 0 &&',
      ['packages/client/tests/ui/shellModel.test.ts'], 'lists the game slots only'],
    // ---- solar.io's control-bar items of 2026-10-21 (barLook.ts, gadgets.ts, the importer's MappedImage order) ----
    ['item 5: TextureSize_512 overrides HandCreated (the bar loses its frames: COB2_Background instead of SACommandBar)', 'packages/importer/src/skin/ui/importUi.ts',
      'return [...ini.filter((k) => k.startsWith(sized)), ...ini.filter((k) => k.startsWith(hand))];', 'return [...ini.filter((k) => k.startsWith(hand)), ...ini.filter((k) => k.startsWith(sized))];',
      ['packages/importer/tests/skin/uiImport.test.ts'], 'loads MappedImages\\TextureSize_512 and then MappedImages\\HandCreated'],
    ['item 5: the selection grid draws no lines', 'packages/client/src/ui/wnd/barLook.ts', 'for (const f of [0.33, 0.66]) lines.push({ x: 0, y: Math.floor(h * f), width: w, height: 1 });', '',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'W3DCommandBarGridDraw draws a border and four lines'],
    ['item 5: OnTopDraw fills its .wnd black', 'packages/client/src/ui/wnd/barLook.ts', 'CB.centerBackground, CB.onTopDraw, CB.beacon', 'CB.centerBackground, CB.beacon',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'the windows EA never draws'],
    ['item 3: an image-drawn button falls back to its colour (the red Done rectangle)', 'packages/client/src/ui/wnd/gadgets.ts', "  if (opts.imageDraw === true) return { kind: 'none' };\n", '',
      ['packages/client/tests/ui/wnd/gadgets.test.ts'], 'a button with the IMAGE status never draws a colour'],
    ['item 1: the stretched column is the one that changes most', 'packages/client/src/ui/wnd/barLook.ts', 'if (cost < bestCost) { bestCost = cost; best = x; }', 'if (cost > bestCost || bestCost === Number.POSITIVE_INFINITY) { bestCost = cost; best = x; }',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'picks the first column whose neighbours'],
    // ---- solar.io's HUD notes of 2026-10-21: "They aren't widescreen yet and they are missing lines to separate the components. The green power bar is above the hud too." ----
    ['HUD-1 the radar side stays in the centred 4:3 bar (no left anchoring)', 'packages/client/src/ui/wnd/barLook.ts',
      "return region === 'left' ? { ...t, ox: t.ox - shift } :", "return region === 'left' ? t :",
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'the radar meets the left edge'],
    ['HUD-2 the right HUD stays in the centred 4:3 bar (no right anchoring)', 'packages/client/src/ui/wnd/barLook.ts',
      "region === 'right' ? { ...t, ox: t.ox + shift } : t;", "region === 'right' ? t : t;",
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'the radar meets the left edge'],
    ['HUD-3 the bar\'s parent and body do not span the wide screen (clicks on the extended panel reach the world)', 'packages/client/src/ui/wnd/barLook.ts',
      "  if (x0 < cuts.left && x1 > cuts.right) return 'span';\n", '',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'stretches the parent and the panel across'],
    ['HUD-4 the cuts are not the grid\'s extent (the grid is split between the modules)', 'packages/client/src/ui/wnd/barLook.ts',
      'return { left: Math.min(...grid.map((r) => r[0])), right: Math.max(...grid.map((r) => r[0] + r[2])) };', 'return { left: Math.max(...grid.map((r) => r[0])), right: Math.max(...grid.map((r) => r[0] + r[2])) };',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], "cuts at the command grid's extent"],
    ['HUD-5 the gap between the art pieces is left open (no stretched panel across it)', 'packages/client/src/ui/wnd/barLook.ts',
      'return [left, gap(left.box, center.box, cl), center, gap(center.box, right.box, cr), right];', 'return [left, center, right];',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'leaves no gap and no overlap'],
    ['HUD-6 the centre art piece is drawn at the left offset (the frames leave their windows)', 'packages/client/src/ui/wnd/barLook.ts',
      "const center = slice(cl, cr - cl, 'center');", "const center = slice(cl, cr - cl, 'left');",
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'left piece, 240 px gap, centre piece'],
    ['HUD-7 the cut may fall on the power meter (the art range runs to the meter\'s far end)', 'packages/client/src/ui/wnd/barLook.ts',
      'const ml = meter === null ? cuts.left + quarter : meter[0];', 'const ml = meter === null ? cuts.left + quarter : meter[0] + meter[2];',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'between the grid\'s edge and the power meter'],
    ['HUD-8 NOINPUT windows take the pointer (Munkee eats the clicks on the battlefield above the rail)', 'packages/client/src/ui/wnd/gadgets.ts',
      "export const passesInput = (status: readonly string[]): boolean => status.includes('noinput');", "export const passesInput = (status: readonly string[]): boolean => status.includes('noInput');",
      ['packages/client/tests/ui/wnd/gadgets.test.ts'], 'lets the pointer through'],
    ['HUD-9 the power meter\'s last tile is drawn whole past the meter\'s end', 'packages/client/src/ui/wnd/controlBarView.ts',
      'const rest = Math.min(t, w - pieces * t);', 'const rest = t;',
      ['packages/client/tests/ui/wnd/controlBarView.test.ts'], "the power meter's tiles stay in its slot"],
    ['HUD-10 P12 ignores where the view places the windows (the wide bar fails its own probe)', 'packages/client/src/ui/wnd/probes.ts',
      'const want = place === null ? layoutFor(layout, screen, mode, anchor) : layout.windows.map((w) => place(w.rect, t));', 'const want = layoutFor(layout, screen, mode, anchor);',
      ['packages/client/tests/ui/wnd/probes.test.ts'], 'expects the windows where a view places them'],
    ['item 4: LOW does not move the bar', 'packages/client/src/ui/wnd/barLook.ts', "return stage === 'low' ? Math.max(0, creationRes[1] * 0.9 - masterTop) : 0;", 'return 0;',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'LOW puts the parent'],
    ['item 4: the min-max button keeps its down arrow while the bar is low', 'packages/client/src/ui/wnd/barLook.ts', "return stage === 'low' ? { on: 'toggleUpOn'", "return stage === 'never' ? { on: 'toggleUpOn'",
      ['packages/client/tests/ui/wnd/barLook.test.ts'], "shows the scheme's up arrow"],
    ['item 2: Escape opens the quit menu over an armed placement', 'packages/client/src/ui/wnd/barLook.ts', "  if (c.modeActive) return 'cancelMode';\n", '',
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'is cancelled first'],
    ['item 2: Escape does not close the quit menu', 'packages/client/src/ui/wnd/barLook.ts', "if (c.overlay === 'quit') return 'closeQuit';", "if (c.overlay === 'quit') return 'none';",
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'opens the quit menu over a running game'],
    ["item 2: the quit menu's confirmation strings are not imported (the box shows the English stand-ins)", 'packages/importer/src/skin/ui/codeDrawn.ts',
      "  'GUI:QuitPopupTitle', 'GUI:QuitPopupMessage', 'GUI:RestartConfirmationTitle', 'GUI:RestartConfirmation',\n", '',
      ['packages/importer/tests/skin/uiImport.test.ts'], "asks the CSF for the quit menu's Exit and Restart questions"],
    ['item 2: Escape in Options toggles the quit menu instead of backing out', 'packages/client/src/ui/wnd/barLook.ts', "if (c.overlay === 'options') return 'closeOptions';", "if (c.overlay === 'options') return 'closeQuit';",
      ['packages/client/tests/ui/wnd/barLook.test.ts'], 'backs out of the options menu'],
  ],
  // WP-4D (the engine-generic look) and MK-5 (the 2050 world pack): the mechanisms the generic 2050 look stands on
  W: [
    ['a textured sky face keeps a white emissive colour (white under the picture is a white sky)', `${'packages/client/src/map/'}sky.ts`, 'return textured ? [0, 0, 0] : [1, 1, 1];', 'return [1, 1, 1];', ['packages/client/tests/map/worldLook.test.ts'], 'a textured face has no emissive colour'],
    ['an unbound weapon plays nothing (no * row fallback)', `${FX}dispatch.ts`, 'weapons.get(id.toLowerCase()) ?? weapons.get(WILDCARD)', 'weapons.get(id.toLowerCase())', [`${FXT}dispatchDefaults.test.ts`], 'an unbound weapon plays the * row'],
    ['the kind rows are never consulted', `${FX}dispatch.ts`, 'for (const k of DEFAULT_KINDS) if (kinds.has(k))', 'for (const k of [] as readonly string[]) if (kinds.has(k))', [`${FXT}dispatchDefaults.test.ts`], 'the kind picks the row'],
    ['an object of no known kind plays nothing (no * row fallback)', `${FX}dispatch.ts`, 'found ??= objects.get(WILDCARD) ?? null;', 'found ??= null;', [`${FXT}dispatchDefaults.test.ts`], 'the kind picks the row'],
    ['a row of the template\'s own id loses to its kind', `${FX}dispatch.ts`, 'const own = objects.get(key);\n    if (own !== undefined) return own;', 'const own = undefined as FxObjectBindingV0 | undefined;', [`${FXT}dispatchDefaults.test.ts`], 'a row of the template'],
    ['the clouds read a missing environment document without a check', 'packages/client/src/map/clouds.ts', 'if (token !== this.token || env === null) return;\n      this.doc = env.clouds;', 'if (token !== this.token) return;\n      this.doc = env!.clouds;', ['apps/game/tests/emptySkinLook.test.ts'], 'clouds: starts'],
    ['the particles subsystem reads a missing particle document without a check', 'apps/game/src/render/fx/particleRenderer.ts', 'if (docs.particles === null || docs.particles.systems.length === 0)', 'if (docs.particles!.systems.length === 0)', ['apps/game/tests/emptySkinLook.test.ts'], 'particles: starts'],
    ['the world pack\'s files are not served with the generic ones', 'apps/game/src/games/placeholder2050.ts', 'else if (key.startsWith(WORLD_DIR))', 'else if (false as boolean)', ['apps/game/tests/genericSkin.test.ts'], 'has the files of both packs'],
    ['terrain/types.json answers the generic list only', 'apps/game/src/games/placeholder2050.ts', "if (path !== 'terrain/types.json' || !(await this.has(WORLD_TYPES))) return bytes;", 'return bytes;', ['apps/game/tests/genericSkin.test.ts'], 'answers terrain/types.json with both lists'],
    ['the generic look replaces the data source the opened content registered', 'apps/game/src/games/placeholder2050.ts', 'if (!lookData.available || installedLook !== null) setLookDataSource(source);', 'setLookDataSource(source);', ['apps/game/tests/genericSkin.test.ts'], 'a data source the opened content registered is kept'],
    ['the map client sends no road types to the worker', 'apps/game/src/maps/client.ts', "...(mapId === undefined ? {} : { mapId }), ...(WORLD_ROAD_TYPES === undefined ? {} : { roadTypes: WORLD_ROAD_TYPES }) });", '...(mapId === undefined ? {} : { mapId }) });', ['apps/game/tests/mapWorkerRoads.test.ts'], 'sends them with a generate request'],
    ['the shore is painted with the second ground, not the biome\'s shore', 'packages/mapkit/src/generate/paint.ts', 'else if (shore) s = slots.shore;', 'else if (shore) s = SLOT.ground1;', ['packages/mapkit/tests/generate/biome2050.test.ts'], 'paints the shore with sand'],
    ['the third ground is never laid', 'packages/mapkit/src/generate/paint.ts', 'else if (slots.ground2 !== null && fractalNoise(', 'else if (false && slots.ground2 !== null && fractalNoise(', ['packages/mapkit/tests/generate/biome2050.test.ts'], 'paints the shore with sand'],
    ['the texture list drops the biome\'s extra slots', 'packages/mapkit/src/generate/paint.ts', '[g0, g1, b.worn, b.rock, ...extra]', '[g0, g1, b.worn, b.rock]', ['packages/mapkit/tests/generate/biome2050.test.ts'], 'lists the base four slots'],
    ['a road type has no atlas', 'content/packs/u2050-world/roads.json', '"texture": "textures/gravel-road.png"', '"texture": null', ['tests/engine/u2050World.test.ts'], 'lists two valid road types'],
    ['a texture\'s page is missing from the licences doc', 'docs/licensing.md', 'https://ambientcg.com/view?id=Rock030', 'https://ambientcg.com/view?id=Rock0', ['tests/engine/u2050World.test.ts'], 'docs/licensing.md names every asset'],
    ['the unbound weapon row has no fire FX', 'content/packs/engine-generic/fx/objects.json', '"regular": "gen.fx.Fire"', '"regular": null', ['tests/engine/genericLook.test.ts'], 'a shot of an unbound weapon'],
    ['the environment document turns the sky off', 'content/packs/engine-generic/environment.json', '"enabled": true,\n    "model"', '"enabled": false,\n    "model"', ['tests/engine/genericLook.test.ts'], 'has the sky model'],
    ['the structure collapse names a list the pack lacks', 'content/packs/engine-generic/fx/objects.json', '"gen.fx.CollapseFinal"', '"gen.fx.CollapseFinalX"', ['tests/engine/genericLook.test.ts'], 'names nothing it does not have'],
    ['range circles sit at a constant height under the ground (2050 audit #17)', 'apps/game/src/debug/overlays.ts', 'pts.push(new Vector3(x, heightAt(x, -z) + RANGE_CIRCLE_LIFT, z));', 'pts.push(new Vector3(x, RANGE_CIRCLE_LIFT, z));', ['apps/game/tests/overlays.test.ts'], 'lies above the terrain'],
    ['a scorch mark never fades (2050 audit #1: marks piled up for ever)', 'packages/client/src/map/scorchGeometry.ts', "  if (style.fadeSeconds <= 0) return 0;\n  return Math.max(0, 1 - (age - style.holdSeconds) / style.fadeSeconds);", '  return 1;', ['packages/client/tests/map/scorchStyle.test.ts'], 'falls in a straight line'],
    ['the scorch cap is EA\'s 500 whatever the style says', 'packages/client/src/map/scorchGeometry.ts', 'while (marks.length >= Math.max(1, max)) marks.shift();', 'while (marks.length >= MAX_SCORCH_MARKS) marks.shift();', ['packages/client/tests/map/scorchStyle.test.ts'], 'drops the oldest marks at the style'],
    ['the fade step forgets to drop a mark that has faded away', 'packages/client/src/map/scorchGeometry.ts', 'if (scorchGone(age, style)) { gone.push(l.mark); continue; }', 'if (scorchGone(age, style)) { continue; }', ['packages/client/tests/map/scorchStyle.test.ts'], 'reports a mark that has faded away'],
    ['the scorch sheet is near black again (audit #1: RGB about 9 at 85% alpha)', 'tools/world/make-generic-look.ts', 'return [118 * ash, 100 * ash, 86 * ash, Math.max(0, a) * 255];', 'return [10, 9, 8, Math.max(0, a) * 255];', ['tests/engine/scorchLook.test.ts'], 'is soft ash, not black'],
    ['the scorch sheet is opaque in the middle again', 'tools/world/make-generic-look.ts', 'const a = edge * (0.55 + 0.17 * sstep(0.7, 0, r) + 0.1 * (n - 0.5));', 'const a = edge * 1.2;', ['tests/engine/scorchLook.test.ts'], 'is soft ash, not black'],
    ['the pack asks for alpha-blended marks, not darkening ones', 'content/packs/engine-generic/scorch.json', '"blend": "multiply"', '"blend": "alpha"', ['packages/client/tests/map/scorchStyle.test.ts'], 'darkens the ground'],
    ['the pack\'s scorch marks never fade', 'content/packs/engine-generic/scorch.json', '"fadeSeconds": 60', '"fadeSeconds": 0', ['packages/client/tests/map/scorchStyle.test.ts'], 'fades within 2 minutes'],
    ['a laser hit leaves a scorch mark', 'content/packs/engine-generic/fx/fxlists.json', '          "event": "gen.sound.Hit.Laser"\n        }', '          "event": "gen.sound.Hit.Laser"\n        },\n        {\n          "type": "terrainScorch",\n          "scorch": "random",\n          "radius": 3\n        }', ['packages/client/tests/map/scorchStyle.test.ts'], 'lasers and small arms leave none'],
    ['the scorch material blends alpha even for a multiply mark', 'apps/game/src/render/terrainDecals.ts', "mat.alphaMode = blend === 'multiply' ? Constants.ALPHA_MULTIPLY : Constants.ALPHA_COMBINE;", 'mat.alphaMode = Constants.ALPHA_COMBINE;', ['apps/game/tests/scorchMaterial.test.ts'], 'a multiply mark darkens the ground'],
    ['a muzzle the locator worked out still gets the fixed 5 forward and 6 up added (2050 audit #12)', `${FX}dispatch.ts`, 'if (pt.found === false && pt.derived === undefined) {', 'if (pt.found === false) {', ['tests/engine/weaponKinds.test.ts'], 'works one out from its geometry'],
    ['the dispatcher does not tell the locator where the weapon points', `${FX}dispatch.ts`, 'let pt = ctx.bones.locate(s.id, numbered, tmpBone, aim);', 'let pt = ctx.bones.locate(s.id, numbered, tmpBone);', ['tests/engine/weaponKinds.test.ts'], 'works one out from its geometry'],
    ['the derived muzzle ignores the barrel node and the turret', `${FX}muzzle.ts`, "const source: MuzzleSource | null = c.barrel.length > 0 ? 'barrel' : c.turret.length > 0 ? 'turret' : c.body.length > 0 ? 'hull' : null;", "const source: MuzzleSource | null = c.body.length > 0 ? 'hull' : null;", [`${FXT}muzzle.test.ts`], 'a named barrel wins'],
    ['the hull fallback fires from the ground, not at turret height', `${FX}muzzle.ts`, 'z = lo + (hi - lo) * TURRET_HEIGHT_SHARE;', 'z = lo;', [`${FXT}muzzle.test.ts`], 'forward-most point at turret height'],
    ['the derived muzzle is the middle of the model, not its far end', `${FX}muzzle.ts`, 'const near = fwd - Math.max(0.5, (fwd - back) * TIP_SHARE);', 'const near = back;', [`${FXT}muzzle.test.ts`], 'a barrel off the centre line and low is found where it is'],
    ['the derived muzzle ignores the aim', `${FX}muzzle.ts`, 'const fx = Math.cos(aimYaw); const fy = Math.sin(aimYaw);', 'const fx = 1; const fy = 0;', [`${FXT}muzzle.test.ts`], 'follows the aim'],
    ['the first missile-class weapon draws a bullet (2050 audit #2: one yellow dash for everything)', 'content/packs/engine-generic/fx/fxlists.json', '"look": "missile"', '"look": "bolt"', ['tests/engine/weaponLooks.test.ts'], 'draws the look of its class'],
    ['the flamer draws a bullet streak, not a flame stream', 'content/packs/engine-generic/fx/fxlists.json', '"look": "flame"', '"look": "bolt"', ['tests/engine/weaponLooks.test.ts'], 'draws the look of its class'],
    ['the laser is not a beam', 'content/packs/engine-generic/fx/fxlists.json', '"look": "beam"', '"look": "bolt"', ['tests/engine/weaponLooks.test.ts'], 'draws the look of its class'],
    ['artillery lands without its plume', 'content/packs/engine-generic/fx/fxlists.json', '"system": "gen.ShellPlume"', '"system": "gen.ImpactDust"', ['tests/engine/weaponLooks.test.ts'], 'landing in a blast and a rising plume'],
    ['a missile no longer curves more than a rocket', 'content/packs/engine-generic/fx/fxlists.json', '"curve": 0.08', '"curve": 0.01', ['tests/engine/weaponLooks.test.ts'], 'a missile curves more than a rocket'],
    ['a tracer ignores its curve and flies straight', `${FX}fxList.ts`, 'const bend = t.curve !== 0 ? t.curve * t.total * Math.sin(Math.PI * Math.min(1, Math.max(0, s))) : 0;', 'const bend = 0;', [`${FXT}tracerLooks.test.ts`], 'leaves the straight line mid-flight'],
    ['a flame jet detaches from the nozzle like a travelling streak', `${FX}fxList.ts`, "const tail = t.look === 'flame' ? 0 : Math.max(0, head - t.length);", 'const tail = Math.max(0, head - t.length);', [`${FXT}tracerLooks.test.ts`], 'stays joined to the nozzle'],
    ['the tracer draw loses its look', `${FX}fxList.ts`, 'look: t.look, f0:', "look: 'bolt', f0:", [`${FXT}tracerLooks.test.ts`], 'the look reaches the draw'],
    ['the tracer\'s look is not read from the nugget', `${FX}fxList.ts`, "const look: TracerLook = n.look ?? 'bolt';", "const look: TracerLook = 'bolt';", [`${FXT}tracerLooks.test.ts`], 'the look reaches the draw'],
    ['a curving flight is drawn as one straight ribbon', `${FX}fxList.ts`, 'const segments = t.arc > 0 || t.curve !== 0 ? Math.max(ARC_SEGMENTS, LOOK_SEGMENTS[t.look]) : LOOK_SEGMENTS[t.look];', 'const segments = LOOK_SEGMENTS[t.look];', [`${FXT}tracerLooks.test.ts`], 'draws the flight as a run of segments'],
    ['every segment of a missile gets an exhaust flare, not only the tail', `${FX}weaponLook.ts`, 'if (t.f0 === 0) {', 'if (true as boolean) {', [`${FXT}weaponLook.test.ts`], 'only the tail segment of a curving flight has the flare'],
    ['a beam never fades', `${FX}weaponLook.ts`, 'const fade = 1 - t.life * t.life;', 'const fade = 1;', [`${FXT}weaponLook.test.ts`], 'fades and thins over its life'],
    ['a flame is as wide at the tip as at the nozzle', `${FX}weaponLook.ts`, 'export const flameWidth = (width: number, f: number): number => width * (0.4 + 2.2 * clamp01(f));', 'export const flameWidth = (width: number, f: number): number => width;', [`${FXT}weaponLook.test.ts`], 'widens from the nozzle outward'],
    ['a flame is one colour from nozzle to tip', `${FX}weaponLook.ts`, 'return t < 0.35 ? mix([1, 0.96, 0.75], [1, 0.6, 0.16], t / 0.35) : mix([1, 0.6, 0.16], [0.66, 0.2, 0.08], (t - 0.35) / 0.65);', 'return [1, 0.6, 0.16];', [`${FXT}weaponLook.test.ts`], 'cools from white-yellow'],
    ['the missile body texture is a solid rectangle, not a silhouette', `${FX}weaponLook.ts`, 'const half = u < 0.16 ? 0.95 - 3.4 * u : u < 0.8 ? 0.4 : 0.4 * (1 - smooth(0.8, 1, u));', 'const half = 1;', [`${FXT}weaponLook.test.ts`], 'a missile body is a silhouette'],
    ['a bolt loses its hot core', `${FX}weaponLook.ts`, "return [two('streak', t.width * 1.3, t.width * 1.3, color, color, t.a, t.a), two('core', t.width * 0.45, t.width * 0.45, hot, hot, t.a, t.a)];", "return [two('streak', t.width * 1.3, t.width * 1.3, color, color, t.a, t.a)];", [`${FXT}weaponLook.test.ts`], 'a thin bright line'],
    ['the streak renderer draws every tracer as one flat additive ribbon again', 'apps/game/src/render/fx/streakRenderer.ts', 'ribbon(bucket(rb.blend, `look:${rb.layer}`),', "ribbon(bucket('additive', null),", ['apps/game/tests/streakLooks.test.ts'], 'a missile has an alpha body of its own'],
    ['the streak renderer draws a look with the wrong texture', 'apps/game/src/render/fx/streakRenderer.ts', "t.name = `fx-look-${layer}`;", "t.name = 'fx-look-streak';", ['apps/game/tests/streakLooks.test.ts'], 'a layer is drawn with its own procedural texture'],
  ],
};

const which = process.argv[2];
if (!which || !(which in LISTS)) {
  console.error('usage: look-mutations.mjs <P0|A|B|C|D|W> [--only <substring>]');
  process.exit(2);
}
const MUTATIONS = LISTS[which];
if (MUTATIONS.length === 0) {
  console.log(`look-mutations ${which}: no mutations registered yet (the package fills its list from section 10 of the plan)`);
  process.exit(0);
}
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
let missed = 0;
let ran = 0;
for (const [name, file, from, to, tests, expectFail] of MUTATIONS) {
  if (only !== null && !name.includes(only)) continue;
  ran++;
  const path = join(root, file);
  const original = readFileSync(path, 'utf8');
  if (!original.includes(from)) {
    console.log(`SKIP  ${name}: the text to mutate is not in ${file}`);
    missed++;
    continue;
  }
  const out = join(mkdtempSync(join(tmpdir(), 'look-mut-')), 'r.json');
  writeFileSync(path, original.replace(from, to));
  const failing = [];
  try {
    try {
      execFileSync('npx', ['vitest', 'run', ...tests, '--reporter=json', `--outputFile=${out}`], { cwd: root, env: process.env, stdio: 'ignore' });
    } catch { /* a failing run exits non-zero: that is the point */ }
    const report = JSON.parse(readFileSync(out, 'utf8'));
    for (const f of report.testResults) for (const a of f.assertionResults) if (a.status === 'failed') failing.push(`${a.ancestorTitles.join(' > ')} > ${a.title}`);
  } finally {
    writeFileSync(path, original);
  }
  const hit = failing.some((t) => t.includes(expectFail));
  if (failing.length === 0 || !hit) missed++;
  console.log(`${failing.length === 0 ? 'MISS ' : hit ? 'CAUGHT' : 'OTHER'} ${name}\n        ${failing.length} failing, e.g. ${failing.slice(0, 2).join(' | ').slice(0, 220)}`);
}
console.log(`${ran - missed} of ${ran} mutations caught by the named test`);
process.exit(missed === 0 ? 0 : 1);
