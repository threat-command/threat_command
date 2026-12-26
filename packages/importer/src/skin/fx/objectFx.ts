// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0: returns a valid, empty document until WP-A fills it (docs/plans/milestone-look.md WP-A, docs/formats/fx.md).
// Filled by WP-A: `zh-skin/fx/objects.json` (gen.object-fx/0): the FX bindings of weapons (FireFX, ProjectileDetonationFX, ProjectileExhaust, each per veterancy level),
// objects (FXListDie, TransitionDamageFX, BoneFXUpdate and BoneFXDamage, DamageFX by armour set, SlowDeathBehavior phases, ParticleSysBone and WeaponFireFXBone of the model draw
// modules, LaserUpdate, the sway and animated-bone flags) and object creation lists (CreateDebris, in debrisOcl.ts). Every line it consumes leaves `zh-skin/unmapped.json` (leftovers.ts).
import type { IniBlock, IniDocument, IniField } from '@threat-command/formats';
import type {
  DamageTypeMaskV0, FxBoneModuleV0, FxByVeterancyV0, FxDamageStateV0, FxDieModuleV0, FxEffectKindV0, FxFireBoneV0, FxLocationV0, FxObjectBindingV0, FxParticleDrawV0, FxRangeV0,
  FxSlowDeathV0, FxTransitionModuleV0, FxVeterancyV0, FxWeaponBindingV0, ObjectFxV0,
} from '@threat-command/packs';
import { applyBitList } from '../../ini/conditions';
import { parseDrawModule } from '../../ini/drawModules';
import { readIni } from '../../ini/iniFiles';
import type { ResolvedEntry, ResolvedModule, RulesSource } from '../../rules/contracts';
import { ARMOR_SET_CONDITIONS, DAMAGE_TYPES, DEATH_TYPES, OBJECT_STATUS, VETERANCY_LEVELS } from '../../rules/map/names';
import type { NameTable } from '../../rules/map/names';
import { moduleRow } from '../../rules/moduleMap';
import { loadRulesSource } from '../../rules/source/loadRulesSource';
import type { SkinBuildContext } from '../docs';
import { debrisOclsFrom } from './debrisOcl';
import { FxIssues, bool, indexOfName, isNone, keyedTokens, msToTicks, msToTicksCeil, real } from './iniFx';
import { ZERO_HOUR_NAMESPACE } from '../../packLayout';

const VET: readonly FxVeterancyV0[] = ['regular', 'veteran', 'elite', 'heroic'];
const STATES: readonly { ini: string; state: FxDamageStateV0 }[] = [
  { ini: 'pristine', state: 'pristine' }, { ini: 'damaged', state: 'damaged' }, { ini: 'reallydamaged', state: 'reallyDamaged' }, { ini: 'rubble', state: 'rubble' },
];
const SLOTS = ['primary', 'secondary', 'tertiary'] as const;

const lc = (s: string): string => s.toLowerCase();
const sorted = <T>(list: T[], key: (t: T) => string): T[] => list.sort((a, b) => (lc(key(a)) < lc(key(b)) ? -1 : lc(key(a)) > lc(key(b)) ? 1 : 0));

// ---- small readers over a module block ---------------------------------------------------------------------------------------------------------------------

/** The last field named `key` (EA's INI overwrites on repeats). */
function last(block: IniBlock, key: string): IniField | undefined {
  for (let i = block.entries.length - 1; i >= 0; i--) {
    const e = block.entries[i] as IniBlock['entries'][number];
    if (e.kind === 'field' && lc(e.key) === key) return e;
  }
  return undefined;
}
function all(block: IniBlock, key: string): IniField[] {
  return block.entries.filter((e): e is IniField => e.kind === 'field' && lc(e.key) === key);
}

