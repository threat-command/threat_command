// Owner: WP-C. Shared by the death components: the die filter (EA DieMuxData, DieModule.cpp:55), the one-handler
// claim (EA `markAsDead`), and effect phases (FX, OCL and weapon lists with a random pick, SlowDeathBehavior.cpp:339).
// Spec: docs/components/death.md

import type { DamageInfo, SimObject, VeterancyLevel, World } from '../../contracts';
import { hasStatus } from '../../core/status';
import { neutralBonus } from '../bonuses';
import { dealWeaponDamage } from '../radiusDamage';
import { runFireOcl } from '../detonation';
import type { CombatRuntime } from '../runtime';
import { veterancyOf } from '../slots';
import { objectExt, setObjectExt } from '../../core/objects';

export interface DieMuxConfig {
  /** Death types that trigger this module; absent = all. */
  deathTypes?: readonly string[];
  /** Veterancy levels of the dying object that trigger it; absent = all. */
  veterancyLevels?: readonly VeterancyLevel[];
  /** Skip when the object has any of these status bits. */
  exemptStatus?: readonly string[];
  /** Run only when the object has all of these status bits. */
  requiredStatus?: readonly string[];
}

/** EA `DieMuxData::isDieApplicable`. */
export function isDieApplicable(cfg: DieMuxConfig, obj: SimObject, info: DamageInfo): boolean {
  if (cfg.deathTypes !== undefined && !cfg.deathTypes.includes(info.deathType)) return false;
  if (cfg.veterancyLevels !== undefined && !cfg.veterancyLevels.includes(veterancyOf(obj))) return false;
  if (cfg.exemptStatus !== undefined && cfg.exemptStatus.some((s) => hasStatus(obj.status, s))) return false;
  if (cfg.requiredStatus !== undefined && !cfg.requiredStatus.every((s) => hasStatus(obj.status, s))) return false;
  return true;
}

/** On the object (`SimObject.ext`, save/load stage 2), so a load knows a death was already handled. */
const CLAIMED = 'combat.deathClaimed';

/**
 * First caller wins. EA's `ai->markAsDead()`: once one slow-death or instant-death module has handled an object's
 * death, the others stand down. Returns whether the caller got the claim.
 */
export function claimDeath(obj: SimObject): boolean {
  if (objectExt<boolean>(obj, CLAIMED) === true) return false;
  setObjectExt(obj, CLAIMED, true);
  return true;
}

export interface PhaseEffects {
  fx?: readonly string[];
  ocl?: readonly string[];
  /** Weapons fired once at the dying object's own position. The descriptor's name is `weapons` (gen.rules `DeathPhaseConfig`); the earlier `weapon` never matched the importer's output, so no stock slow-death weapon fired. */
  weapons?: readonly string[];
}

/** Runs one phase: a random pick from each non-empty list, in the order FX, OCL, weapon (SlowDeathBehavior.cpp:347-378). */
export function runPhase(world: World, rt: CombatRuntime, self: SimObject, effects: PhaseEffects | undefined): void {
  if (effects === undefined) return;
  const pos = { x: self.pos.x, y: self.pos.y, z: self.pos.z };
  if (effects.fx !== undefined && effects.fx.length > 0) world.rng.int(0, effects.fx.length - 1); // FX are presentation; the pick keeps the logic stream aligned with EA
  if (effects.ocl !== undefined && effects.ocl.length > 0) {
    const ocl = effects.ocl[world.rng.int(0, effects.ocl.length - 1)] as string;
    // The runtime emits `oclRequested` itself (M4 behaviour) and then creates what the list says.
    world.services.ocl.run(ocl, { source: self, pos, yaw: self.yaw, owner: self.owner });
  }
  if (effects.weapons !== undefined && effects.weapons.length > 0) {
    const id = effects.weapons[world.rng.int(0, effects.weapons.length - 1)] as string;
    const def = rt.data.weapon(id);
    if (def !== undefined) {
      dealWeaponDamage(world, {
        weapon: def, bonus: neutralBonus(), sourceId: self.id, sourcePlayer: self.owner, victimId: null, pos, selfIds: [],
      });
      runFireOcl(world, def, self);
    }
  }
}
