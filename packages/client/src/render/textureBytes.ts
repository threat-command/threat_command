// Babylon keeps the bytes of every texture in the JS heap so it can rebuild it after a lost WebGL context: the whole KTX2 file of a compressed texture, the whole image of a raw one.
// With the 2050 art of a full match that was about 1.9 GB of ArrayBuffers that are read only after a loss. Here they are let go once the texture is on the GPU, and `onRebuildCallback`
// (Babylon's own seam in `InternalTexture._rebuild`) gets them back when a loss asks: a KTX2 file is read again from the pack (the browser's content store), a raw image (team and
// window masks, mostly zeros) is kept deflated in memory, so nothing has to be decoded from PNG again. See docs/client/context-loss.md, "Texture bytes".
//
// The same way back to the bytes lets a texture change size in place: large textures are held without their top mip level while the view is too far out to sample it (`textureTier`,
// `tieredTextures`; the game's render/textureDetail.ts decides). The replacement is loaded beside the one on screen and swapped in when ready, so nothing is ever blank.
import type { BaseTexture, InternalTexture } from '@babylonjs/core';
import { DROP_MIN_SIDE, dropTopMip, ktx2Width } from './ktx2Mips';
import { halveChannel } from './halveChannel';

/** Textures brought back at once after a loss: a full match holds about 900, and all their bytes at once would be the memory this file saves. */
const LANES = 8;
/** A load that never answers (its context was lost under it) gives its lane back after this long. */
const LANE_TIMEOUT_MS = 30_000;
/**
 * Waits between the attempts to get a texture's bytes back; the last repeats for as long as the texture lives. It does not give up: the recovery counts a texture that is not ready as
 * loading, not as broken, so one given up on would stay black for the rest of the match (the art gone from the store while offline).
 */
const RETRY_MS = [500, 2000, 5000, 15_000];

let busy = 0;
const waiting: (() => void)[] = [];

/** Runs `job` when a lane is free; `job` calls `done` (more than once is fine) when its bytes are no longer held. */
function inLane(job: (done: () => void) => void): void {
  const start = (): void => {
    busy++;
    let open = true;
    const timer = setTimeout(() => done(), LANE_TIMEOUT_MS);
    const done = (): void => {
      if (!open) return;
      open = false;
      clearTimeout(timer);
      busy--;
      waiting.shift()?.();
    };
    job(done);
  };
  if (busy < LANES) start(); else waiting.push(start);
}

/** The parts of Babylon's internal texture used here. */
type Internal = InternalTexture & {
  _references: number; _extension: string; _useSRGBBuffer: boolean; _compression: string | null; _creationFlags?: number;
  _hardwareTexture: { release(): void } | null;
  _cachedCoordinatesMode: unknown; _cachedWrapU: unknown; _cachedWrapV: unknown; _cachedWrapR: unknown; _cachedAnisotropicFilteringLevel: unknown;
};

/** `loadLow`: a large texture loaded now comes without its top level (the view is too far out to sample it). Off unless the game turns it on. */
export const textureTier = { loadLow: false };

/** A texture that can be held at full size or without its top level. */
export interface Tiered {
  readonly internal: InternalTexture;
  /** The size asked for (what is on the GPU once nothing is loading). */
  readonly wantsLow: boolean;
  /** What is on the GPU now is the full size. */
  readonly isFull: boolean;
  /** Ask for a size; the texture on screen stays until the other one is ready. Asking for the size it already has cancels a load of the other that has not landed. */
  want(low: boolean): void;
}

const tiers = new Map<Internal, Tiered>();
/** The width of each pack file as authored, noted when its bytes are first handed out: a texture narrower than this is held without its top level. */
const fullWidths = new Map<string, number>();

/** The live textures that have two sizes. */
export function tieredTextures(): Tiered[] {
  for (const it of tiers.keys()) if (it._references <= 0) tiers.delete(it);
  return [...tiers.values()];
}

