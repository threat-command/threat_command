// An INDEPENDENT second reading of the skirmish AI inputs (plan 7.3 item 7, WP-C acceptance 2): `SkirmishScripts.scb` walked with its own small DataChunk reader
// written from EA's `Scripts.cpp` / `SidesList.cpp` / `DataChunk.cpp` (only `decompressEa` is shared, for the optional file compression), and `AIData.ini` parsed with
// `parseIni`. It shares nothing with `parseScb`, the script compiler (`rules/map/skirmishAi`) or the mappers. It keeps RAW values (EA kind names, parameter type ids,
// strings and numbers as stored), so the test states, by hand, what the compiled form of each must be.
import { decompressEa, decodeIniText, parseIni, ZERO_HOUR_INI_SYNTAX } from '@threat-command/formats';
import type { IniBlock, IniField, Vfs } from '@threat-command/formats';

/** A parameter as stored: its type id and either the coordinate triple or the (int, real, string) triple. */
export interface OracleParam { type: number; int: number; real: number; string: string; coord?: [number, number, number] }
export interface OracleCall { kind: string; params: OracleParam[] }
export interface OracleScript {
  name: string; group: string; active: boolean; oneShot: boolean; easy: boolean; normal: boolean; hard: boolean; subroutine: boolean; delay: number;
  or: OracleCall[][]; then: OracleCall[]; otherwise: OracleCall[];
}
export interface OracleList { player: string; scripts: OracleScript[]; groups: { name: string; active: boolean; subroutine: boolean; scripts: number }[] }
export type OracleDict = Map<string, string | number | boolean>;
export interface OracleScb { players: string[]; lists: Map<string, OracleList>; teams: OracleDict[]; chunkNames: string[] }

