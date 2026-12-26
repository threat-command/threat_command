// Component config shapes of the engine's own components: types with no Zero Hour module behind them (no importer row, no INI key), added for the 2050 content. A Zero Hour pack never
// carries one. They are valid in a ruleset of schema gen.rules/5 and later, next to the GLA set (`validateRules.ts` `componentV5`, `applyOverlay.ts` `descriptorFor`). Same conventions as
// simComponentsV5.ts: engine names, the unit suffixes `convertUnits` reads (`Ms`, `PerSec`, `Percent`) where a field is a time or a rate, every field always present.
//
// Null Directive pilot P4 (docs/components/hack-power.md): hacking from the main building.
// Pure: type-only imports.

import type { ComponentConfigValidation, Desc } from './simComponents.ts';
import { validateWithDescriptor } from './simComponents.ts';
import type { ContainCoreConfig } from './simComponentsV2.ts';
import { containCore } from './simComponentsV2.ts';

export const SIM_COMPONENT_TYPES_ENGINE = ['container.hackers', 'power.hackPower'] as const;

export type SimComponentTypeEngine = (typeof SIM_COMPONENT_TYPES_ENGINE)[number];

export function isSimComponentTypeEngine(type: string): type is SimComponentTypeEngine {
  return (SIM_COMPONENT_TYPES_ENGINE as readonly string[]).includes(type);
}

/**
 * `container.hackers`: the main building's hacker slots. A transport-mode container (`containMax` 15, `allowInsideKindOf` the hacker kind); a rider inside cannot be damaged by anything, and when the
 * building falls the riders come out alive (set `damagePercentToUnits` to 0; the module also ignores any damage to its riders).
 */
export type ContainHackersConfig = ContainCoreConfig;

/** One thing a hack can switch off: every object of the target with any of the kinds or any of the components (never a list of names). */
export interface HackCategoryConfig { id: string; anyKind: string[]; anyComponent: string[] }

/**
 * `power.hackPower`: a special power that hacks one enemy player. Its length is `secondsPerHacker` for each hacker in the host's `container.hackers` at launch, at most `maxSeconds`; the target's
 * firewall (the `firewallUpgrades` it holds, listed by its own hack module) shortens it by `firewallPercentPerLevel` percent a level. A category switches off every object of the target in it
 * for that long; the reserved category `cash` takes `cashBasisPointsPerSecond` hundredths of a percent of the target's money for each second of the length and pays it to the hacker.
 */
export interface PowerHackPowerConfig {
  specialPower: string | null;
  startsPaused: boolean;
  scriptedSpecialPowerOnly: boolean;
  secondsPerHacker: number;
  maxSeconds: number;
  cashBasisPointsPerSecond: number;
  categories: HackCategoryConfig[];
  firewallUpgrades: string[];
  firewallPercentPerLevel: number;
  /** The player upgrade that unlocks the power (the faction's hack uplink): the power is locked (never ready, no launch) until it is owned. Null: the power is the structure's from the start. */
  requiresUpgrade: string | null;
  /** On unlocking, the power is ready at once (true: "ready on purchase") or starts its cooldown (false). */
  readyOnUnlock: boolean;
}

export interface SimComponentConfigsEngine {
  'container.hackers': ContainHackersConfig;
  'power.hackPower': PowerHackPowerConfig;
}

const num: Desc = { k: 'num' };
const bool: Desc = { k: 'bool' };
const str: Desc = { k: 'str' };
const strs: Desc = { k: 'arr', of: str };
const nstr: Desc = { k: 'nullable', of: str };
const arr = (of: Desc): Desc => ({ k: 'arr', of });
const obj = (props: { readonly [key: string]: Desc }): Desc => ({ k: 'obj', props });

export const COMPONENT_CONFIG_DESCRIPTORS_ENGINE: { readonly [T in SimComponentTypeEngine]: Desc } = {
  'container.hackers': containCore,
  'power.hackPower': obj({
    specialPower: nstr, startsPaused: bool, scriptedSpecialPowerOnly: bool,
    secondsPerHacker: num, maxSeconds: num, cashBasisPointsPerSecond: num,
    categories: arr(obj({ id: str, anyKind: strs, anyComponent: strs })),
    firewallUpgrades: strs, firewallPercentPerLevel: num, requiresUpgrade: nstr, readyOnUnlock: bool,
  }),
};

/** Checks the config of an engine component type against its descriptor. */
export function validateComponentConfigEngine(type: string, config: unknown): ComponentConfigValidation {
  if (!isSimComponentTypeEngine(type)) return { ok: false, errors: [{ path: '', message: `not an engine component type: ${type}` }] };
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ok: false, errors: [{ path: '', message: 'expected an object' }] };
  }
  return validateWithDescriptor(COMPONENT_CONFIG_DESCRIPTORS_ENGINE[type], config);
}
