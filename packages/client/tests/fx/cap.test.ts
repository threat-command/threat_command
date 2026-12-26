// The particle cap (ParticleSys.cpp:1715 and removeOldestParticles, :3201): over `MaxParticleCount` the lowest priority goes first and within it the oldest.
import { describe, expect, it } from 'vitest';
import { PriorityQueues, evictOver } from '../../src/fx/cap';
import type { CapEntry } from '../../src/fx/cap';
import type { Queued } from '../../src/fx/cap';

const e = (id: number, priority: CapEntry['priority'], bornTick: number): CapEntry => ({ id, priority, bornTick });

describe('evictOver', () => {
  const live: CapEntry[] = [
    e(1, 'critical', 1), e(2, 'weaponExplosion', 5), e(3, 'weaponExplosion', 2), e(4, 'deathExplosion', 0), e(5, 'weaponExplosion', 9), e(6, 'dustTrail', 3),
  ];

  it('keeps everything while the live count is within the cap', () => {
    expect(evictOver(live, 6)).toEqual([]);
    expect(evictOver(live, 10)).toEqual([]);
  });

  it('removes the lowest priority first, and within a priority the oldest (A-3 removes the newest)', () => {
    // priority order: weaponExplosion < dustTrail < deathExplosion < critical; weaponExplosion ids by age: 3 (tick 2), 2 (tick 5), 5 (tick 9)
    expect(evictOver(live, 5)).toEqual([3]);
    expect(evictOver(live, 4)).toEqual([3, 2]);
    expect(evictOver(live, 3)).toEqual([3, 2, 5]);
    // then the next priority up: dustTrail (id 6), then deathExplosion (id 4)
    expect(evictOver(live, 2)).toEqual([3, 2, 5, 6]);
    expect(evictOver(live, 1)).toEqual([3, 2, 5, 6, 4]);
  });

  it('breaks an age tie by the lower id', () => {
    expect(evictOver([e(9, 'constant', 4), e(7, 'constant', 4), e(8, 'constant', 4)], 2)).toEqual([7]);
  });
});

describe('PriorityQueues.removeOldest', () => {
  function node(): Queued { return { qPrev: null, qNext: null, qList: -1, dead: false }; }

  it('never removes a particle of the new particle\'s priority or above', () => {
    const q = new PriorityQueues();
    const low = node(); const mid = node(); const high = node();
    q.push(low, 1); q.push(mid, 5); q.push(high, 9);
    const removed: Queued[] = [];
    // a new particle of priority index 5 may only displace those below 5
    expect(q.removeOldest(3, 5, (p) => removed.push(p))).toBe(1);
    expect(removed).toEqual([low]);
    expect(q.count).toBe(2);
    expect(low.dead).toBe(true);
  });

  it('removes in creation order inside one priority', () => {
    const q = new PriorityQueues();
    const a = node(); const b = node(); const c = node();
    q.push(a, 2); q.push(b, 2); q.push(c, 2);
    q.remove(b);
    const out: Queued[] = [];
    q.removeOldest(2, 14, (p) => out.push(p));
    expect(out).toEqual([a, c]);
  });
});