/** `parseDeathTypeFlags` / `parseVeterancyLevelFlags` / `parseDamageTypeFlags`: a line starts from ALL; ALL, NONE, +X and -X apply in order (a plain name is an error). */
function flagSet(f: IniField | undefined, table: NameTable, issues: FxIssues, file: string, where: string): Set<string> {
  let cur = new Set<string>(table.engineNames);
  if (f === undefined) return cur;
  for (const tok of f.values) {
    const up = tok.toUpperCase();
    if (up === 'ALL') cur = new Set(table.engineNames);
    else if (up === 'NONE') cur = new Set();
    else if (tok.startsWith('+') || tok.startsWith('-')) {
      const e = table.engine(tok.slice(1));
      if (e === undefined) { issues.error('bad-flag', `${where}: "${tok.slice(1)}" is not a ${table.label}`, file, f.line); continue; }
      if (tok.startsWith('+')) cur.add(e); else cur.delete(e);
    } else issues.error('bad-flag-list', `${where}: "${tok}" is not ALL, NONE, +X or -X`, file, f.line);
  }
  return cur;
}
/** The names that are in the set, in table order; empty when it is every name (the schema's "all"). */
const explicitOrEmpty = (set: ReadonlySet<string>, table: NameTable): string[] => (set.size === table.engineNames.length ? [] : table.engineNames.filter((n) => set.has(n)));

function damageMask(f: IniField | undefined, issues: FxIssues, file: string, where: string): DamageTypeMaskV0 {
  const set = flagSet(f, DAMAGE_TYPES, issues, file, where);
  const names = DAMAGE_TYPES.engineNames;
  if (set.size === names.length) return { all: true, include: [], exclude: [] };
  if (set.size * 2 > names.length) return { all: true, include: [], exclude: names.filter((n) => !set.has(n)) };
  return { all: false, include: names.filter((n) => set.has(n)), exclude: [] };
}

function statusList(fields: readonly IniField[]): string[] {
  let cur: string[] = [];
  for (const f of fields) cur = applyBitList(cur, f.values, OBJECT_STATUS.eaNames).names;
  return cur.map((n) => OBJECT_STATUS.engine(n)).filter((n): n is string => n !== undefined && n !== 'none');
}

function location(tokens: readonly string[], issues: FxIssues, file: string, line: number, where: string): { at: FxLocationV0; rest: Map<string, string> } {
  // `Loc:X:0 Y:0 Z:0` (CivilianBuilding.ini) is `Loc:` and `X:0` run together
  const { keyed } = keyedTokens(tokens.flatMap((t) => (/^loc:./i.test(t) ? ['Loc:', t.slice(4)] : [t])));
  const bone = keyed.get('bone');
  if (bone !== undefined) {
    const rb = bool(keyed.get('randombone'));
    if (rb === null) issues.error('bad-location', `${where}: Bone: must be followed by RandomBone:Yes|No`, file, line);
    return { at: { bone, randomBone: rb ?? false, loc: null }, rest: keyed };
  }
  if (keyed.has('loc')) {
    const c: [number, number, number] = [real(keyed.get('x')), real(keyed.get('y')), real(keyed.get('z'))];
    if (c.some((n) => Number.isNaN(n))) { issues.error('bad-location', `${where}: Loc: needs X: Y: Z:`, file, line); return { at: { bone: null, randomBone: false, loc: [0, 0, 0] }, rest: keyed }; }
    return { at: { bone: null, randomBone: false, loc: c }, rest: keyed };
  }
  issues.error('bad-location', `${where}: expected Bone: or Loc:`, file, line);
  return { at: { bone: null, randomBone: false, loc: [0, 0, 0] }, rest: keyed };
}

// ---- modules ---------------------------------------------------------------------------------------------------------------------------------------------

