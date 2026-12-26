// Owner: WP-B (Milestone 6). Assisted targeting (the Patriot battery): when one battery fires at a target, every other battery of the same kind owned by the
// same player within the weapon's `RequestAssistRange` that is free to help is told to shoot at it too, with its assist weapon, for a clip's worth of shots
// (EA `AssistedTargetingUpdate` and `Weapon::processRequestAssistance`, AssistedTargetingUpdate.cpp:85-114, Weapon.cpp:2501, 2884-2938).
// The asked battery locks its assist weapon slot until the attack is over, then goes back to choosing its own.
// Spec: docs/components/assisted-targeting.md

import type { AiBehaviour, Component, ComponentFactory, HashWriter, ObjectId, SimObject, Vec2, WeaponSlot, World } from '../contracts';
import { hasStatus } from '../core/status';
import { CONTINUE, FAILURE, SUCCESS } from '../ai/machine';
import { attackStep } from './attack';
import { weaponsOf } from './slots';
import { persistClasses, recipe, withState } from '../persist/registry';

export interface AssistedTargetingConfig {
  assistingClipSize: number;
  assistingWeaponSlot: WeaponSlot;
  laserFromAssisted?: string | null;
  laserToTarget?: string | null;
}

export interface AssistedTargetingRuntime {
  /** EA `isFreeToAssist`: able to attack and its weapon ready to fire. */
  isFreeToAssist(): boolean;
  /** EA `assistAttack`: lock the assist slot and shoot at `victim` for the configured clip size. */
  assistAttack(requester: SimObject, victim: SimObject): void;
}

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own runtime
const registry = new WeakMap<SimObject, AssistedTargetingRuntime>();

export function assistedTargetingOf(obj: SimObject): AssistedTargetingRuntime | undefined {
  return registry.get(obj);
}

function isConfig(c: unknown): c is AssistedTargetingConfig {
  return typeof c === 'object' && c !== null && typeof (c as AssistedTargetingConfig).assistingClipSize === 'number' && typeof (c as AssistedTargetingConfig).assistingWeaponSlot === 'string';
}

/** The attack an asked battery runs: shoot the victim until `maxShots` shots have gone out, the victim is gone or out of reach. */
function makeAssistBehaviour(world: World, victimId: ObjectId, slot: WeaponSlot, maxShots: number, owner: AssistedTargeting): AiBehaviour {
  const st = {
    fromShots: 0,
  };
  const pos = (): Vec2 | null => {
    const v = world.get(victimId);
    return v === undefined ? null : { x: v.pos.x, y: v.pos.y };
  };
  const behaviour: AiBehaviour = withState({
    name: 'assistAttack',
    onEnter(env) {
      st.fromShots = weaponsOf(env.obj)?.shotsFired ?? 0;
      return CONTINUE;
    },
    update(env) {
      const weapons = weaponsOf(env.obj);
      const at = pos();
      const victim = world.get(victimId);
      if (weapons === undefined || at === null || victim === undefined || hasStatus(victim.status, 'destroyed') || hasStatus(victim.status, 'dying')) return SUCCESS;
      if (weapons.shotsFired - st.fromShots >= maxShots) return SUCCESS;
      const step = attackStep(env.obj, { kind: 'object', id: victimId }, at);
      if (step.result === 'noWeapon') return FAILURE;
      if (step.result === 'outOfRange') return SUCCESS; // a battery cannot move into range: nothing to do
      void slot;
      return CONTINUE;
    },
    onExit(env) {
      // an order that replaces this one with a fresh assist has just taken its own lock: leave it
      if (owner.current === behaviour) weaponsOf(env.obj)?.releaseWeaponLock('temporary');
    },
    writeHash(h: HashWriter) {
      h.u32(victimId);
      h.u32(st.fromShots);
    },
  }, st);
  return behaviour;
}
/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments. */
const assistBehaviour = recipe('combat.assistAttack', makeAssistBehaviour);

class AssistedTargeting implements Component, AssistedTargetingRuntime {
  readonly type = 'assistedTargeting';
  /** The assist order in force, so a replaced one does not release the lock its successor took. */
  current: AiBehaviour | null = null;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: AssistedTargetingConfig, private readonly world: World) {
    registry.set(obj, this);
  }

  isFreeToAssist(): boolean {
    const o = this.obj;
    if (hasStatus(o.status, 'underConstruction') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed')) return false;
    if ((o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0) return false; // unpowered, hacked, EMP ...: not able to attack
    const weapons = weaponsOf(o);
    return weapons !== undefined && weapons.status(this.cfg.assistingWeaponSlot) === 'ready';
  }

  assistAttack(_requester: SimObject, victim: SimObject): void {
    const o = this.obj;
    const ai = o.slots.ai;
    const weapons = weaponsOf(o);
    if (ai === undefined || weapons === undefined) return;
    // lock it just till the weapon is empty or the attack is "done"
    if (!weapons.lockWeapon(this.cfg.assistingWeaponSlot, 'temporary')) return;
    // the lock binds itself to the AI order the first time a weapon is chosen under it (the order is not the current goal until the AI next runs)
    const behaviour = assistBehaviour(this.world, victim.id, this.cfg.assistingWeaponSlot, this.cfg.assistingClipSize, this);
    this.current = behaviour;
    ai.run(behaviour, 'ai');
  }

  writeHash(): void {
    // no state of its own: the lock and the attack are hashed by the weapons and the AI
  }
}

/**
 * EA `Weapon::processRequestAssistance`: asks every other object of the requester's player and kind, within `range` (2D, centre to centre), to join in.
 * Called by the weapon that is about to fire at `victim`.
 */
export function requestAssistance(world: World, requester: SimObject, victim: SimObject, range: number): void {
  const rangeSq = range * range;
  for (const o of world.objects()) {
    if (o === requester || o.owner !== requester.owner || o.template.id !== requester.template.id) continue;
    const dx = o.pos.x - requester.pos.x;
    const dy = o.pos.y - requester.pos.y;
    if (dx * dx + dy * dy > rangeSq) continue;
    const module = assistedTargetingOf(o);
    if (module === undefined || !module.isFreeToAssist()) continue;
    module.assistAttack(requester, victim);
  }
}

export const assistedTargetingFactory: ComponentFactory = {
  type: 'assistedTargeting',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'assistedTargeting')?.key ?? 'assistedTargeting';
    // A gen.rules/2 pack names the module with an empty config: inert, the Patriot fires alone.
    if (!isConfig(config)) return { type: 'assistedTargeting', key, writeHash: () => {} };
    return new AssistedTargeting(key, obj, config, ctx.world);
  },
};

/** Registered by `parts/m6b.ts`. */
export const assistedTargetingFactories: readonly ComponentFactory[] = [assistedTargetingFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AssistedTargeting);
