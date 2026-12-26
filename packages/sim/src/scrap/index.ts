// Owner: 2050 (faction identity, docs/plans/2050-faction-identity.md section 4.3 and task FI-4). Scrap: Fray's signature rule. Spec: docs/components/scrap.md.
//
//   wreckOnDeath  on every destroyed vehicle and structure of the 2050 content: when the object dies it leaves a wreck, a neutral object of its own template (`config.wreck`) at the same place (on the ground below, for one shot out of the air).
//                 The wreck holds `scrapFraction` of the dead object's cost in scrap.
//   wreck         on the wreck object: a structure (so the pathfinder treats it as an obstacle and it blocks movement) with health. It is removed when its lifetime is up (`lifetimeSeconds` plus
//                 a share of `lifetimeSpanSeconds` the object's id picks, so a game replays), when its health falls below `breakFraction` of the maximum, and when its scrap is taken.
//   scrapGather   on the Tinker: `gatherScrap {objects, target}` walks it to the wreck, and within `reach` of the wreck's edge it takes `perSecond` scrap a second into its owner's scrap
//                 (`PlayerState.scrap`) and `moneyPerScrap` of it again as money. A computer player's idle gatherer takes the nearest wreck with scrap within `autoRadius` by itself.
//   (dock scrap)  an empty supply dock is a scrap source for a `scrapGather` that has `dockTake`/`dockSeconds`/`dockSeats` (the Tinker; docs/plans/2050-long-term-income.md section 3.3). The dock itself
//                 carries no component and no state, so no existing world hash moves; the Tinkers' own targets are the seats.
//   scrapKits     on a unit that takes kits: `fitKit {objects, kit}` spends the kit's price in scrap and gives the unit the kit's object upgrade, at once, where it stands, while it is within
//                 `fitRange` of a finished object of its owner's whose template is in `fitAt` (a Chop Shop or a War Rig; FI-5f).
//   (tow.ts, sweep.ts and cover.ts hold the FI-5f pieces: the Tinker's wreck tow, the War Rig's scrap sweep and the cover wrecks give infantry.)
//
// The seams are a death component (the `death.*` precedent), two new commands and one new player field. A Zero Hour ruleset registers none of it (parts/u2050.ts), so its objects leave no wreck and its
// hashes do not move. The arithmetic is + - * / and comparisons of squared distances.

