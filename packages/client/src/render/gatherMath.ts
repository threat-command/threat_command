// The motion of a flying gatherer's cable, claw and slung bundle, and the layout of cargo crates, as pure functions (docs/components/supply-visuals.md). The sim sends, for a docker working a
// supply dock, the mode (`gather` / `deliver`) and how far through the current dock action interval it is (supply/gather.ts); these functions turn that into where every part is.
//
//   gather   (one box per interval, a warehouse):  line down -> claw closes on a crate -> line up with the crate -> the crate swings into the bundle; the box is gained at progress 1.
//   deliver  (the whole load, a supply center):    the bundle is lowered on the line -> set down and released -> the empty line climbs; the center takes the load at progress 1.
//
// Engine-generic: nothing here names a game, a unit or a model.
import type { GatherMode } from '@threat-command/sim';

export const GATHER_PHASES = { down: 0.35, grab: 0.45, up: 0.9 } as const;
export const DELIVER_PHASES = { lower: 0.45, release: 0.6, shrinkFrom: 0.85 } as const;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Smooth start and stop: 0 -> 0, 1 -> 1, flat at both ends. */
export const ease = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

export interface RigInput {
  mode: GatherMode | null;
  /** 0..1 through the dock action interval. */
  progress: number;
  /** Boxes the unit carries (what the bundle holds). */
  level: number;
  /** Line length that reaches the ground from the winch (hover height above the ground less the belly clearance). */
  reach: number;
}

export interface RigPose {
  /** Length of the claw's line below its winch; 0 = stowed against the belly. */
  clawLine: number;
  /** 0 closed .. 1 open. */
  clawOpen: number;
  /** A crate on the claw: none, held at the end of the line, or (stow) swinging from the belly into the bundle by `stow` 0..1. */
  crate: 'none' | 'held';
  stow: number;
  /** Extra length of the bundle's sling below its short stowed length; 0 in flight. */
  slingExtra: number;
  /** The bundle is set down on the ground (released) and no longer hangs from its sling. */
  bundleGrounded: boolean;
  /** The sling's hook is open (empty and let go). */
  hookOpen: boolean;
  /** 1 = the bundle at full size; falls to 0 as the center takes it. */
  bundleScale: number;
  /** Crates in the bundle. */
  bundleCount: number;
}

/** Where every part is for `i`. */
export function rigPose(i: RigInput): RigPose {
  const out: RigPose = { clawLine: 0, clawOpen: 0, crate: 'none', stow: 0, slingExtra: 0, bundleGrounded: false, hookOpen: false, bundleScale: 1, bundleCount: Math.max(0, Math.trunc(i.level)) };
  const p = clamp01(i.progress);
  if (i.mode === 'gather') {
    const { down, grab, up } = GATHER_PHASES;
    if (p < down) {
      out.clawLine = i.reach * ease(p / down);
      out.clawOpen = 1;
    } else if (p < grab) {
      out.clawLine = i.reach;
      out.clawOpen = 1 - (p - down) / (grab - down);
      out.crate = 'held';
    } else if (p < up) {
      out.clawLine = i.reach * (1 - ease((p - grab) / (up - grab)));
      out.crate = 'held';
    } else {
      out.crate = 'held';
      out.stow = (p - up) / (1 - up);
    }
  } else if (i.mode === 'deliver') {
    const { lower, release, shrinkFrom } = DELIVER_PHASES;
    if (p < lower) {
      out.slingExtra = i.reach * ease(p / lower);
    } else if (p < release) {
      out.slingExtra = i.reach;
      out.bundleGrounded = true;
      out.hookOpen = true;
    } else {
      out.slingExtra = i.reach * (1 - ease((p - release) / (1 - release)));
      out.bundleGrounded = true;
      out.hookOpen = true;
    }
    if (p > shrinkFrom) out.bundleScale = clamp01(1 - (p - shrinkFrom) / (1 - shrinkFrom));
  }
  return out;
}

