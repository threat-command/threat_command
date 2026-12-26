// The placed objects of one map: prototypes (merged meshes, built once each) drawn as thin instances at EA's positions.
import { type Mesh, type Scene, type TransformNode } from '@babylonjs/core';
import { type MapLookV0, type MapV0, type PackSource, type VisualStatesV1 } from '@threat-command/packs';
import { parseVisualStates } from '../render/visualStatesCompat';
import { treeSway } from '../render/sway';
import { HouseColorizer } from '../render/houseColorApply';
import { ModelLoader } from '../render/modelLoader';
import { hideInstance, instancesInside, type Footprint } from './footprint';
import { groundHeight, placementMatrix, type HeightGrid } from './placement';
import { colorlessKeyString, groupByPrototype, planPlacements, type PlacedObject } from './prototypePlan';
import { buildPrototype, type Prototype } from './prototypes';
import { mapConditions } from './stateForMap';

export interface ObjectLayerSnapshot {
  placeable: number;
  prototypes: number;
  instances: number;
  /** Prototypes whose build failed (a stand-in was drawn, or with `drawStandIns` off, nothing: EA draws nothing for an object it cannot draw). Each is listed in `problems`. */
  placeholders: number;
  /** Placements not drawn, by reason ('none-renderer', 'unsupported-renderer', 'no-model', 'all-hidden', 'failed'). */
  skipped: Record<string, number>;
  /** Prototype build problems: object id and the first note. */
  problems: Array<{ object: string; note: string }>;
  buildMs: number;
  triangles: number;
  recolouredTextures: number;
  colourFailures: string[];
}

const dec = new TextDecoder();
/** Convention shared with the importer (`visualStatesPath`): the skin pack keeps each object's states at `visual-states/<id>.json`. */
export const visualStatesFile = (objectId: string): string => `visual-states/${objectId}.json`;

export class ObjectLayer {
  private readonly loader: ModelLoader;
  private readonly colorizer: HouseColorizer;
  private prototypes: Prototype[] = [];
  private readonly visualCache = new Map<string, Promise<VisualStatesV1 | null>>();
  private snap: ObjectLayerSnapshot = emptySnapshot();
  /** The thin-instance sets drawn, with each instance's position, so a footprint can hide the scenery in it (event `clearedForConstruction`). */
  private sets: { meshes: Mesh[]; matrices: Float32Array; xy: Float32Array }[] = [];

  /** `drawStandIns`: draw the magenta wireframe cube for an object that cannot be built (the viewer's QA); the game leaves it off and counts the failure instead. */
  constructor(private readonly scene: Scene, private readonly parent: TransformNode, private readonly skinPack: PackSource, private readonly drawStandIns = false) {
    this.loader = new ModelLoader(scene, skinPack);
    this.colorizer = new HouseColorizer(scene, { pathOf: (t) => this.loader.pathOfTexture(t), read: (p) => this.loader.read(p) });
  }

  private visualStates(objectId: string): Promise<VisualStatesV1 | null> {
    let p = this.visualCache.get(objectId);
    if (!p) {
      p = (async () => {
        const path = visualStatesFile(objectId);
        if (!(await this.skinPack.has(path))) return null;
        const parsed: unknown = JSON.parse(dec.decode(await this.skinPack.read(path)));
        return parseVisualStates(parsed, objectId);
      })();
      this.visualCache.set(objectId, p);
    }
    return p;
  }