class Cur {
  readonly dv: DataView;
  constructor(readonly b: Uint8Array, public p: number, readonly end: number) { this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8(): number { return this.dv.getUint8(this.p++); }
  u16(): number { const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  i32(): number { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  u32(): number { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  f32(): number { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
  str(): string { const n = this.u16(); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.b[this.p + i]!); this.p += n; return s; }
}

interface Chunk { name: string; version: number; cur: Cur }

export async function readScbOracle(file: Uint8Array): Promise<OracleScb> {
  const { data } = await decompressEa(file);
  if (String.fromCharCode(data[0]!, data[1]!, data[2]!, data[3]!) !== 'CkMp') throw new Error('not a chunk file');
  const head = new Cur(data, 4, data.length);
  const names = new Map<number, string>();
  const count = head.i32();
  for (let i = 0; i < count; i++) {
    const len = head.u8();
    let s = '';
    for (let k = 0; k < len; k++) s += String.fromCharCode(data[head.p + k]!);
    head.p += len;
    names.set(head.u32(), s);
  }
  const children = (c: Cur): Chunk[] => {
    const out: Chunk[] = [];
    while (c.p < c.end) {
      const id = c.u32();
      const version = c.dv.getUint16(c.p, true);
      c.p += 2;
      const size = c.i32();
      out.push({ name: names.get(id) ?? `?${id}`, version, cur: new Cur(data, c.p, c.p + size) });
      c.p += size;
    }
    if (c.p !== c.end) throw new Error('chunk walk did not end on the boundary');
    return out;
  };
  const readParam = (c: Cur): OracleParam => {
    const type = c.i32();
    if (type === 16) return { type, int: 0, real: 0, string: '', coord: [c.f32(), c.f32(), c.f32()] };
    return { type, int: c.i32(), real: c.f32(), string: c.str() };
  };
  const readCall = (k: Chunk, keyVersion: number): OracleCall => {
    const c = k.cur;
    c.i32(); // the writer's enum id
    let kind = '';
    if (k.version >= keyVersion) kind = names.get(c.i32() >> 8) ?? '?';
    const n = c.i32();
    const params: OracleParam[] = [];
    for (let i = 0; i < n; i++) params.push(readParam(c));
    if (c.p !== c.end) throw new Error('call chunk not consumed');
    return { kind, params };
  };
  const readScript = (k: Chunk, group: string): OracleScript => {
    const c = k.cur;
    const name = c.str();
    c.str(); c.str(); c.str();
    const flags = [c.u8(), c.u8(), c.u8(), c.u8(), c.u8(), c.u8()].map((x) => x !== 0);
    const delay = k.version >= 2 ? c.i32() : 0;
    const s: OracleScript = { name, group, active: flags[0]!, oneShot: flags[1]!, easy: flags[2]!, normal: flags[3]!, hard: flags[4]!, subroutine: flags[5]!, delay, or: [], then: [], otherwise: [] };
    for (const ch of children(c)) {
      if (ch.name === 'OrCondition') s.or.push(children(ch.cur).map((x) => readCall(x, 4)));
      else if (ch.name === 'ScriptAction') s.then.push(readCall(ch, 2));
      else if (ch.name === 'ScriptActionFalse') s.otherwise.push(readCall(ch, 2));
      else throw new Error(`unexpected ${ch.name} in a script`);
    }
    return s;
  };
  const readDict = (c: Cur): OracleDict => {
    const out: OracleDict = new Map();
    const n = c.u16();
    for (let i = 0; i < n; i++) {
      const ks = c.i32();
      const key = names.get(ks >> 8) ?? '?';
      const type = ks & 255;
      if (type === 0) out.set(key, c.u8() !== 0);
      else if (type === 1) out.set(key, c.i32());
      else if (type === 2) out.set(key, c.f32());
      else if (type === 3) out.set(key, c.str());
      else { const len = c.u16(); let s = ''; for (let k = 0; k < len; k++) { s += String.fromCharCode(c.dv.getUint16(c.p, true)); c.p += 2; } out.set(key, s); }
    }
    return out;
  };

  const res: OracleScb = { players: [], lists: new Map(), teams: [], chunkNames: [] };
  const top = children(new Cur(data, head.p, data.length));
  const listChunks: Chunk[] = [];
  for (const t of top) {
    res.chunkNames.push(t.name);
    if (t.name === 'ScriptsPlayers') {
      const hasDicts = t.version >= 2 ? t.cur.i32() !== 0 : false;
      const n = t.cur.i32();
      for (let i = 0; i < n; i++) { res.players.push(t.cur.str()); if (hasDicts) readDict(t.cur); }
    } else if (t.name === 'PlayerScriptsList') listChunks.push(...children(t.cur));
    else if (t.name === 'ScriptTeams') while (t.cur.p < t.cur.end) res.teams.push(readDict(t.cur));
  }
  listChunks.forEach((lc, i) => {
    const player = res.players[i] ?? `#${i}`;
    const list: OracleList = { player, scripts: [], groups: [] };
    for (const ch of children(lc.cur)) {
      if (ch.name === 'Script') list.scripts.push(readScript(ch, ''));
      else if (ch.name === 'ScriptGroup') {
        const c = ch.cur;
        const gname = c.str();
        const active = c.u8() !== 0;
        const subroutine = ch.version >= 2 ? c.u8() !== 0 : false;
        let n = 0;
        for (const s of children(c)) { list.scripts.push(readScript(s, gname)); n++; }
        list.groups.push({ name: gname, active, subroutine, scripts: n });
      }
    }
    res.lists.set(player, list);
  });
  return res;
}

// ── AIData.ini ────────────────────────────────────────────────────────────────────

const lc = (s: string): string => s.toLowerCase();
const AIDATA_SYNTAX = { ...ZERO_HOUR_INI_SYNTAX, openersWithArgs: new Set([...ZERO_HOUR_INI_SYNTAX.openersWithArgs, 'sideinfo', 'skirmishbuildlist', 'structure']) };

export interface OracleStructure { template: string; x: number; y: number; angle: number; rebuilds: number; initiallyBuilt: boolean; automatic: boolean }
export interface OracleAiData {
  globals: Map<string, string>;
  sides: Map<string, { gatherers: [number, number, number]; defense: string | undefined; skillSets: string[][] }>;
  buildLists: Map<string, OracleStructure[]>;
}

function lastField(b: IniBlock, key: string): IniField | undefined {
  for (let i = b.entries.length - 1; i >= 0; i--) {
    const e = b.entries[i]!;
    if (e.kind === 'field' && lc(e.key) === lc(key)) return e;
  }
  return undefined;
}

export async function readAiDataOracle(vfs: Vfs): Promise<OracleAiData> {
  const out: OracleAiData = { globals: new Map(), sides: new Map(), buildLists: new Map() };
  for (const path of ['data/ini/default/aidata.ini', 'data/ini/aidata.ini']) {
    if (!vfs.get(path)) continue;
    const doc = parseIni(decodeIniText(await vfs.read(path)), path, AIDATA_SYNTAX);
    for (const b of doc.blocks) {
      if (lc(b.type) !== 'aidata') continue;
      for (const e of b.entries) {
        if (e.kind === 'field') out.globals.set(lc(e.key), e.values[0] ?? '');
        else if (lc(e.type) === 'sideinfo') {
          const side = e.args[0]!;
          const num = (k: string): number => parseInt(lastField(e, k)?.values[0] ?? '0', 10);
          const sets: string[][] = [];
          for (let i = 1; i <= 5; i++) {
            for (const sb of e.entries) {
              if (sb.kind !== 'block' || lc(sb.type) !== `skillset${i}`) continue;
              sets.push(sb.entries.filter((x): x is IniField => x.kind === 'field' && lc(x.key) === 'science').map((x) => x.values[0]!));
            }
          }
          out.sides.set(lc(side), { gatherers: [num('ResourceGatherersEasy'), num('ResourceGatherersNormal'), num('ResourceGatherersHard')], defense: lastField(e, 'BaseDefenseStructure1')?.values[0], skillSets: sets });
        } else if (lc(e.type) === 'skirmishbuildlist') {
          const list: OracleStructure[] = [];
          for (const st of e.entries) {
            if (st.kind !== 'block' || lc(st.type) !== 'structure') continue;
            const loc = lastField(st, 'Location')?.values ?? [];
            const coord = (axis: string): number => parseFloat((loc.find((t) => t.toUpperCase().startsWith(`${axis}:`)) ?? `${axis}:0`).slice(2));
            list.push({
              template: st.args[0]!, x: coord('X'), y: coord('Y'), angle: parseFloat(lastField(st, 'Angle')?.values[0] ?? '0'),
              rebuilds: parseInt(lastField(st, 'Rebuilds')?.values[0] ?? '0', 10),
              initiallyBuilt: lc(lastField(st, 'InitiallyBuilt')?.values[0] ?? 'no') === 'yes',
              automatic: lc(lastField(st, 'AutomaticallyBuild')?.values[0] ?? 'yes') === 'yes',
            });
          }
          if (!out.buildLists.has(lc(e.args[0]!))) out.buildLists.set(lc(e.args[0]!), list);
        }
      }
    }
  }
  return out;
}
