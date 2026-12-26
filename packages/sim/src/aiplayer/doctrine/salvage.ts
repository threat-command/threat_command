// The Bandit's tow missions (docs/plans/fi-6c-ai.md R5; the engine is scrap/tow.ts, docs/components/wreck-tow.md). A doctrine pass (passes.ts): it owns its missions and holds their Bandits.
//
// A Bandit is a `wreckTow` with no grant (the Tinker's wall has one). It runs two missions, rescue first (a living unit is the more urgent):
//   rescue   an own ground vehicle that is disabled (not `held`) within `RESCUE_REACH` of the Bandit, with an armed enemy within `GUN_REACH` of it. The Bandit drags it to the drop
//            point beside its nearest Chop Shop and lets it go there. A vehicle is set down anywhere, so there is no yield.
//   salvage  a vehicle wreck with scrap, within `WRECK_REACH` of the Chop Shop, with enough life left for the trip at the capped speed, no armed enemy within `GUN_REACH`, and not
//            claimed by the Tinker wall (`Abilities.wallClaims`, read only). The Bandit drags it to the drop point, where the engine breaks it up for the yield.
// One mission per Bandit. A refused release steps the Bandit `TOW_STEP` further out, `TOW_TRIES` times, then the thing is let go where it hangs (as the wall does). A mission that has
// run `TOW_MAX_TICKS` is let go where it hangs too. `aiRule` `banditSalvage` is emitted when a salvaged wreck is broken up, `banditRescue` when a vehicle is set down at the Chop Shop.
//
// Determinism: Bandits are scanned in ascending id order at `(id + tick) % SCAN_TICKS`; ties go to the lower id; distances are compared squared; no random draw. Plain data, saved and
// hashed while a mission is open (a pass with nothing to decide writes nothing).

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import type { WreckTowConfig } from '@threat-command/packs/sim';
import { disabledBit } from '@threat-command/packs/sim';
import { persistClasses } from '../../persist/registry';
import { boundingCircleRadius } from '../../spatial/geometry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { shootsGround } from '../powers';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { TOW_FETCH_TICKS, TOW_MAX_TICKS, TOW_SPOT_ARRIVE, TOW_STEP, TOW_TRIES } from './tow';

/** A Bandit looks for work once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** A rescue takes a disabled vehicle within this of the Bandit; a salvage takes a wreck within this of its Chop Shop (world units). */
const RESCUE_REACH = 600;
const WRECK_REACH = 900;
/** An armed enemy within this of the wreck or the vehicle stops the Bandit taking it. */
const GUN_REACH = 300;
/** The drop point sits this far beyond the Chop Shop's edge, on the Bandit's side: inside the engine's yield range (`deliverRange`, 80). */
const DROP_OFFSET = 20;

/** One Bandit mission. Plain data, saved and hashed while open. */
export interface SalvageMission {
  readonly bandit: ObjectId;
  /** The wreck, or the own vehicle, on the hitch. */
  readonly target: ObjectId;
  readonly kind: 'wreck' | 'vehicle';
  /** The Chop Shop the drop point is beside. */
  readonly shop: ObjectId;
  /** `fetch`: the Bandit walks to the target. `carry`: it drives to the drop point. `place`: it has ordered the release. */
  state: 'fetch' | 'carry' | 'place';
  /** Let go where it hangs: the release was refused `TOW_TRIES` times, or the mission ran `TOW_MAX_TICKS`. */
  dropping: boolean;
  /** Refused releases at the current drop point. */
  tries: number;
  /** The drop point, and the unit vector out from the Chop Shop that a refused release steps along. */
  spot: Vec2;
  readonly out: Vec2;
  /** The tick the state was entered, and the tick the mission began. */
  since: number;
  readonly start: number;
}

/** The wreck component of a view, as far as the pass reads it (scrap/index.ts `WreckBody`). */
interface WreckView { readonly scrap: number; readonly expireTick: number; readonly towedBy: number; readonly deadTemplate: string | null }
const wreckOf = (o: ObjectView): WreckView | undefined => o.components.find((c) => c.type === 'wreck') as unknown as WreckView | undefined;
/** The tower's tow config, or undefined when it has none. */
const towCfgOf = (o: ObjectView): WreckTowConfig | undefined => (o.template.components.find((c) => c.type === 'wreckTow') as unknown as { config?: WreckTowConfig } | undefined)?.config;
/** The wreck a tower has on its hitch (0: none). */
const hitchOf = (o: ObjectView): number => (o.components.find((c) => c.type === 'wreckTow') as unknown as { hitched?: number } | undefined)?.hitched ?? 0;

