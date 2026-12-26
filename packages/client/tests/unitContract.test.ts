// Checks the Sabre pilot unit pack against docs/formats/unit-asset-contract.md: the pack opens the way
// `?pack=<url>` opens it, every model is valid glTF, and the models carry the named nodes, budgets,
// team-colour material, grounding and facing (+X, as the engine and Zero Hour models use) the contract requires.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as validatorModule from 'gltf-validator';
import { describe, expect, it } from 'vitest';
import { PackNotFoundError, validatePackManifest, type PackSource, type VisualStatesV0 } from '@threat-command/packs';
import { openPackSource } from '../src/data/unitSource';

const PACK_DIR = fileURLToPath(new URL('../../../content/packs/u2050-argent-pilot/', import.meta.url));
/** Per-file budgets from the contract: LOD0 is the close-up model, the rest are at the game-zoom (LOD1) budget. */
const BUDGET: Record<string, { tris: [number, number]; texture: number }> = {
  'models/sabre.glb': { tris: [8000, 60000], texture: 4096 },
  'models/sabre_lod1.glb': { tris: [6000, 8000], texture: 2048 },
  'models/sabre_damaged.glb': { tris: [6000, 8000], texture: 2048 },
  'models/sabre_wreck.glb': { tris: [6000, 8000], texture: 2048 },
};

class FsPackSource implements PackSource {
  constructor(private readonly root: string) {}
  async read(path: string): Promise<Uint8Array> {
    try { return new Uint8Array(await readFile(this.root + path)); } catch { throw new PackNotFoundError(path); }
  }
  async has(path: string): Promise<boolean> { try { await this.read(path); return true; } catch { return false; } }
}

interface Node { name: string; children?: number[]; mesh?: number; translation?: number[]; rotation?: number[]; scale?: number[] }
interface Gltf {
  nodes: Node[]; scenes: { nodes: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  materials?: { name?: string; extras?: { gen?: { teamColor?: string; teamMask?: string } } }[];
  images?: { bufferView: number; mimeType: string; name?: string }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
  animations?: { name: string; channels: { target: { node: number; path: string } }[] }[];
}
interface Glb { json: Gltf; bin: Uint8Array }

function parseGlb(bytes: Uint8Array): Glb {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(dv.getUint32(0, true)).toBe(0x46546c67);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen))) as Gltf;
  const binStart = 20 + jsonLen + 8;
  return { json, bin: bytes.subarray(binStart, binStart + dv.getUint32(20 + jsonLen, true)) };
}

/** Width and height of an embedded JPEG (SOFn marker) or PNG (IHDR). */
function imageSize(b: Uint8Array, mime: string): [number, number] {
  if (mime === 'image/png') { const dv = new DataView(b.buffer, b.byteOffset); return [dv.getUint32(16), dv.getUint32(20)]; }
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1] ?? 0; const len = ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return [((b[i + 7] ?? 0) << 8) | (b[i + 8] ?? 0), ((b[i + 5] ?? 0) << 8) | (b[i + 6] ?? 0)];
    }
    i += 2 + len;
  }
  throw new Error('no JPEG frame header');
}

