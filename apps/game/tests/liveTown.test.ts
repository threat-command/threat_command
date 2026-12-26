// The living town (apps/game/src/render/liveTown.ts): the lit-window pattern is a deterministic function of a building's uid with its share of dark, lit and mixed buildings, a traffic light
// cycles green, amber, red, a rotor turns about its hub, and the layer animates the parts the art contract names. Client render only: nothing here is in the sim.
import { Constants, NullEngine, PBRMaterial, RawTexture, Scene, TransformNode } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flatGrid } from '@threat-command/client/map/placement';
import { PropLayer } from '../src/render/propLayer';
import { StandInPropProvider } from '../src/render/propProvider';
import { PROP_TINT_GLSL, PropTintPlugin, windowGlow } from '../src/render/propTint';
import { LAMP_COLOURS, TRAFFIC, TRAFFIC_CYCLE, WINDOWED, lampColour, roleOfPartName, rotorAngle, signalAt, signalOffset, windowCode, windowLit, windowLook } from '../src/render/liveTown';

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown { return new Proxy({}, { get: () => () => undefined, set: () => true }); }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const uids = Array.from({ length: 4000 }, (_, i) => `o${i}`);

describe('lit windows: a deterministic pattern per building', () => {
  it('the same uid always gets the same look; different uids get different seeds', () => {
    expect(windowLook('o17')).toEqual(windowLook('o17'));
    expect(new Set(uids.map((u) => windowLook(u).seed)).size).toBeGreaterThan(2500);
  });

  it('about a fifth of the buildings are dark, a sixth fully lit, and the rest a mix', () => {
    const count = { dark: 0, lit: 0, mixed: 0 };
    for (const u of uids) count[windowLook(u).mode]++;
    expect(count.dark / uids.length).toBeGreaterThan(0.17);
    expect(count.dark / uids.length).toBeLessThan(0.23);
    expect(count.lit / uids.length).toBeGreaterThan(0.15);
    expect(count.lit / uids.length).toBeLessThan(0.21);
    expect(count.mixed / uids.length).toBeGreaterThan(0.55);
  });

  // a building's windows as the bake gives them: n ranks spread evenly over 0..1 (tools/skin-art/window_mask.py rank_bytes), each a whole window
  const ranks = (n: number): number[] => Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * 255) / 255);

  it('windows follow the mode: none of a dark building lit, every window of a lit one, about the share of a mixed one', () => {
    let mixedSeen = 0;
    for (const uid of uids.slice(0, 600)) {
      const look = windowLook(uid);
      for (const n of [6, 12, 40]) {
        const lit = ranks(n).filter((r) => windowLit(r, look)).length;
        if (look.mode === 'dark') expect(lit, uid).toBe(0);
        else if (look.mode === 'lit') expect(lit, uid).toBe(n);
        else {
          // the lit count is the share of the n windows, to within one window
          expect(Math.abs(lit - (look.share / 255) * n), `${uid} n=${n}`).toBeLessThanOrEqual(1.01);
          if (n === 40) mixedSeen++;
        }
      }
    }
    expect(mixedSeen).toBeGreaterThan(300);
  });

  it('a mixed building lights different windows from its neighbour, and the same ones every time', () => {
    const mixed = uids.map((u) => windowLook(u)).filter((l) => l.mode === 'mixed').slice(0, 2);
    const pattern = (l: (typeof mixed)[number]): string => ranks(24).map((r) => (windowLit(r, l) ? '1' : '0')).join('');
    expect(pattern(mixed[0]!)).toBe(pattern(mixed[0]!));
    expect(pattern(mixed[0]!)).not.toBe(pattern(mixed[1]!));
  });

  it('the code the shader reads carries seed and share exactly, and stays above the "no windows" alpha of 1', () => {
    for (const uid of ['o1', 'o2', 'o3999']) {
      const l = windowLook(uid);
      const code = windowCode(l) - 4;
      expect(code % 256).toBe(l.share);
      expect(Math.floor(code / 256)).toBe(l.seed);
      expect(Math.fround(windowCode(l))).toBe(windowCode(l));
    }
    expect(windowCode({ mode: 'dark', share: 0, seed: 0 })).toBeGreaterThan(3.5);
  });

  it('houses, shops and flats have windows; the landmarks, barns and warehouses keep their own look', () => {
    expect(WINDOWED.has('u2050.prop.TownHouse')).toBe(true);
    expect(WINDOWED.has('u2050.prop.CivBlock')).toBe(true);
    for (const n of ['Church', 'GrainElevator', 'WaterTower', 'GasStation', 'Barn', 'CivWarehouse']) expect(WINDOWED.has(`u2050.prop.${n}`), n).toBe(false);
  });
});

