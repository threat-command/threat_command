// Factories, dozers, supply trucks and player upgrades of the skirmish AI: ports of `AIPlayer::findFactory`, `startTraining`, `findDozer`, `queueDozer`,
// `queueSupplyTruck` and `buildUpgrade` (AIPlayer.cpp:225-431, 1384-1446, 1752-1845, 3133-3283). Everything is asked of the world through the shared availability
// verdicts (`queries.canMakeUnit`, `canResearch`), so the AI builds only what a human could (roster filter, prerequisites, command sets). Docs: ai-base-building.md.

import type { CommandRejectReason, HashWriter, ObjectId, ObjectView, TemplateDef, Vec2 } from '../contracts';
import { boundingCircleRadius } from '../spatial/geometry';
import { isAlive, isDozerTemplate, isHarvesterTemplate, isSold, isUnderConstruction, isV4Ruleset } from './objects';
import type { AiPlayer } from './player';
import type { BuildEntry, QueuedTeam, WorkOrder } from './state';
import { persistClasses } from '../persist/registry';
import { scrapPriceOf } from '../production/scrapPrice';

/** Reasons that still leave a factory "possible" for `findFactory` (EA `isPossibleToMakeUnit` ignores money and a full queue). */
/** `SUPPLY_CENTER_CLOSE_DIST` (20 pathfinding cells). */
const SUPPLY_CENTER_CLOSE_DIST = 200;

/** The supply-truck slot as the AI reads it (EA `SupplyTruckAIInterface`). */
interface SupplyTruckView {
  preferredDock: ObjectId | null;
  isCurrentlyFerryingSupplies(): boolean;
  isForcedIntoWantingState(): boolean;
}

const POSSIBLE_DESPITE: readonly (CommandRejectReason | null)[] = [null, 'cannotAfford', 'queueFull'];

/**
 * EA `SupplyTruckAIInterface::isCurrentlyFerryingSupplies() || isForcedIntoWantingState()` for a worker (an object with both a dozer and a supply-truck slot). The worker's slot reports the
 * two states (`ai/worker`, WP-A); until it does, a worker carrying boxes counts as ferrying. A plain dozer has no supply-truck slot and is never "gathering".
 */
export function isGathering(o: ObjectView): boolean {
  const truck = o.slots.supplyTruck as ({ isCurrentlyFerryingSupplies?(): boolean; isForcedIntoWantingState?(): boolean; boxes(): number } | undefined);
  if (truck === undefined) return false;
  if (truck.isCurrentlyFerryingSupplies !== undefined || truck.isForcedIntoWantingState !== undefined) {
    return truck.isCurrentlyFerryingSupplies?.() === true || truck.isForcedIntoWantingState?.() === true;
  }
  return truck.boxes() > 0;
}

export class Economy {
  /** Dozer assigned to repair (EA `m_repairDozer`): never taken for building. 0 = none. */
  repairDozer: ObjectId = 0;
  /** Factories a `train` was issued to this tick: the command is applied only after this update, so until then their queue still looks empty. */
  private claimed = new Set<ObjectId>();
  private claimedTick = -1;
  /**
   * Dock orders issued this tick, by harvester: EA's `aiDock` sets the truck's preferred dock at once, but a command of the port applies after this update, so the planner's
   * later reads of the same tick would still see no dock (and count a harvester it just assigned a second time).
   */
  private sentDock = new Map<ObjectId, ObjectId>();
  private sentDockTick = -1;

  constructor(private readonly ai: AiPlayer) {}

  // ---- factories ------------------------------------------------------------------------------------------------------------------------