const HELD = 1 << disabledBit('held');
/** Disabled by any type but `held` (an object inside a transport is not a tow target). */
const disabledExceptHeld = (o: ObjectView): boolean => Array.from(o.disabled).some((word, i) => ((i === 0 ? word & ~HELD : word) !== 0));
const idle = (o: ObjectView): boolean => o.slots.ai === undefined || o.slots.ai.isIdle();
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const near = (a: Vec2, b: Vec2, r: number): boolean => dist2(a, b) <= r * r;

/** A Bandit: a tower with no grant. */
const isBandit = (o: ObjectView): boolean => isUnit(o) && towCfgOf(o) !== undefined && towCfgOf(o)?.requiresUpgrade === undefined;

/** An armed enemy (a unit or structure that shoots ground) within `r` of `p`. */
function armedFoeNear(ai: AiPlayer, p: Vec2, r: number): boolean {
  for (const o of ai.w.objects()) {
    if (!isAlive(o) || isUnderConstruction(o) || o.owner === ai.player || o.owner === 0) continue;
    if (ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (near(o.pos, p, r) && shootsGround(ai, o)) return true;
  }
  return false;
}

/** The nearest finished Chop Shop of this player (a `deliverAt` structure), ties to the lower id; null when there is none. */
function nearestShop(ai: AiPlayer, b: ObjectView, at: readonly string[]): ObjectView | null {
  let best: ObjectView | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of ai.tv.mine) {
    if (!isStructure(o) || !isAlive(o) || isUnderConstruction(o) || !at.includes(o.template.id)) continue;
    const d = dist2(o.pos, b.pos);
    if (d < bestD || (d === bestD && best !== null && o.id < best.id)) { best = o; bestD = d; }
  }
  return best;
}

/** The drop point beside a Chop Shop, on the Bandit's side, and the unit vector out from the Chop Shop toward the Bandit. */
function dropOf(shop: ObjectView, from: Vec2): { spot: Vec2; out: Vec2 } {
  const dx = from.x - shop.pos.x;
  const dy = from.y - shop.pos.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  const out = len > 0 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 };
  const r = boundingCircleRadius(shop.geometry) + DROP_OFFSET;
  return { spot: { x: shop.pos.x + out.x * r, y: shop.pos.y + out.y * r }, out };
}

export class SalvagePass implements DoctrinePass {
  readonly name = 'salvage';
  /** The open missions, by Bandit. Saved and hashed only while one is open. */
  readonly byBandit = new Map<ObjectId, SalvageMission>();

  holds(id: ObjectId): boolean {
    return this.byBandit.has(id);
  }

  missions(): readonly PassMission[] {
    return [...this.byBandit.values()].sort((a, b) => a.bandit - b.bandit).map((m) => ({ pass: this.name, unit: m.bandit, start: m.start }));
  }

  update(ctx: PassContext): void {
    for (const m of [...this.byBandit.values()].sort((a, b) => a.bandit - b.bandit)) this.step(ctx, m);
    const ai = ctx.ai;
    for (const b of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if ((b.id + ctx.tick) % SCAN_TICKS !== 0 || this.byBandit.has(b.id) || !isBandit(b) || b.containedBy !== null || disabledExceptHeld(b) || hitchOf(b) !== 0) continue;
      if (!idle(b) || ai.doctrine.abilities.passHolds(b.id)) continue;
      this.scan(ctx, b);
    }
  }

  /** An idle Bandit takes a rescue first, then the most valuable wreck in reach of its Chop Shop. */
  private scan(ctx: PassContext, b: ObjectView): void {
    const cfg = towCfgOf(b);
    if (cfg === undefined) return;
    const shop = nearestShop(ctx.ai, b, cfg.deliverAt ?? []);
    if (shop === null) return;
    const vehicle = cfg.ownDisabled === true ? this.vehicleFor(ctx.ai, b) : null;
    if (vehicle !== null) { this.start(ctx, b, vehicle, 'vehicle', shop); return; }
    const wreck = this.wreckFor(ctx, b, shop, cfg);
    if (wreck !== null) this.start(ctx, b, wreck, 'wreck', shop);
  }