/** The bytes of pack file `path` as a new texture should load them. Every loader of pack textures goes through here. */
export function tierBytes(path: string, bytes: Uint8Array): Uint8Array {
  if (!path.endsWith('.ktx2') || bytes.length < 44) return bytes;
  fullWidths.set(path, ktx2Width(bytes));
  return (textureTier.loadLow ? dropTopMip(bytes) : null) ?? bytes;
}

type Upload<B> = (bytes: B, loaded: (proxy: InternalTexture) => void, failed: (why: string) => void) => InternalTexture;

const copySize = (to: InternalTexture, from: InternalTexture): void => {
  to.width = from.width; to.height = from.height; to.baseWidth = from.baseWidth; to.baseHeight = from.baseHeight;
};

/**
 * Sets the rebuild of `it` to fetch its bytes with `get` and upload them with `upload`, and returns a function that does the same on a live context and swaps the result in. A newer
 * request (a second loss, another size) or a dispose while one is in flight drops the older one: its promise never settles, so it never swaps a dead or unwanted GL texture in.
 */
function sourceOf<B>(it: Internal, get: () => Promise<B>, upload: Upload<B>, rebuilding: () => void): { change(): void; cancel(): void } {
  let latest = 0;
  const fetch = (): Promise<InternalTexture> => {
    const request = ++latest;
    const stale = (): boolean => request !== latest || it._references <= 0;
    return new Promise<InternalTexture>((resolve) => {
      const attempt = (failures: number): void => inLane((done) => {
        if (stale()) { done(); return; }
        get().then((bytes) => {
          if (stale()) { done(); return; }
          const made = upload(bytes, (p) => {
            done();
            if (stale()) p.dispose(); else resolve(p);
          }, (why) => {
            done();
            if (failures === 0) console.warn(`texture not restored yet, trying again: ${why}`);
            // the engine may have run out of memory or lost the context under it: the same pause and retry as for bytes that did not come
            queueMicrotask(() => made.dispose());
            setTimeout(() => attempt(failures + 1), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
          });
          // it sits in the engine's cache while it loads: a second loss must rebuild `it` (which asks again), never this stand-in
          made._rebuild = () => {};
        }).catch((e: unknown) => {
          done();
          if (failures === 0) console.warn(`texture not restored yet, trying again: ${e instanceof Error ? e.message : String(e)}`);
          setTimeout(() => attempt(failures + 1), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
        });
      });
      attempt(0);
    });
  };
  it.onRebuildCallback = () => {
    rebuilding();
    const proxy = fetch().then((p) => { copySize(it, p); return p; });
    return { proxy, isReady: true, isAsync: true };
  };
  const change = (): void => {
    void fetch().then((p) => {
      const old = it._hardwareTexture;
      (p as unknown as { _swapAndDie(target: InternalTexture, swapAll: boolean): void })._swapAndDie(it, false);
      copySize(it, p);
      it._cachedCoordinatesMode = it._cachedWrapU = it._cachedWrapV = it._cachedWrapR = it._cachedAnisotropicFilteringLevel = null;
      old?.release();
      it.getEngine().wipeCaches(true); // nothing may stay bound to the texture just deleted
    });
  };
  return { change, cancel: () => { latest++; } };
}

/** Lists `it` as a texture of two sizes. `low` is what it holds now; `change` loads the size last asked for. */
function addTier(it: Internal, state: { low: boolean; asked: boolean | null }, source: { change(): void; cancel(): void }, fullWidth: number): void {
  tiers.set(it, {
    internal: it,
    get wantsLow() { return state.low; },
    get isFull() { return it.width >= fullWidth; },
    want(low: boolean) {
      state.low = low;
      if (!it.isReady || it._references <= 0) return; // loading for the first time or after a loss: asked again later
      if ((it.width < fullWidth) === low) {
        if (state.asked !== null) { state.asked = null; source.cancel(); }
        return;
      }
      if (state.asked === low) return;
      state.asked = low;
      source.change();
    },
  });
}

/** The pack path of a glTF texture loaded from a pack (`data:pack:<dir>/<uri>`); null for anything else. */
export function packTexturePath(url: string): string | null {
  if (!url.startsWith('data:pack:') || !url.endsWith('.ktx2')) return null;
  const parts: string[] = [];
  for (const seg of url.slice('data:pack:'.length).split('/')) {
    if (seg === '..') { if (parts.pop() === undefined) return null; } else if (seg !== '' && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Lets go of the file bytes of the loaded KTX2 textures among `textures`; `read` gets a pack file again after a loss. Call it after every load: a second load of a texture already
 * released hands its own copy of the bytes to the new `Texture` object, which this drops too. A texture still loading is released when it lands.
 */
export function releaseKtx2Bytes(textures: Iterable<BaseTexture>, read: (path: string) => Promise<Uint8Array>): void {
  for (const texture of textures) {
    const it = texture.getInternalTexture() as Internal | null;
    if (!it) continue;
    const path = packTexturePath(it.url ?? '');
    if (path === null) continue;
    const release = (): void => {
      (texture as unknown as { _buffer: unknown })._buffer = null;
      if (!it._buffer) return;
      const engine = texture.getScene()?.getEngine() ?? it.getEngine();
      const full = fullWidths.get(path) ?? 0;
      const state = { low: full > 0 && it.width > 0 && it.width < full, asked: null as boolean | null };
      const source = sourceOf(it, async () => { const bytes = await read(path); return (state.low ? dropTopMip(bytes) : null) ?? bytes; }, (bytes, loaded, failed) => engine.createTexture(
        it.url, !it.generateMipMaps, it.invertY, null, it.samplingMode, (p) => loaded(p as InternalTexture), (message) => failed(`${path}: ${message ?? 'load failed'}`),
        bytes, null, it.format, it._extension, undefined, undefined, undefined, it._useSRGBBuffer,
      ), () => { state.asked = null; });
      if (full >= DROP_MIN_SIDE) addTier(it, state, source, full);
      it._buffer = null;
    };
    if (it.isReady) release(); else it.onLoadedObservable.addOnce(release);
  }
}

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(through)).arrayBuffer());
}

/** A one-channel mask at least this wide is held at half the side while the view is far out. */
const MASK_DROP_MIN_SIDE = 1024;

/** Keeps a raw texture's image deflated instead of whole (one that is never updated after this: a mask). Resolves when the whole copy is gone. */
export async function packRawBytes(texture: BaseTexture): Promise<void> {
  const it = texture.getInternalTexture() as Internal | null;
  const view = it?._bufferView;
  if (!it || !view || !(view instanceof Uint8Array) || typeof CompressionStream === 'undefined') return;
  const packed = await pipe(view, new CompressionStream('deflate-raw'));
  if (it._references <= 0 || it._bufferView !== view) return; // disposed, or written again meanwhile
  const engine = texture.getScene()!.getEngine();
  const width = it.baseWidth, height = it.baseHeight;
  const halvable = width >= MASK_DROP_MIN_SIDE && width % 8 === 0 && height % 2 === 0 && view.length === width * height;
  const state = { low: false, asked: null as boolean | null };
  const source = sourceOf(it, async () => {
    const whole = await pipe(packed, new DecompressionStream('deflate-raw'));
    return state.low ? { texels: halveChannel(whole, width, height), width: width / 2, height: height / 2 } : { texels: whole, width, height };
  }, (image, loaded) => {
    const proxy = engine.createRawTexture(image.texels, image.width, image.height, it.format, it.generateMipMaps, it.invertY, it.samplingMode, it._compression, it.type, it._creationFlags, it._useSRGBBuffer);
    proxy._bufferView = null;
    queueMicrotask(() => loaded(proxy)); // after the caller has marked the proxy
    return proxy;
  }, () => { state.asked = null; });
  if (halvable) addTier(it, state, source, width);
  it._bufferView = null;
}
