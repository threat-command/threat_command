// Snapshot encoder, version 10 (the supply visuals add the supply count and the gather byte; plan 5.9; Milestone 6 plan 6.5; Milestone 6b plan 9.5; the GLA milestone plan 8.6). Spec: docs/components/state-hash.md (sections "snapshot v4", "snapshot v5") and layout.ts.
// Full snapshots every tick (D6), encoded for one viewing player: objects the viewer cannot see are left out, structures it saw and no
// longer sees arrive as ghosts from the vision service's per-viewer table, and the shroud grid is sent when it changed. The encoder
// remembers which template strings, which name strings (the sciences and special powers the player extras refer to) and which shroud grid it has sent: the tables
// are included only on the first snapshot and whenever they grow (`alwaysSendTable` makes every snapshot self-contained), the grid only when a cell changed or the
// viewer changed. Without a viewer the snapshot is omniscient (scenarios, tools): every live object, `sight` 0, no shroud block, every player's powers.
// persist-file: transient - the client snapshot encoder (what a viewer was last sent): presentation, kept by the worker host, not the world

import type { Difficulty, GhostObject, PlayerIndex, PlayerState, PowerTimerView, ShroudGrid, SimObject, TemplateDef, Vec3, World } from '../contracts';
import {
  SNAPSHOT_FLAG_AFLAME, SNAPSHOT_FLAG_AIRBORNE, SNAPSHOT_FLAG_CONTAINED, SNAPSHOT_FLAG_DEAD, SNAPSHOT_FLAG_DETECTED, SNAPSHOT_FLAG_MASKED, SNAPSHOT_FLAG_SELECTABLE,
  SNAPSHOT_FLAG_UNDERPOWERED, SNAPSHOT_SIGHT_GHOST, SNAPSHOT_SIGHT_OBSCURED, SNAPSHOT_SIGHT_VISIBLE, VETERANCY_LEVELS,
} from '../contracts';
import { CONDITION_WORDS } from '@threat-command/packs/sim';
import { hasStatus } from '../core/status';
import { UPLINK_STATUSES } from '../contracts';
import { runShownTo, runsByPlayer } from '../power/runs';
import { particleUplinkOf } from '../superweapon/particleUplink';
import { heatByte } from '../combat/heat';
import { wreckOf } from '../scrap';
import { silenceSecondsLeft, silencesOf } from '../combat/silence';
import { gatherByte, supplyCount } from '../supply/gather';
import { isIdleUnit } from './idle';
import {
  HEADER_BYTES, NO_VIEWER, PLAYER_BLOCK_BYTES, PLAYER_FLAG_BROWNOUT, PLAYER_FLAG_DEFEATED, PLAYER_FLAG_RADAR, PLAYER_TIER_MASK, PLAYER_TIER_SHIFT, SNAPSHOT_MAGIC,
  arrayOffsets, encodeRuns, pad4, utf8Encode,
} from './layout';
import { disabledBit } from '@threat-command/packs/sim';

export interface SnapshotEncoderOptions {
  /** Include the template and name tables in every snapshot (default false: only when they grew). */
  alwaysSendTable?: boolean;
}

export interface SnapshotEncoder {
  /** Encodes the current state of `world` for `viewer` (omniscient when omitted) into a fresh buffer (transferable). */
  encode(world: World, viewer?: PlayerIndex): ArrayBuffer;
  /** Template strings in the order the snapshot indexes them. */
  table(): readonly string[];
  /** Name strings (sciences, special powers) in the order the player extras index them. */
  names(): readonly string[];
}

const UNDERPOWERED_BIT = disabledBit('underpowered');
const HACKED_BIT = disabledBit('hacked');
/** `stealthOpacity` of the viewer's own stealthed object: translucent (WP-B refines it from the stealth config). */
const FRIENDLY_STEALTH_OPACITY = 128;

const DIFFICULTY_CODE: Readonly<Record<Difficulty, number>> = { easy: 1, normal: 2, hard: 3 };

/** One object of the snapshot: a live one the viewer sees, or a ghost. */
interface Row {
  id: number;
  template: TemplateDef;
  owner: number;
  pos: Vec3;
  yaw: number;
  health: number;
  construction: number;
  sight: number;
  live: SimObject | null;
  /** v5: what the object is drawn as when it is disguised, else null. */
  disguise: { template: TemplateDef; player: number } | null;
}

