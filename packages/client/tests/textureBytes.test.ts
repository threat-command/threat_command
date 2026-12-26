// Texture bytes are let go once on the GPU and fetched back after a lost context (render/textureBytes.ts). Real Babylon throughout (NullEngine): the rebuild is
// `engine._rebuildInternalTextures`, what a restored context runs, over real `InternalTexture`s; only the two uploads are recorded, since a NullEngine has no GPU to read back.
import { BaseTexture, InternalTexture, InternalTextureSource, NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packRawBytes, packTexturePath, releaseKtx2Bytes } from '../src/render/textureBytes';

const URL_ = 'data:pack:models/prop/../../textures/aa.ktx2';
const FILE = new Uint8Array([1, 2, 3, 4]);

describe('texture bytes and a lost context', () => {
  let engine: NullEngine;
  let scene: Scene;
  let uploads: { bytes: number[]; finish: () => void; proxy: InternalTexture }[];
  let rawUploads: number[][];
  const cache = (): InternalTexture[] => engine.getLoadedTexturesCache() as InternalTexture[];
  const restore = (): void => (engine as unknown as { _rebuildInternalTextures(): void })._rebuildInternalTextures();

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    uploads = [];
    rawUploads = [];
    // a NullEngine releases nothing; the real engine takes the texture out of its cache
    vi.spyOn(engine, '_releaseTexture').mockImplementation((t: InternalTexture) => { const i = cache().indexOf(t); if (i >= 0) cache().splice(i, 1); });
    const made = (): InternalTexture => { const t = new InternalTexture(engine, InternalTextureSource.Url); cache().push(t); return t; };
    vi.spyOn(engine, 'createTexture').mockImplementation((...args: unknown[]) => {
      const proxy = made();
      const onLoad = args[5] as (t: InternalTexture) => void;
      uploads.push({ bytes: [...(args[7] as Uint8Array)], proxy, finish: () => { proxy.isReady = true; onLoad(proxy); } });
      return proxy;
    });
    vi.spyOn(engine, 'createRawTexture').mockImplementation((...args: unknown[]) => { rawUploads.push([...(args[0] as Uint8Array)]); return made(); });
  });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  /** A loaded KTX2 texture as the glTF loader leaves it: the file bytes on the internal texture and on the `Texture` object. */
  const loaded = (): { texture: BaseTexture; internal: InternalTexture } => {
    const internal = new InternalTexture(engine, InternalTextureSource.Url);
    Object.assign(internal, { url: URL_, _extension: '.ktx2', _buffer: FILE.slice(), isReady: true, _references: 1 });
    cache().push(internal);
    const texture = new BaseTexture(scene, internal);
    (texture as unknown as { _buffer: unknown })._buffer = FILE.slice();
    return { texture, internal };
  };
  const bytesOf = (o: object): unknown => (o as { _buffer: unknown })._buffer;

  it('names the pack file of a glTF texture and nothing else', () => {
    expect(packTexturePath(URL_)).toBe('textures/aa.ktx2');
    expect(packTexturePath('data:pack:models/a.glb#image0')).toBeNull();
    expect(packTexturePath('blob:http://x/y')).toBeNull();
  });

  it('holds no file bytes after the load, and reads the file again when the context comes back', async () => {
    const { texture, internal } = loaded();
    const read = vi.fn(async () => FILE.slice());
    releaseKtx2Bytes([texture], read);
    expect(bytesOf(internal)).toBeNull();
    expect(bytesOf(texture)).toBeNull();
    expect(read).not.toHaveBeenCalled();

    restore();
    expect(internal.isReady).toBe(false); // the recovery waits for it
    await vi.waitFor(() => expect(uploads).toHaveLength(1));
    expect(read).toHaveBeenCalledWith('textures/aa.ktx2');
    expect(uploads[0]!.bytes).toEqual([1, 2, 3, 4]);
    uploads[0]!.finish();
    await vi.waitFor(() => expect(internal.isReady).toBe(true));
    expect(cache()).toContain(internal);
    expect(cache()).not.toContain(uploads[0]!.proxy);
    expect(bytesOf(internal)).toBeFalsy();
  });

  it('after a second loss in mid load only the newest upload counts', async () => {
    const { texture, internal } = loaded();
    releaseKtx2Bytes([texture], async () => FILE.slice());
    restore();
    await vi.waitFor(() => expect(uploads).toHaveLength(1));
    restore();
    await vi.waitFor(() => expect(uploads).toHaveLength(2)); // one new load: the stand-in of the first is not rebuilt in its own right
    uploads[0]!.finish();
    await new Promise((r) => setTimeout(r, 10));
    expect(internal.isReady).toBe(false);
    expect(cache()).not.toContain(uploads[0]!.proxy);
    uploads[1]!.finish();
    await vi.waitFor(() => expect(internal.isReady).toBe(true));
    expect(cache()).toEqual([internal]);
  });

  it('asks again when a read fails, and uploads nothing for a texture disposed meanwhile', async () => {
    const { texture, internal } = loaded();
    const read = vi.fn(async () => FILE.slice());
    read.mockRejectedValueOnce(new Error('store busy'));
    releaseKtx2Bytes([texture], read);
    restore();
    await vi.waitFor(() => expect(uploads).toHaveLength(1), { timeout: 3000 });
    expect(read).toHaveBeenCalledTimes(2);
    uploads[0]!.finish();
    await vi.waitFor(() => expect(internal.isReady).toBe(true));

    restore();
    texture.dispose();
    await new Promise((r) => setTimeout(r, 10));
    expect(uploads).toHaveLength(1);
  });

  it('goes on asking through a long outage, so no texture is left black', async () => {
    const { texture, internal } = loaded();
    let online = false;
    releaseKtx2Bytes([texture], async () => { if (!online) throw new Error('offline'); return FILE.slice(); });
    vi.useFakeTimers();
    try {
      restore();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(uploads).toHaveLength(0);
      online = true;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(uploads).toHaveLength(1);
      uploads[0]!.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(internal.isReady).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('keeps a raw image deflated and uploads the same texels after a loss', async () => {
    const texels = new Uint8Array(64 * 64);
    for (let i = 100; i < 200; i++) texels[i] = i & 0xff;
    const internal = new InternalTexture(engine, InternalTextureSource.Raw);
    Object.assign(internal, { _bufferView: texels.slice(), baseWidth: 64, baseHeight: 64, isReady: true, _references: 1 });
    cache().push(internal);
    await packRawBytes(new BaseTexture(scene, internal));
    expect((internal as unknown as { _bufferView: unknown })._bufferView).toBeNull();

    restore();
    await vi.waitFor(() => expect(internal.isReady).toBe(true));
    expect(rawUploads).toEqual([[...texels]]);
    expect(cache()).toEqual([internal]);
  });
});