import type { ScrapGatherConfig, ScrapKitsConfig, WreckConfig, WreckOnDeathConfig } from '@threat-command/packs/sim';
import type { Command, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { standHeight } from '../bridge/stand';
import { persistClasses } from '../persist/registry';
import { playerFactor } from '../player/factors';
import { moduleKey } from '../combat/slots';
import type { SupplyTruckImpl } from '../supply/truck';
import { boundingCircleRadius } from '../spatial/geometry';

export const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
/** How often a wreck and a gatherer look at their world, in ticks. */
const LOOK_TICKS = 15;
/** A computer player's gatherer leaves its own set-down wreck until this many seconds before it rots (decision 4 of the FI-5g architect design). */
export const WALL_KEEP_SECONDS = 30;

/** The wreck component of an object, or undefined. */
export function wreckOf(o: SimObject): WreckBody | undefined {
  return o.components.find((c): c is WreckBody => c.type === 'wreck');
}

/** A supply dock with no stock left, still standing: the scrap source of section 3.3 of the long-term income plan. */
export const isEmptyDock = (o: SimObject): boolean => o.slots.dock?.kind === 'supplyWarehouse' && !gone(o) && (o.slots.dock.boxesStored?.() ?? 0) === 0;

export class WreckBody implements Component {
  readonly type = 'wreck';
  /** Scrap left to take. A pile made with `startScrap` (Scrap Rain) starts with it; a wreck left by a death is filled by `wreckOnDeath`. */
  scrap = 0;
  /**
   * The id of the template that died here (`WreckOnDeath`), so the client can draw that unit's own burnt-out art instead of a generic heap. Null for a wreck made without one (an old
   * checkpoint, a scenario that places the wreck itself). It is logic state since FI-6c-10: Resurrect (resurrect.ts) rebuilds this template, so it is hashed (only while set) and saved with
   * the wreck, and the snapshot still sends it for the art.
   */
  deadTemplate: string | null = null;
  /** The player who owned it, so the wreck art wears the same colour the dying picture did (the wreck itself stays neutral). */
  deadOwner = 0;
  /** The tick the wreck rots away. A towed wreck keeps it (solar.io, 2026-11-12). */
  readonly expireTick: number;
  /** The Tinker that has the wreck hitched (tow.ts), or 0. */
  towedBy = 0;
  /**
   * The player whose Tinker set this wreck down (tow.ts `releaseWreck`), or 0. A computer player's gatherer leaves its own set-down wreck alone until the last
   * `WALL_KEEP_SECONDS` of its life, so a wall of wrecks stands (solar.io, 2026-11-12). Hashed and saved only while set.
   */
  setDownBy = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: WreckConfig, private readonly world: World) {
    const share = ((obj.id * 7919) % 1000) / 1000;
    this.scrap = cfg.startScrap ?? 0;
    this.expireTick = world.tick + Math.round((cfg.lifetimeSeconds + cfg.lifetimeSpanSeconds * share) * TICKS_PER_SECOND);
  }

  update(ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    const body = this.obj.slots.body;
    if (ctx.tick >= this.expireTick || (body !== undefined && body.health < body.maxHealth * this.cfg.breakFraction)) {
      this.world.destroy(this.obj.id);
      return SLEEP_FOREVER;
    }
    return LOOK_TICKS;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.scrap);
    h.f64(this.expireTick);
    if (typeof this.deadTemplate === 'string') h.str(this.deadTemplate);
    if (this.towedBy !== 0) h.f64(this.towedBy);
    if (this.setDownBy !== 0) h.i32(this.setDownBy);
  }
}

/**
 * Fray's scrap factors (docs/plans/2050-generals-fray-build.md section 1.2). The wreck loses `taken`; the stripping player banks `taken` times `scrap.yield` (and times `scrap.yield.air` when the wreck's
 * `deadTemplate` is an aircraft), rounded down, and `moneyPerScrap` of the banked amount is paid as salvage. Read for the stripping player, once per take. A player owning no such factor takes the
 * old path with no float operation, so Zero Hour and every existing 2050 hash are unchanged. Returns the banked amount.
 */
export function bankScrap(world: World, owner: number, taken: number, body: WreckBody, moneyPerScrap: number): number {
  let banked = taken;
  let factor = playerFactor(world, owner, 'scrap.yield');
  if (body.deadTemplate !== null && world.content.template(body.deadTemplate)?.kinds.includes('aircraft') === true) factor *= playerFactor(world, owner, 'scrap.yield.air');
  if (factor !== 1) banked = Math.floor(taken * factor);
  const player = world.players[owner];
  if (player !== undefined) player.scrap = (player.scrap ?? 0) + banked;
  const money = Math.floor(banked * moneyPerScrap); // salvage for money: the wreck of any faction pays
  if (money > 0) world.services.economy.deposit(owner, money, 'salvage');
  return banked;
}

export class WreckOnDeath implements Component {
  readonly type = 'wreckOnDeath';

  constructor(readonly key: string, private readonly cfg: WreckOnDeathConfig) {}

