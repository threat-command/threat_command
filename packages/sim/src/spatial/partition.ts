// Spatial partition (plan 5.6). Spec: docs/components/partition.md.
// A uniform grid of `cellSize` cells over the map; each cell holds object ids sorted ascending. Objects re-bucket
// in scheduler step 4 (`step`) and immediately on create/teleport (`update`). Queries return objects sorted by
// (distance^2, id), so equal distances resolve deterministically.

import type { CollideHook, DistanceType, MapSource, ObjectId, Partition, PlayerIndex, SimObject, Vec3 } from '../contracts';
import { distance, distanceSquared } from './distance';
import { boundingCircleRadius, boundingSphereRadius } from './geometry';
import { withState } from '../persist/registry';

interface Tracked {
  obj: SimObject;
  cell: number;
  /** Position at the end of the previous `step` (or at insertion): an object whose position differs moved this tick. */
  lastX: number;
  lastY: number;
  lastZ: number;
}

export interface PartitionOptions {
  /** World units per grid cell; the ruleset's `PartitionCellSize` (stock 40). */
  cellSize: number;
}

/** Inserts `id` into an ascending-sorted array (no duplicates). */
function insertSorted(list: ObjectId[], id: ObjectId): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as number) < id) lo = mid + 1;
    else hi = mid;
  }
  if (list[lo] !== id) list.splice(lo, 0, id);
}

function removeSorted(list: ObjectId[], id: ObjectId): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as number) < id) lo = mid + 1;
    else hi = mid;
  }
  if (list[lo] === id) list.splice(lo, 1);
}

