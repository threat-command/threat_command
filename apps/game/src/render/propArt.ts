// The real art of the map props (docs/plans/map-props-art.md 0): a `PropMeshProvider` that reads the glb variants a release ships (`models/prop/<Name>_<n>.glb`, far levels of
// detail `<Name>_<n>_far.glb`, the bridge kit `models/bridge/<Name>_<Piece>_<n>.glb`; tools/skin-art/build_props.py makes them, tools/ship packs them) and hands the prop
// layer their geometry with ONE material set per texture page. Each page's glbs embed the same atlas (gltfpack names its textures by content, so the release holds one copy): the
// first glb of a page is loaded with its materials, every other with `skipMaterials`, so a page's textures are decoded and uploaded once however many variants use it. A family is one
// page (`prop:trees`) unless its sheets need more than 2048 x 2048 (the village: `prop:village`, `prop:village#1`, ...); the glb's material name says which page it uses.
// The family materials carry the tint plugin (propTint.ts): vertex red is the tint weight, green a baked shade.
//
// The layer's `build` is synchronous, so everything a map needs is loaded first (`prepare`). A template the release has no art for is not this provider's: the composite in
// `CompositePropProvider` falls back to the stand-ins for it.
import { Constants, LoadAssetContainerAsync, Mesh, RawTexture, Vector3, VertexBuffer, VertexData, type AbstractMesh, type AssetContainer, type Material, type Scene } from '@babylonjs/core';
import { packRawBytes, releaseKtx2Bytes, tierBytes } from '@threat-command/client/render/textureBytes';
import { resolvePackPath, type ContentIndexV0, type PackSource } from '@threat-command/packs';
import { configureDecoders, textureMimeOfPath } from '@threat-command/client/render/decoders';
import { materialExtras, missingTextureDataUrl } from '@threat-command/client/render/materials';
import { decodePng } from '@threat-command/formats';
import type { SeasonId } from '@threat-command/client/look/season';
import type { BridgeKit, BridgeKitPart } from '@threat-command/client/map/bridgeLayer';
import type { PropMeshProvider, PropVariantPart } from './propLayer';
import { propTintOf, withPropTint } from './propTint';
import { PROP_ENTRIES, propModelOf } from './propStandIns';

/** The far level of detail starts this far from the camera's ground point (map-props-art.md 1: "far LOD from 400 units"). */
export const PROP_FAR_FROM = 400;
/**
 * Where a class's far level of detail starts when it is not `PROP_FAR_FROM`. Buildings (about 450 triangles far, 2k to 15k near) switch at 600 units from the camera's ground
 * point: up to EA's widest camera (310 above the ground; the screen's top corners 490 to 550 away on a 16:9 or 16:10 screen, culled at 1.05 times that) every building in view
 * draws its full model, and the 2050 camera, which rises to 500 (content/games/2050.json), draws the top of its widest view, where a building is a hundred pixels or less, with
 * the far models. Measured 2026-10-26 with 300 buildings in view: about 0.6M building triangles and 0.8M in the shadow pass with the far models, 0.9M and 1.1M without.
 */
export const PROP_FAR_FROM_CLASS: Readonly<Record<string, number>> = { building: 600, 'building-large': 600 };
export const farFromOf = (template: string): number => PROP_FAR_FROM_CLASS[PROP_ENTRIES[template]?.class ?? ''] ?? PROP_FAR_FROM;

/** The glb files of one template in a release. */
export interface PropArtFiles {
  family: string;
  /** models/prop/<Name>_<n>.glb, by n. */
  variants: string[];
  /** models/prop/<Name>_<n>_far.glb, by n (empty: no far level of detail). */
  far: string[];
  /** A bridge kit's pieces: models/bridge/<Name>_<Piece>_<n>.glb, by piece and n. */
  pieces: Record<string, string[]>;
}

/** Where the provider gets its files: the content downloader in the game, a plain pack in a test. */
export interface PropArtSource {
  files(template: string): PropArtFiles | null;
  /** Makes the template's files readable (the downloader fetches its group); resolves at once for local files. */
  ensure(template: string): Promise<void>;
  /** Whether `ensure` would find them all here, with nothing to download. Absent where nothing ever is. */
  stored?(template: string): Promise<boolean>;
  pack(template: string): PackSource;
}

