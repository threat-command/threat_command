// Anisotropic filtering of the 2050 post stack's clarity slice (`postAniso`, look/postLook.ts): every texture of the scene is asked for the GPU's best anisotropy up to `ANISO_LEVEL`. The ground's
// texture array was set to 8x and the models' textures were left at the engine default (4x), so ground and models seen at a slant (the RTS camera's 37 degrees) smeared at range. A texture's anisotropy
// is a sampler setting: it costs no memory, only texture bandwidth. Render targets are left alone, and a texture asked for more than this keeps its own level.
import { BaseTexture, type Engine, type Scene } from '@babylonjs/core';

/** The level that will be asked of a texture: the wanted one, but no more than the GPU offers (and at least 1). */
export function anisoLevelFor(wanted: number, maxAnisotropy: number): number {
  return Math.max(1, Math.min(wanted, Math.floor(maxAnisotropy)));
}

export class AnisoLayer {
  private level: number;
  private sub: unknown = null;
  /** How many textures were raised (QA). */
  raised = 0;

  constructor(readonly scene: Scene, engine: Engine, wanted: number) {
    this.level = anisoLevelFor(wanted, engine.getCaps().maxAnisotropy);
  }

  get anisotropy(): number { return this.level; }

  private raise(t: BaseTexture): void {
    if ((t as unknown as { isRenderTarget?: boolean }).isRenderTarget === true) return;
    if (t.anisotropicFilteringLevel >= this.level) return;
    t.anisotropicFilteringLevel = this.level;
    this.raised++;
  }

  start(): void {
    if (this.sub !== null) return;
    BaseTexture.DEFAULT_ANISOTROPIC_FILTERING_LEVEL = this.level;
    for (const t of this.scene.textures) this.raise(t);
    this.sub = this.scene.onNewTextureAddedObservable.add((t) => this.raise(t));
  }

  stop(): void {
    if (this.sub === null) return;
    this.scene.onNewTextureAddedObservable.remove(this.sub as never);
    this.sub = null;
  }
}
