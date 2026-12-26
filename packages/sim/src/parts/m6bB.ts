// Owner: WP-B (Milestone 6b). Vision, containers and the map world: stealth and detection, garrisons, civilian buildings, tech buildings, battle plans
// and spy vision, mines (docs/plans/milestone-6b.md section 12.1). The fragment is `partsM6bB`; its factories are the arrays of the directories B owns.
// B registers a factory only for content that configures it, so a world built from an older pack keeps its hashes: a gen.rules/3 pack names the v4 module types with an empty
// config (no geometry, no timings, no mux fields), and registering their factories would add an inert component to those objects and change every recorded world hash of a
// scenario that contains one, for nothing. They stay "unported" there until the pack is imported as gen.rules/4. `stealthDetector` is gated the same way (gen.rules/3 maps it on every dozer,
// and registering it moved the golden hashes): it is registered for gen.rules/4 content (`isV4Content`, or any WP-B v4 module configured).

import type { SimContent } from '../contracts';
import { battlePlanFactories, registerBattlePlans } from '../battlePlan';
import { hiveBodyFactories } from '../combat/hiveBody';
import { garrisonFactories } from '../contain/garrison';
import { civilianFactories } from '../civilian';
import { minesFactories } from '../mines';
import { techFactories } from '../tech';
import { detectorFactories } from '../vision/detector';
import { dynamicRangeFactories } from '../vision/dynamicRange';
import { upgradeStealthFactories } from '../vision/stealth';
import { isV4Content } from './m6bC';
import type { PartsFragment } from './index';

type Rec = Record<string, unknown>;

/** True when some template carries a `type` component whose (converted) config is usable. */
export function anyConfigured(content: SimContent, type: string, usable: (config: Rec) => boolean): boolean {
  return content.templates.some((t) => t.components.some((c) => c.type === type && typeof c.config === 'object' && c.config !== null && usable(c.config as unknown as Rec)));
}

const num = (c: Rec, key: string): boolean => typeof c[key] === 'number';
const muxed = (c: Rec): boolean => Array.isArray(c.triggeredBy);

export function partsM6bB(content: SimContent): PartsFragment {
  const when = (type: string, usable: (c: Rec) => boolean, factories: readonly import('../contracts').ComponentFactory[]): readonly import('../contracts').ComponentFactory[] =>
    anyConfigured(content, type, usable) ? factories.filter((f) => f.type === type) : [];
  const others = [
    // stealthDetector is added below, gated like the rest (a gen.rules/3 pack maps it on every dozer, and registering it there moved the golden hashes)
    ...when('dynamicShroudClearingRange', (c) => num(c, 'shrinkTimeTicks'), dynamicRangeFactories),
    ...when('upgrade.stealth', muxed, upgradeStealthFactories),
    ...when('container.garrison', (c) => num(c, 'containMax') && typeof c.firePoints === 'object', garrisonFactories),
    ...when('body.hive', (c) => Array.isArray(c.propagateDamageTypesToSlavesWhenExisting), hiveBodyFactories),
    ...when('structureCollapse', (c) => num(c, 'minCollapseDelayTicks'), civilianFactories),
    ...when('structureTopple', (c) => num(c, 'minToppleDelayTicks'), civilianFactories),
    ...when('death.keep', (c) => Array.isArray(c.deathTypes), civilianFactories),
    ...when('death.crushed', (c) => Array.isArray(c.deathTypes), civilianFactories),
    ...when('float', (c) => typeof c.enabled === 'boolean', civilianFactories),
    ...when('fireWeapon.whenDamaged', muxed, civilianFactories),
    ...when('autoDeposit', (c) => num(c, 'depositTimingTicks'), techFactories),
    ...when('upgrade.costModifier', muxed, techFactories),
    ...when('periodicSpawn', (c) => num(c, 'minDelayTicks'), techFactories),
    // `techBuilding` has no config of its own (gen.rules/3 maps it empty too), so it follows its siblings: it is registered once the pack configures any tech module
    ...(anyConfigured(content, 'autoDeposit', (c) => num(c, 'depositTimingTicks')) || anyConfigured(content, 'upgrade.costModifier', muxed) || anyConfigured(content, 'periodicSpawn', (c) => num(c, 'minDelayTicks'))
      ? techFactories.filter((f) => f.type === 'techBuilding') : []),
    ...when('battlePlan', (c) => num(c, 'bombardmentPlanAnimationTimeTicks'), battlePlanFactories),
    ...when('spyVision', (c) => typeof c.needsUpgrade === 'boolean', battlePlanFactories),
    ...when('minefield', (c) => num(c, 'numVirtualMines'), minesFactories),
    ...when('generateMinefield', (c) => muxed(c) && typeof c.mineName === 'string', minesFactories),
  ];
  const factories = [...(isV4Content(content) || others.length > 0 ? when('stealthDetector', (c) => num(c, 'detectionRateTicks'), detectorFactories) : []), ...others];
  return {
    factories,
    bind(world) {
      registerBattlePlans(world);
    },
  };
}