function dieModule(m: ResolvedModule, issues: FxIssues): FxDieModuleV0 | null {
  const b = m.block.node;
  const file = m.block.file;
  const where = `${m.tag}`;
  const fx = last(b, 'deathfx')?.values[0];
  if (fx === undefined || isNone(fx)) return null;
  const starts = last(b, 'startsactive');
  if (starts !== undefined && bool(starts.values[0]) === false) return null; // needs an upgrade to switch it on; the stock data has one such module
  return {
    key: m.tag, fx,
    deathTypes: explicitOrEmpty(flagSet(last(b, 'deathtypes'), DEATH_TYPES, issues, file, where), DEATH_TYPES),
    veterancyLevels: VETERANCY_LEVELS.engineNames.filter((n) => flagSet(last(b, 'veterancylevels'), VETERANCY_LEVELS, issues, file, where).has(n)) as FxVeterancyV0[],
    exemptStatus: statusList(all(b, 'exemptstatus')), requiredStatus: statusList(all(b, 'requiredstatus')),
    orientToObject: bool(last(b, 'orienttoobject')?.values[0]) ?? true,
  };
}

const EFFECT_KEY = /^(pristine|damaged|reallydamaged|rubble)(fxlist|ocl|particlesystem)(\d+)$/;
const KIND: Readonly<Record<string, { kind: FxEffectKindV0; tag: string }>> = {
  fxlist: { kind: 'fx', tag: 'fxlist' }, ocl: { kind: 'ocl', tag: 'ocl' }, particlesystem: { kind: 'particles', tag: 'psys' },
};

/** An FX list or particle system is named as written; an object creation list is a ruleset object, so the document carries its full id (the client adds no prefix; two-paths B8). */
function effectName(kind: FxEffectKindV0, name: string): string {
  return kind === 'ocl' ? `${ZERO_HOUR_NAMESPACE}.${name}` : name;
}

function transitionModule(m: ResolvedModule, issues: FxIssues): FxTransitionModuleV0 | null {
  const b = m.block.node;
  const file = m.block.file;
  const effects: FxTransitionModuleV0['effects'] = [];
  for (const e of b.entries) {
    if (e.kind !== 'field') continue;
    const k = EFFECT_KEY.exec(lc(e.key));
    if (k === null) continue;
    const state = (STATES.find((s) => s.ini === k[1]) as { state: FxDamageStateV0 }).state;
    const kind = KIND[k[2] as string] as { kind: FxEffectKindV0; tag: string };
    const where = `${m.tag}.${e.key}`;
    const { at, rest } = location(e.values, issues, file, e.line, where);
    const name = rest.get(kind.tag);
    if (name === undefined || isNone(name)) { if (name === undefined) issues.error('bad-effect', `${where}: expected ${kind.tag}:Name`, file, e.line); continue; }
    effects.push({ state, kind: kind.kind, index: Number(k[3]), name: effectName(kind.kind, name), at });
  }
  if (effects.length === 0) return null;
  return {
    key: m.tag, effects,
    damageFxTypes: damageMask(last(b, 'damagefxtypes'), issues, file, `${m.tag}.DamageFXTypes`),
    damageParticleTypes: damageMask(last(b, 'damageparticletypes'), issues, file, `${m.tag}.DamageParticleTypes`),
  };
}

