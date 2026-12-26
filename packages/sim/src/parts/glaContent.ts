// Owner: orchestrator (GLA milestone phase 0). "Is this content a gen.rules/5 content?" (decision G-D3, the M6b WP-C rule): a gen.rules/4 pack names the GLA module types with an EMPTY config
// (their INI lines are in `unmapped`), so a content that has one of them with a non-empty config is a gen.rules/5 content. The GLA factories register for such content only, so a world
// built from an older pack keeps its recorded hashes. `container.transport` and `body.undead` are NOT markers: they exist with a config in older packs. `body.undead` counts only with its
// `secondLifeMaxHealth` (the field the v5 config adds).

import type { SimContent } from '../contracts';

/** The module types whose gen.rules/5 config has fields and that no older pack configures. */
const V5_MARKERS: ReadonlySet<string> = new Set([
  'ai.worker', 'death.rebuildHole', 'rebuildHole', 'upgrade.replaceObject', 'crate.salvage', 'power.cashBounty', 'productionExit.spawnPoint', 'demoTrap', 'grantStealth',
  'container.tunnel', 'container.riderChange', 'slowDeath.battleBus', 'mobMemberSlaved', 'spawnAfterCooldown', 'hijacker', 'infiltrate.hijack', 'infiltrate.carBomb',
  'infiltrate.powerPlant', 'infiltrate.supplyCenter', 'infiltrate.militaryFactory', 'infiltrate.commandCenter', 'infiltrate.superweapon', 'infiltrate.internetCenter',
  'infiltrate.fakeBuilding',
]);

const nonEmpty = (config: unknown): boolean => config !== null && typeof config === 'object' && Object.keys(config as object).length > 0;

export function isV5Content(content: SimContent): boolean {
  for (const t of content.templates) {
    for (const c of t.components) {
      if (V5_MARKERS.has(c.type) && nonEmpty(c.config)) return true;
      if (c.type === 'body.undead' && nonEmpty(c.config) && 'secondLifeMaxHealth' in (c.config as unknown as Record<string, unknown>)) return true;
    }
  }
  return false;
}
