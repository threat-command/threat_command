// The build assistant service (EA `BuildAssistant`): placement legality, footprints, the sell list and cancelling a
// construction (plan 3.4, 6.5; docs/components/{placement,sell,construction}.md). The world builds this service when
// `SimConfig.services.buildAssistant` is absent. `step()` is scheduler step 5b (the sell list); `writeHash` contributes
// the objects being sold and the healing claims.

import type { BuildAssistant, DamageInfo, FootprintCells, SimObject, World } from '../contracts';
import { footprintCells } from '../path/classify';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { registerNewFootprints } from './footprints';
import { isLegalToBuild } from './placement';
import { pathfinderOf } from './queries';
import { constructionState, writeConstructionHash } from './state';

const f = Math.fround;
/** Ticks the scaffold stays up before the sale starts counting down (`FRAMES_TO_ALLOW_SCAFFOLD`, BuildAssistant.cpp:176). */
export const FRAMES_TO_ALLOW_SCAFFOLD = 45;
/** Ticks the sale counts down over (`TOTAL_FRAMES_TO_SELL_OBJECT`, BuildAssistant.cpp:177): the percent falls by 100 / 90 per tick. */
export const TOTAL_FRAMES_TO_SELL_OBJECT = 90;
/** The percent a sale starts from and the percent at which it pays out (BuildAssistant.cpp:1527, 250). */
export const SELL_START_PERCENT = f(99.9);
export const SELL_END_PERCENT = -50;

/** What a sale pays: the template's `refund` when it has one, else the build cost times `sellPercentage` truncated (BuildAssistant.cpp:256-262). */
export function sellValue(world: World, obj: SimObject): number {
  if (obj.template.cost.refund !== 0) return obj.template.cost.refund;
  return Math.trunc(f(world.services.economy.calcCostToBuild(obj.owner, obj.template) * f(world.gameData.sellPercentage)));
}

export function createBuildAssistant(world: World): BuildAssistant {
  // persist: explicit - the world's construction state, World.persistent (constructionState)
  const state = constructionState(world);

  function cancelProduction(obj: SimObject): void {
    obj.slots.production?.cancelAll(true);
  }

  const self: BuildAssistant = {
    isLegalToBuild: (builder, template, pos, yaw, flags) => isLegalToBuild(world, builder, template, pos, yaw, flags),

    footprint(template, pos, yaw): FootprintCells {
      const t = world.content.template(template);
      const pf = pathfinderOf(world);
      if (t === undefined || pf === null) return [];
      return footprintCells(pf.grid, t.geometry, { x: pos.x, y: pos.y, z: 0 }, yaw, world.gameData.symmetricFootprints).map((i) => ({ cx: pf.grid.cxOf(i), cy: pf.grid.cyOf(i) }));
    },

    /** `BuildAssistant::sellObject`: the construction percent starts at 99.9 and counts down after the scaffold delay. */
    sell(obj): boolean {
      if (!obj.template.kinds.includes('structure') || hasStatus(obj.status, 'destroyed') || hasStatus(obj.status, 'dying')) return false;
      if (hasStatus(obj.status, 'underConstruction') || state.sellList.some((e) => e.id === obj.id)) return false;
      obj.constructionPercent = SELL_START_PERCENT;
      state.sellList.unshift({ id: obj.id, sellTick: world.tick });
      setCondition(obj.conditions, 'partiallyConstructed');
      setCondition(obj.conditions, 'activelyBeingConstructed');
      setStatus(obj.status, 'sold');
      setStatus(obj.status, 'unselectable');
      cancelProduction(obj); // refunded at the start of the sale
      for (const c of obj.components) c.onSold?.({ tick: world.tick, world, self: obj }); // containers decide what happens to their passengers
      obj.slots.ai?.stop();
      return true;
    },

    /** `MSG_DOZER_CANCEL_CONSTRUCT` (GameLogicDispatch.cpp:1438): the full cost comes back, then the structure is killed. */
    cancelConstruction(obj): boolean {
      if (!hasStatus(obj.status, 'underConstruction') || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return false;
      let refund = 0;
      if (!hasStatus(obj.status, 'reconstructing')) {
        refund = world.services.economy.calcCostToBuild(obj.owner, obj.template);
        world.services.economy.deposit(obj.owner, refund, 'refund');
      }
      world.emit({ type: 'constructionCancelled', id: obj.id, refund });
      const body = obj.slots.body;
      if (body !== undefined) body.kill(null);
      else {
        const info: DamageInfo = { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null };
        world.kill(obj.id, { damage: info, killer: null });
        world.destroy(obj.id);
      }
      return true;
    },

    /** `BuildAssistant::update`: counts every sale down; at -50 percent it pays, cancels production and destroys the object. */
    step(): void {
      registerNewFootprints(world);
      for (const entry of [...state.sellList]) {
        const obj = world.get(entry.id);
        if (obj === undefined || hasStatus(obj.status, 'destroyed')) {
          state.sellList.splice(state.sellList.indexOf(entry), 1);
          continue;
        }
        if (world.tick - entry.sellTick >= FRAMES_TO_ALLOW_SCAFFOLD) {
          const previous = obj.constructionPercent;
          obj.constructionPercent = f(previous - f(100 / TOTAL_FRAMES_TO_SELL_OBJECT));
          if (previous > 0 && obj.constructionPercent <= 0) {
            setCondition(obj.conditions, 'partiallyConstructed', false);
            setCondition(obj.conditions, 'activelyBeingConstructed', false);
            setCondition(obj.conditions, 'sold');
          }
        }
        if (obj.constructionPercent <= SELL_END_PERCENT) {
          const value = sellValue(world, obj);
          world.services.economy.deposit(obj.owner, value, 'sell');
          cancelProduction(obj);
          world.emit({ type: 'sold', id: obj.id, refund: value });
          world.destroy(obj.id);
          state.sellList.splice(state.sellList.indexOf(entry), 1);
        }
      }
    },

    writeHash: (h) => writeConstructionHash(world, h),
  };
  return self;
}
