// Synthetic maps built in code (no game data): a hilly 64 x 64 sample grid with 1,000 placements of 5 objects. They exercise the map view's
// objects path end to end (prototypes, thin instances, house colour of both kinds, snow/night states, a skinned and attached object)
// before the importer's map conversion exists, and stay useful afterwards as a fast browser check.
import { MemoryPackSource, stableJson, type PackSource, type MapIndexV0, type MapLookV0, type MapObjectV0, type MapV0, type VisualPartV0, type VisualStatesV0, type VisualStateV0 } from '@threat-command/packs';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import { boxGeometry, encodePngRgba, GlbWriter } from '@threat-command/client/dev/glbPack';
import { buildStubPack, STUB_UNIT_ID } from './stubPack';

export const SYNTHETIC_IDS = ['synthetic.1000', 'synthetic.teams', 'synthetic.snow'] as const;
export const SYNTHETIC_INDEX: MapIndexV0 = {
  schema: 'gen.maps/0',
  maps: [
    { id: 'synthetic.1000', label: 'Synthetic: 1,000 placements, 5 objects', path: 'maps/synthetic/map.json', official: false, skirmish: false, players: 1, size: [550, 550] },
    { id: 'synthetic.snow', label: 'Synthetic: snowy night', path: 'maps/synthetic-snow/map.json', official: false, skirmish: false, players: 1, size: [550, 550] },
    { id: 'synthetic.teams', label: 'Synthetic: three owners', path: 'maps/synthetic-teams/map.json', official: false, skirmish: false, players: 2, size: [550, 550] },
  ],
};

const S = Math.SQRT1_2;
const SAMPLES = 64;
const BORDER = 4;
const OBJECTS = ['syn.TeamBox', 'syn.ZhcaCrate', 'syn.Plain', 'syn.Decal', STUB_UNIT_ID] as const;

function zhcaPng(): Uint8Array {
  // 16 x 16: left half opaque grey stripes (alpha 255, kept as is), right half "house colour" texels (alpha 0, orange: hue and saturation are replaced).
  const w = 16, h = 16;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const masked = x >= 8;
    const g = 90 + ((x + y) % 4) * 25;
    px.set(masked ? [200, 100, 50, 0] : [g, g, g, 255], (y * w + x) * 4);
  }
  return encodePngRgba(w, h, px);
}

type MatSpec = { rgb: [number, number, number]; texture?: string; extras?: object };

function boxModel(key: string, dims: [number, number, number], mats: MatSpec[]): Uint8Array {
  const w = new GlbWriter();
  w.json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  const textures = [...new Set(mats.map((m) => m.texture).filter((t): t is string => !!t))];
  w.json.images = textures.map((t) => ({ uri: `../${t}` }));
  w.json.textures = textures.map((_, i) => ({ source: i, sampler: 0 }));
  mats.forEach((m, i) => {
    const pbr: Record<string, unknown> = { baseColorFactor: [...m.rgb, 1], metallicFactor: 0, roughnessFactor: 1 };
    if (m.texture) pbr.baseColorTexture = { index: textures.indexOf(m.texture) };
    (w.json.materials as unknown[]).push({ name: `${key}_mat${i}`, pbrMetallicRoughness: pbr, ...(m.extras ? { extras: m.extras } : {}) });
  });
  const root = w.node({ name: key, rotation: [-S, 0, 0, S] }, null);
  const geo = boxGeometry(dims[0], dims[1], dims[2], 0, 0, dims[2] / 2);
  const mesh = (w.json.meshes as unknown[]).push({
    name: `${key.toUpperCase()}.BODY`,
    primitives: [{
      attributes: { POSITION: w.accessor(geo.positions, 'VEC3', 'vertex', true), NORMAL: w.accessor(geo.normals, 'VEC3', 'vertex'), TEXCOORD_0: w.accessor(geo.uvs, 'VEC2', 'vertex') },
      indices: w.accessor(geo.indices, 'SCALAR', 'index'), material: 0,
    }],
  }) - 1;
  w.node({ name: `${key.toUpperCase()}.BODY`, mesh }, root);
  return w.toGlb();
}

