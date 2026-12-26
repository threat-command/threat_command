// Test-only writer for the `.scb` container: the inverse of `parseScb`, so tests build scripts from synthetic data. Not exported from the
// package index. Synthetic data only: nothing here comes from the game.
import type { RawDict } from '../map/types';
import type { ScbCall, ScbFile, ScbGroup, ScbParam, ScbScript, ScbScriptList } from './types';

export interface ScbBuildVersions {
  /** Chunk versions; the stock ones are script 2, group 2, condition 4, action 2, ScriptsPlayers 2. */
  script?: number;
  group?: number;
  condition?: number;
  action?: number;
  players?: number;
}

class Out {
  private bytes = new Uint8Array(256);
  length = 0;
  private ensure(n: number): void {
    if (this.length + n <= this.bytes.length) return;
    let cap = this.bytes.length;
    while (cap < this.length + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }
  private view(n: number): DataView {
    this.ensure(n);
    return new DataView(this.bytes.buffer, this.length, n);
  }
  u8(v: number): void { this.view(1).setUint8(0, v); this.length += 1; }
  u16(v: number): void { this.view(2).setUint16(0, v, true); this.length += 2; }
  i32(v: number): void { this.view(4).setInt32(0, v | 0, true); this.length += 4; }
  u32(v: number): void { this.view(4).setUint32(0, v >>> 0, true); this.length += 4; }
  f32(v: number): void { this.view(4).setFloat32(0, v, true); this.length += 4; }
  patchI32(at: number, v: number): void { new DataView(this.bytes.buffer).setInt32(at, v, true); }
  finish(): Uint8Array { return this.bytes.slice(0, this.length); }
}

class Writer {
  readonly buf = new Out();
  readonly names = new Map<string, number>();
  private readonly open: number[] = [];

