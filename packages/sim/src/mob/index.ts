// Owner: WP-B (GLA milestone). `mobMemberSlaved` (EA `MobMemberSlavedUpdate`, MobMemberSlavedUpdate.cpp, 471 LOC): the Angry Mob. The nexus is a continuous `spawn` (`ocl/spawnSlaves.ts`, registered:
// `SpawnNumber 10`, `InitialBurst 5`, `AggregateHealth`, `SpawnedRequireSpawner`); each member it makes is told who its master is (`slots.slaved.onEnslave`), and this module keeps the member with it.
// Every 16th tick (EA `m_framesToWait`, started at a random 0..20) a member looks at the nexus:
//   far          (beyond `MustCatchUpRadius`, 3-D from centre to centre): it must catch up. A nexus on the move: the member takes the WANDER set when it is ahead of the nexus's path distance to its goal,
//                the PANIC (fast) set when it lags, and goes to the nexus's goal unless it is already within five path cells of it; a nexus standing still: PANIC and straight to the nexus. Beyond three times
//                the radius it is in crisis: after a third of `CatchUpCrisisBailTime` updates it heads for the nexus, after the full count it is killed (it was left behind).
//   near, moving it changes its locomotor set at random (1/11 WANDER, 1/11 PANIC, 1/11 NORMAL), so the crowd shuffles.
//   near, still  if the nexus's last order came from the AI and fewer than `Squirrelliness` of the members are already off on their own, the member may pick its own target (`self tasking`);
//                otherwise it goes for the nexus's current victim, or the last one it remembers. A nexus that was told to stop makes the member stop.
// The nexus dying frees the members (`onSlaverDie`: selectable and un-held); a member whose master is gone is killed on its next update.
// Deviations: the member's own orders reach the AI as ordinary ones except the moves (which are `ai` ones, through `followPath`), so EA's "my last command was not from the AI" gate on self tasking
// is dropped and the nexus's own gate and the ratio stay; the prone reaction to the nexus being hit (`aiGoProne`) is a no-op because no stock object has a prone module; the member's personal
// colour (presentation) is not drawn. Spec: docs/components/mob.md.

import type { MobMemberSlavedConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, SlavedSlot, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus, setStatus } from '../core/status';
import type { LocomotionImpl } from '../move/locomotion';
import { spawnOf } from '../ocl/spawnSlaves';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: the two radii and `squirrelliness` as written; `catchUpCrisisBailTimeTicks` is EA's count of member updates (`parseUnsignedInt`), carried through the duration conversion 1:1. */
export type MobMemberRuntimeConfig = Omit<MobMemberSlavedConfig, 'catchUpCrisisBailTimeMs'> & { catchUpCrisisBailTimeTicks: number };

/** EA `MAX_SQUIRRELLINESS`. */
const MAX_SQUIRRELLINESS = 1;
/** EA: a member acts every 16th tick. */
const ACT_EVERY = 16;
/** EA `PATHFIND_CELL_SIZE_F`. */
const CELL = 10;

const dead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

/** The mob member module of an object, or undefined. */
export function mobMemberOf(o: SimObject | undefined): MobMember | undefined {
  return o?.components.find((c): c is MobMember => c instanceof MobMember);
}