const trailingNumber = (p: string): number => Number(/_(\d+)(?:_far)?\.glb$/.exec(p)?.[1] ?? 0);

/** Every template of a release index that has prop art (a unit entry with a `family`), with its files sorted by variant. Pure. */
export function propArtFiles(index: ContentIndexV0): Map<string, PropArtFiles & { pack: string; group: string }> {
  const out = new Map<string, PropArtFiles & { pack: string; group: string }>();
  for (const [id, u] of Object.entries(index.units)) {
    if (u.family === undefined) continue;
    const e: PropArtFiles & { pack: string; group: string } = { family: u.family, variants: [], far: [], pieces: {}, pack: u.pack, group: u.group };
    for (const ref of index.groups[u.group]?.files ?? []) {
      const at = ref.indexOf(':');
      if (ref.slice(0, at) !== u.pack) continue;
      const path = ref.slice(at + 1);
      if (!path.endsWith('.glb')) continue;
      const bridge = /^models\/bridge\/[^/_]+_([A-Za-z]+)_\d+\.glb$/.exec(path);
      if (bridge !== null) { (e.pieces[bridge[1] as string] ??= []).push(path); continue; }
      if (!path.startsWith('models/prop/')) continue;
      (path.endsWith('_far.glb') ? e.far : e.variants).push(path);
    }
    const byN = (a: string, b: string): number => trailingNumber(a) - trailingNumber(b);
    e.variants.sort(byN); e.far.sort(byN);
    for (const list of Object.values(e.pieces)) list.sort(byN);
    out.set(id, e);
  }
  return out;
}

/** The prop art of a release the content downloader serves. */
export function propArtFromDownloader(d: { index: ContentIndexV0; ensureGroup(group: string, priority?: number, label?: string): Promise<void>; packSource(pack: string): PackSource; plan?(groups: readonly string[]): Promise<{ files: number }> }): PropArtSource {
  const files = propArtFiles(d.index);
  return {
    files: (t) => files.get(propModelOf(t)) ?? null,
    ensure: (t) => { const f = files.get(propModelOf(t)); return f === undefined ? Promise.resolve() : d.ensureGroup(f.group, 1, t); },
    // drawing a prop loads what it leaves behind too (ArtPropProvider.prepare)
    stored: async (t) => {
      const groups = [t, wreckTemplateOf(t)].flatMap((x) => { const f = x === null ? undefined : files.get(propModelOf(x)); return f === undefined ? [] : [f.group]; });
      return d.plan === undefined || (await d.plan(groups)).files === 0;
    },
    pack: (t) => d.packSource(files.get(propModelOf(t))?.pack ?? ''),
  };
}

/** The template whose art draws a destroyed `template` (map-props-art.md 2): a car leaves `CarWreck`, a building `<Name>Wreck`; null for one that cannot be destroyed. */
export function wreckTemplateOf(template: string): string | null {
  const e = PROP_ENTRIES[template];
  if (e === undefined || e.hp <= 0) return null;
  return e.class === 'car' ? 'u2050.prop.CarWreck' : `${template}Wreck`;
}

interface GlbJson { nodes?: { name?: string; mesh?: number; children?: number[] }[]; meshes?: { primitives: { material?: number }[] }[]; materials?: { name?: string; alphaMode?: string }[] }

function glbJson(bytes: Uint8Array): GlbJson {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as GlbJson;
}

/**
 * The material set a glb's parts use, from its materials' names (tools/skin-art/props_pack.py): `prop:<family>` and `prop:<family>:cards` name the family's first texture page, `prop:<family>#<n>`
 * another page. Returns `trees`, `village#1`, ...; null when no material is a prop material. Read from the JSON chunk alone.
 */
export function materialSetOfGlb(bytes: Uint8Array): string | null {
  for (const m of glbJson(bytes).materials ?? []) {
    const hit = /^prop:([^:]+)(?::cards)?$/.exec(m.name ?? '');
    if (hit !== null) return hit[1] as string;
  }
  return null;
}

/**
 * A glb's named nodes (the parts: TRUNK, CARDS, BODY, DECK, RAIL) to whether the material of the mesh under them is alpha-tested (MASK), read from the JSON chunk alone.
 * gltfpack keeps the named node and hangs the mesh on an unnamed child (its dequantisation transform), so a named node's meshes are its own and its descendants'.
 */
