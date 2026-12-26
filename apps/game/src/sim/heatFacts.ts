// Kiln's heat as the person's client is told it (docs/components/heat.md; the bar and the panel line in packages/client/src/ui/heatModel.ts). The heat itself rides in the snapshot
// (`Snapshot.heat`, one byte per object, every tick); this file gives the rest: each heat template's tiers, their damage, the burn and the cool-down point (`TemplateInfo.heat`, once
// at the start), and whether the person owns Coolant while the selection holds one of the person's heat units (`UiState.heat`, when it changes). Read from the world by the sim
// worker, never written; pure, so Node tests cover them. Nothing here moves a hash.
import type { SimObject, World } from '@threat-command/sim';
import type { HeatFacts } from '@threat-command/client/ui/heatModel';

/** The part of the `heat` config the client reads (packages/packs `HeatConfig`). */
interface HeatCfg { tiers: number[]; resumeFraction: number; burnPerSecond: number; coolantUpgrade: string; coolantFactor: number }

/** The heat facts of a template (for `TemplateInfo.heat`): its tiers with the damage each adds (the ruleset's weapon bonus rows `heat1` ..), the burn and the cool-down point. */
export function heatFactsOf(components: readonly { type: string; config: unknown }[], bonuses: readonly { condition: string; field: string; multiplier: number }[]): HeatFacts | undefined {
  const spec = components.find((c) => c.type === 'heat');
  if (spec === undefined) return undefined;
  const cfg = spec.config as HeatCfg;
  const bonus = cfg.tiers.map((_, i) => {
    const row = bonuses.find((b) => b.condition === `heat${i + 1}` && b.field === 'damage');
    return row === undefined ? 0 : Math.round((row.multiplier - 1) * 100);
  });
  return { tiers: [...cfg.tiers], bonus, resume: cfg.resumeFraction, burn: cfg.burnPerSecond, coolantFactor: cfg.coolantFactor };
}

/** The live heat component's config (the `HeatBody` holds it as `cfg`, a private field read structurally). */
const heatCfgOf = (o: SimObject): HeatCfg | undefined => (o.components.find((c) => c.type === 'heat') as unknown as { cfg?: HeatCfg } | undefined)?.cfg;

/** Whether the person owns Coolant, while the selection holds one of the person's heat units; undefined otherwise, so every other `ui` message is unchanged. */
export function heatSelectionOf(world: Pick<World, 'get' | 'players'>, person: number, ids: readonly number[]): { coolant: boolean } | undefined {
  for (const id of ids) {
    const o = world.get(id);
    if (o === undefined || o.owner !== person) continue;
    const cfg = heatCfgOf(o);
    if (cfg === undefined) continue;
    return { coolant: world.players[person]?.upgrades.has(cfg.coolantUpgrade) === true };
  }
  return undefined;
}