  /** The AI's completed production structures: build-list objects first (in list order, as EA walks them), then any other. */
  factories(): ObjectView[] {
    // persist: transient - the result list of one call
    const out: ObjectView[] = [];
    const seen = new Set<ObjectId>();
    const consider = (o: ObjectView | undefined): void => {
      if (o === undefined || seen.has(o.id)) return;
      seen.add(o.id);
      if (isUnderConstruction(o) || isSold(o) || o.slots.production === undefined) return;
      out.push(o);
    };
    for (const e of this.ai.base.entries) if (e.objectId !== 0) consider(this.ai.tv.mineById.get(e.objectId));
    for (const o of this.ai.tv.mine) consider(o);
    return out;
  }

  /** True when `factory` could make `template` apart from money and queue room (`isPossibleToMakeUnit`). */
  possibleToMake(factory: ObjectView, template: TemplateDef): boolean {
    return POSSIBLE_DESPITE.includes(this.ai.w.queries.canMakeUnit(factory, template));
  }

  /** `findFactory`: an idle factory that can make the template; with `busyOK`, a busy one when no idle one exists. */
  findFactory(templateId: string, busyOK: boolean): ObjectView | null {
    const template = this.ai.tpl(templateId);
    if (template === undefined) return null;
    if (this.claimedTick !== this.ai.tick) {
      this.claimed.clear();
      this.claimedTick = this.ai.tick;
    }
    let busy: ObjectView | null = null;
    for (const f of this.factories()) {
      if (!this.possibleToMake(f, template)) continue;
      const queue = (f.slots.production?.entries().length ?? 0) + (this.claimed.has(f.id) ? 1 : 0);
      if (queue === 0) return f;
      if (busyOK) busy = f;
    }
    return busyOK ? busy : null;
  }

  /** `startTraining`: queue the unit of a work order at a factory. Needs the money now (EA's `queueCreateUnit` refuses otherwise). */
  startTraining(order: WorkOrder, busyOK: boolean): boolean {
    const template = this.ai.tpl(order.template);
    if (template === undefined) return false;
    const factory = this.findFactory(order.template, busyOK);
    if (factory === null) return false;
    if (this.ai.w.queries.canMakeUnit(factory, template) !== null) return false;
    if (this.outdrawsGrid(template)) return false; // 2050 Null Directive: a unit the spare power cannot carry waits (a Reactor may yet come; at the 14-Reactor cap none can, and training past the grid browns the whole army out)
    const moneyFree = scrapPriceOf(template) !== undefined; // 2050 Fray: a scrap-priced unit (the Heap) takes no money, so a hold on money does not apply to it (canMakeUnit above has read the scrap bank)
    if (!moneyFree && this.ai.doctrine.has('ledger') && !isDozerTemplate(template) && this.ai.doctrine.holdsBack(template)) return false; // doctrine ledger: money is held for a claim ahead of this order
    if (!moneyFree && this.ai.base.holdsBack(template, template.cost.money)) return false; // 2050: the credits are saved for a lost structure (base/index.ts)
    this.ai.issue({ type: 'train', player: this.ai.player, objects: [factory.id], template: order.template, ...(order.gatherer ? {} : { gather: false as const }) });
    this.claimed.add(factory.id);
    order.factory = factory.id;
    order.issuedTick = this.ai.tick;
    return true;
  }

  /** The upkeep draw of a unit template (`powerUpkeep`), 0 for one without. */
  private upkeepDraw(template: TemplateDef): number {
    const c = template.components.find((x) => x.type === 'powerUpkeep');
    const draw = (c?.config as { draw?: number } | undefined)?.draw;
    return typeof draw === 'number' ? draw : 0;
  }