  /** The nearest own disabled ground vehicle within `RESCUE_REACH` of the Bandit that an armed enemy is near and no tower of ours has on its hitch. */
  private vehicleFor(ai: AiPlayer, b: ObjectView): ObjectView | null {
    const mine = [...ai.tv.mine].sort((x, y) => x.id - y.id);
    const hitched = new Set(mine.map(hitchOf).filter((id) => id !== 0));
    let best: ObjectView | null = null;
    let bestD = RESCUE_REACH * RESCUE_REACH;
    for (const v of mine) {
      if (v.id === b.id || !isUnit(v) || !isAlive(v) || v.containedBy !== null || v.layer !== 'ground' || !v.template.kinds.includes('vehicle')) continue;
      if (!disabledExceptHeld(v) || hitched.has(v.id) || this.targeted(v.id)) continue;
      const d = dist2(v.pos, b.pos);
      if (d > bestD || !armedFoeNear(ai, v.pos, GUN_REACH)) continue;
      best = v;
      bestD = d;
    }
    return best;
  }

  /**
   * The vehicle wreck with the most scrap that the Bandit can take to the Chop Shop: within `WRECK_REACH` of it, with life left for the trip at the Bandit's capped speed (the
   * walk to the wreck and the drag to the drop point), no armed enemy near, not claimed by the wall, and not already a mission's target.
   */
  private wreckFor(ctx: PassContext, b: ObjectView, shop: ObjectView, cfg: WreckTowConfig): ObjectView | null {
    const ai = ctx.ai;
    const perTick = b.slots.locomotion?.maxSpeed?.() ?? 0;
    const capped = perTick * (cfg.speedPercent / 100);
    if (capped <= 0) return null;
    const claims = ai.doctrine.abilities.wallClaims();
    const drop = dropOf(shop, b.pos).spot;
    let best: ObjectView | null = null;
    let bestScrap = 0;
    for (const w of [...ai.w.objects()].sort((x, y) => x.id - y.id)) {
      const body = wreckOf(w);
      if (body === undefined || !isAlive(w) || body.scrap <= 0 || body.towedBy !== 0 || body.deadTemplate === null) continue;
      if (claims.has(w.id) || this.targeted(w.id)) continue;
      if (!ai.w.content.template(body.deadTemplate)?.kinds.includes('vehicle')) continue;
      if (dist2(w.pos, shop.pos) > WRECK_REACH * WRECK_REACH || armedFoeNear(ai, w.pos, GUN_REACH)) continue;
      const trip = Math.sqrt(dist2(b.pos, w.pos)) + Math.sqrt(dist2(w.pos, drop));
      if ((body.expireTick - ctx.tick) * capped < trip) continue;
      if (body.scrap > bestScrap) { best = w; bestScrap = body.scrap; }
    }
    return best;
  }

  /** Whether an open mission has this object on its hitch. */
  private targeted(id: ObjectId): boolean {
    for (const m of this.byBandit.values()) if (m.target === id) return true;
    return false;
  }

  private start(ctx: PassContext, b: ObjectView, t: ObjectView, kind: 'wreck' | 'vehicle', shop: ObjectView): void {
    const { spot, out } = dropOf(shop, b.pos);
    this.byBandit.set(b.id, { bandit: b.id, target: t.id, kind, shop: shop.id, state: 'fetch', dropping: false, tries: 0, spot, out, since: ctx.tick, start: ctx.tick });
    ctx.issue({ type: 'towWreck', player: ctx.ai.player, objects: [b.id], target: t.id });
  }

