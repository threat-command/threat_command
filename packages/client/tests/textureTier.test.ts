// Textures held without their top mip level while the view is too far out to sample it (render/ktx2Mips.ts, render/textureBytes.ts `textureTier`), and swapped in place when the size
// wanted changes. Real Babylon (NullEngine) over real `InternalTexture`s; only the uploads and the GL objects are recorded, since a NullEngine has no GPU.
import { BaseTexture, InternalTexture, InternalTextureSource, NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropTopMip, ktx2Width } from '../src/render/ktx2Mips';
import { packRawBytes, releaseKtx2Bytes, textureTier, tierBytes, tieredTextures } from '../src/render/textureBytes';

/** A UASTC KTX2 file of three levels, smallest first as the format stores them; each level's bytes are its level number + 1. */
const ktx2 = (side: number, { vkFormat = 0, scheme = 0 } = {}): Uint8Array => {
  const lengths = [64, 16, 4], index = 80, data = index + 3 * 24, out = new Uint8Array(data + 84);
  out.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  const v = new DataView(out.buffer);
  v.setUint32(12, vkFormat, true); v.setUint32(20, side, true); v.setUint32(24, side, true); v.setUint32(40, 3, true); v.setUint32(44, scheme, true);
  let at = data;
  for (const level of [2, 1, 0]) {
    v.setBigUint64(index + level * 24, BigInt(at), true); v.setBigUint64(index + level * 24 + 8, BigInt(lengths[level]!), true);
    out.fill(level + 1, at, at + lengths[level]!);
    at += lengths[level]!;
  }
  return out;
};

describe('a KTX2 file without its top level', () => {
  it('is the same levels below the first, at half the side', () => {
    const half = dropTopMip(ktx2(2048))!;
    const v = new DataView(half.buffer);
    expect([v.getUint32(20, true), v.getUint32(24, true), v.getUint32(40, true)]).toEqual([1024, 1024, 2]);
    expect(half.length).toBe(172); // 152 of header and index, 4 + 16 of levels: the 64 of level 0 are gone
    const level = (i: number): number[] => [...half.subarray(Number(v.getBigUint64(80 + i * 24, true)), Number(v.getBigUint64(80 + i * 24, true) + v.getBigUint64(88 + i * 24, true)))];
    expect(level(0)).toEqual(new Array(16).fill(2));
    expect(level(1)).toEqual(new Array(4).fill(3));
    expect([...half.subarray(128, 152)]).toEqual(new Array(24).fill(0));
  });

  it('is not made for a small, ETC1S, non-Basis or malformed file', () => {
    expect(dropTopMip(ktx2(1024))).toBeNull();
    expect(dropTopMip(ktx2(2048, { scheme: 1 }))).toBeNull();
    expect(dropTopMip(ktx2(2048, { vkFormat: 37 }))).toBeNull();
    expect(dropTopMip(ktx2(2048).slice(0, 200))).toBeNull();
    expect(dropTopMip(new Uint8Array(400))).toBeNull();
  });
});

