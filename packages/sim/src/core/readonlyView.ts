// The read-only world a controller sees (Milestone 6 decisions M6-D1, M6-D2; docs/components/controllers.md).
//
// `createReadonlyView` is a thin facade over the world: facts and read-only queries, no way to change anything. The type system
// (`DeepReadonly`) stops an assignment at compile time. `guardView` adds a runtime guard for tests (`SimConfig.guardControllers`): a proxy
// that throws on any write, delete or define, on a mutating Set / Map / typed-array method, and on any attempt to reach past the view. A method call
// on an object slot cannot be told apart from a read, so the guard cannot see it; command-replay equivalence (controllers off gives the same
// world hashes) is what catches that, and both are part of the purity test.

import type {
  BuildCheck, CommandDef, CommandRejectReason, DistanceType, LegalBuildCode, ObjectId, ObjectView, PlayerIndex, ReadonlyWorldView, SimObject, Surface,
  TemplateDef, UpgradeDef, Vec2, Vec3, World, WorldQueries,
} from '../contracts';
import { buttonStatus, canMakeUnit, canResearch, canStartBuild, inRoster, powerTargetVerdict } from '../commands/availability';
import { buttonFor } from '../commands/powers';
import { packedAs } from '../combat/pack';
import { enterCollideVerdict } from '../contain/enterCollide';
import { canPurchaseScience } from '../player/science';
import { pathfinderOf } from '../construction/queries';
import { missionViewOf, teamMembersOf } from '../mission/state';
import { liveMembers } from '../mission/conditions';
import { keepsExitsOpen } from '../path/exits';

const asObject = (o: ObjectView | null): SimObject | null => o as unknown as SimObject | null;
const asView = (o: SimObject | null | undefined): ObjectView | undefined => (o ?? undefined) as unknown as ObjectView | undefined;
const asFilter = (f: ((o: ObjectView) => boolean) | undefined): ((o: SimObject) => boolean) | undefined =>
  f === undefined ? undefined : (o) => f(o as unknown as ObjectView);

export function createReadonlyView(world: World): ReadonlyWorldView {
  const queries: WorldQueries = {
    inRange: (pos: Vec3, radius: number, type: DistanceType, filter) => world.services.partition.inRange(pos, radius, type, asFilter(filter)) as unknown as ObjectView[],
    closest: (pos, radius, type, filter) => asView(world.services.partition.closest(pos, radius, type, asFilter(filter))) ?? null,
    distance: (a, b, type) => world.services.partition.distance(a as unknown as SimObject, b as unknown as SimObject, type),
    heightAt: (x, y) => world.services.terrain.heightAt(x, y),
    canAfford: (p: PlayerIndex, amount) => world.services.economy.canAfford(p, amount),
    supplyRatio: (p) => world.services.economy.supplyRatio(p),
    hasRadar: (p) => world.services.economy.hasRadar(p),
    calcCostToBuild: (p, template: TemplateDef) => world.services.economy.calcCostToBuild(p, template),
    calcTimeToBuild: (p, item: TemplateDef | UpgradeDef) => world.services.economy.calcTimeToBuild(p, item),
    isLegalToBuild: (builder, template: string, pos: Vec2, yaw: number, flags: readonly BuildCheck[]): LegalBuildCode =>
      world.services.buildAssistant.isLegalToBuild(asObject(builder), template, pos, yaw, flags),
    keepsExitsOpen: (owner, template: TemplateDef, pos, yaw) => keepsExitsOpen(world, owner, template, pos, yaw),
    reachable: (a, b, surfaces: readonly Surface[]) => world.services.pathfinder.reachable(a, b, surfaces),
    previewMove: (obj, goal) => {
      const mover = world.get(obj.id);
      if (mover === undefined) return null;
      const route = pathfinderOf(world)?.previewMove?.(mover, goal);
      return route == null ? null : { nodes: route.nodes, raw: route.raw, goal: route.goal, partial: route.partial };
    },
    canMakeUnit: (builder, template): CommandRejectReason | null => canMakeUnit(world, builder as unknown as SimObject, template),
    canStartBuild: (dozer, template): CommandRejectReason | null => canStartBuild(world, dozer as unknown as SimObject, template),
    canResearch: (obj, upgrade): CommandRejectReason | null => canResearch(world, obj as unknown as SimObject, upgrade, undefined),
    buttonStatus: (obj, cmd: CommandDef) => buttonStatus(world, obj as unknown as SimObject, cmd),
    powerTargetVerdict: (player, source, power, target, to): CommandRejectReason | null => {
      const button = buttonFor(world, source as unknown as SimObject, power, 'ai', true);
      return button === undefined ? 'notInCommandSet' : powerTargetVerdict(world, player, button, 'id' in target ? { obj: target.id } : { pos: { x: target.x, y: target.y }, ...(to === undefined ? {} : { to: { x: to.x, y: to.y } }) }, source as unknown as SimObject);
    },
    selectionPowerVerdict: (player, source, power, objs): CommandRejectReason | null => {
      const button = buttonFor(world, source as unknown as SimObject, power, 'ai', false);
      return button === undefined ? 'notInCommandSet' : powerTargetVerdict(world, player, button, { objs: [...objs] }, source as unknown as SimObject);
    },
    enterVerdict: (actor, target, kind): CommandRejectReason | null => enterCollideVerdict(world, actor.owner, actor as unknown as SimObject, target as unknown as SimObject, kind),
    inRoster: (kind, id) => inRoster(world.content, kind, id),
    canPurchaseScience: (p, science) => canPurchaseScience(world, p, science),
  };
  return {
    // Campaign: the mission's state as the director reads it; a world without a mission answers null and no members
    mission: () => (world.missionSpec === undefined || world.missionState === undefined ? null : missionViewOf(world.missionSpec, world.missionState, (id) => liveMembers({ get: (i) => asView(world.get(i)) }, [id]).length > 0)),
    packedAs: (id: ObjectId) => { const o = world.get(id); return o === undefined ? null : packedAs(world, o)?.id ?? null; },
    teamMembers: (team: string) => (world.missionState === undefined ? [] : teamMembersOf(world.missionState, team)),
    get tick() { return world.tick; },
    seed: world.seed,
    content: world.content,
    map: world.map,
    gameData: world.gameData,
    noRushTicks: world.noRushTicks,
    get players() { return world.players; },
    get: (id: ObjectId) => asView(world.get(id)),
    objects: () => world.objects() as unknown as readonly ObjectView[],
    objectsOf: (owner) => world.objectsOf(owner) as unknown as readonly ObjectView[],
    relationship: (a, b) => world.relationship(a, b),
    vision: {
      get cellsX() { return world.vision.cellsX; },
      get cellsY() { return world.vision.cellsY; },
      get cellSize() { return world.vision.cellSize; },
      cell: (p, cx, cy) => world.vision.cell(p, cx, cy),
      isVisible: (p, o) => world.vision.isVisible(p, o),
      everSeen: (p, o) => world.vision.everSeen(p, o),
      sightOf: (p, o) => world.vision.sightOf(p, o as unknown as SimObject),
    },
    victory: { isDefeated: (p) => world.victory.isDefeated(p), winners: () => world.victory.winners(), domination: () => world.victory.domination?.() ?? null },
    victoryMode: world.victoryMode,
    queries,
    named: (name: string) => asView(world.named(name)),
    powers: {
      modulesOf: (p, power) => world.powers.modulesOf(p, power),
      mostReady: (p, power) => world.powers.mostReady(p, power),
      sharedReadyTick: (p, power) => world.powers.sharedReadyTick(p, power),
      viewOf: (p) => world.powers.viewOf(p),
      publicTimers: () => world.powers.publicTimers(),
    },
  };
}

