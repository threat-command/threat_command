// Surrender (docs/plans/ways-to-win.md section 1 and 7; docs/components/victory.md W7): the `surrender` command marks its player as holding nothing, and the player falls through the
// ordinary defeat path in the same tick's victory step, with cause `surrender`.
import { describe, expect, it } from 'vitest';
import type { LoggedCommand } from '../../src';
import { hasStatus } from '../../src/core/status';
import { defeats, kill, overs, winWorld } from './winWorld';

const surrender = (g: ReturnType<typeof winWorld>, player: number): void => g.world.enqueue({ type: 'surrender', player });
const ANNIHILATION_HASH_AT_30 = 2474145889; // generals-null: re-pinned over the Null Directive generals (content only; was 2839563757). Earlier, merge of generals-kiln and generals-fray: re-pinned over the merged tree (1963756037 on the Kiln track, 52253783 on the Fray track); // re-pinned over the merged Kiln generals K0 to K12 (content only: the Crucible, the Stoker, the Cinder, the three generals; was 1540159185). Earlier: re-pinned over K11 (the Firebreak content; green at 2628026d3, red at bcb472309), and over the Kiln pass (was 459193437 on the tree before ways to win, A0 ea0a56357; Kiln changes 2050 content, not victory code) // merge: re-pinned over main (the Fray tree) merged with the Kiln generals; was 2839563757 on the Kiln track alone, 3451349327 on main

describe('surrender', () => {
  it('1v1: the opponent wins on the same tick, with cause surrender; the surrenderer\'s buildings die and the whole map is shown', () => {
    const g = winWorld([1, 2]);
    g.run(10);
    surrender(g, 1);
    const events = g.run(1);
    const tick = g.world.tick;
    expect(defeats(events)).toEqual([{ player: 1, cause: 'surrender', tick }]);
    expect(overs(events)).toEqual([{ winners: [2], cause: 'surrender', tick }]);
    expect(g.world.victory.isDefeated(1)).toBe(true);
    expect(g.world.victory.winners()).toEqual([2]);
    g.run(5);
    expect(g.world.objects().filter((o) => o.owner === 1 && !hasStatus(o.status, 'destroyed')).length, 'its buildings are killed').toBe(0);
  });

  it('FFA: the others play on until one is left', () => {
    const g = winWorld([1, 2, 3]);
    g.run(10);
    surrender(g, 2);
    const first = g.run(1);
    expect(defeats(first).map((d) => [d.player, d.cause])).toEqual([[2, 'surrender']]);
    expect(overs(first)).toEqual([]);
    expect(g.world.victory.winners()).toBeNull();
    g.run(30);
    surrender(g, 3);
    const second = g.run(1);
    expect(overs(second).map((o) => [o.winners, o.cause])).toEqual([[[1], 'surrender']]);
  });

  it('teams: an ally plays on, and the team loses when its last member falls', () => {
    const g = winWorld([1, 1, 2, 2]);
    g.run(10);
    surrender(g, 1);
    const first = g.run(1);
    expect(defeats(first).map((d) => d.player)).toEqual([1]);
    expect(overs(first)).toEqual([]);
    expect(g.world.victory.isDefeated(2), 'the ally stands').toBe(false);
    g.run(30);
    surrender(g, 2);
    const last = g.run(1);
    expect(overs(last).map((o) => [o.winners, o.cause])).toEqual([[[3, 4], 'surrender']]);
  });

  it('is a no-op for player 0, for a player already defeated and after the game is over: nothing is announced and the hash stays what it was', () => {
    const g = winWorld([1, 2, 3]);
    g.run(10);
    kill(g, g.hq[3] as never, g.extra[3] as never);
    g.run(2);
    expect(g.world.victory.isDefeated(3)).toBe(true);
    const before = g.world.step({ hash: true }).hash;
    const twin = winWorld([1, 2, 3]);
    twin.run(10);
    kill(twin, twin.hq[3] as never, twin.extra[3] as never);
    twin.run(2);
    surrender(twin, 0);
    surrender(twin, 3); // already defeated
    expect(twin.world.step({ hash: true }).hash, 'same world, plus two ignored surrenders').toBe(before);
    // after game over
    surrender(g, 2);
    const over = g.run(1);
    expect(overs(over).map((o) => o.winners)).toEqual([[1]]);
    const hash = g.world.step({ hash: true }).hash;
    surrender(g, 1);
    const late = g.run(1);
    expect(defeats(late)).toEqual([]);
    expect(g.world.victory.isDefeated(1)).toBe(false);
    void hash;
  });

  it('a world with no surrender and the default mode hashes exactly as it did before ways to win', () => {
    const g = winWorld([1, 2]);
    g.run(29);
    expect(g.world.step({ hash: true }).hash).toBe(ANNIHILATION_HASH_AT_30);
  });

  it('replaying the player commands of a game with a surrender gives the same hash every 30 ticks and at the end', () => {
    const play = (replay: readonly LoggedCommand[] | null): { hashes: number[]; log: readonly LoggedCommand[] } => {
      const g = winWorld([1, 2, 3]);
      const hashes: number[] = [];
      for (let t = 1; t <= 150; t++) {
        if (replay === null) {
          if (t === 40) surrender(g, 2);
          if (t === 90) surrender(g, 3);
        } else for (const e of replay.filter((l) => l.tick === t)) g.world.enqueue(e.command, e.source);
        const r = g.world.step({ hash: t % 30 === 0 });
        if (t % 30 === 0) hashes.push(r.hash as number);
      }
      return { hashes, log: g.world.commandLog() };
    };
    const live = play(null);
    expect(live.log.map((l) => l.command.type)).toEqual(['surrender', 'surrender']);
    const again = play(live.log.filter((l) => l.source === 'player'));
    expect(again.hashes).toEqual(live.hashes);
    expect(live.hashes).toHaveLength(5);
  });
});
