// The 2050 Taps as the person's UI is told them (docs/components/tap.md "Events"; FI-5d): the enemy structures the person taps, the person's own structures whose enemy Tap a detector
// has marked, the count against the limit, and what the person's side needs to act (its Tap's effect, and that any hacker clears an enemy Tap with no upgrade). Read from the world by the sim worker;
// pure functions of the world, so Node tests cover them.
//
// Hidden information: an enemy Tap that no detector of the person has marked is in nothing here. `marked` lists only the person's structures with a marked Tap, and `mine` only the
// person's own Taps. The flush facts are the person's own side, never the tapper's.
import type { SimContent, SimObject, World } from '@threat-command/sim';
import type { TapFacts, TapEffect } from './protocol';

/** The part of the sim's `TapBody` the UI reads (packages/sim/src/tap/index.ts): the structure it is in (0: free), the sticky mark and the config. */
interface TapView { type: 'tap'; building: number; marked: boolean; cfg: { effect: TapEffect; limit: number } }

const tapOf = (o: SimObject): TapView | undefined => o.components.find((c): c is typeof c & TapView => c.type === 'tap') as TapView | undefined;

/** What a side's Taps are, from the ruleset: the first hacker its starting building and units can reach through their command sets. */
export interface SideTaps { effect: TapEffect; limit: number; hacker: string }

/** The Tap facts of a side (`faction`): its hacker, what its Tap does, Undefined for a side with no hacker (every Zero Hour side). */
export function sideTaps(content: Pick<SimContent, 'template' | 'commandSets' | 'commands' | 'factions'>, faction: string): SideTaps | undefined {
  const f = content.factions.get(faction);
  if (f === undefined) return undefined;
  const seen = new Set<string>();
  const queue: string[] = [...(f.startingBuilding === null ? [] : [f.startingBuilding]), ...f.startingUnits];
  let found: SideTaps | undefined;
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    const t = content.template(id);
    if (t === undefined) continue;
    const tap = t.components.find((c) => c.type === 'tap');
    if (tap !== undefined && found === undefined) {
      const cfg = tap.config as { effect: TapEffect; limit: number };
      found = { effect: cfg.effect, limit: cfg.limit, hacker: t.id };
    }
    const sets: string[] = t.commandSet === null ? [] : [t.commandSet];
    for (const c of t.components) {
      if (c.type === 'upgrade.commandSet') {
        const set = (c.config as { commandSet?: string | null }).commandSet;
        if (typeof set === 'string') sets.push(set);
      }
    }
    for (const setId of sets) {
      for (const slot of content.commandSets.get(setId)?.slots ?? []) {
        const cmd = content.commands.get(slot.command);
        if (cmd?.object != null) queue.push(cmd.object);
      }
    }
  }
  return found;
}

/** The person's Tap facts this tick, or undefined for a side with no Taps. Ascending object ids throughout. */
export function tapFactsOf(world: Pick<World, 'objects' | 'get'>, person: number, side: SideTaps | undefined): TapFacts | undefined {
  if (side === undefined) return undefined;
  const mine: number[] = [];
  const marked: number[] = [];
  for (const o of world.objects()) {
    const t = tapOf(o);
    if (t === undefined || t.building === 0) continue; // `end` sets 0 before the hacker dies, so a building of 0 is every gone Tap
    const b = world.get(t.building);
    if (b === undefined) continue;
    if (o.owner === person) mine.push(t.building);
    else if (b.owner === person && t.marked && !marked.includes(b.id)) marked.push(b.id);
  }
  mine.sort((a, b) => a - b);
  marked.sort((a, b) => a - b);
  return { mine, marked, count: mine.length, limit: side.limit, effect: side.effect };
}
