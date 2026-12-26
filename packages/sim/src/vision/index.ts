// Vision (shroud and fog of war), Milestone 6 plan 3.5, 6.3 and 7.4. Spec: docs/components/vision.md and shroud.md.
// A port of EA's partition shroud (`PartitionManager.cpp:1272-1392, 3969-4070`, `Object.cpp:4933-5060`):
//   - the map is cut into partition cells (`PartitionCellSize`, stock 40); per player and cell a looker count and an "explored" bit.
//     A cell with lookers is clear, an explored cell nobody looks at is fogged, a cell never looked at is shrouded;
//   - an object looks with its `ShroudClearingRange` (the bounding circle while it is under construction) for its owner and allies,
//     and with `ShroudRevealToAllRange` for everyone else unless it is stealthed and undetected. A look is a `DiscreteCircle` of
//     `max(1, ceil(range / cell size))` cells around the object's cell, redone whenever the object's cell, owner, allies or status change;
//   - undoing a look is queued and runs `UnlookPersistDuration` ticks later (stock 5000 ms = 150), so ground a unit has left stays clear;
//   - objects in a container do not look; dead (dying or destroyed) objects do not look.
// An object is visible to a player when any cell of its footprint is clear. A structure the player has seen and can no longer see is
// `fogged`: the player keeps a ghost of it (its template, pose, health and construction when it went out of sight), which stays until
// a cell of its footprint is clear again, even if the structure was destroyed meanwhile. Mobile objects are simply `hidden` in the fog.
// Deviations: the cells an object touches are its geometry's footprint (EA uses the same idea through its coverage list), and there are
// no shroud generators, so a cell never returns to "shrouded". Ghost tables are presentation and are not hashed (plan 9); the looker
// counts, explored bits, pending unlooks and each object's current look are.

import type {
  BaseShieldView, CellShroud, DomeView, GhostObject, HashWriter, ObjectId, ObjectSight, PlayerIndex, ShroudGrid, SimObject, Vec3, VisionService, World,
} from '../contracts';
import { SHROUD_CLEAR, SHROUD_FOGGED, SHROUD_SHROUDED } from '../contracts';
import { hasBit, hasStatus } from '../core/status';
import { statusBit } from '@threat-command/packs/sim';
import { cos as dcos, sin as dsin } from '../math/dmath';
import { boundingCircleRadius } from '../spatial/geometry';
import { forEachRow } from './circle';
import { baseShieldOf, shieldBreakerOf } from './baseShield';
import { domeViewOf } from '../combat/dome';
import { strikeCirclesOf } from './strikeSight';
import type { StrikeCircle } from './strikeSight';
import { shroudRangeOf, spiedMaskOf } from './lookRange';
import { deathBlastOf } from '../fire/deathWeapon';
import { inFlightForPower } from '../power/creator';
import { neutronDeathOf, neutronMissileOf, particleUplinkOf } from '../superweapon';
import { persistConstant, withState } from '../persist/registry';
import { entryStands, visionHooksOf } from './hook2050';
import type { HookEntry } from './hook2050';

// Hot path (`wantedLooks`, per object per vision update): resolve the status bits once instead of a name lookup per call (hash-exact).
const DESTROYED = statusBit('destroyed');
const DYING = statusBit('dying');
const UNDER_CONSTRUCTION = statusBit('underConstruction');
const BLINDED = statusBit('blinded');

/** What the service reads of the world (the stub and tests build it from less than a whole `World`). */
export type VisionWorld = Pick<World, 'map' | 'gameData'> & Partial<Pick<World, 'players' | 'tick' | 'objects' | 'objectsWith' | 'relationship' | 'get'>>;

/**
 * The component types whose objects `computeShields` looks at: an object carrying none of them answers none of its four questions. `upgrade.baseShield` (`baseShieldOf`), `shieldBreaker` (`shieldBreakerOf`),
 * `strikeSight` and `bore` (the two components with a `strikeSight()` method, which is what `strikeCirclesOf` asks for), and what `superweaponSight` asks of: `particleUplinkCannon` (`particleUplinkOf`),
 * `neutronMissile` (`neutronMissileOf`; `neutronDeathOf` is read only once the missile has an aim), `death.powerCompletion` (`inFlightForPower`; `deathBlastOf` is read only after it). A new component with a
 * `strikeSight()` method must be added here (tests/vision/shieldCandidates.test.ts fails until it is).
 */
export const SHIELD_SCAN_TYPES: readonly string[] = ['upgrade.baseShield', 'shieldBreaker', 'particleUplinkCannon', 'neutronMissile', 'death.powerCompletion', 'strikeSight', 'bore'];

