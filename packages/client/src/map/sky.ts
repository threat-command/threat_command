// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// the sky box: `new_skybox` centred on the camera at SkyBoxPositionZ and scaled by SkyBoxScale, drawn first; probe P10.
//
// W3DWater.cpp creates the `new_skybox` render object at `SkyBoxScale` (1095) and moves it to the camera's x, y and `SkyBoxPositionZ` every frame (1726-1731). The model is five textured
// faces (north, south, east, west, top) of a +-750 box, converted by the importer to a glb whose textures are `../textures/<name>.png`. Here the faces are drawn unlit (the W3D material is
// emissive), without depth writes, so the terrain and everything else paints over them and only the pixels nothing else covers show sky. The box is scaled down when SkyBoxScale would put
// its corners beyond the camera's far plane: a sky at that distance looks the same at any size.
import { LoadAssetContainerAsync, StandardMaterial, Color3 } from '@babylonjs/core';
import type { AbstractMesh, AssetContainer, BaseTexture, Scene, TransformNode } from '@babylonjs/core';
import type { EnvironmentV0 } from '@threat-command/packs';
import type { LookFrame, LookMapInfo, LookSubsystem } from '../look/contracts';
import { lookData } from '../look/lookData';
import type { LookSceneFactory } from '../look/worldLook';

/** Half the model's edge (the glb is a +-750 box). */
export const SKY_BOX_HALF_EXTENT = 750;

/** The scale to draw the box at: the document's, limited so the box's corners stay inside `farPlane`. */
export function skyBoxScale(documentScale: number, farPlane: number): number {
  const limit = (farPlane * 0.9) / (SKY_BOX_HALF_EXTENT * Math.sqrt(3));
  return Math.min(documentScale, limit);
}

/**
 * The emissive colour of a sky face. Babylon ADDS the emissive texture to the emissive colour, so white under a texture is a white face: the colour is the face's only when there is no
 * texture (a face with no picture is white), and black when there is one.
 */
export function skyEmissiveColor(textured: boolean): [number, number, number] { return textured ? [0, 0, 0] : [1, 1, 1]; }

export class SkySubsystem implements LookSubsystem {
  readonly id = 'sky' as const;
  private container: AssetContainer | null = null;
  private root: TransformNode | null = null;
  private doc: EnvironmentV0['skyBox'] | null = null;
  private token = 0;
  private blobs: string[] = [];
  private drawn = 0;

  constructor(private readonly scene: Scene) {}

  mapChanged(map: LookMapInfo | null): void {
    const token = ++this.token;
    if (map === null) { this.clear(); return; }
    if (this.container !== null) return; // the sky box does not depend on the map
    void this.load(token);
  }

  private async load(token: number): Promise<void> {
    const env = await lookData.doc<EnvironmentV0>('environment');
    if (token !== this.token || env === null || !env.skyBox.enabled || env.skyBox.model === null) return;
    const bytes = await lookData.file(env.skyBox.model);
    if (token !== this.token || bytes === null) return;
    const container = await LoadAssetContainerAsync(bytes, this.scene, {
      pluginExtension: '.glb', rootUrl: 'sky:',
      pluginOptions: { gltf: { preprocessUrlAsync: (url: string) => this.textureUrl(url) } },
    });
    if (token !== this.token) { container.dispose(); return; }
    this.doc = env.skyBox;
    container.addAllToScene();
    this.container = container;
    this.root = (container.rootNodes[0] as TransformNode | undefined) ?? null;
    for (const mesh of container.meshes) this.unlit(mesh);
  }

  /** The W3D face material is emissive: draw its texture as it is, no lighting, no depth write, both sides. */
  private unlit(mesh: AbstractMesh): void {
    const old = mesh.material as unknown as { albedoTexture?: BaseTexture | null; name: string } | null;
    const m = new StandardMaterial(`sky:${old?.name ?? mesh.name}`, this.scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveTexture = old?.albedoTexture ?? null;
    m.emissiveColor = new Color3(...skyEmissiveColor(m.emissiveTexture !== null));
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.fogEnabled = false;
    mesh.material = m;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.infiniteDistance = false;
    mesh.renderingGroupId = 0;
  }

  private async textureUrl(url: string): Promise<string> {
    const path = url.replace(/^sky:/, '').replace(/^(\.\.\/)+/, '');
    const bytes = await lookData.file(path);
    if (bytes === null) return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
    this.blobs.push(u);
    return u;
  }

  update(_frame: LookFrame): void {
    const cam = this.scene.activeCamera;
    if (this.root === null || this.doc === null || cam === null) return;
    const s = skyBoxScale(this.doc.scale, cam.maxZ);
    this.root.scaling.set(s, s, s);
    // sim z is Babylon y: the box sits at the camera's x and z (sim y) and at SkyBoxPositionZ in height
    this.root.position.set(cam.globalPosition.x, this.doc.positionZ * (s / this.doc.scale), cam.globalPosition.z);
    this.drawn = this.container?.meshes.length ?? 0;
  }

  counters(): Record<string, number> { return { loaded: this.container === null ? 0 : 1, faces: this.drawn }; }

  private clear(): void {
    this.container?.dispose();
    this.container = null;
    this.root = null;
    for (const u of this.blobs) URL.revokeObjectURL(u);
    this.blobs = [];
  }

  dispose(): void { this.token++; this.clear(); }
}

export const createSkySubsystem: LookSceneFactory = (ctx) => new SkySubsystem(ctx.scene);
