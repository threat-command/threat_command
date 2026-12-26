// Small billboard particles for the engine-side looks that have no particle system of their own: death dust, crash fire, construction dust and sparks, damage smoke, the finish
// flash. Every puff is one thin instance of a single plane with a soft round texture, so all of them together are one draw; a puff is a position, a velocity, a size and an opacity over
// a life. Zero Hour's own effects come from the look pass (`fx/particleRenderer.ts`) and do not pass through here.
//
// One draw holds both blend modes: the material blends premultiplied, and an additive puff writes no alpha of its own. The instances are written farthest first each frame, so they lie over
// one another in the order separate meshes did.
import { BoundingInfo, Color3, Constants, DynamicTexture, MaterialPluginBase, Mesh, MeshBuilder, StandardMaterial, Vector3, type Scene } from '@babylonjs/core';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';

export type PuffKind = 'smoke' | 'dust' | 'fire' | 'spark' | 'flash' | 'smog';

export interface PuffOptions {
  /** Velocity in scene units per second (y up). */
  vx?: number; vy?: number; vz?: number;
  size?: number;
  /** Size at the end of life, as a multiple of the start. */
  grow?: number;
  life?: number;
  alpha?: number;
  /** Fraction of the velocity kept per second (drag). */
  keep?: number;
}

interface Puff {
  s: number; a: number; far: number;
  kind: PuffKind;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number; grow: number; alpha: number; keep: number;
}

/** Most puffs alive at once; past it the oldest is recycled. */
export const MAX_PUFFS = 260;

const LOOK: Record<PuffKind, { color: [number, number, number]; additive: boolean; life: number; size: number; grow: number; alpha: number }> = {
  smoke: { color: [0.045, 0.045, 0.05], additive: false, life: 3, size: 9, grow: 2.8, alpha: 0.7 },
  dust: { color: [0.3, 0.24, 0.16], additive: false, life: 1.8, size: 12, grow: 2.2, alpha: 0.55 },
  fire: { color: [1, 0.5, 0.12], additive: true, life: 0.7, size: 7, grow: 0.5, alpha: 0.9 },
  spark: { color: [1, 0.85, 0.4], additive: true, life: 0.45, size: 1.6, grow: 0.4, alpha: 1 },
  flash: { color: [1, 0.96, 0.85], additive: true, life: 0.55, size: 30, grow: 1.6, alpha: 0.85 },
  // the Kiln furnace's Defensive smog (FI-5d modeLook.ts): a dirty sulphur-brown, slow and wide, so it hangs over the base and reads from across the map. Kept dark, as `smoke` is:
  // the puffs are emissive and the 2050 look's glow turns a bright emissive into a white bloom
  smog: { color: [0.13, 0.11, 0.045], additive: false, life: 6.5, size: 12, grow: 3.2, alpha: 0.78 },
};

/** Each instance's colour (`puffLook.rgb`, the material's emissive colour) and opacity; 2 is added to the opacity of an additive one. */
class PuffPlugin extends MaterialPluginBase {
  constructor(material: StandardMaterial) {
    super(material, 'GenPuff', 200);
    this._enable(true);
  }
  override getClassName(): string { return 'PuffPlugin'; }
  override getAttributes(attributes: string[]): void { attributes.push('puffLook'); }
  override getCustomCode(shaderType: string): { [pointName: string]: string } {
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: 'attribute vec4 puffLook;\nvarying vec4 vPuff;', CUSTOM_VERTEX_MAIN_BEGIN: 'vPuff = puffLook;' };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec4 vPuff;',
      '!vec3 emissiveColor=vEmissiveColor;': 'vec3 emissiveColor=vPuff.rgb;',
      // the colour is already multiplied by the texture's alpha (PREMULTIPLYALPHA); this puff's own opacity follows, and an additive one covers nothing
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: 'float puffAdd = step(1.5, vPuff.a);\nfloat puffAlpha = vPuff.a - 2.0 * puffAdd;\ncolor = vec4(color.rgb * puffAlpha, color.a * puffAlpha * (1.0 - puffAdd));',
    };
  }
}

export class PuffLayer {
  private readonly live: Puff[] = [];
  private readonly tex: DynamicTexture;
  private readonly material: StandardMaterial;
  /** The one plane every live puff is an instance of. */
  readonly mesh: Mesh;
  private readonly matrices = new Float32Array(MAX_PUFFS * 16);
  private readonly looks = new Float32Array(MAX_PUFFS * 4);
  private readonly order: Puff[] = [];
  private readonly centre = new Vector3();

