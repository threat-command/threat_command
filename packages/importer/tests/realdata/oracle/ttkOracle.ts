// An INDEPENDENT time-to-kill oracle (plan 10.4). It reads the raw INI with `parseIni` (through iniOracle's own raw
// reader for the numbers it already covers) and nothing from `rules/`, the importer mappers or `@threat-command/sim`. Three rules:
//   shots to kill  = ceil(HP / (primary damage * armour coefficient))       primary radius only, regular veterancy
//   fire schedule  = shot i at t_i: after each shot wait the delay, after the LAST shot of a clip wait the reload instead
//   ticks to kill  = t_(shots-1), the tick the killing shot leaves the barrel (flight time is added by the caller's tolerance)
// Durations convert like the original: ceilf(ms * 0.03f) with float32 arithmetic.
import { decodeIniText, parseIni } from '@threat-command/formats';
import type { IniBlock, IniField, Vfs } from '@threat-command/formats';
import { engineDamageName, lastField, readOracle } from './iniOracle';
import type { Oracle } from './iniOracle';

const lc = (s: string): string => s.toLowerCase();
const f32 = Math.fround;
export const msToFrames = (ms: number): number => Math.ceil(f32(ms * f32(0.03)));

interface RawObject { block: IniBlock; parent: string | null }

export interface TtkObject {
  name: string;
  hp: number;
  bodyType: string;
  kinds: ReadonlySet<string>;
  primaryWeapon: string | null;
  armor: string | null;
}

export interface TtkWeapon {
  name: string;
  damageType: string;
  scatterRadius: number;
  projectileObject: string | null;
  antiGround: boolean;
  /** `DelayBetweenShots Min:a Max:b` with a != b draws random delays: no exact schedule. */
  randomDelay: boolean;
}

export interface TtkOracle {
  base: Oracle;
  objects: Map<string, TtkObject>;
  weapons: Map<string, TtkWeapon>;
}

async function docs(vfs: Vfs, prefixOrFile: string): Promise<IniBlock[]> {
  const out: IniBlock[] = [];
  const keys = vfs.list(prefixOrFile).map((f) => f.key).filter((k) => k.endsWith('.ini')).sort();
  for (const k of keys) out.push(...parseIni(decodeIniText(await vfs.read(k)), k).blocks);
  return out;
}

const subBlocks = (b: IniBlock, type: string): IniBlock[] =>
  b.entries.filter((e): e is IniBlock => e.kind === 'block' && lc(e.type) === lc(type));
const fieldsOf = (b: IniBlock, key: string): IniField[] =>
  b.entries.filter((e): e is IniField => e.kind === 'field' && lc(e.key) === lc(key));

