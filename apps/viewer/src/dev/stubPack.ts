// The in-code stub pack (milestone-1.md WP-C phase 1): a synthetic 2-part unit that exercises
// every viewer feature before the real importer exists. No game data; everything is generated.
//
//  Part ModuleTag_01 "tank": box hull with pivots ROOT -> TURRET -> BARREL, 3 states:
//     0 default (loops the turret clip), 1 reallyDamaged (swaps the model), 2 upgrade (hides BARREL)
//  Part ModuleTag_02 "gunner": skinned model attached to bone TURRET of the tank.
//     State 1 'rubble' points at a model that is NOT in the pack (placeholder path).
//  The clip rotates TURRET and toggles BARREL|meshes visibility (scale 0/1, STEP), as the
//  converter will write real W3D visibility tracks.
//  Second unit stub.NoModelUnit has a single part whose model is missing.
import {
  MemoryPackSource, sortedRecord, stableJson,
  type SkinBindingsV0, type UnitsFileV0, type VisualPartV0, type VisualStatesV0, type VisualStateV0,
} from '@threat-command/packs';
import { boxGeometry, encodePngRgba, GlbWriter } from '@threat-command/client/dev/glbPack';

export const STUB_UNIT_ID = 'stub.TestTank';
export const STUB_MISSING_UNIT_ID = 'stub.NoModelUnit';
export const STUB_CLIP = 'stubtank.turretspin';

const S = Math.SQRT1_2;
/** Z-up (W3D) -> Y-up (glTF): rotate -90 degrees about X. Every model/anim glb has this root. */
const Z_UP_TO_Y_UP = [-S, 0, 0, S];

function decalPng(): Uint8Array {
  // 16x16, light grey with a dark-red "F" at top-left: asymmetric on purpose so a flipped or
  // mirrored texture is visible (milestone-1.md risk "UV V-flip").
  const w = 16, h = 16;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const border = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    const glyph = (x >= 3 && x <= 5 && y >= 3 && y <= 12) || (x >= 3 && x <= 10 && y >= 3 && y <= 5) || (x >= 3 && x <= 8 && y >= 7 && y <= 8);
    const [r, g, b] = border ? [60, 60, 60] : glyph ? [150, 20, 20] : [215, 215, 215];
    px.set([r, g, b, 255], (y * w + x) * 4);
  }
  return encodePngRgba(w, h, px);
}

type Geo = ReturnType<typeof boxGeometry>;

function addRigidMesh(w: GlbWriter, name: string, geo: Geo, material: number, parent: number): number {
  const mesh = (w.json.meshes as unknown[]).push({
    name,
    primitives: [{
      attributes: {
        POSITION: w.accessor(geo.positions, 'VEC3', 'vertex', true),
        NORMAL: w.accessor(geo.normals, 'VEC3', 'vertex'),
        TEXCOORD_0: w.accessor(geo.uvs, 'VEC2', 'vertex'),
      },
      indices: w.accessor(geo.indices, 'SCALAR', 'index'),
      material,
    }],
  }) - 1;
  return w.node({ name, mesh }, parent);
}

function tankGlb(key: string, damaged: boolean): Uint8Array {
  const w = new GlbWriter();
  const up = key.toUpperCase();
  w.json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  w.json.images = [{ uri: '../textures/stubdecal.png' }];
  w.json.textures = [{ source: 0, sampler: 0 }];
  const mat = (name: string, rgb: [number, number, number], textured: boolean, extras?: object): number => {
    const m: Record<string, unknown> = {
      name,
      pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 1, ...(textured ? { baseColorTexture: { index: 0 } } : {}) },
    };
    if (extras) m.extras = extras;
    return (w.json.materials as unknown[]).push(m) - 1;
  };
  const k = damaged ? 0.45 : 1;
  const hullMat = mat('hull', [0.35 * k, 0.6 * k, 0.35 * k], true, { gen: { teamColor: 'mesh' } });
  const turretMat = mat('turret', [0.5 * k, 0.55 * k, 0.5 * k], false);
  const barrelMat = mat('barrel', [0.2 * k, 0.2 * k, 0.22 * k], false);

  const root = w.node({ name: key, rotation: Z_UP_TO_Y_UP }, null);
  const hullH = damaged ? 0.8 : 1.2;
  const pivot = (name: string, parent: number, t: [number, number, number]): number =>
    w.node({ name, translation: t }, parent);
  const group = (pivotName: string, parent: number): number => w.node({ name: `${pivotName}|meshes` }, parent);

  const pRoot = pivot('ROOT', root, [0, 0, 0]);
  const pTurret = pivot('TURRET', pRoot, [0, 0, hullH + 0.1]);
  const pBarrel = pivot('BARREL', pTurret, [0, 1.1, 0.4]);
  addRigidMesh(w, `${up}.HULL`, boxGeometry(3, 5, hullH, 0, 0, 0.1 + hullH / 2), hullMat, group('ROOT', pRoot));
  addRigidMesh(w, `${up}.TURRET`, boxGeometry(2, 2.2, 0.8, 0, 0, 0.4), turretMat, group('TURRET', pTurret));
  addRigidMesh(w, `${up}.BARREL`, boxGeometry(0.35, 3, 0.35, 0, 1.5, 0), barrelMat, group('BARREL', pBarrel));
  return w.toGlb();
}

