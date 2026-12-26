// Owner: 2050 generals track, slice C1 (docs/components/drop-cover.md). `dropCover`: the Comet's bombing-run rule (solar.io, 2026-12-12: "drop bombs without getting hit; after it drops the bombs it
// could be hit"). The cover is for a bombing run and nothing else:
//   - it holds while the aircraft is on a bombing order (an attack on an object or a place, a hunt or attack-area, or a line run, Strike Corridor's included) from the first tick of its pad rise
//     (or from the order, if it is already up) until its first bomb leaves; the time that cover may last in one sortie is capped (`COVER_CAP_TICKS`);
//   - a move, an attack-move, a guard, a stop or no order gives none, and replacing a bombing order with one of those ends the cover at once: it comes back only with a new bombing order, and
//     only inside the cap;
//   - from the first bomb to the landing it is an ordinary target, and the next sortie is covered again.
//
// A sortie is the time the object is on layer `air` or in its pad rise (flight state `takingOff`, unless it rises only to free its pad): the jet controller sets the layer when the rise completes
// and sets `ground` when the landing completes (`ai/jet/control.ts`). An aircraft made in the air (the Strike Corridor's) is on a sortie from its first tick. The drop is its first shot of the
// sortie (`weapons.shotsFired` grows). An aircraft that is heading home, waiting in the air for a pad or coming down onto it (flight state `returning`, `landingAwait`, `landing`), or that rose to
// free its pad for one in line and holds over the deck (`isVacated`), is not on a bombing run: no cover. An aircraft vacated that way and then given a bombing order starts a covered sortie from it.
// A line run (status `lineRun`, set by `combat/lineRun.ts` and by Strike Corridor's aircraft) refuses every other order and ends by its own limits, so it is covered until its first bomb with no cap.
//
// Seams: `combat/weaponSet.ts` `chooseFor` refuses a covered victim (so no automatic acquisition, no ordered attack and no computer-player engagement can pick it, and a shot under way at it stops), and
// `Body.attemptDamage` drops damage that comes from a weapon or a field of a covered object (blast radius, a missile already in the air). Healing and unresistable damage (a script's kill, a cleanup,
// the death sequence) go through. Only 2050 content configures the type, and the registry is empty in every other world, so no Zero Hour state changes.

import { jetControlOf } from '../ai/jet';
import type { Component, ComponentFactory, DamageInfo, HashWriter, SimObject, Sleep, UpdateContext } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { DAMAGE_HEALING, DAMAGE_UNRESISTABLE } from './damage';
import { moduleKey, weaponsOf } from './slots';

const GROUND = 0;
/** On a bombing order, first bomb not yet left: untargetable and undamageable. */
const COVERED = 1;
/** Its first bomb has left, or it is heading home, or the cap has run out: an ordinary target until it lands. */
const EXPOSED = 2;
/** Aloft after rising only to free its pad (`JetControl.isVacated`): no cover while it waits; an order given to it then starts the sortie. */
const VACATED = 3;
/** Aloft on a sortie with no bombing order in hand (a move, a guard, a stop, an order that has run out): no cover now, and it comes back with a bombing order inside the cap. */
const WAITING = 4;
/**
 * The most a sortie's cover can last, in ticks from the pad rise (or from the order, for an aircraft already up): 1,000 (33 s). Measured on the committed rules (Comet from a Flight Deck pad, flat
 * map, `u2050.Ability_CometLineRun` with a 1,600 line and an attack order): rise to first bomb takes 170 ticks for a target 1,200 away, 298 for 2,400 and 526 for 4,525 on an attack, and 921
 * ticks for a line run whose first bomb is 4,525 away (the approach is flown at the normal 150 a second, not the attack speed 280). 4,525 is the longest base-to-base distance on a shipped 2050
 * map (ashgrove, marrowdyke, redcut, saltreach: 4 starts on 480 cells; the 600-cell six-player maps' longest is 4,400). The cap is that longest run plus about 8 percent. A bombing order given
 * again and again cannot keep the cover past it. A line run is not capped (see above).
 */
