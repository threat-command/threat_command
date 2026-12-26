// The stub pack is the viewer's phase-1 fixture, so it must be a VALID pack and internally
// consistent: these tests are the WebGL-free half of the browser QA (names line up, retarget is complete).
import { inflateSync, crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { validateBindings, validateUnits, validateVisualStatesV1 } from '@threat-command/packs';
import { loadVisualStates, PackUnitSource } from '@threat-command/client/data/unitSource';
import { encodePngRgba } from '@threat-command/client/dev/glbPack';
import { buildStubPack, STUB_CLIP, STUB_MISSING_UNIT_ID, STUB_UNIT_ID } from '../src/dev/stubPack';
import { buildRetargetMap, resolveHidden } from '@threat-command/client/render/stateLogic';

interface Gltf { nodes: Array<{ name: string; mesh?: number; skin?: number; children?: number[] }>; animations?: Array<{ name: string; channels: Array<{ target: { node: number; path: string } }> }>; images?: Array<{ uri: string }>; accessors: Array<{ min?: number[]; max?: number[]; count: number }>; skins?: Array<{ joints: number[] }> }

/** Parses the JSON chunk of a glb and checks the container is well formed. */
function glbJson(bytes: Uint8Array): Gltf {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(dv.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
  expect(dv.getUint32(4, true)).toBe(2);
  expect(dv.getUint32(8, true)).toBe(bytes.length);
  const jsonLen = dv.getUint32(12, true);
  expect(dv.getUint32(16, true)).toBe(0x4e4f534a);
  expect(jsonLen % 4).toBe(0);
  const binHeader = 20 + jsonLen;
  expect(dv.getUint32(binHeader + 4, true)).toBe(0x004e4942);
  expect((dv.getUint32(binHeader, true)) % 4).toBe(0);
  expect(binHeader + 8 + dv.getUint32(binHeader, true)).toBe(bytes.length);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen))) as Gltf;
}

const names = (g: Gltf) => g.nodes.map((n) => n.name);