export function alphaNodesOfGlb(bytes: Uint8Array): Map<string, boolean> {
  const json = glbJson(bytes);
  const nodes = json.nodes ?? [];
  const alphaOf = (i: number, depth = 0): boolean => {
    const n = nodes[i];
    if (n === undefined || depth > 32) return false;
    const mat = n.mesh === undefined ? undefined : json.meshes?.[n.mesh]?.primitives[0]?.material;
    if (mat !== undefined && json.materials?.[mat]?.alphaMode === 'MASK') return true;
    return (n.children ?? []).some((c) => alphaOf(c, depth + 1));
  };
  const out = new Map<string, boolean>();
  nodes.forEach((n, i) => { if (n.name !== undefined) out.set(n.name, alphaOf(i)); });
  return out;
}

/** The part name of a loaded mesh: its own name or its nearest ancestor's that the glb names as a part. */
export function partNameOf(mesh: { name: string; parent: { name: string; parent: unknown } | null }, parts: ReadonlyMap<string, boolean>): string {
  let n: { name: string; parent: unknown } | null = mesh;
  for (let d = 0; n !== null && d < 32; d++) {
    const base = n.name.replace(/_primitive\d+$/, '');
    if (parts.has(base)) return base;
    n = (n.parent as { name: string; parent: unknown } | null) ?? null;
  }
  return mesh.name;
}

/** One loaded part: Y-up glTF geometry with the node transform applied (gltfpack's dequantisation), RGBA colours, whether it is alpha-tested, and its material set (a family page). */
export interface LoadedPart { name: string; alpha: boolean; vertexData: VertexData; triangles: number; set: string }

