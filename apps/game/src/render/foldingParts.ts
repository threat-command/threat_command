// Two 2050 models ship as one piece with a part that has to move for the unit to stand right, so the part is cut free once, when the model loads (as `turretSplit.ts` cuts a gun head), and the
// skin turns it on its hinge (`skin.ts` `stepFold`):
//   Cinder   the outer wings. The bomber spans 59 units and the Airstrip's parking rows are 40 apart, so on a full strip the wing tips crossed. It folds them up while it is parked.
//   Batch    the rear ramp. It ended 4 m up in the air. It runs out to the ground while the printer stands (what it prints steps off there) and closes the door while it walks.
// The other models have nothing to cut and are left whole.
import { Mesh, Quaternion, TransformNode, Vector3, VertexData, type AssetContainer, type Scene } from '@babylonjs/core';

/** One part to cut: the triangles of the model's one-piece `HULL` whose middle `takes` says yes to. All in the model's own frame, metres: x forward, y left, z up. */
interface Cut {
  node: string;
  hinge: readonly [number, number, number];
  takes(x: number, y: number, z: number): boolean;
  /** Sections that slide out from under the part, one more node each (`<node>2`, `<node>3`), drawn from the same geometry. */
  sections?: number;
}

const WING_HINGE = 4.6;

/** By the model's root node, lower case (a model's LODs and damaged variant share it). */
const CUTS: Readonly<Record<string, readonly Cut[]>> = {
  cinder: [
    { node: 'WING_L', hinge: [0, WING_HINGE, 1.2], takes: (_x, y) => y > WING_HINGE },
    { node: 'WING_R', hinge: [0, -WING_HINGE, 1.2], takes: (_x, y) => y < -WING_HINGE },
  ],
  batch: [{ node: 'RAMP', hinge: [-4.25, 0, 6.55], takes: (x, _y, z) => x < -4.33 && z < 6.75, sections: 3 }],
};

