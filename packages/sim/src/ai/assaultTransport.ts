// Owner: WP-C (Milestone 6b). `ai.assaultTransport` (EA `AssaultTransportAIUpdate`, AssaultTransportAIUpdate.cpp:57-486): the Troop Crawler's AI. Told to attack an object or attack-move, it fires
// a dummy `deploy` weapon at the target (`beginAssault`, called by the weapon code, Weapon.cpp:2519); its healthy passengers then leave and attack that target, wounded ones (below
// `MembersGetHealedAtLifeRatio`) go back in to be healed, and an idle order or a new order calls them home. Passengers added after the order are "new members" and stay inside until the next
// attack order. When the transport dies its members are given the original order. Spec: docs/components/assault-transport.md.
// Deviations: EA's `aiExit` is the container's `exitOne`; `setAllowedToChase` has no counterpart (our attack states always pursue).

import type { AiAssaultTransportConfig } from '@threat-command/packs/sim';
import type { AiBehaviour, AiSlot, Component, ComponentFactory, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { bodyOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import { effectivelyDead, liveObject } from '../specialAbility/busy';
import { buildAi } from './basic';
import { persistClasses } from '../persist/registry';

/** EA `MAX_TRANSPORT_SLOTS`. */
export const MAX_TRANSPORT_SLOTS = 10;

class AssaultTransport {
  members: ObjectId[] = [];
  wounded: boolean[] = [];
  fresh: boolean[] = [];
  attackMoveGoal: Vec2 = { x: 0, y: 0 };
  designated: ObjectId = 0;
  isAttackMove = false;
  isAttackObject = false;
  newOccupantsAreNew = false;
  private finalOrdersGiven = false;

  constructor(private readonly obj: SimObject, private readonly cfg: AiAssaultTransportConfig, private readonly world: World, private readonly raw: AiSlot) {}

  /** EA `reset`. */
  reset(): void {
    this.members = [];
    this.wounded = [];
    this.fresh = [];
    this.attackMoveGoal = { x: 0, y: 0 };
    this.designated = 0;
    this.isAttackMove = false;
    this.isAttackObject = false;
    this.newOccupantsAreNew = false;
  }

  /** The weapon code tells the transport it is in range and has fired the deploy weapon (Weapon.cpp:2527). */
  beginAssault(target: SimObject | undefined): void {
    if (target !== undefined) this.designated = target.id;
  }

  private isWounded(m: SimObject): boolean {
    const b = bodyOf(m);
    return b !== undefined && b.health / b.maxHealth < this.cfg.membersGetHealedAtLifeRatio;
  }

  private isHealthy(m: SimObject): boolean {
    const b = bodyOf(m);
    return b !== undefined && b.health === b.maxHealth;
  }

  /** EA `retrieveMembers`: everyone outside goes back in. */
  retrieveMembers(): void {
    for (const id of this.members) {
      const m = this.world.get(id);
      const ai = m?.slots.ai;
      if (m !== undefined && ai !== undefined && m.containedBy === null && ai.stateName() !== 'behaviour.enter') ai.enter(this.obj.id, 'ai');
    }
  }

  /** EA `giveFinalOrders`: the transport is dead; the members carry on with the order it had. */
  private giveFinalOrders(): void {
    if (this.finalOrdersGiven) return;
    this.finalOrdersGiven = true;
    for (const id of this.members) {
      const m = this.world.get(id);
      const ai = m?.slots.ai;
      if (m === undefined || ai === undefined) continue;
      const target = liveObject(this.world, this.designated);
      if (this.isAttackObject && target !== undefined) ai.attackObject(target.id);
      else if (this.isAttackMove) ai.attackMove(this.attackMoveGoal);
    }
  }

  /**
   * EA removes a member whose last command did not come from the AI. Our slot methods do not carry a source, so a member is "given another order" when it is outside and its goal is
   * none of the orders this module gives (attack the designated target, go back in, stand idle).
   */
  private givenAnotherOrder(m: SimObject): boolean {
    const ai = m.slots.ai;
    if (ai === undefined) return true;
    if (m.containedBy !== null) return false;
    if (ai.stateName() === 'behaviour.enter') return false;
    const g = ai.goal();
    if (g.kind === 'idle') return false;
    return !(g.kind === 'attackObject' && g.target === this.designated);
  }

  /** EA `update` (:150). */
  step(): void {
    const { obj, world } = this;
    if (effectivelyDead(obj)) {
      this.giveFinalOrders();
      return;
    }
    // remove the dead and those given another order
    for (let i = this.members.length - 1; i >= 0; i--) {
      const m = world.get(this.members[i] as ObjectId);
      if (m === undefined || effectivelyDead(m) || this.givenAnotherOrder(m)) {
        this.members.splice(i, 1);
        this.wounded.splice(i, 1);
        this.fresh.splice(i, 1);
      }
    }
    // add new passengers
    const contain = obj.slots.contain;
    if (contain !== undefined) {
      for (const pid of contain.passengers()) {
        if (this.members.includes(pid)) continue;
        if (this.members.length >= MAX_TRANSPORT_SLOTS) continue;
        const p = world.get(pid);
        if (p === undefined) continue;
        this.members.push(pid);
        this.wounded.push(this.isWounded(p));
        this.fresh.push(this.newOccupantsAreNew); // "New members won't eject out until a new attack order is issued."
      }
      this.newOccupantsAreNew = true;
    }
    // "If all members are new members, and the transport itself is still attacking, stop!"
    if (hasStatus(obj.status, 'isAttacking') && this.fresh.every((f) => f) ) {
      this.raw.stop();
      return;
    }
    const target = liveObject(world, this.designated);
    if (target !== undefined) {
      for (let i = 0; i < this.members.length; i++) {
        const m = world.get(this.members[i] as ObjectId);
        const ai = m?.slots.ai;
        if (m === undefined || ai === undefined) continue;
        const contained = m.containedBy !== null;
        const wounded = this.isWounded(m);
        if (contained && this.isHealthy(m) && this.fresh[i] !== true) {
          contain?.exitOne?.(m); // "This contained member is healthy so order him to exit to start fighting!"
        }
        if (!contained) {
          if (wounded) {
            if (ai.stateName() !== 'behaviour.enter') ai.enter(obj.id, 'ai'); // "Order wounded members back to get healed."
          } else if (!(m.slots.locomotion?.state() === 'moving')) {
            const g = ai.goal();
            if (!(g.kind === 'attackObject' && g.target === target.id)) ai.attackObject(target.id); // "order him to attack the designated target"
          }
        }
      }
    } else if (this.isAttackMove && this.raw.stateName() !== 'attackMove') {
      this.raw.attackMove(this.attackMoveGoal); // "Continue to move towards the attackmove area."
    } else if (this.isAttackObject) {
      this.retrieveMembers();
    }
  }

  writeHash(h: HashWriter): void {
    h.u32(this.members.length);
    for (let i = 0; i < this.members.length; i++) {
      h.u32(this.members[i] as ObjectId);
      h.bool(this.wounded[i] === true);
      h.bool(this.fresh[i] === true);
    }
    h.f64(this.attackMoveGoal.x);
    h.f64(this.attackMoveGoal.y);
    h.u32(this.designated);
    h.bool(this.isAttackMove);
    h.bool(this.isAttackObject);
    h.bool(this.newOccupantsAreNew);
  }
}

/** The assault logic of an object, or undefined (the weapon code calls `beginAssault` on it when a `deploy` weapon fires). */
export function assaultTransportOf(o: SimObject): AssaultTransportHandle | undefined {
  return (o.components.find((c) => c.type === 'ai.assaultTransport') as (Component & { assault?: AssaultTransport }) | undefined)?.assault;
}
export type AssaultTransportHandle = Pick<AssaultTransport, 'beginAssault' | 'members' | 'designated' | 'retrieveMembers'>;

export const assaultTransportFactory: ComponentFactory = {
  type: 'ai.assaultTransport',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const { component } = buildAi('ai.assaultTransport', obj, config, ctx.world, false);
    const raw = obj.slots.ai as AiSlot;
    const assault = new AssaultTransport(obj, config as AiAssaultTransportConfig, ctx.world, raw);
    // EA `aiDoCommand`: a command that did not come from the AI itself resets the assault; attack-move and attack-object arm it.
    const wrapped: AiSlot = {
      ...raw,
      attackMove: (to) => { assault.reset(); assault.attackMoveGoal = { x: to.x, y: to.y }; assault.isAttackMove = true; raw.attackMove(to); },
      attackObject: (t) => { assault.reset(); assault.isAttackObject = true; raw.attackObject(t); },
      stop: () => { assault.designated = 0; assault.retrieveMembers(); assault.reset(); raw.stop(); },
      moveTo: (to) => { assault.reset(); raw.moveTo(to); },
      attackPosition: (to) => { assault.reset(); raw.attackPosition(to); },
      guardPosition: (at, mode) => { assault.reset(); raw.guardPosition(at, mode); },
      guardObject: (t, mode) => { assault.reset(); raw.guardObject(t, mode); },
      run: (b: AiBehaviour, source) => { if (source !== 'ai') assault.reset(); raw.run(b, source); },
      followPath: (points, source) => { if (source !== 'ai') assault.reset(); raw.followPath(points, source); },
    };
    obj.slots.ai = wrapped;
    return {
      ...component,
      assault,
      update(c: UpdateContext): Sleep {
        assault.step();
        component.update?.(c);
        return 1; // "must not sleep"
      },
      writeHash(h: HashWriter): void {
        component.writeHash(h);
        assault.writeHash(h);
      },
    } as Component;
  },
};

export const assaultTransportFactories: readonly ComponentFactory[] = [assaultTransportFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AssaultTransport);
