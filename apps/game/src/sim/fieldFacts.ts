// Fray's field orders as the person's UI is told them (FI-5f UI; docs/components/wreck-tow.md, docs/components/scrap.md): for the selected own units, who can tow, who tows, whose wreck
// has no room to be set down, and for each kit they take its price, who has it and who stands near a place that fits kits; for every own Tinker with a wreck on the hitch, whether that
// wreck could be set down where it hangs. Read from the world by the sim worker, never written; pure functions of the world, so Node tests cover them.
//
// The verdicts are the sim's own: the clear-ground test is the tow component's (`WreckTow.groundClear`, the one `releaseWreck` asks) and the fitting-place test is the kit component's
// (`ScrapKits.fitsHere`, the one `fitKit` asks), so the bar cannot say "set it down" where the sim would refuse. The tow cursor's verdict repeats `WreckTow.order`'s refusals in its order.
import { hasStatus } from '@threat-command/sim';
import type { CommandRejectReason, SimObject, World } from '@threat-command/sim';
import type { FieldFacts, KitFacts, TowMark } from '@threat-command/client/ui/fieldOrders';

/** The part of the sim's `WreckTow` (packages/sim/src/scrap/tow.ts) the UI reads: the hitch, its config and the clear-ground test `release` uses. */
interface TowView { type: 'wreckTow'; hitched: number; cfg: { requiresUpgrade?: string }; granted(): boolean; groundClear(w: SimObject): boolean }
/** The part of `ScrapKits` (packages/sim/src/scrap/index.ts): the kits and prices, where they fit, and the fitting-place test `fitKit` uses. */
interface KitsView { type: 'scrapKits'; cfg: { kits: { upgrade: string; scrap: number }[]; fitAt: string[]; fitRange: number }; fitsHere(world: World, obj: SimObject): boolean }
/** The part of `WreckBody`: the Tinker that has it hitched, or 0. */
interface WreckView { type: 'wreck'; towedBy: number }

const towOf = (o: SimObject): TowView | undefined => o.components.find((c) => c.type === 'wreckTow') as unknown as TowView | undefined;
const kitsOf = (o: SimObject): KitsView | undefined => o.components.find((c) => c.type === 'scrapKits') as unknown as KitsView | undefined;
const wreckOf = (o: SimObject): WreckView | undefined => o.components.find((c) => c.type === 'wreck') as unknown as WreckView | undefined;
/** The sim's `gone` (scrap/index.ts): destroyed, dying or not yet built. */
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

/** The field facts of the selection, or undefined when it holds no own unit that tows or takes kits (so every other `ui` message, a Zero Hour one included, is unchanged). */
export function fieldFactsOf(world: World, person: number, selection: readonly number[]): FieldFacts | undefined {
  const own = [...selection].sort((a, b) => a - b).flatMap((id) => { const o = world.get(id); return o !== undefined && o.owner === person && !gone(o) ? [o] : []; });
  const player = world.players[person];
  let tow: FieldFacts['tow'] = null;
  const kits = new Map<string, KitFacts>();
  let fitAt: string[] = [];
  let fitRange = 0;
  for (const o of own) {
    const t = towOf(o);
    if (t !== undefined) {
      tow ??= { tinkers: [], granted: t.granted(), mode: t.cfg.requiresUpgrade ?? '', towing: [], blocked: [] };
      tow.tinkers.push(o.id);
      const w = t.hitched === 0 ? undefined : world.get(t.hitched);
      if (w !== undefined && !gone(w)) {
        tow.towing.push(o.id);
        if (!t.groundClear(w)) tow.blocked.push(o.id);
      }
    }
    const k = kitsOf(o);
    if (k !== undefined) {
      if (fitAt.length === 0) { fitAt = [...k.cfg.fitAt]; fitRange = k.cfg.fitRange; }
      const near = k.fitsHere(world, o);
      for (const { upgrade, scrap } of k.cfg.kits) {
        let f = kits.get(upgrade);
        if (f === undefined) { f = { kit: upgrade, price: scrap, takers: [], fitted: [], inReach: [] }; kits.set(upgrade, f); }
        f.takers.push(o.id);
        if (o.upgrades.has(upgrade)) f.fitted.push(o.id);
        else if (near) f.inReach.push(o.id);
      }
    }
  }
  if (tow === null && kits.size === 0) return undefined;
  return { scrap: player?.scrap ?? 0, tow, kits: [...kits.values()], fitAt, fitRange };
}

/** Every wreck the person's Tinkers have on the hitch, in ascending Tinker id, and whether it could be set down where it hangs now. Empty for a side that does not tow. */
export function towMarksOf(world: World, person: number): TowMark[] {
  const out: TowMark[] = [];
  for (const o of world.objects()) {
    if (o.owner !== person) continue;
    const t = towOf(o);
    if (t === undefined || t.hitched === 0 || gone(o)) continue;
    const w = world.get(t.hitched);
    if (w === undefined || gone(w)) continue;
    out.push({ tinker: o.id, wreck: w.id, clear: t.groundClear(w) });
  }
  return out.sort((a, b) => a.tinker - b.tinker);
}

/**
 * The Tow cursor's verdict for `actor` over `target`: null when the Tinker would set off for it, else the refusal `towWreck` gives (WreckTow.order: the grant, a wreck already on the
 * hitch, a target that is not a free wreck), in the same order.
 */
export function towVerdict(world: World, actor: SimObject | undefined, target: SimObject | undefined): CommandRejectReason | null {
  const t = actor === undefined ? undefined : towOf(actor);
  if (actor === undefined || t === undefined || gone(actor)) return 'invalidTarget';
  if (!t.granted()) return 'prerequisites';
  if (t.hitched !== 0) return 'busy';
  const body = target === undefined ? undefined : wreckOf(target);
  if (target === undefined || body === undefined || gone(target) || body.towedBy !== 0) return 'invalidTarget';
  return null;
}
