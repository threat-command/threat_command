// `dock.supplyCenter`, `dock.supplyWarehouse`, `dock.repair` on the shared dock core (plan 6.7, docs/components/dock.md).
// `parts/b.ts` imports `dockFactories` and `registerDocks`.

import type { Component, ComponentFactory, Ctx, DockGeometryDef, HashWriter, SimObject, Vec3, World } from '../contracts';
import { withState } from '../persist/registry';
import { hasStatus } from '../core/status';
import { distanceSquared } from '../spatial/distance';
import { boundingCircleRadius } from '../spatial/geometry';
import { DockCore } from './dockCore';
import type { DockConfig, DockSlotImpl } from './dockCore';

export { DYNAMIC_APPROACH } from './dockCore';
export type { DockSlotImpl } from './dockCore';

const f = Math.fround;

type Obj = Record<string, unknown>;
const rec = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const point = (v: unknown): Vec3 | null => {
  if (typeof v !== 'object' || v === null) return null;
  const p = v as Obj;
  return { x: num(p.x, 0), y: num(p.y, 0), z: num(p.z, 0) };
};

/** Reads the shared part of a `dock.*` config (`gen.rules/2`: `numberApproachPositions`, `allowsPassthrough`, `geometry`). */
export function readDockConfig(config: unknown): DockConfig {
  const c = rec(config);
  const g = c.geometry;
  let geometry: DockGeometryDef | null = null;
  if (typeof g === 'object' && g !== null) {
    const gr = g as Obj;
    geometry = { start: point(gr.start), action: point(gr.action), end: point(gr.end), waiting: Array.isArray(gr.waiting) ? gr.waiting.map((w) => point(w) as Vec3) : [] };
  }
  return { numberApproachPositions: num(c.numberApproachPositions, 0), allowsPassthrough: c.allowsPassthrough !== false, geometry };
}

interface KindHooks {
  kind: DockSlotImpl['kind'];
  action(self: SimObject, docker: SimObject, world: World): boolean;
  boxesStored?(): number;
  startingBoxes?(): number;
  setBoxes?(n: number): void;
  writeHash(h: HashWriter): void;
}

function build(type: string, obj: SimObject, world: World, config: unknown, hooks: KindHooks): Component {
  const core = new DockCore(obj, world, readDockConfig(config));
  const slot: DockSlotImpl = {
    kind: hooks.kind,
    rallyPointAfterDock: false,
    isClearToApproach: (d) => core.isClearToApproach(d),
    reserveApproach: (d) => core.reserveApproach(d),
    advanceApproach: (d, i) => core.advanceApproach(d, i),
    isClearToAdvance: (d, i) => core.isClearToAdvance(d, i),
    isClearToEnter: (d) => core.isClearToEnter(d),
    enterPos: (d) => core.enterPos(d),
    dockPos: (d) => core.dockPos(d),
    exitPos: (d) => core.exitPos(d),
    onApproachReached: (d) => core.onApproachReached(d),
    onEnterReached: (d) => core.onEnterReached(d),
    onDockReached: (d) => core.onDockReached(d),
    onExitReached: (d) => core.onExitReached(d),
    cancel: (d) => core.cancel(d),
    action: (d) => hooks.action(obj, d, world),
    ...(hooks.boxesStored === undefined ? {} : { boxesStored: hooks.boxesStored }),
    ...(hooks.startingBoxes === undefined ? {} : { startingBoxes: hooks.startingBoxes }),
    ...(hooks.setBoxes === undefined ? {} : { setBoxes: hooks.setBoxes }),
  };
  obj.slots.dock = slot;
  // save/load stage 2: the dock core and the kind's hooks (with their own state) are the component's state
  return withState(withState({
    type,
    key: type,
    update() {
      core.update();
      return 1;
    },
    onDisabledEdge(_ctx: Ctx, becoming: boolean) {
      core.setCrippled(becoming); // a disabled dock accepts approaches but admits nobody (DockUpdate.cpp:409)
    },
    writeHash(h: HashWriter) {
      core.writeHash(h);
      hooks.writeHash(h);
    },
  }, core), hooks);
}

// ----- supply center ---------------------------------------------------------------------------------

