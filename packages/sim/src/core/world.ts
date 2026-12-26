// The world: object table, scheduler order, commands, lifecycle, state hash (plan 5.1-5.8).
// Real (phase 0 kernel); owner after phase 0: orchestrator (Milestone 5 hooks: disabled scheduling, the collide pass,
// upgrade update hooks, construction completion, the economy service, snapshot/hash v2; Milestone 6: controllers in step 0, command
// sources, the vision and victory services in steps 4 and 7, the controller hash). Players, events and object
// construction live in players.ts / events.ts / objects.ts.

import { CONDITION_WORDS, DISABLED_WORDS, STATUS_WORDS, disabledBit } from '@threat-command/packs/sim';
import type {
  AiBehaviourFactory,
  BuildAssistant,
  CollideHook,
  Combat,
  Command,
  CommandHandler,
  CommandRejectReason,
  CommandSource,
  CommandType,
  Component,
  ContentState,
  Controller,
  ControllerCtx,
  CreateOptions,
  Ctx,
  DamageInfo,
  DamageState,
  DeathInfo,
  DisabledType,
  Economy,
  LiveConfig,
  MissionDirector,
  MissionDirectorCtx,
  ObjectId,
  OclRuntime,
  OwnerChangeReason,
  PowerService,
  Pathfinder,
  Partition,
  Phase,
  PlayerIndex,
  PlayerState,
  Relationship,
  ResourceManager,
  Services,
  SimConfig,
  SimEvent,
  SimEventInput,
  SimObject,
  StepOptions,
  StepResult,
  Terrain,
  VeterancyLevel,
  Vec3,
  VictoryService,
  VisionService,
  World,
} from '../contracts';
import { CONSTRUCTION_COMPLETE } from '../contracts';
import { registerPowerHandlers } from '../commands/powers';
import { registerEnterCollide } from '../contain/enterCollide';
import { registerRetaliation, retaliate } from '../ai/retaliate';
import { domeActive, domeFlush, domeSoak } from '../combat/dome';
import { registerPowerConstruct } from '../power/construct';
import { createPowerService } from '../power/kernel';
import { overlayApplyHandler } from '../commands/overlay';
import { claimLiveContent, liveContentState, liveHashWord } from '../content/live';
import { createBuildAssistant } from '../construction/buildAssistant';
import { createOclRuntime } from '../ocl/runtime';
import { createEconomy } from '../player/economy';
import type { EconomyContributor } from '../player/economy';
import { createResourceManager } from '../supply/resources';
import { createHashWriter } from '../math/hash';
import { createRng } from '../math/rng';
import { createPartition } from '../spatial/partition';
import { createVictoryService } from '../victory';
import { registerSurrender } from '../victory/surrender';
import { DIRECTOR_SALT } from '../mission/director';
import { registerMissionHandlers } from '../mission/handlers';
import { initialMissionState, missionViewOf, writeMissionState } from '../mission/state';
import { liveMembers } from '../mission/conditions';
import { VICTORY_MODES } from '../victory/rules';
import { createVisionService } from '../vision';
import { TickCommandQueue } from './commands';
import { checkpointWorld, restoreWorld } from '../persist/checkpoint';
import type { KernelHandle, KernelState, MadeServices } from '../persist/checkpoint';
import { TickEventBuffer } from './events';
import { ObjectLists } from './objectLists';
import { newSimObject } from './objects';
import { buildPlayers } from './players';
import { createReadonlyView, guardView } from './readonlyView';
import { createRegistry } from './registry';
import { collectDue, mayUpdateWhileDisabled, processableMask } from './scheduler';
import { setCondition, setStatus, hasStatus } from './status';
import { giveObjectUpgrade, removeObjectUpgrade, updateUpgradeModules } from './upgradeMux';

const missing = (name: string): never => {
  throw new Error(`world.services.${name} is not available: pass it in SimConfig.services`);
};

/** The disabled types the `faraday` status (the Static's field, 2050 only) keeps off an object; the brown-out types (`underpowered`, `scriptUnderpowered`) and the rest are not touched. */
const FARADAY_IMMUNE: ReadonlySet<DisabledType> = new Set<DisabledType>(['hacked', 'emp', 'paralyzed', 'subdued']);

