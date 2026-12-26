import { describe, expect, it } from 'vitest';
import { readW3d } from '../../src/w3d/readW3d';
import { boxChunk, chunk, hierarchyChunk, hlodChunk, w3dFile, wrapper } from '../../src/testing/w3dBuilder';
import { W3D_CHUNK } from '../../src/w3d/ids';

describe('w3d hierarchy', () => {
  it('reads pivots with names, parents (0xFFFFFFFF = -1), translations and x y z w quaternions', () => {
    const bytes = w3dFile(
      hierarchyChunk({
        name: 'AVLEOPARD_SKL',
        pivots: [
          { name: 'ROOTTRANSFORM', parent: -1 },
          { name: 'CHASSIS', parent: 0, translation: [1, 2, 3] },
          { name: 'TURRET', parent: 1, translation: [0, 0, 4], rotation: [0, 0, 0.5, 0.75] },
        ],
      }),
    );
    const file = readW3d(bytes, 'avleopard.w3d');
    expect(file.diagnostics).toEqual([]);
    expect(file.hierarchies).toHaveLength(1);
    const h = file.hierarchies[0]!;
    expect(h.name).toBe('AVLEOPARD_SKL');
    expect(h.pivots.map((p) => p.name)).toEqual(['ROOTTRANSFORM', 'CHASSIS', 'TURRET']);
    expect(h.pivots.map((p) => p.parent)).toEqual([-1, 0, 1]);
    expect(h.pivots[1]!.translation).toEqual([1, 2, 3]);
    // stored x, y, z, w -- w is last
    expect(h.pivots[2]!.rotation).toEqual([0, 0, 0.5, 0.75]);
    expect(h.pivots[0]!.rotation).toEqual([0, 0, 0, 1]);
  });

  it('warns when the header pivot count disagrees with the pivot chunk', () => {
    const header = new Uint8Array(36);
    header[4] = 72; // name 'H'
    new DataView(header.buffer).setUint32(20, 5, true); // header claims 5 pivots
    const pivots = new Uint8Array(60); // the chunk holds 1
    const bytes = w3dFile(wrapper(W3D_CHUNK.HIERARCHY, [chunk(W3D_CHUNK.HIERARCHY_HEADER, header), chunk(W3D_CHUNK.PIVOTS, pivots)]));
    const file = readW3d(bytes, 'h.w3d');
    expect(file.hierarchies[0]!.name).toBe('H');
    expect(file.hierarchies[0]!.pivots).toHaveLength(1);
    expect(file.diagnostics.map((d) => d.code)).toEqual(['pivot-count-mismatch']);
  });
});

describe('w3d hlod and boxes', () => {
  it('keeps every LOD array in file order; the last one is the top (most detailed) LOD', () => {
    const bytes = w3dFile(
      hlodChunk({
        name: 'AVLEOPARD',
        hierarchyName: 'AVLEOPARD_SKL',
        lods: [
          { maxScreenSize: 100, subObjects: [{ boneIndex: 1, name: 'AVLEOPARD.LOW' }] },
          {
            maxScreenSize: 9999,
            subObjects: [
              { boneIndex: 1, name: 'AVLEOPARD.CHASSIS' },
              { boneIndex: 2, name: 'AVLEOPARD.TURRET' },
            ],
          },
        ],
      }),
    );
    const file = readW3d(bytes, 'avleopard.w3d');
    expect(file.diagnostics).toEqual([]);
    const h = file.hlods[0]!;
    expect(h.name).toBe('AVLEOPARD');
    expect(h.hierarchyName).toBe('AVLEOPARD_SKL');
    expect(h.lods).toHaveLength(2);
    expect(h.lods[0]!.subObjects.map((s) => s.name)).toEqual(['AVLEOPARD.LOW']);
    expect(h.lods[0]!.maxScreenSize).toBe(100);
    const top = h.lods[h.lods.length - 1]!;
    expect(top.subObjects).toEqual([
      { boneIndex: 1, name: 'AVLEOPARD.CHASSIS' },
      { boneIndex: 2, name: 'AVLEOPARD.TURRET' },
    ]);
    expect(top.maxScreenSize).toBe(9999);
  });

  it('reads sub-object names of up to 32 bytes including a trailing tab', () => {
    const name = 'NVOVRLRD.TREADSR02\t';
    const file = readW3d(w3dFile(hlodChunk({ name: 'NVOVRLRD', hierarchyName: '', lods: [{ subObjects: [{ boneIndex: 0, name }] }] })), 'x.w3d');
    expect(file.hlods[0]!.lods[0]!.subObjects[0]!.name).toBe(name);
    expect(file.hlods[0]!.hierarchyName).toBe('');
  });

  it('reads BOX chunks', () => {
    const file = readW3d(w3dFile(boxChunk({ name: 'AVLEOPARD.PICKBOX', center: [1, 2, 3], extent: [4, 5, 6] })), 'x.w3d');
    expect(file.boxes).toEqual([{ name: 'AVLEOPARD.PICKBOX', attributes: 0, center: [1, 2, 3], extent: [4, 5, 6] }]);
  });

  it('skips emitter chunks with an info diagnostic', () => {
    const file = readW3d(w3dFile(chunk(W3D_CHUNK.EMITTER, new Uint8Array(16))), 'fx.w3d');
    expect(file.meshes).toHaveLength(0);
    expect(file.diagnostics).toEqual([{ severity: 'info', code: 'emitter-skipped', message: expect.any(String), offset: 0 }]);
  });
});
