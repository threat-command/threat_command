// Owner: WP-A. The shared shape of the upgrade modules (EA `UpgradeModule` / `UpgradeMux`, plan 3.6): the config's
// trigger / conflict / removal fields become the `UpgradeModuleHandle` the kernel mux (`core/upgradeMux.ts`) drives, and each
// module type supplies only its effect. A config without the mux fields is the unconverted `{}` of a v1 ruleset: the module
// stays inert (it would otherwise fire at once, having no triggers). Spec: docs/components/upgrades.md.

import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, UpgradeModuleHandle, World } from '../contracts';
import { persistClasses } from '../persist/registry';

/** `UpgradeMuxData`: the four fields every upgrade module's config carries (`gen.rules/2`, `UpgradeMuxConfig` in `@threat-command/packs`). */
export interface MuxConfig {
  triggeredBy: readonly string[];
  conflictsWith: readonly string[];
  removesUpgrades: readonly string[];
  requiresAllTriggers: boolean;
}

export function isMuxConfig(c: unknown): c is MuxConfig {
  return typeof c === 'object' && c !== null && Array.isArray((c as MuxConfig).triggeredBy);
}

/** What a module type contributes: its effect, an optional undo (EA never undoes; only used where state must stay consistent), extra hooks and state. */
export interface UpgradeEffect {
  apply(ctx: Ctx): void;
  reset?(ctx: Ctx): void;
  /** The module's own mutable state (beyond `executed`), in a fixed order. */
  hash?(h: HashWriter): void;
  /** Extra component members (death or economy hooks). */
  members?: Partial<Component>;
}

export type EffectBuilder<C extends MuxConfig> = (obj: SimObject, config: C, world: World, key: string) => UpgradeEffect;

class MuxHandle implements UpgradeModuleHandle {
  executed = false;
  readonly triggeredBy: readonly string[];
  readonly conflictsWith: readonly string[];
  readonly requiresAll: boolean;
  readonly removes: readonly string[];
  readonly reset?: (ctx: Ctx) => void;

  constructor(cfg: MuxConfig, private readonly effect: UpgradeEffect) {
    this.triggeredBy = cfg.triggeredBy;
    this.conflictsWith = cfg.conflictsWith ?? [];
    this.requiresAll = cfg.requiresAllTriggers === true;
    this.removes = cfg.removesUpgrades ?? [];
    const undo = effect.reset;
    if (undo !== undefined) this.reset = (ctx: Ctx) => undo(ctx);
  }

  apply(ctx: Ctx): void {
    this.effect.apply(ctx);
  }
}

/** A factory for one upgrade module type. */
export function upgradeFactory<C extends MuxConfig>(type: string, build: EffectBuilder<C>): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      const key = ctx.template.components.find((c) => c.type === type)?.key ?? type;
      if (!isMuxConfig(config)) return { type, key, writeHash: () => {} };
      // persist: derived - the effect is held by the MuxHandle, the component's `upgrade` field
      const effect = build(obj, config as C, ctx.world, key);
      const handle = new MuxHandle(config, effect);
      return {
        type,
        key,
        upgrade: handle,
        ...effect.members,
        writeHash(h: HashWriter): void {
          h.bool(handle.executed);
          effect.hash?.(h);
        },
      };
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(MuxHandle);
