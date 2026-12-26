// Owner: 2050 (FI-6c-2, docs/components/garrison-survive.md). `garrisonSurvive`: the Fray infantry's in-building rule. A unit that has it
//   - is put out alive at the building's edge when the building it garrisons falls (the garrison's `onDie` skips it; every other occupant takes `DamagePercentToUnits`), and
//   - with the owner's `clearImmuneUpgrade` (Hard Cover), is not killed by garrison-clearing damage (`killGarrisoned`: the Needle's shot, a flame) while inside a building. Without it
//     the occupant dies to that damage as any occupant does.
// The component holds no state. A Zero Hour unit never has it, so both readers (`contain/garrison/index.ts`, `combat/projectileCollide.ts`) take their old branch for it.

import type { GarrisonSurviveConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, Sleep, World } from '../../contracts';
import { SLEEP_FOREVER } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { moduleKey } from '../../combat/slots';

export class GarrisonSurviveBody implements Component {
  readonly type = 'garrisonSurvive';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: GarrisonSurviveConfig, private readonly world: World) {}

  /** Whether the owner holds the upgrade that makes the occupant immune to garrison-clearing damage. */
  clearImmune(): boolean {
    return this.cfg.clearImmuneUpgrade !== '' && this.world.players[this.obj.owner]?.upgrades.has(this.cfg.clearImmuneUpgrade) === true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* nothing to undo */ }

  writeHash(_h: HashWriter): void { /* stateless */ }
}

/** The `garrisonSurvive` component of an object, or undefined (every Zero Hour object). */
export function garrisonSurviveOf(o: SimObject): GarrisonSurviveBody | undefined {
  return o.components.find((c): c is GarrisonSurviveBody => c.type === 'garrisonSurvive');
}

export const garrisonSurviveFactory: ComponentFactory = {
  type: 'garrisonSurvive',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new GarrisonSurviveBody(moduleKey(obj, ctx, 'garrisonSurvive'), obj, config as GarrisonSurviveConfig, ctx.world);
  },
};

export const garrisonSurviveFactories: readonly ComponentFactory[] = [garrisonSurviveFactory];

persistClasses(GarrisonSurviveBody);