  /** One mission, once per tick: the hitch, the drive, the release, and the end. */
  private step(ctx: PassContext, m: SalvageMission): void {
    const tick = ctx.tick;
    const b = ctx.ai.w.get(m.bandit);
    if (b === undefined || !isAlive(b)) { this.byBandit.delete(m.bandit); return; }
    const t = ctx.ai.w.get(m.target);
    const gone = t === undefined || !isAlive(t);
    if (m.state === 'fetch') {
      if (!gone && hitchOf(b) === m.target) { m.state = 'carry'; m.since = tick; this.move(ctx, b, m.spot); return; }
      const body = gone || m.kind !== 'wreck' ? undefined : wreckOf(t);
      const taken = m.kind === 'wreck' && (gone || body === undefined || body.towedBy !== 0);
      if (gone || taken || ctx.refused(b.id) || tick - m.since > TOW_FETCH_TICKS) { this.end(ctx, m, b); }
      return;
    }
    if (m.state === 'place') {
      if (hitchOf(b) === m.target) {
        if (ctx.refused(b.id)) this.refusedRelease(ctx, m, b, tick);
        return;
      }
      // released: a wreck that is gone was broken up at the Chop Shop; a vehicle that is still there was set down
      if (!m.dropping && m.kind === 'wreck' && gone) this.emit(ctx, 'banditSalvage', b);
      if (!m.dropping && m.kind === 'vehicle' && !gone) this.emit(ctx, 'banditRescue', b);
      this.byBandit.delete(m.bandit);
      ctx.rejoin(b.id);
      return;
    }
    // carry: the target is on the hitch and the Bandit drives to the drop point
    if (gone || hitchOf(b) !== m.target) { this.byBandit.delete(m.bandit); ctx.rejoin(b.id); return; } // gone, or let go by the engine (the disable ended, or it was taken)
    if (!m.dropping && tick - m.start > TOW_MAX_TICKS) { m.dropping = true; m.tries = 0; m.spot = { x: b.pos.x, y: b.pos.y }; }
    if (near(b.pos, m.spot, TOW_SPOT_ARRIVE)) {
      m.state = 'place';
      m.since = tick;
      ctx.issue({ type: 'releaseWreck', player: ctx.ai.player, objects: [b.id] });
      return;
    }
    if (idle(b)) this.move(ctx, b, m.spot);
  }

  /** A refused release: the Bandit steps `TOW_STEP` further out and tries again; after `TOW_TRIES` refusals the thing is let go where it hangs. */
  private refusedRelease(ctx: PassContext, m: SalvageMission, b: ObjectView, tick: number): void {
    m.tries += 1;
    if (!m.dropping && m.tries >= TOW_TRIES) { m.dropping = true; m.tries = 0; }
    m.spot = { x: m.spot.x + m.out.x * TOW_STEP, y: m.spot.y + m.out.y * TOW_STEP };
    m.state = 'carry';
    m.since = tick;
    this.move(ctx, b, m.spot);
  }

  /** A mission that ends before its release (refused, taken, or gone): the Bandit stops where it stands, then goes back to its team's order (nothing if it has none). */
  private end(ctx: PassContext, m: SalvageMission, b: ObjectView): void {
    this.byBandit.delete(m.bandit);
    this.move(ctx, b, b.pos);
    ctx.rejoin(b.id);
  }

  private move(ctx: PassContext, b: ObjectView, to: Vec2): void {
    ctx.issue({ type: 'move', player: ctx.ai.player, objects: [b.id], to: { x: Math.round(to.x), y: Math.round(to.y) } });
  }

  private emit(ctx: PassContext, rule: string, b: ObjectView): void {
    ctx.ai.emit({ type: 'aiRule', player: ctx.ai.player, rule, source: b.id });
  }

  writeHash(h: HashWriter): void {
    if (this.byBandit.size === 0) return;
    h.u32(this.byBandit.size);
    for (const id of [...this.byBandit.keys()].sort((a, b) => a - b)) {
      const m = this.byBandit.get(id) as SalvageMission;
      h.i32(m.bandit); h.i32(m.target); h.str(m.kind); h.i32(m.shop); h.str(m.state); h.u8(m.dropping ? 1 : 0); h.i32(m.tries);
      h.f64(m.spot.x); h.f64(m.spot.y); h.f64(m.out.x); h.f64(m.out.y); h.i32(m.since); h.i32(m.start);
    }
  }
}

// Save/load: the pass's state is plain data and is saved with the doctrine (the registry, as abilities.ts does).
persistClasses(SalvagePass);