  /**
   * True when a unit with an upkeep draw would not fit the spare power (supply less demand) after the units already training for the queue's orders and the structures under construction. Builders and gatherers never wait,
   * and neither does a unit that adds power (a negative draw). Only a faction whose units carry `powerUpkeep` (the Null Directive) is ever held.
   */
  private outdrawsGrid(template: TemplateDef): boolean {
    if (isDozerTemplate(template) || isHarvesterTemplate(template)) return false;
    const draw = this.upkeepDraw(template);
    if (draw <= 0) return false;
    const me = this.ai.w.players[this.ai.player];
    if (me === undefined) return false;
    let inFlight = 0;
    for (const q of this.ai.teams.buildQueue) {
      for (const o of q.orders) {
        if (o.factory === 0) continue;
        const t = this.ai.tpl(o.template);
        if (t !== undefined) inFlight += Math.max(0, this.upkeepDraw(t));
      }
    }
    // a structure under construction draws once it is complete: a grid filled to its last point by units would brown out the moment it does
    for (const o of this.ai.tv.mine) if (isUnderConstruction(o)) inFlight += Math.max(0, -o.template.energy.production) + Math.max(0, this.upkeepDraw(o.template));
    return me.energyProduction - me.energyConsumption - inFlight < draw;
  }

  /** `WorkOrder::validateFactory`, and the retry of a `train` the sim refused: a queued order whose factory does not show the unit is released. */
  validateOrder(order: WorkOrder): void {
    if (order.factory === 0) return;
    const factory = this.ai.tv.mineById.get(order.factory);
    if (factory === undefined) {
      order.factory = 0;
      order.issuedTick = 0;
      return;
    }
    if (order.issuedTick > 0 && this.ai.tick > order.issuedTick) {
      const queued = factory.slots.production?.entries().some((e) => e.kind === 'unit' && e.ref === order.template) === true;
      if (!queued) {
        order.factory = 0;
        order.issuedTick = 0;
      }
    }
  }

  // ---- dozers ---------------------------------------------------------------------------------------------------------------------------

  private dozers(): ObjectView[] {
    return this.ai.tv.mine.filter((o) => isDozerTemplate(o.template) && o.slots.dozer !== undefined);
  }

  /** `dozerInQueue`. */
  dozerInQueue(): boolean {
    return this.ai.teams.buildQueue.some((q) => q.orders.some((o) => !o.gatherer && this.isDozerOrder(o)));
  }
  private isDozerOrder(o: WorkOrder): boolean {
    const t = this.ai.tpl(o.template);
    return t !== undefined && isDozerTemplate(t);
  }

  /** `queueDozer`: train a dozer at the first factory that can (a busy one will do), at the front of the queue. */
  queueDozer(): void {
    if (this.dozerInQueue()) return;
    for (const t of this.ai.w.content.templates) {
      if (!isDozerTemplate(t)) continue;
      if (this.findFactory(t.id, true) === null) continue;
      const order: WorkOrder = { template: t.id, factory: 0, numCompleted: 0, numRequired: 1, required: true, gatherer: false, issuedTick: 0 };
      const q: QueuedTeam = { team: null, orders: [order], frameStarted: this.ai.tick, priorityBuild: true, reinforcement: false, reinforcementId: 0, sentToStart: false };
      this.ai.teams.buildQueue.unshift(q);
      this.ai.teams.teamDelay = 0;
      this.startTraining(order, true);
      return;
    }
  }

