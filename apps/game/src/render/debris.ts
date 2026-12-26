// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Draws the client-only debris pieces of `render/debris.ts` in packages/client (plan 5.5): on `oclRequested` the
// nuggets of that OCL (WP-A's `fx/objects.json` debris section, read through `lookLink.debrisSource`) make pieces that fly, bounce, rest and fade on a seeded client generator.
//
// The nuggets come from WP-A's importer: until that is merged (and `lookLink.debrisSource` is set by the integration, or by `__game.setDebrisSource` in QA) there are none and nothing is
// drawn. A piece whose model is not in the skin pack is drawn as a chunk in the dead object's colour (`debrisTint.ts`), lit, so the effect is visible either way and never reads as a hole.
import { Color3, MeshBuilder, StandardMaterial, type Mesh, type Scene } from '@babylonjs/core';
import type { FxDebrisNuggetV0 } from '@threat-command/packs';
import type { LookEventOf, LookFrame, LookSubsystem } from '@threat-command/client/look/contracts';
import type { LookSceneContext, LookSceneFactory } from '@threat-command/client/look/worldLook';
import { debrisAlpha, debrisOver, makeDebris, stepDebris } from '@threat-command/client/render/debris';
import type { DebrisPiece } from '@threat-command/client/render/debris';
import { attachLookB, frameLookB } from './lookB';
import { fxDataSource } from './fx/fxData';
import { debrisColors } from './debrisTint';
import { lookLink } from './lookLink';

const MAX_PIECES = 400;

export const createDebrisSubsystem: LookSceneFactory = (ctx) => {
  attachLookB(ctx);
  return new Debris(ctx);
};

class Debris implements LookSubsystem {
  readonly id = 'debris' as const;
  private readonly pieces: { p: DebrisPiece; mesh: Mesh }[] = [];
  private readonly scene: Scene;
  private readonly mats = new Map<string, StandardMaterial>();
  private lastTick = -1;
  private made = 0;

  constructor(private readonly ctx: LookSceneContext) {
    this.scene = ctx.scene;
    const bus = (ctx as unknown as { bus?: import('@threat-command/client/look/bus').LookBus }).bus;
    bus?.on('oclRequested', (e) => this.onOcl(e));
  }

  /** A chunk material in the dead object's colour (a few brightness variants per owner), lit and lifted so it never reads as a hole. */
  private matFor(ownerHex: string | null, variant: number): StandardMaterial {
    const key = `${ownerHex ?? '-'}/${variant % 4}`;
    let m = this.mats.get(key);
    if (m === undefined) {
      const c = debrisColors(ownerHex, variant % 4);
      m = new StandardMaterial(`debrisChunk${key}`, this.scene);
      m.diffuseColor = new Color3(...c.diffuse);
      m.emissiveColor = new Color3(...c.emissive);
      m.specularColor = Color3.Black();
      m.backFaceCulling = false;
      this.mats.set(key, m);
    }
    return m;
  }

  /** The install's debris lists (`objectFx.debris`: the importer's `CreateDebris` nuggets by OCL name) become the source the pieces are made from, unless something already set one. */
  private loading = false;
  private loadNuggets(): void {
    const src = fxDataSource();
    if (this.loading || lookLink.debrisSource !== null || src === null || !src.isOpen) return;
    this.loading = true;
    void src.skinDoc('objectFx').then((doc) => {
      const list = (doc as { debris?: { ocl: string; nuggets: FxDebrisNuggetV0[] }[] } | null)?.debris;
      if (!Array.isArray(list) || lookLink.debrisSource !== null) return;
      const byOcl = new Map(list.map((d) => [d.ocl, d.nuggets] as const));
      lookLink.debrisSource = (ocl) => byOcl.get(ocl) ?? [];
    }).catch(() => undefined).finally(() => { this.loading = false; });
  }

  private onOcl(e: LookEventOf<'oclRequested'>): void {
    if (!this.ctx.isOn('debris')) return;
    // Zero Hour draws no debris here: its pieces are W3D models the install provides, and a box in their place would be less like EA than nothing (TASKS.md). Only the 2050 game uses the chunk.
    if (lookLink.units?.procedural !== true) return;
    this.loadNuggets(); // the install's lists load on the first request; that one request is missed, the next ones draw
    const nuggets: readonly FxDebrisNuggetV0[] = lookLink.debrisSource?.(e.ocl) ?? [];
    if (nuggets.length === 0) return;
    const frame = lookLink.frame;
    const heightAt = frame?.camera.heightAt ?? ((): number => 0);
    const skipMask = frame?.lod.debrisSkipMask ?? 0;
    const owner = lookLink.units?.ownerHexOf(e.source) ?? null;
    nuggets.forEach((n, i) => {
      if (((skipMask >> (i % 31)) & 1) === 1) return;
      for (const p of makeDebris(n, e.pos, e.source * 7919 + i, e.tick, heightAt)) {
        if (this.pieces.length >= MAX_PIECES) break;
        const mesh = MeshBuilder.CreateBox(`debris${this.made++}`, { width: 3, height: 2, depth: 3 }, this.scene);
        mesh.material = this.matFor(owner, this.made);
        mesh.isPickable = false;
        this.pieces.push({ p, mesh });
      }
    });
  }

  update(frame: LookFrame): void {
    frameLookB(this.ctx, frame);
    if (lookLink.debrisSource === null && frame.tick % 60 === 0) this.loadNuggets(); // ready before the first explosion
    if (this.pieces.length === 0) return;
    const ticks = this.lastTick < 0 ? 0 : Math.max(0, Math.min(10, frame.tick - this.lastTick));
    this.lastTick = frame.tick;
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const { p, mesh } = this.pieces[i] as { p: DebrisPiece; mesh: Mesh };
      if (debrisOver(p, frame.tick)) { mesh.dispose(); this.pieces.splice(i, 1); continue; }
      for (let t = 0; t < ticks; t++) stepDebris(p, frame.camera.heightAt(p.x, p.y));
      mesh.position.set(p.x, p.z, -p.y);
      mesh.rotation.set(p.roll, p.yaw, p.pitch);
      mesh.visibility = debrisAlpha(p, frame.tick);
    }
  }

  counters(): Readonly<Record<string, number>> {
    return { live: this.pieces.length, made: this.made };
  }

  dispose(): void {
    for (const e of this.pieces) e.mesh.dispose();
    this.pieces.length = 0;
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}
