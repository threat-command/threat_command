// An INDEPENDENT second reading of the layer-1 values (plan section 8.2). It re-reads the raw INI with `parseIni`
// and nothing else from the importer: no `rules/source`, no `rules/map`, no name tables. Three hand-coded rules:
//   1. the last occurrence of a key in a block wins;
//   2. an object key absent from an object comes from its reskin parent, else from DefaultThingTemplate
//      (an upgrade key absent comes from DefaultUpgrade);
//   3. armour lines apply in order, and `DEFAULT` sets every damage type at that point.
// Tokens are read here with parseInt / parseFloat and an own `%` strip. A value the INI does not state takes the
// constructor default written in the EA source (cited next to each).
import { decodeIniText, parseIni } from '@threat-command/formats';
import type { IniBlock, IniField, Vfs } from '@threat-command/formats';

// ── tiny readers (deliberately not shared with the importer) ──────────────────────
const lc = (s: string): string => s.toLowerCase();

/** rule 1: the last field with this key directly inside the block */
export function lastField(block: IniBlock | undefined, key: string): IniField | undefined {
  if (!block) return undefined;
  for (let i = block.entries.length - 1; i >= 0; i--) {
    const e = block.entries[i]!;
    if (e.kind === 'field' && lc(e.key) === lc(key)) return e;
  }
  return undefined;
}
const real = (f: IniField | undefined): number | undefined => (f && f.values.length > 0 ? parseFloat(f.values[0]!) : undefined);
const int = (f: IniField | undefined): number | undefined => (f && f.values.length > 0 ? parseInt(f.values[0]!, 10) : undefined);
const percent = (token: string): number => parseFloat(token.replace('%', ''));

async function docsUnder(vfs: Vfs, prefixOrFile: string): Promise<IniBlock[]> {
  const out: IniBlock[] = [];
  const keys = vfs.list(prefixOrFile).map((f) => f.key).filter((k) => k.endsWith('.ini')).sort();
  for (const k of keys) out.push(...parseIni(decodeIniText(await vfs.read(k)), k).blocks);
  return out;
}

// ── objects ───────────────────────────────────────────────────────────────────────
export interface OracleObject {
  name: string;
  cost: number; refund: number; buildTime: number;
  vision: number; shroud: number;
  maxHealth: number; initialHealth: number;
  /** BuildCost stated for this object, here or on a parent */
  hasBuildCost: boolean;
  bodyType: string;
}

interface RawObject { block: IniBlock; parent: string | null }

// ── weapons ───────────────────────────────────────────────────────────────────────
export interface OracleWeapon {
  name: string;
  primary: number; primaryRadius: number; secondary: number; secondaryRadius: number;
  range: number; minRange: number; delayMin: number; delayMax: number;
  clipSize: number; clipReloadMs: number; projectileSpeed: number;
  hasRange: boolean;
}

// ── locomotors ────────────────────────────────────────────────────────────────────
export interface OracleLocomotor {
  name: string;
  speed: number; speedDamaged: number; acceleration: number; accelerationDamaged: number;
  turnRate: number; turnRateDamaged: number; lift: number; liftDamaged: number; minSpeed: number;
  /** stated in the INI only; EA's absent defaults (BIGNUM) are not re-derived here */
  braking: number | undefined; minTurnSpeed: number | undefined;
}

