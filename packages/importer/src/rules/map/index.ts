// Mappers from resolved Zero Hour entries to ruleset v0 entries, and per-store domain tables (plan sections 6.3 to
// 6.5). A mapper reads only through the cursor it is given, so the property ledger sees every read; it never opens
// an INI file. Zero Hour names are translated here and in names.ts, nowhere else in the engine-facing output.
import type { MapperTable } from '../contracts';
import { mapArmor } from './armors';
import { mapCommand } from './commands';
import { mapCommandSet } from './commandSets';
import { mapCrateData } from './crates';
import { mapFaction } from './factions';
import { mapGameData } from './gameData';
import { mapLocomotor } from './locomotors';
import { mapObject } from './objects';
import { mapObjectCreationList } from './objectCreationLists';
import { mapScience } from './sciences';
import { mapSpecialPower } from './specialPowers';
import { mapUpgrade } from './upgrades';
import { mapWeapon } from './weapons';

export const MAPPERS: MapperTable = {
  object: mapObject,
  weapon: mapWeapon,
  armor: mapArmor,
  locomotor: mapLocomotor,
  upgrade: mapUpgrade,
  science: mapScience,
  specialPower: mapSpecialPower,
  commandSet: mapCommandSet,
  command: mapCommand,
  objectCreationList: mapObjectCreationList,
  faction: mapFaction,
  gameData: mapGameData,
  crateData: mapCrateData,
};

export { DOMAINS, domainOf, restDomain } from './domains';
export { createSideLookup } from './factions';
