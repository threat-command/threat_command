// What a docker is doing at a supply dock, for the snapshot (docs/components/supply-visuals.md). The dock behaviour (ai/dock) runs a docker's work as a series of timed
// actions: a warehouse hands over one box per action, a supply center takes the whole load in one. The client draws the winch, claw and slung bundle of a flying gatherer
// over exactly those intervals, so the behaviour records the interval it is in here and the snapshot encoder turns "where in the interval are we" into one byte. Nothing in
// this file is simulation state: the interval is derived from the behaviour's own hashed fields (the tick the action started and the tick it is due).

import type { SimObject } from '../contracts';
import { objectExt, setObjectExt } from '../core/objects';

/** `gather`: a box is hoisted from the warehouse at the end of the interval. `deliver`: the bundle is lowered and released, and the center takes it at the end of the interval. */
export type GatherMode = 'gather' | 'deliver';

interface Cycle { mode: GatherMode; start: number; end: number }

/** On the object (`SimObject.ext`, save/load stage 2), so a load keeps the interval the client draws. */
const CYCLE = 'supply.gatherCycle';

/** Progress in the byte is quantised to this many steps (6 bits; the mode takes the two above). */
export const GATHER_STEPS = 63;
const MODE_CODE: Record<GatherMode, number> = { gather: 1, deliver: 2 };

/** The docker begins (or ends, with null) an action interval from tick `start` to tick `end`. */
export function setGatherCycle(obj: SimObject, cycle: { mode: GatherMode; start: number; end: number } | null): void {
  setObjectExt(obj, CYCLE, cycle === null ? undefined : { mode: cycle.mode, start: cycle.start, end: cycle.end });
}

/** Packs the docker's interval at `tick`: mode in bits 6-7 (0 none, 1 gather, 2 deliver), progress through the interval 0..63 in bits 0-5. 0 for an object not working a dock. */
export function gatherByte(obj: SimObject, tick: number): number {
  const c = objectExt<Cycle>(obj, CYCLE);
  if (c === undefined) return 0;
  const span = Math.max(1, c.end - c.start);
  const p = Math.max(0, Math.min(1, (tick - c.start) / span));
  return (MODE_CODE[c.mode] << 6) | Math.round(p * GATHER_STEPS);
}

/** The inverse of `gatherByte`: the mode (null for none) and the progress 0..1. */
export function unpackGather(b: number): { mode: GatherMode | null; progress: number } {
  const code = (b >> 6) & 3;
  return { mode: code === 1 ? 'gather' : code === 2 ? 'deliver' : null, progress: (b & 63) / GATHER_STEPS };
}

/**
 * The count the snapshot sends for an object: the boxes a truck or Chinook carries, or the boxes left in a warehouse; 0 for everything else (EA
 * `Drawable::updateDrawableSupplyStatus` is called with the same two numbers, SupplyTruckAIUpdate.cpp:149, SupplyWarehouseDockUpdate.cpp).
 */
export function supplyCount(obj: SimObject): number {
  const t = obj.slots.supplyTruck;
  if (t !== undefined) return t.boxes();
  return obj.slots.dock?.boxesStored?.() ?? 0;
}

/** The count at which that object's picture is full: a carrier's capacity, a warehouse's starting stock; 0 for everything else. */
export function supplyCapacity(obj: SimObject): number {
  const t = obj.slots.supplyTruck;
  if (t !== undefined) return t.maxBoxes();
  return obj.slots.dock?.startingBoxes?.() ?? 0;
}