function boneModule(m: ResolvedModule, type: 'update' | 'damage', issues: FxIssues): FxBoneModuleV0 | null {
  const b = m.block.node;
  const file = m.block.file;
  const effects: FxBoneModuleV0['effects'] = [];
  for (const e of b.entries) {
    if (e.kind !== 'field') continue;
    const k = EFFECT_KEY.exec(lc(e.key));
    if (k === null) continue;
    const state = (STATES.find((s) => s.ini === k[1]) as { state: FxDamageStateV0 }).state;
    const kind = KIND[k[2] as string] as { kind: FxEffectKindV0; tag: string };
    const where = `${m.tag}.${e.key}`;
    const { keyed, positional } = keyedTokens(e.values);
    const bone = keyed.get('bone');
    const once = bool(keyed.get('onlyonce'));
    const name = keyed.get(kind.tag);
    const lo = real(positional[0]);
    const hi = real(positional[1]);
    if (bone === undefined || once === null || name === undefined || Number.isNaN(lo) || Number.isNaN(hi)) { issues.error('bad-effect', `${where}: expected "bone:B OnlyOnce:Yes|No min max ${kind.tag}:Name"`, file, e.line); continue; }
    if (isNone(name)) continue;
    const delayTicks: FxRangeV0 = [msToTicks(lo), msToTicks(hi)];
    effects.push({ state, kind: kind.kind, index: Number(k[3]), name: effectName(kind.kind, name), bone, onlyOnce: once, delayTicks });
  }
  if (effects.length === 0) return null;
  return {
    key: m.tag, type, effects,
    damageFxTypes: damageMask(last(b, 'damagefxtypes'), issues, file, `${m.tag}.DamageFXTypes`),
    damageParticleTypes: damageMask(last(b, 'damageparticletypes'), issues, file, `${m.tag}.DamageParticleTypes`),
  };
}

/** The death modules that carry FX, with the keys that hold them (see FxSlowDeathV0). */
const DEATH_MODULES: Readonly<Record<string, { initial: string[]; midpoint: string[]; final: string[] }>> = {
  slowdeathbehavior: { initial: [], midpoint: [], final: [] }, // FX = PHASE name
  instantdeathbehavior: { initial: ['fx'], midpoint: [], final: [] },
  jetslowdeathbehavior: { initial: ['fxinitialdeath'], midpoint: ['fxhitground', 'fxsecondary'], final: ['fxfinalblowup'] },
  helicopterslowdeathbehavior: { initial: [], midpoint: ['fxhitground'], final: ['fxfinalblowup'] },
  battlebusslowdeathbehavior: { initial: ['fxstartundeath'], midpoint: ['fxhitground'], final: ['fx'] },
  neutronmissileslowdeathbehavior: { initial: ['fxlist'], midpoint: [], final: [] },
};

function slowDeath(m: ResolvedModule, issues: FxIssues): FxSlowDeathV0 | null {
  const spec = DEATH_MODULES[lc(m.zh)];
  if (spec === undefined) return null;
  const b = m.block.node;
  const file = m.block.file;
  const phases: Record<'initial' | 'midpoint' | 'final', string[]> = { initial: [], midpoint: [], final: [] };
  const add = (phase: 'initial' | 'midpoint' | 'final', name: string | undefined): void => { if (name !== undefined && !isNone(name)) phases[phase].push(name); };
  if (lc(m.zh) === 'slowdeathbehavior' || lc(m.zh) === 'battlebusslowdeathbehavior') {
    for (const f of all(b, 'fx')) {
      // SlowDeathBehavior: `FX = PHASE name`. (BattleBus has a plain `FX = name` as well: the name alone is its final blast.)
      const ph = lc(f.values[0] ?? '');
      if (ph === 'initial' || ph === 'midpoint' || ph === 'final') add(ph, f.values[1]);
      else if (lc(m.zh) === 'battlebusslowdeathbehavior') add('final', f.values[0]);
      else issues.error('bad-phase', `${m.tag}.FX: unknown phase "${f.values[0] ?? ''}"`, file, f.line);
    }
  }
  for (const phase of ['initial', 'midpoint', 'final'] as const) {
    for (const key of spec[phase]) {
      if (lc(m.zh) === 'battlebusslowdeathbehavior' && key === 'fx') continue;
      for (const f of all(b, key)) add(phase, f.values[0]);
    }
  }
  if (phases.initial.length + phases.midpoint.length + phases.final.length === 0) return null;
  const num = (key: string, dflt: number): number => { const n = real(last(b, key)?.values[0]); return Number.isNaN(n) ? dflt : n; };
  const where = m.tag;
  return {
    key: m.tag, type: m.zh,
    deathTypes: explicitOrEmpty(flagSet(last(b, 'deathtypes'), DEATH_TYPES, issues, file, where), DEATH_TYPES),
    veterancyLevels: VETERANCY_LEVELS.engineNames.filter((n) => flagSet(last(b, 'veterancylevels'), VETERANCY_LEVELS, issues, file, where).has(n)) as FxVeterancyV0[],
    exemptStatus: statusList(all(b, 'exemptstatus')), requiredStatus: statusList(all(b, 'requiredstatus')),
    probability: Math.max(1, Math.trunc(num('probabilitymodifier', 10))), overkillBonusPerPercent: num('modifierbonusperoverkillpercent', 0),
    destructionDelayTicks: msToTicksCeil(num('destructiondelay', 0)), destructionDelayVarianceTicks: msToTicksCeil(num('destructiondelayvariance', 0)),
    initial: phases.initial, midpoint: phases.midpoint, final: phases.final,
  };
}

