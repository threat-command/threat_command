// The Rabble crowd (2050 game): a mob is drawn as a mass of people, not as one figure. The Rabble nexus (the object with a `spawn` module whose members share its health, found from the
// ruleset by `crowdTemplates`) does not draw its own big figure; round its position a crowd of small low-poly figures mills about, hopping, turning and throwing an arm up, and thins as the
// mob's health falls (`crowdSize`). The sim's own ten members are real objects drawn on top, as themselves, and keep fighting; the crowd is the body of the mob they belong to.
// Two thin-instance batches (the figure, the raised arm), one shared lit material, positions rewritten on the CPU each frame: a hundred figures are two draw calls, and nothing is cloned.
import { Color3, StandardMaterial, VertexData, type Scene } from '@babylonjs/core';
import { InstanceBatch } from './instanceBatch';
import { crowdPose, crowdSize, crowdSlot } from './tellRules';
import type { Pose } from '../sim/snapshotStore';

/** Figures the whole scene may draw (about forty full mobs). */
export const CROWD_CAP = 640;
/** The figure's standing height in sim units at scale 1 (the ten real members are about this tall). */
const FIGURE_H = 8.5;

type Rgb = [number, number, number];

interface Box { cx: number; cz: number; y0: number; w: number; h: number; d: number; color: Rgb }

