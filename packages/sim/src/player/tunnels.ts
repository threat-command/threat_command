// The per-player tunnel network (GLA milestone phase 0, decision G-D2). REAL code, ported from EA `TunnelTracker` (`Common/RTS/TunnelTracker.cpp`): ONE shared contain list and
// ONE capacity for all of a player's tunnels, the cave-in when the last tunnel goes, the "entered by" re-pointing when another does, and the healing. The `container.tunnel`
// module (WP-B, contain/tunnel.ts) is a thin contain that delegates here. Spec: docs/components/tunnels.md (vectors a test reads: tests/player/tunnels.test.ts).
//
// Hash neutrality: the tracker writes NOTHING to the state hash while it has no tunnel and no passenger, so a world without tunnels (every USA and China game) hashes as before.

import type { HashWriter, ObjectId, PlayerIndex, PlayerTunnels, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { withState } from '../persist/registry';

/** `gameData.maxTunnelCapacity` when the compiled data has none (EA `GameData.ini` `MaxTunnelCapacity`, stock 10). */
export const DEFAULT_MAX_TUNNEL_CAPACITY = 10;

/** Marker byte that starts the tracker's hash block (it is only written while the tracker is non-empty). */
const HASH_MARKER = 0x7c;

export function createPlayerTunnels(player: PlayerIndex): PlayerTunnels {
  const st = {
    world: null as World | null,
    tunnels: [] as ObjectId[],
    contained: [] as ObjectId[],
    since: new Map<ObjectId, number>(),
  };

  const w = (): World => {
    if (st.world === null) throw new Error(`tunnel network of player ${player} used before bind(world)`);
    return st.world;
  };

  return withState({
    tunnelIds: () => st.tunnels,
    contained: () => st.contained,
    containedSince: (id) => st.since.get(id),
    capacity: () => w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY,
    used: () => st.contained.length,

    isValidContainerFor(obj: SimObject, checkCapacity: boolean): boolean {
      // "Dustin wants ALL units to be able to use tunnels ... except aircraft" (TunnelTracker.cpp:158)
      if (obj.template.kinds.includes('aircraft')) return false;
      if (!checkCapacity) return true;
      return st.contained.length < (w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY);
    },

    add(obj: SimObject, tick: number): boolean {
      if (st.since.has(obj.id)) return false;
      st.contained.push(obj.id);
      st.since.set(obj.id, tick);
      return true;
    },

    remove(id: ObjectId): void {
      const at = st.contained.indexOf(id);
      if (at < 0) return;
      st.contained.splice(at, 1);
      st.since.delete(id);
    },

    onCreated(tunnel: SimObject): void {
      st.tunnels.push(tunnel.id);
    },

    onDestroyed(tunnel: SimObject): void {
      const at = st.tunnels.indexOf(tunnel.id);
      if (at < 0) return;
      st.tunnels.splice(at, 1);
      const world_ = w();
      if (st.tunnels.length === 0) {
        // the last tunnel: everyone inside dies, no death sequence, no killer (EA `destroyObject`: `onRemovedFrom` then `TheGameLogic->destroyObject`)
        const killed = st.contained.slice();
        st.contained.length = 0;
        st.since.clear();
        for (const id of killed) {
          const obj = world_.get(id);
          if (obj === undefined) continue;
          obj.containedBy = null;
          world_.destroy(id);
        }
        if (killed.length > 0) world_.emit({ type: 'caveIn', player, killed });
        return;
      }
      // another tunnel stands: nobody inside may remember the dead one as the tunnel they entered (EA `obj->onContainedBy(validTunnel)`)
      const valid = st.tunnels[0] as ObjectId;
      for (const id of st.contained) {
        const obj = world_.get(id);
        if (obj !== undefined && obj.containedBy === tunnel.id) obj.containedBy = valid;
      }
    },

    heal(framesForFullHeal: number): void {
      const world_ = w();
      const now = world_.tick;
      for (const id of st.contained) {
        const obj = world_.get(id);
        const body = obj?.slots.body;
        if (obj === undefined || body === undefined || hasStatus(obj.status, 'destroyed')) continue;
        const entered = st.since.get(id) ?? now;
        // "if we've been in here long enough ... set our health to max", else "a sliver of health as if it were at 0 health and would be fully healed at framesForFullHeal"
        if (now - entered >= framesForFullHeal) body.heal(body.maxHealth, undefined);
        else if (framesForFullHeal > 0) body.heal(body.maxHealth / framesForFullHeal, undefined);
      }
    },

    bind(to: World): void {
      st.world = to;
    },

    writeHash(h: HashWriter): void {
      if (st.tunnels.length === 0 && st.contained.length === 0) return;
      h.u8(HASH_MARKER);
      h.u8(player);
      h.u32(st.tunnels.length);
      for (const id of st.tunnels) h.u32(id);
      h.u32(st.contained.length);
      for (const id of st.contained) {
        h.u32(id);
        h.f64(st.since.get(id) ?? 0);
      }
    },
  }, st);
}
