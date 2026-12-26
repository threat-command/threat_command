// The 2050 art is drawn at the scale its binding names, a dead object leaves its wreck, and the map's supply dock (no art in the release) draws as a modelled dock, not a white box.
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinTemplate } from '../src/render/skin';
import { MAX_WRECKS, WRECK_FADE_MS, WRECK_LIFE_MS, leavesWreck, wreckAlpha } from '../src/render/wreckRules';
import { nativeUiDocs, readBindings } from '../src/games/native2050';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const ROOT = join(import.meta.dirname, '../../..');
const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: 100 + id * 10, y: 50, z: 0, yaw: 0.5, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0, ...over,
});
const opts = (nowMs = 0): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs, prev: new Map() });
const info = (kinds: string[], g = { shape: 'box' as const, majorRadius: 15, minorRadius: 10, height: 10 }): TemplateInfo => ({ kinds, geometry: g } as unknown as TemplateInfo);

const emptyUnit = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: { schema: 'gen.visual-states/1', id, parts: [], warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 } } as unknown as VisualStatesV1,
});

describe('unit bindings carry the scale and the wreck of each template', () => {
  it('reads scale and wreck from the committed u2050 bindings', async () => {
    const files = { 'unit-bindings.json': readFileSync(join(ROOT, 'content/packs/u2050-rules/unit-bindings.json')) };
    const b = await readBindings(new MemoryPackSource(files as unknown as Record<string, Uint8Array>));
    expect(b.scale['u2050.Sabre']).toBe(4.546);
    expect(b.turn['u2050.Longbow']).toBeCloseTo((-25 * Math.PI) / 180, 9); // the Longbow model came out 25 degrees turned (art-scale.json turnDeg)
    expect(b.turn['u2050.Mason']).toBeUndefined(); // rebuilt square (2026.10.22-1)
    expect(b.turn['u2050.Sabre']).toBeUndefined();
    expect(b.scale['u2050.Longbow']).toBe(7.8); // solar.io, report 20261113-215127: at 4.686 the 8-wheel launcher was smaller than the 6-wheel Mender (art-scale.json override)
    expect(b.wreck['u2050.Sabre']).toBe('u2050.SabreWreck');
    expect(b.wreck['u2050.Warden']).toBeUndefined(); // infantry leave none
    expect(Object.keys(b.scale).length).toBe(139); // merge: the Null Directive Writ (+1 on main); // O4 the four capturable map structures: 129; with main's Audit and Veto (A7, pack u2050.null-directive-ext): 125; L4: the Strike Corridor's aircraft (bound to the Comet's art); generals U1 added the Talon and the Stratos, U2 the Canopy (bound to the Vigil's art) and U3 the Rookery (bound to the Longbow's art); 116 after FI-7 F0 (the five helpers with art removed); FI-7 A2 added the Hardline Wall's binding and R2 the Ghost's (bound to the Tick's art): 118 (unit-bindings.json, tools/content/tests/strings.bind.test.ts) // merge with the Fray tree (132 on the Kiln track alone)
    expect(b.alias['u2050.VenomPartisanTrap']).toBeUndefined(); // the Venom Warren and its trap are gone (task G)
    expect(b.tint['u2050.VenomPartisanTrap']).toBeUndefined();
    expect(b.tint['u2050.PartisanTrap']).toBeUndefined();
    // the war factory: painted at 4.5 (48 tall), its hall shifted 10.5 world units forward onto the 60 by 60 footprint so the apron stays walkable (O4d)
    expect(b.scale['u2050.obj.WarFactory']).toBe(4.5);
    expect(b.offset['u2050.obj.WarFactory']).toEqual([2.3365, 0, 0]);
    expect(b.scale['u2050.obj.MisfireCannon']).toBe(4.5);
    expect(b.offset['u2050.obj.MisfireCannon']).toBeUndefined();
  });

  it('draws the Hush and Lumen dish tanks about as long as a Sabre, not half (reports 20261114-163549, 20261114-083052; the height cap had left them 24 long)', async () => {
    const files = { 'unit-bindings.json': readFileSync(join(ROOT, 'content/packs/u2050-rules/unit-bindings.json')) };
    const b = await readBindings(new MemoryPackSource(files as unknown as Record<string, Uint8Array>));
    expect(b.scale['u2050.Hush']).toBe(6.25); // was 3.884
    expect(b.scale['u2050.Lumen']).toBe(6.55); // was 3.881
    expect(b.scale['u2050.Skitter']).toBe(6.083); // same cause: was 5.426
    expect(b.scale['u2050.Razor']).toBe(4.9); // was 4.54
    expect(b.scale['u2050.Snoop']).toBe(4.708); // was 4.392
    expect(b.scale['u2050.Trojan']).toBe(4.3); // was 4.235
  });

  it('draws every soldier of all four factions 20% bigger, and nothing else (solar.io, 2026-12-22: "let\'s make them 20% bigger")', async () => {
    const files = { 'unit-bindings.json': readFileSync(join(ROOT, 'content/packs/u2050-rules/unit-bindings.json')) };
    const b = await readBindings(new MemoryPackSource(files as unknown as Record<string, Uint8Array>));
    // the scale of each before that day, and what it is now: 1.2 times that
    const before: Record<string, number> = {
      Warden: 5.261, Lancer: 4.412, Cipher: 4.51, Needle: 4.521, Wraith: 4.509, Conductor: 5.27, // Argent
      Levy: 4.51, Breaker: 4.515, Stoker: 4.51, Splicer: 4.51, Vesper: 4.505, // Kiln
      Partisan: 4.51, Jack: 4.509, Barb: 4.51, Tinker: 4.509, Wire: 4.517, Nomad: 4.49, // Fray
      Packet: 7.622, Ripper: 7.618, Mite: 9.155, Stalker: 8.468, Spindle: 8.186, Phalanx: 8.145, Audit: 6.994, // Null Directive
    };
    const objects = JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/rules/objects.json'), 'utf8')).entries as { id: string; kinds: string[]; geometry: { height: number; majorRadius: number } }[];
    const soldiers = objects.filter((o) => o.kinds.includes('infantry')).map((o) => o.id).filter((id) => id !== 'u2050.Auger'); // the Auger is infantry in the rules, but it is a tracked drill the size of a tank
    expect(soldiers.sort()).toEqual(Object.keys(before).map((k) => `u2050.${k}`).sort()); // a new soldier belongs in this list
    for (const [id, was] of Object.entries(before)) expect(b.scale[`u2050.${id}`]! / was, id).toBeCloseTo(1.2, 3);
    expect(b.scale['u2050.Warden']).toBe(6.313);
    expect([b.scale['u2050.Sabre'], b.scale['u2050.Mason'], b.scale['u2050.Decree']]).toEqual([4.546, 4.18, 9.914]); // vehicles as they were
    expect(b.scale['u2050.Auger']).toBe(8.168); // and so is the Auger
    // drawing only: the rules bodies (footprint, hit area) are the ones they had
    const body = (id: string): number[] => { const g = objects.find((o) => o.id === id)!.geometry; return [g.majorRadius, g.height]; };
    expect([body('u2050.Warden'), body('u2050.Partisan'), body('u2050.Mite')]).toEqual([[8, 14], [10, 12], [3, 4]]);
  });

  it('draws the units that had stand-ins at the size of their own models (the stand-in rule itself: tools/content/tests/strings.bind.test.ts)', async () => {
    const files = { 'unit-bindings.json': readFileSync(join(ROOT, 'content/packs/u2050-rules/unit-bindings.json')) };
    const b = await readBindings(new MemoryPackSource(files as unknown as Record<string, Uint8Array>));
    expect(b.scale['u2050.Crucible']).toBe(7.401);
    expect(b.scale['u2050.RelayPylon']).toBe(4.5); // over 4.54 the footprint, read off the drawn model, would grow past 10 by 10
    expect(b.scale['u2050.Ghost']).toBe(6.906);
    expect(b.scale['u2050.Caravan']).toBe(4.99);
    expect(b.scale['u2050.Mirage']).toBe(4.943); // its mast is as tall as the truck is long: the height limit alone would leave it 18 long beside the Bandit's 33
    expect(b.scale['u2050.Heap']).toBe(5.641);
    expect(b.scale['u2050.Gnat']).toBe(7.458);
    expect(b.scale['u2050.Buzzard']).toBe(4.852);
    expect(b.scale['u2050.Lien']).toBe(14.41);
    expect(b.scale['u2050.Batch']).toBe(4.497);
    expect(b.scale['u2050.Stoker']).toBe(5.412); // as tall as the Breaker (4.515)
    expect(b.scale['u2050.LocustGnat']).toBe(7.832); // the Locust Run's Gnats, drawn at the Gnat's size although their collision box is smaller
    expect(b.alias['u2050.LocustGnat']).toBe('u2050.Gnat');
    for (const id of ['Crucible', 'RelayPylon', 'Ghost', 'Caravan', 'Mirage', 'Heap', 'Gnat', 'Buzzard', 'Lien', 'Batch', 'Stoker']) { expect(b.alias[`u2050.${id}`], id).toBe(`u2050.${id}`); expect(b.tint[`u2050.${id}`], id).toBeUndefined(); }
  });

  it('reads the helper objects that have no model (G10): the 16 helpers of the FI-7 and Kiln rosters (the Firebreak wall segment, the Pyre Slag patch, the Breaker thermite charge, the Deep Bore trail, the Trojan pulse field, the Sensor Stake, the Contagion seed, the Drone Cloud swarm, the Relay drop anchor, the two blind fields, the smoke line and the four shot objects), and no art for them', async () => {
    const files = { 'unit-bindings.json': readFileSync(join(ROOT, 'content/packs/u2050-rules/unit-bindings.json')) };
    const b = await readBindings(new MemoryPackSource(files as unknown as Record<string, Uint8Array>));
    // the Hailstorm and Sunfall missiles are gone from the rules and from this list (FI-7 S1/S2)
    expect([...b.noModel].sort()).toEqual(['u2050.BlindRange', 'u2050.BlindSight', 'u2050.BreakerCharge', 'u2050.ContagionSeed', 'u2050.DeepBoreTrail', 'u2050.DroneCloudSwarm', 'u2050.Field_KilnBurnField', 'u2050.Field_Slag', 'u2050.Field_TrojanPulseField', 'u2050.FirebreakSegment', 'u2050.RelayDropAnchor', 'u2050.SensorStakeStake', 'u2050.Shot_ArtilleryShell', 'u2050.Shot_BallisticMissile', 'u2050.Shot_GuidedMissile', 'u2050.Shot_UnguidedRocket', 'u2050.SmokeLineSegment']);
    expect(b.alias['u2050.SunfallMissile']).toBeUndefined();
    const none = await readBindings(new MemoryPackSource({ 'unit-bindings.json': new TextEncoder().encode(JSON.stringify({ schema: 'gen.unit-bindings/0', bindings: {} })) } as unknown as Record<string, Uint8Array>));
    expect(none.noModel.size).toBe(0); // a bindings file from before the field still reads
  });
});

