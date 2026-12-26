// Munitions (docs/plans/2050-projectiles.md decision 3.4): the helper objects and creation lists the weapons of the library name through `projectile`, `fireOcl` and `detonationOcl`
// (`archetypes/munitions.json`). A weapon that names none of them adds nothing here, so a library whose weapons name no munition builds the rules it built before. `build-rules.ts` calls this
// once it knows which library weapons the ruleset carries; the helpers go through the same code as the ability helpers and draw nothing (`noModel`).
import { pascal } from './lib/factionDocs';
import { NS } from './lib/model';
import type { ArchetypeLibrary, ComponentRef, FieldMunition, ProjectileMunition } from './lib/archetypes';
import type { AbilityPlan } from './build-abilities';
import { weaponIdOf } from './build-abilities';

type Rec = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Ids of what a munition entry becomes in the ruleset. No Zero Hour noun (the `token` check of the originality run covers them). */
export const projectileIdOf = (key: string): string => `${NS}.Shot_${pascal(key)}`;
export const fieldIdOf = (key: string): string => `${NS}.Field_${pascal(key)}`;
export const listIdOf = (key: string): string => `${NS}.OCL_${pascal(key)}`;

/** The three weapon fields the ruleset row carries for a weapon archetype (empty when it names no munition). */
export function munitionFieldsOf(w: { projectile?: string; fireOcl?: string; detonationOcl?: string }): Rec {
  return {
    ...(w.projectile === undefined ? {} : { projectile: projectileIdOf(w.projectile) }),
    ...(w.fireOcl === undefined ? {} : { fireOcl: listIdOf(w.fireOcl) }),
    ...(w.detonationOcl === undefined ? {} : { projectileDetonationOcl: listIdOf(w.detonationOcl) }),
  };
}

/** A library component with the entry's overrides: the config of a flight or field module as the ruleset writes it. */
function componentOf(lib: ArchetypeLibrary, ref: ComponentRef, where: string): Rec {
  const name = typeof ref === 'string' ? ref : ref.use;
  const t = lib.components[name];
  if (t === undefined) throw new Error(`${where}: component "${name}" is not in the library`);
  let config: Rec = clone(t.config);
  if (t.type.startsWith('ai.')) config = { ...clone(lib.components['ai.common']!.config), ...config };
  if (typeof ref !== 'string' && ref.with !== undefined) config = { ...config, ...clone(ref.with) };
  return { key: t.key, type: t.type, config };
}

/**
 * Adds the helper objects and creation lists the given library weapons need to `plan` (`plan.helpers`, `plan.ocls`) and returns the library weapons the fields fire, which the ruleset must
 * carry too. `weaponKeys` are the archetype keys of every weapon that goes into the ruleset.
 */
export function planMunitions(lib: ArchetypeLibrary, weaponKeys: Iterable<string>, plan: AbilityPlan): string[] {
  const projectiles = new Set<string>();
  const lists = new Set<string>();
  const fieldWeapons = new Set<string>();
  // a bunker-buster is a weapon of the ruleset too, with its own projectile and lists
  const keys = new Set(weaponKeys);
  for (const k of [...keys]) { const b = lib.weapons[k]?.bunkerBuster; if (b !== undefined) keys.add(b); }
  for (const k of keys) {
    const w = lib.weapons[k]!;
    if (w.projectile !== undefined) projectiles.add(w.projectile);
    for (const l of [w.fireOcl, w.detonationOcl]) if (l !== undefined) lists.add(l);
    if (w.bunkerBuster !== undefined) fieldWeapons.add(w.bunkerBuster);
  }
  const fields = new Set<string>();
  for (const l of lists) fields.add((lib.munitions[l] as { creates: string }).creates);

  for (const key of [...projectiles].sort()) {
    const m = lib.munitions[key] as ProjectileMunition;
    const where = `munition ${key}`;
    plan.helpers.push({ id: projectileIdOf(key), label: m.label, faction: `${NS}.Neutral`, archetype: m.archetype, components: m.components.map((c) => componentOf(lib, c, where)), noModel: true, weapons: {}, ...(m.kinds === undefined ? {} : { kinds: m.kinds }) });
  }
  for (const key of [...fields].sort()) {
    const m = lib.munitions[key] as FieldMunition;
    const where = `munition ${key}`;
    const comps = [
      componentOf(lib, { use: 'lifetime.field', with: { minLifetimeMs: m.lifetimeMs, maxLifetimeMs: m.lifetimeMs } }, where),
      componentOf(lib, { use: 'fireWeapon.periodic.field', with: { weapon: weaponIdOf(m.weapon) } }, where),
      ...(m.components ?? []).map((c) => componentOf(lib, c, where)),
    ];
    plan.helpers.push({ id: fieldIdOf(key), label: m.label, faction: `${NS}.Neutral`, archetype: m.archetype, components: comps, noModel: true, weapons: {}, ...(m.kinds === undefined ? {} : { kinds: m.kinds }) });
    fieldWeapons.add(m.weapon);
  }
  for (const key of [...lists].sort()) {
    const creates = (lib.munitions[key] as { creates: string }).creates;
    plan.ocls.push({ id: listIdOf(key), steps: [{ kind: 'createObject', objects: [fieldIdOf(creates)], count: 1, minHealthPercent: 100, maxHealthPercent: 100 }] });
  }
  return [...fieldWeapons].sort();
}
