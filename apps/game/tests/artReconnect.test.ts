// The connection drops while a map is loading and comes back during the match: the map's props (houses) must not keep their stand-ins for the rest of it.
// The real downloader, prop art, prop layer and map layer; only the server is a fake, whose connection is cut and restored.
import { createHash } from 'node:crypto';
import { NullEngine, RawTexture, Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/2.0';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentDownloader } from '@threat-command/client/content/download';
import type { FetchLike } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { stubMapAndLook } from '@threat-command/client/map/stubMap';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import { encodePngRaw } from '@threat-command/formats';
import { MemoryPackSource, type ContentIndexV0 } from '@threat-command/packs';
import { MapLayer } from '../src/render/mapLayer';
import { ArtPropProvider, propArtFromDownloader, type PropArtSource } from '../src/render/propArt';
import { propTintOf } from '../src/render/propTint';

// the null engine has no 2D array textures: the terrain's texture array is a plain stand-in here
vi.mock('../../../packages/client/src/map/textureArray', async (orig) => ({
  ...(await orig<typeof import('../../../packages/client/src/map/textureArray')>()),
  createTerrainTextureArray: (scene: Scene) => RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene),
}));

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

/** A one-triangle glb whose one node and material are named (the shape of propArt.test.ts's). */
function triangleGlb(node: string, material: string, extras?: unknown): Uint8Array {
  const bin = new Uint8Array(36 + 8);
  new Float32Array(bin.buffer, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  new Uint16Array(bin.buffer, 36, 3).set([0, 1, 2]);
  const js = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: node, mesh: 0 }],
    meshes: [{ name: node, primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: material, pbrMetallicRoughness: { metallicFactor: 0 }, ...(extras === undefined ? {} : { extras }) }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }], buffers: [{ byteLength: bin.length }],
  }));
  const pad = (4 - (js.length % 4)) % 4;
  const out = new Uint8Array(12 + 8 + js.length + pad + 8 + bin.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, js.length + pad, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20); out.fill(0x20, 20 + js.length, 20 + js.length + pad);
  const at = 20 + js.length + pad;
  dv.setUint32(at, bin.length, true); dv.setUint32(at + 4, 0x004e4942, true); out.set(bin, at + 8);
  return out;
}

const HOUSE = 'u2050.prop.CivHouse';
const WRECK = `${HOUSE}Wreck`;
const BASE = 'http://game.test/__gen/content/';

/** A release with a house and its wreck, one glb each, and a server whose connection can be cut. */
function server(): { fetch: FetchLike; down: boolean } {
  const blobs = new Map<string, Uint8Array>();
  const index = { schema: 'gen.content-index/0', game: 'test', version: 'v1', engine: '0.1', packs: { p: {} }, groups: {}, units: {} } as unknown as ContentIndexV0;
  for (const [id, path] of [[HOUSE, 'models/prop/CivHouse_1.glb'], [WRECK, 'models/prop/CivHouseWreck_1.glb']] as const) {
    const bytes = triangleGlb(id === HOUSE ? 'BODY' : 'RUBBLE', 'prop:village');
    const hash = createHash('sha256').update(bytes).digest('hex');
    blobs.set(hash, bytes);
    (index.packs as Record<string, Record<string, unknown>>)['p']![path] = { hash, size: bytes.length };
    (index.groups as Record<string, unknown>)[`g:${id}`] = { kind: 'unit', bytes: bytes.length, files: [`p:${path}`] };
    (index.units as Record<string, unknown>)[id] = { pack: 'p', group: `g:${id}`, family: 'village' };
  }
  const srv = {
    down: false,
    fetch: (async (url: string) => {
      if (url.endsWith('index.json')) return new Response(JSON.stringify(index));
      if (srv.down) throw new TypeError('Failed to fetch');
      return new Response(blobs.get(url.slice(url.lastIndexOf('/') + 1)) as BlobPart);
    }) as unknown as FetchLike,
  };
  return srv;
}

function houseMap(): LoadedMap {
  const { map, look } = stubMapAndLook();
  const heights = encodePngRaw({ width: 11, height: 11, channels: 1, bitDepth: 8, data: new Uint8Array(121).fill(16) });
  return {
    id: 'qa', look, diagnostics: [], skinPack: new MemoryPackSource({}),
    mapPack: new MemoryPackSource({ [map.heights]: heights }),
    map: { ...map, objects: [{ object: HOUSE, position: [30, 30, 0], angle: 0 }] } as unknown as LoadedMap['map'],
  };
}

const engine = new NullEngine();
const network = new EventTarget();
let layer: MapLayer | null = null;

