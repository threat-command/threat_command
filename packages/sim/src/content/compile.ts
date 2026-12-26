// compileContent: ruleset entries -> SimContent (plan 5.10). Pure; run once at load.
// Spec: docs/components/content-units.md.

import type { SimContent, TemplateDef } from '../contracts';
import { createHashWriter } from '../math/hash';
import {
  compileCommandSets, compileCommands, compileCrates, compileFactions, compileOcls, compileSciences, compileSpecialPowers, compileUpgrades,
} from './economy';
import type { CommandInput, CommandSetInput, CrateInput, FactionInput, OclInput, ScienceInput, SpecialPowerInput, UpgradeInput } from './economy';
import { compileGameData } from './gameData';
import type { GameDataInput } from './gameData';
import { compileRoster, compileSkirmishAi } from './skirmishAi';
import type { RosterInput, SkirmishAiInput } from './skirmishAi';
import { compileArmor, compileLocomotor, compileTemplate, compileWeapon } from './templates';
import type { ArmorInput, LocomotorInput, ObjectInput, WeaponInput } from './templates';

/** What the compiler reads from a loaded ruleset pack. Missing kinds are treated as empty. */
export interface RulesetInput {
  objects: readonly ObjectInput[];
  weapons?: readonly WeaponInput[];
  armors?: readonly ArmorInput[];
  locomotors?: readonly LocomotorInput[];
  /** The single `gameData` entry of a v1 pack; absent in v0 (stock defaults apply). */
  gameData?: GameDataInput;
  // Milestone 5 kinds (a v1 pack has no `crates`; its creation lists carry no `steps`).
  upgrades?: readonly UpgradeInput[];
  sciences?: readonly ScienceInput[];
  commandSets?: readonly CommandSetInput[];
  commands?: readonly CommandInput[];
  crates?: readonly CrateInput[];
  objectCreationLists?: readonly OclInput[];
  factions?: readonly FactionInput[];
  // Milestone 6b kind: a pack that predates the load has none (the CLI and the compiler never read `specialPowers.json` before).
  specialPowers?: readonly SpecialPowerInput[];
  // Milestone 6 kinds (a v2 pack has no `skirmishAi`). `roster` is not a pack kind: the scenario or the skirmish setup supplies it (decision M6-D4).
  skirmishAi?: readonly SkirmishAiInput[];
  roster?: RosterInput;
}

const compareIds = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** JSON with object keys sorted, so the same data always gives the same bytes. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** FNV-1a 32 of the canonical JSON, as 8 hex digits. Changes whenever any compiled input changes. */
export function contentHashOf(input: RulesetInput): string {
  const h = createHashWriter();
  h.str(canonicalJson(input));
  return h.digest().toString(16).padStart(8, '0');
}

export function compileContent(input: RulesetInput): SimContent {
  const objects = [...input.objects].sort(compareIds);
  for (let i = 1; i < objects.length; i++) {
    if ((objects[i] as ObjectInput).id === (objects[i - 1] as ObjectInput).id) throw new Error(`duplicate object id "${(objects[i] as ObjectInput).id}"`);
  }
  if (objects.length > 65535) throw new Error(`${objects.length} templates do not fit the snapshot's u16 template index`);
  const templates: TemplateDef[] = objects.map((o, i) => compileTemplate(o, i));
  // persist: immutable - the compiled content's lookup
  const byId = new Map<string, TemplateDef>(templates.map((t) => [t.id, t]));
  const weapons = new Map((input.weapons ?? []).map((w) => [w.id, compileWeapon(w)] as const));
  const armors = new Map((input.armors ?? []).map((a) => [a.id, compileArmor(a)] as const));
  const locomotors = new Map((input.locomotors ?? []).map((l) => [l.id, compileLocomotor(l)] as const));
  return {
    contentHash: contentHashOf(input),
    templates,
    gameData: compileGameData(input.gameData),
    template: (id) => byId.get(id),
    weapons,
    armors,
    locomotors,
    upgrades: compileUpgrades(input.upgrades),
    sciences: compileSciences(input.sciences),
    commandSets: compileCommandSets(input.commandSets),
    commands: compileCommands(input.commands),
    crates: compileCrates(input.crates),
    ocls: compileOcls(input.objectCreationLists),
    factions: compileFactions(input.factions),
    specialPowers: compileSpecialPowers(input.specialPowers),
    skirmishAi: compileSkirmishAi(input.skirmishAi),
    roster: compileRoster(input.roster),
  };
}

/** Builds `RulesetInput` from parsed `rules/<kind>.json` files (`{entries: [...]}` each), as a pack directory holds them. */
export function rulesetFromFiles(files: Readonly<Record<string, { entries: readonly unknown[] } | undefined>>, roster?: RosterInput): RulesetInput {
  const entries = <T>(kind: string): T[] => (files[kind]?.entries ?? []) as T[];
  const gameData = entries<GameDataInput & { id?: string }>('gameData')[0];
  return {
    objects: entries<ObjectInput>('objects'),
    weapons: entries<WeaponInput>('weapons'),
    armors: entries<ArmorInput>('armors'),
    locomotors: entries<LocomotorInput>('locomotors'),
    upgrades: entries<UpgradeInput>('upgrades'),
    sciences: entries<ScienceInput>('sciences'),
    commandSets: entries<CommandSetInput>('commandSets'),
    commands: entries<CommandInput>('commands'),
    crates: entries<CrateInput>('crates'),
    objectCreationLists: entries<OclInput>('objectCreationLists'),
    factions: entries<FactionInput>('factions'),
    ...(files.specialPowers === undefined ? {} : { specialPowers: entries<SpecialPowerInput>('specialPowers') }),
    ...(files.skirmishAi === undefined ? {} : { skirmishAi: entries<SkirmishAiInput>('skirmishAi') }),
    ...(roster === undefined ? {} : { roster }),
    ...(gameData === undefined ? {} : { gameData }),
  };
}