  /** Builds every prototype the map needs and places all instances. `onProgress(done, total)` counts prototypes. */
  async build(map: MapV0, look: MapLookV0, grid: HeightGrid, onProgress?: (done: number, total: number) => void): Promise<ObjectLayerSnapshot> {
    const t0 = performance.now();
    this.clear();
    const placed = planPlacements(map, look);
    const groups = groupByPrototype(placed);
    const snap = emptySnapshot();
    snap.placeable = placed.length;

    // A prototype with no colour-sensitive part serves every colour: remember it under its colourless key.
    const shared = new Map<string, Prototype>();
    const instancesOf = new Map<Prototype, PlacedObject[]>();
    let done = 0;
    for (const g of groups) {
      onProgress?.(done++, groups.length);
      const plainKey = colorlessKeyString(g.key);
      let proto = shared.get(plainKey);
      if (!proto) {
        const conds = mapConditions({ weather: g.key.snow ? 'snowy' : 'normal', timeOfDay: g.key.night ? 'night' : 'morning' });
        proto = await buildPrototype({ scene: this.scene, loader: this.loader, colorizer: this.colorizer, visualStates: (id) => this.visualStates(id), drawStandIns: this.drawStandIns }, g.key, conds);
        if (proto.colorlessKey !== null) shared.set(proto.colorlessKey, proto);
        this.prototypes.push(proto);
        if (proto.kind === 'placeholder' || proto.kind === 'failed') snap.problems.push({ object: g.key.objectId, note: proto.notes.at(-1) ?? 'placeholder' });
      }
      const list = instancesOf.get(proto) ?? [];
      list.push(...g.placements);
      instancesOf.set(proto, list);
    }
    onProgress?.(groups.length, groups.length);

    for (const [proto, list] of instancesOf) {
      if (proto.kind === 'failed') {
        snap.skipped['failed'] = (snap.skipped['failed'] ?? 0) + list.length;
        snap.placeholders++;
        continue;
      }
      if (proto.kind === 'nothing') {
        const reason = proto.notes.map((n) => n.split(': ')[1] ?? 'no-model')[0] ?? 'no-model';
        snap.skipped[reason] = (snap.skipped[reason] ?? 0) + list.length;
        continue;
      }
      const buf = new Float32Array(list.length * 16);
      const xy = new Float32Array(list.length * 2);
      list.forEach((p, i) => {
        const [x, y, z] = p.object.position;
        xy[i * 2] = x;
        xy[i * 2 + 1] = y;
        buf.set(placementMatrix(x, y, z, p.object.angle, groundHeight(grid, x, y)), i * 16);
      });
      for (const mesh of proto.meshes) {
        mesh.parent = this.parent;
        mesh.thinInstanceSetBuffer('matrix', buf, 16, true);
        mesh.thinInstanceRefreshBoundingInfo(true);
        mesh.thinInstanceEnablePicking = false;
      }
      this.sets.push({ meshes: proto.meshes, matrices: buf, xy });
      // trees sway in the look pass (WP-B): it moves the live matrices and uploads them
      if (proto.tree === true) treeSway.add({ matrices: buf, refresh: () => { for (const mesh of proto.meshes) mesh.thinInstanceBufferUpdated('matrix'); } });
      snap.instances += list.length;
      snap.triangles += proto.triangles * list.length;
      if (proto.kind === 'placeholder') snap.placeholders++;
    }
    snap.prototypes = this.prototypes.filter((p) => p.kind !== 'nothing' && p.kind !== 'failed').length;
    snap.recolouredTextures = this.colorizer.stats.recolouredTextures;
    snap.colourFailures = [...this.colorizer.stats.failures];
    snap.buildMs = Math.round(performance.now() - t0);
    this.snap = snap;
    return snap;
  }

  snapshot(): ObjectLayerSnapshot { return this.snap; }

  /** Hides every placed object standing in the footprint (plus `margin`); returns how many. */
  hideWithin(f: Footprint, margin = 4): number {
    let hidden = 0;
    for (const set of this.sets) {
      const inside = instancesInside(f, set.xy, margin);
      if (inside.length === 0) continue;
      for (const i of inside) hideInstance(set.matrices, i);
      for (const mesh of set.meshes) mesh.thinInstanceBufferUpdated('matrix');
      hidden += inside.length;
    }
    return hidden;
  }

  /** World-space bounding box of everything the layer draws, for framing and tests. */
  bounds(): { min: [number, number, number]; max: [number, number, number] } | null {
    let min: [number, number, number] | null = null;
    let max: [number, number, number] | null = null;
    for (const p of this.prototypes) for (const m of p.meshes) {
      const b = m.getBoundingInfo().boundingBox;
      const lo = b.minimumWorld, hi = b.maximumWorld;
      min = min ? [Math.min(min[0], lo.x), Math.min(min[1], lo.y), Math.min(min[2], lo.z)] : [lo.x, lo.y, lo.z];
      max = max ? [Math.max(max[0], hi.x), Math.max(max[1], hi.y), Math.max(max[2], hi.z)] : [hi.x, hi.y, hi.z];
    }
    return min && max ? { min, max } : null;
  }

  private clear(): void {
    for (const p of this.prototypes) for (const m of p.meshes) { const mat = m.material; m.dispose(false, false); mat?.dispose(false, false); }
    this.prototypes = [];
    this.sets = [];
    treeSway.clear();
    this.snap = emptySnapshot();
  }

  dispose(): void {
    this.clear();
    this.colorizer.dispose();
    this.loader.dispose();
  }
}

function emptySnapshot(): ObjectLayerSnapshot {
  return { placeable: 0, prototypes: 0, instances: 0, placeholders: 0, skipped: {}, problems: [], buildMs: 0, triangles: 0, recolouredTextures: 0, colourFailures: [] };
}
