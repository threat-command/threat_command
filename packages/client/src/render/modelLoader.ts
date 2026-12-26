// Loads glb models out of a skin pack into Babylon asset containers, mapping glTF texture URIs to pack files.
// Used by the map object layer (UnitView keeps its own copy for the single-unit view, which must dispose per unit).
import { LoadAssetContainerAsync, type AssetContainer, type BaseTexture, type Scene } from '@babylonjs/core';
import { resolvePackPath, type PackSource } from '@threat-command/packs';
import { configureDecoders, textureMimeOfPath } from './decoders';
import { packPathOfTexture } from './houseColorApply';
import { materialExtras, missingTextureDataUrl } from './materials';
import { genMaterialFlags, type GenMaterialFlags } from './stateLogic';

export class ModelLoader {
  private readonly containers = new Map<string, Promise<AssetContainer>>();
  private readonly flagCache = new WeakMap<AssetContainer, Map<string, GenMaterialFlags>>();
  private readonly blobUrls = new Map<string, string>();
  private readonly pathByBlobUrl = new Map<string, string>();
  readonly warnings: string[] = [];

  constructor(private readonly scene: Scene, private readonly pack: PackSource) {}

  has(path: string): Promise<boolean> { return this.pack.has(path); }
  read(path: string): Promise<Uint8Array> { return this.pack.read(path); }

  container(path: string): Promise<AssetContainer> {
    const hit = this.containers.get(path);
    if (hit) return hit;
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    const p = (async () => {
      const bytes = await this.pack.read(path);
      configureDecoders(); // our own meshopt and KTX2 decoders, never Babylon's CDN (DS-2)
      return LoadAssetContainerAsync(bytes, this.scene, {
        pluginExtension: '.glb',
        rootUrl: `pack:${dir}`,
        pluginOptions: { gltf: { preprocessUrlAsync: (url: string) => this.textureUrl(url) } },
      });
    })();
    this.containers.set(path, p);
    p.catch(() => this.containers.delete(path));
    return p;
  }

  /** `extras.gen` flags of every material of a container, by material name. */
  flags(container: AssetContainer): Map<string, GenMaterialFlags> {
    let m = this.flagCache.get(container);
    if (!m) {
      m = new Map(container.materials.map((mat) => [mat.name, genMaterialFlags(materialExtras(mat))]));
      this.flagCache.set(container, m);
    }
    return m;
  }

  /** Pack path of the image behind a texture a container created. */
  pathOfTexture(tex: BaseTexture): string | null {
    return packPathOfTexture(tex, this.pathByBlobUrl);
  }

  private async textureUrl(url: string): Promise<string> {
    const rel = url.startsWith('pack:') ? url.slice(5) : url;
    const path = resolvePackPath('_root', rel);
    if (path === null) { this.warnings.push(`texture reference leaves the pack: ${rel}`); return missingTextureDataUrl(); }
    const cached = this.blobUrls.get(path);
    if (cached) return cached;
    if (!(await this.pack.has(path))) {
      this.warnings.push(`texture not in pack: ${path}`);
      const u = missingTextureDataUrl();
      this.blobUrls.set(path, u);
      return u;
    }
    const bytes = await this.pack.read(path);
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: textureMimeOfPath(path) }));
    this.blobUrls.set(path, u);
    this.pathByBlobUrl.set(u, path);
    return u;
  }

  dispose(): void {
    for (const c of this.containers.values()) void c.then((x) => x.dispose()).catch(() => {});
    this.containers.clear();
    for (const u of this.blobUrls.values()) URL.revokeObjectURL(u);
    this.blobUrls.clear();
    this.pathByBlobUrl.clear();
  }
}
