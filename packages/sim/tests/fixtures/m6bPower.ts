// The kernel's test module for `fixture:m6b` (Milestone 6b phase 0): a component type `fx.power` that registers one special-power module with the kernel and records every
// initiation. It stands in for WP-A's `power.*` modules, which do the real effects; the kernel (power/kernel.ts) is what the phase 0 vectors test.
//   config: { power: <special power id>, startsPaused?, startsAttack?, scriptOnly?, activateOnBuild? }
//   `activateOnBuild` is the job of `onCreate.specialPower` (SpecialPowerCreate): `onBuildComplete` calls `world.powers.onSpecialPowerCreation(obj)`.

import type { Component, ComponentFactory, PowerSlot, PowerSource, PowerTarget, SimObject, World } from '../../src';

export interface Initiation { tick: number; object: number; power: string; target: PowerTarget; source: PowerSource }

// persist: transient - the test's log of power initiations, read by tests, never by the sim
const logs = new WeakMap<World, Initiation[]>();

/** Every initiation of every `fx.power` module of the world so far, in order. */
export function initiations(world: World): Initiation[] {
  let l = logs.get(world);
  if (l === undefined) logs.set(world, (l = []));
  return l;
}

interface Config { power: string; startsPaused?: boolean; startsAttack?: boolean; scriptOnly?: boolean; activateOnBuild?: boolean }

/** The slot of an `fx.power` module of `obj`, or undefined. */
export function slotOf(world: World, obj: SimObject, power?: string): PowerSlot | undefined {
  return world.powers.slotsOf(obj).find((s) => power === undefined || s.def.id === power);
}

export const fxPowerFactory: ComponentFactory = {
  type: 'fx.power',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as Config;
    return {
      type: 'fx.power',
      key: `fx.power:${cfg.power}`,
      onCreate() {
        ctx.world.powers.register(obj, cfg.power, {
          initiate(target, source) {
            initiations(ctx.world).push({ tick: ctx.world.tick, object: obj.id, power: cfg.power, target, source });
          },
        }, { startsAttack: cfg.startsAttack === true, startsPaused: cfg.startsPaused === true, scriptOnly: cfg.scriptOnly === true });
      },
      onBuildComplete() {
        if (cfg.activateOnBuild === true) ctx.world.powers.onSpecialPowerCreation(obj);
      },
      writeHash() {},
    };
  },
};
