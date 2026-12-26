// The Razor rule of the 2050 AI (docs/plans/fi-6c-ai.md, R2; the Razor's Launch and its verdict: docs/components/launch-passenger.md). A pass (passes.ts), so its state lives here.
//
// Load (a mission, the medevac shape): a Razor with room and no Tick aboard orders the nearest free Tick of its own team within `LOAD_REACH` to enter it. The Tick takes no order of its team
// while it is on the way (`holds`). The mission ends when the Tick is aboard, when its Razor or it has died, when `LOAD_MAX_TICKS` have passed, or when the sim refuses the order (the Tick then
// waits `WAIT_TICKS` before it is asked again).
// Launch: a Razor with a Tick aboard, and its Launch ready, throws the Tick at the most costly enemy ground vehicle within `LAUNCH_REACH` that the landing latch would take (checked on the vehicle, see `launch`)
// and that the Launch's own verdict takes at the vehicle's place (`powerTargetVerdict`). The cost must be at least `VALUABLE`; a tie goes to the lower id. A miss lands a free Tick,
// which the latch hunt (teamRules, R1) can use.
//
// Determinism: no random draw, ids in ascending order, squared distances, each Razor looked at in its own slot of the scan interval. Nothing is hashed while no mission or wait is open.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import { shieldHides } from '../world';
import type { PassContext, PassMission } from './passes';

/** A free Tick is ordered into a Razor from this far (world units). */
const LOAD_REACH = 300;
/** A loaded Razor throws its Tick at a vehicle this far from it (world units). */
const LAUNCH_REACH = 250;
/** A launch target costs at least this much (credits). */
const VALUABLE = 500;
/** A boarding that has not finished after this many ticks is dropped (600 ticks, 20 s). */
const LOAD_MAX_TICKS = 600;
/** A Tick the sim refused to board is not asked again for this many ticks (5 s). */
const WAIT_TICKS = 150;
/** A Razor is looked at once in this many ticks, at its own offset (its id). Same interval as abilities.ts. */
const SCAN_TICKS = 15;

/** A Tick ordered into a Razor: the Razor and the tick the order was given. */
interface Load {
  readonly razor: ObjectId;
  readonly start: number;
}

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const byId = (a: ObjectView, b: ObjectView): number => a.id - b.id;

/** A unit with the latch mechanic (a Tick, by what it carries, not by its name). */
const latcher = (o: ObjectView): boolean => o.template.components.some((c) => c.type === 'latch');
const isDisabledNow = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const isGroundVehicle = (o: ObjectView): boolean => isUnit(o) && o.template.kinds.includes('vehicle') && !o.template.kinds.includes('aircraft');

export class RazorPass {
  readonly name = 'razor';
  /** The Ticks ordered into a Razor, by Tick. Saved; hashed only while non-empty. */
  readonly loads = new Map<ObjectId, Load>();
  /** A Tick the sim refused to board, and the tick it may be ordered again. Saved; hashed only while non-empty. */
  readonly waits = new Map<ObjectId, number>();