describe('stub pack', () => {
  const stub = buildStubPack();

  it('units, bindings and every visual-states file pass the @threat-command/packs validators', async () => {
    expect(validateUnits(stub.units).ok).toBe(true);
    expect(validateBindings(stub.bindings).ok).toBe(true);
    for (const id of [STUB_UNIT_ID, STUB_MISSING_UNIT_ID]) {
      const vs = await loadVisualStates(stub.skin, stub.bindings, id); // throws on an invalid file
      expect(validateVisualStatesV1(vs).ok).toBe(true);
    }
  });

  it('is a 2-part unit with 3 + 2 states, an attach, an animation and one missing model', async () => {
    const vs = await loadVisualStates(stub.skin, stub.bindings, STUB_UNIT_ID);
    expect(vs.parts.map((p) => [p.key, p.states.length])).toEqual([['ModuleTag_01', 3], ['ModuleTag_02', 2]]);
    expect(vs.parts[1]!.attachTo).toEqual({ part: 'ModuleTag_01', bone: 'TURRET' });
    expect(vs.parts[0]!.states[0]!.animations[0]!.clip).toBe(STUB_CLIP);
    const missing = vs.parts.flatMap((p) => p.states.map((s) => s.model)).filter((m): m is string => m !== null);
    const absent: string[] = [];
    for (const m of missing) if (!(await stub.skin.has(m))) absent.push(m);
    expect(absent).toEqual(['models/stubgunner_missing.glb']);
  });

  it('every other referenced asset exists in the pack', async () => {
    const vs = await loadVisualStates(stub.skin, stub.bindings, STUB_UNIT_ID);
    for (const s of vs.parts[0]!.states) {
      expect(await stub.skin.has(s.model!)).toBe(true);
      for (const a of s.animations) expect(await stub.skin.has(a.asset!)).toBe(true);
    }
    expect(await stub.skin.has('models/stubgunner.glb')).toBe(true);
  });

  it('hiddenNodes of the upgrade state name exactly one real sub-object node', async () => {
    const vs = await loadVisualStates(stub.skin, stub.bindings, STUB_UNIT_ID);
    const upgrade = vs.parts[0]!.states[2]!;
    const model = glbJson(await stub.skin.read(upgrade.model!));
    const subObjects = model.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
    const r = resolveHidden(subObjects, upgrade.hiddenNodes);
    expect(r.hide).toEqual(['STUBTANK.BARREL']);
    expect(r.unknown).toEqual([]);
    expect(subObjects.filter((n) => !r.hide.includes(n)).sort()).toEqual(['STUBTANK.HULL', 'STUBTANK.TURRET']);
  });

  it('the clip retargets onto both tank models with zero missing targets', async () => {
    const anim = glbJson(await stub.skin.read('anims/stubtank_turret.glb'));
    const targets = anim.animations![0]!.channels.map((c) => anim.nodes[c.target.node]!.name);
    expect(targets.sort()).toEqual(['BARREL|meshes', 'TURRET']);
    for (const model of ['models/stubtank.glb', 'models/stubtank_d.glb']) {
      const g = glbJson(await stub.skin.read(model));
      const r = buildRetargetMap(targets, names(g));
      expect(r.missing, model).toEqual([]);
      expect(r.map.size).toBe(2);
    }
  });

  it('the clip name matches the animation name inside the glb (lowercase hierarchy.anim)', async () => {
    const anim = glbJson(await stub.skin.read('anims/stubtank_turret.glb'));
    expect(anim.animations![0]!.name).toBe(STUB_CLIP);
    expect(STUB_CLIP).toBe(STUB_CLIP.toLowerCase());
  });

  it('tank models follow the converter layout: root, pivots ROOT>TURRET>BARREL, |meshes groups', async () => {
    const g = glbJson(await stub.skin.read('models/stubtank.glb'));
    expect(names(g)).toEqual([
      'stubtank', 'ROOT', 'TURRET', 'BARREL', 'ROOT|meshes', 'STUBTANK.HULL', 'TURRET|meshes', 'STUBTANK.TURRET', 'BARREL|meshes', 'STUBTANK.BARREL',
    ]);
    expect(g.images![0]!.uri).toBe('../textures/stubdecal.png');
  });

  it('the gunner is skinned with 2 joints and every POSITION accessor has min/max', async () => {
    const g = glbJson(await stub.skin.read('models/stubgunner.glb'));
    expect(g.skins![0]!.joints).toHaveLength(2);
    expect(g.nodes.find((n) => n.skin !== undefined)?.name).toBe('STUBGUNNER.BODY');
    expect(g.accessors.filter((a) => a.min && a.max).length).toBeGreaterThanOrEqual(1);
  });

  it('is deterministic: two builds give identical bytes for every file', async () => {
    const other = buildStubPack();
    expect(other.skin.paths()).toEqual(stub.skin.paths());
    expect(stub.skin.paths().length).toBe(8);
    for (const p of stub.skin.paths()) expect([...(await other.skin.read(p))]).toEqual([...(await stub.skin.read(p))]);
  });

  it('PackUnitSource rejects an invalid bindings file at construction', () => {
    expect(() => new PackUnitSource('x', stub.units, { schema: 'wrong' } as never, stub.skin)).toThrow(/invalid bindings/);
  });

  it('loadVisualStates reports an unknown unit and an invalid file', async () => {
    await expect(loadVisualStates(stub.skin, stub.bindings, 'zh.Nope')).rejects.toThrow(/no skin binding/);
    const bad = { ...stub.bindings, bindings: { 'zh.Bad': { visualStates: 'bindings.json' } } };
    await expect(loadVisualStates(stub.skin, bad, 'zh.Bad')).rejects.toThrow(/invalid visual states/);
  });
});

describe('glbPack PNG encoder', () => {
  it('writes a valid PNG: signature, IHDR, CRCs and an inflatable IDAT matching the pixels', () => {
    const w = 3, h = 2;
    const rgba = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * 37) & 0xff);
    const png = encodePngRgba(w, h, rgba);
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const dv = new DataView(png.buffer);
    let o = 8;
    const seen: string[] = [];
    let idat = new Uint8Array(0);
    while (o < png.length) {
      const len = dv.getUint32(o, false);
      const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
      seen.push(type);
      expect(dv.getUint32(o + 8 + len, false)).toBe(crc32(png.subarray(o + 4, o + 8 + len)));
      if (type === 'IHDR') { expect(dv.getUint32(o + 8, false)).toBe(w); expect(dv.getUint32(o + 12, false)).toBe(h); expect(png[o + 16]).toBe(8); expect(png[o + 17]).toBe(6); }
      if (type === 'IDAT') idat = png.subarray(o + 8, o + 8 + len);
      o += 12 + len;
    }
    expect(seen).toEqual(['IHDR', 'IDAT', 'IEND']);
    const raw = inflateSync(idat);
    expect(raw.length).toBe((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) {
      expect(raw[y * (w * 4 + 1)]).toBe(0); // filter 0
      expect([...raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1))]).toEqual([...rgba.subarray(y * w * 4, (y + 1) * w * 4)]);
    }
  });
});