  /**
   * `findDozer`: an idle dozer, preferably the one nearest to `pos`; failing that one doing something other than building. A player with no dozer at all queues one.
   * A worker (dozer and supply gatherer in one) is passed over while it is ferrying supplies or was forced into "wanting" by a new stash (GLA milestone, `isGathering`).
   * For the 2050 factions that rule would starve the build list of a faction whose only builders are gatherers (the Fray's Tinkers: a Tinker is back at work the moment it is
   * trained, so the Chop Shop and the Tech Compound were not built for minutes, or never, however much money there was): with no free dozer, the gatherer nearest to the spot is
   * taken, as a person would, and it returns to work when the structure stands.
   */
  findDozer(pos: Vec2): ObjectView | null {
    let dozer: ObjectView | null = null;
    let closest: ObjectView | null = null;
    let closestD = 0;
    let needDozer = true;
    let gatherer: ObjectView | null = null;
    let gathererD = 0;
    const takeGatherers = isV4Ruleset(this.ai.w.content) && this.ai.def.faction.startsWith('u2050.'); // the 2050 game's factions; the Zero Hour worker rule (and the v4 fixture that pins it) stays
    for (const o of this.dozers()) {
      const slot = o.slots.dozer;
      if (slot === undefined) continue;
      // "Since workers can be dozers, hmmm....": a GLA worker with no dozer task is not taken from its gathering (AIPlayer.cpp:3236-3243). It does not count as a dozer either:
      // a player whose only worker is out gathering queues another one.
      if (slot.task() === 'none' && isGathering(o)) {
        if (takeGatherers && o.id !== this.repairDozer) {
          const d = (pos.x - o.pos.x) * (pos.x - o.pos.x) + (pos.y - o.pos.y) * (pos.y - o.pos.y);
          if (gatherer === null || d < gathererD) { gatherer = o; gathererD = d; }
        }
        continue;
      }
      if (o.id === this.repairDozer) continue;
      needDozer = false;
      const task = slot.task();
      if (task === 'build') continue;
      if (task === 'none') dozer = o;
      if (dozer === null) dozer = o;
      if (dozer !== null && task === 'none') {
        const d = (pos.x - dozer.pos.x) * (pos.x - dozer.pos.x) + (pos.y - dozer.pos.y) * (pos.y - dozer.pos.y);
        if (closest === null || d < closestD) {
          closest = dozer;
          closestD = d;
        }
      }
    }
    const free = closest ?? dozer;
    if (free === null && gatherer !== null) return gatherer;
    if (needDozer) this.queueDozer();
    return free;
  }

  // ---- supply trucks ---------------------------------------------------------------------------------------------------------------------

  /** `aiDock(centre, CMD_FROM_PLAYER)`: the dock order of a harvester, remembered for the rest of this tick (see `sentDock`). */
  private sendDock(harvester: ObjectView, centre: ObjectView): void {
    if (this.sentDockTick !== this.ai.tick) {
      this.sentDock.clear();
      this.sentDockTick = this.ai.tick;
    }
    this.sentDock.set(harvester.id, centre.id);
    this.ai.issue({ type: 'dock', player: this.ai.player, objects: [harvester.id], target: centre.id });
  }

  /** `SupplyTruckAIInterface::getPreferredDockID`, including an order sent this tick. */
  private preferredDockOf(harvester: ObjectView): ObjectId | null {
    const truck = harvester.slots.supplyTruck as SupplyTruckView | undefined;
    const sent = this.sentDockTick === this.ai.tick ? this.sentDock.get(harvester.id) : undefined;
    return sent ?? truck?.preferredDock ?? null;
  }

  private harvesters(): ObjectView[] {
    return this.ai.tv.mine.filter((o) => isHarvesterTemplate(o.template) && o.slots.supplyTruck !== undefined);
  }

