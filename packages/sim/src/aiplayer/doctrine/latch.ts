// The Tick's Latch hunt and Detonate threshold (docs/plans/fi-6c-ai.md, R1; docs/components/latch.md). A doctrine pass (passes.ts): its state is its own, saved and hashed only while busy.
//
// Hunt: an own Tick that is free (idle or marching with its wave, not latched, not carried, not thrown) picks the most valuable enemy ground vehicle within `REACH` that the sim's own
// enter verdict accepts, when that vehicle costs at least `VALUABLE`, and is ordered onto it (a directed `enterAndCollide`). Cheaper vehicles are left alone. While the hunt runs the
// Tick takes no order of its team (`holds`); the hunt ends when the Tick clamps on or dies, when the target dies or the verdict turns, or after `HUNT_TICKS`.
// Detonate: an own latched Tick presses Detonate when the blast now kills its host (the host holds no more health than the blast deals, so no repair can follow), or when the enemy
// value other than the host within the blast radius of the host is at least `VALUABLE`. Otherwise the 15 s hold runs, because the disable is the value. The blast hits enemies and
// neutrals only, so no own-unit check is needed.
//
// Determinism: ascending id, each Tick looked at once in `SCAN_TICKS` ticks at its own offset, squared distances, no random draw (the controller's stream is never touched).
// (`SCAN_TICKS` is repeated here, not imported from abilities.ts: abilities.ts reads passes.ts, which lists this class, so the import would be a cycle.)

