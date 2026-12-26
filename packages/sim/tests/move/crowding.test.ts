// Two ways 2050 AI units stayed stuck crowding each other for the rest of a match (Ironvale, hard, seed 7; docs/decisions.md "2050 crowding").
// Both are fixed layouts on the real 2050 rules; the idle units are given an attack order on a building in range, so they stay put when asked to step aside.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

/** A wall of Depots down x=300 with a gap 44 wide at y 278..322. */
function gate(w: ReturnType<typeof u2050World>): void {
  for (const y of [240, 164, 88, 12, 360, 436, 512, 588]) w.make('u2050.Depot', 1, 300, y);
}

describe('2050 crowding', () => {
  it('a unit yielding to a leader held still by a unit ahead is not pinned at speed 0 behind it', () => {
    const w = u2050World(1, undefined, 1200);
    gate(w);
    const sabre = w.make('u2050.Sabre', 1, 300, 300); // in the gap, firing: it does not step aside
    const target = w.make('u2050.Depot', 2, 400, 120);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [sabre.id], target: target.id });
    const leader = w.make('u2050.Warden', 1, 262, 300); // wants through the gap, held behind the Sabre
    w.world.enqueue({ type: 'move', player: 1, objects: [leader.id], to: { x: 340, y: 300 } });
    w.run(300);
    // a follower with more path left, inside the yield radius of the held leader, going the other way
    const follower = w.make('u2050.Warden', 1, 250, 290);
    w.world.enqueue({ type: 'move', player: 1, objects: [follower.id], to: { x: 60, y: 520 } });
    w.run(400);
    expect(leader.pos.x).toBeLessThan(290); // the leader is still held (the premise)
    expect(Math.hypot(follower.pos.x - 60, follower.pos.y - 520)).toBeLessThan(10);
  });

  it('a walker between two idle allies a little under two bodies apart squeezes through instead of jittering for good', () => {
    const w = u2050World(1, undefined, 1200);
    gate(w);
    const target = w.make('u2050.Depot', 2, 400, 210);
    const a = w.make('u2050.Warden', 1, 300, 287);
    const b = w.make('u2050.Warden', 1, 300, 313);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [a.id, b.id], target: target.id });
    const walker = w.make('u2050.Warden', 1, 200, 300);
    w.world.enqueue({ type: 'move', player: 1, objects: [walker.id], to: { x: 500, y: 300 } });
    w.run(600);
    expect(a.pos.x).toBe(300); // the idle pair did not move (the premise)
    expect(b.pos.x).toBe(300);
    expect(Math.hypot(walker.pos.x - 500, walker.pos.y - 300)).toBeLessThan(10);
  });
});