export function createWorld(config: SimConfig): World {
  if (config.queueLimit !== undefined && (!Number.isInteger(config.queueLimit) || config.queueLimit < 1)) throw new RangeError(`queueLimit must be a positive integer, got ${config.queueLimit}`);
  if (config.noRushTicks !== undefined && (!Number.isInteger(config.noRushTicks) || config.noRushTicks < 1)) throw new RangeError(`noRushTicks must be a positive integer, got ${config.noRushTicks}`);
  if (config.superweaponRestriction !== undefined && (!Number.isInteger(config.superweaponRestriction) || config.superweaponRestriction < 0)) throw new RangeError(`superweaponRestriction must be a whole number, 0 or more, got ${config.superweaponRestriction}`);
  if (config.noSuperweapons !== undefined && typeof config.noSuperweapons !== 'boolean') throw new TypeError(`noSuperweapons must be true or false, got ${String(config.noSuperweapons)}`);
  if (config.victoryMode !== undefined && !VICTORY_MODES.includes(config.victoryMode)) throw new RangeError(`victoryMode must be one of ${VICTORY_MODES.join(', ')}, got ${String(config.victoryMode)}`);
  claimLiveContent(config.content, config.live); // Milestone 7: content is shared between worlds only when neither has `live`
  const { players, relations } = buildPlayers(config);
  const rng = createRng(config.seed);
  const registry = createRegistry(config.factories);
  const queue = new TickCommandQueue();
  // persist: setup - command handlers are registered while the world is set up; a load compares the saved list with the fresh world's
  const handlers = new Map<CommandType, CommandHandler>();
  // persist: setup - AI behaviour factories are registered while the world is set up; a load compares the saved list
  const behaviours = new Map<string, AiBehaviourFactory>();

  const pathfinder: Pathfinder | undefined = config.services?.pathfinder;
  const combat: Combat | undefined = config.services?.combat;
  const partition: Partition = config.services?.partition ?? createPartition(config.map, { cellSize: config.content.gameData.partitionCellSize });
  const terrain: Terrain | undefined = config.services?.terrain;
  // Milestone 5 services have phase 0 defaults (the economy is real; the others are stubs their work package replaces). Built on first use; `made` is what exists.
  const made: MadeServices = {
    economy: config.services?.economy,
    ocl: config.services?.ocl,
    buildAssistant: config.services?.buildAssistant,
    resources: config.services?.resources,
    vision: config.services?.vision,
    victory: config.services?.victory,
    powers: config.services?.powers,
  };
  const services: Services = {
    get terrain() { return terrain ?? missing('terrain'); },
    get pathfinder() { return pathfinder ?? missing('pathfinder'); },
    get combat() { return combat ?? missing('combat'); },
    get partition() { return partition ?? missing('partition'); },
    get economy() { return (made.economy ??= createEconomy(world)); },
    get ocl() { return (made.ocl ??= createOclRuntime(world)); },
    get buildAssistant() { return (made.buildAssistant ??= createBuildAssistant(world)); },
    get resources() { return (made.resources ??= createResourceManager(world)); },
    get vision() { return (made.vision ??= createVisionService(world)); },
    get victory() { return (made.victory ??= createVictoryService(world)); },
    get powers() { return (made.powers ??= createPowerService(world)); },
  };

  /** Everything the kernel itself changes while the game runs (save/load stage 2: a checkpoint writes this record as it is). */
  const ws: KernelState = {
    tick: 0,
    nextId: 1,
    objects: [],
    builtComplete: new Set<ObjectId>(),
    destroyQueue: [],
    reportedUnported: new Set<string>(),
    /** Live objects that have a component with `onCollide`: while zero, the collide pass is skipped altogether. */
    collideCount: 0,
    collideCounted: new Set<ObjectId>(),
    /** Milestone 6b: object ids by name, ascending (creation order), so `named` finds the first live one (EA `ScriptEngine::addObjectToCache`). */
    byName: new Map<string, ObjectId[]>(),
    /** Milestone 6: one controller per computer player, ascending player order, each with its own rng stream (decision M6-D1). */
    controllers: [],
    /** GLA milestone: the events the previous step drained, shown to the controllers as `ControllerCtx.events`. */
    previousEvents: [],
    /** Save/load stage 2: the per-world state of modules that are not components or services (`World.persistent`). */
    ext: new Map<string, unknown>(),
    // Campaign: the mission's own state, present only in a world that has a mission (a world without one has neither field, so its checkpoint is what it was)
    ...(config.mission === undefined ? {} : { mission: initialMissionState(config.mission) }),
  };
  /** Derived from `ws.objects` (a load rebuilds it). */
  const byId = new Map<ObjectId, SimObject>();
  /** The objects by owner, template and component type (core/objectLists.ts), built on first use and kept right by create, removal and `changeOwner`. */
  // persist: derived - from ws.objects; follows the table array, so a load (which swaps it) rebuilds it on the next ask
  const lists = new ObjectLists();
  /** Per component, from its factory when the component is built (a load's rebuilt objects register theirs). */
  // persist: derived - per component, from its factory; a load's rebuilt objects register theirs (createShell)
  const phases = new WeakMap<Component, Phase>();
  /** Per component: the disabled types its factory lets it update under (a bit mask). */
  // persist: derived - per component, from its factory; a load's rebuilt objects register theirs (createShell)
  const processable = new WeakMap<Component, number>();
  const eventBuffer = new TickEventBuffer();
  /** Save/load stage 2: true while a load rebuilds objects from their factories (`create` makes detached objects then); their ids count down from 0. */
  // persist: transient - true only while a load rebuilds objects
  let restoring = false;
  // persist: transient - ids of the objects an onCreate makes while a load rebuilds objects (dropped)
  let detachedId = 0;
  const debugCommands = config.debugCommands === true;
  /** The controllers' read-only facade over this world, made on first use (it holds no state of its own). */
  const view: { current: ReturnType<typeof createReadonlyView> | null } = { current: null };

  const ctxFor = (self: SimObject): Ctx => ({ tick: ws.tick, world, self });

  const isDestroyed = (obj: SimObject): boolean => hasStatus(obj.status, 'destroyed');

  function emit(event: SimEventInput): void {
    eventBuffer.emit(ws.tick, event);
  }

  function create(templateId: string, owner: PlayerIndex, pos: Vec3, yaw: number, opts?: CreateOptions): SimObject {
    // Save/load stage 2: while a load rebuilds objects and runs their `onCreate` (persist/checkpoint.ts), an object an `onCreate` makes (a bridge's towers) is
    // detached: built, never registered, and dropped. The saved world already has the real one, and everything the making changed is overwritten by the saved state.
    if (restoring) {
      const t = config.content.template(templateId);
      if (t === undefined) throw new Error(`unknown template "${templateId}"`);
      return createShell(--detachedId, templateId, owner);
    }
    let template = config.content.template(templateId);
    if (template === undefined) throw new Error(`unknown template "${templateId}"`);
    if (players[owner] === undefined) throw new Error(`unknown owner player ${owner}`);
    // GLA milestone (EA `ThingFactory::newObject`, ThingFactory.cpp:310-317): a template with build variations is created as ONE of them, drawn with the logic stream before any
    // module exists. Only the six Technicals have variations, so no other template draws and every other world hashes as before.
    const variations = template.buildVariations;
    if (variations !== undefined && variations.length > 0) {
      const chosen = config.content.template(variations[rng.int(0, variations.length - 1)] as string);
      if (chosen !== undefined) template = chosen;
    }
    const obj = newSimObject(ws.nextId++, template, owner, pos, yaw, opts?.name, opts?.scale);
    if (obj.name !== undefined) (ws.byName.get(obj.name) ?? ws.byName.set(obj.name, []).get(obj.name) as ObjectId[]).push(obj.id);
    const underConstruction = opts?.underConstruction === true;
    if (underConstruction) {
      setStatus(obj.status, 'underConstruction');
      obj.constructionPercent = 0;
    }
    obj.producer = opts?.producer ?? null;
    const { components, nextCallTick } = obj;
    for (const spec of template.components) {
      const factory = registry.get(spec.type);
      if (factory === undefined) {
        const key = spec.type;
        if (!ws.reportedUnported.has(key)) {
          ws.reportedUnported.add(key);
          emit({ type: 'unportedComponent', componentType: spec.type, template: template.id });
        }
        continue;
      }
      const component = factory.create(obj, spec.config, { tick: ws.tick, world, template });
      phases.set(component, factory.phase);
      processable.set(component, processableMask(factory));
      components.push(component);
      nextCallTick.push(ws.tick);
    }
    ws.objects.push(obj); // ids ascend, so the table stays sorted
    byId.set(obj.id, obj);
    lists.added(obj, ws.objects);
    for (const c of components) c.onCreate?.(ctxFor(obj));
    if (components.some((c) => c.onCollide !== undefined)) {
      ws.collideCounted.add(obj.id);
      ws.collideCount++;
    }
    partition.insert(obj);
    services.vision.onObjectCreated?.(obj); // looks at once (Milestone 6)
    emit({ type: 'objectCreated', id: obj.id, template: template.id, owner });
    if (!underConstruction) {
      services.economy.objectEnergy(obj, true);
      updateUpgradeModules(world, obj, ctxFor);
    }
    return obj;
  }

  /** Save/load stage 2: an object rebuilt for a load: its components from their factories, and nothing else (the checkpoint then writes its state in). */
  function createShell(id: ObjectId, templateId: string, owner: PlayerIndex): SimObject {
    const template = config.content.template(templateId);
    if (template === undefined) throw new Error(`the checkpoint names template "${templateId}", which this content does not have`);
    const obj = newSimObject(id, template, owner, { x: 0, y: 0, z: 0 }, 0);
    const { components, nextCallTick } = obj;
    for (const spec of template.components) {
      const factory = registry.get(spec.type);
      if (factory === undefined) continue;
      const component = factory.create(obj, spec.config, { tick: ws.tick, world, template });
      phases.set(component, factory.phase);
      processable.set(component, processableMask(factory));
      components.push(component);
      nextCallTick.push(ws.tick);
    }
    return obj;
  }

  function destroy(id: ObjectId): void {
    const obj = byId.get(id);
    if (obj === undefined || isDestroyed(obj)) return;
    setStatus(obj.status, 'destroyed');
    ws.destroyQueue.push(obj);
    for (const c of obj.components) c.onDestroy?.(ctxFor(obj));
    services.economy.objectEnergy(obj, false); // a destroyed object stops counting for its owner's power
  }

  function kill(victimId: ObjectId, info: DeathInfo): void {
    const obj = byId.get(victimId);
    if (obj === undefined || hasStatus(obj.status, 'dying')) return;
    // Null Directive pilot P4: a hacker inside the main building cannot die, whatever the cause (`container.hackers`; damage is refused in `combat/body.ts` too)
    if (obj.containedBy !== null && (byId.get(obj.containedBy)?.slots.contain as { ridersImmune?(): boolean } | undefined)?.ridersImmune?.() === true) return;
    setStatus(obj.status, 'dying');
    setCondition(obj.conditions, 'dying');
    for (const c of obj.components) c.onDie?.(ctxFor(obj), info);
    const killer = info.killer === null ? undefined : byId.get(info.killer);
    if (killer !== undefined) (players[killer.owner] as PlayerState).kills++;
    (players[obj.owner] as PlayerState).losses++;
    emit({ type: 'objectDied', victim: obj.id, killer: info.killer, deathType: info.damage.deathType });
  }

  function reject(player: PlayerIndex, commandType: CommandType, ids: ObjectId[], reason: CommandRejectReason): void {
    emit({ type: 'commandRejected', player, commandType, objects: ids, reason });
  }

  function applyCommand(command: Command, source: CommandSource): void {
    const isDebug = command.type.startsWith('debug.');
    const named = 'objects' in command ? command.objects : [];
    // The `ai.*` commands are EA's skirmish cheats; only a controller may issue them (decision M6-D2).
    if (command.type.startsWith('ai.') && source !== 'ai') return reject(command.player, command.type, [...named], 'aiOnly');
    // Campaign: the `mission.*` commands are the mission director's (source 'ai'); a page command, a replayed player entry or an edited save never gets one through.
    if (command.type.startsWith('mission.') && source !== 'ai') return reject(command.player, command.type, [], 'missionOnly');
    // Milestone 7: a controller never tunes (plan 7.2); the refusal comes before any other check of the command.
    if (command.type === 'overlay.apply' && source === 'ai') return reject(command.player, command.type, [], 'overlayNotAllowed');
    if (isDebug && !debugCommands) return reject(command.player, command.type, [...named], 'debugDisabled');
    if (players[command.player] === undefined) return reject(command.player, command.type, [...named], 'unknownPlayer');
    let accepted: Command = command;
    if ('objects' in command) {
      const unknown: ObjectId[] = [];
      const foreign: ObjectId[] = [];
      const airborne: ObjectId[] = [];
      const owned: ObjectId[] = [];
      for (const id of command.objects) {
        const obj = byId.get(id);
        if (obj === undefined || isDestroyed(obj)) unknown.push(id);
        else if (!isDebug && obj.owner !== command.player) foreign.push(id);
        else if (!isDebug && (hasStatus(obj.status, 'inFlight') || hasStatus(obj.status, 'lineRun'))) airborne.push(id); // 2050 jet pack: no orders until he lands; the Comet's line run: none until it reaches the end of the line
        else owned.push(id);
      }
      if (airborne.length > 0) reject(command.player, command.type, airborne, 'busy');
      if (unknown.length > 0) reject(command.player, command.type, unknown, 'unknownObject');
      if (foreign.length > 0) reject(command.player, command.type, foreign, 'notOwner');
      if (owned.length === 0) return;
      accepted = { ...command, objects: owned } as Command;
    }
    // Open map (2050 base shield, docs/plans/base-shield.md): a command that names an object inside an enemy shield, with none of the commander's units near it, is refused, whoever the commander is.
    // Orders on a place (attack-move, force-fire on the ground, location powers) and orders already running are not touched.
    if (!isDebug && config.content.gameData.vision.mode === 'open') {
      const targetId = objectTargetOf(command);
      const target = targetId === undefined ? undefined : byId.get(targetId);
      if (target !== undefined && services.vision.sightOf(command.player, target) === 'obscured') return reject(command.player, command.type, 'objects' in accepted ? [...accepted.objects] : [], 'targetNotVisible');
    }
    const handler = handlers.get(command.type);
    if (handler === undefined) return reject(command.player, command.type, [...named], 'noHandler');
    handler(world, accepted, source);
  }

  /** True when the module may run now: its object is not disabled, or the flags intersect what the module processes. */
  const mayRun = (obj: SimObject, index: number): boolean =>
    mayUpdateWhileDisabled(obj.disabled[0] ?? 0, processable.get(obj.components[index] as Component) ?? 0);

  function runUpdates(): void {
    const due = collectDue(ws.objects, ws.tick, (obj, i) => phases.get(obj.components[i] as Component) ?? 'normal', isDestroyed, (obj, i) => processable.get(obj.components[i] as Component) ?? 0);
    for (const { obj, index, phase } of due) {
      if (isDestroyed(obj)) continue; // destroyed earlier in this tick
      const component = obj.components[index] as Component;
      if ((obj.nextCallTick[index] ?? Number.POSITIVE_INFINITY) > ws.tick) continue; // slept by an earlier component this tick
      if (!mayRun(obj, index)) continue; // disabled earlier in this tick
      const sleep = (component.update as NonNullable<Component['update']>)({ tick: ws.tick, world, self: obj, phase });
      if (sleep !== Number.POSITIVE_INFINITY && !(Number.isInteger(sleep) && sleep >= 1)) {
        throw new Error(`${component.type} on object ${obj.id} returned an invalid sleep (${String(sleep)}); expected an integer >= 1 or SLEEP_FOREVER`);
      }
      obj.nextCallTick[index] = ws.tick + sleep;
    }
  }

  /**
   * The collide pass (decision M5-D10): only objects with a collide component on either side are dispatched, the mover's side first. An object destroyed earlier
   * in the tick is still in the partition until the destroy list runs, so it still collides (EA `PartitionContactList::processContactList` checks only
   * OBJECT_STATUS_NO_COLLISIONS before the first `onCollide`, and `isDestroyed` between the two calls): a shell that a height-die update killed on the step that
   * took it into a building still blows up on it.
   */
  const collideHook: CollideHook = {
    mover: (o) => !hasStatus(o.status, 'immobile') && !hasStatus(o.status, 'noCollisions') && o.containedBy === null,
    other: (o) => !hasStatus(o.status, 'noCollisions') && o.containedBy === null,
    overlap(mover, other): void {
      if (!ws.collideCounted.has(mover.id) && !ws.collideCounted.has(other.id)) return;
      for (const c of mover.components) c.onCollide?.(ctxFor(mover), other);
      if (isDestroyed(other) || isDestroyed(mover)) return;
      for (const c of other.components) c.onCollide?.(ctxFor(other), mover);
    },
  };

  function removeDestroyed(): void {
    if (ws.destroyQueue.length === 0) return;
    const doomed = ws.destroyQueue.splice(0).sort((a, b) => a.id - b.id);
    const gone = new Set(doomed.map((o) => o.id));
    const before = ws.objects;
    ws.objects = before.filter((o) => !gone.has(o.id));
    lists.removed(doomed, before, ws.objects);
    for (const obj of doomed) {
      byId.delete(obj.id);
      ws.builtComplete.delete(obj.id);
      if (ws.collideCounted.delete(obj.id)) ws.collideCount--;
      partition.remove(obj);
      pathfinder?.removeObject(obj.id);
      services.powers.onObjectRemoved(obj.id);
      if (obj.name !== undefined) {
        const ids = (ws.byName.get(obj.name) ?? []).filter((id) => id !== obj.id);
        if (ids.length === 0) ws.byName.delete(obj.name); else ws.byName.set(obj.name, ids);
      }
      emit({ type: 'objectDestroyed', id: obj.id });
    }
  }

  const writeSortedStrings = (h: ReturnType<typeof createHashWriter>, set: ReadonlySet<string>): void => {
    const sorted = [...set].sort();
    h.u32(sorted.length);
    for (const s of sorted) h.str(s);
  };

  function hash(): number {
    const h = createHashWriter();
    h.u32(ws.tick);
    rng.writeHash(h);
    h.u32(players.length);
    for (const p of players) {
      h.u32(p.index);
      h.u8(p.type === 'computer' ? 1 : 0);
      h.f64(p.money);
      h.f64(p.energyProduction);
      h.f64(p.energyConsumption);
      h.bool(p.brownOut);
      h.u32(p.radarCount);
      h.u32(p.radarDisableProofCount);
      h.bool(p.radarDisabled);
      writeSortedStrings(h, p.upgrades);
      writeSortedStrings(h, p.upgradesInProduction);
      writeSortedStrings(h, p.sciences);
      h.u32(p.rankLevel);
      h.f64(p.skillPoints);
      h.u32(p.sciencePurchasePoints);
      h.f64(p.skillPointsModifier);
      h.u32(p.kills);
      h.u32(p.losses);
      if (p.powerSabotagedUntil !== 0) { h.u8(0x5b); h.f64(p.powerSabotagedUntil); } // GLA milestone: written only while sabotaged, so every other world hashes as before
      p.tunnels.writeHash(h); // GLA milestone: nothing while the player has no tunnel and no passenger
      if (p.brownoutTier !== undefined && p.brownoutTier > 0) { h.u8(0x5e); h.u8(p.brownoutTier); } // 2050 power upkeep: written only while a tiered brown-out is on
      if (p.scrap !== undefined && p.scrap > 0) { h.u8(0x5a); h.f64(p.scrap); } // 2050 Scrap: written only while the player holds scrap
      if (p.assist !== null) { h.u8(0x5f); h.u32(p.assist.income); h.f64(p.assist.buildTime); h.f64(p.assist.armor); h.f64(p.assist.damage); h.f64(p.assist.range); h.f64(p.assist.sight); if (p.assist.versus !== undefined) { h.u8(0x62); h.u32(p.assist.versus.length); for (const r of p.assist.versus) { h.u32(r.player); h.f64(r.armor); h.f64(r.damage); } } } // game setup handicap: written only while set, so every other world hashes as before
      if (p.retaliation === true) h.u8(0x5d); // controls fixes: written only while the player's Retaliation is on
      if (p.powerCards !== undefined) { const c = p.powerCards; h.u8(0x60); h.u32(c.leanUntil); h.u32(c.overclockUntil); h.u32(c.offlineUntil); h.f64(c.rawProduction); h.f64(c.rawConsumption); h.f64(c.unitDraw); } // 2050 Null Directive cards: written only while an effect runs
      if (p.totalNetworkUntil !== undefined) { h.u8(0x63); h.f64(p.totalNetworkUntil); } // 2050 Total Network: written only while the power runs
      if (p.standFastUntil !== undefined) { h.u8(0x64); h.f64(p.standFastUntil); } // 2050 Stand Fast: written only while the power runs
      if (p.unbrokenUntil !== undefined) { h.u8(0x65); h.f64(p.unbrokenUntil); } // 2050 Unbroken: written only while the power runs
      if (p.mobiliseUntil !== undefined) { h.u8(0x66); h.f64(p.mobiliseUntil); } // 2050 Total Mobilisation: written only while the power runs
      if (p.printSurgeUntil !== undefined) { h.u8(0x70); h.f64(p.printSurgeUntil); } // 2050 Rapid Print Surge: written only while the power runs
      if (p.foreclosureUntil !== undefined) { h.u8(0x71); h.f64(p.foreclosureUntil); } // 2050 Foreclosure: written only while the power runs
      if (p.nullGrid !== undefined) { // 2050 Null power ledger: written only for a player who owns a factor upgrade that names it
        const g = p.nullGrid;
        h.u8(0x72); h.f64(g.rawSmall); h.f64(g.rawLarge); h.f64(g.rawOther); h.f64(g.rawPlant); h.f64(g.appliedDraw); h.f64(g.appliedOutput);
      }
      if (p.cashBountyPercent !== undefined && p.cashBountyPercent > 0) { h.u8(0x5c); h.f64(p.cashBountyPercent); } // GLA milestone: written only once a Cash Bounty level is held
    }
    h.u32(ws.objects.length);
    for (const o of ws.objects) {
      h.u32(o.id);
      h.u32(o.template.index);
      h.u32(o.owner);
      h.f64(o.pos.x);
      h.f64(o.pos.y);
      h.f64(o.pos.z);
      h.f64(o.yaw);
      if (o.pathLayer !== 0) { h.u8(0xb7); h.u8(o.pathLayer); } // Milestone 3b: only an object on a bridge writes its layer, so a world without bridges hashes as before
      for (let i = 0; i < STATUS_WORDS; i++) h.u32(o.status[i] ?? 0);
      for (let i = 0; i < CONDITION_WORDS; i++) h.u32(o.conditions[i] ?? 0);
      for (let i = 0; i < DISABLED_WORDS; i++) h.u32(o.disabled[i] ?? 0);
      h.f64(o.constructionPercent);
      h.u32(o.producer ?? 0);
      h.u32(o.builder ?? 0);
      h.u32(o.containedBy ?? 0);
      writeSortedStrings(h, o.upgrades);
      h.str(o.commandSet ?? '');
      h.u32(o.components.length);
      o.components.forEach((c, i) => {
        h.f64(o.nextCallTick[i] ?? 0);
        c.writeHash(h);
      });
    }
    pathfinder?.writeHash(h);
    combat?.writeHash(h);
    services.buildAssistant.writeHash(h);
    services.resources.writeHash(h);
    services.vision.writeHash(h); // Milestone 6: vision state joins the world hash (decision M6-D10)
    services.victory.writeHash(h);
    services.powers.writeHash(h); // Milestone 6b: the power timers and shared tables (nothing at all while there are none)
    // Milestone 7 (decision M7-D4): the live content diff joins the hash ONLY while it is non-empty, so a world that never applied an overlay (or applied and
    // reverted) hashes exactly as before.
    const liveWord = liveHashWord(config.live);
    if (liveWord !== null) h.u32(liveWord);
    // Build queue size (game setup): written only by a game that sets it, so every other world hashes as before
    if (config.queueLimit !== undefined) { h.u8(0x5d); h.u32(config.queueLimit); }
    // No rush (game setup): written only by a game that sets a window, so every other world hashes as before
    if (config.noRushTicks !== undefined) { h.u8(0x5e); h.u32(config.noRushTicks); }
    // Limit Superweapons: written only by a game that sets a restriction, so every other world hashes as before
    if (config.superweaponRestriction !== undefined && config.superweaponRestriction > 0) { h.u8(0x61); h.u32(config.superweaponRestriction); }
    // Superweapons: None: written only by a game that sets it, so every other world hashes as before
    if (config.noSuperweapons === true) h.u8(0x62);
    // Ways to win: written only by a game that sets a win condition other than annihilation, so every other world hashes as before
    if (config.victoryMode !== undefined && config.victoryMode !== 'annihilation') { h.u8(0x65); h.str(config.victoryMode); }
    // Campaign: written only by a game that has a mission, so every other world hashes as before
    if (config.mission !== undefined && ws.mission !== undefined) { h.u8(0x6d); h.u32(config.mission.hash); writeMissionState(h, ws.mission); }
    return h.digest();
  }

  /** Milestone 7: the content provenance (content/live.ts holds the live state; before any `overlay.apply` it is the start content). */
  const contentState = (): ContentState => liveContentState(config.live, config.content.contentHash);

  /** The seed of a controller's private stream: the world seed mixed with the player index (SplitMix32 then whitens it). */
  const controllerSeed = (player: PlayerIndex): number => (config.seed ^ Math.imul(player + 1, 0x9e3779b1)) | 0;

  function controllersHash(): number {
    if (ws.controllers.length === 0 && ws.director === undefined) return 0; // a game without controllers (or a director) has no controller state
    const h = createHashWriter();
    h.u32(ws.controllers.length);
    for (const { controller, rng: stream } of ws.controllers) {
      h.u32(controller.player);
      stream.writeHash(h);
      controller.writeHash(h);
    }
    // Campaign: the director's stream and record, behind a tag and only when a director exists
    if (ws.director !== undefined) { h.u8(0x6d); ws.director.rng.writeHash(h); ws.director.director.writeHash(h); }
    return h.digest();
  }

  /** Step 0, first: the mission director, when the world has one. It reads the same read-only view a controller does (behind the same guard under `guardControllers`) and acts for every player. */
  function runDirector(): void {
    const slot = ws.director;
    if (slot === undefined) return;
    const seenView = (view.current ??= createReadonlyView(world));
    const ctx: MissionDirectorCtx = {
      tick: ws.tick,
      world: config.guardControllers === true ? guardView(seenView) : seenView,
      rng: slot.rng,
      issue(command: Command): void {
        queue.pushNow(command, ws.tick, 'ai');
      },
      emit(event): void {
        if (!event.type.startsWith('mission')) throw new Error(`the mission director emitted a ${event.type} event; it may emit mission* events only`);
        eventBuffer.emit(ws.tick, event);
      },
    };
    slot.director.step(ctx);
  }

  /** Step 0: every controller, in player order. A controller may only issue its own player's commands. */
  function runControllers(): void {
    if (ws.controllers.length === 0) return;
    const seenView = (view.current ??= createReadonlyView(world));
    const seen = config.guardControllers === true ? guardView(seenView) : seenView;
    for (const { controller, rng: stream } of ws.controllers) {
      const ctx: ControllerCtx = {
        tick: ws.tick,
        world: seen,
        rng: stream,
        events: ws.previousEvents,
        issue(command: Command): void {
          if (command.type.startsWith('mission.')) throw new Error(`controller of player ${controller.player} issued a ${command.type} command; only the mission director may`);
          if (command.player !== controller.player) {
            throw new Error(`controller of player ${controller.player} issued a ${command.type} command for player ${command.player}`);
          }
          queue.pushNow(command, ws.tick, 'ai');
        },
        emit(event): void {
          eventBuffer.emit(ws.tick, event);
        },
      };
      controller.update(ctx);
    }
  }

  function setDisabled(obj: SimObject, type: DisabledType, on: boolean): void {
    // FI-6b-6: an object inside a Faraday field takes no new disable of these types. Only the 2050 aura sets the status, so no Zero Hour object ever has it. Clearing is always allowed.
    if (on && FARADAY_IMMUNE.has(type) && hasStatus(obj.status, 'faraday')) return;
    const bit = disabledBit(type);
    const before = (obj.disabled[0] ?? 0) !== 0;
    // (gameData `pausePowersWhenDisabled`, on in 2050 only: Zero Hour's recorded scenarios predate it) EA `Object::setDisabled` / `clearDisabled` (Object.cpp:2121, 2279): an edge of any disabled type but `held` pauses (and later unpauses) every special power of the
    // object, so a superweapon's countdown stands still while its building is off (underpowered, EMP, hacked, subdued)
    if (type !== 'held' && config.content.gameData.pausePowersWhenDisabled) {
      const had = ((obj.disabled[0] ?? 0) & (1 << bit)) !== 0;
      if (on !== had) for (const slot of services.powers.slotsOf(obj)) slot.pause(on);
    }
    if (on) obj.disabled[0] = (obj.disabled[0] ?? 0) | (1 << bit);
    else obj.disabled[0] = (obj.disabled[0] ?? 0) & ~(1 << bit);
    const after = (obj.disabled[0] ?? 0) !== 0;
    if (before === after) return;
    for (const c of obj.components) c.onDisabledEdge?.(ctxFor(obj), after);
    services.economy.producerDisabledEdge(obj, after);
  }

  function buildComplete(obj: SimObject, replacement = false): void {
    if (ws.builtComplete.has(obj.id)) return;
    ws.builtComplete.add(obj.id);
    // a replacement (a Caravan that unpacks into a Cache) is not a new building: its free starting units were made when the first Cache was built
    for (const c of obj.components) if (!(replacement && c.type === 'spawn')) c.onBuildComplete?.(ctxFor(obj));
  }

  function completeConstruction(obj: SimObject, builder: SimObject | null): void {
    if (!hasStatus(obj.status, 'underConstruction')) return;
    setStatus(obj.status, 'underConstruction', false);
    obj.constructionPercent = CONSTRUCTION_COMPLETE;
    obj.builder = null;
    for (const name of ['awaitingConstruction', 'partiallyConstructed', 'activelyBeingConstructed']) setCondition(obj.conditions, name, false);
    services.economy.objectEnergy(obj, true);
    buildComplete(obj);
    updateUpgradeModules(world, obj, ctxFor);
    emit({ type: 'constructionCompleted', builder: builder?.id ?? null, id: obj.id });
  }

  // ---- Milestone 6b: named objects and the owner change

  function named(name: string): SimObject | undefined {
    for (const id of ws.byName.get(name) ?? []) {
      const o = byId.get(id);
      if (o !== undefined && !isDestroyed(o)) return o; // the first LIVE one: a later object takes a dead one's name (ScriptEngine::addObjectToCache)
    }
    return undefined;
  }

  function transferName(from: SimObject, to: SimObject): void {
    if (from.name === undefined || from === to) return;
    const name = from.name;
    delete (from as { name?: string }).name;
    (to as { name?: string }).name = name;
    const ids = (ws.byName.get(name) ?? []).filter((id) => id !== from.id && id !== to.id);
    ids.push(to.id);
    ids.sort((a, b) => a - b);
    ws.byName.set(name, ids);
  }

  /** EA `Object::setOrRestoreTeam` + `onCapture` (+ the production cancel of `defect`); see `World.changeOwner`. */
  function changeOwner(obj: SimObject, player: PlayerIndex, reason: OwnerChangeReason): boolean {
    if (players[player] === undefined || isDestroyed(obj) || obj.owner === player) return false;
    const from = obj.owner;
    const finished = !hasStatus(obj.status, 'underConstruction');
    // `defect` cancels and refunds all production first, to the old owner (Object.cpp:6156); a plain `setTeam` leaves the queue (it keeps running for the new owner)
    if (reason === 'defect') obj.slots.production?.cancelAll(true);
    // Before the switch: the old owner loses the object's power, radar and bonus contributions (`Player::becomingTeamMember(obj, false)`; an unfinished object counts for nothing)
    if (finished) services.economy.objectEnergy(obj, false);
    obj.owner = player;
    if (byId.get(obj.id) === obj) lists.ownerChanged(obj, from, ws.objects);
    // After the switch: the new owner gains them (`becomingTeamMember(obj, true)`). An `underpowered` flag the old owner's brown-out put on a powered object is cleared first; the new
    // owner's own brown-out sets it again in `objectEnergy`.
    if (finished) {
      if (((obj.disabled[0] ?? 0) & (1 << disabledBit('underpowered'))) !== 0) setDisabled(obj, 'underpowered', false);
      services.economy.objectEnergy(obj, true);
      for (const c of obj.components) (c as Partial<EconomyContributor>).reacquireEconomy?.();
    }
    // `onCapture`: everybody idles when captured, so they do not keep doing something the new player might not want (Object.cpp:4536), then the modules' own `onCapture`
    if (from !== player) {
      obj.slots.ai?.clearQueue?.(); // the old owner's queued orders go with the unit
      obj.slots.ai?.stop();
    }
    for (const c of obj.components) c.onOwnerChanged?.(ctxFor(obj), from, player, reason);
    // vision: the look the object has for its owner and allies is compared with the drawn one at the next vision step (`updateLooks`), which moves it
    emit({ type: 'ownerChanged', id: obj.id, from, to: player, reason });
    return true;
  }

  const world: World = {
    get tick() { return ws.tick; },
    seed: config.seed,
    content: config.content,
    map: config.map,
    gameData: config.content.gameData,
    rng,
    registry,
    services,
    players,
    get vision() { return services.vision; },
    get victory() { return services.victory; },
    get powers() { return services.powers; },
    live: config.live ?? null,
    queueLimit: config.queueLimit ?? null,
    noRushTicks: config.noRushTicks ?? null,
    superweaponRestriction: config.superweaponRestriction ?? null,
    noSuperweapons: config.noSuperweapons === true,
    victoryMode: config.victoryMode ?? 'annihilation',
    ...(config.mission === undefined ? {} : { missionSpec: config.mission, missionState: ws.mission }),
    mission: () => (config.mission === undefined || ws.mission === undefined ? null : missionViewOf(config.mission, ws.mission, (id) => liveMembers(world as never, [id]).length > 0)),
    setDirector(director: MissionDirector | null): void {
      if (director === null) delete ws.director;
      else ws.director = { director, rng: createRng((config.seed ^ DIRECTOR_SALT) | 0) };
    },
    contentState,
    addController(controller: Controller): void {
      if (players[controller.player] === undefined || controller.player === 0) throw new Error(`controller for unknown or neutral player ${controller.player}`);
      if (ws.controllers.some((c) => c.controller.player === controller.player)) throw new Error(`player ${controller.player} already has a controller`);
      ws.controllers.push({ controller, rng: createRng(controllerSeed(controller.player)) });
      ws.controllers.sort((a, b) => a.controller.player - b.controller.player);
    },
    removeController(player: PlayerIndex): boolean {
      const at = ws.controllers.findIndex((c) => c.controller.player === player);
      if (at < 0) return false;
      ws.controllers.splice(at, 1);
      return true;
    },
    controllersHash,
    create,
    get: (id) => byId.get(id),
    objects: () => ws.objects,
    objectsOf: (owner) => lists.get(ws.objects, 'owner', owner),
    objectsOfTemplate: (id) => lists.get(ws.objects, 'template', id),
    objectsWith: (componentType) => lists.get(ws.objects, 'component', componentType),
    destroy,
    named,
    transferName,
    changeOwner,
    damage(victim: ObjectId, info: DamageInfo): void {
      const o = byId.get(victim);
      if (o === undefined) return;
      // 2050 (docs/components/dome-shield.md): a dome over the victim soaks the hit first. Asked only in a world that has a dome.
      if (domeActive(world)) {
        const left = domeSoak(world, o, info);
        if (left === null) { retaliate(world, o, info); return; } // fully soaked: nothing reaches health, the victim's friends still hear of it
        info = left;
      }
      o.slots.body?.attemptDamage(info);
    },
    kill,
    notifyDamage(obj: SimObject, info: DamageInfo): void {
      for (const c of obj.components) c.onDamage?.(ctxFor(obj), info);
    },
    notifyDamageState(obj: SimObject, from: DamageState, to: DamageState): void {
      for (const c of obj.components) c.onDamageState?.(ctxFor(obj), from, to);
    },
    notifyVeterancy(obj: SimObject, level: VeterancyLevel): void {
      for (const c of obj.components) c.onVeterancy?.(ctxFor(obj), level);
    },
    wake(obj: SimObject, component: Component): void {
      const i = obj.components.indexOf(component);
      if (i >= 0) obj.nextCallTick[i] = Math.min(obj.nextCallTick[i] ?? ws.tick, ws.tick + 1);
    },
    wakeIn(obj: SimObject, component: Component, ticks: number): void {
      if (!(Number.isInteger(ticks) && ticks >= 1)) throw new Error(`wakeIn needs an integer >= 1, got ${String(ticks)}`);
      const i = obj.components.indexOf(component);
      if (i >= 0) obj.nextCallTick[i] = Math.min(obj.nextCallTick[i] ?? ws.tick + ticks, ws.tick + ticks);
    },
    setDisabled,
    updateUpgradeModules: (obj) => updateUpgradeModules(world, obj, ctxFor),
    giveObjectUpgrade: (obj, upgrade) => giveObjectUpgrade(world, obj, upgrade, ctxFor),
    removeObjectUpgrade: (obj, upgrade) => removeObjectUpgrade(world, obj, upgrade, ctxFor),
    completeConstruction,
    buildComplete,
    registerAiBehaviour: (kind, factory) => void behaviours.set(kind, factory),
    aiBehaviour: (kind) => behaviours.get(kind),
    relationship: (a, b) => relations[a]?.[b] ?? 'neutral',
    emit,
    enqueue: (command, source = 'player', silent = false) => queue.push(command, ws.tick, source, silent),
    registerCommandHandler: (type, handler) => void handlers.set(type, handler),
    commandLog: () => queue.log(),
    step(opts: StepOptions = {}): StepResult {
      ws.tick++;
      runDirector(); // 0. the mission director, when the world has one (Campaign): first, so what it issues is applied before the controllers' and the humans' commands
      runControllers(); // 0. controllers (computer players), ascending player order; what they issue is applied first in step 1
      for (const { command, source } of queue.drain(ws.tick)) applyCommand(command, source); // 1. commands: controller ones first, then human ones, each in arrival order
      runUpdates(); // 2. (phase, object id, module index); disabled objects only run what they process
      pathfinder?.step(); // 3. path queue under its budget
      partition.step(ws.collideCount > 0 ? collideHook : undefined); // 4. re-bucket movers, then the collide pass for them
      services.vision.step(); // 4b. looks, unlooks and ghosts (Milestone 6)
      services.powers.step(); // 4c. a power whose timer ran out announces it (Milestone 6b)
      services.economy.step(); // 4d. a power sabotage that ended (GLA milestone)
      removeDestroyed(); // 5. destroy list
      services.buildAssistant.step(); // 5b. the sell list
      combat?.step(); // 6. delayed damage
      services.victory.step(); // 6b. defeat and victory (Milestone 6)
      if (domeActive(world)) domeFlush(world); // 6c. the domes tell what they soaked this tick (2050)
      const drained = eventBuffer.drain();
      ws.previousEvents = drained;
      return { tick: ws.tick, events: drained, hash: opts.hash === true ? hash() : null }; // 7. events and hash
    },
    hash,
    persistent<T>(key: string, init: () => T): T {
      if (ws.ext.has(key)) return ws.ext.get(key) as T;
      const v = init();
      ws.ext.set(key, v);
      return v;
    },
    checkpoint: (options) => checkpointWorld(kernel, options),
    restore: (cp, options) => restoreWorld(kernel, cp, options),
  };

  /** Save/load stage 2: what persist/checkpoint.ts reads and writes. */
  const kernel: KernelHandle = {
    world, ws, byId, players, relations, rng, queue, events: eventBuffer, made, services, view,
    given: { terrain, pathfinder, combat, partition },
    makeView: () => createReadonlyView(world),
    createShell,
    runOnCreate(obj) { for (const c of obj.components) c.onCreate?.(ctxFor(obj)); },
    setRestoring(on) { restoring = on; },
    handlerTypes: () => [...handlers.keys()].sort(),
    behaviourKinds: () => [...behaviours.keys()].sort(),
  };

  void services.economy; // built eagerly: its start-of-game rank grants must not depend on when something first reads it
  registerDefaultHandlers(world, handlers, { terrain, pathfinder });
  registerPowerHandlers(world); // Milestone 6b: purchaseScience, specialPower, specialPowerShortcut
  registerRetaliation(world); // controls fixes: setRetaliation
  registerSurrender(world); // ways to win: surrender
  if (config.mission !== undefined) registerMissionHandlers(world); // Campaign: mission.spawnTeam, mission.objective, mission.end (only a mission world lists them)
  registerEnterCollide(world); // GLA milestone: enterAndCollide (hijack, car bomb, sabotage)
  registerPowerConstruct(world); // GLA milestone: specialPowerConstruct, specialPowerConstructShortcut (the Sneak Attack)
  for (const p of players) p.tunnels.bind(world); // GLA milestone: the per-player tunnel networks
  return world;
}

