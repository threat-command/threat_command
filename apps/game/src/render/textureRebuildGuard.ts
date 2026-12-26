// Owner: render. Babylon's texture rebuild after a context loss is not safe against a second rebuild or a dispose while its loads are in flight. Three faults, one cause, found with the
// context-loss check (`docs/client/context-loss.md`, "Orphans and the second pass"):
//
// Babylon rebuilds a URL texture T by creating a proxy P (a new internal texture, in the engine's cache with the same url) that loads the file; when the load ends it runs
// `P._swapAndDie(T)`: T takes P's GL object, P leaves the cache, and the load's callback then sets `T.isReady = true`. A KTX2 decode runs for seconds. In that time:
//
//  1. A second restore rebuilds again. `_rebuildInternalTextures` walks the whole cache, and the cache now holds P next to T. So T gets a second proxy P2, and P (an unfinished proxy) gets
//     a proxy of its own, P'. When P' ends, `P'._swapAndDie(P)` puts P back into the cache (`if (cache.indexOf(target) === -1) cache.push(target)`) with a GL object and no owner: an
//     orphan, a second copy of T's texture, 5 to 22 MB, that nothing references and that `textureLeaks.ts` could only free once a later purge saw it.
//  2. P, started in the earlier context, can end first (or last): it marks T ready (`isReady = true`) with a GL object of a context that is gone while P2 is still loading, or lands
//     after P2 and replaces the good texture with the dead one. The recovery's audit then finds "ready" textures that are not textures and needs a second pass to rebuild them.
//  3. T is disposed while P loads (a unit dies and its instance disposes its cloned textures: the last reference goes, `_releaseTexture` takes T out of the cache). The swap puts T back
//     into the cache, owned by nobody.
//
// The guard makes the newest rebuild request of a texture the only one that counts:
//  - `_rebuild` on a proxy that is still loading does nothing (the texture it belongs to is rebuilt itself, and that request replaces this one);
//  - `_rebuild` on a texture numbers the request and tags the proxies it made;
//  - `_swapAndDie` of a proxy whose request has been replaced, or into a texture that was disposed, frees the proxy and its GL object and changes nothing else; the texture is kept
//    not ready until the newest request ends.
// A proxy someone else also holds (`_references` over 1: a texture created from the cache while it loaded shares it) is left to Babylon's own behaviour, so it is never freed under them.
import { InternalTexture } from '@babylonjs/core';

interface Tex {
  _references?: number;
  isReady?: boolean;
  _engine: { getLoadedTexturesCache(): Tex[]; _releaseTexture(t: unknown): void };
  _rebuild(): void;
  _swapAndDie(target: Tex, swapAll?: boolean): void;
}

interface RequestState { latest: number; done: number }

const GUARDED = Symbol.for('gen.textureRebuildGuard');

/** Idempotent; the guard is correct at any time, so it is never removed. Returns true when this call installed it. */
export function installTextureRebuildGuard(proto: object = InternalTexture.prototype): boolean {
  const p = proto as Tex & Record<symbol, unknown>;
  if (p[GUARDED] === true) return false;
  const requests = new WeakMap<Tex, RequestState>();
  const proxyOf = new WeakMap<Tex, { target: Tex; seq: number }>();
  const soleOwner = (t: Tex): boolean => (t._references ?? 1) <= 1;
  const free = (t: Tex): void => { t._engine._releaseTexture(t); };

  const rebuild = p._rebuild;
  p._rebuild = function (this: Tex): void {
    // an unfinished proxy of another texture's rebuild: that texture is rebuilt on its own and its newest request replaces this one
    if (proxyOf.has(this) && this.isReady !== true && soleOwner(this)) return;
    let st = requests.get(this);
    if (!st) { st = { latest: 0, done: 0 }; requests.set(this, st); }
    const seq = ++st.latest;
    const cache = this._engine.getLoadedTexturesCache();
    const before = new Set(cache);
    rebuild.call(this);
    for (const e of cache) if (!before.has(e)) proxyOf.set(e, { target: this, seq });
  };

  const swap = p._swapAndDie;
  p._swapAndDie = function (this: Tex, target: Tex, swapAll?: boolean): void {
    // the texture was disposed while this loaded: swapping would put a dead texture back into the cache
    if (typeof target._references === 'number' && target._references <= 0) { free(this); return; }
    const link = proxyOf.get(this);
    const st = link !== undefined && link.target === target ? requests.get(target) : undefined;
    if (link !== undefined && st !== undefined && soleOwner(this)) {
      if (link.seq !== st.latest) {
        // a newer request exists: this one may come from a context that is gone. The load's callback marks the target ready right after this returns; undo that while the newer one runs
        free(this);
        proxyOf.delete(this);
        queueMicrotask(() => { if (st.done < st.latest) target.isReady = false; });
        return;
      }
      st.done = link.seq;
    }
    swap.call(this, target, swapAll);
    if (link !== undefined) proxyOf.delete(this);
  };
  p[GUARDED] = true;
  return true;
}
