// Owner: 2050 (FI-6b-2, docs/components/hold-to-claim.md). Hold-to-claim: the Kiln Levy's capture. Two parts:
//
//   - the claims service (`ClaimBoard`, one per game, held on the combat runtime like the override ledger): one record for each neutral structure that is being claimed, `{ building, player, by,
//     progress, ... }`. Every `scan` ticks (a multiple of the tick, so a checkpoint cannot move the beat) each claim looks at who stands there: own claimers that are still (inside the structure or
//     within `standRange` of its edge, or stopped a little short of that: `STOPPED_SHORT`) add `scan` ticks of progress (times `crewsFactor` once the owner holds the Claim Crews upgrade); enemy infantry within `contestRange` of the edge, or the
//     claimers of another player, pause it; with no claimer present it drains by `scan`. At `goal` ticks the structure is the claimer's for good (`World.changeOwner`, reason `capture`; a garrison
//     that empties no longer gives it back). One record per structure, and nothing is saved or hashed while the board is empty, so a world that never claims hashes as before.
//   - the `holdToClaim` component (the Levy's power): a special power with an object target. Its verdict (`targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI
//     alike) takes a finished, visible structure that is neutral to the owner, is not `immuneToCapture` (a town building) and is not claimed by another player. The press opens the record (or, for a structure the owner is claiming already, only sends the Levy there) and sends the Levy in (a structure that takes a garrison) or
//     to a point just off its edge; the claim runs from the board, so any own Levy standing there counts, not only the one that was sent.
//
// A claim opened by a Levy that never gets there (it dies, or is given another order) is closed at the next scan; one that has been reached drains away when its claimers leave.
// No random draw: the board is kept in ascending structure id and every other scan runs in the world's ascending id order; distances are compared squared (one Math.sqrt places the stand point).

import { CELL_SIZE } from '../path/grid';
import type { HoldToClaimConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PlayerIndex, PowerSlot, PowerTarget, SimObject, Sleep, Vec2, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { garrisonOf } from '../contain/garrison';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { objectiveConfigOf } from '../objectives/hostility';
import { sweepAllAuras } from './aura';
import { clearForNewOwner } from './override';
import { NOT_A_BUILDING } from '../specialAbility/captureTarget';
import { moduleKey } from './slots';

interface Claim {
  building: ObjectId;
  /** The claimer: the owner of the Levy that was sent. */
  player: PlayerIndex;
  /** The Levy that was sent. */
  by: ObjectId;
  /** Where it was sent (a point just off the edge), or null when it was sent inside. */
  stand: Vec2 | null;
  /** Ticks of progress. */
  progress: number;
  /** Ticks of progress that finish the claim. */
  goal: number;
  /** Ticks between looks, and the progress one look adds (or takes away). */
  scan: number;
  standRange: number;
  contestRange: number;
  crewsUpgrade: string;
  crewsFactor: number;
  /** A claimer has been there: from then on the claim lives on its progress, not on the Levy that was sent. */
  arrived: boolean;
}

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'sold');