  id(name: string): number {
    let id = this.names.get(name);
    if (id === undefined) {
      id = this.names.size + 1;
      this.names.set(name, id);
    }
    return id;
  }
  begin(name: string, version: number): void {
    this.buf.u32(this.id(name));
    this.buf.u16(version);
    this.open.push(this.buf.length);
    this.buf.i32(0);
  }
  end(): void {
    const at = this.open.pop()!;
    this.buf.patchI32(at, this.buf.length - at - 4);
  }
  ascii(s: string): void {
    this.buf.u16(s.length);
    for (let i = 0; i < s.length; i++) this.buf.u8(s.charCodeAt(i) & 0xff);
  }
  unicode(s: string): void {
    this.buf.u16(s.length);
    for (let i = 0; i < s.length; i++) this.buf.u16(s.charCodeAt(i));
  }
  /** A name key as `writeNameKey` stores it: (name id << 8) | the ascii dict type. */
  nameKey(name: string): void {
    this.buf.i32((this.id(name) << 8) | 3);
  }
  dict(d: RawDict): void {
    this.buf.u16(d.length);
    for (const [key, v] of d) {
      const type = { bool: 0, int: 1, real: 2, ascii: 3, unicode: 4 }[v.type];
      this.buf.i32((this.id(key) << 8) | type);
      switch (v.type) {
        case 'bool': this.buf.u8(v.value ? 1 : 0); break;
        case 'int': this.buf.i32(v.value); break;
        case 'real': this.buf.f32(v.value); break;
        case 'ascii': this.ascii(v.value); break;
        case 'unicode': this.unicode(v.value); break;
      }
    }
  }
}

function param(w: Writer, p: ScbParam): void {
  w.buf.i32(p.type);
  if (p.coord) {
    for (const c of p.coord) w.buf.f32(c);
  } else {
    w.buf.i32(p.int);
    w.buf.f32(p.real);
    w.ascii(p.string);
  }
}

function call(w: Writer, chunk: string, version: number, nameKeyVersion: number, c: ScbCall): void {
  w.begin(chunk, version);
  w.buf.i32(c.typeId);
  if (version >= nameKeyVersion) w.nameKey(c.kind);
  w.buf.i32(c.params.length);
  for (const p of c.params) param(w, p);
  w.end();
}

function script(w: Writer, s: ScbScript, v: Required<ScbBuildVersions>): void {
  w.begin('Script', v.script);
  w.ascii(s.name);
  w.ascii(s.comment);
  w.ascii(s.conditionComment);
  w.ascii(s.actionComment);
  for (const b of [s.active, s.oneShot, s.easy, s.normal, s.hard, s.subroutine]) w.buf.u8(b ? 1 : 0);
  if (v.script >= 2) w.buf.i32(s.delaySeconds);
  for (const ands of s.conditions) {
    w.begin('OrCondition', 1);
    for (const c of ands) call(w, 'Condition', v.condition, 4, c);
    w.end();
  }
  for (const a of s.actions) call(w, 'ScriptAction', v.action, 2, a);
  for (const a of s.actionsFalse) call(w, 'ScriptActionFalse', v.action, 2, a);
  w.end();
}

function group(w: Writer, g: ScbGroup, v: Required<ScbBuildVersions>): void {
  w.begin('ScriptGroup', v.group);
  w.ascii(g.name);
  w.buf.u8(g.active ? 1 : 0);
  if (v.group >= 2) w.buf.u8(g.subroutine ? 1 : 0);
  for (const s of g.scripts) script(w, s, v);
  w.end();
}

/** Writes a `.scb` file: the name table, then `PlayerScriptsList`, `ScriptsPlayers`, `ScriptTeams` and the three empty chunks the stock file carries. */
export function buildScb(file: Pick<ScbFile, 'playerNames' | 'lists' | 'teams'>, versions: ScbBuildVersions = {}): Uint8Array {
  const v: Required<ScbBuildVersions> = { script: 2, group: 2, condition: 4, action: 2, players: 2, ...versions };
  const w = new Writer();
  w.begin('PlayerScriptsList', 5);
  for (const l of file.lists as readonly ScbScriptList[]) {
    w.begin('ScriptList', 1);
    for (const s of l.scripts) script(w, s, v);
    for (const g of l.groups) group(w, g, v);
    w.end();
  }
  w.end();
  w.begin('ScriptsPlayers', v.players);
  if (v.players >= 2) w.buf.i32(0);
  w.buf.i32(file.playerNames.length);
  for (const n of file.playerNames) w.ascii(n);
  w.end();
  w.begin('ObjectsList', 3);
  w.end();
  w.begin('PolygonTriggers', 3);
  w.buf.i32(0);
  w.end();
  w.begin('ScriptTeams', 1);
  for (const t of file.teams) w.dict(t);
  w.end();
  w.begin('WaypointsList', 1);
  w.buf.i32(0);
  w.end();

  // the name table: 'CkMp', the count, then (u8 length, name, u32 id) per name
  const toc = new Out();
  const body = w.buf.finish();
  const names = [...w.names].sort((a, b) => a[1] - b[1]);
  const head = new Uint8Array([0x43, 0x6b, 0x4d, 0x70]);
  toc.i32(names.length);
  for (const [name, id] of names) {
    toc.u8(name.length);
    for (let i = 0; i < name.length; i++) toc.u8(name.charCodeAt(i));
    toc.u32(id);
  }
  const tocBytes = toc.finish();
  const out = new Uint8Array(head.length + tocBytes.length + body.length);
  out.set(head, 0);
  out.set(tocBytes, head.length);
  out.set(body, head.length + tocBytes.length);
  return out;
}

/** Shorthands for tests. */
export const scbParam = {
  int: (type: number, int: number): ScbParam => ({ type, typeName: '', int, real: 0, string: '', coord: null }),
  str: (type: number, string: string): ScbParam => ({ type, typeName: '', int: 0, real: 0, string, coord: null }),
  real: (type: number, real: number): ScbParam => ({ type, typeName: '', int: 0, real, string: '', coord: null }),
  coord: (type: number, x: number, y: number, z: number): ScbParam => ({ type, typeName: '', int: 0, real: 0, string: '', coord: [x, y, z] }),
};
