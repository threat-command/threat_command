// A Wave Hive waits at home, loaded, until its wave is sent. The wait must not count as standing stuck on the new route: a stuck member reads as idle, and the sequence's next step would
// replace the launch order before the Hive had left.
import { describe, expect, it } from 'vitest';
import { AiPlayer } from '../../src/aiplayer';
import { STUCK_TICKS } from '../../src/aiplayer/teams';
import { u2050World } from '../fixtures/u2050';
import { act, cond, def, script, teamDef } from './harness';

const HIVE = 'u2050.Hive';

describe('a loaded Hive\'s launch', () => {
  it('leaves home on the launch order before the next step of the sequence replaces it', () => {
    const w = u2050World(1, undefined, 300, undefined, [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, type: 'computer' },
    ]);
    const hive = w.make(HIVE, 2, 500, 500);
    const rider = w.make('u2050.Levy', 2, 540, 500);
    w.make('u2050.FusionPlant', 1, 2500, 500);
    w.world.enqueue({ type: 'enter', player: 2, objects: [rider.id], target: hive.id });
    expect(w.until(() => rider.containedBy === hive.id, 300), 'the Hive is loaded').toBe(true);

    const ai = new AiPlayer(2, 'normal', def({
      faction: 'u2050.FactionKiln',
      teams: [teamDef('Wave Hive', { units: [{ template: HIVE, min: 1, max: 1 }] })],
      scripts: [script('Launch', { subroutine: true, when: [[cond('always')]], then: [act('teamMoveTowardsNearestObjectType', { team: 'this' }, 'u2050.FusionPlant'), act('teamHunt', { team: 'this' })] })],
    }));
    w.world.addController(ai);
    w.run(1);
    const team = ai.teams.createInstance(0, true);
    ai.teams.join(team, hive.id);
    w.run(STUCK_TICKS + 30);
    expect(ai.teams.isStuck(ai.w.get(hive.id)!), 'parked long enough to read as stuck').toBe(true);

    const from = { x: hive.pos.x, y: hive.pos.y };
    const orders = () => w.world.commandLog().map((c) => c.command).filter((c) => c.player === 2 && (c.type === 'move' || c.type === 'hunt'));
    ai.teams.startSequential(team, 'Launch', 0);
    expect(w.until(() => orders().some((c) => c.type === 'hunt'), 3000), 'the sequence goes on to the hunt').toBe(true);
    expect(orders().map((c) => c.type)).toEqual(['move', 'hunt']);
    expect(Math.hypot(hive.pos.x - from.x, hive.pos.y - from.y), 'it had set off before the hunt replaced the order').toBeGreaterThan(1);
  });
});
