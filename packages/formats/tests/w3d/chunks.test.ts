import { describe, expect, it } from 'vitest';
import { walkChunks } from '../../src/w3d/chunks';
import type { ReadCtx } from '../../src/w3d/chunks';
import { readW3d } from '../../src/w3d/readW3d';
import { chunk, concat, hierarchyChunk, meshChunk, w3dFile, wrapper } from '../../src/testing/w3dBuilder';

function ctx(): ReadCtx {
  return { diagnostics: [] };
}

describe('w3d chunk walking', () => {
  it('lists sibling chunks and walks a nested wrapper', () => {
    const inner = [chunk(0x11, Uint8Array.of(1, 2, 3, 4)), chunk(0x12, Uint8Array.of(5, 6))];
    const bytes = concat(wrapper(0x10, inner), chunk(0x20, new Uint8Array(0)));
    const c = ctx();
    const top = walkChunks(bytes, 0, bytes.length, c);
    expect(top.map((x) => x.id)).toEqual([0x10, 0x20]);
    // the wrapper bit (MSB of the size) is masked: the payload is exactly the two children
    expect(top[0]!.end - top[0]!.start).toBe(8 + 4 + 8 + 2);
    const kids = walkChunks(bytes, top[0]!.start, top[0]!.end, c);
    expect(kids.map((x) => x.id)).toEqual([0x11, 0x12]);
    expect(kids.map((x) => x.end - x.start)).toEqual([4, 2]);
    expect(c.diagnostics).toEqual([]);
    expect(c.truncatedAt).toBeUndefined();
  });

  it('reports an overrunning chunk, records truncatedAt and keeps the chunks before it', () => {
    const good = chunk(0x30, Uint8Array.of(9, 9, 9, 9));
    // header claiming 1000 bytes with only 4 present
    const bad = concat(Uint8Array.of(0x31, 0, 0, 0, 0xe8, 0x03, 0, 0), Uint8Array.of(1, 2, 3, 4));
    const bytes = concat(good, bad);
    const c = ctx();
    const top = walkChunks(bytes, 0, bytes.length, c);
    expect(top.map((x) => x.id)).toEqual([0x30]);
    expect(c.truncatedAt).toBe(good.length);
    expect(c.diagnostics).toHaveLength(1);
    expect(c.diagnostics[0]).toMatchObject({ severity: 'error', code: 'chunk-overrun', offset: good.length });
  });

  it('reports a cut-off chunk header', () => {
    const bytes = concat(chunk(0x30, new Uint8Array(0)), Uint8Array.of(1, 2, 3));
    const c = ctx();
    const top = walkChunks(bytes, 0, bytes.length, c);
    expect(top).toHaveLength(1);
    expect(c.truncatedAt).toBe(8);
    expect(c.diagnostics[0]?.code).toBe('chunk-overrun');
  });

  it('readW3d keeps parsed content before a corrupt tail (the Saboteur shape) and never throws', () => {
    const mesh = meshChunk({ name: 'M', container: 'C', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2] });
    const hier = hierarchyChunk({ name: 'H', pivots: [{ name: 'ROOT', parent: -1 }] });
    const garbage = concat(Uint8Array.of(0xd0, 0xd7, 0x84, 0xbc, 0xac, 0x1b, 0x7e, 0x3f), new Uint8Array(40));
    const bytes = w3dFile(hier, mesh, garbage);
    const file = readW3d(bytes, 'broken.w3d');
    expect(file.hierarchies).toHaveLength(1);
    expect(file.meshes).toHaveLength(1);
    expect(file.truncatedAt).toBe(hier.length + mesh.length);
    expect(file.diagnostics.some((d) => d.code === 'chunk-overrun' && d.severity === 'error')).toBe(true);
  });

  it('readW3d survives arbitrary garbage and empty input', () => {
    const noise = Uint8Array.from({ length: 997 }, (_, i) => (i * 131 + 17) & 255);
    expect(() => readW3d(noise, 'noise.w3d')).not.toThrow();
    const empty = readW3d(new Uint8Array(0), 'empty.w3d');
    expect(empty.meshes).toHaveLength(0);
    expect(empty.diagnostics).toHaveLength(0);
  });

  it('gives an unsupported-chunk diagnostic for an unknown top-level chunk, not a throw', () => {
    const file = readW3d(w3dFile(chunk(0xb00, Uint8Array.of(1, 2, 3, 4))), 'shd.w3d');
    expect(file.diagnostics).toHaveLength(1);
    expect(file.diagnostics[0]).toMatchObject({ code: 'unsupported-chunk', severity: 'warning' });
  });
});
