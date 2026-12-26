// Owner: 2050 generals track, slice K4. `upgrade.speed`: an object that holds the triggering upgrade runs at `factor` times its top speed (a general's speed tilt: Ironclad's vehicles at 0.9). The factor
// lives on the locomotors as `upgradeSpeedFactor`, apart from the Ram Charge's `speedFactor`, so the charge still doubles whatever the upgrade left and returns to it. Both apply before the caps (a pin, a tow).
// Only 2050 content configures the type, so no Zero Hour locomotor is touched or hashed differently.

import type { ComponentFactory } from '../contracts';
import type { LocomotionImpl } from '../move/locomotion';
import { upgradeFactory } from './mux';
import type { MuxConfig } from './mux';

interface SpeedConfig extends MuxConfig { factor: number }

export const speedFactories: readonly ComponentFactory[] = [
  upgradeFactory<SpeedConfig>('upgrade.speed', (obj, cfg) => ({
    apply(): void {
      const loco = obj.slots.locomotion as LocomotionImpl | undefined;
      if (loco === undefined) return;
      for (const l of loco.set.locomotors) l.setUpgradeSpeedFactor(cfg.factor);
    },
    // A lost trigger (a captured vehicle under another owner's mux) returns the locomotors to full speed.
    reset(): void {
      const loco = obj.slots.locomotion as LocomotionImpl | undefined;
      if (loco === undefined) return;
      for (const l of loco.set.locomotors) l.setUpgradeSpeedFactor(1);
    },
  })),
];
