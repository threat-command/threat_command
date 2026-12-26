// After a context restore Babylon rebuilds the studio environment's float cube from its stored data and calls glGenerateMipmap on it, which the browser rejects
// ("GL_INVALID_OPERATION: Texture format does not support mipmap generation", report 20261106-205800). Once the cube has loaded, its rebuild must not ask for mipmaps.
// (The browser run, with the error counted through a generateMipmap hook before and after, is in docs/client/context-loss.md.)
import { describe, expect, it, vi } from 'vitest';

vi.mock('@babylonjs/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@babylonjs/core')>();
  class FakeHdr {
    internal: { generateMipMaps: boolean } | null = { generateMipMaps: true };
    loaded: (() => void)[] = [];
    onLoadObservable = { add: (f: () => void) => { this.loaded.push(f); } };
    getInternalTexture() { return this.internal; }
  }
  return { ...real, HDRCubeTexture: FakeHdr };
});

import { studioEnvironment } from '@threat-command/client/render/studioLight';

describe('studioEnvironment', () => {
  it('turns off mipmap generation on the loaded cube so a rebuild after a context restore does not call generateMipmap', () => {
    const env = studioEnvironment({} as never) as unknown as { internal: { generateMipMaps: boolean }; loaded: (() => void)[] };
    expect(env.internal.generateMipMaps).toBe(true); // not loaded yet: nothing touched
    for (const f of env.loaded) f();
    expect(env.internal.generateMipMaps).toBe(false);
  });
});
