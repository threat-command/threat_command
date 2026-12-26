// Owner: WP-A (A2) (Milestone 6b). `emp`: EA `EMPUpdate.cpp`, the EMP pulse object (the China EMP bomb, the EMP mines' spheroid, the Patriot-killing EMP missile). It lives
// `Lifetime`, and when `StartFadeTime` has passed it disables the electronics in range for `DisabledDuration`. Docs: docs/components/emp.md.
//
// Who is hit (EMPUpdate.cpp:204-275, a chain whose order matters and is kept as written):
//   - itself is never; if the pulse's producer was attacking an airborne target, only airborne things are hit;
//   - with `DoesNotAffectMyOwnBuildings`, the owner's own structures are skipped;
//   - anything that is not a vehicle, a structure or a "spawns are the weapons" object (infantry, projectiles) is skipped;
//   - an aircraft in the sky is killed (unless EMP hardened), not disabled;
//   - a structure is disabled only when it is a faction structure (a base building, not a lamp or a tech building); the `DoesNotAffect ALLIES` rule is NOT applied to structures (it sits
//     in the `else` of that branch, so an allied structure is hit);
//   - any other (vehicles): skipped when `DoesNotAffect` lists allies and it is an ally;
//   - the rest are disabled with the `emp` type until `now + DisabledDuration`.
// Then the 2003 patch's edge case: an aircraft the producer was attacking that the blast "missed" (not hit by the loop) but is within `2 x radius` (as a squared distance, as written) or
// 40 of the pulse is disabled too, unless EMP hardened. Differences from EA: the sparks and the tint are presentation; the scale and orientation draws of the constructor are kept
// as two draws of the logic stream so it stays aligned.

import type { Component, ComponentFactory, ObjectId, SimObject, UpdateContext } from '../../contracts';
import { bodyOf, moduleKey } from '../../combat/slots';
import { hasStatus } from '../../core/status';
import { PI } from '../../math/dmath';
import { withState } from '../../persist/registry';

interface EmpRuntime {
  disabledDurationTicks: number;
  lifetimeTicks: number;
  startFadeTicks: number;
  effectRadius: number;
  doesNotAffect: readonly string[];
  doesNotAffectMyOwnBuildings: boolean;
}

/** EA `KINDOFMASK_FS`: the faction structures. */
export const FACTION_STRUCTURE_KINDS: readonly string[] = [
  'fsFactory', 'fsBaseDefense', 'fsTechnology', 'fsSupplyDropzone', 'fsSuperweapon', 'fsBlackMarket', 'fsSupplyCenter', 'fsStrategyCenter', 'fsFake', 'fsInternetCenter', 'fsAdvancedTech',
  'fsBarracks', 'fsWarFactory', 'fsAirfield',
];
export const isFactionStructure = (o: SimObject): boolean => FACTION_STRUCTURE_KINDS.some((k) => o.template.kinds.includes(k));
const kind = (o: SimObject, k: string): boolean => o.template.kinds.includes(k);
const airborne = (o: SimObject): boolean => hasStatus(o.status, 'airborneTarget');

export const empFactory: ComponentFactory = {
  type: 'emp',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as EmpRuntime;
    const world = ctx.world;
    const now0 = ctx.tick;
    world.rng.real(0, 1); // m_targetScale = GameLogicRandomValueReal( targetScaleMin, targetScaleMax )
    obj.yaw = world.rng.real(-PI, PI); // getObject()->setOrientation( GameLogicRandomValueReal( -PI, PI ) )
    // the ticks it plays and dies at are set when it is made: state, so a load keeps them (save/load stage 2)
    const st = {
      fired: false,
      dieTick: now0 + cfg.lifetimeTicks,
      playTick: now0 + cfg.startFadeTicks,
    };

    const disable = (v: SimObject): void => {
      world.powers.setDisabledUntil(v, 'emp', world.tick + cfg.disabledDurationTicks);
    };

    const doDisableAttack = (): void => {
      const pos = obj.pos;
      const producer = obj.producer === null ? undefined : world.get(obj.producer);
      let intended: SimObject | undefined;
      let onlyAirborne = false;
      const goal = producer?.slots.ai?.goal();
      if (goal !== undefined && goal.kind === 'attackObject') {
        intended = world.get(goal.target);
        if (intended !== undefined && airborne(intended)) onlyAirborne = true;
      }
      let intendedProcessed = false;
      const victims = cfg.effectRadius > 0 ? world.services.partition.inRange(pos, cfg.effectRadius, 'boundingSphere3d') : [];
      for (const v of victims) {
        if (v === obj) continue;
        if (onlyAirborne && !airborne(v)) continue;
        if (cfg.doesNotAffectMyOwnBuildings && kind(v, 'structure') && v.owner === obj.owner) continue;
        if (!kind(v, 'vehicle') && !kind(v, 'structure') && !kind(v, 'spawnsAreTheWeapons')) continue;
        if (kind(v, 'aircraft') && airborne(v)) {
          if (kind(v, 'empHardened')) continue;
          bodyOf(v)?.kill(obj.id); // "@todo this should use some sort of DEADSTICK DIE": the aircraft in the sky is destroyed
          continue;
        }
        if (kind(v, 'structure')) {
          if (!isFactionStructure(v)) continue;
        } else if (cfg.doesNotAffect.includes('allies') && world.relationship(obj.owner, v.owner) === 'allies') {
          continue;
        }
        disable(v);
        if (intended === v) intendedProcessed = true;
      }
      // the 2003 patch: the intended victim missed by the blast
      if (intended !== undefined && !intendedProcessed && kind(intended, 'aircraft') && !kind(intended, 'empHardened')) {
        const dx = intended.pos.x - pos.x;
        const dy = intended.pos.y - pos.y;
        const dz = intended.pos.z - pos.z;
        const lengthSqr = dx * dx + dy * dy + dz * dz;
        if (lengthSqr <= cfg.effectRadius * 2 || lengthSqr <= 40 * 40) disable(intended);
      }
    };

    const c: Component = withState({
      type: 'emp',
      key: moduleKey(obj, ctx, 'emp'),
      update(u: UpdateContext) {
        const now = u.tick;
        if (now === st.playTick && !st.fired) {
          st.fired = true;
          doDisableAttack();
        }
        if (now >= st.dieTick) bodyOf(obj)?.kill();
        return 1;
      },
      writeHash(h) {
        h.bool(st.fired);
      },
    }, st);
    return c;
  },
};

export type { ObjectId };
export const empFactories: readonly ComponentFactory[] = [empFactory];
