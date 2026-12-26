// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): the particle cap: the oldest particles of the lowest priority go first (ParticleSys.cpp:1715), honouring the preset's minimum priorities; mutation A-3.
// Filled by WP-A. EA keeps one creation-ordered list per priority (`ParticleSystemManager::addParticle`) and, when a new particle would pass `MaxParticleCount`, deletes the head of the lowest non-empty
// list below the new particle's own priority (`removeOldestParticles`, :3201). If it cannot make room the new particle is not created. `PriorityQueues` is that structure; `evictOver` is the same rule as a
// pure function over a list of live particles.
import { PARTICLE_PRIORITIES } from '@threat-command/packs';
import type { ParticlePriorityV0 } from '@threat-command/packs';

/** The priority as EA's index (`ParticlePriorityType`): 0 is `none`, `weaponExplosion` is the lowest real one (1), `alwaysRender` the highest. */
export const priorityIndex = (p: ParticlePriorityV0): number => PARTICLE_PRIORITIES.indexOf(p);
export const PRIORITY_COUNT = PARTICLE_PRIORITIES.length;

export interface CapEntry { priority: ParticlePriorityV0; bornTick: number; id: number }

/** A node of a creation-ordered list: the particle itself implements it. */
export interface Queued { qPrev: Queued | null; qNext: Queued | null; qList: number; dead: boolean }

/** One doubly linked creation-order list per priority. */
export class PriorityQueues {
  private readonly head: (Queued | null)[] = Array.from({ length: PRIORITY_COUNT }, () => null);
  private readonly tail: (Queued | null)[] = Array.from({ length: PRIORITY_COUNT }, () => null);
  count = 0;

  push(p: Queued, priority: number): void {
    p.qList = priority;
    p.qNext = null;
    p.qPrev = this.tail[priority] ?? null;
    if (p.qPrev !== null) p.qPrev.qNext = p; else this.head[priority] = p;
    this.tail[priority] = p;
    this.count++;
  }

  remove(p: Queued): void {
    const l = p.qList;
    if (l < 0) return;
    if (p.qPrev !== null) p.qPrev.qNext = p.qNext; else this.head[l] = p.qNext;
    if (p.qNext !== null) p.qNext.qPrev = p.qPrev; else this.tail[l] = p.qPrev;
    p.qPrev = p.qNext = null;
    p.qList = -1;
    this.count--;
  }

  /**
   * `removeOldestParticles(count, priorityCap)`: removes up to `count` particles, each time the oldest of the lowest priority below `priorityCap` (an index; a particle of the cap's priority or above is
   * never removed). Returns how many were removed; the removed particles are passed to `onRemove` (they are marked `dead`).
   */
  removeOldest(count: number, priorityCap: number, onRemove: (p: Queued) => void): number {
    let removed = 0;
    while (removed < count && this.count > 0) {
      let victim: Queued | null = null;
      for (let i = 1; i < priorityCap && i < PRIORITY_COUNT; i++) {
        const h = this.head[i];
        if (h !== null && h !== undefined) { victim = h; break; }
      }
      if (victim === null) break;
      this.remove(victim);
      victim.dead = true;
      onRemove(victim);
      removed++;
    }
    return removed;
  }
}

/**
 * The ids to remove so that at most `max` of `live` remain: lowest priority first, and within a priority the oldest (`bornTick`, then the lower id) first. The newest particle of the highest
 * priority is the last to go.
 */
export function evictOver(live: readonly CapEntry[], max: number): number[] {
  const excess = live.length - max;
  if (excess <= 0) return [];
  const q = new PriorityQueues();
  type Node = Queued & { id: number };
  const ordered = live.map((e) => ({ e, i: priorityIndex(e.priority) })).sort((a, b) => a.e.bornTick - b.e.bornTick || a.e.id - b.e.id);
  for (const { e, i } of ordered) q.push({ qPrev: null, qNext: null, qList: -1, dead: false, id: e.id } as Node, i);
  const out: number[] = [];
  q.removeOldest(excess, PRIORITY_COUNT, (p) => out.push((p as Node).id));
  return out;
}
