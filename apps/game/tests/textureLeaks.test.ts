// The purge of duplicate textures (render/textureLeaks.ts): only an unreferenced copy of a texture whose twin is referenced is freed; nothing else is touched.
import { describe, expect, it, vi } from 'vitest';
import { purgeDuplicateTextures } from '../src/render/textureLeaks';

interface Fake { source: number; url: string | null; samplingMode: number; width: number; height: number; format: number; isReady: boolean; dispose: () => void }
const tex = (url: string | null, over: Partial<Fake> = {}): Fake => ({ source: 1, url, samplingMode: 3, width: 4096, height: 4096, format: 37808, isReady: true, dispose: vi.fn(), ...over });
const base = (it: unknown) => ({ getInternalTexture: () => it });

function rig(cache: Fake[], opts: { sceneLive?: Fake[]; materialLive?: Fake[]; containerLive?: Fake[]; rtLive?: Fake[] } = {}) {
  const engine = { getLoadedTexturesCache: () => cache, _renderTargetWrapperCache: (opts.rtLive ?? []).map((t) => ({ textures: [t] })) };
  const scene = { textures: (opts.sceneLive ?? []).map(base), materials: [{ getActiveTextures: () => (opts.materialLive ?? []).map(base) }] };
  const extra = () => (opts.containerLive ?? []).map(base);
  return { run: () => purgeDuplicateTextures(engine as never, scene as never, extra as never) };
}

describe('duplicate texture purge', () => {
  it('frees the unreferenced copy of a texture whose twin a scene texture uses', () => {
    const live = tex('a.ktx2');
    const copy = tex('a.ktx2');
    expect(rig([live, copy], { sceneLive: [live] }).run()).toBe(1);
    expect(copy.dispose).toHaveBeenCalledTimes(1);
    expect(live.dispose).not.toHaveBeenCalled();
  });

  it('knows a texture held by a skin container, a material or a render target as referenced', () => {
    for (const where of ['containerLive', 'materialLive', 'rtLive'] as const) {
      const live = tex('b.ktx2');
      const copy = tex('b.ktx2');
      expect(rig([copy, live], { [where]: [live] }).run()).toBe(1);
      expect(live.dispose).not.toHaveBeenCalled();
      expect(copy.dispose).toHaveBeenCalledTimes(1);
    }
  });

  it('never frees a texture with no referenced twin: an entry nothing is known to use may still be used by what this does not see', () => {
    const only = tex('c.ktx2');
    const a = tex('d.ktx2');
    const b = tex('d.ktx2'); // two copies and neither referenced: unknown which, so neither goes
    expect(rig([only, a, b]).run()).toBe(0);
    expect(only.dispose).not.toHaveBeenCalled();
    expect(a.dispose).not.toHaveBeenCalled();
    expect(b.dispose).not.toHaveBeenCalled();
  });

  it('does not treat different textures as copies: another sampling mode, size or URL, a texture still loading, or one that is not from a URL', () => {
    const live = tex('e.ktx2');
    const others = [tex('e.ktx2', { samplingMode: 2 }), tex('e.ktx2', { width: 2048, height: 2048 }), tex('f.ktx2'), tex('e.ktx2', { isReady: false }), tex('e.ktx2', { source: 3 })];
    expect(rig([live, ...others], { sceneLive: [live] }).run()).toBe(0);
    for (const o of others) expect(o.dispose).not.toHaveBeenCalled();
  });

  it('frees every unreferenced copy when there are several', () => {
    const live = tex('g.ktx2');
    const copies = [tex('g.ktx2'), tex('g.ktx2')];
    expect(rig([copies[0] as Fake, live, copies[1] as Fake], { sceneLive: [live] }).run()).toBe(2);
  });
});
