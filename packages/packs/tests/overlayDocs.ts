// A small valid `gen.rules/3` ruleset for the overlay tests (synthetic: nothing from Zero Hour). Three objects (a tank with two weapon sets where the
// default set is NOT first, a second tank that shares the tank's gun, a structure), three weapons, two armours, two locomotors, one gameData entry.
import type { OverlayV1, RulesDocs } from '../src';
import { RULES_SCHEMA_V3 } from '../src';
import { armorEntry, locomotorEntry, objectEntry, weaponEntry } from './samples';

type Doc = Record<string, any>;
const clone = <T>(v: T): T => structuredClone(v);

const NATIVES = {
  buildCompletion: 'appearsAtRallyPoint', isForbidden: false, isPrerequisite: false, isBridge: false, factoryExitWidth: 0, factoryExtraBibWidth: 0,
  maxSimultaneousOfType: 0, maxSimultaneousBySuperweaponRule: false, maxSimultaneousLinkKey: null, fence: null, skillPointValue: null, enterGuard: false, hijackGuard: false,
};

/** `upgradedFirst`: the `playerUpgrade` weapon set comes before the default set (key ""), so an index-based lookup is wrong for one of the two tanks. */
function tank(id: string, gun: string, over: Doc = {}, upgradedFirst = false): Doc {
  const o = clone(objectEntry()) as Doc;
  const upgraded = { key: 'playerUpgrade', conditions: ['playerUpgrade'], weapons: [{ slot: 'primary', ref: 'zh.UpgradedGun' }], shareReloadTime: false, lockSharedAcrossSets: false, unmapped: [] };
  const standard = { key: '', conditions: [], weapons: [{ slot: 'primary', ref: gun }], shareReloadTime: false, lockSharedAcrossSets: false, unmapped: [] };
  return { ...o, ...NATIVES, id, label: id, weaponSets: upgradedFirst ? [upgraded, standard] : [standard, upgraded], ...over };
}

const file = (kind: string, entries: Doc[]): { schema: string; entries: Doc[] } => ({ schema: RULES_SCHEMA_V3, entries: entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) }) as never;

/** The fixture ruleset as files by kind (a fresh deep copy on every call). */
export function overlayDocs(): RulesDocs {
  const gun = clone(weaponEntry()) as Doc;
  const upgraded = { ...clone(gun), id: 'zh.UpgradedGun', range: 175 };
  const missile = { ...clone(gun), id: 'zh.MissileGun', range: 350, damage: { ...gun.damage, primary: 100 }, clipSize: 4, clipReloadMs: 1000 };
  const sentry = clone(objectEntry()) as Doc;
  const structure = {
    ...sentry, ...NATIVES, id: 'zh.Sentry', label: 'Sentry', cost: { money: 400, buildTimeSec: 8, refund: 0 }, weaponSets: [], locomotorSets: [],
    components: [{ key: 'ModuleTag_01', type: 'body.active', config: sentry.components[0].config, unmapped: [] }, { key: 'ModuleTag_09', type: 'unportedModule', config: {}, unmapped: [] }],
  };
  const second = tank('zh.Tank2', 'zh.TankGun', { cost: { money: 905, buildTimeSec: 12, refund: 0 } }, true);
  const first = tank('zh.Tank', 'zh.TankGun', { cost: { money: 900, buildTimeSec: 10, refund: 0 } });
  const loco = clone(locomotorEntry()) as Doc;
  return {
    objects: file('objects', [first, second, structure]),
    weapons: file('weapons', [gun, upgraded, missile]),
    armors: file('armors', [clone(armorEntry()) as Doc, { id: 'zh.LightArmor', damagePercent: { explosion: 50, smallArms: 100 } }]),
    locomotors: file('locomotors', [loco, { ...clone(loco), id: 'zh.FastLoco', speed: 60, speedDamaged: 40 }]),
  } as unknown as RulesDocs;
}

export function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null) {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

export function overlay(id: string, patches: OverlayV1['patches'], over: Partial<OverlayV1> = {}): OverlayV1 {
  return { schema: 'gen.overlay/1', id, label: id, targets: { pack: 'fixture:test', schema: '^3' }, patches, ...over };
}

/** The entry of a result by kind and id. */
export function entryOf(rules: RulesDocs, kind: string, id: string): Doc {
  const e = (rules[kind]?.entries ?? []).find((x) => (x as Doc).id === id);
  if (e === undefined) throw new Error(`no ${kind} ${id}`);
  return e as Doc;
}