/** A container mesh as plain vertex data in the glb's own space (Y up, +Z front): positions and normals through the node transforms, colours widened to RGBA. */
export function partFromMesh(mesh: AbstractMesh): VertexData | null {
  if (!(mesh instanceof Mesh)) return null;
  const n = mesh.getTotalVertices();
  const pos = mesh.getVertexBuffer(VertexBuffer.PositionKind)?.getFloatData(n, true);
  const idx = mesh.getIndices();
  if (n === 0 || pos === null || pos === undefined || idx === null) return null;
  const wm = mesh.computeWorldMatrix(true);
  const p = new Array<number>(n * 3);
  const v = new Vector3();
  for (let i = 0; i < n; i++) {
    Vector3.TransformCoordinatesFromFloatsToRef(pos[i * 3] as number, pos[i * 3 + 1] as number, pos[i * 3 + 2] as number, wm, v);
    p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z;
  }
  const vd = new VertexData();
  vd.positions = p;
  vd.indices = Array.from(idx);
  const nrm = mesh.getVertexBuffer(VertexBuffer.NormalKind)?.getFloatData(n, true);
  if (nrm) {
    const out = new Array<number>(n * 3);
    for (let i = 0; i < n; i++) {
      Vector3.TransformNormalFromFloatsToRef(nrm[i * 3] as number, nrm[i * 3 + 1] as number, nrm[i * 3 + 2] as number, wm, v);
      v.normalize();
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    vd.normals = out;
  }
  const uv = mesh.getVertexBuffer(VertexBuffer.UVKind)?.getFloatData(n, true);
  if (uv) vd.uvs = Array.from(uv);
  const cb = mesh.getVertexBuffer(VertexBuffer.ColorKind);
  const col = cb?.getFloatData(n, true);
  if (cb && col) {
    const size = cb.getSize();
    const out = new Array<number>(n * 4);
    for (let i = 0; i < n; i++) {
      out[i * 4] = col[i * size] as number; out[i * 4 + 1] = col[i * size + 1] as number; out[i * 4 + 2] = col[i * size + 2] as number; out[i * 4 + 3] = 1;
    }
    vd.colors = out;
  }
  return vd;
}

const cloneVd = (v: VertexData): VertexData => {
  const c = new VertexData();
  c.positions = v.positions ? Array.from(v.positions) : null;
  c.normals = v.normals ? Array.from(v.normals) : null;
  c.uvs = v.uvs ? Array.from(v.uvs) : null;
  c.colors = v.colors ? Array.from(v.colors) : null;
  c.indices = v.indices ? Array.from(v.indices) : null;
  return c;
};

interface Family { opaque: Material; alpha: Material; container: AssetContainer }

/** `extras.gen.windowMask` of a prop page's material: the pack path of its window mask, or null. */
export function windowMaskPath(material: Material): string | null {
  const m = (materialExtras(material) as { gen?: { windowMask?: unknown } } | null | undefined)?.gen?.windowMask;
  return typeof m === 'string' && m !== '' ? m : null;
}

export class ArtPropProvider implements PropMeshProvider {
  private readonly lod0 = new Map<string, LoadedPart[][]>();
  private readonly far = new Map<string, LoadedPart[][]>();
  private readonly kits = new Map<string, Record<string, LoadedPart[][]>>();
  private readonly families = new Map<string, Promise<Family>>();
  private readonly blobUrls = new Map<string, string>();
  /** What loading cost: glbs read, material sets (one texture page each), templates that failed. */
  readonly stats = { glbs: 0, families: 0, failed: [] as string[] };
  private readonly unloaded = new Set<string>();
  private disposed = false;
  /** Window masks that could not be read, by path, with how to try each again: their pages draw with dark windows meanwhile. */
  private readonly unlit = new Map<string, () => Promise<void>>();
  /** What failed to load: templates (they draw their stand-ins) and window masks, until `prepare` is asked again and succeeds. */
  get missing(): string[] { return [...this.unloaded, ...this.unlit.keys()]; }

  constructor(private readonly scene: Scene, private readonly source: PropArtSource, private readonly season: SeasonId = 'summer') {}

  /** Loads the art of these templates (their wrecks and far levels of detail included). A template without art, or whose files fail, is left to the stand-ins. */
  async prepare(templates: Iterable<string>): Promise<void> {
    await Promise.all([...this.unlit.values()].map((again) => again()));
    const want = new Set<string>();
    for (const t of templates) {
      if (this.source.files(t) !== null) want.add(t);
      const w = wreckTemplateOf(t);
      if (w !== null && this.source.files(w) !== null) want.add(w);
    }
    await Promise.all([...want].map(async (t) => {
      try { await this.loadTemplate(t); this.unloaded.delete(t); } catch (e) { this.unloaded.add(t); this.stats.failed.push(`${t}: ${e instanceof Error ? e.message : String(e)}`); this.lod0.delete(t); this.far.delete(t); this.kits.delete(t); }
    }));
    await this.ready();
  }

  private async loadTemplate(t: string): Promise<void> {
    const files = this.source.files(t) as PropArtFiles;
    await this.source.ensure(t);
    const pack = this.source.pack(t);
    const load = (paths: string[]): Promise<LoadedPart[][]> => Promise.all(paths.map((p) => this.loadParts(pack, p, files.family)));
    if (Object.keys(files.pieces).length > 0) {
      const kit: Record<string, LoadedPart[][]> = {};
      for (const [piece, paths] of Object.entries(files.pieces)) kit[piece] = await load(paths);
      this.kits.set(t, kit);
      return;
    }
    this.lod0.set(t, await load(files.variants));
    if (files.far.length > 0) this.far.set(t, await load(files.far));
  }

  /** A material set (a family page): the first glb that uses it brings it (with every material, `loadAllMaterials`); the rest load geometry only. */
  private family(name: string, pack: PackSource, carrier: string): Promise<Family> {
    let f = this.families.get(name);
    if (f === undefined) {
      f = (async () => {
        const container = await this.container(pack, carrier, true);
        // a retry can outlast its map: nothing of it may reach the scene then
        if (this.disposed) { container.dispose(); throw new Error(`${carrier}: the map is gone`); }
        for (const m of container.meshes) m.dispose(false, false);
        for (const m of container.materials) this.scene.addMaterial(m);
        for (const tx of container.textures) this.scene.addTexture(tx);
        const opaque = container.materials.find((m) => m.name === `prop:${name}`) ?? container.materials.find((m) => !m.name.endsWith(':cards'));
        const alpha = container.materials.find((m) => m.name === `prop:${name}:cards`) ?? opaque;
        if (opaque === undefined || alpha === undefined) throw new Error(`${carrier}: no prop:${name} material`);
        this.stats.families++;
        withPropTint(opaque, this.season); withPropTint(alpha, this.season);
        await this.attachWindowMask(pack, [opaque, alpha]);
        return { opaque, alpha, container };
      })();
      this.families.set(name, f);
      // a page that failed to load is asked for again, not remembered as failed
      f.catch(() => { if (this.families.get(name) === f) this.families.delete(name); });
    }
    return f;
  }

  /**
   * The page's window mask (`extras.gen.windowMask`, docs/plans/window-lighting.md) as a texture on the tint plugin of its materials. It is data, not colour: linear, read raw with no
   * canvas (the alpha channel is a value, and a canvas would premultiply it away), mipmapped, the page's own UVs (invertY off like every glTF texture). A page without one has no lit windows;
   * a mask that cannot be read is noted in `stats.failed` and the page keeps its windows dark.
   */
  private async attachWindowMask(pack: PackSource, materials: Material[]): Promise<void> {
    const path = windowMaskPath(materials[0] as Material);
    if (path === null) return;
    try {
      let tex = this.windowMasks.get(path);
      if (tex === undefined) {
        const bytes = await pack.read(path);
        // first chunk IHDR (bytes 12..15): width, height at 16 and 20, bit depth at 24, colour type at 25 (6 = RGBA); refuse anything else before decoding
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (bytes.length < 26 || dv.getUint32(12) !== 0x49484452 /* IHDR */ || dv.getUint32(16) > 2048 || dv.getUint32(20) > 2048 || bytes[24] !== 8 || bytes[25] !== 6) throw new Error(`${path}: a window mask is 8-bit RGBA, at most 2048 square`);
        const img = await decodePng(bytes);
        if (img.channels !== 4 || img.bitDepth !== 8) throw new Error(`${path}: a window mask is 8-bit RGBA`);
        tex = new RawTexture(img.data as Uint8Array, img.width, img.height, Constants.TEXTUREFORMAT_RGBA, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
        tex.name = `${path}#windows`;
        tex.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE; tex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
        this.windowMasks.set(path, tex);
        void packRawBytes(tex);
      }
      for (const m of materials) propTintOf(m)?.setWindowMask(tex);
      this.unlit.delete(path);
    } catch (e) {
      this.unlit.set(path, () => this.attachWindowMask(pack, materials));
      this.stats.failed.push(`${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private readonly windowMasks = new Map<string, RawTexture>();

  private async loadParts(pack: PackSource, path: string, family: string): Promise<LoadedPart[]> {
    const bytes = await pack.read(path);
    const set = materialSetOfGlb(bytes) ?? family;
    await this.family(set, pack, path);
    const alpha = alphaNodesOfGlb(bytes);
    const container = await this.container(pack, path, false, bytes);
    this.stats.glbs++;
    try {
      const parts: LoadedPart[] = [];
      for (const m of container.meshes) {
        const vd = partFromMesh(m);
        if (vd === null) continue;
        const name = partNameOf(m as unknown as { name: string; parent: { name: string; parent: unknown } | null }, alpha);
        parts.push({ name, alpha: alpha.get(name) ?? false, vertexData: vd, triangles: (vd.indices?.length ?? 0) / 3, set });
      }
      if (parts.length === 0) throw new Error(`${path}: no geometry`);
      return parts;
    } finally {
      container.dispose();
    }
  }

  private async container(pack: PackSource, path: string, withMaterials: boolean, bytes?: Uint8Array): Promise<AssetContainer> {
    const data = bytes ?? await pack.read(path);
    configureDecoders(); // the vendored meshopt and KTX2 decoders, never Babylon's CDN (DS-2)
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const container = await LoadAssetContainerAsync(data, this.scene, {
      pluginExtension: '.glb',
      rootUrl: `pack:${dir}`,
      pluginOptions: { gltf: { skipMaterials: !withMaterials, loadAllMaterials: withMaterials, preprocessUrlAsync: (url: string) => this.textureUrl(pack, url) } },
    });
    releaseKtx2Bytes(container.textures, (file) => pack.read(file)); // the file bytes are read again after a lost context, not held (textureBytes.ts)
    return container;
  }

  private async textureUrl(pack: PackSource, url: string): Promise<string> {
    const path = resolvePackPath('_root', url.startsWith('pack:') ? url.slice(5) : url);
    if (path === null || !(await pack.has(path))) return missingTextureDataUrl();
    let u = this.blobUrls.get(path);
    if (u === undefined) {
      u = URL.createObjectURL(new Blob([tierBytes(path, await pack.read(path)) as BlobPart], { type: textureMimeOfPath(path) }));
      this.blobUrls.set(path, u);
    }
    return u;
  }

  private setOf(p: LoadedPart): Family {
    const f = this.resolved.get(p.set);
    if (f === undefined) throw new Error(`no material set ${p.set}`);
    return f;
  }

  private parts(list: LoadedPart[] | undefined): PropVariantPart[] {
    // a fresh copy each time: the layer turns the geometry Z-up in place
    return (list ?? []).map((p, i) => { const f = this.setOf(p); return { vertexData: cloneVd(p.vertexData), material: p.alpha ? f.alpha : f.opaque, tint: true, name: `${p.name}${i}` }; });
  }

  /** Whether every part of these variants has its material set loaded. */
  private complete(variants: LoadedPart[][] | undefined): boolean {
    return variants !== undefined && variants.every((v) => v.every((p) => this.resolved.has(p.set)));
  }

  private readonly resolved = new Map<string, Family>();
  /** Resolves the family promises once `prepare` is done, so `build` can be synchronous. */
  async ready(): Promise<void> {
    for (const [k, f] of this.families) { try { this.resolved.set(k, await f); } catch { /* its templates failed and fall back */ } }
  }

  has(template: string): boolean { return this.lod0.has(template) && this.complete(this.lod0.get(template)); }
  variants(template: string): number | null { const v = this.lod0.get(template); return v === undefined ? null : v.length; }
  farFrom(template: string): number | null { return this.far.has(template) ? farFromOf(template) : null; }

  build(template: string, variant: number): PropVariantPart[] {
    const v = this.lod0.get(template);
    if (v === undefined || v.length === 0) throw new Error(`no art for ${template}`);
    return this.parts(v[variant % v.length]);
  }

  buildFar(template: string, variant: number): PropVariantPart[] | null {
    const v = this.far.get(template);
    if (v === undefined || v.length === 0 || !this.complete(v)) return null;
    return this.parts(v[variant % v.length]);
  }

  buildWreck(template: string): PropVariantPart[] | null {
    const w = wreckTemplateOf(template);
    if (w === null || !this.has(w)) return null;
    return this.build(w, 0);
  }

  /** The bridge kit of a bridge template (AbutmentFrom, AbutmentTo, Segment variants), Y-up, with the family materials; null without one. */
  kit(template: string): BridgeKit | null {
    const k = this.kits.get(template);
    if (k === undefined || !k['AbutmentFrom'] || !k['AbutmentTo'] || !k['Segment'] || !Object.values(k).every((v) => this.complete(v))) return null;
    const one = (parts: LoadedPart[] | undefined): BridgeKitPart[] => (parts ?? []).map((p) => { const f = this.setOf(p); return { vertexData: p.vertexData, material: p.alpha ? f.alpha : f.opaque }; });
    return { from: one(k['AbutmentFrom'][0]), to: one(k['AbutmentTo'][0]), segments: k['Segment'].map(one) };
  }

  dispose(): void {
    this.disposed = true;
    for (const f of this.resolved.values()) f.container.dispose();
    this.resolved.clear();
    this.families.clear();
    for (const u of this.blobUrls.values()) URL.revokeObjectURL(u);
    this.blobUrls.clear();
  }
}

/** The art where the release has it, the stand-ins everywhere else: one provider for the layer, so a release can bring the props a class at a time. */
export class CompositePropProvider implements PropMeshProvider {
  constructor(private readonly art: ArtPropProvider | null, private readonly standIn: PropMeshProvider) {}
  private hasArt(t: string): boolean { return this.art?.has(t) === true; }
  build(template: string, variant: number, scene: Scene): PropVariantPart[] { return this.hasArt(template) ? (this.art as ArtPropProvider).build(template, variant) : this.standIn.build(template, variant, scene); }
  buildWreck(template: string, scene: Scene): PropVariantPart[] | null {
    const art = this.art?.buildWreck(template) ?? null;
    return art ?? this.standIn.buildWreck(template, scene);
  }
  buildFar(template: string, variant: number): PropVariantPart[] | null { return this.hasArt(template) ? (this.art as ArtPropProvider).buildFar(template, variant) : null; }
  variants(template: string): number | null { return this.hasArt(template) ? (this.art as ArtPropProvider).variants(template) : null; }
  farFrom(template: string): number | null { return this.hasArt(template) ? (this.art as ArtPropProvider).farFrom(template) : null; }
  dispose(): void { this.art?.dispose(); this.standIn.dispose(); }
}
