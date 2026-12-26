// The GL call wrappers of the flight recorder (flight/glHooks.ts): what each allocation event says, and that the wrapped call still gets its arguments and returns its result.
import { describe, expect, it } from 'vitest';
import { boundTexture, instrumentGl } from '../src/flight/glHooks';
import type { GlSink } from '../src/flight/glHooks';

interface Seen { kind: string; data: Record<string, unknown> }

function rig() {
  const calls: { name: string; args: unknown[] }[] = [];
  const seen: Seen[] = [];
  const lose = { loseContext: () => { calls.push({ name: 'loseContext', args: [] }); } };
  const gl: Record<string, unknown> = {
    TEXTURE_BINDING_2D: 0x8069,
    getParameter: (p: number) => (p === 0x8069 ? { tex: 'bound-2d' } : null),
    texImage2D: (...args: unknown[]) => { calls.push({ name: 'texImage2D', args }); return 'tex-result'; },
    texStorage2D: (...args: unknown[]) => { calls.push({ name: 'texStorage2D', args }); },
    compressedTexImage2D: (...args: unknown[]) => { calls.push({ name: 'compressedTexImage2D', args }); },
    renderbufferStorageMultisample: (...args: unknown[]) => { calls.push({ name: 'rbm', args }); },
    linkProgram: (...args: unknown[]) => { calls.push({ name: 'linkProgram', args }); },
    getExtension: (n: string) => (n === 'WEBGL_lose_context' ? lose : null),
  };
  let forced = 0;
  let clock = 0;
  const sink: GlSink = {
    now: () => (clock += 3),
    alloc: (kind, data) => { seen.push({ kind, data }); },
    shader: (kind, ms) => { seen.push({ kind: `shader-${kind}`, data: { ms } }); },
    forced: () => { forced++; },
    label: (target, source) => (source === undefined ? `bound@${target}` : 'source'),
  };
  return { gl, calls, seen, sink, lose, forcedCount: () => forced };
}

describe('instrumentGl', () => {
  it('records a texImage2D at level 0 with its size and bytes, passes the arguments and the result through, and ignores deeper mip levels', () => {
    const r = rig();
    instrumentGl(r.gl, 'webgl2', r.sink);
    const out = (r.gl.texImage2D as (...a: unknown[]) => unknown)(0x0de1, 0, 0x8058, 2048, 1024, 0, 0x1908, 0x1401, null);
    expect(out).toBe('tex-result');
    expect(r.calls[0]).toEqual({ name: 'texImage2D', args: [0x0de1, 0, 0x8058, 2048, 1024, 0, 0x1908, 0x1401, null] });
    expect(r.seen).toEqual([{ kind: 'tex', data: { api: 'webgl2', label: 'bound@3553', w: 2048, h: 1024, format: 'RGBA8', bytes: 8_388_608, levels: 1, empty: true, call: 'texImage2D' } }]);
    (r.gl.texImage2D as (...a: unknown[]) => unknown)(0x0de1, 3, 0x8058, 256, 128, 0, 0x1908, 0x1401, null);
    expect(r.seen).toHaveLength(1);
  });

  it('reads the size of an image source for the six-argument form', () => {
    const r = rig();
    instrumentGl(r.gl, 'webgl2', r.sink);
    (r.gl.texImage2D as (...a: unknown[]) => unknown)(0x0de1, 0, 0x1908, 0x1908, 0x1401, { width: 64, height: 32 });
    expect(r.seen[0]?.data).toMatchObject({ w: 64, h: 32, format: 'RGBA', bytes: 8192, empty: false, label: 'source' });
  });

  it('counts a whole mip chain for texStorage2D, and a compressed texture in its own format', () => {
    const r = rig();
    instrumentGl(r.gl, 'webgl2', r.sink);
    (r.gl.texStorage2D as (...a: unknown[]) => unknown)(0x0de1, 3, 0x8058, 4, 4);
    (r.gl.compressedTexImage2D as (...a: unknown[]) => unknown)(0x0de1, 0, 0x93b0, 2048, 2048, 0, new Uint8Array(10));
    expect(r.seen.map((s) => [s.data.call, s.data.format, s.data.bytes])).toEqual([['texStorage2D', 'RGBA8', 84], ['compressedTexImage2D', 'ASTC_4x4', 4_194_304]]);
  });

  it('records a multisampled renderbuffer and times a program link', () => {
    const r = rig();
    instrumentGl(r.gl, 'webgl2', r.sink);
    (r.gl.renderbufferStorageMultisample as (...a: unknown[]) => unknown)(0x8d41, 4, 0x88f0, 1000, 500);
    (r.gl.linkProgram as (...a: unknown[]) => unknown)({});
    expect(r.seen[0]).toMatchObject({ kind: 'rb', data: { w: 1000, h: 500, format: 'DEPTH24_STENCIL8 x4', bytes: 8_000_000 } });
    expect(r.seen[1]).toEqual({ kind: 'shader-link', data: { ms: 3 } });
  });

  it('says when the page itself calls loseContext, once per extension object, and still loses the context', () => {
    const r = rig();
    instrumentGl(r.gl, 'webgl2', r.sink);
    const ext1 = (r.gl.getExtension as (n: string) => { loseContext(): void })('WEBGL_lose_context');
    const ext2 = (r.gl.getExtension as (n: string) => { loseContext(): void })('WEBGL_lose_context');
    expect(ext1).toBe(r.lose);
    expect(ext2).toBe(r.lose);
    ext2.loseContext();
    expect(r.forcedCount()).toBe(1);
    expect(r.calls.filter((c) => c.name === 'loseContext')).toHaveLength(1);
  });

  it('instruments a context once, and a failing sink never breaks the call', () => {
    const r = rig();
    instrumentGl(r.gl, 'webgl2', r.sink);
    const wrapped = r.gl.texImage2D;
    instrumentGl(r.gl, 'webgl2', r.sink);
    expect(r.gl.texImage2D).toBe(wrapped);
    const r2 = rig();
    instrumentGl(r2.gl, 'webgl2', { ...r2.sink, alloc: () => { throw new Error('boom'); } });
    expect((r2.gl.texImage2D as (...a: unknown[]) => unknown)(0x0de1, 0, 0x8058, 4, 4, 0, 0x1908, 0x1401, null)).toBe('tex-result');
  });

  it('boundTexture reads the binding for the target', () => {
    const r = rig();
    expect(boundTexture(r.gl, 0x0de1)).toEqual({ tex: 'bound-2d' });
    expect(boundTexture(r.gl, 0x1234)).toBeNull();
  });
});
