// Owner: 2050 (Null Directive, docs/skins/2050/null-directive.md, the Audit). `auditMark`: the Audit marks one visible enemy object for `seconds`. While it is marked, the damage the
// marking player deals to it is raised by `percent` (`auditDamageScale`, read by `Body.attemptDamage` after armour and the assist handicap, combat/body.ts).
//
//   - the ledger (`AuditLedger`, one per game, held on the combat runtime so it outlives its caster): `{ target, player, percent, until }` for each mark that is up now. The combat step
//     (scheduler step 6) drops a mark at its end tick or when its target is gone or dead. The ledger is saved with the runtime and hashed only while it holds a mark.
//   - the `auditMark` component (the power): an object power served by `specialPower`. Its verdict takes a visible, finished, enemy object within `range` of the caster that is not marked
//     already (the Flashover's verdict). A refused press starts nothing and does not start the reload.
//
// The scale is exactly 1 while no mark is up, so a world without a mark takes every hit bit-identically. No random draw; marks keep their order of making.

import type { AuditMarkConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PlayerIndex, PowerSlot, PowerTarget, SimObject, Sleep, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

export interface Mark { target: ObjectId; player: PlayerIndex; percent: number; until: number }

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

function anyDisabled(o: SimObject): boolean {
  for (let i = 0; i < o.disabled.length; i++) if ((o.disabled[i] ?? 0) !== 0) return true;
  return false;
}

export class AuditLedger {
  /** In the order the marks were made. */
  private marks: Mark[] = [];

  get size(): number {
    return this.marks.length;
  }

  /** The mark on `target` at tick `now`, or undefined. */
  markOn(target: ObjectId, now: number): Mark | undefined {
    return this.marks.find((m) => m.target === target && m.until > now);
  }

  add(mark: Mark): void {
    this.marks.push(mark);
  }

  /** Drops the marks whose time is over or whose target is gone or dead (the combat step, scheduler step 6). */
  step(world: World): void {
    this.marks = this.marks.filter((m) => {
      if (m.until <= world.tick) return false;
      const t = world.get(m.target);
      return t !== undefined && !dead(t);
    });
  }

  writeHash(h: HashWriter): void {
    if (this.marks.length === 0) return;
    h.u32(this.marks.length);
    for (const m of this.marks) {
      h.u32(m.target);
      h.u32(m.player);
      h.f64(m.percent);
      h.u32(m.until);
    }
  }
}

/** The audit ledger of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function auditsOf(world: World): AuditLedger | undefined {
  return (world.services.combat as { runtime?: { audits?: AuditLedger } }).runtime?.audits;
}

/**
 * The factor the damage `sourcePlayer` deals to `victim` is multiplied by: 1 + `percent` / 100 while the victim is marked by that player, else exactly 1. Pure read; the body applies it.
 */
export function auditDamageScale(world: World, victim: SimObject, sourcePlayer: PlayerIndex | null): number {
  const ledger = auditsOf(world);
  if (ledger === undefined || ledger.size === 0 || sourcePlayer === null) return 1;
  const m = ledger.markOn(victim.id, world.tick);
  return m !== undefined && m.player === sourcePlayer ? 1 + m.percent / 100 : 1;
}

/** Marks `target` for `ticks` ticks on behalf of `player`. False when it is gone or dead or is marked already. The caller has judged the target (the component's verdict). */
export function startAuditMark(world: World, target: SimObject, player: PlayerIndex, percent: number, ticks: number): boolean {
  const ledger = auditsOf(world);
  if (ledger === undefined || dead(target) || ledger.markOn(target.id, world.tick) !== undefined) return false;
  ledger.add({ target: target.id, player, percent, until: world.tick + Math.max(1, ticks) });
  return true;
}

/** The auditMark component of an object, or undefined. */
export class AuditMarkBody implements Component, SpecialPowerUpdate {
  readonly type = 'auditMark';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: AuditMarkConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The verdict the sim, the control bar and the AI share for this power's object target: null when `target` may be marked now. */
  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { world, obj, cfg } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction') || anyDisabled(obj) || target.obj === undefined) return 'invalidTarget';
    const t = world.get(target.obj);
    if (t === undefined || dead(t) || t.id === obj.id || t.containedBy !== null) return 'invalidTarget';
    if (hasStatus(t.status, 'underConstruction') || t.constructionPercent !== -1) return 'invalidTarget';
    if (t.owner === 0 || world.relationship(obj.owner, t.owner) !== 'enemies') return 'invalidTarget';
    const dx = obj.pos.x - t.pos.x;
    const dy = obj.pos.y - t.pos.y;
    if (dx * dx + dy * dy > cfg.range * cfg.range) return 'invalidTarget';
    if (!world.vision.isVisible(obj.owner, t)) return 'invalidTarget';
    if (auditsOf(world)?.markOn(t.id, world.tick) !== undefined) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const t = world.get(target.obj as ObjectId) as SimObject;
    if (!startAuditMark(world, t, obj.owner, cfg.percent, Math.round(cfg.seconds * TICKS_PER_SECOND))) return false;
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* a mark outlives its caster: it is the target's for its seconds */ }

  writeHash(_h: HashWriter): void { /* stateless: the ledger is the combat runtime's */ }
}

export const auditMarkFactory: ComponentFactory = {
  type: 'auditMark',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new AuditMarkBody(moduleKey(obj, ctx, 'auditMark'), obj, config as AuditMarkConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const auditMarkFactories: readonly ComponentFactory[] = [auditMarkFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The ledger's marks are its own state and are saved; the component holds none.
persistClasses(AuditLedger, AuditMarkBody);