/** One crate position, relative to the middle of the bundle's (or stack's) footprint at its base: x along the unit, y up, z across. */
export interface Slot { x: number; y: number; z: number }

/**
 * Where `count` crates of edge `size` sit: layers of 2 x 2 (bundle) from the bottom, filled in a fixed order, so crate `n` is always in the same place and a bigger load only adds.
 * Used for the net of crates under a flier and for the stack on a truck's bed alike.
 */
export function crateSlots(count: number, size: number): Slot[] {
  const out: Slot[] = [];
  const n = Math.max(0, Math.trunc(count));
  for (let k = 0; k < n; k++) {
    const layer = Math.floor(k / 4);
    const j = k % 4;
    out.push({ x: ((j & 1) - 0.5) * size * 1.05, y: layer * size * 1.02 + size / 2, z: ((j >> 1) - 0.5) * size * 1.05 });
  }
  return out;
}

/** Crates per layer of a slung bundle: a flat rack 4 along the unit by 2 across, so a full bundle of 8 hangs one crate deep and leaves the line room to lower it. */
export const BUNDLE_PER_LAYER = 8;

/** Where `count` crates of edge `size` sit in a slung bundle: layers of `BUNDLE_PER_LAYER` (4 x 2), filled in a fixed order from the bottom, so a bigger load only adds. */
export function bundleSlots(count: number, size: number): Slot[] {
  const out: Slot[] = [];
  const n = Math.max(0, Math.trunc(count));
  for (let k = 0; k < n; k++) {
    const layer = Math.floor(k / BUNDLE_PER_LAYER);
    const j = k % BUNDLE_PER_LAYER;
    out.push({ x: ((j % 4) - 1.5) * size * 1.05, y: layer * size * 1.02 + size / 2, z: (Math.floor(j / 4) - 0.5) * size * 1.05 });
  }
  return out;
}

/** The slots of a stock pile beside a supply source: layers of 3 x 2, filled from the bottom, so the top goes first as it is drained. */
export function pileSlots(count: number, size: number): Slot[] {
  const out: Slot[] = [];
  const n = Math.max(0, Math.trunc(count));
  for (let k = 0; k < n; k++) {
    const layer = Math.floor(k / 6);
    const j = k % 6;
    out.push({ x: ((j % 3) - 1) * size * 1.08, y: layer * size * 1.02 + size / 2, z: (Math.floor(j / 3) - 0.5) * size * 1.08 });
  }
  return out;
}

/**
 * Where the stock pile's base stands in the object's frame. With pile data (`unit-bindings.json` `pile`: a spot on the dock's deck, already in this frame) the pile is there; without, it
 * stands beside the art, just past its far +x edge on the ground (what every supply source did until the 2050 look pass, when solar.io reported "crates should be on the platform and not beside it").
 */
export function pileAnchor(bounds: { minY: number; maxX: number }, crate: number, onDeck: Slot | null): Slot {
  return onDeck ?? { x: bounds.maxX + crate * 2.2, y: bounds.minY, z: 0 };
}

/** The pile of a drained stock: how many of `slots` crates to show for `stock` of `start` boxes (always at least one while any is left, none when empty; as EA's `ceil(total * stock / max)`). */
export function pileCrates(stock: number, start: number, slots: number): number {
  if (stock <= 0 || start <= 0 || slots <= 0) return 0;
  return Math.min(slots, Math.max(1, Math.ceil((slots * Math.min(stock, start)) / start)));
}

/**
 * EA `W3DSupplyDraw::updateDrawModuleSupplyStatus`: of the `total` numbered sub-objects of a pile, those numbered above this count are hidden: `ceil(total * current / max)`, at most `total`.
 * (A pile with stock keeps at least one box even when the ratio rounds to nothing: `ceil` of a positive number is at least 1.)
 */
export function boxesToShow(total: number, current: number, max: number): number {
  if (total <= 0) return 0;
  if (max <= 0) return total;
  return Math.min(total, Math.max(0, Math.ceil((total * Math.max(0, current)) / max)));
}
