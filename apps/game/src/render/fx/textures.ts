// Owner: WP-A (Particles and FX). The textures of the FX renderers: pack paths (`textures/<key>.png`) read through the data source on first use, one Babylon texture each.
import { Texture } from '@babylonjs/core';
import type { Scene } from '@babylonjs/core';
import type { FxDataSource } from './fxData';

/** The textures of the pack, read through the data source on first use. A texture the install lacks stays null and its bucket is not drawn. */
export class TextureCache {
  private readonly map = new Map<string, Texture | null | 'loading'>();
  private readonly urls: string[] = [];
  constructor(private readonly scene: Scene, private readonly source: () => FxDataSource | null) {}

  get(path: string): Texture | null {
    const hit = this.map.get(path);
    if (hit === undefined) { this.map.set(path, 'loading'); void this.load(path); return null; }
    return hit === 'loading' ? null : hit;
  }

  private async load(path: string): Promise<void> {
    try {
      const bytes = await this.source()?.skinFile(path);
      if (bytes === null || bytes === undefined) { this.map.set(path, null); return; }
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
      this.urls.push(url);
      const t = new Texture(url, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE, () => this.map.set(path, t), () => this.map.set(path, null), null, false, undefined, 'image/png');
      t.wrapU = Texture.CLAMP_ADDRESSMODE;
      t.wrapV = Texture.CLAMP_ADDRESSMODE;
      t.name = path;
    } catch {
      this.map.set(path, null);
    }
  }

  get loaded(): number { let n = 0; for (const v of this.map.values()) if (v !== null && v !== 'loading') n++; return n; }
  get failed(): number { let n = 0; for (const v of this.map.values()) if (v === null) n++; return n; }

  dispose(): void {
    for (const v of this.map.values()) if (v !== null && v !== 'loading') v.dispose();
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.map.clear();
  }
}

