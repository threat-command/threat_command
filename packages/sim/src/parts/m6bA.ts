// Owner: WP-A (Milestone 6b). Powers and superweapons: the power modules, airborne delivery, the particle cannon, the neutron missile, the Spectre, EMP, leaflets and Frenzy
// (docs/plans/milestone-6b.md section 12.1). The fragment is `partsM6bA`; its factories come from the directories A owns.
//
// A factory is registered only for content that configures it, as M6's `parts/m6b.ts` does: a gen.rules/3 pack names these modules with an EMPTY config, and registering a factory for one
// would add an inert (and crashing) component to those objects and move their recorded hashes for nothing. A module with an empty config stays "unported" and is reported once, exactly
// as before, until the pack is imported as gen.rules/4. `usable` is the check: the field a v4 config always carries and a v3 one never does.

import type { ComponentFactory, SimContent } from '../contracts';
import { airstrikeFactories } from '../airstrike';
import { empFactories } from '../power/effects/emp';
import { leafletDropFactories } from '../power/effects/leafletDrop';
import { weaponBonusFactories } from '../power/effects/weaponBonus';
import { powerModuleFactories } from '../power/modules';
import { payloadFactories } from '../payload';
import { superweaponFactories } from '../superweapon';
import type { PartsFragment } from './index';

type Rec = Record<string, unknown>;

/** The field whose presence says a template's component of this type carries a gen.rules/4 config. Types not listed here are registered with the group they belong to (below). */
const V4_MARKER: Readonly<Record<string, string>> = {
  'power.spawn': 'upgradeOcls',
  'power.ability': 'updateModuleStartsAttack',
  'power.cashHack': 'moneyAmount',
  'power.spyVision': 'baseDurationTicks',
  'power.cleanupArea': 'maxMoveDistanceFromLocation',
  'death.powerCompletion': 'specialPower',
  'ai.deliverPayload': 'doorDelayTicks',
  'container.parachute': 'parachuteOpenDist',
  'smartBombTargetHoming': 'courseCorrectionScalar',
  'bunkerBuster': 'shockwaveWeapon',
  'weaponBonus': 'bonusConditionType',
  'particleUplinkCannon': 'beginChargeTicks',
  'neutronMissile': 'distanceToTravelBeforeTurning',
  'slowDeath.neutronMissile': 'blasts',
  'neutronBlast': 'blastRadius',
  'missileLauncherBuilding': 'doorOpenTimeTicks',
  'spectreGunship': 'gunshipOrbitRadius',
  'spectreGunshipDeployment': 'gunshipTemplateName',
  'emp': 'effectRadius',
  'leafletDrop': 'affectRadius',
};

/** True when some template has a component of `type` whose config has the type's v4 marker field. */
export function v4Configured(content: SimContent, type: string): boolean {
  const marker = V4_MARKER[type];
  return content.templates.some((t) => t.components.some((c) => c.type === type && typeof c.config === 'object' && c.config !== null && (marker === undefined || marker in (c.config as unknown as Rec))));
}

export function partsM6bA(content: SimContent): PartsFragment {
  const all: readonly ComponentFactory[] = [...powerModuleFactories, ...payloadFactories, ...superweaponFactories, ...airstrikeFactories, ...empFactories, ...leafletDropFactories, ...weaponBonusFactories];
  // `onCreate.specialPower` has no data at all, so it follows the `power.*` modules: it runs only where a v4 power does
  const anyPower = ['power.spawn', 'power.ability', 'power.cashHack', 'power.spyVision', 'power.cleanupArea', 'particleUplinkCannon', 'spectreGunship'].some((t) => v4Configured(content, t));
  return {
    factories: all.filter((f) => (f.type === 'onCreate.specialPower' ? anyPower : v4Configured(content, f.type))),
  };
}
