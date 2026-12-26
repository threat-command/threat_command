// `gameData.hooks` of gen.rules/6 (two-paths TP3, docs/formats/ruleset-v6.md): the engine's named upgrade and template slots, filled with the ruleset ids of Zero Hour's
// objects. This is the one place the engine's slots meet Zero Hour's names: the sim reads the ids, never the names.
import type { GameDataHooksV6 } from '@threat-command/packs';

/** The Zero Hour names behind each slot (`ThingTemplate`/`Upgrade` names in the stock INI), without the pack prefix. */
export const ZERO_HOUR_HOOK_NAMES = {
  veteranUpgrade: { kind: 'upgrade', name: 'Upgrade_Veterancy_VETERAN' },
  eliteUpgrade: { kind: 'upgrade', name: 'Upgrade_Veterancy_ELITE' },
  heroicUpgrade: { kind: 'upgrade', name: 'Upgrade_Veterancy_HEROIC' },
  nationalismUpgrade: { kind: 'upgrade', name: 'Upgrade_Nationalism' },
  fanaticismUpgrade: { kind: 'upgrade', name: 'Upgrade_Fanaticism' },
  workerSupplyBoostUpgrade: { kind: 'upgrade', name: 'Upgrade_GLAWorkerShoes' },
  bridgeTemplate: { kind: 'object', name: 'GenericBridge' },
} as const satisfies Record<keyof GameDataHooksV6, { kind: 'upgrade' | 'object'; name: string }>;

/**
 * The hooks of a pack from the ids it defines: the id `<prefix><name>` when the pack has it, else a single id that ends with `.<name>` (a pack of another prefix), else null.
 * `upgradeIds` and `objectIds` are the ids of the pack's `upgrades` and `objects` files.
 */
export function deriveHooks(upgradeIds: Iterable<string>, objectIds: Iterable<string>, prefix = 'zh.'): GameDataHooksV6 {
  const ids = { upgrade: [...upgradeIds], object: [...objectIds] };
  const find = (kind: 'upgrade' | 'object', name: string): string | null => {
    const list = ids[kind];
    const exact = `${prefix}${name}`;
    if (list.includes(exact)) return exact;
    const suffixed = list.filter((id) => id.endsWith(`.${name}`));
    return suffixed.length === 1 ? (suffixed[0] as string) : null;
  };
  const out = {} as Record<keyof GameDataHooksV6, string | null>;
  for (const slot of Object.keys(ZERO_HOUR_HOOK_NAMES) as (keyof GameDataHooksV6)[]) out[slot] = find(ZERO_HOUR_HOOK_NAMES[slot].kind, ZERO_HOUR_HOOK_NAMES[slot].name);
  return out;
}
