// The four capturable map structures (docs/plans/2050-objectives-build.md section 2; data in `tools/content/objectives.json`): the cannon, the drone tower, the war factory and the solar tower.
// `buildObjectives` turns the file into ruleset objects, the weapons only they use, and the one command set (the factory's rally point). `build-rules.ts` adds them beside the props.
//   - Ids are `u2050.obj.<entry name>` and fixed: the map slices place them by id.
//   - They belong to no faction (`u2050.Neutral`, as the props do) and are never destroyed: the body is `body.immortal`, and the kinds carry `unattackable` besides `capturable` and `objective`.
//   - The `objective` component (sim `objectives/`) does the rest; `techBuilding`, `autoHeal` and `autoDeposit` are the engine's own modules and follow the owner by themselves.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArchetypeLibrary, WeaponArchetype } from './archetypes';
import { weaponIdOf } from '../build-abilities';
import { NS } from './model';

type Rec = Record<string, unknown>;

/** One component of an entry: a library component (`use`, with `with` laid over its config) or a whole component. */
type ComponentSpec = { use: string; with?: Rec } | { key: string; type: string; config: Rec };

export interface ObjectiveEntry {
  label: string;
  role: 'cannon' | 'droneTower' | 'factory' | 'solar';
  hp: number;
  geometry: { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number };
  vision: { range: number; shroudClearRange: number };
  /** Kinds beside the six every objective carries. */
  kinds: string[];
  /** One weapon set per entry: its conditions and the weapon archetype (a key of `weapons` of the file) in each slot. */
  weaponSets: { conditions: string[]; weapons: Partial<Record<'primary' | 'secondary' | 'tertiary', string>> }[];
  /** The turrets of an armed structure: fields laid over the library's turret (`ai.basicTurret`). */
  turrets?: Rec[];
  /** The `objective` component's config. */
  objective: Rec;
  components: ComponentSpec[];
  /** The structure has a command set with the rally-point button (the factory). */
  rally?: boolean;
  /**
   * Where the structure's units leave, read off its model (the factory): `node` is the model's exit node (`EXIT01`), whose position `npm run content -- exits` copies to `muzzles.json`; the build
   * turns it into the exit component's `unitCreatePoint` (`bind-units.ts` `exitPoint`), and the natural rally point stands `rallyAhead` world units further along the heading. No typed coordinates:
   * a remade model that keeps the node moves the door with it.
   */
  exit?: { node: string; rallyAhead: number };
}

export interface ObjectivesFile {
  schema: 'gen.content-objectives/0';
  about: string;
  weapons: Record<string, WeaponArchetype>;
  entries: Record<string, ObjectiveEntry>;
}

export interface ObjectiveRules {
  objects: Rec[];
  /** The weapons the structures use, by ruleset id; the caller writes the rows (it owns `weaponRow`). */
  weapons: { id: string; weapon: WeaponArchetype }[];
  commandSets: Rec[];
  /** Ids of the objects, for the report and the stand-in list. */
  ids: string[];
}

/** The kinds every objective structure carries (the design note, section 2): not `mpCountForVictory` and not `prop`. */
export const OBJECTIVE_KINDS = ['structure', 'selectable', 'immobile', 'capturable', 'objective', 'unattackable'] as const;

export const objectiveIdOf = (name: string): string => `${NS}.obj.${name}`;

