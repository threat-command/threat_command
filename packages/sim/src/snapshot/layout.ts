// Snapshot byte layout, version 14 (plan 5.9, D6 of Milestone 4; v2 added construction and the player block; v3, Milestone 6 plan 6.5, is encoded for ONE
// viewing player; v4, Milestone 6b plan 9.5, adds the name table, the garrison array, the detected flag and the per-player extras; v5, the GLA milestone plan 8.6, adds the
// disguise arrays, the masked flag and the tunnel block; v6, the supply visuals, adds the supply count and the gather byte; v7, the superweapon view, adds the unpowered flag of a timer and the uplink block; v8, the idle byte; v10, Fray's scrap, fills the last word of the player block with the player's scrap; v9, Kiln's heat, adds the heat byte; v11, the wreck art, adds the dead-template and dead-owner arrays; v12, the Hush's silence, adds the silence byte). Shared by encode.ts and decode.ts.
// Little endian throughout.
//
//   header, 40 bytes:  u32 magic 'GSNA' | u32 tick | u32 count | u32 tableCount | u32 tableBytes | u32 playerCount
//                      | u32 viewer (the player the snapshot is for; 0xFFFFFFFF = omniscient) | u32 shroudBytes | u32 nameCount | u32 nameBytes
//   table block (tableBytes, a multiple of 4; absent when tableBytes is 0 = unchanged since the last snapshot):
//                      per string: u16 utf8 byte length, the bytes; zero padding to a 4-byte boundary at the end
//   name table block (nameBytes; same encoding; absent when nameBytes is 0 = unchanged): the science and special-power ids the per-player extras refer to by index
//   shroud block (shroudBytes, a multiple of 4; absent when shroudBytes is 0 = unchanged since the last snapshot for this viewer):
//                      u32 cellsX | u32 cellsY | u32 cellSize | u32 runCount | u32 runs[runCount], each (state << 24) | length,
//                      state 0 clear / 1 fogged / 2 shrouded, row-major cells, the lengths sum to cellsX * cellsY
//   arrays, in this order, each padded with zero bytes to a 4-byte boundary (count = n):
//     id u32[n] | pos f32[3n] | yaw f32[n] | turretYaw f32[2n] | turretPitch f32[2n] | conditions u32[4n]
//     | health f32[n] | template u16[n] | owner u8[n] | veterancy u8[n] | flags u8[n] | construction f32[n]
//     | sight u8[n] | stealthOpacity u8[n] | garrison u8[n] | disguiseTemplate u16[n] | disguisePlayer u8[n]
//     | supply u16[n] (boxes carried or left in a warehouse) | gather u8[n] (docker's work: mode<<6 | progress, supply/gather.ts)
//     | idle u8[n] (v8: 1 for one of the viewer's own units with no order in hand, else 0; snapshot/idle.ts; the viewer's own objects only)
//     | heat u8[n] (v9; 0 = the object has no heat, else 1 + the percent of its cap, 1..101, plus 128 while it is overheated: combat/heat.ts `heatByte`)
//     | deadTemplate u16[n] (v11; 0 = none, else 1 + the table index of the template whose death left this wreck: scrap/index.ts `WreckBody.deadTemplate`)
//     | deadOwner u8[n] (v11; the player who owned it, 0 when there is no dead template)
//     | silence u8[n] (v12; 0 = not silenced, else the whole seconds left of its silence, rounded up, 1..255: combat/silence.ts `silenceSecondsLeft`; live objects only, every viewer that sees it)
//   player block: playerCount x 32 bytes, entry i is player i:
//     i32 money | i32 energyProduction | i32 energyConsumption | i32 skillPoints | i32 sciencePurchasePoints
//     | u8 flags (bit 0 brownOut, bit 1 radar, bit 2 defeated, bits 3-4 brown-out tier) | u8 rank | u8 kind (0 human, 1 ai) | u8 difficulty (0 none, 1 easy, 2 normal, 3 hard)
//     | u32 color | i32 scrap (v10; 0 before)
//   player extras, after the player block, per player in order, all u32 words: scienceCount | name index per science (sorted by id) | powerCount | 4 words per power
//     | timerCount | 4 words per public timer. A power or timer is [name index, source object id, ready tick, flags]: flags bit 0 paused, bit 1 unpowered (v7: the pause is a brown-out; implies bit 0), bits 8..15 the percent ready 0..100.
//     `timers` keep a paused row (EA draws it with its time frozen: `readyTick - tick` is the time left).
//     `powers` is filled for the viewer's own player (every player in an omniscient snapshot) and empty for the others; `timers` (public timers) are in every block.
//     v5 appends to each player's words: tunnelMax | tunnelCount | tunnelCount object ids (the occupants in entry order). The ids are sent for the viewer's own player (every
//     player in an omniscient snapshot); for the others tunnelCount is 0 and only tunnelMax is meaningful.
//     v7 appends: uplinkCount | 4 words per uplink [source object id, EA PUCStatus index (UPLINK_STATUSES) | (beam down ? 256 : 0), f32 bits of the beam's ground x, f32 bits of y].
//     Every living uplink structure, in every block of its owner (an enemy's beam is seen by all); the point is the structure's place unless the status is prefire, firing, postfire or packing.
//     v13 appends: runCount | 4 words per running power [name index of its kind (PowerRunKind), until tick, off tick, target object id (a Final Notice's object, else 0)].
//     v14: 8 words per running power, the four above then [launch tick, victim player, name index of the category, name index of the hack power]; the last four are 0 unless
//     the kind is a Blackout (launch and victim) or a hack (all four). The timed powers that run now, to the viewers the events would have told of them (power/runs.ts); a row is sent only while the tick is below `off`.
//
// The objects are the ones the viewer may know about, in ascending id: live objects it sees (`sight` 0) and the ghosts of structures
// it saw and no longer sees (`sight` 1, the last-seen template, pose, health and construction), and, on a 2050 open map, objects inside an enemy base shield with none of the
// viewer's units near (`sight` 2, obscured: template, owner, pose, yaw, construction and conditions only; health 1, no turrets, veterancy, flags, garrison, heat or idle).
// Hidden objects are not in the buffer at all.
// `template` indexes the snapshot's table (templates in order of first appearance), not the content's template list, so the table
// stays tiny however large the ruleset is. 80 bytes per object (v12) plus 32 per player.
// Flags are the `SNAPSHOT_FLAG_*` bits of the contract: dead 1, airborne 2, underpowered 4, contained 8, selectable 16, aflame 32, detected 64, masked 128.
// v5 objects: `disguiseTemplate` is 0 for an object that is not disguised, else 1 + the table index of the template it is drawn with; `disguisePlayer` is the player whose colour
// it wears. For a viewer that is not an ally of a disguised object's owner, `template` and `owner` ARE the disguise (the true ones never leave the sim); the owner and its allies get
// the true ones plus the disguise in the two new arrays. A `masked` object (a hole whose worker is rebuilding the building) is sent to its owner only, with the masked flag.
// `construction` is -1 for a finished object, 0..100 while it is built, below 0 while it is sold.

