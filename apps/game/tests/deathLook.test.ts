// Deaths, wrecks, construction sites and damage looks of the 2050 art (docs/qa/2050-audit-2026-10-22.md, root causes 3, 5, 6, 20, 23). The rules are pure and tested alone; the layer is
// driven through `UnitLayer.sync` on a NullEngine with skins whose visual states name the pictures the real art binds (`dying`, wreck art). Each assertion names the thing it pins.
import { ArcRotateCamera, Mesh, NullEngine, Scene, StandardMaterial, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { conditionBit } from '@threat-command/packs/sim';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinTemplate } from '../src/render/skin';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';
import {
  BODY_LIFE_MS, BODY_SINK_DELAY_MS, BODY_SINK_HEIGHTS, CLEAR_MS, COLLAPSE_FALL_MS, COLLAPSE_WAIT_MS, RUBBLE_HEIGHT, bodyAt, collapseAt, corpseConditions, crashAt,
  crashSeconds, deathStyle, ruinAt, wreckUnderFootprint,
} from '../src/render/deathRules';
import {
  MAX_SCAFFOLD_BOXES, SITE_STAGES, boxesToMesh, edgePoint, hasConstructionArt, levelHeight, perimeter, revealFraction, scaffoldBoxes, scaffoldPad, siteDustRate, slabBoxes,
  type Footprint,
} from '../src/render/siteRules';
import { damageRates, damageTier } from '../src/render/damageRules';
import { SITE_FINISH_MS } from '../src/render/siteLook';
import { WRECK_LIFE_MS } from '../src/render/wreckRules';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const bitSet = (names: string[]): Uint32Array => {
  const w = new Uint32Array(4);
  for (const n of names) { const b = conditionBit(n); w[b >> 5] = ((w[b >> 5] ?? 0) | (1 << (b & 31))) >>> 0; }
  return w;
};
const hasBit = (w: Uint32Array, n: string): boolean => (((w[conditionBit(n) >> 5] ?? 0) >>> (conditionBit(n) & 31)) & 1) === 1;

const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: 100 + id * 10, y: 50, z: 0, yaw: 0.5, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, ...over,
});
const opts = (nowMs = 0, dt = 0.016): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt, nowMs, prev: new Map() });
const info = (kinds: string[], g = { shape: 'box' as const, majorRadius: 15, minorRadius: 10, height: 10 }): TemplateInfo => ({ kinds, geometry: g } as unknown as TemplateInfo);

/** A unit whose body part has one state per condition list given (the first is the default). */
const unitWithStates = (id: string, states: string[][]): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: {
    schema: 'gen.visual-states/1', id, warnings: [], shadow: { type: 'none', texture: null, size: [0, 0], offset: [0, 0] },
    parts: [{
      key: 'body', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, transitions: [], procedural: null, recoil: null, trackMarks: null,
      states: states.map((c, i) => ({ conditions: [c], model: `models/${id}${i}.glb`, animations: [], animationMode: 'loop', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [] })),
    }],
  } as unknown as VisualStatesV1,
});
const emptyUnit = (id: string): LoadedUnit => unitWithStates(id, [[]]);

