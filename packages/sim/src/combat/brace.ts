// Owner: 2050 (FI-6a-5, docs/components/brace-aegis.md). `brace`: the Warden's toggle. Braced, the object kneels behind a hard-light shield:
//
//   - a direct shot from an enemy inside its front arc (`arcDegrees`, 120) does nothing: no health lost, no kill, no retaliation reflex. The same shots `coverShield` covers (combat/coverShield.ts,
//     `isDirectHealthShot`): a weapon with no radius that hurts health. Area weapons, flame, poison and radiation still hurt it, and so does a shot from the flank or the back;
//   - it cannot move. A move order (or any push that would move it) first stands it up: the brace ends, the object is held for `standUpSeconds` (15 ticks), then the order it was given is taken up
//     again (`AiSlot.resumeGoal`). An order given while it stands replaces the one held.
//
// The control is a no-target special power (`power.ability` with `specialPower`), like the jet pack: one press braces, the next stands it up at once. The seam in the damage path is
// `dealWeaponDamage` (combat/radiusDamage.ts) and the pierce/chain hit (combat/lineHit.ts), which ask `braceBlocks` only in a world where some object carries the component (`braceActive`): content
// that does not configure the type registers no factory (parts/u2050.ts), so no other world pays for the check or changes.
//
// State (saved, hashed only while braced or standing): the stance, the tick the stand-up ends, and the order held. The arithmetic is + - * / and the deterministic cos from math/dmath. No random draw.
// The braced look is the model condition `deployed` (an existing name; the art may bind it).

import type { BraceConfig } from '@threat-command/packs/sim';
import type { AiCommandSource, AiGoal, Component, ComponentFactory, Ctx, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, WeaponDef, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus, setCondition } from '../core/status';
import { cos, PI } from '../math/dmath';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { inFrontArc, isDirectHealthShot } from './coverShield';
import type { WeaponBonus } from './data';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

const IDLE = 0;
const BRACED = 1;
const STANDING = 2;

/** Goals that walk the object somewhere: a braced object that is given one stands up first. */
const MOVING_GOALS: ReadonlySet<string> = new Set(['move', 'attackMove', 'guardPosition', 'guardObject']);

// persist: derived - the worlds that hold a brace, marked by each component's `onCreate` (a load runs it again on every rebuilt object)
const active = new WeakSet<World>();