/** Cuts the parts of a freshly loaded model free, if it has any. A wreck keeps its shape. Returns the names of the nodes made. */
export function cutFoldingParts(container: AssetContainer, scene: Scene, path: string): string[] {
  const root = path.includes('_wreck') ? undefined : container.transformNodes.find((n) => CUTS[n.name.toLowerCase()] !== undefined);
  if (root === undefined) return [];
  const made: string[] = [];
  // new nodes and meshes go to the container alone: left in the scene too, each would be drawn once more at the map's corner
  const keepNode = (n: TransformNode): void => { scene.removeTransformNode(n); container.transformNodes.push(n); made.push(n.name); };
  const keepMesh = (m: Mesh): void => { scene.removeMesh(m); container.meshes.push(m); };
  root.computeWorldMatrix(true);
  const toModel = root.getWorldMatrix().clone().invert();
  for (const cut of CUTS[root.name.toLowerCase()] as readonly Cut[]) {
    for (const mesh of container.meshes.slice()) {
      const pos = mesh instanceof Mesh ? mesh.getVerticesData('position') : null, idx = mesh.getIndices(), hull = mesh.parent;
      if (!(mesh instanceof Mesh) || pos === null || idx === null || !(hull instanceof TransformNode) || hull.name !== 'HULL') continue;
      const m = mesh.computeWorldMatrix(true).multiply(toModel);
      const at = new Vector3(), mid = new Vector3();
      const part: number[] = [], rest: number[] = [];
      for (let i = 0; i + 2 < idx.length; i += 3) {
        mid.setAll(0);
        for (let k = 0; k < 3; k++) {
          const v = 3 * (idx[i + k] as number);
          Vector3.TransformCoordinatesFromFloatsToRef(pos[v] as number, pos[v + 1] as number, pos[v + 2] as number, m, at);
          mid.addInPlace(at);
        }
        (cut.takes(mid.x / 3, mid.y / 3, mid.z / 3) ? part : rest).push(idx[i] as number, idx[i + 1] as number, idx[i + 2] as number);
      }
      if (part.length === 0 || rest.length === 0) continue;
      const hinge = new TransformNode(cut.node, scene);
      hinge.parent = hull;
      hinge.position.copyFrom(Vector3.TransformCoordinates(new Vector3(...cut.hinge), root.getWorldMatrix().multiply(hull.computeWorldMatrix(true).clone().invert())));
      hinge.rotationQuaternion = Quaternion.Identity();
      keepNode(hinge);
      const data = VertexData.ExtractFromMesh(mesh);
      data.indices = part;
      const piece = new Mesh(`${cut.node}_MESH`, scene);
      data.applyToMesh(piece, false);
      piece.material = mesh.material;
      piece.isPickable = mesh.isPickable;
      piece.metadata = mesh.metadata;
      piece.sideOrientation = mesh.sideOrientation; // glTF winds its triangles the other way round: without this the part is drawn inside out
      piece.parent = hinge;
      // the piece keeps its place: its mesh's own transform under the hull, taken from the hinge
      piece.position.copyFrom(mesh.position).subtractInPlace(hinge.position);
      piece.rotationQuaternion = mesh.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(mesh.rotation);
      piece.scaling.copyFrom(mesh.scaling);
      keepMesh(piece);
      mesh.setIndices(rest, mesh.getTotalVertices());
      for (let s = 2; s <= (cut.sections ?? 1); s++) {
        const section = new TransformNode(`${cut.node}${s}`, scene);
        section.parent = hinge;
        keepNode(section);
        keepMesh(piece.clone(`${cut.node}${s}_MESH`, section));
      }
      break;
    }
  }
  return made;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** How far up a Cinder's wing turns, radians, at `t` from 0 (spread) to 1 (folded, just past upright). */
export const wingFold = (t: number): number => smooth(t) * 1.66;

/** The ramp's length and slope as modelled, metres and radians below level. */
const RAMP_LENGTH = 3.585, RAMP_SLOPE = 0.697;
/** Closed against the door, and down to the ground: the door sill is 6.55 m up, and three sections at 50 degrees reach it with a metre of overlap each. */
const RAMP_CLOSED = 1.5, RAMP_DOWN = -0.873;
const RAMP_SLIDE = (6.55 / Math.sin(-RAMP_DOWN) - RAMP_LENGTH) / 2;
/** Each section runs this far under the one before it. */
const RAMP_THICK = 0.09;

/** The ramp at `t` from 0 (closed) to 1 (down): its turn on the hinge from the modelled pose, radians, and how far each section has slid out from the one above it, metres. It swings down first. */
export function rampAt(t: number): { turn: number; slide: number } {
  const swing = smooth(Math.min(1, t / 0.6)), run = smooth(Math.max(0, (t - 0.45) / 0.55));
  return { turn: RAMP_CLOSED + (RAMP_DOWN - RAMP_CLOSED) * swing + RAMP_SLOPE, slide: RAMP_SLIDE * run };
}

/** Seconds a fold takes, and how long a printer stands before it lets its ramp down (it pauses at corners and in traffic). */
export const FOLD_SECONDS = 1.1;
export const RAMP_WAIT_SECONDS = 0.35;

/** The moving parts of one instance's model, found once when its picture is entered. */
export interface FoldingParts { wings: readonly [TransformNode, TransformNode] | null; ramp: readonly TransformNode[] | null }

export function foldingPartsOf(nodes: ReadonlyMap<string, TransformNode>): FoldingParts | null {
  const left = nodes.get('WING_L'), right = nodes.get('WING_R');
  const wings = left?.rotationQuaternion != null && right?.rotationQuaternion != null ? [left, right] as const : null;
  const ramp = ['RAMP', 'RAMP2', 'RAMP3'].flatMap((n) => nodes.get(n) ?? []);
  return wings === null && ramp.length !== 3 ? null : { wings, ramp: ramp.length === 3 ? ramp : null };
}

/** Poses the parts at `t`: 0 as the unit travels (wings spread, ramp closed), 1 as it stands (wings folded, ramp down). */
export function poseFoldingParts(parts: FoldingParts, t: number): void {
  if (parts.wings !== null) {
    const a = wingFold(t);
    Quaternion.RotationAxisToRef(FORWARD, a, parts.wings[0].rotationQuaternion as Quaternion);
    Quaternion.RotationAxisToRef(FORWARD, -a, parts.wings[1].rotationQuaternion as Quaternion);
  }
  if (parts.ramp !== null) {
    const { turn, slide } = rampAt(t);
    const [hinge, ...sections] = parts.ramp as [TransformNode, ...TransformNode[]];
    Quaternion.RotationAxisToRef(LEFT, turn, hinge.rotationQuaternion as Quaternion);
    sections.forEach((s, i) => {
      s.setEnabled(slide > 0);
      const along = (i + 1) * slide, under = (i + 1) * RAMP_THICK;
      s.position.set(-along * Math.cos(RAMP_SLOPE) + under * Math.sin(RAMP_SLOPE), 0, -along * Math.sin(RAMP_SLOPE) - under * Math.cos(RAMP_SLOPE));
    });
  }
}

const FORWARD = new Vector3(1, 0, 0);
const LEFT = new Vector3(0, 1, 0);