describe('death rules (pure)', () => {
  it('classifies what a thing leaves by its kinds: structure over aircraft over infantry over vehicle', () => {
    expect(deathStyle(['selectable', 'structure'])).toBe('structure');
    expect(deathStyle(['aircraft', 'vehicle'])).toBe('aircraft');
    expect(deathStyle(['infantry', 'canAttack'])).toBe('body');
    expect(deathStyle(['vehicle'])).toBe('vehicle');
    expect(deathStyle(['projectile'])).toBe('none');
  });

  it('a body lies for the sink delay, sinks to a bit more than its height and is gone at the destruction delay (EA SlowDeath 3000 / 8000)', () => {
    expect(BODY_SINK_DELAY_MS).toBe(3000);
    expect(BODY_LIFE_MS).toBe(8000);
    expect(bodyAt(0)).toEqual({ sink: 0, alpha: 1 });
    expect(bodyAt(2999).sink).toBe(0);
    expect(bodyAt(5500).sink).toBeCloseTo(BODY_SINK_HEIGHTS / 2, 6);
    expect(bodyAt(6700).alpha).toBeCloseTo(1, 6); // the fade is the last 1.2 s
    expect(bodyAt(7400).alpha).toBeCloseTo(0.5, 6);
    expect(bodyAt(8000)).toEqual({ sink: BODY_SINK_HEIGHTS, alpha: 0 });
  });

  it('a collapsing structure stands for the wait, falls to low rubble (at most a third of its height) and spreads past its footprint', () => {
    expect(collapseAt(0)).toMatchObject({ sy: 1, sxz: 1, phase: 'wait' });
    expect(collapseAt(COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS / 2).phase).toBe('fall');
    const mid = collapseAt(COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS / 2);
    expect(mid.sy).toBeCloseTo(1 - (1 - RUBBLE_HEIGHT) * 0.25, 6); // accelerating: a quarter of the way down at half the time
    const end = collapseAt(COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS + 1);
    expect(end.sy).toBeCloseTo(RUBBLE_HEIGHT, 6);
    expect(end.sy).toBeLessThanOrEqual(1 / 3);
    expect(end.sxz).toBeGreaterThan(1);
    expect(end.phase).toBe('rubble');
    expect(collapseAt(74_999).alpha).toBeLessThan(0.01);
    expect(collapseAt(55_000).alpha).toBe(1);
  });

  it('a structure whose wreck is a real ruin falls as itself and is swapped for the ruin at its own size once the fall ends', () => {
    expect(ruinAt(0)).toMatchObject({ sy: 1, sxz: 1, ruin: false });
    const mid = ruinAt(COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS / 2);
    expect(mid.ruin).toBe(false);
    expect(mid.sy).toBeLessThan(1); // the live model is still squashing
    expect(ruinAt(COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS - 50).ruin).toBe(false);
    // the ruin is never squashed (it is modelled low): the scale is 1 from the swap, where the old wreck art was at the rubble height
    expect(ruinAt(COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS + 1)).toMatchObject({ sy: 1, sxz: 1, ruin: true, phase: 'rubble' });
    expect(ruinAt(74_999).alpha).toBeLessThan(0.01);
  });

  it('an aircraft killed at 150 units reaches the ground in about two seconds, nose down, tumbling, and keeps most of its forward speed', () => {
    const s = crashSeconds(150);
    expect(s).toBeGreaterThan(1.5);
    expect(s).toBeLessThan(2.5);
    expect(crashAt(0, 150, 100, 1).height).toBe(150);
    expect(crashAt(s / 2, 150, 100, 1).height).toBeCloseTo(150 * 0.75, 3);
    const hit = crashAt(s + 0.1, 150, 100, 1);
    expect(hit.landed).toBe(true);
    expect(hit.height).toBe(0);
    expect(hit.forward).toBeGreaterThan(100 * s * 0.7);
    expect(hit.pitch).toBeLessThan(-0.5);
    expect(Math.abs(hit.roll)).toBeGreaterThan(2);
  });

  it('a wreck is under a footprint when its circle reaches into the turned box, and not when it is beside it', () => {
    const c = { x: 0, y: 0 };
    expect(wreckUnderFootprint({ x: 5, y: 5 }, 20, c, 0, 30, 20)).toBe(true);
    expect(wreckUnderFootprint({ x: 200, y: 0 }, 20, c, 0, 30, 20)).toBe(false);
    // turned a quarter turn the box's long side points along y: a wreck 50 along y is under it, 50 along x is not
    expect(wreckUnderFootprint({ x: 0, y: 40 }, 10, c, Math.PI / 2, 40, 10)).toBe(true);
    expect(wreckUnderFootprint({ x: 40, y: 0 }, 10, c, Math.PI / 2, 40, 10)).toBe(false);
  });

  it('a body keeps its last conditions except firing and moving, and takes dying', () => {
    const last = pose(1, 'x', { conditions: bitSet(['firingA', 'moving', 'damaged']) });
    const w = corpseConditions(last, { dying: conditionBit('dying'), firing: [conditionBit('firingA'), conditionBit('firingB'), conditionBit('firingC')], moving: conditionBit('moving') });
    expect(hasBit(w, 'dying')).toBe(true);
    expect(hasBit(w, 'firingA')).toBe(false);
    expect(hasBit(w, 'moving')).toBe(false);
    expect(hasBit(w, 'damaged')).toBe(true);
  });
});