  onDie(c: Ctx, _info: DeathInfo): void {
    const o = c.self;
    if (hasStatus(o.status, 'underConstruction') || o.containedBy !== null) return;
    if (c.world.content.template(this.cfg.wreck) === undefined) return;
    // A machine shot out of the air falls: its wreck lies on the ground, not at the height it flew at.
    const z = hasStatus(o.status, 'airborneTarget') ? standHeight(c.world.services.terrain, o.pos.x, o.pos.y, o.pathLayer) : o.pos.z;
    const wreck = c.world.create(this.cfg.wreck, 0, { x: o.pos.x, y: o.pos.y, z }, o.yaw);
    const body = wreckOf(wreck);
    if (body !== undefined) {
      body.scrap = Math.floor(o.template.cost.money * this.cfg.scrapFraction);
      body.deadTemplate = o.template.id;
      body.deadOwner = o.owner;
    }
  }

  writeHash(_h: HashWriter): void {}
}

export class ScrapGather implements Component {
  readonly type = 'scrapGather';
  /** The wreck being worked, or null. */
  target: ObjectId | null = null;
  /** The point the unit was sent to, to tell its own walk from another order. */
  private approach: Vec2 = { x: 0, y: 0 };
  /** The tick scrap was last taken. */
  private lastTake = -1;
  /** Hundredths of a money not yet paid for dock scrap (a dock gives 5 scrap a second, which is 2.5 money). Hashed only while not 0. */
  private carry = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ScrapGatherConfig, private readonly world: World) {}

  /** Orders the unit to the wreck, or to an empty supply dock with a free seat. False when `target` is neither. */
  order(target: ObjectId): boolean {
    const w = this.world.get(target);
    const body = w === undefined ? undefined : wreckOf(w);
    if (w === undefined || gone(w) || gone(this.obj)) return false;
    if (body === undefined && !(this.dockSeats() > 0 && isEmptyDock(w) && this.otherWorkers(w.id).length < this.dockSeats())) return false;
    this.target = target;
    this.lastTake = -1;
    this.walkTo(w);
    this.world.wake(this.obj, this);
    return true;
  }

  private walkTo(w: SimObject): void {
    const dx = this.obj.pos.x - w.pos.x;
    const dy = this.obj.pos.y - w.pos.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const stand = boundingCircleRadius(w.geometry) + boundingCircleRadius(this.obj.geometry) + this.cfg.reach * 0.5;
    let ux = len > 0 ? dx / len : 1;
    let uy = len > 0 ? dy / len : 0;
    // The gatherers of one dock stand on different sides of it (a quarter turn apart, by seat), so the second is not stopped by the first.
    const seat = wreckOf(w) === undefined ? this.otherWorkers(w.id).filter((g) => g.obj.id < this.obj.id).length : 0;
    for (let i = 0; i < seat % 4; i++) { const t = ux; ux = -uy; uy = t; }
    this.approach = { x: w.pos.x + ux * stand, y: w.pos.y + uy * stand };
    const ai = this.obj.slots.ai;
    ai?.clearQueue?.();
    ai?.moveTo(this.approach);
  }

  /** The owner's own set-down wall wreck, left standing until its last `WALL_KEEP_SECONDS`. */
  private keptAsWall(b: WreckBody): boolean {
    return b.setDownBy === this.obj.owner && b.expireTick - this.world.tick > WALL_KEEP_SECONDS * TICKS_PER_SECOND;
  }

  /** The nearest wreck with scrap within the automatic radius, that the owner's own Tinkers did not set down as a wall (until its last `WALL_KEEP_SECONDS`). */
  private nearest(): SimObject | undefined {
    const near = this.world.services.partition.inRange({ x: this.obj.pos.x, y: this.obj.pos.y, z: 0 }, this.cfg.autoRadius, 'center2d', (o) => {
      const b = wreckOf(o);
      if (b === undefined || b.scrap <= 0 || gone(o)) return false;
      return !this.keptAsWall(b);
    });
    let best: SimObject | undefined;
    let bestD = Number.POSITIVE_INFINITY;
    for (const o of near) {
      const dx = o.pos.x - this.obj.pos.x;
      const dy = o.pos.y - this.obj.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== undefined && o.id < best.id)) { best = o; bestD = d; }
    }
    return best;
  }

  update(ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    const ai = this.obj.slots.ai;
    if (this.target === null) {
      if (ai === undefined || !ai.isIdle()) return LOOK_TICKS * 2;
      // A computer player's idle gatherer takes the nearest wreck; any player's idle gatherer, with no stocked dock in its reach, works the nearest empty dock.
      const w = this.world.players[this.obj.owner]?.type === 'computer' ? this.nearest() : undefined;
      const pick = w ?? this.nearestEmptyDock();
      if (pick === undefined) return LOOK_TICKS * 2;
      this.order(pick.id);
      return LOOK_TICKS;
    }
    const w = this.world.get(this.target);
    if (w !== undefined && wreckOf(w) === undefined) return this.updateDock(ctx, w);
    const body = w === undefined ? undefined : wreckOf(w);
    if (w === undefined || body === undefined || gone(w) || body.scrap <= 0) { this.target = null; return LOOK_TICKS; }
    // A wreck on a hitch, or one the owner's Tinkers set down as a wall, is not for this gatherer even if it was picked before (FI-6c-4: at the walk speed the tow really has, the race was lost).
    if (body.towedBy !== 0 || this.keptAsWall(body)) { this.target = null; return LOOK_TICKS; }
    const dx = w.pos.x - this.obj.pos.x;
    const dy = w.pos.y - this.obj.pos.y;
    const gap = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) - boundingCircleRadius(this.obj.geometry);
    if (gap <= this.cfg.reach) {
      const goal = ai?.goal();
      if (goal !== undefined && goal.kind !== 'idle') {
        if (goal.kind === 'move' && goal.to.x === this.approach.x && goal.to.y === this.approach.y) ai?.stop();
        else { this.target = null; return LOOK_TICKS; } // another order
      }
      if (this.lastTake < 0 || ctx.tick - this.lastTake >= TICKS_PER_SECOND) {
        this.lastTake = ctx.tick;
        const strip = playerFactor(this.world, this.obj.owner, 'scrap.strip'); // Strip Crews: perSecond x factor
        const take = Math.min(body.scrap, strip === 1 ? this.cfg.perSecond : Math.floor(this.cfg.perSecond * strip));
        body.scrap -= take;
        bankScrap(this.world, this.obj.owner, take, body, this.cfg.moneyPerScrap);
        if (body.scrap <= 0) { this.world.destroy(w.id); this.target = null; }
      }
      return LOOK_TICKS;
    }
    const goal = ai?.goal();
    if (goal === undefined || goal.kind === 'idle') this.walkTo(w);
    else if (!(goal.kind === 'move' && goal.to.x === this.approach.x && goal.to.y === this.approach.y)) this.target = null; // another order
    return LOOK_TICKS;
  }

  /** How many of these a dock seats, 0 when this object does not work docks (its config has no `dockTake`). */
  private dockSeats(): number {
    return this.cfg.dockTake !== undefined && this.cfg.dockSeconds !== undefined ? this.cfg.dockSeats ?? 0 : 0;
  }

  /** The gatherers other than this one that have the dock as their target (they hold its seats; the dock itself keeps no state). */
  private otherWorkers(dock: ObjectId): ScrapGather[] {
    const out: ScrapGather[] = [];
    for (const o of this.world.objects()) {
      if (o.id === this.obj.id || gone(o)) continue;
      const g = o.components.find((c): c is ScrapGather => c.type === 'scrapGather');
      if (g !== undefined && g.target === dock) out.push(g);
    }
    return out;
  }

  /**
   * The nearest empty supply dock with a free seat, within the unit's own supply reach, when the unit works docks, carries no boxes and no dock with stock stands within that reach (a stocked
   * dock is the harvester's work, not this). Ties go to the lower id. The two Tinkers of a dock are told apart by the targets they hold, so the dock needs no state.
   */
  private nearestEmptyDock(): SimObject | undefined {
    const seats = this.dockSeats();
    const truck = this.obj.slots.supplyTruck as SupplyTruckImpl | undefined;
    if (seats <= 0 || truck === undefined || truck.boxes() > 0) return undefined;
    const reach = truck.unscaledWarehouseScanDistance(); // not the AI's doubled reach: that covers a small map and hides a spent home dock
    if (!(reach > 0)) return undefined;
    const docks = this.world.services.partition.inRange({ x: this.obj.pos.x, y: this.obj.pos.y, z: 0 }, reach, 'center2d', (o) => o.slots.dock?.kind === 'supplyWarehouse' && !gone(o));
    const empty: SimObject[] = [];
    for (const o of docks) {
      if ((o.slots.dock?.boxesStored?.() ?? 0) > 0) {
        if (this.world.relationship(this.obj.owner, o.owner) !== 'enemies') return undefined;
        continue;
      }
      empty.push(o);
    }
    if (empty.length === 0) return undefined;
    const held = new Map<ObjectId, number>();
    for (const o of this.world.objects()) {
      if (o.id === this.obj.id || gone(o)) continue;
      const g = o.components.find((c): c is ScrapGather => c.type === 'scrapGather');
      if (g?.target != null) held.set(g.target, (held.get(g.target) ?? 0) + 1);
    }
    let best: SimObject | undefined;
    let bestD = Number.POSITIVE_INFINITY;
    for (const o of empty) {
      if ((held.get(o.id) ?? 0) >= seats) continue;
      const dx = o.pos.x - this.obj.pos.x;
      const dy = o.pos.y - this.obj.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== undefined && o.id < best.id)) { best = o; bestD = d; }
    }
    return best;
  }

  /**
   * The dock path of `update`: walk to the empty dock, then take `dockTake` scrap every `dockSeconds` seconds. The money for it is `moneyPerScrap` of the scrap, in hundredths, with the rest carried
   * to the next take, so two Tinkers taking 5 scrap every 2 seconds (5 a second) are paid 2.5 money a second.
   */
  private updateDock(ctx: UpdateContext, w: SimObject): Sleep {
    const ai = this.obj.slots.ai;
    // The dock is gone, or still holds stock (it cannot be refilled, but a scenario may set its boxes).
    if (this.dockSeats() <= 0 || !isEmptyDock(w)) { this.target = null; return LOOK_TICKS; }
    const dx = w.pos.x - this.obj.pos.x;
    const dy = w.pos.y - this.obj.pos.y;
    const gap = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) - boundingCircleRadius(this.obj.geometry);
    if (gap <= this.cfg.reach) {
      const goal = ai?.goal();
      if (goal !== undefined && goal.kind !== 'idle') {
        if (goal.kind === 'move' && goal.to.x === this.approach.x && goal.to.y === this.approach.y) ai?.stop();
        else { this.target = null; return LOOK_TICKS; } // another order
      }
      if (this.lastTake < 0 || ctx.tick - this.lastTake >= (this.cfg.dockSeconds ?? 1) * TICKS_PER_SECOND) {
        this.lastTake = ctx.tick;
        const take = this.cfg.dockTake ?? 0;
        const player = this.world.players[this.obj.owner];
        if (player !== undefined) player.scrap = (player.scrap ?? 0) + take;
        this.carry += take * Math.round(this.cfg.moneyPerScrap * 100);
        const money = Math.floor(this.carry / 100);
        this.carry -= money * 100;
        if (money > 0) this.world.services.economy.deposit(this.obj.owner, money, 'salvage');
      }
      return LOOK_TICKS;
    }
    const goal = ai?.goal();
    if (goal === undefined || goal.kind === 'idle') this.walkTo(w);
    else if (!(goal.kind === 'move' && goal.to.x === this.approach.x && goal.to.y === this.approach.y)) this.target = null; // another order
    return LOOK_TICKS;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.target ?? -1);
    h.f64(this.lastTake);
    if (this.carry !== 0) h.f64(this.carry);
  }
}