export class Brace implements Component, SpecialPowerUpdate {
  readonly type = 'brace';
  private state = IDLE;
  /** The tick the stand-up ends (while standing). */
  private until = 0;
  /** The order held while standing, with who gave it; null when there is none. */
  private held: AiGoal | null = null;
  private heldSource: AiCommandSource = 'player';
  /** Cosine of half the front arc, from the deterministic maths module. */
  private readonly cosHalfArc: number;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: BraceConfig, private readonly world: World) {
    this.cosHalfArc = cos((cfg.arcDegrees / 2) * (PI / 180));
  }

  onCreate(_ctx: Ctx): void { active.add(this.world); }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** True while the shield is up: braced, alive and out of any container. */
  blocking(): boolean {
    return this.state === BRACED && !gone(this.obj);
  }

  braced(): boolean {
    return this.state === BRACED;
  }

  /** True while it is standing up (a press is refused until it is done). */
  standing(): boolean {
    return this.state === STANDING;
  }

  /** The press: brace when standing free, stand up at once when braced. Refused while it is standing up, dead or inside something. */
  initiate(power: string, _target: PowerTarget): boolean {
    const { obj, world } = this;
    if (this.state === STANDING || obj.containedBy !== null || gone(obj)) return false;
    if (this.state === IDLE) {
      obj.slots.ai?.stop();
      obj.slots.locomotion?.clearGoal();
      this.state = BRACED;
      setCondition(obj.conditions, 'deployed', true);
      world.wake(obj, this);
    } else {
      this.state = IDLE;
      setCondition(obj.conditions, 'deployed', false);
    }
    const slot = world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power);
    slot?.markTriggered();
    return true;
  }

  /** The object is going somewhere: by an order, or because something is pushing it. */
  private moving(): boolean {
    const ai = this.obj.slots.ai;
    if (ai !== undefined && MOVING_GOALS.has(ai.goal().kind)) return true;
    const loco = this.obj.slots.locomotion?.state();
    return loco === 'moving' || loco === 'waitingForPath';
  }

  /** Holds the order the object was just given (the latest wins) and stops it where it stands. */
  private hold(): void {
    const ai = this.obj.slots.ai;
    if (ai === undefined) return;
    const goal = ai.goal();
    if (goal.kind !== 'idle') {
      this.held = goal;
      this.heldSource = ai.lastCommandSource();
    }
    ai.stop();
    this.obj.slots.locomotion?.clearGoal();
  }

  update(ctx: UpdateContext): Sleep {
    if (gone(this.obj)) { this.reset(); return SLEEP_FOREVER; }
    if (this.state === BRACED) {
      if (!this.moving()) return 1;
      // a move order: stand up first
      this.state = STANDING;
      this.until = ctx.tick + Math.max(0, Math.round(this.cfg.standUpSeconds * TICKS_PER_SECOND));
      setCondition(this.obj.conditions, 'deployed', false);
      this.hold();
      return 1;
    }
    if (this.state === STANDING) {
      if (this.moving() || this.obj.slots.ai?.goal().kind !== 'idle') this.hold();
      if (ctx.tick >= this.until) {
        const held = this.held;
        const source = this.heldSource;
        this.reset();
        if (held !== null && this.obj.slots.ai?.goal().kind === 'idle') this.obj.slots.ai.resumeGoal?.(held, source);
        return SLEEP_FOREVER;
      }
      return 1;
    }
    return SLEEP_FOREVER;
  }

  private reset(): void {
    this.state = IDLE;
    this.until = 0;
    this.held = null;
    this.heldSource = 'player';
    setCondition(this.obj.conditions, 'deployed', false);
  }

  onDie(): void { this.reset(); }

  /** The cosine of half the front arc (read by `braceBlocks`). */
  cosHalf(): number { return this.cosHalfArc; }

  writeHash(h: HashWriter): void {
    if (this.state === IDLE) return;
    h.u8(this.state);
    h.u32(this.until);
    h.str(this.held === null ? '' : JSON.stringify(this.held));
    h.str(this.heldSource);
  }
}

export const braceFactory: ComponentFactory = {
  type: 'brace',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const brace = new Brace(moduleKey(obj, ctx, 'brace'), obj, config as BraceConfig, ctx.world);
    addSpecialPowerUpdate(obj, brace);
    return brace;
  },
};

export const braceFactories: readonly ComponentFactory[] = [braceFactory];

/** True when some object of this world carries `brace`. */
export function braceActive(world: World): boolean {
  return active.has(world);
}

/**
 * Whether a braced `victim` takes nothing from this shot: it is braced, the weapon is a direct health shot, the shooter is an enemy and stands inside the victim's front arc. Pure reads of
 * the world; the caller drops the damage. `shooter` undefined (a launcher that is gone has no line) blocks nothing.
 */
export function braceBlocks(world: World, weapon: WeaponDef, bonus: WeaponBonus, shooter: SimObject | undefined, victim: SimObject): boolean {
  if (shooter === undefined) return false;
  const brace = victim.components.find((c): c is Brace => c instanceof Brace);
  if (brace === undefined || !brace.blocking()) return false;
  if (!isDirectHealthShot(weapon, bonus)) return false;
  if (world.relationship(victim.owner, shooter.owner) !== 'enemies') return false;
  const vx = shooter.pos.x - victim.pos.x;
  const vy = shooter.pos.y - victim.pos.y;
  return inFrontArc(victim, vx, vy, vx * vx + vy * vy, brace.cosHalf());
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The stance, the stand-up tick and the held order are its own state and are saved; a load runs `onCreate` again, which
// marks the rebuilt world.
persistClasses(Brace);