export class MobMember implements Component, SlavedSlot {
  readonly type = 'mobMemberSlaved';
  private slaver: ObjectId = 0;
  /** True once a nexus has enslaved the member: before that it has no master to lose (EA never has such a member; a script or a test may). */
  private enslaved = false;
  private framesToWait: number;
  private crisis = 0;
  private primaryVictim: ObjectId = 0;
  private selfTasking = false;
  private readonly squirrelliness: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: MobMemberRuntimeConfig, private readonly world: World) {
    this.framesToWait = world.rng.int(0, 20); // EA `GameLogicRandomValue(0, 20)`
    this.squirrelliness = Math.min(MAX_SQUIRRELLINESS, Math.max(0, cfg.squirrelliness));
    obj.slots.slaved = this;
  }

  get master(): ObjectId | null {
    return this.slaver === 0 ? null : this.slaver;
  }

  /** EA `isSelfTasking`: the member is off on its own target. */
  isSelfTasking(): boolean {
    return this.selfTasking;
  }

  /** EA `onEnslave` -> `startSlavedEffects`. */
  onEnslave(master: SimObject | null): void {
    if (master === null) return;
    this.slaver = master.id;
    this.enslaved = true;
    this.world.wake(this.obj, this);
  }

  /** EA `onSlaverDie` -> `stopSlavedEffects`: "Just a thought. Our Status bits on objects really need to be reference counts so you don't clear someone else's flag". */
  onSlaverDie(): void {
    this.stopEffects();
    this.world.wake(this.obj, this);
  }

  private stopEffects(): void {
    this.slaver = 0;
    setStatus(this.obj.status, 'unselectable', false);
    this.world.setDisabled(this.obj, 'held', false);
  }

  private distance3dSquared(a: SimObject, b: SimObject): number {
    const dx = a.pos.x - b.pos.x;
    const dy = a.pos.y - b.pos.y;
    const dz = a.pos.z - b.pos.z;
    return dx * dx + dy * dy + dz * dz;
  }

  /** The nexus's goal position (EA `getGoalPosition`): where it was sent, else the end of its path, else where it stands. */
  private goalOf(master: SimObject): Vec2 {
    const goal = master.slots.ai?.goal();
    if (goal !== undefined && (goal.kind === 'move' || goal.kind === 'attackMove')) return { x: goal.to.x, y: goal.to.y };
    const path = master.slots.locomotion?.path();
    const last = path !== undefined && path.length > 0 ? path[path.length - 1] : undefined;
    return last === undefined ? { x: master.pos.x, y: master.pos.y } : { x: last.x, y: last.y };
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    const cfg = this.cfg;
    if (!this.enslaved) return SLEEP_FOREVER; // deviation: EA kills a member that has no master; one that was never enslaved (placed by a script or a test, awaiting a nexus that reclaims it) waits instead
    const master = this.slaver === 0 ? undefined : world.get(this.slaver);
    if (master === undefined || dead(master)) {
      // "you cannot return SLEEP_FOREVER unless you make yourself sleepy": a member whose nexus is gone is killed
      this.stopEffects();
      if (!dead(me)) bodyOf(me)?.kill(null);
      return SLEEP_FOREVER;
    }
    const ai = me.slots.ai;
    const masterAi = master.slots.ai;
    if (ai === undefined || masterAi === undefined) return 1;
    if (++this.framesToWait < ACT_EVERY) return 1;
    this.framesToWait = 0;
    const loco = me.slots.locomotion as LocomotionImpl | undefined;
    const masterLoco = master.slots.locomotion as LocomotionImpl | undefined;
    if (loco === undefined) return 1;

    let victim = ai.currentVictim?.() ?? null;
    const masterVictim = masterAi.currentVictim?.() ?? null;
    if (masterVictim !== null && masterVictim.kind === 'object') this.primaryVictim = masterVictim.id;
    const primary = this.primaryVictim === 0 ? undefined : world.get(this.primaryVictim);

    const masterMoving = masterLoco?.state() === 'moving';
    const away = this.distance3dSquared(me, master);
    const must = cfg.mustCatchUpRadius;
    if (away > must * must) {
      // "I'm too far from the nexus... I need to catch up now!"
      if (masterMoving) {
        const masterToGoal = masterLoco?.distanceToGoal() ?? 0;
        const myToGoal = loco.distanceToGoal();
        loco.useSet(masterToGoal > myToGoal ? 'wander' : 'panic'); // "I'm getting ahead of master, need to slow down" / "I'm lagging, so I need to snap to it!"
        const goal = this.goalOf(master);
        if (Math.sqrt(goal.x * goal.x + goal.y * goal.y) < 1) {
          ai.followPath([{ x: master.pos.x, y: master.pos.y }], 'ai'); // "if a nasty error has sent me to map origin"
        } else {
          const mine = ai.goal();
          const from = mine.kind === 'move' || mine.kind === 'attackMove' ? mine.to : { x: me.pos.x, y: me.pos.y };
          const delta = Math.sqrt((from.x - goal.x) * (from.x - goal.x) + (from.y - goal.y) * (from.y - goal.y));
          if (delta > 5 * CELL) ai.followPath([goal], 'ai'); // "only if I am not headed there already": the mob reconverges on the fly
        }
      } else {
        loco.useSet('panic'); // "master is still, so let's re group in a hurry"
        ai.followPath([{ x: master.pos.x, y: master.pos.y }], 'ai');
      }
      if (away > must * 3 * must * 3) {
        // "I am critically far, now!"
        this.crisis++;
        if (this.crisis > cfg.catchUpCrisisBailTimeTicks) {
          if (!dead(me)) bodyOf(me)?.kill(null);
          return 1;
        }
        if (this.crisis > cfg.catchUpCrisisBailTimeTicks / 3) ai.followPath([{ x: master.pos.x, y: master.pos.y }], 'ai'); // "NASTY BEEHIVE EFFECT"
      }
    } else if (loco.state() === 'moving') {
      // "we're all on a trip, together"
      this.crisis = 0;
      const seed = world.rng.int(0, 10);
      if (seed === 1) loco.useSet('wander');
      else if (seed === 2) loco.useSet('panic');
      else if (seed === 3) loco.useSet('normal');
    } else {
      // "give me something to do while I'm standing here..."
      this.crisis = 0;
      const nexus = spawnOf(master);
      if (nexus !== undefined) {
        if (masterAi.isIdle()) {
          // "if controlling player has pressed stop, we stop! That's it!"
          ai.stop();
          this.primaryVictim = 0;
          return 1;
        }
        if (this.maySelfTask(master, nexus.slaves())) {
          const range = weaponsOf(me)?.maxRange() ?? 0;
          const next = range > 0 ? world.services.combat.targeting.find(me, range) : null;
          if (next !== null && !(victim?.kind === 'object' && victim.id === next.id)) {
            victim = { kind: 'object', id: next.id };
            ai.attackObject(next.id); // "if there is someone else around to attack": go ahead and do it
            this.selfTasking = true;
          }
        }
        if (victim === null) {
          // "If I still don't have anyone to shoot at"
          if (primary !== undefined && !dead(primary)) ai.attackObject(primary.id); // "I remember the last target"
          this.selfTasking = false;
        }
      }
    }
    return 1;
  }

  /** EA `SpawnBehavior::maySpawnSelfTaskAI(ratio)`: the nexus's last order came from the AI, and fewer than `ratio` of its members are already self tasking. */
  private maySelfTask(master: SimObject, members: readonly ObjectId[]): boolean {
    if (members.length === 0 || this.squirrelliness === 0) return false;
    if (master.slots.ai?.lastCommandSource() !== 'ai') return false;
    let on = 0;
    for (const id of members) if (mobMemberOf(this.world.get(id))?.isSelfTasking() === true) on++;
    return on / members.length < this.squirrelliness;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.slaver);
    h.bool(this.enslaved);
    h.i32(this.framesToWait);
    h.u32(this.crisis);
    h.u32(this.primaryVictim);
    h.bool(this.selfTasking);
  }
}

const mobMemberFactory: ComponentFactory = {
  type: 'mobMemberSlaved',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new MobMember(moduleKey(obj, ctx, 'mobMemberSlaved'), obj, config as MobMemberRuntimeConfig, ctx.world);
  },
};

export const mobFactories: readonly ComponentFactory[] = [mobMemberFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(MobMember);