describe('the control bar reads the ruleset strings', () => {
  it('gives each command that has strings its name and tooltip, and the book answers with them rather than null', async () => {
    const strings = JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8'));
    const commands = JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/rules/commands.json'), 'utf8')).entries as { id: string; action: string }[];
    const ui = nativeUiDocs(strings, commands);
    const { CameoBook } = await import('@threat-command/client/ui/cameoBook');
    const book = new CameoBook(ui);
    expect(book.command('u2050.Cmd_TrainSabre').label?.text).toBe('Sabre');
    expect(book.command('u2050.Cmd_TrainSabre').tooltip).toBe('Fast, well-armoured tank with a coilgun. The default answer to enemy armour.');
    expect(book.command('u2050.Cmd_BuildFoundry').label?.text).toBe('Foundry');
    // rally and sell have no strings of their own: they take the theme's words, never the raw id (the bar's fallback)
    expect([book.command('u2050.Cmd_Rally').label?.text, book.command('u2050.Cmd_Rally').tooltip]).toEqual(['Rally point', 'Click the ground: new units gather there.']);
    expect(book.command('u2050.Cmd_Sell').label?.text).toBe('Sell');
    expect(book.command('u2050.Cmd_Nope').label).toBeNull();
    expect(ui.cameos.cameos.length).toBeGreaterThan(80);
  });
});