describe('the traffic light cycle', () => {
  it('green for 8 s, amber for 2 s, red for 10 s, then green again', () => {
    expect([0, 7.9].map((t) => signalAt(t, 0))).toEqual(['green', 'green']);
    expect([8, 9.9].map((t) => signalAt(t, 0))).toEqual(['amber', 'amber']);
    expect([10, 19.9].map((t) => signalAt(t, 0))).toEqual(['red', 'red']);
    expect(signalAt(20, 0)).toBe('green');
    expect(TRAFFIC).toEqual({ green: 8, amber: 2, red: 10 });
  });

  it('a light half a cycle behind is red exactly while the other is green or amber, and never are both green', () => {
    for (let t = 0; t < 60; t += 0.25) {
      const a = signalAt(t, 0); const b = signalAt(t, TRAFFIC_CYCLE / 2);
      expect(a === 'green' && b === 'green', `t=${t}`).toBe(false);
      if (a !== 'red') expect(b, `t=${t}`).toBe('red');
    }
  });

  it('exactly one lamp is at full strength at any time, the other two dim', () => {
    for (let t = 0; t < 40; t += 0.5) {
      const full = (['lamp_red', 'lamp_amber', 'lamp_green'] as const).filter((r) => lampColour(r, t, 0)[0] + lampColour(r, t, 0)[1] + lampColour(r, t, 0)[2] > 0.9 * (LAMP_COLOURS[r][0] + LAMP_COLOURS[r][1] + LAMP_COLOURS[r][2]));
      expect(full.length, `t=${t}`).toBe(1);
    }
    expect(lampColour('lamp_light', 5, 0)).toEqual(LAMP_COLOURS.lamp_light);
  });

  it('a light picks one of the two halves of the cycle from its uid', () => {
    const offsets = new Set(uids.slice(0, 200).map(signalOffset));
    expect([...offsets].sort()).toEqual([0, TRAFFIC_CYCLE / 2]);
  });
});