/** EA `SupplyCenterDockUpdate::action`: unloads every box at once and pays `boxes x valuePerSupplyBox + boost`; one action, then the dock is done. */
function centerAction(self: SimObject, docker: SimObject, world: World): boolean {
  const truck = docker.slots.supplyTruck;
  if (truck === undefined) return false;
  let value = 0;
  while (truck.loseOneBox()) value += world.gameData.valuePerSupplyBox;
  value += truck.upgradedBoost();
  if (value > 0) {
    world.services.economy.deposit(self.owner, value, 'supply');
    world.emit({ type: 'supplyDelivered', truck: docker.id, center: self.id, amount: value });
  }
  return false;
}

export const dockSupplyCenterFactory: ComponentFactory = {
  type: 'dock.supplyCenter',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx) => build('dock.supplyCenter', obj, ctx.world, config, { kind: 'supplyCenter', action: centerAction, writeHash() {} }),
};

// ----- supply warehouse -------------------------------------------------------------------------------

export const dockSupplyWarehouseFactory: ComponentFactory = {
  type: 'dock.supplyWarehouse',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const c = rec(config);
    const start = Math.max(0, Math.trunc(num(c.startingBoxes, 0)));
    const st = {
      boxes: start,
    };
    const deleteWhenEmpty = c.deleteWhenEmpty === true;
    return build('dock.supplyWarehouse', obj, ctx.world, config, withState({
      kind: 'supplyWarehouse',
      boxesStored: () => st.boxes,
      startingBoxes: () => start,
      setBoxes(n) {
        st.boxes = Math.max(0, Math.trunc(n));
      },
      /** EA `SupplyWarehouseDockUpdate::action`: one box per action while the docker has room; the action that finds it full ends the dock. */
      action(self, docker, world) {
        if (st.boxes === 0) return false;
        // A ground docker must be within one bounding diameter of the dock, or it twitches and tries again. Aircraft are exempt: EA's
        // helicopters hold still at the dock, while a hover locomotor here can carry a Chinook past its goal on momentum.
        const closeEnough = boundingCircleRadius(docker.geometry) * 2;
        if (docker.layer !== 'air' && distanceSquared(docker.pos, docker.geometry, self.pos, self.geometry, 'boundingCircle2d') > closeEnough * closeEnough) {
          docker.pos.x += world.rng.real(-4, 4);
          docker.pos.y += world.rng.real(-4, 4);
          return false;
        }
        st.boxes--; // so the docker sees the stock as it is after taking this one
        const truck = docker.slots.supplyTruck;
        if (truck !== undefined && truck.gainOneBox(st.boxes)) {
          world.emit({ type: 'boxGained', truck: docker.id, dock: self.id, boxes: truck.boxes(), stock: st.boxes });
          if (st.boxes === 0 && deleteWhenEmpty) {
            world.destroy(self.id);
            return false;
          }
          return true;
        }
        st.boxes++; // nobody could take it
        return false;
      },
      writeHash: (h) => h.u32(st.boxes),
    }, st));
  },
};

// ----- repair dock ------------------------------------------------------------------------------------

export const dockRepairFactory: ComponentFactory = {
  type: 'dock.repair',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const fullHealTicks = Math.max(1, num(rec(config).timeForFullHealTicks, 1));
    const mem = {
      lastRepair: 0,
      perTick: 0,
    };
    return build('dock.repair', obj, ctx.world, config, withState({
      kind: 'repair',
      /** EA `RepairDockUpdate::action`: heals the docker over `timeForFullHeal` from its health on arrival, whatever that was. */
      action(_self, docker) {
        const body = docker.slots.body;
        if (body === undefined) return false;
        if (mem.lastRepair === 0) {
          mem.lastRepair = docker.id;
          mem.perTick = f((body.maxHealth - body.health) / fullHealTicks);
        }
        if (body.health >= body.maxHealth) {
          mem.lastRepair = 0;
          return false;
        }
        body.heal(mem.perTick);
        return true;
      },
      writeHash(h) {
        h.u32(mem.lastRepair);
        h.f64(mem.perTick);
      },
    }, mem));
  },
};

export const dockFactories: readonly ComponentFactory[] = [dockSupplyCenterFactory, dockSupplyWarehouseFactory, dockRepairFactory];

/** The dock slot of an object that is alive and docks things, else undefined. */
export function dockOf(obj: SimObject | undefined): DockSlotImpl | undefined {
  if (obj === undefined || hasStatus(obj.status, 'destroyed')) return undefined;
  return obj.slots.dock as DockSlotImpl | undefined;
}

/** Docks need no world-level registration (the `dock` behaviour and command live in `ai/dock`). */
export function registerDocks(_world: World): void {}
