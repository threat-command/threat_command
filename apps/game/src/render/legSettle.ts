// A walker's legs from one picture to the next. Every change of state builds the unit's picture anew with its legs at rest (skin.ts `enter`), so a walker that stopped in mid-stride used to snap to
// its rest pose in one frame, and one that set off jumped into the middle of its cycle. The pose the old picture was left in is carried over instead: a walker that stops puts its feet down in one or
// two short steps (`LegSettle`), one that sets off grows into its walk (`WALK_IN_SECONDS`), and one whose picture changes on the move (damaged) goes on from the same moment of its cycle.
import { Quaternion, Vector3 } from '@babylonjs/core';
import type { TransformNode } from '@babylonjs/core';

export interface NodePose { position: Vector3; rotation: Quaternion }

/** How a picture's walking parts stood when it was taken away. */
export interface LeftPose {
  /** The local place and turn of every node the walk drives (the legs, the hull that bobs over them), by name. */
  nodes: ReadonlyMap<string, NodePose>;
  /** How far the model root rode above its own place, model units. */
  ride: number;
  /** The middle of each foot's sole in the foot's own frame, by the name of the node the foot is on (`LEG_n`, or a jointed leg's last part). */
  soles: ReadonlyMap<string, Vector3>;
  /** How long one step of the walk took, seconds. */
  stepSeconds: number;
  /** The walk that played and its frame, or null when the legs were already coming to rest. */
  walk: { clip: string; frame: number } | null;
}

/** How long a walk takes to grow from the pose the legs were in to its full stride. */
export const WALK_IN_SECONDS = 0.18;
/** The time one foot takes to its rest place: the walk's own step, within these bounds, so a small walker is not slow to stand and a tall one does not stamp. */
const STEP_SECONDS_MIN = 0.16, STEP_SECONDS_MAX = 0.4;
/** The second set of feet leaves the ground when the first is this far through its step. */
const SECOND_AFTER = 0.8;
/** A foot this share of the hip's height above where it stands at rest is in the air. */
const IN_THE_AIR = 0.05;
/** How high a foot is carried to its rest place, as a share of how far it goes, and the most of the hip's height that may be. */
const CARRY = 0.35, CARRY_MAX = 0.3;

/** Part of a walker's leg (`LEG_n`, `LEG_n_KNEE`: docs/formats/unit-asset-contract.md). A soldier's bones are named otherwise, and he has an idle clip of his own to stand by. */
export const isLegPart = (name: string): boolean => /^LEG_?\d/i.test(name);

const ease = (t: number): number => t * t * (3 - 2 * t);

export const poseOf = (n: TransformNode): NodePose => ({
  position: n.position.clone(), rotation: n.rotationQuaternion?.clone() ?? Quaternion.FromEulerAngles(n.rotation.x, n.rotation.y, n.rotation.z),
});

/** Puts a pose on the nodes of a picture. */
export function putPose(nodes: ReadonlyMap<string, TransformNode>, pose: ReadonlyMap<string, NodePose>): void {
  for (const [name, at] of pose) {
    const n = nodes.get(name);
    if (n === undefined) continue;
    n.position.copyFrom(at.position);
    n.rotationQuaternion = at.rotation.clone();
  }
}

interface Mover { node: TransformNode; from: NodePose; to: NodePose; delay: number; seconds: number; carry: Vector3 }

/** Brings a new picture's legs from the pose the old one was left in to their rest pose: the feet in the air come down first (or, with all of them down, the trailing ones), then the others step. */
export class LegSettle {
  /** How long it takes in all, seconds. */
  readonly seconds: number;
  private at = 0;
  private readonly rootY: number;
  private readonly movers: Mover[] = [];