  /**
   * EA `ThePartitionManager->getClosestObject(&center, SUPPLY_CENTER_CLOSE_DIST + boundingCircleRadius, FROM_BOUNDINGSPHERE_2D, {KINDOF_SUPPLY_SOURCE, not our player, on the map})`
   * (AIPlayer.cpp:285-294): the supply source nearest the centre that does not belong to us (a neutral warehouse or pile, or an enemy's).
   */
  private nearestSupplySource(centre: ObjectView): ObjectView | null {
    const reach = SUPPLY_CENTER_CLOSE_DIST + boundingCircleRadius(centre.geometry);
    let best: ObjectView | null = null;
    let bestD = 0;
    for (const o of this.ai.w.objects()) {
      if (o.owner === this.ai.player || !o.template.kinds.includes('supplySource') || !isAlive(o)) continue;
      const dx = o.pos.x - centre.pos.x;
      const dy = o.pos.y - centre.pos.y;
      const d = Math.max(0, Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(o.geometry));
      if (d > reach) continue;
      if (best === null || d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  }

  /** The tests of `queueSupplyTruck` for "supplies near the centre": a source that is not ours, and a warehouse with boxes left that is not an enemy's. */
  private centreHasSupplies(centre: ObjectView): boolean {
    const source = this.nearestSupplySource(centre);
    if (source !== null) {
      const dock = source.slots.dock;
      if (dock?.kind !== 'supplyWarehouse') return true;
      if ((dock.boxesStored?.() ?? 0) * this.ai.w.gameData.valuePerSupplyBox > 0 && this.ai.w.relationship(this.ai.player, source.owner) !== 'enemies') return true;
    }
    return this.ai.w.gameData.ai.retaskIdleSupplyTrucks === true && this.stockedDockInTruckReach(centre);
  }

  /**
   * 2050 only. True when a warehouse with boxes left, not an enemy's, lies within the harvesters' own warehouse scan distance of `centre`: the reach the truck's `bestWarehouse` uses,
   * so a centre whose nearest dock is dry but whose trucks can still find another keeps its idle harvesters on the dock loop.
   */
  private stockedDockInTruckReach(centre: ObjectView): boolean {
    const ai = this.ai;
    let scan = 0;
    for (const h of this.harvesters()) {
      const s = (h.slots.supplyTruck as { warehouseScanDistance?: () => number } | undefined)?.warehouseScanDistance?.() ?? 0;
      if (s > scan) scan = s;
    }
    if (scan <= 0) return false;
    for (const o of ai.w.objects()) {
      const dock = o.slots.dock;
      if (dock?.kind !== 'supplyWarehouse' || !isAlive(o) || (dock.boxesStored?.() ?? 0) <= 0 || ai.w.relationship(ai.player, o.owner) === 'enemies') continue;
      const dx = o.pos.x - centre.pos.x;
      const dy = o.pos.y - centre.pos.y;
      if (dx * dx + dy * dy < scan * scan) return true;
    }
    return false;
  }

  /**
   * 2050 only. `centre` has nothing left to gather: each of its harvesters that is not ferrying supplies is sent to dock at the nearest other supply centre of ours that still has
   * supplies near it. Both buildings' gatherer counts are then taken again from the preferred docks, so the counts match where the trucks are (the empty centre falls short and,
   * having nothing to gather, builds no truck for it; the full one counts the extra trucks and builds none).
   */
  private retaskIdleHarvesters(entry: BuildEntry, centre: ObjectView, harvesters: ObjectView[]): void {
    const ai = this.ai;
    const targets: { entry: BuildEntry; centre: ObjectView }[] = [];
    for (const o of ai.base.entries) {
      if (o === entry || !o.supply || o.objectId === 0) continue;
      const c = ai.w.get(o.objectId);
      if (c === undefined || !isAlive(c) || c.template.kinds.includes('rebuildHole') || !this.centreHasSupplies(c)) continue;
      targets.push({ entry: o, centre: c });
    }
    if (targets.length === 0) return;
    const touched = new Set<BuildEntry>();
    for (const h of harvesters) {
      const truck = h.slots.supplyTruck as SupplyTruckView | undefined;
      if (truck === undefined || this.preferredDockOf(h) !== centre.id || truck.isCurrentlyFerryingSupplies()) continue;
      let best = targets[0]!;
      let bestD = Infinity;
      for (const t of targets) {
        const dx = t.centre.pos.x - h.pos.x;
        const dy = t.centre.pos.y - h.pos.y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { best = t; bestD = d; }
      }
      this.sendDock(h, best.centre);
      touched.add(best.entry);
    }
    if (touched.size === 0) return;
    touched.add(entry);
    for (const t of touched) {
      const c = ai.w.get(t.objectId);
      if (c === undefined) continue;
      t.currentGatherers = harvesters.filter((h) => this.preferredDockOf(h) === c.id).length;
    }
  }

  /**
   * `queueSupplyTruck` (AIPlayer.cpp:225-431), once per supply building of the build list (`isSupplyBuilding`).
   *   - A building whose gatherers are all in place (`current >= desired`) is checked for supplies near it: no supply source that is not ours, or a warehouse with no boxes
   *     left (or an enemy's), and the building is left alone. Otherwise its gatherers are counted again, by the harvesters whose preferred dock it is, and every one of them
   *     that is not ferrying supplies is sent back to dock there (a player-source dock order, so it remembers the dock): this is what puts a truck that was shoved aside, or
   *     that lost its dock, back to work, because the truck's own machine does not (an idle truck stays idle).
   *   - A building that wants more first adopts a "loose" harvester (its preferred dock gone, and it ferries supplies or was forced into wanting: the free truck of a new supply
   *     centre, the survivors of a lost one), one per call; failing that it queues one more gatherer, unless there are already three times as many harvesters as it wants.
   *     The first one of a new centre (`current == -1`) is the free truck the centre makes itself, so that order trains nothing and names the centre as its factory.
   */
  queueSupplyTruck(): void {
    const ai = this.ai;
    if (ai.w.gameData.ai.retaskIdleSupplyTrucks === true) {
      // 2050 rules: a centre with nothing left to gather sends its idle harvesters to one that has supplies, whether or not it has its full count or a truck is already queued
      const all = this.harvesters();
      for (const e of ai.base.entries) {
        const own = !e.supply || e.objectId === 0 ? undefined : ai.w.get(e.objectId);
        if (own !== undefined && isAlive(own) && !own.template.kinds.includes('rebuildHole') && !this.centreHasSupplies(own)) this.retaskIdleHarvesters(e, own, all);
      }
    }
    if (ai.teams.buildQueue.some((q) => q.orders.some((o) => o.gatherer))) return;
    const harvesters = this.harvesters();
    const totalHarvesters = harvesters.length;
    for (const e of ai.base.entries) {
      if (!e.supply) continue;
      if (e.currentGatherers >= e.desiredGatherers) {
        const centre = e.objectId === 0 ? undefined : ai.w.get(e.objectId);
        if (centre === undefined || !isAlive(centre)) continue;
        if (centre.template.kinds.includes('rebuildHole')) continue;
        if (!this.centreHasSupplies(centre)) continue; // EA leaves the building alone (the 2050 retask above has already run)
        ai.base.checkForSupplyCenter(e, centre);
        let current = 0;
        for (const h of harvesters) {
          const truck = h.slots.supplyTruck as SupplyTruckView | undefined;
          if (truck === undefined || this.preferredDockOf(h) !== centre.id) continue;
          current++;
          if (!truck.isCurrentlyFerryingSupplies()) this.sendDock(h, centre);
        }
        e.currentGatherers = current;
      } else {
        // a "loose" harvester: it thinks it is a gatherer but its preferred dock is gone
        let adopted = false;
        for (const h of harvesters) {
          const truck = h.slots.supplyTruck as SupplyTruckView | undefined;
          if (truck === undefined) continue;
          const dockId = this.preferredDockOf(h);
          const preferred = dockId === null || dockId === 0 ? undefined : ai.w.get(dockId);
          if (preferred !== undefined && isAlive(preferred)) continue;
          if (!truck.isCurrentlyFerryingSupplies() && !truck.isForcedIntoWantingState()) continue;
          const centre = e.objectId === 0 ? undefined : ai.w.get(e.objectId);
          if (centre === undefined || !isAlive(centre)) continue;
          e.currentGatherers++;
          this.sendDock(h, centre);
          adopted = true;
          break;
        }
        if (adopted) return;
        if (totalHarvesters >= e.desiredGatherers * 3) continue;
        // 2050 rules: no new truck for a centre whose supplies are gone (it would only stand idle until retasked)
        if (ai.w.gameData.ai.retaskIdleSupplyTrucks === true) {
          const own = e.objectId === 0 ? undefined : ai.w.get(e.objectId);
          if (own !== undefined && isAlive(own) && !own.template.kinds.includes('rebuildHole') && !this.centreHasSupplies(own)) continue;
        }
        for (const t of ai.w.content.templates) {
          if (!isHarvesterTemplate(t)) continue;
          const factory = this.findFactory(t.id, false);
          if (factory === null) continue;
          const order: WorkOrder = { template: t.id, factory: 0, numCompleted: 0, numRequired: 1, required: true, gatherer: true, issuedTick: 0 };
          const q: QueuedTeam = { team: null, orders: [order], frameStarted: ai.tick, priorityBuild: true, reinforcement: false, reinforcementId: 0, sentToStart: false };
          ai.teams.buildQueue.unshift(q);
          ai.teams.teamDelay = 0;
          if (e.currentGatherers === -1) {
            // the first one is automatic: the supply building makes it itself. EA names the factory it found, which for the GLA is the Command Center and never produces the Stash's
            // free worker, so an order made before that worker exists would wait for ever; the building that spawns it is named here (the same object for USA and China).
            order.factory = e.objectId !== 0 ? e.objectId : factory.id;
            e.currentGatherers = 0;
          } else {
            this.startTraining(order, true);
          }
          break;
        }
      }
    }
  }

  /**
   * `onUnitProduced` for a unit that filled a gatherer order (AIPlayer.cpp:1089-1113): it is assigned to EVERY supply building that still wants gatherers (`desiredGatherers > currentGatherers`;
   * EA's loop does not stop at the first, so the last one it finds is the dock that stands) and docks there. EA sends the dock order as a player command "to stick the dock object in
   * the docking interface"; the controller's command is the same dock order, and it sets the truck's preferred dock.
   */
  sendWorkerToGather(worker: ObjectView): void {
    for (const e of this.ai.base.entries) {
      if (!e.supply || e.objectId === 0 || e.desiredGatherers <= 0 || e.desiredGatherers <= e.currentGatherers) continue;
      const centre = this.ai.w.get(e.objectId);
      if (centre === undefined || !isAlive(centre)) continue;
      e.currentGatherers++;
      this.sendDock(worker, centre);
    }
  }

  // ---- upgrades ---------------------------------------------------------------------------------------------------------------------------

  /**
   * `buildUpgrade`: research a player upgrade at the first of the AI's structures that has its button; ignored when owned, queued or unaffordable. `saveUp` (a 2050 plan's second argument):
   * when only the money is missing, hold the army back from it instead (the structure hold of `BaseBuilder.holdsBack`), so the credits can reach the price.
   */
  buildUpgrade(upgradeId: string, saveUp = false): void {
    const upgrade = this.ai.w.content.upgrades.get(upgradeId);
    if (upgrade === undefined || upgrade.type !== 'player') return;
    const me = this.ai.w.players[this.ai.player];
    if (me === undefined || me.upgrades.has(upgradeId) || me.upgradesInProduction.has(upgradeId)) return;
    if (!this.ai.w.queries.canAfford(this.ai.player, upgrade.cost.money)) {
      if (saveUp && this.factories().some((f) => this.ai.w.queries.canResearch(f, upgrade) === 'cannotAfford')) this.ai.base.saveFor(upgrade.cost.money);
      return;
    }
    for (const f of this.factories()) {
      if (this.ai.w.queries.canResearch(f, upgrade) !== null) continue;
      this.ai.issue({ type: 'upgrade', player: this.ai.player, objects: [f.id], upgrade: upgradeId });
      return;
    }
  }

  /**
   * Engine extension (2050 plans; EA's `buildUpgrade` ignores an object upgrade, so a stock script never reaches this): research an object upgrade at the first of the AI's finished
   * structures that can take it now (`canResearch`: its command set has the button, it neither owns nor queues it, a module of it would take it, the money and the sciences), or
   * only at structures of `template` when one is named. One structure per call, so a script that runs every second upgrades them one after another.
   */
  buildObjectUpgrade(upgradeId: string, template?: string): void {
    const upgrade = this.ai.w.content.upgrades.get(upgradeId);
    if (upgrade === undefined || upgrade.type !== 'object') return;
    for (const f of this.factories()) {
      if (template !== undefined && f.template.id !== template) continue;
      if (this.ai.w.queries.canResearch(f, upgrade) !== null) continue;
      this.ai.issue({ type: 'upgrade', player: this.ai.player, objects: [f.id], upgrade: upgradeId });
      return;
    }
  }

  // ---- skills -------------------------------------------------------------------------------------------------------------------------------

  /** `m_skillsetSelector`: -1 until the first purchase chance, then the skill set (0-based) the AI buys from for the rest of the game. */
  skillsetSelector = -1;

  /**
   * `doUpgradesAndSkills`. Nothing before the third tick, nothing without purchase points. The AI picks ONE skill set at random the first time it has points (among the leading
   * non-empty sets of its side, `GameLogicRandomValue(0, limit)`; here the controller's own stream) and keeps it. Then it walks the set in order and buys every science it can:
   * `isCapableOfPurchasingScience` and `attemptToPurchaseScience` follow each other in one pass, so a science bought early in the pass satisfies the prerequisite of a later one and
   * the points are spent as it goes. The purchases are commands that apply after this update, so the pass keeps its own ledger of the sciences ordered and the points spent.
   */
  doUpgrades(): void {
    if (this.ai.tick < 2) return;
    if (this.ai.doctrine.has('purchases')) return; // the doctrine buys the sciences from the data (doctrine/purchases.ts), not from the plan's skill sets
    const me = this.ai.w.players[this.ai.player];
    if (me === undefined || me.sciencePurchasePoints <= 0) return;
    // a ruleset that predates gen.rules/4 has no purchase sets and its sim never took a science purchase: the AI of such a game keeps its old behaviour (and its hashes)
    if (!isV4Ruleset(this.ai.w.content) || (this.ai.w.content.factions.get(me.faction)?.purchaseScienceSets.length ?? 0) === 0) return;
    const sets = this.ai.def.sideInfo.skillSets;
    if (this.skillsetSelector < 0) {
      let limit = 0;
      // "Designers sometimes only define skillset 1 & 2": count the leading non-empty sets after the first
      for (let i = 1; i < 5 && (sets[i]?.length ?? 0) > 0; i++) limit = i;
      this.skillsetSelector = this.ai.rng.int(0, limit);
    }
    const skills = sets[this.skillsetSelector] ?? sets[0] ?? [];
    let points = me.sciencePurchasePoints;
    const ordered = new Set<string>();
    for (const science of skills) {
      const def = this.ai.w.content.sciences.get(science);
      if (def === undefined || ordered.has(science) || def.excludes.some((x) => ordered.has(x))) continue; // (2050 cards: the rival ordered earlier in this pass)
      let refusal = this.ai.w.queries.canPurchaseScience(this.ai.player, science);
      // the pass's own ledger: points already spent, and prerequisites bought earlier in the pass
      if (refusal === 'noPurchasePoints' || refusal === 'prerequisites') {
        const prereqsMet = def.prerequisites.every((p) => me.sciences.has(p) || ordered.has(p));
        refusal = prereqsMet ? null : refusal;
      }
      if (refusal !== null || points < def.purchaseCost) continue;
      this.ai.issue({ type: 'purchaseScience', player: this.ai.player, science });
      ordered.add(science);
      points -= def.purchaseCost;
    }
  }

  writeHash(h: HashWriter): void {
    h.u32(this.repairDozer);
    // written once a skill set has been chosen, so a game that never gets there hashes as before
    if (this.skillsetSelector >= 0) h.i32(this.skillsetSelector);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Economy);
