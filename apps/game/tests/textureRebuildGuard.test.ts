// The rebuild guard (render/textureRebuildGuard.ts) over Babylon's real InternalTexture: its real `_rebuild`, `_swapAndDie` and `dispose`, with a fake engine that keeps the texture cache
// and makes proxies the way `createTexture` does (in the cache at once, loaded later). The scenarios are the ones the context-loss check showed one run in two: loads still running when a
// second restore rebuilds, or when the texture's last owner is disposed.
import { InternalTexture } from '@babylonjs/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { installTextureRebuildGuard } from '../src/render/textureRebuildGuard';

type Hw = { id: number; setUsage: () => void };
const hwOf = (t: InternalTexture): Hw | null => (t as unknown as { _hardwareTexture: Hw | null })._hardwareTexture;

class FakeEngine {
  readonly _internalTexturesCache: InternalTexture[] = [];
  readonly deleted: Hw[] = [];
  /** Loads that were started and have not ended. */
  readonly loading: { proxy: InternalTexture; onLoad: (t: InternalTexture) => void }[] = [];
  private n = 0;
  getLoadedTexturesCache(): InternalTexture[] { return this._internalTexturesCache; }
  _createHardwareTexture(): Hw { return { id: ++this.n, setUsage: () => undefined }; }
  _releaseTexture(t: InternalTexture): void {
    const hw = hwOf(t);
    if (hw) this.deleted.push(hw);
    const i = this._internalTexturesCache.indexOf(t);
    if (i !== -1) this._internalTexturesCache.splice(i, 1);
  }
  /** `createTexture` for a URL: a proxy in the cache at once; its load ends when the test says so. */
  createTexture(url: string, _a: unknown, _b: unknown, _c: unknown, _d: unknown, onLoad: (t: InternalTexture) => void): InternalTexture {
    const proxy = new InternalTexture(this as never, 1);
    proxy.url = url;
    this._internalTexturesCache.push(proxy);
    this.loading.push({ proxy, onLoad });
    return proxy;
  }
  /** A texture as a first load leaves it: ready, in the cache, with a GL object. */
  made(): InternalTexture {
    const t = new InternalTexture(this as never, 1);
    t.url = 'a.ktx2';
    t.isReady = true;
    this._internalTexturesCache.push(t);
    return t;
  }
  /** Babylon's `_rebuildInternalTextures`: every cache entry, a copy of the list taken first. */
  rebuildAll(): void { for (const t of this._internalTexturesCache.slice()) t._rebuild(); }
  /** Ends a load: the proxy is ready and its observers (Babylon's swap callback) run. */
  finish(proxy: InternalTexture): void {
    const i = this.loading.findIndex((l) => l.proxy === proxy);
    const [l] = this.loading.splice(i, 1);
    proxy.isReady = true;
    l?.onLoad(proxy);
  }
  finishAll(): void { for (const l of [...this.loading]) this.finish(l.proxy); }
}

describe('texture rebuild guard', () => {
  beforeAll(() => { installTextureRebuildGuard(); });

  it('a texture rebuilt twice (a second restore while the first rebuild loads) leaves only the texture in the cache', () => {
    const e = new FakeEngine();
    const t = e.made();
    e.rebuildAll(); // restore 1: t gets a proxy P1
    e.rebuildAll(); // restore 2, P1 still loading: the cache holds t and P1 and both are rebuilt
    e.finishAll();
    expect(e._internalTexturesCache).toEqual([t]); // without the guard: t and P1, resurrected by the swap of P1's own proxy
    expect(t.isReady).toBe(true);
    expect(hwOf(t)).not.toBeNull();
  });

  it('the newest request wins: the older load ending first neither marks the texture ready nor replaces its GL object', () => {
    const e = new FakeEngine();
    const t = e.made();
    t._rebuild();
    t._rebuild();
    const [first, second] = e.loading.map((l) => l.proxy);
    const stale = hwOf(first as InternalTexture);
    const good = hwOf(second as InternalTexture);
    e.finish(first as InternalTexture);
    return Promise.resolve().then(() => {
      expect(t.isReady).toBe(false); // without the guard: true, with the old context's texture
      expect(hwOf(t)).not.toBe(stale);
      expect(e.deleted).toContain(stale);
      e.finish(second as InternalTexture);
      expect(t.isReady).toBe(true);
      expect(hwOf(t)).toBe(good);
      expect(e._internalTexturesCache).toEqual([t]);
    });
  });

  it('the older load ending last does not replace the newer one\'s GL object', async () => {
    const e = new FakeEngine();
    const t = e.made();
    t._rebuild();
    t._rebuild();
    const [first, second] = e.loading.map((l) => l.proxy);
    const good = hwOf(second as InternalTexture);
    e.finish(second as InternalTexture);
    e.finish(first as InternalTexture);
    await Promise.resolve();
    expect(hwOf(t)).toBe(good);
    expect(t.isReady).toBe(true);
    expect(e._internalTexturesCache).toEqual([t]);
  });

  it('a texture disposed while its load runs is not put back into the cache, and the proxy\'s GL object is freed', () => {
    const e = new FakeEngine();
    const t = e.made();
    t._rebuild();
    const proxy = e.loading[0]?.proxy as InternalTexture;
    const loaded = hwOf(proxy);
    t.dispose(); // the unit dies; the last reference goes
    e.finishAll();
    expect(e._internalTexturesCache).toEqual([]); // without the guard: [t], with a GL object and no owner
    expect(e.deleted).toContain(loaded);
  });

  it('a texture something else shares is rebuilt as before: one load, swapped in', () => {
    const e = new FakeEngine();
    const t = e.made();
    t.incrementReferences();
    t._rebuild();
    e.finishAll();
    expect(e._internalTexturesCache).toEqual([t]);
    expect(t.isReady).toBe(true);
    expect(e.deleted).toEqual([]);
  });

  it('a proxy another texture shares is not freed under it', () => {
    const e = new FakeEngine();
    const t = e.made();
    t._rebuild();
    t._rebuild(); // the first proxy is now stale
    const [first] = e.loading.map((l) => l.proxy);
    (first as InternalTexture).incrementReferences(); // a texture made from the cache while it loaded holds it too
    e.finish(first as InternalTexture);
    expect(e.deleted).toEqual([]);
  });

  it('is installed once', () => {
    expect(installTextureRebuildGuard()).toBe(false);
  });
});
