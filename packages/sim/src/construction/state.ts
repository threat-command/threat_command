// Mutable construction state that belongs to the world rather than to one object: the sell list (EA `BuildAssistant::m_sellList`)
// and the sole healing benefactors (EA `Object::m_soleHealingBenefactorID`). It is hashed by the build assistant service.

import type { HashWriter, ObjectId, World } from '../contracts';

export interface SellEntry {
  id: ObjectId;
  /** Tick the sale began on. */
  sellTick: number;
}

export interface Benefactor {
  source: ObjectId;
  /** Last tick the benefactor's claim holds (`m_soleHealingBenefactorExpirationFrame`). */
  until: number;
}

export interface ConstructionState {
  /** Newest first, as EA pushes sales to the front of its list. */
  sellList: SellEntry[];
  /** Per healed object. */
  benefactors: Map<ObjectId, Benefactor>;
  /** Structures whose footprint is in the pathfinding grid (`construction/footprints.ts`). Not hashed: it follows from the objects. */
  footprints: Set<ObjectId>;
}

/** Save/load stage 2: per-world state (`World.persistent`). */
export function constructionState(world: World): ConstructionState {
  return world.persistent<ConstructionState>('construction.state', () => ({ sellList: [], benefactors: new Map(), footprints: new Set() }));
}

/** EA `Object::getSoleHealingBenefactor`: the claimant while its claim has not expired, else 0. */
export function soleBenefactor(world: World, target: ObjectId): ObjectId {
  const b = constructionState(world).benefactors.get(target);
  if (b === undefined || world.tick > b.until) return 0;
  return b.source;
}

/**
 * EA `Object::attemptHealingFromSoleBenefactor`: heals only when nobody else holds the claim; renews the claim for `duration`
 * ticks. Returns false (and does not heal) when another source holds it.
 */
export function attemptHealingFromSoleBenefactor(world: World, target: ObjectId, amount: number, source: ObjectId, duration: number): boolean {
  const st = constructionState(world);
  const b = st.benefactors.get(target);
  if (b !== undefined && !(world.tick > b.until) && b.source !== source) return false;
  st.benefactors.set(target, { source, until: world.tick + duration });
  world.get(target)?.slots.body?.heal(amount, source);
  return true;
}

export function writeConstructionHash(world: World, h: HashWriter): void {
  const st = constructionState(world);
  if (st.sellList.length === 0 && st.benefactors.size === 0) return; // nothing to say: worlds without sales or repairs hash as before
  h.u32(st.sellList.length);
  for (const e of st.sellList) {
    h.u32(e.id);
    h.u32(e.sellTick);
  }
  const ids = [...st.benefactors.keys()].sort((a, b) => a - b);
  h.u32(ids.length);
  for (const id of ids) {
    const b = st.benefactors.get(id) as Benefactor;
    h.u32(id);
    h.u32(b.source);
    h.u32(b.until);
  }
}
