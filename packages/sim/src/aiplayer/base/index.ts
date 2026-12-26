// Base building of the skirmish AI: the build list, its adjustment to the start position, `processBaseBuilding`, `buildStructureWithDozer` (legality, the 120-cell
// spiral search, the dozer teleport), base defences, supply-centre placement and rebuilds. Ports `AISkirmishPlayer.cpp` (99-314, 415-711, 871-898, 965-1110) and
// `AIPlayer.cpp` (454-701, 998-1042, 1850-1968, 2180-2253, 3075-3127). The AI only issues `build`, `resumeBuild`, `ai.teleport`; the structure it placed is recognised on
// the next tick. Docs: docs/components/ai-base-building.md.

import { isEquivalentTemplate } from '../../content/equivalent';
import { TICKS_PER_SECOND } from '../../contracts';
import type { HashWriter, LegalBuildCode, ObjectId, ObjectView, TemplateDef, Vec2 } from '../../contracts';
import { PI, cos, sin } from '../../math/dmath';
import { boundingCircleRadius } from '../../spatial/geometry';
import { isAlive, isCommandCenterTemplate, isDozerTemplate, isHarvesterTemplate, isPowerTemplate, isStructure, isUnderConstruction, isV4Ruleset } from '../objects';
import type { AiPlayer } from '../player';
import type { BuildEntry } from '../state';
import { UNLIMITED_REBUILDS, hashVec } from '../state';
import { nearestStart, pathWaypoints, closestOnPath } from '../world';
import { buildListAngle, gridAngleOf, placeBuildList } from './rotation';
import { wallSpot } from './walls';
import { persistClasses } from '../../persist/registry';

/** Pathfinding cell size in world units (`PATHFIND_CELL_SIZE_F`). */
const CELL = 10;
/** `SUPPLY_CENTER_CLOSE_DIST`. */
const SUPPLY_CENTER_CLOSE_DIST = 20 * CELL;
/** The skirmish AI's structure and team timers never wait longer than three seconds (AISkirmishPlayer.cpp:881, 933). */
const MAX_TIMER = 3 * 30;
/** A placement that found no legal spot is not searched again for ten seconds. */
const RETRY_AFTER_FAILURE = 300;
/** A planned 2050 footprint must stay refused for 30 seconds before looking for an alternate. */
const RESITE_AFTER = 30 * TICKS_PER_SECOND;
/** A 2050 Reactor the plan has asked for, its fixed spot kept unsafe by an enemy this long, is built at a safe spot instead (a raid at the base held one back 800 ticks on a match, with the grid short). */
const UNSAFE_RESITE_AFTER = 10 * TICKS_PER_SECOND;
/** Ticks between looks for a lost builder (2050 only). */
const REPLACE_BUILDER_EVERY = 15;
/** How long a hold for a lost structure outlasts the planner pass that asked for it (a pass is every two seconds, but the planner can wait on its structure timer). */
const SAVING_TICKS = 300;
/** Ticks between looks for a requested tech structure (2050 only). */
const TECH_SAVING_EVERY = 15;
/** Within this distance of the structure's edge a builder is at work, or waiting for the credits, not cut off from it. */
const STALLED_NEAR = 40;
/** Planner passes in a row that must find a builder with no ground route to its structure before it is carried there. */
const NO_ROUTE_PASSES = 2;
/** Planner passes (two seconds each) a builder with a route must stand still short of its structure before it is carried there: a wedge against its own blocked units, not traffic. */
const STALLED_PASSES = 5;
/** A builder that has moved less than this since the last pass has made no progress. */
const STALLED_MOVE = 4;
/** Eight points round a structure's edge, as unit vectors (the diagonals are the exact 1/sqrt 2, written out so no trig or root runs in the sim). */
const EDGE_DIRECTIONS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071067811865476, 0.7071067811865476], [-0.7071067811865476, 0.7071067811865476], [0.7071067811865476, -0.7071067811865476], [-0.7071067811865476, -0.7071067811865476]];

const isSupplyCenterTemplate = (t: TemplateDef): boolean =>
  t.kinds.includes('cashGenerator') || t.kinds.includes('fsSupplyCenter') || t.components.some((c) => c.type === 'dock.supplyCenter');

export class BaseBuilder {
  entries: BuildEntry[] = [];
  center: Vec2 = { x: 0, y: 0 };
  radius = 0;
  /** Zero-based start position (`getMpStartIndex`), or -1 when the map has none. */
  startIndex = -1;
  startPos: Vec2 = { x: 0, y: 0 };
  readyToBuild = false;
  /** `m_structureTimer`, `m_buildDelay`. */
  structureTimer = 2;
  buildDelay = 0;
  /**
   * 2050 factions: credits the planner is saving for a lost structure it cannot yet afford, and the tick that hold lapses on its own (a pass that no longer needs it does not renew it).
   * Zero Hour keeps EA's rule, where nothing is held back. Hashed only while a hold is open.
   */
  savingAmount = 0;
  savingUntil = 0;
  /** Front and flank base-defence counters and angles. */
  private curFlank = 0;
  private curFront = 0;
  private frontLeft = 0;
  private frontRight = 0;
  private leftFlankLeft = 0;
  private leftFlankRight = 0;
  private rightFlankLeft = 0;
  private rightFlankRight = 0;
  private curWarehouse: ObjectId = 0;
  private safeCache: { tick: number; value: boolean } | null = null;

  constructor(private readonly ai: AiPlayer) {}

  // ---- set-up ----------------------------------------------------------------------------------------------------------------------------

  /** `AISkirmishPlayer::newMap` and `adjustBuildList`: translate the list so its command centre sits on the real one, rotate it, count rebuilds. */
  init(): void {
    const ai = this.ai;
    const w = ai.w;
    const cc = ai.tv.mine.find((o) => isCommandCenterTemplate(o.template));
    const anchor = cc ?? ai.tv.mine.find((o) => isStructure(o)) ?? ai.tv.mine[0];
    this.startPos = anchor === undefined ? { x: 0, y: 0 } : { x: anchor.pos.x, y: anchor.pos.y };
    this.startIndex = nearestStart(w, this.startPos);

    this.entries = ai.def.buildList.map((b) => ({
      template: b.template,
      pos: { x: b.pos.x, y: b.pos.y },
      yaw: this.turnYaw((b.angleDeg * PI) / 180),
      rebuilds: b.rebuilds,
      initiallyBuilt: b.initiallyBuilt,
      automatic: b.automatic,
      priority: false,
      objectId: 0,
      timestamp: 0,
      underConstruction: false,
      supply: false,
      desiredGatherers: 0,
      currentGatherers: 0,
      pendingTick: 0,
      placed: { x: b.pos.x, y: b.pos.y },
      retryTick: 0,
    }));

    // the command centre entry (the last one found, as EA's loop leaves `buildPos`) is the anchor of the translation
    let anchorEntry: BuildEntry | undefined;
    for (const e of this.entries) {
      const t = ai.tpl(e.template);
      if (t !== undefined && isCommandCenterTemplate(t)) {
        e.initiallyBuilt = true;
        anchorEntry = e;
      }
    }
    // 2050 (FI-6): a plan may pin its centre (build-list coordinates); it is placed with the entries, so it stays where the layout intends whatever entries are added
    const pinned = ai.def.center;
    let pinnedCenter: Vec2 | undefined = pinned === undefined ? undefined : { x: pinned.x, y: pinned.y };
    if (anchorEntry !== undefined && cc !== undefined) {
      const angle = buildListAngle(this.startPos, this.ai.w.map.fullExtent, ai.gd.rotateBases);
      const positions = this.entries.map((e) => e.pos);
      if (pinnedCenter !== undefined) positions.push(pinnedCenter);
      const placed = placeBuildList(positions, anchorEntry.pos, this.startPos, angle);
      this.entries.forEach((e, i) => {
        e.pos = placed[i] as Vec2;
        e.placed = { x: e.pos.x, y: e.pos.y };
      });
      if (pinnedCenter !== undefined) pinnedCenter = placed[this.entries.length] as Vec2;
    }
    for (const e of this.entries) if (!e.initiallyBuilt && e.rebuilds !== UNLIMITED_REBUILDS) e.rebuilds++; // the initial build consumes a rebuild, so add one

    if (pinnedCenter !== undefined && ai.def.radius !== undefined) {
      this.center = pinnedCenter;
      this.radius = ai.def.radius;
    } else this.computeCenterAndRadius();
    this.attachExisting(cc);
    this.readyToBuild = false;
    this.structureTimer = 2;
    this.buildDelay = 0;
  }

