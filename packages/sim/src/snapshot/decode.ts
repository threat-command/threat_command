// Snapshot decoder, version 7 (plan 5.9; Milestone 6 plan 6.5; Milestone 6b plan 9.5; the GLA milestone plan 8.6). Produces the contract's struct-of-arrays `Snapshot`. The decoder remembers the last
// template table and name table, because the encoder only resends them when they grow, and the last shroud grid, because the encoder only sends it when it changed.
// persist-file: transient - the client snapshot decoder: presentation, not the world

import { UPLINK_STATUSES } from '../contracts';
import type { Difficulty, PlayerBlock, PowerRunKind, PowerRunView, PowerView, ShroudGrid, Snapshot, UplinkView } from '../contracts';
import { CONDITION_WORDS } from '@threat-command/packs/sim';
import {
  HEADER_BYTES, NO_VIEWER, PLAYER_BLOCK_BYTES, PLAYER_FLAG_BROWNOUT, PLAYER_FLAG_DEFEATED, PLAYER_FLAG_RADAR, PLAYER_TIER_MASK, PLAYER_TIER_SHIFT, SHROUD_PREFIX_BYTES, SNAPSHOT_MAGIC,
  arrayOffsets, decodeRuns, utf8Decode,
} from './layout';

export interface SnapshotDecoder {
  decode(buffer: ArrayBuffer): Snapshot;
}

const bitsView = new DataView(new ArrayBuffer(4));
const f32OfBits = (bits: number): number => {
  bitsView.setUint32(0, bits, true);
  return bitsView.getFloat32(0, true);
};

const DIFFICULTY_OF: readonly (Difficulty | null)[] = [null, 'easy', 'normal', 'hard'];

/** What the decoder carries from one snapshot to the next. */
interface Memory { table: readonly string[]; names: readonly string[]; grid: ShroudGrid | null }

export function createSnapshotDecoder(): SnapshotDecoder {
  let memory: Memory = { table: [], names: [], grid: null };
  return {
    decode(buffer: ArrayBuffer): Snapshot {
      const snap = decodeWithState(buffer, memory);
      memory = { table: snap.templateTable, names: nameTableOf.get(snap) ?? memory.names, grid: snap.shroudGrid };
      return snap;
    },
  };
}

/** The name table a decoded snapshot used, for the stateful decoder (not part of the contract's `Snapshot`). */
const nameTableOf = new WeakMap<Snapshot, readonly string[]>();

/** Decodes one buffer. `previousTable` and `previousNames` are used when the buffer carries no table. Throws on a malformed buffer. */
export function decodeSnapshot(buffer: ArrayBuffer, previousTable: readonly string[] = [], previousNames: readonly string[] = []): Snapshot {
  return decodeWithState(buffer, { table: previousTable, names: previousNames, grid: null });
}

function readStrings(v: DataView, bytes: Uint8Array, from: number, count: number): string[] {
  const strings: string[] = [];
  let at = from;
  for (let i = 0; i < count; i++) {
    const len = v.getUint16(at, true);
    at += 2;
    strings.push(utf8Decode(bytes, at, at + len));
    at += len;
  }
  return strings;
}