// ---- the test guard ---------------------------------------------------------------------------------------------------------------

const MUTATORS = new Set(['add', 'delete', 'clear', 'set', 'fill', 'copyWithin', 'reverse', 'sort', 'push', 'pop', 'shift', 'unshift', 'splice']);
const MUTABLE_KINDS = ['Set', 'Map', 'Array', 'Uint32Array', 'Uint8Array', 'Float32Array', 'Float64Array', 'Int32Array', 'Uint16Array'];

/**
 * Wraps `view` (deeply, lazily) in proxies that throw on any write. A function is called on its real target and an object it returns is wrapped
 * in turn (so `world.get(id)` is guarded too, and the same target always gives the same proxy); `Set`, `Map`, `Array` and typed arrays refuse
 * their mutating methods.
 */
export function guardView<T extends object>(view: T): T {
  // persist: cache - the guard's proxies (tests only), one per target
  const cache = new WeakMap<object, object>();
  const wrapResult = (value: unknown, path: string): unknown => (typeof value === 'object' && value !== null ? wrap(value, path) : value);
  const wrap = (target: object, path: string): object => {
    const hit = cache.get(target);
    if (hit !== undefined) return hit;
    const mutable = MUTABLE_KINDS.includes(target.constructor.name);
    const proxy = new Proxy(target, {
      get(t, prop) {
        // persist: cache - the guard's proxies (tests only)
        const v = Reflect.get(t, prop, t) as unknown;
        const name = typeof prop === 'symbol' ? prop.toString() : prop;
        if (typeof v === 'function') {
          if (mutable && MUTATORS.has(name)) {
            return () => { throw new Error(`controller wrote to the world: ${path}.${name}()`); };
          }
          return (...args: unknown[]): unknown => wrapResult((v as (...a: unknown[]) => unknown).apply(t, args), `${path}.${name}()`);
        }
        return wrapResult(v, `${path}.${name}`);
      },
      set(_t, prop) { throw new Error(`controller wrote to the world: ${path}.${String(prop)}`); },
      deleteProperty(_t, prop) { throw new Error(`controller deleted from the world: ${path}.${String(prop)}`); },
      defineProperty(_t, prop) { throw new Error(`controller defined on the world: ${path}.${String(prop)}`); },
      setPrototypeOf() { throw new Error(`controller changed a prototype in the world: ${path}`); },
    });
    cache.set(target, proxy);
    return proxy;
  };
  return wrap(view, 'world') as T;
}
