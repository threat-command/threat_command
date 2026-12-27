// A connection that drops while a decoder is being fetched must not strand the load: Babylon's own worker pool leaves the decode of a worker that failed to start unsettled
// for good, and its meshopt loader keeps the rejected promise of a script that failed. Both are driven through Babylon's own entry points against a network that is off and
// then on again.
import { KhronosTextureContainer2, MeshoptCompression, Tools } from '@babylonjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { configureDecoders } from '../../src/render/decoders';

const ORIGIN = 'https://game.test';
let online = true;

type Listener = (e: unknown) => void;
/** Starts like the KTX2 worker: `init` imports the decoder script it was told to, which from a server needs the connection; then answers each decode. */
class FakeWorker {
  private readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, f: Listener): void { (this.listeners.get(type) ?? this.listeners.set(type, new Set()).get(type))?.add(f); }
  removeEventListener(type: string, f: Listener): void { this.listeners.get(type)?.delete(f); }
  private emit(type: string, e: unknown): void { for (const f of [...(this.listeners.get(type) ?? [])]) f(e); }
  postMessage(m: { action: string; urls?: { jsDecoderModule: string } }): void {
    const reachable = m.action !== 'init' || online || (m.urls?.jsDecoderModule.startsWith('blob:') ?? false);
    queueMicrotask(() => {
      if (!reachable) this.emit('error', new Error('importScripts failed'));
      else if (m.action === 'init') this.emit('message', { data: { action: 'init' } });
      else if (m.action === 'decode') this.emit('message', { data: { action: 'decoded', success: true, decodedData: { width: 4 } } });
    });
  }
  terminate(): void { /* nothing runs */ }
}

beforeAll(() => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('document', {});
  vi.stubGlobal('fetch', async () => { if (!online) throw new TypeError('Failed to fetch'); return new Response('x'); });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  configureDecoders({ base: '/decoders/', origin: ORIGIN });
});
afterAll(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const comeBackSoon = (): void => { setTimeout(() => { online = true; }, 200); };

describe('decoders over a connection that drops', () => {
  it('finishes a texture decode asked for while offline, once the connection returns', async () => {
    online = false;
    comeBackSoon();
    const engine = { getCaps: () => ({}) } as unknown as ConstructorParameters<typeof KhronosTextureContainer2>[0];
    const ktx = new KhronosTextureContainer2(engine) as unknown as { _decodeAsync(data: Uint8Array): Promise<{ width: number }> };
    await expect(ktx._decodeAsync(new Uint8Array(8))).resolves.toEqual({ width: 4 });
  }, 8000);

  it('decodes geometry after the meshopt script failed to arrive', async () => {
    online = false;
    comeBackSoon();
    vi.spyOn(Tools, 'LoadBabylonScriptAsync').mockImplementation(async (url: string) => {
      if (!online && !url.startsWith('blob:')) throw new Error('script failed');
      vi.stubGlobal('MeshoptDecoder', { ready: Promise.resolve(), useWorkers: () => undefined, decodeGltfBuffer: () => undefined, decodeGltfBufferAsync: async () => new Uint8Array(4) });
    });
    const decode = (): Promise<Uint8Array> => MeshoptCompression.Default.decodeGltfBufferAsync(new Uint8Array(4), 1, 4, 'ATTRIBUTES');
    await decode().catch(() => undefined); // Babylon's own loader refuses this one
    online = true;
    await expect(decode()).resolves.toHaveLength(4);
  }, 8000);
});
