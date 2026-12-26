// The shared toggle of an exchange source (docs/components/exchange.md): a no-target special power (`power.ability` with `specialPower`, like Brace). One press turns the source on, the next turns it off,
// and it starts off. A press is refused while the building is dead or going up; to turn on, it is also refused while the owner lacks `requiresUpgrade`, and while the owner already has `limit` toggles
// on (the count is per player, over every exchange building it owns, whatever the source). Turning off is never refused. A capture turns the toggle off.

import type { ExchangeConfig } from '@threat-command/packs/sim';
import type { PowerSlot, SimObject, World } from '../../contracts';
import { hasStatus } from '../../core/status';

/** The sources whose payment is switched by the toggle: scrap and lease always, any other source once its config names a `specialPower`. The rest pay by themselves. */
export const hasToggle = (cfg: ExchangeConfig): boolean => cfg.source === 'scrap' || cfg.source === 'lease' || cfg.specialPower != null;

export type PressRefusal = 'building' | 'locked' | 'limit';

/** Why a press is refused, or null. `active` counts the owner's other toggles that are on; it is read only when a limit is set. */
export function pressRefusal(obj: SimObject, cfg: ExchangeConfig, world: World, turningOn: boolean, active: () => number): PressRefusal | null {
  if (hasStatus(obj.status, 'destroyed') || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'underConstruction')) return 'building';
  if (!turningOn) return null;
  if (cfg.requiresUpgrade != null && cfg.requiresUpgrade !== '' && world.players[obj.owner]?.upgrades.has(cfg.requiresUpgrade) !== true) return 'locked';
  if (cfg.limit !== undefined && active() >= cfg.limit) return 'limit';
  return null;
}

/** Marks the toggle's special power triggered, as the press of any no-target power does. */
export function markTriggered(world: World, obj: SimObject, power: string): void {
  world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
}
