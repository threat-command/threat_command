// The dust 2050 vehicles raise as they drive: a low tan haze trailing from the rear wheels or tracks. Vehicles slid over the map with nothing under them, which reads as floating from the height the
// game is played at. One mesh, one draw call, a fixed pool: a puff is a row of numbers here and an instance there (`InstanceBatch`), so a hundred vehicles on the move allocate nothing.
// Only a picture: it is fed by the drawn units and nothing reads it back.
import { Color3, DynamicTexture, StandardMaterial, type Scene } from '@babylonjs/core';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';
import { InstanceBatch, quadData } from './instanceBatch';

/** Most puffs alive at once; past it the oldest is replaced, so on a crowded map the trails get shorter, never dearer. */
export const DUST_CAP = 420;
/** How far a vehicle drives per puff, world units: by distance, not time, so a trail is as thick behind a slow siege gun as behind a buggy. */
export const DUST_EVERY = 13;
/** Below this ground speed (world units a second) wheels raise nothing. */
export const DUST_MIN_SPEED = 12;
const LIFE = 1.9;
/** How far over the ground it lies: clear of the small bumps between the terrain's corners. */
const RISE = 2.5;
const ALPHA = 0.55;
/** The dust is not lit by the scene, so on a night map it is drawn this much darker. */
const NIGHT_TONE = 0.3;
/** x, y, z, size, age (life or more: free), tone. */
const FIELDS = 6;

export class WheelDust {
  private readonly batch: InstanceBatch;
  private readonly tex: DynamicTexture;
  private readonly mat: StandardMaterial;
  private readonly puffs = new Float32Array(DUST_CAP * FIELDS).fill(LIFE);
  private next = 0;

  constructor(scene: Scene) {
    this.tex = new DynamicTexture('wheelDustTex', { width: 64, height: 64 }, scene, true);
    const ctx = this.tex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    this.tex.hasAlpha = true;
    this.tex.update(); keepPixels(this.tex);
    const m = this.mat = new StandardMaterial('wheel-dust', scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.emissiveColor = new Color3(0.92, 0.76, 0.55);
    m.opacityTexture = this.tex;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    // lying flat just over the ground, so a column's dust passes under the vehicles that follow and never veils one
    const quad = quadData();
    quad.uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    this.batch = new InstanceBatch(scene, 'wheel-dust', quad, DUST_CAP);
    this.batch.mesh.material = m;
    this.batch.mesh.hasVertexAlpha = true;
    this.batch.mesh.setEnabled(false);
  }

  /** One puff at a scene position on the ground, `size` across when it is new. */
  emit(x: number, y: number, z: number, size: number, night: boolean): void {
    const o = this.next * FIELDS;
    this.next = (this.next + 1) % DUST_CAP;
    const p = this.puffs;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = size; p[o + 4] = 0; p[o + 5] = night ? NIGHT_TONE : 1;
  }

  /** Ages every puff and writes the live ones. */
  update(dt: number): void {
    const p = this.puffs;
    this.batch.begin();
    for (let o = 0; o < p.length; o += FIELDS) {
      const age = p[o + 4] as number;
      if (age >= LIFE) continue;
      const t = age / LIFE;
      p[o + 4] = age + dt;
      const s = (p[o + 3] as number) * (1 + 1.3 * t), tone = p[o + 5] as number;
      const a = ALPHA * (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88);
      this.batch.push(p[o] as number, (p[o + 1] as number) + RISE, p[o + 2] as number, 0, s, 1, s, tone, tone, tone, a);
    }
    this.batch.end();
  }

  /** Puffs drawn in the last frame. */
  count(): number { return this.batch.count; }

  clear(): void { this.puffs.fill(LIFE); }

  dispose(): void { this.batch.dispose(); this.mat.dispose(); this.tex.dispose(); }
}