/** The `ParticleSysBone` and `WeaponFireFXBone` of one model draw module (see FxParticleDrawV0 for the inheritance rule). */
function drawModule(m: ResolvedModule, issues: FxIssues): { draw: FxParticleDrawV0 | null; fire: FxFireBoneV0[] } {
  const block = m.block.node;
  const data = parseDrawModule(block, m.block.file);
  if (data.renderer !== 'model' || data.states.length === 0) return { draw: null, fire: [] };
  const own: { bone: string; system: string }[][] = [];
  const defaultBones: { bone: string; system: string }[] = [];
  let sawDefault = false;
  for (const e of block.entries) {
    if (e.kind !== 'block') continue;
    const t = lc(e.type);
    if (t !== 'defaultconditionstate' && t !== 'conditionstate') continue;
    const bones: { bone: string; system: string }[] = [];
    for (const f of e.entries) {
      if (f.kind !== 'field' || lc(f.key) !== 'particlesysbone') continue;
      const bone = f.values[0];
      const system = f.values[1];
      if (bone === undefined || system === undefined) { issues.error('bad-particle-bone', `${m.tag}: ParticleSysBone needs "Bone System"`, m.block.file, f.line); continue; }
      if (!isNone(system)) bones.push({ bone: lc(bone), system });
    }
    if (t === 'defaultconditionstate') { sawDefault = true; defaultBones.push(...bones); own.push(bones); } else own.push(sawDefault ? [...defaultBones, ...bones] : bones);
  }
  const fire: FxFireBoneV0[] = [];
  for (let s = 0; s < SLOTS.length; s++) {
    for (const st of data.states) {
      const bone = st.weaponBones[s]?.fireFx;
      if (bone !== null && bone !== undefined) { fire.push({ slot: SLOTS[s] as FxFireBoneV0['slot'], bone }); break; }
    }
  }
  if (own.length !== data.states.length || own.every((b) => b.length === 0)) return { draw: null, fire };
  return {
    draw: {
      module: m.tag, ignoreConditions: [...data.ignoreConditions], defaultState: data.defaultIndex,
      states: data.states.map((st, i) => ({ conditions: st.conditions.map((c) => [...c]), bones: own[i] ?? [] })),
    },
    fire,
  };
}

function armorDamageFx(e: ResolvedEntry, issues: FxIssues): FxObjectBindingV0['damageFx'] {
  const out: FxObjectBindingV0['damageFx'] = [];
  for (const b of e.blocks) {
    if (lc(b.node.type) !== 'armorset') continue;
    const dfx = last(b.node, 'damagefx')?.values[0];
    if (dfx === undefined || isNone(dfx)) continue;
    const c = last(b.node, 'conditions');
    const r = c === undefined ? null : applyBitList([], c.values, ARMOR_SET_CONDITIONS.eaNames);
    for (const u of r?.unknown ?? []) issues.warning('unknown-armor-condition', `${e.name}: unknown ArmorSet condition ${u}`, b.file, b.node.line);
    const names = (r?.names ?? []).map((n) => ARMOR_SET_CONDITIONS.engine(n)).filter((n): n is string => n !== undefined);
    out.push({ conditions: names, template: dfx });
  }
  return out;
}