const state = (conditions: string[][], model: string): VisualStateV0 => ({
  conditions, model, animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [],
});
const part = (states: VisualStateV0[], teamColor: boolean): VisualPartV0 => ({
  key: 'ModuleTag_01', renderer: 'model', attachTo: null, teamColor, ignoreConditions: [], defaultState: 0, states, transitions: [],
});
const vs = (id: string, p: VisualPartV0): VisualStatesV0 => ({ schema: 'gen.visual-states/0', id, parts: [p], warnings: [] });

/** The skin pack of the synthetic maps: the stub tank (skinned, attached part) plus four box objects. */
export async function buildSyntheticSkin(): Promise<MemoryPackSource> {
  const stub = buildStubPack().skin;
  const enc = new TextEncoder();
  const files: Record<string, Uint8Array> = {
    'models/syn_teambox.glb': boxModel('syn_teambox', [6, 6, 10], [{ rgb: [1, 1, 1], extras: { gen: { teamColor: 'mesh' } } }]),
    'models/syn_zhca.glb': boxModel('syn_zhca', [8, 8, 6], [{ rgb: [1, 1, 1], texture: 'textures/zhca_syn.png', extras: { gen: { teamColor: 'texture' } } }]),
    'models/syn_plain.glb': boxModel('syn_plain', [5, 5, 5], [{ rgb: [0.72, 0.58, 0.3] }]),
    'models/syn_plain_snow.glb': boxModel('syn_plain_snow', [5, 5, 5], [{ rgb: [0.95, 0.97, 1] }]),
    'models/syn_plain_night.glb': boxModel('syn_plain_night', [5, 5, 5], [{ rgb: [0.1, 0.12, 0.3] }]),
    'models/syn_decal.glb': boxModel('syn_decal', [7, 7, 3], [{ rgb: [1, 1, 1], texture: 'textures/stubdecal.png' }]),
    'textures/zhca_syn.png': zhcaPng(),
    'visual-states/syn.TeamBox.json': enc.encode(stableJson(vs('syn.TeamBox', part([state([[]], 'models/syn_teambox.glb')], true)))),
    'visual-states/syn.ZhcaCrate.json': enc.encode(stableJson(vs('syn.ZhcaCrate', part([state([[]], 'models/syn_zhca.glb')], true)))),
    'visual-states/syn.Plain.json': enc.encode(stableJson(vs('syn.Plain', part([
      state([[]], 'models/syn_plain.glb'), state([['snow']], 'models/syn_plain_snow.glb'), state([['night']], 'models/syn_plain_night.glb'),
    ], false)))),
    'visual-states/syn.Decal.json': enc.encode(stableJson(vs('syn.Decal', part([state([[]], 'models/syn_decal.glb')], false)))),
  };
  const out = new MemoryPackSource(files);
  for (const path of stub.paths()) if (!path.startsWith('bindings')) out.set(path, await stub.read(path));
  return out;
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function heightsPng(): Uint8Array {
  const px = new Uint8Array(SAMPLES * SAMPLES * 4);
  for (let row = 0; row < SAMPLES; row++) {
    const j = SAMPLES - 1 - row; // PNG row 0 is the north edge
    for (let i = 0; i < SAMPLES; i++) {
      const h = Math.round(40 + 25 * Math.sin(i / 7) * Math.cos(j / 9) + (i > 30 && i < 40 && j > 30 && j < 44 ? 20 : 0));
      px.set([h, h, h, 255], (row * SAMPLES + i) * 4);
    }
  }
  return encodePngRgba(SAMPLES, SAMPLES, px);
}

function lighting(): MapLookV0['lighting'] {
  const light = (a: number, d: number): MapLookV0['lighting']['morning']['terrain'][number] => ({ ambient: [a, a, a], diffuse: [d, d, d], direction: [-0.5, 0.3, -0.8] });
  const set = { terrain: [light(0.3, 0.7), light(0, 0), light(0, 0)], objects: [light(0.3, 0.7), light(0, 0), light(0, 0)] };
  return { morning: set, afternoon: set, evening: set, night: set };
}

export interface SyntheticOptions {
  count?: number;
  /** Object ids to place, in rotation (default: the five synthetic objects). */
  objects?: readonly string[];
  /** Use this skin pack (e.g. the worker's, holding real converted objects) instead of the synthetic one. */
  skinPack?: PackSource;
  /** 'random' scatters; 'grid' lays the objects out in rows 60 units apart so large real models do not overlap too much. */
  layout?: 'random' | 'grid';
}

export async function buildSyntheticMap(id: string, countOrOpts: number | SyntheticOptions = {}): Promise<LoadedMap> {
  const opts: SyntheticOptions = typeof countOrOpts === 'number' ? { count: countOrOpts } : countOrOpts;
  const count = opts.count ?? 1000;
  const ids = opts.objects ?? OBJECTS;
  const skinPack = opts.skinPack ?? (await buildSyntheticSkin());
  const mapPack = new MemoryPackSource({ 'maps/synthetic/height.png': heightsPng() });
  const rnd = lcg(0x2468ace);
  const objects: MapObjectV0[] = [];
  const teams = id === 'synthetic.teams' ? 3 : 1;
  for (let n = 0; n < count; n++) {
    const kind = n % ids.length;
    const cols = Math.ceil(Math.sqrt(count));
    const position: [number, number, number] = opts.layout === 'grid'
      ? [40 + (n % cols) * 60, 40 + Math.floor(n / cols) * 60, 0]
      : [15 + rnd() * 520, 15 + rnd() * 520, ids[kind] === STUB_UNIT_ID ? 0 : (n % 7 === 0 ? 3 : 0)];
    objects.push({
      object: ids[kind] as string,
      position,
      angle: rnd() * Math.PI * 2 - Math.PI,
      team: n % teams, name: null, health: null, snowModels: false, nightModels: false, mirror: false, unmapped: [],
    });
  }
  const snowy = id === 'synthetic.snow';
  const map: MapV0 = {
    schema: 'gen.map/0', id, label: SYNTHETIC_INDEX.maps.find((m) => m.id === id)?.label ?? id,
    grid: { samplesX: SAMPLES, samplesY: SAMPLES, cellSize: 10, heightStep: 0.625, border: BORDER },
    heights: 'maps/synthetic/height.png', cliffs: 'maps/synthetic/cliffs.png', boundaries: [[SAMPLES - 1 - 2 * BORDER, SAMPLES - 1 - 2 * BORDER]],
    weather: snowy ? 'snowy' : 'normal',
    players: [
      { name: 'neutral', faction: null, human: false, color: null },
      { name: 'Player_1', faction: 'zh.FactionAmerica', human: true, color: '#d03030' },
      { name: 'Player_2', faction: 'zh.FactionChina', human: false, color: '#3070e0' },
      { name: 'Player_3', faction: 'zh.FactionGLA', human: false, color: '#30c060' },
    ],
    teams: [{ name: 'team1', player: 1 }, { name: 'team2', player: 2 }, { name: 'team3', player: 3 }].slice(0, teams),
    startPositions: [[110, 110, 0], [440, 440, 0]], waypoints: [], objects, waterAreas: [],
    deferred: { roads: 0, bridges: 0, scorches: 0, lights: 0, unresolved: [], scriptsBytes: 0 }, unmapped: [],
  };
  const look: MapLookV0 = {
    schema: 'gen.map-look/0', id, cells: 'maps/synthetic/cells.png', textures: [], cliffUvs: [], timeOfDay: snowy ? 'night' : 'morning',
    lighting: lighting(), shadowColor: null,
    water: { minOpacity: 1, transparentDepth: 3, color: null, texture: null, additive: null },
    playerColors: ['#ffffff', '#d03030', '#3070e0', '#30c060'], macroTexture: '',
  };
  return { id, map, look, mapPack, skinPack, diagnostics: [] };
}