describe('textures of two sizes', () => {
  let engine: NullEngine;
  let scene: Scene;
  let uploads: { width: number; finish: () => void; fail?: () => void }[];
  let released: number[];
  const cache = (): InternalTexture[] => engine.getLoadedTexturesCache() as InternalTexture[];
  const gl = (width: number): unknown => ({ release: () => { released.push(width); }, setUsage: () => {}, set: () => {} });
  const sized = (t: InternalTexture, width: number, height = width): void => { Object.assign(t, { width, height, baseWidth: width, baseHeight: height, _hardwareTexture: gl(width), isReady: true }); };
  const made = (source: InternalTextureSource): InternalTexture => { const t = new InternalTexture(engine, source); cache().push(t); return t; };

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    uploads = [];
    released = [];
    textureTier.loadLow = false;
    vi.spyOn(engine, '_releaseTexture').mockImplementation((t: InternalTexture) => { const i = cache().indexOf(t); if (i >= 0) cache().splice(i, 1); });
    vi.spyOn(engine, 'createTexture').mockImplementation((...args: unknown[]) => {
      const proxy = made(InternalTextureSource.Url);
      const width = ktx2Width(args[7] as Uint8Array);
      uploads.push({ width, finish: () => { sized(proxy, width); (args[5] as (t: InternalTexture) => void)(proxy); }, fail: () => (args[6] as (message: string) => void)('out of memory') });
      return proxy;
    });
    vi.spyOn(engine, 'createRawTexture').mockImplementation((...args: unknown[]) => {
      const proxy = made(InternalTextureSource.Raw);
      uploads.push({ width: args[1] as number, finish: () => {} });
      sized(proxy, args[1] as number, args[2] as number);
      return proxy;
    });
  });
  afterEach(() => { for (const t of cache()) t._references = 0; tieredTextures(); scene.dispose(); engine.dispose(); vi.restoreAllMocks(); });

  /** Loads pack file `path` the way the glTF loader does: the bytes `tierBytes` hands out, held by the texture until released. */
  const load = (path: string, file: Uint8Array): { texture: BaseTexture; internal: InternalTexture; read: ReturnType<typeof vi.fn> } => {
    const bytes = tierBytes(path, file);
    const internal = made(InternalTextureSource.Url);
    Object.assign(internal, { url: `data:pack:${path}`, _extension: '.ktx2', _buffer: bytes, _references: 1 });
    sized(internal, ktx2Width(bytes));
    const texture = new BaseTexture(scene, internal);
    const read = vi.fn(async () => file.slice());
    releaseKtx2Bytes([texture], read);
    return { texture, internal, read };
  };

  it('shrinks and grows in place, keeping what is on screen until the other size is ready and freeing the old one', async () => {
    const { internal } = load('textures/shrink.ktx2', ktx2(2048));
    const [tiered] = tieredTextures();
    expect(tiered!.internal).toBe(internal);
    expect(tiered!.isFull).toBe(true);

    tiered!.want(true);
    tiered!.want(true); // asking again starts nothing new
    await vi.waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]!.width).toBe(1024);
    expect([internal.width, internal.isReady, released]).toEqual([2048, true, []]);
    uploads[0]!.finish();
    await vi.waitFor(() => expect(internal.width).toBe(1024));
    expect([internal.isReady, released, tiered!.isFull]).toEqual([true, [2048], false]);
    expect(cache()).toEqual([internal]);

    tiered!.want(false);
    await vi.waitFor(() => expect(uploads).toHaveLength(2));
    expect(uploads[1]!.width).toBe(2048);
    uploads[1]!.finish();
    await vi.waitFor(() => expect(internal.width).toBe(2048));
    expect(released).toEqual([2048, 1024]);
    expect(cache()).toEqual([internal]);
  });

  it('drops a load that is no longer wanted when it lands', async () => {
    const { internal } = load('textures/cancel.ktx2', ktx2(2048));
    const [tiered] = tieredTextures();
    tiered!.want(true);
    await vi.waitFor(() => expect(uploads).toHaveLength(1));
    tiered!.want(false); // it already is full: the half on its way is not swapped in
    uploads[0]!.finish();
    await new Promise((r) => setTimeout(r, 10));
    expect(internal.width).toBe(2048);
    expect(released).toEqual([]); // what is on screen is kept
    expect(cache()).toEqual([internal]);
  });

  it('uploads again after an upload that failed, so the texture does not stay at the old size', async () => {
    const { internal } = load('textures/failed.ktx2', ktx2(2048));
    const [tiered] = tieredTextures();
    tiered!.want(true);
    await vi.waitFor(() => expect(uploads).toHaveLength(1));
    uploads[0]!.fail!();
    tiered!.want(true); // what the game does every step
    await vi.waitFor(() => expect(uploads).toHaveLength(2), { timeout: 2000 });
    uploads[1]!.finish();
    await vi.waitFor(() => expect(internal.width).toBe(1024));
    expect(cache()).toEqual([internal]); // the failed one is gone
  });

  it('loads at half size from the start while the view is far out, and at full size again after a lost context once asked', async () => {
    textureTier.loadLow = true;
    const { internal } = load('textures/far.ktx2', ktx2(2048));
    expect(internal.width).toBe(1024);
    const [tiered] = tieredTextures();
    expect(tiered!.isFull).toBe(false);
    tiered!.want(false);
    await vi.waitFor(() => expect(uploads).toHaveLength(1));
    uploads[0]!.finish();
    await vi.waitFor(() => expect(internal.width).toBe(2048));

    tiered!.want(true);
    await vi.waitFor(() => expect(uploads).toHaveLength(2));
    (engine as unknown as { _rebuildInternalTextures(): void })._rebuildInternalTextures();
    await vi.waitFor(() => expect(uploads).toHaveLength(3));
    expect(uploads[2]!.width).toBe(1024); // the size last asked for
    uploads[2]!.finish();
    await vi.waitFor(() => expect(internal.isReady).toBe(true));
    expect(internal.width).toBe(1024);
  });

  it('leaves a texture below 2048 with one size', () => {
    textureTier.loadLow = true;
    const { internal } = load('textures/small.ktx2', ktx2(1024));
    expect(internal.width).toBe(1024);
    expect(tieredTextures()).toEqual([]);
  });

  it('halves a large one-channel mask and brings it back', async () => {
    const internal = made(InternalTextureSource.Raw);
    sized(internal, 1024, 8);
    Object.assign(internal, { _bufferView: new Uint8Array(1024 * 8).fill(200), _references: 1 });
    await packRawBytes(new BaseTexture(scene, internal));
    const [tiered] = tieredTextures();
    tiered!.want(true);
    await vi.waitFor(() => expect([internal.width, internal.height]).toEqual([512, 4]));
    tiered!.want(false);
    await vi.waitFor(() => expect([internal.width, internal.height]).toEqual([1024, 8]));
    expect(uploads.map((u) => u.width)).toEqual([512, 1024]);
    expect(released).toEqual([1024, 512]);
    expect(cache()).toEqual([internal]);
  });
});
