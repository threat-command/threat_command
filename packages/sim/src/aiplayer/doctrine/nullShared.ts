// What the Null Directive capstone rules share (rapidPrintSurge.ts, finalNotice.ts, foreclosure.ts, lien.ts; slice N10 of docs/plans/2050-generals-null-build.md): which powers a side's modules
// serve, found from the rules (the component a template carries and the effect it names) and not from the power's kind, because the three new cards share `power.nullCard` with Lean Draw and
// Overclock and a rule must press only the card it is written for. Nothing here draws from the random stream.

import type { ObjectView, PowerSlot, SpecialPowerDef } from '../../contracts';
import type { AiPlayer } from '../player';
import { isAlive, isUnderConstruction } from '../objects';
import { isDisabled } from './kilnShared';

/** The `specialPower` ids of every power component of `type` (and, for `power.nullCard`, of `effect`) in the content, in id order. Built once per content's template list. */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const idsCache = new WeakMap<object, Map<string, readonly string[]>>();
function idsOf(ai: AiPlayer, type: string, effect: string | null): readonly string[] {
  const key = ai.w.content.templates as unknown as object;
  let byKind = idsCache.get(key);
  if (byKind === undefined) idsCache.set(key, (byKind = new Map()));
  const k = `${type}|${effect ?? ''}`;
  let ids = byKind.get(k);
  if (ids === undefined) {
    const found = new Set<string>();
    for (const t of ai.w.content.templates) {
      for (const c of t.components) {
        if (c.type !== type) continue;
        const cfg = c.config as unknown as { specialPower?: string | null; effect?: string };
        if (effect !== null && cfg.effect !== effect) continue;
        if (typeof cfg.specialPower === 'string') found.add(cfg.specialPower);
      }
    }
    byKind.set(k, (ids = [...found].sort()));
  }
  return ids;
}

/** The power defs served by a module of component `type` (with `effect` for `power.nullCard`), in id order. */
export function capstoneDefs(ai: AiPlayer, type: string, effect: string | null): SpecialPowerDef[] {
  const out: SpecialPowerDef[] = [];
  for (const id of idsOf(ai, type, effect)) {
    const def = ai.w.content.specialPowers.get(id);
    if (def !== undefined) out.push(def);
  }
  return out;
}

/** A module of the side that can be pressed now: finished, enabled, ready, not just refused, and the science of its card held. In ascending object id. */
export function readyModules(ai: AiPlayer, defs: readonly SpecialPowerDef[], refused: (id: number) => boolean): { slot: PowerSlot; def: SpecialPowerDef; host: ObjectView }[] {
  const out: { slot: PowerSlot; def: SpecialPowerDef; host: ObjectView }[] = [];
  const sciences = ai.w.players[ai.player]?.sciences;
  for (const def of defs) {
    if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
    for (const slot of [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id)) {
      const host = ai.tv.mineById.get(slot.object.id);
      if (host === undefined || !isAlive(host) || isUnderConstruction(host) || host.containedBy !== null || isDisabled(host) || !slot.isReady() || refused(host.id)) continue;
      out.push({ slot, def, host });
    }
  }
  return out;
}

/** The effect of the `power.nullCard` component of `o` that serves power `defId`, or undefined when it has none. */
export function nullCardEffectOf(o: ObjectView, defId: string): string | undefined {
  for (const c of o.components) {
    if (c.type !== 'power.nullCard') continue;
    const cfg = (c as unknown as { config?: () => { specialPower?: string | null; effect?: string } }).config?.();
    if (cfg?.specialPower === defId) return cfg.effect;
  }
  return undefined;
}