export class ScrapKits implements Component {
  readonly type = 'scrapKits';

  constructor(readonly key: string, private readonly cfg: ScrapKitsConfig) {}

  /** The price of the kit this object takes, or undefined. */
  priceOf(kit: string, factor = 1): number | undefined {
    const base = this.cfg.kits.find((k) => k.upgrade === kit)?.scrap;
    return base === undefined || factor === 1 ? base : Math.round(base * factor); // `kit.cost`: whole scrap
  }

  /** True when `obj` stands within `fitRange` (to the edge) of a finished object of its owner's that fits kits. */
  fitsHere(world: World, obj: SimObject): boolean {
    const near = world.services.partition.inRange({ x: obj.pos.x, y: obj.pos.y, z: 0 }, this.cfg.fitRange, 'boundingCircle2d', (o) => o.owner === obj.owner && o.id !== obj.id && !gone(o) && this.cfg.fitAt.includes(o.template.id));
    return near.length > 0;
  }

  writeHash(_h: HashWriter): void {}
}

const wreckFactory: ComponentFactory = {
  type: 'wreck',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new WreckBody(moduleKey(obj, ctx, 'wreck'), obj, config as WreckConfig, ctx.world),
};
const wreckOnDeathFactory: ComponentFactory = {
  type: 'wreckOnDeath',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new WreckOnDeath(moduleKey(obj, ctx, 'wreckOnDeath'), config as WreckOnDeathConfig),
};
const scrapGatherFactory: ComponentFactory = {
  type: 'scrapGather',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new ScrapGather(moduleKey(obj, ctx, 'scrapGather'), obj, config as ScrapGatherConfig, ctx.world),
};
const scrapKitsFactory: ComponentFactory = {
  type: 'scrapKits',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new ScrapKits(moduleKey(obj, ctx, 'scrapKits'), config as ScrapKitsConfig),
};

