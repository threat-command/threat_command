// The 2050 veteran marker (solar.io, 2026-12-14: Battle flag for Kiln and Fray, Plates for Argent and Null Directive; the rule is packages/client/src/render/overlayRules.ts
// `vetMarkerFor`): which picture each faction and rank wears, its size, where it sits on the health bar, and that the unit layer draws it only where the bar shows, never for a
// rank of none, never for a neutral object, and leaves Zero Hour's chevrons alone.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ArcRotateCamera, NullEngine, Scene, Vector3, type AbstractMesh } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vetMarkerDensity, vetMarkerFile, vetMarkerFor, vetMarkerPlace } from '@threat-command/client/render/overlayRules';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { vetMarkerUrl } from '../src/render/vetMarkerArt';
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

const FACTIONS = {
  'u2050.FactionKiln': { art: 'kiln', sizes: [[20, 22], [32, 22], [47, 22]] },
  'u2050.FactionFray': { art: 'fray', sizes: [[19, 22], [30, 22], [42, 22]] },
  'u2050.FactionArgent': { art: 'argent', sizes: [[10, 15], [15, 15], [21, 15]] },
  'u2050.FactionNullDirective': { art: 'null-directive', sizes: [[14, 15], [19, 15], [23, 15]] },
} as const;
const RANKS = ['veteran', 'elite', 'heroic'] as const;

describe('vetMarkerFor: the picture each faction and rank wears', () => {
  it.each(Object.entries(FACTIONS))('%s', (faction, want) => {
    RANKS.forEach((veterancy, i) => {
      const [w, h] = want.sizes[i] as readonly [number, number];
      expect(vetMarkerFor(faction, veterancy)).toEqual({ art: want.art, rank: i + 1, w, h });
    });
  });

  it('Kiln and Fray fly the Battle flag, Argent and Null Directive wear the Plates (the approved markers.json sizes: flags 22 px tall, plates 15)', () => {
    expect(vetMarkerFile(vetMarkerFor('u2050.FactionKiln', 'heroic')!, 1)).toBe('kiln-rank3.png');
    expect(vetMarkerFile(vetMarkerFor('u2050.FactionFray', 'veteran')!, 2)).toBe('fray-rank1@2x.png');
    expect(vetMarkerFile(vetMarkerFor('u2050.FactionArgent', 'elite')!, 3)).toBe('argent-rank2@3x.png');
    expect(vetMarkerFile(vetMarkerFor('u2050.FactionNullDirective', 'heroic')!, 2)).toBe('null-directive-rank3@2x.png');
  });

  it('no rank, a neutral maker, or no maker at all (Zero Hour) wears nothing', () => {
    for (const f of Object.keys(FACTIONS)) expect(vetMarkerFor(f, 'regular')).toBeNull();
    expect(vetMarkerFor('u2050.Neutral', 'heroic')).toBeNull();
    expect(vetMarkerFor(undefined, 'heroic')).toBeNull();
  });

  it("every unit of Argent's three generals is made by Argent, so it wears the Plates", () => {
    const objects = JSON.parse(readFileSync(join(__dirname, '../../../content/packs/u2050-rules/rules/objects.json'), 'utf8')) as { entries: { id: string; faction?: string; general?: string | null }[] };
    // generals-fray F11: Fray has generals too (their units are Fray's), so this reads Argent's three only
    const generals = objects.entries.filter((o) => typeof o.general === 'string' && o.faction === 'u2050.FactionArgent');
    expect(new Set(generals.map((o) => o.general))).toEqual(new Set(['u2050.GeneralSkyward', 'u2050.GeneralHardlight', 'u2050.GeneralNetrunner']));
    for (const o of generals) expect(vetMarkerFor(o.faction, 'veteran')?.art, o.id).toBe('argent');
  });

  it("every unit of the Null Directive's generals is made by the Null Directive, so it wears the Plates", () => {
    const objects = JSON.parse(readFileSync(join(__dirname, '../../../content/packs/u2050-rules/rules/objects.json'), 'utf8')) as { entries: { id: string; faction?: string; general?: string | null }[] };
    const generals = objects.entries.filter((o) => typeof o.general === 'string' && o.faction === 'u2050.FactionNullDirective');
    expect(new Set(generals.map((o) => o.general))).toEqual(new Set(['u2050.GeneralColossus', 'u2050.GeneralGrid', 'u2050.GeneralSwarm']));
    for (const o of generals) expect(vetMarkerFor(o.faction, 'veteran')?.art, o.id).toBe('null-directive');
  });

  it('every picture is in the build at 1x, 2x and 3x', () => {
    for (const { art } of Object.values(FACTIONS)) for (const rank of [1, 2, 3] as const) for (const d of [1, 2, 3] as const) expect(vetMarkerUrl({ art, rank }, d), `${art} ${rank} @${d}`).not.toBeNull();
  });

  it('the density follows the render pixels per CSS pixel', () => {
    expect([vetMarkerDensity(1), vetMarkerDensity(2), vetMarkerDensity(3), vetMarkerDensity(1.25), vetMarkerDensity(1.75), vetMarkerDensity(4), vetMarkerDensity(0)]).toEqual([1, 2, 3, 1, 2, 3, 1]);
  });

  it('sits with its left edge one CSS pixel right of the bar end and its centre on the bar centre', () => {
    // a 40 world unit back plane at 0.5 world units per CSS pixel; a 20 px flag: 20 + 0.5 + 5 = 25.5 along, 0 up
    expect(vetMarkerPlace(40, 20, 0.5)).toEqual({ along: 25.5, up: 0 });
    const p = vetMarkerPlace(30, 47, 2);
    expect(p.along - (47 / 2) * 2).toBe(30 / 2 + 2); // left edge: bar end plus one pixel
  });
});