describe('rotors and part names', () => {
  it('a rotor turns at its rpm, with a phase of its own per uid', () => {
    const turn = rotorAngle(60, 'o5', 10) - rotorAngle(0, 'o5', 10);
    expect(turn / (Math.PI * 2)).toBeGreaterThan(8.4); // 10 rpm with the per-uid speed spread of 0.85 to 1.15
    expect(turn / (Math.PI * 2)).toBeLessThan(11.6);
    expect(rotorAngle(0, 'o5', 10)).not.toBeCloseTo(rotorAngle(0, 'o6', 10), 3);
  });

  it('the part names of the art contract are recognised, with or without the layer\'s index suffix', () => {
    expect(['rotor', 'rotor0', 'lamp_red', 'lamp_amber1', 'lamp_green', 'lamp_light3'].map(roleOfPartName)).toEqual(['rotor', 'rotor', 'lamp_red', 'lamp_amber', 'lamp_green', 'lamp_light']);
    expect(['BODY00', 'rotor_hub', 'lamp', 'mylamp_red'].map(roleOfPartName)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('the prop layer animates the named parts', () => {
  let engine: NullEngine; let scene: Scene; let root: TransformNode; let layer: PropLayer;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); root = new TransformNode('root', scene); layer = new PropLayer(scene, root, new StandInPropProvider()); });
  afterEach(() => { layer.dispose(); scene.dispose(); engine.dispose(); });

  // the instance buffers the layer hands the GPU: its own arrays, found by their mesh
  const buffer = (mesh: { name: string }, kind: string): Float32Array => {
    const parts = [...(layer as unknown as { groups: Map<string, { meshes: { mesh: { name: string }; matrices: Float32Array; colors: Float32Array }[] }> }).groups.values()].flatMap((g) => g.meshes);
    const p = parts.find((x) => x.mesh.name === mesh.name)!;
    return kind === 'matrix' ? p.matrices : p.colors;
  };
  const partOf = (suffix: string) => layer.meshes.find((m) => m.name.endsWith(suffix) && m.thinInstanceCount > 0)!;

  it('the signal lamps take the colour of the light\'s phase: the green one is bright at 3 s and dim at 9 s', () => {
    layer.build([{ template: 'u2050.prop.TrafficLight', x: 100, y: 100, angle: 0, uid: 'light-a' }], flatGrid(400, 400, 0));
    layer.cull(100, 100, 300);
    const off = signalOffset('light-a');
    const green = partOf('.lamp_green3'); const red = partOf('.lamp_red1');
    expect(green, 'a lamp_green part is drawn').toBeDefined();
    layer.animate(3 + off);
    expect(Array.from(buffer(green, 'color').slice(0, 3))).toEqual([LAMP_COLOURS.lamp_green[0], LAMP_COLOURS.lamp_green[1], LAMP_COLOURS.lamp_green[2]].map(Math.fround));
    layer.animate(9 + off);
    expect(buffer(green, 'color')[1]).toBeCloseTo(LAMP_COLOURS.lamp_green[1] * 0.1, 5);
    layer.animate(15 + off);
    expect(Array.from(buffer(red, 'color').slice(0, 3))).toEqual([...LAMP_COLOURS.lamp_red].map(Math.fround));
    expect(buffer(green, 'color')[1]).toBeCloseTo(LAMP_COLOURS.lamp_green[1] * 0.1, 5);
  });

  it('a rotor turns about its hub: the hub stays where it was, a blade tip moves on a circle of the same radius', () => {
    layer.build([{ template: 'u2050.prop.WindTurbine', x: 200, y: 150, angle: 0.4, uid: 'wt-1' }], flatGrid(400, 400, 0));
    layer.cull(200, 150, 300);
    const rotor = layer.meshes.find((m) => m.name.includes('.rotor') && m.thinInstanceCount > 0)!;
    expect(rotor, 'a rotor part is drawn').toBeDefined();
    const pos = rotor.getVerticesData('position')!; // the mesh's Z-up space
    // the hub (model: x 0, y 101.4, z 6; Z-up: x, -z, y) and a point of the first blade tip
    const hub: [number, number, number] = [0, -6, 130 * 0.78];
    const vs: [number, number, number][] = [];
    for (let i = 0; i < pos.length; i += 3) vs.push([pos[i]!, pos[i + 1]!, pos[i + 2]!]);
    const tip = vs.reduce((best, v) => (Math.hypot(v[0] - hub[0], v[2] - hub[2]) > Math.hypot(best[0] - hub[0], best[2] - hub[2]) ? v : best));
    const at = (m: Float32Array, p: readonly number[]): number[] => [p[0]! * m[0]! + p[1]! * m[4]! + p[2]! * m[8]! + m[12]!, p[0]! * m[1]! + p[1]! * m[5]! + p[2]! * m[9]! + m[13]!, p[0]! * m[2]! + p[1]! * m[6]! + p[2]! * m[10]! + m[14]!];
    layer.animate(0);
    const m0 = buffer(rotor, 'matrix').slice(0, 16);
    layer.animate(2.5);
    const m1 = buffer(rotor, 'matrix').slice(0, 16);
    expect(Array.from(m1)).not.toEqual(Array.from(m0));
    const h0 = at(m0, hub); const h1 = at(m1, hub);
    for (let k = 0; k < 3; k++) expect(h1[k]!, `hub ${k}`).toBeCloseTo(h0[k]!, 3);
    const t0 = at(m0, tip); const t1 = at(m1, tip);
    const r = (t: number[], h: number[]): number => Math.hypot(t[0]! - h[0]!, t[1]! - h[1]!, t[2]! - h[2]!);
    expect(r(t1, h1)).toBeCloseTo(r(t0, h0), 2);
    expect(Math.hypot(t1[0]! - t0[0]!, t1[1]! - t0[1]!, t1[2]! - t0[2]!)).toBeGreaterThan(5);
  });

  it('only the parts with a role are touched: a house never gets an animation buffer update', () => {
    layer.build([{ template: 'u2050.prop.TownHouse', x: 100, y: 100, angle: 0, uid: 'h1' }], flatGrid(400, 400, 0));
    layer.cull(100, 100, 300);
    const before = Array.from(buffer(layer.meshes.find((m) => m.thinInstanceCount > 0), 'matrix').slice(0, 16));
    layer.animate(12);
    expect(Array.from(buffer(layer.meshes.find((m) => m.thinInstanceCount > 0), 'matrix').slice(0, 16))).toEqual(before);
  });
});

describe('the tint plugin hands the fragment shader its code', () => {
  it('the injection points of the fragment shader are registered when the plugin is made (the manager asks while the base constructor runs)', () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    const mat = new PBRMaterial('m', scene);
    new PropTintPlugin(mat);
    const points = (mat.pluginManager as unknown as { _codeInjectionPoints: Record<string, Record<string, boolean>> })._codeInjectionPoints;
    expect(Object.keys(points['fragment'] ?? {}).sort()).toEqual(['CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION', 'CUSTOM_FRAGMENT_DEFINITIONS', 'CUSTOM_FRAGMENT_UPDATE_ALBEDO']);
    scene.dispose(); engine.dispose();
  });
});


describe('the window glow: only the baked mask lights a texel', () => {
  const warm = windowCode({ mode: 'lit', share: 255, seed: 100 });
  const dark = windowCode({ mode: 'dark', share: 0, seed: 100 });

  it('a texel the mask does not call glass gets exactly nothing, however dark and grey its paint (the old guess lit it)', () => {
    expect(windowGlow([0, 0.5, 0.5, 0.5], warm)).toEqual([0, 0, 0]);
    expect(windowGlow([0.003, 0.5, 0.9, 0.5], warm)).toEqual([0, 0, 0]);
  });

  it('a glass texel of a lit building glows, and of a dark building does not', () => {
    const g = windowGlow([1, 0.3, 0.8, 0.5], warm);
    expect(Math.min(...g)).toBeGreaterThan(0);
    expect(windowGlow([1, 0.3, 0.8, 0.5], dark)).toEqual([0, 0, 0]);
  });

  it('the glow is brighter towards the top of the window, darker at its frame and (curtains) at the sides of some', () => {
    const lum = (m: [number, number, number, number]): number => windowGlow(m, warm).reduce((a, b) => a + b, 0);
    expect(lum([1, 0.3, 0.9, 0.5])).toBeGreaterThan(lum([1, 0.3, 0.3, 0.5]));
    expect(lum([1, 0.3, 0.5, 0.5])).toBeGreaterThan(lum([1, 0.3, 0.5, 0.01]));
    const withCurtains = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].filter((g) => lum([1, g, 0.5, 0.5]) > 1.2 * lum([1, g, 0.5, 0.2]));
    expect(withCurtains.length).toBeGreaterThan(0);
    expect(withCurtains.length).toBeLessThan(7);
  });

  it('every lit window is the same warm yellow (solar.io 12/06): no white or blue rooms, only the brightness varies', () => {
    for (let i = 0; i < 200; i++) {
      const g = windowGlow([1, (i + 0.5) / 200, 0.5, 0.5], windowCode({ mode: 'lit', share: 255, seed: i }));
      expect(g[0]).toBeGreaterThan(0);
      expect(g[1] / g[0]).toBeCloseTo(0.6 / 1.05, 6);
      expect(g[2] / g[0]).toBeCloseTo(0.2 / 1.05, 6);
    }
  });

  it('a hand-computed texel: rank 0.5, seed 100, the middle of the window', () => {
    // h = fract(0.5 * 97.3 + 100 * 0.37) = fract(85.65) = 0.65 (warm); bright 0.75 + 0.5 * fract(0.65 * 13.7) = 0.75 + 0.5 * 0.905 = 1.2025; gradient 0.55 + 0.45 * 0.5 = 0.775;
    // edge = 0.5 so frame 1; fract(0.65 * 7.77) = 0.0505 < 0.5 (curtains) but min(a, 1 - a) = 0.5 >= 0.28 so none; k = 1.2025 * 0.775 = 0.93194
    const g = windowGlow([1, 0.5, 0.5, 0.5], warm);
    expect(g[0]).toBeCloseTo(1.05 * 0.93194, 4);
    expect(g[1]).toBeCloseTo(0.6 * 0.93194, 4);
    expect(g[2]).toBeCloseTo(0.2 * 0.93194, 4);
  });

  it('the fragment shader samples the mask at the albedo UVs only when the page has one, and never guesses glass from the albedo', () => {
    expect(PROP_TINT_GLSL.fragmentEmissive).toContain('propWinSampler');
    expect(PROP_TINT_GLSL.fragmentEmissive).toContain('vAlbedoUV');
    expect(PROP_TINT_GLSL.fragmentEmissive).not.toContain('surfaceAlbedo');
    expect(PROP_TINT_GLSL.fragmentEmissive).toContain('GEN_PROP_WINDOWS');
  });

  it('the plugin switches the windows define on with a mask and off without', () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    const mat = new PBRMaterial('m', scene);
    const plugin = new PropTintPlugin(mat);
    const defines: Record<string, unknown> = {};
    plugin.prepareDefines(defines);
    expect(defines['GEN_PROP_WINDOWS']).toBe(false);
    plugin.setWindowMask(new RawTexture(new Uint8Array(16), 2, 2, Constants.TEXTUREFORMAT_RGBA, scene));
    plugin.prepareDefines(defines);
    expect(defines['GEN_PROP_WINDOWS']).toBe(true);
    scene.dispose(); engine.dispose();
  });
});