/** Boxes merged into one mesh with a vertex colour each (clothes are white-ish so the instance colour tints them; skin and boots keep their own). */
function boxesData(boxes: readonly Box[]): VertexData {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const b of boxes) {
    const x0 = b.cx - b.w / 2, x1 = b.cx + b.w / 2, y0 = b.y0, y1 = b.y0 + b.h, z0 = b.cz - b.d / 2, z1 = b.cz + b.d / 2;
    const faces: [number[][], number[]][] = [
      [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]],
      [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
      [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]],
      [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
      [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]],
    ];
    for (const [corners, n] of faces) {
      const base = pos.length / 3;
      for (const c of corners) { pos.push(c[0] as number, c[1] as number, c[2] as number); nor.push(n[0] as number, n[1] as number, n[2] as number); col.push(b.color[0], b.color[1], b.color[2], 1); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const d = new VertexData();
  d.positions = pos; d.normals = nor; d.colors = col; d.indices = idx;
  return d;
}

const BOOT: Rgb = [0.12, 0.11, 0.1];
const CLOTH: Rgb = [0.8, 0.8, 0.8];
const SKIN: Rgb = [0.6, 0.46, 0.36];
/** A standing figure one unit tall: boots and legs with a gap between them, a narrow torso, arms hanging, a head. */
export function figureData(): VertexData {
  return boxesData([
    { cx: -0.075, cz: 0, y0: 0, w: 0.11, h: 0.46, d: 0.13, color: BOOT },
    { cx: 0.075, cz: 0, y0: 0, w: 0.11, h: 0.46, d: 0.13, color: BOOT },
    { cx: 0, cz: 0, y0: 0.44, w: 0.32, h: 0.38, d: 0.17, color: CLOTH },
    { cx: -0.205, cz: 0, y0: 0.46, w: 0.085, h: 0.34, d: 0.1, color: CLOTH },
    { cx: 0.205, cz: 0, y0: 0.46, w: 0.085, h: 0.34, d: 0.1, color: CLOTH },
    { cx: 0, cz: 0, y0: 0.82, w: 0.15, h: 0.16, d: 0.15, color: SKIN },
  ]);
}
/** The raised arm: a stick one unit long standing from y 0 (scaled to the lift), with a fist. */
export function armData(): VertexData {
  return boxesData([
    { cx: 0, cz: 0, y0: 0, w: 0.16, h: 0.8, d: 0.16, color: CLOTH },
    { cx: 0, cz: 0, y0: 0.8, w: 0.26, h: 0.2, d: 0.26, color: SKIN },
  ]);
}

/** Clothing tones of the mob: rust, olive, slate, mustard, brown. Each figure takes one and a fifth of its owner's colour. */
const TONES: readonly Rgb[] = [[0.36, 0.22, 0.17], [0.26, 0.29, 0.2], [0.22, 0.25, 0.3], [0.4, 0.33, 0.18], [0.27, 0.21, 0.19]];

export interface CrowdHost {
  heightAt(): (x: number, y: number) => number;
  ownerHex(owner: number): string | null;
  /** Stop drawing the nexus's own figure (the crowd stands in for it). */
  hideBody(id: number): void;
  /** Whether this template is a mob nexus. */
  isMob(template: string): boolean;
}

export class RabbleCrowd {
  readonly figures: InstanceBatch;
  private readonly arms: InstanceBatch;
  private readonly mat: StandardMaterial;
  private readonly prev = new Map<number, { x: number; y: number; ms: number; moving: number }>();
  /** What the last frame drew. */
  readonly last = { mobs: 0, figures: 0, arms: 0 };

  constructor(scene: Scene, private readonly host: CrowdHost) {
    this.mat = new StandardMaterial('crowd', scene);
    // the 2050 sun is strong (2.6): white diffuse would blow the dark clothes out to orange and pink
    this.mat.diffuseColor = new Color3(0.4, 0.4, 0.4);
    this.mat.emissiveColor = new Color3(0.03, 0.03, 0.03);
    this.mat.specularColor = Color3.Black();
    this.mat.backFaceCulling = true;
    this.figures = new InstanceBatch(scene, 'crowd-figures', figureData(), CROWD_CAP);
    this.arms = new InstanceBatch(scene, 'crowd-arms', armData(), CROWD_CAP);
    this.figures.mesh.material = this.mat;
    this.arms.mesh.material = this.mat;
    this.figures.end();
    this.arms.end();
  }

  update(nowMs: number, cur: ReadonlyMap<number, Pose>): void {
    const heightAt = this.host.heightAt();
    this.figures.begin();
    this.arms.begin();
    const seen = new Set<number>();
    let mobs = 0;
    for (const p of cur.values()) {
      if (!this.host.isMob(p.template) || p.ghost || p.masked || p.dead || p.construction !== -1) continue;
      seen.add(p.id);
      this.host.hideBody(p.id);
      // a march: how fast the nexus moved since the last frame, smoothed
      const before = this.prev.get(p.id);
      let moving = before?.moving ?? 0;
      if (before !== undefined && nowMs > before.ms) {
        const speed = Math.hypot(p.x - before.x, p.y - before.y) / ((nowMs - before.ms) / 1000);
        moving += (Math.min(1, speed / 30) - moving) * 0.15;
      }
      this.prev.set(p.id, { x: p.x, y: p.y, ms: nowMs, moving });
      const tint = this.host.ownerHex(p.owner);
      const own = tint === null ? ([0.5, 0.5, 0.5] as Rgb) : (() => { const c = Color3.FromHexString(tint); return [c.r, c.g, c.b] as Rgb; })();
      const n = crowdSize(p.health);
      mobs++;
      for (let i = 0; i < n; i++) {
        const slot = crowdSlot(p.id, i);
        const pose = crowdPose(slot, nowMs, moving, p.yaw);
        const x = p.x + pose.dx;
        const y = p.y + pose.dy;
        const h = FIGURE_H * slot.scale;
        const tone = TONES[Math.floor(slot.tone * TONES.length) % TONES.length] as Rgb;
        const r = tone[0] * 0.8 + own[0] * 0.2;
        const g = tone[1] * 0.8 + own[1] * 0.2;
        const b = tone[2] * 0.8 + own[2] * 0.2;
        const z = heightAt(x, y) + pose.lift;
        // the model faces +z at yaw 0; the sim's y is Babylon's -z
        if (!this.figures.push(x, z, -y, -pose.yaw, h, h, h, r, g, b)) break;
        if (pose.armUp > 0.05) this.arms.push(x + Math.cos(pose.yaw) * h * 0.26, z + h * 0.78, -(y + Math.sin(pose.yaw) * h * 0.26) * 1, -pose.yaw, h * 0.22, h * 0.45 * pose.armUp, h * 0.22, r * 0.9, g * 0.9, b * 0.9);
      }
    }
    for (const id of this.prev.keys()) if (!seen.has(id)) this.prev.delete(id);
    this.last.mobs = mobs;
    this.last.figures = this.figures.count;
    this.last.arms = this.arms.count;
    this.figures.end();
    this.arms.end();
  }

  dispose(): void {
    this.figures.dispose();
    this.arms.dispose();
    this.mat.dispose();
  }
}