export const scrapFactories: readonly ComponentFactory[] = [wreckFactory, wreckOnDeathFactory, scrapGatherFactory, scrapKitsFactory];

/**
 * `fitKit`: for each object that takes the kit and has not got it, spends the price in scrap (the owner's, while it has enough) and gives the object the kit's upgrade. In ascending object id, so
 * a game replays; an object the owner cannot pay for, or that already has the kit, is left alone.
 */
export function fitKits(world: World, command: Extract<Command, { type: 'fitKit' }>): void {
  const player = world.players[command.player];
  if (player === undefined) return;
  for (const id of [...command.objects].sort((a, b) => a - b)) {
    const obj = world.get(id);
    if (obj === undefined || gone(obj) || obj.owner !== command.player || obj.upgrades.has(command.kit)) continue;
    const kits = obj.components.find((c): c is ScrapKits => c.type === 'scrapKits');
    const price = kits?.priceOf(command.kit, playerFactor(world, command.player, 'kit.cost'));
    if (price === undefined || (player.scrap ?? 0) < price) continue;
    if (kits !== undefined && !kits.fitsHere(world, obj)) { world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [id], reason: 'invalidTarget' }); continue; }
    player.scrap = (player.scrap ?? 0) - price;
    world.giveObjectUpgrade(obj, command.kit);
  }
}

/** `gatherScrap`: each object with `scrapGather` goes to the wreck. */
export function gatherScrapOrders(world: World, command: Extract<Command, { type: 'gatherScrap' }>): void {
  for (const id of [...command.objects].sort((a, b) => a - b)) {
    const obj = world.get(id);
    const g = obj === undefined ? undefined : obj.components.find((c): c is ScrapGather => c.type === 'scrapGather');
    g?.order(command.target);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The wreck's scrap and expiry, and the gatherer's target, approach point and last take, are their own state and are saved.
persistClasses(WreckBody, WreckOnDeath, ScrapGather, ScrapKits);
