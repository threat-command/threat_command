// `.scb` reader: DataChunk container as in EA's `Scripts.cpp` (Script, ScriptGroup, OrCondition, Condition, ScriptAction, Parameter) and
// `SidesList.cpp` (ScriptsPlayers, ScriptTeams). Browser-safe: bytes in, plain objects out. Every chunk must be consumed exactly.
import { ChunkCursor } from '../map/cursor';
import { decompressEa } from '../map/decompress';
import { MapFormatError } from '../map/types';
import type {
  ScbCall, ScbChunkInfo, ScbFile, ScbGroup, ScbParam, ScbScript, ScbScriptList,
} from './types';
import { SCB_PARAM_TYPES } from './types';

const CHUNK_HEADER_BYTES = 10; // u32 id, u16 version, i32 size
const COORD3D = SCB_PARAM_TYPES.indexOf('COORD3D');

interface Child { name: string; version: number; cur: ChunkCursor }

/** The chunk name table (`CkMp`) and the offset where the chunks start. */
function readToc(data: Uint8Array): { toc: Map<number, string>; start: number } {
  if (data.length < 8 || data[0] !== 0x43 || data[1] !== 0x6b || data[2] !== 0x4d || data[3] !== 0x70) {
    throw new MapFormatError("missing 'CkMp' chunk table of contents", 0);
  }
  const toc = new Map<number, string>();
  const whole = new ChunkCursor(data, 4, data.length, toc, 'table of contents');
  const count = whole.i32();
  if (count < 0 || count > 1 << 20) whole.fail(`implausible chunk name count ${count}`);
  for (let i = 0; i < count; i++) {
    const len = whole.u8();
    let name = '';
    for (const b of whole.raw(len)) name += String.fromCharCode(b);
    toc.set(whole.u32(), name);
  }
  return { toc, start: whole.pos };
}

/** The child chunks filling the rest of `cur`; each comes with a cursor over its own payload. Stray bytes are an error. */
function children(cur: ChunkCursor): Child[] {
  const out: Child[] = [];
  while (cur.remaining > 0) {
    if (cur.remaining < CHUNK_HEADER_BYTES) cur.fail(`${cur.remaining} stray bytes after the last child chunk`);
    const id = cur.u32();
    const version = cur.u16();
    const size = cur.i32();
    const name = cur.toc.get(id) ?? `?${id}`;
    if (size < 0 || cur.pos + size > cur.end) cur.fail(`child chunk '${name}' declares ${size} bytes but only ${cur.end - cur.pos} remain`);
    out.push({ name, version, cur: new ChunkCursor(cur.bytes, cur.pos, cur.pos + size, cur.toc, `chunk '${name}' (v${version})`) });
    cur.pos += size;
  }
  return out;
}

/** `Parameter::ReadParameter`: the type, then three reals for a COORD3D, else an int, a real and a string. */
function readParam(cur: ChunkCursor): ScbParam {
  const type = cur.i32();
  const typeName = SCB_PARAM_TYPES[type] ?? `#${type}`;
  if (type === COORD3D) {
    const coord: [number, number, number] = [cur.f32(), cur.f32(), cur.f32()];
    return { type, typeName, int: 0, real: 0, string: '', coord };
  }
  const int = cur.i32();
  const real = cur.f32();
  const string = cur.ascii();
  return { type, typeName, int, real, string, coord: null };
}

/** A condition (chunk version 4 stores the name key) or an action (version 2). `nameKeyVersion` is the first version that has it. */
function readCall(c: Child, nameKeyVersion: number): ScbCall {
  const cur = c.cur;
  const typeId = cur.i32();
  let kind = `#${typeId}`;
  if (c.version >= nameKeyVersion) {
    // `readNameKey`: an i32 of (name id << 8 | dict type 3), resolved through the file's name table
    const keyAndType = cur.i32();
    const id = keyAndType >> 8;
    kind = cur.toc.get(id) ?? cur.fail(`name key ${id} is not in the name table`);
  }
  const n = cur.i32();
  if (n < 0 || n > 64) cur.fail(`implausible parameter count ${n}`);
  const params: ScbParam[] = [];
  for (let i = 0; i < n; i++) params.push(readParam(cur));
  cur.assertConsumed();
  return { typeId, kind, params };
}

/** `Script::ParseScript` and its children. */
function readScript(c: Child): ScbScript {
  const cur = c.cur;
  const name = cur.ascii();
  const comment = cur.ascii();
  const conditionComment = cur.ascii();
  const actionComment = cur.ascii();
  const active = cur.u8() !== 0;
  const oneShot = cur.u8() !== 0;
  const easy = cur.u8() !== 0;
  const normal = cur.u8() !== 0;
  const hard = cur.u8() !== 0;
  const subroutine = cur.u8() !== 0;
  const delaySeconds = c.version >= 2 ? cur.i32() : 0;
  const conditions: ScbCall[][] = [];
  const actions: ScbCall[] = [];
  const actionsFalse: ScbCall[] = [];
  for (const child of children(cur)) {
    switch (child.name) {
      case 'OrCondition': {
        const ands: ScbCall[] = [];
        for (const cond of children(child.cur)) {
          if (cond.name !== 'Condition') child.cur.fail(`unexpected chunk '${cond.name}' inside an OrCondition`);
          ands.push(readCall(cond, 4));
        }
        conditions.push(ands);
        break;
      }
      case 'ScriptAction': actions.push(readCall(child, 2)); break;
      case 'ScriptActionFalse': actionsFalse.push(readCall(child, 2)); break;
      default: cur.fail(`unexpected chunk '${child.name}' inside script '${name}'`);
    }
  }
  return { name, comment, conditionComment, actionComment, active, oneShot, easy, normal, hard, subroutine, delaySeconds, conditions, actions, actionsFalse };
}

