// Owner: 2050 (FI-7 S3, docs/components/contagion.md). `contagion`: the seed helper of the Fray's Contagion superweapon. A computer virus that crashes enemy machines in an area and jumps between them.
// Machines are every unit of kind `vehicle` or `machine`: vehicles, aircraft, drones and the Null Directive's robots. Soldiers (human infantry) and structures are untouched.
//
//   seed     the power's creation list makes the seed at the target. On its first update it infects every machine (`isVirusTarget`) of an enemy or a neutral of its owner within `radius` that is not
//            inside a building or a transport: generation 0. The owner's own units and its allies' are never infected (solar.io, 2026-11-17, Q2).
//   crash    an infected machine is shut down for `disableSeconds` (the timed-disable table, type `hacked`: it cannot move or fire). A Faraday field stops the shutdown (World.setDisabled), not the damage.
//   damage   an infected machine takes `damagePerSecond` unresistable damage once a second for `durationSeconds` (the hit lands on infection tick + 30 k, k = 1..`durationSeconds`), then the
//            infection ends. A machine is infected at most once: the seed keeps the ids it has infected.
//   spread   at each of those hits an infected machine of a generation below `maxGenerations` infects up to `spreadPerSecond` uninfected, eligible machines within `spreadRange` of it, nearest first
//            (ties to the lower id), as the next generation. A machine inside a building or a transport neither catches the virus nor spreads it; one already infected keeps taking damage inside.
//   end      the `infected` status is on from infection to the end of the infection or the machine's death. The seed dies when no infection is live (its `death.powerCompletion` then starts the
//            power's reload).
//
// No random draw: infected machines are visited in ascending id order and the candidates come from the partition sorted by (distance squared, id). The state (saved with the class, hashed only
// while an infection is live): whether the seed has started, the ids ever infected, and per live infection the id, generation, next hit tick and end tick. The shutdown lives in the disable table.

import type { ContagionConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { DAMAGE_UNRESISTABLE, DEATH_NORMAL, makeDamageInfo } from './damage';
import { killObject } from './lifetime';
import { bodyOf, moduleKey } from './slots';
import { disableUntil } from './timedDisable';

/** One live infection: the machine, its generation (0 for those the seed reached), the tick of its next hit and the tick of its last. */
interface Infection { id: ObjectId; gen: number; next: number; end: number }

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

/** Kinds that are never a virus target even when they also read as a vehicle or machine: scenery, helpers, wrecks, buildings and missiles in flight. */
const NOT_A_TARGET = ['structure', 'unattackable', 'projectile', 'wreck', 'inert', 'prop', 'smallMissile', 'ballisticMissile', 'artilleryShell'];

/** A machine the virus may take: kind `vehicle` or `machine` (vehicles, aircraft, drones, robots), never a soldier, a structure or a helper. The AI's pick (doctrine/contagion.ts) uses this too. */
export const isVirusTarget = (o: { readonly template: { readonly kinds: readonly string[] } }): boolean => {
  const kinds = o.template.kinds;
  return (kinds.includes('vehicle') || kinds.includes('machine')) && !NOT_A_TARGET.some((k) => kinds.includes(k));
};

export class Contagion implements Component {
  readonly type = 'contagion';
  private started = false;
  private seen: ObjectId[] = [];
  private live: Infection[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ContagionConfig, private readonly world: World) {}

  /** Whether the virus may take this unit now: a machine, standing and in the open, an enemy or a neutral of the seed's owner, never infected before. */
  private catchable(o: SimObject): boolean {
    if (gone(o) || hasStatus(o.status, 'underConstruction') || o.containedBy !== null || !isVirusTarget(o)) return false;
    if (this.world.relationship(this.obj.owner, o.owner) === 'allies') return false;
    return !this.seen.includes(o.id);
  }

  private infect(o: SimObject, gen: number, tick: number): void {
    this.seen.push(o.id);
    this.seen.sort((a, b) => a - b);
    this.live.push({ id: o.id, gen, next: tick + TICKS_PER_SECOND, end: tick + this.cfg.durationSeconds * TICKS_PER_SECOND });
    setStatus(o.status, 'infected', true);
    if (this.cfg.disableSeconds > 0) disableUntil(this.world, o, 'hacked', tick + this.cfg.disableSeconds * TICKS_PER_SECOND);
  }

  update(ctx: UpdateContext): Sleep {
    const { world, obj, cfg } = this;
    const tick = ctx.tick;
    if (gone(obj)) { this.clearAll(); return SLEEP_FOREVER; }
    if (!this.started) {
      this.started = true;
      for (const o of world.services.partition.inRange(obj.pos, cfg.radius, 'center2d', (c) => this.catchable(c)).sort((a, b) => a.id - b.id)) this.infect(o, 0, tick);
    }
    // the infections due this tick, in ascending id order; those the spread makes now wait a second
    const due = this.live.filter((r) => r.next <= tick).sort((a, b) => a.id - b.id);
    for (const r of due) {
      const victim = world.get(r.id);
      if (victim === undefined || gone(victim)) { this.end(r); continue; }
      bodyOf(victim)?.attemptDamage(makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: DAMAGE_UNRESISTABLE, deathType: DEATH_NORMAL, amount: cfg.damagePerSecond, laidBy: obj.owner }));
      if (gone(victim)) { this.end(r); continue; }
      if (r.gen < cfg.maxGenerations && victim.containedBy === null && cfg.spreadRange > 0) {
        let left = cfg.spreadPerSecond;
        for (const c of world.services.partition.inRange(victim.pos, cfg.spreadRange, 'center2d', (x) => x !== victim && this.catchable(x))) {
          if (left-- <= 0) break;
          this.infect(c, r.gen + 1, tick);
        }
      }
      if (tick >= r.end) this.end(r);
      else r.next += TICKS_PER_SECOND;
    }
    if (this.live.length === 0) { killObject(world, obj); return SLEEP_FOREVER; }
    return 1;
  }

  private end(r: Infection): void {
    this.live = this.live.filter((x) => x !== r);
    const o = this.world.get(r.id);
    if (o !== undefined && !this.heldBySeed(r.id)) setStatus(o.status, 'infected', false);
  }

  /** Whether any seed (this one or another cast on the same machine) still has a live infection on the machine: the `infected` status is the machine's own and stays until the last one ends. */
  private heldBySeed(id: ObjectId): boolean {
    for (const o of this.world.objects()) {
      const c = o.components.find((x): x is Contagion => x.type === 'contagion');
      if (c !== undefined && c.live.some((x) => x.id === id)) return true;
    }
    return false;
  }

  private clearAll(): void {
    for (const r of [...this.live]) this.end(r);
  }

  onDie(): void {
    this.clearAll();
  }

  /** True while an infection is live. */
  running(): boolean {
    return this.live.length > 0;
  }

  writeHash(h: HashWriter): void {
    if (this.live.length === 0) return;
    h.u32(this.started ? 1 : 0);
    h.u32(this.seen.length);
    for (const id of this.seen) h.u32(id);
    h.u32(this.live.length);
    for (const r of this.live) { h.u32(r.id); h.u32(r.gen); h.u32(r.next); h.u32(r.end); }
  }
}

export const contagionFactory: ComponentFactory = {
  type: 'contagion',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Contagion(moduleKey(obj, ctx, 'contagion'), obj, config as ContagionConfig, ctx.world);
  },
};

export const contagionFactories: readonly ComponentFactory[] = [contagionFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). Its infections are its own state; the `infected` bit is the machine's own status.
persistClasses(Contagion);