function bindingOf(e: ResolvedEntry, issues: FxIssues): FxObjectBindingV0 | null {
  const die: FxDieModuleV0[] = [];
  const transitions: FxTransitionModuleV0[] = [];
  const bones: FxBoneModuleV0[] = [];
  const slow: FxSlowDeathV0[] = [];
  const particleDraws: FxParticleDrawV0[] = [];
  const fireBones: FxFireBoneV0[] = [];
  let animatedParticleBones = false;
  let sway = false;
  let laser: FxObjectBindingV0['laser'] = null;
  for (const m of e.modules) {
    switch (m.zh) {
      case 'FXListDie': { const d = dieModule(m, issues); if (d !== null) die.push(d); break; }
      case 'TransitionDamageFX': { const t = transitionModule(m, issues); if (t !== null) transitions.push(t); break; }
      case 'BoneFXUpdate': { const t = boneModule(m, 'update', issues); if (t !== null) bones.push(t); break; }
      case 'BoneFXDamage': { const t = boneModule(m, 'damage', issues); if (t !== null) bones.push(t); break; }
      case 'SlowDeathBehavior': case 'InstantDeathBehavior': case 'JetSlowDeathBehavior': case 'HelicopterSlowDeathBehavior': case 'BattleBusSlowDeathBehavior': case 'NeutronMissileSlowDeathBehavior': {
        const s = slowDeath(m, issues);
        if (s !== null) slow.push(s);
        break;
      }
      case 'AnimatedParticleSysBoneClientUpdate': animatedParticleBones = true; break;
      case 'SwayClientUpdate': sway = true; break;
      case 'LaserUpdate': {
        if (laser !== null) break;
        const b = m.block.node;
        const sys = (k: string): string | null => { const v = last(b, k)?.values[0]; return v === undefined || isNone(v) ? null : v; };
        const p = real(last(b, 'punchthroughscalar')?.values[0]);
        laser = { muzzleSystem: sys('muzzleparticlesystem'), targetSystem: sys('targetparticlesystem'), punchThroughScalar: Number.isNaN(p) ? 0 : p };
        break;
      }
      default:
        if (m.slot === 'draw') {
          const r = drawModule(m, issues);
          if (r.draw !== null) particleDraws.push(r.draw);
          for (const f of r.fire) if (!fireBones.some((x) => x.slot === f.slot)) fireBones.push(f);
        }
    }
  }
  const damageFx = armorDamageFx(e, issues);
  if (die.length + transitions.length + bones.length + slow.length + particleDraws.length + fireBones.length + damageFx.length === 0 && !animatedParticleBones && !sway && laser === null) return null;
  return { object: `zh.${e.name}`, die, transitions, bones, fireBones, particleDraws, slowDeath: slow, damageFx, animatedParticleBones, sway, laser };
}

// ---- weapons ---------------------------------------------------------------------------------------------------------------------------------------------

const emptyVet = (): FxByVeterancyV0 => ({ regular: null, veteran: null, elite: null, heroic: null });

