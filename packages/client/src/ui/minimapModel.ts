// The minimap's model (Milestone 6 plan 7.4 item 3): which marks it draws, where, the camera's footprint on it, clicks mapped back to the world, and the
// "under attack" pings. Pure: the DOM canvas (`apps/game/src/ui/minimap.ts`) only paints what this returns. The marks follow the shroud: an object the viewer
// cannot see is not drawn even if the caller hands it over (the worker already leaves it out of the snapshot; this is the second lock).
import type { ShroudGrid } from '@threat-command/sim';

export type MarkRelation = 'own' | 'ally' | 'enemy' | 'neutral';

/** The part of a snapshot object the minimap needs. */
export interface MinimapPose {
  id: number;
  owner: number;
  x: number;
  y: number;
  /** Footprint class: structures are drawn larger. */
  structure: boolean;
  /** A last-seen picture of a structure in the fog. */
  ghost: boolean;
  contained: boolean;
  dead: boolean;
  /** Shells and missiles are not marks. */
  projectile: boolean;
  /** 2050 open map: under an enemy base shield (the snapshot's `sight` 2). */
  obscured?: boolean;
}

export interface MinimapMark {
  id: number;
  owner: number;
  /** World position. */
  x: number;
  y: number;
  relation: MarkRelation;
  structure: boolean;
  ghost: boolean;
  /** 2050 open map: a dot under an enemy base shield, one size for every kind of object, in its owner's colour (docs/plans/base-shield.md). */
  obscured?: boolean;
}

export interface WorldExtent { width: number; height: number }

const CLEAR = 0;
const FOGGED = 1;
const SHROUDED = 2;

/** The shroud byte under a world point; clear when there is no grid (an omniscient viewer). */
export function shroudAt(grid: ShroudGrid | null, x: number, y: number): number {
  if (grid === null) return CLEAR;
  const cx = Math.floor(x / grid.cellSize);
  const cy = Math.floor(y / grid.cellSize);
  if (cx < 0 || cy < 0 || cx >= grid.cellsX || cy >= grid.cellsY) return SHROUDED;
  return grid.cells[cy * grid.cellsX + cx] ?? SHROUDED;
}

/**
 * The marks to draw for `viewer`. Own and allied objects always show. Any other object shows only on ground the viewer can see; a ghost shows on fogged ground
 * (that is where it is a ghost); shrouded ground shows nothing. On an open map (`open`) every object sent shows, an obscured one as a plain dot. Dead objects, passengers and projectiles are never marks. Ascending id.
 */
export function minimapMarks(
  poses: readonly MinimapPose[], viewer: number, relationOf: (a: number, b: number) => 'allies' | 'enemies' | 'neutral', shroud: ShroudGrid | null, open = false,
): MinimapMark[] {
  const out: MinimapMark[] = [];
  for (const p of poses) {
    if (p.dead || p.contained || p.projectile) continue;
    const rel = p.owner === viewer ? 'own' : p.owner === 0 ? 'neutral' : relationOf(viewer, p.owner) === 'allies' ? 'ally' : relationOf(viewer, p.owner) === 'enemies' ? 'enemy' : 'neutral';
    // 2050 open map: the sim sends only what the viewer sees and the obscured shapes under enemy shields, and an obscured cell reads `fogged`, so the shroud is no filter here.
    // An obscured object is a plain dot: the same size for a structure as for a unit.
    if (open && p.obscured === true && rel !== 'own' && rel !== 'ally') {
      out.push({ id: p.id, owner: p.owner, x: p.x, y: p.y, relation: rel, structure: false, ghost: false, obscured: true });
      continue;
    }
    if (rel !== 'own' && rel !== 'ally' && !open) {
      const s = shroudAt(shroud, p.x, p.y);
      if (s === SHROUDED) continue;
      if (s === FOGGED && !p.ghost) continue;
    }
    out.push({ id: p.id, owner: p.owner, x: p.x, y: p.y, relation: rel, structure: p.structure, ghost: p.ghost });
  }
  return out.sort((a, b) => a.id - b.id);
}

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** World (x, y) to minimap pixels for a square-fit layout: the whole extent fits the box, centred, north up. */
export function layoutOf(world: WorldExtent, box: { w: number; h: number }): { scale: number; ox: number; oy: number; w: number; h: number } {
  const scale = Math.min(box.w / Math.max(1, world.width), box.h / Math.max(1, world.height));
  const w = world.width * scale;
  const h = world.height * scale;
  return { scale, ox: (box.w - w) / 2, oy: (box.h - h) / 2, w, h };
}

export function worldToMini(layout: ReturnType<typeof layoutOf>, x: number, y: number): { x: number; y: number } {
  return { x: layout.ox + x * layout.scale, y: layout.oy + layout.h - y * layout.scale };
}

/** A click on the minimap as a world point, clamped to the map; null outside the drawn map. */
export function miniToWorld(layout: ReturnType<typeof layoutOf>, world: WorldExtent, px: number, py: number): { x: number; y: number } | null {
  if (px < layout.ox || py < layout.oy || px > layout.ox + layout.w || py > layout.oy + layout.h) return null;
  return {
    x: Math.max(0, Math.min(world.width, (px - layout.ox) / layout.scale)),
    y: Math.max(0, Math.min(world.height, (layout.oy + layout.h - py) / layout.scale)),
  };
}

/** The camera's ground footprint (up to four world points, in order) as minimap pixels, clipped to nothing: the canvas clips. */
export function cameraOutline(layout: ReturnType<typeof layoutOf>, corners: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  return corners.map((c) => worldToMini(layout, c.x, c.y));
}

// ── pings ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** `kind: 'mark'`: a point the mission marks for the person (`missionPing`), drawn apart from the red "under attack" pulse and kept longer. */
export interface Ping { x: number; y: number; tick: number; kind?: 'mark' }

/** Ticks a ping stays on the minimap (3 s) and the least gap between two pings near each other (2 s) [the original's throttle is unverified]. */
export const PING_LIFE_TICKS = 90;
export const PING_GAP_TICKS = 60;
export const PING_NEAR = 250;
/** Ticks a mission's mark stays on the minimap (12 s): long enough to look down, find it and send someone. */
export const MARK_LIFE_TICKS = 360;

const lifeOf = (p: Ping): number => (p.kind === 'mark' ? MARK_LIFE_TICKS : PING_LIFE_TICKS);

/**
 * "Unit under attack" pings (EA's radar event): a `damaged` event on an object the viewer owns. A new ping is skipped when a live one is within `PING_NEAR` and
 * fresher than the gap, so a long fight makes a steady pulse, not a smear (a mission's mark never holds one back). Pure: returns the live list.
 */
export function addPing(pings: readonly Ping[], x: number, y: number, tick: number): Ping[] {
  const live = livePings(pings, tick);
  if (live.some((p) => p.kind === undefined && tick - p.tick < PING_GAP_TICKS && (p.x - x) ** 2 + (p.y - y) ** 2 < PING_NEAR * PING_NEAR)) return live;
  return [...live, { x, y, tick }];
}

/** A mission's mark (`missionPing`): never throttled, and it lives `MARK_LIFE_TICKS`. Pure: returns the live list. */
export function addMark(pings: readonly Ping[], x: number, y: number, tick: number): Ping[] {
  return [...livePings(pings, tick), { x, y, tick, kind: 'mark' }];
}

export function livePings(pings: readonly Ping[], tick: number): Ping[] {
  return pings.filter((p) => tick - p.tick < lifeOf(p));
}