const liveRow = (o: SimObject): Row => {
  const body = o.slots.body;
  return {
    id: o.id, template: o.template, owner: o.owner, pos: o.pos, yaw: o.yaw,
    health: body === undefined || !(body.maxHealth > 0) ? 1 : body.health / body.maxHealth,
    construction: o.constructionPercent, sight: SNAPSHOT_SIGHT_VISIBLE, live: o, disguise: null,
  };
};
const ghostRow = (g: GhostObject): Row => ({
  id: g.id, template: g.template, owner: g.owner, pos: g.pos, yaw: g.yaw, health: g.health, construction: g.construction, sight: SNAPSHOT_SIGHT_GHOST, live: null, disguise: null,
});

/** The words of one player's extras, names already turned into table indexes. */
interface Extras { sciences: number[]; powers: number[][]; timers: number[][]; tunnel: number[]; uplinks: number[][]; runs: number[][] }

export function createSnapshotEncoder(opts: SnapshotEncoderOptions = {}): SnapshotEncoder {
  const table: string[] = [];
  const slotOf = new Map<number, number>();
  let sentCount = -1;
  const names: string[] = [];
  const nameOf = new Map<string, number>();
  let sentNames = -1;
  /** The grid last sent, and to whom. */
  let sentGrid: Uint8Array | null = null;
  let sentViewer: number | null = null;

  const slotFor = (t: TemplateDef): number => {
    let s = slotOf.get(t.index);
    if (s === undefined) {
      s = table.length;
      table.push(t.id);
      slotOf.set(t.index, s);
    }
    return s;
  };
  const nameSlot = (n: string): number => {
    let s = nameOf.get(n);
    if (s === undefined) {
      s = names.length;
      names.push(n);
      nameOf.set(n, s);
    }
    return s;
  };

  /** The rows the viewer may know about, ascending id. */
  function rowsFor(world: World, viewer: PlayerIndex | undefined): Row[] {
    const objs = world.objects();
    if (viewer === undefined) return objs.map((o) => withDisguise(world, undefined, liveRow(o)));
    const rows: Row[] = [];
    for (const o of objs) {
      const sight = world.vision.sightOf(viewer, o);
      if (sight !== 'visible' && sight !== 'obscured') continue;
      if (hasStatus(o.status, 'masked') && o.owner !== viewer) continue; // GLA milestone: a masked hole is nobody else's business
      // open map: an object under an enemy base shield is sent as a shape only (no health figure; the loop below leaves out everything else but its model condition)
      rows.push(withDisguise(world, viewer, sight === 'obscured' ? { ...liveRow(o), health: 1, sight: SNAPSHOT_SIGHT_OBSCURED } : liveRow(o)));
    }
    for (const g of world.vision.ghosts(viewer)) rows.push(ghostRow(g));
    return rows.sort((a, b) => a.id - b.id);
  }

  /** v5: a disguised object is drawn as its disguise by everyone; a viewer that is not an ally of its owner is also told it IS the disguise (template and owner). */
  function withDisguise(world: World, viewer: PlayerIndex | undefined, row: Row): Row {
    const d = row.live?.slots.disguise?.disguised() ?? null;
    if (d === null) return row;
    const allied = viewer === undefined || world.relationship(viewer, row.owner) === 'allies';
    return allied
      ? { ...row, disguise: { template: d.template, player: row.owner } }
      : { ...row, template: d.template, owner: d.player, disguise: { template: d.template, player: d.player } };
  }

  /** The shroud block bytes if the viewer's grid changed since the last send, else null. */
  function shroudBlock(world: World, viewer: PlayerIndex | undefined): number[] | null {
    if (viewer === undefined) return null;
    const grid: ShroudGrid = world.vision.grid(viewer);
    if (sentViewer === viewer && sentGrid !== null && sentGrid.length === grid.cells.length && sentGrid.every((v, i) => v === grid.cells[i])) return null;
    sentGrid = grid.cells;
    sentViewer = viewer;
    const runs = encodeRuns(grid.cells);
    return [grid.cellsX, grid.cellsY, grid.cellSize, runs.length, ...runs];
  }

  const timerWords = (t: PowerTimerView): number[] => [nameSlot(t.power), t.source, Math.max(0, Math.min(0xffffffff, Math.trunc(t.readyTick))) >>> 0, ((t.percent & 255) << 8) | (t.unpowered ? 2 : 0) | (t.paused ? 1 : 0)];

  const f32Bits = new DataView(new ArrayBuffer(4));
  const bitsOf = (x: number): number => {
    f32Bits.setFloat32(0, x, true);
    return f32Bits.getUint32(0, true);
  };

  /** Statuses in which the beam's ground point means something: EA's firing set and the packing that follows it (the point stays where the beam ended). */
  const AIMED = new Set<string>(['prefire', 'firing', 'postfire', 'packing']);

  /**
   * Every living Particle Uplink Cannon, by owner: [source, status | beam << 8, x bits, y bits]. The point is the live beam ground point while the cannon has a target (`AIMED`), else the
   * structure's own place. Read-only: the handle's getters change nothing.
   */
  function uplinksByOwner(world: World): Map<PlayerIndex, number[][]> {
    const out = new Map<PlayerIndex, number[][]>();
    for (const o of world.objects()) {
      const h = particleUplinkOf(o);
      if (h === undefined || hasStatus(o.status, 'destroyed')) continue;
      const status = h.status();
      const at = AIMED.has(status) ? h.target() : o.pos;
      const row = [o.id, UPLINK_STATUSES.indexOf(status) | (h.beaming() ? 256 : 0), bitsOf(at.x), bitsOf(at.y)];
      (out.get(o.owner) ?? out.set(o.owner, []).get(o.owner) as number[][]).push(row);
    }
    return out;
  }

  /** Science ids sorted; the viewer's own powers (all players' in an omniscient snapshot); every player's public timers. */
  function extrasFor(world: World, viewer: PlayerIndex | undefined): Extras[] {
    const publicByPlayer = new Map<PlayerIndex, PowerTimerView[]>();
    for (const t of world.powers.publicTimers()) (publicByPlayer.get(t.player) ?? publicByPlayer.set(t.player, []).get(t.player) as PowerTimerView[]).push(t);
    const uplinks = uplinksByOwner(world);
    // v13: the timed powers that run, to the viewers the events would have told of them (power/runs.ts); v14: eight words a row, the launch of a Blackout or a hack
    const runs = runsByPlayer(world);
    return world.players.map((p) => ({
      sciences: [...p.sciences].sort().map(nameSlot),
      powers: viewer === undefined || viewer === p.index ? world.powers.viewOf(p.index).map(timerWords) : [],
      timers: (publicByPlayer.get(p.index) ?? []).map(timerWords),
      // v5: the shared capacity of the network is public; its occupants are the owner's business
      tunnel: viewer === undefined || viewer === p.index ? [p.tunnels.capacity(), p.tunnels.used(), ...p.tunnels.contained()] : [p.tunnels.capacity(), 0],
      uplinks: uplinks.get(p.index) ?? [],
      runs: (runs.get(p.index) ?? []).filter((r) => viewer === undefined || runShownTo(world, viewer, p.index, r)).map((r) => [
        nameSlot(r.kind), r.until, r.off, r.target, r.from ?? 0, r.victim ?? 0, r.category === undefined ? 0 : nameSlot(r.category), r.power === undefined ? 0 : nameSlot(r.power),
      ]),
    }));
  }

  return {
    table: () => table,
    names: () => names,
    encode(world: World, viewer?: PlayerIndex): ArrayBuffer {
      const rows = rowsFor(world, viewer);
      const n = rows.length;
      const slots = rows.map((r) => slotFor(r.template));
      // v11: a wreck names the template that died there (a ghost of one too, from the object while it still stands)
      const deadOwners: number[] = [];
      const deadSlots = rows.map((r) => {
        deadOwners.push(0);
        if (!r.template.kinds.includes('wreck')) return 0;
        const o = r.live ?? world.get(r.id);
        const body = o === undefined ? undefined : wreckOf(o);
        const t = body?.deadTemplate == null ? undefined : world.content.template(body.deadTemplate);
        if (t === undefined || body === undefined) return 0;
        deadOwners[deadOwners.length - 1] = Math.min(255, body.deadOwner);
        return 1 + slotFor(t);
      });
      // v12: the silences up now (the Hush's pulse), by target; null in the common world with none
      const silences = silencesOf(world);
      const silenceUntil = silences !== undefined && silences.size > 0 ? silences.untilByTarget() : null;
      const disguiseSlots = rows.map((r) => (r.disguise === null ? 0 : 1 + slotFor(r.disguise.template)));
      const extras = extrasFor(world, viewer);
      const includeTable = opts.alwaysSendTable === true || table.length !== sentCount;
      const tableBytesList = includeTable ? table.map(utf8Encode) : [];
      const tableBytes = includeTable ? pad4(tableBytesList.reduce((a, b) => a + 2 + b.length, 0)) : 0;
      const includeNames = opts.alwaysSendTable === true || names.length !== sentNames;
      const nameBytesList = includeNames ? names.map(utf8Encode) : [];
      const nameBytes = includeNames ? pad4(nameBytesList.reduce((a, b) => a + 2 + b.length, 0)) : 0;
      const shroud = shroudBlock(world, viewer);
      const shroudBytes = shroud === null ? 0 : 4 * shroud.length;
      const off = arrayOffsets(n, HEADER_BYTES + tableBytes + nameBytes + shroudBytes);
      const players = world.players;
      const extrasWords = extras.reduce((a, e) => a + 4 + e.sciences.length + 4 * e.powers.length + 4 * e.timers.length + e.tunnel.length + 4 * e.uplinks.length + 1 + 8 * e.runs.length, 0);
      const buf = new ArrayBuffer(off.end + PLAYER_BLOCK_BYTES * players.length + 4 * extrasWords);
      const v = new DataView(buf);
      v.setUint32(0, SNAPSHOT_MAGIC, true);
      v.setUint32(4, world.tick, true);
      v.setUint32(8, n, true);
      v.setUint32(12, table.length, true);
      v.setUint32(16, tableBytes, true);
      v.setUint32(20, players.length, true);
      v.setUint32(24, viewer === undefined ? NO_VIEWER : viewer, true);
      v.setUint32(28, shroudBytes, true);
      v.setUint32(32, names.length, true);
      v.setUint32(36, nameBytes, true);
      const putStrings = (list: readonly number[][], at: number): void => {
        for (const bytes of list) {
          v.setUint16(at, bytes.length, true);
          at += 2;
          for (let i = 0; i < bytes.length; i++) v.setUint8(at + i, bytes[i] as number);
          at += bytes.length;
        }
      };
      if (includeTable) {
        putStrings(tableBytesList, HEADER_BYTES);
        sentCount = table.length;
      }
      if (includeNames) {
        putStrings(nameBytesList, HEADER_BYTES + tableBytes);
        sentNames = names.length;
      }
      if (shroud !== null) {
        const at = HEADER_BYTES + tableBytes + nameBytes;
        for (let i = 0; i < shroud.length; i++) v.setUint32(at + 4 * i, (shroud[i] as number) >>> 0, true);
      }
      for (let i = 0; i < n; i++) {
        const r = rows[i] as Row;
        v.setUint32(off.id + 4 * i, r.id, true);
        v.setFloat32(off.pos + 12 * i, r.pos.x, true);
        v.setFloat32(off.pos + 12 * i + 4, r.pos.y, true);
        v.setFloat32(off.pos + 12 * i + 8, r.pos.z, true);
        v.setFloat32(off.yaw + 4 * i, r.yaw, true);
        v.setFloat32(off.health + 4 * i, r.health, true);
        v.setUint16(off.template + 2 * i, slots[i] as number, true);
        v.setUint8(off.owner + i, r.owner);
        v.setFloat32(off.construction + 4 * i, r.construction, true);
        v.setUint8(off.sight + i, r.sight);
        v.setUint16(off.disguiseTemplate + 2 * i, disguiseSlots[i] as number, true);
        v.setUint8(off.disguisePlayer + i, r.disguise === null ? 0 : r.disguise.player);
        v.setUint16(off.deadTemplate + 2 * i, deadSlots[i] as number, true);
        v.setUint8(off.deadOwner + i, deadOwners[i] as number);
        const o = r.live;
        if (o === null) continue; // a ghost: no turrets, conditions, veterancy, flags (not selectable) or garrison
        if (r.sight === SNAPSHOT_SIGHT_OBSCURED) {
          // under an enemy base shield: the model condition (the damaged look, a firing flash) and nothing else; no turrets, veterancy, flags (so not selectable), contents, orders or heat
          for (let w = 0; w < CONDITION_WORDS; w++) v.setUint32(off.conditions + 16 * i + 4 * w, o.conditions[w] ?? 0, true);
          continue;
        }
        const t = o.slots.turrets;
        v.setFloat32(off.turretYaw + 8 * i, t?.yaw[0] ?? 0, true);
        v.setFloat32(off.turretYaw + 8 * i + 4, t?.yaw[1] ?? 0, true);
        v.setFloat32(off.turretPitch + 8 * i, t?.pitch[0] ?? 0, true);
        v.setFloat32(off.turretPitch + 8 * i + 4, t?.pitch[1] ?? 0, true);
        for (let w = 0; w < CONDITION_WORDS; w++) v.setUint32(off.conditions + 16 * i + 4 * w, o.conditions[w] ?? 0, true);
        v.setUint8(off.veterancy + i, Math.max(0, VETERANCY_LEVELS.indexOf(o.slots.experience?.level ?? 'regular')));
        const dead = hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');
        const air = o.layer === 'air' || (o.slots.physics?.isAirborne() ?? false);
        // flag 4 is the offline look: an underpowered object, and (Null Directive pilot P4) a hacked structure, which Zero Hour tints dark as well
        const underpowered = ((o.disabled[0] ?? 0) & (1 << UNDERPOWERED_BIT)) !== 0
          || (((o.disabled[0] ?? 0) & (1 << HACKED_BIT)) !== 0 && o.template.kinds.includes('structure'));
        const selectable = !dead && !hasStatus(o.status, 'unselectable') && o.containedBy === null;
        v.setUint8(
          off.flags + i,
          (dead ? SNAPSHOT_FLAG_DEAD : 0) | (air ? SNAPSHOT_FLAG_AIRBORNE : 0) | (underpowered ? SNAPSHOT_FLAG_UNDERPOWERED : 0)
            | (o.containedBy !== null ? SNAPSHOT_FLAG_CONTAINED : 0) | (selectable ? SNAPSHOT_FLAG_SELECTABLE : 0)
            | (hasStatus(o.status, 'aflame') ? SNAPSHOT_FLAG_AFLAME : 0)
            | (hasStatus(o.status, 'masked') ? SNAPSHOT_FLAG_MASKED : 0)
            | (hasStatus(o.status, 'stealthed') && hasStatus(o.status, 'detected') ? SNAPSHOT_FLAG_DETECTED : 0),
        );
        const friendlyStealth = viewer !== undefined && hasStatus(o.status, 'stealthed') && world.relationship(viewer, o.owner) === 'allies';
        v.setUint8(off.stealthOpacity + i, friendlyStealth ? FRIENDLY_STEALTH_OPACITY : 0);
        v.setUint8(off.garrison + i, Math.min(255, o.slots.garrison?.count() ?? 0));
        v.setUint16(off.supply + 2 * i, Math.min(65535, supplyCount(o)), true);
        v.setUint8(off.gather + i, gatherByte(o, world.tick));
        // v8: the viewer's own idle units only (an enemy's would tell the player what it is doing)
        v.setUint8(off.idle + i, viewer !== undefined && o.owner === viewer && isIdleUnit(o, world.tick) ? 1 : 0);
        v.setUint8(off.heat + i, heatByte(o));
        if (silenceUntil !== null) v.setUint8(off.silence + i, silenceSecondsLeft(silenceUntil.get(o.id), world.tick));
      }
      for (let i = 0; i < players.length; i++) {
        const p = players[i] as PlayerState;
        const at = off.end + PLAYER_BLOCK_BYTES * i;
        v.setInt32(at, p.money, true);
        v.setInt32(at + 4, p.energyProduction, true);
        v.setInt32(at + 8, p.energyConsumption, true);
        v.setInt32(at + 12, p.skillPoints, true);
        v.setInt32(at + 16, p.sciencePurchasePoints, true);
        v.setUint8(
          at + 20,
          (p.brownOut ? PLAYER_FLAG_BROWNOUT : 0) | (world.services.economy.hasRadar(p.index) ? PLAYER_FLAG_RADAR : 0) | (world.victory.isDefeated(p.index) ? PLAYER_FLAG_DEFEATED : 0) | (((p.brownoutTier ?? 0) & PLAYER_TIER_MASK) << PLAYER_TIER_SHIFT),
        );
        v.setUint8(at + 21, p.rankLevel);
        v.setUint8(at + 22, p.type === 'computer' && p.difficulty !== null ? 1 : 0);
        v.setUint8(at + 23, p.difficulty === null ? 0 : DIFFICULTY_CODE[p.difficulty]);
        v.setUint32(at + 24, p.color, true);
        v.setInt32(at + 28, p.scrap ?? 0, true);
      }
      let at = off.end + PLAYER_BLOCK_BYTES * players.length;
      const word = (x: number): void => {
        v.setUint32(at, x >>> 0, true);
        at += 4;
      };
      for (const e of extras) {
        word(e.sciences.length);
        for (const s of e.sciences) word(s);
        word(e.powers.length);
        for (const p of e.powers) for (const x of p) word(x);
        word(e.timers.length);
        for (const t of e.timers) for (const x of t) word(x);
        for (const x of e.tunnel) word(x);
        word(e.uplinks.length);
        for (const u of e.uplinks) for (const x of u) word(x);
        word(e.runs.length);
        for (const r of e.runs) for (const x of r) word(x);
      }
      return buf;
    },
  };
}

/** One-shot omniscient encode with a self-contained table (tests and tools); pass a viewer for a per-player snapshot. */
export function encodeSnapshot(world: World, viewer?: PlayerIndex): ArrayBuffer {
  return createSnapshotEncoder({ alwaysSendTable: true }).encode(world, viewer);
}