/** Weapon.ini read line by line: `FireFX = X` sets all four levels, `VeterancyFireFX = LEVEL X` one (Weapon.cpp:114-156), in file order, so the later line wins per level. */
export function weaponBindings(docs: readonly IniDocument[], issues: FxIssues): FxWeaponBindingV0[] {
  const byName = new Map<string, { name: string; fire: FxByVeterancyV0; det: FxByVeterancyV0; exh: FxByVeterancyV0; projectile: boolean; speed: number; radius: number }>();
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (lc(block.type) !== 'weapon') continue;
      const name = block.args[0];
      if (name === undefined) { issues.error('weapon-without-name', 'Weapon has no name', doc.file, block.line); continue; }
      let w = byName.get(lc(name));
      if (w === undefined) { w = { name, fire: emptyVet(), det: emptyVet(), exh: emptyVet(), projectile: false, speed: 0, radius: 0 }; byName.set(lc(name), w); }
      for (const e of block.entries) {
        if (e.kind !== 'field') continue;
        const key = lc(e.key);
        if (key === 'projectileobject') { w.projectile = !isNone(e.values[0]); continue; }
        if (key === 'weaponspeed' || key === 'primarydamageradius') {
          const n = real(e.values[0]);
          if (Number.isNaN(n)) { issues.error('bad-number', `Weapon ${name}.${e.key}: not a number "${e.values[0] ?? ''}"`, doc.file, e.line); continue; }
          // WeaponSpeed is units per second in the file and per logic frame in the engine (INI::parseVelocityReal)
          if (key === 'weaponspeed') w.speed = Math.fround(n / 30); else w.radius = n;
          continue;
        }
        const target = key.endsWith('firefx') ? w.fire : key.endsWith('projectiledetonationfx') ? w.det : key.endsWith('projectileexhaust') ? w.exh : null;
        if (target === null || !(key === 'firefx' || key === 'veterancyfirefx' || key === 'projectiledetonationfx' || key === 'veterancyprojectiledetonationfx' || key === 'projectileexhaust' || key === 'veterancyprojectileexhaust')) continue;
        const perVet = key.startsWith('veterancy');
        let at = 0;
        let level = -1;
        if (perVet) {
          level = indexOfName(['REGULAR', 'VETERAN', 'ELITE', 'HEROIC'], e.values[0]);
          if (level < 0) { issues.error('bad-veterancy', `Weapon ${name}.${e.key}: "${e.values[0] ?? ''}" is not a veterancy level`, doc.file, e.line); continue; }
          at = 1;
        }
        const v = e.values[at];
        if (v === undefined) { issues.error('bad-weapon-fx', `Weapon ${name}.${e.key}: no name`, doc.file, e.line); continue; }
        const val = isNone(v) ? null : v;
        if (perVet) target[VET[level] as FxVeterancyV0] = val;
        else for (const l of VET) target[l] = val;
      }
    }
  }
  const out: FxWeaponBindingV0[] = [];
  for (const w of byName.values()) {
    const any = [w.fire, w.det, w.exh].some((m) => VET.some((l) => m[l] !== null));
    if (any) out.push({ weapon: `zh.${w.name}`, fireFx: w.fire, projectileDetonationFx: w.det, projectileExhaust: w.exh, projectile: w.projectile, weaponSpeed: w.speed, damageRadius: w.radius });
  }
  return sorted(out, (w) => w.weapon);
}

// ---- the document ----------------------------------------------------------------------------------------------------------------------------------------

export function objectFxFrom(source: RulesSource, weaponDocs: readonly IniDocument[], issues: FxIssues): ObjectFxV0 {
  const objects: FxObjectBindingV0[] = [];
  for (const e of source.entries) {
    if (e.kind !== 'object') continue;
    const b = bindingOf(e, issues);
    if (b !== null) objects.push(b);
  }
  return { schema: 'gen.object-fx/0', weapons: weaponBindings(weaponDocs, issues), objects: sorted(objects, (o) => o.object), debris: debrisOclsFrom(source, issues) };
}

export async function buildObjectFx(ctx: SkinBuildContext): Promise<ObjectFxV0> {
  const issues = new FxIssues();
  const vfs = ctx.data.vfs;
  const source = await loadRulesSource(vfs, moduleRow);
  const weapon = await readIni(vfs, 'data/ini/weapon.ini');
  const out = objectFxFrom(source, weapon === undefined ? [] : [weapon], issues);
  issues.throwIfErrors('object FX');
  return out;
}