  update(ctx: PassContext): void {
    this.settle(ctx);
    const ai = ctx.ai;
    const defs = [...ai.w.content.specialPowers.values()].filter((d) => d.power === 'razorLaunch').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const def of defs) {
      for (const slot of [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id)) {
        const razor = slot.object;
        if ((razor.id + ctx.tick) % SCAN_TICKS !== 0 || !isUnit(razor) || !isAlive(razor) || isUnderConstruction(razor) || razor.containedBy !== null || isDisabledNow(razor)) continue;
        const rider = this.riderOf(ctx, razor);
        if (rider === undefined) this.load(ctx, razor);
        else if (slot.isReady() && !ctx.backedOff(razor.id)) this.launch(ctx, def, razor, rider);
      }
    }
  }

  writeHash(h: HashWriter): void {
    if (this.loads.size === 0 && this.waits.size === 0) return;
    h.i32(this.loads.size);
    for (const [id, l] of [...this.loads].sort((a, b) => a[0] - b[0])) { h.i32(id); h.i32(l.razor); h.i32(l.start); }
    h.i32(this.waits.size);
    for (const [id, until] of [...this.waits].sort((a, b) => a[0] - b[0])) { h.i32(id); h.i32(until); }
  }

  holds(id: ObjectId): boolean {
    return this.loads.has(id);
  }

  missions(): readonly PassMission[] {
    return [...this.loads].sort((a, b) => a[0] - b[0]).map(([unit, l]) => ({ pass: this.name, unit, start: l.start }));
  }

  /** Ends the loads that are done, dead, late or refused, and lets the waits run out. */
  private settle(ctx: PassContext): void {
    const ai = ctx.ai;
    for (const [id, l] of [...this.loads].sort((a, b) => a[0] - b[0])) {
      const t = ai.w.get(id);
      const r = ai.w.get(l.razor);
      const refused = ctx.refused(id);
      const over = ctx.tick - l.start > LOAD_MAX_TICKS;
      const ended = t === undefined || !isAlive(t) || t.containedBy !== null || r === undefined || !isAlive(r);
      if (!refused && !over && !ended) continue;
      this.loads.delete(id);
      if (refused) this.waits.set(id, ctx.tick + WAIT_TICKS);
      if (t !== undefined && isAlive(t) && t.containedBy === null) ctx.rejoin(id); // a load that did not finish: the Tick goes back to its team's order
    }
    for (const [id, until] of [...this.waits].sort((a, b) => a[0] - b[0])) if (until <= ctx.tick) this.waits.delete(id);
  }

  /** The Tick aboard the Razor, or undefined. */
  private riderOf(ctx: PassContext, razor: ObjectView): ObjectView | undefined {
    const id = razor.slots.contain?.passengers()[0];
    return id === undefined ? undefined : ctx.ai.w.get(id);
  }

  /** A Razor with room and no Tick aboard orders the nearest free Tick of its team within `LOAD_REACH` into it. */
  private load(ctx: PassContext, razor: ObjectView): void {
    const ai = ctx.ai;
    const contain = razor.slots.contain;
    if (contain === undefined || contain.capacity() === 0 || contain.passengers().length > 0) return;
    if ([...this.loads.values()].some((l) => l.razor === razor.id)) return;
    const team = this.teamOf(ctx, razor.id);
    if (team === null) return;
    const reach2 = LOAD_REACH * LOAD_REACH;
    let best: ObjectView | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const t of [...ai.tv.mine].sort(byId)) {
      if (!latcher(t) || !isAlive(t) || isUnderConstruction(t) || t.containedBy !== null || isDisabledNow(t) || this.loads.has(t.id)) continue;
      if (this.waits.has(t.id) || this.teamOf(ctx, t.id) !== team) continue;
      const d = dist2(t.pos, razor.pos);
      if (d > reach2 || d >= bestD) continue;
      best = t;
      bestD = d;
    }
    if (best === null) return;
    ctx.issue({ type: 'enter', player: ai.player, objects: [best.id], target: razor.id });
    this.loads.set(best.id, { razor: razor.id, start: ctx.tick });
  }

  /**
   * A loaded Razor throws its Tick at the most costly enemy ground vehicle the landing latch would take and the Launch's verdict accepts. The landing latch's own refusal
   * (`LatchBody.refusal`) cannot be asked from here: it refuses a Tick that is inside something, and the Tick is inside the Razor. So the vehicle is checked the way that refusal checks it:
   * an enemy vehicle that is not an aircraft or a boat, not inside anything, not under construction, and not already held (a held vehicle is disabled).
   */
  private launch(ctx: PassContext, def: SpecialPowerDef, razor: ObjectView, rider: ObjectView): void {
    const ai = ctx.ai;
    if (!latcher(rider)) return;
    const reach2 = LAUNCH_REACH * LAUNCH_REACH;
    let best: ObjectView | null = null;
    let bestCost = VALUABLE - 1;
    const foes = [...ai.w.objects()].sort(byId);
    for (const v of foes) {
      if (v.owner === ai.player || v.owner === 0 || ai.w.relationship(ai.player, v.owner) !== 'enemies') continue;
      if (!isAlive(v) || isUnderConstruction(v) || !isGroundVehicle(v) || v.template.kinds.includes('boat') || v.containedBy !== null || isDisabledNow(v)) continue;
      if (dist2(v.pos, razor.pos) > reach2) continue;
      const cost = ai.w.queries.calcCostToBuild(v.owner, v.template);
      if (cost <= bestCost || shieldHides(ai, v)) continue;
      if (ai.w.queries.powerTargetVerdict(ai.player, razor, def.id, { x: v.pos.x, y: v.pos.y }) !== null) continue;
      best = v;
      bestCost = cost;
    }
    if (best === null) return;
    const order: Command = { type: 'specialPower', player: ai.player, objects: [razor.id], power: def.id, pos: { x: best.pos.x, y: best.pos.y } };
    ctx.issue(order);
  }

  /** The team instance a unit is in, as a key (`proto.id`), or null. */
  private teamOf(ctx: PassContext, id: ObjectId): string | null {
    const t = ctx.ai.teams.teamOf(id);
    return t === null ? null : `${t.proto}.${t.id}`;
  }
}

// Save/load: the registry's state is plain data (the two maps), saved with the doctrine like the other passes.
persistClasses(RazorPass);