/** The bounding circle of an object, so a range is measured from its edge. */
function reach(o: SimObject): number {
  const g = o.geometry;
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

function sq2(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** The owner a structure has when nobody is inside it: a garrison gives it to its first occupant meanwhile. */
function baseOwner(b: SimObject): PlayerIndex {
  return garrisonOf(b)?.baseOwner() ?? b.owner;
}

/** The hold-to-claim component of an object, or undefined. */
export function holdToClaimOf(o: SimObject): HoldToClaimBody | undefined {
  return o.components.find((c): c is HoldToClaimBody => c.type === 'holdToClaim');
}

/**
 * How far past `standRange` a claimer may have come to rest and still stand there: two path cells. A Levy whose move has ended as close as the pathfinder can get it counts, and the pathfinder can stop
 * it short of the reach when something else blocks the cells beside the structure (a rock crusher under Redcut's solar towers left it 70 to 83 from the centre, against a reach of 67).
 */
const STOPPED_SHORT = 2 * CELL_SIZE;

/** Whether the object is going somewhere (an order, or a push). */
function moving(o: SimObject): boolean {
  const goal = o.slots.ai?.goal().kind;
  if (goal === 'move' || goal === 'attackMove' || goal === 'guardPosition' || goal === 'guardObject') return true;
  const loco = o.slots.locomotion?.state();
  return loco === 'moving' || loco === 'waitingForPath';
}

export class ClaimBoard {
  /** Ascending by structure id. */
  private records: Claim[] = [];

  get size(): number {
    return this.records.length;
  }

  /** Whether `building` is being claimed. */
  has(building: ObjectId): boolean {
    return this.records.some((r) => r.building === building);
  }

  /** The state of the claim on `building`, if there is one (read only: tests, the client's ring). */
  of(building: ObjectId): { readonly player: PlayerIndex; readonly progress: number; readonly goal: number; readonly arrived: boolean } | undefined {
    return this.records.find((r) => r.building === building);
  }

  /** Whether the garrison of `building` takes `rider` in though the structure is neutral to it: the rider's owner has the claim on it open and the rider is a claimer. */
  admits(building: ObjectId, rider: SimObject): boolean {
    const r = this.records.find((x) => x.building === building);
    return r !== undefined && r.player === rider.owner && holdToClaimOf(rider) !== undefined;
  }

  add(claim: Claim): void {
    let i = this.records.length;
    while (i > 0 && (this.records[i - 1] as Claim).building > claim.building) i--;
    this.records.splice(i, 0, claim);
  }

  /** The combat step (scheduler step 6): every claim whose beat this is looks at its structure. */
  step(world: World): void {
    const due = this.records.filter((r) => world.tick % r.scan === 0);
    if (due.length === 0) return;
    const closed = new Set<Claim>();
    for (const r of due) if (!look(world, r)) closed.add(r);
    if (closed.size > 0) this.records = this.records.filter((r) => !closed.has(r));
  }

  writeHash(h: HashWriter): void {
    if (this.records.length === 0) return;
    h.u32(this.records.length);
    for (const r of this.records) {
      h.u32(r.building);
      h.u8(r.player);
      h.u32(r.by);
      h.bool(r.stand !== null);
      if (r.stand !== null) {
        h.f64(r.stand.x);
        h.f64(r.stand.y);
      }
      h.u32(r.progress);
      h.u32(r.goal);
      h.u32(r.scan);
      h.f64(r.standRange);
      h.f64(r.contestRange);
      h.str(r.crewsUpgrade);
      h.f64(r.crewsFactor);
      h.bool(r.arrived);
    }
  }
}

/** The claims of the world's combat service, or undefined when the world has a stand-in combat service without a board. */
export function claimsOf(world: World): ClaimBoard | undefined {
  return (world.services.combat as { runtime?: { claims?: ClaimBoard } }).runtime?.claims;
}

/** Whether `b` can be claimed by `player` now: a finished structure that is neutral to them (the base owner counts, not the garrison's). */
function claimable(world: World, b: SimObject, player: PlayerIndex, excludeKinds: readonly string[]): boolean {
  if (gone(b) || hasStatus(b.status, 'underConstruction') || b.constructionPercent !== -1) return false;
  const kinds = b.template.kinds;
  if (!kinds.includes('structure')) return false;
  for (const k of excludeKinds) if (kinds.includes(k)) return false;
  if (NOT_A_BUILDING.some((k) => kinds.includes(k))) return false; // scenery and resources are never claimed
  if (kinds.includes('immuneToCapture')) return false; // a 2050 town building is taken only by entering it (as `captureAllowed` refuses it), never held for good
  return claimableFrom(world, b, player);
}

/** Whether `player` stands in the right relation to the base owner: neutral to it, or an enemy of it when the structure is `capturable` (an objective that another player holds). */
function claimableFrom(world: World, b: SimObject, player: PlayerIndex): boolean {
  const base = baseOwner(b);
  if (base === player) return false;
  const rel = world.relationship(player, base);
  return rel === 'neutral' || (rel === 'enemies' && b.template.kinds.includes('capturable'));
}

/** One look at a claim. Returns false when the claim is over (finished or lapsed) and its record goes. */
function look(world: World, c: Claim): boolean {
  const b = world.get(c.building);
  if (b === undefined || gone(b) || hasStatus(b.status, 'underConstruction')) return false;
  if (!claimableFrom(world, b, c.player)) return false; // someone took it some other way
  const edge = reach(b);
  const stand2 = (edge + c.standRange) * (edge + c.standRange);
  const stopped2 = (edge + c.standRange + STOPPED_SHORT) * (edge + c.standRange + STOPPED_SHORT);
  const contest2 = (edge + c.contestRange) * (edge + c.contestRange);
  let present = false;
  let contested = false;
  for (const o of world.objects()) {
    if (o === b || gone(o)) continue;
    const here = o.containedBy === b.id;
    if (o.containedBy !== null && !here) continue; // inside something else: not at this structure
    const d2 = sq2(o.pos, b.pos);
    if (holdToClaimOf(o) !== undefined && (here || d2 <= stand2 || (d2 <= stopped2 && !moving(o)))) {
      if (o.owner === c.player) {
        if (here || !moving(o)) present = true;
      } else if (world.relationship(c.player, o.owner) !== 'allies') {
        contested = true; // another player's claimer
      }
    }
    if (o.template.kinds.includes('infantry') && o.owner !== c.player && world.relationship(c.player, o.owner) === 'enemies' && (here || d2 <= contest2)) contested = true;
  }
  if (present) {
    c.arrived = true;
    if (!contested) {
      const crews = world.players[c.player]?.upgrades.has(c.crewsUpgrade) === true;
      c.progress += c.scan * (crews ? c.crewsFactor : 1);
    }
  } else if (c.arrived) {
    c.progress = Math.max(0, c.progress - c.scan);
    if (c.progress === 0) {
      if (!handOver(world, c, b, stand2)) return false; // nobody came back and the claim has drained away
      c.arrived = false; // the first one there fell and others sent with it are still walking: the claim waits for them
    }
  } else if (!heading(world, c, b) && !handOver(world, c, b, stand2)) {
    return false; // the Levy that was sent is dead or was given another order, and none sent with it is still on the way
  }
  if (c.progress < c.goal) return true;
  settle(world, c, b);
  return false;
}

/** Levies sent together share one claim, which names the first of them. When that one is lost (on the way, or after reaching the building ahead of the rest), the claim passes to another of the owner's claimers still walking to the building. */
function handOver(world: World, c: Claim, b: SimObject, stand2: number): boolean {
  for (const o of world.objects()) {
    if (o.id === c.by || o.owner !== c.player || gone(o) || o.containedBy !== null || holdToClaimOf(o) === undefined) continue;
    const goal = o.slots.ai?.goal();
    if (goal?.kind !== 'move' || sq2(goal.to, b.pos) > stand2) continue;
    c.by = o.id;
    c.stand = { x: goal.to.x, y: goal.to.y };
    return true;
  }
  return false;
}

/** Whether the Levy that was sent is still on its way to the structure (or inside it). */
function heading(world: World, c: Claim, b: SimObject): boolean {
  const lv = world.get(c.by);
  if (lv === undefined || gone(lv) || lv.owner !== c.player) return false;
  if (lv.containedBy === b.id) return true;
  if (lv.containedBy !== null) return false;
  const ai = lv.slots.ai;
  if (ai === undefined) return false;
  if (c.stand === null) {
    if (ai.stateName() === 'behaviour.enter') return true;
    const edge = reach(b) + c.standRange;
    return sq2(lv.pos, b.pos) <= edge * edge; // it was already beside the structure: it is there, not on its way
  }
  const goal = ai.goal();
  return goal.kind === 'move' && goal.to.x === c.stand.x && goal.to.y === c.stand.y;
}

/** The structure is the claimer's for good: it changes hands (reason `capture`), foreign occupants are put out, and a garrison that empties no longer gives it back. */
function settle(world: World, c: Claim, b: SimObject): void {
  clearForNewOwner(b, c.player, world);
  if (b.owner !== c.player) world.changeOwner(b, c.player, 'capture');
  garrisonOf(b)?.settleOwner(c.player);
  sweepAllAuras(world);
}

export class HoldToClaimBody implements Component, SpecialPowerUpdate {
  readonly type = 'holdToClaim';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: HoldToClaimConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The verdict the sim, the control bar and the AI share for this power's object target: null when `target` may be claimed now. */
  targetVerdict(_power: string, target: PowerTarget): 'invalidTarget' | null {
    const { world, obj, cfg } = this;
    if (gone(obj) || obj.containedBy !== null || hasStatus(obj.status, 'underConstruction') || target.obj === undefined) return 'invalidTarget';
    const t = world.get(target.obj);
    if (t === undefined || !claimable(world, t, obj.owner, cfg.excludeKinds)) return 'invalidTarget';
    if (!world.vision.isVisible(obj.owner, t)) return 'invalidTarget';
    const board = claimsOf(world);
    if (board === undefined) return 'invalidTarget';
    const open = board.of(t.id);
    if (open !== undefined && open.player !== obj.owner) return 'invalidTarget'; // one claim per structure: another player's order is refused (an own Levy may join it)
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const t = world.get(target.obj as ObjectId) as SimObject;
    const board = claimsOf(world) as ClaimBoard;
    const ai = obj.slots.ai;
    // the record first: while it is open the garrison takes the claimer in, though the structure is neutral to it
    const claim: Claim = {
      building: t.id, player: obj.owner, by: obj.id, stand: null, progress: 0, goal: Math.round((objectiveConfigOf(t.template)?.claimSeconds ?? cfg.seconds) * TICKS_PER_SECOND), scan: cfg.scanTicks,
      standRange: cfg.standRange, contestRange: cfg.contestRange, crewsUpgrade: cfg.crewsUpgrade, crewsFactor: cfg.crewsFactor, arrived: false,
    };
    const opened = !board.has(t.id);
    if (opened) board.add(claim);
    const contain = t.slots.contain;
    if (garrisonOf(t) !== undefined && contain !== undefined && contain.used() < contain.capacity() && contain.canContain(obj)) {
      ai?.enter(t.id, 'player');
    } else {
      const stand = this.standPoint(t);
      if (opened) claim.stand = stand;
      if (stand !== null) ai?.moveTo(stand);
      else if (moving(obj)) ai?.stop(); // already beside it: stand still (a Levy that is standing is left alone)
    }
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  /** A point just off the structure's edge on the Levy's side, or null when the Levy is within reach of the edge already. */
  private standPoint(t: SimObject): Vec2 | null {
    const dx = this.obj.pos.x - t.pos.x;
    const dy = this.obj.pos.y - t.pos.y;
    const edge = reach(t);
    const d2 = dx * dx + dy * dy;
    if (d2 <= (edge + this.cfg.standRange) * (edge + this.cfg.standRange)) return null;
    const len = Math.sqrt(d2);
    const k = (edge + this.cfg.standRange / 3) / len;
    return { x: t.pos.x + dx * k, y: t.pos.y + dy * k };
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* the claim runs on the board: its other claimers carry on, and it lapses when none is left */ }

  writeHash(_h: HashWriter): void { /* stateless: the board is the combat runtime's */ }
}

export const holdToClaimFactory: ComponentFactory = {
  type: 'holdToClaim',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new HoldToClaimBody(moduleKey(obj, ctx, 'holdToClaim'), obj, config as HoldToClaimConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const holdToClaimFactories: readonly ComponentFactory[] = [holdToClaimFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The board's records are its own state and are saved; the component holds none.
persistClasses(ClaimBoard, HoldToClaimBody);