export const COVER_CAP_TICKS = 1000;
/** The flight states of an aircraft that is on its way home, waiting for a pad or coming down onto it: no longer on a sortie to bomb, so no longer covered. */
const HOMEWARD: ReadonlySet<string> = new Set(['returning', 'landingAwait', 'landing', 'returnDead', 'circleDead']);

// persist: shell - filled by the component's constructor, so a load's rebuilt object registers its own
const covers = new WeakMap<SimObject, DropCover>();

/** True while `obj` is covered: aloft on a sortie and its first bomb has not left. */
export function dropCovered(obj: SimObject): boolean {
  return covers.get(obj)?.covered() === true;
}

/** True when `info` must do nothing to `victim`: it is covered and the hit is a weapon's or a field's (healing and unresistable damage are never refused). */
export function dropCoverBlocks(victim: SimObject, info: DamageInfo): boolean {
  if (info.damageType === DAMAGE_HEALING || info.damageType === DAMAGE_UNRESISTABLE) return false;
  if (info.weapon === null && info.laidBy === undefined) return false;
  return dropCovered(victim);
}

class DropCover implements Component {
  readonly type = 'dropCover';
  private phase = GROUND;
  /** `shotsFired` when the sortie began: the cover ends when it grows. */
  private shotsAtLift = 0;
  /** The tick the sortie began (the pad rise, or the order that took a vacated aircraft up again): the cap counts from it. */
  private since = 0;

  constructor(readonly key: string, private readonly obj: SimObject) {
    covers.set(obj, this);
  }

  covered(): boolean {
    return this.phase === COVERED;
  }

  update(ctx: UpdateContext): Sleep {
    const { obj } = this;
    const shots = weaponsOf(obj)?.shotsFired ?? 0;
    const jet = jetControlOf(obj);
    const state = jet?.currentFlightState() ?? '';
    const vacated = jet?.isVacated() === true;
    const run = hasStatus(obj.status, 'lineRun');
    // an object with no jet controller (a test fixture) has no orders to read: it counts as on a bombing order
    const bombing = run || jet === undefined || jet.onBombingOrder();
    // a sortie starts with the pad rise (`takingOff`, about 14 ticks before the jet controller sets layer `air`), unless the aircraft rises only to free its pad
    const sortie = !hasStatus(obj.status, 'destroyed') && !hasStatus(obj.status, 'dying') && (obj.layer === 'air' || (state === 'takingOff' && !vacated));
    const homeward = HOMEWARD.has(state);
    if (!sortie) { this.phase = GROUND; return 1; }
    const begin = (): void => {
      this.since = ctx.tick;
      this.shotsAtLift = shots;
      this.phase = homeward ? EXPOSED : bombing ? COVERED : WAITING; // made in the air and already queueing for a pad: never covered
    };
    if (this.phase === GROUND) {
      if (vacated) { this.phase = VACATED; this.shotsAtLift = shots; } else begin();
    } else if (this.phase === VACATED) {
      if (!vacated) begin(); // an order ends the wait: a bombing order with its bomb aboard starts a covered sortie, any other leaves it uncovered
    } else if (this.phase !== EXPOSED) {
      if (shots > this.shotsAtLift || homeward) this.phase = EXPOSED;
      else if (!run && ctx.tick - this.since > COVER_CAP_TICKS) this.phase = EXPOSED; // the cap: re-targeting cannot keep the cover for ever
      else this.phase = bombing ? COVERED : WAITING;
    }
    return 1;
  }

  writeHash(h: HashWriter): void {
    h.u8(this.phase);
    h.u32(this.shotsAtLift);
    if (this.phase === COVERED || this.phase === WAITING) h.u32(this.since); // only the phases the cap still reads
  }
}

export const dropCoverFactory: ComponentFactory = {
  type: 'dropCover',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return new DropCover(moduleKey(obj, ctx, 'dropCover'), obj);
  },
};

export const dropCoverFactories: readonly ComponentFactory[] = [dropCoverFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The phase and the shot count at lift-off are its own state and are saved.
persistClasses(DropCover);