  /** `nodes` are the new picture's, at rest; those in `driven` have a clip of their own and are left to it. */
  constructor(private readonly root: TransformNode, nodes: ReadonlyMap<string, TransformNode>, readonly left: LeftPose, driven: ReadonlySet<unknown>) {
    const step = Math.min(STEP_SECONDS_MAX, Math.max(STEP_SECONDS_MIN, left.stepSeconds));
    this.rootY = root.position.y;
    const parts = [...left.nodes].flatMap(([name, from]) => {
      const node = nodes.get(name);
      return node === undefined || driven.has(node) ? [] : [{ name, node, from, to: poseOf(node), sole: left.soles.get(name) }];
    });
    root.computeWorldMatrix(true);
    const toRoot = root.getWorldMatrix().clone().invert();
    // where a point of a node is under the root (x forward, y up)
    const under = (n: TransformNode, at: Vector3): Vector3 => Vector3.TransformCoordinates(Vector3.TransformCoordinates(at, n.computeWorldMatrix(true)), toRoot);
    const feet = parts.flatMap((p) => (p.sole === undefined ? [] : [{ node: p.node, sole: p.sole, rest: under(p.node, p.sole) }]));
    // the parts of a foot's leg are those that carry this foot and no other: one node, or thigh, knee and shin; the first of them is where the leg meets the body
    const legs = feet.map((f) => {
      const own = parts.filter((p) => feet.filter((g) => g.node === p.node || g.node.isDescendantOf(p.node)).length === 1 && (p.node === f.node || f.node.isDescendantOf(p.node)));
      const hip = own.find((p) => !own.some((q) => q !== p && p.node.isDescendantOf(q.node)))?.node ?? f.node;
      return {
        ...f, own: new Set(own.map((p) => p.node)), hip, height: Math.max(1e-6, under(hip, Vector3.Zero()).y - f.rest.y),
        up: Vector3.TransformNormal(Vector3.Up(), root.getWorldMatrix().multiply(((hip.parent as TransformNode | null) ?? root).getWorldMatrix().clone().invert())),
      };
    });
    putPose(nodes, new Map(parts.map((p) => [p.name, p.from])));
    const steps = legs.map((l) => {
      const now = under(l.node, l.sole);
      return { ...l, gone: Math.hypot(now.x - l.rest.x, now.z - l.rest.z), air: now.y - l.rest.y > IN_THE_AIR * l.height, behind: now.x < l.rest.x };
    });
    root.position.y = this.rootY + left.ride;
    const anyInTheAir = steps.some((f) => f.air);
    const delayOf = (f: (typeof steps)[number]): number => ((anyInTheAir ? f.air : f.behind) ? 0 : SECOND_AFTER * step);
    this.seconds = steps.length === 0 ? step : Math.max(...steps.map((f) => delayOf(f) + step));
    for (const p of parts) {
      const leg = steps.find((f) => f.own.has(p.node));
      this.movers.push({
        node: p.node, from: p.from, to: p.to, delay: leg === undefined ? 0 : delayOf(leg), seconds: leg === undefined ? this.seconds : step,
        carry: leg?.hip === p.node && !leg.air ? leg.up.scale(Math.min(CARRY * leg.gone, CARRY_MAX * leg.height)) : Vector3.Zero(),
      });
    }
  }

  /** Goes on by `dt` seconds; true once every part is at rest. */
  step(dt: number): boolean {
    this.at += Math.max(0, dt);
    for (const m of this.movers) {
      const t = Math.min(1, Math.max(0, (this.at - m.delay) / m.seconds)), k = ease(t);
      Vector3.LerpToRef(m.from.position, m.to.position, k, m.node.position);
      if (t > 0 && t < 1) m.node.position.addInPlace(m.carry.scale(Math.sin(Math.PI * t)));
      m.node.rotationQuaternion = Quaternion.Slerp(m.from.rotation, m.to.rotation, k);
    }
    const done = this.at >= this.seconds;
    this.root.position.y = this.rootY + this.left.ride * (done ? 0 : 1 - ease(this.at / this.seconds));
    return done;
  }

  /** The pose the legs are in now, for a picture that changes again before they are at rest. */
  leave(): LeftPose {
    return { ...this.left, nodes: new Map(this.movers.map((m) => [m.node.name, poseOf(m.node)])), ride: this.root.position.y - this.rootY, walk: null };
  }
}
