// Surrender in a campaign mission (docs/components/victory.md W7): the person's surrender always loses the mission, also where the ordinary defeat cannot decide it, because the
// person never owned a building (The Line) or no enemy ever did (Boot).
import { describe, expect, it } from 'vitest';
import type { MissionDoc } from '@threat-command/packs/sim';
import type { DamageInfo } from '../../src';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const DAMAGE: DamageInfo = { source: null, sourcePlayer: 0, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null };

const doc = (over: Partial<MissionDoc> = {}): MissionDoc => missionDoc({
  units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Levy', count: 1 }] }],
  objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
  ...over,
});

/** The mission after a second of play, without the hubs of `gone`: those slots never owned a building that counts. */
function played(gone: readonly number[]): MissionWorld {
  const g = missionWorld(doc());
  for (const p of gone) g.world.kill(g.hubs[p]!.id, { damage: DAMAGE, killer: null });
  g.run(30);
  expect(g.ofType('gameOver')).toEqual([]);
  return g;
}

describe('surrender in a mission', () => {
  for (const [name, gone] of [['the person has units and no building', [1]], ['no enemy has a building', [2]], ['nobody has a building', [1, 2]]] as const) {
    it(`${name}: the mission is lost`, () => {
      const g = played(gone);
      g.world.enqueue({ type: 'surrender', player: 1 }, 'player');
      const events = g.run(1);
      const over = events.filter((e) => e.type === 'gameOver');
      expect(over).toHaveLength(1);
      expect(over[0]).toMatchObject({ cause: 'mission' });
      expect(g.world.victory.winners()).not.toContain(1);
      expect(g.world.missionState?.ended).toBe('lose');
    });
  }

  it('another player\'s surrender does not end it', () => {
    const g = played([1]);
    g.world.enqueue({ type: 'surrender', player: 2 }, 'ai');
    g.run(30);
    expect(g.ofType('gameOver')).toEqual([]);
    expect(g.world.missionState?.ended).toBeNull();
  });

  it('with buildings on both sides it stays the ordinary defeat', () => {
    const g = played([]);
    g.world.enqueue({ type: 'surrender', player: 1 }, 'player');
    const events = g.run(1);
    expect(events.filter((e) => e.type === 'playerDefeated')).toMatchObject([{ player: 1, cause: 'surrender' }]);
  });
});
