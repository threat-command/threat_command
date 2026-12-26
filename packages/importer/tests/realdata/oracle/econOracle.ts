// An INDEPENDENT second reading of the Milestone 5 values (plan section 7 item 7). Like iniOracle.ts it shares nothing with
// `rules/source`, `rules/map` or the name tables: raw INI through `parseIni`, W3D through `readW3d`, tokens through
// parseInt / parseFloat and an own `%` strip. Hand-coded rules:
//   1. the last occurrence of a key in a block wins (lastField, from iniOracle);
//   2. an object key absent from an object comes from its reskin parent, else from DefaultThingTemplate;
//   3. a module is read from the block of the object that DECLARES it (reskins and the default template are skipped, so the
//      comparison never depends on module inheritance), and keys the INI does not state take the constructor value written in the
//      EA source, cited next to each reader.
// Dock bones are composed from the hierarchy's pivots with an own quaternion routine (the importer's matrix code is not used).
import { decodeIniText, parseIni, readW3d } from '@threat-command/formats';
import type { IniBlock, IniField, Vfs, W3dHierarchy } from '@threat-command/formats';
import { lastField } from './iniOracle';

const lc = (s: string): string => s.toLowerCase();
export const real = (f: IniField | undefined, def: number): number => (f && f.values.length > 0 ? parseFloat(f.values[0]!.replace('%', '')) : def);
export const int = (f: IniField | undefined, def: number): number => (f && f.values.length > 0 ? parseInt(f.values[0]!, 10) : def);
export const yes = (f: IniField | undefined, def: boolean): boolean => (f && f.values.length > 0 ? lc(f.values[0]!) === 'yes' : def);
export const word = (f: IniField | undefined): string | undefined => f?.values[0];

async function blocksOf(vfs: Vfs, path: string): Promise<IniBlock[]> {
  const keys = vfs.list(path).map((f) => f.key).filter((k) => k.endsWith('.ini')).sort();
  const out: IniBlock[] = [];
  for (const k of keys) out.push(...parseIni(decodeIniText(await vfs.read(k)), k).blocks);
  return out;
}

export interface OracleRank { level: number; skillPointsNeeded: number; sciences: string[]; purchasePoints: number }
export interface OracleCrate {
  name: string; creationChance: number; veterancy: string | null; killedBy: string[]; killerScience: string | null; owned: boolean;
  objects: { name: string; weight: number }[];
}
export interface OracleModule { type: string; tag: string; block: IniBlock }
export interface OracleObj {
  name: string;
  reskin: boolean;
  block: IniBlock;
  /** rule 2 */
  key(k: string): IniField | undefined;
  /** rule 3: the Behavior / Body / Draw / ClientUpdate blocks this object's own block declares, in order */
  modules(): OracleModule[];
}

export interface EconOracle {
  /** the GameData keys, last occurrence over Default/GameData.ini then GameData.ini */
  gameData: Map<string, IniField>;
  ranks: OracleRank[];
  crates: Map<string, OracleCrate>;
  objects: Map<string, OracleObj>;
}

export async function readEconOracle(vfs: Vfs): Promise<EconOracle> {
  const gameData = new Map<string, IniField>();
  for (const path of ['data/ini/default/gamedata.ini', 'data/ini/gamedata.ini']) {
    for (const b of await blocksOf(vfs, path)) {
      if (lc(b.type) !== 'gamedata') continue;
      for (const e of b.entries) if (e.kind === 'field') gameData.set(lc(e.key), e);
    }
  }

  const ranks: OracleRank[] = [];
  for (const b of await blocksOf(vfs, 'data/ini/rank.ini')) {
    if (lc(b.type) !== 'rank') continue;
    const sciences = lastField(b, 'SciencesGranted')?.values ?? [];
    ranks.push({ level: parseInt(b.args[0]!, 10), skillPointsNeeded: int(lastField(b, 'SkillPointsNeeded'), 0), sciences: [...sciences], purchasePoints: int(lastField(b, 'SciencePurchasePointsGranted'), 0) });
  }

  const crates = new Map<string, OracleCrate>();
  const rawObjects = new Map<string, { block: IniBlock; parent: string | null }>();
  for (const path of ['data/ini/default/object.ini', 'data/ini/object/', 'data/ini/default/crate.ini', 'data/ini/crate.ini']) {
    for (const b of await blocksOf(vfs, path)) {
      const t = lc(b.type);
      if (t === 'object') rawObjects.set(b.args[0]!, { block: b, parent: null });
      else if (t === 'objectreskin') rawObjects.set(b.args[0]!, { block: b, parent: b.args[1]! });
      else if (t === 'cratedata') {
        // CrateSystem.cpp: CrateObject lines append; KilledByType is a KindOf list (a plain list replaces)
        const objects: OracleCrate['objects'] = [];
        for (const e of b.entries) if (e.kind === 'field' && lc(e.key) === 'crateobject') objects.push({ name: e.values[0]!, weight: parseFloat(e.values[1]!) });
        const killed = lastField(b, 'KilledByType');
        const vet = word(lastField(b, 'VeterancyLevel'));
        crates.set(b.args[0]!, {
          name: b.args[0]!, creationChance: real(lastField(b, 'CreationChance'), 0), veterancy: vet === undefined ? null : lc(vet),
          killedBy: (killed?.values ?? []).map(lc), killerScience: word(lastField(b, 'KillerScience')) ?? null, owned: yes(lastField(b, 'OwnedByMaker'), false), objects,
        });
      }
    }
  }
  const def = rawObjects.get('DefaultThingTemplate');
  if (!def) throw new Error('econ oracle: DefaultThingTemplate not found');
  rawObjects.delete('DefaultThingTemplate');

  const objects = new Map<string, OracleObj>();
  const keyOf = (name: string, k: string): IniField | undefined => {
    const o = rawObjects.get(name)!;
    return lastField(o.block, k) ?? (o.parent !== null ? keyOf(o.parent, k) : lastField(def.block, k));
  };
  for (const [name, o] of rawObjects) {
    objects.set(name, {
      name,
      reskin: o.parent !== null,
      block: o.block,
      key: (k) => keyOf(name, k),
      modules: () => o.block.entries
        .filter((e): e is IniBlock => e.kind === 'block' && ['behavior', 'body', 'draw', 'clientupdate'].includes(lc(e.type)))
        .map((e) => ({ type: e.args[0]!, tag: e.args[1]!, block: e })),
    });
  }
  return { gameData, ranks, crates, objects };
}