function gunnerGlb(): Uint8Array {
  const w = new GlbWriter();
  (w.json.materials as unknown[]).push({ name: 'skin', pbrMetallicRoughness: { baseColorFactor: [0.85, 0.65, 0.4, 1], metallicFactor: 0, roughnessFactor: 1 } });
  const root = w.node({ name: 'stubgunner', rotation: Z_UP_TO_Y_UP }, null);
  const gRoot = w.node({ name: 'GROOT', translation: [0, 0, 0] }, root);
  // Off the turret axis (y = -0.9) so its world position orbits when the turret yaws.
  const gTorso = w.node({ name: 'GTORSO', translation: [0, -0.9, 1.2] }, gRoot);
  // Skin vertices are stored in bind-pose model space: legs on GROOT, torso on GTORSO.
  const legs = boxGeometry(0.5, 0.5, 0.4, 0, -0.9, 1.0);
  const torso = boxGeometry(0.6, 0.5, 0.5, 0, -0.9, 1.45);
  const cat = <T extends Float32Array | Uint16Array>(a: T, b: T, ctor: new (n: number) => T): T => { const o = new ctor(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; };
  const positions = cat(legs.positions, torso.positions, Float32Array);
  const normals = cat(legs.normals, torso.normals, Float32Array);
  const idx = new Uint16Array(legs.indices.length + torso.indices.length);
  idx.set(legs.indices, 0);
  const off = legs.positions.length / 3;
  torso.indices.forEach((v, i) => { idx[legs.indices.length + i] = v + off; });
  const verts = positions.length / 3;
  const joints = new Uint16Array(verts * 4);
  const weights = new Float32Array(verts * 4);
  for (let v = 0; v < verts; v++) { joints[v * 4] = v < off ? 0 : 1; weights[v * 4] = 1; }
  // Inverse bind matrices (column-major): translations only, IBM = translate(-bindWorld).
  const ibm = new Float32Array(32);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.9, -1.2, 1], 16);
  const mesh = (w.json.meshes as unknown[]).push({
    name: 'STUBGUNNER.BODY',
    primitives: [{
      attributes: {
        POSITION: w.accessor(positions, 'VEC3', 'vertex', true),
        NORMAL: w.accessor(normals, 'VEC3', 'vertex'),
        JOINTS_0: w.accessor(joints, 'VEC4' as const, 'vertex'),
        WEIGHTS_0: w.accessor(weights, 'VEC4', 'vertex'),
      },
      indices: w.accessor(idx, 'SCALAR', 'index'),
      material: 0,
    }],
  }) - 1;
  w.json.skins = [{ name: 'STUBGUNNER_SKL', joints: [gRoot, gTorso], inverseBindMatrices: w.accessor(ibm, 'MAT4'), skeleton: gRoot }];
  w.node({ name: 'STUBGUNNER.BODY', mesh, skin: 0 }, root);
  return w.toGlb();
}