describe('the unit layer', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const layerWith = (template: string, kinds: string[], scale?: number): { layer: UnitLayer; tmpl: SkinTemplate } => {
    const layer = new UnitLayer(scene, new Map([[template, info(kinds)]]), () => '#3366ff');
    layer.expectSkins = true;
    const tmpl = new SkinTemplate(emptyUnit(template), scene, { scale });
    layer.setSkin(template, tmpl);
    return { layer, tmpl };
  };

  it('draws art at the template scale on the view root, not on the footprint-sized overlays', () => {
    const { layer } = layerWith('u2050.Sabre', ['vehicle'], 4.56);
    layer.sync([pose(1, 'u2050.Sabre')], opts());
    const s = layer.skinOf(1)!;
    expect(s.skin.root.scaling.x).toBeCloseTo(4.56, 6);
    expect(s.root.scaling.x).toBe(1); // the view root (ring, bar, footprint) stays at world scale
    expect(layer.baseOf(1)!.radius).toBe(15);
  });

  it('turns art that was generated turned on its footprint by the template turn, on top of the heading (bindings `turnDeg`)', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.Mason', info(['vehicle'])]]), () => '#3366ff');
    layer.expectSkins = true;
    layer.setSkin('u2050.Mason', new SkinTemplate(emptyUnit('u2050.Mason'), scene, { scale: 4.651, turn: (-29 * Math.PI) / 180 }));
    layer.sync([pose(1, 'u2050.Mason')], opts());
    const s = layer.skinOf(1)!;
    expect(s.root.rotation.y).toBeCloseTo(0.5, 6); // the view root (ring, bar) takes the heading
    expect(s.skin.root.rotation.y).toBeCloseTo((-29 * Math.PI) / 180, 6); // the art, inside it, takes the turn on top
  });

  it('draws a model with a binding offset shifted in its own frame under the view root (the war factory\'s hall on its footprint)', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.obj.WarFactory', info(['structure'])]]), () => '#3366ff');
    layer.expectSkins = true;
    layer.setSkin('u2050.obj.WarFactory', new SkinTemplate(emptyUnit('u2050.obj.WarFactory'), scene, { scale: 4.5, offset: [2.3365, 0, 0] }));
    layer.sync([pose(1, 'u2050.obj.WarFactory')], opts());
    const s = layer.skinOf(1)!;
    expect(s.root.position.x).toBeCloseTo(110, 6); // the object stands at 110 (the view root takes the pose)
    expect(s.skin.root.position.x).toBeCloseTo(10.51425, 6); // 2.3365 model units at scale 4.5: 10.5 world units forward of it
    expect(s.skin.root.position.z).toBeCloseTo(0, 6);
  });

  it('draws nothing for a helper object that has no model, and the stand-in for an object whose art is merely missing (G10)', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.NaniteRepairField', info(['inert'])], ['u2050.Mender', info(['vehicle'])]]), () => '#3366ff');
    layer.expectSkins = true;
    layer.pendingStandIns = true;
    layer.markNoModel('u2050.NaniteRepairField');
    layer.sync([pose(1, 'u2050.NaniteRepairField'), pose(2, 'u2050.Mender')], opts());
    expect(scene.getMeshByName('body1')).toBeNull();
    expect(scene.getMeshByName('body2')).not.toBeNull();
  });

  it('draws art with no scale (Zero Hour) at 1', () => {
    const { layer } = layerWith('zh.Tank', ['vehicle']);
    layer.sync([pose(1, 'zh.Tank')], opts());
    expect(layer.skinOf(1)!.skin.root.scaling.x).toBe(1);
  });

  it('leaves a wreck where an object the sim says died stood, and none for one that only vanished', () => {
    const { layer } = layerWith('u2050.Sabre', ['vehicle'], 4.56);
    layer.setSkin(UnitLayer.wreckKey('u2050.Sabre'), new SkinTemplate(emptyUnit('u2050.SabreWreck'), scene, { scale: 4.56 }));
    layer.sync([pose(1, 'u2050.Sabre'), pose(2, 'u2050.Sabre')], opts());
    layer.noteDied(1, undefined, 0);
    layer.sync([], opts(10)); // 1 died, 2 went out of sight
    expect(layer.wreckCount()).toBe(1);
    const root = scene.transformNodes.find((n) => n.name === 'wreck1')!;
    expect(root.position.x).toBeCloseTo(110, 3);
    expect(root.position.z).toBeCloseTo(-50, 3);
    expect(root.rotation.y).toBeCloseTo(0.5, 6);
    const wreckSkin = scene.transformNodes.find((n) => n.name.startsWith('unit:wreck:'))!;
    expect(wreckSkin.scaling.x).toBeCloseTo(4.56, 6);
  });

  it('places the wreck from the last pose when the death event comes after the view went', () => {
    const { layer } = layerWith('u2050.Sabre', ['vehicle'], 4.56);
    layer.setSkin(UnitLayer.wreckKey('u2050.Sabre'), new SkinTemplate(emptyUnit('u2050.SabreWreck'), scene, { scale: 4.56 }));
    const p = pose(1, 'u2050.Sabre');
    layer.sync([p], opts());
    layer.sync([], opts(10));
    expect(layer.wreckCount()).toBe(0);
    layer.noteDied(1, p, 20);
    expect(layer.wreckCount()).toBe(1);
    layer.noteDied(1, p, 30); // an object leaves one wreck
    expect(layer.wreckCount()).toBe(1);
  });

  it('removes a wreck when its life is over and keeps at most MAX_WRECKS', () => {
    const { layer } = layerWith('u2050.Sabre', ['vehicle'], 4.56);
    layer.setSkin(UnitLayer.wreckKey('u2050.Sabre'), new SkinTemplate(emptyUnit('u2050.SabreWreck'), scene));
    for (let i = 1; i <= MAX_WRECKS + 5; i++) { const p = pose(i, 'u2050.Sabre'); layer.noteDied(i, p, 0); }
    expect(layer.wreckCount()).toBe(MAX_WRECKS);
    layer.sync([], opts(WRECK_LIFE_MS - 1));
    expect(layer.wreckCount()).toBe(MAX_WRECKS);
    layer.sync([], opts(WRECK_LIFE_MS + 1));
    expect(layer.wreckCount()).toBe(0);
  });

  it('draws an object with no art as a modelled dock when it is a supply source, and as the plain box otherwise', () => {
    const layer = new UnitLayer(scene, new Map([['u2050.SupplyDock', info(['structure', 'supplySource'], { shape: 'box', majorRadius: 20, minorRadius: 20, height: 10 })], ['x.Box', info(['structure'])]]), () => '#ffffff');
    layer.sync([pose(1, 'u2050.SupplyDock'), pose(2, 'x.Box')], opts());
    const names = scene.meshes.map((m) => m.name);
    expect(names).toContain('dock1Apron');
    expect(names.filter((n) => n.startsWith('dock1')).length).toBeGreaterThan(8);
    expect(names).not.toContain('body1');
    expect(names).toContain('body2');
    // the dock is no player's colour: its materials are the steel and concrete ones, never the owner's white
    const dock = scene.meshes.filter((m) => m.name.startsWith('dock1'));
    for (const m of dock) expect((m.material as { diffuseColor: { r: number; g: number; b: number } }).diffuseColor.r, m.name).toBeLessThan(0.95);
    layer.sync([pose(2, 'x.Box')], opts(10)); // the dock goes: its shared materials stay for the next one
    expect(scene.materials.some((m) => m.name.startsWith('standIn'))).toBe(true);
  });
});