  constructor(private readonly scene: Scene) {
    const tex = new DynamicTexture('puffTex', { width: 64, height: 64 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update(); keepPixels(tex);
    this.tex = tex;
    const m = new StandardMaterial('puffs', scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
    new PuffPlugin(m);
    this.material = m;
    this.mesh = MeshBuilder.CreatePlane('puffs', { size: 1 }, scene);
    this.mesh.material = m;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('puffLook', this.looks, 4, false);
    this.mesh.setEnabled(false);
    scene.onAfterActiveMeshesEvaluationObservable.add(this.write);
  }

  /** Emits one puff at a scene position. */
  emit(kind: PuffKind, x: number, y: number, z: number, o: PuffOptions = {}): void {
    const look = LOOK[kind];
    while (this.live.length >= MAX_PUFFS) this.live.shift();
    this.live.push({
      s: 0, a: 0, far: 0, kind, age: 0, life: o.life ?? look.life, x, y, z, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0,
      size: o.size ?? look.size, grow: o.grow ?? look.grow, alpha: o.alpha ?? look.alpha, keep: o.keep ?? 1,
    });
    this.place(this.live[this.live.length - 1] as Puff);
    this.mesh.setEnabled(true);
  }

  private place(p: Puff): void {
    const t = p.age / p.life;
    p.s = p.size * (1 + (p.grow - 1) * t);
    // opacity in, then out: a puff swells over its first fifth and thins to nothing
    const a = p.alpha * (t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8);
    p.a = Math.max(0, Math.min(1, a));
  }

  /** The instances for this frame: every plane faces the camera's view plane (as `BILLBOARDMODE_ALL` does), farthest first. */
  private readonly write = (): void => {
    const camera = this.scene.activeCamera;
    if (camera === null || this.live.length === 0) return;
    const v = camera.getViewMatrix().m;
    const eye = camera.globalPosition;
    const flip = this.scene.useRightHandedSystem ? -1 : 1;
    const order = this.order;
    order.length = 0;
    this.centre.setAll(0);
    for (const p of this.live) {
      p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
      order.push(p);
      this.centre.x += p.x; this.centre.y += p.y; this.centre.z += p.z;
    }
    order.sort((a, b) => b.far - a.far);
    const out = this.matrices;
    for (let i = 0; i < order.length; i++) {
      const p = order[i]!, k = i * 16, look = LOOK[p.kind];
      out[k] = p.s * v[0]!; out[k + 1] = p.s * v[4]!; out[k + 2] = p.s * v[8]!;
      out[k + 4] = p.s * v[1]!; out[k + 5] = p.s * v[5]!; out[k + 6] = p.s * v[9]!;
      out[k + 8] = flip * v[2]!; out[k + 9] = flip * v[6]!; out[k + 10] = flip * v[10]!;
      out[k + 12] = p.x; out[k + 13] = p.y; out[k + 14] = p.z; out[k + 15] = 1;
      this.looks[i * 4] = look.color[0]; this.looks[i * 4 + 1] = look.color[1]; this.looks[i * 4 + 2] = look.color[2];
      this.looks[i * 4 + 3] = p.a + (look.additive ? 2 : 0);
    }
    this.mesh.thinInstanceCount = order.length;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('puffLook');
    // where the whole cloud stands, for its place among the other see-through things
    this.centre.scaleInPlace(1 / order.length);
    this.mesh.setBoundingInfo(new BoundingInfo(this.centre, this.centre));
  };

  private retire(i: number): void {
    this.live.splice(i, 1);
  }

  /** Advances every puff by `dt` seconds. */
  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i] as Puff;
      p.age += dt;
      if (p.age >= p.life) { this.retire(i); continue; }
      const drag = Math.pow(p.keep, dt);
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      this.place(p);
    }
    this.mesh.setEnabled(this.live.length > 0);
  }

  /** Puffs alive now (for tests and QA). */
  count(): number { return this.live.length; }

  /** How many of the live puffs are of a kind. */
  countOf(kind: PuffKind): number { return this.live.filter((p) => p.kind === kind).length; }

  clear(): void {
    this.live.length = 0;
    this.mesh.setEnabled(false);
  }

  dispose(): void {
    this.clear();
    this.scene.onAfterActiveMeshesEvaluationObservable.removeCallback(this.write);
    this.mesh.dispose();
    this.material.dispose();
    this.tex.dispose();
  }
}