/** The object a command names as its target in the sense of an attack, a capture, a hack or an object-targeted power; undefined for the rest (friendly and place targets are not the shield's business). */
function objectTargetOf(c: Command): ObjectId | undefined {
  switch (c.type) {
    case 'attackObject': case 'enter': case 'enterAndCollide': return c.target;
    case 'fireWeapon': case 'specialPower': case 'specialPowerShortcut': case 'combatDrop': return c.target;
    default: return undefined;
  }
}

/** Default dispatch: each standard command calls the object's AI slot. WP-A replaces the movement and attack ones with group handlers. */
function registerDefaultHandlers(world: World, handlers: Map<CommandType, CommandHandler>, parts: { terrain: Terrain | undefined; pathfinder: Pathfinder | undefined }): void {
  const perObject = (fn: (obj: SimObject, c: Command, from?: CommandSource) => void): CommandHandler => (w, c, from) => {
    if (!('objects' in c)) return;
    for (const id of c.objects) {
      const obj = w.get(id);
      if (obj !== undefined) fn(obj, c, from);
    }
  };
  const set = (type: CommandType, handler: CommandHandler): void => void handlers.set(type, handler);
  set('move', perObject((o, c) => c.type === 'move' && o.slots.ai?.moveTo(c.to)));
  set('attackMove', perObject((o, c) => c.type === 'attackMove' && o.slots.ai?.attackMove(c.to)));
  set('attackObject', perObject((o, c, from) => {
    if (c.type !== 'attackObject') return;
    if (c.queue === true) o.slots.ai?.queueOrder?.({ kind: 'attackObject', target: c.target }); // Shift: joins the unit's queue (2050)
    else {
      o.slots.ai?.clearQueue?.(); // a plain order clears the queue (EA `doMoveTo`)
      o.slots.ai?.attackObject(c.target, from);
    }
  }));
  set('attackPosition', perObject((o, c) => c.type === 'attackPosition' && o.slots.ai?.attackPosition(c.to)));
  set('guardPosition', perObject((o, c) => c.type === 'guardPosition' && o.slots.ai?.guardPosition(c.at, c.mode)));
  set('guardObject', perObject((o, c) => c.type === 'guardObject' && o.slots.ai?.guardObject(c.target, c.mode)));
  set('stop', perObject((o) => {
    o.slots.ai?.clearQueue?.(); // stop drops the queued orders as well (2050)
    o.slots.ai?.stop();
  }));
  set('debug.spawn', (w, c) => {
    if (c.type !== 'debug.spawn') return;
    w.buildComplete(w.create(c.template, c.owner, c.pos, c.yaw));
  });
  set('debug.kill', perObject((o, c) => {
    if (c.type !== 'debug.kill') return;
    // a bridge is not killed outright: its body goes to rubble through damage, which closes its layer and kills what stands on it
    if (o.slots.body !== undefined && (o.template.kinds.includes('bridge') || o.template.kinds.includes('bridgeTower'))) return void o.slots.body.kill(null);
    const damage: DamageInfo = { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null };
    world.kill(o.id, { damage, killer: null });
  }));
  set('debug.damage', perObject((o, c) => {
    if (c.type !== 'debug.damage' || !(c.amount > 0)) return;
    // the default is unresistable and attributed to nobody (no armour, no assist); a named type is a real hit from the commanding player (armour and assist apply)
    const real = c.damageType !== undefined && c.damageType !== 'unresistable';
    o.slots.body?.attemptDamage({ source: null, sourcePlayer: real ? c.player : null, damageType: real ? c.damageType as string : 'unresistable', deathType: 'normal', amount: c.amount, weapon: null });
  }));
  set('debug.setVeterancy', perObject((o, c) => c.type === 'debug.setVeterancy' && o.slots.experience?.setLevel(c.level)));
  // Milestone 5 debug commands (plan 5.5): money, skill points, instant construction and upgrades by the upgrade's type.
  set('debug.giveMoney', (w, c) => {
    if (c.type !== 'debug.giveMoney' || w.players[c.to] === undefined) return;
    if (c.amount >= 0) w.services.economy.deposit(c.to, c.amount, 'debug');
    else w.services.economy.withdraw(c.to, Math.min(-c.amount, w.players[c.to]?.money ?? 0), 'debug');
  });
  set('debug.addSkillPoints', (w, c) => {
    if (c.type === 'debug.addSkillPoints' && w.players[c.to] !== undefined) w.services.economy.addSkillPoints(c.to, c.amount);
  });
  // Milestone 6 (plan 6.2). The `ai.*` pair is real here: EA's skirmish money cheat and stuck-dozer teleport, issued only by controllers (`aiOnly` otherwise).
  set('ai.giveMoney', (w, c) => {
    if (c.type !== 'ai.giveMoney' || !(c.amount > 0) || !Number.isInteger(c.amount)) return;
    w.services.economy.deposit(c.player, c.amount, 'ai');
  });
  set('ai.teleport', perObject((o, c) => {
    if (c.type !== 'ai.teleport') return;
    o.pos.x = c.to.x;
    o.pos.y = c.to.y;
    if (o.layer === 'ground' && parts.terrain !== undefined) o.pos.z = parts.terrain.heightAt(c.to.x, c.to.y);
    parts.pathfinder?.releaseGoal(o);
    o.slots.physics?.scrub();
    o.slots.locomotion?.clearGoal();
    world.services.partition.update(o);
  }));
  // Milestone 7 (plan 7.2): phase 0 stub, refuses `overlaysDisabled`; WP-A writes the handler in commands/overlay.ts.
  set('overlay.apply', overlayApplyHandler);
  set('debug.reveal', (w, c) => {
    if (c.type === 'debug.reveal' && w.players[c.to] !== undefined) w.vision.revealAll(c.to, true);
  });
  set('debug.complete', perObject((o, c) => {
    if (c.type === 'debug.complete') world.completeConstruction(o, null);
  }));
  set('debug.setUpgrade', perObject((o, c) => {
    if (c.type !== 'debug.setUpgrade') return;
    // An upgrade the ruleset declares `player` belongs to the object's owner; anything else (including an unknown id) is an object upgrade.
    if (world.content.upgrades.get(c.upgrade)?.type === 'player') {
      if (c.on) world.services.economy.addPlayerUpgrade(o.owner, c.upgrade);
      else world.services.economy.removePlayerUpgrade(o.owner, c.upgrade);
    } else if (c.on) world.giveObjectUpgrade(o, c.upgrade);
    else world.removeObjectUpgrade(o, c.upgrade);
  }));
}
