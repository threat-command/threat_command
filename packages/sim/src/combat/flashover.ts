// Owner: 2050 (FI-6b-4, docs/components/flashover.md). Flashover: the Kiln Vesper marks an enemy object, and for a while the shots Kiln weapons fire at it build no heat (decision 6 of
// docs/plans/2050-faction-identity.md: it replaces Meltdown, which assumed enemies carry heat). Two parts:
//
//   - the ledger (`FlashoverLedger`, one per game, held on the combat runtime so it outlives its caster): `{ target, until }` for each mark that is up now. The combat step (scheduler step 6)
//     drops a mark at its end tick or when its target is gone or dead. The ledger is saved with the runtime and hashed only while it holds a mark, so a world that never casts it hashes as before.
//   - the `flashover` component (the power): an object power served by `specialPower`. Its verdict (`targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike)
//     takes a visible, finished, enemy object within `range` of the caster that is not marked already. A refused press starts nothing and does not start the reload.
//
// The one reader is `heat` (combat/heat.ts): a shot of a `heat` object whose target is a marked object adds no heat. Nothing else about the shot changes (damage, bonus tier of the heat it
// already has, reload). No random draw; marks keep their order of making and every scan runs in the world's ascending id order.

import type { FlashoverConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, World, CommandRejectReason } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

interface Mark { target: ObjectId; until: number }

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

function anyDisabled(o: SimObject): boolean {
  for (let i = 0; i < o.disabled.length; i++) if ((o.disabled[i] ?? 0) !== 0) return true;
  return false;
}

export class FlashoverLedger {
  /** In the order the marks were made. */
  private marks: Mark[] = [];

  get size(): number {
    return this.marks.length;
  }

  /** Whether `target` is marked at tick `now`. */
  marked(target: ObjectId, now: number): boolean {
    return this.marks.some((m) => m.target === target && m.until > now);
  }

  add(target: ObjectId, until: number): void {
    this.marks.push({ target, until });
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
      h.u32(m.until);
    }
  }
}

/** The ledger of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function flashoversOf(world: World): FlashoverLedger | undefined {
  return (world.services.combat as { runtime?: { flashovers?: FlashoverLedger } }).runtime?.flashovers;
}

/** Marks `target` for `ticks` ticks. False when it is gone or dead or is marked already. The caller has judged the target (the component's verdict). */
export function startFlashover(world: World, target: SimObject, ticks: number): boolean {
  const ledger = flashoversOf(world);
  if (ledger === undefined || dead(target) || ledger.marked(target.id, world.tick)) return false;
  ledger.add(target.id, world.tick + Math.max(1, ticks));
  return true;
}

/** The flashover component of an object, or undefined. */
export function flashoverOf(o: SimObject): FlashoverBody | undefined {
  return o.components.find((c): c is FlashoverBody => c.type === 'flashover');
}

export class FlashoverBody implements Component, SpecialPowerUpdate {
  readonly type = 'flashover';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: FlashoverConfig, private readonly world: World) {}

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
    if (flashoversOf(world)?.marked(t.id, world.tick) !== false) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const t = world.get(target.obj as ObjectId) as SimObject;
    if (!startFlashover(world, t, Math.round(cfg.seconds * TICKS_PER_SECOND))) return false;
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* a mark outlives its caster: it is the target's for its seconds */ }

  writeHash(_h: HashWriter): void { /* stateless: the ledger is the combat runtime's */ }
}

export const flashoverFactory: ComponentFactory = {
  type: 'flashover',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new FlashoverBody(moduleKey(obj, ctx, 'flashover'), obj, config as FlashoverConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const flashoverFactories: readonly ComponentFactory[] = [flashoverFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The ledger's marks are its own state and are saved; the component holds none.
persistClasses(FlashoverLedger, FlashoverBody);