function decodeWithState(buffer: ArrayBuffer, memory: Memory): Snapshot {
  if (buffer.byteLength < HEADER_BYTES) throw new Error(`snapshot too short (${buffer.byteLength} bytes)`);
  const v = new DataView(buffer);
  if (v.getUint32(0, true) !== SNAPSHOT_MAGIC) throw new Error('not a snapshot (bad magic)');
  const tick = v.getUint32(4, true);
  const n = v.getUint32(8, true);
  const tableCount = v.getUint32(12, true);
  const tableBytes = v.getUint32(16, true);
  const playerCount = v.getUint32(20, true);
  const viewerWord = v.getUint32(24, true);
  const shroudBytes = v.getUint32(28, true);
  const nameCount = v.getUint32(32, true);
  const nameBytes = v.getUint32(36, true);
  const off = arrayOffsets(n, HEADER_BYTES + tableBytes + nameBytes + shroudBytes);
  const playersEnd = off.end + PLAYER_BLOCK_BYTES * playerCount;
  if (buffer.byteLength < playersEnd) throw new Error(`snapshot size ${buffer.byteLength} does not match its header (at least ${playersEnd})`);

  const bytes = new Uint8Array(buffer);
  let templateTable: readonly string[];
  if (tableBytes > 0) templateTable = readStrings(v, bytes, HEADER_BYTES, tableCount);
  else {
    if (memory.table.length < tableCount) throw new Error('snapshot carries no template table and none was seen before');
    templateTable = memory.table.slice(0, tableCount);
  }
  let nameTable: readonly string[];
  if (nameBytes > 0) nameTable = readStrings(v, bytes, HEADER_BYTES + tableBytes, nameCount);
  else {
    if (memory.names.length < nameCount) throw new Error('snapshot carries no name table and none was seen before');
    nameTable = memory.names.slice(0, nameCount);
  }

  let shroud: ShroudGrid | null = null;
  if (shroudBytes > 0) {
    if (shroudBytes < SHROUD_PREFIX_BYTES) throw new Error(`shroud block of ${shroudBytes} bytes is shorter than its prefix`);
    const at = HEADER_BYTES + tableBytes + nameBytes;
    const cellsX = v.getUint32(at, true);
    const cellsY = v.getUint32(at + 4, true);
    const cellSize = v.getUint32(at + 8, true);
    const runCount = v.getUint32(at + 12, true);
    if (shroudBytes !== SHROUD_PREFIX_BYTES + 4 * runCount) throw new Error('shroud block size does not match its run count');
    const runs: number[] = [];
    for (let i = 0; i < runCount; i++) runs.push(v.getUint32(at + SHROUD_PREFIX_BYTES + 4 * i, true));
    shroud = { cellsX, cellsY, cellSize, cells: decodeRuns(runs, cellsX * cellsY) };
  }

  const id = new Uint32Array(n);
  const pos = new Float32Array(3 * n);
  const yaw = new Float32Array(n);
  const turretYaw = new Float32Array(2 * n);
  const turretPitch = new Float32Array(2 * n);
  const conditions = new Uint32Array(CONDITION_WORDS * n);
  const health = new Float32Array(n);
  const template = new Uint16Array(n);
  const owner = new Uint8Array(n);
  const veterancy = new Uint8Array(n);
  const flags = new Uint8Array(n);
  const construction = new Float32Array(n);
  const sight = new Uint8Array(n);
  const stealthOpacity = new Uint8Array(n);
  const garrison = new Uint8Array(n);
  const disguiseTemplate = new Uint16Array(n);
  const disguisePlayer = new Uint8Array(n);
  const supply = new Uint16Array(n);
  const gather = new Uint8Array(n);
  const idle = new Uint8Array(n);
  const heat = new Uint8Array(n);
  const deadTemplate = new Uint16Array(n);
  const deadOwner = new Uint8Array(n);
  const silence = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    id[i] = v.getUint32(off.id + 4 * i, true);
    for (let k = 0; k < 3; k++) pos[3 * i + k] = v.getFloat32(off.pos + 12 * i + 4 * k, true);
    yaw[i] = v.getFloat32(off.yaw + 4 * i, true);
    for (let k = 0; k < 2; k++) {
      turretYaw[2 * i + k] = v.getFloat32(off.turretYaw + 8 * i + 4 * k, true);
      turretPitch[2 * i + k] = v.getFloat32(off.turretPitch + 8 * i + 4 * k, true);
    }
    for (let w = 0; w < CONDITION_WORDS; w++) conditions[CONDITION_WORDS * i + w] = v.getUint32(off.conditions + 16 * i + 4 * w, true);
    health[i] = v.getFloat32(off.health + 4 * i, true);
    template[i] = v.getUint16(off.template + 2 * i, true);
    owner[i] = v.getUint8(off.owner + i);
    veterancy[i] = v.getUint8(off.veterancy + i);
    flags[i] = v.getUint8(off.flags + i);
    construction[i] = v.getFloat32(off.construction + 4 * i, true);
    sight[i] = v.getUint8(off.sight + i);
    stealthOpacity[i] = v.getUint8(off.stealthOpacity + i);
    garrison[i] = v.getUint8(off.garrison + i);
    disguiseTemplate[i] = v.getUint16(off.disguiseTemplate + 2 * i, true);
    disguisePlayer[i] = v.getUint8(off.disguisePlayer + i);
    supply[i] = v.getUint16(off.supply + 2 * i, true);
    gather[i] = v.getUint8(off.gather + i);
    idle[i] = v.getUint8(off.idle + i);
    heat[i] = v.getUint8(off.heat + i);
    deadTemplate[i] = v.getUint16(off.deadTemplate + 2 * i, true);
    deadOwner[i] = v.getUint8(off.deadOwner + i);
    silence[i] = v.getUint8(off.silence + i);
  }

  // the per-player extras follow the fixed player block
  let at = playersEnd;
  const word = (): number => {
    if (at + 4 > buffer.byteLength) throw new Error(`snapshot size ${buffer.byteLength} does not match its header (the player extras run past the end)`);
    const x = v.getUint32(at, true);
    at += 4;
    return x;
  };
  const nameAt = (i: number): string => {
    const s = nameTable[i];
    if (s === undefined) throw new Error(`player extras name index ${i} is outside the name table (${nameTable.length})`);
    return s;
  };
  const players: PlayerBlock[] = [];
  for (let i = 0; i < playerCount; i++) {
    const rec = off.end + PLAYER_BLOCK_BYTES * i;
    const bits = v.getUint8(rec + 20);
    const sciences: string[] = [];
    for (let k = word(); k > 0; k--) sciences.push(nameAt(word()));
    const views = (): PowerView[] => {
      const out: PowerView[] = [];
      for (let k = word(); k > 0; k--) {
        const power = nameAt(word());
        const source = word();
        const readyTick = word();
        const f = word();
        out.push({ power, source, readyTick, paused: (f & 1) !== 0, unpowered: (f & 2) !== 0, percent: (f >>> 8) & 255 });
      }
      return out;
    };
    const powers = views();
    const publicTimers = views();
    const tunnelMax = word();
    const tunnelIds: number[] = [];
    for (let k = word(); k > 0; k--) tunnelIds.push(word());
    const uplinks: UplinkView[] = [];
    for (let k = word(); k > 0; k--) {
      const source = word();
      const sb = word();
      const x = f32OfBits(word());
      const y = f32OfBits(word());
      uplinks.push({ source, status: UPLINK_STATUSES[sb & 255] ?? 'idle', x, y, beam: (sb & 256) !== 0 });
    }
    const runs: PowerRunView[] = [];
    for (let k = word(); k > 0; k--) {
      const kind = nameAt(word()) as PowerRunKind;
      const until = word();
      const off = word();
      const target = word();
      const from = word();
      const victim = word();
      const category = word();
      const power = word();
      const run: PowerRunView = { kind, until, off, target };
      if (kind === 'blackout' || kind === 'hack') { run.from = from; run.victim = victim; }
      if (kind === 'hack') { run.category = nameAt(category); run.power = nameAt(power); }
      runs.push(run);
    }
    players.push({
      money: v.getInt32(rec, true),
      energyProduction: v.getInt32(rec + 4, true),
      energyConsumption: v.getInt32(rec + 8, true),
      skillPoints: v.getInt32(rec + 12, true),
      sciencePurchasePoints: v.getInt32(rec + 16, true),
      brownOut: (bits & PLAYER_FLAG_BROWNOUT) !== 0,
      brownoutTier: ((bits >> PLAYER_TIER_SHIFT) & PLAYER_TIER_MASK) as 0 | 1 | 2 | 3,
      radar: (bits & PLAYER_FLAG_RADAR) !== 0,
      defeated: (bits & PLAYER_FLAG_DEFEATED) !== 0,
      rank: v.getUint8(rec + 21),
      kind: v.getUint8(rec + 22) === 1 ? 'ai' : 'human',
      difficulty: DIFFICULTY_OF[v.getUint8(rec + 23)] ?? null,
      color: v.getUint32(rec + 24, true),
      scrap: v.getInt32(rec + 28, true),
      sciences,
      powers,
      publicTimers,
      tunnel: { count: tunnelIds.length, max: tunnelMax, ids: tunnelIds },
      uplinks,
      runs,
    });
  }
  if (at !== buffer.byteLength) throw new Error(`snapshot size ${buffer.byteLength} does not match its header (${at})`);
  const snap: Snapshot = {
    tick, count: n, templateTable, id, template, owner, pos, yaw, turretYaw, turretPitch, conditions, health, veterancy, flags, construction, players,
    viewer: viewerWord === NO_VIEWER ? null : viewerWord, sight, stealthOpacity, shroud, shroudGrid: shroud ?? memory.grid, garrison,
    disguiseTemplate, disguisePlayer, supply, gather, idle, heat, deadTemplate, deadOwner, silence,
  };
  nameTableOf.set(snap, nameTable);
  return snap;
}