const pose = (id: number, template: string, over: Partial<Pose> = {}): Pose => ({
  id, template, owner: 1, x: id * 60, y: 0, z: 0, yaw: 0.7, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, ...over,
});
const opts = (selected: number[]): SyncOptions => ({ selected: new Set(selected), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });
const base: TemplateInfo = { id: 'x', kinds: ['vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 }, garrisonMax: 0, stealth: false } as TemplateInfo;
const templ = (id: string, veteranFaction?: string): [string, TemplateInfo] => [id, { ...base, id, ...(veteranFaction === undefined ? {} : { veteranFaction }) }];

describe('the veteran marker in the unit layer', () => {
  let engine: NullEngine;
  let scene: Scene;
  let layer: UnitLayer;
  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0.4, 1, 500, Vector3.Zero(), scene);
    layer = new UnitLayer(scene, new Map([
      templ('u2050.Anvil', 'u2050.FactionKiln'), templ('u2050.Rig', 'u2050.FactionFray'), templ('u2050.Sabre', 'u2050.FactionArgent'), templ('u2050.Husk', 'u2050.FactionNullDirective'),
      templ('u2050.Cannon', 'u2050.Neutral'), templ('zh.Tank'),
    ]), () => '#3366ff');
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const mesh = (name: string): AbstractMesh | undefined => scene.meshes.find((m) => m.name === name);
  const shown = (name: string): boolean => mesh(name)?.isEnabled() ?? false;
  const UNITS = [[1, 'u2050.Anvil', 'kiln'], [2, 'u2050.Rig', 'fray'], [3, 'u2050.Sabre', 'argent'], [4, 'u2050.Husk', 'null-directive']] as const;

  it('each faction wears its own picture at ranks 1, 2 and 3 while its bar shows, for an enemy too', () => {
    RANKS.forEach((veterancy, i) => {
      layer.sync(UNITS.map(([id, t]) => pose(id, t, { veterancy, owner: id === 4 ? 2 : 1 })), opts([1, 2, 3, 4]));
      for (const [id, , art] of UNITS) {
        expect(shown(`vet${id}`), `${art} ${veterancy}`).toBe(true);
        expect(mesh(`vet${id}`)?.material?.name).toBe(`vetMark-${art}-rank${i + 1}.png`);
        expect(mesh(`chev${id}`)).toBeUndefined(); // 2050 objects never get the chevrons
      }
    });
  });

  it('none for a rank of none, none without the bar, none for a ghost, the dead or a neutral object', () => {
    layer.sync([pose(1, 'u2050.Anvil')], opts([1]));
    expect(mesh('vet1')).toBeUndefined();
    layer.sync([pose(1, 'u2050.Anvil', { veterancy: 'elite' })], opts([]));
    expect(shown('vet1')).toBe(false); // whole, not selected: no bar, no marker
    layer.sync([pose(1, 'u2050.Anvil', { veterancy: 'elite', health: 0.5 })], opts([]));
    expect(shown('vet1')).toBe(true); // own and hurt: the bar is up
    layer.sync([pose(1, 'u2050.Anvil', { veterancy: 'elite' })], opts([]));
    expect(shown('vet1')).toBe(false);
    layer.sync([pose(1, 'u2050.Anvil', { veterancy: 'elite', ghost: true })], opts([1]));
    expect(shown('vet1')).toBe(false);
    layer.sync([pose(5, 'u2050.Cannon', { veterancy: 'heroic' })], opts([5]));
    expect(mesh('vet5')).toBeUndefined();
    expect(mesh('chev5')).toBeUndefined();
  });

  it('Zero Hour keeps its chevrons and gets no marker', () => {
    layer.sync([pose(6, 'zh.Tank', { veterancy: 'veteran' })], opts([6]));
    expect(shown('chev6')).toBe(true);
    expect(mesh('vet6')).toBeUndefined();
  });

  it('a 2x screen draws the 2x picture', () => {
    vi.spyOn(engine, 'getHardwareScalingLevel').mockReturnValue(0.5); // two render pixels per CSS pixel
    layer.sync([pose(3, 'u2050.Sabre', { veterancy: 'heroic' })], opts([3]));
    expect(mesh('vet3')?.material?.name).toBe('vetMark-argent-rank3@2x.png');
  });

  it('on screen: left edge one pixel right of the bar end, centre on the bar centre, whichever way the unit faces', () => {
    layer.sync([pose(1, 'u2050.Anvil', { veterancy: 'heroic', yaw: 2.1 })], opts([1]));
    const cam = scene.activeCamera!;
    const right = cam.getDirection(Vector3.Right());
    const up = cam.getDirection(Vector3.Up());
    const bar = mesh('bar1')!;
    const mark = mesh('vet1')!;
    for (const m of [bar, mark]) m.computeWorldMatrix(true);
    const d = mark.getAbsolutePosition().subtract(bar.getAbsolutePosition());
    const k = mark.parent!.absoluteScaling;
    // the planes are billboards: their own width runs along the camera's right, their height along its up
    const barHalfW = bar.getBoundingInfo().boundingBox.extendSize.x * bar.scaling.x * k.x;
    const markHalfW = mark.getBoundingInfo().boundingBox.extendSize.x * mark.scaling.x * k.x;
    const wpp = (mark.getBoundingInfo().boundingBox.extendSize.y * 2 * mark.scaling.y * k.y) / 22; // the flag is 22 CSS px tall
    expect(Vector3.Dot(d, up)).toBeCloseTo(0, 6);
    expect(Vector3.Dot(d, right) - markHalfW - barHalfW).toBeCloseTo(wpp, 4);
    expect(markHalfW * 2 / wpp).toBeCloseTo(47, 3); // a heroic Kiln flag is 47 px wide
  });
});