const parents = (g: Gltf): Map<number, number> => {
  const m = new Map<number, number>();
  g.nodes.forEach((n, i) => n.children?.forEach((c) => m.set(c, i)));
  return m;
};
const byName = (g: Gltf, name: string): number => {
  const i = g.nodes.findIndex((n) => n.name === name);
  expect(i, `node ${name}`).toBeGreaterThanOrEqual(0);
  return i;
};
type Mat = number[]; // column-major 4x4
const mul = (a: Mat, b: Mat): Mat => {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += (a[k * 4 + r] as number) * (b[c * 4 + k] as number);
  return o;
};
const localMatrix = (n: Node): Mat => {
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]; const [sx, sy, sz] = n.scale ?? [1, 1, 1]; const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * (sx ?? 1), 2 * (x * y + z * w) * (sx ?? 1), 2 * (x * z - y * w) * (sx ?? 1), 0,
    2 * (x * y - z * w) * (sy ?? 1), (1 - 2 * (x * x + z * z)) * (sy ?? 1), 2 * (y * z + x * w) * (sy ?? 1), 0,
    2 * (x * z + y * w) * (sz ?? 1), 2 * (y * z - x * w) * (sz ?? 1), (1 - 2 * (x * x + y * y)) * (sz ?? 1), 0,
    tx ?? 0, ty ?? 0, tz ?? 0, 1,
  ];
};
/** World matrix of a node through its whole parent chain, root rotation included (frame F puts a rotation on the root). */
const worldMatrix = (g: Gltf, i: number, par = parents(g)): Mat => {
  const m = localMatrix(g.nodes[i] as Node);
  const p = par.get(i);
  return p === undefined ? m : mul(worldMatrix(g, p, par), m);
};
const transformPoint = (m: Mat, p: number[]): number[] => [0, 1, 2].map((r) => (m[r] as number) * (p[0] as number) + (m[4 + r] as number) * (p[1] as number) + (m[8 + r] as number) * (p[2] as number) + (m[12 + r] as number));
/** World position of a node's origin: [x forward, y up, z lateral] in glTF's frame. */
const worldPos = (g: Gltf, i: number, par = parents(g)): number[] => transformPoint(worldMatrix(g, i, par), [0, 0, 0]);
const triangles = (g: Gltf): number => g.meshes.reduce((s, m) => s + m.primitives.reduce((t, p) => t + (p.indices === undefined ? 0 : (g.accessors[p.indices]?.count ?? 0) / 3), 0), 0);

const validator = (validatorModule as unknown as { default?: unknown }).default ?? validatorModule;
const validateBytes = (validator as { validateBytes(d: Uint8Array, o?: unknown): Promise<{ issues: { numErrors: number; messages: { code: string; message: string }[] } }> }).validateBytes;

const pack = new FsPackSource(PACK_DIR);

async function sabreStates(): Promise<VisualStatesV0> {
  const source = await openPackSource('u2050 pilot', pack);
  return (await source.load('u2050.Sabre')).visualStates;
}