import type { HashWriter, ObjectId, ObjectView, SimObject, SpecialPowerDef } from '../../contracts';
import { hasStatus } from '../../core/status';
import { latchOf } from '../../latch';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import { isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import { shieldHides } from '../world';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each Tick is looked at once in this many ticks (the same interval as every doctrine scan). */
const SCAN_TICKS = 15;
/** Reach of a Tick's hunt (the same as every other unit's target search). */
const REACH = 350;
/** A vehicle worth hunting, and an enemy group worth a blast, costs at least this much (credits). */
const VALUABLE = 500;
/** The blast radius and damage when the Tick's own weapon cannot be read from the content (`Weapon_TickBlast`). */
const BLAST_RADIUS = 40;
const BLAST_DAMAGE = 270;
/** A hunt that has not clamped on after this many ticks (15 s) ends. */
export const HUNT_TICKS = 450;
/** A Tick whose order the sim refused is left alone this many ticks. */
const QUIET_TICKS = 150;

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const latchOfView = (o: ObjectView): ReturnType<typeof latchOf> => latchOf(o as unknown as SimObject);
const isTick = (o: ObjectView): boolean => o.template.components.some((c) => c.type === 'latch');
const isFoe = (ai: AiPlayer, o: ObjectView): boolean => o.owner !== ai.player && o.owner !== 0 && ai.w.relationship(ai.player, o.owner) === 'enemies';
const costOf = (ai: AiPlayer, o: ObjectView): number => ai.w.queries.calcCostToBuild(o.owner, o.template);
const healthOf = (o: ObjectView): number => (o.slots.body as { health: number } | undefined)?.health ?? Number.POSITIVE_INFINITY;

/** The weapon the Tick's blast fires: the `deathWeapon` of its masked-only death component. */
function blastWeaponOf(t: ObjectView): string | null {
  for (const c of t.template.components) {
    const cfg = c.config as { deathWeapon?: unknown; requiredStatus?: readonly string[] } | undefined;
    if (typeof cfg?.deathWeapon === 'string' && cfg.requiredStatus?.includes('masked') === true) return cfg.deathWeapon;
  }
  return null;
}

interface Hunt {
  target: ObjectId;
  start: number;
}

export class TickLatch implements DoctrinePass {
  readonly name = 'latch';
  /** The Ticks on a hunt, by Tick id. */
  hunts = new Map<ObjectId, Hunt>();
  /** Ticks whose order was refused: not asked again before the tick given. */
  quiet = new Map<ObjectId, number>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const ticks = [...ai.tv.mine].filter((t) => isUnit(t) && isTick(t)).sort((a, b) => a.id - b.id);
    for (const id of [...this.hunts.keys()]) if (!ticks.some((t) => t.id === id)) this.hunts.delete(id); // a Tick that is gone
    for (const id of [...this.quiet.keys()]) if (!ticks.some((t) => t.id === id)) this.quiet.delete(id);
    if (ticks.length === 0) return;
    const due = ticks.some((t) => (t.id + tick) % SCAN_TICKS === 0);
    const enemies = due ? [...ai.w.objects()].filter((o) => isAlive(o) && !isUnderConstruction(o) && isFoe(ai, o)).sort((a, b) => a.id - b.id) : [];
    for (const id of [...this.quiet.keys()]) if ((this.quiet.get(id) as number) <= tick) this.quiet.delete(id);
    for (const t of ticks) {
      const mine = this.hunts.get(t.id);
      if (!isAlive(t)) { this.hunts.delete(t.id); continue; }
      if (ctx.refused(t.id)) { this.hunts.delete(t.id); this.quiet.set(t.id, tick + QUIET_TICKS); continue; }
      const latch = latchOfView(t);
      if (latch === undefined || latch.thrown) { this.hunts.delete(t.id); continue; }
      if ((t.id + tick) % SCAN_TICKS !== 0) continue;
      if (latch.vehicle !== 0) {
        this.hunts.delete(t.id);
        this.detonate(ctx, t, latch.vehicle, enemies);
        continue;
      }
      if (t.containedBy !== null) { this.hunts.delete(t.id); continue; }
      if (mine !== undefined) {
        const target = ai.w.get(mine.target);
        if (tick - mine.start <= HUNT_TICKS && target !== undefined && isAlive(target) && ai.w.queries.enterVerdict(t, target, 'latch') === null) continue;
        this.hunts.delete(t.id);
      }
      if ((this.quiet.get(t.id) ?? 0) > tick || (t.disabled[0] ?? 0) !== 0 || (t.disabled[1] ?? 0) !== 0) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(t.id))) continue; // another pass has the Tick (a Razor's load)
      const target = this.pick(ai, t, enemies);
      if (target === null) continue;
      this.hunts.set(t.id, { target: target.id, start: tick });
      ctx.issue({ type: 'enterAndCollide', player: ai.player, objects: [t.id], target: target.id, kind: 'latch' });
    }
  }

  /** The most valuable enemy ground vehicle within `REACH` that the enter verdict accepts, at least `VALUABLE`; ties go to the lower id. */
  private pick(ai: AiPlayer, t: ObjectView, enemies: readonly ObjectView[]): ObjectView | null {
    let best: ObjectView | null = null;
    let bestCost = VALUABLE - 1;
    for (const o of enemies) {
      if (!isUnit(o) || !o.template.kinds.includes('vehicle') || dist2(o.pos, t.pos) > REACH * REACH || shieldHides(ai, o)) continue;
      const c = costOf(ai, o);
      if (c <= bestCost || ai.w.queries.enterVerdict(t, o, 'latch') !== null) continue;
      best = o;
      bestCost = c;
    }
    return best;
  }

  /** Presses Detonate when the blast kills the host now, or when the enemy value around the host, the host not counted, is at least `VALUABLE`. */
  private detonate(ctx: PassContext, t: ObjectView, hostId: ObjectId, enemies: readonly ObjectView[]): void {
    const { ai } = ctx;
    const host = ai.w.get(hostId);
    if (host === undefined || isDisabled(t) || (this.quiet.get(t.id) ?? 0) > ctx.tick) return;
    const def = [...ai.w.content.specialPowers.values()].find((d: SpecialPowerDef) => d.power === 'tickDetonate' && ai.w.powers.modulesOf(ai.player, d.id).some((m) => m.object.id === t.id));
    if (def === undefined) return;
    const blast = ai.w.content.weapons?.get(blastWeaponOf(t) ?? '');
    const radius = blast?.primaryRadius ?? BLAST_RADIUS;
    const kills = healthOf(host) <= (blast?.primaryDamage ?? BLAST_DAMAGE);
    let value = 0;
    if (!kills) {
      for (const o of enemies) {
        if (o.id === hostId || hasStatus(o.status, 'masked') || dist2(o.pos, host.pos) > radius * radius) continue;
        value += costOf(ai, o);
      }
    }
    if (!kills && value < VALUABLE) return;
    if (ai.w.queries.powerTargetVerdict(ai.player, t, def.id, t.pos) !== null) return;
    ctx.issue({ type: 'specialPower', player: ai.player, objects: [t.id], power: def.id });
  }

  writeHash(h: HashWriter): void {
    if (this.hunts.size === 0 && this.quiet.size === 0) return;
    h.u32(this.hunts.size);
    for (const id of [...this.hunts.keys()].sort((a, b) => a - b)) {
      const m = this.hunts.get(id) as Hunt;
      h.i32(id); h.i32(m.target); h.i32(m.start);
    }
    h.u32(this.quiet.size);
    for (const id of [...this.quiet.keys()].sort((a, b) => a - b)) { h.i32(id); h.i32(this.quiet.get(id) as number); }
  }

  holds(id: ObjectId): boolean {
    return this.hunts.has(id);
  }

  missions(): readonly PassMission[] {
    return [...this.hunts.keys()].sort((a, b) => a - b).map((unit) => ({ pass: this.name, unit, start: (this.hunts.get(unit) as Hunt).start }));
  }
}

persistClasses(TickLatch);