// ── dock bones ────────────────────────────────────────────────────────────────────

/** The model name a Draw module shows at rest: DefaultConditionState's `Model`, else the first ConditionState's. */
export function restModel(draw: OracleModule): string | undefined {
  const states = draw.block.entries.filter((e): e is IniBlock => e.kind === 'block' && /conditionstate/i.test(e.type));
  const def = states.find((s) => lc(s.type) === 'defaultconditionstate') ?? states[0];
  const m = word(lastField(def, 'Model'));
  return m === undefined || lc(m) === 'none' ? undefined : lc(m);
}

type Quat = [number, number, number, number];
const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
function rotate(q: Quat, v: [number, number, number]): [number, number, number] {
  // v' = v + 2w(q x v) + 2 q x (q x v)
  const [x, y, z, w] = q;
  const cx = y * v[2] - z * v[1];
  const cy = z * v[0] - x * v[2];
  const cz = x * v[1] - y * v[0];
  return [v[0] + 2 * (w * cx + y * cz - z * cy), v[1] + 2 * (w * cy + z * cx - x * cz), v[2] + 2 * (w * cz + x * cy - y * cx)];
}

/** Pivot name (lower case) to its position in the model's space at the bind pose, by walking the parent chain. */
export function pivotPositions(h: W3dHierarchy): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  const world = (i: number, depth = 0): { p: [number, number, number]; q: Quat } => {
    const pv = h.pivots[i]!;
    const local = { p: [pv.translation[0], pv.translation[1], pv.translation[2]] as [number, number, number], q: [pv.rotation[0], pv.rotation[1], pv.rotation[2], pv.rotation[3]] as Quat };
    if (pv.parent < 0 || pv.parent >= h.pivots.length || depth > h.pivots.length) return local;
    const parent = world(pv.parent, depth + 1);
    const r = rotate(parent.q, local.p);
    return { p: [parent.p[0] + r[0], parent.p[1] + r[1], parent.p[2] + r[2]], q: qmul(parent.q, local.q) };
  };
  h.pivots.forEach((pv, i) => {
    if (!out.has(lc(pv.name))) out.set(lc(pv.name), world(i).p);
  });
  return out;
}

/** Bones of a model by name, from `art/w3d/<model>.w3d` (the localized folder first), or undefined when it has no file or no hierarchy. */
export async function modelBones(vfs: Vfs, model: string): Promise<Map<string, [number, number, number]> | undefined> {
  const find = (name: string): string | undefined => ['data/english/art/w3d/', 'art/w3d/'].map((d) => `${d}${name}.w3d`).find((k) => vfs.get(k));
  const key = find(model);
  if (!key) return undefined;
  const file = readW3d(await vfs.read(key), key);
  const hlod = file.hlods.find((x) => lc(x.name) === model) ?? file.hlods[0];
  if (!hlod || hlod.hierarchyName === '') return undefined;
  const hname = lc(hlod.hierarchyName);
  let h = file.hierarchies.find((x) => lc(x.name) === hname);
  if (!h) {
    const other = find(hname);
    if (other) h = readW3d(await vfs.read(other), other).hierarchies.find((x) => lc(x.name) === hname);
  }
  return h ? pivotPositions(h) : undefined;
}