export function createPartition(map: MapSource, opts: PartitionOptions): Partition {
  const cellSize = opts.cellSize;
  if (!(cellSize > 0)) throw new Error(`partition cell size must be positive, got ${cellSize}`);
  const lo = map.fullExtent.lo;
  const cols = Math.max(1, Math.ceil((map.fullExtent.hi.x - lo.x) / cellSize));
  const rows = Math.max(1, Math.ceil((map.fullExtent.hi.y - lo.y) / cellSize));
  const st = {
    cells: [] as ObjectId[][],
    tracked: new Map<ObjectId, Tracked>(),
    /** Largest bounding radius of any tracked object: how far an object's centre can sit from the edge of a query. */
    maxReach: 0,
    scratchBusy: false,
    /** Tracked ids ascending, for the deterministic `step` sweep. */
    order: [] as ObjectId[],
  };
  for (let i = 0; i < cols * rows; i++) st.cells.push([]);

  const clampCol = (x: number): number => {
    const c = Math.floor((x - lo.x) / cellSize);
    return c < 0 ? 0 : c >= cols ? cols - 1 : c;
  };
  const clampRow = (y: number): number => {
    const r = Math.floor((y - lo.y) / cellSize);
    return r < 0 ? 0 : r >= rows ? rows - 1 : r;
  };
  const cellOf = (obj: SimObject): number => clampRow(obj.pos.y) * cols + clampCol(obj.pos.x);
  const reachOf = (obj: SimObject): number => Math.max(boundingCircleRadius(obj.geometry), boundingSphereRadius(obj.geometry));

  function insert(obj: SimObject): void {
    if (st.tracked.has(obj.id)) {
      update(obj);
      return;
    }
    const cell = cellOf(obj);
    st.tracked.set(obj.id, { obj, cell, lastX: obj.pos.x, lastY: obj.pos.y, lastZ: obj.pos.z });
    insertSorted(st.cells[cell] as ObjectId[], obj.id);
    insertSorted(st.order, obj.id);
    const reach = reachOf(obj);
    if (reach > st.maxReach) st.maxReach = reach;
  }

  function remove(obj: SimObject): void {
    const t = st.tracked.get(obj.id);
    if (t === undefined) return;
    removeSorted(st.cells[t.cell] as ObjectId[], obj.id);
    removeSorted(st.order, obj.id);
    st.tracked.delete(obj.id);
  }

  function update(obj: SimObject): void {
    const t = st.tracked.get(obj.id);
    if (t === undefined) {
      insert(obj);
      return;
    }
    const cell = cellOf(obj);
    if (cell !== t.cell) {
      removeSorted(st.cells[t.cell] as ObjectId[], obj.id);
      insertSorted(st.cells[cell] as ObjectId[], obj.id);
      t.cell = cell;
    }
    const reach = reachOf(obj);
    if (reach > st.maxReach) st.maxReach = reach;
  }

  const hitObjs: SimObject[] = [];
  const hitDs: number[] = [];

  function inRange(pos: Vec3, radius: number, type: DistanceType, filter?: (o: SimObject) => boolean): SimObject[] {
    if (!(radius > 0)) return [];
    // Candidates: any object whose bucketed cell is within radius + its own reach + one cell of movement slack
    // (a mover may have crossed a cell boundary since the last `step`).
    const margin = radius + st.maxReach + cellSize;
    const c0 = clampCol(pos.x - margin);
    const c1 = clampCol(pos.x + margin);
    const r0 = clampRow(pos.y - margin);
    const r1 = clampRow(pos.y + margin);
    const maxSq = radius * radius;
    // Hits go into two scratch arrays (object, squared distance) and are put in (distance, id) order by insertion: queries return a handful of objects,
    // and no per-hit record, comparator closure or second array is made.
    const nested = st.scratchBusy; // a filter that queries again must not trample the outer query's hits
    const objs = nested ? [] : hitObjs;
    const ds = nested ? [] : hitDs;
    st.scratchBusy = true;
    let n = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        for (const id of st.cells[r * cols + c] as ObjectId[]) {
          const obj = (st.tracked.get(id) as Tracked).obj;
          const d = distanceSquared(pos, null, obj.pos, obj.geometry, type);
          if (!(d < maxSq)) continue;
          if (filter !== undefined && !filter(obj)) continue;
          let i = n++;
          while (i > 0 && (ds[i - 1] as number > d || ((ds[i - 1] as number) === d && (objs[i - 1] as SimObject).id > obj.id))) {
            objs[i] = objs[i - 1] as SimObject;
            ds[i] = ds[i - 1] as number;
            i--;
          }
          objs[i] = obj;
          ds[i] = d;
        }
      }
    }
    const out = new Array<SimObject>(n);
    for (let i = 0; i < n; i++) out[i] = objs[i] as SimObject;
    if (!nested) st.scratchBusy = false;
    return out;
  }

  return withState({
    insert,
    remove,
    update,
    step(collide?: CollideHook): void {
      const movers: Tracked[] = [];
      for (const id of st.order) {
        const t = st.tracked.get(id) as Tracked;
        const cell = cellOf(t.obj);
        if (cell !== t.cell) {
          removeSorted(st.cells[t.cell] as ObjectId[], id);
          insertSorted(st.cells[cell] as ObjectId[], id);
          t.cell = cell;
        }
        const p = t.obj.pos;
        if (p.x !== t.lastX || p.y !== t.lastY || p.z !== t.lastZ) {
          movers.push(t);
          t.lastX = p.x;
          t.lastY = p.y;
          t.lastZ = p.z;
        }
      }
      if (collide === undefined || movers.length === 0) return;
      // The collide pass (decision M5-D10, docs/components/collide.md): each mover against the 2D bounding circles it overlaps,
      // in ascending id, the mover's side first. A pair of movers is dispatched once, from the lower id.
      const moved = new Set<ObjectId>(movers.map((m) => m.obj.id));
      for (const m of movers) {
        const mover = m.obj;
        if (!collide.mover(mover)) continue;
        const radius = boundingCircleRadius(mover.geometry);
        if (!(radius > 0)) continue;
        // an object on a bridge deck and one on the ground under it do not touch (EA collides in 3-D; here the pathfinding layer stands for the height)
        const overlapping = inRange(mover.pos, radius, 'boundingCircle2d', (o) => o.id !== mover.id && o.pathLayer === mover.pathLayer).sort((a, b) => a.id - b.id);
        for (const other of overlapping) {
          if (moved.has(other.id) && other.id < mover.id) continue;
          if (!collide.mover(mover) || !collide.other(other)) continue; // a callback may have destroyed one of them
          collide.overlap(mover, other);
        }
      }
    },
    tracks: (obj) => st.tracked.has(obj.id) && (st.tracked.get(obj.id) as Tracked).obj === obj,
    inRange,
    closest(pos, radius, type, filter): SimObject | null {
      return inRange(pos, radius, type, filter)[0] ?? null;
    },
    distance(a: SimObject, b: SimObject, type: DistanceType): number {
      return distance(a.pos, a.geometry, b.pos, b.geometry, type);
    },
    visibleTo(_player: PlayerIndex, _obj: SimObject): boolean {
      return true;
    },
  }, st);
}