/** The objects `computeShields` can learn something from, ascending id with none twice: those carrying one of `SHIELD_SCAN_TYPES` (the world keeps a list per component type), or every object when the world has no lists. */
export function shieldCandidates(world: Pick<VisionWorld, 'objects' | 'objectsWith'>): readonly SimObject[] {
  if (world.objectsWith === undefined) return world.objects?.() ?? [];
  const lists: Array<readonly SimObject[]> = [];
  for (const t of SHIELD_SCAN_TYPES) {
    const l = world.objectsWith(t);
    if (l.length > 0) lists.push(l);
  }
  if (lists.length === 0) return [];
  if (lists.length === 1) return lists[0] as readonly SimObject[];
  const all = lists.flat().sort((a, b) => a.id - b.id);
  return all.filter((o, i) => i === 0 || o !== all[i - 1]);
}

/** Partition cells covering the playable extent: ceil(extent / cell size) in each axis. */
export function visionCells(world: Pick<World, 'map' | 'gameData'>): { cellsX: number; cellsY: number; cellSize: number } {
  const cellSize = world.gameData.partitionCellSize;
  const { lo, hi } = world.map.extent;
  return { cellsX: Math.max(1, Math.ceil((hi.x - lo.x) / cellSize)), cellsY: Math.max(1, Math.ceil((hi.y - lo.y) / cellSize)), cellSize };
}

/** A circle of looks: centre cell, radius in cells (0 = none) and the players it counts for (bit n = player n). */
interface Look { cx: number; cy: number; r: number; mask: number }

interface LookRec { main: Look; all: Look; stamp: number }

interface PendingUnlook { due: number; look: Look }

/** A strike with a declared sight (`strikeSight`, `bore`): its owner and last circles, and the tick its hole closes once it is over (-1 while it strikes). */
interface StrikeRec { owner: PlayerIndex; circles: readonly StrikeCircle[]; until: number }

type ShieldView = BaseShieldView;

/** A structure's relation to one viewer: 1 = visible at the last step, 2 = out of sight with a ghost. */
interface Track { state: 1 | 2; stamp: number; ghost: GhostRec | null }

interface GhostRec extends GhostObject { cells: number[] }

/** Shared by every record with nothing to look at (a registered constant, so a load gives the records the same object: save/load stage 2). */
const NO_LOOK: Look = persistConstant('vision.noLook', { cx: 0, cy: 0, r: 0, mask: 0 });
const sameLook = (a: Look, b: Look): boolean => a.r === b.r && a.mask === b.mask && (a.r === 0 || (a.cx === b.cx && a.cy === b.cy));