describe('Sabre pilot unit pack (unit asset contract v0)', () => {
  it('is a valid unit pack that the viewer can open', async () => {
    const manifest = validatePackManifest(JSON.parse(new TextDecoder().decode(await pack.read('pack.json'))));
    expect(manifest.ok).toBe(true);
    expect(manifest.value?.kind).toBe('unit');
    const source = await openPackSource('u2050 pilot', pack);
    expect((await source.units()).units.map((u) => u.id).sort()).toEqual(['u2050.Sabre', 'u2050.SabreWreck']);
    expect((await source.load('u2050.SabreWreck')).visualStates.parts[0]?.states[0]?.model).toBe('models/sabre_wreck.glb');
  });

  for (const file of [...Object.keys(BUDGET), 'anims/sabre.glb']) {
    it(`${file} passes gltf-validator with no errors`, async () => {
      const report = await validateBytes(await pack.read(file), { maxIssues: 20 });
      expect(report.issues.messages.filter(() => report.issues.numErrors > 0)).toEqual([]);
      expect(report.issues.numErrors).toBe(0);
    });
  }

  for (const file of Object.keys(BUDGET)) {
    const budget = BUDGET[file] as { tris: [number, number]; texture: number };
    it(`${file} has the contract's nodes, budget and textures`, async () => {
      const { json: g, bin } = parseGlb(await pack.read(file));
      const par = parents(g);
      const root = byName(g, 'SABRE');
      expect(g.scenes[0]?.nodes).toContain(root);
      // frame F: the root carries W3D's -90 degrees about X, [-0.7071068, 0, 0, 0.7071068]
      const q = g.nodes[root]?.rotation ?? [0, 0, 0, 1];
      [-0.7071068, 0, 0, 0.7071068].forEach((v, k) => expect(q[k] as number).toBeCloseTo(v, 5));
      for (const n of g.nodes) if (n.name !== 'SABRE') expect(n.rotation === undefined || n.name.startsWith('MUZZLE') || n.name.startsWith('EXHAUST')).toBe(true); // pivots keep identity rotation
      const hull = byName(g, 'HULL'), turret = byName(g, 'TURRET'), barrel = byName(g, 'BARREL');
      expect(par.get(hull)).toBe(root);
      expect(par.get(turret)).toBe(hull);
      expect(par.get(barrel)).toBe(turret);
      expect(par.get(byName(g, 'MUZZLE01'))).toBe(barrel);
      for (const n of ['EXHAUST01', 'SMOKE01', 'FIRE01']) expect(par.get(byName(g, n))).toBe(hull);
      const tris = triangles(g);
      expect(tris).toBeGreaterThanOrEqual(budget.tris[0]);
      expect(tris).toBeLessThanOrEqual(budget.tris[1]);
      expect(g.images?.length ?? 0).toBeGreaterThan(0);
      for (const im of g.images ?? []) {
        const bv = g.bufferViews[im.bufferView] as { byteOffset?: number; byteLength: number };
        const [w, h] = imageSize(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength), im.mimeType);
        expect(Math.max(w, h)).toBeLessThanOrEqual(budget.texture);
      }
      // team paint: every part's material names a mask file in the pack, as a texture-route team colour; no `_team` material or image is left
      const masked = (g.materials ?? []).filter((m) => m.extras?.gen?.teamColor === 'texture');
      if (file === 'models/sabre_wreck.glb') expect(masked).toEqual([]); // the wreck's part is teamColor:false and has no mask
      else expect(masked.length).toBeGreaterThan(0);
      for (const m of masked) {
        const mask = m.extras?.gen?.teamMask ?? '';
        expect(mask).toMatch(/^textures\/sabre_[a-z0-9_]+_team\.png$/);
        expect(mask.includes('_lod1')).toBe(file !== 'models/sabre.glb'); // LOD1 and damaged share LOD1's masks
        expect(await pack.has(mask), mask).toBe(true);
      }
      expect((g.materials ?? []).some((m) => /_team$/.test(m.name ?? ''))).toBe(false);
      expect((g.images ?? []).some((im) => /_team$/.test(im.name ?? ''))).toBe(false);
      // grounded, through the whole transform path (the root's rotation included): the hull mesh's lowest world point sits on the ground (glTF y = 0)
      const hullMesh = g.meshes[g.nodes[hull]?.mesh ?? -1];
      const wm = worldMatrix(g, hull, par);
      let minY = Infinity;
      for (const p of hullMesh?.primitives ?? []) {
        const acc = g.accessors[p.attributes.POSITION ?? -1] as { min?: number[]; max?: number[] };
        for (const cx of [acc.min?.[0], acc.max?.[0]]) for (const cy of [acc.min?.[1], acc.max?.[1]]) for (const cz of [acc.min?.[2], acc.max?.[2]]) {
          minY = Math.min(minY, transformPoint(wm, [cx ?? 0, cy ?? 0, cz ?? 0])[1] as number);
        }
      }
      expect(Math.abs(minY)).toBeLessThan(0.05);
    });
  }

  it('faces +X: the muzzle is ahead of the turret pivot, which sits on the centre line', async () => {
    const { json: g } = parseGlb(await pack.read('models/sabre.glb'));
    const muzzle = worldPos(g, byName(g, 'MUZZLE01')), turret = worldPos(g, byName(g, 'TURRET'));
    expect(muzzle[0]).toBeGreaterThan((turret[0] ?? 0) + 2);
    expect(Math.abs(muzzle[2] ?? 99)).toBeLessThan(0.3);
    expect(Math.abs(turret[2] ?? 99)).toBeLessThan(0.3);
  });

  it('names turret nodes and an animation clip that exist', async () => {
    const vs = await sabreStates();
    const { json: model } = parseGlb(await pack.read('models/sabre.glb'));
    const state = vs.parts[0]?.states[0];
    for (const t of state?.turrets ?? []) for (const n of [t.yawNode, t.pitchNode]) if (n) byName(model, n);
    const ref = state?.animations[0];
    expect(ref?.asset).toBe('anims/sabre.glb');
    const { json: anim } = parseGlb(await pack.read(ref?.asset ?? ''));
    const clip = anim.animations?.find((a) => a.name === ref?.clip);
    expect(clip, `clip ${ref?.clip}`).toBeDefined();
    const targets = new Set(clip?.channels.map((c) => anim.nodes[c.target.node]?.name));
    expect([...targets].sort()).toEqual(['TURRET']);   // the idle clip scans the turret; a tank has nothing else to spin
  });
});