function readGroup(c: Child): ScbGroup {
  const cur = c.cur;
  const name = cur.ascii();
  const active = cur.u8() !== 0;
  const subroutine = c.version >= 2 ? cur.u8() !== 0 : false;
  const scripts: ScbScript[] = [];
  for (const child of children(cur)) {
    if (child.name !== 'Script') cur.fail(`unexpected chunk '${child.name}' inside group '${name}'`);
    scripts.push(readScript(child));
  }
  return { name, active, subroutine, scripts };
}

function readList(c: Child): ScbScriptList {
  const scripts: ScbScript[] = [];
  const groups: ScbGroup[] = [];
  for (const child of children(c.cur)) {
    if (child.name === 'Script') scripts.push(readScript(child));
    else if (child.name === 'ScriptGroup') groups.push(readGroup(child));
    else c.cur.fail(`unexpected chunk '${child.name}' inside a ScriptList`);
  }
  return { scripts, groups };
}

/** Reads a `.scb` file (EA-compressed or not). */
export async function parseScb(bytes: Uint8Array): Promise<ScbFile> {
  const { data } = await decompressEa(bytes);
  const { toc, start } = readToc(data);
  const top = children(new ChunkCursor(data, start, data.length, toc, 'script file'));
  const result: ScbFile = { playerNames: [], lists: [], teams: [], chunks: [] };
  const info: ScbChunkInfo[] = [];
  for (const c of top) {
    info.push({ name: c.name, version: c.version, size: c.cur.end - c.cur.pos });
    switch (c.name) {
      case 'ScriptsPlayers': {
        // ParsePlayersDataChunk: version 2 starts with a flag saying each name is followed by a dict
        const hasDicts = c.version >= 2 ? c.cur.i32() !== 0 : false;
        const n = c.cur.i32();
        if (n < 0 || n > 1 << 16) c.cur.fail(`implausible player count ${n}`);
        for (let i = 0; i < n; i++) {
          result.playerNames.push(c.cur.ascii());
          if (hasDicts) c.cur.dict();
        }
        c.cur.assertConsumed();
        break;
      }
      case 'PlayerScriptsList':
        for (const child of children(c.cur)) {
          if (child.name !== 'ScriptList') c.cur.fail(`unexpected chunk '${child.name}' inside PlayerScriptsList`);
          result.lists.push(readList(child));
        }
        break;
      case 'ScriptTeams':
        while (c.cur.remaining > 0) result.teams.push(c.cur.dict());
        break;
      default:
        break; // ObjectsList, PolygonTriggers, WaypointsList and the rest: header only
    }
  }
  result.chunks = info;
  if (result.lists.length !== result.playerNames.length) {
    throw new MapFormatError(`${result.lists.length} script lists but ${result.playerNames.length} player names`, 0);
  }
  return result;
}

/**
 * The script lists of a `.map` file. A map keeps its `PlayerScriptsList` inside the `SidesList` chunk, after the sides' own data, so the chunk is found by its name-table id: a header whose
 * version and size fit the file and whose first child is a `ScriptList`. Used for the shell map's scripts (the shell music program). Lists come in side order; names are not read.
 */
export async function parseMapScriptLists(bytes: Uint8Array): Promise<ScbScriptList[]> {
  const { data } = await decompressEa(bytes);
  const { toc, start } = readToc(data);
  let listsId = -1;
  let listId = -1;
  for (const [id, name] of toc) {
    if (name === 'PlayerScriptsList') listsId = id;
    else if (name === 'ScriptList') listId = id;
  }
  if (listsId < 0 || listId < 0) return [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let p = start; p + CHUNK_HEADER_BYTES * 2 <= data.length; p++) {
    if (view.getUint32(p, true) !== listsId) continue;
    const size = view.getInt32(p + 6, true);
    if (size <= CHUNK_HEADER_BYTES || p + CHUNK_HEADER_BYTES + size > data.length) continue;
    if (view.getUint32(p + CHUNK_HEADER_BYTES, true) !== listId) continue;
    const version = view.getUint16(p + 4, true);
    const cur = new ChunkCursor(data, p + CHUNK_HEADER_BYTES, p + CHUNK_HEADER_BYTES + size, toc, `chunk 'PlayerScriptsList' (v${version})`);
    const lists: ScbScriptList[] = [];
    for (const child of children(cur)) {
      if (child.name !== 'ScriptList') cur.fail(`unexpected chunk '${child.name}' inside PlayerScriptsList`);
      lists.push(readList(child));
    }
    return lists;
  }
  return [];
}