describe('wreck rules', () => {
  const alive = { dead: false, health: 1, ghost: false, contained: false, masked: false };
  const ok = { projectile: false, sold: false, hasWreckArt: true, died: true };
  it('an object the sim says died leaves a wreck; one that only vanished does not', () => {
    expect(leavesWreck(alive, ok)).toBe(true);
    expect(leavesWreck(alive, { ...ok, died: false })).toBe(false);
    expect(leavesWreck({ ...alive, dead: true }, { ...ok, died: false })).toBe(true);
    expect(leavesWreck({ ...alive, health: 0 }, { ...ok, died: false })).toBe(true);
  });
  it('never for a ghost, a contained or masked object, a projectile, a sold structure, or art without a wreck', () => {
    expect(leavesWreck({ ...alive, ghost: true }, ok)).toBe(false);
    expect(leavesWreck({ ...alive, contained: true }, ok)).toBe(false);
    expect(leavesWreck({ ...alive, masked: true }, ok)).toBe(false);
    expect(leavesWreck(alive, { ...ok, projectile: true })).toBe(false);
    expect(leavesWreck(alive, { ...ok, sold: true })).toBe(false);
    expect(leavesWreck(alive, { ...ok, hasWreckArt: false })).toBe(false);
  });
  it('fades over the last stretch of its life', () => {
    expect(wreckAlpha(0)).toBe(1);
    expect(wreckAlpha(WRECK_LIFE_MS - WRECK_FADE_MS)).toBe(1);
    expect(wreckAlpha(WRECK_LIFE_MS - WRECK_FADE_MS / 2)).toBeCloseTo(0.5, 6);
    expect(wreckAlpha(WRECK_LIFE_MS)).toBe(0);
  });
});
