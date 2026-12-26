// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from EA's GeneralsMD GameEngine.cpp (GameEngine::init) (Command & Conquer Generals Zero Hour source, Copyright 2025 Electronic Arts Inc., GPL-3.0-or-later with additional terms).
// Modified: ported to TypeScript. See LICENSE and NOTICE.
// The order the game loads the rules INI files in (GameEngine::init, GeneralsMD/Code/GameEngine/Source/Common/
// GameEngine.cpp lines 422-507): the stores come up one after another and each reads its Default file, then
// its own. Browser-safe: it only lists VFS keys.
import type { Vfs } from '@threat-command/formats';
import { iniDirectoryOrder } from '../../ini/iniFiles';

/**
 * The global stores the game reads before the object INI: GlobalData (Default/GameData.ini, GameData.ini), the AI data
 * (Default/AIData.ini, AIData.ini) and the ranks (Rank.ini, Milestone 5). They are not part of `rulesLoadOrder`, whose
 * contents the data fingerprint hashes.
 */
export function globalsLoadOrder(vfs: Vfs): string[] {
  return ['data/ini/default/gamedata.ini', 'data/ini/gamedata.ini', 'data/ini/default/aidata.ini', 'data/ini/aidata.ini', 'data/ini/rank.ini'].filter((k) => vfs.get(k));
}

/**
 * VFS keys of the rules INI files in load order. Files that are not in the VFS are left out.
 * CommandSet and CommandButton are read by the control bar, after everything else; their position does
 * not affect resolution of any other store.
 */
export function rulesLoadOrder(vfs: Vfs): string[] {
  const out: string[] = [];
  const add = (key: string): void => {
    if (vfs.get(key)) out.push(key);
  };
  const ini = (name: string): string => `data/ini/${name}.ini`;

  add(ini('default/science'));
  add(ini('science'));
  add(ini('default/playertemplate'));
  add(ini('playertemplate'));
  add(ini('weapon'));
  add(ini('default/objectcreationlist'));
  add(ini('objectcreationlist'));
  add(ini('locomotor'));
  add(ini('default/specialpower'));
  add(ini('specialpower'));
  add(ini('armor'));
  add(ini('default/object'));
  out.push(...iniDirectoryOrder(vfs, 'data/ini/object/'));
  add(ini('default/upgrade'));
  add(ini('upgrade'));
  add(ini('default/crate'));
  add(ini('crate')); // Object blocks here go to the thing factory (GameEngine.cpp:482, 507)
  add(ini('commandset'));
  add(ini('commandbutton'));
  return out;
}