export const SNAPSHOT_MAGIC = 0x414e5347; // 'G' 'S' 'N' 'A' (version 10) read little endian
export const HEADER_BYTES = 40;
export const PLAYER_BLOCK_BYTES = 32;
export const PLAYER_FLAG_BROWNOUT = 1;
export const PLAYER_FLAG_RADAR = 2;
export const PLAYER_FLAG_DEFEATED = 4;
/** Bits 3 and 4 of the flags byte: the brown-out tier 0..3 (2050 power upkeep; 0 for every faction without tiers). No layout change: the bits were unused. */
export const PLAYER_TIER_SHIFT = 3;
export const PLAYER_TIER_MASK = 3;
/** `viewer` in the header when the snapshot is not for a particular player. */
export const NO_VIEWER = 0xffffffff;
/** The shroud block's fixed prefix: cellsX, cellsY, cellSize, runCount. */
export const SHROUD_PREFIX_BYTES = 16;
/** Cap on a run's length: 24 bits. */
export const SHROUD_MAX_RUN = 0xffffff;

export const pad4 = (n: number): number => (n + 3) & ~3;

/** Byte offsets of each array for `n` objects, starting at `start`. Returns the offsets and the end offset. */
export function arrayOffsets(n: number, start: number): {
  id: number; pos: number; yaw: number; turretYaw: number; turretPitch: number; conditions: number; health: number;
  template: number; owner: number; veterancy: number; flags: number; construction: number; sight: number; stealthOpacity: number; garrison: number;
  disguiseTemplate: number; disguisePlayer: number; supply: number; gather: number; idle: number; heat: number; deadTemplate: number; deadOwner: number; silence: number; end: number;
} {
  let o = start;
  const take = (bytes: number): number => {
    const at = o;
    o += pad4(bytes);
    return at;
  };
  const id = take(4 * n);
  const pos = take(12 * n);
  const yaw = take(4 * n);
  const turretYaw = take(8 * n);
  const turretPitch = take(8 * n);
  const conditions = take(16 * n);
  const health = take(4 * n);
  const template = take(2 * n);
  const owner = take(n);
  const veterancy = take(n);
  const flags = take(n);
  const construction = take(4 * n);
  const sight = take(n);
  const stealthOpacity = take(n);
  const garrison = take(n);
  const disguiseTemplate = take(2 * n);
  const disguisePlayer = take(n);
  const supply = take(2 * n);
  const gather = take(n);
  const idle = take(n);
  const heat = take(n);
  const deadTemplate = take(2 * n);
  const deadOwner = take(n);
  const silence = take(n);
  return {
    id, pos, yaw, turretYaw, turretPitch, conditions, health, template, owner, veterancy, flags, construction, sight, stealthOpacity, garrison, disguiseTemplate, disguisePlayer, supply, gather, idle, heat, deadTemplate, deadOwner, silence, end: o,
  };
}