  /** A facing in the base's own frame as the world sees it: turned by the start's grid angle under `RotateSkirmishBases`, so a base is a rigid rotation of the list; EA's own otherwise. */
  turnYaw(yaw: number): number {
    return this.ai.gd.rotateBases ? yaw + this.gridAngle() : yaw;
  }

  /** The 3 x 3 grid angle of `RotateSkirmishBases` (AISkirmishPlayer.cpp:1006-1040). */
  private gridAngle(): number {
    return gridAngleOf(this.startPos, this.ai.w.map.fullExtent);
  }

  /** `computeCenterAndRadiusOfBase`: the mean of the build-list positions and the radius that reaches the farthest (40 % of each structure's circle added). */
  private computeCenterAndRadius(): void {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const e of this.entries) {
      if (this.ai.tpl(e.template) === undefined) continue;
      sx += e.pos.x;
      sy += e.pos.y;
      n++;
    }
    if (n > 0) {
      sx /= n;
      sy /= n;
    }
    this.center = { x: sx, y: sy };
    let maxRadSqr = 0;
    for (const e of this.entries) {
      const t = this.ai.tpl(e.template);
      if (t === undefined) continue;
      const r = boundingCircleRadius(t.geometry) * 0.4;
      const dx = Math.abs(e.pos.x - sx) + r;
      const dy = Math.abs(e.pos.y - sy) + r;
      maxRadSqr = Math.max(maxRadSqr, dx * dx + dy * dy);
    }
    this.radius = Math.sqrt(maxRadSqr);
  }

  /** Structures the AI owns when it starts (the command centre, and any a scenario pre-placed) fill the entries of their template. */
  private attachExisting(cc: ObjectView | undefined): void {
    // persist: transient - a set used within one call
    const taken = new Set<ObjectId>();
    const attach = (e: BuildEntry, o: ObjectView): void => {
      e.objectId = o.id;
      e.timestamp = this.ai.tick + 1;
      e.underConstruction = isUnderConstruction(o);
      taken.add(o.id);
      this.checkForSupplyCenter(e, o);
    };
    if (cc !== undefined) {
      const e = this.entries.find((x) => x.initiallyBuilt && x.template === cc.template.id && x.objectId === 0);
      if (e !== undefined) attach(e, cc);
    }
    for (const o of this.ai.tv.mine) {
      if (taken.has(o.id) || !isStructure(o)) continue;
      let best: BuildEntry | undefined;
      let bestD = Number.POSITIVE_INFINITY;
      for (const e of this.entries) {
        if (e.objectId !== 0 || e.template !== o.template.id) continue;
        const d = (e.pos.x - o.pos.x) * (e.pos.x - o.pos.x) + (e.pos.y - o.pos.y) * (e.pos.y - o.pos.y);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (best !== undefined) attach(best, o);
    }
  }

  // ---- entries and structures --------------------------------------------------------------------------------------------------------------

  /** `checkForSupplyCenter`: a supply centre wants the side's gatherers for the difficulty, plus one (the free spawn). */
  checkForSupplyCenter(e: BuildEntry, o: ObjectView): void {
    if (o.slots.dock?.kind !== 'supplyCenter') return;
    e.supply = true;
    e.currentGatherers = -1;
    e.desiredGatherers = this.ai.def.sideInfo.gatherers[this.ai.difficulty] + 1;
  }

  /** The own rebuild hole a destroyed structure left: it names the structure as its producer, or stands where the structure stood (the hole takes the position, `RebuildHoleExposeDie`). */
  private holeOf(structureId: ObjectId, e: BuildEntry): ObjectView | null {
    for (const o of this.ai.tv.mine) {
      if (!o.template.kinds.includes('rebuildHole')) continue;
      if (o.producer === structureId) return o;
      if (Math.abs(o.pos.x - e.placed.x) < 5 && Math.abs(o.pos.y - e.placed.y) < 5) return o;
    }
    return null;
  }

  /** The structures a `build` command put in the world appear on the next tick; attach them to their entries, and notice when a placed structure is finished. */
  recogniseStructures(): void {
    const ai = this.ai;
    for (const e of this.entries) {
      // `AIPlayer::onStructureProduced` (AIPlayer.cpp:152-179): the building a hole's worker finished is the entry's again ("AI got rebuilt")
      if (e.viaHole !== undefined && e.viaHole !== 0) {
        const site = ai.tv.mine.find((o) => o.producer === e.viaHole && isStructure(o) && !isUnderConstruction(o) && isEquivalentTemplate(ai.w.content, e.template, o.template.id));
        if (site !== undefined) {
          e.objectId = site.id;
          e.viaHole = 0;
          e.timestamp = ai.tick + 1;
          e.underConstruction = false;
          this.buildDelay = 0;
        }
      }
      if (e.pendingTick > 0 && e.objectId === 0) {
        let found: ObjectView | undefined;
        for (const o of ai.tv.mine) {
          if (o.template.id !== e.template || !isStructure(o)) continue;
          if (this.entries.some((x) => x.objectId === o.id)) continue;
          if (Math.abs(o.pos.x - e.placed.x) < 2 && Math.abs(o.pos.y - e.placed.y) < 2) {
            found = o;
            break;
          }
        }
        if (found !== undefined) {
          e.objectId = found.id;
          e.timestamp = ai.tick + 1;
          e.underConstruction = isUnderConstruction(found);
          e.pendingTick = 0;
          if (e.rebuilds > 0 && e.rebuilds !== UNLIMITED_REBUILDS) e.rebuilds--;
        } else if (ai.tick - e.pendingTick > 3) {
          e.pendingTick = 0; // the command was refused: try again at the next pass
        }
      }
      if (e.objectId !== 0 && e.underConstruction) {
        const o = ai.tv.mineById.get(e.objectId);
        if (o !== undefined && !isUnderConstruction(o)) this.onStructureProduced(e, o);
      }
      // Once a planner pass has found a refusal, watch that same footprint even between passes and during a search backoff.
      if ((e.footprintBlockedSince ?? 0) > 0 && (e.objectId !== 0 || this.footprintOverlap(e) !== 'objectsInTheWay')) {
        delete e.footprintBlockedSince;
      }
    }
  }

  /** `onStructureProduced`: the planner and the team builder wake at once. */
  private onStructureProduced(e: BuildEntry, o: ObjectView): void {
    this.buildDelay = 0;
    this.ai.teams.teamDelay = 0;
    e.underConstruction = false;
    this.checkForSupplyCenter(e, o);
  }

  /** `buildSpecificAIBuilding`: mark the first unbuilt entry of the template for priority build. */
  markBuild(template: string, saveUp = false): void {
    if (!this.ai.w.queries.inRoster('object', template)) return;
    let listed = false;
    let pending = false; // an entry of the template is unbuilt and already marked: it will be built, so ask for no more
    for (const e of this.entries) {
      if (e.template !== template) continue;
      listed = true;
      if (e.objectId !== 0 && this.ai.tv.mineById.has(e.objectId)) continue; // already built
      if (e.priority) {
        pending = true;
        continue; // already marked
      }
      e.priority = true;
      if (saveUp && this.is2050()) e.saveUp = true;
      this.buildDelay = 0;
      return;
    }
    // A plan with the `abilities` feature (the 2050 plans) may ask for a structure its build list has no entry for, one too big for the pinned list circle (the Argent Flight Deck):
    // a priority build at the base centre, which `buildStructureWithDozer` moves to the first legal spot of its spiral search. Asked again, it adds nothing while an entry of the template is unbuilt.
    // The same for a template whose list entries are all built (Argent's third and later Fusion Plants, Kiln's third Fusion Furnace): the rule's own count guard says how many it wants.
    if ((!listed || !pending) && this.ai.doctrine.has('abilities')) {
      this.addPriorityEntry(template, this.center, this.turnYaw(0));
      if (saveUp && this.is2050()) this.entries[0]!.saveUp = true;
      this.buildDelay = 0;
    }
  }

  /** `Player::addToPriorityBuildList`: a new entry at the front of the list, to be built once. */
  private addPriorityEntry(template: string, pos: Vec2, yaw: number): void {
    this.entries.unshift({
      template, pos: { x: pos.x, y: pos.y }, yaw, rebuilds: 1, initiallyBuilt: false, automatic: false, priority: true, objectId: 0, timestamp: 0,
      underConstruction: false, supply: false, desiredGatherers: 0, currentGatherers: 0, pendingTick: 0, placed: { x: pos.x, y: pos.y }, retryTick: 0,
    });
  }

  /** The entry the next structure will be built from, for the debug view. */
  nextBuild(): string | null {
    for (const e of this.entries) if (e.objectId === 0 && e.priority) return e.template;
    return null;
  }

  // ---- the planner --------------------------------------------------------------------------------------------------------------------------

  /** `AISkirmishPlayer::doBaseBuilding`. */
  doBaseBuilding(): void {
    if (!this.ai.canBuildBase) return;
    this.replaceLostBuilder();
    this.saveForTechStructure();
    if (!this.readyToBuild) {
      this.structureTimer--;
      if (this.structureTimer <= 0) {
        this.readyToBuild = true;
        this.buildDelay = 0;
      }
      if (this.structureTimer > MAX_TIMER) this.structureTimer = MAX_TIMER;
    }
    this.buildDelay--;
    if (this.buildDelay < 1) {
      if (this.readyToBuild) this.processBaseBuilding();
      if (this.buildDelay < 1) this.buildDelay = 2 * 30; // check again in two seconds; finished buildings and produced units shorten this
    }
  }

  /** 2050 only: hold the army back from `cost` credits for the next `SAVING_TICKS` (a plan's upgrade it cannot yet pay, `Economy.buildUpgrade`). */
  saveFor(cost: number): void {
    if (!this.is2050()) return;
    this.savingAmount = cost;
    this.savingUntil = this.ai.tick + SAVING_TICKS;
  }

  /**
   * The 2050 factions only: the plan's script has asked for a tech structure (an Ops Center, $2,000) and it is not placed yet, because a builder is at work, the structure timer is
   * running or a cheaper request (a wall) is ahead of it. The credits it was asked with are spent by the army in that wait, so the Ops Center, and with it the Logistics AI,
   * never came (Argent, 3-way Fray match, 84: asked at 2,395 credits, the Foundry's builder was busy for 700 ticks, the army took 1,300 of it at once, the Ops Center was never placed).
   * The hold is the lost-structure hold (`holdsBack`): units are held back while it would cut into the price, builders and gatherers never are, and it lapses on its own.
   */
  private saveForTechStructure(): void {
    const ai = this.ai;
    if (!this.is2050() || ai.tick % TECH_SAVING_EVERY !== 0) return;
    for (const e of this.entries) {
      if (!e.priority || e.saveUp !== true || e.objectId !== 0 || e.pendingTick > 0) continue;
      const plan = ai.tpl(e.template);
      if (plan === undefined || this.refusedBeyondWaiting(plan) || !this.isLocationSafe(e.pos, plan)) continue; // an enemy on the spot: the army is what is wanted, not the credits
      const cost = ai.w.queries.calcCostToBuild(ai.player, plan);
      this.savingAmount = cost;
      this.savingUntil = ai.tick + SAVING_TICKS;
      return;
    }
  }

  /**
   * The 2050 factions only (Zero Hour state and hashes stay as they were): a player with no builder at all asks for one at once. EA asks only from the build pass (`findDozer` finds none), and that pass
   * waits for the structure timer, so a builder lost mid-game was not even ordered for the better part of a minute and a half (Argent: killed at 507 s, ordered at 586 s, built in 8 s), and every build
   * step failed with `noDozer` in the meantime. `queueDozer` does nothing when a builder is already queued, and the team queue keeps retrying the order until the money is there.
   */
  private replaceLostBuilder(): void {
    if (!this.is2050() || this.ai.tick % REPLACE_BUILDER_EVERY !== 0) return;
    if (this.ai.tv.mine.some((o) => isDozerTemplate(o.template) && o.slots.dozer !== undefined)) return;
    this.ai.econ.queueDozer();
  }

  /** `AISkirmishPlayer::processBaseBuilding`. */
  private processBaseBuilding(): void {
    const ai = this.ai;
    const me = ai.w.players[ai.player];
    if (me === undefined) return;
    const isUnderPowered = !(me.energyProduction >= me.energyConsumption);
    let bldgPlan: TemplateDef | null = null;
    let bldgInfo: BuildEntry | null = null;
    let isPriority = false;
    let powerPlan: TemplateDef | null = null;
    let powerInfo: BuildEntry | null = null;
    let powerUnderConstruction = false;

    for (const info of this.entries) {
      const curPlan = ai.tpl(info.template);
      if (curPlan === undefined || !ai.w.queries.inRoster('object', info.template)) continue; // the AI cannot build what a player cannot
      const bldg = info.objectId === 0 ? undefined : ai.tv.mineById.get(info.objectId);
      // the object that filled the entry is gone, or no longer ours
      if (info.objectId !== 0) {
        const obj = ai.w.get(info.objectId);
        if (obj === undefined || !isAlive(obj)) {
          const prior = info.objectId;
          info.objectId = 0;
          info.timestamp = ai.tick + 1;
          info.underConstruction = false;
          if (this.is2050()) info.lost = true; // the 2050 factions only: Zero Hour state and hashes stay as they were
          // GLA (AISkirmishPlayer.cpp:125-147): "Scan for a GLA hole": the hole a destroyed structure leaves stands for it, so it is not queued again while the hole rebuilds it. EA reads the
          // building as missing for the rest of this pass and may plan it again at once; here the entry is simply skipped (the next pass sees the hole).
          if (info.viaHole === undefined || info.viaHole === 0) {
            const hole = this.holeOf(prior, info);
            if (hole !== null) {
              info.objectId = hole.id;
              info.viaHole = hole.id;
              continue;
            }
          }
          info.viaHole = 0;
        } else if (obj.owner !== ai.player) {
          info.objectId = 0;
          info.timestamp = ai.tick + 1;
          info.underConstruction = false;
          if (this.is2050()) info.lost = true; // the 2050 factions only: Zero Hour state and hashes stay as they were
        } else if (isUnderConstruction(obj)) {
          if (isPowerTemplate(curPlan)) powerUnderConstruction = true;
          this.ensureBuilder(obj, info);
        }
      }
      if (info.objectId === 0 && info.timestamp > 0) {
        // built once and lost: wait the rebuild delay before building it again
        if (info.timestamp + ai.gd.rebuildDelayTicks > ai.tick) continue;
        info.timestamp = 0;
      }
      if (bldg !== undefined && info.objectId !== 0) continue; // already built
      if (info.pendingTick > 0 || info.retryTick > ai.tick) continue;
      if (!this.isLocationSafe(info.pos, curPlan)) {
        // A nearby raid still stops the build. Only a persistently refused footprint, or a Reactor asked for while its spot stays unsafe, can bypass this gate to search elsewhere.
        if (!(this.is2050() && info.priority && isPowerTemplate(curPlan) && this.observeUnsafe(info))) {
          if (!this.is2050() || !(info.priority || info.automatic || (isUnderPowered && isPowerTemplate(curPlan)))) continue;
          if (!this.observeFootprint(info, this.footprintOverlap(info))) continue;
        }
      } else if (info.unsafeSince !== undefined) delete info.unsafeSince;
      if (info.priority && !isPriority && !this.refusedBeyondWaiting(curPlan)) {
        bldgPlan = curPlan;
        bldgInfo = info;
        isPriority = true;
      }
      if (isPowerTemplate(curPlan) && powerPlan === null && (isUnderPowered || info.automatic)) {
        powerPlan = curPlan;
        powerInfo = info;
      }
      if (!info.automatic) continue;
      const dozer = ai.econ.findDozer(info.pos);
      if (dozer === null) {
        if (isUnderPowered) ai.econ.queueDozer();
        continue;
      }
      if (ai.w.queries.canStartBuild(dozer, curPlan) !== null) continue; // money or technology missing
      if (info.rebuilds !== 0 && bldgPlan === null) {
        bldgPlan = curPlan;
        bldgInfo = info;
      }
    }
    if (powerPlan !== null && powerInfo !== null && powerPlan.id !== bldgPlan?.id && !powerUnderConstruction) {
      bldgPlan = powerPlan; // a base short of power builds a power plant first
      bldgInfo = powerInfo;
    }
    if (bldgPlan === null || bldgInfo === null) return;

    const cost = ai.w.queries.calcCostToBuild(ai.player, bldgPlan);
    const result = this.buildStructureWithDozer(bldgPlan, bldgInfo);
    if (result.ok) {
      if (cost >= this.savingAmount) this.savingUntil = 0; // the saved-for structure is placed; a wall placed on the way does not end the saving for the Ops Center
    } else if ((result.reason === 'cannotAfford' || result.reason === 'noDozer') && this.isLostStructure(bldgInfo)) { // short of the money, or of a free builder: keep the money for it
      this.savingAmount = cost;
      this.savingUntil = ai.tick + SAVING_TICKS;
    }
    if (!result.ok) {
      if (result.reason === 'noSpot') bldgInfo.retryTick = ai.tick + RETRY_AFTER_FAILURE;
      return;
    }
    bldgInfo.pendingTick = ai.tick;
    delete bldgInfo.unsafeSince;
    bldgInfo.placed = result.pos;
    this.readyToBuild = false;
    let timer = ai.gd.structureTicks;
    const money = me.money - cost; // the cost leaves the account when the command is applied, a moment after this look
    if (money < ai.gd.poor) timer = Math.trunc(timer / ai.gd.structuresPoorRate);
    else if (money > ai.gd.wealthy) timer = Math.trunc(timer / ai.gd.structuresWealthyRate);
    this.structureTimer = timer;
    // only one structure per pass
  }

  /** A structure of a 2050 faction that stood and was lost, which the planner wants again (a priority entry). */
  private isLostStructure(info: BuildEntry): boolean {
    return info.priority && info.lost === true && info.objectId === 0 && this.is2050();
  }

  private is2050(): boolean {
    return isV4Ruleset(this.ai.w.content) && this.ai.def.faction.startsWith('u2050.');
  }

  /** This check uses the builder only for its owner; it does not select or queue a builder. */
  private footprintOverlap(info: BuildEntry): LegalBuildCode | undefined {
    const builder = this.ai.tv.mine.find((o) => o.slots.dozer !== undefined);
    return builder === undefined ? undefined : this.ai.w.queries.isLegalToBuild(builder, info.template, info.pos, info.yaw, ['noEnemyOverlap']);
  }

  /** Start the clock when this entry's spot is first seen unsafe; true once it has stayed unsafe for `UNSAFE_RESITE_AFTER`. */
  private observeUnsafe(info: BuildEntry): boolean {
    const now = this.ai.tick + 1;
    info.unsafeSince = info.unsafeSince || now;
    return now - info.unsafeSince >= UNSAFE_RESITE_AFTER;
  }

  /** Start the clock at the first refusal of this entry's fixed footprint, not at the first request to build it. */
  private observeFootprint(info: BuildEntry, overlap: LegalBuildCode | undefined): boolean {
    if (overlap !== 'objectsInTheWay') {
      if (info.footprintBlockedSince !== undefined) delete info.footprintBlockedSince;
      return false;
    }
    const now = this.ai.tick + 1;
    const since = info.footprintBlockedSince || now;
    info.footprintBlockedSince = since;
    return now - since >= RESITE_AFTER;
  }

  /**
   * True when training `template` for `cost` would eat into credits saved for a lost structure. Builders and gatherers are never held back (they are how the structure and the income
   * get made), and the hold lapses by itself when the planner stops asking for it. A faction short of the cost of its lost Foundry used to spend every credit on army units first and
   * never rebuilt it (docs/decisions.md, FI-6a).
   */
  holdsBack(template: TemplateDef, cost: number): boolean {
    const ai = this.ai;
    if ((this.savingUntil ?? 0) <= ai.tick || isDozerTemplate(template) || isHarvesterTemplate(template)) return false;
    return (ai.w.players[ai.player]?.money ?? 0) - cost < this.savingAmount;
  }

  /**
   * v4 (2050) rulesets only: a requested structure the sim refuses for a reason that is not the money or a busy builder is passed over, not made the head of the list. As the head it is
   * refused for good, and every structure behind it waits with it. Three kinds of refusal: a prerequisite that does not stand (the Flak Nest asked for while its Camp is dead, the Camp's own
   * rebuild queued behind it: a Fray base sat for minutes on thousands of credits, never building its Tech Compound); a limit the AI already stands at (`maxSimultaneous`: the headquarters, the
   * superweapons); a template the rules refuse outright (`notBuildable`). It reads the sim's verdict, not a template name, so a rule that refuses a template is covered whatever it names.
   * `cannotAfford` is not passed over: the head keeps its place and the money. Zero Hour keeps EA's head-of-list rule (the gate is the 2050 factions, not the ruleset version: Zero Hour packs read as v4 too).
   */
  private refusedBeyondWaiting(plan: TemplateDef): boolean {
    const ai = this.ai;
    if (!isV4Ruleset(ai.w.content) || !ai.def.faction.startsWith('u2050.')) return false; // the 2050 factions only: Zero Hour keeps EA's rule
    // a builder at work answers `busy` before any other refusal, so ask one that is free when there is one
    const builders = ai.tv.mine.filter((o) => o.slots.dozer !== undefined && isDozerTemplate(o.template));
    const builder = builders.find((o) => o.slots.dozer?.task() !== 'build') ?? builders[0];
    if (builder === undefined) return false;
    const why = ai.w.queries.canStartBuild(builder, plan);
    return why === 'prerequisites' || why === 'needsUpgrade' || why === 'maxSimultaneous' || why === 'notBuildable';
  }

  /** A structure under construction with no dozer on it gets one (resume), a dozer being queued when none is left. */
  private ensureBuilder(structure: ObjectView, info: BuildEntry): void {
    const ai = this.ai;
    const builder = structure.builder === null ? undefined : ai.tv.mineById.get(structure.builder);
    if (builder !== undefined && builder.slots.dozer?.task() === 'build') {
      if (this.is2050()) this.unstick(structure, builder, info);
      return;
    }
    this.clearStall(info);
    if (builder === undefined) ai.econ.queueDozer();
    const dozer = ai.econ.findDozer({ x: structure.pos.x, y: structure.pos.y });
    if (dozer === null) return;
    ai.issue({ type: 'resumeBuild', player: ai.player, objects: [dozer.id], target: structure.id });
  }

  /**
   * 2050 factions only: a builder at work on an unfinished structure with no ground route to it at all (a structure or a wreck sealed its approach, so the pathfinder's zones
   * keep it apart from every side of the structure) is carried to the structure's edge, as `buildStructureWithDozer` carries one that cannot walk to the site, and as EA's own
   * dozer teleport fires only when there is no path. The trigger is a fact the pathfinder holds, not a timing guess: a builder that is merely held up (by its own army, which yields to it,
   * or by a raid) has a route and waits. Two planner passes in a row must find no route, so a zone recount in between does not carry it.
   * A builder already at work on this structure is left alone, wherever it stands: its work position can lie well beyond the structure's edge (among other buildings).
   */
  private unstick(structure: ObjectView, builder: ObjectView, info: BuildEntry): void {
    const ai = this.ai;
    const reach = boundingCircleRadius(structure.template.geometry) + STALLED_NEAR;
    const dx = builder.pos.x - structure.pos.x;
    const dy = builder.pos.y - structure.pos.y;
    const away = dx * dx + dy * dy;
    if (away <= reach * reach || builder.slots.dozer?.atWork(structure.id) === true) { this.clearStall(info); return; } // at work, or waiting for the credits
    const edge = boundingCircleRadius(structure.template.geometry) + STALLED_NEAR / 2;
    const from = { x: builder.pos.x, y: builder.pos.y };
    for (const [ux, uy] of EDGE_DIRECTIONS) {
      if (ai.w.queries.reachable(from, { x: structure.pos.x + ux * edge, y: structure.pos.y + uy * edge }, ['ground'])) {
        info.noRoutePasses = undefined;
        // a route exists, but a builder that stands still short of the site is wedged (its own blocked units in the way, which cannot step aside either)
        const was = info.stallAt;
        if (was === undefined || (was.x - from.x) * (was.x - from.x) + (was.y - from.y) * (was.y - from.y) > STALLED_MOVE * STALLED_MOVE) { info.stallAt = from; info.stallPasses = 0; return; }
        info.stallPasses = (info.stallPasses ?? 0) + 1;
        if (info.stallPasses < STALLED_PASSES) return;
        this.carryBuilder(structure, builder, info, edge, dx, dy, away);
        return;
      }
    }
    info.stallAt = undefined;
    info.stallPasses = undefined;
    info.noRoutePasses = (info.noRoutePasses ?? 0) + 1;
    if (info.noRoutePasses < NO_ROUTE_PASSES) return;
    this.carryBuilder(structure, builder, info, edge, dx, dy, away);
  }

  private clearStall(info: BuildEntry): void {
    info.noRoutePasses = undefined;
    info.stallAt = undefined;
    info.stallPasses = undefined;
  }

  private carryBuilder(structure: ObjectView, builder: ObjectView, info: BuildEntry, edge: number, dx: number, dy: number, away: number): void {
    const ai = this.ai;
    // set down at the structure's edge on the builder's side, not on its footprint
    const d = Math.sqrt(away);
    ai.issue({ type: 'ai.teleport', player: ai.player, objects: [builder.id], to: { x: structure.pos.x + (dx / d) * edge, y: structure.pos.y + (dy / d) * edge } });
    ai.issue({ type: 'resumeBuild', player: ai.player, objects: [builder.id], target: structure.id });
    this.clearStall(info);
  }

  /**
   * `AIPlayer::buildStructureWithDozer`: a dozer, the money, no enemy on the spot, a legal spot (the list position, else the first legal one of a spiral search of up to 120
   * cells), a teleport when the dozer cannot walk there, then the `build` command. Returns where it was placed, or null.
   */
  private buildStructureWithDozer(plan: TemplateDef, info: BuildEntry): { ok: true; pos: Vec2 } | { ok: false; reason: 'noDozer' | 'notAllowed' | 'cannotAfford' | 'enemy' | 'noSpot' } {
    const ai = this.ai;
    const q = ai.w.queries;
    const dozer = ai.econ.findDozer(info.pos);
    if (dozer === null) return { ok: false, reason: 'noDozer' };
    const allowed = q.canStartBuild(dozer, plan);
    if (allowed === 'cannotAfford') return { ok: false, reason: 'cannotAfford' };
    if (allowed !== null) return { ok: false, reason: 'notAllowed' }; // roster, prerequisites or the button
    const angle = info.yaw;
    let pos: Vec2 = { x: info.pos.x, y: info.pos.y };
    const overlap = q.isLegalToBuild(dozer, plan.id, pos, angle, ['noEnemyOverlap']);
    const reSite = this.is2050() && (this.observeFootprint(info, overlap) || (info.unsafeSince !== undefined && this.ai.tick + 1 - info.unsafeSince >= UNSAFE_RESITE_AFTER));
    if (overlap !== 'ok' && !reSite) return { ok: false, reason: 'enemy' }; // no search or new retry delay while waiting
    const flags = ['clearPath', 'terrain', 'noOverlap'] as const;
    if (reSite || q.isLegalToBuild(dozer, plan.id, pos, angle, flags) !== 'ok' || this.shutsFactoryIn(plan, pos, angle)) {
      const found = this.spiral(dozer, plan, pos, angle, reSite);
      if (found === null) return { ok: false, reason: 'noSpot' };
      pos = found;
    }
    if (!q.reachable({ x: dozer.pos.x, y: dozer.pos.y }, pos, ['ground'])) {
      const to = this.is2050() && !plan.kinds.includes('defensiveWall') ? this.siteEdge(plan, dozer, pos) : { x: pos.x, y: pos.y };
      if (to !== null) ai.issue({ type: 'ai.teleport', player: ai.player, objects: [dozer.id], to });
    }
    ai.issue({ type: 'build', player: ai.player, objects: [dozer.id], template: plan.id, pos: { x: pos.x, y: pos.y }, yaw: angle });
    ai.emit({ type: 'aiBuildChosen', player: ai.player, template: plan.id, pos: { x: pos.x, y: pos.y } });
    return { ok: true, pos };
  }

  /**
   * 2050 factions only, for a site the dozer has no route to: never set it down on the site itself, where the finished structure walls it in for the rest of the game and nothing is
   * built again. A wreck on the spot (every rebuild of a destroyed structure) makes the middle unreachable while the ground round it is not: then null, and the dozer walks. With no
   * route to any side, a point just outside the footprint, on open ground, the dozer's side first.
   * Wall segments (`defensiveWall`) are not asked: one is a few units thick and shuts nothing in, so the dozer is carried onto the spot as EA does.
   */
  private siteEdge(plan: TemplateDef, dozer: ObjectView, pos: Vec2): Vec2 | null {
    const q = this.ai.w.queries;
    const from = { x: dozer.pos.x, y: dozer.pos.y };
    const edge = boundingCircleRadius(plan.geometry) + STALLED_NEAR / 2;
    const d = Math.sqrt((from.x - pos.x) * (from.x - pos.x) + (from.y - pos.y) * (from.y - pos.y)) || 1;
    const points = [[(from.x - pos.x) / d, (from.y - pos.y) / d] as const, ...EDGE_DIRECTIONS].map(([ux, uy]) => ({ x: pos.x + ux * edge, y: pos.y + uy * edge }));
    if (points.some((p) => q.reachable(from, p, ['ground']))) return null;
    // open ground: joined to at least one other side of the site (a point inside a neighbour's footprint is joined to none)
    return points.find((p) => points.some((o) => o !== p && q.reachable(p, o, ['ground']))) ?? points[0]!;
  }

  /**
   * +1, or -1 when the base is built turned half way round. `spiral` and `buildBySupplies` nudge a blocked spot by scanning from its -x/-y corner in world axes, which two
   * opposite starts of a point-symmetric map would walk to different spots; scanning the other way round at one of the two makes them the point mirror of each other.
   * Only under `RotateSkirmishBases` (the grid angles of two opposite starts differ by pi, and exactly one of the two is negative or pi); off, the scan is EA's.
   */
  private scanSign(): 1 | -1 {
    if (!this.ai.gd.rotateBases) return 1;
    const a = gridAngleOf(this.startPos, this.ai.w.map.fullExtent);
    return a < 0 || a === PI ? -1 : 1;
  }

  /** The skirmish AI's search for a legal spot around a blocked one: rings of growing size, every other cell, up to 120 cells out (AIPlayer.cpp:554-607). */
  private spiral(dozer: ObjectView, plan: TemplateDef, pos: Vec2, angle: number, requireSafe: boolean): Vec2 | null {
    const q = this.ai.w.queries;
    // the scan runs on offsets from `pos`; `s` is -1 at the one of two opposite starts that turned (see `scanSign`), which makes the walk its start-mirror
    const s = this.scanSign();
    const at = (x: number, y: number): Vec2 => ({ x: pos.x + s * (x - pos.x), y: pos.y + s * (y - pos.y) });
    const legal = (x: number, y: number): boolean => {
      const candidate = at(x, y);
      return (!requireSafe || this.isLocationSafe(candidate, plan)) && q.isLegalToBuild(dozer, plan.id, candidate, angle, ['clearPath', 'terrain', 'noOverlap']) === 'ok'
        && !this.shutsFactoryIn(plan, candidate, angle);
    };
    const limit = 120 * CELL;
    for (let posOffset = 0; posOffset < limit; posOffset += 2 * CELL) {
      posOffset += 2 * CELL;
      const offset = posOffset / 2;
      let yPos = pos.y - offset;
      for (let xPos = pos.x - offset; xPos <= pos.x + offset; xPos += CELL) {
        xPos += CELL;
        if (legal(xPos, yPos)) return at(xPos, yPos);
        if (legal(xPos, yPos + posOffset)) return at(xPos, yPos + posOffset);
      }
      const xPos = pos.x - offset;
      for (yPos = pos.y - offset; yPos <= pos.y + offset; yPos += CELL) {
        yPos += CELL;
        if (legal(xPos, yPos)) return at(xPos, yPos);
        if (legal(xPos + posOffset, yPos)) return at(xPos + posOffset, yPos);
      }
    }
    return null;
  }

  /** 2050 only (Zero Hour placement and hashes stay as they were): a building here would hold some factory's units at home. */
  private shutsFactoryIn(plan: TemplateDef, pos: Vec2, yaw: number): boolean {
    return this.is2050() && !this.ai.w.queries.keepsExitsOpen(this.ai.player, plan, pos, yaw);
  }

  /** `isLocationSafe`: no enemy (other than trucks and dozers) within the safe radius of the spot. */
  isLocationSafe(pos: Vec2, template: TemplateDef): boolean {
    const ai = this.ai;
    const radius = ai.gd.supplyCenterSafeRadius + boundingCircleRadius(template.geometry);
    const is2050 = this.is2050();
    const near = ai.w.queries.inRange({ x: pos.x, y: pos.y, z: 0 }, radius, 'boundingCircle2d', (o) =>
      isAlive(o) && ai.w.relationship(ai.player, o.owner) === 'enemies' && !isHarvesterTemplate(o.template) && !isDozerTemplate(o.template)
      // Smoke changes vision only; other inert or non-colliding effects can still be hazards.
      && !(is2050 && o.template.id === 'u2050.SmokeLineSegment'));
    return near.length === 0;
  }

  // ---- base defences -------------------------------------------------------------------------------------------------------------------------

  /** `SKIRMISH_BUILD_BASE_DEFENSE_FRONT` / `_FLANK`: the side's defence structure on the front or the flank. */
  buildBaseDefense(flank: boolean): void {
    const planned = this.ai.def.sideInfo.baseDefense;
    const template = this.ai.doctrine.has('composition') ? this.ai.doctrine.defenceChoice(planned) : planned; // doctrine: gated, off for every plan without the feature
    if (template !== null) this.buildDefenseStructure(template, flank);
  }

  /**
   * `buildAIBaseDefenseStructure`: place a structure on a circle round the base, towards the Center path (front) or alternately the Flank and Backdoor paths (flank), fanned
   * to the left and right of the first by four structure radii of arc each, up to a third of a half turn; the first legal spot becomes a priority build.
   */
  buildDefenseStructure(templateId: string, flank: boolean): void {
    const ai = this.ai;
    const template = ai.tpl(templateId);
    if (template === undefined) return;
    for (let guard = 0; guard < 256; guard++) {
      const label = flank ? ((this.curFlank & 1) !== 0 ? 'Flank' : 'Backdoor') + String(this.startIndex + 1) : 'Center' + String(this.startIndex + 1);
      let goal: Vec2 = { x: this.center.x, y: this.center.y };
      const way = closestOnPath(ai.w, label, goal);
      if (way !== undefined) {
        goal = { x: way.pos.x, y: way.pos.y };
      } else {
        if (flank) return;
        const c = ai.enemy.structureCenter(ai.enemy.current());
        if (c !== null) goal = c;
      }
      let ox = goal.x - this.center.x;
      let oy = goal.y - this.center.y;
      const len = Math.sqrt(ox * ox + oy * oy);
      if (len > 0) {
        ox /= len;
        oy /= len;
      }
      const defenseDistance = this.radius + ai.gd.baseDefenseExtraDistance;
      ox *= defenseDistance;
      oy *= defenseDistance;
      const structureRadius = boundingCircleRadius(template.geometry);
      const circumference = 2 * PI * defenseDistance;
      const angleOffset = 2 * PI * ((structureRadius * 4) / circumference);

      let angle: number;
      if (flank) {
        const selector = this.curFlank >> 1;
        if ((this.curFlank & 1) !== 0) {
          if ((selector & 1) !== 0) {
            this.leftFlankRight -= angleOffset;
            angle = this.leftFlankRight;
          } else {
            angle = this.leftFlankLeft;
            this.leftFlankLeft += angleOffset;
          }
        } else if ((selector & 1) !== 0) {
          this.rightFlankRight -= angleOffset;
          angle = this.rightFlankRight;
        } else {
          angle = this.rightFlankLeft;
          this.rightFlankLeft += angleOffset;
        }
      } else if ((this.curFront & 1) !== 0) {
        this.frontRight -= angleOffset;
        angle = this.frontRight;
      } else {
        angle = this.frontLeft;
        this.frontLeft += angleOffset;
      }
      if (angle > PI / 3) return;
      const s = sin(angle);
      const c = cos(angle);
      const build = { x: this.center.x + (ox * c - oy * s), y: this.center.y + (oy * c + ox * s) };
      const placeAngle = this.turnYaw(0);
      const canBuild = ai.w.queries.isLegalToBuild(null, template.id, build, placeAngle, ['terrain', 'noOverlap']) === 'ok';
      if (flank) this.curFlank++;
      else this.curFront++;
      if (canBuild) {
        this.addPriorityEntry(template.id, build, placeAngle);
        return;
      }
    }
  }

  /**
   * The build order's `walls` (2050 plans only): one wall segment as a priority build, on the first free spot beside the front defences and off the base's own approaches (`walls.ts`).
   * Asked `count` times, it lays `count` segments. Nothing is placed when no spot is left.
   */
  buildWallSegment(templateId: string): void {
    const template = this.ai.tpl(templateId);
    if (template === undefined) return;
    const taken = this.entries.filter((e) => e.template === templateId).map((e) => e.pos);
    const spot = wallSpot(this.ai, this.center, this.radius, this.startIndex, template, taken);
    if (spot !== null) this.addPriorityEntry(template.id, spot.pos, spot.yaw);
  }

  // ---- supply centres ---------------------------------------------------------------------------------------------------------------------------

  /** `findSupplyCenter`: the supply warehouse nearest the base with at least `minimumCash` left (halving the figure down to 100), not claimed by a supply centre of ours, not nearer the enemy. */
  findSupplyCenter(minimumCash: number): ObjectView | null {
    const ai = this.ai;
    const enemy = ai.enemy.current();
    const enemyCenter = enemy === null ? null : ai.enemy.structureCenter(enemy);
    const perBox = ai.w.gameData.valuePerSupplyBox;
    let cash = minimumCash;
    do {
      let best: ObjectView | null = null;
      let bestD = 0;
      for (const o of ai.w.objects()) {
        if (!isStructure(o) || !o.template.kinds.includes('supplySource') || !isAlive(o)) continue;
        const dock = o.slots.dock;
        if (dock?.kind !== 'supplyWarehouse') continue;
        const available = (dock.boxesStored?.() ?? 0) * perBox;
        if (available < cash) continue;
        if (ai.w.relationship(ai.player, o.owner) === 'enemies') continue;
        const near = SUPPLY_CENTER_CLOSE_DIST + boundingCircleRadius(o.geometry);
        const claimed = ai.tv.mine.some((m) => isSupplyCenterTemplate(m.template) && (m.pos.x - o.pos.x) * (m.pos.x - o.pos.x) + (m.pos.y - o.pos.y) * (m.pos.y - o.pos.y) <= near * near);
        if (claimed) continue;
        const dx = o.pos.x - this.center.x;
        const dy = o.pos.y - this.center.y;
        const d = dx * dx + dy * dy;
        if (enemyCenter !== null) {
          const ex = o.pos.x - enemyCenter.x;
          const ey = o.pos.y - enemyCenter.y;
          if (d * 0.4 > (ex * ex + ey * ey) * 0.6) continue; // closer to the enemy than to us: not worth expanding to
        }
        if (best === null || bestD > d) {
          best = o;
          bestD = d;
        }
      }
      if (best !== null) return best;
      cash = Math.trunc(cash / 2);
    } while (cash > 100);
    return null;
  }

  /** `isSupplySourceSafe` (the condition re-evaluates every two seconds). */
  supplySourceSafe(minSupplies: number): boolean {
    if (this.safeCache !== null && this.ai.tick < this.safeCache.tick + 2 * 30) return this.safeCache.value;
    const warehouse = this.findSupplyCenter(minSupplies);
    const value = warehouse === null ? true : this.isLocationSafe(warehouse.pos, warehouse.template);
    this.safeCache = { tick: this.ai.tick, value };
    return value;
  }

  /**
   * `buildBySupplies`: a priority build of `thingName` beside the best supply warehouse: a supply centre just in front of it towards the base, anything else (a defence)
   * towards the enemy; the spot is nudged to a legal one when blocked.
   */
  buildBySupplies(minimumCash: number, thingName: string): void {
    const ai = this.ai;
    const template = ai.tpl(thingName);
    if (template === undefined) return;
    let warehouse = this.findSupplyCenter(minimumCash);
    const isCentre = isSupplyCenterTemplate(template);
    if (!isCentre) {
      const current = this.curWarehouse === 0 ? undefined : ai.w.get(this.curWarehouse);
      if (current !== undefined && isAlive(current)) warehouse = current;
    }
    if (warehouse === null) return;
    let lx = warehouse.pos.x;
    let ly = warehouse.pos.y;
    let ox = lx - this.center.x;
    let oy = ly - this.center.y;
    let radius = 3 * CELL;
    if (!isCentre) {
      const enemy = ai.enemy.current();
      const c = enemy === null ? null : ai.enemy.structureCenter(enemy);
      if (c !== null) {
        ox = lx - c.x;
        oy = ly - c.y;
      }
      radius = boundingCircleRadius(warehouse.geometry);
    }
    const len = Math.sqrt(ox * ox + oy * oy);
    if (len > 0) {
      ox /= len;
      oy /= len;
    }
    lx -= ox * radius;
    ly -= oy * radius;
    const q = ai.w.queries;
    // the turned-round start builds facing the other way too: a building's exit lane and bib do not look the same in both directions
    const bx = lx;
    const by = ly;
    const sg = this.scanSign();
    const yaw = this.turnYaw(0);
    const legal = (x: number, y: number, flags: readonly ('terrain' | 'clearPath' | 'noOverlap')[]): boolean => q.isLegalToBuild(null, template.id, { x: bx + sg * (x - bx), y: by + sg * (y - by) }, yaw, flags) === 'ok';
    let at = { x: lx, y: ly };
    if (!legal(lx, ly, ['noOverlap'])) {
      let found = false;
      const all = ['clearPath', 'terrain', 'noOverlap'] as const;
      for (let posOffset = 0; posOffset < 2 * SUPPLY_CENTER_CLOSE_DIST && !found; posOffset += 2 * CELL) {
        const offset = posOffset / 2;
        const yPos = ly - offset;
        for (let xPos = lx - offset; xPos <= lx + offset && !found; xPos += CELL) {
          if (legal(xPos, yPos, all)) { at = { x: bx + sg * (xPos - bx), y: by + sg * (yPos - by) }; found = true; } else if (legal(xPos, yPos + posOffset, all)) { at = { x: bx + sg * (xPos - bx), y: by + sg * (yPos + posOffset - by) }; found = true; }
        }
        if (found) break;
        const xPos = lx - offset;
        for (let yy = ly - offset; yy <= ly + offset && !found; yy += CELL) {
          if (legal(xPos, yy, all)) { at = { x: bx + sg * (xPos - bx), y: by + sg * (yy - by) }; found = true; } else if (legal(xPos + posOffset, yy, all)) { at = { x: bx + sg * (xPos + posOffset - bx), y: by + sg * (yy - by) }; found = true; }
        }
      }
    }
    this.addPriorityEntry(thingName, at, yaw);
    this.curWarehouse = warehouse.id;
  }

  /**
   * `AIPlayer::buildSpecificBuildingNearestTeam` (AIPlayer.cpp:2077-2175; the GLA lists' `AI_PLAYER_BUILD_TYPE_NEAREST_TEAM`): from where the team is (the middle of its members), the
   * template's spot is that very place if it is legal. EA's `valid` flag is only set by the search for a nearby legal spot, which runs only when the place itself is not legal: a team
   * standing on open ground builds nothing, a team standing where the building would overlap something gets it built at the nearest legal spot ("wiggle it a little"). Ported as written.
   * The result is a priority build entry (EA `addToPriorityBuildList`), built by the next dozer or worker the planner finds.
   */
  buildNearestTeam(templateId: string, members: readonly ObjectView[]): void {
    const ai = this.ai;
    const template = ai.tpl(templateId);
    if (template === undefined || members.length === 0) return;
    let sumX = 0;
    let sumY = 0;
    for (const m of members) {
      sumX += m.pos.x;
      sumY += m.pos.y;
    }
    const lx = sumX / members.length;
    const ly = sumY / members.length;
    const q = ai.w.queries;
    // the scan walks from the corner of the search square the other way round at the turned start (see `scanSign`), and the building faces the way its start's base does
    const sg = this.scanSign();
    const yaw = this.turnYaw(0);
    const legal = (x: number, y: number, flags: readonly ('terrain' | 'clearPath' | 'noOverlap')[]): boolean => q.isLegalToBuild(null, template.id, { x: lx + sg * (x - lx), y: ly + sg * (y - ly) }, yaw, flags) === 'ok';
    if (legal(lx, ly, ['noOverlap'])) return; // EA: `valid` stays false
    const all = ['clearPath', 'terrain', 'noOverlap'] as const;
    let at: Vec2 | null = null;
    for (let posOffset = 0; posOffset < 2 * SUPPLY_CENTER_CLOSE_DIST && at === null; posOffset += 2 * CELL) {
      const offset = posOffset / 2;
      const yPos = ly - offset;
      for (let xPos = lx - offset; xPos <= lx + offset && at === null; xPos += CELL) {
        if (legal(xPos, yPos, all)) at = { x: lx + sg * (xPos - lx), y: ly + sg * (yPos - ly) };
        else if (legal(xPos, yPos + posOffset, all)) at = { x: lx + sg * (xPos - lx), y: ly + sg * (yPos + posOffset - ly) };
      }
      if (at !== null) break;
      const xPos = lx - offset;
      for (let yy = ly - offset; yy <= ly + offset && at === null; yy += CELL) {
        if (legal(xPos, yy, all)) at = { x: lx + sg * (xPos - lx), y: ly + sg * (yy - ly) };
        else if (legal(xPos + posOffset, yy, all)) at = { x: lx + sg * (xPos + posOffset - lx), y: ly + sg * (yy - ly) };
      }
    }
    if (at !== null) this.addPriorityEntry(templateId, at, yaw);
  }

  /** The harvester templates of the content, for the debug view. */
  harvesterTemplates(): string[] {
    return this.ai.w.content.templates.filter((t) => isHarvesterTemplate(t)).map((t) => t.id);
  }

  /** Waypoints of a labelled path (debug and tests). */
  path(label: string): readonly { x: number; y: number }[] {
    return pathWaypoints(this.ai.w, label).map((p) => ({ x: p.pos.x, y: p.pos.y }));
  }

  writeHash(h: HashWriter): void {
    h.i32(this.startIndex);
    hashVec(h, this.startPos);
    hashVec(h, this.center);
    h.f64(this.radius);
    h.bool(this.readyToBuild);
    h.i32(this.structureTimer);
    h.i32(this.buildDelay);
    h.i32(this.curFlank);
    h.i32(this.curFront);
    for (const a of [this.frontLeft, this.frontRight, this.leftFlankLeft, this.leftFlankRight, this.rightFlankLeft, this.rightFlankRight]) h.f64(a);
    h.u32(this.curWarehouse);
    h.i32(this.safeCache === null ? -1 : this.safeCache.tick);
    h.bool(this.safeCache?.value === true);
    h.u32(this.entries.length);
    for (const e of this.entries) {
      h.str(e.template);
      hashVec(h, e.pos);
      h.f64(e.yaw);
      h.i32(e.rebuilds);
      h.bool(e.automatic);
      h.bool(e.priority);
      h.u32(e.objectId);
      h.f64(e.timestamp);
      h.bool(e.underConstruction);
      h.bool(e.supply);
      h.i32(e.desiredGatherers);
      h.i32(e.currentGatherers);
      h.f64(e.pendingTick);
      hashVec(h, e.placed);
      h.f64(e.retryTick);
      if (e.viaHole !== undefined && e.viaHole !== 0) h.u32(e.viaHole);
      if (e.lost === true) h.bool(true);
      if (e.noRoutePasses !== undefined) h.u8(e.noRoutePasses);
      if ((e.stallPasses ?? 0) > 0 && e.stallAt !== undefined) { hashVec(h, e.stallAt); h.u8(e.stallPasses as number); } // only once a builder has stood still a pass: the first look at one walking is not state worth a hash
      if (e.footprintBlockedSince) h.u32(e.footprintBlockedSince);
      if (e.unsafeSince) h.u32(e.unsafeSince);
      if (e.saveUp === true) h.bool(true);
    }
    if ((this.savingUntil ?? 0) !== 0) { // `?? 0`: a controller restored from a save made before the hold has neither field
      h.i32(this.savingAmount);
      h.u32(this.savingUntil);
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BaseBuilder);