export async function readTtkOracle(vfs: Vfs): Promise<TtkOracle> {
  const base = await readOracle(vfs);

  const raw = new Map<string, RawObject>();
  for (const f of ['data/ini/default/object.ini', 'data/ini/object/', 'data/ini/crate.ini']) {
    for (const b of await docs(vfs, f)) {
      const t = lc(b.type);
      if (t === 'object') raw.set(b.args[0]!, { block: b, parent: null });
      else if (t === 'objectreskin') raw.set(b.args[0]!, { block: b, parent: b.args[1]! });
    }
  }
  const def = raw.get('DefaultThingTemplate')!;

  /** the default set: no Conditions field, or `Conditions = None`; own blocks first, then the parent's */
  const isDefault = (b: IniBlock): boolean => fieldsOf(b, 'Conditions').every((f) => f.values.every((v) => lc(v) === 'none'));
  const defaultSet = (name: string, type: string): IniBlock | undefined => {
    const o = raw.get(name)!;
    for (const b of subBlocks(o.block, type)) if (isDefault(b)) return b;
    if (o.parent !== null && raw.has(o.parent)) return defaultSet(o.parent, type);
    return undefined;
  };
  const kindOf = (name: string): Set<string> => {
    const o = raw.get(name)!;
    const own = fieldsOf(o.block, 'KindOf');
    if (own.length > 0) {
      const set = new Set<string>();
      for (const f of own) for (const v of f.values) set.add(v.replace(/^\+/, '').toUpperCase());
      return set;
    }
    return o.parent !== null && raw.has(o.parent) ? kindOf(o.parent) : new Set(fieldsOf(def.block, 'KindOf').flatMap((f) => f.values.map((v) => v.toUpperCase())));
  };

  const objects = new Map<string, TtkObject>();
  for (const [name] of raw) {
    if (name === 'DefaultThingTemplate') continue;
    const o = base.objects.get(name);
    if (o === undefined) continue;
    const ws = defaultSet(name, 'WeaponSet');
    const primary = ws === undefined ? undefined : fieldsOf(ws, 'Weapon').find((f) => lc(f.values[0] ?? '') === 'primary');
    const as = defaultSet(name, 'ArmorSet');
    const armor = as === undefined ? undefined : fieldsOf(as, 'Armor').at(-1);
    objects.set(name, {
      name, hp: o.maxHealth, bodyType: o.bodyType, kinds: kindOf(name),
      primaryWeapon: primary?.values[1] ?? null, armor: armor?.values[0] ?? null,
    });
  }

  const weapons = new Map<string, TtkWeapon>();
  for (const b of await docs(vfs, 'data/ini/weapon.ini')) {
    if (lc(b.type) !== 'weapon') continue;
    const d = lastField(b, 'DelayBetweenShots');
    const toks = d?.values ?? [];
    const range = lc(toks[0] ?? '').startsWith('min:');
    const mn = range ? parseInt((toks[0] as string).slice(4), 10) : 0;
    const mxTok = toks.find((t) => lc(t).startsWith('max:'));
    const mx = mxTok === undefined ? mn : parseInt(mxTok.slice(4), 10);
    const anti = lastField(b, 'AntiGround')?.values[0];
    weapons.set(b.args[0]!, {
      name: b.args[0]!,
      damageType: lastField(b, 'DamageType')?.values[0] ?? 'EXPLOSION', // WeaponTemplate constructor default
      scatterRadius: parseFloat(lastField(b, 'ScatterRadius')?.values[0] ?? '0'),
      projectileObject: lastField(b, 'ProjectileObject')?.values[0] ?? null,
      antiGround: anti === undefined ? true : lc(anti) !== 'no',
      randomDelay: range && mn !== mx,
    });
  }
  return { base, objects, weapons };
}

export interface TtkRow {
  shots: number;
  /** tick (relative to the first shot) at which the killing shot is fired */
  killShotTick: number;
  perShot: number;
}

/** Shots and schedule for one attacker weapon against one victim; null when it cannot be computed exactly. */
export function ttkRow(o: TtkOracle, attacker: TtkObject, victim: TtkObject): TtkRow | null {
  if (attacker.primaryWeapon === null || victim.armor === null) return null;
  const w = o.base.weapons.get(attacker.primaryWeapon);
  const wx = o.weapons.get(attacker.primaryWeapon);
  const armor = o.base.armors.get(victim.armor);
  if (w === undefined || wx === undefined || armor === undefined || w.primary <= 0) return null;
  if (wx.randomDelay || wx.scatterRadius > 0 || !wx.antiGround) return null;
  const typeName = engineDamageName(wx.damageType.toUpperCase());
  if (typeName === 'unresistable' || typeName.startsWith('subdual')) return null;
  const coef = (armor[typeName] ?? 100) / 100;
  const perShot = w.primary * coef;
  if (!(perShot > 0)) return null;
  const shots = Math.ceil(victim.hp / perShot);
  const delay = msToFrames(w.delayMin);
  const reload = msToFrames(w.clipReloadMs);
  let t = 0;
  let killShotTick = 0;
  for (let i = 0; i < shots; i++) {
    killShotTick = t;
    t += w.clipSize > 0 && (i + 1) % w.clipSize === 0 ? reload : delay;
  }
  return { shots, killShotTick, perShot };
}