describe('site rules (pure)', () => {
  it('reveals nothing at 0 and everything at 100, never decreasing, and not a third of the model at 3%', () => {
    expect(revealFraction(0)).toBe(0);
    expect(revealFraction(100)).toBe(1);
    expect(revealFraction(3)).toBeLessThan(0.1);
    let prev = -1;
    for (let p = 0; p <= 100; p += 0.5) { const r = revealFraction(p); expect(r).toBeGreaterThanOrEqual(prev); prev = r; }
  });

  it('reveals in stages: it holds for the last part of each stage while the next floor is worked', () => {
    const stage = 100 / SITE_STAGES;
    const a = revealFraction(stage * 2 + stage * 0.8);
    const b = revealFraction(stage * 2 + stage * 0.99);
    expect(b - a).toBeLessThan(0.002);
    expect(revealFraction(stage * 3 + stage * 0.5)).toBeGreaterThan(b + 0.02);
  });

  const footprints: Footprint[] = [
    { halfX: 10, halfZ: 8, round: false }, { halfX: 40, halfZ: 25, round: false }, { halfX: 120, halfZ: 70, round: false }, { halfX: 30, halfZ: 30, round: true }, { halfX: 90, halfZ: 90, round: true },
  ];

  it('the scaffold works for any footprint: every post stands just outside the footprint, one per spacing, and it stays within the cap', () => {
    for (const fp of footprints) {
      const pad = scaffoldPad(fp);
      const boxes = scaffoldBoxes(fp, 60);
      expect(boxes.length, JSON.stringify(fp)).toBeGreaterThan(8);
      expect(boxes.length).toBeLessThanOrEqual(MAX_SCAFFOLD_BOXES + perimeter(fp, pad).length);
      const posts = boxes.filter((b) => b.kind === 'box');
      expect(posts.length).toBe(perimeter(fp, pad).length);
      for (const p of posts) {
        if (p.kind !== 'box') continue;
        const x = (p.min[0] + p.max[0]) / 2; const z = (p.min[2] + p.max[2]) / 2;
        // outside the footprint, within the pad (a round one is an ellipse)
        const inside = fp.round ? (x / fp.halfX) ** 2 + (z / fp.halfZ) ** 2 < 1 : Math.abs(x) < fp.halfX && Math.abs(z) < fp.halfZ;
        expect(inside, JSON.stringify(fp)).toBe(false);
        expect(Math.abs(x)).toBeLessThanOrEqual(fp.halfX + pad + 0.01);
        expect(Math.abs(z)).toBeLessThanOrEqual(fp.halfZ + pad + 0.01);
      }
    }
  });

  it('a bigger footprint has more posts, and a taller model more levels of rail', () => {
    const small = scaffoldBoxes(footprints[0]!, 30);
    const big = scaffoldBoxes(footprints[2]!, 30);
    expect(big.length).toBeGreaterThan(small.length * 2);
    const low = scaffoldBoxes(footprints[1]!, 24);
    const high = scaffoldBoxes(footprints[1]!, 90);
    expect(high.filter((b) => b.kind === 'beam').length).toBeGreaterThan(low.filter((b) => b.kind === 'beam').length);
    expect(levelHeight(6)).toBe(8);
    expect(levelHeight(600)).toBe(18);
  });

  it('mesh data is well formed: indices in range, a normal per vertex, the top of a slab faces up', () => {
    const m = boxesToMesh([...slabBoxes(footprints[1]!), ...scaffoldBoxes(footprints[1]!, 40)]);
    expect(m.positions.length % 3).toBe(0);
    expect(m.normals.length).toBe(m.positions.length);
    expect(m.colors.length / 4).toBe(m.positions.length / 3);
    for (const i of m.indices) expect(i).toBeLessThan(m.positions.length / 3);
    const one = boxesToMesh([{ kind: 'box', min: [0, 0, 0], max: [1, 1, 1], color: [1, 1, 1] }]);
    const up = one.normals.filter((_, i) => i % 3 === 1 && one.normals[i] === 1).length;
    expect(up).toBe(4);
    // a vertical beam's faces point away from its axis too
    const beam = boxesToMesh([{ kind: 'beam', a: [0, 0, 0], b: [0, 10, 0], t: 2, color: [1, 1, 1] }]);
    for (let f = 0; f < beam.positions.length / 12; f++) {
      const n = [beam.normals[f * 12]!, beam.normals[f * 12 + 1]!, beam.normals[f * 12 + 2]!];
      const cx = [0, 1, 2, 3].reduce((a, k) => a + beam.positions[f * 12 + k * 3]!, 0) / 4;
      const cz = [0, 1, 2, 3].reduce((a, k) => a + beam.positions[f * 12 + k * 3 + 2]!, 0) / 4;
      const cy = [0, 1, 2, 3].reduce((a, k) => a + beam.positions[f * 12 + k * 3 + 1]!, 0) / 4 - 5;
      expect(n[0]! * cx + n[1]! * cy + n[2]! * cz, `face ${f}`).toBeGreaterThan(0);
    }
  });

  it('edge points lie on the footprint edge and dust grows with the edge, capped', () => {
    for (const fp of footprints) for (let i = 0; i < 20; i++) {
      const [x, z] = edgePoint(fp, i / 20);
      if (fp.round) expect((x / fp.halfX) ** 2 + (z / fp.halfZ) ** 2).toBeCloseTo(1, 6);
      else expect(Math.max(Math.abs(x) - fp.halfX, Math.abs(z) - fp.halfZ)).toBeCloseTo(0, 6);
    }
    expect(siteDustRate(footprints[2]!)).toBeGreaterThan(siteDustRate(footprints[0]!));
    expect(siteDustRate({ halfX: 5000, halfZ: 5000, round: false })).toBe(14);
  });

  it('art with its own construction pictures is recognised, art without them is not', () => {
    const state = (c: string[][]): { conditions: string[][] } => ({ conditions: c });
    expect(hasConstructionArt([{ states: [state([[]]), state([['partiallyConstructed']])] }])).toBe(true);
    expect(hasConstructionArt([{ states: [state([[]]), state([['damaged'], ['reallyDamaged']])] }])).toBe(false);
    expect(hasConstructionArt([])).toBe(false);
  });
});

