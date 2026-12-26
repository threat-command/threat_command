// The skirmish AI and broken bridges (Milestone 3b; docs/components/bridges.md, "The AI"). Ports of `AISkirmishPlayer::checkBridges` (AISkirmishPlayer.cpp:718), `AIPlayer::repairStructure`
// (AIPlayer.cpp:2278) and `AIPlayer::updateBridgeRepair` (AIPlayer.cpp:2320).
//
//   - Before a team follows an approach path, `checkBridges` walks the path from the team's position: at the first waypoint the team cannot reach on the ground, if a destroyed bridge joins
//     the team's land to that waypoint's land (`Pathfinder.findBrokenBridge`), the bridge goes on the repair queue (two entries at most) and the order is still given.
//   - Once a second `update` takes the front of the queue: it sends the nearest idle dozer to repair the bridge (`repair` command), asks for a dozer to be trained when there is none, waits while the
//     dozer works, and when the bridge is whole again drops it from the queue and sends the dozer home to the base centre (or where it started).

import type { ObjectId, ObjectView, Surface, Vec2 } from '../contracts';
import type { HashWriter } from '../contracts';
import { pathfinderOf } from '../construction/queries';
import type { AiPlayer } from './player';
import { persistClasses } from '../persist/registry';

/** `MAX_STRUCTURES_TO_REPAIR`. */
const MAX_QUEUE = 2;
const TICKS_PER_SECOND = 30;

export class BridgeRepair {
  private queue: ObjectId[] = [];
  private timer = 0;
  private dozerIsRepairing = false;
  private dozerQueued = false;
  private dozerOrigin: Vec2 = { x: 0, y: 0 };

  constructor(private readonly ai: AiPlayer) {}

  /** The bridge objects waiting for repair, front first. */
  pending(): readonly ObjectId[] {
    return this.queue;
  }

  /** `AIPlayer::repairStructure`: queue a damaged bridge (or other structure) once. */
  repairStructure(id: ObjectId): void {
    const o = this.ai.w.get(id);
    if (o === undefined) return;
    const body = o.slots.body;
    if (body === undefined || body.damageState() === 'pristine') return; // not noticeably damaged: not worth a dozer
    if (this.queue.includes(id) || this.queue.length >= MAX_QUEUE) return;
    this.queue.push(id);
  }

  /**
   * `AISkirmishPlayer::checkBridges`: walks `way` (the path's waypoints from the team's nearest one on) from `unit`'s position; the first waypoint that cannot be reached on the ground and
   * has a broken bridge joining it is queued for repair. True when a repair was queued.
   */
  checkBridges(unit: ObjectView, way: readonly Vec2[]): boolean {
    const pf = pathfinderOf(this.ai.w as never);
    if (pf === undefined || pf === null) return false;
    const surfaces: readonly Surface[] = unit.layer === 'air' ? ['air'] : ['ground'];
    for (const p of way) {
      if (pf.reachable(unit.pos, p, surfaces)) continue;
      const bridge = pf.findBrokenBridge(unit.pos, p, surfaces);
      if (bridge !== 0) {
        this.repairStructure(bridge);
        return true;
      }
    }
    return false;
  }

  /** `AIPlayer::updateBridgeRepair`: once a second, drive the repair at the front of the queue. */
  update(): void {
    if (this.queue.length === 0) return;
    this.timer--;
    if (this.timer > 0) return;
    this.timer = TICKS_PER_SECOND;
    let bridge: ObjectView | undefined;
    while (bridge === undefined && this.queue.length > 0) {
      bridge = this.ai.w.get(this.queue[0] as ObjectId);
      if (bridge === undefined) this.queue.shift();
    }
    if (bridge === undefined) return;
    const econ = this.ai.econ;
    let dozer: ObjectView | undefined;
    if (econ.repairDozer === 0) {
      this.dozerIsRepairing = false;
      if (this.dozerQueued && econ.findDozer(bridge.pos) === null) return; // waiting for the one that was asked for
      const found = econ.findDozer(bridge.pos);
      if (found !== null) {
        this.dozerQueued = false;
        econ.repairDozer = found.id;
        this.dozerOrigin = { x: found.pos.x, y: found.pos.y };
        this.ai.issue({ type: 'repair', player: this.ai.player, objects: [found.id], target: bridge.id });
        this.dozerIsRepairing = true;
        return;
      }
      econ.queueDozer();
      this.dozerQueued = true;
      return;
    }
    dozer = this.ai.w.get(econ.repairDozer);
    if (dozer === undefined || dozer.slots.dozer === undefined) {
      econ.repairDozer = 0; // it got killed: find another next time
      this.timer = 0;
      return;
    }
    if (this.dozerIsRepairing) {
      if (dozer.slots.dozer.task() === 'none') {
        // should be done: the bridge is whole again, or the repair was dropped
        if (bridge.slots.body?.damageState() === 'pristine') {
          this.queue.shift();
          this.dozerIsRepairing = false;
          const next = this.queue.length === 0 ? undefined : this.ai.w.get(this.queue[0] as ObjectId);
          if (next !== undefined) bridge = next;
          if (this.queue.length === 0) {
            const home = this.ai.base.center.x === 0 && this.ai.base.center.y === 0 ? this.dozerOrigin : this.ai.base.center;
            this.ai.issue({ type: 'move', player: this.ai.player, objects: [dozer.id], to: { x: home.x, y: home.y } });
            econ.repairDozer = 0;
            return;
          }
        }
      } else {
        return; // working on the bridge
      }
    }
    this.ai.issue({ type: 'repair', player: this.ai.player, objects: [dozer.id], target: bridge.id });
    this.dozerIsRepairing = true;
  }

  /** Hashed only while a repair is in play, so a game with no broken bridge hashes as before. */
  writeHash(h: HashWriter): void {
    if (this.queue.length === 0 && !this.dozerIsRepairing && !this.dozerQueued) return;
    h.u8(0xb8);
    h.u32(this.queue.length);
    for (const id of this.queue) h.u32(id);
    h.i32(this.timer);
    h.bool(this.dozerIsRepairing);
    h.bool(this.dozerQueued);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BridgeRepair);