export function readObjectives(repo: string): ObjectivesFile {
  return JSON.parse(readFileSync(join(repo, 'tools/content/objectives.json'), 'utf8')) as ObjectivesFile;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * The objects, weapons and command set of the file. `armorId` and `geometryOf` are the caller's (the footprint file may override a geometry); `cmd` registers a command and returns its id
 * (`Cmd_Rally`). Throws on an entry that names a weapon, a library component or a role the file or library lacks, so a typo never reaches the pack.
 */
export function buildObjectives(file: ObjectivesFile, lib: ArchetypeLibrary, helpers: { armorId: (k: string) => string; geometryOf: (id: string, fallback: Rec) => Rec; cmd: (id: string, action: string) => string }): ObjectiveRules {
  const objects: Rec[] = [];
  const commandSets: Rec[] = [];
  const used = new Set<string>();
  const component = (name: string, spec: ComponentSpec): Rec => {
    if (!('use' in spec)) return { key: spec.key, type: spec.type, config: clone(spec.config) };
    const t = lib.components[spec.use];
    if (t === undefined) throw new Error(`objectives.json ${name}: no library component "${spec.use}"`);
    return { key: t.key, type: t.type, config: { ...clone(t.config), ...clone(spec.with ?? {}) } };
  };
  for (const [name, e] of Object.entries(file.entries)) {
    const id = objectiveIdOf(name);
    const comps: Rec[] = [{ key: 'body', type: 'body.immortal', config: { maxHealth: e.hp, initialHealth: e.hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } }];
    if (e.weaponSets.length > 0) {
      // a turret structure: the Sentinel's AI (the library's common block laid under the turret one), the turrets given here laid over the library's
      const common = lib.components['ai.common'];
      const turret = lib.components['ai.basicTurret'];
      if (common === undefined || turret === undefined) throw new Error('the archetype library has no ai.common or ai.basicTurret');
      const base = (turret.config['turrets'] as Rec[])[0] as Rec;
      comps.push({ key: turret.key, type: turret.type, config: { ...clone(common.config), ...clone(turret.config), turrets: (e.turrets ?? [{}]).map((t, i) => ({ ...clone(base), ...(i === 0 ? {} : { slot: `t${i + 1}` }), ...clone(t) })) } });
    }
    for (const c of e.components) comps.push(component(name, c));
    if (e.objective['role'] !== e.role) throw new Error(`objectives.json ${name}: the objective config's role differs from the entry's`);
    comps.push({ key: 'objective', type: 'objective', config: clone(e.objective) });
    const weaponSets = e.weaponSets.map((set) => {
      for (const k of Object.values(set.weapons)) if (file.weapons[k] === undefined) throw new Error(`objectives.json ${name}: no weapon "${k}"`);
      return {
        key: set.conditions.join(','), conditions: [...set.conditions],
        weapons: (['primary', 'secondary', 'tertiary'] as const).filter((slot) => set.weapons[slot] !== undefined).map((slot) => ({ slot, ref: weaponIdOf(set.weapons[slot]!) })),
        shareReloadTime: false, lockSharedAcrossSets: false,
      };
    });
    for (const set of e.weaponSets) for (const k of Object.values(set.weapons)) used.add(k);
    const setId = e.rally === true ? `${NS}.Set_Obj${name}` : null;
    if (setId !== null) commandSets.push({ id: setId, slots: [{ slot: lib.defaults.commandSet.rallySlot, command: helpers.cmd(`${NS}.Cmd_Rally`, 'setRallyPoint') }] });
    objects.push({
      id, label: e.label, faction: `${NS}.Neutral`, category: 'structure', kinds: [...OBJECTIVE_KINDS, ...e.kinds], cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no',
      buildCompletion: 'placedByPlayer', ...(setId === null ? {} : { commandSet: setId }), vision: { range: e.vision.range, shroudClearRange: e.vision.shroudClearRange, revealToAllRange: 0 },
      geometry: helpers.geometryOf(id, e.geometry), armorSets: [{ key: '', conditions: [], armor: helpers.armorId('structure') }], ...(weaponSets.length === 0 ? {} : { weaponSets }),
      energy: { production: 0, bonus: 0 }, components: comps,
    });
  }
  const weapons = [...used].sort().map((k) => ({ id: weaponIdOf(k), weapon: file.weapons[k]! }));
  return { objects, weapons, commandSets, ids: objects.map((o) => String(o['id'])) };
}