/** Run-length encodes a shroud grid into `(state << 24) | length` words. */
export function encodeRuns(cells: Uint8Array): number[] {
  const runs: number[] = [];
  let i = 0;
  while (i < cells.length) {
    const state = cells[i] as number;
    let j = i + 1;
    while (j < cells.length && cells[j] === state && j - i < SHROUD_MAX_RUN) j++;
    runs.push(((state << 24) | (j - i)) >>> 0);
    i = j;
  }
  return runs;
}

/** Expands runs into `total` cells. Throws when the runs do not add up to `total` or a state is above 2. */
export function decodeRuns(runs: readonly number[], total: number): Uint8Array {
  const cells = new Uint8Array(total);
  let at = 0;
  for (const word of runs) {
    const state = word >>> 24;
    const length = word & SHROUD_MAX_RUN;
    if (state > 2) throw new Error(`shroud run with state ${state}`);
    if (at + length > total) throw new Error('shroud runs are longer than the grid');
    cells.fill(state, at, at + length);
    at += length;
  }
  if (at !== total) throw new Error(`shroud runs cover ${at} cells, the grid has ${total}`);
  return cells;
}

/** UTF-8 encoding without TextEncoder (the sim has no DOM or Node globals). */
export function utf8Encode(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

export function utf8Decode(bytes: Uint8Array, start: number, end: number): string {
  let s = '';
  let i = start;
  while (i < end) {
    const b = bytes[i++] as number;
    let c: number;
    if (b < 0x80) c = b;
    else if (b < 0xe0) c = ((b & 31) << 6) | ((bytes[i++] as number) & 63);
    else if (b < 0xf0) c = ((b & 15) << 12) | (((bytes[i++] as number) & 63) << 6) | ((bytes[i++] as number) & 63);
    else {
      c = ((b & 7) << 18) | (((bytes[i++] as number) & 63) << 12) | (((bytes[i++] as number) & 63) << 6) | ((bytes[i++] as number) & 63);
    }
    if (c >= 0x10000) {
      c -= 0x10000;
      s += String.fromCharCode(0xd800 + (c >> 10), 0xdc00 + (c & 1023));
    } else {
      s += String.fromCharCode(c);
    }
  }
  return s;
}