// ── armour ────────────────────────────────────────────────────────────────────────
/** DamageTypeFlags::s_bitNameList, Damage.cpp lines 42-80 (38 names). */
export const EA_DAMAGE_TYPES: readonly string[] = [
  'EXPLOSION', 'CRUSH', 'ARMOR_PIERCING', 'SMALL_ARMS', 'GATTLING', 'RADIATION', 'FLAME', 'LASER', 'SNIPER', 'POISON',
  'HEALING', 'UNRESISTABLE', 'WATER', 'DEPLOY', 'SURRENDER', 'HACK', 'KILL_PILOT', 'PENALTY', 'FALLING', 'MELEE', 'DISARM',
  'HAZARD_CLEANUP', 'PARTICLE_BEAM', 'TOPPLING', 'INFANTRY_MISSILE', 'AURORA_BOMB', 'LAND_MINE', 'JET_MISSILES',
  'STEALTHJET_MISSILES', 'MOLOTOV_COCKTAIL', 'COMANCHE_VULCAN', 'SUBDUAL_MISSILE', 'SUBDUAL_VEHICLE', 'SUBDUAL_BUILDING',
  'SUBDUAL_UNRESISTABLE', 'MICROWAVE', 'KILL_GARRISONED', 'STATUS',
];
/** "SMALL_ARMS" -> "smallArms"; the one irregular name keeps its inner capital. */
export function engineDamageName(ea: string): string {
  if (ea === 'STEALTHJET_MISSILES') return 'stealthJetMissiles';
  const parts = ea.toLowerCase().split('_');
  return parts[0]! + parts.slice(1).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

export interface OracleUpgrade { name: string; cost: number; buildTime: number }

export interface Oracle {
  objects: Map<string, OracleObject>;
  weapons: Map<string, OracleWeapon>;
  locomotors: Map<string, OracleLocomotor>;
  armors: Map<string, Record<string, number>>;
  upgrades: Map<string, OracleUpgrade>;
}

export async function readOracle(vfs: Vfs): Promise<Oracle> {
  return {
    objects: await readObjects(vfs),
    weapons: await readWeapons(vfs),
    locomotors: await readLocomotors(vfs),
    armors: await readArmors(vfs),
    upgrades: await readUpgrades(vfs),
  };
}

async function readObjects(vfs: Vfs): Promise<Map<string, OracleObject>> {
  const raw = new Map<string, RawObject>();
  const files = ['data/ini/default/object.ini', 'data/ini/object/', 'data/ini/crate.ini'];
  for (const f of files) {
    for (const b of await docsUnder(vfs, f)) {
      const t = lc(b.type);
      if (t === 'object') raw.set(b.args[0]!, { block: b, parent: null });
      else if (t === 'objectreskin') raw.set(b.args[0]!, { block: b, parent: b.args[1]! });
    }
  }
  const def = raw.get('DefaultThingTemplate');
  if (!def) throw new Error('oracle: DefaultThingTemplate not found');
  raw.delete('DefaultThingTemplate');

  /** rule 2 */
  const key = (name: string, k: string): IniField | undefined => {
    const o = raw.get(name)!;
    const own = lastField(o.block, k);
    if (own) return own;
    if (o.parent !== null) return key(o.parent, k);
    return lastField(def.block, k);
  };
  /** the object's body block: its own last Body, else the parent's, else the default's */
  const body = (name: string): IniBlock | undefined => {
    const o = raw.get(name)!;
    for (let i = o.block.entries.length - 1; i >= 0; i--) {
      const e = o.block.entries[i]!;
      if (e.kind === 'block' && lc(e.type) === 'body') return e;
    }
    if (o.parent !== null) return body(o.parent);
    for (let i = def.block.entries.length - 1; i >= 0; i--) {
      const e = def.block.entries[i]!;
      if (e.kind === 'block' && lc(e.type) === 'body') return e;
    }
    return undefined;
  };

  const out = new Map<string, OracleObject>();
  for (const name of raw.keys()) {
    const vision = real(key(name, 'VisionRange')) ?? 0; // ThingTemplate constructor
    const shroudStated = real(key(name, 'ShroudClearingRange')) ?? -1; // -1 means "use VisionRange" (Object.cpp:296)
    const b = body(name);
    out.set(name, {
      name,
      cost: int(key(name, 'BuildCost')) ?? 0,
      refund: int(key(name, 'RefundValue')) ?? 0,
      buildTime: real(key(name, 'BuildTime')) ?? 1,
      vision,
      shroud: shroudStated < 0 ? vision : shroudStated,
      maxHealth: real(lastField(b, 'MaxHealth')) ?? 0, // ActiveBodyModuleData constructor
      initialHealth: real(lastField(b, 'InitialHealth')) ?? 0,
      hasBuildCost: (() => {
        let n: string | null = name;
        while (n !== null) {
          const o = raw.get(n)!;
          if (lastField(o.block, 'BuildCost')) return true;
          n = o.parent;
        }
        return false;
      })(),
      bodyType: b?.args[0] ?? '',
    });
  }
  return out;
}

async function readWeapons(vfs: Vfs): Promise<Map<string, OracleWeapon>> {
  const out = new Map<string, OracleWeapon>();
  for (const b of await docsUnder(vfs, 'data/ini/weapon.ini')) {
    if (lc(b.type) !== 'weapon') continue;
    // DelayBetweenShots: "N" (read with %d, so 250.0 is 250) or "Min:a Max:b"
    const d = lastField(b, 'DelayBetweenShots');
    let delayMin = 0;
    let delayMax = 0;
    if (d && d.values.length > 0) {
      const toks = d.values;
      if (lc(toks[0]!).startsWith('min:')) {
        delayMin = parseInt(toks[0]!.slice(4), 10);
        const mx = toks.find((t) => lc(t).startsWith('max:'));
        delayMax = mx ? parseInt(mx.slice(4), 10) : delayMin;
      } else {
        delayMin = delayMax = parseInt(toks[0]!, 10);
      }
    }
    out.set(b.args[0]!, {
      name: b.args[0]!,
      primary: real(lastField(b, 'PrimaryDamage')) ?? 0, // Weapon.cpp:260
      primaryRadius: real(lastField(b, 'PrimaryDamageRadius')) ?? 0,
      secondary: real(lastField(b, 'SecondaryDamage')) ?? 0,
      secondaryRadius: real(lastField(b, 'SecondaryDamageRadius')) ?? 0,
      range: real(lastField(b, 'AttackRange')) ?? 0,
      minRange: real(lastField(b, 'MinimumAttackRange')) ?? 0,
      delayMin,
      delayMax,
      clipSize: int(lastField(b, 'ClipSize')) ?? 0,
      clipReloadMs: int(lastField(b, 'ClipReloadTime')) ?? 0,
      projectileSpeed: real(lastField(b, 'WeaponSpeed')) ?? 999999, // Weapon.cpp:275, "effectively instant"
      hasRange: lastField(b, 'AttackRange') !== undefined,
    });
  }
  return out;
}

async function readLocomotors(vfs: Vfs): Promise<Map<string, OracleLocomotor>> {
  const out = new Map<string, OracleLocomotor>();
  for (const b of await docsUnder(vfs, 'data/ini/locomotor.ini')) {
    if (lc(b.type) !== 'locomotor') continue;
    let speed = real(lastField(b, 'Speed')) ?? 0; // Locomotor.cpp:290
    const acceleration = real(lastField(b, 'Acceleration')) ?? 0;
    const turnRate = real(lastField(b, 'TurnRate')) ?? 0;
    const lift = real(lastField(b, 'Lift')) ?? 0;
    // validate(): a damaged value that was omitted (or negative) becomes the undamaged one
    const damaged = (k: string, base: number): number => {
      const v = real(lastField(b, k));
      return v === undefined || v < 0 ? base : v;
    };
    const appearance = lastField(b, 'Appearance')?.values[0];
    let minSpeed = real(lastField(b, 'MinSpeed')) ?? 0;
    let speedDamaged = damaged('SpeedDamaged', speed);
    // validate() heals the speeds that WINGS and THRUST locomotors must have positive (Locomotor.cpp:388-428)
    const kind = appearance === undefined ? '' : lc(appearance);
    if ((kind === 'wings' || kind === 'thrust') && minSpeed <= 0) minSpeed = 0.01;
    if (kind === 'thrust' && speed <= 0) speed = 0.01;
    if (kind === 'thrust' && speedDamaged <= 0) speedDamaged = 0.01;
    out.set(b.args[0]!, {
      name: b.args[0]!,
      speed,
      speedDamaged,
      acceleration,
      accelerationDamaged: damaged('AccelerationDamaged', acceleration),
      turnRate,
      turnRateDamaged: damaged('TurnRateDamaged', turnRate),
      lift,
      liftDamaged: damaged('LiftDamaged', lift),
      minSpeed,
      braking: real(lastField(b, 'Braking')),
      minTurnSpeed: real(lastField(b, 'MinTurnSpeed')),
    });
  }
  return out;
}

async function readArmors(vfs: Vfs): Promise<Map<string, Record<string, number>>> {
  const out = new Map<string, Record<string, number>>();
  for (const b of await docsUnder(vfs, 'data/ini/armor.ini')) {
    if (lc(b.type) !== 'armor') continue;
    // Armor::clear sets every type to 100%; a redefinition starts over (rule 3)
    const pct: Record<string, number> = {};
    for (const t of EA_DAMAGE_TYPES) pct[engineDamageName(t)] = 100;
    for (const e of b.entries) {
      if (e.kind !== 'field' || lc(e.key) !== 'armor') continue;
      const [rawType, value] = e.values;
      if (rawType === undefined || value === undefined) continue;
      const type = rawType.toUpperCase(); // EA matches bit names without regard to case (stock has "Surrender")
      const v = percent(value);
      if (type === 'DEFAULT') for (const t of EA_DAMAGE_TYPES) pct[engineDamageName(t)] = v;
      else if (EA_DAMAGE_TYPES.includes(type)) pct[engineDamageName(type)] = v;
      else throw new Error(`oracle: armour ${b.args[0]} names damage type ${type}`);
    }
    out.set(b.args[0]!, pct);
  }
  return out;
}

async function readUpgrades(vfs: Vfs): Promise<Map<string, OracleUpgrade>> {
  const defaults = (await docsUnder(vfs, 'data/ini/default/upgrade.ini')).find((b) => lc(b.type) === 'upgrade' && b.args[0] === 'DefaultUpgrade');
  if (!defaults) throw new Error('oracle: DefaultUpgrade not found');
  // an upgrade defined twice overlays: every definition's lines, in file order, last occurrence wins
  const blocks = new Map<string, IniBlock[]>();
  for (const b of await docsUnder(vfs, 'data/ini/upgrade.ini')) {
    if (lc(b.type) !== 'upgrade') continue;
    const list = blocks.get(b.args[0]!) ?? [];
    list.push(b);
    blocks.set(b.args[0]!, list);
  }
  const out = new Map<string, OracleUpgrade>();
  for (const [name, defs] of blocks) {
    const merged = { entries: defs.flatMap((d) => [...d.entries]) } as unknown as IniBlock;
    out.set(name, {
      name,
      cost: int(lastField(merged, 'BuildCost')) ?? int(lastField(defaults, 'BuildCost'))!,
      buildTime: real(lastField(merged, 'BuildTime')) ?? real(lastField(defaults, 'BuildTime'))!,
    });
  }
  return out;
}