describe('damage rules (pure)', () => {
  it('the tier follows the bits, reallyDamaged winning', () => {
    expect(damageTier(bitSet([]))).toBe('none');
    expect(damageTier(bitSet(['damaged']))).toBe('damaged');
    expect(damageTier(bitSet(['damaged', 'reallyDamaged']))).toBe('really');
  });
  it('smoke at the first threshold; heavier smoke, flame and sparks at the second; infantry show nothing; a burning object burns', () => {
    const v = ['vehicle'];
    expect(damageRates('none', v, 20, false)).toEqual({ smoke: 0, fire: 0, sparks: 0, size: 0 });
    const d = damageRates('damaged', v, 20, false);
    const r = damageRates('really', v, 20, false);
    expect(d.smoke).toBeGreaterThan(0);
    expect(d.fire).toBe(0);
    expect(r.smoke).toBeGreaterThan(d.smoke);
    expect(r.fire).toBeGreaterThan(0);
    expect(r.sparks).toBeGreaterThan(0);
    expect(damageRates('really', ['infantry'], 20, false).smoke).toBe(0);
    expect(damageRates('none', v, 20, true).fire).toBeGreaterThan(0);
  });
});

describe('the unit layer: deaths, sites and damage', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 500, Vector3.Zero(), scene);
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const catalog = (): Map<string, TemplateInfo> => new Map([
    ['u.Warden', info(['infantry', 'selectable'], { shape: 'box', majorRadius: 6, minorRadius: 6, height: 8 })],
    ['u.Sabre', info(['vehicle', 'selectable'])],
    ['u.Flint', info(['aircraft', 'selectable'], { shape: 'box', majorRadius: 14, minorRadius: 8, height: 6 })],
    ['u.Foundry', info(['structure', 'selectable'], { shape: 'box', majorRadius: 40, minorRadius: 30, height: 30 })],
    ['u.Round', info(['structure', 'selectable'], { shape: 'cylinder', majorRadius: 25, minorRadius: 25, height: 40 })],
  ]);
  const make = (procedural = true): UnitLayer => {
    const layer = new UnitLayer(scene, catalog(), () => '#3366ff');
    layer.expectSkins = true;
    layer.procedural = procedural;
    layer.setSkin('u.Warden', new SkinTemplate(unitWithStates('u.Warden', [[], ['dying']]), scene, { scale: 1 }));
    layer.setSkin('u.Sabre', new SkinTemplate(emptyUnit('u.Sabre'), scene));
    layer.setSkin(UnitLayer.wreckKey('u.Sabre'), new SkinTemplate(emptyUnit('u.SabreWreck'), scene));
    layer.setSkin('u.Flint', new SkinTemplate(emptyUnit('u.Flint'), scene));
    layer.setSkin(UnitLayer.wreckKey('u.Flint'), new SkinTemplate(emptyUnit('u.FlintWreck'), scene));
    layer.setSkin('u.Foundry', new SkinTemplate(emptyUnit('u.Foundry'), scene));
    layer.setSkin(UnitLayer.wreckKey('u.Foundry'), new SkinTemplate(emptyUnit('u.FoundryWreck'), scene));
    layer.setSkin('u.Round', new SkinTemplate(emptyUnit('u.Round'), scene));
    return layer;
  };

  // A player report (2026-12-18, "Null units disappear and do not turn into wreckage"): the Null Directive's small walkers are infantry to the rules, so they were drawn falling as a body;
  // their art has no fall clip, so they stood still and sank from sight while the wreck they ship was never drawn.
  // A player report (2026-12-13, "How do I know if the airplanes have reloaded?"): pips over a selected aircraft of the viewer's own.
  describe('ammo pips', () => {
    const load = { remaining: 1, clipSize: 4, rearming: true };
    const names = (): string[] => scene.meshes.filter((m) => m.name.startsWith('ammo') && !m.isDisposed()).map((m) => m.name).sort();
    it('shows one full and three empty while selected, and takes them away when it is not', () => {
      const layer = make();
      const o = { ...opts(0), selected: new Set([1]), ammo: () => load };
      layer.sync([pose(1, 'u.Flint')], o);
      expect(names()).toEqual(['ammoEmpty1', 'ammoFull1']);
      layer.sync([pose(1, 'u.Flint')], { ...o, selected: new Set() });
      expect(names()).toEqual([]);
    });
    it('shows none over another player\'s aircraft', () => {
      const layer = make();
      layer.sync([pose(1, 'u.Flint', { owner: 2 })], { ...opts(0), selected: new Set([1]), ammo: () => load });
      expect(names()).toEqual([]);
    });
  });

  describe('machines counted as infantry', () => {
    const walker = (wreck: boolean): UnitLayer => {
      const c = catalog();
      c.set('u.Mite', info(['infantry', 'machine', 'selectable'], { shape: 'box', majorRadius: 6, minorRadius: 6, height: 8 }));
      const layer = new UnitLayer(scene, c, () => '#3366ff');
      layer.expectSkins = true;
      layer.procedural = true;
      layer.setSkin('u.Mite', new SkinTemplate(emptyUnit('u.Mite'), scene));
      if (wreck) layer.setSkin(UnitLayer.wreckKey('u.Mite'), new SkinTemplate(emptyUnit('u.MiteWreck'), scene));
      layer.sync([pose(1, 'u.Mite')], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([], opts(16));
      return layer;
    };
    const style = (l: UnitLayer): string => (l.deathLayer as unknown as { corpses: { style: string }[] }).corpses[0]!.style;

    it('one with wreck art leaves the wreck, which is still there after a body would be gone', () => {
      const layer = walker(true);
      expect(style(layer)).toBe('vehicle');
      layer.sync([], opts(20_000));
      expect(layer.wreckCount()).toBe(1);
    });

    it('one without wreck art (it has a fall clip) still falls as a body, and so does a soldier with wreck art', () => {
      expect(style(walker(false))).toBe('body');
      expect(deathStyle(['infantry'], true)).toBe('body');
    });
  });

  describe('infantry (root cause 3)', () => {
    it('a killed soldier leaves its body in the dying picture, which sinks and is gone after eight seconds; the sim object is long gone', () => {
      const layer = make();
      layer.sync([pose(1, 'u.Warden')], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([], opts(16)); // the sim removed it
      expect(layer.wreckCount()).toBe(1);
      const root = layer.deathLayer.rootOf(1)!;
      expect(root.position.x).toBeCloseTo(110, 3);
      const corpse = (layer.deathLayer as unknown as { corpses: { skin: { probe(): { shown: string[] } }; pose: Pose }[] }).corpses[0]!;
      expect(hasBit(corpse.pose.conditions, 'dying')).toBe(true);
      layer.sync([], opts(2000));
      expect(layer.wreckCount()).toBe(1);
      expect(root.position.y).toBe(0); // lying: not yet sinking
      expect(corpse.skin.probe().shown[0]).toBe('s1'); // the dying state (the second) is what the skin chose
      layer.sync([], opts(5500));
      expect(root.position.y).toBeLessThan(-3); // sinking
      layer.sync([], opts(8100));
      expect(layer.wreckCount()).toBe(0);
    });

    it('a soldier shot while firing falls in the dying picture, not the firing one', () => {
      const layer = make();
      const p = pose(1, 'u.Warden', { conditions: bitSet(['firingA', 'moving']) });
      layer.sync([p], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([], opts(16));
      const corpse = (layer.deathLayer as unknown as { corpses: { pose: Pose }[] }).corpses[0]!;
      expect(hasBit(corpse.pose.conditions, 'firingA')).toBe(false);
      expect(hasBit(corpse.pose.conditions, 'moving')).toBe(false);
    });

    it('none for a soldier who only went out of sight, one the sim already played dying (Zero Hour), or when the engine looks are off', () => {
      let layer = make();
      layer.sync([pose(1, 'u.Warden')], opts(0));
      layer.sync([], opts(16)); // vanished, no objectDied
      expect(layer.wreckCount()).toBe(0);
      layer = make();
      layer.sync([pose(1, 'u.Warden', { conditions: bitSet(['dying']) })], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([], opts(16));
      expect(layer.wreckCount()).toBe(0);
      layer = make(false);
      layer.sync([pose(1, 'u.Warden')], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([], opts(16));
      expect(layer.wreckCount()).toBe(0);
    });

    it('the body is made when the death event comes after the view went and the store has no pose for it (the live order of events)', () => {
      const layer = make();
      layer.sync([pose(1, 'u.Warden')], opts(0));
      layer.sync([], opts(10)); // the snapshot that removed it is drawn first
      expect(layer.wreckCount()).toBe(0);
      layer.noteDied(1, undefined, 20); // the store has dropped it: no pose comes with the event
      expect(layer.wreckCount()).toBe(1);
      expect(layer.deathLayer.rootOf(1)!.position.x).toBeCloseTo(110, 3);
    });

    it('the body is made when the death event comes after the view went', () => {
      const layer = make();
      const p = pose(1, 'u.Warden');
      layer.sync([p], opts(0));
      layer.sync([], opts(10));
      expect(layer.wreckCount()).toBe(0);
      layer.noteDied(1, p, 20);
      expect(layer.wreckCount()).toBe(1);
    });
  });

  describe('structures (root cause 6)', () => {
    const die = (layer: UnitLayer, id = 1, t = 'u.Foundry', over: Partial<Pose> = {}): void => {
      layer.sync([pose(id, t, over)], opts(0));
      layer.noteDied(id, undefined, 0);
      layer.sync([], opts(16));
    };

    const names = (): string[] => scene.transformNodes.map((n) => n.name);

    it('the building falls as itself (full height while it waits, squashing as it falls), then the ruin art stands in its place at its own size, then clears', () => {
      const layer = make();
      die(layer);
      const root = layer.deathLayer.rootOf(1)!;
      expect(root.scaling.y).toBe(1);
      expect(names().some((n) => n.startsWith('unit:collapse:u.Foundry#1'))).toBe(true); // the live art, not the wreck
      expect(names().some((n) => n.startsWith('unit:wreck:u.Foundry#1'))).toBe(false);
      layer.sync([], opts(16 + COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS / 2));
      expect(root.scaling.y).toBeLessThan(0.9);
      expect(names().some((n) => n.startsWith('unit:wreck:u.Foundry#1'))).toBe(false); // still the live model while it is falling
      layer.sync([], opts(16 + COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS + 100));
      expect(names().some((n) => n.startsWith('unit:wreck:u.Foundry#1'))).toBe(true); // the ruin took over
      expect(names().some((n) => n.startsWith('unit:collapse:u.Foundry#1'))).toBe(false); // and the live model is gone
      expect(root.scaling.y).toBe(1); // a ruin is not squashed: it is modelled low
      expect(root.scaling.x).toBe(1);
      layer.sync([], opts(16 + 74_900)); // the rubble lasts 75 s (hard-coded: a test phrased in the constant it pins cannot fail)
      expect(layer.wreckCount()).toBe(1);
      layer.sync([], opts(16 + 75_100));
      expect(layer.wreckCount()).toBe(0);
    });

    it('with the engine looks off (Zero Hour) the wreck art itself is squashed to rubble height, as before', () => {
      const layer = make(false);
      die(layer);
      const root = layer.deathLayer.rootOf(1)!;
      expect(names().some((n) => n.startsWith('unit:wreck:u.Foundry#1'))).toBe(true);
      layer.sync([], opts(16 + COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS + 100));
      expect(root.scaling.y).toBeCloseTo(RUBBLE_HEIGHT, 2);
    });

    it('the collapse raises dust', () => {
      const layer = make();
      die(layer);
      for (let t = 16; t < 3200; t += 16) layer.sync([], opts(t));
      expect(layer.puffs.countOf('dust')).toBeGreaterThan(5);
    });

    it('a structure placed over rubble clears it; one beside it leaves it', () => {
      const layer = make();
      die(layer, 1, 'u.Foundry'); // the wreck is at (110, 50)
      die(layer, 2, 'u.Foundry', { x: 600, y: 600 }); // another, far away
      expect(layer.wreckCount()).toBe(2);
      layer.sync([pose(3, 'u.Foundry', { x: 120, y: 60, construction: 5 })], opts(1000)); // a new site over the first wreck
      layer.sync([pose(3, 'u.Foundry', { x: 120, y: 60, construction: 6 })], opts(1000 + CLEAR_MS - 10));
      expect(layer.wreckCount()).toBe(2); // still sinking
      layer.sync([pose(3, 'u.Foundry', { x: 120, y: 60, construction: 7 })], opts(1000 + CLEAR_MS + 10));
      expect(layer.wreckCount()).toBe(1);
      expect(layer.deathLayer.rootOf(2)).not.toBeNull();
      expect(layer.deathLayer.rootOf(1)).toBeNull();
    });

    it('a vehicle that drives over a wreck does not clear it, and a finished structure that comes into view does not either', () => {
      const layer = make();
      die(layer, 1, 'u.Foundry');
      layer.sync([pose(5, 'u.Sabre', { x: 110, y: 50 }), pose(6, 'u.Foundry', { x: 110, y: 50 })], opts(1000));
      layer.sync([pose(5, 'u.Sabre', { x: 110, y: 50 }), pose(6, 'u.Foundry', { x: 110, y: 50 })], opts(3000));
      expect(layer.wreckCount()).toBe(1);
    });

    it('a vehicle wreck clears after its life and stays out of the way of nothing else', () => {
      const layer = make();
      die(layer, 1, 'u.Sabre');
      layer.sync([], opts(WRECK_LIFE_MS - 100));
      expect(layer.wreckCount()).toBe(1);
      layer.sync([], opts(WRECK_LIFE_MS + 100));
      expect(layer.wreckCount()).toBe(0);
    });
  });

  describe('aircraft (root cause 23)', () => {
    it('an aircraft killed in the air falls with its speed, burns and smokes, bursts on landing and lies as its wreck; one on the ground just leaves the wreck', () => {
      const layer = make();
      layer.sync([pose(1, 'u.Flint', { airborne: true, z: 150, x: 0, y: 0 }), pose(2, 'u.Flint', { airborne: true, z: 150, x: 0, y: 0 })], opts(0, 0.1));
      layer.sync([pose(1, 'u.Flint', { airborne: true, z: 150, x: 10, y: 0 }), pose(2, 'u.Flint', { airborne: true, z: 150, x: 10, y: 0 })], opts(100, 0.1)); // 100 units per second along x
      layer.noteDied(1, undefined, 100);
      layer.sync([], opts(116, 0.016));
      const root = layer.deathLayer.rootOf(1)!;
      for (let t = 50; t <= 900; t += 50) layer.sync([], opts(116 + t, 0.05));
      const mid = root.position.y;
      expect(mid).toBeLessThan(150);
      expect(mid).toBeGreaterThan(0);
      expect(root.position.x).toBeGreaterThan(10); // still moving on
      expect(root.rotation.x).toBeLessThan(0); // nose down
      expect(layer.puffs.countOf('smoke')).toBeGreaterThan(0); // the trail, before it has landed
      expect(layer.puffs.countOf('fire')).toBeGreaterThan(0);
      for (let t = 950; t < 3600; t += 50) layer.sync([], opts(116 + t, 0.05));
      expect(root.position.y).toBe(0);
      expect(layer.puffs.countOf('fire') + layer.puffs.countOf('smoke')).toBeGreaterThan(0);
      expect(layer.wreckCount()).toBe(1);
      expect(scene.transformNodes.some((n) => n.name.startsWith('unit:wreck:u.Flint#1'))).toBe(true); // the wreck art took over on landing
      expect(root.rotation.x).toBe(0); // the crashed hulk is modelled lying: no tilt of its own on top (it would lift out of the ground)
      expect(root.rotation.z).toBe(0);
      layer.sync([], opts(116 + 3600 + 33_000, 0.016));
      expect(layer.wreckCount()).toBe(0);
    });

    it('with the engine looks off an airborne death is the plain wreck where it died', () => {
      const layer = make(false);
      layer.sync([pose(1, 'u.Flint', { airborne: true, z: 150 })], opts(0));
      layer.noteDied(1, undefined, 0);
      layer.sync([], opts(16));
      expect(layer.wreckCount()).toBe(1);
      expect(layer.deathLayer.rootOf(1)!.position.y).toBe(150);
    });
  });

  describe('construction (root cause 5)', () => {
    const building = (pct: number, t = 'u.Foundry', over: Partial<Pose> = {}): Pose => pose(1, t, { construction: pct, ...over });

    it('a structure going up gets a foundation and a scaffold, a rim of hazard stripes, and is not lowered into the ground', () => {
      const layer = make();
      layer.sync([building(20)], opts(0));
      const names = scene.meshes.map((m) => m.name);
      expect(names).toContain('site1Slab');
      expect(names).toContain('site1Scaffold');
      expect(names).toContain('site1Deck');
      expect(layer.baseOf(1)!.y).toBe(0); // the clip reveals the model; it does not rise out of the ground
    });

    it('the model is clipped at the reveal line, and the line rises with the build', () => {
      const layer = make();
      layer.sync([building(10)], opts(0));
      const s = layer.skinOf(1)!;
      const m = new Mesh('part', scene);
      m.material = new StandardMaterial('partMat', scene);
      m.parent = s.skin.root;
      layer.sync([building(30)], opts(100));
      const plane = (m.material as StandardMaterial).clipPlane!;
      expect(plane).not.toBeNull();
      const at30 = -plane.d;
      layer.sync([building(80)], opts(200));
      expect(-(m.material as StandardMaterial).clipPlane!.d).toBeGreaterThan(at30);
      layer.sync([building(80)], opts(300));
      expect(-(m.material as StandardMaterial).clipPlane!.d).toBeLessThan(layer.baseOf(1)!.height + 60);
    });

    it('when it finishes the clip is lifted at once, a flash and dust play, and the scaffold comes down after its fade', () => {
      const layer = make();
      layer.sync([building(95)], opts(0));
      const m = new Mesh('part', scene);
      m.material = new StandardMaterial('partMat', scene);
      m.parent = layer.skinOf(1)!.skin.root;
      layer.sync([building(96)], opts(50));
      expect((m.material as StandardMaterial).clipPlane).not.toBeNull();
      layer.sync([building(-1)], opts(100)); // the sim marks it complete
      expect((m.material as StandardMaterial).clipPlane).toBeNull();
      expect(layer.puffs.countOf('flash')).toBe(1);
      expect(layer.puffs.countOf('dust')).toBeGreaterThan(5);
      expect(scene.meshes.some((x) => x.name === 'site1Scaffold')).toBe(true);
      layer.sync([building(-1)], opts(100 + SITE_FINISH_MS + 10));
      expect(scene.meshes.some((x) => x.name === 'site1Scaffold')).toBe(false);
      expect(scene.meshes.some((x) => x.name === 'site1Slab')).toBe(false);
    });

    it('the site is built from the footprint: a round footprint and a large one get theirs too', () => {
      const layer = make();
      layer.sync([pose(7, 'u.Round', { construction: 40 })], opts(0));
      const sc = scene.meshes.find((x) => x.name === 'site7Scaffold')!;
      const b = sc.getBoundingInfo().boundingBox;
      expect(b.maximum.x).toBeGreaterThan(25);
      expect(b.maximum.x).toBeLessThan(25 + 12);
      layer.sync([building(40)], opts(0));
      const big = scene.meshes.find((x) => x.name === 'site1Scaffold')!;
      expect(big.getBoundingInfo().boundingBox.maximum.x).toBeGreaterThan(40);
      expect(big.getBoundingInfo().boundingBox.maximum.z).toBeLessThan(30 + 12);
    });

    it('dust and sparks come off the working site', () => {
      const layer = make();
      for (let t = 0; t < 2000; t += 50) layer.sync([building(30)], opts(t, 0.05));
      expect(layer.puffs.countOf('dust')).toBeGreaterThan(3);
      expect(layer.puffs.countOf('spark')).toBeGreaterThan(0);
    });

    it('art with its own construction pictures is left as the original draws it: no site, and the rise stays', () => {
      const layer = make();
      layer.setSkin('u.Foundry', new SkinTemplate(unitWithStates('u.Foundry', [[], ['partiallyConstructed']]), scene));
      layer.sync([building(40)], opts(0));
      expect(scene.meshes.some((x) => x.name.startsWith('site1'))).toBe(false);
      expect(layer.baseOf(1)!.y).toBeCloseTo(-30 + 30 * 0.4, 6); // EA: lowered by -h + h * percent / 100
    });

    it('with the engine looks off (Zero Hour) a structure keeps the rise and gets no site', () => {
      const layer = make(false);
      layer.sync([building(40)], opts(0));
      expect(scene.meshes.some((x) => x.name.startsWith('site1'))).toBe(false);
      expect(layer.baseOf(1)!.y).toBeCloseTo(-30 + 30 * 0.4, 6);
    });

    it('a sold structure sinks as before and takes no site; a destroyed site is removed with its view', () => {
      const layer = make();
      layer.sync([building(40)], opts(0));
      layer.sync([building(40, 'u.Foundry', { conditions: bitSet(['sold']) })], opts(10));
      expect(scene.meshes.some((x) => x.name === 'site1Scaffold')).toBe(false);
      const l2 = make();
      l2.sync([building(40)], opts(0));
      l2.sync([], opts(10));
      expect(scene.meshes.some((x) => x.name === 'site1Scaffold')).toBe(false);
    });
  });

  describe('damage (root cause 20)', () => {
    const run = (p: Pose, procedural = true, seconds = 3): UnitLayer => {
      const layer = make(procedural);
      for (let t = 0; t < seconds * 1000; t += 50) layer.sync([p], opts(t, 0.05));
      return layer;
    };

    it('a vehicle at the first threshold smokes and does not burn', () => {
      const layer = run(pose(1, 'u.Sabre', { conditions: bitSet(['damaged']) }));
      expect(layer.puffs.countOf('smoke')).toBeGreaterThan(0);
      expect(layer.puffs.countOf('fire')).toBe(0);
    });

    it('at the second threshold it smokes more, burns and throws sparks', () => {
      const layer = run(pose(1, 'u.Sabre', { conditions: bitSet(['damaged', 'reallyDamaged']) }), true, 4);
      expect(layer.puffs.countOf('fire')).toBeGreaterThan(0);
      expect(layer.puffs.countOf('spark')).toBeGreaterThan(0);
      expect(layer.puffs.countOf('smoke')).toBeGreaterThan(run(pose(1, 'u.Sabre', { conditions: bitSet(['damaged']) }), true, 4).puffs.countOf('smoke'));
    });

    it('a healthy vehicle, an infantryman, a half-built structure and Zero Hour (engine looks off) show none', () => {
      expect(run(pose(1, 'u.Sabre')).puffs.count()).toBe(0);
      expect(run(pose(1, 'u.Warden', { conditions: bitSet(['damaged', 'reallyDamaged']) })).puffs.count()).toBe(0);
      expect(run(pose(1, 'u.Sabre', { conditions: bitSet(['damaged', 'reallyDamaged']) }), false).puffs.count()).toBe(0);
    });

    it('a structure smokes at the first threshold too', () => {
      const layer = run(pose(1, 'u.Foundry', { conditions: bitSet(['damaged']) }));
      expect(layer.puffs.countOf('smoke')).toBeGreaterThan(0);
    });
  });
});
