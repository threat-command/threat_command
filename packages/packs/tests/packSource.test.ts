import { describe, expect, it } from 'vitest';
import { HttpPackSource, MemoryPackSource, PackNotFoundError, PackPathError, resolvePackPath } from '../src/packSource';

const bytes = (...n: number[]) => new Uint8Array(n);

describe('MemoryPackSource', () => {
  it('reads and reports files', async () => {
    const src = new MemoryPackSource({ 'models/a.glb': bytes(1, 2), 'textures/t.png': bytes(3) });
    expect([...(await src.read('models/a.glb'))]).toEqual([1, 2]);
    expect(await src.has('textures/t.png')).toBe(true);
    expect(await src.has('textures/none.png')).toBe(false);
    expect(src.paths()).toEqual(['models/a.glb', 'textures/t.png']);
  });
  it('rejects a missing file with PackNotFoundError', async () => {
    await expect(new MemoryPackSource().read('x/y')).rejects.toBeInstanceOf(PackNotFoundError);
  });
  it('rejects traversal and absolute paths on read, has and set', async () => {
    const src = new MemoryPackSource();
    await expect(src.read('../x')).rejects.toBeInstanceOf(PackPathError);
    await expect(src.has('/etc/passwd')).rejects.toBeInstanceOf(PackPathError);
    expect(() => src.set('a/../b', bytes(1))).toThrow(PackPathError);
  });
  it('accepts an iterable of entries and ArrayBuffers', async () => {
    const src = new MemoryPackSource([['a/b', bytes(9).buffer as ArrayBuffer]]);
    expect([...(await src.read('a/b'))]).toEqual([9]);
  });
});

describe('resolvePackPath', () => {
  it('resolves a glTF texture URI relative to the model file', () => {
    expect(resolvePackPath('models/avleopard.glb', '../textures/avleopard.png')).toBe('textures/avleopard.png');
  });
  it('resolves a sibling reference', () => {
    expect(resolvePackPath('models/a.glb', 'b.bin')).toBe('models/b.bin');
  });
  it('returns null when the reference leaves the pack root', () => {
    expect(resolvePackPath('models/a.glb', '../../x.png')).toBeNull();
  });
  it('returns null for absolute, scheme and backslash references', () => {
    expect(resolvePackPath('models/a.glb', '/x.png')).toBeNull();
    expect(resolvePackPath('models/a.glb', 'https://x/y.png')).toBeNull();
    expect(resolvePackPath('models/a.glb', '..\\x.png')).toBeNull();
  });
});

describe('HttpPackSource', () => {
  it('builds URLs under the base, encodes segments, and returns the body', async () => {
    const calls: string[] = [];
    const src = new HttpPackSource('http://h/packs/skin', async (url) => {
      calls.push(url);
      return { ok: true, status: 200, arrayBuffer: async () => bytes(7, 8).buffer as ArrayBuffer };
    });
    expect([...(await src.read('models/a b.glb'))]).toEqual([7, 8]);
    expect(calls).toEqual(['http://h/packs/skin/models/a%20b.glb']);
  });
  it('maps 404 to PackNotFoundError on read and false on has (HEAD)', async () => {
    const methods: Array<string | undefined> = [];
    const src = new HttpPackSource('http://h/p/', async (_u, init) => {
      methods.push(init?.method);
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    });
    await expect(src.read('a')).rejects.toBeInstanceOf(PackNotFoundError);
    expect(await src.has('a')).toBe(false);
    expect(methods).toEqual([undefined, 'HEAD']);
  });
  it('rejects unsafe paths before any request', async () => {
    let called = false;
    const src = new HttpPackSource('http://h/p', async () => { called = true; return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) }; });
    await expect(src.read('../x')).rejects.toBeInstanceOf(PackPathError);
    expect(called).toBe(false);
  });
  it('throws on other HTTP errors', async () => {
    const src = new HttpPackSource('http://h/p', async () => ({ ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) }));
    await expect(src.read('a')).rejects.toThrow(/HTTP 500/);
  });
});