export function createVisionService(world: VisionWorld): VisionService {
  const { cellsX, cellsY, cellSize } = visionCells(world);
  const cellCount = cellsX * cellsY;
  const lo = world.map.extent.lo;
  const playerCount = world.players?.length ?? 1;
  const persist = world.gameData.vision.unlookPersistTicks;

  const st = {
    lookers: [] as Uint16Array[],
    explored: [] as Uint8Array[],
    permanent: Array.from({ length: playerCount }, () => false) as boolean[],
    looks: new Map<ObjectId, LookRec>(),
    queue: [] as PendingUnlook[],
    queueHead: 0,
    /** Open map: per viewer, the number of enemy shields that cover each cell and are not broken for it (recomputed at each step; empty arrays on a shroud map). */
    shield: [] as Uint16Array[],
    /** Open map: the shields standing at the last step, in ascending object id (not hashed: derived from the objects, rebuilt at each step). */
    shieldList: [] as ShieldView[],
    allyMasks: new Int32Array(playerCount),
    enemyMasks: new Int32Array(playerCount),
    maskTick: -1,
  };
  for (let p = 0; p < playerCount; p++) {
    st.lookers.push(new Uint16Array(cellCount));
    st.explored.push(new Uint8Array(cellCount));
  }
  const tracks: Map<ObjectId, Track>[] = Array.from({ length: playerCount }, () => new Map());

  // ── the open map (docs/plans/base-shield.md) ────────────────────────────────────────────────────────────────────────
  // `mode` "open": every player has the whole map explored, nothing is fogged or shrouded and no ghosts are kept; only ground inside an enemy base shield is hidden (obscured), and a viewer's own looks,
  // drawn at `holeScale` times their range, open holes in it. Absent or "shroud": the fog of war, exactly as before.
  const open = world.gameData.vision.mode === 'open';
  const holeScale = open ? (world.gameData.vision.holeScale ?? 1) : 1;
  if (open) for (let p = 0; p < playerCount; p++) st.shield.push(new Uint16Array(cellCount));
  // A strike that declares its sight (2050: `strikeSight`, `bore`) opens its hole at `strikeHoleScale` times its radius (absent: `holeScale`) and keeps it for `persist` ticks after it is over. Saved as its own record
  // and only on an open map, so no other world carries it.
  const strikeHoleScale = open ? (world.gameData.vision.strikeHoleScale ?? holeScale) : 1;
  const glow = { strikes: new Map<ObjectId, StrikeRec>() };


  // ── the 2050 hook (FI-7 V, docs/components/vision-hook.md) ──────────────────────────────────────────────────────────────
  // Objects with a `visionHook` component register in `hooks`. With none, `blindFactor` and `bandCover` stay null and nothing below changes what the service does. Both are derived from the registered
  // objects (rebuilt when a registration changes and at each step while any stands), so they are neither saved nor hashed.
  const hooks = visionHooksOf(world); // persist: derived - the registry of the world (hook2050.ts), rebuilt on load
  /** The sight factor of an object with the `blinded` status (the smallest of the standing Blind helpers'), or null when no Blind helper stands. */
  let blindFactor: number | null = null; // persist: derived - read from the registered objects each step
  /** Per cell, non-zero inside a no-clear band (a standing Smoke Line segment's circle touches it), or null when no band stands. */
  let bandCover: Uint8Array | null = null; // persist: derived - read from the registered objects each step

  function refreshHooks(): void {
    hooks.dirty = false;
    blindFactor = null;
    let bands: HookEntry[] | null = null;
    for (const e of [...hooks.entries.values()].sort((a, b) => a.obj.id - b.obj.id)) {
      if (!entryStands(e)) continue;
      if (e.blind !== null) blindFactor = blindFactor === null ? e.blind : Math.min(blindFactor, e.blind);
      if (e.band !== null) (bands ??= []).push(e);
    }
    if (bands === null) { bandCover = null; return; }
    if (bandCover === null) bandCover = new Uint8Array(cellCount);
    else bandCover.fill(0);
    for (const e of bands) {
      const r = e.band as number;
      const px = e.obj.pos.x;
      const py = e.obj.pos.y;
      const x0 = Math.max(0, Math.floor((px - r - lo.x) / cellSize));
      const x1 = Math.min(cellsX - 1, Math.floor((px + r - lo.x) / cellSize));
      const y0 = Math.max(0, Math.floor((py - r - lo.y) / cellSize));
      const y1 = Math.min(cellsY - 1, Math.floor((py + r - lo.y) / cellSize));
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const left = lo.x + cx * cellSize;
          const bottom = lo.y + cy * cellSize;
          const dx = Math.max(left, Math.min(px, left + cellSize)) - px;
          const dy = Math.max(bottom, Math.min(py, bottom + cellSize)) - py;
          if (dx * dx + dy * dy <= r * r) bandCover[cy * cellsX + cx] = 1;
        }
      }
    }
  }

  const relationship = (a: PlayerIndex, b: PlayerIndex): string => (a === b ? 'allies' : (world.relationship?.(a, b) ?? 'neutral'));
  const allMask = playerCount > 1 ? ((1 << playerCount) - 1) & ~1 : 0;

  function masksFor(owner: PlayerIndex): void {
    const tick = world.tick ?? 0;
    if (st.maskTick !== tick) {
      st.allyMasks.fill(-1);
      st.enemyMasks.fill(-1);
      st.maskTick = tick;
    }
    if (st.allyMasks[owner] !== -1) return;
    let ally = 0;
    let enemy = 0;
    if (owner !== 0) {
      for (let p = 1; p < playerCount; p++) {
        if (p === owner || relationship(owner, p) === 'allies') ally |= 1 << p;
        else enemy |= 1 << p;
      }
    }
    st.allyMasks[owner] = ally;
    st.enemyMasks[owner] = enemy;
  }

  // ── cells and looks ─────────────────────────────────────────────────────────────────────────────────────────────────

  const cellX = (x: number): number => Math.floor((x - lo.x) / cellSize);
  const cellY = (y: number): number => Math.floor((y - lo.y) / cellSize);

  function draw(look: Look, delta: 1 | -1): void {
    if (look.r === 0 || look.mask === 0) return;
    for (let p = 1; p < playerCount; p++) {
      if ((look.mask & (1 << p)) === 0) continue;
      const lk = st.lookers[p] as Uint16Array;
      const ex = st.explored[p] as Uint8Array;
      forEachRow(look.cx, look.cy, look.r, (y, x0, x1) => {
        if (y < 0 || y >= cellsY || x0 >= cellsX || x1 < 0) return;
        const from = Math.max(0, x0);
        const to = Math.min(cellsX - 1, x1);
        const row = y * cellsX;
        if (delta === 1) {
          for (let x = from; x <= to; x++) {
            lk[row + x] = (lk[row + x] as number) + 1;
            ex[row + x] = 1;
          }
        } else {
          for (let x = from; x <= to; x++) if ((lk[row + x] as number) > 0) lk[row + x] = (lk[row + x] as number) - 1;
        }
      });
    }
  }

  const queueUnlook = (look: Look, tick: number): void => {
    if (look.r > 0 && look.mask !== 0) st.queue.push({ due: tick + persist, look });
  };

  /** The look an object wants now: its own (owner and allies) and its reveal-to-all one. */
  function wantedLooks(o: SimObject): { main: Look; all: Look } {
    if (hasBit(o.status, DESTROYED) || hasBit(o.status, DYING)) return { main: NO_LOOK, all: NO_LOOK };
    // EA `Object::look` (Object.cpp:4954): a unit inside a container that is not garrisonable does not look (a tunnel, a transport); one inside a garrison looks out from where it stands
    if (o.containedBy !== null && world.get?.(o.containedBy)?.slots.garrison === undefined) return { main: NO_LOOK, all: NO_LOOK };
    const t = o.template;
    const underConstruction = hasBit(o.status, UNDER_CONSTRUCTION);
    masksFor(o.owner);
    const cx = cellX(o.pos.x);
    const cy = cellY(o.pos.y);
    let main = NO_LOOK;
    let range = underConstruction ? boundingCircleRadius(o.geometry) : shroudRangeOf(o);
    const assist = world.players?.[o.owner]?.assist ?? null; // `PlayerSetup.assist.sight`: untouched (no float operation) without an assist or at a factor of 1
    // an open game keeps the plain hole: the assist's sight is for the fog of war, and on top of holeScale it drew 5 times sight holes that reached across the map into enemy shields
    if (assist !== null && assist.sight !== 1 && !underConstruction && !open) range *= assist.sight;
    if (blindFactor !== null && !underConstruction && hasBit(o.status, BLINDED)) range *= blindFactor; // FI-7 V: a Blind power cuts the sight of what it reaches
    if (holeScale !== 1) range *= holeScale;
    if (range > 0) {
      // `m_visionSpiedMask`: players that look through this object's eyes (the CIA Intelligence power) join its allies
      const mask = t.kinds.includes('revealToAll') ? allMask : ((st.allyMasks[o.owner] as number) | spiedMaskOf(o));
      if (mask !== 0) main = { cx, cy, r: Math.max(1, Math.ceil(range / cellSize)), mask };
    }
    let all = NO_LOOK;
    const reveal = t.revealToAllRange ?? 0;
    if (reveal > 0 && !underConstruction && !isStealthed(o)) {
      const mask = st.enemyMasks[o.owner] as number;
      if (mask !== 0) all = { cx, cy, r: Math.max(1, Math.ceil(reveal / cellSize)), mask };
    }
    return { main, all };
  }

  function updateLooks(tick: number): void {
    const objects = world.objects?.() ?? [];
    for (const o of objects) {
      const want = wantedLooks(o);
      const rec = st.looks.get(o.id);
      if (rec === undefined) {
        if (want.main.r === 0 && want.all.r === 0) continue;
        draw(want.main, 1);
        draw(want.all, 1);
        st.looks.set(o.id, { main: want.main, all: want.all, stamp: tick });
        continue;
      }
      rec.stamp = tick;
      if (sameLook(rec.main, want.main) && sameLook(rec.all, want.all)) continue;
      queueUnlook(rec.main, tick);
      queueUnlook(rec.all, tick);
      draw(want.main, 1);
      draw(want.all, 1);
      rec.main = want.main;
      rec.all = want.all;
      if (want.main.r === 0 && want.all.r === 0) st.looks.delete(o.id);
    }
    // objects that left the world since the last step stop looking (their ground stays clear for the persistence time)
    for (const [id, rec] of st.looks) {
      if (rec.stamp === tick) continue;
      queueUnlook(rec.main, tick);
      queueUnlook(rec.all, tick);
      st.looks.delete(id);
    }
  }

  function processQueue(tick: number): void {
    while (st.queueHead < st.queue.length && (st.queue[st.queueHead] as PendingUnlook).due < tick) {
      draw((st.queue[st.queueHead] as PendingUnlook).look, -1);
      st.queueHead++;
    }
    if (st.queueHead > 256 && st.queueHead * 2 > st.queue.length) {
      st.queue = st.queue.slice(st.queueHead);
      st.queueHead = 0;
    }
  }

  // ── footprints and sight ────────────────────────────────────────────────────────────────────────────────────────────

  /** Calls `visit` with the index of every grid cell the object's footprint touches; stops early when `visit` returns true. */
  function eachFootprintCell(o: SimObject, visit: (index: number) => boolean | void): boolean {
    const g = o.geometry;
    const br = boundingCircleRadius(g);
    const x0 = Math.max(0, cellX(o.pos.x - br));
    const x1 = Math.min(cellsX - 1, cellX(o.pos.x + br));
    const y0 = Math.max(0, cellY(o.pos.y - br));
    const y1 = Math.min(cellsY - 1, cellY(o.pos.y + br));
    const box = g.shape === 'box';
    const cos = dcos(o.yaw);
    const sin = dsin(o.yaw);
    const half = cellSize / 2;
    let touched = false;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const left = lo.x + cx * cellSize;
        const bottom = lo.y + cy * cellSize;
        let hit: boolean;
        if (box) {
          const dx = left + half - o.pos.x;
          const dy = bottom + half - o.pos.y;
          const lx = dx * cos + dy * sin;
          const ly = -dx * sin + dy * cos;
          hit = Math.abs(lx) < g.majorRadius + half * (Math.abs(cos) + Math.abs(sin)) && Math.abs(ly) < g.minorRadius + half * (Math.abs(sin) + Math.abs(cos));
        } else {
          const nx = Math.max(left, Math.min(o.pos.x, left + cellSize));
          const ny = Math.max(bottom, Math.min(o.pos.y, bottom + cellSize));
          const ddx = nx - o.pos.x;
          const ddy = ny - o.pos.y;
          hit = ddx * ddx + ddy * ddy < g.majorRadius * g.majorRadius || (g.majorRadius === 0 && ddx === 0 && ddy === 0);
        }
        if (!hit) continue;
        touched = true;
        if (visit(cy * cellsX + cx) === true) return true;
      }
    }
    if (!touched) {
      const cx = cellX(o.pos.x);
      const cy = cellY(o.pos.y);
      if (cx >= 0 && cx < cellsX && cy >= 0 && cy < cellsY) return visit(cy * cellsX + cx) === true;
    }
    return false;
  }

  const isClear = (p: PlayerIndex, i: number): boolean => {
    if (st.permanent[p] === true) return true;
    if (hooks.dirty) refreshHooks();
    if (bandCover !== null && bandCover[i] !== 0) return false; // FI-7 V: no player's lookers clear a cell inside a Smoke Line band
    return ((st.lookers[p] as Uint16Array)[i] as number) > 0 || (open && ((st.shield[p] as Uint16Array)[i] as number) === 0);
  };
  const isExplored = (p: PlayerIndex, i: number): boolean => open || st.permanent[p] === true || ((st.explored[p] as Uint8Array)[i] as number) !== 0;

  /** 0 = a footprint cell is clear, 1 = none clear but one explored (fogged), 2 = every cell shrouded (or the object is off the map). */
  function footprintStatus(p: PlayerIndex, o: SimObject): 0 | 1 | 2 {
    let status: 0 | 1 | 2 = 2;
    eachFootprintCell(o, (i) => {
      if (isClear(p, i)) { status = 0; return true; }
      if (isExplored(p, i)) status = 1;
      return false;
    });
    return status;
  }

  function isStealthed(o: SimObject): boolean {
    return hasStatus(o.status, 'stealthed') && !hasStatus(o.status, 'detected') && !hasStatus(o.status, 'disguised');
  }

  /** Structures and supply sources keep ghosts (EA draws any fogged immobile object). */
  const hasGhost = (o: SimObject): boolean => o.template.kinds.includes('structure') || o.template.kinds.includes('supplySource');

  const isFriend = (p: PlayerIndex, o: SimObject): boolean => p === 0 || p >= playerCount || o.owner === p || relationship(p, o.owner) === 'allies';

  function sightOf(p: PlayerIndex, o: SimObject): ObjectSight {
    if (isFriend(p, o)) return 'visible';
    if (o.containedBy !== null) {
      const carrier = world.get?.(o.containedBy);
      return carrier !== undefined && sightOf(p, carrier) === 'visible' ? 'visible' : 'hidden';
    }
    if (isStealthed(o)) return 'hidden';
    const status = footprintStatus(p, o);
    if (status === 0) return 'visible';
    if (open) return status === 1 ? 'obscured' : 'visible'; // no ghosts on an open map; an object off the grid is nobody's secret
    if (status === 1 && hasGhost(o) && tracks[p]?.get(o.id)?.state === 2) return 'fogged';
    return 'hidden';
  }

  // ── ghosts ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  function footprintList(o: SimObject): number[] {
    const cells: number[] = [];
    eachFootprintCell(o, (i) => void cells.push(i));
    return cells;
  }

  const statusOfCells = (p: PlayerIndex, cells: readonly number[]): 0 | 1 | 2 => {
    let status: 0 | 1 | 2 = 2;
    for (const i of cells) {
      if (isClear(p, i)) return 0;
      if (isExplored(p, i)) status = 1;
    }
    return status;
  };

  function snapshotOf(o: SimObject, cells: number[]): GhostRec {
    const body = o.slots.body;
    const health = body === undefined || !(body.maxHealth > 0) ? 1 : body.health / body.maxHealth;
    const pos: Vec3 = { x: o.pos.x, y: o.pos.y, z: o.pos.z };
    return { id: o.id, template: o.template, owner: o.owner, pos, yaw: o.yaw, health: Math.max(0.05, health), construction: o.constructionPercent, cells };
  }

  function updateGhosts(tick: number): void {
    if (open) return; // an open map keeps no ghosts
    for (const o of world.objects?.() ?? []) {
      if (!hasGhost(o) || hasStatus(o.status, 'destroyed')) continue;
      let cells: number[] | null = null;
      for (let p = 1; p < playerCount; p++) {
        if (isFriend(p, o)) continue;
        const map = tracks[p] as Map<ObjectId, Track>;
        cells ??= footprintList(o);
        const status = statusOfCells(p, cells);
        const tr = map.get(o.id);
        if (status === 0) {
          if (tr === undefined) map.set(o.id, { state: 1, stamp: tick, ghost: null });
          else { tr.state = 1; tr.stamp = tick; tr.ghost = null; }
        } else if (status === 1) {
          if (tr === undefined) continue; // never seen
          tr.stamp = tick;
          if (tr.state === 1) { tr.state = 2; tr.ghost = snapshotOf(o, cells); }
        } else if (tr !== undefined) {
          map.delete(o.id); // shrouded again: the memory is gone
        }
      }
    }
    // structures that are gone (or destroyed this tick): a ghost stays until its ground is seen again
    for (let p = 1; p < playerCount; p++) {
      const map = tracks[p] as Map<ObjectId, Track>;
      for (const [id, tr] of map) {
        if (tr.stamp === tick) continue;
        if (tr.state === 1 || tr.ghost === null) { map.delete(id); continue; }
        if (statusOfCells(p, tr.ghost.cells) !== 1) map.delete(id);
      }
    }
  }

  // ── base shields ────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Where an object that is a superweapon in use strikes, and how far its effect reaches: a Particle Uplink Cannon from the aim to the end of the beam, a Neutron Missile from its launch through its blasts, a power's falling missile (the Hailstorm's) over its blast; null for anything else. */
  function superweaponSight(o: SimObject): { x: number; y: number; r: number } | null {
    const beam = particleUplinkOf(o)?.sight();
    if (beam !== undefined && beam !== null) return beam;
    const aim = neutronMissileOf(o)?.aim();
    const reach = neutronDeathOf(o)?.reach() ?? 0;
    if (aim !== undefined && aim !== null && reach > 0) return { x: aim.x, y: aim.y, r: reach };
    // a power's falling missile (the Hailstorm's eight): the ground it is about to blast, from its release until it lands
    if (inFlightForPower(o)) {
      const blast = deathBlastOf(o)?.reach() ?? 0;
      if (blast > 0) return { x: o.pos.x, y: o.pos.y, r: blast };
    }
    return null;
  }

  /** Recomputes, for every viewer, how many enemy shields cover each cell and are not broken for that viewer (derived, so a load that restores it needs nothing else). */
  function computeShields(): void {
    for (let p = 1; p < playerCount; p++) (st.shield[p] as Uint16Array).fill(0);
    const shields: Array<{ id: ObjectId; owner: PlayerIndex; cx: number; cy: number; r: number; broken: number }> = [];
    const breakers: Array<{ owner: PlayerIndex; scope: 'area' | 'all'; cx: number; cy: number; r: number }> = [];
    const holes: Array<{ owner: PlayerIndex; cx: number; cy: number; r: number }> = [];
    const striking = new Set<ObjectId>();
    for (const o of shieldCandidates(world)) {
      if (o.owner === 0) continue;
      const strike = hasStatus(o.status, 'destroyed') ? null : superweaponSight(o);
      if (strike !== null) holes.push({ owner: o.owner, cx: cellX(strike.x), cy: cellY(strike.y), r: Math.max(1, Math.ceil((strike.r * holeScale) / cellSize)) });
      const declared = hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') ? null : strikeCirclesOf(o);
      if (declared !== null) { glow.strikes.set(o.id, { owner: o.owner, circles: declared, until: -1 }); striking.add(o.id); }
      const shield = baseShieldOf(o);
      if (shield !== undefined && shield.active()) {
        shields.push({ id: o.id, owner: o.owner, cx: cellX(o.pos.x), cy: cellY(o.pos.y), r: Math.max(1, Math.ceil(shield.cfg.radius / cellSize)), broken: 0 });
      }
      const breaker = shieldBreakerOf(o);
      if (breaker !== undefined && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'underConstruction') && o.containedBy === null) {
        breakers.push({ owner: o.owner, scope: breaker.cfg.scope, cx: cellX(o.pos.x), cy: cellY(o.pos.y), r: Math.max(1, Math.ceil(shieldRangeOfBreaker(o) / cellSize)) });
      }
    }
    for (const sh of shields) {
      for (let p = 1; p < playerCount; p++) {
        if (p === sh.owner || relationship(sh.owner, p) !== 'enemies') continue;
        // a breaker of the viewer's own or of one of its allies clears this shield for the viewer: `all`, or `area` when the two circles overlap (integer cell distance)
        let broken = false;
        for (const b of breakers) {
          if (b.owner !== p && relationship(p, b.owner) !== 'allies') continue;
          if (b.scope === 'all') { broken = true; break; }
          const dx = b.cx - sh.cx;
          const dy = b.cy - sh.cy;
          const reach = b.r + sh.r;
          if (dx * dx + dy * dy <= reach * reach) { broken = true; break; }
        }
        if (broken) { sh.broken |= 1 << p; continue; }
        const grid = st.shield[p] as Uint16Array;
        forEachRow(sh.cx, sh.cy, sh.r, (y, x0, x1) => {
          if (y < 0 || y >= cellsY || x0 >= cellsX || x1 < 0) return;
          const row = y * cellsX;
          for (let x = Math.max(0, x0); x <= Math.min(cellsX - 1, x1); x++) grid[row + x] = (grid[row + x] as number) + 1;
        });
      }
    }
    // a declared strike is over when its object no longer strikes: its hole stays `persist` ticks more (the same as a unit's), then goes
    const now = world.tick ?? 0;
    for (const [id, rec] of glow.strikes) {
      if (!striking.has(id)) {
        if (rec.until < 0) rec.until = now + persist;
        if (now >= rec.until) { glow.strikes.delete(id); continue; }
      }
      for (const c of rec.circles) holes.push({ owner: rec.owner, cx: cellX(c.x), cy: cellY(c.y), r: Math.max(1, Math.ceil((c.r * strikeHoleScale) / cellSize)) });
    }
    // a superweapon in use opens a hole for its owner and allies where it strikes (docs/plans/base-shield.md "Superweapons"): the ground is clear for them, shield or not
    for (const h of holes) {
      for (let p = 1; p < playerCount; p++) {
        if (p !== h.owner && relationship(h.owner, p) !== 'allies') continue;
        const grid = st.shield[p] as Uint16Array;
        forEachRow(h.cx, h.cy, h.r, (y, x0, x1) => {
          if (y < 0 || y >= cellsY || x0 >= cellsX || x1 < 0) return;
          grid.fill(0, y * cellsX + Math.max(0, x0), y * cellsX + Math.min(cellsX - 1, x1) + 1);
        });
      }
    }
    st.shieldList = shields.map(({ id, owner, cx, cy, r, broken }) => ({ id, owner, cx, cy, r, broken }));
  }

  /** The circle a breaker clears with: its own sight range (a Satellite Scan's eye looks 250 units), as its owner's looks are not scaled for this test. */
  const shieldRangeOfBreaker = (o: SimObject): number => shroudRangeOf(o);

  // ── the service ─────────────────────────────────────────────────────────────────────────────────────────────────────

  const codeOf = (p: PlayerIndex, i: number): number => (isClear(p, i) ? SHROUD_CLEAR : isExplored(p, i) ? SHROUD_FOGGED : SHROUD_SHROUDED);
  const NAMES: readonly CellShroud[] = ['clear', 'fogged', 'shrouded'];

  function hashLook(h: HashWriter, look: Look): void {
    h.i32(look.r === 0 ? -1 : look.cx);
    h.i32(look.r === 0 ? -1 : look.cy);
    h.u32(look.r);
    h.u32(look.mask >>> 0);
  }

  const service = withState({
    cellsX,
    cellsY,
    cellSize,
    cell(player: PlayerIndex, cx: number, cy: number): CellShroud {
      if (player <= 0 || player >= playerCount || cx < 0 || cy < 0 || cx >= cellsX || cy >= cellsY) return player === 0 ? 'clear' : 'shrouded';
      return NAMES[codeOf(player, cy * cellsX + cx)] as CellShroud;
    },
    onObjectCreated(o: SimObject): void {
      const want = wantedLooks(o);
      if (want.main.r === 0 && want.all.r === 0) return;
      draw(want.main, 1);
      draw(want.all, 1);
      st.looks.set(o.id, { main: want.main, all: want.all, stamp: world.tick ?? 0 });
    },
    sightOf,
    isVisible: (player: PlayerIndex, obj: SimObject): boolean => sightOf(player, obj) === 'visible',
    everSeen(player: PlayerIndex, obj: SimObject): boolean {
      if (isFriend(player, obj)) return true;
      if (tracks[player]?.has(obj.id) === true) return true;
      return eachFootprintCell(obj, (i) => isExplored(player, i));
    },
    revealAll(player: PlayerIndex, perm: boolean): void {
      if (player <= 0 || player >= playerCount) return;
      if (perm) st.permanent[player] = true;
      else (st.explored[player] as Uint8Array).fill(1);
    },
    shields: (): readonly ShieldView[] => st.shieldList,
    // damage domes (docs/components/dome-shield.md): read from the objects as they stand when asked (after the step), so the centre and the charge are exact each tick; they are no shield and hide nothing
    domes: (): readonly DomeView[] => {
      const out: DomeView[] = [];
      for (const o of world.objects?.() ?? []) {
        const dome = domeViewOf(o);
        if (dome !== null) out.push(dome);
      }
      return out.sort((a, b) => a.id - b.id);
    },
    ghosts(player: PlayerIndex): readonly GhostObject[] {
      const out: GhostRec[] = [];
      for (const tr of tracks[player]?.values() ?? []) if (tr.state === 2 && tr.ghost !== null) out.push(tr.ghost);
      return out.sort((a, b) => a.id - b.id);
    },
    grid(player: PlayerIndex): ShroudGrid {
      const cells = new Uint8Array(cellCount);
      if (player <= 0 || player >= playerCount) return { cellsX, cellsY, cellSize, cells: cells.fill(player === 0 ? SHROUD_CLEAR : SHROUD_SHROUDED) };
      for (let i = 0; i < cellCount; i++) cells[i] = codeOf(player, i);
      return { cellsX, cellsY, cellSize, cells };
    },
    step(): void {
      if (world.objects === undefined || world.tick === undefined) return; // a bare service (tests of the grid alone)
      const tick = world.tick;
      if (hooks.dirty || hooks.entries.size > 0 || bandCover !== null || blindFactor !== null) refreshHooks();
      updateLooks(tick);
      processQueue(tick);
      if (open) computeShields();
      updateGhosts(tick);
    },
    writeHash(h: HashWriter): void {
      h.u32(cellsX);
      h.u32(cellsY);
      h.u32(cellSize);
      for (let p = 1; p < playerCount; p++) {
        h.bool(st.permanent[p] === true);
        h.bytes(new Uint8Array((st.lookers[p] as Uint16Array).buffer));
        h.bytes(st.explored[p] as Uint8Array);
      }
      const pending = st.queue.slice(st.queueHead);
      h.u32(pending.length);
      for (const u of pending) {
        h.u32(u.due);
        hashLook(h, u.look);
      }
      // open map only (a shroud map's hash is what it always was): the shield cover each viewer has, byte for byte
      if (open) for (let p = 1; p < playerCount; p++) h.bytes(new Uint8Array((st.shield[p] as Uint16Array).buffer));
      // and the declared strikes it remembers (none: nothing written), in ascending object id
      if (glow.strikes.size > 0) {
        h.u32(glow.strikes.size);
        for (const id of [...glow.strikes.keys()].sort((a, b) => a - b)) { h.u32(id); h.i32((glow.strikes.get(id) as StrikeRec).until); }
      }
      const ids = [...st.looks.keys()].sort((a, b) => a - b);
      h.u32(ids.length);
      for (const id of ids) {
        const rec = st.looks.get(id) as LookRec;
        h.u32(id);
        hashLook(h, rec.main);
        hashLook(h, rec.all);
      }
    },
  }, st);
  return open ? withState(service, glow) : service;
}