function clipGlb(): Uint8Array {
  const w = new GlbWriter();
  const root = w.node({ name: STUB_CLIP, rotation: Z_UP_TO_Y_UP }, null);
  const pRoot = w.node({ name: 'ROOT', translation: [0, 0, 0] }, root);
  const pTurret = w.node({ name: 'TURRET', translation: [0, 0, 1.3] }, pRoot);
  const pBarrel = w.node({ name: 'BARREL', translation: [0, 1.1, 0.4] }, pTurret);
  const bGroup = w.node({ name: 'BARREL|meshes' }, pBarrel);
  // 2 s at 30 fps: a full turn about Z in 90-degree keys, barrel hidden between 1.0 s and 1.5 s.
  const rotTimes = new Float32Array([0, 0.5, 1, 1.5, 2]);
  const rot = new Float32Array([0, 0, 0, 1, 0, 0, S, S, 0, 0, 1, 0, 0, 0, S, -S, 0, 0, 0, -1]);
  const visTimes = new Float32Array([0, 1, 1.5, 2]);
  const vis = new Float32Array([1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
  w.json.animations = [{
    name: STUB_CLIP,
    samplers: [
      { input: w.accessor(rotTimes, 'SCALAR', undefined, true), output: w.accessor(rot, 'VEC4'), interpolation: 'LINEAR' },
      { input: w.accessor(visTimes, 'SCALAR', undefined, true), output: w.accessor(vis, 'VEC3'), interpolation: 'STEP' },
    ],
    channels: [
      { sampler: 0, target: { node: pTurret, path: 'rotation' } },
      { sampler: 1, target: { node: bGroup, path: 'scale' } },
    ],
  }];
  return w.toGlb();
}

// ── visual states ────────────────────────────────────────────────────────────

const clip = (): VisualStateV0['animations'] => [{ asset: 'anims/stubtank_turret.glb', clip: STUB_CLIP, idle: false, distanceCovered: 0 }];
const baseState = (over: Partial<VisualStateV0>): VisualStateV0 => ({
  conditions: [[]], model: null, animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1],
  hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [], ...over,
});
const turret: VisualStateV0['turrets'] = [{ slot: 'main', yawNode: 'TURRET', pitchNode: 'BARREL', artYawDeg: 0, artPitchDeg: 0 }];

function testTankStates(): VisualStatesV0 {
  const tank: VisualPartV0 = {
    key: 'ModuleTag_01', renderer: 'model', note: 'stub tank', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0,
    states: [
      baseState({ model: 'models/stubtank.glb', animations: clip(), animationMode: 'loop', turrets: turret }),
      baseState({ conditions: [['reallyDamaged']], model: 'models/stubtank_d.glb', turrets: turret }),
      baseState({ conditions: [['weaponsetPlayerUpgrade']], model: 'models/stubtank.glb', animations: clip(), animationMode: 'loop', hiddenNodes: ['STUBTANK.BARREL'], turrets: turret }),
    ],
    transitions: [],
  };
  const gunner: VisualPartV0 = {
    key: 'ModuleTag_02', renderer: 'model', note: 'skinned gunner attached to the turret bone', attachTo: { part: 'ModuleTag_01', bone: 'TURRET' },
    teamColor: false, ignoreConditions: [], defaultState: 0,
    states: [
      baseState({ model: 'models/stubgunner.glb' }),
      baseState({ conditions: [['rubble']], model: 'models/stubgunner_missing.glb' }),
    ],
    transitions: [],
  };
  return { schema: 'gen.visual-states/0', id: STUB_UNIT_ID, parts: [tank, gunner], warnings: ['missing-model:stubgunner_missing (used by state "rubble")'] };
}

function noModelStates(): VisualStatesV0 {
  return {
    schema: 'gen.visual-states/0', id: STUB_MISSING_UNIT_ID, warnings: ['missing-model:nothing'],
    parts: [{
      key: 'ModuleTag_01', renderer: 'model', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0,
      states: [baseState({ model: 'models/nothing.glb' })], transitions: [],
    }],
  };
}

export interface StubPack { units: UnitsFileV0; bindings: SkinBindingsV0; skin: MemoryPackSource }

/** Builds the stub pack. Deterministic: two calls give identical bytes. */
export function buildStubPack(): StubPack {
  const units: UnitsFileV0 = {
    schema: 'gen.units/0',
    factions: [{ id: 'stub.FactionStub', label: 'Stub pack', faction: 'stub', isBase: true, playable: false }],
    units: [
      { id: STUB_UNIT_ID, label: 'Test Tank (2 parts)', faction: 'stub', general: 'stub.FactionStub', category: 'vehicle', kinds: ['vehicle'], variations: [] },
      { id: STUB_MISSING_UNIT_ID, label: 'Missing Model Unit', faction: 'stub', general: 'stub.FactionStub', category: 'other', kinds: [], variations: [] },
    ],
  };
  const vsPath = (id: string): string => `visual-states/${id}.json`;
  const bindings: SkinBindingsV0 = {
    schema: 'gen.skin-bindings/0',
    bindings: {
      [STUB_UNIT_ID]: { visualStates: vsPath(STUB_UNIT_ID) },
      [STUB_MISSING_UNIT_ID]: { visualStates: vsPath(STUB_MISSING_UNIT_ID) },
    },
  };
  const enc = new TextEncoder();
  const skin = new MemoryPackSource({
    'bindings.json': enc.encode(stableJson({ schema: bindings.schema, bindings: sortedRecord(bindings.bindings) })),
    [vsPath(STUB_UNIT_ID)]: enc.encode(stableJson(testTankStates())),
    [vsPath(STUB_MISSING_UNIT_ID)]: enc.encode(stableJson(noModelStates())),
    'models/stubtank.glb': tankGlb('stubtank', false),
    'models/stubtank_d.glb': tankGlb('stubtank_d', true),
    'models/stubgunner.glb': gunnerGlb(),
    'anims/stubtank_turret.glb': clipGlb(),
    'textures/stubdecal.png': decalPng(),
  });
  return { units, bindings, skin };
}