beforeEach(() => {
  vi.stubGlobal('addEventListener', network.addEventListener.bind(network));
  vi.stubGlobal('removeEventListener', network.removeEventListener.bind(network));
});
afterEach(() => { layer?.clear(); layer = null; vi.unstubAllGlobals(); (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas; });

async function loadCutOff(): Promise<{ srv: ReturnType<typeof server>; scene: Scene; materials: () => string[]; visible: () => string[] }> {
  const srv = server();
  const downloader = await ContentDownloader.open({ baseUrl: BASE, store: new MemoryContentStore(), game: 'test', origin: 'http://game.test', fetch: srv.fetch, locks: null });
  const scene = new Scene(engine);
  srv.down = true;
  layer = new MapLayer(scene, undefined, () => propArtFromDownloader(downloader));
  await layer.load(houseMap());
  layer.cullProps(30, 30, 1000);
  const materials = (): string[] => layer!.propMeshes.map((m) => m.material?.name ?? '');
  const visible = (): string[] => { layer!.cullProps(30, 30, 1000); return layer!.propMeshes.filter((m) => m.isEnabled(false) && m.thinInstanceCount > 0).map((m) => m.name); };
  return { srv, scene, materials, visible };
}

describe('a connection lost while a map loads', () => {
  it('the stand-ins give way to the real models when the browser is online again', async () => {
    const { srv, materials, visible } = await loadCutOff();
    expect(materials().length).toBeGreaterThan(0);
    expect(materials()).not.toContain('prop:village'); // the stand-in house
    srv.down = false;
    network.dispatchEvent(new Event('online'));
    // well inside the first 2 s pause: it is the event that did it
    await vi.waitFor(() => expect(materials()).toEqual(['prop:village']), { timeout: 1500 });
    expect(visible()).toEqual([expect.stringContaining(`prop:${HOUSE}#0.BODY`)]);
    expect(layer!.stats?.propArt?.failed).toEqual([]);
  });

  it('a server that fails without the browser going offline is asked again after a pause, and again while it still fails', async () => {
    const { srv, materials } = await loadCutOff();
    await new Promise((r) => setTimeout(r, 2500)); // the first retry, still cut off
    expect(materials()).not.toContain('prop:village');
    srv.down = false;
    await vi.waitFor(() => expect(materials()).toEqual(['prop:village']), { timeout: 8000, interval: 100 }); // the second pause is 6 s
  }, 20_000);

  it('a house destroyed while its art was missing shows the real wreck, not a standing house', async () => {
    const { srv, visible } = await loadCutOff();
    layer!.takeProps([{ template: HOUSE, x: 30, y: 30 }]);
    layer!.takeProps([{ template: 'u2050.Other', x: 0, y: 0 }, { template: HOUSE, x: 300, y: 300 }]); // gone from (30, 30)
    srv.down = false;
    network.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(visible().some((n) => n.includes('.RUBBLE'))).toBe(true), { timeout: 1500 });
    expect(visible().filter((n) => n.includes('.BODY'))).toHaveLength(1); // only the one placed at (300, 300)
  });

  it('a map left behind stops asking', async () => {
    const { srv, scene } = await loadCutOff();
    layer!.clear();
    const before = scene.materials.length;
    srv.down = false;
    network.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 300));
    expect(scene.materials.length).toBe(before);
    expect(layer!.propMeshes).toHaveLength(0);
  });
});

describe('a window mask that could not be read', () => {
  it('is asked for again, and lights the windows when it arrives', async () => {
    const mask = encodePngRaw({ width: 4, height: 4, channels: 4, bitDepth: 8, data: new Uint8Array(64).fill(128) });
    const pack = new MemoryPackSource({ 'a.glb': triangleGlb('BODY', 'prop:village', { gen: { windowMask: 'w.png' } }), 'w.png': mask });
    let down = true;
    const source: PropArtSource = {
      files: (t) => (t === HOUSE ? { family: 'village', variants: ['a.glb'], far: [], pieces: {} } : null),
      ensure: async () => {},
      pack: () => ({ has: (p: string) => pack.has(p), read: async (p: string) => { if (down && p === 'w.png') throw new TypeError('Failed to fetch'); return pack.read(p); } }),
    };
    const art = new ArtPropProvider(new Scene(engine), source);
    await art.prepare([HOUSE]);
    expect(art.missing).toEqual(['w.png']);
    const material = art.build(HOUSE, 0)[0]!.material;
    expect(propTintOf(material)?.windowMask).toBeNull();
    down = false;
    await art.prepare(art.missing);
    expect(art.missing).toEqual([]);
    expect(propTintOf(material)?.windowMask).not.toBeNull();
    art.dispose();
  });
});
